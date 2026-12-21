/** Validation and helpers for editing channel assumptions. */
import type { ChannelAssumption } from '../engine/types';

export type NumericField =
  | 'probabilityOfSale' | 'salePrice' | 'fallbackNetValue'
  | 'transportCents' | 'handlingCents' | 'sellingCents' | 'otherCents';

/** Returns an error message, or null when the value is acceptable for the field. */
export function checkAssumptionValue(a: ChannelAssumption, field: NumericField, value: number): string | null {
  if (!Number.isFinite(value)) return 'Enter a number.';
  switch (field) {
    case 'probabilityOfSale':
      return value < 0 || value > 1 ? 'Probability must be between 0% and 100%.' : null;
    case 'salePrice':
      return value < 0 ? 'Sale price cannot be negative.' : a.salePriceBasis !== 'fixed' && value > 5 ? 'Percentage looks too high (over 500%).' : null;
    case 'fallbackNetValue':
      return null; // may be negative by design
    default:
      return value < 0 ? 'Costs cannot be negative.' : null;
  }
}

export const assumptionId = (a: Pick<ChannelAssumption, 'category' | 'condition' | 'ageBand' | 'channelId'>) =>
  `${a.category.toLowerCase()}|${a.condition}|${a.ageBand}|${a.channelId}`;

/** Insert or replace by identity (category, condition, age band, channel). */
export function upsertAssumption(list: ChannelAssumption[], next: ChannelAssumption): ChannelAssumption[] {
  const id = assumptionId(next);
  const i = list.findIndex((a) => assumptionId(a) === id);
  if (i === -1) return [...list, next];
  const copy = list.slice();
  copy[i] = next;
  return copy;
}

export const removeAssumption = (list: ChannelAssumption[], target: ChannelAssumption) =>
  list.filter((a) => assumptionId(a) !== assumptionId(target));
