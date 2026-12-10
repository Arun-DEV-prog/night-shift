import { describe, it, expect } from 'vitest';
import { RuleCompiler, RuleCompilationError } from '../../src/rules/rule-compiler.js';
import { RuleRegistry } from '../../src/rules/rule-registry.js';
import { evaluateCondition, evaluateRuleset } from '../../src/rules/rule-evaluator.js';
import { FactValue, RuleCondition } from '../../src/types/rules.types.js';

function makeCompiler(): RuleCompiler {
  return new RuleCompiler(new RuleRegistry());
}

describe('RuleCompiler & RuleEvaluator', () => {
  it('compiles Night 0 R-1 and R-2 rulesets into exact ASTs', () => {
    const compiler = makeCompiler();
    const r2 = compiler.compileRuleset({
      version: 'R-2',
      default: { decision: 'APPROVE', reason: 'NONE' },
      rules: [
        {
          id: 'R-ATO-02',
          priority: 10,
          enabled: true,
          text: "Decline it as an account takeover and freeze the account when three things come together: the customer's latest SIM swap was 60 minutes ago or less, it's a transfer to a payee this customer has never paid before, and either the amount is at least 50000 Taka or this account already made at least 1 outgoing payment (a transfer, MFS cash-out, card payment or bill payment) in the 10 minutes before this one. Once that matches, don't check any further rules.",
        },
        {
          id: 'R-ATO-03',
          priority: 20,
          enabled: true,
          text: 'If the customer has failed to log in 2 or more times in the 45 minutes before this event, and their SIM was swapped 60 minutes ago or less, hold it for the analysts as an account takeover, and keep checking the rest.',
        },
      ],
    });

    expect(r2.rules).toHaveLength(2);
    expect(r2.rules[0].id).toBe('R-ATO-02');
    expect(r2.rules[0].then).toEqual({
      decision: 'DECLINE',
      reason: 'ACCOUNT_TAKEOVER',
      freeze: true,
    });
    expect(r2.rules[0].stop).toBe(true);
    expect(r2.rules[1].id).toBe('R-ATO-03');
    expect(r2.rules[1].then).toEqual({
      decision: 'HOLD',
      reason: 'ACCOUNT_TAKEOVER',
      freeze: false,
    });
    expect(r2.rules[1].stop).toBe(false);
    expect(RuleCompiler.getResponseFactNames(r2).sort()).toEqual([
      'counterparty.is_new',
      'f.failed_logins_45m',
      'f.mins_since_sim_swap',
      'f.out_count_10m',
    ]);
  });

  it('evaluates all operators and strict type/missing-fact semantics', () => {
    const facts = new Map<string, FactValue | undefined>([
      ['counterparty.is_new', true],
      ['event.amount', 50000],
      ['event.memo', 'Invest Bonus 100'],
      ['event.rail', 'RTGS'],
      ['f.last_memo', null],
    ]);

    // Strict type: boolean != number
    expect(evaluateCondition({ fact: 'counterparty.is_new', op: 'eq', value: 1 }, facts)).toBe(false);
    expect(evaluateCondition({ fact: 'counterparty.is_new', op: 'neq', value: 1 }, facts)).toBe(false);
    expect(evaluateCondition({ fact: 'counterparty.is_new', op: 'eq', value: true }, facts)).toBe(true);

    // Missing/null: neq and not_in are false, is_missing is true
    expect(evaluateCondition({ fact: 'f.last_memo', op: 'is_missing', value: null }, facts)).toBe(true);
    expect(evaluateCondition({ fact: 'f.last_memo', op: 'neq', value: 'x' }, facts)).toBe(false);
    expect(evaluateCondition({ fact: 'f.last_memo', op: 'not_in', value: ['x'] }, facts)).toBe(false);
    expect(evaluateCondition({ not: { fact: 'f.last_memo', op: 'neq', value: 'x' } }, facts)).toBe(true);

    // Numeric comparisons
    expect(evaluateCondition({ fact: 'event.amount', op: 'gte', value: 50000 }, facts)).toBe(true);
    expect(evaluateCondition({ fact: 'event.amount', op: 'gt', value: 50000 }, facts)).toBe(false);
    expect(evaluateCondition({ fact: 'event.amount', op: 'lte', value: 50000 }, facts)).toBe(true);
    expect(evaluateCondition({ fact: 'event.amount', op: 'lt', value: 50000 }, facts)).toBe(false);

    // String equality is case-sensitive, no trimming
    expect(evaluateCondition({ fact: 'event.rail', op: 'eq', value: 'rtgs' }, facts)).toBe(false);
    expect(evaluateCondition({ fact: 'event.rail', op: 'eq', value: 'RTGS' }, facts)).toBe(true);

    // in / not_in + empty array
    expect(evaluateCondition({ fact: 'event.rail', op: 'in', value: ['NPSB', 'RTGS'] }, facts)).toBe(true);
    expect(evaluateCondition({ fact: 'event.rail', op: 'not_in', value: ['NPSB', 'BEFTN'] }, facts)).toBe(true);
    expect(evaluateCondition({ fact: 'event.rail', op: 'in', value: [] }, facts)).toBe(false);
    expect(evaluateCondition({ fact: 'event.rail', op: 'not_in', value: [] }, facts)).toBe(true);

    // contains_any: NFC + lowercase
    expect(evaluateCondition({ fact: 'event.memo', op: 'contains_any', value: ['bonus'] }, facts)).toBe(true);
    expect(evaluateCondition({ fact: 'event.memo', op: 'contains_any', value: [''] }, facts)).toBe(true);
    expect(evaluateCondition({ fact: 'event.memo', op: 'contains_any', value: [] }, facts)).toBe(false);

    // Empty all / any
    const emptyAll: RuleCondition = { all: [] };
    const emptyAny: RuleCondition = { any: [] };
    expect(evaluateCondition(emptyAll, facts)).toBe(true);
    expect(evaluateCondition(emptyAny, facts)).toBe(false);
  });

  it('orders by priority, tie-breaks by code-point id, skips disabled, and honors stop', () => {
    const compiler = makeCompiler();
    const rs = compiler.compileRuleset({
      version: 'R-ORD',
      default: { decision: 'APPROVE', reason: 'NONE' },
      rules: [
        {
          id: 'R-B',
          priority: 10,
          enabled: true,
          text: 'If the amount is 100 or more, hold it for the analysts as card testing, and keep checking the rest.',
        },
        {
          id: 'R-A',
          priority: 10,
          enabled: true,
          text: 'If the amount is 100 or more, hold it for the analysts as mule activity, and don\'t check any further rules.',
        },
        {
          id: 'R-C',
          priority: 5,
          enabled: false,
          text: 'If the amount is 100 or more, decline it as account takeover, and keep checking the rest.',
        },
      ],
    });

    const res = evaluateRuleset(rs, new Map([['event.amount', 500]]));
    expect(res.matchedRules).toEqual(['R-A']);
    expect(res.decision).toBe('HOLD');
    expect(res.reasonCodes).toEqual(['MULE_ACTIVITY']);
  });

  it('compiles §1.7 wording variations: not, contains_any, is_missing, not_in, empty lists', () => {
    const compiler = makeCompiler();
    const rs = compiler.compileRuleset({
      version: 'R-VAR',
      default: { decision: 'APPROVE', reason: 'NONE' },
      rules: [
        {
          id: 'R-1',
          priority: 1,
          enabled: true,
          text: 'If both the memo contains any of these, ignoring case: "urgent", "cash" and the merchant\'s country is none of these: "BD", then hold it for the analysts as a social engineering scam, and keep checking the rest.',
        },
        {
          id: 'R-2',
          priority: 2,
          enabled: true,
          text: 'If it is not the case that the memo is missing or null, then approve it with no fraud reason, and don\'t check any further rules.',
        },
      ],
    });

    expect(rs.rules[0].when).toEqual({
      all: [
        { fact: 'event.memo', op: 'contains_any', value: ['urgent', 'cash'] },
        { fact: 'event.merchant.country', op: 'not_in', value: ['BD'] },
      ],
    });
    expect(rs.rules[1].when).toEqual({
      not: { fact: 'event.memo', op: 'is_missing', value: null },
    });
  });

  it('throws RuleCompilationError on unparseable rule outcome', () => {
    const compiler = makeCompiler();
    expect(() =>
      compiler.compileRuleset({
        version: 'R-BAD',
        default: { decision: 'APPROVE', reason: 'NONE' },
        rules: [
          {
            id: 'R-BAD-1',
            priority: 1,
            enabled: true,
            text: 'This has no decision or stop instruction.',
          },
        ],
      })
    ).toThrow(RuleCompilationError);
  });
});
