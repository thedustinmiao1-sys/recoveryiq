import { useMemo, useState } from 'react';
import { fmtMoney } from '../ui/format';
import { cents, lotHash, plural, useDesk } from './ctx';
import { bestOf, compare, EXIT_LABEL, kept, lotStatus, type Lot, type LotStatus } from './model';
import { Head, Seg } from './parts';
import { lotCost } from './state';

const TABS = [['draft', 'Choose an exit'], ['pending', 'Waiting for approval'], ['sent', 'Waiting for result'], ['done', 'Finished']] as const;

export function Lots() {
  const { state, items, desk, go } = useDesk();
  const by = useMemo(() => {
    const m: Record<LotStatus, Lot[]> = { draft: [], pending: [], sent: [], done: [] };
    for (const l of [...state.lots].reverse()) m[lotStatus(l)].push(l);
    return m;
  }, [state.lots]);
  const [tab, setTab] = useState<LotStatus>(by.draft.length ? 'draft' : by.pending.length ? 'pending' : by.sent.length ? 'sent' : 'done');
  const title = by.draft.length ? `${plural(by.draft.length, 'lot needs', 'lots need')} an exit` : by.pending.length ? `${plural(by.pending.length, 'lot is', 'lots are')} waiting for approval` : by.sent.length ? `${plural(by.sent.length, 'lot is', 'lots are')} waiting for a result` : 'No open lots';
  return <>
    <Head title={title} actions={<button className="btn primary" onClick={() => go('goods')}>Build a lot</button>}>Compare exits before the goods leave, then record what each lot really earned.</Head>
    <Seg label="Lot status" value={tab} options={TABS.map(([t, l]) => [t, `${l} (${by[t].length})`] as const)} onChange={setTab} />
    {by[tab].length === 0 ? <p className="card empty">No lots here.</p> : <section className="lots">
      {by[tab].map((l) => {
        const cost = lotCost(l, items);
        const best = tab === 'draft' ? bestOf(compare(l.itemIds.map((i) => items.get(i)!), desk, l.offers)) : null;
        const keep = l.actual ? kept(l.actual) : (l.decision ?? l.proposal)?.estKeepCents ?? best?.keepCents;
        const exit = (l.decision ?? l.proposal)?.exit ?? best?.exit;
        return <a key={l.id} href={`#${lotHash(l.id)}`} className="card">
          <span><b>{l.name}</b><small>{l.id}, {plural(l.itemIds.length, 'item')}, cost {fmtMoney(cost)}{l.offers.length > 0 && `, ${plural(l.offers.length, 'offer')}`}</small></span>
          <span>{exit ? EXIT_LABEL[exit] : 'No exit fits yet'}<small>{l.actual ? `Sold to ${l.actual.buyer}` : l.decision ? 'Approved' : l.proposal ? 'Requested' : l.sentBack ? 'Sent back by the approver' : 'Best exit so far'}</small></span>
          <span className="num"><b>{keep === undefined ? 'n/a' : fmtMoney(keep)}</b><small>{keep === undefined ? '' : `${cents(keep / cost)} per dollar${l.actual ? ', actual' : ', estimated'}`}</small></span>
        </a>;
      })}
    </section>}
  </>;
}
