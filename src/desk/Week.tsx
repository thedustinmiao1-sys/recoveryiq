import { useMemo, useState } from 'react';
import { fmtMoney, fmtSignedMoney } from '../ui/format';
import { plural, useDesk } from './ctx';
import { ImportDialog } from './ImportDialog';
import { bestOf, compare, itemCost, lotStatus, outcomes, suggestLots, sum, totals } from './model';
import { Head } from './parts';
import { rescueOutcomes, rescueStatus } from './rescue';
import { freeItems } from './state';

/** The weekly round, in order. Each step says what is waiting and opens the screen that clears it. */
export function Week() {
  const { state, items, desk, todo, calls, go } = useDesk();
  const [importing, setImporting] = useState(false);
  const free = useMemo(() => freeItems(state), [state]);
  const parts = useMemo(() => suggestLots(free, desk), [free, desk]);
  const lots = (s: ReturnType<typeof lotStatus>) => state.lots.filter((l) => lotStatus(l) === s);
  const draft = lots('draft'), pending = lots('pending'), sent = lots('sent');
  const askedRescue = state.rescues.filter((r) => rescueStatus(r) === 'pending'), moving = state.rescues.filter((r) => rescueStatus(r) === 'moving');
  const unchecked = calls.filter((c) => !c.checked).length;
  const draftKeep = useMemo(() => sum(draft, (l) => bestOf(compare(l.itemIds.map((i) => items.get(i)!), desk, l.offers))?.keepCents ?? 0), [draft, items, desk]);
  const waiting = pending.length + askedRescue.length, open = sent.length + moving.length;
  const lotLift = totals(outcomes(state.lots, items)), done = outcomes(state.lots, items).length;
  const rescued = rescueOutcomes(state.rescues), rescueLift = sum(rescued, (r) => r.liftCents);

  const steps: { name: string; now: string; sub: string; todo: boolean; label: string; run: () => void }[] = [
    { name: 'Bring in', now: free.length ? `${fmtMoney(sum(free, itemCost))} of goods are waiting for a plan` : 'No goods are waiting for a plan', sub: free.length ? `${plural(free.length, 'item')} at cost. Add this week’s spreadsheet when it arrives.` : 'Upload the goods headed for liquidation. Messy spreadsheets are fine.', todo: !free.length && !draft.length && !waiting, label: 'Upload goods', run: () => setImporting(true) },
    { name: 'Rescue', now: todo.length ? `${plural(todo.length, 'item is', 'items are')} worth ${fmtMoney(sum(todo, (c) => c.gainCents))} more in stores` : 'Nothing left to rescue', sub: unchecked ? `${plural(unchecked, 'item')} could not be checked, because store price or sales are missing.` : 'Every loose item has been checked against store sales.', todo: todo.length > 0, label: todo.length ? 'Check them' : 'See rescues', run: () => go('rescue') },
    { name: 'Choose exits', now: draft.length || parts.length ? [draft.length && plural(draft.length, 'open lot'), parts.length && `${parts.length} more suggested`].filter(Boolean).join(', ') : 'Every lot has an exit', sub: draft.length || parts.length ? `Best exits would keep about ${fmtMoney(draftKeep + sum(parts, (p) => p.best.keepCents))} before any rescue.` : 'New lots appear here once goods are in.', todo: draft.length + parts.length > 0, label: draft.length ? 'Compare exits' : parts.length ? 'Build lots' : 'See lots', run: () => go(draft.length || !parts.length ? 'lots' : 'goods') },
    { name: 'Approve', now: waiting ? `${plural(waiting, 'decision needs', 'decisions need')} a second person` : 'Nothing is waiting for approval', sub: `Needed at ${fmtMoney(state.approvalCents)} of cost, or when someone passes over the best exit.`, todo: waiting > 0, label: waiting ? 'Review' : 'See the record', run: () => go('approvals') },
    { name: 'Record results', now: open ? `${plural(open, 'result')} still to come in` : 'Every result is in', sub: 'Real sale prices replace the starting guesses, so later estimates improve.', todo: open > 0, label: 'Record results', run: () => go(sent.length || !moving.length ? 'results' : 'rescue') },
  ];
  const next = [steps[1], steps[2], steps[3], steps[0], steps[4]].find((s) => s.todo);

  return <>
    <Head title="Before it’s gone, check it’s the best way out">A second look at goods your current system has already marked for liquidation. Work down the list. {next ? `Next: ${next.name.toLowerCase()}.` : 'You are up to date.'}</Head>
    <ol className="steps">{steps.map((s, k) => <li key={s.name} className={`card${s === next ? ' next' : ''}`}>
      <span className="n">{k + 1}</span><span className="step">{s.name}</span><span><b>{s.now}</b><small>{s.sub}</small></span>
      <button className={`btn${s === next ? ' primary' : ''}`} onClick={s.run}>{s.label}</button></li>)}</ol>
    <section className="card"><header><h2>What it has added so far</h2><button className="btn" onClick={() => go('results')}>See results</button></header>
      <dl className="hero-facts added">
        <div><dt>Lots, against your starting rate</dt><dd>{done ? fmtSignedMoney(lotLift.liftCents) : 'No results yet'}</dd><small>{plural(done, 'finished lot')}</small></div>
        <div><dt>Rescues, against estimated liquidation</dt><dd>{rescued.length ? fmtSignedMoney(rescueLift) : 'No results yet'}</dd><small>{plural(rescued.length, 'finished rescue')}</small></div>
      </dl><p className="fine">These are comparisons, not proof that the app caused the change. The two are kept apart because they are measured against different things.</p></section>
    {importing && <ImportDialog kind="goods" onClose={() => setImporting(false)} />}
  </>;
}
