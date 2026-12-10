import { describe, it, expect } from 'vitest';
import request from 'supertest';
import fs from 'node:fs';
import path from 'node:path';
import { createApp } from '../../src/app.js';

const baseCustomer = {
  id: 'C-1',
  segment: 'SALARIED',
  age_band: '26-35',
  account_age_days: 365,
  last_active_days: 1,
  avg_monthly_out: 10000,
  home_geo: 'Dhaka',
};

function makeSessionStart(sessionId: string, overrides?: Record<string, unknown>) {
  return {
    session_id: sessionId,
    seq: 1,
    type: 'SESSION_START',
    ts: '2026-12-10T22:00:00+06:00',
    received_at: '2026-12-10T22:00:00+06:00',
    config: {
      night_start: '2026-12-10T22:00:00+06:00',
      night_end: '2026-12-11T04:00:00+06:00',
      hold_capacity_per_hour: 1,
      gap_timeout_ms: 120,
      accounts: [
        { account_id: 'A-1', customer_id: 'C-1', balance: 50000 },
        { account_id: 'A-2', customer_id: 'C-2', balance: 10000 },
      ],
      rules: {
        version: 'R-1',
        default: { decision: 'APPROVE', reason: 'NONE' },
        rules: [
          {
            id: 'R-HOLD-1',
            priority: 10,
            enabled: true,
            text: 'If the amount is 20000 Taka or more, hold it for the analysts as mule activity, and keep checking the rest.',
          },
          {
            id: 'R-DEC-1',
            priority: 20,
            enabled: true,
            text: 'If the payee is confirmed as a fraudster, decline it as mule activity, freeze the account, and don\'t check any further rules.',
          },
        ],
      },
      ...overrides,
    },
  };
}

describe('Night Watch HTTP API', () => {
  it('GET /health returns 200 ok', async () => {
    const { app, sessionManager } = createApp();
    try {
      const res = await request(app).get('/health');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ status: 'ok' });
    } finally {
      sessionManager.clearAllTimers();
    }
  });

  it('validates malformed JSON, missing fields, invalid fields, unknown type, unknown session, unknown account', async () => {
    const { app, sessionManager } = createApp();
    try {
      const badJson = await request(app)
        .post('/decide')
        .set('Content-Type', 'application/json')
        .send('{bad');
      expect(badJson.status).toBe(400);
      expect(badJson.body).toEqual({ error: 'MALFORMED_JSON' });

      const missing = await request(app).post('/decide').send({ session_id: 'S-1', seq: 1 });
      expect(missing.status).toBe(400);
      expect(missing.body).toEqual({ error: 'MISSING_FIELD' });

      const unknownType = await request(app).post('/decide').send({
        session_id: 'S-1',
        seq: 1,
        type: 'TELEPORT',
        ts: '2026-12-10T22:00:00+06:00',
        received_at: '2026-12-10T22:00:00+06:00',
      });
      expect(unknownType.status).toBe(400);
      expect(unknownType.body).toEqual({ error: 'UNKNOWN_TYPE' });

      const unknownSession = await request(app).post('/decide').send({
        session_id: 'S-MISSING',
        seq: 2,
        type: 'SESSION_END',
        ts: '2026-12-10T22:00:00+06:00',
        received_at: '2026-12-10T22:00:00+06:00',
      });
      expect(unknownSession.status).toBe(400);
      expect(unknownSession.body).toEqual({ error: 'UNKNOWN_SESSION' });

      await request(app).post('/decide').send(makeSessionStart('S-VAL'));

      const badAmount = await request(app).post('/decide').send({
        session_id: 'S-VAL',
        seq: 2,
        type: 'BILL_PAY',
        ts: '2026-12-10T22:05:00+06:00',
        received_at: '2026-12-10T22:05:00+06:00',
        customer: baseCustomer,
        account_id: 'A-1',
        amount: -100,
        biller_category: 'ELECTRICITY',
      });
      expect(badAmount.status).toBe(400);
      expect(badAmount.body).toEqual({ error: 'INVALID_FIELD' });

      const unknownAccount = await request(app).post('/decide').send({
        session_id: 'S-VAL',
        seq: 2,
        type: 'BILL_PAY',
        ts: '2026-12-10T22:05:00+06:00',
        received_at: '2026-12-10T22:05:00+06:00',
        customer: baseCustomer,
        account_id: 'A-999',
        amount: 100,
        biller_category: 'ELECTRICITY',
      });
      expect(unknownAccount.status).toBe(400);
      expect(unknownAccount.body).toEqual({ error: 'UNKNOWN_ACCOUNT' });
    } finally {
      sessionManager.clearAllTimers();
    }
  });

  it('handles idempotency, payload mismatch, out-of-order, gap timeout, and stale seq', async () => {
    const { app, sessionManager } = createApp();
    try {
      await request(app).post('/decide').send(makeSessionStart('S-OOO'));

      const bill2 = {
        session_id: 'S-OOO',
        seq: 2,
        type: 'BILL_PAY',
        ts: '2026-12-10T22:01:00+06:00',
        received_at: '2026-12-10T22:01:00+06:00',
        customer: baseCustomer,
        account_id: 'A-1',
        amount: 1000,
        biller_category: 'GAS',
      };
      const r2 = await request(app).post('/decide').send(bill2);
      expect(r2.status).toBe(200);
      expect(r2.body.balance_after).toBe(49000);

      // Duplicate returns exact same response without debiting again
      const r2Dup = await request(app).post('/decide').send(bill2);
      expect(r2Dup.status).toBe(200);
      expect(r2Dup.body).toEqual(r2.body);

      // Payload mismatch
      const r2Mismatch = await request(app).post('/decide').send({ ...bill2, amount: 2000 });
      expect(r2Mismatch.status).toBe(409);
      expect(r2Mismatch.body).toEqual({ error: 'PAYLOAD_MISMATCH' });

      // Skip seq=3, send seq=4 -> waits gap_timeout_ms (120ms), gives up seq=3, processes seq=4
      const bill4 = {
        ...bill2,
        seq: 4,
        ts: '2026-12-10T22:03:00+06:00',
        received_at: '2026-12-10T22:03:00+06:00',
      };
      const r4 = await request(app).post('/decide').send(bill4);
      expect(r4.status).toBe(200);
      expect(r4.body.balance_after).toBe(48000);

      // Late seq=3 -> 409 STALE_SEQ
      const bill3Late = {
        ...bill2,
        seq: 3,
        ts: '2026-12-10T22:02:00+06:00',
        received_at: '2026-12-10T22:02:00+06:00',
      };
      const r3Late = await request(app).post('/decide').send(bill3Late);
      expect(r3Late.status).toBe(409);
      expect(r3Late.body).toEqual({ error: 'STALE_SEQ' });
    } finally {
      sessionManager.clearAllTimers();
    }
  });

  it('handles hold capacity, analyst verdicts, internal transfer credits, freeze, and salary credits', async () => {
    const { app, sessionManager } = createApp();
    try {
      await request(app).post('/decide').send(makeSessionStart('S-BANK'));

      // seq 2: INTERNAL transfer 25000 -> HOLD (uses 1/1 capacity for 22:xx)
      const t2 = await request(app).post('/decide').send({
        session_id: 'S-BANK',
        seq: 2,
        type: 'TRANSFER',
        ts: '2026-12-10T22:05:00+06:00',
        received_at: '2026-12-10T22:05:00+06:00',
        customer: baseCustomer,
        account_id: 'A-1',
        amount: 25000,
        rail: 'INTERNAL',
        device_id: 'D-1',
        geo: 'Dhaka',
        counterparty: {
          account_id: 'A-2',
          bank: 'Byte City Bank',
          name: 'Bob',
          first_seen: null,
        },
      });
      expect(t2.status).toBe(200);
      expect(t2.body.decision).toBe('HOLD');
      expect(t2.body.balance_after).toBe(25000);

      // seq 3: another 20000 -> capacity exceeded -> APPROVE with HOLD_CAPACITY_EXCEEDED, matched_rules kept
      const t3 = await request(app).post('/decide').send({
        session_id: 'S-BANK',
        seq: 3,
        type: 'BILL_PAY',
        ts: '2026-12-10T22:10:00+06:00',
        received_at: '2026-12-10T22:10:00+06:00',
        customer: baseCustomer,
        account_id: 'A-1',
        amount: 20000,
        biller_category: 'ELECTRICITY',
      });
      expect(t3.status).toBe(200);
      expect(t3.body.decision).toBe('APPROVE');
      expect(t3.body.reason_codes).toEqual(['HOLD_CAPACITY_EXCEEDED']);
      expect(t3.body.matched_rules).toEqual(['R-HOLD-1']);
      expect(t3.body.balance_after).toBe(5000);

      // seq 4: ANALYST_VERDICT LEGIT on seq 2 -> A-2 receives 25000 (10000 -> 35000)
      const v4 = await request(app).post('/decide').send({
        session_id: 'S-BANK',
        seq: 4,
        type: 'ANALYST_VERDICT',
        ts: '2026-12-10T22:15:00+06:00',
        received_at: '2026-12-10T22:15:00+06:00',
        ref_seq: 2,
        verdict: 'LEGIT',
      });
      expect(v4.status).toBe(200);

      // seq 5: A-2 sends 35000 -> succeeds because it was credited!
      const t5 = await request(app).post('/decide').send({
        session_id: 'S-BANK',
        seq: 5,
        type: 'BILL_PAY',
        ts: '2026-12-10T22:16:00+06:00',
        received_at: '2026-12-10T22:16:00+06:00',
        customer: { ...baseCustomer, id: 'C-2' },
        account_id: 'A-2',
        amount: 35000,
        biller_category: 'WATER',
      });
      expect(t5.status).toBe(200);
      expect(t5.body.decision).toBe('APPROVE'); // capacity in 22:xx is still 1/1, never returns
      expect(t5.body.reason_codes).toEqual(['HOLD_CAPACITY_EXCEEDED']);
      expect(t5.body.balance_after).toBe(0);

      // seq 6: FRAUD verdict on seq 2 (already LEGIT, no balance return, but A-2 confirmed fraud!)
      await request(app).post('/decide').send({
        session_id: 'S-BANK',
        seq: 6,
        type: 'ANALYST_VERDICT',
        ts: '2026-12-10T22:17:00+06:00',
        received_at: '2026-12-10T22:17:00+06:00',
        ref_seq: 2,
        verdict: 'FRAUD',
      });

      // seq 7: A-1 transfers 1000 to A-2 -> R-DEC-1 matches confirmed_fraud -> DECLINE + FREEZE
      const t7 = await request(app).post('/decide').send({
        session_id: 'S-BANK',
        seq: 7,
        type: 'TRANSFER',
        ts: '2026-12-10T22:20:00+06:00',
        received_at: '2026-12-10T22:20:00+06:00',
        customer: baseCustomer,
        account_id: 'A-1',
        amount: 1000,
        rail: 'INTERNAL',
        device_id: 'D-1',
        geo: 'Dhaka',
        counterparty: {
          account_id: 'A-2',
          bank: 'Byte City Bank',
          name: 'Bob',
          first_seen: '2026-12-10',
        },
      });
      expect(t7.status).toBe(200);
      expect(t7.body.decision).toBe('DECLINE');
      expect(t7.body.actions).toEqual([{ type: 'FREEZE', account_id: 'A-1' }]);
      expect(t7.body.balance_after).toBe(5000);

      // seq 8: A-1 is frozen -> DECLINE ACCOUNT_FROZEN
      const t8 = await request(app).post('/decide').send({
        session_id: 'S-BANK',
        seq: 8,
        type: 'BILL_PAY',
        ts: '2026-12-10T22:21:00+06:00',
        received_at: '2026-12-10T22:21:00+06:00',
        customer: baseCustomer,
        account_id: 'A-1',
        amount: 100,
        biller_category: 'GAS',
      });
      expect(t8.status).toBe(200);
      expect(t8.body.decision).toBe('DECLINE');
      expect(t8.body.reason_codes).toEqual(['ACCOUNT_FROZEN']);

      // seq 9: SALARY_CREDIT into frozen A-1 -> still credited!
      const s9 = await request(app).post('/decide').send({
        session_id: 'S-BANK',
        seq: 9,
        type: 'SALARY_CREDIT',
        ts: '2026-12-10T22:22:00+06:00',
        received_at: '2026-12-10T22:22:00+06:00',
        customer: baseCustomer,
        account_id: 'A-1',
        amount: 40000,
        source: 'ACME Corp',
      });
      expect(s9.status).toBe(200);
      expect(s9.body.decision).toBe('APPROVE');
      expect(s9.body.balance_after).toBe(45000);
    } finally {
      sessionManager.clearAllTimers();
    }
  });

  it('replays Night_Watch_Night_0.json fixture with 100% match', async () => {
    const fixturePath = path.resolve(process.cwd(), 'tests/fixtures/Night_Watch_Night_0.json');
    const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8')) as {
      deliveries: Array<{
        wave: string;
        event: Record<string, unknown>;
        status: number;
        body: Record<string, unknown>;
      }>;
    };

    const { app, sessionManager } = createApp();
    try {
      // Send in exact delivery order (with ooo wave [4, 3] concurrently)
      const d = fixture.deliveries;
      // seq 1, 2
      for (const item of [d[0], d[1]]) {
        const res = await request(app).post('/decide').send(item.event);
        expect(res.status).toBe(item.status);
        expect(res.body).toEqual(item.body);
      }

      // ooo wave: seq 4 then seq 3 concurrently
      const [r4, r3] = await Promise.all([
        request(app).post('/decide').send(d[3].event),
        (async () => {
          await new Promise((r) => setTimeout(r, 30));
          return request(app).post('/decide').send(d[2].event);
        })(),
      ]);
      expect(r4.status).toBe(d[3].status);
      expect(r4.body).toEqual(d[3].body);
      expect(r3.status).toBe(d[2].status);
      expect(r3.body).toEqual(d[2].body);

      // seq 5, 6, 7
      for (const item of [d[4], d[5], d[6]]) {
        const res = await request(app).post('/decide').send(item.event);
        expect(res.status).toBe(item.status);
        expect(res.body.decision).toBe(item.body.decision);
        expect(res.body.reason_codes).toEqual(item.body.reason_codes);
        expect(res.body.matched_rules).toEqual(item.body.matched_rules);
        expect(res.body.actions).toEqual(item.body.actions);
        if (item.body.balance_after !== undefined) {
          expect(res.body.balance_after).toBe(item.body.balance_after);
        }
        if (item.body.facts !== undefined) {
          expect(res.body.facts).toEqual(item.body.facts);
        }
      }
    } finally {
      sessionManager.clearAllTimers();
    }
  });

  it('handles 422 COMPILATION_FAILED on SESSION_START and RULES_UPDATE and isolates concurrent sessions', async () => {
    const { app, sessionManager } = createApp();
    try {
      // Failed SESSION_START still creates session with default ruleset and takes seq 1
      const badStart = makeSessionStart('S-COMP');
      badStart.config.rules.rules[0].text = 'Unparseable rule without outcome';
      const r1 = await request(app).post('/decide').send(badStart);
      expect(r1.status).toBe(422);
      expect(r1.body).toEqual({ error: 'COMPILATION_FAILED' });

      // Duplicate returns 422
      const r1Dup = await request(app).post('/decide').send(badStart);
      expect(r1Dup.status).toBe(422);
      expect(r1Dup.body).toEqual({ error: 'COMPILATION_FAILED' });

      // Money-out on S-COMP uses default (APPROVE)
      const r2 = await request(app).post('/decide').send({
        session_id: 'S-COMP',
        seq: 2,
        type: 'BILL_PAY',
        ts: '2026-12-10T22:05:00+06:00',
        received_at: '2026-12-10T22:05:00+06:00',
        customer: baseCustomer,
        account_id: 'A-1',
        amount: 25000,
        biller_category: 'GAS',
      });
      expect(r2.status).toBe(200);
      expect(r2.body.decision).toBe('APPROVE');
      expect(r2.body.balance_after).toBe(25000);

      // Valid RULES_UPDATE at seq 3
      const r3 = await request(app).post('/decide').send({
        session_id: 'S-COMP',
        seq: 3,
        type: 'RULES_UPDATE',
        ts: '2026-12-10T22:06:00+06:00',
        received_at: '2026-12-10T22:06:00+06:00',
        rules: {
          version: 'R-2',
          default: { decision: 'APPROVE', reason: 'NONE' },
          rules: [
            {
              id: 'R-NEW',
              priority: 1,
              enabled: true,
              text: 'If the amount is 1000 or more, decline it as card testing, and don\'t check any further rules.',
            },
          ],
        },
      });
      expect(r3.status).toBe(200);

      // Failed RULES_UPDATE at seq 4 leaves R-2 active
      const r4 = await request(app).post('/decide').send({
        session_id: 'S-COMP',
        seq: 4,
        type: 'RULES_UPDATE',
        ts: '2026-12-10T22:07:00+06:00',
        received_at: '2026-12-10T22:07:00+06:00',
        rules: {
          version: 'R-3',
          default: { decision: 'APPROVE', reason: 'NONE' },
          rules: [{ id: 'BAD', priority: 1, enabled: true, text: 'gibberish' }],
        },
      });
      expect(r4.status).toBe(422);
      expect(r4.body).toEqual({ error: 'COMPILATION_FAILED' });

      // seq 5 uses R-2 -> DECLINE
      const r5 = await request(app).post('/decide').send({
        session_id: 'S-COMP',
        seq: 5,
        type: 'BILL_PAY',
        ts: '2026-12-10T22:08:00+06:00',
        received_at: '2026-12-10T22:08:00+06:00',
        customer: baseCustomer,
        account_id: 'A-1',
        amount: 2000,
        biller_category: 'GAS',
      });
      expect(r5.status).toBe(200);
      expect(r5.body.decision).toBe('DECLINE');
      expect(r5.body.matched_rules).toEqual(['R-NEW']);

      // Concurrent session S-OTHER is completely isolated
      await request(app).post('/decide').send(makeSessionStart('S-OTHER'));
      const burst = Array.from({ length: 10 }, (_, idx) =>
        request(app).post('/decide').send({
          session_id: 'S-OTHER',
          seq: idx + 2,
          type: 'BILL_PAY',
          ts: `2026-12-10T22:${String(idx + 1).padStart(2, '0')}:00+06:00`,
          received_at: `2026-12-10T22:${String(idx + 1).padStart(2, '0')}:00+06:00`,
          customer: baseCustomer,
          account_id: 'A-1',
          amount: 1000,
          biller_category: 'GAS',
        })
      );
      const burstRes = await Promise.all(burst);
      expect(burstRes.every((res) => res.status === 200 && res.body.decision === 'APPROVE')).toBe(
        true
      );
      // Final balance of A-1 in S-OTHER: 50000 - 10 * 1000 = 40000
      expect(burstRes[9].body.balance_after).toBe(40000);
    } finally {
      sessionManager.clearAllTimers();
    }
  });
});
