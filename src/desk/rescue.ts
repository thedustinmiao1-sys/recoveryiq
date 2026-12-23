/**
 * Rescue: which goods headed for liquidation are worth more back in stores that still sell them?
 * Pure functions, no UI. Per unit:
 *
 *   back in stores = chance × (store price × what is left after markdowns)
 *                    + (1 − chance) × (liquidation later − the trip back) − cost to send back
 *   given up       = what the unit would keep in its best liquidation exit, plus a knock-on
 *                    discount, because buyers pay less once the best pieces are gone
 *
 * Only as many units as the stores have room for are suggested. The rest carries on to a lot.
 */
import { estimate, itemCost, suggestLots, sum, type Assumptions, type Desk, type ExitId, type Item } from './model';

export interface RescueActual { date: string; soldUnits: number; salesCents: number; costCents: number; leftoverCents: number }
export interface RescueNumbers {
  units: number;
  /** Expected to keep in stores, all units. */
  keepCents: number;
  /** What the same units were expected to keep in liquidation. */
  altCents: number;
  altExit: ExitId | null;
  /** Share of units assumed to sell, 0 to 1. */
  chance: number;
  /** Share that must sell for the rescue to pay. Above 1 means it never does. */
  breakEven: number;
}
export type RescueStatus = 'pending' | 'moving' | 'done';
export interface Rescue extends RescueNumbers {
  id: string;
  /** The rescued units as their own line, so later changes to the goods list cannot touch them. */
  item: Item;
  on: string;
  by: string;
  approvedBy: string | null;
  actual: RescueActual | null;
}
/** A request keeps `approvedBy` null until someone else decides. Small ones are approved by the sender. */
export const rescueStatus = (r: Rescue): RescueStatus => (r.actual ? 'done' : r.approvedBy ? 'moving' : 'pending');
export const rescueKept = (a: RescueActual) => a.salesCents + a.leftoverCents - a.costCents;

export interface RescueCall extends RescueNumbers {
  item: Item;
  /** Why the check could not run, or why it says to carry on. Empty when it is worth rescuing. */
  why: string;
  checked: boolean;
  worthIt: boolean;
  gainCents: number;
  room: number;
}

const roomKey = (i: Item) => `${i.sku}|${i.name}`.toLowerCase();
export const roomIn = (i: Item, a: Assumptions) => Math.max(0, Math.floor(((i.sold8w ?? 0) / 8) * a.rescue.weeks - (i.storeStock ?? 0)));

/** The share of rescued units that sell: your own results once there are enough, otherwise the placeholder. */
export function sellShare(rescues: readonly Rescue[], a: Assumptions): { share: number; learnedFrom: number } {
  const done = rescues.filter((r) => r.actual);
  const units = sum(done, (r) => r.units);
  return done.length >= a.minHistory && units ? { share: sum(done, (r) => r.actual!.soldUnits) / units, learnedFrom: done.length } : { share: a.rescue.sellPct / 100, learnedFrom: 0 };
}

export function rescueCall(item: Item, altExit: ExitId | null, d: Desk, share: number, roomTaken = 0): RescueCall {
  const a = d.assumptions, r = a.rescue;
  const base: RescueCall = { item, units: 0, keepCents: 0, altCents: 0, altExit, chance: share, breakEven: Infinity, why: '', checked: false, worthIt: false, gainCents: 0, room: 0 };
  const missing = [item.priceCents === undefined && 'store price', item.sold8w === undefined && 'recent sales', item.storeStock === undefined && 'store stock'].filter(Boolean);
  if (missing.length) return { ...base, why: `No ${missing.join(', ')} in the file` };
  if (item.condition === 'damaged') return { ...base, checked: true, why: 'Damaged goods do not go back to stores' };
  const room = Math.max(0, roomIn(item, a) - roomTaken);
  const units = Math.min(item.units, room);
  if (!units) return { ...base, checked: true, room, why: 'Stores already have enough of it' };

  // The lot ships anyway, so taking units out saves the per-unit costs but not the shipment itself.
  let alt = 0;
  if (altExit) { const e = estimate([{ ...item, units }], altExit, d); alt = (e.keepCents + a.exits[altExit].freightFixedCents + a.exits[altExit].feeFixedCents) / units; }
  const given = alt + Math.max(0, alt) * (r.knockOnPct / 100);
  const price = item.priceCents! * (r.pricePct / 100) * (item.condition === 'worn' ? a.wornPct / 100 : 1);
  const later = alt - r.unsoldUnitCents;
  const keep = share * price + (1 - share) * later - r.backUnitCents;
  const breakEven = price > later ? Math.max(0, (given + r.backUnitCents - later) / (price - later)) : Infinity;
  const gain = keep - given;
  const few = gain * units < r.minItemCents;
  const worthIt = gain >= r.minGainCents && !few;
  return { ...base, checked: true, units, room, keepCents: Math.round(keep * units), altCents: Math.round(given * units), breakEven, gainCents: Math.round(keep * units) - Math.round(given * units), worthIt,
    why: worthIt ? '' : gain > 0 ? few ? 'Worth more in stores, but the total gain is too small' : 'Worth slightly more in stores, but under your minimum per unit' : 'Liquidation keeps more after the trip back' };
}

/** The exit each item would take in a sorted lot. A badly mixed lot must not make a rescue look better than it is. */
export function sortedExits(items: readonly Item[], d: Desk): (i: Item) => ExitId | null {
  const m = new Map(suggestLots(items, d).flatMap((p) => p.itemIds.map((id) => [id, p.best.exit] as const)));
  return (i) => m.get(i.id) ?? null;
}

/** Checks every line. Two lines of the same item share the stores' room, and so do units already sent back. */
export function rescueCalls(items: readonly Item[], exitOf: (i: Item) => ExitId | null, d: Desk, rescues: readonly Rescue[], share: number): RescueCall[] {
  const taken = new Map<string, number>();
  const take = (i: Item, n: number) => taken.set(roomKey(i), (taken.get(roomKey(i)) ?? 0) + n);
  for (const r of rescues) if (!r.actual) take(r.item, r.units);
  return items.map((i) => {
    const c = rescueCall(i, exitOf(i), d, share, taken.get(roomKey(i)) ?? 0);
    if (c.worthIt) take(i, c.units);
    return c;
  });
}

export interface RescueOutcome { rescue: Rescue; keptCents: number; liftCents: number }
/** Lift is against an estimate of what liquidation would have kept. That sale never happened, so it cannot be checked. */
export const rescueOutcomes = (rs: readonly Rescue[]): RescueOutcome[] =>
  rs.flatMap((rescue) => (rescue.actual ? [{ rescue, keptCents: rescueKept(rescue.actual), liftCents: rescueKept(rescue.actual) - rescue.altCents }] : []))
    .sort((a, b) => b.rescue.actual!.date.localeCompare(a.rescue.actual!.date));
export const rescueCost = (r: Rescue) => itemCost(r.item);

/** Why a person might leave goods in liquidation against the check. */
export const LEAVE = ['Already marked down too far', 'Stores have no space', 'Wrong season', 'Brand does not allow it', 'I do not trust the numbers', 'Other'];
export const pct = (x: number) => `${Math.round(x * 100)}%`;
