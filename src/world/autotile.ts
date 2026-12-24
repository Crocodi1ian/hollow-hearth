import {
  MOVE_COST_WALL_BREACH,
  TerrainId,
  TILE_FLAG_PATH,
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

export function isLandTerrain(terrain: number): boolean {
  return terrain >= TerrainId.SHOALS_BEACH && terrain <= TerrainId.CLIFF_ROCK;
}

export function isWalkableTerrainId(terrain: number): boolean {
  return terrain >= TerrainId.SHOALS_BEACH && terrain <= TerrainId.BASALT_CRAG;
}

function sampleLandBit(grid: WorldGrid, tx: number, ty: number): boolean {
  if (tx < 0 || ty < 0 || tx >= grid.width || ty >= grid.height) return false;
  return isLandTerrain(grid.terrainId[ty * grid.width + tx]);
}

/**
 * Computes the full (width + 1) * (height + 1) Dual-Grid shoreline corner mask.
 * Dual vertex (vx, vy) sits at corner (vx, vy) spanning tile centers (vx-1,vy-1) .. (vx,vy):
 *   TL = (vx - 1, vy - 1) -> bit 0 (1)
 *   TR = (vx,     vy - 1) -> bit 1 (2)
 *   BL = (vx - 1, vy    ) -> bit 2 (4)
 *   BR = (vx,     vy    ) -> bit 3 (8)
 */
export function computeDualShoreMask(grid: WorldGrid): void {
  const { width, height, dualShoreMask } = grid;
  const dualW = width + 1;

  for (let vy = 0; vy <= height; vy++) {
    const rowOff = vy * dualW;
    for (let vx = 0; vx <= width; vx++) {
      let mask = 0;
      if (sampleLandBit(grid, vx - 1, vy - 1)) mask |= DUAL_TL;
      if (sampleLandBit(grid, vx, vy - 1)) mask |= DUAL_TR;
      if (sampleLandBit(grid, vx - 1, vy)) mask |= DUAL_BL;
      if (sampleLandBit(grid, vx, vy)) mask |= DUAL_BR;
      dualShoreMask[rowOff + vx] = mask;
    }
  }
}

/** Incrementally refreshes the 4 Dual-Grid corners touching tile (tx, ty). */
export function updateDualShoreMaskAround(grid: WorldGrid, tx: number, ty: number): void {
  const { width, height, dualShoreMask } = grid;
  const dualW = width + 1;
  const minVx = Math.max(0, tx);
  const maxVx = Math.min(width, tx + 1);
  const minVy = Math.max(0, ty);
  const maxVy = Math.min(height, ty + 1);

  for (let vy = minVy; vy <= maxVy; vy++) {
    const rowOff = vy * dualW;
    for (let vx = minVx; vx <= maxVx; vx++) {
      let mask = 0;
      if (sampleLandBit(grid, vx - 1, vy - 1)) mask |= DUAL_TL;
      if (sampleLandBit(grid, vx, vy - 1)) mask |= DUAL_TR;
      if (sampleLandBit(grid, vx - 1, vy)) mask |= DUAL_BL;
      if (sampleLandBit(grid, vx, vy)) mask |= DUAL_BR;
      dualShoreMask[rowOff + vx] = mask;
    }
  }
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
  const coords: readonly [number, number][] = [
    [tx, ty],
    [tx, ty - 1],
    [tx + 1, ty],
    [tx, ty + 1],
    [tx - 1, ty],
  ];
  for (let i = 0; i < coords.length; i++) {
    const cx = coords[i][0];
    const cy = coords[i][1];
    if (cx < 0 || cy < 0 || cx >= width || cy >= height) continue;
    pathWallMask[cy * width + cx] = computePathWallMaskAt(grid, cx, cy);
  }
}
