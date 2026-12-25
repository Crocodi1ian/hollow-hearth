import type { ActionReason, GrovePlantKind, TerraformToolId, TileCoord } from '../core/types.ts';
import {
  isFreshwaterTerrainId,
  isWalkableTerrainId,
  isWaterTerrainId,
} from './autotile.ts';
import { CLIFF_SLOPE_THRESHOLD, moveCostForTerrain, terrainForBiome } from './biomes.ts';
import { computeFreshwaterNavMoveCost } from './hydrology.ts';
import {
  DIRTY_NAV,
  DIRTY_TERRAIN,
  MOVE_COST_IMPASSABLE,
  MOVE_COST_NORMAL,
  MOVE_COST_PATH,
  TerrainId,
  TILE_FLAG_FERTILE_LOAM,
  TILE_FLAG_FROZEN_ICE,
  TILE_FLAG_PATH,
  TILE_FLAG_TILLED,
  type CavePortal,
  type ChemistryGrid,
  type GeneratedShrinePlacement,
  type TerraformBrushResult,
  type WaterfallAnchor,
  type WorldGrid,
} from './types.ts';

export const TERRAFORM_MOAT_BORDER = 5;
export const TERRAFORM_MIN_INLAND_ELEV = 0.25;
export const TERRAFORM_MIN_WATER_BED_ELEV = 0.12;
export const TERRAFORM_MAX_ELEV = 13.5;
export const TERRAFORM_MAX_PINNED_STEP = 1.15;

export interface TerraformBrushContext {
  readonly grid: WorldGrid;
  readonly chemistry: ChemistryGrid;
  readonly cabinAnchor: TileCoord;
  readonly porchCoord: TileCoord;
  readonly portals: readonly CavePortal[];
  readonly waterfalls: readonly WaterfallAnchor[];
  readonly initialShrines: readonly GeneratedShrinePlacement[];
  markChunkDirty(tx: number, ty: number, flags: number): void;
}

// Module-level zero-GC scratch buffers for local terrace averaging (up to 13x13 patch)
const MAX_SCRATCH_SPAN = 13;
const SMOOTH_SCRATCH = new Float32Array(MAX_SCRATCH_SPAN * MAX_SCRATCH_SPAN);
const INITIAL_ELEV_SCRATCH = new Float32Array(MAX_SCRATCH_SPAN * MAX_SCRATCH_SPAN);

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function blockedResult(reason: ActionReason, tx: number, ty: number): TerraformBrushResult {
  return {
    ok: false,
    reason,
    changedTiles: 0,
    waterChanged: false,
    minTx: tx,
    maxTx: tx,
    minTy: ty,
    maxTy: ty,
  };
}

function isInOuterMoat(width: number, height: number, tx: number, ty: number): boolean {
  return (
    tx < TERRAFORM_MOAT_BORDER ||
    ty < TERRAFORM_MOAT_BORDER ||
    tx >= width - TERRAFORM_MOAT_BORDER ||
    ty >= height - TERRAFORM_MOAT_BORDER
  );
}

function isInCabinCoreOrHalo(ctx: TerraformBrushContext, tx: number, ty: number, pad: number): boolean {
  const { cabinAnchor, porchCoord } = ctx;
  if (
    tx >= cabinAnchor.tx - pad &&
    tx <= cabinAnchor.tx + 2 + pad &&
    ty >= cabinAnchor.ty - pad &&
    ty <= cabinAnchor.ty + 2 + pad
  ) {
    return true;
  }
  return Math.abs(tx - porchCoord.tx) <= pad && Math.abs(ty - porchCoord.ty) <= pad;
}

function isPortalOrExitTile(ctx: TerraformBrushContext, tx: number, ty: number, exitPad: number): boolean {
  const { grid, portals } = ctx;
  const idx = ty * grid.width + tx;
  if (grid.cavePortalAt[idx] !== 0) return true;
  for (let i = 0; i < portals.length; i++) {
    const p = portals[i];
    if (tx === p.surfaceTx && ty === p.surfaceTy) return true;
    if (Math.abs(tx - p.surfaceExitTx) <= exitPad && Math.abs(ty - p.surfaceExitTy) <= exitPad) {
      return true;
    }
  }
  return false;
}

function isSurfaceShrineTile(ctx: TerraformBrushContext, tx: number, ty: number, pad: number): boolean {
  const { grid, initialShrines } = ctx;
  const idx = ty * grid.width + tx;
  if (pad === 0 && grid.shrineAt[idx] !== 0) return true;
  if (pad > 0) {
    const minY = Math.max(0, ty - pad);
    const maxY = Math.min(grid.height - 1, ty + pad);
    const minX = Math.max(0, tx - pad);
    const maxX = Math.min(grid.width - 1, tx + pad);
    for (let y = minY; y <= maxY; y++) {
      const rowOff = y * grid.width;
      for (let x = minX; x <= maxX; x++) {
        if (grid.shrineAt[rowOff + x] !== 0) return true;
      }
    }
  }
  for (let i = 0; i < initialShrines.length; i++) {
    const sh = initialShrines[i];
    if ((sh.layer ?? 0) !== 0) continue;
    if (Math.abs(tx - sh.tx) <= pad && Math.abs(ty - sh.ty) <= pad) {
      return true;
    }
  }
  return false;
}

function isWaterfallTile(ctx: TerraformBrushContext, tx: number, ty: number): boolean {
  const { waterfalls } = ctx;
  for (let i = 0; i < waterfalls.length; i++) {
    const wf = waterfalls[i];
    if (wf.tx === tx && wf.ty === ty) return true;
  }
  return false;
}

/**
 * True when tile `(tx, ty)` is a hard-protected landmark or landmark approach halo
 * that must never be overwritten, flooded, or cliff-stranded by terraforming.
 */
function isProtectedLandmarkTile(
  ctx: TerraformBrushContext,
  tx: number,
  ty: number,
  shrinePad: number,
): boolean {
  return (
    isInCabinCoreOrHalo(ctx, tx, ty, 1) ||
    isPortalOrExitTile(ctx, tx, ty, 1) ||
    isSurfaceShrineTile(ctx, tx, ty, shrinePad) ||
    isWaterfallTile(ctx, tx, ty)
  );
}

/** True when a tile's elevation is pinned (cannot be altered by elevation/smoothing brushes). */
function isElevationPinnedTile(ctx: TerraformBrushContext, tx: number, ty: number): boolean {
  const { grid } = ctx;
  if (isInOuterMoat(grid.width, grid.height, tx, ty)) return true;
  const idx = ty * grid.width + tx;
  if (isWaterTerrainId(grid.terrainId[idx])) return true;
  if (grid.buildingAt[idx] !== 0 || grid.shrineAt[idx] !== 0 || grid.cavePortalAt[idx] !== 0) {
    return true;
  }
  return isProtectedLandmarkTile(ctx, tx, ty, 0);
}

/**
 * Recomputes central-difference `slope` within `[minX..maxX, minY..maxY]` (clamped to grid).
 * O(area) with zero allocations.
 */
export function recomputeLocalSlope(
  grid: WorldGrid,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
): void {
  const { width, height, elevation, slope } = grid;
  const wM1 = width - 1;
  const hM1 = height - 1;
  const x0 = Math.max(0, minX);
  const x1 = Math.min(wM1, maxX);
  const y0 = Math.max(0, minY);
  const y1 = Math.min(hM1, maxY);

  for (let y = y0; y <= y1; y++) {
    const rowOff = y * width;
    const rowUp = (y > 0 ? y - 1 : 0) * width;
    const rowDn = (y < hM1 ? y + 1 : hM1) * width;
    const dyScale = y > 0 && y < hM1 ? 0.5 : 1.0;

    for (let x = x0; x <= x1; x++) {
      const xL = x > 0 ? x - 1 : 0;
      const xR = x < wM1 ? x + 1 : wM1;
      const dxScale = x > 0 && x < wM1 ? 0.5 : 1.0;

      const gx = (elevation[rowOff + xR] - elevation[rowOff + xL]) * dxScale;
      const gy = (elevation[rowDn + x] - elevation[rowUp + x]) * dyScale;
      slope[rowOff + x] = Math.sqrt(gx * gx + gy * gy);
    }
  }
}

/**
 * Reclassifies dry terrain (`CLIFF_ROCK` vs biome terrain), `moveCost`, and `TILE_FLAG_FERTILE_LOAM`
 * locally inside `[minX..maxX, minY..maxY]` without disturbing ocean, freshwater, buildings, or ramps.
 */
function reclassifyLocalTerrainAndNav(
  ctx: TerraformBrushContext,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
): void {
  const { grid, chemistry } = ctx;
  const { width, height, elevation, slope, biomeIndex, terrainId, tileFlags, moveCost } = grid;
  const x0 = Math.max(TERRAFORM_MOAT_BORDER, minX);
  const x1 = Math.min(width - TERRAFORM_MOAT_BORDER - 1, maxX);
  const y0 = Math.max(TERRAFORM_MOAT_BORDER, minY);
  const y1 = Math.min(height - TERRAFORM_MOAT_BORDER - 1, maxY);

  for (let y = y0; y <= y1; y++) {
    const rowOff = y * width;
    for (let x = x0; x <= x1; x++) {
      const idx = rowOff + x;
      const curT = terrainId[idx];

      // Preserve ocean & freshwater (refreshing freshwater nav via chemistry-aware rule)
      if (curT <= TerrainId.SHALLOW_WATER) continue;
      if (isFreshwaterTerrainId(curT)) {
        moveCost[idx] = computeFreshwaterNavMoveCost(grid, idx, chemistry);
        continue;
      }

      // Preserve existing structures, landmarks & switchback ramps
      if (grid.buildingAt[idx] !== 0) continue;
      if (curT === TerrainId.SWITCHBACK_RAMP) {
        moveCost[idx] = (tileFlags[idx] & TILE_FLAG_PATH) !== 0 ? MOVE_COST_PATH : MOVE_COST_NORMAL;
        continue;
      }

      const sl = slope[idx];
      const protectedFlat = isProtectedLandmarkTile(ctx, x, y, 0);
      let nextT: number;
      if (!protectedFlat && sl > CLIFF_SLOPE_THRESHOLD) {
        nextT = TerrainId.CLIFF_ROCK;
      } else {
        nextT = terrainForBiome(biomeIndex[idx], elevation[idx]);
      }

      terrainId[idx] = nextT;
      if (nextT === TerrainId.PUMPKIN_LOAM) {
        tileFlags[idx] |= TILE_FLAG_FERTILE_LOAM;
      } else {
        tileFlags[idx] &= ~TILE_FLAG_FERTILE_LOAM;
      }

      if (nextT === TerrainId.CLIFF_ROCK) {
        moveCost[idx] = MOVE_COST_IMPASSABLE;
      } else if ((tileFlags[idx] & TILE_FLAG_PATH) !== 0) {
        moveCost[idx] = MOVE_COST_PATH;
      } else {
        moveCost[idx] = moveCostForTerrain(nextT, sl);
      }
    }
  }
}

/**
 * Clamps a proposed tile elevation so it never creates an illegal sheer step directly beside
 * a pinned building, cabin, shrine, or portal landing tile.
 */
function clampNearPinnedNeighbors(
  ctx: TerraformBrushContext,
  tx: number,
  ty: number,
  prevH: number,
  proposedH: number,
): number {
  const { grid } = ctx;
  const { width, elevation } = grid;
  let lo = TERRAFORM_MIN_INLAND_ELEV;
  let hi = TERRAFORM_MAX_ELEV;

  const checkNeighbor = (nx: number, ny: number): void => {
    if (!isElevationPinnedTile(ctx, nx, ny)) return;
    const nh = elevation[ny * width + nx];
    const origDiff = Math.abs(prevH - nh);
    const maxAllowed = Math.max(TERRAFORM_MAX_PINNED_STEP, origDiff + 0.05);
    const nLo = nh - maxAllowed;
    const nHi = nh + maxAllowed;
    if (nLo > lo) lo = nLo;
    if (nHi < hi) hi = nHi;
  };

  if (tx > 0) checkNeighbor(tx - 1, ty);
  if (tx + 1 < width) checkNeighbor(tx + 1, ty);
  if (ty > 0) checkNeighbor(tx, ty - 1);
  if (ty + 1 < grid.height) checkNeighbor(tx, ty + 1);

  return lo <= hi ? clamp(proposedH, lo, hi) : prevH;
}

function markRectChunksDirty(
  ctx: TerraformBrushContext,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  flags: number,
): void {
  const { width, height } = ctx.grid;
  const x0 = Math.max(0, minX);
  const x1 = Math.min(width - 1, maxX);
  const y0 = Math.max(0, minY);
  const y1 = Math.min(height - 1, maxY);

  // Mark every chunk touched + perimeter boundary tiles so chunk seam vertices always sync cleanly
  for (let y = y0; y <= y1; y++) {
    ctx.markChunkDirty(x0, y, flags);
    if (x1 !== x0) ctx.markChunkDirty(x1, y, flags);
  }
  for (let x = x0 + 1; x < x1; x++) {
    ctx.markChunkDirty(x, y0, flags);
    if (y1 !== y0) ctx.markChunkDirty(x, y1, flags);
  }
  // Interior tiles in case the box spans a chunk boundary
  const midX = (x0 + x1) >> 1;
  const midY = (y0 + y1) >> 1;
  ctx.markChunkDirty(midX, midY, flags);
}

/**
 * Applies one of the 5 real-time Rev 5.0 Terraforming brushes (`raise_hill`, `lower_basin`,
 * `soften_terrace`, `sculpt_water`, `plant_grove`) directly to `WorldGrid` & `ChemistryGrid`
 * in `< 0.5 ms` with hard landmark/building/moat safety guardrails.
 */
export function applyTerraformBrushToWorld(
  ctx: TerraformBrushContext,
  tool: TerraformToolId,
  tx: number,
  ty: number,
  groveKind: GrovePlantKind = 'autumn_maple',
): TerraformBrushResult {
  const { grid } = ctx;
  const { width, height } = grid;

  if (tx < 0 || ty < 0 || tx >= width || ty >= height) {
    return blockedResult('out_of_bounds', tx, ty);
  }

  // Hard Guardrail 1: Never allow terraforming inside the outer 5-tile abyssal ocean moat
  if (isInOuterMoat(width, height, tx, ty)) {
    return blockedResult('invalid_terrain', tx, ty);
  }

  const centerIdx = ty * width + tx;
  const centerTerrain = grid.terrainId[centerIdx];

  // Hard Guardrail 2: Never modify ocean tiles
  if (centerTerrain <= TerrainId.SHALLOW_WATER) {
    return blockedResult('invalid_terrain', tx, ty);
  }

  // Hard Guardrail 3: Never overwrite or strand cabin_hearth, Shrines, CavePortals/exits, or Waterfalls
  const shrinePad = tool === 'sculpt_water' ? 1 : 0;
  if (isProtectedLandmarkTile(ctx, tx, ty, shrinePad)) {
    return blockedResult('protected_landmark', tx, ty);
  }

  // Hard Guardrail 4: Never overwrite existing buildings
  if (grid.buildingAt[centerIdx] !== 0) {
    return blockedResult('occupied', tx, ty);
  }

  switch (tool) {
    case 'raise_hill':
      return applyElevationGaussianBrush(ctx, tx, ty, 2.2, 0.4);
    case 'lower_basin':
      return applyElevationGaussianBrush(ctx, tx, ty, 2.2, -0.4);
    case 'soften_terrace':
      return applySoftenTerraceBrush(ctx, tx, ty, 1.8);
    case 'sculpt_water':
      return applySculptWaterBrush(ctx, tx, ty, 1.6);
    case 'plant_grove':
      return applyPlantGroveBrush(ctx, tx, ty, groveKind);
  }
}

function applyElevationGaussianBrush(
  ctx: TerraformBrushContext,
  tx: number,
  ty: number,
  radius: number,
  peakDelta: number,
): TerraformBrushResult {
  const { grid, chemistry } = ctx;
  const { width, height, elevation, temperature, moisture, wetness } = grid;
  const centerIdx = ty * width + tx;

  if (isFreshwaterTerrainId(grid.terrainId[centerIdx])) {
    return blockedResult('invalid_terrain', tx, ty);
  }

  const rCeil = Math.ceil(radius);
  const sigma = radius * 0.55;
  const invTwoSigmaSq = 1 / (2 * sigma * sigma);

  const minX = Math.max(TERRAFORM_MOAT_BORDER, tx - rCeil);
  const maxX = Math.min(width - TERRAFORM_MOAT_BORDER - 1, tx + rCeil);
  const minY = Math.max(TERRAFORM_MOAT_BORDER, ty - rCeil);
  const maxY = Math.min(height - TERRAFORM_MOAT_BORDER - 1, ty + rCeil);

  let changedTiles = 0;
  let dirtyMinX = tx;
  let dirtyMaxX = tx;
  let dirtyMinY = ty;
  let dirtyMaxY = ty;
  let chemChanged = false;

  for (let y = minY; y <= maxY; y++) {
    const dy = y - ty;
    const rowOff = y * width;
    for (let x = minX; x <= maxX; x++) {
      const dx = x - tx;
      const dSq = dx * dx + dy * dy;
      if (dSq > radius * radius) continue;
      if (isElevationPinnedTile(ctx, x, y)) continue;

      const idx = rowOff + x;
      const weight = Math.exp(-dSq * invTwoSigmaSq);
      const prevH = elevation[idx];
      const rawNext = clamp(prevH + peakDelta * weight, TERRAFORM_MIN_INLAND_ELEV, TERRAFORM_MAX_ELEV);
      const nextH = clampNearPinnedNeighbors(ctx, x, y, prevH, rawNext);

      if (Math.abs(nextH - prevH) > 1e-4) {
        elevation[idx] = nextH;
        const dh = nextH - prevH;
        temperature[idx] = clamp(temperature[idx] - dh * 0.55, -6, 24);
        if (peakDelta < 0) {
          // Carved basins gently retain extra moisture & alluvial fertility
          moisture[idx] = clamp(moisture[idx] + 0.04 * weight, 0, 1);
          wetness[idx] = clamp(wetness[idx] + 0.05 * weight, 0, 1);
          chemistry.fertility[idx] = clamp(chemistry.fertility[idx] + 0.05 * weight, 0, 1.5);
          chemChanged = true;
        }
        changedTiles++;
        if (x < dirtyMinX) dirtyMinX = x;
        if (x > dirtyMaxX) dirtyMaxX = x;
        if (y < dirtyMinY) dirtyMinY = y;
        if (y > dirtyMaxY) dirtyMaxY = y;
      }
    }
  }

  if (changedTiles === 0) {
    return blockedResult('invalid_terrain', tx, ty);
  }

  const halo = rCeil + 2;
  const slopeMinX = Math.max(0, tx - halo);
  const slopeMaxX = Math.min(width - 1, tx + halo);
  const slopeMinY = Math.max(0, ty - halo);
  const slopeMaxY = Math.min(height - 1, ty + halo);

  recomputeLocalSlope(grid, slopeMinX, slopeMaxX, slopeMinY, slopeMaxY);
  reclassifyLocalTerrainAndNav(ctx, dirtyMinX - 1, dirtyMaxX + 1, dirtyMinY - 1, dirtyMaxY + 1);
  markRectChunksDirty(
    ctx,
    dirtyMinX - 1,
    dirtyMaxX + 1,
    dirtyMinY - 1,
    dirtyMaxY + 1,
    DIRTY_TERRAIN | DIRTY_NAV,
  );

  grid.terrainVersion++;
  grid.navVersion++;
  if (chemChanged) {
    chemistry.chemistryVersion++;
  }

  return {
    ok: true,
    reason: 'ok',
    changedTiles,
    waterChanged: false,
    minTx: dirtyMinX,
    maxTx: dirtyMaxX,
    minTy: dirtyMinY,
    maxTy: dirtyMaxY,
  };
}

function applySoftenTerraceBrush(
  ctx: TerraformBrushContext,
  tx: number,
  ty: number,
  radius: number,
): TerraformBrushResult {
  const { grid } = ctx;
  const { width, height, elevation, temperature } = grid;
  const centerIdx = ty * width + tx;

  if (isFreshwaterTerrainId(grid.terrainId[centerIdx])) {
    return blockedResult('invalid_terrain', tx, ty);
  }

  // Smooth over a radius + 0.5 apron so central-difference slopes on steep cliffs soften cleanly
  const effRadius = radius + 0.5;
  const rCeil = Math.min(4, Math.ceil(effRadius));
  const minX = Math.max(TERRAFORM_MOAT_BORDER, tx - rCeil);
  const maxX = Math.min(width - TERRAFORM_MOAT_BORDER - 1, tx + rCeil);
  const minY = Math.max(TERRAFORM_MOAT_BORDER, ty - rCeil);
  const maxY = Math.min(height - TERRAFORM_MOAT_BORDER - 1, ty + rCeil);
  const spanX = maxX - minX + 1;

  // Snapshot initial heights for accurate changedTiles count & compute 3x3 terrace target elevation
  let targetSum = 0;
  let targetWeight = 0;
  for (let y = minY; y <= maxY; y++) {
    const sRow = (y - minY) * spanX;
    const gRow = y * width;
    for (let x = minX; x <= maxX; x++) {
      const h = elevation[gRow + x];
      INITIAL_ELEV_SCRATCH[sRow + (x - minX)] = h;
      const dx = Math.abs(x - tx);
      const dy = Math.abs(y - ty);
      if (dx <= 1 && dy <= 1 && grid.terrainId[gRow + x] > TerrainId.SHALLOW_WATER) {
        const w = dx === 0 && dy === 0 ? 2.0 : dx === 0 || dy === 0 ? 1.0 : 0.6;
        targetSum += h * w;
        targetWeight += w;
      }
    }
  }
  const terraceTargetH = clamp(
    targetWeight > 0 ? targetSum / targetWeight : elevation[centerIdx],
    TERRAFORM_MIN_INLAND_ELEV,
    TERRAFORM_MAX_ELEV,
  );

  // Two gentle Gaussian terrace + 3x3 neighborhood averaging passes (zero heap alloc)
  for (let pass = 0; pass < 2; pass++) {
    for (let y = minY; y <= maxY; y++) {
      const sRow = (y - minY) * spanX;
      const gRow = y * width;
      for (let x = minX; x <= maxX; x++) {
        const idx = gRow + x;
        const curH = elevation[idx];
        const d = Math.hypot(x - tx, y - ty);
        if (d > effRadius || isElevationPinnedTile(ctx, x, y)) {
          SMOOTH_SCRATCH[sRow + (x - minX)] = curH;
          continue;
        }

        // Local 3x3 average of non-ocean neighbors
        let wSum = 1.5;
        let hSum = curH * 1.5;
        for (let oy = -1; oy <= 1; oy++) {
          const ny = y + oy;
          if (ny < 0 || ny >= height) continue;
          const nRow = ny * width;
          for (let ox = -1; ox <= 1; ox++) {
            if (ox === 0 && oy === 0) continue;
            const nx = x + ox;
            if (nx < 0 || nx >= width) continue;
            const nIdx = nRow + nx;
            if (grid.terrainId[nIdx] <= TerrainId.SHALLOW_WATER) continue;
            const nw = ox === 0 || oy === 0 ? 1.0 : 0.5;
            wSum += nw;
            hSum += elevation[nIdx] * nw;
          }
        }

        const neighborAvg = hSum / wSum;
        // Blend strongly toward terrace plateau inside inner core (d <= 1.25), feather smoothly outside
        const corePull = d <= 1.25 ? 0.52 * (1 - d / 2.2) : 0.14 * clamp(1 - d / effRadius, 0, 1);
        const goalH = neighborAvg * (1 - corePull) + terraceTargetH * corePull;
        const blend = clamp(1 - (d / (effRadius + 0.4)) * 0.55, 0.3, 0.85);
        const proposed = clamp(
          curH + (goalH - curH) * blend,
          TERRAFORM_MIN_INLAND_ELEV,
          TERRAFORM_MAX_ELEV,
        );
        SMOOTH_SCRATCH[sRow + (x - minX)] = clampNearPinnedNeighbors(ctx, x, y, curH, proposed);
      }
    }

    for (let y = minY; y <= maxY; y++) {
      const sRow = (y - minY) * spanX;
      const gRow = y * width;
      for (let x = minX; x <= maxX; x++) {
        elevation[gRow + x] = SMOOTH_SCRATCH[sRow + (x - minX)];
      }
    }
  }

  let changedTiles = 0;
  let dirtyMinX = tx;
  let dirtyMaxX = tx;
  let dirtyMinY = ty;
  let dirtyMaxY = ty;

  for (let y = minY; y <= maxY; y++) {
    const sRow = (y - minY) * spanX;
    const gRow = y * width;
    for (let x = minX; x <= maxX; x++) {
      const idx = gRow + x;
      const dh = elevation[idx] - INITIAL_ELEV_SCRATCH[sRow + (x - minX)];
      if (Math.abs(dh) > 1e-4) {
        temperature[idx] = clamp(temperature[idx] - dh * 0.55, -6, 24);
        changedTiles++;
        if (x < dirtyMinX) dirtyMinX = x;
        if (x > dirtyMaxX) dirtyMaxX = x;
        if (y < dirtyMinY) dirtyMinY = y;
        if (y > dirtyMaxY) dirtyMaxY = y;
      }
    }
  }

  const halo = rCeil + 2;
  recomputeLocalSlope(
    grid,
    Math.max(0, tx - halo),
    Math.min(width - 1, tx + halo),
    Math.max(0, ty - halo),
    Math.min(height - 1, ty + halo),
  );
  reclassifyLocalTerrainAndNav(ctx, minX - 1, maxX + 1, minY - 1, maxY + 1);
  markRectChunksDirty(ctx, minX - 1, maxX + 1, minY - 1, maxY + 1, DIRTY_TERRAIN | DIRTY_NAV);

  grid.terrainVersion++;
  grid.navVersion++;

  return {
    ok: true,
    reason: 'ok',
    changedTiles: Math.max(1, changedTiles),
    waterChanged: false,
    minTx: dirtyMinX,
    maxTx: dirtyMaxX,
    minTy: dirtyMinY,
    maxTy: dirtyMaxY,
  };
}

function applySculptWaterBrush(
  ctx: TerraformBrushContext,
  tx: number,
  ty: number,
  radius: number,
): TerraformBrushResult {
  const { grid, chemistry } = ctx;
  const {
    width,
    height,
    elevation,
    slope,
    terrainId,
    waterDepth,
    flowAccum,
    moisture,
    wetness,
    canopyDensity,
    tileFlags,
    moveCost,
    coastalDist,
  } = grid;
  const centerIdx = ty * width + tx;

  // Reject sheer cliffs, immediate coastal rim (never breach ocean!), crops, or obstacles
  if (terrainId[centerIdx] === TerrainId.CLIFF_ROCK || slope[centerIdx] > CLIFF_SLOPE_THRESHOLD) {
    return blockedResult('too_steep', tx, ty);
  }
  if (coastalDist[centerIdx] <= 1) {
    return blockedResult('invalid_terrain', tx, ty);
  }
  if (grid.cropAt[centerIdx] !== 0 || grid.obstacleAt[centerIdx] !== 0) {
    return blockedResult('occupied', tx, ty);
  }

  // Connect naturally as FRESHWATER_STREAM when adjacent to an existing flowing stream, else FRESHWATER_POND
  let adjacentToStream = terrainId[centerIdx] === TerrainId.FRESHWATER_STREAM;
  if (!adjacentToStream) {
    const checkR = Math.ceil(radius) + 1;
    const cMinY = Math.max(TERRAFORM_MOAT_BORDER, ty - checkR);
    const cMaxY = Math.min(height - TERRAFORM_MOAT_BORDER - 1, ty + checkR);
    const cMinX = Math.max(TERRAFORM_MOAT_BORDER, tx - checkR);
    const cMaxX = Math.min(width - TERRAFORM_MOAT_BORDER - 1, tx + checkR);
    for (let y = cMinY; y <= cMaxY && !adjacentToStream; y++) {
      const rowOff = y * width;
      for (let x = cMinX; x <= cMaxX; x++) {
        if (Math.hypot(x - tx, y - ty) <= radius + 0.8) {
          if (terrainId[rowOff + x] === TerrainId.FRESHWATER_STREAM) {
            adjacentToStream = true;
            break;
          }
        }
      }
    }
  }

  const carvedWaterTerrain = adjacentToStream
    ? TerrainId.FRESHWATER_STREAM
    : TerrainId.FRESHWATER_POND;
  const centerBaseElev = elevation[centerIdx];
  const rCeil = Math.ceil(radius);
  const minX = Math.max(TERRAFORM_MOAT_BORDER, tx - rCeil);
  const maxX = Math.min(width - TERRAFORM_MOAT_BORDER - 1, tx + rCeil);
  const minY = Math.max(TERRAFORM_MOAT_BORDER, ty - rCeil);
  const maxY = Math.min(height - TERRAFORM_MOAT_BORDER - 1, ty + rCeil);

  let changedTiles = 0;
  let dirtyMinX = tx;
  let dirtyMaxX = tx;
  let dirtyMinY = ty;
  let dirtyMaxY = ty;

  for (let y = minY; y <= maxY; y++) {
    const dy = y - ty;
    const rowOff = y * width;
    for (let x = minX; x <= maxX; x++) {
      const dx = x - tx;
      const d = Math.hypot(dx, dy);
      if (d > radius) continue;

      const idx = rowOff + x;
      const nt = terrainId[idx];
      if (nt <= TerrainId.SHALLOW_WATER) continue;
      if (isProtectedLandmarkTile(ctx, x, y, 1)) continue;
      if (grid.buildingAt[idx] !== 0) continue;

      // Core pond/stream basin (center + safe cardinal neighbors within d <= 1.05)
      if (d <= 1.05) {
        if (
          d > 0 &&
          (nt === TerrainId.CLIFF_ROCK ||
            coastalDist[idx] <= 1 ||
            grid.cropAt[idx] !== 0 ||
            grid.obstacleAt[idx] !== 0 ||
            Math.abs(elevation[idx] - centerBaseElev) > 1.25)
        ) {
          continue;
        }

        const depress = d === 0 ? 0.35 : 0.24;
        elevation[idx] = clamp(
          elevation[idx] - depress,
          TERRAFORM_MIN_WATER_BED_ELEV,
          TERRAFORM_MAX_ELEV,
        );
        terrainId[idx] = carvedWaterTerrain;
        const targetDepth = d === 0 ? 0.45 : 0.36;
        waterDepth[idx] = Math.max(waterDepth[idx], targetDepth);
        flowAccum[idx] = Math.min(65535, flowAccum[idx] + (adjacentToStream ? 18 : 8));
        canopyDensity[idx] = 0;
        tileFlags[idx] &= ~(TILE_FLAG_TILLED | TILE_FLAG_FERTILE_LOAM | TILE_FLAG_PATH);
        moisture[idx] = 1.0;
        wetness[idx] = 1.0;

        // Newly carved water extinguishes fire and starts unfrozen
        if (chemistry.fire[idx] > 0) {
          chemistry.fire[idx] = 0;
        }
        if ((chemistry.iceMask[idx] & TILE_FLAG_FROZEN_ICE) !== 0) {
          chemistry.iceMask[idx] &= ~TILE_FLAG_FROZEN_ICE;
          if (chemistry.frozenTileCount > 0) chemistry.frozenTileCount--;
        }
        chemistry.ice[idx] = 0;

        moveCost[idx] = computeFreshwaterNavMoveCost(grid, idx, chemistry);
        changedTiles++;
        if (x < dirtyMinX) dirtyMinX = x;
        if (x > dirtyMaxX) dirtyMaxX = x;
        if (y < dirtyMinY) dirtyMinY = y;
        if (y > dirtyMaxY) dirtyMaxY = y;
      } else if (!isFreshwaterTerrainId(nt) && !isElevationPinnedTile(ctx, x, y)) {
        // Gentle sloped bank rim around sculpted water
        const prevH = elevation[idx];
        const nextH = clampNearPinnedNeighbors(
          ctx,
          x,
          y,
          prevH,
          clamp(prevH - 0.12, TERRAFORM_MIN_INLAND_ELEV, TERRAFORM_MAX_ELEV),
        );
        if (Math.abs(nextH - prevH) > 1e-4) {
          elevation[idx] = nextH;
          changedTiles++;
          if (x < dirtyMinX) dirtyMinX = x;
          if (x > dirtyMaxX) dirtyMaxX = x;
          if (y < dirtyMinY) dirtyMinY = y;
          if (y > dirtyMaxY) dirtyMaxY = y;
        }
      }
    }
  }

  if (changedTiles === 0) {
    return blockedResult('invalid_terrain', tx, ty);
  }

  // Stamp r = 3 riparian moisture, wetness & bank fertility halo around the sculpted pond/stream
  const haloR = 3;
  const hMinX = Math.max(TERRAFORM_MOAT_BORDER, tx - haloR);
  const hMaxX = Math.min(width - TERRAFORM_MOAT_BORDER - 1, tx + haloR);
  const hMinY = Math.max(TERRAFORM_MOAT_BORDER, ty - haloR);
  const hMaxY = Math.min(height - TERRAFORM_MOAT_BORDER - 1, ty + haloR);
  for (let y = hMinY; y <= hMaxY; y++) {
    const dy = y - ty;
    const rowOff = y * width;
    for (let x = hMinX; x <= hMaxX; x++) {
      const dx = x - tx;
      const d = Math.hypot(dx, dy);
      if (d > haloR) continue;
      const idx = rowOff + x;
      if (terrainId[idx] <= TerrainId.SHALLOW_WATER) continue;
      const falloff = 1 - d / (haloR + 0.5);
      moisture[idx] = clamp(moisture[idx] + falloff * 0.35, 0, 1);
      const targetWet = clamp(0.92 - d * 0.15, 0, 1);
      if (targetWet > wetness[idx]) wetness[idx] = targetWet;
      if (!isFreshwaterTerrainId(terrainId[idx])) {
        chemistry.fertility[idx] = clamp(chemistry.fertility[idx] + falloff * 0.14, 0, 1.5);
      }
    }
  }

  const slopeHalo = rCeil + 2;
  recomputeLocalSlope(
    grid,
    Math.max(0, tx - slopeHalo),
    Math.min(width - 1, tx + slopeHalo),
    Math.max(0, ty - slopeHalo),
    Math.min(height - 1, ty + slopeHalo),
  );
  reclassifyLocalTerrainAndNav(ctx, dirtyMinX - 1, dirtyMaxX + 1, dirtyMinY - 1, dirtyMaxY + 1);
  markRectChunksDirty(
    ctx,
    dirtyMinX - 1,
    dirtyMaxX + 1,
    dirtyMinY - 1,
    dirtyMaxY + 1,
    DIRTY_TERRAIN | DIRTY_NAV,
  );

  grid.terrainVersion++;
  grid.waterVersion++;
  grid.navVersion++;
  chemistry.chemistryVersion++;

  return {
    ok: true,
    reason: 'ok',
    changedTiles,
    waterChanged: true,
    minTx: dirtyMinX,
    maxTx: dirtyMaxX,
    minTy: dirtyMinY,
    maxTy: dirtyMaxY,
  };
}

function applyPlantGroveBrush(
  ctx: TerraformBrushContext,
  tx: number,
  ty: number,
  groveKind: GrovePlantKind,
): TerraformBrushResult {
  const { grid, chemistry } = ctx;
  const { width, height, terrainId, slope, canopyDensity, moisture } = grid;
  const centerIdx = ty * width + tx;
  const centerTerrain = terrainId[centerIdx];

  if (isFreshwaterTerrainId(centerTerrain)) {
    return blockedResult('invalid_terrain', tx, ty);
  }
  if (centerTerrain === TerrainId.CLIFF_ROCK || slope[centerIdx] > CLIFF_SLOPE_THRESHOLD) {
    return blockedResult('too_steep', tx, ty);
  }
  if (!isWalkableTerrainId(centerTerrain)) {
    return blockedResult('invalid_terrain', tx, ty);
  }
  if (grid.obstacleAt[centerIdx] !== 0 || grid.cropAt[centerIdx] !== 0) {
    return blockedResult('occupied', tx, ty);
  }

  const isWildflower = groveKind === 'wildflower';
  const r = 1;
  const minX = Math.max(TERRAFORM_MOAT_BORDER, tx - r);
  const maxX = Math.min(width - TERRAFORM_MOAT_BORDER - 1, tx + r);
  const minY = Math.max(TERRAFORM_MOAT_BORDER, ty - r);
  const maxY = Math.min(height - TERRAFORM_MOAT_BORDER - 1, ty + r);

  let changedTiles = 0;
  let dirtyMinX = tx;
  let dirtyMaxX = tx;
  let dirtyMinY = ty;
  let dirtyMaxY = ty;

  for (let y = minY; y <= maxY; y++) {
    const dy = y - ty;
    const rowOff = y * width;
    for (let x = minX; x <= maxX; x++) {
      const dx = x - tx;
      const d = Math.hypot(dx, dy);
      if (d > 1.25) continue;
      const idx = rowOff + x;
      const nt = terrainId[idx];
      if (!isWalkableTerrainId(nt)) continue;
      if (d > 0 && (grid.buildingAt[idx] !== 0 || isProtectedLandmarkTile(ctx, x, y, 0))) continue;

      const isCenter = d === 0;
      const prevCanopy = canopyDensity[idx];
      const prevFert = chemistry.fertility[idx];

      if (isWildflower) {
        chemistry.fertility[idx] = clamp(prevFert + (isCenter ? 0.18 : 0.08), 0, 1.5);
        canopyDensity[idx] = Math.max(prevCanopy, isCenter ? 52 : 28);
        moisture[idx] = clamp(moisture[idx] + (isCenter ? 0.04 : 0.02), 0, 1);
      } else {
        const canopyAdd = isCenter ? 145 : 70;
        canopyDensity[idx] = Math.min(255, prevCanopy + canopyAdd);
        chemistry.fertility[idx] = clamp(prevFert + (isCenter ? 0.08 : 0.04), 0, 1.5);
        moisture[idx] = clamp(moisture[idx] + (isCenter ? 0.05 : 0.02), 0, 1);
      }

      if (
        isCenter ||
        canopyDensity[idx] !== prevCanopy ||
        Math.abs(chemistry.fertility[idx] - prevFert) > 1e-4
      ) {
        changedTiles++;
        if (x < dirtyMinX) dirtyMinX = x;
        if (x > dirtyMaxX) dirtyMaxX = x;
        if (y < dirtyMinY) dirtyMinY = y;
        if (y > dirtyMaxY) dirtyMaxY = y;
      }
    }
  }

  markRectChunksDirty(ctx, dirtyMinX, dirtyMaxX, dirtyMinY, dirtyMaxY, DIRTY_TERRAIN);
  grid.terrainVersion++;
  chemistry.chemistryVersion++;

  return {
    ok: true,
    reason: 'ok',
    changedTiles: Math.max(1, changedTiles),
    waterChanged: false,
    minTx: dirtyMinX,
    maxTx: dirtyMaxX,
    minTy: dirtyMinY,
    maxTy: dirtyMaxY,
  };
}
