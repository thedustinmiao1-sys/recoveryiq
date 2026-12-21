import { useMemo, useState } from 'react';
import { CHANNEL_SHORT } from '../engine/channels';
import type { InventoryRecord, RecordResult } from '../engine/types';
import { compareOutcomes, OUTCOME_COLUMNS, parseOutcomesCsv, simulateOutcomes, type Outcome, type OutcomeGroup } from '../data/outcomes';
import type { ValidationError } from '../data/validate';
import { Kpi, PairedBars, SimulatedNote } from './components';
import { downloadText, fmtInt, fmtMoney, fmtPct, fmtSignedMoney } from './format';

interface Props {
  records: InventoryRecord[];
  results: RecordResult[];
}

const rate = (g: OutcomeGroup, k: 'realizedCents' | 'modeledCents' | 'baselineCents') => (g.costCents ? g[k] / g.costCents : null);
const perUnit = (g: OutcomeGroup) => (g.units ? g.realizedCents / g.units : null);

export function Results({ records, results }: Props) {
  const [uploaded, setUploaded] = useState<{ name: string; outcomes: Outcome[] } | null>(null);
  const [errors, setErrors] = useState<ValidationError[]>([]);
  const [followRate, setFollowRate] = useState(70);

  const outcomes = useMemo(
    () => uploaded?.outcomes ?? simulateOutcomes(records, results, followRate / 100),
    [uploaded, records, results, followRate],
  );
  const cmp = useMemo(() => compareOutcomes(records, results, outcomes), [records, results, outcomes]);
  const f = cmp.followed;
  const o = cmp.overridden;
  const totalUnits = f.units + o.units;
  const accuracy = f.modeledCents ? f.realizedCents / f.modeledCents : null;
  const realizedUplift = f.realizedCents - f.baselineCents;

  const onFile = async (file: File) => {
    const res = parseOutcomesCsv(await file.text(), records);
    setErrors(res.errors);
    if (res.outcomes.length) setUploaded({ name: file.name, outcomes: res.outcomes });
  };

  return (
    <div className="stack">
      <section className="headline row">
        <div>
          <p className="eyebrow">Results · recommended vs what actually happened</p>
          <h1>Prove it: did following the recommendation earn more?</h1>
          <p className="lede">
            Upload what each lot actually sold for. The app matches it to the recommendation that was made and reports realized recovery
            for lots that followed it versus lots that did not.
          </p>
        </div>
        <div className="actions">
          <label className="btn primary">
            Upload outcomes CSV
            <input type="file" accept=".csv,text/csv" className="visually-hidden" onChange={(e) => { const x = e.target.files?.[0]; if (x) void onFile(x); e.target.value = ''; }} />
          </label>
          <button className="btn ghost" onClick={() => void downloadText('outcomes_template.csv', `${OUTCOME_COLUMNS.join(',')}\n${records[0]?.recordId ?? 'L-000001'},off_price,12,184.50\n`)}>Outcomes template</button>
          {uploaded && <button className="btn ghost" onClick={() => { setUploaded(null); setErrors([]); }}>Back to simulated</button>}
        </div>
      </section>

      {uploaded ? (
        <p className="scope-note">Showing actual outcomes from <strong>{uploaded.name}</strong>: {fmtInt(cmp.matchedLots)} lots matched to comparable recommendations.</p>
      ) : (
        <SimulatedNote>
          No outcomes uploaded, so these results are generated for the demo: teams follow the recommendation on{' '}
          <label className="inline-field">
            <input type="number" min={0} max={100} value={followRate} onChange={(e) => setFollowRate(Math.max(0, Math.min(100, Number(e.target.value) || 0)))} aria-label="Simulated follow rate percent" />%
          </label>{' '}
          of lots that needed a change. Stores sell a little less, and buyers and vendors pay a little less, than the default assumptions say, so you can see what recalibration looks like. A pilot replaces this with real sales.
        </SimulatedNote>
      )}
      {errors.length > 0 && (
        <section className="card">
          <h3>{fmtInt(errors.length)} outcome rows could not be used</h3>
          <div className="table-wrap short">
            <table className="table compact">
              <thead><tr><th className="num">Line</th><th>Lot</th><th>Field</th><th>Problem</th></tr></thead>
              <tbody>{errors.slice(0, 100).map((e, i) => <tr key={i}><td className="num">{e.line}</td><td className="mono">{e.recordId ?? '—'}</td><td className="mono">{e.field ?? '—'}</td><td>{e.message}</td></tr>)}</tbody>
            </table>
          </div>
        </section>
      )}

      <div className="kpis hero-row">
        <Kpi hero label="Follow rate" value={fmtPct(totalUnits ? f.units / totalUnits : null)} sub={`${fmtInt(f.units)} of ${fmtInt(totalUnits)} units went where recommended (including lots already on the best route)`} />
        <Kpi hero label="Realized recovery: followed vs not" value={fmtPct(rate(f, 'realizedCents'))}
          delta={rate(f, 'realizedCents') !== null && rate(o, 'realizedCents') !== null ? `${((rate(f, 'realizedCents')! - rate(o, 'realizedCents')!) * 100).toFixed(1)} pts vs overrides` : undefined}
          tone="good" sub={`${fmtPct(rate(o, 'realizedCents'))} where teams kept today's route`} />
        <Kpi hero label="Realized uplift on followed lots" value={fmtSignedMoney(realizedUplift)} tone={realizedUplift >= 0 ? 'good' : 'bad'}
          sub={`Actual net vs the modeled value of today's route for the same ${fmtInt(f.lots)} lots`} />
      </div>
      <div className="kpis">
        <Kpi label="Model accuracy (followed lots)" value={accuracy === null ? 'N/A' : `${(accuracy * 100).toFixed(0)}%`} sub="Realized ÷ modeled. Near 100% means the assumptions hold." />
        <Kpi label="Net per unit, followed" value={fmtMoney(perUnit(f), true)} sub={`${fmtMoney(perUnit(o), true)} per unit when overridden`} />
        <Kpi label="Lots matched" value={fmtInt(cmp.matchedLots)} sub="Outcomes for lots without a valid baseline are left out" />
      </div>

      <PairedBars
        title="Modeled vs realized net recovery by channel used"
        subtitle="Where the gap is large, the assumptions for that channel need recalibrating."
        labelA="Modeled" labelB="Realized"
        rows={cmp.byChannel.map((c) => ({ key: c.channel, label: CHANNEL_SHORT[c.channel], a: c.modeledCents, b: c.realizedCents }))}
        format={(v) => fmtMoney(v)}
      />
    </div>
  );
}
