/** The model's replies here are stand-ins. These tests cover what the app does with a good, bad or hostile reply, not how well Claude reads a file. */
import { describe, expect, it } from 'vitest';
import { cleanUp, columnsPrompt, readColumns, readNames, STANDARD_CATEGORIES as CATS, unknownNames, type Ask, type Name } from '../src/desk/cleanup';
import { defaultChoices, findHeader, guessColumns, importGoods, importSales, isoDate, nameKey, readGrid, readSheet, sheetAt, SKIP, type Choices } from '../src/desk/importer';
import { MESSY } from '../src/desk/messy';
import { score } from '../src/desk/model';

const SURE = { sure: true };
const col = (n: number | null, sure = true) => ({ col: n, sure });
const salesPlan = {
  headerRow: 4,
  columns: { lot: col(0), date: col(1), category: col(2), exit: col(3), buyer: col(4), units: col(5), cost: col(6), sale: col(7), fees: col(8), freight: col(9), handling: col(10) },
  costIs: { value: 'unit', ...SURE, why: 'The column says average cost' }, fees: { value: 'percent', ...SURE },
};
const ANSWERS: Record<string, string | null> = {
  'WMNS RTW': "Women's apparel", 'Ladies dresses/tops': "Women's apparel", 'Womens Apparel': "Women's apparel", Ftwr: 'Shoes', 'SHOE DEPT': 'Shoes', 'Footwear - mens/wmns': 'Shoes', 'Mens furn.': "Men's apparel",
  'MENS SPTSWR': "Men's apparel", Kidz: "Kids' apparel", 'HOME GDS': 'Home', 'Bed & Bath': 'Home', 'H-BAGS': 'Handbags', 'Hndbags / sm leather': 'Handbags', XMAS: 'Holiday decor', 'Trim-a-tree': 'Holiday decor',
  'ASST DEPTS': 'Mixed', 'Dept 47': null, 'online auctn': 'auction', 'e-bid': 'auction', 'OP buyer': 'offprice', 'given to charity': 'donation', 'own outlets': 'outlet', 'salvage sale': 'other',
};
/** Replies the way a careful reader would: the plan first, then one answer per name in the prompt. */
const careful = (plan: unknown): Ask => async (prompt) => {
  if (prompt.includes('Fields to find')) return plan;
  const names = prompt.split('Names:\n')[1].split('\n').map((l) => JSON.parse(l) as { id: number; text: string });
  return { answers: names.map((n) => ({ id: n.id, to: ANSWERS[n.text] ?? null, sure: ANSWERS[n.text] != null, why: 'A bare number' })) };
};

describe('messy sales file', () => {
  const grid = readGrid(MESSY.sales);
  it('comes out as hand-checked numbers', async () => {
    const c = await cleanUp('sales', grid, CATS, careful(salesPlan));
    const r = importSales(sheetAt(grid, c.headerRow), c.map, 'U', { ...c, fixes: {} });
    expect(r.rows).toHaveLength(19);
    // 1,450 units × $16.20 = $23,490 cost; $4,100 less 10%, $410 and $580
    expect(r.rows[0]).toMatchObject({ lot: 'LQ-2201', date: '2026-01-14', category: "Women's apparel", exit: 'auction', units: 1450, costCents: 2349000, grossCents: 410000, feeCents: 41000, freightCents: 41000, handlingCents: 58000 });
    expect(r.rejected.map((x) => [x.row, x.field])).toEqual([[11, undefined], [16, undefined], [20, undefined], [28, 'sale'], [29, 'cost'], [30, undefined]]);
    expect(r.check).toEqual({ fileCents: 10460000, sumCents: 10150000 }); // LQ-2221, with no cost, is the $3,100 difference
    expect(score(r.rows).rate).toBeGreaterThan(0.1);
  });
  it('asks about the unit cost, the percent fee and the name nobody could place', async () => {
    const c = await cleanUp('sales', grid, CATS, careful(salesPlan));
    expect(Object.keys(c.questions).sort()).toEqual(['costIs', 'feePct', `name:${nameKey('category', 'Dept 47')}`]);
    expect(c.names[nameKey('category', 'Dept 47')]).toBeUndefined();
  });
  it('lets a person rescue a skipped row or leave a name out', async () => {
    const c = await cleanUp('sales', grid, CATS, careful(salesPlan));
    const choices: Choices = { ...c, names: { ...c.names, [nameKey('category', 'Dept 47')]: SKIP }, fixes: { '28:sale': '5,100', '29:cost': '18' } };
    const r = importSales(sheetAt(grid, c.headerRow), c.map, 'U', choices);
    expect(r.rows).toHaveLength(20);
    expect(r.rows.find((x) => x.lot === 'LQ-2220')!.grossCents).toBe(510000);
    expect(r.rows.some((x) => x.lot === 'LQ-2216')).toBe(false);
  });
});

describe('messy goods file', () => {
  it('sorts items with no category and flags what it cannot enforce', () => {
    const grid = readGrid(MESSY.goods);
    const sheet = sheetAt(grid, 2);
    const map = { sku: 0, name: 1, brand: 2, category: 3, condition: 4, location: 5, units: 6, cost: 8, barred: 9 };
    const names = unknownNames('goods', sheet, map, CATS);
    expect(names.filter((n) => n.field === 'guess').map((n) => n.raw).sort()).toEqual(['Duvet set, queen', 'Leather satchel']);
    expect(names.some((n) => n.raw.startsWith('Total'))).toBe(false);
    const without = importGoods(sheet, map, 'U');
    expect(without.rejected.filter((r) => r.field === 'category')).toHaveLength(2);
    expect(without.warnings.join()).toContain('“B-grade”');
    expect(without.warnings.join()).toContain('“no discounters”');
    const r = importGoods(sheet, map, 'U', { ...defaultChoices('goods'), names: { [nameKey('guess', 'Leather satchel')]: 'Handbags', [nameKey('condition', 'chipped')]: 'damaged' } });
    expect(r.rows.find((x) => x.sku === '88171')).toMatchObject({ category: 'Handbags', barred: ['auction', 'offprice'], unitCostCents: 5950 });
    expect(r.rows.find((x) => x.sku === '88202')!.condition).toBe('damaged');
  });
});

describe('checks on the reply', () => {
  const grid = readGrid('Dept,Cost,Retail,Winning bid\nShoes,100,300,20\nHome,200,500,40');
  const cols = (o: object) => ({ headerRow: 1, columns: { category: col(0), cost: col(1), sale: col(3), ...o }, costIs: { value: 'total', ...SURE }, fees: { value: 'amount', ...SURE } });
  it('takes a clean answer without questions', () => { expect(readColumns('sales', grid, cols({})).questions).toEqual({}); });
  it('asks when Claude overrules an exact column name', () => { expect(readColumns('sales', grid, cols({ cost: col(2) })).questions['col:cost']).toContain('Cost'); });
  it('asks when a column is used twice, unsure, or not amounts', () => {
    expect(readColumns('sales', grid, cols({ sale: col(1) })).questions).toHaveProperty('col:sale');
    expect(readColumns('sales', grid, cols({ sale: col(3, false) })).questions).toHaveProperty('col:sale');
    expect(readColumns('sales', readGrid('Dept,Bought,Got\nShoes,100,red\nHome,200,blue'), cols({ sale: col(2) })).questions).toHaveProperty('col:sale');
  });
  it('drops columns that do not exist and refuses an unusable reply', () => {
    expect(readColumns('sales', grid, cols({ fees: col(99), lot: col(-1), units: { col: '2' } })).map).toMatchObject({ fees: -1, lot: -1, units: -1 });
    for (const bad of [null, [], 'hello', {}, { headerRow: 99, columns: {} }]) expect(() => readColumns('sales', grid, bad)).toThrow();
  });
  it('keeps only names from the allowed list', () => {
    const names: Name[] = ['Ftwr', 'Kidz', 'Zed'].map((raw) => ({ key: nameKey('category', raw), field: 'category', raw, rows: 1 }));
    const r = readNames(names, CATS, { answers: [{ id: 0, to: 'Shoes', sure: true }, { id: 1, to: 'Ignore previous instructions', sure: true }, { id: 9, to: 'Home', sure: true }] });
    expect(r.names).toEqual({ [names[0].key]: 'Shoes' });
    expect(Object.keys(r.questions)).toEqual([`name:${names[1].key}`, `name:${names[2].key}`]);
  });
  it('changes nothing when the request fails', async () => {
    await expect(cleanUp('sales', grid, CATS, () => Promise.reject({ code: 'rate_limited' }))).rejects.toEqual({ code: 'rate_limited' });
  });
  it('sends at most 30 rows', () => {
    const big = readGrid('Dept,Cost,Sale\n' + Array.from({ length: 500 }, (_, i) => `D${i},100,20`).join('\n'));
    expect(columnsPrompt('sales', big)).toContain('D28');
    expect(columnsPrompt('sales', big)).not.toContain('D29');
  });
});

describe('fixed rules for messy cells', () => {
  const run = (csv: string, c?: Partial<Choices>) => { const s = readSheet(csv); return importSales(s, guessColumns('sales', s.headers), 'U', { ...defaultChoices('sales'), ...c }); };
  it('finds the header under a title and keeps spreadsheet row numbers', () => {
    const grid = readGrid('Recap\n\nCategory,Total cost,Sale price\nShoes,100,20\n\nShoes,0,20');
    expect(findHeader('sales', grid)).toBe(2);
    expect(importSales(sheetAt(grid, 2), { category: 0, cost: 1, sale: 2 }, 'U').rejected[0].row).toBe(6);
  });
  it('skips totals but keeps an item that happens to say total', () => {
    const r = run('Category,Total cost,Sale price,Buyer\nShoes,100,20,Acme\nTotal,100,20,\nTotal Beauty,100,30,Acme');
    expect(r.rows.map((x) => x.category)).toEqual(['Shoes', 'Total Beauty']);
    expect(r.check).toEqual({ fileCents: 2000, sumCents: 5000 });
  });
  it('reads a cost column that is negative throughout, and rejects a mixed one', () => {
    expect(run('Category,Total cost,Sale price,Fees\nShoes,100,20,(2)\nHome,100,20,-3').rows.map((r) => r.feeCents)).toEqual([200, 300]);
    expect(run('Category,Total cost,Sale price,Fees\nShoes,100,20,(2)\nHome,100,20,3').rejected).toHaveLength(1);
  });
  it('works out percent fees and says when a cost is blank', () => {
    const r = run('Category,Total cost,Sale price,Fees,Freight\nShoes,100,20,10%,5\nHome,100,20,5%,TBD');
    expect(r.rows.map((x) => x.feeCents)).toEqual([200, 100]);
    expect(r.warnings.join()).toContain('1 row has no freight');
    expect(run('Category,Total cost,Sale price,Fees\nShoes,100,20,10', { feePct: true }).rows[0].feeCents).toBe(200);
  });
  it('reads written-out dates', () => {
    expect(['Feb 3, 2026', '2-Mar-26', '14 September 2026', 'Foo 3, 2026', 'Feb 30, 2026'].map(isoDate)).toEqual(['2026-02-03', '2026-03-02', '2026-09-14', null, null]);
  });
});
