import { CHANNEL_LABELS } from '../engine/channels';
import { breakdown, byCategory, byRecommendedChannel, summarize } from '../engine/metrics';
import type { ChannelId, FlagCode, InventoryRecord, RecordResult } from '../engine/types';
import type { ExceptionFilter } from '../state/filters';
import { BarChart } from './BarChart';
import { fmtInt, fmtMoney, fmtPct, fmtSignedMoney } from './format';
import { FLAG_LABELS, FLAG_TONE } from './labels';

interface Props {
  records: InventoryRecord[];
  results: RecordResult[];
  totalRecordCount: number;
  onDrill: (exception: ExceptionFilter) => void;
}

export function Dashboard({ records, results, totalRecordCount, onDrill }: Props) {
  const s = summarize(records, results);
  const cat = breakdown(records, results, byCategory);
  const chan = breakdown(records, results, byRecommendedChannel);
  const filtered = records.length !== totalRecordCount;

  if (records.length === 0) {
    return <p className="empty card">No lots match these filters.</p>;
  }

  return (
    <div className="stack">
      <p className="scope-note">
        {filtered ? `Showing ${fmtInt(s.recordCount)} of ${fmtInt(totalRecordCount)} lots.` : `All ${fmtInt(s.recordCount)} lots.`}{' '}
        Uplift compares {fmtInt(s.comparableCount)} lots with a valid baseline; {fmtInt(s.excludedCount)} lots
        ({fmtMoney(s.excludedCostCents)} at cost) are excluded until reviewed. All figures are modeled from the
        current assumptions, not realized savings.
      </p>

      <div className="kpis">
        <Kpi label="Total inventory at cost" value={fmtMoney(s.totalInventoryCostCents)} sub={`${fmtInt(s.unitCount)} units in ${fmtInt(s.recordCount)} lots`} />
        <Kpi label="Comparable inventory at cost" value={fmtMoney(s.comparableCostCents)} sub="Basis for recovery rates" />
        <Kpi label="Baseline net recovery" value={fmtMoney(s.baselineNetCents)} sub={`${fmtPct(s.baselineRate)} recovery rate`} />
        <Kpi label="Optimized net recovery" value={fmtMoney(s.optimizedNetCents)} sub={`${fmtPct(s.optimizedRate)} recovery rate`} />
        <Kpi label="Incremental opportunity" value={fmtSignedMoney(s.incrementalCents)} sub={`${fmtInt(s.changedRecommendationCount)} lots would change channel`} accent />
        <Kpi label="Flagged lots" value={fmtInt(s.flaggedRecordCount)} sub={`${fmtInt(s.flaggedUnitCount)} units`} />
      </div>

      <div className="grid-2">
        <BarChart
          title="Incremental opportunity by category"
          rows={cat.map((b) => ({
            key: b.key,
            label: b.key.charAt(0).toUpperCase() + b.key.slice(1),
            value: b.incrementalCents,
            detail: `${fmtInt(b.recordCount)} lots · baseline ${fmtMoney(b.baselineNetCents)} → optimized ${fmtMoney(b.optimizedNetCents)}`,
          }))}
          format={fmtSignedMoney}
        />
        <BarChart
          title="Optimized net recovery by recommended channel"
          rows={chan
            .sort((a, b) => b.optimizedNetCents - a.optimizedNetCents)
            .map((b) => ({
              key: b.key,
              label: CHANNEL_LABELS[b.key as ChannelId],
              value: b.optimizedNetCents,
              detail: `${fmtInt(b.recordCount)} lots · ${fmtMoney(b.costCents)} at cost · ${fmtSignedMoney(b.incrementalCents)} vs current routing`,
            }))}
          format={(v) => fmtMoney(v)}
        />
      </div>

      <section className="card">
        <header className="card-head"><h3>Exceptions</h3></header>
        <table className="table compact">
          <thead><tr><th>Flag</th><th className="num">Lots</th><th>What it means</th><th /></tr></thead>
          <tbody>
            {(Object.keys(FLAG_LABELS) as FlagCode[]).map((f) => (
              <tr key={f}>
                <td><span className={`badge ${FLAG_TONE[f]}`}>{FLAG_LABELS[f]}</span></td>
                <td className="num">{fmtInt(s.flagCounts[f])}</td>
                <td className="muted">{FLAG_HELP[f]}</td>
                <td className="num">
                  <button className="btn link" disabled={s.flagCounts[f] === 0} onClick={() => onDrill(f)}>View lots</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

const FLAG_HELP: Record<FlagCode, string> = {
  material_uplift: 'Recommended channel beats current routing by at least the material threshold.',
  invalid_baseline: 'Current routing is missing, not allowed or cannot be valued. Excluded from uplift.',
  no_eligible_channel: 'No channel is both allowed and eligible. Needs a person to decide.',
  missing_assumptions: 'An allowed channel has no assumption row for this category, condition and age.',
};

function Kpi({ label, value, sub, accent }: { label: string; value: string; sub: string; accent?: boolean }) {
  return (
    <div className={`kpi${accent ? ' accent' : ''}`}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      <div className="kpi-sub">{sub}</div>
    </div>
  );
}
