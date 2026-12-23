export const COLS = 9;
export const ROWS = 11;
export const SAVE_VERSION = 1;

export interface GridCoord {
  readonly col: number;
  readonly row: number;
}

export const CABIN_TILES: readonly GridCoord[] = [
  { col: 3, row: 4 },
  { col: 4, row: 4 },
  { col: 5, row: 4 },
  { col: 3, row: 5 },
  { col: 4, row: 5 },
  { col: 5, row: 5 },
];

export const FOREST_GATES: readonly GridCoord[] = [
  { col: 4, row: 0 },
  { col: 0, row: 5 },
  { col: 8, row: 5 },
  { col: 4, row: 10 },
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

export type WarmthTier = 'toasty' | 'cozy' | 'chilly';

export type ProjectileKind = 'candle' | 'cannon' | 'lantern' | 'spark' | 'cabin_ward';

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
  | 'toast';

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
}

export interface Tile {
  col: number;
  row: number;
  kind: TileKind;
  tilled: boolean;
  obstacle: ObstacleInstance | null;
  crop: CropInstance | null;
  structure: StructureInstance | null;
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
  value?: number;
}

export interface ActionResult {
  ok: boolean;
  reason?: string;
}

export interface LightSource {
  x: number;
  y: number;
  radius: number;
  color: string;
  flicker: number;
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
  day: number;
  phase: Phase;
  dayTimeLeft: number;
  dayDuration: number;
  dayPaused: boolean;
  nightSpeed: 1 | 2;
  selectedSeed: CropType;
  resources: Resources;
  inventory: Inventory;
  seeds: SeedInventory;
  energy: number;
  maxEnergy: number;
  cabin: CabinState;
  cat: CatState;
  buffs: ActiveBuffs;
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
