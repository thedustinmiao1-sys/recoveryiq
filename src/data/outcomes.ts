/**
 * Results tracking: compare what the engine recommended with what actually
 * happened. Real outcomes come from a CSV upload; until then the app can
 * generate clearly labeled simulated outcomes so the screen can be demoed.
 */
import Papa from 'papaparse';
import { isChannelId } from '../engine/channels';
import type { ChannelId, InventoryRecord, RecordResult } from '../engine/types';
import { parseMoneyToCents, type ValidationError } from './validate';
import { createRng } from './synthetic';

export interface Outcome {
  recordId: string;
  actualChannel: ChannelId;
  unitsSold: number;
  /** Realized net recovery for the whole lot, after all costs. May be negative. */
  netRecoveryCents: number;
}

export const OUTCOME_COLUMNS = ['record_id', 'actual_channel', 'units_sold', 'net_recovery'] as const;

/** net_recovery may be negative (e.g. disposal), so it gets its own parser. */
function parseSignedMoney(raw: string): number | null {
  const t = raw.trim();
  const neg = t.startsWith('-');
  const cents = parseMoneyToCents(neg ? t.slice(1) : t);
  return cents === null ? null : neg ? -cents : cents;
}

export function parseOutcomesCsv(text: string, records: InventoryRecord[]) {
  const byId = new Map(records.map((r) => [r.recordId, r]));
  const parsed = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: 'greedy', transformHeader: (h) => h.trim().toLowerCase() });
  const errors: ValidationError[] = [];
  const outcomes: Outcome[] = [];
  const missing = OUTCOME_COLUMNS.filter((c) => !(parsed.meta.fields ?? []).includes(c));
  if (missing.length) return { outcomes, errors: [{ line: 1, message: `Missing required column(s): ${missing.join(', ')}.` }] };
  const seen = new Set<string>();
  parsed.data.forEach((row, i) => {
    const line = i + 2;
    const id = (row.record_id ?? '').trim();
    const err = (field: string, message: string) => errors.push({ line, recordId: id || undefined, field, message });
    const rec = byId.get(id);
    if (!id) return err('record_id', 'record_id is required.');
    if (!rec) return err('record_id', `No lot "${id}" in the current inventory.`);
    if (seen.has(id)) return err('record_id', `Duplicate outcome for "${id}".`);
    const ch = (row.actual_channel ?? '').trim().toLowerCase();
    if (!isChannelId(ch)) return err('actual_channel', `Unknown channel code "${ch}".`);
    const soldRaw = (row.units_sold ?? '').trim();
    if (!/^\d+$/.test(soldRaw) || Number(soldRaw) > rec.quantity) return err('units_sold', `units_sold must be a whole number from 0 to ${rec.quantity} (got "${soldRaw}").`);
    const net = parseSignedMoney(row.net_recovery ?? '');
    if (net === null) return err('net_recovery', `net_recovery must be an amount with at most 2 decimals (got "${row.net_recovery ?? ''}").`);
    seen.add(id);
    outcomes.push({ recordId: id, actualChannel: ch, unitsSold: Number(soldRaw), netRecoveryCents: net });
  });
  return { outcomes, errors };
}

/**
 * How reality differs from the default assumptions in the simulation:
 * [sell-through multiplier, price multiplier]. Deliberately imperfect, so the
 * screen shows what recalibration looks like (stores sell less than hoped,
 * vendors dispute some credits).
 */
const SIM_REALITY: Partial<Record<ChannelId, [number, number]>> = {
  store_clearance: [0.85, 0.95],
  transfer: [0.9, 0.97],
  off_price: [1, 0.93],
  vendor_return: [1, 0.88],
};

/**
 * SIMULATED outcomes for demos. Teams follow the recommendation on about
 * `followRate` of lots; otherwise they do what they do today. Units sell
 * at random around the modeled probability (adjusted by SIM_REALITY), and
 * prices vary by +/-15%.
 */
export function simulateOutcomes(records: InventoryRecord[], results: RecordResult[], followRate = 0.7, seed = 7): Outcome[] {
  const r = createRng(seed);
  const out: Outcome[] = [];
  records.forEach((rec, i) => {
    const res = results[i];
    if (!res.comparable) return;
    const followed = r.chance(followRate);
    const channel = followed ? res.recommendedChannel! : rec.currentChannel!;
    const ev = res.evaluations.find((e) => e.channelId === channel);
    const c = ev?.components;
    if (!c) return;
    const [pm, prm] = SIM_REALITY[channel] ?? [1, 1];
    let sold = 0;
    for (let u = 0; u < rec.quantity; u++) if (r.chance(c.probabilityOfSale * pm)) sold++;
    const priceFactor = (0.85 + r.next() * 0.3) * prm;
    const net = sold * c.salePriceCents * priceFactor + (rec.quantity - sold) * c.fallbackNetCents - rec.quantity * c.totalCostCents;
    out.push({ recordId: rec.recordId, actualChannel: channel, unitsSold: sold, netRecoveryCents: Math.round(net) || 0 });
  });
  return out;
}

export interface OutcomeGroup {
  lots: number;
  units: number;
  costCents: number;
  modeledCents: number; // engine's model of the channel actually used
  realizedCents: number;
  baselineCents: number; // engine's model of today's routing for the same lots
}

export interface OutcomeComparison {
  matchedLots: number;
  followed: OutcomeGroup;
  overridden: OutcomeGroup;
  byChannel: (OutcomeGroup & { channel: ChannelId })[];
}

const emptyGroup = (): OutcomeGroup => ({ lots: 0, units: 0, costCents: 0, modeledCents: 0, realizedCents: 0, baselineCents: 0 });

export function compareOutcomes(records: InventoryRecord[], results: RecordResult[], outcomes: Outcome[]): OutcomeComparison {
  const idx = new Map(records.map((r, i) => [r.recordId, i]));
  const followed = emptyGroup();
  const overridden = emptyGroup();
  const byChannel = new Map<ChannelId, OutcomeGroup & { channel: ChannelId }>();
  let matched = 0;
  for (const o of outcomes) {
    const i = idx.get(o.recordId);
    if (i === undefined) continue;
    const rec = records[i];
    const res = results[i];
    if (!res.comparable) continue; // same rule as the dashboard: no valid baseline, no comparison
    matched++;
    const ev = res.evaluations.find((e) => e.channelId === o.actualChannel);
    const g = o.actualChannel === res.recommendedChannel ? followed : overridden;
    const ch = byChannel.get(o.actualChannel) ?? { ...emptyGroup(), channel: o.actualChannel };
    byChannel.set(o.actualChannel, ch);
    for (const t of [g, ch]) {
      t.lots++;
      t.units += rec.quantity;
      t.costCents += rec.quantity * rec.unitCostCents!; // comparable lots always have a cost
      t.modeledCents += ev?.netTotalCents ?? 0;
      t.realizedCents += o.netRecoveryCents;
      t.baselineCents += res.baselineTotalCents!;
    }
  }
  return {
    matchedLots: matched,
    followed,
    overridden,
    byChannel: [...byChannel.values()].sort((a, b) => b.units - a.units),
  };
}
