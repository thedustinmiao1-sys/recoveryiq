/** Pure filtering shared by the dashboard and the inventory explorer. */
import type { AgeBand, ChannelId, Condition, FlagCode, InventoryRecord, RecordResult } from '../engine/types';
import { ageBandFor, isWarehouseLocation } from '../engine/types';

export type ExceptionFilter = 'all' | 'any_flag' | 'no_flag' | FlagCode;

export interface Filters {
  search: string;
  category: string | 'all';
  condition: Condition | 'all';
  ageBand: AgeBand | 'all';
  currentChannel: ChannelId | 'none' | 'all';
  exception: ExceptionFilter;
  region: string | 'all';
  site: 'all' | 'store' | 'warehouse';
}

export const EMPTY_FILTERS: Filters = {
  search: '',
  category: 'all',
  condition: 'all',
  ageBand: 'all',
  currentChannel: 'all',
  exception: 'all',
  region: 'all',
  site: 'all',
};

export function matches(rec: InventoryRecord, res: RecordResult, f: Filters): boolean {
  if (f.category !== 'all' && rec.category !== f.category) return false;
  if (f.region !== 'all' && rec.region !== f.region) return false;
  if (f.site !== 'all' && (isWarehouseLocation(rec.locationId) ? 'warehouse' : 'store') !== f.site) return false;
  if (f.condition !== 'all' && rec.condition !== f.condition) return false;
  if (f.ageBand !== 'all' && ageBandFor(rec.ageDays) !== f.ageBand) return false;
  if (f.currentChannel !== 'all' && (rec.currentChannel ?? 'none') !== f.currentChannel) return false;
  if (f.exception === 'any_flag' && res.flags.length === 0) return false;
  if (f.exception === 'no_flag' && res.flags.length > 0) return false;
  if (f.exception !== 'all' && f.exception !== 'any_flag' && f.exception !== 'no_flag' && !res.flags.includes(f.exception)) return false;
  const q = f.search.trim().toLowerCase();
  if (q) {
    const hay = `${rec.recordId} ${rec.sku} ${rec.productName} ${rec.locationId} ${rec.vendor ?? ''} ${rec.className ?? ''} ${rec.region ?? ''} ${rec.originStore ?? ''}`.toLowerCase();
    if (!hay.includes(q)) return false;
  }
  return true;
}

/** Returns aligned, filtered copies of records and results. */
export function applyFilters(records: InventoryRecord[], results: RecordResult[], f: Filters) {
  const outRecords: InventoryRecord[] = [];
  const outResults: RecordResult[] = [];
  records.forEach((rec, i) => {
    if (matches(rec, results[i], f)) {
      outRecords.push(rec);
      outResults.push(results[i]);
    }
  });
  return { records: outRecords, results: outResults };
}

export const isFiltered = (f: Filters) =>
  (Object.keys(EMPTY_FILTERS) as (keyof Filters)[]).some((k) => f[k] !== EMPTY_FILTERS[k]);
