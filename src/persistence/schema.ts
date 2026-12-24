import {
  BIOME_IDS,
  BUILDING_IDS,
  CROP_IDS,
  ENEMY_IDS,
  JOB_IDS,
  OBSTACLE_KINDS,
  ONBOARDING_STEP_IDS,
  PET_IDS,
  RESOURCE_IDS,
  SHRINE_IDS,
  TRAIT_IDS,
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
  type ScheduleBlock,
  type ShrineId,
  type SimSpeed,
  type SpeechTopic,
  type TowerTargeting,
  type TraitId,
  type VillagerMood,
} from '../core/types.ts';
import type {
  ActiveBuffs,
  CozyFavor,
  DawnSummary,
  OnboardingState,
  PendingVisitor,
  SimState,
  WaveForecast,
  WaveSpawnEntry,
} from '../sim/state.ts';

// ─── Canonical Storage & Portable Save Code Constants ────────────────────────
export const SAVE_VERSION = 3 as const;

export const SAVE_KEY_V3 = 'hollow_hearth_save_v3';
export const SAVE_BACKUP_KEY_V3 = 'hollow_hearth_save_v3_backup';
export const LEGACY_SAVE_KEY_V2 = 'hollow_hearth_save_v2';
export const LEGACY_SAVE_KEY_V1 = 'hollow_hearth_save_v1';
export const LEGACY_BACKUP_KEY = 'hollow_hearth_legacy_backup';

export const HH3_COMPRESSED_PREFIX = 'HH3.';
export const HH3_UNCOMPRESSED_PREFIX = 'HH3U.';
export const HH2_CODE_PREFIX = 'HH2:';
export const HH1_CODE_PREFIX = 'HH1:';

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

// ─── Rev 3.0 Compact Seed + Sparse Delta Save Payload ────────────────────────
export type TileDeltaRecord = [idx: number, flags: number];
export type AddedObstacleRecord = [tx: number, ty: number, kind: ObstacleKind, hp: number];
export type PartialFogRecord = [idx: number, value1000: number];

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

// ─── Rev 3.0 Validation Enum Sets ────────────────────────────────────────────
const V3_PHASES = new Set<string>(['day', 'dusk', 'night', 'dawn_summary']);
const V3_DIFFICULTIES = new Set<string>(['cozy_breeze', 'standard_hearth', 'spooky_challenge']);
const V3_MOON_MODIFIERS = new Set<string>([
  'none',
  'harvest_moon',
  'sea_squall',
  'blood_moon',
  'all_hallows',
  'peaceful_autumn',
]);
const V3_TARGETING = new Set<string>(['closest', 'strongest', 'fastest', 'fogborn']);
const V3_BIOMES = new Set<string>(BIOME_IDS);
const V3_BUILDINGS = new Set<string>(BUILDING_IDS);
const V3_CROPS = new Set<string>(CROP_IDS);
const V3_ENEMIES = new Set<string>(ENEMY_IDS);
const V3_JOBS = new Set<string>(JOB_IDS);
const V3_OBSTACLES = new Set<string>(OBSTACLE_KINDS);
const V3_ONBOARDING_STEPS = new Set<string>(ONBOARDING_STEP_IDS);
const V3_PETS = new Set<string>(PET_IDS);
const V3_RESOURCES = new Set<string>(RESOURCE_IDS);
const V3_SHRINES = new Set<string>(SHRINE_IDS);
const V3_TRAITS = new Set<string>(TRAIT_IDS);
const V3_PROJECTILE_KINDS = new Set<string>([
  'candle',
  'cannon',
  'lantern',
  'spark',
  'cabin_ward',
  'brine_boulder',
]);
const V3_SCHEDULE_BLOCKS = new Set<string>([
  'dawn_wake',
  'morning_shift',
  'midday_social',
  'afternoon_shift',
  'dusk_ritual',
  'night_shelter',
  'night_patrol',
  'watch_sleep',
]);
const V3_TASK_KINDS = new Set<string>([
  'idle',
  'commute',
  'work',
  'socialize',
  'shelter',
  'patrol',
  'repair',
  'retreat',
]);
const V3_MOODS = new Set<string>(['radiant', 'cozy', 'content', 'tired', 'spooked']);
const V3_SPEECH_TOPICS = new Set<string>([
  'cider',
  'gourd',
  'ghost',
  'music',
  'bond_up',
  'grumble',
  'pet',
  'work',
]);
const V3_PET_BEHAVIORS = new Set<string>(['nap', 'roam', 'follow', 'alert', 'perk']);
const V3_FAVOR_KINDS = new Set<string>([
  'harvest_crop',
  'place_building',
  'gift_item',
  'pet_companion',
]);
const V3_DIRECTIONS = new Set<string>([
  'north',
  'northeast',
  'east',
  'southeast',
  'south',
  'southwest',
  'west',
  'northwest',
]);

// ─── RLE Reclaimed Bitset Codec ──────────────────────────────────────────────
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

/**
 * Decodes an alternating run-length bitset string into a Uint8Array of 0/1 bits.
 * Returns null if the format is invalid or total run length does not equal expectedLen.
 */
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

  // Reject trailing comma
  if (rle.charCodeAt(n - 1) === 44) return null;
  if (cursor !== expectedLen) return null;
  return out;
}

// ─── Legacy v1 & v2 Validators (100% faithful to Rev 2.0 storage.ts) ─────────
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
    if (typeof tile.crop.type !== 'string' || !LEGACY_CROPS.has(tile.crop.type)) {
      return false;
    }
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

// ─── Rev 3.0 SavePayloadV3 Strict Validator ──────────────────────────────────
function validateV3DawnSummary(summary: unknown): boolean {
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

function validateV3WaveForecast(forecast: unknown): boolean {
  if (!isRecord(forecast)) return false;
  if (!isPosInt(forecast.nightNumber)) return false;
  if (typeof forecast.moonModifier !== 'string' || !V3_MOON_MODIFIERS.has(forecast.moonModifier)) {
    return false;
  }
  if (!isNonNegInt(forecast.totalEnemies) || !isBool(forecast.hasBoss)) return false;
  if (!Array.isArray(forecast.sectors)) return false;
  for (const sec of forecast.sectors) {
    if (!isRecord(sec)) return false;
    if (!isNonNegInt(sec.sectorIdx)) return false;
    if (typeof sec.direction !== 'string' || !V3_DIRECTIONS.has(sec.direction)) return false;
    if (!isFiniteNum(sec.coastalX) || !isFiniteNum(sec.coastalY)) return false;
    if (!isRecord(sec.counts)) return false;
    for (const [k, v] of Object.entries(sec.counts)) {
      if (!V3_ENEMIES.has(k) || !isNonNegInt(v)) return false;
    }
  }
  return true;
}

function validateV3Favor(favor: unknown): boolean {
  if (!isRecord(favor)) return false;
  return (
    typeof favor.id === 'string' &&
    favor.id.length > 0 &&
    typeof favor.kind === 'string' &&
    V3_FAVOR_KINDS.has(favor.kind) &&
    typeof favor.targetId === 'string' &&
    isPosInt(favor.requiredCount) &&
    isNonNegInt(favor.progress) &&
    isNonNegNum(favor.rewardEmbers) &&
    isNonNegNum(favor.rewardFriendship)
  );
}

export function validateSavePayloadV3(data: unknown): data is SavePayloadV3 {
  if (!isRecord(data)) return false;
  if (data.version !== SAVE_VERSION) return false;

  // WorldConfig
  if (!isRecord(data.worldConfig)) return false;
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
    wc.generatorVersion !== 3
  ) {
    return false;
  }
  const tileCount = wc.width * wc.height;

  // RNG state
  if (!Array.isArray(data.rngSimState) || data.rngSimState.length !== 4) return false;
  for (let i = 0; i < 4; i++) {
    if (!isInt(data.rngSimState[i])) return false;
  }

  // Scalar fields
  if (!isNonNegInt(data.tick) || !isPosInt(data.nextEntityId) || !isPosInt(data.day)) return false;
  if (typeof data.phase !== 'string' || !V3_PHASES.has(data.phase)) return false;
  if (!isFiniteNum(data.clockHour) || data.clockHour < 0 || data.clockHour > 24) return false;
  if (!isNonNegNum(data.phaseElapsed)) return false;
  if (!isPosNum(data.dayDurationSeconds) || !isPosNum(data.duskDurationSeconds)) return false;
  if (!isBool(data.paused)) return false;
  if (data.speed !== 1 && data.speed !== 2 && data.speed !== 3) return false;
  if (typeof data.difficulty !== 'string' || !V3_DIFFICULTIES.has(data.difficulty)) return false;
  if (!isBool(data.peacefulMode)) return false;
  if (typeof data.moonModifier !== 'string' || !V3_MOON_MODIFIERS.has(data.moonModifier)) {
    return false;
  }
  if (!isBool(data.isLanternNight)) return false;

  // Wallet & Seeds
  if (!isRecord(data.wallet)) return false;
  for (const [k, v] of Object.entries(data.wallet)) {
    if (!V3_RESOURCES.has(k) || !isNonNegNum(v)) return false;
  }
  if (!isRecord(data.seeds)) return false;
  for (const [k, v] of Object.entries(data.seeds)) {
    if (!V3_CROPS.has(k) || !isNonNegNum(v)) return false;
  }
  if (typeof data.selectedSeed !== 'string' || !V3_CROPS.has(data.selectedSeed)) return false;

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
    return false;
  }

  // Buffs
  if (!isRecord(data.buffs)) return false;
  if (
    !isNonNegNum(data.buffs.ciderDaysLeft) ||
    !isNonNegNum(data.buffs.incenseNightsLeft) ||
    !isNonNegNum(data.buffs.hearthOilNightsLeft) ||
    !isBool(data.buffs.petZoomies) ||
    !isBool(data.buffs.festivalActiveTonight)
  ) {
    return false;
  }

  // Onboarding
  if (!isRecord(data.onboarding)) return false;
  const ob = data.onboarding;
  if (
    !isBool(ob.active) ||
    !isBool(ob.dismissed) ||
    typeof ob.step !== 'string' ||
    !V3_ONBOARDING_STEPS.has(ob.step) ||
    !isRecord(ob.flags)
  ) {
    return false;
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
    return false;
  }

  // Stats & NightStats
  if (!isRecord(data.stats)) return false;
  if (
    !isNonNegInt(data.stats.totalNightsSurvived) ||
    !isNonNegInt(data.stats.totalMonstersDefeated) ||
    !isBool(data.stats.trophyUnlocked)
  ) {
    return false;
  }
  if (!isRecord(data.nightStats)) return false;
  if (
    !isNonNegNum(data.nightStats.elapsed) ||
    !isNonNegInt(data.nightStats.monstersDefeated) ||
    !isNonNegNum(data.nightStats.embersCollected) ||
    !isBool(data.nightStats.bossDefeated) ||
    !isNonNegInt(data.nightStats.totalWaveMonsters)
  ) {
    return false;
  }

  if (data.lastDawnSummary === null) {
    if (data.phase === 'dawn_summary') return false;
  } else if (!validateV3DawnSummary(data.lastDawnSummary)) {
    return false;
  }

  if (data.waveForecast !== null && !validateV3WaveForecast(data.waveForecast)) {
    return false;
  }

  // World Deltas
  if (typeof data.reclaimedRle !== 'string') return false;
  if (decodeReclaimedRle(data.reclaimedRle, tileCount) === null) return false;

  if (data.partialMiasma !== undefined) {
    if (!Array.isArray(data.partialMiasma)) return false;
    for (const pair of data.partialMiasma) {
      if (
        !Array.isArray(pair) ||
        pair.length !== 2 ||
        !isNonNegInt(pair[0]) ||
        pair[0] >= tileCount ||
        !isNonNegInt(pair[1]) ||
        pair[1] > 1000
      ) {
        return false;
      }
    }
  }

  if (data.seaFogDeltas !== undefined) {
    if (!Array.isArray(data.seaFogDeltas)) return false;
    for (const pair of data.seaFogDeltas) {
      if (
        !Array.isArray(pair) ||
        pair.length !== 2 ||
        !isNonNegInt(pair[0]) ||
        pair[0] >= tileCount ||
        !isNonNegInt(pair[1]) ||
        pair[1] > 1000
      ) {
        return false;
      }
    }
  }

  if (!Array.isArray(data.tileFlagDeltas)) return false;
  for (const pair of data.tileFlagDeltas) {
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

  if (!Array.isArray(data.clearedObstacleTiles)) return false;
  for (const idx of data.clearedObstacleTiles) {
    if (!isNonNegInt(idx) || idx >= tileCount) return false;
  }

  if (!Array.isArray(data.addedObstacles)) return false;
  for (const rec of data.addedObstacles) {
    if (
      !Array.isArray(rec) ||
      rec.length !== 4 ||
      !isNonNegInt(rec[0]) ||
      rec[0] >= wc.width ||
      !isNonNegInt(rec[1]) ||
      rec[1] >= wc.height ||
      typeof rec[2] !== 'string' ||
      !V3_OBSTACLES.has(rec[2]) ||
      !isPosNum(rec[3])
    ) {
      return false;
    }
  }

  // Buildings
  if (!Array.isArray(data.buildings)) return false;
  for (const b of data.buildings) {
    if (!isRecord(b)) return false;
    if (
      !isPosInt(b.id) ||
      typeof b.defId !== 'string' ||
      !V3_BUILDINGS.has(b.defId) ||
      !isNonNegInt(b.tx) ||
      b.tx >= wc.width ||
      !isNonNegInt(b.ty) ||
      b.ty >= wc.height ||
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
      !V3_TARGETING.has(b.targeting) ||
      !Array.isArray(b.assignedVillagerIds)
    ) {
      return false;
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
      !V3_CROPS.has(c.cropId) ||
      !isNonNegInt(c.tx) ||
      c.tx >= wc.width ||
      !isNonNegInt(c.ty) ||
      c.ty >= wc.height ||
      !isNonNegNum(c.growth) ||
      !isBool(c.wateredToday) ||
      !isBool(c.wateredBonus) ||
      !isNonNegNum(c.perennialCooldown)
    ) {
      return false;
    }
  }

  // Shrines
  if (!Array.isArray(data.shrines)) return false;
  for (const sh of data.shrines) {
    if (!isRecord(sh)) return false;
    if (
      !isPosInt(sh.id) ||
      typeof sh.shrineId !== 'string' ||
      !V3_SHRINES.has(sh.shrineId) ||
      typeof sh.biomeId !== 'string' ||
      !V3_BIOMES.has(sh.biomeId) ||
      !isNonNegInt(sh.tx) ||
      sh.tx >= wc.width ||
      !isNonNegInt(sh.ty) ||
      sh.ty >= wc.height ||
      !isBool(sh.discovered) ||
      !isBool(sh.cleansed) ||
      !isBool(sh.usedToday) ||
      !isNonNegNum(sh.pulseTimer)
    ) {
      return false;
    }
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
      !V3_TRAITS.has(v.traits[0]) ||
      typeof v.traits[1] !== 'string' ||
      !V3_TRAITS.has(v.traits[1]) ||
      typeof v.preferredJob !== 'string' ||
      !V3_JOBS.has(v.preferredJob) ||
      typeof v.favoriteGift !== 'string' ||
      !V3_RESOURCES.has(v.favoriteGift) ||
      !isFiniteNum(v.x) ||
      !isFiniteNum(v.y) ||
      !isFiniteNum(v.facingX) ||
      (v.homeId !== null && !isPosInt(v.homeId)) ||
      (v.jobId !== null && (typeof v.jobId !== 'string' || !V3_JOBS.has(v.jobId))) ||
      (v.workplaceId !== null && !isPosInt(v.workplaceId)) ||
      typeof v.scheduleBlock !== 'string' ||
      !V3_SCHEDULE_BLOCKS.has(v.scheduleBlock) ||
      typeof v.taskKind !== 'string' ||
      !V3_TASK_KINDS.has(v.taskKind) ||
      !isFiniteNum(v.taskTargetX) ||
      !isFiniteNum(v.taskTargetY) ||
      !isNonNegNum(v.taskTimer) ||
      !isBool(v.indoors) ||
      !isNonNegNum(v.warmth) ||
      !isNonNegNum(v.rest) ||
      !isNonNegNum(v.social) ||
      typeof v.mood !== 'string' ||
      !V3_MOODS.has(v.mood) ||
      !isNonNegNum(v.spookedTimer) ||
      !isNonNegNum(v.playerFriendship) ||
      !isBool(v.chattedToday) ||
      !isBool(v.giftedToday) ||
      !isBool(v.perkUnlocked) ||
      !isRecord(v.bonds) ||
      (v.activeFavor !== null && !validateV3Favor(v.activeFavor)) ||
      (v.speechTopic !== null &&
        (typeof v.speechTopic !== 'string' || !V3_SPEECH_TOPICS.has(v.speechTopic))) ||
      !isNonNegNum(v.speechTimer)
    ) {
      return false;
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
      !V3_TRAITS.has(pv.traits[0]) ||
      typeof pv.traits[1] !== 'string' ||
      !V3_TRAITS.has(pv.traits[1]) ||
      typeof pv.preferredJob !== 'string' ||
      !V3_JOBS.has(pv.preferredJob) ||
      typeof pv.favoriteGift !== 'string' ||
      !V3_RESOURCES.has(pv.favoriteGift) ||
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
      !V3_PETS.has(p.petId) ||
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
      !V3_PET_BEHAVIORS.has(p.behaviorState) ||
      !isNonNegNum(p.behaviorTimer) ||
      !isNonNegNum(p.perkCooldown)
    ) {
      return false;
    }
  }

  // Enemies
  if (!Array.isArray(data.enemies)) return false;
  for (const e of data.enemies) {
    if (!isRecord(e)) return false;
    if (
      !isPosInt(e.id) ||
      typeof e.defId !== 'string' ||
      !V3_ENEMIES.has(e.defId) ||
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
  }

  // Projectiles
  if (!Array.isArray(data.projectiles)) return false;
  for (const pr of data.projectiles) {
    if (!isRecord(pr)) return false;
    if (
      !isPosInt(pr.id) ||
      typeof pr.kind !== 'string' ||
      !V3_PROJECTILE_KINDS.has(pr.kind) ||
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
  }

  // Wave Queue
  if (!Array.isArray(data.waveQueue)) return false;
  for (const entry of data.waveQueue) {
    if (!isRecord(entry)) return false;
    if (
      !isNonNegNum(entry.delay) ||
      typeof entry.enemyDefId !== 'string' ||
      !V3_ENEMIES.has(entry.enemyDefId) ||
      !isNonNegInt(entry.sectorIdx) ||
      !isNonNegInt(entry.spawnTileIdx) ||
      entry.spawnTileIdx >= tileCount
    ) {
      return false;
    }
  }

  return true;
}
