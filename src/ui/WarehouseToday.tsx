import { useMemo, useState } from 'react';
import { CHANNEL_NODE, CHANNEL_SHORT } from '../engine/channels';
import type { ChannelId, EngineSettings, InventoryRecord, RecordResult } from '../engine/types';
import { BRAND_TIER_LABELS } from '../engine/types';
import { categoryLabel, STORE_BY_ID } from '../data/synthetic';
import { dcRows, palletsReady, pullList, shortReason, type Approvals, type DcRow, type PalletGroup } from '../state/daily';
import { Kpi } from './components';
import { downloadText, fmtInt, fmtMoney, fmtSignedMoney } from './format';

const PALLET_SIZE = 20;

interface Props {
  records: InventoryRecord[];
  results: RecordResult[];
  settings: EngineSettings;
  approvals: Approvals;
  dc: string;
  dcs: string[];
  onDc: (dc: string) => void;
  onOpen: (id: string) => void;
  onScan: () => void;
}

const DO_THIS: Record<ChannelId, string> = {
  store_clearance: 'Send back to a store',
  transfer: 'Send to a high-demand store',
  off_price: 'Manifest for off-price',
  liquidation: 'Flat pallet',
  vendor_return: 'Return to vendor',
  donation: 'Donate',
  recycle: 'Textile recycling',
  disposal: 'Dispose',
};

export function WarehouseToday({ records, results, settings, approvals, dc, dcs, onDc, onOpen, onScan }: Props) {
  const rows = useMemo(() => dcRows(records, results, dc, approvals), [records, results, dc, approvals]);
  const pull = useMemo(() => pullList(rows), [rows]);
  const pallets = useMemo(() => palletsReady(rows, PALLET_SIZE), [rows]);
  const [showAll, setShowAll] = useState(false);

  if (dcs.length === 0) return <p className="empty card">No warehouse lots in the data.</p>;
  const atRisk = rows.reduce((a, r) => a + r.valueAtRiskCents, 0);
  const pullUnits = pull.reduce((a, r) => a + r.rec.quantity, 0);
  const pullHighValue = pull.filter((r) => r.rec.originalRetailCents >= settings.highValueRetailCents).length;
  const backToStores = rows.filter((r) => r.channel && CHANNEL_NODE[r.channel] === 'store');
  const waiting = rows.filter((r) => r.approval === 'pending').length;
  const fullPallets = pallets.reduce((a, p) => a + p.pallets, 0);
  const palletNet = pallets.reduce((a, p) => a + (p.pallets ? Math.round((p.netCents * p.pallets * PALLET_SIZE) / p.units) : 0), 0);
  const ranked = rows.filter((r) => r.valueAtRiskCents > 0 || r.channel === null);
  const shown = showAll ? ranked : ranked.slice(0, 15);

  return (
    <div className="stack">
      <section className="page-head row">
        <div>
          <p className="eyebrow">Warehouse manager · today</p>
          <h1>Pull {fmtInt(pull.length)} lots before they go in a flat pallet</h1>
          <p className="lede">
            Open excess at {dc}, ranked by value at risk: the money lost if a lot is handled the way it is planned today.
            Lots that need a VP decision are held and marked.
          </p>
        </div>
        <div className="head-actions">
          <label className="field">
            <span>Distribution center</span>
            <select value={dc} onChange={(e) => onDc(e.target.value)}>{dcs.map((d) => <option key={d} value={d}>{d}</option>)}</select>
          </label>
          <button className="btn ghost" onClick={onScan}>Open receiving scan</button>
        </div>
      </section>

      <div className="kpis">
        <Kpi label="Value at risk in open lots" value={fmtMoney(atRisk)} tone="good" sub={`${fmtInt(ranked.length)} of ${fmtInt(rows.length)} lots have a better route`} />
        <Kpi label="Pull before palletizing" value={`${fmtInt(pull.length)} lots`} sub={`${fmtInt(pullUnits)} units${pullHighValue ? ` · ${fmtInt(pullHighValue)} high-value lots` : ''}`} />
        <Kpi label="Pallets ready to sell" value={fmtInt(fullPallets)} sub={`About ${fmtMoney(palletNet)} expected net, ${PALLET_SIZE} units a pallet`} />
        <Kpi label="Should go back to stores" value={`${fmtInt(backToStores.reduce((a, r) => a + r.rec.quantity, 0))} units`}
          sub={`${fmtMoney(backToStores.reduce((a, r) => a + r.res.sendBackCostCents, 0))} round-trip freight that store scoring would avoid`} />
        {waiting > 0 && <Kpi label="Waiting on VP" value={fmtInt(waiting)} sub="Leave these lots where they are for now" />}
      </div>

      <section className="card flush">
        <header className="card-head pad">
          <div><h3>Open lots, ranked by value at risk</h3><p className="muted small">Select a lot for the full channel comparison.</p></div>
          {ranked.length > 15 && <button className="btn link" onClick={() => setShowAll((v) => !v)}>{showAll ? 'Show top 15' : `Show all ${fmtInt(ranked.length)}`}</button>}
        </header>
        {ranked.length === 0 ? <p className="empty">Every open lot is already on its best route.</p> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Item</th><th>From</th><th className="num">Retail</th><th className="num">Qty</th><th>Planned</th><th>Do this</th><th className="num">Value at risk</th></tr></thead>
              <tbody>
                {shown.map((r) => <DcLine key={r.rec.recordId} r={r} settings={settings} onOpen={onOpen} />)}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="grid-2">
        <section className="card flush">
          <header className="card-head pad"><div><h3>Pull list</h3><p className="muted small">Planned for a flat pallet today. Pull these before the pallet is wrapped.</p></div>
            {pull.length > 0 && <button className="btn ghost small" onClick={() => void downloadText(`${dc}_pull_list.csv`, pullCsv(pull))}>Download pull list</button>}
          </header>
          {pull.length === 0 ? <p className="empty">Nothing to pull.</p> : (
            <div className="table-wrap tall">
              <table className="table compact">
                <thead><tr><th>Item</th><th className="num">Units</th><th>Pull to</th></tr></thead>
                <tbody>
                  {pull.map((r) => (
                    <tr key={r.rec.recordId} className="clickable" onClick={() => onOpen(r.rec.recordId)}>
                      <td>{r.rec.productName}<div className="muted small">{r.rec.sku} · {fmtMoney(r.rec.originalRetailCents)} retail</div></td>
                      <td className="num">{fmtInt(r.rec.quantity)}</td>
                      <td>{r.channel ? DO_THIS[r.channel] : <span className="badge info">Waiting on VP</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        <section className="card flush">
          <header className="card-head pad"><div><h3>Pallets ready to sell</h3><p className="muted small">Manifested pallets are built by department because off-price buyers bid by department. Full pallets only.</p></div></header>
          <div className="table-wrap tall">
            <table className="table compact">
              <thead><tr><th>Pallet</th><th className="num">Full pallets</th><th className="num">Units</th><th className="num">Retail</th><th className="num">Expected net</th><th /></tr></thead>
              <tbody>
                {pallets.map((p) => (
                  <tr key={p.key}>
                    <td><span className="pallet-name"><span className={`chip ${p.channel === 'off_price' ? 'man' : 'flat'}`}>{p.channel === 'off_price' ? 'Manifested' : 'Flat'}</span>{p.category ? categoryLabel(p.category) : 'Mixed goods'}</span></td>
                    <td className="num strong">{fmtInt(p.pallets)}</td>
                    <td className="num">{fmtInt(p.units)}</td>
                    <td className="num muted">{fmtMoney(p.retailCents)}</td>
                    <td className="num money-good">{fmtMoney(p.netCents)}</td>
                    <td className="num">{p.channel === 'off_price' && <button className="btn link" onClick={() => void downloadText(`${dc}_manifest_${p.category}.csv`, manifestCsv(p, rows))}>Manifest</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}

function DcLine({ r, settings, onOpen }: { r: DcRow; settings: EngineSettings; onOpen: (id: string) => void }) {
  const { rec, res } = r;
  const origin = rec.originStore ? STORE_BY_ID.get(rec.originStore) : undefined;
  return (
    <tr className="clickable" onClick={() => onOpen(rec.recordId)}>
      <td>
        <button className="btn link" onClick={(e) => { e.stopPropagation(); onOpen(rec.recordId); }}>{rec.productName}</button>
        <div className="muted small">{categoryLabel(rec.category)}{rec.brandTier ? ` · ${BRAND_TIER_LABELS[rec.brandTier]}` : ''} · {rec.condition.replace('_', ' ')} · {rec.ageDays}d</div>
      </td>
      <td><div className="mono">{rec.originStore ?? '—'}</div>{origin && <div className="muted small">{origin.name}</div>}</td>
      <td className="num">{fmtMoney(rec.originalRetailCents)}{rec.originalRetailCents >= settings.highValueRetailCents && <div><span className="badge critical">High value</span></div>}</td>
      <td className="num">{fmtInt(rec.quantity)}</td>
      <td className="muted">{rec.currentChannel ? CHANNEL_SHORT[rec.currentChannel] : 'Not recorded'}</td>
      <td>
        {r.channel ? <strong>{DO_THIS[r.channel]}</strong> : r.approval === 'pending' ? <span className="badge info">Waiting on VP</span> : <span className="badge critical">Decide by hand</span>}
        <div className="muted small reason">{r.approval === 'rejected' ? 'VP kept today’s route.' : shortReason(res)}</div>
      </td>
      <td className="num money-good strong">{r.valueAtRiskCents ? fmtSignedMoney(r.valueAtRiskCents) : '—'}</td>
    </tr>
  );
}

const csvCell = (v: string | number) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
const csv = (rows: (string | number)[][]) => rows.map((r) => r.map(csvCell).join(',')).join('\n') + '\n';

function pullCsv(pull: DcRow[]) {
  return csv([
    ['record_id', 'sku', 'product_name', 'units', 'original_retail', 'pull_to'],
    ...pull.map((r) => [r.rec.recordId, r.rec.sku, r.rec.productName, r.rec.quantity, (r.rec.originalRetailCents / 100).toFixed(2), r.channel ? DO_THIS[r.channel] : 'Waiting on VP']),
  ]);
}

/** Item-level manifest for an off-price buyer: what is on the pallet, at what retail. */
function manifestCsv(p: PalletGroup, rows: DcRow[]) {
  const lots = rows.filter((r) => r.channel === 'off_price' && r.rec.category === p.category);
  return csv([
    ['sku', 'description', 'department', 'class', 'brand_tier', 'vendor', 'size', 'color', 'condition', 'units', 'original_retail', 'extended_retail'],
    ...lots.map((r) => [r.rec.sku, r.rec.productName, categoryLabel(r.rec.category), r.rec.className ?? '', r.rec.brandTier ? BRAND_TIER_LABELS[r.rec.brandTier] : '', r.rec.vendor ?? '',
      r.rec.size ?? '', r.rec.color ?? '', r.rec.condition, r.rec.quantity, (r.rec.originalRetailCents / 100).toFixed(2), ((r.rec.originalRetailCents * r.rec.quantity) / 100).toFixed(2)]),
  ]);
}
