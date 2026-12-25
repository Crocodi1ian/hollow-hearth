import type { ContentRegistries } from '../content/registry.ts';
import type { SimulationEventBus } from '../core/events.ts';
import type { SeededRng } from '../core/prng.ts';
import type { SpatialHashGrid } from '../core/spatialHash.ts';
import {
  DEFAULT_SANDBOX_RULES,
  type BiomeId,
  type BuildingId,
  type CommandResult,
  type CropId,
  type DifficultyPreset,
  type EmergentEventId,
  type EnemyId,
  type EntityId,
  type GrovePlantKind,
  type JobId,
  type MapSizePreset,
  type MoodletId,
  type MoonModifier,
  type ObstacleKind,
  type OnboardingStepId,
  type PetId,
  type Phase,
  type ProjectileKind,
  type RecipeId,
  type ResourceId,
  type ResourceWallet,
  type RumorKind,
  type SandboxRules,
  type ScheduleBlock,
  type SeedWallet,
  type ShrineId,
  type SimSpeed,
  type SpeechTopic,
  type StartPreset,
  type TerraformToolId,
  type TowerTargeting,
  type TraitId,
  type UtilityActionId,
  type VillagerArchetypeId,
  type VillagerMood,
  type WarmthTier,
  type WeatherId,
  type WildlifeId,
  type WildlifeOfferingResourceId,
  type WorldLayer,
} from '../core/types.ts';
import type {
  CavePortal,
  CavernGrid,
  ChemistryGrid,
  IWorldState,
  PathHandle,
  PathWaypoint,
  WaterfallAnchor,
  WorldGrid,
} from '../world/types.ts';

export { DEFAULT_SANDBOX_RULES };
export type { RumorKind, SandboxRules, WildlifeOfferingResourceId };

export interface BuildingEntity {
  readonly id: EntityId;
  readonly defId: BuildingId;
  readonly tx: number;
  readonly ty: number;
  readonly width: number;
  readonly height: number;
  readonly layer: WorldLayer;
  level: number;
  hp: number;
  maxHp: number;
  ruined: boolean;
  constructionProgress: number;
  overbright: boolean;
  crystalLensInstalled?: boolean;
  cooldown: number;
  lastAngle: number;
  pulseTimer: number;
  targeting: TowerTargeting;
  assignedVillagerIds: EntityId[];
}

export interface CropEntity {
  readonly id: EntityId;
  readonly cropId: CropId;
  readonly tx: number;
  readonly ty: number;
  readonly layer: WorldLayer;
  growth: number;
  wateredToday: boolean;
  wateredBonus: boolean;
  perennialCooldown: number;
}

export interface ObstacleEntity {
  readonly id: EntityId;
  readonly kind: ObstacleKind;
  readonly tx: number;
  readonly ty: number;
  readonly layer: WorldLayer;
  hp: number;
  maxHp: number;
}

export interface ShrineEntity {
  readonly id: EntityId;
  readonly shrineId: ShrineId;
  readonly biomeId: BiomeId;
  readonly tx: number;
  readonly ty: number;
  readonly layer: WorldLayer;
  discovered: boolean;
  cleansed: boolean;
  usedToday: boolean;
  pulseTimer: number;
}

export interface CozyFavor {
  readonly id: string;
  readonly kind: 'harvest_crop' | 'place_building' | 'gift_item' | 'pet_companion';
  readonly targetId: string;
  readonly requiredCount: number;
  progress: number;
  readonly rewardEmbers: number;
  readonly rewardFriendship: number;
}

export interface VillagerNeeds {
  warmth: number; // 0..100
  nourishment: number; // 0..100
  rest: number; // 0..100
  belonging: number; // 0..100
  craft: number; // 0..100
  wonder: number; // 0..100
}

export interface MoodletInstance {
  readonly id: MoodletId;
  readonly label: string;
  readonly delta: number;
  expiresTick: number;
  readonly sourceTag?: string;
}

export type MemoryKind =
  | 'fought_fire'
  | 'storm_huddle'
  | 'shared_bonfire'
  | 'received_gift'
  | 'discovered_spot'
  | 'wish_granted';

export interface MemoryEntry {
  readonly kind: MemoryKind;
  readonly partnerId?: EntityId;
  readonly summary: string;
  readonly tx: number;
  readonly ty: number;
  readonly layer: WorldLayer;
  readonly day: number;
  readonly valence: number; // -10..+20
}

export interface RumorEntry {
  readonly id: string;
  readonly kind: RumorKind;
  readonly text: string;
  readonly tx: number;
  readonly ty: number;
  readonly layer: WorldLayer;
  readonly originVillagerId: EntityId;
  hops: number;
  readonly expiresDay: number;
  sharedWithPlayer: boolean;
}

export type VillagerWishKind =
  | 'place_near_landmark'
  | 'place_in_biome'
  | 'terraform_landscape'
  | 'place_building'
  | 'gift_item'
  | 'harvest_crop';

export interface VillagerWish {
  readonly id: string;
  readonly kind: VillagerWishKind;
  readonly title: string;
  readonly objectiveText: string; // Always explicit human-readable text (resolves BUG-2)
  readonly targetId: string;
  readonly targetTx?: number;
  readonly targetTy?: number;
  readonly targetRadius?: number;
  readonly requiredCount: number;
  progress: number;
  readonly rewardEmbers: number;
  readonly rewardFriendship: number;
}

export interface PeddlerOffer {
  readonly giveResource: ResourceId;
  readonly giveAmount: number;
  readonly receiveResource: ResourceId;
  readonly receiveAmount: number;
  purchased: boolean;
}

export interface ActiveEmergentEvent {
  readonly id: EmergentEventId;
  readonly label: string;
  readonly description: string;
  readonly focusX: number;
  readonly focusY: number;
  readonly startedTick: number;
  readonly endsTick: number;
  readonly peddlerOffers?: readonly PeddlerOffer[];
}

export interface WildlifeOffering {
  readonly id: EntityId;
  readonly resourceId: WildlifeOfferingResourceId;
  readonly tx: number;
  readonly ty: number;
  readonly spawnedTick: number;
  remainingCharges: number;
}

export interface VillagerEntity {
  readonly id: EntityId;
  readonly archetypeId: VillagerArchetypeId | string;
  readonly name: string;
  readonly title: string;
  readonly visualVariant: number;
  readonly traits: readonly [TraitId, TraitId];
  readonly preferredJob: JobId;
  readonly favoriteGift: ResourceId;

  layer: WorldLayer;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  facingX: number;

  homeId: EntityId | null;
  jobId: JobId | null;
  workplaceId: EntityId | null;

  scheduleBlock: ScheduleBlock;
  taskKind: 'idle' | 'commute' | 'work' | 'socialize' | 'shelter' | 'patrol' | 'repair' | 'retreat';
  taskTargetX: number;
  taskTargetY: number;
  taskTimer: number;
  activePath: PathWaypoint[];
  pathIndex: number;
  pendingPath: PathHandle | null;
  reservedKey: number | null;
  indoors: boolean;
  wearingCloak: boolean;
  shelteredInCave: boolean;

  // Legacy mirrored scalars (synced from `needs` for smooth backward compatibility)
  warmth: number;
  rest: number;
  social: number;
  mood: VillagerMood;
  spookedTimer: number;

  // Rev 5.0 IAUS Utility AI, Moodlets, Episodic Memories, Rumors & Wishes
  needs: VillagerNeeds;
  currentAction: UtilityActionId;
  actionLabel: string;
  actionCommitUntilTick: number;
  carryingWaterBucket: boolean;
  moodlets: MoodletInstance[];
  memories: MemoryEntry[];
  rumors: RumorEntry[];
  activeWish: VillagerWish | null;

  playerFriendship: number;
  chattedToday: boolean;
  giftedToday: boolean;
  perkUnlocked: boolean;
  bonds: Record<EntityId, number>;
  activeFavor: CozyFavor | null;
  speechTopic: SpeechTopic | null;
  speechTimer: number;
}

export interface PendingVisitor {
  readonly id: EntityId;
  readonly archetypeId: string;
  readonly name: string;
  readonly title: string;
  readonly traits: readonly [TraitId, TraitId];
  readonly preferredJob: JobId;
  readonly favoriteGift: ResourceId;
  readonly arrivalDay: number;
}

export interface PetEntity {
  readonly id: EntityId;
  readonly petId: PetId;
  adopted: boolean;
  layer: WorldLayer;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  homeX: number;
  homeY: number;
  facingX: number;
  affection: number;
  pettedToday: boolean;
  treatedToday: boolean;
  behaviorState: 'nap' | 'roam' | 'follow' | 'alert' | 'perk';
  behaviorTimer: number;
  perkCooldown: number;
}

export interface EnemyEntity {
  readonly id: EntityId;
  readonly defId: EnemyId;
  layer: WorldLayer;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  facingX: number;
  facingY: number;
  hp: number;
  maxHp: number;
  speed: number;
  damage: number;
  flying: boolean;
  stealthed: boolean;
  shroudRadius: number;
  attackCooldown: number;
  slowTimer: number;
  slowFactor: number;
  stunTimer: number;
  summonTimer: number;
  hitFlash: number;
}

export interface ProjectileEntity {
  readonly id: EntityId;
  readonly kind: ProjectileKind;
  layer: WorldLayer;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  targetX: number;
  targetY: number;
  targetId: EntityId | null;
  speed: number;
  damage: number;
  splashRadius: number;
  homing: boolean;
  antiFogMultiplier: number;
  color: string;
}

export interface DropEntity {
  readonly id: EntityId;
  layer: WorldLayer;
  x: number;
  y: number;
  embers: number;
  timber: number;
  stone: number;
  witchstone: number;
  age: number;
}

export interface WeatherState {
  current: WeatherId;
  target: WeatherId;
  transitionProgress: number; // 0..1 smooth 15-30s crossfade
  pressureHpa: number; // 985..1030
  pressureTrend: -1 | 0 | 1;
  humidity: number; // 0..1
  temperatureC: number; // -2..22
  windAngle: number; // radians
  windSpeed: number; // 0..1
  windX: number;
  windZ: number;
  rainIntensity: number; // 0..1
  frostIntensity: number; // 0..1
  cloudCover: number; // 0..1
  tideHeight: number; // -0.35..+0.35 meters
  lightningFlash: number; // 0..1 rapid decay flash
  lightningCooldown: number;
  forecastNext: WeatherId;
  forecastHoursAway: number;
  overrideWeather: WeatherId | null;
}

export type WildlifeStateKind =
  | 'graze'
  | 'roam'
  | 'drink'
  | 'perch'
  | 'soar'
  | 'shelter'
  | 'emerge'
  | 'burrow'
  | 'leap'
  | 'curled'
  | 'forage_offering';

export interface WildlifeEntity {
  readonly id: EntityId;
  readonly kind: WildlifeId;
  readonly herdId: number;
  layer: WorldLayer;
  x: number;
  y: number;
  z: number; // Height above ground in meters (birds/bats/leaping fish)
  prevX: number;
  prevY: number;
  prevZ: number;
  vx: number;
  vy: number;
  state: WildlifeStateKind;
  stateTimer: number;
  homeX: number;
  homeY: number;
  tameLevel: number; // 0..3 individual trust/tame stage
  curledByFire?: boolean;
  targetOfferingId?: EntityId | null;
}

export interface FloraBloomEvent {
  readonly tx: number;
  readonly ty: number;
  readonly layer: WorldLayer;
  readonly kind: 'wildflower' | 'glowcap';
  readonly spawnedTick: number;
}

export interface WaveSpawnEntry {
  delay: number;
  enemyDefId: EnemyId;
  sectorIdx: number;
  spawnTileIdx: number;
}

export interface WaveForecastSector {
  readonly sectorIdx: number;
  readonly direction:
    | 'north'
    | 'northeast'
    | 'east'
    | 'southeast'
    | 'south'
    | 'southwest'
    | 'west'
    | 'northwest';
  readonly coastalX: number;
  readonly coastalY: number;
  readonly counts: Partial<Record<EnemyId, number>>;
}

export interface WaveForecast {
  readonly nightNumber: number;
  readonly moonModifier: MoonModifier;
  readonly totalEnemies: number;
  readonly hasBoss: boolean;
  readonly sectors: readonly WaveForecastSector[];
}

export interface ActiveBuffs {
  ciderDaysLeft: number;
  incenseNightsLeft: number;
  hearthOilNightsLeft: number;
  frostwardDaysLeft: number;
  deepheartShieldToday: boolean;
  petZoomies: boolean;
  festivalActiveTonight: boolean;
}

export interface OnboardingState {
  active: boolean;
  dismissed: boolean;
  step: OnboardingStepId;
  flags: {
    harvested: boolean;
    pettedBramble: boolean;
    placedBeacon: boolean;
    builtDefense: boolean;
    survivedNight: boolean;
    rescuedVillager: boolean;
  };
}

export interface OnboardingPointer {
  readonly wx: number;
  readonly wy: number;
  readonly labelKey: string;
  readonly layer?: WorldLayer;
}

export interface DawnSummary {
  readonly nightNumber: number;
  readonly survived: boolean;
  readonly monstersDefeated: number;
  readonly embersEarned: number;
  readonly timberBonus: number;
  readonly stoneBonus: number;
  readonly cropsMatured: number;
  readonly buildingsRepaired: number;
  readonly cozinessDelta: number;
  readonly reclaimedPct: number;
  readonly bossDefeated: boolean;
}

export interface LightEmitterSnapshot {
  readonly x: number;
  readonly y: number;
  readonly layer: WorldLayer;
  readonly radius: number;
  readonly color: string;
  readonly flicker: number;
  readonly kind:
    | 'cabin'
    | 'beacon'
    | 'spire'
    | 'cottage'
    | 'lamp'
    | 'shrine'
    | 'watch'
    | 'lighthouse'
    | 'crop'
    | 'cavern_lantern'
    | 'crystal'
    | 'portal'
    | 'bonfire'
    | 'lantern_arch'
    | 'fire';
}

export interface SimState {
  readonly saveVersion: 5;
  tick: number;
  nextEntityId: EntityId;
  readonly world: IWorldState;
  readonly chemistry: ChemistryGrid;
  readonly rngSim: SeededRng;
  readonly rngWeather: SeededRng;
  readonly rngEcology: SeededRng;

  day: number;
  phase: Phase;
  clockHour: number;
  phaseElapsed: number;
  dayDurationSeconds: number;
  duskDurationSeconds: number;
  paused: boolean;
  speed: SimSpeed;
  difficulty: DifficultyPreset;
  peacefulMode: boolean;
  moonModifier: MoonModifier;
  isLanternNight: boolean;
  sandboxRules: SandboxRules;

  activeLayer: WorldLayer;
  weather: WeatherState;
  discoveredPortalsCount: number;
  deepheartCleansed: boolean;

  activeEvent: ActiveEmergentEvent | null;
  lastEventEndDay: number;
  wildlifeTrust: Record<WildlifeId, number>;
  wildlifeOfferings: WildlifeOffering[];
  discoveredRumors: RumorEntry[];

  wallet: ResourceWallet;
  seeds: SeedWallet;
  selectedSeed: CropId;
  cabinBuildingId: EntityId;
  cabinWarmth: number;
  cabinMaxWarmth: number;
  cabinWardCooldown: number;
  sparkCooldown: number;
  cozinessScore: number;
  cozinessStars: number;
  reclamationTier: number;
  reclaimedPct: number;
  lighthouseLit: boolean;
  ferryPierRestored: boolean;

  buildings: Map<EntityId, BuildingEntity>;
  crops: Map<EntityId, CropEntity>;
  obstacles: Map<EntityId, ObstacleEntity>;
  shrines: Map<ShrineId, ShrineEntity>;
  villagers: Map<EntityId, VillagerEntity>;
  pendingVisitors: PendingVisitor[];
  pets: Map<PetId, PetEntity>;
  wildlife: Map<EntityId, WildlifeEntity>;
  floraBlooms: FloraBloomEvent[];
  enemies: Map<EntityId, EnemyEntity>;
  projectiles: Map<EntityId, ProjectileEntity>;
  drops: Map<EntityId, DropEntity>;

  waveForecast: WaveForecast | null;
  waveQueue: WaveSpawnEntry[];
  nightStats: {
    elapsed: number;
    monstersDefeated: number;
    embersCollected: number;
    bossDefeated: boolean;
    totalWaveMonsters: number;
  };
  buffs: ActiveBuffs;
  onboarding: OnboardingState;

  totalNightsSurvived: number;
  totalMonstersDefeated: number;
  trophyUnlocked: boolean;
  lastDawnSummary: DawnSummary | null;

  wardFieldDirty: boolean;
  flowFieldDirty: boolean;
  cozinessDirty: boolean;
  lightsDirty: boolean;
  cachedStaticLights: LightEmitterSnapshot[];
  cachedOnboardingPointer: OnboardingPointer | null;
  uiRevision: number;
}

export type SimStateV5 = SimState;
export type SimStateV4 = SimState;

/**
 * Reusable zero-allocation frame snapshot contract shared across
 * SimulationEngine -> GameRenderer3D -> SoundEngine -> MinimapRenderer.
 */
export interface WorldSnapshot {
  readonly tick: number;
  readonly day: number;
  readonly phase: Phase;
  readonly clockHour: number;
  readonly moonModifier: MoonModifier;
  readonly activeLayer: WorldLayer;
  readonly cabinWarmth: number;
  readonly warmthTier: WarmthTier;
  readonly lighthouseLit: boolean;
  readonly reclaimedPct: number;
  readonly terrainVersion: number;
  readonly waterVersion: number;
  readonly miasmaVersion: number;
  readonly seaFogVersion: number;
  readonly cavernVersion: number;
  readonly chemistryVersion: number;
  readonly grid: WorldGrid;
  readonly cavern: CavernGrid;
  readonly chemistry: ChemistryGrid;
  readonly sandboxRules: Readonly<SandboxRules>;
  readonly activeEvent: ActiveEmergentEvent | null;
  readonly wildlifeOfferings: readonly WildlifeOffering[];
  readonly discoveredRumors: readonly RumorEntry[];
  readonly portals: readonly CavePortal[];
  readonly waterfalls: readonly WaterfallAnchor[];
  readonly weather: Readonly<WeatherState>;
  readonly cabinCenterX: number;
  readonly cabinCenterY: number;
  readonly buildings: ReadonlyMap<EntityId, BuildingEntity>;
  readonly crops: ReadonlyMap<EntityId, CropEntity>;
  readonly obstacles: ReadonlyMap<EntityId, ObstacleEntity>;
  readonly shrines: ReadonlyMap<ShrineId, ShrineEntity>;
  readonly villagers: ReadonlyMap<EntityId, VillagerEntity>;
  readonly pets: ReadonlyMap<PetId, PetEntity>;
  readonly wildlife: ReadonlyMap<EntityId, WildlifeEntity>;
  readonly floraBlooms: readonly FloraBloomEvent[];
  readonly enemies: ReadonlyMap<EntityId, EnemyEntity>;
  readonly projectiles: ReadonlyMap<EntityId, ProjectileEntity>;
  readonly drops: ReadonlyMap<EntityId, DropEntity>;
  readonly waveForecast: WaveForecast | null;
  readonly onboardingPointer: OnboardingPointer | null;
  readonly lights: readonly LightEmitterSnapshot[];
}

export interface UiViewModel {
  readonly revision: number;
  readonly day: number;
  readonly phase: Phase;
  readonly clockHour: number;
  readonly paused: boolean;
  readonly speed: SimSpeed;
  readonly difficulty: DifficultyPreset;
  readonly peacefulMode: boolean;
  readonly moonModifier: MoonModifier;
  readonly isLanternNight: boolean;
  readonly sandboxRules: Readonly<SandboxRules>;
  readonly activeEvent: ActiveEmergentEvent | null;
  readonly activeFireCount: number;
  readonly frozenTileCount: number;
  readonly wildlifeTrust: Readonly<Record<WildlifeId, number>>;
  readonly discoveredRumors: readonly RumorEntry[];
  readonly activeLayer: WorldLayer;
  readonly weather: Readonly<WeatherState>;
  readonly portals: readonly CavePortal[];
  readonly discoveredPortalsCount: number;
  readonly wildlifeCount: number;
  readonly deepheartCleansed: boolean;
  readonly wallet: Readonly<ResourceWallet>;
  readonly seeds: Readonly<SeedWallet>;
  readonly selectedSeed: CropId;
  readonly cabinLevel: number;
  readonly cabinHp: number;
  readonly cabinMaxHp: number;
  readonly cabinWarmth: number;
  readonly warmthTier: WarmthTier;
  readonly sparkCooldownRatio: number;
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
  readonly jobCounts: Readonly<Record<JobId, number>>;
  readonly villagers: readonly VillagerEntity[];
  readonly pendingVisitors: readonly PendingVisitor[];
  readonly pets: readonly PetEntity[];
  readonly shrines: readonly ShrineEntity[];
  readonly buildings: readonly BuildingEntity[];
  readonly waveForecast: WaveForecast | null;
  readonly activeBoss: { readonly name: string; readonly hp: number; readonly maxHp: number } | null;
  readonly buffs: Readonly<ActiveBuffs>;
  readonly onboarding: Readonly<OnboardingState>;
  readonly lastDawnSummary: DawnSummary | null;
  readonly worldSeed: string;
  readonly mapSize: number;
}

export type PhaseTransitionSignal = 'none' | 'to_dusk' | 'to_night' | 'to_dawn';

export interface NewGameOptions {
  readonly seed: string;
  readonly mapSize: MapSizePreset;
  readonly difficulty: DifficultyPreset;
  readonly peacefulMode: boolean;
  readonly startPreset: StartPreset;
  readonly sandboxRules?: Partial<SandboxRules>;
}

export interface SimSystemBundle {
  // Living World, Time, Weather, Chemistry, Sandbox, Wildlife & Caverns
  stepTime(state: SimState, content: ContentRegistries, bus: SimulationEventBus, dt: number): PhaseTransitionSignal;
  onDayStart(state: SimState, content: ContentRegistries, bus: SimulationEventBus): void;
  resolveDawn(state: SimState, content: ContentRegistries, bus: SimulationEventBus, survived: boolean): DawnSummary;
  ringDuskBell(state: SimState, content: ContentRegistries, bus: SimulationEventBus): CommandResult;
  dismissDawnSummary(state: SimState, content: ContentRegistries, bus: SimulationEventBus): CommandResult;
  stepWeather2Hz(state: SimState, content: ContentRegistries, bus: SimulationEventBus, dtWeather: number): void;
  setWeatherOverride(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    weatherId: WeatherId | null,
  ): CommandResult;
  stepChemistry2Hz(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    spatialHash: SpatialHashGrid,
    dtChem: number,
  ): void;
  stepChemistry1Hz(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    spatialHash: SpatialHashGrid,
  ): void;
  igniteBrushfire(
    state: SimState,
    bus: SimulationEventBus,
    tx: number,
    ty: number,
    cause: 'lightning' | 'gale_spark' | 'test',
  ): boolean;
  douseFire(
    state: SimState,
    bus: SimulationEventBus,
    tx: number,
    ty: number,
    by: 'rain' | 'stream' | 'pip' | 'villager' | 'player' | 'burnout',
    villagerId?: EntityId,
  ): CommandResult;
  terraformTile(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    tool: TerraformToolId,
    tx: number,
    ty: number,
    groveKind?: GrovePlantKind,
  ): CommandResult;
  setSandboxRules(
    state: SimState,
    bus: SimulationEventBus,
    patch: Partial<SandboxRules>,
  ): CommandResult;
  leaveWildlifeOffering(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    tx: number,
    ty: number,
    resourceId: WildlifeOfferingResourceId,
  ): CommandResult;
  stepWildlife10Hz(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    dtWildlife: number,
    staggerSlot: number,
  ): void;
  stepFlora1Hz(state: SimState, content: ContentRegistries, bus: SimulationEventBus): void;
  spookWildlifeNear(
    state: SimState,
    bus: SimulationEventBus,
    wx: number,
    wy: number,
    radius: number,
    layer: WorldLayer,
  ): void;
  setActiveLayer(
    state: SimState,
    bus: SimulationEventBus,
    layer: WorldLayer,
    portalId?: number,
  ): CommandResult;
  discoverCavePortal(
    state: SimState,
    bus: SimulationEventBus,
    portalId: number,
  ): CommandResult;
  forageCavernNode(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    tx: number,
    ty: number,
  ): CommandResult;
  stepCavern1Hz(state: SimState, content: ContentRegistries, bus: SimulationEventBus): void;
  stepFog(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    dtFog: number,
    runDiffusionTick: boolean,
  ): void;

  // Town, Farming, Utility AI, Social Memory, Emergent Events, Pets & Combat
  computeOnboardingPointer(state: SimState, content: ContentRegistries): OnboardingPointer | null;
  tendTile(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    tx: number,
    ty: number,
    seedId?: CropId,
    layer?: WorldLayer,
  ): CommandResult;
  clearObstacle(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    tx: number,
    ty: number,
    layer?: WorldLayer,
  ): CommandResult;
  buySeed(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    cropId: CropId,
    count: number,
  ): CommandResult;
  stepFarmingDaily(state: SimState, content: ContentRegistries, bus: SimulationEventBus): number;
  placeBuilding(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    defId: BuildingId,
    tx: number,
    ty: number,
    layer?: WorldLayer,
  ): CommandResult;
  upgradeBuilding(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    entityId: EntityId,
  ): CommandResult;
  repairBuilding(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    entityId: EntityId,
    freeByTinker?: boolean,
  ): CommandResult;
  salvageBuilding(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    entityId: EntityId,
  ): CommandResult;
  setTowerTargeting(
    state: SimState,
    bus: SimulationEventBus,
    entityId: EntityId,
    targeting: TowerTargeting,
  ): CommandResult;
  stepBuildingAutoRepair(state: SimState, content: ContentRegistries, bus: SimulationEventBus, dt: number): number;
  stepEconomy1Hz(state: SimState, content: ContentRegistries, bus: SimulationEventBus): void;
  stokeHearth(state: SimState, content: ContentRegistries, bus: SimulationEventBus): CommandResult;
  upgradeCabin(state: SimState, content: ContentRegistries, bus: SimulationEventBus): CommandResult;
  craftRecipe(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    recipeId: RecipeId,
  ): CommandResult;
  useCraftedItem(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    recipeId: RecipeId,
    targetVillagerId?: EntityId,
  ): CommandResult;
  stepVillagers(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    dt: number,
    staggerSlot: number,
    spatialHash?: SpatialHashGrid,
  ): void;
  stepUtilityAi(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    spatialHash: SpatialHashGrid,
    dt: number,
    staggerSlot: number,
  ): void;
  stepSocialMemory1Hz(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    spatialHash: SpatialHashGrid,
  ): void;
  grantMoodlet(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    villager: VillagerEntity,
    moodletId: MoodletId,
  ): void;
  learnRumorFromVillager(
    state: SimState,
    bus: SimulationEventBus,
    villagerId: EntityId,
    rumorId?: string,
  ): CommandResult;
  checkVillagerWishes(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
  ): void;
  stepEmergentEvents1Hz(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
  ): void;
  acceptPeddlerOffer(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    offerIndex: number,
  ): CommandResult;
  setActiveEventDebug(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    eventId: EmergentEventId | null,
  ): CommandResult;
  welcomeVisitor(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    visitorId: EntityId,
  ): CommandResult;
  assignVillagerJob(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    villagerId: EntityId,
    jobId: JobId | null,
    workplaceId?: EntityId,
  ): CommandResult;
  assignVillagerHome(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    villagerId: EntityId,
    homeId: EntityId | null,
  ): CommandResult;
  stepSchedules(state: SimState, content: ContentRegistries, bus: SimulationEventBus): void;
  stepRelationships1Hz(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    spatialHash: SpatialHashGrid,
  ): void;
  chatVillager(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    villagerId: EntityId,
  ): CommandResult;
  giftVillager(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    villagerId: EntityId,
    resourceId: ResourceId,
  ): CommandResult;
  completeFavor(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    villagerId: EntityId,
  ): CommandResult;
  stepPets(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    spatialHash: SpatialHashGrid,
    dt: number,
  ): void;
  petCompanion(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    petId: PetId,
  ): CommandResult;
  treatCompanion(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    petId: PetId,
    resourceId: ResourceId,
  ): CommandResult;
  adoptPet(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    petId: PetId,
  ): CommandResult;
  stepOnboarding(state: SimState, bus: SimulationEventBus): void;
  skipOnboarding(state: SimState, bus: SimulationEventBus): CommandResult;
  restartOnboarding(state: SimState, bus: SimulationEventBus): CommandResult;
  stepProgression1Hz(state: SimState, content: ContentRegistries, bus: SimulationEventBus): void;
  cleanseShrine(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    shrineId: ShrineId,
  ): CommandResult;
  useShrineBlessing(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    shrineId: ShrineId,
  ): CommandResult;
  lightGrandLighthouse(state: SimState, content: ContentRegistries, bus: SimulationEventBus): CommandResult;
  buildWaveForecast(state: SimState, content: ContentRegistries, bus: SimulationEventBus): WaveForecast;
  startNightWave(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    forcedModifier?: MoonModifier,
  ): void;
  stepCombat(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    spatialHash: SpatialHashGrid,
    dt: number,
  ): void;
  castHearthSpark(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    wx: number,
    wy: number,
  ): CommandResult;
  collectDropsNear(
    state: SimState,
    bus: SimulationEventBus,
    wx: number,
    wy: number,
    radius: number,
  ): CommandResult;
}
