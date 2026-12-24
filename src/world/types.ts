import type { ContentRegistries } from '../content/registry.ts';
import type {
  BiomeId,
  EntityId,
  ObstacleKind,
  ShrineId,
  TileCoord,
} from '../core/types.ts';

export const CHUNK_SIZE = 16 as const;
export const DIRTY_TERRAIN = 1 << 0;
export const DIRTY_FOG = 1 << 1;
export const DIRTY_NAV = 1 << 2;

export const TILE_FLAG_PATH = 1 << 0;
export const TILE_FLAG_TILLED = 1 << 1;
export const TILE_FLAG_WATERED = 1 << 2;
export const TILE_FLAG_WATERED_BONUS = 1 << 3;
export const TILE_FLAG_RECLAIMED_EVER = 1 << 4;
export const TILE_FLAG_FERTILE_LOAM = 1 << 5;
export const TILE_FLAG_PATH_TIER2 = 1 << 6;
export const TILE_FLAG_PIER = 1 << 7;

export const TerrainId = {
  DEEP_OCEAN: 0,
  SHALLOW_WATER: 1,
  SHOALS_BEACH: 2,
  MARSH_BOG: 3,
  PINE_MOSS: 4,
  PUMPKIN_LOAM: 5,
  GRAVEYARD_TURF: 6,
  ORCHARD_FLOOR: 7,
  BASALT_CRAG: 8,
  CLIFF_ROCK: 9,
} as const;
export type TerrainIdValue = (typeof TerrainId)[keyof typeof TerrainId];

export const BIOME_INDEX_TO_ID: readonly BiomeId[] = [
  'abyssal_ocean',
  'whispering_pine_woods',
  'pumpkin_patch_hollow',
  'misty_saltmarsh',
  'moonlit_graveyard',
  'cinder_orchard',
  'obsidian_crags',
  'haunted_shoals',
] as const;

export const MOVE_COST_PATH = 1;
export const MOVE_COST_NORMAL = 2;
export const MOVE_COST_ROUGH = 3;
export const MOVE_COST_BOG = 4;
export const MOVE_COST_WALL_BREACH = 18;
export const MOVE_COST_BUILDING_BREACH = 24;
export const MOVE_COST_IMPASSABLE = 255;

export interface WorldConfig {
  readonly seed: string;
  readonly width: number;
  readonly height: number;
  readonly generatorVersion: 3;
}

export interface WorldGrid {
  readonly width: number;
  readonly height: number;
  readonly chunkSize: 16;
  readonly chunksX: number;
  readonly chunksY: number;

  // Per-tile SoA fields (length = width * height, idx = ty * width + tx)
  readonly elevation: Float32Array;
  readonly moisture: Float32Array;
  readonly spookiness: Float32Array;
  readonly coastalDist: Uint8Array;
  readonly biomeIndex: Uint8Array;
  readonly terrainId: Uint8Array;
  readonly tileFlags: Uint8Array;
  readonly decorVariant: Uint8Array;
  readonly pathWallMask: Uint8Array; // Low nibble (0..3): path N/E/S/W; High nibble (4..7): wall N/E/S/W
  readonly buildingAt: Int32Array;
  readonly obstacleAt: Int32Array;
  readonly cropAt: Int32Array;
  readonly shrineAt: Int32Array;

  // Dual-Grid shoreline corner mask (length = (width + 1) * (height + 1))
  readonly dualShoreMask: Uint8Array;

  // Dynamic Fog & Navigation SoA
  readonly islandMiasma: Float32Array;
  readonly seaFogCurr: Float32Array;
  readonly seaFogNext: Float32Array;
  readonly wardStrength: Float32Array;
  readonly moveCost: Uint8Array;
  readonly chunkDirty: Uint8Array;
  navVersion: number;
  fogVersion: number;
}

export interface WardEmitter {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly power: number; // Positive for Safe Haven light, negative for Dread Lantern chill-shroud
}

export interface PathHandle {
  readonly id: number;
  status: 'pending' | 'ready' | 'failed';
  waypoints: TileCoord[];
}

export interface GeneratedShrinePlacement {
  readonly shrineId: ShrineId;
  readonly tx: number;
  readonly ty: number;
  readonly biomeId: BiomeId;
}

export interface GeneratedObstaclePlacement {
  readonly tx: number;
  readonly ty: number;
  readonly kind: ObstacleKind;
  readonly hp: number;
}

export interface GeneratedWorldData {
  readonly config: WorldConfig;
  readonly grid: WorldGrid;
  readonly cabinAnchor: TileCoord;
  readonly porchCoord: TileCoord;
  readonly shrines: readonly GeneratedShrinePlacement[];
  readonly initialObstacles: readonly GeneratedObstaclePlacement[];
  readonly starterPlots: readonly TileCoord[];
  readonly totalLandTiles: number;
}

export interface IWorldState {
  readonly config: WorldConfig;
  readonly grid: WorldGrid;
  readonly cabinAnchor: TileCoord;
  readonly porchCoord: TileCoord;
  readonly initialShrines: readonly GeneratedShrinePlacement[];
  readonly initialObstacles: readonly GeneratedObstaclePlacement[];
  readonly starterPlots: readonly TileCoord[];
  readonly totalLandTiles: number;
  reclaimedLandTiles: number;

  // Tile & Chunk ops
  inBounds(tx: number, ty: number): boolean;
  tileIndex(tx: number, ty: number): number;
  isWalkableTerrain(tx: number, ty: number): boolean;
  markChunkDirty(tx: number, ty: number, flags: number): void;
  setTileFlag(tx: number, ty: number, flag: number, value: boolean): void;
  recomputePathWallMaskAround(tx: number, ty: number): void;
  updateMoveCostAt(tx: number, ty: number, cost: number): void;

  // Fog ops
  stampWardField(emitters: readonly WardEmitter[]): void;
  erodeIslandMiasma(dtSeconds: number): { newlyCleared: number; reclaimedPct: number };
  stepSeaFogDiffusion(
    dtFog: number,
    nightIntensity: number,
    windX: number,
    windY: number,
    isDaytime: boolean,
    peacefulOffshoreOnly: boolean,
  ): void;
  isWithinSafeHavenChain(tx: number, ty: number, maxChainTiles: number): boolean;
  findCoastalSpawnTiles(minSeaFog: number, maxWard: number, limit: number): number[];

  // Flow-Field & A* ops
  rebuildFlowField(goals: ReadonlyArray<{ idx: number; seedCost: number }>): void;
  sampleFlow(wx: number, wy: number): { vx: number; vy: number; dist: number };
  requestPath(startTx: number, startTy: number, goalTx: number, goalTy: number): PathHandle;
  stepPathfindingBudget(maxNodes: number): void;
  reserveTarget(targetKey: number, ownerId: EntityId, ttlTicks: number): boolean;
  releaseReservation(targetKey: number, ownerId: EntityId): void;
  releaseAllReservationsFor(ownerId: EntityId): void;
  tickReservations(): void;
}

export type WorldGeneratorFn = (config: WorldConfig, content: ContentRegistries) => GeneratedWorldData;
export type WorldStateFactoryFn = (generated: GeneratedWorldData) => IWorldState;

export function allocateWorldGrid(width: number, height: number): WorldGrid {
  const size = width * height;
  const chunksX = Math.ceil(width / CHUNK_SIZE);
  const chunksY = Math.ceil(height / CHUNK_SIZE);
  const grid: WorldGrid = {
    width,
    height,
    chunkSize: CHUNK_SIZE,
    chunksX,
    chunksY,
    elevation: new Float32Array(size),
    moisture: new Float32Array(size),
    spookiness: new Float32Array(size),
    coastalDist: new Uint8Array(size),
    biomeIndex: new Uint8Array(size),
    terrainId: new Uint8Array(size),
    tileFlags: new Uint8Array(size),
    decorVariant: new Uint8Array(size),
    pathWallMask: new Uint8Array(size),
    buildingAt: new Int32Array(size),
    obstacleAt: new Int32Array(size),
    cropAt: new Int32Array(size),
    shrineAt: new Int32Array(size),
    dualShoreMask: new Uint8Array((width + 1) * (height + 1)),
    islandMiasma: new Float32Array(size),
    seaFogCurr: new Float32Array(size),
    seaFogNext: new Float32Array(size),
    wardStrength: new Float32Array(size),
    moveCost: new Uint8Array(size),
    chunkDirty: new Uint8Array(chunksX * chunksY),
    navVersion: 1,
    fogVersion: 1,
  };
  grid.islandMiasma.fill(1);
  grid.moveCost.fill(MOVE_COST_NORMAL);
  grid.chunkDirty.fill(DIRTY_TERRAIN | DIRTY_FOG | DIRTY_NAV);
  return grid;
}
