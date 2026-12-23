import {
  BOSS_SUMMON_INTERVAL,
  BREW_DEFS,
  CABIN_T3_DAMAGE_BONUS,
  CABIN_T4_WARD_DAMAGE,
  CABIN_T4_WARD_INTERVAL,
  CABIN_T4_WARD_RANGE,
  CABIN_TIERS,
  CAT_PET_EMBERS,
  CAT_PET_WARMTH,
  CAT_ZOOMIES_COOLDOWN,
  CAT_ZOOMIES_DAMAGE,
  CROP_DEFS,
  DAWN_WARMTH_DECAY,
  getSalvageRefund,
  getStructureStats,
  getUpgradeCost,
  getWaveForNight,
  isReservedTrailTile,
  MONSTER_DEFS,
  MOONBLOOM_LIGHT_RADIUS,
  MOONBLOOM_SLOW_AMOUNT,
  MOONBLOOM_SLOW_RADIUS,
  nextRand,
  OBSTACLE_DEFS,
  REPAIR_HP_GAIN,
  REPAIR_WOOD_COST,
  SPARK_COOLDOWN,
  SPARK_DAMAGE,
  STOKE_EMBER_FALLBACK_COST,
  STOKE_WARMTH_GAIN,
  STOKE_WOOD_COST,
  STRUCTURE_DEFS,
  TORCH_AURA_RADIUS,
} from './config.ts';
import { computeFlowField, getNextMoveStep, wouldBlockAnyGate } from './pathfinding.ts';
import {
  ActionResult,
  BrewType,
  COLS,
  CropType,
  DawnSummary,
  FOREST_GATES,
  GameEvent,
  GameState,
  LightSource,
  Monster,
  MonsterType,
  ObstacleType,
  ProjectileKind,
  ResourceCost,
  ROWS,
  StructureInstance,
  StructureType,
  Tile,
  WarmthTier,
} from './types.ts';

const CABIN_MIN_X = 3;
const CABIN_MAX_X = 6;
const CABIN_MIN_Y = 4;
const CABIN_MAX_Y = 6;
const CABIN_CENTER_X = 4.5;
const CABIN_CENTER_Y = 5.0;
const MAX_PENDING_EVENTS = 300;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function isInBounds(col: number, row: number): boolean {
  return (
    Number.isInteger(col) &&
    Number.isInteger(row) &&
    col >= 0 &&
    col < COLS &&
    row >= 0 &&
    row < ROWS
  );
}

export function isCabinTile(col: number, row: number): boolean {
  return col >= CABIN_MIN_X && col < CABIN_MAX_X && row >= CABIN_MIN_Y && row < CABIN_MAX_Y;
}

export function getTile(state: GameState, col: number, row: number): Tile | null {
  if (!isInBounds(col, row)) {
    return null;
  }
  return state.tiles[row][col];
}

export function getWarmthTier(warmth: number): WarmthTier {
  if (warmth >= 70) return 'toasty';
  if (warmth >= 35) return 'cozy';
  return 'chilly';
}

export function canAfford(state: GameState, cost: ResourceCost): boolean {
  if ((cost.wood ?? 0) > state.resources.wood) return false;
  if ((cost.stone ?? 0) > state.resources.stone) return false;
  if ((cost.embers ?? 0) > state.resources.embers) return false;
  if ((cost.pumpkins ?? 0) > state.inventory.pumpkins) return false;
  if ((cost.ghostberries ?? 0) > state.inventory.ghostberries) return false;
  if ((cost.moonblooms ?? 0) > state.inventory.moonblooms) return false;
  return true;
}

function spendCost(state: GameState, cost: ResourceCost): void {
  if (cost.wood) state.resources.wood = Math.max(0, state.resources.wood - cost.wood);
  if (cost.stone) state.resources.stone = Math.max(0, state.resources.stone - cost.stone);
  if (cost.embers) state.resources.embers = Math.max(0, state.resources.embers - cost.embers);
  if (cost.pumpkins) state.inventory.pumpkins = Math.max(0, state.inventory.pumpkins - cost.pumpkins);
  if (cost.ghostberries) {
    state.inventory.ghostberries = Math.max(0, state.inventory.ghostberries - cost.ghostberries);
  }
  if (cost.moonblooms) {
    state.inventory.moonblooms = Math.max(0, state.inventory.moonblooms - cost.moonblooms);
  }
}

function emitEvent(state: GameState, event: Omit<GameEvent, 'id'>): void {
  state.events.push({ id: state.nextEntityId++, ...event });
  if (state.events.length > MAX_PENDING_EVENTS) {
    state.events.splice(0, state.events.length - MAX_PENDING_EVENTS);
  }
}

export function drainEvents(state: GameState): GameEvent[] {
  if (state.events.length === 0) return [];
  const drained = state.events.slice();
  state.events.length = 0;
  return drained;
}

function getScarecrowHarvestBonus(state: GameState, col: number, row: number): number {
  let best = 0;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const s = state.tiles[r][c].structure;
      if (s && s.type === 'scarecrow') {
        const stats = getStructureStats('scarecrow', s.level);
        const dist = Math.hypot(c - col, r - row);
        if (dist <= stats.auraRadius) {
          best = Math.max(best, stats.doubleHarvestBonus);
        }
      }
    }
  }
  return best;
}

function hasMonsterOnTile(state: GameState, col: number, row: number): boolean {
  const cx = col + 0.5;
  const cy = row + 0.5;
  for (const m of state.monsters) {
    if (m.hp <= 0) continue;
    if (
      (Math.floor(m.x) === col && Math.floor(m.y) === row) ||
      Math.hypot(m.x - cx, m.y - cy) < 0.65
    ) {
      return true;
    }
  }
  return false;
}

export function canBuildAt(
  state: GameState,
  col: number,
  row: number,
  type: StructureType,
): ActionResult {
  const tile = getTile(state, col, row);
  if (!tile) {
    return { ok: false, reason: 'out_of_bounds' };
  }
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  const def = STRUCTURE_DEFS[type];
  if (state.cabin.level < def.unlockCabinLevel) {
    return { ok: false, reason: 'cabin_level_required' };
  }
  if (tile.kind !== 'clearing') {
    return { ok: false, reason: 'invalid_tile' };
  }
  if (tile.obstacle !== null) {
    return { ok: false, reason: 'obstacle_present' };
  }
  if (tile.crop !== null) {
    return { ok: false, reason: 'crop_present' };
  }
  if (tile.structure !== null) {
    return { ok: false, reason: 'occupied' };
  }
  if (hasMonsterOnTile(state, col, row)) {
    return { ok: false, reason: 'monster_present' };
  }
  if (type !== 'fence' && wouldBlockAnyGate(state, col, row)) {
    return { ok: false, reason: 'blocks_path' };
  }
  return { ok: true };
}

export function performTileTap(state: GameState, col: number, row: number): ActionResult {
  const tile = getTile(state, col, row);
  if (!tile) {
    return { ok: false, reason: 'out_of_bounds' };
  }
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  if (state.phase === 'night') {
    return triggerHearthSpark(state, col + 0.5, row + 0.5);
  }

  if (tile.kind === 'cabin') {
    return { ok: true, reason: 'open_cabin' };
  }
  if (tile.kind !== 'clearing') {
    return { ok: false, reason: 'not_interactive' };
  }
  if (tile.structure !== null) {
    return { ok: true, reason: 'inspect_structure' };
  }

  const wx = col + 0.5;
  const wy = row + 0.5;

  // 1. Obstacle clearing (1 energy per tap)
  if (tile.obstacle !== null) {
    if (state.energy < 1) {
      emitEvent(state, {
        kind: 'toast',
        x: wx,
        y: wy,
        text: 'Low energy! Brew Cider or rest at Night.',
        color: '#ffb84d',
      });
      return { ok: false, reason: 'no_energy' };
    }
    state.energy -= 1;
    const obs = tile.obstacle;
    obs.hp -= 1;
    const obsDef = OBSTACLE_DEFS[obs.type];
    const eventKind =
      obs.type === 'wood' ? 'chop' : obs.type === 'stone' ? 'mine' : 'clear_bramble';

    if (obs.hp <= 0) {
      state.resources.wood += obsDef.woodYield;
      state.resources.stone += obsDef.stoneYield;
      state.resources.embers += obsDef.emberYield;
      state.seeds.pumpkin += obsDef.pumpkinSeedYield;
      tile.obstacle = null;

      const parts: string[] = [];
      if (obsDef.woodYield > 0) parts.push(`+${obsDef.woodYield} Wood`);
      if (obsDef.stoneYield > 0) parts.push(`+${obsDef.stoneYield} Stone`);
      if (obsDef.emberYield > 0) parts.push(`+${obsDef.emberYield} Ember`);
      if (obsDef.pumpkinSeedYield > 0) parts.push(`+${obsDef.pumpkinSeedYield} Seed`);

      emitEvent(state, {
        kind: eventKind,
        x: wx,
        y: wy,
        text: parts.join(' '),
        color: '#ffd166',
        value: 1,
      });
      return { ok: true, reason: 'obstacle_cleared' };
    }

    emitEvent(state, {
      kind: eventKind,
      x: wx,
      y: wy,
      color: '#e0b07b',
      value: 0,
    });
    return { ok: true, reason: 'obstacle_damaged' };
  }

  // 2. Crop interactions (0 energy: harvest ripe -> water dry)
  if (tile.crop !== null) {
    const crop = tile.crop;
    if (crop.growth >= crop.maxGrowth) {
      const def = CROP_DEFS[crop.type];
      let doubleChance = getWarmthTier(state.cabin.warmth) === 'toasty' ? 0.2 : 0;
      doubleChance += getScarecrowHarvestBonus(state, col, row);
      const multiplier = nextRand(state) < Math.min(0.95, doubleChance) ? 2 : 1;

      const baseEmbers =
        def.harvestEmbers +
        (crop.type === 'boneturnip' && crop.wateredBonus ? def.wateredBonusEmbers : 0);
      const embersGain = baseEmbers * multiplier;
      const stoneGain = def.harvestStone * multiplier;
      const itemGain = multiplier;

      state.inventory[def.inventoryKey] += itemGain;
      state.resources.embers += embersGain;
      state.resources.stone += stoneGain;

      let bonusSeed = 0;
      if (def.seedDropChance > 0 && nextRand(state) < def.seedDropChance) {
        state.seeds[crop.type] += 1;
        bonusSeed = 1;
      }

      if (def.regrows) {
        crop.growth = 1;
        crop.watered = false;
        crop.wateredBonus = false;
      } else {
        tile.crop = null;
      }

      const labelParts = [`+${embersGain}E`];
      if (stoneGain > 0) labelParts.push(`+${stoneGain}S`);
      if (bonusSeed > 0) labelParts.push('+1 Seed');
      if (multiplier === 2) labelParts.unshift('2x!');

      emitEvent(state, {
        kind: 'harvest',
        x: wx,
        y: wy,
        text: labelParts.join(' '),
        color: multiplier === 2 ? '#ffe57f' : '#ffad4d',
        value: embersGain,
      });
      return { ok: true, reason: 'harvested' };
    }

    if (!crop.watered) {
      crop.watered = true;
      crop.wateredBonus = true;
      emitEvent(state, {
        kind: 'water',
        x: wx,
        y: wy,
        color: '#6ec6ff',
      });
      return { ok: true, reason: 'watered' };
    }

    return { ok: false, reason: 'already_watered' };
  }

  // 3. Till grass (1 energy)
  if (!tile.tilled) {
    if (state.energy < 1) {
      emitEvent(state, {
        kind: 'toast',
        x: wx,
        y: wy,
        text: 'Low energy! Watering & planting are free.',
        color: '#ffb84d',
      });
      return { ok: false, reason: 'no_energy' };
    }
    state.energy -= 1;
    tile.tilled = true;
    emitEvent(state, {
      kind: 'till',
      x: wx,
      y: wy,
      color: '#a67b5b',
    });
    return { ok: true, reason: 'tilled' };
  }

  // 4. Plant selected seed on empty tilled plot (0 energy)
  const seedType = state.selectedSeed;
  if (state.seeds[seedType] <= 0) {
    emitEvent(state, {
      kind: 'toast',
      x: wx,
      y: wy,
      text: `Out of ${CROP_DEFS[seedType].name} seeds!`,
      color: '#ff9671',
    });
    return { ok: false, reason: 'no_seeds' };
  }

  state.seeds[seedType] -= 1;
  tile.crop = {
    type: seedType,
    growth: 0,
    maxGrowth: CROP_DEFS[seedType].maxGrowth,
    watered: false,
    wateredBonus: false,
  };
  emitEvent(state, {
    kind: 'plant',
    x: wx,
    y: wy,
    color: '#88d498',
  });
  return { ok: true, reason: 'planted' };
}

export function buySeed(state: GameState, crop: CropType): ActionResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  const def = CROP_DEFS[crop];
  if (state.cabin.level < def.unlockCabinLevel) {
    return { ok: false, reason: 'cabin_level_required' };
  }
  if (state.resources.embers < def.seedCost) {
    return { ok: false, reason: 'insufficient_resources' };
  }
  state.resources.embers -= def.seedCost;
  state.seeds[crop] += 1;
  return { ok: true };
}

export function buildStructure(
  state: GameState,
  col: number,
  row: number,
  type: StructureType,
): ActionResult {
  const check = canBuildAt(state, col, row, type);
  if (!check.ok) {
    if (check.reason === 'blocks_path') {
      emitEvent(state, {
        kind: 'toast',
        x: col + 0.5,
        y: row + 0.5,
        text: 'Keep forest trails open — use Fences to barricade!',
        color: '#ff9671',
      });
    }
    return check;
  }

  const def = STRUCTURE_DEFS[type];
  if (!canAfford(state, def.cost)) {
    return { ok: false, reason: 'insufficient_resources' };
  }

  spendCost(state, def.cost);
  const tile = state.tiles[row][col];
  tile.tilled = false;

  const stats = getStructureStats(type, 1);
  tile.structure = {
    id: state.nextEntityId++,
    type,
    level: 1,
    hp: stats.maxHp,
    maxHp: stats.maxHp,
    cooldown: 0,
    lastAngle: 0,
    pulseTimer: 0.25,
  };

  emitEvent(state, {
    kind: 'build',
    x: col + 0.5,
    y: row + 0.5,
    structureType: type,
    text: def.name,
    color: '#ffd166',
  });
  return { ok: true };
}

export function upgradeStructure(state: GameState, col: number, row: number): ActionResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  const tile = getTile(state, col, row);
  if (!tile || !tile.structure) {
    return { ok: false, reason: 'no_structure' };
  }
  const structure = tile.structure;
  const cost = getUpgradeCost(structure.type, structure.level);
  if (!cost) {
    return { ok: false, reason: 'max_level' };
  }
  if (!canAfford(state, cost)) {
    return { ok: false, reason: 'insufficient_resources' };
  }

  spendCost(state, cost);
  structure.level += 1;
  const newStats = getStructureStats(structure.type, structure.level);
  const hpGain = newStats.maxHp - structure.maxHp;
  structure.maxHp = newStats.maxHp;
  structure.hp = Math.min(structure.maxHp, structure.hp + hpGain + Math.round(newStats.maxHp * 0.25));
  structure.pulseTimer = 0.35;

  emitEvent(state, {
    kind: 'upgrade',
    x: col + 0.5,
    y: row + 0.5,
    structureType: structure.type,
    text: `Lv ${structure.level}!`,
    color: '#ffe57f',
    value: structure.level,
  });
  return { ok: true };
}

export function salvageStructure(state: GameState, col: number, row: number): ActionResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  const tile = getTile(state, col, row);
  if (!tile || !tile.structure) {
    return { ok: false, reason: 'no_structure' };
  }
  const structure = tile.structure;
  const refund = getSalvageRefund(structure.type, structure.level);

  state.resources.wood += refund.wood ?? 0;
  state.resources.stone += refund.stone ?? 0;
  state.resources.embers += refund.embers ?? 0;
  state.inventory.pumpkins += refund.pumpkins ?? 0;

  tile.structure = null;

  emitEvent(state, {
    kind: 'salvage',
    x: col + 0.5,
    y: row + 0.5,
    structureType: structure.type,
    text: 'Salvaged',
    color: '#d9a066',
  });
  return { ok: true };
}

export function stokeHearth(state: GameState): ActionResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  if (state.cabin.warmth >= state.cabin.maxWarmth) {
    return { ok: false, reason: 'already_full_warmth' };
  }

  if (state.resources.wood >= STOKE_WOOD_COST) {
    state.resources.wood -= STOKE_WOOD_COST;
  } else if (state.resources.embers >= STOKE_EMBER_FALLBACK_COST) {
    state.resources.embers -= STOKE_EMBER_FALLBACK_COST;
  } else {
    return { ok: false, reason: 'insufficient_resources' };
  }

  state.cabin.warmth = Math.min(state.cabin.maxWarmth, state.cabin.warmth + STOKE_WARMTH_GAIN);
  emitEvent(state, {
    kind: 'stoke',
    x: CABIN_CENTER_X,
    y: CABIN_CENTER_Y,
    text: `+${STOKE_WARMTH_GAIN} Warmth`,
    color: '#ff9e42',
    value: STOKE_WARMTH_GAIN,
  });
  return { ok: true };
}

export function repairCabin(state: GameState): ActionResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  if (state.cabin.hp >= state.cabin.maxHp) {
    return { ok: false, reason: 'already_full_hp' };
  }
  if (state.resources.wood < REPAIR_WOOD_COST) {
    return { ok: false, reason: 'insufficient_resources' };
  }

  state.resources.wood -= REPAIR_WOOD_COST;
  const before = state.cabin.hp;
  state.cabin.hp = Math.min(state.cabin.maxHp, state.cabin.hp + REPAIR_HP_GAIN);
  const healed = state.cabin.hp - before;

  emitEvent(state, {
    kind: 'repair',
    x: CABIN_CENTER_X,
    y: CABIN_CENTER_Y,
    text: `+${healed} HP`,
    color: '#88d498',
    value: healed,
  });
  return { ok: true };
}

export function upgradeCabin(state: GameState): ActionResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  if (state.cabin.level >= CABIN_TIERS.length) {
    return { ok: false, reason: 'max_level' };
  }
  const nextTier = CABIN_TIERS[state.cabin.level];
  if (!nextTier.cost || !canAfford(state, nextTier.cost)) {
    return { ok: false, reason: 'insufficient_resources' };
  }

  spendCost(state, nextTier.cost);
  const hpDelta = nextTier.maxHp - state.cabin.maxHp;
  const energyDelta = nextTier.maxEnergy - state.maxEnergy;

  state.cabin.level = nextTier.level;
  state.cabin.maxHp = nextTier.maxHp;
  state.cabin.hp = Math.min(state.cabin.maxHp, state.cabin.hp + hpDelta + 20);
  state.maxEnergy = nextTier.maxEnergy;
  state.energy = Math.min(state.maxEnergy, state.energy + energyDelta);

  emitEvent(state, {
    kind: 'cabin_upgrade',
    x: CABIN_CENTER_X,
    y: CABIN_CENTER_Y,
    text: nextTier.name,
    color: '#ffe57f',
    value: nextTier.level,
  });
  return { ok: true };
}

export function brewRecipe(state: GameState, brew: BrewType): ActionResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  if (brew === 'incense' && state.buffs.incenseBuff) {
    return { ok: false, reason: 'already_active' };
  }
  if (brew === 'cider' && state.buffs.ciderBuff && state.energy >= state.maxEnergy) {
    return { ok: false, reason: 'already_active' };
  }
  if (brew === 'jam' && state.buffs.catZoomies && state.cabin.hp >= state.cabin.maxHp) {
    return { ok: false, reason: 'already_active' };
  }
  const def = BREW_DEFS[brew];
  if (!canAfford(state, def.cost)) {
    return { ok: false, reason: 'insufficient_resources' };
  }
  spendCost(state, def.cost);

  if (brew === 'cider') {
    state.energy = state.maxEnergy;
    state.buffs.ciderBuff = true;
  } else if (brew === 'jam') {
    state.cabin.hp = Math.min(state.cabin.maxHp, state.cabin.hp + 55);
    state.buffs.catZoomies = true;
  } else if (brew === 'incense') {
    state.buffs.incenseBuff = true;
  }

  emitEvent(state, {
    kind: 'brew',
    x: CABIN_CENTER_X,
    y: CABIN_CENTER_Y,
    text: def.name,
    color: '#d9a7ff',
  });
  return { ok: true };
}

export function petCat(state: GameState): ActionResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  state.cat.moodTimer = 3.0;
  if (!state.cat.pettedToday) {
    state.cat.pettedToday = true;
    state.resources.embers += CAT_PET_EMBERS;
    state.cabin.warmth = Math.min(state.cabin.maxWarmth, state.cabin.warmth + CAT_PET_WARMTH);
    emitEvent(state, {
      kind: 'pet_cat',
      x: state.cat.x,
      y: state.cat.y,
      text: `+${CAT_PET_EMBERS}E +${CAT_PET_WARMTH}W`,
      color: '#ff9ebb',
      value: CAT_PET_EMBERS,
    });
    return { ok: true, reason: 'first_pet_bonus' };
  }

  emitEvent(state, {
    kind: 'pet_cat',
    x: state.cat.x,
    y: state.cat.y,
    text: 'Purrr~',
    color: '#ff9ebb',
    value: 0,
  });
  return { ok: true, reason: 'purr' };
}

export function startNight(state: GameState): ActionResult {
  if (state.phase !== 'day') {
    return { ok: false, reason: 'not_day' };
  }

  state.phase = 'night';
  state.dayTimeLeft = 0;
  state.monsters = [];
  state.projectiles = [];
  state.drops = [];
  state.sparkCooldown = 0;
  state.cabin.wardCooldown = 0.8;

  const wave = getWaveForNight(state.day);
  state.waveQueue = wave.map((entry) => ({ ...entry }));
  state.nightStats = {
    elapsed: 0,
    monstersDefeated: 0,
    embersCollected: 0,
    bossDefeated: false,
    totalWaveMonsters: wave.length,
  };

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const s = state.tiles[r][c].structure;
      if (s) {
        s.cooldown = 0;
      }
    }
  }

  emitEvent(state, {
    kind: 'night_start',
    x: CABIN_CENTER_X,
    y: CABIN_CENTER_Y,
    text: `Night ${state.day}`,
    color: '#9b8aff',
    value: state.day,
  });
  return { ok: true };
}

export function collectDropsNear(
  state: GameState,
  worldX: number,
  worldY: number,
  radius = 1.4,
): number {
  let collected = 0;
  const remaining = [];
  for (const drop of state.drops) {
    if (Math.hypot(drop.x - worldX, drop.y - worldY) <= radius) {
      state.resources.embers += drop.embers;
      state.resources.wood += drop.wood;
      state.resources.stone += drop.stone;
      state.nightStats.embersCollected += drop.embers;
      collected += 1;
      const parts: string[] = [];
      if (drop.embers > 0) parts.push(`+${drop.embers}E`);
      if (drop.wood > 0) parts.push(`+${drop.wood} Wood`);
      if (drop.stone > 0) parts.push(`+${drop.stone} Stone`);
      emitEvent(state, {
        kind: 'drop_collect',
        x: drop.x,
        y: drop.y,
        text: parts.join(' '),
        color: '#ffd166',
        value: drop.embers,
      });
    } else {
      remaining.push(drop);
    }
  }
  state.drops = remaining;
  return collected;
}

export function triggerHearthSpark(
  state: GameState,
  worldX: number,
  worldY: number,
): ActionResult {
  const collected = collectDropsNear(state, worldX, worldY, 1.4);

  if (state.phase !== 'night') {
    return {
      ok: collected > 0,
      reason: collected > 0 ? 'collected_drops' : 'not_night',
    };
  }
  if (state.sparkCooldown > 0) {
    return {
      ok: collected > 0,
      reason: collected > 0 ? 'collected_drops' : 'cooldown',
    };
  }

  let bestMonster: Monster | null = null;
  let bestDist = 2.5;
  for (const m of state.monsters) {
    if (m.hp <= 0) continue;
    const d = Math.hypot(m.x - worldX, m.y - worldY);
    if (d <= bestDist) {
      bestDist = d;
      bestMonster = m;
    }
  }

  if (!bestMonster) {
    return {
      ok: collected > 0,
      reason: collected > 0 ? 'collected_drops' : 'no_target',
    };
  }

  state.sparkCooldown = SPARK_COOLDOWN;
  state.projectiles.push({
    id: state.nextEntityId++,
    kind: 'spark',
    x: CABIN_CENTER_X,
    y: 5.2,
    targetX: bestMonster.x,
    targetY: bestMonster.y,
    targetId: bestMonster.id,
    speed: 11.5,
    damage: SPARK_DAMAGE,
    splashRadius: 0,
    homing: true,
    antiWispMultiplier: 1.5,
    color: '#ffcf5c',
  });

  emitEvent(state, {
    kind: 'spark_cast',
    x: CABIN_CENTER_X,
    y: 5.2,
    targetX: bestMonster.x,
    targetY: bestMonster.y,
    color: '#ffcf5c',
  });
  return { ok: true, reason: 'spark_fired' };
}

function createMonster(
  state: GameState,
  type: MonsterType,
  x: number,
  y: number,
): Monster {
  const def = MONSTER_DEFS[type];
  const hpScale = state.day > 7 ? 1 + (state.day - 7) * 0.14 : 1;
  const maxHp = Math.round(def.maxHp * hpScale);

  return {
    id: state.nextEntityId++,
    type,
    x,
    y,
    hp: maxHp,
    maxHp,
    speed: def.speed,
    damage: def.damage,
    flying: def.flying,
    attackCooldown: 0.2,
    slowTimer: 0,
    slowAmount: 0,
    stunTimer: 0,
    summonTimer: type === 'stag_boss' ? BOSS_SUMMON_INTERVAL : 0,
    hitFlash: 0,
    facingX: 0,
    facingY: 1,
  };
}

function applyMonsterDamage(
  state: GameState,
  monster: Monster,
  rawDamage: number,
  isLanternOrSpark: boolean,
): void {
  if (monster.hp <= 0) return;

  const def = MONSTER_DEFS[monster.type];
  const mult = isLanternOrSpark ? def.lanternWeakness : 1 - def.nonLanternResist;
  const finalDmg = Math.max(1, Math.round(rawDamage * mult));

  monster.hp -= finalDmg;
  monster.hitFlash = 0.16;

  emitEvent(state, {
    kind: 'monster_hit',
    x: monster.x,
    y: monster.y,
    monsterType: monster.type,
    value: finalDmg,
    color: isLanternOrSpark ? '#76f7df' : '#ffad4d',
  });

  if (monster.hp <= 0) {
    state.nightStats.monstersDefeated += 1;
    state.totalMonstersDefeated += 1;
    if (monster.type === 'stag_boss') {
      state.nightStats.bossDefeated = true;
    }

    state.drops.push({
      id: state.nextEntityId++,
      x: monster.x,
      y: monster.y,
      embers: def.emberDrop,
      wood: def.woodDrop,
      stone: def.stoneDrop,
      age: 0,
    });

    emitEvent(state, {
      kind: 'monster_die',
      x: monster.x,
      y: monster.y,
      monsterType: monster.type,
      value: def.emberDrop,
      color: '#ffd166',
    });
  }
}

function isKnockbackPointSafe(state: GameState, x: number, y: number, flying: boolean): boolean {
  if (x < 0.45 || x > COLS - 0.45 || y < 0.45 || y > ROWS - 0.45) {
    return false;
  }
  const col = Math.floor(x);
  const row = Math.floor(y);
  const tile = getTile(state, col, row);
  if (!tile) return false;
  if (tile.kind === 'cabin') return false;
  if (flying) return true;
  if (tile.kind === 'forest') return false;
  if (tile.structure !== null) return false;
  return true;
}

function nudgeOutsideCabin(x: number, y: number): { x: number; y: number } {
  if (x < CABIN_MIN_X || x > CABIN_MAX_X || y < CABIN_MIN_Y || y > CABIN_MAX_Y) {
    return { x, y };
  }
  const margin = 0.15;
  const dLeft = x - CABIN_MIN_X;
  const dRight = CABIN_MAX_X - x;
  const dTop = y - CABIN_MIN_Y;
  const dBottom = CABIN_MAX_Y - y;
  const minD = Math.min(dLeft, dRight, dTop, dBottom);

  if (minD === dTop) return { x, y: clamp(CABIN_MIN_Y - margin, 0.6, ROWS - 0.6) };
  if (minD === dBottom) return { x, y: clamp(CABIN_MAX_Y + margin, 0.6, ROWS - 0.6) };
  if (minD === dLeft) return { x: clamp(CABIN_MIN_X - margin, 0.6, COLS - 0.6), y };
  return { x: clamp(CABIN_MAX_X + margin, 0.6, COLS - 0.6), y };
}

function applyKnockback(state: GameState, monster: Monster, distance: number): void {
  let dx = monster.x - CABIN_CENTER_X;
  let dy = monster.y - CABIN_CENTER_Y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) {
    dx = 0;
    dy = -1;
  } else {
    dx /= len;
    dy /= len;
  }

  const steps = 4;
  const stepDist = distance / steps;
  for (let i = 0; i < steps; i++) {
    const nx = monster.x + dx * stepDist;
    const ny = monster.y + dy * stepDist;
    if (isKnockbackPointSafe(state, nx, ny, monster.flying)) {
      monster.x = nx;
      monster.y = ny;
    } else {
      break;
    }
  }
}

function getBestTorchHasteNear(
  torches: Array<{ col: number; row: number; haste: number }>,
  col: number,
  row: number,
): number {
  let best = 0;
  for (const t of torches) {
    if (Math.hypot(t.col - col, t.row - row) <= TORCH_AURA_RADIUS) {
      best = Math.max(best, t.haste);
    }
  }
  return best;
}

function findProjectileTarget(state: GameState, targetId: number | null): Monster | null {
  if (targetId === null) return null;
  for (const m of state.monsters) {
    if (m.id === targetId && m.hp > 0) return m;
  }
  return null;
}

function spawnTowerProjectile(
  state: GameState,
  kind: ProjectileKind,
  fromX: number,
  fromY: number,
  target: Monster,
  damage: number,
  splashRadius: number,
): void {
  const isCannon = kind === 'cannon';
  const speed = kind === 'candle' ? 10.5 : isCannon ? 6.5 : kind === 'lantern' ? 9.0 : 11.0;
  const color =
    kind === 'candle'
      ? '#ffb84d'
      : isCannon
        ? '#ff6a2b'
        : kind === 'lantern'
          ? '#7ef9e0'
          : '#ffe57f';

  state.projectiles.push({
    id: state.nextEntityId++,
    kind,
    x: fromX,
    y: fromY,
    targetX: target.x,
    targetY: target.y,
    targetId: isCannon ? null : target.id,
    speed,
    damage,
    splashRadius,
    homing: !isCannon,
    antiWispMultiplier: kind === 'lantern' || kind === 'cabin_ward' || kind === 'spark' ? 1.5 : 1.0,
    color,
  });
}

function stepNightSubstep(state: GameState, dt: number): void {
  state.nightStats.elapsed += dt;
  state.sparkCooldown = Math.max(0, state.sparkCooldown - dt);
  state.cat.moodTimer = Math.max(0, state.cat.moodTimer - dt);
  state.cat.attackCooldown = Math.max(0, state.cat.attackCooldown - dt);

  // Decay structure cooldowns & pulse timers, and gather auras
  const torches: Array<{ col: number; row: number; haste: number }> = [];
  const matureMoonblooms: Array<{ x: number; y: number }> = [];

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const tile = state.tiles[r][c];
      if (tile.structure) {
        tile.structure.cooldown = Math.max(0, tile.structure.cooldown - dt);
        tile.structure.pulseTimer = Math.max(0, tile.structure.pulseTimer - dt);
        if (tile.structure.type === 'torch') {
          torches.push({
            col: c,
            row: r,
            haste: getStructureStats('torch', tile.structure.level).auraHaste,
          });
        }
      }
      if (
        tile.crop &&
        tile.crop.type === 'moonbloom' &&
        tile.crop.growth >= tile.crop.maxGrowth
      ) {
        matureMoonblooms.push({ x: c + 0.5, y: r + 0.5 });
      }
    }
  }

  // 1. Spawn scheduled wave entries
  if (state.waveQueue.length > 0) {
    const remainingQueue = [];
    for (const entry of state.waveQueue) {
      if (entry.delay <= state.nightStats.elapsed) {
        const gate = FOREST_GATES[entry.gateIndex % FOREST_GATES.length];
        const jitterX = (nextRand(state) - 0.5) * 0.16;
        const jitterY = (nextRand(state) - 0.5) * 0.16;
        const sx = clamp(gate.col + 0.5 + jitterX, 0.35, COLS - 0.35);
        const sy = clamp(gate.row + 0.5 + jitterY, 0.35, ROWS - 0.35);
        const monster = createMonster(state, entry.type, sx, sy);
        state.monsters.push(monster);
        if (entry.type === 'stag_boss') {
          emitEvent(state, {
            kind: 'boss_spawn',
            x: sx,
            y: sy,
            monsterType: 'stag_boss',
            text: 'The Hollow Stag awakens!',
            color: '#d9a7ff',
          });
        }
      } else {
        remainingQueue.push(entry);
      }
    }
    state.waveQueue = remainingQueue;
  }

  // 2. Compute flow field for ground pathfinding
  const flowField = computeFlowField(state);

  // 3. Update monsters (movement, boss summons, attacks on fences & cabin)
  const newlySummoned: Monster[] = [];

  for (const m of state.monsters) {
    if (m.hp <= 0) continue;

    m.hitFlash = Math.max(0, m.hitFlash - dt);
    m.attackCooldown = Math.max(0, m.attackCooldown - dt);
    if (m.slowTimer > 0) {
      m.slowTimer = Math.max(0, m.slowTimer - dt);
      if (m.slowTimer === 0) m.slowAmount = 0;
    }

    if (m.stunTimer > 0) {
      m.stunTimer = Math.max(0, m.stunTimer - dt);
      continue;
    }

    // Hollow Stag summons a Wisp every 8s
    if (m.type === 'stag_boss') {
      m.summonTimer -= dt;
      if (m.summonTimer <= 0) {
        m.summonTimer = BOSS_SUMMON_INTERVAL;
        const angle = nextRand(state) * Math.PI * 2;
        const rawWx = clamp(m.x + Math.cos(angle) * 0.65, 0.6, COLS - 0.6);
        const rawWy = clamp(m.y + Math.sin(angle) * 0.65, 0.6, ROWS - 0.6);
        const safePos = nudgeOutsideCabin(rawWx, rawWy);
        const wx = safePos.x;
        const wy = safePos.y;
        newlySummoned.push(createMonster(state, 'wisp', wx, wy));
        state.nightStats.totalWaveMonsters += 1;
        emitEvent(state, {
          kind: 'boss_spawn',
          x: wx,
          y: wy,
          monsterType: 'wisp',
          text: 'Stag summons a Wisp!',
          color: '#76f7df',
        });
      }
    }

    // Nearest point on Cabin footprint [3..6] x [4..6]
    const cx = clamp(m.x, CABIN_MIN_X, CABIN_MAX_X);
    const cy = clamp(m.y, CABIN_MIN_Y, CABIN_MAX_Y);
    const distToCabin = Math.hypot(m.x - cx, m.y - cy);

    if (distToCabin <= 0.38) {
      if (m.attackCooldown <= 0) {
        state.cabin.hp = Math.max(0, state.cabin.hp - m.damage);
        m.attackCooldown = MONSTER_DEFS[m.type].attackInterval;
        emitEvent(state, {
          kind: 'cabin_hit',
          x: cx,
          y: cy,
          monsterType: m.type,
          value: m.damage,
          color: '#ff5e5b',
        });
        if (state.cabin.hp <= 0) {
          resolveDawn(state, false);
          return;
        }
      }
      continue;
    }

    // Effective movement speed with slow auras
    let speedMult = 1.0;
    if (m.slowTimer > 0) {
      speedMult *= 1 - m.slowAmount;
    }
    if (state.buffs.incenseBuff) {
      speedMult *= 0.8;
    }
    for (const bloom of matureMoonblooms) {
      if (Math.hypot(m.x - bloom.x, m.y - bloom.y) <= MOONBLOOM_SLOW_RADIUS) {
        speedMult *= 1 - MOONBLOOM_SLOW_AMOUNT;
        break;
      }
    }
    speedMult = Math.max(0.25, speedMult);
    const moveDist = m.speed * speedMult * dt;

    if (m.flying) {
      const vx = cx - m.x;
      const vy = cy - m.y;
      const len = Math.hypot(vx, vy);
      if (len > 1e-5) {
        const dx = vx / len;
        const dy = vy / len;
        m.x = clamp(m.x + dx * moveDist, 0.25, COLS - 0.25);
        m.y = clamp(m.y + dy * moveDist, 0.25, ROWS - 0.25);
        m.facingX = dx;
        m.facingY = dy;
      }
      continue;
    }

    // Ground monster flow-field steering & fence combat
    const step = getNextMoveStep(flowField, m.x, m.y);
    const targetTile = getTile(state, step.targetCol, step.targetRow);
    const currentTile = getTile(state, Math.floor(m.x), Math.floor(m.y));

    let blockingFenceTile: Tile | null = null;
    if (
      targetTile?.structure?.type === 'fence' &&
      Math.hypot(m.x - (targetTile.col + 0.5), m.y - (targetTile.row + 0.5)) <= 0.88
    ) {
      blockingFenceTile = targetTile;
    } else if (currentTile?.structure?.type === 'fence') {
      blockingFenceTile = currentTile;
    }

    if (blockingFenceTile && blockingFenceTile.structure) {
      const fence: StructureInstance = blockingFenceTile.structure;
      if (m.attackCooldown <= 0) {
        const fenceDmg = Math.round(m.damage * MONSTER_DEFS[m.type].fenceMultiplier);
        fence.hp = Math.max(0, fence.hp - fenceDmg);
        fence.pulseTimer = 0.25;
        m.attackCooldown = MONSTER_DEFS[m.type].attackInterval;

        emitEvent(state, {
          kind: 'fence_hit',
          x: blockingFenceTile.col + 0.5,
          y: blockingFenceTile.row + 0.5,
          monsterType: m.type,
          value: fenceDmg,
          color: '#d9a066',
        });

        const fenceStats = getStructureStats('fence', fence.level);
        if (fenceStats.thorns > 0) {
          applyMonsterDamage(state, m, fenceStats.thorns, false);
        }

        if (fence.hp <= 0) {
          blockingFenceTile.structure = null;
        }
      }
      continue;
    }

    m.x = clamp(m.x + step.dx * moveDist, 0.25, COLS - 0.25);
    m.y = clamp(m.y + step.dy * moveDist, 0.25, ROWS - 0.25);
    m.facingX = step.dx;
    m.facingY = step.dy;
  }

  if (newlySummoned.length > 0) {
    state.monsters.push(...newlySummoned);
  }

  // 4. Tower firing & specials
  const warmthTier = getWarmthTier(state.cabin.warmth);
  const warmthHaste = warmthTier === 'toasty' ? 0.15 : warmthTier === 'chilly' ? -0.1 : 0;
  const ciderHaste = state.buffs.ciderBuff ? 0.25 : 0;
  const globalDmgMult = state.cabin.level >= 3 ? 1 + CABIN_T3_DAMAGE_BONUS : 1.0;

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const s = state.tiles[r][c].structure;
      if (!s || s.cooldown > 0) continue;
      const def = STRUCTURE_DEFS[s.type];
      if (def.category !== 'tower') continue;

      const stats = getStructureStats(s.type, s.level);
      const tx = c + 0.5;
      const ty = r + 0.5;
      const torchHaste = getBestTorchHasteNear(torches, c, r);
      const fireRateMult = Math.max(0.5, 1 + warmthHaste + ciderHaste + torchHaste);
      const effectiveCooldown = 1 / (stats.fireRate * fireRateMult);
      const effectiveDamage = stats.damage * globalDmgMult;

      if (s.type === 'bramble_snare') {
        const targets = state.monsters.filter(
          (m) => m.hp > 0 && Math.hypot(m.x - tx, m.y - ty) <= stats.range,
        );
        if (targets.length === 0) continue;
        for (const m of targets) {
          applyMonsterDamage(state, m, effectiveDamage, false);
          if (m.hp > 0) {
            m.slowAmount = Math.max(m.slowAmount, stats.slowAmount);
            m.slowTimer = Math.max(m.slowTimer, stats.slowDuration);
          }
        }
        s.cooldown = effectiveCooldown;
        s.pulseTimer = 0.35;
        emitEvent(state, {
          kind: 'snare_pulse',
          x: tx,
          y: ty,
          structureType: 'bramble_snare',
          value: stats.range,
          color: '#7fd18b',
        });
      } else if (s.type === 'salt_bell') {
        const targets = state.monsters.filter(
          (m) => m.hp > 0 && Math.hypot(m.x - tx, m.y - ty) <= stats.range,
        );
        if (targets.length === 0) continue;
        for (const m of targets) {
          applyMonsterDamage(state, m, effectiveDamage, false);
          if (m.hp > 0) {
            const ccMult = m.type === 'stag_boss' ? 0.5 : 1.0;
            m.stunTimer = Math.max(m.stunTimer, stats.stunDuration * ccMult);
            applyKnockback(state, m, stats.knockback * ccMult);
          }
        }
        s.cooldown = effectiveCooldown;
        s.pulseTimer = 0.4;
        emitEvent(state, {
          kind: 'bell_ring',
          x: tx,
          y: ty,
          structureType: 'salt_bell',
          value: stats.range,
          color: '#e3e8ff',
        });
      } else {
        // Projectile towers: candle, pumpkin_cannon, lantern_spire
        let bestTarget: Monster | null = null;
        let bestScore = Infinity;

        for (const m of state.monsters) {
          if (m.hp <= 0) continue;
          const distFromTower = Math.hypot(m.x - tx, m.y - ty);
          if (distFromTower > stats.range) continue;

          let score = Math.hypot(m.x - CABIN_CENTER_X, m.y - CABIN_CENTER_Y);
          if (s.type === 'lantern_spire' && (m.type === 'wisp' || m.type === 'stag_boss')) {
            score -= 3.0;
          }
          if (score < bestScore) {
            bestScore = score;
            bestTarget = m;
          }
        }

        if (!bestTarget) continue;

        s.lastAngle = Math.atan2(bestTarget.y - ty, bestTarget.x - tx);
        const projKind: ProjectileKind =
          s.type === 'candle'
            ? 'candle'
            : s.type === 'pumpkin_cannon'
              ? 'cannon'
              : 'lantern';

        spawnTowerProjectile(
          state,
          projKind,
          tx,
          ty,
          bestTarget,
          effectiveDamage,
          stats.splashRadius,
        );

        s.cooldown = effectiveCooldown;
        s.pulseTimer = 0.22;
        emitEvent(state, {
          kind: 'tower_fire',
          x: tx,
          y: ty,
          targetX: bestTarget.x,
          targetY: bestTarget.y,
          structureType: s.type,
          color: def.lightColor,
        });
      }
    }
  }

  // 5. Cabin Tier 4 auto-ward golden spark
  if (state.cabin.level >= 4) {
    state.cabin.wardCooldown = Math.max(0, state.cabin.wardCooldown - dt);
    if (state.cabin.wardCooldown <= 0) {
      let bestTarget: Monster | null = null;
      let bestDist = CABIN_T4_WARD_RANGE;
      for (const m of state.monsters) {
        if (m.hp <= 0) continue;
        const d = Math.hypot(m.x - CABIN_CENTER_X, m.y - CABIN_CENTER_Y);
        if (d <= bestDist) {
          bestDist = d;
          bestTarget = m;
        }
      }
      if (bestTarget) {
        state.cabin.wardCooldown = CABIN_T4_WARD_INTERVAL;
        spawnTowerProjectile(
          state,
          'cabin_ward',
          CABIN_CENTER_X,
          4.8,
          bestTarget,
          CABIN_T4_WARD_DAMAGE,
          0,
        );
        emitEvent(state, {
          kind: 'spark_cast',
          x: CABIN_CENTER_X,
          y: 4.8,
          targetX: bestTarget.x,
          targetY: bestTarget.y,
          color: '#ffe57f',
        });
      }
    }
  }

  // 6. Bramble the Black Cat: scoops drops & swipes monsters with catZoomies
  updateCatNightBehavior(state, dt);

  // 7. Update projectiles & impacts
  const activeProjectiles = [];
  for (const p of state.projectiles) {
    if (p.homing && p.targetId !== null) {
      const tracked = findProjectileTarget(state, p.targetId);
      if (tracked) {
        p.targetX = tracked.x;
        p.targetY = tracked.y;
      }
    }

    const vx = p.targetX - p.x;
    const vy = p.targetY - p.y;
    const dist = Math.hypot(vx, vy);
    const step = p.speed * dt;

    if (dist <= step + 0.14) {
      const isLanternOrSpark = p.antiWispMultiplier > 1.0;
      if (p.splashRadius > 0) {
        for (const m of state.monsters) {
          if (m.hp <= 0) continue;
          if (Math.hypot(m.x - p.targetX, m.y - p.targetY) <= p.splashRadius) {
            applyMonsterDamage(state, m, p.damage, isLanternOrSpark);
          }
        }
      } else {
        let hit = findProjectileTarget(state, p.targetId);
        if (!hit) {
          let closestDist = 0.7;
          for (const m of state.monsters) {
            if (m.hp <= 0) continue;
            const md = Math.hypot(m.x - p.targetX, m.y - p.targetY);
            if (md <= closestDist) {
              closestDist = md;
              hit = m;
            }
          }
        }
        if (hit) {
          applyMonsterDamage(state, hit, p.damage, isLanternOrSpark);
        }
      }
    } else {
      p.x += (vx / dist) * step;
      p.y += (vy / dist) * step;
      activeProjectiles.push(p);
    }
  }
  state.projectiles = activeProjectiles;

  // 8. Prune defeated monsters & age drops
  state.monsters = state.monsters.filter((m) => m.hp > 0);
  for (const drop of state.drops) {
    drop.age += dt;
  }

  // 9. Victory / Defeat checks
  if (state.cabin.hp <= 0) {
    resolveDawn(state, false);
    return;
  }
  if (state.waveQueue.length === 0 && state.monsters.length === 0) {
    resolveDawn(state, true);
  }
}

function moveCatToward(state: GameState, tx: number, ty: number, speed: number, dt: number): void {
  const vx = tx - state.cat.x;
  const vy = ty - state.cat.y;
  const dist = Math.hypot(vx, vy);
  if (dist < 1e-4) return;
  const step = Math.min(dist, speed * dt);
  state.cat.x += (vx / dist) * step;
  state.cat.y += (vy / dist) * step;
  if (Math.abs(vx) > 0.01) {
    state.cat.facingX = vx > 0 ? 1 : -1;
  }
}

function updateCatNightBehavior(state: GameState, dt: number): void {
  const zoomies = state.buffs.catZoomies;
  const catSpeed = zoomies ? 4.1 : 2.3;
  const dropSearchRange = zoomies ? 12.0 : 3.6;

  // Always auto-scoop drops right next to Bramble
  collectDropsNear(state, state.cat.x, state.cat.y, 0.85);

  // Seek nearest Ember drop within search range
  let nearestDrop = null;
  let bestDropDist = dropSearchRange;
  for (const drop of state.drops) {
    const distFromCabin = Math.hypot(drop.x - CABIN_CENTER_X, drop.y - CABIN_CENTER_Y);
    if (distFromCabin > dropSearchRange) continue;
    const d = Math.hypot(drop.x - state.cat.x, drop.y - state.cat.y);
    if (d < bestDropDist) {
      bestDropDist = d;
      nearestDrop = drop;
    }
  }

  if (nearestDrop) {
    moveCatToward(state, nearestDrop.x, nearestDrop.y, catSpeed, dt);
    collectDropsNear(state, state.cat.x, state.cat.y, 0.85);
    return;
  }

  // With Ghostberry Jam zoomies, Bramble swipes nearby monsters!
  if (zoomies) {
    let target: Monster | null = null;
    let bestDist = 4.5;
    for (const m of state.monsters) {
      if (m.hp <= 0) continue;
      const distFromCabin = Math.hypot(m.x - CABIN_CENTER_X, m.y - CABIN_CENTER_Y);
      if (distFromCabin > 4.5) continue;
      const d = Math.hypot(m.x - state.cat.x, m.y - state.cat.y);
      if (d < bestDist) {
        bestDist = d;
        target = m;
      }
    }

    if (target) {
      moveCatToward(state, target.x, target.y, catSpeed, dt);
      if (
        Math.hypot(target.x - state.cat.x, target.y - state.cat.y) <= 0.85 &&
        state.cat.attackCooldown <= 0
      ) {
        state.cat.attackCooldown = CAT_ZOOMIES_COOLDOWN;
        applyMonsterDamage(state, target, CAT_ZOOMIES_DAMAGE, false);
      }
      return;
    }
  }

  // Trot back to the porch
  moveCatToward(state, state.cat.homeX, state.cat.homeY, 2.0, dt);
}

export function stepSimulation(state: GameState, dtSeconds: number): void {
  if (!Number.isFinite(dtSeconds) || dtSeconds <= 0 || state.phase === 'dawn_summary') {
    return;
  }
  const rawDt = clamp(dtSeconds, 0, 0.25);

  if (state.phase === 'day') {
    state.cat.moodTimer = Math.max(0, state.cat.moodTimer - rawDt);
    moveCatToward(state, state.cat.homeX, state.cat.homeY, 2.0, rawDt);

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const s = state.tiles[r][c].structure;
        if (s && s.pulseTimer > 0) {
          s.pulseTimer = Math.max(0, s.pulseTimer - rawDt);
        }
      }
    }

    if (!state.dayPaused) {
      state.dayTimeLeft = Math.max(0, state.dayTimeLeft - rawDt);
      if (state.dayTimeLeft <= 0) {
        startNight(state);
      }
    }
    return;
  }

  // Night phase: run 1 or 2 deterministic substeps matching nightSpeed
  const substeps = state.nightSpeed === 2 ? 2 : 1;
  for (let i = 0; i < substeps; i++) {
    if (state.phase !== 'night') break;
    stepNightSubstep(state, rawDt);
  }
}

function countTotalSeedsAndCrops(state: GameState): number {
  let total =
    state.seeds.pumpkin +
    state.seeds.wispberry +
    state.seeds.boneturnip +
    state.seeds.moonbloom;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (state.tiles[r][c].crop !== null) {
        total += 1;
      }
    }
  }
  return total;
}

export function resolveDawn(state: GameState, survived: boolean): DawnSummary {
  const nightNumber = state.day;

  // Auto-collect all remaining drops on victory
  if (survived) {
    for (const drop of state.drops) {
      state.resources.embers += drop.embers;
      state.resources.wood += drop.wood;
      state.resources.stone += drop.stone;
      state.nightStats.embersCollected += drop.embers;
    }
  }

  state.monsters = [];
  state.projectiles = [];
  state.drops = [];
  state.waveQueue = [];

  // Identify Scarecrows for Dawn auto-watering
  const scarecrows: Array<{ col: number; row: number; radius: number }> = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const s = state.tiles[r][c].structure;
      if (s && s.type === 'scarecrow') {
        scarecrows.push({
          col: c,
          row: r,
          radius: getStructureStats('scarecrow', s.level).auraRadius,
        });
      }
    }
  }

  // Advance crops overnight
  let cropsMatured = 0;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const crop = state.tiles[r][c].crop;
      if (!crop) continue;

      const wasMature = crop.growth >= crop.maxGrowth;
      const gain = crop.watered ? 2 : 1;
      crop.growth = Math.min(crop.maxGrowth, crop.growth + gain);
      if (!wasMature && crop.growth >= crop.maxGrowth) {
        cropsMatured += 1;
      }

      const coveredByScarecrow = scarecrows.some(
        (sc) => Math.hypot(sc.col - c, sc.row - r) <= sc.radius,
      );
      if (coveredByScarecrow) {
        crop.watered = true;
        crop.wateredBonus = true;
      } else {
        crop.watered = false;
      }
    }
  }

  // Reset daily flags & night buffs
  state.cat.pettedToday = false;
  state.cat.x = state.cat.homeX;
  state.cat.y = state.cat.homeY;
  state.buffs.ciderBuff = false;
  state.buffs.catZoomies = false;
  state.buffs.incenseBuff = false;
  state.energy = state.maxEnergy;
  state.cabin.warmth = Math.max(0, state.cabin.warmth - DAWN_WARMTH_DECAY);

  let summary: DawnSummary;

  if (survived) {
    const emberBonus = 4 + nightNumber * 2;
    const woodBonus = 3;
    const stoneBonus = 1;

    state.resources.embers += emberBonus;
    state.resources.wood += woodBonus;
    state.resources.stone += stoneBonus;

    // Cozy 25% repair on surviving fences
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const s = state.tiles[r][c].structure;
        if (s && s.type === 'fence' && s.hp < s.maxHp) {
          s.hp = Math.min(s.maxHp, s.hp + Math.ceil(s.maxHp * 0.25));
        }
      }
    }

    state.totalNightsSurvived += 1;
    if (state.nightStats.bossDefeated && nightNumber >= 7) {
      state.trophyUnlocked = true;
    }
    state.day += 1;

    summary = {
      nightNumber,
      survived: true,
      monstersDefeated: state.nightStats.monstersDefeated,
      embersEarned: state.nightStats.embersCollected + emberBonus,
      woodBonus,
      stoneBonus,
      emberLoss: 0,
      cropsMatured,
      bossDefeated: state.nightStats.bossDefeated,
    };
  } else {
    // Forgiving defeat recovery: retry same night, keep farm & buildings!
    state.cabin.hp = Math.ceil(state.cabin.maxHp * 0.5);
    const emberLoss = Math.min(15, Math.floor(state.resources.embers * 0.2));
    state.resources.embers = Math.max(0, state.resources.embers - emberLoss);

    // Zero-resource safety net
    if (state.resources.wood < 6) {
      state.resources.wood = 6;
    }
    if (countTotalSeedsAndCrops(state) === 0 && state.resources.embers < 5) {
      state.seeds.pumpkin += 1;
    }

    summary = {
      nightNumber,
      survived: false,
      monstersDefeated: state.nightStats.monstersDefeated,
      embersEarned: state.nightStats.embersCollected,
      woodBonus: 0,
      stoneBonus: 0,
      emberLoss,
      cropsMatured,
      bossDefeated: false,
    };
  }

  state.phase = 'dawn_summary';
  state.lastDawnSummary = summary;

  emitEvent(state, {
    kind: 'dawn',
    x: CABIN_CENTER_X,
    y: CABIN_CENTER_Y,
    text: survived ? `Dawn of Day ${state.day}` : `Dawn — Try Night ${nightNumber} Again`,
    color: survived ? '#ffd166' : '#ff9671',
    value: state.day,
  });

  return summary;
}

export function dismissDawnSummary(state: GameState): ActionResult {
  if (state.phase !== 'dawn_summary') {
    return { ok: false, reason: 'not_dawn_summary' };
  }

  state.phase = 'day';
  state.dayTimeLeft = state.dayDuration;

  // Ensure player never gets completely seedless/broke
  if (countTotalSeedsAndCrops(state) === 0 && state.resources.embers < 5) {
    state.seeds.pumpkin += 1;
  }

  // Regrow 1-2 wild obstacles on empty outer clearing tiles if fewer than 6 remain
  let obstacleCount = 0;
  const regrowthCandidates: Tile[] = [];

  for (let r = 1; r < ROWS - 1; r++) {
    for (let c = 1; c < COLS - 1; c++) {
      const tile = state.tiles[r][c];
      if (tile.obstacle !== null) {
        obstacleCount += 1;
        continue;
      }
      const isOuterClearing = c === 1 || c === COLS - 2 || r === 1 || r === ROWS - 2;
      if (
        isOuterClearing &&
        tile.kind === 'clearing' &&
        !tile.tilled &&
        tile.crop === null &&
        tile.structure === null &&
        !isReservedTrailTile(c, r)
      ) {
        regrowthCandidates.push(tile);
      }
    }
  }

  if (obstacleCount < 6 && regrowthCandidates.length > 0) {
    for (let i = regrowthCandidates.length - 1; i > 0; i--) {
      const j = Math.floor(nextRand(state) * (i + 1));
      const tmp = regrowthCandidates[i];
      regrowthCandidates[i] = regrowthCandidates[j];
      regrowthCandidates[j] = tmp;
    }

    const toRegrow = Math.min(2, 6 - obstacleCount, regrowthCandidates.length);
    const pool: ObstacleType[] = ['wood', 'stone', 'bramble'];
    for (let i = 0; i < toRegrow; i++) {
      const obsType = pool[Math.floor(nextRand(state) * pool.length)];
      const obsDef = OBSTACLE_DEFS[obsType];
      regrowthCandidates[i].obstacle = {
        type: obsType,
        hp: obsDef.maxHp,
        maxHp: obsDef.maxHp,
      };
    }
  }

  return { ok: true };
}

export function getLightSources(state: GameState): LightSource[] {
  const lights: LightSource[] = [];

  // Cabin hearth light scales with Warmth tier
  const tier = getWarmthTier(state.cabin.warmth);
  const cabinRadius = tier === 'toasty' ? 4.4 : tier === 'cozy' ? 3.4 : 2.4;
  lights.push({
    x: CABIN_CENTER_X,
    y: 4.9,
    radius: cabinRadius,
    color: '#ff9e42',
    flicker: 0.06,
  });

  // Structures & Mature Moonblooms
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const tile = state.tiles[r][c];
      if (tile.structure) {
        const stats = getStructureStats(tile.structure.type, tile.structure.level);
        if (stats.lightRadius > 0) {
          lights.push({
            x: c + 0.5,
            y: r + 0.5,
            radius: stats.lightRadius,
            color: STRUCTURE_DEFS[tile.structure.type].lightColor,
            flicker: tile.structure.type === 'torch' || tile.structure.type === 'candle' ? 0.08 : 0.04,
          });
        }
      }
      if (
        tile.crop &&
        tile.crop.type === 'moonbloom' &&
        tile.crop.growth >= tile.crop.maxGrowth
      ) {
        lights.push({
          x: c + 0.5,
          y: r + 0.5,
          radius: MOONBLOOM_LIGHT_RADIUS,
          color: '#8ec5ff',
          flicker: 0.03,
        });
      }
    }
  }

  // Active Projectiles
  for (const p of state.projectiles) {
    lights.push({
      x: p.x,
      y: p.y,
      radius: 1.15,
      color: p.color,
      flicker: 0.04,
    });
  }

  return lights;
}
