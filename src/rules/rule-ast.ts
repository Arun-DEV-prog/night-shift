import { CompiledRule, RuleCondition } from '../types/rules.types.js';

/**
 * Collects all fact keywords referenced by a condition AST.
 */
export function collectConditionFacts(condition: RuleCondition, out: Set<string>): void {
  if ('fact' in condition) {
    out.add(condition.fact);
    return;
  }
  if ('all' in condition) {
    for (const child of condition.all) {
      collectConditionFacts(child, out);
    }
    return;
  }
  if ('any' in condition) {
    for (const child of condition.any) {
      collectConditionFacts(child, out);
    }
    return;
  }
  if ('not' in condition) {
    collectConditionFacts(condition.not, out);
  }
}

/**
 * Sorts enabled rules by ascending priority, breaking ties by ascending code-point order of rule.id.
 */
export function sortCompiledRules(rules: CompiledRule[]): CompiledRule[] {
  return [...rules].sort((a, b) => {
    if (a.priority !== b.priority) {
      return a.priority - b.priority;
    }
    if (a.id < b.id) return -1;
    if (a.id > b.id) return 1;
    return 0;
  });
}
