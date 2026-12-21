import { useMemo, useState } from 'react';
import { categoryLabel } from '../data/synthetic';
import { addDaysIso, hash01, PARTNERS } from '../ops/model';
import { dcSnapshot, pipeline, STAGE_LABEL, type PipelineRow } from '../ops/selectors';
import { listLot, sellLot, type Lot } from '../ops/state';
import { Kpi } from './components';
import { useWs } from './ctx';
import { fmtInt, fmtMoney } from './format';
import { LotTable } from './LotBuilder';
import { ReadOnlyNote } from './ReadOnly';

const STAGES: PipelineRow['stage'][] = ['stores', 'transit', 'dc', 'built', 'listed'];

/** Early warning for the liquidation sales team: what is coming, where, and when it can be sold. */
export function IncomingLots() {
  const ws = useWs();
  const { app, today } = ws;
  const ops = app.ops;
  const rows = useMemo(() => {
    const onHandByDc = new Map(ws.dcs.map((d) => [d, dcSnapshot(d, app.records, ws.baseInbound, ops).onHand]));
    const inbound = [...ws.baseInbound, ...ops.sessionShipments];
    return pipeline({ records: app.records, results: app.results, tasks: ws.tasks, inbound, ops, today, onHandByDc });
  }, [ws.dcs, ws.baseInbound, ws.tasks, app.records, app.results, ops, today]);

  const week1 = addDaysIso(today, 7);
  const week2 = addDaysIso(today, 14);
  const inWeek1 = rows.filter((r) => r.ready <= week1);
  const inWeek2 = rows.filter((r) => r.ready > week1 && r.ready <= week2);
  const sum = (rs: PipelineRow[], k: 'units' | 'grossCents') => rs.reduce((a, r) => a + r[k], 0);

  const byDc = new Map<string, Record<PipelineRow['stage'], { units: number; gross: number }>>();
  for (const r of rows) {
    const g = byDc.get(r.dc) ?? Object.fromEntries(STAGES.map((s) => [s, { units: 0, gross: 0 }])) as Record<PipelineRow['stage'], { units: number; gross: number }>;
    g[r.stage].units += r.units;
    g[r.stage].gross += r.grossCents;
    byDc.set(r.dc, g);
  }
  const byDept = new Map<string, { units: number; gross: number; early: number }>();
  for (const r of rows) {
    if (!r.category || r.stage === 'built' || r.stage === 'listed') continue;
    const g = byDept.get(r.category) ?? { units: 0, gross: 0, early: 0 };
    g.units += r.units;
    g.gross += r.grossCents;
    if (r.stage === 'stores' || r.stage === 'transit') g.early += r.units;
    byDept.set(r.category, g);
  }
  const maxDc = Math.max(1, ...[...byDc.values()].map((g) => STAGES.reduce((a, s) => a + g[s].gross, 0)));

  return (
    <div className="stack">
      <section className="page-head">
        <div>
          <p className="eyebrow">Liquidation sales · early warning</p>
          <h1>{fmtMoney(sum(inWeek1, 'grossCents'))} of liquidation goods ready to sell in the next 7 days</h1>
          <p className="lede">Sales usually sees goods only once a lot exists. This forecast starts at the store decision, so you can line up buyers while goods are still on the road.</p>
        </div>
      </section>

      <div className="kpis">
        <Kpi label="Ready in 7 days" value={`${fmtInt(sum(inWeek1, 'units'))} units`} sub={`${fmtMoney(sum(inWeek1, 'grossCents'))} expected sale value`} />
        <Kpi label="Ready in 8 to 14 days" value={`${fmtInt(sum(inWeek2, 'units'))} units`} sub={`${fmtMoney(sum(inWeek2, 'grossCents'))} expected`} />
        <Kpi label="Still at stores or on the road" value={`${fmtInt(sum(rows.filter((r) => r.stage === 'stores' || r.stage === 'transit'), 'units'))} units`} sub="Visible before it reaches the DC" />
        <Kpi label="Listed now" value={fmtInt(ops.lots.filter((l) => l.status === 'listed').length)} sub={`${fmtInt(ops.lots.filter((l) => l.status === 'built').length)} built and waiting to list`} />
      </div>

      <section className="card flush">
        <header className="card-head pad"><div><h3>Pipeline by DC</h3><p className="muted small">Expected sale value at each stage. Units in brackets.</p></div></header>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>DC</th>{STAGES.map((s) => <th key={s} className="num">{STAGE_LABEL[s]}</th>)}<th className="bar-col">Total</th></tr></thead>
            <tbody>
              {[...byDc.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([dc, g]) => {
                const total = STAGES.reduce((a, s) => a + g[s].gross, 0);
                return (
                  <tr key={dc}>
                    <td className="strong">{dc}</td>
                    {STAGES.map((s) => <td key={s} className="num">{g[s].units ? <>{fmtMoney(g[s].gross)}<div className="muted small">({fmtInt(g[s].units)})</div></> : <span className="muted">—</span>}</td>)}
                    <td className="bar-col"><span className="inline-bar"><i style={{ width: `${(total / maxDc) * 100}%` }} /></span><div className="small">{fmtMoney(total)}</div></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card flush">
        <header className="card-head pad"><div><h3>By department: who to call</h3><p className="muted small">Units not yet in a lot. Sorted-lot buyers bid by department, so tell them early.</p></div></header>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Department</th><th className="num">Units coming</th><th className="num">Still at stores or in transit</th><th className="num">Expected sale</th><th>Buyers to alert</th></tr></thead>
            <tbody>
              {[...byDept.entries()].sort((a, b) => b[1].gross - a[1].gross).map(([cat, g]) => (
                <tr key={cat}>
                  <td className="strong">{categoryLabel(cat)}</td>
                  <td className="num">{fmtInt(g.units)}</td>
                  <td className="num">{fmtInt(g.early)}</td>
                  <td className="num">{fmtMoney(g.gross)}</td>
                  <td className="muted small">{PARTNERS.filter((p) => p.buys !== 'mixed').map((p) => p.name).join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export function LotSales() {
  const ws = useWs();
  const { app } = ws;
  const lots = app.ops.lots;
  const [selling, setSelling] = useState<string | null>(null);
  const sold = lots.filter((l) => l.status === 'sold');
  const soldVsExpected = sold.reduce((a, l) => a + (l.salePriceCents ?? 0), 0) / Math.max(1, sold.reduce((a, l) => a + l.expectedGrossCents, 0));

  return (
    <div className="stack">
      <section className="page-head">
        <div>
          <p className="eyebrow">Liquidation sales · lots</p>
          <h1>{fmtInt(lots.filter((l) => l.status === 'built').length)} lots ready to list, {fmtInt(lots.filter((l) => l.status === 'listed').length)} at auction</h1>
          <p className="lede">List built lots on the B2B auction platform at the suggested starting bid, then record the winning bid. Sold prices feed the Director's recommended-vs-actual view.</p>
        </div>
      </section>
      <ReadOnlyNote permission="record_sale" />
      <div className="kpis">
        <Kpi label="Built, not listed" value={fmtInt(lots.filter((l) => l.status === 'built').length)} sub={fmtMoney(lots.filter((l) => l.status === 'built').reduce((a, l) => a + l.expectedGrossCents, 0)) + ' expected'} />
        <Kpi label="At auction" value={fmtInt(lots.filter((l) => l.status === 'listed').length)} sub={fmtMoney(lots.filter((l) => l.status === 'listed').reduce((a, l) => a + l.startingBidCents, 0)) + ' in starting bids'} />
        <Kpi label="Sold" value={fmtMoney(sold.reduce((a, l) => a + (l.salePriceCents ?? 0), 0))} sub={sold.length ? `${(soldVsExpected * 100).toFixed(0)}% of expected` : 'No sales yet'} />
      </div>
      <section className="card flush">
        <header className="card-head pad"><div><h3>All lots</h3><p className="muted small">Lots are built by the warehouse. To try this, build a lot as the warehouse supervisor first.</p></div></header>
        {lots.length === 0 ? <p className="empty">No lots yet. Switch to the warehouse supervisor and build one in the lot builder.</p> : (
          <LotTable lots={lots} actions={(l) => (
            l.status === 'built' ? <button className="btn small primary" disabled={!ws.allowed('list_lot')} onClick={() => app.act((s, at) => listLot(s, l.id, ws.user.id, at))}>List for auction</button>
            : l.status === 'listed' ? (selling === l.id ? <SaleForm lot={l} onDone={() => setSelling(null)} /> : <button className="btn small primary" disabled={!ws.allowed('record_sale')} onClick={() => setSelling(l.id)}>Record winning bid</button>)
            : <span className="muted small">{PARTNERS.find((p) => p.id === l.buyerId)?.name}</span>
          )} />
        )}
      </section>
    </div>
  );
}

function SaleForm({ lot, onDone }: { lot: Lot; onDone: () => void }) {
  const ws = useWs();
  const eligible = PARTNERS.filter((p) => p.buys === 'both' || (lot.kind === 'sorted' ? p.buys === 'sorted' : p.buys === 'mixed'));
  const [buyer, setBuyer] = useState(eligible[Math.floor(hash01(lot.id) * eligible.length)].id);
  // Simulated auction result around the expected value, so the demo has something to record.
  const [amount, setAmount] = useState(String(Math.round((lot.expectedGrossCents * (0.82 + hash01(lot.id + 'bid') * 0.3)) / 100)));
  const cents = Math.round(Number(amount) * 100);
  const ok = Number.isFinite(cents) && cents >= lot.startingBidCents;
  return (
    <span className="sale-form">
      <select value={buyer} onChange={(e) => setBuyer(e.target.value)} aria-label="Winning buyer">{eligible.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
      <input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Winning bid in dollars" aria-invalid={!ok} />
      <button className="btn small primary" disabled={!ok} onClick={() => { ws.app.act((s, at) => sellLot(s, lot.id, buyer, cents, ws.user.id, at)); onDone(); }}>Save</button>
      <button className="btn small ghost" onClick={onDone}>Cancel</button>
    </span>
  );
}
