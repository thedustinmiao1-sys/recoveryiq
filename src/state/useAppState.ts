/**
 * App state: inventory, assumptions and settings, persisted to the browser's
 * localStorage. Engine results are derived (never stored) so every view
 * always reflects the current assumptions.
 */
import { useMemo, useState } from 'react';
import { defaultAssumptions } from '../data/defaultAssumptions';
import { generateSyntheticInventory } from '../data/synthetic';
import { runEngine } from '../engine/recovery';
import type { ChannelAssumption, EngineSettings, InventoryRecord } from '../engine/types';
import { DEFAULT_SETTINGS } from '../engine/types';
import { decideApproval, EMPTY_OPS, log, requestApproval, type OpsState } from '../ops/state';

// v4: workflow state (decisions, receipts, lots, approvals, audit trail). Older saved data is ignored.
const STORAGE_KEY = 'recoveryiq.v4';

export interface Persisted {
  dataSource: 'demo' | 'upload';
  uploadName?: string;
  records?: InventoryRecord[]; // only stored for uploads; demo data is regenerated
  assumptions: ChannelAssumption[];
  settings: EngineSettings;
  /** Everything people did in the workflow, with the audit trail. */
  ops?: OpsState;
}

function load(): Persisted {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Persisted;
      if (Array.isArray(p.assumptions) && p.settings) return { ...p, settings: { ...DEFAULT_SETTINGS, ...p.settings } };
    }
  } catch {
    /* corrupted storage: fall through to defaults */
  }
  return { dataSource: 'demo', assumptions: defaultAssumptions(), settings: DEFAULT_SETTINGS };
}

export function useAppState() {
  const [state, setState] = useState<Persisted>(load);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);

  /** Applies a change and saves it. Storage can fail (quota, sandboxed frames); the app keeps working in memory. */
  const update = (change: (s: Persisted) => Persisted) => {
    const next = change(state);
    setState(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setStorageWarning(null);
    } catch {
      setStorageWarning('Changes could not be saved in this browser (dataset too large or storage blocked). They will be lost if you reload the page.');
    }
  };

  const records = useMemo(
    () => (state.dataSource === 'upload' && state.records ? state.records : generateSyntheticInventory()),
    [state.dataSource, state.records],
  );
  const results = useMemo(
    () => runEngine(records, state.assumptions, state.settings),
    [records, state.assumptions, state.settings],
  );

  return {
    records,
    results,
    assumptions: state.assumptions,
    settings: state.settings,
    ops: state.ops ?? EMPTY_OPS,
    dataSource: state.dataSource,
    uploadName: state.uploadName,
    storageWarning,
    /** Control changes are logged against the person who made them. */
    setAssumptions: (assumptions: ChannelAssumption[], by = 'system', detail = 'Channel assumptions edited.') =>
      update((s) => ({ ...s, assumptions, ops: log(s.ops ?? EMPTY_OPS, { userId: by, action: 'control_changed', target: 'Assumptions', detail }, new Date().toISOString()) })),
    setSettings: (settings: EngineSettings, by = 'system', detail = 'Settings changed.') =>
      update((s) => ({ ...s, settings, ops: log(s.ops ?? EMPTY_OPS, { userId: by, action: 'control_changed', target: 'Settings', detail }, new Date().toISOString()) })),
    /** Apply a workflow action. Actions are pure functions of the ops state. */
    act: (fn: (ops: OpsState, at: string) => OpsState) => update((s) => ({ ...s, ops: fn(s.ops ?? EMPTY_OPS, new Date().toISOString()) })),
    /** Rule changes (approval threshold, channel rules by tier) need a second person to approve. */
    proposeRule: (patch: Partial<EngineSettings>, summary: string, by: string) =>
      update((s) => ({ ...s, ops: requestApproval(s.ops ?? EMPTY_OPS, { kind: 'rule_change', recordId: 'Controls', channel: 'disposal', requestedBy: by, lotRetailCents: 0, stakeCents: 0, patch, summary }, new Date().toISOString()) })),
    /** Approve or reject any request; an approved rule change is applied in the same step. */
    decide: (id: string, decision: 'approved' | 'rejected', by: string) =>
      update((s) => {
        const ops = decideApproval(s.ops ?? EMPTY_OPS, id, decision, by, new Date().toISOString());
        const req = ops.approvals.find((a) => a.id === id);
        const applied = req?.kind === 'rule_change' && req.status === 'approved' && req.decidedBy === by && req.patch;
        return { ...s, ops, settings: applied ? { ...s.settings, ...req.patch } : s.settings };
      }),
    resetWorkflow: () => update((s) => ({ ...s, ops: EMPTY_OPS })),
    loadUpload: (name: string, recs: InventoryRecord[]) =>
      update((s) => ({ ...s, dataSource: 'upload', uploadName: name, records: recs, ops: EMPTY_OPS })),
    resetDemoData: () => update((s) => ({ ...s, dataSource: 'demo', uploadName: undefined, records: undefined, ops: EMPTY_OPS })),
    resetAssumptions: (by = 'system') =>
      update((s) => ({ ...s, assumptions: defaultAssumptions(), settings: DEFAULT_SETTINGS, ops: log(s.ops ?? EMPTY_OPS, { userId: by, action: 'control_changed', target: 'Settings', detail: 'Reset all assumptions and settings to defaults.' }, new Date().toISOString()) })),
  };
}

export type AppState = ReturnType<typeof useAppState>;
