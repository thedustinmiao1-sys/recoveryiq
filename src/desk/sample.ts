/** Made-up data for a fictional 140-store chain. Seeded, so every visitor starts from the same numbers. */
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
export function sampleGoods(): { free: Item[]; groups: Item[][] } {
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
  return { free, groups };
}

export function sampleState() {
  const sales = samplePastSales();
  const { free, groups } = sampleGoods();
  const goods = [...groups.flat(), ...free];
  const items = new Map(goods.map((i) => [i.id, i]));
  const desk = { assumptions: DEFAULT_ASSUMPTIONS, evidence: buildEvidence(sales, [], items), outletSpaceLeft: DEFAULT_ASSUMPTIONS.outletSpace };
  const start = startingRate(sales, DEFAULT_ASSUMPTIONS.minHistory);
  const names = ['Fall shoes, first cut', "Women's summer tops and dresses", 'Home basics', "Men's core", 'Handbags', "Kids' outerwear and tees", 'Boots and sandals', 'Dock leftovers', "Women's knits and layers"];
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
      decision: k < 7 ? {
        exit: pick.exit, buyer, estKeepCents: pick.keepCents, estGrossCents: pick.grossCents, startRate: startRateFor(g, start)!, on: sentOn[k],
        reason: pick === best ? '' : 'Buyer relationship', bestKey: best.key, followedBest: pick === best,
      } : null,
      actual,
    };
  });
  return { sales, goods, lots };
}
