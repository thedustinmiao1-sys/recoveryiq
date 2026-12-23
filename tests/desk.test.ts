import { describe, expect, it } from 'vitest';
import { guessColumns, importGoods, importSales, isoDate, money, readSheet, TEMPLATE, toCsv } from '../src/desk/importer';
import { bestOf, bestSplit, breakdown, buildEvidence, compare, DEFAULT_ASSUMPTIONS, estimate, findGaps, itemCost, kept, outcomes, score, startingRate, startRateFor, suggestLots, sum, totals, walkAway, type Desk, type Item, type PastSale } from '../src/desk/model';
import { addOffer, addToLot, approve, createLots, freeItems, freshState, outletUsed, putGoods, putSales, record, removeFromLot, reopen, splitLot, toggleExcluded, type State } from '../src/desk/state';

const sale = (o: Partial<PastSale>): PastSale => ({ id: 'x', lot: 'x', date: null, category: 'Shoes', buyer: 'B', exit: 'auction', units: 100, costCents: 100000, grossCents: 30000, feeCents: 3000, freightCents: 2000, handlingCents: 5000, ...o });
const item = (o: Partial<Item>): Item => ({ id: 'i', sku: 's', name: 'n', brand: 'b', category: 'Shoes', condition: 'new', units: 1000, unitCostCents: 2000, location: 'DC', barred: [], ...o });
const desk = (o: Partial<Desk> = {}): Desk => ({ assumptions: DEFAULT_ASSUMPTIONS, evidence: new Map(), outletSpaceLeft: 5000, ...o });
const mapOf = (s: State) => new Map(s.goods.map((i) => [i.id, i]));
const deskOf = (s: State): Desk => ({ assumptions: s.assumptions, evidence: buildEvidence(s.sales, s.lots, mapOf(s)), outletSpaceLeft: s.assumptions.outletSpace - outletUsed(s, mapOf(s)) });

describe('scorecard', () => {
  it('weights the rate by cost and subtracts every cost', () => {
    expect(kept(sale({}))).toBe(20000);
    expect(score([sale({}), sale({ costCents: 300000, grossCents: 10000, feeCents: 0, freightCents: 0, handlingCents: 0 })]).rate).toBeCloseTo(30000 / 400000);
  });
  it('groups spelling variants and has no rate without sales', () => {
    expect(breakdown([sale({}), sale({ category: 'shoes ' })], 'category')).toHaveLength(1);
    expect(score([]).rate).toBeNull();
  });
  it('uses the overall rate for thin categories and skips excluded lots', () => {
    const xs = [sale({}), sale({}), sale({}), sale({ category: 'Home', grossCents: 10000 }), sale({ grossCents: 0, excluded: true })];
    const s = startingRate(xs, 3);
    expect(s.lots).toBe(4);
    expect(s.byCategory.get('shoes')).toBeCloseTo(0.2);
    expect(startRateFor([item({ category: 'Home' })], s)).toBe(s.overall);
    expect(startRateFor([item({}), item({ category: 'Home' })], s)).toBeCloseTo((0.2 + s.overall!) / 2);
  });
  it('only reports a gap with enough lots in both exits', () => {
    const off = (n: number) => Array.from({ length: n }, () => sale({ exit: 'offprice', grossCents: 50000 }));
    const auc = [sale({}), sale({}), sale({})];
    expect(findGaps([...auc, ...off(2)], 3)).toEqual([]);
    expect(findGaps([...auc, ...off(3)], 3)[0]).toMatchObject({ from: 'auction', to: 'offprice', gapCents: 60000 });
  });
});

describe('exit comparison', () => {
  it('works out the auction net by hand', () => {
    const e = estimate([item({ category: 'Unlisted' })], 'auction', desk());
    // $20,000 cost × 22% = $4,400; 10% fee + $150; $0.35 × 1,000 handling; buyer pays freight
    expect([e.grossCents, e.feeCents, e.freightCents, e.handlingCents, e.keepCents]).toEqual([440000, 59000, 0, 35000, 346000]);
  });
  it('switches from the placeholder to history at the minimum number of lots', () => {
    const three = [sale({}), sale({}), sale({})];
    expect(estimate([item({})], 'auction', desk({ evidence: buildEvidence(three.slice(1), [], new Map()) })).historyShare).toBe(0);
    const e = estimate([item({})], 'auction', desk({ evidence: buildEvidence(three, [], new Map()) }));
    expect(e.historyShare).toBe(1);
    expect(e.grossCents).toBe(600000);
  });
  it('rules out barred and full exits and ranks them last', () => {
    const xs = compare([item({ barred: ['offprice'] })], desk({ outletSpaceLeft: 10 }));
    expect(xs.filter((x) => !x.allowed).map((x) => x.exit).sort()).toEqual(['offprice', 'outlet']);
    expect(xs[0].exit).toBe('auction');
    expect(bestOf(compare([item({ barred: ['offprice', 'auction', 'outlet', 'donation'] })], desk()))).toBeNull();
  });
  it('treats an offer as a firm price', () => {
    const e = estimate([item({})], 'offprice', desk(), { id: 'o1', buyer: 'B', exit: 'offprice', priceCents: 500000, feePct: 5, freight: 'buyer' });
    expect([e.feeCents, e.freightCents, e.handlingCents, e.keepCents, e.loCents]).toEqual([25000, 0, 20000, 455000, 455000]);
  });
  it('gives a walk-away price that ties with the next best option', () => {
    const xs = compare([item({ category: 'Unlisted' })], desk());
    const w = walkAway(xs[0], xs, DEFAULT_ASSUMPTIONS)!;
    const again = estimate([item({ category: 'Unlisted' })], xs[0].exit, desk(), { id: 'o', buyer: 'B', exit: xs[0].exit, priceCents: w.priceCents, feePct: DEFAULT_ASSUMPTIONS.exits[xs[0].exit].feePct, freight: 'us' });
    expect(Math.abs(again.keepCents - xs[1].keepCents)).toBeLessThanOrEqual(1);
  });
  it('suggests a split only when it pays after the extra freight', () => {
    const big = [item({ id: 'a' }), item({ id: 'b', category: 'Home' })];
    const s = bestSplit(big, desk())!;
    expect(s.gainCents).toBe(sum(s.parts, (p) => p.best.keepCents) - bestOf(compare(big, desk()))!.keepCents);
    expect(bestSplit([item({ id: 'a', units: 10 }), item({ id: 'b', category: 'Home', units: 10 })], desk())).toBeNull();
  });
  it('never sends more to the outlets than they can take', () => {
    const goods = ["Men's apparel", "Kids' apparel", "Women's apparel"].map((category, k) => item({ id: String(k), category, units: 900 }));
    const out = suggestLots(goods, desk({ outletSpaceLeft: 1000 })).filter((p) => p.best.exit === 'outlet');
    expect(out.length).toBeLessThanOrEqual(1);
  });
});

describe('workflow', () => {
  it('starts with goods in exactly one place', () => {
    const s = freshState();
    const inLots = s.lots.flatMap((l) => l.itemIds);
    expect(new Set(inLots).size).toBe(inLots.length);
    expect(inLots.length + freeItems(s).length).toBe(s.goods.length);
    expect(freshState()).toEqual(s);
  });
  it('does not let an item into two lots', () => {
    const s = freshState();
    const id = freeItems(s)[0].id;
    const a = createLots(s, [{ name: 'A', itemIds: [id] }, { name: 'B', itemIds: [id] }], '2026-12-23');
    expect(a.lots.length).toBe(s.lots.length + 1);
  });
  it('freezes the starting rate and estimate when an exit is approved', () => {
    let s = freshState();
    const lot = s.lots.find((l) => !l.decision)!;
    const goods = lot.itemIds.map((i) => mapOf(s).get(i)!);
    const best = bestOf(compare(goods, deskOf(s)))!;
    s = approve(s, lot.id, best, best, startingRate(s.sales, 3), '', '2026-12-23');
    const frozen = s.lots.find((l) => l.id === lot.id)!.decision;
    s = toggleExcluded(s, s.sales[0].id);
    expect(s.lots.find((l) => l.id === lot.id)!.decision).toEqual(frozen);
    expect(addToLot(s, lot.id, [freeItems(s)[0].id])).toBe(s);
    s = record(s, lot.id, { date: '2026-12-23', buyer: 'B', grossCents: 100000, feeCents: 0, freightCents: 0, handlingCents: 0, note: '' });
    expect(reopen(s, lot.id).lots.find((l) => l.id === lot.id)!.decision).toEqual(frozen);
    const o = outcomes(s.lots, mapOf(s)).find((x) => x.lot.id === lot.id)!;
    expect(o.liftCents).toBe(Math.round(100000 - frozen!.startRate * sum(goods, itemCost)));
  });
  it('drops old offers when the contents change, and splits without losing items', () => {
    let s = freshState();
    const lot = s.lots.find((l) => !l.decision)!;
    s = addOffer(s, lot.id, { buyer: 'B', exit: 'auction', priceCents: 1, feePct: 0, freight: 'us' });
    expect(removeFromLot(s, lot.id, [lot.itemIds[0]]).lots.find((l) => l.id === lot.id)!.offers).toEqual([]);
    const parts = bestSplit(lot.itemIds.map((i) => mapOf(s).get(i)!), deskOf(s))!.parts;
    const t = splitLot(s, lot.id, parts, '2026-12-23');
    expect(t.lots.slice(-parts.length).flatMap((l) => l.itemIds).sort()).toEqual([...lot.itemIds].sort());
    expect(freeItems(t).length).toBe(freeItems(s).length);
  });
  it('totals the lift and learns from single-category results', () => {
    const s = freshState();
    const t = totals(outcomes(s.lots, mapOf(s)));
    expect(t.liftCents).toBeCloseTo(t.keptCents - t.startRate! * t.costCents, -1);
    expect(buildEvidence(s.sales, s.lots, mapOf(s)).get('shoes|offprice')!.lots).toBe(5);
  });
  it('clears made-up lots with an upload and keeps finished ones when goods are replaced', () => {
    const s = freshState();
    expect(putSales(s, [sale({})], 'f', false, true)).toMatchObject({ goods: [], lots: [], salesName: 'f' });
    const g = putGoods(s, [item({ id: 'new' })], 'f', false);
    expect(g.lots.every((l) => l.decision)).toBe(true);
    expect(outcomes(g.lots, mapOf(g)).length).toBe(5);
  });
});

describe('import', () => {
  it('reads both templates without changes', () => {
    for (const kind of ['sales', 'goods'] as const) {
      const sheet = readSheet(TEMPLATE[kind]);
      const map = guessColumns(kind, sheet.headers);
      const r = kind === 'sales' ? importSales(sheet, map, 'U') : importGoods(sheet, map, 'U');
      expect(r.rows).toHaveLength(2);
      expect(r.warnings).toEqual([]);
    }
  });
  it('reads pasted cells with other column names', () => {
    const sheet = readSheet('Dept\tExt Cost\tWinning bid\tCommission\tSold to\nShoes\t$1,200.50\t300\t30\tAcme');
    const r = importSales(sheet, guessColumns('sales', sheet.headers), 'U');
    expect(r.rows[0]).toMatchObject({ category: 'Shoes', costCents: 120050, grossCents: 30000, feeCents: 3000, buyer: 'Acme', exit: 'other' });
    expect(r.warnings.join()).toContain('freight');
  });
  it('explains each skipped row', () => {
    const sheet = readSheet('Category,Total cost,Sale price\nShoes,100,20\nShoes,100,20\n,100,20\nShoes,0,20\nShoes,100,\nShoes,abc,5\nShoes,100,-5');
    const r = importSales(sheet, guessColumns('sales', sheet.headers), 'U');
    expect(r.rows).toHaveLength(1);
    expect(r.rejected.map((x) => x.row)).toEqual([3, 4, 5, 6, 7, 8]);
  });
  it('parses money and dates strictly', () => {
    expect([money('$1,234.5'), money(''), money('0')]).toEqual([123450, null, 0]);
    expect(money('12,34')).toBeNaN();
    expect(money('.')).toBeNaN();
    expect([isoDate('3/4/26'), isoDate('2026-02-30'), isoDate('soon')]).toEqual(['2026-03-04', null, null]);
  });
  it('neutralises formulas in exports but keeps negative numbers', () => {
    expect(toCsv([['=1+1', 'a,b', -5]])).toBe('\'=1+1,"a,b",-5\n');
  });
});
