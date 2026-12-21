import { useMemo } from 'react';
import { CHANNEL_ORDER, CHANNEL_SHORT } from '../engine/channels';
import { summarize } from '../engine/metrics';
import { STORE_BY_ID } from '../data/synthetic';
import { PARTNERS, USER_BY_ID } from '../ops/model';
import { pilotHistory, PILOT_WEEKS, type Pilot } from '../ops/selectors';
import { BarChart } from './BarChart';
import { Kpi, SimulatedNote } from './components';
import { useWs } from './ctx';
import { fmtInt, fmtMoney, fmtPct, fmtSignedMoney } from './format';
import { LineChart } from './LineChart';

const usePilot = (): Pilot => {
  const { app, today } = useWs();
  return useMemo(() => pilotHistory(app.records, app.results, today), [app.records, app.results, today]);
};

const pctChange = (a: number, b: number) => (a === 0 ? null : (b - a) / Math.abs(a));
const fmtChange = (x: number | null) => (x === null ? undefined : `${x >= 0 ? '↑' : '↓'} ${Math.abs(x * 100).toFixed(1)}% vs prior week`);

/** Director of Reverse Logistics: weekly network review. */
export function DirectorWeekly() {
  const ws = useWs();
  const { app } = ws;
  const p = usePilot();
  const w = p.weeks;
  const last = w[PILOT_WEEKS - 1];
  const prev = w[PILOT_WEEKS - 2];
  const tot = w.reduce((a, x) => ({ actual: a.actual + x.actualCents, rec: a.rec + x.recommendedCents, base: a.base + x.baselineCents, lots: a.lots + x.lots, followed: a.followed + x.followed, sb: a.sb + x.sendBackCents }),
    { actual: 0, rec: 0, base: 0, lots: 0, followed: 0, sb: 0 });
  const ops = app.ops;
  const session = {
    decided: Object.keys(ops.decisions).length,
    followed: Object.values(ops.decisions).filter((d) => d.choice === 'recommended').length,
    sendBacks: Object.values(ops.sendBacks).length,
    sold: ops.lots.filter((l) => l.status === 'sold'),
    pending: ops.approvals.filter((a) => a.status === 'pending').length,
    discrepancies: Object.values(ops.receipts).filter((r) => r.discrepancy && !r.resolution).length,
  };
  const dcs = [...p.byDc.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const gapStores = [...p.byStore.entries()].filter(([, s]) => s.lots >= 3).sort((a, b) => b[1].gapCents - a[1].gapCents).slice(0, 8);
  const now = useMemo(() => summarize(app.records, app.results), [app.records, app.results]);

  return (
    <div className="stack">
      <section className="page-head">
        <div>
          <p className="eyebrow">Director, Reverse Logistics · weekly review · week ending {last.label}</p>
          <h1>{fmtMoney(last.actualCents)} net recovered last week, {fmtPct(last.recommendedCents ? last.actualCents / last.recommendedCents : null)} of what was possible</h1>
          <p className="lede">Net recovery is sale proceeds minus freight, handling, processing and storage. The gap to "recommended" is money left on the table when the second opinion was not followed.</p>
        </div>
      </section>
      <SimulatedNote>Pilot results for the last {PILOT_WEEKS} weeks are simulated: teams follow about 70% of recommendations and real sales vary around the model. Actions you take in this session appear under "This session".</SimulatedNote>

      <div className="kpis hero-row">
        <Kpi hero label="Net recovery, last week" value={fmtMoney(last.actualCents)} delta={fmtChange(pctChange(prev.actualCents, last.actualCents))} tone={last.actualCents >= prev.actualCents ? 'good' : 'bad'}
          sub={`${fmtMoney(tot.actual)} over ${PILOT_WEEKS} weeks`} />
        <Kpi hero label="Avoidable logistics cost" value={fmtMoney(last.sendBackCents)} tone="bad" delta={`${fmtMoney(tot.sb)} over ${PILOT_WEEKS} weeks`}
          sub="Round trips on goods sent to a DC that belonged in a store" />
        <Kpi hero label="Recommended vs actual" value={fmtPct(tot.rec ? tot.actual / tot.rec : null)} tone="neutral" delta={`${fmtSignedMoney(tot.rec - tot.actual)} gap`}
          sub={`Actual ${fmtMoney(tot.actual)} vs ${fmtMoney(tot.rec)} recommended`} />
        <Kpi hero label="Routing compliance" value={fmtPct(tot.lots ? tot.followed / tot.lots : null)} tone="neutral" delta={`last week ${fmtPct(last.lots ? last.followed / last.lots : null)}`}
          sub="Share of items handled the recommended way" />
      </div>

      <div className="grid-2 wide-left">
        <LineChart
          title="Net recovery by week"
          subtitle="What actually came back vs what the recommendations would have returned"
          xLabels={w.map((x) => x.label)}
          series={[
            { key: 'actual', label: 'Actual', tone: 'a', values: w.map((x) => x.actualCents) },
            { key: 'rec', label: 'Recommended', tone: 'b', values: w.map((x) => x.recommendedCents) },
          ]}
          format={(v) => `$${Math.round(v / 100_000) / 10}k`}
        />
        <section className="card">
          <header className="card-head"><h3>This session</h3></header>
          <dl className="mini-stats">
            <div><dt>Store decisions</dt><dd>{fmtInt(session.decided)}<span className="muted small"> · {fmtInt(session.followed)} followed the second opinion</span></dd></div>
            <div><dt>Send-backs flagged</dt><dd>{fmtInt(session.sendBacks)}</dd></div>
            <div><dt>Lots sold</dt><dd>{fmtInt(session.sold.length)}<span className="muted small"> · {fmtMoney(session.sold.reduce((a, l) => a + (l.salePriceCents ?? 0), 0))}</span></dd></div>
            <div><dt>Approvals waiting</dt><dd><button className="btn link" onClick={() => ws.go('approvals')}>{fmtInt(session.pending)}</button></dd></div>
            <div><dt>Open discrepancies</dt><dd>{fmtInt(session.discrepancies)}</dd></div>
          </dl>
          <p className="muted small">Full network today: {fmtPct(now.baselineRate)} recovery on the standard routes vs {fmtPct(now.optimizedRate)} recommended.</p>
        </section>
      </div>

      <div className="grid-2">
        <BarChart
          title="Net recovery by channel, last 6 weeks (actual)"
          rows={CHANNEL_ORDER.filter((c) => p.byChannel.has(c)).map((c) => ({ key: c, label: CHANNEL_SHORT[c], value: p.byChannel.get(c)!, detail: CHANNEL_SHORT[c] }))}
          format={fmtMoney}
        />
        <section className="card flush">
          <header className="card-head pad"><div><h3>Stores leaving the most on the table</h3><p className="muted small">Recommended minus actual net recovery, last {PILOT_WEEKS} weeks.</p></div></header>
          <div className="table-wrap">
            <table className="table compact">
              <thead><tr><th>Store</th><th className="num">Items</th><th className="num">Compliance</th><th className="num">Gap</th></tr></thead>
              <tbody>{gapStores.map(([id, s]) => (
                <tr key={id} className="clickable" onClick={() => { ws.setStore(id); ws.go('store'); }}>
                  <td><span className="mono">{id}</span><div className="muted small">{STORE_BY_ID.get(id)?.name}</div></td>
                  <td className="num">{s.lots}</td><td className="num">{fmtPct(s.followed / s.lots)}</td><td className="num money-bad">{fmtMoney(s.gapCents)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </section>
      </div>

      <section className="card flush">
        <header className="card-head pad"><div><h3>Distribution centers</h3><p className="muted small">Each DC with the stores it serves, last {PILOT_WEEKS} weeks.</p></div></header>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>DC</th><th className="num">Items</th><th className="num">Compliance</th><th className="num">Actual</th><th className="num">Recommended</th><th className="num">Captured</th><th className="num">Avoidable cost</th><th className="bar-col">Captured</th></tr></thead>
            <tbody>{dcs.map(([dc, g]) => (
              <tr key={dc} className="clickable" onClick={() => { ws.setDc(dc); ws.go('receiving'); }}>
                <td className="strong">{dc}</td>
                <td className="num">{fmtInt(g.lots)}</td>
                <td className="num">{fmtPct(g.followed / g.lots)}</td>
                <td className="num">{fmtMoney(g.actualCents)}</td>
                <td className="num muted">{fmtMoney(g.recommendedCents)}</td>
                <td className="num strong">{fmtPct(g.recommendedCents ? g.actualCents / g.recommendedCents : null)}</td>
                <td className="num money-bad">{fmtMoney(g.sendBackCents)}</td>
                <td className="bar-col"><span className="inline-bar"><i style={{ width: `${Math.min(100, (g.actualCents / Math.max(1, g.recommendedCents)) * 100)}%` }} /></span></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

/** VP Supply Chain: monthly outcome view and the business case. */
export function VpMonthly() {
  const ws = useWs();
  const { app } = ws;
  const p = usePilot();
  const recent = p.weeks.slice(-4);
  const earlier = p.weeks.slice(0, PILOT_WEEKS - 4);
  const sum = (ws_: typeof recent, k: 'actualCents' | 'recommendedCents' | 'baselineCents' | 'sendBackCents') => ws_.reduce((a, x) => a + x[k], 0);
  const actual = sum(recent, 'actualCents');
  const base = sum(recent, 'baselineCents');
  const rec = sum(recent, 'recommendedCents');
  const lots = recent.reduce((a, x) => a + x.lots, 0);
  const followed = recent.reduce((a, x) => a + x.followed, 0);
  const perWeekUplift = (actual - base) / recent.length;
  const atNinety = (base + 0.9 * (rec - base)) / recent.length - base / recent.length;
  const ruleChanges = app.ops.audit.filter((e) => e.action === 'control_changed' || (e.action === 'approval_decided' && e.target === 'Controls')).length;
  const sod = app.ops.audit.filter((e) => e.action === 'sod_blocked').length;
  const pending = app.ops.approvals.filter((a) => a.status === 'pending');

  return (
    <div className="stack">
      <section className="page-head">
        <div>
          <p className="eyebrow">VP, Supply Chain · monthly summary · last 4 weeks</p>
          <h1>{fmtSignedMoney(actual - base)} more recovered than the standard process would have</h1>
          <p className="lede">Net of every cost. The standard-process figure is the same goods valued on the routes they would have taken without RecoveryIQ.</p>
        </div>
      </section>
      <SimulatedNote>Pilot results are simulated. Annual figures are modeled from them and are not realized savings.</SimulatedNote>
      <div className="kpis hero-row">
        <Kpi hero label="Net recovery, 4 weeks" value={fmtMoney(actual)} tone="good" delta={fmtSignedMoney(actual - base) + ' vs standard process'} sub={`Standard process: ${fmtMoney(base)}`} />
        <Kpi hero label="Avoidable logistics cost" value={fmtMoney(sum(recent, 'sendBackCents'))} tone="bad" delta={earlier.length ? `${fmtMoney(sum(earlier, 'sendBackCents') / earlier.length)}/week before` : undefined} sub="Round trips that store-level decisions would avoid" />
        <Kpi hero label="Recommended vs actual" value={fmtPct(rec ? actual / rec : null)} tone="neutral" delta={`${fmtSignedMoney(rec - actual)} still on the table`} sub={`Routing compliance ${fmtPct(lots ? followed / lots : null)}`} />
      </div>
      <div className="grid-2">
        <section className="card">
          <header className="card-head"><h3>Business case (modeled)</h3></header>
          <dl className="mini-stats">
            <div><dt>Annualized at today's compliance</dt><dd className="money-good">{fmtSignedMoney(perWeekUplift * 52)}</dd></div>
            <div><dt>Annualized at 90% compliance</dt><dd className="money-good">{fmtSignedMoney(atNinety * 52)}</dd></div>
            <div><dt>Avoidable logistics cost per year</dt><dd className="money-bad">{fmtMoney((sum(recent, 'sendBackCents') / recent.length) * 52)}</dd></div>
          </dl>
          <p className="muted small">Scales the pilot's weekly numbers to 52 weeks. Seasonality, volume changes and buyer pricing are not modeled.</p>
        </section>
        <section className="card">
          <header className="card-head"><h3>Controls health</h3></header>
          <dl className="mini-stats">
            <div><dt>Approvals waiting</dt><dd><button className="btn link" onClick={() => ws.go('approvals')}>{fmtInt(pending.length)}</button>{pending.some((a) => a.kind === 'rule_change') && <span className="muted small"> · includes rule changes for you</span>}</dd></div>
            <div><dt>Rule and cost changes</dt><dd>{fmtInt(ruleChanges)} <button className="btn link" onClick={() => ws.go('audit')}>Audit trail</button></dd></div>
            <div><dt>Blocked by segregation of duties</dt><dd>{fmtInt(sod)}</dd></div>
            <div><dt>Duplicate scans blocked</dt><dd>{fmtInt(app.ops.audit.filter((e) => e.action === 'duplicate_blocked').length)}</dd></div>
          </dl>
        </section>
      </div>
      <section className="card flush">
        <header className="card-head pad"><div><h3>Distribution centers, last 4 weeks of the pilot</h3></div></header>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>DC</th><th className="num">Compliance</th><th className="num">Captured</th><th className="num">Actual net</th><th className="num">Avoidable cost</th></tr></thead>
            <tbody>{[...p.byDc.entries()].sort((a, b) => b[1].actualCents / b[1].recommendedCents - a[1].actualCents / a[1].recommendedCents).map(([dc, g]) => (
              <tr key={dc}><td className="strong">{dc}</td><td className="num">{fmtPct(g.followed / g.lots)}</td><td className="num strong">{fmtPct(g.actualCents / g.recommendedCents)}</td><td className="num">{fmtMoney(g.actualCents)}</td><td className="num money-bad">{fmtMoney(g.sendBackCents)}</td></tr>
            ))}</tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

/** Buyer performance: who pays, how much of retail, how fast, and with how many disputes. */
export function Partners() {
  const { app } = useWs();
  const sold = app.ops.lots.filter((l) => l.status === 'sold');
  return (
    <div className="stack">
      <section className="page-head">
        <div>
          <p className="eyebrow">Recovery partners</p>
          <h1>Buyer performance</h1>
          <p className="lede">Which buyers pay the most of retail, pay on time and dispute least. Use it to choose who sees a lot first and to set starting bids.</p>
        </div>
      </section>
      <SimulatedNote>Buyer names are fictional and the 90-day history is simulated. Lots you sell in this session are added.</SimulatedNote>
      <section className="card flush">
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Buyer</th><th>Type</th><th>Buys</th><th className="num">Lots won, 90 days</th><th className="num">Paid, % of retail</th><th className="num">Days to pay</th><th className="num">Dispute rate</th><th className="num">This session</th></tr></thead>
            <tbody>{PARTNERS.map((pt) => {
              const mine = sold.filter((l) => l.buyerId === pt.id);
              return (
                <tr key={pt.id}>
                  <td className="strong">{pt.name}</td>
                  <td>{pt.type}</td>
                  <td className="muted">{pt.buys === 'sorted' ? 'Sorted lots' : pt.buys === 'mixed' ? 'Mixed lots' : 'Both'}</td>
                  <td className="num">{fmtInt(pt.lotsWon90d + mine.length)}</td>
                  <td className="num strong">{fmtPct(pt.pctOfRetail)}</td>
                  <td className="num">{pt.daysToPay}</td>
                  <td className={`num ${pt.disputeRate > 0.05 ? 'money-bad' : ''}`}>{fmtPct(pt.disputeRate)}</td>
                  <td className="num">{mine.length ? `${mine.length} · ${fmtMoney(mine.reduce((a, l) => a + (l.salePriceCents ?? 0), 0))}` : '—'}</td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

const ACTION_LABEL: Record<string, string> = {
  task_decided: 'Store decision', carton_closed: 'Shipment created', carton_received: 'Carton received', discrepancy_resolved: 'Discrepancy resolved',
  duplicate_blocked: 'Duplicate blocked', sendback_flagged: 'Send-back flagged', sendback_shipped: 'Send-back shipped', approval_requested: 'Approval requested',
  approval_decided: 'Approval decided', sod_blocked: 'Segregation of duties', lot_built: 'Lot built', lot_listed: 'Lot listed', lot_sold: 'Lot sold',
  control_changed: 'Control changed', data_reset: 'Data reset',
};

export function AuditTrail() {
  const ws = useWs();
  const events = ws.app.ops.audit;
  return (
    <div className="stack">
      <section className="page-head row">
        <div>
          <p className="eyebrow">Audit trail</p>
          <h1>Every decision, override and status change</h1>
          <p className="lede">Who did what, when, to which item. Blocked duplicates and segregation-of-duties attempts are recorded too. Newest first; saved in this browser.</p>
        </div>
        <button className="btn ghost" disabled={events.length === 0} onClick={() => ws.app.resetWorkflow()}>Clear session activity</button>
      </section>
      <section className="card flush">
        {events.length === 0 ? <p className="empty">Nothing yet. Decide a store item, receive a carton or change a control, then come back.</p> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>When</th><th>Who</th><th>Event</th><th>Item</th><th>Detail</th><th className="num">Amount</th></tr></thead>
              <tbody>{events.map((e) => {
                const u = USER_BY_ID.get(e.userId);
                return (
                  <tr key={e.id}>
                    <td className="small">{new Date(e.at).toLocaleString()}</td>
                    <td>{u?.name ?? e.userId}<div className="muted small">{u?.title}</div></td>
                    <td><span className={`badge ${e.action === 'duplicate_blocked' || e.action === 'sod_blocked' ? 'warn' : 'neutral'}`}>{ACTION_LABEL[e.action] ?? e.action}</span></td>
                    <td className="mono">{ws.index.has(e.target) ? <button className="btn link" onClick={() => ws.open(e.target)}>{e.target}</button> : e.target}</td>
                    <td className="small">{e.detail}</td>
                    <td className="num">{e.amountCents ? fmtMoney(e.amountCents) : ''}</td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
