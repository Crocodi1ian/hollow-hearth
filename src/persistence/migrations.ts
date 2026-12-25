import type { ContentRegistries } from '../content/registry.ts';
import { SeededRng } from '../core/prng.ts';
import {
  CROP_IDS,
  DEFAULT_SANDBOX_RULES,
  RESOURCE_IDS,
  WILDLIFE_IDS,
  type BuildingId,
  type CropId,
  type EntityId,
  type ObstacleKind,
  type PetId,
  type ResourceCost,
  type ShrineId,
  type TileCoord,
  type UtilityActionId,
  type WildlifeId,
} from '../core/types.ts';
import {
  createDefaultWeatherState,
  createEmptySeeds,
  createEmptyWallet,
  createInitialSimState,
  populateInitialWildlife,
  rebuildStaticLightCache,
  recomputeCavernLightField,
} from '../sim/state.ts';
import type {
  BuildingEntity,
  CozyFavor,
  CropEntity,
  DropEntity,
  EnemyEntity,
  ObstacleEntity,
  PetEntity,
  ProjectileEntity,
  ShrineEntity,
  SimState,
  VillagerEntity,
  VillagerNeeds,
  VillagerWish,
  WildlifeEntity,
} from '../sim/types.ts';
import {
  allocateChemistryGrid,
  CAVERN_BIOME_INDEX_TO_ID,
  DIRTY_CAVERN,
  DIRTY_FOG,
  DIRTY_NAV,
  DIRTY_TERRAIN,
  MOVE_COST_BOG,
  MOVE_COST_BUILDING_BREACH,
  MOVE_COST_IMPASSABLE,
  MOVE_COST_NORMAL,
  MOVE_COST_PATH,
  MOVE_COST_ROUGH,
  MOVE_COST_SHALLOW_FORD,
  MOVE_COST_WALL_BREACH,
  TerrainId,
  TILE_FLAG_PATH,
  TILE_FLAG_PATH_TIER2,
  TILE_FLAG_PIER,
  TILE_FLAG_RECLAIMED_EVER,
  TILE_FLAG_TILLED,
  TILE_FLAG_WATERED,
  TILE_FLAG_WATERED_BONUS,
  type ChemistryGrid,
  type IWorldState,
  type WorldGeneratorFn,
  type WorldStateFactoryFn,
} from '../world/types.ts';
import {
  decodeQuantizedRle,
  decodeReclaimedRle,
  LEGACY_V1_COLS,
  LEGACY_V1_OFFSET_COL,
  LEGACY_V1_OFFSET_ROW,
  LEGACY_V1_ROWS,
  LEGACY_V2_CABIN_CENTER_COL,
  LEGACY_V2_CABIN_CENTER_ROW,
  LEGACY_V2_COLS,
  LEGACY_V2_ROWS,
  SAVE_VERSION,
  validateLegacyV1State,
  validateLegacyV2State,
  validateSavePayloadV3,
  validateSavePayloadV4,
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
  type SavePayloadV3,
  type SavePayloadV4,
} from './schema.ts';
import {
  applySurfaceTerrainOverrides,
  applyV4MigrationTerracing,
  type TerracingFootprint,
  type V4MigrationTerracingResult,
} from './terracing.ts';

export { applyV4MigrationTerracing, type TerracingFootprint, type V4MigrationTerracingResult };

const LEGACY_V2_CABIN_MAX_ENERGY: readonly number[] = [16, 20, 24, 28];
const LEGACY_V2_DAY_DURATION_SECONDS = 90;

const DYNAMIC_TILE_FLAG_MASK =
  TILE_FLAG_PATH |
  TILE_FLAG_TILLED |
  TILE_FLAG_WATERED |
  TILE_FLAG_WATERED_BONUS |
  TILE_FLAG_PATH_TIER2 |
  TILE_FLAG_PIER;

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

const CROP_V2_TO_V5: Record<LegacyCropType, CropId> = {
  pumpkin: 'cinder_pumpkin',
  wispberry: 'wisp_berry',
  boneturnip: 'bone_turnip',
  moonbloom: 'moonbloom',
};

function clampNeed(v: number): number {
  return Math.max(0, Math.min(100, Number.isFinite(v) ? v : 75));
}

export function createEmptyWildlifeTrust(): Record<WildlifeId, number> {
  const trust = {} as Record<WildlifeId, number>;
  for (const id of WILDLIFE_IDS) {
    trust[id] = 0;
  }
  return trust;
}

export function createDefaultVillagerNeeds(
  warmth = 90,
  rest = 95,
  belonging = 80,
): VillagerNeeds {
  return {
    warmth: clampNeed(warmth),
    nourishment: 82,
    rest: clampNeed(rest),
    belonging: clampNeed(belonging),
    craft: 76,
    wonder: 72,
  };
}

export function inferActionFromTaskKind(
  taskKind: VillagerEntity['taskKind'],
): { readonly action: UtilityActionId; readonly label: string } {
  switch (taskKind) {
    case 'work':
    case 'repair':
      return { action: 'work_shift', label: 'Tending town duties' };
    case 'socialize':
      return { action: 'socialize_neighbor', label: 'Chatting with neighbors' };
    case 'shelter':
      return { action: 'shelter_from_storm', label: 'Sheltering warmly' };
    case 'patrol':
      return { action: 'patrol_watch', label: 'Walking the lantern watch' };
    case 'retreat':
      return { action: 'retreat_spooked', label: 'Hurrying back to safety' };
    case 'commute':
      return { action: 'work_shift', label: 'Heading across town' };
    default:
      return { action: 'tinker_personal_project', label: 'Enjoying the autumn air' };
  }
}

export function convertLegacyFavorToWish(
  favor: CozyFavor,
  content: ContentRegistries,
): VillagerWish {
  const count = Math.max(1, favor.requiredCount);
  let title = 'Cozy Wish';
  let objectiveText = `Complete ${count} town request`;
  let kind: VillagerWish['kind'] = 'gift_item';

  if (favor.kind === 'harvest_crop') {
    kind = 'harvest_crop';
    const label = content.crops.has(favor.targetId as CropId)
      ? content.crops.get(favor.targetId as CropId).label
      : favor.targetId;
    title = `Fresh ${label}`;
    objectiveText = `Harvest ${count} ${label}`;
  } else if (favor.kind === 'place_building') {
    kind = 'place_building';
    const label = content.buildings.has(favor.targetId as BuildingId)
      ? content.buildings.get(favor.targetId as BuildingId).label
      : favor.targetId;
    title = `Build ${label}`;
    objectiveText = `Build ${count} ${label}`;
  } else if (favor.kind === 'gift_item') {
    kind = 'gift_item';
    const label = content.resources.has(favor.targetId as keyof SimState['wallet'])
      ? content.resources.get(favor.targetId as keyof SimState['wallet']).label
      : favor.targetId;
    title = `Share ${label}`;
    objectiveText = `Gift ${count} ${label}`;
  } else {
    kind = 'gift_item';
    title = 'Companion Cheer';
    objectiveText = `Spend time with town companions (${count})`;
  }

  return {
    id: favor.id,
    kind,
    title,
    objectiveText,
    targetId: favor.targetId,
    requiredCount: count,
    progress: favor.progress,
    rewardEmbers: favor.rewardEmbers,
    rewardFriendship: favor.rewardFriendship,
  };
}

export function ensureWorldChemistry(world: IWorldState): ChemistryGrid {
  if (world.chemistry) return world.chemistry;
  const chem = allocateChemistryGrid(world.grid.width, world.grid.height);
  (world as { chemistry: ChemistryGrid }).chemistry = chem;
  return chem;
}

/**
 * Resolves BUG-1 (stale `dawn_summary` auto-save trap): whenever a loaded or migrated
 * save carries `phase === 'dawn_summary'`, all Dawn rewards have already been applied, so
 * normalizing transitions cleanly into the next morning (`day = max(day + 1, nightNumber + 1)`,
 * `phase = 'day'`, `clockHour = 6.0`, `lastDawnSummary = null`) with cleared night entities & sea-fog.
 */
export function normalizeStaleDawnSummary(state: SimState): boolean {
  if (state.phase === 'dawn_summary') {
    const summaryNight = state.lastDawnSummary?.nightNumber ?? state.day;
    state.day = Math.max(state.day + 1, summaryNight + 1);
    state.phase = 'day';
    state.clockHour = 6.0;
    state.phaseElapsed = 0;
    state.lastDawnSummary = null;
    state.isLanternNight = false;
    state.nightStats = {
      elapsed: 0,
      monstersDefeated: 0,
      embersCollected: 0,
      bossDefeated: false,
      totalWaveMonsters: 0,
    };
    state.enemies.clear();
    state.projectiles.clear();
    state.waveQueue = [];
    state.world.grid.seaFogCurr.fill(0);
    state.world.grid.seaFogNext.fill(0);
    state.world.grid.seaFogVersion++;
    if (state.peacefulMode || state.sandboxRules?.frontierMode === 'cozy_peaceful') {
      state.moonModifier = 'peaceful_autumn';
    } else if (state.moonModifier === 'blood_moon' || state.moonModifier === 'harvest_moon' || state.moonModifier === 'sea_squall' || state.moonModifier === 'all_hallows') {
      state.moonModifier = 'none';
    }
    return true;
  }

  if (state.phase === 'day' && state.lastDawnSummary !== null) {
    state.lastDawnSummary = null;
    return true;
  }

  return false;
}

function getLegacyNightModifier(day: number): LegacyNightModifier {
  if (day > 0 && day % 10 === 0) return 'blood_moon';
  if (day > 0 && day % 5 === 0) return 'harvest_moon';
  return 'none';
}

function classifyV2TileKind(col: number, row: number): LegacyTileKind {
  if (
    (col === 9 && row === 0) ||
    (col === 0 && row === 7) ||
    (col === 18 && row === 7) ||
    (col === 9 && row === 14)
  ) {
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
 * Stage A: Self-contained lossless v1 (9x11) -> v2 (19x15) translator with exact (+5, +2)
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

// ─── Shared Migration Terrain & Placement Helpers ────────────────────────────
function addResourceCost(wallet: SimState['wallet'], cost: ResourceCost): void {
  for (const [k, v] of Object.entries(cost)) {
    if (typeof v === 'number' && v > 0) {
      const resId = k as keyof SimState['wallet'];
      wallet[resId] = (wallet[resId] ?? 0) + v;
    }
  }
}

function terrainNativeMoveCost(terrain: number, waterDepth = 0): number {
  switch (terrain) {
    case TerrainId.MARSH_BOG:
      return MOVE_COST_BOG;
    case TerrainId.SHOALS_BEACH:
    case TerrainId.BASALT_CRAG:
      return MOVE_COST_ROUGH;
    case TerrainId.FRESHWATER_STREAM:
      return waterDepth < 0.25 ? MOVE_COST_SHALLOW_FORD : MOVE_COST_IMPASSABLE;
    case TerrainId.FRESHWATER_POND:
    case TerrainId.DEEP_OCEAN:
    case TerrainId.SHALLOW_WATER:
    case TerrainId.CLIFF_ROCK:
      return MOVE_COST_IMPASSABLE;
    default:
      return MOVE_COST_NORMAL;
  }
}

function isLandTerrain(terrain: number): boolean {
  return terrain !== TerrainId.DEEP_OCEAN && terrain !== TerrainId.SHALLOW_WATER;
}

function clearSurfaceObstacleAt(state: SimState, tx: number, ty: number): void {
  const { world } = state;
  if (!world.inBounds(tx, ty)) return;
  const idx = world.tileIndex(tx, ty);
  const obsId = world.grid.obstacleAt[idx];
  if (obsId !== 0) {
    state.obstacles.delete(obsId);
    world.grid.obstacleAt[idx] = 0;
    world.updateMoveCostAt(
      tx,
      ty,
      terrainNativeMoveCost(world.grid.terrainId[idx], world.grid.waterDepth[idx]),
    );
  }
}

function isWalkableOrClearableLand(world: IWorldState, tx: number, ty: number): boolean {
  if (!world.inBounds(tx, ty)) return false;
  const idx = world.tileIndex(tx, ty);
  const t = world.grid.terrainId[idx];
  if (
    t <= TerrainId.SHALLOW_WATER ||
    t === TerrainId.CLIFF_ROCK ||
    t === TerrainId.FRESHWATER_STREAM ||
    t === TerrainId.FRESHWATER_POND
  ) {
    return false;
  }
  return world.grid.moveCost[idx] < MOVE_COST_IMPASSABLE || world.grid.obstacleAt[idx] !== 0;
}

function canPlaceSingleTile(world: IWorldState, tx: number, ty: number): boolean {
  if (!isWalkableOrClearableLand(world, tx, ty)) return false;
  const idx = world.tileIndex(tx, ty);
  return (
    world.grid.buildingAt[idx] === 0 &&
    world.grid.shrineAt[idx] === 0 &&
    world.grid.cropAt[idx] === 0
  );
}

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

function snapToWalkableSurfacePos(
  world: IWorldState,
  wx: number,
  wy: number,
  fallbackX: number,
  fallbackY: number,
): { readonly x: number; readonly y: number } {
  const tx = Math.floor(wx);
  const ty = Math.floor(wy);
  if (world.inBounds(tx, ty) && world.isWalkableTerrain(tx, ty)) {
    return { x: wx, y: wy };
  }
  for (let r = 1; r <= 8; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const nx = tx + dx;
        const ny = ty + dy;
        if (world.inBounds(nx, ny) && world.isWalkableTerrain(nx, ny)) {
          return { x: nx + 0.5, y: ny + 0.5 };
        }
      }
    }
  }
  return { x: fallbackX, y: fallbackY };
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
    if (isLandTerrain(grid.terrainId[i]) && grid.islandMiasma[i] < 0.35) {
      reclaimed++;
    }
  }
  world.reclaimedLandTiles = reclaimed;
  return world.totalLandTiles > 0
    ? Math.min(100, (reclaimed / world.totalLandTiles) * 100)
    : 100;
}

function mapLegacyStructureToV5(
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
    layer: 0,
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
    wearingCloak: false,
    shelteredInCave: false,
    warmth: 90,
    rest: 95,
    social: 80,
    mood: 'cozy',
    spookedTimer: 0,
    needs: createDefaultVillagerNeeds(90, 95, 80),
    currentAction: 'tinker_personal_project',
    actionLabel: 'Settling into the hamlet',
    actionCommitUntilTick: 0,
    carryingWaterBucket: false,
    moodlets: [],
    memories: [],
    rumors: [],
    activeWish: null,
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

function ensureFallbackCavernObstacles(
  world: IWorldState,
  content: ContentRegistries,
  obstacles: Map<EntityId, ObstacleEntity>,
  rng: SeededRng,
  allocId: () => EntityId,
): void {
  const { cavern } = world;
  let existing = 0;
  for (const obs of obstacles.values()) {
    if (obs.layer === 1) existing++;
  }
  if (existing >= 12) return;

  const crystalTiles: number[] = [];
  const myceliumTiles: number[] = [];
  const stalagmiteTiles: number[] = [];

  for (let ty = 2; ty < cavern.height - 2; ty++) {
    for (let tx = 2; tx < cavern.width - 2; tx++) {
      const idx = ty * cavern.width + tx;
      if (
        cavern.solid[idx] !== 0 ||
        cavern.obstacleAt[idx] !== 0 ||
        cavern.shrineAt[idx] !== 0 ||
        cavern.portalAt[idx] !== 0 ||
        cavern.buildingAt[idx] !== 0
      ) {
        continue;
      }
      let nearPortal = false;
      for (const p of world.portals) {
        if (Math.abs(tx - p.cavernTx) <= 2 && Math.abs(ty - p.cavernTy) <= 2) {
          nearPortal = true;
          break;
        }
      }
      if (nearPortal) continue;
      const biomeId = CAVERN_BIOME_INDEX_TO_ID[cavern.biomeIndex[idx]];
      if (biomeId === 'crystal_grotto') crystalTiles.push(idx);
      else if (biomeId === 'mycelium_hollow') myceliumTiles.push(idx);
      else if (biomeId === 'bat_roost' || biomeId === 'thermal_spring') stalagmiteTiles.push(idx);
    }
  }

  const placePool = (pool: number[], kind: ObstacleKind, count: number): void => {
    if (pool.length === 0 || count <= 0) return;
    rng.shuffle(pool);
    const def = content.obstacles[kind];
    const limit = Math.min(count, pool.length);
    for (let i = 0; i < limit; i++) {
      const idx = pool[i];
      const tx = idx % cavern.width;
      const ty = Math.floor(idx / cavern.width);
      const id = allocId();
      obstacles.set(id, {
        id,
        kind,
        tx,
        ty,
        layer: 1,
        hp: def.maxHp,
        maxHp: def.maxHp,
      });
      cavern.obstacleAt[idx] = id;
      cavern.moveCost[idx] = MOVE_COST_IMPASSABLE;
    }
  };

  placePool(crystalTiles, 'witchstone_vein', 8);
  placePool(myceliumTiles, 'glowcap_cluster', 8);
  placePool(stalagmiteTiles, 'stalagmite', 6);
}

function hydrateRev5FieldsOnMigratedState(state: SimState, world: IWorldState): void {
  const chem = ensureWorldChemistry(world);
  const mutable = state as {
    saveVersion: 5;
    chemistry: ChemistryGrid;
    sandboxRules?: SimState['sandboxRules'];
    activeEvent?: SimState['activeEvent'];
    lastEventEndDay?: number;
    wildlifeTrust?: Record<WildlifeId, number>;
    wildlifeOfferings?: SimState['wildlifeOfferings'];
    discoveredRumors?: SimState['discoveredRumors'];
  };
  mutable.saveVersion = SAVE_VERSION;
  mutable.chemistry = chem;
  if (!mutable.sandboxRules) {
    mutable.sandboxRules = {
      ...DEFAULT_SANDBOX_RULES,
      frontierMode: state.peacefulMode ? 'cozy_peaceful' : 'mist_frontier',
    };
  }
  if (mutable.activeEvent === undefined) mutable.activeEvent = null;
  if (mutable.lastEventEndDay === undefined) mutable.lastEventEndDay = 0;
  if (!mutable.wildlifeTrust) mutable.wildlifeTrust = createEmptyWildlifeTrust();
  if (!mutable.wildlifeOfferings) mutable.wildlifeOfferings = [];
  if (!mutable.discoveredRumors) mutable.discoveredRumors = [];

  for (const v of state.villagers.values()) {
    if (!v.needs) v.needs = createDefaultVillagerNeeds(v.warmth, v.rest, v.social);
    if (!v.currentAction) {
      const inferred = inferActionFromTaskKind(v.taskKind);
      v.currentAction = inferred.action;
      v.actionLabel = inferred.label;
    }
    if (typeof v.actionCommitUntilTick !== 'number') v.actionCommitUntilTick = state.tick;
    if (typeof v.carryingWaterBucket !== 'boolean') v.carryingWaterBucket = false;
    if (!Array.isArray(v.moodlets)) v.moodlets = [];
    if (!Array.isArray(v.memories)) v.memories = [];
    if (!Array.isArray(v.rumors)) v.rumors = [];
    if (v.activeWish === undefined) v.activeWish = null;
  }

  for (const wl of state.wildlife.values()) {
    if (typeof wl.tameLevel !== 'number') wl.tameLevel = 0;
  }
}

// ─── Stage B: Lossless v2 (19x15) -> v5 (80x80 Rev 5.0 Living Sandbox) ───────
export function migrateV2ToV5(
  v2: LegacyV2State,
  content: ContentRegistries,
  generateWorld: WorldGeneratorFn,
  createWorld: WorldStateFactoryFn,
): SimState | null {
  if (!validateLegacyV2State(v2)) return null;

  const seed = `LEGACY-${(v2.rngState >>> 0).toString(36).toUpperCase()}`;
  const generated = generateWorld(
    { seed, width: 80, height: 80, generatorVersion: 4 },
    content,
  );
  const world = createWorld(generated);
  ensureWorldChemistry(world);

  const state = createInitialSimState(world, content, {
    seed,
    mapSize: 80,
    difficulty: 'standard_hearth',
    peacefulMode: false,
    startPreset: 'lone_cabin',
  });
  hydrateRev5FieldsOnMigratedState(state, world);

  state.nextEntityId = Math.max(state.nextEntityId, v2.nextEntityId);
  const allocId = (): EntityId => state.nextEntityId++;

  for (const crop of Array.from(state.crops.values())) {
    if (crop.layer === 0 && world.inBounds(crop.tx, crop.ty)) {
      world.grid.cropAt[world.tileIndex(crop.tx, crop.ty)] = 0;
    }
  }
  state.crops.clear();
  for (const plot of world.starterPlots) {
    if (world.inBounds(plot.tx, plot.ty)) {
      world.setTileFlag(plot.tx, plot.ty, TILE_FLAG_TILLED, false);
    }
  }

  const cabinLevel = Math.max(1, Math.min(content.cabinTiers.length, v2.cabin.level));
  const tierDef = content.cabinTiers[cabinLevel - 1];
  const cabin = state.buildings.get(state.cabinBuildingId);
  const v5CabinCenterX = world.cabinAnchor.tx + 1;
  const v5CabinCenterY = world.cabinAnchor.ty + 1;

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
  stampCircularReclamation(world, v5CabinCenterX + 0.5, v5CabinCenterY + 0.5, safeHavenRadius);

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
  state.selectedSeed = CROP_V2_TO_V5[v2.selectedSeed];

  state.buffs = {
    ciderDaysLeft: v2.buffs.ciderBuff ? 1 : 0,
    incenseNightsLeft: v2.buffs.incenseBuff ? 1 : 0,
    hearthOilNightsLeft: 0,
    frostwardDaysLeft: 0,
    deepheartShieldToday: false,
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

  const terraceFootprints: TerracingFootprint[] = [
    { tx: world.cabinAnchor.tx, ty: world.cabinAnchor.ty, width: 3, height: 3 },
  ];

  let torchesPlaced = 0;
  let placedBeaconCount = 0;
  let placedDefenseCount = 0;

  for (let r = 0; r < LEGACY_V2_ROWS; r++) {
    for (let c = 0; c < LEGACY_V2_COLS; c++) {
      const tile = v2.tiles[r][c];
      if (!tile.structure) continue;

      const s = tile.structure;
      const mapped = mapLegacyStructureToV5(s.type, torchesPlaced);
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
      const targetX = v5CabinCenterX + dx;
      const targetY = v5CabinCenterY + dy + (dy >= 1 ? 1 : 0);

      const spot = findOpenPlacementTile(world, targetX, targetY, 6);
      if (!spot) {
        addResourceCost(state.wallet, def.cost);
        if (level > 1 && def.upgradeCost) {
          addResourceCost(state.wallet, def.upgradeCost);
        }
        continue;
      }

      clearSurfaceObstacleAt(state, spot.tx, spot.ty);
      terraceFootprints.push({ tx: spot.tx, ty: spot.ty, width: def.size[0], height: def.size[1] });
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
        layer: 0,
        level,
        hp: scaledHp,
        maxHp: targetMaxHp,
        ruined: false,
        constructionProgress: 1,
        overbright: false,
        crystalLensInstalled: false,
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

  for (let r = 0; r < LEGACY_V2_ROWS; r++) {
    for (let c = 0; c < LEGACY_V2_COLS; c++) {
      const tile = v2.tiles[r][c];
      if (!tile.tilled && !tile.crop) continue;

      const dx = c - LEGACY_V2_CABIN_CENTER_COL;
      const dy = r - LEGACY_V2_CABIN_CENTER_ROW;
      const targetX = v5CabinCenterX + dx;
      const targetY = v5CabinCenterY + dy + (dy >= 1 ? 1 : 0);

      if (tile.crop) {
        const cropId = CROP_V2_TO_V5[tile.crop.type];
        const cropDef = content.crops.get(cropId);
        const spot = findOpenPlacementTile(world, targetX, targetY, 6);
        if (!spot) {
          state.wallet.embers += cropDef.seedCostEmbers;
          state.seeds[cropId] += 1;
          continue;
        }
        clearSurfaceObstacleAt(state, spot.tx, spot.ty);
        terraceFootprints.push({ tx: spot.tx, ty: spot.ty, width: 1, height: 1, isCrop: true });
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
          layer: 0,
          growth: tile.crop.growth,
          wateredToday: tile.crop.watered,
          wateredBonus: tile.crop.wateredBonus,
          perennialCooldown: 0,
        });
        world.grid.cropAt[idx] = cid;
      } else if (tile.tilled && canPlaceSingleTile(world, targetX, targetY)) {
        clearSurfaceObstacleAt(state, targetX, targetY);
        terraceFootprints.push({ tx: targetX, ty: targetY, width: 1, height: 1, isCrop: true });
        world.setTileFlag(targetX, targetY, TILE_FLAG_TILLED, true);
      }
    }
  }

  applyV4MigrationTerracing(world, terraceFootprints);

  let hasBarnaby = false;
  for (let r = 0; r < LEGACY_V2_ROWS; r++) {
    for (let c = 0; c < LEGACY_V2_COLS; c++) {
      const lm = v2.tiles[r][c].landmark;
      if (!lm || !lm.restored) continue;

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

  const bramble = state.pets.get('bramble_cat');
  if (bramble) {
    bramble.adopted = true;
    bramble.pettedToday = v2.cat.pettedToday;
    bramble.affection = Math.min(500, 100 + v2.totalNightsSurvived * 25);
    bramble.facingX = v2.cat.facingX || 1;
  }

  state.reclaimedPct = recomputeReclaimedMetrics(world);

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
    state.lastDawnSummary = null;
  } else if (v2.phase === 'dawn_summary' && v2.lastDawnSummary) {
    state.phase = 'dawn_summary';
    state.clockHour = 6.0;
    state.phaseElapsed = 0;
    state.lastDawnSummary = mapSummary(v2.lastDawnSummary);
  } else {
    state.phase = 'day';
    const ratio =
      v2.dayDuration > 0 ? Math.max(0, Math.min(1, v2.dayTimeLeft / v2.dayDuration)) : 0.8;
    state.clockHour = Math.max(6.0, Math.min(17.5, 6.0 + (1 - ratio) * 11.5));
    state.phaseElapsed = Math.max(0, (1 - ratio) * state.dayDurationSeconds);
    state.lastDawnSummary = null;
  }

  normalizeStaleDawnSummary(state);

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

  let maxUsedId = state.nextEntityId - 1;
  for (const id of state.buildings.keys()) if (id > maxUsedId) maxUsedId = id;
  for (const id of state.crops.keys()) if (id > maxUsedId) maxUsedId = id;
  for (const id of state.obstacles.keys()) if (id > maxUsedId) maxUsedId = id;
  for (const sh of state.shrines.values()) if (sh.id > maxUsedId) maxUsedId = sh.id;
  for (const id of state.villagers.keys()) if (id > maxUsedId) maxUsedId = id;
  for (const p of state.pets.values()) if (p.id > maxUsedId) maxUsedId = p.id;
  for (const wl of state.wildlife.values()) if (wl.id > maxUsedId) maxUsedId = wl.id;
  state.nextEntityId = Math.max(v2.nextEntityId, maxUsedId + 1);

  state.wardFieldDirty = true;
  state.flowFieldDirty = true;
  state.cozinessDirty = true;
  state.lightsDirty = true;
  recomputeCavernLightField(state, content);
  rebuildStaticLightCache(state, content);

  return state;
}

/**
 * Full lossless v1 (9x11) -> v2 (19x15) -> v5 (80x80 Rev 5.0 living sandbox) pipeline.
 */
export function migrateV1ToV5(
  v1: LegacyV1State,
  content: ContentRegistries,
  generateWorld: WorldGeneratorFn,
  createWorld: WorldStateFactoryFn,
): SimState | null {
  const v2 = migrateV1ToV2(v1);
  if (!v2) return null;
  return migrateV2ToV5(v2, content, generateWorld, createWorld);
}

// ─── Stage C: Frozen Lossless Rev 3.0 -> Rev 5.0 Migrator ────────────────────
export function migrateV3ToV5(
  v3: SavePayloadV3,
  content: ContentRegistries,
  generateWorld: WorldGeneratorFn,
  createWorld: WorldStateFactoryFn,
): SimState | null {
  if (!validateSavePayloadV3(v3)) return null;

  const { seed, width, height } = v3.worldConfig;
  const generated = generateWorld(
    { seed, width, height, generatorVersion: 4 },
    content,
  );
  const world = createWorld(generated);
  const chemistry = ensureWorldChemistry(world);
  const { grid, cavern } = world;
  const tileCount = width * height;

  grid.buildingAt.fill(0);
  grid.obstacleAt.fill(0);
  grid.cropAt.fill(0);
  grid.shrineAt.fill(0);
  grid.seaFogCurr.fill(0);
  grid.seaFogNext.fill(0);
  cavern.buildingAt.fill(0);
  cavern.obstacleAt.fill(0);
  cavern.cropAt.fill(0);
  cavern.shrineAt.fill(0);

  const v3Cabin =
    v3.buildings.find((b) => b.id === v3.cabinBuildingId) ??
    v3.buildings.find((b) => b.defId === 'cabin_hearth');
  const v3CabinTx = v3Cabin ? v3Cabin.tx : Math.floor(width / 2) - 1;
  const v3CabinTy = v3Cabin ? v3Cabin.ty : Math.floor(height / 2) - 1;
  const shiftX = world.cabinAnchor.tx - v3CabinTx;
  const shiftY = world.cabinAnchor.ty - v3CabinTy;

  const reclaimedBits = decodeReclaimedRle(v3.reclaimedRle, tileCount);
  if (reclaimedBits) {
    grid.islandMiasma.fill(1);
    for (let i = 0; i < tileCount; i++) {
      grid.tileFlags[i] &= ~(TILE_FLAG_RECLAIMED_EVER | DYNAMIC_TILE_FLAG_MASK);
    }
    for (let oldIdx = 0; oldIdx < tileCount; oldIdx++) {
      if (reclaimedBits[oldIdx] !== 1) continue;
      const oldTx = oldIdx % width;
      const oldTy = Math.floor(oldIdx / width);
      const nx = oldTx + shiftX;
      const ny = oldTy + shiftY;
      if (!world.inBounds(nx, ny)) continue;
      const nIdx = world.tileIndex(nx, ny);
      if (grid.terrainId[nIdx] === TerrainId.DEEP_OCEAN) continue;
      grid.islandMiasma[nIdx] = 0;
      grid.tileFlags[nIdx] |= TILE_FLAG_RECLAIMED_EVER;
    }
  }

  if (v3.partialMiasma) {
    for (const [oldIdx, val1000] of v3.partialMiasma) {
      const nx = (oldIdx % width) + shiftX;
      const ny = Math.floor(oldIdx / width) + shiftY;
      if (!world.inBounds(nx, ny)) continue;
      const nIdx = world.tileIndex(nx, ny);
      if (grid.terrainId[nIdx] !== TerrainId.DEEP_OCEAN) {
        grid.islandMiasma[nIdx] = val1000 / 1000;
      }
    }
  }

  if (v3.seaFogDeltas) {
    for (const [oldIdx, val1000] of v3.seaFogDeltas) {
      const nx = (oldIdx % width) + shiftX;
      const ny = Math.floor(oldIdx / width) + shiftY;
      if (!world.inBounds(nx, ny)) continue;
      grid.seaFogCurr[world.tileIndex(nx, ny)] = val1000 / 1000;
    }
  }

  const wallet = createEmptyWallet();
  for (const id of RESOURCE_IDS) {
    const val = v3.wallet[id];
    if (typeof val === 'number') wallet[id] = val;
  }
  const seeds = createEmptySeeds();
  for (const id of CROP_IDS) {
    const val = v3.seeds[id];
    if (typeof val === 'number') seeds[id] = val;
  }

  const terraceFootprints: TerracingFootprint[] = [];
  const shiftedBuildings: Array<{
    readonly src: SavePayloadV3['buildings'][number];
    readonly tx: number;
    readonly ty: number;
    readonly bw: number;
    readonly bh: number;
  }> = [];

  for (const sb of v3.buildings) {
    const def = content.buildings.get(sb.defId);
    const bw = def.size[0];
    const bh = def.size[1];
    const clampedTx = Math.max(5, Math.min(width - 5 - bw, sb.tx + shiftX));
    const clampedTy = Math.max(5, Math.min(height - 5 - bh, sb.ty + shiftY));
    shiftedBuildings.push({ src: sb, tx: clampedTx, ty: clampedTy, bw, bh });
    if (!def.requiresWater && !def.isBridge) {
      terraceFootprints.push({ tx: clampedTx, ty: clampedTy, width: bw, height: bh });
    }
  }

  const shiftedCrops: Array<{
    readonly src: SavePayloadV3['crops'][number];
    readonly tx: number;
    readonly ty: number;
  }> = [];
  for (const sc of v3.crops) {
    const clampedTx = Math.max(5, Math.min(width - 6, sc.tx + shiftX));
    const clampedTy = Math.max(5, Math.min(height - 6, sc.ty + shiftY));
    shiftedCrops.push({ src: sc, tx: clampedTx, ty: clampedTy });
    terraceFootprints.push({ tx: clampedTx, ty: clampedTy, width: 1, height: 1, isCrop: true });
  }

  applyV4MigrationTerracing(world, terraceFootprints);

  const buildings = new Map<EntityId, BuildingEntity>();
  const cabinLevel = v3Cabin ? Math.max(1, Math.min(content.cabinTiers.length, v3Cabin.level)) : 1;
  const cabinRadius = content.cabinTiers[cabinLevel - 1]?.fogPushRadius ?? 11;
  stampCircularReclamation(
    world,
    world.cabinAnchor.tx + 1.5,
    world.cabinAnchor.ty + 1.5,
    cabinRadius,
  );

  for (const entry of shiftedBuildings) {
    const { src: sb, tx, ty, bw, bh } = entry;
    const def = content.buildings.get(sb.defId);
    const entity: BuildingEntity = {
      id: sb.id,
      defId: sb.defId,
      tx,
      ty,
      width: bw,
      height: bh,
      layer: 0,
      level: sb.level,
      hp: sb.hp,
      maxHp: sb.maxHp,
      ruined: sb.ruined,
      constructionProgress: sb.constructionProgress,
      overbright: sb.overbright,
      crystalLensInstalled: false,
      cooldown: sb.cooldown,
      lastAngle: sb.lastAngle,
      pulseTimer: sb.pulseTimer,
      targeting: sb.targeting,
      assignedVillagerIds: [...sb.assignedVillagerIds],
    };
    buildings.set(entity.id, entity);

    const tileMoveCost =
      def.isPathFlag || def.isBridge
        ? MOVE_COST_PATH
        : def.walkableTrap
          ? MOVE_COST_ROUGH
          : def.isWall
            ? MOVE_COST_WALL_BREACH
            : MOVE_COST_BUILDING_BREACH;

    for (let dy = 0; dy < bh; dy++) {
      for (let dx = 0; dx < bw; dx++) {
        const px = tx + dx;
        const py = ty + dy;
        if (!world.inBounds(px, py)) continue;
        const idx = world.tileIndex(px, py);
        if (!def.isPathFlag) grid.buildingAt[idx] = entity.id;
        if (!entity.ruined) {
          grid.moveCost[idx] = tileMoveCost;
          if (def.isWall) world.recomputePathWallMaskAround(px, py);
        }
      }
    }

    if (def.isFogAnchor && !entity.ruined) {
      const pushRadius = def.fogPushRadius + (entity.level > 1 ? 2 : 0);
      stampCircularReclamation(world, tx + bw * 0.5, ty + bh * 0.5, pushRadius);
    }
  }

  const pathCoords: Array<{ tx: number; ty: number }> = [];
  for (const [oldIdx, flags] of v3.tileFlagDeltas) {
    const nx = (oldIdx % width) + shiftX;
    const ny = Math.floor(oldIdx / width) + shiftY;
    if (!world.inBounds(nx, ny)) continue;
    const nIdx = world.tileIndex(nx, ny);
    if (!world.isWalkableTerrain(nx, ny)) continue;
    const masked = flags & DYNAMIC_TILE_FLAG_MASK;
    grid.tileFlags[nIdx] |= masked;
    if ((masked & TILE_FLAG_PATH) !== 0 && grid.buildingAt[nIdx] === 0) {
      grid.moveCost[nIdx] = MOVE_COST_PATH;
      pathCoords.push({ tx: nx, ty: ny });
    }
  }
  for (const pt of pathCoords) {
    world.recomputePathWallMaskAround(pt.tx, pt.ty);
  }

  const crops = new Map<EntityId, CropEntity>();
  for (const entry of shiftedCrops) {
    const { src: sc, tx, ty } = entry;
    const idx = world.tileIndex(tx, ty);
    if (grid.buildingAt[idx] !== 0) continue;
    const entity: CropEntity = {
      id: sc.id,
      cropId: sc.cropId,
      tx,
      ty,
      layer: 0,
      growth: sc.growth,
      wateredToday: sc.wateredToday,
      wateredBonus: sc.wateredBonus,
      perennialCooldown: sc.perennialCooldown,
    };
    crops.set(entity.id, entity);
    grid.cropAt[idx] = entity.id;
    grid.tileFlags[idx] |= TILE_FLAG_TILLED;
    if (sc.wateredToday) grid.tileFlags[idx] |= TILE_FLAG_WATERED;
    if (sc.wateredBonus) grid.tileFlags[idx] |= TILE_FLAG_WATERED_BONUS;
  }

  const usedIds = new Set<number>();
  for (const b of buildings.values()) usedIds.add(b.id);
  for (const c of crops.values()) usedIds.add(c.id);
  for (const sh of v3.shrines) usedIds.add(sh.id);
  for (const v of v3.villagers) usedIds.add(v.id);
  for (const pv of v3.pendingVisitors) usedIds.add(pv.id);
  for (const p of v3.pets) usedIds.add(p.id);
  for (const e of v3.enemies) usedIds.add(e.id);
  for (const pr of v3.projectiles) usedIds.add(pr.id);
  for (const d of v3.drops) usedIds.add(d.id);

  let nextAllocId = Math.max(v3.nextEntityId, 1);
  const allocFreshId = (): EntityId => {
    while (usedIds.has(nextAllocId)) nextAllocId++;
    const id = nextAllocId++;
    usedIds.add(id);
    return id;
  };

  const v4ShrineAnchors = new Map<ShrineId, (typeof world.initialShrines)[number]>();
  for (const initSh of world.initialShrines) {
    v4ShrineAnchors.set(initSh.shrineId, initSh);
  }

  const shrines = new Map<ShrineId, ShrineEntity>();
  for (const sh of v3.shrines) {
    const anchor = v4ShrineAnchors.get(sh.shrineId);
    const tx = anchor ? anchor.tx : Math.max(5, Math.min(width - 6, sh.tx + shiftX));
    const ty = anchor ? anchor.ty : Math.max(5, Math.min(height - 6, sh.ty + shiftY));
    const biomeId = anchor ? anchor.biomeId : sh.biomeId;
    const layer = anchor?.layer ?? 0;

    const entity: ShrineEntity = {
      id: sh.id,
      shrineId: sh.shrineId,
      biomeId,
      tx,
      ty,
      layer,
      discovered: sh.discovered,
      cleansed: sh.cleansed,
      usedToday: sh.usedToday,
      pulseTimer: sh.pulseTimer,
    };
    shrines.set(entity.shrineId, entity);
    if (world.inBounds(tx, ty)) {
      const idx = world.tileIndex(tx, ty);
      if (layer === 1) {
        cavern.shrineAt[idx] = entity.id;
      } else {
        grid.shrineAt[idx] = entity.id;
        if (entity.cleansed) {
          const def = content.shrines.get(entity.shrineId);
          stampCircularReclamation(world, tx + 0.5, ty + 0.5, def.fogPushRadius);
        }
      }
    }
  }

  if (!shrines.has('deepheart_sanctum')) {
    const dhAnchor = v4ShrineAnchors.get('deepheart_sanctum');
    let dhTx = dhAnchor?.tx ?? -1;
    let dhTy = dhAnchor?.ty ?? -1;
    if (dhTx < 0 || dhTy < 0) {
      const sanctumBiomeIdx = CAVERN_BIOME_INDEX_TO_ID.indexOf('deepheart_sanctum');
      for (let i = 0; i < tileCount; i++) {
        if (cavern.solid[i] === 0 && cavern.biomeIndex[i] === sanctumBiomeIdx) {
          dhTx = i % width;
          dhTy = Math.floor(i / width);
          break;
        }
      }
      if (dhTx < 0) {
        for (let i = 0; i < tileCount; i++) {
          if (cavern.solid[i] === 0) {
            dhTx = i % width;
            dhTy = Math.floor(i / width);
            break;
          }
        }
      }
    }
    if (dhTx >= 0 && dhTy >= 0 && world.inBounds(dhTx, dhTy)) {
      const dhId = allocFreshId();
      shrines.set('deepheart_sanctum', {
        id: dhId,
        shrineId: 'deepheart_sanctum',
        biomeId: 'obsidian_crags',
        tx: dhTx,
        ty: dhTy,
        layer: 1,
        discovered: false,
        cleansed: false,
        usedToday: false,
        pulseTimer: 0,
      });
      cavern.shrineAt[world.tileIndex(dhTx, dhTy)] = dhId;
    }
  }

  const obstacles = new Map<EntityId, ObstacleEntity>();
  const cabinCx = world.cabinAnchor.tx + 1.5;
  const cabinCy = world.cabinAnchor.ty + 1.5;

  for (const initObs of world.initialObstacles) {
    if (!world.inBounds(initObs.tx, initObs.ty)) continue;
    const layer = initObs.layer ?? 0;
    const idx = world.tileIndex(initObs.tx, initObs.ty);
    if (layer === 1) {
      if (
        cavern.solid[idx] !== 0 ||
        cavern.buildingAt[idx] !== 0 ||
        cavern.shrineAt[idx] !== 0 ||
        cavern.portalAt[idx] !== 0
      ) {
        continue;
      }
      const id = allocFreshId();
      const def = content.obstacles[initObs.kind];
      obstacles.set(id, {
        id,
        kind: initObs.kind,
        tx: initObs.tx,
        ty: initObs.ty,
        layer: 1,
        hp: initObs.hp,
        maxHp: def.maxHp,
      });
      cavern.obstacleAt[idx] = id;
      cavern.moveCost[idx] = MOVE_COST_IMPASSABLE;
    } else {
      if (
        grid.buildingAt[idx] !== 0 ||
        grid.shrineAt[idx] !== 0 ||
        grid.cropAt[idx] !== 0 ||
        (grid.tileFlags[idx] & (TILE_FLAG_PATH | TILE_FLAG_TILLED)) !== 0 ||
        Math.hypot(initObs.tx + 0.5 - cabinCx, initObs.ty + 0.5 - cabinCy) < 4.5
      ) {
        continue;
      }
      const id = allocFreshId();
      const def = content.obstacles[initObs.kind];
      obstacles.set(id, {
        id,
        kind: initObs.kind,
        tx: initObs.tx,
        ty: initObs.ty,
        layer: 0,
        hp: initObs.hp,
        maxHp: def.maxHp,
      });
      grid.obstacleAt[idx] = id;
      grid.moveCost[idx] = MOVE_COST_IMPASSABLE;
    }
  }

  const obsFallbackRng = SeededRng.forDomain(seed, 'cavern-obstacles-v4');
  ensureFallbackCavernObstacles(world, content, obstacles, obsFallbackRng, allocFreshId);

  const porchX = world.porchCoord.tx + 0.5;
  const porchY = world.porchCoord.ty + 0.5;

  const villagers = new Map<EntityId, VillagerEntity>();
  for (const sv of v3.villagers) {
    const bonds: Record<EntityId, number> = {};
    for (const [k, val] of Object.entries(sv.bonds)) {
      const numKey = Number(k);
      if (Number.isInteger(numKey) && numKey >= 1) bonds[numKey] = val;
    }
    const pos = snapToWalkableSurfacePos(world, sv.x + shiftX, sv.y + shiftY, porchX, porchY);
    const tgt = snapToWalkableSurfacePos(
      world,
      sv.taskTargetX + shiftX,
      sv.taskTargetY + shiftY,
      pos.x,
      pos.y,
    );
    const inferred = inferActionFromTaskKind(sv.taskKind);
    villagers.set(sv.id, {
      id: sv.id,
      archetypeId: sv.archetypeId,
      name: sv.name,
      title: sv.title,
      visualVariant: sv.visualVariant,
      traits: [sv.traits[0], sv.traits[1]],
      preferredJob: sv.preferredJob,
      favoriteGift: sv.favoriteGift,
      layer: 0,
      x: pos.x,
      y: pos.y,
      prevX: pos.x,
      prevY: pos.y,
      facingX: sv.facingX,
      homeId: sv.homeId,
      jobId: sv.jobId,
      workplaceId: sv.workplaceId,
      scheduleBlock: sv.scheduleBlock,
      taskKind: sv.taskKind,
      taskTargetX: tgt.x,
      taskTargetY: tgt.y,
      taskTimer: sv.taskTimer,
      activePath: [],
      pathIndex: 0,
      pendingPath: null,
      reservedKey: null,
      indoors: sv.indoors,
      wearingCloak: false,
      shelteredInCave: false,
      warmth: sv.warmth,
      rest: sv.rest,
      social: sv.social,
      mood: sv.mood,
      spookedTimer: sv.spookedTimer,
      needs: createDefaultVillagerNeeds(sv.warmth, sv.rest, sv.social),
      currentAction: inferred.action,
      actionLabel: inferred.label,
      actionCommitUntilTick: v3.tick,
      carryingWaterBucket: false,
      moodlets: [],
      memories: [],
      rumors: [],
      activeWish: sv.activeFavor ? convertLegacyFavorToWish(sv.activeFavor, content) : null,
      playerFriendship: sv.playerFriendship,
      chattedToday: sv.chattedToday,
      giftedToday: sv.giftedToday,
      perkUnlocked: sv.perkUnlocked,
      bonds,
      activeFavor: sv.activeFavor ? { ...sv.activeFavor } : null,
      speechTopic: sv.speechTopic,
      speechTimer: sv.speechTimer,
    });
  }

  const pets = new Map<PetId, PetEntity>();
  for (const sp of v3.pets) {
    const pos = snapToWalkableSurfacePos(world, sp.x + shiftX, sp.y + shiftY, porchX, porchY);
    const home = snapToWalkableSurfacePos(
      world,
      sp.homeX + shiftX,
      sp.homeY + shiftY,
      porchX,
      porchY,
    );
    pets.set(sp.petId, {
      id: sp.id,
      petId: sp.petId,
      adopted: sp.adopted,
      layer: 0,
      x: pos.x,
      y: pos.y,
      prevX: pos.x,
      prevY: pos.y,
      homeX: home.x,
      homeY: home.y,
      facingX: sp.facingX,
      affection: sp.affection,
      pettedToday: sp.pettedToday,
      treatedToday: sp.treatedToday,
      behaviorState: sp.behaviorState,
      behaviorTimer: sp.behaviorTimer,
      perkCooldown: sp.perkCooldown,
    });
  }

  const enemies = new Map<EntityId, EnemyEntity>();
  for (const se of v3.enemies) {
    const ex = Math.max(1, Math.min(width - 2, se.x + shiftX));
    const ey = Math.max(1, Math.min(height - 2, se.y + shiftY));
    enemies.set(se.id, {
      ...se,
      layer: 0,
      x: ex,
      y: ey,
      prevX: ex,
      prevY: ey,
    });
  }

  const projectiles = new Map<EntityId, ProjectileEntity>();
  for (const spr of v3.projectiles) {
    projectiles.set(spr.id, {
      ...spr,
      layer: 0,
      x: spr.x + shiftX,
      y: spr.y + shiftY,
      prevX: spr.x + shiftX,
      prevY: spr.y + shiftY,
      targetX: spr.targetX + shiftX,
      targetY: spr.targetY + shiftY,
    });
  }

  const drops = new Map<EntityId, DropEntity>();
  for (const sd of v3.drops) {
    drops.set(sd.id, {
      ...sd,
      layer: 0,
      x: Math.max(1, Math.min(width - 2, sd.x + shiftX)),
      y: Math.max(1, Math.min(height - 2, sd.y + shiftY)),
    });
  }

  for (const portal of world.portals) {
    portal.discovered = false;
  }

  const reclaimedPct = recomputeReclaimedMetrics(world);

  grid.chunkDirty.fill(DIRTY_TERRAIN | DIRTY_FOG | DIRTY_NAV);
  cavern.chunkDirty.fill(DIRTY_CAVERN);
  grid.navVersion++;
  grid.miasmaVersion++;
  grid.seaFogVersion++;
  cavern.cavernVersion++;

  const state: SimState = {
    saveVersion: SAVE_VERSION,
    tick: v3.tick,
    nextEntityId: Math.max(v3.nextEntityId, nextAllocId),
    world,
    chemistry,
    rngSim: new SeededRng(v3.rngSimState),
    rngWeather: SeededRng.forDomain(seed, 'weather'),
    rngEcology: SeededRng.forDomain(seed, 'ecology'),
    day: v3.day,
    phase: v3.phase,
    clockHour: v3.clockHour,
    phaseElapsed: v3.phaseElapsed,
    dayDurationSeconds: v3.dayDurationSeconds,
    duskDurationSeconds: v3.duskDurationSeconds,
    paused: v3.paused,
    speed: v3.speed,
    difficulty: v3.difficulty,
    peacefulMode: v3.peacefulMode,
    moonModifier: v3.moonModifier,
    isLanternNight: v3.isLanternNight,
    sandboxRules: {
      ...DEFAULT_SANDBOX_RULES,
      frontierMode: v3.peacefulMode ? 'cozy_peaceful' : 'mist_frontier',
    },
    activeLayer: 0,
    weather: createDefaultWeatherState(),
    discoveredPortalsCount: 0,
    deepheartCleansed: false,
    activeEvent: null,
    lastEventEndDay: 0,
    wildlifeTrust: createEmptyWildlifeTrust(),
    wildlifeOfferings: [],
    discoveredRumors: [],
    wallet,
    seeds,
    selectedSeed: v3.selectedSeed,
    cabinBuildingId: v3.cabinBuildingId,
    cabinWarmth: v3.cabinWarmth,
    cabinMaxWarmth: v3.cabinMaxWarmth,
    cabinWardCooldown: v3.cabinWardCooldown,
    sparkCooldown: v3.sparkCooldown,
    cozinessScore: v3.cozinessScore,
    cozinessStars: v3.cozinessStars,
    reclamationTier: v3.reclamationTier,
    reclaimedPct,
    lighthouseLit: v3.lighthouseLit,
    ferryPierRestored: v3.ferryPierRestored,
    buildings,
    crops,
    obstacles,
    shrines,
    villagers,
    pendingVisitors: v3.pendingVisitors.map((pv) => ({
      ...pv,
      traits: [pv.traits[0], pv.traits[1]] as const,
    })),
    pets,
    wildlife: new Map(),
    floraBlooms: [],
    enemies,
    projectiles,
    drops,
    waveForecast: v3.waveForecast
      ? {
          ...v3.waveForecast,
          sectors: v3.waveForecast.sectors.map((sec) => ({
            ...sec,
            counts: { ...sec.counts },
          })),
        }
      : null,
    waveQueue: v3.waveQueue.map((w) => ({ ...w })),
    nightStats: { ...v3.nightStats },
    buffs: {
      ciderDaysLeft: v3.buffs.ciderDaysLeft,
      incenseNightsLeft: v3.buffs.incenseNightsLeft,
      hearthOilNightsLeft: v3.buffs.hearthOilNightsLeft,
      frostwardDaysLeft: 0,
      deepheartShieldToday: false,
      petZoomies: v3.buffs.petZoomies,
      festivalActiveTonight: v3.buffs.festivalActiveTonight,
    },
    onboarding: {
      active: v3.onboarding.active,
      dismissed: v3.onboarding.dismissed,
      step: v3.onboarding.step,
      flags: { ...v3.onboarding.flags },
    },
    totalNightsSurvived: v3.stats.totalNightsSurvived,
    totalMonstersDefeated: v3.stats.totalMonstersDefeated,
    trophyUnlocked: v3.stats.trophyUnlocked,
    lastDawnSummary: v3.lastDawnSummary ? { ...v3.lastDawnSummary } : null,
    wardFieldDirty: true,
    flowFieldDirty: true,
    cozinessDirty: true,
    lightsDirty: true,
    cachedStaticLights: [],
    cachedOnboardingPointer: null,
    uiRevision: 1,
  };

  normalizeStaleDawnSummary(state);
  populateInitialWildlife(state, content);
  hydrateRev5FieldsOnMigratedState(state, world);
  recomputeCavernLightField(state, content);
  rebuildStaticLightCache(state, content);

  return state;
}

// ─── Stage D: Frozen Lossless Rev 4.0 -> Rev 5.0 Migrator ────────────────────
/**
 * Losslessly upgrades any Rev 4.0 save (`SavePayloadV4`, `HH4.`) into a full Rev 5.0
 * `SimState` (`saveVersion: 5`) preserving 100% of world seed, surface & cavern layers,
 * weather, wetness, buildings, crystal lenses, shrines, crops, obstacles, villagers,
 * pets, wildlife, flora blooms, and all 3 isolated PRNG streams — while deterministically
 * initializing Rev 5.0 `ChemistryGrid`, `SandboxRules`, `wildlifeTrust`, Villager `needs`,
 * `moodlets`, `memories`, `rumors`, human-readable `activeWish`es, and normalizing any
 * stale `dawn_summary` recovery trap (`BUG-1`).
 */
export function migrateV4ToV5(
  v4: SavePayloadV4,
  content: ContentRegistries,
  generateWorld: WorldGeneratorFn,
  createWorld: WorldStateFactoryFn,
): SimState | null {
  if (!validateSavePayloadV4(v4)) return null;

  const generated = generateWorld(v4.worldConfig, content);
  const world = createWorld(generated);
  const chemistry = ensureWorldChemistry(world);
  const { grid, cavern } = world;
  const tileCount = grid.width * grid.height;

  if (v4.surfaceTerrainOverrides && v4.surfaceTerrainOverrides.length > 0) {
    applySurfaceTerrainOverrides(world, v4.surfaceTerrainOverrides);
  }

  grid.buildingAt.fill(0);
  grid.obstacleAt.fill(0);
  grid.cropAt.fill(0);
  grid.shrineAt.fill(0);
  grid.seaFogCurr.fill(0);
  grid.seaFogNext.fill(0);

  cavern.buildingAt.fill(0);
  cavern.obstacleAt.fill(0);
  cavern.cropAt.fill(0);
  cavern.shrineAt.fill(0);

  const reclaimedBits = decodeReclaimedRle(v4.reclaimedRle, tileCount);
  if (reclaimedBits) {
    for (let i = 0; i < tileCount; i++) {
      if (reclaimedBits[i] === 1) {
        grid.islandMiasma[i] = 0;
        grid.tileFlags[i] |= TILE_FLAG_RECLAIMED_EVER;
      } else {
        grid.islandMiasma[i] = 1;
        grid.tileFlags[i] &= ~TILE_FLAG_RECLAIMED_EVER;
      }
      grid.tileFlags[i] &= ~DYNAMIC_TILE_FLAG_MASK;
      cavern.tileFlags[i] &= ~DYNAMIC_TILE_FLAG_MASK;
    }
  }

  if (v4.partialMiasma) {
    for (const [idx, val1000] of v4.partialMiasma) {
      if (idx >= 0 && idx < tileCount) grid.islandMiasma[idx] = val1000 / 1000;
    }
  }

  if (v4.seaFogDeltas) {
    for (const [idx, val1000] of v4.seaFogDeltas) {
      if (idx >= 0 && idx < tileCount) grid.seaFogCurr[idx] = val1000 / 1000;
    }
  }

  if (v4.wetnessRle !== undefined) {
    const decodedWet = decodeQuantizedRle(v4.wetnessRle, tileCount, 1000);
    if (decodedWet) {
      for (let i = 0; i < tileCount; i++) grid.wetness[i] = decodedWet[i] / 1000;
    }
  } else if (v4.wetnessDeltas) {
    grid.wetness.fill(0);
    for (const [idx, val1000] of v4.wetnessDeltas) {
      if (idx >= 0 && idx < tileCount) grid.wetness[idx] = val1000 / 1000;
    }
  }

  let reclaimedLand = 0;
  for (let i = 0; i < tileCount; i++) {
    if (isLandTerrain(grid.terrainId[i]) && grid.islandMiasma[i] < 0.35) {
      reclaimedLand++;
    }
  }
  world.reclaimedLandTiles = reclaimedLand;

  const discoveredPortals = new Set<number>(v4.discoveredPortalIds);
  let discoveredPortalsCount = 0;
  for (const portal of world.portals) {
    portal.discovered = discoveredPortals.has(portal.id);
    if (portal.discovered) discoveredPortalsCount++;
  }

  const pathCoords: Array<{ tx: number; ty: number }> = [];
  for (const [idx, flags] of v4.tileFlagDeltas) {
    if (idx < 0 || idx >= tileCount) continue;
    const masked = flags & DYNAMIC_TILE_FLAG_MASK;
    grid.tileFlags[idx] |= masked;
    if ((masked & TILE_FLAG_PATH) !== 0) {
      grid.moveCost[idx] = MOVE_COST_PATH;
      pathCoords.push({ tx: idx % grid.width, ty: Math.floor(idx / grid.width) });
    }
  }
  for (const pt of pathCoords) {
    world.recomputePathWallMaskAround(pt.tx, pt.ty);
  }

  for (const [idx, flags] of v4.cavernDelta.tileFlagDeltas) {
    if (idx < 0 || idx >= tileCount) continue;
    const masked = flags & DYNAMIC_TILE_FLAG_MASK;
    cavern.tileFlags[idx] |= masked;
    if ((masked & TILE_FLAG_PATH) !== 0 && cavern.solid[idx] === 0) {
      cavern.moveCost[idx] = MOVE_COST_PATH;
    }
  }

  const wallet = createEmptyWallet();
  for (const id of RESOURCE_IDS) {
    const val = v4.wallet[id];
    if (typeof val === 'number') wallet[id] = val;
  }
  const seeds = createEmptySeeds();
  for (const id of CROP_IDS) {
    const val = v4.seeds[id];
    if (typeof val === 'number') seeds[id] = val;
  }

  const buildings = new Map<EntityId, BuildingEntity>();
  const safetyTerraceFootprints: TerracingFootprint[] = [];
  for (const sb of v4.buildings) {
    const def = content.buildings.get(sb.defId);
    const entity: BuildingEntity = {
      id: sb.id,
      defId: sb.defId,
      tx: sb.tx,
      ty: sb.ty,
      width: def.size[0],
      height: def.size[1],
      layer: sb.layer,
      level: sb.level,
      hp: sb.hp,
      maxHp: sb.maxHp,
      ruined: sb.ruined,
      constructionProgress: sb.constructionProgress,
      overbright: sb.overbright,
      crystalLensInstalled: Boolean(sb.crystalLensInstalled),
      cooldown: sb.cooldown,
      lastAngle: sb.lastAngle,
      pulseTimer: sb.pulseTimer,
      targeting: sb.targeting,
      assignedVillagerIds: [...sb.assignedVillagerIds],
    };
    buildings.set(entity.id, entity);

    if (entity.layer === 0 && !def.requiresWater && !def.isBridge) {
      safetyTerraceFootprints.push({
        tx: entity.tx,
        ty: entity.ty,
        width: entity.width,
        height: entity.height,
      });
    }

    const tileMoveCost =
      def.isPathFlag || def.isBridge
        ? MOVE_COST_PATH
        : def.walkableTrap
          ? MOVE_COST_ROUGH
          : def.isWall
            ? MOVE_COST_WALL_BREACH
            : MOVE_COST_BUILDING_BREACH;

    for (let dy = 0; dy < entity.height; dy++) {
      for (let dx = 0; dx < entity.width; dx++) {
        const px = entity.tx + dx;
        const py = entity.ty + dy;
        if (!world.inBounds(px, py)) continue;
        const idx = world.tileIndex(px, py);
        if (entity.layer === 1) {
          if (!def.isPathFlag) cavern.buildingAt[idx] = entity.id;
          if (!entity.ruined && cavern.solid[idx] === 0) cavern.moveCost[idx] = tileMoveCost;
        } else {
          if (!def.isPathFlag) grid.buildingAt[idx] = entity.id;
          if (!entity.ruined) {
            grid.moveCost[idx] = tileMoveCost;
            if (def.isWall) world.recomputePathWallMaskAround(px, py);
          }
        }
      }
    }
  }

  const shrines = new Map<ShrineId, ShrineEntity>();
  for (const sh of v4.shrines) {
    const entity: ShrineEntity = { ...sh };
    shrines.set(entity.shrineId, entity);
    if (world.inBounds(entity.tx, entity.ty)) {
      const idx = world.tileIndex(entity.tx, entity.ty);
      if (entity.layer === 1) cavern.shrineAt[idx] = entity.id;
      else grid.shrineAt[idx] = entity.id;
    }
  }

  const crops = new Map<EntityId, CropEntity>();
  for (const c of v4.crops) {
    const entity: CropEntity = { ...c };
    crops.set(entity.id, entity);
    if (world.inBounds(entity.tx, entity.ty)) {
      const idx = world.tileIndex(entity.tx, entity.ty);
      if (entity.layer === 1) cavern.cropAt[idx] = entity.id;
      else {
        grid.cropAt[idx] = entity.id;
        safetyTerraceFootprints.push({ tx: entity.tx, ty: entity.ty, width: 1, height: 1, isCrop: true });
      }
    }
  }

  if (!v4.surfaceTerrainOverrides && safetyTerraceFootprints.length > 0) {
    applyV4MigrationTerracing(world, safetyTerraceFootprints);
  }

  const usedIds = new Set<number>();
  for (const b of v4.buildings) usedIds.add(b.id);
  for (const c of v4.crops) usedIds.add(c.id);
  for (const sh of v4.shrines) usedIds.add(sh.id);
  for (const v of v4.villagers) usedIds.add(v.id);
  for (const pv of v4.pendingVisitors) usedIds.add(pv.id);
  for (const p of v4.pets) usedIds.add(p.id);
  for (const wl of v4.wildlife) usedIds.add(wl.id);
  for (const e of v4.enemies) usedIds.add(e.id);
  for (const pr of v4.projectiles) usedIds.add(pr.id);
  for (const d of v4.drops) usedIds.add(d.id);

  let nextFreeObsId = 1;
  let maxUsedObsId = 0;
  const allocObstacleId = (): EntityId => {
    while (usedIds.has(nextFreeObsId)) nextFreeObsId++;
    const id = nextFreeObsId++;
    usedIds.add(id);
    if (id > maxUsedObsId) maxUsedObsId = id;
    return id;
  };

  const clearedSurfaceSet = new Set<number>(v4.clearedObstacleTiles);
  const clearedCavernSet = new Set<number>(v4.cavernDelta.clearedObstacleTiles);
  const obstacles = new Map<EntityId, ObstacleEntity>();

  for (const initObs of world.initialObstacles) {
    if (!world.inBounds(initObs.tx, initObs.ty)) continue;
    const layer = initObs.layer ?? 0;
    const idx = world.tileIndex(initObs.tx, initObs.ty);
    if (layer === 1) {
      if (clearedCavernSet.has(idx)) continue;
      if (cavern.buildingAt[idx] !== 0 || cavern.shrineAt[idx] !== 0 || cavern.cropAt[idx] !== 0) {
        continue;
      }
      const id = allocObstacleId();
      const def = content.obstacles[initObs.kind];
      obstacles.set(id, {
        id,
        kind: initObs.kind,
        tx: initObs.tx,
        ty: initObs.ty,
        layer: 1,
        hp: initObs.hp,
        maxHp: def.maxHp,
      });
      cavern.obstacleAt[idx] = id;
      cavern.moveCost[idx] = MOVE_COST_IMPASSABLE;
    } else {
      if (clearedSurfaceSet.has(idx)) continue;
      if (grid.buildingAt[idx] !== 0 || grid.shrineAt[idx] !== 0 || grid.cropAt[idx] !== 0) {
        continue;
      }
      const id = allocObstacleId();
      const def = content.obstacles[initObs.kind];
      obstacles.set(id, {
        id,
        kind: initObs.kind,
        tx: initObs.tx,
        ty: initObs.ty,
        layer: 0,
        hp: initObs.hp,
        maxHp: def.maxHp,
      });
      grid.obstacleAt[idx] = id;
      grid.moveCost[idx] = MOVE_COST_IMPASSABLE;
    }
  }

  for (const [tx, ty, kind, hp] of v4.addedObstacles) {
    if (!world.inBounds(tx, ty)) continue;
    const idx = world.tileIndex(tx, ty);
    if (grid.buildingAt[idx] !== 0 || grid.shrineAt[idx] !== 0) continue;
    const prevObs = grid.obstacleAt[idx];
    if (prevObs !== 0) obstacles.delete(prevObs);
    const id = allocObstacleId();
    const def = content.obstacles[kind];
    obstacles.set(id, { id, kind, tx, ty, layer: 0, hp, maxHp: def.maxHp });
    grid.obstacleAt[idx] = id;
    grid.moveCost[idx] = MOVE_COST_IMPASSABLE;
  }

  for (const [tx, ty, kind, hp] of v4.cavernDelta.addedObstacles) {
    if (!world.inBounds(tx, ty)) continue;
    const idx = world.tileIndex(tx, ty);
    if (cavern.buildingAt[idx] !== 0 || cavern.shrineAt[idx] !== 0) continue;
    const prevObs = cavern.obstacleAt[idx];
    if (prevObs !== 0) obstacles.delete(prevObs);
    const id = allocObstacleId();
    const def = content.obstacles[kind];
    obstacles.set(id, { id, kind, tx, ty, layer: 1, hp, maxHp: def.maxHp });
    cavern.obstacleAt[idx] = id;
    cavern.moveCost[idx] = MOVE_COST_IMPASSABLE;
  }

  for (const idx of clearedSurfaceSet) {
    if (
      idx >= 0 &&
      idx < tileCount &&
      grid.buildingAt[idx] === 0 &&
      grid.obstacleAt[idx] === 0 &&
      (grid.tileFlags[idx] & TILE_FLAG_PATH) === 0
    ) {
      const t = grid.terrainId[idx];
      if (isLandTerrain(t) && t !== TerrainId.CLIFF_ROCK) {
        grid.moveCost[idx] = terrainNativeMoveCost(t, grid.waterDepth[idx]);
      }
    }
  }
  for (const idx of clearedCavernSet) {
    if (
      idx >= 0 &&
      idx < tileCount &&
      cavern.solid[idx] === 0 &&
      cavern.buildingAt[idx] === 0 &&
      cavern.obstacleAt[idx] === 0 &&
      (cavern.tileFlags[idx] & TILE_FLAG_PATH) === 0
    ) {
      cavern.moveCost[idx] = MOVE_COST_NORMAL;
    }
  }

  const villagers = new Map<EntityId, VillagerEntity>();
  for (const sv of v4.villagers) {
    const bonds: Record<EntityId, number> = {};
    for (const [k, val] of Object.entries(sv.bonds)) {
      const numKey = Number(k);
      if (Number.isInteger(numKey) && numKey >= 1) bonds[numKey] = val;
    }
    const inferred = inferActionFromTaskKind(sv.taskKind);
    villagers.set(sv.id, {
      id: sv.id,
      archetypeId: sv.archetypeId,
      name: sv.name,
      title: sv.title,
      visualVariant: sv.visualVariant,
      traits: [sv.traits[0], sv.traits[1]],
      preferredJob: sv.preferredJob,
      favoriteGift: sv.favoriteGift,
      layer: sv.layer,
      x: sv.x,
      y: sv.y,
      prevX: sv.x,
      prevY: sv.y,
      facingX: sv.facingX,
      homeId: sv.homeId,
      jobId: sv.jobId,
      workplaceId: sv.workplaceId,
      scheduleBlock: sv.scheduleBlock,
      taskKind: sv.taskKind,
      taskTargetX: sv.taskTargetX,
      taskTargetY: sv.taskTargetY,
      taskTimer: sv.taskTimer,
      activePath: [],
      pathIndex: 0,
      pendingPath: null,
      reservedKey: null,
      indoors: sv.indoors,
      wearingCloak: sv.wearingCloak,
      shelteredInCave: sv.shelteredInCave,
      warmth: sv.warmth,
      rest: sv.rest,
      social: sv.social,
      mood: sv.mood,
      spookedTimer: sv.spookedTimer,
      needs: createDefaultVillagerNeeds(sv.warmth, sv.rest, sv.social),
      currentAction: inferred.action,
      actionLabel: inferred.label,
      actionCommitUntilTick: v4.tick,
      carryingWaterBucket: false,
      moodlets: [],
      memories: [],
      rumors: [],
      activeWish: sv.activeFavor ? convertLegacyFavorToWish(sv.activeFavor, content) : null,
      playerFriendship: sv.playerFriendship,
      chattedToday: sv.chattedToday,
      giftedToday: sv.giftedToday,
      perkUnlocked: sv.perkUnlocked,
      bonds,
      activeFavor: sv.activeFavor ? { ...sv.activeFavor } : null,
      speechTopic: sv.speechTopic,
      speechTimer: sv.speechTimer,
    });
  }

  const pets = new Map<PetId, PetEntity>();
  for (const sp of v4.pets) {
    pets.set(sp.petId, {
      id: sp.id,
      petId: sp.petId,
      adopted: sp.adopted,
      layer: sp.layer,
      x: sp.x,
      y: sp.y,
      prevX: sp.x,
      prevY: sp.y,
      homeX: sp.homeX,
      homeY: sp.homeY,
      facingX: sp.facingX,
      affection: sp.affection,
      pettedToday: sp.pettedToday,
      treatedToday: sp.treatedToday,
      behaviorState: sp.behaviorState,
      behaviorTimer: sp.behaviorTimer,
      perkCooldown: sp.perkCooldown,
    });
  }

  const wildlife = new Map<EntityId, WildlifeEntity>();
  for (const wl of v4.wildlife) {
    wildlife.set(wl.id, {
      ...wl,
      stateTimer: Math.max(0, wl.stateTimer),
      prevX: wl.x,
      prevY: wl.y,
      prevZ: wl.z,
      tameLevel: 0,
    });
  }

  const enemies = new Map<EntityId, EnemyEntity>();
  for (const se of v4.enemies) {
    enemies.set(se.id, { ...se, prevX: se.x, prevY: se.y });
  }

  const projectiles = new Map<EntityId, ProjectileEntity>();
  for (const spr of v4.projectiles) {
    projectiles.set(spr.id, { ...spr, prevX: spr.x, prevY: spr.y });
  }

  const drops = new Map<EntityId, DropEntity>();
  for (const sd of v4.drops) {
    drops.set(sd.id, { ...sd });
  }

  grid.chunkDirty.fill(DIRTY_TERRAIN | DIRTY_FOG | DIRTY_NAV);
  cavern.chunkDirty.fill(DIRTY_CAVERN);
  grid.navVersion++;
  grid.miasmaVersion++;
  grid.seaFogVersion++;
  cavern.cavernVersion++;
  chemistry.chemistryVersion++;

  const frostwardDaysLeft = Math.max(v4.buffs.frostwardDaysLeft, v4.frostwardDaysRemaining);
  const deepheartCleansed =
    v4.deepheartCleansed || Boolean(shrines.get('deepheart_sanctum')?.cleansed);

  const state: SimState = {
    saveVersion: SAVE_VERSION,
    tick: v4.tick,
    nextEntityId: Math.max(v4.nextEntityId, maxUsedObsId + 1),
    world,
    chemistry,
    rngSim: new SeededRng(v4.rngSimState),
    rngWeather: new SeededRng(v4.rngWeatherState),
    rngEcology: new SeededRng(v4.rngEcologyState),
    day: v4.day,
    phase: v4.phase,
    clockHour: v4.clockHour,
    phaseElapsed: v4.phaseElapsed,
    dayDurationSeconds: v4.dayDurationSeconds,
    duskDurationSeconds: v4.duskDurationSeconds,
    paused: v4.paused,
    speed: v4.speed,
    difficulty: v4.difficulty,
    peacefulMode: v4.peacefulMode,
    moonModifier: v4.moonModifier,
    isLanternNight: v4.isLanternNight,
    sandboxRules: {
      ...DEFAULT_SANDBOX_RULES,
      frontierMode: v4.peacefulMode ? 'cozy_peaceful' : 'mist_frontier',
    },
    activeLayer: v4.activeLayer,
    weather: { ...v4.weather },
    discoveredPortalsCount,
    deepheartCleansed,
    activeEvent: null,
    lastEventEndDay: 0,
    wildlifeTrust: createEmptyWildlifeTrust(),
    wildlifeOfferings: [],
    discoveredRumors: [],
    wallet,
    seeds,
    selectedSeed: v4.selectedSeed,
    cabinBuildingId: v4.cabinBuildingId,
    cabinWarmth: v4.cabinWarmth,
    cabinMaxWarmth: v4.cabinMaxWarmth,
    cabinWardCooldown: v4.cabinWardCooldown,
    sparkCooldown: v4.sparkCooldown,
    cozinessScore: v4.cozinessScore,
    cozinessStars: v4.cozinessStars,
    reclamationTier: v4.reclamationTier,
    reclaimedPct: v4.reclaimedPct,
    lighthouseLit: v4.lighthouseLit,
    ferryPierRestored: v4.ferryPierRestored,
    buildings,
    crops,
    obstacles,
    shrines,
    villagers,
    pendingVisitors: v4.pendingVisitors.map((pv) => ({
      ...pv,
      traits: [pv.traits[0], pv.traits[1]] as const,
    })),
    pets,
    wildlife,
    floraBlooms: v4.floraBlooms.map((fb) => ({ ...fb })),
    enemies,
    projectiles,
    drops,
    waveForecast: v4.waveForecast
      ? {
          ...v4.waveForecast,
          sectors: v4.waveForecast.sectors.map((sec) => ({
            ...sec,
            counts: { ...sec.counts },
          })),
        }
      : null,
    waveQueue: v4.waveQueue.map((w) => ({ ...w })),
    nightStats: { ...v4.nightStats },
    buffs: {
      ...v4.buffs,
      frostwardDaysLeft,
    },
    onboarding: {
      active: v4.onboarding.active,
      dismissed: v4.onboarding.dismissed,
      step: v4.onboarding.step,
      flags: { ...v4.onboarding.flags },
    },
    totalNightsSurvived: v4.stats.totalNightsSurvived,
    totalMonstersDefeated: v4.stats.totalMonstersDefeated,
    trophyUnlocked: v4.stats.trophyUnlocked,
    lastDawnSummary: v4.lastDawnSummary ? { ...v4.lastDawnSummary } : null,
    wardFieldDirty: true,
    flowFieldDirty: true,
    cozinessDirty: true,
    lightsDirty: true,
    cachedStaticLights: [],
    cachedOnboardingPointer: null,
    uiRevision: 1,
  };

  normalizeStaleDawnSummary(state);
  recomputeCavernLightField(state, content);
  if (v4.cavernDelta.lightDeltas) {
    for (const [idx, val1000] of v4.cavernDelta.lightDeltas) {
      if (idx >= 0 && idx < tileCount) cavern.lightField[idx] = val1000 / 1000;
    }
  }
  rebuildStaticLightCache(state, content);
  return state;
}

/** Backward-compatible aliases routing legacy migration calls cleanly into Rev 5.0 SimState. */
export const migrateV3ToV4 = migrateV3ToV5;
export const migrateV2ToV4 = migrateV2ToV5;
export const migrateV1ToV4 = migrateV1ToV5;
export const migrateV2ToV3 = migrateV2ToV5;
export const migrateV1ToV3 = migrateV1ToV5;
