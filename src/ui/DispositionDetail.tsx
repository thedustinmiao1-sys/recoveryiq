import { useEffect, useRef } from 'react';
import { CHANNEL_LABELS } from '../engine/channels';
import type { InventoryRecord, RecordResult } from '../engine/types';
import { AGE_BAND_LABELS, ageBandFor } from '../engine/types';
import { fmtInt, fmtMoney, fmtSignedMoney } from './format';
import { categoryLabel } from '../data/synthetic';
import { Flags } from './Flags';
import { BASELINE_LABELS, STATUS_LABELS } from './labels';

interface Props {
  record: InventoryRecord;
  result: RecordResult;
  onClose: () => void;
}

export function DispositionDetail({ record, result, onClose }: Props) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const evals = [...result.evaluations].sort((a, b) => {
    const ea = a.status === 'eligible' ? 0 : 1;
    const eb = b.status === 'eligible' ? 0 : 1;
    return ea - eb || (b.netTotalCents ?? -Infinity) - (a.netTotalCents ?? -Infinity);
  });

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-labelledby="detail-title" onClick={(e) => e.stopPropagation()}>
        <header className="drawer-head">
          <div>
            <div className="muted small mono">{record.recordId} · {record.sku}</div>
            <h2 id="detail-title">{record.productName}</h2>
          </div>
          <button ref={closeRef} className="btn ghost" onClick={onClose} aria-label="Close detail">Close</button>
        </header>

        <dl className="facts">
          <div><dt>Category</dt><dd>{categoryLabel(record.category)}</dd></div>
          <div><dt>Location</dt><dd><span className="mono">{record.locationId}</span>{record.region ? ` · ${record.region}` : ''}{record.homeWarehouse && record.homeWarehouse !== record.locationId ? ` · ships to ${record.homeWarehouse}` : ''}</dd></div>
          <div><dt>Quantity</dt><dd>{fmtInt(record.quantity)}</dd></div>
          <div><dt>Unit cost</dt><dd>{fmtMoney(record.unitCostCents, true)}</dd></div>
          <div><dt>Original retail</dt><dd>{fmtMoney(record.originalRetailCents, true)}</dd></div>
          <div><dt>Age</dt><dd>{fmtInt(record.ageDays)} days ({AGE_BAND_LABELS[ageBandFor(record.ageDays)]})</dd></div>
          <div><dt>Condition</dt><dd>{record.condition.replace('_', ' ')}</dd></div>
          <div><dt>Current channel</dt><dd>{record.currentChannel ? CHANNEL_LABELS[record.currentChannel] : 'Not recorded'}{record.currentDestination ? ` → ${record.currentDestination}` : ''}</dd></div>
          {record.notes && <div className="wide"><dt>Notes</dt><dd>{record.notes}</dd></div>}
        </dl>

        <section className="recommendation">
          <div className="rec-main">
            <div className="kpi-label">Recommendation</div>
            <div className="rec-channel">{result.recommendedChannel ? CHANNEL_LABELS[result.recommendedChannel] : 'Manual review'}</div>
            <p>{result.explanation}</p>
            <Flags flags={result.flags} />
          </div>
          <dl className="rec-numbers">
            <div><dt>Baseline</dt><dd>{fmtMoney(result.baselineTotalCents)}</dd><dd className="muted small">{BASELINE_LABELS[result.baselineStatus]}</dd></div>
            <div><dt>Optimized</dt><dd>{fmtMoney(result.optimizedTotalCents)}</dd></div>
            <div><dt>Uplift</dt><dd className="strong">{fmtSignedMoney(result.upliftCents)}</dd></div>
          </dl>
        </section>

        <h3>All channels compared</h3>
        <p className="muted small">Per-unit values. Net = p × sale price + (1 − p) × fallback − costs. Costs include store ↔ warehouse freight when the channel is executed somewhere else. Lot total = net × {fmtInt(record.quantity)} units.</p>
        <div className="table-wrap">
          <table className="table compact">
            <thead>
              <tr>
                <th>Channel</th><th>Status</th><th className="num">p(sale)</th><th className="num">Sale price</th>
                <th className="num">Fallback</th><th className="num">Costs</th><th className="num">of which freight</th><th className="num">Net / unit</th><th className="num">Lot total</th>
              </tr>
            </thead>
            <tbody>
              {evals.map((e) => {
                const c = e.components;
                const winner = e.channelId === result.recommendedChannel;
                const isCurrent = e.channelId === record.currentChannel;
                return (
                  <tr key={e.channelId} className={`${winner ? 'winner' : ''} ${e.status !== 'eligible' ? 'excluded' : ''}`}>
                    <td>
                      <div className="strong">{CHANNEL_LABELS[e.channelId]}</div>
                      <div className="small muted">
                        {winner && <span className="tag">Recommended</span>} {isCurrent && <span className="tag outline">Current</span>}
                      </div>
                    </td>
                    <td>
                      <div>{STATUS_LABELS[e.status]}</div>
                      {e.status !== 'eligible' && <div className="small muted">{e.reason}</div>}
                      {e.assumptionSource && <div className="small muted">Uses: {e.assumptionSource}</div>}
                    </td>
                    <td className="num">{c ? `${Math.round(c.probabilityOfSale * 100)}%` : '—'}</td>
                    <td className="num">{c ? fmtMoney(c.salePriceCents, true) : '—'}</td>
                    <td className="num">{c ? fmtMoney(c.fallbackNetCents, true) : '—'}</td>
                    <td className="num">{c ? fmtMoney(c.totalCostCents, true) : '—'}</td>
                    <td className="num">{c ? (c.networkFreightCents ? fmtMoney(c.networkFreightCents, true) : '—') : '—'}</td>
                    <td className="num">{e.netPerUnitCents !== undefined ? fmtMoney(e.netPerUnitCents, true) : '—'}</td>
                    <td className="num strong">{e.status === 'eligible' ? fmtMoney(e.netTotalCents) : <span className="muted">{e.netTotalCents !== undefined ? `(${fmtMoney(e.netTotalCents)})` : '—'}</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="muted small">Values in parentheses belong to excluded channels and are shown for reference only. Recommendations are advisory.</p>
      </aside>
    </div>
  );
}
