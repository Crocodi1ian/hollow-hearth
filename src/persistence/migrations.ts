import type { ContentRegistries } from '../content/registry.ts';
import { SeededRng } from '../core/prng.ts';
import {
  CROP_IDS,
  RESOURCE_IDS,
  type BuildingId,
  type CropId,
  type EntityId,
  type ObstacleKind,
  type PetId,
  type ResourceCost,
  type ShrineId,
  type TileCoord,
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
  CropEntity,
  DropEntity,
  EnemyEntity,
  ObstacleEntity,
  PetEntity,
  ProjectileEntity,
  ShrineEntity,
  SimState,
  VillagerEntity,
} from '../sim/types.ts';
import {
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
  type IWorldState,
  type WorldGeneratorFn,
  type WorldStateFactoryFn,
} from '../world/types.ts';
import {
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
} from './schema.ts';
import {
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

const CROP_V2_TO_V4: Record<LegacyCropType, CropId> = {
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

function mapLegacyStructureToV4(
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

// ─── Stage B: Lossless v2 (19x15) -> v4 (80x80 Rev 4.0 Living Island) ────────
export function migrateV2ToV4(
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

  // 1. Cabin tier, proportional HP clamped >= 50%, warmth & Safe Haven radius
  const cabinLevel = Math.max(1, Math.min(content.cabinTiers.length, v2.cabin.level));
  const tierDef = content.cabinTiers[cabinLevel - 1];
  const cabin = state.buildings.get(state.cabinBuildingId);
  const v4CabinCenterX = world.cabinAnchor.tx + 1;
  const v4CabinCenterY = world.cabinAnchor.ty + 1;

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
  stampCircularReclamation(world, v4CabinCenterX + 0.5, v4CabinCenterY + 0.5, safeHavenRadius);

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
  state.selectedSeed = CROP_V2_TO_V4[v2.selectedSeed];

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

  // 3. Relative Structure Placement (shifting dy >= 1 south by +1 for 3x2 -> 3x3 Cabin porch alignment!)
  let torchesPlaced = 0;
  let placedBeaconCount = 0;
  let placedDefenseCount = 0;

  for (let r = 0; r < LEGACY_V2_ROWS; r++) {
    for (let c = 0; c < LEGACY_V2_COLS; c++) {
      const tile = v2.tiles[r][c];
      if (!tile.structure) continue;

      const s = tile.structure;
      const mapped = mapLegacyStructureToV4(s.type, torchesPlaced);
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
      const targetX = v4CabinCenterX + dx;
      const targetY = v4CabinCenterY + dy + (dy >= 1 ? 1 : 0);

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

  // 4. Relative Crops & Tilled Tiles (also shifted dy >= 1 -> +1 south!)
  for (let r = 0; r < LEGACY_V2_ROWS; r++) {
    for (let c = 0; c < LEGACY_V2_COLS; c++) {
      const tile = v2.tiles[r][c];
      if (!tile.tilled && !tile.crop) continue;

      const dx = c - LEGACY_V2_CABIN_CENTER_COL;
      const dy = r - LEGACY_V2_CABIN_CENTER_ROW;
      const targetX = v4CabinCenterX + dx;
      const targetY = v4CabinCenterY + dy + (dy >= 1 ? 1 : 0);

      if (tile.crop) {
        const cropId = CROP_V2_TO_V4[tile.crop.type];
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

  // Apply deterministic auto-terracing underneath all migrated v2 structures & crops
  applyV4MigrationTerracing(world, terraceFootprints);

  // 5. Restored Landmarks -> Legacy Pioneer Boons, Barnaby & Pip unlocks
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
    const ratio =
      v2.dayDuration > 0 ? Math.max(0, Math.min(1, v2.dayTimeLeft / v2.dayDuration)) : 0.8;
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
 * Full lossless v1 (9x11) -> v2 (19x15) -> v4 (80x80 living island) migration pipeline.
 */
export function migrateV1ToV4(
  v1: LegacyV1State,
  content: ContentRegistries,
  generateWorld: WorldGeneratorFn,
  createWorld: WorldStateFactoryFn,
): SimState | null {
  const v2 = migrateV1ToV2(v1);
  if (!v2) return null;
  return migrateV2ToV4(v2, content, generateWorld, createWorld);
}

/** Backward-compatible aliases routing legacy v1/v2 calls cleanly into Rev 4.0 SimState. */
export const migrateV2ToV3 = migrateV2ToV4;
export const migrateV1ToV3 = migrateV1ToV4;

// ─── Stage C: Frozen, Self-Contained Rev 3.0 -> Rev 4.0 Migrator ─────────────
/**
 * Losslessly migrates any Rev 3.0 save (`saveVersion: 3`, `generatorVersion: 3`) onto a
 * Rev 4.0 topographical living island (`saveVersion: 4`, `generatorVersion: 4`), preserving
 * all resources, day/clock, Cabin tier, buildings (`layer: 0`), crops, villagers, bonds,
 * pets, shrines, and reclaimed miasma footprint, while applying deterministic auto-terracing
 * (`applyV4MigrationTerracing`) underneath every migrated building and crop.
 */
export function migrateV3ToV4(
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
  const { grid, cavern } = world;
  const tileCount = width * height;

  // Reset occupancy tables before replaying shifted Rev 3 state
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

  // Align Rev 3 town layout to Rev 4 Cabin plateau anchor
  const v3Cabin =
    v3.buildings.find((b) => b.id === v3.cabinBuildingId) ??
    v3.buildings.find((b) => b.defId === 'cabin_hearth');
  const v3CabinTx = v3Cabin ? v3Cabin.tx : Math.floor(width / 2) - 1;
  const v3CabinTy = v3Cabin ? v3Cabin.ty : Math.floor(height / 2) - 1;
  const shiftX = world.cabinAnchor.tx - v3CabinTx;
  const shiftY = world.cabinAnchor.ty - v3CabinTy;

  // 1. Transfer reclaimed miasma footprint & sea-fog deltas shifted by (shiftX, shiftY)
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

  // 2. Reconstruct Wallet & Seeds (100% lossless; new Rev 4 items initialize to 0)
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

  // 3. Collect footprints & auto-terrace BEFORE stamping building/crop occupancy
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

  // Deterministic auto-terracing ensures every migrated building & crop rests on flat walkable ground
  applyV4MigrationTerracing(world, terraceFootprints);

  // 4. Hydrate Buildings (`layer: 0`, `crystalLensInstalled: false`)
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

  // 5. Apply shifted dynamic tile flags (paths, tilled, watered, piers)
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

  // 6. Hydrate Crops (`layer: 0`)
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

  // 7. Hydrate Shrines: map v3 shrines onto Rev 4 landmark anchors + add Deepheart Sanctum (layer 1)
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

  // Ensure Rev 4 subterranean Deepheart Sanctum exists on layer 1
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

  // 8. Populate Rev 4 Surface & Cavern Obstacles (skipping migrated building/crop/shrine/path tiles)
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

  // 9. Hydrate Villagers, Pets, Enemies, Projectiles, Drops (`layer: 0`, snapped to walkable surface)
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

  // Portals start undiscovered on newly migrated Rev 4 islands (ready to discover!)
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
    activeLayer: 0,
    weather: createDefaultWeatherState(),
    discoveredPortalsCount: 0,
    deepheartCleansed: false,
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

  // Bring the migrated island to life with autonomous wildlife + cavern lighting + static lights
  populateInitialWildlife(state, content);
  recomputeCavernLightField(state, content);
  rebuildStaticLightCache(state, content);

  return state;
}
