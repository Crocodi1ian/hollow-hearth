import type { JSX } from 'preact';
import type { BuildingDef } from '../../content/buildings.ts';
import type { BuildingCategory, WorldLayer } from '../../core/types.ts';
import { useHud } from '../context.ts';
import {
  BuildingCategoryIcon,
  BuildingIcon,
  CropIcon,
  Flame,
  Lock,
  ResourceIcon,
  Sparkles,
  X,
} from '../icons/GameIcons.tsx';
import { buildCostChips, canAffordCost } from '../store.ts';

const DOCK_TABS: readonly {
  readonly id: 'tend' | Exclude<BuildingCategory, 'civic'>;
  readonly label: string;
  readonly shortLabel: string;
}[] = [
  { id: 'tend', label: 'Tend', shortLabel: 'Tend' },
  { id: 'homes', label: 'Homes', shortLabel: 'Homes' },
  { id: 'workplaces', label: 'Workplaces', shortLabel: 'Work' },
  { id: 'defense_fog', label: 'Defense & Ward', shortLabel: 'Ward' },
  { id: 'decor', label: 'Decor & Bridges', shortLabel: 'Decor' },
];

function isBuildingValidForLayer(def: BuildingDef, layer: WorldLayer): boolean {
  if (def.allowBothLayers) return true;
  return def.layer === layer;
}

/**
 * Tactile 5-Tab Bottom Storybook Dock.
 *
 * Enforces Rev 4.0 Progressive Disclosure & Cavern Layer UX:
 * 1. Unlocked structures ALWAYS sort strictly ahead of locked structures.
 * 2. Locked structures sit cleanly behind a divider and are INSPECT-ONLY (clicking opens a concise
 *    unlock-reason tooltip and NEVER sets `mode = 'build'` or spawns a build ghost!).
 * 3. When `activeLayer === 1` (Subterranean Caverns), cavern-valid builds (`cavern_lantern`,
 *    `glowcap_bed`, `cobble_path`, `autumn_bench`) and `glowcap_mushroom` seeds automatically
 *    surface first!
 */
export function DockBar(): JSX.Element {
  const { content, store, callbacks } = useHud();
  const mode = store.modeSignal.value;
  const activeLayer = store.activeLayerSignal.value;
  const buildCategory = store.buildCategorySignal.value;
  const selectedBuildId = store.selectedBuildIdSignal.value;
  const selectedSeedId = store.selectedSeedIdSignal.value;
  const wallet = store.walletSignal.value;
  const seeds = store.seedsSignal.value;
  const status = store.townStatusSignal.value;
  const time = store.timeSignal.value;
  const cabin = store.cabinVitalsSignal.value;
  const lockedTip = store.lockedInspectTipSignal.value;

  const activeTab: 'tend' | Exclude<BuildingCategory, 'civic'> =
    mode === 'build'
      ? buildCategory === 'civic'
        ? 'homes'
        : buildCategory
      : 'tend';

  // Compute sorted structures for the active build tab
  const categoryBuildings =
    activeTab === 'tend'
      ? []
      : content.buildings.all().filter((b) => b.category === activeTab);

  // Split strictly: Unlocked first (layer-valid prioritized!), Locked behind divider
  const unlockedBuildings = categoryBuildings
    .filter((b) => b.unlockTier <= status.reclamationTier)
    .sort((a, b) => {
      const aLayer = isBuildingValidForLayer(a, activeLayer) ? 0 : 1;
      const bLayer = isBuildingValidForLayer(b, activeLayer) ? 0 : 1;
      if (aLayer !== bLayer) return aLayer - bLayer;
      if (a.unlockTier !== b.unlockTier) return a.unlockTier - b.unlockTier;
      return 0;
    });

  const lockedBuildings = categoryBuildings
    .filter((b) => b.unlockTier > status.reclamationTier)
    .sort((a, b) => a.unlockTier - b.unlockTier);

  // Also offer a quick "Cavern Essentials" order when activeLayer === 1 in any build tab
  const cavernExtraUnlocked =
    activeLayer === 1 && activeTab !== 'tend'
      ? content.buildings
          .all()
          .filter(
            (b) =>
              b.unlockTier <= status.reclamationTier &&
              b.category !== activeTab &&
              (b.layer === 1 || b.allowBothLayers) &&
              b.category !== 'civic',
          )
      : [];

  // Sort crops so cavern-valid Glowcap Shroom surfaces first in Cavern view
  const sortedCrops = [...content.crops.all()].sort((a, b) => {
    const aMatch = a.layer === activeLayer ? 0 : 1;
    const bMatch = b.layer === activeLayer ? 0 : 1;
    return aMatch - bMatch;
  });

  const showNightSparkStrip = time.phase === 'night' && (!time.peacefulMode || status.activeBoss !== null);
  const sparkReady = cabin.sparkCooldownRatio <= 0.01;

  const handleLockedClick = (def: BuildingDef): void => {
    callbacks.onUiClick();
    const tierDef =
      content.reclamationTiers[Math.min(content.reclamationTiers.length - 1, def.unlockTier)];
    const reason = tierDef
      ? `Unlocks at Tier ${def.unlockTier} (${tierDef.title}: ${tierDef.reclaimedPctMin}% reclaimed & ${tierDef.shrinesMin} Shrines).`
      : `Unlocks at Island Tier ${def.unlockTier}.`;
    store.inspectLockedBuilding({
      defId: def.id,
      label: def.label,
      unlockTier: def.unlockTier,
      tierTitle: tierDef?.title ?? `Tier ${def.unlockTier}`,
      reason,
    });
  };

  return (
    <section class="hh-dock-wrap" aria-label="Tending and Building Dock" data-testid="dock-bar">
      {/* Inspect-only Locked Structure Popover */}
      {lockedTip && (
        <div class="hh-locked-tip hh-pod hh-interactive" role="status" data-testid="locked-inspect-tip">
          <div class="hh-locked-tip-head">
            <Lock size={14} color="#ffd166" />
            <strong>{lockedTip.label}</strong>
            <span class="hh-tag hh-tag--muted">Tier {lockedTip.unlockTier}</span>
            <button
              type="button"
              class="hh-icon-btn hh-icon-btn--xs"
              aria-label="Close locked info"
              onClick={() => store.inspectLockedBuilding(null)}
            >
              <X size={13} />
            </button>
          </div>
          <p class="hh-locked-tip-body">{lockedTip.reason}</p>
        </div>
      )}

      {/* Sleek Night Hearth Spark Strip */}
      {showNightSparkStrip && (
        <div class="hh-spark-strip hh-pod hh-interactive">
          <div class="hh-spark-meter">
            <Sparkles size={15} color="#ffd166" />
            <span class="hh-spark-label">
              {sparkReady ? 'Hearth Spark Ready — Tap Sea-Fog Foes!' : 'Recharging Hearth Spark'}
            </span>
            <div class="hh-spark-track">
              <div
                class="hh-spark-fill"
                style={{ width: `${Math.round((1 - cabin.sparkCooldownRatio) * 100)}%` }}
              />
            </div>
          </div>
          <button
            type="button"
            class="hh-btn hh-btn--primary hh-btn--xs"
            disabled={cabin.warmth >= 99}
            onClick={() => {
              callbacks.onUiClick();
              callbacks.onDispatch({ type: 'STOKE_HEARTH' });
            }}
          >
            <Flame size={14} />
            Stoke
          </button>
        </div>
      )}

      {/* Main Dock Pod */}
      <div class="hh-dock hh-pod hh-interactive">
        <div class="hh-dock-tabs" role="tablist" aria-label="Build Categories">
          {DOCK_TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                data-dock-tab={tab.id}
                class={isActive ? 'hh-dock-tab is-active' : 'hh-dock-tab'}
                onClick={() => {
                  callbacks.onUiClick();
                  if (tab.id === 'tend') {
                    store.setMode('tend');
                  } else {
                    store.setBuildCategory(tab.id);
                    store.setMode('build');
                  }
                }}
              >
                <BuildingCategoryIcon category={tab.id} size={15} />
                <span class="hh-dock-tab-label">{tab.label}</span>
                <span class="hh-dock-tab-short">{tab.shortLabel}</span>
              </button>
            );
          })}
        </div>

        {/* Dock Card Tray */}
        <div class="hh-dock-tray" role="tabpanel">
          {activeTab === 'tend' ? (
            <div class="hh-dock-cards">
              {sortedCrops.map((crop, idx) => {
                const count = seeds[crop.id] ?? 0;
                const isSelected = selectedSeedId === crop.id;
                const layerMatch = crop.layer === activeLayer;
                const canBuy = (wallet.embers ?? 0) >= crop.seedCostEmbers;
                const shortName =
                  content.resources.tryGet(crop.harvestItemId)?.shortLabel ?? crop.label;
                return (
                  <div
                    key={crop.id}
                    data-seed-id={crop.id}
                    class={
                      isSelected
                        ? 'hh-dock-card hh-dock-card--seed is-selected'
                        : !layerMatch
                          ? 'hh-dock-card hh-dock-card--seed is-other-layer'
                          : 'hh-dock-card hh-dock-card--seed'
                    }
                  >
                    <button
                      type="button"
                      class="hh-dock-card-main"
                      title={`${crop.label}: ${crop.description}`}
                      aria-label={`${crop.label}, ${count} seeds`}
                      onClick={() => {
                        callbacks.onUiClick();
                        if (count === 0 && canBuy) {
                          callbacks.onDispatch({ type: 'BUY_SEED', cropId: crop.id, count: 1 });
                        }
                        store.selectSeed(crop.id);
                        callbacks.onDispatch({ type: 'SELECT_SEED', cropId: crop.id });
                      }}
                    >
                      <span class="hh-dock-card-top">
                        <span class="hh-dock-slot-num hh-num">{idx + 1}</span>
                        {crop.layer === 1 ? (
                          <span class="hh-cavern-pill">Cave</span>
                        ) : crop.minElevation ? (
                          <span class="hh-bridge-pill">High</span>
                        ) : null}
                      </span>
                      <span class="hh-dock-card-body">
                        <CropIcon cropId={crop.id} size={18} />
                        <span class="hh-dock-card-name">{shortName}</span>
                      </span>
                    </button>
                    <div class="hh-dock-seed-foot">
                      <span class="hh-dock-card-meta hh-num">×{count}</span>
                      <button
                        type="button"
                        class="hh-dock-buy-btn hh-num"
                        disabled={!canBuy}
                        title={`Buy 1 ${crop.label} seed for ${crop.seedCostEmbers} Embers`}
                        aria-label={`Buy 1 ${crop.label} seed for ${crop.seedCostEmbers} Embers`}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          callbacks.onUiClick();
                          callbacks.onDispatch({ type: 'BUY_SEED', cropId: crop.id, count: 1 });
                        }}
                      >
                        +{crop.seedCostEmbers}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div class="hh-dock-cards">
              {/* When in Cavern Layer, surface Cavern-valid structures right at the front */}
              {cavernExtraUnlocked.map((def) => {
                const isSelected = selectedBuildId === def.id;
                const affordable = canAffordCost(wallet, def.cost);
                const costs = buildCostChips(def.cost, wallet, content);
                return (
                  <button
                    key={`cavern-${def.id}`}
                    type="button"
                    data-build-id={def.id}
                    class={
                      isSelected
                        ? 'hh-dock-card hh-dock-card--build is-selected is-cavern-card'
                        : !affordable
                          ? 'hh-dock-card hh-dock-card--build is-unaffordable is-cavern-card'
                          : 'hh-dock-card hh-dock-card--build is-cavern-card'
                    }
                    title={`${def.label} (Cavern Ready) — ${def.description}`}
                    onClick={() => {
                      callbacks.onUiClick();
                      store.selectBuild(isSelected ? null : def.id);
                    }}
                  >
                    <span class="hh-dock-card-top has-badge">
                      <span class="hh-cavern-pill">Cave</span>
                    </span>
                    <BuildingIcon defId={def.id} size={18} />
                    <span class="hh-dock-card-name">{def.shortLabel}</span>
                    <span class="hh-dock-costs">
                      {costs.slice(0, 3).map((c) => (
                        <span
                          key={c.resourceId}
                          class={c.enough ? 'hh-cost-ok hh-num' : 'hh-cost-missing hh-num'}
                        >
                          <ResourceIcon resourceId={c.resourceId} size={12} />
                          {c.amount}
                        </span>
                      ))}
                    </span>
                  </button>
                );
              })}

              {/* Unlocked Items Strictly First */}
              {unlockedBuildings.map((def, idx) => {
                const isSelected = selectedBuildId === def.id;
                const affordable = canAffordCost(wallet, def.cost);
                const layerMatch = isBuildingValidForLayer(def, activeLayer);
                const costs = buildCostChips(def.cost, wallet, content);
                return (
                  <button
                    key={def.id}
                    type="button"
                    data-build-id={def.id}
                    data-unlocked="true"
                    class={
                      isSelected
                        ? 'hh-dock-card hh-dock-card--build is-selected'
                        : !layerMatch
                          ? 'hh-dock-card hh-dock-card--build is-other-layer'
                          : !affordable
                            ? 'hh-dock-card hh-dock-card--build is-unaffordable'
                            : 'hh-dock-card hh-dock-card--build'
                    }
                    title={`${def.label}: ${def.description}`}
                    onClick={() => {
                      callbacks.onUiClick();
                      store.selectBuild(isSelected ? null : def.id);
                    }}
                  >
                    <span
                      class={
                        def.layer === 1 || def.isBridge
                          ? 'hh-dock-card-top has-badge'
                          : 'hh-dock-card-top'
                      }
                    >
                      <span class="hh-dock-slot-num hh-num">{idx + 1}</span>
                      {def.layer === 1 && <span class="hh-cavern-pill">Cave</span>}
                      {def.isBridge && <span class="hh-bridge-pill">Bridge</span>}
                    </span>
                    <BuildingIcon defId={def.id} size={18} />
                    <span class="hh-dock-card-name">{def.shortLabel}</span>
                    <span class="hh-dock-costs">
                      {costs.slice(0, 3).map((c) => (
                        <span
                          key={c.resourceId}
                          class={c.enough ? 'hh-cost-ok hh-num' : 'hh-cost-missing hh-num'}
                        >
                          <ResourceIcon resourceId={c.resourceId} size={12} />
                          {c.amount}
                        </span>
                      ))}
                    </span>
                  </button>
                );
              })}

              {/* Clean Divider before Inspect-Only Locked Higher-Tier Structures */}
              {lockedBuildings.length > 0 && (
                <div class="hh-dock-divider" aria-label="Locked Higher-Tier Structures">
                  <Lock size={13} />
                  <span>Locked</span>
                </div>
              )}

              {lockedBuildings.map((def) => (
                <button
                  key={def.id}
                  type="button"
                  data-build-id={def.id}
                  data-locked="true"
                  class={
                    lockedTip?.defId === def.id
                      ? 'hh-dock-card hh-dock-card--build is-locked is-inspecting'
                      : 'hh-dock-card hh-dock-card--build is-locked'
                  }
                  aria-label={`${def.label} — Locked until Tier ${def.unlockTier} (inspect only)`}
                  title={`${def.label} — Unlocks at Tier ${def.unlockTier} (Click to inspect)`}
                  onClick={() => handleLockedClick(def)}
                >
                  <span class="hh-dock-card-top has-badge">
                    <span class="hh-lock-badge hh-num">
                      <Lock size={11} />T{def.unlockTier}
                    </span>
                  </span>
                  <BuildingIcon defId={def.id} size={18} />
                  <span class="hh-dock-card-name">{def.shortLabel}</span>
                  <span class="hh-dock-locked-sub">Tier {def.unlockTier}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
