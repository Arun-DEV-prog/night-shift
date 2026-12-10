import { z } from 'zod';
import { EVENT_TYPES, NightWatchEvent } from '../types/event.types.js';
import { ErrorCode } from '../types/response.types.js';
import { isValidDateString } from '../utils/timestamp.js';
import { DhakaTimestampSchema, RawRulesetSchema, SessionConfigSchema } from './session.schema.js';

const CustomerSegmentSchema = z.enum([
  'STUDENT',
  'SALARIED',
  'BUSINESS',
  'ELDERLY',
  'EXPAT_FAMILY',
  'GENERAL',
]);

const AgeBandSchema = z.enum(['18-25', '26-35', '36-45', '46-59', '60+']);

const CustomerSchema = z
  .object({
    id: z.string().min(1),
    segment: CustomerSegmentSchema,
    age_band: AgeBandSchema,
    account_age_days: z.number().int().nonnegative(),
    last_active_days: z.number().int().nonnegative(),
    avg_monthly_out: z.number().int().nonnegative(),
    home_geo: z.string().min(1),
  })
  .passthrough();

const CounterpartySchema = z
  .object({
    account_id: z.string().min(1),
    bank: z.string().min(1),
    name: z.string(),
    first_seen: z
      .union([
        z.null(),
        z.string().refine(isValidDateString, { message: 'Invalid date YYYY-MM-DD' }),
      ]),
  })
  .passthrough();

const BeneficiarySchema = z
  .object({
    account_id: z.string().min(1),
    bank: z.string().min(1),
    name: z.string(),
  })
  .passthrough();

const MerchantSchema = z
  .object({
    id: z.string().min(1),
    category: z.string().min(1),
    country: z.string().min(1),
  })
  .passthrough();

const PositiveIntSchema = z.number().int().positive();
const NonEmptyStringSchema = z.string().min(1);

const EnvelopeSchema = z
  .object({
    session_id: NonEmptyStringSchema,
    seq: PositiveIntSchema,
    type: NonEmptyStringSchema,
    ts: DhakaTimestampSchema,
    received_at: DhakaTimestampSchema,
  })
  .passthrough();

const EventPayloadSchemas: Record<string, z.ZodTypeAny> = {
  SESSION_START: z.object({ config: SessionConfigSchema }).passthrough(),
  SESSION_END: z.object({}).passthrough(),
  LOGIN: z
    .object({
      customer: CustomerSchema,
      device_id: NonEmptyStringSchema,
      geo: NonEmptyStringSchema,
      success: z.boolean(),
    })
    .passthrough(),
  SIM_SWAP: z
    .object({
      customer: CustomerSchema,
    })
    .passthrough(),
  DEVICE_CHANGE: z
    .object({
      customer: CustomerSchema,
      old_device_id: NonEmptyStringSchema,
      new_device_id: NonEmptyStringSchema,
    })
    .passthrough(),
  PASSWORD_RESET: z
    .object({
      customer: CustomerSchema,
      device_id: NonEmptyStringSchema,
      method: NonEmptyStringSchema,
    })
    .passthrough(),
  BENEFICIARY_ADD: z
    .object({
      customer: CustomerSchema,
      beneficiary: BeneficiarySchema,
    })
    .passthrough(),
  TRANSFER: z
    .object({
      customer: CustomerSchema,
      account_id: NonEmptyStringSchema,
      amount: PositiveIntSchema,
      rail: z.enum(['NPSB', 'BEFTN', 'RTGS', 'INTERNAL']),
      device_id: NonEmptyStringSchema,
      geo: NonEmptyStringSchema,
      counterparty: CounterpartySchema,
      memo: z.union([z.string(), z.null()]).optional(),
    })
    .passthrough(),
  MFS_CASHOUT: z
    .object({
      customer: CustomerSchema,
      account_id: NonEmptyStringSchema,
      amount: PositiveIntSchema,
      agent_id: NonEmptyStringSchema,
      geo: NonEmptyStringSchema,
      memo: z.union([z.string(), z.null()]).optional(),
    })
    .passthrough(),
  CARD_TXN: z
    .object({
      customer: CustomerSchema,
      account_id: NonEmptyStringSchema,
      amount: PositiveIntSchema,
      card_id: NonEmptyStringSchema,
      merchant: MerchantSchema,
      entry_mode: z.enum(['ONLINE', 'POS']),
    })
    .passthrough(),
  BILL_PAY: z
    .object({
      customer: CustomerSchema,
      account_id: NonEmptyStringSchema,
      amount: PositiveIntSchema,
      biller_category: NonEmptyStringSchema,
    })
    .passthrough(),
  SALARY_CREDIT: z
    .object({
      customer: CustomerSchema,
      account_id: NonEmptyStringSchema,
      amount: PositiveIntSchema,
      source: NonEmptyStringSchema,
    })
    .passthrough(),
  REMITTANCE_IN: z
    .object({
      customer: CustomerSchema,
      account_id: NonEmptyStringSchema,
      amount: PositiveIntSchema,
      source_country: NonEmptyStringSchema,
    })
    .passthrough(),
  ANALYST_VERDICT: z
    .object({
      ref_seq: z.number().int(),
      verdict: z.enum(['FRAUD', 'LEGIT']),
    })
    .passthrough(),
  RULES_UPDATE: z
    .object({
      rules: RawRulesetSchema,
    })
    .passthrough(),
};

function isMissingValue(val: unknown): boolean {
  return val === undefined || val === null;
}

function classifyZodError(error: z.ZodError, rawBody: Record<string, unknown>): ErrorCode {
  for (const issue of error.issues) {
    // Walk rawBody along issue.path to check if the value was absent or null
    let current: unknown = rawBody;
    let missing = false;
    for (const segment of issue.path) {
      if (current === null || current === undefined || typeof current !== 'object') {
        missing = true;
        break;
      }
      if (Array.isArray(current)) {
        const idx = typeof segment === 'number' ? segment : Number(segment);
        if (!Number.isInteger(idx) || idx < 0 || idx >= current.length) {
          missing = true;
          break;
        }
        current = current[idx];
      } else {
        const record = current as Record<string, unknown>;
        const key = String(segment);
        if (!Object.prototype.hasOwnProperty.call(record, key)) {
          missing = true;
          break;
        }
        current = record[key];
      }
    }

    // Special case: counterparty.first_seen may be null, only absent is missing
    const pathStr = issue.path.join('.');
    if (pathStr === 'counterparty.first_seen') {
      if (missing) return 'MISSING_FIELD';
      return 'INVALID_FIELD';
    }

    if (missing || isMissingValue(current)) {
      return 'MISSING_FIELD';
    }

    if (issue.code === 'invalid_type' && issue.received === 'undefined') {
      return 'MISSING_FIELD';
    }
  }
  return 'INVALID_FIELD';
}

export type ValidationResult =
  | { ok: true; event: NightWatchEvent }
  | { ok: false; status: 400; error: ErrorCode };

export function validateEventPayload(body: unknown): ValidationResult {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, status: 400, error: 'MALFORMED_JSON' };
  }

  const raw = body as Record<string, unknown>;

  // 1. Check envelope required fields presence first
  const requiredEnvelope = ['session_id', 'seq', 'type', 'ts', 'received_at'] as const;
  for (const field of requiredEnvelope) {
    if (!Object.prototype.hasOwnProperty.call(raw, field) || isMissingValue(raw[field])) {
      return { ok: false, status: 400, error: 'MISSING_FIELD' };
    }
  }

  // 2. Check event type
  if (typeof raw.type !== 'string') {
    return { ok: false, status: 400, error: 'INVALID_FIELD' };
  }
  if (!EVENT_TYPES.has(raw.type)) {
    return { ok: false, status: 400, error: 'UNKNOWN_TYPE' };
  }

  // 3. Validate envelope field types/values
  const envResult = EnvelopeSchema.safeParse(raw);
  if (!envResult.success) {
    return {
      ok: false,
      status: 400,
      error: classifyZodError(envResult.error, raw),
    };
  }

  // 4. Validate type-specific fields
  const typeSchema = EventPayloadSchemas[raw.type];
  const typeResult = typeSchema.safeParse(raw);
  if (!typeResult.success) {
    return {
      ok: false,
      status: 400,
      error: classifyZodError(typeResult.error, raw),
    };
  }

  return { ok: true, event: raw as unknown as NightWatchEvent };
}
