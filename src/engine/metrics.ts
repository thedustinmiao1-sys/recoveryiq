/**
 * Portfolio-level metrics. Always computed from the (possibly filtered)
 * set of records passed in, so every view reconciles with its own rows.
 */
import type { ChannelId, FlagCode, InventoryRecord, RecordResult } from './types';

export interface Summary {
  recordCount: number;
  unitCount: number;
  /** Acquisition cost of every row in scope with a known cost. */
  totalInventoryCostCents: number;
  /** Lots whose cost is missing (excluded from cost totals and rates). */
  missingCostCount: number;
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
  /** Units in comparable rows, and net recovery per unit on those rows (null when no units). */
  comparableUnitCount: number;
  baselinePerUnitCents: number | null;
  optimizedPerUnitCents: number | null;
  /** Round-trip freight on warehouse lots whose best home is a store. */
  sendBackCostCents: number;
  sendBackUnitCount: number;
  /** High-value units currently headed to a flat pallet. */
  highValueInFlatPalletUnits: number;
  flagCounts: Record<FlagCode, number>;
  flaggedRecordCount: number;
  flaggedUnitCount: number;
  /** Comparable rows whose recommendation differs from current routing. */
  changedRecommendationCount: number;
}

export interface Breakdown {
  key: string;
  recordCount: number;
  unitCount: number; // comparable units
  sendBackCostCents: number; // all rows in the group, comparable or not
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
  high_value_in_flat_pallet: 0,
  send_back: 0,
  missing_cost: 0,
  needs_approval: 0,
});

/** Results must be aligned with records (same order, same length). */
export function summarize(records: InventoryRecord[], results: RecordResult[]): Summary {
  if (records.length !== results.length) throw new Error('records and results must align');
  const s: Summary = {
    recordCount: records.length,
    unitCount: 0,
    totalInventoryCostCents: 0,
    missingCostCount: 0,
    comparableCount: 0,
    comparableCostCents: 0,
    excludedCount: 0,
    excludedCostCents: 0,
    baselineNetCents: 0,
    optimizedNetCents: 0,
    incrementalCents: 0,
    baselineRate: null,
    optimizedRate: null,
    comparableUnitCount: 0,
    baselinePerUnitCents: null,
    optimizedPerUnitCents: null,
    sendBackCostCents: 0,
    sendBackUnitCount: 0,
    highValueInFlatPalletUnits: 0,
    flagCounts: emptyFlags(),
    flaggedRecordCount: 0,
    flaggedUnitCount: 0,
    changedRecommendationCount: 0,
  };
  records.forEach((rec, i) => {
    const res = results[i];
    const cost = (rec.unitCostCents ?? 0) * rec.quantity; // missing cost: lot is never comparable, see flags
    s.unitCount += rec.quantity;
    if (rec.unitCostCents === null) s.missingCostCount++;
    s.totalInventoryCostCents += cost;
    for (const f of res.flags) s.flagCounts[f]++;
    if (res.flags.length > 0) {
      s.flaggedRecordCount++;
      s.flaggedUnitCount += rec.quantity;
    }
    s.sendBackCostCents += res.sendBackCostCents;
    if (res.flags.includes('send_back')) s.sendBackUnitCount += rec.quantity;
    if (res.flags.includes('high_value_in_flat_pallet')) s.highValueInFlatPalletUnits += rec.quantity;
    if (res.comparable) {
      s.comparableCount++;
      s.comparableUnitCount += rec.quantity;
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
  if (s.comparableUnitCount > 0) {
    s.baselinePerUnitCents = s.baselineNetCents / s.comparableUnitCount;
    s.optimizedPerUnitCents = s.optimizedNetCents / s.comparableUnitCount;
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
    const k = keyOf(rec, res);
    const g = groups.get(k) ?? { key: k, recordCount: 0, unitCount: 0, sendBackCostCents: 0, costCents: 0, baselineNetCents: 0, optimizedNetCents: 0, incrementalCents: 0 };
    groups.set(k, g);
    g.sendBackCostCents += res.sendBackCostCents;
    if (!res.comparable) return;
    g.recordCount++;
    g.unitCount += rec.quantity;
    g.costCents += rec.unitCostCents! * rec.quantity; // comparable rows always have a cost
    g.baselineNetCents += res.baselineTotalCents!;
    g.optimizedNetCents += res.optimizedTotalCents!;
    g.incrementalCents = g.optimizedNetCents - g.baselineNetCents;
  });
  return [...groups.values()].filter((g) => g.recordCount > 0 || g.sendBackCostCents > 0).sort((a, b) => b.incrementalCents - a.incrementalCents);
}

export const byCategory = (rec: InventoryRecord) => rec.category;
export const byRecommendedChannel = (_: InventoryRecord, res: RecordResult) => res.recommendedChannel as ChannelId;
export const byCurrentChannel = (rec: InventoryRecord) => rec.currentChannel ?? 'none';
export const byRegion = (rec: InventoryRecord) => rec.region ?? 'Unassigned';
export const byBrandTier = (rec: InventoryRecord) => rec.brandTier ?? 'unknown';
export const byWarehouse = (rec: InventoryRecord) => rec.homeWarehouse ?? 'Unassigned';
