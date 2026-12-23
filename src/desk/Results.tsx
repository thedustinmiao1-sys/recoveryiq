import { useMemo } from 'react';
import { downloadText, fmtMoney, fmtSignedMoney } from '../ui/format';
import { cents, fmtDate, lotHash, plural, useDesk } from './ctx';
import { toCsv } from './importer';
import { EXIT_LABEL, kept, lotStatus, outcomes, totals } from './model';
import { Head } from './parts';
import { rescueOutcomes, rescueStatus } from './rescue';

export function Results() {
  const { state, items, go } = useDesk();
  const xs = useMemo(() => outcomes(state.lots, items), [state.lots, items]);
  const waiting = state.lots.filter((l) => lotStatus(l) === 'sent');
  const t = totals(xs);
  const rs = useMemo(() => rescueOutcomes(state.rescues), [state.rescues]);
  const moving = state.rescues.filter((r) => rescueStatus(r) === 'moving').length;
  const saved = rs.reduce((n, r) => n + r.liftCents, 0);
  const rescued = (rs.length > 0 || moving > 0) && <section className="card">
    <header><h2>{rs.length ? `${plural(rs.length, 'finished rescue')} kept ${fmtMoney(Math.abs(saved))} ${saved >= 0 ? 'more' : 'less'} than estimated liquidation` : 'Rescues'}</h2><button className="btn" onClick={() => go('rescue')}>{moving ? `${plural(moving, 'result')} still to record` : 'Open Rescue'}</button></header>
    <p className="hint">Not added to the figure above. Those goods were never liquidated, so what they would have kept is an estimate.</p>
    {rs.length > 0 && <div className="scroll"><table><thead><tr><th>Item</th><th className="num">Units sold</th><th className="num">Kept</th><th className="num">Difference</th></tr></thead>
      <tbody>{rs.map(({ rescue: r, keptCents, liftCents }) => <tr key={r.id}><td><b>{r.item.name}</b><small>{r.id}, {fmtDate(r.actual!.date)}</small></td><td className="num">{r.actual!.soldUnits} of {r.units}</td><td className="num">{fmtMoney(keptCents)}<small>{fmtMoney(r.altCents)} if liquidated</small></td><td className={`num ${liftCents >= 0 ? 'good' : 'bad'}`}><b>{fmtSignedMoney(liftCents)}</b></td></tr>)}</tbody></table></div>}</section>;
  const wait = waiting.length > 0 && <section className="card"><header><h2>Waiting for a result</h2></header><ul className="leads">
    {waiting.map((l) => <li key={l.id}><button onClick={() => go(lotHash(l.id))}><b>{l.name}</b><span>{EXIT_LABEL[l.decision!.exit]}, approved {fmtDate(l.decision!.on)}. Estimated to keep {fmtMoney(l.decision!.estKeepCents)}. Record the result.</span></button></li>)}</ul></section>;

  if (!xs.length) return <><Head title="No results yet" actions={<button className="btn primary" onClick={() => go('lots')}>Go to lots</button>}>Approve an exit for a lot, then record what it really earned. The change against your starting rate appears here.</Head>{wait}{rescued}</>;

  const top = Math.max(0.01, ...xs.flatMap((x) => [x.rate, x.startRate, x.estRate])) * 1.05;
  const at = (r: number) => `${(Math.max(0, r) / top) * 100}%`;
  const up = t.liftCents >= 0;
  const csv = () => void downloadText('recovery_results.csv', toCsv([
    ['lot', 'name', 'exit', 'buyer', 'date', 'cost', 'sale_price', 'fees', 'freight', 'handling', 'kept', 'starting_rate_pct', 'estimated_rate_pct', 'actual_rate_pct', 'change_vs_starting_rate'],
    ...xs.map((x) => { const a = x.lot.actual!; const m = (c: number) => (c / 100).toFixed(2); const p = (r: number) => (r * 100).toFixed(1);
      return [x.lot.id, x.lot.name, EXIT_LABEL[x.lot.decision!.exit], a.buyer, a.date, m(x.costCents), m(a.grossCents), m(a.feeCents), m(a.freightCents), m(a.handlingCents), m(kept(a)), p(x.startRate), p(x.estRate), p(x.rate), Number(m(x.liftCents))]; }),
  ]));

  return <>
    <Head title={`${plural(xs.length, 'finished lot')} kept ${fmtMoney(Math.abs(t.liftCents))} ${up ? 'more' : 'less'} than your starting rate`} actions={<button className="btn" onClick={csv}>Download results</button>}>
      The starting rate is matched to the same categories, so an easy mix of goods cannot flatter the number.
    </Head>
    <section className="hero">
      <div className="hero-n"><span>Recovery rate now</span><strong>{((t.rate ?? 0) * 100).toFixed(1)}%</strong><span>from {((t.startRate ?? 0) * 100).toFixed(1)}% at the start, on goods that cost {fmtMoney(t.costCents)}</span></div>
      <dl className="hero-facts">
        <div><dt>Kept in total</dt><dd>{fmtMoney(t.keptCents)}</dd></div>
        <div><dt>Lots that beat the starting rate</dt><dd>{t.beat} of {xs.length}</dd></div>
        <div><dt>Typical miss on estimates</dt><dd>{t.missPct === null ? 'n/a' : `${(t.missPct * 100).toFixed(0)}%`}</dd></div>
      </dl>
    </section>
    {xs.length < 20 && <p className="note"><b>Too early to call a trend.</b> {plural(xs.length, 'lot is', 'lots are')} a small sample, and prices also move with the season. Aim for 20 or more, or hold some lots back as a comparison group.</p>}
    <section className="card">
      <header><h2>Lot by lot</h2><div className="legend"><span><i className="dot start" />Starting rate</span><span><i className="tick" />Estimate</span><span><i className="dot up" />Actual, better</span><span><i className="dot down" />Actual, worse</span></div></header>
      <div className="dumb">
        {xs.map((x) => {
          const better = x.liftCents >= 0;
          return <button key={x.lot.id} onClick={() => go(lotHash(x.lot.id))}>
            <span><b>{x.lot.name}</b><small>{EXIT_LABEL[x.lot.decision!.exit]}, {fmtDate(x.lot.actual!.date)}</small></span>
            <span className="plot"><u className={better ? 'up' : 'down'} style={{ left: at(Math.min(x.rate, x.startRate)), width: `calc(${at(Math.max(x.rate, x.startRate))} - ${at(Math.min(x.rate, x.startRate))})` }} />
              <i className="tick" style={{ left: at(x.estRate) }} /><i className="dot start" style={{ left: at(x.startRate) }} /><i className={`dot ${better ? 'up' : 'down'}`} style={{ left: at(x.rate) }} />
              <span className="tip">Started at {cents(x.startRate)}, estimated {cents(x.estRate)}, kept {cents(x.rate)}</span></span>
            <span className={`num ${better ? 'good' : 'bad'}`}><b>{fmtSignedMoney(x.liftCents)}</b><small>{cents(x.startRate)} to {cents(x.rate)}</small></span>
          </button>;
        })}
      </div>
    </section>
    {wait}{rescued}
  </>;
}
