export const COLS = 19;
export const ROWS = 15;
export const SAVE_VERSION = 2;

export const V1_COLS = 9;
export const V1_ROWS = 11;
export const V1_OFFSET_COL = 5;
export const V1_OFFSET_ROW = 2;

export interface GridCoord {
  readonly col: number;
  readonly row: number;
}

export type GateDirection = 'north' | 'west' | 'east' | 'south';

export interface ForestGate extends GridCoord {
  readonly index: number;
  readonly direction: GateDirection;
  readonly label: string;
}

export const CABIN_BOUNDS = {
  minCol: 8,
  maxCol: 11,
  minRow: 6,
  maxRow: 8,
  centerX: 9.5,
  centerY: 7.0,
} as const;

export const CABIN_TILES: readonly GridCoord[] = [
  { col: 8, row: 6 },
  { col: 9, row: 6 },
  { col: 10, row: 6 },
  { col: 8, row: 7 },
  { col: 9, row: 7 },
  { col: 10, row: 7 },
];

export const PORCH_PATH_TILES: readonly GridCoord[] = [
  { col: 9, row: 8 },
  { col: 9, row: 9 },
];

export const CAT_HOME = { x: 8.55, y: 7.95 } as const;
export const STARTER_TORCH_COORD: GridCoord = { col: 7, row: 7 };

export const FOREST_GATES: readonly ForestGate[] = [
  { index: 0, col: 9, row: 0, direction: 'north', label: 'North Trail' },
  { index: 1, col: 0, row: 7, direction: 'west', label: 'West Trail' },
  { index: 2, col: 18, row: 7, direction: 'east', label: 'East Trail' },
  { index: 3, col: 9, row: 14, direction: 'south', label: 'South Trail' },
];

export type Phase = 'day' | 'night' | 'dawn_summary';

export type CropType = 'pumpkin' | 'wispberry' | 'boneturnip' | 'moonbloom';

export type StructureType =
  | 'candle'
  | 'pumpkin_cannon'
  | 'bramble_snare'
  | 'lantern_spire'
  | 'salt_bell'
  | 'fence'
  | 'torch'
  | 'scarecrow';

export type ObstacleType = 'wood' | 'stone' | 'bramble';

export type MonsterType = 'imp' | 'bat' | 'mimic' | 'wisp' | 'hound' | 'stag_boss';

export type BrewType = 'cider' | 'jam' | 'incense';

export type TileKind = 'forest' | 'gate' | 'cabin' | 'clearing' | 'porch_path';

export type TileBiome = 'homestead' | 'meadow' | 'fertile_glade' | 'deep_woods' | 'forest_edge';

export type LandmarkType = 'wishing_well' | 'waystone' | 'berry_thicket' | 'hollow_stump';

export type TowerTargeting = 'closest' | 'strongest' | 'fastest';

export type NightModifier = 'none' | 'harvest_moon' | 'blood_moon';

export type LightSourceKind = 'cabin' | 'structure' | 'crop' | 'landmark' | 'projectile';

export type WarmthTier = 'toasty' | 'cozy' | 'chilly';

export type ProjectileKind = 'candle' | 'cannon' | 'lantern' | 'spark' | 'cabin_ward';

export type OnboardingStep =
  | 'harvest_crop'
  | 'plant_and_water'
  | 'clear_obstacle'
  | 'pet_cat'
  | 'build_tower'
  | 'start_night'
  | 'cast_spark'
  | 'day2_expand'
  | 'complete';

export interface OnboardingState {
  active: boolean;
  step: OnboardingStep;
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

export type GameEventKind =
  | 'chop'
  | 'mine'
  | 'clear_bramble'
  | 'till'
  | 'plant'
  | 'water'
  | 'harvest'
  | 'build'
  | 'upgrade'
  | 'salvage'
  | 'stoke'
  | 'repair'
  | 'cabin_upgrade'
  | 'brew'
  | 'pet_cat'
  | 'tower_fire'
  | 'bell_ring'
  | 'snare_pulse'
  | 'spark_cast'
  | 'monster_hit'
  | 'monster_die'
  | 'fence_hit'
  | 'cabin_hit'
  | 'drop_collect'
  | 'night_start'
  | 'dawn'
  | 'boss_spawn'
  | 'landmark_restore'
  | 'landmark_use'
  | 'onboarding_step'
  | 'toast';

export type ActionReason =
  | 'out_of_bounds'
  | 'dawn_summary_active'
  | 'not_day'
  | 'not_night'
  | 'not_dawn_summary'
  | 'not_interactive'
  | 'cabin_level_required'
  | 'invalid_tile'
  | 'obstacle_present'
  | 'crop_present'
  | 'occupied'
  | 'landmark_present'
  | 'monster_present'
  | 'blocks_path'
  | 'no_energy'
  | 'no_seeds'
  | 'insufficient_resources'
  | 'no_structure'
  | 'no_landmark'
  | 'landmark_already_restored'
  | 'landmark_not_restored'
  | 'landmark_already_used'
  | 'landmark_passive'
  | 'max_level'
  | 'already_active'
  | 'already_full_hp'
  | 'already_full_warmth'
  | 'already_watered'
  | 'cooldown'
  | 'no_target'
  | 'open_cabin'
  | 'inspect_structure'
  | 'inspect_landmark'
  | 'landmark_restored'
  | 'landmark_used'
  | 'obstacle_cleared'
  | 'obstacle_damaged'
  | 'harvested'
  | 'watered'
  | 'tilled'
  | 'planted'
  | 'collected_drops'
  | 'spark_fired'
  | 'first_pet_bonus'
  | 'purr';

export interface ResourceCost {
  wood?: number;
  stone?: number;
  embers?: number;
  pumpkins?: number;
  ghostberries?: number;
  moonblooms?: number;
}

export interface Resources {
  wood: number;
  stone: number;
  embers: number;
}

export interface Inventory {
  pumpkins: number;
  ghostberries: number;
  boneturnips: number;
  moonblooms: number;
}

export type SeedInventory = Record<CropType, number>;

export interface ObstacleInstance {
  type: ObstacleType;
  hp: number;
  maxHp: number;
}

export interface CropInstance {
  type: CropType;
  growth: number;
  maxGrowth: number;
  watered: boolean;
  wateredBonus: boolean;
}

export interface StructureInstance {
  id: number;
  type: StructureType;
  level: number;
  hp: number;
  maxHp: number;
  cooldown: number;
  lastAngle: number;
  pulseTimer: number;
  targeting: TowerTargeting;
}

export interface LandmarkInstance {
  type: LandmarkType;
  restored: boolean;
  usedToday: boolean;
  pulseTimer: number;
}

export interface Tile {
  col: number;
  row: number;
  kind: TileKind;
  biome: TileBiome;
  tilled: boolean;
  obstacle: ObstacleInstance | null;
  crop: CropInstance | null;
  structure: StructureInstance | null;
  landmark: LandmarkInstance | null;
  decorVariant: number;
}

export interface Monster {
  id: number;
  type: MonsterType;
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

export interface Projectile {
  id: number;
  kind: ProjectileKind;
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

export interface EmberDrop {
  id: number;
  x: number;
  y: number;
  embers: number;
  wood: number;
  stone: number;
  age: number;
}

export interface WaveSpawnEntry {
  delay: number;
  type: MonsterType;
  gateIndex: number;
}

export interface DawnSummary {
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

export interface GameEvent {
  id: number;
  kind: GameEventKind;
  x?: number;
  y?: number;
  targetX?: number;
  targetY?: number;
  text?: string;
  color?: string;
  structureType?: StructureType;
  monsterType?: MonsterType;
  landmarkType?: LandmarkType;
  value?: number;
}

export interface ActionResult {
  ok: boolean;
  reason?: ActionReason;
}

export interface LightSource {
  x: number;
  y: number;
  radius: number;
  color: string;
  flicker: number;
  sourceKind: LightSourceKind;
}

export interface CabinState {
  level: number;
  hp: number;
  maxHp: number;
  warmth: number;
  maxWarmth: number;
  wardCooldown: number;
}

export interface CatState {
  x: number;
  y: number;
  homeX: number;
  homeY: number;
  pettedToday: boolean;
  moodTimer: number;
  attackCooldown: number;
  facingX: number;
}

export interface ActiveBuffs {
  ciderBuff: boolean;
  catZoomies: boolean;
  incenseBuff: boolean;
}

export interface NightStats {
  elapsed: number;
  monstersDefeated: number;
  embersCollected: number;
  bossDefeated: boolean;
  totalWaveMonsters: number;
}

export interface GameState {
  version: number;
  rngState: number;
  nextEntityId: number;
  gridVersion: number;
  day: number;
  phase: Phase;
  dayTimeLeft: number;
  dayDuration: number;
  dayPaused: boolean;
  nightPaused: boolean;
  nightSpeed: 1 | 2;
  nightModifier: NightModifier;
  selectedSeed: CropType;
  resources: Resources;
  inventory: Inventory;
  seeds: SeedInventory;
  energy: number;
  maxEnergy: number;
  cabin: CabinState;
  cat: CatState;
  buffs: ActiveBuffs;
  onboarding: OnboardingState;
  tiles: Tile[][];
  monsters: Monster[];
  projectiles: Projectile[];
  drops: EmberDrop[];
  waveQueue: WaveSpawnEntry[];
  nightStats: NightStats;
  sparkCooldown: number;
  totalNightsSurvived: number;
  totalMonstersDefeated: number;
  trophyUnlocked: boolean;
  lastDawnSummary: DawnSummary | null;
  events: GameEvent[];
}
