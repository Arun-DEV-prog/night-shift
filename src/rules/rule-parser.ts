import {
  ConditionValue,
  FactValue,
  LeafCondition,
  RuleCondition,
  RuleOperator,
} from '../types/rules.types.js';
import { protectQuotes } from './rule-lexer.js';

interface MaskedClause {
  text: string;
  quotes: string[];
  parens: string[];
}

function maskParens(input: string): { text: string; parens: string[] } {
  const parens: string[] = [];
  let out = '';
  let depth = 0;
  let start = -1;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '(') {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === ')' && depth > 0) {
      depth--;
      if (depth === 0) {
        const idx = parens.length;
        parens.push(input.slice(start + 1, i));
        out += `__P${idx}__`;
      }
    } else if (depth === 0) {
      out += ch;
    }
  }
  return { text: out, parens };
}

function unmaskParens(input: string, parens: string[]): string {
  return input.replace(/__P(\d+)__/g, (_, idx) => `(${parens[Number(idx)] ?? ''})`);
}

function unmaskQuotes(input: string, quotes: string[]): string {
  return input.replace(/__Q(\d+)__/g, (_, idx) => {
    const raw = quotes[Number(idx)] ?? '';
    return `"${raw.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  });
}

function stripOuterConnectors(s: string): string {
  return s
    .replace(/^[,;\s]+|[,;\s]+$/g, '')
    .replace(/^(?:and\s+)?on top of (?:both|all) of (?:those|that|these),?\s*/i, '')
    .replace(/^(?:and|or)\s+/i, '')
    .trim();
}

/**
 * Splits a string by top-level delimiter (e.g. `, and ` / ` and ` or `, or ` / ` or `),
 * while avoiding splitting inside `is one of: ...`, `is none of: ...`, `contains any of ...: ...`.
 */
function splitByConnector(text: string, connector: 'and' | 'or'): string[] {
  const parts: string[] = [];
  const listIntroRegex = /\b(?:is one of|is none of(?: these)?|contains any of(?: these)?(?:,?\s*ignoring case)?)\s*:/gi;

  // Find ranges of value lists so we don't split inside e.g. `"A", "B" or "C"`
  const protectedRanges: Array<[number, number]> = [];
  let m: RegExpExecArray | null;
  while ((m = listIntroRegex.exec(text)) !== null) {
    const start = m.index + m[0].length;
    // Value list continues until `, and ` / `, or ` / ` and ` / ` or ` followed by a non-literal word, or end of string
    let end = text.length;
    const rest = text.slice(start);
    const clauseBreak = /(?:,\s*|\s+)(?:and|or)\s+(?!(?:__Q\d+__|-?\d+|true|false|null)\b)/i.exec(rest);
    if (clauseBreak) {
      end = start + clauseBreak.index;
    }
    protectedRanges.push([start, end]);
  }

  const inProtectedRange = (pos: number): boolean =>
    protectedRanges.some(([s, e]) => pos >= s && pos < e);

  const delimRegex =
    connector === 'and'
      ? /(?:,\s*and\s+|\s+and\s+|,\s+(?=(?:it's|its|the|this|either|both|all|any|it is not|there)\b))/gi
      : /(?:,\s*or\s+|\s+or\s+)/gi;

  let lastIdx = 0;
  while ((m = delimRegex.exec(text)) !== null) {
    if (inProtectedRange(m.index)) continue;
    // Don't split "X or more" / "X or less"
    const after = text.slice(m.index + m[0].length);
    if (connector === 'or' && /^(?:more|less)\b/i.test(after)) {
      continue;
    }
    // Don't split "missing or null"
    const before = text.slice(Math.max(0, m.index - 12), m.index);
    if (connector === 'or' && /\bmissing\s*$/i.test(before) && /^null\b/i.test(after)) {
      continue;
    }
    // Don't split "transfers, MFS cash-outs, ..." (already masked in parens, but just in case)
    const piece = text.slice(lastIdx, m.index).trim();
    if (piece) parts.push(piece);
    lastIdx = m.index + m[0].length;
  }

  const tail = text.slice(lastIdx).trim();
  if (tail) parts.push(tail);
  return parts;
}

function splitListItems(text: string): string[] {
  // Split by `, and `, `, or `, `, `, ` and `, ` or `
  return text
    .split(/\s*(?:,\s*(?:and|or)\s+|,\s+|\s+(?:and|or)\s+)\s*/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export function parseConditionText(rawCondition: string): RuleCondition | null {
  const { text: qText, quotes } = protectQuotes(rawCondition.trim());
  const { text: masked, parens } = maskParens(qText);
  return parseMaskedCondition(masked, { text: masked, quotes, parens });
}

function parseMaskedCondition(raw: string, ctx: MaskedClause): RuleCondition | null {
  let s = stripOuterConnectors(raw);
  if (!s) return null;

  // Empty condition lists (§1.7)
  if (/\ball of an empty list of conditions\b/i.test(s)) {
    return { all: [] };
  }
  if (/\b(?:one|any) of an empty list of conditions\b/i.test(s)) {
    return { any: [] };
  }

  // Negation: "it is not the case that ..."
  const notMatch = /^it is not the case that\s+(.+)$/i.exec(s);
  if (notMatch) {
    const inner = parseMaskedCondition(notMatch[1], ctx);
    return inner ? { not: inner } : null;
  }

  // Explicit group prefixes: "all of these: ...", "three things come together: ..."
  const allPrefix = /^(?:all of (?:these|the following)|(?:two|three|four|five|six|seven|eight|nine|ten|\d+)\s+things(?:\s+come together|\s+are true)?)\s*:\s*(.+)$/i.exec(s);
  if (allPrefix) {
    const body = allPrefix[1];
    const items = splitByConnector(body, 'and');
    const children: RuleCondition[] = [];
    for (const item of items) {
      const parsed = parseMaskedCondition(item, ctx);
      if (!parsed) return null;
      children.push(parsed);
    }
    return children.length === 1 ? children[0] : { all: children };
  }

  const anyPrefix = /^(?:any(?: one)? of (?:these|the following)|at least one of (?:these|the following))\s*:\s*(.+)$/i.exec(s);
  if (anyPrefix) {
    const body = anyPrefix[1];
    const items = splitByConnector(body, 'or');
    const children: RuleCondition[] = [];
    for (const item of items) {
      const parsed = parseMaskedCondition(item, ctx);
      if (!parsed) return null;
      children.push(parsed);
    }
    return children.length === 1 ? children[0] : { any: children };
  }

  // "both X and Y"
  if (/^both\s+/i.test(s)) {
    const withoutBoth = s.replace(/^both\s+/i, '');
    const items = splitByConnector(withoutBoth, 'and');
    if (items.length >= 2) {
      const children: RuleCondition[] = [];
      for (const item of items) {
        const parsed = parseMaskedCondition(item, ctx);
        if (!parsed) return null;
        children.push(parsed);
      }
      return { all: children };
    }
  }

  // "either X or Y"
  if (/^either\s+/i.test(s)) {
    const withoutEither = s.replace(/^either\s+/i, '');
    const items = splitByConnector(withoutEither, 'or');
    if (items.length >= 2) {
      const children: RuleCondition[] = [];
      for (const item of items) {
        const parsed = parseMaskedCondition(item, ctx);
        if (!parsed) return null;
        children.push(parsed);
      }
      return { any: children };
    }
  }

  // Top-level AND splitting (only if there are top-level AND connectors)
  const andParts = splitByConnector(s, 'and');
  if (andParts.length > 1) {
    const children: RuleCondition[] = [];
    for (const part of andParts) {
      const parsed = parseMaskedCondition(part, ctx);
      if (!parsed) return null;
      children.push(parsed);
    }
    return { all: children };
  }

  // Top-level OR splitting
  const orParts = splitByConnector(s, 'or');
  if (orParts.length > 1) {
    const children: RuleCondition[] = [];
    for (const part of orParts) {
      const parsed = parseMaskedCondition(part, ctx);
      if (!parsed) return null;
      children.push(parsed);
    }
    return { any: children };
  }

  // Atomic leaf condition
  const restored = unmaskQuotes(unmaskParens(s, ctx.parens), ctx.quotes);
  return parseLeafCondition(restored);
}

function parseLiteralValue(rawToken: string, quotes: string[]): FactValue | undefined {
  let t = rawToken.trim();
  t = t.replace(/^(?:the\s+)?(?:number|string|boolean)\s+/i, '').trim();

  const qMatch = /^__Q(\d+)__$/.exec(t);
  if (qMatch) {
    return quotes[Number(qMatch[1])] ?? '';
  }

  if (/^true$/i.test(t)) return true;
  if (/^false$/i.test(t)) return false;
  if (/^null$/i.test(t)) return null;

  const numMatch = /^(-?\d+)(?:\s*(?:Taka|BDT|minutes?|mins?|days?|times?|%|percent))?$/i.exec(t);
  if (numMatch) {
    return Number(numMatch[1]);
  }

  return undefined;
}

function parseValueList(rawList: string, quotes: string[]): FactValue[] {
  if (/\ban empty list of values\b/i.test(rawList)) {
    return [];
  }
  const tokens = splitListItems(rawList);
  const out: FactValue[] = [];
  for (const tok of tokens) {
    const parsed = parseLiteralValue(tok, quotes);
    if (parsed !== undefined) {
      out.push(parsed);
    } else {
      // Enum plain word fallback
      const enumVal = mapPlainEnumValue(tok);
      if (enumVal !== undefined) {
        out.push(enumVal);
      }
    }
  }
  return out;
}

function mapPlainEnumValue(raw: string): string | undefined {
  const s = raw.trim().toLowerCase();
  // Rails
  if (s === 'npsb') return 'NPSB';
  if (s === 'beftn') return 'BEFTN';
  if (s === 'rtgs') return 'RTGS';
  if (s === 'internal' || s === 'internal transfer') return 'INTERNAL';
  // Segments
  if (s === 'student' || s === 'students') return 'STUDENT';
  if (s === 'salaried') return 'SALARIED';
  if (s === 'business') return 'BUSINESS';
  if (s === 'elderly' || s === 'elderly customers' || s === 'elderly customer') return 'ELDERLY';
  if (s === 'expat family' || s === 'expat_family') return 'EXPAT_FAMILY';
  if (s === 'general') return 'GENERAL';
  // Age bands
  if (s === '18-25' || s === '18 to 25') return '18-25';
  if (s === '26-35' || s === '26 to 35') return '26-35';
  if (s === '36-45' || s === '36 to 45') return '36-45';
  if (s === '46-59' || s === '46 to 59') return '46-59';
  if (s === '60+' || s === 'aged 60 or more' || s === '60 or more') return '60+';
  // Entry mode
  if (s === 'online') return 'ONLINE';
  if (s === 'pos' || s === 'point of sale') return 'POS';
  // Verdict
  if (s === 'fraud') return 'FRAUD';
  if (s === 'legit') return 'LEGIT';
  // Event types
  if (s === 'login') return 'LOGIN';
  if (s === 'device change') return 'DEVICE_CHANGE';
  if (s === 'sim swap') return 'SIM_SWAP';
  if (s === 'password reset') return 'PASSWORD_RESET';
  if (s === 'beneficiary add') return 'BENEFICIARY_ADD';
  if (s === 'transfer') return 'TRANSFER';
  if (s === 'mfs cash-out' || s === 'mfs cashout') return 'MFS_CASHOUT';
  if (s === 'card payment') return 'CARD_TXN';
  if (s === 'bill payment') return 'BILL_PAY';
  if (s === 'salary credit') return 'SALARY_CREDIT';
  if (s === 'incoming remittance') return 'REMITTANCE_IN';
  if (s === 'analyst verdict') return 'ANALYST_VERDICT';
  return undefined;
}

export function parseLeafCondition(rawLeaf: string): LeafCondition | null {
  const { text: masked, quotes } = protectQuotes(rawLeaf.trim());
  const lower = masked.toLowerCase();

  // 1. Special idiomatic boolean conditions without explicit "equals true"
  if (/\bnever paid before\b/i.test(lower) && /\bpayee\b/i.test(lower)) {
    return { fact: 'counterparty.is_new', op: 'eq', value: true };
  }
  if (/\b(?:confirmed\s+(?:as\s+a\s+)?fraud(?:ster)?|payee\s+is\s+confirmed\s+fraud)\b/i.test(lower)) {
    // Check if it says "is not" or "equals false"
    if (/\b(?:is not|equals false|is false)\b/i.test(lower)) {
      return { fact: 'counterparty.confirmed_fraud', op: 'eq', value: false };
    }
    return { fact: 'counterparty.confirmed_fraud', op: 'eq', value: true };
  }
  if (/\b(?:from|at|in)\s+(?:the\s+)?customer'?s?\s+home\b/i.test(lower) && !/\bhome\s+(?:city|district|geo)\s+(?:is|equals)\b/i.test(lower)) {
    if (/\b(?:not|outside|away)\b/i.test(lower)) {
      return { fact: 'txn.geo_is_home', op: 'eq', value: false };
    }
    return { fact: 'txn.geo_is_home', op: 'eq', value: true };
  }

  // 2. is_missing
  if (/\bis missing(?: or null)?\s*$/i.test(masked)) {
    const factPart = masked.replace(/\bis missing(?: or null)?\s*$/i, '').trim();
    const fact = resolveFactPhrase(factPart);
    return { fact, op: 'is_missing', value: null };
  }

  // 3. contains_any
  const containsMatch = /^(.+?)\s+contains any of(?: these)?(?:,?\s*ignoring case)?\s*:\s*(.+)$/i.exec(masked);
  if (containsMatch) {
    const fact = resolveFactPhrase(containsMatch[1]);
    const list = parseValueList(containsMatch[2], quotes);
    return { fact, op: 'contains_any', value: list };
  }

  // 4. in / not_in
  const notInMatch = /^(.+?)\s+is none of(?: these)?\s*:?\s*(.+)$/i.exec(masked);
  if (notInMatch) {
    const fact = resolveFactPhrase(notInMatch[1]);
    const list = parseValueList(notInMatch[2], quotes);
    return { fact, op: 'not_in', value: list };
  }

  const inMatch = /^(.+?)\s+is one of(?: these)?\s*:?\s*(.+)$/i.exec(masked);
  if (inMatch) {
    const fact = resolveFactPhrase(inMatch[1]);
    const list = parseValueList(inMatch[2], quotes);
    return { fact, op: 'in', value: list };
  }

  // 5. Numeric comparison operators (gte, lte, gt, lt)
  const numericPatterns: Array<[RegExp, RuleOperator]> = [
    // "60 minutes ago or less" / "50000 Taka or less" / "10 or less"
    [/^(.+?)\s+(?:is|was|has\s+been)?\s*(-?\d+)(?:\s*(?:Taka|BDT|minutes?|mins?|days?|times?|%|percent))?(?:\s+ago)?\s+or less\s*$/i, 'lte'],
    // "50000 Taka or more" / "2 or more times"
    [/^(.+?)\s+(?:is|was|has\s+been)?\s*(-?\d+)(?:\s*(?:Taka|BDT|minutes?|mins?|days?|times?|%|percent))?(?:\s+ago)?\s+or more(?:\s+times?)?\s*(.*)$/i, 'gte'],
    // "at least 50000 Taka"
    [/^(.+?)\s+(?:is|was|has\s+been)?\s*at least\s+(-?\d+)(?:\s*(?:Taka|BDT|minutes?|mins?|days?|times?|%|percent))?(?:\s+ago)?\s*(.*)$/i, 'gte'],
    // "no more than X" / "at most X"
    [/^(.+?)\s+(?:is|was|has\s+been)?\s*(?:no more than|at most)\s+(-?\d+)(?:\s*(?:Taka|BDT|minutes?|mins?|days?|times?|%|percent))?(?:\s+ago)?\s*(.*)$/i, 'lte'],
    // "more than X" / "greater than X"
    [/^(.+?)\s+(?:is|was|has\s+been)?\s*(?:more than|greater than)\s+(-?\d+)(?:\s*(?:Taka|BDT|minutes?|mins?|days?|times?|%|percent))?(?:\s+ago)?\s*(.*)$/i, 'gt'],
    // "less than X" / "fewer than X"
    [/^(.+?)\s+(?:is|was|has\s+been)?\s*(?:less than|fewer than)\s+(-?\d+)(?:\s*(?:Taka|BDT|minutes?|mins?|days?|times?|%|percent))?(?:\s+ago)?\s*(.*)$/i, 'lt'],
  ];

  for (const [pat, op] of numericPatterns) {
    const m = pat.exec(masked);
    if (m) {
      const factContext = `${m[1]} ${m[3] ?? ''}`.trim();
      const fact = resolveFactPhrase(factContext);
      const val = Number(m[2]);
      return { fact, op, value: val };
    }
  }

  // 6. neq: "is not equal to" / "is something other than" / "does not equal"
  const neqMatch = /^(.+?)\s+(?:is not equal to|is something other than|does not equal)\s+(.+)$/i.exec(masked);
  if (neqMatch) {
    const fact = resolveFactPhrase(neqMatch[1]);
    const val = parseLiteralValue(neqMatch[2], quotes) ?? mapPlainEnumValue(neqMatch[2]) ?? neqMatch[2].trim();
    return { fact, op: 'neq', value: val };
  }

  // 7. eq: "is equal to" / "equals" / "is" / "was"
  const eqMatch = /^(.+?)\s+(?:is equal to|equals|is|was)\s+(.+)$/i.exec(masked);
  if (eqMatch) {
    const fact = resolveFactPhrase(eqMatch[1]);
    const rhsRaw = eqMatch[2].trim();
    const val = parseLiteralValue(rhsRaw, quotes) ?? mapPlainEnumValue(rhsRaw);
    if (val !== undefined) {
      return { fact, op: 'eq', value: val };
    }
  }

  // 8. Plain enum shorthand without "is", e.g. "sent by RTGS", "elderly customers"
  if (/\bsent by (npsb|beftn|rtgs)\b/i.test(lower)) {
    const m = /\bsent by (npsb|beftn|rtgs)\b/i.exec(lower)!;
    return { fact: 'event.rail', op: 'eq', value: m[1].toUpperCase() };
  }
  if (/\binternal transfer\b/i.test(lower)) {
    return { fact: 'event.rail', op: 'eq', value: 'INTERNAL' };
  }

  // Unknown or unparsed leaf -> treat as unknown missing fact
  const fallbackVal = extractTrailingNumber(masked) ?? true;
  return { fact: resolveFactPhrase(masked), op: 'eq', value: fallbackVal as ConditionValue };
}

function extractTrailingNumber(s: string): number | undefined {
  const m = /\b(-?\d+)\b/.exec(s);
  return m ? Number(m[1]) : undefined;
}

function extractWindowMinutes(s: string): number | null {
  const m = /\b(?:in|over|during)\s+(?:the\s+)?(?:last|past)?\s*(\d+)\s+minutes?(?:\s+before\s+this(?:\s+(?:one|event))?)?\b/i.exec(s)
    ?? /\b(\d+)\s+minutes?\s+before\s+this\b/i.exec(s);
  return m ? Number(m[1]) : null;
}

/**
 * Maps an English fact/feature description to its exact official keyword in Rule Language §2,
 * or to `unknown.<slug>` if the phrase or window is not in the official table.
 */
export function resolveFactPhrase(rawPhrase: string): string {
  const s = rawPhrase.toLowerCase().trim();
  const win = extractWindowMinutes(s);

  // --- Built-in facts ---
  if (/\b(?:available\s+balance|account'?s?\s+balance|account\s+balance)\b/.test(s)) {
    return 'account.balance';
  }
  if (/\b(?:dhaka\s+hour|hour\s+a\s+clock\s+in\s+dhaka|hour\s+of\s+the\s+(?:event|transaction)|transaction\s+hour)\b/.test(s)) {
    return 'txn.hour';
  }
  if (/\b(?:geo\s+is\s+home|whether\s+(?:the\s+)?(?:event|transaction)\s+is\s+(?:at|from)\s+(?:the\s+)?home|same\s+as\s+(?:the\s+)?customer'?s?\s+home)\b/.test(s)) {
    return 'txn.geo_is_home';
  }
  if (/\b(?:percent(?:age)?\s+of\s+(?:the\s+)?(?:customer'?s?\s+)?(?:average\s+)?monthly\s+out(?:going)?|amount_pct_of_monthly_avg)\b/.test(s)) {
    return 'txn.amount_pct_of_monthly_avg';
  }
  if (/\b(?:payee\s+(?:is\s+)?new|whether\s+the\s+payee\s+is\s+new|never\s+paid\s+before)\b/.test(s)) {
    return 'counterparty.is_new';
  }
  if (/\b(?:days?\s+(?:ago\s+)?(?:the\s+)?customer\s+first\s+paid|first_seen_days)\b/.test(s)) {
    return 'counterparty.first_seen_days';
  }
  if (/\b(?:confirmed\s+fraud|confirmed\s+as\s+a\s+fraudster)\b/.test(s)) {
    return 'counterparty.confirmed_fraud';
  }
  if (/\bminutes?\b.*\bbeneficiary\b/.test(s)) {
    return 'counterparty.mins_since_beneficiary_add';
  }

  // --- Historical features: mins_since_* ---
  if (/\bsim\s+(?:was\s+)?swapped\b|\blatest\s+sim\s+swap\b|\bminutes?\s+since\s+(?:the\s+)?(?:latest\s+)?sim\s+swap\b/.test(s)) {
    return 'f.mins_since_sim_swap';
  }
  if (/\bminutes?\s+since\b.*\bdevice\s+change\b|\bdevice\s+was\s+changed\b/.test(s)) {
    return 'f.mins_since_device_change';
  }
  if (/\bminutes?\s+since\b.*\bfailed\s+login\b/.test(s)) {
    return 'f.mins_since_fail';
  }
  if (/\bminutes?\s+since\b.*\b(?:successful\s+)?login\b/.test(s)) {
    return 'f.mins_since_login';
  }
  if (/\bminutes?\s+since\b.*\boutgoing\s+payment\b/.test(s)) {
    return 'f.mins_since_out';
  }
  if (/\bminutes?\s+since\b.*\bpassword\s+reset\b|\bpassword\s+was\s+reset\b/.test(s)) {
    return 'f.mins_since_reset';
  }

  // --- Historical features: last_value ---
  if (/\blast\s+out(?:going)?\s+memo\b|\bmemo\s+of\s+the\s+latest\s+(?:earlier\s+)?(?:transfer|outgoing)\s+or\s+mfs\b/.test(s)) {
    return 'f.last_out_memo';
  }
  if (/\b(?:latest|last)\s+(?:earlier\s+)?(?:transfer'?s?\s+)?memo\b/.test(s) && /\b(?:latest|last|earlier)\b/.test(s)) {
    return 'f.last_memo';
  }
  if (/\b(?:latest|last)\s+(?:earlier\s+)?(?:password\s+)?reset\s+method\b/.test(s)) {
    return 'f.last_reset_method';
  }
  if (/\b(?:latest|last)\s+(?:earlier\s+)?new\s+device\b/.test(s)) {
    return 'f.new_device';
  }

  // --- Historical features: windowed ---
  if (win !== null) {
    // Outgoing payments (always named with their 4 kinds per §1.7)
    if (/\boutgoing\s+payments?\b/.test(s)) {
      if (/\b(?:sum|total\s+amount)\b/.test(s)) {
        if (/\bincluding\s+(?:the\s+)?current\b|\bthis\s+event\s+also\s+counts\b/.test(s)) {
          return win === 30 ? 'f.out_sum_30m_inc' : `unknown.out_sum_${win}m_inc`;
        }
        return [15, 30, 60, 90].includes(win) ? `f.out_sum_${win}m` : `unknown.out_sum_${win}m`;
      }
      if (win === 60) return 'f.out_cnt_60m';
      return [10, 15, 20, 25, 30].includes(win) ? `f.out_count_${win}m` : `unknown.out_count_${win}m`;
    }

    // Failed logins
    if (/\bfailed\s+(?:to\s+log\s+in|logins?)\b/.test(s)) {
      if (/\bsame\s+device\b/.test(s)) {
        return win === 30 ? 'f.dev_fail_30m' : `unknown.dev_fail_${win}m`;
      }
      if (win === 25) return 'f.failed_25m';
      return [20, 30, 45, 60].includes(win) ? `f.failed_logins_${win}m` : `unknown.failed_logins_${win}m`;
    }

    // MFS agents
    if (/\bdifferent\b.*\bagents?\b/.test(s)) {
      return win === 90 ? 'f.agents_90m' : `unknown.agents_${win}m`;
    }

    // Bill payments
    if (/\bbill\s+payments?\b/.test(s)) {
      return win === 20 ? 'f.bills_20m' : `unknown.bills_${win}m`;
    }

    // Card payments
    if (/\bcard\s+payments?\b/.test(s)) {
      if (/\b(?:largest|max(?:imum)?)\b/.test(s)) {
        if (win === 120) return 'f.card_max_120m';
        if (win === 30) return 'f.card_max_30m';
        return `unknown.card_max_${win}m`;
      }
      if (/\b100\b|\bat\s+most\s+100\b|\bsmall\b/.test(s)) {
        return win === 10 ? 'f.small_card_10m' : `unknown.small_card_${win}m`;
      }
      if (win === 5) return 'f.card_cnt_5m';
      if (win === 10) return 'f.card_count_10m';
      if (win === 15) return 'f.card_txn_15m';
      if (win === 30) return 'f.card_30m';
      return `unknown.card_${win}m`;
    }

    // MFS cash-outs
    if (/\bmfs\s+cash-?outs?\b/.test(s)) {
      if (/\b(?:largest|max(?:imum)?)\b/.test(s)) {
        return win === 45 ? 'f.cash_max_45m' : `unknown.cash_max_${win}m`;
      }
      if (/\bsame\s+customer\b/.test(s)) {
        return win === 60 ? 'f.cash_count_60m' : `unknown.cash_count_${win}m`;
      }
      if (/\bsame\s+account\b/.test(s)) {
        return win === 10 ? 'f.cashouts_10m' : `unknown.cashouts_${win}m`;
      }
    }

    // Device big transfers/cashouts
    if (/\bsame\s+device\b/.test(s) && /\b10000\b/.test(s)) {
      return win === 60 ? 'f.dev_big_60m' : `unknown.dev_big_${win}m`;
    }

    // Different customers on same device
    if (/\bdifferent\s+(?:customers?|people)\b/.test(s) && /\bsame\s+device\b/.test(s)) {
      return win === 60 ? 'f.dev_people_60m' : `unknown.dev_people_${win}m`;
    }

    // Different devices on same customer
    if (/\bdifferent\s+devices?\b/.test(s) && /\bsame\s+customer\b/.test(s)) {
      return win === 60 ? 'f.devices_60m' : `unknown.devices_${win}m`;
    }

    // Customer amount 60m (transfers or logins)
    if (/\bsum\b/.test(s) && /\btransfers?\s+or\s+logins?\b/.test(s)) {
      return win === 60 ? 'f.cust_amt_60m' : `unknown.cust_amt_${win}m`;
    }

    // Payee senders / payers
    if (/\bdifferent\b.*\b(?:accounts?|senders?|payers?)\b/.test(s) && /\bsame\s+payee\b/.test(s)) {
      if (/\b(?:current\s+event\s+(?:also\s+)?counts|including\s+current)\b/.test(s)) {
        if (win === 15) return 'f.senders_15m';
        if (win === 30) return 'f.cp_senders_30m';
        if (win === 60) return 'f.senders_to_cp_60m';
      } else {
        if (win === 60) return 'f.payers_60m';
        if (win === 30) return 'f.cp_senders_30m';
        if (win === 15) return 'f.senders_15m';
      }
      return `unknown.cp_senders_${win}m`;
    }

    // Outgoing new payee sum 90m
    if (/\bsum\b/.test(s) && /\bnew\s+payee\b|\bfirst_seen\b/.test(s)) {
      return win === 90 ? 'f.out_new_sum_90m' : `unknown.out_new_sum_${win}m`;
    }

    // Transfer max 60m
    if (/\b(?:largest|max(?:imum)?)\b/.test(s) && /\btransfers?\b/.test(s)) {
      return win === 60 ? 'f.tr_max_60m' : `unknown.tr_max_${win}m`;
    }

    // Any other windowed feature not in §2 -> unknown
    return `unknown.windowed_${win}m`;
  }

  // --- Event fields: event.* ---
  if (/\bevent\s+type\b|\btype\s+of\s+(?:the\s+)?event\b/.test(s)) return 'event.type';
  if (/\b(?:the\s+)?amount\b/.test(s)) return 'event.amount';
  if (/\brail\b|\btransfer\s+rail\b/.test(s)) return 'event.rail';
  if (/\bmemo\b/.test(s)) return 'event.memo';
  if (/\bcustomer'?s?\s+segment\b|\bsegment\b/.test(s)) return 'event.customer.segment';
  if (/\bage\s+band\b|\bcustomer'?s?\s+age\b/.test(s)) return 'event.customer.age_band';
  if (/\baccount\s+age\b|\bdays\s+since\s+the\s+account\s+was\s+opened\b/.test(s)) return 'event.customer.account_age_days';
  if (/\blast\s+active\s+days\b|\bdays\s+since\s+(?:the\s+)?customer'?s?\s+last\s+activity\b/.test(s)) return 'event.customer.last_active_days';
  if (/\baverage\s+monthly\s+out(?:going)?\b/.test(s)) return 'event.customer.avg_monthly_out';
  if (/\bhome\s+(?:city|district|geo)\b/.test(s)) return 'event.customer.home_geo';
  if (/\bcustomer'?s?\s+id\b/.test(s)) return 'event.customer.id';
  if (/\bmerchant'?s?\s+category\b|\bmerchant\s+category\b/.test(s)) return 'event.merchant.category';
  if (/\bmerchant'?s?\s+country\b|\bmerchant\s+country\b/.test(s)) return 'event.merchant.country';
  if (/\bmerchant'?s?\s+id\b|\bthe\s+merchant\b/.test(s)) return 'event.merchant.id';
  if (/\bentry\s+mode\b|\bhow\s+the\s+card\s+was\s+used\b/.test(s)) return 'event.entry_mode';
  if (/\bbiller\s+category\b|\bkind\s+of\s+bill\b/.test(s)) return 'event.biller_category';
  if (/\bsource\s+country\b|\bwhere\s+the\s+remittance\s+came\s+from\b/.test(s)) return 'event.source_country';
  if (/\bsalary\s+source\b|\bwho\s+paid\s+the\s+salary\b/.test(s)) return 'event.source';
  if (/\bpayee'?s?\s+bank\b|\bcounterparty\s+bank\b/.test(s)) return 'event.counterparty.bank';
  if (/\bpayee'?s?\s+name\b|\bcounterparty\s+name\b/.test(s)) return 'event.counterparty.name';
  if (/\bpayee'?s?\s+account\b|\bcounterparty\s+account\b/.test(s)) return 'event.counterparty.account_id';
  if (/\bfirst_seen\b|\bdate\s+this\s+customer\s+first\s+paid\b/.test(s)) return 'event.counterparty.first_seen';
  if (/\bbeneficiary'?s?\s+bank\b/.test(s)) return 'event.beneficiary.bank';
  if (/\bbeneficiary'?s?\s+name\b/.test(s)) return 'event.beneficiary.name';
  if (/\bbeneficiary'?s?\s+account\b/.test(s)) return 'event.beneficiary.account_id';
  if (/\bagent\b/.test(s)) return 'event.agent_id';
  if (/\bcard\b/.test(s)) return 'event.card_id';
  if (/\bold\s+device\b/.test(s)) return 'event.old_device_id';
  if (/\bnew\s+device\b/.test(s)) return 'event.new_device_id';
  if (/\bdevice\b/.test(s)) return 'event.device_id';
  if (/\breset\s+method\b|\bmethod\b/.test(s)) return 'event.method';
  if (/\bsuccess\b|\blogin\s+worked\b/.test(s)) return 'event.success';
  if (/\bgeo\b|\bcity\b|\bdistrict\b|\bwhere\s+this\s+event\s+was\s+made\b/.test(s)) return 'event.geo';
  if (/\baccount\b/.test(s)) return 'event.account_id';
  if (/\bverdict\b/.test(s)) return 'event.verdict';
  if (/\bref_seq\b/.test(s)) return 'event.ref_seq';

  const slug = s.replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'unknown';
  return `unknown.${slug}`;
}
