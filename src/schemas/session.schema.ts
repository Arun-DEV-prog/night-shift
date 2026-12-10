import { z } from 'zod';
import { isValidDhakaTimestamp } from '../utils/timestamp.js';

export const DecisionSchema = z.enum(['APPROVE', 'HOLD', 'DECLINE']);

export const FraudReasonSchema = z.enum([
  'ACCOUNT_TAKEOVER',
  'MULE_ACTIVITY',
  'SOCIAL_ENGINEERING_SCAM',
  'CARD_TESTING',
  'DORMANT_REACTIVATION',
  'NONE',
]);

export const RawRuleSchema = z
  .object({
    id: z.string().min(1),
    priority: z.number().int(),
    enabled: z.boolean(),
    text: z.string(),
  })
  .passthrough();

export const RawRulesetSchema = z
  .object({
    version: z.string().min(1),
    default: z
      .object({
        decision: DecisionSchema,
        reason: FraudReasonSchema,
      })
      .passthrough(),
    rules: z.array(RawRuleSchema),
  })
  .passthrough();

export const AccountConfigSchema = z
  .object({
    account_id: z.string().min(1),
    customer_id: z.string().min(1),
    balance: z.number().int().nonnegative(),
  })
  .passthrough();

export const DhakaTimestampSchema = z
  .string()
  .refine(isValidDhakaTimestamp, { message: 'Invalid Dhaka timestamp' });

export const SessionConfigSchema = z
  .object({
    night_start: DhakaTimestampSchema,
    night_end: DhakaTimestampSchema,
    hold_capacity_per_hour: z.number().int().nonnegative(),
    gap_timeout_ms: z.number().int().nonnegative(),
    accounts: z.array(AccountConfigSchema),
    rules: RawRulesetSchema,
  })
  .passthrough();
