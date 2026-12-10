import { NightWatchEvent } from '../types/event.types.js';
import { HttpResult } from '../types/response.types.js';
import { PendingWaiter, SessionState } from '../types/session.types.js';
import { deepEqual } from '../utils/deep-equal.js';
import { buildErrorResponse } from '../utils/response-builder.js';
import { checkIdempotency, recordSeqResult } from './idempotency.js';
import { SessionLockManager } from './session-lock.js';

export type ProcessOrderedEventFn = (
  session: SessionState,
  event: NightWatchEvent
) => HttpResult;

export class EventOrderingEngine {
  constructor(
    private readonly lockManager: SessionLockManager,
    private readonly processEvent: ProcessOrderedEventFn
  ) {}

  async submit(
    session: SessionState,
    event: NightWatchEvent,
    rawPayload: unknown
  ): Promise<HttpResult> {
    type SubmitOutcome =
      | { kind: 'immediate'; result: HttpResult }
      | { kind: 'deferred'; promise: Promise<HttpResult> };

    const outcome = await this.lockManager.runExclusive<SubmitOutcome>(session.sessionId, () => {
      const idem = checkIdempotency(session, event.seq, rawPayload);
      if (idem.kind === 'RESOLVED') {
        return { kind: 'immediate', result: idem.result };
      }

      if (event.seq === session.expectedNextSeq) {
        const result = this.executeAndStore(session, event, rawPayload);
        this.clearGapTimerIfTarget(session, event.seq);
        session.expectedNextSeq += 1;
        this.drainPending(session);
        this.ensureGapTimer(session);
        return { kind: 'immediate', result };
      }

      // event.seq > session.expectedNextSeq: buffer out-of-order event
      const existingWaiters = session.pendingBySeq.get(event.seq);
      if (existingWaiters && existingWaiters.length > 0) {
        if (!deepEqual(existingWaiters[0].payload, rawPayload)) {
          return { kind: 'immediate', result: buildErrorResponse(409, 'PAYLOAD_MISMATCH') };
        }
      }

      const promise = new Promise<HttpResult>((resolve) => {
        const waiter: PendingWaiter = {
          seq: event.seq,
          payload: rawPayload,
          resolve,
        };
        const list = session.pendingBySeq.get(event.seq) ?? [];
        list.push(waiter);
        session.pendingBySeq.set(event.seq, list);
        this.ensureGapTimer(session);
      });

      return { kind: 'deferred', promise };
    });

    if (outcome.kind === 'immediate') {
      return outcome.result;
    }
    return outcome.promise;
  }

  private executeAndStore(
    session: SessionState,
    event: NightWatchEvent,
    rawPayload: unknown
  ): HttpResult {
    const result = this.processEvent(session, event);
    recordSeqResult(session, event.seq, rawPayload, result);
    return result;
  }

  private drainPending(session: SessionState): void {
    while (session.pendingBySeq.has(session.expectedNextSeq)) {
      const seq = session.expectedNextSeq;
      const waiters = session.pendingBySeq.get(seq)!;
      session.pendingBySeq.delete(seq);
      this.clearGapTimerIfTarget(session, seq);

      const primary = waiters[0];
      const result = this.executeAndStore(
        session,
        primary.payload as NightWatchEvent,
        primary.payload
      );

      for (const waiter of waiters) {
        if (deepEqual(waiter.payload, primary.payload)) {
          waiter.resolve(result);
        } else {
          waiter.resolve(buildErrorResponse(409, 'PAYLOAD_MISMATCH'));
        }
      }

      session.expectedNextSeq += 1;
    }
  }

  private clearGapTimerIfTarget(session: SessionState, seq: number): void {
    if (session.gapTargetSeq === seq && session.gapTimer !== null) {
      clearTimeout(session.gapTimer);
      session.gapTimer = null;
      session.gapTargetSeq = null;
    }
  }

  private ensureGapTimer(session: SessionState): void {
    if (session.pendingBySeq.size === 0) {
      if (session.gapTimer !== null) {
        clearTimeout(session.gapTimer);
        session.gapTimer = null;
        session.gapTargetSeq = null;
      }
      return;
    }

    const targetSeq = session.expectedNextSeq;
    if (session.gapTimer !== null && session.gapTargetSeq === targetSeq) {
      return;
    }

    if (session.gapTimer !== null) {
      clearTimeout(session.gapTimer);
    }

    session.gapTargetSeq = targetSeq;
    session.gapTimer = setTimeout(() => {
      void this.onGapTimeout(session, targetSeq);
    }, session.gapTimeoutMs);
  }

  private async onGapTimeout(session: SessionState, targetSeq: number): Promise<void> {
    await this.lockManager.runExclusive(session.sessionId, () => {
      if (session.gapTargetSeq !== targetSeq) {
        return;
      }
      session.gapTimer = null;
      session.gapTargetSeq = null;

      if (session.expectedNextSeq !== targetSeq || session.seqResponses.has(targetSeq)) {
        return;
      }

      // Give up missing sequence
      session.givenUpSeqs.add(targetSeq);
      session.expectedNextSeq += 1;

      this.drainPending(session);
      this.ensureGapTimer(session);
    });
  }
}
