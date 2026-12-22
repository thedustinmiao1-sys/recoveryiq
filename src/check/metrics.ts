/** Shift totals, the break-even model and the stress tests. Pure. */
import type { Carton, Outcome } from './data';
import type { CheckItem, CheckSettings, DemandBook, Outlet, Verdict } from './engine';
import { cartonCall, evaluateItem, withSent } from './engine';
import type { CheckState } from './state';
import { isPulled } from './state';

export type Verdicts = Map<string, Verdict>;
export const evaluateDock = (cartons: Carton[], s: CheckSettings, stores: Outlet[], book: DemandBook): Verdicts =>
  new Map(cartons.flatMap((c) => c.items.map((i) => [i.id, evaluateItem(i, s, stores, book)] as const)));

export interface Totals {
  units: number; pulledUnits: number; opened: number; cartons: number;
  retailCents: number;
  /** Net if everything stayed in mixed lots, and with the check (after opening costs). */
  mixedCents: number; checkCents: number; openingCents: number; gainCents: number;
  /** Cost-based rate uses only items with a known cost. */
  knownCostCents: number; mixedKnownCents: number; checkKnownCents: number;
  returnUnits: number; returnTripCents: number;
  /** Pulled units the vendor rules did not force, and what they gain. Rare luxury finds would flatter an average. */
  ordinaryUnits: number; ordinaryGainCents: number;
}

function total(rows: { item: CheckItem; units: number; net: number; mixed: number; pulled: boolean; toStore: boolean }[], opened: number, cartons: number, s: CheckSettings): Totals {
  const t: Totals = { units: 0, pulledUnits: 0, opened, cartons, retailCents: 0, mixedCents: 0, checkCents: 0, openingCents: opened * s.openCartonCents, gainCents: 0, knownCostCents: 0, mixedKnownCents: 0, checkKnownCents: 0, returnUnits: 0, returnTripCents: 0, ordinaryUnits: 0, ordinaryGainCents: 0 };
  for (const r of rows) {
    t.units += r.units;
    t.retailCents += r.item.retailCents * r.units;
    t.mixedCents += r.mixed * r.units;
    t.checkCents += r.net * r.units;
    if (r.pulled) t.pulledUnits += r.units;
    if (r.pulled && r.item.vendorRule === 'none') { t.ordinaryUnits += r.units; t.ordinaryGainCents += (r.net - r.mixed) * r.units; }
    if (r.toStore) t.returnUnits += r.units;
    if (r.item.costCents !== null) {
      t.knownCostCents += r.item.costCents * r.units;
      t.mixedKnownCents += r.mixed * r.units;
      t.checkKnownCents += r.net * r.units;
    }
  }
  t.checkCents -= t.openingCents;
  // Opening costs are shared across the shift in proportion to units with a known cost.
  t.checkKnownCents -= t.units ? t.openingCents * (rows.reduce((a, r) => a + (r.item.costCents !== null ? r.units : 0), 0) / t.units) : 0;
  t.gainCents = t.checkCents - t.mixedCents;
  t.returnTripCents = t.returnUnits * (s.returnFreightCents + s.storeHandlingCents);
  return t;
}

/** What actually happened on cartons finished so far. */
export function shiftTotals(cartons: Carton[], state: CheckState, verdicts: Verdicts): Totals {
  const done = cartons.filter((c) => state.cartons[c.id]);
  const rows = done.flatMap((c) => c.items.map((item) => {
    const d = state.decisions[item.id];
    const mixed = d ? d.mixedNetCents : verdicts.get(item.id)!.mixed.netCents;
    return { item, units: d ? d.units : item.units, net: d ? d.netCents : mixed, mixed, pulled: !!d && isPulled(d), toStore: !!d && (d.dest === 'outlet' || d.dest === 'store') };
  }));
  return total(rows, done.filter((c) => state.cartons[c.id] === 'checked').length, done.length, state.settings);
}

/** What the rule would do with the whole dock if everyone followed it, carton by carton. */
export function plannedTotals(cartons: Carton[], s: CheckSettings, stores: Outlet[], start: DemandBook): Totals {
  let opened = 0;
  let book = start;
  const rows = cartons.flatMap((c) => {
    const open = cartonCall(c.items, evaluateDock([c], s, stores, book), s).open;
    if (open) opened++;
    return c.items.map((item) => {
      const v = evaluateItem(item, s, stores, book);
      const pull = open && v.pull;
      const store = pull ? v.best?.store : undefined;
      if (store) book = withSent(book, [{ storeId: store.id, dept: item.dept, tier: item.tier, units: item.units }]);
      return { item, units: item.units, net: pull ? v.best?.netCents ?? 0 : v.mixed.netCents, mixed: v.mixed.netCents, pulled: pull, toStore: !!store };
    });
  });
  return total(rows, opened, cartons.length, s);
}

/* ---------- Is it worth paying for? ---------- */

export interface CaseInput { unitsPerYear: number; perThousand: number; gainPerItemCents: number; checkPerItemCents: number; feeCents: number }
export function businessCase(c: CaseInput) {
  const keep = c.gainPerItemCents - c.checkPerItemCents;
  const items = (c.unitsPerYear * c.perThousand) / 1000;
  return {
    items,
    netCents: items * keep - c.feeCents,
    /** Good items per 1,000 needed to cover the fee. null = it never does. */
    breakEven: keep > 0 && c.unitsPerYear > 0 ? c.feeCents / (keep * (c.unitsPerYear / 1000)) : null,
  };
}

/** Same dock, less friendly assumptions. */
export function stressTests(cartons: Carton[], s: CheckSettings, stores: Outlet[], book: DemandBook) {
  const run = (over: Partial<CheckSettings>) => { const x = { ...s, ...over }; return plannedTotals(cartons, x, stores, book); };
  return [
    { id: 'base', label: 'Your current assumptions', totals: run({}) },
    { id: 'mixed', label: 'Mixed-lot buyers already pay 12% of retail', totals: run({ mixedFlatCents: 0, mixedPctRetail: 0.12 }) },
    { id: 'sorted', label: 'Sorted lots bring a third less', totals: run({ sortedPctRetail: s.sortedPctRetail * (2 / 3) }) },
    { id: 'stores', label: 'Items never sell once sent back to a store', totals: run({ outletRepeat: 0, storeRepeat: 0 }) },
    { id: 'labor', label: 'Opening and pulling cost three times more', totals: run({ openCartonCents: s.openCartonCents * 3, pullCents: s.pullCents * 3 }) },
  ];
}

/* ---------- Learning from outcomes ---------- */

export interface Learned { key: string; items: number; units: number; predictedCents: number; actualCents: number; gainPerUnitCents: number; beatMixed: number }
/** Groups finished items. One item can count under several signs. */
export function learn(rows: Outcome[], keysOf: (o: Outcome) => string[]): Learned[] {
  const m = new Map<string, Learned & { mixed: number; wins: number }>();
  for (const o of rows) for (const key of keysOf(o)) {
    const g = m.get(key) ?? { key, items: 0, units: 0, predictedCents: 0, actualCents: 0, gainPerUnitCents: 0, beatMixed: 0, mixed: 0, wins: 0 };
    m.set(key, g);
    g.items++; g.units += o.units; g.predictedCents += o.predictedCents; g.actualCents += o.actualCents; g.mixed += o.mixedCents;
    if (o.actualCents > o.mixedCents) g.wins++;
    g.gainPerUnitCents = (g.actualCents - g.mixed) / g.units;
    g.beatMixed = g.wins / g.items;
  }
  return [...m.values()].map(({ mixed: _m, wins: _w, ...g }) => g).sort((a, b) => b.gainPerUnitCents - a.gainPerUnitCents);
}
