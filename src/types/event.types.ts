export type EventType =
  | 'SESSION_START'
  | 'SESSION_END'
  | 'LOGIN'
  | 'SIM_SWAP'
  | 'DEVICE_CHANGE'
  | 'PASSWORD_RESET'
  | 'BENEFICIARY_ADD'
  | 'TRANSFER'
  | 'MFS_CASHOUT'
  | 'CARD_TXN'
  | 'BILL_PAY'
  | 'SALARY_CREDIT'
  | 'REMITTANCE_IN'
  | 'ANALYST_VERDICT'
  | 'RULES_UPDATE';

export const EVENT_TYPES: ReadonlySet<string> = new Set<EventType>([
  'SESSION_START',
  'SESSION_END',
  'LOGIN',
  'SIM_SWAP',
  'DEVICE_CHANGE',
  'PASSWORD_RESET',
  'BENEFICIARY_ADD',
  'TRANSFER',
  'MFS_CASHOUT',
  'CARD_TXN',
  'BILL_PAY',
  'SALARY_CREDIT',
  'REMITTANCE_IN',
  'ANALYST_VERDICT',
  'RULES_UPDATE',
]);

export const MONEY_IN_TYPES: ReadonlySet<EventType> = new Set<EventType>([
  'SALARY_CREDIT',
  'REMITTANCE_IN',
]);

export const MONEY_OUT_TYPES: ReadonlySet<EventType> = new Set<EventType>([
  'TRANSFER',
  'MFS_CASHOUT',
  'CARD_TXN',
  'BILL_PAY',
]);

export const MONEY_TYPES: ReadonlySet<EventType> = new Set<EventType>([
  ...MONEY_IN_TYPES,
  ...MONEY_OUT_TYPES,
]);

export type CustomerSegment =
  | 'STUDENT'
  | 'SALARIED'
  | 'BUSINESS'
  | 'ELDERLY'
  | 'EXPAT_FAMILY'
  | 'GENERAL';

export type AgeBand = '18-25' | '26-35' | '36-45' | '46-59' | '60+';

export type TransferRail = 'NPSB' | 'BEFTN' | 'RTGS' | 'INTERNAL';

export type CardEntryMode = 'ONLINE' | 'POS';

export type AnalystVerdictValue = 'FRAUD' | 'LEGIT';

export interface CustomerBlock {
  id: string;
  segment: CustomerSegment;
  age_band: AgeBand;
  account_age_days: number;
  last_active_days: number;
  avg_monthly_out: number;
  home_geo: string;
}

export interface CounterpartyBlock {
  account_id: string;
  bank: string;
  name: string;
  first_seen: string | null;
}

export interface BeneficiaryBlock {
  account_id: string;
  bank: string;
  name: string;
}

export interface MerchantBlock {
  id: string;
  category: string;
  country: string;
}

export interface AccountConfig {
  account_id: string;
  customer_id: string;
  balance: number;
}

export type DecisionValue = 'APPROVE' | 'HOLD' | 'DECLINE';

export type FraudReasonCode =
  | 'ACCOUNT_TAKEOVER'
  | 'MULE_ACTIVITY'
  | 'SOCIAL_ENGINEERING_SCAM'
  | 'CARD_TESTING'
  | 'DORMANT_REACTIVATION'
  | 'NONE';

export type SystemReasonCode =
  | 'ACCOUNT_FROZEN'
  | 'INSUFFICIENT_FUNDS'
  | 'HOLD_CAPACITY_EXCEEDED';

export type ReasonCode = FraudReasonCode | SystemReasonCode;

export interface RawRule {
  id: string;
  priority: number;
  enabled: boolean;
  text: string;
}

export interface RawRuleset {
  version: string;
  default: {
    decision: DecisionValue;
    reason: FraudReasonCode;
  };
  rules: RawRule[];
}

export interface SessionConfig {
  night_start: string;
  night_end: string;
  hold_capacity_per_hour: number;
  gap_timeout_ms: number;
  accounts: AccountConfig[];
  rules: RawRuleset;
}

export interface EventEnvelope {
  session_id: string;
  seq: number;
  type: EventType;
  ts: string;
  received_at: string;
  [key: string]: unknown;
}

export interface SessionStartEvent extends EventEnvelope {
  type: 'SESSION_START';
  config: SessionConfig;
}

export interface SessionEndEvent extends EventEnvelope {
  type: 'SESSION_END';
}

export interface LoginEvent extends EventEnvelope {
  type: 'LOGIN';
  customer: CustomerBlock;
  device_id: string;
  geo: string;
  success: boolean;
}

export interface SimSwapEvent extends EventEnvelope {
  type: 'SIM_SWAP';
  customer: CustomerBlock;
}

export interface DeviceChangeEvent extends EventEnvelope {
  type: 'DEVICE_CHANGE';
  customer: CustomerBlock;
  old_device_id: string;
  new_device_id: string;
}

export interface PasswordResetEvent extends EventEnvelope {
  type: 'PASSWORD_RESET';
  customer: CustomerBlock;
  device_id: string;
  method: string;
}

export interface BeneficiaryAddEvent extends EventEnvelope {
  type: 'BENEFICIARY_ADD';
  customer: CustomerBlock;
  beneficiary: BeneficiaryBlock;
}

export interface TransferEvent extends EventEnvelope {
  type: 'TRANSFER';
  customer: CustomerBlock;
  account_id: string;
  amount: number;
  rail: TransferRail;
  device_id: string;
  geo: string;
  counterparty: CounterpartyBlock;
  memo?: string | null;
}

export interface MfsCashoutEvent extends EventEnvelope {
  type: 'MFS_CASHOUT';
  customer: CustomerBlock;
  account_id: string;
  amount: number;
  agent_id: string;
  geo: string;
  memo?: string | null;
}

export interface CardTxnEvent extends EventEnvelope {
  type: 'CARD_TXN';
  customer: CustomerBlock;
  account_id: string;
  amount: number;
  card_id: string;
  merchant: MerchantBlock;
  entry_mode: CardEntryMode;
}

export interface BillPayEvent extends EventEnvelope {
  type: 'BILL_PAY';
  customer: CustomerBlock;
  account_id: string;
  amount: number;
  biller_category: string;
}

export interface SalaryCreditEvent extends EventEnvelope {
  type: 'SALARY_CREDIT';
  customer: CustomerBlock;
  account_id: string;
  amount: number;
  source: string;
}

export interface RemittanceInEvent extends EventEnvelope {
  type: 'REMITTANCE_IN';
  customer: CustomerBlock;
  account_id: string;
  amount: number;
  source_country: string;
}

export interface AnalystVerdictEvent extends EventEnvelope {
  type: 'ANALYST_VERDICT';
  ref_seq: number;
  verdict: AnalystVerdictValue;
}

export interface RulesUpdateEvent extends EventEnvelope {
  type: 'RULES_UPDATE';
  rules: RawRuleset;
}

export type NightWatchEvent =
  | SessionStartEvent
  | SessionEndEvent
  | LoginEvent
  | SimSwapEvent
  | DeviceChangeEvent
  | PasswordResetEvent
  | BeneficiaryAddEvent
  | TransferEvent
  | MfsCashoutEvent
  | CardTxnEvent
  | BillPayEvent
  | SalaryCreditEvent
  | RemittanceInEvent
  | AnalystVerdictEvent
  | RulesUpdateEvent;
