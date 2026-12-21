import { useMemo } from 'react';
import { BRAND_TIER_LABELS } from '../engine/types';
import { categoryLabel } from '../data/synthetic';
import { STARTING_BID_SHARE } from '../ops/model';
import { dcSnapshot, lotPool, suggestLots, type LotSuggestion } from '../ops/selectors';
import { buildLot, type Lot } from '../ops/state';
import { Kpi } from './components';
import { useWs } from './ctx';
import { downloadText, fmtInt, fmtMoney, fmtSignedMoney } from './format';
import { ReadOnlyNote } from './ReadOnly';

const LOT_STATUS: Record<Lot['status'], [string, string]> = { built: ['Built', 'neutral'], listed: ['Listed', 'info'], sold: ['Sold', 'good'] };

export function LotBuilder() {
  const ws = useWs();
  const { app, dc } = ws;
  const ops = app.ops;
  const snap = useMemo(() => dcSnapshot(dc, app.records, ws.baseInbound, ops), [dc, app.records, ws.baseInbound, ops]);
  const pool = useMemo(() => lotPool(snap.onHand, app.records, app.results, ops), [snap.onHand, app.records, app.results, ops]);
  const suggestions = useMemo(() => suggestLots(pool, app.records, app.results), [pool, app.records, app.results]);
  const lots = ops.lots.filter((l) => l.dc === dc);
  const sorted = suggestions.filter((s) => s.kind === 'sorted');
  const sortingGain = sorted.reduce((a, s) => a + (s.mixedNetCents === null ? 0 : s.expectedNetCents - s.mixedNetCents), 0);

  const build = (s: LotSuggestion) => app.act((st, at) => buildLot(st, {
    dc, name: s.name, kind: s.kind, channel: s.channel, recordIds: s.indexes.map((i) => app.records[i].recordId), units: s.units, retailCents: s.retailCents,
    expectedGrossCents: s.expectedGrossCents, expectedNetCents: s.expectedNetCents, startingBidCents: s.startingBidCents, builtBy: ws.user.id,
  }, at));

  return (
    <div className="stack">
      <section className="page-head row">
        <div>
          <p className="eyebrow">Warehouse · lot builder</p>
          <h1>Sorting {dc}'s stock into {sorted.length} department lots adds {fmtSignedMoney(sortingGain)}</h1>
          <p className="lede">Separating, say, dresses from mixed apparel makes a lot buyers can price, so they bid more. RecoveryIQ proposes the groupings, an item-level manifest for the auction platform and a starting bid.</p>
        </div>
        <label className="field"><span>Distribution center</span>
          <select value={dc} onChange={(e) => ws.setDc(e.target.value)}>{ws.dcs.map((d) => <option key={d}>{d}</option>)}</select></label>
      </section>
      <ReadOnlyNote permission="build_lot" />

      <div className="kpis">
        <Kpi label="Units ready to lot" value={fmtInt(suggestions.reduce((a, s) => a + s.units, 0))} sub={`${fmtMoney(suggestions.reduce((a, s) => a + s.retailCents, 0))} at original retail`} />
        <Kpi label="Expected sale value" value={fmtMoney(suggestions.reduce((a, s) => a + s.expectedGrossCents, 0))} sub="Before freight and handling" />
        <Kpi label="Gain from sorting" value={fmtSignedMoney(sortingGain)} sub="Sorted department lots vs one mixed bulk lot, net" />
        <Kpi label="Lots built here" value={fmtInt(lots.length)} sub={`${fmtInt(lots.filter((l) => l.status === 'listed').length)} listed · ${fmtInt(lots.filter((l) => l.status === 'sold').length)} sold`} />
      </div>

      <section className="card flush">
        <header className="card-head pad"><div><h3>Suggested lots</h3><p className="muted small">Starting bid = {Math.round(STARTING_BID_SHARE * 100)}% of expected sale value, rounded down to $25. Both are editable assumptions, not market data.</p></div></header>
        {suggestions.length === 0 ? <p className="empty">Nothing left to lot at {dc}.</p> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Lot</th><th className="num">Items</th><th className="num">Units</th><th className="num">Retail</th><th className="num">Expected sale</th><th className="num">Net</th><th className="num">If mixed bulk</th><th className="num">Starting bid</th><th className="num" /></tr></thead>
              <tbody>
                {suggestions.map((s) => (
                  <tr key={s.key}>
                    <td><span className="pallet-name"><span className={`chip ${s.kind === 'sorted' ? 'man' : 'flat'}`}>{s.kind === 'sorted' ? 'Sorted' : 'Mixed'}</span>{s.name}</span></td>
                    <td className="num">{fmtInt(s.indexes.length)}</td>
                    <td className="num">{fmtInt(s.units)}</td>
                    <td className="num muted">{fmtMoney(s.retailCents)}</td>
                    <td className="num">{fmtMoney(s.expectedGrossCents)}</td>
                    <td className="num money-good strong">{fmtMoney(s.expectedNetCents)}</td>
                    <td className="num muted">{s.kind === 'mixed' ? '—' : s.mixedNetCents === null ? 'Not allowed' : fmtMoney(s.mixedNetCents)}</td>
                    <td className="num strong">{fmtMoney(s.startingBidCents)}</td>
                    <td className="num"><button className="btn small primary" disabled={!ws.allowed('build_lot')} onClick={() => build(s)}>Build lot</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card flush">
        <header className="card-head pad"><div><h3>Built lots at {dc}</h3><p className="muted small">Download the manifest to upload to the B2B auction platform. Liquidation sales lists and sells them.</p></div></header>
        {lots.length === 0 ? <p className="empty">No lots built yet.</p> : <LotTable lots={lots} />}
      </section>
    </div>
  );
}

export function LotTable({ lots, actions }: { lots: Lot[]; actions?: (l: Lot) => React.ReactNode }) {
  const ws = useWs();
  return (
    <div className="table-wrap">
      <table className="table">
        <thead><tr><th>Lot</th><th className="num">Units</th><th className="num">Expected sale</th><th className="num">Starting bid</th><th className="num">Sold for</th><th>Status</th><th className="num" /></tr></thead>
        <tbody>
          {lots.map((l) => (
            <tr key={l.id}>
              <td><span className="mono">{l.id}</span><div>{l.name}</div></td>
              <td className="num">{fmtInt(l.units)}</td>
              <td className="num">{fmtMoney(l.expectedGrossCents)}</td>
              <td className="num">{fmtMoney(l.startingBidCents)}</td>
              <td className="num">{l.salePriceCents != null ? <span className={l.salePriceCents >= l.expectedGrossCents ? 'money-good' : 'money-bad'}>{fmtMoney(l.salePriceCents)}</span> : '—'}</td>
              <td><span className={`badge ${LOT_STATUS[l.status][1]}`}>{LOT_STATUS[l.status][0]}</span></td>
              <td className="num"><span className="row-actions">{actions?.(l)}<button className="btn link" onClick={() => void downloadText(`${l.id}_manifest.csv`, manifestCsv(l, ws))}>Manifest</button></span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Item-level manifest: what is in the lot, by UPC/SKU, at what retail. */
function manifestCsv(l: Lot, ws: ReturnType<typeof useWs>) {
  const cell = (v: string | number) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const rows: (string | number)[][] = [
    ['lot_id', 'sku', 'description', 'department', 'class', 'brand_tier', 'vendor', 'size', 'color', 'condition', 'units', 'unit_retail', 'extended_retail'],
  ];
  for (const id of l.recordIds) {
    const r = ws.app.records[ws.index.get(id)!];
    rows.push([l.id, r.sku, r.productName, categoryLabel(r.category), r.className ?? '', r.brandTier ? BRAND_TIER_LABELS[r.brandTier] : '', r.vendor ?? '', r.size ?? '', r.color ?? '', r.condition,
      r.quantity, (r.originalRetailCents / 100).toFixed(2), ((r.originalRetailCents * r.quantity) / 100).toFixed(2)]);
  }
  rows.push([], ['lot_total', '', '', '', '', '', '', '', '', '', l.units, '', (l.retailCents / 100).toFixed(2)], ['starting_bid', (l.startingBidCents / 100).toFixed(2)]);
  return rows.map((r) => r.map(cell).join(',')).join('\n') + '\n';
}
