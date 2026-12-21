import { useMemo, useState } from 'react';
import { CHANNEL_NODE, CHANNEL_SHORT } from '../engine/channels';
import { summarize } from '../engine/metrics';
import type { ChannelId, EngineSettings, InventoryRecord, RecordResult } from '../engine/types';
import { isWarehouseLocation } from '../engine/types';
import { categoryLabel } from '../data/synthetic';
import { Kpi } from './components';
import { fmtInt, fmtMoney, fmtPct, fmtSignedMoney } from './format';

const PALLET_SIZE = 20;

interface Props {
  records: InventoryRecord[];
  results: RecordResult[];
  settings: EngineSettings;
  onOpen: (id: string) => void;
}

const VERDICT: Record<ChannelId, (rec: InventoryRecord) => string> = {
  store_clearance: () => 'Pull it. Send back to a store',
  transfer: () => 'Pull it. Transfer to a high-demand store',
  off_price: () => 'Manifest it for an off-price buyer',
  liquidation: () => 'Leave it in the flat pallet',
  vendor_return: () => 'Return to vendor for defect credit',
  donation: () => 'Donate it',
  recycle: () => 'Send to textile recycling',
  disposal: () => 'Dispose of it',
};

export function WarehouseCatch({ records, results, settings, onOpen }: Props) {
  const warehouses = useMemo(
    () => [...new Set(records.filter((r) => isWarehouseLocation(r.locationId)).map((r) => r.locationId))].sort(),
    [records],
  );
  const [wh, setWh] = useState<string>('');
  const active = warehouses.includes(wh) ? wh : warehouses[0] ?? '';

  // Inbound batch at this warehouse, in arrival (record) order, with results kept aligned.
  const batch = useMemo(() => {
    const out: { rec: InventoryRecord; res: RecordResult }[] = [];
    records.forEach((rec, i) => { if (rec.locationId === active) out.push({ rec, res: results[i] }); });
    return out;
  }, [records, results, active]);

  if (warehouses.length === 0) return <p className="empty card">No warehouse lots match these filters. Clear the Site filter or pick another region.</p>;
  // Keyed by warehouse so switching warehouses starts a fresh scan.
  return <Batch key={active} batch={batch} active={active} warehouses={warehouses} setWh={setWh} settings={settings} onOpen={onOpen} />;
}

function Batch({ batch, active, warehouses, setWh, settings, onOpen }: {
  batch: { rec: InventoryRecord; res: RecordResult }[];
  active: string;
  warehouses: string[];
  setWh: (w: string) => void;
  settings: EngineSettings;
  onOpen: (id: string) => void;
}) {
  // Start the scan at the first high-value catch so the opening view shows one.
  const [scanned, setScanned] = useState(() =>
    Math.max(0, batch.findIndex((b) => b.res.flags.includes('high_value_in_flat_pallet') && b.res.recommendedChannel !== null && CHANNEL_NODE[b.res.recommendedChannel] === 'store')) + 1);
  const [selected, setSelected] = useState<number | null>(null);

  const count = Math.min(scanned, batch.length);
  const idx = selected ?? count - 1;
  const cur = batch[idx];
  const log = batch.slice(0, count).map((b, i) => ({ ...b, i })).reverse();

  // Pallet plan for the whole batch: today vs recommended.
  const plan = (pick: (b: { rec: InventoryRecord; res: RecordResult }) => ChannelId | null) => {
    const units: Partial<Record<ChannelId, number>> = {};
    for (const b of batch) {
      if (!b.res.comparable) continue;
      const c = pick(b)!;
      units[c] = (units[c] ?? 0) + b.rec.quantity;
    }
    return units;
  };
  const today = plan((b) => b.rec.currentChannel);
  const rec = plan((b) => b.res.recommendedChannel);
  const sum = summarize(batch.map((b) => b.rec), batch.map((b) => b.res));
  const caught = batch.filter((b) => b.res.flags.includes('high_value_in_flat_pallet'));

  return (
    <div className="stack">
      <section className="headline row">
        <div>
          <p className="eyebrow">Warehouse · catch it at receiving</p>
          <h1>Catch high-value items before they go in a mystery pallet</h1>
          <p className="lede">Each inbound lot is scored as it is scanned. The same engine and assumptions as every other screen.</p>
        </div>
        <label className="field">
          <span>Warehouse</span>
          <select value={active} onChange={(e) => setWh(e.target.value)}>
            {warehouses.map((w) => <option key={w} value={w}>{w}</option>)}
          </select>
        </label>
      </section>

      <div className="kpis">
        <Kpi label="Recovery rate at this warehouse" value={fmtPct(sum.optimizedRate)} sub={`${fmtPct(sum.baselineRate)} with today's routing`} />
        <Kpi label="Added recovery" value={fmtSignedMoney(sum.incrementalCents)} sub={`${fmtInt(sum.unitCount)} units inbound`} />
        <Kpi label="High-value lots in flat pallets" value={fmtInt(caught.length)} sub={`${fmtInt(caught.reduce((a, b) => a + b.rec.quantity, 0))} units at ${fmtMoney(settings.highValueRetailCents)}+ retail`} />
        <Kpi label="Send-back cost" value={fmtMoney(sum.sendBackCostCents)} sub={`${fmtInt(sum.sendBackUnitCount)} units that should have stayed in a store`} />
      </div>

      <div className="grid-2 scan">
        {cur && (
          <section className="card scan-card" aria-live="polite">
            <div className="scan-top"><span className="muted small mono">{selected !== null ? 'Scanned lot' : 'Just scanned'} · {cur.rec.recordId}</span><span className="muted small">Lot {idx + 1} of {fmtInt(batch.length)}</span></div>
            <h2>{cur.rec.productName}</h2>
            <div className="tags">
              {cur.rec.originalRetailCents >= settings.highValueRetailCents && <span className="badge critical">High value</span>}
              <span className="tag outline">{categoryLabel(cur.rec.category)}</span>
              <span className="tag outline">{cur.rec.condition.replace('_', ' ')}</span>
              <span className="tag outline">{fmtInt(cur.rec.quantity)} units · {cur.rec.ageDays} days old</span>
            </div>
            <p>Retail <strong>{fmtMoney(cur.rec.originalRetailCents)}</strong> · cost {fmtMoney(cur.rec.unitCostCents)} · today's route: {cur.rec.currentChannel ? CHANNEL_SHORT[cur.rec.currentChannel] : 'not recorded'}</p>
            <Verdict rec={cur.rec} res={cur.res} />
            <div className="opts">
              {(() => {
                const opts = cur.res.evaluations.filter((e) => e.status === 'eligible').sort((a, b) => b.netPerUnitCents! - a.netPerUnitCents!);
                const max = Math.max(1, ...opts.map((o) => Math.max(0, o.netPerUnitCents!)));
                return opts.map((o) => (
                  <div key={o.channelId} className={`opt${o.channelId === cur.res.recommendedChannel ? ' win' : ''}`}>
                    <span>{o.channelId === 'store_clearance' ? 'Back to store (clearance)' : o.channelId === 'transfer' ? 'Back to a high-demand store' : CHANNEL_SHORT[o.channelId]}</span>
                    <span className="opt-bar"><i style={{ width: `${Math.max(0, o.netPerUnitCents!) / max * 100}%` }} /></span>
                    <span className="num">{fmtMoney(o.netPerUnitCents, true)}<span className="muted small"> /unit</span></span>
                  </div>
                ));
              })()}
            </div>
            <div className="actions">
              <button className="btn primary" disabled={count >= batch.length} onClick={() => { setScanned(count + 1); setSelected(null); }}>
                {count >= batch.length ? 'Batch finished' : 'Scan next lot'}
              </button>
              <button className="btn ghost" onClick={() => onOpen(cur.rec.recordId)}>Full comparison</button>
              <button className="btn ghost" onClick={() => { setScanned(1); setSelected(null); }}>Start batch over</button>
            </div>
          </section>
        )}
        <section className="card flush">
          <header className="card-head pad"><div><h3>Scan log</h3><p className="muted small">Newest first. Select a row to see its routing.</p></div></header>
          <div className="table-wrap tall">
            <table className="table compact">
              <thead><tr><th>Item</th><th className="num">Retail</th><th>Route</th></tr></thead>
              <tbody>
                {log.map(({ rec, res, i }) => (
                  <tr key={rec.recordId} className={`clickable${i === idx ? ' selected' : ''}`} onClick={() => setSelected(i)}>
                    <td><div>{rec.productName}</div><div className="muted small">{rec.condition.replace('_', ' ')} · {fmtInt(rec.quantity)} units</div></td>
                    <td className="num">{fmtMoney(rec.originalRetailCents)}</td>
                    <td><RouteChip c={res.recommendedChannel} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section className="card">
        <header className="card-head">
          <div>
            <h3>Pallet plan for {active}: flat mystery pallets vs manifested</h3>
            <p className="muted small">Each block is a pallet of about {PALLET_SIZE} units. Flat pallets sell at one price with no item list; manifested pallets list every item, so buyers pay for what is inside.</p>
          </div>
          <div className="legend"><span><i className="sw a" /> Flat pallet</span><span><i className="sw b" /> Manifested</span><span><i className="sw other" /> Other outbound</span></div>
        </header>
        <PalletRow title="Today" units={today} net={sum.baselineNetCents} />
        <PalletRow title="Recommended" units={rec} net={sum.optimizedNetCents} />
      </section>
    </div>
  );
}

function Verdict({ rec, res }: { rec: InventoryRecord; res: RecordResult }) {
  if (!res.recommendedChannel) return <div className="verdict review"><div className="big">Manual review</div><p>{res.explanation}</p></div>;
  const pull = CHANNEL_NODE[res.recommendedChannel] === 'store';
  return (
    <div className={`verdict${pull ? ' pull' : ''}`}>
      <div className="big">{VERDICT[res.recommendedChannel](rec)}</div>
      <p>{res.explanation}</p>
      {res.upliftCents !== null && res.upliftCents > 0 && <p className="strong">{fmtSignedMoney(res.upliftCents)} for this lot versus today's route.</p>}
    </div>
  );
}

function RouteChip({ c }: { c: ChannelId | null }) {
  if (!c) return <span className="chip review">Review</span>;
  const k = CHANNEL_NODE[c] === 'store' ? 'store' : c === 'off_price' ? 'man' : c === 'liquidation' ? 'flat' : 'other';
  return <span className={`chip ${k}`}>{CHANNEL_SHORT[c]}</span>;
}

function PalletRow({ title, units, net }: { title: string; units: Partial<Record<ChannelId, number>>; net: number }) {
  const flat = units.liquidation ?? 0;
  const man = units.off_price ?? 0;
  const other = (units.vendor_return ?? 0) + (units.recycle ?? 0) + (units.donation ?? 0) + (units.disposal ?? 0);
  const toStore = (units.store_clearance ?? 0) + (units.transfer ?? 0);
  const blocks = (n: number, cls: string) => Array.from({ length: Math.ceil(n / PALLET_SIZE) }, (_, i) => <i key={cls + i} className={`pallet ${cls}`} />);
  return (
    <div className="pallet-row">
      <div className="pallet-head">
        <strong>{title}</strong>
        <span className="muted small">
          {fmtInt(Math.ceil(flat / PALLET_SIZE))} flat · {fmtInt(Math.ceil(man / PALLET_SIZE))} manifested · {fmtInt(Math.ceil(other / PALLET_SIZE))} other · {fmtInt(toStore)} units back to stores
        </span>
        <span className="pallet-net">{fmtMoney(net)} net</span>
      </div>
      <div className="pallets" aria-hidden="true">{blocks(flat, 'a')}{blocks(man, 'b')}{blocks(other, 'other')}</div>
    </div>
  );
}
