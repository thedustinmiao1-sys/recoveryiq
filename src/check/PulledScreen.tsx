import { useState } from 'react';
import { categoryLabel } from '../data/synthetic';
import { downloadText, fmtMoney } from '../ui/format';
import { destName } from './labels';
import { useCheck } from './ctx';
import { actualNet, openLots, pulled, recordSale, sellLot, ship, type Decision, type OpenLot } from './state';

const dollars = (t: string) => (/^\d+(\.\d{1,2})?$/.test(t.trim()) ? Math.round(Number(t) * 100) : null);
const csv = (v: string | number) => { const t = String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };

export function PulledScreen({ onCheck }: { onCheck: () => void }) {
  const { state, items, lots } = useCheck();
  const mine = pulled(state);
  const open = openLots(state, lots).sort((a, b) => b.mine.length - a.mine.length || b.units - a.units);
  const active = open.filter((l) => l.mine.length > 0);
  const transfers = mine.filter((d) => d.dest === 'outlet' || d.dest === 'store');
  const held = mine.filter((d) => d.dest === 'hold');
  const name = (d: Decision) => { const i = items.get(d.itemId)!; return <><b>{i.name}</b><span className="muted">{i.vendor}, {i.sku}</span></>; };

  const exportCsv = () => {
    const rows = mine.map((d) => {
      const i = items.get(d.itemId)!; const a = actualNet(state, d);
      return [i.cartonId, i.sku, i.name, i.vendor, categoryLabel(i.dept), d.units, d.condition, destName(d), d.signs.map((x) => state.signs.find((s) => s.id === x)?.label ?? x).join('; '), (d.netCents / 100).toFixed(2), (d.mixedNetCents / 100).toFixed(2), a === null ? '' : (a / 100).toFixed(2), d.note].map(csv).join(',');
    });
    void downloadText('pulled-items.csv', [['carton', 'sku', 'item', 'vendor', 'department', 'units', 'condition', 'destination', 'why_pulled', 'expected_net_per_unit', 'mixed_lot_net_per_unit', 'actual_net_total', 'note'].join(','), ...rows].join('\n'));
  };

  if (mine.length === 0) {
    return <section className="card lc-blank"><h1>Nothing pulled yet</h1><p className="lede">Items you pull from cartons land here. You then sell the sorted lots, ship the store items and record what each one really sold for.</p><button className="btn primary big-btn" onClick={onCheck}>Check a carton</button></section>;
  }
  return (
    <>
      <div className="lc-head"><div><h1>{mine.reduce((a, d) => a + d.units, 0)} units pulled this shift</h1><p className="lede">Record what each one really sold for. That record shows whether the check is right.</p></div>
        <button className="btn ghost big-btn" onClick={exportCsv}>Download list (CSV)</button></div>

      <h2 className="lc-h">Sorted lots</h2>
      <p className="muted">A lot can sell once it reaches {state.settings.sortedLotMin} units. Units from before this shift are included.</p>
      <div className="lc-lots">
        {active.map((l) => <LotCard key={l.dept} lot={l} />)}
        {state.lotSales.map((l) => (
          <article className="card" key={l.id}><h3>{categoryLabel(l.dept)}</h3><p className="muted">{l.units} units sold for {fmtMoney(l.bidCents)}</p>
            <p className={l.bidCents >= l.expectedCents ? 'money-good' : 'money-bad'}>{fmtMoney(Math.abs(l.bidCents - l.expectedCents))} {l.bidCents >= l.expectedCents ? 'above' : 'below'} the expected {fmtMoney(l.expectedCents)}</p></article>
        ))}
        {active.length === 0 && state.lotSales.length === 0 && <p className="card empty">No items pulled for sorted lots yet.</p>}
      </div>

      <h2 className="lc-h">Going to stores</h2>
      {transfers.length === 0 ? <p className="card empty">No items pulled for stores yet. The check only suggests a store when its own sales support it.</p> : (
        <div className="card flush"><ul className="lc-rows">{transfers.map((d) => (
          <li key={d.itemId}><div>{name(d)}</div><div><b>{destName(d)}</b><span className="muted">{d.units} {d.units === 1 ? 'unit' : 'units'}, expected net {fmtMoney(d.netCents, true)} each</span></div><TransferStep d={d} /></li>
        ))}</ul></div>
      )}
      {held.length > 0 && <><h2 className="lc-h">Supervisor shelf</h2><div className="card flush"><ul className="lc-rows">{held.map((d) => <li key={d.itemId}><div>{name(d)}</div><div>{d.units} {d.units === 1 ? 'unit' : 'units'}</div><div className="muted">A vendor rule blocks every sale route</div></li>)}</ul></div></>}
    </>
  );
}

function LotCard({ lot }: { lot: OpenLot }) {
  const { state, update } = useCheck();
  const [bid, setBid] = useState('');
  const min = state.settings.sortedLotMin;
  const ready = lot.units >= min;
  const cents = dollars(bid);
  const mine = lot.mine.reduce((a, d) => a + d.units, 0);
  return (
    <article className="card">
      <h3>{categoryLabel(lot.dept)}</h3>
      <p className="muted">{lot.units} of {min} units, {mine} from this shift</p>
      <span className="lc-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, (lot.units / min) * 100)}%` }} /></span>
      <p>Expected bid <b>{fmtMoney(lot.expectedCents)}</b></p>
      {ready ? (
        <form className="lc-inline" onSubmit={(e) => { e.preventDefault(); if (cents) update((s) => sellLot(s, lot, cents)); }}>
          <label className="field">Winning bid, $<input id={`bid-${lot.dept}`} inputMode="decimal" value={bid} onChange={(e) => setBid(e.target.value)} aria-invalid={bid !== '' && !cents} /></label>
          <button className="btn primary" disabled={!cents}>Record sale</button>
        </form>
      ) : <p className="muted">Needs {min - lot.units} more before it can sell.</p>}
    </article>
  );
}

function TransferStep({ d }: { d: Decision }) {
  const { state, update } = useCheck();
  const t = state.transfers[d.itemId];
  const [sold, setSold] = useState(String(d.units));
  const [price, setPrice] = useState('');
  if (!t) return <div><button className="btn ghost" onClick={() => update((s) => ship(s, d.itemId))}>Mark as shipped</button></div>;
  if (t.status === 'done') {
    const a = actualNet(state, d)!; const mixed = d.mixedNetCents * d.units;
    return <div><b>{t.soldUnits} of {d.units} sold{t.soldUnits > 0 && ` at ${fmtMoney(t.priceCents, true)}`}</b><span className={a >= mixed ? 'money-good' : 'money-bad'}>{fmtMoney(Math.abs(a - mixed), true)} {a >= mixed ? 'better' : 'worse'} than a mixed lot</span></div>;
  }
  const n = /^\d+$/.test(sold) ? Number(sold) : NaN;
  const cents = n === 0 ? 0 : dollars(price);
  const ok = n >= 0 && n <= d.units && cents !== null;
  return (
    <form className="lc-inline" onSubmit={(e) => { e.preventDefault(); if (ok) update((s) => recordSale(s, d.itemId, n, cents!)); }}>
      <label className="field">Units sold<input id={`sold-${d.itemId}`} inputMode="numeric" value={sold} onChange={(e) => setSold(e.target.value)} aria-invalid={!(n >= 0 && n <= d.units)} /></label>
      <label className="field">Price each, $<input id={`price-${d.itemId}`} inputMode="decimal" value={price} disabled={n === 0} onChange={(e) => setPrice(e.target.value)} /></label>
      <button className="btn primary" disabled={!ok}>Record</button>
    </form>
  );
}
