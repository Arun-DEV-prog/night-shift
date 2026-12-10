import { NightWatchEvent } from '../types/event.types.js';
import { FactValue } from '../types/rules.types.js';
import { ProcessedEventRecord } from '../types/session.types.js';
import { parseDhakaTimestampMs, wholeMinutesBetween } from '../utils/timestamp.js';
import { FEATURE_REGISTRY, FeatureDefinition } from './feature-registry.js';

export function getDottedValue(obj: unknown, path: string): FactValue | undefined {
  const parts = path.split('.');
  let current: unknown = obj;
  for (const part of parts) {
    if (current === null || current === undefined || typeof current !== 'object') {
      return undefined;
    }
    if (Array.isArray(current)) {
      return undefined;
    }
    const rec = current as Record<string, unknown>;
    if (!Object.prototype.hasOwnProperty.call(rec, part)) {
      return undefined;
    }
    current = rec[part];
  }
  if (
    current === null ||
    typeof current === 'string' ||
    typeof current === 'number' ||
    typeof current === 'boolean'
  ) {
    return current;
  }
  return undefined;
}

function passesFilter(event: NightWatchEvent, def: FeatureDefinition): boolean {
  const f = def.filter;
  if (!f) return true;

  if (f.minAmount !== undefined) {
    const amt = getDottedValue(event, 'amount');
    if (typeof amt !== 'number' || amt < f.minAmount) return false;
  }
  if (f.maxAmount !== undefined) {
    const amt = getDottedValue(event, 'amount');
    if (typeof amt !== 'number' || amt > f.maxAmount) return false;
  }
  if (f.loginSuccess !== undefined) {
    const succ = getDottedValue(event, 'success');
    if (succ !== f.loginSuccess) return false;
  }
  if (f.counterpartyFirstSeenMissing) {
    const fs = getDottedValue(event, 'counterparty.first_seen');
    if (fs !== undefined && fs !== null) return false;
  }
  return true;
}

export function computeFeature(
  featureName: string,
  currentEvent: NightWatchEvent,
  history: readonly ProcessedEventRecord[]
): FactValue {
  const def = FEATURE_REGISTRY.get(featureName);
  if (!def) {
    return null;
  }

  const currentKey = getDottedValue(currentEvent, def.matchKeyPath);
  if (currentKey === undefined || currentKey === null) {
    return null;
  }

  const currentTsMs = parseDhakaTimestampMs(currentEvent.ts);
  const windowStartMs =
    def.windowMinutes !== null ? currentTsMs - def.windowMinutes * 60_000 : -Infinity;

  // For last_value and mins_since, scan history backwards (newest seq first)
  if (def.aggregation === 'last_value' || def.aggregation === 'mins_since') {
    for (let i = history.length - 1; i >= 0; i--) {
      const rec = history[i];
      if (!def.eligibleEventTypes.has(rec.event.type)) continue;
      const pastKey = getDottedValue(rec.event, def.matchKeyPath);
      if (pastKey === undefined || pastKey === null || pastKey !== currentKey) continue;
      if (!passesFilter(rec.event, def)) continue;

      if (def.aggregation === 'mins_since') {
        return wholeMinutesBetween(rec.tsMs, currentTsMs);
      }

      // last_value
      const val = def.targetFieldPath
        ? getDottedValue(rec.event, def.targetFieldPath)
        : undefined;
      return val === undefined ? null : val;
    }
    return null;
  }

  // Windowed aggregations: count, count_distinct, sum, max
  let count = 0;
  let sum = 0;
  let maxVal: number | null = null;
  const distinctValues =
    def.aggregation === 'count_distinct' ? new Set<string | number | boolean>() : null;

  const processCandidate = (ev: NightWatchEvent, tsMs: number): void => {
    if (!def.eligibleEventTypes.has(ev.type)) return;
    if (tsMs < windowStartMs || tsMs > currentTsMs) return;
    const key = getDottedValue(ev, def.matchKeyPath);
    if (key === undefined || key === null || key !== currentKey) return;
    if (!passesFilter(ev, def)) return;

    if (def.aggregation === 'count') {
      count += 1;
      return;
    }

    if (def.aggregation === 'count_distinct' && distinctValues && def.targetFieldPath) {
      const val = getDottedValue(ev, def.targetFieldPath);
      if (val !== undefined && val !== null) {
        distinctValues.add(val);
      }
      return;
    }

    if ((def.aggregation === 'sum' || def.aggregation === 'max') && def.targetFieldPath) {
      const val = getDottedValue(ev, def.targetFieldPath);
      if (typeof val === 'number') {
        if (def.aggregation === 'sum') {
          sum += val;
        } else {
          if (maxVal === null || val > maxVal) {
            maxVal = val;
          }
        }
      }
    }
  };

  for (let i = history.length - 1; i >= 0; i--) {
    const rec = history[i];
    if (rec.tsMs < windowStartMs) {
      break;
    }
    processCandidate(rec.event, rec.tsMs);
  }

  if (def.includeCurrent) {
    processCandidate(currentEvent, currentTsMs);
  }

  if (def.aggregation === 'count') return count;
  if (def.aggregation === 'count_distinct') return distinctValues ? distinctValues.size : 0;
  if (def.aggregation === 'sum') return sum;
  if (def.aggregation === 'max') return maxVal;

  return def.defaultIfNone;
}
