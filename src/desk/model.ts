/**
 * Recovery desk: types and money math. Pure functions, integer cents, no UI.
 *
 * One definition is used everywhere, so past sales, estimates and actual
 * results can be compared:
 *
 *   kept          = sale price − fees − freight − handling
 *   recovery rate = kept ÷ what the retailer paid for the goods
 */

export type ExitId = 'offprice' | 'auction' | 'outlet' | 'donation';
export const EXITS: readonly ExitId[] = ['offprice', 'auction', 'outlet', 'donation'];
export const EXIT_LABEL: Record<ExitId | 'other', string> = {
  offprice: 'Off-price buyer', auction: 'Auction', outlet: 'Outlet stores', donation: 'Donation', other: 'Other or unknown',
};

/** The same exits inside a sentence: "went to …". */
export const EXIT_TO: Record<ExitId, string> = { offprice: 'an off-price buyer', auction: 'auction', outlet: 'the outlets', donation: 'donation' };

export type Condition = 'new' | 'worn' | 'damaged';
export const CONDITION_LABEL: Record<Condition, string> = { new: 'New', worn: 'Shelf-worn', damaged: 'Damaged' };

/** One past liquidation sale, as uploaded. */
export interface PastSale {
  id: string;
  lot: string;
  date: string | null;
  category: string;
  buyer: string;
  exit: ExitId | 'other';
  units: number | null;
  costCents: number;
  grossCents: number;
  feeCents: number;
  freightCents: number;
  handlingCents: number;
  /** Left out of the starting rate, for example a store closing. */
  excluded?: boolean;
}

/** One line of unsold goods. */
export interface Item {
  id: string;
  sku: string;
  name: string;
  brand: string;
  category: string;
  condition: Condition;
  units: number;
  unitCostCents: number;
  location: string;
  /** Exits the brand agreement rules out. */
  barred: ExitId[];
  /** What the stores that still sell it charge now. Optional, like the two below: without all three, rescue cannot be checked. */
  priceCents?: number;
  /** Units those stores sold in the last 8 weeks. */
  sold8w?: number;
  /** Units still in those stores. */
  storeStock?: number;
}

export interface ExitRule {
  /** Expected sale value as % of cost when there is no history to use. For donation, the tax value. */
  pricePct: number;
  feePct: number;
  feeFixedCents: number;
  freightFixedCents: number;
  freightUnitCents: number;
  handlingUnitCents: number;
  days: number;
}

/** Sending goods back to stores that still sell them, instead of liquidating. */
export interface RescueRule {
  /** Weeks a store has to sell what it is sent. */
  weeks: number;
  /** % of rescued units that sell in that time, until your own results replace it. */
  sellPct: number;
  /** % of today's store price they sell for, after more markdowns. */
  pricePct: number;
  /** Pulling, freight back, store receiving and selling, per unit. */
  backUnitCents: number;
  /** Bringing an unsold unit back again. */
  unsoldUnitCents: number;
  /** Buyers pay less when the best pieces are gone: % added to the liquidation value given up. */
  knockOnPct: number;
  /** Smallest gain per unit worth acting on. */
  minGainCents: number;
  /** Smallest gain for the whole item. A handful of units is not worth picking out. */
  minItemCents: number;
}

export interface Assumptions {
  exits: Record<ExitId, ExitRule>;
  /** % knocked off off-price and auction bids when a lot mixes categories. */
  mixedDiscountPct: number;
  wornPct: number;
  damagedPct: number;
  /** Units the outlet stores can still take. */
  outletSpace: number;
  /** Past lots needed in a category and exit before history replaces the placeholder. */
  minHistory: number;
  rescue: RescueRule;
}

/** Which of these rest on a public source, and which are still guesses, is listed in sources.ts. */
export const DEFAULT_ASSUMPTIONS: Assumptions = {
  exits: {
    offprice: { pricePct: 27, feePct: 2, feeFixedCents: 0, freightFixedCents: 30000, freightUnitCents: 42, handlingUnitCents: 20, days: 30 },
    auction: { pricePct: 22, feePct: 10, feeFixedCents: 0, freightFixedCents: 0, freightUnitCents: 0, handlingUnitCents: 35, days: 21 },
    outlet: { pricePct: 42, feePct: 28, feeFixedCents: 0, freightFixedCents: 30000, freightUnitCents: 55, handlingUnitCents: 45, days: 90 },
    donation: { pricePct: 4, feePct: 0, feeFixedCents: 0, freightFixedCents: 25000, freightUnitCents: 12, handlingUnitCents: 10, days: 10 },
  },
  mixedDiscountPct: 15,
  wornPct: 70,
  damagedPct: 35,
  outletSpace: 5000,
  minHistory: 3,
  rescue: { weeks: 6, sellPct: 50, pricePct: 70, backUnitCents: 650, unsoldUnitCents: 250, knockOnPct: 10, minGainCents: 500, minItemCents: 10000 },
};

/** Placeholder: how each category sells relative to the exit's average. Unknown categories use 1. */
const CATEGORY_FACTOR: Record<string, Partial<Record<ExitId, number>>> = {
  "women's apparel": { offprice: 1, auction: 0.8, outlet: 1 },
  "men's apparel": { offprice: 1, auction: 0.85, outlet: 1 },
  "kids' apparel": { offprice: 0.85, auction: 0.8, outlet: 1.05 },
  shoes: { offprice: 1.2, auction: 1, outlet: 1.1 },
  handbags: { offprice: 1.3, auction: 0.95, outlet: 1.1 },
  home: { offprice: 0.7, auction: 1.15, outlet: 0.75 },
  'holiday decor': { offprice: 0.35, auction: 0.6, outlet: 0.3 },
};

export interface Offer {
  id: string;
  buyer: string;
  exit: ExitId;
  priceCents: number;
  feePct: number;
  freight: 'buyer' | 'us';
}

export interface Estimate {
  key: string;
  exit: ExitId;
  offerId: string | null;
  buyer: string | null;
  allowed: boolean;
  why: string;
  blockers: string[];
  grossCents: number;
  feeCents: number;
  freightCents: number;
  handlingCents: number;
  keepCents: number;
  loCents: number;
  hiCents: number;
  rate: number;
  days: number;
  /** Share of the lot's cost priced from past sales, 0 to 1. */
  historyShare: number;
  historyLots: number;
}

export interface Decision {
  exit: ExitId;
  buyer: string | null;
  estKeepCents: number;
  estGrossCents: number;
  /** Starting rate for this lot's mix of goods, frozen when the exit was approved. */
  startRate: number;
  on: string;
  reason: string;
  bestKey: string;
  followedBest: boolean;
  /** Who chose the exit and who signed it off. The same person when no approval was needed. */
  by?: string;
  approvedBy?: string;
}

export interface Actual {
  date: string;
  buyer: string;
  grossCents: number;
  feeCents: number;
  freightCents: number;
  handlingCents: number;
  note: string;
}

export interface Lot {
  id: string;
  name: string;
  itemIds: string[];
  createdOn: string;
  offers: Offer[];
  /** Waiting for approval. The estimate is frozen when it is sent, so the approver sees what the sender saw. */
  proposal?: Decision | null;
  /** Why an approver sent it back. Cleared when it is sent again. */
  sentBack?: string;
  decision: Decision | null;
  actual: Actual | null;
}
export type LotStatus = 'draft' | 'pending' | 'sent' | 'done';
export const lotStatus = (l: Lot): LotStatus => (l.actual ? 'done' : l.decision ? 'sent' : l.proposal ? 'pending' : 'draft');

type Costed = Pick<PastSale, 'grossCents' | 'feeCents' | 'freightCents' | 'handlingCents'>;
export const kept = (s: Costed) => s.grossCents - s.feeCents - s.freightCents - s.handlingCents;
export const itemCost = (i: Item) => i.units * i.unitCostCents;
export const sum = <T,>(xs: readonly T[], f: (x: T) => number) => xs.reduce((a, x) => a + f(x), 0);
export const catKey = (c: string) => c.trim().toLowerCase().replace(/[’`]/g, "'");

/* ---------- Scorecard ---------- */

export interface Score { lots: number; units: number; costCents: number; grossCents: number; feeCents: number; freightCents: number; handlingCents: number; keptCents: number; rate: number | null }
export function score(sales: readonly PastSale[]): Score {
  const costCents = sum(sales, (s) => s.costCents);
  const keptCents = sum(sales, kept);
  return {
    lots: sales.length, units: sum(sales, (s) => s.units ?? 0), costCents, grossCents: sum(sales, (s) => s.grossCents),
    feeCents: sum(sales, (s) => s.feeCents), freightCents: sum(sales, (s) => s.freightCents), handlingCents: sum(sales, (s) => s.handlingCents),
    keptCents, rate: costCents > 0 ? keptCents / costCents : null,
  };
}

export type Dimension = 'category' | 'buyer' | 'exit';
export const dimValue = (s: PastSale, d: Dimension) => (d === 'exit' ? EXIT_LABEL[s.exit] : s[d]);
export function breakdown(sales: readonly PastSale[], d: Dimension): (Score & { key: string })[] {
  const m = new Map<string, { label: string; xs: PastSale[] }>();
  for (const s of sales) {
    const label = dimValue(s, d);
    const g = m.get(catKey(label)) ?? { label, xs: [] };
    g.xs.push(s);
    m.set(catKey(label), g);
  }
  return [...m.values()].map((g) => ({ key: g.label, ...score(g.xs) })).sort((a, b) => (b.rate ?? -9) - (a.rate ?? -9));
}

export interface StartingRate { overall: number | null; lots: number; byCategory: Map<string, number> }
/** Rates per category need at least `min` lots; thinner categories use the overall rate. */
export function startingRate(sales: readonly PastSale[], min: number): StartingRate {
  const used = sales.filter((s) => !s.excluded);
  const byCategory = new Map<string, number>();
  for (const b of breakdown(used, 'category')) if (b.lots >= min && b.rate !== null) byCategory.set(catKey(b.key), b.rate);
  return { overall: score(used).rate, lots: used.length, byCategory };
}
/** The starting rate for the same mix of goods, so an easy mix cannot flatter a result. */
export function startRateFor(items: readonly Item[], start: StartingRate): number | null {
  const cost = sum(items, itemCost);
  if (start.overall === null || cost === 0) return start.overall;
  return sum(items, (i) => itemCost(i) * (start.byCategory.get(catKey(i.category)) ?? start.overall!)) / cost;
}

export interface Gap { category: string; from: ExitId; to: ExitId; lots: number; costCents: number; fromRate: number; toRate: number; gapCents: number }
/** Where a category went to an exit that kept less than another exit did. A lead to check, not proof. */
export function findGaps(sales: readonly PastSale[], min: number): Gap[] {
  const out: Gap[] = [];
  for (const c of breakdown(sales, 'category')) {
    if (catKey(c.key) === 'mixed') continue;
    const xs = sales.filter((s) => catKey(s.category) === catKey(c.key));
    const byExit = EXITS.map((e) => ({ e, ...score(xs.filter((s) => s.exit === e)) })).filter((x) => x.lots >= min && x.rate !== null);
    const best = byExit.reduce<(typeof byExit)[number] | null>((a, x) => (!a || x.rate! > a.rate! ? x : a), null);
    for (const x of byExit) {
      if (!best || x === best) continue;
      const gapCents = Math.round(x.costCents * (best.rate! - x.rate!));
      if (gapCents > 0) out.push({ category: c.key, from: x.e, to: best.e, lots: x.lots, costCents: x.costCents, fromRate: x.rate!, toRate: best.rate!, gapCents });
    }
  }
  return out.sort((a, b) => b.gapCents - a.gapCents);
}

/* ---------- Estimates ---------- */

export interface History { lots: number; pct: number; spread: number }
export type Evidence = Map<string, History>;
const evKey = (category: string, exit: ExitId) => `${catKey(category)}|${exit}`;

/** Sale price as a share of cost, by category and exit, from past sales plus recorded results. */
export function buildEvidence(sales: readonly PastSale[], lots: readonly Lot[], items: Map<string, Item>): Evidence {
  const pts = new Map<string, { cost: number; gross: number }[]>();
  const add = (k: string, cost: number, gross: number) => { if (cost > 0) pts.set(k, [...(pts.get(k) ?? []), { cost, gross }]); };
  for (const s of sales) if (!s.excluded && s.exit !== 'other') add(evKey(s.category, s.exit), s.costCents, s.grossCents);
  for (const l of lots) {
    if (!l.actual || !l.decision) continue;
    const its = l.itemIds.map((i) => items.get(i)!).filter(Boolean);
    // A mixed lot has one price for several categories, so it says little about any one of them.
    if (new Set(its.map((i) => catKey(i.category))).size === 1) add(evKey(its[0].category, l.decision.exit), sum(its, itemCost), l.actual.grossCents);
  }
  const out: Evidence = new Map();
  for (const [k, xs] of pts) {
    const cost = sum(xs, (x) => x.cost);
    const pct = sum(xs, (x) => x.gross) / cost;
    const spread = Math.sqrt(sum(xs, (x) => x.cost * (x.gross / x.cost - pct) ** 2) / cost);
    out.set(k, { lots: xs.length, pct, spread });
  }
  return out;
}

const conditionFactor = (c: Condition, a: Assumptions) => (c === 'new' ? 1 : (c === 'worn' ? a.wornPct : a.damagedPct) / 100);
export const isMixed = (items: readonly Item[]) => new Set(items.map((i) => catKey(i.category))).size > 1;

export interface Desk { assumptions: Assumptions; evidence: Evidence; outletSpaceLeft: number }

export function estimate(items: readonly Item[], exit: ExitId, d: Desk, offer?: Offer): Estimate {
  const a = d.assumptions;
  const r = a.exits[exit];
  const cost = sum(items, itemCost);
  const units = sum(items, (i) => i.units);
  const mixed = (exit === 'offprice' || exit === 'auction') && isMixed(items) ? 1 - a.mixedDiscountPct / 100 : 1;
  let gross = 0, swing = 0, histCost = 0, histLots = 0;
  const seen = new Set<string>();
  for (const i of items) {
    const c = itemCost(i);
    const h = d.evidence.get(evKey(i.category, exit));
    const useHistory = !!h && h.lots >= a.minHistory;
    const pct = useHistory ? h.pct : (r.pricePct / 100) * (CATEGORY_FACTOR[catKey(i.category)]?.[exit] ?? 1);
    const g = c * pct * conditionFactor(i.condition, a) * mixed;
    gross += g;
    swing += useHistory && h.pct > 0 ? g * Math.max(0.05, h.spread / h.pct) : g * 0.3;
    if (useHistory) {
      histCost += c;
      if (!seen.has(catKey(i.category))) { seen.add(catKey(i.category)); histLots += h.lots; }
    }
  }
  if (offer) { gross = offer.priceCents; swing = 0; }
  const feePct = (offer ? offer.feePct : r.feePct) / 100;
  const cut = (g: number) => Math.round(g * feePct) + (offer ? 0 : r.feeFixedCents);
  const grossCents = Math.round(gross);
  const feeCents = cut(gross);
  const freightCents = offer?.freight === 'buyer' ? 0 : r.freightFixedCents + r.freightUnitCents * units;
  const handlingCents = r.handlingUnitCents * units;
  const net = (g: number) => Math.round(g) - cut(g) - freightCents - handlingCents;
  const keepCents = grossCents - feeCents - freightCents - handlingCents;

  const blockers = items.filter((i) => i.barred.includes(exit)).map((i) => i.id);
  const noSpace = exit === 'outlet' && units > d.outletSpaceLeft;
  const why = blockers.length ? `Brand agreements rule this out for ${blockers.length} ${blockers.length === 1 ? 'item' : 'items'}`
    : noSpace ? `The outlets have room for ${Math.max(0, d.outletSpaceLeft).toLocaleString('en-US')} more units` : '';
  return {
    key: offer ? `offer:${offer.id}` : exit, exit, offerId: offer?.id ?? null, buyer: offer?.buyer ?? null,
    allowed: !why, why, blockers, grossCents, feeCents, freightCents, handlingCents, keepCents,
    loCents: net(gross - swing), hiCents: net(gross + swing), rate: cost ? keepCents / cost : 0, days: r.days,
    historyShare: offer ? 1 : cost ? histCost / cost : 0, historyLots: histLots,
  };
}

/** One bar scale for several options, so their lengths can be compared. */
export const barMax = (xs: readonly Costed[]) => Math.max(1, ...xs.map((m) => Math.max(m.grossCents, m.feeCents + m.freightCents + m.handlingCents)));

/** Every exit and every offer for a lot, best first, with ruled-out options last. */
export function compare(items: readonly Item[], d: Desk, offers: readonly Offer[] = []): Estimate[] {
  if (!items.length) return [];
  return [...EXITS.map((e) => estimate(items, e, d)), ...offers.map((o) => estimate(items, o.exit, d, o))]
    .sort((x, y) => Number(y.allowed) - Number(x.allowed) || y.keepCents - x.keepCents);
}
export const bestOf = (xs: readonly Estimate[]) => (xs[0]?.allowed ? xs[0] : null);

/** True when the top two options' likely ranges overlap, so the ranking could flip. */
export function tooClose(xs: readonly Estimate[]): Estimate | null {
  const [a, b] = xs;
  return a?.allowed && b?.allowed && b.hiCents > a.loCents && a.keepCents - b.keepCents < Math.abs(a.keepCents) * 0.1 ? b : null;
}

/** The lowest price at this option that still beats the next best one. */
export function walkAway(chosen: Estimate, others: readonly Estimate[], a: Assumptions): { priceCents: number; versus: Estimate } | null {
  const alt = others.find((o) => o.allowed && o.key !== chosen.key);
  if (!alt || chosen.exit === 'donation') return null;
  const fixed = chosen.offerId ? 0 : a.exits[chosen.exit].feeFixedCents;
  const pct = chosen.grossCents ? (chosen.feeCents - fixed) / chosen.grossCents : 0;
  const price = (alt.keepCents + fixed + chosen.freightCents + chosen.handlingCents) / (1 - pct);
  return price > 0 ? { priceCents: Math.ceil(price), versus: alt } : null;
}

export interface Part { name: string; itemIds: string[]; best: Estimate }
export interface Split { gainCents: number; parts: Part[] }
/**
 * Last check before goods leave: would this lot keep more as separate lots?
 * Every candidate is re-priced in full, including a second shipment's freight.
 */
export function bestSplit(items: readonly Item[], d: Desk, minGainCents = 25000): Split | null {
  const whole = bestOf(compare(items, d));
  const candidates: { name: string; items: Item[] }[][] = [];
  const cats = [...new Set(items.map((i) => catKey(i.category)))];
  if (cats.length > 1) {
    candidates.push(cats.map((c) => { const xs = items.filter((i) => catKey(i.category) === c); return { name: xs[0].category, items: xs }; }));
    for (const c of cats) {
      const xs = items.filter((i) => catKey(i.category) === c);
      candidates.push([{ name: 'Everything else', items: items.filter((i) => catKey(i.category) !== c) }, { name: xs[0].category, items: xs }]);
    }
  }
  const barred = items.filter((i) => i.barred.length);
  if (barred.length && barred.length < items.length) candidates.push([{ name: 'Free to sell anywhere', items: items.filter((i) => !i.barred.length) }, { name: 'Brand-restricted', items: barred }]);
  const rough = items.filter((i) => i.condition !== 'new');
  if (rough.length && rough.length < items.length) candidates.push([{ name: 'New', items: items.filter((i) => i.condition === 'new') }, { name: 'Worn and damaged', items: rough }]);

  let found: Split | null = null;
  for (const c of candidates) {
    // Outlet space is shared, so each part only sees what the parts before it left.
    let space = d.outletSpaceLeft;
    const parts: Part[] = [];
    for (const p of c) {
      const best = bestOf(compare(p.items, { ...d, outletSpaceLeft: space }));
      if (!best) break;
      if (best.exit === 'outlet') space -= sum(p.items, (i) => i.units);
      parts.push({ name: p.name, itemIds: p.items.map((i) => i.id), best });
    }
    if (parts.length !== c.length) continue;
    const gainCents = sum(parts, (p) => p.best.keepCents) - (whole?.keepCents ?? 0);
    if (gainCents >= minGainCents && gainCents > (found?.gainCents ?? 0)) found = { gainCents, parts };
  }
  return found;
}

/** Group loose goods by category, keeping brand-restricted goods apart. */
export function suggestLots(items: readonly Item[], d: Desk): Part[] {
  const m = new Map<string, Item[]>();
  for (const i of items) {
    const k = `${catKey(i.category)}|${[...i.barred].sort().join()}`;
    m.set(k, [...(m.get(k) ?? []), i]);
  }
  let space = d.outletSpaceLeft;
  return [...m.values()].sort((a, b) => sum(b, itemCost) - sum(a, itemCost)).flatMap((xs) => {
    const best = bestOf(compare(xs, { ...d, outletSpaceLeft: space }));
    if (!best) return [];
    if (best.exit === 'outlet') space -= sum(xs, (i) => i.units);
    return [{ name: `${xs[0].category}${xs[0].barred.length ? ', brand-restricted' : ''}`, itemIds: xs.map((i) => i.id), best }];
  });
}

/* ---------- Results ---------- */

export interface Outcome { lot: Lot; costCents: number; keptCents: number; rate: number; startRate: number; estRate: number; liftCents: number }
export function outcomes(lots: readonly Lot[], items: Map<string, Item>): Outcome[] {
  return lots.flatMap((lot) => {
    if (!lot.actual || !lot.decision) return [];
    const costCents = sum(lot.itemIds, (i) => { const x = items.get(i); return x ? itemCost(x) : 0; });
    if (!costCents) return [];
    const k = kept(lot.actual);
    return [{ lot, costCents, keptCents: k, rate: k / costCents, startRate: lot.decision.startRate, estRate: lot.decision.estKeepCents / costCents,
      liftCents: Math.round(k - lot.decision.startRate * costCents) }];
  }).sort((a, b) => b.lot.actual!.date.localeCompare(a.lot.actual!.date));
}
export function totals(xs: readonly Outcome[]) {
  const costCents = sum(xs, (x) => x.costCents);
  const est = sum(xs, (x) => x.estRate * x.costCents);
  return {
    costCents, keptCents: sum(xs, (x) => x.keptCents), liftCents: sum(xs, (x) => x.liftCents),
    rate: costCents ? sum(xs, (x) => x.keptCents) / costCents : null,
    startRate: costCents ? sum(xs, (x) => x.startRate * x.costCents) / costCents : null,
    beat: xs.filter((x) => x.liftCents > 0).length,
    /** Total size of the misses against the estimates, as a share of what was estimated. */
    missPct: est ? sum(xs, (x) => Math.abs(x.keptCents - x.estRate * x.costCents)) / Math.abs(est) : null,
  };
}
