import { useState } from 'react';

export interface BarRow {
  key: string;
  label: string;
  value: number; // cents
  detail: string; // tooltip / table detail
}

interface Props {
  title: string;
  rows: BarRow[];
  format: (v: number) => string;
  empty?: string;
}

/**
 * Single-series horizontal bar chart in plain HTML/CSS. Handles negative values
 * with a zero line. Each bar has a hover tooltip and the chart has a table view.
 */
export function BarChart({ title, rows, format, empty = 'No comparable lots in this selection.' }: Props) {
  const [asTable, setAsTable] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const max = Math.max(0, ...rows.map((r) => r.value));
  const min = Math.min(0, ...rows.map((r) => r.value));
  const span = max - min || 1;
  const zero = (-min / span) * 100;

  return (
    <section className="card">
      <header className="card-head">
        <h3>{title}</h3>
        <button className="btn link" onClick={() => setAsTable((t) => !t)} aria-pressed={asTable}>
          {asTable ? 'Show chart' : 'Show table'}
        </button>
      </header>
      {rows.length === 0 ? (
        <p className="empty">{empty}</p>
      ) : asTable ? (
        <table className="table compact">
          <thead><tr><th>Item</th><th className="num">Value</th><th>Detail</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}><td>{r.label}</td><td className="num">{format(r.value)}</td><td className="muted">{r.detail}</td></tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="bars" role="list">
          {rows.map((r) => {
            const width = (Math.abs(r.value) / span) * 100;
            const left = r.value >= 0 ? zero : zero - width;
            return (
              <div
                key={r.key}
                className={`bar-row${hover === r.key ? ' hover' : ''}`}
                role="listitem"
                tabIndex={0}
                onMouseEnter={() => setHover(r.key)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(r.key)}
                onBlur={() => setHover(null)}
                aria-label={`${r.label}: ${format(r.value)}. ${r.detail}`}
              >
                <span className="bar-label">{r.label}</span>
                <span className="bar-track">
                  {min < 0 && <span className="bar-zero" style={{ left: `${zero}%` }} />}
                  <span className={`bar-fill${r.value < 0 ? ' neg' : ''}`} style={{ left: `${left}%`, width: `${Math.max(width, 0.5)}%` }} />
                  {hover === r.key && <span className="tooltip" role="tooltip">{r.detail}</span>}
                </span>
                <span className="bar-value">{format(r.value)}</span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
