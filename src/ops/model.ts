/**
 * Operational model for v4: the workflow around the decision engine.
 *
 * Everything here is pure and deterministic. The synthetic inventory is
 * turned into the objects people actually handle (store disposition tasks,
 * inbound shipments and cartons, liquidation lots, buyers), and the
 * session's actions live in OpsState (see state.ts).
 *
 * Process shape is generic to department-store reverse logistics, not any
 * one retailer's systems.
 */
import { CHANNEL_NODE } from '../engine/channels';
import type { ChannelId, Condition, EngineSettings, InventoryRecord, RecordResult } from '../engine/types';
import { isWarehouseLocation } from '../engine/types';

/* ---------- People (fictional) and roles ---------- */

export type RoleId = 'store' | 'warehouse' | 'sales' | 'director' | 'vp';

export interface User {
  id: string;
  name: string;
  role: RoleId;
  title: string;
  cadence: string;
  initials: string;
}

export const USERS: Record<RoleId, User> = {
  store: { id: 'u-store', name: 'Maya Ortiz', role: 'store', title: 'Store manager', cadence: 'Daily', initials: 'MO' },
  warehouse: { id: 'u-dc', name: 'Dev Patel', role: 'warehouse', title: 'Warehouse supervisor', cadence: 'Daily', initials: 'DP' },
  sales: { id: 'u-sales', name: 'Lena Brooks', role: 'sales', title: 'Liquidation sales', cadence: 'Daily', initials: 'LB' },
  director: { id: 'u-dir', name: 'Sam Rivera', role: 'director', title: 'Director, Reverse Logistics', cadence: 'Weekly', initials: 'SR' },
  vp: { id: 'u-vp', name: 'Jordan Lee', role: 'vp', title: 'VP, Supply Chain', cadence: 'Monthly', initials: 'JL' },
};
export const USER_BY_ID = new Map(Object.values(USERS).map((u) => [u.id, u]));

/* ---------- Dates ---------- */

const DAY = 86_400_000;
export const addDaysIso = (iso: string, days: number) => new Date(Date.parse(iso) + days * DAY).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);

/** Store tasks identified within this many days are still open; older ones are history. */
export const OPEN_WINDOW_DAYS = 14;
/** A store has this many days to act on a penny-out item. */
export const TASK_SLA_DAYS = 10;
/** DC lots identified within this many days are still inbound (not yet received). */
export const INBOUND_WINDOW_DAYS = 6;

/* ---------- Store: the standard instruction vs the second opinion ---------- */

/**
 * What the existing process tells the associate at the handheld today. Both
 * liquidation channels look the same from the store: "send to the DC".
 */
export const INSTRUCTION_LABEL: Record<ChannelId, string> = {
  store_clearance: 'Return to sales floor',
  transfer: 'Transfer to another store',
  off_price: 'Send to liquidation center',
  liquidation: 'Send to liquidation center',
  vendor_return: 'Return to vendor',
  donation: 'Donate or recycle',
  recycle: 'Donate or recycle',
  disposal: 'Dispose',
};

/** Same physical action from the store's point of view. */
export const sameStoreAction = (a: ChannelId | null, b: ChannelId | null) =>
  a !== null && b !== null && INSTRUCTION_LABEL[a] === INSTRUCTION_LABEL[b];

/** The short verb the associate sees on the second-opinion banner. */
export const STORE_VERB: Record<ChannelId, string> = {
  store_clearance: 'Keep it on the floor',
  transfer: 'Transfer it',
  off_price: 'Send to the DC',
  liquidation: 'Send to the DC',
  vendor_return: 'Return to vendor',
  donation: 'Donate it',
  recycle: 'Recycle it',
  disposal: 'Dispose of it',
};

export interface StoreTask {
  index: number;
  rec: InventoryRecord;
  res: RecordResult;
  instruction: ChannelId | null;
  due: string;
  daysOverdue: number;
  /** True when the second opinion is a different physical action from the instruction. */
  disagrees: boolean;
  /** Extra net recovery from the recommendation over the instruction, for the lot (0 when they agree). */
  stakeCents: number;
}

export function buildStoreTasks(records: InventoryRecord[], results: RecordResult[], today: string): StoreTask[] {
  const out: StoreTask[] = [];
  records.forEach((rec, index) => {
    if (isWarehouseLocation(rec.locationId) || !rec.identifiedDate) return;
    const age = daysBetween(rec.identifiedDate, today);
    if (age < 0 || age >= OPEN_WINDOW_DAYS) return;
    const res = results[index];
    const due = addDaysIso(rec.identifiedDate, TASK_SLA_DAYS);
    const disagrees = res.recommendedChannel !== null && !sameStoreAction(rec.currentChannel, res.recommendedChannel);
    out.push({
      index, rec, res,
      instruction: rec.currentChannel,
      due,
      daysOverdue: Math.max(0, daysBetween(due, today)),
      disagrees,
      stakeCents: disagrees ? Math.max(0, res.upliftCents ?? 0) : 0,
    });
  });
  return out;
}

/* ---------- Warehouse: shipments, cartons and reconciliation ---------- */

export type Discrepancy = 'short' | 'over' | 'misroute';

export interface Carton {
  id: string;
  recordId: string;
  index: number;
  shipmentId: string;
  expectedUnits: number;
  /** What the dock will physically count. Differs from expected on a few cartons (simulated). */
  physicalUnits: number;
  /** A carton that belongs at another DC. */
  misrouted: boolean;
  /** Damaged, open-box, high-value and detailed-sort departments are scanned unit by unit. */
  unitLevel: boolean;
}

export interface Shipment {
  id: string;
  dc: string;
  fromStore: string;
  shipDate: string;
  eta: string;
  cartons: Carton[];
  /** Created in this session from a store's closed carton. */
  sessionCreated?: boolean;
}

/** Deterministic 0..1 from a string, so the same carton always behaves the same way. */
export function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 100_000) / 100_000;
}

/** Departments that get item-level sorting for more marketable lots. */
export const DETAILED_SORT_DEPTS = new Set(['womens_dresses', 'handbags', 'jewelry_watches']);

export function needsUnitScan(rec: InventoryRecord, settings: EngineSettings): boolean {
  return rec.condition === 'damaged' || rec.condition === 'open_box' || DETAILED_SORT_DEPTS.has(rec.category) || rec.originalRetailCents >= settings.highValueRetailCents;
}

export const cartonIdFor = (recordId: string) => `CTN-${recordId.replace(/^L-/, '')}`;

export function makeCarton(rec: InventoryRecord, index: number, shipmentId: string, settings: EngineSettings, simulateIssues = true): Carton {
  const h = hash01(rec.recordId);
  let physical = rec.quantity;
  let misrouted = false;
  if (simulateIssues) {
    if (h < 0.05) physical = Math.max(0, rec.quantity - 1 - Math.floor(h * 40)); // short 1-2 units
    else if (h < 0.07) physical = rec.quantity + 1; // over by one
    else if (h < 0.085) misrouted = true;
  }
  return { id: cartonIdFor(rec.recordId), recordId: rec.recordId, index, shipmentId, expectedUnits: rec.quantity, physicalUnits: physical, misrouted, unitLevel: needsUnitScan(rec, settings) };
}

/**
 * Inbound shipments: DC lots identified in the last few days are still on
 * the road, grouped by the store that sent them. Everything older is
 * already received and on hand.
 */
export function buildInbound(records: InventoryRecord[], today: string, settings: EngineSettings): Shipment[] {
  const m = new Map<string, Shipment>();
  records.forEach((rec, index) => {
    if (!isWarehouseLocation(rec.locationId) || !rec.identifiedDate) return;
    const age = daysBetween(rec.identifiedDate, today);
    if (age < 0 || age >= INBOUND_WINDOW_DAYS) return;
    const from = rec.originStore ?? 'Unknown store';
    const id = `SHP-${from.replace(/\D/g, '')}-${rec.identifiedDate.slice(5).replace('-', '')}`;
    const s = m.get(id) ?? { id, dc: rec.locationId, fromStore: from, shipDate: rec.identifiedDate, eta: addDaysIso(rec.identifiedDate, 2), cartons: [] };
    s.cartons.push(makeCarton(rec, index, id, settings));
    m.set(id, s);
  });
  return [...m.values()].sort((a, b) => a.eta.localeCompare(b.eta) || a.id.localeCompare(b.id));
}

/** DC lots already received before today: the stock on hand. */
export function isOnHandAtStart(rec: InventoryRecord, today: string): boolean {
  if (!isWarehouseLocation(rec.locationId)) return false;
  if (!rec.identifiedDate) return true;
  return daysBetween(rec.identifiedDate, today) >= INBOUND_WINDOW_DAYS;
}

/* ---------- Liquidation lots ---------- */

export const LIQUIDATION_CHANNELS: ChannelId[] = ['off_price', 'liquidation'];
export const isLiquidation = (c: ChannelId | null): c is 'off_price' | 'liquidation' => c === 'off_price' || c === 'liquidation';
export const goesToDc = (c: ChannelId | null) => c !== null && CHANNEL_NODE[c] === 'warehouse';

/** Suggested starting bid: a share of expected gross proceeds, rounded down to $25. */
export const STARTING_BID_SHARE = 0.7;
export const startingBidCents = (expectedGrossCents: number) => Math.floor((expectedGrossCents * STARTING_BID_SHARE) / 2500) * 2500;

/* ---------- Buyers (fictional) ---------- */

export interface Partner {
  id: string;
  name: string;
  type: string;
  /** Simulated history: share of retail paid, days to pay, dispute rate, lots won in 90 days. */
  pctOfRetail: number;
  daysToPay: number;
  disputeRate: number;
  lotsWon90d: number;
  /** Which lot types this buyer bids on. */
  buys: 'sorted' | 'mixed' | 'both';
}

export const PARTNERS: Partner[] = [
  { id: 'p-northgate', name: 'Northgate Off-Price', type: 'Off-price retailer', pctOfRetail: 0.16, daysToPay: 30, disputeRate: 0.02, lotsWon90d: 64, buys: 'sorted' },
  { id: 'p-brightway', name: 'Brightway Stores', type: 'Off-price retailer', pctOfRetail: 0.14, daysToPay: 45, disputeRate: 0.04, lotsWon90d: 41, buys: 'sorted' },
  { id: 'p-summit', name: 'Summit Liquidation Co.', type: 'Domestic liquidator', pctOfRetail: 0.07, daysToPay: 7, disputeRate: 0.06, lotsWon90d: 88, buys: 'both' },
  { id: 'p-harbor', name: 'Harbor Export Trading', type: 'International buyer', pctOfRetail: 0.09, daysToPay: 21, disputeRate: 0.09, lotsWon90d: 23, buys: 'mixed' },
  { id: 'p-bulkline', name: 'Bulkline Resale', type: 'Bulk reseller', pctOfRetail: 0.06, daysToPay: 3, disputeRate: 0.03, lotsWon90d: 52, buys: 'mixed' },
];

/* ---------- Condition labels used on the dock and at the store ---------- */

export const CONDITION_CHOICES: { id: Condition; label: string }[] = [
  { id: 'new', label: 'Sellable, tags on' },
  { id: 'open_box', label: 'Sellable, opened or missing tags' },
  { id: 'damaged', label: 'Damaged, salvageable' },
  { id: 'unsellable', label: 'Not sellable' },
];
