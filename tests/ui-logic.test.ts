import Papa from 'papaparse';
import { describe, expect, it } from 'vitest';
import { defaultAssumptions } from '../src/data/defaultAssumptions';
import { checkAssumptionValue, removeAssumption, upsertAssumption } from '../src/data/assumptionRules';
import { recommendationsToCsv } from '../src/data/export';
import { generateSyntheticInventory } from '../src/data/synthetic';
import { summarize } from '../src/engine/metrics';
import { runEngine } from '../src/engine/recovery';
import { applyFilters, EMPTY_FILTERS } from '../src/state/filters';

const records = generateSyntheticInventory();
const assumptions = defaultAssumptions();
const results = runEngine(records, assumptions);

describe('filters', () => {
  it('reconcile: complementary exception filters add up to the total', () => {
    const total = summarize(records, results);
    const flagged = applyFilters(records, results, { ...EMPTY_FILTERS, exception: 'any_flag' });
    const clean = applyFilters(records, results, { ...EMPTY_FILTERS, exception: 'no_flag' });
    const a = summarize(flagged.records, flagged.results);
    const b = summarize(clean.records, clean.results);
    expect(a.recordCount + b.recordCount).toBe(total.recordCount);
    expect(a.incrementalCents + b.incrementalCents).toBe(total.incrementalCents);
    expect(a.totalInventoryCostCents + b.totalInventoryCostCents).toBe(total.totalInventoryCostCents);
  });

  it('combines filters and keeps records aligned with results', () => {
    const f = applyFilters(records, results, { ...EMPTY_FILTERS, category: 'footwear', condition: 'new', ageBand: '366_plus' });
    expect(f.records.length).toBeGreaterThan(0);
    f.records.forEach((r, i) => {
      expect(r.category).toBe('footwear');
      expect(r.ageDays).toBeGreaterThan(365);
      expect(f.results[i].recordId).toBe(r.recordId);
    });
  });

  it('filters by missing current channel and by search text', () => {
    const none = applyFilters(records, results, { ...EMPTY_FILTERS, currentChannel: 'none' });
    expect(none.records.every((r) => r.currentChannel === null)).toBe(true);
    const search = applyFilters(records, results, { ...EMPTY_FILTERS, search: 'r-00042' });
    expect(search.records.map((r) => r.recordId)).toEqual(['R-00042']);
  });
});

describe('export', () => {
  it('matches the engine output row for row', () => {
    const parsed = Papa.parse<Record<string, string>>(recommendationsToCsv(records, results), { header: true, skipEmptyLines: true });
    expect(parsed.data).toHaveLength(records.length);
    parsed.data.forEach((row, i) => {
      const res = results[i];
      expect(row.record_id).toBe(records[i].recordId);
      expect(row.recommended_channel).toBe(res.recommendedChannel ?? 'MANUAL_REVIEW');
      const cents = (s: string) => (s === '' ? null : Math.round(Number(s) * 100));
      expect(cents(row.optimized_net_recovery)).toBe(res.optimizedTotalCents);
      expect(cents(row.baseline_net_recovery)).toBe(res.baselineTotalCents);
      expect(cents(row.incremental_opportunity)).toBe(res.upliftCents);
    });
  });
});

describe('assumption editing', () => {
  const row = assumptions.find((a) => a.category === '*' && a.condition === 'new' && a.ageBand === '*' && a.channelId === 'liquidation')!;

  it('validates edited values', () => {
    expect(checkAssumptionValue(row, 'probabilityOfSale', 1.2)).toMatch(/between/);
    expect(checkAssumptionValue(row, 'transportCents', -1)).toMatch(/negative/);
    expect(checkAssumptionValue(row, 'fallbackNetValue', -500)).toBeNull();
    expect(checkAssumptionValue(row, 'salePrice', NaN)).toMatch(/number/);
  });

  it('changing an assumption changes results everywhere', () => {
    const edited = upsertAssumption(assumptions, { ...row, salePrice: 0.9 });
    expect(edited).toHaveLength(assumptions.length);
    const after = summarize(records, runEngine(records, edited));
    expect(after.optimizedNetCents).toBeGreaterThan(summarize(records, results).optimizedNetCents);
  });

  it('deleting a default row surfaces missing assumptions instead of zeros', () => {
    const fewer = removeAssumption(assumptions, row);
    const s = summarize(records, runEngine(records, fewer));
    expect(s.flagCounts.missing_assumptions).toBeGreaterThan(0);
  });
});
