import { useMemo, useState } from 'react';
import { fmtInt, fmtMoney } from '../ui/format';
import { cents, lotHash, plural, today, useDesk } from './ctx';
import { ImportDialog } from './ImportDialog';
import { bestOf, catKey, compare, CONDITION_LABEL, EXIT_LABEL, itemCost, lotStatus, startRateFor, suggestLots, sum } from './model';
import { Head } from './parts';
import { addToLot, createLots, freeItems } from './state';

export function Goods() {
  const { state, items, desk, start, todo, act, go } = useDesk();
  const free = useMemo(() => freeItems(state), [state]);
  const parts = useMemo(() => suggestLots(free, desk), [free, desk]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [cat, setCat] = useState('');
  const [cond, setCond] = useState('');
  const [q, setQ] = useState('');
  const [target, setTarget] = useState('new');
  const [importing, setImporting] = useState(false);

  const cats = [...new Map(free.map((i) => [catKey(i.category), i.category])).values()].sort();
  const shown = free.filter((i) => (!cat || catKey(i.category) === catKey(cat)) && (!cond || i.condition === cond) && `${i.sku} ${i.name} ${i.brand} ${i.location}`.toLowerCase().includes(q.trim().toLowerCase()));
  const sel = free.filter((i) => picked.has(i.id));
  const best = useMemo(() => bestOf(compare(sel, desk)), [sel, desk]);
  const drafts = state.lots.filter((l) => lotStatus(l) === 'draft');
  const dest = drafts.some((l) => l.id === target) ? target : 'new';
  const allShown = shown.length > 0 && shown.every((i) => picked.has(i.id));
  const flip = (ids: string[], on: boolean) => setPicked((p) => { const n = new Set(p); for (const i of ids) if (on) n.add(i); else n.delete(i); return n; });

  const cost = sum(free, itemCost);
  const planned = sum(parts, (p) => p.best.keepCents);
  const planCost = sum(parts, (p) => sum(p.itemIds, (i) => itemCost(items.get(i)!)));
  const base = startRateFor(parts.flatMap((p) => p.itemIds.map((i) => items.get(i)!)), start);
  const gain = base === null ? null : planned - base * planCost;

  const build = () => {
    const ids = sel.map((i) => i.id);
    if (dest !== 'new') { act((s) => addToLot(s, dest, ids), `${plural(ids.length, 'item')} added to ${state.lots.find((l) => l.id === dest)!.name}`); setPicked(new Set()); return; }
    const names = [...new Set(sel.map((i) => i.category))];
    act((s) => createLots(s, [{ name: names.length > 2 ? 'Mixed goods' : names.join(' and '), itemIds: ids }], today()), 'Lot created');
    setPicked(new Set());
    go(lotHash(`LOT-${state.nextLot}`));
  };
  const upload = <button className="btn" onClick={() => setImporting(true)}>Upload goods</button>;
  const dialog = importing && <ImportDialog kind="goods" onClose={() => setImporting(false)} />;

  if (!free.length) return <><Head title={state.goods.length ? 'Everything is in a lot' : 'No unsold goods yet'} actions={upload}>{state.goods.length ? 'Open Lots to choose an exit for each one, or upload more goods.' : 'Upload the goods you need to clear, with their category, units and cost.'}</Head>
    {state.lots.length > 0 && <p><button className="btn primary" onClick={() => go('lots')}>Go to lots</button></p>}{dialog}</>;

  return <>
    <Head title={`${fmtMoney(cost)} of goods still need an exit`} actions={<>{upload}<button className="btn primary" disabled={!parts.length} onClick={() => { act((s) => createLots(s, parts, today()), `${plural(parts.length, 'lot')} created`); setPicked(new Set()); go('lots'); }}>Create {parts.length === 1 ? 'the' : `all ${parts.length}`} suggested {parts.length === 1 ? 'lot' : 'lots'}</button></>}>
      Sorted into the lots below, they could keep an estimated {fmtMoney(planned)}{gain !== null && <>, which is {fmtMoney(Math.abs(gain))} {gain >= 0 ? 'more' : 'less'} than your starting rate would give</>}.
    </Head>

    {todo.length > 0 && <section className="alert"><div><h2>Check {plural(todo.length, 'item')} for rescue first</h2><p>They look worth {fmtMoney(sum(todo, (c) => c.gainCents))} more back in stores than in these lots.</p></div><button className="btn" onClick={() => go('rescue')}>Open Rescue</button></section>}

    <section className="card">
      <header><div><h2>Suggested lots</h2><p className="hint">Grouped by category, because buyers pay less for mixed loads. Brand-restricted goods are kept apart.</p></div></header>
      <div className="suggest">
        {parts.map((p) => {
          const xs = p.itemIds.map((i) => items.get(i)!);
          return <article key={p.name + p.itemIds[0]}>
            <h3>{p.name}</h3><p>{plural(xs.length, 'item')}, {fmtInt(sum(xs, (i) => i.units))} units, cost {fmtMoney(sum(xs, itemCost))}</p>
            <p><b>{EXIT_LABEL[p.best.exit]}</b> keeps about {fmtMoney(p.best.keepCents)} ({cents(p.best.rate)} per dollar)</p>
            <button className="btn" onClick={() => { act((s) => createLots(s, [p], today()), `${p.name} lot created`); go(lotHash(`LOT-${state.nextLot}`)); }}>Create lot</button>
          </article>;
        })}
      </div>
    </section>

    <section className="card flush">
      <header><h2>Or build your own lot</h2>
        <div className="filters">
          <input id="goods-q" type="search" placeholder="Filter items" aria-label="Filter items" value={q} onChange={(e) => setQ(e.target.value)} />
          <select id="goods-cat" aria-label="Category" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">All categories</option>{cats.map((c) => <option key={c}>{c}</option>)}</select>
          <select id="goods-cond" aria-label="Condition" value={cond} onChange={(e) => setCond(e.target.value)}><option value="">Any condition</option>{Object.entries(CONDITION_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </div></header>
      <div className="scroll tall"><table>
        <thead><tr><th><input type="checkbox" aria-label="Select all shown" checked={allShown} onChange={() => flip(shown.map((i) => i.id), !allShown)} /></th><th>Item</th><th>Category</th><th>Condition</th><th>Location</th><th className="num">Units</th><th className="num">Unit cost</th><th className="num">Total cost</th></tr></thead>
        <tbody>{shown.slice(0, 300).map((i) => (
          <tr key={i.id} className={`pick${picked.has(i.id) ? ' on' : ''}`} onClick={() => flip([i.id], !picked.has(i.id))}>
            <td><input type="checkbox" aria-label={`Select ${i.name}`} checked={picked.has(i.id)} onClick={(e) => e.stopPropagation()} onChange={() => flip([i.id], !picked.has(i.id))} /></td>
            <td><b>{i.name}</b><small>{i.brand}, {i.sku}</small></td><td>{i.category}{i.barred.length > 0 && <small className="warn">Brand bars: {i.barred.map((e) => EXIT_LABEL[e].toLowerCase()).join(', ')}</small>}</td>
            <td>{CONDITION_LABEL[i.condition]}</td><td>{i.location}</td><td className="num">{fmtInt(i.units)}</td><td className="num">{fmtMoney(i.unitCostCents, true)}</td><td className="num">{fmtMoney(itemCost(i))}</td>
          </tr>))}</tbody>
      </table>{!shown.length && <p className="empty">No items match these filters.</p>}{shown.length > 300 && <p className="empty">Showing the first 300 of {fmtInt(shown.length)}. Filter to see the rest.</p>}</div>
    </section>
    {sel.length > 0 && <div className="tray">
      <span><b>{plural(sel.length, 'item')} selected</b>, cost {fmtMoney(sum(sel, itemCost))}. {best ? `Best exit: ${EXIT_LABEL[best.exit].toLowerCase()}, keeps about ${fmtMoney(best.keepCents)}` : 'No single exit can take all of these'}</span>
      <select id="lot-target" aria-label="Lot to add to" value={dest} onChange={(e) => setTarget(e.target.value)}><option value="new">New lot</option>{drafts.map((l) => <option key={l.id} value={l.id}>Add to {l.name}</option>)}</select>
      <button className="btn" onClick={() => setPicked(new Set())}>Clear</button><button className="btn primary" onClick={build}>{dest === 'new' ? 'Create lot' : 'Add to lot'}</button>
    </div>}
    {dialog}
  </>;
}
