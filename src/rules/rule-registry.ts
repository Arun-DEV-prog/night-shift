import { RawRuleset } from '../types/event.types.js';
import { CompiledRuleset } from '../types/rules.types.js';

/**
 * Caches compiled rulesets by their complete serialized content,
 * not just version string, to avoid stale cache hits on same-version edits.
 */
export class RuleRegistry {
  private readonly cache = new Map<string, CompiledRuleset>();

  get(ruleset: RawRuleset): CompiledRuleset | undefined {
    const key = JSON.stringify(ruleset);
    return this.cache.get(key);
  }

  set(ruleset: RawRuleset, compiled: CompiledRuleset): void {
    const key = JSON.stringify(ruleset);
    this.cache.set(key, compiled);
  }

  clear(): void {
    this.cache.clear();
  }
}
