import { useState } from 'react';
import { downloadText, fmtMoney, fmtSignedMoney } from '../ui/format';
import { cents, fmtDate, lotHash, plural, today, useDesk } from './ctx';
import { toCsv } from './importer';
import { EXIT_LABEL, lotStatus } from './model';
import { Head, Seg } from './parts';
import { cannotApprove, personOf } from './people';
import { LEAVE, pct, rescueCost, rescueStatus } from './rescue';
import { approvalReason, approveRescue, lotCost, rejectRescue } from './state';

export function Approvals() {
  const { state, items, act, go } = useDesk();
  const [tab, setTab] = useState<'waiting' | 'record'>('waiting');
  const [turning, setTurning] = useState<string | null>(null);
  const [why, setWhy] = useState(LEAVE[0]);
  const lots = state.lots.filter((l) => lotStatus(l) === 'pending'), rescues = state.rescues.filter((r) => rescueStatus(r) === 'pending');
  const n = lots.length + rescues.length;
  const log = [...state.log].reverse();
  const when = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  const csv = () => void downloadText('decision_record.csv', toCsv([['time', 'person', 'title', 'what'], ...state.log.map((e) => [e.at, personOf(e.by).name, personOf(e.by).title, e.text])]));
  return <>
    <Head title={n ? `${plural(n, 'decision needs', 'decisions need')} a second person` : 'Nothing is waiting for approval'} actions={tab === 'record' && log.length > 0 && <button className="btn" onClick={csv}>Download record</button>}>
      Goods that cost {fmtMoney(state.approvalCents)} or more, and any choice that passes over the best exit, wait here. Nobody can approve their own request. Switch who you are at the top right to try both sides.
    </Head>
    <Seg label="View" value={tab} options={[['waiting', `Waiting (${n})`], ['record', `Decision record (${log.length})`]] as const} onChange={setTab} />
    {tab === 'waiting' ? n === 0 ? <p className="card empty">Requests appear here when someone sends a lot or a rescue for approval.</p> : <section className="lots">
      {lots.map((l) => { const d = l.proposal!, cost = lotCost(l, items); return <article key={l.id} className="card ap">
        <span><b>{l.name}</b><small>{l.id}, cost {fmtMoney(cost)}. {personOf(d.by).name} asked on {fmtDate(d.on)}, because {approvalReason(state, cost, d.followedBest) || 'it was over the limit then'}.</small></span>
        <span>{EXIT_LABEL[d.exit]}{d.buyer ? `, ${d.buyer}` : ''}<small>{d.followedBest ? 'Keeps the most' : `Not the best exit: ${d.reason.toLowerCase()}`}</small></span>
        <span className="num"><b>{fmtMoney(d.estKeepCents)}</b><small>{cents(cost ? d.estKeepCents / cost : null)} per dollar, usually {cents(d.startRate)}</small></span>
        <button className="btn primary" onClick={() => go(lotHash(l.id))}>Review lot</button></article>; })}
      {rescues.map((r) => { const no = cannotApprove(state.userId, r.by); return <article key={r.id} className="card ap">
        <span><b>{r.item.name}, back to stores</b><small>{r.id}, {plural(r.units, 'unit')}, cost {fmtMoney(rescueCost(r))}. {personOf(r.by).name} asked on {fmtDate(r.on)}.</small></span>
        <span>Pays off if {pct(r.breakEven)} sell<small>Assumed: {pct(r.chance)}</small></span>
        <span className="num"><b>{fmtSignedMoney(r.keepCents - r.altCents)}</b><small>{fmtMoney(r.keepCents)} in stores, {fmtMoney(r.altCents)} if liquidated</small></span>
        {no ? <small className="ap-no">{no}</small> : turning === r.id ? <span className="ap-turn"><select aria-label="Why turn it down" value={why} onChange={(e) => setWhy(e.target.value)}>{LEAVE.map((x) => <option key={x}>{x}</option>)}</select>
          <button className="btn" onClick={() => { act((s) => rejectRescue(s, r.id, why), `${r.item.name} stays in liquidation`, `Turned down sending ${r.item.name} back to stores: ${why.toLowerCase()}`); setTurning(null); }}>Turn down</button><button className="link" onClick={() => setTurning(null)}>Cancel</button></span>
          : <span className="actions"><button className="btn primary" onClick={() => act((s) => approveRescue(s, r.id, today()), `${r.item.name} approved to go back to stores`, `Approved sending ${r.units} of ${r.item.name} back to stores`)}>Approve</button><button className="btn" onClick={() => setTurning(r.id)}>Turn down</button></span>}
      </article>; })}
    </section> : <section className="card flush">{log.length ? <div className="scroll tall"><table><thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead>
      <tbody>{log.slice(0, 300).map((e, k) => <tr key={log.length - k}><td>{when(e.at)}</td><td>{personOf(e.by).name}<small>{personOf(e.by).title}</small></td><td>{e.text}</td></tr>)}</tbody></table></div> : <p className="empty">Nothing recorded yet.</p>}
      <p className="fine source-note">In this demo the record is kept in your browser and could be edited there. A real pilot needs it on a server, with logins.</p></section>}
  </>;
}
