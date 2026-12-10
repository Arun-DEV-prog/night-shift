import { NightWatchEvent } from '../types/event.types.js';
import { HoldRecord, SessionState } from '../types/session.types.js';
import { getDhakaHourKey } from '../utils/timestamp.js';

export function canTakeHold(session: SessionState, ts: string): boolean {
  const hourKey = getDhakaHourKey(ts);
  const used = session.holdCapacityByHour.get(hourKey) ?? 0;
  return used < session.holdCapacityPerHour;
}

export function consumeHoldCapacity(session: SessionState, ts: string): void {
  const hourKey = getDhakaHourKey(ts);
  const used = session.holdCapacityByHour.get(hourKey) ?? 0;
  session.holdCapacityByHour.set(hourKey, used + 1);
}

export function createHoldRecord(
  session: SessionState,
  event: NightWatchEvent & { account_id: string; amount: number }
): HoldRecord {
  const record: HoldRecord = {
    seq: event.seq,
    accountId: event.account_id,
    amount: BigInt(event.amount),
    status: 'OPEN',
    eventType: event.type,
    rail: event.type === 'TRANSFER' ? event.rail : undefined,
    counterpartyAccountId:
      event.type === 'TRANSFER' ? event.counterparty.account_id : undefined,
  };
  session.holds.set(event.seq, record);
  return record;
}
