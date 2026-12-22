/** Shift state and the actions on it. Pure and tested; saved in this browser only. */
import type { LotSeed, Outcome } from './data';
import type { CheckSettings, DestId, ItemCondition, Option, Sign } from './engine';
import { DEFAULT_CHECK_SETTINGS, DEFAULT_SIGNS } from './engine';

export interface Decision {
  itemId: string;
  dept: string;
  /** 'hold' = set aside for a supervisor. */
  dest: DestId | 'hold';
  storeId?: string;
  units: number;
  condition: ItemCondition;
  signs: string[];
  note: string;
  /** Did the person do what the check suggested? */
  followed: boolean;
  // Frozen at decision time, so later rule changes never rewrite history.
  grossCents: number;
  costCents: number;
  fallbackCents: number;
  netCents: number;
  mixedNetCents: number;
}
export interface Transfer { status: 'shipped' | 'done'; soldUnits: number; priceCents: number }
export interface LotSale { id: string; dept: string; itemIds: string[]; units: number; expectedCents: number; bidCents: number }

export interface CheckState {
  version: 1;
  decisions: Record<string, Decision>;
  /** Decision order, newest last, for undo. */
  order: string[];
  cartons: Record<string, 'checked' | 'sealed'>;
  transfers: Record<string, Transfer>;
  lotSales: LotSale[];
  settings: CheckSettings;
  signs: Sign[];
}
export const EMPTY_CHECK: CheckState = {
  version: 1, decisions: {}, order: [], cartons: {}, transfers: {}, lotSales: [], settings: DEFAULT_CHECK_SETTINGS, signs: DEFAULT_SIGNS,
};

export function decide(s: CheckState, d: Omit<Decision, 'grossCents' | 'costCents' | 'fallbackCents' | 'netCents' | 'mixedNetCents'>, chosen: Option | null, mixed: Option): CheckState {
  if (s.decisions[d.itemId] || !Number.isInteger(d.units) || d.units < 0) return s;
  const o = chosen ?? mixed;
  const full: Decision = { ...d, grossCents: o.grossCents, costCents: o.costCents, fallbackCents: o.fallbackCents, netCents: chosen ? o.netCents : 0, mixedNetCents: mixed.netCents };
  return { ...s, decisions: { ...s.decisions, [d.itemId]: full }, order: [...s.order, d.itemId] };
}

export const isLocked = (s: CheckState, itemId: string) => !!s.transfers[itemId] || s.lotSales.some((l) => l.itemIds.includes(itemId));

/** Undo one decision, unless the item has already shipped or sold. Reopens its carton. */
export function undo(s: CheckState, itemId: string, cartonId: string): CheckState {
  if (!s.decisions[itemId] || isLocked(s, itemId)) return s;
  const decisions = { ...s.decisions }; delete decisions[itemId];
  const cartons = { ...s.cartons }; delete cartons[cartonId];
  return { ...s, decisions, cartons, order: s.order.filter((x) => x !== itemId) };
}

export const closeCartons = (s: CheckState, ids: string[], how: 'checked' | 'sealed'): CheckState =>
  ({ ...s, cartons: { ...s.cartons, ...Object.fromEntries(ids.filter((id) => !s.cartons[id]).map((id) => [id, how])) } });

export const isPulled = (d: Decision) => d.dest !== 'mixed' && d.units > 0;
export const pulled = (s: CheckState) => s.order.map((id) => s.decisions[id]).filter(isPulled);

/* ---------- Sorted lots ---------- */

export interface OpenLot { dept: string; units: number; expectedCents: number; mine: Decision[] }
export function openLots(s: CheckState, seeds: Record<string, LotSeed>): OpenLot[] {
  const sold = new Set(s.lotSales.flatMap((l) => l.itemIds));
  return Object.keys(seeds).map((dept) => {
    const mine = pulled(s).filter((d) => d.dest === 'sorted' && d.dept === dept && !sold.has(d.itemId));
    // The part-built lot from before the shift ships with the first sale.
    const base = s.lotSales.some((l) => l.dept === dept) ? { units: 0, grossCents: 0 } : seeds[dept];
    return { dept, mine, units: base.units + mine.reduce((a, d) => a + d.units, 0), expectedCents: Math.round(base.grossCents + mine.reduce((a, d) => a + d.grossCents * d.units, 0)) };
  }).filter((l) => l.units > 0);
}
export function sellLot(s: CheckState, lot: OpenLot, bidCents: number): CheckState {
  if (!(bidCents > 0) || lot.units < s.settings.sortedLotMin) return s;
  return { ...s, lotSales: [...s.lotSales, { id: `LOT-${s.lotSales.length + 1}`, dept: lot.dept, itemIds: lot.mine.map((d) => d.itemId), units: lot.units, expectedCents: lot.expectedCents, bidCents }] };
}

/* ---------- Store transfers ---------- */

export function ship(s: CheckState, itemId: string): CheckState {
  const d = s.decisions[itemId];
  if (!d || s.transfers[itemId] || (d.dest !== 'outlet' && d.dest !== 'store')) return s;
  return { ...s, transfers: { ...s.transfers, [itemId]: { status: 'shipped', soldUnits: 0, priceCents: 0 } } };
}
export function recordSale(s: CheckState, itemId: string, soldUnits: number, priceCents: number): CheckState {
  const d = s.decisions[itemId];
  if (!d || s.transfers[itemId]?.status !== 'shipped' || !Number.isInteger(soldUnits) || soldUnits < 0 || soldUnits > d.units || !(priceCents >= 0)) return s;
  return { ...s, transfers: { ...s.transfers, [itemId]: { status: 'done', soldUnits, priceCents } } };
}

/** What a finished item really netted, all units. null while it is still open. */
export function actualNet(s: CheckState, d: Decision): number | null {
  if (d.dest === 'sorted') {
    const lot = s.lotSales.find((l) => l.itemIds.includes(d.itemId));
    // The winning bid is shared out by each item's expected value.
    return lot && lot.expectedCents > 0 ? Math.round(d.units * (d.grossCents * (lot.bidCents / lot.expectedCents) - d.costCents)) : null;
  }
  const t = s.transfers[d.itemId];
  if (t?.status !== 'done') return null;
  return Math.round(t.soldUnits * t.priceCents + (d.units - t.soldUnits) * d.fallbackCents - d.units * d.costCents);
}
export function outcomes(s: CheckState): Outcome[] {
  return pulled(s).flatMap((d) => {
    const actual = actualNet(s, d);
    if (actual === null || d.dest === 'hold' || d.dest === 'mixed') return [];
    return [{ id: d.itemId, dest: d.dest, dept: d.dept, units: d.units, signs: d.signs, predictedCents: Math.round(d.netCents * d.units), actualCents: actual, mixedCents: Math.round(d.mixedNetCents * d.units), simulated: false }];
  });
}

/* ---------- Browser storage ---------- */

const KEY = 'recoveryiq-last-check-v1';
export function load(): CheckState | null {
  try {
    const x = JSON.parse(localStorage.getItem(KEY) ?? 'null') as CheckState | null;
    if (x?.version !== 1) return null;
    return { ...EMPTY_CHECK, ...x, settings: { ...DEFAULT_CHECK_SETTINGS, ...x.settings } };
  } catch { return null; }
}
export function save(s: CheckState) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode: the shift lasts until reload */ } }
