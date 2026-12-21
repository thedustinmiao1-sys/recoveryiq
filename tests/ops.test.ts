import { describe, expect, it } from 'vitest';
import { defaultAssumptions } from '../src/data/defaultAssumptions';
import { generateSyntheticInventory } from '../src/data/synthetic';
import { runEngine } from '../src/engine/recovery';
import { DEFAULT_SETTINGS, roundTripCents, toDcCostCents, toStoreCostCents } from '../src/engine/types';
import { buildInbound, buildStoreTasks, startingBidCents, USERS } from '../src/ops/model';
import { pilotHistory, suggestLots, todayOf } from '../src/ops/selectors';
import type { Lot } from '../src/ops/state';
import {
  buildLot, can, decideApproval, decideTask, EMPTY_OPS, flagSendBack, listLot, receiveCarton, requestApproval, sellLot, shipSendBack,
} from '../src/ops/state';

const AT = '2026-12-18T10:00:00.000Z';
const store = USERS.store.id;
const dc = USERS.warehouse.id;
const sales = USERS.sales.id;
const director = USERS.director.id;
const vp = USERS.vp.id;

const taskOpts = { at: AT, needsApproval: false, lotRetailCents: 1000, stakeCents: 500, instructionLabel: 'Send to liquidation center', channelLabel: 'Transfer' };
const decision = { recordId: 'L-1', choice: 'recommended' as const, channel: 'transfer' as const, units: 4, condition: 'new' as const, by: store };

describe('round-trip cost', () => {
  it('adds every leg of a wrong send to the DC', () => {
    const s = DEFAULT_SETTINGS;
    expect(toDcCostCents(s)).toBe(150 + 60 + 40);
    expect(toStoreCostCents(s)).toBe(300 + 150);
    expect(roundTripCents(s)).toBe(700);
  });
  it('replaces only the freight part when a lot has its own freight', () => {
    expect(toDcCostCents(DEFAULT_SETTINGS, 400)).toBe(400 + 60 + 40);
  });
});

describe('store decisions', () => {
  it('records a decision and blocks a second scan of the same item', () => {
    let s = decideTask(EMPTY_OPS, decision, taskOpts);
    expect(s.decisions['L-1'].status).toBe('done');
    s = decideTask(s, { ...decision, channel: 'liquidation' }, taskOpts);
    expect(s.decisions['L-1'].channel).toBe('transfer');
    expect(s.audit[0].action).toBe('duplicate_blocked');
  });
  it('sends high-value moves for approval, and approval releases them', () => {
    let s = decideTask(EMPTY_OPS, decision, { ...taskOpts, needsApproval: true });
    expect(s.decisions['L-1'].status).toBe('pending_approval');
    expect(s.approvals).toHaveLength(1);
    s = decideApproval(s, s.approvals[0].id, 'approved', director, AT);
    expect(s.decisions['L-1'].status).toBe('done');
  });
  it('keeping the standard instruction never needs approval', () => {
    const s = decideTask(EMPTY_OPS, { ...decision, choice: 'instruction', reason: 'No room on the floor' }, { ...taskOpts, needsApproval: true });
    expect(s.decisions['L-1'].status).toBe('done');
    expect(s.approvals).toHaveLength(0);
  });
});

describe('receiving', () => {
  const carton = { cartonId: 'CTN-1', recordId: 'L-1', expected: 10, misrouted: false, by: dc };
  it('opens a shortage when the count is low', () => {
    const s = receiveCarton(EMPTY_OPS, { ...carton, counted: 8 }, AT);
    expect(s.receipts['CTN-1'].discrepancy).toBe('short');
  });
  it('flags a misrouted carton and blocks a duplicate scan', () => {
    let s = receiveCarton(EMPTY_OPS, { ...carton, counted: 10, misrouted: true }, AT);
    expect(s.receipts['CTN-1'].discrepancy).toBe('misroute');
    s = receiveCarton(s, { ...carton, counted: 10 }, AT);
    expect(s.audit[0].action).toBe('duplicate_blocked');
    expect(Object.keys(s.receipts)).toHaveLength(1);
  });
  it('a send-back needing approval cannot ship until approved', () => {
    let s = flagSendBack(EMPTY_OPS, { recordId: 'L-2', toStore: 'STR-0001', stakeCents: 9000, lotRetailCents: 1_200_000, channel: 'liquidation', by: dc, needsApproval: true }, AT);
    s = shipSendBack(s, 'L-2', dc, AT);
    expect(s.sendBacks['L-2'].status).toBe('pending_approval');
    s = decideApproval(s, s.approvals[0].id, 'approved', vp, AT);
    s = shipSendBack(s, 'L-2', dc, AT);
    expect(s.sendBacks['L-2'].status).toBe('shipped');
  });
});

describe('segregation of duties', () => {
  it('nobody can approve their own request', () => {
    let s = requestApproval(EMPTY_OPS, { kind: 'rule_change', recordId: 'Controls', channel: 'liquidation', requestedBy: director, lotRetailCents: 0, stakeCents: 0, summary: 'test' }, AT);
    const id = s.approvals[0].id;
    s = decideApproval(s, id, 'approved', director, AT);
    expect(s.approvals[0].status).toBe('pending');
    expect(s.audit[0].action).toBe('sod_blocked');
    s = decideApproval(s, id, 'approved', vp, AT);
    expect(s.approvals[0].status).toBe('approved');
  });
  it('the person who built a lot cannot record its sale', () => {
    const lot: Omit<Lot, 'id' | 'status' | 'builtAt'> = {
      dc: 'DC-01', name: 'Test', kind: 'sorted', channel: 'off_price', recordIds: ['L-1', 'L-2'], units: 10,
      retailCents: 100_000, expectedGrossCents: 20_000, expectedNetCents: 18_000, startingBidCents: 12_500, builtBy: dc,
    };
    let s = buildLot(EMPTY_OPS, lot, AT);
    const id = s.lots[0].id;
    s = listLot(s, id, sales, AT);
    expect(sellLot(s, id, 'p-summit', 15_000, dc, AT).lots[0].status).toBe('listed');
    expect(sellLot(s, id, 'p-summit', 15_000, sales, AT).lots[0].salePriceCents).toBe(15_000);
  });
  it('blocks an item from going into two lots', () => {
    const lot: Omit<Lot, 'id' | 'status' | 'builtAt'> = {
      dc: 'DC-01', name: 'A', kind: 'mixed', channel: 'liquidation', recordIds: ['L-9'], units: 1,
      retailCents: 1, expectedGrossCents: 1, expectedNetCents: 1, startingBidCents: 0, builtBy: dc,
    };
    const s = buildLot(buildLot(EMPTY_OPS, lot, AT), { ...lot, name: 'B' }, AT);
    expect(s.lots).toHaveLength(1);
    expect(s.audit[0].action).toBe('duplicate_blocked');
  });
  it('only the director changes controls; only leaders approve', () => {
    expect(can('director', 'change_controls')).toBe(true);
    expect(can('vp', 'change_controls')).toBe(false);
    expect(can('warehouse', 'approve')).toBe(false);
    expect(can('store', 'decide_task')).toBe(true);
  });
});

describe('workflow on the synthetic network', () => {
  const records = generateSyntheticInventory(6000);
  const results = runEngine(records, defaultAssumptions());
  const today = todayOf(records);

  it('builds open store tasks with due dates and stakes only where the opinion differs', () => {
    const tasks = buildStoreTasks(records, results, today);
    expect(tasks.length).toBeGreaterThan(0);
    for (const t of tasks) if (!t.disagrees) expect(t.stakeCents).toBe(0);
    expect(tasks.some((t) => t.daysOverdue > 0)).toBe(true);
  });

  it('groups inbound cartons into shipments by origin store', () => {
    const inbound = buildInbound(records, today, DEFAULT_SETTINGS);
    expect(inbound.length).toBeGreaterThan(0);
    for (const sh of inbound) for (const c of sh.cartons) { expect(records[c.index].originStore).toBe(sh.fromStore); expect(records[c.index].locationId).toBe(sh.dc); };
  });

  it('suggests lots whose starting bid is 70% of expected sale, rounded down to $25', () => {
    const pool = results.map((r, i) => (r.recommendedChannel === 'off_price' || r.recommendedChannel === 'liquidation' ? i : -1)).filter((i) => i >= 0);
    const lots = suggestLots(pool, records, results);
    expect(lots.length).toBeGreaterThan(0);
    expect(lots.reduce((a, l) => a + l.indexes.length, 0)).toBe(pool.length);
    for (const l of lots) {
      expect(l.startingBidCents).toBe(startingBidCents(l.expectedGrossCents));
      expect(l.startingBidCents % 2500).toBe(0);
      if (l.kind === 'sorted') expect(l.mixedNetCents).not.toBeNull();
    }
  });

  it('simulated pilot never beats the recommendation in total', () => {
    const p = pilotHistory(records, results, today);
    const actual = p.weeks.reduce((a, w) => a + w.actualCents, 0);
    const rec = p.weeks.reduce((a, w) => a + w.recommendedCents, 0);
    expect(p.weeks).toHaveLength(6);
    expect(actual).toBeLessThan(rec);
  });
});
