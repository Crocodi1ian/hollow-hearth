import type { ContentRegistries } from '../content/registry.ts';
import type { EntityId, TileCoord } from '../core/types.ts';
import {
  isWalkableTerrainId,
  recomputePathWallMaskAround as recomputeMaskAround,
} from './autotile.ts';
import { FlowField } from './flowField.ts';
import {
  computeReclaimedLandTiles,
  erodeIslandMiasma as erodeMiasmaField,
  findCoastalSpawnTiles as findSpawnTiles,
  isWithinSafeHavenChain as withinSafeHavenChain,
  stampWardField as stampWard,
  stepSeaFogDiffusion as stepSeaFog,
} from './fogField.ts';
import { generateIsland } from './islandGen.ts';
import { ReservationManager, TimeSlicedAStar } from './pathfinding.ts';
import {
  CHUNK_SIZE,
  DIRTY_FOG,
  DIRTY_NAV,
  DIRTY_TERRAIN,
  MOVE_COST_WALL_BREACH,
  TILE_FLAG_PATH,
  type GeneratedObstaclePlacement,
  type GeneratedShrinePlacement,
  type GeneratedWorldData,
  type IWorldState,
  type PathHandle,
  type WardEmitter,
  type WorldConfig,
  type WorldGrid,
} from './types.ts';

/**
 * Concrete headless WorldState implementing `IWorldState`.
 * Bundles SoA `WorldGrid`, Dual Fog fields, Dial's O(V+E) `FlowField`,
 * epoch-stamped `TimeSlicedAStar` with 256-LRU cache, and `ReservationManager`.
 */
export class WorldState implements IWorldState {
  readonly config: WorldConfig;
  readonly grid: WorldGrid;
  readonly cabinAnchor: TileCoord;
  readonly porchCoord: TileCoord;
  readonly initialShrines: readonly GeneratedShrinePlacement[];
  readonly initialObstacles: readonly GeneratedObstaclePlacement[];
  readonly starterPlots: readonly TileCoord[];
  readonly totalLandTiles: number;
  reclaimedLandTiles: number;

  readonly flowField: FlowField;
  readonly astar: TimeSlicedAStar;
  readonly reservations: ReservationManager;

  constructor(generated: GeneratedWorldData) {
    this.config = generated.config;
    this.grid = generated.grid;
    this.cabinAnchor = generated.cabinAnchor;
    this.porchCoord = generated.porchCoord;
    this.initialShrines = generated.shrines;
    this.initialObstacles = generated.initialObstacles;
    this.starterPlots = generated.starterPlots;
    this.totalLandTiles = generated.totalLandTiles;
    this.reclaimedLandTiles = computeReclaimedLandTiles(generated.grid);

    this.flowField = new FlowField(generated.grid.width, generated.grid.height);
    this.astar = new TimeSlicedAStar(generated.grid.width, generated.grid.height);
    this.reservations = new ReservationManager();
  }

  inBounds(tx: number, ty: number): boolean {
    return tx >= 0 && ty >= 0 && tx < this.grid.width && ty < this.grid.height;
  }

  tileIndex(tx: number, ty: number): number {
    return ty * this.grid.width + tx;
  }

  isWalkableTerrain(tx: number, ty: number): boolean {
    if (!this.inBounds(tx, ty)) return false;
    return isWalkableTerrainId(this.grid.terrainId[ty * this.grid.width + tx]);
  }

  markChunkDirty(tx: number, ty: number, flags: number): void {
    const { width, height, chunksX, chunksY, chunkDirty } = this.grid;
    if (tx < 0 || ty < 0 || tx >= width || ty >= height) return;

    const chx = (tx / CHUNK_SIZE) | 0;
    const chy = (ty / CHUNK_SIZE) | 0;
    chunkDirty[chy * chunksX + chx] |= flags;

    // Dual-Grid & path/wall borders touch neighbor chunks on 16-tile edges
    if ((flags & DIRTY_TERRAIN) !== 0) {
      const localX = tx & (CHUNK_SIZE - 1);
      const localY = ty & (CHUNK_SIZE - 1);
      if (localX === 0 && chx > 0) {
        chunkDirty[chy * chunksX + (chx - 1)] |= DIRTY_TERRAIN;
      } else if (localX === CHUNK_SIZE - 1 && chx + 1 < chunksX) {
        chunkDirty[chy * chunksX + (chx + 1)] |= DIRTY_TERRAIN;
      }
      if (localY === 0 && chy > 0) {
        chunkDirty[(chy - 1) * chunksX + chx] |= DIRTY_TERRAIN;
      } else if (localY === CHUNK_SIZE - 1 && chy + 1 < chunksY) {
        chunkDirty[(chy + 1) * chunksX + chx] |= DIRTY_TERRAIN;
      }
    }

    if ((flags & DIRTY_NAV) !== 0) {
      this.grid.navVersion++;
    }
    if ((flags & DIRTY_FOG) !== 0) {
      this.grid.fogVersion++;
    }
  }

  setTileFlag(tx: number, ty: number, flag: number, value: boolean): void {
    if (!this.inBounds(tx, ty)) return;
    const idx = ty * this.grid.width + tx;
    const prev = this.grid.tileFlags[idx];
    const next = value ? prev | flag : prev & ~flag;
    if (next === prev) return;

    this.grid.tileFlags[idx] = next;
    if ((flag & TILE_FLAG_PATH) !== 0) {
      this.recomputePathWallMaskAround(tx, ty);
      this.markChunkDirty(tx, ty, DIRTY_TERRAIN | DIRTY_NAV);
    } else {
      this.markChunkDirty(tx, ty, DIRTY_TERRAIN);
    }
  }

  recomputePathWallMaskAround(tx: number, ty: number): void {
    recomputeMaskAround(this.grid, tx, ty);
    this.markChunkDirty(tx, ty, DIRTY_TERRAIN);
  }

  updateMoveCostAt(tx: number, ty: number, cost: number): void {
    if (!this.inBounds(tx, ty)) return;
    const idx = ty * this.grid.width + tx;
    const prevCost = this.grid.moveCost[idx];
    if (prevCost === cost) return;

    this.grid.moveCost[idx] = cost;
    if (prevCost === MOVE_COST_WALL_BREACH || cost === MOVE_COST_WALL_BREACH) {
      recomputeMaskAround(this.grid, tx, ty);
      this.markChunkDirty(tx, ty, DIRTY_TERRAIN | DIRTY_NAV);
    } else {
      this.markChunkDirty(tx, ty, DIRTY_NAV);
    }
  }

  stampWardField(emitters: readonly WardEmitter[]): void {
    stampWard(this.grid, emitters);
  }

  erodeIslandMiasma(dtSeconds: number): { newlyCleared: number; reclaimedPct: number } {
    const res = erodeMiasmaField(this.grid, this.totalLandTiles, dtSeconds);
    this.reclaimedLandTiles = res.reclaimedLandTiles;
    return {
      newlyCleared: res.newlyCleared,
      reclaimedPct: res.reclaimedPct,
    };
  }

  stepSeaFogDiffusion(
    dtFog: number,
    nightIntensity: number,
    windX: number,
    windY: number,
    isDaytime: boolean,
    peacefulOffshoreOnly: boolean,
  ): void {
    stepSeaFog(
      this.grid,
      dtFog,
      nightIntensity,
      windX,
      windY,
      isDaytime,
      peacefulOffshoreOnly,
    );
  }

  isWithinSafeHavenChain(tx: number, ty: number, maxChainTiles: number): boolean {
    return withinSafeHavenChain(this.grid, tx, ty, maxChainTiles);
  }

  findCoastalSpawnTiles(minSeaFog: number, maxWard: number, limit: number): number[] {
    return findSpawnTiles(this.grid, minSeaFog, maxWard, limit);
  }

  rebuildFlowField(goals: ReadonlyArray<{ idx: number; seedCost: number }>): void {
    this.flowField.rebuild(this.grid.moveCost, goals);
  }

  sampleFlow(wx: number, wy: number): { vx: number; vy: number; dist: number } {
    return this.flowField.sample(wx, wy);
  }

  requestPath(startTx: number, startTy: number, goalTx: number, goalTy: number): PathHandle {
    return this.astar.requestPath(this.grid, startTx, startTy, goalTx, goalTy);
  }

  stepPathfindingBudget(maxNodes: number): void {
    this.astar.stepBudget(this.grid, maxNodes);
  }

  reserveTarget(targetKey: number, ownerId: EntityId, ttlTicks: number): boolean {
    return this.reservations.reserve(targetKey, ownerId, ttlTicks);
  }

  releaseReservation(targetKey: number, ownerId: EntityId): void {
    this.reservations.release(targetKey, ownerId);
  }

  releaseAllReservationsFor(ownerId: EntityId): void {
    this.reservations.releaseAllFor(ownerId);
  }

  tickReservations(): void {
    this.reservations.tick();
  }
}

export function createWorldState(generated: GeneratedWorldData): WorldState {
  return new WorldState(generated);
}

export function createProceduralWorld(
  config: WorldConfig,
  content: ContentRegistries,
): WorldState {
  return new WorldState(generateIsland(config, content));
}
