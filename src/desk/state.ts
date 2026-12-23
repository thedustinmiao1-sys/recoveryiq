/** App state and the actions on it. Pure except load and save. */
import { DEFAULT_ASSUMPTIONS, itemCost, lotStatus, startRateFor, sum, type Actual, type Assumptions, type Estimate, type Item, type Lot, type Offer, type PastSale, type Part, type StartingRate } from './model';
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
}

export const freshState = (): State => ({ v: 1, ...sampleState(), salesName: null, goodsName: null, assumptions: DEFAULT_ASSUMPTIONS, nextLot: 210 });

const KEY = 'recovery-desk-v1';
export function load(): State | null {
  try { const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as State | null; return s?.v === 1 && Array.isArray(s.lots) ? s : null; } catch { return null; }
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

/** Approve an exit. The estimate and starting rate are frozen here, so later edits cannot improve the comparison. */
export function approve(s: State, id: string, pick: Estimate, best: Estimate, start: StartingRate, reason: string, on: string): State {
  if (!isDraft(s, id) || !pick.allowed) return s;
  const items = new Map(s.goods.map((i) => [i.id, i]));
  return patch(s, id, (l) => ({ ...l, decision: {
    exit: pick.exit, buyer: pick.buyer, estKeepCents: pick.keepCents, estGrossCents: pick.grossCents,
    startRate: startRateFor(l.itemIds.map((i) => items.get(i)!), start) ?? 0, on, reason: pick.key === best.key ? '' : reason, bestKey: best.key, followedBest: pick.key === best.key,
  } }));
}
export const reopen = (s: State, id: string) => patch(s, id, (l) => (l.actual ? l : { ...l, decision: null }));
export const record = (s: State, id: string, a: Actual) => patch(s, id, (l) => (l.decision ? { ...l, actual: a } : l));
export const clearResult = (s: State, id: string) => patch(s, id, (l) => ({ ...l, actual: null }));
export const toggleExcluded = (s: State, id: string): State => ({ ...s, sales: s.sales.map((x) => (x.id === id ? { ...x, excluded: !x.excluded } : x)) });

export function putSales(s: State, rows: PastSale[], name: string, add: boolean, clearSample: boolean): State {
  const base = clearSample ? { ...s, goods: [], lots: [], goodsName: null } : s;
  return { ...base, sales: add ? [...s.sales, ...rows] : rows, salesName: name };
}
/** Replacing goods keeps anything already in a sent or finished lot, because its result depends on it. */
export function putGoods(s: State, rows: Item[], name: string, add: boolean): State {
  if (add) return { ...s, goods: [...s.goods, ...rows], goodsName: name };
  const lots = s.lots.filter((l) => lotStatus(l) !== 'draft');
  const keep = new Set(lots.flatMap((l) => l.itemIds));
  return { ...s, lots, goods: [...s.goods.filter((i) => keep.has(i.id)), ...rows], goodsName: name };
}
export const outletUsed = (s: State, items: Map<string, Item>) =>
  sum(s.lots.filter((l) => lotStatus(l) === 'sent' && l.decision!.exit === 'outlet').flatMap((l) => l.itemIds), (i) => items.get(i)?.units ?? 0);
export const lotCost = (l: Lot, items: Map<string, Item>) => sum(l.itemIds, (i) => { const x = items.get(i); return x ? itemCost(x) : 0; });
