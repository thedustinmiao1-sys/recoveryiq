import { CHANNEL_ORDER, CHANNEL_SHORT } from '../engine/channels';
import type { BrandTier, ChannelId, EngineSettings } from '../engine/types';
import { BRAND_TIERS, BRAND_TIER_LABELS, roundTripCents } from '../engine/types';
import { USER_BY_ID, USERS, type RoleId } from '../ops/model';
import { PERMISSIONS, type Permission } from '../ops/state';
import type { AppState } from '../state/useAppState';
import { AssumptionsImport } from './AssumptionsImport';
import { useWs } from './ctx';
import { fmtMoney } from './format';
import { ReadOnlyNote } from './ReadOnly';

const ROLE_ORDER: RoleId[] = ['store', 'warehouse', 'sales', 'director', 'vp'];

/** Rules every store and DC follows: thresholds, channel rules, costs, assumptions and who may do what. */
export function Controls() {
  const ws = useWs();
  const { app, user } = ws;
  const canEdit = ws.allowed('change_controls');
  const proposals = app.ops.approvals.filter((a) => a.kind === 'rule_change' && a.status === 'pending');

  // Everything goes through here so each change is attributed and governed rules become proposals.
  const governed: AppState = {
    ...app,
    setSettings: (next: EngineSettings) => {
      const rule = next.approvalLotRetailCents !== app.settings.approvalLotRetailCents || JSON.stringify(next.tierPolicy) !== JSON.stringify(app.settings.tierPolicy);
      if (rule) app.proposeRule({ approvalLotRetailCents: next.approvalLotRetailCents, tierPolicy: next.tierPolicy }, describeRule(app.settings, next), user.id);
      else app.setSettings(next, user.id, describeSettings(app.settings, next));
    },
    setAssumptions: (a) => app.setAssumptions(a, user.id),
    resetAssumptions: () => app.resetAssumptions(user.id),
  };

  return (
    <div className="stack">
      <section className="page-head">
        <div>
          <p className="eyebrow">Controls</p>
          <h1>Rules every store and DC follows</h1>
          <p className="lede">The Director changes costs and assumptions directly. Rule changes (the approval threshold and channel rules by brand tier) are proposals until a second person approves them. Every change is in the audit trail.</p>
        </div>
      </section>
      <ReadOnlyNote permission="change_controls" />
      {proposals.length > 0 && (
        <p className="alert info">{proposals.length} rule change{proposals.length > 1 ? 's' : ''} waiting for approval: {proposals.map((p) => `${p.summary} (by ${USER_BY_ID.get(p.requestedBy)?.name})`).join('; ')}. <button className="btn link" onClick={() => ws.go('approvals')}>Open approvals</button></p>
      )}
      <p className="muted small">Full round trip today: <strong>{fmtMoney(roundTripCents(app.settings), true)}</strong> per unit (outbound freight + DC receiving + storage + return freight + store handling). This is what a wrong send to the DC costs.</p>
      <fieldset className="plain" disabled={!canEdit}>
        <div className="stack">
          <AssumptionsImport app={governed} beforeEditor={<TierPolicy app={governed} />} />
        </div>
      </fieldset>
      <PermissionMatrix />
    </div>
  );
}

function describeRule(a: EngineSettings, b: EngineSettings): string {
  if (a.approvalLotRetailCents !== b.approvalLotRetailCents) return `approval threshold ${fmtMoney(a.approvalLotRetailCents)} → ${fmtMoney(b.approvalLotRetailCents)}`;
  for (const t of BRAND_TIERS) {
    const before = a.tierPolicy[t] ?? [];
    const after = b.tierPolicy[t] ?? [];
    const added = after.filter((c) => !before.includes(c));
    const removed = before.filter((c) => !after.includes(c));
    if (added.length) return `block ${added.map((c) => CHANNEL_SHORT[c]).join(', ')} for ${BRAND_TIER_LABELS[t]}`;
    if (removed.length) return `allow ${removed.map((c) => CHANNEL_SHORT[c]).join(', ')} for ${BRAND_TIER_LABELS[t]}`;
  }
  return 'rule change';
}

function describeSettings(a: EngineSettings, b: EngineSettings): string {
  const keys = (Object.keys(b) as (keyof EngineSettings)[]).filter((k) => typeof b[k] === 'number' && a[k] !== b[k]);
  return keys.map((k) => `${k}: ${fmtMoney(a[k] as number, true)} → ${fmtMoney(b[k] as number, true)}`).join('; ') || 'Settings changed.';
}

/** Which channels each brand tier may use. Brand protection lives here, not in the economics. */
function TierPolicy({ app }: { app: AppState }) {
  const policy = app.settings.tierPolicy;
  const toggle = (tier: BrandTier, c: ChannelId) => {
    const blocked = policy[tier] ?? [];
    const next = blocked.includes(c) ? blocked.filter((x) => x !== c) : [...blocked, c];
    app.setSettings({ ...app.settings, tierPolicy: { ...policy, [tier]: next } });
  };
  return (
    <section className="card flush">
      <header className="card-head pad">
        <div>
          <h3>Channel rules by brand tier</h3>
          <p className="muted small">Untick a channel to block it for that tier. Blocked channels are never recommended, even when they would pay more. Changes here are proposals that need approval.</p>
        </div>
      </header>
      <div className="table-wrap">
        <table className="table policy">
          <thead><tr><th>Brand tier</th>{CHANNEL_ORDER.map((c) => <th key={c} className="center">{CHANNEL_SHORT[c]}</th>)}</tr></thead>
          <tbody>
            {BRAND_TIERS.map((t) => (
              <tr key={t}>
                <td className="strong">{BRAND_TIER_LABELS[t]}</td>
                {CHANNEL_ORDER.map((c) => {
                  const allowed = !(policy[t] ?? []).includes(c);
                  return (
                    <td key={c} className="center">
                      <input type="checkbox" checked={allowed} onChange={() => toggle(t, c)} aria-label={`${BRAND_TIER_LABELS[t]}: ${CHANNEL_SHORT[c]} ${allowed ? 'allowed' : 'blocked'}`} />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function PermissionMatrix() {
  return (
    <section className="card flush">
      <header className="card-head pad">
        <div>
          <h3>Who can do what</h3>
          <p className="muted small">Role-based access and segregation of duties, simulated with the person switcher (no real logins in this demo). Nobody approves their own request, and whoever builds a lot cannot record its sale.</p>
        </div>
      </header>
      <div className="table-wrap">
        <table className="table policy">
          <thead><tr><th>Action</th>{ROLE_ORDER.map((r) => <th key={r} className="center">{USERS[r].title}</th>)}</tr></thead>
          <tbody>
            {(Object.keys(PERMISSIONS) as Permission[]).map((p) => (
              <tr key={p}>
                <td>{PERMISSIONS[p].label}</td>
                {ROLE_ORDER.map((r) => <td key={r} className="center">{PERMISSIONS[p].roles.includes(r) ? <span className="yes" aria-label="Allowed">✓</span> : <span className="muted" aria-label="Not allowed">—</span>}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
