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

export const BRAND_TIERS = ['private_label', 'national', 'premium', 'luxury'] as const;
export type BrandTier = (typeof BRAND_TIERS)[number];
export const BRAND_TIER_LABELS: Record<BrandTier, string> = {
  private_label: 'Private label',
  national: 'National brand',
  premium: 'Premium',
  luxury: 'Luxury',
};

/** One row per SKU / location / lot. */
export interface InventoryRecord {
  recordId: string;
  sku: string;
  productName: string;
  category: string;
  locationId: string;
  quantity: number; // positive integer
  /** Acquisition cost. null = missing in the source data: the lot is flagged and left out of rates. */
  unitCostCents: number | null;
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
  // --- Optional merchandise detail (department-store data) ---
  className?: string;
  brandTier?: BrandTier;
  /** Vendor name after cleanup (see normalizeVendor). */
  vendor?: string;
  /** Vendor name exactly as it arrived, when it differed from the cleaned name. */
  vendorRaw?: string;
  size?: string;
  color?: string;
  season?: string;
  /** Current ticket price after markdowns. Falls back to original retail when missing. */
  currentTicketCents?: number;
  markdownCount?: number;
  /** Per-unit freight for this lot; overrides the network defaults in settings. */
  freightToWarehouseCents?: number;
  freightToStoreCents?: number;
  /** Date the lot was identified as excess (store) or received (warehouse), YYYY-MM-DD. */
  identifiedDate?: string;
  /** Store the goods came from, for warehouse lots. */
  originStore?: string;
}

/** Lots whose location_id starts with "DC-" sit in a warehouse; everything else is a store. */
export const isWarehouseLocation = (locationId: string) => /^dc-/i.test(locationId.trim());

/**
 * How a price-like value is expressed.
 *  - fixed:        cents per unit (the brief's default)
 *  - pct_retail:   fraction of the record's original retail price (0.35 = 35%)
 *  - pct_cost:     fraction of the record's unit cost (useful for vendor credits)
 *  - pct_ticket:   fraction of the current ticket price after markdowns
 *                  (falls back to original retail when the ticket is unknown)
 */
export type ValueBasis = 'fixed' | 'pct_retail' | 'pct_cost' | 'pct_ticket';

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
  | 'missing_assumption' // no assumption row found
  | 'policy' // a channel rule for the brand tier forbids it
  | 'missing_data'; // the value depends on data the lot lacks (e.g. a credit based on a missing cost)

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
  | 'current_missing_assumption'
  | 'current_policy'
  | 'current_missing_data';

export type FlagCode =
  | 'invalid_baseline'
  | 'no_eligible_channel'
  | 'missing_assumptions'
  | 'material_uplift'
  /** Retail at or above the high-value threshold, currently headed to a flat (unmanifested) pallet. */
  | 'high_value_in_flat_pallet'
  /** Warehouse lot that the engine would send back to a store: it should never have shipped. */
  | 'send_back'
  /** Unit cost missing in the source data: excluded from recovery rates and uplift. */
  | 'missing_cost'
  /** Big enough that a VP must approve the move before anyone acts on it. */
  | 'needs_approval';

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
  /**
   * Round-trip cost, per unit, in five parts. Going to a DC costs outbound
   * freight + DC receiving and processing + storage; coming back costs return
   * freight + store handling. A lot's own freight figures (if present) replace
   * the two freight defaults only.
   */
  /** Outbound freight, store to DC. */
  storeToWarehouseCents: number;
  /** DC receiving, scanning and processing labor. */
  dcReceivingCents: number;
  /** DC storage while the lot waits for sale. */
  dcStorageCents: number;
  /** Return freight, DC to store. */
  warehouseToStoreCents: number;
  /** Store receiving, re-ticketing and putaway. */
  storeHandlingCents: number;
  /** Channels each brand tier may never use (brand protection, licensing). */
  tierPolicy: Record<BrandTier, ChannelId[]>;
  /** A changed recommendation on a lot worth at least this much at original retail needs VP approval. */
  approvalLotRetailCents: number;
}

export const DEFAULT_SETTINGS: EngineSettings = {
  materialUpliftThresholdCents: 10_000,
  highValueRetailCents: 25_000,
  storeToWarehouseCents: 150,
  dcReceivingCents: 60,
  dcStorageCents: 40,
  warehouseToStoreCents: 300,
  storeHandlingCents: 150,
  tierPolicy: {
    private_label: [],
    national: [],
    premium: ['liquidation'],
    luxury: ['liquidation', 'donation'],
  },
  approvalLotRetailCents: 1_000_000,
};

/** Per-unit cost of the store -> DC leg (freight override replaces the default freight only). */
export const toDcCostCents = (s: EngineSettings, freight?: number) => (freight ?? s.storeToWarehouseCents) + s.dcReceivingCents + s.dcStorageCents;
/** Per-unit cost of the DC -> store leg. */
export const toStoreCostCents = (s: EngineSettings, freight?: number) => (freight ?? s.warehouseToStoreCents) + s.storeHandlingCents;
/** Full round trip, per unit: the avoidable cost when goods go to a DC only to come back. */
export const roundTripCents = (s: EngineSettings) => toDcCostCents(s) + toStoreCostCents(s);
