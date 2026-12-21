/**
 * Pure logic behind the daily manager views, the approval queue and the
 * weekly trend. Kept out of React so it can be unit tested.
 */
import { CHANNEL_NODE, CHANNEL_SHORT } from '../engine/channels';
import { summarize } from '../engine/metrics';
import type { ChannelId, InventoryRecord, RecordResult } from '../engine/types';
import { isWarehouseLocation } from '../engine/types';

/* ---------- Approvals ---------- */

export type ApprovalDecision = 'approved' | 'rejected';
export type ApprovalState = 'not_needed' | 'pending' | ApprovalDecision;
export type Approvals = Record<string, ApprovalDecision>;

export function approvalState(res: RecordResult, approvals: Approvals): ApprovalState {
  if (!res.flags.includes('needs_approval')) return 'not_needed';
  return approvals[res.recordId] ?? 'pending';
}

/**
 * The channel a team should act on today. A rejected change keeps today's
 * route; a pending one is held (null) until a VP decides.
 */
export function channelToAct(rec: InventoryRecord, res: RecordResult, approvals: Approvals): ChannelId | null {
  const state = approvalState(res, approvals);
  if (state === 'rejected') return rec.currentChannel;
  if (state === 'pending') return null;
  return res.recommendedChannel;
}

/* ---------- Reasons ---------- */

const money = (cents: number) => `${cents < 0 ? "-" : ""}$${(Math.abs(cents) / 100).toFixed(2)}`;

/** One-line reason: the winning channel against the runner-up, per unit. */
export function shortReason(res: RecordResult): string {
  if (!res.recommendedChannel) return 'No channel is allowed and eligible. Decide by hand.';
  const ranked = res.evaluations
    .filter((e) => e.status === 'eligible' && e.netPerUnitCents != null)
    .sort((a, b) => b.netPerUnitCents! - a.netPerUnitCents!);
  const best = ranked[0];
  const next = ranked[1];
  if (!best) return 'No eligible channel.';
  if (!next) return `${CHANNEL_SHORT[best.channelId]} is the only eligible option.`;
  return `${CHANNEL_SHORT[best.channelId]} nets ${money(best.netPerUnitCents!)}/unit vs ${money(next.netPerUnitCents!)} for ${CHANNEL_SHORT[next.channelId].toLowerCase()}.`;
}

/* ---------- Store manager: hold / transfer / send ---------- */

export type StoreMove = 'hold' | 'transfer' | 'send' | 'local' | 'review';

export function storeMove(channel: ChannelId | null): StoreMove {
  if (channel === null) return 'review';
  if (channel === 'store_clearance') return 'hold';
  if (channel === 'transfer') return 'transfer';
  return CHANNEL_NODE[channel] === 'warehouse' ? 'send' : 'local';
}

export interface StoreRow {
  rec: InventoryRecord;
  res: RecordResult;
  move: StoreMove;
  channel: ChannelId | null;
  approval: ApprovalState;
  /** Expected net recovery for the lot on the channel to act on. */
  netCents: number | null;
}

export function storeList(records: InventoryRecord[], results: RecordResult[], storeId: string, approvals: Approvals): StoreRow[] {
  const out: StoreRow[] = [];
  records.forEach((rec, i) => {
    if (rec.locationId !== storeId) return;
    const res = results[i];
    const channel = channelToAct(rec, res, approvals);
    const ev = channel ? res.evaluations.find((e) => e.channelId === channel) : undefined;
    out.push({
      rec,
      res,
      move: storeMove(channel),
      channel,
      approval: approvalState(res, approvals),
      netCents: ev?.netPerUnitCents != null ? Math.round(ev.netPerUnitCents * rec.quantity) : null,
    });
  });
  return out.sort((a, b) => (b.netCents ?? -Infinity) - (a.netCents ?? -Infinity));
}

/** Stores in the data, busiest first (by lot count). */
export function storesByLoad(records: InventoryRecord[]): { id: string; lots: number }[] {
  const m = new Map<string, number>();
  for (const r of records) if (!isWarehouseLocation(r.locationId)) m.set(r.locationId, (m.get(r.locationId) ?? 0) + 1);
  return [...m.entries()].map(([id, lots]) => ({ id, lots })).sort((a, b) => b.lots - a.lots || a.id.localeCompare(b.id));
}

/* ---------- Warehouse manager ---------- */

export interface DcRow {
  rec: InventoryRecord;
  res: RecordResult;
  /** Money lost if the lot is handled as planned today (0 when today's plan is best or unknown). */
  valueAtRiskCents: number;
  approval: ApprovalState;
  channel: ChannelId | null;
}

export function dcRows(records: InventoryRecord[], results: RecordResult[], dc: string, approvals: Approvals): DcRow[] {
  const out: DcRow[] = [];
  records.forEach((rec, i) => {
    if (rec.locationId !== dc) return;
    const res = results[i];
    out.push({ rec, res, valueAtRiskCents: Math.max(0, res.upliftCents ?? 0), approval: approvalState(res, approvals), channel: channelToAct(rec, res, approvals) });
  });
  return out.sort((a, b) => b.valueAtRiskCents - a.valueAtRiskCents);
}

/** Lots planned for a flat pallet today that should come out before it is wrapped. */
export const pullList = (rows: DcRow[]) =>
  rows.filter((r) => r.rec.currentChannel === 'liquidation' && r.res.recommendedChannel !== null && r.res.recommendedChannel !== 'liquidation');

export interface PalletGroup {
  key: string;
  channel: 'off_price' | 'liquidation';
  category: string | null;
  units: number;
  pallets: number;
  retailCents: number;
  netCents: number;
}

/**
 * Pallets that can be built and offered now from lots whose channel to act on
 * is manifested off-price (one pallet line per department, since buyers bid by
 * department) or a flat pallet (one mixed line).
 */
export function palletsReady(rows: DcRow[], palletSize = 20): PalletGroup[] {
  const m = new Map<string, PalletGroup>();
  for (const r of rows) {
    if (r.channel !== 'off_price' && r.channel !== 'liquidation') continue;
    const category = r.channel === 'off_price' ? r.rec.category : null;
    const key = `${r.channel}:${category ?? 'mixed'}`;
    const g = m.get(key) ?? { key, channel: r.channel, category, units: 0, pallets: 0, retailCents: 0, netCents: 0 };
    const ev = r.res.evaluations.find((e) => e.channelId === r.channel);
    g.units += r.rec.quantity;
    g.retailCents += r.rec.originalRetailCents * r.rec.quantity;
    g.netCents += Math.round((ev?.netPerUnitCents ?? 0) * r.rec.quantity);
    m.set(key, g);
  }
  for (const g of m.values()) g.pallets = Math.floor(g.units / palletSize);
  return [...m.values()].sort((a, b) => b.netCents - a.netCents);
}

/* ---------- Weekly trend ---------- */

export const TREND_WEEKS = 8;
const DAY = 86_400_000;

/** Latest identified date in the data (the "as of" date for the weekly review). */
export function asOfDate(records: InventoryRecord[]): string | null {
  let max: string | null = null;
  for (const r of records) if (r.identifiedDate && (max === null || r.identifiedDate > max)) max = r.identifiedDate;
  return max;
}

/** 0 = oldest of the trend weeks, TREND_WEEKS-1 = the week ending on asOf. null = outside the window or undated. */
export function weekIndex(date: string | undefined, asOf: string): number | null {
  if (!date) return null;
  const days = Math.round((Date.parse(asOf) - Date.parse(date)) / DAY);
  if (!Number.isFinite(days) || days < 0) return null;
  const back = Math.floor(days / 7);
  return back < TREND_WEEKS ? TREND_WEEKS - 1 - back : null;
}

export function weekEndingLabel(index: number, asOf: string): string {
  const d = new Date(Date.parse(asOf) - (TREND_WEEKS - 1 - index) * 7 * DAY);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export interface WeekPoint {
  week: number;
  label: string;
  units: number;
  baselineRate: number | null;
  optimizedRate: number | null;
  baselinePerUnitCents: number | null;
  optimizedPerUnitCents: number | null;
  incrementalCents: number;
  sendBackCostCents: number;
}

/**
 * Weekly cohorts by the date each lot was identified, optionally split by a
 * key (region, warehouse). Uses the same summarize() as every other screen.
 */
export function weeklyTrend(
  records: InventoryRecord[],
  results: RecordResult[],
  asOf: string,
  keyOf: (rec: InventoryRecord) => string = () => 'all',
): Map<string, WeekPoint[]> {
  const groups = new Map<string, { recs: InventoryRecord[]; ress: RecordResult[] }[]>();
  records.forEach((rec, i) => {
    const w = weekIndex(rec.identifiedDate, asOf);
    if (w === null) return;
    const k = keyOf(rec);
    if (!groups.has(k)) groups.set(k, Array.from({ length: TREND_WEEKS }, () => ({ recs: [], ress: [] })));
    const g = groups.get(k)![w];
    g.recs.push(rec);
    g.ress.push(results[i]);
  });
  const out = new Map<string, WeekPoint[]>();
  for (const [k, weeks] of groups) {
    out.set(k, weeks.map((g, week) => {
      const s = summarize(g.recs, g.ress);
      return {
        week,
        label: weekEndingLabel(week, asOf),
        units: s.comparableUnitCount,
        baselineRate: s.baselineRate,
        optimizedRate: s.optimizedRate,
        baselinePerUnitCents: s.baselinePerUnitCents,
        optimizedPerUnitCents: s.optimizedPerUnitCents,
        incrementalCents: s.incrementalCents,
        sendBackCostCents: s.sendBackCostCents,
      };
    }));
  }
  return out;
}
