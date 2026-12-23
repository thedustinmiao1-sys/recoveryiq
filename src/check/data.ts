/**
 * One synthetic dock for the last check: cartons at DC-05 booked for a mixed
 * lot. Items come from the same fictional generator as the main app, so SKUs,
 * vendors and prices match it. Nothing here is real or measured.
 */
import { createRng, DEPARTMENTS, generateSyntheticInventory, STORES } from '../data/synthetic';
import { BRAND_TIERS } from '../engine/types';
import type { CheckItem, CheckSettings, DemandBook, ItemCondition, Outlet, VendorRule } from './engine';
import { autoSigns, demandKey, evaluateItem } from './engine';

export const DOCK = 'DC-05';
export interface Carton { id: string; label: string; from: string; items: CheckItem[] }

/** Fictional vendor agreements. */
const VENDOR_RULES: Record<string, VendorRule> = { 'Maison Ferault': 'no_liquidation', 'Atelier Solenne': 'no_mixed' };

export const DESTINATIONS: Outlet[] = [
  { id: 'OUT-01', name: 'Halden Outlet, Lakeside', kind: 'outlet' },
  { id: 'OUT-02', name: 'Halden Outlet, Fairmont', kind: 'outlet' },
  { id: 'OUT-03', name: 'Halden Outlet, Elm Grove', kind: 'outlet' },
  ...STORES.filter((s) => s.warehouse === DOCK).slice(0, 8).map((s): Outlet => ({ id: s.id, name: s.name, kind: 'store' })),
];

const SIZE_RUN: Record<string, string[]> = {
  apparel: ['XS', 'S', 'M', 'L', 'XL', 'XXL'], shoes: ['6', '6.5', '7', '7.5', '8', '8.5', '9', '10', '11'], kids: ['2T', '4T', '6', '8', '10', '12'], one: [],
};

export function buildDemand(seed = 505): DemandBook {
  const r = createRng(seed);
  const book: DemandBook = {};
  for (const st of DESTINATIONS) for (const dept of Object.keys(DEPARTMENTS)) for (const tier of BRAND_TIERS) {
    const top = (st.kind === 'outlet' ? 26 : 12) * { private_label: 1, national: 1, premium: 0.6, luxury: 0.3 }[tier];
    const sold8w = Math.round(Math.pow(r.next(), 1.5) * top);
    const onHand = Math.round(r.next() * top * 0.45);
    book[demandKey(st.id, dept, tier)] = { sold8w, onHand, missingSizes: SIZE_RUN[DEPARTMENTS[dept].size].filter(() => r.chance(0.3)) };
  }
  return book;
}

export function buildDock(seed = 77): Carton[] {
  const r = createRng(seed);
  const slipped = (tier?: string) => tier === 'luxury' && r.chance(0.18);
  const source = generateSyntheticInventory()
    .filter((x) => x.locationId === DOCK && x.condition !== 'unsellable' && !x.notes?.includes('Recall') && !x.notes?.includes('Licensed'))
    .filter((x) => x.currentChannel === 'liquidation' || slipped(x.brandTier))
    // Mixed lots are mostly cheaper goods; thin out the rest so pulls stay the exception. A guess, like the slip rate itself.
    .filter((x) => x.originalRetailCents < 9_000 || x.brandTier === 'luxury' || r.chance(0.3));
  const byFamily = new Map<string, typeof source>();
  for (const x of source) {
    const f = DEPARTMENTS[x.category].family;
    byFamily.set(f, [...(byFamily.get(f) ?? []), x]);
  }
  const cartons: Carton[] = [];
  for (const [family, recs] of byFamily) {
    for (let i = 0; i + 5 <= recs.length;) {
      const take = recs.slice(i, i + r.int(6, 10));
      i += take.length;
      const id = `CTN-${4100 + cartons.length * 7 + r.int(0, 6)}`;
      cartons.push({
        id, label: `Mixed ${family.charAt(0).toLowerCase()}${family.slice(1)}`, from: take[0].originStore ?? DOCK,
        items: take.map((x): CheckItem => {
          // Most goods here went through every markdown. A few were pulled off the floor early.
          const early = r.chance(0.12);
          const markdowns = early ? Math.min(1, x.markdownCount ?? 0) : r.int(3, 4);
          const ticketCents = Math.round(x.originalRetailCents * [1, 0.75, 0.6, 0.45, 0.35][markdowns]);
          return {
          id: x.recordId, cartonId: id, sku: x.sku, name: x.productName, dept: x.category, vendor: x.vendor ?? 'Unknown', tier: x.brandTier ?? 'national',
          retailCents: x.originalRetailCents, ticketCents, costCents: x.unitCostCents, ageDays: x.ageDays,
          markdowns, units: x.brandTier === 'luxury' ? 1 : r.int(1, 4),
          condition: ({ new: 'tagged', open_box: 'untagged', damaged: 'damaged', unsellable: 'damaged' } as Record<string, ItemCondition>)[x.condition],
          size: x.size ?? 'One size', color: x.color, season: x.season, originStoreId: x.originStore ?? '', vendorRule: VENDOR_RULES[x.vendor ?? ''] ?? 'none',
          };
        }),
      });
    }
  }
  // Shuffle so the dock is not sorted by department, then show 36 cartons.
  for (let i = cartons.length - 1; i > 0; i--) { const j = r.int(0, i); [cartons[i], cartons[j]] = [cartons[j], cartons[i]]; }
  return cartons.slice(0, 36);
}

/** Sorted lots already part-built when the shift starts. */
export interface LotSeed { units: number; grossCents: number }
export function buildLotSeeds(seed = 31): Record<string, LotSeed> {
  const r = createRng(seed);
  return Object.fromEntries(Object.entries(DEPARTMENTS).map(([d, def]) => {
    const units = r.int(52, 59);
    return [d, { units, grossCents: Math.round(units * ((def.retail[0] + def.retail[1]) / 2) * 0.11) * 100 }];
  }));
}

/** One pulled item with a known ending. */
export interface Outcome {
  id: string; dest: 'sorted' | 'outlet' | 'store'; dept: string; units: number; signs: string[];
  predictedCents: number; actualCents: number; mixedCents: number; simulated: boolean;
}

/** Invented past results so the Results screen has something to show. Never evidence. */
export function buildSampleHistory(settings: CheckSettings, book: DemandBook, count = 160, seed = 909): Outcome[] {
  const r = createRng(seed);
  const out: Outcome[] = [];
  for (const x of generateSyntheticInventory(9000, 4242)) {
    if (out.length >= count) break;
    if (x.condition === 'damaged' || x.condition === 'unsellable') continue;
    const item: CheckItem = {
      id: `H-${x.recordId}`, cartonId: '', sku: x.sku, name: x.productName, dept: x.category, vendor: x.vendor ?? '', tier: x.brandTier ?? 'national',
      retailCents: x.originalRetailCents, ticketCents: x.currentTicketCents ?? x.originalRetailCents, costCents: x.unitCostCents, ageDays: x.ageDays, markdowns: x.markdownCount ?? 0,
      units: r.int(1, 3), condition: x.condition === 'new' ? 'tagged' : 'untagged', size: x.size ?? 'One size', originStoreId: '', vendorRule: 'none',
    };
    const v = evaluateItem(item, settings, DESTINATIONS, book);
    if (!v.pull || !v.best || v.best.dest === 'mixed') continue;
    const b = v.best;
    let actual = 0;
    if (b.dest === 'sorted') actual = item.units * (b.priceCents * (0.45 + r.next() * 0.8) - b.costCents);
    else for (let u = 0; u < item.units; u++) actual += (r.chance(b.chance * 0.85) ? b.priceCents * (0.8 + r.next() * 0.3) : b.fallbackCents) - b.costCents;
    out.push({
      id: item.id, dest: b.dest as Outcome['dest'], dept: item.dept, units: item.units, signs: autoSigns(item, item.condition, v), predictedCents: Math.round(b.netCents * item.units),
      actualCents: Math.round(actual), mixedCents: Math.round(v.mixed.netCents * item.units), simulated: true,
    });
  }
  return out;
}
