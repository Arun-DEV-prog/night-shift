import { DecisionValue, FraudReasonCode } from './event.types.js';

export type RuleOperator =
  | 'eq'
  | 'neq'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'in'
  | 'not_in'
  | 'contains_any'
  | 'is_missing';

export type FactValue = string | number | boolean | null;
export type ConditionValue = FactValue | FactValue[];

export interface LeafCondition {
  fact: string;
  op: RuleOperator;
  value: ConditionValue;
}

export interface AllCondition {
  all: RuleCondition[];
}

export interface AnyCondition {
  any: RuleCondition[];
}

export interface NotCondition {
  not: RuleCondition;
}

export type RuleCondition =
  | LeafCondition
  | AllCondition
  | AnyCondition
  | NotCondition;

export interface CompiledRule {
  id: string;
  priority: number;
  enabled: boolean;
  when: RuleCondition;
  then: {
    decision: DecisionValue;
    reason: FraudReasonCode;
    freeze: boolean;
  };
  stop: boolean;
}

export interface CompiledRuleset {
  version: string;
  default: {
    decision: DecisionValue;
    reason: FraudReasonCode;
  };
  rules: CompiledRule[];
  requiredFacts: Set<string>;
}
