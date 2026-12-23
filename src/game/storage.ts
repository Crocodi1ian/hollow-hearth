import {
  COLS,
  CropType,
  GameState,
  MonsterType,
  ObstacleType,
  Phase,
  ROWS,
  SAVE_VERSION,
  StructureType,
  TileKind,
} from './types.ts';

export const SAVE_KEY = 'hollow_hearth_save_v1';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const VALID_PHASES = new Set<Phase>(['day', 'night', 'dawn_summary']);
const VALID_CROPS = new Set<CropType>(['pumpkin', 'wispberry', 'boneturnip', 'moonbloom']);
const VALID_STRUCTURES = new Set<StructureType>([
  'candle',
  'pumpkin_cannon',
  'bramble_snare',
  'lantern_spire',
  'salt_bell',
  'fence',
  'torch',
  'scarecrow',
]);
const VALID_OBSTACLES = new Set<ObstacleType>(['wood', 'stone', 'bramble']);
const VALID_TILE_KINDS = new Set<TileKind>(['forest', 'gate', 'cabin', 'clearing', 'porch_path']);
const VALID_MONSTERS = new Set<MonsterType>(['imp', 'bat', 'mimic', 'wisp', 'hound', 'stag_boss']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNum(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNonNegNum(value: unknown): value is number {
  return isFiniteNum(value) && value >= 0;
}

function isBool(value: unknown): value is boolean {
  return typeof value === 'boolean';
}

function validateTile(tile: unknown, expectedCol: number, expectedRow: number): boolean {
  if (!isRecord(tile)) return false;
  if (tile.col !== expectedCol || tile.row !== expectedRow) return false;
  if (typeof tile.kind !== 'string' || !VALID_TILE_KINDS.has(tile.kind as TileKind)) return false;
  if (!isBool(tile.tilled)) return false;
  if (!isNonNegNum(tile.decorVariant)) return false;

  if (tile.obstacle !== null) {
    if (!isRecord(tile.obstacle)) return false;
    if (
      typeof tile.obstacle.type !== 'string' ||
      !VALID_OBSTACLES.has(tile.obstacle.type as ObstacleType)
    ) {
      return false;
    }
    if (!isNonNegNum(tile.obstacle.hp) || !isNonNegNum(tile.obstacle.maxHp)) return false;
  }

  if (tile.crop !== null) {
    if (!isRecord(tile.crop)) return false;
    if (typeof tile.crop.type !== 'string' || !VALID_CROPS.has(tile.crop.type as CropType)) {
      return false;
    }
    if (!isNonNegNum(tile.crop.growth) || !isNonNegNum(tile.crop.maxGrowth)) return false;
    if (!isBool(tile.crop.watered) || !isBool(tile.crop.wateredBonus)) return false;
  }

  if (tile.structure !== null) {
    if (!isRecord(tile.structure)) return false;
    if (
      typeof tile.structure.type !== 'string' ||
      !VALID_STRUCTURES.has(tile.structure.type as StructureType)
    ) {
      return false;
    }
    if (
      !isFiniteNum(tile.structure.id) ||
      !isFiniteNum(tile.structure.level) ||
      tile.structure.level < 1 ||
      tile.structure.level > 3 ||
      !isNonNegNum(tile.structure.hp) ||
      !isNonNegNum(tile.structure.maxHp) ||
      !isNonNegNum(tile.structure.cooldown) ||
      !isFiniteNum(tile.structure.lastAngle) ||
      !isNonNegNum(tile.structure.pulseTimer)
    ) {
      return false;
    }
  }

  return true;
}

function validateGameState(data: unknown): data is GameState {
  if (!isRecord(data)) return false;
  if (data.version !== SAVE_VERSION) return false;
  if (!isFiniteNum(data.rngState) || !isFiniteNum(data.nextEntityId)) return false;
  if (!isFiniteNum(data.day) || data.day < 1) return false;
  if (typeof data.phase !== 'string' || !VALID_PHASES.has(data.phase as Phase)) return false;
  if (!isNonNegNum(data.dayTimeLeft) || !isNonNegNum(data.dayDuration)) return false;
  if (!isBool(data.dayPaused)) return false;
  if (data.nightSpeed !== 1 && data.nightSpeed !== 2) return false;
  if (typeof data.selectedSeed !== 'string' || !VALID_CROPS.has(data.selectedSeed as CropType)) {
    return false;
  }
  if (!isNonNegNum(data.energy) || !isNonNegNum(data.maxEnergy)) return false;
  if (!isNonNegNum(data.sparkCooldown)) return false;
  if (!isNonNegNum(data.totalNightsSurvived) || !isNonNegNum(data.totalMonstersDefeated)) {
    return false;
  }
  if (!isBool(data.trophyUnlocked)) return false;

  // Resources
  if (!isRecord(data.resources)) return false;
  if (
    !isNonNegNum(data.resources.wood) ||
    !isNonNegNum(data.resources.stone) ||
    !isNonNegNum(data.resources.embers)
  ) {
    return false;
  }

  // Inventory
  if (!isRecord(data.inventory)) return false;
  if (
    !isNonNegNum(data.inventory.pumpkins) ||
    !isNonNegNum(data.inventory.ghostberries) ||
    !isNonNegNum(data.inventory.boneturnips) ||
    !isNonNegNum(data.inventory.moonblooms)
  ) {
    return false;
  }

  // Seeds
  if (!isRecord(data.seeds)) return false;
  if (
    !isNonNegNum(data.seeds.pumpkin) ||
    !isNonNegNum(data.seeds.wispberry) ||
    !isNonNegNum(data.seeds.boneturnip) ||
    !isNonNegNum(data.seeds.moonbloom)
  ) {
    return false;
  }

  // Cabin
  if (!isRecord(data.cabin)) return false;
  if (
    !isFiniteNum(data.cabin.level) ||
    data.cabin.level < 1 ||
    data.cabin.level > 4 ||
    !isNonNegNum(data.cabin.hp) ||
    !isNonNegNum(data.cabin.maxHp) ||
    !isNonNegNum(data.cabin.warmth) ||
    !isNonNegNum(data.cabin.maxWarmth) ||
    !isNonNegNum(data.cabin.wardCooldown)
  ) {
    return false;
  }

  // Cat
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

  // Buffs
  if (!isRecord(data.buffs)) return false;
  if (
    !isBool(data.buffs.ciderBuff) ||
    !isBool(data.buffs.catZoomies) ||
    !isBool(data.buffs.incenseBuff)
  ) {
    return false;
  }

  // NightStats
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

  // Grid validation
  if (!Array.isArray(data.tiles) || data.tiles.length !== ROWS) return false;
  for (let r = 0; r < ROWS; r++) {
    const row = data.tiles[r];
    if (!Array.isArray(row) || row.length !== COLS) return false;
    for (let c = 0; c < COLS; c++) {
      if (!validateTile(row[c], c, r)) return false;
    }
  }

  // Arrays validation
  if (
    !Array.isArray(data.monsters) ||
    !Array.isArray(data.projectiles) ||
    !Array.isArray(data.drops) ||
    !Array.isArray(data.waveQueue)
  ) {
    return false;
  }

  for (const m of data.monsters) {
    if (!isRecord(m)) return false;
    if (typeof m.type !== 'string' || !VALID_MONSTERS.has(m.type as MonsterType)) return false;
    if (!isFiniteNum(m.x) || !isFiniteNum(m.y) || !isFiniteNum(m.hp) || !isFiniteNum(m.maxHp)) {
      return false;
    }
  }

  for (const entry of data.waveQueue) {
    if (!isRecord(entry)) return false;
    if (typeof entry.type !== 'string' || !VALID_MONSTERS.has(entry.type as MonsterType)) {
      return false;
    }
    if (!isNonNegNum(entry.delay) || !isNonNegNum(entry.gateIndex)) return false;
  }

  return true;
}

export function serializeState(state: GameState): string {
  const cleanState: GameState = {
    ...state,
    events: [],
  };
  return JSON.stringify(cleanState);
}

export function deserializeState(raw: string): GameState | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!validateGameState(parsed)) {
      return null;
    }
    parsed.events = [];
    return parsed;
  } catch {
    return null;
  }
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return globalThis.localStorage as StorageLike;
    }
  } catch {
    return null;
  }
  return null;
}

export function saveToStorage(state: GameState, storage?: StorageLike): boolean {
  const target = storage ?? getDefaultStorage();
  if (!target) return false;
  try {
    target.setItem(SAVE_KEY, serializeState(state));
    return true;
  } catch {
    return false;
  }
}

export function loadFromStorage(storage?: StorageLike): GameState | null {
  const target = storage ?? getDefaultStorage();
  if (!target) return null;
  try {
    const raw = target.getItem(SAVE_KEY);
    if (raw === null) return null;
    return deserializeState(raw);
  } catch {
    return null;
  }
}

export function clearStorage(storage?: StorageLike): void {
  const target = storage ?? getDefaultStorage();
  if (!target) return;
  try {
    target.removeItem(SAVE_KEY);
  } catch {
    // Ignore storage access errors
  }
}
