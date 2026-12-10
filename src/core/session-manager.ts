import { SessionStartEvent } from '../types/event.types.js';
import { CompiledRuleset } from '../types/rules.types.js';
import { SessionState } from '../types/session.types.js';

export class SessionManager {
  private readonly sessions = new Map<string, SessionState>();

  hasSession(sessionId: string): boolean {
    return this.sessions.has(sessionId);
  }

  getSession(sessionId: string): SessionState | undefined {
    return this.sessions.get(sessionId);
  }

  createSession(event: SessionStartEvent, compiledRuleset: CompiledRuleset): SessionState {
    const openingBalances = new Map<string, bigint>();
    const availableBalances = new Map<string, bigint>();
    const accountToCustomer = new Map<string, string>();

    for (const acc of event.config.accounts) {
      const bal = BigInt(acc.balance);
      openingBalances.set(acc.account_id, bal);
      availableBalances.set(acc.account_id, bal);
      accountToCustomer.set(acc.account_id, acc.customer_id);
    }

    const state: SessionState = {
      sessionId: event.session_id,
      status: 'ACTIVE',
      expectedNextSeq: 1,
      gapTimeoutMs: event.config.gap_timeout_ms,
      holdCapacityPerHour: event.config.hold_capacity_per_hour,
      openingBalances,
      availableBalances,
      accountToCustomer,
      frozenAccounts: new Set<string>(),
      holds: new Map(),
      holdCapacityByHour: new Map(),
      confirmedFraudPayees: new Set<string>(),
      appliedVerdicts: new Set<number>(),
      currentRuleset: compiledRuleset,
      history: [],
      historyBySeq: new Map(),
      seqPayloads: new Map(),
      seqResponses: new Map(),
      givenUpSeqs: new Set<number>(),
      pendingBySeq: new Map(),
      gapTimer: null,
      gapTargetSeq: null,
    };

    this.sessions.set(event.session_id, state);
    return state;
  }

  clearAllTimers(): void {
    for (const session of this.sessions.values()) {
      if (session.gapTimer) {
        clearTimeout(session.gapTimer);
        session.gapTimer = null;
        session.gapTargetSeq = null;
      }
    }
  }

  clearAll(): void {
    this.clearAllTimers();
    this.sessions.clear();
  }
}
