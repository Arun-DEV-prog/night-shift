import { MONEY_OUT_TYPES, NightWatchEvent } from '../types/event.types.js';
import { CompiledRuleset, FactValue } from '../types/rules.types.js';
import { SessionState } from '../types/session.types.js';
import { isOfficialKeyword, shouldIncludeInResponseFacts } from '../rules/keyword-registry.js';
import {
  getDhakaCalendarDaysDiff,
  getDhakaHour,
  parseDhakaTimestampMs,
  wholeMinutesBetween,
} from '../utils/timestamp.js';
import { computeFeature, getDottedValue } from './feature-engine.js';

export interface ResolvedFactsResult {
  allFacts: Map<string, FactValue | undefined>;
  responseFacts: Record<string, FactValue>;
}

function resolveBuiltinFact(
  factName: string,
  event: NightWatchEvent,
  session: SessionState
): FactValue | undefined {
  const isMoneyOut = MONEY_OUT_TYPES.has(event.type);

  switch (factName) {
    case 'account.balance': {
      if (!isMoneyOut || typeof event.account_id !== 'string') return null;
      const bal = session.availableBalances.get(event.account_id);
      return bal !== undefined ? Number(bal) : null;
    }
    case 'txn.hour': {
      if (!isMoneyOut) return null;
      return getDhakaHour(event.ts);
    }
    case 'txn.geo_is_home': {
      if (!isMoneyOut) return null;
      if (
        typeof event.geo === 'string' &&
        event.customer !== null &&
        typeof event.customer === 'object' &&
        'home_geo' in event.customer &&
        typeof (event.customer as { home_geo?: unknown }).home_geo === 'string'
      ) {
        return event.geo === (event.customer as { home_geo: string }).home_geo;
      }
      return null;
    }
    case 'txn.amount_pct_of_monthly_avg': {
      if (
        !isMoneyOut ||
        typeof event.amount !== 'number' ||
        event.customer === null ||
        typeof event.customer !== 'object' ||
        typeof (event.customer as { avg_monthly_out?: unknown }).avg_monthly_out !== 'number'
      ) {
        return null;
      }
      const denom = Math.max(1, (event.customer as { avg_monthly_out: number }).avg_monthly_out);
      return Math.floor((event.amount * 100) / denom);
    }
    case 'counterparty.is_new': {
      if (event.type !== 'TRANSFER') return null;
      return event.counterparty.first_seen === null;
    }
    case 'counterparty.first_seen_days': {
      if (event.type !== 'TRANSFER') return null;
      if (event.counterparty.first_seen === null) return null;
      return getDhakaCalendarDaysDiff(event.counterparty.first_seen, event.ts);
    }
    case 'counterparty.confirmed_fraud': {
      if (event.type !== 'TRANSFER') return null;
      return session.confirmedFraudPayees.has(event.counterparty.account_id);
    }
    case 'counterparty.mins_since_beneficiary_add': {
      if (event.type !== 'TRANSFER') return null;
      const customerId = event.customer.id;
      const targetAcc = event.counterparty.account_id;
      const currentTsMs = parseDhakaTimestampMs(event.ts);
      for (let i = session.history.length - 1; i >= 0; i--) {
        const rec = session.history[i];
        if (rec.event.type !== 'BENEFICIARY_ADD') continue;
        if (
          rec.event.customer.id === customerId &&
          rec.event.beneficiary.account_id === targetAcc
        ) {
          return wholeMinutesBetween(rec.tsMs, currentTsMs);
        }
      }
      return null;
    }
    default:
      return undefined;
  }
}

export function resolveFactsForRuleset(
  event: NightWatchEvent,
  session: SessionState,
  ruleset: CompiledRuleset
): ResolvedFactsResult {
  const allFacts = new Map<string, FactValue | undefined>();
  const responseFacts: Record<string, FactValue> = {};

  for (const factName of ruleset.requiredFacts) {
    if (!isOfficialKeyword(factName)) {
      allFacts.set(factName, null);
      continue;
    }

    let value: FactValue | undefined;

    if (factName.startsWith('event.')) {
      const path = factName.slice('event.'.length);
      value = getDottedValue(event, path);
    } else if (factName.startsWith('f.')) {
      value = computeFeature(factName, event, session.history);
    } else {
      value = resolveBuiltinFact(factName, event, session);
    }

    const normalized: FactValue = value === undefined ? null : value;
    allFacts.set(factName, normalized);

    if (shouldIncludeInResponseFacts(factName)) {
      responseFacts[factName] = normalized;
    }
  }

  return { allFacts, responseFacts };
}
