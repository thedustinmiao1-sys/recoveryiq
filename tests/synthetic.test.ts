import { describe, expect, it } from 'vitest';
import { defaultAssumptions } from '../src/data/defaultAssumptions';
import { generateSyntheticInventory } from '../src/data/synthetic';
import { parseInventoryCsv, recordsToCsv } from '../src/data/validate';
import { breakdown, byCategory, summarize } from '../src/engine/metrics';
import { runEngine } from '../src/engine/recovery';

describe('synthetic dataset', () => {
  const records = generateSyntheticInventory();
  const results = runEngine(records, defaultAssumptions());

  it('is deterministic and has 1,000 unique rows', () => {
    expect(records).toHaveLength(1000);
    expect(generateSyntheticInventory()).toEqual(records);
    expect(new Set(records.map((r) => r.recordId)).size).toBe(1000);
  });

  it('passes the same validation as an uploaded CSV', () => {
    const { records: parsed, errors } = parseInventoryCsv(recordsToCsv(records));
    expect(errors).toEqual([]);
    expect(parsed).toEqual(records);
  });

  it('never recommends a prohibited channel', () => {
    records.forEach((r, i) => {
      const rec = results[i].recommendedChannel;
      if (rec) expect(r.allowedChannels).toContain(rec);
    });
  });

  it('contains every exception type so the demo exercises them', () => {
    const s = summarize(records, results);
    expect(s.flagCounts.invalid_baseline).toBeGreaterThan(0);
    expect(s.flagCounts.no_eligible_channel).toBeGreaterThan(0);
    expect(s.flagCounts.material_uplift).toBeGreaterThan(0);
    expect(s.comparableCount + s.excludedCount).toBe(1000);
  });

  it('reconciles: category breakdowns and filtered subsets add up to the total', () => {
    const total = summarize(records, results);
    const parts = breakdown(records, results, byCategory);
    expect(parts.reduce((a, p) => a + p.incrementalCents, 0)).toBe(total.incrementalCents);
    expect(parts.reduce((a, p) => a + p.costCents, 0)).toBe(total.comparableCostCents);

    let sumIncremental = 0;
    let sumCost = 0;
    for (const cat of new Set(records.map((r) => r.category))) {
      const idx = records.map((r, i) => (r.category === cat ? i : -1)).filter((i) => i >= 0);
      const s = summarize(idx.map((i) => records[i]), idx.map((i) => results[i]));
      sumIncremental += s.incrementalCents;
      sumCost += s.totalInventoryCostCents;
    }
    expect(sumIncremental).toBe(total.incrementalCents);
    expect(sumCost).toBe(total.totalInventoryCostCents);
  });
});
