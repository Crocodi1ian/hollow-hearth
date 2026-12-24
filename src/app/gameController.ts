import { SoundEngine } from '../audio/index.ts';
import type { ContentRegistries } from '../content/registry.ts';
import { FixedTimestepDriver } from '../core/clock.ts';
import type { GameCommand } from '../core/commands.ts';
import type { SimEvent } from '../core/events.ts';
import type {
  ActionReason,
  BuildingCategory,
  BuildingId,
  CommandResult,
  SimSpeed,
  WeatherId,
  WorldLayer,
} from '../core/types.ts';
import type { MigratedSourceVersion } from '../persistence/codec.ts';
import type { SaveManager } from '../persistence/saveManager.ts';
import { InputManager, isEditableElement } from '../platform/inputManager.ts';
import type {
  DrawerKind,
  HudActionCallbacks,
  InputAction,
  InteractionMode,
  IPlatformAdapter,
  MinimapMode,
  ProjectedScreenPoint,
  UserPrefs,
  ViewportProfile,
} from '../platform/types.ts';
import {
  createGameRenderer3D,
  evaluateBuildGhostFootprint,
  MinimapRenderer,
  type GameRenderer3D,
  type GameRenderer3DPerfStats,
} from '../render/index.ts';
import type { SimulationEngine } from '../sim/engine.ts';
import type { NewGameOptions, SimState } from '../sim/types.ts';
import {
  mountHud,
  UiSignalStore,
  type EdgeThreatIndicator,
  type InspectorTileContext,
  type MountedHud,
  type WorldCalloutItem,
} from '../ui/index.ts';
import {
  BIOME_INDEX_TO_ID,
  CAVERN_BIOME_INDEX_TO_ID,
  TerrainId,
  TILE_FLAG_TILLED,
} from '../world/types.ts';

export interface HollowHearthDebugApi {
  getPerfStats(): GameRenderer3DPerfStats;
  getPerf(): GameRenderer3DPerfStats;
  getStateSummary(): {
    day: number;
    phase: string;
    clockHour: number;
    paused: boolean;
    speed: SimSpeed;
    worldSeed: string;
    mapSize: number;
    activeLayer: WorldLayer;
    weather: WeatherId;
    discoveredPortalsCount: number;
    totalPortalsCount: number;
    wildlifeCount: number;
    deepheartCleansed: boolean;
    reclaimedPct: number;
    reclamationTier: number;
    lighthouseLit: boolean;
    cozinessScore: number;
    cozinessStars: number;
    cabinLevel: number;
    cabinHp: number;
    cabinWarmth: number;
    wallet: Record<string, number>;
    villagersCount: number;
    petsAdopted: number;
    buildingsCount: number;
    cropsCount: number;
    enemiesCount: number;
    onboardingStep: string;
    showTitle: boolean;
    activeDrawer: DrawerKind;
    mode: InteractionMode;
    viewportTier: string;
    perf: GameRenderer3DPerfStats;
  };
  getEngine(): SimulationEngine;
  getState(): SimState;
  getViewModel(): ReturnType<SimulationEngine['getUiViewModel']>;
  getUiStore(): UiSignalStore;
  getRenderer(): GameRenderer3D;
  getViewportProfile(): ViewportProfile;
  setWeatherOverride(weatherId: WeatherId | null): CommandResult;
  setActiveLayer(layer: WorldLayer, portalId?: number): CommandResult;
  focusPortal(portalId?: number): boolean;
  dispatch(cmd: GameCommand): CommandResult;
  stepTicks(ticks: number): void;
  startNewIsland(options: NewGameOptions): void;
  continueGame(): void;
  openDrawer(drawer: DrawerKind): void;
  closeDrawers(): void;
  setMode(mode: InteractionMode): void;
  selectBuild(defId: BuildingId | null): void;
  focusWorld(wx: number, wy: number, immediate?: boolean): void;
  exportSaveCode(): Promise<string>;
  importSaveCode(code: string): Promise<boolean>;
  resetSave(): Promise<void>;
}

declare global {
  interface Window {
    __HOLLOW_HEARTH__?: HollowHearthDebugApi;
  }
}

export interface GameControllerDeps {
  readonly rootEl: HTMLElement;
  readonly content: ContentRegistries;
  readonly platform: IPlatformAdapter;
  readonly saveManager: SaveManager;
  readonly initialEngine: SimulationEngine;
  readonly hasSavedGame: boolean;
  readonly migratedFrom?: MigratedSourceVersion;
  readonly createEngineForNewGame: (options: NewGameOptions) => SimulationEngine;
  readonly createEngineFromState: (state: SimState) => SimulationEngine;
}

const ORBIT_STEP_RAD = Math.PI / 8;

const FAILURE_TOASTS: Partial<Record<ActionReason, string>> = {
  insufficient_resources: 'Not enough resources for that yet.',
  in_fog: 'Still shrouded in Ancient Miasma — place a Hearth Beacon closer first.',
  too_far_from_haven: 'Place Fog Anchors within 3.5 tiles of your Safe Haven edge.',
  tier_locked: 'Reclaim more of the island to unlock this tier.',
  occupied: 'That tile is already occupied.',
  invalid_terrain: 'Cannot build or plant on that terrain.',
  no_seeds: 'Out of seeds — tap the + button on a seed card to buy more.',
  cooldown: 'Hearth Spark is still recharging.',
  already_done_today: 'Already tended today — check back tomorrow morning.',
  shrine_locked: 'Clear the Ancient Miasma closer to reach this Shrine.',
  lighthouse_requirements_unmet:
    'Reclaim Lighthouse Cape and cleanse all 6 Surface Shrines or reach 80% reclaimed.',
  no_beds: 'No open cottage beds — build or upgrade a Cottage first.',
  no_workplace_slot: 'All job slots at that workplace are filled.',
  max_level: 'Already upgraded to maximum level.',
  cannot_salvage_civic: 'Cabin Hearth and Grand Lighthouse are permanent island landmarks.',
  wrong_layer: 'Switch between Surface and Caverns [V] to build that structure.',
  requires_water: 'Timber Footbridges must be placed on freshwater stream tiles.',
  portal_undiscovered: 'Explore nearer to a cliffside Cave Mouth to discover the caverns first.',
};

function formatNoticeCode(
  code:
    | ActionReason
    | 'lantern_night'
    | 'ferry_arrived'
    | 'legacy_migrated'
    | 'lighthouse_victory'
    | 'cavern_discovered'
    | 'weather_storm_warning',
  param?: string,
): string {
  switch (code) {
    case 'lantern_night':
      return 'Lantern Night! Villagers gather by the Hearth in celebration.';
    case 'ferry_arrived':
      return param
        ? `${param} arrived at the Ferry Pier! Open Town [T] to welcome.`
        : 'A newcomer arrived at the Ferry Pier!';
    case 'legacy_migrated':
      return 'Migrated your previous Homestead cleanly into Hollow Hearth Rev 4.0!';
    case 'lighthouse_victory':
      return 'The Grand Harbor Lighthouse blazes across Hollow Hearth!';
    case 'cavern_discovered':
      return param
        ? `Discovered ${param}! Press [V] to explore subterranean caverns.`
        : 'Discovered a hillside Cave Mouth! Press [V] to enter the caverns.';
    case 'weather_storm_warning':
      return 'Autumn Thunderstorm rolling in — villagers are donning cloaks and taking shelter.';
    default:
      return FAILURE_TOASTS[code] ?? (param ? `${param}` : 'Homestead updated.');
  }
}

function supportsSetTouchActive(
  platform: IPlatformAdapter,
): platform is IPlatformAdapter & { setTouchActive(active: boolean): void } {
  return typeof (platform as { setTouchActive?: unknown }).setTouchActive === 'function';
}

/**
 * Slim Rev 4.0 App-Layer Orchestrator connecting the headless 60 Hz SimulationEngine,
 * Three.js GameRenderer3D, 5-mode MinimapRenderer, modular Web Audio SoundEngine,
 * cached-bounds InputManager, SaveManager (HH4), and Preact 11 + Signals HUD.
 */
export class GameController {
  private readonly content: ContentRegistries;
  private readonly platform: IPlatformAdapter;
  private readonly saveManager: SaveManager;
  private readonly createEngineForNewGame: (options: NewGameOptions) => SimulationEngine;
  private readonly createEngineFromState: (state: SimState) => SimulationEngine;

  private engine: SimulationEngine;
  private prefs: UserPrefs;
  private viewportProfile: ViewportProfile;
  private hasSavedGame: boolean;
  private pendingMigrationNotice?: MigratedSourceVersion;
  private autoPausedUntilFirstAction = false;

  private readonly store: UiSignalStore;
  private readonly soundEngine: SoundEngine;
  private readonly hud: MountedHud;
  private readonly renderer: GameRenderer3D;
  private readonly minimapRenderer: MinimapRenderer;
  private readonly inputManager: InputManager;
  private readonly timestep = new FixedTimestepDriver();

  private readonly projScratch: ProjectedScreenPoint = { sx: 0, sy: 0, visible: false };
  private lastOverlaySyncMs = 0;

  private rafId: number | null = null;
  private lastFrameMs = 0;
  private disposed = false;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private saveChain: Promise<void> = Promise.resolve();
  private saveEpoch = 0;
  private lastDraggedTileKey = '';
  private lastDragAtMs = 0;
  private lastWasCompact = false;
  private lastViewportUnsub: (() => void) | null = null;
  private lastStoreUnsub: (() => void) | null = null;

  private readonly onWindowKeyDown = (ev: KeyboardEvent): void => {
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (isEditableElement(ev.target)) return;
    const ui = this.store.getState();
    if (ui.showTitle || ui.newIslandModalOpen) return;

    // Note: Q / E are 3D Orbital Yaw handled by InputManager! 1..8 select unlocked dock slots.
    if (ev.key >= '1' && ev.key <= '8') {
      const idx = Number(ev.key) - 1;
      this.soundEngine.unlock();
      this.selectDockSlot(idx);
    }
  };

  private readonly onVisibilityChange = (): void => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      void this.flushSaveNow();
    }
  };

  private readonly onPageHide = (): void => {
    void this.flushSaveNow();
  };

  constructor(deps: GameControllerDeps) {
    this.content = deps.content;
    this.platform = deps.platform;
    this.saveManager = deps.saveManager;
    this.engine = deps.initialEngine;
    this.hasSavedGame = deps.hasSavedGame;
    this.pendingMigrationNotice = deps.migratedFrom;
    this.syncAutoPauseForEngine();
    this.createEngineForNewGame = deps.createEngineForNewGame;
    this.createEngineFromState = deps.createEngineFromState;

    this.prefs = this.platform.loadPrefs();
    this.viewportProfile = this.platform.getViewportProfile();
    this.lastWasCompact = this.viewportProfile.isCompact;

    this.store = new UiSignalStore({
      showTitle: true,
      activeLayer: this.engine.getState().activeLayer,
      minimapOpen: !this.viewportProfile.isCompact,
    });

    this.soundEngine = new SoundEngine(this.prefs.audio);
    this.hud = mountHud(deps.rootEl, this.content, this.store, this.createHudCallbacks());
    this.renderer = createGameRenderer3D(this.hud.getGameCanvas(), this.content);
    this.minimapRenderer = new MinimapRenderer(this.hud.getMinimapCanvas(), this.content);
    this.minimapRenderer.setMode(this.store.getState().minimapMode);

    this.inputManager = new InputManager(
      this.hud.getStageElement(),
      {
        onTapWorld: (cx, cy, isTouch) => this.handleTapWorld(cx, cy, isTouch),
        onDragTendWorld: (cx, cy) => this.handleDragTendWorld(cx, cy),
        onHoverWorld: (cx, cy) => this.handleHoverWorld(cx, cy),
        onLeaveWorld: () => this.clearHoverChip(),
        onPanScreen: (dx, dy) => {
          this.lastDraggedTileKey = '';
          this.renderer.getCamera().panByScreenDelta(dx, dy);
        },
        onFlingScreen: (vx, vy) => {
          this.renderer.getCamera().fling(vx, vy);
        },
        onZoomAtScreen: (factor, cx, cy) => {
          const local = this.inputManager.clientToStageLocal(cx, cy);
          this.renderer.getCamera().zoomAtScreenPoint(factor, local.sx, local.sy);
        },
        onOrbitDelta: (delta) => {
          this.renderer.orbitYawBy(delta.yawRad);
        },
        onToggleLayer: () => {
          this.toggleActiveLayer();
        },
        onAction: (action) => this.handleInputAction(action),
        onTouchActiveChange: (active) => {
          if (supportsSetTouchActive(this.platform)) {
            this.platform.setTouchActive(active);
          }
          this.applyCurrentViewport();
        },
        onFirstGestureUnlockAudio: () => {
          this.soundEngine.unlock();
          void this.platform.requestWakeLock();
        },
      },
      {
        trackpadMode: this.prefs.trackpadMode,
      },
    );

    this.syncRendererWorldBounds(true);
    this.renderer.setTitleShowcaseMode(true);
    this.applyCurrentViewport();

    this.lastViewportUnsub = this.platform.onViewportChange((profile) => {
      const enteredCompact = profile.isCompact && !this.lastWasCompact;
      this.lastWasCompact = profile.isCompact;
      this.viewportProfile = profile;
      if (enteredCompact && this.store.getState().minimapOpen) {
        this.store.toggleMinimap(false);
      }
      this.inputManager.invalidateStageRect();
      this.applyCurrentViewport();
    });

    let prevMode = this.store.getState().mode;
    let prevDrawer = this.store.getState().activeDrawer;
    let prevTitle = this.store.getState().showTitle;
    let prevModal = this.store.getState().newIslandModalOpen;
    let prevBuildId = this.store.getState().selectedBuildId;

    this.lastStoreUnsub = this.store.subscribe((state) => {
      this.minimapRenderer.setMode(state.minimapMode);
      if (state.showTitle !== prevTitle) {
        this.renderer.setTitleShowcaseMode(state.showTitle);
      }
      if (state.mode !== 'build') {
        this.lastDraggedTileKey = '';
      }
      if (
        state.mode !== prevMode ||
        state.activeDrawer !== prevDrawer ||
        state.showTitle !== prevTitle ||
        state.newIslandModalOpen !== prevModal ||
        state.selectedBuildId !== prevBuildId
      ) {
        prevMode = state.mode;
        prevDrawer = state.activeDrawer;
        prevTitle = state.showTitle;
        prevModal = state.newIslandModalOpen;
        prevBuildId = state.selectedBuildId;
        this.hud.updateCursorChip(null, 0, 0);
      }
    });

    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this.onWindowKeyDown);
      window.addEventListener('pagehide', this.onPageHide);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }

    // Immediate initial flush so Title Screen & HUD have live stats on frame 0
    this.hud.syncViewModel(this.engine.getUiViewModel(), this.hasSavedGame, true);
  }

  start(): void {
    if (this.disposed || this.rafId !== null) return;
    this.lastFrameMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const tick = (nowMs: number): void => {
      if (this.disposed) return;
      const dt = Math.min(0.1, Math.max(0, (nowMs - this.lastFrameMs) / 1000));
      this.lastFrameMs = nowMs;
      this.frame(dt, nowMs);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  dispose(): void {
    this.disposed = true;
    this.cancelPendingSave(true);
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.lastViewportUnsub?.();
    this.lastViewportUnsub = null;
    this.lastStoreUnsub?.();
    this.lastStoreUnsub = null;

    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this.onWindowKeyDown);
      window.removeEventListener('pagehide', this.onPageHide);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
    }

    this.inputManager.dispose();
    this.renderer.dispose();
    this.soundEngine.dispose();
    this.hud.dispose();
  }

  createDebugApi(): HollowHearthDebugApi {
    return {
      getPerfStats: () => this.renderer.getPerfStats(),
      getPerf: () => this.renderer.getPerfStats(),
      getStateSummary: () => {
        const vm = this.engine.getUiViewModel();
        const st = this.engine.getState();
        const ui = this.store.getState();
        let petsAdopted = 0;
        for (const p of st.pets.values()) {
          if (p.adopted) petsAdopted++;
        }
        return {
          day: vm.day,
          phase: vm.phase,
          clockHour: Number(vm.clockHour.toFixed(2)),
          paused: vm.paused,
          speed: vm.speed,
          worldSeed: vm.worldSeed,
          mapSize: vm.mapSize,
          activeLayer: vm.activeLayer,
          weather: vm.weather.current,
          discoveredPortalsCount: vm.discoveredPortalsCount,
          totalPortalsCount: vm.portals.length,
          wildlifeCount: vm.wildlifeCount,
          deepheartCleansed: vm.deepheartCleansed,
          reclaimedPct: Number(vm.reclaimedPct.toFixed(2)),
          reclamationTier: vm.reclamationTier,
          lighthouseLit: vm.lighthouseLit,
          cozinessScore: vm.cozinessScore,
          cozinessStars: vm.cozinessStars,
          cabinLevel: vm.cabinLevel,
          cabinHp: vm.cabinHp,
          cabinWarmth: Number(vm.cabinWarmth.toFixed(1)),
          wallet: { ...vm.wallet },
          villagersCount: st.villagers.size,
          petsAdopted,
          buildingsCount: st.buildings.size,
          cropsCount: st.crops.size,
          enemiesCount: st.enemies.size,
          onboardingStep: vm.onboarding.step,
          showTitle: ui.showTitle,
          activeDrawer: ui.activeDrawer,
          mode: ui.mode,
          viewportTier: this.viewportProfile.layoutTier,
          perf: this.renderer.getPerfStats(),
        };
      },
      getEngine: () => this.engine,
      getState: () => this.engine.getState(),
      getViewModel: () => this.engine.getUiViewModel(),
      getUiStore: () => this.store,
      getRenderer: () => this.renderer,
      getViewportProfile: () => this.viewportProfile,
      setWeatherOverride: (weatherId) =>
        this.dispatchCommand({ type: 'SET_WEATHER_OVERRIDE', weatherId }),
      setActiveLayer: (layer, portalId) => this.switchLayer(layer, portalId),
      focusPortal: (portalId) => {
        const portals = this.engine.getState().world.portals;
        const target =
          portalId !== undefined ? portals.find((p) => p.id === portalId) : portals[0];
        if (!target) return false;
        if (!target.discovered) {
          this.dispatchCommand({ type: 'DISCOVER_CAVE_PORTAL', portalId: target.id });
        }
        const activeLayer = this.engine.getState().activeLayer;
        const fx = activeLayer === 1 ? target.cavernTx + 0.5 : target.surfaceTx + 0.5;
        const fy = activeLayer === 1 ? target.cavernTy + 0.5 : target.surfaceTy + 0.5;
        this.renderer.getCamera().focusOn(fx, fy);
        return true;
      },
      dispatch: (cmd) => this.dispatchCommand(cmd),
      stepTicks: (ticks) => {
        this.engine.stepFixed(ticks);
        this.drainAndRouteEvents();
        this.hud.syncViewModel(this.engine.getUiViewModel(), this.hasSavedGame, true);
      },
      startNewIsland: (opts) => this.handleNewIsland(opts),
      continueGame: () => this.handleContinueSave(),
      openDrawer: (drawer) => this.store.openDrawer(drawer),
      closeDrawers: () => this.store.closeDrawers(),
      setMode: (mode) => this.store.setMode(mode),
      selectBuild: (defId) => this.store.selectBuild(defId),
      focusWorld: (wx, wy, immediate = false) => {
        if (immediate) this.renderer.getCamera().setCenterImmediate(wx, wy);
        else this.renderer.getCamera().focusOn(wx, wy);
      },
      exportSaveCode: () => this.saveManager.exportCode(this.engine.getState()),
      importSaveCode: (code) => this.handleImportSaveCode(code),
      resetSave: () => this.handleResetSave(),
    };
  }

  private frame(dt: number, nowMs: number): void {
    // 1. Poll W3C Gamepad API smoothly at display refresh rate
    this.inputManager.pollGamepad(dt);

    // 2. Advance fixed 60 Hz simulation when not paused or blocked
    const state = this.engine.getState();
    const simPaused = state.paused || this.store.isBlockingDrawerOpen();
    const alpha = this.timestep.step(dt, simPaused, state.speed, () => {
      this.engine.stepTick();
    });

    // 3. Drain discrete simulation events -> 3D VFX, Audio, Toasts, Haptics, Auto-Saves
    const hadEvents = this.drainAndRouteEvents();

    // 4. Render Three.js 3D Stylized Diorama + 5-Mode Minimap (only when visible)
    const snapshot = this.engine.getSnapshot();
    const overlay = this.store.getOverlayState(
      this.prefs.qualityTier,
      this.prefs.reducedMotion,
      this.prefs.renderQuality,
    );
    this.renderer.render(snapshot, alpha, overlay, dt);

    const camVp = this.renderer.getCamera().getViewport();
    if (this.store.minimapVisibleSignal.peek()) {
      this.minimapRenderer.setMode(this.store.minimapModeSignal.peek());
      this.minimapRenderer.render(snapshot, camVp);
    }

    // 5. Update adaptive Web Audio weather, music, surf & cavern acoustics
    this.soundEngine.updateAmbience(snapshot, dt, camVp.x, camVp.y);

    // 6. 10 Hz batched Preact Signals flush (immediate on discrete events!)
    this.hud.syncViewModel(this.engine.getUiViewModel(), this.hasSavedGame, hadEvents);

    // 7. 10 Hz diegetic 3D world callouts & HUD-safe off-screen threat indicators
    if (nowMs - this.lastOverlaySyncMs >= 100 && !this.store.showTitleSignal.peek()) {
      this.lastOverlaySyncMs = nowMs;
      this.syncProjectedOverlays(state);
    }
  }

  private syncProjectedOverlays(state: SimState): void {
    const vp = this.viewportProfile;
    const margins = this.hud.getHudSafeMargins();
    const callouts: WorldCalloutItem[] = [];
    const activeLayer = state.activeLayer;

    // Discovered Cave Portals -> clickable diegetic 3D callout ("Enter Crystal Cave (V)")
    for (const portal of state.world.portals) {
      if (!portal.discovered || callouts.length >= 6) continue;
      const wx = activeLayer === 1 ? portal.cavernTx + 0.5 : portal.surfaceTx + 0.5;
      const wy = activeLayer === 1 ? portal.cavernTy + 0.5 : portal.surfaceTy + 0.5;
      const wz = state.world.sampleElevation(wx, wy, activeLayer) + 1.9;
      this.renderer.projectWorldToScreen(wx, wy, wz, this.projScratch);
      if (
        this.projScratch.visible &&
        this.projScratch.sx >= margins.left &&
        this.projScratch.sx <= vp.cssWidth - margins.right &&
        this.projScratch.sy >= margins.top &&
        this.projScratch.sy <= vp.cssHeight - margins.bottom
      ) {
        callouts.push({
          id: `portal-${portal.id}`,
          kind: 'portal',
          label: activeLayer === 1 ? 'Exit to Surface (V)' : `Enter ${portal.name} (V)`,
          x: this.projScratch.sx,
          y: this.projScratch.sy,
          wx,
          wy,
          layer: activeLayer,
          portalId: portal.id,
          accent: 'teal',
        });
      }
    }

    // Discovered Uncleansed Shrines on active layer -> diegetic cleanse badge
    for (const sh of state.shrines.values()) {
      if (!sh.discovered || sh.cleansed || sh.layer !== activeLayer || callouts.length >= 10) {
        continue;
      }
      const def = this.content.shrines.get(sh.shrineId);
      if (def.isLighthouseCape) continue;
      const wx = sh.tx + 0.5;
      const wy = sh.ty + 0.5;
      const wz = state.world.sampleElevation(wx, wy, activeLayer) + 2.4;
      this.renderer.projectWorldToScreen(wx, wy, wz, this.projScratch);
      if (
        this.projScratch.visible &&
        this.projScratch.sx >= margins.left &&
        this.projScratch.sx <= vp.cssWidth - margins.right &&
        this.projScratch.sy >= margins.top &&
        this.projScratch.sy <= vp.cssHeight - margins.bottom
      ) {
        callouts.push({
          id: `shrine-${sh.shrineId}`,
          kind: 'shrine',
          label: `Cleanse ${def.label}`,
          x: this.projScratch.sx,
          y: this.projScratch.sy,
          wx,
          wy,
          layer: activeLayer,
          shrineId: sh.shrineId,
          accent: sh.layer === 1 ? 'violet' : 'amber',
        });
      }
    }

    // Active Onboarding World Pointer
    const obPtr = state.cachedOnboardingPointer;
    if (obPtr && (obPtr.layer ?? 0) === activeLayer && callouts.length < 12) {
      const wz = state.world.sampleElevation(obPtr.wx, obPtr.wy, activeLayer) + 1.8;
      this.renderer.projectWorldToScreen(obPtr.wx, obPtr.wy, wz, this.projScratch);
      if (
        this.projScratch.visible &&
        this.projScratch.sx >= margins.left &&
        this.projScratch.sx <= vp.cssWidth - margins.right &&
        this.projScratch.sy >= margins.top &&
        this.projScratch.sy <= vp.cssHeight - margins.bottom
      ) {
        callouts.push({
          id: 'onboarding-ptr',
          kind: 'onboarding',
          label: obPtr.labelKey,
          x: this.projScratch.sx,
          y: this.projScratch.sy,
          wx: obPtr.wx,
          wy: obPtr.wy,
          layer: activeLayer,
          accent: 'amber',
        });
      }
    }

    this.store.setWorldCallouts(callouts);

    // Dynamically Clamped Off-Screen Threat Indicators (ZERO HUD collision!)
    const threats: EdgeThreatIndicator[] = [];
    if (activeLayer === 0 && state.enemies.size > 0) {
      const cx = vp.cssWidth * 0.5;
      const cy = vp.cssHeight * 0.5;
      const minX = margins.left + 64;
      const maxX = Math.max(minX + 20, vp.cssWidth - margins.right - 64);
      const minY = margins.top + 20;
      const maxY = Math.max(minY + 20, vp.cssHeight - margins.bottom - 20);

      let count = 0;
      for (const e of state.enemies.values()) {
        if (count >= 4) break;
        const wz = state.world.sampleElevation(e.x, e.y, 0) + 1.0;
        this.renderer.projectWorldToScreen(e.x, e.y, wz, this.projScratch);
        const onScreen =
          this.projScratch.visible &&
          this.projScratch.sx >= 24 &&
          this.projScratch.sx <= vp.cssWidth - 24 &&
          this.projScratch.sy >= 24 &&
          this.projScratch.sy <= vp.cssHeight - 24;
        if (onScreen) continue;

        const dx = (this.projScratch.visible ? this.projScratch.sx : cx + (e.x - state.world.cabinAnchor.tx) * 20) - cx;
        const dy = (this.projScratch.visible ? this.projScratch.sy : cy + (e.y - state.world.cabinAnchor.ty) * 20) - cy;
        const angleRad = Math.atan2(dy, dx);
        const def = this.content.enemies.get(e.defId);

        const x = Math.max(minX, Math.min(maxX, cx + Math.cos(angleRad) * (vp.cssWidth * 0.45)));
        const y = Math.max(minY, Math.min(maxY, cy + Math.sin(angleRad) * (vp.cssHeight * 0.45)));

        threats.push({
          id: `threat-${e.id}`,
          kind: def.isBoss ? 'boss' : 'enemy',
          label: def.isBoss ? def.label : 'Sea-Fog Foe',
          x,
          y,
          angleRad,
          wx: e.x,
          wy: e.y,
        });
        count++;
      }
    }
    this.store.setThreatIndicators(threats);
  }

  private drainAndRouteEvents(): boolean {
    const events = this.engine.drainFrameEvents();
    if (events.length === 0) return false;

    this.renderer.consumeEvents(events);
    const cam = this.renderer.getCamera();
    const vp = cam.getViewport();
    this.soundEngine.consumeEvents(events, vp.x, cam.getHalfVisibleCols());

    let needsDebouncedSave = false;
    let needsImmediateSave = false;

    for (const ev of events) {
      this.routeUiAndHapticsEvent(ev);
      switch (ev.type) {
        case 'dawn:resolved':
        case 'shrine:cleansed':
        case 'lighthouse:lit':
          needsImmediateSave = true;
          break;
        case 'building:placed':
        case 'building:upgraded':
        case 'building:salvaged':
        case 'cabin:upgraded':
        case 'villager:joined':
        case 'pet:adopted':
        case 'cavern:portalDiscovered':
          needsDebouncedSave = true;
          break;
      }
    }

    if (needsImmediateSave) {
      void this.flushSaveNow();
    } else if (needsDebouncedSave) {
      this.scheduleSave(1400);
    }

    return true;
  }

  private routeUiAndHapticsEvent(ev: SimEvent): void {
    switch (ev.type) {
      case 'notice:feedback': {
        const p = ev.payload as {
          code:
            | ActionReason
            | 'lantern_night'
            | 'ferry_arrived'
            | 'legacy_migrated'
            | 'lighthouse_victory'
            | 'cavern_discovered'
            | 'weather_storm_warning';
          severity: 'info' | 'good' | 'warn';
          param?: string;
        };
        this.hud.showToast(formatNoticeCode(p.code, p.param), p.severity);
        break;
      }
      case 'cavern:layerChanged': {
        const p = ev.payload as {
          layer: WorldLayer;
          portalId?: number;
          focusX: number;
          focusY: number;
        };
        this.store.setActiveLayer(p.layer);
        this.renderer.transitionToLayer(p.layer, { wx: p.focusX, wy: p.focusY });
        break;
      }
      case 'cavern:portalDiscovered': {
        const p = ev.payload as { portalId: number; cavernBiome: string };
        const portal = this.engine.getState().world.portals.find((x) => x.id === p.portalId);
        this.platform.haptics.impact('medium');
        this.hud.showToast(
          `Discovered ${portal?.name ?? 'Cave Mouth'}! Press [V] to explore the caverns.`,
          'good',
        );
        break;
      }
      case 'weather:changed': {
        const p = ev.payload as { next: WeatherId };
        const def = this.content.weathers.get(p.next);
        if (p.next === 'thunderstorm') {
          this.hud.showToast(`${def.label} rolling in — villagers are taking shelter.`, 'warn');
        } else if (p.next === 'autumn_drizzle') {
          this.hud.showToast(`${def.label} — rain is watering outdoor crops!`, 'info');
        } else if (p.next === 'moonlit_frost') {
          this.hud.showToast(`${def.label} settles over highland peaks.`, 'info');
        }
        break;
      }
      case 'shrine:discovered': {
        const p = ev.payload as { shrineId: string };
        const def = this.content.shrines.tryGet(p.shrineId);
        if (def) {
          this.hud.showToast(`Discovered ${def.label} through the mist!`, 'good');
        }
        break;
      }
      case 'shrine:cleansed': {
        const p = ev.payload as { shrineId: string };
        const def = this.content.shrines.tryGet(p.shrineId);
        this.platform.haptics.impact('heavy');
        if (def) {
          this.hud.showToast(`Cleansed ${def.label}! Ancient Miasma recedes.`, 'good');
        }
        break;
      }
      case 'tier:advanced': {
        const p = ev.payload as { newTier: number };
        const tier = this.content.reclamationTiers[p.newTier];
        this.platform.haptics.impact('heavy');
        this.hud.showToast(
          `Island Tier ${p.newTier}: ${tier?.title ?? 'Expanded'}! New structures unlocked.`,
          'good',
        );
        break;
      }
      case 'lighthouse:lit':
        this.platform.haptics.impact('heavy');
        this.hud.showToast(
          'The Grand Harbor Lighthouse blazes! Hollow Hearth is reclaimed shore-to-shore!',
          'good',
        );
        break;
      case 'villager:joined': {
        const p = ev.payload as { name: string; source: string };
        if (p.source !== 'starter') {
          this.platform.haptics.impact('medium');
          this.hud.showToast(`${p.name} joined your autumn township!`, 'good');
        }
        break;
      }
      case 'villager:visitorArrived': {
        const p = ev.payload as { name: string };
        this.hud.showToast(`${p.name} arrived at the Ferry Pier! Open Town [T] to welcome.`, 'info');
        break;
      }
      case 'pet:adopted': {
        const p = ev.payload as { petId: string };
        const pet = this.content.pets.tryGet(p.petId);
        this.platform.haptics.impact('medium');
        if (pet) {
          this.hud.showToast(`Adopted ${pet.name} the ${pet.species}!`, 'good');
        }
        break;
      }
      case 'festival:lanternNight':
        this.hud.showToast('Lantern Night! Villagers gather by the Hearth in celebration.', 'good');
        break;
      case 'building:placed':
      case 'crop:harvested':
      case 'pet:petted':
        this.platform.haptics.impact('light');
        break;
      case 'combat:bossSpawned':
        this.platform.haptics.impact('heavy');
        this.hud.showToast('The Brine Leviathan Herald emerges from the rolling Sea-Fog!', 'warn');
        break;
    }
  }

  private createHudCallbacks(): HudActionCallbacks {
    return {
      onDispatch: (cmd) => {
        this.soundEngine.unlock();
        this.dispatchCommand(cmd);
      },
      onNewIsland: (options) => {
        this.soundEngine.unlock();
        this.handleNewIsland(options);
      },
      onContinueSave: () => {
        this.soundEngine.unlock();
        this.handleContinueSave();
      },
      onResetSave: () => {
        this.soundEngine.unlock();
        void this.handleResetSave();
      },
      onFocusWorld: (wx, wy, immediate = false) => {
        if (immediate) this.renderer.getCamera().setCenterImmediate(wx, wy);
        else this.renderer.getCamera().focusOn(wx, wy);
      },
      onFollowEntity: (entityId, kind) => {
        this.renderer.getCamera().follow(entityId, kind);
      },
      onZoomStep: (sign) => {
        this.renderer.getCamera().zoomStep(sign);
      },
      onOrbitStep: (sign) => {
        this.renderer.orbitYawBy(sign * ORBIT_STEP_RAD);
      },
      onResetOrbit: () => {
        this.renderer.resetOrbit();
      },
      onResetCamera: () => {
        this.renderer.resetOrbit();
        this.renderer.getCamera().resetToHome();
      },
      onToggleLayer: (layer, portalId) => {
        this.soundEngine.unlock();
        const target = layer ?? (this.engine.getState().activeLayer === 0 ? 1 : 0);
        this.switchLayer(target, portalId);
      },
      onUpdatePrefs: (partial) => {
        this.updatePrefs(partial);
      },
      onExportSaveCode: async () => {
        const code = await this.saveManager.exportCode(this.engine.getState());
        await this.platform.storage.exportToClipboard(code);
        return code;
      },
      onImportSaveCode: (rawCode) => this.handleImportSaveCode(rawCode),
      onMinimapModeChange: (mode: MinimapMode) => {
        this.minimapRenderer.setMode(mode);
      },
      onMinimapNavigate: (wx, wy, immediate) => {
        if (immediate) this.renderer.getCamera().setCenterImmediate(wx, wy);
        else this.renderer.getCamera().focusOn(wx, wy);
      },
      onUiClick: () => {
        this.soundEngine.unlock();
        this.soundEngine.playUiClick();
      },
      onHoverTick: () => {
        this.soundEngine.playHoverTick();
      },
    };
  }

  private switchLayer(targetLayer: WorldLayer, portalId?: number): CommandResult {
    const st = this.engine.getState();
    // Auto-discover the nearest portal if the player toggles into Caverns for the first time
    if (targetLayer === 1 && st.discoveredPortalsCount === 0 && st.world.portals.length > 0) {
      const firstPortal = portalId
        ? st.world.portals.find((p) => p.id === portalId) ?? st.world.portals[0]
        : st.world.portals[0];
      this.engine.dispatch({ type: 'DISCOVER_CAVE_PORTAL', portalId: firstPortal.id });
    }
    return this.dispatchCommand({ type: 'SET_ACTIVE_LAYER', layer: targetLayer, portalId });
  }

  private toggleActiveLayer(): void {
    const ui = this.store.getState();
    if (ui.showTitle || ui.newIslandModalOpen) return;
    this.soundEngine.playUiClick();
    const nextLayer: WorldLayer = this.engine.getState().activeLayer === 0 ? 1 : 0;
    this.switchLayer(nextLayer);
  }

  private dispatchCommand(cmd: GameCommand): CommandResult {
    if (cmd.type === 'SET_TIME_CONTROL' && cmd.paused !== undefined) {
      this.autoPausedUntilFirstAction = false;
    }

    const res = this.engine.dispatch(cmd);
    if (res.ok && this.autoPausedUntilFirstAction && this.isFirstWorldActionCommand(cmd)) {
      this.autoPausedUntilFirstAction = false;
      const st = this.engine.getState();
      if (st.paused) {
        st.paused = false;
        st.uiRevision++;
      }
    }

    this.drainAndRouteEvents();

    if (!res.ok) {
      const msg = FAILURE_TOASTS[res.reason];
      if (msg) {
        this.hud.showToast(msg, 'warn');
      }
    }

    this.hud.syncViewModel(this.engine.getUiViewModel(), this.hasSavedGame, true);
    return res;
  }

  private syncAutoPauseForEngine(): void {
    const st = this.engine.getState();
    this.autoPausedUntilFirstAction = st.paused && st.day === 1;
  }

  private isFirstWorldActionCommand(cmd: GameCommand): boolean {
    switch (cmd.type) {
      case 'TEND_TILE':
      case 'CLEAR_OBSTACLE':
      case 'FORAGE_CAVERN_NODE':
      case 'PLACE_BUILDING':
      case 'PET_COMPANION':
      case 'TREAT_COMPANION':
      case 'ADOPT_PET':
      case 'CLEANSE_SHRINE':
      case 'USE_SHRINE_BLESSING':
      case 'STOKE_HEARTH':
      case 'CHAT_VILLAGER':
      case 'GIFT_VILLAGER':
        return true;
      default:
        return false;
    }
  }

  private handleContinueSave(): void {
    this.store.setTitleVisible(false);
    this.store.setNewIslandModalOpen(false);
    if (this.pendingMigrationNotice) {
      const fromVer = this.pendingMigrationNotice;
      this.pendingMigrationNotice = undefined;
      this.hud.showToast(
        `Migrated your Rev ${fromVer}.0 Homestead cleanly into Hollow Hearth Rev 4.0!`,
        'good',
      );
    }
    this.hud.syncViewModel(this.engine.getUiViewModel(), this.hasSavedGame, true);
  }

  private handleNewIsland(options: NewGameOptions): void {
    this.cancelPendingSave(true);
    this.pendingMigrationNotice = undefined;
    this.engine = this.createEngineForNewGame(options);
    this.syncAutoPauseForEngine();
    this.timestep.reset();
    this.store.setActiveLayer(0);
    this.store.setNewIslandModalOpen(false);
    this.store.setTitleVisible(false);
    this.store.closeDrawers();
    this.store.setMode('tend');
    this.store.selectEntity(null, null);
    this.store.selectTile(null);
    this.store.setInspectorContext(null);
    this.clearHoverChip();
    this.syncRendererWorldBounds(true);

    this.hasSavedGame = true;
    void this.flushSaveNow();

    const presetLabel = options.startPreset === 'quick_hamlet' ? 'Quick Hamlet' : 'Lone Cabin';
    this.hud.showToast(
      `Welcome to ${this.engine.getState().world.config.seed} (${options.mapSize}×${options.mapSize} · ${presetLabel})!`,
      'good',
    );
    this.hud.syncViewModel(this.engine.getUiViewModel(), this.hasSavedGame, true);
  }

  private async handleImportSaveCode(rawCode: string): Promise<boolean> {
    const imported = await this.saveManager.importCode(rawCode);
    if (!imported) return false;

    this.cancelPendingSave(true);
    this.pendingMigrationNotice = undefined;
    this.engine = this.createEngineFromState(imported.state);
    this.syncAutoPauseForEngine();
    this.timestep.reset();
    this.store.setActiveLayer(imported.state.activeLayer);
    this.store.setTitleVisible(false);
    this.store.setNewIslandModalOpen(false);
    this.store.closeDrawers();
    this.store.selectEntity(null, null);
    this.clearHoverChip();
    this.syncRendererWorldBounds(true);
    this.renderer.transitionToLayer(imported.state.activeLayer);

    this.hasSavedGame = true;
    await this.flushSaveNow();
    this.hud.showToast(
      imported.migratedFrom
        ? `Restored & migrated legacy v${imported.migratedFrom} island save!`
        : `Restored island ${imported.state.world.config.seed} (Day ${imported.state.day})!`,
      'good',
    );
    this.hud.syncViewModel(this.engine.getUiViewModel(), this.hasSavedGame, true);
    return true;
  }

  private async handleResetSave(): Promise<void> {
    this.cancelPendingSave(true);
    const epoch = this.saveEpoch;
    this.pendingMigrationNotice = undefined;

    await (this.saveChain = this.saveChain.then(async () => {
      if (this.disposed || epoch !== this.saveEpoch) return;
      await this.saveManager.clearActive();
    }));

    if (this.disposed || epoch !== this.saveEpoch) return;

    this.hasSavedGame = false;
    this.engine = this.createEngineForNewGame({
      seed: 'AUTUMN-COVE-404',
      mapSize: 80,
      difficulty: 'standard_hearth',
      peacefulMode: false,
      startPreset: 'lone_cabin',
    });
    this.syncAutoPauseForEngine();
    this.timestep.reset();
    this.store.setActiveLayer(0);
    this.store.closeDrawers();
    this.store.setTitleVisible(true);
    this.clearHoverChip();
    this.syncRendererWorldBounds(true);
    this.hud.showToast('Saved homestead cleared. Ready for a fresh island!', 'info');
    this.hud.syncViewModel(this.engine.getUiViewModel(), this.hasSavedGame, true);
  }

  private updatePrefs(partial: Partial<UserPrefs>): void {
    this.prefs = {
      ...this.prefs,
      ...partial,
      audio: partial.audio ? { ...this.prefs.audio, ...partial.audio } : this.prefs.audio,
    };

    this.platform.savePrefs(this.prefs);

    if (partial.audio) {
      this.soundEngine.setPrefs(this.prefs.audio);
    }
    if (partial.trackpadMode) {
      this.inputManager.setTrackpadMode(this.prefs.trackpadMode);
    }
    if (partial.hudOpacity !== undefined && partial.hudOpacity !== 'photo') {
      this.store.setPhotoMode(false);
    }

    this.viewportProfile = this.platform.getViewportProfile();
    this.applyCurrentViewport();
  }

  private applyCurrentViewport(): void {
    this.hud.applyViewport(this.viewportProfile, this.prefs);
    this.renderer.resize(
      this.viewportProfile,
      this.prefs.qualityTier,
      this.prefs.renderQuality,
    );
  }

  private syncRendererWorldBounds(resetCamera: boolean): void {
    const st = this.engine.getState();
    const homeX = st.world.cabinAnchor.tx + 1.5;
    const homeY = st.world.cabinAnchor.ty + 1.5;
    this.renderer.setWorldBounds(st.world.grid.width, st.world.grid.height, homeX, homeY);
    if (resetCamera) {
      this.renderer.resetOrbit();
      this.renderer.getCamera().resetToHome();
    }
  }

  /**
   * Zero-reflow coordinate picking using InputManager's cached ResizeObserver stage rect
   * + DioramaCamera3D's O(1) analytical heightfield picker.
   */
  private screenToWorld(clientX: number, clientY: number): {
    sx: number;
    sy: number;
    wx: number;
    wy: number;
    tx: number;
    ty: number;
  } {
    const local = this.inputManager.clientToStageLocal(clientX, clientY);
    const layer = this.engine.getState().activeLayer;
    const cam = this.renderer.getCamera();
    const picked = cam.pickWorldTile(local.sx, local.sy, layer);
    if (picked) {
      return {
        sx: local.sx,
        sy: local.sy,
        wx: picked.wx,
        wy: picked.wy,
        tx: picked.tx,
        ty: picked.ty,
      };
    }
    const fallback = cam.screenToWorld(local.sx, local.sy);
    return {
      sx: local.sx,
      sy: local.sy,
      wx: fallback.wx,
      wy: fallback.wy,
      tx: Math.floor(fallback.wx),
      ty: Math.floor(fallback.wy),
    };
  }

  private buildTileInspectorContext(tx: number, ty: number): InspectorTileContext {
    const state = this.engine.getState();
    const layer = state.activeLayer;
    const idx = state.world.tileIndex(tx, ty);
    const grid = state.world.grid;
    const cavern = state.world.cavern;

    const portalId = layer === 1 ? cavern.portalAt[idx] : grid.cavePortalAt[idx];
    const portal = portalId > 0 ? state.world.portals.find((p) => p.id === portalId) : undefined;

    const cropId = layer === 1 ? cavern.cropAt[idx] : grid.cropAt[idx];
    const cropEntity = cropId !== 0 ? state.crops.get(cropId) : undefined;
    let cropInfo: InspectorTileContext['crop'];
    if (cropEntity) {
      const def = this.content.crops.get(cropEntity.cropId);
      const elev = grid.elevation[idx];
      const rainHydrated = layer === 0 && state.weather.rainIntensity >= 0.3;
      const streamFed = layer === 0 && grid.wetness[idx] >= 0.55;
      const frostChilled =
        layer === 0 &&
        state.weather.frostIntensity > 0.3 &&
        elev > 5.0 &&
        grid.wardStrength[idx] <= 0.15 &&
        state.buffs.frostwardDaysLeft <= 0 &&
        !state.buffs.deepheartShieldToday;
      cropInfo = {
        id: cropEntity.id,
        cropId: cropEntity.cropId,
        growth: cropEntity.growth,
        growthDays: def.growthDays,
        wateredToday: cropEntity.wateredToday,
        rainHydrated,
        streamFed,
        selfHydrating: Boolean(def.selfHydrating),
        frostChilled,
        ready: cropEntity.growth >= def.growthDays && cropEntity.perennialCooldown <= 0,
        perennialCooldown: cropEntity.perennialCooldown,
      };
    }

    const biomeLabel =
      layer === 1
        ? this.content.cavernBiomes.get(CAVERN_BIOME_INDEX_TO_ID[cavern.biomeIndex[idx]] ?? 'solid_rock').label
        : this.content.biomes.get(BIOME_INDEX_TO_ID[grid.biomeIndex[idx]] ?? 'whispering_pine_woods').label;

    return {
      tx,
      ty,
      layer,
      biomeLabel,
      cavernBiomeId: layer === 1 ? CAVERN_BIOME_INDEX_TO_ID[cavern.biomeIndex[idx]] : undefined,
      elevationM: layer === 1 ? cavern.floorY[idx] : grid.elevation[idx],
      wetnessPct: layer === 1 ? (cavern.waterDepth[idx] > 0 ? 100 : 40) : grid.wetness[idx] * 100,
      temperatureC: layer === 1 ? 12 : grid.temperature[idx],
      miasmaPct: layer === 1 ? 0 : grid.islandMiasma[idx] * 100,
      crop: cropInfo,
      portal,
    };
  }

  private handleTapWorld(clientX: number, clientY: number, _isTouch: boolean): void {
    this.lastDraggedTileKey = '';
    if (this.store.isBlockingDrawerOpen()) return;
    if (this.store.pantryOpenSignal.peek() || this.store.barometerOpenSignal.peek()) return;

    const state = this.engine.getState();
    if (state.phase === 'dawn_summary') return;

    const { sx, sy, wx, wy, tx, ty } = this.screenToWorld(clientX, clientY);

    // 1. Off-screen edge indicator hit-test
    const edgeTarget = this.renderer.hitTestEdgeIndicator(sx, sy);
    if (edgeTarget) {
      this.soundEngine.playUiClick();
      this.renderer.getCamera().focusOn(edgeTarget.wx, edgeTarget.wy);
      return;
    }

    if (!state.world.inBounds(tx, ty)) return;
    this.store.selectTile({ tx, ty });
    this.store.setInspectorContext(this.buildTileInspectorContext(tx, ty));

    const ui = this.store.getState();
    const layer = state.activeLayer;

    // 2. Build mode placement (strictly layer-aware; locked builds can never enter build mode!)
    if (ui.mode === 'build' && ui.selectedBuildId) {
      const def = this.content.buildings.get(ui.selectedBuildId);
      if (def.unlockTier > state.reclamationTier) {
        this.store.selectBuild(null);
        return;
      }
      const res = this.dispatchCommand({
        type: 'PLACE_BUILDING',
        defId: ui.selectedBuildId,
        tx,
        ty,
        layer,
      });
      if (res.ok && res.entityId && res.entityId > 0) {
        this.store.selectEntity(res.entityId, 'building');
      }
      return;
    }

    // 3. Night combat priority (Surface layer only — caverns are safe sanctuaries)
    if (
      layer === 0 &&
      state.phase === 'night' &&
      (!state.peacefulMode || state.enemies.size > 0 || state.waveQueue.length > 0)
    ) {
      const dropRes = this.engine.dispatch({ type: 'COLLECT_DROPS', wx, wy, radius: 3.0 });
      if (dropRes.ok) this.drainAndRouteEvents();
      if (state.enemies.size > 0) {
        const sparkRes = this.engine.dispatch({ type: 'CAST_HEARTH_SPARK', wx, wy });
        this.drainAndRouteEvents();
        if (sparkRes.ok) {
          this.hud.syncViewModel(this.engine.getUiViewModel(), this.hasSavedGame, true);
          return;
        }
      }
    }

    const idx = state.world.tileIndex(tx, ty);
    const grid = state.world.grid;
    const cavern = state.world.cavern;

    // 4. Collectible Drops
    if (state.drops.size > 0) {
      const dropRes = this.engine.dispatch({ type: 'COLLECT_DROPS', wx, wy, radius: 2.6 });
      if (dropRes.ok) {
        this.drainAndRouteEvents();
        this.hud.syncViewModel(this.engine.getUiViewModel(), this.hasSavedGame, true);
        return;
      }
    }

    // 5. Cave Portal Hit-Test (discover + inspect or enter cavern!)
    const portalId = layer === 1 ? cavern.portalAt[idx] : grid.cavePortalAt[idx];
    if (portalId > 0) {
      const portal = state.world.portals.find((p) => p.id === portalId);
      if (portal) {
        if (!portal.discovered) {
          this.dispatchCommand({ type: 'DISCOVER_CAVE_PORTAL', portalId: portal.id });
        }
        this.store.selectEntity(portal.id, 'portal');
        this.store.setInspectorContext(this.buildTileInspectorContext(tx, ty));
        this.store.openDrawer('inspector');
        return;
      }
    }

    // 6. Adopted Pets on current layer
    for (const pet of state.pets.values()) {
      if (!pet.adopted || pet.layer !== layer) continue;
      if (Math.hypot(pet.x - wx, pet.y - wy) <= 0.9) {
        this.store.selectEntity(pet.id, 'pet');
        this.dispatchCommand({ type: 'PET_COMPANION', petId: pet.petId });
        return;
      }
    }

    // 7. Outdoor Villagers on current layer
    for (const v of state.villagers.values()) {
      if (v.indoors || v.layer !== layer) continue;
      if (Math.hypot(v.x - wx, v.y - wy) <= 0.9) {
        const alreadyChatted = v.chattedToday;
        this.store.selectEntity(v.id, 'villager');
        if (!alreadyChatted) {
          this.dispatchCommand({ type: 'CHAT_VILLAGER', villagerId: v.id });
        } else {
          this.store.setTownSubTab('card');
          this.store.openDrawer('town');
        }
        return;
      }
    }

    // 8. Shrines (Surface or Subterranean Deepheart Sanctum!)
    const shrineEntityId = layer === 1 ? cavern.shrineAt[idx] : grid.shrineAt[idx];
    if (shrineEntityId !== 0) {
      for (const sh of state.shrines.values()) {
        if (sh.id === shrineEntityId) {
          this.store.selectEntity(sh.id, 'shrine');
          if (!sh.cleansed) {
            const cleanRes = this.engine.dispatch({ type: 'CLEANSE_SHRINE', shrineId: sh.shrineId });
            this.drainAndRouteEvents();
            if (!cleanRes.ok) this.store.openDrawer('inspector');
          } else if (!sh.usedToday) {
            this.dispatchCommand({ type: 'USE_SHRINE_BLESSING', shrineId: sh.shrineId });
          } else {
            this.store.openDrawer('inspector');
          }
          this.hud.syncViewModel(this.engine.getUiViewModel(), this.hasSavedGame, true);
          return;
        }
      }
    }

    // 9. Buildings on active layer
    const bId = layer === 1 ? cavern.buildingAt[idx] : grid.buildingAt[idx];
    if (bId !== 0) {
      const building = state.buildings.get(bId);
      if (building) {
        this.store.selectEntity(building.id, 'building');
        if (building.defId === 'cabin_hearth') {
          this.store.openDrawer('cabin');
        } else {
          this.store.openDrawer('inspector');
        }
        return;
      }
    }

    // 10. Obstacles / Cavern Nodes
    const obsId = layer === 1 ? cavern.obstacleAt[idx] : grid.obstacleAt[idx];
    if (obsId !== 0) {
      if (layer === 1) {
        this.dispatchCommand({ type: 'FORAGE_CAVERN_NODE', tx, ty });
      } else {
        this.dispatchCommand({ type: 'CLEAR_OBSTACLE', tx, ty, layer: 0 });
      }
      return;
    }

    // 11. Cozy 0-energy Farming (Surface crops or Cavern Glowcap Shrooms)
    const cropId = layer === 1 ? cavern.cropAt[idx] : grid.cropAt[idx];
    if (cropId !== 0) {
      this.store.selectEntity(cropId, 'crop');
    } else {
      this.store.selectEntity(null, null);
    }
    this.dispatchCommand({ type: 'TEND_TILE', tx, ty, seedId: ui.selectedSeedId, layer });
    this.store.setInspectorContext(this.buildTileInspectorContext(tx, ty));
  }

  private handleDragTendWorld(clientX: number, clientY: number): void {
    if (this.store.isBlockingDrawerOpen()) return;
    const state = this.engine.getState();
    if (state.phase === 'dawn_summary') return;

    const { wx, wy, tx, ty } = this.screenToWorld(clientX, clientY);
    if (!state.world.inBounds(tx, ty)) return;

    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (nowMs - this.lastDragAtMs > 150) {
      this.lastDraggedTileKey = '';
    }
    this.lastDragAtMs = nowMs;

    const layer = state.activeLayer;
    const tileKey = `${layer}:${tx},${ty}`;
    if (tileKey === this.lastDraggedTileKey) return;
    this.lastDraggedTileKey = tileKey;

    const ui = this.store.getState();

    // Paint-placing Cobblestone Paths or Briar Walls
    if (
      ui.mode === 'build' &&
      (ui.selectedBuildId === 'cobble_path' || ui.selectedBuildId === 'briar_wall')
    ) {
      const res = this.engine.dispatch({
        type: 'PLACE_BUILDING',
        defId: ui.selectedBuildId,
        tx,
        ty,
        layer,
      });
      if (res.ok && this.autoPausedUntilFirstAction && state.paused) {
        this.autoPausedUntilFirstAction = false;
        state.paused = false;
        state.uiRevision++;
      }
      this.drainAndRouteEvents();
      this.hud.syncViewModel(this.engine.getUiViewModel(), this.hasSavedGame, true);
      return;
    }

    if (ui.mode !== 'tend') return;

    if (state.drops.size > 0) {
      this.engine.dispatch({ type: 'COLLECT_DROPS', wx, wy, radius: 2.5 });
    }

    const idx = state.world.tileIndex(tx, ty);
    let acted = false;
    const obsAt = layer === 1 ? state.world.cavern.obstacleAt[idx] : state.world.grid.obstacleAt[idx];
    const bAt = layer === 1 ? state.world.cavern.buildingAt[idx] : state.world.grid.buildingAt[idx];
    const shAt = layer === 1 ? state.world.cavern.shrineAt[idx] : state.world.grid.shrineAt[idx];

    if (obsAt !== 0) {
      acted =
        layer === 1
          ? this.engine.dispatch({ type: 'FORAGE_CAVERN_NODE', tx, ty }).ok
          : this.engine.dispatch({ type: 'CLEAR_OBSTACLE', tx, ty, layer: 0 }).ok;
    } else if (bAt === 0 && shAt === 0) {
      acted = this.engine.dispatch({
        type: 'TEND_TILE',
        tx,
        ty,
        seedId: ui.selectedSeedId,
        layer,
      }).ok;
    }

    if (acted && this.autoPausedUntilFirstAction && state.paused) {
      this.autoPausedUntilFirstAction = false;
      state.paused = false;
      state.uiRevision++;
    }
    this.drainAndRouteEvents();
    this.hud.syncViewModel(this.engine.getUiViewModel(), this.hasSavedGame, true);
  }

  private clearHoverChip(): void {
    this.store.setHoveredTile(null);
    this.hud.updateCursorChip(null, 0, 0);
  }

  private handleHoverWorld(clientX: number, clientY: number): void {
    if (this.store.isBlockingDrawerOpen()) {
      this.hud.updateCursorChip(null, clientX, clientY);
      return;
    }

    const state = this.engine.getState();
    const { wx, wy, tx, ty } = this.screenToWorld(clientX, clientY);
    if (!state.world.inBounds(tx, ty)) {
      this.store.setHoveredTile(null);
      this.hud.updateCursorChip(null, clientX, clientY);
      return;
    }

    // STRICTLY ISOLATED signal update: NEVER re-renders TopBar, DockBar, or Drawers!
    this.store.setHoveredTile({ tx, ty });
    const chip = this.computeCursorChipText(wx, wy, tx, ty);
    this.hud.updateCursorChip(chip, clientX, clientY);
  }

  private computeCursorChipText(wx: number, wy: number, tx: number, ty: number): string | null {
    const state = this.engine.getState();
    const ui = this.store.getState();
    const layer = state.activeLayer;
    const grid = state.world.grid;
    const cavern = state.world.cavern;
    const idx = state.world.tileIndex(tx, ty);

    if (ui.mode === 'build' && ui.selectedBuildId) {
      const def = this.content.buildings.get(ui.selectedBuildId);
      if (def.unlockTier > state.reclamationTier) {
        return `${def.label} — Locked until Tier ${def.unlockTier}`;
      }
      const evalRes = evaluateBuildGhostFootprint(
        this.engine.getSnapshot(),
        this.content,
        ui.selectedBuildId,
        tx,
        ty,
        layer,
      );
      if (evalRes.valid) {
        return `Place ${def.label}`;
      }
      const reasonText =
        evalRes.reason === 'in_fog'
          ? 'Still in Ancient Miasma'
          : evalRes.reason === 'occupied'
            ? 'Tile Occupied'
            : evalRes.reason === 'wrong_layer'
              ? layer === 0
                ? 'Requires Cavern Layer [V]'
                : 'Requires Surface Layer [V]'
              : evalRes.reason === 'requires_water'
                ? 'Requires Freshwater Stream'
                : 'Invalid Terrain';
      return `${def.label} — ${reasonText}`;
    }

    if (layer === 0 && grid.terrainId[idx] <= TerrainId.SHALLOW_WATER) return null;
    if (layer === 1 && cavern.solid[idx] !== 0) return null;

    // Cave Portal hover hint
    const portalId = layer === 1 ? cavern.portalAt[idx] : grid.cavePortalAt[idx];
    if (portalId > 0) {
      const portal = state.world.portals.find((p) => p.id === portalId);
      if (portal) {
        return layer === 1
          ? `Exit ${portal.name} to Surface [V]`
          : `Enter ${portal.name} [V]`;
      }
    }

    for (const pet of state.pets.values()) {
      if (pet.adopted && pet.layer === layer && Math.hypot(pet.x - wx, pet.y - wy) <= 0.85) {
        const def = this.content.pets.get(pet.petId);
        return `Pet ${def.name}`;
      }
    }

    for (const v of state.villagers.values()) {
      if (!v.indoors && v.layer === layer && Math.hypot(v.x - wx, v.y - wy) <= 0.85) {
        return v.chattedToday ? `Inspect ${v.name}` : `Chat with ${v.name}`;
      }
    }

    const shrineId = layer === 1 ? cavern.shrineAt[idx] : grid.shrineAt[idx];
    if (shrineId !== 0) {
      for (const sh of state.shrines.values()) {
        if (sh.id === shrineId) {
          const def = this.content.shrines.get(sh.shrineId);
          return sh.cleansed
            ? sh.usedToday
              ? `${def.label} (Blessed)`
              : `Receive ${def.label} Blessing`
            : `Cleanse ${def.label}`;
        }
      }
    }

    const bId = layer === 1 ? cavern.buildingAt[idx] : grid.buildingAt[idx];
    if (bId !== 0) {
      const b = state.buildings.get(bId);
      if (b) {
        const def = this.content.buildings.get(b.defId);
        return b.ruined ? `Repair ${def.label}` : `${def.label} (T${b.level})`;
      }
    }

    const obsId = layer === 1 ? cavern.obstacleAt[idx] : grid.obstacleAt[idx];
    if (obsId !== 0) {
      const obs = state.obstacles.get(obsId);
      if (obs) {
        const def = this.content.obstacles[obs.kind];
        return layer === 1 ? `Mine / Forage ${def.label}` : `Clear ${def.label}`;
      }
    }

    const cropId = layer === 1 ? cavern.cropAt[idx] : grid.cropAt[idx];
    if (cropId !== 0) {
      const crop = state.crops.get(cropId);
      if (crop) {
        const def = this.content.crops.get(crop.cropId);
        if (crop.growth >= def.growthDays && crop.perennialCooldown <= 0) {
          return `Harvest ${def.label}`;
        }
        return crop.wateredToday || def.selfHydrating
          ? `${def.label} (Hydrated)`
          : `Water ${def.label}`;
      }
    }

    if (layer === 0 && grid.islandMiasma[idx] >= 0.35) {
      return 'Ancient Miasma — Push back with Hearth Beacons';
    }
    const flags = layer === 1 ? cavern.tileFlags[idx] : grid.tileFlags[idx];
    if ((flags & TILE_FLAG_TILLED) !== 0) {
      const seedDef = this.content.crops.get(ui.selectedSeedId);
      return `Plant ${seedDef.label}`;
    }
    return null;
  }

  private handleInputAction(action: InputAction): void {
    const ui = this.store.getState();

    // Spatial UI focus actions (4K OLED TV / Gamepad D-pad)
    if (action === 'focus_up') {
      this.hud.navigateFocus('up');
      return;
    }
    if (action === 'focus_down') {
      this.hud.navigateFocus('down');
      return;
    }
    if (action === 'focus_left') {
      this.hud.navigateFocus('left');
      return;
    }
    if (action === 'focus_right') {
      this.hud.navigateFocus('right');
      return;
    }
    if (action === 'focus_confirm') {
      this.hud.navigateFocus('confirm');
      return;
    }

    if (action === 'cancel') {
      this.soundEngine.playUiClick();
      if (this.store.pantryOpenSignal.peek()) {
        this.store.setPantryOpen(false);
      } else if (this.store.barometerOpenSignal.peek()) {
        this.store.setBarometerOpen(false);
      } else if (this.store.lockedInspectTipSignal.peek()) {
        this.store.inspectLockedBuilding(null);
      } else if (ui.newIslandModalOpen) {
        this.store.setNewIslandModalOpen(false);
      } else if (ui.photoMode) {
        this.store.setPhotoMode(false);
        this.updatePrefs({ hudOpacity: 'full' });
      } else if (ui.activeDrawer !== 'none') {
        this.store.closeDrawers();
      } else if (ui.mode === 'build') {
        this.store.setMode('tend');
      } else {
        this.store.selectEntity(null, null);
        this.store.selectTile(null);
      }
      return;
    }

    if (ui.showTitle || ui.newIslandModalOpen) {
      if (action === 'primary_act') {
        this.hud.navigateFocus('confirm');
      }
      return;
    }

    const cam = this.renderer.getCamera();
    const panStep = Math.max(1.2, 110 / Math.max(14, cam.getViewport().zoom));

    switch (action) {
      case 'pan_up':
        cam.panByWorldDelta(0, -panStep);
        break;
      case 'pan_down':
        cam.panByWorldDelta(0, panStep);
        break;
      case 'pan_left':
        cam.panByWorldDelta(-panStep, 0);
        break;
      case 'pan_right':
        cam.panByWorldDelta(panStep, 0);
        break;
      case 'zoom_in':
        cam.zoomStep(1);
        break;
      case 'zoom_out':
        cam.zoomStep(-1);
        break;
      case 'orbit_left':
        this.renderer.orbitYawBy(-ORBIT_STEP_RAD);
        break;
      case 'orbit_right':
        this.renderer.orbitYawBy(ORBIT_STEP_RAD);
        break;
      case 'reset_orbit':
        this.renderer.resetOrbit();
        break;
      case 'reset_camera':
        this.renderer.resetOrbit();
        cam.resetToHome();
        break;
      case 'toggle_layer':
        this.toggleActiveLayer();
        break;
      case 'toggle_build':
        this.soundEngine.playUiClick();
        if (ui.mode === 'build') {
          this.store.setMode('tend');
        } else {
          const recTier = this.engine.getState().reclamationTier;
          const catUnlocked = this.content.buildings
            .all()
            .filter((b) => b.category === ui.buildCategory && b.unlockTier <= recTier);
          this.store.setMode('build');
          if (!ui.selectedBuildId && catUnlocked.length > 0) {
            this.store.selectBuild(catUnlocked[0].id);
          }
        }
        break;
      case 'toggle_town':
        this.soundEngine.playUiClick();
        this.store.toggleDrawer('town');
        break;
      case 'toggle_pets':
        this.soundEngine.playUiClick();
        this.store.toggleDrawer('pets');
        break;
      case 'toggle_cabin':
        this.soundEngine.playUiClick();
        this.store.toggleDrawer('cabin');
        break;
      case 'toggle_guide':
        this.soundEngine.playUiClick();
        this.store.toggleDrawer('guide');
        break;
      case 'toggle_settings':
        this.soundEngine.playUiClick();
        this.store.toggleDrawer('settings');
        break;
      case 'toggle_minimap':
        this.soundEngine.playUiClick();
        this.store.toggleMinimap();
        break;
      case 'toggle_pause':
        this.soundEngine.playUiClick();
        this.dispatchCommand({
          type: 'SET_TIME_CONTROL',
          paused: !this.engine.getState().paused,
        });
        break;
      case 'cycle_speed': {
        this.soundEngine.playUiClick();
        const cur = this.engine.getState().speed;
        const next: SimSpeed = cur === 1 ? 2 : cur === 2 ? 3 : 1;
        this.dispatchCommand({ type: 'SET_TIME_CONTROL', speed: next });
        break;
      }
      case 'ring_dusk':
        this.soundEngine.playUiClick();
        this.dispatchCommand({ type: 'RING_DUSK_BELL' });
        break;
      case 'primary_act': {
        const st = this.engine.getState();
        if (st.phase === 'dawn_summary') {
          this.dispatchCommand({ type: 'DISMISS_DAWN_SUMMARY' });
          return;
        }
        const tile = ui.hoveredTile ?? {
          tx: Math.floor(cam.getViewport().x),
          ty: Math.floor(cam.getViewport().y),
        };
        const screen = cam.worldToScreen(tile.tx + 0.5, tile.ty + 0.5);
        const stageRect = this.inputManager.getCachedStageRect();
        this.handleTapWorld(stageRect.left + screen.sx, stageRect.top + screen.sy, false);
        break;
      }
    }
  }

  private selectDockSlot(slotIdx: number): void {
    const ui = this.store.getState();
    const st = this.engine.getState();
    this.soundEngine.playUiClick();

    if (ui.mode !== 'build') {
      const crops = [...this.content.crops.all()].sort((a, b) =>
        a.layer === st.activeLayer ? -1 : b.layer === st.activeLayer ? 1 : 0,
      );
      const crop = crops[slotIdx];
      if (!crop) return;
      if ((st.seeds[crop.id] ?? 0) === 0) {
        this.dispatchCommand({ type: 'BUY_SEED', cropId: crop.id, count: 1 });
      }
      this.store.selectSeed(crop.id);
      this.dispatchCommand({ type: 'SELECT_SEED', cropId: crop.id });
      return;
    }

    // Strictly select ONLY from unlocked buildings matching DockBar's unlocked-first order!
    const cat: BuildingCategory = ui.buildCategory;
    const unlocked = this.content.buildings
      .all()
      .filter((b) => b.category === cat && b.unlockTier <= st.reclamationTier)
      .sort((a, b) => {
        const aMatch = a.allowBothLayers || a.layer === st.activeLayer ? 0 : 1;
        const bMatch = b.allowBothLayers || b.layer === st.activeLayer ? 0 : 1;
        return aMatch - bMatch || a.unlockTier - b.unlockTier;
      });
    const def = unlocked[slotIdx];
    if (def) {
      this.store.selectBuild(ui.selectedBuildId === def.id ? null : def.id);
    }
  }

  private cancelPendingSave(bumpEpoch: boolean): void {
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (bumpEpoch) {
      this.saveEpoch++;
    }
  }

  private scheduleSave(delayMs: number): void {
    if (this.disposed) return;
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
    }
    const scheduledEpoch = this.saveEpoch;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      if (!this.disposed && scheduledEpoch === this.saveEpoch) {
        void this.flushSaveNow();
      }
    }, delayMs);
  }

  private flushSaveNow(): Promise<void> {
    if (this.disposed) return this.saveChain;
    this.cancelPendingSave(false);
    const epoch = this.saveEpoch;
    const stateToSave = this.engine.getState();

    this.saveChain = this.saveChain.then(async () => {
      if (this.disposed || epoch !== this.saveEpoch) return;
      const ok = await this.saveManager.saveActive(stateToSave);
      if (ok && !this.disposed && epoch === this.saveEpoch) {
        this.hasSavedGame = true;
      }
    });
    return this.saveChain;
  }
}
