/**
 * Core domain types. All money is stored as integer cents (or, for per-unit
 * intermediate values, as exact fractional cents) to avoid floating-point drift.
 */

export const CHANNEL_IDS = [
  'store_clearance',
  'transfer',
  'off_price',
  'liquidation',
  'vendor_return',
  'donation',
  'recycle',
  'disposal',
] as const;

export type ChannelId = (typeof CHANNEL_IDS)[number];

export const CONDITIONS = ['new', 'open_box', 'damaged', 'unsellable'] as const;
export type Condition = (typeof CONDITIONS)[number];

/** One row per SKU / location / lot. */
export interface InventoryRecord {
  recordId: string;
  sku: string;
  productName: string;
  category: string;
  locationId: string;
  quantity: number; // positive integer
  unitCostCents: number; // acquisition cost
  originalRetailCents: number;
  ageDays: number;
  condition: Condition;
  /** Where the lot is routed today. null = unknown, which makes the baseline invalid. */
  currentChannel: ChannelId | null;
  allowedChannels: ChannelId[];
  currentDestination?: string;
  notes?: string;
}

/**
 * How a price-like value is expressed.
 *  - fixed:        cents per unit (the brief's default)
 *  - pct_retail:   fraction of the record's original retail price (0.35 = 35%)
 *  - pct_cost:     fraction of the record's unit cost (useful for vendor credits)
 */
export type ValueBasis = 'fixed' | 'pct_retail' | 'pct_cost';

/**
 * Channel economics for a category x condition x channel.
 * category '*' is a default that applies when no category-specific row exists.
 */
export interface ChannelAssumption {
  category: string; // or '*'
  condition: Condition;
  channelId: ChannelId;
  eligible: boolean;
  probabilityOfSale: number; // 0..1, within the channel's selling window
  salePrice: number; // cents if basis=fixed, otherwise a fraction
  salePriceBasis: ValueBasis;
  fallbackNetValue: number; // may be negative; net of its own downstream costs
  fallbackBasis: ValueBasis;
  transportCents: number; // per unit, incurred regardless of sale
  handlingCents: number;
  sellingCents: number;
  otherCents: number;
}

export type ChannelStatus =
  | 'eligible'
  | 'not_allowed' // record's allowed_channels prohibits it
  | 'condition_rule' // hard condition rule (e.g. unsellable goods cannot be resold)
  | 'assumption_ineligible' // assumption table marks it ineligible
  | 'missing_assumption'; // no assumption row found

export interface ChannelEvaluation {
  channelId: ChannelId;
  status: ChannelStatus;
  reason: string;
  /** Only present when an assumption was found (even if ineligible), for transparency. */
  components?: {
    probabilityOfSale: number;
    salePriceCents: number;
    fallbackNetCents: number;
    expectedProceedsCents: number; // p*price + (1-p)*fallback, exact
    totalCostCents: number;
  };
  /** Exact (possibly fractional) cents per unit. Present when components are present. */
  netPerUnitCents?: number;
  /** Rounded integer cents for the whole lot. */
  netTotalCents?: number;
}

export type BaselineStatus =
  | 'valid'
  | 'missing_current_channel'
  | 'current_not_allowed'
  | 'current_condition_rule'
  | 'current_ineligible'
  | 'current_missing_assumption';

export type FlagCode =
  | 'invalid_baseline'
  | 'no_eligible_channel'
  | 'missing_assumptions'
  | 'material_uplift';

export interface RecordResult {
  recordId: string;
  evaluations: ChannelEvaluation[];
  recommendedChannel: ChannelId | null;
  optimizedTotalCents: number | null;
  baselineStatus: BaselineStatus;
  baselineTotalCents: number | null;
  /** Only when baseline is valid and a recommendation exists. */
  upliftCents: number | null;
  /** True when the row can be used in baseline-vs-optimized comparisons. */
  comparable: boolean;
  flags: FlagCode[];
  explanation: string;
}

export interface EngineSettings {
  /** Uplift per lot at or above this is flagged as material. Default $100. */
  materialUpliftThresholdCents: number;
}

export const DEFAULT_SETTINGS: EngineSettings = {
  materialUpliftThresholdCents: 10_000,
};
