import {
  BIOME_IDS,
  BUILDING_IDS,
  CROP_IDS,
  EMERGENT_EVENT_IDS,
  ENEMY_IDS,
  JOB_IDS,
  MOODLET_IDS,
  OBSTACLE_KINDS,
  ONBOARDING_STEP_IDS,
  PET_IDS,
  RESOURCE_IDS,
  RUMOR_KINDS,
  SANDBOX_FRONTIER_MODES,
  SANDBOX_TIME_FLOWS,
  SANDBOX_WEATHER_INTENSITIES,
  SANDBOX_WILDLIFE_ABUNDANCES,
  SHRINE_IDS,
  TRAIT_IDS,
  UTILITY_ACTION_IDS,
  WEATHER_IDS,
  WILDLIFE_IDS,
  WILDLIFE_OFFERING_RESOURCES,
  type BiomeId,
  type BuildingId,
  type CropId,
  type DifficultyPreset,
  type EnemyId,
  type EntityId,
  type JobId,
  type MoonModifier,
  type ObstacleKind,
  type PetId,
  type Phase,
  type ProjectileKind,
  type ResourceId,
  type SandboxRules,
  type ScheduleBlock,
  type ShrineId,
  type SimSpeed,
  type SpeechTopic,
  type TowerTargeting,
  type TraitId,
  type UtilityActionId,
  type VillagerMood,
  type WildlifeId,
  type WorldLayer,
} from '../core/types.ts';
import type {
  ActiveBuffs,
  ActiveEmergentEvent,
  CozyFavor,
  DawnSummary,
  FloraBloomEvent,
  MemoryEntry,
  MoodletInstance,
  OnboardingState,
  PendingVisitor,
  RumorEntry,
  SimState,
  VillagerNeeds,
  VillagerWish,
  WaveForecast,
  WaveSpawnEntry,
  WeatherState,
  WildlifeOffering,
  WildlifeStateKind,
} from '../sim/types.ts';

// ─── Canonical Storage & Portable Save Code Constants ────────────────────────
export const SAVE_VERSION = 5 as const;

export const SAVE_KEY_V5 = 'hollow_hearth_save_v5';
export const SAVE_BACKUP_KEY_V5 = 'hollow_hearth_save_v5_backup';
export const SAVE_KEY_V4 = 'hollow_hearth_save_v4';
export const SAVE_BACKUP_KEY_V4 = 'hollow_hearth_save_v4_backup';
export const SAVE_KEY_V3 = 'hollow_hearth_save_v3';
export const SAVE_BACKUP_KEY_V3 = 'hollow_hearth_save_v3_backup';
export const LEGACY_SAVE_KEY_V2 = 'hollow_hearth_save_v2';
export const LEGACY_SAVE_KEY_V1 = 'hollow_hearth_save_v1';
export const LEGACY_BACKUP_KEY = 'hollow_hearth_legacy_backup';

export const HH5_COMPRESSED_PREFIX = 'HH5.';
export const HH5_UNCOMPRESSED_PREFIX = 'HH5U.';
export const HH4_COMPRESSED_PREFIX = 'HH4.';
export const HH4_UNCOMPRESSED_PREFIX = 'HH4U.';
export const HH3_COMPRESSED_PREFIX = 'HH3.';
export const HH3_UNCOMPRESSED_PREFIX = 'HH3U.';
export const HH2_CODE_PREFIX = 'HH2:';
export const HH2_DOT_PREFIX = 'HH2.';
export const HH1_CODE_PREFIX = 'HH1:';
export const HH1_DOT_PREFIX = 'HH1.';

// Legacy v1 (9x11) and v2 (19x15) geometry constants (self-contained, zero legacy imports)
export const LEGACY_V1_COLS = 9;
export const LEGACY_V1_ROWS = 11;
export const LEGACY_V1_OFFSET_COL = 5;
export const LEGACY_V1_OFFSET_ROW = 2;

export const LEGACY_V2_COLS = 19;
export const LEGACY_V2_ROWS = 15;
export const LEGACY_V2_CABIN_CENTER_COL = 9;
export const LEGACY_V2_CABIN_CENTER_ROW = 7;

export const LEGACY_MAX_CABIN_LEVEL = 4;
export const LEGACY_MAX_STRUCTURE_LEVEL = 3;

// ─── Self-Contained Legacy v1 & v2 Shapes ────────────────────────────────────
export type LegacyPhase = 'day' | 'night' | 'dawn_summary';
export type LegacyCropType = 'pumpkin' | 'wispberry' | 'boneturnip' | 'moonbloom';
export type LegacyStructureType =
  | 'candle'
  | 'pumpkin_cannon'
  | 'bramble_snare'
  | 'lantern_spire'
  | 'salt_bell'
  | 'fence'
  | 'torch'
  | 'scarecrow';
export type LegacyObstacleType = 'wood' | 'stone' | 'bramble';
export type LegacyTileKind = 'forest' | 'gate' | 'cabin' | 'clearing' | 'porch_path';
export type LegacyTileBiome =
  | 'homestead'
  | 'meadow'
  | 'fertile_glade'
  | 'deep_woods'
  | 'forest_edge';
export type LegacyLandmarkType =
  | 'wishing_well'
  | 'waystone'
  | 'berry_thicket'
  | 'hollow_stump';
export type LegacyTowerTargeting = 'closest' | 'strongest' | 'fastest';
export type LegacyNightModifier = 'none' | 'harvest_moon' | 'blood_moon';
export type LegacyOnboardingStep =
  | 'harvest_crop'
  | 'plant_and_water'
  | 'clear_obstacle'
  | 'pet_cat'
  | 'build_tower'
  | 'start_night'
  | 'cast_spark'
  | 'day2_expand'
  | 'complete';
export type LegacyMonsterType = 'imp' | 'bat' | 'mimic' | 'wisp' | 'hound' | 'stag_boss';
export type LegacyProjectileKind = 'candle' | 'cannon' | 'lantern' | 'spark' | 'cabin_ward';

export interface LegacyObstacle {
  type: LegacyObstacleType;
  hp: number;
  maxHp: number;
}

export interface LegacyCrop {
  type: LegacyCropType;
  growth: number;
  maxGrowth: number;
  watered: boolean;
  wateredBonus: boolean;
}

export interface LegacyV1Structure {
  id: number;
  type: LegacyStructureType;
  level: number;
  hp: number;
  maxHp: number;
  cooldown: number;
  lastAngle: number;
  pulseTimer: number;
}

export interface LegacyV2Structure extends LegacyV1Structure {
  targeting: LegacyTowerTargeting;
}

export interface LegacyLandmark {
  type: LegacyLandmarkType;
  restored: boolean;
  usedToday: boolean;
  pulseTimer: number;
}

export interface LegacyV1Tile {
  col: number;
  row: number;
  kind: LegacyTileKind;
  tilled: boolean;
  obstacle: LegacyObstacle | null;
  crop: LegacyCrop | null;
  structure: LegacyV1Structure | null;
  decorVariant: number;
}

export interface LegacyV2Tile {
  col: number;
  row: number;
  kind: LegacyTileKind;
  biome: LegacyTileBiome;
  tilled: boolean;
  obstacle: LegacyObstacle | null;
  crop: LegacyCrop | null;
  structure: LegacyV2Structure | null;
  landmark: LegacyLandmark | null;
  decorVariant: number;
}

export interface LegacyMonster {
  id: number;
  type: LegacyMonsterType;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  speed: number;
  damage: number;
  flying: boolean;
  attackCooldown: number;
  slowTimer: number;
  slowAmount: number;
  stunTimer: number;
  summonTimer: number;
  hitFlash: number;
  facingX: number;
  facingY: number;
}

export interface LegacyProjectile {
  id: number;
  kind: LegacyProjectileKind;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  targetId: number | null;
  speed: number;
  damage: number;
  splashRadius: number;
  homing: boolean;
  antiWispMultiplier: number;
  color: string;
}

export interface LegacyDrop {
  id: number;
  x: number;
  y: number;
  embers: number;
  wood: number;
  stone: number;
  age: number;
}

export interface LegacyWaveEntry {
  delay: number;
  type: LegacyMonsterType;
  gateIndex: number;
}

export interface LegacyDawnSummary {
  nightNumber: number;
  survived: boolean;
  monstersDefeated: number;
  embersEarned: number;
  woodBonus: number;
  stoneBonus: number;
  emberLoss: number;
  cropsMatured: number;
  bossDefeated: boolean;
}

export interface LegacyOnboardingState {
  active: boolean;
  step: LegacyOnboardingStep;
  dismissed: boolean;
  completedFlags: {
    harvested: boolean;
    planted: boolean;
    watered: boolean;
    clearedObstacle: boolean;
    pettedCat: boolean;
    builtTower: boolean;
    startedNight: boolean;
    castSpark: boolean;
    day2Explored: boolean;
  };
}

export interface LegacyBaseState {
  rngState: number;
  nextEntityId: number;
  day: number;
  phase: LegacyPhase;
  dayTimeLeft: number;
  dayDuration: number;
  dayPaused: boolean;
  nightSpeed: 1 | 2;
  selectedSeed: LegacyCropType;
  resources: { wood: number; stone: number; embers: number };
  inventory: { pumpkins: number; ghostberries: number; boneturnips: number; moonblooms: number };
  seeds: { pumpkin: number; wispberry: number; boneturnip: number; moonbloom: number };
  energy: number;
  maxEnergy: number;
  cabin: {
    level: number;
    hp: number;
    maxHp: number;
    warmth: number;
    maxWarmth: number;
    wardCooldown: number;
  };
  cat: {
    x: number;
    y: number;
    homeX: number;
    homeY: number;
    pettedToday: boolean;
    moodTimer: number;
    attackCooldown: number;
    facingX: number;
  };
  buffs: {
    ciderBuff: boolean;
    catZoomies: boolean;
    incenseBuff: boolean;
  };
  monsters: LegacyMonster[];
  projectiles: LegacyProjectile[];
  drops: LegacyDrop[];
  waveQueue: LegacyWaveEntry[];
  nightStats: {
    elapsed: number;
    monstersDefeated: number;
    embersCollected: number;
    bossDefeated: boolean;
    totalWaveMonsters: number;
  };
  sparkCooldown: number;
  totalNightsSurvived: number;
  totalMonstersDefeated: number;
  trophyUnlocked: boolean;
  lastDawnSummary: LegacyDawnSummary | null;
}

export interface LegacyV1State extends LegacyBaseState {
  version: 1;
  tiles: LegacyV1Tile[][];
}

export interface LegacyV2State extends LegacyBaseState {
  version: 2;
  gridVersion: number;
  nightPaused: boolean;
  nightModifier: LegacyNightModifier;
  onboarding: LegacyOnboardingState;
  tiles: LegacyV2Tile[][];
}

// ─── Frozen Rev 3.0 & Rev 4.0 Save Payload Shapes ────────────────────────────
export type TileDeltaRecord = [idx: number, flags: number];
export type AddedObstacleRecord = [tx: number, ty: number, kind: ObstacleKind, hp: number];
export type PartialFogRecord = [idx: number, value1000: number];

/**
 * Sparse surface terrain override emitted for auto-terraced tiles (e.g. v3 -> v4 migration).
 */
export type SurfaceTerrainOverrideRecord = [
  idx: number,
  terrainId: number,
  elevation100: number,
  slope1000: number,
];

/**
 * Sparse Rev 5.0 live terraforming delta record:
 * `[idx, terrainId, elevation100, slope1000, waterDepth100, canopyDensity]`.
 */
export type TerraformDeltaRecord = [
  idx: number,
  terrainId: number,
  elevation100: number,
  slope1000: number,
  waterDepth100: number,
  canopyDensity: number,
];

export interface SerializedBuffsV3 {
  ciderDaysLeft: number;
  incenseNightsLeft: number;
  hearthOilNightsLeft: number;
  petZoomies: boolean;
  festivalActiveTonight: boolean;
}

export interface SerializedBuilding {
  id: EntityId;
  defId: BuildingId;
  tx: number;
  ty: number;
  level: number;
  hp: number;
  maxHp: number;
  ruined: boolean;
  constructionProgress: number;
  overbright: boolean;
  cooldown: number;
  lastAngle: number;
  pulseTimer: number;
  targeting: TowerTargeting;
  assignedVillagerIds: EntityId[];
}

export interface SerializedCrop {
  id: EntityId;
  cropId: CropId;
  tx: number;
  ty: number;
  growth: number;
  wateredToday: boolean;
  wateredBonus: boolean;
  perennialCooldown: number;
}

export interface SerializedShrine {
  id: EntityId;
  shrineId: ShrineId;
  biomeId: BiomeId;
  tx: number;
  ty: number;
  discovered: boolean;
  cleansed: boolean;
  usedToday: boolean;
  pulseTimer: number;
}

export interface SerializedVillager {
  id: EntityId;
  archetypeId: string;
  name: string;
  title: string;
  visualVariant: number;
  traits: [TraitId, TraitId];
  preferredJob: JobId;
  favoriteGift: ResourceId;
  x: number;
  y: number;
  facingX: number;
  homeId: EntityId | null;
  jobId: JobId | null;
  workplaceId: EntityId | null;
  scheduleBlock: ScheduleBlock;
  taskKind:
    | 'idle'
    | 'commute'
    | 'work'
    | 'socialize'
    | 'shelter'
    | 'patrol'
    | 'repair'
    | 'retreat';
  taskTargetX: number;
  taskTargetY: number;
  taskTimer: number;
  indoors: boolean;
  warmth: number;
  rest: number;
  social: number;
  mood: VillagerMood;
  spookedTimer: number;
  playerFriendship: number;
  chattedToday: boolean;
  giftedToday: boolean;
  perkUnlocked: boolean;
  bonds: Record<string, number>;
  activeFavor: CozyFavor | null;
  speechTopic: SpeechTopic | null;
  speechTimer: number;
}

export interface SerializedPet {
  id: EntityId;
  petId: PetId;
  adopted: boolean;
  x: number;
  y: number;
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

export interface SerializedEnemy {
  id: EntityId;
  defId: EnemyId;
  x: number;
  y: number;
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

export interface SerializedProjectile {
  id: EntityId;
  kind: ProjectileKind;
  x: number;
  y: number;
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

export interface SerializedDrop {
  id: EntityId;
  x: number;
  y: number;
  embers: number;
  timber: number;
  stone: number;
  witchstone: number;
  age: number;
}

export interface SavePayloadV3 {
  version: 3;
  worldConfig: {
    seed: string;
    width: number;
    height: number;
    generatorVersion: 3;
  };
  rngSimState: [number, number, number, number];
  tick: number;
  nextEntityId: EntityId;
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
  wallet: Partial<Record<ResourceId, number>>;
  seeds: Partial<Record<CropId, number>>;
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
  buffs: SerializedBuffsV3;
  onboarding: OnboardingState;
  stats: {
    totalNightsSurvived: number;
    totalMonstersDefeated: number;
    trophyUnlocked: boolean;
  };
  nightStats: SimState['nightStats'];
  lastDawnSummary: DawnSummary | null;
  waveForecast: WaveForecast | null;

  // Compact world deltas
  reclaimedRle: string;
  partialMiasma?: PartialFogRecord[];
  seaFogDeltas?: PartialFogRecord[];
  tileFlagDeltas: TileDeltaRecord[];
  clearedObstacleTiles: number[];
  addedObstacles: AddedObstacleRecord[];

  // Structured entities
  buildings: SerializedBuilding[];
  crops: SerializedCrop[];
  shrines: SerializedShrine[];
  villagers: SerializedVillager[];
  pendingVisitors: PendingVisitor[];
  pets: SerializedPet[];
  enemies: SerializedEnemy[];
  projectiles: SerializedProjectile[];
  drops: SerializedDrop[];
  waveQueue: WaveSpawnEntry[];
}

// ─── Frozen Rev 4.0 Multi-Layer Living Island Save Payload ───────────────────
export interface SerializedBuildingV4 extends SerializedBuilding {
  layer: WorldLayer;
  crystalLensInstalled?: boolean;
}

export interface SerializedCropV4 extends SerializedCrop {
  layer: WorldLayer;
}

export interface SerializedShrineV4 extends SerializedShrine {
  layer: WorldLayer;
}

export interface SerializedVillagerV4 extends SerializedVillager {
  layer: WorldLayer;
  wearingCloak: boolean;
  shelteredInCave: boolean;
}

export interface SerializedPetV4 extends SerializedPet {
  layer: WorldLayer;
}

export interface SerializedEnemyV4 extends SerializedEnemy {
  layer: WorldLayer;
}

export interface SerializedProjectileV4 extends SerializedProjectile {
  layer: WorldLayer;
}

export interface SerializedDropV4 extends SerializedDrop {
  layer: WorldLayer;
}

export interface SerializedWildlifeV4 {
  id: EntityId;
  kind: WildlifeId;
  herdId: number;
  layer: WorldLayer;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  state: WildlifeStateKind;
  stateTimer: number;
  homeX: number;
  homeY: number;
}

export interface SerializedCavernDelta {
  tileFlagDeltas: TileDeltaRecord[];
  clearedObstacleTiles: number[];
  addedObstacles: AddedObstacleRecord[];
  lightDeltas?: PartialFogRecord[];
}

export interface SavePayloadV4 {
  version: 4;
  worldConfig: {
    seed: string;
    width: number;
    height: number;
    generatorVersion: 4;
  };
  rngSimState: [number, number, number, number];
  rngWeatherState: [number, number, number, number];
  rngEcologyState: [number, number, number, number];

  tick: number;
  nextEntityId: EntityId;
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

  // Rev 4.0 Living-World State
  activeLayer: WorldLayer;
  weather: WeatherState;
  frostwardDaysRemaining: number;
  discoveredPortalIds: number[];
  deepheartCleansed: boolean;

  wallet: Partial<Record<ResourceId, number>>;
  seeds: Partial<Record<CropId, number>>;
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
  buffs: ActiveBuffs;
  onboarding: OnboardingState;
  stats: {
    totalNightsSurvived: number;
    totalMonstersDefeated: number;
    trophyUnlocked: boolean;
  };
  nightStats: SimState['nightStats'];
  lastDawnSummary: DawnSummary | null;
  waveForecast: WaveForecast | null;

  // Surface world deltas
  reclaimedRle: string;
  partialMiasma?: PartialFogRecord[];
  seaFogDeltas?: PartialFogRecord[];
  wetnessRle?: string;
  wetnessDeltas?: PartialFogRecord[];
  tileFlagDeltas: TileDeltaRecord[];
  clearedObstacleTiles: number[];
  addedObstacles: AddedObstacleRecord[];
  surfaceTerrainOverrides?: SurfaceTerrainOverrideRecord[];

  // Subterranean cavern delta (Layer 1)
  cavernDelta: SerializedCavernDelta;

  // Layer-aware structured entities
  buildings: SerializedBuildingV4[];
  crops: SerializedCropV4[];
  shrines: SerializedShrineV4[];
  villagers: SerializedVillagerV4[];
  pendingVisitors: PendingVisitor[];
  pets: SerializedPetV4[];
  wildlife: SerializedWildlifeV4[];
  floraBlooms: FloraBloomEvent[];
  enemies: SerializedEnemyV4[];
  projectiles: SerializedProjectileV4[];
  drops: SerializedDropV4[];
  waveQueue: WaveSpawnEntry[];
}

// ─── Rev 5.0 Systemic Sandbox, Chemistry & Emergent Life-Sim Save Payload ───
export interface SerializedChemistryV5 {
  ashRle?: string; // 0..1000
  fertilityRle?: string; // 0..1500
  fertilityDeltas?: PartialFogRecord[]; // sparse [idx, val1000] (0..1500) deltas from baseline
  iceRle?: string; // 0..255
  iceMaskRle?: string; // 0..255 (exact frozen walkability hysteresis mask)
  fireRle?: string; // 0..255
  heatRle?: string; // 0..1000
  frostRle?: string; // 0..1000
  aromaRle?: string; // 0..1000
  soundRle?: string; // 0..1000
}

export interface SerializedVillagerV5 extends SerializedVillagerV4 {
  needs: VillagerNeeds;
  currentAction: UtilityActionId;
  actionLabel: string;
  actionCommitUntilTick: number;
  carryingWaterBucket: boolean;
  moodlets: MoodletInstance[];
  memories: MemoryEntry[];
  rumors: RumorEntry[];
  activeWish: VillagerWish | null;
}

export interface SerializedWildlifeV5 extends SerializedWildlifeV4 {
  tameLevel: number;
  curledByFire?: boolean;
  targetOfferingId?: EntityId | null;
}

export interface SavePayloadV5
  extends Omit<SavePayloadV4, 'version' | 'worldConfig' | 'villagers' | 'wildlife'> {
  version: 5;
  worldConfig: {
    seed: string;
    width: number;
    height: number;
    generatorVersion: 4 | 5;
  };

  // Rev 5.0 Sandbox, World Chemistry, Social & Emergent Event State
  sandboxRules: SandboxRules;
  chemistry?: SerializedChemistryV5;
  terraformDeltas?: TerraformDeltaRecord[];
  wildlifeTrust: Partial<Record<WildlifeId, number>>;
  wildlifeOfferings: WildlifeOffering[];
  discoveredRumors: RumorEntry[];
  activeEvent: ActiveEmergentEvent | null;
  lastEventEndDay: number;

  villagers: SerializedVillagerV5[];
  wildlife: SerializedWildlifeV5[];
}

// ─── Primitive Type Guards ───────────────────────────────────────────────────
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNum(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNonNegNum(value: unknown): value is number {
  return isFiniteNum(value) && value >= 0;
}

function isPosNum(value: unknown): value is number {
  return isFiniteNum(value) && value > 0;
}

function isInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value);
}

function isNonNegInt(value: unknown): value is number {
  return isInt(value) && value >= 0;
}

function isPosInt(value: unknown): value is number {
  return isInt(value) && value >= 1;
}

function isBool(value: unknown): value is boolean {
  return typeof value === 'boolean';
}

function isWorldLayer(value: unknown): value is WorldLayer {
  return value === 0 || value === 1;
}

function isRngTuple(value: unknown): value is [number, number, number, number] {
  if (!Array.isArray(value) || value.length !== 4) return false;
  for (let i = 0; i < 4; i++) {
    if (!isInt(value[i])) return false;
  }
  return true;
}

// ─── Legacy Validation Enum Sets ─────────────────────────────────────────────
const LEGACY_PHASES = new Set<string>(['day', 'night', 'dawn_summary']);
const LEGACY_CROPS = new Set<string>(['pumpkin', 'wispberry', 'boneturnip', 'moonbloom']);
const LEGACY_STRUCTURES = new Set<string>([
  'candle',
  'pumpkin_cannon',
  'bramble_snare',
  'lantern_spire',
  'salt_bell',
  'fence',
  'torch',
  'scarecrow',
]);
const LEGACY_OBSTACLES = new Set<string>(['wood', 'stone', 'bramble']);
const LEGACY_TILE_KINDS = new Set<string>(['forest', 'gate', 'cabin', 'clearing', 'porch_path']);
const LEGACY_BIOMES = new Set<string>([
  'homestead',
  'meadow',
  'fertile_glade',
  'deep_woods',
  'forest_edge',
]);
const LEGACY_LANDMARKS = new Set<string>([
  'wishing_well',
  'waystone',
  'berry_thicket',
  'hollow_stump',
]);
const LEGACY_TARGETING = new Set<string>(['closest', 'strongest', 'fastest']);
const LEGACY_NIGHT_MODIFIERS = new Set<string>(['none', 'harvest_moon', 'blood_moon']);
const LEGACY_ONBOARDING_STEPS = new Set<string>([
  'harvest_crop',
  'plant_and_water',
  'clear_obstacle',
  'pet_cat',
  'build_tower',
  'start_night',
  'cast_spark',
  'day2_expand',
  'complete',
]);
const LEGACY_MONSTERS = new Set<string>(['imp', 'bat', 'mimic', 'wisp', 'hound', 'stag_boss']);
const LEGACY_PROJECTILE_KINDS = new Set<string>([
  'candle',
  'cannon',
  'lantern',
  'spark',
  'cabin_ward',
]);

// ─── Rev 3.0 / Rev 4.0 / Rev 5.0 Validation Enum Sets ────────────────────────
const PHASES = new Set<string>(['day', 'dusk', 'night', 'dawn_summary']);
const DIFFICULTIES = new Set<string>(['cozy_breeze', 'standard_hearth', 'spooky_challenge']);
const MOON_MODIFIERS = new Set<string>([
  'none',
  'harvest_moon',
  'sea_squall',
  'blood_moon',
  'all_hallows',
  'peaceful_autumn',
]);
const TARGETING_MODES = new Set<string>(['closest', 'strongest', 'fastest', 'fogborn']);
const BIOMES = new Set<string>(BIOME_IDS);
const BUILDINGS = new Set<string>(BUILDING_IDS);
const CROPS = new Set<string>(CROP_IDS);
const ENEMIES = new Set<string>(ENEMY_IDS);
const JOBS = new Set<string>(JOB_IDS);
const OBSTACLES = new Set<string>(OBSTACLE_KINDS);
const ONBOARDING_STEPS = new Set<string>(ONBOARDING_STEP_IDS);
const PETS = new Set<string>(PET_IDS);
const RESOURCES = new Set<string>(RESOURCE_IDS);
const SHRINES = new Set<string>(SHRINE_IDS);
const TRAITS = new Set<string>(TRAIT_IDS);
const WEATHERS = new Set<string>(WEATHER_IDS);
const WILDLIFE_KINDS = new Set<string>(WILDLIFE_IDS);
const WILDLIFE_OFFERING_RES = new Set<string>(WILDLIFE_OFFERING_RESOURCES);
const MOODLET_SET = new Set<string>(MOODLET_IDS);
const EMERGENT_EVENT_SET = new Set<string>(EMERGENT_EVENT_IDS);
const UTILITY_ACTION_SET = new Set<string>(UTILITY_ACTION_IDS);
const RUMOR_KIND_SET = new Set<string>(RUMOR_KINDS);
const SANDBOX_WEATHER_SET = new Set<string>(SANDBOX_WEATHER_INTENSITIES);
const SANDBOX_WILDLIFE_SET = new Set<string>(SANDBOX_WILDLIFE_ABUNDANCES);
const SANDBOX_FRONTIER_SET = new Set<string>(SANDBOX_FRONTIER_MODES);
const SANDBOX_TIME_SET = new Set<string>(SANDBOX_TIME_FLOWS);

const MEMORY_KINDS = new Set<string>([
  'fought_fire',
  'storm_huddle',
  'shared_bonfire',
  'received_gift',
  'discovered_spot',
  'wish_granted',
]);
const WISH_KINDS = new Set<string>([
  'place_near_landmark',
  'place_in_biome',
  'terraform_landscape',
  'place_building',
  'gift_item',
  'harvest_crop',
]);
const WILDLIFE_STATES_V4 = new Set<string>([
  'graze',
  'roam',
  'drink',
  'perch',
  'soar',
  'shelter',
  'emerge',
  'burrow',
  'leap',
]);
const WILDLIFE_STATES_V5 = new Set<string>([
  ...WILDLIFE_STATES_V4,
  'curled',
  'forage_offering',
]);
const FLORA_BLOOM_KINDS = new Set<string>(['wildflower', 'glowcap']);
const PROJECTILE_KINDS = new Set<string>([
  'candle',
  'cannon',
  'lantern',
  'spark',
  'cabin_ward',
  'brine_boulder',
]);
const SCHEDULE_BLOCKS = new Set<string>([
  'dawn_wake',
  'morning_shift',
  'midday_social',
  'afternoon_shift',
  'dusk_ritual',
  'night_shelter',
  'night_patrol',
  'watch_sleep',
]);
const TASK_KINDS = new Set<string>([
  'idle',
  'commute',
  'work',
  'socialize',
  'shelter',
  'patrol',
  'repair',
  'retreat',
]);
const MOODS = new Set<string>(['radiant', 'cozy', 'content', 'tired', 'spooked']);
const SPEECH_TOPICS = new Set<string>([
  'cider',
  'gourd',
  'ghost',
  'music',
  'bond_up',
  'grumble',
  'pet',
  'work',
]);
const PET_BEHAVIORS = new Set<string>(['nap', 'roam', 'follow', 'alert', 'perk']);
const FAVOR_KINDS = new Set<string>([
  'harvest_crop',
  'place_building',
  'gift_item',
  'pet_companion',
]);
const DIRECTIONS = new Set<string>([
  'north',
  'northeast',
  'east',
  'southeast',
  'south',
  'southwest',
  'west',
  'northwest',
]);

// ─── RLE Bitset, Quantized Float & Byte Codecs ───────────────────────────────
/**
 * Encodes the reclaimed territory bitset (`miasma[i] < threshold`) into a compact
 * alternating run-length string: `"<initialBit>;<run0>,<run1>,..."`.
 */
export function encodeReclaimedRle(miasma: Float32Array, threshold = 0.35): string {
  const len = miasma.length;
  if (len === 0) return '';
  let currentBit = miasma[0] < threshold ? 1 : 0;
  const firstBit = currentBit;
  const runs: number[] = [];
  let runLen = 1;
  for (let i = 1; i < len; i++) {
    const bit = miasma[i] < threshold ? 1 : 0;
    if (bit === currentBit) {
      runLen++;
    } else {
      runs.push(runLen);
      currentBit = bit;
      runLen = 1;
    }
  }
  runs.push(runLen);
  return `${firstBit};${runs.join(',')}`;
}

export function decodeReclaimedRle(rle: string, expectedLen: number): Uint8Array | null {
  if (typeof rle !== 'string' || !isNonNegInt(expectedLen)) return null;
  if (expectedLen === 0) return rle === '' ? new Uint8Array(0) : null;
  if (rle.length < 3 || (rle[0] !== '0' && rle[0] !== '1') || rle[1] !== ';') {
    return null;
  }

  const out = new Uint8Array(expectedLen);
  let bit = rle[0] === '1' ? 1 : 0;
  let cursor = 0;
  let i = 2;
  const n = rle.length;

  while (i < n) {
    let runLen = 0;
    let digits = 0;
    while (i < n) {
      const ch = rle.charCodeAt(i);
      if (ch === 44 /* ',' */) {
        i++;
        break;
      }
      if (ch < 48 || ch > 57) return null;
      runLen = runLen * 10 + (ch - 48);
      digits++;
      if (runLen > expectedLen) return null;
      i++;
    }
    if (digits === 0 || runLen <= 0 || cursor + runLen > expectedLen) {
      return null;
    }
    if (bit === 1) {
      out.fill(1, cursor, cursor + runLen);
    }
    cursor += runLen;
    bit = bit === 1 ? 0 : 1;
  }

  if (rle.charCodeAt(n - 1) === 44) return null;
  if (cursor !== expectedLen) return null;
  return out;
}

/**
 * Encodes a [0..maxVal/1000] Float32Array into compact quantized integer run-length format:
 * `"val:count,val,val:count"` where `val = Math.round(v * 1000)` and `:1` is omitted for singletons.
 */
export function encodeQuantizedRle(values: Float32Array, maxVal = 1000): string {
  const len = values.length;
  if (len === 0) return '';
  const quantize = (v: number): number => {
    const q = Math.round(v * 1000);
    if (q <= 0) return 0;
    if (q >= maxVal) return maxVal;
    return q;
  };
  let cur = quantize(values[0]);
  let runLen = 1;
  const parts: string[] = [];
  for (let i = 1; i < len; i++) {
    const q = quantize(values[i]);
    if (q === cur) {
      runLen++;
    } else {
      parts.push(runLen === 1 ? `${cur}` : `${cur}:${runLen}`);
      cur = q;
      runLen = 1;
    }
  }
  parts.push(runLen === 1 ? `${cur}` : `${cur}:${runLen}`);
  return parts.join(',');
}

export function decodeQuantizedRle(
  rle: string,
  expectedLen: number,
  maxVal = 1000,
): Uint16Array | null {
  if (typeof rle !== 'string' || !isNonNegInt(expectedLen)) return null;
  if (expectedLen === 0) return rle === '' ? new Uint16Array(0) : null;
  const n = rle.length;
  if (n === 0 || rle.charCodeAt(0) === 44 || rle.charCodeAt(n - 1) === 44) return null;

  const out = new Uint16Array(expectedLen);
  let cursor = 0;
  let i = 0;

  while (i < n) {
    let val = 0;
    let valDigits = 0;
    while (i < n) {
      const ch = rle.charCodeAt(i);
      if (ch === 58 /* ':' */ || ch === 44 /* ',' */) break;
      if (ch < 48 || ch > 57) return null;
      val = val * 10 + (ch - 48);
      valDigits++;
      if (val > maxVal) return null;
      i++;
    }
    if (valDigits === 0) return null;

    let runLen = 1;
    if (i < n && rle.charCodeAt(i) === 58 /* ':' */) {
      i++;
      runLen = 0;
      let countDigits = 0;
      while (i < n) {
        const ch = rle.charCodeAt(i);
        if (ch === 44 /* ',' */) break;
        if (ch < 48 || ch > 57) return null;
        runLen = runLen * 10 + (ch - 48);
        countDigits++;
        if (runLen > expectedLen) return null;
        i++;
      }
      if (countDigits === 0 || runLen <= 0) return null;
    }

    if (cursor + runLen > expectedLen) return null;
    if (val !== 0) {
      out.fill(val, cursor, cursor + runLen);
    }
    cursor += runLen;

    if (i < n) {
      if (rle.charCodeAt(i) !== 44 /* ',' */) return null;
      i++;
    }
  }

  return cursor === expectedLen ? out : null;
}

/**
 * Encodes a `Uint8Array` (e.g. chemistry `ice`, `iceMask`, `fire`) into compact integer RLE.
 */
export function encodeByteRle(values: Uint8Array): string {
  const len = values.length;
  if (len === 0) return '';
  let cur = values[0];
  let runLen = 1;
  const parts: string[] = [];
  for (let i = 1; i < len; i++) {
    const v = values[i];
    if (v === cur) {
      runLen++;
    } else {
      parts.push(runLen === 1 ? `${cur}` : `${cur}:${runLen}`);
      cur = v;
      runLen = 1;
    }
  }
  parts.push(runLen === 1 ? `${cur}` : `${cur}:${runLen}`);
  return parts.join(',');
}

/**
 * Decodes a byte RLE string (`0..255`) back into an exact `Uint8Array`.
 */
export function decodeByteRle(rle: string, expectedLen: number): Uint8Array | null {
  const decoded = decodeQuantizedRle(rle, expectedLen, 255);
  if (!decoded) return null;
  const out = new Uint8Array(expectedLen);
  for (let i = 0; i < expectedLen; i++) {
    out[i] = decoded[i];
  }
  return out;
}

// ─── Legacy v1 & v2 Validators (100% faithful to Rev 2.0 storage) ────────────
function validateLegacyTileCommon(
  tile: unknown,
  expectedCol: number,
  expectedRow: number,
  requireV2Fields: boolean,
): boolean {
  if (!isRecord(tile)) return false;
  if (tile.col !== expectedCol || tile.row !== expectedRow) return false;
  if (typeof tile.kind !== 'string' || !LEGACY_TILE_KINDS.has(tile.kind)) return false;
  if (!isBool(tile.tilled)) return false;
  if (!isNonNegNum(tile.decorVariant)) return false;

  if (requireV2Fields) {
    if (typeof tile.biome !== 'string' || !LEGACY_BIOMES.has(tile.biome)) return false;
    if (tile.landmark !== null) {
      if (!isRecord(tile.landmark)) return false;
      if (typeof tile.landmark.type !== 'string' || !LEGACY_LANDMARKS.has(tile.landmark.type)) {
        return false;
      }
      if (
        !isBool(tile.landmark.restored) ||
        !isBool(tile.landmark.usedToday) ||
        !isNonNegNum(tile.landmark.pulseTimer)
      ) {
        return false;
      }
    }
  }

  if (tile.obstacle !== null) {
    if (!isRecord(tile.obstacle)) return false;
    if (typeof tile.obstacle.type !== 'string' || !LEGACY_OBSTACLES.has(tile.obstacle.type)) {
      return false;
    }
    if (!isNonNegNum(tile.obstacle.hp) || !isPosNum(tile.obstacle.maxHp)) return false;
  }

  if (tile.crop !== null) {
    if (!isRecord(tile.crop)) return false;
    if (typeof tile.crop.type !== 'string' || !LEGACY_CROPS.has(tile.crop.type)) return false;
    if (!isNonNegNum(tile.crop.growth) || !isPosNum(tile.crop.maxGrowth)) return false;
    if (!isBool(tile.crop.watered) || !isBool(tile.crop.wateredBonus)) return false;
  }

  if (tile.structure !== null) {
    if (!isRecord(tile.structure)) return false;
    if (typeof tile.structure.type !== 'string' || !LEGACY_STRUCTURES.has(tile.structure.type)) {
      return false;
    }
    if (
      !isInt(tile.structure.id) ||
      !isInt(tile.structure.level) ||
      tile.structure.level < 1 ||
      tile.structure.level > LEGACY_MAX_STRUCTURE_LEVEL ||
      !isNonNegNum(tile.structure.hp) ||
      !isPosNum(tile.structure.maxHp) ||
      !isNonNegNum(tile.structure.cooldown) ||
      !isFiniteNum(tile.structure.lastAngle) ||
      !isNonNegNum(tile.structure.pulseTimer)
    ) {
      return false;
    }
    if (requireV2Fields) {
      if (
        typeof tile.structure.targeting !== 'string' ||
        !LEGACY_TARGETING.has(tile.structure.targeting)
      ) {
        return false;
      }
    }
  }

  return true;
}

function validateLegacyMonster(m: unknown): boolean {
  if (!isRecord(m)) return false;
  if (!isInt(m.id)) return false;
  if (typeof m.type !== 'string' || !LEGACY_MONSTERS.has(m.type)) return false;
  if (!isFiniteNum(m.x) || !isFiniteNum(m.y)) return false;
  if (!isNonNegNum(m.hp) || !isPosNum(m.maxHp)) return false;
  if (!isPosNum(m.speed) || !isNonNegNum(m.damage)) return false;
  if (!isBool(m.flying)) return false;
  if (
    !isNonNegNum(m.attackCooldown) ||
    !isNonNegNum(m.slowTimer) ||
    !isNonNegNum(m.slowAmount) ||
    !isNonNegNum(m.stunTimer) ||
    !isNonNegNum(m.summonTimer) ||
    !isNonNegNum(m.hitFlash)
  ) {
    return false;
  }
  if (!isFiniteNum(m.facingX) || !isFiniteNum(m.facingY)) return false;
  return true;
}

function validateLegacyProjectile(p: unknown): boolean {
  if (!isRecord(p)) return false;
  if (!isInt(p.id)) return false;
  if (typeof p.kind !== 'string' || !LEGACY_PROJECTILE_KINDS.has(p.kind)) return false;
  if (
    !isFiniteNum(p.x) ||
    !isFiniteNum(p.y) ||
    !isFiniteNum(p.targetX) ||
    !isFiniteNum(p.targetY)
  ) {
    return false;
  }
  if (p.targetId !== null && !isInt(p.targetId)) return false;
  if (!isPosNum(p.speed)) return false;
  if (!isNonNegNum(p.damage) || !isNonNegNum(p.splashRadius)) return false;
  if (!isBool(p.homing)) return false;
  if (!isPosNum(p.antiWispMultiplier)) return false;
  if (typeof p.color !== 'string') return false;
  return true;
}

function validateLegacyDrop(d: unknown): boolean {
  if (!isRecord(d)) return false;
  if (!isInt(d.id)) return false;
  if (!isFiniteNum(d.x) || !isFiniteNum(d.y)) return false;
  if (
    !isNonNegNum(d.embers) ||
    !isNonNegNum(d.wood) ||
    !isNonNegNum(d.stone) ||
    !isNonNegNum(d.age)
  ) {
    return false;
  }
  return true;
}

function validateLegacyDawnSummary(summary: unknown): boolean {
  if (!isRecord(summary)) return false;
  if (!isPosInt(summary.nightNumber)) return false;
  if (!isBool(summary.survived) || !isBool(summary.bossDefeated)) return false;
  if (
    !isNonNegNum(summary.monstersDefeated) ||
    !isNonNegNum(summary.embersEarned) ||
    !isNonNegNum(summary.woodBonus) ||
    !isNonNegNum(summary.stoneBonus) ||
    !isNonNegNum(summary.emberLoss) ||
    !isNonNegNum(summary.cropsMatured)
  ) {
    return false;
  }
  return true;
}

function validateLegacyOnboarding(ob: unknown): boolean {
  if (!isRecord(ob)) return false;
  if (!isBool(ob.active) || !isBool(ob.dismissed)) return false;
  if (typeof ob.step !== 'string' || !LEGACY_ONBOARDING_STEPS.has(ob.step)) return false;
  if (!isRecord(ob.completedFlags)) return false;
  const f = ob.completedFlags;
  return (
    isBool(f.harvested) &&
    isBool(f.planted) &&
    isBool(f.watered) &&
    isBool(f.clearedObstacle) &&
    isBool(f.pettedCat) &&
    isBool(f.builtTower) &&
    isBool(f.startedNight) &&
    isBool(f.castSpark) &&
    isBool(f.day2Explored)
  );
}

function validateLegacyBaseStateFields(data: Record<string, unknown>): boolean {
  if (!isFiniteNum(data.rngState) || !isInt(data.nextEntityId)) return false;
  if (!isPosInt(data.day)) return false;
  if (typeof data.phase !== 'string' || !LEGACY_PHASES.has(data.phase)) return false;
  if (!isNonNegNum(data.dayTimeLeft) || !isNonNegNum(data.dayDuration)) return false;
  if (!isBool(data.dayPaused)) return false;
  if (data.nightSpeed !== 1 && data.nightSpeed !== 2) return false;
  if (typeof data.selectedSeed !== 'string' || !LEGACY_CROPS.has(data.selectedSeed)) return false;
  if (!isNonNegNum(data.energy) || !isPosNum(data.maxEnergy)) return false;
  if (!isNonNegNum(data.sparkCooldown)) return false;
  if (!isNonNegNum(data.totalNightsSurvived) || !isNonNegNum(data.totalMonstersDefeated)) {
    return false;
  }
  if (!isBool(data.trophyUnlocked)) return false;

  if (data.lastDawnSummary === null) {
    if (data.phase === 'dawn_summary') return false;
  } else if (!validateLegacyDawnSummary(data.lastDawnSummary)) {
    return false;
  }

  if (!isRecord(data.resources)) return false;
  if (
    !isNonNegNum(data.resources.wood) ||
    !isNonNegNum(data.resources.stone) ||
    !isNonNegNum(data.resources.embers)
  ) {
    return false;
  }

  if (!isRecord(data.inventory)) return false;
  if (
    !isNonNegNum(data.inventory.pumpkins) ||
    !isNonNegNum(data.inventory.ghostberries) ||
    !isNonNegNum(data.inventory.boneturnips) ||
    !isNonNegNum(data.inventory.moonblooms)
  ) {
    return false;
  }

  if (!isRecord(data.seeds)) return false;
  if (
    !isNonNegNum(data.seeds.pumpkin) ||
    !isNonNegNum(data.seeds.wispberry) ||
    !isNonNegNum(data.seeds.boneturnip) ||
    !isNonNegNum(data.seeds.moonbloom)
  ) {
    return false;
  }

  if (!isRecord(data.cabin)) return false;
  if (
    !isInt(data.cabin.level) ||
    data.cabin.level < 1 ||
    data.cabin.level > LEGACY_MAX_CABIN_LEVEL ||
    !isNonNegNum(data.cabin.hp) ||
    !isPosNum(data.cabin.maxHp) ||
    !isNonNegNum(data.cabin.warmth) ||
    !isPosNum(data.cabin.maxWarmth) ||
    !isNonNegNum(data.cabin.wardCooldown)
  ) {
    return false;
  }

  if (!isRecord(data.cat)) return false;
  if (
    !isFiniteNum(data.cat.x) ||
    !isFiniteNum(data.cat.y) ||
    !isFiniteNum(data.cat.homeX) ||
    !isFiniteNum(data.cat.homeY) ||
    !isBool(data.cat.pettedToday) ||
    !isNonNegNum(data.cat.moodTimer) ||
    !isNonNegNum(data.cat.attackCooldown) ||
    !isFiniteNum(data.cat.facingX)
  ) {
    return false;
  }

  if (!isRecord(data.buffs)) return false;
  if (
    !isBool(data.buffs.ciderBuff) ||
    !isBool(data.buffs.catZoomies) ||
    !isBool(data.buffs.incenseBuff)
  ) {
    return false;
  }

  if (!isRecord(data.nightStats)) return false;
  if (
    !isNonNegNum(data.nightStats.elapsed) ||
    !isNonNegNum(data.nightStats.monstersDefeated) ||
    !isNonNegNum(data.nightStats.embersCollected) ||
    !isBool(data.nightStats.bossDefeated) ||
    !isNonNegNum(data.nightStats.totalWaveMonsters)
  ) {
    return false;
  }

  if (
    !Array.isArray(data.monsters) ||
    !Array.isArray(data.projectiles) ||
    !Array.isArray(data.drops) ||
    !Array.isArray(data.waveQueue)
  ) {
    return false;
  }

  for (const m of data.monsters) {
    if (!validateLegacyMonster(m)) return false;
  }
  for (const p of data.projectiles) {
    if (!validateLegacyProjectile(p)) return false;
  }
  for (const d of data.drops) {
    if (!validateLegacyDrop(d)) return false;
  }
  for (const entry of data.waveQueue) {
    if (!isRecord(entry)) return false;
    if (typeof entry.type !== 'string' || !LEGACY_MONSTERS.has(entry.type)) return false;
    if (!isNonNegNum(entry.delay) || !isNonNegInt(entry.gateIndex)) return false;
  }

  return true;
}

export function validateLegacyV1State(data: unknown): data is LegacyV1State {
  if (!isRecord(data)) return false;
  if (data.version !== 1) return false;
  if (!validateLegacyBaseStateFields(data)) return false;

  if (!Array.isArray(data.tiles) || data.tiles.length !== LEGACY_V1_ROWS) return false;
  for (let r = 0; r < LEGACY_V1_ROWS; r++) {
    const row = data.tiles[r];
    if (!Array.isArray(row) || row.length !== LEGACY_V1_COLS) return false;
    for (let c = 0; c < LEGACY_V1_COLS; c++) {
      if (!validateLegacyTileCommon(row[c], c, r, false)) return false;
    }
  }
  return true;
}

export function validateLegacyV2State(data: unknown): data is LegacyV2State {
  if (!isRecord(data)) return false;
  if (data.version !== 2) return false;
  if (!validateLegacyBaseStateFields(data)) return false;

  if (!isPosInt(data.gridVersion)) return false;
  if (!isBool(data.nightPaused)) return false;
  if (typeof data.nightModifier !== 'string' || !LEGACY_NIGHT_MODIFIERS.has(data.nightModifier)) {
    return false;
  }
  if (!validateLegacyOnboarding(data.onboarding)) return false;

  if (!Array.isArray(data.tiles) || data.tiles.length !== LEGACY_V2_ROWS) return false;
  for (let r = 0; r < LEGACY_V2_ROWS; r++) {
    const row = data.tiles[r];
    if (!Array.isArray(row) || row.length !== LEGACY_V2_COLS) return false;
    for (let c = 0; c < LEGACY_V2_COLS; c++) {
      if (!validateLegacyTileCommon(row[c], c, r, true)) return false;
    }
  }
  return true;
}

// ─── Shared v3 / v4 / v5 Sub-Validators ──────────────────────────────────────
function validateDawnSummary(summary: unknown): boolean {
  if (!isRecord(summary)) return false;
  return (
    isPosInt(summary.nightNumber) &&
    isBool(summary.survived) &&
    isNonNegNum(summary.monstersDefeated) &&
    isNonNegNum(summary.embersEarned) &&
    isNonNegNum(summary.timberBonus) &&
    isNonNegNum(summary.stoneBonus) &&
    isNonNegNum(summary.cropsMatured) &&
    isNonNegNum(summary.buildingsRepaired) &&
    isFiniteNum(summary.cozinessDelta) &&
    isNonNegNum(summary.reclaimedPct) &&
    isBool(summary.bossDefeated)
  );
}

function validateWaveForecast(forecast: unknown): boolean {
  if (!isRecord(forecast)) return false;
  if (!isPosInt(forecast.nightNumber)) return false;
  if (typeof forecast.moonModifier !== 'string' || !MOON_MODIFIERS.has(forecast.moonModifier)) {
    return false;
  }
  if (!isNonNegInt(forecast.totalEnemies) || !isBool(forecast.hasBoss)) return false;
  if (!Array.isArray(forecast.sectors)) return false;
  for (const sec of forecast.sectors) {
    if (!isRecord(sec)) return false;
    if (!isNonNegInt(sec.sectorIdx)) return false;
    if (typeof sec.direction !== 'string' || !DIRECTIONS.has(sec.direction)) return false;
    if (!isFiniteNum(sec.coastalX) || !isFiniteNum(sec.coastalY)) return false;
    if (!isRecord(sec.counts)) return false;
    for (const [k, v] of Object.entries(sec.counts)) {
      if (!ENEMIES.has(k) || !isNonNegInt(v)) return false;
    }
  }
  return true;
}

function validateFavor(favor: unknown): boolean {
  if (!isRecord(favor)) return false;
  return (
    typeof favor.id === 'string' &&
    favor.id.length > 0 &&
    typeof favor.kind === 'string' &&
    FAVOR_KINDS.has(favor.kind) &&
    typeof favor.targetId === 'string' &&
    isPosInt(favor.requiredCount) &&
    isNonNegInt(favor.progress) &&
    isNonNegNum(favor.rewardEmbers) &&
    isNonNegNum(favor.rewardFriendship)
  );
}

function validatePartialFogArray(arr: unknown, tileCount: number, maxVal = 1000): boolean {
  if (!Array.isArray(arr)) return false;
  for (const pair of arr) {
    if (
      !Array.isArray(pair) ||
      pair.length !== 2 ||
      !isNonNegInt(pair[0]) ||
      pair[0] >= tileCount ||
      !isNonNegInt(pair[1]) ||
      pair[1] > maxVal
    ) {
      return false;
    }
  }
  return true;
}

function validateTileFlagDeltas(arr: unknown, tileCount: number): boolean {
  if (!Array.isArray(arr)) return false;
  for (const pair of arr) {
    if (
      !Array.isArray(pair) ||
      pair.length !== 2 ||
      !isNonNegInt(pair[0]) ||
      pair[0] >= tileCount ||
      !isNonNegInt(pair[1]) ||
      pair[1] > 255
    ) {
      return false;
    }
  }
  return true;
}

function validateAddedObstacles(arr: unknown, width: number, height: number): boolean {
  if (!Array.isArray(arr)) return false;
  for (const rec of arr) {
    if (
      !Array.isArray(rec) ||
      rec.length !== 4 ||
      !isNonNegInt(rec[0]) ||
      rec[0] >= width ||
      !isNonNegInt(rec[1]) ||
      rec[1] >= height ||
      typeof rec[2] !== 'string' ||
      !OBSTACLES.has(rec[2]) ||
      !isPosNum(rec[3])
    ) {
      return false;
    }
  }
  return true;
}

function validateWeatherState(weather: unknown): weather is WeatherState {
  if (!isRecord(weather)) return false;
  if (typeof weather.current !== 'string' || !WEATHERS.has(weather.current)) return false;
  if (typeof weather.target !== 'string' || !WEATHERS.has(weather.target)) return false;
  if (
    !isNonNegNum(weather.transitionProgress) ||
    weather.transitionProgress > 1 ||
    !isFiniteNum(weather.pressureHpa) ||
    weather.pressureHpa < 900 ||
    weather.pressureHpa > 1100 ||
    (weather.pressureTrend !== -1 && weather.pressureTrend !== 0 && weather.pressureTrend !== 1) ||
    !isNonNegNum(weather.humidity) ||
    weather.humidity > 1 ||
    !isFiniteNum(weather.temperatureC) ||
    weather.temperatureC < -40 ||
    weather.temperatureC > 60 ||
    !isFiniteNum(weather.windAngle) ||
    !isNonNegNum(weather.windSpeed) ||
    weather.windSpeed > 4 ||
    !isFiniteNum(weather.windX) ||
    !isFiniteNum(weather.windZ) ||
    !isNonNegNum(weather.rainIntensity) ||
    weather.rainIntensity > 1 ||
    !isNonNegNum(weather.frostIntensity) ||
    weather.frostIntensity > 1 ||
    !isNonNegNum(weather.cloudCover) ||
    weather.cloudCover > 1 ||
    !isFiniteNum(weather.tideHeight) ||
    weather.tideHeight < -2 ||
    weather.tideHeight > 2 ||
    !isNonNegNum(weather.lightningFlash) ||
    weather.lightningFlash > 1 ||
    !isNonNegNum(weather.lightningCooldown) ||
    typeof weather.forecastNext !== 'string' ||
    !WEATHERS.has(weather.forecastNext) ||
    !isNonNegNum(weather.forecastHoursAway) ||
    (weather.overrideWeather !== null &&
      (typeof weather.overrideWeather !== 'string' || !WEATHERS.has(weather.overrideWeather)))
  ) {
    return false;
  }
  return true;
}

function validateSandboxRules(rules: unknown): rules is SandboxRules {
  if (!isRecord(rules)) return false;
  return (
    isBool(rules.creativeFreeBuild) &&
    typeof rules.weatherIntensity === 'string' &&
    SANDBOX_WEATHER_SET.has(rules.weatherIntensity) &&
    typeof rules.wildlifeAbundance === 'string' &&
    SANDBOX_WILDLIFE_SET.has(rules.wildlifeAbundance) &&
    isBool(rules.wildfireSparks) &&
    isBool(rules.cozyFireSafeHomes) &&
    typeof rules.frontierMode === 'string' &&
    SANDBOX_FRONTIER_SET.has(rules.frontierMode) &&
    typeof rules.timeFlow === 'string' &&
    SANDBOX_TIME_SET.has(rules.timeFlow)
  );
}

function validateRumorEntry(r: unknown, width: number, height: number): boolean {
  if (!isRecord(r)) return false;
  return (
    typeof r.id === 'string' &&
    r.id.length > 0 &&
    typeof r.kind === 'string' &&
    RUMOR_KIND_SET.has(r.kind) &&
    typeof r.text === 'string' &&
    isNonNegInt(r.tx) &&
    r.tx < width &&
    isNonNegInt(r.ty) &&
    r.ty < height &&
    isWorldLayer(r.layer) &&
    isPosInt(r.originVillagerId) &&
    isNonNegInt(r.hops) &&
    isPosInt(r.expiresDay) &&
    isBool(r.sharedWithPlayer)
  );
}

function validateVillagerNeeds(needs: unknown): boolean {
  if (!isRecord(needs)) return false;
  const checkNeed = (v: unknown): boolean => isNonNegNum(v) && v <= 100;
  return (
    checkNeed(needs.warmth) &&
    checkNeed(needs.nourishment) &&
    checkNeed(needs.rest) &&
    checkNeed(needs.belonging) &&
    checkNeed(needs.craft) &&
    checkNeed(needs.wonder)
  );
}

function validateMoodletInstance(m: unknown): boolean {
  if (!isRecord(m)) return false;
  return (
    typeof m.id === 'string' &&
    MOODLET_SET.has(m.id) &&
    typeof m.label === 'string' &&
    isFiniteNum(m.delta) &&
    isNonNegInt(m.expiresTick) &&
    (m.sourceTag === undefined || typeof m.sourceTag === 'string')
  );
}

function validateMemoryEntry(m: unknown, width: number, height: number): boolean {
  if (!isRecord(m)) return false;
  return (
    typeof m.kind === 'string' &&
    MEMORY_KINDS.has(m.kind) &&
    (m.partnerId === undefined || isPosInt(m.partnerId)) &&
    typeof m.summary === 'string' &&
    isNonNegInt(m.tx) &&
    m.tx < width &&
    isNonNegInt(m.ty) &&
    m.ty < height &&
    isWorldLayer(m.layer) &&
    isPosInt(m.day) &&
    isFiniteNum(m.valence)
  );
}

function validateVillagerWish(w: unknown, width: number, height: number): boolean {
  if (!isRecord(w)) return false;
  return (
    typeof w.id === 'string' &&
    w.id.length > 0 &&
    typeof w.kind === 'string' &&
    WISH_KINDS.has(w.kind) &&
    typeof w.title === 'string' &&
    typeof w.objectiveText === 'string' &&
    w.objectiveText.length > 0 &&
    typeof w.targetId === 'string' &&
    (w.targetTx === undefined || (isNonNegInt(w.targetTx) && w.targetTx < width)) &&
    (w.targetTy === undefined || (isNonNegInt(w.targetTy) && w.targetTy < height)) &&
    (w.targetRadius === undefined || isPosNum(w.targetRadius)) &&
    isPosInt(w.requiredCount) &&
    isNonNegInt(w.progress) &&
    isNonNegNum(w.rewardEmbers) &&
    isNonNegNum(w.rewardFriendship)
  );
}

function validateActiveEmergentEvent(ev: unknown): boolean {
  if (!isRecord(ev)) return false;
  if (
    typeof ev.id !== 'string' ||
    !EMERGENT_EVENT_SET.has(ev.id) ||
    typeof ev.label !== 'string' ||
    typeof ev.description !== 'string' ||
    !isFiniteNum(ev.focusX) ||
    !isFiniteNum(ev.focusY) ||
    !isNonNegInt(ev.startedTick) ||
    !isNonNegInt(ev.endsTick)
  ) {
    return false;
  }
  if (ev.peddlerOffers !== undefined) {
    if (!Array.isArray(ev.peddlerOffers)) return false;
    for (const offer of ev.peddlerOffers) {
      if (!isRecord(offer)) return false;
      if (
        typeof offer.giveResource !== 'string' ||
        !RESOURCES.has(offer.giveResource) ||
        !isPosNum(offer.giveAmount) ||
        typeof offer.receiveResource !== 'string' ||
        !RESOURCES.has(offer.receiveResource) ||
        !isPosNum(offer.receiveAmount) ||
        !isBool(offer.purchased)
      ) {
        return false;
      }
    }
  }
  return true;
}

function validateSerializedChemistryV5(chem: unknown, tileCount: number): boolean {
  if (!isRecord(chem)) return false;
  const checkQuantized = (val: unknown, maxVal: number): boolean => {
    if (val === undefined) return true;
    return typeof val === 'string' && decodeQuantizedRle(val, tileCount, maxVal) !== null;
  };
  const checkByte = (val: unknown): boolean => {
    if (val === undefined) return true;
    return typeof val === 'string' && decodeByteRle(val, tileCount) !== null;
  };
  return (
    checkQuantized(chem.ashRle, 1000) &&
    checkQuantized(chem.fertilityRle, 1500) &&
    (chem.fertilityDeltas === undefined ||
      validatePartialFogArray(chem.fertilityDeltas, tileCount, 1500)) &&
    checkByte(chem.iceRle) &&
    checkByte(chem.iceMaskRle) &&
    checkByte(chem.fireRle) &&
    checkQuantized(chem.heatRle, 1000) &&
    checkQuantized(chem.frostRle, 1000) &&
    checkQuantized(chem.aromaRle, 1000) &&
    checkQuantized(chem.soundRle, 1000)
  );
}

function validateCommonPayloadCore(
  data: Record<string, unknown>,
  expectedVersion: 3 | 4 | 5,
  allowedGeneratorVersions: readonly number[],
): { width: number; height: number; tileCount: number } | null {
  if (data.version !== expectedVersion) return null;

  if (!isRecord(data.worldConfig)) return null;
  const wc = data.worldConfig;
  if (
    typeof wc.seed !== 'string' ||
    wc.seed.length === 0 ||
    wc.seed.length > 128 ||
    !isPosInt(wc.width) ||
    !isPosInt(wc.height) ||
    wc.width < 16 ||
    wc.height < 16 ||
    wc.width > 256 ||
    wc.height > 256 ||
    wc.width % 16 !== 0 ||
    wc.height % 16 !== 0 ||
    typeof wc.generatorVersion !== 'number' ||
    !allowedGeneratorVersions.includes(wc.generatorVersion)
  ) {
    return null;
  }
  const tileCount = wc.width * wc.height;

  if (!isRngTuple(data.rngSimState)) return null;

  if (!isNonNegInt(data.tick) || !isPosInt(data.nextEntityId) || !isPosInt(data.day)) return null;
  if (typeof data.phase !== 'string' || !PHASES.has(data.phase)) return null;
  if (!isFiniteNum(data.clockHour) || data.clockHour < 0 || data.clockHour > 24) return null;
  if (!isNonNegNum(data.phaseElapsed)) return null;
  if (!isPosNum(data.dayDurationSeconds) || !isPosNum(data.duskDurationSeconds)) return null;
  if (!isBool(data.paused)) return null;
  if (data.speed !== 1 && data.speed !== 2 && data.speed !== 3) return null;
  if (typeof data.difficulty !== 'string' || !DIFFICULTIES.has(data.difficulty)) return null;
  if (!isBool(data.peacefulMode)) return null;
  if (typeof data.moonModifier !== 'string' || !MOON_MODIFIERS.has(data.moonModifier)) return null;
  if (!isBool(data.isLanternNight)) return null;

  if (!isRecord(data.wallet)) return null;
  for (const [k, v] of Object.entries(data.wallet)) {
    if (!RESOURCES.has(k) || !isNonNegNum(v)) return null;
  }
  if (!isRecord(data.seeds)) return null;
  for (const [k, v] of Object.entries(data.seeds)) {
    if (!CROPS.has(k) || !isNonNegNum(v)) return null;
  }
  if (typeof data.selectedSeed !== 'string' || !CROPS.has(data.selectedSeed)) return null;

  if (
    !isPosInt(data.cabinBuildingId) ||
    !isNonNegNum(data.cabinWarmth) ||
    !isPosNum(data.cabinMaxWarmth) ||
    !isNonNegNum(data.cabinWardCooldown) ||
    !isNonNegNum(data.sparkCooldown) ||
    !isNonNegNum(data.cozinessScore) ||
    !isNonNegInt(data.cozinessStars) ||
    !isNonNegInt(data.reclamationTier) ||
    !isNonNegNum(data.reclaimedPct) ||
    data.reclaimedPct > 100.01 ||
    !isBool(data.lighthouseLit) ||
    !isBool(data.ferryPierRestored)
  ) {
    return null;
  }

  if (!isRecord(data.buffs)) return null;
  if (
    !isNonNegNum(data.buffs.ciderDaysLeft) ||
    !isNonNegNum(data.buffs.incenseNightsLeft) ||
    !isNonNegNum(data.buffs.hearthOilNightsLeft) ||
    !isBool(data.buffs.petZoomies) ||
    !isBool(data.buffs.festivalActiveTonight)
  ) {
    return null;
  }

  if (!isRecord(data.onboarding)) return null;
  const ob = data.onboarding;
  if (
    !isBool(ob.active) ||
    !isBool(ob.dismissed) ||
    typeof ob.step !== 'string' ||
    !ONBOARDING_STEPS.has(ob.step) ||
    !isRecord(ob.flags)
  ) {
    return null;
  }
  const obf = ob.flags;
  if (
    !isBool(obf.harvested) ||
    !isBool(obf.pettedBramble) ||
    !isBool(obf.placedBeacon) ||
    !isBool(obf.builtDefense) ||
    !isBool(obf.survivedNight) ||
    !isBool(obf.rescuedVillager)
  ) {
    return null;
  }

  if (!isRecord(data.stats)) return null;
  if (
    !isNonNegInt(data.stats.totalNightsSurvived) ||
    !isNonNegInt(data.stats.totalMonstersDefeated) ||
    !isBool(data.stats.trophyUnlocked)
  ) {
    return null;
  }
  if (!isRecord(data.nightStats)) return null;
  if (
    !isNonNegNum(data.nightStats.elapsed) ||
    !isNonNegInt(data.nightStats.monstersDefeated) ||
    !isNonNegNum(data.nightStats.embersCollected) ||
    !isBool(data.nightStats.bossDefeated) ||
    !isNonNegInt(data.nightStats.totalWaveMonsters)
  ) {
    return null;
  }

  if (data.lastDawnSummary === null) {
    if (data.phase === 'dawn_summary') return null;
  } else if (!validateDawnSummary(data.lastDawnSummary)) {
    return null;
  }

  if (data.waveForecast !== null && !validateWaveForecast(data.waveForecast)) {
    return null;
  }

  if (typeof data.reclaimedRle !== 'string') return null;
  if (decodeReclaimedRle(data.reclaimedRle, tileCount) === null) return null;

  if (data.partialMiasma !== undefined && !validatePartialFogArray(data.partialMiasma, tileCount)) {
    return null;
  }
  if (data.seaFogDeltas !== undefined && !validatePartialFogArray(data.seaFogDeltas, tileCount)) {
    return null;
  }
  if (!validateTileFlagDeltas(data.tileFlagDeltas, tileCount)) return null;

  if (!Array.isArray(data.clearedObstacleTiles)) return null;
  for (const idx of data.clearedObstacleTiles) {
    if (!isNonNegInt(idx) || idx >= tileCount) return null;
  }
  if (!validateAddedObstacles(data.addedObstacles, wc.width, wc.height)) return null;

  return { width: wc.width, height: wc.height, tileCount };
}

function validateCommonEntities(
  data: Record<string, unknown>,
  width: number,
  height: number,
  tileCount: number,
  versionMode: 3 | 4 | 5,
): boolean {
  const requireV4Fields = versionMode >= 4;
  const requireV5Fields = versionMode >= 5;

  // Buildings
  if (!Array.isArray(data.buildings)) return false;
  for (const b of data.buildings) {
    if (!isRecord(b)) return false;
    if (
      !isPosInt(b.id) ||
      typeof b.defId !== 'string' ||
      !BUILDINGS.has(b.defId) ||
      !isNonNegInt(b.tx) ||
      b.tx >= width ||
      !isNonNegInt(b.ty) ||
      b.ty >= height ||
      !isPosInt(b.level) ||
      b.level > 4 ||
      !isNonNegNum(b.hp) ||
      !isPosNum(b.maxHp) ||
      !isBool(b.ruined) ||
      !isNonNegNum(b.constructionProgress) ||
      b.constructionProgress > 1 ||
      !isBool(b.overbright) ||
      !isNonNegNum(b.cooldown) ||
      !isFiniteNum(b.lastAngle) ||
      !isNonNegNum(b.pulseTimer) ||
      typeof b.targeting !== 'string' ||
      !TARGETING_MODES.has(b.targeting) ||
      !Array.isArray(b.assignedVillagerIds)
    ) {
      return false;
    }
    if (requireV4Fields) {
      if (!isWorldLayer(b.layer)) return false;
      if (b.crystalLensInstalled !== undefined && !isBool(b.crystalLensInstalled)) return false;
    }
    for (const vid of b.assignedVillagerIds) {
      if (!isPosInt(vid)) return false;
    }
  }

  // Crops
  if (!Array.isArray(data.crops)) return false;
  for (const c of data.crops) {
    if (!isRecord(c)) return false;
    if (
      !isPosInt(c.id) ||
      typeof c.cropId !== 'string' ||
      !CROPS.has(c.cropId) ||
      !isNonNegInt(c.tx) ||
      c.tx >= width ||
      !isNonNegInt(c.ty) ||
      c.ty >= height ||
      !isNonNegNum(c.growth) ||
      !isBool(c.wateredToday) ||
      !isBool(c.wateredBonus) ||
      !isNonNegNum(c.perennialCooldown)
    ) {
      return false;
    }
    if (requireV4Fields && !isWorldLayer(c.layer)) return false;
  }

  // Shrines
  if (!Array.isArray(data.shrines)) return false;
  for (const sh of data.shrines) {
    if (!isRecord(sh)) return false;
    if (
      !isPosInt(sh.id) ||
      typeof sh.shrineId !== 'string' ||
      !SHRINES.has(sh.shrineId) ||
      typeof sh.biomeId !== 'string' ||
      !BIOMES.has(sh.biomeId) ||
      !isNonNegInt(sh.tx) ||
      sh.tx >= width ||
      !isNonNegInt(sh.ty) ||
      sh.ty >= height ||
      !isBool(sh.discovered) ||
      !isBool(sh.cleansed) ||
      !isBool(sh.usedToday) ||
      !isNonNegNum(sh.pulseTimer)
    ) {
      return false;
    }
    if (requireV4Fields && !isWorldLayer(sh.layer)) return false;
  }

  // Villagers
  if (!Array.isArray(data.villagers)) return false;
  for (const v of data.villagers) {
    if (!isRecord(v)) return false;
    if (
      !isPosInt(v.id) ||
      typeof v.archetypeId !== 'string' ||
      v.archetypeId.length === 0 ||
      typeof v.name !== 'string' ||
      v.name.length === 0 ||
      typeof v.title !== 'string' ||
      !isNonNegInt(v.visualVariant) ||
      !Array.isArray(v.traits) ||
      v.traits.length !== 2 ||
      typeof v.traits[0] !== 'string' ||
      !TRAITS.has(v.traits[0]) ||
      typeof v.traits[1] !== 'string' ||
      !TRAITS.has(v.traits[1]) ||
      typeof v.preferredJob !== 'string' ||
      !JOBS.has(v.preferredJob) ||
      typeof v.favoriteGift !== 'string' ||
      !RESOURCES.has(v.favoriteGift) ||
      !isFiniteNum(v.x) ||
      !isFiniteNum(v.y) ||
      !isFiniteNum(v.facingX) ||
      (v.homeId !== null && !isPosInt(v.homeId)) ||
      (v.jobId !== null && (typeof v.jobId !== 'string' || !JOBS.has(v.jobId))) ||
      (v.workplaceId !== null && !isPosInt(v.workplaceId)) ||
      typeof v.scheduleBlock !== 'string' ||
      !SCHEDULE_BLOCKS.has(v.scheduleBlock) ||
      typeof v.taskKind !== 'string' ||
      !TASK_KINDS.has(v.taskKind) ||
      !isFiniteNum(v.taskTargetX) ||
      !isFiniteNum(v.taskTargetY) ||
      !isNonNegNum(v.taskTimer) ||
      !isBool(v.indoors) ||
      !isNonNegNum(v.warmth) ||
      !isNonNegNum(v.rest) ||
      !isNonNegNum(v.social) ||
      typeof v.mood !== 'string' ||
      !MOODS.has(v.mood) ||
      !isNonNegNum(v.spookedTimer) ||
      !isNonNegNum(v.playerFriendship) ||
      !isBool(v.chattedToday) ||
      !isBool(v.giftedToday) ||
      !isBool(v.perkUnlocked) ||
      !isRecord(v.bonds) ||
      (v.activeFavor !== null && !validateFavor(v.activeFavor)) ||
      (v.speechTopic !== null &&
        (typeof v.speechTopic !== 'string' || !SPEECH_TOPICS.has(v.speechTopic))) ||
      !isNonNegNum(v.speechTimer)
    ) {
      return false;
    }
    if (requireV4Fields) {
      if (!isWorldLayer(v.layer) || !isBool(v.wearingCloak) || !isBool(v.shelteredInCave)) {
        return false;
      }
    }
    if (requireV5Fields) {
      if (
        !validateVillagerNeeds(v.needs) ||
        typeof v.currentAction !== 'string' ||
        !UTILITY_ACTION_SET.has(v.currentAction) ||
        typeof v.actionLabel !== 'string' ||
        !isNonNegInt(v.actionCommitUntilTick) ||
        !isBool(v.carryingWaterBucket) ||
        !Array.isArray(v.moodlets) ||
        !Array.isArray(v.memories) ||
        !Array.isArray(v.rumors) ||
        (v.activeWish !== null && !validateVillagerWish(v.activeWish, width, height))
      ) {
        return false;
      }
      for (const m of v.moodlets) {
        if (!validateMoodletInstance(m)) return false;
      }
      for (const mem of v.memories) {
        if (!validateMemoryEntry(mem, width, height)) return false;
      }
      for (const rum of v.rumors) {
        if (!validateRumorEntry(rum, width, height)) return false;
      }
    }
    for (const val of Object.values(v.bonds)) {
      if (!isFiniteNum(val)) return false;
    }
  }

  // Pending visitors
  if (!Array.isArray(data.pendingVisitors)) return false;
  for (const pv of data.pendingVisitors) {
    if (!isRecord(pv)) return false;
    if (
      !isPosInt(pv.id) ||
      typeof pv.archetypeId !== 'string' ||
      pv.archetypeId.length === 0 ||
      typeof pv.name !== 'string' ||
      pv.name.length === 0 ||
      typeof pv.title !== 'string' ||
      !Array.isArray(pv.traits) ||
      pv.traits.length !== 2 ||
      typeof pv.traits[0] !== 'string' ||
      !TRAITS.has(pv.traits[0]) ||
      typeof pv.traits[1] !== 'string' ||
      !TRAITS.has(pv.traits[1]) ||
      typeof pv.preferredJob !== 'string' ||
      !JOBS.has(pv.preferredJob) ||
      typeof pv.favoriteGift !== 'string' ||
      !RESOURCES.has(pv.favoriteGift) ||
      !isPosInt(pv.arrivalDay)
    ) {
      return false;
    }
  }

  // Pets
  if (!Array.isArray(data.pets)) return false;
  for (const p of data.pets) {
    if (!isRecord(p)) return false;
    if (
      !isPosInt(p.id) ||
      typeof p.petId !== 'string' ||
      !PETS.has(p.petId) ||
      !isBool(p.adopted) ||
      !isFiniteNum(p.x) ||
      !isFiniteNum(p.y) ||
      !isFiniteNum(p.homeX) ||
      !isFiniteNum(p.homeY) ||
      !isFiniteNum(p.facingX) ||
      !isNonNegNum(p.affection) ||
      !isBool(p.pettedToday) ||
      !isBool(p.treatedToday) ||
      typeof p.behaviorState !== 'string' ||
      !PET_BEHAVIORS.has(p.behaviorState) ||
      !isNonNegNum(p.behaviorTimer) ||
      !isNonNegNum(p.perkCooldown)
    ) {
      return false;
    }
    if (requireV4Fields && !isWorldLayer(p.layer)) return false;
  }

  // Enemies
  if (!Array.isArray(data.enemies)) return false;
  for (const e of data.enemies) {
    if (!isRecord(e)) return false;
    if (
      !isPosInt(e.id) ||
      typeof e.defId !== 'string' ||
      !ENEMIES.has(e.defId) ||
      !isFiniteNum(e.x) ||
      !isFiniteNum(e.y) ||
      !isFiniteNum(e.facingX) ||
      !isFiniteNum(e.facingY) ||
      !isNonNegNum(e.hp) ||
      !isPosNum(e.maxHp) ||
      !isPosNum(e.speed) ||
      !isNonNegNum(e.damage) ||
      !isBool(e.flying) ||
      !isBool(e.stealthed) ||
      !isNonNegNum(e.shroudRadius) ||
      !isNonNegNum(e.attackCooldown) ||
      !isNonNegNum(e.slowTimer) ||
      !isNonNegNum(e.slowFactor) ||
      !isNonNegNum(e.stunTimer) ||
      !isNonNegNum(e.summonTimer) ||
      !isNonNegNum(e.hitFlash)
    ) {
      return false;
    }
    if (requireV4Fields && !isWorldLayer(e.layer)) return false;
  }

  // Projectiles
  if (!Array.isArray(data.projectiles)) return false;
  for (const pr of data.projectiles) {
    if (!isRecord(pr)) return false;
    if (
      !isPosInt(pr.id) ||
      typeof pr.kind !== 'string' ||
      !PROJECTILE_KINDS.has(pr.kind) ||
      !isFiniteNum(pr.x) ||
      !isFiniteNum(pr.y) ||
      !isFiniteNum(pr.targetX) ||
      !isFiniteNum(pr.targetY) ||
      (pr.targetId !== null && !isPosInt(pr.targetId)) ||
      !isPosNum(pr.speed) ||
      !isNonNegNum(pr.damage) ||
      !isNonNegNum(pr.splashRadius) ||
      !isBool(pr.homing) ||
      !isPosNum(pr.antiFogMultiplier) ||
      typeof pr.color !== 'string'
    ) {
      return false;
    }
    if (requireV4Fields && !isWorldLayer(pr.layer)) return false;
  }

  // Drops
  if (!Array.isArray(data.drops)) return false;
  for (const d of data.drops) {
    if (!isRecord(d)) return false;
    if (
      !isPosInt(d.id) ||
      !isFiniteNum(d.x) ||
      !isFiniteNum(d.y) ||
      !isNonNegNum(d.embers) ||
      !isNonNegNum(d.timber) ||
      !isNonNegNum(d.stone) ||
      !isNonNegNum(d.witchstone) ||
      !isNonNegNum(d.age)
    ) {
      return false;
    }
    if (requireV4Fields && !isWorldLayer(d.layer)) return false;
  }

  // Wave Queue
  if (!Array.isArray(data.waveQueue)) return false;
  for (const entry of data.waveQueue) {
    if (!isRecord(entry)) return false;
    if (
      !isNonNegNum(entry.delay) ||
      typeof entry.enemyDefId !== 'string' ||
      !ENEMIES.has(entry.enemyDefId) ||
      !isNonNegInt(entry.sectorIdx) ||
      !isNonNegInt(entry.spawnTileIdx) ||
      entry.spawnTileIdx >= tileCount
    ) {
      return false;
    }
  }

  return true;
}

function validateV4LayerExtensions(
  data: Record<string, unknown>,
  width: number,
  height: number,
  tileCount: number,
  versionMode: 4 | 5,
): boolean {
  if (!isRngTuple(data.rngWeatherState) || !isRngTuple(data.rngEcologyState)) return false;
  if (!isWorldLayer(data.activeLayer)) return false;
  if (!validateWeatherState(data.weather)) return false;
  if (!isNonNegNum(data.frostwardDaysRemaining)) return false;
  if (!isBool(data.deepheartCleansed)) return false;

  const buffs = data.buffs as Record<string, unknown>;
  if (!isNonNegNum(buffs.frostwardDaysLeft) || !isBool(buffs.deepheartShieldToday)) {
    return false;
  }

  if (!Array.isArray(data.discoveredPortalIds)) return false;
  for (const pid of data.discoveredPortalIds) {
    if (!isPosInt(pid)) return false;
  }

  if (data.wetnessRle !== undefined) {
    if (typeof data.wetnessRle !== 'string') return false;
    if (decodeQuantizedRle(data.wetnessRle, tileCount, 1000) === null) return false;
  }
  if (data.wetnessDeltas !== undefined && !validatePartialFogArray(data.wetnessDeltas, tileCount)) {
    return false;
  }
  if (data.surfaceTerrainOverrides !== undefined) {
    if (!Array.isArray(data.surfaceTerrainOverrides)) return false;
    for (const rec of data.surfaceTerrainOverrides) {
      if (
        !Array.isArray(rec) ||
        rec.length !== 4 ||
        !isNonNegInt(rec[0]) ||
        rec[0] >= tileCount ||
        !isNonNegInt(rec[1]) ||
        rec[1] > 32 ||
        !isInt(rec[2]) ||
        rec[2] < -1000 ||
        rec[2] > 4000 ||
        !isNonNegInt(rec[3]) ||
        rec[3] > 10000
      ) {
        return false;
      }
    }
  }

  if (!isRecord(data.cavernDelta)) return false;
  const cd = data.cavernDelta;
  if (!validateTileFlagDeltas(cd.tileFlagDeltas, tileCount)) return false;
  if (!Array.isArray(cd.clearedObstacleTiles)) return false;
  for (const idx of cd.clearedObstacleTiles) {
    if (!isNonNegInt(idx) || idx >= tileCount) return false;
  }
  if (!validateAddedObstacles(cd.addedObstacles, width, height)) return false;
  if (cd.lightDeltas !== undefined && !validatePartialFogArray(cd.lightDeltas, tileCount, 3000)) {
    return false;
  }

  if (!validateCommonEntities(data, width, height, tileCount, versionMode)) return false;

  const allowedWildlifeStates = versionMode === 5 ? WILDLIFE_STATES_V5 : WILDLIFE_STATES_V4;
  if (!Array.isArray(data.wildlife)) return false;
  for (const w of data.wildlife) {
    if (!isRecord(w)) return false;
    if (
      !isPosInt(w.id) ||
      typeof w.kind !== 'string' ||
      !WILDLIFE_KINDS.has(w.kind) ||
      !isNonNegInt(w.herdId) ||
      !isWorldLayer(w.layer) ||
      !isFiniteNum(w.x) ||
      !isFiniteNum(w.y) ||
      !isFiniteNum(w.z) ||
      !isFiniteNum(w.vx) ||
      !isFiniteNum(w.vy) ||
      typeof w.state !== 'string' ||
      !allowedWildlifeStates.has(w.state) ||
      !isNonNegNum(w.stateTimer) ||
      !isFiniteNum(w.homeX) ||
      !isFiniteNum(w.homeY)
    ) {
      return false;
    }
    if (versionMode === 5) {
      if (!isNonNegNum(w.tameLevel) || w.tameLevel > 3) return false;
      if (w.curledByFire !== undefined && !isBool(w.curledByFire)) return false;
      if (
        w.targetOfferingId !== undefined &&
        w.targetOfferingId !== null &&
        !isPosInt(w.targetOfferingId)
      ) {
        return false;
      }
    }
  }

  if (!Array.isArray(data.floraBlooms)) return false;
  for (const fb of data.floraBlooms) {
    if (!isRecord(fb)) return false;
    if (
      !isNonNegInt(fb.tx) ||
      fb.tx >= width ||
      !isNonNegInt(fb.ty) ||
      fb.ty >= height ||
      !isWorldLayer(fb.layer) ||
      typeof fb.kind !== 'string' ||
      !FLORA_BLOOM_KINDS.has(fb.kind) ||
      !isNonNegInt(fb.spawnedTick)
    ) {
      return false;
    }
  }

  return true;
}

// ─── Frozen Rev 3.0 SavePayloadV3 Strict Validator ───────────────────────────
export function validateSavePayloadV3(data: unknown): data is SavePayloadV3 {
  if (!isRecord(data)) return false;
  const dims = validateCommonPayloadCore(data, 3, [3]);
  if (!dims) return false;
  return validateCommonEntities(data, dims.width, dims.height, dims.tileCount, 3);
}

// ─── Frozen Rev 4.0 SavePayloadV4 Strict Validator ───────────────────────────
export function validateSavePayloadV4(data: unknown): data is SavePayloadV4 {
  if (!isRecord(data)) return false;
  const dims = validateCommonPayloadCore(data, 4, [4]);
  if (!dims) return false;
  return validateV4LayerExtensions(data, dims.width, dims.height, dims.tileCount, 4);
}

// ─── Rev 5.0 SavePayloadV5 Strict Validator ──────────────────────────────────
export function validateSavePayloadV5(data: unknown): data is SavePayloadV5 {
  if (!isRecord(data)) return false;
  const dims = validateCommonPayloadCore(data, 5, [4, 5]);
  if (!dims) return false;
  const { width, height, tileCount } = dims;

  if (!validateV4LayerExtensions(data, width, height, tileCount, 5)) return false;

  if (!validateSandboxRules(data.sandboxRules)) return false;

  if (data.chemistry !== undefined && !validateSerializedChemistryV5(data.chemistry, tileCount)) {
    return false;
  }

  if (data.terraformDeltas !== undefined) {
    if (!Array.isArray(data.terraformDeltas)) return false;
    for (const rec of data.terraformDeltas) {
      if (
        !Array.isArray(rec) ||
        rec.length !== 6 ||
        !isNonNegInt(rec[0]) ||
        rec[0] >= tileCount ||
        !isNonNegInt(rec[1]) ||
        rec[1] > 32 ||
        !isInt(rec[2]) ||
        rec[2] < -1000 ||
        rec[2] > 4000 ||
        !isNonNegInt(rec[3]) ||
        rec[3] > 10000 ||
        !isNonNegInt(rec[4]) ||
        rec[4] > 500 ||
        !isNonNegInt(rec[5]) ||
        rec[5] > 255
      ) {
        return false;
      }
    }
  }

  if (!isRecord(data.wildlifeTrust)) return false;
  for (const [k, v] of Object.entries(data.wildlifeTrust)) {
    if (!WILDLIFE_KINDS.has(k) || !isNonNegNum(v) || v > 100) return false;
  }

  if (!Array.isArray(data.wildlifeOfferings)) return false;
  for (const off of data.wildlifeOfferings) {
    if (!isRecord(off)) return false;
    if (
      !isPosInt(off.id) ||
      typeof off.resourceId !== 'string' ||
      !WILDLIFE_OFFERING_RES.has(off.resourceId) ||
      !isNonNegInt(off.tx) ||
      off.tx >= width ||
      !isNonNegInt(off.ty) ||
      off.ty >= height ||
      !isNonNegInt(off.spawnedTick) ||
      !isNonNegInt(off.remainingCharges)
    ) {
      return false;
    }
  }

  if (!Array.isArray(data.discoveredRumors)) return false;
  for (const rum of data.discoveredRumors) {
    if (!validateRumorEntry(rum, width, height)) return false;
  }

  if (data.activeEvent !== null && !validateActiveEmergentEvent(data.activeEvent)) {
    return false;
  }

  if (!isNonNegNum(data.lastEventEndDay)) return false;

  return true;
}
