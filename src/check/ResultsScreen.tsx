import { useMemo, useState } from 'react';
import { fmtInt, fmtMoney, fmtPct, fmtSignedMoney } from '../ui/format';
import { useCheck } from './ctx';
import { DESTINATIONS } from './data';
import { DEST_LABEL, type DestId } from './engine';
import { businessCase, learn, plannedTotals, shiftTotals, stressTests, type Totals } from './metrics';
import { outcomes } from './state';

const rate = (n: number, d: number) => (d > 0 ? n / d : null);

export function ResultsScreen() {
  const { state, cartons, verdicts, startBook, history } = useCheck();
  const { settings } = state;
  const plan = useMemo(() => plannedTotals(cartons, settings, DESTINATIONS, startBook), [cartons, settings, startBook]);
  const stress = useMemo(() => stressTests(cartons, settings, DESTINATIONS, startBook), [cartons, settings, startBook]);
  const shift = useMemo(() => shiftTotals(cartons, state, verdicts), [cartons, state, verdicts]);
  const [scope, setScope] = useState<'dock' | 'shift'>('dock');
  const t: Totals = scope === 'dock' || shift.units === 0 ? plan : shift;
  const isDock = t === plan;
  const base = stress[0].totals.gainCents;
  const worst = Math.max(1, ...stress.map((x) => Math.abs(x.totals.gainCents)));

  return (
    <>
      <div className="lc-head">
        <div><h1>{isDock ? `The check is modeled to add ${fmtMoney(t.gainCents)} on this dock` : `Your ${t.cartons} finished cartons: ${fmtSignedMoney(t.gainCents)} modeled`}</h1>
          <p className="lede">{isDock ? `If everyone follows it on all ${t.cartons} cartons, after ${fmtMoney(t.openingCents)} of opening labor. These are modeled numbers, not realized savings.` : `${t.pulledUnits} of ${t.units} units pulled, after ${fmtMoney(t.openingCents)} of opening labor. Modeled until sales are recorded.`}</p></div>
        <div className="seg" role="group" aria-label="Which cartons">
          <button className={isDock ? 'on' : ''} aria-pressed={isDock} onClick={() => setScope('dock')}>Whole dock</button>
          <button className={!isDock ? 'on' : ''} aria-pressed={!isDock} disabled={shift.units === 0} onClick={() => setScope('shift')}>Finished so far</button>
        </div>
      </div>
      <div className="lc-kpis">
        <Num label="Recovery, share of original retail" from={fmtPct(rate(t.mixedCents, t.retailCents))} to={fmtPct(rate(t.checkCents, t.retailCents))} />
        <Num label="Recovery, share of cost" from={fmtPct(rate(t.mixedKnownCents, t.knownCostCents))} to={fmtPct(rate(t.checkKnownCents, t.knownCostCents))} />
        <Num label="Recovered per unit" from={fmtMoney(rate(t.mixedCents, t.units), true)} to={fmtMoney(rate(t.checkCents, t.units), true)} />
        <div className="kpi"><div className="kpi-label">Spent sending items back</div><div className="kpi-value">{fmtMoney(t.returnTripCents)}</div><div className="kpi-sub">{t.returnUnits} units go to a store. {t.pulledUnits - t.returnUnits} pulled units avoid the trip.</div></div>
      </div>

      <section className="card">
        <h2>What would break this</h2>
        <p className="muted">The same dock with one assumption made worse at a time. Shown as extra net after checking costs.</p>
        <div className="lc-stress">{stress.map((x) => (
          <div key={x.id}><span>{x.label}</span><span className="lc-bar"><i className={x.id === 'base' ? '' : 'alt'} style={{ width: `${(Math.max(0, x.totals.gainCents) / worst) * 100}%` }} /></span>
            <b className="num">{fmtMoney(x.totals.gainCents)}</b><span className="muted num">{x.id === 'base' || base <= 0 ? '' : `${Math.round((x.totals.gainCents / base - 1) * 100)}%`}</span></div>
        ))}</div>
      </section>
      <BreakEven plan={plan} />
      <Learning sample={history} />
    </>
  );
}

function Num({ label, from, to }: { label: string; from: string; to: string }) {
  return <div className="kpi"><div className="kpi-label">{label}</div><div className="kpi-value">{to}</div><div className="kpi-sub">{from} if everything stays in mixed lots</div></div>;
}

function BreakEven({ plan }: { plan: Totals }) {
  const modeled = plan.ordinaryUnits ? plan.ordinaryGainCents / plan.ordinaryUnits : 0;
  const check = plan.pulledUnits ? plan.openingCents / plan.pulledUnits : 0;
  const [units, setUnits] = useState('600000');
  const [fee, setFee] = useState('100000');
  const [own, setOwn] = useState<string | null>(null);
  const [per, setPer] = useState(20);
  const num = (t: string) => Number(t.replace(/[$,\s]/g, '')) || 0;
  const gain = own === null ? modeled : num(own) * 100;
  const c = { unitsPerYear: num(units), gainPerItemCents: gain, checkPerItemCents: check, feeCents: num(fee) * 100 };
  const r = businessCase({ ...c, perThousand: per });
  const steps = [5, 10, 20, 50, 100].map((p) => ({ p, net: businessCase({ ...c, perThousand: p }).netCents }));
  const low = Math.max(0, ...steps.map((s) => -s.net));
  const span = Math.max(1, low + Math.max(0, ...steps.map((s) => s.net)));
  const zero = (low / span) * 100;
  return (
    <section className="card">
      <h2>{r.breakEven === null ? 'It never pays back at these numbers' : `It pays back at ${r.breakEven < 10 ? r.breakEven.toFixed(1) : Math.ceil(r.breakEven)} good items per 1,000`}</h2>
      <p className="muted">How often good items slip through is the biggest unknown, so set it from interviews. The starting gain of {fmtMoney(modeled, true)} a unit is this dock's modeled average, leaving out luxury items a vendor rule forces out. Opening labor takes {fmtMoney(check, true)} of it.</p>
      <div className="lc-case">
        <div className="lc-case-in">
          <label className="field">Good items per 1,000: {per}<input id="per" type="range" min={1} max={150} value={per} onChange={(e) => setPer(Number(e.target.value))} /></label>
          <label className="field">Extra net per good item, $<input id="gain" inputMode="decimal" value={own ?? (modeled / 100).toFixed(2)} onChange={(e) => setOwn(e.target.value)} /></label>
          <label className="field">Units liquidated a year<input id="annual" inputMode="numeric" value={units} onChange={(e) => setUnits(e.target.value)} /></label>
          <label className="field">Software and rollout cost a year, $<input id="fee" inputMode="numeric" value={fee} onChange={(e) => setFee(e.target.value)} /></label>
          <p className="lc-case-out"><b className={r.netCents >= 0 ? 'money-good' : 'money-bad'}>{fmtSignedMoney(r.netCents)}</b> a year, from {fmtInt(Math.round(r.items))} pulled units</p>
        </div>
        <div className="lc-diverge" role="img" aria-label={steps.map((s) => `${s.p} per 1,000: ${fmtMoney(s.net)}`).join(', ')}>{steps.map((s) => (
          <div key={s.p}><span>{s.p} per 1,000</span><span className="track" style={{ backgroundPositionX: `${zero}%` }}><i className={s.net < 0 ? 'neg' : ''} style={{ width: `${(Math.abs(s.net) / span) * 100}%`, left: `${s.net < 0 ? zero - (Math.abs(s.net) / span) * 100 : zero}%` }} /></span><b className="num">{fmtSignedMoney(s.net)}</b></div>
        ))}</div>
      </div>
    </section>
  );
}

function Learning({ sample }: { sample: ReturnType<typeof outcomes> }) {
  const { state } = useCheck();
  const mine = useMemo(() => outcomes(state), [state]);
  const [withSample, setWithSample] = useState(true);
  const rows = withSample ? [...sample, ...mine] : mine;
  const byDest = learn(rows, (o) => [o.dest]);
  const bySign = learn(rows, (o) => o.signs);
  const signName = (k: string) => state.signs.find((s) => s.id === k)?.label ?? 'Removed sign';
  return (
    <section className="card">
      <div className="card-head"><div><h2>Did pulled items sell for what we expected?</h2>
        <p className="muted">{withSample ? `${sample.length} simulated past items${mine.length ? ` and ${mine.length} you recorded` : ''}. The simulated ones only show how the screen works.` : `${mine.length} ${mine.length === 1 ? 'item' : 'items'} you recorded.`}</p></div>
        <label className="lc-check"><input id="sample" type="checkbox" checked={withSample} onChange={(e) => setWithSample(e.target.checked)} /> Include simulated history</label></div>
      {rows.length === 0 ? <p className="empty">Record a sale under Pulled items and it shows up here.</p> : (
        <div className="lc-learn">
          <LearnTable head="Destination" rows={byDest} name={(k) => DEST_LABEL[k as DestId]} />
          <LearnTable head="Sign" rows={bySign} name={signName} />
        </div>
      )}
    </section>
  );
}

function LearnTable({ head, rows, name }: { head: string; rows: ReturnType<typeof learn>; name: (k: string) => string }) {
  return (
    <div className="table-wrap"><table className="table">
      <thead><tr><th>{head}</th><th className="num">Items</th><th className="num">Actual vs expected</th><th className="num">Beat mixed lot</th><th className="num">Extra per unit</th></tr></thead>
      <tbody>{rows.map((r) => (
        <tr key={r.key}><td>{name(r.key)}</td><td className="num">{r.items}</td><td className="num">{r.predictedCents > 0 ? `${Math.round((r.actualCents / r.predictedCents) * 100)}%` : 'N/A'}</td><td className="num">{Math.round(r.beatMixed * 100)}%</td>
          <td className={`num ${r.gainPerUnitCents >= 0 ? 'money-good' : 'money-bad'}`}>{r.gainPerUnitCents > 0 ? '+' : ''}{fmtMoney(r.gainPerUnitCents, true)}</td></tr>
      ))}</tbody></table></div>
  );
}
