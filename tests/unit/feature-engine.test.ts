import { describe, it, expect } from 'vitest';
import { computeFeature } from '../../src/features/feature-engine.js';
import { NightWatchEvent } from '../../src/types/event.types.js';
import { ProcessedEventRecord } from '../../src/types/session.types.js';
import { parseDhakaTimestampMs } from '../../src/utils/timestamp.js';

const baseCustomer = {
  id: 'C-1',
  segment: 'SALARIED' as const,
  age_band: '26-35' as const,
  account_age_days: 500,
  last_active_days: 2,
  avg_monthly_out: 20000,
  home_geo: 'Dhaka',
};

function makeRecord(event: NightWatchEvent): ProcessedEventRecord {
  return {
    seq: event.seq,
    tsMs: parseDhakaTimestampMs(event.ts),
    event,
  };
}

describe('FeatureEngine', () => {
  it('applies inclusive [t - W, t] window boundaries and includeCurrent rules', () => {
    const history: ProcessedEventRecord[] = [
      makeRecord({
        session_id: 'S-1',
        seq: 2,
        type: 'MFS_CASHOUT',
        ts: '2026-12-10T22:00:00+06:00',
        received_at: '2026-12-10T22:00:00+06:00',
        customer: baseCustomer,
        account_id: 'A-1',
        amount: 1000,
        agent_id: 'AG-1',
        geo: 'Dhaka',
      }),
      makeRecord({
        session_id: 'S-1',
        seq: 3,
        type: 'TRANSFER',
        ts: '2026-12-10T22:20:00+06:00',
        received_at: '2026-12-10T22:20:00+06:00',
        customer: baseCustomer,
        account_id: 'A-1',
        amount: 2000,
        rail: 'NPSB',
        device_id: 'D-1',
        geo: 'Dhaka',
        counterparty: {
          account_id: 'X-1',
          bank: 'City Bank',
          name: 'Alice',
          first_seen: null,
        },
        memo: 'hello',
      }),
    ];

    const current: NightWatchEvent = {
      session_id: 'S-1',
      seq: 4,
      type: 'MFS_CASHOUT',
      ts: '2026-12-10T22:30:00+06:00',
      received_at: '2026-12-10T22:30:00+06:00',
      customer: baseCustomer,
      account_id: 'A-1',
      amount: 500,
      agent_id: 'AG-2',
      geo: 'Dhaka',
    };

    // Exactly 30m boundary (22:00:00 to 22:30:00) is included!
    expect(computeFeature('f.out_count_30m', current, history)).toBe(2);
    expect(computeFeature('f.out_count_10m', current, history)).toBe(1);
    expect(computeFeature('f.out_sum_30m', current, history)).toBe(3000);
    expect(computeFeature('f.out_sum_30m_inc', current, history)).toBe(3500);
    // f.agents_90m includes current! AG-1 + AG-2 = 2
    expect(computeFeature('f.agents_90m', current, history)).toBe(2);
    // f.last_memo looks only at TRANSFER
    expect(computeFeature('f.last_memo', current, history)).toBe('hello');
    // f.mins_since_out -> 22:20 to 22:30 = 10 mins
    expect(computeFeature('f.mins_since_out', current, history)).toBe(10);
    // Key missing on current event (card_id not on MFS_CASHOUT) -> null
    expect(computeFeature('f.card_30m', current, history)).toBeNull();
  });

  it('computes distinct counts, max, and unknown feature -> null', () => {
    const history: ProcessedEventRecord[] = [
      makeRecord({
        session_id: 'S-1',
        seq: 2,
        type: 'LOGIN',
        ts: '2026-12-10T22:00:00+06:00',
        received_at: '2026-12-10T22:00:00+06:00',
        customer: baseCustomer,
        device_id: 'D-1',
        geo: 'Dhaka',
        success: false,
      }),
      makeRecord({
        session_id: 'S-1',
        seq: 3,
        type: 'LOGIN',
        ts: '2026-12-10T22:05:30+06:00',
        received_at: '2026-12-10T22:05:30+06:00',
        customer: baseCustomer,
        device_id: 'D-2',
        geo: 'Dhaka',
        success: false,
      }),
    ];

    const current: NightWatchEvent = {
      session_id: 'S-1',
      seq: 4,
      type: 'TRANSFER',
      ts: '2026-12-10T22:10:00+06:00',
      received_at: '2026-12-10T22:10:00+06:00',
      customer: baseCustomer,
      account_id: 'A-1',
      amount: 500,
      rail: 'NPSB',
      device_id: 'D-1',
      geo: 'Dhaka',
      counterparty: {
        account_id: 'X-1',
        bank: 'City Bank',
        name: 'Alice',
        first_seen: null,
      },
    };

    expect(computeFeature('f.devices_60m', current, history)).toBe(2);
    expect(computeFeature('f.failed_logins_20m', current, history)).toBe(2);
    // 22:05:30 to 22:10:00 is 4.5 mins -> floored to 4
    expect(computeFeature('f.mins_since_fail', current, history)).toBe(4);
    expect(computeFeature('f.tr_max_60m', current, history)).toBeNull();
    expect(computeFeature('f.nonexistent_99m', current, history)).toBeNull();
  });
});
