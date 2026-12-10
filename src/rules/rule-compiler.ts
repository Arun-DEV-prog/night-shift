import { RawRule, RawRuleset } from '../types/event.types.js';
import { CompiledRule, CompiledRuleset } from '../types/rules.types.js';
import { shouldIncludeInResponseFacts } from './keyword-registry.js';
import { collectConditionFacts, sortCompiledRules } from './rule-ast.js';
import { extractRuleParts } from './rule-lexer.js';
import { parseConditionText } from './rule-parser.js';
import { RuleRegistry } from './rule-registry.js';

export class RuleCompilationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RuleCompilationError';
  }
}

export class RuleCompiler {
  constructor(private readonly registry: RuleRegistry) {}

  compileRule(raw: RawRule): CompiledRule {
    const parts = extractRuleParts(raw.text);
    if (!parts) {
      throw new RuleCompilationError(`Failed to extract outcome/condition from rule ${raw.id}`);
    }

    const when = parseConditionText(parts.conditionText);
    if (!when) {
      throw new RuleCompilationError(`Failed to parse condition for rule ${raw.id}`);
    }

    return {
      id: raw.id,
      priority: raw.priority,
      enabled: raw.enabled,
      when,
      then: {
        decision: parts.decision,
        reason: parts.reason,
        freeze: parts.freeze,
      },
      stop: parts.stop,
    };
  }

  compileRuleset(raw: RawRuleset): CompiledRuleset {
    const cached = this.registry.get(raw);
    if (cached) {
      return cached;
    }

    const compiledRules: CompiledRule[] = [];
    for (const r of raw.rules) {
      compiledRules.push(this.compileRule(r));
    }

    const sorted = sortCompiledRules(compiledRules);
    const requiredFacts = new Set<string>();
    for (const r of sorted) {
      if (!r.enabled) continue;
      collectConditionFacts(r.when, requiredFacts);
    }

    const compiled: CompiledRuleset = {
      version: raw.version,
      default: {
        decision: raw.default.decision,
        reason: raw.default.reason,
      },
      rules: sorted,
      requiredFacts,
    };

    this.registry.set(raw, compiled);
    return compiled;
  }

  /**
   * Returns only the official built-in facts and historical features
   * required by enabled rules (excludes event.* and unknown.*).
   */
  static getResponseFactNames(ruleset: CompiledRuleset): string[] {
    const out: string[] = [];
    for (const fact of ruleset.requiredFacts) {
      if (shouldIncludeInResponseFacts(fact)) {
        out.push(fact);
      }
    }
    return out;
  }
}
