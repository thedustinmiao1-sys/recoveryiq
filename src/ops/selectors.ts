/**
 * Derived views over records + engine results + session state. Pure.
 */
import { simulateOutcomes, type Outcome } from '../data/outcomes';
import { DEPARTMENTS } from '../data/synthetic';
import type { ChannelId, EngineSettings, InventoryRecord, RecordResult } from '../engine/types';
import { isWarehouseLocation } from '../engine/types';
import {
  addDaysIso, buildInbound, daysBetween, goesToDc, isLiquidation, isOnHandAtStart, makeCarton, OPEN_WINDOW_DAYS, startingBidCents,
  type Carton, type Shipment, type StoreTask,
} from './model';
import type { OpsState, TaskDecision } from './state';

/* ---------- Store ---------- */

export type TaskStatus = 'open' | 'done' | 'pending_approval' | 'rejected';
export const taskStatus = (t: StoreTask, ops: OpsState): TaskStatus => ops.decisions[t.rec.recordId]?.status ?? 'open';

/** Decided items headed to the DC that are not packed yet, for one store. */
export function readyToPack(storeId: string, records: InventoryRecord[], index: Map<string, number>, ops: OpsState): { rec: InventoryRecord; i: number; d: TaskDecision }[] {
  const out: { rec: InventoryRecord; i: number; d: TaskDecision }[] = [];
  for (const d of Object.values(ops.decisions)) {
    if (d.status !== 'done' || d.packed || !goesToDc(d.channel)) continue;
    const i = index.get(d.recordId);
    if (i === undefined || records[i].locationId !== storeId) continue;
    out.push({ rec: records[i], i, d });
  }
  return out;
}

/** A shipment for the items a store just packed. Arrives at its DC for receiving in this demo. */
export function makeStoreShipment(storeId: string, dc: string, items: { rec: InventoryRecord; i: number; d: TaskDecision }[], today: string, n: number, settings: EngineSettings): Shipment {
  const id = `SHP-${storeId.replace(/\D/g, '')}-S${String(n).padStart(2, '0')}`;
  const cartons: Carton[] = items.map(({ rec, i, d }) => ({ ...makeCarton({ ...rec, quantity: d.units, condition: d.condition }, i, id, settings, false), id: `CTN-${rec.recordId.replace(/^L-/, '')}S` }));
  return { id, dc, fromStore: storeId, shipDate: today, eta: today, cartons, sessionCreated: true };
}

/* ---------- Warehouse ---------- */

export interface DcSnapshot {
  inbound: Shipment[];
  /** Records physically at the DC and available to act on (on hand at start + received in session, minus misroutes). */
  onHand: number[];
}

export function dcSnapshot(dc: string, records: InventoryRecord[], baseInbound: Shipment[], ops: OpsState): DcSnapshot {
  const inbound = [...baseInbound.filter((s) => s.dc === dc), ...ops.sessionShipments.filter((s) => s.dc === dc)];
  const onHand: number[] = [];
  records.forEach((rec, i) => { if (rec.locationId === dc && isOnHandAtStart(rec, todayOf(records))) onHand.push(i); });
  for (const s of inbound) for (const c of s.cartons) {
    const r = ops.receipts[c.id];
    // A misrouted carton is held for reroute to its own DC, so it never joins this DC's stock.
    if (r && r.discrepancy !== 'misroute') onHand.push(c.index);
  }
  return { inbound, onHand };
}

let cachedToday: { recs: InventoryRecord[]; today: string } | null = null;
/** "Today" for the demo: the latest identified date in the data. */
export function todayOf(records: InventoryRecord[]): string {
  if (cachedToday?.recs === records) return cachedToday.today;
  let max = '';
  for (const r of records) if (r.identifiedDate && r.identifiedDate > max) max = r.identifiedDate;
  const today = max || new Date().toISOString().slice(0, 10);
  cachedToday = { recs: records, today };
  return today;
}

export { buildInbound };

/** On-hand DC items whose best home is back in a store, not already on the send-back list. */
export function sendBackCandidates(onHand: number[], results: RecordResult[], records: InventoryRecord[], ops: OpsState): number[] {
  return onHand
    .filter((i) => results[i].flags.includes('send_back') && !ops.sendBacks[records[i].recordId])
    .sort((a, b) => (results[b].upliftCents ?? 0) - (results[a].upliftCents ?? 0));
}

/* ---------- Lot builder ---------- */

export interface LotSuggestion {
  key: string;
  name: string;
  kind: 'sorted' | 'mixed';
  channel: 'off_price' | 'liquidation';
  category: string | null;
  indexes: number[];
  units: number;
  retailCents: number;
  expectedGrossCents: number;
  expectedNetCents: number;
  /** Net if the same units went into a mixed bulk lot instead (items barred from mixed lots by brand rules count at their sorted value). */
  mixedNetCents: number | null;
  startingBidCents: number;
}

export function lotPool(onHand: number[], records: InventoryRecord[], results: RecordResult[], ops: OpsState): number[] {
  const used = new Set(ops.lots.flatMap((l) => l.recordIds));
  return onHand.filter((i) => {
    const id = records[i].recordId;
    return isLiquidation(results[i].recommendedChannel) && !used.has(id) && !ops.sendBacks[id];
  });
}

const evalFor = (res: RecordResult, c: ChannelId) => res.evaluations.find((e) => e.channelId === c);

export function suggestLots(pool: number[], records: InventoryRecord[], results: RecordResult[]): LotSuggestion[] {
  const m = new Map<string, LotSuggestion>();
  for (const i of pool) {
    const rec = records[i];
    const res = results[i];
    const channel = res.recommendedChannel as 'off_price' | 'liquidation';
    const dept = DEPARTMENTS[rec.category];
    const sorted = channel === 'off_price';
    const key = sorted ? `sorted:${rec.category}` : `mixed:${dept?.family ?? 'Other'}`;
    const g = m.get(key) ?? {
      key, kind: sorted ? 'sorted' as const : 'mixed' as const, channel, category: sorted ? rec.category : null,
      name: sorted ? `${dept?.label ?? rec.category}, sorted` : `Mixed ${(dept?.family ?? 'goods').toLowerCase()}`,
      indexes: [], units: 0, retailCents: 0, expectedGrossCents: 0, expectedNetCents: 0, mixedNetCents: 0 as number | null, startingBidCents: 0,
    };
    const ev = evalFor(res, channel);
    const mixed = evalFor(res, 'liquidation');
    g.indexes.push(i);
    g.units += rec.quantity;
    g.retailCents += rec.originalRetailCents * rec.quantity;
    g.expectedGrossCents += Math.round((ev?.components?.expectedProceedsCents ?? 0) * rec.quantity);
    g.expectedNetCents += ev?.netTotalCents ?? 0;
    // Items a brand rule keeps out of mixed lots count at their sorted value, so the comparison shows only the gain sorting can create.
    g.mixedNetCents = (g.mixedNetCents ?? 0) + (mixed?.status === 'eligible' ? (mixed.netTotalCents ?? 0) : (ev?.netTotalCents ?? 0));
    m.set(key, g);
  }
  for (const g of m.values()) g.startingBidCents = startingBidCents(g.expectedGrossCents);
  return [...m.values()].sort((a, b) => b.expectedNetCents - a.expectedNetCents);
}

/* ---------- Sales early warning ---------- */

export interface PipelineRow {
  dc: string;
  /** Department, or null for built/listed lots that mix departments. */
  category: string | null;
  stage: 'stores' | 'transit' | 'dc' | 'built' | 'listed';
  units: number;
  grossCents: number;
  /** Expected date the goods are ready to sell. */
  ready: string;
}

export const STAGE_LABEL: Record<PipelineRow['stage'], string> = {
  stores: 'Decided or due at stores',
  transit: 'In transit to DC',
  dc: 'At DC, not in a lot yet',
  built: 'Lots built',
  listed: 'Listed for sale',
};

const grossFor = (rec: InventoryRecord, res: RecordResult, units = rec.quantity) => {
  const c = res.recommendedChannel;
  return c ? Math.round((evalFor(res, c)?.components?.expectedProceedsCents ?? 0) * units) : 0;
};

export function pipeline(args: {
  records: InventoryRecord[];
  results: RecordResult[];
  tasks: StoreTask[];
  inbound: Shipment[];
  ops: OpsState;
  today: string;
  onHandByDc: Map<string, number[]>;
}): PipelineRow[] {
  const { records, results, tasks, inbound, ops, today, onHandByDc } = args;
  const rows: PipelineRow[] = [];
  // Store items expected to head for liquidation: decided and unpacked, or still open with that recommendation.
  for (const t of tasks) {
    const d = ops.decisions[t.rec.recordId];
    if (d?.packed) continue;
    const channel = d ? (d.status === 'done' ? d.channel : null) : t.res.recommendedChannel;
    if (!isLiquidation(channel)) continue;
    const dc = t.rec.homeWarehouse ?? 'Unassigned';
    const ready = d ? addDaysIso(today, 4) : addDaysIso(t.due < today ? today : t.due, 4);
    rows.push({ dc, category: t.rec.category, stage: 'stores', units: d?.units ?? t.rec.quantity, grossCents: grossFor(t.rec, t.res, d?.units), ready });
  }
  for (const s of inbound) for (const c of s.cartons) {
    if (ops.receipts[c.id]) continue;
    const res = results[c.index];
    if (!isLiquidation(res.recommendedChannel)) continue;
    rows.push({ dc: s.dc, category: records[c.index].category, stage: 'transit', units: c.expectedUnits, grossCents: grossFor(records[c.index], res, c.expectedUnits), ready: addDaysIso(s.eta < today ? today : s.eta, 2) });
  }
  for (const [dc, onHand] of onHandByDc) {
    for (const i of lotPool(onHand, records, results, ops)) rows.push({ dc, category: records[i].category, stage: 'dc', units: records[i].quantity, grossCents: grossFor(records[i], results[i]), ready: addDaysIso(today, 1) });
  }
  for (const l of ops.lots) {
    if (l.status === 'sold') continue;
    rows.push({ dc: l.dc, category: l.kind === 'sorted' ? records[indexOf(records, l.recordIds[0])]?.category ?? null : null, stage: l.status === 'listed' ? 'listed' : 'built', units: l.units, grossCents: l.expectedGrossCents, ready: today });
  }
  return rows;
}

function indexOf(records: InventoryRecord[], id: string) {
  return records.findIndex((r) => r.recordId === id);
}

/* ---------- Pilot history: recommended vs actual (simulated) ---------- */

export interface PilotWeek {
  week: number;
  label: string;
  actualCents: number;
  recommendedCents: number;
  baselineCents: number;
  lots: number;
  followed: number;
  sendBackCents: number;
}

export interface Pilot {
  outcomes: Outcome[];
  weeks: PilotWeek[];
  byChannel: Map<ChannelId, number>;
  /** Compliance and recovery by DC (stores are grouped under the DC that serves them). */
  byDc: Map<string, { lots: number; followed: number; actualCents: number; recommendedCents: number; sendBackCents: number }>;
  byStore: Map<string, { lots: number; followed: number; gapCents: number }>;
}

export const PILOT_WEEKS = 6;

/**
 * SIMULATED pilot: the lots identified before the open window are treated as
 * history. Teams followed the recommendation on about 70% of lots; outcomes
 * vary around the model (see simulateOutcomes).
 */
export function pilotHistory(records: InventoryRecord[], results: RecordResult[], today: string): Pilot {
  const histIdx: number[] = [];
  records.forEach((r, i) => {
    if (!r.identifiedDate) return;
    const age = daysBetween(r.identifiedDate, today);
    if (age >= OPEN_WINDOW_DAYS && age < OPEN_WINDOW_DAYS + PILOT_WEEKS * 7) histIdx.push(i);
  });
  const hr = histIdx.map((i) => records[i]);
  const hs = histIdx.map((i) => results[i]);
  const outcomes = simulateOutcomes(hr, hs, 0.7, 11);
  const pos = new Map(hr.map((r, k) => [r.recordId, k]));
  const end = addDaysIso(today, -OPEN_WINDOW_DAYS);
  const weeks: PilotWeek[] = Array.from({ length: PILOT_WEEKS }, (_, w) => ({
    week: w,
    label: new Date(Date.parse(addDaysIso(end, -(PILOT_WEEKS - 1 - w) * 7))).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
    actualCents: 0, recommendedCents: 0, baselineCents: 0, lots: 0, followed: 0, sendBackCents: 0,
  }));
  const byChannel = new Map<ChannelId, number>();
  const byDc: Pilot['byDc'] = new Map();
  const byStore: Pilot['byStore'] = new Map();
  for (const o of outcomes) {
    const k = pos.get(o.recordId)!;
    const rec = hr[k];
    const res = hs[k];
    const back = Math.floor(daysBetween(rec.identifiedDate!, end) / 7);
    const w = weeks[PILOT_WEEKS - 1 - Math.min(PILOT_WEEKS - 1, Math.max(0, back))];
    const followed = o.actualChannel === res.recommendedChannel;
    // Avoidable cost actually incurred: the lot went to a DC although its best home was a store.
    const sendBack = !followed && isWarehouseLocation(rec.locationId) ? res.sendBackCostCents : 0;
    w.actualCents += o.netRecoveryCents;
    w.recommendedCents += res.optimizedTotalCents ?? 0;
    w.baselineCents += res.baselineTotalCents ?? 0;
    w.lots++;
    if (followed) w.followed++;
    w.sendBackCents += sendBack;
    byChannel.set(o.actualChannel, (byChannel.get(o.actualChannel) ?? 0) + o.netRecoveryCents);
    const dc = rec.homeWarehouse ?? 'Unassigned';
    const g = byDc.get(dc) ?? { lots: 0, followed: 0, actualCents: 0, recommendedCents: 0, sendBackCents: 0 };
    g.lots++; if (followed) g.followed++; g.actualCents += o.netRecoveryCents; g.recommendedCents += res.optimizedTotalCents ?? 0; g.sendBackCents += sendBack;
    byDc.set(dc, g);
    if (!isWarehouseLocation(rec.locationId)) {
      const st = byStore.get(rec.locationId) ?? { lots: 0, followed: 0, gapCents: 0 };
      st.lots++; if (followed) st.followed++; st.gapCents += (res.optimizedTotalCents ?? 0) - o.netRecoveryCents;
      byStore.set(rec.locationId, st);
    }
  }
  return { outcomes, weeks, byChannel, byDc, byStore };
}
