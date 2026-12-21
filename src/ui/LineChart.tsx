import { useState } from 'react';

export interface LineSeries {
  key: string;
  label: string;
  /** CSS class that sets the stroke color (series-a / series-b). */
  tone: 'a' | 'b';
  values: (number | null)[];
}

interface Props {
  title: string;
  subtitle?: string;
  xLabels: string[];
  series: LineSeries[];
  format: (v: number) => string;
  /** Optional fixed y-range; otherwise padded around the data. */
  yMin?: number;
}

const W = 640;
const H = 220;
const PAD = { l: 44, r: 132, t: 12, b: 26 };

/**
 * Two-series line chart in plain SVG: 2px lines, markers, crosshair tooltip,
 * direct labels at the line ends, a legend and a table view.
 */
export function LineChart({ title, subtitle, xLabels, series, format, yMin }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);
  const all = series.flatMap((s) => s.values).filter((v): v is number => v !== null);
  const n = xLabels.length;
  if (all.length === 0) {
    return <section className="card"><header className="card-head"><h3>{title}</h3></header><p className="empty">No dated lots in this selection.</p></section>;
  }
  const lo0 = yMin ?? Math.min(...all);
  const hi0 = Math.max(...all);
  const padY = (hi0 - lo0) * 0.15 || Math.abs(hi0) * 0.1 || 1;
  const lo = yMin ?? lo0 - padY;
  const hi = hi0 + padY;
  const x = (i: number) => PAD.l + (n === 1 ? 0 : (i / (n - 1)) * (W - PAD.l - PAD.r));
  const y = (v: number) => PAD.t + (1 - (v - lo) / (hi - lo)) * (H - PAD.t - PAD.b);
  const ticks = [lo, (lo + hi) / 2, hi];
  const path = (vals: (number | null)[]) =>
    vals.map((v, i) => (v === null ? '' : `${i === 0 || vals[i - 1] === null ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`)).join('');

  // End labels: nudge apart when the two lines finish close together.
  const ends = series.map((s) => ({ s, v: s.values[n - 1] })).filter((e): e is { s: LineSeries; v: number } => e.v !== null)
    .map((e) => ({ ...e, yy: y(e.v) })).sort((a, b) => a.yy - b.yy);
  for (let i = 1; i < ends.length; i++) if (ends[i].yy - ends[i - 1].yy < 26) ends[i].yy = ends[i - 1].yy + 26;

  return (
    <section className="card">
      <header className="card-head">
        <div><h3>{title}</h3>{subtitle && <p className="muted small">{subtitle}</p>}</div>
        <div className="legend">
          {series.map((s) => <span key={s.key}><i className={`sw ${s.tone}`} /> {s.label}</span>)}
          <button className="btn link" onClick={() => setAsTable((t) => !t)} aria-pressed={asTable}>{asTable ? 'Show chart' : 'Show table'}</button>
        </div>
      </header>
      {asTable ? (
        <table className="table compact">
          <thead><tr><th>Week ending</th>{series.map((s) => <th key={s.key} className="num">{s.label}</th>)}</tr></thead>
          <tbody>{xLabels.map((l, i) => (
            <tr key={l}><td>{l}</td>{series.map((s) => <td key={s.key} className="num">{s.values[i] === null ? '—' : format(s.values[i]!)}</td>)}</tr>
          ))}</tbody>
        </table>
      ) : (
        <div className="linechart">
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}. ${series.map((s) => `${s.label} from ${format(s.values.find((v) => v !== null) ?? 0)} to ${format(s.values[n - 1] ?? 0)}`).join('; ')}.`}
            onMouseLeave={() => setHover(null)}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} className="grid" />
                <text x={PAD.l - 6} y={y(t) + 4} className="axis" textAnchor="end">{format(t)}</text>
              </g>
            ))}
            {xLabels.map((l, i) => (
              <text key={l} x={x(i)} y={H - 6} className="axis" textAnchor="middle">{l}</text>
            ))}
            {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={H - PAD.b} className="crosshair" />}
            {series.map((s) => (
              <g key={s.key} className={`series ${s.tone}`}>
                <path d={path(s.values)} />
                {s.values.map((v, i) => v === null ? null : <circle key={i} cx={x(i)} cy={y(v)} r={hover === i ? 5 : 3.5} />)}
              </g>
            ))}
            {ends.map((e) => (
              <text key={e.s.key} x={W - PAD.r + 8} y={e.yy + 4} className="end-label">{format(e.v)} <tspan className="axis">{e.s.label}</tspan></text>
            ))}
            {xLabels.map((_, i) => (
              <rect key={i} x={x(i) - (W - PAD.l - PAD.r) / (2 * Math.max(1, n - 1))} y={0} width={(W - PAD.l - PAD.r) / Math.max(1, n - 1)} height={H}
                fill="transparent" onMouseEnter={() => setHover(i)} />
            ))}
          </svg>
          {hover !== null && (
            <div className="chart-tip" style={{ left: `${(x(hover) / W) * 100}%` }}>
              <strong>Week ending {xLabels[hover]}</strong>
              {series.map((s) => <div key={s.key}><i className={`sw ${s.tone}`} /> {s.label}: {s.values[hover] === null ? '—' : format(s.values[hover]!)}</div>)}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/** Tiny single-series trend for table rows. Neutral ink: shape only, the number beside it carries the value. */
export function Sparkline({ values, label }: { values: (number | null)[]; label: string }) {
  const vals = values.filter((v): v is number => v !== null);
  if (vals.length < 2) return <span className="muted small">—</span>;
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const w = 96;
  const h = 24;
  const pts = values.map((v, i) => (v === null ? null : [(i / (values.length - 1)) * (w - 4) + 2, h - 3 - ((v - lo) / (hi - lo || 1)) * (h - 6)]))
    .filter((p): p is number[] => p !== null);
  const last = pts[pts.length - 1];
  return (
    <svg className="spark" width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={label}>
      <polyline points={pts.map((p) => p.join(',')).join(' ')} />
      <circle cx={last[0]} cy={last[1]} r={2.5} />
    </svg>
  );
}
