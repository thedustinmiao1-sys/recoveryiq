import { useMemo, useState } from 'react';
import { downloadText } from '../ui/format';
import { cents, plural, useDesk } from './ctx';
import { FIELDS, guessColumns, importGoods, importSales, missingRequired, readSheet, TEMPLATE, type ImportKind, type Sheet } from './importer';
import { score } from './model';
import { Dialog } from './parts';
import { putGoods, putSales } from './state';

export function ImportDialog({ kind, onClose }: { kind: ImportKind; onClose: () => void }) {
  const { state, act } = useDesk();
  const isSample = kind === 'sales' ? state.salesName === null : state.goodsName === null;
  const [sheet, setSheet] = useState<{ name: string; sheet: Sheet } | null>(null);
  const [map, setMap] = useState<Record<string, number>>({});
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [add, setAdd] = useState(!isSample);
  const [clear, setClear] = useState(state.goodsName === null && state.goods.length > 0);
  const [stamp] = useState(() => `U${Date.now().toString(36)}`);

  const open = (raw: string, name: string) => {
    const s = readSheet(raw);
    if (s.headers.length < 3 || !s.rows.length) { setError('I need a header row and at least one row of data, with at least three columns.'); return; }
    setError(''); setMap(guessColumns(kind, s.headers)); setSheet({ name, sheet: s });
  };
  const file = async (f?: File) => {
    if (!f) return;
    if (/\.xls[xmb]?$/i.test(f.name)) { setError('Excel files cannot be read directly. Copy the cells and paste them below, or save the sheet as CSV.'); return; }
    if (f.size > 5_000_000) { setError('That file is over 5 MB. Try a shorter date range.'); return; }
    open(await f.text(), f.name);
  };

  const missing = missingRequired(kind, map);
  const result = useMemo(() => {
    if (!sheet || missing.length) return null;
    return kind === 'sales' ? { kind, ...importSales(sheet.sheet, map, stamp) } as const : { kind, ...importGoods(sheet.sheet, map, stamp) } as const;
  }, [kind, sheet, map, stamp, missing.length]);

  const finish = () => {
    if (!result?.rows.length || !sheet) return;
    if (result.kind === 'sales') act((s) => putSales(s, result.rows, sheet.name, add, clear && !add), `${plural(result.rows.length, 'past sale')} added. Your starting rate is updated.`);
    else act((s) => putGoods(s, result.rows, sheet.name, add), `${plural(result.rows.length, 'line')} of goods added`);
    onClose();
  };

  return (
    <Dialog title={kind === 'sales' ? 'Upload past liquidation sales' : 'Upload unsold goods'} onClose={onClose}>
      {!sheet ? <div className="dlg">
        <label className="drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void file(e.dataTransfer.files[0]); }}>
          <input id="file" type="file" accept=".csv,.tsv,.txt,.xlsx,.xls" onChange={(e) => { void file(e.target.files?.[0]); e.target.value = ''; }} />
          <b>Choose a CSV file</b><span>or drop it here</span>
        </label>
        <label className="field">Or paste cells straight from Excel or Google Sheets, with the header row
          <textarea id="paste" rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder={TEMPLATE[kind].split('\n')[0].replaceAll(',', '   ')} /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <p className="fine">Use made-up data, or data you have permission to use. The file is read in this browser and is not sent anywhere.</p>
        <footer>
          <button className="link" onClick={() => void downloadText(kind === 'sales' ? 'past_sales_template.csv' : 'unsold_goods_template.csv', TEMPLATE[kind])}>Download a template</button>
          <button className="btn" onClick={() => open(TEMPLATE[kind], 'the template')}>Try the template rows</button>
          <button className="btn primary" disabled={!text.trim()} onClick={() => open(text, 'pasted cells')}>Use pasted cells</button>
        </footer>
      </div> : <div className="dlg">
        <p>{plural(sheet.sheet.rows.length, 'row')} from {sheet.name}. Check that each column is matched correctly.</p>
        <div className="mapping">
          {FIELDS[kind].map((f) => {
            const i = map[f.id] ?? -1;
            return <label key={f.id} className={f.required && i < 0 ? 'bad' : ''}><span>{f.label}{f.required ? '' : ' (optional)'}</span>
              <select id={`map-${f.id}`} value={i} onChange={(e) => setMap({ ...map, [f.id]: Number(e.target.value) })}>
                <option value={-1}>Not in my file</option>{sheet.sheet.headers.map((h, k) => <option key={k} value={k}>{h}</option>)}
              </select><small>{i >= 0 ? sheet.sheet.rows[0][i] || 'blank in the first row' : '\u00a0'}</small></label>;
          })}
        </div>
        {missing.length > 0 && <p className="error" role="alert">Match these before continuing: {missing.join(', ')}.</p>}
        {result && <div className="note">
          <b>{plural(result.rows.length, 'row')} ready{result.rejected.length ? `, ${result.rejected.length} skipped` : ''}.</b>
          {result.kind === 'sales' && result.rows.length > 0 && <> Recovery rate in this file: {cents(score(result.rows).rate)} per dollar of cost.</>}
          {result.warnings.map((w) => <p key={w}>{w}</p>)}
          {result.rejected.length > 0 && <details><summary>See skipped rows</summary><ul>{result.rejected.slice(0, 50).map((r) => <li key={r.row}>Row {r.row}: {r.reason}</li>)}</ul>{result.rejected.length > 50 && <p>And {result.rejected.length - 50} more.</p>}</details>}
        </div>}
        <fieldset>
          <label><input type="radio" name="mode" checked={!add} onChange={() => setAdd(false)} /> Replace {isSample ? 'the made-up data' : 'what is there now'}</label>
          <label><input type="radio" name="mode" checked={add} onChange={() => setAdd(true)} /> Add to {isSample ? 'the made-up data' : 'what is there now'}</label>
          {kind === 'sales' && !add && state.goodsName === null && state.goods.length > 0 && <label><input type="checkbox" checked={clear} onChange={(e) => setClear(e.target.checked)} /> Also clear the made-up goods and lots, so they do not affect your estimates</label>}
          {kind === 'goods' && !add && <p className="fine">Open lots will be cleared. Sent and finished lots stay.</p>}
        </fieldset>
        <footer><button className="btn" onClick={() => setSheet(null)}>Back</button><button className="btn primary" disabled={!result?.rows.length} onClick={finish}>Use {plural(result?.rows.length ?? 0, 'row')}</button></footer>
      </div>}
    </Dialog>
  );
}
