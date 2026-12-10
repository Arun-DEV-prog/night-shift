import { DecisionValue, ReasonCode } from './event.types.js';
import { FactValue } from './rules.types.js';

export type ResponseDecision = DecisionValue | 'ACK';

export interface FreezeAction {
  type: 'FREEZE';
  account_id: string;
}

export interface NightWatchResponse {
  decision: ResponseDecision;
  reason_codes: ReasonCode[];
  matched_rules: string[];
  actions: FreezeAction[];
  balance_after?: number;
  facts?: Record<string, FactValue>;
  explanation?: string;
}

export type ErrorCode =
  | 'MALFORMED_JSON'
  | 'MISSING_FIELD'
  | 'INVALID_FIELD'
  | 'UNKNOWN_TYPE'
  | 'UNKNOWN_SESSION'
  | 'UNKNOWN_ACCOUNT'
  | 'PAYLOAD_MISMATCH'
  | 'STALE_SEQ'
  | 'COMPILATION_FAILED';

export interface HttpResult {
  status: number;
  body: NightWatchResponse | { error: ErrorCode };
}
