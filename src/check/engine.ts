/**
 * Last-check rule: should this item leave the mixed liquidation lot?
 *
 * Pure functions, integer or fractional cents, no UI and no I/O. For every
 * destination the rule works out what one unit is expected to net:
 *
 *   mixed lot    what the unit adds to the bid − loading
 *   sorted lot   bid − pulling − sorting − storage
 *   named store  chance × price + (1 − chance) × (back to a mixed lot) − pulling − return trip − selling
 *
 * Destinations are tried from least to most effort (sorted lot, outlet,
 * regular store). A later one only wins if it beats the best so far by
 * `minGainCents`, so a thin modeled edge never triggers a return trip.
 */
import { AGE_DECAY, DEMAND_INDEX } from '../data/defaultAssumptions';
import type { BrandTier } from '../engine/types';
import { ageBandFor } from '../engine/types';

export type DestId = 'mixed' | 'sorted' | 'outlet' | 'store';
export const DEST_LABEL: Record<DestId, string> = {
  mixed: 'Mixed lot',
  sorted: 'Sorted lot',
  outlet: 'Outlet store',
  store: 'Regular store',
};

/** Condition as the person at the dock sees it. */
export type ItemCondition = 'tagged' | 'untagged' | 'damaged';
export const CONDITION_LABEL: Record<ItemCondition, string> = {
  tagged: 'Good, tags on',
  untagged: 'Good, tags missing',
  damaged: 'Damaged',
};

/** What the vendor agreement forbids. */
export type VendorRule = 'none' | 'no_mixed' | 'no_liquidation';

export interface CheckItem {
  id: string;
  cartonId: string;
  sku: string;
  name: string;
  dept: string;
  vendor: string;
  tier: BrandTier;
  retailCents: number;
  /** Last ticket before the item was marked out of stock. */
  ticketCents: number;
  /** null when the retailer has no clean item cost. */
  costCents: number | null;
  ageDays: number;
  markdowns: number;
  units: number;
  condition: ItemCondition;
  size: string;
  color?: string;
  season?: string;
  /** The store that already failed to sell it: never suggested as a destination. */
  originStoreId: string;
  vendorRule: VendorRule;
}

export interface Outlet { id: string; name: string; kind: 'outlet' | 'store' }
/** What a named store sold recently in the same department and brand tier. */
export interface Demand { sold8w: number; onHand: number; missingSizes: string[] }
export type DemandBook = Record<string, Demand>;
export const demandKey = (storeId: string, dept: string, tier: BrandTier) => `${storeId}|${dept}|${tier}`;

export interface CheckSettings {
  minGainCents: number;
  openCartonCents: number;
  mixedFlatCents: number;
  mixedPctRetail: number;
  sortedPctRetail: number;
  untaggedFactor: number;
  damagedFactor: number;
  outletPctRetail: number;
  storePctTicket: number;
  outletRepeat: number;
  storeRepeat: number;
  sizeBoost: number;
  windowWeeks: number;
  loadCents: number;
  pullCents: number;
  sortCents: number;
  storageCents: number;
  returnFreightCents: number;
  storeHandlingCents: number;
  sellingCents: number;
  unsoldTripCents: number;
  sortedLotMin: number;
}

/** Every number here is a placeholder until interviews or a pilot replace it. */
export const DEFAULT_CHECK_SETTINGS: CheckSettings = {
  minGainCents: 800,
  openCartonCents: 400,
  mixedFlatCents: 600,
  mixedPctRetail: 0.03,
  sortedPctRetail: 0.15,
  untaggedFactor: 0.75,
  damagedFactor: 0.35,
  outletPctRetail: 0.3,
  storePctTicket: 0.7,
  outletRepeat: 0.45,
  storeRepeat: 0.2,
  sizeBoost: 1.25,
  windowWeeks: 6,
  loadCents: 65,
  pullCents: 125,
  sortCents: 60,
  storageCents: 40,
  returnFreightCents: 300,
  storeHandlingCents: 150,
  sellingCents: 75,
  unsoldTripCents: 250,
  sortedLotMin: 60,
};

const MAX_CHANCE = 0.9;

export interface Line { label: string; cents: number }
export interface Option {
  dest: DestId;
  store?: Outlet;
  demand?: Demand;
  /** Set when the destination is not allowed. */
  blocked?: string;
  chance: number;
  priceCents: number;
  /** What an unsold unit is worth (stores only). */
  fallbackCents: number;
  costCents: number;
  /** Expected money in, before costs. */
  grossCents: number;
  netCents: number;
  fillsSize: boolean;
  costs: Line[];
}

export interface Verdict {
  options: Option[];
  mixed: Option;
  /** null = nothing is allowed: set aside for a supervisor. */
  best: Option | null;
  /** The plan (mixed lot) breaks a vendor rule. */
  ruleBreak: boolean;
  pull: boolean;
  /** Extra net per unit over the mixed lot. */
  gainCents: number;
  why: string;
}

const sum = (ls: Line[]) => ls.reduce((a, l) => a + l.cents, 0);
const option = (dest: DestId, chance: number, priceCents: number, fallbackCents: number, costs: Line[], extra: Partial<Option> = {}): Option => {
  const grossCents = chance * priceCents + (1 - chance) * fallbackCents;
  const costCents = sum(costs);
  return { dest, chance, priceCents, fallbackCents, costCents, grossCents, netCents: grossCents - costCents, fillsSize: false, costs, ...extra };
};

/** Chance one of our units sells at a store within the window, from that store's own numbers. */
export function chanceAt(d: Demand | undefined, units: number, repeat: number, fillsSize: boolean, s: CheckSettings): number {
  if (!d || units <= 0) return 0;
  const room = (d.sold8w / 8) * s.windowWeeks - d.onHand;
  const share = Math.min(1, Math.max(0, room / units));
  return Math.min(MAX_CHANCE, share * repeat * (fillsSize ? s.sizeBoost : 1));
}

export function evaluateItem(
  item: CheckItem,
  s: CheckSettings,
  stores: Outlet[],
  book: DemandBook,
  seen: { units: number; condition: ItemCondition } = item,
): Verdict {
  const { units, condition } = seen;
  const [, priceDecay, bidDecay] = AGE_DECAY[ageBandFor(item.ageDays)];
  const demandIndex = DEMAND_INDEX[item.dept] ?? 1;
  const wear = condition === 'damaged' ? s.damagedFactor : condition === 'untagged' ? s.untaggedFactor : 1;

  const mixed = option('mixed', 1, (s.mixedFlatCents + s.mixedPctRetail * item.retailCents) * (condition === 'damaged' ? s.damagedFactor : 1), 0,
    [{ label: 'Loading', cents: s.loadCents }],
    item.vendorRule === 'none' ? {} : { blocked: `${item.vendor} does not allow mixed lots.` });

  const sorted = option('sorted', 1, s.sortedPctRetail * bidDecay * demandIndex * wear * item.retailCents, 0,
    [{ label: 'Pulling it out', cents: s.pullCents }, { label: 'Sorting and item list', cents: s.sortCents }, { label: 'Storage until the lot sells', cents: s.storageCents }],
    item.vendorRule === 'no_liquidation' ? { blocked: `${item.vendor} does not allow any liquidation sale.` }
      : condition === 'damaged' ? { blocked: 'Damaged items stay out of sorted lots.' } : {});

  const at = (o: Outlet): Option => {
    const d = book[demandKey(o.id, item.dept, item.tier)];
    const fillsSize = !!d && item.size !== 'One size' && d.missingSizes.includes(item.size);
    const outlet = o.kind === 'outlet';
    const price = (outlet ? s.outletPctRetail * priceDecay * item.retailCents : s.storePctTicket * item.ticketCents) * wear;
    // An unsold unit travels back and joins a mixed lot. If that is not allowed it is worth nothing.
    const fallback = (mixed.blocked ? 0 : mixed.netCents) - s.unsoldTripCents;
    return option(o.kind, chanceAt(d, units, outlet ? s.outletRepeat : s.storeRepeat, fillsSize, s), price, fallback,
      [{ label: 'Pulling it out', cents: s.pullCents }, { label: 'Freight back to the store', cents: s.returnFreightCents }, { label: 'Store receiving and re-ticketing', cents: s.storeHandlingCents }, { label: 'Selling cost', cents: s.sellingCents }],
      { store: o, demand: d, fillsSize, ...(condition === 'damaged' ? { blocked: 'Damaged items do not go back to a store.' } : {}) });
  };
  const bestOf = (kind: Outlet['kind']) =>
    stores.filter((o) => o.kind === kind && o.id !== item.originStoreId).map(at).sort((a, b) => b.netCents - a.netCents)[0];

  const options = [mixed, sorted, bestOf('outlet'), bestOf('store')].filter((o): o is Option => !!o);
  let best: Option | null = mixed.blocked ? null : mixed;
  let passedOver: Option | null = null;
  for (const o of options.slice(1)) {
    if (o.blocked) continue;
    if (best === null || o.netCents >= best.netCents + s.minGainCents) { best = o; passedOver = null; }
    else if (o.netCents > Math.max(best.netCents, passedOver?.netCents ?? -Infinity)) passedOver = o;
  }
  const ruleBreak = !!mixed.blocked;
  const pull = ruleBreak || (best !== null && best.dest !== 'mixed');
  const gainCents = best ? best.netCents - mixed.netCents : 0;
  return { options, mixed, best, ruleBreak, pull, gainCents, why: explain(best, passedOver, ruleBreak, item, s) };
}

const $ = (c: number) => `$${(c / 100).toFixed(2)}`;
function explain(best: Option | null, over: Option | null, ruleBreak: boolean, item: CheckItem, s: CheckSettings): string {
  if (!best) return `${item.vendor} does not allow this sale and no store can take it. Ask a supervisor.`;
  const parts: string[] = [];
  if (ruleBreak) parts.push(`${item.vendor} does not allow mixed lots.`);
  if (best.dest === 'mixed' && !over) parts.push('Nothing else nets more after costs.');
  if (best.dest === 'sorted') parts.push('Buyers can price it in a sorted lot, and it needs no return trip.');
  if (best.store && best.demand) {
    parts.push(`${best.store.name} sold ${best.demand.sold8w} similar items in 8 weeks and has ${best.demand.onHand} left.`);
    if (best.fillsSize) parts.push(`It also fills a missing size ${item.size}.`);
  }
  if (over) parts.push(`${over.store?.name ?? DEST_LABEL[over.dest]} models ${$(over.netCents - best.netCents)} more, which is under your ${$(s.minGainCents)} minimum to act.`);
  return parts.join(' ');
}

/** Stock already promised to a store uses up its room, so two items cannot claim the same demand. */
export function withSent(book: DemandBook, sent: { storeId: string; dept: string; tier: BrandTier; units: number }[]): DemandBook {
  if (!sent.length) return book;
  const out = { ...book };
  for (const x of sent) {
    const k = demandKey(x.storeId, x.dept, x.tier);
    if (out[k]) out[k] = { ...out[k], onHand: out[k].onHand + x.units };
  }
  return out;
}

/* ---------- Cartons: which are worth opening? ---------- */

export interface CartonCall { open: boolean; gainCents: number; flagged: number; ruleBreaks: number }
/** Decided from the carton's item list, before anyone cuts the tape. */
export function cartonCall(items: CheckItem[], verdicts: Map<string, Verdict>, s: CheckSettings): CartonCall {
  let gainCents = 0, flagged = 0, ruleBreaks = 0;
  for (const it of items) {
    const v = verdicts.get(it.id)!;
    if (!v.pull) continue;
    flagged++;
    if (v.ruleBreak) ruleBreaks++;
    gainCents += v.gainCents * it.units;
  }
  return { open: ruleBreaks > 0 || (flagged > 0 && gainCents > s.openCartonCents), gainCents, flagged, ruleBreaks };
}

/* ---------- Signs: why a person would stop an item ---------- */

export interface Sign { id: string; label: string; auto: boolean; on: boolean }
/** Starting list of hypotheses. The founder's and interviewees' own signs get added in Rules. */
export const DEFAULT_SIGNS: Sign[] = [
  { id: 'price', label: 'Original price $150 or more', auto: true, on: true },
  { id: 'brand', label: 'Premium or luxury brand', auto: true, on: true },
  { id: 'tags', label: 'Tags still on', auto: true, on: true },
  { id: 'recent', label: 'Less than 6 months old', auto: true, on: true },
  { id: 'markdowns', label: 'Marked down once or never', auto: true, on: true },
  { id: 'demand', label: 'A nearby store is selling similar items', auto: true, on: true },
  { id: 'size', label: 'Fills a missing size', auto: true, on: true },
  { id: 'rule', label: 'Vendor rule', auto: true, on: true },
];

export function autoSigns(item: CheckItem, condition: ItemCondition, v: Verdict): string[] {
  const stores = v.options.filter((o) => o.store);
  const out: string[] = [];
  if (item.retailCents >= 14_999) out.push('price');
  if (item.tier === 'premium' || item.tier === 'luxury') out.push('brand');
  if (condition === 'tagged') out.push('tags');
  if (item.ageDays <= 182) out.push('recent');
  if (item.markdowns <= 1) out.push('markdowns');
  if (stores.some((o) => o.chance >= 0.2)) out.push('demand');
  if (stores.some((o) => o.fillsSize && o.chance > 0)) out.push('size');
  if (v.ruleBreak) out.push('rule');
  return out;
}
