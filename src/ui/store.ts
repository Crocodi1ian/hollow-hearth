import { batch, computed, signal, type ReadonlySignal, type Signal } from '@preact/signals';
import type { ContentRegistries } from '../content/registry.ts';
import type {
  BondTier,
  BuildingCategory,
  BuildingId,
  CavernBiomeId,
  CropId,
  DifficultyPreset,
  EntityId,
  JobId,
  MapSizePreset,
  MoonModifier,
  Phase,
  RenderQualityPreset,
  ResourceCost,
  ResourceId,
  ResourceWallet,
  SeedWallet,
  SimSpeed,
  StartPreset,
  TileCoord,
  WarmthTier,
  WeatherId,
  WorldLayer,
} from '../core/types.ts';
import type {
  DrawerKind,
  InteractionMode,
  IUiStore,
  MinimapMode,
  QualityTier,
  RenderOverlayState,
  UiLocalState,
  UserPrefs,
  ViewportProfile,
} from '../platform/types.ts';
import { createEmptySeeds, createEmptyWallet } from '../sim/state.ts';
import type {
  ActiveBuffs,
  BuildingEntity,
  DawnSummary,
  NewGameOptions,
  OnboardingState,
  PendingVisitor,
  PetEntity,
  ShrineEntity,
  UiViewModel,
  VillagerEntity,
  WaveForecast,
  WeatherState,
} from '../sim/types.ts';
import type { CavePortal } from '../world/types.ts';

export const DEFAULT_SALVAGE_WINDOW_MS = 3200;
export const HUD_SYNC_INTERVAL_MS = 100; // 10 Hz batched continuous flush

export interface NewIslandDraftState {
  seed: string;
  mapSize: MapSizePreset;
  difficulty: DifficultyPreset;
  peacefulMode: boolean;
  startPreset: StartPreset;
}

export interface ToastItem {
  readonly id: number;
  readonly text: string;
  readonly severity: 'info' | 'good' | 'warn';
  readonly createdAtMs: number;
}

export interface CursorChipState {
  readonly text: string;
  readonly tone: 'normal' | 'blocked' | 'good';
  readonly x: number;
  readonly y: number;
}

export interface WorldCalloutItem {
  readonly id: string;
  readonly kind: 'portal' | 'shrine' | 'speech' | 'onboarding' | 'hint';
  readonly label: string;
  readonly sublabel?: string;
  readonly x: number;
  readonly y: number;
  readonly wx: number;
  readonly wy: number;
  readonly layer: WorldLayer;
  readonly portalId?: number;
  readonly shrineId?: string;
  readonly accent: 'amber' | 'teal' | 'violet' | 'crimson';
}

export interface EdgeThreatIndicator {
  readonly id: string;
  readonly kind: 'enemy' | 'boss' | 'wave' | 'portal';
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly angleRad: number;
  readonly wx: number;
  readonly wy: number;
}

export interface LockedInspectTip {
  readonly defId: BuildingId;
  readonly label: string;
  readonly unlockTier: number;
  readonly tierTitle: string;
  readonly reason: string;
}

export interface InspectorTileContext {
  readonly tx: number;
  readonly ty: number;
  readonly layer: WorldLayer;
  readonly biomeLabel: string;
  readonly cavernBiomeId?: CavernBiomeId;
  readonly elevationM: number;
  readonly wetnessPct: number;
  readonly temperatureC: number;
  readonly miasmaPct: number;
  readonly crop?: {
    readonly id: EntityId;
    readonly cropId: CropId;
    readonly growth: number;
    readonly growthDays: number;
    readonly wateredToday: boolean;
    readonly rainHydrated: boolean;
    readonly streamFed: boolean;
    readonly selfHydrating: boolean;
    readonly frostChilled: boolean;
    readonly ready: boolean;
    readonly perennialCooldown: number;
  };
  readonly portal?: CavePortal;
}

export interface TimeSlice {
  readonly day: number;
  readonly phase: Phase;
  readonly clockHour: number;
  readonly paused: boolean;
  readonly speed: SimSpeed;
  readonly moonModifier: MoonModifier;
  readonly isLanternNight: boolean;
  readonly peacefulMode: boolean;
  readonly difficulty: DifficultyPreset;
}

export interface LayerWorldSlice {
  readonly activeLayer: WorldLayer;
  readonly discoveredPortalsCount: number;
  readonly portals: readonly CavePortal[];
  readonly deepheartCleansed: boolean;
  readonly wildlifeCount: number;
}

export interface CabinVitalsSlice {
  readonly level: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly warmth: number;
  readonly warmthTier: WarmthTier;
  readonly sparkCooldownRatio: number;
}

export interface TownStatusSlice {
  readonly cozinessScore: number;
  readonly cozinessStars: number;
  readonly reclamationTier: number;
  readonly reclaimedPct: number;
  readonly cleansedShrinesCount: number;
  readonly lighthouseLit: boolean;
  readonly canLightLighthouse: boolean;
  readonly popCurrent: number;
  readonly popBeds: number;
  readonly popCap: number;
  readonly activeBoss: UiViewModel['activeBoss'];
  readonly waveForecast: WaveForecast | null;
}

export interface WorldMetaSlice {
  readonly worldSeed: string;
  readonly mapSize: number;
}

export interface DuskBellUiState {
  readonly enabled: boolean;
  readonly label: string;
  readonly icon: 'bell' | 'moon' | 'sunrise';
  readonly pulsing: boolean;
}

export function getDuskBellUiState(
  vm: Pick<UiViewModel, 'phase' | 'peacefulMode' | 'clockHour' | 'onboarding'>,
): DuskBellUiState {
  const enabled = vm.phase === 'day' || vm.phase === 'dusk';
  let label: string;
  let icon: DuskBellUiState['icon'] = 'bell';
  if (vm.phase === 'day') {
    label = vm.peacefulMode ? 'End Day' : 'Dusk';
    icon = vm.peacefulMode ? 'sunrise' : 'bell';
  } else if (vm.phase === 'dusk') {
    label = vm.peacefulMode ? 'Dawn' : 'Night Now';
    icon = vm.peacefulMode ? 'sunrise' : 'moon';
  } else if (vm.phase === 'night') {
    label = 'Night';
    icon = 'moon';
  } else {
    label = 'Dawn';
    icon = 'sunrise';
  }
  const pulsing =
    enabled &&
    (vm.phase === 'dusk' ||
      (!vm.peacefulMode && (vm.clockHour >= 15.5 || vm.onboarding.step === 'survive_night')));
  return { enabled, label, icon, pulsing };
}

const SEED_ADJECTIVES = [
  'AMBER',
  'LANTERN',
  'CINDER',
  'MISTY',
  'HOLLOW',
  'AUTUMN',
  'MOONLIT',
  'PUMPKIN',
  'BRIAR',
  'HEARTH',
  'WILLOW',
  'VELVET',
] as const;

const SEED_NOUNS = [
  'COVE',
  'ISLE',
  'HARBOR',
  'SHOALS',
  'GLADE',
  'CAPE',
  'HAVEN',
  'RIDGE',
  'MARSH',
  'GROVE',
  'WICK',
  'ORCHARD',
] as const;

let seedRollCounter = 1;

export function generateRandomIslandSeed(entropy?: number): string {
  const mix =
    entropy !== undefined
      ? Math.abs(Math.floor(entropy))
      : Math.abs(Date.now() ^ (seedRollCounter++ * 2654435761));
  const adj = SEED_ADJECTIVES[mix % SEED_ADJECTIVES.length];
  const noun = SEED_NOUNS[Math.floor(mix / 13) % SEED_NOUNS.length];
  const num = String((mix % 900) + 100);
  return `${adj}-${noun}-${num}`;
}

export function sanitizeSeedInput(raw: string): string {
  const cleaned = raw
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 28);
  return cleaned.length > 0 ? cleaned : 'AUTUMN-ISLE-404';
}

export function canAffordCost(wallet: Readonly<ResourceWallet>, cost: ResourceCost): boolean {
  for (const [key, rawAmount] of Object.entries(cost)) {
    const amount = rawAmount ?? 0;
    if (amount <= 0) continue;
    const have = wallet[key as ResourceId] ?? 0;
    if (have < amount) return false;
  }
  return true;
}

export interface CostChipView {
  readonly resourceId: ResourceId;
  readonly label: string;
  readonly amount: number;
  readonly have: number;
  readonly enough: boolean;
}

export function buildCostChips(
  cost: ResourceCost,
  wallet: Readonly<ResourceWallet>,
  content: ContentRegistries,
): CostChipView[] {
  const chips: CostChipView[] = [];
  for (const [key, rawAmount] of Object.entries(cost)) {
    const amount = rawAmount ?? 0;
    if (amount <= 0) continue;
    const resId = key as ResourceId;
    const def = content.resources.tryGet(resId);
    const have = wallet[resId] ?? 0;
    chips.push({
      resourceId: resId,
      label: def?.shortLabel ?? resId,
      amount,
      have,
      enough: have >= amount,
    });
  }
  return chips;
}

export function getVillagerHearts(playerFriendship: number): number {
  return Math.max(0, Math.min(5, Math.floor(playerFriendship / 100)));
}

export function getPetStars(affection: number): number {
  return Math.max(1, Math.min(5, Math.floor(affection / 100)));
}

export function getBondTierForAffinity(affinity: number): BondTier {
  if (affinity >= 85) return 'hearthmate';
  if (affinity >= 55) return 'good_friend';
  if (affinity >= 25) return 'work_buddy';
  return 'acquaintance';
}

export function formatBondTierBadge(tier: BondTier): { tone: string; label: string } {
  switch (tier) {
    case 'hearthmate':
      return { tone: 'gold', label: 'Hearthmate' };
    case 'good_friend':
      return { tone: 'mint', label: 'Good Friend' };
    case 'work_buddy':
      return { tone: 'amber', label: 'Work Buddy' };
    case 'acquaintance':
      return { tone: 'muted', label: 'Acquaintance' };
  }
}

export function getWeatherHudTint(weatherId: WeatherId, layer: WorldLayer): string {
  if (layer === 1) return '#54e5d1';
  switch (weatherId) {
    case 'golden_autumn':
      return '#f6b756';
    case 'leaf_gale':
      return '#ff9e42';
    case 'coastal_mist':
      return '#54e5d1';
    case 'autumn_drizzle':
      return '#6ea8dc';
    case 'thunderstorm':
      return '#7b93db';
    case 'moonlit_frost':
      return '#a8e6ff';
  }
}

export function formatWindCompass(angleRad: number): string {
  const dirs = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'] as const;
  const norm = ((angleRad % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const idx = Math.round((norm / (Math.PI * 2)) * 8) % 8;
  return dirs[idx];
}

export function formatPetBehaviorCopy(
  pet: PetEntity,
  weatherId: WeatherId,
): string {
  if (weatherId === 'thunderstorm' && pet.petId === 'bramble_cat' && pet.behaviorState === 'nap') {
    return 'Curled warm beside the hearth fire';
  }
  if (weatherId === 'leaf_gale' && pet.petId === 'poe_raven') {
    return 'Riding brisk autumn tailwinds over the ridges';
  }
  if (weatherId === 'autumn_drizzle' && pet.petId === 'pip_toad') {
    return 'Splashing joyfully along the misty brook';
  }
  if (pet.layer === 1 || pet.petId === 'pipistrelle_bat') {
    if (pet.behaviorState === 'roam') return 'Scouting glowing cavern veins and crystal arches';
    if (pet.behaviorState === 'perk') return 'Amplifying subterranean lantern light';
  }
  switch (pet.behaviorState) {
    case 'nap':
      return 'Curled up for a cozy autumn nap';
    case 'roam':
      return 'Exploring the sunlit glades';
    case 'follow':
      return 'Trotting happily beside you';
    case 'alert':
      return 'Sensing coastal mist and weather shifts';
    case 'perk':
      return 'Sharing magical companion blessings';
  }
}

export function formatVillagerActivityCopy(v: VillagerEntity): string {
  if (v.shelteredInCave) return 'Sheltering inside Cavern';
  if (v.layer === 1 && v.taskKind === 'work') return 'Working in Subterranean Caverns';
  if (v.wearingCloak && v.taskKind === 'shelter') return 'Taking shelter from the storm';
  if (v.wearingCloak && v.taskKind === 'work') return 'Working in hooded rain cloak';
  switch (v.taskKind) {
    case 'commute':
      return v.layer === 1 ? 'Walking through cavern tunnels' : 'Walking to shift';
    case 'work':
      return 'Busy on shift';
    case 'socialize':
      return 'Chatting with neighbors';
    case 'shelter':
      return 'Cozy indoors';
    case 'patrol':
      return 'Patrolling lantern perimeter';
    case 'repair':
      return 'Mending timber and stonework';
    case 'retreat':
      return 'Stepping back to hearth warmth';
    case 'idle':
    default:
      return 'Enjoying the autumn breeze';
  }
}

function sameTile(a: TileCoord | null, b: TileCoord | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.tx === b.tx && a.ty === b.ty;
}

const DEFAULT_WEATHER_STATE: WeatherState = Object.freeze({
  current: 'golden_autumn',
  target: 'golden_autumn',
  transitionProgress: 1,
  pressureHpa: 1022,
  pressureTrend: 0,
  humidity: 0.35,
  temperatureC: 14,
  windAngle: 0.4,
  windSpeed: 0.22,
  windX: 0.2,
  windZ: 0.08,
  rainIntensity: 0,
  frostIntensity: 0,
  cloudCover: 0.15,
  tideHeight: 0,
  lightningFlash: 0,
  lightningCooldown: 0,
  forecastNext: 'golden_autumn',
  forecastHoursAway: 8,
  overrideWeather: null,
});

const DEFAULT_JOB_COUNTS: Readonly<Record<JobId, number>> = Object.freeze({
  woodcutter: 0,
  pumpkin_farmer: 0,
  stone_mason: 0,
  tinker_carpenter: 0,
  apothecary: 0,
  lanternsmith: 0,
  night_watch: 0,
  baker_innkeeper: 0,
});

const DEFAULT_BUFFS: Readonly<ActiveBuffs> = Object.freeze({
  ciderDaysLeft: 0,
  incenseNightsLeft: 0,
  hearthOilNightsLeft: 0,
  frostwardDaysLeft: 0,
  deepheartShieldToday: false,
  petZoomies: false,
  festivalActiveTonight: false,
});

const DEFAULT_ONBOARDING: Readonly<OnboardingState> = Object.freeze({
  active: false,
  dismissed: true,
  step: 'complete',
  flags: {
    harvested: true,
    pettedBramble: true,
    placedBeacon: true,
    builtDefense: true,
    survivedNight: true,
    rescuedVillager: true,
  },
});

const DEFAULT_VIEWPORT: ViewportProfile = Object.freeze({
  cssWidth: 1440,
  cssHeight: 900,
  dpr: 1,
  effectiveDpr: 1,
  canvasWidth: 1440,
  canvasHeight: 900,
  layoutTier: 'desktop-standard',
  isCompact: false,
  isCompactLandscape: false,
  uiScale: 1,
  hudSafeWidth: 1440,
  safeArea: { top: 0, right: 0, bottom: 0, left: 0 },
  isCoarsePointer: false,
  isTouchActive: false,
});

const DEFAULT_PREFS: UserPrefs = {
  qualityTier: 'desktop-rich',
  renderQuality: 'high',
  uiScalePref: 'auto',
  trackpadMode: 'auto',
  reducedMotion: false,
  hudOpacity: 'full',
  audio: {
    musicMuted: false,
    sfxMuted: false,
    ambienceMuted: false,
    musicVolume: 0.7,
    sfxVolume: 0.85,
    ambienceVolume: 0.65,
  },
};

export type UiStoreListener = (state: Readonly<UiLocalState>) => void;
export type UiStoreRevisionListener = (state: Readonly<UiLocalState>, revision: number) => void;

/**
 * Granular Preact Signals UI Store (`UiSignalStore` / `UiStore`).
 *
 * Key Rev 4.0 performance guarantees:
 * - `hoveredTileSignal` and `cursorChipSignal` are strictly isolated from structural
 *   HUD signals so pointer movement NEVER re-renders TopBar, DockBar, ResourceBar, or Drawers.
 * - `syncFromViewModel()` updates fine-grained simulation atoms inside a single 10 Hz `batch()`
 *   (or immediately on discrete SimEvent flushes) with structural equality guards.
 * - `minimapVisibleSignal` automatically hides the Minimap whenever ANY right-hand drawer opens
 *   (0 px Drawer <-> Minimap overlap).
 */
export class UiSignalStore implements IUiStore {
  // ── Strictly Isolated Hot Pointer & 3D Overlay Signals ──────────────────
  readonly hoveredTileSignal: Signal<TileCoord | null>;
  readonly cursorChipSignal: Signal<CursorChipState | null>;
  readonly worldCalloutsSignal: Signal<readonly WorldCalloutItem[]>;
  readonly threatIndicatorsSignal: Signal<readonly EdgeThreatIndicator[]>;

  // ── Granular Local UI State Signals ─────────────────────────────────────
  readonly modeSignal: Signal<InteractionMode>;
  readonly activeLayerSignal: Signal<WorldLayer>;
  readonly buildCategorySignal: Signal<BuildingCategory>;
  readonly selectedBuildIdSignal: Signal<BuildingId | null>;
  readonly selectedSeedIdSignal: Signal<CropId>;
  readonly activeDrawerSignal: Signal<DrawerKind>;
  readonly townSubTabSignal: Signal<UiLocalState['townSubTab']>;
  readonly cabinSubTabSignal: Signal<UiLocalState['cabinSubTab']>;
  readonly selectedTileSignal: Signal<TileCoord | null>;
  readonly selectedEntityIdSignal: Signal<EntityId | null>;
  readonly selectedEntityKindSignal: Signal<UiLocalState['selectedEntityKind']>;
  readonly minimapModeSignal: Signal<MinimapMode>;
  readonly minimapOpenSignal: Signal<boolean>;
  readonly wavePreviewPinnedSignal: Signal<boolean>;
  readonly showTitleSignal: Signal<boolean>;
  readonly newIslandModalOpenSignal: Signal<boolean>;
  readonly photoModeSignal: Signal<boolean>;
  readonly salvageConfirmSignal: Signal<{ entityId: EntityId | null; untilMs: number }>;
  readonly lockedInspectTipSignal: Signal<LockedInspectTip | null>;
  readonly newIslandDraftSignal: Signal<NewIslandDraftState>;
  readonly toastsSignal: Signal<readonly ToastItem[]>;
  readonly viewportSignal: Signal<ViewportProfile>;
  readonly prefsSignal: Signal<UserPrefs>;
  readonly hasSavedGameSignal: Signal<boolean>;
  readonly pantryOpenSignal: Signal<boolean>;
  readonly barometerOpenSignal: Signal<boolean>;
  readonly mobileStatusExpandedSignal: Signal<boolean>;
  readonly gamepadNavActiveSignal: Signal<boolean>;
  readonly followingEntitySignal: Signal<{ entityId: EntityId; kind: 'villager' | 'pet' } | null>;
  readonly inspectorContextSignal: Signal<InspectorTileContext | null>;

  // ── Computed Coordination Signals ───────────────────────────────────────
  readonly minimapVisibleSignal: ReadonlySignal<boolean>;
  readonly isPhotoActiveSignal: ReadonlySignal<boolean>;
  readonly weatherTintSignal: ReadonlySignal<string>;

  // ── Granular 10 Hz Simulation ViewModel Signals ─────────────────────────
  readonly simRevisionSignal: Signal<number>;
  readonly timeSignal: Signal<TimeSlice>;
  readonly weatherSignal: Signal<Readonly<WeatherState>>;
  readonly layerWorldSignal: Signal<LayerWorldSlice>;
  readonly cabinVitalsSignal: Signal<CabinVitalsSlice>;
  readonly townStatusSignal: Signal<TownStatusSlice>;
  readonly walletSignal: Signal<Readonly<ResourceWallet>>;
  readonly seedsSignal: Signal<Readonly<SeedWallet>>;
  readonly villagersSignal: Signal<readonly VillagerEntity[]>;
  readonly pendingVisitorsSignal: Signal<readonly PendingVisitor[]>;
  readonly jobCountsSignal: Signal<Readonly<Record<JobId, number>>>;
  readonly petsSignal: Signal<readonly PetEntity[]>;
  readonly shrinesSignal: Signal<readonly ShrineEntity[]>;
  readonly buildingsSignal: Signal<readonly BuildingEntity[]>;
  readonly buffsSignal: Signal<Readonly<ActiveBuffs>>;
  readonly onboardingSignal: Signal<Readonly<OnboardingState>>;
  readonly dawnSummarySignal: Signal<DawnSummary | null>;
  readonly worldMetaSignal: Signal<WorldMetaSlice>;

  private revision = 1;
  private lastFlushMs = 0;
  private lastFlushedVmRev = -1;
  private nextToastId = 1;
  private lastSurfaceMinimapMode: MinimapMode;
  private readonly toastTimers = new Map<number, ReturnType<typeof setTimeout>>();
  private readonly listeners = new Set<UiStoreListener>();
  private readonly revisionListeners = new Set<UiStoreRevisionListener>();

  // Cached object snapshot for zero-churn getState() reads
  private cachedState: UiLocalState;

  constructor(initial?: Partial<UiLocalState>, initialDraft?: Partial<NewIslandDraftState>) {
    const init: UiLocalState = {
      mode: 'tend',
      activeLayer: 0,
      buildCategory: 'homes',
      selectedBuildId: null,
      selectedSeedId: 'cinder_pumpkin',
      activeDrawer: 'none',
      townSubTab: 'roster',
      cabinSubTab: 'hearth',
      hoveredTile: null,
      selectedTile: null,
      selectedEntityId: null,
      selectedEntityKind: null,
      minimapMode: 'biomes',
      minimapOpen: true,
      wavePreviewPinned: false,
      showTitle: true,
      newIslandModalOpen: false,
      photoMode: false,
      salvageConfirmEntityId: null,
      salvageConfirmUntilMs: 0,
      ...initial,
    };

    this.cachedState = { ...init };
    this.lastSurfaceMinimapMode = init.minimapMode === 'caverns' ? 'biomes' : init.minimapMode;

    this.hoveredTileSignal = signal<TileCoord | null>(init.hoveredTile);
    this.cursorChipSignal = signal<CursorChipState | null>(null);
    this.worldCalloutsSignal = signal<readonly WorldCalloutItem[]>([]);
    this.threatIndicatorsSignal = signal<readonly EdgeThreatIndicator[]>([]);

    this.modeSignal = signal<InteractionMode>(init.mode);
    this.activeLayerSignal = signal<WorldLayer>(init.activeLayer);
    this.buildCategorySignal = signal<BuildingCategory>(init.buildCategory);
    this.selectedBuildIdSignal = signal<BuildingId | null>(init.selectedBuildId);
    this.selectedSeedIdSignal = signal<CropId>(init.selectedSeedId);
    this.activeDrawerSignal = signal<DrawerKind>(init.activeDrawer);
    this.townSubTabSignal = signal<UiLocalState['townSubTab']>(init.townSubTab);
    this.cabinSubTabSignal = signal<UiLocalState['cabinSubTab']>(init.cabinSubTab);
    this.selectedTileSignal = signal<TileCoord | null>(init.selectedTile);
    this.selectedEntityIdSignal = signal<EntityId | null>(init.selectedEntityId);
    this.selectedEntityKindSignal = signal<UiLocalState['selectedEntityKind']>(
      init.selectedEntityKind,
    );
    this.minimapModeSignal = signal<MinimapMode>(init.minimapMode);
    this.minimapOpenSignal = signal<boolean>(init.minimapOpen);
    this.wavePreviewPinnedSignal = signal<boolean>(init.wavePreviewPinned);
    this.showTitleSignal = signal<boolean>(init.showTitle);
    this.newIslandModalOpenSignal = signal<boolean>(init.newIslandModalOpen);
    this.photoModeSignal = signal<boolean>(init.photoMode);
    this.salvageConfirmSignal = signal<{ entityId: EntityId | null; untilMs: number }>({
      entityId: init.salvageConfirmEntityId,
      untilMs: init.salvageConfirmUntilMs,
    });
    this.lockedInspectTipSignal = signal<LockedInspectTip | null>(null);

    this.newIslandDraftSignal = signal<NewIslandDraftState>({
      seed: generateRandomIslandSeed(404),
      mapSize: 80,
      difficulty: 'standard_hearth',
      peacefulMode: false,
      startPreset: 'lone_cabin',
      ...initialDraft,
    });

    this.toastsSignal = signal<readonly ToastItem[]>([]);
    this.viewportSignal = signal<ViewportProfile>(DEFAULT_VIEWPORT);
    this.prefsSignal = signal<UserPrefs>({
      ...DEFAULT_PREFS,
      audio: { ...DEFAULT_PREFS.audio },
    });
    this.hasSavedGameSignal = signal<boolean>(false);
    this.pantryOpenSignal = signal<boolean>(false);
    this.barometerOpenSignal = signal<boolean>(false);
    this.mobileStatusExpandedSignal = signal<boolean>(false);
    this.gamepadNavActiveSignal = signal<boolean>(false);
    this.followingEntitySignal = signal<{ entityId: EntityId; kind: 'villager' | 'pet' } | null>(
      null,
    );
    this.inspectorContextSignal = signal<InspectorTileContext | null>(null);

    this.simRevisionSignal = signal<number>(0);
    this.timeSignal = signal<TimeSlice>({
      day: 1,
      phase: 'day',
      clockHour: 7,
      paused: true,
      speed: 1,
      moonModifier: 'none',
      isLanternNight: false,
      peacefulMode: false,
      difficulty: 'standard_hearth',
    });
    this.weatherSignal = signal<Readonly<WeatherState>>(DEFAULT_WEATHER_STATE);
    this.layerWorldSignal = signal<LayerWorldSlice>({
      activeLayer: init.activeLayer,
      discoveredPortalsCount: 0,
      portals: [],
      deepheartCleansed: false,
      wildlifeCount: 0,
    });
    this.cabinVitalsSignal = signal<CabinVitalsSlice>({
      level: 1,
      hp: 250,
      maxHp: 250,
      warmth: 85,
      warmthTier: 'toasty',
      sparkCooldownRatio: 0,
    });
    this.townStatusSignal = signal<TownStatusSlice>({
      cozinessScore: 20,
      cozinessStars: 0,
      reclamationTier: 0,
      reclaimedPct: 5,
      cleansedShrinesCount: 0,
      lighthouseLit: false,
      canLightLighthouse: false,
      popCurrent: 0,
      popBeds: 0,
      popCap: 2,
      activeBoss: null,
      waveForecast: null,
    });
    this.walletSignal = signal<Readonly<ResourceWallet>>(createEmptyWallet());
    this.seedsSignal = signal<Readonly<SeedWallet>>(createEmptySeeds());
    this.villagersSignal = signal<readonly VillagerEntity[]>([]);
    this.pendingVisitorsSignal = signal<readonly PendingVisitor[]>([]);
    this.jobCountsSignal = signal<Readonly<Record<JobId, number>>>(DEFAULT_JOB_COUNTS);
    this.petsSignal = signal<readonly PetEntity[]>([]);
    this.shrinesSignal = signal<readonly ShrineEntity[]>([]);
    this.buildingsSignal = signal<readonly BuildingEntity[]>([]);
    this.buffsSignal = signal<Readonly<ActiveBuffs>>(DEFAULT_BUFFS);
    this.onboardingSignal = signal<Readonly<OnboardingState>>(DEFAULT_ONBOARDING);
    this.dawnSummarySignal = signal<DawnSummary | null>(null);
    this.worldMetaSignal = signal<WorldMetaSlice>({
      worldSeed: 'AUTUMN-COVE-404',
      mapSize: 80,
    });

    // Computed: auto-hide Minimap whenever ANY drawer opens (0 px overlap!)
    this.isPhotoActiveSignal = computed(
      () => this.photoModeSignal.value || this.prefsSignal.value.hudOpacity === 'photo',
    );
    this.minimapVisibleSignal = computed(
      () =>
        this.minimapOpenSignal.value &&
        this.activeDrawerSignal.value === 'none' &&
        !this.showTitleSignal.value &&
        !this.newIslandModalOpenSignal.value &&
        !this.isPhotoActiveSignal.value,
    );
    this.weatherTintSignal = computed(() =>
      getWeatherHudTint(this.weatherSignal.value.current, this.activeLayerSignal.value),
    );
  }

  getRevision(): number {
    return this.revision;
  }

  getState(): Readonly<UiLocalState> {
    return this.cachedState;
  }

  getNewIslandDraft(): Readonly<NewIslandDraftState> {
    return this.newIslandDraftSignal.peek();
  }

  toNewGameOptions(): NewGameOptions {
    const draft = this.newIslandDraftSignal.peek();
    return {
      seed: sanitizeSeedInput(draft.seed),
      mapSize: draft.mapSize,
      difficulty: draft.difficulty,
      peacefulMode: draft.peacefulMode,
      startPreset: draft.startPreset,
    };
  }

  updateNewIslandDraft(partial: Partial<NewIslandDraftState>): void {
    const cur = this.newIslandDraftSignal.peek();
    const next: NewIslandDraftState = { ...cur, ...partial };
    if (
      next.seed === cur.seed &&
      next.mapSize === cur.mapSize &&
      next.difficulty === cur.difficulty &&
      next.peacefulMode === cur.peacefulMode &&
      next.startPreset === cur.startPreset
    ) {
      return;
    }
    this.newIslandDraftSignal.value = next;
    this.emitChange();
  }

  randomizeNewIslandSeed(entropy?: number): string {
    const nextSeed = generateRandomIslandSeed(entropy);
    const cur = this.newIslandDraftSignal.peek();
    this.newIslandDraftSignal.value = { ...cur, seed: nextSeed };
    this.emitChange();
    return nextSeed;
  }

  getOverlayState(
    qualityTier: QualityTier,
    reducedMotion: boolean,
    renderQuality?: RenderQualityPreset,
  ): RenderOverlayState {
    const prefs = this.prefsSignal.peek();
    return {
      mode: this.modeSignal.peek(),
      activeLayer: this.activeLayerSignal.peek(),
      selectedBuildId: this.selectedBuildIdSignal.peek(),
      selectedSeedId: this.selectedSeedIdSignal.peek(),
      hoveredTile: this.hoveredTileSignal.peek(),
      selectedTile: this.selectedTileSignal.peek(),
      selectedEntityId: this.selectedEntityIdSignal.peek(),
      showWaveForecast: this.wavePreviewPinnedSignal.peek(),
      qualityTier,
      renderQuality: renderQuality ?? prefs.renderQuality,
      reducedMotion,
    };
  }

  setMode(mode: InteractionMode): void {
    const curMode = this.modeSignal.peek();
    const curBuild = this.selectedBuildIdSignal.peek();
    const nextBuildId = mode === 'build' ? curBuild : null;
    const clearSalvage = mode !== curMode;
    const curSalv = this.salvageConfirmSignal.peek();
    if (
      curMode === mode &&
      curBuild === nextBuildId &&
      (!clearSalvage || curSalv.entityId === null)
    ) {
      return;
    }
    batch(() => {
      this.modeSignal.value = mode;
      this.selectedBuildIdSignal.value = nextBuildId;
      this.lockedInspectTipSignal.value = null;
      if (clearSalvage && curSalv.entityId !== null) {
        this.salvageConfirmSignal.value = { entityId: null, untilMs: 0 };
      }
    });
    this.syncCachedAndEmit();
  }

  setActiveLayer(layer: WorldLayer): void {
    if (this.activeLayerSignal.peek() === layer) return;
    batch(() => {
      this.activeLayerSignal.value = layer;
      this.applyLayerMinimapMode(layer);
      this.lockedInspectTipSignal.value = null;
      // If a build was selected that isn't valid on the new layer, clear it softly
      if (this.modeSignal.peek() === 'build') {
        this.selectedBuildIdSignal.value = null;
      }
    });
    this.syncCachedAndEmit();
  }

  private applyLayerMinimapMode(layer: WorldLayer): void {
    const curMode = this.minimapModeSignal.peek();
    if (layer === 1) {
      if (curMode !== 'caverns') {
        this.lastSurfaceMinimapMode = curMode;
        this.minimapModeSignal.value = 'caverns';
      }
    } else if (curMode === 'caverns') {
      this.minimapModeSignal.value = this.lastSurfaceMinimapMode;
    }
  }

  setBuildCategory(cat: BuildingCategory): void {
    if (this.buildCategorySignal.peek() === cat) return;
    batch(() => {
      this.buildCategorySignal.value = cat;
      this.selectedBuildIdSignal.value = null;
      this.lockedInspectTipSignal.value = null;
    });
    this.syncCachedAndEmit();
  }

  selectBuild(defId: BuildingId | null): void {
    const curMode = this.modeSignal.peek();
    const nextMode: InteractionMode = defId !== null ? 'build' : curMode;
    if (this.selectedBuildIdSignal.peek() === defId && curMode === nextMode) return;
    batch(() => {
      this.modeSignal.value = nextMode;
      this.selectedBuildIdSignal.value = defId;
      this.lockedInspectTipSignal.value = null;
    });
    this.syncCachedAndEmit();
  }

  /**
   * Inspect-only locked building preview: NEVER activates build mode or spawns a placement ghost!
   */
  inspectLockedBuilding(tip: LockedInspectTip | null): void {
    const cur = this.lockedInspectTipSignal.peek();
    if (tip && cur && cur.defId === tip.defId) {
      this.lockedInspectTipSignal.value = null;
      return;
    }
    this.lockedInspectTipSignal.value = tip;
  }

  selectSeed(cropId: CropId): void {
    if (this.selectedSeedIdSignal.peek() === cropId) return;
    this.selectedSeedIdSignal.value = cropId;
    this.syncCachedAndEmit();
  }

  /**
   * STRICTLY ISOLATED hot hover setter: updates ONLY `hoveredTileSignal` and cachedState.hoveredTile.
   * Deliberately does NOT bump `revision` or notify structural HUD subscribers so pointer movement
   * triggers ZERO re-renders in TopBar, DockBar, ResourceBar, or Drawers!
   */
  setHoveredTile(tile: TileCoord | null): void {
    const cur = this.hoveredTileSignal.peek();
    if (sameTile(cur, tile)) return;
    const next = tile ? { tx: tile.tx, ty: tile.ty } : null;
    this.hoveredTileSignal.value = next;
    this.cachedState = { ...this.cachedState, hoveredTile: next };
  }

  updateCursorChip(chip: CursorChipState | null): void {
    const cur = this.cursorChipSignal.peek();
    if (cur === null && chip === null) return;
    if (
      cur !== null &&
      chip !== null &&
      cur.text === chip.text &&
      cur.tone === chip.tone &&
      Math.abs(cur.x - chip.x) < 1 &&
      Math.abs(cur.y - chip.y) < 1
    ) {
      return;
    }
    this.cursorChipSignal.value = chip;
  }

  setWorldCallouts(callouts: readonly WorldCalloutItem[]): void {
    if (callouts.length === 0 && this.worldCalloutsSignal.peek().length === 0) return;
    this.worldCalloutsSignal.value = callouts;
  }

  setThreatIndicators(indicators: readonly EdgeThreatIndicator[]): void {
    if (indicators.length === 0 && this.threatIndicatorsSignal.peek().length === 0) return;
    this.threatIndicatorsSignal.value = indicators;
  }

  setInspectorContext(ctx: InspectorTileContext | null): void {
    this.inspectorContextSignal.value = ctx;
  }

  selectTile(tile: TileCoord | null): void {
    if (sameTile(this.selectedTileSignal.peek(), tile)) return;
    this.selectedTileSignal.value = tile ? { tx: tile.tx, ty: tile.ty } : null;
    this.syncCachedAndEmit();
  }

  selectEntity(entityId: EntityId | null, kind: UiLocalState['selectedEntityKind']): void {
    const curId = this.selectedEntityIdSignal.peek();
    const curKind = this.selectedEntityKindSignal.peek();
    const nextKind = entityId === null ? null : kind;
    if (curId === entityId && curKind === nextKind) return;

    const curSalv = this.salvageConfirmSignal.peek();
    const clearSalvage = curSalv.entityId !== entityId;
    batch(() => {
      this.selectedEntityIdSignal.value = entityId;
      this.selectedEntityKindSignal.value = nextKind;
      if (clearSalvage && curSalv.entityId !== null) {
        this.salvageConfirmSignal.value = { entityId: null, untilMs: 0 };
      }
    });
    this.syncCachedAndEmit();
  }

  openDrawer(drawer: DrawerKind): void {
    const curDrawer = this.activeDrawerSignal.peek();
    const curPhoto = this.photoModeSignal.peek();
    const curModal = this.newIslandModalOpenSignal.peek();
    const nextPhoto = drawer !== 'none' ? false : curPhoto;
    const nextModal = drawer !== 'none' ? false : curModal;
    const clearSalvage = drawer !== 'inspector';
    const curSalv = this.salvageConfirmSignal.peek();
    if (
      curDrawer === drawer &&
      curPhoto === nextPhoto &&
      curModal === nextModal &&
      (!clearSalvage || curSalv.entityId === null)
    ) {
      return;
    }
    batch(() => {
      this.activeDrawerSignal.value = drawer;
      this.photoModeSignal.value = nextPhoto;
      this.newIslandModalOpenSignal.value = nextModal;
      this.pantryOpenSignal.value = false;
      this.barometerOpenSignal.value = false;
      this.lockedInspectTipSignal.value = null;
      if (clearSalvage && curSalv.entityId !== null) {
        this.salvageConfirmSignal.value = { entityId: null, untilMs: 0 };
      }
    });
    this.syncCachedAndEmit();
  }

  toggleDrawer(drawer: Exclude<DrawerKind, 'none'>): void {
    this.openDrawer(this.activeDrawerSignal.peek() === drawer ? 'none' : drawer);
  }

  closeDrawers(): void {
    const curDrawer = this.activeDrawerSignal.peek();
    const curSalv = this.salvageConfirmSignal.peek();
    if (curDrawer === 'none' && curSalv.entityId === null) return;
    batch(() => {
      this.activeDrawerSignal.value = 'none';
      if (curSalv.entityId !== null) {
        this.salvageConfirmSignal.value = { entityId: null, untilMs: 0 };
      }
    });
    this.syncCachedAndEmit();
  }

  isBlockingDrawerOpen(): boolean {
    const drawer = this.activeDrawerSignal.peek();
    return (
      this.showTitleSignal.peek() ||
      this.newIslandModalOpenSignal.peek() ||
      drawer === 'settings' ||
      drawer === 'guide'
    );
  }

  setMinimapMode(mode: MinimapMode): void {
    if (this.activeLayerSignal.peek() === 0 && mode !== 'caverns') {
      this.lastSurfaceMinimapMode = mode;
    }
    if (this.minimapModeSignal.peek() === mode) return;
    this.minimapModeSignal.value = mode;
    this.syncCachedAndEmit();
  }

  toggleMinimap(open?: boolean): void {
    const cur = this.minimapOpenSignal.peek();
    const next = open === undefined ? !cur : open;
    if (cur === next) return;
    batch(() => {
      this.minimapOpenSignal.value = next;
      // Opening minimap cleanly closes an open drawer so they never overlap
      if (next && this.activeDrawerSignal.peek() !== 'none') {
        this.activeDrawerSignal.value = 'none';
      }
    });
    this.syncCachedAndEmit();
  }

  setWavePreviewPinned(pinned: boolean): void {
    if (this.wavePreviewPinnedSignal.peek() === pinned) return;
    this.wavePreviewPinnedSignal.value = pinned;
    this.syncCachedAndEmit();
  }

  setTitleVisible(visible: boolean): void {
    const curTitle = this.showTitleSignal.peek();
    const curModal = this.newIslandModalOpenSignal.peek();
    const curDrawer = this.activeDrawerSignal.peek();
    const nextModal = visible ? curModal : false;
    const nextDrawer: DrawerKind = visible ? 'none' : curDrawer;
    if (curTitle === visible && curModal === nextModal && curDrawer === nextDrawer) return;
    batch(() => {
      this.showTitleSignal.value = visible;
      this.newIslandModalOpenSignal.value = nextModal;
      this.activeDrawerSignal.value = nextDrawer;
      this.pantryOpenSignal.value = false;
      this.barometerOpenSignal.value = false;
      if (visible) {
        this.salvageConfirmSignal.value = { entityId: null, untilMs: 0 };
      }
    });
    this.syncCachedAndEmit();
  }

  setNewIslandModalOpen(open: boolean): void {
    const curModal = this.newIslandModalOpenSignal.peek();
    const curDrawer = this.activeDrawerSignal.peek();
    const nextDrawer: DrawerKind = open ? 'none' : curDrawer;
    if (curModal === open && curDrawer === nextDrawer) return;
    batch(() => {
      this.newIslandModalOpenSignal.value = open;
      this.activeDrawerSignal.value = nextDrawer;
    });
    this.syncCachedAndEmit();
  }

  setPhotoMode(enabled: boolean): void {
    const curPhoto = this.photoModeSignal.peek();
    const curDrawer = this.activeDrawerSignal.peek();
    const nextDrawer: DrawerKind = enabled ? 'none' : curDrawer;
    if (curPhoto === enabled && curDrawer === nextDrawer) return;
    batch(() => {
      this.photoModeSignal.value = enabled;
      this.activeDrawerSignal.value = nextDrawer;
      if (enabled) {
        this.pantryOpenSignal.value = false;
        this.barometerOpenSignal.value = false;
      }
    });
    this.syncCachedAndEmit();
  }

  setTownSubTab(tab: UiLocalState['townSubTab']): void {
    if (this.townSubTabSignal.peek() === tab) return;
    this.townSubTabSignal.value = tab;
    this.syncCachedAndEmit();
  }

  setCabinSubTab(tab: UiLocalState['cabinSubTab']): void {
    if (this.cabinSubTabSignal.peek() === tab) return;
    this.cabinSubTabSignal.value = tab;
    this.syncCachedAndEmit();
  }

  setPantryOpen(open: boolean): void {
    if (this.pantryOpenSignal.peek() === open) return;
    batch(() => {
      this.pantryOpenSignal.value = open;
      if (open) this.barometerOpenSignal.value = false;
    });
  }

  setBarometerOpen(open: boolean): void {
    if (this.barometerOpenSignal.peek() === open) return;
    batch(() => {
      this.barometerOpenSignal.value = open;
      if (open) this.pantryOpenSignal.value = false;
    });
  }

  setFollowingEntity(target: { entityId: EntityId; kind: 'villager' | 'pet' } | null): void {
    const cur = this.followingEntitySignal.peek();
    if (cur === null && target === null) return;
    if (cur && target && cur.entityId === target.entityId && cur.kind === target.kind) return;
    this.followingEntitySignal.value = target;
  }

  setViewportAndPrefs(profile: ViewportProfile, prefs: UserPrefs): void {
    batch(() => {
      this.viewportSignal.value = profile;
      this.prefsSignal.value = {
        ...prefs,
        audio: { ...prefs.audio },
      };
    });
  }

  setGamepadNavActive(active: boolean): void {
    if (this.gamepadNavActiveSignal.peek() === active) return;
    this.gamepadNavActiveSignal.value = active;
  }

  /**
   * Compact bottom-left safe-rail toast queue (strictly capped at 2 simultaneous toasts).
   */
  pushToast(text: string, severity: 'info' | 'good' | 'warn', durationMs = 3200): void {
    const id = this.nextToastId++;
    const item: ToastItem = {
      id,
      text,
      severity,
      createdAtMs: typeof performance !== 'undefined' ? performance.now() : Date.now(),
    };

    const existing = this.toastsSignal.peek();
    const trimmed = existing.length >= 2 ? existing.slice(existing.length - 1) : existing;
    // Clear timers of evicted toasts
    for (const old of existing) {
      if (!trimmed.includes(old)) {
        const timer = this.toastTimers.get(old.id);
        if (timer !== undefined) {
          clearTimeout(timer);
          this.toastTimers.delete(old.id);
        }
      }
    }

    this.toastsSignal.value = [...trimmed, item];

    const timer = setTimeout(() => {
      this.toastTimers.delete(id);
      this.dismissToast(id);
    }, durationMs);
    this.toastTimers.set(id, timer);
  }

  dismissToast(id: number): void {
    const timer = this.toastTimers.get(id);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.toastTimers.delete(id);
    }
    const cur = this.toastsSignal.peek();
    const next = cur.filter((t) => t.id !== id);
    if (next.length !== cur.length) {
      this.toastsSignal.value = next;
    }
  }

  /**
   * Single 10 Hz `batch()` flush (or immediate flush on discrete `SimEvent`s / user commands).
   * Compares each slice before writing so untouched panels perform zero work.
   */
  syncFromViewModel(
    vm: UiViewModel,
    hasSavedGame: boolean,
    forceImmediate = false,
    nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now(),
  ): boolean {
    if (
      !forceImmediate &&
      vm.revision === this.lastFlushedVmRev &&
      nowMs - this.lastFlushMs < HUD_SYNC_INTERVAL_MS
    ) {
      return false;
    }
    this.lastFlushMs = nowMs;
    this.lastFlushedVmRev = vm.revision;

    batch(() => {
      if (this.hasSavedGameSignal.peek() !== hasSavedGame) {
        this.hasSavedGameSignal.value = hasSavedGame;
      }
      if (this.simRevisionSignal.peek() !== vm.revision) {
        this.simRevisionSignal.value = vm.revision;
      }

      // Sync activeLayer from simulation authority (and auto-switch Minimap mode on Layer 1)
      if (this.activeLayerSignal.peek() !== vm.activeLayer) {
        this.activeLayerSignal.value = vm.activeLayer;
        this.applyLayerMinimapMode(vm.activeLayer);
        this.cachedState = {
          ...this.cachedState,
          activeLayer: vm.activeLayer,
          minimapMode: this.minimapModeSignal.peek(),
        };
      }

      // Time slice (quantize clockHour to display minute so micro-ticks don't thrash)
      const prevTime = this.timeSignal.peek();
      const clockMinPrev = Math.floor(prevTime.clockHour * 60);
      const clockMinNext = Math.floor(vm.clockHour * 60);
      if (
        prevTime.day !== vm.day ||
        prevTime.phase !== vm.phase ||
        clockMinPrev !== clockMinNext ||
        prevTime.paused !== vm.paused ||
        prevTime.speed !== vm.speed ||
        prevTime.moonModifier !== vm.moonModifier ||
        prevTime.isLanternNight !== vm.isLanternNight ||
        prevTime.peacefulMode !== vm.peacefulMode ||
        prevTime.difficulty !== vm.difficulty
      ) {
        this.timeSignal.value = {
          day: vm.day,
          phase: vm.phase,
          clockHour: vm.clockHour,
          paused: vm.paused,
          speed: vm.speed,
          moonModifier: vm.moonModifier,
          isLanternNight: vm.isLanternNight,
          peacefulMode: vm.peacefulMode,
          difficulty: vm.difficulty,
        };
      }

      // Weather slice (compare quantized meteorological values)
      const pw = this.weatherSignal.peek();
      const nw = vm.weather;
      if (
        pw.current !== nw.current ||
        pw.target !== nw.target ||
        pw.pressureTrend !== nw.pressureTrend ||
        Math.round(pw.pressureHpa) !== Math.round(nw.pressureHpa) ||
        Math.round(pw.temperatureC) !== Math.round(nw.temperatureC) ||
        Math.round(pw.humidity * 100) !== Math.round(nw.humidity * 100) ||
        Math.round(pw.windSpeed * 20) !== Math.round(nw.windSpeed * 20) ||
        Math.round(pw.windAngle * 10) !== Math.round(nw.windAngle * 10) ||
        Math.round(pw.rainIntensity * 20) !== Math.round(nw.rainIntensity * 20) ||
        Math.round(pw.frostIntensity * 20) !== Math.round(nw.frostIntensity * 20) ||
        pw.forecastNext !== nw.forecastNext ||
        Math.round(pw.forecastHoursAway) !== Math.round(nw.forecastHoursAway) ||
        pw.overrideWeather !== nw.overrideWeather
      ) {
        this.weatherSignal.value = { ...nw };
      }

      // Layer & Portals slice
      const pl = this.layerWorldSignal.peek();
      if (
        pl.activeLayer !== vm.activeLayer ||
        pl.discoveredPortalsCount !== vm.discoveredPortalsCount ||
        pl.deepheartCleansed !== vm.deepheartCleansed ||
        pl.wildlifeCount !== vm.wildlifeCount ||
        pl.portals.length !== vm.portals.length
      ) {
        this.layerWorldSignal.value = {
          activeLayer: vm.activeLayer,
          discoveredPortalsCount: vm.discoveredPortalsCount,
          portals: [...vm.portals],
          deepheartCleansed: vm.deepheartCleansed,
          wildlifeCount: vm.wildlifeCount,
        };
      }

      // Cabin Vitals slice
      const pc = this.cabinVitalsSignal.peek();
      const sparkQ = Math.round(vm.sparkCooldownRatio * 20);
      const prevSparkQ = Math.round(pc.sparkCooldownRatio * 20);
      if (
        pc.level !== vm.cabinLevel ||
        Math.ceil(pc.hp) !== Math.ceil(vm.cabinHp) ||
        pc.maxHp !== vm.cabinMaxHp ||
        Math.round(pc.warmth) !== Math.round(vm.cabinWarmth) ||
        pc.warmthTier !== vm.warmthTier ||
        prevSparkQ !== sparkQ
      ) {
        this.cabinVitalsSignal.value = {
          level: vm.cabinLevel,
          hp: vm.cabinHp,
          maxHp: vm.cabinMaxHp,
          warmth: vm.cabinWarmth,
          warmthTier: vm.warmthTier,
          sparkCooldownRatio: vm.sparkCooldownRatio,
        };
      }

      // Town Status slice
      const pt = this.townStatusSignal.peek();
      const bossChanged =
        (pt.activeBoss === null) !== (vm.activeBoss === null) ||
        (pt.activeBoss !== null &&
          vm.activeBoss !== null &&
          (pt.activeBoss.name !== vm.activeBoss.name ||
            Math.ceil(pt.activeBoss.hp) !== Math.ceil(vm.activeBoss.hp)));
      const waveChanged =
        (pt.waveForecast === null) !== (vm.waveForecast === null) ||
        (pt.waveForecast !== null &&
          vm.waveForecast !== null &&
          (pt.waveForecast.nightNumber !== vm.waveForecast.nightNumber ||
            pt.waveForecast.totalEnemies !== vm.waveForecast.totalEnemies ||
            pt.waveForecast.moonModifier !== vm.waveForecast.moonModifier));
      if (
        Math.round(pt.cozinessScore) !== Math.round(vm.cozinessScore) ||
        pt.cozinessStars !== vm.cozinessStars ||
        pt.reclamationTier !== vm.reclamationTier ||
        Math.round(pt.reclaimedPct * 10) !== Math.round(vm.reclaimedPct * 10) ||
        pt.cleansedShrinesCount !== vm.cleansedShrinesCount ||
        pt.lighthouseLit !== vm.lighthouseLit ||
        pt.canLightLighthouse !== vm.canLightLighthouse ||
        pt.popCurrent !== vm.popCurrent ||
        pt.popBeds !== vm.popBeds ||
        pt.popCap !== vm.popCap ||
        bossChanged ||
        waveChanged
      ) {
        this.townStatusSignal.value = {
          cozinessScore: vm.cozinessScore,
          cozinessStars: vm.cozinessStars,
          reclamationTier: vm.reclamationTier,
          reclaimedPct: vm.reclaimedPct,
          cleansedShrinesCount: vm.cleansedShrinesCount,
          lighthouseLit: vm.lighthouseLit,
          canLightLighthouse: vm.canLightLighthouse,
          popCurrent: vm.popCurrent,
          popBeds: vm.popBeds,
          popCap: vm.popCap,
          activeBoss: vm.activeBoss ? { ...vm.activeBoss } : null,
          waveForecast: vm.waveForecast,
        };
      }

      // Wallet slice (compare all keys so unchanged resource ticks don't re-render pills or Town drawer)
      const prevWallet = this.walletSignal.peek();
      let walletChanged = false;
      for (const k of Object.keys(vm.wallet) as ResourceId[]) {
        if (Math.floor(prevWallet[k] ?? 0) !== Math.floor(vm.wallet[k] ?? 0)) {
          walletChanged = true;
          break;
        }
      }
      if (walletChanged) {
        this.walletSignal.value = { ...vm.wallet };
      }

      // Seeds slice
      const prevSeeds = this.seedsSignal.peek();
      let seedsChanged = false;
      for (const k of Object.keys(vm.seeds) as CropId[]) {
        if ((prevSeeds[k] ?? 0) !== (vm.seeds[k] ?? 0)) {
          seedsChanged = true;
          break;
        }
      }
      if (seedsChanged) {
        this.seedsSignal.value = { ...vm.seeds };
      }

      // Collections (only update when revision advances or lengths differ)
      const prevJobs = this.jobCountsSignal.peek();
      let jobsChanged = false;
      for (const k of Object.keys(vm.jobCounts) as JobId[]) {
        if (prevJobs[k] !== vm.jobCounts[k]) {
          jobsChanged = true;
          break;
        }
      }
      if (jobsChanged) {
        this.jobCountsSignal.value = { ...vm.jobCounts };
      }

      this.villagersSignal.value = vm.villagers;
      this.pendingVisitorsSignal.value = vm.pendingVisitors;
      this.petsSignal.value = vm.pets;
      this.shrinesSignal.value = vm.shrines;
      this.buildingsSignal.value = vm.buildings;

      const pb = this.buffsSignal.peek();
      const nb = vm.buffs;
      if (
        pb.ciderDaysLeft !== nb.ciderDaysLeft ||
        pb.incenseNightsLeft !== nb.incenseNightsLeft ||
        pb.hearthOilNightsLeft !== nb.hearthOilNightsLeft ||
        pb.frostwardDaysLeft !== nb.frostwardDaysLeft ||
        pb.deepheartShieldToday !== nb.deepheartShieldToday ||
        pb.petZoomies !== nb.petZoomies ||
        pb.festivalActiveTonight !== nb.festivalActiveTonight
      ) {
        this.buffsSignal.value = { ...nb };
      }

      const po = this.onboardingSignal.peek();
      const no = vm.onboarding;
      if (po.active !== no.active || po.dismissed !== no.dismissed || po.step !== no.step) {
        this.onboardingSignal.value = { ...no, flags: { ...no.flags } };
      }

      const pd = this.dawnSummarySignal.peek();
      const nd = vm.lastDawnSummary;
      if (
        (pd === null) !== (nd === null) ||
        (pd !== null &&
          nd !== null &&
          (pd.nightNumber !== nd.nightNumber || pd.survived !== nd.survived))
      ) {
        this.dawnSummarySignal.value = nd ? { ...nd } : null;
      }

      const pm = this.worldMetaSignal.peek();
      if (pm.worldSeed !== vm.worldSeed || pm.mapSize !== vm.mapSize) {
        this.worldMetaSignal.value = { worldSeed: vm.worldSeed, mapSize: vm.mapSize };
      }
    });

    return true;
  }

  isSalvageArmed(entityId: EntityId, nowMs: number): boolean {
    const s = this.salvageConfirmSignal.peek();
    return s.entityId === entityId && nowMs <= s.untilMs;
  }

  requestSalvageConfirm(entityId: EntityId, nowMs: number): boolean {
    if (this.isSalvageArmed(entityId, nowMs)) {
      this.salvageConfirmSignal.value = { entityId: null, untilMs: 0 };
      this.syncCachedAndEmit();
      return true;
    }
    this.salvageConfirmSignal.value = {
      entityId,
      untilMs: nowMs + DEFAULT_SALVAGE_WINDOW_MS,
    };
    this.syncCachedAndEmit();
    return false;
  }

  clearSalvageConfirm(): void {
    const s = this.salvageConfirmSignal.peek();
    if (s.entityId === null && s.untilMs === 0) return;
    this.salvageConfirmSignal.value = { entityId: null, untilMs: 0 };
    this.syncCachedAndEmit();
  }

  subscribe(listener: UiStoreListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  subscribeRevision(listener: UiStoreRevisionListener): () => void {
    this.revisionListeners.add(listener);
    return () => {
      this.revisionListeners.delete(listener);
    };
  }

  dispose(): void {
    for (const timer of this.toastTimers.values()) {
      clearTimeout(timer);
    }
    this.toastTimers.clear();
    this.listeners.clear();
    this.revisionListeners.clear();
  }

  private syncCachedAndEmit(): void {
    const salv = this.salvageConfirmSignal.peek();
    this.cachedState = {
      mode: this.modeSignal.peek(),
      activeLayer: this.activeLayerSignal.peek(),
      buildCategory: this.buildCategorySignal.peek(),
      selectedBuildId: this.selectedBuildIdSignal.peek(),
      selectedSeedId: this.selectedSeedIdSignal.peek(),
      activeDrawer: this.activeDrawerSignal.peek(),
      townSubTab: this.townSubTabSignal.peek(),
      cabinSubTab: this.cabinSubTabSignal.peek(),
      hoveredTile: this.hoveredTileSignal.peek(),
      selectedTile: this.selectedTileSignal.peek(),
      selectedEntityId: this.selectedEntityIdSignal.peek(),
      selectedEntityKind: this.selectedEntityKindSignal.peek(),
      minimapMode: this.minimapModeSignal.peek(),
      minimapOpen: this.minimapOpenSignal.peek(),
      wavePreviewPinned: this.wavePreviewPinnedSignal.peek(),
      showTitle: this.showTitleSignal.peek(),
      newIslandModalOpen: this.newIslandModalOpenSignal.peek(),
      photoMode: this.photoModeSignal.peek(),
      salvageConfirmEntityId: salv.entityId,
      salvageConfirmUntilMs: salv.untilMs,
    };
    this.emitChange();
  }

  private emitChange(): void {
    this.revision++;
    const snap = this.cachedState;
    const rev = this.revision;
    for (const listener of this.listeners) {
      listener(snap);
    }
    for (const listener of this.revisionListeners) {
      listener(snap, rev);
    }
  }
}

/** Backwards-compatible alias for Rev 4.0 consumers. */
export { UiSignalStore as UiStore };
