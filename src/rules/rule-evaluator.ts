import { DecisionValue, FraudReasonCode } from '../types/event.types.js';
import {
  CompiledRule,
  CompiledRuleset,
  ConditionValue,
  FactValue,
  LeafCondition,
  RuleCondition,
  RuleOperator,
} from '../types/rules.types.js';

function isMissingOrNull(val: FactValue | undefined): boolean {
  return val === undefined || val === null;
}

function evaluateLeaf(
  leaf: LeafCondition,
  facts: ReadonlyMap<string, FactValue | undefined>
): boolean {
  const factVal = facts.get(leaf.fact);
  const op: RuleOperator = leaf.op;
  const target: ConditionValue = leaf.value;

  if (op === 'is_missing') {
    return isMissingOrNull(factVal);
  }

  // For every operator except is_missing, missing or null is false.
  if (isMissingOrNull(factVal)) {
    return false;
  }

  switch (op) {
    case 'eq': {
      if (typeof factVal !== typeof target) return false;
      return factVal === target;
    }
    case 'neq': {
      if (typeof factVal !== typeof target) return false;
      return factVal !== target;
    }
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      if (typeof factVal !== 'number' || typeof target !== 'number') {
        return false;
      }
      if (op === 'gt') return factVal > target;
      if (op === 'gte') return factVal >= target;
      if (op === 'lt') return factVal < target;
      return factVal <= target;
    }
    case 'in':
    case 'not_in': {
      if (!Array.isArray(target)) return false;
      if (target.length === 0) {
        return op === 'not_in';
      }
      let found = false;
      for (const item of target) {
        if (typeof item === typeof factVal && item === factVal) {
          found = true;
          break;
        }
      }
      return op === 'in' ? found : !found;
    }
    case 'contains_any': {
      if (typeof factVal !== 'string' || !Array.isArray(target)) {
        return false;
      }
      if (target.length === 0) return false;
      const normalizedFact = factVal.normalize('NFC').toLowerCase();
      for (const item of target) {
        if (typeof item === 'string') {
          const normalizedItem = item.normalize('NFC').toLowerCase();
          if (normalizedFact.includes(normalizedItem)) {
            return true;
          }
        }
      }
      return false;
    }
  }
}

export function evaluateCondition(
  condition: RuleCondition,
  facts: ReadonlyMap<string, FactValue | undefined>
): boolean {
  if ('fact' in condition) {
    return evaluateLeaf(condition, facts);
  }
  if ('all' in condition) {
    for (const child of condition.all) {
      if (!evaluateCondition(child, facts)) {
        return false;
      }
    }
    return true;
  }
  if ('any' in condition) {
    for (const child of condition.any) {
      if (evaluateCondition(child, facts)) {
        return true;
      }
    }
    return false;
  }
  if ('not' in condition) {
    return !evaluateCondition(condition.not, facts);
  }
  return false;
}

export interface RulesetEvaluationResult {
  decision: DecisionValue;
  reasonCodes: FraudReasonCode[];
  matchedRules: string[];
  shouldFreeze: boolean;
}

const DECISION_RANK: Record<DecisionValue, number> = {
  APPROVE: 1,
  HOLD: 2,
  DECLINE: 3,
};

export function evaluateRuleset(
  ruleset: CompiledRuleset,
  facts: ReadonlyMap<string, FactValue | undefined>
): RulesetEvaluationResult {
  const matched: CompiledRule[] = [];

  for (const rule of ruleset.rules) {
    if (!rule.enabled) continue;
    if (evaluateCondition(rule.when, facts)) {
      matched.push(rule);
      if (rule.stop) {
        break;
      }
    }
  }

  if (matched.length === 0) {
    return {
      decision: ruleset.default.decision,
      reasonCodes: [ruleset.default.reason],
      matchedRules: [],
      shouldFreeze: false,
    };
  }

  let finalDecision: DecisionValue = 'APPROVE';
  let shouldFreeze = false;
  const reasonSet = new Set<FraudReasonCode>();
  const matchedRules: string[] = [];

  for (const rule of matched) {
    matchedRules.push(rule.id);
    if (DECISION_RANK[rule.then.decision] > DECISION_RANK[finalDecision]) {
      finalDecision = rule.then.decision;
    }
    if (rule.then.decision === 'DECLINE' && rule.then.freeze) {
      shouldFreeze = true;
    }
    if (rule.then.reason !== 'NONE') {
      reasonSet.add(rule.then.reason);
    }
  }

  const reasonCodes: FraudReasonCode[] =
    reasonSet.size > 0 ? Array.from(reasonSet) : ['NONE'];

  return {
    decision: finalDecision,
    reasonCodes,
    matchedRules,
    shouldFreeze: finalDecision === 'DECLINE' && shouldFreeze,
  };
}
