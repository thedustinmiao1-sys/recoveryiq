/**
 * Deterministic synthetic inventory generator. Same seed -> same dataset,
 * so demos and tests are repeatable. Entirely fictional: no real SKUs,
 * stores, brands or retailer rules.
 */
import { CHANNEL_IDS } from '../engine/types';
import type { ChannelId, Condition, InventoryRecord } from '../engine/types';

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

const CATALOG: Record<string, { names: string[]; retail: [number, number] }> = {
  footwear: { names: ['Trail Runner', 'Leather Chelsea Boot', 'Court Sneaker', 'Canvas Slip-On', 'Performance Trainer', 'Suede Loafer'], retail: [4500, 22000] },
  apparel: { names: ['Quilted Jacket', 'Merino Sweater', 'Stretch Chino', 'Linen Shirt', 'Fleece Pullover', 'Rain Shell'], retail: [2500, 18000] },
  home: { names: ['Ceramic Dinner Set', 'Cotton Duvet Cover', 'Table Lamp', 'Cast Iron Skillet', 'Throw Blanket', 'Glass Storage Set'], retail: [2000, 15000] },
  electronics: { names: ['Wireless Earbuds', 'Bluetooth Speaker', 'Smart Plug 4-Pack', 'Action Camera', 'Fitness Tracker', 'Portable Charger'], retail: [2500, 35000] },
  beauty: { names: ['Vitamin C Serum', 'Hair Dryer', 'Fragrance Gift Set', 'Skincare Trio', 'Makeup Palette', 'Beard Trimmer'], retail: [1500, 12000] },
  toys: { names: ['Building Block Set', 'Remote Control Car', 'Plush Bear', 'Board Game', 'Art Kit', 'Puzzle 1000pc'], retail: [1200, 9000] },
};
export const CATEGORIES = Object.keys(CATALOG);

const STORES = Array.from({ length: 40 }, (_, i) => `STR-${String(i + 1).padStart(3, '0')}`);
const DCS = ['DC-01', 'DC-02', 'DC-03'];

function pickCondition(r: ReturnType<typeof createRng>): Condition {
  const x = r.next();
  if (x < 0.65) return 'new';
  if (x < 0.8) return 'open_box';
  if (x < 0.95) return 'damaged';
  return 'unsellable';
}

/** A deliberately simple "static rule" that stands in for how goods are routed today. */
function staticRuleChannel(condition: Condition, ageDays: number): ChannelId {
  if (condition === 'unsellable') return 'disposal';
  if (condition === 'damaged' || condition === 'open_box') return 'liquidation';
  if (ageDays > 365) return 'liquidation';
  if (ageDays > 180) return 'off_price';
  return 'store_clearance';
}

export function generateSyntheticInventory(count = 1000, seed = 20261221): InventoryRecord[] {
  const r = createRng(seed);
  const records: InventoryRecord[] = [];
  for (let i = 0; i < count; i++) {
    const category = r.pick(CATEGORIES);
    const { names, retail } = CATALOG[category];
    const productName = r.pick(names);
    const retailCents = Math.round(r.int(retail[0], retail[1]) / 100) * 100 - 1; // e.g. 129.99
    const unitCostCents = Math.round(retailCents * (0.4 + r.next() * 0.2));
    const condition = pickCondition(r);
    const ageDays = Math.floor(Math.pow(r.next(), 1.5) * 720);
    const atDc = r.chance(0.35);
    const locationId = atDc ? r.pick(DCS) : r.pick(STORES);
    const quantity = Math.max(1, Math.floor(Math.pow(r.next(), 2) * 60));

    // Restrictions: brand, vendor and safety rules take precedence over economics.
    let allowed: ChannelId[] = [...CHANNEL_IDS];
    const notes: string[] = [];
    if (r.chance(0.7)) allowed = allowed.filter((c) => c !== 'vendor_return'); // no return-to-vendor agreement
    if (r.chance(0.08)) {
      allowed = allowed.filter((c) => c !== 'off_price' && c !== 'liquidation');
      notes.push('Brand restricts secondary-market resale');
    }
    if (atDc) allowed = allowed.filter((c) => c !== 'store_clearance'); // DC stock must transfer to sell in store
    if (r.chance(0.02)) {
      allowed = ['disposal'];
      notes.push('Safety hold: destroy only');
    }

    let currentChannel: ChannelId | null = staticRuleChannel(condition, ageDays);
    if (atDc && currentChannel === 'store_clearance') currentChannel = 'transfer';
    if (r.chance(0.03)) currentChannel = null; // missing routing data

    const id = String(i + 1).padStart(5, '0');
    records.push({
      recordId: `R-${id}`,
      sku: `${category.slice(0, 3).toUpperCase()}-${String(r.int(1000, 9999))}`,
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
      currentDestination: currentChannel === 'transfer' ? r.pick(STORES) : undefined,
      notes: notes.length ? notes.join('; ') : undefined,
    });
  }
  return records;
}
