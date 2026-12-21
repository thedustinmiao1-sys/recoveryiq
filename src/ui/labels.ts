import type { BaselineStatus, ChannelStatus, FlagCode } from '../engine/types';

export const FLAG_LABELS: Record<FlagCode, string> = {
  material_uplift: 'Material uplift',
  invalid_baseline: 'Invalid baseline',
  no_eligible_channel: 'Manual review',
  missing_assumptions: 'Missing assumptions',
  high_value_in_flat_pallet: 'High value in flat pallet',
  send_back: 'Send-back',
  missing_cost: 'Missing cost',
  needs_approval: 'Needs approval',
};

export const FLAG_TONE: Record<FlagCode, 'info' | 'warn' | 'critical'> = {
  material_uplift: 'info',
  invalid_baseline: 'warn',
  missing_assumptions: 'warn',
  no_eligible_channel: 'critical',
  high_value_in_flat_pallet: 'critical',
  send_back: 'warn',
  missing_cost: 'warn',
  needs_approval: 'info',
};

export const STATUS_LABELS: Record<ChannelStatus, string> = {
  eligible: 'Eligible',
  not_allowed: 'Not allowed',
  condition_rule: 'Condition rule',
  assumption_ineligible: 'Ineligible',
  missing_assumption: 'No assumption',
  policy: 'Channel rule',
  missing_data: 'Missing data',
};

export const BASELINE_LABELS: Record<BaselineStatus, string> = {
  valid: 'Valid',
  missing_current_channel: 'No current channel',
  current_not_allowed: 'Current channel not allowed',
  current_condition_rule: 'Current channel breaks condition rule',
  current_ineligible: 'Current channel ineligible',
  current_missing_assumption: 'No assumption for current channel',
  current_policy: 'Current channel breaks a channel rule',
  current_missing_data: 'Current channel needs the missing cost',
};
