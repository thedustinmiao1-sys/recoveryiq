import { useEffect, useRef, useState, type FormEvent } from 'react';
import { categoryLabel, STORE_BY_ID } from '../data/synthetic';
import { fmtInt, fmtMoney } from '../ui/format';
import { useCheck } from './ctx';
import { destName } from './labels';
import { DESTINATIONS } from './data';
import { autoSigns, CONDITION_LABEL, DEST_LABEL, evaluateItem, type CheckItem, type ItemCondition, type Option } from './engine';
import { closeCartons, decide, isLocked, undo } from './state';

type View = 'open' | 'sealed' | 'done';
export function CheckScreen() {
  const { state, update, cartons, items, verdicts, calls } = useCheck();
  const [view, setView] = useState<View>('open');
  const [cartonId, setCartonId] = useState('');
  const [itemId, setItemId] = useState<string | null>(null);
  const [scan, setScan] = useState('');
  const [message, setMessage] = useState<{ text: string; bad?: boolean; undoId?: string } | null>(null);
  const scanRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLElement>(null);

  const started = (id: string) => cartons.find((c) => c.id === id)!.items.some((i) => state.decisions[i.id]);
  const waiting = cartons.filter((c) => !state.cartons[c.id]);
  // A carton someone has already cut open stays in the open list even if its remaining items no longer justify it.
  const toOpen = waiting.filter((c) => calls.get(c.id)!.open || started(c.id)).sort((a, b) => calls.get(b.id)!.gainCents - calls.get(a.id)!.gainCents);
  const sealed = waiting.filter((c) => !toOpen.includes(c));
  const done = cartons.filter((c) => state.cartons[c.id]);
  const lists = { open: toOpen, sealed, done };
  const carton = cartons.find((c) => c.id === cartonId) ?? toOpen[0] ?? null;
  const closed = !!carton && !!state.cartons[carton.id];
  const left = carton ? carton.items.filter((i) => verdicts.get(i.id)!.pull && !state.decisions[i.id]) : [];
  const item = carton?.items.find((i) => i.id === itemId) ?? null;

  useEffect(() => { if (item && matchMedia('(max-width: 1000px)').matches) cardRef.current?.scrollIntoView({ block: 'start' }); }, [item]);

  const openItem = (i: CheckItem) => { setCartonId(i.cartonId); setItemId(i.id); };
  const onScan = (e: FormEvent) => {
    e.preventDefault();
    const code = scan.trim().toUpperCase();
    if (!code) return;
    const c = cartons.find((x) => x.id === code || x.id === `CTN-${code}`);
    // The same SKU can sit in several cartons: prefer the one that is open in front of you.
    const hits = [...items.values()].filter((i) => i.sku === code);
    const hit = hits.find((i) => i.cartonId === carton?.id) ?? hits.find((i) => !state.decisions[i.id]) ?? hits[0];
    if (c) { setCartonId(c.id); setItemId(null); setMessage(null); }
    else if (hit) { openItem(hit); setMessage(null); }
    else setMessage({ text: `${code} is not on this dock's list. Check the label and scan again.`, bad: true });
    setScan('');
  };
  const onDecided = (i: CheckItem, text: string) => {
    setMessage({ text, undoId: i.id });
    const next = left.find((x) => x.id !== i.id);
    setItemId(next?.id ?? null);
    if (!matchMedia('(max-width: 1000px)').matches) scanRef.current?.focus();
  };
  const onUndo = (id: string) => { const i = items.get(id)!; update((s) => undo(s, id, i.cartonId)); openItem(i); setMessage(null); };
  const finish = () => {
    if (!carton) return;
    update((s) => closeCartons(s, [carton.id], 'checked'));
    setMessage({ text: `${carton.id} is finished. The rest of it goes to the mixed lot.` });
    setCartonId(''); setItemId(null);
  };

  return (
    <>
      <div className="lc-head">
        <div>
          <h1>{toOpen.length > 0 ? `Open ${toOpen.length} of ${waiting.length} cartons before they ship` : waiting.length > 0 ? 'Nothing left worth opening' : 'The dock is clear'}</h1>
          <p className="lede">{toOpen.length > 0
            ? 'The item lists say these cartons hold something worth more outside a mixed lot, or something a vendor rule keeps out of one.'
            : 'The remaining cartons can ship sealed. See Pulled items for what happens next.'}</p>
        </div>
        <form className="lc-scan" onSubmit={onScan}>
          <label htmlFor="scan">Scan or type a carton or item number</label>
          <div><input id="scan" ref={scanRef} value={scan} onChange={(e) => setScan(e.target.value)} placeholder={carton ? `${carton.id} or ${carton.items[0].sku}` : 'CTN-4100'} autoComplete="off" />
            <button className="btn primary big-btn">Look up</button></div>
        </form>
      </div>
      {message && (
        <p className={`lc-msg${message.bad ? ' bad' : ''}`} role="status">{message.text}
          {message.undoId && state.decisions[message.undoId] && <button className="btn link" onClick={() => onUndo(message.undoId!)}>Undo</button>}
        </p>
      )}
      <div className="lc-work">
        <section className="card flush lc-queue" aria-label="Cartons">
          <div className="seg" role="tablist" aria-label="Carton lists">
            {([['open', 'To open'], ['sealed', 'Ship sealed'], ['done', 'Done']] as [View, string][]).map(([v, l]) => (
              <button key={v} role="tab" aria-selected={view === v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>{l}<span className="count">{lists[v].length}</span></button>
            ))}
          </div>
          {view === 'sealed' && sealed.length > 0 && (
            <div className="lc-seal"><p>Opening these costs more than it would recover.</p>
              <button className="btn primary" onClick={() => { update((s) => closeCartons(s, sealed.map((c) => c.id), 'sealed')); setMessage({ text: `${sealed.length} cartons released to the mixed lot, unopened.` }); }}>Release {sealed.length} sealed</button></div>
          )}
          <ul>
            {lists[view].map((c) => {
              const call = calls.get(c.id)!;
              const n = c.items.filter((i) => state.decisions[i.id] && state.decisions[i.id].dest !== 'mixed').length;
              return (
                <li key={c.id}><button className={carton?.id === c.id ? 'on' : ''} onClick={() => { setCartonId(c.id); setItemId(null); }}>
                  <span><b>{c.id}</b><span>{c.label}</span></span>
                  <span className="lc-q-right">{view === 'open' ? <>{call.gainCents >= 100 && <b className="money-good">+{fmtMoney(call.gainCents)}</b>}<span>{call.ruleBreaks > 0 ? 'vendor rule' : `${call.flagged} to pull`}</span></>
                    : view === 'sealed' ? <span>{c.items.length} items</span> : <span>{state.cartons[c.id] === 'sealed' ? 'shipped sealed' : `${n} pulled`}</span>}</span>
                </button></li>
              );
            })}
            {lists[view].length === 0 && <li className="empty">{view === 'done' ? 'Finished cartons show up here.' : 'No cartons here.'}</li>}
          </ul>
        </section>

        {carton ? (
          <section className="card flush lc-carton" aria-label={`Carton ${carton.id}`}>
            <header>
              <div><h2>{carton.id}</h2><p className="muted">{carton.label}, {fmtInt(carton.items.reduce((a, i) => a + i.units, 0))} units, from {STORE_BY_ID.get(carton.from)?.name ?? carton.from}</p></div>
              {closed ? <span className="badge neutral">Finished</span>
                : <button className={`btn big-btn ${left.length ? 'ghost' : 'primary'}`} disabled={left.length > 0} onClick={finish}>{left.length ? `${left.length} left to check` : 'Finish carton'}</button>}
            </header>
            <ul>
              {[...carton.items].sort((a, b) => Number(verdicts.get(b.id)!.pull || !!state.decisions[b.id]) - Number(verdicts.get(a.id)!.pull || !!state.decisions[a.id])).map((i) => {
                const d = state.decisions[i.id];
                const v = verdicts.get(i.id)!;
                return (
                  <li key={i.id}><button className={`${item?.id === i.id ? 'on ' : ''}${!d && !v.pull ? 'quiet' : ''}`} onClick={() => setItemId(i.id)}>
                    <span><b>{i.name}</b><span>{i.vendor}, {i.sku}, {i.units} {i.units === 1 ? 'unit' : 'units'}</span></span>
                    <span className="lc-q-right">{d ? <span className={`chip ${d.dest === 'mixed' ? '' : 'go'}`}>{d.dest === 'mixed' ? 'Left in mixed lot' : destName(d)}</span>
                      : v.pull ? <><span className={`chip ${v.ruleBreak ? 'review' : 'pull'}`}>{v.ruleBreak ? 'Vendor rule' : 'Check this'}</span><span>{DEST_LABEL[v.best?.dest ?? 'mixed'] === 'Mixed lot' ? 'Ask supervisor' : DEST_LABEL[v.best!.dest]}</span></>
                      : <span>Mixed lot</span>}</span>
                  </button></li>
                );
              })}
            </ul>
          </section>
        ) : <section className="card empty">Every carton on this dock is finished.</section>}

        <section className="card lc-item" ref={cardRef} aria-live="polite">
          {item ? <ItemPanel key={item.id + (state.decisions[item.id] ? 'd' : '')} item={item} closed={closed} onDecided={onDecided} onUndo={onUndo} />
            : <div className="empty"><h3>{closed ? 'This carton is finished' : left.length ? 'Pick the first item to check' : 'All checked'}</h3>
              <p>{closed ? 'Pick another carton, or open an item to see its decision.' : left.length ? 'Scan its tag or tap it in the list.' : 'Finish the carton to send the rest to the mixed lot.'}</p>
              {!closed && left.length > 0 && <button className="btn primary big-btn" onClick={() => setItemId(left[0].id)}>Start with {left[0].name.toLowerCase()}</button>}</div>}
        </section>
      </div>
    </>
  );
}

function ItemPanel({ item, closed, onDecided, onUndo }: { item: CheckItem; closed: boolean; onDecided: (i: CheckItem, text: string) => void; onUndo: (id: string) => void }) {
  const { state, update, book, verdicts } = useCheck();
  const d = state.decisions[item.id];
  const [units, setUnits] = useState(String(item.units));
  const [condition, setCondition] = useState<ItemCondition>(item.condition);
  const found = /^\d{1,3}$/.test(units) ? Number(units) : NaN;
  const valid = Number.isInteger(found);
  const seen = { units: valid ? Math.max(1, found) : item.units, condition };
  const v = valid ? evaluateItem(item, state.settings, DESTINATIONS, book, seen) : verdicts.get(item.id)!;
  const usual = v.best?.dest ?? 'hold';
  const [pick, setPick] = useState<Option['dest'] | 'hold' | null>(null);
  const dest = pick !== null && !v.options.some((o) => o.dest === pick && o.blocked) ? pick : usual;
  const chosen = dest === 'hold' ? null : v.options.find((o) => o.dest === dest) ?? null;
  const suggested = autoSigns(item, condition, v).filter((id) => state.signs.some((s) => s.id === id && s.on));
  const [signs, setSigns] = useState<string[] | null>(null);
  const ticked = signs ?? suggested;
  const [note, setNote] = useState('');
  const followed = dest === usual;
  const missing = valid && found === 0;

  const facts = [categoryLabel(item.dept), item.size !== 'One size' ? `Size ${item.size}` : '', item.color ?? '', `${Math.round(item.ageDays / 30)} months old`, item.markdowns === 0 ? 'never marked down' : `${item.markdowns} ${item.markdowns === 1 ? 'markdown' : 'markdowns'}`].filter(Boolean).join(', ');
  const head = (
    <div className="lc-item-head"><div><h2>{item.name}</h2><p className="muted">{item.vendor}, {item.sku}</p><p className="muted">{facts}</p></div>
      <div className="price-block"><div className="price">{fmtMoney(item.retailCents, true)}</div><div className="muted">last ticket {fmtMoney(item.ticketCents, true)}</div></div></div>
  );
  if (d) {
    return <>{head}
      <div className="lc-verdict done"><p className="big">{d.units === 0 ? 'Not found in the carton' : d.dest === 'mixed' ? 'Left in the mixed lot' : `Pulled for ${destName(d)}`}</p>
        <p>{d.units} {d.units === 1 ? 'unit' : 'units'}, {CONDITION_LABEL[d.condition].toLowerCase()}. Expected net {fmtMoney(d.netCents, true)} each, against {fmtMoney(d.mixedNetCents, true)} in a mixed lot.{d.note && ` Note: ${d.note}`}</p></div>
      {isLocked(state, item.id) ? <p className="muted">It has already shipped or sold, so this can't be undone.</p> : <button className="btn ghost big-btn" onClick={() => onUndo(item.id)}>Undo this decision</button>}
    </>;
  }

  const submit = () => {
    if (!valid) return;
    const final = missing ? v.mixed : chosen;
    const to = missing ? 'mixed' : dest;
    update((s) => decide(s, { itemId: item.id, dept: item.dept, dest: to, storeId: missing ? undefined : chosen?.store?.id, units: found, condition, signs: to === 'mixed' ? [] : ticked, note: note.trim(), followed }, final, v.mixed));
    onDecided(item, missing ? `${item.name} recorded as not found.` : to === 'mixed' ? `${item.name} stays in the mixed lot.` : `${item.name} pulled. Put it on the ${to === 'hold' ? 'supervisor shelf' : to === 'sorted' ? `${categoryLabel(item.dept)} sorted-lot rack` : `${destName(chosen!)} cart`}.`);
  };
  const max = Math.max(1, ...v.options.map((o) => o.netCents));
  return (
    <>
      {head}
      <div className={`lc-verdict${v.ruleBreak ? ' rule' : v.pull ? ' pull' : ''}`}>
        <p className="big">{!v.best ? 'Set it aside for a supervisor' : v.pull ? `Pull it: ${destName(v.best)}` : 'Leave it in the mixed lot'}</p>
        <p>{v.why}</p>
      </div>

      <fieldset className="plain" disabled={closed}>
        <legend>What do you see?</legend>
        <div className="lc-seen">
          <label className="field">Units found<input id="units" inputMode="numeric" value={units} aria-invalid={!valid} onChange={(e) => setUnits(e.target.value)} /></label>
          <div className="seg" role="radiogroup" aria-label="Condition">
            {(Object.keys(CONDITION_LABEL) as ItemCondition[]).map((c) => <button type="button" key={c} role="radio" aria-checked={condition === c} className={condition === c ? 'on' : ''} onClick={() => { setCondition(c); setPick(null); setSigns(null); }}>{CONDITION_LABEL[c]}</button>)}
          </div>
        </div>
      </fieldset>

      <fieldset className="plain" disabled={closed || missing}>
        <legend>Expected net per unit, after costs</legend>
        <div className="lc-opts" role="radiogroup" aria-label="Destination">
          {v.options.map((o) => (
            <div key={o.dest} className={`lc-opt${dest === o.dest ? ' on' : ''}${o.blocked ? ' blocked' : ''}`}>
              <button type="button" role="radio" aria-checked={dest === o.dest} disabled={!!o.blocked} onClick={() => setPick(o.dest)}>
                <span className="lc-opt-name"><b>{destName(o)}</b>{o.store && <span>{o.dest === 'outlet' ? 'outlet' : 'regular store'}, {Math.round(o.chance * 100)}% chance to sell</span>}{o.dest === 'mixed' && <span>today's plan</span>}</span>
                {o.blocked ? <span className="lc-opt-block">{o.blocked}</span> : <span className="lc-bar"><i style={{ width: `${Math.max(0, (o.netCents / max) * 100)}%` }} /></span>}
                <b className="num">{o.blocked ? 'Not allowed' : fmtMoney(o.netCents, true)}</b>
              </button>
              {dest === o.dest && !o.blocked && <MathLines o={o} />}
            </div>
          ))}
          {!v.best && <p className="muted">No destination is allowed, so it goes to the supervisor shelf.</p>}
        </div>
      </fieldset>

      {!missing && dest !== 'mixed' && (
        <fieldset className="plain" disabled={closed}>
          <legend>Why is it worth pulling? <span className="muted">Tick what you noticed.</span></legend>
          <div className="lc-signs">{state.signs.filter((s) => s.on).map((s) => {
            const on = ticked.includes(s.id);
            return <button type="button" key={s.id} aria-pressed={on} className={on ? 'on' : ''} onClick={() => setSigns(on ? ticked.filter((x) => x !== s.id) : [...ticked, s.id])}>{s.label}</button>;
          })}</div>
        </fieldset>
      )}
      {!missing && !followed && (
        <label className="field">What does the check have wrong?<input id="note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="For example: stained lining, wrong season for that store" /></label>
      )}
      <button className="btn primary lc-go" disabled={closed || !valid || (!missing && !followed && !note.trim())} onClick={submit}>
        {missing ? 'Record as not found' : dest === 'mixed' ? 'Leave in mixed lot' : dest === 'hold' ? 'Set aside for supervisor' : `Pull ${valid ? found : ''} for ${destName(chosen!)}`}
      </button>
    </>
  );
}

function MathLines({ o }: { o: Option }) {
  return (
    <dl className="lc-math">
      {o.store ? <>
        <div><dt>{Math.round(o.chance * 100)}% chance × {fmtMoney(o.priceCents, true)}</dt><dd>{fmtMoney(o.chance * o.priceCents, true)}</dd></div>
        <div><dt>{100 - Math.round(o.chance * 100)}% unsold × {fmtMoney(o.fallbackCents, true)} {o.fallbackCents < 0 ? 'for the trip back, no resale' : 'back in a mixed lot'}</dt><dd>{fmtMoney((1 - o.chance) * o.fallbackCents, true)}</dd></div>
      </> : <div><dt>What it adds to the winning bid</dt><dd>{fmtMoney(o.priceCents, true)}</dd></div>}
      {o.costs.map((c) => <div key={c.label}><dt>{c.label}</dt><dd>{fmtMoney(-c.cents, true)}</dd></div>)}
      <div className="total"><dt>Net per unit</dt><dd>{fmtMoney(o.netCents, true)}</dd></div>
    </dl>
  );
}
