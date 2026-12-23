import { useEffect, useRef, type ReactNode } from 'react';
import { fmtMoney } from '../ui/format';
import type { Estimate } from './model';

const PATHS = {
  scorecard: 'M4 20V11M10 20V4M16 20v-7M21 20H3', goods: 'M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8', lots: 'M4 5h16M4 12h16M4 19h10',
  results: 'M4 12l5 5L20 6', week: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', rescue: 'M9 14l-5-5 5-5M4 9h10a6 6 0 010 12h-3', approvals: 'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6zM9 12l2 2 4-4', assumptions: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4', search: 'M10.5 17a6.5 6.5 0 100-13 6.5 6.5 0 000 13zM20 20l-4.8-4.8',
  close: 'M6 6l12 12M18 6L6 18', back: 'M14 6l-6 6 6 6',
} as const;
export type IconName = keyof typeof PATHS;
export const Icon = ({ name }: { name: IconName }) => (
  <svg className="icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>
);

export function Head({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  return <header className="head"><div><h1>{title}</h1>{children && <p>{children}</p>}</div>{actions && <div className="actions">{actions}</div>}</header>;
}

const COST_PARTS = [['keep', 'You keep'], ['fee', 'Fees'], ['freight', 'Freight'], ['handling', 'Handling']] as const;
export const Legend = () => <div className="legend">{COST_PARTS.map(([k, l]) => <span key={k}><i className={`sw ${k}`} />{l}</span>)}</div>;

type Money = Pick<Estimate, 'grossCents' | 'feeCents' | 'freightCents' | 'handlingCents'>;
/** Sale price split into what is kept and what is lost on the way. `max` sets a shared scale. */
export function SplitBar({ m, max }: { m: Money; max: number }) {
  const keep = m.grossCents - m.feeCents - m.freightCents - m.handlingCents;
  const parts = [['keep', 'You keep', Math.max(0, keep)], ['fee', 'Fees', m.feeCents], ['freight', 'Freight', m.freightCents], ['handling', 'Handling', m.handlingCents]] as const;
  // When costs exceed the sale price, the cost segments alone set the length.
  const text = `Sale ${fmtMoney(m.grossCents)}. Kept ${fmtMoney(keep)}, fees ${fmtMoney(m.feeCents)}, freight ${fmtMoney(m.freightCents)}, handling ${fmtMoney(m.handlingCents)}`;
  return (
    <span className="split" role="img" aria-label={text}>
      {parts.map(([k, l, v]) => v > 0 && <i key={k} className={k} style={{ width: `${(v / (max || 1)) * 100}%` }}><span className="tip">{l}: {fmtMoney(v)}</span></i>)}
    </span>
  );
}


export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; label: string }) {
  return <div className="seg" role="group" aria-label={label}>{options.map(([v, l]) => <button key={v} aria-pressed={v === value} onClick={() => onChange(v)}>{l}</button>)}</div>;
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <header><h2>{title}</h2><button className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="close" /></button></header>
      {children}
    </dialog>
  );
}
