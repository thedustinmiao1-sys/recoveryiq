/**
 * Deterministic synthetic data for a FICTIONAL department store, "Halden & Co.":
 * 500 stores in 8 regions, 9 warehouses, and 8 weeks of excess inventory
 * (about 100k units a month). Department weights loosely follow the sales mix
 * a large US department store reports publicly (women's accessories, shoes and
 * beauty ~42%, women's apparel ~22%, men's and kids' ~21%, home ~15%).
 * Every name, store, vendor and number is invented. Some rows are deliberately
 * messy (missing cost, inconsistent vendor spellings) to exercise validation.
 */
import type { BrandTier, ChannelId, Condition, InventoryRecord } from '../engine/types';
import { CHANNEL_IDS } from '../engine/types';
import { normalizeVendor } from './validate';

/** Small, fast seeded PRNG (mulberry32). */
export function createRng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    pick: <T,>(items: readonly T[]) => items[Math.floor(next() * items.length)],
    chance: (p: number) => next() < p,
  };
}
type Rng = ReturnType<typeof createRng>;

export const RETAILER_NAME = 'Halden & Co.';
/** "Today" in the demo. Fixed so the data never changes between runs. */
export const DEMO_TODAY = '2026-12-18';

type SizeKind = 'apparel' | 'shoes' | 'kids' | 'one';

interface DepartmentDef {
  label: string;
  family: string;
  weight: number; // share of excess lots
  classes: Record<string, string[]>; // class -> product names
  retail: [number, number]; // national-brand ticket range, dollars
  tiers: BrandTier[]; // tiers the department carries
  size: SizeKind;
  bulky?: boolean;
}

export const DEPARTMENTS: Record<string, DepartmentDef> = {
  handbags: { label: 'Handbags & accessories', family: "Women's accessories, shoes & beauty", weight: 0.12, retail: [49, 198], tiers: ['private_label', 'national', 'premium', 'luxury'], size: 'one',
    classes: { Totes: ['Leather tote', 'Canvas tote', 'Work tote'], Crossbody: ['Crossbody bag', 'Camera bag', 'Chain crossbody'], Wallets: ['Zip wallet', 'Card case'], Belts: ['Leather belt', 'Reversible belt'] } },
  womens_shoes: { label: "Women's shoes", family: "Women's accessories, shoes & beauty", weight: 0.12, retail: [59, 169], tiers: ['private_label', 'national', 'premium', 'luxury'], size: 'shoes',
    classes: { Boots: ['Ankle bootie', 'Knee-high boot', 'Lug-sole boot'], Sneakers: ['Leather sneaker', 'Running shoe'], Heels: ['Block-heel pump', 'Slingback heel'], Sandals: ['Slide sandal', 'Strappy sandal'] } },
  jewelry_watches: { label: 'Jewelry & watches', family: "Women's accessories, shoes & beauty", weight: 0.07, retail: [25, 295], tiers: ['private_label', 'national', 'premium', 'luxury'], size: 'one',
    classes: { 'Fashion jewelry': ['Hoop earrings', 'Layered necklace', 'Cuff bracelet'], 'Fine jewelry': ['Diamond stud earrings', 'Gold pendant'], Watches: ['Chronograph watch', 'Mesh-band watch'] } },
  beauty: { label: 'Beauty & fragrance', family: "Women's accessories, shoes & beauty", weight: 0.11, retail: [28, 140], tiers: ['national', 'premium', 'luxury'], size: 'one',
    classes: { Fragrance: ['Eau de parfum 100ml', 'Fragrance gift set'], Skincare: ['Vitamin C serum', 'Night cream'], Makeup: ['Eyeshadow palette', 'Foundation'] } },
  womens_dresses: { label: "Women's dresses", family: "Women's apparel", weight: 0.08, retail: [69, 199], tiers: ['private_label', 'national', 'premium', 'luxury'], size: 'apparel',
    classes: { 'Day dresses': ['Wrap midi dress', 'Shirt dress'], Cocktail: ['Sequin cocktail dress', 'Satin slip dress'], Maxi: ['Floral maxi dress', 'Tiered maxi dress'] } },
  womens_sportswear: { label: "Women's sportswear", family: "Women's apparel", weight: 0.09, retail: [29, 129], tiers: ['private_label', 'national', 'premium'], size: 'apparel',
    classes: { Tops: ['Silk blouse', 'Ribbed knit top'], Pants: ['Wide-leg trouser', 'Pull-on pant'], Sweaters: ['Cashmere crewneck', 'Cable cardigan'], Activewear: ['Performance legging', 'Zip jacket'] } },
  womens_coats: { label: "Women's coats", family: "Women's apparel", weight: 0.05, retail: [119, 399], tiers: ['private_label', 'national', 'premium', 'luxury'], size: 'apparel',
    classes: { 'Wool coats': ['Wool wrap coat', 'Double-breasted coat'], Puffers: ['Long puffer', 'Packable puffer'], Trench: ['Classic trench'] } },
  mens_sportswear: { label: "Men's sportswear", family: "Men's & kids'", weight: 0.08, retail: [29, 129], tiers: ['private_label', 'national', 'premium'], size: 'apparel',
    classes: { Polos: ['Pique polo', 'Performance polo'], 'Casual shirts': ['Oxford shirt', 'Flannel shirt'], Denim: ['Slim jean', 'Straight jean'], Sweaters: ['Merino quarter-zip', 'Crewneck sweater'] } },
  mens_tailored: { label: "Men's tailored", family: "Men's & kids'", weight: 0.05, retail: [49, 599], tiers: ['private_label', 'national', 'premium', 'luxury'], size: 'apparel',
    classes: { Suits: ['Two-piece suit', 'Tuxedo'], 'Sport coats': ['Wool sport coat'], 'Dress shirts': ['Non-iron dress shirt', 'Spread-collar shirt'] } },
  mens_shoes: { label: "Men's shoes", family: "Men's & kids'", weight: 0.04, retail: [69, 189], tiers: ['national', 'premium', 'luxury'], size: 'shoes',
    classes: { 'Dress shoes': ['Cap-toe oxford', 'Leather loafer'], Sneakers: ['Leather sneaker', 'Knit runner'], Boots: ['Chelsea boot', 'Chukka boot'] } },
  kids: { label: "Kids' apparel", family: "Men's & kids'", weight: 0.04, retail: [14, 69], tiers: ['private_label', 'national'], size: 'kids',
    classes: { Girls: ['Girls tutu dress', 'Girls puffer'], Boys: ['Boys hoodie', 'Boys jogger'], Baby: ['Baby footie set', 'Baby gift set'] } },
  bed_bath: { label: 'Bed & bath', family: 'Home', weight: 0.07, retail: [29, 299], tiers: ['private_label', 'national', 'premium'], size: 'one', bulky: true,
    classes: { Comforters: ['Down-alternative comforter', 'Quilt set'], Sheets: ['Sateen sheet set', 'Percale sheet set'], Towels: ['Bath towel set', 'Bath rug'] } },
  kitchen: { label: 'Kitchen & small appliances', family: 'Home', weight: 0.05, retail: [29, 249], tiers: ['private_label', 'national', 'premium'], size: 'one', bulky: true,
    classes: { Cookware: ['Nonstick cookware set', 'Dutch oven'], 'Small appliances': ['Stand mixer', 'Espresso machine', 'Air fryer'] } },
  tabletop: { label: 'Tabletop & decor', family: 'Home', weight: 0.03, retail: [24, 199], tiers: ['private_label', 'national', 'premium'], size: 'one',
    classes: { Dinnerware: ['16-piece dinnerware set'], Glassware: ['Wine glass set', 'Crystal vase'], Decor: ['Table lamp', 'Framed art'] } },
};
export const CATEGORIES = Object.keys(DEPARTMENTS);
export const categoryLabel = (id: string) => DEPARTMENTS[id]?.label ?? id;
export const FAMILIES = [...new Set(Object.values(DEPARTMENTS).map((d) => d.family))];

const TIER_PRICE: Record<BrandTier, number> = { private_label: 0.7, national: 1, premium: 2.2, luxury: 6 };
const TIER_WEIGHT: Record<BrandTier, number> = { private_label: 0.28, national: 0.48, premium: 0.17, luxury: 0.07 };
/** Cost as a share of original retail: own brands carry the fattest margins. */
const TIER_COST: Record<BrandTier, [number, number]> = { private_label: [0.28, 0.36], national: [0.46, 0.54], premium: [0.48, 0.55], luxury: [0.55, 0.62] };

interface VendorDef { name: string; tier: BrandTier; rtv: boolean }
/** Fictional vendors. Private label belongs to the retailer, so there is no vendor to return to. */
const VENDORS: VendorDef[] = [
  { name: 'Halden Essentials', tier: 'private_label', rtv: false },
  { name: 'Marlowe & Pine', tier: 'private_label', rtv: false },
  { name: 'Studio H', tier: 'private_label', rtv: false },
  { name: 'Northline Apparel', tier: 'national', rtv: true },
  { name: 'Bayfield Goods', tier: 'national', rtv: true },
  { name: 'Calder Brands', tier: 'national', rtv: false },
  { name: 'Ridgeway Brands', tier: 'national', rtv: true },
  { name: 'Sutter & Vale', tier: 'national', rtv: false },
  { name: 'Linden Group', tier: 'national', rtv: true },
  { name: 'Kestrel Brands', tier: 'national', rtv: false },
  { name: 'Vellora', tier: 'premium', rtv: true },
  { name: 'Ashgrove Studio', tier: 'premium', rtv: true },
  { name: 'Corran & Bell', tier: 'premium', rtv: false },
  { name: 'Maison Ferault', tier: 'luxury', rtv: true },
  { name: 'Atelier Solenne', tier: 'luxury', rtv: true },
  { name: 'Hollis Gray', tier: 'luxury', rtv: true },
];

/** How vendor names really arrive from different systems. */
function messyVendor(r: Rng, name: string): string {
  if (!r.chance(0.25)) return name;
  const v = r.int(0, 4);
  if (v === 0) return name.toUpperCase();
  if (v === 1) return `${name}, Inc.`;
  if (v === 2) return `${name} LLC`;
  if (v === 3) return `${name.replace('&', 'and')} Co.`;
  return name.toLowerCase();
}

export const REGIONS = ['Northeast', 'Mid-Atlantic', 'Southeast', 'Florida', 'Midwest', 'Texas', 'Mountain', 'Pacific'];
const REGION_WAREHOUSES: Record<string, string[]> = {
  Northeast: ['DC-01'], 'Mid-Atlantic': ['DC-02'], Southeast: ['DC-03'], Florida: ['DC-04'],
  Midwest: ['DC-05', 'DC-06'], Texas: ['DC-07'], Mountain: ['DC-08'], Pacific: ['DC-09'],
};
export const WAREHOUSES = Object.values(REGION_WAREHOUSES).flat();
const REGION_WEIGHTS = [0.15, 0.12, 0.13, 0.1, 0.17, 0.11, 0.08, 0.14];
const CITIES: Record<string, string[]> = {
  Northeast: ['Hartwell', 'Brookfield', 'Cold Harbor', 'Linwood'], 'Mid-Atlantic': ['Easton Park', 'Riverbend', 'Mill Creek'],
  Southeast: ['Oak Hollow', 'Pine Bluff', 'Ashby'], Florida: ['Palm Shores', 'Coral Point', 'Bayview'],
  Midwest: ['Lakeside', 'Fairmont', 'Prairie View', 'Elm Grove'], Texas: ['Cedar Ridge', 'Mesa Verde', 'Red Oak'],
  Mountain: ['Silver Peak', 'Aspen Flats'], Pacific: ['Harbor City', 'Westlake', 'Redwood Plaza', 'Seacliff'],
};

export interface Store { id: string; name: string; region: string; warehouse: string }

export function buildStores(count = 500): Store[] {
  const stores: Store[] = [];
  let n = 0;
  REGIONS.forEach((region, ri) => {
    const inRegion = ri === REGIONS.length - 1 ? count - n : Math.round(count * REGION_WEIGHTS[ri]);
    const whs = REGION_WAREHOUSES[region];
    for (let k = 0; k < inRegion; k++) {
      n++;
      const city = CITIES[region][k % CITIES[region].length];
      stores.push({ id: `STR-${String(n).padStart(4, '0')}`, name: `${city} #${Math.floor(k / CITIES[region].length) + 1}`, region, warehouse: whs[k % whs.length] });
    }
  });
  return stores;
}
export const STORES = buildStores();
export const STORE_BY_ID = new Map(STORES.map((s) => [s.id, s]));
const WAREHOUSE_REGION: Record<string, string> = Object.fromEntries(
  Object.entries(REGION_WAREHOUSES).flatMap(([region, whs]) => whs.map((w) => [w, region])),
);

function pickWeighted<T extends string>(r: Rng, weights: Record<T, number>): T {
  const keys = Object.keys(weights) as T[];
  const total = keys.reduce((a, k) => a + weights[k], 0);
  let x = r.next() * total;
  for (const k of keys) {
    x -= weights[k];
    if (x < 0) return k;
  }
  return keys[keys.length - 1];
}

function pickCondition(r: Rng, dept: string): Condition {
  const x = r.next();
  const extraBreakage = dept === 'tabletop' ? 0.12 : 0; // fragile goods break more
  if (x < 0.64) return 'new';
  if (x < 0.82 - extraBreakage) return 'open_box';
  if (x < 0.95) return 'damaged';
  return 'unsellable';
}

const SIZES: Record<SizeKind, string[]> = {
  apparel: ['XS', 'S', 'M', 'L', 'XL', 'XXL'],
  shoes: ['6', '6.5', '7', '7.5', '8', '8.5', '9', '10', '11'],
  kids: ['2T', '4T', '6', '8', '10', '12'],
  one: ['One size'],
};
const COLORS = ['Black', 'Navy', 'Ivory', 'Camel', 'Gray', 'Burgundy', 'Olive', 'Blush', 'Cobalt', 'Multi'];
const MARKDOWN_TICKET = [1, 0.75, 0.6, 0.45, 0.35];

const toCents = (dollars: number) => Math.round(dollars * 100);
/** Ticket prices end in .99, like real price tags. */
const ticketPrice = (dollars: number) => Math.max(1, Math.round(dollars)) * 100 - 1;

function addDays(isoDate: string, days: number): Date {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}
const iso = (d: Date) => d.toISOString().slice(0, 10);
function seasonFor(d: Date): string {
  const m = d.getUTCMonth() + 1;
  const y = d.getUTCFullYear() % 100;
  return m >= 2 && m <= 7 ? `Spring ${y}` : `Fall ${m === 1 ? y - 1 : y}`;
}

/**
 * Today's routing without the engine: a simple static rule set.
 * It respects brand rules most of the time, as a real team mostly does.
 */
function statusQuoChannel(r: Rng, cond: Condition, weeks: number, markdowns: number, atWarehouse: boolean, retail: number, tier: BrandTier, allowed: ChannelId[]): ChannelId {
  const protectedTier = tier === 'luxury' || tier === 'premium';
  const ok = (c: ChannelId) => allowed.includes(c) && !(protectedTier && c === 'liquidation') && !(tier === 'luxury' && c === 'donation');
  const first = (...prefs: ChannelId[]) => prefs.find(ok) ?? prefs.find((c) => allowed.includes(c)) ?? allowed[0];
  if (cond === 'unsellable') return first(r.chance(0.6) ? 'disposal' : 'recycle', 'disposal', 'recycle');
  if (cond === 'damaged') return allowed.includes('vendor_return') && r.chance(0.5) ? 'vendor_return' : first('liquidation', 'off_price', 'donation', 'disposal');
  if (!atWarehouse) {
    if (weeks > 16 || markdowns >= 3) return r.chance(0.7) ? first('liquidation', 'off_price') : first('off_price', 'liquidation');
    return 'store_clearance';
  }
  if (retail >= 500 && r.chance(0.3)) return 'store_clearance';
  if (r.chance(0.06)) return 'store_clearance';
  return r.chance(0.72) ? first('liquidation', 'off_price') : first('off_price', 'liquidation');
}

export function generateSyntheticInventory(count = 24_000, seed = 20261221): InventoryRecord[] {
  const r = createRng(seed);
  const deptWeights = Object.fromEntries(CATEGORIES.map((c) => [c, DEPARTMENTS[c].weight])) as Record<string, number>;
  const records: InventoryRecord[] = [];
  for (let i = 0; i < count; i++) {
    const category = pickWeighted(r, deptWeights);
    const dept = DEPARTMENTS[category];
    const className = r.pick(Object.keys(dept.classes));
    const productName = r.pick(dept.classes[className]);
    const tierWeights = Object.fromEntries(dept.tiers.map((t) => [t, TIER_WEIGHT[t]])) as Record<BrandTier, number>;
    const brandTier = pickWeighted(r, tierWeights);
    const vendorDef = r.pick(VENDORS.filter((v) => v.tier === brandTier));
    const vendorRaw = messyVendor(r, vendorDef.name);
    const vendor = normalizeVendor(vendorRaw);

    const base = dept.retail[0] + Math.pow(r.next(), 1.6) * (dept.retail[1] - dept.retail[0]);
    const retailCents = ticketPrice(base * TIER_PRICE[brandTier]);
    const [c0, c1] = TIER_COST[brandTier];
    const costCents = Math.round(retailCents * (c0 + r.next() * (c1 - c0)));

    const condition = pickCondition(r, category);
    const weeks = Math.max(2, Math.round(2 + Math.pow(r.next(), 1.4) * 68));
    const ageDays = weeks * 7 + r.int(0, 6);
    const markdownCount = Math.max(0, Math.min(4, Math.floor(weeks / 12) + r.int(-1, 1)));
    const ticketCents = Math.min(retailCents, ticketPrice((retailCents / 100) * MARKDOWN_TICKET[markdownCount]));

    const atWarehouse = r.chance(0.42);
    const store = r.pick(STORES);
    const locationId = atWarehouse ? store.warehouse : store.id;
    const unitsCap = brandTier === 'luxury' ? 4 : dept.bulky ? 12 : atWarehouse ? 30 : 14;
    const quantity = Math.max(1, Math.round(1 + Math.pow(r.next(), atWarehouse ? 1.5 : 2) * (unitsCap - 1)));
    const identified = addDays(DEMO_TODAY, -r.int(0, 55));
    const received = addDays(iso(identified), -ageDays);

    let allowed: ChannelId[] = [...CHANNEL_IDS];
    const notes: string[] = [];
    const defect = condition === 'damaged' || condition === 'unsellable';
    // Vendors take back defects only, and only with a return agreement.
    if (!defect || !vendorDef.rtv) allowed = allowed.filter((c) => c !== 'vendor_return');
    else notes.push('Vendor accepts defect returns');
    if (r.chance(0.02)) {
      allowed = allowed.filter((c) => c !== 'off_price' && c !== 'liquidation');
      notes.push('Licensed product: no secondary-market resale');
    }
    if (r.chance(0.004)) {
      allowed = ['disposal'];
      notes.push('Recall hold: destroy only');
    }

    let currentChannel: ChannelId | null = statusQuoChannel(r, condition, weeks, markdownCount, atWarehouse, retailCents / 100, brandTier, allowed);
    if (r.chance(0.02)) currentChannel = 'liquidation'; // routing that ignores a brand rule
    if (r.chance(0.015)) currentChannel = null; // missing routing data

    const bulk = dept.bulky ? 2 : category.includes('shoes') ? 1.3 : 1;
    const toWh = toCents((1.4 + r.next() * 0.8) * bulk);
    const toStore = toCents((2.6 + r.next() * 1.4) * bulk + 1.2);
    const missingCost = r.chance(0.015);

    const rec: InventoryRecord = {
      recordId: `L-${String(i + 1).padStart(6, '0')}`,
      sku: `${String(r.int(100, 999))}-${String(r.int(10000, 99999))}`,
      productName,
      category,
      locationId,
      quantity,
      unitCostCents: missingCost ? null : costCents, // messy: cost missing in the feed
      originalRetailCents: retailCents,
      ageDays,
      condition,
      currentChannel,
      allowedChannels: allowed,
      region: atWarehouse ? WAREHOUSE_REGION[store.warehouse] : store.region,
      homeWarehouse: store.warehouse,
      className,
      brandTier,
      vendor,
      size: r.pick(SIZES[dept.size]),
      color: ((c) => (category === 'beauty' ? undefined : c))(r.pick(COLORS)),
      season: seasonFor(received),
      currentTicketCents: ticketCents,
      markdownCount,
      freightToWarehouseCents: toWh,
      freightToStoreCents: toStore,
      identifiedDate: iso(identified),
    };
    if (vendorRaw !== vendor) rec.vendorRaw = vendorRaw;
    if (atWarehouse) rec.originStore = store.id;
    if (atWarehouse && (currentChannel === 'store_clearance' || currentChannel === 'transfer')) rec.currentDestination = store.id;
    if (notes.length) rec.notes = notes.join('; ');
    records.push(rec);
  }
  return records;
}
