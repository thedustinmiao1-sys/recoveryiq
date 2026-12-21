import { useState } from 'react';
import { CHANNEL_SHORT } from '../engine/channels';
import { categoryLabel } from '../data/synthetic';
import { USER_BY_ID } from '../ops/model';
import { sodBlock, type ApprovalRequest } from '../ops/state';
import { Kpi } from './components';
import { useWs } from './ctx';
import { fmtInt, fmtMoney, fmtSignedMoney } from './format';
import { ReadOnlyNote } from './ReadOnly';

const KIND: Record<ApprovalRequest['kind'], string> = { store_route: 'Store route change', send_back: 'Send-back to store', rule_change: 'Rule change' };
type Tab = 'pending' | 'approved' | 'rejected';

export function Approvals() {
  const ws = useWs();
  const { app } = ws;
  const all = app.ops.approvals;
  const [tab, setTab] = useState<Tab>('pending');
  const shown = all.filter((a) => a.status === tab);
  const pending = all.filter((a) => a.status === 'pending');
  const sodBlocks = app.ops.audit.filter((e) => e.action === 'sod_blocked').length;

  return (
    <div className="stack">
      <section className="page-head">
        <div>
          <p className="eyebrow">Approvals</p>
          <h1>{fmtInt(pending.length)} requests waiting for a decision</h1>
          <p className="lede">
            High-value moves (lots worth {fmtMoney(app.settings.approvalLotRetailCents)}+ at retail) and rule changes need a second person.
            Nobody can approve their own request: try approving a rule change you proposed as the Director.
          </p>
        </div>
      </section>
      <ReadOnlyNote permission="approve" />
      <div className="kpis">
        <Kpi label="Waiting" value={fmtInt(pending.length)} sub={<span className="money-good">{fmtSignedMoney(pending.reduce((a, r) => a + r.stakeCents, 0))} at stake</span>} />
        <Kpi label="Approved" value={fmtInt(all.filter((a) => a.status === 'approved').length)} sub="Released to stores and DCs" />
        <Kpi label="Rejected" value={fmtInt(all.filter((a) => a.status === 'rejected').length)} sub="Standard route kept" />
        <Kpi label="Blocked by segregation of duties" value={fmtInt(sodBlocks)} sub="Attempts to approve your own request" />
      </div>
      <section className="card flush">
        <header className="card-head pad">
          <div className="seg" role="tablist" aria-label="Status">
            {(['pending', 'approved', 'rejected'] as Tab[]).map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
                {t === 'pending' ? 'Waiting' : t === 'approved' ? 'Approved' : 'Rejected'} <span className="count">{all.filter((a) => a.status === t).length}</span>
              </button>
            ))}
          </div>
        </header>
        {shown.length === 0 ? (
          <p className="empty">{all.length === 0 ? 'No requests yet. They appear when a store or DC moves a high-value lot, or the Director proposes a rule change.' : 'Nothing here.'}</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Request</th><th>What</th><th className="num">Lot retail</th><th className="num">At stake</th><th>Requested by</th><th className="num">Decision</th></tr></thead>
              <tbody>{shown.map((r) => <Row key={r.id} r={r} />)}</tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function Row({ r }: { r: ApprovalRequest }) {
  const ws = useWs();
  const { app } = ws;
  const i = ws.index.get(r.recordId);
  const rec = i === undefined ? null : app.records[i];
  const blocked = sodBlock(r, ws.user.id);
  const decide = (d: 'approved' | 'rejected') => app.decide(r.id, d, ws.user.id);
  return (
    <tr>
      <td><span className="mono">{r.id}</span><div className="muted small">{KIND[r.kind]}</div></td>
      <td>
        {r.kind === 'rule_change' ? <span>{r.summary}</span> : rec && (
          <><button className="btn link" onClick={() => ws.open(rec.recordId)}>{rec.productName}</button>
            <div className="muted small">{categoryLabel(rec.category)} · {rec.locationId} · to {CHANNEL_SHORT[r.channel]}</div></>
        )}
      </td>
      <td className="num">{r.kind === 'rule_change' ? '—' : fmtMoney(r.lotRetailCents)}</td>
      <td className="num money-good">{r.stakeCents ? fmtSignedMoney(r.stakeCents) : '—'}</td>
      <td>{USER_BY_ID.get(r.requestedBy)?.name}<div className="muted small">{USER_BY_ID.get(r.requestedBy)?.title} · {new Date(r.at).toLocaleString()}</div></td>
      <td className="num">
        {r.status === 'pending' ? (
          blocked && ws.allowed('approve') ? (
            <span className="row-actions"><span className="badge warn" title={blocked}>Your request</span>
              <button className="btn small ghost" onClick={() => decide('approved')}>Try to approve</button></span>
          ) : (
            <span className="row-actions">
              <button className="btn small primary" disabled={!ws.allowed('approve')} onClick={() => decide('approved')}>Approve</button>
              <button className="btn small ghost" disabled={!ws.allowed('approve')} onClick={() => decide('rejected')}>Reject</button>
            </span>
          )
        ) : <span className="muted small">{r.status === 'approved' ? 'Approved' : 'Rejected'} by {USER_BY_ID.get(r.decidedBy ?? '')?.name}</span>}
      </td>
    </tr>
  );
}
