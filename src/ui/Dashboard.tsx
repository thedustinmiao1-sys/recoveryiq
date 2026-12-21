import { CHANNEL_ORDER, CHANNEL_SHORT } from '../engine/channels';
import { breakdown, byCategory, byWarehouse, summarize } from '../engine/metrics';
import type { ChannelId, EngineSettings, FlagCode, InventoryRecord, RecordResult } from '../engine/types';
import { categoryLabel } from '../data/synthetic';
import type { ExceptionFilter } from '../state/filters';
import { BarChart } from './BarChart';
import { FromTo, Kpi, PairedBars } from './components';
import { fmtInt, fmtMoney, fmtPct, fmtSignedMoney } from './format';
import { FLAG_LABELS, FLAG_TONE } from './labels';

interface Props {
  records: InventoryRecord[];
  results: RecordResult[];
  totalRecordCount: number;
  settings: EngineSettings;
  onDrill: (exception: ExceptionFilter) => void;
}

const pts = (a: number | null, b: number | null) =>
  a === null || b === null ? undefined : `${b - a >= 0 ? '+' : ''}${((b - a) * 100).toFixed(1)} pts`;

export function Dashboard({ records, results, totalRecordCount, settings, onDrill }: Props) {
  if (records.length === 0) return <p className="empty card">No lots match these filters.</p>;
  const s = summarize(records, results);
  const cat = breakdown(records, results, byCategory);
  const wh = breakdown(records, results, byWarehouse).sort((a, b) => a.key.localeCompare(b.key));
  const filtered = records.length !== totalRecordCount;

  // Units by channel: today's routing vs the recommendation (comparable lots only).
  const mix = new Map<ChannelId, { a: number; b: number }>(CHANNEL_ORDER.map((c) => [c, { a: 0, b: 0 }]));
  records.forEach((r, i) => {
    const res = results[i];
    if (!res.comparable) return;
    mix.get(r.currentChannel!)!.a += r.quantity;
    mix.get(res.recommendedChannel!)!.b += r.quantity;
  });

  return (
    <div className="stack">
      <section className="headline">
        <div>
          <p className="eyebrow">{filtered ? `${fmtInt(s.recordCount)} of ${fmtInt(totalRecordCount)} lots selected` : 'All stores and warehouses · one-month snapshot'}</p>
          <h1>
            {fmtSignedMoney(s.incrementalCents)} more recovered on {fmtInt(s.comparableUnitCount)} excess units
          </h1>
          <p className="lede">
            Modeled from today's routing versus the recommended channel for each lot, using the current assumptions. Not realized
            savings. {fmtInt(s.excludedCount)} lots ({fmtMoney(s.excludedCostCents)} at cost) have no valid baseline and are left out
            until reviewed.
          </p>
        </div>
      </section>

      <div className="kpis hero-row">
        <Kpi hero label="Recovery rate" value={fmtPct(s.optimizedRate)} delta={pts(s.baselineRate, s.optimizedRate)} tone="good"
          sub={<FromTo from={`${fmtPct(s.baselineRate)} today`} to="recommended" />} />
        <Kpi hero label="Net recovered per unit" value={fmtMoney(s.optimizedPerUnitCents, true)}
          delta={s.baselinePerUnitCents !== null && s.optimizedPerUnitCents !== null ? `${fmtSignedMoney(Math.round(s.optimizedPerUnitCents - s.baselinePerUnitCents))} per unit` : undefined}
          tone="good" sub={<FromTo from={`${fmtMoney(s.baselinePerUnitCents, true)} today`} to="recommended" />} />
        <Kpi hero label="Avoidable send-back cost" value={fmtMoney(s.sendBackCostCents)} tone="bad"
          delta={`${fmtInt(s.sendBackUnitCount)} units`}
          sub={`Round-trip freight on warehouse stock that belongs in a store (${fmtMoney(settings.storeToWarehouseCents + settings.warehouseToStoreCents, true)} per unit). Scoring at the store avoids it.`} />
      </div>
      <div className="kpis">
        <Kpi label="Excess inventory at cost" value={fmtMoney(s.totalInventoryCostCents)} sub={`${fmtInt(s.unitCount)} units in ${fmtInt(s.recordCount)} lots`} />
        <Kpi label="Net recovery today" value={fmtMoney(s.baselineNetCents)} sub={`On ${fmtMoney(s.comparableCostCents)} comparable cost`} />
        <Kpi label="Net recovery recommended" value={fmtMoney(s.optimizedNetCents)} sub={`${fmtInt(s.changedRecommendationCount)} lots change channel`} />
        <Kpi label={`High-value units in flat pallets`} value={fmtInt(s.highValueInFlatPalletUnits)} sub={`Retail ${fmtMoney(settings.highValueRetailCents)}+ sold with no item list`} />
      </div>

      <div className="grid-2">
        <BarChart
          title="Where the money is: added recovery by category"
          rows={cat.map((b) => ({
            key: b.key,
            label: categoryLabel(b.key),
            value: b.incrementalCents,
            detail: `${fmtInt(b.unitCount)} units · recovery ${fmtPct(b.costCents ? b.baselineNetCents / b.costCents : null)} → ${fmtPct(b.costCents ? b.optimizedNetCents / b.costCents : null)}`,
          }))}
          format={fmtSignedMoney}
        />
        <PairedBars
          title="Units by channel"
          subtitle="Today's routing compared with the recommendation"
          labelA="Today" labelB="Recommended"
          rows={CHANNEL_ORDER.map((c) => ({ key: c, label: CHANNEL_SHORT[c], ...mix.get(c)! })).filter((r) => r.a + r.b > 0)}
          format={fmtInt}
        />
      </div>

      <section className="card flush">
        <header className="card-head pad"><div><h3>Network by warehouse</h3><p className="muted small">Each warehouse with the stores it serves.</p></div></header>
        <div className="table-wrap">
          <table className="table">
            <thead><tr>
              <th>Warehouse</th><th className="num">Units</th><th className="num">Recovery today</th><th className="num">Recommended</th>
              <th className="num">Added recovery</th><th className="num">Send-back cost</th><th className="bar-col">Added recovery</th>
            </tr></thead>
            <tbody>
              {wh.map((b) => {
                const max = Math.max(...wh.map((x) => x.incrementalCents), 1);
                return (
                  <tr key={b.key}>
                    <td className="strong mono">{b.key}</td>
                    <td className="num">{fmtInt(b.unitCount)}</td>
                    <td className="num">{fmtPct(b.costCents ? b.baselineNetCents / b.costCents : null)}</td>
                    <td className="num strong">{fmtPct(b.costCents ? b.optimizedNetCents / b.costCents : null)}</td>
                    <td className="num">{fmtSignedMoney(b.incrementalCents)}</td>
                    <td className="num">{fmtMoney(b.sendBackCostCents)}</td>
                    <td className="bar-col"><span className="inline-bar"><i style={{ width: `${Math.max(0, b.incrementalCents) / max * 100}%` }} /></span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <header className="card-head"><h3>Exceptions</h3></header>
        <table className="table compact">
          <thead><tr><th>Flag</th><th className="num">Lots</th><th>What it means</th><th /></tr></thead>
          <tbody>
            {(Object.keys(FLAG_LABELS) as FlagCode[]).map((f) => (
              <tr key={f}>
                <td><span className={`badge ${FLAG_TONE[f]}`}>{FLAG_LABELS[f]}</span></td>
                <td className="num">{fmtInt(s.flagCounts[f])}</td>
                <td className="muted">{FLAG_HELP[f](settings)}</td>
                <td className="num"><button className="btn link" disabled={s.flagCounts[f] === 0} onClick={() => onDrill(f)}>View lots</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

const FLAG_HELP: Record<FlagCode, (s: EngineSettings) => string> = {
  send_back: () => 'Warehouse lot whose best channel is a store. It paid freight to come in and will pay again to go back.',
  high_value_in_flat_pallet: (s) => `Retail ${fmtMoney(s.highValueRetailCents)} or more, headed to a flat pallet where it earns the same as a $40 shirt.`,
  material_uplift: (s) => `Recommended channel beats today's route by at least ${fmtMoney(s.materialUpliftThresholdCents)} for the lot.`,
  invalid_baseline: () => "Today's route is missing, not allowed or cannot be valued. Excluded from uplift.",
  no_eligible_channel: () => 'No channel is both allowed and eligible. Needs a person to decide.',
  missing_assumptions: () => 'An allowed channel has no assumption row for this category, condition and age.',
  missing_cost: () => 'Unit cost is blank in the source file. Cost-based channels cannot be valued and the lot is excluded from uplift.',
  needs_approval: (s) => `Recommendation changes the route of a lot worth ${fmtMoney(s.approvalLotRetailCents)} or more at retail. A VP signs off first.`,
};
