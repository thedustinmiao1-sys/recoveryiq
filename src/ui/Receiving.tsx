import { useMemo, useState } from 'react';
import { CHANNEL_NODE, CHANNEL_SHORT } from '../engine/channels';
import type { Condition } from '../engine/types';
import { BRAND_TIER_LABELS } from '../engine/types';
import { categoryLabel, STORE_BY_ID } from '../data/synthetic';
import { DETAILED_SORT_DEPTS, hash01, type Carton, type Shipment } from '../ops/model';
import { dcSnapshot } from '../ops/selectors';
import { flagSendBack, receiveCarton, resolveDiscrepancy } from '../ops/state';
import { Kpi } from './components';
import { useWs } from './ctx';
import { fmtInt, fmtMoney, fmtSignedMoney } from './format';
import { ReadOnlyNote } from './ReadOnly';

export function Receiving() {
  const ws = useWs();
  const { app, dc } = ws;
  const ops = app.ops;
  const snap = useMemo(() => dcSnapshot(dc, app.records, ws.baseInbound, ops), [dc, app.records, ws.baseInbound, ops]);
  const cartons = useMemo(() => snap.inbound.flatMap((s) => s.cartons.map((c) => ({ c, s }))), [snap.inbound]);
  const pending = cartons.filter(({ c }) => !ops.receipts[c.id]);
  const received = cartons.filter(({ c }) => ops.receipts[c.id]);
  const discrepancies = received.filter(({ c }) => ops.receipts[c.id].discrepancy && !ops.receipts[c.id].resolution);
  const dupes = ops.audit.filter((e) => e.action === 'duplicate_blocked' && e.target.startsWith('CTN-')).length;
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [scan, setScan] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const current = cartons.find(({ c }) => c.id === currentId) ?? null;

  const doScan = (q: string) => {
    const id = q.trim().toUpperCase();
    if (!id) return;
    const hit = cartons.find(({ c }) => c.id === id);
    if (!hit) { setMsg(`Carton ${id} is not on any inbound shipment for ${dc}.`); return; }
    if (ops.receipts[hit.c.id]) {
      setMsg(`Duplicate: ${id} was already received. Blocked so it is not counted twice.`);
      app.act((s, at) => receiveCarton(s, { cartonId: hit.c.id, recordId: hit.c.recordId, expected: hit.c.expectedUnits, counted: 0, misrouted: false, by: ws.user.id }, at));
      return;
    }
    setMsg(null);
    setCurrentId(hit.c.id);
    setScan('');
  };

  return (
    <div className="stack">
      <section className="page-head row">
        <div>
          <p className="eyebrow">Warehouse · receiving and reconciliation</p>
          <h1>{fmtInt(pending.length)} cartons inbound to {dc}, {fmtInt(discrepancies.length)} discrepancies open</h1>
          <p className="lede">Penny-out goods arrive by the carton. Damaged, open-box, high-value and detailed-sort departments are opened and scanned unit by unit. Every carton is checked against what the store shipped.</p>
        </div>
        <label className="field"><span>Distribution center</span>
          <select value={dc} onChange={(e) => { ws.setDc(e.target.value); setCurrentId(null); }}>{ws.dcs.map((d) => <option key={d}>{d}</option>)}</select></label>
      </section>
      <ReadOnlyNote permission="receive" />

      <div className="kpis">
        <Kpi label="Inbound cartons" value={fmtInt(pending.length)} sub={`${fmtInt(pending.reduce((a, x) => a + x.c.expectedUnits, 0))} units on ${fmtInt(new Set(pending.map((x) => x.s.id)).size)} shipments`} />
        <Kpi label="Received this session" value={fmtInt(received.length)} sub={`${fmtInt(received.reduce((a, x) => a + ops.receipts[x.c.id].counted, 0))} units counted`} />
        <Kpi label="Shipment discrepancies" value={fmtInt(discrepancies.length)} tone="bad" sub="Short, over or misrouted cartons to resolve" />
        <Kpi label="Duplicate scans blocked" value={fmtInt(dupes)} sub="Cartons scanned a second time" />
      </div>

      <div className="grid-2 scan">
        <section className="card scan-station">
          <form className="scan-bar" onSubmit={(e) => { e.preventDefault(); doScan(scan); }}>
            <input value={scan} onChange={(e) => setScan(e.target.value)} placeholder="Scan carton ID, e.g. CTN-000123" aria-label="Scan carton ID" />
            <button className="btn ghost" type="submit">Look up</button>
            <button className="btn primary" type="button" disabled={pending.length === 0} onClick={() => { setMsg(null); setCurrentId(pending[0].c.id); }}>Scan next carton</button>
          </form>
          {msg && <p className="alert warn" role="status">{msg}</p>}
          {current ? <CartonPanel key={current.c.id} carton={current.c} shipment={current.s} /> : (
            <div className="empty-state"><p className="strong">Scan a carton to receive it.</p><p className="muted">Try scanning one twice: the second scan is blocked and logged.</p></div>
          )}
        </section>

        <section className="card flush">
          <header className="card-head pad"><div><h3>Inbound shipments</h3><p className="muted small">By expected arrival. Select a carton to receive it.</p></div></header>
          <div className="table-wrap tall">
            <table className="table compact">
              <thead><tr><th>Shipment</th><th>From</th><th className="num">Cartons</th><th>Status</th></tr></thead>
              <tbody>
                {snap.inbound.map((s) => {
                  const got = s.cartons.filter((c) => ops.receipts[c.id]).length;
                  const next = s.cartons.find((c) => !ops.receipts[c.id]);
                  return (
                    <tr key={s.id} className="clickable" onClick={() => next && setCurrentId(next.id)}>
                      <td className="mono">{s.id}{s.sessionCreated && <div><span className="badge info">From this session</span></div>}</td>
                      <td>{s.fromStore}<div className="muted small">{STORE_BY_ID.get(s.fromStore)?.name}</div></td>
                      <td className="num">{got} / {s.cartons.length}</td>
                      <td>{got === s.cartons.length ? <span className="badge good">Received</span> : <span className="muted small">ETA {s.eta.slice(5)}</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section className="card flush">
        <header className="card-head pad"><div><h3>Discrepancies</h3><p className="muted small">Counted units that do not match the shipment, and cartons sent to the wrong DC. Open items escalate to the Director after 3 days.</p></div></header>
        {discrepancies.length === 0 && received.every(({ c }) => !ops.receipts[c.id].discrepancy) ? <p className="empty">No discrepancies yet. Receive a few cartons: about 1 in 12 has one.</p> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Carton</th><th>Item</th><th>Issue</th><th className="num">Expected</th><th className="num">Counted</th><th className="num">Resolution</th></tr></thead>
              <tbody>
                {received.filter(({ c }) => ops.receipts[c.id].discrepancy).map(({ c, s }) => {
                  const r = ops.receipts[c.id];
                  const rec = app.records[c.index];
                  return (
                    <tr key={c.id}>
                      <td className="mono">{c.id}<div className="muted small">{s.id}</div></td>
                      <td>{rec.productName}<div className="muted small">{rec.sku} · {fmtMoney(rec.originalRetailCents)} retail</div></td>
                      <td><span className={`badge ${r.discrepancy === 'misroute' ? 'warn' : 'critical'}`}>{r.discrepancy === 'short' ? 'Shortage' : r.discrepancy === 'over' ? 'Overage' : 'Wrong DC'}</span></td>
                      <td className="num">{c.expectedUnits}</td>
                      <td className="num">{r.discrepancy === 'misroute' ? '—' : r.counted}</td>
                      <td className="num">
                        {r.resolution ? <span className="muted small">{r.resolution}</span> : (
                          <span className="row-actions">
                            {r.discrepancy === 'misroute' ? (
                              <button className="btn small ghost" disabled={!ws.allowed('receive')} onClick={() => app.act((st, at) => resolveDiscrepancy(st, c.id, `Rerouted to ${otherDc(c, ws.dcs, dc)}.`, ws.user.id, at))}>Reroute</button>
                            ) : (
                              <>
                                <button className="btn small ghost" disabled={!ws.allowed('receive')} onClick={() => app.act((st, at) => resolveDiscrepancy(st, c.id, `Accepted count of ${r.counted}; inventory adjusted.`, ws.user.id, at))}>Accept count</button>
                                <button className="btn small ghost" disabled={!ws.allowed('receive')} onClick={() => app.act((st, at) => resolveDiscrepancy(st, c.id, `Claim opened with ${s.fromStore} for ${Math.abs(c.expectedUnits - r.counted)} units.`, ws.user.id, at))}>Claim with store</button>
                              </>
                            )}
                          </span>
                        )}
                      </td>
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

const otherDc = (c: Carton, dcs: string[], here: string) => {
  const others = dcs.filter((d) => d !== here);
  return others[Math.floor(hash01(c.id) * others.length)] ?? here;
};

function CartonPanel({ carton, shipment }: { carton: Carton; shipment: Shipment }) {
  const ws = useWs();
  const { app } = ws;
  const rec = app.records[carton.index];
  const res = app.results[carton.index];
  const receipt = app.ops.receipts[carton.id];
  const [count, setCount] = useState(carton.physicalUnits);
  // Unit-level: split the carton by condition, starting from what the scanner would find.
  const [units, setUnits] = useState<Record<Condition, number>>(() => {
    const damaged = rec.condition === 'damaged' ? carton.physicalUnits : Math.round(carton.physicalUnits * 0.1 * hash01(carton.id + 'd'));
    return { new: carton.physicalUnits - damaged, open_box: 0, damaged, unsellable: 0 };
  });
  const unitTotal = units.new + units.open_box + units.damaged + units.unsellable;
  const counted = carton.unitLevel ? unitTotal : count;
  const best = res.recommendedChannel;
  const toStore = best !== null && CHANNEL_NODE[best] === 'store';
  const onList = app.ops.sendBacks[rec.recordId];
  const lotRetail = rec.originalRetailCents * rec.quantity;
  const why = rec.condition === 'damaged' || rec.condition === 'open_box' ? 'condition check' : DETAILED_SORT_DEPTS.has(rec.category) ? 'detailed sort for better lots' : 'high value';
  const canAct = ws.allowed('receive');

  return (
    <div className="item-card">
      <div className="item-top">
        <div>
          <div className="muted small mono">{carton.id} · {shipment.id} · from {shipment.fromStore}</div>
          <h2>{rec.productName}</h2>
          <div className="tags">
            <span className="tag outline">{categoryLabel(rec.category)}</span>
            {rec.brandTier && <span className="tag outline">{BRAND_TIER_LABELS[rec.brandTier]}</span>}
            <span className="tag outline">{rec.sku}</span>
            {rec.originalRetailCents >= app.settings.highValueRetailCents && <span className="badge critical">High value</span>}
            <span className={`badge ${carton.unitLevel ? 'info' : 'neutral'}`}>{carton.unitLevel ? `Unit-level scan: ${why}` : 'Carton-level intake'}</span>
          </div>
        </div>
        <div className="price-block"><div className="muted small">Expected</div><div className="price">{carton.expectedUnits} units</div><div className="muted small">{fmtMoney(rec.originalRetailCents)} retail each</div></div>
      </div>

      {carton.misrouted && <p className="alert warn">Label says <strong>{otherDc(carton, ws.dcs, shipment.dc)}</strong>. This carton was sent to the wrong DC.</p>}

      {receipt ? (
        <p className="alert ok">Received {receipt.counted} units{receipt.discrepancy ? ` · ${receipt.discrepancy === 'misroute' ? 'held for reroute' : `${receipt.discrepancy} opened`}` : ' · matches the shipment'}.</p>
      ) : carton.unitLevel ? (
        <div className="unit-split">
          <p className="small muted">Open the carton and scan each unit. Units by condition:</p>
          {(['new', 'open_box', 'damaged', 'unsellable'] as Condition[]).map((c) => (
            <label key={c} className="unit-row">
              <span>{c === 'new' ? 'Sellable, tags on' : c === 'open_box' ? 'Sellable, opened' : c === 'damaged' ? 'Damaged, salvageable' : 'Not sellable'}</span>
              <input type="number" min={0} value={units[c]} disabled={!canAct} onChange={(e) => setUnits({ ...units, [c]: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
            </label>
          ))}
          <p className={`small ${unitTotal !== carton.expectedUnits ? 'text-critical' : 'muted'}`}>{unitTotal} of {carton.expectedUnits} units scanned</p>
        </div>
      ) : (
        <div className="confirm-row">
          <label className="field"><span>Scanner count</span>
            <input type="number" min={0} value={count} disabled={!canAct} onChange={(e) => setCount(Math.max(0, Math.round(Number(e.target.value) || 0)))} /></label>
          {count !== carton.expectedUnits && <span className="text-critical small">Differs from the {carton.expectedUnits} shipped</span>}
        </div>
      )}

      {best && (
        <div className={`opinion ${toStore ? 'differ' : 'agree'}`}>
          <div className="big">{toStore ? `Don't liquidate: send back to ${rec.originStore ?? 'a store'}` : `Route: ${CHANNEL_SHORT[best]}`}</div>
          <p>{toStore
            ? `Worth ${fmtSignedMoney(res.upliftCents)} more back on a sales floor, even after ${fmtMoney(res.sendBackCostCents)} of round-trip cost.`
            : best === 'off_price' ? `Goes into the sorted ${categoryLabel(rec.category).toLowerCase()} lot, which bids higher than mixed bulk.` : res.explanation}</p>
        </div>
      )}

      <div className="actions">
        {!receipt && (
          <button className="btn primary big-btn" disabled={!canAct} onClick={() => app.act((s, at) => receiveCarton(s, { cartonId: carton.id, recordId: rec.recordId, expected: carton.expectedUnits, counted, misrouted: carton.misrouted, by: ws.user.id, unitConditions: carton.unitLevel ? units : undefined }, at))}>
            {carton.misrouted ? 'Receive and hold for reroute' : 'Confirm receipt'}
          </button>
        )}
        {receipt && toStore && !carton.misrouted && (onList ? <span className="badge info">On the send-back list</span> : (
          <button className="btn primary" disabled={!ws.allowed('flag_sendback')} onClick={() => app.act((s, at) => flagSendBack(s, {
            recordId: rec.recordId, toStore: rec.originStore ?? 'origin store', stakeCents: Math.max(0, res.upliftCents ?? 0), lotRetailCents: lotRetail, channel: best!, by: ws.user.id,
            needsApproval: lotRetail >= app.settings.approvalLotRetailCents,
          }, at))}>Add to send-back list</button>
        ))}
        <button className="btn link" onClick={() => ws.open(rec.recordId)}>Full comparison</button>
      </div>
    </div>
  );
}
