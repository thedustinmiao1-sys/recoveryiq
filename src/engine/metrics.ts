/**
 * Portfolio-level metrics. Always computed from the (possibly filtered)
 * set of records passed in, so every view reconciles with its own rows.
 */
import type { ChannelId, FlagCode, InventoryRecord, RecordResult } from './types';

export interface Summary {
  recordCount: number;
  unitCount: number;
  /** Acquisition cost of every row in scope. */
  totalInventoryCostCents: number;
  /** Rows with a valid baseline and a recommendation: the only rows used for uplift. */
  comparableCount: number;
  comparableCostCents: number;
  excludedCount: number;
  excludedCostCents: number;
  baselineNetCents: number;
  optimizedNetCents: number;
  incrementalCents: number;
  /** null when comparable cost is zero (display N/A). Not capped at 100%. */
  baselineRate: number | null;
  optimizedRate: number | null;
  flagCounts: Record<FlagCode, number>;
  flaggedRecordCount: number;
  flaggedUnitCount: number;
  /** Comparable rows whose recommendation differs from current routing. */
  changedRecommendationCount: number;
}

export interface Breakdown {
  key: string;
  recordCount: number;
  costCents: number; // comparable cost
  baselineNetCents: number;
  optimizedNetCents: number;
  incrementalCents: number;
}

const emptyFlags = (): Record<FlagCode, number> => ({
  invalid_baseline: 0,
  no_eligible_channel: 0,
  missing_assumptions: 0,
  material_uplift: 0,
});

/** Results must be aligned with records (same order, same length). */
export function summarize(records: InventoryRecord[], results: RecordResult[]): Summary {
  if (records.length !== results.length) throw new Error('records and results must align');
  const s: Summary = {
    recordCount: records.length,
    unitCount: 0,
    totalInventoryCostCents: 0,
    comparableCount: 0,
    comparableCostCents: 0,
    excludedCount: 0,
    excludedCostCents: 0,
    baselineNetCents: 0,
    optimizedNetCents: 0,
    incrementalCents: 0,
    baselineRate: null,
    optimizedRate: null,
    flagCounts: emptyFlags(),
    flaggedRecordCount: 0,
    flaggedUnitCount: 0,
    changedRecommendationCount: 0,
  };
  records.forEach((rec, i) => {
    const res = results[i];
    const cost = rec.unitCostCents * rec.quantity;
    s.unitCount += rec.quantity;
    s.totalInventoryCostCents += cost;
    for (const f of res.flags) s.flagCounts[f]++;
    if (res.flags.length > 0) {
      s.flaggedRecordCount++;
      s.flaggedUnitCount += rec.quantity;
    }
    if (res.comparable) {
      s.comparableCount++;
      s.comparableCostCents += cost;
      s.baselineNetCents += res.baselineTotalCents!;
      s.optimizedNetCents += res.optimizedTotalCents!;
      if (res.recommendedChannel !== rec.currentChannel) s.changedRecommendationCount++;
    } else {
      s.excludedCount++;
      s.excludedCostCents += cost;
    }
  });
  s.incrementalCents = s.optimizedNetCents - s.baselineNetCents;
  if (s.comparableCostCents > 0) {
    s.baselineRate = s.baselineNetCents / s.comparableCostCents;
    s.optimizedRate = s.optimizedNetCents / s.comparableCostCents;
  }
  return s;
}

/** Group comparable rows by a key (e.g. category or recommended channel). */
export function breakdown(
  records: InventoryRecord[],
  results: RecordResult[],
  keyOf: (rec: InventoryRecord, res: RecordResult) => string,
): Breakdown[] {
  const groups = new Map<string, Breakdown>();
  records.forEach((rec, i) => {
    const res = results[i];
    if (!res.comparable) return;
    const k = keyOf(rec, res);
    const g = groups.get(k) ?? { key: k, recordCount: 0, costCents: 0, baselineNetCents: 0, optimizedNetCents: 0, incrementalCents: 0 };
    g.recordCount++;
    g.costCents += rec.unitCostCents * rec.quantity;
    g.baselineNetCents += res.baselineTotalCents!;
    g.optimizedNetCents += res.optimizedTotalCents!;
    g.incrementalCents = g.optimizedNetCents - g.baselineNetCents;
    groups.set(k, g);
  });
  return [...groups.values()].sort((a, b) => b.incrementalCents - a.incrementalCents);
}

export const byCategory = (rec: InventoryRecord) => rec.category;
export const byRecommendedChannel = (_: InventoryRecord, res: RecordResult) => res.recommendedChannel as ChannelId;
export const byCurrentChannel = (rec: InventoryRecord) => rec.currentChannel ?? 'none';
