import { describe, expect, it } from 'vitest';
import { buildDemand, buildDock, buildLotSeeds, DESTINATIONS } from '../src/check/data';
import {
  cartonCall, chanceAt, DEFAULT_CHECK_SETTINGS as S, demandKey, evaluateItem, withSent,
  type CheckItem, type DemandBook, type Outlet,
} from '../src/check/engine';
import { businessCase, evaluateDock, learn, plannedTotals, shiftTotals, stressTests } from '../src/check/metrics';
import { actualNet, closeCartons, decide, EMPTY_CHECK, openLots, outcomes, recordSale, sellLot, ship, undo, type CheckState } from '../src/check/state';

const STORES: Outlet[] = [{ id: 'OUT-1', name: 'Outlet One', kind: 'outlet' }, { id: 'S-1', name: 'Store One', kind: 'store' }];
// kitchen: demand index 1.0, and under 90 days old there is no decay, so the arithmetic is easy to follow.
const item = (over: Partial<CheckItem> = {}): CheckItem => ({
  id: 'I-1', cartonId: 'C-1', sku: '1', name: 'Mixer', dept: 'kitchen', vendor: 'V', tier: 'national', retailCents: 20_000, ticketCents: 10_000, costCents: 9_000,
  ageDays: 60, markdowns: 1, units: 2, condition: 'tagged', size: 'One size', originStoreId: 'S-9', vendorRule: 'none', ...over,
});
const book = (outlet: number, store: number): DemandBook => ({
  [demandKey('OUT-1', 'kitchen', 'national')]: { sold8w: outlet, onHand: 0, missingSizes: ['M'] },
  [demandKey('S-1', 'kitchen', 'national')]: { sold8w: store, onHand: 0, missingSizes: [] },
});
const NONE: DemandBook = {};

describe('last-check rule', () => {
  it('works out each destination by hand', () => {
    const v = evaluateItem(item(), S, STORES, book(40, 40));
    const [mixed, sorted, outlet, store] = v.options;
    expect(mixed.netCents).toBeCloseTo(600 + 0.03 * 20_000 - 65); // $11.35
    expect(sorted.netCents).toBeCloseTo(0.15 * 20_000 - 125 - 60 - 40); // $27.75
    expect(outlet.netCents).toBeCloseTo(0.45 * 6_000 + 0.55 * (1_135 - 250) - 650);
    expect(store.netCents).toBeCloseTo(0.2 * 7_000 + 0.8 * (1_135 - 250) - 650);
    expect(v.best?.dest).toBe('sorted');
    expect(v.gainCents).toBeCloseTo(1_640);
  });
  it('leaves cheap goods alone', () => {
    expect(evaluateItem(item({ retailCents: 4_000, ticketCents: 2_000 }), S, STORES, book(40, 40)).pull).toBe(false);
  });
  it('sends an item to a store only when it beats the sorted lot by the minimum gain', () => {
    const generous = { ...S, outletRepeat: 0.75 };
    const v = evaluateItem(item(), generous, STORES, book(40, 0));
    const gap = v.options[2].netCents - v.options[1].netCents;
    expect(gap).toBeGreaterThan(0);
    expect(evaluateItem(item(), { ...generous, minGainCents: Math.floor(gap) }, STORES, book(40, 0)).best?.dest).toBe('outlet');
    expect(evaluateItem(item(), { ...generous, minGainCents: Math.ceil(gap) + 1 }, STORES, book(40, 0)).best?.dest).toBe('sorted');
  });
  it('uses the named store\'s own sales, not an average', () => {
    expect(chanceAt({ sold8w: 8, onHand: 6, missingSizes: [] }, 2, 0.5, false, S)).toBe(0); // sells 6 in 6 weeks, already holds 6
    expect(chanceAt({ sold8w: 8, onHand: 5, missingSizes: [] }, 2, 0.5, false, S)).toBeCloseTo(0.25); // room for 1 of 2
    expect(chanceAt(undefined, 2, 0.5, false, S)).toBe(0);
    expect(chanceAt({ sold8w: 80, onHand: 0, missingSizes: ['M'] }, 1, 0.5, true, S)).toBeCloseTo(0.625);
  });
  it('never sends an item back to the store that could not sell it', () => {
    const v = evaluateItem(item({ originStoreId: 'OUT-1' }), S, STORES, book(40, 0));
    expect(v.options.some((o) => o.store?.id === 'OUT-1')).toBe(false);
  });
  it('stock already promised to a store uses up its room', () => {
    const sent = withSent(book(8, 0), [{ storeId: 'OUT-1', dept: 'kitchen', tier: 'national', units: 6 }]);
    expect(evaluateItem(item(), S, STORES, sent).options[2].chance).toBe(0);
  });
  it('obeys vendor rules and stops when nothing is allowed', () => {
    const noMixed = evaluateItem(item({ vendorRule: 'no_mixed', retailCents: 2_000 }), S, STORES, NONE);
    expect(noMixed.ruleBreak && noMixed.pull).toBe(true);
    expect(noMixed.best?.dest).toBe('sorted');
    expect(evaluateItem(item({ vendorRule: 'no_liquidation' }), S, STORES, book(40, 0)).best?.dest).toBe('outlet');
    expect(evaluateItem(item({ vendorRule: 'no_liquidation', condition: 'damaged' }), S, STORES, book(40, 0)).best).toBeNull();
  });
  it('damage seen at the dock changes the answer', () => {
    expect(evaluateItem(item(), S, STORES, NONE, { units: 2, condition: 'damaged' }).pull).toBe(false);
  });
  it('opens a carton only when the gain covers the labor', () => {
    const it1 = item({ units: 1 });
    const v = new Map([[it1.id, evaluateItem(it1, S, STORES, NONE)]]);
    expect(cartonCall([it1], v, S).open).toBe(true);
    expect(cartonCall([it1], v, { ...S, openCartonCents: 5_000 }).open).toBe(false);
  });
});

const act = (s: CheckState, i: CheckItem, dest: 'mixed' | 'sorted' | 'outlet', b = book(40, 0)) => {
  const v = evaluateItem(i, S, STORES, b);
  const o = v.options.find((x) => x.dest === dest)!;
  return decide(s, { itemId: i.id, dept: i.dept, dest, storeId: o.store?.id, units: i.units, condition: i.condition, signs: ['tags'], note: '', followed: true }, o, v.mixed);
};

describe('shift workflow', () => {
  it('blocks a second decision and lets one be undone until it ships', () => {
    let s = act(EMPTY_CHECK, item(), 'outlet');
    expect(act(s, item(), 'mixed')).toBe(s);
    s = closeCartons(s, ['C-1'], 'checked');
    const back = undo(s, 'I-1', 'C-1');
    expect(back.decisions).toEqual({});
    expect(back.cartons).toEqual({});
    s = ship(s, 'I-1');
    expect(undo(s, 'I-1', 'C-1')).toBe(s);
  });
  it('records a store sale and what it really netted', () => {
    let s = ship(act(EMPTY_CHECK, item(), 'outlet'), 'I-1');
    expect(recordSale(s, 'I-1', 3, 5_000)).toBe(s); // more than were sent
    s = recordSale(s, 'I-1', 1, 5_000);
    // one sold at $50, one came back at $8.85, both paid $6.50 of costs
    expect(actualNet(s, s.decisions['I-1'])).toBe(5_000 + 885 - 1_300);
    expect(outcomes(s)[0].simulated).toBe(false);
  });
  it('sells a sorted lot only at its minimum size and shares out the bid', () => {
    const seeds = { kitchen: { units: 58, grossCents: 100_000 } };
    const s = act(EMPTY_CHECK, item(), 'sorted');
    const lot = openLots(s, seeds)[0];
    expect(lot.units).toBe(60);
    expect(lot.expectedCents).toBe(106_000);
    expect(sellLot(s, { ...lot, units: 59 }, 90_000)).toBe(s);
    const sold = sellLot(s, lot, 53_000); // half of what was expected
    expect(actualNet(sold, sold.decisions['I-1'])).toBe(2 * (1_500 - 225));
    expect(openLots(sold, seeds)).toEqual([]);
  });
});

describe('results', () => {
  const dock = buildDock();
  const demand = buildDemand();
  it('is the same dock every time, with unique cartons and items', () => {
    expect(buildDock()).toEqual(dock);
    expect(new Set(dock.map((c) => c.id)).size).toBe(dock.length);
    expect(new Set(dock.flatMap((c) => c.items.map((i) => i.id))).size).toBe(dock.flatMap((c) => c.items).length);
    expect(Object.values(buildLotSeeds()).every((l) => l.units < S.sortedLotMin)).toBe(true);
  });
  it('a dock where nothing is pulled gains nothing', () => {
    const t = plannedTotals(dock, { ...S, minGainCents: 100_000 }, DESTINATIONS, demand);
    // Only vendor-rule items still come out.
    expect(t.pulledUnits).toBeLessThan(25);
    const sealed = closeCartons(EMPTY_CHECK, dock.map((c) => c.id), 'sealed');
    const shift = shiftTotals(dock, sealed, evaluateDock(dock, S, DESTINATIONS, demand));
    expect(shift.gainCents).toBeCloseTo(0);
    expect(shift.openingCents).toBe(0);
  });
  it('following every suggestion by hand matches the plan', () => {
    let s = EMPTY_CHECK;
    let b = demand;
    for (const c of dock) {
      const verdicts = evaluateDock([c], S, DESTINATIONS, b);
      if (!cartonCall(c.items, verdicts, S).open) { s = closeCartons(s, [c.id], 'sealed'); continue; }
      for (const i of c.items) {
        const v = evaluateItem(i, S, DESTINATIONS, b);
        if (!v.pull) continue;
        s = decide(s, { itemId: i.id, dept: i.dept, dest: v.best?.dest ?? 'hold', storeId: v.best?.store?.id, units: i.units, condition: i.condition, signs: [], note: '', followed: true }, v.best, v.mixed);
        if (v.best?.store) b = withSent(b, [{ storeId: v.best.store.id, dept: i.dept, tier: i.tier, units: i.units }]);
      }
      s = closeCartons(s, [c.id], 'checked');
    }
    const plan = plannedTotals(dock, S, DESTINATIONS, demand);
    const shift = shiftTotals(dock, s, evaluateDock(dock, S, DESTINATIONS, b));
    expect(shift.gainCents).toBeCloseTo(plan.gainCents, 4);
    expect(shift.pulledUnits).toBe(plan.pulledUnits);
    expect(shift.checkKnownCents).toBeCloseTo(plan.checkKnownCents, 4);
  });
  it('stress tests only ever lower the gain', () => {
    const [base, ...rest] = stressTests(dock, S, DESTINATIONS, demand);
    for (const r of rest) expect(r.totals.gainCents).toBeLessThan(base.totals.gainCents);
  });
  it('break-even earns exactly the fee', () => {
    const c = { unitsPerYear: 600_000, gainPerItemCents: 1_500, checkPerItemCents: 300, feeCents: 10_000_000 };
    const { breakEven } = businessCase({ ...c, perThousand: 1 });
    expect(breakEven).toBeCloseTo(13.89, 2);
    expect(businessCase({ ...c, perThousand: breakEven! }).netCents).toBeCloseTo(0);
    expect(businessCase({ ...c, gainPerItemCents: 200, perThousand: 5 }).breakEven).toBeNull();
  });
  it('groups outcomes by sign', () => {
    const o = { id: 'a', dest: 'sorted' as const, dept: 'kitchen', units: 2, signs: ['tags', 'price'], predictedCents: 4_000, actualCents: 3_000, mixedCents: 2_000, simulated: false };
    const l = learn([o, { ...o, id: 'b', signs: ['tags'], actualCents: 1_000 }], (x) => x.signs);
    expect(l.map((x) => x.key)).toEqual(['price', 'tags']);
    expect(l[0].gainPerUnitCents).toBe(500);
    expect(l[1].beatMixed).toBe(0.5);
  });
});
