import type { JSX, RefObject } from 'preact';
import { useRef } from 'preact/hooks';
import { formatClockHour } from '../../core/clock.ts';
import type { RecipeId, ResourceId, SimSpeed } from '../../core/types.ts';
import type { DrawerKind, MinimapMode } from '../../platform/types.ts';
import { useHud } from '../context.ts';
import { useFloatingPopover } from '../hooks/useFloatingPopover.ts';
import { useFocusTrap } from '../hooks/useFocusTrap.ts';
import {
  Bell,
  BookOpen,
  Camera,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Flame,
  Heart,
  Home,
  LanternIcon,
  LayerIcon,
  MapIcon,
  Moon,
  MoonModifierIcon,
  Music,
  Pause,
  PawPrint,
  Play,
  ResourceIcon,
  RotateCcw,
  RotateCw,
  Settings,
  Sliders,
  Sparkles,
  StarPips,
  Sun,
  Users,
  X,
  ZoomIn,
  ZoomOut,
} from '../icons/GameIcons.tsx';
import { getDuskBellUiState } from '../store.ts';
import { OnboardingPill } from './Overlays.tsx';
import { WeatherDial } from './WeatherDial.tsx';

const COMPASS_SHORT: Readonly<Record<string, string>> = {
  north: 'N',
  northeast: 'NE',
  east: 'E',
  southeast: 'SE',
  south: 'S',
  southwest: 'SW',
  west: 'W',
  northwest: 'NW',
};

const MINIMAP_MODES: readonly { id: MinimapMode; label: string; title: string }[] = [
  { id: 'biomes', label: 'Bio', title: 'Biomes & Terrain Overlay' },
  { id: 'fog', label: 'Fog', title: 'Miasma & Fog Overlay' },
  { id: 'town', label: 'Town', title: 'Town Structures Overlay' },
  { id: 'waves', label: 'Wave', title: 'Night Wave Sectors Overlay' },
  { id: 'caverns', label: 'Cave', title: 'Subterranean Caverns Overlay' },
  { id: 'chemistry', label: 'Chem', title: 'World Chemistry (Fire, Ice, Ash & Aroma) Overlay' },
];

export interface TopBarProps {
  readonly minimapCanvasRef: RefObject<HTMLCanvasElement | null>;
}

/**
 * Isolated Resource Bar with `@floating-ui/dom` + `focus-trap` Pantry Popover.
 * Never re-renders on pointer hover or 60 Hz clock fractions!
 */
function ResourceBar(): JSX.Element {
  const { content, store, callbacks } = useHud();
  const wallet = store.walletSignal.value;
  const pantryOpen = store.pantryOpenSignal.value;
  const metrics = store.viewportMetricsSignal.value;
  const primaryResources = content.resources.all().filter((r) => r.hudPrimary);

  const resBarRef = useRef<HTMLDivElement>(null);
  const pantryPopoverRef = useRef<HTMLDivElement>(null);

  useFloatingPopover({
    open: pantryOpen,
    anchorRef: resBarRef,
    floatingRef: pantryPopoverRef,
    placement: 'bottom',
    offsetPx: 8,
    segments: metrics.segments,
  });

  useFocusTrap({
    active: pantryOpen,
    containerRef: pantryPopoverRef,
    onDeactivate: () => store.setPantryOpen(false),
    allowOutsideClick: true,
    escapeDeactivates: true,
    returnFocusOnDeactivate: true,
  });

  const stopBackdrop = (ev: Event): void => {
    ev.stopPropagation();
    ev.preventDefault();
    store.setPantryOpen(false);
  };

  const cropDefs = content.resources.all().filter((r) => r.category === 'crop');
  const specialDefs = content.resources
    .all()
    .filter((r) => r.category === 'ingredient' || r.category === 'crafted');

  return (
    <div class="hh-top-center">
      <div
        ref={resBarRef}
        class="hh-res-bar hh-pod hh-interactive"
        role="region"
        aria-label="Town Resources"
      >
        {primaryResources.map((rDef) => {
          const val = Math.floor(wallet[rDef.id as ResourceId] ?? 0);
          const isProvisions = rDef.id === 'provisions';
          if (isProvisions) {
            return (
              <button
                key={rDef.id}
                type="button"
                class={
                  pantryOpen
                    ? 'hh-res-pill hh-res-pill--desktop is-interactive is-open'
                    : 'hh-res-pill hh-res-pill--desktop is-interactive'
                }
                aria-expanded={pantryOpen}
                aria-haspopup="dialog"
                title="Open Pantry & Harvested Goods"
                onClick={(ev) => {
                  ev.stopPropagation();
                  callbacks.onUiClick();
                  store.setPantryOpen(!pantryOpen);
                }}
              >
                <ResourceIcon resourceId={rDef.id} size={15} />
                <span class="hh-res-val hh-num">{val}</span>
                <ChevronDown size={13} class="hh-res-caret" />
              </button>
            );
          }
          return (
            <div
              key={rDef.id}
              class="hh-res-pill hh-res-pill--desktop"
              role="group"
              title={`${rDef.label}: ${rDef.description}`}
              aria-label={`${rDef.label}: ${val}`}
            >
              <ResourceIcon resourceId={rDef.id} size={15} />
              <span class="hh-res-val hh-num">{val}</span>
            </div>
          );
        })}

        {/* Compact Pantry Pill (used smoothly across 320px–1080px container widths!) */}
        <button
          type="button"
          class={
            pantryOpen
              ? 'hh-res-pill hh-res-pill--compact is-interactive is-open'
              : 'hh-res-pill hh-res-pill--compact is-interactive'
          }
          data-testid="compact-pantry-btn"
          aria-expanded={pantryOpen}
          aria-haspopup="dialog"
          aria-label={`Resources: Timber ${Math.floor(wallet.timber ?? 0)}, Embers ${Math.floor(wallet.embers ?? 0)}, Food ${Math.floor(wallet.provisions ?? 0)}. Open Pantry`}
          title="Open Stockpile & Pantry"
          onClick={(ev) => {
            ev.stopPropagation();
            callbacks.onUiClick();
            store.setPantryOpen(!pantryOpen);
          }}
        >
          <span class="hh-res-compact-pair hh-num">
            <ResourceIcon resourceId="timber" size={14} />
            {Math.floor(wallet.timber ?? 0)}
          </span>
          <span class="hh-res-compact-pair hh-num">
            <ResourceIcon resourceId="embers" size={14} />
            {Math.floor(wallet.embers ?? 0)}
          </span>
          <span class="hh-res-compact-pair hh-res-compact-pair--wide hh-num">
            <ResourceIcon resourceId="provisions" size={14} />
            {Math.floor(wallet.provisions ?? 0)}
          </span>
          <ChevronDown size={12} class="hh-res-caret" />
        </button>
      </div>

      {pantryOpen && (
        <>
          <div
            class="hh-popover-backdrop"
            data-testid="pantry-backdrop"
            onPointerDown={stopBackdrop}
            onClick={stopBackdrop}
          />
          <div
            ref={pantryPopoverRef}
            tabIndex={-1}
            class="hh-popover hh-pantry-popover hh-interactive"
            role="dialog"
            aria-label="Town Pantry & Crafted Goods"
            data-focus-scope="popover"
            onPointerDown={(ev) => ev.stopPropagation()}
            onClick={(ev) => ev.stopPropagation()}
          >
            <div class="hh-popover-head">
              <span class="hh-popover-title">Town Pantry &amp; Brews</span>
              <button
                type="button"
                class="hh-icon-btn hh-icon-btn--sm"
                aria-label="Close Pantry"
                onClick={() => {
                  callbacks.onUiClick();
                  store.setPantryOpen(false);
                }}
              >
                <X size={15} />
              </button>
            </div>

            <div class="hh-pantry-section-label">Stockpile &amp; Materials</div>
            <div class="hh-pantry-materials" data-testid="pantry-materials">
              {primaryResources.map((rDef) => {
                const count = Math.floor(wallet[rDef.id] ?? 0);
                return (
                  <div key={rDef.id} class="hh-pantry-mat-chip" title={rDef.label}>
                    <ResourceIcon resourceId={rDef.id} size={14} />
                    <span class="hh-pantry-mat-label">{rDef.shortLabel}</span>
                    <strong class="hh-num">{count}</strong>
                  </div>
                );
              })}
            </div>

            <div class="hh-pantry-section-label">Harvested Crops</div>
            <div class="hh-pantry-grid">
              {cropDefs.map((rDef) => {
                const count = Math.floor(wallet[rDef.id] ?? 0);
                return (
                  <div key={rDef.id} class={count > 0 ? 'hh-pantry-item' : 'hh-pantry-item is-zero'}>
                    <ResourceIcon resourceId={rDef.id} size={16} />
                    <span class="hh-pantry-name">{rDef.shortLabel}</span>
                    <strong class="hh-num">{count}</strong>
                  </div>
                );
              })}
            </div>

            <div class="hh-pantry-section-label">Ingredients &amp; Crafted</div>
            <div class="hh-pantry-grid">
              {specialDefs.map((rDef) => {
                const count = Math.floor(wallet[rDef.id] ?? 0);
                const recipe = content.recipes.tryGet(rDef.id);
                const usable =
                  recipe !== undefined &&
                  count > 0 &&
                  (recipe.warmthDelta > 0 ||
                    recipe.moraleDelta > 0 ||
                    recipe.clearsSpooked ||
                    recipe.overbrightNights > 0 ||
                    recipe.triggersFestival);
                return (
                  <div key={rDef.id} class={count > 0 ? 'hh-pantry-item' : 'hh-pantry-item is-zero'}>
                    <ResourceIcon resourceId={rDef.id} size={16} />
                    <span class="hh-pantry-name">{rDef.shortLabel}</span>
                    <strong class="hh-num">{count}</strong>
                    {usable && (
                      <button
                        type="button"
                        class="hh-btn hh-btn--primary hh-btn--xs"
                        onClick={() => {
                          callbacks.onUiClick();
                          callbacks.onDispatch({
                            type: 'USE_ITEM',
                            recipeId: rDef.id as RecipeId,
                          });
                        }}
                      >
                        Use
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Unified Top-Left Storybook Pod + Secondary Town Status Strip (including Active Emergent Event & Brushfire Alert!).
 */
function TopLeftCluster(): JSX.Element {
  const { content, store, callbacks } = useHud();
  const time = store.timeSignal.value;
  const cabin = store.cabinVitalsSignal.value;
  const status = store.townStatusSignal.value;
  const layerWorld = store.layerWorldSignal.value;
  const onboarding = store.onboardingSignal.value;
  const wavePinned = store.wavePreviewPinnedSignal.value;
  const mobileExpanded = store.mobileStatusExpandedSignal.value;
  const activeEvent = store.activeEventSignal.value;
  const chem = store.chemistryStatsSignal.value;

  const duskUi = getDuskBellUiState({
    phase: time.phase,
    peacefulMode: time.peacefulMode,
    clockHour: time.clockHour,
    onboarding,
  });

  const hpPct = cabin.maxHp > 0 ? Math.max(0, Math.min(100, (cabin.hp / cabin.maxHp) * 100)) : 0;
  const warmthPct = Math.round(cabin.warmth);

  const cycleSpeed = (): void => {
    callbacks.onUiClick();
    const next: SimSpeed = time.speed === 1 ? 2 : time.speed === 2 ? 3 : 1;
    callbacks.onDispatch({ type: 'SET_TIME_CONTROL', speed: next });
  };

  const togglePause = (): void => {
    callbacks.onUiClick();
    callbacks.onDispatch({ type: 'SET_TIME_CONTROL', paused: !time.paused });
  };

  const toggleLayer = (): void => {
    callbacks.onUiClick();
    const nextLayer = layerWorld.activeLayer === 0 ? 1 : 0;
    if (callbacks.onToggleLayer) {
      callbacks.onToggleLayer(nextLayer);
    } else {
      callbacks.onDispatch({ type: 'SET_ACTIVE_LAYER', layer: nextLayer });
    }
  };

  const waveDirections = status.waveForecast
    ? Array.from(
        new Set(status.waveForecast.sectors.map((s) => COMPASS_SHORT[s.direction] ?? s.direction)),
      ).join('/')
    : '';
  const showWaveChip =
    status.waveForecast !== null &&
    !time.peacefulMode &&
    status.waveForecast.totalEnemies > 0 &&
    (time.phase === 'day' || time.phase === 'dusk');

  return (
    <div class="hh-top-left">
      <div
        class="hh-unified-bar hh-pod hh-topbar-glass hh-interactive"
        role="region"
        aria-label="Time, Weather, Hearth and Layer"
      >
        <div
          class={time.paused ? 'hh-clock-readout is-paused' : 'hh-clock-readout'}
          title={`Day ${time.day} · ${formatClockHour(time.clockHour)} (${time.phase})`}
        >
          <span class="hh-clock-day hh-num">
            <span class="hh-clock-day-word">Day </span>
            <span class="hh-clock-day-short">D</span>
            {time.day}
          </span>
          <span class="hh-clock-sep" aria-hidden="true">·</span>
          <span class="hh-clock-time hh-num">{formatClockHour(time.clockHour)}</span>
          {time.paused && <span class="hh-paused-badge">PAUSED</span>}
        </div>

        <div class="hh-bar-divider" aria-hidden="true" />

        <WeatherDial />

        <div class="hh-bar-divider" aria-hidden="true" />

        <div class="hh-time-controls">
          <button
            type="button"
            class={time.paused ? 'hh-ctrl-btn is-paused' : 'hh-ctrl-btn'}
            aria-label={time.paused ? 'Resume Simulation' : 'Pause Simulation'}
            title={time.paused ? 'Resume [Space]' : 'Pause [Space]'}
            onClick={togglePause}
          >
            {time.paused ? <Play size={15} /> : <Pause size={15} />}
          </button>

          <button
            type="button"
            class="hh-ctrl-btn hh-ctrl-btn--speed hh-num"
            aria-label={`Simulation speed ${time.speed}x. Click to cycle`}
            title="Cycle Speed (1× / 2× / 3×) [F]"
            onClick={cycleSpeed}
          >
            {time.speed}×
          </button>

          <button
            type="button"
            class={duskUi.pulsing ? 'hh-dusk-btn is-pulsing' : 'hh-dusk-btn'}
            disabled={!duskUi.enabled}
            aria-label={`Ring Dusk Lantern Bell (${duskUi.label})`}
            title="Ring Dusk Lantern Bell [N]"
            onClick={() => {
              callbacks.onUiClick();
              callbacks.onDispatch({ type: 'RING_DUSK_BELL' });
            }}
          >
            {duskUi.icon === 'bell' ? (
              <Bell size={14} />
            ) : duskUi.icon === 'moon' ? (
              <Moon size={14} />
            ) : (
              <Sun size={14} />
            )}
            <span class="hh-dusk-label">{duskUi.label}</span>
          </button>
        </div>

        <div class="hh-bar-divider" aria-hidden="true" />

        <button
          type="button"
          class={`hh-hearth-vital is-warmth-${cabin.warmthTier}`}
          data-testid="cabin-vital-pill"
          title="Open Cabin Hearth, Brewing & Shrines [C]"
          aria-label={`Cabin Hearth Tier ${cabin.level}: ${Math.ceil(cabin.hp)} of ${cabin.maxHp} HP, ${warmthPct}% warmth`}
          onClick={() => {
            callbacks.onUiClick();
            store.toggleDrawer('cabin');
          }}
        >
          <span class="hh-vital-hp">
            <Heart size={14} color={hpPct < 45 ? '#ff6b84' : '#76f7df'} />
            <span class="hh-vital-hp-text hh-num">
              {Math.ceil(cabin.hp)}
              <span class="hh-vital-hp-max">/{cabin.maxHp}</span>
            </span>
            <span class="hh-vital-hp-track" aria-hidden="true">
              <span
                class={hpPct < 45 ? 'hh-vital-hp-fill is-danger' : 'hh-vital-hp-fill'}
                style={{ width: `${hpPct.toFixed(0)}%` }}
              />
            </span>
          </span>
          <span class="hh-vital-warmth hh-num">
            <Flame size={14} />
            {warmthPct}%
          </span>
        </button>

        <div class="hh-bar-divider" aria-hidden="true" />

        <button
          type="button"
          class={layerWorld.activeLayer === 1 ? 'hh-layer-btn is-cavern' : 'hh-layer-btn'}
          data-testid="layer-toggle-btn"
          aria-label={
            layerWorld.activeLayer === 1
              ? 'Return to Surface Island'
              : 'Enter Subterranean Caverns'
          }
          title={
            layerWorld.activeLayer === 1
              ? 'Return to Surface Island [V]'
              : `Enter Subterranean Caverns [V] (${layerWorld.discoveredPortalsCount}/${layerWorld.portals.length} portals)`
          }
          onClick={toggleLayer}
        >
          <LayerIcon layer={layerWorld.activeLayer} size={16} />
          <span class="hh-layer-label">{layerWorld.activeLayer === 1 ? 'Cavern' : 'Surface'}</span>
          {layerWorld.portals.length > 0 && (
            <span class="hh-layer-count hh-num">{layerWorld.discoveredPortalsCount}</span>
          )}
        </button>
      </div>

      {/* Compact Secondary Town Status Strip */}
      <div class={mobileExpanded ? 'hh-status-row is-expanded' : 'hh-status-row'}>
        <button
          type="button"
          class="hh-mobile-status-toggle hh-pod hh-interactive"
          aria-expanded={mobileExpanded}
          onClick={() => {
            callbacks.onUiClick();
            store.mobileStatusExpandedSignal.value = !mobileExpanded;
          }}
        >
          <LanternIcon size={14} />
          <span class="hh-num">{Math.round(status.reclaimedPct)}% · T{status.reclamationTier}</span>
          {mobileExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>

        <div class="hh-status-pills">
          <button
            type="button"
            class="hh-status-pill hh-pod hh-interactive"
            title="Town Coziness — Open Town Roster [T]"
            onClick={() => {
              callbacks.onUiClick();
              store.toggleDrawer('town');
            }}
          >
            <LanternIcon size={14} />
            <StarPips count={status.cozinessStars} max={5} size={12} />
            <span class="hh-num">({Math.round(status.cozinessScore)})</span>
          </button>

          <button
            type="button"
            class="hh-status-pill hh-pod hh-interactive"
            title="Island Reclaimed — Open Shrines & Lighthouse [C]"
            onClick={() => {
              callbacks.onUiClick();
              store.setCabinSubTab('shrines');
              store.openDrawer('cabin');
            }}
          >
            <Sparkles size={14} color="#6be7d5" />
            <span class="hh-num">
              {Math.round(status.reclaimedPct)}% · T{status.reclamationTier}
            </span>
          </button>

          {showWaveChip && status.waveForecast && (
            <button
              type="button"
              class={
                wavePinned
                  ? 'hh-status-pill hh-status-pill--wave is-active hh-pod hh-interactive'
                  : 'hh-status-pill hh-status-pill--wave hh-pod hh-interactive'
              }
              title={`Night ${status.waveForecast.nightNumber} Forecast: ${content.moonModifiers[status.waveForecast.moonModifier].label}. Click to toggle coast overlay`}
              onClick={() => {
                callbacks.onUiClick();
                store.setWavePreviewPinned(!wavePinned);
              }}
            >
              <MoonModifierIcon modifier={status.waveForecast.moonModifier} size={14} />
              <span class="hh-num">
                N{status.waveForecast.nightNumber}: {status.waveForecast.totalEnemies}
                {waveDirections ? ` (${waveDirections})` : ''}
              </span>
            </button>
          )}

          {/* Rev 5.0 Active Emergent Town Event Alert Pill */}
          {activeEvent && (
            <button
              type="button"
              class="hh-status-pill hh-status-pill--event hh-pod hh-interactive"
              data-testid="active-event-pill"
              title={`${activeEvent.label}: ${activeEvent.description}`}
              onClick={() => {
                callbacks.onUiClick();
                callbacks.onFocusWorld(activeEvent.focusX, activeEvent.focusY, false);
                if (activeEvent.id === 'wandering_peddler') {
                  store.openDrawer('sandbox');
                }
              }}
            >
              <Music size={14} color="#ffd166" />
              <span>{activeEvent.label}</span>
            </button>
          )}

          {/* Rev 5.0 Active Brushfire Alert Pill */}
          {chem.activeFireCount > 0 && (
            <button
              type="button"
              class="hh-status-pill hh-status-pill--fire hh-pod hh-interactive"
              data-testid="brushfire-alert-pill"
              title="Active brushfire — select Douse Fire or let Rain & Bucket Brigades extinguish it!"
              onClick={() => {
                callbacks.onUiClick();
                store.setDouseToolActive(true);
              }}
            >
              <Flame size={14} color="#ff8e42" />
              <span class="hh-num">
                {chem.activeFireCount} Brushfire{chem.activeFireCount === 1 ? '' : 's'}
              </span>
            </button>
          )}
        </div>
      </div>

      {status.activeBoss && (
        <div class="hh-boss-bar hh-pod" role="status" aria-live="polite">
          <div class="hh-boss-head">
            <span>{status.activeBoss.name}</span>
            <span class="hh-num">
              {Math.ceil(status.activeBoss.hp)} / {status.activeBoss.maxHp}
            </span>
          </div>
          <div class="hh-boss-track">
            <div
              class="hh-boss-fill"
              style={{
                width: `${Math.max(0, Math.min(100, (status.activeBoss.hp / Math.max(1, status.activeBoss.maxHp)) * 100)).toFixed(1)}%`,
              }}
            />
          </div>
        </div>
      )}

      <OnboardingPill />
    </div>
  );
}

/**
 * Top-Right Compact Utility Rail (including Sandbox `[X]`!) + 6-Mode Auto-Hiding Minimap Card.
 */
function TopRightCluster({ minimapCanvasRef }: TopBarProps): JSX.Element {
  const { store, callbacks } = useHud();
  const activeDrawer = store.activeDrawerSignal.value;
  const minimapVisible = store.minimapVisibleSignal.value;
  const minimapMode = store.minimapModeSignal.value;
  const pendingVisitors = store.pendingVisitorsSignal.value;
  const activeEvent = store.activeEventSignal.value;
  const worldMeta = store.worldMetaSignal.value;
  const draggingRef = useRef(false);

  const toggleDrawer = (drawer: Exclude<DrawerKind, 'none'>): void => {
    callbacks.onUiClick();
    store.toggleDrawer(drawer);
  };

  const navigateFromMinimapEvent = (ev: PointerEvent, immediate: boolean): void => {
    const canvas = minimapCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (ev.clientY - rect.top) / rect.height));
    callbacks.onMinimapNavigate(nx * worldMeta.mapSize, ny * worldMeta.mapSize, immediate);
  };

  const handleMinimapTabKeyDown = (ev: KeyboardEvent, idx: number): void => {
    if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return;
    ev.preventDefault();
    const delta = ev.key === 'ArrowRight' ? 1 : -1;
    const next = MINIMAP_MODES[(idx + delta + MINIMAP_MODES.length) % MINIMAP_MODES.length];
    callbacks.onUiClick();
    store.setMinimapMode(next.id);
    callbacks.onMinimapModeChange(next.id);
    const parent = (ev.currentTarget as HTMLElement)?.parentElement;
    parent?.querySelector<HTMLButtonElement>(`[data-minimap-mode="${next.id}"]`)?.focus();
  };

  return (
    <div id="hh-controls-rail" class="hh-top-right">
      <div
        class="hh-util-rail hh-pod hh-interactive"
        role="toolbar"
        aria-label="Town Drawers, Sandbox and Camera Controls"
      >
        <button
          type="button"
          class={activeDrawer === 'town' ? 'hh-util-btn is-active' : 'hh-util-btn'}
          data-drawer-btn="town"
          title="Town Roster, Mind & Wishes [T]"
          aria-label={pendingVisitors.length > 0 ? 'Town Drawer (Pending visitor)' : 'Town Drawer'}
          aria-pressed={activeDrawer === 'town'}
          onClick={() => toggleDrawer('town')}
        >
          <Users size={17} />
          {pendingVisitors.length > 0 && <span class="hh-util-badge" aria-hidden="true" />}
        </button>

        <button
          type="button"
          class={activeDrawer === 'pets' ? 'hh-util-btn is-active' : 'hh-util-btn'}
          data-drawer-btn="pets"
          title="Magical Companions [P]"
          aria-label="Pets Drawer"
          aria-pressed={activeDrawer === 'pets'}
          onClick={() => toggleDrawer('pets')}
        >
          <PawPrint size={17} />
        </button>

        <button
          type="button"
          class={activeDrawer === 'sandbox' ? 'hh-util-btn is-active' : 'hh-util-btn'}
          data-drawer-btn="sandbox"
          title="Sandbox Rules, Events & Wildlife Trust [X]"
          aria-label={activeEvent ? 'Sandbox Drawer (Active island event)' : 'Sandbox Drawer'}
          aria-pressed={activeDrawer === 'sandbox'}
          onClick={() => toggleDrawer('sandbox')}
        >
          <Sliders size={17} />
          {activeEvent && <span class="hh-util-badge" aria-hidden="true" />}
        </button>

        <button
          type="button"
          class={
            activeDrawer === 'cabin'
              ? 'hh-util-btn hh-util-btn--hide-compact is-active'
              : 'hh-util-btn hh-util-btn--hide-compact'
          }
          data-drawer-btn="cabin"
          title="Cabin Hearth, Brewing & Shrines [C]"
          aria-label="Cabin Drawer"
          aria-pressed={activeDrawer === 'cabin'}
          onClick={() => toggleDrawer('cabin')}
        >
          <Home size={17} />
        </button>

        <button
          type="button"
          class={activeDrawer === 'guide' ? 'hh-util-btn is-active' : 'hh-util-btn'}
          data-drawer-btn="guide"
          title="Field Guide & Almanac [H] / [G]"
          aria-label="Field Guide Drawer"
          aria-pressed={activeDrawer === 'guide'}
          onClick={() => toggleDrawer('guide')}
        >
          <BookOpen size={17} />
        </button>

        <button
          type="button"
          class={activeDrawer === 'settings' ? 'hh-util-btn is-active' : 'hh-util-btn'}
          data-drawer-btn="settings"
          title="Settings, Accessibility & Saves [O]"
          aria-label="Settings Drawer"
          aria-pressed={activeDrawer === 'settings'}
          onClick={() => toggleDrawer('settings')}
        >
          <Settings size={17} />
        </button>

        <button
          type="button"
          class={
            minimapVisible
              ? 'hh-util-btn hh-util-btn--hide-portrait is-active'
              : 'hh-util-btn hh-util-btn--hide-portrait'
          }
          data-testid="minimap-toggle-btn"
          title="Toggle Minimap [M]"
          aria-label="Toggle Minimap"
          aria-pressed={minimapVisible}
          onClick={() => {
            callbacks.onUiClick();
            if (activeDrawer !== 'none') {
              store.closeDrawers();
              store.toggleMinimap(true);
            } else {
              store.toggleMinimap();
            }
          }}
        >
          <MapIcon size={17} />
        </button>

        <button
          type="button"
          class="hh-util-btn hh-util-btn--desktop-only"
          title="Photo Mode (Hide HUD)"
          aria-label="Photo Mode"
          onClick={() => {
            callbacks.onUiClick();
            store.setPhotoMode(true);
            callbacks.onUpdatePrefs({ hudOpacity: 'photo' });
          }}
        >
          <Camera size={17} />
        </button>

        <div class="hh-bar-divider hh-util-btn--camera-extra" aria-hidden="true" />

        <button
          type="button"
          class="hh-util-btn hh-util-btn--camera-extra"
          title="Orbit Camera Left [Q]"
          aria-label="Orbit Camera Left"
          onClick={() => {
            callbacks.onUiClick();
            callbacks.onOrbitStep?.(-1);
          }}
        >
          <RotateCcw size={16} />
        </button>

        <button
          type="button"
          class="hh-util-btn hh-util-btn--camera-extra"
          title="Orbit Camera Right [E]"
          aria-label="Orbit Camera Right"
          onClick={() => {
            callbacks.onUiClick();
            callbacks.onOrbitStep?.(1);
          }}
        >
          <RotateCw size={16} />
        </button>

        <button
          type="button"
          class="hh-util-btn hh-util-btn--camera-extra"
          title="Zoom In [+]"
          aria-label="Zoom In"
          onClick={() => {
            callbacks.onUiClick();
            callbacks.onZoomStep(1);
          }}
        >
          <ZoomIn size={16} />
        </button>

        <button
          type="button"
          class="hh-util-btn hh-util-btn--camera-extra"
          title="Zoom Out [-]"
          aria-label="Zoom Out"
          onClick={() => {
            callbacks.onUiClick();
            callbacks.onZoomStep(-1);
          }}
        >
          <ZoomOut size={16} />
        </button>

        <button
          type="button"
          class="hh-util-btn"
          data-testid="camera-home-btn"
          title="Center Camera on Cabin [R]"
          aria-label="Center Camera on Cabin [R]"
          onClick={() => {
            callbacks.onUiClick();
            callbacks.onResetCamera();
          }}
        >
          <Crosshair size={16} />
        </button>
      </div>

      {/* 6-Mode Auto-Hiding Minimap Card (Canvas stays stably mounted!) */}
      <div
        class={minimapVisible ? 'hh-minimap-card hh-pod hh-interactive' : 'hh-minimap-card hh-pod is-hidden'}
        data-testid="minimap-card"
        aria-hidden={!minimapVisible}
      >
        <div class="hh-minimap-modes" role="tablist" aria-label="Minimap Overlay Mode">
          {MINIMAP_MODES.map((m, idx) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={minimapMode === m.id}
              tabIndex={minimapMode === m.id ? 0 : -1}
              title={m.title}
              aria-label={m.title}
              data-minimap-mode={m.id}
              class={minimapMode === m.id ? 'hh-minimap-mode-btn is-active' : 'hh-minimap-mode-btn'}
              onKeyDown={(ev) => handleMinimapTabKeyDown(ev, idx)}
              onClick={() => {
                callbacks.onUiClick();
                store.setMinimapMode(m.id);
                callbacks.onMinimapModeChange(m.id);
              }}
            >
              {m.label}
            </button>
          ))}
        </div>
        <canvas
          ref={minimapCanvasRef}
          width={184}
          height={184}
          class="hh-minimap-canvas"
          role="img"
          aria-label={`Island Minimap (${minimapMode} mode) — click or drag to move camera`}
          onPointerDown={(ev) => {
            ev.stopPropagation();
            draggingRef.current = true;
            try {
              (ev.currentTarget as HTMLCanvasElement).setPointerCapture(ev.pointerId);
            } catch {
              // ignore synthetic events
            }
            navigateFromMinimapEvent(ev, false);
          }}
          onPointerMove={(ev) => {
            if (!draggingRef.current) return;
            ev.stopPropagation();
            navigateFromMinimapEvent(ev, true);
          }}
          onPointerUp={(ev) => {
            draggingRef.current = false;
            try {
              (ev.currentTarget as HTMLCanvasElement).releasePointerCapture(ev.pointerId);
            } catch {
              // ignore
            }
          }}
          onPointerCancel={() => {
            draggingRef.current = false;
          }}
        />
      </div>
    </div>
  );
}

export function TopBar({ minimapCanvasRef }: TopBarProps): JSX.Element {
  return (
    <header class="hh-topbar" role="banner" data-testid="top-bar">
      <TopLeftCluster />
      <ResourceBar />
      <TopRightCluster minimapCanvasRef={minimapCanvasRef} />
    </header>
  );
}
