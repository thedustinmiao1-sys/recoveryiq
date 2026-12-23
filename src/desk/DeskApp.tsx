import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Approvals } from './Approvals';
import { Assumptions } from './Assumptions';
import { DeskContext, lotHash, type DeskCtx } from './ctx';
import { Goods } from './Goods';
import { LotDetail } from './LotDetail';
import { Lots } from './Lots';
import { buildEvidence, lotStatus, startingRate } from './model';
import { Icon, type IconName } from './parts';
import { PEOPLE } from './people';
import { RescueScreen } from './RescueScreen';
import { rescueCalls, rescueStatus, sellShare, sortedExits } from './rescue';
import { Results } from './Results';
import { RETAILER } from './sample';
import { Scorecard } from './Scorecard';
import { Search } from './Search';
import { freeItems, freshState, load, outletUsed, save, type State } from './state';
import { Week } from './Week';

const NAV: [IconName, string][] = [['week', 'This week'], ['rescue', 'Rescue'], ['goods', 'Goods to clear'], ['lots', 'Lots'], ['approvals', 'Approvals'], ['results', 'Results'], ['scorecard', 'Scorecard'], ['assumptions', 'Assumptions']];
const readHash = () => location.hash.slice(1) || 'week';

export default function DeskApp() {
  const [state, setState] = useState<State>(() => load() ?? freshState());
  const [page, setPage] = useState(readHash);
  const [toast, setToast] = useState<{ n: number; text: string; undo: State | null } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const count = useRef(0);
  const now = useRef(state);

  useEffect(() => { now.current = state; save(state); }, [state]);
  useEffect(() => {
    const f = () => { setPage(readHash()); scrollTo(0, 0); };
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 9000);
    return () => clearTimeout(t);
  }, [toast]);

  const go = useCallback((h: string) => { location.hash = h; setPage(h); }, []);
  const act = useCallback((f: (s: State) => State, text: string, log = text) => {
    const before = now.current;
    const changed = f(before);
    if (changed === before) return;
    const after = { ...changed, log: [...changed.log, { at: new Date().toISOString(), by: before.userId, text: log }] };
    now.current = after;
    setState(after);
    setToast({ n: ++count.current, text, undo: before });
  }, []);
  /** Undo restores the work but not the record: both the change and its undoing stay on it. */
  const undo = useCallback((to: State) => {
    const cur = now.current, last = cur.log.at(-1)?.text ?? '';
    const next = { ...to, userId: cur.userId, log: [...cur.log, { at: new Date().toISOString(), by: cur.userId, text: `Undid: ${last}` }] };
    now.current = next; setState(next); setToast(null);
  }, []);
  const say = useCallback((text: string) => setToast({ n: ++count.current, text, undo: null }), []);

  const items = useMemo(() => new Map(state.goods.map((i) => [i.id, i])), [state.goods]);
  const ctx: DeskCtx = useMemo(() => {
    const desk = { assumptions: state.assumptions, evidence: buildEvidence(state.sales, state.lots, items), outletSpaceLeft: Math.max(0, state.assumptions.outletSpace - outletUsed(state, items)) };
    const free = freeItems(state), share = sellShare(state.rescues, state.assumptions);
    const calls = rescueCalls(free, sortedExits(free, desk), desk, state.rescues, share.share);
    return {
    state, items, act, say, go, desk, share, calls,
    todo: calls.filter((c) => c.worthIt && !state.passed[c.item.id]).sort((a, b) => b.gainCents - a.gainCents),
    start: startingRate(state.sales, state.assumptions.minHistory),
    };
  }, [state, items, act, say, go]);

  const lot = state.lots.find((l) => lotHash(l.id) === page);
  const current = lot || page.startsWith('lot-') ? 'lots' : NAV.some(([h]) => h === page) ? page : 'week';
  const badge: Record<string, number> = { goods: freeItems(state).length, lots: state.lots.filter((l) => lotStatus(l) !== 'done').length, rescue: ctx.todo.length,
    approvals: state.lots.filter((l) => lotStatus(l) === 'pending').length + state.rescues.filter((r) => rescueStatus(r) === 'pending').length };
  const sample = state.salesName === null || (state.goodsName === null && state.goods.length > 0);

  return (
    <DeskContext.Provider value={ctx}>
      <div className="app">
        <aside>
          <div className="brand"><img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width={30} height={30} /><strong>Recovery desk</strong></div>
          <nav aria-label="Screens">
            {NAV.map(([h, label]) => (
              <a key={h} href={`#${h}`} aria-current={current === h ? 'page' : undefined} onClick={(e) => { e.preventDefault(); go(h); scrollTo(0, 0); }}>
                <Icon name={h} />{label}{badge[h] > 0 && <span className="count">{badge[h]}</span>}
              </a>
            ))}
          </nav>
          <div className="foot">
            {sample && <p><b>{RETAILER} is made up.</b> So are its sales, buyers, prices and costs.</p>}
            {confirming
              ? <p>Clear your changes and uploads? <button className="link" onClick={() => { act(freshState, 'Demo started over'); setConfirming(false); go('week'); }}>Yes, start over</button> <button className="link" onClick={() => setConfirming(false)}>Keep them</button></p>
              : <button className="link" onClick={() => setConfirming(true)}>Start the demo over</button>}
          </div>
        </aside>
        <div className="main">
          <div className="top"><Search /><label className="who"><span>{sample ? RETAILER : 'Your data'}, working as</span>
            <select id="who" value={state.userId} onChange={(e) => { const next = { ...now.current, userId: e.target.value }; now.current = next; setState(next); setToast(null); }}>{PEOPLE.map((p) => <option key={p.id} value={p.id}>{p.name}, {p.title.toLowerCase()}</option>)}</select></label></div>
          <main>
            {current === 'week' && <Week />}
            {current === 'rescue' && <RescueScreen />}
            {current === 'approvals' && <Approvals />}
            {current === 'scorecard' && <Scorecard />}
            {current === 'goods' && <Goods />}
            {current === 'lots' && (lot ? <LotDetail key={lot.id} lot={lot} /> : <Lots />)}
            {current === 'results' && <Results />}
            {current === 'assumptions' && <Assumptions />}
          </main>
        </div>
      </div>
      <div aria-live="polite">
        {toast && (
          <div className="toast" key={toast.n}>{toast.text}
            {toast.undo && <button onClick={() => undo(toast.undo!)}>Undo</button>}
            <button aria-label="Dismiss" onClick={() => setToast(null)}><Icon name="close" /></button>
          </div>
        )}
      </div>
    </DeskContext.Provider>
  );
}
