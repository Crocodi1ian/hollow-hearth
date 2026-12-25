import type { JSX } from 'preact';
import type {
  SandboxFrontierMode,
  SandboxRules,
  SandboxTimeFlow,
  SandboxWeatherIntensity,
  SandboxWildlifeAbundance,
  WildlifeId,
} from '../../core/types.ts';
import { useHud } from '../context.ts';
import {
  Crosshair,
  Flame,
  FlameKindling,
  Gift,
  Heart,
  Music,
  ResourceIcon,
  ShieldCheck,
  Sliders,
  Snowflake,
  Sparkles,
  WildlifeIcon,
} from '../icons/GameIcons.tsx';

function trustTierLabel(trust: number): { readonly label: string; readonly cls: string } {
  if (trust >= 75) return { label: 'Devoted', cls: 'hh-tag--gold' };
  if (trust >= 40) return { label: 'Friendly', cls: 'hh-tag--mint' };
  if (trust >= 15) return { label: 'Curious', cls: '' };
  return { label: 'Shy', cls: 'hh-tag--muted' };
}

/**
 * Rev 5.0 Live Sandbox Rules, Active Emergent Event & Peddler Trades, and 7-Guild Wildlife Trust Drawer (`X`).
 * Dispatches exact frozen Rev 5.0 commands (`SET_SANDBOX_RULES`, `ACCEPT_PEDDLER_OFFER`).
 */
export function SandboxPanel(): JSX.Element {
  const { content, store, callbacks } = useHud();
  const rules = store.sandboxRulesSignal.value;
  const activeEvent = store.activeEventSignal.value;
  const chem = store.chemistryStatsSignal.value;
  const wildlifeTrust = store.wildlifeTrustSignal.value;
  const wallet = store.walletSignal.value;
  const wildlifeDefs = content.wildlife.all();

  const patchRules = (patch: Partial<SandboxRules>): void => {
    callbacks.onUiClick();
    callbacks.onDispatch({ type: 'SET_SANDBOX_RULES', patch });
  };

  return (
    <div class="hh-panel-stack" data-testid="sandbox-panel">
      {/* Live World Chemistry & Mode Summary */}
      <div class="hh-panel-summary">
        <span class={rules.creativeFreeBuild ? 'hh-tag hh-tag--gold' : 'hh-tag'}>
          <Sparkles size={13} />
          {rules.creativeFreeBuild ? 'Creative Free-Build' : 'Standard Homestead'}
        </span>
        {chem.activeFireCount > 0 && (
          <span class="hh-tag hh-tag--warn hh-num">
            <Flame size={13} />
            {chem.activeFireCount} Active Fire{chem.activeFireCount === 1 ? '' : 's'}
          </span>
        )}
        {chem.frozenTileCount > 0 && (
          <span class="hh-tag hh-tag--mint hh-num">
            <Snowflake size={13} />
            {chem.frozenTileCount} Frozen Ice
          </span>
        )}
      </div>

      {/* Active Emergent Town Event & Wandering Peddler Banner */}
      <div
        class={activeEvent ? 'hh-card hh-event-card is-active' : 'hh-card hh-event-card'}
        data-testid="sandbox-event-card"
      >
        <div class="hh-card-head">
          <div class="hh-inline-icon">
            <Music size={17} color="#ffd166" />
            <strong>{activeEvent ? activeEvent.label : 'Island Happenings'}</strong>
          </div>
          {activeEvent && (
            <button
              type="button"
              class="hh-btn hh-btn--secondary hh-btn--xs"
              onClick={() => {
                callbacks.onUiClick();
                callbacks.onFocusWorld(activeEvent.focusX, activeEvent.focusY, false);
              }}
            >
              <Crosshair size={13} />
              Watch
            </button>
          )}
        </div>

        <p class="hh-muted-note">
          {activeEvent
            ? activeEvent.description
            : 'No spontaneous town event right now. Build Hearth Bonfires, sculpted ponds, and birdhouses to spark Bonfire Music Nights, Lantern Walks, Firefly Migrations & Peddler visits!'}
        </p>

        {/* Wandering Peddler Rotating Trades */}
        {activeEvent?.peddlerOffers && activeEvent.peddlerOffers.length > 0 && (
          <div class="hh-peddler-trades" data-testid="peddler-trades">
            <div class="hh-section-label">Wandering Peddler Curiosities</div>
            {activeEvent.peddlerOffers.map((offer, idx) => {
              const giveDef = content.resources.tryGet(offer.giveResource);
              const recvDef = content.resources.tryGet(offer.receiveResource);
              const have = Math.floor(wallet[offer.giveResource] ?? 0);
              const canAfford = rules.creativeFreeBuild || have >= offer.giveAmount;
              return (
                <div key={`${offer.giveResource}-${offer.receiveResource}-${idx}`} class="hh-peddler-row">
                  <div class="hh-peddler-exchange">
                    <span class="hh-inline-icon hh-num">
                      <ResourceIcon resourceId={offer.giveResource} size={14} />
                      {offer.giveAmount} {giveDef?.shortLabel ?? offer.giveResource}
                    </span>
                    <span class="hh-muted-note" aria-hidden="true">→</span>
                    <strong class="hh-inline-icon hh-num">
                      <ResourceIcon resourceId={offer.receiveResource} size={14} />
                      {offer.receiveAmount} {recvDef?.shortLabel ?? offer.receiveResource}
                    </strong>
                  </div>
                  <button
                    type="button"
                    class="hh-btn hh-btn--primary hh-btn--xs"
                    data-peddler-offer={idx}
                    disabled={offer.purchased || !canAfford}
                    onClick={() => {
                      callbacks.onUiClick();
                      callbacks.onDispatch({ type: 'ACCEPT_PEDDLER_OFFER', offerIndex: idx });
                    }}
                  >
                    {offer.purchased ? 'Traded' : 'Trade'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Live Mid-Game Sandbox Dials */}
      <div class="hh-setting-group" data-testid="sandbox-rules-dials">
        <div class="hh-inline-icon">
          <Sliders size={15} color="#f6b756" />
          <span class="hh-section-label">Live Sandbox Rules</span>
        </div>

        <label class="hh-toggle-row">
          <div>
            <strong>Creative Free-Build</strong>
            <div class="hh-muted-note">
              Zero resource costs, all 33 structures &amp; terraforming brushes unlocked instantly.
            </div>
          </div>
          <input
            type="checkbox"
            data-sandbox-toggle="creativeFreeBuild"
            checked={rules.creativeFreeBuild}
            onChange={(ev) =>
              patchRules({ creativeFreeBuild: (ev.currentTarget as HTMLInputElement).checked })
            }
          />
        </label>

        <div class="hh-sub-label">Island Frontier Mode</div>
        <div class="hh-segmented" role="group" aria-label="Island Frontier Mode">
          {(
            [
              { id: 'cozy_peaceful', label: 'Cozy Peaceful' },
              { id: 'mist_frontier', label: 'Mist Frontier' },
            ] as readonly { id: SandboxFrontierMode; label: string }[]
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              data-sandbox-frontier={opt.id}
              class={rules.frontierMode === opt.id ? 'hh-seg-btn is-active' : 'hh-seg-btn'}
              onClick={() => patchRules({ frontierMode: opt.id })}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div class="hh-sub-label">Time Flow</div>
        <div class="hh-segmented" role="group" aria-label="Time Flow">
          {(
            [
              { id: 'frozen_day', label: 'Frozen' },
              { id: 'relaxed', label: 'Relaxed' },
              { id: 'standard', label: 'Standard' },
              { id: 'brisk', label: 'Brisk' },
            ] as readonly { id: SandboxTimeFlow; label: string }[]
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              data-sandbox-time={opt.id}
              class={rules.timeFlow === opt.id ? 'hh-seg-btn is-active' : 'hh-seg-btn'}
              onClick={() => patchRules({ timeFlow: opt.id })}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div class="hh-sub-label">Weather Intensity</div>
        <div class="hh-segmented" role="group" aria-label="Weather Intensity">
          {(
            [
              { id: 'calm', label: 'Calm' },
              { id: 'natural', label: 'Natural' },
              { id: 'dramatic', label: 'Dramatic' },
            ] as readonly { id: SandboxWeatherIntensity; label: string }[]
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              data-sandbox-weather={opt.id}
              class={rules.weatherIntensity === opt.id ? 'hh-seg-btn is-active' : 'hh-seg-btn'}
              onClick={() => patchRules({ weatherIntensity: opt.id })}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div class="hh-sub-label">Wildlife Abundance</div>
        <div class="hh-segmented" role="group" aria-label="Wildlife Abundance">
          {(
            [
              { id: 'quiet', label: 'Quiet' },
              { id: 'lively', label: 'Lively' },
              { id: 'abundant', label: 'Abundant' },
            ] as readonly { id: SandboxWildlifeAbundance; label: string }[]
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              data-sandbox-wildlife={opt.id}
              class={rules.wildlifeAbundance === opt.id ? 'hh-seg-btn is-active' : 'hh-seg-btn'}
              onClick={() => patchRules({ wildlifeAbundance: opt.id })}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <label class="hh-toggle-row">
          <div>
            <strong>
              <FlameKindling size={13} /> Wildfire Sparks
            </strong>
            <div class="hh-muted-note">
              Lightning &amp; dry gales spark brushfires that yield Ash-Enriched Soil (+40% growth).
            </div>
          </div>
          <input
            type="checkbox"
            data-sandbox-toggle="wildfireSparks"
            checked={rules.wildfireSparks}
            onChange={(ev) =>
              patchRules({ wildfireSparks: (ev.currentTarget as HTMLInputElement).checked })
            }
          />
        </label>

        <label class="hh-toggle-row">
          <div>
            <strong>
              <ShieldCheck size={13} /> Cozy Fire-Safe Homes
            </strong>
            <div class="hh-muted-note">
              Guarantees intact cottages &amp; workplaces never catch fire during storms.
            </div>
          </div>
          <input
            type="checkbox"
            data-sandbox-toggle="cozyFireSafeHomes"
            checked={rules.cozyFireSafeHomes}
            onChange={(ev) =>
              patchRules({ cozyFireSafeHomes: (ev.currentTarget as HTMLInputElement).checked })
            }
          />
        </label>
      </div>

      {/* 7-Guild Wildlife Trust Meter (incl. wild_fox!) */}
      <div class="hh-setting-group" data-testid="wildlife-trust-panel">
        <div class="hh-card-head">
          <div class="hh-inline-icon">
            <Heart size={15} color="#ffd166" />
            <span class="hh-section-label">Wildlife Trust ({wildlifeDefs.length} Guilds)</span>
          </div>
          <button
            type="button"
            class="hh-btn hh-btn--secondary hh-btn--xs"
            onClick={() => {
              callbacks.onUiClick();
              store.selectOfferingResource('cinder_pumpkin');
              store.closeDrawers();
            }}
          >
            <Gift size={13} />
            Leave Offering
          </button>
        </div>

        <p class="hh-muted-note">
          Place food offerings, Hearth Bonfires, birdhouses, and maple groves to earn trust with
          island wildlife — befriended foxes curl by fires and crows drop Witchstone trinkets!
        </p>

        <div class="hh-trust-list">
          {wildlifeDefs.map((wl) => {
            const score = Math.max(
              0,
              Math.min(100, Math.round(wildlifeTrust[wl.id as WildlifeId] ?? 0)),
            );
            const tier = trustTierLabel(score);
            return (
              <div key={wl.id} class="hh-trust-row" data-wildlife-trust={wl.id}>
                <div class="hh-trust-head">
                  <span class="hh-inline-icon">
                    <WildlifeIcon wildlifeId={wl.id} size={15} />
                    <strong>{wl.label}</strong>
                  </span>
                  <div class="hh-inline-icon">
                    <span class={`hh-tag ${tier.cls}`}>{tier.label}</span>
                    <span class="hh-num hh-muted-note">{score}%</span>
                  </div>
                </div>
                <div class="hh-need-track">
                  <div class="hh-need-fill is-social" style={{ width: `${score}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
