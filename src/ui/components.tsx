/** Small shared presentation components. */
import { useState, type ReactNode } from 'react';

export function Kpi({ label, value, sub, delta, tone, hero }: {
  label: string;
  value: string;
  sub?: ReactNode;
  /** Short change label, e.g. "+10.3 pts". */
  delta?: string;
  tone?: 'good' | 'bad' | 'neutral';
  hero?: boolean;
}) {
  return (
    <div className={`kpi${hero ? ' hero' : ''}`}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      {delta && <div className={`delta ${tone ?? 'neutral'}`}>{delta}</div>}
      {sub && <div className="kpi-sub">{sub}</div>}
    </div>
  );
}

/** "16.0% → 26.2%" style comparison used in hero KPIs. */
export function FromTo({ from, to }: { from: string; to: string }) {
  return (
    <span className="from-to">
      <span className="from">{from}</span>
      <span aria-hidden="true"> → </span>
      <span className="visually-hidden"> today, modeled </span>
      <span className="to">{to}</span>
    </span>
  );
}

export interface PairRow {
  key: string;
  label: string;
  a: number;
  b: number;
}

/**
 * Two-series horizontal bars (today vs recommended). Colors are a validated
 * pair; values are always printed beside the bars and a table view exists,
 * so color is never the only cue.
 */
export function PairedBars({ title, subtitle, rows, labelA, labelB, format }: {
  title: string;
  subtitle?: string;
  rows: PairRow[];
  labelA: string;
  labelB: string;
  format: (v: number) => string;
}) {
  const [asTable, setAsTable] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const max = Math.max(1, ...rows.flatMap((r) => [r.a, r.b]));
  return (
    <section className="card">
      <header className="card-head">
        <div>
          <h3>{title}</h3>
          {subtitle && <p className="muted small">{subtitle}</p>}
        </div>
        <div className="legend" aria-hidden={asTable}>
          <span><i className="sw a" /> {labelA}</span>
          <span><i className="sw b" /> {labelB}</span>
          <button className="btn link" onClick={() => setAsTable((t) => !t)} aria-pressed={asTable}>{asTable ? 'Show chart' : 'Show table'}</button>
        </div>
      </header>
      {asTable ? (
        <table className="table compact">
          <thead><tr><th>Item</th><th className="num">{labelA}</th><th className="num">{labelB}</th><th className="num">Change</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.key}><td>{r.label}</td><td className="num">{format(r.a)}</td><td className="num">{format(r.b)}</td><td className="num">{format(r.b - r.a)}</td></tr>
          ))}</tbody>
        </table>
      ) : (
        <div className="pairs" role="list">
          {rows.map((r) => (
            <div key={r.key} className={`pair${hover === r.key ? ' hover' : ''}`} role="listitem" tabIndex={0}
              aria-label={`${r.label}: ${labelA} ${format(r.a)}, ${labelB} ${format(r.b)}`}
              onMouseEnter={() => setHover(r.key)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(r.key)} onBlur={() => setHover(null)}>
              <span className="pair-label">{r.label}</span>
              <span className="pair-bars">
                <span className="pb"><i className="a" style={{ width: `${(r.a / max) * 100}%` }} /><em>{format(r.a)}</em></span>
                <span className="pb"><i className="b" style={{ width: `${(r.b / max) * 100}%` }} /><em>{format(r.b)}</em></span>
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** Simulated-data banner, used wherever numbers are invented for the demo. */
export function SimulatedNote({ children }: { children: ReactNode }) {
  return (
    <p className="sim-note" role="note">
      <strong>Simulated.</strong> {children}
    </p>
  );
}
