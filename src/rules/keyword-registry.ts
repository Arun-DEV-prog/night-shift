import { FEATURE_REGISTRY, FactDataType } from '../features/feature-registry.js';

export type KeywordCategory = 'event_field' | 'builtin_fact' | 'feature';

export interface KeywordDefinition {
  keyword: string;
  category: KeywordCategory;
  dataType: FactDataType;
  includeInResponseFacts: boolean;
}

const EVENT_FIELD_DEFS: Array<[string, FactDataType]> = [
  ['event.type', 'string'],
  ['event.amount', 'integer'],
  ['event.account_id', 'string'],
  ['event.customer.id', 'string'],
  ['event.customer.segment', 'string'],
  ['event.customer.age_band', 'string'],
  ['event.customer.account_age_days', 'integer'],
  ['event.customer.last_active_days', 'integer'],
  ['event.customer.avg_monthly_out', 'integer'],
  ['event.customer.home_geo', 'string'],
  ['event.geo', 'string'],
  ['event.device_id', 'string'],
  ['event.rail', 'string'],
  ['event.memo', 'string'],
  ['event.counterparty.account_id', 'string'],
  ['event.counterparty.bank', 'string'],
  ['event.counterparty.name', 'string'],
  ['event.counterparty.first_seen', 'string'],
  ['event.agent_id', 'string'],
  ['event.card_id', 'string'],
  ['event.merchant.id', 'string'],
  ['event.merchant.category', 'string'],
  ['event.merchant.country', 'string'],
  ['event.entry_mode', 'string'],
  ['event.biller_category', 'string'],
  ['event.source', 'string'],
  ['event.source_country', 'string'],
  ['event.success', 'boolean'],
  ['event.old_device_id', 'string'],
  ['event.new_device_id', 'string'],
  ['event.method', 'string'],
  ['event.beneficiary.account_id', 'string'],
  ['event.beneficiary.bank', 'string'],
  ['event.beneficiary.name', 'string'],
  ['event.ref_seq', 'integer'],
  ['event.verdict', 'string'],
];

const BUILTIN_FACT_DEFS: Array<[string, FactDataType]> = [
  ['account.balance', 'integer'],
  ['txn.hour', 'integer'],
  ['txn.geo_is_home', 'boolean'],
  ['txn.amount_pct_of_monthly_avg', 'integer'],
  ['counterparty.is_new', 'boolean'],
  ['counterparty.first_seen_days', 'integer'],
  ['counterparty.confirmed_fraud', 'boolean'],
  ['counterparty.mins_since_beneficiary_add', 'integer'],
];

const entries: Array<[string, KeywordDefinition]> = [];

for (const [keyword, dataType] of EVENT_FIELD_DEFS) {
  entries.push([
    keyword,
    {
      keyword,
      category: 'event_field',
      dataType,
      includeInResponseFacts: false,
    },
  ]);
}

for (const [keyword, dataType] of BUILTIN_FACT_DEFS) {
  entries.push([
    keyword,
    {
      keyword,
      category: 'builtin_fact',
      dataType,
      includeInResponseFacts: true,
    },
  ]);
}

for (const [keyword, feat] of FEATURE_REGISTRY) {
  entries.push([
    keyword,
    {
      keyword,
      category: 'feature',
      dataType: feat.dataType,
      includeInResponseFacts: true,
    },
  ]);
}

export const KEYWORD_REGISTRY: ReadonlyMap<string, KeywordDefinition> = new Map(entries);

export function isOfficialKeyword(keyword: string): boolean {
  return KEYWORD_REGISTRY.has(keyword) || keyword.startsWith('event.');
}

export function shouldIncludeInResponseFacts(keyword: string): boolean {
  const def = KEYWORD_REGISTRY.get(keyword);
  return def !== undefined && def.includeInResponseFacts;
}
