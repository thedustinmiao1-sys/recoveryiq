import type { ChannelId, Condition } from './types';
import { CHANNEL_IDS } from './types';

export const CHANNEL_LABELS: Record<ChannelId, string> = {
  store_clearance: 'Store clearance',
  transfer: 'Store transfer',
  off_price: 'Off-price',
  liquidation: 'Liquidation',
  vendor_return: 'Return to vendor',
  donation: 'Donation',
  recycle: 'Recycle',
  disposal: 'Disposal',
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
