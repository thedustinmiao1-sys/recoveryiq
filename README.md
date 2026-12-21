# RecoveryIQ (working name)

Decision support for retailers deciding where excess, aged and obsolete
inventory should go: store clearance, transfer, off-price, liquidation,
return to vendor, donation, recycling or disposal. It models the expected net
recovery of every eligible channel, recommends the best one, and flags routing
decisions that look economically inferior.

**All data in this project is synthetic.** Recommendations are advisory and
modeled uplift is not realized savings.

## Status

| Phase | Scope | State |
|---|---|---|
| 1 | Decision engine, metrics, CSV validation, synthetic data, tests | Done |
| 2 | Screens: assumptions & import, inventory explorer, disposition detail, dashboard, CSV export | Done (first pass) |
| 3 | Demo polish from customer feedback | Not started |

## Run it

Requires Node.js 20 or newer.

```bash
npm install
npm test          # run the automated tests
npm run dev       # start the app at http://localhost:5173
npm run build     # production build into dist/ (static files, no server needed)
```

## How the math works

For each channel a lot is allowed to use:

```
expected net per unit = p × sale price + (1 − p) × fallback net value
                        − transport − handling − selling − other costs
```

- `p` is the probability the unit sells in that channel within its selling window.
- Costs are incurred whether or not the unit sells.
- The fallback value is what happens to unsold units, already net of its own costs.
- The highest net value wins. Ties keep the current channel, then follow the
  standard channel order. Negative values are kept, not clamped to zero.
- **Baseline** = value of the current channel. **Optimized** = value of the best
  channel. **Incremental opportunity** = optimized − baseline, counted only
  for rows with a valid baseline.
- **Recovery rate** = net recovery ÷ acquisition cost of the same comparable
  rows. N/A when that cost is zero. Not capped at 100%.
- Money is stored as integer cents. Lot totals are rounded once; portfolio
  totals add up the rounded lot totals.

## Code layout

```
src/engine/types.ts             domain types and channel/condition codes
src/engine/channels.ts          labels, tie-break order, hard condition rules
src/engine/recovery.ts          the decision engine (pure functions)
src/engine/metrics.ts           portfolio totals, rates and breakdowns
src/data/validate.ts            CSV import and row-level validation
src/data/synthetic.ts           seeded generator for the 1,000-row demo dataset
src/data/defaultAssumptions.ts  synthetic channel economics
src/data/assumptionRules.ts     validation for edited assumptions
src/data/export.ts              recommendations CSV export
src/state/                      filters and browser-saved app state
src/ui/                         screens and components
public/inventory_template.csv   small template for uploads
tests/                          automated tests
```

## Inventory CSV contract

One row per SKU / location / lot. Required columns: `record_id, sku,
product_name, category, location_id, quantity, unit_cost,
original_retail_price, age_days, condition, current_channel, allowed_channels`.
Optional: `current_destination, notes`.

- `quantity` is a positive whole number; `age_days` a non-negative whole number.
- Money is non-negative with at most two decimals (`$` and `,` are accepted).
- `condition` is one of `new, open_box, damaged, unsellable`.
- `allowed_channels` is pipe-separated, e.g. `store_clearance|liquidation`.
- `current_channel` may be blank. The row is then imported but flagged as an
  invalid baseline and excluded from uplift.
- Duplicate IDs, bad numbers and unknown codes are rejected with line-specific
  errors. Missing values are never treated as zero.

## Channel assumptions

Keyed by category × condition × age band × channel. Age bands are 0–90,
91–180, 181–365 and 366+ days. `*` in category or age band means "any".
The most specific row wins, in this order: category and band, then category
for any age, then all categories for that band, then the all-category default.
Category beats age band so that category rules (such as e-waste rules for
electronics) are never overridden by a generic aged-stock row. Each row holds eligibility, probability of
sale, sale price, fallback value and four per-unit costs.

Sale price and fallback value can be expressed three ways:
`fixed` (dollars per unit, as in the brief), `pct_retail` (share of the item's
original retail price) or `pct_cost` (share of unit cost, useful for vendor
credits). This is a deliberate extension of the brief: a single dollar price
per category cannot describe a $30 and a $300 item in the same category.

## Assumptions log

1. Hard condition rule: unsellable goods can only go to return to vendor, recycling or disposal.
2. Blank `current_channel` is an exception, not a rejected row.
3. `allowed_channels` must list at least one valid channel.
4. Material uplift threshold defaults to $100 per lot.
5. Default channel economics are invented placeholders tuned to produce a
   plausible synthetic picture (about 13.7% baseline vs 18.9% optimized recovery,
   about $48k modeled uplift on about $1.0M at cost). Aged stock gets lower
   clearance and transfer odds and prices.
   They are not market data.
6. The synthetic "current routing" is a simple static rule (age and condition
   based) standing in for how goods are routed today.

## Known limitations

- **No time dimension.** Probability of sale has no explicit window, and holding
  or carrying costs are not modeled. This favors slower channels like store
  clearance.
- **Age bands are coarse.** Four fixed bands; no seasonality or style-specific decay.
- **Transfers use average demand**, not a specific destination store's demand.
- Donation tax benefits are excluded by design.
- A category override with "any age" beats the generic aged-stock rows at every age. Band category overrides explicitly if they should decay with age (the footwear defaults do).
- The price basis selector applies to sale price and fallback together.
- Browser storage holds roughly 5 MB; very large uploads work but are not saved across reloads (the app warns).

## Next steps

- Phase 2 screens and phase 3 export (see the status table).
