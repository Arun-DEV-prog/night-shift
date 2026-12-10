import { NightWatchEvent, TransferRail } from './event.types.js';
import { CompiledRuleset } from './rules.types.js';
import { HttpResult } from './response.types.js';

export type SessionStatus = 'ACTIVE' | 'ENDED';

export interface HoldRecord {
  seq: number;
  accountId: string;
  amount: bigint;
  status: 'OPEN' | 'RELEASED' | 'CAPTURED';
  eventType: string;
  rail?: TransferRail;
  counterpartyAccountId?: string;
}

export interface ProcessedEventRecord {
  seq: number;
  tsMs: number;
  event: NightWatchEvent;
}

export interface PendingWaiter {
  seq: number;
  payload: unknown;
  resolve: (result: HttpResult) => void;
  timer?: ReturnType<typeof setTimeout>;
}

export interface SessionState {
  sessionId: string;
  status: SessionStatus;
  expectedNextSeq: number;
  gapTimeoutMs: number;
  holdCapacityPerHour: number;

  // Balances in whole Taka as BigInt
  openingBalances: Map<string, bigint>;
  availableBalances: Map<string, bigint>;
  accountToCustomer: Map<string, string>;
  frozenAccounts: Set<string>;

  // Holds indexed by original event seq
  holds: Map<number, HoldRecord>;
  holdCapacityByHour: Map<string, number>; // key: "YYYY-MM-DDTHH" in Dhaka time

  // Analyst & fraud state
  confirmedFraudPayees: Set<string>;
  appliedVerdicts: Set<number>; // ref_seqs that already had a verdict applied? Wait: a FRAUD verdict on an approved/declined TRANSFER also confirms fraud, repeated verdicts are idempotent.

  // Ruleset
  currentRuleset: CompiledRuleset;

  // Event history (ascending seq, valid non-duplicate events)
  history: ProcessedEventRecord[];
  historyBySeq: Map<number, ProcessedEventRecord>;

  // Idempotency & sequence cache
  seqPayloads: Map<number, unknown>;
  seqResponses: Map<number, HttpResult>;
  givenUpSeqs: Set<number>;

  // Out-of-order buffer
  pendingBySeq: Map<number, PendingWaiter[]>;
  gapTimer: ReturnType<typeof setTimeout> | null;
  gapTargetSeq: number | null;
}
