import { useCallback, useMemo, useState } from 'react';
import { applyFilters, EMPTY_FILTERS, type ExceptionFilter, type Filters } from './state/filters';
import { useAppState } from './state/useAppState';
import { AssumptionsImport } from './ui/AssumptionsImport';
import { Dashboard } from './ui/Dashboard';
import { DispositionDetail } from './ui/DispositionDetail';
import { FilterBar } from './ui/FilterBar';
import { InventoryExplorer } from './ui/InventoryExplorer';

type View = 'dashboard' | 'inventory' | 'assumptions';
const VIEWS: { id: View; label: string }[] = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'inventory', label: 'Inventory' },
  { id: 'assumptions', label: 'Assumptions & import' },
];

export default function App() {
  const app = useAppState();
  const [view, setView] = useState<View>('dashboard');
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [openId, setOpenId] = useState<string | null>(null);

  const categories = useMemo(() => [...new Set(app.records.map((r) => r.category))].sort(), [app.records]);
  const filtered = useMemo(() => applyFilters(app.records, app.results, filters), [app.records, app.results, filters]);
  const openIndex = openId ? app.records.findIndex((r) => r.recordId === openId) : -1;
  const close = useCallback(() => setOpenId(null), []);

  const drill = (exception: ExceptionFilter) => {
    setFilters({ ...filters, exception });
    setView('inventory');
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width={28} height={28} />
          <span>RecoveryIQ</span>
          <span className="pill">Demo · synthetic data</span>
        </div>
        <nav aria-label="Main">
          {VIEWS.map((v) => (
            <button key={v.id} className={`nav-btn${view === v.id ? ' active' : ''}`} aria-current={view === v.id ? 'page' : undefined} onClick={() => setView(v.id)}>
              {v.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="content">
        {view !== 'assumptions' && (
          <FilterBar filters={filters} onChange={setFilters} categories={categories} />
        )}
        {view === 'dashboard' && (
          <Dashboard records={filtered.records} results={filtered.results} totalRecordCount={app.records.length} onDrill={drill} />
        )}
        {view === 'inventory' && <InventoryExplorer records={filtered.records} results={filtered.results} onOpen={setOpenId} />}
        {view === 'assumptions' && <AssumptionsImport app={app} />}
      </main>

      <footer className="foot muted small">
        Recommendations are advisory and modeled from editable assumptions. Modeled uplift is not realized savings. All data is synthetic.
      </footer>

      {openIndex >= 0 && <DispositionDetail record={app.records[openIndex]} result={app.results[openIndex]} onClose={close} />}
    </div>
  );
}
