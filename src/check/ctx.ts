import { createContext, useContext } from 'react';
import type { Carton, LotSeed, Outcome } from './data';
import type { CartonCall, CheckItem, DemandBook } from './engine';
import type { Verdicts } from './metrics';
import type { CheckState } from './state';

export interface Check {
  state: CheckState;
  update: (f: (s: CheckState) => CheckState) => void;
  cartons: Carton[];
  items: Map<string, CheckItem>;
  /** Demand after stock already promised this shift. */
  book: DemandBook;
  startBook: DemandBook;
  verdicts: Verdicts;
  calls: Map<string, CartonCall>;
  lots: Record<string, LotSeed>;
  history: Outcome[];
}
export const CheckContext = createContext<Check | null>(null);
export function useCheck(): Check {
  const c = useContext(CheckContext);
  if (!c) throw new Error('CheckContext missing');
  return c;
}
