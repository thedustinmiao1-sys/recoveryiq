/** Reads a spreadsheet export or pasted cells, guesses the columns, and reports every row it could not use. */
import Papa from 'papaparse';
import type { Condition, ExitId, Item, PastSale } from './model';

export type ImportKind = 'sales' | 'goods';
export interface FieldDef { id: string; label: string; required: boolean; names: string[] }

export const FIELDS: Record<ImportKind, FieldDef[]> = {
  sales: [
    { id: 'category', label: 'Category', required: true, names: ['category', 'department', 'dept', 'division', 'product type'] },
    { id: 'cost', label: 'Total cost of the goods', required: true, names: ['total cost', 'cost of goods', 'cost', 'extended cost', 'ext cost', 'inventory cost', 'cogs'] },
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
    { id: 'cost', label: 'Cost per unit', required: true, names: ['unit cost', 'cost per unit', 'cost'] },
    { id: 'sku', label: 'SKU', required: false, names: ['sku', 'upc', 'style number', 'item number'] },
    { id: 'brand', label: 'Brand', required: false, names: ['brand', 'vendor', 'label'] },
    { id: 'condition', label: 'Condition', required: false, names: ['condition', 'grade'] },
    { id: 'location', label: 'Location', required: false, names: ['location', 'dc', 'warehouse', 'site', 'location id'] },
    { id: 'barred', label: 'Exits the brand rules out', required: false, names: ['not allowed', 'restrictions', 'restricted exits', 'barred', 'brand restriction'] },
  ],
};

export const TEMPLATE: Record<ImportKind, string> = {
  sales: 'Lot ID,Sale date,Category,Exit,Buyer,Units,Total cost,Sale price,Fees,Freight,Handling\nEX-1,2026-03-04,Shoes,Auction,Example Auctions,1200,26400,5900,590,300,420\nEX-2,2026-03-18,Home,Off-price,Example Closeouts,900,17100,3300,0,765,180\n',
  goods: 'SKU,Description,Brand,Category,Condition,Location,Units,Unit cost,Not allowed\nEX-100,Leather ankle boot,Example Brand,Shoes,New,Main DC,240,42.00,\nEX-101,Leather satchel,Example Brand,Handbags,New,Main DC,110,58.00,auction; off-price\n',
};

export interface Sheet { headers: string[]; rows: string[][] }
export function readSheet(text: string): Sheet {
  const { data } = Papa.parse<string[]>(text.replace(/^\uFEFF/, ''), { skipEmptyLines: 'greedy' });
  const [head = [], ...rows] = data;
  return { headers: head.map((h, i) => h.trim() || `Column ${i + 1}`), rows };
}

const norm = (s: string) => s.toLowerCase().replace(/[_\-./()$]+/g, ' ').replace(/\s+/g, ' ').trim();
/** Field id → column index, or -1. Exact names first, then a contained name; a column is used once. */
export function guessColumns(kind: ImportKind, headers: string[]): Record<string, number> {
  const hs = headers.map(norm);
  const used = new Set<number>();
  const map: Record<string, number> = {};
  for (const f of FIELDS[kind]) map[f.id] = -1;
  for (const exact of [true, false]) for (const f of FIELDS[kind]) {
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
  const p = iso ? [+iso[1], +iso[2], +iso[3]] : us ? [+us[3] + (us[3].length === 2 ? 2000 : 0), +us[1], +us[2]] : null;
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
const toCondition = (raw: string): Condition => { const s = norm(raw); return /damag|defect|broken/.test(s) ? 'damaged' : /worn|open|used|shop|fair/.test(s) ? 'worn' : 'new'; };

export interface Rejected { row: number; reason: string }
export interface ImportResult<T> { rows: T[]; rejected: Rejected[]; warnings: string[] }

const reader = (map: Record<string, number>, row: string[]) => (id: string) => (map[id] >= 0 ? (row[map[id]] ?? '').trim() : '');
export const missingRequired = (kind: ImportKind, map: Record<string, number>) => FIELDS[kind].filter((f) => f.required && !(map[f.id] >= 0)).map((f) => f.label);

export function importSales(sheet: Sheet, map: Record<string, number>, stamp: string): ImportResult<PastSale> {
  const rows: PastSale[] = [], rejected: Rejected[] = [], warnings: string[] = [];
  const seen = new Set<string>();
  let badDates = 0, profit = 0, noExit = 0;
  sheet.rows.forEach((r, k) => {
    const row = k + 2;
    const get = reader(map, r);
    const no = (reason: string) => { rejected.push({ row, reason }); };
    const category = get('category');
    if (!category) return no('No category');
    const nums: Record<string, number | null> = {};
    for (const [id, label] of [['cost', 'Cost'], ['sale', 'Sale price'], ['fees', 'Fees'], ['freight', 'Freight'], ['handling', 'Handling']]) {
      const v = money(get(id));
      if (v !== null && (Number.isNaN(v) || v < 0)) return no(`${label} is not a valid amount: “${get(id)}”`);
      nums[id] = v;
    }
    if (!nums.cost) return no('Cost is missing or zero, so recovery cannot be worked out');
    if (nums.sale === null) return no('Sale price is missing. Enter 0 if the goods brought in nothing');
    const lot = get('lot') || `Row ${row}`;
    const dup = r.map((c) => c.trim().toLowerCase()).join('|');
    if (seen.has(dup)) return no('Exact copy of an earlier row');
    seen.add(dup);
    const date = isoDate(get('date'));
    if (get('date') && !date) badDates++;
    if (nums.sale > nums.cost) profit++;
    const exit = toExit(get('exit'));
    if (exit === 'other') noExit++;
    const u = Number(get('units').replace(/,/g, ''));
    rows.push({
      id: `${stamp}-${row}`, lot, date, category, buyer: get('buyer') || 'Not given', exit, units: get('units') && Number.isFinite(u) && u >= 0 ? Math.round(u) : null,
      costCents: nums.cost, grossCents: nums.sale, feeCents: nums.fees ?? 0, freightCents: nums.freight ?? 0, handlingCents: nums.handling ?? 0,
    });
  });
  const absent = [['fees', 'fees'], ['freight', 'freight']].filter(([id]) => !(map[id] >= 0)).map(([, l]) => l);
  if (absent.length) warnings.push(`No ${absent.join(' or ')} column, so recovery will look higher than it really was.`);
  if (noExit) warnings.push(`${noExit} ${noExit === 1 ? 'row has' : 'rows have'} no exit I recognise. They count in the starting rate but cannot improve estimates.`);
  if (badDates) warnings.push(`${badDates} ${badDates === 1 ? 'date' : 'dates'} could not be read and will be left blank.`);
  if (profit) warnings.push(`${profit} ${profit === 1 ? 'row sold' : 'rows sold'} for more than cost. Check that cost is the total for the lot, not per unit.`);
  return { rows, rejected, warnings };
}

export function importGoods(sheet: Sheet, map: Record<string, number>, stamp: string): ImportResult<Item> {
  const rows: Item[] = [], rejected: Rejected[] = [], warnings: string[] = [];
  sheet.rows.forEach((r, k) => {
    const row = k + 2;
    const get = reader(map, r);
    const no = (reason: string) => { rejected.push({ row, reason }); };
    if (!get('name') || !get('category')) return no(get('name') ? 'No category' : 'No description');
    const units = Number(get('units').replace(/,/g, ''));
    if (!get('units') || !Number.isInteger(units) || units <= 0) return no(`Units must be a whole number above zero: “${get('units')}”`);
    const cost = money(get('cost'));
    if (!cost || cost < 0) return no(`Cost per unit is missing or not valid: “${get('cost')}”`);
    const barred = [...new Set(get('barred').split(/[;,|/]/).map(toExit).filter((e): e is ExitId => e !== 'other'))];
    rows.push({ id: `${stamp}-${row}`, sku: get('sku') || `Row ${row}`, name: get('name'), brand: get('brand') || 'Not given', category: get('category'), condition: toCondition(get('condition')), units, unitCostCents: cost, location: get('location') || 'Not given', barred });
  });
  if (!(map.condition >= 0)) warnings.push('No condition column, so everything is treated as new.');
  if (!(map.barred >= 0)) warnings.push('No column for brand restrictions, so every exit will be offered.');
  return { rows, rejected, warnings };
}

/** One CSV cell. Text that a spreadsheet would run as a formula is neutralised. */
const cell = (v: string | number) => {
  const s = typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = (rows: (string | number)[][]) => rows.map((r) => r.map(cell).join(',')).join('\n') + '\n';
