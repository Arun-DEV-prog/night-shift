import { DecisionValue, ReasonCode } from '../types/event.types.js';
import { FactValue } from '../types/rules.types.js';
import { ErrorCode, FreezeAction, HttpResult, NightWatchResponse } from '../types/response.types.js';

export function buildAckResponse(): HttpResult {
  return {
    status: 200,
    body: {
      decision: 'ACK',
      reason_codes: ['NONE'],
      matched_rules: [],
      actions: [],
    },
  };
}

export function buildErrorResponse(status: number, error: ErrorCode): HttpResult {
  return {
    status,
    body: { error },
  };
}

export function buildMoneyResponse(params: {
  decision: DecisionValue;
  reasonCodes: ReasonCode[];
  matchedRules: string[];
  actions: FreezeAction[];
  balanceAfter: number;
  facts?: Record<string, FactValue>;
  explanation: string;
}): HttpResult {
  const body: NightWatchResponse = {
    decision: params.decision,
    reason_codes: params.reasonCodes,
    matched_rules: params.matchedRules,
    actions: params.actions,
    balance_after: params.balanceAfter,
    explanation: params.explanation,
  };

  if (params.facts !== undefined) {
    body.facts = params.facts;
  }

  return {
    status: 200,
    body,
  };
}
