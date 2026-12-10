import { EventType } from '../types/event.types.js';

export type FactDataType = 'integer' | 'string' | 'boolean';

export type FeatureAggregation =
  | 'count'
  | 'count_distinct'
  | 'sum'
  | 'max'
  | 'last_value'
  | 'mins_since';

export interface FeatureDefinition {
  name: string;
  dataType: FactDataType;
  aggregation: FeatureAggregation;
  eligibleEventTypes: ReadonlySet<EventType>;
  matchKeyPath: string; // e.g. 'account_id', 'customer.id', 'card_id', 'device_id', 'counterparty.account_id'
  windowMinutes: number | null; // null for mins_since or last_value
  includeCurrent: boolean;
  defaultIfNone: 0 | null; // 0 if none, or null (missing) if none
  targetFieldPath?: string; // for sum, max, count_distinct, last_value
  filter?: {
    minAmount?: number;
    maxAmount?: number;
    loginSuccess?: boolean;
    counterpartyFirstSeenMissing?: boolean;
  };
}

function makeFeature(def: FeatureDefinition): [string, FeatureDefinition] {
  return [def.name, def];
}

const OUTGOING_TYPES = new Set<EventType>(['TRANSFER', 'MFS_CASHOUT', 'CARD_TXN', 'BILL_PAY']);
const TRANSFER_ONLY = new Set<EventType>(['TRANSFER']);
const MFS_ONLY = new Set<EventType>(['MFS_CASHOUT']);
const CARD_ONLY = new Set<EventType>(['CARD_TXN']);
const BILL_ONLY = new Set<EventType>(['BILL_PAY']);
const LOGIN_ONLY = new Set<EventType>(['LOGIN']);
const SIM_SWAP_ONLY = new Set<EventType>(['SIM_SWAP']);
const DEVICE_CHANGE_ONLY = new Set<EventType>(['DEVICE_CHANGE']);
const PASSWORD_RESET_ONLY = new Set<EventType>(['PASSWORD_RESET']);
const TRANSFER_OR_MFS = new Set<EventType>(['TRANSFER', 'MFS_CASHOUT']);
const TRANSFER_OR_LOGIN = new Set<EventType>(['TRANSFER', 'LOGIN']);

const FEATURE_LIST: Array<[string, FeatureDefinition]> = [
  makeFeature({
    name: 'f.agents_90m',
    dataType: 'integer',
    aggregation: 'count_distinct',
    eligibleEventTypes: MFS_ONLY,
    matchKeyPath: 'account_id',
    windowMinutes: 90,
    includeCurrent: true,
    defaultIfNone: 0,
    targetFieldPath: 'agent_id',
  }),
  makeFeature({
    name: 'f.bills_20m',
    dataType: 'integer',
    aggregation: 'count',
    eligibleEventTypes: BILL_ONLY,
    matchKeyPath: 'account_id',
    windowMinutes: 20,
    includeCurrent: false,
    defaultIfNone: 0,
  }),
  makeFeature({
    name: 'f.card_30m',
    dataType: 'integer',
    aggregation: 'count',
    eligibleEventTypes: CARD_ONLY,
    matchKeyPath: 'card_id',
    windowMinutes: 30,
    includeCurrent: false,
    defaultIfNone: 0,
  }),
  makeFeature({
    name: 'f.card_cnt_5m',
    dataType: 'integer',
    aggregation: 'count',
    eligibleEventTypes: CARD_ONLY,
    matchKeyPath: 'card_id',
    windowMinutes: 5,
    includeCurrent: false,
    defaultIfNone: 0,
  }),
  makeFeature({
    name: 'f.card_count_10m',
    dataType: 'integer',
    aggregation: 'count',
    eligibleEventTypes: CARD_ONLY,
    matchKeyPath: 'card_id',
    windowMinutes: 10,
    includeCurrent: false,
    defaultIfNone: 0,
  }),
  makeFeature({
    name: 'f.card_max_120m',
    dataType: 'integer',
    aggregation: 'max',
    eligibleEventTypes: CARD_ONLY,
    matchKeyPath: 'card_id',
    windowMinutes: 120,
    includeCurrent: true,
    defaultIfNone: null,
    targetFieldPath: 'amount',
  }),
  makeFeature({
    name: 'f.card_max_30m',
    dataType: 'integer',
    aggregation: 'max',
    eligibleEventTypes: CARD_ONLY,
    matchKeyPath: 'card_id',
    windowMinutes: 30,
    includeCurrent: false,
    defaultIfNone: null,
    targetFieldPath: 'amount',
  }),
  makeFeature({
    name: 'f.card_txn_15m',
    dataType: 'integer',
    aggregation: 'count',
    eligibleEventTypes: CARD_ONLY,
    matchKeyPath: 'card_id',
    windowMinutes: 15,
    includeCurrent: false,
    defaultIfNone: 0,
  }),
  makeFeature({
    name: 'f.cash_count_60m',
    dataType: 'integer',
    aggregation: 'count',
    eligibleEventTypes: MFS_ONLY,
    matchKeyPath: 'customer.id',
    windowMinutes: 60,
    includeCurrent: false,
    defaultIfNone: 0,
  }),
  makeFeature({
    name: 'f.cash_max_45m',
    dataType: 'integer',
    aggregation: 'max',
    eligibleEventTypes: MFS_ONLY,
    matchKeyPath: 'account_id',
    windowMinutes: 45,
    includeCurrent: false,
    defaultIfNone: null,
    targetFieldPath: 'amount',
  }),
  makeFeature({
    name: 'f.cashouts_10m',
    dataType: 'integer',
    aggregation: 'count',
    eligibleEventTypes: MFS_ONLY,
    matchKeyPath: 'account_id',
    windowMinutes: 10,
    includeCurrent: false,
    defaultIfNone: 0,
  }),
  makeFeature({
    name: 'f.cp_senders_30m',
    dataType: 'integer',
    aggregation: 'count_distinct',
    eligibleEventTypes: TRANSFER_ONLY,
    matchKeyPath: 'counterparty.account_id',
    windowMinutes: 30,
    includeCurrent: true,
    defaultIfNone: 0,
    targetFieldPath: 'account_id',
  }),
  makeFeature({
    name: 'f.cust_amt_60m',
    dataType: 'integer',
    aggregation: 'sum',
    eligibleEventTypes: TRANSFER_OR_LOGIN,
    matchKeyPath: 'customer.id',
    windowMinutes: 60,
    includeCurrent: false,
    defaultIfNone: 0,
    targetFieldPath: 'amount',
  }),
  makeFeature({
    name: 'f.dev_big_60m',
    dataType: 'integer',
    aggregation: 'count',
    eligibleEventTypes: TRANSFER_OR_MFS,
    matchKeyPath: 'device_id',
    windowMinutes: 60,
    includeCurrent: false,
    defaultIfNone: 0,
    filter: { minAmount: 10000 },
  }),
  makeFeature({
    name: 'f.dev_fail_30m',
    dataType: 'integer',
    aggregation: 'count',
    eligibleEventTypes: LOGIN_ONLY,
    matchKeyPath: 'device_id',
    windowMinutes: 30,
    includeCurrent: false,
    defaultIfNone: 0,
    filter: { loginSuccess: false },
  }),
  makeFeature({
    name: 'f.dev_people_60m',
    dataType: 'integer',
    aggregation: 'count_distinct',
    eligibleEventTypes: TRANSFER_OR_LOGIN,
    matchKeyPath: 'device_id',
    windowMinutes: 60,
    includeCurrent: false,
    defaultIfNone: 0,
    targetFieldPath: 'customer.id',
  }),
  makeFeature({
    name: 'f.devices_60m',
    dataType: 'integer',
    aggregation: 'count_distinct',
    eligibleEventTypes: LOGIN_ONLY,
    matchKeyPath: 'customer.id',
    windowMinutes: 60,
    includeCurrent: false,
    defaultIfNone: 0,
    targetFieldPath: 'device_id',
  }),
  makeFeature({
    name: 'f.failed_25m',
    dataType: 'integer',
    aggregation: 'count',
    eligibleEventTypes: LOGIN_ONLY,
    matchKeyPath: 'customer.id',
    windowMinutes: 25,
    includeCurrent: false,
    defaultIfNone: 0,
    filter: { loginSuccess: false },
  }),
  ...[20, 30, 45, 60].map((n) =>
    makeFeature({
      name: `f.failed_logins_${n}m`,
      dataType: 'integer',
      aggregation: 'count',
      eligibleEventTypes: LOGIN_ONLY,
      matchKeyPath: 'customer.id',
      windowMinutes: n,
      includeCurrent: false,
      defaultIfNone: 0,
      filter: { loginSuccess: false },
    })
  ),
  makeFeature({
    name: 'f.last_memo',
    dataType: 'string',
    aggregation: 'last_value',
    eligibleEventTypes: TRANSFER_ONLY,
    matchKeyPath: 'account_id',
    windowMinutes: null,
    includeCurrent: false,
    defaultIfNone: null,
    targetFieldPath: 'memo',
  }),
  makeFeature({
    name: 'f.last_out_memo',
    dataType: 'string',
    aggregation: 'last_value',
    eligibleEventTypes: TRANSFER_OR_MFS,
    matchKeyPath: 'account_id',
    windowMinutes: null,
    includeCurrent: false,
    defaultIfNone: null,
    targetFieldPath: 'memo',
  }),
  makeFeature({
    name: 'f.last_reset_method',
    dataType: 'string',
    aggregation: 'last_value',
    eligibleEventTypes: PASSWORD_RESET_ONLY,
    matchKeyPath: 'customer.id',
    windowMinutes: null,
    includeCurrent: false,
    defaultIfNone: null,
    targetFieldPath: 'method',
  }),
  makeFeature({
    name: 'f.mins_since_device_change',
    dataType: 'integer',
    aggregation: 'mins_since',
    eligibleEventTypes: DEVICE_CHANGE_ONLY,
    matchKeyPath: 'customer.id',
    windowMinutes: null,
    includeCurrent: false,
    defaultIfNone: null,
  }),
  makeFeature({
    name: 'f.mins_since_fail',
    dataType: 'integer',
    aggregation: 'mins_since',
    eligibleEventTypes: LOGIN_ONLY,
    matchKeyPath: 'customer.id',
    windowMinutes: null,
    includeCurrent: false,
    defaultIfNone: null,
    filter: { loginSuccess: false },
  }),
  makeFeature({
    name: 'f.mins_since_login',
    dataType: 'integer',
    aggregation: 'mins_since',
    eligibleEventTypes: LOGIN_ONLY,
    matchKeyPath: 'customer.id',
    windowMinutes: null,
    includeCurrent: false,
    defaultIfNone: null,
    filter: { loginSuccess: true },
  }),
  makeFeature({
    name: 'f.mins_since_out',
    dataType: 'integer',
    aggregation: 'mins_since',
    eligibleEventTypes: OUTGOING_TYPES,
    matchKeyPath: 'account_id',
    windowMinutes: null,
    includeCurrent: false,
    defaultIfNone: null,
  }),
  makeFeature({
    name: 'f.mins_since_reset',
    dataType: 'integer',
    aggregation: 'mins_since',
    eligibleEventTypes: PASSWORD_RESET_ONLY,
    matchKeyPath: 'customer.id',
    windowMinutes: null,
    includeCurrent: false,
    defaultIfNone: null,
  }),
  makeFeature({
    name: 'f.mins_since_sim_swap',
    dataType: 'integer',
    aggregation: 'mins_since',
    eligibleEventTypes: SIM_SWAP_ONLY,
    matchKeyPath: 'customer.id',
    windowMinutes: null,
    includeCurrent: false,
    defaultIfNone: null,
  }),
  makeFeature({
    name: 'f.new_device',
    dataType: 'string',
    aggregation: 'last_value',
    eligibleEventTypes: DEVICE_CHANGE_ONLY,
    matchKeyPath: 'customer.id',
    windowMinutes: null,
    includeCurrent: false,
    defaultIfNone: null,
    targetFieldPath: 'new_device_id',
  }),
  makeFeature({
    name: 'f.out_cnt_60m',
    dataType: 'integer',
    aggregation: 'count',
    eligibleEventTypes: OUTGOING_TYPES,
    matchKeyPath: 'account_id',
    windowMinutes: 60,
    includeCurrent: false,
    defaultIfNone: 0,
  }),
  ...[10, 15, 20, 25, 30].map((n) =>
    makeFeature({
      name: `f.out_count_${n}m`,
      dataType: 'integer',
      aggregation: 'count',
      eligibleEventTypes: OUTGOING_TYPES,
      matchKeyPath: 'account_id',
      windowMinutes: n,
      includeCurrent: false,
      defaultIfNone: 0,
    })
  ),
  makeFeature({
    name: 'f.out_new_sum_90m',
    dataType: 'integer',
    aggregation: 'sum',
    eligibleEventTypes: TRANSFER_ONLY,
    matchKeyPath: 'account_id',
    windowMinutes: 90,
    includeCurrent: false,
    defaultIfNone: 0,
    targetFieldPath: 'amount',
    filter: { counterpartyFirstSeenMissing: true },
  }),
  makeFeature({
    name: 'f.out_sum_30m_inc',
    dataType: 'integer',
    aggregation: 'sum',
    eligibleEventTypes: OUTGOING_TYPES,
    matchKeyPath: 'account_id',
    windowMinutes: 30,
    includeCurrent: true,
    defaultIfNone: 0,
    targetFieldPath: 'amount',
  }),
  ...[15, 30, 60, 90].map((n) =>
    makeFeature({
      name: `f.out_sum_${n}m`,
      dataType: 'integer',
      aggregation: 'sum',
      eligibleEventTypes: OUTGOING_TYPES,
      matchKeyPath: 'account_id',
      windowMinutes: n,
      includeCurrent: false,
      defaultIfNone: 0,
      targetFieldPath: 'amount',
    })
  ),
  makeFeature({
    name: 'f.payers_60m',
    dataType: 'integer',
    aggregation: 'count_distinct',
    eligibleEventTypes: TRANSFER_ONLY,
    matchKeyPath: 'counterparty.account_id',
    windowMinutes: 60,
    includeCurrent: false,
    defaultIfNone: 0,
    targetFieldPath: 'account_id',
  }),
  makeFeature({
    name: 'f.senders_15m',
    dataType: 'integer',
    aggregation: 'count_distinct',
    eligibleEventTypes: TRANSFER_ONLY,
    matchKeyPath: 'counterparty.account_id',
    windowMinutes: 15,
    includeCurrent: true,
    defaultIfNone: 0,
    targetFieldPath: 'account_id',
  }),
  makeFeature({
    name: 'f.senders_to_cp_60m',
    dataType: 'integer',
    aggregation: 'count_distinct',
    eligibleEventTypes: TRANSFER_ONLY,
    matchKeyPath: 'counterparty.account_id',
    windowMinutes: 60,
    includeCurrent: true,
    defaultIfNone: 0,
    targetFieldPath: 'account_id',
  }),
  makeFeature({
    name: 'f.small_card_10m',
    dataType: 'integer',
    aggregation: 'count',
    eligibleEventTypes: CARD_ONLY,
    matchKeyPath: 'card_id',
    windowMinutes: 10,
    includeCurrent: false,
    defaultIfNone: 0,
    filter: { maxAmount: 100 },
  }),
  makeFeature({
    name: 'f.tr_max_60m',
    dataType: 'integer',
    aggregation: 'max',
    eligibleEventTypes: TRANSFER_ONLY,
    matchKeyPath: 'account_id',
    windowMinutes: 60,
    includeCurrent: false,
    defaultIfNone: null,
    targetFieldPath: 'amount',
  }),
];

export const FEATURE_REGISTRY: ReadonlyMap<string, FeatureDefinition> = new Map(FEATURE_LIST);
