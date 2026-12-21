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
| 4 | Role-based app (VP weekly review, approvals and controls; warehouse manager and store manager daily views), global search, department-store demo data with brand tiers, markdowns, vendors and messy fields | Done (first pass) |

## Screens

The left nav changes with the role you are viewing as. Global search (top bar) finds a store, DC, SKU, lot or vendor from anywhere.

**VP, Stores & Distribution (weekly)**
- **Weekly review:** recovery rate, recovered per unit and avoidable send-back cost; 8-week trend by the week excess was identified; regions and DCs with weekly sparklines; talking points.
- **Approvals:** route changes on lots worth $10,000+ at retail (editable) wait here. Pending lots show as on hold in the daily views; a rejection keeps today's route.
- **Network detail / Store network:** the v2 analytical screens with filters.
- **Results:** recommended vs actual (simulated until an outcomes CSV is uploaded).
- **Controls:** thresholds and freight, channel rules by brand tier, the channel assumption table, and inventory upload with a validation report (errors, warnings, vendor name merges).

**Warehouse manager (daily)**
- **Today at the DC:** open lots ranked by value at risk, a pull list (planned for a flat pallet but worth more elsewhere), and pallets ready to sell, with downloadable pull lists and item-level manifests.
- **Receiving scan:** scan-and-route demo for inbound lots.

**Store manager (daily)**
- **Today in store:** every excess lot with one action (hold, transfer, send to DC, donate or dispose, wait) and a one-line reason. Downloadable.

**Everyone:** **Inventory** search, sort and export, with a full channel comparison per lot.

## Demo data

The demo retailer, **Halden & Co.**, is fictional. Its shape is loosely informed by public department-store figures (for example, Macy's FY2025 10-K reports roughly 42% of sales from women's accessories, shoes and beauty, 22% women's apparel, 21% men's and kids', and 15% home). No company data, names or branding are used.

- 500 stores in 8 regions, 9 DCs; 24,000 lots over 8 weeks (about 100k units a month); 42% at DCs.
- 14 departments with classes, sizes and colors; brand tiers from private label to luxury with tier-specific price and cost ranges.
- Markdown history and current ticket, season, vendor with RTV agreements, per-lot freight, origin store for DC lots.
- Deliberately messy: about 1.6% of lots have no unit cost, 25% of vendor names arrive inconsistently spelled, some lots have no current route or a route that breaks a channel rule.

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
src/data/synthetic.ts           seeded generator: fictional department store, 500 stores, 9 DCs, 24,000 lots
src/data/defaultAssumptions.ts  synthetic channel economics
src/data/assumptionRules.ts     validation for edited assumptions
src/data/export.ts              recommendations CSV export
src/data/outcomes.ts            results tracking: outcome upload, simulation, comparison
src/state/daily.ts              daily views, approvals and weekly trend logic (pure, tested)
src/state/                      filters and browser-saved app state
src/ui/                         screens and components
public/inventory_template.csv   small template for uploads
tests/                          automated tests
```

## Inventory CSV contract

One row per SKU / location / lot. Required columns: `record_id, sku,
product_name, category, location_id, quantity, unit_cost,
original_retail_price, age_days, condition, current_channel, allowed_channels`.
Optional: `current_destination, notes, region, home_warehouse, class, brand_tier, vendor, size, color, season, current_ticket_price, markdown_count, freight_to_warehouse, freight_to_store, identified_date, origin_store`. A `location_id` starting with `DC-` is a warehouse; anything else is a store.

- `quantity` is a positive whole number; `age_days` a non-negative whole number.
- Money is non-negative with at most two decimals (`$` and `,` are accepted).
- `condition` is one of `new, open_box, damaged, unsellable`.
- `allowed_channels` is pipe-separated, e.g. `store_clearance|liquidation`.
- `current_channel` may be blank. The row is then imported but flagged as an
  invalid baseline and excluded from uplift.
- A blank `unit_cost` is imported as unknown, never as zero: the lot gets a
  warning and a Missing cost flag, cost-based channels (vendor credit) cannot be
  valued, and the lot is left out of rates until the cost is filled in.
- Vendor names are cleaned (case, punctuation, Inc/LLC/Co, "and" vs "&") so
  one vendor is counted once; the report lists every merge.
- `brand_tier` is one of `private_label, national, premium, luxury`.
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

Sale price and fallback value can be expressed four ways: `pct_ticket` (share of
the current ticket after markdowns, used for store channels), `fixed` (dollars per unit, as in the brief), `pct_retail` (share of the item's
original retail price) or `pct_cost` (share of unit cost, useful for vendor
credits). This is a deliberate extension of the brief: a single dollar price
per category cannot describe a $30 and a $300 item in the same category.

## Assumptions log

1. Hard condition rule: unsellable goods can only go to return to vendor, textile recycling or disposal.
2. Blank `current_channel` is an exception, not a rejected row.
3. `allowed_channels` must list at least one valid channel.
4. Thresholds default to $250 retail (high value) and $100 per lot (material uplift); freight to $2.50 store → warehouse and $4.50 warehouse → store per unit. All editable.
5. Channel economics are invented placeholders for a department store. Flat pallets pay a fixed amount per item ($9 new, $7 open box, $3 damaged), whatever is inside; manifested off-price pays a share of retail. Vendors only take back defects, where an agreement exists.
6. Women's departments get a higher demand index (dresses 1.15, sportswear and handbags 1.10). This is the founder's field observation, a hypothesis to validate.
7. Store odds and prices fall with age: ×0.85/0.90 at 91–180 days, ×0.65/0.75 at 181–365, ×0.40/0.60 beyond.
8. Today's routing in the synthetic data is a simple static rule: aged store excess ships to flat pallets, warehouses default to flat pallets, and someone occasionally sends a pricey item back by hand.
9. Channel rules by brand tier (editable in Controls): premium may not go to flat pallets; luxury may not go to flat pallets or donation.
10. Route changes on lots worth $10,000+ at retail need VP approval.
11. Opened or damaged beauty cannot be resold or donated (hygiene); small kitchen appliances cannot go to landfill (e-waste).
12. The default picture is about 18.8% recovery today vs 25.8% recommended on ~$11.9M of excess at cost over 8 weeks ($11.96 vs $16.44 per unit). This gap is a product of the assumptions above, not evidence.

## Known limitations

- **No time dimension.** Probability of sale has no explicit window, and holding
  or carrying costs are not modeled. This favors slower channels like store
  clearance.
- **Age bands are coarse.** Four fixed bands; no seasonality or style-specific decay.
- **Transfers use average demand**, not a specific destination store's demand.
- Donation tax benefits are excluded by design.
- A category override with "any age" beats the generic aged-stock rows at every age. Band category overrides explicitly if they should decay with age (the department defaults do).
- The price basis selector applies to sale price and fallback together.
- Results tracking simulates outcomes until real ones are uploaded; the simulation is deliberately a little worse than the model.
- Roles are views, not permissions (no logins); anyone can edit controls or approve.
- Approvals and control changes are not audit-logged.
- Store and warehouse capacity, labor limits and pallet minimums are not modeled.
- Browser storage holds roughly 5 MB; very large uploads work but are not saved across reloads (the app warns).

## Next steps

- Phase 2 screens and phase 3 export (see the status table).
