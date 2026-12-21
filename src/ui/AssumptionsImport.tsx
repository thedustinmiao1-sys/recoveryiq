import { useMemo, useRef, useState, type ReactNode } from 'react';
import { CHANNEL_LABELS, CHANNEL_ORDER, CHANNEL_SHORT } from '../engine/channels';
import { findAssumption, indexAssumptions } from '../engine/recovery';
import type { AgeBand, ChannelAssumption, ChannelId, Condition, EngineSettings, ValueBasis } from '../engine/types';
import { categoryLabel } from '../data/synthetic';
import { AGE_BANDS, AGE_BAND_LABELS, CONDITIONS } from '../engine/types';
import { checkAssumptionValue, removeAssumption, upsertAssumption, type NumericField } from '../data/assumptionRules';
import { parseInventoryCsv, recordsToCsv, type ValidationResult } from '../data/validate';
import type { AppState } from '../state/useAppState';
import { downloadText, fmtInt } from './format';

/** Data import, thresholds and the assumption table. Rendered inside Controls. */
export function AssumptionsImport({ app, beforeEditor }: { app: AppState; beforeEditor?: ReactNode }) {
  return (
    <>
      <SettingsPanel app={app} />
      {beforeEditor}
      <AssumptionEditor app={app} />
      <ImportPanel app={app} />
    </>
  );
}

/* ---------- Import ---------- */

async function downloadTemplate() {
  const res = await fetch(`${import.meta.env.BASE_URL}inventory_template.csv`);
  await downloadText('inventory_template.csv', await res.text());
}

function ImportPanel({ app }: { app: AppState }) {
  const [report, setReport] = useState<(ValidationResult & { name: string }) | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const onFile = async (file: File) => {
    const text = await file.text();
    setReport({ ...parseInventoryCsv(text), name: file.name });
  };

  return (
    <section className="card">
      <header className="card-head">
        <h3>Inventory data</h3>
        <span className="muted">
          Using: {app.dataSource === 'demo' ? 'synthetic demo dataset' : `uploaded file "${app.uploadName}"`} ({fmtInt(app.records.length)} lots)
        </span>
      </header>
      {app.storageWarning && <p className="alert warn">{app.storageWarning}</p>}
      <div className="actions">
        <label className="btn primary">
          Upload inventory CSV
          <input ref={fileRef} type="file" accept=".csv,text/csv" className="visually-hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); e.target.value = ''; }} />
        </label>
        <button className="btn ghost" onClick={() => void downloadTemplate()}>Download CSV template</button>
        <button className="btn ghost" onClick={() => void downloadText('recoveryiq_inventory.csv', recordsToCsv(app.records))}>Download current inventory</button>
        <button className="btn ghost" disabled={app.dataSource === 'demo'} onClick={() => { app.resetDemoData(); setReport(null); }}>Reset to demo data</button>
      </div>

      {report && (
        <div className="report" aria-live="polite">
          <h4>Validation report: {report.name}</h4>
          <p>
            {fmtInt(report.totalRows)} rows read · <strong>{fmtInt(report.records.length)} valid</strong> ·{' '}
            <span className={report.errors.length ? 'text-critical' : undefined}>{fmtInt(report.errors.length)} problems</span>
            {report.warnings.length > 0 && <> · {fmtInt(report.warnings.length)} imported with warnings</>}
          </p>
          {report.warnings.length > 0 && (
            <details className="report-more">
              <summary>{fmtInt(report.warnings.length)} rows imported with a warning (they are flagged in every view)</summary>
              <div className="table-wrap short">
                <table className="table compact">
                  <thead><tr><th className="num">Line</th><th>Record</th><th>Field</th><th>Warning</th></tr></thead>
                  <tbody>
                    {report.warnings.slice(0, 200).map((e, i) => (
                      <tr key={i}><td className="num">{e.line || '—'}</td><td className="mono">{e.recordId ?? '—'}</td><td className="mono">{e.field ?? '—'}</td><td>{e.message}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
          {report.vendorMerges.length > 0 && (
            <details className="report-more">
              <summary>{fmtInt(report.vendorMerges.length)} vendor names cleaned up so the same vendor is counted once</summary>
              <div className="table-wrap short">
                <table className="table compact">
                  <thead><tr><th>Vendor</th><th>Spellings found in the file</th></tr></thead>
                  <tbody>
                    {report.vendorMerges.map((m) => <tr key={m.vendor}><td className="strong">{m.vendor}</td><td className="muted">{m.variants.join(' · ')}</td></tr>)}
                  </tbody>
                </table>
              </div>
            </details>
          )}
          {report.errors.length > 0 && (
            <div className="table-wrap short">
              <table className="table compact">
                <thead><tr><th className="num">Line</th><th>Record</th><th>Field</th><th>Problem</th></tr></thead>
                <tbody>
                  {report.errors.slice(0, 200).map((e, i) => (
                    <tr key={i}><td className="num">{e.line || '—'}</td><td className="mono">{e.recordId ?? '—'}</td><td className="mono">{e.field ?? '—'}</td><td>{e.message}</td></tr>
                  ))}
                </tbody>
              </table>
              {report.errors.length > 200 && <p className="muted small">Showing the first 200 problems.</p>}
            </div>
          )}
          <div className="actions">
            <button className="btn primary" disabled={report.records.length === 0}
              onClick={() => { app.loadUpload(report.name, report.records); setReport(null); }}>
              Load {fmtInt(report.records.length)} valid lots
            </button>
            {report.errors.length > 0 && report.records.length > 0 && (
              <span className="muted small">Rows with problems will be skipped. Fix them in the file and re-upload to include them.</span>
            )}
            <button className="btn ghost" onClick={() => setReport(null)}>Discard</button>
          </div>
        </div>
      )}
    </section>
  );
}

/* ---------- Settings ---------- */

type NumericSettingKey = { [K in keyof EngineSettings]: EngineSettings[K] extends number ? K : never }[keyof EngineSettings];

const SETTING_FIELDS: { key: NumericSettingKey; label: string; help: string }[] = [
  { key: 'highValueRetailCents', label: 'High-value threshold, retail per unit ($)', help: 'Items at or above this are flagged when headed for a mixed lot.' },
  { key: 'approvalLotRetailCents', label: 'Approval needed above, lot retail ($)', help: 'Moving a lot worth this much needs a second person. Rule change: needs approval.' },
  { key: 'materialUpliftThresholdCents', label: 'Material uplift per lot ($)', help: 'Lots whose recommendation beats the standard route by at least this are flagged.' },
  { key: 'storeToWarehouseCents', label: 'Outbound freight, store to DC ($/unit)', help: 'Default when a lot has no freight of its own.' },
  { key: 'dcReceivingCents', label: 'DC receiving and processing ($/unit)', help: 'Scanning, sorting and lot-building labor.' },
  { key: 'dcStorageCents', label: 'DC storage ($/unit)', help: 'Holding cost while the lot waits for sale.' },
  { key: 'warehouseToStoreCents', label: 'Return freight, DC to store ($/unit)', help: 'Default when a lot has no freight of its own.' },
  { key: 'storeHandlingCents', label: 'Store handling on return ($/unit)', help: 'Receiving, re-ticketing and putaway at the store.' },
];

function SettingField({ app, field }: { app: AppState; field: (typeof SETTING_FIELDS)[number] }) {
  const current = String(app.settings[field.key] / 100);
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? current;
  const value = Number(shown);
  const valid = shown.trim() !== '' && Number.isFinite(value) && value >= 0;
  return (
    <label className="field setting">
      <span>{field.label}</span>
      <input type="number" min={0} step={0.5} value={shown} aria-invalid={!valid}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { if (valid) app.setSettings({ ...app.settings, [field.key]: Math.round(value * 100) }); setDraft(null); }} />
      <span className={valid ? 'muted small' : 'text-critical small'}>{valid ? field.help : 'Enter a non-negative amount.'}</span>
    </label>
  );
}

function SettingsPanel({ app }: { app: AppState }) {
  return (
    <section className="card">
      <header className="card-head">
        <div><h3>Thresholds and round-trip cost</h3><p className="muted small">Costs apply to every screen as soon as you leave the field. The approval threshold becomes a proposal for a second person.</p></div>
        <button className="btn ghost" onClick={() => app.resetAssumptions()}>Reset all assumptions and settings</button>
      </header>
      <div className="settings-grid">
        {SETTING_FIELDS.map((f) => <SettingField key={f.key} app={app} field={f} />)}
      </div>
    </section>
  );
}

/* ---------- Assumption editor ---------- */

const NUM_COLS: { field: NumericField; label: string }[] = [
  { field: 'probabilityOfSale', label: 'p(sale)' },
  { field: 'salePrice', label: 'Sale price' },
  { field: 'fallbackNetValue', label: 'Fallback net' },
  { field: 'transportCents', label: 'Transport' },
  { field: 'handlingCents', label: 'Handling' },
  { field: 'sellingCents', label: 'Selling' },
  { field: 'otherCents', label: 'Other' },
];

/** Converts between stored values and what the user types. */
function toDisplay(a: ChannelAssumption, field: NumericField): string {
  const v = a[field];
  if (field === 'probabilityOfSale') return String(+(v * 100).toFixed(4));
  const basis = field === 'salePrice' ? a.salePriceBasis : field === 'fallbackNetValue' ? a.fallbackBasis : 'fixed';
  return basis === 'fixed' ? (v / 100).toFixed(2) : String(+(v * 100).toFixed(4));
}
function fromDisplay(a: ChannelAssumption, field: NumericField, text: string): number {
  const n = Number(text);
  if (text.trim() === '' || !Number.isFinite(n)) return NaN;
  if (field === 'probabilityOfSale') return n / 100;
  const basis = field === 'salePrice' ? a.salePriceBasis : field === 'fallbackNetValue' ? a.fallbackBasis : 'fixed';
  return basis === 'fixed' ? Math.round(n * 100) : n / 100;
}
const unit = (a: ChannelAssumption, field: NumericField) => {
  if (field === 'probabilityOfSale') return '%';
  const basis = field === 'salePrice' ? a.salePriceBasis : field === 'fallbackNetValue' ? a.fallbackBasis : 'fixed';
  return basis === 'fixed' ? '$' : basis === 'pct_retail' ? '% retail' : '% cost';
};

function NumberCell({ a, field, onCommit }: { a: ChannelAssumption; field: NumericField; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? toDisplay(a, field);
  const parsed = fromDisplay(a, field, shown);
  const error = draft === null ? null : checkAssumptionValue(a, field, parsed);
  return (
    <span className="cell-input">
      <input
        type="text" inputMode="decimal" value={shown} aria-invalid={!!error} title={error ?? undefined}
        aria-label={`${CHANNEL_LABELS[a.channelId]} ${field}`}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { if (draft !== null && !error) onCommit(parsed); if (!error) setDraft(null); }}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setDraft(null); }}
      />
      <span className="unit">{unit(a, field)}</span>
      {error && <span className="cell-error" role="alert">{error}</span>}
    </span>
  );
}

function AssumptionEditor({ app }: { app: AppState }) {
  const categories = useMemo(() => [...new Set(app.records.map((r) => r.category))].sort(), [app.records]);
  const [condition, setCondition] = useState<Condition>('new');
  const [band, setBand] = useState<AgeBand | '*' | 'all'>('all');
  const [category, setCategory] = useState<string>('all');
  const [adding, setAdding] = useState(false);

  const rows = app.assumptions
    .filter((a) => a.condition === condition && (band === 'all' || a.ageBand === band) && (category === 'all' || a.category === category))
    .sort((x, y) =>
      x.category.localeCompare(y.category) ||
      ['*', ...AGE_BANDS].indexOf(x.ageBand) - ['*', ...AGE_BANDS].indexOf(y.ageBand) ||
      CHANNEL_ORDER.indexOf(x.channelId) - CHANNEL_ORDER.indexOf(y.channelId));

  const update = (a: ChannelAssumption, patch: Partial<ChannelAssumption>) =>
    app.setAssumptions(upsertAssumption(app.assumptions, { ...a, ...patch }));

  return (
    <section className="card flush">
      <header className="card-head pad">
        <div>
          <h3>Channel assumptions</h3>
          <p className="muted small">
            Per-unit economics by category, condition and age. "All categories" and "any age" rows are defaults; a more specific row
            overrides them. Costs are incurred whether or not the unit sells. Fallback is the net value of unsold units and may be negative.
            Changes apply to every screen immediately.
          </p>
        </div>
        <button className="btn primary" onClick={() => setAdding(true)}>Add override</button>
      </header>
      <div className="filter-bar pad">
        <label className="field"><span>Condition</span>
          <select value={condition} onChange={(e) => setCondition(e.target.value as Condition)}>
            {CONDITIONS.map((c) => <option key={c} value={c}>{c.replace('_', ' ')}</option>)}
          </select>
        </label>
        <label className="field"><span>Category</span>
          <select value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="all">All rows</option>
            <option value="*">Defaults (all categories)</option>
            {categories.map((c) => <option key={c} value={c}>{categoryLabel(c)}</option>)}
          </select>
        </label>
        <label className="field"><span>Age band</span>
          <select value={band} onChange={(e) => setBand(e.target.value as AgeBand | '*' | 'all')}>
            <option value="all">All rows</option>
            <option value="*">Any age</option>
            {AGE_BANDS.map((b) => <option key={b} value={b}>{AGE_BAND_LABELS[b]}</option>)}
          </select>
        </label>
      </div>
      {adding && (
        <AddOverride app={app} categories={categories} defaultCondition={condition}
          onDone={(c) => { setAdding(false); if (c) setCondition(c); }} />
      )}
      {rows.length === 0 ? (
        <p className="empty">No assumption rows for this selection.</p>
      ) : (
        <div className="table-wrap">
          <table className="table compact assumptions">
            <thead>
              <tr>
                <th>Category</th><th>Age</th><th>Channel</th><th>Eligible</th>
                {NUM_COLS.map((c) => <th key={c.field} className="num">{c.label}</th>)}
                <th>Price basis</th><th />
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={`${a.category}|${a.ageBand}|${a.channelId}`} className={a.eligible ? undefined : 'excluded'}>
                  <td>{a.category === '*' ? <span className="muted">All</span> : categoryLabel(a.category)}</td>
                  <td>{a.ageBand === '*' ? <span className="muted">Any</span> : AGE_BAND_LABELS[a.ageBand]}</td>
                  <td className="strong">{CHANNEL_SHORT[a.channelId]}</td>
                  <td><input type="checkbox" checked={a.eligible} aria-label={`${CHANNEL_LABELS[a.channelId]} eligible`} onChange={(e) => update(a, { eligible: e.target.checked })} /></td>
                  {NUM_COLS.map((c) => (
                    <td key={c.field} className="num"><NumberCell a={a} field={c.field} onCommit={(v) => update(a, { [c.field]: v })} /></td>
                  ))}
                  <td>
                    <select value={a.salePriceBasis} aria-label="Sale price basis"
                      onChange={(e) => update(a, { salePriceBasis: e.target.value as ValueBasis, fallbackBasis: e.target.value as ValueBasis, salePrice: 0, fallbackNetValue: 0 })}>
                      <option value="fixed">$ per unit</option>
                      <option value="pct_retail">% of retail</option>
                      <option value="pct_cost">% of cost</option>
                    </select>
                  </td>
                  <td>
                    <button className="btn link danger" onClick={() => app.setAssumptions(removeAssumption(app.assumptions, a))}
                      aria-label={`Delete ${CHANNEL_LABELS[a.channelId]} row`}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function AddOverride({ app, categories, defaultCondition, onDone }: {
  app: AppState; categories: string[]; defaultCondition: Condition; onDone: (c?: Condition) => void;
}) {
  const [category, setCategory] = useState('*');
  const [condition, setCondition] = useState<Condition>(defaultCondition);
  const [band, setBand] = useState<AgeBand | '*'>('*');
  const [channel, setChannel] = useState<ChannelId>('store_clearance');
  const exists = app.assumptions.some((a) => a.category === category && a.condition === condition && a.ageBand === band && a.channelId === channel);

  const add = () => {
    // Start from whichever row would currently apply, so the override is an edit, not a blank.
    const probeAge = band === '*' ? 0 : { '0_90': 0, '91_180': 91, '181_365': 181, '366_plus': 366 }[band];
    const base = findAssumption(indexAssumptions(app.assumptions), { category, condition, ageDays: probeAge }, channel);
    const row: ChannelAssumption = base
      ? { ...base, category, condition, ageBand: band }
      : { category, condition, ageBand: band, channelId: channel, eligible: true, probabilityOfSale: 1, salePrice: 0, salePriceBasis: 'fixed', fallbackNetValue: 0, fallbackBasis: 'fixed', transportCents: 0, handlingCents: 0, sellingCents: 0, otherCents: 0 };
    app.setAssumptions(upsertAssumption(app.assumptions, row));
    onDone(condition);
  };

  return (
    <div className="add-row pad">
      <label className="field"><span>Category</span>
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="*">All categories</option>
          {categories.map((c) => <option key={c} value={c}>{categoryLabel(c)}</option>)}
        </select>
      </label>
      <label className="field"><span>Condition</span>
        <select value={condition} onChange={(e) => setCondition(e.target.value as Condition)}>
          {CONDITIONS.map((c) => <option key={c} value={c}>{c.replace('_', ' ')}</option>)}
        </select>
      </label>
      <label className="field"><span>Age band</span>
        <select value={band} onChange={(e) => setBand(e.target.value as AgeBand | '*')}>
          <option value="*">Any age</option>
          {AGE_BANDS.map((b) => <option key={b} value={b}>{AGE_BAND_LABELS[b]}</option>)}
        </select>
      </label>
      <label className="field"><span>Channel</span>
        <select value={channel} onChange={(e) => setChannel(e.target.value as ChannelId)}>
          {CHANNEL_ORDER.map((c) => <option key={c} value={c}>{CHANNEL_LABELS[c]}</option>)}
        </select>
      </label>
      <button className="btn primary" disabled={exists} onClick={add}>Add row</button>
      <button className="btn ghost" onClick={() => onDone()}>Cancel</button>
      {exists && <span className="muted small">That row already exists; edit it in the table.</span>}
    </div>
  );
}
