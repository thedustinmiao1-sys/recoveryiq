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

/** Age bands used to vary channel economics by how long stock has been held. */
export const AGE_BANDS = ['0_90', '91_180', '181_365', '366_plus'] as const;
export type AgeBand = (typeof AGE_BANDS)[number];

export const AGE_BAND_LABELS: Record<AgeBand | '*', string> = {
  '0_90': '0–90 days',
  '91_180': '91–180 days',
  '181_365': '181–365 days',
  '366_plus': '366+ days',
  '*': 'any age',
};

export function ageBandFor(ageDays: number): AgeBand {
  if (ageDays <= 90) return '0_90';
  if (ageDays <= 180) return '91_180';
  if (ageDays <= 365) return '181_365';
  return '366_plus';
}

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
  /** Optional network context, used for breakdowns only. */
  region?: string;
  /** Warehouse that serves this store (or the warehouse itself for warehouse lots). */
  homeWarehouse?: string;
}

/** Lots whose location_id starts with "DC-" sit in a warehouse; everything else is a store. */
export const isWarehouseLocation = (locationId: string) => /^dc-/i.test(locationId.trim());

/**
 * How a price-like value is expressed.
 *  - fixed:        cents per unit (the brief's default)
 *  - pct_retail:   fraction of the record's original retail price (0.35 = 35%)
 *  - pct_cost:     fraction of the record's unit cost (useful for vendor credits)
 */
export type ValueBasis = 'fixed' | 'pct_retail' | 'pct_cost';

/**
 * Channel economics for a category x condition x age band x channel.
 * '*' in category or ageBand is a default. Lookup precedence, most specific first:
 *   (category, band) -> (category, *) -> (*, band) -> (*, *)
 * Category beats age band, so category rules (e.g. e-waste) are never
 * overridden by a generic aged-stock row.
 */
export interface ChannelAssumption {
  category: string; // or '*'
  condition: Condition;
  ageBand: AgeBand | '*';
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
  /** Which assumption row was used, e.g. "footwear / new / 181–365 days". */
  assumptionSource?: string;
  /** Only present when an assumption was found (even if ineligible), for transparency. */
  components?: {
    probabilityOfSale: number;
    salePriceCents: number;
    fallbackNetCents: number;
    expectedProceedsCents: number; // p*price + (1-p)*fallback, exact
    /** Per-unit freight between store and warehouse implied by where the lot sits now. */
    networkFreightCents: number;
    /** All per-unit costs, including network freight. */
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
  | 'material_uplift'
  /** Retail at or above the high-value threshold, currently headed to a flat (unmanifested) pallet. */
  | 'high_value_in_flat_pallet'
  /** Warehouse lot that the engine would send back to a store: it should never have shipped. */
  | 'send_back';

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
  /** Round-trip freight wasted when a warehouse lot belongs in a store (0 otherwise). */
  sendBackCostCents: number;
  flags: FlagCode[];
  explanation: string;
}

export interface EngineSettings {
  /** Uplift per lot at or above this is flagged as material. Default $100. */
  materialUpliftThresholdCents: number;
  /** Unit retail price at or above this counts as high value. Default $250. */
  highValueRetailCents: number;
  /** Per-unit freight and handling to move goods from a store to its warehouse. */
  storeToWarehouseCents: number;
  /** Per-unit freight, pick and handling to send goods from a warehouse back to a store. */
  warehouseToStoreCents: number;
}

export const DEFAULT_SETTINGS: EngineSettings = {
  materialUpliftThresholdCents: 10_000,
  highValueRetailCents: 25_000,
  storeToWarehouseCents: 250,
  warehouseToStoreCents: 450,
};
