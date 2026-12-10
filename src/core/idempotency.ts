import { HttpResult } from '../types/response.types.js';
import { SessionState } from '../types/session.types.js';
import { deepEqual } from '../utils/deep-equal.js';
import { buildErrorResponse } from '../utils/response-builder.js';

export type IdempotencyCheckResult =
  | { kind: 'NEW' }
  | { kind: 'RESOLVED'; result: HttpResult };

/**
 * Checks whether an incoming (session, seq, payload) is a duplicate, payload mismatch,
 * or stale (previously given-up) sequence.
 */
export function checkIdempotency(
  session: SessionState,
  seq: number,
  rawPayload: unknown
): IdempotencyCheckResult {
  if (session.seqResponses.has(seq)) {
    const originalPayload = session.seqPayloads.get(seq);
    if (deepEqual(originalPayload, rawPayload)) {
      return { kind: 'RESOLVED', result: session.seqResponses.get(seq)! };
    }
    return { kind: 'RESOLVED', result: buildErrorResponse(409, 'PAYLOAD_MISMATCH') };
  }

  if (session.givenUpSeqs.has(seq) || seq < session.expectedNextSeq) {
    return { kind: 'RESOLVED', result: buildErrorResponse(409, 'STALE_SEQ') };
  }

  return { kind: 'NEW' };
}

export function recordSeqResult(
  session: SessionState,
  seq: number,
  rawPayload: unknown,
  result: HttpResult
): void {
  session.seqPayloads.set(seq, rawPayload);
  session.seqResponses.set(seq, result);
}
