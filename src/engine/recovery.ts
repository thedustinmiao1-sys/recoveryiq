/**
 * The recovery decision engine. Pure functions only: no UI, no I/O.
 *
 * Expected net recovery per unit for channel c:
 *   p(c) * salePrice(c) + (1 - p(c)) * fallbackNet(c)
 *     - transport - handling - selling - other
 *
 * Costs are fixed expected costs incurred whether or not the unit sells.
 * Fallback value is already net of its own downstream costs (no double count).
 */
import { CHANNEL_LABELS, CHANNEL_NODE, CHANNEL_ORDER, isBlockedByCondition } from './channels';
import type {
  BaselineStatus,
  ChannelAssumption,
  ChannelEvaluation,
  ChannelId,
  EngineSettings,
  FlagCode,
  InventoryRecord,
  RecordResult,
  ValueBasis,
} from './types';
import { AGE_BAND_LABELS, BRAND_TIER_LABELS, DEFAULT_SETTINGS, ageBandFor, isWarehouseLocation, toDcCostCents, toStoreCostCents } from './types';

export type AssumptionIndex = Map<string, ChannelAssumption>;

const key = (category: string, condition: string, band: string, channel: string) =>
  `${category.toLowerCase()}|${condition}|${band}|${channel}`;

export function indexAssumptions(assumptions: ChannelAssumption[]): AssumptionIndex {
  const index: AssumptionIndex = new Map();
  for (const a of assumptions) index.set(key(a.category, a.condition, a.ageBand, a.channelId), a);
  return index;
}

/**
 * Most specific row wins: (category, band) -> (category, *) -> (*, band) -> (*, *).
 * Returns undefined when nothing matches (a missing assumption, never a zero).
 */
export function findAssumption(
  index: AssumptionIndex,
  record: Pick<InventoryRecord, 'category' | 'condition' | 'ageDays'>,
  channel: ChannelId,
): ChannelAssumption | undefined {
  const band = ageBandFor(record.ageDays);
  const c = record.condition;
  return (
    index.get(key(record.category, c, band, channel)) ??
    index.get(key(record.category, c, '*', channel)) ??
    index.get(key('*', c, band, channel)) ??
    index.get(key('*', c, '*', channel))
  );
}

export const describeAssumption = (a: ChannelAssumption) =>
  `${a.category === '*' ? 'all categories' : a.category} / ${a.condition} / ${AGE_BAND_LABELS[a.ageBand]}`;

/** Resolves a price-like value to cents per unit. NaN when it needs a cost the lot lacks. */
export function resolveValue(
  value: number,
  basis: ValueBasis,
  record: Pick<InventoryRecord, 'originalRetailCents' | 'unitCostCents' | 'currentTicketCents'>,
): number {
  switch (basis) {
    case 'fixed':
      return value;
    case 'pct_retail':
      return value * record.originalRetailCents;
    case 'pct_ticket':
      return value * (record.currentTicketCents ?? record.originalRetailCents);
    case 'pct_cost':
      return record.unitCostCents === null ? NaN : value * record.unitCostCents;
  }
}

/**
 * Freight between store and warehouse implied by where the lot is now and where
 * the channel is executed. Store lots pay to reach a warehouse for warehouse
 * channels; warehouse lots pay to go back to a store for store channels.
 */
export function networkFreightCents(
  record: Pick<InventoryRecord, 'locationId' | 'freightToWarehouseCents' | 'freightToStoreCents'>,
  channel: ChannelId,
  settings: EngineSettings,
): number {
  const atWarehouse = isWarehouseLocation(record.locationId);
  const node = CHANNEL_NODE[channel];
  if (!atWarehouse && node === 'warehouse') return toDcCostCents(settings, record.freightToWarehouseCents);
  if (atWarehouse && node === 'store') return toStoreCostCents(settings, record.freightToStoreCents);
  return 0;
}

function computeEconomics(a: ChannelAssumption, record: InventoryRecord, settings: EngineSettings) {
  const p = a.probabilityOfSale;
  const salePriceCents = resolveValue(a.salePrice, a.salePriceBasis, record);
  const fallbackNetCents = resolveValue(a.fallbackNetValue, a.fallbackBasis, record);
  const expectedProceedsCents = p * salePriceCents + (1 - p) * fallbackNetCents;
  const freight = networkFreightCents(record, a.channelId, settings);
  const totalCostCents = a.transportCents + a.handlingCents + a.sellingCents + a.otherCents + freight;
  const netPerUnitCents = expectedProceedsCents - totalCostCents;
  return {
    components: {
      probabilityOfSale: p,
      salePriceCents,
      fallbackNetCents,
      expectedProceedsCents,
      networkFreightCents: freight,
      totalCostCents,
    },
    netPerUnitCents,
    // Round once, at the lot level, so per-unit fractions of a cent are not lost.
    // "|| 0" turns -0 into 0 so it never displays as "-$0".
    netTotalCents: Math.round(netPerUnitCents * record.quantity) || 0,
  };
}

export function evaluateChannel(
  record: InventoryRecord,
  channel: ChannelId,
  index: AssumptionIndex,
  settings: EngineSettings = DEFAULT_SETTINGS,
): ChannelEvaluation {
  const assumption = findAssumption(index, record, channel);
  const raw = assumption ? computeEconomics(assumption, record, settings) : undefined;
  // A value that needs a missing cost is unknown, never zero.
  const missingData = raw !== undefined && !Number.isFinite(raw.netPerUnitCents);
  const econ = missingData ? undefined : raw;
  const base = {
    channelId: channel,
    ...(assumption ? { assumptionSource: describeAssumption(assumption) } : {}),
    ...(econ ?? {}),
  };

  if (!record.allowedChannels.includes(channel)) {
    return { ...base, status: 'not_allowed', reason: 'Not in this lot\'s allowed channels (brand, vendor or policy restriction).' };
  }
  if (isBlockedByCondition(record.condition, channel)) {
    return { ...base, status: 'condition_rule', reason: `Goods in "${record.condition}" condition cannot go to ${CHANNEL_LABELS[channel]}.` };
  }
  if (record.brandTier && settings.tierPolicy[record.brandTier]?.includes(channel)) {
    return { ...base, status: 'policy', reason: `Channel rule: ${BRAND_TIER_LABELS[record.brandTier]} goods may not go to ${CHANNEL_LABELS[channel]}.` };
  }
  if (!assumption) {
    return { ...base, status: 'missing_assumption', reason: `No channel assumption for ${record.category} / ${record.condition} / ${AGE_BAND_LABELS[ageBandFor(record.ageDays)]}.` };
  }
  if (!assumption.eligible) {
    return { ...base, status: 'assumption_ineligible', reason: `Assumptions mark this channel ineligible (${describeAssumption(assumption)}).` };
  }
  if (missingData) {
    return { ...base, status: 'missing_data', reason: 'Valued as a share of unit cost, which is missing for this lot.' };
  }
  return { ...base, status: 'eligible', reason: 'Eligible.' };
}

function baselineStatusFor(record: InventoryRecord, evals: ChannelEvaluation[]): BaselineStatus {
  if (!record.currentChannel) return 'missing_current_channel';
  const current = evals.find((e) => e.channelId === record.currentChannel)!;
  switch (current.status) {
    case 'eligible':
      return 'valid';
    case 'not_allowed':
      return 'current_not_allowed';
    case 'condition_rule':
      return 'current_condition_rule';
    case 'assumption_ineligible':
      return 'current_ineligible';
    case 'missing_assumption':
      return 'current_missing_assumption';
    case 'policy':
      return 'current_policy';
    case 'missing_data':
      return 'current_missing_data';
  }
}

const BASELINE_TEXT: Record<Exclude<BaselineStatus, 'valid'>, string> = {
  missing_current_channel: 'No current channel recorded, so there is no baseline to compare against.',
  current_not_allowed: 'Current routing uses a channel this lot is not allowed to use.',
  current_condition_rule: 'Current routing breaks a condition rule.',
  current_ineligible: 'Current routing uses a channel the assumptions mark ineligible.',
  current_missing_assumption: 'No assumptions exist for the current channel, so the baseline cannot be valued.',
  current_policy: 'Current routing breaks a channel rule for this brand tier.',
  current_missing_data: 'The current channel cannot be valued without the missing unit cost.',
};

export function evaluateRecord(
  record: InventoryRecord,
  index: AssumptionIndex,
  settings: EngineSettings = DEFAULT_SETTINGS,
): RecordResult {
  const evaluations = CHANNEL_ORDER.map((c) => evaluateChannel(record, c, index, settings));
  const flags: FlagCode[] = [];

  // Pick the best eligible channel. Ranking uses rounded lot totals (integer cents)
  // so float noise cannot break ties. Ties: current channel first, then CHANNEL_ORDER.
  let best: ChannelEvaluation | null = null;
  for (const e of evaluations) {
    if (e.status !== 'eligible') continue;
    if (best === null || e.netTotalCents! > best.netTotalCents!) {
      best = e;
    } else if (e.netTotalCents === best.netTotalCents && e.channelId === record.currentChannel) {
      best = e;
    }
  }

  const baselineStatus = baselineStatusFor(record, evaluations);
  const baselineEval =
    baselineStatus === 'valid' ? evaluations.find((e) => e.channelId === record.currentChannel)! : null;
  const baselineTotalCents = baselineEval ? baselineEval.netTotalCents! : null;
  const optimizedTotalCents = best ? best.netTotalCents! : null;

  if (baselineStatus !== 'valid') flags.push('invalid_baseline');
  if (!best) flags.push('no_eligible_channel');
  if (evaluations.some((e) => e.status === 'missing_assumption')) flags.push('missing_assumptions');

  // Rates and uplift need a known cost, so a lot with a missing cost is never comparable.
  if (record.unitCostCents === null) flags.push('missing_cost');
  const comparable = baselineTotalCents !== null && optimizedTotalCents !== null && record.unitCostCents !== null;
  const upliftCents = comparable ? optimizedTotalCents! - baselineTotalCents! : null;
  if (upliftCents !== null && upliftCents >= settings.materialUpliftThresholdCents) {
    flags.push('material_uplift');
  }
  if (record.originalRetailCents >= settings.highValueRetailCents && record.currentChannel === 'liquidation') {
    flags.push('high_value_in_flat_pallet');
  }
  // A warehouse lot whose best home is a store paid to come in and will pay to go back.
  const sendBack =
    best !== null && isWarehouseLocation(record.locationId) && CHANNEL_NODE[best.channelId] === 'store';
  const sendBackCostCents = sendBack
    ? record.quantity * (toDcCostCents(settings, record.freightToWarehouseCents) + toStoreCostCents(settings, record.freightToStoreCents))
    : 0;
  if (sendBack) flags.push('send_back');
  if (
    best !== null &&
    best.channelId !== record.currentChannel &&
    record.quantity * record.originalRetailCents >= settings.approvalLotRetailCents
  ) {
    flags.push('needs_approval');
  }

  return {
    recordId: record.recordId,
    evaluations,
    recommendedChannel: best ? best.channelId : null,
    optimizedTotalCents,
    baselineStatus,
    baselineTotalCents,
    upliftCents,
    comparable,
    sendBackCostCents,
    flags,
    explanation: explain(record, evaluations, best, baselineStatus),
  };
}

function explain(
  record: InventoryRecord,
  evaluations: ChannelEvaluation[],
  best: ChannelEvaluation | null,
  baselineStatus: BaselineStatus,
): string {
  const parts: string[] = [];
  if (!best) {
    parts.push('No eligible channel: manual review required.');
  } else {
    const runnerUp = evaluations
      .filter((e) => e.status === 'eligible' && e.channelId !== best.channelId)
      .sort((a, b) => b.netTotalCents! - a.netTotalCents!)[0];
    const label = CHANNEL_LABELS[best.channelId];
    if (!runnerUp) {
      parts.push(`${label} is the only eligible channel.`);
    } else if (runnerUp.netTotalCents === best.netTotalCents) {
      parts.push(
        `${label} ties with ${CHANNEL_LABELS[runnerUp.channelId]}; ` +
          (best.channelId === record.currentChannel ? 'the current channel is kept.' : 'standard channel order breaks the tie.'),
      );
    } else {
      const diff = best.netTotalCents! - runnerUp.netTotalCents!;
      parts.push(`${label} beats the next best option (${CHANNEL_LABELS[runnerUp.channelId]}) by ${formatCents(diff)} for this lot.`);
    }
    if (best.netTotalCents! < 0) parts.push('Every eligible option loses money; this is the least costly one.');
  }
  if (baselineStatus !== 'valid') parts.push(BASELINE_TEXT[baselineStatus] + ' Excluded from uplift totals.');
  else if (best && best.channelId === record.currentChannel) parts.push('Current routing is already the best option.');
  return parts.join(' ');
}

/** Minimal formatter used in explanations; UI uses Intl formatting. */
export function formatCents(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(Math.round(cents));
  const dollars = Math.floor(abs / 100).toLocaleString('en-US');
  return `${sign}$${dollars}.${String(abs % 100).padStart(2, '0')}`;
}

export function runEngine(
  records: InventoryRecord[],
  assumptions: ChannelAssumption[],
  settings: EngineSettings = DEFAULT_SETTINGS,
): RecordResult[] {
  const index = indexAssumptions(assumptions);
  return records.map((r) => evaluateRecord(r, index, settings));
}
