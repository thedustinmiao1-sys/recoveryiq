/**
 * Session state for the workflow: every decision, scan, lot and approval,
 * plus the audit trail. Pure functions: each takes the state and returns a
 * new one, and every change writes an audit event.
 */
import type { ChannelId, Condition, EngineSettings } from '../engine/types';
import type { Discrepancy, RoleId, Shipment } from './model';
import { USERS } from './model';

export type AuditAction =
  | 'task_decided' | 'carton_closed' | 'carton_received' | 'discrepancy_resolved' | 'duplicate_blocked'
  | 'sendback_flagged' | 'sendback_shipped' | 'approval_requested' | 'approval_decided' | 'sod_blocked'
  | 'lot_built' | 'lot_listed' | 'lot_sold' | 'control_changed' | 'data_reset';

export interface AuditEvent {
  id: number;
  at: string;
  userId: string;
  action: AuditAction;
  target: string;
  detail: string;
  amountCents?: number;
}

export interface TaskDecision {
  recordId: string;
  choice: 'recommended' | 'instruction';
  channel: ChannelId;
  units: number;
  condition: Condition;
  by: string;
  at: string;
  status: 'done' | 'pending_approval' | 'rejected';
  reason?: string;
  /** Set when packed into an outbound carton; then the shipment id once closed. */
  packed?: boolean;
  shipmentId?: string;
}

export interface Receipt {
  cartonId: string;
  recordId: string;
  counted: number;
  at: string;
  by: string;
  discrepancy: Discrepancy | null;
  resolution?: string;
  resolvedBy?: string;
  /** Unit-level cartons: how many units were found in each condition. */
  unitConditions?: Partial<Record<Condition, number>>;
}

export interface SendBack {
  recordId: string;
  status: 'pending_approval' | 'approved' | 'shipped' | 'rejected';
  flaggedBy: string;
  at: string;
  toStore: string;
  /** Modeled extra recovery from sending it back instead of liquidating. */
  stakeCents: number;
  shippedAt?: string;
}

export interface ApprovalRequest {
  id: string;
  kind: 'store_route' | 'send_back' | 'rule_change';
  recordId: string;
  channel: ChannelId;
  requestedBy: string;
  at: string;
  status: 'pending' | 'approved' | 'rejected';
  decidedBy?: string;
  decidedAt?: string;
  lotRetailCents: number;
  stakeCents: number;
  /** rule_change only: the settings to apply once approved, and a plain-language summary. */
  patch?: Partial<EngineSettings>;
  summary?: string;
}

export interface Lot {
  id: string;
  dc: string;
  name: string;
  kind: 'sorted' | 'mixed';
  channel: 'off_price' | 'liquidation';
  recordIds: string[];
  units: number;
  retailCents: number;
  expectedGrossCents: number;
  expectedNetCents: number;
  startingBidCents: number;
  status: 'built' | 'listed' | 'sold';
  builtBy: string;
  builtAt: string;
  listedBy?: string;
  listedAt?: string;
  soldBy?: string;
  soldAt?: string;
  buyerId?: string;
  salePriceCents?: number;
}

export interface OpsState {
  decisions: Record<string, TaskDecision>;
  sessionShipments: Shipment[];
  receipts: Record<string, Receipt>;
  sendBacks: Record<string, SendBack>;
  approvals: ApprovalRequest[];
  lots: Lot[];
  audit: AuditEvent[];
  seq: number;
}

export const EMPTY_OPS: OpsState = { decisions: {}, sessionShipments: [], receipts: {}, sendBacks: {}, approvals: [], lots: [], audit: [], seq: 0 };

const AUDIT_CAP = 1000;

export function log(s: OpsState, e: Omit<AuditEvent, 'id' | 'at'>, at: string): OpsState {
  const seq = s.seq + 1;
  return { ...s, seq, audit: [{ ...e, id: seq, at }, ...s.audit].slice(0, AUDIT_CAP) };
}

/* ---------- Permissions and segregation of duties ---------- */

export type Permission =
  | 'decide_task' | 'close_carton' | 'receive' | 'flag_sendback' | 'ship_sendback' | 'build_lot'
  | 'list_lot' | 'record_sale' | 'approve' | 'change_controls';

export const PERMISSIONS: Record<Permission, { label: string; roles: RoleId[] }> = {
  decide_task: { label: 'Decide a store penny-out item', roles: ['store'] },
  close_carton: { label: 'Close a store carton and create the shipment', roles: ['store'] },
  receive: { label: 'Receive cartons and resolve discrepancies', roles: ['warehouse'] },
  flag_sendback: { label: 'Flag an item to send back to a store', roles: ['warehouse'] },
  ship_sendback: { label: 'Ship an approved send-back', roles: ['warehouse'] },
  build_lot: { label: 'Build a liquidation lot', roles: ['warehouse'] },
  list_lot: { label: 'List a lot for sale', roles: ['sales'] },
  record_sale: { label: 'Record the winning bid', roles: ['sales'] },
  approve: { label: 'Approve exceptions and rule changes (never your own)', roles: ['director', 'vp'] },
  change_controls: { label: 'Change thresholds and assumptions; propose rule changes', roles: ['director'] },
};

export const can = (role: RoleId, p: Permission) => PERMISSIONS[p].roles.includes(role);

/** Segregation of duties: nobody approves their own request. */
export function sodBlock(req: ApprovalRequest, userId: string): string | null {
  if (req.requestedBy === userId) return 'You requested this, so someone else has to approve it.';
  return null;
}

/* ---------- Store ---------- */

export function decideTask(
  s: OpsState,
  d: Omit<TaskDecision, 'status' | 'at'>,
  opts: { at: string; needsApproval: boolean; lotRetailCents: number; stakeCents: number; instructionLabel: string; channelLabel: string },
): OpsState {
  if (s.decisions[d.recordId]) {
    const prev = s.decisions[d.recordId];
    return log(s, { userId: d.by, action: 'duplicate_blocked', target: d.recordId, detail: `Already decided on ${prev.at.slice(0, 10)}. Second decision blocked.` }, opts.at);
  }
  const status: TaskDecision['status'] = opts.needsApproval && d.choice === 'recommended' ? 'pending_approval' : 'done';
  let next: OpsState = { ...s, decisions: { ...s.decisions, [d.recordId]: { ...d, status, at: opts.at } } };
  next = log(next, {
    userId: d.by, action: 'task_decided', target: d.recordId,
    detail: d.choice === 'recommended'
      ? `Followed recommendation: ${opts.channelLabel} (instruction was ${opts.instructionLabel}).`
      : `Kept standard instruction: ${opts.instructionLabel}.${d.reason ? ` Reason: ${d.reason}` : ''}`,
    amountCents: d.choice === 'recommended' ? opts.stakeCents : undefined,
  }, opts.at);
  if (status === 'pending_approval') {
    next = requestApproval(next, { kind: 'store_route', recordId: d.recordId, channel: d.channel, requestedBy: d.by, lotRetailCents: opts.lotRetailCents, stakeCents: opts.stakeCents }, opts.at);
  }
  return next;
}

/** Pack decided DC-bound items into a carton and create the shipment to the DC. */
export function closeCarton(s: OpsState, shipment: Shipment, by: string, at: string): OpsState {
  const decisions = { ...s.decisions };
  for (const c of shipment.cartons) decisions[c.recordId] = { ...decisions[c.recordId], packed: true, shipmentId: shipment.id };
  const next = { ...s, decisions, sessionShipments: [...s.sessionShipments, shipment] };
  return log(next, { userId: by, action: 'carton_closed', target: shipment.id, detail: `${shipment.cartons.length} items, ${shipment.cartons.reduce((a, c) => a + c.expectedUnits, 0)} units to ${shipment.dc}.` }, at);
}

/* ---------- Warehouse ---------- */

export function receiveCarton(
  s: OpsState,
  r: { cartonId: string; recordId: string; expected: number; counted: number; misrouted: boolean; by: string; unitConditions?: Partial<Record<Condition, number>> },
  at: string,
): OpsState {
  if (s.receipts[r.cartonId]) {
    const prev = s.receipts[r.cartonId];
    return log(s, { userId: r.by, action: 'duplicate_blocked', target: r.cartonId, detail: `Carton already received at ${prev.at.slice(11, 16)} by ${nameOf(prev.by)}. Duplicate scan blocked.` }, at);
  }
  const discrepancy: Discrepancy | null = r.misrouted ? 'misroute' : r.counted < r.expected ? 'short' : r.counted > r.expected ? 'over' : null;
  const next = { ...s, receipts: { ...s.receipts, [r.cartonId]: { cartonId: r.cartonId, recordId: r.recordId, counted: r.counted, at, by: r.by, discrepancy, unitConditions: r.unitConditions } } };
  return log(next, {
    userId: r.by, action: 'carton_received', target: r.cartonId,
    detail: discrepancy === null ? `Received ${r.counted} of ${r.expected} units.`
      : discrepancy === 'misroute' ? 'Carton belongs at another DC. Held for reroute.'
      : `Counted ${r.counted}, expected ${r.expected}: ${discrepancy === 'short' ? 'shortage' : 'overage'} opened.`,
  }, at);
}

export function resolveDiscrepancy(s: OpsState, cartonId: string, resolution: string, by: string, at: string): OpsState {
  const rec = s.receipts[cartonId];
  if (!rec || !rec.discrepancy || rec.resolution) return s;
  const next = { ...s, receipts: { ...s.receipts, [cartonId]: { ...rec, resolution, resolvedBy: by } } };
  return log(next, { userId: by, action: 'discrepancy_resolved', target: cartonId, detail: resolution }, at);
}

export function flagSendBack(
  s: OpsState,
  f: { recordId: string; toStore: string; stakeCents: number; lotRetailCents: number; channel: ChannelId; by: string; needsApproval: boolean },
  at: string,
): OpsState {
  if (s.sendBacks[f.recordId]) return log(s, { userId: f.by, action: 'duplicate_blocked', target: f.recordId, detail: 'Already on the send-back list.' }, at);
  const status: SendBack['status'] = f.needsApproval ? 'pending_approval' : 'approved';
  let next: OpsState = { ...s, sendBacks: { ...s.sendBacks, [f.recordId]: { recordId: f.recordId, status, flaggedBy: f.by, at, toStore: f.toStore, stakeCents: f.stakeCents } } };
  next = log(next, { userId: f.by, action: 'sendback_flagged', target: f.recordId, detail: `Pulled from liquidation to go back to ${f.toStore}.`, amountCents: f.stakeCents }, at);
  if (f.needsApproval) next = requestApproval(next, { kind: 'send_back', recordId: f.recordId, channel: f.channel, requestedBy: f.by, lotRetailCents: f.lotRetailCents, stakeCents: f.stakeCents }, at);
  return next;
}

export function shipSendBack(s: OpsState, recordId: string, by: string, at: string): OpsState {
  const sb = s.sendBacks[recordId];
  if (!sb || sb.status !== 'approved') return s;
  const next = { ...s, sendBacks: { ...s.sendBacks, [recordId]: { ...sb, status: 'shipped' as const, shippedAt: at } } };
  return log(next, { userId: by, action: 'sendback_shipped', target: recordId, detail: `Shipped back to ${sb.toStore}.`, amountCents: sb.stakeCents }, at);
}

/* ---------- Approvals ---------- */

export function requestApproval(s: OpsState, r: Omit<ApprovalRequest, 'id' | 'at' | 'status'>, at: string): OpsState {
  const id = `APR-${String(s.approvals.length + 1).padStart(4, '0')}`;
  const next = { ...s, approvals: [{ ...r, id, at, status: 'pending' as const }, ...s.approvals] };
  if (r.kind === 'rule_change') return log(next, { userId: r.requestedBy, action: 'approval_requested', target: 'Controls', detail: `${id}: proposed ${r.summary ?? 'rule change'}.` }, at);
  return log(next, { userId: r.requestedBy, action: 'approval_requested', target: r.recordId, detail: `${id}: lot worth ${(r.lotRetailCents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })} at retail needs sign-off.`, amountCents: r.stakeCents }, at);
}

export function decideApproval(s: OpsState, id: string, decision: 'approved' | 'rejected', by: string, at: string): OpsState {
  const req = s.approvals.find((a) => a.id === id);
  if (!req || req.status !== 'pending') return s;
  const blocked = sodBlock(req, by);
  if (blocked) return log(s, { userId: by, action: 'sod_blocked', target: req.recordId, detail: `${id}: ${blocked}` }, at);
  let next: OpsState = { ...s, approvals: s.approvals.map((a) => (a.id === id ? { ...a, status: decision, decidedBy: by, decidedAt: at } : a)) };
  if (req.kind === 'rule_change') {
    // Settings are applied by the caller (they live outside the workflow state).
  } else if (req.kind === 'store_route') {
    const d = next.decisions[req.recordId];
    if (d) next = { ...next, decisions: { ...next.decisions, [req.recordId]: { ...d, status: decision === 'approved' ? 'done' : 'rejected' } } };
  } else {
    const sb = next.sendBacks[req.recordId];
    if (sb) next = { ...next, sendBacks: { ...next.sendBacks, [req.recordId]: { ...sb, status: decision === 'approved' ? 'approved' : 'rejected' } } };
  }
  return log(next, { userId: by, action: 'approval_decided', target: req.recordId, detail: `${id} ${decision}.`, amountCents: req.stakeCents }, at);
}

/* ---------- Lots ---------- */

export function buildLot(s: OpsState, lot: Omit<Lot, 'id' | 'status' | 'builtAt'>, at: string): OpsState {
  const used = new Set(s.lots.flatMap((l) => l.recordIds));
  const dupes = lot.recordIds.filter((id) => used.has(id));
  if (dupes.length) return log(s, { userId: lot.builtBy, action: 'duplicate_blocked', target: dupes[0], detail: `${dupes.length} item(s) are already in another lot.` }, at);
  const id = `LOT-${lot.dc.replace(/\D/g, '')}-${String(s.lots.length + 1).padStart(3, '0')}`;
  const next = { ...s, lots: [{ ...lot, id, status: 'built' as const, builtAt: at }, ...s.lots] };
  return log(next, { userId: lot.builtBy, action: 'lot_built', target: id, detail: `${lot.name}: ${lot.units} units, starting bid ${(lot.startingBidCents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })}.`, amountCents: lot.expectedNetCents }, at);
}

export function listLot(s: OpsState, id: string, by: string, at: string): OpsState {
  const lot = s.lots.find((l) => l.id === id);
  if (!lot || lot.status !== 'built') return s;
  const next = { ...s, lots: s.lots.map((l) => (l.id === id ? { ...l, status: 'listed' as const, listedBy: by, listedAt: at } : l)) };
  return log(next, { userId: by, action: 'lot_listed', target: id, detail: `Listed for auction at a starting bid of $${(lot.startingBidCents / 100).toFixed(0)}.` }, at);
}

export function sellLot(s: OpsState, id: string, buyerId: string, priceCents: number, by: string, at: string): OpsState {
  const lot = s.lots.find((l) => l.id === id);
  if (!lot || lot.status !== 'listed') return s;
  if (lot.builtBy === by) return log(s, { userId: by, action: 'sod_blocked', target: id, detail: 'The person who built a lot cannot record its sale.' }, at);
  const next = { ...s, lots: s.lots.map((l) => (l.id === id ? { ...l, status: 'sold' as const, soldBy: by, soldAt: at, buyerId, salePriceCents: priceCents } : l)) };
  return log(next, { userId: by, action: 'lot_sold', target: id, detail: `Sold for $${(priceCents / 100).toFixed(0)} (expected $${(lot.expectedGrossCents / 100).toFixed(0)}).`, amountCents: priceCents }, at);
}

const nameOf = (id: string) => Object.values(USERS).find((u) => u.id === id)?.name ?? id;
