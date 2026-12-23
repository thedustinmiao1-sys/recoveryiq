/**
 * Synthetic default channel economics for a department store. Illustrative
 * placeholders, NOT market data: every number is editable on the Controls
 * screen and should be replaced with figures from discovery interviews.
 *
 * Store channels price off the CURRENT ticket (after markdowns), because that
 * is what a shopper sees. Sorted, itemized lots (one department, a full
 * item list) draw off-price buyers who bid a share of original retail. Mixed
 * bulk lots sell for a flat amount per item whatever is inside, which is
 * exactly why high-value items lose money there.
 */
import { CATEGORIES } from './synthetic';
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

/**
 * Relative sell-through strength by department (1.0 = average). Scales store
 * odds and prices and the off-price bid. Women's departments are set higher on
 * the founder's field observation: a hypothesis to validate, not a fact.
 */
export const DEMAND_INDEX: Record<string, number> = {
  handbags: 1.1,
  womens_shoes: 1.05,
  jewelry_watches: 1.0,
  beauty: 1.05,
  womens_dresses: 1.15,
  womens_sportswear: 1.1,
  womens_coats: 1.0,
  mens_sportswear: 0.95,
  mens_tailored: 0.9,
  mens_shoes: 0.95,
  kids: 1.0,
  bed_bath: 0.95,
  kitchen: 1.0,
  tabletop: 0.85,
};

// Mixed bulk lot: about $180 for 20 mixed items, whatever is inside.
const FLAT_NEW = 900;
const FLAT_OPEN = 700;
const FLAT_DAMAGED = 300;

/** Defaults by condition (all departments, any age). */
const DEFAULTS: Record<Condition, Row[]> = {
  new: [
    ['store_clearance', true, 0.3, 0.6, 'pct_ticket', 0.06, 'pct_retail', 0, 100, 75, 150],
    ['transfer', true, 0.36, 0.65, 'pct_ticket', 0.06, 'pct_retail', 600, 250, 75, 150],
    ['off_price', true, 1, 0.15, 'pct_retail', 0, 'fixed', 60, 125, 0, 0],
    ['liquidation', true, 1, FLAT_NEW, 'fixed', 0, 'fixed', 40, 25, 0, 0],
    ['vendor_return', false, 1, 0, 'pct_cost', 0, 'fixed', 150, 100, 0, 0],
    ['donation', true, 1, 0, 'fixed', 0, 'fixed', 0, 60, 0, 0],
    ['recycle', true, 1, 10, 'fixed', 0, 'fixed', 30, 40, 0, 0],
    ['disposal', true, 1, 0, 'fixed', 0, 'fixed', 0, 50, 0, 35],
  ],
  open_box: [
    ['store_clearance', true, 0.25, 0.5, 'pct_ticket', 0.05, 'pct_retail', 0, 150, 75, 150],
    ['transfer', true, 0.3, 0.55, 'pct_ticket', 0.05, 'pct_retail', 600, 250, 75, 150],
    ['off_price', true, 1, 0.11, 'pct_retail', 0, 'fixed', 60, 150, 0, 0],
    ['liquidation', true, 1, FLAT_OPEN, 'fixed', 0, 'fixed', 40, 25, 0, 0],
    ['vendor_return', false, 1, 0, 'pct_cost', 0, 'fixed', 150, 100, 0, 0],
    ['donation', true, 1, 0, 'fixed', 0, 'fixed', 0, 60, 0, 0],
    ['recycle', true, 1, 10, 'fixed', 0, 'fixed', 30, 40, 0, 0],
    ['disposal', true, 1, 0, 'fixed', 0, 'fixed', 0, 50, 0, 35],
  ],
  damaged: [
    // Sold "as is" in store: low odds, deep discount off the ticket.
    ['store_clearance', true, 0.2, 0.35, 'pct_ticket', 0.02, 'pct_retail', 0, 150, 75, 150],
    ['transfer', false, 0, 0, 'fixed', 0, 'fixed', 600, 250, 75, 150],
    ['off_price', false, 0, 0, 'fixed', 0, 'fixed', 60, 150, 0, 0],
    ['liquidation', true, 1, FLAT_DAMAGED, 'fixed', 0, 'fixed', 40, 25, 0, 0],
    // Vendor defect credit: a share of what the retailer paid.
    ['vendor_return', true, 1, 0.55, 'pct_cost', 0, 'fixed', 150, 100, 0, 0],
    ['donation', true, 1, 0, 'fixed', 0, 'fixed', 0, 60, 0, 0],
    ['recycle', true, 1, 10, 'fixed', 0, 'fixed', 30, 40, 0, 0],
    ['disposal', true, 1, 0, 'fixed', 0, 'fixed', 0, 50, 0, 35],
  ],
  unsellable: [
    ['vendor_return', true, 1, 0.4, 'pct_cost', 0, 'fixed', 150, 100, 0, 0],
    ['recycle', true, 1, 10, 'fixed', 0, 'fixed', 30, 40, 0, 0],
    ['disposal', true, 1, 0, 'fixed', 0, 'fixed', 0, 50, 0, 35],
  ],
};

/** Store odds and prices fall as stock ages: [p multiplier, price multiplier, off-price bid multiplier]. */
export const AGE_DECAY: Record<AgeBand, [number, number, number]> = {
  '0_90': [1, 1, 1],
  '91_180': [0.85, 0.9, 0.9],
  '181_365': [0.65, 0.8, 0.75],
  '366_plus': [0.4, 0.7, 0.6],
};
const AGE_BANDS_ORDERED: AgeBand[] = ['0_90', '91_180', '181_365', '366_plus'];
const DEMAND_CHANNELS: ChannelId[] = ['store_clearance', 'transfer', 'off_price'];

/** Department rules that are not just economics. */
const DEPARTMENT_RULES: [string, Condition[], Row][] = [
  // Hygiene: opened beauty cannot be resold or donated.
  ...(['store_clearance', 'transfer', 'off_price', 'donation'] as ChannelId[]).map(
    (c): [string, Condition[], Row] => ['beauty', ['open_box', 'damaged'], [c, false, 0, 0, 'fixed', 0, 'fixed', 0, 0, 0, 0]],
  ),
  // Small appliances are e-waste: no landfill, and recycling costs more.
  ['kitchen', ['new', 'open_box', 'damaged', 'unsellable'], ['disposal', false, 1, 0, 'fixed', 0, 'fixed', 0, 50, 0, 35]],
  ['kitchen', ['new', 'open_box', 'damaged', 'unsellable'], ['recycle', true, 1, 0, 'fixed', 0, 'fixed', 80, 60, 0, 250]],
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

const round4 = (x: number) => Math.round(x * 10_000) / 10_000;

export function defaultAssumptions(): ChannelAssumption[] {
  const out: ChannelAssumption[] = [];
  for (const [cond, rows] of Object.entries(DEFAULTS) as [Condition, Row[]][]) {
    for (const r of rows) out.push(toAssumption('*', cond, r));
  }
  // Department x age rows for the demand-sensitive channels on sellable stock.
  for (const category of CATEGORIES) {
    const k = DEMAND_INDEX[category] ?? 1;
    for (const cond of ['new', 'open_box'] as Condition[]) {
      for (const band of AGE_BANDS_ORDERED) {
        const [pm, prm, bidm] = AGE_DECAY[band];
        for (const base of DEFAULTS[cond].filter((r) => DEMAND_CHANNELS.includes(r[0]))) {
          const row: Row = [...base];
          if (base[0] === 'off_price') row[3] = round4(base[3] * bidm * k);
          else {
            row[2] = round4(Math.min(0.95, base[2] * pm * k));
            row[3] = round4(base[3] * prm * Math.min(k, 1.1));
          }
          out.push(toAssumption(category, cond, row, band));
        }
      }
    }
  }
  // Department rules replace whatever row they collide with.
  for (const [category, conds, row] of DEPARTMENT_RULES) {
    for (const cond of conds) {
      const banded = DEMAND_CHANNELS.includes(row[0]) && (cond === 'new' || cond === 'open_box');
      for (const band of banded ? AGE_BANDS_ORDERED : (['*'] as const)) {
        const i = out.findIndex((a) => a.category === category && a.condition === cond && a.ageBand === band && a.channelId === row[0]);
        const next = toAssumption(category, cond, row, band);
        if (i >= 0) out[i] = next;
        else out.push(next);
      }
    }
  }
  return out;
}
