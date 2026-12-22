import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckContext, type Check } from './ctx';
import { buildDemand, buildDock, buildLotSeeds, buildSampleHistory, DESTINATIONS, DOCK } from './data';
import { cartonCall, DEFAULT_CHECK_SETTINGS, withSent } from './engine';
import { evaluateDock } from './metrics';
import { EMPTY_CHECK, load, pulled, save, type CheckState } from './state';
import { CheckScreen } from './CheckScreen';
import { PulledScreen } from './PulledScreen';
import { ResultsScreen } from './ResultsScreen';
import { RulesScreen } from './RulesScreen';

const TABS = [['check', 'Check cartons'], ['pulled', 'Pulled items'], ['results', 'Results'], ['rules', 'Rules']] as const;
type Tab = (typeof TABS)[number][0];
const tabFromHash = (): Tab => TABS.find(([t]) => `#${t}` === location.hash)?.[0] ?? 'check';

const cartons = buildDock();
const items = new Map(cartons.flatMap((c) => c.items.map((i) => [i.id, i] as const)));
const startBook = buildDemand();
const lots = buildLotSeeds();
const history = buildSampleHistory(DEFAULT_CHECK_SETTINGS, startBook);

export default function CheckApp() {
  const [state, setState] = useState<CheckState>(() => load() ?? EMPTY_CHECK);
  const [tab, setTab] = useState<Tab>(tabFromHash);
  const [confirmReset, setConfirmReset] = useState(false);
  useEffect(() => save(state), [state]);
  useEffect(() => {
    const f = () => setTab(tabFromHash());
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);
  const update = useCallback((f: (s: CheckState) => CheckState) => setState(f), []);

  const { decisions, settings } = state;
  const book = useMemo(() => withSent(startBook, Object.values(decisions).flatMap((d) =>
    d.storeId ? [{ storeId: d.storeId, dept: d.dept, tier: items.get(d.itemId)!.tier, units: d.units }] : [])), [decisions]);
  const verdicts = useMemo(() => evaluateDock(cartons, settings, DESTINATIONS, book), [settings, book]);
  const calls = useMemo(() => new Map(cartons.map((c) => [c.id, cartonCall(c.items, verdicts, settings)])), [verdicts, settings]);
  const ctx: Check = { state, update, cartons, items, book, startBook, verdicts, calls, lots, history };

  const pulledCount = pulled(state).length;
  const go = (t: Tab) => { setTab(t); location.hash = t; scrollTo(0, 0); };

  return (
    <CheckContext.Provider value={ctx}>
      <header className="lc-top">
        <div className="lc-brand">
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width={28} height={28} />
          <strong>RecoveryIQ</strong><span className="muted">Last check</span>
        </div>
        <nav className="lc-tabs" aria-label="Screens">
          {TABS.map(([t, label]) => (
            <button key={t} className={tab === t ? 'on' : ''} aria-current={tab === t ? 'page' : undefined} onClick={() => go(t)}>
              {label}{t === 'pulled' && pulledCount > 0 && <span className="nav-badge">{pulledCount}</span>}
            </button>
          ))}
        </nav>
        <span className="lc-dock">{DOCK}, liquidation dock</span>
      </header>
      <main className="lc-main">
        {tab === 'check' && <CheckScreen />}
        {tab === 'pulled' && <PulledScreen onCheck={() => go('check')} />}
        {tab === 'results' && <ResultsScreen />}
        {tab === 'rules' && <RulesScreen />}
      </main>
      <footer className="lc-foot">
        <span>Demo with synthetic data for a fictional retailer. Prices, costs and chances are placeholders, not market data.</span>
        {confirmReset
          ? <span className="row-actions">Clear all your decisions and rules?
              <button className="btn ghost small" onClick={() => setConfirmReset(false)}>Keep</button>
              <button className="btn primary small" onClick={() => { setState(EMPTY_CHECK); setConfirmReset(false); go('check'); }}>Start over</button></span>
          : <button className="btn link" onClick={() => setConfirmReset(true)}>Start the demo over</button>}
      </footer>
    </CheckContext.Provider>
  );
}
