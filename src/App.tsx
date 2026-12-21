import { useCallback, useMemo, useState } from 'react';
import { RETAILER_NAME } from './data/synthetic';
import { indexAssumptions } from './engine/recovery';
import { isWarehouseLocation } from './engine/types';
import { buildInbound, buildStoreTasks, USERS, type RoleId } from './ops/model';
import { todayOf } from './ops/selectors';
import { can } from './ops/state';
import { applyFilters, EMPTY_FILTERS, type Filters } from './state/filters';
import { useAppState } from './state/useAppState';
import { Approvals } from './ui/Approvals';
import { Controls } from './ui/Controls';
import { AuditTrail, DirectorWeekly, Partners, VpMonthly } from './ui/Corporate';
import { WorkspaceContext, type Page, type Workspace } from './ui/ctx';
import { DispositionDetail } from './ui/DispositionDetail';
import { FilterBar } from './ui/FilterBar';
import { GlobalSearch, type SearchHit } from './ui/GlobalSearch';
import { InventoryExplorer } from './ui/InventoryExplorer';
import { LotBuilder } from './ui/LotBuilder';
import { Receiving } from './ui/Receiving';
import { IncomingLots, LotSales } from './ui/Sales';
import { SendBack } from './ui/SendBack';
import { StorePennyOut } from './ui/StorePennyOut';

const ICON = {
  store: 'M3 8 5 3h10l2 5v1a2 2 0 0 1-3 1.7A2 2 0 0 1 10 11a2 2 0 0 1-4-.3A2 2 0 0 1 3 9zM4 12v6h12v-6',
  dc: 'M2 8l8-5 8 5v9H2zM6 17v-5h8v5',
  back: 'M8 5 3 10l5 5M3 10h9a5 5 0 0 1 5 5v1',
  lots: 'M3 6l7-3 7 3-7 3zM3 6v8l7 3 7-3V6M10 9v8',
  incoming: 'M10 3v10M6 9l4 4 4-4M3 17h14',
  sales: 'M4 4h12v4H4zM6 8v8h8V8M9 11h2',
  weekly: 'M3 13h4v5H3zM8 8h4v10H8zM13 3h4v15h-4z',
  monthly: 'M3 5h14v12H3zM3 9h14M7 3v4M13 3v4',
  approvals: 'M7.5 13.6 4 10.1l-1.1 1.1 4.6 4.6 9.6-9.6L16 5.1z',
  partners: 'M7 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM13 9a2.5 2.5 0 1 0 0-5M2 17a5 5 0 0 1 10 0M12 12a4 4 0 0 1 6 4',
  controls: 'M4 5h12M4 10h12M4 15h12M7 3v4M13 8v4M9 13v4',
  audit: 'M5 3h8l3 3v11H5zM8 8h5M8 11h5M8 14h3',
  inventory: 'M3 4h14v4H3zM3 10h14v6H3zM8 6h4M8 13h4',
};

const PAGES: Record<Page, { label: string; icon: string }> = {
  store: { label: 'Penny-out decisions', icon: ICON.store },
  receiving: { label: 'Receiving', icon: ICON.dc },
  sendback: { label: 'Send-back list', icon: ICON.back },
  lots: { label: 'Lot builder', icon: ICON.lots },
  incoming: { label: 'Incoming lots', icon: ICON.incoming },
  sales: { label: 'Lot sales', icon: ICON.sales },
  weekly: { label: 'Weekly review', icon: ICON.weekly },
  monthly: { label: 'Monthly summary', icon: ICON.monthly },
  approvals: { label: 'Approvals', icon: ICON.approvals },
  partners: { label: 'Partners', icon: ICON.partners },
  controls: { label: 'Controls', icon: ICON.controls },
  audit: { label: 'Audit trail', icon: ICON.audit },
  inventory: { label: 'Inventory', icon: ICON.inventory },
};

const OPERATIONS: Page[] = ['store', 'receiving', 'sendback', 'lots', 'incoming', 'sales'];

const NAV: Record<RoleId, { main: Page[]; oversight: boolean }> = {
  store: { main: ['store'], oversight: false },
  warehouse: { main: ['receiving', 'sendback', 'lots'], oversight: false },
  sales: { main: ['incoming', 'sales'], oversight: false },
  director: { main: ['weekly', 'approvals', 'partners', 'controls', 'audit'], oversight: true },
  vp: { main: ['monthly', 'weekly', 'approvals', 'audit', 'controls'], oversight: true },
};

const ROLE_ORDER: RoleId[] = ['store', 'warehouse', 'sales', 'director', 'vp'];

export default function App() {
  const app = useAppState();
  const [role, setRole] = useState<RoleId>('store');
  const [page, setPage] = useState<Page>('store');
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [openId, setOpenId] = useState<string | null>(null);
  const [storePick, setStore] = useState('');
  const [dcPick, setDc] = useState('');

  const today = useMemo(() => todayOf(app.records), [app.records]);
  const index = useMemo(() => new Map(app.records.map((r, i) => [r.recordId, i])), [app.records]);
  const assumptionIndex = useMemo(() => indexAssumptions(app.assumptions), [app.assumptions]);
  const tasks = useMemo(() => buildStoreTasks(app.records, app.results, today), [app.records, app.results, today]);
  const baseInbound = useMemo(() => buildInbound(app.records, today, app.settings), [app.records, today, app.settings]);
  const dcs = useMemo(() => [...new Set(app.records.filter((r) => isWarehouseLocation(r.locationId)).map((r) => r.locationId))].sort(), [app.records]);
  const stores = useMemo(() => {
    // Stores with the most money riding on a different second opinion come first.
    const m = new Map<string, number>();
    for (const t of tasks) m.set(t.rec.locationId, (m.get(t.rec.locationId) ?? 0) + (t.disagrees ? Math.max(0, t.stakeCents) : 0));
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([id]) => id);
  }, [tasks]);
  const store = stores.includes(storePick) ? storePick : stores[0] ?? '';
  const dc = dcs.includes(dcPick) ? dcPick : dcs[0] ?? '';
  const user = USERS[role];
  const pending = app.ops.approvals.filter((a) => a.status === 'pending').length;

  const go = useCallback((p: Page) => { setPage(p); window.scrollTo(0, 0); }, []);
  const ws: Workspace = {
    app, user, role, today, index, assumptionIndex, tasks, baseInbound, dcs, stores, store, setStore, dc, setDc,
    open: setOpenId, go, allowed: (p) => can(role, p),
  };
  const filtered = useMemo(() => applyFilters(app.records, app.results, filters), [app.records, app.results, filters]);
  const categories = useMemo(() => [...new Set(app.records.map((r) => r.category))].sort(), [app.records]);
  const regions = useMemo(() => [...new Set(app.records.map((r) => r.region).filter((x): x is string => !!x))].sort(), [app.records]);
  const openIndex = openId ? index.get(openId) ?? -1 : -1;
  const close = useCallback(() => setOpenId(null), []);

  const switchTo = (r: RoleId) => { setRole(r); go(NAV[r].main[0]); };
  const onSearch = (h: SearchHit) => {
    if (h.kind === 'store') { setStore(h.id); go('store'); }
    else if (h.kind === 'dc') { setDc(h.id); go('receiving'); }
    else if (h.kind === 'lot') setOpenId(h.id);
    else { setFilters({ ...EMPTY_FILTERS, search: h.id }); go('inventory'); }
  };

  return (
    <WorkspaceContext.Provider value={ws}>
      <div className="shell">
        <aside className="sidebar" aria-label="Navigation">
          <div className="brand">
            <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width={28} height={28} />
            <div><div className="brand-name">RecoveryIQ</div><div className="brand-sub">{RETAILER_NAME} · demo</div></div>
          </div>

          <div className="role-block">
            <div className="side-label" id="role-label">Signed in as</div>
            <div className="roles" role="radiogroup" aria-labelledby="role-label">
              {ROLE_ORDER.map((r) => (
                <button key={r} role="radio" aria-checked={role === r} className={`role${role === r ? ' on' : ''}`} onClick={() => switchTo(r)}>
                  <span className="avatar" aria-hidden="true">{USERS[r].initials}</span>
                  <span><span className="role-title">{USERS[r].name}</span><span className="role-sub">{USERS[r].title} · {USERS[r].cadence}</span></span>
                </button>
              ))}
            </div>
          </div>

          <nav aria-label={`${user.title} pages`}>
            <div className="side-label">{user.title}</div>
            {NAV[role].main.map((p) => (
              <NavItem key={p} label={PAGES[p].label} icon={PAGES[p].icon} active={page === p} onClick={() => go(p)} badge={p === 'approvals' && pending > 0 ? pending : undefined} />
            ))}
            {NAV[role].oversight && (
              <>
                <div className="side-label">Operations · view only</div>
                {OPERATIONS.map((p) => <NavItem key={p} label={PAGES[p].label} icon={PAGES[p].icon} active={page === p} onClick={() => go(p)} />)}
              </>
            )}
            <div className="side-label">Everyone</div>
            <NavItem label="Inventory" icon={ICON.inventory} active={page === 'inventory'} onClick={() => go('inventory')} />
          </nav>

          <div className="side-foot">
            {RETAILER_NAME}, its people and its buyers are fictional. All data is synthetic. Recommendations are modeled from editable assumptions, not realized savings.
          </div>
        </aside>

        <div className="main">
          <header className="topbar">
            <div className="crumb"><span className="muted">{user.title}</span><span className="muted" aria-hidden="true"> / </span><strong>{PAGES[page].label}</strong></div>
            <GlobalSearch records={app.records} onPick={onSearch} />
            <span className="pill">{app.dataSource === 'demo' ? `Demo day: ${new Date(Date.parse(today)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}` : `Uploaded: ${app.uploadName}`}</span>
          </header>

          <main className="content">
            {app.storageWarning && <p className="alert warn">{app.storageWarning}</p>}
            {page === 'store' && <StorePennyOut />}
            {page === 'receiving' && <Receiving />}
            {page === 'sendback' && <SendBack />}
            {page === 'lots' && <LotBuilder />}
            {page === 'incoming' && <IncomingLots />}
            {page === 'sales' && <LotSales />}
            {page === 'weekly' && <DirectorWeekly />}
            {page === 'monthly' && <VpMonthly />}
            {page === 'approvals' && <Approvals />}
            {page === 'partners' && <Partners />}
            {page === 'controls' && <Controls />}
            {page === 'audit' && <AuditTrail />}
            {page === 'inventory' && (
              <>
                <FilterBar filters={filters} onChange={setFilters} categories={categories} regions={regions} showSite showSearch />
                <InventoryExplorer records={filtered.records} results={filtered.results} onOpen={setOpenId} />
              </>
            )}
          </main>
        </div>

        {openIndex >= 0 && <DispositionDetail record={app.records[openIndex]} result={app.results[openIndex]} onClose={close} />}
      </div>
    </WorkspaceContext.Provider>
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
