import { useMemo, useRef, useState } from 'react';
import { STORE_BY_ID, categoryLabel } from '../data/synthetic';
import type { InventoryRecord } from '../engine/types';
import { isWarehouseLocation } from '../engine/types';
import { fmtInt, fmtMoney } from './format';

export type SearchHit =
  | { kind: 'store'; id: string; label: string; sub: string }
  | { kind: 'dc'; id: string; label: string; sub: string }
  | { kind: 'lot'; id: string; label: string; sub: string }
  | { kind: 'vendor'; id: string; label: string; sub: string }
  | { kind: 'all'; id: string; label: string; sub: string };

const GROUP_LABEL: Record<SearchHit['kind'], string> = { store: 'Stores', dc: 'Warehouses', lot: 'Lots and SKUs', vendor: 'Vendors', all: '' };

interface Props {
  records: InventoryRecord[];
  onPick: (hit: SearchHit) => void;
}

/** Search-first entry point: one box for a store, warehouse, SKU, lot or vendor. */
export function GlobalSearch({ records, onPick }: Props) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const index = useMemo(() => {
    const sites = new Map<string, number>();
    const vendors = new Map<string, number>();
    for (const r of records) {
      sites.set(r.locationId, (sites.get(r.locationId) ?? 0) + 1);
      if (r.vendor) vendors.set(r.vendor, (vendors.get(r.vendor) ?? 0) + 1);
    }
    return { sites: [...sites.entries()].sort((a, b) => a[0].localeCompare(b[0])), vendors: [...vendors.entries()].sort((a, b) => b[1] - a[1]) };
  }, [records]);

  const hits = useMemo((): SearchHit[] => {
    const t = q.trim().toLowerCase();
    if (t.length < 2) return [];
    const out: SearchHit[] = [];
    let stores = 0;
    let dcs = 0;
    for (const [id, lots] of index.sites) {
      const store = STORE_BY_ID.get(id);
      const hay = `${id} ${store?.name ?? ''} ${store?.region ?? ''}`.toLowerCase();
      if (!hay.includes(t)) continue;
      if (isWarehouseLocation(id)) {
        if (dcs++ < 3) out.push({ kind: 'dc', id, label: id, sub: `${fmtInt(lots)} lots on hand` });
      } else if (stores++ < 5) {
        out.push({ kind: 'store', id, label: store ? `${store.name}` : id, sub: `${id}${store ? ` · ${store.region}` : ''} · ${fmtInt(lots)} lots` });
      }
    }
    let lots = 0;
    for (const r of records) {
      if (lots >= 6) break;
      if (`${r.recordId} ${r.sku} ${r.productName}`.toLowerCase().includes(t)) {
        lots++;
        out.push({ kind: 'lot', id: r.recordId, label: r.productName, sub: `${r.sku} · ${r.locationId} · ${fmtInt(r.quantity)} units · ${fmtMoney(r.originalRetailCents)} retail · ${categoryLabel(r.category)}` });
      }
    }
    let v = 0;
    for (const [name, n] of index.vendors) {
      if (v >= 4) break;
      if (name.toLowerCase().includes(t)) {
        v++;
        out.push({ kind: 'vendor', id: name, label: name, sub: `${fmtInt(n)} lots` });
      }
    }
    out.push({ kind: 'all', id: q.trim(), label: `Search all inventory for “${q.trim()}”`, sub: '' });
    return out;
  }, [q, index, records]);

  const pick = (h: SearchHit) => {
    onPick(h);
    setOpen(false);
    setQ('');
    input.current?.blur();
  };

  const show = open && hits.length > 0;
  return (
    <div className="gsearch" role="combobox" aria-expanded={show} aria-haspopup="listbox" aria-owns="gsearch-list">
      <svg className="gsearch-icon" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M8.5 3a5.5 5.5 0 0 1 4.38 8.83l3.65 3.64-1.06 1.06-3.64-3.65A5.5 5.5 0 1 1 8.5 3Zm0 1.5a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z" fill="currentColor" /></svg>
      <input
        ref={input}
        type="search"
        aria-label="Search stores, warehouses, SKUs, lots or vendors"
        aria-autocomplete="list"
        aria-controls="gsearch-list"
        aria-activedescendant={show ? `gs-${active}` : undefined}
        placeholder="Search a store, warehouse, SKU, lot or vendor"
        value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true); setActive(0); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(hits.length - 1, a + 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
          else if (e.key === 'Enter' && hits[active]) { e.preventDefault(); pick(hits[active]); }
          else if (e.key === 'Escape') { setOpen(false); }
        }}
      />
      {show && (
        <ul className="gsearch-list" id="gsearch-list" role="listbox">
          {hits.map((h, i) => (
            <li key={`${h.kind}:${h.id}`} id={`gs-${i}`} role="option" aria-selected={i === active}
              className={`${i === active ? 'active' : ''}${h.kind === 'all' ? ' all' : ''}`}
              onMouseDown={(e) => { e.preventDefault(); pick(h); }} onMouseEnter={() => setActive(i)}>
              {(i === 0 || hits[i - 1].kind !== h.kind) && h.kind !== 'all' && <span className="gsearch-group">{GROUP_LABEL[h.kind]}</span>}
              <span className="gsearch-main">{h.label}</span>
              {h.sub && <span className="gsearch-sub">{h.sub}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
