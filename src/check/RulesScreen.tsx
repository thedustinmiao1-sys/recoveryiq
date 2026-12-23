import { useState } from 'react';
import { fmtMoney } from '../ui/format';
import { useCheck } from './ctx';
import { DEFAULT_CHECK_SETTINGS, type CheckSettings } from './engine';
import { plannedTotals } from './metrics';
import { DESTINATIONS } from './data';

type Kind = 'money' | 'pct' | 'number';
const GROUPS: { title: string; note: string; rows: [keyof CheckSettings, string, Kind][] }[] = [
  { title: 'When to act', note: 'Higher minimums mean fewer pulls and less wasted effort.', rows: [
    ['minGainCents', 'Extra net per unit needed to pull an item', 'money'], ['openCartonCents', 'Labor to open and check one carton', 'money'], ['sortedLotMin', 'Units needed to sell a sorted lot', 'number']] },
  { title: 'What lots pay', note: 'If mixed-lot buyers already pay for what is inside, most of the gain disappears. Ask about this first.', rows: [
    ['mixedFlatCents', 'Mixed lot, flat amount per unit', 'money'], ['mixedPctRetail', 'Mixed lot, plus this share of original retail', 'pct'], ['sortedPctRetail', 'Sorted lot, share of original retail', 'pct'], ['untaggedFactor', 'Value kept when tags are missing', 'pct'], ['damagedFactor', 'Value kept when damaged', 'pct']] },
  { title: 'Selling it in a store', note: 'No public evidence shows these items sell after a move, so the chances start low.', rows: [
    ['outletPctRetail', 'Outlet price, share of original retail', 'pct'], ['storePctTicket', 'Regular store price, share of last ticket', 'pct'], ['outletRepeat', 'Chance to sell at an outlet with demand', 'pct'], ['storeRepeat', 'Chance to sell at a regular store with demand', 'pct'], ['sizeBoost', 'Multiplier when it fills a missing size', 'number'], ['windowWeeks', 'Weeks allowed to sell', 'number']] },
  { title: 'Costs per unit', note: 'Labor and freight for each step.', rows: [
    ['loadCents', 'Loading a mixed lot', 'money'], ['pullCents', 'Pulling an item out', 'money'], ['sortCents', 'Sorting and item list', 'money'], ['storageCents', 'Storage until a sorted lot sells', 'money'], ['returnFreightCents', 'Freight back to a store', 'money'], ['storeHandlingCents', 'Store receiving and re-ticketing', 'money'], ['sellingCents', 'Selling cost in a store', 'money'], ['unsoldTripCents', 'Bringing an unsold unit back', 'money']] },
];
const show = (v: number, k: Kind) => (k === 'money' ? (v / 100).toFixed(2) : k === 'pct' ? String(Math.round(v * 1000) / 10) : String(v));
function parse(t: string, k: Kind, key: keyof CheckSettings): number | null {
  if (!/^\d+(\.\d+)?$/.test(t.trim())) return null;
  const n = Number(t);
  if (k === 'money') return n <= 1000 ? Math.round(n * 100) : null;
  if (k === 'pct') return n <= 100 ? n / 100 : null;
  if (key === 'sizeBoost') return n >= 1 && n <= 3 ? n : null;
  return Number.isInteger(n) && n >= 1 && n <= 1000 ? n : null;
}

export function RulesScreen() {
  const { state, update, cartons, startBook } = useCheck();
  const [label, setLabel] = useState('');
  const plan = plannedTotals(cartons, state.settings, DESTINATIONS, startBook);
  const changed = JSON.stringify(state.settings) !== JSON.stringify(DEFAULT_CHECK_SETTINGS);
  const text = label.trim();
  const dup = state.signs.some((s) => s.label.toLowerCase() === text.toLowerCase());
  return (
    <>
      <div className="lc-head"><div><h1>Rules and assumptions</h1><p className="lede">Every number is a placeholder to replace with what you learn in interviews. Changes apply right away to items nobody has decided yet.</p></div>
        <p className="lc-live" role="status">With these rules: <b>{plan.pulledUnits}</b> units pulled from <b>{plan.opened}</b> of {plan.cartons} cartons, <b>{fmtMoney(plan.gainCents)}</b> extra net</p></div>

      <section className="card">
        <h2>Signs that make someone stop</h2>
        <p className="muted">These are guesses to test. Staff tick them when they pull an item, and Results shows which ones paid off. They don't change the suggestion. Add your own.</p>
        <ul className="lc-signlist">{state.signs.map((s) => (
          <li key={s.id}><label className="lc-check"><input type="checkbox" id={`sign-${s.id}`} checked={s.on} onChange={(e) => update((st) => ({ ...st, signs: st.signs.map((x) => (x.id === s.id ? { ...x, on: e.target.checked } : x)) }))} /> {s.label}</label>
            <span className="muted">{s.auto ? 'ticked automatically' : <button className="btn link" onClick={() => update((st) => ({ ...st, signs: st.signs.filter((x) => x.id !== s.id) }))}>Remove</button>}</span></li>
        ))}</ul>
        <form className="lc-inline" onSubmit={(e) => { e.preventDefault(); if (text && !dup) { update((s) => ({ ...s, signs: [...s.signs, { id: `own-${Date.now()}`, label: text, auto: false, on: true }] })); setLabel(''); } }}>
          <label className="field grow">New sign<input id="new-sign" maxLength={60} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="For example: still in the current catalog" /></label>
          <button className="btn primary" disabled={!text || dup}>{dup && text ? 'Already listed' : 'Add sign'}</button>
        </form>
      </section>

      <div className="lc-rules">{GROUPS.map((g) => (
        <section className="card" key={g.title}><h2>{g.title}</h2><p className="muted">{g.note}</p>
          {g.rows.map(([k, l, kind]) => <Setting key={`${k}-${state.settings[k]}`} id={k} label={l} kind={kind} value={state.settings[k]} onSave={(v) => update((s) => ({ ...s, settings: { ...s.settings, [k]: v } }))} />)}
        </section>
      ))}</div>
      {changed && <button className="btn ghost big-btn lc-restore" onClick={() => update((s) => ({ ...s, settings: DEFAULT_CHECK_SETTINGS }))}>Restore the starting numbers</button>}
    </>
  );
}

function Setting({ id, label, kind, value, onSave }: { id: keyof CheckSettings; label: string; kind: Kind; value: number; onSave: (v: number) => void }) {
  const [t, setT] = useState(show(value, kind));
  const v = parse(t, kind, id);
  const commit = () => { if (v !== null && v !== value) onSave(v); };
  return (
    <label className="lc-setting"><span>{label}{v === null && <em role="alert">Enter a valid number</em>}</span>
      <span className="unit">{kind === 'money' && '$'}<input id={`set-${id}`} inputMode="decimal" value={t} aria-invalid={v === null} onChange={(e) => setT(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); }} />{kind === 'pct' && '%'}</span></label>
  );
}
