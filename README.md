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
| 2 | Dashboard, inventory explorer, disposition detail, assumptions & import, CSV export | Done |
| 3 | Network model for a VP of stores and warehouses: store-to-warehouse freight, send-back cost, high-value flags, store decisions, warehouse catch (scan and route, flat vs manifested pallets), results tracking | Done (first pass) |

## Screens

- **Network overview:** recovery rate, net recovered per unit and avoidable send-back cost, today vs recommended, by category, channel and warehouse.
- **Store decisions:** store excess scored before it ships: stop the shipment, ship it now, or change the outbound channel.
- **Warehouse catch:** scan-and-route for inbound lots at a warehouse, plus a pallet plan comparing flat mystery pallets with manifested pallets.
- **Inventory:** searchable, sortable lot table with CSV export and a full channel comparison per lot.
- **Results:** recommended vs actual. Upload an outcomes CSV (`record_id, actual_channel, units_sold, net_recovery`); without one the screen shows clearly labeled simulated outcomes.
- **Assumptions & data:** inventory upload and validation, network settings and thresholds, and the channel assumption table.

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
- Costs also include store ↔ warehouse freight when a channel is executed somewhere other than where the lot sits: a store lot going to a warehouse channel (off-price, flat pallet, vendor return, textile recycling) pays store → warehouse freight; a warehouse lot going back to a store pays warehouse → store freight. Donation and disposal happen locally.
- **Send-back cost** = units × (store → warehouse + warehouse → store freight) for warehouse lots whose best channel is a store: they paid to come in and will pay again to go back.
- **High value in flat pallet** = retail at or above the threshold (default $250) and today's route is a flat pallet.
- **Net recovered per unit** = net recovery ÷ units, on comparable lots.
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
src/data/synthetic.ts           seeded generator: 500 stores, 9 warehouses, ~100k units in 14,000 lots
src/data/defaultAssumptions.ts  synthetic channel economics
src/data/assumptionRules.ts     validation for edited assumptions
src/data/export.ts              recommendations CSV export
src/data/outcomes.ts            results tracking: outcome upload, simulation, comparison
src/state/                      filters and browser-saved app state
src/ui/                         screens and components
public/inventory_template.csv   small template for uploads
tests/                          automated tests
```

## Inventory CSV contract

One row per SKU / location / lot. Required columns: `record_id, sku,
product_name, category, location_id, quantity, unit_cost,
original_retail_price, age_days, condition, current_channel, allowed_channels`.
Optional: `current_destination, notes, region, home_warehouse`. A `location_id` starting with `DC-` is a warehouse; anything else is a store.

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

1. Hard condition rule: unsellable goods can only go to return to vendor, textile recycling or disposal.
2. Blank `current_channel` is an exception, not a rejected row.
3. `allowed_channels` must list at least one valid channel.
4. Thresholds default to $250 retail (high value) and $100 per lot (material uplift); freight to $2.50 store → warehouse and $4.50 warehouse → store per unit. All editable.
5. Channel economics are invented placeholders for a premium apparel and footwear retailer. Flat pallets pay a fixed amount per item ($9 new, $7 open box, $3 damaged), whatever is inside; manifested off-price pays a share of retail. Vendors only take back defects, where an agreement exists.
6. Women's categories get a higher demand index (dresses 1.15, apparel 1.10). This is the founder's field observation, a hypothesis to validate.
7. Store odds and prices fall with age: ×0.85/0.90 at 91–180 days, ×0.65/0.75 at 181–365, ×0.40/0.60 beyond.
8. Today's routing in the synthetic data is a simple static rule: aged store excess ships to flat pallets, warehouses default to flat pallets, and someone occasionally sends a pricey item back by hand.
9. The default picture is about 16% recovery today vs 26% recommended on ~$11.8M of excess at cost. This gap is a product of the assumptions above, not evidence.

## Known limitations

- **No time dimension.** Probability of sale has no explicit window, and holding
  or carrying costs are not modeled. This favors slower channels like store
  clearance.
- **Age bands are coarse.** Four fixed bands; no seasonality or style-specific decay.
- **Transfers use average demand**, not a specific destination store's demand.
- Donation tax benefits are excluded by design.
- A category override with "any age" beats the generic aged-stock rows at every age. Band category overrides explicitly if they should decay with age (the footwear defaults do).
- The price basis selector applies to sale price and fallback together.
- Results tracking simulates outcomes until real ones are uploaded; the simulation is deliberately a little worse than the model.
- Manager vs user permissions are not built (no logins); anyone can edit thresholds.
- Store and warehouse capacity, labor limits and pallet minimums are not modeled.
- Browser storage holds roughly 5 MB; very large uploads work but are not saved across reloads (the app warns).

## Next steps

- Phase 2 screens and phase 3 export (see the status table).
