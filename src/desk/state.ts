/** App state and the actions on it. Pure except load and save. The rules on who may approve are enforced here, not only in the screens. */
import { DEFAULT_ASSUMPTIONS, itemCost, lotStatus, startRateFor, sum, type Actual, type Assumptions, type Estimate, type Item, type Lot, type Offer, type PastSale, type Part, type Decision, type StartingRate } from './model';
import { cannotApprove } from './people';
import { rescueCost, rescueStatus, type Rescue, type RescueActual, type RescueNumbers } from './rescue';
import { sampleState } from './sample';

export interface State {
  v: 1;
  sales: PastSale[];
  salesName: string | null; // null = made-up sample
  goods: Item[];
  goodsName: string | null;
  lots: Lot[];
  assumptions: Assumptions;
  nextLot: number;
  rescues: Rescue[];
  /** Item id → why a person left it in liquidation although the check said to rescue it. */
  passed: Record<string, string>;
  nextRescue: number;
  userId: string;
  /** Exits and rescues for goods that cost this much or more need a second person. */
  approvalCents: number;
  /** Every change, oldest first. */
  log: Entry[];
}
export interface Entry { at: string; by: string; text: string }
export const DEFAULT_APPROVAL_CENTS = 1_500_000;

export const freshState = (): State => ({ v: 1, ...sampleState(), salesName: null, goodsName: null, assumptions: DEFAULT_ASSUMPTIONS, nextLot: 211, nextRescue: 5, passed: {}, userId: 'planner', approvalCents: DEFAULT_APPROVAL_CENTS });

const KEY = 'recovery-desk-v1';
export function load(): State | null {
  try { return upgrade(JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { return null; }
}
/** Work saved before rescue and approvals existed opens with those parts empty. */
export function upgrade(s: State | null): State | null {
  if (s?.v !== 1 || !Array.isArray(s.lots)) return null;
  return { ...s, rescues: s.rescues ?? [], passed: s.passed ?? {}, nextRescue: s.nextRescue ?? 1, userId: s.userId ?? 'planner', approvalCents: s.approvalCents ?? DEFAULT_APPROVAL_CENTS, log: s.log ?? [],
    assumptions: { ...s.assumptions, rescue: s.assumptions.rescue ?? DEFAULT_ASSUMPTIONS.rescue } };
}
export function save(s: State) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage may be blocked: the app still works for this visit */ } }

export const freeItems = (s: State) => { const used = new Set(s.lots.flatMap((l) => l.itemIds)); return s.goods.filter((i) => !used.has(i.id)); };
const patch = (s: State, id: string, f: (l: Lot) => Lot): State => ({ ...s, lots: s.lots.map((l) => (l.id === id ? f(l) : l)) });
const isDraft = (s: State, id: string) => { const l = s.lots.find((x) => x.id === id); return !!l && lotStatus(l) === 'draft'; };

export function createLots(s: State, parts: Pick<Part, 'name' | 'itemIds'>[], on: string): State {
  const free = new Set(freeItems(s).map((i) => i.id));
  let n = s.nextLot;
  const made: Lot[] = [];
  for (const p of parts) {
    const itemIds = p.itemIds.filter((i) => free.delete(i));
    if (itemIds.length) made.push({ id: `LOT-${n++}`, name: p.name, itemIds, createdOn: on, offers: [], decision: null, actual: null });
  }
  return { ...s, lots: [...s.lots, ...made], nextLot: n };
}
export function addToLot(s: State, id: string, itemIds: string[]): State {
  if (!isDraft(s, id)) return s;
  const free = new Set(freeItems(s).map((i) => i.id));
  // Offers were for the old contents, so they no longer apply.
  return patch(s, id, (l) => ({ ...l, itemIds: [...l.itemIds, ...itemIds.filter((i) => free.has(i))], offers: [] }));
}
export function removeFromLot(s: State, id: string, itemIds: string[]): State {
  if (!isDraft(s, id)) return s;
  const out = patch(s, id, (l) => ({ ...l, itemIds: l.itemIds.filter((i) => !itemIds.includes(i)), offers: [] }));
  return { ...out, lots: out.lots.filter((l) => l.id !== id || l.itemIds.length > 0) };
}
export function deleteLot(s: State, id: string): State { return isDraft(s, id) ? { ...s, lots: s.lots.filter((l) => l.id !== id) } : s; }
export function splitLot(s: State, id: string, parts: Part[], on: string): State {
  const l = s.lots.find((x) => x.id === id);
  if (!l || !isDraft(s, id)) return s;
  return createLots(deleteLot(s, id), parts.map((p) => ({ itemIds: p.itemIds, name: `${l.name}: ${p.name.toLowerCase()}` })), on);
}
export const renameLot = (s: State, id: string, name: string) => (name.trim() ? patch(s, id, (l) => ({ ...l, name: name.trim() })) : s);
export const addOffer = (s: State, id: string, o: Omit<Offer, 'id'>) => (isDraft(s, id) ? patch(s, id, (l) => ({ ...l, offers: [...l.offers, { ...o, id: `o${1 + Math.max(0, ...l.offers.map((x) => Number(x.id.slice(1))))}` }] })) : s);
export const removeOffer = (s: State, id: string, offerId: string) => (isDraft(s, id) ? patch(s, id, (l) => ({ ...l, offers: l.offers.filter((o) => o.id !== offerId) })) : s);

/* ---------- Approval ---------- */

const itemsOf = (s: State) => new Map(s.goods.map((i) => [i.id, i]));
const freeze = (s: State, l: Lot, pick: Estimate, best: Estimate, start: StartingRate, reason: string, on: string): Decision => {
  const items = itemsOf(s);
  return {
    exit: pick.exit, buyer: pick.buyer, estKeepCents: pick.keepCents, estGrossCents: pick.grossCents,
    startRate: startRateFor(l.itemIds.map((i) => items.get(i)!), start) ?? 0, on, reason: pick.key === best.key ? '' : reason, bestKey: best.key, followedBest: pick.key === best.key,
  };
};
/** Why this choice needs a second person, or '' when it does not. */
export function approvalReason(s: State, costCents: number, followedBest: boolean): string {
  if (costCents >= s.approvalCents) return 'the goods cost more than the approval limit';
  return followedBest ? '' : 'it passes over the exit that keeps the most';
}
/**
 * Choose an exit. The estimate and starting rate are frozen here, so later edits cannot improve the comparison.
 * Large lots, and any choice that passes over the best exit, wait for a second person.
 */
export function chooseExit(s: State, id: string, pick: Estimate, best: Estimate, start: StartingRate, reason: string, on: string): State {
  if (!isDraft(s, id) || !pick.allowed) return s;
  const wait = approvalReason(s, lotCost(s.lots.find((l) => l.id === id)!, itemsOf(s)), pick.key === best.key);
  return patch(s, id, (l) => {
    const d = { ...freeze(s, l, pick, best, start, reason, on), by: s.userId };
    return { ...l, sentBack: undefined, proposal: wait ? d : null, decision: wait ? null : { ...d, approvedBy: s.userId } };
  });
}
const waiting = (s: State, id: string) => { const l = s.lots.find((x) => x.id === id); return l && lotStatus(l) === 'pending' && !cannotApprove(s.userId, l.proposal!.by) ? l : null; };
export const approveLot = (s: State, id: string, on: string): State =>
  (waiting(s, id) ? patch(s, id, (l) => ({ ...l, proposal: null, decision: { ...l.proposal!, on, approvedBy: s.userId } })) : s);
/** The approver picks another exit. Two people have seen it, so it needs no third. */
export const overrideLot = (s: State, id: string, pick: Estimate, best: Estimate, start: StartingRate, reason: string, on: string): State =>
  (waiting(s, id) && pick.allowed ? patch(s, id, (l) => ({ ...l, proposal: null, decision: { ...freeze(s, l, pick, best, start, reason, on), by: l.proposal!.by, approvedBy: s.userId } })) : s);
export const sendBack = (s: State, id: string, why: string): State => (waiting(s, id) ? patch(s, id, (l) => ({ ...l, proposal: null, sentBack: why })) : s);
export const withdraw = (s: State, id: string): State => patch(s, id, (l) => (l.proposal?.by === s.userId ? { ...l, proposal: null } : l));
export const reopen = (s: State, id: string) => patch(s, id, (l) => (l.actual ? l : { ...l, decision: null }));
export const setApprovalLimit = (s: State, cents: number): State => (cannotApprove(s.userId, undefined) ? s : { ...s, approvalCents: cents });

/* ---------- Rescue ---------- */

/** Takes `n.units` of a loose line out of liquidation. What is left of the line stays in Goods to clear. */
export function rescueItem(s: State, itemId: string, n: RescueNumbers, on: string): State {
  const item = freeItems(s).find((i) => i.id === itemId);
  if (!item || !Number.isInteger(n.units) || n.units <= 0 || n.units > item.units) return s;
  const id = `RSC-${s.nextRescue}`;
  const { units, keepCents, altCents, altExit, chance, breakEven } = n;
  const r: Rescue = { id, item: { ...item, id: `${item.id}~${id}`, units }, units, keepCents, altCents, altExit, chance, breakEven, on, by: s.userId, approvedBy: null, actual: null };
  if (!approvalReason(s, rescueCost(r), true)) r.approvedBy = s.userId;
  return { ...s, nextRescue: s.nextRescue + 1, rescues: [...s.rescues, r], goods: s.goods.flatMap((i) => (i.id !== itemId ? [i] : i.units > units ? [{ ...i, units: i.units - units }] : [])) };
}
const patchRescue = (s: State, id: string, f: (r: Rescue) => Rescue): State => ({ ...s, rescues: s.rescues.map((r) => (r.id === id ? f(r) : r)) });
export function approveRescue(s: State, id: string, on: string): State {
  const r = s.rescues.find((x) => x.id === id);
  return r && rescueStatus(r) === 'pending' && !cannotApprove(s.userId, r.by) ? patchRescue(s, id, (x) => ({ ...x, on, approvedBy: s.userId })) : s;
}
/** Back to liquidation, rejoining its old line when that is still loose. A reason marks it as checked, so it is not suggested again. */
export function putBack(s: State, id: string, why = ''): State {
  const r = s.rescues.find((x) => x.id === id);
  if (!r || r.actual) return s;
  const from = r.item.id.slice(0, r.item.id.lastIndexOf('~'));
  const line = freeItems(s).find((i) => i.id === from);
  const taken = s.goods.some((i) => i.id === from);
  const back = { ...r.item, id: taken ? r.item.id : from };
  return { ...s, rescues: s.rescues.filter((x) => x.id !== id), goods: line ? s.goods.map((i) => (i.id === from ? { ...i, units: i.units + r.units } : i)) : [...s.goods, back],
    passed: why ? { ...s.passed, [line ? from : back.id]: why } : s.passed };
}
/** An approver turns a rescue down. */
export function rejectRescue(s: State, id: string, why: string): State {
  const r = s.rescues.find((x) => x.id === id);
  return r && rescueStatus(r) === 'pending' && !cannotApprove(s.userId, r.by) ? putBack(s, id, why) : s;
}
export const passItem = (s: State, itemId: string, why: string): State => ({ ...s, passed: { ...s.passed, [itemId]: why } });
export const unpassItem = (s: State, itemId: string): State => ({ ...s, passed: Object.fromEntries(Object.entries(s.passed).filter(([k]) => k !== itemId)) });
export const recordRescue = (s: State, id: string, a: RescueActual | null): State => patchRescue(s, id, (r) => (r.approvedBy && (!a || a.soldUnits <= r.units) ? { ...r, actual: a } : r));

/* ---------- Results and uploads ---------- */

export const record = (s: State, id: string, a: Actual) => patch(s, id, (l) => (l.decision ? { ...l, actual: a } : l));
export const clearResult = (s: State, id: string) => patch(s, id, (l) => ({ ...l, actual: null }));
export const toggleExcluded = (s: State, id: string): State => ({ ...s, sales: s.sales.map((x) => (x.id === id ? { ...x, excluded: !x.excluded } : x)) });

export function putSales(s: State, rows: PastSale[], name: string, add: boolean, clearSample: boolean): State {
  const base = clearSample ? { ...s, goods: [], lots: [], rescues: [], passed: {}, goodsName: null } : s;
  return { ...base, sales: add ? [...s.sales, ...rows] : rows, salesName: name };
}
/** Replacing goods keeps anything already in a sent or finished lot, because its result depends on it. */
export function putGoods(s: State, rows: Item[], name: string, add: boolean): State {
  if (add) return { ...s, goods: [...s.goods, ...rows], goodsName: name };
  const lots = s.lots.filter((l) => lotStatus(l) !== 'draft');
  const keep = new Set(lots.flatMap((l) => l.itemIds));
  return { ...s, lots, goods: [...s.goods.filter((i) => keep.has(i.id)), ...rows], goodsName: name };
}
/** Outlet space taken by lots on their way or waiting for approval. */
export const outletUsed = (s: State, items: Map<string, Item>) =>
  sum(s.lots.filter((l) => ((l.decision && !l.actual) || l.proposal) && (l.decision ?? l.proposal)!.exit === 'outlet').flatMap((l) => l.itemIds), (i) => items.get(i)?.units ?? 0);
export const lotCost = (l: Lot, items: Map<string, Item>) => sum(l.itemIds, (i) => { const x = items.get(i); return x ? itemCost(x) : 0; });
