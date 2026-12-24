import {
  BREW_DEFS,
  CABIN_TIERS,
  CAT_PET_EMBERS,
  CAT_PET_WARMTH,
  CROP_DEFS,
  getSalvageRefund,
  getStructureStats,
  getUpgradeCost,
  LANDMARK_DEFS,
  MONSTER_DEFS,
  REPAIR_HP_GAIN,
  REPAIR_WOOD_COST,
  SPARK_COOLDOWN,
  STOKE_EMBER_FALLBACK_COST,
  STOKE_WARMTH_GAIN,
  STOKE_WOOD_COST,
  STRUCTURE_DEFS,
} from '../game/config.ts';
import {
  canAfford,
  getOnboardingMeta,
  getUpcomingWavePreview,
  getWarmthTier,
} from '../game/simulation.ts';
import {
  BrewType,
  CropType,
  GameState,
  LandmarkType,
  MonsterType,
  ResourceCost,
  StructureType,
  TowerTargeting,
} from '../game/types.ts';
import { isCompactLayout } from '../render/camera.ts';
import { MinimapController, MinimapViewportRect } from './minimap.ts';
import {
  buildCostTokens,
  CursorChipData,
  renderCostNodes,
  RichTooltipData,
  TooltipController,
} from './tooltips.ts';

export type InteractionMode = 'tend' | 'build';
export type QualityTier = 'desktop-rich' | 'mobile-crisp';
export type UiScalePref = 'auto' | '100' | '115' | '130' | '160';
export type TrackpadMode = 'auto' | 'zoom';

export interface HudCallbacks {
  onStartNewGame: () => void;
  onContinueGame: () => void;
  onSelectMode: (mode: InteractionMode) => void;
  onSelectSeed: (crop: CropType) => void;
  onBuyOrSelectSeed: (crop: CropType) => void;
  onSelectBuild: (type: StructureType) => void;
  onStartNight: () => void;
  onTogglePause: () => void;
  onToggleNightSpeed: () => void;
  onUpgradeInspected: () => void;
  onSalvageInspected: () => void;
  onCycleTargetingInspected: () => void;
  onRestoreLandmark: () => void;
  onUseLandmark: () => void;
  onCloseInspector: () => void;
  onStokeHearth: () => void;
  onRepairCabin: () => void;
  onUpgradeCabin: () => void;
  onBrew: (brew: BrewType) => void;
  onPetCat: () => void;
  onCabinOpened: () => void;
  onSkipOnboarding: () => void;
  onRestartOnboarding: () => void;
  onDismissDawn: () => void;
  onToggleMusic: () => void;
  onToggleSfx: () => void;
  onSetMusicVolume: (volume: number) => void;
  onSetSfxVolume: (volume: number) => void;
  onToggleQualityTier: () => void;
  onCycleUiScale: () => void;
  onToggleTrackpadMode: () => void;
  onExportSaveCode: () => string;
  onImportSaveCode: (rawCode: string) => boolean;
  onToggleMinimap: () => void;
  onToggleWavePreviewPin: () => void;
  onWavePreviewHoverChange: (active: boolean) => void;
  onZoomStep: (deltaSign: 1 | -1) => void;
  onResetCamera: () => void;
  onNavigateMinimap: (worldX: number, worldY: number, immediate: boolean) => void;
  onHoverTick: () => void;
  onResetSave: () => void;
}

export interface HudViewState {
  showTitle: boolean;
  hasSave: boolean;
  savePreview: { day: number; cabinLevel: number; nightsSurvived: number } | null;
  mode: InteractionMode;
  selectedBuild: StructureType;
  inspectedTile: { col: number; row: number } | null;
  musicMuted: boolean;
  sfxMuted: boolean;
  musicVolume: number;
  sfxVolume: number;
  qualityTier: QualityTier;
  uiScalePref: UiScalePref;
  effectiveUiScale: number;
  trackpadMode: TrackpadMode;
  touchInputActive: boolean;
  minimapVisible: boolean;
  wavePreviewPinned: boolean;
}

type DrawerKind = 'cabin' | 'guide' | 'settings' | null;
type GuideTab = 'basics' | 'crops' | 'towers' | 'spookies' | 'landmarks';

const CROP_ORDER: readonly CropType[] = ['pumpkin', 'wispberry', 'boneturnip', 'moonbloom'];
const CROP_META: Record<CropType, { icon: string; short: string }> = {
  pumpkin: { icon: '🎃', short: 'Pumpkin' },
  wispberry: { icon: '🫐', short: 'Wisp' },
  boneturnip: { icon: '🦴', short: 'Turnip' },
  moonbloom: { icon: '🌙', short: 'Moon' },
};

export const BUILD_ORDER: readonly StructureType[] = [
  'candle',
  'pumpkin_cannon',
  'bramble_snare',
  'lantern_spire',
  'salt_bell',
  'fence',
  'torch',
  'scarecrow',
];

const STRUCTURE_META: Record<StructureType, { icon: string; short: string }> = {
  candle: { icon: '🕯️', short: 'Candle' },
  pumpkin_cannon: { icon: '🎃', short: 'Cannon' },
  bramble_snare: { icon: '🌿', short: 'Snare' },
  lantern_spire: { icon: '🏮', short: 'Spire' },
  salt_bell: { icon: '🔔', short: 'Bell' },
  fence: { icon: '🪵', short: 'Fence' },
  torch: { icon: '🔥', short: 'Torch' },
  scarecrow: { icon: '🌾', short: 'Scarecrow' },
};

const LANDMARK_ORDER: readonly LandmarkType[] = [
  'wishing_well',
  'waystone',
  'berry_thicket',
  'hollow_stump',
];

const LANDMARK_ICONS: Record<LandmarkType, string> = {
  wishing_well: '⛲',
  waystone: '🗿',
  berry_thicket: '🫐',
  hollow_stump: '🪵',
};

const BREW_ORDER: readonly BrewType[] = ['cider', 'jam', 'incense'];
const BREW_ICONS: Record<BrewType, string> = {
  cider: '🍎',
  jam: '🫐',
  incense: '🌿',
};

const MONSTER_ORDER: readonly MonsterType[] = [
  'imp',
  'bat',
  'mimic',
  'wisp',
  'hound',
  'stag_boss',
];
const MONSTER_ICONS: Record<MonsterType, string> = {
  imp: '👺',
  bat: '🦇',
  mimic: '🎃',
  wisp: '👻',
  hound: '🐺',
  stag_boss: '🦌',
};

const TARGETING_LABELS: Record<TowerTargeting, string> = {
  closest: '🎯 Closest',
  strongest: '💪 Strongest',
  fastest: '⚡ Fastest',
};

const DIR_SHORT: Record<string, string> = {
  north: 'N',
  west: 'W',
  east: 'E',
  south: 'S',
};

const DAWN_GRACE_MS = 450;
const TOAST_DEDUPE_MS = 1200;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function formatTimer(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${rem < 10 ? '0' : ''}${rem}`;
}

function formatCostCompact(cost: ResourceCost): string {
  const parts: string[] = [];
  if (cost.wood) parts.push(`${cost.wood}🪵`);
  if (cost.stone) parts.push(`${cost.stone}🪨`);
  if (cost.embers) parts.push(`${cost.embers}✨`);
  if (cost.pumpkins) parts.push(`${cost.pumpkins}🎃`);
  if (cost.ghostberries) parts.push(`${cost.ghostberries}🫐`);
  if (cost.moonblooms) parts.push(`${cost.moonblooms}🌙`);
  return parts.join(' ');
}

function formatRefundCompact(cost: ResourceCost): string {
  const parts: string[] = [];
  if (cost.wood) parts.push(`+${cost.wood}🪵`);
  if (cost.stone) parts.push(`+${cost.stone}🪨`);
  if (cost.embers) parts.push(`+${cost.embers}✨`);
  if (cost.pumpkins) parts.push(`+${cost.pumpkins}🎃`);
  return parts.length > 0 ? parts.join(' ') : '+0';
}

function pulseHaptic(ms = 10): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(ms);
    }
  } catch {
    // Ignore unsupported platforms
  }
}

function isFineDesktopPointer(): boolean {
  return (
    typeof window !== 'undefined' &&
    !isCompactLayout(window.innerWidth, window.innerHeight) &&
    window.matchMedia('(hover: hover) and (pointer: fine)').matches
  );
}

function resolveTitleArtUrl(): string {
  try {
    if (typeof document !== 'undefined' && document.baseURI) {
      return new URL('art/title-hero.jpg', document.baseURI).href;
    }
  } catch {
    // Fall back to relative path
  }
  return './art/title-hero.jpg';
}

function hasDefenseTowers(state: GameState): boolean {
  for (let r = 0; r < state.tiles.length; r++) {
    for (let c = 0; c < state.tiles[r].length; c++) {
      const st = state.tiles[r][c].structure;
      if (st && STRUCTURE_DEFS[st.type].category === 'tower') {
        return true;
      }
    }
  }
  return false;
}

interface SeedPillRefs {
  button: HTMLButtonElement;
  badge: HTMLSpanElement;
}

interface BuildPillRefs {
  button: HTMLButtonElement;
  cost: HTMLSpanElement;
}

interface BrewRowRefs {
  activeBadge: HTMLSpanElement;
  button: HTMLButtonElement;
  btnSub: HTMLSpanElement;
}

export class HudController {
  private readonly root: HTMLElement;
  private readonly callbacks: HudCallbacks;
  private readonly tooltips: TooltipController;
  private readonly minimap: MinimapController;

  private readonly shell: HTMLDivElement;
  private readonly canvasStage: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly hudLayer: HTMLDivElement;

  // Top-left pod refs
  private readonly phaseBtn: HTMLButtonElement;
  private readonly phaseMain: HTMLSpanElement;
  private readonly phaseChip: HTMLSpanElement;
  private readonly vitalBtn: HTMLButtonElement;
  private readonly hpText: HTMLSpanElement;
  private readonly hpFill: HTMLDivElement;
  private readonly warmthPill: HTMLSpanElement;
  private readonly waveChipBtn: HTMLButtonElement;
  private readonly waveChipIcon: HTMLSpanElement;
  private readonly waveChipText: HTMLSpanElement;
  private readonly questPill: HTMLDivElement;
  private readonly questStar: HTMLSpanElement;
  private readonly questTitle: HTMLDivElement;
  private readonly questDetail: HTMLDivElement;

  // Top-center resource bar & boss bar
  private readonly resWood: HTMLSpanElement;
  private readonly resStone: HTMLSpanElement;
  private readonly resEmbers: HTMLSpanElement;
  private readonly resPantryBtn: HTMLButtonElement;
  private readonly resPumpkins: HTMLSpanElement;
  private readonly resEnergyPill: HTMLDivElement;
  private readonly resEnergy: HTMLSpanElement;
  private readonly bossBar: HTMLDivElement;
  private readonly bossHpText: HTMLSpanElement;
  private readonly bossFill: HTMLDivElement;

  // Top-right minimap & controls
  private readonly minimapCard: HTMLDivElement;
  private readonly mobileMapBtn: HTMLButtonElement;
  private readonly audioBtn: HTMLButtonElement;
  private readonly guideTopBtn: HTMLButtonElement;
  private readonly settingsBtn: HTMLButtonElement;

  // Toast layer
  private readonly toastLayer: HTMLDivElement;

  // Bottom dock & contextual palette
  private readonly mobileInfoRibbon: HTMLDivElement;
  private readonly seedStripEl: HTMLDivElement;
  private readonly seedPills: Record<CropType, SeedPillRefs>;
  private readonly buildStripEl: HTMLDivElement;
  private readonly buildPills: Record<StructureType, BuildPillRefs>;
  private readonly nightStripEl: HTMLDivElement;
  private readonly sparkBox: HTMLDivElement;
  private readonly sparkLabel: HTMLSpanElement;
  private readonly sparkFill: HTMLDivElement;
  private readonly buffPillsEl: HTMLDivElement;
  private readonly quickStokeBtn: HTMLButtonElement;
  private readonly quickStokeSub: HTMLSpanElement;

  private readonly dockTendBtn: HTMLButtonElement;
  private readonly dockTendIcon: HTMLSpanElement;
  private readonly dockTendLabel: HTMLSpanElement;
  private readonly dockBuildBtn: HTMLButtonElement;
  private readonly dockCabinBtn: HTMLButtonElement;
  private readonly dockCabinDot: HTMLSpanElement;
  private readonly dockGuideBtn: HTMLButtonElement;
  private readonly dockActionBtn: HTMLButtonElement;
  private readonly dockActionIcon: HTMLSpanElement;
  private readonly dockActionLabel: HTMLSpanElement;

  // Right side-drawer / mobile bottom-sheet container
  private readonly drawerBackdrop: HTMLDivElement;

  // Inspector sheet (Structures & Landmarks)
  private readonly inspectorSheet: HTMLDivElement;
  private readonly inspIcon: HTMLSpanElement;
  private readonly inspTitle: HTMLSpanElement;
  private readonly inspLv: HTMLSpanElement;
  private readonly inspDesc: HTMLDivElement;
  private readonly inspStats: HTMLDivElement;
  private readonly inspTargetRow: HTMLDivElement;
  private readonly inspTargetBtn: HTMLButtonElement;
  private readonly inspActions: HTMLDivElement;
  private readonly inspPrimaryBtn: HTMLButtonElement;
  private readonly inspPrimaryMain: HTMLSpanElement;
  private readonly inspPrimarySub: HTMLSpanElement;
  private readonly inspSalvageBtn: HTMLButtonElement;
  private readonly inspSalvageSub: HTMLSpanElement;

  // Cabin drawer refs
  private readonly cabinSheet: HTMLDivElement;
  private readonly cabinSub: HTMLDivElement;
  private readonly cabinHpVal: HTMLSpanElement;
  private readonly cabinHpFill: HTMLDivElement;
  private readonly cabinWarmthVal: HTMLSpanElement;
  private readonly cabinWarmthFill: HTMLDivElement;
  private readonly cabinWarmthBadge: HTMLDivElement;
  private readonly cabinTrophyBanner: HTMLDivElement;
  private readonly cabinStokeBtn: HTMLButtonElement;
  private readonly cabinStokeSub: HTMLSpanElement;
  private readonly cabinRepairBtn: HTMLButtonElement;
  private readonly cabinRepairSub: HTMLSpanElement;
  private readonly cabinUpgradeMeta: HTMLDivElement;
  private readonly cabinUpgradePerk: HTMLDivElement;
  private readonly cabinUpgradeBtn: HTMLButtonElement;
  private readonly cabinUpgradeLabel: HTMLSpanElement;
  private readonly cabinUpgradeSub: HTMLSpanElement;
  private readonly pantryPumpkins: HTMLDivElement;
  private readonly pantryBerries: HTMLDivElement;
  private readonly pantryTurnips: HTMLDivElement;
  private readonly pantryMoons: HTMLDivElement;
  private readonly brewRows: Record<BrewType, BrewRowRefs>;
  private readonly catStatusText: HTMLDivElement;
  private readonly catPetBtn: HTMLButtonElement;
  private readonly catPetSub: HTMLSpanElement;

  // Guide drawer refs
  private readonly guideSheet: HTMLDivElement;
  private readonly guideTabBtns: Record<GuideTab, HTMLButtonElement>;
  private readonly guidePanels: Record<GuideTab, HTMLDivElement>;

  // Settings drawer refs
  private readonly settingsSheet: HTMLDivElement;
  private readonly setMusicSlider: HTMLInputElement;
  private readonly setMusicVal: HTMLSpanElement;
  private readonly setSfxSlider: HTMLInputElement;
  private readonly setSfxVal: HTMLSpanElement;
  private readonly setMusicPill: HTMLSpanElement;
  private readonly setSfxPill: HTMLSpanElement;
  private readonly setChillPill: HTMLSpanElement;
  private readonly setQualityPill: HTMLSpanElement;
  private readonly setUiScalePill: HTMLSpanElement;
  private readonly setTrackpadPill: HTMLSpanElement;
  private readonly setSaveCodeInput: HTMLTextAreaElement;
  private readonly setResetBtn: HTMLButtonElement;

  // Title overlay refs
  private readonly titleOverlay: HTMLElement;
  private readonly titleMusicBtn: HTMLButtonElement;
  private readonly titleSfxBtn: HTMLButtonElement;
  private readonly titleContinueBtn: HTMLButtonElement;
  private readonly titleContinueSub: HTMLSpanElement;
  private readonly titleNewBtn: HTMLButtonElement;
  private readonly titleNewLabel: HTMLSpanElement;

  // Dawn summary refs
  private readonly dawnOverlay: HTMLElement;
  private readonly dawnCard: HTMLDivElement;
  private readonly dawnIcon: HTMLDivElement;
  private readonly dawnTitle: HTMLHeadingElement;
  private readonly dawnSub: HTMLParagraphElement;
  private readonly dawnTrophy: HTMLDivElement;
  private readonly dawnStat1Label: HTMLDivElement;
  private readonly dawnStat1Val: HTMLDivElement;
  private readonly dawnStat2Label: HTMLDivElement;
  private readonly dawnStat2Val: HTMLDivElement;
  private readonly dawnStat3Label: HTMLDivElement;
  private readonly dawnStat3Val: HTMLDivElement;
  private readonly dawnStat4Label: HTMLDivElement;
  private readonly dawnStat4Val: HTMLDivElement;
  private readonly dawnNote: HTMLParagraphElement;
  private readonly dawnCtaBtn: HTMLButtonElement;

  // Internal UI state & caches
  private activeDrawer: DrawerKind = null;
  private localTitleReturn = false;
  private touchInputActive = false;
  private dawnVisible = false;
  private dawnShownAt = 0;

  private resetConfirmTimer: number | null = null;
  private resetConfirmArmed = false;
  private newGameConfirmTimer: number | null = null;
  private newGameConfirmArmed = false;
  private nightConfirmTimer: number | null = null;
  private nightConfirmArmed = false;

  private lastState: GameState | null = null;
  private lastView: HudViewState | null = null;
  private lastToastText = '';
  private lastToastAt = 0;

  // Diff keys to avoid unnecessary DOM churn at 60-120fps
  private lastTopKey = '';
  private lastWaveQuestKey = '';
  private lastBossKey = '';
  private lastInspectorKey = '';
  private lastContextKey = '';
  private lastDockKey = '';
  private lastTitleKey = '';
  private lastCabinKey = '';
  private lastSettingsKey = '';
  private lastDawnKey = '';

  private readonly toastTimers = new Set<number>();
  private readonly handleDocPointerDown: (ev: PointerEvent) => void;

  constructor(root: HTMLElement, callbacks: HudCallbacks) {
    this.root = root;
    this.callbacks = callbacks;
    this.root.innerHTML = '';

    this.shell = el('div', 'hh-shell');

    // ==========================
    // 1. FULLSCREEN CANVAS STAGE
    // ==========================
    this.canvasStage = el('main', 'hh-stage');
    this.canvas = el('canvas', 'game-canvas');
    this.canvasStage.append(this.canvas);

    // ==========================
    // 2. FLOATING HUD LAYER
    // ==========================
    this.hudLayer = el('div', 'hh-hud-layer');
    this.tooltips = new TooltipController(this.shell);

    // --- 2A. TOP-LEFT POD ---
    const topLeft = el('div', 'hh-top-left');
    const topLeftRow = el('div', 'hh-top-left-row');

    this.phaseBtn = el('button', 'hh-phase-btn hh-glass hh-pod');
    this.phaseBtn.type = 'button';
    this.phaseBtn.setAttribute('aria-label', 'Pause or Resume Day or Night');
    this.phaseMain = el('span', 'hh-phase-main', '☀️ Day 1 · Guided Prep');
    this.phaseChip = el('span', 'hh-phase-chip', '⏸');
    this.phaseBtn.append(this.phaseMain, this.phaseChip);
    this.phaseBtn.addEventListener('click', () => {
      pulseHaptic(8);
      this.callbacks.onTogglePause();
    });
    this.bindSimpleTooltip(
      this.phaseBtn,
      () => ({
        title: 'Day & Night Clock [Space]',
        description:
          this.lastState?.phase === 'night'
            ? 'Pause or resume Night defense combat anytime to inspect or plan.'
            : 'Toggle Chill Day Pause anytime — take all the time you need to farm & build!',
      }),
      'below',
    );

    this.vitalBtn = el('button', 'hh-vital-btn hh-glass hh-pod');
    this.vitalBtn.type = 'button';
    this.vitalBtn.setAttribute('aria-label', 'Open Cabin Hearth');
    const hpBox = el('div', 'hh-hp-box');
    this.hpText = el('span', 'hh-hp-text', '❤ 100/100');
    const hpTrack = el('div', 'hh-hp-track');
    this.hpFill = el('div', 'hh-hp-fill');
    hpTrack.append(this.hpFill);
    hpBox.append(this.hpText, hpTrack);
    this.warmthPill = el('span', 'hh-warmth-pill', '🔥 75');
    this.vitalBtn.append(hpBox, this.warmthPill);
    this.vitalBtn.addEventListener('click', () => {
      pulseHaptic(8);
      this.toggleCabinDrawer();
    });
    this.bindSimpleTooltip(
      this.vitalBtn,
      () => ({
        title: 'Cabin Hearth [C]',
        badge: this.lastState ? `Tier ${this.lastState.cabin.level}` : undefined,
        description:
          'Open Cabin Hearth to stoke warmth, repair walls, upgrade tiers, brew cozy buffs, and visit Bramble.',
        footer: 'Toasty (70+🔥): +15% haste, +20% 2x crop & Empowered Splash Sparks!',
      }),
      'below',
    );

    topLeftRow.append(this.phaseBtn, this.vitalBtn);

    const topLeftSub = el('div', 'hh-top-left-sub');

    // Wave Preview Chip
    this.waveChipBtn = el('button', 'hh-wave-chip hh-glass hh-pod');
    this.waveChipBtn.type = 'button';
    this.waveChipBtn.setAttribute('aria-label', 'Preview Upcoming Night Wave');
    this.waveChipIcon = el('span', 'hh-wave-chip-icon', '⚔️');
    this.waveChipText = el('span', 'hh-wave-chip-text', 'Night 1: N · 5');
    this.waveChipBtn.append(this.waveChipIcon, this.waveChipText);
    this.waveChipBtn.addEventListener('pointerenter', () => {
      if (!this.canUseDesktopHover() || !this.lastState) return;
      this.callbacks.onHoverTick();
      this.callbacks.onWavePreviewHoverChange(true);
      this.tooltips.showTooltip(this.waveChipBtn, this.buildWaveTooltip(this.lastState), 'right');
    });
    this.waveChipBtn.addEventListener('pointerleave', () => {
      this.callbacks.onWavePreviewHoverChange(false);
      this.tooltips.hideTooltip(this.waveChipBtn);
    });
    this.waveChipBtn.addEventListener('click', () => {
      pulseHaptic(8);
      this.callbacks.onToggleWavePreviewPin();
      if (this.lastState && !this.canUseDesktopHover()) {
        const prev = getUpcomingWavePreview(this.lastState);
        const gatesStr = prev.gates.map((g) => g.label.replace(' Trail', '')).join(' & ');
        this.showToast(`Night ${prev.nightNumber} (${gatesStr}): ${prev.tip}`, 'info');
      }
    });

    // Compact Onboarding Quest Pill (Top-Left, never obscures North Gate!)
    this.questPill = el('div', 'hh-quest-pill hh-pod is-hidden');
    this.questStar = el('span', 'hh-quest-star', '✦');
    const questBody = el('div', 'hh-quest-body');
    this.questTitle = el('div', 'hh-quest-title', '');
    this.questDetail = el('div', 'hh-quest-detail', '');
    questBody.append(this.questTitle, this.questDetail);
    const questSkipBtn = el('button', 'hh-quest-skip', 'Skip');
    questSkipBtn.type = 'button';
    questSkipBtn.setAttribute('aria-label', 'Skip Guided Onboarding');
    questSkipBtn.addEventListener('click', () => {
      pulseHaptic(8);
      this.callbacks.onSkipOnboarding();
    });
    this.questPill.append(this.questStar, questBody, questSkipBtn);

    const waveSlot = el('div', 'hh-wave-slot');
    waveSlot.append(this.waveChipBtn);
    topLeftSub.append(waveSlot, this.questPill);
    topLeft.append(topLeftRow, topLeftSub);

    // --- 2B. TOP-CENTER RESOURCE BAR & BOSS BAR ---
    const topCenter = el('div', 'hh-top-center');
    const resBar = el('div', 'hh-res-bar hh-glass hh-pod');

    const makeResPill = (
      icon: string,
      tooltipFn: () => RichTooltipData,
      extraClass?: string,
    ): [HTMLDivElement, HTMLSpanElement] => {
      const pill = el('div', extraClass ? `hh-res-pill ${extraClass}` : 'hh-res-pill');
      const ic = el('span', 'hh-res-icon', icon);
      const val = el('span', 'hh-res-val', '0');
      pill.append(ic, val);
      this.bindSimpleTooltip(pill, tooltipFn, 'below');
      return [pill, val];
    };

    const [woodPill, woodVal] = makeResPill('🪵', () => ({
      title: 'Timber Wood',
      description: 'Chop Fallen Logs & Brambles. Used to build defenses, stoke the hearth, mend walls, and restore landmarks.',
    }));
    const [stonePill, stoneVal] = makeResPill('🪨', () => ({
      title: 'Valley Stone',
      description: 'Mine Mossy Boulders, harvest Bone Turnips, or defeat Pumpkin Mimics. Used for towers, upgrades, and landmarks.',
    }));
    const [emberPill, emberVal] = makeResPill('✨', () => ({
      title: 'Hearth Embers',
      description: 'Harvest crops, defeat spookies, or pet Bramble. Used for seeds, lantern towers, upgrades, and cabin tiers.',
    }));

    this.resPantryBtn = el('button', 'hh-res-pill hh-res-pill--pantry');
    this.resPantryBtn.type = 'button';
    this.resPantryBtn.setAttribute('aria-label', 'View Homestead Pantry');
    this.resPumpkins = el('span', 'hh-res-val', '0');
    this.resPantryBtn.append(el('span', 'hh-res-icon', '🎃'), this.resPumpkins);
    this.resPantryBtn.addEventListener('pointerenter', () => {
      if (!this.canUseDesktopHover() || !this.lastState) return;
      this.tooltips.showPantry(this.resPantryBtn, this.lastState.inventory, false);
    });
    this.resPantryBtn.addEventListener('pointerleave', () => {
      this.tooltips.hidePantry(false);
    });
    this.resPantryBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      pulseHaptic(6);
      if (this.lastState) {
        this.tooltips.togglePantry(this.resPantryBtn, this.lastState.inventory);
      }
    });

    const [energyPill, energyVal] = makeResPill(
      '⚡',
      () => ({
        title: 'Daytime Energy',
        description:
          'Spent only on chopping logs, mining boulders, clearing brambles, and tilling new grass (1⚡ each).',
        footer: 'Planting, watering, harvesting, petting Bramble & landmarks cost 0⚡!',
      }),
      'hh-res-pill--energy',
    );

    this.resWood = woodVal;
    this.resStone = stoneVal;
    this.resEmbers = emberVal;
    this.resEnergyPill = energyPill;
    this.resEnergy = energyVal;
    resBar.append(woodPill, stonePill, emberPill, this.resPantryBtn, energyPill);

    // Boss HP Bar
    this.bossBar = el('div', 'hh-boss-bar is-hidden');
    const bossHead = el('div', 'hh-boss-header');
    bossHead.append(el('span', 'hh-boss-name', '🦌 The Hollow Stag'));
    this.bossHpText = el('span', 'hh-boss-hp', '460 / 460');
    bossHead.append(this.bossHpText);
    const bossTrack = el('div', 'hh-boss-track');
    this.bossFill = el('div', 'hh-boss-fill');
    bossTrack.append(this.bossFill);
    this.bossBar.append(bossHead, bossTrack);

    topCenter.append(resBar, this.bossBar);

    // --- 2C. TOP-RIGHT CLUSTER (MINIMAP & UTILITIES) ---
    const topRight = el('div', 'hh-top-right');

    this.minimapCard = el('div', 'hh-minimap-card hh-glass hh-pod');
    const minimapCanvas = el('canvas', 'hh-minimap-canvas');
    minimapCanvas.setAttribute('aria-label', 'Valley Minimap — click or drag to pan camera');
    this.minimapCard.append(minimapCanvas);
    this.minimap = new MinimapController(minimapCanvas, (wx, wy, immediate) => {
      this.callbacks.onNavigateMinimap(wx, wy, immediate);
    });

    const utilRow = el('div', 'hh-util-row');
    const zoomGroup = el('div', 'hh-zoom-group hh-glass hh-pod');
    const zoomOutBtn = el('button', 'hh-util-btn', '−');
    zoomOutBtn.type = 'button';
    zoomOutBtn.setAttribute('aria-label', 'Zoom Out');
    zoomOutBtn.addEventListener('click', () => this.callbacks.onZoomStep(-1));

    const homeBtn = el('button', 'hh-util-btn', '⌂');
    homeBtn.type = 'button';
    homeBtn.setAttribute('aria-label', 'Center Camera on Cabin');
    homeBtn.addEventListener('click', () => this.callbacks.onResetCamera());
    this.bindSimpleTooltip(
      homeBtn,
      () => ({
        title: 'Recenter on Cabin [H]',
        description: 'Smoothly glide the camera back to your Cabin Hearth at cozy default zoom.',
      }),
      'left',
    );

    const zoomInBtn = el('button', 'hh-util-btn', '+');
    zoomInBtn.type = 'button';
    zoomInBtn.setAttribute('aria-label', 'Zoom In');
    zoomInBtn.addEventListener('click', () => this.callbacks.onZoomStep(1));
    zoomGroup.append(zoomOutBtn, homeBtn, zoomInBtn);

    this.mobileMapBtn = el('button', 'hh-icon-btn hh-glass hh-pod hh-util-btn--mobile-map', '🗺️');
    this.mobileMapBtn.type = 'button';
    this.mobileMapBtn.setAttribute('aria-label', 'Toggle Valley Minimap');
    this.mobileMapBtn.addEventListener('click', () => {
      pulseHaptic(6);
      this.callbacks.onToggleMinimap();
    });

    this.audioBtn = el('button', 'hh-icon-btn hh-glass hh-pod', '🔊');
    this.audioBtn.type = 'button';
    this.audioBtn.setAttribute('aria-label', 'Toggle Audio');
    this.audioBtn.addEventListener('click', () => {
      pulseHaptic(8);
      const v = this.lastView;
      if (!v) {
        this.callbacks.onToggleMusic();
        this.callbacks.onToggleSfx();
        return;
      }
      if (!v.musicMuted || !v.sfxMuted) {
        if (!v.musicMuted) this.callbacks.onToggleMusic();
        if (!v.sfxMuted) this.callbacks.onToggleSfx();
      } else {
        this.callbacks.onToggleMusic();
        this.callbacks.onToggleSfx();
      }
    });
    this.bindSimpleTooltip(
      this.audioBtn,
      () => ({
        title: 'Quick Mute Audio',
        description: 'Mute/unmute music & SFX. Fine volume sliders are available in Settings.',
      }),
      'left',
    );

    this.guideTopBtn = el('button', 'hh-icon-btn hh-glass hh-pod hh-icon-btn--desktop-guide', '📖');
    this.guideTopBtn.type = 'button';
    this.guideTopBtn.setAttribute('aria-label', 'Open Field Guide');
    this.guideTopBtn.addEventListener('click', () => {
      pulseHaptic(8);
      this.toggleGuideDrawer();
    });
    this.bindSimpleTooltip(
      this.guideTopBtn,
      () => ({
        title: 'Field Guide [G]',
        description: 'Reference for crops, lantern towers, spookies, and the 4 Forest Landmarks.',
      }),
      'left',
    );

    this.settingsBtn = el('button', 'hh-icon-btn hh-glass hh-pod', '⚙️');
    this.settingsBtn.type = 'button';
    this.settingsBtn.setAttribute('aria-label', 'Open Settings');
    this.settingsBtn.addEventListener('click', () => {
      pulseHaptic(8);
      this.toggleSettingsDrawer();
    });
    this.bindSimpleTooltip(
      this.settingsBtn,
      () => ({
        title: 'Settings',
        description: 'Volume sliders, Chill mode, Visual Quality tier, Guided Hints, and Save controls.',
      }),
      'left',
    );

    utilRow.append(zoomGroup, this.mobileMapBtn, this.audioBtn, this.guideTopBtn, this.settingsBtn);
    topRight.append(this.minimapCard, utilRow);

    // --- 2D. TOAST LAYER ---
    this.toastLayer = el('div', 'hh-toast-layer');
    this.toastLayer.setAttribute('aria-live', 'polite');

    // --- 2E. BOTTOM UNIFIED DOCK ---
    const bottomArea = el('div', 'hh-bottom-area');
    this.mobileInfoRibbon = el('div', 'hh-mobile-info-ribbon hh-glass hh-pod is-hidden', '');

    const bottomDock = el('nav', 'hh-bottom-dock hh-glass hh-pod');
    bottomDock.setAttribute('aria-label', 'Homestead Controls');

    const makeDockBtn = (
      icon: string,
      label: string,
      kbd?: string,
      extraClass?: string,
    ): [HTMLButtonElement, HTMLSpanElement, HTMLSpanElement] => {
      const btn = el('button', extraClass ? `hh-dock-btn ${extraClass}` : 'hh-dock-btn');
      btn.type = 'button';
      const ic = el('span', 'hh-dock-icon', icon);
      const lb = el('span', 'hh-dock-label', label);
      btn.append(ic, lb);
      if (kbd) {
        btn.append(el('span', 'hh-kbd', kbd));
      }
      return [btn, ic, lb];
    };

    const mobileThumbRow = el('div', 'hh-mobile-thumb-row');
    const modeGroup = el('div', 'hh-mode-group');

    const [tendBtn, tendIcon, tendLabel] = makeDockBtn('🌱', 'Tend', 'T');
    const [buildBtn] = makeDockBtn('🔨', 'Build', 'B');
    this.dockTendBtn = tendBtn;
    this.dockTendIcon = tendIcon;
    this.dockTendLabel = tendLabel;
    this.dockBuildBtn = buildBtn;

    this.dockTendBtn.addEventListener('click', () => {
      pulseHaptic(8);
      this.closeDrawers();
      this.callbacks.onSelectMode('tend');
    });
    this.dockBuildBtn.addEventListener('click', () => {
      pulseHaptic(8);
      this.closeDrawers();
      this.callbacks.onSelectMode('build');
    });
    modeGroup.append(this.dockTendBtn, this.dockBuildBtn);

    const sepLeft = el('div', 'hh-dock-sep hh-dock-sep--left');
    const sepRight = el('div', 'hh-dock-sep hh-dock-sep--right');

    // Context Group (Seeds / Build 8-pack / Night Spark)
    const contextGroup = el('div', 'hh-context-group');

    // Seed Strip
    this.seedStripEl = el('div', 'hh-seed-strip');
    const seedPillsMap = {} as Record<CropType, SeedPillRefs>;
    CROP_ORDER.forEach((crop, idx) => {
      const def = CROP_DEFS[crop];
      const meta = CROP_META[crop];
      const btn = el('button', 'hh-seed-pill');
      btn.type = 'button';
      btn.append(el('span', 'hh-kbd', String(idx + 1)));
      const top = el('div', 'hh-seed-top');
      top.append(el('span', 'hh-seed-icon', meta.icon), el('span', 'hh-seed-name', meta.short));
      const badge = el('span', 'hh-seed-badge', '×0');
      btn.append(top, badge);
      btn.addEventListener('click', () => {
        pulseHaptic(8);
        const st = this.lastState;
        if (st && st.cabin.level < def.unlockCabinLevel) {
          this.showToast(`Upgrade Cabin to Lv ${def.unlockCabinLevel} for ${def.name}!`, 'warn');
          return;
        }
        if (st && st.seeds[crop] <= 0) {
          this.callbacks.onBuyOrSelectSeed(crop);
        } else {
          this.callbacks.onSelectSeed(crop);
        }
      });
      this.bindSimpleTooltip(btn, () => this.buildSeedTooltip(crop), 'above');
      this.seedStripEl.append(btn);
      seedPillsMap[crop] = { button: btn, badge };
    });
    this.seedPills = seedPillsMap;

    // Build Strip (ALL 8 VISIBLE: 1 row desktop, 4x2 grid mobile!)
    this.buildStripEl = el('div', 'hh-build-strip is-hidden');
    const buildPillsMap = {} as Record<StructureType, BuildPillRefs>;
    BUILD_ORDER.forEach((type, idx) => {
      const def = STRUCTURE_DEFS[type];
      const meta = STRUCTURE_META[type];
      const btn = el('button', 'hh-build-pill');
      btn.type = 'button';
      btn.append(el('span', 'hh-kbd', String(idx + 1)));
      const top = el('div', 'hh-build-top');
      top.append(el('span', 'hh-build-icon', meta.icon), el('span', 'hh-build-name', meta.short));
      const costEl = el('span', 'hh-build-cost');
      btn.append(top, costEl);
      btn.addEventListener('click', () => {
        pulseHaptic(8);
        const st = this.lastState;
        if (st && st.cabin.level < def.unlockCabinLevel) {
          this.showToast(`Upgrade Cabin to Lv ${def.unlockCabinLevel} for ${def.name}!`, 'warn');
          return;
        }
        this.callbacks.onSelectBuild(type);
      });
      this.bindSimpleTooltip(btn, () => this.buildStructureTooltip(type), 'above');
      this.buildStripEl.append(btn);
      buildPillsMap[type] = { button: btn, cost: costEl };
    });
    this.buildPills = buildPillsMap;

    // Night Helper Strip
    this.nightStripEl = el('div', 'hh-night-strip is-hidden');
    this.sparkBox = el('div', 'hh-spark-box is-ready');
    const sparkTop = el('div', 'hh-spark-top');
    this.sparkLabel = el('span', 'hh-spark-label', '✨ Click monsters for Hearth Spark!');
    this.buffPillsEl = el('div', 'hh-buff-pills');
    sparkTop.append(this.sparkLabel, this.buffPillsEl);
    const sparkBar = el('div', 'hh-spark-bar');
    this.sparkFill = el('div', 'hh-spark-fill');
    sparkBar.append(this.sparkFill);
    this.sparkBox.append(sparkTop, sparkBar);

    this.quickStokeBtn = el('button', 'hh-quick-stoke is-hidden');
    this.quickStokeBtn.type = 'button';
    this.quickStokeSub = el('span', 'hh-btn-sub', `${STOKE_WOOD_COST}🪵`);
    this.quickStokeBtn.append(el('span', undefined, '🔥 Stoke'), this.quickStokeSub);
    this.quickStokeBtn.addEventListener('click', () => {
      pulseHaptic(12);
      this.callbacks.onStokeHearth();
    });
    this.nightStripEl.append(this.sparkBox, this.quickStokeBtn);

    contextGroup.append(this.seedStripEl, this.buildStripEl, this.nightStripEl);

    // Action Group (Cabin, Mobile Guide, Night/Speed)
    const actionGroup = el('div', 'hh-action-group');
    const [cabinBtn] = makeDockBtn('🏡', 'Cabin', 'C');
    const [guideBtn] = makeDockBtn('📖', 'Guide', undefined, 'hh-dock-btn--mobile-guide');
    const [actionBtn, actionIcon, actionLabel] = makeDockBtn(
      '🔔',
      'Night',
      'N',
      'hh-dock-btn--night',
    );

    this.dockCabinBtn = cabinBtn;
    this.dockCabinDot = el('span', 'hh-dock-dot is-hidden');
    this.dockCabinBtn.append(this.dockCabinDot);
    this.dockGuideBtn = guideBtn;
    this.dockActionBtn = actionBtn;
    this.dockActionIcon = actionIcon;
    this.dockActionLabel = actionLabel;

    this.dockCabinBtn.addEventListener('click', () => {
      pulseHaptic(8);
      this.toggleCabinDrawer();
    });
    this.dockGuideBtn.addEventListener('click', () => {
      pulseHaptic(8);
      this.toggleGuideDrawer();
    });
    this.dockActionBtn.addEventListener('click', () => {
      pulseHaptic(14);
      this.handlePrimaryActionClick();
    });
    this.dockActionBtn.addEventListener('pointerenter', () => {
      if (!this.canUseDesktopHover() || !this.lastState || this.lastState.phase === 'night') return;
      this.callbacks.onHoverTick();
      this.callbacks.onWavePreviewHoverChange(true);
      this.tooltips.showTooltip(this.dockActionBtn, this.buildWaveTooltip(this.lastState), 'above');
    });
    this.dockActionBtn.addEventListener('pointerleave', () => {
      this.callbacks.onWavePreviewHoverChange(false);
      this.tooltips.hideTooltip(this.dockActionBtn);
    });

    actionGroup.append(this.dockCabinBtn, this.dockGuideBtn, this.dockActionBtn);
    mobileThumbRow.append(modeGroup, actionGroup);
    bottomDock.append(mobileThumbRow, sepLeft, contextGroup, sepRight);
    bottomArea.append(this.mobileInfoRibbon, bottomDock);

    this.hudLayer.append(topLeft, topCenter, topRight, this.toastLayer, bottomArea);

    // ==========================
    // 3. NON-BLOCKING RIGHT SIDE-DRAWER (DESKTOP) / BOTTOM SHEETS (MOBILE)
    // ==========================
    this.drawerBackdrop = el('div', 'hh-drawer-backdrop is-hidden');
    this.drawerBackdrop.addEventListener('click', (ev) => {
      if (ev.target === this.drawerBackdrop && this.activeDrawer !== null) {
        this.closeDrawers();
      }
    });

    // 3A. Structure & Landmark Inspector Sheet
    this.inspectorSheet = el('div', 'hh-sheet hh-sheet--inspector is-hidden');
    const inspHead = el('div', 'hh-sheet-head');
    const inspHeadLeft = el('div', 'hh-insp-head-row');
    this.inspIcon = el('span', 'hh-insp-icon', '🕯️');
    const inspTitleWrap = el('div', 'hh-sheet-title-wrap');
    const inspTitleLine = el('h2', 'hh-sheet-title');
    this.inspTitle = el('span', undefined, 'Candle Turret');
    this.inspLv = el('span', 'hh-insp-lv', 'Lv 1/3');
    inspTitleLine.append(this.inspTitle, this.inspLv);
    inspTitleWrap.append(inspTitleLine);
    inspHeadLeft.append(this.inspIcon, inspTitleWrap);
    const inspClose = el('button', 'hh-sheet-close', '✕');
    inspClose.type = 'button';
    inspClose.setAttribute('aria-label', 'Close Inspector');
    inspClose.addEventListener('click', () => this.callbacks.onCloseInspector());
    inspHead.append(inspHeadLeft, inspClose);

    const inspBody = el('div', 'hh-sheet-body');
    this.inspDesc = el('div', 'hh-insp-desc', '');
    this.inspStats = el('div', 'hh-insp-stats');

    this.inspTargetRow = el('div', 'hh-targeting-row is-hidden');
    this.inspTargetRow.append(el('span', 'hh-targeting-label', 'Targeting Priority'));
    this.inspTargetBtn = el('button', 'hh-targeting-btn', '🎯 Closest');
    this.inspTargetBtn.type = 'button';
    this.inspTargetBtn.addEventListener('click', () => {
      pulseHaptic(8);
      this.callbacks.onCycleTargetingInspected();
    });
    this.inspTargetRow.append(this.inspTargetBtn);

    this.inspActions = el('div', 'hh-insp-actions');
    this.inspPrimaryBtn = el('button', 'hh-btn hh-btn--primary');
    this.inspPrimaryBtn.type = 'button';
    this.inspPrimaryMain = el('span', undefined, '⬆ Upgrade');
    this.inspPrimarySub = el('span', 'hh-btn-sub');
    this.inspPrimaryBtn.append(this.inspPrimaryMain, this.inspPrimarySub);
    this.inspPrimaryBtn.addEventListener('click', () => {
      pulseHaptic(12);
      const tile = this.getInspectedTileObj();
      if (tile?.landmark) {
        if (!tile.landmark.restored) {
          this.callbacks.onRestoreLandmark();
        } else {
          this.callbacks.onUseLandmark();
        }
      } else {
        this.callbacks.onUpgradeInspected();
      }
    });

    this.inspSalvageBtn = el('button', 'hh-btn hh-btn--danger');
    this.inspSalvageBtn.type = 'button';
    this.inspSalvageSub = el('span', 'hh-btn-sub', '');
    this.inspSalvageBtn.append(el('span', undefined, '♻ Salvage'), this.inspSalvageSub);
    this.inspSalvageBtn.addEventListener('click', () => {
      pulseHaptic(10);
      this.callbacks.onSalvageInspected();
    });

    this.inspActions.append(this.inspPrimaryBtn, this.inspSalvageBtn);
    inspBody.append(this.inspDesc, this.inspStats, this.inspTargetRow, this.inspActions);
    this.inspectorSheet.append(inspHead, inspBody);

    // 3B. Cabin Hearth & Kitchen Drawer
    this.cabinSheet = el('div', 'hh-sheet is-hidden');
    const cabinHead = el('div', 'hh-sheet-head');
    const cabinTitleWrap = el('div', 'hh-sheet-title-wrap');
    cabinTitleWrap.append(el('h2', 'hh-sheet-title', '🏡 Cabin Hearth'));
    this.cabinSub = el('div', 'hh-sheet-sub', 'Lv 1 · Drafty Shanty');
    cabinTitleWrap.append(this.cabinSub);
    const cabinClose = el('button', 'hh-sheet-close', '✕');
    cabinClose.type = 'button';
    cabinClose.setAttribute('aria-label', 'Close Cabin');
    cabinClose.addEventListener('click', () => this.closeDrawers());
    cabinHead.append(cabinTitleWrap, cabinClose);

    const cabinBody = el('div', 'hh-sheet-body');
    this.cabinTrophyBanner = el(
      'div',
      'hh-trophy-banner is-hidden',
      '🏆 Golden Antler Trophy — Guardian of Hollow Hearth',
    );

    const statusCard = el('div', 'hh-card');
    const meterGroup = el('div', 'hh-meter-group');

    const hpRow = el('div', 'hh-meter-row');
    const hpTop = el('div', 'hh-meter-top');
    hpTop.append(el('span', undefined, '❤ Cabin Integrity'));
    this.cabinHpVal = el('span', undefined, '100 / 100');
    hpTop.append(this.cabinHpVal);
    const cHpTrack = el('div', 'hh-meter-track');
    this.cabinHpFill = el('div', 'hh-meter-fill hh-meter-fill--hp');
    cHpTrack.append(this.cabinHpFill);
    hpRow.append(hpTop, cHpTrack);

    const warmthRow = el('div', 'hh-meter-row');
    const warmthTop = el('div', 'hh-meter-top');
    warmthTop.append(el('span', undefined, '🔥 Hearth Warmth'));
    this.cabinWarmthVal = el('span', undefined, '75 / 100');
    warmthTop.append(this.cabinWarmthVal);
    const cWarmthTrack = el('div', 'hh-meter-track');
    this.cabinWarmthFill = el('div', 'hh-meter-fill hh-meter-fill--warmth');
    cWarmthTrack.append(this.cabinWarmthFill);
    warmthRow.append(warmthTop, cWarmthTrack);

    meterGroup.append(hpRow, warmthRow);
    this.cabinWarmthBadge = el('div', 'hh-warmth-badge', '');

    const hearthActions = el('div', 'hh-action-grid');
    this.cabinStokeBtn = el('button', 'hh-btn hh-btn--primary');
    this.cabinStokeBtn.type = 'button';
    this.cabinStokeSub = el('span', 'hh-btn-sub');
    this.cabinStokeBtn.append(el('span', undefined, '🔥 Stoke Hearth'), this.cabinStokeSub);
    this.cabinStokeBtn.addEventListener('click', () => {
      pulseHaptic(12);
      this.callbacks.onStokeHearth();
    });

    this.cabinRepairBtn = el('button', 'hh-btn hh-btn--secondary');
    this.cabinRepairBtn.type = 'button';
    this.cabinRepairSub = el('span', 'hh-btn-sub');
    this.cabinRepairBtn.append(el('span', undefined, '🔨 Mend Cabin'), this.cabinRepairSub);
    this.cabinRepairBtn.addEventListener('click', () => {
      pulseHaptic(12);
      this.callbacks.onRepairCabin();
    });
    hearthActions.append(this.cabinStokeBtn, this.cabinRepairBtn);
    statusCard.append(meterGroup, this.cabinWarmthBadge, hearthActions);

    const upgradeCard = el('div', 'hh-card');
    upgradeCard.append(el('div', 'hh-section-label', 'Cabin Renovation'));
    this.cabinUpgradeMeta = el('div', 'hh-upgrade-meta', '');
    this.cabinUpgradePerk = el('div', 'hh-upgrade-perk', '');
    this.cabinUpgradeBtn = el('button', 'hh-btn hh-btn--primary');
    this.cabinUpgradeBtn.type = 'button';
    this.cabinUpgradeLabel = el('span', undefined, 'Upgrade Cabin');
    this.cabinUpgradeSub = el('span', 'hh-btn-sub');
    this.cabinUpgradeBtn.append(this.cabinUpgradeLabel, this.cabinUpgradeSub);
    this.cabinUpgradeBtn.addEventListener('click', () => {
      pulseHaptic(16);
      this.callbacks.onUpgradeCabin();
    });
    upgradeCard.append(this.cabinUpgradeMeta, this.cabinUpgradePerk, this.cabinUpgradeBtn);

    const kitchenCard = el('div', 'hh-card');
    kitchenCard.append(el('div', 'hh-section-label', 'Cozy Kitchen & Pantry'));
    const pantryStrip = el('div', 'hh-pantry-strip');
    this.pantryPumpkins = el('div', 'hh-pantry-pill', '🎃 0');
    this.pantryBerries = el('div', 'hh-pantry-pill', '🫐 0');
    this.pantryTurnips = el('div', 'hh-pantry-pill', '🦴 0');
    this.pantryMoons = el('div', 'hh-pantry-pill', '🌙 0');
    pantryStrip.append(
      this.pantryPumpkins,
      this.pantryBerries,
      this.pantryTurnips,
      this.pantryMoons,
    );

    const brewList = el('div', 'hh-brew-list');
    const brewRowsMap = {} as Record<BrewType, BrewRowRefs>;
    for (const brew of BREW_ORDER) {
      const def = BREW_DEFS[brew];
      const row = el('div', 'hh-brew-row');
      const info = el('div', 'hh-brew-info');
      const nameRow = el('div', 'hh-brew-name-row');
      const nameEl = el('span', 'hh-brew-name', `${BREW_ICONS[brew]} ${def.name}`);
      const activeBadge = el('span', 'hh-brew-active is-hidden', 'Active');
      nameRow.append(nameEl, activeBadge);
      info.append(nameRow, el('div', 'hh-brew-desc', def.description));

      const brewBtn = el('button', 'hh-btn hh-btn--mint hh-brew-btn');
      brewBtn.type = 'button';
      const btnSub = el('span', 'hh-btn-sub');
      brewBtn.append(el('span', undefined, 'Brew'), btnSub);
      brewBtn.addEventListener('click', () => {
        pulseHaptic(12);
        this.callbacks.onBrew(brew);
      });
      row.append(info, brewBtn);
      brewList.append(row);
      brewRowsMap[brew] = { activeBadge, button: brewBtn, btnSub };
    }
    this.brewRows = brewRowsMap;
    kitchenCard.append(pantryStrip, brewList);

    const catCard = el('div', 'hh-card');
    catCard.append(el('div', 'hh-section-label', 'Porch Companion'));
    const catRow = el('div', 'hh-cat-card');
    catRow.append(el('div', 'hh-cat-avatar', '🐈‍⬛'));
    const catInfo = el('div', 'hh-cat-info');
    catInfo.append(el('div', 'hh-cat-title', 'Bramble the Black Cat'));
    this.catStatusText = el('div', 'hh-cat-status', 'Curled on the warm porch planks.');
    catInfo.append(this.catStatusText);

    this.catPetBtn = el('button', 'hh-btn hh-btn--secondary');
    this.catPetBtn.type = 'button';
    this.catPetSub = el('span', 'hh-btn-sub', `+${CAT_PET_EMBERS}✨ +${CAT_PET_WARMTH}🔥`);
    this.catPetBtn.append(el('span', undefined, 'Pet Bramble'), this.catPetSub);
    this.catPetBtn.addEventListener('click', () => {
      pulseHaptic(10);
      this.callbacks.onPetCat();
    });
    catRow.append(catInfo, this.catPetBtn);
    catCard.append(catRow);

    cabinBody.append(this.cabinTrophyBanner, statusCard, upgradeCard, kitchenCard, catCard);
    this.cabinSheet.append(cabinHead, cabinBody);

    // 3C. Field Guide / Almanac Drawer (5 tabs incl. Landmarks!)
    this.guideSheet = el('div', 'hh-sheet is-hidden');
    const guideHead = el('div', 'hh-sheet-head');
    const guideTitleWrap = el('div', 'hh-sheet-title-wrap');
    guideTitleWrap.append(
      el('h2', 'hh-sheet-title', '📖 Field Guide'),
      el('div', 'hh-sheet-sub', 'Crops, Towers, Spookies & Forest Landmarks'),
    );
    const guideClose = el('button', 'hh-sheet-close', '✕');
    guideClose.type = 'button';
    guideClose.setAttribute('aria-label', 'Close Field Guide');
    guideClose.addEventListener('click', () => this.closeDrawers());
    guideHead.append(guideTitleWrap, guideClose);

    const guideTabsBar = el('div', 'hh-tabs');
    const tabMeta: Array<{ id: GuideTab; label: string }> = [
      { id: 'basics', label: 'Basics' },
      { id: 'crops', label: 'Crops' },
      { id: 'towers', label: 'Towers' },
      { id: 'spookies', label: 'Spookies' },
      { id: 'landmarks', label: 'Glades' },
    ];
    const tabBtnsMap = {} as Record<GuideTab, HTMLButtonElement>;
    for (const tab of tabMeta) {
      const btn = el('button', 'hh-tab-btn', tab.label);
      btn.type = 'button';
      btn.addEventListener('click', () => {
        pulseHaptic(6);
        this.setGuideTab(tab.id);
      });
      guideTabsBar.append(btn);
      tabBtnsMap[tab.id] = btn;
    }
    this.guideTabBtns = tabBtnsMap;

    const guideBody = el('div', 'hh-sheet-body');
    this.guidePanels = {
      basics: this.buildGuideBasicsPanel(),
      crops: this.buildGuideCropsPanel(),
      towers: this.buildGuideTowersPanel(),
      spookies: this.buildGuideSpookiesPanel(),
      landmarks: this.buildGuideLandmarksPanel(),
    };
    guideBody.append(
      this.guidePanels.basics,
      this.guidePanels.crops,
      this.guidePanels.towers,
      this.guidePanels.spookies,
      this.guidePanels.landmarks,
    );
    this.guideSheet.append(guideHead, guideTabsBar, guideBody);
    this.setGuideTab('basics');

    // 3D. Settings Drawer (Volume Sliders, Quality Tier, Replay Hints, Hotkeys)
    this.settingsSheet = el('div', 'hh-sheet is-hidden');
    const setHead = el('div', 'hh-sheet-head');
    const setTitleWrap = el('div', 'hh-sheet-title-wrap');
    setTitleWrap.append(
      el('h2', 'hh-sheet-title', '⚙️ Settings'),
      el('div', 'hh-sheet-sub', 'Audio, Graphics, Controls & Save'),
    );
    const setClose = el('button', 'hh-sheet-close', '✕');
    setClose.type = 'button';
    setClose.setAttribute('aria-label', 'Close Settings');
    setClose.addEventListener('click', () => this.closeDrawers());
    setHead.append(setTitleWrap, setClose);

    const setBody = el('div', 'hh-sheet-body');
    const toggleList = el('div', 'hh-toggle-list');

    const makeToggleRow = (
      title: string,
      sub: string,
      onClick: () => void,
    ): [HTMLButtonElement, HTMLSpanElement] => {
      const row = el('button', 'hh-toggle-row');
      row.type = 'button';
      const txt = el('div', 'hh-toggle-text');
      txt.append(el('span', 'hh-toggle-title', title), el('span', 'hh-toggle-sub', sub));
      const pill = el('span', 'hh-toggle-pill', 'ON');
      row.append(txt, pill);
      row.addEventListener('click', () => {
        pulseHaptic(8);
        onClick();
      });
      return [row, pill];
    };

    const makeSliderRow = (
      title: string,
      onInput: (val: number) => void,
    ): [HTMLDivElement, HTMLInputElement, HTMLSpanElement] => {
      const row = el('div', 'hh-slider-row');
      const head = el('div', 'hh-slider-head');
      const valSpan = el('span', 'hh-slider-val', '100%');
      head.append(el('span', undefined, title), valSpan);
      const input = el('input', 'hh-slider');
      input.type = 'range';
      input.min = '0';
      input.max = '100';
      input.step = '5';
      input.value = '100';
      input.addEventListener('input', () => {
        const pct = Number(input.value);
        valSpan.textContent = `${pct}%`;
        onInput(pct / 100);
      });
      row.append(head, input);
      return [row, input, valSpan];
    };

    const [musicRow, musicPill] = makeToggleRow(
      '🎵 Music & Ambience',
      'Kalimba days, spooky waltz nights, autumn breeze & hearth crackle',
      () => this.callbacks.onToggleMusic(),
    );
    const [musicSliderRow, musicSlider, musicVal] = makeSliderRow('Music Volume', (v) =>
      this.callbacks.onSetMusicVolume(v),
    );
    const [sfxRow, sfxPill] = makeToggleRow(
      '🔊 Sound Effects',
      'Stereo-panned tools, towers, chimes & Bramble purrs',
      () => this.callbacks.onToggleSfx(),
    );
    const [sfxSliderRow, sfxSlider, sfxVal] = makeSliderRow('SFX Volume', (v) =>
      this.callbacks.onSetSfxVolume(v),
    );
    const [chillRow, chillPill] = makeToggleRow(
      '☕ Chill Day Pause',
      'Pause daytime countdown & ring the Dusk Bell whenever ready',
      () => this.callbacks.onTogglePause(),
    );
    const [qualityRow, qualityPill] = makeToggleRow(
      '✨ Atmosphere Quality',
      'Desktop Rich adds drifting mist, window spills & extra fireflies',
      () => this.callbacks.onToggleQualityTier(),
    );
    const [uiScaleRow, uiScalePill] = makeToggleRow(
      '🔍 UI Scale (4K / TV)',
      'Auto scales up on 4K TVs & ultrawides; tap to cycle 100%–160%',
      () => this.callbacks.onCycleUiScale(),
    );
    const [trackpadRow, trackpadPill] = makeToggleRow(
      '🖱️ Trackpad Scroll',
      'Auto: 2-finger pan + pinch zoom (mouse wheel always zooms)',
      () => this.callbacks.onToggleTrackpadMode(),
    );

    this.setMusicPill = musicPill;
    this.setSfxPill = sfxPill;
    this.setChillPill = chillPill;
    this.setQualityPill = qualityPill;
    this.setUiScalePill = uiScalePill;
    this.setTrackpadPill = trackpadPill;
    this.setMusicSlider = musicSlider;
    this.setMusicVal = musicVal;
    this.setSfxSlider = sfxSlider;
    this.setSfxVal = sfxVal;

    toggleList.append(
      musicRow,
      musicSliderRow,
      sfxRow,
      sfxSliderRow,
      chillRow,
      qualityRow,
      uiScaleRow,
      trackpadRow,
    );

    // Portable Save Code Card (cross-device transfer: Desktop, 4K TV, Ebook, Pixel 11 Pro)
    const saveCodeCard = el('div', 'hh-card');
    saveCodeCard.append(
      el('div', 'hh-section-label', 'Portable Save Code'),
      el(
        'div',
        'hh-savecode-desc',
        'Carry your valley across Desktop, OLED TV, Ebook laptop & Pixel phone.',
      ),
    );
    this.setSaveCodeInput = el('textarea', 'hh-savecode-input');
    this.setSaveCodeInput.rows = 2;
    this.setSaveCodeInput.spellcheck = false;
    this.setSaveCodeInput.placeholder = 'Copy your HH2:... code or paste one here to restore';

    const saveCodeBtns = el('div', 'hh-action-grid');
    const copyCodeBtn = el('button', 'hh-btn hh-btn--secondary', '📋 Copy Code');
    copyCodeBtn.type = 'button';
    copyCodeBtn.addEventListener('click', () => {
      pulseHaptic(8);
      const code = this.callbacks.onExportSaveCode();
      this.setSaveCodeInput.value = code;
      this.setSaveCodeInput.focus();
      this.setSaveCodeInput.select();
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        void navigator.clipboard
          .writeText(code)
          .then(() => {
            this.showToast('Save code copied to clipboard!', 'good');
          })
          .catch(() => {
            this.showToast('Save code ready — press Ctrl+C / Copy!', 'info');
          });
      } else {
        this.showToast('Save code generated — copy from the box above!', 'info');
      }
    });

    const loadCodeBtn = el('button', 'hh-btn hh-btn--mint', '📥 Load Code');
    loadCodeBtn.type = 'button';
    loadCodeBtn.addEventListener('click', () => {
      pulseHaptic(12);
      const raw = this.setSaveCodeInput.value.trim();
      if (!raw) {
        this.showToast('Paste a Hollow Hearth save code first.', 'warn');
        return;
      }
      if (this.callbacks.onImportSaveCode(raw)) {
        this.setSaveCodeInput.value = '';
        this.closeDrawers();
      }
    });
    saveCodeBtns.append(copyCodeBtn, loadCodeBtn);
    saveCodeCard.append(this.setSaveCodeInput, saveCodeBtns);

    // Desktop keyboard shortcuts card
    const hotkeyCard = el('div', 'hh-card');
    hotkeyCard.append(el('div', 'hh-section-label', 'Desktop & Trackpad Controls'));
    const hotkeyGrid = el('div', 'hh-hotkey-grid');
    const shortcuts: Array<[string, string]> = [
      ['Pan', 'WASD / 2-Finger'],
      ['Zoom', 'Wheel / Pinch'],
      ['Home', 'H'],
      ['Tend / Build', 'T / B / Tab'],
      ['Seeds / Towers', '1 – 8'],
      ['Cabin / Guide', 'C / G'],
      ['Minimap', 'M'],
      ['Pause / Speed', 'Space / F'],
      ['Start Night', 'N'],
      ['Upg / Target', 'U / R'],
    ];
    for (const [desc, key] of shortcuts) {
      const item = el('div', 'hh-hotkey-item');
      item.append(el('span', undefined, desc), el('span', 'hh-hotkey-key', key));
      hotkeyGrid.append(item);
    }
    hotkeyCard.append(hotkeyGrid);

    const setActions = el('div', 'hh-settings-actions');
    const replayHintsBtn = el('button', 'hh-btn hh-btn--secondary', '✨ Replay Guided Hints');
    replayHintsBtn.type = 'button';
    replayHintsBtn.addEventListener('click', () => {
      pulseHaptic(8);
      this.closeDrawers();
      this.callbacks.onRestartOnboarding();
    });

    const returnTitleBtn = el('button', 'hh-btn hh-btn--secondary', '🏡 Return to Title Screen');
    returnTitleBtn.type = 'button';
    returnTitleBtn.addEventListener('click', () => {
      pulseHaptic(10);
      this.closeDrawers();
      this.localTitleReturn = true;
      this.lastTitleKey = '';
      if (this.lastState && this.lastView) {
        this.syncTitleOverlay(this.lastState, this.lastView);
      } else {
        this.titleOverlay.classList.remove('is-hidden');
      }
    });

    this.setResetBtn = el('button', 'hh-btn hh-btn--danger', '🗑 Reset Homestead Save');
    this.setResetBtn.type = 'button';
    this.setResetBtn.addEventListener('click', () => {
      pulseHaptic(14);
      if (!this.resetConfirmArmed) {
        this.armResetConfirm();
        return;
      }
      this.disarmResetConfirm();
      this.closeDrawers();
      this.localTitleReturn = false;
      this.callbacks.onResetSave();
    });

    setActions.append(replayHintsBtn, returnTitleBtn, this.setResetBtn);
    setBody.append(toggleList, saveCodeCard, hotkeyCard, setActions);
    this.settingsSheet.append(setHead, setBody);

    this.drawerBackdrop.append(
      this.inspectorSheet,
      this.cabinSheet,
      this.guideSheet,
      this.settingsSheet,
    );

    // ==========================
    // 4. DAWN SUMMARY OVERLAY
    // ==========================
    this.dawnOverlay = el('section', 'hh-dawn-overlay is-hidden');
    this.dawnCard = el('div', 'hh-dawn-card');

    const dawnHead = el('div', 'hh-dawn-head');
    this.dawnIcon = el('div', 'hh-dawn-icon', '☀️');
    this.dawnTitle = el('h2', 'hh-dawn-title', 'Dawn of Day 2');
    this.dawnSub = el('p', 'hh-dawn-sub', 'Night 1 Survived!');
    dawnHead.append(this.dawnIcon, this.dawnTitle, this.dawnSub);

    this.dawnTrophy = el(
      'div',
      'hh-trophy-banner is-hidden',
      '🏆 The Hollow Stag Banished! Golden Antler Trophy Unlocked!',
    );

    const dawnGrid = el('div', 'hh-dawn-grid');
    const makeDawnStat = (): [HTMLDivElement, HTMLDivElement, HTMLDivElement] => {
      const box = el('div', 'hh-dawn-stat');
      const lb = el('div', 'hh-dawn-stat-label', '');
      const val = el('div', 'hh-dawn-stat-val', '');
      box.append(lb, val);
      return [box, lb, val];
    };
    const [st1, st1L, st1V] = makeDawnStat();
    const [st2, st2L, st2V] = makeDawnStat();
    const [st3, st3L, st3V] = makeDawnStat();
    const [st4, st4L, st4V] = makeDawnStat();
    this.dawnStat1Label = st1L;
    this.dawnStat1Val = st1V;
    this.dawnStat2Label = st2L;
    this.dawnStat2Val = st2V;
    this.dawnStat3Label = st3L;
    this.dawnStat3Val = st3V;
    this.dawnStat4Label = st4L;
    this.dawnStat4Val = st4V;
    dawnGrid.append(st1, st2, st3, st4);

    this.dawnNote = el('p', 'hh-dawn-note', '');
    this.dawnCtaBtn = el('button', 'hh-btn hh-btn--primary hh-dawn-cta', 'Begin Day 2');
    this.dawnCtaBtn.type = 'button';
    this.dawnCtaBtn.addEventListener('click', () => {
      // 450ms Dawn Summary input grace prevents frantic end-of-night clicks from skipping rewards
      if (performance.now() - this.dawnShownAt < DAWN_GRACE_MS) {
        return;
      }
      pulseHaptic(14);
      this.callbacks.onDismissDawn();
    });

    this.dawnCard.append(dawnHead, this.dawnTrophy, dawnGrid, this.dawnNote, this.dawnCtaBtn);
    this.dawnOverlay.append(this.dawnCard);

    // ==========================
    // 5. FULL-BLEED RESPONSIVE TITLE SCREEN
    // ==========================
    this.titleOverlay = el('section', 'hh-title-overlay is-hidden');
    const titleArt = el('img', 'hh-title-art');
    titleArt.src = resolveTitleArtUrl();
    titleArt.alt = 'Hollow Hearth wooden cabin glowing beneath a harvest moon';
    titleArt.decoding = 'async';

    const titleScrim = el('div', 'hh-title-scrim');
    const titleTop = el('div', 'hh-title-top');
    const titleAudioRow = el('div', 'hh-title-audio');
    this.titleMusicBtn = el('button', 'hh-title-pill', '🎵 Music');
    this.titleMusicBtn.type = 'button';
    this.titleMusicBtn.addEventListener('click', () => {
      pulseHaptic(8);
      this.callbacks.onToggleMusic();
    });
    this.titleSfxBtn = el('button', 'hh-title-pill', '🔊 SFX');
    this.titleSfxBtn.type = 'button';
    this.titleSfxBtn.addEventListener('click', () => {
      pulseHaptic(8);
      this.callbacks.onToggleSfx();
    });
    titleAudioRow.append(this.titleMusicBtn, this.titleSfxBtn);
    titleTop.append(titleAudioRow);

    const titleHeroCol = el('div', 'hh-title-hero-col');
    const crest = el('div', 'hh-title-crest');
    crest.append(
      el('div', 'hh-title-kicker', 'Autumn Valley & Lantern Defense'),
      el('h1', 'hh-title-logo', 'HOLLOW HEARTH'),
      el('div', 'hh-title-divider', '✦ 🌙 ✦'),
      el(
        'p',
        'hh-title-tagline',
        'Tend the valley • Restore ancient glades • Survive the night',
      ),
    );

    const titleBottom = el('div', 'hh-title-bottom');
    this.titleContinueBtn = el('button', 'hh-btn hh-title-cta hh-title-cta--primary is-hidden');
    this.titleContinueBtn.type = 'button';
    this.titleContinueSub = el('span', 'hh-title-save-sub', '');
    this.titleContinueBtn.append(
      el('span', undefined, 'Continue Homestead'),
      this.titleContinueSub,
    );
    this.titleContinueBtn.addEventListener('click', () => {
      pulseHaptic(14);
      this.disarmNewGameConfirm();
      this.localTitleReturn = false;
      this.lastTitleKey = '';
      this.titleOverlay.classList.add('is-hidden');
      this.callbacks.onContinueGame();
    });

    this.titleNewBtn = el('button', 'hh-btn hh-title-cta hh-title-cta--primary');
    this.titleNewBtn.type = 'button';
    this.titleNewLabel = el('span', undefined, 'New Homestead');
    this.titleNewBtn.append(this.titleNewLabel);
    this.titleNewBtn.addEventListener('click', () => {
      pulseHaptic(14);
      const hasExisting = Boolean(this.lastView?.hasSave || this.localTitleReturn);
      if (hasExisting && !this.newGameConfirmArmed) {
        this.armNewGameConfirm();
        return;
      }
      this.disarmNewGameConfirm();
      this.localTitleReturn = false;
      this.callbacks.onStartNewGame();
    });

    titleBottom.append(this.titleContinueBtn, this.titleNewBtn);
    titleHeroCol.append(crest, titleBottom);
    this.titleOverlay.append(titleArt, titleScrim, titleTop, titleHeroCol);

    // Mount complete shell
    this.shell.append(
      this.canvasStage,
      this.hudLayer,
      this.drawerBackdrop,
      this.dawnOverlay,
      this.titleOverlay,
    );
    this.root.append(this.shell);

    // Dismiss pinned Pantry popover when clicking outside
    this.handleDocPointerDown = (ev: PointerEvent) => {
      if (this.tooltips.isPantryOpen() && !this.tooltips.containsPantryTarget(ev.target as Node)) {
        this.tooltips.hidePantry(true);
      }
    };
    window.addEventListener('pointerdown', this.handleDocPointerDown, { passive: true });
  }

  public getCanvas(): HTMLCanvasElement {
    return this.canvas;
  }

  public getCanvasStage(): HTMLElement {
    return this.canvasStage;
  }

  public openCabinModal(): void {
    this.setActiveDrawer('cabin');
    this.callbacks.onCabinOpened();
  }

  public toggleCabinDrawer(): void {
    if (this.activeDrawer === 'cabin') {
      this.closeDrawers();
    } else {
      this.openCabinModal();
    }
  }

  public openGuideModal(): void {
    this.setActiveDrawer('guide');
  }

  public toggleGuideDrawer(): void {
    if (this.activeDrawer === 'guide') {
      this.closeDrawers();
    } else {
      this.openGuideModal();
    }
  }

  public toggleSettingsDrawer(): void {
    if (this.activeDrawer === 'settings') {
      this.closeDrawers();
    } else {
      this.setActiveDrawer('settings');
    }
  }

  public closeModals(): void {
    this.closeDrawers();
  }

  public closeDrawers(): void {
    this.disarmResetConfirm();
    this.setActiveDrawer(null);
  }

  public isBlockingDrawerOpen(): boolean {
    return this.activeDrawer !== null || this.dawnVisible || this.localTitleReturn;
  }

  public isAnyModalOpen(): boolean {
    return this.isBlockingDrawerOpen();
  }

  public hasOpenDrawer(): boolean {
    return this.activeDrawer !== null;
  }

  public pulseSparkCooldown(): void {
    this.sparkBox.classList.remove('is-pulse-cd');
    void this.sparkBox.offsetWidth;
    this.sparkBox.classList.add('is-pulse-cd');
  }

  public setTouchInputActive(active: boolean): void {
    if (this.touchInputActive === active) return;
    this.touchInputActive = active;
    this.shell.classList.toggle('is-touch-input', active);
    if (active) {
      this.tooltips.hideTooltip();
      this.tooltips.updateCursorChip(0, 0, null);
    }
  }

  public updateCursorChip(clientX: number, clientY: number, data: CursorChipData | null): void {
    if (!this.canUseDesktopHover() || this.isBlockingDrawerOpen() || this.lastView?.showTitle) {
      this.tooltips.updateCursorChip(0, 0, null);
      return;
    }
    this.tooltips.updateCursorChip(clientX, clientY, data);
  }

  public renderMinimap(
    state: GameState,
    viewport: MinimapViewportRect,
    nowMs: number,
  ): void {
    if (!this.lastView?.minimapVisible || this.lastView.showTitle || this.localTitleReturn) {
      return;
    }
    const preview = getUpcomingWavePreview(state);
    const activeGates = preview.gates.map((g) => g.gateIndex);
    this.minimap.render(state, viewport, activeGates, nowMs);
  }

  public showToast(message: string, tone: 'info' | 'good' | 'warn' = 'info'): void {
    if (!message) return;
    const now = performance.now();
    if (message === this.lastToastText && now - this.lastToastAt < TOAST_DEDUPE_MS) {
      return;
    }
    this.lastToastText = message;
    this.lastToastAt = now;

    while (this.toastLayer.children.length >= 3) {
      this.toastLayer.firstElementChild?.remove();
    }
    const toast = el('div', `hh-toast hh-toast--${tone}`, message);
    this.toastLayer.append(toast);

    const fadeId = window.setTimeout(() => {
      this.toastTimers.delete(fadeId);
      toast.classList.add('is-leaving');
      const removeId = window.setTimeout(() => {
        this.toastTimers.delete(removeId);
        toast.remove();
      }, 250);
      this.toastTimers.add(removeId);
    }, 2350);
    this.toastTimers.add(fadeId);
  }

  public triggerStartNightAction(): void {
    this.handlePrimaryActionClick();
  }

  public sync(state: GameState, view: HudViewState): void {
    this.lastState = state;
    this.lastView = view;

    const effectiveShowTitle = view.showTitle || this.localTitleReturn;
    this.syncTitleOverlay(state, view);
    this.syncTopHud(state, view);
    this.syncWaveAndQuest(state, view, effectiveShowTitle);
    this.syncBossBar(state, effectiveShowTitle);
    this.syncInspector(state, view);
    this.syncContextStrip(state, view);
    this.syncDock(state, view);
    this.syncDawnOverlay(state, effectiveShowTitle);
    this.tooltips.syncPantry(state.inventory);

    if (this.activeDrawer === 'cabin') {
      this.syncCabinDrawer(state);
    } else if (this.activeDrawer === 'settings') {
      this.syncSettingsDrawer(state, view);
    }
  }

  public dispose(): void {
    window.removeEventListener('pointerdown', this.handleDocPointerDown);
    this.disarmResetConfirm();
    this.disarmNewGameConfirm();
    this.disarmNightConfirm();
    for (const id of this.toastTimers) {
      window.clearTimeout(id);
    }
    this.toastTimers.clear();
    this.minimap.dispose();
    this.tooltips.dispose();
    this.root.innerHTML = '';
  }

  // ==========================
  // INTERNAL HELPERS
  // ==========================

  private handlePrimaryActionClick(): void {
    if (!this.lastState) return;
    if (this.lastState.phase === 'night') {
      this.callbacks.onToggleNightSpeed();
      return;
    }

    // Zero-Tower Night 1 Guardrail
    if (
      this.lastState.day === 1 &&
      !hasDefenseTowers(this.lastState) &&
      !this.nightConfirmArmed
    ) {
      this.armNightConfirm();
      this.showToast(
        'No towers built yet — press Night again to brave the dark with Sparks alone!',
        'warn',
      );
      return;
    }

    this.disarmNightConfirm();
    this.closeDrawers();
    this.callbacks.onStartNight();
  }

  private getInspectedTileObj() {
    const pos = this.lastView?.inspectedTile;
    if (!pos || !this.lastState) return null;
    return this.lastState.tiles[pos.row]?.[pos.col] ?? null;
  }

  private setActiveDrawer(kind: DrawerKind): void {
    this.activeDrawer = kind;
    this.updateDrawerBackdropVisibility();
    this.cabinSheet.classList.toggle('is-hidden', kind !== 'cabin');
    this.guideSheet.classList.toggle('is-hidden', kind !== 'guide');
    this.settingsSheet.classList.toggle('is-hidden', kind !== 'settings');

    if (kind !== null) {
      this.tooltips.hideTooltip();
    }

    if (kind === 'cabin' && this.lastState) {
      this.lastCabinKey = '';
      this.syncCabinDrawer(this.lastState);
    } else if (kind === 'settings' && this.lastState && this.lastView) {
      this.lastSettingsKey = '';
      this.syncSettingsDrawer(this.lastState, this.lastView);
    }
    if (this.lastState && this.lastView) {
      this.lastDockKey = '';
      this.syncDock(this.lastState, this.lastView);
    }
  }

  private updateDrawerBackdropVisibility(): void {
    const hasInspector = !this.inspectorSheet.classList.contains('is-hidden');
    const hasModal = this.activeDrawer !== null;
    this.drawerBackdrop.classList.toggle('is-hidden', !hasModal && !hasInspector);
    // On mobile (<900px) modal drawers show a soft scrim; inspector stays lightweight
    this.drawerBackdrop.classList.toggle('is-modal-scrim', hasModal);
    // If a modal drawer opens while inspector is visible, prioritize modal drawer
    if (hasModal) {
      this.inspectorSheet.classList.add('is-hidden');
    }
  }

  private setGuideTab(tab: GuideTab): void {
    const tabs: GuideTab[] = ['basics', 'crops', 'towers', 'spookies', 'landmarks'];
    for (const t of tabs) {
      this.guideTabBtns[t].classList.toggle('is-active', t === tab);
      this.guidePanels[t].classList.toggle('is-hidden', t !== tab);
    }
  }

  private canUseDesktopHover(): boolean {
    return isFineDesktopPointer() && !this.touchInputActive;
  }

  private bindSimpleTooltip(
    elTarget: HTMLElement,
    buildData: () => RichTooltipData,
    side: 'above' | 'below' | 'left' | 'right',
  ): void {
    elTarget.addEventListener('pointerenter', () => {
      if (!this.canUseDesktopHover()) return;
      this.callbacks.onHoverTick();
      this.tooltips.showTooltip(elTarget, buildData(), side);
    });
    elTarget.addEventListener('pointerleave', () => {
      this.tooltips.hideTooltip(elTarget);
    });
  }

  private buildSeedTooltip(crop: CropType): RichTooltipData {
    const def = CROP_DEFS[crop];
    const st = this.lastState;
    const locked = st ? st.cabin.level < def.unlockCabinLevel : false;
    const owned = st ? st.seeds[crop] : 0;
    const stats: string[] = [`Harvest +${def.harvestEmbers}✨`];
    if (def.harvestStone > 0) stats.push(`+${def.harvestStone}🪨`);
    if (def.wateredBonusEmbers > 0) stats.push(`+${def.wateredBonusEmbers}✨ Watered`);
    if (def.regrows) stats.push('Regrows');
    if (def.seedDropChance > 0) stats.push(`${Math.round(def.seedDropChance * 100)}% Spare Seed`);

    return {
      title: `${CROP_META[crop].icon} ${def.name}`,
      badge: locked
        ? `🔒 Cabin Lv ${def.unlockCabinLevel}`
        : owned > 0
          ? `Owned ×${owned}`
          : `Buy ${def.seedCost}✨`,
      badgeTone: locked ? 'warn' : owned > 0 ? 'gold' : 'mint',
      description: def.description,
      stats,
      costs:
        !locked && owned <= 0 && st
          ? buildCostTokens({ embers: def.seedCost }, st.resources, st.inventory)
          : undefined,
      footer: 'Planting & watering cost 0⚡. Southern Fertile Glade gives +25% 2x harvest & +2✨!',
    };
  }

  private buildStructureTooltip(type: StructureType): RichTooltipData {
    const def = STRUCTURE_DEFS[type];
    const lv1 = def.levels[0];
    const st = this.lastState;
    const locked = st ? st.cabin.level < def.unlockCabinLevel : false;
    const stats: string[] = [];
    if (lv1.damage > 0) stats.push(`⚔ ${lv1.damage} Dmg`);
    if (lv1.range > 0) stats.push(`🎯 ${lv1.range.toFixed(1)} Rng`);
    if (lv1.fireRate > 0) stats.push(`⚡ ${lv1.fireRate.toFixed(2)}/s`);
    if (lv1.splashRadius > 0) stats.push(`💥 ${lv1.splashRadius.toFixed(1)} Splash`);
    if (lv1.slowAmount > 0) stats.push(`❄ ${Math.round(lv1.slowAmount * 100)}% Slow`);
    if (lv1.stunDuration > 0) stats.push(`🔔 ${lv1.stunDuration.toFixed(1)}s Stun`);
    if (type === 'fence') stats.push(`🛡 ${lv1.maxHp} HP`);
    if (lv1.auraHaste > 0) stats.push(`🔥 +${Math.round(lv1.auraHaste * 100)}% Haste`);
    if (lv1.doubleHarvestBonus > 0) {
      stats.push(`🌾 +${Math.round(lv1.doubleHarvestBonus * 100)}% 2x Crop`);
    }
    if (lv1.lightRadius > 0) stats.push(`💡 ${lv1.lightRadius.toFixed(1)} Light`);

    return {
      title: `${STRUCTURE_META[type].icon} ${def.name}`,
      badge: locked ? `🔒 Cabin Lv ${def.unlockCabinLevel}` : def.category.toUpperCase(),
      badgeTone: locked ? 'warn' : def.category === 'tower' ? 'gold' : 'mint',
      description: def.description,
      stats,
      costs: st ? buildCostTokens(def.cost, st.resources, st.inventory) : undefined,
      footer: 'Right-click or Esc cancels Build mode.',
    };
  }

  private buildWaveTooltip(state: GameState): RichTooltipData {
    const preview = getUpcomingWavePreview(state);
    const gateLines = preview.gates.map((g) => {
      const mobs = Object.entries(g.counts)
        .filter(([, cnt]) => (cnt ?? 0) > 0)
        .map(([t, cnt]) => `${MONSTER_ICONS[t as MonsterType]}${cnt}`)
        .join(' ');
      return `${DIR_SHORT[g.direction] ?? g.label}: ${mobs}`;
    });
    const modBadge =
      preview.modifier === 'blood_moon'
        ? '🩸 Blood Moon'
        : preview.modifier === 'harvest_moon'
          ? '🌕 Harvest Moon (+50%✨)'
          : preview.hasBoss
            ? '🦌 Boss Night'
            : `${preview.totalMonsters} Spookies`;

    return {
      title: `Night ${preview.nightNumber} Forecast`,
      badge: modBadge,
      badgeTone: preview.hasBoss || preview.modifier === 'blood_moon' ? 'warn' : 'gold',
      description: preview.tip,
      stats: gateLines,
      footer: 'Glowing valley trails show exact monster routes from each active Forest Gate!',
    };
  }

  private armResetConfirm(): void {
    this.resetConfirmArmed = true;
    this.setResetBtn.textContent = '⚠ Tap Again to Erase Save';
    this.setResetBtn.classList.remove('hh-btn--danger');
    this.setResetBtn.classList.add('hh-btn--danger-confirm');
    if (this.resetConfirmTimer !== null) window.clearTimeout(this.resetConfirmTimer);
    this.resetConfirmTimer = window.setTimeout(() => this.disarmResetConfirm(), 4000);
  }

  private disarmResetConfirm(): void {
    this.resetConfirmArmed = false;
    if (this.resetConfirmTimer !== null) {
      window.clearTimeout(this.resetConfirmTimer);
      this.resetConfirmTimer = null;
    }
    this.setResetBtn.textContent = '🗑 Reset Homestead Save';
    this.setResetBtn.classList.remove('hh-btn--danger-confirm');
    this.setResetBtn.classList.add('hh-btn--danger');
  }

  private armNewGameConfirm(): void {
    this.newGameConfirmArmed = true;
    this.titleNewLabel.textContent = '⚠ Tap Again to Start Fresh';
    this.titleNewBtn.classList.remove('hh-title-cta--secondary');
    this.titleNewBtn.classList.add('hh-btn--danger-confirm');
    if (this.newGameConfirmTimer !== null) window.clearTimeout(this.newGameConfirmTimer);
    this.newGameConfirmTimer = window.setTimeout(() => {
      this.disarmNewGameConfirm();
      if (this.lastState && this.lastView) {
        this.lastTitleKey = '';
        this.syncTitleOverlay(this.lastState, this.lastView);
      }
    }, 4000);
  }

  private disarmNewGameConfirm(): void {
    this.newGameConfirmArmed = false;
    if (this.newGameConfirmTimer !== null) {
      window.clearTimeout(this.newGameConfirmTimer);
      this.newGameConfirmTimer = null;
    }
    this.titleNewBtn.classList.remove('hh-btn--danger-confirm');
  }

  private armNightConfirm(): void {
    this.nightConfirmArmed = true;
    this.lastDockKey = '';
    if (this.nightConfirmTimer !== null) window.clearTimeout(this.nightConfirmTimer);
    this.nightConfirmTimer = window.setTimeout(() => {
      this.disarmNightConfirm();
      if (this.lastState && this.lastView) {
        this.lastDockKey = '';
        this.syncDock(this.lastState, this.lastView);
      }
    }, 4000);
  }

  private disarmNightConfirm(): void {
    this.nightConfirmArmed = false;
    if (this.nightConfirmTimer !== null) {
      window.clearTimeout(this.nightConfirmTimer);
      this.nightConfirmTimer = null;
    }
  }

  // ==========================
  // DIFF-FRIENDLY SYNC METHODS
  // ==========================

  private syncTitleOverlay(state: GameState, view: HudViewState): void {
    const show = view.showTitle || this.localTitleReturn;
    const canContinue = view.hasSave || this.localTitleReturn;
    const preview =
      view.savePreview ??
      (this.localTitleReturn
        ? {
            day: state.day,
            cabinLevel: state.cabin.level,
            nightsSurvived: state.totalNightsSurvived,
          }
        : null);

    const key = `${show}|${canContinue}|${preview?.day ?? 0}|${preview?.cabinLevel ?? 0}|${preview?.nightsSurvived ?? 0}|${view.musicMuted}|${view.sfxMuted}|${this.newGameConfirmArmed}`;
    if (key === this.lastTitleKey) return;
    this.lastTitleKey = key;

    this.titleOverlay.classList.toggle('is-hidden', !show);
    if (!show) return;

    this.titleMusicBtn.textContent = view.musicMuted ? '🔇 Music' : '🎵 Music';
    this.titleMusicBtn.classList.toggle('is-muted', view.musicMuted);
    this.titleSfxBtn.textContent = view.sfxMuted ? '🔇 SFX' : '🔊 SFX';
    this.titleSfxBtn.classList.toggle('is-muted', view.sfxMuted);

    this.titleContinueBtn.classList.toggle('is-hidden', !canContinue);
    if (canContinue) {
      this.titleContinueSub.textContent = preview
        ? `Day ${preview.day} · Cabin Lv ${preview.cabinLevel} · ${preview.nightsSurvived} Nights Survived`
        : 'Resume your autumn valley';
    }

    if (!this.newGameConfirmArmed) {
      this.titleNewLabel.textContent = canContinue ? 'New Homestead' : 'Begin Homestead';
      this.titleNewBtn.classList.toggle('hh-title-cta--secondary', canContinue);
      this.titleNewBtn.classList.toggle('hh-title-cta--primary', !canContinue);
    }
  }

  private syncTopHud(state: GameState, view: HudViewState): void {
    const isNight = state.phase === 'night';
    const isGuidedPrep = !isNight && state.day === 1 && state.onboarding.active;
    const isPaused = isNight ? state.nightPaused : state.dayPaused || isGuidedPrep;
    const remainingMonsters = isNight ? state.monsters.length + state.waveQueue.length : 0;
    const timerSec = Math.ceil(state.dayTimeLeft);
    const hp = Math.round(state.cabin.hp);
    const maxHp = Math.round(state.cabin.maxHp);
    const warmth = Math.round(state.cabin.warmth);
    const allMuted = view.musicMuted && view.sfxMuted;
    const totalPantry =
      state.inventory.pumpkins +
      state.inventory.ghostberries +
      state.inventory.boneturnips +
      state.inventory.moonblooms;

    const key = `${state.phase}|${state.day}|${timerSec}|${isPaused}|${isGuidedPrep}|${state.nightModifier}|${remainingMonsters}|${hp}|${maxHp}|${warmth}|${allMuted}|${view.minimapVisible}|${this.activeDrawer}|${state.resources.wood}|${state.resources.stone}|${state.resources.embers}|${state.inventory.pumpkins}|${totalPantry}|${state.energy}|${state.maxEnergy}`;
    if (key === this.lastTopKey) return;
    this.lastTopKey = key;

    this.phaseBtn.classList.toggle('is-night', isNight);
    this.phaseBtn.classList.toggle('is-paused', isPaused);
    this.phaseBtn.classList.toggle('is-blood-moon', isNight && state.nightModifier === 'blood_moon');
    this.phaseBtn.classList.toggle(
      'is-harvest-moon',
      isNight && state.nightModifier === 'harvest_moon',
    );

    if (isNight) {
      const modPrefix =
        state.nightModifier === 'blood_moon'
          ? '🩸'
          : state.nightModifier === 'harvest_moon'
            ? '🌕'
            : '🌙';
      this.phaseMain.textContent = `${modPrefix} Night ${state.day} · ${remainingMonsters} left`;
      this.phaseChip.textContent = state.nightPaused ? '▶ Resume' : '⏸';
    } else if (isGuidedPrep) {
      this.phaseMain.textContent = `☀️ Day 1 · Guided Prep`;
      this.phaseChip.textContent = '⏸ Cozy';
    } else {
      this.phaseMain.textContent = `☀️ Day ${state.day} · ${formatTimer(state.dayTimeLeft)}`;
      this.phaseChip.textContent = state.dayPaused ? '▶ Chill' : '⏸';
    }

    const hpPct = maxHp > 0 ? Math.max(0, Math.min(100, (hp / maxHp) * 100)) : 0;
    this.hpText.textContent = `❤ ${hp}/${maxHp}`;
    this.hpFill.style.width = `${hpPct}%`;
    this.hpFill.classList.toggle('is-low', hpPct < 35);

    const wTier = getWarmthTier(warmth);
    this.warmthPill.textContent =
      wTier === 'toasty' ? `🔥 ${warmth} Toasty` : wTier === 'chilly' ? `❄ ${warmth}` : `🔥 ${warmth}`;
    this.warmthPill.classList.toggle('is-toasty', wTier === 'toasty');
    this.warmthPill.classList.toggle('is-chilly', wTier === 'chilly');

    this.minimapCard.classList.toggle('is-hidden', !view.minimapVisible);
    this.hudLayer.classList.toggle('has-mobile-minimap', view.minimapVisible);
    this.mobileMapBtn.classList.toggle('is-active', view.minimapVisible);
    this.audioBtn.textContent = allMuted ? '🔇' : '🔊';
    this.audioBtn.classList.toggle('is-muted', allMuted);
    this.guideTopBtn.classList.toggle('is-active', this.activeDrawer === 'guide');
    this.settingsBtn.classList.toggle('is-active', this.activeDrawer === 'settings');

    this.resWood.textContent = String(state.resources.wood);
    this.resStone.textContent = String(state.resources.stone);
    this.resEmbers.textContent = String(state.resources.embers);
    this.resPumpkins.textContent =
      totalPantry > state.inventory.pumpkins
        ? `${state.inventory.pumpkins}+`
        : String(state.inventory.pumpkins);
    this.resEnergy.textContent = `${state.energy}/${state.maxEnergy}`;
    // Never flash warning-orange Energy during Night!
    this.resEnergyPill.classList.toggle('is-night-muted', isNight);
    this.resEnergyPill.classList.toggle('is-empty', !isNight && state.energy <= 0);
  }

  private syncWaveAndQuest(
    state: GameState,
    view: HudViewState,
    showTitle: boolean,
  ): void {
    const obMeta = !showTitle && state.phase !== 'dawn_summary' ? getOnboardingMeta(state) : null;
    const preview = getUpcomingWavePreview(state);
    // Progressive disclosure: hide wave preview during earliest Day 1 farm beats (Steps 1-4), show at Step 5+!
    const hideEarlyWave =
      state.onboarding.active &&
      state.day === 1 &&
      state.phase === 'day' &&
      obMeta !== null &&
      obMeta.stepNumber > 0 &&
      obMeta.stepNumber < 5;

    const showWave = !showTitle && state.phase !== 'dawn_summary' && !hideEarlyWave;
    const dirs = preview.gates.map((g) => DIR_SHORT[g.direction] ?? g.label).join('·');
    const key = `${showWave}|${preview.nightNumber}|${dirs}|${preview.totalMonsters}|${preview.hasBoss}|${preview.modifier}|${view.wavePreviewPinned}|${obMeta?.step ?? 'none'}|${obMeta?.title ?? ''}`;
    if (key === this.lastWaveQuestKey) return;
    this.lastWaveQuestKey = key;

    this.waveChipBtn.classList.toggle('is-hidden', !showWave);
    if (showWave) {
      this.waveChipBtn.classList.toggle('has-boss', preview.hasBoss);
      this.waveChipBtn.classList.toggle('is-active', view.wavePreviewPinned);
      this.waveChipIcon.textContent = preview.hasBoss
        ? '🦌'
        : preview.modifier === 'blood_moon'
          ? '🩸'
          : preview.modifier === 'harvest_moon'
            ? '🌕'
            : '⚔️';
      this.waveChipText.textContent =
        state.phase === 'night'
          ? `Active: ${dirs}`
          : `Night ${preview.nightNumber}: ${dirs} · ${preview.totalMonsters}`;
    }

    this.questPill.classList.toggle('is-hidden', !obMeta);
    if (obMeta) {
      this.questStar.textContent =
        obMeta.stepNumber > 0 ? `${obMeta.stepNumber}` : '✦';
      this.questTitle.textContent = obMeta.title;
      this.questDetail.textContent = obMeta.detail;
    }
  }

  private syncBossBar(state: GameState, showTitle: boolean): void {
    const boss =
      !showTitle && state.phase === 'night'
        ? state.monsters.find((m) => m.type === 'stag_boss' && m.hp > 0) ?? null
        : null;
    const bossHp = boss ? Math.max(0, Math.ceil(boss.hp)) : 0;
    const bossMax = boss ? boss.maxHp : 0;
    const key = `${boss ? 1 : 0}|${bossHp}|${bossMax}`;
    if (key === this.lastBossKey) return;
    this.lastBossKey = key;

    this.bossBar.classList.toggle('is-hidden', !boss);
    if (boss) {
      const pct = bossMax > 0 ? Math.max(0, Math.min(100, (bossHp / bossMax) * 100)) : 0;
      this.bossHpText.textContent = `${bossHp} / ${bossMax}`;
      this.bossFill.style.width = `${pct}%`;
    }
  }

  private syncInspector(state: GameState, view: HudViewState): void {
    if (this.activeDrawer !== null) {
      this.inspectorSheet.classList.add('is-hidden');
      this.lastInspectorKey = 'hidden_by_drawer';
      return;
    }

    const pos = view.inspectedTile;
    const tile = pos ? state.tiles[pos.row]?.[pos.col] ?? null : null;
    const structure = tile?.structure ?? null;
    const landmark = tile?.landmark ?? null;

    if (!structure && !landmark) {
      if (this.lastInspectorKey !== 'none') {
        this.lastInspectorKey = 'none';
        this.inspectorSheet.classList.add('is-hidden');
        this.updateDrawerBackdropVisibility();
      }
      return;
    }

    // LANDMARK INSPECTOR
    if (landmark) {
      const def = LANDMARK_DEFS[landmark.type];
      const affordable = canAfford(state, def.cost);
      const key = `LM|${landmark.type}|${landmark.restored}|${landmark.usedToday}|${affordable}|${state.resources.wood}|${state.resources.stone}|${state.resources.embers}`;
      if (key === this.lastInspectorKey) return;
      this.lastInspectorKey = key;

      this.inspectorSheet.classList.remove('is-hidden');
      this.updateDrawerBackdropVisibility();

      this.inspIcon.textContent = LANDMARK_ICONS[landmark.type];
      this.inspTitle.textContent = def.name;
      this.inspLv.textContent = landmark.restored ? 'Restored' : 'Dormant';
      this.inspDesc.textContent = def.description;

      const chips: string[] = [
        def.shortBenefit,
        `💡 ${def.lightRadius.toFixed(1)} Night Light`,
        def.interactiveDaily ? '✨ Daily Free Tap (0⚡)' : '✦ Passive Valley Blessing',
      ];
      this.inspStats.replaceChildren(...chips.map((txt) => el('span', 'hh-insp-stat-chip', txt)));

      this.inspTargetRow.classList.add('is-hidden');
      this.inspSalvageBtn.classList.add('is-hidden');
      this.inspActions.classList.add('hh-insp-actions--single');

      if (!landmark.restored) {
        this.inspPrimaryBtn.className = 'hh-btn hh-btn--primary';
        this.inspPrimaryBtn.disabled = !affordable;
        this.inspPrimaryMain.textContent = `✨ Restore ${def.name}`;
        renderCostNodes(
          this.inspPrimarySub,
          buildCostTokens(def.cost, state.resources, state.inventory),
        );
      } else if (def.interactiveDaily) {
        this.inspPrimaryBtn.className = 'hh-btn hh-btn--mint';
        this.inspPrimaryBtn.disabled = landmark.usedToday;
        this.inspPrimaryMain.textContent = landmark.usedToday
          ? '✓ Blessing Claimed Today'
          : '✨ Claim Daily Blessing (0⚡)';
        this.inspPrimarySub.textContent = landmark.usedToday
          ? 'Refreshes at Dawn'
          : def.shortBenefit;
      } else {
        this.inspPrimaryBtn.className = 'hh-btn hh-btn--secondary';
        this.inspPrimaryBtn.disabled = true;
        this.inspPrimaryMain.textContent = '★ Active Valley Blessing';
        this.inspPrimarySub.textContent = def.shortBenefit;
      }
      return;
    }

    // STRUCTURE INSPECTOR
    if (structure) {
      const upgradeCost = getUpgradeCost(structure.type, structure.level);
      const affordable = upgradeCost ? canAfford(state, upgradeCost) : false;
      const hp = Math.round(structure.hp);
      const key = `ST|${structure.id}|${structure.type}|${structure.level}|${structure.targeting}|${hp}|${structure.maxHp}|${affordable}|${state.resources.wood}|${state.resources.stone}|${state.resources.embers}`;
      if (key === this.lastInspectorKey) return;
      this.lastInspectorKey = key;

      const def = STRUCTURE_DEFS[structure.type];
      const meta = STRUCTURE_META[structure.type];
      const stats = getStructureStats(structure.type, structure.level);

      this.inspectorSheet.classList.remove('is-hidden');
      this.updateDrawerBackdropVisibility();

      this.inspIcon.textContent = meta.icon;
      this.inspTitle.textContent = def.name;
      this.inspLv.textContent = `Lv ${structure.level}/${def.maxLevel}`;
      this.inspDesc.textContent = def.description;

      const chips: string[] = [];
      if (stats.damage > 0) chips.push(`⚔ ${stats.damage} Dmg`);
      if (stats.range > 0) chips.push(`🎯 ${stats.range.toFixed(1)} Rng`);
      if (stats.fireRate > 0) chips.push(`⚡ ${stats.fireRate.toFixed(2)}/s`);
      if (stats.splashRadius > 0) chips.push(`💥 ${stats.splashRadius.toFixed(1)} Splash`);
      if (stats.slowAmount > 0) chips.push(`❄ ${Math.round(stats.slowAmount * 100)}% Slow`);
      if (stats.stunDuration > 0) chips.push(`🔔 ${stats.stunDuration.toFixed(1)}s Stun`);
      if (stats.auraHaste > 0) chips.push(`🔥 +${Math.round(stats.auraHaste * 100)}% Haste`);
      if (stats.doubleHarvestBonus > 0) {
        chips.push(`🌾 +${Math.round(stats.doubleHarvestBonus * 100)}% 2x Crop`);
      }
      if (stats.thorns > 0) chips.push(`🌵 ${stats.thorns} Thorns`);
      if (structure.type === 'fence' || hp < structure.maxHp) {
        chips.push(`🛡 ${hp}/${structure.maxHp} HP`);
      }
      if (stats.lightRadius > 0) chips.push(`💡 ${stats.lightRadius.toFixed(1)} Light`);
      this.inspStats.replaceChildren(...chips.map((txt) => el('span', 'hh-insp-stat-chip', txt)));

      const supportsTargeting =
        structure.type === 'candle' ||
        structure.type === 'pumpkin_cannon' ||
        structure.type === 'lantern_spire';
      this.inspTargetRow.classList.toggle('is-hidden', !supportsTargeting);
      if (supportsTargeting) {
        this.inspTargetBtn.textContent = `${TARGETING_LABELS[structure.targeting]} [R]`;
      }

      this.inspSalvageBtn.classList.remove('is-hidden');
      this.inspActions.classList.remove('hh-insp-actions--single');
      this.inspPrimaryBtn.className = 'hh-btn hh-btn--primary';

      if (upgradeCost) {
        this.inspPrimaryBtn.disabled = !affordable;
        this.inspPrimaryMain.textContent = `⬆ Upgrade Lv ${structure.level + 1}`;
        renderCostNodes(
          this.inspPrimarySub,
          buildCostTokens(upgradeCost, state.resources, state.inventory),
        );
      } else {
        this.inspPrimaryBtn.disabled = true;
        this.inspPrimaryMain.textContent = '★ MAX LEVEL';
        this.inspPrimarySub.textContent = 'Fully upgraded';
      }

      const refund = getSalvageRefund(structure.type, structure.level);
      this.inspSalvageSub.textContent = formatRefundCompact(refund);
    }
  }

  private syncContextStrip(state: GameState, view: HudViewState): void {
    const showBuild = view.mode === 'build';
    const showSeeds = !showBuild && state.phase !== 'night';
    const showNight = !showBuild && state.phase === 'night';

    if (showNight) {
      const pct =
        SPARK_COOLDOWN > 0
          ? Math.max(0, Math.min(100, (1 - state.sparkCooldown / SPARK_COOLDOWN) * 100))
          : 100;
      this.sparkFill.style.width = `${pct}%`;
    }

    const sparkReady = state.sparkCooldown <= 0.02;
    const isToasty = getWarmthTier(state.cabin.warmth) === 'toasty';
    const canStoke =
      state.cabin.warmth < state.cabin.maxWarmth &&
      (state.resources.wood >= STOKE_WOOD_COST ||
        state.resources.embers >= STOKE_EMBER_FALLBACK_COST);
    const stokeUsesWood = state.resources.wood >= STOKE_WOOD_COST;

    const key = [
      showBuild ? 'B' : showSeeds ? 'S' : showNight ? 'N' : 'X',
      state.selectedSeed,
      view.selectedBuild,
      state.cabin.level,
      state.resources.wood,
      state.resources.stone,
      state.resources.embers,
      state.inventory.pumpkins,
      state.seeds.pumpkin,
      state.seeds.wispberry,
      state.seeds.boneturnip,
      state.seeds.moonbloom,
      sparkReady ? 1 : 0,
      isToasty ? 1 : 0,
      state.cabin.warmth < 70 ? 1 : 0,
      canStoke ? 1 : 0,
      stokeUsesWood ? 1 : 0,
      state.buffs.ciderBuff ? 1 : 0,
      state.buffs.catZoomies ? 1 : 0,
      state.buffs.incenseBuff ? 1 : 0,
    ].join('|');

    if (key === this.lastContextKey) return;
    this.lastContextKey = key;

    this.seedStripEl.classList.toggle('is-hidden', !showSeeds);
    this.buildStripEl.classList.toggle('is-hidden', !showBuild);
    this.nightStripEl.classList.toggle('is-hidden', !showNight);

    // Mobile 1-line Selected Item Info Ribbon (concise, zero clipping on 390px!)
    if (showBuild) {
      const def = STRUCTURE_DEFS[view.selectedBuild];
      const lv1 = def.levels[0];
      const meta = STRUCTURE_META[view.selectedBuild];
      const bits: string[] = [`${meta.icon} ${def.name}`];
      if (view.selectedBuild === 'candle') {
        bits.push(`${lv1.damage} Dmg`, `${lv1.range.toFixed(1)} Rng`, `${lv1.fireRate}/s`, 'Light');
      } else if (view.selectedBuild === 'pumpkin_cannon') {
        bits.push(`${lv1.damage} Dmg`, `${lv1.range.toFixed(1)} Rng`, `Splash ${lv1.splashRadius.toFixed(1)}`);
      } else if (view.selectedBuild === 'bramble_snare') {
        bits.push(`${lv1.damage} Dmg`, `${Math.round(lv1.slowAmount * 100)}% Slow`, `${lv1.range.toFixed(1)} Rng`);
      } else if (view.selectedBuild === 'lantern_spire') {
        bits.push(`${lv1.damage} Dmg`, `${lv1.range.toFixed(1)} Rng`, '1.5× Wisp/Boss');
      } else if (view.selectedBuild === 'salt_bell') {
        bits.push(`${lv1.damage} Dmg`, `Push + ${lv1.stunDuration.toFixed(1)}s Stun`);
      } else if (view.selectedBuild === 'fence') {
        bits.push(`${lv1.maxHp} HP`, 'Redirects ground trails');
      } else if (view.selectedBuild === 'torch') {
        bits.push(`${lv1.lightRadius.toFixed(1)} Light`, `+${Math.round(lv1.auraHaste * 100)}% tower haste`);
      } else if (view.selectedBuild === 'scarecrow') {
        bits.push('Auto-waters', `+${Math.round(lv1.doubleHarvestBonus * 100)}% 2× crops`);
      }
      this.mobileInfoRibbon.textContent = bits.join(' · ');
      this.mobileInfoRibbon.classList.remove('is-hidden');
    } else if (showSeeds) {
      const def = CROP_DEFS[state.selectedSeed];
      const extra = def.regrows
        ? 'Regrows'
        : def.harvestStone > 0
          ? `+${def.harvestStone}🪨`
          : '0⚡ plant';
      this.mobileInfoRibbon.textContent = `${CROP_META[state.selectedSeed].icon} ${def.name} · +${def.harvestEmbers}✨ · ${extra}`;
      this.mobileInfoRibbon.classList.remove('is-hidden');
    } else {
      this.mobileInfoRibbon.classList.add('is-hidden');
    }

    if (showSeeds) {
      for (const crop of CROP_ORDER) {
        const def = CROP_DEFS[crop];
        const refs = this.seedPills[crop];
        const locked = state.cabin.level < def.unlockCabinLevel;
        const owned = state.seeds[crop];
        const selected = state.selectedSeed === crop && !locked;
        const canBuy = state.resources.embers >= def.seedCost;

        refs.button.classList.toggle('is-selected', selected);
        refs.button.classList.toggle('is-locked', locked);
        refs.button.classList.toggle('is-buy', !locked && owned <= 0);
        refs.button.classList.toggle('is-cant-afford', !locked && owned <= 0 && !canBuy);

        if (locked) {
          refs.badge.textContent = `🔒 Lv ${def.unlockCabinLevel}`;
        } else if (owned > 0) {
          refs.badge.textContent = `×${owned}`;
        } else {
          // Clear cost framing — NEVER "+14✨" which looked like gaining embers!
          refs.badge.textContent = `Buy ${def.seedCost}✨`;
        }
      }
    }

    if (showBuild) {
      for (const type of BUILD_ORDER) {
        const def = STRUCTURE_DEFS[type];
        const refs = this.buildPills[type];
        const locked = state.cabin.level < def.unlockCabinLevel;
        const affordable = !locked && canAfford(state, def.cost);
        const selected = view.selectedBuild === type && !locked;

        refs.button.classList.toggle('is-selected', selected);
        refs.button.classList.toggle('is-locked', locked);
        refs.button.classList.toggle('is-unaffordable', !locked && !affordable);

        if (locked) {
          refs.cost.textContent = `🔒 Lv ${def.unlockCabinLevel}`;
        } else {
          renderCostNodes(
            refs.cost,
            buildCostTokens(def.cost, state.resources, state.inventory),
          );
        }
      }
    }

    if (showNight) {
      this.sparkBox.classList.toggle('is-ready', sparkReady);
      this.sparkBox.classList.toggle('is-empowered', isToasty);
      this.sparkLabel.textContent = sparkReady
        ? isToasty
          ? '🔥 Empowered Spark Ready! (Splash)'
          : '✨ Click/Tap monsters for Hearth Spark!'
        : '✨ Hearth Spark recharging...';

      const buffs: HTMLSpanElement[] = [];
      if (state.buffs.ciderBuff) buffs.push(el('span', 'hh-buff-pill', '🍎 Cider'));
      if (state.buffs.catZoomies) buffs.push(el('span', 'hh-buff-pill', '🐈‍⬛ Zoomies'));
      if (state.buffs.incenseBuff) buffs.push(el('span', 'hh-buff-pill', '🌿 Incense'));
      this.buffPillsEl.replaceChildren(...buffs);

      const showStoke = state.cabin.warmth < 70;
      this.quickStokeBtn.classList.toggle('is-hidden', !showStoke);
      this.quickStokeBtn.disabled = !canStoke;
      this.quickStokeSub.textContent = stokeUsesWood
        ? `${STOKE_WOOD_COST}🪵`
        : `${STOKE_EMBER_FALLBACK_COST}✨`;
    }
  }

  private syncDock(state: GameState, view: HudViewState): void {
    const isNight = state.phase === 'night';
    const nextTier =
      state.cabin.level < CABIN_TIERS.length ? CABIN_TIERS[state.cabin.level] : null;
    const canUpgradeCabin = Boolean(nextTier?.cost && canAfford(state, nextTier.cost));
    const cabinAttention =
      canUpgradeCabin ||
      state.cabin.warmth < 35 ||
      (!isNight && !state.cat.pettedToday);
    const obMeta = getOnboardingMeta(state);
    const focusControl = obMeta?.focusControl ?? null;
    const duskSoon =
      !isNight && !state.dayPaused && !state.onboarding.active && state.dayTimeLeft <= 15;

    const key = `${this.activeDrawer ?? 'none'}|${view.mode}|${isNight}|${state.nightSpeed}|${cabinAttention}|${duskSoon}|${focusControl ?? 'none'}|${this.nightConfirmArmed}`;
    if (key === this.lastDockKey) return;
    this.lastDockKey = key;

    const noDrawer = this.activeDrawer === null;
    this.dockTendIcon.textContent = isNight ? '✨' : '🌱';
    this.dockTendLabel.textContent = isNight ? 'Spark' : 'Tend';

    this.dockTendBtn.classList.toggle('is-active', noDrawer && view.mode === 'tend');
    this.dockBuildBtn.classList.toggle('is-active', noDrawer && view.mode === 'build');
    this.dockBuildBtn.classList.toggle('is-guided', focusControl === 'build_btn');
    this.dockCabinBtn.classList.toggle('is-active', this.activeDrawer === 'cabin');
    this.dockCabinBtn.classList.toggle('is-guided', focusControl === 'cabin_btn');
    this.dockGuideBtn.classList.toggle('is-active', this.activeDrawer === 'guide');
    this.dockCabinDot.classList.toggle('is-hidden', !cabinAttention);

    this.dockActionBtn.classList.toggle('hh-dock-btn--night', !isNight);
    this.dockActionBtn.classList.toggle('hh-dock-btn--speed', isNight);
    this.dockActionBtn.classList.toggle(
      'is-pulsing',
      !isNight && (duskSoon || focusControl === 'dusk_bell'),
    );
    this.dockActionBtn.classList.toggle('hh-dock-btn--confirm', !isNight && this.nightConfirmArmed);
    this.dockActionBtn.classList.toggle('is-fast', isNight && state.nightSpeed === 2);

    const kbdEl = this.dockActionBtn.querySelector('.hh-kbd');
    if (kbdEl) kbdEl.textContent = isNight ? 'F' : 'N';

    if (isNight) {
      this.dockActionIcon.textContent = '⚡';
      this.dockActionLabel.textContent = `${state.nightSpeed}x Speed`;
    } else if (this.nightConfirmArmed) {
      this.dockActionIcon.textContent = '⚠️';
      this.dockActionLabel.textContent = 'Start Now?';
    } else {
      this.dockActionIcon.textContent = '🔔';
      this.dockActionLabel.textContent = 'Night';
    }
  }

  private syncCabinDrawer(state: GameState): void {
    const hp = Math.round(state.cabin.hp);
    const maxHp = Math.round(state.cabin.maxHp);
    const warmth = Math.round(state.cabin.warmth);
    const maxWarmth = Math.round(state.cabin.maxWarmth);

    const key = [
      state.cabin.level,
      hp,
      maxHp,
      warmth,
      state.energy,
      state.maxEnergy,
      state.trophyUnlocked ? 1 : 0,
      state.resources.wood,
      state.resources.stone,
      state.resources.embers,
      state.inventory.pumpkins,
      state.inventory.ghostberries,
      state.inventory.boneturnips,
      state.inventory.moonblooms,
      state.buffs.ciderBuff ? 1 : 0,
      state.buffs.catZoomies ? 1 : 0,
      state.buffs.incenseBuff ? 1 : 0,
      state.cat.pettedToday ? 1 : 0,
    ].join('|');

    if (key === this.lastCabinKey) return;
    this.lastCabinKey = key;

    const currentTier = CABIN_TIERS[Math.min(CABIN_TIERS.length - 1, state.cabin.level - 1)];
    this.cabinSub.textContent = `Lv ${currentTier.level} · ${currentTier.name} — ${currentTier.perk}`;
    this.cabinTrophyBanner.classList.toggle('is-hidden', !state.trophyUnlocked);

    this.cabinHpVal.textContent = `${hp} / ${maxHp} HP`;
    this.cabinHpFill.style.width = `${maxHp > 0 ? Math.min(100, (hp / maxHp) * 100) : 0}%`;

    this.cabinWarmthVal.textContent = `${warmth} / ${maxWarmth}`;
    this.cabinWarmthFill.style.width = `${maxWarmth > 0 ? Math.min(100, (warmth / maxWarmth) * 100) : 0}%`;

    const wTier = getWarmthTier(warmth);
    this.cabinWarmthBadge.classList.toggle('is-chilly', wTier === 'chilly');
    if (wTier === 'toasty') {
      this.cabinWarmthBadge.textContent =
        '🔥 Toasty Hearth (70+): +15% tower haste • 5.2 light • +20% 2x crop • Empowered Splash Sparks!';
    } else if (wTier === 'cozy') {
      this.cabinWarmthBadge.textContent =
        '🕯 Cozy Hearth (35–69): Steady 4.0 light • Stoke to 70+ for Toasty combat & harvest perks!';
    } else {
      this.cabinWarmthBadge.textContent =
        '❄ Chilly Hearth (<35): -10% tower haste • Dim 2.8 light — stoke soon!';
    }

    const usesWood = state.resources.wood >= STOKE_WOOD_COST;
    const canStoke =
      warmth < maxWarmth &&
      (usesWood || state.resources.embers >= STOKE_EMBER_FALLBACK_COST);
    this.cabinStokeBtn.disabled = !canStoke;
    if (warmth >= maxWarmth) {
      this.cabinStokeSub.textContent = 'Hearth is roaring!';
    } else {
      const costObj: ResourceCost = usesWood
        ? { wood: STOKE_WOOD_COST }
        : { embers: STOKE_EMBER_FALLBACK_COST };
      renderCostNodes(
        this.cabinStokeSub,
        buildCostTokens(costObj, state.resources, state.inventory),
      );
      this.cabinStokeSub.append(el('span', undefined, ` → +${STOKE_WARMTH_GAIN}🔥`));
    }

    const canRepair = hp < maxHp && state.resources.wood >= REPAIR_WOOD_COST;
    this.cabinRepairBtn.disabled = !canRepair;
    if (hp >= maxHp) {
      this.cabinRepairSub.textContent = 'Cabin fully mended';
    } else {
      renderCostNodes(
        this.cabinRepairSub,
        buildCostTokens({ wood: REPAIR_WOOD_COST }, state.resources, state.inventory),
      );
      this.cabinRepairSub.append(el('span', undefined, ` → +${REPAIR_HP_GAIN} HP`));
    }

    // Cabin Renovation
    if (state.cabin.level < CABIN_TIERS.length) {
      const nextTier = CABIN_TIERS[state.cabin.level];
      const cost = nextTier.cost!;
      const affordable = canAfford(state, cost);
      this.cabinUpgradeMeta.textContent = `Next: Lv ${nextTier.level} ${nextTier.name} (${nextTier.maxHp} Max HP, ${nextTier.maxEnergy} Max Energy)`;
      this.cabinUpgradePerk.textContent = `Perk: ${nextTier.perk}`;
      this.cabinUpgradeBtn.disabled = !affordable;
      this.cabinUpgradeLabel.textContent = `⬆ Upgrade to ${nextTier.name}`;
      renderCostNodes(
        this.cabinUpgradeSub,
        buildCostTokens(cost, state.resources, state.inventory),
      );
    } else {
      this.cabinUpgradeMeta.textContent = '★ Hearth Sanctuary — Maximum Architectural Tier';
      this.cabinUpgradePerk.textContent =
        'Golden hearth wards automatically strike monsters every 2.5s at night!';
      this.cabinUpgradeBtn.disabled = true;
      this.cabinUpgradeLabel.textContent = '★ MAX CABIN TIER';
      this.cabinUpgradeSub.textContent = 'Homestead perfected';
    }

    // Pantry & Brews
    this.pantryPumpkins.textContent = `🎃 ${state.inventory.pumpkins}`;
    this.pantryBerries.textContent = `🫐 ${state.inventory.ghostberries}`;
    this.pantryTurnips.textContent = `🦴 ${state.inventory.boneturnips}`;
    this.pantryMoons.textContent = `🌙 ${state.inventory.moonblooms}`;

    for (const brew of BREW_ORDER) {
      const def = BREW_DEFS[brew];
      const row = this.brewRows[brew];
      const active =
        (brew === 'cider' && state.buffs.ciderBuff) ||
        (brew === 'jam' && state.buffs.catZoomies) ||
        (brew === 'incense' && state.buffs.incenseBuff);
      const redundant =
        (brew === 'cider' && state.buffs.ciderBuff && state.energy >= state.maxEnergy) ||
        (brew === 'jam' && state.buffs.catZoomies && hp >= maxHp) ||
        (brew === 'incense' && state.buffs.incenseBuff);
      row.activeBadge.classList.toggle('is-hidden', !active);
      row.button.disabled = redundant || !canAfford(state, def.cost);
      if (redundant) {
        row.btnSub.textContent = 'Active';
      } else {
        renderCostNodes(row.btnSub, buildCostTokens(def.cost, state.resources, state.inventory));
      }
    }

    // Bramble the Black Cat
    if (state.buffs.catZoomies) {
      this.catStatusText.textContent =
        'Ghostberry Zoomies active! Scooping valley drops & swiping monsters at night.';
    } else if (state.cat.pettedToday) {
      this.catStatusText.textContent =
        state.cabin.level >= 2
          ? 'Purring happily! Lucky Paw gifted a bonus seed today.'
          : 'Purring happily on the warm porch. Extra pets welcome anytime!';
    } else {
      this.catStatusText.textContent =
        state.cabin.level >= 2
          ? 'Wants daily scritches — Lucky Paw gifts +1 bonus seed at Cabin Lv 2+!'
          : 'Blinking slowly in the lantern glow — wants daily scritches!';
    }
    this.catPetSub.textContent = state.cat.pettedToday
      ? 'Purrr~'
      : state.cabin.level >= 2
        ? `+${CAT_PET_EMBERS}✨ +${CAT_PET_WARMTH}🔥 +1🌱`
        : `+${CAT_PET_EMBERS}✨ +${CAT_PET_WARMTH}🔥`;
  }

  private syncSettingsDrawer(state: GameState, view: HudViewState): void {
    const mPct = Math.round(view.musicVolume * 100);
    const sPct = Math.round(view.sfxVolume * 100);
    const effScalePct = Math.round(view.effectiveUiScale * 100);
    const key = `${view.musicMuted}|${view.sfxMuted}|${mPct}|${sPct}|${state.dayPaused}|${view.qualityTier}|${view.uiScalePref}|${effScalePct}|${view.trackpadMode}`;
    if (key === this.lastSettingsKey) return;
    this.lastSettingsKey = key;

    this.setMusicPill.textContent = view.musicMuted ? 'MUTED' : 'ON';
    this.setMusicPill.classList.toggle('is-off', view.musicMuted);
    this.setMusicSlider.value = String(mPct);
    this.setMusicVal.textContent = `${mPct}%`;

    this.setSfxPill.textContent = view.sfxMuted ? 'MUTED' : 'ON';
    this.setSfxPill.classList.toggle('is-off', view.sfxMuted);
    this.setSfxSlider.value = String(sPct);
    this.setSfxVal.textContent = `${sPct}%`;

    this.setChillPill.textContent = state.dayPaused ? 'ON' : 'OFF';
    this.setChillPill.classList.toggle('is-off', !state.dayPaused);

    const rich = view.qualityTier === 'desktop-rich';
    this.setQualityPill.textContent = rich ? 'RICH' : 'CRISP';
    this.setQualityPill.classList.toggle('is-off', !rich);

    this.setUiScalePill.textContent =
      view.uiScalePref === 'auto'
        ? `AUTO ${effScalePct}%`
        : view.uiScalePref === '160'
          ? '160% TV'
          : view.uiScalePref === '130'
            ? '130% LG'
            : `${view.uiScalePref}%`;
    this.setUiScalePill.classList.toggle('is-off', view.uiScalePref === '100');

    this.setTrackpadPill.textContent = view.trackpadMode === 'auto' ? '2F PAN' : 'ZOOM';
    this.setTrackpadPill.classList.toggle('is-off', view.trackpadMode === 'zoom');
  }

  private syncDawnOverlay(state: GameState, showTitle: boolean): void {
    const summary = state.lastDawnSummary;
    const show = !showTitle && state.phase === 'dawn_summary' && summary !== null;
    if (show && !this.dawnVisible) {
      this.dawnShownAt = performance.now();
    }
    this.dawnVisible = show;

    const key =
      show && summary
        ? `${summary.nightNumber}|${summary.survived}|${summary.monstersDefeated}|${summary.embersEarned}|${summary.woodBonus}|${summary.stoneBonus}|${summary.cropsMatured}|${summary.bossDefeated}|${state.day}|${Math.round(state.cabin.hp)}`
        : 'hidden';
    if (key === this.lastDawnKey) return;
    this.lastDawnKey = key;

    this.dawnOverlay.classList.toggle('is-hidden', !show);
    if (!show || !summary) return;

    this.dawnCard.classList.toggle('is-recovery', !summary.survived);
    this.dawnTrophy.classList.toggle('is-hidden', !summary.bossDefeated);

    if (summary.survived) {
      this.dawnIcon.textContent = summary.bossDefeated ? '🏆' : '☀️';
      this.dawnTitle.textContent = `Dawn of Day ${state.day}`;
      this.dawnSub.textContent = `Night ${summary.nightNumber} Survived!`;

      this.dawnStat1Label.textContent = '👻 Monsters Banished';
      this.dawnStat1Val.textContent = String(summary.monstersDefeated);
      this.dawnStat2Label.textContent = '✨ Embers Earned';
      this.dawnStat2Val.textContent = `+${summary.embersEarned}✨`;
      this.dawnStat3Label.textContent = '🪵 Dawn Bonus';
      this.dawnStat3Val.textContent = `+${summary.woodBonus}🪵 +${summary.stoneBonus}🪨`;
      this.dawnStat4Label.textContent = '🌾 Crops Matured';
      this.dawnStat4Val.textContent = String(summary.cropsMatured);

      this.dawnNote.textContent =
        'Energy refilled • Surviving fences mended 25% • Check Forest Landmarks & stoke your hearth!';
      this.dawnCtaBtn.textContent = `Begin Day ${state.day}`;
    } else {
      this.dawnIcon.textContent = '🌅';
      this.dawnTitle.textContent = 'Cozy Dawn Recovery';
      this.dawnSub.textContent = `Night ${summary.nightNumber} proved fierce — your valley is safe!`;

      this.dawnStat1Label.textContent = '👻 Banished';
      this.dawnStat1Val.textContent = String(summary.monstersDefeated);
      this.dawnStat2Label.textContent = '✨ Loose Embers';
      this.dawnStat2Val.textContent =
        summary.emberLoss > 0 ? `-${summary.emberLoss}✨` : 'None lost';
      this.dawnStat3Label.textContent = '🏡 Cabin Restored';
      this.dawnStat3Val.textContent = `${Math.round(state.cabin.hp)}/${state.cabin.maxHp} HP`;
      this.dawnStat4Label.textContent = '🌾 Crops Matured';
      this.dawnStat4Val.textContent = String(summary.cropsMatured);

      this.dawnNote.textContent = `All structures, landmarks & crops remain intact. Reinforce your defenses and retry Night ${summary.nightNumber}!`;
      this.dawnCtaBtn.textContent = `Prepare for Night ${summary.nightNumber}`;
    }
  }

  // ==========================
  // STATIC FIELD GUIDE BUILDERS
  // ==========================

  private buildGuideBasicsPanel(): HTMLDivElement {
    const list = el('div', 'hh-guide-list');
    const tips: Array<{ title: string; body: string; tags: string[] }> = [
      {
        title: '🌱 Smart Zero-Energy Tend',
        body: 'Tap logs, boulders, and brambles to clear them (1⚡). Tap grass to till (1⚡). Planting, watering, harvesting, petting Bramble, and daily landmarks cost 0⚡! Drag across tilled plots on desktop to paint-tend.',
        tags: ['0⚡ Plant/Water/Harvest', '1⚡ Chop/Mine/Till'],
      },
      {
        title: '🔥 Toasty Hearth & Empowered Sparks',
        body: 'Stoke the Cabin Hearth to 70+ Warmth for +15% tower haste, 5.2 light radius, +20% 2x harvest, AND Toasty Empowered Hearth Sparks (18 dmg + 0.85 splash)!',
        tags: ['Toasty 70+', 'Cozy 35–69', 'Chilly <35'],
      },
      {
        title: '⚔️ Wave Forecast & Lane Trails',
        body: 'Hover (desktop) or tap (mobile) the Wave Forecast chip to see which Forest Gates attack tonight and illuminate their live route through your defenses.',
        tags: ['Live Fence Rerouting', 'Off-Screen Threat Chevrons'],
      },
      {
        title: '🌅 Forgiving Dawn Recovery',
        body: 'Your cozy homestead is never erased. If Cabin HP reaches 0, Dawn arrives safely with 50% Cabin HP restored, all crops, landmarks & towers intact, and you retry the same night.',
        tags: ['Keep All Buildings', 'Keep All Landmarks'],
      },
    ];

    for (const tip of tips) {
      const card = el('div', 'hh-guide-item');
      card.append(
        el('div', 'hh-guide-name', tip.title),
        el('div', 'hh-guide-desc', tip.body),
      );
      const tags = el('div', 'hh-guide-tags');
      for (const t of tip.tags) tags.append(el('span', 'hh-tag hh-tag--gold', t));
      card.append(tags);
      list.append(card);
    }
    return list;
  }

  private buildGuideCropsPanel(): HTMLDivElement {
    const list = el('div', 'hh-guide-list');
    for (const crop of CROP_ORDER) {
      const def = CROP_DEFS[crop];
      const meta = CROP_META[crop];
      const card = el('div', 'hh-guide-item');
      const head = el('div', 'hh-guide-head');
      head.append(el('span', 'hh-guide-name', `${meta.icon} ${def.name}`));
      head.append(el('span', 'hh-tag hh-tag--gold', `Seed ${def.seedCost}✨`));

      const tags = el('div', 'hh-guide-tags');
      tags.append(el('span', 'hh-tag', `Harvest +${def.harvestEmbers}✨`));
      if (def.harvestStone > 0) tags.append(el('span', 'hh-tag', `+${def.harvestStone}🪨`));
      if (def.wateredBonusEmbers > 0) {
        tags.append(el('span', 'hh-tag hh-tag--mint', `+${def.wateredBonusEmbers}✨ if watered`));
      }
      if (def.regrows) tags.append(el('span', 'hh-tag hh-tag--mint', 'Regrows'));
      if (def.seedDropChance > 0) {
        tags.append(el('span', 'hh-tag', `${Math.round(def.seedDropChance * 100)}% spare seed`));
      }
      if (def.unlockCabinLevel > 1) {
        tags.append(el('span', 'hh-tag hh-tag--gold', `Cabin Lv ${def.unlockCabinLevel}+`));
      }
      card.append(head, el('div', 'hh-guide-desc', def.description), tags);
      list.append(card);
    }
    return list;
  }

  private buildGuideTowersPanel(): HTMLDivElement {
    const list = el('div', 'hh-guide-list');
    for (const type of BUILD_ORDER) {
      const def = STRUCTURE_DEFS[type];
      const meta = STRUCTURE_META[type];
      const lv1 = def.levels[0];
      const lv3 = def.levels[def.levels.length - 1];
      const card = el('div', 'hh-guide-item');
      const head = el('div', 'hh-guide-head');
      head.append(el('span', 'hh-guide-name', `${meta.icon} ${def.name}`));
      head.append(el('span', 'hh-tag hh-tag--gold', formatCostCompact(def.cost)));

      const tags = el('div', 'hh-guide-tags');
      if (lv1.damage > 0) tags.append(el('span', 'hh-tag', `Dmg ${lv1.damage}→${lv3.damage}`));
      if (lv1.range > 0) tags.append(el('span', 'hh-tag', `Rng ${lv1.range}→${lv3.range}`));
      if (lv1.fireRate > 0) {
        tags.append(el('span', 'hh-tag', `Rate ${lv1.fireRate}→${lv3.fireRate}/s`));
      }
      if (lv1.splashRadius > 0) {
        tags.append(el('span', 'hh-tag hh-tag--mint', `Splash ${lv1.splashRadius}→${lv3.splashRadius}`));
      }
      if (lv1.slowAmount > 0) {
        tags.append(
          el(
            'span',
            'hh-tag hh-tag--mint',
            `Slow ${Math.round(lv1.slowAmount * 100)}→${Math.round(lv3.slowAmount * 100)}%`,
          ),
        );
      }
      if (lv1.stunDuration > 0) {
        tags.append(el('span', 'hh-tag hh-tag--mint', `Stun ${lv1.stunDuration}→${lv3.stunDuration}s`));
      }
      if (type === 'fence') {
        tags.append(el('span', 'hh-tag', `HP ${lv1.maxHp}→${lv3.maxHp}`));
        tags.append(el('span', 'hh-tag hh-tag--mint', `Thorns 0→${lv3.thorns}`));
      }
      if (lv1.auraHaste > 0) {
        tags.append(
          el(
            'span',
            'hh-tag hh-tag--mint',
            `Aura +${Math.round(lv1.auraHaste * 100)}→${Math.round(lv3.auraHaste * 100)}% Haste`,
          ),
        );
      }
      if (lv1.doubleHarvestBonus > 0) {
        tags.append(
          el(
            'span',
            'hh-tag hh-tag--mint',
            `+${Math.round(lv1.doubleHarvestBonus * 100)}→${Math.round(lv3.doubleHarvestBonus * 100)}% 2x Crop`,
          ),
        );
      }
      if (lv1.lightRadius > 0) tags.append(el('span', 'hh-tag', `Light ${lv1.lightRadius}→${lv3.lightRadius}`));
      if (def.unlockCabinLevel > 1) {
        tags.append(el('span', 'hh-tag hh-tag--gold', `Cabin Lv ${def.unlockCabinLevel}+`));
      }
      card.append(head, el('div', 'hh-guide-desc', def.description), tags);
      list.append(card);
    }
    return list;
  }

  private buildGuideSpookiesPanel(): HTMLDivElement {
    const list = el('div', 'hh-guide-list');
    for (const type of MONSTER_ORDER) {
      const def = MONSTER_DEFS[type];
      const card = el('div', 'hh-guide-item');
      const head = el('div', 'hh-guide-head');
      head.append(el('span', 'hh-guide-name', `${MONSTER_ICONS[type]} ${def.name}`));
      head.append(el('span', 'hh-tag hh-tag--mint', def.flying ? 'Flying' : 'Ground'));

      const tags = el('div', 'hh-guide-tags');
      tags.append(
        el('span', 'hh-tag', `HP ${def.maxHp}`),
        el('span', 'hh-tag', `Atk ${def.damage}`),
        el('span', 'hh-tag', `Spd ${def.speed}`),
        el('span', 'hh-tag hh-tag--gold', `+${def.emberDrop}✨`),
      );
      if (def.woodDrop > 0) tags.append(el('span', 'hh-tag hh-tag--gold', `+${def.woodDrop}🪵`));
      if (def.stoneDrop > 0) tags.append(el('span', 'hh-tag hh-tag--gold', `+${def.stoneDrop}🪨`));
      if (def.lanternWeakness > 1) {
        tags.append(el('span', 'hh-tag hh-tag--mint', `${def.lanternWeakness}× Lantern/Spark`));
      }
      if (def.fenceMultiplier > 1) {
        tags.append(el('span', 'hh-tag', `${def.fenceMultiplier}× Fence Dmg`));
      }
      card.append(head, el('div', 'hh-guide-desc', def.description), tags);
      list.append(card);
    }
    return list;
  }

  private buildGuideLandmarksPanel(): HTMLDivElement {
    const list = el('div', 'hh-guide-list');

    // Fertile Glade callout first
    const gladeCard = el('div', 'hh-guide-item');
    const gladeHead = el('div', 'hh-guide-head');
    gladeHead.append(
      el('span', 'hh-guide-name', '🍀 Sunlit Fertile Glade'),
      el('span', 'hh-tag hh-tag--mint', 'South Valley'),
    );
    gladeCard.append(
      gladeHead,
      el(
        'div',
        'hh-guide-desc',
        'Warm golden-loam clover patches south of your starter garden. Expand your crops here for rich harvests!',
      ),
      (() => {
        const tags = el('div', 'hh-guide-tags');
        tags.append(
          el('span', 'hh-tag hh-tag--gold', '+25% 2x Harvest'),
          el('span', 'hh-tag hh-tag--gold', '+2✨ Bonus Embers'),
        );
        return tags;
      })(),
    );
    list.append(gladeCard);

    for (const type of LANDMARK_ORDER) {
      const def = LANDMARK_DEFS[type];
      const card = el('div', 'hh-guide-item');
      const head = el('div', 'hh-guide-head');
      head.append(el('span', 'hh-guide-name', `${LANDMARK_ICONS[type]} ${def.name}`));
      head.append(el('span', 'hh-tag hh-tag--gold', formatCostCompact(def.cost)));

      const tags = el('div', 'hh-guide-tags');
      tags.append(
        el('span', 'hh-tag hh-tag--mint', def.shortBenefit),
        el('span', 'hh-tag', `💡 ${def.lightRadius.toFixed(1)} Light`),
        el('span', 'hh-tag', def.interactiveDaily ? 'Daily Free Tap' : 'Passive Blessing'),
      );
      card.append(head, el('div', 'hh-guide-desc', def.description), tags);
      list.append(card);
    }
    return list;
  }
}
