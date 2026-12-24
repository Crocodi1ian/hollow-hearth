import { SoundEngine } from '../audio/soundEngine.ts';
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
} from '../core/types.ts';
import type { SaveManager } from '../persistence/saveManager.ts';
import { InputManager, isEditableElement } from '../platform/inputManager.ts';
import type {
  DrawerKind,
  HudActionCallbacks,
  InputAction,
  InteractionMode,
  IPlatformAdapter,
  MinimapMode,
  UserPrefs,
  ViewportProfile,
} from '../platform/types.ts';
import { GameRenderer } from '../render/renderer.ts';
import { MinimapRenderer } from '../render/minimapRenderer.ts';
import { evaluateBuildGhostFootprint } from '../render/worldRenderer.ts';
import type { SimulationEngine } from '../sim/engine.ts';
import type { NewGameOptions, SimState } from '../sim/state.ts';
import { HudShell } from '../ui/hudShell.ts';
import { UiStore } from '../ui/store.ts';
import { TerrainId, TILE_FLAG_TILLED } from '../world/types.ts';

export interface HollowHearthDebugApi {
  getStateSummary(): {
    day: number;
    phase: string;
    clockHour: number;
    paused: boolean;
    speed: SimSpeed;
    worldSeed: string;
    mapSize: number;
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
    perf: {
      fps: number;
      frameMs: number;
      chunksResident: number;
      chunksRebuiltLastFrame: number;
    };
  };
  getEngine(): SimulationEngine;
  getState(): SimState;
  getViewModel(): ReturnType<SimulationEngine['getUiViewModel']>;
  getPerf(): ReturnType<GameRenderer['getPerfStats']>;
  getUiStore(): UiStore;
  getRenderer(): GameRenderer;
  getViewportProfile(): ViewportProfile;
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
  readonly migratedFrom?: 1 | 2;
  readonly createEngineForNewGame: (options: NewGameOptions) => SimulationEngine;
  readonly createEngineFromState: (state: SimState) => SimulationEngine;
}

const FAILURE_TOASTS: Partial<Record<ActionReason, string>> = {
  insufficient_resources: 'Not enough resources for that yet!',
  in_fog: 'Still shrouded in Ancient Miasma — extend a Hearth Beacon closer first.',
  too_far_from_haven: 'Place Fog Anchors within 3.5 tiles of your Safe Haven edge.',
  tier_locked: 'Reclaim more of the island to unlock this tier!',
  occupied: 'That tile is already occupied.',
  invalid_terrain: 'Cannot build or plant on that terrain.',
  no_seeds: 'Out of seeds — tap a seed slot to buy more!',
  cooldown: 'Hearth Spark is still recharging!',
  already_done_today: 'Already tended today — check back tomorrow morning!',
  shrine_locked: 'Clear the Ancient Miasma closer to reach this Shrine.',
  lighthouse_requirements_unmet:
    'Reclaim Sunken Lighthouse Cape and either cleanse all 6 Shrines or reach 80% reclaimed!',
  no_beds: 'No open cottage beds — build or upgrade a Cottage first!',
  no_workplace_slot: 'All job slots at that workplace are filled.',
  max_level: 'Already upgraded to maximum level!',
  cannot_salvage_civic: 'Your Cabin Hearth & Lighthouse are permanent island landmarks.',
};

function formatNoticeCode(
  code: ActionReason | 'lantern_night' | 'ferry_arrived' | 'legacy_migrated' | 'lighthouse_victory',
  param?: string,
): string {
  switch (code) {
    case 'lantern_night':
      return '🏮 Lantern Night! Villagers gather in celebration by the Hearth.';
    case 'ferry_arrived':
      return param
        ? `⛵ ${param} arrived at the Ferry Pier!`
        : '⛵ A newcomer arrived at the Ferry Pier!';
    case 'legacy_migrated':
      return '✨ Migrated your previous Homestead cleanly into Hollow Hearth Rev 3.0!';
    case 'lighthouse_victory':
      return '🗼 The Grand Harbor Lighthouse blazes across Hollow Hearth!';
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
 * Thin App-Layer Orchestrator wiring the headless SimulationEngine, Canvas2D GameRenderer,
 * MinimapRenderer, Spatial SoundEngine, InputManager, SaveManager, and Multi-OLED HudShell.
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
  private pendingMigrationNotice?: 1 | 2;
  private autoPausedUntilFirstAction = false;

  private readonly store: UiStore;
  private readonly soundEngine: SoundEngine;
  private readonly hudShell: HudShell;
  private readonly renderer: GameRenderer;
  private readonly minimapRenderer: MinimapRenderer;
  private readonly inputManager: InputManager;
  private readonly timestep = new FixedTimestepDriver();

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
    if (this.store.getState().showTitle || this.store.getState().newIslandModalOpen) return;

    if (ev.key === 'q' || ev.key === 'Q') {
      this.soundEngine.unlock();
      this.soundEngine.playUiClick();
      this.store.setMode('tend');
      return;
    }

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

    this.store = new UiStore({
      showTitle: true,
      minimapOpen: !this.viewportProfile.isCompact,
    });

    this.soundEngine = new SoundEngine(this.prefs.audio);

    const hudCallbacks = this.createHudCallbacks();
    this.hudShell = new HudShell(deps.rootEl, this.content, this.store, hudCallbacks);
    this.renderer = new GameRenderer(this.hudShell.getGameCanvas(), this.content);
    this.minimapRenderer = new MinimapRenderer(this.hudShell.getMinimapCanvas(), this.content);

    this.inputManager = new InputManager(
      this.hudShell.getStageElement(),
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
          const rect = this.hudShell.getGameCanvas().getBoundingClientRect();
          this.renderer.getCamera().zoomAtScreenPoint(factor, cx - rect.left, cy - rect.top);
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
    this.applyCurrentViewport();

    this.lastViewportUnsub = this.platform.onViewportChange((profile) => {
      const enteredCompact = profile.isCompact && !this.lastWasCompact;
      this.lastWasCompact = profile.isCompact;
      this.viewportProfile = profile;
      if (enteredCompact && this.store.getState().minimapOpen) {
        this.store.toggleMinimap(false);
      }
      this.applyCurrentViewport();
    });

    let prevMode = this.store.getState().mode;
    let prevDrawer = this.store.getState().activeDrawer;
    let prevTitle = this.store.getState().showTitle;
    let prevModal = this.store.getState().newIslandModalOpen;
    let prevBuildId = this.store.getState().selectedBuildId;

    this.lastStoreUnsub = this.store.subscribe((state) => {
      this.minimapRenderer.setMode(state.minimapMode);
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
        this.hudShell.updateCursorChip(null, 0, 0);
      }
    });

    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this.onWindowKeyDown);
      window.addEventListener('pagehide', this.onPageHide);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }

    // Push initial state immediately so the first paint has full live stats & title CTA
    this.hudShell.syncViewModel(this.engine.getUiViewModel(), this.hasSavedGame);
  }

  start(): void {
    if (this.disposed || this.rafId !== null) return;
    this.lastFrameMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const tick = (nowMs: number): void => {
      if (this.disposed) return;
      const dt = Math.min(0.1, Math.max(0, (nowMs - this.lastFrameMs) / 1000));
      this.lastFrameMs = nowMs;
      this.frame(dt);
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
    this.hudShell.dispose();
  }

  createDebugApi(): HollowHearthDebugApi {
    return {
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
      getPerf: () => this.renderer.getPerfStats(),
      getUiStore: () => this.store,
      getRenderer: () => this.renderer,
      getViewportProfile: () => this.viewportProfile,
      dispatch: (cmd) => this.dispatchCommand(cmd),
      stepTicks: (ticks) => {
        this.engine.stepFixed(ticks);
        this.drainAndRouteEvents();
        this.hudShell.syncViewModel(this.engine.getUiViewModel(), this.hasSavedGame);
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

  private frame(dt: number): void {
    // 1. Poll W3C Gamepad API smoothly at display refresh rate
    this.inputManager.pollGamepad(dt);

    // 2. Advance fixed 60 Hz simulation when not paused or blocked by Title/Modal/Settings/Guide
    const state = this.engine.getState();
    const simPaused = state.paused || this.store.isBlockingDrawerOpen();
    const alpha = this.timestep.step(dt, simPaused, state.speed, () => {
      this.engine.stepTick();
    });

    // 3. Drain simulation event batch -> particles, audio, toasts, haptics, auto-saves
    this.drainAndRouteEvents();

    // 4. Render 6-pass world canvas + optional minimap
    const snapshot = this.engine.getSnapshot();
    const overlay = this.store.getOverlayState(this.prefs.qualityTier, this.prefs.reducedMotion);
    this.renderer.render(snapshot, alpha, overlay, dt);

    const camVp = this.renderer.getCamera().getViewport();
    if (this.store.getState().minimapOpen && !this.store.getState().showTitle) {
      this.minimapRenderer.render(snapshot, camVp);
    }

    // 5. Update adaptive music & spatial ambience
    this.soundEngine.updateAmbience(snapshot, dt, camVp.x, camVp.y);

    // 6. Lightweight revision-gated HUD sync
    this.hudShell.syncViewModel(this.engine.getUiViewModel(), this.hasSavedGame);
  }

  private drainAndRouteEvents(): void {
    const events = this.engine.drainFrameEvents();
    if (events.length === 0) return;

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
          needsDebouncedSave = true;
          break;
      }
    }

    if (needsImmediateSave) {
      void this.flushSaveNow();
    } else if (needsDebouncedSave) {
      this.scheduleSave(1400);
    }
  }

  private routeUiAndHapticsEvent(ev: SimEvent): void {
    switch (ev.type) {
      case 'notice:feedback': {
        const p = ev.payload as {
          code: ActionReason | 'lantern_night' | 'ferry_arrived' | 'legacy_migrated' | 'lighthouse_victory';
          severity: 'info' | 'good' | 'warn';
          param?: string;
        };
        this.hudShell.showToast(formatNoticeCode(p.code, p.param), p.severity);
        break;
      }
      case 'shrine:discovered': {
        const p = ev.payload as { shrineId: string };
        const def = this.content.shrines.tryGet(p.shrineId);
        if (def) {
          this.hudShell.showToast(`✨ Discovered ${def.icon} ${def.label} through the mist!`, 'good');
        }
        break;
      }
      case 'shrine:cleansed': {
        const p = ev.payload as { shrineId: string };
        const def = this.content.shrines.tryGet(p.shrineId);
        this.platform.haptics.impact('heavy');
        if (def) {
          this.hudShell.showToast(`⛩️ Cleansed ${def.icon} ${def.label}! Miasma recedes!`, 'good');
        }
        break;
      }
      case 'tier:advanced': {
        const p = ev.payload as { newTier: number };
        const tier = this.content.reclamationTiers[p.newTier];
        this.platform.haptics.impact('heavy');
        this.hudShell.showToast(
          `🔥 Island Tier ${p.newTier}: ${tier?.title ?? 'Expanded'}! New town structures unlocked!`,
          'good',
        );
        break;
      }
      case 'lighthouse:lit':
        this.platform.haptics.impact('heavy');
        this.hudShell.showToast(
          '🗼 The Grand Harbor Lighthouse blazes! Hollow Hearth is reclaimed shore-to-shore!',
          'good',
        );
        break;
      case 'villager:joined': {
        const p = ev.payload as { name: string; source: string };
        if (p.source !== 'starter') {
          this.platform.haptics.impact('medium');
          this.hudShell.showToast(`🏘️ ${p.name} joined your autumn township!`, 'good');
        }
        break;
      }
      case 'villager:visitorArrived': {
        const p = ev.payload as { name: string };
        this.hudShell.showToast(`⛵ ${p.name} arrived at the Ferry Pier! Open Town [T] to welcome.`, 'info');
        break;
      }
      case 'pet:adopted': {
        const p = ev.payload as { petId: string };
        const pet = this.content.pets.tryGet(p.petId);
        this.platform.haptics.impact('medium');
        if (pet) {
          this.hudShell.showToast(`🐾 Adopted ${pet.icon} ${pet.name}!`, 'good');
        }
        break;
      }
      case 'festival:lanternNight':
        this.hudShell.showToast('🏮 Lantern Night! Villagers gather by the Hearth in celebration.', 'good');
        break;
      case 'building:placed':
      case 'crop:harvested':
      case 'pet:petted':
        this.platform.haptics.impact('light');
        break;
      case 'combat:bossSpawned':
        this.platform.haptics.impact('heavy');
        this.hudShell.showToast('🦑 The Brine Herald emerges from the rolling Sea-Fog!', 'warn');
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
        if (immediate) {
          this.renderer.getCamera().setCenterImmediate(wx, wy);
        } else {
          this.renderer.getCamera().focusOn(wx, wy);
        }
      },
      onFollowEntity: (entityId, kind) => {
        this.renderer.getCamera().follow(entityId, kind);
      },
      onZoomStep: (sign) => {
        this.renderer.getCamera().zoomStep(sign);
      },
      onResetCamera: () => {
        this.renderer.getCamera().resetToHome();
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
      // topBar.ts already handles pointer drag/click on minimapCanvas cleanly — zero duplicate listeners!
      onMinimapNavigate: (wx, wy, immediate) => {
        if (immediate) {
          this.renderer.getCamera().setCenterImmediate(wx, wy);
        } else {
          this.renderer.getCamera().focusOn(wx, wy);
        }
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
        this.hudShell.showToast(msg, 'warn');
      }
    }

    this.hudShell.syncViewModel(this.engine.getUiViewModel(), this.hasSavedGame);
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
      this.hudShell.showToast(
        `✨ Migrated your Rev ${fromVer}.0 Homestead cleanly into Hollow Hearth Rev 3.0!`,
        'good',
      );
    }
    this.hudShell.syncViewModel(this.engine.getUiViewModel(), this.hasSavedGame);
  }

  private handleNewIsland(options: NewGameOptions): void {
    this.cancelPendingSave(true);
    this.pendingMigrationNotice = undefined;
    this.engine = this.createEngineForNewGame(options);
    this.syncAutoPauseForEngine();
    this.timestep.reset();
    this.store.setNewIslandModalOpen(false);
    this.store.setTitleVisible(false);
    this.store.closeDrawers();
    this.store.setMode('tend');
    this.store.selectEntity(null, null);
    this.store.selectTile(null);
    this.clearHoverChip();
    this.syncRendererWorldBounds(true);

    this.hasSavedGame = true;
    void this.flushSaveNow();

    const presetLabel = options.startPreset === 'quick_hamlet' ? 'Quick Hamlet' : 'Lone Cabin';
    this.hudShell.showToast(
      `🏝️ Welcome to ${this.engine.getState().world.config.seed} (${options.mapSize}×${options.mapSize} · ${presetLabel})!`,
      'good',
    );
    this.hudShell.syncViewModel(this.engine.getUiViewModel(), this.hasSavedGame);
  }

  private async handleImportSaveCode(rawCode: string): Promise<boolean> {
    const imported = await this.saveManager.importCode(rawCode);
    if (!imported) return false;

    this.cancelPendingSave(true);
    this.pendingMigrationNotice = undefined;
    this.engine = this.createEngineFromState(imported.state);
    this.syncAutoPauseForEngine();
    this.timestep.reset();
    this.store.setTitleVisible(false);
    this.store.setNewIslandModalOpen(false);
    this.store.closeDrawers();
    this.store.selectEntity(null, null);
    this.clearHoverChip();
    this.syncRendererWorldBounds(true);

    this.hasSavedGame = true;
    await this.flushSaveNow();
    this.hudShell.showToast(
      imported.migratedFrom
        ? `📥 Restored & migrated legacy v${imported.migratedFrom} island save!`
        : `📥 Restored island ${imported.state.world.config.seed} (Day ${imported.state.day})!`,
      'good',
    );
    this.hudShell.syncViewModel(this.engine.getUiViewModel(), this.hasSavedGame);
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
      seed: 'AUTUMN-COVE-303',
      mapSize: 80,
      difficulty: 'standard_hearth',
      peacefulMode: false,
      startPreset: 'lone_cabin',
    });
    this.syncAutoPauseForEngine();
    this.timestep.reset();
    this.store.closeDrawers();
    this.store.setTitleVisible(true);
    this.clearHoverChip();
    this.syncRendererWorldBounds(true);
    this.hudShell.showToast('🗑️ Saved homestead cleared. Ready for a fresh island!', 'info');
    this.hudShell.syncViewModel(this.engine.getUiViewModel(), this.hasSavedGame);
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
    this.hudShell.applyViewport(this.viewportProfile, this.prefs);
    this.renderer.resize(this.viewportProfile, this.prefs.qualityTier);
  }

  private syncRendererWorldBounds(resetCamera: boolean): void {
    const st = this.engine.getState();
    const homeX = st.world.cabinAnchor.tx + 1.5;
    const homeY = st.world.cabinAnchor.ty + 1.5;
    this.renderer.setWorldBounds(st.world.grid.width, st.world.grid.height, homeX, homeY);
    if (resetCamera) {
      this.renderer.getCamera().resetToHome();
    }
  }

  private screenToWorld(clientX: number, clientY: number): {
    sx: number;
    sy: number;
    wx: number;
    wy: number;
    tx: number;
    ty: number;
  } {
    const rect = this.hudShell.getGameCanvas().getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const { wx, wy } = this.renderer.getCamera().screenToWorld(sx, sy);
    return { sx, sy, wx, wy, tx: Math.floor(wx), ty: Math.floor(wy) };
  }

  private handleTapWorld(clientX: number, clientY: number, _isTouch: boolean): void {
    this.lastDraggedTileKey = '';
    if (this.store.isBlockingDrawerOpen()) return;
    const state = this.engine.getState();
    if (state.phase === 'dawn_summary') return;

    const { sx, sy, wx, wy, tx, ty } = this.screenToWorld(clientX, clientY);

    // 1. Clicking an off-screen edge chevron smoothly pans to that threat / forecast / beacon!
    const edgeTarget = this.renderer.hitTestEdgeIndicator(sx, sy);
    if (edgeTarget) {
      this.soundEngine.playUiClick();
      this.renderer.getCamera().focusOn(edgeTarget.wx, edgeTarget.wy);
      return;
    }

    if (!state.world.inBounds(tx, ty)) return;
    this.store.selectTile({ tx, ty });

    const ui = this.store.getState();

    // 2. Build mode placement
    if (ui.mode === 'build' && ui.selectedBuildId) {
      const res = this.dispatchCommand({
        type: 'PLACE_BUILDING',
        defId: ui.selectedBuildId,
        tx,
        ty,
      });
      if (res.ok && res.entityId && res.entityId > 0) {
        this.store.selectEntity(res.entityId, 'building');
      }
      return;
    }

    // 3. Night combat priority (including post-Lighthouse voluntary Coastal Raids in Peaceful Mode!)
    if (
      state.phase === 'night' &&
      (!state.peacefulMode || state.enemies.size > 0 || state.waveQueue.length > 0)
    ) {
      const dropRes = this.engine.dispatch({ type: 'COLLECT_DROPS', wx, wy, radius: 3.0 });
      if (dropRes.ok) {
        this.drainAndRouteEvents();
      }
      if (state.enemies.size > 0) {
        const sparkRes = this.engine.dispatch({ type: 'CAST_HEARTH_SPARK', wx, wy });
        this.drainAndRouteEvents();
        if (sparkRes.ok) {
          this.hudShell.syncViewModel(this.engine.getUiViewModel(), this.hasSavedGame);
          return;
        }
      }
    }

    // 4. Contextual cozy world interactions (Drops -> Pets -> Villagers -> Shrines -> Buildings -> Obstacles -> Farming)
    const idx = state.world.tileIndex(tx, ty);
    const grid = state.world.grid;

    if (state.drops.size > 0) {
      const dropRes = this.engine.dispatch({ type: 'COLLECT_DROPS', wx, wy, radius: 2.6 });
      if (dropRes.ok) {
        this.drainAndRouteEvents();
        this.hudShell.syncViewModel(this.engine.getUiViewModel(), this.hasSavedGame);
        return;
      }
    }

    // Hit-test adopted Pets
    for (const pet of state.pets.values()) {
      if (!pet.adopted) continue;
      if (Math.hypot(pet.x - wx, pet.y - wy) <= 0.85) {
        this.store.selectEntity(pet.id, 'pet');
        this.dispatchCommand({ type: 'PET_COMPANION', petId: pet.petId });
        return;
      }
    }

    // Hit-test outdoor Villagers
    for (const v of state.villagers.values()) {
      if (v.indoors) continue;
      if (Math.hypot(v.x - wx, v.y - wy) <= 0.85) {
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

    // Hit-test Shrines
    const shrineEntityId = grid.shrineAt[idx];
    if (shrineEntityId !== 0) {
      for (const sh of state.shrines.values()) {
        if (sh.id === shrineEntityId) {
          this.store.selectEntity(sh.id, 'shrine');
          if (!sh.cleansed) {
            const cleanRes = this.engine.dispatch({ type: 'CLEANSE_SHRINE', shrineId: sh.shrineId });
            this.drainAndRouteEvents();
            if (!cleanRes.ok) {
              this.store.openDrawer('inspector');
            }
          } else if (!sh.usedToday) {
            this.dispatchCommand({ type: 'USE_SHRINE_BLESSING', shrineId: sh.shrineId });
          } else {
            this.store.openDrawer('inspector');
          }
          this.hudShell.syncViewModel(this.engine.getUiViewModel(), this.hasSavedGame);
          return;
        }
      }
    }

    // Hit-test Buildings
    const bId = grid.buildingAt[idx];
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

    // Hit-test Obstacles (1-tap cozy harvest!)
    if (grid.obstacleAt[idx] !== 0) {
      this.dispatchCommand({ type: 'CLEAR_OBSTACLE', tx, ty });
      return;
    }

    // Default: Cozy 0-energy Farming (till -> plant -> water -> harvest)
    const cropId = grid.cropAt[idx];
    if (cropId !== 0) {
      this.store.selectEntity(cropId, 'crop');
    } else {
      this.store.selectEntity(null, null);
    }
    this.dispatchCommand({ type: 'TEND_TILE', tx, ty, seedId: ui.selectedSeedId });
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

    const tileKey = `${tx},${ty}`;
    if (tileKey === this.lastDraggedTileKey) return;
    this.lastDraggedTileKey = tileKey;

    const ui = this.store.getState();

    // Paint-placing Cobblestone Paths or Briar Walls smoothly while dragging!
    if (
      ui.mode === 'build' &&
      (ui.selectedBuildId === 'cobble_path' || ui.selectedBuildId === 'briar_wall')
    ) {
      const res = this.engine.dispatch({
        type: 'PLACE_BUILDING',
        defId: ui.selectedBuildId,
        tx,
        ty,
      });
      if (res.ok && this.autoPausedUntilFirstAction && state.paused) {
        this.autoPausedUntilFirstAction = false;
        state.paused = false;
        state.uiRevision++;
      }
      this.drainAndRouteEvents();
      this.hudShell.syncViewModel(this.engine.getUiViewModel(), this.hasSavedGame);
      return;
    }

    if (ui.mode !== 'tend') return;

    if (state.drops.size > 0) {
      this.engine.dispatch({ type: 'COLLECT_DROPS', wx, wy, radius: 2.5 });
    }

    const idx = state.world.tileIndex(tx, ty);
    let acted = false;
    if (state.world.grid.obstacleAt[idx] !== 0) {
      acted = this.engine.dispatch({ type: 'CLEAR_OBSTACLE', tx, ty }).ok;
    } else if (state.world.grid.buildingAt[idx] === 0 && state.world.grid.shrineAt[idx] === 0) {
      acted = this.engine.dispatch({ type: 'TEND_TILE', tx, ty, seedId: ui.selectedSeedId }).ok;
    }
    if (acted && this.autoPausedUntilFirstAction && state.paused) {
      this.autoPausedUntilFirstAction = false;
      state.paused = false;
      state.uiRevision++;
    }
    this.drainAndRouteEvents();
    this.hudShell.syncViewModel(this.engine.getUiViewModel(), this.hasSavedGame);
  }

  private clearHoverChip(): void {
    this.store.setHoveredTile(null);
    this.hudShell.updateCursorChip(null, 0, 0);
  }

  private handleHoverWorld(clientX: number, clientY: number): void {
    if (this.store.isBlockingDrawerOpen()) {
      this.hudShell.updateCursorChip(null, clientX, clientY);
      return;
    }

    const state = this.engine.getState();
    const { wx, wy, tx, ty } = this.screenToWorld(clientX, clientY);
    if (!state.world.inBounds(tx, ty)) {
      this.store.setHoveredTile(null);
      this.hudShell.updateCursorChip(null, clientX, clientY);
      return;
    }

    this.store.setHoveredTile({ tx, ty });
    const chip = this.computeCursorChipText(wx, wy, tx, ty);
    this.hudShell.updateCursorChip(chip, clientX, clientY);
  }

  private computeCursorChipText(wx: number, wy: number, tx: number, ty: number): string | null {
    const state = this.engine.getState();
    const ui = this.store.getState();
    const grid = state.world.grid;
    const idx = state.world.tileIndex(tx, ty);
    const terrain = grid.terrainId[idx];

    if (ui.mode === 'build' && ui.selectedBuildId) {
      const def = this.content.buildings.get(ui.selectedBuildId);
      if (def.unlockTier > state.reclamationTier) {
        return `🔒 ${def.label} — Unlocks at Tier ${def.unlockTier}`;
      }
      const evalRes = evaluateBuildGhostFootprint(
        this.engine.getSnapshot(),
        this.content,
        ui.selectedBuildId,
        tx,
        ty,
      );
      if (evalRes.valid) {
        return `${def.icon} Place ${def.label}`;
      }
      const reasonText =
        evalRes.reason === 'in_fog'
          ? 'Still in Ancient Miasma'
          : evalRes.reason === 'occupied'
            ? 'Tile Occupied'
            : 'Invalid Terrain';
      return `⚠️ ${def.label} — ${reasonText}`;
    }

    if (terrain <= TerrainId.SHALLOW_WATER) return null;

    for (const pet of state.pets.values()) {
      if (pet.adopted && Math.hypot(pet.x - wx, pet.y - wy) <= 0.85) {
        const def = this.content.pets.get(pet.petId);
        return `${def.icon} Pet ${def.name}`;
      }
    }

    for (const v of state.villagers.values()) {
      if (!v.indoors && Math.hypot(v.x - wx, v.y - wy) <= 0.85) {
        return v.chattedToday ? `👤 Inspect ${v.name}` : `💬 Chat with ${v.name}`;
      }
    }

    const shrineId = grid.shrineAt[idx];
    if (shrineId !== 0) {
      for (const sh of state.shrines.values()) {
        if (sh.id === shrineId) {
          const def = this.content.shrines.get(sh.shrineId);
          return sh.cleansed
            ? sh.usedToday
              ? `${def.icon} ${def.label} (Blessed)`
              : `✨ Receive ${def.label} Blessing`
            : `⛩️ Cleanse ${def.label}`;
        }
      }
    }

    const bId = grid.buildingAt[idx];
    if (bId !== 0) {
      const b = state.buildings.get(bId);
      if (b) {
        const def = this.content.buildings.get(b.defId);
        return b.ruined ? `🔧 Repair ${def.label}` : `${def.icon} ${def.label} (T${b.level})`;
      }
    }

    const obsId = grid.obstacleAt[idx];
    if (obsId !== 0) {
      const obs = state.obstacles.get(obsId);
      if (obs) {
        const def = this.content.obstacles[obs.kind];
        return `🪓 Clear ${def.label}`;
      }
    }

    const cropId = grid.cropAt[idx];
    if (cropId !== 0) {
      const crop = state.crops.get(cropId);
      if (crop) {
        const def = this.content.crops.get(crop.cropId);
        if (crop.growth >= def.growthDays && crop.perennialCooldown <= 0) {
          return `${def.icon} Harvest ${def.label}!`;
        }
        return crop.wateredToday ? `${def.icon} ${def.label} (Watered)` : `💧 Water ${def.label}`;
      }
    }

    if (grid.islandMiasma[idx] >= 0.35) return '🌫️ Ancient Miasma — Push back with Beacons';
    if ((grid.tileFlags[idx] & TILE_FLAG_TILLED) !== 0) {
      const seedDef = this.content.crops.get(ui.selectedSeedId);
      return `${seedDef.icon} Plant ${seedDef.label}`;
    }
    return null;
  }

  private handleInputAction(action: InputAction): void {
    const ui = this.store.getState();

    // Spatial UI focus actions (4K TV / Gamepad D-pad)
    if (action === 'focus_up') {
      this.hudShell.navigateFocus('up');
      return;
    }
    if (action === 'focus_down') {
      this.hudShell.navigateFocus('down');
      return;
    }
    if (action === 'focus_left') {
      this.hudShell.navigateFocus('left');
      return;
    }
    if (action === 'focus_right') {
      this.hudShell.navigateFocus('right');
      return;
    }
    if (action === 'focus_confirm') {
      this.hudShell.navigateFocus('confirm');
      return;
    }

    if (action === 'cancel') {
      this.soundEngine.playUiClick();
      if (ui.newIslandModalOpen) {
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
        this.hudShell.navigateFocus('confirm');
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
      case 'reset_camera':
        cam.resetToHome();
        break;
      case 'toggle_build':
        this.soundEngine.playUiClick();
        if (ui.mode === 'build') {
          this.store.setMode('tend');
        } else {
          const catBuildings = this.content.buildings
            .all()
            .filter((b) => b.category === ui.buildCategory);
          this.store.setMode('build');
          if (!ui.selectedBuildId && catBuildings.length > 0) {
            this.store.selectBuild(catBuildings[0].id);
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
        // Act at hovered tile or camera center (great for 4K TV Gamepad!)
        const tile = ui.hoveredTile ?? {
          tx: Math.floor(cam.getViewport().x),
          ty: Math.floor(cam.getViewport().y),
        };
        const screen = cam.worldToScreen(tile.tx + 0.5, tile.ty + 0.5);
        const rect = this.hudShell.getGameCanvas().getBoundingClientRect();
        this.handleTapWorld(rect.left + screen.sx, rect.top + screen.sy, false);
        break;
      }
    }
  }

  private selectDockSlot(slotIdx: number): void {
    const ui = this.store.getState();
    this.soundEngine.playUiClick();

    if (ui.mode !== 'build') {
      const crops = this.content.crops.all();
      const crop = crops[slotIdx];
      if (!crop) return;
      if ((this.engine.getState().seeds[crop.id] ?? 0) === 0) {
        this.dispatchCommand({ type: 'BUY_SEED', cropId: crop.id, count: 1 });
      }
      this.store.selectSeed(crop.id);
      this.dispatchCommand({ type: 'SELECT_SEED', cropId: crop.id });
      return;
    }

    const cat: BuildingCategory = ui.buildCategory;
    const buildings = this.content.buildings.all().filter((b) => b.category === cat);
    if (slotIdx < buildings.length) {
      const def = buildings[slotIdx];
      this.store.selectBuild(ui.selectedBuildId === def.id ? null : def.id);
    } else if (cat === 'decor') {
      const cropIdx = slotIdx - buildings.length;
      const crop = this.content.crops.all()[cropIdx];
      if (crop) {
        this.store.selectSeed(crop.id);
        this.dispatchCommand({ type: 'SELECT_SEED', cropId: crop.id });
        this.store.setMode('tend');
      }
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
