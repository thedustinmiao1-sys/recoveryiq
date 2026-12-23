import { useMemo, useState } from 'react';
import { downloadText, fmtInt, fmtMoney } from '../ui/format';
import { cents, fmtDate, plural, signedCents, today, useDesk } from './ctx';
import { money, toCsv } from './importer';
import { barMax, bestOf, bestSplit, compare, CONDITION_LABEL, EXIT_LABEL, EXIT_TO, EXITS, isMixed, itemCost, kept, lotStatus, startRateFor, sum, tooClose, walkAway, type Estimate, type ExitId, type Lot } from './model';
import { Icon, Legend, SplitBar } from './parts';
import { addOffer, approve, clearResult, deleteLot, record, removeFromLot, removeOffer, renameLot, reopen, splitLot } from './state';

const REASONS = ['Need the space sooner', 'Buyer relationship', 'Leadership request', 'I do not trust the estimate', 'Other'];
const optionName = (e: Estimate) => (e.buyer ? `Offer from ${e.buyer}` : EXIT_LABEL[e.exit]);

export function LotDetail({ lot }: { lot: Lot }) {
  const { state, items, desk, start, act, go } = useDesk();
  const status = lotStatus(lot);
  const goods = useMemo(() => lot.itemIds.map((i) => items.get(i)!).filter(Boolean), [lot.itemIds, items]);
  const options = useMemo(() => compare(goods, desk, lot.offers), [goods, desk, lot.offers]);
  const split = useMemo(() => (status === 'draft' ? bestSplit(goods, desk) : null), [status, goods, desk]);
  const best = bestOf(options);
  const [chosen, setChosen] = useState<string | null>(null);
  const pick = options.find((o) => o.key === chosen && o.allowed) ?? best;
  const [reason, setReason] = useState(REASONS[0]);
  const [name, setName] = useState(lot.name);
  const [offering, setOffering] = useState(false);
  const cost = sum(goods, itemCost);
  const base = lot.decision?.startRate ?? startRateFor(goods, start);
  const close = tooClose(options);
  const max = barMax(options);
  const floor = pick && walkAway(pick, options, state.assumptions);

  const manifest = () => void downloadText(`${lot.id}_manifest.csv`, toCsv([
    ['lot_id', 'sku', 'description', 'brand', 'category', 'condition', 'location', 'units'],
    ...goods.map((i) => [lot.id, i.sku, i.name, i.brand, i.category, CONDITION_LABEL[i.condition], i.location, i.units]),
  ]));

  return <>
    <a className="back" href="#lots"><Icon name="back" />All lots</a>
    <header className="head">
      <div>
        <input id="lot-name" className="title" aria-label="Lot name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
          onBlur={() => { if (!name.trim()) setName(lot.name); else if (name.trim() !== lot.name) act((s) => renameLot(s, lot.id, name), 'Lot renamed'); }} />
        <p>{lot.id}. {plural(goods.length, 'item')}, {fmtInt(sum(goods, (i) => i.units))} units, cost {fmtMoney(cost)}.{isMixed(goods) ? ' Mixed categories.' : ''}</p>
      </div>
      <div className="actions"><button className="btn" onClick={manifest}>Download manifest</button>
        {status === 'draft' && <button className="btn" onClick={() => { act((s) => deleteLot(s, lot.id), 'Lot removed. Its goods are back in Goods to clear.'); go('lots'); }}>Undo this lot</button>}</div>
    </header>

    {split && <section className="alert">
      <div><h2>Last check: split this lot and keep {fmtMoney(split.gainCents)} more</h2>
        <p>{split.parts.map((p) => `${p.name} to ${EXIT_TO[p.best.exit]} (${fmtMoney(p.best.keepCents)})`).join(', ')}. The extra freight is already counted. {best ? `Kept whole, the best this lot can do is ${EXIT_TO[best.exit]}, at ${fmtMoney(best.keepCents)}.` : 'Kept whole, no exit can take it.'}</p></div>
      <button className="btn primary" onClick={() => { act((s) => splitLot(s, lot.id, split.parts, today()), `Split into ${split.parts.length} lots`); go('lots'); }}>Split into {split.parts.length} lots</button>
    </section>}

    {status !== 'draft' && <Outcome key={lot.actual ? 'done' : 'sent'} lot={lot} cost={cost} />}

    {status === 'draft' && <div className="compare">
      <section className="card">
        <header><h2>What you would keep from each exit</h2><Legend /></header>
        <div className="exits" role="radiogroup" aria-label="Exit">
          {options.map((o) => (
            <label key={o.key} className={`${pick?.key === o.key ? 'on' : ''}${o.allowed ? '' : ' no'}`}>
              <input type="radio" name="exit" checked={pick?.key === o.key} disabled={!o.allowed} onChange={() => setChosen(o.key)} />
              <span className="ex-name"><b>{optionName(o)}</b>{o.key === best?.key && <em>Keeps the most</em>}
                <small>{o.offerId ? `${EXIT_LABEL[o.exit]}. Firm offer` : o.historyShare >= 0.999 ? `Priced from ${o.historyLots} of your past lots` : o.historyShare > 0 ? `${Math.round(o.historyShare * 100)}% priced from your past lots` : 'Placeholder price, no history yet'}. About {o.days} days to {o.exit === 'donation' ? 'clear' : 'get paid'}.</small></span>
              <span className="ex-keep"><b>{fmtMoney(o.keepCents)}</b><small>{cents(o.rate)} per dollar</small></span>
              <span className="ex-bar"><SplitBar m={o} max={max} />
                <small>{o.allowed ? (o.offerId ? 'No range, because the price is agreed' : `Likely ${fmtMoney(o.loCents)} to ${fmtMoney(o.hiCents)}`) : <span className="warn">{o.why}</span>}</small></span>
              {(!o.allowed && o.blockers.length > 0 && o.blockers.length < goods.length) && <button className="btn small" onClick={(e) => { e.preventDefault(); act((s) => removeFromLot(s, lot.id, o.blockers), `${plural(o.blockers.length, 'item')} moved back to Goods to clear`); }}>Take out {plural(o.blockers.length, 'item')}</button>}
              {o.offerId && <button className="btn small" onClick={(e) => { e.preventDefault(); act((s) => removeOffer(s, lot.id, o.offerId!), 'Offer removed'); }}>Remove offer</button>}
            </label>
          ))}
        </div>
        {offering ? <OfferForm onCancel={() => setOffering(false)} onAdd={(o) => { act((s) => addOffer(s, lot.id, o), `Offer from ${o.buyer} added`); setOffering(false); }} />
          : <button className="btn" onClick={() => setOffering(true)}>Add a buyer's offer</button>}
        <details className="numbers"><summary>See the full math</summary><div className="scroll"><table>
          <thead><tr><th>Exit</th><th className="num">Sale price</th><th className="num">Fees</th><th className="num">Freight</th><th className="num">Handling</th><th className="num">You keep</th></tr></thead>
          <tbody>{options.map((o) => <tr key={o.key}><td>{optionName(o)}</td><td className="num">{fmtMoney(o.grossCents)}</td><td className="num">−{fmtMoney(o.feeCents)}</td><td className="num">−{fmtMoney(o.freightCents)}</td><td className="num">−{fmtMoney(o.handlingCents)}</td><td className="num"><b>{fmtMoney(o.keepCents)}</b></td></tr>)}</tbody>
        </table></div><p className="fine">For donation, the sale price is an assumed tax value, not cash. Check it with your tax team. <a href="#assumptions">Change the assumptions</a></p></details>
      </section>

      <aside className="card decide">
        {!pick ? <><h2>No exit can take this whole lot</h2><p>Split the lot or take out the restricted items.</p></> : <>
          <h2>{optionName(pick)}</h2>
          <p className="big">{fmtMoney(pick.keepCents)}</p>
          {base !== null && <Versus rate={pick.rate} base={base} cost={cost} />}
          {close && pick.key === best?.key && <p className="note"><b>Close call.</b> {optionName(close)} is only {fmtMoney(best.keepCents - close.keepCents)} behind and {best.offerId ? `could reach ${fmtMoney(close.hiCents)}, but this offer is firm.` : 'the likely ranges overlap. A real offer would settle it.'}</p>}
          {floor && !pick.offerId && pick.key === best?.key && <p>Do not accept less than <b>{fmtMoney(floor.priceCents)}</b>. Below that, {optionName(floor.versus)} keeps more.</p>}
          {pick.key !== best?.key && best && <label className="field">This keeps {fmtMoney(best.keepCents - pick.keepCents)} less than the best exit. Why choose it?
            <select id="reason" value={reason} onChange={(e) => setReason(e.target.value)}>{REASONS.map((r) => <option key={r}>{r}</option>)}</select></label>}
          <button className="btn primary wide" onClick={() => act((s) => approve(s, lot.id, pick, best!, start, reason, today()), `${lot.name} approved for ${EXIT_TO[pick.exit]}`)}>Approve this exit</button>
          <p className="fine">Approving saves the estimate and starting rate, so the result is judged against what you knew today.</p>
        </>}
      </aside>
    </div>}

    <section className="card flush">
      <header><h2>What is in this lot</h2>{status === 'draft' && <button className="btn" onClick={() => go('goods')}>Add more goods</button>}</header>
      <div className="scroll"><table>
        <thead><tr><th>Item</th><th>Category</th><th>Condition</th><th>Location</th><th className="num">Units</th><th className="num">Total cost</th>{status === 'draft' && <th />}</tr></thead>
        <tbody>{goods.map((i) => <tr key={i.id}><td><b>{i.name}</b><small>{i.brand}, {i.sku}</small></td><td>{i.category}{i.barred.length > 0 && <small className="warn">Brand bars: {i.barred.map((e) => EXIT_LABEL[e].toLowerCase()).join(', ')}</small>}</td>
          <td>{CONDITION_LABEL[i.condition]}</td><td>{i.location}</td><td className="num">{fmtInt(i.units)}</td><td className="num">{fmtMoney(itemCost(i))}</td>
          {status === 'draft' && <td className="num"><button className="link" aria-label={`Take out ${i.name}`} onClick={() => { act((s) => removeFromLot(s, lot.id, [i.id]), `${i.name} taken out`); if (goods.length === 1) go('lots'); }}>Take out</button></td>}</tr>)}</tbody>
      </table></div>
    </section>
  </>;
}

function Versus({ rate, base, cost }: { rate: number; base: number; cost: number }) {
  const d = rate - base;
  return <p className={d >= 0 ? 'good' : 'bad'}><b>{signedCents(d)} per dollar</b> against the {cents(base)} starting rate for these goods, or {fmtMoney(Math.abs(d) * cost)} {d >= 0 ? 'more' : 'less'}.</p>;
}

function OfferForm({ onAdd, onCancel }: { onAdd: (o: { buyer: string; exit: ExitId; priceCents: number; feePct: number; freight: 'buyer' | 'us' }) => void; onCancel: () => void }) {
  const [f, setF] = useState({ buyer: '', exit: 'offprice' as ExitId, price: '', fee: '0', freight: 'buyer' as 'buyer' | 'us' });
  const [error, setError] = useState('');
  return <form className="form" onSubmit={(e) => {
    e.preventDefault();
    const p = money(f.price), fee = Number(f.fee || 0);
    if (!f.buyer.trim()) return setError('Enter the buyer.');
    if (!p || p < 0) return setError('Enter the price offered for the whole lot.');
    if (!(fee >= 0 && fee < 100)) return setError('The fee must be between 0% and 99%.');
    onAdd({ buyer: f.buyer.trim(), exit: f.exit, priceCents: p, feePct: fee, freight: f.freight });
  }}>
    <label className="field">Buyer<input id="offer-buyer" autoFocus value={f.buyer} onChange={(e) => setF({ ...f, buyer: e.target.value })} /></label>
    <label className="field">Type<select id="offer-exit" value={f.exit} onChange={(e) => setF({ ...f, exit: e.target.value as ExitId })}>{EXITS.filter((e) => e === 'offprice' || e === 'auction').map((e) => <option key={e} value={e}>{EXIT_LABEL[e]}</option>)}</select></label>
    <label className="field">Price for the lot, $<input id="offer-price" inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></label>
    <label className="field">Their fee, %<input id="offer-fee" inputMode="decimal" value={f.fee} onChange={(e) => setF({ ...f, fee: e.target.value })} /></label>
    <label className="field">Who pays freight<select id="offer-freight" value={f.freight} onChange={(e) => setF({ ...f, freight: e.target.value as 'buyer' | 'us' })}><option value="buyer">The buyer</option><option value="us">We do</option></select></label>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="actions"><button type="button" className="btn" onClick={onCancel}>Cancel</button><button className="btn primary">Add offer</button></div>
  </form>;
}

const dollars = (c: number) => (c / 100).toFixed(2).replace(/\.00$/, '');
function Outcome({ lot, cost }: { lot: Lot; cost: number }) {
  const { act, items, desk } = useDesk();
  const d = lot.decision!, a = lot.actual;
  const [editing, setEditing] = useState(!a);
  const [error, setError] = useState('');
  const [f, setF] = useState(() => ({
    date: a?.date ?? today(), buyer: a?.buyer ?? d.buyer ?? (d.exit === 'outlet' ? 'Our outlet stores' : ''), note: a?.note ?? '',
    gross: a ? dollars(a.grossCents) : '', fee: a ? dollars(a.feeCents) : '', freight: a ? dollars(a.freightCents) : '', handling: a ? dollars(a.handlingCents) : '',
  }));
  const est = d.estKeepCents / cost;
  const v = { grossCents: money(f.gross), feeCents: money(f.fee) ?? 0, freightCents: money(f.freight) ?? 0, handlingCents: money(f.handling) ?? 0 };
  const valid = v.grossCents !== null && Object.values(v).every((x) => x !== null && !Number.isNaN(x) && x >= 0);
  const preview = valid ? kept(v as typeof v & { grossCents: number }) : null;
  const shown = a && !editing ? kept(a) : preview;
  const donated = d.exit === 'donation';

  const saveIt = (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return setError(donated ? 'Enter the tax value, or 0, and use plain dollar amounts.' : 'Enter the sale price, and use plain dollar amounts everywhere.');
    if (!f.date) return setError('Enter the date.');
    if (f.date > today()) return setError('The date cannot be in the future.');
    act((s) => record(s, lot.id, { date: f.date, buyer: f.buyer.trim() || 'Not given', note: f.note.trim(), grossCents: v.grossCents!, feeCents: v.feeCents, freightCents: v.freightCents, handlingCents: v.handlingCents }), 'Result recorded. Your estimates now learn from it.');
    setEditing(false);
  };
  const fillEstimate = () => {
    const goods = lot.itemIds.map((i) => items.get(i)!);
    const offer = lot.offers.find((o) => o.buyer === d.buyer && o.exit === d.exit);
    const e = compare(goods, desk, offer ? [offer] : []).find((x) => (offer ? x.offerId === offer.id : x.key === d.exit))!;
    setF({ ...f, gross: dollars(d.estGrossCents), fee: dollars(e.feeCents), freight: dollars(e.freightCents), handling: dollars(e.handlingCents) });
  };
  const input = (k: 'gross' | 'fee' | 'freight' | 'handling', label: string) => <label className="field">{label}<input id={`r-${k}`} inputMode="decimal" placeholder="0" value={f[k]} onChange={(e) => { setF({ ...f, [k]: e.target.value }); setError(''); }} /></label>;
  const top = Math.max(0.01, d.startRate, est, (shown ?? 0) / cost);
  const bar = (label: string, r: number | null, cls: string) => <div className="vs"><span>{label}</span><span className="track"><i className={cls} style={{ width: `${(Math.max(0, r ?? 0) / top) * 100}%` }} /></span><b>{r === null ? 'Not yet' : cents(r)}</b></div>;

  return <section className="card outcome">
    <div>
      <h2>{a && !editing ? `Kept ${fmtMoney(shown)} from this lot` : `Approved for ${EXIT_TO[d.exit]}${d.buyer && d.exit !== 'outlet' ? `, ${d.buyer}` : ''}`}</h2>
      <p className="hint">Approved {fmtDate(d.on)}.{!d.followedBest && ` A higher estimate was passed over: ${d.reason.toLowerCase()}.`}{a && !editing && ` ${donated ? 'Given' : 'Sold'} ${d.exit === 'outlet' ? 'through the outlets' : `to ${a.buyer === 'Not given' ? 'an unnamed buyer' : a.buyer}`}, ${fmtDate(a.date)}.`}{a?.note && !editing && ` Note: ${a.note}.`}</p>
      {bar('Starting rate', d.startRate, 'start')}{bar('Estimate', est, 'est')}{bar(a && !editing ? 'Actual' : 'Actual so far', shown === null ? null : shown / cost, 'act')}
      <p className="fine">Cents kept per dollar the goods cost.</p>
      {shown !== null && <Versus rate={shown / cost} base={d.startRate} cost={cost} />}
      {a && !editing ? <div className="actions"><button className="btn" onClick={() => setEditing(true)}>Edit result</button><button className="btn" onClick={() => act((s) => clearResult(s, lot.id), 'Result removed')}>Remove result</button><a className="btn" href="#results">See all results</a></div>
        : !a && <button className="link" onClick={() => act((s) => reopen(s, lot.id), 'Lot reopened')}>Reopen and choose another exit</button>}
    </div>
    {editing ? <form className="form" onSubmit={saveIt}>
      <h3>Record what it really earned</h3>
      <label className="field">{donated ? 'Charity' : 'Buyer'}<input id="r-buyer" value={f.buyer} onChange={(e) => setF({ ...f, buyer: e.target.value })} /></label>
      <label className="field">Date<input id="r-date" type="date" max={today()} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
      {input('gross', donated ? 'Tax value, $' : 'Sale price, $')}{input('fee', 'Fees, $')}{input('freight', 'Freight, $')}{input('handling', 'Handling, $')}
      <label className="field full">Note (optional)<input id="r-note" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">{a ? <button type="button" className="btn" onClick={() => setEditing(false)}>Cancel</button> : <button type="button" className="btn" onClick={fillEstimate}>Start from the estimate</button>}<button className="btn primary">Save result</button></div>
    </form> : a && <dl className="sums">{([['Sale price', a.grossCents], ['Fees', -a.feeCents], ['Freight', -a.freightCents], ['Handling', -a.handlingCents]] as const).map(([l, x]) => <div key={l}><dt>{l}</dt><dd>{fmtMoney(x)}</dd></div>)}<div className="tot"><dt>Kept</dt><dd>{fmtMoney(shown)}</dd></div></dl>}
  </section>;
}
