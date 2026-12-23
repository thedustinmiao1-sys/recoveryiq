import { useMemo, useState } from 'react';
import { fmtInt, fmtMoney, fmtSignedMoney } from '../ui/format';
import { fmtDate, plural, today, useDesk } from './ctx';
import { money } from './importer';
import { EXIT_TO, sum } from './model';
import { Head, Seg } from './parts';
import { personOf } from './people';
import { LEAVE, pct, rescueCost, rescueKept, rescueStatus, type Rescue as R, type RescueCall } from './rescue';
import { approvalReason, passItem, putBack, recordRescue, rescueItem, unpassItem } from './state';

type Tab = 'todo' | 'moving' | 'done' | 'rest';

export function RescueScreen() {
  const { state, calls, todo, share, act, go } = useDesk();
  const by = useMemo(() => ({ moving: state.rescues.filter((r) => rescueStatus(r) !== 'done').reverse(), done: state.rescues.filter((r) => rescueStatus(r) === 'done').reverse() }), [state.rescues]);
  const rest = useMemo(() => calls.filter((c) => !todo.includes(c)), [calls, todo]);
  const [tab, setTab] = useState<Tab>(todo.length || !by.moving.length ? 'todo' : 'moving');
  const gain = sum(todo, (c) => c.gainCents);
  const unchecked = calls.filter((c) => !c.checked).length;
  const sendAll = () => act((s) => todo.reduce((t, c) => rescueItem(t, c.item.id, c, today()), s), `${plural(todo.length, 'item')} marked to go back to stores`);
  const count = { todo: todo.length, moving: by.moving.length, done: by.done.length, rest: rest.length };
  const title = todo.length ? `${plural(todo.length, 'item')} could keep ${fmtMoney(gain)} more in stores` : calls.length && unchecked === calls.length ? 'These goods could not be checked' : 'Nothing left to rescue';

  return <>
    <Head title={title} actions={todo.length > 1 && <button className="btn primary" onClick={sendAll}>Send all {todo.length} back</button>}>
      {todo.length ? 'Other stores still sell these, so check them before they go into a lot. The trip back and the units that may not sell are already counted.' : unchecked && unchecked === calls.length ? 'The check needs today’s store price, units sold in the last 8 weeks and units still in stores. Add those columns and upload the goods again.' : 'The other goods keep more in liquidation. You can go on to lots.'}
    </Head>
    <Seg label="Rescue status" value={tab} options={([['todo', 'To decide'], ['moving', 'Going back'], ['done', 'Finished'], ['rest', 'Staying in liquidation']] as const).map(([t, l]) => [t, `${l} (${count[t]})`] as const)} onChange={setTab} />
    {tab === 'todo' && (todo.length ? <>
      <section className="rescues">{todo.map((c) => <Todo key={`${c.item.id}:${c.units}`} c={c} />)}</section>
      <p className="fine">{share.learnedFrom ? `${pct(share.share)} of units are assumed to sell, based on your ${share.learnedFrom} finished rescues.` : `The ${pct(share.share)} chance of selling is a placeholder until you finish ${state.assumptions.minHistory} rescues.`} <a href="#assumptions">Change the assumptions</a></p>
    </> : <p className="card empty">Nothing to decide. <button className="link" onClick={() => go('goods')}>Go to lots to build</button></p>)}
    {(tab === 'moving' || tab === 'done') && (by[tab].length ? <section className="rescues">{by[tab].map((r) => <Moving key={r.id + rescueStatus(r)} r={r} />)}</section> : <p className="card empty">Nothing here.</p>)}
    {tab === 'rest' && <section className="card flush"><div className="scroll tall"><table>
      <thead><tr><th>Item</th><th>Why it stays</th><th className="num">Units</th><th className="num">Store price</th><th className="num">Sold, 8 weeks</th><th className="num">In stores</th><th /></tr></thead>
      <tbody>{rest.map((c) => { const p = state.passed[c.item.id]; return <tr key={c.item.id}>
        <td><b>{c.item.name}</b><small>{c.item.brand}, {c.item.sku}</small></td><td>{c.worthIt ? `Your choice: ${p.toLowerCase()}` : c.why}</td><td className="num">{fmtInt(c.item.units)}</td>
        <td className="num">{c.item.priceCents === undefined ? 'n/a' : fmtMoney(c.item.priceCents, true)}</td><td className="num">{c.item.sold8w ?? 'n/a'}</td><td className="num">{c.item.storeStock ?? 'n/a'}</td>
        <td className="num">{c.worthIt && <button className="link" onClick={() => act((s) => unpassItem(s, c.item.id), `${c.item.name} is back on the rescue list`)}>Reconsider</button>}</td></tr>; })}</tbody>
    </table>{!rest.length && <p className="empty">No loose goods.</p>}</div></section>}
  </>;
}

function Bars({ keep, alt, exit }: { keep: number; alt: number; exit: R['altExit'] }) {
  const max = Math.max(1, keep, alt);
  const row = (l: string, v: number, cls: string) => <div className="vs"><span>{l}</span><span className="track"><i className={cls} style={{ width: `${(Math.max(0, v) / max) * 100}%` }} /></span><b>{fmtMoney(v)}</b></div>;
  return <div className="r-bars">{row('In stores', keep, 'act')}{row(exit ? `To ${EXIT_TO[exit].replace(/^an? /, '')}` : 'No exit', alt, 'start')}</div>;
}

function Todo({ c }: { c: RescueCall }) {
  const { state, act } = useDesk();
  const { item } = c;
  const [text, setText] = useState(String(c.units));
  const [leaving, setLeaving] = useState(false);
  const [why, setWhy] = useState(LEAVE[0]);
  const n = Number(text), ok = Number.isInteger(n) && n > 0 && n <= c.units;
  const k = ok ? n / c.units : 1;
  const x = { ...c, units: ok ? n : c.units, keepCents: Math.round(c.keepCents * k), altCents: Math.round(c.altCents * k) };
  const wait = approvalReason(state, x.units * item.unitCostCents, true);
  return <article className="card">
    <div><h2>{item.name}</h2><p className="hint">{item.brand}, {item.sku}. {fmtInt(item.units)} units at {item.location}.</p>
      <p>Stores sold {fmtInt(item.sold8w!)} in 8 weeks at {fmtMoney(item.priceCents!, true)} and have {fmtInt(item.storeStock!)} left, so they have room for {fmtInt(c.room)} more.</p></div>
    <div><Bars keep={x.keepCents} alt={x.altCents} exit={c.altExit} /><p className="hint">Pays off if at least {pct(c.breakEven)} sell. Assumed: {pct(c.chance)}.</p></div>
    <div className="r-act"><p className="good"><b>{fmtSignedMoney(x.keepCents - x.altCents)}</b></p>
      {leaving ? <><select aria-label={`Why leave ${item.name}`} value={why} onChange={(e) => setWhy(e.target.value)}>{LEAVE.map((l) => <option key={l}>{l}</option>)}</select>
        <button className="btn" onClick={() => act((s) => passItem(s, item.id, why), `${item.name} stays in liquidation`, `Left ${item.name} in liquidation against the check: ${why.toLowerCase()}`)}>Leave it</button><button className="link" onClick={() => setLeaving(false)}>Cancel</button></>
        : <><label className="r-units">Units <input aria-label={`Units of ${item.name} to send back`} aria-invalid={!ok} inputMode="numeric" value={text} onChange={(e) => setText(e.target.value)} /></label>
          <button className="btn primary" disabled={!ok} onClick={() => act((s) => rescueItem(s, item.id, x, today()), wait ? `${item.name} sent for approval` : `${item.name} is going back to stores`, `${wait ? 'Asked to send' : 'Sent'} ${x.units} of ${item.name} back to stores`)}>{wait ? 'Ask to send back' : 'Send back'}</button>
          <button className="link" onClick={() => setLeaving(true)}>Leave in liquidation</button>{!ok && <small className="error">1 to {c.units} units</small>}</>}
    </div>
  </article>;
}

const usd = (c: number) => (c / 100).toFixed(2).replace(/\.00$/, '');
function Moving({ r }: { r: R }) {
  const { state, act } = useDesk();
  const a = r.actual, status = rescueStatus(r);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [f, setF] = useState({ date: a?.date ?? today(), sold: a ? String(a.soldUnits) : '', sales: a ? usd(a.salesCents) : '', cost: a ? usd(a.costCents) : usd(r.units * state.assumptions.rescue.backUnitCents), left: a ? usd(a.leftoverCents) : '0' });
  const input = (k: keyof typeof f, l: string) => <label className="field">{l}<input id={`${r.id}-${k}`} inputMode="decimal" value={f[k]} onChange={(e) => { setF({ ...f, [k]: e.target.value }); setError(''); }} /></label>;
  const saveIt = (e: React.FormEvent) => {
    e.preventDefault();
    const sold = f.sold.trim() ? Number(f.sold) : NaN, [sales, cost, left] = [f.sales, f.cost, f.left].map((x) => money(x));
    if (!Number.isInteger(sold) || sold < 0 || sold > r.units) return setError(`Units sold must be a whole number from 0 to ${r.units}.`);
    if (sales === null || cost === null || [sales, cost, left ?? 0].some((x) => Number.isNaN(x) || x < 0)) return setError('Enter plain dollar amounts for store sales and costs.');
    if (!f.date || f.date > today()) return setError('Enter a date that is not in the future.');
    act((s) => recordRescue(s, r.id, { date: f.date, soldUnits: sold, salesCents: sales, costCents: cost, leftoverCents: left ?? 0 }), 'Rescue result recorded', `Recorded the result for ${r.item.name} (${r.id})`);
    setOpen(false);
  };
  const lift = a ? rescueKept(a) - r.altCents : r.keepCents - r.altCents;
  return <article className="card">
    <div><h2>{r.item.name}</h2><p className="hint">{r.id}. {plural(r.units, 'unit')}, cost {fmtMoney(rescueCost(r))}.</p>
      <p>{status === 'pending' ? `${personOf(r.by).name} asked on ${fmtDate(r.on)}. Waiting for approval.` : a ? `${fmtInt(a.soldUnits)} of ${fmtInt(r.units)} sold by ${fmtDate(a.date)}. It needed ${pct(r.breakEven)} to pay off and reached ${pct(a.soldUnits / r.units)}.` : `Approved by ${personOf(r.approvedBy!).name}, ${fmtDate(r.on)}. Record what the stores sold when the season ends.`}</p></div>
    <div><Bars keep={a ? rescueKept(a) : r.keepCents} alt={r.altCents} exit={r.altExit} /><p className="hint">{a ? 'In stores is actual. The liquidation figure stays an estimate, because that sale never happened.' : 'Both figures are estimates, saved when this was decided.'}</p></div>
    <div className="r-act"><p className={lift >= 0 ? 'good' : 'bad'}><b>{fmtSignedMoney(lift)}</b></p>
      {status === 'pending' ? <><a className="btn" href="#approvals">See approvals</a><button className="link" onClick={() => act((s) => putBack(s, r.id), `${r.item.name} is back in liquidation`)}>Cancel request</button></>
        : !open && <><button className={a ? 'btn' : 'btn primary'} onClick={() => setOpen(true)}>{a ? 'Edit result' : 'Record result'}</button>
          {a ? <button className="link" onClick={() => act((s) => recordRescue(s, r.id, null), 'Rescue result removed')}>Remove result</button> : <button className="link" onClick={() => act((s) => putBack(s, r.id), `${r.item.name} is back in liquidation`)}>Put back in liquidation</button>}</>}
    </div>
    {open && <form className="form full" onSubmit={saveIt}>
      <label className="field">Date<input id={`${r.id}-date`} type="date" max={today()} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
      {input('sold', `Units sold, of ${r.units}`)}{input('sales', 'Store sales, $')}{input('cost', 'Freight and store costs, $')}{input('left', 'What unsold units brought, $')}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions"><button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button><button className="btn primary">Save result</button></div>
    </form>}
  </article>;
}
