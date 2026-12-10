import {
  DecisionValue,
  MONEY_IN_TYPES,
  NightWatchEvent,
  ReasonCode,
} from '../types/event.types.js';
import { FreezeAction, HttpResult } from '../types/response.types.js';
import { SessionState } from '../types/session.types.js';
import { resolveFactsForRuleset } from '../features/fact-resolver.js';
import { evaluateRuleset } from '../rules/rule-evaluator.js';
import { buildMoneyResponse } from '../utils/response-builder.js';
import { freezeAccount, isAccountFrozen } from './freeze-manager.js';
import { canTakeHold, consumeHoldCapacity, createHoldRecord } from './hold-manager.js';
import {
  creditAccount,
  debitAccount,
  getAvailableBalance,
  hasSufficientFunds,
  reserveHoldAmount,
} from './ledger.js';

type MoneyEvent = NightWatchEvent & { account_id: string; amount: number };

function formatExplanation(
  decision: DecisionValue,
  reasonCodes: ReasonCode[],
  matchedRules: string[],
  facts?: Record<string, unknown>
): string {
  const rulePart = matchedRules.length > 0 ? ` by ${matchedRules.join(', ')}` : '';
  const reasonPart = ` (${reasonCodes.join(', ')})`;
  if (!facts || Object.keys(facts).length === 0) {
    return `${decision}${rulePart}${reasonPart}.`;
  }
  const factStr = Object.entries(facts)
    .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
    .join(', ');
  return `${decision}${rulePart}${reasonPart}; facts: ${factStr}.`;
}

export function runDecisionPipeline(session: SessionState, event: MoneyEvent): HttpResult {
  // Step 1: Money coming in
  if (MONEY_IN_TYPES.has(event.type)) {
    creditAccount(session, event.account_id, event.amount);
    const balanceAfter = getAvailableBalance(session, event.account_id);
    return buildMoneyResponse({
      decision: 'APPROVE',
      reasonCodes: ['NONE'],
      matchedRules: [],
      actions: [],
      balanceAfter,
      explanation: `APPROVE incoming ${event.type} credit of ${event.amount}.`,
    });
  }

  // Step 2: Frozen account
  if (isAccountFrozen(session, event.account_id)) {
    const balanceAfter = getAvailableBalance(session, event.account_id);
    return buildMoneyResponse({
      decision: 'DECLINE',
      reasonCodes: ['ACCOUNT_FROZEN'],
      matchedRules: [],
      actions: [],
      balanceAfter,
      explanation: `DECLINE (ACCOUNT_FROZEN): account ${event.account_id} is frozen.`,
    });
  }

  // Step 3: Insufficient funds
  if (!hasSufficientFunds(session, event.account_id, event.amount)) {
    const balanceAfter = getAvailableBalance(session, event.account_id);
    return buildMoneyResponse({
      decision: 'DECLINE',
      reasonCodes: ['INSUFFICIENT_FUNDS'],
      matchedRules: [],
      actions: [],
      balanceAfter,
      explanation: `DECLINE (INSUFFICIENT_FUNDS): available balance ${balanceAfter} is below ${event.amount}.`,
    });
  }

  // Step 4: Rule engine
  const { allFacts, responseFacts } = resolveFactsForRuleset(
    event,
    session,
    session.currentRuleset
  );
  const evalResult = evaluateRuleset(session.currentRuleset, allFacts);

  let finalDecision: DecisionValue = evalResult.decision;
  let reasonCodes: ReasonCode[] = [...evalResult.reasonCodes];
  const matchedRules = [...evalResult.matchedRules];

  // Step 5: Hold capacity
  if (finalDecision === 'HOLD') {
    if (!canTakeHold(session, event.ts)) {
      finalDecision = 'APPROVE';
      reasonCodes = ['HOLD_CAPACITY_EXCEEDED'];
    } else {
      consumeHoldCapacity(session, event.ts);
    }
  }

  // Step 6: Freeze
  const actions: FreezeAction[] = [];
  if (finalDecision === 'DECLINE' && evalResult.shouldFreeze) {
    freezeAccount(session, event.account_id);
    actions.push({ type: 'FREEZE', account_id: event.account_id });
  }

  // Step 7: Ledger
  if (finalDecision === 'APPROVE') {
    debitAccount(session, event.account_id, event.amount);
    if (event.type === 'TRANSFER' && event.rail === 'INTERNAL') {
      creditAccount(session, event.counterparty.account_id, event.amount);
    }
  } else if (finalDecision === 'HOLD') {
    reserveHoldAmount(session, event.account_id, event.amount);
    createHoldRecord(session, event);
  }

  const balanceAfter = getAvailableBalance(session, event.account_id);

  return buildMoneyResponse({
    decision: finalDecision,
    reasonCodes,
    matchedRules,
    actions,
    balanceAfter,
    facts: responseFacts,
    explanation: formatExplanation(finalDecision, reasonCodes, matchedRules, responseFacts),
  });
}
