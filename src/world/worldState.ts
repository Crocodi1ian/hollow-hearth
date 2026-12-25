import type { ContentRegistries } from '../content/registry.ts';
import type {
  EntityId,
  GrovePlantKind,
  TerraformToolId,
  TileCoord,
  WorldLayer,
} from '../core/types.ts';
import {
  isFreshwaterTerrainId,
  isTraversableCavernTile,
  isTraversableSurfaceTile,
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
import { computeFreshwaterNavMoveCost } from './hydrology.ts';
import { generateIsland } from './islandGen.ts';
import {
  ReservationManager,
  TimeSlicedAStar,
  type LayeredPathRequestOptions,
} from './pathfinding.ts';
import { applyTerraformBrushToWorld } from './terraform.ts';
import {
  allocateChemistryGrid,
  CHUNK_SIZE,
  DIRTY_CAVERN,
  DIRTY_FOG,
  DIRTY_NAV,
  DIRTY_TERRAIN,
  MOVE_COST_WALL_BREACH,
  TerrainId,
  TILE_FLAG_FERTILE_LOAM,
  TILE_FLAG_FROZEN_ICE,
  TILE_FLAG_PATH,
  type CavePortal,
  type CavernGrid,
  type ChemistryGrid,
  type FlowSample,
  type GeneratedObstaclePlacement,
  type GeneratedShrinePlacement,
  type GeneratedWorldData,
  type IWorldState,
  type PathHandle,
  type TerraformBrushResult,
  type WardEmitter,
  type WaterfallAnchor,
  type WorldConfig,
  type WorldGrid,
} from './types.ts';

/**
 * Deterministic baseline ChemistryGrid initialization from generated topography,
 * alluvial loam/biome/moisture fertility, cabin_hearth warmth & light, and waterfall acoustics.
 */
export function initializeBaselineChemistry(
  grid: WorldGrid,
  chemistry: ChemistryGrid,
  cabinAnchor: TileCoord,
  waterfalls: readonly WaterfallAnchor[],
): void {
  const { width, height, terrainId, tileFlags, moisture, flowAccum } = grid;
  const size = width * height;

  chemistry.heat.fill(0);
  chemistry.frost.fill(0);
  chemistry.ice.fill(0);
  chemistry.iceMask.fill(0);
  chemistry.fire.fill(0);
  chemistry.ash.fill(0);
  chemistry.aroma.fill(0);
  chemistry.light.fill(0);
  chemistry.sound.fill(0);
  chemistry.activeFireCount = 0;
  chemistry.frozenTileCount = 0;

  for (let i = 0; i < size; i++) {
    const t = terrainId[i];
    if (t <= TerrainId.SHALLOW_WATER) {
      chemistry.fertility[i] = 0;
      continue;
    }
    if (t === TerrainId.FRESHWATER_STREAM || t === TerrainId.FRESHWATER_POND) {
      chemistry.fertility[i] = 0.25;
      continue;
    }
    if (t === TerrainId.CLIFF_ROCK) {
      chemistry.fertility[i] = 0.25;
      continue;
    }

    let base = 0.65;
    switch (t) {
      case TerrainId.PUMPKIN_LOAM:
        base = 0.92;
        break;
      case TerrainId.ORCHARD_FLOOR:
        base = 0.8;
        break;
      case TerrainId.MARSH_BOG:
        base = 0.72;
        break;
      case TerrainId.PINE_MOSS:
        base = 0.68;
        break;
      case TerrainId.GRAVEYARD_TURF:
      case TerrainId.SWITCHBACK_RAMP:
        base = 0.6;
        break;
      case TerrainId.SHOALS_BEACH:
      case TerrainId.BASALT_CRAG:
        base = 0.5;
        break;
      default:
        base = 0.65;
        break;
    }

    const alluvialBoost = Math.min(0.18, Math.sqrt(flowAccum[i]) * 0.025);
    const moistureBoost = (moisture[i] - 0.35) * 0.22;
    let fert = base + alluvialBoost + moistureBoost;
    if ((tileFlags[i] & TILE_FLAG_FERTILE_LOAM) !== 0 && fert < 0.9) {
      fert = 0.9;
    }
    chemistry.fertility[i] = fert < 0.45 ? 0.45 : fert > 1.25 ? 1.25 : fert;
  }

  // Cabin Hearth baseline warmth (r = 8) and light (r = 9) halo
  const cx = cabinAnchor.tx + 1.5;
  const cy = cabinAnchor.ty + 1.5;
  const heatR = 8;
  const lightR = 9;
  const minX = Math.max(0, Math.floor(cx - lightR));
  const maxX = Math.min(width - 1, Math.ceil(cx + lightR));
  const minY = Math.max(0, Math.floor(cy - lightR));
  const maxY = Math.min(height - 1, Math.ceil(cy + lightR));

  for (let y = minY; y <= maxY; y++) {
    const dy = y + 0.5 - cy;
    const rowOff = y * width;
    for (let x = minX; x <= maxX; x++) {
      const dx = x + 0.5 - cx;
      const d = Math.hypot(dx, dy);
      const idx = rowOff + x;
      if (d < heatR) {
        const u = 1 - d / heatR;
        chemistry.heat[idx] = Math.min(1, u * Math.sqrt(u) * 0.95);
      }
      if (d < lightR) {
        const u = 1 - d / lightR;
        chemistry.light[idx] = Math.min(1, u * Math.pow(u, 0.4) * 0.95);
      }
    }
  }

  // Waterfall acoustic scenic halo (r = 5)
  const soundR = 5;
  for (let w = 0; w < waterfalls.length; w++) {
    const wf = waterfalls[w];
    const wMinX = Math.max(0, wf.tx - soundR);
    const wMaxX = Math.min(width - 1, wf.tx + soundR);
    const wMinY = Math.max(0, wf.ty - soundR);
    const wMaxY = Math.min(height - 1, wf.ty + soundR);
    for (let y = wMinY; y <= wMaxY; y++) {
      const dy = y - wf.ty;
      const rowOff = y * width;
      for (let x = wMinX; x <= wMaxX; x++) {
        const dx = x - wf.tx;
        const d = Math.hypot(dx, dy);
        if (d < soundR) {
          const s = (1 - d / soundR) * 0.65;
          const idx = rowOff + x;
          if (s > chemistry.sound[idx]) {
            chemistry.sound[idx] = s;
          }
        }
      }
    }
  }

  chemistry.chemistryVersion = 1;
}

/**
 * Concrete headless Rev 5.0 WorldState implementing `IWorldState`.
 * Bundles Surface `WorldGrid`, Stacked Subterranean `CavernGrid`, `ChemistryGrid`,
 * real-time incremental terraforming, frozen Ice-Bridge walkability, `CavePortal`s,
 * `WaterfallAnchor`s, split-version Dual Fog fields, zero-allocation `FlowField.sampleInto`,
 * portal-aware layered `TimeSlicedAStar`, and `ReservationManager`.
 */
export class WorldState implements IWorldState {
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
  flowDirty = false;

  readonly flowField: FlowField;
  readonly astar: TimeSlicedAStar;
  readonly reservations: ReservationManager;

  constructor(generated: GeneratedWorldData) {
    this.config = generated.config;
    this.grid = generated.grid;
    this.cavern = generated.cavern;
    this.grid.terrainVersion = this.grid.terrainVersion || 1;
    this.grid.waterVersion = this.grid.waterVersion || 1;

    this.portals = generated.portals;
    this.waterfalls = generated.waterfalls;
    this.cabinAnchor = generated.cabinAnchor;
    this.porchCoord = generated.porchCoord;
    this.initialShrines = generated.shrines;
    this.initialObstacles = generated.initialObstacles;
    this.starterPlots = generated.starterPlots;
    this.totalLandTiles = generated.totalLandTiles;
    this.reclaimedLandTiles = computeReclaimedLandTiles(generated.grid);

    this.chemistry = allocateChemistryGrid(generated.grid.width, generated.grid.height);
    initializeBaselineChemistry(this.grid, this.chemistry, this.cabinAnchor, this.waterfalls);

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
    return this.isWalkableOnLayer(tx, ty, 0);
  }

  isWalkableOnLayer(tx: number, ty: number, layer: WorldLayer): boolean {
    if (!this.inBounds(tx, ty)) return false;
    const idx = ty * this.grid.width + tx;
    if (layer === 1) {
      return isTraversableCavernTile(this.cavern, idx);
    }
    return isTraversableSurfaceTile(this.grid, idx, this.chemistry);
  }

  /**
   * Continuous bilinear heightfield interpolation in world meters at `(wx, wy)` on Surface (`0`)
   * or Subterranean Cavern floor (`1`). Zero heap allocations.
   */
  sampleElevation(wx: number, wy: number, layer: WorldLayer = 0): number {
    const { width, height } = this.grid;
    const arr = layer === 1 ? this.cavern.floorY : this.grid.elevation;

    let fx = wx - 0.5;
    let fy = wy - 0.5;
    const maxX = width - 1;
    const maxY = height - 1;
    if (fx < 0) fx = 0;
    else if (fx > maxX) fx = maxX;
    if (fy < 0) fy = 0;
    else if (fy > maxY) fy = maxY;

    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const x1 = x0 < maxX ? x0 + 1 : maxX;
    const y1 = y0 < maxY ? y0 + 1 : maxY;
    const u = fx - x0;
    const v = fy - y0;

    const row0 = y0 * width;
    const row1 = y1 * width;
    const h0 = arr[row0 + x0] * (1 - u) + arr[row0 + x1] * u;
    const h1 = arr[row1 + x0] * (1 - u) + arr[row1 + x1] * u;
    return h0 * (1 - v) + h1 * v;
  }

  markChunkDirty(tx: number, ty: number, flags: number): void {
    const { width, height, chunksX, chunksY, chunkDirty } = this.grid;
    if (tx < 0 || ty < 0 || tx >= width || ty >= height) return;

    const chx = (tx / CHUNK_SIZE) | 0;
    const chy = (ty / CHUNK_SIZE) | 0;
    chunkDirty[chy * chunksX + chx] |= flags;

    // Terrain vertices & path/wall borders touch neighbor chunks on 16-tile boundaries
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
      this.grid.seaFogVersion++;
    }
    if ((flags & DIRTY_CAVERN) !== 0) {
      this.markCavernDirty(tx, ty);
    }
  }

  markCavernDirty(tx: number, ty: number): void {
    const { width, height, chunksX, chunksY, chunkDirty } = this.cavern;
    if (tx < 0 || ty < 0 || tx >= width || ty >= height) return;

    const chx = (tx / CHUNK_SIZE) | 0;
    const chy = (ty / CHUNK_SIZE) | 0;
    chunkDirty[chy * chunksX + chx] |= DIRTY_CAVERN;

    const localX = tx & (CHUNK_SIZE - 1);
    const localY = ty & (CHUNK_SIZE - 1);
    if (localX === 0 && chx > 0) {
      chunkDirty[chy * chunksX + (chx - 1)] |= DIRTY_CAVERN;
    } else if (localX === CHUNK_SIZE - 1 && chx + 1 < chunksX) {
      chunkDirty[chy * chunksX + (chx + 1)] |= DIRTY_CAVERN;
    }
    if (localY === 0 && chy > 0) {
      chunkDirty[(chy - 1) * chunksX + chx] |= DIRTY_CAVERN;
    } else if (localY === CHUNK_SIZE - 1 && chy + 1 < chunksY) {
      chunkDirty[(chy + 1) * chunksX + chx] |= DIRTY_CAVERN;
    }

    this.cavern.cavernVersion++;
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
      this.flowDirty = true;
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
    this.flowDirty = true;
    if (prevCost === MOVE_COST_WALL_BREACH || cost === MOVE_COST_WALL_BREACH) {
      recomputeMaskAround(this.grid, tx, ty);
      this.markChunkDirty(tx, ty, DIRTY_TERRAIN | DIRTY_NAV);
    } else {
      this.markChunkDirty(tx, ty, DIRTY_NAV);
    }
  }

  updateMoveCostOnLayer(tx: number, ty: number, layer: WorldLayer, cost: number): void {
    if (layer === 0) {
      this.updateMoveCostAt(tx, ty, cost);
      return;
    }
    if (!this.inBounds(tx, ty)) return;
    const idx = ty * this.cavern.width + tx;
    if (this.cavern.moveCost[idx] === cost) return;

    this.cavern.moveCost[idx] = cost;
    this.markCavernDirty(tx, ty);
    this.grid.navVersion++;
  }

  /**
   * Real-time incremental terraforming brush (`raise_hill`, `lower_basin`, `soften_terrace`,
   * `sculpt_water`, `plant_grove`) with hard landmark/building/moat guardrails.
   */
  applyTerraformBrush(
    tool: TerraformToolId,
    tx: number,
    ty: number,
    groveKind?: GrovePlantKind,
  ): TerraformBrushResult {
    const res = applyTerraformBrushToWorld(this, tool, tx, ty, groveKind);
    if (res.ok) {
      this.flowDirty = true;
    }
    return res;
  }

  /**
   * O(1) navigation sync for a single surface tile after `chemistry.iceMask[idx]` changes.
   * Restores exact underlying stream/pond `moveCost` on thaw (preserving `timber_bridge` /
   * `stone_stepping_ford`) or grants `MOVE_COST_NORMAL` (2) when frozen solid.
   */
  refreshTileNavForChemistry(idx: number): boolean {
    const { width, height } = this.grid;
    if (idx < 0 || idx >= width * height) return false;
    const targetCost = computeFreshwaterNavMoveCost(this.grid, idx, this.chemistry);
    if (this.grid.moveCost[idx] === targetCost) {
      return false;
    }
    this.grid.moveCost[idx] = targetCost;
    const tx = idx % width;
    const ty = (idx / width) | 0;
    this.markChunkDirty(tx, ty, DIRTY_NAV);
    this.flowDirty = true;
    return true;
  }

  /**
   * O(1) helper toggling frozen Ice-Bridge walkability on a freshwater stream/pond tile,
   * maintaining `chemistry.iceMask`, `chemistry.frozenTileCount`, `chemistry.chemistryVersion`,
   * `grid.moveCost`, `grid.navVersion`, and `flowDirty` cleanly (respecting bridges & stepping fords).
   */
  updateIceWalkability(tx: number, ty: number, frozen: boolean): boolean {
    if (!this.inBounds(tx, ty)) return false;
    const idx = ty * this.grid.width + tx;
    if (!isFreshwaterTerrainId(this.grid.terrainId[idx])) return false;

    const wasFrozen = (this.chemistry.iceMask[idx] & TILE_FLAG_FROZEN_ICE) !== 0;

    if (frozen) {
      // Bridges (`timber_bridge`) and stepping stones (`stone_stepping_ford`) stay bridges
      if (
        this.grid.buildingAt[idx] !== 0 ||
        (this.grid.tileFlags[idx] & TILE_FLAG_PATH) !== 0
      ) {
        return this.refreshTileNavForChemistry(idx);
      }
      if (!wasFrozen) {
        this.chemistry.iceMask[idx] |= TILE_FLAG_FROZEN_ICE;
        this.chemistry.frozenTileCount++;
        this.chemistry.chemistryVersion++;
      }
      const navChanged = this.refreshTileNavForChemistry(idx);
      if (!wasFrozen && !navChanged) {
        this.markChunkDirty(tx, ty, DIRTY_NAV);
        this.flowDirty = true;
      }
      return !wasFrozen || navChanged;
    }

    // Thaw path
    if (wasFrozen) {
      this.chemistry.iceMask[idx] &= ~TILE_FLAG_FROZEN_ICE;
      if (this.chemistry.frozenTileCount > 0) {
        this.chemistry.frozenTileCount--;
      }
      this.chemistry.chemistryVersion++;
    }
    const navChanged = this.refreshTileNavForChemistry(idx);
    if (wasFrozen && !navChanged) {
      this.markChunkDirty(tx, ty, DIRTY_NAV);
      this.flowDirty = true;
    }
    return wasFrozen || navChanged;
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
    this.flowDirty = false;
  }

  sampleFlowInto(wx: number, wy: number, out: FlowSample): void {
    this.flowField.sampleInto(wx, wy, out);
  }

  sampleFlow(wx: number, wy: number): FlowSample {
    return this.flowField.sample(wx, wy);
  }

  requestPath(
    startTx: number,
    startTy: number,
    goalTx: number,
    goalTy: number,
    startLayer?: WorldLayer,
    goalLayer?: WorldLayer,
    options?: LayeredPathRequestOptions,
  ): PathHandle {
    return this.astar.requestPath(
      this.grid,
      startTx,
      startTy,
      goalTx,
      goalTy,
      startLayer,
      goalLayer,
      this.cavern,
      this.portals,
      options,
      this.chemistry,
    );
  }

  stepPathfindingBudget(maxNodes: number): void {
    this.astar.stepBudget(this.grid, maxNodes, this.cavern, this.chemistry);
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
