import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createApp } from '../src/app.js';
import { deepEqual } from '../src/utils/deep-equal.js';

interface NightZeroDelivery {
  wave: 'seq' | 'ooo';
  block?: number;
  event: Record<string, unknown>;
  status: number;
  body: Record<string, unknown>;
}

interface NightZeroFixture {
  night: string;
  waves: Array<{ kind: string; order: number[] }>;
  deliveries: NightZeroDelivery[];
}

async function postJson(
  baseUrl: string,
  endpoint: string,
  payload: unknown
): Promise<{ status: number; body: unknown }> {
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = await res.json();
  return { status: res.status, body };
}

function compareResponse(
  expectedStatus: number,
  expectedBody: Record<string, unknown>,
  actualStatus: number,
  actualBody: unknown
): string | null {
  if (actualStatus !== expectedStatus) {
    return `HTTP status mismatch: expected ${expectedStatus}, got ${actualStatus}`;
  }
  if (actualBody === null || typeof actualBody !== 'object' || Array.isArray(actualBody)) {
    return `Response body is not an object`;
  }
  const actual = actualBody as Record<string, unknown>;

  const gradedFields = [
    'decision',
    'reason_codes',
    'matched_rules',
    'actions',
    'balance_after',
    'facts',
  ];

  for (const field of gradedFields) {
    if (Object.prototype.hasOwnProperty.call(expectedBody, field)) {
      if (!deepEqual(actual[field], expectedBody[field])) {
        return `Field "${field}" mismatch:\n  expected: ${JSON.stringify(expectedBody[field])}\n  actual:   ${JSON.stringify(actual[field])}`;
      }
    }
  }

  if (Object.prototype.hasOwnProperty.call(expectedBody, 'explanation')) {
    if (typeof actual.explanation !== 'string' || actual.explanation.length === 0) {
      return `Field "explanation" missing or empty on money event`;
    }
  }

  return null;
}

async function main(): Promise<void> {
  const fixturePath = path.resolve(process.cwd(), 'tests/fixtures/Night_Watch_Night_0.json');
  const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8')) as NightZeroFixture;

  const { app, sessionManager } = createApp();
  const server = http.createServer(app);

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind test server');
  }
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  let passed = 0;
  let failed = 0;
  let firstMismatch: string | null = null;

  try {
    // Check /health
    const healthRes = await fetch(`${baseUrl}/health`);
    const healthBody = await healthRes.json();
    if (healthRes.status !== 200 || !deepEqual(healthBody, { status: 'ok' })) {
      throw new Error(`/health failed: ${healthRes.status} ${JSON.stringify(healthBody)}`);
    }

    const deliveries = fixture.deliveries;
    let i = 0;
    while (i < deliveries.length) {
      const d = deliveries[i];
      if (d.wave === 'seq') {
        const res = await postJson(baseUrl, '/decide', d.event);
        const err = compareResponse(d.status, d.body, res.status, res.body);
        if (err) {
          failed++;
          const msg = `seq=${d.event.seq}: ${err}`;
          if (!firstMismatch) firstMismatch = msg;
          console.error(`FAIL ${msg}`);
        } else {
          passed++;
          console.log(`PASS seq=${d.event.seq} (${d.event.type})`);
        }
        i++;
      } else {
        // Group contiguous ooo block
        const blockId = d.block ?? 0;
        const blockDeliveries: NightZeroDelivery[] = [];
        while (
          i < deliveries.length &&
          deliveries[i].wave === 'ooo' &&
          (deliveries[i].block ?? 0) === blockId
        ) {
          blockDeliveries.push(deliveries[i]);
          i++;
        }

        // Send in wave order (e.g. [4, 3]) concurrently with slight stagger
        const waveOrder = fixture.waves[blockId]?.order;
        const ordered = waveOrder
          ? waveOrder
              .map((seq) => blockDeliveries.find((bd) => bd.event.seq === seq))
              .filter((x): x is NightZeroDelivery => x !== undefined)
          : blockDeliveries;

        const promises = ordered.map(async (item, idx) => {
          if (idx > 0) {
            await new Promise((r) => setTimeout(r, idx * 25));
          }
          const res = await postJson(baseUrl, '/decide', item.event);
          return { item, res };
        });

        const results = await Promise.all(promises);
        for (const { item, res } of results) {
          const err = compareResponse(item.status, item.body, res.status, res.body);
          if (err) {
            failed++;
            const msg = `seq=${item.event.seq} (ooo): ${err}`;
            if (!firstMismatch) firstMismatch = msg;
            console.error(`FAIL ${msg}`);
          } else {
            passed++;
            console.log(`PASS seq=${item.event.seq} (${item.event.type}, ooo)`);
          }
        }
      }
    }

    console.log('\n--- Night 0 Summary ---');
    console.log(`Total: ${passed + failed}, Passed: ${passed}, Failed: ${failed}`);
    if (firstMismatch) {
      console.error(`First mismatch: ${firstMismatch}`);
      process.exitCode = 1;
    }
  } finally {
    sessionManager.clearAllTimers();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
