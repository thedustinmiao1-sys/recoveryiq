import { CHANNEL_ORDER, CHANNEL_SHORT } from '../engine/channels';
import type { BrandTier, ChannelId } from '../engine/types';
import { BRAND_TIERS, BRAND_TIER_LABELS } from '../engine/types';
import type { AppState } from '../state/useAppState';
import { AssumptionsImport } from './AssumptionsImport';

/** VP controls: thresholds, channel rules by brand tier, channel economics and data. */
export function Controls({ app }: { app: AppState }) {
  return (
    <div className="stack">
      <section className="page-head">
        <div>
          <p className="eyebrow">Controls</p>
          <h1>Rules every store and DC follows</h1>
          <p className="lede">Changes apply to every screen right away and are saved in this browser. In a production version, edits would be logged and owned by the VP.</p>
        </div>
      </section>
      <AssumptionsImport app={app} beforeEditor={<TierPolicy app={app} />} />
    </div>
  );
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
          <p className="muted small">Untick a channel to block it for that tier. Blocked channels are never recommended, even when they would pay more. Typical use: keep luxury and premium brands out of flat pallets.</p>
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
