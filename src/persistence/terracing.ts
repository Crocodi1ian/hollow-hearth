import {
  DIRTY_NAV,
  DIRTY_TERRAIN,
  MOVE_COST_BOG,
  MOVE_COST_IMPASSABLE,
  MOVE_COST_NORMAL,
  MOVE_COST_ROUGH,
  MOVE_COST_SHALLOW_FORD,
  TerrainId,
  type IWorldState,
  type WorldGrid,
} from '../world/types.ts';
import type { SurfaceTerrainOverrideRecord, TerraformDeltaRecord } from './schema.ts';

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
 * Headless WeakMaps tracking surface tiles terraced during legacy migration OR sculpted by
 * Rev 5.0 live terraforming brushes so subsequent HH5 saves preserve exact height, slope,
 * water depth, terrainId, and canopyDensity without mutating frozen WorldGrid contracts.
 */
const gridTerraceOverrides = new WeakMap<WorldGrid, Map<number, SurfaceTerrainOverrideRecord>>();
const gridTerraformDeltas = new WeakMap<WorldGrid, Map<number, TerraformDeltaRecord>>();

function getOrCreateOverrideMap(grid: WorldGrid): Map<number, SurfaceTerrainOverrideRecord> {
  let map = gridTerraceOverrides.get(grid);
  if (!map) {
    map = new Map<number, SurfaceTerrainOverrideRecord>();
    gridTerraceOverrides.set(grid, map);
  }
  return map;
}

function getOrCreateTerraformMap(grid: WorldGrid): Map<number, TerraformDeltaRecord> {
  let map = gridTerraformDeltas.get(grid);
  if (!map) {
    map = new Map<number, TerraformDeltaRecord>();
    gridTerraformDeltas.set(grid, map);
  }
  return map;
}

function quantizeElevation100(elev: number): number {
  return Math.max(-1000, Math.min(4000, Math.round(elev * 100)));
}

function quantizeSlope1000(slope: number): number {
  return Math.max(0, Math.min(10000, Math.round(slope * 1000)));
}

function quantizeWaterDepth100(depth: number): number {
  return Math.max(0, Math.min(500, Math.round(depth * 100)));
}

function clampCanopyByte(canopy: number): number {
  return Math.max(0, Math.min(255, Math.round(canopy)));
}

function terrainNativeMoveCostForDelta(terrain: number, waterDepth: number): number {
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

function makeTerraformDeltaRecord(grid: WorldGrid, idx: number): TerraformDeltaRecord {
  return [
    idx,
    grid.terrainId[idx],
    quantizeElevation100(grid.elevation[idx]),
    quantizeSlope1000(grid.slope[idx]),
    quantizeWaterDepth100(grid.waterDepth[idx]),
    clampCanopyByte(grid.canopyDensity[idx]),
  ];
}

function recordGridTileOverride(grid: WorldGrid, idx: number): void {
  const map = getOrCreateOverrideMap(grid);
  const elev100 = quantizeElevation100(grid.elevation[idx]);
  const slope1000 = quantizeSlope1000(grid.slope[idx]);
  map.set(idx, [idx, grid.terrainId[idx], elev100, slope1000]);
  getOrCreateTerraformMap(grid).set(idx, makeTerraformDeltaRecord(grid, idx));
}

export function recordTerraformDelta(grid: WorldGrid, idx: number): void {
  if (idx < 0 || idx >= grid.width * grid.height) return;
  getOrCreateTerraformMap(grid).set(idx, makeTerraformDeltaRecord(grid, idx));
}

export function recordTerraformRegion(
  grid: WorldGrid,
  minTx: number,
  maxTx: number,
  minTy: number,
  maxTy: number,
): void {
  const x0 = Math.max(0, Math.floor(minTx));
  const x1 = Math.min(grid.width - 1, Math.floor(maxTx));
  const y0 = Math.max(0, Math.floor(minTy));
  const y1 = Math.min(grid.height - 1, Math.floor(maxTy));
  const map = getOrCreateTerraformMap(grid);
  for (let ty = y0; ty <= y1; ty++) {
    const rowOff = ty * grid.width;
    for (let tx = x0; tx <= x1; tx++) {
      const idx = rowOff + tx;
      map.set(idx, makeTerraformDeltaRecord(grid, idx));
    }
  }
}

export function getRecordedTerraceOverrides(grid: WorldGrid): SurfaceTerrainOverrideRecord[] {
  const map = gridTerraceOverrides.get(grid);
  if (!map || map.size === 0) return [];
  return Array.from(map.values()).sort((a, b) => a[0] - b[0]);
}

export function getRecordedTerraformDeltas(grid: WorldGrid): TerraformDeltaRecord[] {
  const tfMap = gridTerraformDeltas.get(grid);
  const ovMap = gridTerraceOverrides.get(grid);
  if ((!tfMap || tfMap.size === 0) && (!ovMap || ovMap.size === 0)) return [];

  const merged = new Map<number, TerraformDeltaRecord>();
  if (ovMap) {
    for (const [idx, rec] of ovMap.entries()) {
      merged.set(idx, [
        rec[0],
        rec[1],
        rec[2],
        rec[3],
        quantizeWaterDepth100(grid.waterDepth[idx]),
        clampCanopyByte(grid.canopyDensity[idx]),
      ]);
    }
  }
  if (tfMap) {
    for (const [idx, rec] of tfMap.entries()) {
      merged.set(idx, rec);
    }
  }
  return Array.from(merged.values()).sort((a, b) => a[0] - b[0]);
}

/**
 * Diffs a live `WorldGrid` against a freshly generated deterministic baseline grid
 * to extract compact sparse Rev 5.0 `TerraformDeltaRecord`s for every sculpted tile.
 */
export function collectTerraformDeltasAgainstBaseline(
  grid: WorldGrid,
  baseline: WorldGrid,
): TerraformDeltaRecord[] {
  const tileCount = grid.width * grid.height;
  if (baseline.width !== grid.width || baseline.height !== grid.height) {
    return getRecordedTerraformDeltas(grid);
  }

  const deltas = new Map<number, TerraformDeltaRecord>();
  for (const rec of getRecordedTerraformDeltas(grid)) {
    deltas.set(rec[0], rec);
  }

  for (let i = 0; i < tileCount; i++) {
    const curElev100 = quantizeElevation100(grid.elevation[i]);
    const baseElev100 = quantizeElevation100(baseline.elevation[i]);
    const curSlope1000 = quantizeSlope1000(grid.slope[i]);
    const baseSlope1000 = quantizeSlope1000(baseline.slope[i]);
    const curWater100 = quantizeWaterDepth100(grid.waterDepth[i]);
    const baseWater100 = quantizeWaterDepth100(baseline.waterDepth[i]);
    const curTerrain = grid.terrainId[i];
    const baseTerrain = baseline.terrainId[i];
    const curCanopy = grid.canopyDensity[i];
    const baseCanopy = baseline.canopyDensity[i];

    if (
      curTerrain !== baseTerrain ||
      curElev100 !== baseElev100 ||
      curSlope1000 !== baseSlope1000 ||
      curWater100 !== baseWater100 ||
      curCanopy !== baseCanopy
    ) {
      deltas.set(i, [i, curTerrain, curElev100, curSlope1000, curWater100, curCanopy]);
    }
  }

  if (deltas.size === 0) return [];
  return Array.from(deltas.values()).sort((a, b) => a[0] - b[0]);
}

/**
 * Reapplies sparse Rev 5.0 `terraformDeltas` cleanly onto a regenerated island,
 * restoring sculpted hills, basins, terraces, ponds/streams, and planted grove canopies.
 */
export function applyTerraformDeltas(
  world: IWorldState,
  deltas: readonly TerraformDeltaRecord[],
): void {
  if (deltas.length === 0) return;
  const { grid } = world;
  const tileCount = grid.width * grid.height;
  const map = getOrCreateTerraformMap(grid);
  let waterTouched = false;

  for (const rec of deltas) {
    const [idx, terrainId, elevation100, slope1000, waterDepth100, canopyDensity] = rec;
    if (idx < 0 || idx >= tileCount) continue;

    const prevTerrain = grid.terrainId[idx];
    const prevWater = grid.waterDepth[idx];
    const nextWater = waterDepth100 / 100;

    if (
      prevWater > 0 ||
      nextWater > 0 ||
      prevTerrain === TerrainId.FRESHWATER_STREAM ||
      prevTerrain === TerrainId.FRESHWATER_POND ||
      terrainId === TerrainId.FRESHWATER_STREAM ||
      terrainId === TerrainId.FRESHWATER_POND
    ) {
      waterTouched = true;
    }

    grid.terrainId[idx] = terrainId;
    grid.elevation[idx] = elevation100 / 100;
    grid.slope[idx] = slope1000 / 1000;
    grid.waterDepth[idx] = nextWater;
    grid.canopyDensity[idx] = canopyDensity;
    grid.moveCost[idx] = terrainNativeMoveCostForDelta(terrainId, nextWater);

    const tx = idx % grid.width;
    const ty = Math.floor(idx / grid.width);
    world.markChunkDirty(tx, ty, DIRTY_TERRAIN | DIRTY_NAV);
    map.set(idx, [idx, terrainId, elevation100, slope1000, waterDepth100, canopyDensity]);
  }

  grid.terrainVersion++;
  grid.navVersion++;
  if (waterTouched) {
    grid.waterVersion++;
  }
}

export function applySurfaceTerrainOverrides(
  world: IWorldState,
  overrides: readonly SurfaceTerrainOverrideRecord[],
): void {
  if (overrides.length === 0) return;
  const { grid } = world;
  const tileCount = grid.width * grid.height;
  const map = getOrCreateOverrideMap(grid);
  const tfMap = getOrCreateTerraformMap(grid);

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
    tfMap.set(idx, [idx, terrainId, elevation100, slope1000, 0, grid.canopyDensity[idx]]);
  }
  grid.terrainVersion++;
  grid.navVersion++;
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

  const cabinTx = Math.max(0, Math.min(grid.width - 1, world.cabinAnchor.tx + 1));
  const cabinTy = Math.max(0, Math.min(grid.height - 1, world.cabinAnchor.ty + 1));
  const cabinElev = grid.elevation[world.tileIndex(cabinTx, cabinTy)];
  if (Number.isFinite(cabinElev) && cabinElev >= 0.8 && cabinElev <= 6.0) {
    return Math.round(cabinElev * 100) / 100;
  }
  return DEFAULT_TERRACE_ELEV;
}

/**
 * Deterministic auto-terracing helper applied during legacy migration (and safe reload).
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
    grid.terrainVersion++;
    grid.navVersion++;
  }

  return {
    terracedTileCount: modifiedTiles.size,
    flattenedFootprints,
  };
}
