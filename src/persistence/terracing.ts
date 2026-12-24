import {
  DIRTY_NAV,
  DIRTY_TERRAIN,
  MOVE_COST_NORMAL,
  TerrainId,
  type IWorldState,
  type WorldGrid,
} from '../world/types.ts';
import type { SurfaceTerrainOverrideRecord } from './schema.ts';

export interface TerracingFootprint {
  readonly tx: number;
  readonly ty: number;
  readonly width?: number;
  readonly height?: number;
  readonly isCrop?: boolean;
}

export interface V4MigrationTerracingResult {
  readonly terracedTileCount: number;
  readonly flattenedFootprints: number;
}

const MAX_BUILD_SLOPE = 0.35;
const MAX_APRON_SLOPE = 0.38;
const MAX_APRON_ELEV_DELTA = 0.42;
const DEFAULT_TERRACE_ELEV = 2.2;

/**
 * Headless WeakMap tracking surface tiles terraced during v3->v4 migration so
 * subsequent HH4 saves serialize exact terrain overrides without mutating frozen SimState/WorldGrid types.
 */
const gridTerraceOverrides = new WeakMap<WorldGrid, Map<number, SurfaceTerrainOverrideRecord>>();

function getOrCreateOverrideMap(grid: WorldGrid): Map<number, SurfaceTerrainOverrideRecord> {
  let map = gridTerraceOverrides.get(grid);
  if (!map) {
    map = new Map<number, SurfaceTerrainOverrideRecord>();
    gridTerraceOverrides.set(grid, map);
  }
  return map;
}

function recordGridTileOverride(grid: WorldGrid, idx: number): void {
  const map = getOrCreateOverrideMap(grid);
  const elev100 = Math.max(-1000, Math.min(4000, Math.round(grid.elevation[idx] * 100)));
  const slope1000 = Math.max(0, Math.min(10000, Math.round(grid.slope[idx] * 1000)));
  map.set(idx, [idx, grid.terrainId[idx], elev100, slope1000]);
}

export function getRecordedTerraceOverrides(grid: WorldGrid): SurfaceTerrainOverrideRecord[] {
  const map = gridTerraceOverrides.get(grid);
  if (!map || map.size === 0) return [];
  return Array.from(map.values()).sort((a, b) => a[0] - b[0]);
}

export function applySurfaceTerrainOverrides(
  world: IWorldState,
  overrides: readonly SurfaceTerrainOverrideRecord[],
): void {
  if (overrides.length === 0) return;
  const { grid } = world;
  const tileCount = grid.width * grid.height;
  const map = getOrCreateOverrideMap(grid);

  for (const rec of overrides) {
    const [idx, terrainId, elevation100, slope1000] = rec;
    if (idx < 0 || idx >= tileCount) continue;
    grid.terrainId[idx] = terrainId;
    grid.elevation[idx] = elevation100 / 100;
    grid.slope[idx] = slope1000 / 1000;
    grid.waterDepth[idx] = 0;
    if (
      terrainId !== TerrainId.DEEP_OCEAN &&
      terrainId !== TerrainId.SHALLOW_WATER &&
      terrainId !== TerrainId.CLIFF_ROCK
    ) {
      grid.moveCost[idx] = MOVE_COST_NORMAL;
    }
    const tx = idx % grid.width;
    const ty = Math.floor(idx / grid.width);
    world.markChunkDirty(tx, ty, DIRTY_TERRAIN | DIRTY_NAV);
    map.set(idx, [idx, terrainId, elevation100, slope1000]);
  }
}

function isHazardousForMigration(world: IWorldState, tx: number, ty: number): boolean {
  if (!world.inBounds(tx, ty)) return true;
  const idx = world.tileIndex(tx, ty);
  const { grid } = world;
  const t = grid.terrainId[idx];
  if (
    t === TerrainId.DEEP_OCEAN ||
    t === TerrainId.SHALLOW_WATER ||
    t === TerrainId.CLIFF_ROCK ||
    t === TerrainId.FRESHWATER_STREAM ||
    t === TerrainId.FRESHWATER_POND
  ) {
    return true;
  }
  if (grid.waterDepth[idx] > 0) return true;
  if (grid.slope[idx] > MAX_BUILD_SLOPE) return true;
  if (grid.elevation[idx] < 0.45 || grid.elevation[idx] > 7.5) return true;
  if (grid.obstacleAt[idx] === 0 && !world.isWalkableTerrain(tx, ty)) return true;
  return false;
}

function computeTargetTerraceElevation(
  world: IWorldState,
  tx: number,
  ty: number,
  width: number,
  height: number,
): number {
  const { grid } = world;
  let sum = 0;
  let count = 0;

  for (let dy = -1; dy <= height; dy++) {
    for (let dx = -1; dx <= width; dx++) {
      const px = tx + dx;
      const py = ty + dy;
      if (!world.inBounds(px, py)) continue;
      const idx = world.tileIndex(px, py);
      const t = grid.terrainId[idx];
      const elev = grid.elevation[idx];
      if (
        t !== TerrainId.DEEP_OCEAN &&
        t !== TerrainId.SHALLOW_WATER &&
        t !== TerrainId.FRESHWATER_STREAM &&
        t !== TerrainId.FRESHWATER_POND &&
        grid.waterDepth[idx] === 0 &&
        elev >= 0.6 &&
        elev <= 6.5
      ) {
        sum += elev;
        count++;
      }
    }
  }

  if (count > 0) {
    return Math.round((sum / count) * 100) / 100;
  }

  // Fallback to Cabin plateau elevation clamped into cozy walkable highland band
  const cabinTx = Math.max(0, Math.min(grid.width - 1, world.cabinAnchor.tx + 1));
  const cabinTy = Math.max(0, Math.min(grid.height - 1, world.cabinAnchor.ty + 1));
  const cabinElev = grid.elevation[world.tileIndex(cabinTx, cabinTy)];
  if (Number.isFinite(cabinElev) && cabinElev >= 0.8 && cabinElev <= 6.0) {
    return Math.round(cabinElev * 100) / 100;
  }
  return DEFAULT_TERRACE_ELEV;
}

/**
 * Deterministic auto-terracing helper applied during Rev 3 -> Rev 4 migration (and safe reload).
 * Guarantees every migrated surface building and crop sits on flat, dry, walkable ground
 * (waterDepth = 0, slope <= 0.35, walkable terrain) with a smooth 1-tile access apron so
 * no migrated structure ever sinks into a freshwater stream, pond, ocean cove, or sheer cliff.
 */
export function applyV4MigrationTerracing(
  world: IWorldState,
  footprints: readonly TerracingFootprint[],
): V4MigrationTerracingResult {
  const { grid } = world;
  const modifiedTiles = new Set<number>();
  let flattenedFootprints = 0;

  for (const fp of footprints) {
    const bw = Math.max(1, fp.width ?? 1);
    const bh = Math.max(1, fp.height ?? 1);

    // Check if any tile in the footprint is hazardous or unevenly sloped across a multi-tile pad
    let needsTerracing = false;
    let minElev = Infinity;
    let maxElev = -Infinity;
    for (let dy = 0; dy < bh; dy++) {
      for (let dx = 0; dx < bw; dx++) {
        const px = fp.tx + dx;
        const py = fp.ty + dy;
        if (!world.inBounds(px, py)) continue;
        if (isHazardousForMigration(world, px, py)) {
          needsTerracing = true;
        }
        const e = grid.elevation[world.tileIndex(px, py)];
        if (e < minElev) minElev = e;
        if (e > maxElev) maxElev = e;
      }
    }
    if (bw * bh > 1 && maxElev - minElev > 0.25) {
      needsTerracing = true;
    }
    if (!needsTerracing) continue;

    flattenedFootprints++;
    const targetElev = computeTargetTerraceElevation(world, fp.tx, fp.ty, bw, bh);
    const padTerrain = fp.isCrop ? TerrainId.PUMPKIN_LOAM : TerrainId.PINE_MOSS;

    // 1. Flatten interior footprint pad
    for (let dy = 0; dy < bh; dy++) {
      for (let dx = 0; dx < bw; dx++) {
        const px = fp.tx + dx;
        const py = fp.ty + dy;
        if (!world.inBounds(px, py)) continue;
        const idx = world.tileIndex(px, py);
        const curTerrain = grid.terrainId[idx];
        const replaceTerrain =
          curTerrain === TerrainId.DEEP_OCEAN ||
          curTerrain === TerrainId.SHALLOW_WATER ||
          curTerrain === TerrainId.CLIFF_ROCK ||
          curTerrain === TerrainId.FRESHWATER_STREAM ||
          curTerrain === TerrainId.FRESHWATER_POND ||
          grid.waterDepth[idx] > 0;

        grid.elevation[idx] = targetElev;
        grid.slope[idx] = 0.04;
        grid.waterDepth[idx] = 0;
        if (replaceTerrain) {
          grid.terrainId[idx] = padTerrain;
        }
        if (grid.buildingAt[idx] === 0 && grid.obstacleAt[idx] === 0) {
          grid.moveCost[idx] = MOVE_COST_NORMAL;
        }
        world.markChunkDirty(px, py, DIRTY_TERRAIN | DIRTY_NAV);
        modifiedTiles.add(idx);
      }
    }

    // 2. Smooth 1-tile skirt apron around the pad so villagers & paths can always walk up cleanly
    for (let dy = -1; dy <= bh; dy++) {
      for (let dx = -1; dx <= bw; dx++) {
        if (dx >= 0 && dx < bw && dy >= 0 && dy < bh) continue;
        const px = fp.tx + dx;
        const py = fp.ty + dy;
        if (!world.inBounds(px, py)) continue;
        const idx = world.tileIndex(px, py);
        const t = grid.terrainId[idx];
        if (t === TerrainId.DEEP_OCEAN) continue;

        let changed = false;
        const diff = grid.elevation[idx] - targetElev;
        if (Math.abs(diff) > MAX_APRON_ELEV_DELTA) {
          grid.elevation[idx] =
            Math.round((targetElev + Math.sign(diff) * MAX_APRON_ELEV_DELTA) * 100) / 100;
          changed = true;
        }
        if (grid.slope[idx] > MAX_APRON_SLOPE) {
          grid.slope[idx] = MAX_APRON_SLOPE;
          changed = true;
        }
        if (t === TerrainId.CLIFF_ROCK) {
          grid.terrainId[idx] = TerrainId.SWITCHBACK_RAMP;
          grid.waterDepth[idx] = 0;
          if (grid.buildingAt[idx] === 0 && grid.obstacleAt[idx] === 0) {
            grid.moveCost[idx] = MOVE_COST_NORMAL;
          }
          changed = true;
        }
        if (changed) {
          world.markChunkDirty(px, py, DIRTY_TERRAIN | DIRTY_NAV);
          modifiedTiles.add(idx);
        }
      }
    }
  }

  for (const idx of modifiedTiles) {
    recordGridTileOverride(grid, idx);
  }
  if (modifiedTiles.size > 0) {
    grid.navVersion++;
  }

  return {
    terracedTileCount: modifiedTiles.size,
    flattenedFootprints,
  };
}
