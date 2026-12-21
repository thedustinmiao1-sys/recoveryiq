import { useMemo, useState } from 'react';
import { CHANNEL_NODE, CHANNEL_SHORT } from '../engine/channels';
import type { InventoryRecord, RecordResult } from '../engine/types';
import { BRAND_TIER_LABELS } from '../engine/types';
import { categoryLabel, STORE_BY_ID } from '../data/synthetic';
import { shortReason, storeList, type Approvals, type StoreMove, type StoreRow } from '../state/daily';
import { Kpi } from './components';
import { downloadText, fmtInt, fmtMoney } from './format';

interface Props {
  records: InventoryRecord[];
  results: RecordResult[];
  approvals: Approvals;
  store: string;
  stores: { id: string; lots: number }[];
  onStore: (id: string) => void;
  onOpen: (id: string) => void;
}

const MOVES: { id: StoreMove; label: string; help: string }[] = [
  { id: 'hold', label: 'Hold', help: 'Keep on your floor and clear it here.' },
  { id: 'transfer', label: 'Transfer', help: 'Send to a store where it sells better.' },
  { id: 'send', label: 'Send to DC', help: 'Pack for the warehouse: off-price, pallet, vendor return or recycling.' },
  { id: 'local', label: 'Donate or dispose', help: 'Handle locally. Do not ship.' },
  { id: 'review', label: 'Wait', help: 'Waiting on a VP decision or needs a person. Leave it where it is.' },
];

export function StoreToday({ records, results, approvals, store, stores, onStore, onOpen }: Props) {
  const rows = useMemo(() => storeList(records, results, store, approvals), [records, results, store, approvals]);
  const [move, setMove] = useState<StoreMove | 'all'>('all');
  const info = STORE_BY_ID.get(store);

  if (stores.length === 0) return <p className="empty card">No store lots in the data.</p>;
  const by = (m: StoreMove) => rows.filter((r) => r.move === m);
  const units = (rs: StoreRow[]) => rs.reduce((a, r) => a + r.rec.quantity, 0);
  const net = rows.reduce((a, r) => a + (r.netCents ?? 0), 0);
  // Units that today's plan would have shipped to a warehouse but the list keeps in the store network.
  const notShipped = rows.filter((r) => r.rec.currentChannel && CHANNEL_NODE[r.rec.currentChannel] === 'warehouse' && (r.move === 'hold' || r.move === 'transfer'));
  const shown = move === 'all' ? rows : by(move);

  return (
    <div className="stack">
      <section className="page-head row">
        <div>
          <p className="eyebrow">Store manager · today{info ? ` · ${info.region}` : ''}</p>
          <h1>{info ? info.name : store}: hold {fmtInt(units(by('hold')))}, transfer {fmtInt(units(by('transfer')))}, send {fmtInt(units(by('send')))} units</h1>
          <p className="lede">Every excess lot in your stockroom with one action and the reason for it. Work top to bottom: the list is sorted by what each lot is expected to bring back.</p>
        </div>
        <div className="head-actions">
          <label className="field">
            <span>Store</span>
            <select value={store} onChange={(e) => onStore(e.target.value)}>
              {stores.map((s) => <option key={s.id} value={s.id}>{s.id}{STORE_BY_ID.get(s.id) ? ` · ${STORE_BY_ID.get(s.id)!.name}` : ''} ({s.lots})</option>)}
            </select>
          </label>
          <button className="btn ghost" onClick={() => void downloadText(`${store}_excess_actions.csv`, storeCsv(rows))}>Download list</button>
        </div>
      </section>

      <div className="kpis">
        <Kpi label="Expected recovery if you follow the list" value={fmtMoney(net)} sub={`${fmtInt(units(rows))} units in ${fmtInt(rows.length)} lots`} />
        <Kpi label="Shipments you no longer need to pack" value={`${fmtInt(units(notShipped))} units`} sub="Planned for the DC today, but worth more kept in stores" />
        <Kpi label="Waiting" value={fmtInt(by('review').length)} sub="Lots on hold for a VP decision or a person" />
      </div>

      <section className="card flush">
        <header className="card-head pad">
          <div className="seg" role="tablist" aria-label="Action">
            <button role="tab" aria-selected={move === 'all'} className={move === 'all' ? 'on' : ''} onClick={() => setMove('all')}>All <span className="count">{rows.length}</span></button>
            {MOVES.map((m) => (
              <button key={m.id} role="tab" aria-selected={move === m.id} className={move === m.id ? 'on' : ''} onClick={() => setMove(m.id)} title={m.help}>
                {m.label} <span className="count">{by(m.id).length}</span>
              </button>
            ))}
          </div>
        </header>
        {shown.length === 0 ? <p className="empty">Nothing in this list.</p> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Action</th><th>Item</th><th className="num">Qty</th><th className="num">Ticket</th><th>Why</th><th className="num">Expected</th></tr></thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.rec.recordId} className="clickable" onClick={() => onOpen(r.rec.recordId)}>
                    <td><MoveChip r={r} /></td>
                    <td>
                      <button className="btn link" onClick={(e) => { e.stopPropagation(); onOpen(r.rec.recordId); }}>{r.rec.productName}</button>
                      <div className="muted small">
                        {[categoryLabel(r.rec.category), r.rec.brandTier ? BRAND_TIER_LABELS[r.rec.brandTier] : null, r.rec.size, r.rec.color, r.rec.condition.replace('_', ' ')].filter(Boolean).join(' · ')}
                      </div>
                    </td>
                    <td className="num">{fmtInt(r.rec.quantity)}</td>
                    <td className="num">{fmtMoney(r.rec.currentTicketCents ?? r.rec.originalRetailCents)}
                      {r.rec.markdownCount ? <div className="muted small">{r.rec.markdownCount} markdown{r.rec.markdownCount > 1 ? 's' : ''}</div> : null}</td>
                    <td className="muted small reason">{reasonFor(r)}</td>
                    <td className={`num ${(r.netCents ?? 0) < 0 ? 'money-bad' : 'money-good'}`}>{fmtMoney(r.netCents)}</td>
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

function reasonFor(r: StoreRow): string {
  if (r.approval === 'pending') return `Recommended: ${CHANNEL_SHORT[r.res.recommendedChannel!].toLowerCase()}. High-value lot, so the VP signs off first.`;
  if (r.approval === 'rejected') return 'VP kept today’s plan for this lot.';
  return shortReason(r.res);
}

function MoveChip({ r }: { r: StoreRow }) {
  const label = MOVES.find((m) => m.id === r.move)!.label;
  const detail = r.move === 'send' || r.move === 'local' ? CHANNEL_SHORT[r.channel!] : null;
  return (
    <span className="move">
      <span className={`chip move-${r.move}`}>{label}</span>
      {detail && <span className="muted small">{detail}</span>}
      {r.approval === 'approved' && <span className="badge good">VP approved</span>}
    </span>
  );
}

function storeCsv(rows: StoreRow[]) {
  const cell = (v: string | number) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const lines = [['action', 'channel', 'record_id', 'sku', 'product_name', 'size', 'color', 'units', 'ticket', 'reason']];
  for (const r of rows) {
    lines.push([MOVES.find((m) => m.id === r.move)!.label, r.channel ? CHANNEL_SHORT[r.channel] : '', r.rec.recordId, r.rec.sku, r.rec.productName, r.rec.size ?? '', r.rec.color ?? '',
      String(r.rec.quantity), ((r.rec.currentTicketCents ?? r.rec.originalRetailCents) / 100).toFixed(2), reasonFor(r)]);
  }
  return lines.map((l) => l.map(cell).join(',')).join('\n') + '\n';
}
