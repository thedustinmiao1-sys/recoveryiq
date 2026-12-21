/** Classifies a store lot's recommendation into the action a store team takes. */
import { CHANNEL_NODE } from '../engine/channels';
import type { InventoryRecord, RecordResult } from '../engine/types';

export type Action = 'stop' | 'ship' | 'reroute' | 'keep_plan';

export function actionFor(rec: InventoryRecord, res: RecordResult): Action | null {
  if (!res.comparable) return null;
  const today = CHANNEL_NODE[rec.currentChannel!];
  const next = CHANNEL_NODE[res.recommendedChannel!];
  if (res.recommendedChannel === rec.currentChannel) return 'keep_plan';
  // Only warehouse-bound plans involve a shipment to stop or start.
  if (today === 'warehouse' && next === 'store') return 'stop';
  if (today === 'store' && next === 'warehouse') return 'ship';
  return 'reroute';
}

