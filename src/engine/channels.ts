import type { ChannelId, Condition } from './types';
import { CHANNEL_IDS } from './types';

export const CHANNEL_LABELS: Record<ChannelId, string> = {
  store_clearance: 'Resell in this store (clearance)',
  transfer: 'Store-to-store transfer',
  off_price: 'Liquidation: sorted lot (itemized, by department)',
  liquidation: 'Liquidation: mixed bulk lot',
  vendor_return: 'Return to vendor',
  donation: 'Donate',
  recycle: 'Recycle (textile or material)',
  disposal: 'Dispose',
};

/** Short labels for tight spaces (charts, tables). */
export const CHANNEL_SHORT: Record<ChannelId, string> = {
  store_clearance: 'Resell in store',
  transfer: 'Transfer',
  off_price: 'Sorted lot',
  liquidation: 'Mixed lot',
  vendor_return: 'Return to vendor',
  donation: 'Donate',
  recycle: 'Recycle',
  disposal: 'Dispose',
};

/**
 * Where each channel is executed. Store channels sell through stores; warehouse
 * channels are consolidated and shipped from a warehouse; local channels can be
 * done wherever the goods are.
 */
export type ChannelNode = 'store' | 'warehouse' | 'local';
export const CHANNEL_NODE: Record<ChannelId, ChannelNode> = {
  store_clearance: 'store',
  transfer: 'store',
  off_price: 'warehouse',
  liquidation: 'warehouse',
  vendor_return: 'warehouse',
  recycle: 'warehouse',
  donation: 'local',
  disposal: 'local',
};

/** Stable tie-break order: the order channels are listed in the brief. */
export const CHANNEL_ORDER: readonly ChannelId[] = CHANNEL_IDS;

export function isChannelId(value: string): value is ChannelId {
  return (CHANNEL_IDS as readonly string[]).includes(value);
}

/**
 * Hard condition rules that apply regardless of the assumption table.
 * Kept deliberately small: everything else is configured via assumptions.
 * Unsellable goods may not be resold or donated.
 */
const CONDITION_BLOCKED: Record<Condition, readonly ChannelId[]> = {
  new: [],
  open_box: [],
  damaged: [],
  unsellable: ['store_clearance', 'transfer', 'off_price', 'liquidation', 'donation'],
};

export function isBlockedByCondition(condition: Condition, channel: ChannelId): boolean {
  return CONDITION_BLOCKED[condition].includes(channel);
}
