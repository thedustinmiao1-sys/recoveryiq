/** Recommendation export: one row per lot, values exactly as the engine computed them. */
import Papa from 'papaparse';
import { CHANNEL_LABELS } from '../engine/channels';
import type { InventoryRecord, RecordResult } from '../engine/types';

const money = (c: number | null) => (c === null ? '' : (c / 100).toFixed(2));

export const EXPORT_COLUMNS = [
  'record_id', 'sku', 'product_name', 'category', 'location_id', 'quantity', 'unit_cost',
  'age_days', 'condition', 'current_channel', 'recommended_channel', 'recommended_channel_name',
  'baseline_net_recovery', 'optimized_net_recovery', 'incremental_opportunity',
  'baseline_status', 'comparable', 'flags', 'explanation',
] as const;

export function recommendationsToCsv(records: InventoryRecord[], results: RecordResult[]): string {
  return Papa.unparse({
    fields: [...EXPORT_COLUMNS],
    data: records.map((r, i) => {
      const res = results[i];
      return [
        r.recordId, r.sku, r.productName, r.category, r.locationId, r.quantity, money(r.unitCostCents),
        r.ageDays, r.condition, r.currentChannel ?? '', res.recommendedChannel ?? 'MANUAL_REVIEW',
        res.recommendedChannel ? CHANNEL_LABELS[res.recommendedChannel] : 'Manual review',
        money(res.baselineTotalCents), money(res.optimizedTotalCents), money(res.upliftCents),
        res.baselineStatus, res.comparable ? 'yes' : 'no', res.flags.join('|'), res.explanation,
      ];
    }),
  });
}
