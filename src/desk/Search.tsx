import { useMemo, useState } from 'react';
import { lotHash, useDesk } from './ctx';
import { lotStatus } from './model';
import { Icon } from './parts';

interface Hit { key: string; title: string; sub: string; hash: string }
const STATUS = { draft: 'Open', pending: 'Waiting for approval', sent: 'Waiting for result', done: 'Finished' };

export function Search() {
  const { state, go } = useDesk();
  const [q, setQ] = useState('');
  const [on, setOn] = useState(0);
  const hits = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const has = (s: string) => { const t = s.toLowerCase(); return words.every((w) => t.includes(w)); };
    const owner = new Map(state.lots.flatMap((l) => l.itemIds.map((i) => [i, l] as const)));
    const out: Hit[] = [];
    for (const l of state.lots) if (has(`${l.id} ${l.name} ${l.decision?.buyer ?? ''} ${l.actual?.buyer ?? ''}`)) out.push({ key: l.id, title: l.name, sub: `${l.id}, ${STATUS[lotStatus(l)].toLowerCase()}`, hash: lotHash(l.id) });
    for (const i of state.goods) if (has(`${i.sku} ${i.name} ${i.brand} ${i.category}`)) {
      const l = owner.get(i.id);
      out.push({ key: i.id, title: `${i.name}, ${i.brand}`, sub: `${i.sku}, ${l ? `in ${l.name}` : 'not in a lot yet'}`, hash: l ? lotHash(l.id) : 'goods' });
    }
    for (const r of state.rescues) if (has(`${r.id} ${r.item.sku} ${r.item.name} ${r.item.brand}`)) out.push({ key: r.id, title: `${r.item.name}, ${r.item.brand}`, sub: `${r.id}, going back to stores`, hash: 'rescue' });
    return out.slice(0, 8);
  }, [q, state.lots, state.goods, state.rescues]);
  const open = (h?: Hit) => { if (h) { go(h.hash); setQ(''); scrollTo(0, 0); } };
  return (
    <div className="search" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setQ(''); }}>
      <Icon name="search" />
      <input id="search" type="search" placeholder="Search lots, items and brands" aria-label="Search lots, items and brands" autoComplete="off" value={q}
        onChange={(e) => { setQ(e.target.value); setOn(0); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setOn((x) => Math.min(hits.length - 1, x + 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setOn((x) => Math.max(0, x - 1)); }
          if (e.key === 'Enter') open(hits[on]);
          if (e.key === 'Escape') setQ('');
        }} />
      {q.trim() && <div className="hits">
        {hits.map((h, i) => <button key={h.key} className={i === on ? 'on' : ''} onClick={() => open(h)}><b>{h.title}</b><span>{h.sub}</span></button>)}
        {!hits.length && <p>Nothing matches “{q.trim()}”.</p>}
      </div>}
    </div>
  );
}
