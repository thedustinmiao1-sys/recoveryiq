import { useCallback, useMemo, useState } from 'react';
import { RETAILER_NAME } from './data/synthetic';
import { isWarehouseLocation } from './engine/types';
import { approvalState, storesByLoad } from './state/daily';
import { applyFilters, EMPTY_FILTERS, type ExceptionFilter, type Filters } from './state/filters';
import { useAppState } from './state/useAppState';
import { Approvals } from './ui/Approvals';
import { Controls } from './ui/Controls';
import { Dashboard } from './ui/Dashboard';
import { DispositionDetail } from './ui/DispositionDetail';
import { FilterBar } from './ui/FilterBar';
import { GlobalSearch, type SearchHit } from './ui/GlobalSearch';
import { InventoryExplorer } from './ui/InventoryExplorer';
import { Results } from './ui/Results';
import { StoreDecisions } from './ui/StoreDecisions';
import { StoreToday } from './ui/StoreToday';
import { VpWeekly } from './ui/VpWeekly';
import { WarehouseCatch } from './ui/WarehouseCatch';
import { WarehouseToday } from './ui/WarehouseToday';

type Role = 'vp' | 'dc' | 'store';
type Page = 'weekly' | 'approvals' | 'network' | 'stores' | 'results' | 'controls' | 'dc-today' | 'dc-scan' | 'store-today' | 'inventory';

const ROLES: { id: Role; title: string; cadence: string; initials: string; home: Page }[] = [
  { id: 'vp', title: 'VP, Stores & Distribution', cadence: 'Weekly review and controls', initials: 'VP', home: 'weekly' },
  { id: 'dc', title: 'Warehouse manager', cadence: 'Daily', initials: 'DC', home: 'dc-today' },
  { id: 'store', title: 'Store manager', cadence: 'Daily', initials: 'SM', home: 'store-today' },
];

const NAV: Record<Role, { id: Page; label: string; icon: string }[]> = {
  vp: [
    { id: 'weekly', label: 'Weekly review', icon: 'M3 13h4v5H3zM8 8h4v10H8zM13 3h4v15h-4z' },
    { id: 'approvals', label: 'Approvals', icon: 'M7.5 13.6 4 10.1l-1.1 1.1 4.6 4.6 9.6-9.6L16 5.1z' },
    { id: 'network', label: 'Network detail', icon: 'M10 2a3 3 0 1 1 0 6 3 3 0 0 1 0-6ZM4 12a3 3 0 1 1 0 6 3 3 0 0 1 0-6Zm12 0a3 3 0 1 1 0 6 3 3 0 0 1 0-6ZM9.3 7.8l-3.6 4.6M10.7 7.8l3.6 4.6' },
    { id: 'stores', label: 'Store network', icon: 'M3 8 5 3h10l2 5v1a2 2 0 0 1-3 1.7A2 2 0 0 1 10 11a2 2 0 0 1-4-.3A2 2 0 0 1 3 9zM4 12v6h12v-6' },
    { id: 'results', label: 'Results', icon: 'M3 17h14M5 14l3-4 3 2 4-6' },
    { id: 'controls', label: 'Controls', icon: 'M4 5h12M4 10h12M4 15h12M7 3v4M13 8v4M9 13v4' },
  ],
  dc: [
    { id: 'dc-today', label: 'Today at the DC', icon: 'M2 8l8-5 8 5v9H2zM6 17v-5h8v5' },
    { id: 'dc-scan', label: 'Receiving scan', icon: 'M3 5v10M6 5v10M8 5v10M11 5v10M14 5v10M17 5v10' },
  ],
  store: [{ id: 'store-today', label: 'Today in store', icon: 'M3 8 5 3h10l2 5v1a2 2 0 0 1-3 1.7A2 2 0 0 1 10 11a2 2 0 0 1-4-.3A2 2 0 0 1 3 9zM4 12v6h12v-6' }],
};

const PAGE_TITLES: Record<Page, string> = {
  weekly: 'Weekly review', approvals: 'Approvals', network: 'Network detail', stores: 'Store network', results: 'Results', controls: 'Controls',
  'dc-today': 'Today at the DC', 'dc-scan': 'Receiving scan', 'store-today': 'Today in store', inventory: 'Inventory',
};

export default function App() {
  const app = useAppState();
  const [role, setRole] = useState<Role>('vp');
  const [page, setPage] = useState<Page>('weekly');
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [openId, setOpenId] = useState<string | null>(null);

  const categories = useMemo(() => [...new Set(app.records.map((r) => r.category))].sort(), [app.records]);
  const regions = useMemo(() => [...new Set(app.records.map((r) => r.region).filter((x): x is string => !!x))].sort(), [app.records]);
  const dcs = useMemo(() => [...new Set(app.records.filter((r) => isWarehouseLocation(r.locationId)).map((r) => r.locationId))].sort(), [app.records]);
  const stores = useMemo(() => storesByLoad(app.records), [app.records]);
  const [dcPick, setDc] = useState('');
  const [storePick, setStore] = useState('');
  const dc = dcs.includes(dcPick) ? dcPick : dcs[0] ?? '';
  const store = stores.some((s) => s.id === storePick) ? storePick : stores[0]?.id ?? '';

  const filtered = useMemo(() => applyFilters(app.records, app.results, filters), [app.records, app.results, filters]);
  const openIndex = useMemo(() => (openId ? app.records.findIndex((r) => r.recordId === openId) : -1), [openId, app.records]);
  const pendingCount = useMemo(() => app.results.filter((r) => approvalState(r, app.approvals) === 'pending').length, [app.results, app.approvals]);
  const dcRecords = useMemo(() => {
    const recs = [];
    const ress = [];
    for (let i = 0; i < app.records.length; i++) if (app.records[i].locationId === dc) { recs.push(app.records[i]); ress.push(app.results[i]); }
    return { records: recs, results: ress };
  }, [app.records, app.results, dc]);
  const close = useCallback(() => setOpenId(null), []);

  const go = (r: Role, p: Page) => { setRole(r); setPage(p); window.scrollTo(0, 0); };
  const drill = (exception: ExceptionFilter) => { setFilters({ ...filters, exception }); go(role, 'inventory'); };
  const openDc = (id: string) => { setDc(id); go('dc', 'dc-today'); };
  const onSearch = (h: SearchHit) => {
    if (h.kind === 'store') { setStore(h.id); go('store', 'store-today'); }
    else if (h.kind === 'dc') openDc(h.id);
    else if (h.kind === 'lot') setOpenId(h.id);
    else { setFilters({ ...EMPTY_FILTERS, search: h.id }); go(role, 'inventory'); }
  };
  const showFilters = page === 'network' || page === 'stores' || page === 'inventory';
  const activeRole = ROLES.find((r) => r.id === role)!;

  return (
    <div className="shell">
      <aside className="sidebar" aria-label="Navigation">
        <div className="brand">
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width={28} height={28} />
          <div><div className="brand-name">RecoveryIQ</div><div className="brand-sub">{RETAILER_NAME} · demo</div></div>
        </div>

        <div className="role-block">
          <div className="side-label" id="role-label">Viewing as</div>
          <div className="roles" role="radiogroup" aria-labelledby="role-label">
            {ROLES.map((r) => (
              <button key={r.id} role="radio" aria-checked={role === r.id} className={`role${role === r.id ? ' on' : ''}`} onClick={() => go(r.id, r.home)}>
                <span className="avatar" aria-hidden="true">{r.initials}</span>
                <span><span className="role-title">{r.title}</span><span className="role-sub">{r.cadence}</span></span>
              </button>
            ))}
          </div>
        </div>

        <nav aria-label={`${activeRole.title} pages`}>
          <div className="side-label">{activeRole.title}</div>
          {NAV[role].map((n) => (
            <NavItem key={n.id} label={n.label} icon={n.icon} active={page === n.id} onClick={() => go(role, n.id)}
              badge={n.id === 'approvals' && pendingCount > 0 ? pendingCount : undefined} />
          ))}
          <div className="side-label">Everyone</div>
          <NavItem label="Inventory" icon="M3 4h14v4H3zM3 10h14v6H3zM8 6h4M8 13h4" active={page === 'inventory'} onClick={() => go(role, 'inventory')} />
        </nav>

        <div className="side-foot">
          {RETAILER_NAME} is a fictional retailer. All data is synthetic. Recommendations are modeled from editable assumptions, not realized savings.
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="crumb"><span className="muted">{activeRole.title}</span><span className="muted" aria-hidden="true"> / </span><strong>{PAGE_TITLES[page]}</strong></div>
          <GlobalSearch records={app.records} onPick={onSearch} />
          <span className="pill">{app.dataSource === 'demo' ? 'Synthetic demo data' : `Uploaded: ${app.uploadName}`}</span>
        </header>

        <main className="content">
          {app.storageWarning && <p className="alert warn">{app.storageWarning}</p>}
          {showFilters && (
            <FilterBar filters={filters} onChange={setFilters} categories={categories} regions={regions}
              showSite={page !== 'stores'} showSearch={page === 'inventory'} />
          )}
          {page === 'weekly' && (
            <VpWeekly records={app.records} results={app.results} settings={app.settings} approvals={app.approvals}
              onApprovals={() => go('vp', 'approvals')} onDc={openDc} />
          )}
          {page === 'approvals' && (
            <Approvals records={app.records} results={app.results} settings={app.settings} approvals={app.approvals} onDecide={app.decide} onOpen={setOpenId} />
          )}
          {page === 'network' && (
            <Dashboard records={filtered.records} results={filtered.results} totalRecordCount={app.records.length} settings={app.settings} onDrill={drill} />
          )}
          {page === 'stores' && <StoreDecisions records={filtered.records} results={filtered.results} settings={app.settings} onOpen={setOpenId} />}
          {page === 'results' && <Results records={app.records} results={app.results} />}
          {page === 'controls' && <Controls app={app} />}
          {page === 'dc-today' && (
            <WarehouseToday records={app.records} results={app.results} settings={app.settings} approvals={app.approvals}
              dc={dc} dcs={dcs} onDc={setDc} onOpen={setOpenId} onScan={() => go('dc', 'dc-scan')} />
          )}
          {page === 'dc-scan' && <WarehouseCatch records={dcRecords.records} results={dcRecords.results} settings={app.settings} onOpen={setOpenId} />}
          {page === 'store-today' && (
            <StoreToday records={app.records} results={app.results} approvals={app.approvals} store={store} stores={stores} onStore={setStore} onOpen={setOpenId} />
          )}
          {page === 'inventory' && <InventoryExplorer records={filtered.records} results={filtered.results} onOpen={setOpenId} />}
        </main>
      </div>

      {openIndex >= 0 && <DispositionDetail record={app.records[openIndex]} result={app.results[openIndex]} onClose={close} />}
    </div>
  );
}

function NavItem({ label, icon, active, onClick, badge }: { label: string; icon: string; active: boolean; onClick: () => void; badge?: number }) {
  return (
    <button className={`nav-item${active ? ' active' : ''}`} aria-current={active ? 'page' : undefined} onClick={onClick}>
      <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d={icon} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" /></svg>
      <span>{label}</span>
      {badge !== undefined && <span className="nav-badge">{badge}</span>}
    </button>
  );
}
