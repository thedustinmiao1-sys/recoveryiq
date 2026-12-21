import { useMemo, useState } from 'react';
import { CHANNEL_SHORT } from '../engine/channels';
import { categoryLabel } from '../data/synthetic';
import type { InventoryRecord, RecordResult } from '../engine/types';
import { recommendationsToCsv } from '../data/export';
import { downloadText, fmtInt, fmtMoney, fmtSignedMoney } from './format';
import { Flags } from './Flags';

type SortKey = 'recordId' | 'category' | 'quantity' | 'cost' | 'ageDays' | 'baseline' | 'optimized' | 'uplift';
const PAGE = 50;

interface Props {
  records: InventoryRecord[];
  results: RecordResult[];
  onOpen: (recordId: string) => void;
}

const sortValue = (k: SortKey, rec: InventoryRecord, res: RecordResult): number | string => {
  switch (k) {
    case 'recordId': return rec.recordId;
    case 'category': return rec.category;
    case 'quantity': return rec.quantity;
    case 'cost': return rec.unitCostCents === null ? -1 : rec.quantity * rec.unitCostCents;
    case 'ageDays': return rec.ageDays;
    case 'baseline': return res.baselineTotalCents ?? Number.NEGATIVE_INFINITY;
    case 'optimized': return res.optimizedTotalCents ?? Number.NEGATIVE_INFINITY;
    case 'uplift': return res.upliftCents ?? Number.NEGATIVE_INFINITY;
  }
};

export function InventoryExplorer({ records, results, onOpen }: Props) {
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'uplift', dir: -1 });
  const [page, setPage] = useState(0);

  const order = useMemo(() => {
    const idx = records.map((_, i) => i);
    idx.sort((a, b) => {
      const va = sortValue(sort.key, records[a], results[a]);
      const vb = sortValue(sort.key, records[b], results[b]);
      const c = va < vb ? -1 : va > vb ? 1 : 0;
      return c * sort.dir || records[a].recordId.localeCompare(records[b].recordId);
    });
    return idx;
  }, [records, results, sort]);

  const pages = Math.max(1, Math.ceil(order.length / PAGE));
  const current = Math.min(page, pages - 1);
  const visible = order.slice(current * PAGE, current * PAGE + PAGE);

  const exportCsv = () => {
    void downloadText(
      'recoveryiq_recommendations.csv',
      recommendationsToCsv(order.map((i) => records[i]), order.map((i) => results[i])),
    );
  };

  const header = (key: SortKey, label: string, num = false) => (
    <th className={num ? 'num' : undefined} aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button
        className="sort"
        onClick={() => setSort((s) => ({ key, dir: s.key === key ? ((-s.dir) as 1 | -1) : num ? -1 : 1 }))}
      >
        {label}
        <span aria-hidden="true">{sort.key === key ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}</span>
      </button>
    </th>
  );

  return (
    <section className="card flush">
      <header className="card-head pad">
        <h3>{fmtInt(records.length)} lots</h3>
        <button className="btn primary" onClick={exportCsv} disabled={records.length === 0}>
          Export {fmtInt(records.length)} recommendations (CSV)
        </button>
      </header>
      {records.length === 0 ? (
        <p className="empty">No lots match these filters.</p>
      ) : (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  {header('recordId', 'Record')}
                  <th>Product</th>
                  {header('category', 'Category')}
                  <th>Location</th>
                  {header('quantity', 'Qty', true)}
                  {header('cost', 'Cost', true)}
                  {header('ageDays', 'Age (d)', true)}
                  <th>Condition</th>
                  <th>Today</th>
                  <th>Recommended</th>
                  {header('baseline', 'Baseline', true)}
                  {header('optimized', 'Optimized', true)}
                  {header('uplift', 'Uplift', true)}
                  <th>Flags</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((i) => {
                  const rec = records[i];
                  const res = results[i];
                  const changed = res.recommendedChannel !== rec.currentChannel;
                  return (
                    <tr key={rec.recordId} className="clickable" onClick={() => onOpen(rec.recordId)}>
                      <td>
                        <button className="btn link mono" onClick={(e) => { e.stopPropagation(); onOpen(rec.recordId); }}>
                          {rec.recordId}
                        </button>
                      </td>
                      <td><div>{rec.productName}</div><div className="muted small mono">{rec.sku}</div></td>
                      <td>{categoryLabel(rec.category)}</td>
                      <td className="mono">{rec.locationId}</td>
                      <td className="num">{fmtInt(rec.quantity)}</td>
                      <td className="num">{fmtMoney(rec.unitCostCents === null ? null : rec.quantity * rec.unitCostCents)}</td>
                      <td className="num">{fmtInt(rec.ageDays)}</td>
                      <td>{rec.condition.replace('_', ' ')}</td>
                      <td>{rec.currentChannel ? CHANNEL_SHORT[rec.currentChannel] : <span className="muted">Not recorded</span>}</td>
                      <td className={changed ? 'strong' : undefined}>
                        {res.recommendedChannel ? CHANNEL_SHORT[res.recommendedChannel] : <span className="text-critical">Manual review</span>}
                      </td>
                      <td className="num">{fmtMoney(res.baselineTotalCents)}</td>
                      <td className="num">{fmtMoney(res.optimizedTotalCents)}</td>
                      <td className="num">{fmtSignedMoney(res.upliftCents)}</td>
                      <td><Flags flags={res.flags} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <footer className="pager">
            <span className="muted">
              Rows {fmtInt(current * PAGE + 1)}–{fmtInt(Math.min(order.length, (current + 1) * PAGE))} of {fmtInt(order.length)}
            </span>
            <button className="btn ghost" disabled={current === 0} onClick={() => setPage(current - 1)}>Previous</button>
            <button className="btn ghost" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>Next</button>
          </footer>
        </>
      )}
    </section>
  );
}
