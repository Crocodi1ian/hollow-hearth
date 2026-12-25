import type { JSX } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import type { BuildingDef } from '../../content/buildings.ts';
import type {
  BuildingCategory,
  GrovePlantKind,
  WildlifeOfferingResourceId,
  WorldLayer,
} from '../../core/types.ts';
import { useHud } from '../context.ts';
import { useFloatingPopover } from '../hooks/useFloatingPopover.ts';
import {
  BuildingCategoryIcon,
  BuildingIcon,
  CropIcon,
  Droplets,
  Flame,
  Gift,
  Lock,
  ResourceIcon,
  Sparkles,
  TerraformToolIcon,
  X,
} from '../icons/GameIcons.tsx';
import { buildCostChips, canAffordCost } from '../store.ts';

type DockTabId = 'tend' | 'terraform' | Exclude<BuildingCategory, 'civic'>;

const DOCK_TABS: readonly {
  readonly id: DockTabId;
  readonly label: string;
  readonly shortLabel: string;
  readonly hint?: string;
}[] = [
  { id: 'tend', label: 'Tend', shortLabel: 'Tend' },
  { id: 'terraform', label: 'Sculpt & Grove', shortLabel: 'Sculpt', hint: 'L' },
  { id: 'homes', label: 'Homes', shortLabel: 'Homes' },
  { id: 'workplaces', label: 'Workplaces', shortLabel: 'Work' },
  { id: 'defense_fog', label: 'Defense & Ward', shortLabel: 'Ward' },
  { id: 'decor', label: 'Decor & Bridges', shortLabel: 'Decor' },
];

const GROVE_OPTIONS: readonly { readonly id: GrovePlantKind; readonly label: string }[] = [
  { id: 'autumn_maple', label: 'Crimson Maple' },
  { id: 'pine_tree', label: 'Pine Tree' },
  { id: 'wildflower', label: 'Wildflowers' },
];

const OFFERING_OPTIONS: readonly {
  readonly id: WildlifeOfferingResourceId;
  readonly label: string;
}[] = [
  { id: 'cinder_pumpkin', label: 'Pumpkin' },
  { id: 'wisp_berry', label: 'Wisp Berry' },
  { id: 'cinder_apple', label: 'Cinder Apple' },
];

function isBuildingValidForLayer(def: BuildingDef, layer: WorldLayer): boolean {
  if (def.allowBothLayers) return true;
  return def.layer === layer;
}

/**
 * Tactile 6-Tab Bottom Storybook Dock (`Tend` | `Sculpt & Grove` | `Homes` | `Workplaces` | `Defense & Ward` | `Decor & Bridges`).
 *
 * Rev 5.0 guarantees:
 * - Measures live rendered height via `ResizeObserver` into `store.setDockHeight()` -> `--dock-height`
 *   so Toasts, Sound Captions & Night Threat Pills NEVER collide with the dock at any scale (`85%..160%`).
 * - `@floating-ui/dom` positions locked structure tooltips dynamically (respecting foldable segments!).
 * - WAI-ARIA Left/Right arrow navigation across `role="tablist"`.
 * - Surfaces all 5 Terraforming brushes, Grove species picker, `Leave Offering`, `Douse Fire`,
 *   and all 5 Rev 5.0 Living-World Sandbox Props (`hearth_bonfire`, `wind_chime_post`,
 *   `autumn_birdhouse`, `wishing_lantern_arch`, `stone_stepping_ford`).
 */
export function DockBar(): JSX.Element {
  const { content, store, callbacks } = useHud();
  const mode = store.modeSignal.value;
  const activeLayer = store.activeLayerSignal.value;
  const buildCategory = store.buildCategorySignal.value;
  const selectedBuildId = store.selectedBuildIdSignal.value;
  const selectedSeedId = store.selectedSeedIdSignal.value;
  const selectedTerraform = store.selectedTerraformToolSignal.value;
  const selectedGroveKind = store.selectedGroveKindSignal.value;
  const selectedOffering = store.selectedOfferingResourceSignal.value;
  const douseActive = store.douseToolActiveSignal.value;
  const sandboxRules = store.sandboxRulesSignal.value;
  const chem = store.chemistryStatsSignal.value;
  const wallet = store.walletSignal.value;
  const seeds = store.seedsSignal.value;
  const status = store.townStatusSignal.value;
  const time = store.timeSignal.value;
  const cabin = store.cabinVitalsSignal.value;
  const lockedTip = store.lockedInspectTipSignal.value;
  const metrics = store.viewportMetricsSignal.value;

  const dockWrapRef = useRef<HTMLElement>(null);
  const lockedAnchorRef = useRef<HTMLElement | null>(null);
  const lockedTipRef = useRef<HTMLDivElement>(null);

  // Continuously observe rendered dock height so Toasts & Sound Captions stay strictly above it!
  useEffect(() => {
    const el = dockWrapRef.current;
    if (!el) return;
    const syncHeight = (): void => {
      const rect = el.getBoundingClientRect();
      if (rect.height > 0) {
        store.setDockHeight(rect.height);
      }
    };
    syncHeight();

    const RoCtor = (
      globalThis as unknown as {
        ResizeObserver?: new (
          cb: (entries: ReadonlyArray<{ contentRect: { height: number } }>) => void,
        ) => { observe(t: Element): void; disconnect(): void };
      }
    ).ResizeObserver;
    if (!RoCtor) return;
    const ro = new RoCtor((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.height > 0) {
          store.setDockHeight(entry.contentRect.height);
        }
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [store]);

  useFloatingPopover({
    open: lockedTip !== null,
    anchorRef: lockedAnchorRef,
    floatingRef: lockedTipRef,
    placement: 'top',
    offsetPx: 10,
    segments: metrics.segments,
  });

  const activeTab: DockTabId =
    mode === 'terraform' || mode === 'offering'
      ? 'terraform'
      : mode === 'build'
        ? buildCategory === 'civic'
          ? 'homes'
          : buildCategory
        : 'tend';

  const isFreeBuild = sandboxRules.creativeFreeBuild;

  const categoryBuildings =
    activeTab === 'tend' || activeTab === 'terraform'
      ? []
      : content.buildings.all().filter((b) => b.category === activeTab);

  // Split strictly: Unlocked first (all unlocked when Creative Free-Build is active!), Locked behind divider
  const unlockedBuildings = categoryBuildings
    .filter((b) => isFreeBuild || b.unlockTier <= status.reclamationTier)
    .sort((a, b) => {
      const aLayer = isBuildingValidForLayer(a, activeLayer) ? 0 : 1;
      const bLayer = isBuildingValidForLayer(b, activeLayer) ? 0 : 1;
      if (aLayer !== bLayer) return aLayer - bLayer;
      if (a.unlockTier !== b.unlockTier) return a.unlockTier - b.unlockTier;
      return 0;
    });

  const lockedBuildings = isFreeBuild
    ? []
    : categoryBuildings
        .filter((b) => b.unlockTier > status.reclamationTier)
        .sort((a, b) => a.unlockTier - b.unlockTier);

  const cavernExtraUnlocked =
    activeLayer === 1 && activeTab !== 'tend' && activeTab !== 'terraform'
      ? content.buildings
          .all()
          .filter(
            (b) =>
              (isFreeBuild || b.unlockTier <= status.reclamationTier) &&
              b.category !== activeTab &&
              (b.layer === 1 || b.allowBothLayers) &&
              b.category !== 'civic',
          )
      : [];

  const sortedCrops = [...content.crops.all()].sort((a, b) => {
    const aMatch = a.layer === activeLayer ? 0 : 1;
    const bMatch = b.layer === activeLayer ? 0 : 1;
    return aMatch - bMatch;
  });

  const terraformTools = content.terraformTools.all();
  const showNightSparkStrip =
    time.phase === 'night' && (!time.peacefulMode || status.activeBoss !== null);
  const sparkReady = cabin.sparkCooldownRatio <= 0.01;

  const activateTab = (tabId: DockTabId): void => {
    callbacks.onUiClick();
    if (tabId === 'tend') {
      store.setMode('tend');
    } else if (tabId === 'terraform') {
      if (mode !== 'terraform' && mode !== 'offering') {
        store.selectTerraformTool(selectedTerraform ?? 'raise_hill');
      }
    } else {
      store.setBuildCategory(tabId);
      store.setMode('build');
    }
  };

  const handleTabKeyDown = (ev: KeyboardEvent, idx: number): void => {
    if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return;
    ev.preventDefault();
    const delta = ev.key === 'ArrowRight' ? 1 : -1;
    const nextIdx = (idx + delta + DOCK_TABS.length) % DOCK_TABS.length;
    const nextTab = DOCK_TABS[nextIdx];
    activateTab(nextTab.id);
    const parent = (ev.currentTarget as HTMLElement)?.parentElement;
    parent?.querySelector<HTMLButtonElement>(`[data-dock-tab="${nextTab.id}"]`)?.focus();
  };

  const handleLockedClick = (def: BuildingDef, btnEl: HTMLButtonElement): void => {
    callbacks.onUiClick();
    lockedAnchorRef.current = btnEl;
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
    <nav
      ref={dockWrapRef}
      id="hh-dock-nav"
      class="hh-dock-wrap"
      aria-label="Tending, Sculpting and Building Dock"
      data-testid="dock-bar"
    >
      {/* Inspect-only Locked Structure Popover (Floating UI positioned!) */}
      {lockedTip && (
        <div
          ref={lockedTipRef}
          class="hh-locked-tip hh-pod hh-interactive"
          role="status"
          data-testid="locked-inspect-tip"
        >
          <div class="hh-locked-tip-head">
            <Lock size={14} color="#ffd166" />
            <strong>{lockedTip.label}</strong>
            <span class="hh-tag hh-tag--muted">Tier {lockedTip.unlockTier}</span>
            <button
              type="button"
              class="hh-icon-btn hh-icon-btn--sm"
              aria-label="Close locked structure info"
              onClick={() => store.inspectLockedBuilding(null)}
            >
              <X size={14} />
            </button>
          </div>
          <p class="hh-locked-tip-body">{lockedTip.reason}</p>
        </div>
      )}

      {/* Contextual Sub-Options Strip for Plant Grove / Wildlife Offerings */}
      {activeTab === 'terraform' && selectedTerraform === 'plant_grove' && (
        <div class="hh-dock-substrip hh-pod hh-interactive" data-testid="grove-species-picker">
          <span class="hh-dock-substrip-label">Grove Species:</span>
          {GROVE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              data-grove-kind={opt.id}
              class={selectedGroveKind === opt.id ? 'hh-mini-pill is-active' : 'hh-mini-pill'}
              onClick={() => {
                callbacks.onUiClick();
                store.selectGroveKind(opt.id);
              }}
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}

      {activeTab === 'terraform' && mode === 'offering' && (
        <div class="hh-dock-substrip hh-pod hh-interactive" data-testid="offering-resource-picker">
          <span class="hh-dock-substrip-label">Offering Treat:</span>
          {OFFERING_OPTIONS.map((opt) => {
            const owned = Math.floor(wallet[opt.id] ?? 0);
            return (
              <button
                key={opt.id}
                type="button"
                data-offering-resource={opt.id}
                class={selectedOffering === opt.id ? 'hh-mini-pill is-active' : 'hh-mini-pill'}
                onClick={() => {
                  callbacks.onUiClick();
                  store.selectOfferingResource(opt.id);
                }}
              >
                <ResourceIcon resourceId={opt.id} size={13} />
                <span>{opt.label}</span>
                <span class="hh-num">({isFreeBuild ? '∞' : owned})</span>
              </button>
            );
          })}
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
        <div class="hh-dock-tabs" role="tablist" aria-label="Build and Sculpt Categories">
          {DOCK_TABS.map((tab, idx) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                tabIndex={isActive ? 0 : -1}
                data-dock-tab={tab.id}
                title={tab.hint ? `${tab.label} [${tab.hint}]` : tab.label}
                class={isActive ? 'hh-dock-tab is-active' : 'hh-dock-tab'}
                onKeyDown={(ev) => handleTabKeyDown(ev, idx)}
                onClick={() => activateTab(tab.id)}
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
                const canBuy = isFreeBuild || (wallet.embers ?? 0) >= crop.seedCostEmbers;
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
                        title={
                          isFreeBuild
                            ? `Add 1 free ${crop.label} seed`
                            : `Buy 1 ${crop.label} seed for ${crop.seedCostEmbers} Embers`
                        }
                        aria-label={`Buy 1 ${crop.label} seed`}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          callbacks.onUiClick();
                          callbacks.onDispatch({ type: 'BUY_SEED', cropId: crop.id, count: 1 });
                        }}
                      >
                        {isFreeBuild ? 'Free' : `+${crop.seedCostEmbers}`}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : activeTab === 'terraform' ? (
            <div class="hh-dock-cards" data-testid="sculpt-grove-cards">
              {/* All 5 Real-Time Terraforming Brushes */}
              {terraformTools.map((tool, idx) => {
                const isSelected = mode === 'terraform' && !douseActive && selectedTerraform === tool.id;
                const affordable = isFreeBuild || canAffordCost(wallet, tool.cost);
                const costs = buildCostChips(tool.cost, wallet, content);
                return (
                  <button
                    key={tool.id}
                    type="button"
                    data-terraform-tool={tool.id}
                    class={
                      isSelected
                        ? 'hh-dock-card hh-dock-card--build is-selected'
                        : !affordable
                          ? 'hh-dock-card hh-dock-card--build is-unaffordable'
                          : 'hh-dock-card hh-dock-card--build'
                    }
                    title={`${tool.label}: ${tool.description}`}
                    onClick={() => {
                      callbacks.onUiClick();
                      store.selectTerraformTool(isSelected ? null : tool.id);
                    }}
                  >
                    <span class="hh-dock-card-top">
                      <span class="hh-dock-slot-num hh-num">{idx + 1}</span>
                      {tool.modifiesWater && <span class="hh-bridge-pill">Water</span>}
                    </span>
                    <TerraformToolIcon toolId={tool.id} size={18} />
                    <span class="hh-dock-card-name">{tool.shortLabel}</span>
                    <span class="hh-dock-costs">
                      {isFreeBuild ? (
                        <span class="hh-cost-ok">Free</span>
                      ) : (
                        costs.slice(0, 2).map((c) => (
                          <span
                            key={c.resourceId}
                            class={c.enough ? 'hh-cost-ok hh-num' : 'hh-cost-missing hh-num'}
                          >
                            <ResourceIcon resourceId={c.resourceId} size={12} />
                            {c.amount}
                          </span>
                        ))
                      )}
                    </span>
                  </button>
                );
              })}

              {/* Leave Wildlife Offering Card */}
              <button
                type="button"
                data-sculpt-action="leave_offering"
                class={
                  mode === 'offering'
                    ? 'hh-dock-card hh-dock-card--build is-selected'
                    : 'hh-dock-card hh-dock-card--build'
                }
                title="Leave a cozy food offering on dry ground to attract and befriend wild foxes, deer & crows."
                onClick={() => {
                  callbacks.onUiClick();
                  if (mode === 'offering') {
                    store.selectTerraformTool('raise_hill');
                  } else {
                    store.selectOfferingResource(selectedOffering);
                  }
                }}
              >
                <span class="hh-dock-card-top has-badge">
                  <span class="hh-dock-slot-num hh-num">6</span>
                  <span class="hh-cavern-pill">Fauna</span>
                </span>
                <Gift size={18} color="#ffd166" />
                <span class="hh-dock-card-name">Offering</span>
                <span class="hh-dock-card-meta">Befriend</span>
              </button>

              {/* Douse Brushfire Action Card */}
              <button
                type="button"
                data-sculpt-action="douse_fire"
                class={
                  douseActive
                    ? 'hh-dock-card hh-dock-card--build is-selected'
                    : chem.activeFireCount > 0
                      ? 'hh-dock-card hh-dock-card--build is-cavern-card'
                      : 'hh-dock-card hh-dock-card--build'
                }
                title="Tap any burning brushfire tile to splash water and leave Ash-Enriched Soil (+40% growth)."
                onClick={() => {
                  callbacks.onUiClick();
                  store.setDouseToolActive(!douseActive);
                }}
              >
                <span class="hh-dock-card-top has-badge">
                  <span class="hh-dock-slot-num hh-num">7</span>
                  {chem.activeFireCount > 0 && (
                    <span class="hh-lock-badge hh-num">{chem.activeFireCount}</span>
                  )}
                </span>
                <Droplets size={18} color="#7dc2ff" />
                <span class="hh-dock-card-name">Douse Fire</span>
                <span class="hh-dock-card-meta">Water</span>
              </button>
            </div>
          ) : (
            <div class="hh-dock-cards">
              {/* Cavern-valid structures surfaced first when underground */}
              {cavernExtraUnlocked.map((def) => {
                const isSelected = selectedBuildId === def.id;
                const affordable = isFreeBuild || canAffordCost(wallet, def.cost);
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
                      {isFreeBuild ? (
                        <span class="hh-cost-ok">Free</span>
                      ) : (
                        costs.slice(0, 3).map((c) => (
                          <span
                            key={c.resourceId}
                            class={c.enough ? 'hh-cost-ok hh-num' : 'hh-cost-missing hh-num'}
                          >
                            <ResourceIcon resourceId={c.resourceId} size={12} />
                            {c.amount}
                          </span>
                        ))
                      )}
                    </span>
                  </button>
                );
              })}

              {/* Unlocked Items Strictly First */}
              {unlockedBuildings.map((def, idx) => {
                const isSelected = selectedBuildId === def.id;
                const affordable = isFreeBuild || canAffordCost(wallet, def.cost);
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
                      {def.isBridge && <span class="hh-bridge-pill">Water</span>}
                    </span>
                    <BuildingIcon defId={def.id} size={18} />
                    <span class="hh-dock-card-name">{def.shortLabel}</span>
                    <span class="hh-dock-costs">
                      {isFreeBuild ? (
                        <span class="hh-cost-ok">Free</span>
                      ) : (
                        costs.slice(0, 3).map((c) => (
                          <span
                            key={c.resourceId}
                            class={c.enough ? 'hh-cost-ok hh-num' : 'hh-cost-missing hh-num'}
                          >
                            <ResourceIcon resourceId={c.resourceId} size={12} />
                            {c.amount}
                          </span>
                        ))
                      )}
                    </span>
                  </button>
                );
              })}

              {/* Clean Divider before Inspect-Only Locked Higher-Tier Structures */}
              {lockedBuildings.length > 0 && (
                <div class="hh-dock-divider" role="separator" aria-label="Locked Higher-Tier Structures">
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
                  onClick={(ev) => handleLockedClick(def, ev.currentTarget)}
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
    </nav>
  );
}
