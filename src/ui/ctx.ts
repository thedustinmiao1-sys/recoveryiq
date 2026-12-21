import { createContext, useContext } from 'react';
import type { AssumptionIndex } from '../engine/recovery';
import type { RoleId, Shipment, StoreTask, User } from '../ops/model';
import type { Permission } from '../ops/state';
import type { AppState } from '../state/useAppState';

export type Page =
  | 'store' | 'receiving' | 'sendback' | 'lots' | 'incoming' | 'sales'
  | 'weekly' | 'monthly' | 'approvals' | 'partners' | 'controls' | 'audit' | 'inventory';

export interface Workspace {
  app: AppState;
  user: User;
  role: RoleId;
  today: string;
  index: Map<string, number>;
  assumptionIndex: AssumptionIndex;
  tasks: StoreTask[];
  baseInbound: Shipment[];
  dcs: string[];
  stores: string[];
  store: string;
  setStore: (id: string) => void;
  dc: string;
  setDc: (id: string) => void;
  open: (recordId: string) => void;
  go: (page: Page) => void;
  /** True when the signed-in person may do this. */
  allowed: (p: Permission) => boolean;
}

export const WorkspaceContext = createContext<Workspace | null>(null);

export function useWs(): Workspace {
  const ws = useContext(WorkspaceContext);
  if (!ws) throw new Error('Workspace missing');
  return ws;
}
