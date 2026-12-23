/** Made-up data for a fictional 140-store chain. Seeded, so every visitor starts from the same numbers. */
import { sellShare, rescueCall, type Rescue } from './rescue';
import { bestOf, buildEvidence, compare, DEFAULT_ASSUMPTIONS, estimate, itemCost, startingRate, startRateFor, sum, type Actual, type Condition, type ExitId, type Item, type Lot, type PastSale } from './model';

export const RETAILER = 'Tarrow & Finch';

function rng(seed: number) {
  let s = seed;
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const BUYERS: Record<ExitId, string[]> = {
  auction: ['Northpier Auctions', 'Lotwell Online'],
  offprice: ['Brightrack Off-Price', 'Calloway Closeouts'],
  outlet: ['Our outlet stores'],
  donation: ['Goodharbor Charity'],
};

/** category, exit, lots, typical sale value as % of cost */
const PAST: [string, ExitId, number, number][] = [
  ["Women's apparel", 'auction', 7, 17], ["Women's apparel", 'offprice', 4, 28],
  ['Shoes', 'auction', 6, 22], ['Shoes', 'offprice', 4, 34],
  ["Men's apparel", 'auction', 5, 19], ["Men's apparel", 'outlet', 3, 41],
  ['Home', 'auction', 5, 26], ['Home', 'offprice', 3, 18],
  ['Handbags', 'offprice', 3, 36], ['Handbags', 'auction', 2, 23],
  ["Kids' apparel", 'auction', 3, 18],
  ['Holiday decor', 'auction', 2, 12], ['Holiday decor', 'donation', 1, 4],
  ['Mixed', 'auction', 6, 13],
];

export function samplePastSales(): PastSale[] {
  const r = rng(11);
  const out: PastSale[] = [];
  for (const [category, exit, lots, pct] of PAST) for (let k = 0; k < lots; k++) {
    const rule = DEFAULT_ASSUMPTIONS.exits[exit];
    const units = Math.round((900 + r() * 2600) / 10) * 10;
    const costCents = Math.round(units * (11 + r() * 13)) * 100;
    const grossCents = Math.round((costCents * (pct / 100) * (0.84 + r() * 0.32)) / 100) * 100;
    const names = BUYERS[exit];
    out.push({
      id: '', lot: '', category, exit, buyer: names[Math.floor(r() * names.length)], units, costCents, grossCents,
      date: new Date(Date.UTC(2026, 0, 6 + Math.floor(r() * 262))).toISOString().slice(0, 10),
      feeCents: Math.round((grossCents * rule.feePct) / 10000) * 100 + rule.feeFixedCents,
      freightCents: rule.freightFixedCents + units * (exit === 'auction' ? 18 : rule.freightUnitCents),
      handlingCents: rule.handlingUnitCents * units,
    });
  }
  out.sort((a, b) => a.date!.localeCompare(b.date!));
  out.forEach((s, i) => { s.lot = `PS-${101 + i}`; s.id = s.lot; });
  return out;
}

const PRODUCTS: Record<string, [string, number][]> = {
  "Women's apparel": [['Linen wrap dress', 24], ['Cropped cardigan', 17], ['Pleated midi skirt', 19], ['Satin blouse', 16], ['Wide-leg trouser', 21], ['Quilted vest', 26]],
  "Men's apparel": [['Oxford shirt', 15], ['Slim chino', 18], ['Merino crewneck', 27], ['Rugby polo', 14], ['Light rain shell', 33]],
  "Kids' apparel": [['Fleece pullover', 9], ['Denim overalls', 12], ['Graphic tee 3-pack', 8], ['Puffer jacket', 19]],
  Shoes: [['Leather ankle boot', 42], ['Canvas slip-on', 14], ['Block-heel sandal', 23], ['Running shoe', 31], ['Suede loafer', 36]],
  Handbags: [['Canvas tote', 18], ['Crossbody bag', 29], ['Leather satchel', 58]],
  Home: [['Duvet set, queen', 32], ['Stoneware dinner set', 28], ['Table lamp', 22], ['Bath towel 4-pack', 13]],
  'Holiday decor': [['Ornament set', 7], ['Pre-lit garland', 14], ['Holiday throw pillow', 9]],
};
const BRANDS = ['Alder Row', 'Fenwick Lane', 'Studio Marrow', 'Coastline Co.', 'Hatch & Hem'];

type Spec = [category: string, n: number, opts?: { condition?: Condition; barred?: ExitId[]; brand?: string }];
export function sampleGoods(): { free: Item[]; groups: Item[][]; rescued: Item[] } {
  const r = rng(29);
  let n = 0;
  const make = (specs: Spec[]) => specs.flatMap(([category, count, o]) => Array.from({ length: count }, (): Item => {
    const list = PRODUCTS[category];
    const [name, cost] = list[n % list.length];
    n++;
    return {
      id: `I-${n}`, sku: `TF-${20400 + n * 7}`, name, brand: o?.brand ?? BRANDS[Math.floor(r() * BRANDS.length)], category,
      condition: o?.condition ?? (r() < 0.12 ? 'worn' : 'new'), units: Math.round((90 + r() * 330) / 5) * 5,
      unitCostCents: Math.round(cost * (0.85 + r() * 0.3) * 100), location: r() < 0.65 ? 'Dayton DC' : 'Reno DC', barred: o?.barred ?? [],
    };
  }));
  const groups = [
    make([['Shoes', 6]]), make([["Women's apparel", 7]]), make([['Home', 6]]), make([["Men's apparel", 5]]), make([['Handbags', 4]]), // finished
    make([["Kids' apparel", 6]]), make([['Shoes', 5]]), // sent, waiting for a result
    make([['Shoes', 3, { condition: 'new' }], ['Home', 3], ['Holiday decor', 3], ['Handbags', 1, { barred: ['auction', 'offprice'], brand: 'Verrault' }]]), // open, badly mixed
    make([["Women's apparel", 6]]), // open
  ];
  const free = make([
    ["Women's apparel", 8], ['Shoes', 7], ["Men's apparel", 7], ['Home', 6], ["Kids' apparel", 5], ['Handbags', 4], ['Holiday decor', 4],
    ['Handbags', 2, { barred: ['auction', 'offprice'], brand: 'Verrault' }], ['Shoes', 2, { barred: ['auction'], brand: 'Corvane' }], ['Home', 2, { condition: 'damaged' }],
  ]);
  // Added last, so the numbers above stay the same.
  const waiting = make([["Men's apparel", 4, { condition: 'new' }]]);
  const later = make([['Shoes', 1, { condition: 'new' }], ["Women's apparel", 1, { condition: 'new' }], ['Handbags', 1, { condition: 'new' }], ["Men's apparel", 1, { condition: 'new' }]]);
  // Store price, recent sales and store stock. About one line in five still sells well somewhere.
  const q = rng(83);
  const inStores = (i: Item): Item => {
    const strong = q() < 0.22, sold8w = Math.round(strong ? 70 + q() * 150 : q() * 45);
    return { ...i, priceCents: Math.round((i.unitCostCents * (1.5 + q() * 0.9)) / 100) * 100 - 1, sold8w, storeStock: Math.round(strong ? sold8w * (0.1 + q() * 0.25) : sold8w * (0.6 + q() * 1.2)) };
  };
  const all = [...groups, waiting].map((g) => g.map(inStores));
  Object.assign(all[7][0], { sold8w: 190, storeStock: 20 }); // the badly mixed lot also holds something stores still sell
  return { free: free.map(inStores), groups: all, rescued: later };
}

export function sampleState() {
  const sales = samplePastSales();
  const { free, groups, rescued } = sampleGoods();
  const goods = [...groups.flat(), ...free];
  const items = new Map(goods.map((i) => [i.id, i]));
  const desk = { assumptions: DEFAULT_ASSUMPTIONS, evidence: buildEvidence(sales, [], items), outletSpaceLeft: DEFAULT_ASSUMPTIONS.outletSpace };
  const start = startingRate(sales, DEFAULT_ASSUMPTIONS.minHistory);
  const names = ['Fall shoes, first cut', "Women's summer tops and dresses", 'Home basics', "Men's core", 'Handbags', "Kids' outerwear and tees", 'Boots and sandals', 'Dock leftovers', "Women's knits and layers", "Men's shirts and shells"];
  const sentOn = ['2026-10-05', '2026-10-12', '2026-10-19', '2026-10-26', '2026-11-02', '2026-12-03', '2026-12-10'];
  const paidOn = ['2026-10-30', '2026-11-10', '2026-11-12', '2026-12-04', '2026-12-08'];
  /** Actual sale value ÷ estimate. Some lots disappoint on purpose. */
  const luck = [1.06, 0.93, 0.68, 0.97, 1.02];
  const lots: Lot[] = groups.map((g, k) => {
    const options = compare(g, desk);
    const best = bestOf(options)!;
    // The home lot went to the lower option, to show a choice that did not pay off.
    const pick = k === 2 ? estimate(g, 'offprice', desk) : best;
    const buyer = BUYERS[pick.exit][k % BUYERS[pick.exit].length];
    const gross = Math.round((pick.grossCents * (luck[k] ?? 1)) / 10000) * 10000;
    const actual: Actual | null = k < 5 ? {
      date: paidOn[k], buyer, grossCents: gross, feeCents: Math.round((pick.feeCents * (luck[k] ?? 1)) / 100) * 100,
      freightCents: Math.round((pick.freightCents * (k === 1 ? 1.3 : 1.04)) / 100) * 100, handlingCents: pick.handlingCents, note: k === 2 ? 'Buyer cut the price after inspection' : '',
    } : null;
    return {
      id: `LOT-${201 + k}`, name: names[k], itemIds: g.map((i) => i.id), createdOn: sentOn[k] ?? '2026-12-18',
      offers: k === 8 ? [{ id: 'o1', buyer: 'Calloway Closeouts', exit: 'offprice', priceCents: Math.round((sum(g, itemCost) * 0.262) / 10000) * 10000, feePct: 0, freight: 'buyer' }] : [],
      proposal: k === 9 ? {
        exit: best.exit, buyer: null, estKeepCents: best.keepCents, estGrossCents: best.grossCents, startRate: startRateFor(g, start)!, on: '2026-12-21', reason: '', bestKey: best.key, followedBest: true, by: 'planner',
      } : null,
      decision: k < 7 ? {
        by: 'planner', approvedBy: 'manager',
        exit: pick.exit, buyer, estKeepCents: pick.keepCents, estGrossCents: pick.grossCents, startRate: startRateFor(g, start)!, on: sentOn[k],
        reason: pick === best ? '' : 'Buyer relationship', bestKey: best.key, followedBest: pick === best,
      } : null,
      actual,
    };
  });
  // Two finished rescues, one that paid and one that did not, one on its way and one waiting for approval.
  const share = sellShare([], DEFAULT_ASSUMPTIONS).share;
  const plan = [{ units: 90, price: 3999, on: '2026-10-08', sold: 61 }, { units: 120, price: 5900, on: '2026-10-15', sold: 31 }, { units: 60, price: 3499, on: '2026-12-08' }, { units: 520, price: 6900, on: '2026-12-22' }];
  const rescues: Rescue[] = plan.map((p, k) => {
    const item: Item = { ...rescued[k], id: `R-${k + 1}~RSC-${k + 1}`, units: p.units, priceCents: p.price, sold8w: Math.round(p.units * 1.6), storeStock: 8 };
    const { units, keepCents, altCents, altExit, chance, breakEven } = rescueCall(item, 'offprice', desk, share);
    const left = p.sold === undefined ? 0 : units - p.sold;
    return { id: `RSC-${k + 1}`, item, units, keepCents, altCents, altExit, chance, breakEven, on: p.on, by: 'planner', approvedBy: k === 3 ? null : 'manager',
      actual: p.sold === undefined ? null : { date: k ? '2026-12-01' : '2026-11-24', soldUnits: p.sold, salesCents: Math.round(p.sold * p.price * 0.68), costCents: units * 640 + left * 250, leftoverCents: left * Math.round(rescued[k].unitCostCents * 0.24) } };
  });
  const log = [
    { at: '2026-12-08T15:20:00Z', by: 'manager', text: `Approved sending ${rescues[2].units} of ${rescues[2].item.name} back to stores` },
    { at: '2026-12-10T14:05:00Z', by: 'manager', text: 'Approved Boots and sandals (LOT-207)' },
    { at: '2026-12-21T18:40:00Z', by: 'planner', text: `Sent ${names[9]} (LOT-210) for approval` },
    { at: '2026-12-22T16:10:00Z', by: 'planner', text: `Asked to send ${rescues[3].units} of ${rescues[3].item.name} back to stores` },
  ];
  return { sales, goods, lots, rescues, log };
}
