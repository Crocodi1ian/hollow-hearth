import {
  BREW_DEFS,
  CABIN_TIERS,
  CAT_PET_EMBERS,
  CAT_PET_WARMTH,
  CROP_DEFS,
  getSalvageRefund,
  getStructureStats,
  getUpgradeCost,
  MONSTER_DEFS,
  REPAIR_HP_GAIN,
  REPAIR_WOOD_COST,
  SPARK_COOLDOWN,
  STOKE_EMBER_FALLBACK_COST,
  STOKE_WARMTH_GAIN,
  STOKE_WOOD_COST,
  STRUCTURE_DEFS,
} from '../game/config.ts';
import { canAfford, getWarmthTier } from '../game/simulation.ts';
import {
  BrewType,
  CropType,
  GameState,
  MonsterType,
  ResourceCost,
  StructureType,
} from '../game/types.ts';

export type InteractionMode = 'tend' | 'build';

export interface HudCallbacks {
  onStartNewGame: () => void;
  onContinueGame: () => void;
  onSelectMode: (mode: InteractionMode) => void;
  onSelectSeed: (crop: CropType) => void;
  onBuyOrSelectSeed: (crop: CropType) => void;
  onSelectBuild: (type: StructureType) => void;
  onStartNight: () => void;
  onToggleDayPause: () => void;
  onToggleNightSpeed: () => void;
  onUpgradeInspected: () => void;
  onSalvageInspected: () => void;
  onCloseInspector: () => void;
  onStokeHearth: () => void;
  onRepairCabin: () => void;
  onUpgradeCabin: () => void;
  onBrew: (brew: BrewType) => void;
  onPetCat: () => void;
  onDismissDawn: () => void;
  onToggleMusic: () => void;
  onToggleSfx: () => void;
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
}

type ModalKind = 'cabin' | 'guide' | 'settings' | null;
type GuideTab = 'basics' | 'crops' | 'towers' | 'spookies';

const CROP_ORDER: readonly CropType[] = ['pumpkin', 'wispberry', 'boneturnip', 'moonbloom'];
const CROP_META: Record<CropType, { icon: string; short: string }> = {
  pumpkin: { icon: '🎃', short: 'Pumpkin' },
  wispberry: { icon: '🫐', short: 'Wisp' },
  boneturnip: { icon: '🦴', short: 'Turnip' },
  moonbloom: { icon: '🌙', short: 'Moon' },
};

const BUILD_ORDER: readonly StructureType[] = [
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

  private readonly shell: HTMLDivElement;
  private readonly canvasStage: HTMLElement;
  private readonly canvas: HTMLCanvasElement;

  // Top HUD refs
  private readonly phaseBtn: HTMLButtonElement;
  private readonly phaseMain: HTMLSpanElement;
  private readonly phaseChip: HTMLSpanElement;
  private readonly vitalBtn: HTMLButtonElement;
  private readonly hpText: HTMLSpanElement;
  private readonly hpFill: HTMLDivElement;
  private readonly warmthPill: HTMLSpanElement;
  private readonly audioBtn: HTMLButtonElement;
  private readonly settingsBtn: HTMLButtonElement;
  private readonly resWood: HTMLSpanElement;
  private readonly resStone: HTMLSpanElement;
  private readonly resEmbers: HTMLSpanElement;
  private readonly resPumpkins: HTMLSpanElement;
  private readonly resEnergyPill: HTMLDivElement;
  private readonly resEnergy: HTMLSpanElement;

  // Stage overlays
  private readonly bossBar: HTMLDivElement;
  private readonly bossHpText: HTMLSpanElement;
  private readonly bossFill: HTMLDivElement;
  private readonly tipBanner: HTMLDivElement;
  private readonly toastLayer: HTMLDivElement;

  // Inspector sheet refs
  private readonly inspectorEl: HTMLDivElement;
  private readonly inspIcon: HTMLSpanElement;
  private readonly inspTitle: HTMLSpanElement;
  private readonly inspLv: HTMLSpanElement;
  private readonly inspDesc: HTMLDivElement;
  private readonly inspStats: HTMLDivElement;
  private readonly inspUpgradeBtn: HTMLButtonElement;
  private readonly inspUpgradeMain: HTMLSpanElement;
  private readonly inspUpgradeSub: HTMLSpanElement;
  private readonly inspSalvageBtn: HTMLButtonElement;
  private readonly inspSalvageSub: HTMLSpanElement;

  // Context strip refs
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

  // Dock refs
  private readonly dockTendBtn: HTMLButtonElement;
  private readonly dockBuildBtn: HTMLButtonElement;
  private readonly dockCabinBtn: HTMLButtonElement;
  private readonly dockCabinDot: HTMLSpanElement;
  private readonly dockGuideBtn: HTMLButtonElement;
  private readonly dockActionBtn: HTMLButtonElement;
  private readonly dockActionIcon: HTMLSpanElement;
  private readonly dockActionLabel: HTMLSpanElement;

  // Title overlay refs
  private readonly titleOverlay: HTMLElement;
  private readonly titleMusicBtn: HTMLButtonElement;
  private readonly titleSfxBtn: HTMLButtonElement;
  private readonly titleContinueBtn: HTMLButtonElement;
  private readonly titleContinueSub: HTMLSpanElement;
  private readonly titleNewBtn: HTMLButtonElement;
  private readonly titleNewLabel: HTMLSpanElement;

  // Modal backdrop & sheets
  private readonly modalBackdrop: HTMLDivElement;

  // Cabin modal refs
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

  // Guide modal refs
  private readonly guideSheet: HTMLDivElement;
  private readonly guideTabBtns: Record<GuideTab, HTMLButtonElement>;
  private readonly guidePanels: Record<GuideTab, HTMLDivElement>;

  // Settings modal refs
  private readonly settingsSheet: HTMLDivElement;
  private readonly setMusicPill: HTMLSpanElement;
  private readonly setSfxPill: HTMLSpanElement;
  private readonly setChillPill: HTMLSpanElement;
  private readonly setResetBtn: HTMLButtonElement;

  // Dawn overlay refs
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

  // Internal UI state & diff caches
  private activeModal: ModalKind = null;
  private tipDismissed = false;
  private localTitleReturn = false;
  private resetConfirmTimer: number | null = null;
  private resetConfirmArmed = false;
  private newGameConfirmTimer: number | null = null;
  private newGameConfirmArmed = false;
  private dawnVisible = false;
  private lastState: GameState | null = null;
  private lastView: HudViewState | null = null;

  // Diff keys to prevent unnecessary DOM churn at 60fps
  private lastTopKey = '';
  private lastBossKey = '';
  private lastInspectorKey = '';
  private lastContextKey = '';
  private lastDockKey = '';
  private lastTitleKey = '';
  private lastCabinKey = '';
  private lastSettingsKey = '';
  private lastDawnKey = '';

  private readonly toastTimers = new Set<number>();
  private readonly handleKeyDown: (e: KeyboardEvent) => void;

  constructor(root: HTMLElement, callbacks: HudCallbacks) {
    this.root = root;
    this.callbacks = callbacks;

    this.root.innerHTML = '';

    this.shell = el('div', 'hh-shell');

    // ==========================
    // 1. TOP HUD BAR
    // ==========================
    const topHud = el('header', 'hh-top-hud');
    const topRow = el('div', 'hh-top-row');

    this.phaseBtn = el('button', 'hh-phase-btn');
    this.phaseBtn.type = 'button';
    this.phaseBtn.setAttribute('aria-label', 'Toggle Day Pause or Night Speed');
    this.phaseMain = el('span', 'hh-phase-main', '☀ Day 1 · 1:15');
    this.phaseChip = el('span', 'hh-phase-chip', '⏸');
    this.phaseBtn.append(this.phaseMain, this.phaseChip);
    this.phaseBtn.addEventListener('click', () => {
      pulseHaptic(8);
      if (this.lastState?.phase === 'night') {
        this.callbacks.onToggleNightSpeed();
      } else {
        this.callbacks.onToggleDayPause();
      }
    });

    this.vitalBtn = el('button', 'hh-vital-btn');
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
      this.openCabinModal();
    });

    this.audioBtn = el('button', 'hh-icon-btn', '🔊');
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

    this.settingsBtn = el('button', 'hh-icon-btn', '⚙');
    this.settingsBtn.type = 'button';
    this.settingsBtn.setAttribute('aria-label', 'Settings');
    this.settingsBtn.addEventListener('click', () => {
      pulseHaptic(8);
      this.openSettingsModal();
    });

    topRow.append(this.phaseBtn, this.vitalBtn, this.audioBtn, this.settingsBtn);

    const resRow = el('div', 'hh-res-row');
    const makeResPill = (icon: string, extraClass?: string): [HTMLDivElement, HTMLSpanElement] => {
      const pill = el('div', extraClass ? `hh-res-pill ${extraClass}` : 'hh-res-pill');
      const ic = el('span', 'hh-res-icon', icon);
      const val = el('span', 'hh-res-val', '0');
      pill.append(ic, val);
      return [pill, val];
    };

    const [woodPill, woodVal] = makeResPill('🪵');
    const [stonePill, stoneVal] = makeResPill('🪨');
    const [emberPill, emberVal] = makeResPill('✨');
    const [pumpkinPill, pumpkinVal] = makeResPill('🎃');
    const [energyPill, energyVal] = makeResPill('⚡', 'hh-res-pill--energy');
    this.resWood = woodVal;
    this.resStone = stoneVal;
    this.resEmbers = emberVal;
    this.resPumpkins = pumpkinVal;
    this.resEnergyPill = energyPill;
    this.resEnergy = energyVal;
    resRow.append(woodPill, stonePill, emberPill, pumpkinPill, energyPill);

    topHud.append(topRow, resRow);

    // ==========================
    // 2. CANVAS STAGE & FLOATING OVERLAYS
    // ==========================
    this.canvasStage = el('main', 'hh-stage');
    this.canvas = el('canvas', 'game-canvas');
    this.canvasStage.append(this.canvas);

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

    // Day 1 Cozy Tip Banner
    this.tipBanner = el('div', 'hh-tip-banner is-hidden');
    this.tipBanner.append(
      el(
        'div',
        'hh-tip-text',
        'Tap soil to plant & water • Tap logs to chop • Build defenses before Night!',
      ),
    );
    const tipCloseBtn = el('button', 'hh-tip-close', '✕');
    tipCloseBtn.type = 'button';
    tipCloseBtn.setAttribute('aria-label', 'Dismiss Tip');
    tipCloseBtn.addEventListener('click', () => {
      this.tipDismissed = true;
      this.tipBanner.classList.add('is-hidden');
    });
    this.tipBanner.append(tipCloseBtn);

    // Toast Stack
    this.toastLayer = el('div', 'hh-toast-layer');
    this.toastLayer.setAttribute('aria-live', 'polite');

    // Structure Inspector Floating Sheet
    this.inspectorEl = el('div', 'hh-inspector is-hidden');
    const inspHead = el('div', 'hh-insp-head');
    this.inspIcon = el('span', 'hh-insp-icon', '🕯️');
    const inspTitleWrap = el('div', 'hh-insp-title-wrap');
    const inspTitleRow = el('div', 'hh-insp-title-row');
    this.inspTitle = el('span', 'hh-insp-title', 'Candle Turret');
    this.inspLv = el('span', 'hh-insp-lv', 'Lv 1/3');
    inspTitleRow.append(this.inspTitle, this.inspLv);
    this.inspDesc = el('div', 'hh-insp-desc', '');
    inspTitleWrap.append(inspTitleRow, this.inspDesc);

    const inspCloseBtn = el('button', 'hh-insp-close', '✕');
    inspCloseBtn.type = 'button';
    inspCloseBtn.setAttribute('aria-label', 'Close Inspector');
    inspCloseBtn.addEventListener('click', () => this.callbacks.onCloseInspector());
    inspHead.append(this.inspIcon, inspTitleWrap, inspCloseBtn);

    this.inspStats = el('div', 'hh-insp-stats');

    const inspActions = el('div', 'hh-insp-actions');
    this.inspUpgradeBtn = el('button', 'hh-btn hh-btn--primary');
    this.inspUpgradeBtn.type = 'button';
    this.inspUpgradeMain = el('span', undefined, '⬆ Upgrade');
    this.inspUpgradeSub = el('span', 'hh-btn-sub', '');
    this.inspUpgradeBtn.append(this.inspUpgradeMain, this.inspUpgradeSub);
    this.inspUpgradeBtn.addEventListener('click', () => {
      pulseHaptic(12);
      this.callbacks.onUpgradeInspected();
    });

    this.inspSalvageBtn = el('button', 'hh-btn hh-btn--danger');
    this.inspSalvageBtn.type = 'button';
    this.inspSalvageSub = el('span', 'hh-btn-sub', '');
    this.inspSalvageBtn.append(el('span', undefined, '♻ Salvage'), this.inspSalvageSub);
    this.inspSalvageBtn.addEventListener('click', () => {
      pulseHaptic(10);
      this.callbacks.onSalvageInspected();
    });

    inspActions.append(this.inspUpgradeBtn, this.inspSalvageBtn);
    this.inspectorEl.append(inspHead, this.inspStats, inspActions);

    this.canvasStage.append(this.bossBar, this.tipBanner, this.toastLayer, this.inspectorEl);

    // ==========================
    // 3. CONTEXTUAL STRIP ABOVE DOCK
    // ==========================
    const contextStrip = el('section', 'hh-context-strip');

    // 3A. Seed Strip
    this.seedStripEl = el('div', 'hh-seed-strip');
    const seedPillsMap = {} as Record<CropType, SeedPillRefs>;
    for (const crop of CROP_ORDER) {
      const def = CROP_DEFS[crop];
      const meta = CROP_META[crop];
      const btn = el('button', 'hh-seed-pill');
      btn.type = 'button';
      const top = el('div', 'hh-seed-top');
      top.append(el('span', 'hh-seed-icon', meta.icon), el('span', 'hh-seed-name', meta.short));
      const badge = el('span', 'hh-seed-badge', '×0');
      btn.append(top, badge);
      btn.addEventListener('click', () => {
        pulseHaptic(8);
        const st = this.lastState;
        if (st && st.cabin.level < def.unlockCabinLevel) {
          this.showToast(`Upgrade Cabin to Lv ${def.unlockCabinLevel} for ${def.name}`, 'warn');
          return;
        }
        if (st && st.seeds[crop] <= 0) {
          this.callbacks.onBuyOrSelectSeed(crop);
        } else {
          this.callbacks.onSelectSeed(crop);
        }
      });
      this.seedStripEl.append(btn);
      seedPillsMap[crop] = { button: btn, badge };
    }
    this.seedPills = seedPillsMap;

    // 3B. Build Strip (horizontally scrollable, stable nodes)
    this.buildStripEl = el('div', 'hh-build-strip is-hidden');
    const buildPillsMap = {} as Record<StructureType, BuildPillRefs>;
    for (const type of BUILD_ORDER) {
      const def = STRUCTURE_DEFS[type];
      const meta = STRUCTURE_META[type];
      const btn = el('button', 'hh-build-pill');
      btn.type = 'button';
      const top = el('div', 'hh-build-top');
      top.append(el('span', 'hh-build-icon', meta.icon), el('span', 'hh-build-name', meta.short));
      const costEl = el('span', 'hh-build-cost', formatCostCompact(def.cost));
      btn.append(top, costEl);
      btn.addEventListener('click', () => {
        pulseHaptic(8);
        const st = this.lastState;
        if (st && st.cabin.level < def.unlockCabinLevel) {
          this.showToast(`Upgrade Cabin to Lv ${def.unlockCabinLevel} for ${def.name}`, 'warn');
          return;
        }
        this.callbacks.onSelectBuild(type);
      });
      this.buildStripEl.append(btn);
      buildPillsMap[type] = { button: btn, cost: costEl };
    }
    this.buildPills = buildPillsMap;

    // 3C. Night Helper Strip
    this.nightStripEl = el('div', 'hh-night-strip is-hidden');
    this.sparkBox = el('div', 'hh-spark-box is-ready');
    const sparkTop = el('div', 'hh-spark-top');
    this.sparkLabel = el('span', 'hh-spark-label', '✨ Tap monsters for Hearth Spark!');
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
    contextStrip.append(this.seedStripEl, this.buildStripEl, this.nightStripEl);

    // ==========================
    // 4. BOTTOM THUMB DOCK
    // ==========================
    const dock = el('nav', 'hh-dock');
    dock.setAttribute('aria-label', 'Homestead Controls');

    const makeDockBtn = (
      icon: string,
      label: string,
      extraClass?: string,
    ): [HTMLButtonElement, HTMLSpanElement, HTMLSpanElement] => {
      const btn = el('button', extraClass ? `hh-dock-btn ${extraClass}` : 'hh-dock-btn');
      btn.type = 'button';
      const ic = el('span', 'hh-dock-icon', icon);
      const lb = el('span', 'hh-dock-label', label);
      btn.append(ic, lb);
      return [btn, ic, lb];
    };

    const [tendBtn] = makeDockBtn('🌱', 'Tend');
    const [buildBtn] = makeDockBtn('🔨', 'Build');
    const [cabinBtn] = makeDockBtn('🏡', 'Cabin');
    const [guideBtn] = makeDockBtn('📖', 'Guide');
    const [actionBtn, actionIcon, actionLabel] = makeDockBtn('🔔', 'Night', 'hh-dock-btn--night');

    this.dockTendBtn = tendBtn;
    this.dockBuildBtn = buildBtn;
    this.dockCabinBtn = cabinBtn;
    this.dockCabinDot = el('span', 'hh-dock-dot is-hidden');
    this.dockCabinBtn.append(this.dockCabinDot);
    this.dockGuideBtn = guideBtn;
    this.dockActionBtn = actionBtn;
    this.dockActionIcon = actionIcon;
    this.dockActionLabel = actionLabel;

    this.dockTendBtn.addEventListener('click', () => {
      pulseHaptic(8);
      this.closeModals();
      this.callbacks.onSelectMode('tend');
    });
    this.dockBuildBtn.addEventListener('click', () => {
      pulseHaptic(8);
      this.closeModals();
      this.callbacks.onSelectMode('build');
    });
    this.dockCabinBtn.addEventListener('click', () => {
      pulseHaptic(8);
      if (this.activeModal === 'cabin') {
        this.closeModals();
      } else {
        this.openCabinModal();
      }
    });
    this.dockGuideBtn.addEventListener('click', () => {
      pulseHaptic(8);
      if (this.activeModal === 'guide') {
        this.closeModals();
      } else {
        this.openGuideModal();
      }
    });
    this.dockActionBtn.addEventListener('click', () => {
      pulseHaptic(14);
      if (this.lastState?.phase === 'night') {
        this.callbacks.onToggleNightSpeed();
      } else {
        this.closeModals();
        this.callbacks.onStartNight();
      }
    });

    dock.append(
      this.dockTendBtn,
      this.dockBuildBtn,
      this.dockCabinBtn,
      this.dockGuideBtn,
      this.dockActionBtn,
    );

    // ==========================
    // 5. TITLE SCREEN OVERLAY
    // ==========================
    this.titleOverlay = el('section', 'hh-title-overlay is-hidden');
    const titleArt = el('img', 'hh-title-art');
    titleArt.src = './art/title-hero.jpg';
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

    const crest = el('div', 'hh-title-crest');
    crest.append(
      el('div', 'hh-title-kicker', 'Autumn Homestead & Lantern Defense'),
      el('h1', 'hh-title-logo', 'HOLLOW HEARTH'),
      el('div', 'hh-title-divider', '✦ 🌙 ✦'),
      el('p', 'hh-title-tagline', 'Tend the cabin • Harvest the gloom • Survive the night'),
    );
    titleTop.append(titleAudioRow, crest);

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
      this.tipDismissed = false;
      this.callbacks.onStartNewGame();
    });

    titleBottom.append(this.titleContinueBtn, this.titleNewBtn);
    this.titleOverlay.append(titleArt, titleScrim, titleTop, titleBottom);

    // ==========================
    // 6. SLIDE-UP MODAL BACKDROP & SHEETS
    // ==========================
    this.modalBackdrop = el('div', 'hh-modal-backdrop is-hidden');
    this.modalBackdrop.addEventListener('click', (ev) => {
      if (ev.target === this.modalBackdrop) {
        this.closeModals();
      }
    });

    // 6A. Cabin Hearth & Kitchen Sheet
    this.cabinSheet = el('div', 'hh-sheet is-hidden');
    const cabinHead = el('div', 'hh-sheet-head');
    const cabinTitleWrap = el('div', 'hh-sheet-title-wrap');
    cabinTitleWrap.append(el('h2', 'hh-sheet-title', '🏡 Cabin Hearth'));
    this.cabinSub = el('div', 'hh-sheet-sub', 'Lv 1 · Drafty Shanty');
    cabinTitleWrap.append(this.cabinSub);
    const cabinClose = el('button', 'hh-sheet-close', '✕');
    cabinClose.type = 'button';
    cabinClose.setAttribute('aria-label', 'Close Cabin');
    cabinClose.addEventListener('click', () => this.closeModals());
    cabinHead.append(cabinTitleWrap, cabinClose);

    const cabinBody = el('div', 'hh-sheet-body');

    this.cabinTrophyBanner = el(
      'div',
      'hh-trophy-banner is-hidden',
      '🏆 Golden Antler Trophy — Guardian of Hollow Hearth',
    );

    // Status & Quick Hearth Actions card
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
    this.cabinStokeSub = el('span', 'hh-btn-sub', `${STOKE_WOOD_COST}🪵 → +${STOKE_WARMTH_GAIN}🔥`);
    this.cabinStokeBtn.append(el('span', undefined, '🔥 Stoke Hearth'), this.cabinStokeSub);
    this.cabinStokeBtn.addEventListener('click', () => {
      pulseHaptic(12);
      this.callbacks.onStokeHearth();
    });

    this.cabinRepairBtn = el('button', 'hh-btn hh-btn--secondary');
    this.cabinRepairBtn.type = 'button';
    this.cabinRepairSub = el('span', 'hh-btn-sub', `${REPAIR_WOOD_COST}🪵 → +${REPAIR_HP_GAIN} HP`);
    this.cabinRepairBtn.append(el('span', undefined, '🔨 Mend Cabin'), this.cabinRepairSub);
    this.cabinRepairBtn.addEventListener('click', () => {
      pulseHaptic(12);
      this.callbacks.onRepairCabin();
    });
    hearthActions.append(this.cabinStokeBtn, this.cabinRepairBtn);

    statusCard.append(meterGroup, this.cabinWarmthBadge, hearthActions);

    // Upgrade Cabin Card
    const upgradeCard = el('div', 'hh-card');
    upgradeCard.append(el('div', 'hh-section-label', 'Cabin Renovation'));
    this.cabinUpgradeMeta = el('div', 'hh-upgrade-meta', '');
    this.cabinUpgradePerk = el('div', 'hh-upgrade-perk', '');
    this.cabinUpgradeBtn = el('button', 'hh-btn hh-btn--primary');
    this.cabinUpgradeBtn.type = 'button';
    this.cabinUpgradeLabel = el('span', undefined, 'Upgrade Cabin');
    this.cabinUpgradeSub = el('span', 'hh-btn-sub', '');
    this.cabinUpgradeBtn.append(this.cabinUpgradeLabel, this.cabinUpgradeSub);
    this.cabinUpgradeBtn.addEventListener('click', () => {
      pulseHaptic(16);
      this.callbacks.onUpgradeCabin();
    });
    upgradeCard.append(this.cabinUpgradeMeta, this.cabinUpgradePerk, this.cabinUpgradeBtn);

    // Cozy Kitchen Card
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
      const btnSub = el('span', 'hh-btn-sub', formatCostCompact(def.cost));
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

    // Bramble the Black Cat Card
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

    cabinBody.append(
      this.cabinTrophyBanner,
      statusCard,
      upgradeCard,
      kitchenCard,
      catCard,
    );
    this.cabinSheet.append(cabinHead, cabinBody);

    // 6B. Field Guide / Almanac Sheet
    this.guideSheet = el('div', 'hh-sheet is-hidden');
    const guideHead = el('div', 'hh-sheet-head');
    const guideTitleWrap = el('div', 'hh-sheet-title-wrap');
    guideTitleWrap.append(
      el('h2', 'hh-sheet-title', '📖 Field Guide'),
      el('div', 'hh-sheet-sub', 'Crops, Lantern Defenses & Autumn Spookies'),
    );
    const guideClose = el('button', 'hh-sheet-close', '✕');
    guideClose.type = 'button';
    guideClose.setAttribute('aria-label', 'Close Field Guide');
    guideClose.addEventListener('click', () => this.closeModals());
    guideHead.append(guideTitleWrap, guideClose);

    const guideTabsBar = el('div', 'hh-tabs');
    const tabMeta: Array<{ id: GuideTab; label: string }> = [
      { id: 'basics', label: 'Basics' },
      { id: 'crops', label: 'Crops' },
      { id: 'towers', label: 'Towers' },
      { id: 'spookies', label: 'Spookies' },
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
    };
    guideBody.append(
      this.guidePanels.basics,
      this.guidePanels.crops,
      this.guidePanels.towers,
      this.guidePanels.spookies,
    );
    this.guideSheet.append(guideHead, guideTabsBar, guideBody);
    this.setGuideTab('basics');

    // 6C. Settings Sheet
    this.settingsSheet = el('div', 'hh-sheet is-hidden');
    const setHead = el('div', 'hh-sheet-head');
    const setTitleWrap = el('div', 'hh-sheet-title-wrap');
    setTitleWrap.append(
      el('h2', 'hh-sheet-title', '⚙ Settings'),
      el('div', 'hh-sheet-sub', 'Audio, Pace & Homestead Save'),
    );
    const setClose = el('button', 'hh-sheet-close', '✕');
    setClose.type = 'button';
    setClose.setAttribute('aria-label', 'Close Settings');
    setClose.addEventListener('click', () => this.closeModals());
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

    const [musicRow, musicPill] = makeToggleRow(
      '🎵 Music & Ambience',
      'Cozy kalimba days, spooky waltz nights & autumn breeze',
      () => this.callbacks.onToggleMusic(),
    );
    const [sfxRow, sfxPill] = makeToggleRow(
      '🔊 Sound Effects',
      'Chopping, watering, tower blasts, chimes & Bramble purrs',
      () => this.callbacks.onToggleSfx(),
    );
    const [chillRow, chillPill] = makeToggleRow(
      '☕ Chill Day Mode',
      'Pause the daytime countdown and ring the Dusk Bell when ready',
      () => this.callbacks.onToggleDayPause(),
    );

    this.setMusicPill = musicPill;
    this.setSfxPill = sfxPill;
    this.setChillPill = chillPill;
    toggleList.append(musicRow, sfxRow, chillRow);

    const setActions = el('div', 'hh-settings-actions');
    const returnTitleBtn = el('button', 'hh-btn hh-btn--secondary', '🏡 Return to Title Screen');
    returnTitleBtn.type = 'button';
    returnTitleBtn.addEventListener('click', () => {
      pulseHaptic(10);
      this.closeModals();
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
      this.closeModals();
      this.localTitleReturn = false;
      this.tipDismissed = false;
      this.callbacks.onResetSave();
    });

    setActions.append(returnTitleBtn, this.setResetBtn);
    setBody.append(toggleList, setActions);
    this.settingsSheet.append(setHead, setBody);

    this.modalBackdrop.append(this.cabinSheet, this.guideSheet, this.settingsSheet);

    // ==========================
    // 7. DAWN SUMMARY OVERLAY
    // ==========================
    this.dawnOverlay = el('section', 'hh-dawn-overlay is-hidden');
    this.dawnCard = el('div', 'hh-dawn-card');

    const dawnHead = el('div', 'hh-dawn-head');
    this.dawnIcon = el('div', 'hh-dawn-icon', '☀');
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
      pulseHaptic(14);
      this.callbacks.onDismissDawn();
    });

    this.dawnCard.append(dawnHead, this.dawnTrophy, dawnGrid, this.dawnNote, this.dawnCtaBtn);
    this.dawnOverlay.append(this.dawnCard);

    // Mount complete shell
    this.shell.append(
      topHud,
      this.canvasStage,
      contextStrip,
      dock,
      this.modalBackdrop,
      this.dawnOverlay,
      this.titleOverlay,
    );
    this.root.append(this.shell);

    // Escape closes slide-up sheets
    this.handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && this.activeModal !== null) {
        this.closeModals();
      }
    };
    window.addEventListener('keydown', this.handleKeyDown);
  }

  public getCanvas(): HTMLCanvasElement {
    return this.canvas;
  }

  public getCanvasStage(): HTMLElement {
    return this.canvasStage;
  }

  public openCabinModal(): void {
    this.setActiveModal('cabin');
  }

  public openGuideModal(): void {
    this.setActiveModal('guide');
  }

  private openSettingsModal(): void {
    this.setActiveModal('settings');
  }

  public closeModals(): void {
    this.disarmResetConfirm();
    this.setActiveModal(null);
  }

  public isAnyModalOpen(): boolean {
    return this.activeModal !== null || this.dawnVisible || this.localTitleReturn;
  }

  public showToast(message: string, tone: 'info' | 'good' | 'warn' = 'info'): void {
    if (!message) return;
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

  public sync(state: GameState, view: HudViewState): void {
    this.lastState = state;
    this.lastView = view;

    const effectiveShowTitle = view.showTitle || this.localTitleReturn;
    this.syncTitleOverlay(state, view);
    this.syncTopHud(state, view);
    this.syncBossAndTip(state, view, effectiveShowTitle);
    this.syncInspector(state, view);
    this.syncContextStrip(state, view);
    this.syncDock(state, view);
    this.syncDawnOverlay(state, effectiveShowTitle);

    if (this.activeModal === 'cabin') {
      this.syncCabinModal(state);
    } else if (this.activeModal === 'settings') {
      this.syncSettingsModal(state, view);
    }
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    this.disarmResetConfirm();
    this.disarmNewGameConfirm();
    for (const id of this.toastTimers) {
      window.clearTimeout(id);
    }
    this.toastTimers.clear();
    this.root.innerHTML = '';
  }

  private setActiveModal(kind: ModalKind): void {
    this.activeModal = kind;
    const isOpen = kind !== null;
    this.modalBackdrop.classList.toggle('is-hidden', !isOpen);
    this.cabinSheet.classList.toggle('is-hidden', kind !== 'cabin');
    this.guideSheet.classList.toggle('is-hidden', kind !== 'guide');
    this.settingsSheet.classList.toggle('is-hidden', kind !== 'settings');

    if (kind === 'cabin' && this.lastState) {
      this.lastCabinKey = '';
      this.syncCabinModal(this.lastState);
    } else if (kind === 'settings' && this.lastState && this.lastView) {
      this.lastSettingsKey = '';
      this.syncSettingsModal(this.lastState, this.lastView);
    }
    if (this.lastState && this.lastView) {
      this.lastDockKey = '';
      this.syncDock(this.lastState, this.lastView);
    }
  }

  private setGuideTab(tab: GuideTab): void {
    const tabs: GuideTab[] = ['basics', 'crops', 'towers', 'spookies'];
    for (const t of tabs) {
      this.guideTabBtns[t].classList.toggle('is-active', t === tab);
      this.guidePanels[t].classList.toggle('is-hidden', t !== tab);
    }
  }

  private armResetConfirm(): void {
    this.resetConfirmArmed = true;
    this.setResetBtn.textContent = '⚠ Tap Again to Erase Save';
    this.setResetBtn.classList.remove('hh-btn--danger');
    this.setResetBtn.classList.add('hh-btn--danger-confirm');
    if (this.resetConfirmTimer !== null) window.clearTimeout(this.resetConfirmTimer);
    this.resetConfirmTimer = window.setTimeout(() => {
      this.disarmResetConfirm();
    }, 4000);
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
        : 'Resume your autumn cabin';
    }

    if (!this.newGameConfirmArmed) {
      this.titleNewLabel.textContent = canContinue ? 'New Homestead' : 'Begin Homestead';
      this.titleNewBtn.classList.toggle('hh-title-cta--secondary', canContinue);
      this.titleNewBtn.classList.toggle('hh-title-cta--primary', !canContinue);
    }
  }

  private syncTopHud(state: GameState, view: HudViewState): void {
    const isNight = state.phase === 'night';
    const remainingMonsters = isNight ? state.monsters.length + state.waveQueue.length : 0;
    const timerSec = Math.ceil(state.dayTimeLeft);
    const hp = Math.round(state.cabin.hp);
    const maxHp = Math.round(state.cabin.maxHp);
    const warmth = Math.round(state.cabin.warmth);
    const allMuted = view.musicMuted && view.sfxMuted;

    const key = `${state.phase}|${state.day}|${timerSec}|${state.dayPaused}|${state.nightSpeed}|${remainingMonsters}|${hp}|${maxHp}|${warmth}|${allMuted}|${state.resources.wood}|${state.resources.stone}|${state.resources.embers}|${state.inventory.pumpkins}|${state.energy}|${state.maxEnergy}`;
    if (key === this.lastTopKey) return;
    this.lastTopKey = key;

    this.phaseBtn.classList.toggle('is-night', isNight);
    this.phaseBtn.classList.toggle('is-paused', !isNight && state.dayPaused);

    if (isNight) {
      this.phaseMain.textContent = `🌙 Night ${state.day} · ${remainingMonsters} left`;
      this.phaseChip.textContent = `${state.nightSpeed}x`;
    } else {
      this.phaseMain.textContent = `☀ Day ${state.day} · ${formatTimer(state.dayTimeLeft)}`;
      this.phaseChip.textContent = state.dayPaused ? '▶ Chill' : '⏸';
    }

    const hpPct = maxHp > 0 ? Math.max(0, Math.min(100, (hp / maxHp) * 100)) : 0;
    this.hpText.textContent = `❤ ${hp}/${maxHp}`;
    this.hpFill.style.width = `${hpPct}%`;
    this.hpFill.classList.toggle('is-low', hpPct < 35);

    const wTier = getWarmthTier(warmth);
    this.warmthPill.textContent = `🔥 ${warmth}`;
    this.warmthPill.classList.toggle('is-toasty', wTier === 'toasty');
    this.warmthPill.classList.toggle('is-chilly', wTier === 'chilly');

    this.audioBtn.textContent = allMuted ? '🔇' : '🔊';
    this.audioBtn.classList.toggle('is-muted', allMuted);

    this.resWood.textContent = String(state.resources.wood);
    this.resStone.textContent = String(state.resources.stone);
    this.resEmbers.textContent = String(state.resources.embers);
    this.resPumpkins.textContent = String(state.inventory.pumpkins);
    this.resEnergy.textContent = `${state.energy}/${state.maxEnergy}`;
    this.resEnergyPill.classList.toggle('is-empty', state.energy <= 0);
  }

  private syncBossAndTip(
    state: GameState,
    _view: HudViewState,
    showTitle: boolean,
  ): void {
    const boss =
      state.phase === 'night'
        ? state.monsters.find((m) => m.type === 'stag_boss' && m.hp > 0) ?? null
        : null;

    const showTip =
      !showTitle &&
      !boss &&
      !this.tipDismissed &&
      state.day === 1 &&
      state.phase === 'day';

    const bossHp = boss ? Math.max(0, Math.ceil(boss.hp)) : 0;
    const bossMax = boss ? boss.maxHp : 0;
    const key = `${boss ? 1 : 0}|${bossHp}|${bossMax}|${showTip ? 1 : 0}`;
    if (key === this.lastBossKey) return;
    this.lastBossKey = key;

    this.bossBar.classList.toggle('is-hidden', !boss);
    if (boss) {
      const pct = bossMax > 0 ? Math.max(0, Math.min(100, (bossHp / bossMax) * 100)) : 0;
      this.bossHpText.textContent = `${bossHp} / ${bossMax}`;
      this.bossFill.style.width = `${pct}%`;
    }

    this.tipBanner.classList.toggle('is-hidden', !showTip);
  }

  private syncInspector(state: GameState, view: HudViewState): void {
    const pos = view.inspectedTile;
    const tile =
      pos && state.tiles[pos.row] && state.tiles[pos.row][pos.col]
        ? state.tiles[pos.row][pos.col]
        : null;
    const structure = tile?.structure ?? null;

    if (!structure) {
      if (this.lastInspectorKey !== 'none') {
        this.lastInspectorKey = 'none';
        this.inspectorEl.classList.add('is-hidden');
      }
      return;
    }

    const upgradeCost = getUpgradeCost(structure.type, structure.level);
    const affordable = upgradeCost ? canAfford(state, upgradeCost) : false;
    const hp = Math.round(structure.hp);
    const key = `${structure.id}|${structure.type}|${structure.level}|${hp}|${structure.maxHp}|${affordable}`;
    if (key === this.lastInspectorKey) return;
    this.lastInspectorKey = key;

    const def = STRUCTURE_DEFS[structure.type];
    const meta = STRUCTURE_META[structure.type];
    const stats = getStructureStats(structure.type, structure.level);

    this.inspectorEl.classList.remove('is-hidden');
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

    this.inspStats.replaceChildren(
      ...chips.map((txt) => el('span', 'hh-insp-stat-chip', txt)),
    );

    if (upgradeCost) {
      this.inspUpgradeBtn.disabled = !affordable;
      this.inspUpgradeMain.textContent = `⬆ Upgrade Lv ${structure.level + 1}`;
      this.inspUpgradeSub.textContent = formatCostCompact(upgradeCost);
    } else {
      this.inspUpgradeBtn.disabled = true;
      this.inspUpgradeMain.textContent = '★ MAX LEVEL';
      this.inspUpgradeSub.textContent = 'Fully upgraded';
    }

    const refund = getSalvageRefund(structure.type, structure.level);
    this.inspSalvageSub.textContent = formatRefundCompact(refund);
  }

  private syncContextStrip(state: GameState, view: HudViewState): void {
    const showBuild = view.mode === 'build';
    const showSeeds = !showBuild && state.phase !== 'night';
    const showNight = !showBuild && state.phase === 'night';

    // Update spark bar smoothly during night without rebuilding nodes
    if (showNight) {
      const pct =
        SPARK_COOLDOWN > 0
          ? Math.max(0, Math.min(100, (1 - state.sparkCooldown / SPARK_COOLDOWN) * 100))
          : 100;
      this.sparkFill.style.width = `${pct}%`;
    }

    const sparkReady = state.sparkCooldown <= 0.02;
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

    if (showSeeds) {
      for (const crop of CROP_ORDER) {
        const def = CROP_DEFS[crop];
        const refs = this.seedPills[crop];
        const locked = state.cabin.level < def.unlockCabinLevel;
        const owned = state.seeds[crop];
        const selected = state.selectedSeed === crop && !locked;

        refs.button.classList.toggle('is-selected', selected);
        refs.button.classList.toggle('is-locked', locked);
        refs.button.classList.toggle('is-buy', !locked && owned <= 0);

        if (locked) {
          refs.badge.textContent = `🔒 Lv ${def.unlockCabinLevel}`;
        } else if (owned > 0) {
          refs.badge.textContent = `×${owned}`;
        } else {
          refs.badge.textContent = `+${def.seedCost}✨`;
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
        refs.cost.textContent = locked
          ? `🔒 Lv ${def.unlockCabinLevel}`
          : formatCostCompact(def.cost);
      }
    }

    if (showNight) {
      this.sparkBox.classList.toggle('is-ready', sparkReady);
      this.sparkLabel.textContent = sparkReady
        ? '✨ Tap monsters for Hearth Spark!'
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
    const duskSoon = !isNight && !state.dayPaused && state.dayTimeLeft <= 15;

    const key = `${this.activeModal ?? 'none'}|${view.mode}|${isNight}|${state.nightSpeed}|${cabinAttention}|${duskSoon}`;
    if (key === this.lastDockKey) return;
    this.lastDockKey = key;

    const noModal = this.activeModal === null;
    this.dockTendBtn.classList.toggle('is-active', noModal && view.mode === 'tend');
    this.dockBuildBtn.classList.toggle('is-active', noModal && view.mode === 'build');
    this.dockCabinBtn.classList.toggle('is-active', this.activeModal === 'cabin');
    this.dockGuideBtn.classList.toggle('is-active', this.activeModal === 'guide');
    this.dockCabinDot.classList.toggle('is-hidden', !cabinAttention);

    this.dockActionBtn.classList.toggle('hh-dock-btn--night', !isNight);
    this.dockActionBtn.classList.toggle('hh-dock-btn--speed', isNight);
    this.dockActionBtn.classList.toggle('is-pulsing', duskSoon);
    this.dockActionBtn.classList.toggle('is-fast', isNight && state.nightSpeed === 2);

    if (isNight) {
      this.dockActionIcon.textContent = '⚡';
      this.dockActionLabel.textContent = `${state.nightSpeed}x Speed`;
    } else {
      this.dockActionIcon.textContent = '🔔';
      this.dockActionLabel.textContent = 'Night';
    }
  }

  private syncCabinModal(state: GameState): void {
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
        '🔥 Toasty Hearth (70+): +15% tower haste • 4.4 light radius • +20% double harvest';
    } else if (wTier === 'cozy') {
      this.cabinWarmthBadge.textContent =
        '🕯 Cozy Hearth (35–69): Steady 3.4 light radius • Stoke to 70+ for Toasty perks!';
    } else {
      this.cabinWarmthBadge.textContent =
        '❄ Chilly Hearth (<35): -10% tower haste • Dim 2.4 light radius — stoke soon!';
    }

    const usesWood = state.resources.wood >= STOKE_WOOD_COST;
    const canStoke =
      warmth < maxWarmth &&
      (usesWood || state.resources.embers >= STOKE_EMBER_FALLBACK_COST);
    this.cabinStokeBtn.disabled = !canStoke;
    this.cabinStokeSub.textContent =
      warmth >= maxWarmth
        ? 'Hearth is roaring!'
        : `${usesWood ? `${STOKE_WOOD_COST}🪵` : `${STOKE_EMBER_FALLBACK_COST}✨`} → +${STOKE_WARMTH_GAIN}🔥`;

    const canRepair = hp < maxHp && state.resources.wood >= REPAIR_WOOD_COST;
    this.cabinRepairBtn.disabled = !canRepair;
    this.cabinRepairSub.textContent =
      hp >= maxHp ? 'Cabin fully mended' : `${REPAIR_WOOD_COST}🪵 → +${REPAIR_HP_GAIN} HP`;

    // Cabin Renovation
    if (state.cabin.level < CABIN_TIERS.length) {
      const nextTier = CABIN_TIERS[state.cabin.level];
      const cost = nextTier.cost!;
      const affordable = canAfford(state, cost);
      this.cabinUpgradeMeta.textContent = `Next: Lv ${nextTier.level} ${nextTier.name} (${nextTier.maxHp} Max HP, ${nextTier.maxEnergy} Max Energy)`;
      this.cabinUpgradePerk.textContent = `Perk: ${nextTier.perk}`;
      this.cabinUpgradeBtn.disabled = !affordable;
      this.cabinUpgradeLabel.textContent = `⬆ Upgrade to ${nextTier.name}`;
      this.cabinUpgradeSub.textContent = formatCostCompact(cost);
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
      row.btnSub.textContent = redundant ? 'Active' : formatCostCompact(def.cost);
    }

    // Bramble the Black Cat
    if (state.buffs.catZoomies) {
      this.catStatusText.textContent =
        'Ghostberry Zoomies active! Scooping all drops & swiping monsters at night.';
    } else if (state.cat.pettedToday) {
      this.catStatusText.textContent =
        'Purring happily on the warm porch. Give extra pets anytime!';
    } else {
      this.catStatusText.textContent =
        'Blinking slowly in the lantern glow — wants daily scritches!';
    }
    this.catPetSub.textContent = state.cat.pettedToday
      ? 'Purrr~'
      : `+${CAT_PET_EMBERS}✨ +${CAT_PET_WARMTH}🔥`;
  }

  private syncSettingsModal(state: GameState, view: HudViewState): void {
    const key = `${view.musicMuted}|${view.sfxMuted}|${state.dayPaused}`;
    if (key === this.lastSettingsKey) return;
    this.lastSettingsKey = key;

    this.setMusicPill.textContent = view.musicMuted ? 'MUTED' : 'ON';
    this.setMusicPill.classList.toggle('is-off', view.musicMuted);

    this.setSfxPill.textContent = view.sfxMuted ? 'MUTED' : 'ON';
    this.setSfxPill.classList.toggle('is-off', view.sfxMuted);

    this.setChillPill.textContent = state.dayPaused ? 'ON' : 'OFF';
    this.setChillPill.classList.toggle('is-off', !state.dayPaused);
  }

  private syncDawnOverlay(state: GameState, showTitle: boolean): void {
    const summary = state.lastDawnSummary;
    const show = !showTitle && state.phase === 'dawn_summary' && summary !== null;
    this.dawnVisible = show;

    const key = show && summary
      ? `${summary.nightNumber}|${summary.survived}|${summary.monstersDefeated}|${summary.embersEarned}|${summary.cropsMatured}|${summary.bossDefeated}|${state.day}|${state.cabin.hp}`
      : 'hidden';
    if (key === this.lastDawnKey) return;
    this.lastDawnKey = key;

    this.dawnOverlay.classList.toggle('is-hidden', !show);
    if (!show || !summary) return;

    this.dawnCard.classList.toggle('is-recovery', !summary.survived);
    this.dawnTrophy.classList.toggle('is-hidden', !summary.bossDefeated);

    if (summary.survived) {
      this.dawnIcon.textContent = summary.bossDefeated ? '🏆' : '☀';
      this.dawnTitle.textContent = `Dawn of Day ${state.day}`;
      this.dawnSub.textContent = `Night ${summary.nightNumber} Survived!`;

      this.dawnStat1Label.textContent = '👻 Monsters Banished';
      this.dawnStat1Val.textContent = String(summary.monstersDefeated);
      this.dawnStat2Label.textContent = '✨ Embers Earned';
      this.dawnStat2Val.textContent = `+${summary.embersEarned}`;
      this.dawnStat3Label.textContent = '🪵 Dawn Bonus';
      this.dawnStat3Val.textContent = `+${summary.woodBonus}🪵 +${summary.stoneBonus}🪨`;
      this.dawnStat4Label.textContent = '🌾 Crops Matured';
      this.dawnStat4Val.textContent = String(summary.cropsMatured);

      this.dawnNote.textContent =
        'Energy refilled • Surviving fences mended 25% • Stoke the hearth to keep it Toasty!';
      this.dawnCtaBtn.textContent = `Begin Day ${state.day}`;
    } else {
      this.dawnIcon.textContent = '🌅';
      this.dawnTitle.textContent = 'Cozy Dawn Recovery';
      this.dawnSub.textContent = `Night ${summary.nightNumber} proved fierce — your homestead is safe!`;

      this.dawnStat1Label.textContent = '👻 Banished';
      this.dawnStat1Val.textContent = String(summary.monstersDefeated);
      this.dawnStat2Label.textContent = '✨ Loose Embers';
      this.dawnStat2Val.textContent =
        summary.emberLoss > 0 ? `-${summary.emberLoss}✨` : 'None lost';
      this.dawnStat3Label.textContent = '🏡 Cabin Restored';
      this.dawnStat3Val.textContent = `${Math.round(state.cabin.hp)}/${state.cabin.maxHp} HP`;
      this.dawnStat4Label.textContent = '🌾 Crops Matured';
      this.dawnStat4Val.textContent = String(summary.cropsMatured);

      this.dawnNote.textContent = `All structures & crops remain intact. Reinforce your defenses and retry Night ${summary.nightNumber}!`;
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
        title: '🌱 Smart One-Tap Tend',
        body: 'Tap logs, boulders, and brambles to clear them (1 Energy). Tap grass to till (1 Energy). Planting, watering, harvesting, and petting Bramble all cost 0 Energy!',
        tags: ['0⚡ Plant/Water/Harvest', '1⚡ Chop/Mine/Till'],
      },
      {
        title: '🔥 Hearth Warmth Tiers',
        body: 'Stoke the Cabin Hearth with Wood (or Embers if low on Wood). Toasty (70+) grants +15% tower fire rate, widest night light (4.4), and +20% double harvest chance!',
        tags: ['Toasty 70+', 'Cozy 35–69', 'Chilly <35'],
      },
      {
        title: '✨ Active Night Defense',
        body: 'Tap monsters at night to fling a glowing Hearth Spark (14 dmg, 1.5× vs Wisps & Boss!). Tap glowing Ember drops to scoop them up, or let Bramble fetch nearby loot.',
        tags: ['Hearth Spark 0.65s CD', 'Bramble Auto-Loot'],
      },
      {
        title: '🌅 Forgiving Dawn Recovery',
        body: 'Your cozy homestead is never erased. If Cabin HP reaches 0, Dawn arrives safely with 50% Cabin HP restored, all crops & towers intact, and you retry the same night.',
        tags: ['Keep All Buildings', 'Keep All Crops'],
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
      if (lv1.splashRadius > 0) tags.append(el('span', 'hh-tag hh-tag--mint', `Splash ${lv1.splashRadius}→${lv3.splashRadius}`));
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
      head.append(
        el('span', 'hh-tag hh-tag--mint', def.flying ? 'Flying' : 'Ground'),
      );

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
}
