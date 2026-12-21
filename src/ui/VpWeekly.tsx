import { useMemo } from 'react';
import { breakdown, byCategory, byRegion, byWarehouse, summarize, type Breakdown } from '../engine/metrics';
import type { EngineSettings, InventoryRecord, RecordResult } from '../engine/types';
import { categoryLabel } from '../data/synthetic';
import { asOfDate, approvalState, TREND_WEEKS, weekEndingLabel, weeklyTrend, type Approvals, type WeekPoint } from '../state/daily';
import { FromTo, Kpi } from './components';
import { fmtInt, fmtMoney, fmtPct, fmtSignedMoney } from './format';
import { LineChart, Sparkline } from './LineChart';

interface Props {
  records: InventoryRecord[];
  results: RecordResult[];
  settings: EngineSettings;
  approvals: Approvals;
  onApprovals: () => void;
  onDc: (dc: string) => void;
}

const pts = (a: number | null, b: number | null) =>
  a === null || b === null ? undefined : `${b - a >= 0 ? '+' : ''}${((b - a) * 100).toFixed(1)} pts`;
const rate = (b: Breakdown, which: 'baseline' | 'optimized') => (b.costCents ? (which === 'baseline' ? b.baselineNetCents : b.optimizedNetCents) / b.costCents : null);

export function VpWeekly({ records, results, settings, approvals, onApprovals, onDc }: Props) {
  const asOf = useMemo(() => asOfDate(records), [records]);
  const s = useMemo(() => summarize(records, results), [records, results]);
  const trend = useMemo(() => (asOf ? weeklyTrend(records, results, asOf).get('all') ?? [] : []), [records, results, asOf]);
  const regionTrend = useMemo(() => (asOf ? weeklyTrend(records, results, asOf, byRegion) : new Map<string, WeekPoint[]>()), [records, results, asOf]);
  const dcTrend = useMemo(() => (asOf ? weeklyTrend(records, results, asOf, byWarehouse) : new Map<string, WeekPoint[]>()), [records, results, asOf]);
  const regions = useMemo(() => breakdown(records, results, byRegion).sort((a, b) => b.incrementalCents - a.incrementalCents), [records, results]);
  const dcs = useMemo(() => breakdown(records, results, byWarehouse).sort((a, b) => a.key.localeCompare(b.key)), [records, results]);
  const depts = useMemo(() => breakdown(records, results, byCategory).sort((a, b) => b.incrementalCents - a.incrementalCents), [records, results]);
  const pending = useMemo(() => results.filter((r) => approvalState(r, approvals) === 'pending'), [results, approvals]);

  if (records.length === 0) return <p className="empty card">No lots in the data.</p>;
  const last = trend[TREND_WEEKS - 1];
  const prev = trend[TREND_WEEKS - 2];
  const worstSendBack = [...dcs].sort((a, b) => b.sendBackCostCents - a.sendBackCostCents)[0];
  const topDept = depts[0];

  return (
    <div className="stack">
      <section className="page-head">
        <div>
          <p className="eyebrow">Weekly recovery review{asOf ? ` · week ending ${weekEndingLabel(TREND_WEEKS - 1, asOf)}` : ''}</p>
          <h1>{fmtSignedMoney(s.incrementalCents)} more recoverable across {fmtInt(s.comparableUnitCount)} excess units</h1>
          <p className="lede">
            Last {TREND_WEEKS} weeks of excess identified in stores and received at warehouses. Modeled from today's routing versus the
            recommended channel, using the current controls. It is not realized savings: the Results page tracks what actually sold.
          </p>
        </div>
      </section>

      <div className="kpis hero-row">
        <Kpi hero label="Recovery rate" value={fmtPct(s.optimizedRate)} delta={pts(s.baselineRate, s.optimizedRate)} tone="good"
          sub={<FromTo from={`${fmtPct(s.baselineRate)} today`} to="recommended" />} />
        <Kpi hero label="Recovered per unit" value={fmtMoney(s.optimizedPerUnitCents, true)}
          delta={s.baselinePerUnitCents !== null && s.optimizedPerUnitCents !== null ? `${fmtSignedMoney(Math.round(s.optimizedPerUnitCents - s.baselinePerUnitCents))} per unit` : undefined}
          tone="good" sub={<FromTo from={`${fmtMoney(s.baselinePerUnitCents, true)} today`} to="recommended" />} />
        <Kpi hero label="Avoidable send-back cost" value={fmtMoney(s.sendBackCostCents)} tone="bad" delta={`${fmtInt(s.sendBackUnitCount)} units`}
          sub="Round-trip freight on warehouse stock whose best home was a store. Deciding at the store avoids it." />
      </div>

      <div className="kpis">
        <button className="kpi kpi-button" onClick={onApprovals}>
          <div className="kpi-label">Waiting for your approval</div>
          <div className="kpi-value">{fmtInt(pending.length)}</div>
          <div className="kpi-sub">Route changes on lots worth {fmtMoney(settings.approvalLotRetailCents)}+ at retail · Review →</div>
        </button>
        <Kpi label="Latest week" value={fmtPct(last?.optimizedRate ?? null)}
          delta={prev ? pts(prev.optimizedRate, last?.optimizedRate ?? null) : undefined} tone="neutral"
          sub={`Recommended rate on ${fmtInt(last?.units ?? 0)} units, vs prior week`} />
        <Kpi label="High-value units in flat pallets" value={fmtInt(s.highValueInFlatPalletUnits)} sub={`Retail ${fmtMoney(settings.highValueRetailCents)}+ sold with no item list`} />
        <Kpi label="Data to fix" value={fmtInt(s.missingCostCount + s.flagCounts.invalid_baseline)}
          sub={`${fmtInt(s.missingCostCount)} lots missing cost · ${fmtInt(s.flagCounts.invalid_baseline)} with no valid route today`} />
      </div>

      <div className="grid-2 wide-left">
        <LineChart
          title="Recovery rate by week"
          subtitle="Net recovery as a share of cost, by the week each lot was identified as excess"
          xLabels={trend.map((t) => t.label)}
          series={[
            { key: 'today', label: 'Today', tone: 'a', values: trend.map((t) => t.baselineRate) },
            { key: 'rec', label: 'Recommended', tone: 'b', values: trend.map((t) => t.optimizedRate) },
          ]}
          format={(v) => `${(v * 100).toFixed(0)}%`}
        />
        <section className="card focus">
          <header className="card-head"><h3>To discuss this week</h3></header>
          <ol className="focus-list">
            {topDept && (
              <li><strong>{categoryLabel(topDept.key)}</strong> is the biggest lever: {fmtSignedMoney(topDept.incrementalCents)} more, recovery {fmtPct(rate(topDept, 'baseline'))} → {fmtPct(rate(topDept, 'optimized'))}.</li>
            )}
            {worstSendBack && worstSendBack.sendBackCostCents > 0 && (
              <li><button className="btn link" onClick={() => onDc(worstSendBack.key)}>{worstSendBack.key}</button> has the most send-back cost ({fmtMoney(worstSendBack.sendBackCostCents)}). Its stores are shipping goods that sell better on their own floor.</li>
            )}
            {pending.length > 0 && (
              <li><button className="btn link" onClick={onApprovals}>{fmtInt(pending.length)} high-value lots</button> are held until you approve or reject the new route.</li>
            )}
            {s.missingCostCount > 0 && (
              <li>{fmtInt(s.missingCostCount)} lots arrived without a unit cost. They are left out of every rate until the cost is filled in.</li>
            )}
          </ol>
        </section>
      </div>

      <TrendTable title="Regions" subtitle="Stores grouped by region, with the warehouse lots they feed" rows={regions} trend={regionTrend} />
      <TrendTable title="Distribution centers" subtitle="Each DC with the stores it serves. Select one to open its daily view." rows={dcs} trend={dcTrend} onPick={onDc} />
    </div>
  );
}

function TrendTable({ title, subtitle, rows, trend, onPick }: {
  title: string;
  subtitle: string;
  rows: Breakdown[];
  trend: Map<string, WeekPoint[]>;
  onPick?: (key: string) => void;
}) {
  const max = Math.max(1, ...rows.map((r) => r.incrementalCents));
  return (
    <section className="card flush">
      <header className="card-head pad"><div><h3>{title}</h3><p className="muted small">{subtitle}</p></div></header>
      <div className="table-wrap">
        <table className="table">
          <thead><tr>
            <th>{title === 'Regions' ? 'Region' : 'DC'}</th><th className="num">Units</th><th className="num">Recovery today</th><th className="num">Recommended</th>
            <th className="num">Per unit</th><th className="num">Send-back cost</th><th className="num">Added recovery</th><th className="bar-col" aria-label="Added recovery bar" />
            <th>Weekly added recovery</th>
          </tr></thead>
          <tbody>
            {rows.map((b) => {
              const weeks = trend.get(b.key) ?? [];
              return (
                <tr key={b.key} className={onPick ? 'clickable' : undefined} onClick={onPick ? () => onPick(b.key) : undefined}>
                  <td className="strong">{onPick ? <button className="btn link" onClick={(e) => { e.stopPropagation(); onPick(b.key); }}>{b.key}</button> : b.key}</td>
                  <td className="num">{fmtInt(b.unitCount)}</td>
                  <td className="num muted">{fmtPct(rate(b, 'baseline'))}</td>
                  <td className="num strong">{fmtPct(rate(b, 'optimized'))}</td>
                  <td className="num">{fmtMoney(b.unitCount ? b.optimizedNetCents / b.unitCount : null, true)}</td>
                  <td className="num money-bad">{fmtMoney(b.sendBackCostCents)}</td>
                  <td className="num money-good">{fmtSignedMoney(b.incrementalCents)}</td>
                  <td className="bar-col"><span className="inline-bar"><i style={{ width: `${(Math.max(0, b.incrementalCents) / max) * 100}%` }} /></span></td>
                  <td><Sparkline values={weeks.map((w) => w.incrementalCents)} label={`Weekly added recovery for ${b.key}, latest ${fmtSignedMoney(weeks.at(-1)?.incrementalCents ?? 0)}`} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
