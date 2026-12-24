import {
  CABIN_TIERS,
  createDefaultOnboardingState,
  createInitialState,
  DAY_DURATION_SECONDS,
  getNightModifier,
  isReservedTrailTile,
  STRUCTURE_DEFS,
} from './config.ts';
import {
  COLS,
  CropType,
  GameState,
  LandmarkType,
  MonsterType,
  NightModifier,
  ObstacleType,
  OnboardingStep,
  Phase,
  ProjectileKind,
  ROWS,
  SAVE_VERSION,
  StructureType,
  TileBiome,
  TileKind,
  TowerTargeting,
  V1_COLS,
  V1_OFFSET_COL,
  V1_OFFSET_ROW,
  V1_ROWS,
} from './types.ts';

export const SAVE_KEY = 'hollow_hearth_save_v2';
export const LEGACY_SAVE_KEY = 'hollow_hearth_save_v1';
export const SAVE_CODE_PREFIX = 'HH2:';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const BASE64URL_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const BASE64URL_DECODE_TABLE = (() => {
  const table = new Int16Array(128);
  table.fill(-1);
  for (let i = 0; i < BASE64URL_ALPHABET.length; i++) {
    table[BASE64URL_ALPHABET.charCodeAt(i)] = i;
  }
  return table;
})();

function bytesToBase64Url(bytes: Uint8Array): string {
  const len = bytes.length;
  const parts: string[] = [];
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const hasB1 = i + 1 < len;
    const hasB2 = i + 2 < len;
    const b1 = hasB1 ? bytes[i + 1] : 0;
    const b2 = hasB2 ? bytes[i + 2] : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;

    parts.push(BASE64URL_ALPHABET[(triple >>> 18) & 63]);
    parts.push(BASE64URL_ALPHABET[(triple >>> 12) & 63]);
    if (hasB1) {
      parts.push(BASE64URL_ALPHABET[(triple >>> 6) & 63]);
    }
    if (hasB2) {
      parts.push(BASE64URL_ALPHABET[triple & 63]);
    }
  }
  return parts.join('');
}

function base64UrlToBytes(encoded: string): Uint8Array | null {
  // Accept optional trailing '=' padding and ignore line-wrap whitespace
  const clean = encoded.replace(/\s+/g, '').replace(/=+$/, '');
  const len = clean.length;
  if (len === 0 || len % 4 === 1) {
    return null;
  }

  const outLen = Math.floor((len * 3) / 4);
  const out = new Uint8Array(outLen);
  let outIdx = 0;

  for (let i = 0; i < len; i += 4) {
    const c0 = clean.charCodeAt(i);
    const c1 = clean.charCodeAt(i + 1);
    const hasC2 = i + 2 < len;
    const hasC3 = i + 3 < len;
    const c2 = hasC2 ? clean.charCodeAt(i + 2) : 0;
    const c3 = hasC3 ? clean.charCodeAt(i + 3) : 0;

    if (c0 >= 128 || c1 >= 128 || c2 >= 128 || c3 >= 128) {
      return null;
    }
    const v0 = BASE64URL_DECODE_TABLE[c0];
    const v1 = BASE64URL_DECODE_TABLE[c1];
    const v2 = hasC2 ? BASE64URL_DECODE_TABLE[c2] : 0;
    const v3 = hasC3 ? BASE64URL_DECODE_TABLE[c3] : 0;

    if (v0 < 0 || v1 < 0 || (hasC2 && v2 < 0) || (hasC3 && v3 < 0)) {
      return null;
    }

    const triple = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
    out[outIdx++] = (triple >>> 16) & 0xff;
    if (hasC2 && outIdx < outLen) {
      out[outIdx++] = (triple >>> 8) & 0xff;
    }
    if (hasC3 && outIdx < outLen) {
      out[outIdx++] = triple & 0xff;
    }
  }

  return out;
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
const VALID_BIOMES = new Set<TileBiome>([
  'homestead',
  'meadow',
  'fertile_glade',
  'deep_woods',
  'forest_edge',
]);
const VALID_LANDMARKS = new Set<LandmarkType>([
  'wishing_well',
  'waystone',
  'berry_thicket',
  'hollow_stump',
]);
const VALID_TARGETING = new Set<TowerTargeting>(['closest', 'strongest', 'fastest']);
const VALID_NIGHT_MODIFIERS = new Set<NightModifier>(['none', 'harvest_moon', 'blood_moon']);
const VALID_ONBOARDING_STEPS = new Set<OnboardingStep>([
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
const VALID_MONSTERS = new Set<MonsterType>(['imp', 'bat', 'mimic', 'wisp', 'hound', 'stag_boss']);
const VALID_PROJECTILE_KINDS = new Set<ProjectileKind>([
  'candle',
  'cannon',
  'lantern',
  'spark',
  'cabin_ward',
]);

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

function validateTileCommon(
  tile: unknown,
  expectedCol: number,
  expectedRow: number,
  requireV2Fields: boolean,
): boolean {
  if (!isRecord(tile)) return false;
  if (tile.col !== expectedCol || tile.row !== expectedRow) return false;
  if (typeof tile.kind !== 'string' || !VALID_TILE_KINDS.has(tile.kind as TileKind)) return false;
  if (!isBool(tile.tilled)) return false;
  if (!isNonNegNum(tile.decorVariant)) return false;

  if (requireV2Fields) {
    if (typeof tile.biome !== 'string' || !VALID_BIOMES.has(tile.biome as TileBiome)) return false;
    if (tile.landmark !== null) {
      if (!isRecord(tile.landmark)) return false;
      if (
        typeof tile.landmark.type !== 'string' ||
        !VALID_LANDMARKS.has(tile.landmark.type as LandmarkType)
      ) {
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
    if (
      typeof tile.obstacle.type !== 'string' ||
      !VALID_OBSTACLES.has(tile.obstacle.type as ObstacleType)
    ) {
      return false;
    }
    if (!isNonNegNum(tile.obstacle.hp) || !isPosNum(tile.obstacle.maxHp)) return false;
  }

  if (tile.crop !== null) {
    if (!isRecord(tile.crop)) return false;
    if (typeof tile.crop.type !== 'string' || !VALID_CROPS.has(tile.crop.type as CropType)) {
      return false;
    }
    if (!isNonNegNum(tile.crop.growth) || !isPosNum(tile.crop.maxGrowth)) return false;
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
    const maxLevel = STRUCTURE_DEFS[tile.structure.type as StructureType].maxLevel;
    if (
      !isInt(tile.structure.id) ||
      !isInt(tile.structure.level) ||
      tile.structure.level < 1 ||
      tile.structure.level > maxLevel ||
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
        !VALID_TARGETING.has(tile.structure.targeting as TowerTargeting)
      ) {
        return false;
      }
    }
  }

  return true;
}

function validateMonster(m: unknown): boolean {
  if (!isRecord(m)) return false;
  if (!isInt(m.id)) return false;
  if (typeof m.type !== 'string' || !VALID_MONSTERS.has(m.type as MonsterType)) return false;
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

function validateProjectile(p: unknown): boolean {
  if (!isRecord(p)) return false;
  if (!isInt(p.id)) return false;
  if (typeof p.kind !== 'string' || !VALID_PROJECTILE_KINDS.has(p.kind as ProjectileKind)) {
    return false;
  }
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

function validateDrop(d: unknown): boolean {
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

function validateDawnSummary(summary: unknown): boolean {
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

function validateOnboarding(ob: unknown): boolean {
  if (!isRecord(ob)) return false;
  if (!isBool(ob.active) || !isBool(ob.dismissed)) return false;
  if (
    typeof ob.step !== 'string' ||
    !VALID_ONBOARDING_STEPS.has(ob.step as OnboardingStep)
  ) {
    return false;
  }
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

function validateBaseStateFields(data: Record<string, unknown>): boolean {
  if (!isFiniteNum(data.rngState) || !isInt(data.nextEntityId)) return false;
  if (!isPosInt(data.day)) return false;
  if (typeof data.phase !== 'string' || !VALID_PHASES.has(data.phase as Phase)) return false;
  if (!isNonNegNum(data.dayTimeLeft) || !isNonNegNum(data.dayDuration)) return false;
  if (!isBool(data.dayPaused)) return false;
  if (data.nightSpeed !== 1 && data.nightSpeed !== 2) return false;
  if (typeof data.selectedSeed !== 'string' || !VALID_CROPS.has(data.selectedSeed as CropType)) {
    return false;
  }
  if (!isNonNegNum(data.energy) || !isPosNum(data.maxEnergy)) return false;
  if (!isNonNegNum(data.sparkCooldown)) return false;
  if (!isNonNegNum(data.totalNightsSurvived) || !isNonNegNum(data.totalMonstersDefeated)) {
    return false;
  }
  if (!isBool(data.trophyUnlocked)) return false;

  if (data.lastDawnSummary === null) {
    if (data.phase === 'dawn_summary') return false;
  } else if (!validateDawnSummary(data.lastDawnSummary)) {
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
    data.cabin.level > CABIN_TIERS.length ||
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
    if (!validateMonster(m)) return false;
  }
  for (const p of data.projectiles) {
    if (!validateProjectile(p)) return false;
  }
  for (const d of data.drops) {
    if (!validateDrop(d)) return false;
  }
  for (const entry of data.waveQueue) {
    if (!isRecord(entry)) return false;
    if (typeof entry.type !== 'string' || !VALID_MONSTERS.has(entry.type as MonsterType)) {
      return false;
    }
    if (!isNonNegNum(entry.delay) || !isNonNegInt(entry.gateIndex)) return false;
  }

  return true;
}

function validateV1GameState(data: unknown): data is Record<string, unknown> {
  if (!isRecord(data)) return false;
  if (data.version !== 1) return false;
  if (!validateBaseStateFields(data)) return false;

  if (!Array.isArray(data.tiles) || data.tiles.length !== V1_ROWS) return false;
  for (let r = 0; r < V1_ROWS; r++) {
    const row = data.tiles[r];
    if (!Array.isArray(row) || row.length !== V1_COLS) return false;
    for (let c = 0; c < V1_COLS; c++) {
      if (!validateTileCommon(row[c], c, r, false)) return false;
    }
  }
  return true;
}

function validateV2GameState(data: unknown): data is GameState {
  if (!isRecord(data)) return false;
  if (data.version !== SAVE_VERSION) return false;
  if (!validateBaseStateFields(data)) return false;

  if (!isPosInt(data.gridVersion)) return false;
  if (!isBool(data.nightPaused)) return false;
  if (
    typeof data.nightModifier !== 'string' ||
    !VALID_NIGHT_MODIFIERS.has(data.nightModifier as NightModifier)
  ) {
    return false;
  }
  if (!validateOnboarding(data.onboarding)) return false;

  if (!Array.isArray(data.tiles) || data.tiles.length !== ROWS) return false;
  for (let r = 0; r < ROWS; r++) {
    const row = data.tiles[r];
    if (!Array.isArray(row) || row.length !== COLS) return false;
    for (let c = 0; c < COLS; c++) {
      if (!validateTileCommon(row[c], c, r, true)) return false;
    }
  }
  return true;
}

function migrateV1ToV2(v1: Record<string, unknown>): GameState | null {
  const rngSeed = typeof v1.rngState === 'number' ? v1.rngState | 0 : 20261031;
  const base = createInitialState(rngSeed);

  // 1. Clear generated content in the embedded v1 interior core (cols 6..12, rows 3..11)
  for (let r1 = 1; r1 < V1_ROWS - 1; r1++) {
    for (let c1 = 1; c1 < V1_COLS - 1; c1++) {
      const dst = base.tiles[r1 + V1_OFFSET_ROW][c1 + V1_OFFSET_COL];
      dst.tilled = false;
      dst.obstacle = null;
      dst.crop = null;
      dst.structure = null;
    }
  }

  // 2. Copy all v1 interior tiles into (+5, +2), preserving structures/crops/obstacles/tilled
  const v1Tiles = v1.tiles as Array<Array<Record<string, unknown>>>;
  let hasAnyDefenseTower = false;
  let maxIdSeen = (v1.nextEntityId as number) || 1;

  for (let r1 = 1; r1 < V1_ROWS - 1; r1++) {
    for (let c1 = 1; c1 < V1_COLS - 1; c1++) {
      const src = v1Tiles[r1][c1];
      const dst = base.tiles[r1 + V1_OFFSET_ROW][c1 + V1_OFFSET_COL];

      dst.tilled = Boolean(src.tilled);
      dst.decorVariant = Number(src.decorVariant) || 0;
      if (src.obstacle && isRecord(src.obstacle)) {
        dst.obstacle = {
          type: src.obstacle.type as ObstacleType,
          hp: Number(src.obstacle.hp),
          maxHp: Number(src.obstacle.maxHp),
        };
      } else {
        dst.obstacle = null;
      }

      if (src.crop && isRecord(src.crop)) {
        dst.crop = {
          type: src.crop.type as CropType,
          growth: Number(src.crop.growth),
          maxGrowth: Number(src.crop.maxGrowth),
          watered: Boolean(src.crop.watered),
          wateredBonus: Boolean(src.crop.wateredBonus),
        };
      } else {
        dst.crop = null;
      }

      if (src.structure && isRecord(src.structure)) {
        const sType = src.structure.type as StructureType;
        if (STRUCTURE_DEFS[sType]?.category === 'tower') {
          hasAnyDefenseTower = true;
        }
        const sId = Number(src.structure.id);
        if (sId >= maxIdSeen) maxIdSeen = sId + 1;
        dst.structure = {
          id: sId,
          type: sType,
          level: Number(src.structure.level),
          hp: Number(src.structure.hp),
          maxHp: Number(src.structure.maxHp),
          cooldown: Number(src.structure.cooldown),
          lastAngle: Number(src.structure.lastAngle),
          pulseTimer: Number(src.structure.pulseTimer),
          targeting: 'closest',
        };
      }
    }
  }

  // 3. Ensure all outer cardinal trails remain clear of obstacles for open pathfinding
  for (let r = 1; r < ROWS - 1; r++) {
    for (let c = 1; c < COLS - 1; c++) {
      if (isReservedTrailTile(c, r)) {
        // Only clear newly generated outer obstacles outside the embedded v1 interior
        const inEmbeddedCore =
          c >= 1 + V1_OFFSET_COL &&
          c <= V1_COLS - 2 + V1_OFFSET_COL &&
          r >= 1 + V1_OFFSET_ROW &&
          r <= V1_ROWS - 2 + V1_OFFSET_ROW;
        if (!inEmbeddedCore) {
          base.tiles[r][c].obstacle = null;
        }
      }
    }
  }

  // 4. Translate world coordinates for cat, monsters, projectiles & drops by (+5, +2)
  const v1Cat = v1.cat as Record<string, unknown>;
  const v1Cabin = v1.cabin as Record<string, unknown>;
  const cabinLevel = Number(v1Cabin.level);
  const v2Tier = CABIN_TIERS[Math.max(0, Math.min(CABIN_TIERS.length - 1, cabinLevel - 1))];
  const oldMaxEnergy = Number(v1.maxEnergy);
  const newMaxEnergy = Math.max(oldMaxEnergy, v2Tier.maxEnergy);
  const energyDelta = Math.max(0, newMaxEnergy - oldMaxEnergy);
  const migratedEnergy = Math.min(newMaxEnergy, Number(v1.energy) + energyDelta);

  const day = Number(v1.day);
  const totalNightsSurvived = Number(v1.totalNightsSurvived);
  const phase = v1.phase as Phase;

  const isVeteran = day > 1 || totalNightsSurvived > 0;
  const onboarding = createDefaultOnboardingState(isVeteran);
  if (!isVeteran) {
    if (Boolean(v1Cat.pettedToday)) onboarding.completedFlags.pettedCat = true;
    if (hasAnyDefenseTower) onboarding.completedFlags.builtTower = true;
    if (phase === 'night') {
      onboarding.completedFlags.startedNight = true;
      onboarding.step = 'cast_spark';
    } else if (phase === 'dawn_summary') {
      onboarding.step = 'day2_expand';
    }
  }

  const shiftedMonsters = (v1.monsters as Array<Record<string, unknown>>).map((m) => ({
    id: Number(m.id),
    type: m.type as MonsterType,
    x: Number(m.x) + V1_OFFSET_COL,
    y: Number(m.y) + V1_OFFSET_ROW,
    hp: Number(m.hp),
    maxHp: Number(m.maxHp),
    speed: Number(m.speed),
    damage: Number(m.damage),
    flying: Boolean(m.flying),
    attackCooldown: Number(m.attackCooldown),
    slowTimer: Number(m.slowTimer),
    slowAmount: Number(m.slowAmount),
    stunTimer: Number(m.stunTimer),
    summonTimer: Number(m.summonTimer),
    hitFlash: Number(m.hitFlash),
    facingX: Number(m.facingX),
    facingY: Number(m.facingY),
  }));

  const shiftedProjectiles = (v1.projectiles as Array<Record<string, unknown>>).map((p) => ({
    id: Number(p.id),
    kind: p.kind as ProjectileKind,
    x: Number(p.x) + V1_OFFSET_COL,
    y: Number(p.y) + V1_OFFSET_ROW,
    targetX: Number(p.targetX) + V1_OFFSET_COL,
    targetY: Number(p.targetY) + V1_OFFSET_ROW,
    targetId: p.targetId === null ? null : Number(p.targetId),
    speed: Number(p.speed),
    damage: Number(p.damage),
    splashRadius: Number(p.splashRadius),
    homing: Boolean(p.homing),
    antiWispMultiplier: Number(p.antiWispMultiplier),
    color: String(p.color),
  }));

  const shiftedDrops = (v1.drops as Array<Record<string, unknown>>).map((d) => ({
    id: Number(d.id),
    x: Number(d.x) + V1_OFFSET_COL,
    y: Number(d.y) + V1_OFFSET_ROW,
    embers: Number(d.embers),
    wood: Number(d.wood),
    stone: Number(d.stone),
    age: Number(d.age),
  }));

  const v1Resources = v1.resources as Record<string, number>;
  const v1Inventory = v1.inventory as Record<string, number>;
  const v1Seeds = v1.seeds as Record<CropType, number>;
  const v1Buffs = v1.buffs as Record<string, boolean>;
  const v1NightStats = v1.nightStats as Record<string, unknown>;

  const migrated: GameState = {
    ...base,
    version: SAVE_VERSION,
    rngState: Number(v1.rngState),
    nextEntityId: Math.max(base.nextEntityId, maxIdSeen),
    gridVersion: 1,
    day,
    phase,
    dayTimeLeft: Number(v1.dayTimeLeft),
    dayDuration: DAY_DURATION_SECONDS,
    dayPaused: Boolean(v1.dayPaused),
    nightPaused: false,
    nightSpeed: v1.nightSpeed === 2 ? 2 : 1,
    nightModifier: phase === 'night' ? getNightModifier(day) : 'none',
    selectedSeed: v1.selectedSeed as CropType,
    resources: {
      wood: v1Resources.wood,
      stone: v1Resources.stone,
      embers: v1Resources.embers,
    },
    inventory: {
      pumpkins: v1Inventory.pumpkins,
      ghostberries: v1Inventory.ghostberries,
      boneturnips: v1Inventory.boneturnips,
      moonblooms: v1Inventory.moonblooms,
    },
    seeds: {
      pumpkin: v1Seeds.pumpkin,
      wispberry: v1Seeds.wispberry,
      boneturnip: v1Seeds.boneturnip,
      moonbloom: v1Seeds.moonbloom,
    },
    energy: migratedEnergy,
    maxEnergy: newMaxEnergy,
    cabin: {
      level: cabinLevel,
      hp: Number(v1Cabin.hp),
      maxHp: Number(v1Cabin.maxHp),
      warmth: Number(v1Cabin.warmth),
      maxWarmth: Number(v1Cabin.maxWarmth),
      wardCooldown: Number(v1Cabin.wardCooldown),
    },
    cat: {
      x: Number(v1Cat.x) + V1_OFFSET_COL,
      y: Number(v1Cat.y) + V1_OFFSET_ROW,
      homeX: Number(v1Cat.homeX) + V1_OFFSET_COL,
      homeY: Number(v1Cat.homeY) + V1_OFFSET_ROW,
      pettedToday: Boolean(v1Cat.pettedToday),
      moodTimer: Number(v1Cat.moodTimer),
      attackCooldown: Number(v1Cat.attackCooldown),
      facingX: Number(v1Cat.facingX),
    },
    buffs: {
      ciderBuff: Boolean(v1Buffs.ciderBuff),
      catZoomies: Boolean(v1Buffs.catZoomies),
      incenseBuff: Boolean(v1Buffs.incenseBuff),
    },
    onboarding,
    monsters: shiftedMonsters,
    projectiles: shiftedProjectiles,
    drops: shiftedDrops,
    waveQueue: (v1.waveQueue as Array<Record<string, unknown>>).map((entry) => ({
      delay: Number(entry.delay),
      type: entry.type as MonsterType,
      gateIndex: Number(entry.gateIndex),
    })),
    nightStats: {
      elapsed: Number(v1NightStats.elapsed),
      monstersDefeated: Number(v1NightStats.monstersDefeated),
      embersCollected: Number(v1NightStats.embersCollected),
      bossDefeated: Boolean(v1NightStats.bossDefeated),
      totalWaveMonsters: Number(v1NightStats.totalWaveMonsters),
    },
    sparkCooldown: Number(v1.sparkCooldown),
    totalNightsSurvived,
    totalMonstersDefeated: Number(v1.totalMonstersDefeated),
    trophyUnlocked: Boolean(v1.trophyUnlocked),
    lastDawnSummary:
      v1.lastDawnSummary && isRecord(v1.lastDawnSummary)
        ? {
            nightNumber: Number(v1.lastDawnSummary.nightNumber),
            survived: Boolean(v1.lastDawnSummary.survived),
            monstersDefeated: Number(v1.lastDawnSummary.monstersDefeated),
            embersEarned: Number(v1.lastDawnSummary.embersEarned),
            woodBonus: Number(v1.lastDawnSummary.woodBonus),
            stoneBonus: Number(v1.lastDawnSummary.stoneBonus),
            emberLoss: Number(v1.lastDawnSummary.emberLoss),
            cropsMatured: Number(v1.lastDawnSummary.cropsMatured),
            bossDefeated: Boolean(v1.lastDawnSummary.bossDefeated),
          }
        : null,
    events: [],
  };

  return validateV2GameState(migrated) ? migrated : null;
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
    if (!isRecord(parsed)) return null;

    if (parsed.version === SAVE_VERSION) {
      if (!validateV2GameState(parsed)) {
        return null;
      }
      parsed.events = [];
      return parsed;
    }

    if (parsed.version === 1) {
      if (!validateV1GameState(parsed)) {
        return null;
      }
      return migrateV1ToV2(parsed);
    }

    return null;
  } catch {
    return null;
  }
}

export function exportSaveCode(state: GameState): string {
  const json = serializeState(state);
  const bytes = new TextEncoder().encode(json);
  return `${SAVE_CODE_PREFIX}${bytesToBase64Url(bytes)}`;
}

export function importSaveCode(code: string): GameState | null {
  try {
    if (typeof code !== 'string') return null;
    const trimmed = code.trim();
    if (trimmed.length === 0) return null;

    // Allow raw JSON fallback if pasted cleanly
    if (trimmed.startsWith('{')) {
      return deserializeState(trimmed);
    }

    let payload: string;
    if (trimmed.startsWith(SAVE_CODE_PREFIX)) {
      payload = trimmed.slice(SAVE_CODE_PREFIX.length);
    } else if (trimmed.startsWith('HH1:')) {
      payload = trimmed.slice(4);
    } else {
      return null;
    }

    const bytes = base64UrlToBytes(payload);
    if (!bytes) return null;

    const json = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return deserializeState(json);
  } catch {
    return null;
  }
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      const ls = globalThis.localStorage as StorageLike | null | undefined;
      if (
        ls &&
        typeof ls.getItem === 'function' &&
        typeof ls.setItem === 'function' &&
        typeof ls.removeItem === 'function'
      ) {
        return ls;
      }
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
    const rawV2 = target.getItem(SAVE_KEY);
    if (rawV2 !== null) {
      return deserializeState(rawV2);
    }
    const rawV1 = target.getItem(LEGACY_SAVE_KEY);
    if (rawV1 !== null) {
      return deserializeState(rawV1);
    }
    return null;
  } catch {
    return null;
  }
}

export function clearStorage(storage?: StorageLike): void {
  const target = storage ?? getDefaultStorage();
  if (!target) return;
  try {
    target.removeItem(SAVE_KEY);
    target.removeItem(LEGACY_SAVE_KEY);
  } catch {
    // Ignore storage access errors
  }
}
