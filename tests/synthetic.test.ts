import { describe, expect, it } from 'vitest';
import { defaultAssumptions } from '../src/data/defaultAssumptions';
import { generateSyntheticInventory } from '../src/data/synthetic';
import { parseInventoryCsv, recordsToCsv } from '../src/data/validate';
import { breakdown, byCategory, summarize } from '../src/engine/metrics';
import { runEngine } from '../src/engine/recovery';

describe('synthetic dataset', () => {
  const records = generateSyntheticInventory();
  const results = runEngine(records, defaultAssumptions());

  it('is deterministic: 24,000 unique lots over 8 weeks, about 100k units a month', () => {
    expect(records).toHaveLength(24000);
    const units = records.reduce((a, r) => a + r.quantity, 0);
    const perMonth = (units / 56) * 30;
    expect(perMonth).toBeGreaterThan(90_000);
    expect(perMonth).toBeLessThan(110_000);
    expect(generateSyntheticInventory()).toEqual(records);
    expect(new Set(records.map((r) => r.recordId)).size).toBe(24000);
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
    expect(s.flagCounts.material_uplift).toBeGreaterThan(0);
    expect(s.flagCounts.send_back).toBeGreaterThan(0);
    expect(s.flagCounts.high_value_in_flat_pallet).toBeGreaterThan(0);
    expect(s.flagCounts.missing_cost).toBeGreaterThan(0);
    expect(s.flagCounts.needs_approval).toBeGreaterThan(0);
    expect(s.comparableCount + s.excludedCount).toBe(24000);
  });

  it('uses every channel: each one wins for some lots', () => {
    const used = new Set(results.map((r) => r.recommendedChannel));
    for (const c of ['store_clearance', 'transfer', 'off_price', 'liquidation', 'vendor_return', 'donation', 'recycle', 'disposal']) {
      expect(used.has(c as never)).toBe(true);
    }
  });

  it('only returns defects to vendors', () => {
    records.forEach((r, i) => {
      if (results[i].recommendedChannel === 'vendor_return') expect(['damaged', 'unsellable']).toContain(r.condition);
    });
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
