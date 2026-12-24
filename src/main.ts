import './ui/styles.css';

import { SoundEngine } from './audio/soundEngine.ts';
import {
  CROP_DEFS,
  createInitialState,
  LANDMARK_DEFS,
  STRUCTURE_DEFS,
} from './game/config.ts';
import {
  brewRecipe,
  buildStructure,
  buySeed,
  collectDropsNear,
  cycleTowerTargeting,
  dismissDawnSummary,
  drainEvents,
  getOnboardingMeta,
  getTile,
  getTileActionHint,
  getUpcomingWavePreview,
  isCabinTile,
  notifyCabinOpened,
  performTileTap,
  petCat,
  repairCabin,
  restartOnboarding,
  restoreLandmark,
  salvageStructure,
  skipOnboarding,
  startNight,
  stepSimulation,
  stokeHearth,
  triggerHearthSpark,
  upgradeCabin,
  upgradeStructure,
  useLandmark,
} from './game/simulation.ts';
import {
  clearStorage,
  exportSaveCode,
  importSaveCode,
  loadFromStorage,
  saveToStorage,
} from './game/storage.ts';
import {
  ActionReason,
  BrewType,
  CropType,
  FOREST_GATES,
  GameState,
  Phase,
  ResourceCost,
  StructureType,
} from './game/types.ts';
import { isCompactLandscape, isCompactLayout } from './render/camera.ts';
import { GameRenderer, RenderOverlayState } from './render/renderer.ts';
import {
  BUILD_ORDER,
  HudController,
  HudViewState,
  InteractionMode,
  QualityTier,
  TrackpadMode,
  UiScalePref,
} from './ui/hud.ts';
import { CursorChipData } from './ui/tooltips.ts';

const QUALITY_PREF_KEY = 'hollow_hearth_quality_v2';
const UI_SCALE_PREF_KEY = 'hollow_hearth_uiscale_v2';
const TRACKPAD_PREF_KEY = 'hollow_hearth_trackpad_v2';
const UI_SCALE_ORDER: readonly UiScalePref[] = ['auto', '100', '115', '130', '160'];
const CROP_SWITCH_ORDER: readonly CropType[] = ['pumpkin', 'wispberry', 'boneturnip', 'moonbloom'];

function detectDefaultQuality(): QualityTier {
  try {
    const saved = localStorage.getItem(QUALITY_PREF_KEY);
    if (saved === 'desktop-rich' || saved === 'mobile-crisp') {
      return saved;
    }
  } catch {
    // Ignore storage access failures
  }
  const w = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const h = typeof window !== 'undefined' ? window.innerHeight : 800;
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
  return !isCompactLayout(w, h) && cores >= 4 ? 'desktop-rich' : 'mobile-crisp';
}

function loadUiScalePref(): UiScalePref {
  try {
    const saved = localStorage.getItem(UI_SCALE_PREF_KEY);
    if (
      saved === 'auto' ||
      saved === '100' ||
      saved === '115' ||
      saved === '130' ||
      saved === '160'
    ) {
      return saved;
    }
  } catch {
    // Ignore storage access failures
  }
  return 'auto';
}

function loadTrackpadMode(): TrackpadMode {
  try {
    const saved = localStorage.getItem(TRACKPAD_PREF_KEY);
    if (saved === 'auto' || saved === 'zoom') {
      return saved;
    }
  } catch {
    // Ignore storage access failures
  }
  return 'auto';
}

function computeEffectiveUiScale(pref: UiScalePref, cssWidth: number, cssHeight: number): number {
  if (isCompactLayout(cssWidth, cssHeight)) {
    return 1.0;
  }
  if (pref === '100') return 1.0;
  if (pref === '115') return 1.15;
  if (pref === '130') return 1.3;
  if (pref === '160') return 1.6;
  // Auto scaling: native 4K OLED TV (3840x2160) gets 1.6x 10-foot legibility;
  // 32:9 5120x1440 / 1440p+ gets 1.3x; 1080p/large laptop gets 1.1x.
  if (cssWidth >= 3200 && cssHeight >= 1800) return 1.6;
  if (cssWidth >= 2400 && cssHeight >= 1200) return 1.3;
  if (cssWidth >= 1900 && cssHeight >= 1050) return 1.1;
  return 1.0;
}

function formatActionReason(
  reason: ActionReason | undefined,
  selectedBuild?: StructureType,
): string | null {
  switch (reason) {
    case 'no_energy':
      return 'Out of Energy! Brew Cider, tap Wishing Well, or start Night to rest.';
    case 'insufficient_resources':
      return 'Not enough resources yet — chop logs, mine stone, or harvest crops!';
    case 'no_seeds':
      return 'Out of that seed — click Buy below to grab more!';
    case 'cabin_level_required':
      if (selectedBuild) {
        const req = STRUCTURE_DEFS[selectedBuild].unlockCabinLevel;
        return `Upgrade Cabin to Tier ${req} to unlock ${STRUCTURE_DEFS[selectedBuild].name}!`;
      }
      return 'Upgrade your Cabin to unlock this!';
    case 'blocks_path':
      return 'Keep forest trails open — use Briar Fences to barricade!';
    case 'monster_present':
      return 'Clear the monster off that spot first!';
    case 'obstacle_present':
      return 'Clear that obstacle first before building there.';
    case 'crop_present':
      return 'Harvest or pick an empty tile to build there.';
    case 'occupied':
      return 'That spot already has a structure.';
    case 'landmark_present':
      return 'Ancient Forest Landmarks cannot be built over!';
    case 'invalid_tile':
    case 'out_of_bounds':
    case 'not_interactive':
      return 'Choose an open clearing tile inside the valley.';
    case 'max_level':
      return 'Already upgraded to Max Level!';
    case 'already_active':
      return 'That cozy brew is already active!';
    case 'already_full_hp':
      return 'Cabin is already at full health!';
    case 'already_full_warmth':
      return 'The hearth is already roaring warm!';
    case 'landmark_already_used':
      return 'Already claimed today — refreshes at Dawn!';
    case 'landmark_passive':
      return 'This landmark radiates a permanent passive blessing!';
    case 'landmark_not_restored':
      return 'Restore this landmark first!';
    case 'cooldown':
    case 'no_target':
    case 'already_watered':
      return null;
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

function autoSwitchSeedIfEmpty(state: GameState): void {
  if (state.seeds[state.selectedSeed] > 0) return;
  for (const crop of CROP_SWITCH_ORDER) {
    if (
      state.cabin.level >= CROP_DEFS[crop].unlockCabinLevel &&
      state.seeds[crop] > 0
    ) {
      state.selectedSeed = crop;
      return;
    }
  }
}

function formatCompactCostForChip(cost: ResourceCost | undefined): string {
  if (!cost) return '';
  const parts: string[] = [];
  if (cost.wood) parts.push(`${cost.wood}🪵`);
  if (cost.stone) parts.push(`${cost.stone}🪨`);
  if (cost.embers) parts.push(`${cost.embers}✨`);
  if (cost.pumpkins) parts.push(`${cost.pumpkins}🎃`);
  if (cost.ghostberries) parts.push(`${cost.ghostberries}🫐`);
  if (cost.moonblooms) parts.push(`${cost.moonblooms}🌙`);
  return parts.join(' ');
}

function buildCursorChip(
  state: GameState,
  col: number,
  row: number,
  mode: InteractionMode,
  selectedBuild: StructureType,
): CursorChipData | null {
  const hint = getTileActionHint(state, col, row, mode, selectedBuild);
  if (hint.action === 'none') return null;

  const iconMap: Record<string, string> = {
    harvest: '🌾',
    water: '💧',
    plant: '🌱',
    till: '⛏️',
    chop: '🪓',
    mine: '⛏️',
    clear_bramble: '✂️',
    open_cabin: '🏡',
    inspect_structure: '🔍',
    restore_landmark: '✨',
    use_landmark: '✨',
    inspect_landmark: '🗿',
    pet_cat: '🐈‍⬛',
    build: '🔨',
    spark: '✨',
  };
  const icon = iconMap[hint.action] ?? '';
  const main = icon ? `${icon} ${hint.label}` : hint.label;
  const subParts: string[] = [];
  if (hint.energyCost > 0) subParts.push(`${hint.energyCost}⚡`);
  const costStr = formatCompactCostForChip(hint.cost);
  if (costStr) subParts.push(costStr);
  if (hint.sublabel) subParts.push(hint.sublabel);
  return {
    main,
    sub: subParts.length > 0 ? subParts.join(' · ') : undefined,
    blocked: !hint.affordable,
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
  let lastPointerClient = { x: 0, y: 0, overCanvas: false };
  let qualityTier: QualityTier = detectDefaultQuality();
  let uiScalePref: UiScalePref = loadUiScalePref();
  let effectiveUiScale = computeEffectiveUiScale(
    uiScalePref,
    typeof window !== 'undefined' ? window.innerWidth : 1280,
    typeof window !== 'undefined' ? window.innerHeight : 800,
  );
  let trackpadMode: TrackpadMode = loadTrackpadMode();
  let touchInputActive = false;
  let lastTouchEventAt = -10000;
  let lastCompactState =
    typeof window !== 'undefined'
      ? isCompactLayout(window.innerWidth, window.innerHeight)
      : false;
  let minimapVisible = !lastCompactState;
  let userToggledMinimap = false;
  let wavePreviewHovered = false;
  let wavePreviewPinned = false;
  let dirtySave = false;
  let saveTimer = 0;
  let lastPhase: Phase = state.phase;
  let duskWarnedDay = 0;

  const applyUiScale = (w: number, h: number): void => {
    effectiveUiScale = computeEffectiveUiScale(uiScalePref, w, h);
    document.documentElement.style.setProperty('--ui-scale', String(effectiveUiScale));
  };
  applyUiScale(
    typeof window !== 'undefined' ? window.innerWidth : 1280,
    typeof window !== 'undefined' ? window.innerHeight : 800,
  );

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

  const getViewState = (): HudViewState => ({
    showTitle,
    hasSave,
    savePreview: makeSavePreview(hasSave ? (showTitle ? (savedState ?? state) : state) : null),
    mode,
    selectedBuild,
    inspectedTile,
    musicMuted: sound.isMusicMuted(),
    sfxMuted: sound.isSfxMuted(),
    musicVolume: sound.getMusicVolume(),
    sfxVolume: sound.getSfxVolume(),
    qualityTier,
    uiScalePref,
    effectiveUiScale,
    trackpadMode,
    touchInputActive,
    minimapVisible,
    wavePreviewPinned,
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
      duskWarnedDay = 0;
      showTitle = false;
      mode = 'tend';
      selectedBuild = 'candle';
      inspectedTile = null;
      hoveredTile = null;
      wavePreviewPinned = false;
      hud.closeDrawers();
      renderer.invalidateTerrain();
      renderer.getCamera().resetToCabin();
      persistNow();
      hud.showToast('Welcome to the Autumn Valley! Harvest the ripe pumpkin by your porch.', 'good');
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
      hud.closeDrawers();
      renderer.invalidateTerrain();
      renderer.getCamera().resetToCabin();
      // Immediately persist migrated v1 -> v2 save under hollow_hearth_save_v2
      persistNow();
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
        hud.showToast(`Bought 1 ${def.name} seed (-${def.seedCost}✨)!`, 'good');
        markDirty();
      } else {
        hud.showToast(`Need ${def.seedCost}✨ for ${def.name} seed.`, 'warn');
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
      wavePreviewPinned = false;
      hud.closeDrawers();
      const res = startNight(state);
      flushEvents();
      if (res.ok) {
        lastPhase = state.phase;
        playNightGateHorn();
        hud.showToast(`Night ${state.day} falls! Click or tap monsters for Hearth Sparks!`, 'info');
        markDirty(true);
      }
      syncHud();
    },

    onTogglePause: () => {
      sound.unlock();
      sound.playUiClick();
      if (state.phase === 'night') {
        state.nightPaused = !state.nightPaused;
        hud.showToast(state.nightPaused ? 'Night defense paused.' : 'Night defense resumed.', 'info');
      } else {
        state.dayPaused = !state.dayPaused;
        hud.showToast(
          state.dayPaused ? 'Chill Mode ON — day timer paused.' : 'Day timer resumed.',
          'info',
        );
      }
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
        renderer.invalidateTerrain();
        markDirty(true);
      } else {
        const msg = formatActionReason(res.reason);
        if (msg) hud.showToast(msg, 'warn');
      }
      syncHud();
    },

    onCycleTargetingInspected: () => {
      sound.unlock();
      sound.playUiClick();
      if (!inspectedTile) return;
      const res = cycleTowerTargeting(state, inspectedTile.col, inspectedTile.row);
      flushEvents();
      if (res.ok) {
        markDirty();
      }
      syncHud();
    },

    onRestoreLandmark: () => {
      sound.unlock();
      sound.playUiClick();
      if (!inspectedTile) return;
      const tile = getTile(state, inspectedTile.col, inspectedTile.row);
      const lmType = tile?.landmark?.type;
      const res = restoreLandmark(state, inspectedTile.col, inspectedTile.row);
      flushEvents();
      if (res.ok) {
        if (lmType) {
          hud.showToast(`Restored ${LANDMARK_DEFS[lmType].name}!`, 'good');
        }
        markDirty(true);
      } else {
        const msg = formatActionReason(res.reason);
        if (msg) hud.showToast(msg, 'warn');
      }
      syncHud();
    },

    onUseLandmark: () => {
      sound.unlock();
      sound.playUiClick();
      if (!inspectedTile) return;
      const res = useLandmark(state, inspectedTile.col, inspectedTile.row);
      flushEvents();
      if (res.ok) {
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

    onCabinOpened: () => {
      notifyCabinOpened(state);
      flushEvents();
      markDirty();
      syncHud();
    },

    onSkipOnboarding: () => {
      sound.unlock();
      sound.playUiClick();
      skipOnboarding(state);
      flushEvents();
      hud.showToast('Guided hints skipped — replay anytime in Settings.', 'info');
      markDirty(true);
      syncHud();
    },

    onRestartOnboarding: () => {
      sound.unlock();
      sound.playUiClick();
      restartOnboarding(state);
      flushEvents();
      hud.showToast('Guided hints re-enabled!', 'good');
      markDirty(true);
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
        renderer.invalidateTerrain();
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

    onSetMusicVolume: (v: number) => {
      sound.unlock();
      sound.setMusicVolume(v);
      syncHud();
    },

    onSetSfxVolume: (v: number) => {
      sound.unlock();
      sound.setSfxVolume(v);
      syncHud();
    },

    onToggleQualityTier: () => {
      sound.unlock();
      sound.playUiClick();
      qualityTier = qualityTier === 'desktop-rich' ? 'mobile-crisp' : 'desktop-rich';
      try {
        localStorage.setItem(QUALITY_PREF_KEY, qualityTier);
      } catch {
        // Ignore storage errors
      }
      hud.showToast(
        qualityTier === 'desktop-rich'
          ? 'Atmosphere set to Desktop Rich.'
          : 'Atmosphere set to Mobile Crisp.',
        'info',
      );
      syncHud();
    },

    onCycleUiScale: () => {
      sound.unlock();
      sound.playUiClick();
      const idx = UI_SCALE_ORDER.indexOf(uiScalePref);
      uiScalePref = UI_SCALE_ORDER[(idx + 1) % UI_SCALE_ORDER.length];
      try {
        localStorage.setItem(UI_SCALE_PREF_KEY, uiScalePref);
      } catch {
        // Ignore storage errors
      }
      applyUiScale(window.innerWidth, window.innerHeight);
      const pct = Math.round(effectiveUiScale * 100);
      hud.showToast(
        uiScalePref === 'auto'
          ? `UI Scale: Auto (${pct}%)`
          : `UI Scale set to ${pct}%`,
        'info',
      );
      syncHud();
    },

    onToggleTrackpadMode: () => {
      sound.unlock();
      sound.playUiClick();
      trackpadMode = trackpadMode === 'auto' ? 'zoom' : 'auto';
      try {
        localStorage.setItem(TRACKPAD_PREF_KEY, trackpadMode);
      } catch {
        // Ignore storage errors
      }
      hud.showToast(
        trackpadMode === 'auto'
          ? 'Trackpad: 2-finger scroll pans & pinch zooms.'
          : 'Trackpad: Scroll wheel zooms directly.',
        'info',
      );
      syncHud();
    },

    onExportSaveCode: () => exportSaveCode(state),

    onImportSaveCode: (rawCode: string) => {
      sound.unlock();
      const imported = importSaveCode(rawCode);
      if (!imported) {
        hud.showToast('Invalid save code — check that the full HH2:... text was pasted.', 'warn');
        return false;
      }
      state = imported;
      lastPhase = state.phase;
      duskWarnedDay = 0;
      showTitle = false;
      mode = 'tend';
      inspectedTile = null;
      hoveredTile = null;
      wavePreviewPinned = false;
      renderer.invalidateTerrain();
      renderer.getCamera().resetToCabin();
      persistNow();
      hud.showToast(
        `Restored Day ${state.day} Homestead (Cabin Lv ${state.cabin.level})!`,
        'good',
      );
      syncHud();
      return true;
    },

    onToggleMinimap: () => {
      sound.unlock();
      sound.playUiClick();
      minimapVisible = !minimapVisible;
      userToggledMinimap = true;
      syncHud();
    },

    onToggleWavePreviewPin: () => {
      sound.unlock();
      sound.playUiClick();
      wavePreviewPinned = !wavePreviewPinned;
      syncHud();
    },

    onWavePreviewHoverChange: (active: boolean) => {
      wavePreviewHovered = active;
    },

    onZoomStep: (deltaSign: 1 | -1) => {
      sound.unlock();
      sound.playUiClick();
      renderer.getCamera().zoomStep(deltaSign);
    },

    onResetCamera: () => {
      sound.unlock();
      sound.playUiClick();
      renderer.getCamera().resetToCabin();
    },

    onNavigateMinimap: (wx: number, wy: number, immediate: boolean) => {
      if (immediate) {
        renderer.getCamera().setCenterImmediate(wx, wy);
      } else {
        renderer.getCamera().focusOn(wx, wy);
      }
    },

    onHoverTick: () => {
      sound.playHoverTick();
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
      wavePreviewPinned = false;
      showTitle = false;
      hud.closeDrawers();
      renderer.invalidateTerrain();
      renderer.getCamera().resetToCabin();
      persistNow();
      hud.showToast('Started a fresh homestead!', 'good');
      syncHud();
    },
  });

  const canvas = hud.getCanvas();
  const stage = hud.getCanvasStage();
  const renderer = new GameRenderer(canvas);

  const flushEvents = (): void => {
    const events = drainEvents(state);
    if (events.length === 0) return;
    renderer.consumeEvents(events);
    const cam = renderer.getCamera();
    sound.playEvents(events, cam.getViewport().x, cam.getHalfVisibleCols());
    for (const ev of events) {
      if (ev.kind === 'toast' && ev.text) {
        hud.showToast(ev.text, 'info');
      }
      if (ev.kind === 'till' || ev.kind === 'build' || ev.kind === 'salvage') {
        renderer.invalidateTerrain();
      }
    }
  };

  const playNightGateHorn = (): void => {
    const preview = getUpcomingWavePreview(state);
    if (preview.gates.length === 0) return;
    let sumX = 0;
    for (const g of preview.gates) {
      const fg = FOREST_GATES[g.gateIndex];
      sumX += fg ? fg.col + 0.5 : 9.5;
    }
    const avgX = sumX / preview.gates.length;
    const cam = renderer.getCamera();
    const pan = (avgX - cam.getViewport().x) / Math.max(2, cam.getHalfVisibleCols());
    sound.playWaveGateHorn(pan);
  };

  const resizeCanvas = (): void => {
    const rect = stage.getBoundingClientRect();
    const w = Math.max(1, Math.floor(rect.width));
    const h = Math.max(1, Math.floor(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const compact = isCompactLayout(w, h);
    applyUiScale(w, h);
    if (compact !== lastCompactState) {
      lastCompactState = compact;
      if (!userToggledMinimap) {
        minimapVisible = !compact;
      } else if (compact) {
        // Collapse minimap safely on phone rotation into compact layout
        minimapVisible = false;
      }
    }
    renderer.resize(w, h, dpr, compact);
    syncHud();
  };

  resizeCanvas();
  renderer.getCamera().resetToCabin();
  if (typeof ResizeObserver !== 'undefined') {
    const resizeObserver = new ResizeObserver(() => resizeCanvas());
    resizeObserver.observe(stage);
  }
  window.addEventListener('resize', resizeCanvas);

  // Unlock Web Audio & track hybrid touch vs mouse/trackpad dynamically on ANY viewport width (e.g. OLED touchscreen laptop)
  const handleGlobalPointer = (ev: PointerEvent): void => {
    if (ev.type === 'pointerdown') {
      sound.unlock();
    }
    const now = performance.now();
    if (ev.pointerType === 'touch') {
      lastTouchEventAt = now;
      if (!touchInputActive) {
        touchInputActive = true;
        hud.setTouchInputActive(true);
        syncHud();
      }
    } else if (ev.pointerType === 'mouse' && now - lastTouchEventAt > 700) {
      if (touchInputActive) {
        touchInputActive = false;
        hud.setTouchInputActive(false);
        syncHud();
      }
    }
  };
  window.addEventListener('pointerdown', handleGlobalPointer, { capture: true, passive: true });
  window.addEventListener('pointermove', handleGlobalPointer, { capture: true, passive: true });

  // Prevent browser right-click menu on canvas (Right-click = pan / cancel)
  canvas.addEventListener('contextmenu', (ev: MouseEvent) => {
    ev.preventDefault();
  });

  // Smoothly nudge camera on portrait mobile so bottom inspector never overlaps inspected tile
  const nudgeCameraForMobileInspector = (col: number, row: number): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (!isCompactLayout(w, h) || isCompactLandscape(w, h)) return;
    const cam = renderer.getCamera();
    const screenPt = cam.worldToScreen(col + 0.5, row + 0.5);
    const vp = cam.getViewport();
    if (screenPt.y > vp.cssHeight * 0.52) {
      cam.focusOn(col + 0.5, row + 2.2);
    }
  };

  // =========================================================================
  // CANVAS TAP / ACTION HANDLER (WITH NIGHT CLICK-THROUGH GUARD & LANDMARKS)
  // =========================================================================

  const handleCanvasTap = (offsetX: number, offsetY: number): void => {
    if (showTitle || state.phase === 'dawn_summary' || hud.isBlockingDrawerOpen()) {
      return;
    }

    // 1. Clickable off-screen threat / active-gate edge indicators take priority
    const edgeHit = renderer.hitTestEdgeIndicator(offsetX, offsetY);
    if (edgeHit) {
      sound.playUiClick();
      renderer.getCamera().focusOn(edgeHit.worldX, edgeHit.worldY);
      return;
    }

    const world = renderer.screenToWorld(offsetX, offsetY);
    if (!world) return;
    const { x, y, col, row } = world;
    const tile = getTile(state, col, row);
    const catDist = Math.hypot(x - state.cat.x, y - state.cat.y);

    // 2. NIGHT INTERACTIONS
    if (state.phase === 'night') {
      if (mode === 'build') {
        if (tile?.structure || tile?.landmark) {
          inspectedTile = { col, row };
          sound.playUiClick();
          nudgeCameraForMobileInspector(col, row);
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
      const collected = collectDropsNear(state, x, y, 1.7);
      if (collected > 0) {
        flushEvents();
        markDirty();
      }

      // CRITICAL LIVE BUG FIX (#8): Check proximity to ANY live monster first!
      let nearestMonsterDist = Infinity;
      for (const m of state.monsters) {
        if (m.hp <= 0) continue;
        const d = Math.hypot(m.x - x, m.y - y);
        if (d < nearestMonsterDist) nearestMonsterDist = d;
      }

      if (nearestMonsterDist <= 2.35) {
        const sparkRes = triggerHearthSpark(state, x, y);
        flushEvents();
        if (sparkRes.ok) {
          inspectedTile = null;
        } else if (sparkRes.reason === 'cooldown') {
          hud.pulseSparkCooldown();
        }
        syncHud();
        // NEVER fall through to Cabin Modal or Structure Inspector near a live monster!
        return;
      }

      if (collected > 0) {
        syncHud();
        return;
      }

      // Safe non-combat night taps (far from monsters)
      if (tile?.structure || tile?.landmark) {
        inspectedTile = { col, row };
        sound.playUiClick();
        nudgeCameraForMobileInspector(col, row);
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

      // Generous fallback: clicking open valley at night casts Hearth Spark toward nearest threat
      if (state.monsters.length > 0) {
        const sparkRes = triggerHearthSpark(state, x, y);
        flushEvents();
        if (sparkRes.ok) {
          inspectedTile = null;
          syncHud();
          return;
        }
        if (sparkRes.reason === 'cooldown') {
          hud.pulseSparkCooldown();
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

    // 3. DAY BUILD MODE
    if (mode === 'build') {
      if (tile?.structure || tile?.landmark) {
        inspectedTile = { col, row };
        sound.playUiClick();
        nudgeCameraForMobileInspector(col, row);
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

    // 4. DAY TEND MODE — Pet Bramble directly on porch (never steal farm plot clicks)
    const tileHasFarmTarget = Boolean(
      tile?.tilled || tile?.crop || tile?.obstacle || tile?.structure || tile?.landmark,
    );
    if (catDist <= 0.42 || (catDist <= 0.65 && !tileHasFarmTarget)) {
      inspectedTile = null;
      petCat(state);
      flushEvents();
      markDirty();
      syncHud();
      return;
    }

    // Collect any stray drops if present
    if (state.drops.length > 0 && collectDropsNear(state, x, y, 1.7) > 0) {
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
      } else if (res.reason === 'inspect_structure' || res.reason === 'inspect_landmark') {
        inspectedTile = { col, row };
        sound.playUiClick();
        nudgeCameraForMobileInspector(col, row);
      } else {
        if (res.reason === 'planted') {
          autoSwitchSeedIfEmpty(state);
        }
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

  // =========================================================================
  // DUAL-PLATFORM POINTER, PINCH-ZOOM, INERTIAL PAN & PAINT-TEND INPUT
  // =========================================================================

  // Active touch map for conflict-free 1-finger pan vs 2-finger pinch
  const activeTouches = new Map<number, { x: number; y: number }>();
  let touchStartPos: { x: number; y: number } | null = null;
  let touchDragged = false;
  let pinchActive = false;
  let prevPinchDist = 0;
  let prevPinchMid = { x: 0, y: 0 };
  let panVelX = 0;
  let panVelY = 0;
  let lastMoveTime = 0;

  // Desktop mouse drag states
  let mouseDownButton: number | null = null;
  let mouseDownPos: { x: number; y: number } | null = null;
  let mouseLastPos: { x: number; y: number } | null = null;
  let mousePanning = false;
  let mouseMovedDist = 0;
  let spaceHeld = false;
  let spaceDragged = false;

  // Desktop safe hold-drag paint-tend across tilled farm plots
  let paintTendActive = false;
  const paintVisited = new Set<string>();

  const tryPaintTendTile = (offsetX: number, offsetY: number): boolean => {
    if (
      showTitle ||
      state.phase !== 'day' ||
      mode !== 'tend' ||
      hud.isBlockingDrawerOpen()
    ) {
      return false;
    }
    const world = renderer.screenToWorld(offsetX, offsetY);
    if (!world) return false;
    const key = `${world.col},${world.row}`;
    if (paintVisited.has(key)) return false;

    const hint = getTileActionHint(state, world.col, world.row, 'tend', selectedBuild);
    // Only sweep safe 0-energy crop actions (harvest / water / plant) — never chop/till accidentally!
    if (hint.action !== 'harvest' && hint.action !== 'water' && hint.action !== 'plant') {
      return false;
    }

    paintVisited.add(key);
    const res = performTileTap(state, world.col, world.row);
    flushEvents();
    if (res.ok) {
      if (res.reason === 'planted') {
        autoSwitchSeedIfEmpty(state);
      }
      inspectedTile = null;
      markDirty();
      syncHud();
      return true;
    }
    return false;
  };

  canvas.addEventListener('pointerdown', (ev: PointerEvent) => {
    sound.unlock();
    const rect = canvas.getBoundingClientRect();
    const ox = ev.clientX - rect.left;
    const oy = ev.clientY - rect.top;

    if (ev.pointerType === 'touch') {
      activeTouches.set(ev.pointerId, { x: ox, y: oy });
      try {
        canvas.setPointerCapture(ev.pointerId);
      } catch {
        // Ignore capture failure
      }

      if (activeTouches.size === 1 && !pinchActive) {
        touchStartPos = { x: ox, y: oy };
        touchDragged = false;
        panVelX = 0;
        panVelY = 0;
        lastMoveTime = performance.now();
      } else if (activeTouches.size >= 2) {
        // Immediately enter pinch mode & cancel any pending single-finger tap!
        pinchActive = true;
        touchDragged = true;
        touchStartPos = null;
        panVelX = 0;
        panVelY = 0;
        const pts = Array.from(activeTouches.values());
        prevPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        prevPinchMid = {
          x: (pts[0].x + pts[1].x) * 0.5,
          y: (pts[0].y + pts[1].y) * 0.5,
        };
      }
      return;
    }

    // Desktop Mouse / Pen
    mouseDownButton = ev.button;
    mouseDownPos = { x: ox, y: oy };
    mouseLastPos = { x: ox, y: oy };
    mouseMovedDist = 0;
    panVelX = 0;
    panVelY = 0;
    lastMoveTime = performance.now();

    const isPanGesture = ev.button === 1 || ev.button === 2 || (ev.button === 0 && spaceHeld);
    mousePanning = isPanGesture;
    paintTendActive = false;
    paintVisited.clear();

    if (ev.button === 0 && !spaceHeld && state.phase === 'day' && mode === 'tend') {
      const world = renderer.screenToWorld(ox, oy);
      if (world) {
        const hint = getTileActionHint(state, world.col, world.row, 'tend', selectedBuild);
        if (hint.action === 'harvest' || hint.action === 'water' || hint.action === 'plant') {
          paintTendActive = true;
        }
      }
    }
  });

  canvas.addEventListener('pointermove', (ev: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    const ox = ev.clientX - rect.left;
    const oy = ev.clientY - rect.top;
    const now = performance.now();

    if (ev.pointerType === 'touch') {
      const prev = activeTouches.get(ev.pointerId);
      if (!prev) return;
      activeTouches.set(ev.pointerId, { x: ox, y: oy });

      if (activeTouches.size >= 2) {
        pinchActive = true;
        touchDragged = true;
        const pts = Array.from(activeTouches.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const mid = {
          x: (pts[0].x + pts[1].x) * 0.5,
          y: (pts[0].y + pts[1].y) * 0.5,
        };
        const cam = renderer.getCamera();
        cam.panByScreenDelta(mid.x - prevPinchMid.x, mid.y - prevPinchMid.y);
        if (prevPinchDist > 8 && dist > 8) {
          cam.zoomAtScreenPoint(dist / prevPinchDist, mid.x, mid.y);
        }
        prevPinchDist = dist;
        prevPinchMid = mid;
        return;
      }

      if (activeTouches.size === 1 && !pinchActive) {
        const dx = ox - prev.x;
        const dy = oy - prev.y;
        if (!touchDragged && touchStartPos) {
          const moved = Math.hypot(ox - touchStartPos.x, oy - touchStartPos.y);
          if (moved > 14) {
            touchDragged = true;
          }
        }
        if (touchDragged) {
          renderer.getCamera().panByScreenDelta(dx, dy);
          const dt = Math.max(0.008, (now - lastMoveTime) / 1000);
          panVelX = panVelX * 0.5 + (dx / dt) * 0.5;
          panVelY = panVelY * 0.5 + (dy / dt) * 0.5;
          lastMoveTime = now;
        }
      }
      return;
    }

    // Desktop hover tracking & cursor action chip
    lastPointerClient = { x: ev.clientX, y: ev.clientY, overCanvas: true };
    const world = renderer.screenToWorld(ox, oy);
    hoveredTile = world ? { col: world.col, row: world.row } : null;

    if (mouseDownPos && mouseLastPos) {
      const dx = ox - mouseLastPos.x;
      const dy = oy - mouseLastPos.y;
      mouseMovedDist = Math.hypot(ox - mouseDownPos.x, oy - mouseDownPos.y);
      mouseLastPos = { x: ox, y: oy };

      if (mousePanning) {
        if (spaceHeld && mouseMovedDist > 5) {
          spaceDragged = true;
        }
        renderer.getCamera().panByScreenDelta(dx, dy);
        const dt = Math.max(0.008, (now - lastMoveTime) / 1000);
        panVelX = panVelX * 0.5 + (dx / dt) * 0.5;
        panVelY = panVelY * 0.5 + (dy / dt) * 0.5;
        lastMoveTime = now;
        hud.updateCursorChip(0, 0, null);
        return;
      }

      if (paintTendActive && mouseMovedDist > 10) {
        // Trigger initial tile on drag entry as well as swept tiles
        if (paintVisited.size === 0) {
          tryPaintTendTile(mouseDownPos.x, mouseDownPos.y);
        }
        tryPaintTendTile(ox, oy);
      }
    }

    if (hoveredTile && !showTitle && state.phase !== 'dawn_summary') {
      const chip = buildCursorChip(state, hoveredTile.col, hoveredTile.row, mode, selectedBuild);
      hud.updateCursorChip(ev.clientX, ev.clientY, chip);
    } else {
      hud.updateCursorChip(0, 0, null);
    }
  });

  const handlePointerFinish = (ev: PointerEvent): void => {
    const rect = canvas.getBoundingClientRect();
    const ox = ev.clientX - rect.left;
    const oy = ev.clientY - rect.top;

    if (ev.pointerType === 'touch') {
      activeTouches.delete(ev.pointerId);
      try {
        if (canvas.hasPointerCapture(ev.pointerId)) {
          canvas.releasePointerCapture(ev.pointerId);
        }
      } catch {
        // Ignore release errors
      }

      if (activeTouches.size === 0) {
        if (!pinchActive && !touchDragged && touchStartPos) {
          handleCanvasTap(ox, oy);
        } else if (!pinchActive && touchDragged) {
          if (performance.now() - lastMoveTime < 80) {
            renderer.getCamera().fling(panVelX, panVelY);
          }
        }
        pinchActive = false;
        touchDragged = false;
        touchStartPos = null;
      }
      return;
    }

    const btn = mouseDownButton;
    const wasPanning = mousePanning;
    const moved = mouseMovedDist;
    const didPaint = paintVisited.size > 0;

    mouseDownButton = null;
    mouseDownPos = null;
    mouseLastPos = null;
    mousePanning = false;
    paintTendActive = false;
    paintVisited.clear();

    if (btn === 2) {
      if (moved <= 6) {
        // Right-click tap cancels Build mode or closes Inspector
        if (mode === 'build') {
          mode = 'tend';
          sound.playUiClick();
          syncHud();
        } else if (inspectedTile) {
          inspectedTile = null;
          sound.playUiClick();
          syncHud();
        }
      } else if (wasPanning && performance.now() - lastMoveTime < 80) {
        renderer.getCamera().fling(panVelX, panVelY);
      }
      return;
    }

    if (wasPanning) {
      if (moved > 6 && performance.now() - lastMoveTime < 80) {
        renderer.getCamera().fling(panVelX, panVelY);
      }
      return;
    }

    if (btn === 0 && !didPaint && moved <= 8) {
      handleCanvasTap(ox, oy);
    }
  };

  canvas.addEventListener('pointerup', handlePointerFinish);
  canvas.addEventListener('pointercancel', handlePointerFinish);

  canvas.addEventListener('pointerleave', () => {
    hoveredTile = null;
    lastPointerClient.overCanvas = false;
    hud.updateCursorChip(0, 0, null);
  });

  // Laptop trackpad pinch-to-zoom (ctrl+wheel), 2-finger pan, & discrete mouse-wheel cursor zoom
  canvas.addEventListener(
    'wheel',
    (ev: WheelEvent) => {
      if (showTitle || hud.isBlockingDrawerOpen()) return;
      ev.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const ox = ev.clientX - rect.left;
      const oy = ev.clientY - rect.top;
      const cam = renderer.getCamera();

      // 1. Trackpad pinch-to-zoom (browsers synthesize ctrlKey + fractional deltaY)
      if (ev.ctrlKey) {
        const clampedDy = Math.max(-80, Math.min(80, ev.deltaY));
        const factor = Math.max(0.78, Math.min(1.28, Math.exp(-clampedDy * 0.012)));
        cam.zoomAtScreenPoint(factor, ox, oy);
        return;
      }

      // 2. Two-finger laptop trackpad scroll pan (smooth pixel-mode events)
      const looksLikeTrackpadPan =
        trackpadMode === 'auto' &&
        ev.deltaMode === 0 &&
        (Math.abs(ev.deltaX) > 0 || (Math.abs(ev.deltaY) > 0 && Math.abs(ev.deltaY) < 42));

      if (looksLikeTrackpadPan) {
        cam.panByScreenDelta(-ev.deltaX, -ev.deltaY);
        return;
      }

      // 3. Discrete mouse wheel (or explicit Wheel Zoom mode)
      const normalizedDy = ev.deltaMode === 1 ? ev.deltaY * 32 : ev.deltaY;
      const clampedDy = Math.max(-160, Math.min(160, normalizedDy));
      const factor = Math.max(0.8, Math.min(1.25, Math.exp(-clampedDy * 0.0014)));
      cam.zoomAtScreenPoint(factor, ox, oy);
    },
    { passive: false },
  );

  // =========================================================================
  // FULL DESKTOP KEYBOARD CONTROLS & CONTINUOUS WASD / ARROW PANNING
  // =========================================================================

  const heldKeys = new Set<string>();

  window.addEventListener('keydown', (ev: KeyboardEvent) => {
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const tag = (ev.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    const code = ev.code;
    const key = ev.key.toLowerCase();

    // Continuous pan keys
    if (
      code === 'KeyW' ||
      code === 'KeyA' ||
      code === 'KeyS' ||
      code === 'KeyD' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight'
    ) {
      if (!showTitle && !hud.isBlockingDrawerOpen()) {
        heldKeys.add(code);
      }
      return;
    }

    if (code === 'Space') {
      if (showTitle || state.phase === 'dawn_summary') return;
      ev.preventDefault();
      if (!spaceHeld) {
        spaceHeld = true;
        spaceDragged = false;
      }
      return;
    }

    if (ev.repeat) return;

    // Escape layered dismiss (works even when drawer is open)
    if (ev.key === 'Escape') {
      if (hud.hasOpenDrawer()) {
        hud.closeDrawers();
        sound.playUiClick();
      } else if (inspectedTile) {
        inspectedTile = null;
        sound.playUiClick();
      } else if (mode === 'build') {
        mode = 'tend';
        sound.playUiClick();
      }
      syncHud();
      return;
    }

    if (showTitle || state.phase === 'dawn_summary') return;

    if (key === 'c') {
      sound.unlock();
      sound.playUiClick();
      hud.toggleCabinDrawer();
      syncHud();
      return;
    }
    if (key === 'g') {
      sound.unlock();
      sound.playUiClick();
      hud.toggleGuideDrawer();
      syncHud();
      return;
    }
    if (key === 'm') {
      sound.unlock();
      sound.playUiClick();
      minimapVisible = !minimapVisible;
      syncHud();
      return;
    }

    if (hud.isBlockingDrawerOpen()) return;

    if (key === 't') {
      sound.unlock();
      sound.playUiClick();
      mode = 'tend';
      syncHud();
      return;
    }
    if (key === 'b') {
      sound.unlock();
      sound.playUiClick();
      mode = 'build';
      inspectedTile = null;
      syncHud();
      return;
    }
    if (ev.key === 'Tab') {
      ev.preventDefault();
      sound.unlock();
      sound.playUiClick();
      mode = mode === 'tend' ? 'build' : 'tend';
      if (mode === 'build') inspectedTile = null;
      syncHud();
      return;
    }
    if (key === 'h' || ev.key === 'Home') {
      sound.unlock();
      sound.playUiClick();
      renderer.getCamera().resetToCabin();
      return;
    }
    if (ev.key === '+' || ev.key === '=') {
      renderer.getCamera().zoomStep(1);
      return;
    }
    if (ev.key === '-' || ev.key === '_') {
      renderer.getCamera().zoomStep(-1);
      return;
    }
    if (key === 'f' && state.phase === 'night') {
      sound.unlock();
      sound.playUiClick();
      state.nightSpeed = state.nightSpeed === 1 ? 2 : 1;
      syncHud();
      return;
    }
    if (key === 'n' && state.phase === 'day') {
      sound.unlock();
      sound.playUiClick();
      hud.triggerStartNightAction();
      return;
    }

    // Inspector hotkeys (U = Upgrade / Restore / Use, R = Targeting, Del = Salvage)
    if (inspectedTile) {
      const tile = getTile(state, inspectedTile.col, inspectedTile.row);
      if (key === 'u') {
        sound.unlock();
        sound.playUiClick();
        if (tile?.landmark) {
          const res = tile.landmark.restored
            ? useLandmark(state, inspectedTile.col, inspectedTile.row)
            : restoreLandmark(state, inspectedTile.col, inspectedTile.row);
          flushEvents();
          if (res.ok) markDirty(true);
          else {
            const msg = formatActionReason(res.reason);
            if (msg) hud.showToast(msg, 'warn');
          }
        } else if (tile?.structure) {
          const res = upgradeStructure(state, inspectedTile.col, inspectedTile.row);
          flushEvents();
          if (res.ok) markDirty(true);
          else {
            const msg = formatActionReason(res.reason);
            if (msg) hud.showToast(msg, 'warn');
          }
        }
        syncHud();
        return;
      }
      if (key === 'r' && tile?.structure) {
        sound.unlock();
        sound.playUiClick();
        const res = cycleTowerTargeting(state, inspectedTile.col, inspectedTile.row);
        flushEvents();
        if (res.ok) markDirty();
        syncHud();
        return;
      }
      if ((ev.key === 'Delete' || ev.key === 'Backspace') && tile?.structure) {
        sound.unlock();
        sound.playUiClick();
        const res = salvageStructure(state, inspectedTile.col, inspectedTile.row);
        flushEvents();
        if (res.ok) {
          inspectedTile = null;
          renderer.invalidateTerrain();
          markDirty(true);
        }
        syncHud();
        return;
      }
    }

    // Number keys 1-8
    if (ev.key >= '1' && ev.key <= '8') {
      const idx = Number(ev.key) - 1;
      sound.unlock();
      sound.playUiClick();
      if (mode === 'tend' && state.phase === 'day' && idx < CROP_SWITCH_ORDER.length) {
        const crop = CROP_SWITCH_ORDER[idx];
        const def = CROP_DEFS[crop];
        if (state.cabin.level < def.unlockCabinLevel) {
          hud.showToast(`Upgrade Cabin to Tier ${def.unlockCabinLevel} for ${def.name}!`, 'warn');
        } else if (state.seeds[crop] > 0) {
          state.selectedSeed = crop;
        } else {
          const res = buySeed(state, crop);
          flushEvents();
          if (res.ok) {
            state.selectedSeed = crop;
            hud.showToast(`Bought 1 ${def.name} seed (-${def.seedCost}✨)!`, 'good');
            markDirty();
          } else {
            hud.showToast(`Need ${def.seedCost}✨ for ${def.name} seed.`, 'warn');
          }
        }
      } else if (idx < BUILD_ORDER.length) {
        const type = BUILD_ORDER[idx];
        const def = STRUCTURE_DEFS[type];
        if (state.cabin.level < def.unlockCabinLevel) {
          hud.showToast(`Upgrade Cabin to Tier ${def.unlockCabinLevel} for ${def.name}!`, 'warn');
        } else {
          selectedBuild = type;
          mode = 'build';
          inspectedTile = null;
        }
      }
      syncHud();
    }
  });

  window.addEventListener('keyup', (ev: KeyboardEvent) => {
    heldKeys.delete(ev.code);
    if (ev.code === 'Space') {
      const wasHeld = spaceHeld;
      const didDrag = spaceDragged;
      spaceHeld = false;
      spaceDragged = false;
      if (wasHeld && !didDrag && !showTitle && state.phase !== 'dawn_summary' && !hud.isBlockingDrawerOpen()) {
        sound.unlock();
        sound.playUiClick();
        if (state.phase === 'night') {
          state.nightPaused = !state.nightPaused;
          hud.showToast(state.nightPaused ? 'Night defense paused.' : 'Night defense resumed.', 'info');
        } else {
          state.dayPaused = !state.dayPaused;
          hud.showToast(
            state.dayPaused ? 'Chill Mode ON — day timer paused.' : 'Day timer resumed.',
            'info',
          );
        }
        markDirty();
        syncHud();
      }
    }
  });

  window.addEventListener('blur', () => {
    heldKeys.clear();
    spaceHeld = false;
    spaceDragged = false;
  });

  // Persist save when browser is backgrounded or closed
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

  // =========================================================================
  // MAIN 60-120FPS ANIMATION, CAMERA & SIMULATION LOOP
  // =========================================================================

  let lastNow = performance.now();

  const frame = (now: number): void => {
    const rawDt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000));
    lastNow = now;

    // 1. WASD / Arrow keyboard camera panning (camera.update(dt) runs inside renderer.render)
    const cam = renderer.getCamera();
    if (!showTitle && !hud.isBlockingDrawerOpen() && heldKeys.size > 0) {
      let kx = 0;
      let ky = 0;
      if (heldKeys.has('KeyA') || heldKeys.has('ArrowLeft')) kx += 1;
      if (heldKeys.has('KeyD') || heldKeys.has('ArrowRight')) kx -= 1;
      if (heldKeys.has('KeyW') || heldKeys.has('ArrowUp')) ky += 1;
      if (heldKeys.has('KeyS') || heldKeys.has('ArrowDown')) ky -= 1;
      if (kx !== 0 || ky !== 0) {
        const norm = Math.hypot(kx, ky);
        const speedPx = 560 * rawDt;
        cam.panByScreenDelta((kx / norm) * speedPx, (ky / norm) * speedPx);
      }
    }

    // 2. Step simulation (modal drawers pause safely; Structure/Landmark Inspector stays live!)
    const simActive = !showTitle && !hud.isBlockingDrawerOpen() && state.phase !== 'dawn_summary';
    if (simActive && rawDt > 0) {
      stepSimulation(state, rawDt);
      flushEvents();

      if (
        state.phase === 'day' &&
        !state.dayPaused &&
        !state.onboarding.active &&
        state.dayTimeLeft <= 15 &&
        state.dayTimeLeft > 0 &&
        duskWarnedDay !== state.day
      ) {
        duskWarnedDay = state.day;
        sound.playDuskWarning();
      }

      if (state.phase !== lastPhase) {
        const prevPhase = lastPhase;
        lastPhase = state.phase;
        if (prevPhase === 'day' && state.phase === 'night') {
          playNightGateHorn();
        }
        if (state.phase === 'dawn_summary') {
          inspectedTile = null;
          mode = 'tend';
          wavePreviewPinned = false;
        }
        persistNow();
      }
    }

    // Clear inspected tile if structure was destroyed during night combat
    if (inspectedTile) {
      const inspected = getTile(state, inspectedTile.col, inspectedTile.row);
      if (!inspected?.structure && !inspected?.landmark) {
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

    // 3. Spatial Ambience & Cozy Hearth Crackle
    sound.updateAmbience(
      showTitle ? 'day' : state.phase,
      rawDt,
      state.cabin.warmth,
      cam.getDistanceToCabin(),
    );

    // 4. Refresh floating world cursor chip if hovering canvas
    if (lastPointerClient.overCanvas && hoveredTile && !mousePanning) {
      const chip = buildCursorChip(state, hoveredTile.col, hoveredTile.row, mode, selectedBuild);
      hud.updateCursorChip(lastPointerClient.x, lastPointerClient.y, chip);
    }

    // 5. Determine whether to illuminate glowing wave-lane trails
    const obMeta = getOnboardingMeta(state);
    const showWavePreviewLanes =
      wavePreviewHovered ||
      wavePreviewPinned ||
      (mode === 'build' && state.phase === 'day') ||
      Boolean(obMeta?.showNorthLaneHint);

    const overlay: RenderOverlayState = {
      mode,
      selectedBuild,
      inspectedTile,
      hoveredTile,
      showWavePreviewLanes,
      qualityTier,
    };

    renderer.render(state, overlay, rawDt, now);
    hud.renderMinimap(state, cam.getViewport(), now);
    syncHud();

    window.requestAnimationFrame(frame);
  };

  syncHud();
  window.requestAnimationFrame(frame);

  // Register offline PWA service worker on real http(s)/localhost production origins only
  const isSwSafeOrigin =
    typeof window !== 'undefined' &&
    (window.location.protocol === 'https:' ||
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1');
  if (import.meta.env.PROD && 'serviceWorker' in navigator && isSwSafeOrigin) {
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
      getCameraViewport: () => ReturnType<ReturnType<GameRenderer['getCamera']>['getViewport']>;
      getUiScale: () => number;
    };
  };
  win.__HOLLOW_HEARTH__ = {
    getState: () => state,
    getView: () => getViewState(),
    getCameraViewport: () => renderer.getCamera().getViewport(),
    getUiScale: () => effectiveUiScale,
  };
}

bootstrap();
