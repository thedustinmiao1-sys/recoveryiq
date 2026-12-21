import type { FlagCode } from '../engine/types';
import { FLAG_LABELS, FLAG_TONE } from './labels';

const ICON = { info: '▲', warn: '!', critical: '✕' } as const;

export function Flags({ flags }: { flags: FlagCode[] }) {
  if (flags.length === 0) return <span className="muted">—</span>;
  return (
    <span className="flags">
      {flags.map((f) => (
        <span key={f} className={`badge ${FLAG_TONE[f]}`}>
          <span aria-hidden="true">{ICON[FLAG_TONE[f]]}</span> {FLAG_LABELS[f]}
        </span>
      ))}
    </span>
  );
}
