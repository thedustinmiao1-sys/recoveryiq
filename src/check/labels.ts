import { DESTINATIONS } from './data';
import { DEST_LABEL } from './engine';
import type { Decision } from './state';

/** The place a person would name: a store if there is one, otherwise the lot type. */
export const destName = (o: { dest: Decision['dest']; store?: { name: string }; storeId?: string }) =>
  o.dest === 'hold' ? 'Supervisor shelf' : o.store?.name ?? DESTINATIONS.find((d) => d.id === o.storeId)?.name ?? DEST_LABEL[o.dest];
