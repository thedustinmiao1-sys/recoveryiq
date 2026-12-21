import { useCallback, useMemo, useState } from 'react';
import { applyFilters, EMPTY_FILTERS, type ExceptionFilter, type Filters } from './state/filters';
import { useAppState } from './state/useAppState';
import { AssumptionsImport } from './ui/AssumptionsImport';
import { Dashboard } from './ui/Dashboard';
import { DispositionDetail } from './ui/DispositionDetail';
import { FilterBar } from './ui/FilterBar';
import { InventoryExplorer } from './ui/InventoryExplorer';
import { Results } from './ui/Results';
import { StoreDecisions } from './ui/StoreDecisions';
import { WarehouseCatch } from './ui/WarehouseCatch';

type View = 'overview' | 'stores' | 'warehouse' | 'inventory' | 'results' | 'assumptions';
const VIEWS: { id: View; label: string }[] = [
  { id: 'overview', label: 'Network overview' },
  { id: 'stores', label: 'Store decisions' },
  { id: 'warehouse', label: 'Warehouse catch' },
  { id: 'inventory', label: 'Inventory' },
  { id: 'results', label: 'Results' },
  { id: 'assumptions', label: 'Assumptions & data' },
];

export default function App() {
  const app = useAppState();
  const [view, setView] = useState<View>('overview');
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [openId, setOpenId] = useState<string | null>(null);

  const categories = useMemo(() => [...new Set(app.records.map((r) => r.category))].sort(), [app.records]);
  const regions = useMemo(() => [...new Set(app.records.map((r) => r.region).filter((x): x is string => !!x))].sort(), [app.records]);
  const filtered = useMemo(() => applyFilters(app.records, app.results, filters), [app.records, app.results, filters]);
  const openIndex = useMemo(() => (openId ? app.records.findIndex((r) => r.recordId === openId) : -1), [openId, app.records]);
  const close = useCallback(() => setOpenId(null), []);

  const drill = (exception: ExceptionFilter) => {
    setFilters({ ...filters, exception });
    setView('inventory');
  };
  const showFilters = view !== 'assumptions' && view !== 'results';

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
        {showFilters && (
          <FilterBar filters={filters} onChange={setFilters} categories={categories} regions={regions}
            showSite={view === 'overview' || view === 'inventory'} showSearch={view === 'inventory'} />
        )}
        {view === 'overview' && (
          <Dashboard records={filtered.records} results={filtered.results} totalRecordCount={app.records.length} settings={app.settings} onDrill={drill} />
        )}
        {view === 'stores' && <StoreDecisions records={filtered.records} results={filtered.results} settings={app.settings} onOpen={setOpenId} />}
        {view === 'warehouse' && <WarehouseCatch records={filtered.records} results={filtered.results} settings={app.settings} onOpen={setOpenId} />}
        {view === 'inventory' && <InventoryExplorer records={filtered.records} results={filtered.results} onOpen={setOpenId} />}
        {view === 'results' && <Results records={app.records} results={app.results} />}
        {view === 'assumptions' && <AssumptionsImport app={app} />}
      </main>

      <footer className="foot muted small">
        Recommendations are advisory and modeled from editable assumptions. Modeled uplift is not realized savings. All data is synthetic.
      </footer>

      {openIndex >= 0 && <DispositionDetail record={app.records[openIndex]} result={app.results[openIndex]} onClose={close} />}
    </div>
  );
}
