import { describe, expect, it } from 'vitest';
import { evaluateRecord, indexAssumptions, runEngine } from '../src/engine/recovery';
import { summarize } from '../src/engine/metrics';
import type { ChannelAssumption, ChannelId, InventoryRecord } from '../src/engine/types';
import { ageBandFor } from '../src/engine/types';
import { defaultAssumptions } from '../src/data/defaultAssumptions';

const rec = (over: Partial<InventoryRecord> = {}): InventoryRecord => ({
  recordId: 'R1',
  sku: 'FTW-1',
  productName: 'Premium Runner',
  category: 'footwear',
  locationId: 'STR-001',
  quantity: 10,
  unitCostCents: 20000,
  originalRetailCents: 30000,
  ageDays: 120,
  condition: 'new',
  currentChannel: 'liquidation',
  allowedChannels: ['store_clearance', 'liquidation'],
  ...over,
});

const fixed = (
  channelId: ChannelId,
  p: number,
  priceCents: number,
  fallbackCents: number,
  costCents: number,
  over: Partial<ChannelAssumption> = {},
): ChannelAssumption => ({
  category: '*',
  condition: 'new',
  ageBand: '*',
  channelId,
  eligible: true,
  probabilityOfSale: p,
  salePrice: priceCents,
  salePriceBasis: 'fixed',
  fallbackNetValue: fallbackCents,
  fallbackBasis: 'fixed',
  transportCents: costCents,
  handlingCents: 0,
  sellingCents: 0,
  otherCents: 0,
  ...over,
});

// The worked example from section 6 of the brief.
const WORKED = [
  fixed('liquidation', 1, 8000, 0, 1000),
  fixed('store_clearance', 0.8, 22000, 4000, 1500),
  fixed('vendor_return', 1, 18000, 0, 2000),
];

describe('worked example (brief section 6)', () => {
  it('recommends store clearance with the documented numbers', () => {
    const r = rec();
    const [res] = runEngine([r], WORKED);
    const byId = Object.fromEntries(res.evaluations.map((e) => [e.channelId, e]));
    expect(byId.liquidation.netPerUnitCents).toBe(7000);
    expect(byId.store_clearance.netPerUnitCents).toBeCloseTo(16900, 6);
    expect(byId.vendor_return.netPerUnitCents).toBe(16000);
    expect(byId.vendor_return.status).toBe('not_allowed');
    expect(res.recommendedChannel).toBe('store_clearance');
    expect(res.baselineTotalCents).toBe(70000);
    expect(res.optimizedTotalCents).toBe(169000);
    expect(res.upliftCents).toBe(99000);

    const s = summarize([r], [res]);
    expect(s.comparableCostCents).toBe(200000);
    expect(s.baselineRate).toBeCloseTo(0.35, 10);
    expect(s.optimizedRate).toBeCloseTo(0.845, 10);
  });

  it('falls back to liquidation when store clearance is prohibited', () => {
    const [res] = runEngine([rec({ allowedChannels: ['liquidation'] })], WORKED);
    expect(res.recommendedChannel).toBe('liquidation');
    expect(res.upliftCents).toBe(0);
  });
});

describe('eligibility', () => {
  it('never recommends a prohibited channel even when it is worth the most', () => {
    const [res] = runEngine([rec({ allowedChannels: ['liquidation'] })], [
      ...WORKED,
      fixed('off_price', 1, 999999, 0, 0),
    ]);
    expect(res.recommendedChannel).toBe('liquidation');
  });

  it('respects assumption-level ineligibility', () => {
    const [res] = runEngine([rec()], [
      fixed('liquidation', 1, 8000, 0, 1000),
      fixed('store_clearance', 0.8, 22000, 4000, 1500, { eligible: false }),
    ]);
    expect(res.recommendedChannel).toBe('liquidation');
    expect(res.evaluations.find((e) => e.channelId === 'store_clearance')!.status).toBe('assumption_ineligible');
  });

  it('applies the hard condition rule for unsellable goods', () => {
    const r = rec({ condition: 'unsellable', currentChannel: 'disposal', allowedChannels: ['store_clearance', 'disposal'] });
    const [res] = runEngine([r], [
      fixed('store_clearance', 1, 50000, 0, 0, { condition: 'unsellable' }),
      fixed('disposal', 1, 0, 0, 100, { condition: 'unsellable' }),
    ]);
    expect(res.recommendedChannel).toBe('disposal');
    expect(res.evaluations.find((e) => e.channelId === 'store_clearance')!.status).toBe('condition_rule');
  });

  it('flags manual review when no channel is eligible', () => {
    const [res] = runEngine([rec({ allowedChannels: ['vendor_return'], currentChannel: 'vendor_return' })], [
      fixed('vendor_return', 1, 18000, 0, 2000, { eligible: false }),
    ]);
    expect(res.recommendedChannel).toBeNull();
    expect(res.optimizedTotalCents).toBeNull();
    expect(res.flags).toContain('no_eligible_channel');
    expect(res.comparable).toBe(false);
    expect(res.explanation).toMatch(/manual review/i);
  });

  it('prefers a category-specific assumption over the default', () => {
    const [res] = runEngine([rec()], [
      ...WORKED,
      fixed('liquidation', 1, 50000, 0, 0, { category: 'footwear' }),
    ]);
    expect(res.recommendedChannel).toBe('liquidation');
  });
});

describe('negative values and rates', () => {
  it('keeps a negative best value without clamping', () => {
    const r = rec({ currentChannel: 'disposal', allowedChannels: ['disposal', 'recycle'] });
    const [res] = runEngine([r], [fixed('disposal', 1, 0, 0, 300), fixed('recycle', 1, 0, 0, 200)]);
    expect(res.recommendedChannel).toBe('recycle');
    expect(res.optimizedTotalCents).toBe(-2000);
    expect(res.baselineTotalCents).toBe(-3000);
    expect(res.upliftCents).toBe(1000);
    expect(res.explanation).toMatch(/least costly/);
    const s = summarize([r], [res]);
    expect(s.optimizedRate).toBeCloseTo(-0.01, 10);
  });

  it('returns null rate (N/A) when comparable cost is zero', () => {
    const r = rec({ unitCostCents: 0 });
    const [res] = runEngine([r], WORKED);
    const s = summarize([r], [res]);
    expect(s.comparableCostCents).toBe(0);
    expect(s.baselineRate).toBeNull();
    expect(s.optimizedRate).toBeNull();
  });

  it('does not cap recovery rates at 100%', () => {
    const r = rec({ unitCostCents: 1000 });
    const [res] = runEngine([r], WORKED);
    expect(summarize([r], [res]).optimizedRate!).toBeGreaterThan(1);
  });

  it('rounds once at lot level, not per unit', () => {
    // 0.333 * 100 cents = 33.3 cents/unit; 3 units = 99.9 -> 100 cents (per-unit rounding would give 99).
    const r = rec({ quantity: 3, currentChannel: 'liquidation', allowedChannels: ['liquidation'] });
    const [res] = runEngine([r], [fixed('liquidation', 0.333, 100, 0, 0)]);
    expect(res.optimizedTotalCents).toBe(100);
  });
});

describe('ties', () => {
  const tie = [fixed('liquidation', 1, 10000, 0, 0), fixed('off_price', 1, 10000, 0, 0)];
  it('keeps the current channel on a tie', () => {
    const [res] = runEngine([rec({ currentChannel: 'liquidation', allowedChannels: ['off_price', 'liquidation'] })], tie);
    expect(res.recommendedChannel).toBe('liquidation');
  });
  it('uses standard channel order when current is not tied', () => {
    const [res] = runEngine([rec({ currentChannel: null, allowedChannels: ['liquidation', 'off_price'] })], tie);
    expect(res.recommendedChannel).toBe('off_price'); // off_price precedes liquidation in channel order
  });
});

describe('baselines and exceptions', () => {
  it('treats a missing current channel as an invalid baseline excluded from uplift', () => {
    const good = rec({ recordId: 'A' });
    const bad = rec({ recordId: 'B', currentChannel: null });
    const results = runEngine([good, bad], WORKED);
    expect(results[1].flags).toContain('invalid_baseline');
    expect(results[1].baselineStatus).toBe('missing_current_channel');
    expect(results[1].recommendedChannel).toBe('store_clearance');
    expect(results[1].upliftCents).toBeNull();
    const s = summarize([good, bad], results);
    expect(s.comparableCount).toBe(1);
    expect(s.excludedCount).toBe(1);
    expect(s.incrementalCents).toBe(99000);
    expect(s.totalInventoryCostCents).toBe(400000);
    expect(s.comparableCostCents).toBe(200000);
  });

  it('treats a current channel that is not allowed as an invalid baseline', () => {
    const [res] = runEngine([rec({ currentChannel: 'vendor_return' })], WORKED);
    expect(res.baselineStatus).toBe('current_not_allowed');
    expect(res.comparable).toBe(false);
  });

  it('flags missing assumptions and excludes those channels', () => {
    const r = rec({ allowedChannels: ['store_clearance', 'liquidation', 'donation'] });
    const [res] = runEngine([r], WORKED);
    expect(res.flags).toContain('missing_assumptions');
    expect(res.evaluations.find((e) => e.channelId === 'donation')!.status).toBe('missing_assumption');
    expect(res.recommendedChannel).toBe('store_clearance');
  });

  it('marks the baseline invalid when the current channel has no assumption', () => {
    const [res] = runEngine([rec({ currentChannel: 'liquidation' })], [fixed('store_clearance', 0.8, 22000, 4000, 1500)]);
    expect(res.baselineStatus).toBe('current_missing_assumption');
    expect(res.flags).toEqual(expect.arrayContaining(['invalid_baseline', 'missing_assumptions']));
  });

  it('flags material uplift using an editable threshold', () => {
    const idx = indexAssumptions(WORKED);
    expect(evaluateRecord(rec(), idx).flags).toContain('material_uplift');
    expect(evaluateRecord(rec(), idx, { materialUpliftThresholdCents: 100_000 }).flags).not.toContain('material_uplift');
  });
});

describe('value basis', () => {
  it('resolves percent-of-retail and percent-of-cost prices per record', () => {
    const r = rec({ quantity: 1, originalRetailCents: 10000, unitCostCents: 6000, currentChannel: 'liquidation', allowedChannels: ['liquidation', 'vendor_return'] });
    const [res] = runEngine([r], [
      fixed('liquidation', 1, 0.1, 0, 0, { salePriceBasis: 'pct_retail' }),
      fixed('vendor_return', 1, 0.5, 0, 0, { salePriceBasis: 'pct_cost' }),
    ]);
    const byId = Object.fromEntries(res.evaluations.map((e) => [e.channelId, e]));
    expect(byId.liquidation.netTotalCents).toBe(1000);
    expect(byId.vendor_return.netTotalCents).toBe(3000);
  });
});

describe('age bands', () => {
  const base = fixed('store_clearance', 0.8, 10000, 0, 0);
  const aged = fixed('store_clearance', 0.2, 10000, 0, 0, { ageBand: '366_plus' });
  const catAny = fixed('store_clearance', 0.5, 10000, 0, 0, { category: 'footwear' });
  const catAged = fixed('store_clearance', 0.1, 10000, 0, 0, { category: 'footwear', ageBand: '366_plus' });
  const r = (ageDays: number, category = 'footwear') =>
    rec({ ageDays, category, quantity: 1, currentChannel: 'store_clearance', allowedChannels: ['store_clearance'] });
  const value = (assumptions: ChannelAssumption[], record: InventoryRecord) => runEngine([record], assumptions)[0].optimizedTotalCents;

  it('maps age to bands at the boundaries', () => {
    expect([0, 90, 91, 180, 181, 365, 366].map(ageBandFor)).toEqual(['0_90', '0_90', '91_180', '91_180', '181_365', '181_365', '366_plus']);
  });

  it('uses the band row when one exists and the any-age row otherwise', () => {
    expect(value([base, aged], r(400, 'toys'))).toBe(2000);
    expect(value([base, aged], r(30, 'toys'))).toBe(8000);
  });

  it('follows precedence: category+band, category, band, default', () => {
    const all = [base, aged, catAny, catAged];
    expect(value(all, r(400))).toBe(1000); // footwear + 366+
    expect(value(all, r(30))).toBe(5000); // footwear, any age
    expect(value(all, r(400, 'toys'))).toBe(2000); // all categories + 366+
    expect(value(all, r(30, 'toys'))).toBe(8000); // default
  });

  it('records which assumption row was used', () => {
    const [res] = runEngine([r(400)], [base, aged, catAny]);
    expect(res.evaluations.find((e) => e.channelId === 'store_clearance')!.assumptionSource).toBe('footwear / new / any age');
  });

  it('lowers default clearance value as stock ages', () => {
    const idx = indexAssumptions(defaultAssumptions());
    const v = (age: number) =>
      evaluateRecord(rec({ ageDays: age, category: 'toys', originalRetailCents: 10000, unitCostCents: 5000, quantity: 1 }), idx)
        .evaluations.find((e) => e.channelId === 'store_clearance')!.netPerUnitCents!;
    expect(v(30)).toBeGreaterThan(v(120));
    expect(v(120)).toBeGreaterThan(v(250));
    expect(v(250)).toBeGreaterThan(v(500));
  });
});
