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
import type { ApprovalDecision, Approvals } from './daily';

// v3: department-store data (new departments, tier rules, approvals). Older saved data is ignored.
const STORAGE_KEY = 'recoveryiq.v3';

export interface Persisted {
  dataSource: 'demo' | 'upload';
  uploadName?: string;
  records?: InventoryRecord[]; // only stored for uploads; demo data is regenerated
  assumptions: ChannelAssumption[];
  settings: EngineSettings;
  /** VP decisions on lots flagged needs_approval, by record id. */
  approvals?: Approvals;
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

const EMPTY_APPROVALS: Approvals = {};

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
    approvals: state.approvals ?? EMPTY_APPROVALS,
    dataSource: state.dataSource,
    uploadName: state.uploadName,
    storageWarning,
    setAssumptions: (assumptions: ChannelAssumption[]) => update((s) => ({ ...s, assumptions })),
    setSettings: (settings: EngineSettings) => update((s) => ({ ...s, settings })),
    decide: (recordId: string, decision: ApprovalDecision | null) =>
      update((s) => {
        const approvals = { ...(s.approvals ?? {}) };
        if (decision) approvals[recordId] = decision;
        else delete approvals[recordId];
        return { ...s, approvals };
      }),
    loadUpload: (name: string, recs: InventoryRecord[]) =>
      update((s) => ({ ...s, dataSource: 'upload', uploadName: name, records: recs, approvals: {} })),
    resetDemoData: () => update((s) => ({ ...s, dataSource: 'demo', uploadName: undefined, records: undefined, approvals: {} })),
    resetAssumptions: () => update((s) => ({ ...s, assumptions: defaultAssumptions(), settings: DEFAULT_SETTINGS })),
  };
}

export type AppState = ReturnType<typeof useAppState>;
