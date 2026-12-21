import { useMemo, useState } from 'react';
import { CHANNEL_SHORT } from '../engine/channels';
import type { EngineSettings, InventoryRecord, RecordResult } from '../engine/types';
import { BRAND_TIER_LABELS } from '../engine/types';
import { categoryLabel } from '../data/synthetic';
import { approvalState, shortReason, type ApprovalDecision, type Approvals as ApprovalMap, type ApprovalState } from '../state/daily';
import { Kpi } from './components';
import { fmtInt, fmtMoney, fmtSignedMoney } from './format';

interface Props {
  records: InventoryRecord[];
  results: RecordResult[];
  settings: EngineSettings;
  approvals: ApprovalMap;
  onDecide: (recordId: string, d: ApprovalDecision | null) => void;
  onOpen: (id: string) => void;
}

const TABS: { id: ApprovalState; label: string }[] = [
  { id: 'pending', label: 'Waiting' },
  { id: 'approved', label: 'Approved' },
  { id: 'rejected', label: 'Rejected' },
];

export function Approvals({ records, results, settings, approvals, onDecide, onOpen }: Props) {
  const [tab, setTab] = useState<ApprovalState>('pending');
  const rows = useMemo(() => {
    const out: { rec: InventoryRecord; res: RecordResult; state: ApprovalState }[] = [];
    records.forEach((rec, i) => {
      const state = approvalState(results[i], approvals);
      if (state !== 'not_needed') out.push({ rec, res: results[i], state });
    });
    return out.sort((a, b) => (b.res.upliftCents ?? 0) - (a.res.upliftCents ?? 0));
  }, [records, results, approvals]);

  const count = (st: ApprovalState) => rows.filter((r) => r.state === st);
  const pending = count('pending');
  const atStake = pending.reduce((a, r) => a + (r.res.upliftCents ?? 0), 0);
  const shown = count(tab);

  return (
    <div className="stack">
      <section className="page-head">
        <div>
          <p className="eyebrow">Approvals</p>
          <h1>{fmtInt(pending.length)} route changes waiting for you</h1>
          <p className="lede">
            Any recommendation that changes the route of a lot worth {fmtMoney(settings.approvalLotRetailCents)} or more at retail is held here.
            Store and warehouse teams see it as on hold until you decide. Rejecting keeps today's route. Change the threshold in Controls.
          </p>
        </div>
      </section>
      <div className="kpis">
        <Kpi label="Waiting" value={fmtInt(pending.length)} sub="Held in the daily views" />
        <Kpi label="Added recovery waiting on a decision" value={fmtSignedMoney(atStake)} sub="Modeled, versus today's route" />
        <Kpi label="Approved" value={fmtInt(count('approved').length)} sub="Released to stores and DCs" />
        <Kpi label="Rejected" value={fmtInt(count('rejected').length)} sub="Stay on today's route" />
      </div>
      <section className="card flush">
        <header className="card-head pad">
          <div className="seg" role="tablist" aria-label="Approval status">
            {TABS.map((t) => (
              <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>
                {t.label} <span className="count">{fmtInt(count(t.id).length)}</span>
              </button>
            ))}
          </div>
        </header>
        {shown.length === 0 ? <p className="empty">Nothing here.</p> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Lot</th><th>Where</th><th className="num">Lot retail</th><th>Route change</th><th className="num">Added</th><th>Why</th><th className="num">Decision</th></tr></thead>
              <tbody>
                {shown.map(({ rec, res, state }) => (
                  <tr key={rec.recordId}>
                    <td>
                      <button className="btn link" onClick={() => onOpen(rec.recordId)}>{rec.productName}</button>
                      <div className="muted small">{categoryLabel(rec.category)}{rec.brandTier ? ` · ${BRAND_TIER_LABELS[rec.brandTier]}` : ''} · {fmtInt(rec.quantity)} × {fmtMoney(rec.originalRetailCents)}</div>
                    </td>
                    <td><div className="mono">{rec.locationId}</div><div className="muted small">{rec.region}</div></td>
                    <td className="num">{fmtMoney(rec.originalRetailCents * rec.quantity)}</td>
                    <td>{rec.currentChannel ? CHANNEL_SHORT[rec.currentChannel] : 'Not recorded'} <span className="muted">→</span> <strong>{CHANNEL_SHORT[res.recommendedChannel!]}</strong></td>
                    <td className="num money-good">{fmtSignedMoney(res.upliftCents)}</td>
                    <td className="muted small reason">{shortReason(res)}</td>
                    <td className="num">
                      {state === 'pending' ? (
                        <span className="row-actions">
                          <button className="btn small primary" onClick={() => onDecide(rec.recordId, 'approved')}>Approve</button>
                          <button className="btn small ghost" onClick={() => onDecide(rec.recordId, 'rejected')}>Reject</button>
                        </span>
                      ) : (
                        <span className="row-actions"><span className={`badge ${state === 'approved' ? 'good' : 'neutral'}`}>{state === 'approved' ? 'Approved' : 'Rejected'}</span>
                          <button className="btn link" onClick={() => onDecide(rec.recordId, null)}>Undo</button></span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
