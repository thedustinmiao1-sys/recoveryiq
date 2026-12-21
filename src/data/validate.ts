/**
 * Inventory CSV parsing and validation. Rejects bad rows with row-specific,
 * actionable errors. Never coerces missing values to zero.
 */
import Papa from 'papaparse';
import { isChannelId } from '../engine/channels';
import type { ChannelId, Condition, InventoryRecord } from '../engine/types';
import { CONDITIONS } from '../engine/types';

export const REQUIRED_COLUMNS = [
  'record_id',
  'sku',
  'product_name',
  'category',
  'location_id',
  'quantity',
  'unit_cost',
  'original_retail_price',
  'age_days',
  'condition',
  'current_channel',
  'allowed_channels',
] as const;
export const OPTIONAL_COLUMNS = ['current_destination', 'notes', 'region', 'home_warehouse'] as const;

export interface ValidationError {
  /** 1-based line number in the file (header is line 1). 0 = file-level error. */
  line: number;
  recordId?: string;
  field?: string;
  message: string;
}

export interface ValidationResult {
  records: InventoryRecord[];
  errors: ValidationError[];
  totalRows: number;
}

const INT_RE = /^\d+$/;
const MONEY_RE = /^\d+(\.\d{1,2})?$/;

/** "12.5" -> 1250. Parses the string directly so no float rounding is involved. */
export function parseMoneyToCents(raw: string): number | null {
  const s = raw.trim().replace(/^\$/, '').replace(/,/g, '');
  if (!MONEY_RE.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}

export function parseInventoryCsv(text: string): ValidationResult {
  const parsed = Papa.parse<Record<string, string>>(text, {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (h) => h.trim().toLowerCase(),
  });
  const errors: ValidationError[] = [];
  const records: InventoryRecord[] = [];
  const headers = parsed.meta.fields ?? [];
  const missingCols = REQUIRED_COLUMNS.filter((c) => !headers.includes(c));
  if (missingCols.length > 0) {
    errors.push({ line: 1, message: `Missing required column(s): ${missingCols.join(', ')}.` });
    return { records, errors, totalRows: parsed.data.length };
  }
  for (const e of parsed.errors) {
    if (e.type === 'Delimiter') continue;
    errors.push({ line: (e.row ?? 0) + 2, message: `CSV format problem: ${e.message}.` });
  }

  const seen = new Map<string, number>();
  parsed.data.forEach((row, i) => {
    const line = i + 2;
    const { record, rowErrors } = validateRow(row, line);
    if (record) {
      const firstLine = seen.get(record.recordId);
      if (firstLine !== undefined) {
        rowErrors.push({ line, recordId: record.recordId, field: 'record_id', message: `Duplicate record_id "${record.recordId}" (first seen on line ${firstLine}).` });
      } else {
        seen.set(record.recordId, line);
      }
    }
    if (rowErrors.length > 0) errors.push(...rowErrors);
    else if (record) records.push(record);
  });
  return { records, errors, totalRows: parsed.data.length };
}

function validateRow(row: Record<string, string>, line: number) {
  const rowErrors: ValidationError[] = [];
  const get = (f: string) => (row[f] ?? '').trim();
  const recordId = get('record_id');
  const err = (field: string, message: string) =>
    rowErrors.push({ line, recordId: recordId || undefined, field, message });

  for (const f of ['record_id', 'sku', 'product_name', 'category', 'location_id']) {
    if (!get(f)) err(f, `${f} is required.`);
  }

  const qtyRaw = get('quantity');
  let quantity = NaN;
  if (!qtyRaw) err('quantity', 'quantity is required.');
  else if (!INT_RE.test(qtyRaw) || Number(qtyRaw) <= 0) err('quantity', `quantity must be a positive whole number (got "${qtyRaw}").`);
  else quantity = Number(qtyRaw);

  const money = (f: string): number => {
    const raw = get(f);
    if (!raw) { err(f, `${f} is required.`); return NaN; }
    const cents = parseMoneyToCents(raw);
    if (cents === null) { err(f, `${f} must be a non-negative amount with at most 2 decimals (got "${raw}").`); return NaN; }
    return cents;
  };
  const unitCostCents = money('unit_cost');
  const originalRetailCents = money('original_retail_price');

  const ageRaw = get('age_days');
  let ageDays = NaN;
  if (!ageRaw) err('age_days', 'age_days is required.');
  else if (!INT_RE.test(ageRaw)) err('age_days', `age_days must be a non-negative whole number (got "${ageRaw}").`);
  else ageDays = Number(ageRaw);

  const condRaw = get('condition').toLowerCase();
  if (!condRaw) err('condition', 'condition is required.');
  else if (!(CONDITIONS as readonly string[]).includes(condRaw)) err('condition', `Unknown condition "${condRaw}". Use one of: ${CONDITIONS.join(', ')}.`);

  // Blank current_channel is allowed: it is a review exception, not a reject.
  const currentRaw = get('current_channel').toLowerCase();
  let currentChannel: ChannelId | null = null;
  if (currentRaw) {
    if (isChannelId(currentRaw)) currentChannel = currentRaw;
    else err('current_channel', `Unknown channel code "${currentRaw}".`);
  }

  const allowedRaw = get('allowed_channels');
  const allowedChannels: ChannelId[] = [];
  if (!allowedRaw) err('allowed_channels', 'allowed_channels is required (pipe-separated, e.g. "liquidation|donation").');
  else {
    for (const part of allowedRaw.split('|').map((p) => p.trim().toLowerCase()).filter(Boolean)) {
      if (!isChannelId(part)) err('allowed_channels', `Unknown channel code "${part}" in allowed_channels.`);
      else if (!allowedChannels.includes(part)) allowedChannels.push(part);
    }
  }

  if (rowErrors.length > 0) return { record: recordId ? ({ recordId } as InventoryRecord) : null, rowErrors };
  const record: InventoryRecord = {
    recordId,
    sku: get('sku'),
    productName: get('product_name'),
    category: get('category'),
    locationId: get('location_id'),
    quantity,
    unitCostCents,
    originalRetailCents,
    ageDays,
    condition: condRaw as Condition,
    currentChannel,
    allowedChannels,
    currentDestination: get('current_destination') || undefined,
    notes: get('notes') || undefined,
    region: get('region') || undefined,
    homeWarehouse: get('home_warehouse') || undefined,
  };
  return { record, rowErrors };
}

const centsToMoney = (c: number) => (c / 100).toFixed(2);

/** Serialize records back to the CSV contract (used for the template and sample download). */
export function recordsToCsv(records: InventoryRecord[]): string {
  return Papa.unparse({
    fields: [...REQUIRED_COLUMNS, ...OPTIONAL_COLUMNS],
    data: records.map((r) => [
      r.recordId, r.sku, r.productName, r.category, r.locationId, r.quantity,
      centsToMoney(r.unitCostCents), centsToMoney(r.originalRetailCents), r.ageDays, r.condition,
      r.currentChannel ?? '', r.allowedChannels.join('|'), r.currentDestination ?? '', r.notes ?? '',
      r.region ?? '', r.homeWarehouse ?? '',
    ]),
  });
}
