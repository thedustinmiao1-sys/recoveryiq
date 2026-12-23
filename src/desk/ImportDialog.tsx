import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { downloadText, fmtMoney } from '../ui/format';
import { askWith, findClaude, problemText, wasStopped } from './claude';
import { cleanUp, optionsFor, STANDARD_CATEGORIES, unknownNames, type Name, type Questions } from './cleanup';
import { cents, plural, useDesk } from './ctx';
import { defaultChoices, FIELDS, findHeader, fixKey, guessColumns, importGoods, importSales, missingRequired, readGrid, sheetAt, SKIP, TEMPLATE, type Choices, type ImportKind, type Rejected } from './importer';
import { MESSY } from './messy';
import { catKey, score } from './model';
import { Dialog } from './parts';
import { putGoods, putSales } from './state';

interface Opened { name: string; grid: string[][]; headerRow: number }
type Busy = 'columns' | 'names' | null;

export function ImportDialog({ kind, onClose }: { kind: ImportKind; onClose: () => void }) {
  const { state, act } = useDesk();
  const isSample = kind === 'sales' ? state.salesName === null : state.goodsName === null;
  const [file, setFile] = useState<Opened | null>(null);
  const [map, setMap] = useState<Record<string, number>>({});
  const [choices, setChoices] = useState<Choices>(() => defaultChoices(kind));
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [add, setAdd] = useState(!isSample);
  const [clear, setClear] = useState(state.goodsName === null && state.goods.length > 0);
  const [stamp] = useState(() => `U${Date.now().toString(36)}`);

  const [claude, setClaude] = useState<Awaited<ReturnType<typeof findClaude>> | undefined>();
  const [busy, setBusy] = useState<Busy>(null);
  const [cleaned, setCleaned] = useState<{ unasked: number } | null>(null);
  const [questions, setQuestions] = useState<Questions>({});
  const stop = useRef<AbortController | null>(null);
  useEffect(() => { let on = true; void findClaude().then((c) => { if (on) setClaude(() => c); }); return () => { on = false; stop.current?.abort(); }; }, []);

  // Names already used in the data count as standard, so a second upload lines up with the first.
  const categories = useMemo(() => {
    const own = state.salesName === null ? [] : [...state.sales, ...state.goods].map((x) => x.category);
    return [...new Map([...own, ...STANDARD_CATEGORIES].reverse().map((c) => [catKey(c), c])).values()].reverse();
  }, [state.sales, state.goods, state.salesName]);

  const reset = (g: string[][], headerRow: number) => { setMap(guessColumns(kind, sheetAt(g, headerRow).headers)); setChoices(defaultChoices(kind)); setCleaned(null); setQuestions({}); };
  const open = (raw: string, name: string) => {
    const grid = readGrid(raw);
    const headerRow = findHeader(kind, grid);
    const s = sheetAt(grid, headerRow);
    if (s.headers.length < 3 || !s.rows.length) { setError('I need a header row and at least one row of data, with at least three columns.'); return; }
    setError(''); reset(grid, headerRow); setFile({ name, grid, headerRow });
  };
  const pick = async (f?: File) => {
    if (!f) return;
    if (/\.xls[xmb]?$/i.test(f.name)) { setError('Excel files cannot be read directly. Copy the cells and paste them below, or save the sheet as CSV.'); return; }
    if (f.size > 5_000_000) { setError('That file is over 5 MB. Try a shorter date range.'); return; }
    open(await f.text(), f.name);
  };

  const sheet = useMemo(() => (file ? sheetAt(file.grid, file.headerRow) : null), [file]);
  const missing = missingRequired(kind, map);
  const result = useMemo(() => {
    if (!sheet || missing.length) return null;
    return kind === 'sales' ? { kind, ...importSales(sheet, map, stamp, choices) } as const : { kind, ...importGoods(sheet, map, stamp, choices) } as const;
  }, [kind, sheet, map, stamp, choices, missing.length]);
  const names = useMemo(() => (sheet && cleaned ? unknownNames(kind, sheet, map, categories) : []), [kind, sheet, map, categories, cleaned]);

  const runClaude = async () => {
    if (!file || !claude) return;
    const ctl = stop.current = new AbortController();
    setError('');
    try {
      const c = await cleanUp(kind, file.grid, categories, askWith(claude, ctl.signal), setBusy);
      if (ctl.signal.aborted) return;
      setFile({ ...file, headerRow: c.headerRow });
      setMap(c.map);
      setChoices({ costIs: c.costIs, feePct: c.feePct, names: c.names, fixes: {} });
      setQuestions(c.questions);
      setCleaned({ unasked: c.unasked });
    } catch (e) {
      if (!ctl.signal.aborted && !wasStopped(e)) setError(problemText(e));
    } finally {
      if (stop.current === ctl) setBusy(null);
    }
  };

  const settle = (id: string) => setQuestions((q) => Object.fromEntries(Object.entries(q).filter(([k]) => k !== id)));
  const setColumn = (id: string, col: number) => { setMap({ ...map, [id]: col }); settle(`col:${id}`); };
  const setChoice = (id: 'costIs' | 'feePct', patch: Partial<Choices>) => { setChoices({ ...choices, ...patch }); settle(id); };
  const setName = (key: string, to: string) => {
    const { [key]: _, ...rest } = choices.names;
    setChoices({ ...choices, names: to ? { ...rest, [key]: to } : rest });
    settle(`name:${key}`);
  };
  // A question about a name disappears with the name, for example after picking another column.
  const pending = Object.entries(questions).filter(([id]) => !id.startsWith('name:') || names.some((n) => `name:${n.key}` === id));
  const fixed = Object.keys(choices.fixes).length;

  const finish = () => {
    if (!result?.rows.length || !file || pending.length) return;
    if (result.kind === 'sales') act((s) => putSales(s, result.rows, file.name, add, clear && !add), `${plural(result.rows.length, 'past sale')} added. Your starting rate is updated.`);
    else act((s) => putGoods(s, result.rows, file.name, add), `${plural(result.rows.length, 'line')} of goods added`);
    onClose();
  };

  const columnSelect = (id: string, required: boolean, inMap = false) => (
    <select id={`${inMap ? 'map' : 'ask'}-${id}`} aria-label={FIELDS[kind].find((f) => f.id === id)!.label} value={map[id] ?? -1} onChange={(e) => setColumn(id, Number(e.target.value))}>
      <option value={-1}>{required ? 'Choose a column' : 'Not in my file'}</option>{sheet!.headers.map((h, k) => <option key={k} value={k}>{h}</option>)}
    </select>);
  const costSelect = <select aria-label="What the cost column means" value={choices.costIs} onChange={(e) => setChoice('costIs', { costIs: e.target.value as Choices['costIs'], fixes: Object.fromEntries(Object.entries(choices.fixes).filter(([k]) => !k.endsWith(':cost'))) })}><option value="total">Total for the whole line</option><option value="unit">Cost of one unit</option></select>;
  const feeSelect = <select aria-label="What the fee column means" value={choices.feePct ? 'pct' : 'amt'} onChange={(e) => setChoice('feePct', { feePct: e.target.value === 'pct' })}><option value="amt">Dollar amounts</option><option value="pct">Percent of the sale price</option></select>;
  const nameSelect = (n: Name) => (
    <select aria-label={`Sort ${n.raw}`} value={choices.names[n.key] ?? ''} onChange={(e) => setName(n.key, e.target.value)}>
      <option value="">{n.field === 'guess' ? 'No category, leave out' : n.field === 'category' ? 'Keep as written' : n.field === 'exit' ? 'Not sorted' : 'Treat as new'}</option>
      {optionsFor(n.field, categories).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      {n.field === 'category' && <option value={SKIP}>Leave these rows out</option>}
    </select>);

  const example = () => {
    const r = result?.kind === 'sales' ? result.rows[0] : null;
    return r && r.units ? `With this setting, ${r.lot} is ${plural(r.units, 'unit')} that cost ${fmtMoney(r.costCents)} and sold for ${fmtMoney(r.grossCents)}, with ${fmtMoney(r.feeCents)} in fees.` : '';
  };
  const ask = ([id, why]: [string, string]): ReactNode => {
    const n = id.startsWith('name:') ? names.find((x) => `name:${x.key}` === id) : undefined;
    const f = id.startsWith('col:') ? FIELDS[kind].find((x) => `col:${x.id}` === id) : undefined;
    const title = n ? n.field === 'guess' ? `What category is “${n.raw}”?` : `What does “${n.raw}” mean?` : f ? `Which column is “${f.label}”?` : id === 'costIs' ? 'Is the cost for one unit or the whole line?' : 'Are fees dollars or a percent?';
    const blocked = f ? f.required && !(map[f.id] >= 0) : false;
    const i = f ? map[f.id] : -1;
    return <li key={id}>
      <div><b>{title}</b><span>{why}{n && ` In ${plural(n.rows, 'row')}.`}{i >= 0 && sheet!.rows[0][i] ? ` First value: ${sheet!.rows[0][i]}.` : ''}{(id === 'costIs' || id === 'feePct') && ` ${example()}`}</span></div>
      {n ? nameSelect(n) : f ? columnSelect(f.id, f.required) : id === 'costIs' ? costSelect : feeSelect}
      <button className="btn small" disabled={blocked} onClick={() => settle(id)}>{n && !choices.names[n.key] ? 'Leave it' : 'That’s right'}</button>
    </li>;
  };

  return (
    <Dialog title={kind === 'sales' ? 'Upload past liquidation sales' : 'Upload unsold goods'} onClose={onClose}>
      {!file || !sheet ? <div className="dlg">
        <label className="drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void pick(e.dataTransfer.files[0]); }}>
          <input id="file" type="file" accept=".csv,.tsv,.txt,.xlsx,.xls" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
          <b>Choose a CSV file</b><span>or drop it here. Messy is fine.</span>
        </label>
        <label className="field">Or paste cells straight from Excel or Google Sheets, with the header row
          <textarea id="paste" rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder={TEMPLATE[kind].split('\n')[0].replaceAll(',', '   ')} /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <p className="fine">Use made-up data, or data you have permission to use. The file is read in this browser. Nothing is sent anywhere unless you ask Claude to clean it up.</p>
        <footer>
          <button className="link" onClick={() => void downloadText(kind === 'sales' ? 'past_sales_template.csv' : 'unsold_goods_template.csv', TEMPLATE[kind])}>Download a template</button>
          <button className="btn" onClick={() => open(MESSY[kind], 'the messy example')}>Try a messy example</button>
          <button className="btn primary" disabled={!text.trim()} onClick={() => open(text, 'pasted cells')}>Use pasted cells</button>
        </footer>
      </div> : <div className="dlg">
        {!cleaned && <section className="assist" aria-live="polite">
          {busy ? <><div><b>{busy === 'columns' ? 'Claude is matching the columns' : 'Claude is sorting the names'}</b><p>Step {busy === 'columns' ? 1 : 2} of 2. This can take a minute or two.</p></div><button className="btn" onClick={() => { stop.current?.abort(); setBusy(null); }}>Stop</button></>
            : claude ? <><div><b>Is this file messy?</b><p>Claude can match the columns and sort the names, then you check its work. This sends the first 30 rows and the {kind === 'sales' ? 'category and exit names' : 'category and condition names, plus descriptions of items with no category,'} to Claude through your own account.</p></div><button className="btn primary" onClick={() => void runClaude()}>Clean up with Claude</button></>
              : <div><b>Claude cleanup is {claude === undefined ? 'loading' : 'not available here'}</b><p>{claude === undefined ? 'You can match the columns yourself in the meantime.' : 'It works in the shared demo when you are signed in to Claude. You can still match the columns yourself.'}</p></div>}
        </section>}
        {error && <p className="error" role="alert">{error}</p>}
        {cleaned && <section className="ask" aria-live="polite">
          <h3>{pending.length ? `${plural(pending.length, 'thing')} for you to check` : 'Everything is checked'}</h3>
          <p className="hint">Claude matched {plural(Object.values(map).filter((c) => c >= 0).length, 'column')} and sorted {plural(names.filter((n) => choices.names[n.key]).length, 'name')}. It cannot type in or edit an amount.{cleaned.unasked > 0 && ` ${plural(cleaned.unasked, 'more name')} did not fit in one request and will stay as written.`}</p>
          {pending.length > 0 && <ul>{pending.map(ask)}</ul>}
        </section>}
        {!busy && <>
          <div className="row-pick"><span>{plural(sheet.rows.length, 'row')} from {file.name}. Column names are in</span>
            <select aria-label="Row with the column names" value={file.headerRow} onChange={(e) => { const h = Number(e.target.value); setFile({ ...file, headerRow: h }); reset(file.grid, h); }}>
              {file.grid.slice(0, 30).map((r, i) => (r.filter(Boolean).length >= 2 || i === file.headerRow) && <option key={i} value={i}>row {i + 1}</option>)}
            </select></div>
          <div className="mapping">
            {FIELDS[kind].map((f) => {
              const i = map[f.id] ?? -1;
              return <div key={f.id} className={(f.required && i < 0) || questions[`col:${f.id}`] ? 'bad' : ''}><span>{f.label}{f.required ? '' : ' (optional)'}</span>
                {columnSelect(f.id, f.required, true)}
                {f.id === 'cost' && i >= 0 && costSelect}{f.id === 'fees' && i >= 0 && feeSelect}
                <small>{i >= 0 ? sheet.rows[0][i] || 'blank in the first row' : '\u00a0'}</small></div>;
            })}
          </div>
          {names.length > 0 && <details className="names" open={names.length <= 8}><summary>Check how {plural(names.length, 'name')} {names.length === 1 ? 'was' : 'were'} sorted</summary>
            <ul>{names.slice(0, 200).map((n) => <li key={n.key}><span><b>{n.raw}</b><small>{plural(n.rows, 'row')}{n.field === 'guess' ? ', no category in the file' : n.field === 'exit' ? ', exit' : n.field === 'condition' ? ', condition' : ''}</small></span>{nameSelect(n)}</li>)}</ul></details>}
          {missing.length > 0 && <p className="error" role="alert">Match these before continuing: {missing.join(', ')}.</p>}
          {result && <div className="note">
            <b>{plural(result.rows.length, 'row')} ready{result.rejected.length ? `, ${result.rejected.length} skipped` : ''}.</b>
            {result.kind === 'sales' && result.rows.length > 0 && <> Recovery rate in this file: {cents(score(result.rows).rate)} per dollar of cost.</>}
            {result.check && <p>{result.check.fileCents === result.check.sumCents ? `Sale prices add up to the file’s own total, ${fmtMoney(result.check.fileCents)}.` : `The file’s own total for sale prices is ${fmtMoney(result.check.fileCents)}, but these rows add up to ${fmtMoney(result.check.sumCents)}. Skipped rows may explain the difference.`}</p>}
            {result.warnings.map((w) => <p key={w}>{w}</p>)}
            {result.rejected.length > 0 && <details><summary>See skipped rows{result.rejected.some((r) => r.field) ? ' and fill in what is missing' : ''}</summary>
              <ul>{result.rejected.slice(0, 50).map((r) => <Skipped key={fixKey(r.row, r.field ?? '')} r={r} label={r.field === 'cost' ? (choices.costIs === 'unit' ? 'Cost of one unit' : 'Total for the line') : FIELDS[kind].find((f) => f.id === r.field)?.label ?? ''} categories={categories} onFix={(v) => setChoices({ ...choices, fixes: { ...choices.fixes, [fixKey(r.row, r.field!)]: v } })} />)}</ul>
              {result.rejected.length > 50 && <p>And {result.rejected.length - 50} more.</p>}</details>}
            {fixed > 0 && <p>You filled in {plural(fixed, 'cell')}. <button className="link" onClick={() => setChoices({ ...choices, fixes: {} })}>Clear what I filled in</button></p>}
          </div>}
          <fieldset>
            <label><input type="radio" name="mode" checked={!add} onChange={() => setAdd(false)} /> Replace {isSample ? 'the made-up data' : 'what is there now'}</label>
            <label><input type="radio" name="mode" checked={add} onChange={() => setAdd(true)} /> Add to {isSample ? 'the made-up data' : 'what is there now'}</label>
            {kind === 'sales' && !add && state.goodsName === null && state.goods.length > 0 && <label><input type="checkbox" checked={clear} onChange={(e) => setClear(e.target.checked)} /> Also clear the made-up goods and lots, so they do not affect your estimates</label>}
            {kind === 'goods' && !add && <p className="fine">Open lots will be cleared. Lots waiting for approval, approved or finished stay, and so do rescues.</p>}
          </fieldset>
        </>}
        <footer><button className="btn" onClick={() => { stop.current?.abort(); setBusy(null); setError(''); setFile(null); }}>Back</button>
          <button className="btn primary" disabled={!result?.rows.length || pending.length > 0 || busy !== null} onClick={finish}>{pending.length ? `Check ${plural(pending.length, 'thing')} first` : `Use ${plural(result?.rows.length ?? 0, 'row')}`}</button></footer>
      </div>}
    </Dialog>
  );
}

/** A skipped row. When one value would rescue it, the person can type that value in. */
function Skipped({ r, label: field, categories, onFix }: { r: Rejected; label: string; categories: string[]; onFix: (v: string) => void }) {
  const [v, setV] = useState('');
  const label = `${field} for row ${r.row}`;
  return <li>Row {r.row}: {r.reason}
    {r.field === 'category' && <select aria-label={label} value="" onChange={(e) => onFix(e.target.value)}><option value="">Choose a category</option>{categories.map((c) => <option key={c}>{c}</option>)}</select>}
    {r.field && r.field !== 'category' && <form onSubmit={(e) => { e.preventDefault(); if (v.trim()) onFix(v.trim()); }}><input aria-label={label} value={v} onChange={(e) => setV(e.target.value)} placeholder={field} /><button className="btn small" disabled={!v.trim()}>Fill in</button></form>}
  </li>;
}
