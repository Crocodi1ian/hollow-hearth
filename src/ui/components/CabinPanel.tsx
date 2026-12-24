import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import type { MoonModifier } from '../../core/types.ts';
import { useHud } from '../context.ts';
import {
  CavernArchIcon,
  Check,
  Crosshair,
  Crown,
  Flame,
  FlaskConical,
  Home,
  ResourceIcon,
  Shield,
  ShrineIcon,
  Sparkles,
  WeatherStateIcon,
} from '../icons/GameIcons.tsx';
import { buildCostChips, canAffordCost } from '../store.ts';

const RAID_MODIFIERS: readonly MoonModifier[] = [
  'none',
  'harvest_moon',
  'sea_squall',
  'blood_moon',
];

/**
 * 3-Tab Cabin Hearth Drawer (`Hearth` | `Brewing` | `Shrines`).
 *
 * Rev 4.0 fix: Shrines, Deepheart Sanctum, and Grand Harbor Lighthouse are now 1 click away
 * on their own dedicated tab instead of buried below 8 crafting recipes!
 */
export function CabinPanel(): JSX.Element {
  const { content, store, callbacks } = useHud();
  const subTab = store.cabinSubTabSignal.value;
  const cabin = store.cabinVitalsSignal.value;
  const status = store.townStatusSignal.value;
  const wallet = store.walletSignal.value;
  const buffs = store.buffsSignal.value;
  const weather = store.weatherSignal.value;
  const buildings = store.buildingsSignal.value;
  const shrines = store.shrinesSignal.value;
  const time = store.timeSignal.value;
  const [selectedRaidMod, setSelectedRaidMod] = useState<MoonModifier>('blood_moon');

  const tierIdx = Math.max(0, Math.min(content.cabinTiers.length - 1, cabin.level - 1));
  const currentTier = content.cabinTiers[tierIdx];
  const nextTier = content.cabinTiers[tierIdx + 1] ?? null;
  const weatherDef = content.weathers.get(weather.current);

  const builtIds = new Set(buildings.filter((b) => !b.ruined).map((b) => b.defId));
  const recTierDef =
    content.reclamationTiers[Math.min(content.reclamationTiers.length - 1, status.reclamationTier)];

  const focusShrine = (tx: number, ty: number, layer: 0 | 1): void => {
    callbacks.onUiClick();
    if (layer !== store.activeLayerSignal.peek()) {
      callbacks.onToggleLayer?.(layer);
    }
    callbacks.onFocusWorld(tx + 0.5, ty + 0.5, false);
  };

  return (
    <div class="hh-panel-stack" data-testid="cabin-panel">
      {/* Clean 3-Tab Header: Hearth | Brewing | Shrines */}
      <div class="hh-subtabs" role="tablist" aria-label="Cabin Sections">
        {(
          [
            { id: 'hearth', label: 'Hearth', icon: <Home size={14} /> },
            { id: 'brewing', label: 'Brewing', icon: <FlaskConical size={14} /> },
            { id: 'shrines', label: `Shrines (${status.cleansedShrinesCount}/6)`, icon: <Sparkles size={14} /> },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            data-cabin-tab={tab.id}
            aria-selected={subTab === tab.id}
            class={subTab === tab.id ? 'hh-subtab-btn is-active' : 'hh-subtab-btn'}
            onClick={() => {
              callbacks.onUiClick();
              store.setCabinSubTab(tab.id);
            }}
          >
            {tab.icon}
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* TAB 1: HEARTH & UPGRADES */}
      {subTab === 'hearth' && (
        <div class="hh-panel-stack" data-testid="cabin-tab-hearth">
          <div class="hh-card">
            <div class="hh-card-head">
              <div>
                <h3 class="hh-card-title">
                  T{currentTier.level} {currentTier.name}
                </h3>
                <p class="hh-muted-note">{currentTier.perkSummary}</p>
              </div>
              <span class="hh-tag hh-tag--gold hh-num">Haven {currentTier.fogPushRadius}r</span>
            </div>

            {/* Warmth Meter */}
            <div class="hh-need-row">
              <div class="hh-need-head">
                <span class="hh-inline-icon">
                  <Flame size={14} color="#f6b756" />
                  Hearth Warmth ({cabin.warmthTier})
                </span>
                <span class="hh-num">{Math.round(cabin.warmth)} / 100</span>
              </div>
              <div class="hh-need-track hh-need-track--lg">
                <div
                  class={`hh-need-fill is-warmth-${cabin.warmthTier}`}
                  style={{ width: `${Math.max(0, Math.min(100, cabin.warmth)).toFixed(0)}%` }}
                />
              </div>
            </div>

            {/* Live Weather Comfort Note */}
            <div class="hh-weather-comfort">
              <WeatherStateIcon weatherId={weather.current} size={15} />
              <span>
                {weatherDef.label}: Hearth burn rate{' '}
                <strong class="hh-num">{weatherDef.warmthDecayMult.toFixed(2)}×</strong>
              </span>
            </div>

            {/* Active Buffs */}
            <div class="hh-tag-row">
              {buffs.ciderDaysLeft > 0 && (
                <span class="hh-tag hh-tag--gold">Cider ({buffs.ciderDaysLeft}d)</span>
              )}
              {buffs.frostwardDaysLeft > 0 && (
                <span class="hh-tag hh-tag--mint">Frostward Tea ({buffs.frostwardDaysLeft}d)</span>
              )}
              {buffs.deepheartShieldToday && (
                <span class="hh-tag hh-tag--mint">
                  <Shield size={12} /> Deepheart Storm Shield
                </span>
              )}
              {buffs.incenseNightsLeft > 0 && (
                <span class="hh-tag hh-tag--mint">Incense ({buffs.incenseNightsLeft}n)</span>
              )}
              {buffs.hearthOilNightsLeft > 0 && (
                <span class="hh-tag hh-tag--gold">Hearth Oil ({buffs.hearthOilNightsLeft}n)</span>
              )}
              {buffs.festivalActiveTonight && (
                <span class="hh-tag hh-tag--gold">Lantern Festival Tonight</span>
              )}
            </div>

            <div class="hh-btn-row">
              <button
                type="button"
                class="hh-btn hh-btn--primary hh-btn--sm"
                disabled={cabin.warmth >= 99}
                onClick={() => {
                  callbacks.onUiClick();
                  callbacks.onDispatch({ type: 'STOKE_HEARTH' });
                }}
              >
                <Flame size={15} />
                {cabin.warmth >= 99 ? 'Hearth Toasty' : 'Stoke Hearth'}
              </button>
            </div>
          </div>

          {/* Upgrade Roadmap */}
          <div class="hh-card">
            <div class="hh-section-label">Cabin Tier Roadmap</div>
            {nextTier && nextTier.upgradeCost ? (
              <>
                <div class="hh-card-head">
                  <strong>
                    Next: T{nextTier.level} {nextTier.name}
                  </strong>
                  <span class="hh-muted-note hh-num">
                    {nextTier.fogPushRadius}r · {nextTier.maxHp} HP
                  </span>
                </div>
                <p class="hh-muted-note">{nextTier.perkSummary}</p>
                <div class="hh-cost-row">
                  {buildCostChips(nextTier.upgradeCost, wallet, content).map((c) => (
                    <span key={c.resourceId} class={c.enough ? 'hh-cost-ok hh-num' : 'hh-cost-missing hh-num'}>
                      <ResourceIcon resourceId={c.resourceId} size={14} />
                      {c.amount} {c.label}
                    </span>
                  ))}
                </div>
                <button
                  type="button"
                  class="hh-btn hh-btn--primary hh-btn--sm"
                  disabled={!canAffordCost(wallet, nextTier.upgradeCost)}
                  onClick={() => {
                    callbacks.onUiClick();
                    callbacks.onDispatch({ type: 'UPGRADE_CABIN' });
                  }}
                >
                  Upgrade Cabin to T{nextTier.level}
                </button>
              </>
            ) : (
              <div class="hh-tag hh-tag--gold">
                <Crown size={14} /> Hearth Sanctuary Max Tier Reached
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: KITCHEN & BREWING (all 8 Rev 4.0 recipes) */}
      {subTab === 'brewing' && (
        <div class="hh-card-list" data-testid="cabin-tab-brewing">
          {content.recipes.all().map((r) => {
            const stationDef = content.buildings.get(r.stationBuildingId);
            const hasStation =
              r.stationBuildingId === 'cabin_hearth' || builtIds.has(r.stationBuildingId);
            const affordable = canAffordCost(wallet, r.inputs);
            const owned = Math.floor(wallet[r.outputResourceId] ?? 0);
            const isConsumable =
              r.warmthDelta > 0 ||
              r.moraleDelta > 0 ||
              r.clearsSpooked ||
              r.overbrightNights > 0 ||
              r.triggersFestival ||
              (r.crystalLensBonus ?? 0) > 0;

            return (
              <div key={r.id} class={hasStation ? 'hh-recipe-card' : 'hh-recipe-card is-locked'}>
                <div class="hh-card-head">
                  <div class="hh-inline-icon">
                    <ResourceIcon resourceId={r.outputResourceId} size={17} />
                    <strong>{r.label}</strong>
                  </div>
                  <span class="hh-tag hh-num">Owned ×{owned}</span>
                </div>

                <p class="hh-muted-note">{r.description}</p>

                <div class="hh-cost-row">
                  {buildCostChips(r.inputs, wallet, content).map((c) => (
                    <span key={c.resourceId} class={c.enough ? 'hh-cost-ok hh-num' : 'hh-cost-missing hh-num'}>
                      <ResourceIcon resourceId={c.resourceId} size={13} />
                      {c.amount} {c.label}
                    </span>
                  ))}
                </div>

                <div class="hh-recipe-foot">
                  <span class="hh-muted-note">
                    {hasStation ? `Station: ${stationDef.shortLabel}` : `Build: ${stationDef.label}`}
                  </span>
                  <div class="hh-btn-row">
                    <button
                      type="button"
                      class="hh-btn hh-btn--secondary hh-btn--xs"
                      disabled={!hasStation || !affordable}
                      onClick={() => {
                        callbacks.onUiClick();
                        callbacks.onDispatch({ type: 'CRAFT_RECIPE', recipeId: r.id });
                      }}
                    >
                      Craft
                    </button>
                    {isConsumable && (
                      <button
                        type="button"
                        class="hh-btn hh-btn--primary hh-btn--xs"
                        disabled={owned <= 0}
                        onClick={() => {
                          callbacks.onUiClick();
                          callbacks.onDispatch({ type: 'USE_ITEM', recipeId: r.id });
                        }}
                      >
                        Use
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 3: SHRINES, DEEPHEART SANCTUM & GRAND LIGHTHOUSE */}
      {subTab === 'shrines' && (
        <div class="hh-panel-stack" data-testid="cabin-tab-shrines">
          <div class="hh-card">
            <div class="hh-card-head">
              <strong>
                Tier {recTierDef.tier}: {recTierDef.title}
              </strong>
              <span class="hh-tag hh-tag--mint hh-num">{Math.round(status.reclaimedPct)}% Reclaimed</span>
            </div>
            <p class="hh-muted-note">{recTierDef.summary}</p>
            <div class="hh-need-track hh-need-track--lg">
              <div
                class="hh-need-fill is-social"
                style={{ width: `${Math.max(2, Math.min(100, status.reclaimedPct)).toFixed(0)}%` }}
              />
            </div>

            {/* Grand Harbor Lighthouse Climax CTA */}
            {status.lighthouseLit ? (
              <div class="hh-lighthouse-banner is-lit">
                <Crown size={18} color="#ffd166" />
                <div>
                  <strong>Grand Harbor Lighthouse Blazes!</strong>
                  <div class="hh-muted-note">Hollow Hearth is reclaimed shore-to-shore.</div>
                </div>
              </div>
            ) : (
              <div class="hh-lighthouse-banner">
                <div>
                  <strong>Grand Harbor Lighthouse</strong>
                  <div class="hh-muted-note">
                    Cleanse all 6 Surface Shrines or reach 80% reclaimed + clear Lighthouse Cape.
                  </div>
                </div>
                <button
                  type="button"
                  class="hh-btn hh-btn--primary hh-btn--sm"
                  disabled={!status.canLightLighthouse}
                  onClick={() => {
                    callbacks.onUiClick();
                    callbacks.onDispatch({ type: 'LIGHT_GRAND_LIGHTHOUSE' });
                  }}
                >
                  <Crown size={15} />
                  Light Lighthouse
                </button>
              </div>
            )}

            {/* Voluntary Coastal Raid Launcher once Lighthouse is lit or Peaceful Mode is active */}
            {(status.lighthouseLit || time.peacefulMode) && time.phase === 'day' && (
              <div class="hh-raid-box">
                <div class="hh-section-label">Voluntary Coastal Sea-Fog Raid</div>
                <div class="hh-segmented">
                  {RAID_MODIFIERS.map((mod) => (
                    <button
                      key={mod}
                      type="button"
                      class={selectedRaidMod === mod ? 'hh-seg-btn is-active' : 'hh-seg-btn'}
                      onClick={() => {
                        callbacks.onUiClick();
                        setSelectedRaidMod(mod);
                      }}
                    >
                      {content.moonModifiers[mod].label.split(' ')[0]}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  class="hh-btn hh-btn--secondary hh-btn--sm"
                  onClick={() => {
                    callbacks.onUiClick();
                    callbacks.onDispatch({ type: 'TRIGGER_COASTAL_RAID', modifier: selectedRaidMod });
                  }}
                >
                  Summon Voluntary Raid Tonight
                </button>
              </div>
            )}
          </div>

          {/* All 9 Shrines (6 Surface Shrines + Ferry Pier + Lighthouse Cape + Deepheart Cavern Sanctum) */}
          <div class="hh-card-list">
            {shrines.map((sh) => {
              const def = content.shrines.get(sh.shrineId);
              const affordable = canAffordCost(wallet, def.cleanseCost);
              const isCavern = def.layer === 1;
              return (
                <div
                  key={sh.shrineId}
                  class={sh.cleansed ? 'hh-shrine-card is-cleansed' : 'hh-shrine-card'}
                  data-shrine-id={sh.shrineId}
                >
                  <div class="hh-card-head">
                    <div class="hh-inline-icon">
                      <ShrineIcon shrineId={sh.shrineId} size={17} />
                      <strong>{def.label}</strong>
                    </div>
                    <div class="hh-tag-row">
                      {isCavern && (
                        <span class="hh-tag hh-tag--mint">
                          <CavernArchIcon size={12} /> Cavern
                        </span>
                      )}
                      <span class={sh.cleansed ? 'hh-tag hh-tag--mint' : sh.discovered ? 'hh-tag hh-tag--gold' : 'hh-tag'}>
                        {sh.cleansed ? 'Cleansed' : sh.discovered ? 'Discovered' : 'Shrouded'}
                      </span>
                    </div>
                  </div>

                  <p class="hh-muted-note">{def.loreSummary}</p>

                  {!sh.cleansed && !def.isLighthouseCape && (
                    <div class="hh-cost-row">
                      {buildCostChips(def.cleanseCost, wallet, content).map((c) => (
                        <span key={c.resourceId} class={c.enough ? 'hh-cost-ok hh-num' : 'hh-cost-missing hh-num'}>
                          <ResourceIcon resourceId={c.resourceId} size={13} />
                          {c.amount} {c.label}
                        </span>
                      ))}
                    </div>
                  )}

                  <div class="hh-btn-row">
                    <button
                      type="button"
                      class="hh-btn hh-btn--secondary hh-btn--xs"
                      onClick={() => focusShrine(sh.tx, sh.ty, def.layer)}
                    >
                      <Crosshair size={14} />
                      {isCavern ? 'Dive & Focus' : 'Focus'}
                    </button>

                    {!sh.cleansed && !def.isLighthouseCape && (
                      <button
                        type="button"
                        class="hh-btn hh-btn--primary hh-btn--xs"
                        disabled={!sh.discovered || !affordable}
                        onClick={() => {
                          callbacks.onUiClick();
                          callbacks.onDispatch({ type: 'CLEANSE_SHRINE', shrineId: sh.shrineId });
                        }}
                      >
                        <Sparkles size={14} />
                        Cleanse
                      </button>
                    )}

                    {sh.cleansed && !def.isLighthouseCape && (
                      <button
                        type="button"
                        class="hh-btn hh-btn--primary hh-btn--xs"
                        disabled={sh.usedToday}
                        onClick={() => {
                          callbacks.onUiClick();
                          callbacks.onDispatch({ type: 'USE_SHRINE_BLESSING', shrineId: sh.shrineId });
                        }}
                      >
                        <Check size={14} />
                        {sh.usedToday ? 'Blessed Today' : def.dailyBlessingLabel}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
