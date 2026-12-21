/**
 * Synthetic default channel economics. These are illustrative placeholders,
 * NOT market data. Prices are mostly expressed as a share of original retail
 * so one row works for a $30 item and a $300 item in the same category.
 */
import type { AgeBand, ChannelAssumption, ChannelId, Condition, ValueBasis } from '../engine/types';

type Row = [
  channel: ChannelId,
  eligible: boolean,
  p: number,
  price: number,
  priceBasis: ValueBasis,
  fallback: number,
  fallbackBasis: ValueBasis,
  transportCents: number,
  handlingCents: number,
  sellingCents: number,
  otherCents: number,
];

// Defaults by condition (category '*').
const DEFAULTS: Record<Condition, Row[]> = {
  new: [
    ['store_clearance', true, 0.55, 0.35, 'pct_retail', 0.06, 'pct_retail', 0, 150, 100, 300],
    ['transfer', true, 0.45, 0.4, 'pct_retail', 0.06, 'pct_retail', 900, 300, 100, 300],
    ['off_price', true, 1, 0.15, 'pct_retail', 0, 'fixed', 150, 100, 0, 0],
    ['liquidation', true, 1, 0.07, 'pct_retail', 0, 'fixed', 100, 50, 0, 0],
    ['vendor_return', true, 1, 0.35, 'pct_cost', 0, 'fixed', 300, 150, 0, 0],
    ['donation', true, 1, 0, 'fixed', 0, 'fixed', 100, 100, 0, 0],
    ['recycle', true, 1, 0, 'fixed', 0, 'fixed', 50, 25, 0, 0],
    ['disposal', true, 1, 0, 'fixed', 0, 'fixed', 50, 25, 0, 25],
  ],
  open_box: [
    ['store_clearance', true, 0.35, 0.22, 'pct_retail', 0.05, 'pct_retail', 0, 200, 100, 300],
    ['transfer', true, 0.35, 0.3, 'pct_retail', 0.05, 'pct_retail', 900, 300, 100, 300],
    ['off_price', false, 1, 0.12, 'pct_retail', 0, 'fixed', 150, 100, 0, 0],
    ['liquidation', true, 1, 0.06, 'pct_retail', 0, 'fixed', 100, 50, 0, 0],
    ['vendor_return', true, 1, 0.2, 'pct_cost', 0, 'fixed', 300, 150, 0, 0],
    ['donation', true, 1, 0, 'fixed', 0, 'fixed', 100, 100, 0, 0],
    ['recycle', true, 1, 0, 'fixed', 0, 'fixed', 50, 25, 0, 0],
    ['disposal', true, 1, 0, 'fixed', 0, 'fixed', 50, 25, 0, 25],
  ],
  damaged: [
    ['store_clearance', true, 0.3, 0.2, 'pct_retail', 0.02, 'pct_retail', 0, 200, 100, 200],
    ['transfer', false, 0, 0, 'fixed', 0, 'fixed', 600, 200, 100, 0],
    ['off_price', false, 0, 0, 'fixed', 0, 'fixed', 150, 100, 0, 0],
    ['liquidation', true, 1, 0.03, 'pct_retail', 0, 'fixed', 100, 50, 0, 0],
    ['vendor_return', true, 1, 0.15, 'pct_cost', 0, 'fixed', 300, 150, 0, 0],
    ['donation', false, 1, 0, 'fixed', 0, 'fixed', 100, 100, 0, 0],
    ['recycle', true, 1, 0, 'fixed', 0, 'fixed', 50, 25, 0, 0],
    ['disposal', true, 1, 0, 'fixed', 0, 'fixed', 50, 25, 0, 25],
  ],
  unsellable: [
    ['vendor_return', true, 1, 0.1, 'pct_cost', 0, 'fixed', 300, 150, 0, 0],
    ['recycle', true, 1, 0, 'fixed', 0, 'fixed', 50, 25, 0, 0],
    ['disposal', true, 1, 0, 'fixed', 0, 'fixed', 50, 25, 0, 25],
  ],
};

// Category-specific overrides: [category, condition, row].
const OVERRIDES: [string, Condition, Row][] = [
  // Electronics: e-waste rules; recycling costs more and landfill disposal is not allowed.
  ['electronics', 'new', ['recycle', true, 1, 0, 'fixed', 0, 'fixed', 100, 50, 0, 300]],
  ['electronics', 'open_box', ['recycle', true, 1, 0, 'fixed', 0, 'fixed', 100, 50, 0, 300]],
  ['electronics', 'damaged', ['recycle', true, 1, 0, 'fixed', 0, 'fixed', 100, 50, 0, 300]],
  ['electronics', 'unsellable', ['recycle', true, 1, 0, 'fixed', 0, 'fixed', 100, 50, 0, 300]],
  ['electronics', 'new', ['disposal', false, 1, 0, 'fixed', 0, 'fixed', 50, 25, 0, 25]],
  ['electronics', 'open_box', ['disposal', false, 1, 0, 'fixed', 0, 'fixed', 50, 25, 0, 25]],
  ['electronics', 'damaged', ['disposal', false, 1, 0, 'fixed', 0, 'fixed', 50, 25, 0, 25]],
  ['electronics', 'unsellable', ['disposal', false, 1, 0, 'fixed', 0, 'fixed', 50, 25, 0, 25]],
  // Beauty: hygiene rules; opened or damaged product cannot be resold in store or donated.
  ['beauty', 'open_box', ['store_clearance', false, 0, 0, 'fixed', 0, 'fixed', 0, 0, 0, 0]],
  ['beauty', 'open_box', ['transfer', false, 0, 0, 'fixed', 0, 'fixed', 0, 0, 0, 0]],
  ['beauty', 'open_box', ['donation', false, 1, 0, 'fixed', 0, 'fixed', 100, 100, 0, 0]],
  ['beauty', 'damaged', ['store_clearance', false, 0, 0, 'fixed', 0, 'fixed', 0, 0, 0, 0]],
];

// Category x age-band overrides: [category, condition, band, row].
// A category row with band '*' would beat the generic aged rows for every age,
// so category rules that should still decay with age are banded explicitly.
const CATEGORY_AGED: [string, Condition, AgeBand, Row][] = [
  // Footwear: strong off-price demand for new pairs, fading as styles age.
  ['footwear', 'new', '0_90', ['off_price', true, 1, 0.2, 'pct_retail', 0, 'fixed', 150, 100, 0, 0]],
  ['footwear', 'new', '91_180', ['off_price', true, 1, 0.18, 'pct_retail', 0, 'fixed', 150, 100, 0, 0]],
  ['footwear', 'new', '181_365', ['off_price', true, 1, 0.15, 'pct_retail', 0, 'fixed', 150, 100, 0, 0]],
  ['footwear', 'new', '366_plus', ['off_price', true, 1, 0.12, 'pct_retail', 0, 'fixed', 150, 100, 0, 0]],
];

// Aged-stock rows (all categories): the longer goods sit, the lower the odds
// and price of selling at full-price-adjacent channels. Band '*' rows above
// apply to 0–90 days and anything not overridden here.
const AGED: [Condition, AgeBand, Row][] = [
  ['new', '91_180', ['store_clearance', true, 0.5, 0.32, 'pct_retail', 0.06, 'pct_retail', 0, 150, 100, 300]],
  ['new', '91_180', ['transfer', true, 0.4, 0.36, 'pct_retail', 0.06, 'pct_retail', 900, 300, 100, 300]],
  ['new', '181_365', ['store_clearance', true, 0.35, 0.25, 'pct_retail', 0.06, 'pct_retail', 0, 150, 100, 300]],
  ['new', '181_365', ['transfer', true, 0.3, 0.28, 'pct_retail', 0.06, 'pct_retail', 900, 300, 100, 300]],
  ['new', '181_365', ['off_price', true, 1, 0.12, 'pct_retail', 0, 'fixed', 150, 100, 0, 0]],
  ['new', '366_plus', ['store_clearance', true, 0.2, 0.18, 'pct_retail', 0.06, 'pct_retail', 0, 150, 100, 300]],
  ['new', '366_plus', ['transfer', true, 0.15, 0.2, 'pct_retail', 0.06, 'pct_retail', 900, 300, 100, 300]],
  ['new', '366_plus', ['off_price', true, 1, 0.1, 'pct_retail', 0, 'fixed', 150, 100, 0, 0]],
  ['new', '366_plus', ['liquidation', true, 1, 0.06, 'pct_retail', 0, 'fixed', 100, 50, 0, 0]],
  ['open_box', '181_365', ['store_clearance', true, 0.25, 0.18, 'pct_retail', 0.05, 'pct_retail', 0, 200, 100, 300]],
  ['open_box', '181_365', ['transfer', true, 0.2, 0.22, 'pct_retail', 0.05, 'pct_retail', 900, 300, 100, 300]],
  ['open_box', '366_plus', ['store_clearance', true, 0.15, 0.15, 'pct_retail', 0.04, 'pct_retail', 0, 200, 100, 300]],
  ['open_box', '366_plus', ['transfer', false, 0, 0, 'fixed', 0, 'fixed', 900, 300, 100, 300]],
  ['open_box', '366_plus', ['liquidation', true, 1, 0.05, 'pct_retail', 0, 'fixed', 100, 50, 0, 0]],
];

const toAssumption = (category: string, condition: Condition, r: Row, ageBand: AgeBand | '*' = '*'): ChannelAssumption => ({
  category,
  condition,
  ageBand,
  channelId: r[0],
  eligible: r[1],
  probabilityOfSale: r[2],
  salePrice: r[3],
  salePriceBasis: r[4],
  fallbackNetValue: r[5],
  fallbackBasis: r[6],
  transportCents: r[7],
  handlingCents: r[8],
  sellingCents: r[9],
  otherCents: r[10],
});

export function defaultAssumptions(): ChannelAssumption[] {
  const out: ChannelAssumption[] = [];
  for (const [cond, rows] of Object.entries(DEFAULTS) as [Condition, Row[]][]) {
    for (const r of rows) out.push(toAssumption('*', cond, r));
  }
  for (const [cond, band, r] of AGED) out.push(toAssumption('*', cond, r, band));
  for (const [cat, cond, r] of OVERRIDES) out.push(toAssumption(cat, cond, r));
  for (const [cat, cond, band, r] of CATEGORY_AGED) out.push(toAssumption(cat, cond, r, band));
  return out;
}
