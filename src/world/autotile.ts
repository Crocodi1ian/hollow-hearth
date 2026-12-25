import {
  MOVE_COST_IMPASSABLE,
  MOVE_COST_WALL_BREACH,
  TerrainId,
  TILE_FLAG_FROZEN_ICE,
  TILE_FLAG_PATH,
  type CavernGrid,
  type ChemistryGrid,
  type WorldGrid,
} from './types.ts';

// Dual-Grid 4-bit corner bitmask flags (16 tile states)
export const DUAL_TL = 1 << 0;
export const DUAL_TR = 1 << 1;
export const DUAL_BL = 1 << 2;
export const DUAL_BR = 1 << 3;

// Cardinal 4-bit path bitmask flags (low nibble of pathWallMask)
export const PATH_N = 1 << 0;
export const PATH_E = 1 << 1;
export const PATH_S = 1 << 2;
export const PATH_W = 1 << 3;

// Cardinal 4-bit wall bitmask flags (high nibble of pathWallMask)
export const WALL_N = 1 << 4;
export const WALL_E = 1 << 5;
export const WALL_S = 1 << 6;
export const WALL_W = 1 << 7;

/** True for all non-ocean island landmass tiles (including streams, ponds, cliffs, and switchbacks). */
export function isLandTerrain(terrain: number): boolean {
  return terrain >= TerrainId.SHOALS_BEACH && terrain <= TerrainId.SWITCHBACK_RAMP;
}

/** True for dry walkable ground terrain IDs (beaches, meadows, woods, crags, and carved switchback ramps). */
export function isWalkableTerrainId(terrain: number): boolean {
  return (
    (terrain >= TerrainId.SHOALS_BEACH && terrain <= TerrainId.BASALT_CRAG) ||
    terrain === TerrainId.SWITCHBACK_RAMP
  );
}

/** True for freshwater streams and meadow ponds on the island. */
export function isFreshwaterTerrainId(terrain: number): boolean {
  return terrain === TerrainId.FRESHWATER_STREAM || terrain === TerrainId.FRESHWATER_POND;
}

/** True for any ocean or freshwater tile. */
export function isWaterTerrainId(terrain: number): boolean {
  return (
    terrain === TerrainId.DEEP_OCEAN ||
    terrain === TerrainId.SHALLOW_WATER ||
    terrain === TerrainId.FRESHWATER_STREAM ||
    terrain === TerrainId.FRESHWATER_POND
  );
}

/** True when a tile currently carries the walkable frozen-ice hysteresis flag on ChemistryGrid. */
export function isTileFrozenIce(chemistry: ChemistryGrid | undefined, idx: number): boolean {
  return chemistry !== undefined && (chemistry.iceMask[idx] & TILE_FLAG_FROZEN_ICE) !== 0;
}

/**
 * Full surface tile walkability check taking slope/cliffs, shallow fords, timber bridges,
 * stone stepping fords, and frozen freshwater Ice Bridges (`chemistry.iceMask & TILE_FLAG_FROZEN_ICE`)
 * into account. Ocean and sheer cliffs are never traversable; streams/ponds are traversable when
 * shallow ford, bridged, or frozen solid.
 */
export function isTraversableSurfaceTile(
  grid: WorldGrid,
  idx: number,
  chemistry?: ChemistryGrid,
): boolean {
  const t = grid.terrainId[idx];
  if (t <= TerrainId.SHALLOW_WATER || t === TerrainId.CLIFF_ROCK) return false;
  if (isFreshwaterTerrainId(t) && isTileFrozenIce(chemistry, idx)) {
    return true;
  }
  return grid.moveCost[idx] < MOVE_COST_IMPASSABLE;
}

/** Full cavern tile walkability check (carved open rock and finite moveCost). */
export function isTraversableCavernTile(cavern: CavernGrid, idx: number): boolean {
  return cavern.solid[idx] === 0 && cavern.moveCost[idx] < MOVE_COST_IMPASSABLE;
}

/** Computes a generic Dual-Grid 16-tile mask for any binary tile predicate. */
export function computeDualMaskForPredicate(
  width: number,
  height: number,
  predicate: (tx: number, ty: number) => boolean,
  outMask?: Uint8Array,
): Uint8Array {
  const dualW = width + 1;
  const result = outMask ?? new Uint8Array(dualW * (height + 1));

  const check = (tx: number, ty: number): boolean =>
    tx >= 0 && ty >= 0 && tx < width && ty < height && predicate(tx, ty);

  for (let vy = 0; vy <= height; vy++) {
    const rowOff = vy * dualW;
    for (let vx = 0; vx <= width; vx++) {
      let mask = 0;
      if (check(vx - 1, vy - 1)) mask |= DUAL_TL;
      if (check(vx, vy - 1)) mask |= DUAL_TR;
      if (check(vx - 1, vy)) mask |= DUAL_BL;
      if (check(vx, vy)) mask |= DUAL_BR;
      result[rowOff + vx] = mask;
    }
  }
  return result;
}

function isPathAt(grid: WorldGrid, tx: number, ty: number): boolean {
  if (tx < 0 || ty < 0 || tx >= grid.width || ty >= grid.height) return false;
  return (grid.tileFlags[ty * grid.width + tx] & TILE_FLAG_PATH) !== 0;
}

function isWallAt(grid: WorldGrid, tx: number, ty: number): boolean {
  if (tx < 0 || ty < 0 || tx >= grid.width || ty >= grid.height) return false;
  return grid.moveCost[ty * grid.width + tx] === MOVE_COST_WALL_BREACH;
}

export function computePathWallMaskAt(grid: WorldGrid, tx: number, ty: number): number {
  let mask = 0;
  if (isPathAt(grid, tx, ty - 1)) mask |= PATH_N;
  if (isPathAt(grid, tx + 1, ty)) mask |= PATH_E;
  if (isPathAt(grid, tx, ty + 1)) mask |= PATH_S;
  if (isPathAt(grid, tx - 1, ty)) mask |= PATH_W;

  if (isWallAt(grid, tx, ty - 1)) mask |= WALL_N;
  if (isWallAt(grid, tx + 1, ty)) mask |= WALL_E;
  if (isWallAt(grid, tx, ty + 1)) mask |= WALL_S;
  if (isWallAt(grid, tx - 1, ty)) mask |= WALL_W;
  return mask;
}

/** Recomputes packed 4-bit cardinal path (low nibble) + wall (high nibble) masks across the grid. */
export function computeAllPathWallMasks(grid: WorldGrid): void {
  const { width, height, pathWallMask } = grid;
  for (let ty = 0; ty < height; ty++) {
    const rowOff = ty * width;
    for (let tx = 0; tx < width; tx++) {
      pathWallMask[rowOff + tx] = computePathWallMaskAt(grid, tx, ty);
    }
  }
}

/** Updates pathWallMask for tile (tx, ty) and its 4 cardinal neighbors. */
export function recomputePathWallMaskAround(grid: WorldGrid, tx: number, ty: number): void {
  const { width, height, pathWallMask } = grid;
  if (tx >= 0 && ty >= 0 && tx < width && ty < height) {
    pathWallMask[ty * width + tx] = computePathWallMaskAt(grid, tx, ty);
  }
  if (ty > 0 && tx >= 0 && tx < width) {
    pathWallMask[(ty - 1) * width + tx] = computePathWallMaskAt(grid, tx, ty - 1);
  }
  if (tx + 1 < width && ty >= 0 && ty < height) {
    pathWallMask[ty * width + (tx + 1)] = computePathWallMaskAt(grid, tx + 1, ty);
  }
  if (ty + 1 < height && tx >= 0 && tx < width) {
    pathWallMask[(ty + 1) * width + tx] = computePathWallMaskAt(grid, tx, ty + 1);
  }
  if (tx > 0 && ty >= 0 && ty < height) {
    pathWallMask[ty * width + (tx - 1)] = computePathWallMaskAt(grid, tx - 1, ty);
  }
}
