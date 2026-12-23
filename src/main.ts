import './ui/styles.css';

import { SoundEngine } from './audio/soundEngine.ts';
import { CROP_DEFS, createInitialState, STRUCTURE_DEFS } from './game/config.ts';
import {
  brewRecipe,
  buildStructure,
  buySeed,
  collectDropsNear,
  dismissDawnSummary,
  drainEvents,
  getTile,
  isCabinTile,
  performTileTap,
  petCat,
  repairCabin,
  salvageStructure,
  startNight,
  stepSimulation,
  stokeHearth,
  triggerHearthSpark,
  upgradeCabin,
  upgradeStructure,
} from './game/simulation.ts';
import { clearStorage, loadFromStorage, saveToStorage } from './game/storage.ts';
import { BrewType, CropType, GameState, Phase, StructureType } from './game/types.ts';
import { GameRenderer, RenderOverlayState } from './render/renderer.ts';
import { HudController, HudViewState, InteractionMode } from './ui/hud.ts';

function formatActionReason(reason: string | undefined, selectedBuild?: StructureType): string | null {
  switch (reason) {
    case 'insufficient_energy':
    case 'no_energy':
      return 'Out of Energy! Brew Cider or start Night to rest.';
    case 'insufficient_resources':
      return 'Not enough resources yet — chop logs, mine rocks, or harvest crops!';
    case 'no_seeds':
      return 'Out of that seed — tap a seed pill below to buy more!';
    case 'locked':
      if (selectedBuild) {
        const req = STRUCTURE_DEFS[selectedBuild].unlockCabinLevel;
        return `Upgrade Cabin to Tier ${req} to unlock ${STRUCTURE_DEFS[selectedBuild].name}!`;
      }
      return 'Upgrade your Cabin to unlock this!';
    case 'blocks_path':
      return 'Keep at least one trail open from the woods to your cabin!';
    case 'monster_present':
      return 'Clear the monster off that spot first!';
    case 'max_level':
      return 'Already upgraded to Max Level!';
    case 'already_active':
      return 'That cozy brew is already active!';
    case 'full_hp':
      return 'Cabin is already at full health!';
    case 'full_warmth':
      return 'The hearth is already roaring warm!';
    case 'spark_cooldown':
      return null;
    case 'no_target':
      return null;
    case 'tile_occupied':
    case 'has_obstacle':
      return 'Clear that spot first before building there.';
    case 'has_crop':
      return 'Harvest or pick an empty tile to build there.';
    case 'invalid_tile':
    case 'not_clearing':
      return 'Choose an open clearing tile inside the woods.';
    default:
      return null;
  }
}

function makeSavePreview(state: GameState | null): HudViewState['savePreview'] {
  if (!state) return null;
  return {
    day: state.day,
    cabinLevel: state.cabin.level,
    nightsSurvived: state.totalNightsSurvived,
  };
}

function bootstrap(): void {
  const root = document.getElementById('app');
  if (!root) {
    throw new Error('Missing #app mount container');
  }

  let savedState = loadFromStorage();
  let state: GameState = savedState ?? createInitialState();
  let hasSave = savedState !== null;
  let showTitle = true;
  let mode: InteractionMode = 'tend';
  let selectedBuild: StructureType = 'candle';
  let inspectedTile: { col: number; row: number } | null = null;
  let hoveredTile: { col: number; row: number } | null = null;
  let dirtySave = false;
  let saveTimer = 0;
  let lastPhase: Phase = state.phase;

  const sound = new SoundEngine();

  const persistNow = (): void => {
    if (showTitle && !hasSave) return;
    if (saveToStorage(state)) {
      hasSave = true;
      savedState = state;
      dirtySave = false;
      saveTimer = 0;
    }
  };

  const markDirty = (immediate = false): void => {
    dirtySave = true;
    if (immediate) {
      persistNow();
    }
  };

  const flushEvents = (): void => {
    const events = drainEvents(state);
    if (events.length === 0) return;
    renderer.consumeEvents(events);
    sound.playEvents(events);
    for (const ev of events) {
      if (ev.kind === 'toast' && ev.text) {
        hud.showToast(ev.text, 'info');
      }
    }
  };

  const getViewState = (): HudViewState => ({
    showTitle,
    hasSave,
    savePreview: makeSavePreview(hasSave ? (showTitle ? (savedState ?? state) : state) : null),
    mode,
    selectedBuild,
    inspectedTile,
    musicMuted: sound.isMusicMuted(),
    sfxMuted: sound.isSfxMuted(),
  });

  const syncHud = (): void => {
    hud.sync(state, getViewState());
  };

  const hud = new HudController(root, {
    onStartNewGame: () => {
      sound.unlock();
      sound.playUiClick();
      state = createInitialState(Date.now() & 0x7fffffff);
      lastPhase = state.phase;
      showTitle = false;
      mode = 'tend';
      selectedBuild = 'candle';
      inspectedTile = null;
      hoveredTile = null;
      hud.closeModals();
      persistNow();
      hud.showToast('Welcome to Hollow Hearth! Tend your cabin before nightfall.', 'good');
      syncHud();
    },

    onContinueGame: () => {
      sound.unlock();
      sound.playUiClick();
      const loaded = loadFromStorage();
      if (loaded) {
        state = loaded;
        lastPhase = state.phase;
        hasSave = true;
      }
      showTitle = false;
      inspectedTile = null;
      hud.closeModals();
      syncHud();
    },

    onSelectMode: (nextMode: InteractionMode) => {
      sound.unlock();
      sound.playUiClick();
      mode = nextMode;
      if (mode === 'build') {
        inspectedTile = null;
      }
      syncHud();
    },

    onSelectSeed: (crop: CropType) => {
      sound.unlock();
      sound.playUiClick();
      state.selectedSeed = crop;
      mode = 'tend';
      syncHud();
    },

    onBuyOrSelectSeed: (crop: CropType) => {
      sound.unlock();
      sound.playUiClick();
      const def = CROP_DEFS[crop];
      if (state.cabin.level < def.unlockCabinLevel) {
        hud.showToast(`Upgrade Cabin to Tier ${def.unlockCabinLevel} for ${def.name}!`, 'warn');
        return;
      }
      if (state.seeds[crop] > 0) {
        state.selectedSeed = crop;
        mode = 'tend';
        syncHud();
        return;
      }
      const res = buySeed(state, crop);
      flushEvents();
      if (res.ok) {
        state.selectedSeed = crop;
        mode = 'tend';
        hud.showToast(`Bought 1 ${def.name} seed!`, 'good');
        markDirty();
      } else {
        hud.showToast(`Need ${def.seedCost} Embers for ${def.name} seed.`, 'warn');
      }
      syncHud();
    },

    onSelectBuild: (type: StructureType) => {
      sound.unlock();
      sound.playUiClick();
      selectedBuild = type;
      mode = 'build';
      inspectedTile = null;
      syncHud();
    },

    onStartNight: () => {
      sound.unlock();
      sound.playUiClick();
      if (state.phase !== 'day') return;
      inspectedTile = null;
      mode = 'tend';
      hud.closeModals();
      const res = startNight(state);
      flushEvents();
      if (res.ok) {
        lastPhase = state.phase;
        hud.showToast(`Night ${state.day} falls! Tap monsters to fling Hearth Sparks!`, 'info');
        markDirty(true);
      }
      syncHud();
    },

    onToggleDayPause: () => {
      sound.unlock();
      sound.playUiClick();
      state.dayPaused = !state.dayPaused;
      hud.showToast(
        state.dayPaused ? 'Chill Mode ON — day timer paused.' : 'Day timer resumed.',
        'info',
      );
      markDirty();
      syncHud();
    },

    onToggleNightSpeed: () => {
      sound.unlock();
      sound.playUiClick();
      state.nightSpeed = state.nightSpeed === 1 ? 2 : 1;
      syncHud();
    },

    onUpgradeInspected: () => {
      sound.unlock();
      sound.playUiClick();
      if (!inspectedTile) return;
      const res = upgradeStructure(state, inspectedTile.col, inspectedTile.row);
      flushEvents();
      if (res.ok) {
        markDirty(true);
      } else {
        const msg = formatActionReason(res.reason);
        if (msg) hud.showToast(msg, 'warn');
      }
      syncHud();
    },

    onSalvageInspected: () => {
      sound.unlock();
      sound.playUiClick();
      if (!inspectedTile) return;
      const res = salvageStructure(state, inspectedTile.col, inspectedTile.row);
      flushEvents();
      if (res.ok) {
        inspectedTile = null;
        markDirty(true);
      } else {
        const msg = formatActionReason(res.reason);
        if (msg) hud.showToast(msg, 'warn');
      }
      syncHud();
    },

    onCloseInspector: () => {
      sound.playUiClick();
      inspectedTile = null;
      syncHud();
    },

    onStokeHearth: () => {
      sound.unlock();
      sound.playUiClick();
      const res = stokeHearth(state);
      flushEvents();
      if (res.ok) {
        markDirty(true);
      } else {
        const msg = formatActionReason(res.reason);
        if (msg) hud.showToast(msg, 'warn');
      }
      syncHud();
    },

    onRepairCabin: () => {
      sound.unlock();
      sound.playUiClick();
      const res = repairCabin(state);
      flushEvents();
      if (res.ok) {
        markDirty(true);
      } else {
        const msg = formatActionReason(res.reason);
        if (msg) hud.showToast(msg, 'warn');
      }
      syncHud();
    },

    onUpgradeCabin: () => {
      sound.unlock();
      sound.playUiClick();
      const res = upgradeCabin(state);
      flushEvents();
      if (res.ok) {
        hud.showToast(`Cabin upgraded to Tier ${state.cabin.level}!`, 'good');
        markDirty(true);
      } else {
        const msg = formatActionReason(res.reason);
        if (msg) hud.showToast(msg, 'warn');
      }
      syncHud();
    },

    onBrew: (brew: BrewType) => {
      sound.unlock();
      sound.playUiClick();
      const res = brewRecipe(state, brew);
      flushEvents();
      if (res.ok) {
        markDirty(true);
      } else {
        const msg = formatActionReason(res.reason);
        if (msg) hud.showToast(msg, 'warn');
      }
      syncHud();
    },

    onPetCat: () => {
      sound.unlock();
      const res = petCat(state);
      flushEvents();
      if (res.ok) {
        markDirty();
      }
      syncHud();
    },

    onDismissDawn: () => {
      sound.unlock();
      sound.playUiClick();
      const res = dismissDawnSummary(state);
      flushEvents();
      if (res.ok) {
        lastPhase = state.phase;
        inspectedTile = null;
        markDirty(true);
      }
      syncHud();
    },

    onToggleMusic: () => {
      sound.unlock();
      sound.setMusicMuted(!sound.isMusicMuted());
      sound.playUiClick();
      syncHud();
    },

    onToggleSfx: () => {
      sound.unlock();
      sound.setSfxMuted(!sound.isSfxMuted());
      sound.playUiClick();
      syncHud();
    },

    onResetSave: () => {
      sound.unlock();
      sound.playUiClick();
      clearStorage();
      state = createInitialState(Date.now() & 0x7fffffff);
      savedState = null;
      hasSave = false;
      lastPhase = state.phase;
      mode = 'tend';
      selectedBuild = 'candle';
      inspectedTile = null;
      hoveredTile = null;
      showTitle = false;
      hud.closeModals();
      persistNow();
      hud.showToast('Started a fresh homestead!', 'good');
      syncHud();
    },
  });

  const canvas = hud.getCanvas();
  const stage = hud.getCanvasStage();
  const renderer = new GameRenderer(canvas);

  const resizeCanvas = (): void => {
    const rect = stage.getBoundingClientRect();
    const w = Math.max(1, Math.floor(rect.width));
    const h = Math.max(1, Math.floor(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    renderer.resize(w, h, dpr);
  };

  resizeCanvas();
  const resizeObserver = new ResizeObserver(() => resizeCanvas());
  resizeObserver.observe(stage);
  window.addEventListener('resize', resizeCanvas);

  // Unlock audio on any first interaction across the page
  const unlockOnce = (): void => {
    sound.unlock();
  };
  window.addEventListener('pointerdown', unlockOnce, { passive: true });

  // Canvas pointer & touch handling
  let pointerDownPos: { x: number; y: number } | null = null;

  const handleCanvasTap = (offsetX: number, offsetY: number): void => {
    if (showTitle || state.phase === 'dawn_summary' || hud.isAnyModalOpen()) {
      return;
    }

    const world = renderer.screenToWorld(offsetX, offsetY);
    if (!world) return;
    const { x, y, col, row } = world;

    const tile = getTile(state, col, row);
    const catDist = Math.hypot(x - state.cat.x, y - state.cat.y);

    // Night interactions
    if (state.phase === 'night') {
      if (mode === 'build') {
        if (tile?.structure) {
          inspectedTile = { col, row };
          sound.playUiClick();
          syncHud();
          return;
        }
        const buildRes = buildStructure(state, col, row, selectedBuild);
        flushEvents();
        if (buildRes.ok) {
          markDirty(true);
        } else {
          const msg = formatActionReason(buildRes.reason, selectedBuild);
          if (msg) hud.showToast(msg, 'warn');
        }
        syncHud();
        return;
      }

      // Collect nearby Ember Drops first
      const collected = collectDropsNear(state, x, y, 1.4);
      if (collected > 0) {
        flushEvents();
        markDirty();
      }

      // Check if player tapped near a monster to launch Hearth Spark
      let nearestMonsterDist = Infinity;
      for (const m of state.monsters) {
        const d = Math.hypot(m.x - x, m.y - y);
        if (d < nearestMonsterDist) nearestMonsterDist = d;
      }

      if (nearestMonsterDist <= 2.35) {
        const sparkRes = triggerHearthSpark(state, x, y);
        flushEvents();
        if (sparkRes.ok) {
          inspectedTile = null;
          syncHud();
          return;
        }
      }

      if (collected > 0) {
        syncHud();
        return;
      }

      // Fallback night taps: inspect tower, open cabin, or pet Bramble
      if (tile?.structure) {
        inspectedTile = { col, row };
        sound.playUiClick();
        syncHud();
        return;
      }
      if (isCabinTile(col, row)) {
        inspectedTile = null;
        sound.playUiClick();
        hud.openCabinModal();
        syncHud();
        return;
      }
      if (catDist <= 0.72) {
        petCat(state);
        flushEvents();
        markDirty();
        syncHud();
        return;
      }

      // Still allow tapping empty space during Night to fire Spark toward closest monster in generous range
      if (state.monsters.length > 0) {
        const sparkRes = triggerHearthSpark(state, x, y);
        flushEvents();
        if (sparkRes.ok) {
          syncHud();
          return;
        }
      }

      if (inspectedTile) {
        inspectedTile = null;
        syncHud();
      }
      return;
    }

    // Day interactions
    if (mode === 'build') {
      if (tile?.structure) {
        inspectedTile = { col, row };
        sound.playUiClick();
        syncHud();
        return;
      }
      const res = buildStructure(state, col, row, selectedBuild);
      flushEvents();
      if (res.ok) {
        inspectedTile = null;
        markDirty(true);
      } else {
        const msg = formatActionReason(res.reason, selectedBuild);
        if (msg) hud.showToast(msg, 'warn');
      }
      syncHud();
      return;
    }

    // Day + Tend mode: pet Bramble if tapped directly on the porch (never steal clicks from crop/farm plots below)
    const tileHasFarmTarget = Boolean(tile?.tilled || tile?.crop || tile?.obstacle || tile?.structure);
    if (catDist <= 0.36 || (catDist <= 0.62 && !tileHasFarmTarget)) {
      inspectedTile = null;
      petCat(state);
      flushEvents();
      markDirty();
      syncHud();
      return;
    }

    // Collect any stray drops if present
    if (state.drops.length > 0 && collectDropsNear(state, x, y, 1.35) > 0) {
      flushEvents();
      markDirty();
      syncHud();
      return;
    }

    const res = performTileTap(state, col, row);
    flushEvents();

    if (res.ok) {
      if (res.reason === 'open_cabin') {
        inspectedTile = null;
        sound.playUiClick();
        hud.openCabinModal();
      } else if (res.reason === 'inspect_structure') {
        inspectedTile = { col, row };
        sound.playUiClick();
      } else {
        inspectedTile = null;
        markDirty();
      }
    } else {
      inspectedTile = null;
      const msg = formatActionReason(res.reason);
      if (msg) hud.showToast(msg, 'warn');
    }
    syncHud();
  };

  canvas.addEventListener('pointerdown', (ev: PointerEvent) => {
    sound.unlock();
    const rect = canvas.getBoundingClientRect();
    pointerDownPos = { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
  });

  canvas.addEventListener('pointerup', (ev: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    const upX = ev.clientX - rect.left;
    const upY = ev.clientY - rect.top;
    if (pointerDownPos) {
      const moved = Math.hypot(upX - pointerDownPos.x, upY - pointerDownPos.y);
      pointerDownPos = null;
      if (moved <= 22) {
        handleCanvasTap(upX, upY);
      }
    } else {
      handleCanvasTap(upX, upY);
    }
  });

  canvas.addEventListener('pointermove', (ev: PointerEvent) => {
    if (ev.pointerType === 'touch') return;
    const rect = canvas.getBoundingClientRect();
    const world = renderer.screenToWorld(ev.clientX - rect.left, ev.clientY - rect.top);
    hoveredTile = world ? { col: world.col, row: world.row } : null;
  });

  canvas.addEventListener('pointerleave', () => {
    hoveredTile = null;
    pointerDownPos = null;
  });

  // Persist save when mobile browser is backgrounded or closed
  const handlePageHide = (): void => {
    if (dirtySave || !showTitle) {
      persistNow();
    }
  };
  window.addEventListener('pagehide', handlePageHide);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      handlePageHide();
    }
  });

  // Main 60fps animation & simulation loop
  let lastNow = performance.now();

  const frame = (now: number): void => {
    const rawDt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000));
    lastNow = now;

    const simActive = !showTitle && !hud.isAnyModalOpen() && state.phase !== 'dawn_summary';
    if (simActive && rawDt > 0) {
      stepSimulation(state, rawDt);
      flushEvents();

      if (state.phase !== lastPhase) {
        lastPhase = state.phase;
        if (state.phase === 'dawn_summary') {
          inspectedTile = null;
          mode = 'tend';
        }
        persistNow();
      }
    }

    // Clear inspected tile if the structure was destroyed during night combat
    if (inspectedTile) {
      const inspected = getTile(state, inspectedTile.col, inspectedTile.row);
      if (!inspected?.structure) {
        inspectedTile = null;
      }
    }

    // Periodic autosave while playing
    if (!showTitle && dirtySave) {
      saveTimer += rawDt;
      if (saveTimer >= 6.0) {
        persistNow();
      }
    }

    sound.updateAmbience(showTitle ? 'day' : state.phase, rawDt);

    const overlay: RenderOverlayState = {
      mode,
      selectedBuild,
      inspectedTile,
      hoveredTile,
    };
    renderer.render(state, overlay, rawDt, now);
    syncHud();

    window.requestAnimationFrame(frame);
  };

  syncHud();
  window.requestAnimationFrame(frame);

  // Register offline PWA service worker in production builds
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // Ignore SW registration failure on restricted origins
      });
    });
  }

  // Expose lightweight read-only debug handle for testing & verification
  const win = window as unknown as {
    __HOLLOW_HEARTH__?: {
      getState: () => GameState;
      getView: () => HudViewState;
    };
  };
  win.__HOLLOW_HEARTH__ = {
    getState: () => state,
    getView: () => getViewState(),
  };
}

bootstrap();
