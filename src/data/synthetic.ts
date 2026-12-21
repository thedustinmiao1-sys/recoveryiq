/**
 * Deterministic synthetic network for a hypothetical premium apparel and
 * footwear retailer: 500 stores in 8 regions, 9 warehouses, and a one-month
 * snapshot of about 100k excess units (about 14k lots). Same seed -> same
 * dataset, so demos and tests are repeatable. Entirely fictional: no real
 * SKUs, stores, brands or retailer rules.
 */
import type { ChannelId, Condition, InventoryRecord } from '../engine/types';
import { CHANNEL_IDS } from '../engine/types';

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

interface CategoryDef {
  label: string;
  names: string[];
  retail: [number, number]; // dollars
  weight: number; // share of lots
  designer: boolean;
}

export const CATEGORY_DEFS: Record<string, CategoryDef> = {
  womens_dresses: { label: "Women's dresses", weight: 0.16, designer: false, retail: [69, 398], names: ['Wrap midi dress', 'Silk slip dress', 'Knit sweater dress', 'Floral maxi dress', 'Tailored sheath dress', 'Pleated cocktail dress'] },
  womens_apparel: { label: "Women's apparel", weight: 0.22, designer: false, retail: [49, 348], names: ['Cashmere crewneck', 'Wide-leg trouser', 'Silk blouse', 'Tailored blazer', 'Pleated midi skirt', 'Merino cardigan'] },
  mens_apparel: { label: "Men's apparel", weight: 0.16, designer: false, retail: [45, 298], names: ['Oxford shirt', 'Merino quarter-zip', 'Slim chino', 'Wool trouser', 'Cashmere sweater', 'Linen shirt'] },
  outerwear: { label: 'Outerwear', weight: 0.1, designer: false, retail: [148, 798], names: ['Wool overcoat', 'Quilted puffer', 'Leather moto jacket', 'Trench coat', 'Shearling-lined parka'] },
  premium_footwear: { label: 'Premium footwear', weight: 0.14, designer: false, retail: [98, 298], names: ['Leather sneaker', 'Suede chelsea boot', 'Leather loafer', 'Block-heel pump', 'Knee-high boot'] },
  designer_footwear: { label: 'Designer footwear', weight: 0.1, designer: true, retail: [395, 1295], names: ['Designer leather loafer', 'Designer stiletto pump', 'Designer runner sneaker', 'Designer ankle boot'] },
  designer_accessories: { label: 'Designer handbags & accessories', weight: 0.12, designer: true, retail: [195, 2450], names: ['Designer leather tote', 'Designer crossbody bag', 'Designer silk scarf', 'Designer sunglasses', 'Designer leather belt'] },
};
export const CATEGORIES = Object.keys(CATEGORY_DEFS);
export const categoryLabel = (id: string) => CATEGORY_DEFS[id]?.label ?? id;

export const REGIONS = ['Northeast', 'Mid-Atlantic', 'Southeast', 'Florida', 'Midwest', 'Texas', 'Mountain', 'Pacific'];
/** Warehouses by region. The Midwest is large enough for two. */
const REGION_WAREHOUSES: Record<string, string[]> = {
  Northeast: ['DC-01'],
  'Mid-Atlantic': ['DC-02'],
  Southeast: ['DC-03'],
  Florida: ['DC-04'],
  Midwest: ['DC-05', 'DC-06'],
  Texas: ['DC-07'],
  Mountain: ['DC-08'],
  Pacific: ['DC-09'],
};
export const WAREHOUSES = Object.values(REGION_WAREHOUSES).flat();
// Rough share of stores per region (sums to 1).
const REGION_WEIGHTS = [0.15, 0.12, 0.13, 0.1, 0.17, 0.11, 0.08, 0.14];

export interface Store {
  id: string;
  region: string;
  warehouse: string;
}

/** 500 stores, each assigned to a region and its home warehouse. */
export function buildStores(count = 500): Store[] {
  const stores: Store[] = [];
  let n = 0;
  REGIONS.forEach((region, ri) => {
    const inRegion = ri === REGIONS.length - 1 ? count - n : Math.round(count * REGION_WEIGHTS[ri]);
    const whs = REGION_WAREHOUSES[region];
    for (let k = 0; k < inRegion; k++) {
      n++;
      stores.push({ id: `STR-${String(n).padStart(4, '0')}`, region, warehouse: whs[k % whs.length] });
    }
  });
  return stores;
}

const WAREHOUSE_REGION: Record<string, string> = Object.fromEntries(
  Object.entries(REGION_WAREHOUSES).flatMap(([region, whs]) => whs.map((w) => [w, region])),
);

function pickWeighted(r: Rng): string {
  let x = r.next();
  for (const id of CATEGORIES) {
    x -= CATEGORY_DEFS[id].weight;
    if (x < 0) return id;
  }
  return CATEGORIES[CATEGORIES.length - 1];
}

function pickCondition(r: Rng): Condition {
  const x = r.next();
  if (x < 0.62) return 'new';
  if (x < 0.8) return 'open_box'; // tried on / returned, tags off
  if (x < 0.95) return 'damaged'; // defects, stains, broken hardware
  return 'unsellable';
}

/**
 * Today's routing, as a deliberately simple static rule set: what the
 * retailer does without the engine. It is the baseline we compare against.
 */
function statusQuoChannel(r: Rng, cond: Condition, ageDays: number, atWarehouse: boolean, retail: number, allowed: ChannelId[]): ChannelId {
  const first = (...prefs: ChannelId[]) => prefs.find((c) => allowed.includes(c)) ?? allowed[0];
  if (cond === 'unsellable') return first(r.chance(0.6) ? 'disposal' : 'recycle', 'disposal', 'recycle');
  if (cond === 'damaged') return allowed.includes('vendor_return') && r.chance(0.5) ? 'vendor_return' : first('liquidation', 'donation', 'disposal');
  if (!atWarehouse) {
    // Stores ship aged excess to the warehouse; most of it ends up in flat pallets.
    if (ageDays > 120) return r.chance(0.75) ? first('liquidation', 'off_price') : first('off_price', 'liquidation');
    return 'store_clearance';
  }
  // At the warehouse: flat pallets by default; someone occasionally spots a pricey item and sends it back by hand.
  if (retail >= 500 && r.chance(0.35)) return 'store_clearance';
  if (r.chance(0.08)) return 'store_clearance';
  return r.chance(0.76) ? first('liquidation', 'off_price') : first('off_price', 'liquidation');
}

export function generateSyntheticInventory(count = 14_000, seed = 20261221): InventoryRecord[] {
  const r = createRng(seed);
  const stores = buildStores();
  const records: InventoryRecord[] = [];
  for (let i = 0; i < count; i++) {
    const category = pickWeighted(r);
    const def = CATEGORY_DEFS[category];
    const productName = r.pick(def.names);
    // Skew prices toward the low end of each range; end in .00 like real ticket prices.
    const retailDollars = Math.round(def.retail[0] + Math.pow(r.next(), 1.8) * (def.retail[1] - def.retail[0]));
    const retailCents = retailDollars * 100;
    const unitCostCents = Math.round(retailCents * (def.designer ? 0.5 + r.next() * 0.1 : 0.38 + r.next() * 0.14));
    const condition = pickCondition(r);
    const ageDays = Math.floor(Math.pow(r.next(), 1.5) * 540);

    const atWarehouse = r.chance(0.42);
    const store = r.pick(stores);
    const locationId = atWarehouse ? store.warehouse : store.id;
    const maxQty = def.designer ? (atWarehouse ? 8 : 4) : atWarehouse ? 32 : 14;
    const quantity = Math.max(1, Math.round(1 + Math.pow(r.next(), atWarehouse ? 1.6 : 2) * (maxQty - 1)));

    // Restrictions: brand, vendor and safety rules take precedence over economics.
    let allowed: ChannelId[] = [...CHANNEL_IDS];
    const notes: string[] = [];
    const drop = (...cs: ChannelId[]) => (allowed = allowed.filter((c) => !cs.includes(c)));
    // Vendors take back defects only, and only where there is a return agreement.
    const defect = condition === 'damaged' || condition === 'unsellable';
    if (!defect || !r.chance(def.designer ? 0.7 : 0.4)) drop('vendor_return');
    else notes.push('Vendor defect-return agreement');
    if (def.designer && r.chance(0.5)) {
      drop('liquidation', 'donation');
      notes.push('Brand protection: no flat pallets or donation');
    } else if (!def.designer && r.chance(0.1)) {
      drop('liquidation');
      notes.push('No third-party bulk resale');
    }
    if (r.chance(0.005)) {
      allowed = ['disposal'];
      notes.push('Safety hold: destroy only');
    }

    let currentChannel: ChannelId | null = statusQuoChannel(r, condition, ageDays, atWarehouse, retailDollars, allowed);
    if (r.chance(0.03)) currentChannel = 'liquidation'; // routing that ignores a restriction
    if (r.chance(0.02)) currentChannel = null; // missing routing data

    const id = String(i + 1).padStart(6, '0');
    records.push({
      recordId: `L-${id}`,
      sku: `${category.split('_').map((w) => w[0]).join('').toUpperCase()}-${r.int(10000, 99999)}`,
      productName,
      category,
      locationId,
      quantity,
      unitCostCents,
      originalRetailCents: retailCents,
      ageDays,
      condition,
      currentChannel,
      allowedChannels: allowed,
      currentDestination: atWarehouse && (currentChannel === 'store_clearance' || currentChannel === 'transfer') ? store.id : undefined,
      notes: notes.length ? notes.join('; ') : undefined,
      region: atWarehouse ? WAREHOUSE_REGION[store.warehouse] : store.region,
      homeWarehouse: store.warehouse,
    });
  }
  return records;
}
