import type { ContentRegistries } from '../content/registry.ts';
import type {
  ActionReason,
  BiomeId,
  CavernBiomeId,
  EntityId,
  GrovePlantKind,
  ObstacleKind,
  ShrineId,
  TerraformToolId,
  TileCoord,
  WorldLayer,
} from '../core/types.ts';
import {
  allocateChemistryGrid,
  ICE_FREEZE_THRESHOLD,
  ICE_MELT_THRESHOLD,
  MAX_ACTIVE_FIRES,
  TILE_FLAG_FROZEN_ICE,
  type ChemistryGrid,
} from './chemistryGrid.ts';

export {
  allocateChemistryGrid,
  ICE_FREEZE_THRESHOLD,
  ICE_MELT_THRESHOLD,
  MAX_ACTIVE_FIRES,
  TILE_FLAG_FROZEN_ICE,
};
export type { ChemistryGrid };

export const CHUNK_SIZE = 16 as const;
export const DIRTY_TERRAIN = 1 << 0;
export const DIRTY_FOG = 1 << 1;
export const DIRTY_NAV = 1 << 2;
export const DIRTY_CAVERN = 1 << 3;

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
  FRESHWATER_STREAM: 10,
  FRESHWATER_POND: 11,
  SWITCHBACK_RAMP: 12,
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

export const CAVERN_BIOME_INDEX_TO_ID: readonly CavernBiomeId[] = [
  'solid_rock',
  'crystal_grotto',
  'mycelium_hollow',
  'thermal_spring',
  'bat_roost',
  'deepheart_sanctum',
] as const;

export const MOVE_COST_PATH = 1;
export const MOVE_COST_NORMAL = 2;
export const MOVE_COST_ROUGH = 3;
export const MOVE_COST_BOG = 4;
export const MOVE_COST_SHALLOW_FORD = 5;
export const MOVE_COST_WALL_BREACH = 18;
export const MOVE_COST_BUILDING_BREACH = 24;
export const MOVE_COST_IMPASSABLE = 255;

export interface WorldConfig {
  readonly seed: string;
  readonly width: number;
  readonly height: number;
  readonly generatorVersion: 3 | 4 | 5;
}

export interface CavePortal {
  readonly id: number; // 1..N
  readonly name: string;
  readonly surfaceTx: number;
  readonly surfaceTy: number;
  readonly surfaceExitTx: number; // Walkable landing tile right outside archway
  readonly surfaceExitTy: number;
  readonly cavernTx: number; // Matching cavern entry tile
  readonly cavernTy: number;
  readonly facingAngle: number; // Downhill slope direction (radians) for 3D archway orientation
  readonly cavernBiome: CavernBiomeId;
  discovered: boolean;
}

export interface WaterfallAnchor {
  readonly tx: number;
  readonly ty: number;
  readonly topY: number;
  readonly bottomY: number;
  readonly dirX: number;
  readonly dirY: number;
}

export interface CavernGrid {
  readonly width: number;
  readonly height: number;
  readonly chunkSize: 16;
  readonly chunksX: number;
  readonly chunksY: number;
  readonly solid: Uint8Array; // 1 = solid rock, 0 = carved walkable cavern
  readonly floorY: Float32Array; // Continuous underground floor height (-8.0m .. -4.0m)
  readonly ceilingY: Float32Array; // Vault dome height above floor (+2.6m .. +6.0m)
  readonly biomeIndex: Uint8Array; // Maps to CAVERN_BIOME_INDEX_TO_ID
  readonly waterDepth: Float32Array; // Thermal pools & underground springs
  readonly lightField: Float32Array; // 0..2 static crystal + Cavern Lantern illumination
  readonly tileFlags: Uint8Array;
  readonly buildingAt: Int32Array;
  readonly obstacleAt: Int32Array; // Witchstone veins, stalagmites, glowcap clusters
  readonly cropAt: Int32Array;
  readonly shrineAt: Int32Array;
  readonly portalAt: Int16Array; // CavePortal.id or 0
  readonly moveCost: Uint8Array;
  readonly chunkDirty: Uint8Array;
  cavernVersion: number;
}

export interface WorldGrid {
  readonly width: number;
  readonly height: number;
  readonly chunkSize: 16;
  readonly chunksX: number;
  readonly chunksY: number;

  // Per-tile Topographical, Hydrological & Climate SoA (length = width * height, idx = ty * width + tx)
  readonly elevation: Float32Array; // Continuous meters (-3.5m abyss .. 0.0m sea .. +16.0m peaks)
  readonly slope: Float32Array; // Central-difference |grad h| (0.0 flat .. >1.5 sheer cliff)
  readonly waterDepth: Float32Array; // Freshwater stream/pond depth in meters (0.0 .. 2.5)
  readonly flowAccum: Uint16Array; // Upstream watershed cell count
  readonly moisture: Float32Array; // [0..1]
  readonly temperature: Float32Array; // [-6..+24°C] local air/ground temperature
  readonly wetness: Float32Array; // [0..1] rain/stream/tide wetness for puddles & crops
  readonly canopyDensity: Uint8Array; // [0..255] forest canopy density
  readonly spookiness: Float32Array; // [0..1]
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
  readonly cavePortalAt: Int16Array; // 0 = none, 1..N = CavePortal.id

  // Coarse Orographic Wind Field (chunksX * 2 by chunksY * 2)
  readonly windGridW: number;
  readonly windGridH: number;
  readonly windGridX: Float32Array;
  readonly windGridZ: Float32Array;

  // Dynamic Fog, Navigation & Live Terraform Sync SoA
  readonly islandMiasma: Float32Array;
  readonly seaFogCurr: Float32Array;
  readonly seaFogNext: Float32Array;
  readonly wardStrength: Float32Array;
  readonly moveCost: Uint8Array;
  readonly chunkDirty: Uint8Array;
  navVersion: number;
  terrainVersion: number;
  waterVersion: number;
  miasmaVersion: number;
  seaFogVersion: number;
  /** Compatibility aggregate of miasmaVersion + seaFogVersion; prefer miasmaVersion / seaFogVersion directly. */
  fogVersion: number;
}

export interface TerraformBrushResult {
  readonly ok: boolean;
  readonly reason: ActionReason;
  readonly changedTiles: number;
  readonly waterChanged: boolean;
  readonly minTx: number;
  readonly maxTx: number;
  readonly minTy: number;
  readonly maxTy: number;
}

export interface WardEmitter {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly power: number; // Positive for Safe Haven light, negative for Dread Lantern chill-shroud
}

export interface FlowSample {
  vx: number;
  vy: number;
  dist: number;
}

export interface PathWaypoint {
  readonly tx: number;
  readonly ty: number;
  readonly layer?: WorldLayer;
}

export interface PathHandle {
  readonly id: number;
  status: 'pending' | 'ready' | 'failed';
  waypoints: PathWaypoint[];
}

export interface GeneratedShrinePlacement {
  readonly shrineId: ShrineId;
  readonly tx: number;
  readonly ty: number;
  readonly biomeId: BiomeId;
  readonly layer?: WorldLayer;
}

export interface GeneratedObstaclePlacement {
  readonly tx: number;
  readonly ty: number;
  readonly kind: ObstacleKind;
  readonly hp: number;
  readonly layer?: WorldLayer;
}

export interface GeneratedWorldData {
  readonly config: WorldConfig;
  readonly grid: WorldGrid;
  readonly cavern: CavernGrid;
  readonly portals: readonly CavePortal[];
  readonly waterfalls: readonly WaterfallAnchor[];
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
  readonly cavern: CavernGrid;
  readonly chemistry: ChemistryGrid;
  readonly portals: readonly CavePortal[];
  readonly waterfalls: readonly WaterfallAnchor[];
  readonly cabinAnchor: TileCoord;
  readonly porchCoord: TileCoord;
  readonly initialShrines: readonly GeneratedShrinePlacement[];
  readonly initialObstacles: readonly GeneratedObstaclePlacement[];
  readonly starterPlots: readonly TileCoord[];
  readonly totalLandTiles: number;
  reclaimedLandTiles: number;

  // Tile, Height, Terraform & Chunk ops
  inBounds(tx: number, ty: number): boolean;
  tileIndex(tx: number, ty: number): number;
  isWalkableTerrain(tx: number, ty: number): boolean;
  isWalkableOnLayer(tx: number, ty: number, layer: WorldLayer): boolean;
  sampleElevation(wx: number, wy: number, layer?: WorldLayer): number;
  markChunkDirty(tx: number, ty: number, flags: number): void;
  markCavernDirty(tx: number, ty: number): void;
  setTileFlag(tx: number, ty: number, flag: number, value: boolean): void;
  recomputePathWallMaskAround(tx: number, ty: number): void;
  updateMoveCostAt(tx: number, ty: number, cost: number): void;
  updateMoveCostOnLayer(tx: number, ty: number, layer: WorldLayer, cost: number): void;
  applyTerraformBrush?(
    tool: TerraformToolId,
    tx: number,
    ty: number,
    groveKind?: GrovePlantKind,
  ): TerraformBrushResult;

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

  // Flow-Field & Layer/Portal-Aware A* ops
  rebuildFlowField(goals: ReadonlyArray<{ idx: number; seedCost: number }>): void;
  /** Zero-allocation flow sample writing into caller's scratch `out` struct. */
  sampleFlowInto(wx: number, wy: number, out: FlowSample): void;
  sampleFlow(wx: number, wy: number): FlowSample;
  /** Layer-aware A* path request; omit startLayer/goalLayer for surface-only paths. */
  requestPath(
    startTx: number,
    startTy: number,
    goalTx: number,
    goalTy: number,
    startLayer?: WorldLayer,
    goalLayer?: WorldLayer,
  ): PathHandle;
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
  const windGridW = chunksX * 2;
  const windGridH = chunksY * 2;

  const grid: WorldGrid = {
    width,
    height,
    chunkSize: CHUNK_SIZE,
    chunksX,
    chunksY,
    elevation: new Float32Array(size),
    slope: new Float32Array(size),
    waterDepth: new Float32Array(size),
    flowAccum: new Uint16Array(size),
    moisture: new Float32Array(size),
    temperature: new Float32Array(size),
    wetness: new Float32Array(size),
    canopyDensity: new Uint8Array(size),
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
    cavePortalAt: new Int16Array(size),
    windGridW,
    windGridH,
    windGridX: new Float32Array(windGridW * windGridH),
    windGridZ: new Float32Array(windGridW * windGridH),
    islandMiasma: new Float32Array(size),
    seaFogCurr: new Float32Array(size),
    seaFogNext: new Float32Array(size),
    wardStrength: new Float32Array(size),
    moveCost: new Uint8Array(size),
    chunkDirty: new Uint8Array(chunksX * chunksY),
    navVersion: 1,
    terrainVersion: 1,
    waterVersion: 1,
    miasmaVersion: 1,
    seaFogVersion: 1,
    get fogVersion(): number {
      return this.miasmaVersion + this.seaFogVersion;
    },
    set fogVersion(value: number) {
      this.seaFogVersion = Math.max(this.seaFogVersion + 1, value - this.miasmaVersion);
    },
  };

  grid.temperature.fill(14);
  grid.islandMiasma.fill(1);
  grid.moveCost.fill(MOVE_COST_NORMAL);
  grid.chunkDirty.fill(DIRTY_TERRAIN | DIRTY_FOG | DIRTY_NAV);
  return grid;
}

export function allocateCavernGrid(width: number, height: number): CavernGrid {
  const size = width * height;
  const chunksX = Math.ceil(width / CHUNK_SIZE);
  const chunksY = Math.ceil(height / CHUNK_SIZE);

  const cavern: CavernGrid = {
    width,
    height,
    chunkSize: CHUNK_SIZE,
    chunksX,
    chunksY,
    solid: new Uint8Array(size),
    floorY: new Float32Array(size),
    ceilingY: new Float32Array(size),
    biomeIndex: new Uint8Array(size),
    waterDepth: new Float32Array(size),
    lightField: new Float32Array(size),
    tileFlags: new Uint8Array(size),
    buildingAt: new Int32Array(size),
    obstacleAt: new Int32Array(size),
    cropAt: new Int32Array(size),
    shrineAt: new Int32Array(size),
    portalAt: new Int16Array(size),
    moveCost: new Uint8Array(size),
    chunkDirty: new Uint8Array(chunksX * chunksY),
    cavernVersion: 1,
  };

  cavern.solid.fill(1);
  cavern.floorY.fill(-6.0);
  cavern.ceilingY.fill(3.8);
  cavern.moveCost.fill(MOVE_COST_IMPASSABLE);
  cavern.chunkDirty.fill(DIRTY_CAVERN);
  return cavern;
}
