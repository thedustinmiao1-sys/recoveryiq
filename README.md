# RecoveryIQ (working name)

Decision support for retailers deciding where excess, aged and obsolete
inventory should go: store clearance, transfer, off-price, liquidation,
return to vendor, donation, recycling or disposal. It models the expected net
recovery of every eligible channel, recommends the best one, and flags routing
decisions that look economically inferior.

**All data in this project is synthetic.** Recommendations are advisory and
modeled uplift is not realized savings.

## Last check (MVP, `check.html`)

A narrower second product next to the v4 app: one last look at cartons booked for a mixed liquidation lot. Code is in `src/check/`; it reuses v4's data generator, age decay and demand index. v4 is unchanged at `index.html`.

- **Check cartons:** the item list decides which cartons are worth opening. Scan an item, confirm count and condition, and compare a mixed lot, a sorted lot, the best outlet and the best regular store on net dollars per unit.
- **Pulled items:** sell sorted lots, ship store items, record real sale prices.
- **Results:** recovery with and without the check, stress tests, break-even calculator, and which signs paid off.
- **Rules:** every assumption, plus your own signs.

The rule (`src/check/engine.ts`): start from the mixed lot, then try sorted lot, outlet, regular store. A later option wins only if it nets at least $8 more per unit. A store's chance to sell = its own room (8-week sales pace x 6 weeks - stock on hand, divided by units) x an assumed repeat-sale chance, capped at 90%. Stock already promised to a store uses up its room. Vendor rules override the money.

**All prices, costs, chances, vendor rules and the slip rate are invented placeholders.** The modeled gain falls by roughly three quarters if mixed-lot buyers already pay 12% of retail, so test that first.

Run it with `npm run dev`, then open http://localhost:5173/check.html.

## Status

| Phase | Scope | State |
|---|---|---|
| 1 | Decision engine, metrics, CSV validation, synthetic data, tests | Done |
| 2 | Dashboard, inventory explorer, disposition detail, assumptions & import, CSV export | Done |
| 3 | Network model: store-to-warehouse freight, send-back cost, high-value flags | Done |
| 4 | Role-based views, global search, department-store demo data with brand tiers, markdowns, vendors and messy fields | Done |
| 5 (v4) | Decision workflow: store penny-out scan with a second opinion, warehouse receiving and send-backs, lot builder, sales early warning, Director weekly and VP monthly views, controls with approvals, segregation of duties and an audit trail; full round-trip cost | Done (first pass) |

## Recovery desk (`desk.html`)

The current product, and the one place the earlier prototypes come together: a decision layer between "we are getting rid of this" and "it is gone". It sits on top of the retailer's current systems and works from spreadsheets. It opens at `/desk.html`. v4 (`index.html`) and last check (`check.html`) stay as separate demos.

The weekly round, on the **This week** screen:

1. **Bring in:** upload the goods headed for liquidation. See Data cleanup agent below for messy files.
2. **Rescue** (from last check and the warehouse demo): finds items worth more back in stores that still sell them. See below.
3. **Choose exits** (Goods to clear, Lots): suggested lots by category, or pick items by hand. Compare off-price, auction, outlet and donation, plus real buyer offers, on what is kept after fees, freight and handling. Suggests splitting a lot when that keeps more.
4. **Approve** (from v4): goods at or above a cost limit ($15,000 to start), and any choice that passes over the best exit, wait for a second person, who can approve, pick another exit with a reason, or send it back with a note. Nobody approves their own request. Every change, including undone ones, goes on the decision record.
5. **Record results:** what each lot or rescue really earned, against the starting rate or the estimated liquidation value. Later estimates learn from it.

Supporting screens: **Scorecard** (past sales and the starting rate) and **Assumptions** (every number is editable). A category's own past prices replace the starting sale price after 3 lots. The auction fee and off-price freight start from published figures; sale prices are still placeholders. `src/desk/sources.ts` lists the basis and source for each.

### Rescue

Per unit: `chance × store price after markdowns + (1 − chance) × (liquidation later − second trip) − cost to send back`, against what the same unit would keep in its best liquidation exit plus a knock-on discount, because buyers pay less once the best pieces are gone. `src/desk/rescue.ts` has the math.

- Needs three columns: store price today, units sold in the last 8 weeks, units still in stores. An item without them is listed as not checked, never guessed.
- Suggests only as many units as stores have room for (recent pace × 6 weeks − stock). The rest of the line carries on to a lot.
- Shows the share of units that must sell for it to pay. The assumed 50% is a guess until 3 rescues are finished, then the real share is used.
- Its result is compared with an estimate, because the liquidation sale never happened. Results keeps it apart from the lots for that reason.

Not brought over: v4's store, sales, director and VP screens, warehouse receiving and send-back lists; last check's carton-by-carton scanning and "signs"; the warehouse demo's flat-price pallet comparison.

- **Data cleanup agent:** on either upload, "Clean up with Claude" reads a messy export and proposes which column is which, whether costs are per unit or per lot, and which standard name each category, exit and condition belongs to. See below.

### Data cleanup agent

Claude proposes, fixed rules check and calculate, a person confirms.

- **Two requests per file** (`cleanup.ts`). First the columns, from the first 30 rows. Then the names the rules do not know, up to 150. Items with no category are sorted from their description.
- **Claude never supplies an amount.** Its reply can only pick columns that exist and names from a fixed list. `importer.ts` does all the arithmetic. Anything else in the reply is dropped or becomes a question.
- **Questions block the import** until a person answers: anything Claude was unsure of, any disagreement with an exact column name, and always a switch to per-unit cost or percent fees, because those change every figure.
- **Gaps are shown, not filled.** Rows with a missing cost or sale price are skipped with a box to type the value in. If the file has a total row, its sale total is compared with the imported rows.
- **Where it runs** (`claude.ts`). In the published demo, through the viewer's own Claude account after they allow it. A local copy has no Claude, so the button is replaced by a note. There is no scripted stand-in. A customer version needs a small server with its own AI account; only `claude.ts` would change.
- **Try it:** "Try a messy example" in the upload box loads a made-up file from `messy.ts`.

Automated tests use stand-in replies, so they cover what the app does with a good, bad or hostile reply. They do not measure how accurately Claude reads real files. That needs a set of real exports with known answers.

Limits: a category typed once above a group of rows is not filled down, two-row column headings are not joined, and choices are not remembered for the next file.

Recovery rate = (sale price − fees − freight − handling) ÷ cost of the goods. The retailer (Tarrow & Finch), its buyers and all prices are made up. Data stays in the browser unless someone chooses Clean up with Claude. Code is in `src/desk/`: `model.ts` has the math, `importer.ts` the uploads and `state.ts` the actions.

Known limits: no logins or shared data (the "working as" switch stands in for signing in, and the decision record can be edited in the browser), the approval limit can be avoided by splitting a lot, room is counted across all stores and not per store, .xlsx files must be pasted or saved as CSV, an item line cannot be divided between lots (Rescue can take part of one), and a before-and-after change is not proof of cause.

## Screens (v4)

"Signed in as" in the sidebar switches between five fictional people. There are no real logins: the switch simulates who may do what, so segregation of duties can be demonstrated. Every action is written to the audit trail and saved in this browser. The demo day is Dec 18, 2026, the newest date in the data.

**Store manager, daily: Penny-out decisions.** Scan an item (or "Scan next item": overdue first, then the most money at stake). You see the standard instruction next to a second opinion ("Transfer, don't liquidate") with the per-unit net of the top options after the full round trip. Units and condition can be corrected, which re-scores the item. Confirm, keep the standard instruction with a reason, or request approval on high-value moves. Items bound for the DC are packed and the carton closed into a shipment the DC sees right away. A second scan of a decided item is blocked.

**Warehouse supervisor, daily.**
- **Receiving:** scan cartons against inbound shipments. High-value, damaged, open-box and detail-sort departments are counted unit by unit by condition; the rest by carton. Shortages, overages and misroutes open discrepancies (accept count, claim with the store, reroute). Duplicate scans are blocked.
- **Send-back list:** replaces the manual spreadsheet. Suggests items worth more back in a store even after the round trip, tracks who flagged, who approved and shipped, and downloads as CSV.
- **Lot builder:** suggests sorted department lots and mixed bulk lots, shows the gain from sorting, sets a starting bid and downloads an item-level manifest for a B2B auction platform. An item cannot go into two lots.

**Liquidation sales, daily.**
- **Incoming lots:** an early warning of liquidation goods by DC and stage (still at stores, in transit, at the DC, built, listed) and by department, so buyers can be lined up before lots exist.
- **Lot sales:** list built lots and record the winning bid and buyer. The person who built a lot cannot record its sale.

**Director, Reverse Logistics (champion), weekly:** net recovery, avoidable logistics cost, recommended vs actual and routing compliance; trend by week, by channel, stores leaving the most on the table, DCs. Also Approvals, Partners, Controls and the Audit trail.

**VP, Supply Chain (buyer), monthly:** four-week KPIs, a modeled business case (annualized, clearly labeled as not realized), controls health, DCs.

**Controls:** costs, thresholds and the channel assumption table (Director only). Approval-threshold and channel-rule changes are proposals that a second person must approve; nobody can approve their own request.

**Everyone:** Inventory search, sort and export, with a full channel comparison per lot.

Pilot history in the leadership views is **simulated** (teams follow about 70% of recommendations; sale prices vary around the model) and is labeled so on screen.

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
- Costs also include store ↔ warehouse freight when a channel is executed somewhere other than where the lot sits: a store lot going to a warehouse channel (sorted or mixed lots, vendor return, textile recycling) pays the trip to the DC; a DC lot going back to a store pays the trip back. Donation and disposal happen locally.
- **Full round trip.** Sending goods to a DC costs outbound freight + DC receiving and processing + DC storage ($1.50 + $0.60 + $0.40 per unit by default). Bringing them back to a store costs return freight + store handling ($3.00 + $1.50). A lot's own freight, when known, replaces only the freight part.
- **Send-back cost** = units × the full round trip ($7.00 per unit by default) for DC lots whose best channel is a store: that money is already spent or about to be.
- **High value in a mixed lot** = retail at or above the threshold (default $250) and today's route is a mixed bulk lot.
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
src/ops/model.ts                people and roles, store tasks, cartons and shipments, partners (fictional)
src/ops/state.ts                workflow state: decisions, receipts, send-backs, approvals, lots, audit, permissions (pure, tested)
src/ops/selectors.ts            lot suggestions, sales pipeline, simulated pilot history
src/state/daily.ts              shared reason text and older daily-view logic (pure, tested)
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
4. Thresholds default to $250 retail (high value) and $100 per lot (material uplift). Round trip: $1.50 outbound freight, $0.60 DC receiving, $0.40 DC storage, $3.00 return freight, $1.50 store handling per unit. All editable placeholders.
5. Channel economics are invented placeholders for a department store. Mixed bulk lots pay a fixed amount per item ($9 new, $7 open box, $3 damaged), whatever is inside; sorted, itemized lots pay a share of retail. Vendors only take back defects, where an agreement exists.
6. Women's departments get a higher demand index (dresses 1.15, sportswear and handbags 1.10). This is the founder's field observation, a hypothesis to validate.
7. Store odds and prices fall with age: ×0.85/0.90 at 91–180 days, ×0.65/0.75 at 181–365, ×0.40/0.60 beyond.
8. Today's routing in the synthetic data is a simple static rule: aged store excess ships to mixed bulk lots, warehouses default to mixed bulk lots, and someone occasionally sends a pricey item back by hand.
9. Channel rules by brand tier (editable in Controls): premium may not go to mixed bulk lots; luxury may not go to mixed bulk lots or donation.
10. Route changes on lots worth $10,000+ at retail need a second person's approval (Director or VP).
13. Starting bid = 70% of expected sale value, rounded down to $25. Store tasks are due 10 days after penny-out. About 5% of cartons arrive short, 2% over and 1.5% misrouted (simulated).
14. Buyers (Northgate Off-Price, Brightway Stores, Summit Liquidation Co., Harbor Export Trading, Bulkline Resale), their prices, payment terms and dispute rates are fictional.
11. Opened or damaged beauty cannot be resold or donated (hygiene); small kitchen appliances cannot go to landfill (e-waste).
12. The default picture is about 18.8% recovery today vs 25.8% recommended on ~$11.9M of excess at cost over 8 weeks ($11.96 vs $16.44 per unit). This gap is a product of the assumptions above, not evidence.

## Known limitations

- **No time dimension.** Probability of sale has no explicit window, and holding costs beyond the flat storage charge are not modeled.
- **Age bands are coarse.** Four fixed bands; no seasonality or style-specific decay.
- **Transfers use average demand**, not a specific destination store's demand.
- Donation tax benefits are excluded by design.
- Pilot history, carton issues, bids and buyer behavior are simulated. Nothing on screen is a realized result.
- The role switcher simulates permissions; there are no logins, and workflow state lives in one browser.
- Store and warehouse capacity, labor limits and lot minimums are not modeled.
- No integration with store systems, warehouse systems or auction platforms; manifests and lists are CSV downloads.
- Browser storage holds roughly 5 MB; very large uploads work but are not saved across reloads (the app warns).

## Next steps

- Validate the round-trip cost parts and the starting-bid rule with practitioners (both are hypotheses).
- Real outcomes upload for the leadership views, replacing the simulated pilot.
