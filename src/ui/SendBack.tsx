import { useMemo, useState } from 'react';
import { categoryLabel } from '../data/synthetic';
import { USER_BY_ID } from '../ops/model';
import { dcSnapshot, sendBackCandidates } from '../ops/selectors';
import { flagSendBack, shipSendBack, type SendBack as SB } from '../ops/state';
import { Kpi } from './components';
import { useWs } from './ctx';
import { downloadText, fmtInt, fmtMoney, fmtSignedMoney } from './format';
import { ReadOnlyNote } from './ReadOnly';

const STATUS: Record<SB['status'], [string, string]> = {
  pending_approval: ['Waiting approval', 'info'],
  approved: ['Ready to ship', 'good'],
  shipped: ['Shipped', 'neutral'],
  rejected: ['Rejected: liquidate', 'neutral'],
};

/** The send-back list: replaces the spreadsheet a DC keeps for items that should never have been liquidated. */
export function SendBack() {
  const ws = useWs();
  const { app, dc } = ws;
  const ops = app.ops;
  const snap = useMemo(() => dcSnapshot(dc, app.records, ws.baseInbound, ops), [dc, app.records, ws.baseInbound, ops]);
  const candidates = useMemo(() => sendBackCandidates(snap.onHand, app.results, app.records, ops), [snap.onHand, app.results, app.records, ops]);
  const list = Object.values(ops.sendBacks).filter((s) => app.records[ws.index.get(s.recordId)!]?.homeWarehouse === dc || app.records[ws.index.get(s.recordId)!]?.locationId === dc);
  const [showAll, setShowAll] = useState(false);
  const shownCands = showAll ? candidates : candidates.slice(0, 12);
  const shipped = list.filter((s) => s.status === 'shipped');

  const add = (i: number) => {
    const rec = app.records[i];
    const res = app.results[i];
    const lotRetail = rec.originalRetailCents * rec.quantity;
    app.act((s, at) => flagSendBack(s, { recordId: rec.recordId, toStore: rec.originStore ?? 'origin store', stakeCents: Math.max(0, res.upliftCents ?? 0), lotRetailCents: lotRetail, channel: res.recommendedChannel!, by: ws.user.id, needsApproval: lotRetail >= app.settings.approvalLotRetailCents }, at));
  };

  return (
    <div className="stack">
      <section className="page-head row">
        <div>
          <p className="eyebrow">Warehouse · send-back list</p>
          <h1>{fmtInt(candidates.length)} items at {dc} are worth more back in a store</h1>
          <p className="lede">Replaces the manual spreadsheet. RecoveryIQ suggests items whose resale value beats liquidation even after the full round trip. Lots above the approval threshold need the Director's sign-off before they ship.</p>
        </div>
        <label className="field"><span>Distribution center</span>
          <select value={dc} onChange={(e) => ws.setDc(e.target.value)}>{ws.dcs.map((d) => <option key={d}>{d}</option>)}</select></label>
      </section>
      <ReadOnlyNote permission="flag_sendback" />

      <div className="kpis">
        <Kpi label="Suggested by RecoveryIQ" value={fmtInt(candidates.length)} sub={<span className="money-good">{fmtSignedMoney(candidates.reduce((a, i) => a + Math.max(0, app.results[i].upliftCents ?? 0), 0))} if all go back</span>} />
        <Kpi label="On the list" value={fmtInt(list.filter((s) => s.status !== 'shipped').length)} sub={`${fmtInt(list.filter((s) => s.status === 'pending_approval').length)} waiting approval`} />
        <Kpi label="Shipped back" value={fmtInt(shipped.length)} sub={<span className="money-good">{fmtSignedMoney(shipped.reduce((a, s) => a + s.stakeCents, 0))} recovered vs liquidation</span>} />
        <Kpi label="Round-trip cost already spent" value={fmtMoney(candidates.reduce((a, i) => a + app.results[i].sendBackCostCents, 0))} tone="bad" sub="Avoidable if stores had decided correctly" />
      </div>

      <section className="card flush">
        <header className="card-head pad">
          <div><h3>Send-back list</h3><p className="muted small">Who flagged it, who approved it, and where it is now. Every change is in the audit trail.</p></div>
          <button className="btn ghost small" disabled={list.length === 0} onClick={() => void downloadText(`${dc}_send_back_list.csv`, listCsv(list, ws))}>Download</button>
        </header>
        {list.length === 0 ? <p className="empty">Nothing on the list yet. Add items from the suggestions below, or from receiving.</p> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Item</th><th>Back to</th><th className="num">Extra recovery</th><th>Flagged by</th><th>Status</th><th className="num" /></tr></thead>
              <tbody>
                {list.map((s) => {
                  const rec = app.records[ws.index.get(s.recordId)!];
                  const [label, tone] = STATUS[s.status];
                  return (
                    <tr key={s.recordId}>
                      <td><button className="btn link" onClick={() => ws.open(s.recordId)}>{rec.productName}</button><div className="muted small">{rec.sku} · {fmtInt(rec.quantity)} × {fmtMoney(rec.originalRetailCents)}</div></td>
                      <td className="mono">{s.toStore}</td>
                      <td className="num money-good">{fmtSignedMoney(s.stakeCents)}</td>
                      <td>{USER_BY_ID.get(s.flaggedBy)?.name}<div className="muted small">{new Date(s.at).toLocaleString()}</div></td>
                      <td><span className={`badge ${tone}`}>{label}</span></td>
                      <td className="num">{s.status === 'approved' && <button className="btn small primary" disabled={!ws.allowed('ship_sendback')} onClick={() => app.act((st, at) => shipSendBack(st, s.recordId, ws.user.id, at))}>Ship to store</button>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card flush">
        <header className="card-head pad">
          <div><h3>Suggested send-backs</h3><p className="muted small">On hand at {dc}, ranked by extra recovery after round-trip cost.</p></div>
          {candidates.length > 12 && <button className="btn link" onClick={() => setShowAll((v) => !v)}>{showAll ? 'Show top 12' : `Show all ${fmtInt(candidates.length)}`}</button>}
        </header>
        {candidates.length === 0 ? <p className="empty">No suggestions right now.</p> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Item</th><th>Came from</th><th className="num">Retail</th><th className="num">Units</th><th className="num">Round trip</th><th className="num">Extra recovery</th><th className="num" /></tr></thead>
              <tbody>
                {shownCands.map((i) => {
                  const rec = app.records[i];
                  const res = app.results[i];
                  const big = rec.originalRetailCents * rec.quantity >= app.settings.approvalLotRetailCents;
                  return (
                    <tr key={rec.recordId}>
                      <td><button className="btn link" onClick={() => ws.open(rec.recordId)}>{rec.productName}</button><div className="muted small">{categoryLabel(rec.category)} · {rec.condition.replace('_', ' ')}</div></td>
                      <td className="mono">{rec.originStore ?? '—'}</td>
                      <td className="num">{fmtMoney(rec.originalRetailCents)}{rec.originalRetailCents >= app.settings.highValueRetailCents && <div><span className="badge critical">High value</span></div>}</td>
                      <td className="num">{fmtInt(rec.quantity)}</td>
                      <td className="num money-bad">{fmtMoney(res.sendBackCostCents)}</td>
                      <td className="num money-good strong">{fmtSignedMoney(res.upliftCents)}</td>
                      <td className="num"><button className="btn small ghost" disabled={!ws.allowed('flag_sendback')} onClick={() => add(i)}>{big ? 'Add (needs approval)' : 'Add to list'}</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function listCsv(list: SB[], ws: ReturnType<typeof useWs>) {
  const cell = (v: string | number) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const rows = [['record_id', 'sku', 'description', 'units', 'back_to_store', 'extra_recovery', 'status', 'flagged_by', 'flagged_at']];
  for (const s of list) {
    const rec = ws.app.records[ws.index.get(s.recordId)!];
    rows.push([s.recordId, rec.sku, rec.productName, String(rec.quantity), s.toStore, (s.stakeCents / 100).toFixed(2), STATUS[s.status][0], USER_BY_ID.get(s.flaggedBy)?.name ?? s.flaggedBy, s.at]);
  }
  return rows.map((r) => r.map(cell).join(',')).join('\n') + '\n';
}
