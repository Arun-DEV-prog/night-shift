import { DecisionValue, FraudReasonCode } from '../types/event.types.js';

export interface ExtractedRuleParts {
  conditionText: string;
  decision: DecisionValue;
  reason: FraudReasonCode;
  freeze: boolean;
  stop: boolean;
}

export interface ProtectedText {
  text: string;
  quotes: string[];
}

/**
 * Replaces double-quoted string literals with __Q0__, __Q1__, ...
 * while preserving exact characters, case, spacing, and Unicode inside quotes.
 */
export function protectQuotes(input: string): ProtectedText {
  const quotes: string[] = [];
  let out = '';
  let i = 0;
  while (i < input.length) {
    if (input[i] === '"') {
      let j = i + 1;
      let buf = '';
      while (j < input.length) {
        if (input[j] === '\\' && j + 1 < input.length) {
          buf += input[j + 1];
          j += 2;
        } else if (input[j] === '"') {
          break;
        } else {
          buf += input[j];
          j += 1;
        }
      }
      if (j < input.length && input[j] === '"') {
        const idx = quotes.length;
        quotes.push(buf);
        out += `__Q${idx}__`;
        i = j + 1;
        continue;
      }
    }
    out += input[i];
    i += 1;
  }
  return { text: out, quotes };
}

export function restoreQuote(token: string, quotes: string[]): string {
  const m = /^__Q(\d+)__$/.exec(token.trim());
  if (!m) return token;
  return quotes[Number(m[1])] ?? token;
}

const REASON_PATTERNS: Array<[RegExp, FraudReasonCode]> = [
  [/\bwith no fraud reason\b/i, 'NONE'],
  [/\bas (?:an? )?account takeover\b/i, 'ACCOUNT_TAKEOVER'],
  [/\bas (?:a )?mule activity\b/i, 'MULE_ACTIVITY'],
  [/\bas (?:a )?social engineering scam\b/i, 'SOCIAL_ENGINEERING_SCAM'],
  [/\bas (?:a )?card testing\b/i, 'CARD_TESTING'],
  [/\bas (?:a )?dormant reactivation\b/i, 'DORMANT_REACTIVATION'],
];

const DECISION_PATTERNS: Array<[RegExp, DecisionValue]> = [
  [/\bapprove it\b/i, 'APPROVE'],
  [/\bhold it(?:\s+for the analysts)?\b/i, 'HOLD'],
  [/\bdecline it\b/i, 'DECLINE'],
];

/**
 * Splits a rule's English text into its condition text and its outcome (decision, reason, freeze, stop).
 */
export function extractRuleParts(rawText: string): ExtractedRuleParts | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const { text: masked, quotes } = protectQuotes(trimmed);

  // Extract stop flag
  let stop: boolean | null = null;
  let working = masked;

  const stopTrueRegex = /(?:,?\s*(?:and\s+)?(?:once that matches,?\s*)?(?:don't|do not) check any further rules\.?)/i;
  const stopFalseRegex = /(?:,?\s*(?:and\s+)?(?:once that matches,?\s*)?keep checking the rest\.?)/i;

  if (stopTrueRegex.test(working)) {
    stop = true;
    working = working.replace(stopTrueRegex, '');
  } else if (stopFalseRegex.test(working)) {
    stop = false;
    working = working.replace(stopFalseRegex, '');
  } else {
    return null;
  }

  // Extract freeze
  let freeze = false;
  const freezeRegex = /(?:,?\s*(?:and\s+)?freeze the account)/i;
  if (freezeRegex.test(working)) {
    freeze = true;
    working = working.replace(freezeRegex, '');
  }

  // Extract decision
  let decision: DecisionValue | null = null;
  for (const [pat, val] of DECISION_PATTERNS) {
    if (pat.test(working)) {
      decision = val;
      break;
    }
  }
  if (!decision) return null;

  // Extract reason
  let reason: FraudReasonCode | null = null;
  for (const [pat, val] of REASON_PATTERNS) {
    if (pat.test(working)) {
      reason = val;
      break;
    }
  }
  if (!reason) return null;

  // Now isolate conditionText by removing the outcome clause.
  // Case A: Outcome is at the end: "... , then <decision> ... " or "... <decision> ..."
  // Case B: Outcome is at the start: "<Decision> it <reason> [and freeze] when/if <condition>"
  let conditionText = '';

  const thenMatch = /\b(?:then\s+)?(?:approve|hold|decline)\s+it\b/i.exec(working);
  if (!thenMatch) return null;

  const beforeOutcome = working.slice(0, thenMatch.index).trim();
  const afterOutcomeStart = working.slice(thenMatch.index);

  if (beforeOutcome.length > 0 && !/^(?:if|when)\s*$/i.test(beforeOutcome)) {
    // Outcome is at the end
    conditionText = beforeOutcome
      .replace(/^(?:if|when)\s+/i, '')
      .replace(/[,.\s]+$/, '')
      .trim();
  } else {
    // Outcome is at the start; find "when" or "if" after the outcome
    const condStartMatch = /\b(?:when|if)\s+/i.exec(afterOutcomeStart);
    if (!condStartMatch) return null;
    conditionText = afterOutcomeStart
      .slice(condStartMatch.index + condStartMatch[0].length)
      .replace(/[,.\s]+$/, '')
      .trim();
  }

  // Restore quotes into conditionText
  let restored = conditionText;
  for (let i = 0; i < quotes.length; i++) {
    restored = restored.replace(`__Q${i}__`, `"${quotes[i].replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`);
  }

  if (!restored) return null;

  return {
    conditionText: restored,
    decision,
    reason,
    freeze: decision === 'DECLINE' ? freeze : false,
    stop,
  };
}
