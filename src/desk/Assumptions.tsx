import { useState } from 'react';
import { fmtMoney } from '../ui/format';
import { plural, useDesk } from './ctx';
import { DEFAULT_ASSUMPTIONS, EXIT_LABEL, EXITS, type Assumptions as A, type ExitId, type ExitRule, type RescueRule } from './model';
import { Head } from './parts';
import { personOf } from './people';
import { BASIS_LABEL, SOURCES } from './sources';
import { setApprovalLimit } from './state';

const COLS: [keyof ExitRule, string, 'pct' | 'usd' | 'n'][] = [
  ['pricePct', 'Sale price, % of cost', 'pct'], ['feePct', 'Fee, % of sale', 'pct'], ['feeFixedCents', 'Fee per lot, $', 'usd'], ['freightFixedCents', 'Freight per shipment, $', 'usd'],
  ['freightUnitCents', 'Freight per unit, $', 'usd'], ['handlingUnitCents', 'Handling per unit, $', 'usd'], ['days', 'Days to get paid', 'n'],
];
const GENERAL: [Exclude<keyof A, 'exits' | 'rescue'>, string, string, number, number][] = [
  ['mixedDiscountPct', 'Discount for mixed categories, %', 'Taken off off-price and auction prices when a lot mixes categories.', 0, 90],
  ['wornPct', 'Shelf-worn value, %', 'Share of the new price a shelf-worn item brings.', 0, 100],
  ['damagedPct', 'Damaged value, %', 'Share of the new price a damaged item brings.', 0, 100],
  ['outletSpace', 'Outlet space, units', 'Units your outlets can take. Lots already on their way use it up.', 0, 1e7],
  ['minHistory', 'Past lots needed', 'Lots of a category in one exit before your own prices replace the placeholder.', 2, 50],
];

const RESCUE: [keyof RescueRule, string, string, number, number][] = [
  ['sellPct', 'Units that sell, %', 'Share of rescued units a store sells in time. Your own results replace it.', 0, 100],
  ['weeks', 'Weeks to sell', 'Sets how many units stores have room for, at their recent pace.', 1, 52],
  ['pricePct', 'Price they sell at, %', 'Share of today’s store price, after more markdowns.', 0, 100],
  ['backUnitCents', 'Cost to send one back, $', 'Pulling, freight, store receiving and selling.', 0, 1000],
  ['unsoldUnitCents', 'Extra trip if unsold, $', 'Bringing an unsold unit back to be liquidated.', 0, 1000],
  ['knockOnPct', 'Knock-on discount, %', 'Buyers pay less once the best pieces are gone. Added to the value given up.', 0, 100],
  ['minGainCents', 'Smallest gain per unit, $', 'Anything under this carries on to liquidation.', 0, 1000],
  ['minItemCents', 'Smallest gain per item, $', 'So nobody picks out a handful of units.', 0, 100000],
];

/** Keeps what is being typed local, and only saves a valid number. */
function Num({ id, label, value, min, max, whole, onSave }: { id: string; label: string; value: number; min: number; max: number; whole?: boolean; onSave: (n: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const n = Number(text);
  const bad = text !== null && (!text.trim() || !Number.isFinite(n) || n < min || n > max || (whole && !Number.isInteger(n)));
  return <><input id={id} inputMode="decimal" aria-label={label} aria-invalid={bad} value={text ?? String(value)} onFocus={(e) => e.target.select()} onChange={(e) => setText(e.target.value)}
    onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} onBlur={() => { if (text !== null && !bad && n !== value) onSave(n); if (!bad) setText(null); }} />
    {bad && <small className="error">{whole ? 'Whole number, ' : ''}{min} to {max}</small>}</>;
}

export function Assumptions() {
  const { state, desk, share, act } = useDesk();
  const a = state.assumptions;
  const set = (f: (x: A) => A, m = 'Assumption changed. Estimates for open lots are updated.', log?: string) => act((s) => ({ ...s, assumptions: f(s.assumptions) }), m, log);
  const changed = (label: string, from: number, to: number) => `Changed “${label}” from ${from} to ${to}`;
  const manager = personOf(state.userId).canApprove;
  const learned = [...desk.evidence].filter(([, h]) => h.lots >= a.minHistory).sort((x, y) => x[0].localeCompare(y[0]));
  return <>
    <Head title="What the estimates assume" actions={<button className="btn" disabled={a === DEFAULT_ASSUMPTIONS} onClick={() => set(() => DEFAULT_ASSUMPTIONS, 'Starting numbers restored')}>Restore starting numbers</button>}>
      Sale prices are still placeholders, because no reliable public figure for apparel or shoes was found. The auction fee and off-price freight are based on published figures. Replace all of them with your own. Sale prices from your past lots take over as soon as there are enough of them.
    </Head>
    <section className="card flush"><header><h2>Each exit</h2></header><div className="scroll"><table className="edit">
      <thead><tr><th>Exit</th>{COLS.map(([k, l]) => <th key={k} className="num">{l}</th>)}</tr></thead>
      <tbody>{EXITS.map((e: ExitId) => <tr key={e}><td><b>{EXIT_LABEL[e]}</b>{e === 'donation' && <small>Sale price means tax value</small>}</td>
        {COLS.map(([k, l, t]) => <td key={k} className="num"><Num id={`a-${e}-${k}`} label={`${EXIT_LABEL[e]}: ${l}`} value={t === 'usd' ? a.exits[e][k] / 100 : a.exits[e][k]} min={0} max={k === 'feePct' ? 99 : t === 'pct' ? 300 : t === 'n' ? 730 : 100000} whole={t === 'n'}
          onSave={(n) => set((x) => ({ ...x, exits: { ...x.exits, [e]: { ...x.exits[e], [k]: t === 'usd' ? Math.round(n * 100) : n } } }), undefined, changed(`${EXIT_LABEL[e]}: ${l}`, t === 'usd' ? a.exits[e][k] / 100 : a.exits[e][k], n))} /></td>)}</tr>)}</tbody>
    </table></div></section>
    <div className="two even">
      <section className="card"><header><h2>All lots</h2></header>
        <div className="general">{GENERAL.map(([k, l, h, min, max]) => <div key={k}><label htmlFor={`a-${k}`}><b>{l}</b><small>{h}</small></label><span><Num id={`a-${k}`} label={l} value={a[k]} min={min} max={max} whole={k === 'outletSpace' || k === 'minHistory'} onSave={(n) => set((x) => ({ ...x, [k]: n }), undefined, changed(l, a[k], n))} /></span></div>)}</div></section>
      <section className="card"><header><h2>Learned from your sales</h2></header>
        <p className="hint">These replace the placeholder sale price, and update when you record a result.</p>
        {learned.length ? <table><thead><tr><th>Category and exit</th><th className="num">Sale price, % of cost</th></tr></thead><tbody>{learned.map(([k, h]) => { const [c, e] = k.split('|'); return <tr key={k}><td><span className="cap">{c}</span>, {EXIT_LABEL[e as ExitId].toLowerCase()}<small>{plural(h.lots, 'lot')}</small></td><td className="num">{(h.pct * 100).toFixed(1)}%</td></tr>; })}</tbody></table> : <p className="empty">Nothing yet.</p>}
      </section>
    </div>
    <div className="two even">
      <section className="card"><header><h2>Rescue</h2></header><p className="hint">All guesses, with no public source.{share.learnedFrom > 0 && ` Your ${share.learnedFrom} finished rescues sold ${Math.round(share.share * 100)}% of units, and that is used instead of the first number.`}</p>
        <div className="general">{RESCUE.map(([k, l, h, min, max]) => { const usd = k.endsWith('Cents'), v = usd ? a.rescue[k] / 100 : a.rescue[k]; return <div key={k}><label htmlFor={`a-r-${k}`}><b>{l}</b><small>{h}</small></label><span><Num id={`a-r-${k}`} label={l} value={v} min={min} max={max} whole={k === 'weeks'} onSave={(n) => set((x) => ({ ...x, rescue: { ...x.rescue, [k]: usd ? Math.round(n * 100) : n } }), 'Assumption changed. The rescue check is updated.', changed(l, v, n))} /></span></div>; })}</div></section>
      <section className="card"><header><h2>Approvals</h2></header>
        <div className="general"><div><label htmlFor="a-limit"><b>Second person needed from, $ of cost</b><small>{manager ? 'Applies to lots and rescues sent from now on. 0 means always.' : 'Only the recovery manager or finance director can change this.'}</small></label><span>{manager
          ? <Num id="a-limit" label="Approval limit" value={state.approvalCents / 100} min={0} max={1e8} onSave={(n) => act((s) => setApprovalLimit(s, Math.round(n * 100)), 'Approval limit changed', changed('Approval limit, $', state.approvalCents / 100, n))} /> : <b>{fmtMoney(state.approvalCents)}</b>}</span></div></div></section>
    </div>
    <section className="card flush"><header><h2>Where the starting numbers come from</h2></header><div className="scroll"><table className="sources">
      <thead><tr><th>Number</th><th>Basis</th><th>What was found</th></tr></thead>
      <tbody>{SOURCES.map((s) => <tr key={s.what}><td><b>{s.what}</b><small>{s.value}</small></td><td>{BASIS_LABEL[s.basis]}</td>
        <td>{s.note}{s.links.length > 0 && <small>{s.links.map((l, k) => <span key={l.url}>{k > 0 && ', '}<a href={l.url} target="_blank" rel="noreferrer">{l.label}</a></span>)}</small>}</td></tr>)}</tbody>
    </table></div><p className="fine source-note">Checked December 23, 2026. This describes the starting numbers, not any you have changed.</p></section>
  </>;
}
