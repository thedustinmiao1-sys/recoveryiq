import { describe, expect, it } from 'vitest';
import { defaultAssumptions } from '../src/data/defaultAssumptions';
import { generateSyntheticInventory, STORE_BY_ID } from '../src/data/synthetic';
import { normalizeVendor, parseInventoryCsv } from '../src/data/validate';
import { summarize } from '../src/engine/metrics';
import { evaluateRecord, indexAssumptions, runEngine } from '../src/engine/recovery';
import type { ChannelAssumption, ChannelId, EngineSettings, InventoryRecord } from '../src/engine/types';
import { DEFAULT_SETTINGS } from '../src/engine/types';
import {
  approvalState, asOfDate, channelToAct, dcRows, palletsReady, pullList, shortReason, storeList, storeMove, TREND_WEEKS, weekIndex, weeklyTrend,
} from '../src/state/daily';

const S0: EngineSettings = { ...DEFAULT_SETTINGS, storeToWarehouseCents: 0, warehouseToStoreCents: 0, dcReceivingCents: 0, dcStorageCents: 0, storeHandlingCents: 0 };

const rec = (over: Partial<InventoryRecord> = {}): InventoryRecord => ({
  recordId: 'R1', sku: 'S1', productName: 'Coat', category: 'womens_coats', locationId: 'STR-0001', quantity: 10,
  unitCostCents: 10000, originalRetailCents: 30000, ageDays: 60, condition: 'new', currentChannel: 'liquidation',
  allowedChannels: ['store_clearance', 'off_price', 'liquidation', 'vendor_return', 'donation'], ...over,
});

const row = (channelId: ChannelId, price: number, basis: ChannelAssumption['salePriceBasis'], over: Partial<ChannelAssumption> = {}): ChannelAssumption => ({
  category: '*', condition: 'new', ageBand: '*', channelId, eligible: true, probabilityOfSale: 1, salePrice: price, salePriceBasis: basis,
  fallbackNetValue: 0, fallbackBasis: 'fixed', transportCents: 0, handlingCents: 0, sellingCents: 0, otherCents: 0, ...over,
});

describe('messy data', () => {
  it('normalizes inconsistent vendor spellings to one name', () => {
    expect(normalizeVendor('MARLOWE & FINCH, INC.')).toBe(normalizeVendor('Marlowe and Finch'));
    expect(normalizeVendor('  marlowe & finch llc ')).toBe('Marlowe & Finch');
  });

  it('reports vendor merges on import', () => {
    const head = 'record_id,sku,product_name,category,location_id,quantity,unit_cost,original_retail_price,age_days,condition,current_channel,allowed_channels,vendor';
    const csv = `${head}\nA,1,X,kids,STR-1,1,5,10,5,new,liquidation,liquidation,Acme Inc.\nB,2,Y,kids,STR-1,1,5,10,5,new,liquidation,liquidation,ACME`;
    const { records, vendorMerges } = parseInventoryCsv(csv);
    expect(records.map((r) => r.vendor)).toEqual(['Acme', 'Acme']);
    expect(vendorMerges[0].vendor).toBe('Acme');
    expect(vendorMerges[0].variants.length).toBe(2);
  });

  it('a lot with missing cost is flagged and left out of rates, but still gets a recommendation where cost is not needed', () => {
    const idx = indexAssumptions([row('liquidation', 900, 'fixed'), row('vendor_return', 0.5, 'pct_cost')]);
    const r = evaluateRecord(rec({ unitCostCents: null, allowedChannels: ['liquidation', 'vendor_return'] }), idx, S0);
    expect(r.flags).toContain('missing_cost');
    expect(r.comparable).toBe(false);
    expect(r.recommendedChannel).toBe('liquidation');
    expect(r.evaluations.find((e) => e.channelId === 'vendor_return')!.status).toBe('missing_data');
  });
});

describe('department-store rules', () => {
  it('prices store channels off the current ticket, falling back to original retail', () => {
    const idx = indexAssumptions([row('store_clearance', 0.5, 'pct_ticket')]);
    const allowed: ChannelId[] = ['store_clearance'];
    const marked = evaluateRecord(rec({ currentTicketCents: 12000, allowedChannels: allowed, currentChannel: 'store_clearance' }), idx, S0);
    const unmarked = evaluateRecord(rec({ allowedChannels: allowed, currentChannel: 'store_clearance' }), idx, S0);
    expect(marked.evaluations.find((e) => e.channelId === 'store_clearance')!.netPerUnitCents).toBe(6000);
    expect(unmarked.evaluations.find((e) => e.channelId === 'store_clearance')!.netPerUnitCents).toBe(15000);
  });

  it('a tier rule blocks a channel even when it pays the most', () => {
    const idx = indexAssumptions([row('liquidation', 20000, 'fixed'), row('off_price', 1000, 'fixed')]);
    const r = evaluateRecord(rec({ brandTier: 'luxury', allowedChannels: ['liquidation', 'off_price'], currentChannel: 'off_price' }), idx, S0);
    expect(r.recommendedChannel).toBe('off_price');
    expect(r.evaluations.find((e) => e.channelId === 'liquidation')!.status).toBe('policy');
  });

  it('flags route changes on lots above the approval threshold', () => {
    const idx = indexAssumptions([row('liquidation', 900, 'fixed'), row('off_price', 0.2, 'pct_retail')]);
    const big = evaluateRecord(rec({ quantity: 40, allowedChannels: ['liquidation', 'off_price'] }), idx, S0); // $12,000 retail
    const small = evaluateRecord(rec({ quantity: 2, allowedChannels: ['liquidation', 'off_price'] }), idx, S0);
    expect(big.flags).toContain('needs_approval');
    expect(small.flags).not.toContain('needs_approval');
  });

  it('default assumptions cover every department, condition and channel in the demo data', () => {
    const records = generateSyntheticInventory(3000, 7);
    const s = summarize(records, runEngine(records, defaultAssumptions()));
    expect(s.flagCounts.missing_assumptions).toBe(0);
    expect(s.optimizedRate! - s.baselineRate!).toBeGreaterThan(0.02);
    expect(s.optimizedRate! - s.baselineRate!).toBeLessThan(0.12);
  });
});

describe('demo network', () => {
  it('has 500 stores and lots carry department-store detail', () => {
    expect(STORE_BY_ID.size).toBe(500);
    const r = generateSyntheticInventory(500, 3);
    expect(r.every((x) => x.brandTier && x.className && x.vendor && x.identifiedDate)).toBe(true);
    expect(r.filter((x) => x.locationId.startsWith('DC-')).every((x) => x.originStore)).toBe(true);
  });
});

describe('approvals and daily views', () => {
  const records = generateSyntheticInventory(6000, 11);
  const results = runEngine(records, defaultAssumptions());

  it('holds pending approvals and keeps today’s route when rejected', () => {
    const i = results.findIndex((r) => r.flags.includes('needs_approval'));
    expect(i).toBeGreaterThanOrEqual(0);
    const [r, res] = [records[i], results[i]];
    expect(approvalState(res, {})).toBe('pending');
    expect(channelToAct(r, res, {})).toBeNull();
    expect(channelToAct(r, res, { [r.recordId]: 'approved' })).toBe(res.recommendedChannel);
    expect(channelToAct(r, res, { [r.recordId]: 'rejected' })).toBe(r.currentChannel);
  });

  it('maps channels to store actions', () => {
    expect(storeMove('store_clearance')).toBe('hold');
    expect(storeMove('transfer')).toBe('transfer');
    expect(storeMove('off_price')).toBe('send');
    expect(storeMove('donation')).toBe('local');
    expect(storeMove(null)).toBe('review');
  });

  it('store list covers exactly that store’s lots', () => {
    const store = records.find((r) => !r.locationId.startsWith('DC-'))!.locationId;
    const list = storeList(records, results, store, {});
    expect(list.length).toBe(records.filter((r) => r.locationId === store).length);
    expect(list.every((x) => x.rec.locationId === store)).toBe(true);
  });

  it('warehouse rows rank by value at risk; pull list is flat-pallet lots with a better route', () => {
    const rows = dcRows(records, results, 'DC-01', {});
    for (let k = 1; k < rows.length; k++) expect(rows[k - 1].valueAtRiskCents).toBeGreaterThanOrEqual(rows[k].valueAtRiskCents);
    const pull = pullList(rows);
    expect(pull.length).toBeGreaterThan(0);
    expect(pull.every((r) => r.rec.currentChannel === 'liquidation' && r.res.recommendedChannel !== 'liquidation')).toBe(true);
    const pallets = palletsReady(rows, 20);
    const offPriceUnits = rows.filter((r) => r.channel === 'off_price').reduce((a, r) => a + r.rec.quantity, 0);
    expect(pallets.filter((p) => p.channel === 'off_price').reduce((a, p) => a + p.units, 0)).toBe(offPriceUnits);
  });

  it('weekly trend reconciles with the overall summary', () => {
    const asOf = asOfDate(records)!;
    expect(weekIndex(asOf, asOf)).toBe(TREND_WEEKS - 1);
    expect(weekIndex('1999-01-01', asOf)).toBeNull();
    const weeks = weeklyTrend(records, results, asOf).get('all')!;
    const s = summarize(records, results);
    expect(weeks.reduce((a, w) => a + w.incrementalCents, 0)).toBe(s.incrementalCents);
  });

  it('reasons compare the winner with the runner-up and format negatives', () => {
    const res = results.find((r) => r.recommendedChannel)!;
    expect(shortReason(res)).toMatch(/nets (-)?\$\d/);
    expect(shortReason(res)).not.toMatch(/\$-/);
  });
});
