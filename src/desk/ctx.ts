import { createContext, useContext } from 'react';
import type { Desk, Item, StartingRate } from './model';
import type { RescueCall } from './rescue';
import type { State } from './state';

export interface DeskCtx {
  state: State;
  items: Map<string, Item>;
  desk: Desk;
  start: StartingRate;
  /** The rescue check for every loose item, and the ones still waiting for a decision. */
  calls: RescueCall[];
  todo: RescueCall[];
  share: { share: number; learnedFrom: number };
  /** Apply a change and show what happened, with Undo. `log` is the wording kept in the decision record, if it should say more. */
  act: (f: (s: State) => State, message: string, log?: string) => void;
  say: (message: string) => void;
  go: (hash: string) => void;
}
export const DeskContext = createContext<DeskCtx | null>(null);
export function useDesk() { const c = useContext(DeskContext); if (!c) throw new Error('useDesk outside DeskApp'); return c; }

const pad = (n: number) => String(n).padStart(2, '0');
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const fmtDate = (iso: string | null) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'No date');
/** A recovery rate in plain words: cents kept per dollar the goods cost. */
export const cents = (rate: number | null) => (rate === null ? 'n/a' : `${(rate * 100).toFixed(1)}¢`);
export const signedCents = (r: number) => `${r >= 0 ? '+' : '−'}${Math.abs(r * 100).toFixed(1)}¢`;
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
export const lotHash = (id: string) => id.toLowerCase();
