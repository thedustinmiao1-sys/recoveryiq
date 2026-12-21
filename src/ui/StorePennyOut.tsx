import { useMemo, useState } from 'react';
import { CHANNEL_LABELS, CHANNEL_SHORT } from '../engine/channels';
import { evaluateRecord } from '../engine/recovery';
import type { ChannelId, Condition, RecordResult } from '../engine/types';
import { BRAND_TIER_LABELS } from '../engine/types';
import { categoryLabel, STORE_BY_ID } from '../data/synthetic';
import { CONDITION_CHOICES, goesToDc, INSTRUCTION_LABEL, STORE_VERB, sameStoreAction, USERS, type StoreTask } from '../ops/model';
import { makeStoreShipment, readyToPack, taskStatus } from '../ops/selectors';
import { closeCarton, decideTask } from '../ops/state';
import { shortReason } from '../state/daily';
import { Kpi } from './components';
import { useWs } from './ctx';
import { downloadText, fmtInt, fmtMoney, fmtSignedMoney } from './format';
import { ReadOnlyNote } from './ReadOnly';

const DONT: Record<ChannelId, string> = {
  store_clearance: 'put it back out', transfer: 'transfer it', off_price: 'liquidate it', liquidation: 'liquidate it',
  vendor_return: 'return it to the vendor', donation: 'donate it', recycle: 'recycle it', disposal: 'dispose of it',
};

const KEEP_REASONS = ['Following the standard process', 'No room to transfer or hold', 'Item is worse than recorded', 'Store team decision', 'Other'];

type Tab = 'open' | 'done' | 'waiting';

export function StorePennyOut() {
  const ws = useWs();
  const { app, store, today } = ws;
  const ops = app.ops;
  const tasks = useMemo(() => ws.tasks.filter((t) => t.rec.locationId === store), [ws.tasks, store]);
  const open = tasks.filter((t) => taskStatus(t, ops) === 'open')
    .sort((a, b) => b.daysOverdue - a.daysOverdue || b.stakeCents - a.stakeCents);
  const waiting = tasks.filter((t) => taskStatus(t, ops) === 'pending_approval');
  const done = tasks.filter((t) => ['done', 'rejected'].includes(taskStatus(t, ops)));
  const overdue = open.filter((t) => t.daysOverdue > 0);
  const differ = open.filter((t) => t.disagrees);
  const pack = readyToPack(store, app.records, ws.index, ops);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('open');
  const [scan, setScan] = useState('');
  const [scanMsg, setScanMsg] = useState<string | null>(null);
  const info = STORE_BY_ID.get(store);
  const current = tasks.find((t) => t.rec.recordId === currentId) ?? null;
  const storeShipments = ops.sessionShipments.filter((s) => s.fromStore === store);

  const doScan = (q: string) => {
    const t = q.trim().toLowerCase();
    if (!t) return;
    const hit = tasks.find((x) => x.rec.sku.toLowerCase() === t || x.rec.recordId.toLowerCase() === t);
    if (!hit) { setScanMsg(`No penny-out item ${q} at this store.`); return; }
    const d = ops.decisions[hit.rec.recordId];
    if (d) {
      setScanMsg(`Already processed on ${new Date(d.at).toLocaleString()} by ${Object.values(USERS).find((u) => u.id === d.by)?.name}. Duplicate blocked.`);
      app.act((s, at) => decideTask(s, { recordId: hit.rec.recordId, choice: 'recommended', channel: d.channel, units: d.units, condition: d.condition, by: ws.user.id }, { at, needsApproval: false, lotRetailCents: 0, stakeCents: 0, instructionLabel: '', channelLabel: '' }));
      return;
    }
    setScanMsg(null);
    setCurrentId(hit.rec.recordId);
    setScan('');
  };

  const closeAndShip = () => {
    const dc = STORE_BY_ID.get(store)?.warehouse ?? app.records[pack[0].i].homeWarehouse ?? ws.dcs[0];
    const shipment = makeStoreShipment(store, dc, pack, today, ops.sessionShipments.filter((s) => s.fromStore === store).length + 1, app.settings);
    app.act((s, at) => closeCarton(s, shipment, ws.user.id, at));
  };

  return (
    <div className="stack">
      <section className="page-head row">
        <div>
          <p className="eyebrow">Store · penny-out disposition{info ? ` · ${info.region}` : ''}</p>
          <h1>{info?.name ?? store}: {fmtInt(open.length)} items to decide, {fmtInt(overdue.length)} overdue</h1>
          <p className="lede">Scan an item marked down to its last price. You get the standard instruction plus a second opinion that weighs every option, net of freight, handling and the trip back if it was wrong.</p>
        </div>
        <label className="field">
          <span>Store</span>
          <select value={store} onChange={(e) => { ws.setStore(e.target.value); setCurrentId(null); }}>
            {ws.stores.map((s) => <option key={s} value={s}>{s}{STORE_BY_ID.get(s) ? ` · ${STORE_BY_ID.get(s)!.name}` : ''}</option>)}
          </select>
        </label>
      </section>
      <ReadOnlyNote permission="decide_task" />

      <div className="kpis">
        <Kpi label="Items awaiting disposition" value={fmtInt(open.length)} sub={`${fmtInt(open.reduce((a, t) => a + t.rec.quantity, 0))} units`} />
        <Kpi label="Overdue" value={fmtInt(overdue.length)} tone="bad" delta={overdue.length ? `oldest ${Math.max(...overdue.map((t) => t.daysOverdue))} days late` : undefined} sub={`Due ${10} days after penny-out`} />
        <Kpi label="Second opinion differs" value={fmtInt(differ.length)} sub={<span className="money-good">{fmtSignedMoney(differ.reduce((a, t) => a + t.stakeCents, 0))} at stake</span>} />
        <Kpi label="Packed for the DC" value={`${fmtInt(pack.reduce((a, p) => a + p.d.units, 0))} units`} sub={pack.length ? 'Ready to close the carton' : 'Nothing waiting to pack'} />
      </div>

      <div className="grid-2 scan">
        <section className="card scan-station">
          <form className="scan-bar" onSubmit={(e) => { e.preventDefault(); doScan(scan); }}>
            <input value={scan} onChange={(e) => setScan(e.target.value)} placeholder="Scan or type a SKU" aria-label="Scan or type a SKU" />
            <button className="btn ghost" type="submit">Look up</button>
            <button className="btn primary" type="button" disabled={open.length === 0} onClick={() => { setScanMsg(null); setCurrentId((open.find((t) => t.rec.recordId !== currentId) ?? open[0]).rec.recordId); }}>Scan next item</button>
          </form>
          {scanMsg && <p className="alert warn" role="status">{scanMsg}</p>}
          {current ? <ItemCard key={current.rec.recordId} task={current} onDone={() => setCurrentId(null)} /> : (
            <div className="empty-state">
              <p className="strong">Scan an item to see what to do with it.</p>
              <p className="muted">Overdue items come first, then the ones where the second opinion is worth the most.</p>
            </div>
          )}
        </section>

        <section className="card flush">
          <header className="card-head pad">
            <div className="seg" role="tablist" aria-label="Task status">
              {([['open', 'To do', open.length], ['waiting', 'Waiting approval', waiting.length], ['done', 'Done', done.length]] as [Tab, string, number][]).map(([id, label, n]) => (
                <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{label} <span className="count">{n}</span></button>
              ))}
            </div>
          </header>
          <div className="table-wrap tall">
            <table className="table compact">
              <thead><tr><th>Item</th><th>Instruction</th><th className="num">At stake</th></tr></thead>
              <tbody>
                {(tab === 'open' ? open : tab === 'waiting' ? waiting : done).map((t) => {
                  const d = ops.decisions[t.rec.recordId];
                  return (
                    <tr key={t.rec.recordId} className={`clickable${t.rec.recordId === currentId ? ' selected' : ''}`} onClick={() => setCurrentId(t.rec.recordId)}>
                      <td>{t.rec.productName}<div className="muted small">{t.rec.sku} · {fmtInt(t.rec.quantity)} units{t.daysOverdue > 0 && !d ? <> · <span className="text-overdue">{t.daysOverdue}d overdue</span></> : ` · due ${t.due.slice(5)}`}</div></td>
                      <td>
                        {d ? <span className={`badge ${d.status === 'done' ? (d.choice === 'recommended' ? 'good' : 'neutral') : d.status === 'rejected' ? 'neutral' : 'info'}`}>
                          {d.status === 'pending_approval' ? 'Waiting approval' : d.status === 'rejected' ? 'Rejected: standard route' : d.choice === 'recommended' ? CHANNEL_SHORT[d.channel] : 'Kept instruction'}
                        </span> : <span className="muted">{t.instruction ? INSTRUCTION_LABEL[t.instruction] : 'None'}</span>}
                        {!d && t.disagrees && t.res.recommendedChannel && <div className="small strong">→ {STORE_VERB[t.res.recommendedChannel]}</div>}
                      </td>
                      <td className="num money-good">{t.stakeCents ? fmtSignedMoney(t.stakeCents) : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section className="card">
        <header className="card-head">
          <div>
            <h3>Outbound to the DC</h3>
            <p className="muted small">Items you decided to send to the DC. Close the carton to create the shipment; the DC sees it in receiving right away.</p>
          </div>
          <div className="head-actions">
            <button className="btn primary" disabled={pack.length === 0 || !ws.allowed('close_carton')} onClick={closeAndShip}>
              Close carton and create shipment{pack.length ? ` (${pack.length})` : ''}
            </button>
          </div>
        </header>
        {pack.length === 0 && storeShipments.length === 0 ? <p className="muted">Nothing packed yet.</p> : (
          <div className="table-wrap">
            <table className="table compact">
              <thead><tr><th>Shipment</th><th>Item</th><th className="num">Units</th><th>Channel</th><th>Status</th></tr></thead>
              <tbody>
                {pack.map((p) => <tr key={p.rec.recordId}><td className="muted">Open carton</td><td>{p.rec.productName}<div className="muted small">{p.rec.sku}</div></td><td className="num">{p.d.units}</td><td>{CHANNEL_SHORT[p.d.channel]}</td><td><span className="badge neutral">Packed</span></td></tr>)}
                {storeShipments.flatMap((s) => s.cartons.map((c) => {
                  const rec = app.records[c.index];
                  const received = !!ops.receipts[c.id];
                  return <tr key={c.id}><td className="mono">{s.id}<div className="muted small">to {s.dc}</div></td><td>{rec.productName}<div className="muted small">{rec.sku}</div></td><td className="num">{c.expectedUnits}</td><td>{CHANNEL_SHORT[ops.decisions[rec.recordId]?.channel ?? rec.currentChannel!]}</td><td><span className={`badge ${received ? 'good' : 'info'}`}>{received ? 'Received at DC' : 'In transit'}</span></td></tr>;
                }))}
              </tbody>
            </table>
            {storeShipments.length > 0 && (
              <button className="btn link" onClick={() => void downloadText(`${store}_packing_lists.csv`, packingCsv(storeShipments.flatMap((s) => s.cartons.map((c) => [s.id, s.dc, c.id, app.records[c.index].sku, app.records[c.index].productName, String(c.expectedUnits)]))))}>Download packing lists</button>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function ItemCard({ task, onDone }: { task: StoreTask; onDone: () => void }) {
  const ws = useWs();
  const { app } = ws;
  const rec = task.rec;
  const decided = app.ops.decisions[rec.recordId];
  const [units, setUnits] = useState(rec.quantity);
  const [condition, setCondition] = useState<Condition>(rec.condition);
  const [keeping, setKeeping] = useState(false);
  const [reason, setReason] = useState(KEEP_REASONS[0]);

  // Re-score when the associate records a different condition or count.
  const res: RecordResult = useMemo(
    () => (condition === rec.condition && units === rec.quantity ? task.res : evaluateRecord({ ...rec, condition, quantity: Math.max(1, units) }, ws.assumptionIndex, app.settings)),
    [condition, units, rec, task.res, ws.assumptionIndex, app.settings],
  );
  const best = res.recommendedChannel;
  const instr = task.instruction;
  const agrees = best !== null && sameStoreAction(instr, best);
  const evals = res.evaluations.filter((e) => e.status === 'eligible').sort((a, b) => b.netPerUnitCents! - a.netPerUnitCents!);
  const instrEval = instr ? res.evaluations.find((e) => e.channelId === instr) : undefined;
  const bestEval = best ? res.evaluations.find((e) => e.channelId === best) : undefined;
  const stake = !agrees && bestEval?.netTotalCents != null ? bestEval.netTotalCents - (instrEval?.netTotalCents ?? 0) : 0;
  const lotRetail = rec.originalRetailCents * units;
  const needsApproval = !agrees && best !== null && lotRetail >= app.settings.approvalLotRetailCents;
  const max = Math.max(1, ...evals.map((e) => Math.max(0, e.netPerUnitCents!)));
  const canAct = ws.allowed('decide_task') && !decided;

  const decide = (choice: 'recommended' | 'instruction', channel: ChannelId) => {
    app.act((s, at) => decideTask(s, { recordId: rec.recordId, choice, channel, units, condition, by: ws.user.id, reason: choice === 'instruction' ? reason : undefined }, {
      at, needsApproval: choice === 'recommended' && needsApproval, lotRetailCents: lotRetail, stakeCents: Math.max(0, stake),
      instructionLabel: instr ? INSTRUCTION_LABEL[instr] : 'none', channelLabel: CHANNEL_LABELS[channel],
    }));
    onDone();
  };

  return (
    <div className="item-card">
      <div className="item-top">
        <div>
          <div className="muted small mono">{rec.sku} · {rec.recordId}</div>
          <h2>{rec.productName}</h2>
          <div className="tags">
            <span className="tag outline">{categoryLabel(rec.category)}</span>
            {rec.brandTier && <span className="tag outline">{BRAND_TIER_LABELS[rec.brandTier]}</span>}
            {rec.size && <span className="tag outline">{rec.size}</span>}
            {rec.color && <span className="tag outline">{rec.color}</span>}
            {rec.originalRetailCents >= app.settings.highValueRetailCents && <span className="badge critical">High value</span>}
            {task.daysOverdue > 0 && <span className="badge warn">{task.daysOverdue} days overdue</span>}
          </div>
        </div>
        <div className="price-block">
          <div className="muted small">Ticket now</div>
          <div className="price">{fmtMoney(rec.currentTicketCents ?? rec.originalRetailCents, true)}</div>
          <div className="muted small">was {fmtMoney(rec.originalRetailCents)} · {rec.markdownCount ?? 0} markdowns</div>
        </div>
      </div>

      <div className="confirm-row">
        <label className="field"><span>Units in hand</span>
          <input type="number" min={1} max={999} value={units} disabled={!canAct} onChange={(e) => setUnits(Math.max(1, Math.round(Number(e.target.value) || 1)))} /></label>
        <label className="field grow"><span>Condition</span>
          <select value={condition} disabled={!canAct} onChange={(e) => setCondition(e.target.value as Condition)}>
            {CONDITION_CHOICES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select></label>
      </div>

      <div className="instruction">
        <span className="muted small">Standard instruction</span>
        <strong>{instr ? INSTRUCTION_LABEL[instr] : 'No instruction on file'}</strong>
        {instrEval?.netPerUnitCents != null && <span className="muted small">nets {fmtMoney(instrEval.netPerUnitCents, true)}/unit</span>}
      </div>

      {best === null ? (
        <div className="opinion review"><div className="big">Needs a person</div><p>{res.explanation}</p></div>
      ) : agrees ? (
        <div className="opinion agree"><div className="big">Agree: {INSTRUCTION_LABEL[best].toLowerCase()}</div><p>{shortReason(res)}</p></div>
      ) : (
        <div className="opinion differ">
          <div className="big">{STORE_VERB[best]}{instr ? `, don't ${DONT[instr]}` : ''}</div>
          <p><span className="money-good strong">{fmtSignedMoney(stake)}</span> for these {units} units versus the instruction. {shortReason(res)}</p>
          {needsApproval && <p className="small">Lot is worth {fmtMoney(lotRetail)} at retail, so the Director signs off before it moves.</p>}
        </div>
      )}

      <div className="opts">
        {evals.slice(0, 4).map((o) => (
          <div key={o.channelId} className={`opt${o.channelId === best ? ' win' : ''}`}>
            <span>{CHANNEL_SHORT[o.channelId]}{o.channelId === instr || (instr && sameStoreAction(o.channelId, instr) && o.channelId === 'liquidation') ? <span className="muted small"> · instruction</span> : ''}</span>
            <span className="opt-bar"><i style={{ width: `${(Math.max(0, o.netPerUnitCents!) / max) * 100}%` }} /></span>
            <span className="num">{fmtMoney(o.netPerUnitCents, true)}<span className="muted small"> /unit</span></span>
          </div>
        ))}
      </div>

      {decided ? (
        <p className="alert ok">Done: {decided.choice === 'recommended' ? CHANNEL_LABELS[decided.channel] : 'kept the standard instruction'} · {decided.status === 'pending_approval' ? 'waiting for approval' : decided.status}</p>
      ) : keeping ? (
        <div className="actions">
          <label className="field grow"><span>Why keep the standard instruction?</span>
            <select value={reason} onChange={(e) => setReason(e.target.value)}>{KEEP_REASONS.map((r) => <option key={r}>{r}</option>)}</select></label>
          <button className="btn ghost" onClick={() => setKeeping(false)}>Back</button>
          <button className="btn primary" disabled={!canAct || !instr} onClick={() => instr && decide('instruction', instr)}>Confirm</button>
        </div>
      ) : (
        <div className="actions">
          {best && (
            <button className="btn primary big-btn" disabled={!canAct} onClick={() => decide('recommended', best)}>
              {needsApproval ? `Request approval: ${CHANNEL_SHORT[best]}` : agrees ? `Confirm: ${CHANNEL_SHORT[best]}` : `Do this: ${CHANNEL_SHORT[best]}`}
            </button>
          )}
          {!agrees && instr && <button className="btn ghost" disabled={!canAct} onClick={() => setKeeping(true)}>Keep the standard instruction</button>}
          <button className="btn link" onClick={() => ws.open(rec.recordId)}>Full comparison</button>
        </div>
      )}
      {best && goesToDc(best) && !decided && <p className="muted small">Goes into today's DC carton after you confirm.</p>}
    </div>
  );
}

function packingCsv(rows: string[][]) {
  const cell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return [['shipment_id', 'to_dc', 'carton_id', 'sku', 'description', 'units'], ...rows].map((r) => r.map(cell).join(',')).join('\n') + '\n';
}
