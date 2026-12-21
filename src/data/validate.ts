/**
 * Inventory CSV parsing and validation. Rejects bad rows with row-specific,
 * actionable errors. Never coerces missing values to zero.
 */
import Papa from 'papaparse';
import { isChannelId } from '../engine/channels';
import type { BrandTier, ChannelId, Condition, InventoryRecord } from '../engine/types';
import { BRAND_TIERS, CONDITIONS } from '../engine/types';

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
export const OPTIONAL_COLUMNS = [
  'current_destination', 'notes', 'region', 'home_warehouse',
  'class', 'brand_tier', 'vendor', 'size', 'color', 'season', 'current_ticket_price', 'markdown_count',
  'freight_to_warehouse', 'freight_to_store', 'identified_date', 'origin_store',
] as const;

/**
 * Cleans a vendor name so spelling variants group together:
 * "NORTHLINE APPAREL, INC." and "Northline Apparel" both become "Northline Apparel".
 */
export function normalizeVendor(raw: string): string {
  const words = raw
    .replace(/&/g, ' and ')
    .replace(/[.,'"()]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase())
    .filter((w, i, all) => !(i === all.length - 1 && ['inc', 'llc', 'co', 'corp', 'corporation', 'ltd', 'company'].includes(w)));
  // Drop a second trailing suffix ("Co Inc").
  while (words.length > 1 && ['inc', 'llc', 'co', 'corp', 'ltd'].includes(words[words.length - 1])) words.pop();
  return words.map((w) => (w === 'and' ? '&' : w[0].toUpperCase() + w.slice(1))).join(' ');
}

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
  /** Accepted rows that need attention (e.g. missing cost). They are imported and flagged. */
  warnings: ValidationError[];
  /** Vendor names that were merged: cleaned name -> raw spellings seen. */
  vendorMerges: { vendor: string; variants: string[] }[];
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
    return { records, errors, warnings: [], vendorMerges: [], totalRows: parsed.data.length };
  }
  for (const e of parsed.errors) {
    if (e.type === 'Delimiter') continue;
    errors.push({ line: (e.row ?? 0) + 2, message: `CSV format problem: ${e.message}.` });
  }

  const seen = new Map<string, number>();
  const warnings: ValidationError[] = [];
  const variants = new Map<string, Set<string>>();
  parsed.data.forEach((row, i) => {
    const line = i + 2;
    const { record, rowErrors, rowWarnings } = validateRow(row, line);
    if (record) {
      const firstLine = seen.get(record.recordId);
      if (firstLine !== undefined) {
        rowErrors.push({ line, recordId: record.recordId, field: 'record_id', message: `Duplicate record_id "${record.recordId}" (first seen on line ${firstLine}).` });
      } else {
        seen.set(record.recordId, line);
      }
    }
    if (rowErrors.length > 0) errors.push(...rowErrors);
    else if (record) {
      records.push(record);
      warnings.push(...rowWarnings);
      if (record.vendor) {
        const set = variants.get(record.vendor) ?? new Set<string>();
        set.add(record.vendorRaw ?? record.vendor);
        variants.set(record.vendor, set);
      }
    }
  });
  const vendorMerges = [...variants.entries()]
    .filter(([, v]) => v.size > 1)
    .map(([vendor, v]) => ({ vendor, variants: [...v].sort() }))
    .sort((a, b) => a.vendor.localeCompare(b.vendor));
  return { records, errors, warnings, vendorMerges, totalRows: parsed.data.length };
}

function validateRow(row: Record<string, string>, line: number) {
  const rowErrors: ValidationError[] = [];
  const rowWarnings: ValidationError[] = [];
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
  // Missing cost is common in real feeds: accept the row, flag it, never treat it as $0.
  let unitCostCents: number | null = null;
  if (get('unit_cost')) unitCostCents = money('unit_cost');
  else rowWarnings.push({ line, recordId: recordId || undefined, field: 'unit_cost', message: 'Unit cost missing: imported and flagged, left out of recovery rates and uplift.' });
  const originalRetailCents = money('original_retail_price');

  const optMoney = (f: string): number | undefined => (get(f) ? money(f) : undefined);
  const optInt = (f: string): number | undefined => {
    const raw = get(f);
    if (!raw) return undefined;
    if (!INT_RE.test(raw)) { err(f, `${f} must be a non-negative whole number (got "${raw}").`); return undefined; }
    return Number(raw);
  };
  const currentTicketCents = optMoney('current_ticket_price');
  const markdownCount = optInt('markdown_count');
  const freightToWarehouseCents = optMoney('freight_to_warehouse');
  const freightToStoreCents = optMoney('freight_to_store');
  const tierRaw = get('brand_tier').toLowerCase().replace(/[\s-]+/g, '_');
  if (tierRaw && !(BRAND_TIERS as readonly string[]).includes(tierRaw)) err('brand_tier', `Unknown brand tier "${get('brand_tier')}". Use one of: ${BRAND_TIERS.join(', ')}.`);
  const dateRaw = get('identified_date');
  if (dateRaw && !/^\d{4}-\d{2}-\d{2}$/.test(dateRaw)) err('identified_date', `identified_date must look like 2026-12-21 (got "${dateRaw}").`);
  const vendorRaw = get('vendor');
  const vendor = vendorRaw ? normalizeVendor(vendorRaw) : undefined;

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

  if (rowErrors.length > 0) return { record: recordId ? ({ recordId } as InventoryRecord) : null, rowErrors, rowWarnings };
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
    className: get('class') || undefined,
    brandTier: (tierRaw || undefined) as BrandTier | undefined,
    vendor,
    vendorRaw: vendorRaw && vendorRaw !== vendor ? vendorRaw : undefined,
    size: get('size') || undefined,
    color: get('color') || undefined,
    season: get('season') || undefined,
    currentTicketCents,
    markdownCount,
    freightToWarehouseCents,
    freightToStoreCents,
    identifiedDate: dateRaw || undefined,
    originStore: get('origin_store') || undefined,
  };
  // Drop undefined keys so records round-trip exactly.
  for (const k of Object.keys(record) as (keyof InventoryRecord)[]) if (record[k] === undefined) delete record[k];
  return { record, rowErrors, rowWarnings };
}

const centsToMoney = (c: number | null | undefined) => (c === null || c === undefined ? '' : (c / 100).toFixed(2));

/** Serialize records back to the CSV contract (used for the template and sample download). */
export function recordsToCsv(records: InventoryRecord[]): string {
  return Papa.unparse({
    fields: [...REQUIRED_COLUMNS, ...OPTIONAL_COLUMNS],
    data: records.map((r) => [
      r.recordId, r.sku, r.productName, r.category, r.locationId, r.quantity,
      centsToMoney(r.unitCostCents), centsToMoney(r.originalRetailCents), r.ageDays, r.condition,
      r.currentChannel ?? '', r.allowedChannels.join('|'), r.currentDestination ?? '', r.notes ?? '',
      r.region ?? '', r.homeWarehouse ?? '',
      r.className ?? '', r.brandTier ?? '', r.vendorRaw ?? r.vendor ?? '', r.size ?? '', r.color ?? '', r.season ?? '',
      centsToMoney(r.currentTicketCents), r.markdownCount ?? '', centsToMoney(r.freightToWarehouseCents), centsToMoney(r.freightToStoreCents),
      r.identifiedDate ?? '', r.originStore ?? '',
    ]),
  });
}
