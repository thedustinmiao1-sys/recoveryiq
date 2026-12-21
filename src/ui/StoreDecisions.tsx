import { useMemo, useState } from 'react';
import { CHANNEL_SHORT } from '../engine/channels';
import { actionFor, type Action } from '../state/actions';
import type { EngineSettings, InventoryRecord, RecordResult } from '../engine/types';
import { isWarehouseLocation } from '../engine/types';
import { categoryLabel } from '../data/synthetic';
import { BarChart } from './BarChart';
import { Kpi } from './components';
import { fmtInt, fmtMoney, fmtSignedMoney } from './format';


const ACTIONS: Record<Action, { label: string; help: string }> = {
  stop: { label: 'Stop the shipment', help: 'Headed to a warehouse today, but worth more kept in a store or transferred.' },
  ship: { label: 'Ship it now', help: 'Planned to stay in store, but a warehouse channel recovers more (usually aged stock).' },
  reroute: { label: 'Change the outbound channel', help: 'Ships either way, but to a better channel: manifested instead of flat, or vendor credit.' },
  keep_plan: { label: 'No change', help: "Today's plan is already the best option." },
};

interface Props {
  records: InventoryRecord[];
  results: RecordResult[];
  settings: EngineSettings;
  onOpen: (id: string) => void;
}

export function StoreDecisions({ records, results, settings, onOpen }: Props) {
  const [action, setAction] = useState<Action | 'all'>('stop');

  const rows = useMemo(() => {
    const out: { rec: InventoryRecord; res: RecordResult; action: Action }[] = [];
    records.forEach((rec, i) => {
      if (isWarehouseLocation(rec.locationId)) return;
      const a = actionFor(rec, results[i]);
      if (a) out.push({ rec, res: results[i], action: a });
    });
    return out;
  }, [records, results]);

  const totals = useMemo(() => {
    const t = Object.fromEntries((Object.keys(ACTIONS) as Action[]).map((a) => [a, { lots: 0, units: 0, uplift: 0, highValueUnits: 0 }])) as Record<Action, { lots: number; units: number; uplift: number; highValueUnits: number }>;
    for (const r of rows) {
      const x = t[r.action];
      x.lots++;
      x.units += r.rec.quantity;
      x.uplift += r.res.upliftCents!;
      if (r.rec.originalRetailCents >= settings.highValueRetailCents) x.highValueUnits += r.rec.quantity;
    }
    return t;
  }, [rows, settings.highValueRetailCents]);

  const byRegion = useMemo(() => {
    const m = new Map<string, { uplift: number; units: number }>();
    for (const r of rows) {
      if (r.action !== 'stop') continue;
      const k = r.rec.region ?? 'Unassigned';
      const g = m.get(k) ?? { uplift: 0, units: 0 };
      g.uplift += r.res.upliftCents!;
      g.units += r.rec.quantity;
      m.set(k, g);
    }
    return [...m.entries()].sort((a, b) => b[1].uplift - a[1].uplift);
  }, [rows]);

  const queue = rows
    .filter((r) => (action === 'all' ? r.action !== 'keep_plan' : r.action === action))
    .sort((a, b) => b.res.upliftCents! - a.res.upliftCents!)
    .slice(0, 50);

  if (rows.length === 0) return <p className="empty card">No store lots match these filters.</p>;
  const scoredUnits = rows.reduce((a, r) => a + r.rec.quantity, 0);
  const freightAvoided = totals.stop.units * settings.storeToWarehouseCents;

  return (
    <div className="stack">
      <section className="headline">
        <div>
          <p className="eyebrow">Stores · decide before it ships</p>
          <h1>{fmtInt(totals.stop.units)} units should never leave the store</h1>
          <p className="lede">
            Every excess lot at a store is scored before it is packed. Stopping the wrong shipments keeps high-value goods on the
            sales floor, avoids {fmtMoney(freightAvoided)} in outbound freight, and prevents the costly trip back later.
          </p>
        </div>
      </section>

      <div className="kpis">
        {(['stop', 'ship', 'reroute'] as Action[]).map((a) => (
          <button key={a} className={`kpi kpi-button${action === a ? ' selected' : ''}`} onClick={() => setAction(a)} aria-pressed={action === a}>
            <div className="kpi-label">{ACTIONS[a].label}</div>
            <div className="kpi-value">{fmtSignedMoney(totals[a].uplift)}</div>
            <div className="kpi-sub">{fmtInt(totals[a].units)} units in {fmtInt(totals[a].lots)} lots{a === 'stop' && totals.stop.highValueUnits ? ` · ${fmtInt(totals.stop.highValueUnits)} high-value` : ''}</div>
            <div className="kpi-sub muted">{ACTIONS[a].help}</div>
          </button>
        ))}
        <Kpi label="Store excess scored" value={fmtInt(scoredUnits)} sub={`${fmtInt(totals.keep_plan.units)} units already on the best plan`} />
      </div>

      <div className="grid-2 wide-left">
        <section className="card flush">
          <header className="card-head pad">
            <div>
              <h3>Decision queue: {action === 'all' ? 'all changes' : ACTIONS[action].label.toLowerCase()}</h3>
              <p className="muted small">Top 50 by added recovery. Select a lot for the full channel comparison.</p>
            </div>
            <label className="field">
              <span className="visually-hidden">Show</span>
              <select value={action} onChange={(e) => setAction(e.target.value as Action | 'all')}>
                <option value="all">All changes</option>
                {(['stop', 'ship', 'reroute'] as Action[]).map((a) => <option key={a} value={a}>{ACTIONS[a].label}</option>)}
              </select>
            </label>
          </header>
          {queue.length === 0 ? <p className="empty">Nothing to change here.</p> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Store</th><th>Item</th><th className="num">Retail</th><th className="num">Qty</th><th>Today</th><th>Recommended</th><th className="num">Added</th></tr></thead>
                <tbody>
                  {queue.map(({ rec, res }) => (
                    <tr key={rec.recordId} className="clickable" onClick={() => onOpen(rec.recordId)}>
                      <td><div className="mono">{rec.locationId}</div><div className="muted small">{rec.region}</div></td>
                      <td>
                        <button className="btn link" onClick={(e) => { e.stopPropagation(); onOpen(rec.recordId); }}>{rec.productName}</button>
                        <div className="muted small">{categoryLabel(rec.category)} · {rec.condition.replace('_', ' ')} · {rec.ageDays}d</div>
                      </td>
                      <td className="num">{fmtMoney(rec.originalRetailCents)}{rec.originalRetailCents >= settings.highValueRetailCents && <div><span className="badge critical">High value</span></div>}</td>
                      <td className="num">{fmtInt(rec.quantity)}</td>
                      <td>{CHANNEL_SHORT[rec.currentChannel!]}</td>
                      <td className="strong">{CHANNEL_SHORT[res.recommendedChannel!]}</td>
                      <td className="num strong">{fmtSignedMoney(res.upliftCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        <BarChart
          title="Shipments to stop, by region"
          rows={byRegion.map(([k, v]) => ({ key: k, label: k, value: v.uplift, detail: `${fmtInt(v.units)} units kept in store` }))}
          format={fmtSignedMoney}
          empty="No shipments to stop in this selection."
        />
      </div>
    </div>
  );
}
