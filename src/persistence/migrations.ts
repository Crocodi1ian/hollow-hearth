import type { ContentRegistries } from '../content/registry.ts';
import type {
  BuildingId,
  CropId,
  EntityId,
  ResourceCost,
  TileCoord,
} from '../core/types.ts';
import {
  createEmptySeeds,
  createEmptyWallet,
  createInitialSimState,
  rebuildStaticLightCache,
  type BuildingEntity,
  type SimState,
  type VillagerEntity,
} from '../sim/state.ts';
import {
  DIRTY_FOG,
  DIRTY_NAV,
  DIRTY_TERRAIN,
  MOVE_COST_BOG,
  MOVE_COST_BUILDING_BREACH,
  MOVE_COST_NORMAL,
  MOVE_COST_ROUGH,
  MOVE_COST_WALL_BREACH,
  TerrainId,
  TILE_FLAG_RECLAIMED_EVER,
  TILE_FLAG_TILLED,
  TILE_FLAG_WATERED,
  TILE_FLAG_WATERED_BONUS,
  type IWorldState,
  type WorldGeneratorFn,
  type WorldStateFactoryFn,
} from '../world/types.ts';
import {
  LEGACY_V1_COLS,
  LEGACY_V1_OFFSET_COL,
  LEGACY_V1_OFFSET_ROW,
  LEGACY_V1_ROWS,
  LEGACY_V2_CABIN_CENTER_COL,
  LEGACY_V2_CABIN_CENTER_ROW,
  LEGACY_V2_COLS,
  LEGACY_V2_ROWS,
  validateLegacyV1State,
  validateLegacyV2State,
  type LegacyCropType,
  type LegacyLandmarkType,
  type LegacyNightModifier,
  type LegacyOnboardingState,
  type LegacyStructureType,
  type LegacyTileBiome,
  type LegacyTileKind,
  type LegacyV1State,
  type LegacyV2State,
  type LegacyV2Tile,
} from './schema.ts';

const LEGACY_V2_CABIN_MAX_ENERGY: readonly number[] = [16, 20, 24, 28];
const LEGACY_V2_DAY_DURATION_SECONDS = 90;

const LEGACY_TOWER_TYPES = new Set<LegacyStructureType>([
  'candle',
  'pumpkin_cannon',
  'bramble_snare',
  'lantern_spire',
  'salt_bell',
]);

const LEGACY_LANDMARK_COORDS: Record<LegacyLandmarkType, { col: number; row: number }> = {
  wishing_well: { col: 3, row: 3 },
  waystone: { col: 15, row: 3 },
  berry_thicket: { col: 3, row: 11 },
  hollow_stump: { col: 15, row: 11 },
};

const CROP_V2_TO_V3: Record<LegacyCropType, CropId> = {
  pumpkin: 'cinder_pumpkin',
  wispberry: 'wisp_berry',
  boneturnip: 'bone_turnip',
  moonbloom: 'moonbloom',
};

function getLegacyNightModifier(day: number): LegacyNightModifier {
  if (day > 0 && day % 10 === 0) return 'blood_moon';
  if (day > 0 && day % 5 === 0) return 'harvest_moon';
  return 'none';
}

function classifyV2TileKind(col: number, row: number): LegacyTileKind {
  if ((col === 9 && row === 0) || (col === 0 && row === 7) || (col === 18 && row === 7) || (col === 9 && row === 14)) {
    return 'gate';
  }
  if (col === 0 || col === LEGACY_V2_COLS - 1 || row === 0 || row === LEGACY_V2_ROWS - 1) {
    return 'forest';
  }
  if (col >= 8 && col <= 10 && (row === 6 || row === 7)) {
    return 'cabin';
  }
  if (col === 9 && (row === 8 || row === 9)) {
    return 'porch_path';
  }
  return 'clearing';
}

function classifyV2Biome(col: number, row: number, kind: LegacyTileKind): LegacyTileBiome {
  if (kind === 'forest' || kind === 'gate') return 'forest_edge';
  const dist = Math.hypot(col - LEGACY_V2_CABIN_CENTER_COL, row - LEGACY_V2_CABIN_CENTER_ROW);
  if (dist <= 4.2) return 'homestead';
  if (col <= 6 && row <= 5) return 'fertile_glade';
  if (col >= 13 && row >= 9) return 'deep_woods';
  return 'meadow';
}

function createLegacyOnboarding(isVeteran: boolean): LegacyOnboardingState {
  if (isVeteran) {
    return {
      active: false,
      step: 'complete',
      dismissed: true,
      completedFlags: {
        harvested: true,
        planted: true,
        watered: true,
        clearedObstacle: true,
        pettedCat: true,
        builtTower: true,
        startedNight: true,
        castSpark: true,
        day2Explored: true,
      },
    };
  }
  return {
    active: true,
    step: 'harvest_crop',
    dismissed: false,
    completedFlags: {
      harvested: false,
      planted: false,
      watered: false,
      clearedObstacle: false,
      pettedCat: false,
      builtTower: false,
      startedNight: false,
      castSpark: false,
      day2Explored: false,
    },
  };
}

/**
 * Self-contained lossless v1 (9x11) -> v2 (19x15) translator with exact (+5, +2)
 * interior embedding and zero dependency on legacy Rev 2.0 game modules.
 */
export function migrateV1ToV2(v1: LegacyV1State): LegacyV2State | null {
  if (!validateLegacyV1State(v1)) return null;

  const landmarkByCoord = new Map<string, LegacyLandmarkType>();
  for (const [lmType, coord] of Object.entries(LEGACY_LANDMARK_COORDS) as Array<
    [LegacyLandmarkType, { col: number; row: number }]
  >) {
    landmarkByCoord.set(`${coord.col},${coord.row}`, lmType);
  }

  // 1. Construct clean 19x15 v2 board shell
  const tiles: LegacyV2Tile[][] = [];
  for (let r = 0; r < LEGACY_V2_ROWS; r++) {
    const row: LegacyV2Tile[] = [];
    for (let c = 0; c < LEGACY_V2_COLS; c++) {
      const kind = classifyV2TileKind(c, r);
      const biome = classifyV2Biome(c, r, kind);
      const lmType = landmarkByCoord.get(`${c},${r}`);
      row.push({
        col: c,
        row: r,
        kind,
        biome,
        tilled: false,
        obstacle: null,
        crop: null,
        structure: null,
        landmark: lmType
          ? { type: lmType, restored: false, usedToday: false, pulseTimer: 0 }
          : null,
        decorVariant: (c + r) % 4,
      });
    }
    tiles.push(row);
  }

  // 2. Embed v1 interior (cols 1..7, rows 1..9) into (+5, +2) -> cols 6..12, rows 3..11
  let hasAnyDefenseTower = false;
  let maxIdSeen = Math.max(1, v1.nextEntityId);

  for (let r1 = 1; r1 < LEGACY_V1_ROWS - 1; r1++) {
    for (let c1 = 1; c1 < LEGACY_V1_COLS - 1; c1++) {
      const src = v1.tiles[r1][c1];
      const dst = tiles[r1 + LEGACY_V1_OFFSET_ROW][c1 + LEGACY_V1_OFFSET_COL];

      dst.tilled = src.tilled;
      dst.decorVariant = src.decorVariant;
      dst.obstacle = src.obstacle ? { ...src.obstacle } : null;
      dst.crop = src.crop ? { ...src.crop } : null;

      if (src.structure) {
        if (LEGACY_TOWER_TYPES.has(src.structure.type)) {
          hasAnyDefenseTower = true;
        }
        if (src.structure.id >= maxIdSeen) {
          maxIdSeen = src.structure.id + 1;
        }
        dst.structure = {
          ...src.structure,
          targeting: 'closest',
        };
      } else {
        dst.structure = null;
      }
    }
  }

  // 3. Preserve cabin energy upgrade delta and veteran onboarding rules
  const cabinLevel = Math.max(1, Math.min(LEGACY_V2_CABIN_MAX_ENERGY.length, v1.cabin.level));
  const tierMaxEnergy = LEGACY_V2_CABIN_MAX_ENERGY[cabinLevel - 1];
  const newMaxEnergy = Math.max(v1.maxEnergy, tierMaxEnergy);
  const energyDelta = Math.max(0, newMaxEnergy - v1.maxEnergy);
  const migratedEnergy = Math.min(newMaxEnergy, v1.energy + energyDelta);

  const isVeteran = v1.day > 1 || v1.totalNightsSurvived > 0;
  const onboarding = createLegacyOnboarding(isVeteran);
  if (!isVeteran) {
    if (v1.cat.pettedToday) onboarding.completedFlags.pettedCat = true;
    if (hasAnyDefenseTower) onboarding.completedFlags.builtTower = true;
    if (v1.phase === 'night') {
      onboarding.completedFlags.startedNight = true;
      onboarding.step = 'cast_spark';
    } else if (v1.phase === 'dawn_summary') {
      onboarding.step = 'day2_expand';
    }
  }

  // 4. Translate dynamic entities by exact (+5, +2) offset
  const migrated: LegacyV2State = {
    version: 2,
    rngState: v1.rngState,
    nextEntityId: Math.max(v1.nextEntityId, maxIdSeen),
    gridVersion: 1,
    day: v1.day,
    phase: v1.phase,
    dayTimeLeft: v1.dayTimeLeft,
    dayDuration: LEGACY_V2_DAY_DURATION_SECONDS,
    dayPaused: v1.dayPaused,
    nightPaused: false,
    nightSpeed: v1.nightSpeed === 2 ? 2 : 1,
    nightModifier: v1.phase === 'night' ? getLegacyNightModifier(v1.day) : 'none',
    selectedSeed: v1.selectedSeed,
    resources: { ...v1.resources },
    inventory: { ...v1.inventory },
    seeds: { ...v1.seeds },
    energy: migratedEnergy,
    maxEnergy: newMaxEnergy,
    cabin: { ...v1.cabin, level: cabinLevel },
    cat: {
      ...v1.cat,
      x: v1.cat.x + LEGACY_V1_OFFSET_COL,
      y: v1.cat.y + LEGACY_V1_OFFSET_ROW,
      homeX: v1.cat.homeX + LEGACY_V1_OFFSET_COL,
      homeY: v1.cat.homeY + LEGACY_V1_OFFSET_ROW,
    },
    buffs: { ...v1.buffs },
    onboarding,
    tiles,
    monsters: v1.monsters.map((m) => ({
      ...m,
      x: m.x + LEGACY_V1_OFFSET_COL,
      y: m.y + LEGACY_V1_OFFSET_ROW,
    })),
    projectiles: v1.projectiles.map((p) => ({
      ...p,
      x: p.x + LEGACY_V1_OFFSET_COL,
      y: p.y + LEGACY_V1_OFFSET_ROW,
      targetX: p.targetX + LEGACY_V1_OFFSET_COL,
      targetY: p.targetY + LEGACY_V1_OFFSET_ROW,
    })),
    drops: v1.drops.map((d) => ({
      ...d,
      x: d.x + LEGACY_V1_OFFSET_COL,
      y: d.y + LEGACY_V1_OFFSET_ROW,
    })),
    waveQueue: v1.waveQueue.map((w) => ({ ...w })),
    nightStats: { ...v1.nightStats },
    sparkCooldown: v1.sparkCooldown,
    totalNightsSurvived: v1.totalNightsSurvived,
    totalMonstersDefeated: v1.totalMonstersDefeated,
    trophyUnlocked: v1.trophyUnlocked,
    lastDawnSummary: v1.lastDawnSummary ? { ...v1.lastDawnSummary } : null,
  };

  return validateLegacyV2State(migrated) ? migrated : null;
}

// ─── Stage B: Lossless v2 -> v3 Homestead Migration ──────────────────────────
function addResourceCost(wallet: SimState['wallet'], cost: ResourceCost): void {
  for (const [k, v] of Object.entries(cost)) {
    if (typeof v === 'number' && v > 0) {
      const resId = k as keyof SimState['wallet'];
      wallet[resId] = (wallet[resId] ?? 0) + v;
    }
  }
}

function terrainNativeMoveCost(terrain: number): number {
  if (terrain === TerrainId.MARSH_BOG) return MOVE_COST_BOG;
  if (terrain === TerrainId.SHOALS_BEACH || terrain === TerrainId.BASALT_CRAG) {
    return MOVE_COST_ROUGH;
  }
  return MOVE_COST_NORMAL;
}

function clearObstacleAt(state: SimState, tx: number, ty: number): void {
  const { world } = state;
  if (!world.inBounds(tx, ty)) return;
  const idx = world.tileIndex(tx, ty);
  const obsId = world.grid.obstacleAt[idx];
  if (obsId !== 0) {
    state.obstacles.delete(obsId);
    world.grid.obstacleAt[idx] = 0;
    world.updateMoveCostAt(tx, ty, terrainNativeMoveCost(world.grid.terrainId[idx]));
  }
}

function canPlaceSingleTile(world: IWorldState, tx: number, ty: number): boolean {
  if (!world.inBounds(tx, ty)) return false;
  if (!world.isWalkableTerrain(tx, ty)) return false;
  const idx = world.tileIndex(tx, ty);
  return (
    world.grid.buildingAt[idx] === 0 &&
    world.grid.shrineAt[idx] === 0 &&
    world.grid.cropAt[idx] === 0
  );
}

/**
 * Deterministic spiral search starting at preferred (tx, ty) up to maxRadius = 6.
 */
function findOpenPlacementTile(
  world: IWorldState,
  preferredTx: number,
  preferredTy: number,
  maxRadius = 6,
): TileCoord | null {
  if (canPlaceSingleTile(world, preferredTx, preferredTy)) {
    return { tx: preferredTx, ty: preferredTy };
  }

  for (let r = 1; r <= maxRadius; r++) {
    const candidates: Array<{ tx: number; ty: number; dSq: number }> = [];
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const nx = preferredTx + dx;
        const ny = preferredTy + dy;
        if (canPlaceSingleTile(world, nx, ny)) {
          candidates.push({ tx: nx, ty: ny, dSq: dx * dx + dy * dy });
        }
      }
    }
    if (candidates.length > 0) {
      candidates.sort((a, b) => a.dSq - b.dSq || a.ty - b.ty || a.tx - b.tx);
      return { tx: candidates[0].tx, ty: candidates[0].ty };
    }
  }

  return null;
}

function stampCircularReclamation(
  world: IWorldState,
  centerX: number,
  centerY: number,
  radius: number,
): void {
  const { grid } = world;
  const rCeil = Math.ceil(radius);
  const rSq = radius * radius;
  const minX = Math.max(0, Math.floor(centerX) - rCeil);
  const maxX = Math.min(grid.width - 1, Math.ceil(centerX) + rCeil);
  const minY = Math.max(0, Math.floor(centerY) - rCeil);
  const maxY = Math.min(grid.height - 1, Math.ceil(centerY) + rCeil);

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const dx = x + 0.5 - centerX;
      const dy = y + 0.5 - centerY;
      if (dx * dx + dy * dy <= rSq) {
        const idx = y * grid.width + x;
        grid.islandMiasma[idx] = 0;
        grid.wardStrength[idx] = Math.max(grid.wardStrength[idx], 1);
        grid.tileFlags[idx] |= TILE_FLAG_RECLAIMED_EVER;
        world.markChunkDirty(x, y, DIRTY_FOG | DIRTY_TERRAIN);
      }
    }
  }
}

function recomputeReclaimedMetrics(world: IWorldState): number {
  const { grid } = world;
  let reclaimed = 0;
  for (let i = 0; i < grid.islandMiasma.length; i++) {
    const t = grid.terrainId[i];
    const isLand = t >= TerrainId.SHOALS_BEACH && t <= TerrainId.CLIFF_ROCK;
    if (isLand && grid.islandMiasma[i] < 0.35) {
      reclaimed++;
    }
  }
  world.reclaimedLandTiles = reclaimed;
  return world.totalLandTiles > 0
    ? Math.min(100, (reclaimed / world.totalLandTiles) * 100)
    : 100;
}

function mapLegacyStructureToV3(
  legacyType: LegacyStructureType,
  torchCountPlaced: number,
): { defId: BuildingId; bonusEmbers: number } {
  switch (legacyType) {
    case 'candle':
      return { defId: 'candle_turret', bonusEmbers: 0 };
    case 'pumpkin_cannon':
      return { defId: 'jack_o_cannon', bonusEmbers: 0 };
    case 'bramble_snare':
      return { defId: 'bramble_snare', bonusEmbers: 0 };
    case 'lantern_spire':
      return { defId: 'lantern_spire', bonusEmbers: 0 };
    case 'salt_bell':
      return { defId: 'salt_bell_ward', bonusEmbers: 0 };
    case 'fence':
      return { defId: 'briar_wall', bonusEmbers: 0 };
    case 'torch':
      return {
        defId: torchCountPlaced < 2 ? 'hearth_beacon' : 'pumpkin_lamp',
        bonusEmbers: 0,
      };
    case 'scarecrow':
      return { defId: 'pumpkin_lamp', bonusEmbers: 10 };
  }
}

function createRescuedSignatureVillager(
  id: EntityId,
  content: ContentRegistries,
  archetypeId: 'barnaby_oak',
  spawnX: number,
  spawnY: number,
): VillagerEntity {
  const tmpl = content.villagers.get(archetypeId);
  return {
    id,
    archetypeId: tmpl.id,
    name: tmpl.name,
    title: tmpl.title,
    visualVariant: 0,
    traits: tmpl.traits,
    preferredJob: tmpl.preferredJob,
    favoriteGift: tmpl.favoriteGift,
    x: spawnX,
    y: spawnY,
    prevX: spawnX,
    prevY: spawnY,
    facingX: 1,
    homeId: null,
    jobId: tmpl.preferredJob,
    workplaceId: null,
    scheduleBlock: 'morning_shift',
    taskKind: 'idle',
    taskTargetX: spawnX,
    taskTargetY: spawnY,
    taskTimer: 0,
    activePath: [],
    pathIndex: 0,
    pendingPath: null,
    reservedKey: null,
    indoors: false,
    warmth: 90,
    rest: 95,
    social: 80,
    mood: 'cozy',
    spookedTimer: 0,
    playerFriendship: 100,
    chattedToday: false,
    giftedToday: false,
    perkUnlocked: false,
    bonds: {},
    activeFavor: null,
    speechTopic: null,
    speechTimer: 0,
  };
}

/**
 * Lossless Rev 2.0 (19x15) -> Rev 3.0 (80x80 procedural island) migration per Master Spec §6.2.
 */
export function migrateV2ToV3(
  v2: LegacyV2State,
  content: ContentRegistries,
  generateWorld: WorldGeneratorFn,
  createWorld: WorldStateFactoryFn,
): SimState | null {
  if (!validateLegacyV2State(v2)) return null;

  const seed = `LEGACY-${(v2.rngState >>> 0).toString(36).toUpperCase()}`;
  const generated = generateWorld(
    { seed, width: 80, height: 80, generatorVersion: 3 },
    content,
  );
  const world = createWorld(generated);

  const state = createInitialSimState(world, content, {
    seed,
    mapSize: 80,
    difficulty: 'standard_hearth',
    peacefulMode: false,
    startPreset: 'lone_cabin',
  });

  // Ensure monotonic ID allocation respects v2.nextEntityId
  state.nextEntityId = Math.max(state.nextEntityId, v2.nextEntityId);
  const allocId = (): EntityId => state.nextEntityId++;

  // Clear starter plots created by createInitialSimState so v2 crops/tilled tiles own the porch apron
  for (const crop of Array.from(state.crops.values())) {
    if (world.inBounds(crop.tx, crop.ty)) {
      const idx = world.tileIndex(crop.tx, crop.ty);
      world.grid.cropAt[idx] = 0;
    }
  }
  state.crops.clear();
  for (const plot of world.starterPlots) {
    if (world.inBounds(plot.tx, plot.ty)) {
      world.setTileFlag(plot.tx, plot.ty, TILE_FLAG_TILLED, false);
    }
  }

  // 1. Cabin tier, proportional HP clamped >= 50%, warmth & Safe Haven radius
  const cabinLevel = Math.max(1, Math.min(content.cabinTiers.length, v2.cabin.level));
  const tierDef = content.cabinTiers[cabinLevel - 1];
  const cabin = state.buildings.get(state.cabinBuildingId);
  const v3CabinCenterX = world.cabinAnchor.tx + 1;
  const v3CabinCenterY = world.cabinAnchor.ty + 1;

  if (cabin) {
    cabin.level = cabinLevel;
    cabin.maxHp = tierDef.maxHp;
    const hpRatio = v2.cabin.maxHp > 0 ? v2.cabin.hp / v2.cabin.maxHp : 1;
    const minSafeHp = Math.ceil(tierDef.maxHp * 0.5);
    cabin.hp = Math.min(
      tierDef.maxHp,
      Math.max(minSafeHp, Math.round(hpRatio * tierDef.maxHp)),
    );
    cabin.ruined = false;
  }
  state.cabinWarmth = Math.max(0, Math.min(state.cabinMaxWarmth, v2.cabin.warmth));
  state.cabinWardCooldown = Math.max(0, v2.cabin.wardCooldown);

  const safeHavenRadius = 11 + (cabinLevel - 1) * 3;
  stampCircularReclamation(world, v3CabinCenterX + 0.5, v3CabinCenterY + 0.5, safeHavenRadius);

  // 2. Resources, Pantry, Seeds, Buffs & Telemetry (100% preserved)
  const wallet = createEmptyWallet();
  wallet.timber = v2.resources.wood;
  wallet.stone = v2.resources.stone;
  wallet.embers = v2.resources.embers;
  wallet.cinder_pumpkin = v2.inventory.pumpkins;
  wallet.wisp_berry = v2.inventory.ghostberries;
  wallet.bone_turnip = v2.inventory.boneturnips;
  wallet.moonbloom = v2.inventory.moonblooms;
  wallet.provisions =
    2 * v2.inventory.pumpkins +
    2 * v2.inventory.ghostberries +
    2 * v2.inventory.boneturnips +
    1 * v2.inventory.moonblooms;
  state.wallet = wallet;

  const seeds = createEmptySeeds();
  seeds.cinder_pumpkin = v2.seeds.pumpkin;
  seeds.wisp_berry = v2.seeds.wispberry;
  seeds.bone_turnip = v2.seeds.boneturnip;
  seeds.moonbloom = v2.seeds.moonbloom;
  state.seeds = seeds;
  state.selectedSeed = CROP_V2_TO_V3[v2.selectedSeed];

  state.buffs = {
    ciderDaysLeft: v2.buffs.ciderBuff ? 1 : 0,
    incenseNightsLeft: v2.buffs.incenseBuff ? 1 : 0,
    hearthOilNightsLeft: 0,
    petZoomies: v2.buffs.catZoomies,
    festivalActiveTonight: false,
  };

  state.day = v2.day;
  state.totalNightsSurvived = v2.totalNightsSurvived;
  state.totalMonstersDefeated = v2.totalMonstersDefeated;
  state.trophyUnlocked = v2.trophyUnlocked;
  state.sparkCooldown = v2.sparkCooldown;
  state.paused = v2.dayPaused;
  state.speed = v2.nightSpeed === 2 ? 2 : 1;

  // 3. Relative Structure Placement (shifting dy >= 1 south by +1 for 3x2 -> 3x3 Cabin porch alignment!)
  let torchesPlaced = 0;
  let placedBeaconCount = 0;
  let placedDefenseCount = 0;

  for (let r = 0; r < LEGACY_V2_ROWS; r++) {
    for (let c = 0; c < LEGACY_V2_COLS; c++) {
      const tile = v2.tiles[r][c];
      if (!tile.structure) continue;

      const s = tile.structure;
      const mapped = mapLegacyStructureToV3(s.type, torchesPlaced);
      if (s.type === 'torch') torchesPlaced++;
      if (mapped.bonusEmbers > 0) {
        state.wallet.embers += mapped.bonusEmbers;
      }

      const def = content.buildings.get(mapped.defId);
      let level = Math.max(1, Math.min(def.maxLevel, s.level));
      if (s.level >= 3 && def.maxLevel < 3) {
        level = def.maxLevel;
        state.wallet.embers += 20;
        state.wallet.timber += 8;
        state.wallet.stone += 8;
      }

      const dx = c - LEGACY_V2_CABIN_CENTER_COL;
      const dy = r - LEGACY_V2_CABIN_CENTER_ROW;
      const targetX = v3CabinCenterX + dx;
      const targetY = v3CabinCenterY + dy + (dy >= 1 ? 1 : 0);

      const spot = findOpenPlacementTile(world, targetX, targetY, 6);
      if (!spot) {
        // 100% build cost refund on overflow
        addResourceCost(state.wallet, def.cost);
        if (level > 1 && def.upgradeCost) {
          addResourceCost(state.wallet, def.upgradeCost);
        }
        continue;
      }

      clearObstacleAt(state, spot.tx, spot.ty);
      const id = allocId();
      const targetMaxHp = level > 1 ? Math.round(def.maxHp * 1.45) : def.maxHp;
      const scaledHp = Math.min(
        targetMaxHp,
        Math.max(1, Math.round((s.hp / s.maxHp) * targetMaxHp)),
      );
      const building: BuildingEntity = {
        id,
        defId: mapped.defId,
        tx: spot.tx,
        ty: spot.ty,
        width: def.size[0],
        height: def.size[1],
        level,
        hp: scaledHp,
        maxHp: targetMaxHp,
        ruined: false,
        constructionProgress: 1,
        overbright: false,
        cooldown: s.cooldown,
        lastAngle: s.lastAngle,
        pulseTimer: s.pulseTimer,
        targeting: s.targeting,
        assignedVillagerIds: [],
      };
      state.buildings.set(id, building);

      const idx = world.tileIndex(spot.tx, spot.ty);
      world.grid.buildingAt[idx] = id;
      const moveCost = def.walkableTrap
        ? MOVE_COST_ROUGH
        : def.isWall
          ? MOVE_COST_WALL_BREACH
          : MOVE_COST_BUILDING_BREACH;
      world.updateMoveCostAt(spot.tx, spot.ty, moveCost);
      world.recomputePathWallMaskAround(spot.tx, spot.ty);
      world.markChunkDirty(spot.tx, spot.ty, DIRTY_TERRAIN | DIRTY_NAV);

      if (def.isFogAnchor) {
        placedBeaconCount++;
        const radius = def.fogPushRadius + (level > 1 ? 2 : 0);
        stampCircularReclamation(world, spot.tx + 0.5, spot.ty + 0.5, radius);
      }
      if (def.combat !== null) {
        placedDefenseCount++;
      }
    }
  }

  // 4. Relative Crops & Tilled Tiles (also shifted dy >= 1 -> +1 south!)
  for (let r = 0; r < LEGACY_V2_ROWS; r++) {
    for (let c = 0; c < LEGACY_V2_COLS; c++) {
      const tile = v2.tiles[r][c];
      if (!tile.tilled && !tile.crop) continue;

      const dx = c - LEGACY_V2_CABIN_CENTER_COL;
      const dy = r - LEGACY_V2_CABIN_CENTER_ROW;
      const targetX = v3CabinCenterX + dx;
      const targetY = v3CabinCenterY + dy + (dy >= 1 ? 1 : 0);

      if (tile.crop) {
        const cropId = CROP_V2_TO_V3[tile.crop.type];
        const cropDef = content.crops.get(cropId);
        const spot = findOpenPlacementTile(world, targetX, targetY, 6);
        if (!spot) {
          // 100% seed cost refund + seed return on overflow
          state.wallet.embers += cropDef.seedCostEmbers;
          state.seeds[cropId] += 1;
          continue;
        }
        clearObstacleAt(state, spot.tx, spot.ty);
        const cid = allocId();
        const idx = world.tileIndex(spot.tx, spot.ty);
        world.setTileFlag(spot.tx, spot.ty, TILE_FLAG_TILLED, true);
        if (tile.crop.watered) {
          world.setTileFlag(spot.tx, spot.ty, TILE_FLAG_WATERED, true);
        }
        if (tile.crop.wateredBonus) {
          world.setTileFlag(spot.tx, spot.ty, TILE_FLAG_WATERED_BONUS, true);
        }
        state.crops.set(cid, {
          id: cid,
          cropId,
          tx: spot.tx,
          ty: spot.ty,
          growth: tile.crop.growth,
          wateredToday: tile.crop.watered,
          wateredBonus: tile.crop.wateredBonus,
          perennialCooldown: 0,
        });
        world.grid.cropAt[idx] = cid;
      } else if (tile.tilled && canPlaceSingleTile(world, targetX, targetY)) {
        clearObstacleAt(state, targetX, targetY);
        world.setTileFlag(targetX, targetY, TILE_FLAG_TILLED, true);
      }
    }
  }

  // 5. Restored Landmarks -> Legacy Pioneer Boons, Barnaby & Pip unlocks
  let hasBarnaby = false;
  for (let r = 0; r < LEGACY_V2_ROWS; r++) {
    for (let c = 0; c < LEGACY_V2_COLS; c++) {
      const lm = v2.tiles[r][c].landmark;
      if (!lm || !lm.restored) continue;

      // Legacy Pioneer Boon per restored landmark
      state.wallet.timber += 20;
      state.wallet.stone += 15;
      state.wallet.embers += 35;
      state.wallet.witchstone += 1;

      if (lm.type === 'hollow_stump') {
        const stumpShrine = state.shrines.get('hollow_hearth_stump');
        if (stumpShrine) {
          stumpShrine.discovered = true;
          stumpShrine.cleansed = true;
        }
        if (!hasBarnaby) {
          hasBarnaby = true;
          const vId = allocId();
          const barnaby = createRescuedSignatureVillager(
            vId,
            content,
            'barnaby_oak',
            world.porchCoord.tx + 1.1,
            world.porchCoord.ty + 0.8,
          );
          state.villagers.set(vId, barnaby);
        }
      } else if (lm.type === 'wishing_well') {
        const wellShrine = state.shrines.get('forgotten_wishing_well');
        if (wellShrine) {
          wellShrine.discovered = true;
          wellShrine.cleansed = true;
        }
        const pip = state.pets.get('pip_toad');
        if (pip) {
          pip.adopted = true;
          pip.affection = Math.max(pip.affection, 100);
        }
      } else if (lm.type === 'waystone') {
        const wayShrine = state.shrines.get('ancient_runed_waystone');
        if (wayShrine) {
          wayShrine.discovered = true;
          wayShrine.cleansed = true;
        }
      }
    }
  }

  // 6. Bramble carryover with veteran affection scaling
  const bramble = state.pets.get('bramble_cat');
  if (bramble) {
    bramble.adopted = true;
    bramble.pettedToday = v2.cat.pettedToday;
    bramble.affection = Math.min(500, 100 + v2.totalNightsSurvived * 25);
    bramble.facingX = v2.cat.facingX || 1;
  }

  // Recompute reclaimedPct after cabin + beacon stamps
  state.reclaimedPct = recomputeReclaimedMetrics(world);

  // 7. Phase & Mid-Night / Dawn Recovery
  const mapSummary = (summary: NonNullable<LegacyV2State['lastDawnSummary']>) => ({
    nightNumber: summary.nightNumber,
    survived: summary.survived,
    monstersDefeated: summary.monstersDefeated,
    embersEarned: summary.embersEarned,
    timberBonus: summary.woodBonus,
    stoneBonus: summary.stoneBonus,
    cropsMatured: summary.cropsMatured,
    buildingsRepaired: 0,
    cozinessDelta: 0,
    reclaimedPct: state.reclaimedPct,
    bossDefeated: summary.bossDefeated,
  });

  if (v2.phase === 'night') {
    // Collect any ground drops straight into wallet and recover cleanly to Day morning
    for (const drop of v2.drops) {
      state.wallet.embers += drop.embers;
      state.wallet.timber += drop.wood;
      state.wallet.stone += drop.stone;
    }
    state.phase = 'day';
    state.clockHour = 8.0;
    state.phaseElapsed = 0;
    state.moonModifier = 'none';
    state.enemies.clear();
    state.projectiles.clear();
    state.drops.clear();
    state.waveQueue = [];
    state.lastDawnSummary = v2.lastDawnSummary ? mapSummary(v2.lastDawnSummary) : null;
  } else if (v2.phase === 'dawn_summary' && v2.lastDawnSummary) {
    state.phase = 'dawn_summary';
    state.clockHour = 6.0;
    state.phaseElapsed = 0;
    state.lastDawnSummary = mapSummary(v2.lastDawnSummary);
  } else {
    state.phase = 'day';
    const ratio = v2.dayDuration > 0 ? Math.max(0, Math.min(1, v2.dayTimeLeft / v2.dayDuration)) : 0.8;
    state.clockHour = Math.max(6.0, Math.min(17.5, 6.0 + (1 - ratio) * 11.5));
    state.phaseElapsed = Math.max(0, (1 - ratio) * state.dayDurationSeconds);
    state.lastDawnSummary = v2.lastDawnSummary ? mapSummary(v2.lastDawnSummary) : null;
  }

  // 8. Veteran onboarding bypass
  const isVeteran =
    v2.day > 1 || v2.totalNightsSurvived > 0 || v2.onboarding.step === 'complete';
  if (isVeteran) {
    state.onboarding = {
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
    };
  } else {
    state.onboarding = {
      active: v2.onboarding.active,
      dismissed: v2.onboarding.dismissed,
      step: 'harvest_crop',
      flags: {
        harvested: v2.onboarding.completedFlags.harvested,
        pettedBramble: v2.onboarding.completedFlags.pettedCat || v2.cat.pettedToday,
        placedBeacon: placedBeaconCount > 0,
        builtDefense: v2.onboarding.completedFlags.builtTower || placedDefenseCount > 0,
        survivedNight: v2.totalNightsSurvived > 0,
        rescuedVillager: state.villagers.size > 0,
      },
    };
  }

  // Guarantee nextEntityId stays strictly greater than v2.nextEntityId and all allocated entities
  let maxUsedId = state.nextEntityId - 1;
  for (const id of state.buildings.keys()) if (id > maxUsedId) maxUsedId = id;
  for (const id of state.crops.keys()) if (id > maxUsedId) maxUsedId = id;
  for (const id of state.obstacles.keys()) if (id > maxUsedId) maxUsedId = id;
  for (const sh of state.shrines.values()) if (sh.id > maxUsedId) maxUsedId = sh.id;
  for (const id of state.villagers.keys()) if (id > maxUsedId) maxUsedId = id;
  for (const p of state.pets.values()) if (p.id > maxUsedId) maxUsedId = p.id;
  state.nextEntityId = Math.max(v2.nextEntityId, maxUsedId + 1);

  state.wardFieldDirty = true;
  state.flowFieldDirty = true;
  state.cozinessDirty = true;
  state.lightsDirty = true;
  rebuildStaticLightCache(state, content);

  return state;
}

/**
 * Full lossless v1 (9x11) -> v2 (19x15) -> v3 (80x80) migration pipeline.
 */
export function migrateV1ToV3(
  v1: LegacyV1State,
  content: ContentRegistries,
  generateWorld: WorldGeneratorFn,
  createWorld: WorldStateFactoryFn,
): SimState | null {
  const v2 = migrateV1ToV2(v1);
  if (!v2) return null;
  return migrateV2ToV3(v2, content, generateWorld, createWorld);
}
