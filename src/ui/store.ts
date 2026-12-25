import { batch, computed, signal, type ReadonlySignal, type Signal } from '@preact/signals';
import type { ContentRegistries } from '../content/registry.ts';
import {
  DEFAULT_SANDBOX_RULES,
  type BondTier,
  type BuildingCategory,
  type BuildingId,
  type CavernBiomeId,
  type CropId,
  type DifficultyPreset,
  type EntityId,
  type GrovePlantKind,
  type JobId,
  type MapSizePreset,
  type MoonModifier,
  type Phase,
  type RenderQualityPreset,
  type ResourceCost,
  type ResourceId,
  type ResourceWallet,
  type SandboxRules,
  type SeedWallet,
  type SimSpeed,
  type StartPreset,
  type TerraformToolId,
  type TileCoord,
  type WarmthTier,
  type WeatherId,
  type WildlifeId,
  type WildlifeOfferingResourceId,
  type WorldLayer,
} from '../core/types.ts';
import {
  DEFAULT_ACCESSIBILITY_PREFS,
  type DrawerKind,
  type GovernorTelemetry,
  type InteractionMode,
  type IUiStore,
  type MinimapMode,
  type QualityTier,
  type RenderOverlayState,
  type SoundCaptionEvent,
  type UiLocalState,
  type UserPrefs,
  type ViewportMetrics,
  type ViewportProfile,
} from '../platform/types.ts';
import { computeViewportProfileFromMetrics } from '../platform/viewport.ts';
import { createEmptySeeds, createEmptyWallet } from '../sim/state.ts';
import type {
  ActiveBuffs,
  ActiveEmergentEvent,
  BuildingEntity,
  DawnSummary,
  NewGameOptions,
  OnboardingState,
  PendingVisitor,
  PetEntity,
  RumorEntry,
  ShrineEntity,
  UiViewModel,
  VillagerEntity,
  WaveForecast,
  WeatherState,
} from '../sim/types.ts';
import type { CavePortal } from '../world/types.ts';

export const DEFAULT_SALVAGE_WINDOW_MS = 3200;
export const HUD_SYNC_INTERVAL_MS = 100; // 10 Hz batched continuous flush
export const MINIMAP_FIT_MIN_INLINE_PX = 680;
export const MINIMAP_FIT_MIN_BLOCK_PX = 500;

export interface NewIslandDraftState {
  seed: string;
  mapSize: MapSizePreset;
  difficulty: DifficultyPreset;
  peacefulMode: boolean;
  startPreset: StartPreset;
  creativeFreeBuild?: boolean;
}

export interface ToastItem {
  readonly id: number;
  readonly text: string;
  readonly severity: 'info' | 'good' | 'warn';
  readonly createdAtMs: number;
}

export interface SoundCaptionItem extends SoundCaptionEvent {
  readonly compassDir?: string;
  readonly expiresAtMs: number;
}

export interface LiveAnnouncement {
  readonly id: number;
  readonly text: string;
  readonly priority: 'polite' | 'assertive';
}

export interface CursorChipState {
  readonly text: string;
  readonly tone: 'normal' | 'blocked' | 'good';
  readonly x: number;
  readonly y: number;
}

export interface WorldCalloutItem {
  readonly id: string;
  readonly kind: 'portal' | 'shrine' | 'speech' | 'onboarding' | 'hint' | 'event' | 'rumor';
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
  readonly count?: number;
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
  readonly chemistry?: {
    readonly heatPct: number;
    readonly ashPct: number;
    readonly fertilityPct: number;
    readonly aromaPct: number;
    readonly icePct: number;
    readonly fireIntensity: number;
    readonly isFrozenIce: boolean;
  };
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
    readonly ashEnriched?: boolean;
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

export interface ChemistryStatsSlice {
  readonly activeFireCount: number;
  readonly frozenTileCount: number;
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

export function formatPetBehaviorCopy(pet: PetEntity, weatherId: WeatherId): string {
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
  if (v.actionLabel && v.actionLabel.trim().length > 0) {
    return v.actionLabel;
  }
  if (v.carryingWaterBucket) return 'Carrying water bucket to brushfire';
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

export function isViewportMetrics(
  input: ViewportMetrics | ViewportProfile,
): input is ViewportMetrics {
  return 'inlineSize' in input && 'blockSize' in input && 'foldPosture' in input;
}

export function extractViewportMetrics(
  input: ViewportMetrics | ViewportProfile,
): ViewportMetrics {
  if (isViewportMetrics(input)) return input;
  if (input.metrics) return input.metrics;
  const inlineSize = Math.max(1, input.cssWidth);
  const blockSize = Math.max(1, input.cssHeight);
  return {
    inlineSize,
    blockSize,
    aspectRatio: inlineSize / blockSize,
    rawDpr: input.dpr,
    safeArea: input.safeArea,
    segments: [{ left: 0, top: 0, width: inlineSize, height: blockSize }],
    foldPosture: 'flat',
    hingeRect: null,
    pointerCoarse: input.isCoarsePointer,
    anyPointerCoarse: input.isCoarsePointer || input.isTouchActive,
    canHover: !input.isCoarsePointer,
    activeInput: input.isTouchActive ? 'touch' : 'mouse',
    prefersReducedMotion: false,
    prefersHighContrast: false,
  };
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

const DEFAULT_WILDLIFE_TRUST: Readonly<Record<WildlifeId, number>> = Object.freeze({
  autumn_deer: 0,
  island_crow: 0,
  twilight_owl: 0,
  shore_crab: 0,
  stream_fish: 0,
  cavern_bat: 0,
  wild_fox: 0,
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

const DEFAULT_METRICS: ViewportMetrics = Object.freeze({
  inlineSize: 1440,
  blockSize: 900,
  aspectRatio: 1440 / 900,
  rawDpr: 1,
  safeArea: { top: 0, right: 0, bottom: 0, left: 0 },
  segments: [{ left: 0, top: 0, width: 1440, height: 900 }],
  foldPosture: 'flat',
  hingeRect: null,
  pointerCoarse: false,
  anyPointerCoarse: false,
  canHover: true,
  activeInput: 'mouse',
  prefersReducedMotion: false,
  prefersHighContrast: false,
});

const DEFAULT_VIEWPORT: ViewportProfile = computeViewportProfileFromMetrics(DEFAULT_METRICS);

const DEFAULT_PREFS: UserPrefs = {
  performanceMode: 'auto',
  a11y: { ...DEFAULT_ACCESSIBILITY_PREFS },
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
 * Granular Rev 5.0 Preact Signals UI Store (`UiSignalStore` / `UiStore`).
 *
 * Architectural guarantees:
 * - Zero hardcoded device tiers: driven by continuous `ViewportMetrics` (`viewportMetricsSignal`).
 * - Non-destructive Minimap state (`MORPH-5`): separates `userMinimapPrefSignal` from
 *   `minimapFitsViewportSignal` so morphing Desktop -> Mobile -> Desktop restores Minimap cleanly.
 * - Strict mutual exclusion (`MORPH-2`): opening any Drawer dismisses Pantry/Barometer/Locked tips.
 * - Isolated hot pointer signals (`hoveredTileSignal`, `cursorChipSignal`) never re-render HUD bars.
 * - Native Rev 5.0 signals for Terraforming, Offerings, Sandbox Rules, Emergent Events, Chemistry,
 *   Wildlife Trust, Rumors, Visual Sound Captions, Governor Telemetry, Live Announcements & PWA updates.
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
  readonly selectedTerraformToolSignal: Signal<TerraformToolId | null>;
  readonly selectedGroveKindSignal: Signal<GrovePlantKind>;
  readonly selectedOfferingResourceSignal: Signal<WildlifeOfferingResourceId>;
  readonly douseToolActiveSignal: Signal<boolean>;
  readonly reticleTileSignal: Signal<TileCoord | null>;
  readonly reticleActiveSignal: Signal<boolean>;
  readonly activeDrawerSignal: Signal<DrawerKind>;
  readonly townSubTabSignal: Signal<UiLocalState['townSubTab']>;
  readonly cabinSubTabSignal: Signal<UiLocalState['cabinSubTab']>;
  readonly selectedTileSignal: Signal<TileCoord | null>;
  readonly selectedEntityIdSignal: Signal<EntityId | null>;
  readonly selectedEntityKindSignal: Signal<UiLocalState['selectedEntityKind']>;
  readonly minimapModeSignal: Signal<MinimapMode>;
  readonly userMinimapPrefSignal: Signal<boolean>;
  /** Alias for `userMinimapPrefSignal` (preserves user preference across narrow morphs). */
  readonly minimapOpenSignal: Signal<boolean>;
  readonly minimapNarrowOverrideSignal: Signal<boolean>;
  readonly wavePreviewPinnedSignal: Signal<boolean>;
  readonly showTitleSignal: Signal<boolean>;
  readonly newIslandModalOpenSignal: Signal<boolean>;
  readonly photoModeSignal: Signal<boolean>;
  readonly salvageConfirmSignal: Signal<{ entityId: EntityId | null; untilMs: number }>;
  readonly lockedInspectTipSignal: Signal<LockedInspectTip | null>;
  readonly newIslandDraftSignal: Signal<NewIslandDraftState>;
  readonly toastsSignal: Signal<readonly ToastItem[]>;
  readonly soundCaptionsSignal: Signal<readonly SoundCaptionItem[]>;
  readonly captionHistorySignal: Signal<readonly SoundCaptionItem[]>;
  readonly liveAnnouncementSignal: Signal<LiveAnnouncement | null>;
  readonly governorTelemetrySignal: Signal<GovernorTelemetry | null>;
  readonly pwaUpdateReadySignal: Signal<boolean>;
  readonly dockHeightSignal: Signal<number>;
  readonly viewportMetricsSignal: Signal<ViewportMetrics>;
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
  readonly minimapFitsViewportSignal: ReadonlySignal<boolean>;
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
  readonly sandboxRulesSignal: Signal<Readonly<SandboxRules>>;
  readonly activeEventSignal: Signal<ActiveEmergentEvent | null>;
  readonly chemistryStatsSignal: Signal<ChemistryStatsSlice>;
  readonly wildlifeTrustSignal: Signal<Readonly<Record<WildlifeId, number>>>;
  readonly discoveredRumorsSignal: Signal<readonly RumorEntry[]>;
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
  private nextAnnouncementId = 1;
  private lastSurfaceMinimapMode: MinimapMode;
  private readonly toastTimers = new Map<number, ReturnType<typeof setTimeout>>();
  private readonly captionTimers = new Map<number, ReturnType<typeof setTimeout>>();
  private readonly lastCaptionByKey = new Map<string, number>();
  private readonly listeners = new Set<UiStoreListener>();
  private readonly revisionListeners = new Set<UiStoreRevisionListener>();
  private pwaUpdateHandler: (() => Promise<void>) | null = null;
  private minimapPrefSyncHandler: ((open: boolean) => void) | null = null;

  private cachedState: UiLocalState;

  constructor(initial?: Partial<UiLocalState>, initialDraft?: Partial<NewIslandDraftState>) {
    const initialUserMinimapPref =
      initial?.userMinimapPref !== undefined
        ? initial.userMinimapPref
        : initial?.minimapOpen !== undefined
          ? initial.minimapOpen
          : true;

    const init: UiLocalState = {
      mode: 'tend',
      activeLayer: 0,
      buildCategory: 'homes',
      selectedBuildId: null,
      selectedSeedId: 'cinder_pumpkin',
      selectedTerraformTool: null,
      selectedGroveKind: 'autumn_maple',
      selectedOfferingResource: 'cinder_pumpkin',
      activeDrawer: 'none',
      townSubTab: 'roster',
      cabinSubTab: 'hearth',
      hoveredTile: null,
      selectedTile: null,
      reticleTile: null,
      reticleActive: false,
      selectedEntityId: null,
      selectedEntityKind: null,
      minimapMode: 'biomes',
      minimapOpen: initialUserMinimapPref,
      userMinimapPref: initialUserMinimapPref,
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
    this.selectedTerraformToolSignal = signal<TerraformToolId | null>(
      init.selectedTerraformTool ?? null,
    );
    this.selectedGroveKindSignal = signal<GrovePlantKind>(
      init.selectedGroveKind ?? 'autumn_maple',
    );
    this.selectedOfferingResourceSignal = signal<WildlifeOfferingResourceId>(
      init.selectedOfferingResource ?? 'cinder_pumpkin',
    );
    this.douseToolActiveSignal = signal<boolean>(false);
    this.reticleTileSignal = signal<TileCoord | null>(init.reticleTile ?? null);
    this.reticleActiveSignal = signal<boolean>(Boolean(init.reticleActive));
    this.activeDrawerSignal = signal<DrawerKind>(init.activeDrawer);
    this.townSubTabSignal = signal<UiLocalState['townSubTab']>(init.townSubTab);
    this.cabinSubTabSignal = signal<UiLocalState['cabinSubTab']>(init.cabinSubTab);
    this.selectedTileSignal = signal<TileCoord | null>(init.selectedTile);
    this.selectedEntityIdSignal = signal<EntityId | null>(init.selectedEntityId);
    this.selectedEntityKindSignal = signal<UiLocalState['selectedEntityKind']>(
      init.selectedEntityKind,
    );
    this.minimapModeSignal = signal<MinimapMode>(init.minimapMode);
    this.userMinimapPrefSignal = signal<boolean>(initialUserMinimapPref);
    this.minimapOpenSignal = this.userMinimapPrefSignal;
    this.minimapNarrowOverrideSignal = signal<boolean>(false);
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
      creativeFreeBuild: false,
      ...initialDraft,
    });

    this.toastsSignal = signal<readonly ToastItem[]>([]);
    this.soundCaptionsSignal = signal<readonly SoundCaptionItem[]>([]);
    this.captionHistorySignal = signal<readonly SoundCaptionItem[]>([]);
    this.liveAnnouncementSignal = signal<LiveAnnouncement | null>(null);
    this.governorTelemetrySignal = signal<GovernorTelemetry | null>(null);
    this.pwaUpdateReadySignal = signal<boolean>(false);
    this.dockHeightSignal = signal<number>(112);
    this.viewportMetricsSignal = signal<ViewportMetrics>(DEFAULT_METRICS);
    this.viewportSignal = signal<ViewportProfile>(DEFAULT_VIEWPORT);
    this.prefsSignal = signal<UserPrefs>({
      ...DEFAULT_PREFS,
      a11y: { ...DEFAULT_PREFS.a11y },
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
    this.sandboxRulesSignal = signal<Readonly<SandboxRules>>({ ...DEFAULT_SANDBOX_RULES });
    this.activeEventSignal = signal<ActiveEmergentEvent | null>(null);
    this.chemistryStatsSignal = signal<ChemistryStatsSlice>({
      activeFireCount: 0,
      frozenTileCount: 0,
    });
    this.wildlifeTrustSignal = signal<Readonly<Record<WildlifeId, number>>>({
      ...DEFAULT_WILDLIFE_TRUST,
    });
    this.discoveredRumorsSignal = signal<readonly RumorEntry[]>([]);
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

    // Computed: non-destructive Minimap fit & visibility (MORPH-5!)
    this.isPhotoActiveSignal = computed(
      () => this.photoModeSignal.value || this.prefsSignal.value.hudOpacity === 'photo',
    );
    this.minimapFitsViewportSignal = computed(() => {
      const m = this.viewportMetricsSignal.value;
      return m.inlineSize >= MINIMAP_FIT_MIN_INLINE_PX && m.blockSize >= MINIMAP_FIT_MIN_BLOCK_PX;
    });
    this.minimapVisibleSignal = computed(() => {
      if (
        this.activeDrawerSignal.value !== 'none' ||
        this.showTitleSignal.value ||
        this.newIslandModalOpenSignal.value ||
        this.isPhotoActiveSignal.value
      ) {
        return false;
      }
      if (this.minimapFitsViewportSignal.value) {
        return this.userMinimapPrefSignal.value;
      }
      return this.minimapNarrowOverrideSignal.value;
    });
    this.weatherTintSignal = computed(() =>
      getWeatherHudTint(this.weatherSignal.value.current, this.activeLayerSignal.value),
    );
  }

  setPwaUpdateHandler(handler: (() => Promise<void>) | null): void {
    this.pwaUpdateHandler = handler;
  }

  setPwaUpdateReady(ready: boolean): void {
    this.pwaUpdateReadySignal.value = ready;
  }

  async applyPwaUpdate(): Promise<void> {
    if (this.pwaUpdateHandler) {
      await this.pwaUpdateHandler();
    }
    this.pwaUpdateReadySignal.value = false;
  }

  setMinimapPrefSyncHandler(handler: ((open: boolean) => void) | null): void {
    this.minimapPrefSyncHandler = handler;
  }

  setDockHeight(heightPx: number): void {
    const rounded = Math.max(48, Math.round(heightPx));
    if (this.dockHeightSignal.peek() !== rounded) {
      this.dockHeightSignal.value = rounded;
    }
  }

  setGovernorTelemetry(telemetry: GovernorTelemetry | null): void {
    this.governorTelemetrySignal.value = telemetry;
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
    const sandboxPatch: Partial<SandboxRules> = {
      creativeFreeBuild: Boolean(draft.creativeFreeBuild),
      frontierMode: draft.peacefulMode ? 'cozy_peaceful' : 'mist_frontier',
    };
    return {
      seed: sanitizeSeedInput(draft.seed),
      mapSize: draft.mapSize,
      difficulty: draft.difficulty,
      peacefulMode: draft.peacefulMode,
      startPreset: draft.startPreset,
      sandboxRules: sandboxPatch,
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
      next.startPreset === cur.startPreset &&
      next.creativeFreeBuild === cur.creativeFreeBuild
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
    const a11y = prefs.a11y ?? DEFAULT_ACCESSIBILITY_PREFS;
    return {
      mode: this.modeSignal.peek(),
      activeLayer: this.activeLayerSignal.peek(),
      selectedBuildId: this.selectedBuildIdSignal.peek(),
      selectedSeedId: this.selectedSeedIdSignal.peek(),
      selectedTerraformTool: this.selectedTerraformToolSignal.peek(),
      selectedGroveKind: this.selectedGroveKindSignal.peek(),
      hoveredTile: this.hoveredTileSignal.peek(),
      selectedTile: this.selectedTileSignal.peek(),
      reticleTile: this.reticleActiveSignal.peek() ? this.reticleTileSignal.peek() : null,
      selectedEntityId: this.selectedEntityIdSignal.peek(),
      showWaveForecast: this.wavePreviewPinnedSignal.peek(),
      qualityTier,
      renderQuality: renderQuality ?? prefs.renderQuality,
      performanceMode: prefs.performanceMode,
      reducedMotion: reducedMotion || a11y.reducedMotion,
      screenShake: a11y.screenShake,
      reduceFlashes: a11y.reduceFlashes,
      colorVisionMode: a11y.colorVisionMode,
      highContrast: a11y.highContrast,
    };
  }

  setMode(mode: InteractionMode): void {
    const curMode = this.modeSignal.peek();
    const curBuild = this.selectedBuildIdSignal.peek();
    const nextBuildId = mode === 'build' ? curBuild : null;
    const clearTerraform = mode !== 'terraform';
    const clearSalvage = mode !== curMode;
    const curSalv = this.salvageConfirmSignal.peek();
    if (
      curMode === mode &&
      curBuild === nextBuildId &&
      (!clearTerraform ||
        (this.selectedTerraformToolSignal.peek() === null && !this.douseToolActiveSignal.peek())) &&
      (!clearSalvage || curSalv.entityId === null)
    ) {
      return;
    }
    batch(() => {
      this.modeSignal.value = mode;
      this.selectedBuildIdSignal.value = nextBuildId;
      if (clearTerraform) {
        this.selectedTerraformToolSignal.value = null;
        this.douseToolActiveSignal.value = false;
      }
      this.lockedInspectTipSignal.value = null;
      if (clearSalvage && curSalv.entityId !== null) {
        this.salvageConfirmSignal.value = { entityId: null, untilMs: 0 };
      }
    });
    this.syncCachedAndEmit();
  }

  selectTerraformTool(tool: TerraformToolId | null): void {
    batch(() => {
      this.selectedTerraformToolSignal.value = tool;
      this.douseToolActiveSignal.value = false;
      if (tool !== null) {
        this.modeSignal.value = 'terraform';
        this.selectedBuildIdSignal.value = null;
      }
      this.lockedInspectTipSignal.value = null;
    });
    this.syncCachedAndEmit();
  }

  selectGroveKind(kind: GrovePlantKind): void {
    if (this.selectedGroveKindSignal.peek() === kind) return;
    this.selectedGroveKindSignal.value = kind;
    this.syncCachedAndEmit();
  }

  selectOfferingResource(resourceId: WildlifeOfferingResourceId): void {
    batch(() => {
      this.selectedOfferingResourceSignal.value = resourceId;
      this.modeSignal.value = 'offering';
      this.selectedBuildIdSignal.value = null;
      this.selectedTerraformToolSignal.value = null;
      this.douseToolActiveSignal.value = false;
    });
    this.syncCachedAndEmit();
  }

  setDouseToolActive(active: boolean): void {
    batch(() => {
      this.douseToolActiveSignal.value = active;
      if (active) {
        this.modeSignal.value = 'terraform';
        this.selectedTerraformToolSignal.value = null;
        this.selectedBuildIdSignal.value = null;
      }
    });
    this.syncCachedAndEmit();
  }

  setReticleTile(tile: TileCoord | null, active?: boolean): void {
    const nextActive = active !== undefined ? active : tile !== null;
    const curTile = this.reticleTileSignal.peek();
    const curActive = this.reticleActiveSignal.peek();
    if (sameTile(curTile, tile) && curActive === nextActive) return;
    batch(() => {
      this.reticleTileSignal.value = tile ? { tx: tile.tx, ty: tile.ty } : null;
      this.reticleActiveSignal.value = nextActive;
    });
    this.syncCachedAndEmit();
  }

  setActiveLayer(layer: WorldLayer): void {
    if (this.activeLayerSignal.peek() === layer) return;
    batch(() => {
      this.activeLayerSignal.value = layer;
      this.applyLayerMinimapMode(layer);
      this.lockedInspectTipSignal.value = null;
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
      if (defId !== null) {
        this.selectedTerraformToolSignal.value = null;
        this.douseToolActiveSignal.value = false;
      }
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
   * Never bumps revision or notifies structural HUD subscribers.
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

  /**
   * Opens a drawer while strictly closing Barometer, Pantry, and Locked Tooltips (`MORPH-2` mutual exclusion!).
   */
  openDrawer(drawer: DrawerKind): void {
    const curDrawer = this.activeDrawerSignal.peek();
    const curPhoto = this.photoModeSignal.peek();
    const curModal = this.newIslandModalOpenSignal.peek();
    const nextPhoto = drawer !== 'none' ? false : curPhoto;
    const nextModal = drawer !== 'none' ? false : curModal;
    const clearSalvage = drawer !== 'inspector';
    const curSalv = this.salvageConfirmSignal.peek();
    const hadPopover =
      this.pantryOpenSignal.peek() ||
      this.barometerOpenSignal.peek() ||
      this.lockedInspectTipSignal.peek() !== null;
    if (
      curDrawer === drawer &&
      curPhoto === nextPhoto &&
      curModal === nextModal &&
      !hadPopover &&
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

  /**
   * Explicit user Minimap toggle (persists `userMinimapPref` when viewport fits;
   * uses non-destructive `minimapNarrowOverride` when narrow so widening NEVER loses preference!).
   */
  toggleMinimap(open?: boolean): void {
    const fits = this.minimapFitsViewportSignal.peek();
    if (fits) {
      const cur = this.userMinimapPrefSignal.peek();
      const next = open === undefined ? !cur : open;
      if (cur === next && this.activeDrawerSignal.peek() === 'none') return;
      batch(() => {
        this.userMinimapPrefSignal.value = next;
        this.minimapNarrowOverrideSignal.value = false;
        if (next && this.activeDrawerSignal.peek() !== 'none') {
          this.activeDrawerSignal.value = 'none';
        }
      });
      this.minimapPrefSyncHandler?.(next);
      this.syncCachedAndEmit();
      return;
    }

    const curNarrow = this.minimapNarrowOverrideSignal.peek();
    const nextNarrow = open === undefined ? !curNarrow : open;
    if (curNarrow === nextNarrow && (!nextNarrow || this.activeDrawerSignal.peek() === 'none')) {
      return;
    }
    batch(() => {
      this.minimapNarrowOverrideSignal.value = nextNarrow;
      if (nextNarrow && this.activeDrawerSignal.peek() !== 'none') {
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

  /** Mutual exclusion with Barometer, Locked Tips, and open Drawers (`MORPH-2`)! */
  setPantryOpen(open: boolean): void {
    if (this.pantryOpenSignal.peek() === open) return;
    batch(() => {
      this.pantryOpenSignal.value = open;
      if (open) {
        this.barometerOpenSignal.value = false;
        this.lockedInspectTipSignal.value = null;
        if (this.activeDrawerSignal.peek() !== 'none') {
          this.activeDrawerSignal.value = 'none';
        }
      }
    });
    if (open) this.syncCachedAndEmit();
  }

  /** Mutual exclusion with Pantry, Locked Tips, and open Drawers (`MORPH-2`)! */
  setBarometerOpen(open: boolean): void {
    if (this.barometerOpenSignal.peek() === open) return;
    batch(() => {
      this.barometerOpenSignal.value = open;
      if (open) {
        this.pantryOpenSignal.value = false;
        this.lockedInspectTipSignal.value = null;
        if (this.activeDrawerSignal.peek() !== 'none') {
          this.activeDrawerSignal.value = 'none';
        }
      }
    });
    if (open) this.syncCachedAndEmit();
  }

  setFollowingEntity(target: { entityId: EntityId; kind: 'villager' | 'pet' } | null): void {
    const cur = this.followingEntitySignal.peek();
    if (cur === null && target === null) return;
    if (cur && target && cur.entityId === target.entityId && cur.kind === target.kind) return;
    this.followingEntitySignal.value = target;
  }

  setViewportAndPrefs(
    viewportInput: ViewportMetrics | ViewportProfile,
    prefs: UserPrefs,
  ): void {
    const metrics = extractViewportMetrics(viewportInput);
    const normalizedPrefs: UserPrefs = {
      ...prefs,
      a11y: { ...DEFAULT_ACCESSIBILITY_PREFS, ...(prefs.a11y ?? {}) },
      audio: { ...prefs.audio },
    };
    const profile = isViewportMetrics(viewportInput)
      ? computeViewportProfileFromMetrics(metrics, {
          uiScalePct: normalizedPrefs.a11y.uiScalePct,
          uiScalePref: normalizedPrefs.uiScalePref,
        })
      : {
          ...viewportInput,
          uiScale: normalizedPrefs.a11y.uiScalePct / 100,
          metrics,
        };

    const wasFitting = this.minimapFitsViewportSignal.peek();
    const nowFits =
      metrics.inlineSize >= MINIMAP_FIT_MIN_INLINE_PX &&
      metrics.blockSize >= MINIMAP_FIT_MIN_BLOCK_PX;

    batch(() => {
      this.viewportMetricsSignal.value = metrics;
      this.viewportSignal.value = profile;
      this.prefsSignal.value = normalizedPrefs;
      // Clear transient narrow override when entering/leaving narrow mode; NEVER touch userMinimapPref!
      if (wasFitting !== nowFits) {
        this.minimapNarrowOverrideSignal.value = false;
      }
    });
  }

  setGamepadNavActive(active: boolean): void {
    if (this.gamepadNavActiveSignal.peek() === active) return;
    this.gamepadNavActiveSignal.value = active;
  }

  announce(text: string, priority: 'polite' | 'assertive' = 'polite'): void {
    const trimmed = text.trim();
    if (!trimmed) return;
    this.liveAnnouncementSignal.value = {
      id: this.nextAnnouncementId++,
      text: trimmed,
      priority,
    };
  }

  /**
   * Pushes a Visual Sound Caption event (works even when audio is muted!).
   * Rate-limited per cue key and automatically expires after 3.4s (4.8s urgent).
   */
  pushSoundCaption(ev: SoundCaptionEvent, compassDir?: string): void {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const key = `${ev.category}:${ev.text}:${ev.bearing}`;
    const lastAt = this.lastCaptionByKey.get(key) ?? -Infinity;
    if (ev.importance !== 'urgent' && nowMs - lastAt < 2400) {
      return;
    }
    this.lastCaptionByKey.set(key, nowMs);

    const ttlMs = ev.importance === 'urgent' ? 4800 : 3400;
    const item: SoundCaptionItem = {
      ...ev,
      compassDir,
      expiresAtMs: nowMs + ttlMs,
    };

    const existing = this.soundCaptionsSignal.peek();
    const trimmed = existing.length >= 3 ? existing.slice(existing.length - 2) : existing;
    for (const old of existing) {
      if (!trimmed.includes(old)) {
        const t = this.captionTimers.get(old.id);
        if (t !== undefined) {
          clearTimeout(t);
          this.captionTimers.delete(old.id);
        }
      }
    }

    const hist = this.captionHistorySignal.peek();
    batch(() => {
      this.soundCaptionsSignal.value = [...trimmed, item];
      this.captionHistorySignal.value = [...hist.slice(-19), item];
    });

    const timer = setTimeout(() => {
      this.captionTimers.delete(ev.id);
      const cur = this.soundCaptionsSignal.peek();
      const next = cur.filter((c) => c.id !== ev.id);
      if (next.length !== cur.length) {
        this.soundCaptionsSignal.value = next;
      }
    }, ttlMs);
    this.captionTimers.set(ev.id, timer);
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
    this.announce(text, severity === 'warn' ? 'assertive' : 'polite');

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

      if (this.activeLayerSignal.peek() !== vm.activeLayer) {
        this.activeLayerSignal.value = vm.activeLayer;
        this.applyLayerMinimapMode(vm.activeLayer);
        this.cachedState = {
          ...this.cachedState,
          activeLayer: vm.activeLayer,
          minimapMode: this.minimapModeSignal.peek(),
        };
      }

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

      // Rev 5.0 Sandbox Rules slice
      const pr = this.sandboxRulesSignal.peek();
      const nr = vm.sandboxRules ?? DEFAULT_SANDBOX_RULES;
      if (
        pr.creativeFreeBuild !== nr.creativeFreeBuild ||
        pr.weatherIntensity !== nr.weatherIntensity ||
        pr.wildlifeAbundance !== nr.wildlifeAbundance ||
        pr.wildfireSparks !== nr.wildfireSparks ||
        pr.cozyFireSafeHomes !== nr.cozyFireSafeHomes ||
        pr.frontierMode !== nr.frontierMode ||
        pr.timeFlow !== nr.timeFlow
      ) {
        this.sandboxRulesSignal.value = { ...nr };
      }

      // Rev 5.0 Active Emergent Event slice
      const pev = this.activeEventSignal.peek();
      const nev = vm.activeEvent ?? null;
      const offersChanged =
        (pev?.peddlerOffers?.length ?? 0) !== (nev?.peddlerOffers?.length ?? 0) ||
        Boolean(
          pev?.peddlerOffers &&
            nev?.peddlerOffers &&
            pev.peddlerOffers.some((o, i) => o.purchased !== nev.peddlerOffers![i]?.purchased),
        );
      if (
        (pev === null) !== (nev === null) ||
        (pev !== null &&
          nev !== null &&
          (pev.id !== nev.id || pev.startedTick !== nev.startedTick || offersChanged))
      ) {
        this.activeEventSignal.value = nev
          ? {
              ...nev,
              peddlerOffers: nev.peddlerOffers
                ? nev.peddlerOffers.map((o) => ({ ...o }))
                : undefined,
            }
          : null;
      }

      // Rev 5.0 Chemistry stats slice
      const pchem = this.chemistryStatsSignal.peek();
      const nextFireCount = vm.activeFireCount ?? 0;
      const nextFrozenCount = vm.frozenTileCount ?? 0;
      if (pchem.activeFireCount !== nextFireCount || pchem.frozenTileCount !== nextFrozenCount) {
        this.chemistryStatsSignal.value = {
          activeFireCount: nextFireCount,
          frozenTileCount: nextFrozenCount,
        };
      }

      // Rev 5.0 Wildlife Trust slice
      const pTrust = this.wildlifeTrustSignal.peek();
      const nTrust = vm.wildlifeTrust ?? DEFAULT_WILDLIFE_TRUST;
      let trustChanged = false;
      for (const k of Object.keys(nTrust) as WildlifeId[]) {
        if (Math.round(pTrust[k] ?? 0) !== Math.round(nTrust[k] ?? 0)) {
          trustChanged = true;
          break;
        }
      }
      if (trustChanged) {
        this.wildlifeTrustSignal.value = { ...nTrust };
      }

      this.discoveredRumorsSignal.value = vm.discoveredRumors ?? [];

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
    for (const timer of this.captionTimers.values()) {
      clearTimeout(timer);
    }
    this.captionTimers.clear();
    this.lastCaptionByKey.clear();
    this.listeners.clear();
    this.revisionListeners.clear();
  }

  private syncCachedAndEmit(): void {
    const salv = this.salvageConfirmSignal.peek();
    const userPref = this.userMinimapPrefSignal.peek();
    this.cachedState = {
      mode: this.modeSignal.peek(),
      activeLayer: this.activeLayerSignal.peek(),
      buildCategory: this.buildCategorySignal.peek(),
      selectedBuildId: this.selectedBuildIdSignal.peek(),
      selectedSeedId: this.selectedSeedIdSignal.peek(),
      selectedTerraformTool: this.selectedTerraformToolSignal.peek(),
      selectedGroveKind: this.selectedGroveKindSignal.peek(),
      selectedOfferingResource: this.selectedOfferingResourceSignal.peek(),
      activeDrawer: this.activeDrawerSignal.peek(),
      townSubTab: this.townSubTabSignal.peek(),
      cabinSubTab: this.cabinSubTabSignal.peek(),
      hoveredTile: this.hoveredTileSignal.peek(),
      selectedTile: this.selectedTileSignal.peek(),
      reticleTile: this.reticleTileSignal.peek(),
      reticleActive: this.reticleActiveSignal.peek(),
      selectedEntityId: this.selectedEntityIdSignal.peek(),
      selectedEntityKind: this.selectedEntityKindSignal.peek(),
      minimapMode: this.minimapModeSignal.peek(),
      minimapOpen: userPref,
      userMinimapPref: userPref,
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

/** Backwards-compatible alias for Rev 4.0 / 5.0 consumers. */
export { UiSignalStore as UiStore };
