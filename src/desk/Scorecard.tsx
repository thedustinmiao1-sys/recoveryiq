import { useMemo, useState } from 'react';
import { fmtInt, fmtMoney } from '../ui/format';
import { cents, fmtDate, plural, useDesk } from './ctx';
import { ImportDialog } from './ImportDialog';
import { breakdown, dimValue, EXIT_LABEL, EXIT_TO, findGaps, kept, score, type Dimension, type PastSale } from './model';
import { Head, Seg, SplitBar } from './parts';
import { toggleExcluded } from './state';

type SortKey = 'date' | 'cost' | 'kept' | 'rate';
const DIMS = [['category', 'Category'], ['buyer', 'Buyer'], ['exit', 'Exit']] as const;

export function Scorecard() {
  const { state, start, act, go } = useDesk();
  const [dim, setDim] = useState<Dimension>('category');
  const [filter, setFilter] = useState<{ dim: Dimension; key: string } | null>(null);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'rate', dir: 1 });
  const [all, setAll] = useState(false);
  const [importing, setImporting] = useState(false);

  const used = useMemo(() => state.sales.filter((s) => !s.excluded), [state.sales]);
  const s = useMemo(() => score(used), [used]);
  const rows = useMemo(() => breakdown(used, dim), [used, dim]);
  const gaps = useMemo(() => findGaps(used, state.assumptions.minHistory), [used, state.assumptions.minHistory]);
  const dates = used.map((x) => x.date).filter((d): d is string => !!d).sort();
  const maxRate = Math.max(0.01, ...rows.map((r) => r.rate ?? 0));

  const value: Record<SortKey, (x: PastSale) => number | string> = { date: (x) => x.date ?? '', cost: (x) => x.costCents, kept, rate: (x) => kept(x) / x.costCents };
  const list = state.sales.filter((x) => !filter || dimValue(x, filter.dim).toLowerCase() === filter.key.toLowerCase())
    .sort((a, b) => { const x = value[sort.key](a), y = value[sort.key](b); return (x < y ? -1 : x > y ? 1 : 0) * sort.dir; });
  const th = (key: SortKey, label: string) => (
    <th className="num" aria-sort={sort.key === key ? (sort.dir > 0 ? 'ascending' : 'descending') : undefined}>
      <button className="sort" onClick={() => setSort({ key, dir: sort.key === key ? (sort.dir === 1 ? -1 : 1) : key === 'rate' ? 1 : -1 })}>{label}{sort.key === key && (sort.dir > 0 ? ' ↑' : ' ↓')}</button>
    </th>
  );
  const upload = <button className="btn primary" onClick={() => setImporting(true)}>Upload past sales</button>;

  if (!state.sales.length || s.rate === null) return <>
    <Head title="What do you keep today?" actions={upload}>Upload past liquidation sales to set your starting recovery rate.</Head>
    {state.sales.length > 0 && <p className="note">Every past sale is left out of the starting rate. Start the demo over or upload new sales.</p>}
    {importing && <ImportDialog kind="sales" onClose={() => setImporting(false)} />}
  </>;

  return <>
    <Head title={`You keep ${cents(s.rate)} of every dollar of unsold goods`} actions={upload}>
      Based on {plural(used.length, 'past lot')}{dates.length > 0 && <> sold {fmtDate(dates[0])} to {fmtDate(dates[dates.length - 1])}</>}{state.salesName ? `, from ${state.salesName}` : ''}. This is your starting rate, and every new lot is measured against it.
    </Head>

    <section className="hero">
      <div className="hero-n"><span>Starting recovery rate</span><strong>{(s.rate * 100).toFixed(1)}%</strong><span>{fmtMoney(s.keptCents)} kept on goods that cost {fmtMoney(s.costCents)}</span></div>
      <div className="hero-bar">
        <h2>Where each sale dollar goes</h2>
        <SplitBar m={s} max={Math.max(s.grossCents, s.feeCents + s.freightCents + s.handlingCents)} />
        <dl>
          {([['keep', 'You keep', s.keptCents], ['fee', 'Fees', s.feeCents], ['freight', 'Freight', s.freightCents], ['handling', 'Handling', s.handlingCents]] as const).map(([k, l, v]) => (
            <div key={k}><dt><i className={`sw ${k}`} />{l}</dt><dd>{fmtMoney(v)}</dd></div>
          ))}
        </dl>
      </div>
    </section>

    <div className="two">
      <section className="card">
        <header><h2>Recovery rate by {dim}</h2><Seg label="Group by" value={dim} options={DIMS} onChange={(d) => { setDim(d); setFilter(null); }} /></header>
        <p className="hint">Select a row to see its lots below. The line marks your overall rate.</p>
        <div className="rates">
          {rows.map((r) => {
            const on = filter?.key === r.key;
            return (
              <button key={r.key} aria-pressed={on} onClick={() => setFilter(on ? null : { dim, key: r.key })}>
                <span>{r.key}<small>{plural(r.lots, 'lot')}, cost {fmtMoney(r.costCents)}</small></span>
                <span className="track"><i style={{ width: `${(Math.max(0, r.rate ?? 0) / maxRate) * 100}%` }} /><u style={{ left: `${(s.rate! / maxRate) * 100}%` }} /></span>
                <b>{((r.rate ?? 0) * 100).toFixed(1)}%</b>
              </button>
            );
          })}
        </div>
      </section>
      <section className="card">
        <header><h2>Where to look first</h2></header>
        {gaps.length === 0 ? <p className="hint">Not enough history yet. This needs at least {state.assumptions.minHistory} lots of one category in two different exits.</p> : <>
          <p className="hint">Categories where one exit kept more than another. Conditions may have differed, so treat these as leads, not proof.</p>
          <ul className="leads">
            {gaps.slice(0, 4).map((g) => (
              <li key={g.category + g.from}>
                <button onClick={() => { setDim('category'); setFilter({ dim: 'category', key: g.category }); }}>
                  <b>{g.category}: up to {fmtMoney(g.gapCents)} more</b>
                  <span>{plural(g.lots, 'lot')} went to {EXIT_TO[g.from]} and kept {cents(g.fromRate)}. Lots sent to {EXIT_TO[g.to]} kept {cents(g.toRate)}.</span>
                </button>
              </li>
            ))}
          </ul>
          <button className="btn" onClick={() => go('goods')}>Plan the next lots</button>
        </>}
      </section>
    </div>

    <section className="card flush">
      <header><div><h2>{filter ? `${filter.key} lots` : 'All past lots'}</h2><p className="hint">Untick a one-off, such as a store closing, to leave it out of the starting rate.</p></div>
        {filter && <button className="btn" onClick={() => setFilter(null)}>Show all lots</button>}</header>
      <div className="scroll"><table>
        <thead><tr><th>Count</th><th>Lot</th><th>Category</th><th>Exit and buyer</th>{th('date', 'Sold')}{th('cost', 'Cost')}<th className="num">Sale price</th>{th('kept', 'Kept')}{th('rate', 'Rate')}</tr></thead>
        <tbody>{(all ? list : list.slice(0, 12)).map((x) => (
          <tr key={x.id} className={x.excluded ? 'off' : ''}>
            <td><input type="checkbox" checked={!x.excluded} aria-label={`Count ${x.lot} in the starting rate`} onChange={() => act((st) => toggleExcluded(st, x.id), x.excluded ? `${x.lot} counts again` : `${x.lot} left out of the starting rate`)} /></td>
            <td>{x.lot}{x.units !== null && <small>{fmtInt(x.units)} units</small>}</td><td>{x.category}</td><td>{EXIT_LABEL[x.exit]}<small>{x.buyer}</small></td>
            <td className="num">{fmtDate(x.date)}</td><td className="num">{fmtMoney(x.costCents)}</td><td className="num">{fmtMoney(x.grossCents)}</td><td className="num"><b>{fmtMoney(kept(x))}</b></td>
            <td className="num">{((kept(x) / x.costCents) * 100).toFixed(1)}%</td>
          </tr>))}</tbody>
      </table></div>
      {list.length > 12 && <button className="more" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${list.length} lots`}</button>}
    </section>
    <p className="fine">Recovery rate is what you keep after fees, freight and handling, divided by what the goods cost. A category needs {plural(state.assumptions.minHistory, 'lot')} to have its own starting rate ({start.byCategory.size} do). Others use the overall rate.</p>
    {importing && <ImportDialog kind="sales" onClose={() => setImporting(false)} />}
  </>;
}
