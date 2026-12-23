/** Reads a spreadsheet export or pasted cells, guesses the columns, and reports every row it could not use. */
import Papa from 'papaparse';
import type { Condition, ExitId, Item, PastSale } from './model';

export type ImportKind = 'sales' | 'goods';
/** `early` fields claim a loosely matching column first, so "Units sold" is not taken for the units on hand. */
export interface FieldDef { id: string; label: string; required: boolean; names: string[]; early?: boolean }

export const FIELDS: Record<ImportKind, FieldDef[]> = {
  sales: [
    { id: 'category', label: 'Category', required: true, names: ['category', 'department', 'dept', 'division', 'product type'] },
    { id: 'cost', label: 'Cost of the goods', required: true, names: ['total cost', 'cost of goods', 'cost', 'extended cost', 'ext cost', 'inventory cost', 'cogs'] },
    { id: 'sale', label: 'Sale price', required: true, names: ['sale price', 'sold for', 'winning bid', 'proceeds', 'gross proceeds', 'gross', 'sale amount', 'revenue', 'price'] },
    { id: 'fees', label: 'Fees', required: false, names: ['fees', 'fee', 'commission', 'marketplace fee', 'seller fee'] },
    { id: 'freight', label: 'Freight you paid', required: false, names: ['freight', 'freight cost', 'shipping', 'transport'] },
    { id: 'handling', label: 'Handling and other costs', required: false, names: ['handling', 'other costs', 'other', 'labor', 'processing'] },
    { id: 'lot', label: 'Lot ID', required: false, names: ['lot id', 'lot', 'lot number', 'lot no', 'lot #', 'pallet'] },
    { id: 'date', label: 'Sale date', required: false, names: ['sale date', 'date', 'sold on', 'close date'] },
    { id: 'buyer', label: 'Buyer', required: false, names: ['buyer', 'customer', 'liquidator', 'sold to', 'partner'] },
    { id: 'exit', label: 'Exit', required: false, names: ['exit', 'channel', 'method', 'disposition', 'sale type'] },
    { id: 'units', label: 'Units', required: false, names: ['units', 'quantity', 'qty', 'pieces'] },
  ],
  goods: [
    { id: 'name', label: 'Description', required: true, names: ['description', 'product name', 'product', 'item', 'name', 'style'] },
    { id: 'category', label: 'Category', required: true, names: ['category', 'department', 'dept', 'division'] },
    { id: 'units', label: 'Units', required: true, names: ['units', 'quantity', 'qty', 'on hand', 'pieces'] },
    { id: 'cost', label: 'Cost of the goods', required: true, names: ['unit cost', 'cost per unit', 'cost'] },
    { id: 'sku', label: 'SKU', required: false, names: ['sku', 'upc', 'style number', 'item number'] },
    { id: 'brand', label: 'Brand', required: false, names: ['brand', 'vendor', 'label'] },
    { id: 'condition', label: 'Condition', required: false, names: ['condition', 'grade'] },
    { id: 'location', label: 'Location', required: false, names: ['location', 'dc', 'warehouse', 'site', 'location id'] },
    { id: 'barred', label: 'Exits the brand rules out', required: false, names: ['not allowed', 'restrictions', 'restricted exits', 'barred', 'brand restriction'] },
    { id: 'price', label: 'Store price today', required: false, early: true, names: ['store price', 'current price', 'current ticket', 'price today'] },
    { id: 'sold8w', label: 'Units sold in stores, last 8 weeks', required: false, early: true, names: ['units sold', 'sold last 8 weeks', 'sold 8 weeks', '8 week sales', 'sold 8wk'] },
    { id: 'storeStock', label: 'Units still in stores', required: false, early: true, names: ['store stock', 'units in stores', 'store on hand', 'in stores'] },
  ],
};

export const TEMPLATE: Record<ImportKind, string> = {
  sales: 'Lot ID,Sale date,Category,Exit,Buyer,Units,Total cost,Sale price,Fees,Freight,Handling\nEX-1,2026-03-04,Shoes,Auction,Example Auctions,1200,26400,5900,590,300,420\nEX-2,2026-03-18,Home,Off-price,Example Closeouts,900,17100,3300,0,765,180\n',
  goods: 'SKU,Description,Brand,Category,Condition,Location,Units,Unit cost,Not allowed,Store price today,Units sold last 8 weeks,Units in stores\nEX-100,Leather ankle boot,Example Brand,Shoes,New,Main DC,240,42.00,,84.00,160,40\nEX-101,Leather satchel,Example Brand,Handbags,New,Main DC,110,58.00,auction; off-price,129.00,20,35\n',
};

/** `rowNums` are the row numbers a person sees in their spreadsheet, for messages about a row. */
export interface Sheet { headers: string[]; rows: string[][]; rowNums: number[] }

/** Every row as pasted, blank ones included, so row numbers match the spreadsheet. */
export function readGrid(text: string): string[][] {
  const { data } = Papa.parse<string[]>(text.replace(/^\uFEFF/, ''));
  return data.map((r) => r.map((c) => c.trim()));
}
const filled = (r: string[]) => r.filter(Boolean).length;
export function sheetAt(grid: string[][], headerRow: number): Sheet {
  const rows: string[][] = [], rowNums: number[] = [];
  grid.forEach((r, i) => { if (i > headerRow && filled(r)) { rows.push(r); rowNums.push(i + 1); } });
  const head = grid[headerRow] ?? [];
  const width = Math.max(head.length, ...rows.slice(0, 500).map((r) => r.length));
  return { headers: Array.from({ length: width }, (_, i) => head[i] || `Column ${i + 1}`), rows, rowNums };
}
/** The row that names the columns. Reports often have a title and a date above it. */
export function findHeader(kind: ImportKind, grid: string[][]): number {
  let best = Math.max(0, grid.findIndex((r) => filled(r) >= 3)), most = 1;
  grid.slice(0, 20).forEach((r, i) => {
    const n = Object.values(guessColumns(kind, r)).filter((c) => c >= 0).length;
    if (n > most) { most = n; best = i; }
  });
  return best;
}
export function readSheet(text: string): Sheet {
  const grid = readGrid(text);
  return sheetAt(grid, Math.max(0, grid.findIndex((r) => filled(r) > 0)));
}

export const norm = (s: string) => s.toLowerCase().replace(/[_\-./()$]+/g, ' ').replace(/\s+/g, ' ').trim();
/** Field id → column index, or -1. Exact names first, then a contained name; a column is used once. */
export function guessColumns(kind: ImportKind, headers: string[]): Record<string, number> {
  const hs = headers.map(norm);
  const used = new Set<number>();
  const map: Record<string, number> = {};
  for (const f of FIELDS[kind]) map[f.id] = -1;
  for (const exact of [true, false]) for (const f of exact ? FIELDS[kind] : [...FIELDS[kind]].sort((a, b) => Number(!!b.early) - Number(!!a.early))) {
    if (map[f.id] >= 0) continue;
    for (const n of f.names) {
      const i = hs.findIndex((h, k) => !used.has(k) && (exact ? h === n : ` ${h} `.includes(` ${n} `)));
      if (i >= 0) { map[f.id] = i; used.add(i); break; }
    }
  }
  return map;
}

/** Cents, null when blank, NaN when unreadable. */
export function money(raw: string): number | null {
  const s = raw.trim().replace(/^USD\s*|\s*USD$/i, '').replace(/[$\s]/g, '');
  if (!s || s === '-') return null;
  if (!/^-?(\d+|\d{1,3}(,\d{3})+)?(\.\d+)?$/.test(s) || !/\d/.test(s)) return NaN;
  return Math.round(Number(s.replace(/,/g, '')) * 100);
}
export function isoDate(raw: string): string | null {
  const s = raw.trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})$/.exec(s);
  const words = /^(?:(\d{1,2})[\s-]+([a-z]{3})[a-z]*|([a-z]{3})[a-z]*\.?\s+(\d{1,2}))[\s,-]+(\d{4}|\d{2})$/i.exec(s);
  const month = words ? 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf((words[2] ?? words[3]).toLowerCase()) : -1;
  const p = words && month >= 0 && month % 3 === 0 ? [+words[5] + (words[5].length === 2 ? 2000 : 0), month / 3 + 1, +(words[1] ?? words[4])]
    : iso ? [+iso[1], +iso[2], +iso[3]] : us ? [+us[3] + (us[3].length === 2 ? 2000 : 0), +us[1], +us[2]] : null;
  if (!p) return null;
  const d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
  return d.getUTCMonth() === p[1] - 1 && d.getUTCDate() === p[2] ? d.toISOString().slice(0, 10) : null;
}
export function toExit(raw: string): ExitId | 'other' {
  const s = norm(raw);
  if (/outlet|clearance store/.test(s)) return 'outlet';
  if (/auction|marketplace|bid|liquidat/.test(s)) return 'auction';
  if (/off ?price|closeout|jobber|wholesale/.test(s)) return 'offprice';
  if (/donat|charit/.test(s)) return 'donation';
  return 'other';
}
/** Null when the words are not ones the rules know. The import then treats the goods as new and says so. */
export function toCondition(raw: string): Condition | null {
  const s = norm(raw);
  return /damag|defect|broken/.test(s) ? 'damaged' : /worn|open|used|shop|fair/.test(s) ? 'worn' : !s || /\bnew\b|sealed|mint/.test(s) ? 'new' : null;
}

/** What a person, or Claude with a person confirming, decided about a file. The rules below do all the arithmetic. */
export interface Choices {
  /** Whether the cost column is for the whole line or for one unit. */
  costIs: 'total' | 'unit';
  /** The fee column is a percent of the sale price, not dollars. */
  feePct: boolean;
  /** nameKey → a standard category, an exit, a condition, or SKIP. */
  names: Record<string, string>;
  /** fixKey → a value typed in for a cell that was blank or unreadable. */
  fixes: Record<string, string>;
}
export const SKIP = 'skip';
export type NameField = 'category' | 'exit' | 'condition' | 'guess';
/** 'guess' is a category worked out from the description of a line that has none. */
export const nameKey = (field: NameField, raw: string) => `${field}|${norm(raw)}`;
export const fixKey = (row: number, field: string) => `${row}:${field}`;
export const defaultChoices = (kind: ImportKind): Choices => ({ costIs: kind === 'sales' ? 'total' : 'unit', feePct: false, names: {}, fixes: {} });

/** `field` is set when typing one value in would rescue the row. */
export interface Rejected { row: number; reason: string; field?: string }
/** The file's own total next to ours, when it has a total row. */
export interface Check { fileCents: number; sumCents: number }
export interface ImportResult<T> { rows: T[]; rejected: Rejected[]; warnings: string[]; check: Check | null }

const EMPTY = /^(n\/?a|#n\/a|#ref!|#value!|none|null|tbd|tba|unknown|pending|[?\-–—.]+)$/i;
/** A cell with "N/A", "TBD" or a dash counted as blank, which is what it means. */
export const cellOf = (map: Record<string, number>, row: string[], id: string) => { const v = map[id] >= 0 ? (row[map[id]] ?? '').trim() : ''; return EMPTY.test(v) ? '' : v; };
const reader = (map: Record<string, number>, row: string[], rowNum: number, c: Choices) => (id: string) => c.fixes[fixKey(rowNum, id)] ?? cellOf(map, row, id);
export const missingRequired = (kind: ImportKind, map: Record<string, number>) => FIELDS[kind].filter((f) => f.required && !(map[f.id] >= 0)).map((f) => f.label);

/** Rows a report adds between the data: totals, and the column names printed again on each page. */
export function rowNoise(headers: string[], row: string[]): 'total' | 'header' | null {
  const first = row.find((c) => c.trim())?.trim() ?? '';
  // Only when it is the row's only wording, so an item called "Total Eclipse tee" stays in.
  if (/^(grand |sub-?\s?)?totals?(?=[\s:]|$)|\b(sub-?\s?)?totals?\s*:?$/i.test(first) && row.filter((c) => /[a-z]{2}/i.test(c)).length === 1) return 'total';
  const named = headers.filter((h) => !/^Column \d+$/.test(h)).length;
  return named > 1 && headers.filter((h, i) => (row[i] ?? '').trim() === h).length >= named - 1 ? 'header' : null;
}
const NOISE = { total: 'A total row, not a sale or an item', header: 'The column names again' };

/** Accounting exports often show costs as (590) or -590. */
const amount = (raw: string) => { const p = /^\((.+)\)$/.exec(raw.trim()); const v = money(p ? p[1] : raw); return p && v ? -v : v; };
const quantity = (raw: string) => (/^(\d+|\d{1,3}(,\d{3})+)(\.0+)?$/.test(raw) ? Number(raw.replace(/,/g, '')) : NaN);
const percent = (raw: string) => { const m = /^(\d+(?:\.\d+)?)\s*%?$/.exec(raw.trim()); return m && Number(m[1]) <= 100 ? Number(m[1]) : NaN; };

const COSTS = [['fees', 'Fees'], ['freight', 'Freight'], ['handling', 'Handling']] as const;

export function importSales(sheet: Sheet, map: Record<string, number>, stamp: string, c: Choices = defaultChoices('sales')): ImportResult<PastSale> {
  const rows: PastSale[] = [], rejected: Rejected[] = [], warnings: string[] = [];
  const seen = new Set<string>(), sold = new Set<string>();
  const blanks: Record<string, number> = {};
  let badDates = 0, profit = 0, noExit = 0, fileTotal: number | null = null;
  const noise = sheet.rows.map((r) => rowNoise(sheet.headers, r));
  // A cost column that is negative in every row is a sign convention, not an error.
  const flipped = COSTS.filter(([id]) => {
    const xs = sheet.rows.filter((_, k) => !noise[k]).map((r) => amount(cellOf(map, r, id))).filter((v) => v !== null && v !== 0);
    return xs.length > 0 && xs.every((v) => v! < 0);
  }).map(([id]) => id as string);

  sheet.rows.forEach((r, k) => {
    const row = sheet.rowNums[k];
    const get = reader(map, r, row, c);
    const no = (reason: string, field?: string) => { rejected.push({ row, reason, field }); };
    if (noise[k]) {
      const v = noise[k] === 'total' ? amount(get('sale')) : null;
      if (v !== null && !Number.isNaN(v)) fileTotal = v; // the last total row is the grand total
      return no(NOISE[noise[k]]);
    }
    const dup = r.map((x) => x.trim().toLowerCase()).join('|');
    if (seen.has(dup)) return no('Exact copy of an earlier row');
    seen.add(dup);
    const written = get('category');
    const category = c.names[nameKey('category', written)] ?? written;
    if (!written) return no('No category', 'category');
    if (category === SKIP) return no(`You left out “${written}”`);

    const units = get('units') ? quantity(get('units')) : null;
    let cost = amount(get('cost'));
    if (cost !== null && (Number.isNaN(cost) || cost < 0)) return no(`Cost is not a valid amount: “${get('cost')}”`, 'cost');
    if (!cost) return no('Cost is missing or zero, so recovery cannot be worked out', 'cost');
    if (c.costIs === 'unit') {
      if (!units) return no('Units are missing or not a whole number, so the total cost cannot be worked out', 'units');
      cost = Math.round(cost * units);
    }
    const sale = amount(get('sale'));
    if (sale !== null && (Number.isNaN(sale) || sale < 0)) return no(`Sale price is not a valid amount: “${get('sale')}”`, 'sale');
    if (sale === null) return no('Sale price is missing. Enter 0 if the goods brought in nothing', 'sale');

    const paid: Record<string, number> = {};
    for (const [id, label] of COSTS) {
      const raw = get(id);
      if (id === 'fees' && raw && (c.feePct || raw.endsWith('%'))) {
        const pct = percent(raw);
        if (Number.isNaN(pct)) return no(`Fees are not a valid percent: “${raw}”`, id);
        paid[id] = Math.round((sale * pct) / 100);
        continue;
      }
      const v = amount(raw);
      const flip = flipped.includes(id) && c.fixes[fixKey(row, id)] === undefined ? -1 : 1;
      if (v !== null && (Number.isNaN(v) || v * flip < 0)) return no(`${label} is not a valid amount: “${raw}”`, id);
      if (v === null && map[id] >= 0) blanks[label.toLowerCase()] = (blanks[label.toLowerCase()] ?? 0) + 1;
      paid[id] = Math.abs(v ?? 0);
    }
    const date = isoDate(get('date'));
    if (get('lot')) {
      const same = [norm(get('lot')), category.toLowerCase(), cost, sale, date].join('|');
      if (sold.has(same)) return no(`Same lot, cost and sale price as an earlier row: ${get('lot')}`);
      sold.add(same);
    }
    if (get('date') && !date) badDates++;
    if (sale > cost) profit++;
    const exit = (c.names[nameKey('exit', get('exit'))] as ExitId | undefined) ?? toExit(get('exit'));
    if ((exit as string) === 'other') noExit++;
    rows.push({
      id: `${stamp}-${row}`, lot: get('lot') || `Row ${row}`, date, category, buyer: get('buyer') || 'Not given', exit, units: units !== null && Number.isFinite(units) ? units : null,
      costCents: cost, grossCents: sale, feeCents: paid.fees, freightCents: paid.freight, handlingCents: paid.handling,
    });
  });
  const absent = COSTS.slice(0, 2).filter(([id]) => !(map[id] >= 0)).map(([id]) => id);
  if (absent.length) warnings.push(`No ${absent.join(' or ')} column, so recovery will look higher than it really was.`);
  for (const [label, n] of Object.entries(blanks)) warnings.push(`${n} ${n === 1 ? 'row has' : 'rows have'} no ${label} and will count as $0.`);
  if (flipped.length) warnings.push(`Negative amounts for ${flipped.join(' and ')} are read as costs you paid.`);
  if (noExit) warnings.push(`${noExit} ${noExit === 1 ? 'row has' : 'rows have'} no exit I recognise. They count in the starting rate but cannot improve estimates.`);
  if (badDates) warnings.push(`${badDates} ${badDates === 1 ? 'date' : 'dates'} could not be read and will be left blank.`);
  if (profit) warnings.push(`${profit} ${profit === 1 ? 'row sold' : 'rows sold'} for more than cost. Check that cost is the total for the lot, not per unit.`);
  return { rows, rejected, warnings, check: fileTotal === null ? null : { fileCents: fileTotal, sumCents: rows.reduce((n, x) => n + x.grossCents, 0) } };
}

export function importGoods(sheet: Sheet, map: Record<string, number>, stamp: string, c: Choices = defaultChoices('goods')): ImportResult<Item> {
  const rows: Item[] = [], rejected: Rejected[] = [], warnings: string[] = [];
  const odd = new Set<string>(), rules = new Set<string>();
  let unread = 0;
  sheet.rows.forEach((r, k) => {
    const row = sheet.rowNums[k];
    const get = reader(map, r, row, c);
    const no = (reason: string, field?: string) => { rejected.push({ row, reason, field }); };
    const noise = rowNoise(sheet.headers, r);
    if (noise) return no(NOISE[noise]);
    const name = get('name'), written = get('category');
    if (!name) return no('No description', 'name');
    const category = written ? c.names[nameKey('category', written)] ?? written : c.names[nameKey('guess', name)];
    if (!category) return no('No category', 'category');
    if (category === SKIP) return no(`You left out “${written || name}”`);
    const units = quantity(get('units'));
    if (!Number.isInteger(units) || units <= 0) return no(`Units must be a whole number above zero: “${get('units')}”`, 'units');
    const cost = amount(get('cost'));
    if (!cost || cost < 0) return no(`Cost is missing or not valid: “${get('cost')}”`, 'cost');
    const condition = (c.names[nameKey('condition', get('condition'))] as Condition | undefined) ?? toCondition(get('condition'));
    if (!condition) odd.add(get('condition'));
    const barred = new Set<ExitId>();
    for (const part of get('barred').split(/[;,|/]/).filter((x) => x.trim())) { const e = toExit(part); if (e === 'other') rules.add(part.trim()); else barred.add(e); }
    // Only the rescue check uses these, so a gap or a typo never costs the row.
    const count = (id: string) => { const v = get(id) ? quantity(get(id)) : undefined; if (Number.isNaN(v)) { unread++; return undefined; } return v; };
    let price = amount(get('price')) ?? undefined;
    if (price !== undefined && !(price > 0)) { unread++; price = undefined; }
    rows.push({ priceCents: price, sold8w: count('sold8w'), storeStock: count('storeStock'), id: `${stamp}-${row}`, sku: get('sku') || `Row ${row}`, name, brand: get('brand') || 'Not given', category, condition: condition ?? 'new', units, unitCostCents: c.costIs === 'total' ? Math.round(cost / units) : cost, location: get('location') || 'Not given', barred: [...barred] });
  });
  const list = (xs: Set<string>) => [...xs].slice(0, 5).map((x) => `“${x}”`).join(', ') + (xs.size > 5 ? ` and ${xs.size - 5} more` : '');
  if (!(map.condition >= 0)) warnings.push('No condition column, so everything is treated as new.');
  if (odd.size) warnings.push(`Conditions I do not recognise are treated as new: ${list(odd)}.`);
  if (!(map.barred >= 0)) warnings.push('No column for brand restrictions, so every exit will be offered.');
  const absent = (['price', 'sold8w', 'storeStock'] as const).filter((id) => !(map[id] >= 0));
  if (absent.length) warnings.push(`No ${absent.map((id) => FIELDS.goods.find((f) => f.id === id)!.label.toLowerCase()).join('; no ')}. The rescue check needs all three, so these goods go straight to lots.`);
  if (unread) warnings.push(`${unread} store ${unread === 1 ? 'figure' : 'figures'} could not be read. Those items cannot be checked for rescue.`);
  if (rules.size) warnings.push(`Brand restrictions I could not read, so they are not enforced: ${list(rules)}.`);
  return { rows, rejected, warnings, check: null };
}

/** One CSV cell. Text that a spreadsheet would run as a formula is neutralised. */
const cell = (v: string | number) => {
  const s = typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = (rows: (string | number)[][]) => rows.map((r) => r.map(cell).join(',')).join('\n') + '\n';
