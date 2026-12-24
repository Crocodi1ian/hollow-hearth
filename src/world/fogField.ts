import { isLandTerrain, isWalkableTerrainId } from './autotile.ts';
import {
  CHUNK_SIZE,
  DIRTY_FOG,
  DIRTY_TERRAIN,
  MOVE_COST_IMPASSABLE,
  TerrainId,
  TILE_FLAG_RECLAIMED_EVER,
  type WardEmitter,
  type WorldGrid,
} from './types.ts';

export const MIASMA_RECLAIMED_THRESHOLD = 0.35;
export const WARD_EROSION_THRESHOLD = 0.35;
export const MIASMA_EROSION_RATE = 0.55;
export const SEA_FOG_DAY_DISSIPATION = 0.35;
export const SEA_FOG_WARD_SINK_RATE = 0.42;
export const SEA_FOG_PEACEFUL_OFFSHORE = 0.45;

export function getEffectiveFog(grid: WorldGrid, idx: number): number {
  const m = grid.islandMiasma[idx];
  const s = grid.seaFogCurr[idx];
  return m >= s ? m : s;
}

export function computeReclaimedLandTiles(grid: WorldGrid): number {
  const { terrainId, islandMiasma } = grid;
  let count = 0;
  for (let i = 0; i < islandMiasma.length; i++) {
    if (isLandTerrain(terrainId[i]) && islandMiasma[i] < MIASMA_RECLAIMED_THRESHOLD) {
      count++;
    }
  }
  return count;
}

/**
 * Stamps all active ward emitters into `grid.wardStrength` using smooth radial falloff.
 * Supports both positive Safe Haven lights and negative Dread Lantern chill-shroud debuffs,
 * clamping the combined result to [0, 2] after all emitters are accumulated.
 * Strictly leaves `miasmaVersion` untouched; bumps `seaFogVersion` for dynamic fog/ward upload.
 */
export function stampWardField(grid: WorldGrid, emitters: readonly WardEmitter[]): void {
  const { width, height, wardStrength, chunkDirty } = grid;
  wardStrength.fill(0);

  for (let e = 0; e < emitters.length; e++) {
    const em = emitters[e];
    if (em.radius <= 0 || em.power === 0) continue;

    const r = Math.ceil(em.radius);
    const minX = Math.max(0, Math.floor(em.x) - r);
    const maxX = Math.min(width - 1, Math.ceil(em.x) + r);
    const minY = Math.max(0, Math.floor(em.y) - r);
    const maxY = Math.min(height - 1, Math.ceil(em.y) + r);
    const rSq = em.radius * em.radius;
    const invRSq = 1 / rSq;

    for (let y = minY; y <= maxY; y++) {
      const dy = y + 0.5 - em.y;
      const dySq = dy * dy;
      const rowOff = y * width;
      for (let x = minX; x <= maxX; x++) {
        const dx = x + 0.5 - em.x;
        const dSq = dx * dx + dySq;
        if (dSq < rSq) {
          const falloff = 1 - dSq * invRSq;
          wardStrength[rowOff + x] += falloff * em.power;
        }
      }
    }
  }

  for (let i = 0; i < wardStrength.length; i++) {
    const v = wardStrength[i];
    if (v < 0) wardStrength[i] = 0;
    else if (v > 2) wardStrength[i] = 2;
  }

  for (let c = 0; c < chunkDirty.length; c++) {
    chunkDirty[c] |= DIRTY_FOG;
  }
  grid.seaFogVersion++;
}

/**
 * Layer A permanent reclamation: erodes `islandMiasma` smoothly where `wardStrength >= 0.35`.
 * Strictly monotonic: once reduced, `islandMiasma` never increases again even if a ward fades.
 * Increments ONLY `grid.miasmaVersion` when any miasma tile changes (never `seaFogVersion`).
 */
export function erodeIslandMiasma(
  grid: WorldGrid,
  totalLandTiles: number,
  dtSeconds: number,
): { newlyCleared: number; reclaimedPct: number; reclaimedLandTiles: number } {
  const { width, chunksX, terrainId, wardStrength, islandMiasma, tileFlags, chunkDirty } = grid;
  const erodeStep = Math.max(0, MIASMA_EROSION_RATE * dtSeconds);

  let newlyCleared = 0;
  let reclaimedLandTiles = 0;
  let anyChanged = false;

  for (let i = 0; i < islandMiasma.length; i++) {
    const terrain = terrainId[i];
    const land = isLandTerrain(terrain);
    let m = islandMiasma[i];

    if (erodeStep > 0 && wardStrength[i] >= WARD_EROSION_THRESHOLD && m > 0) {
      const wasShrouded = m >= MIASMA_RECLAIMED_THRESHOLD;
      m = m > erodeStep ? m - erodeStep : 0;
      islandMiasma[i] = m;
      anyChanged = true;

      if (wasShrouded && m < MIASMA_RECLAIMED_THRESHOLD) {
        tileFlags[i] |= TILE_FLAG_RECLAIMED_EVER;
        if (land) newlyCleared++;
        const tx = i % width;
        const ty = (i / width) | 0;
        const chIdx = ((ty / CHUNK_SIZE) | 0) * chunksX + ((tx / CHUNK_SIZE) | 0);
        chunkDirty[chIdx] |= DIRTY_TERRAIN | DIRTY_FOG;
      }
    }

    if (land && m < MIASMA_RECLAIMED_THRESHOLD) {
      reclaimedLandTiles++;
    }
  }

  if (anyChanged) {
    grid.miasmaVersion++;
  }

  const reclaimedPct =
    totalLandTiles > 0 ? Math.min(100, (reclaimedLandTiles / totalLandTiles) * 100) : 100;

  return { newlyCleared, reclaimedPct, reclaimedLandTiles };
}

/**
 * Daisy-chain Safe Haven check: returns true if (tx, ty) is within Euclidean distance
 * `<= maxChainTiles` (default 3.5) of any tile where `islandMiasma < 0.35`.
 */
export function isWithinSafeHavenChain(
  grid: WorldGrid,
  tx: number,
  ty: number,
  maxChainTiles = 3.5,
): boolean {
  const { width, height, islandMiasma } = grid;
  if (tx < 0 || ty < 0 || tx >= width || ty >= height) return false;
  if (maxChainTiles < 0) return false;

  const r = Math.ceil(maxChainTiles);
  const rSq = maxChainTiles * maxChainTiles;
  const minY = Math.max(0, ty - r);
  const maxY = Math.min(height - 1, ty + r);
  const minX = Math.max(0, tx - r);
  const maxX = Math.min(width - 1, tx + r);

  for (let ny = minY; ny <= maxY; ny++) {
    const dy = ny - ty;
    const dySq = dy * dy;
    const rowOff = ny * width;
    for (let nx = minX; nx <= maxX; nx++) {
      const dx = nx - tx;
      if (dx * dx + dySq <= rSq && islandMiasma[rowOff + nx] < MIASMA_RECLAIMED_THRESHOLD) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Layer B (4 Hz) double-buffered Sea-Fog cellular diffusion from ocean borders inward along
 * `coastalDist` with wind advection, lowland valley channeling (`elevation < 4m`), and Safe Haven ward sinks.
 * Increments ONLY `grid.seaFogVersion` (strictly preserving `grid.miasmaVersion`).
 */
export function stepSeaFogDiffusion(
  grid: WorldGrid,
  dtFog: number,
  nightIntensity: number,
  windX: number,
  windY: number,
  isDaytime: boolean,
  peacefulOffshoreOnly: boolean,
): void {
  const {
    width,
    height,
    terrainId,
    elevation,
    coastalDist,
    wardStrength,
    seaFogCurr,
    seaFogNext,
    chunkDirty,
  } = grid;
  const size = width * height;
  const safeDt = Math.max(0, dtFog);

  if (isDaytime) {
    const decay = SEA_FOG_DAY_DISSIPATION * safeDt;
    let changed = false;
    for (let i = 0; i < size; i++) {
      const cur = seaFogCurr[i];
      if (cur > 0) {
        const next = cur > decay ? cur - decay : 0;
        seaFogNext[i] = next;
        changed = true;
      } else {
        seaFogNext[i] = 0;
      }
    }
    if (changed) {
      seaFogCurr.set(seaFogNext);
      for (let c = 0; c < chunkDirty.length; c++) chunkDirty[c] |= DIRTY_FOG;
      grid.seaFogVersion++;
    }
    return;
  }

  if (peacefulOffshoreOnly) {
    let changed = false;
    for (let i = 0; i < size; i++) {
      const isOcean = terrainId[i] <= TerrainId.SHALLOW_WATER;
      const target = isOcean ? SEA_FOG_PEACEFUL_OFFSHORE : 0;
      if (seaFogCurr[i] !== target) {
        changed = true;
      }
      seaFogNext[i] = target;
    }
    if (changed) {
      seaFogCurr.set(seaFogNext);
      for (let c = 0; c < chunkDirty.length; c++) chunkDirty[c] |= DIRTY_FOG;
      grid.seaFogVersion++;
    }
    return;
  }

  const clampedNight = Math.max(0, Math.min(1, nightIntensity));
  const dtScale = Math.min(1.6, safeDt * 4);

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const idx = rowOff + x;
      const terrain = terrainId[idx];

      if (terrain <= TerrainId.SHALLOW_WATER) {
        seaFogNext[idx] = clampedNight;
        continue;
      }

      const cd = coastalDist[idx];
      let wSum = 0;
      let valSum = 0;

      // West neighbor (x - 1, y) -> flow direction (+1, 0)
      if (x > 0) {
        const nIdx = idx - 1;
        const nCd = coastalDist[nIdx];
        let w = nCd < cd ? 2.4 : nCd > cd ? 0.55 : 1.0;
        if (windX > 0) w += windX * 0.65;
        wSum += w;
        valSum += w * seaFogCurr[nIdx];
      }
      // East neighbor (x + 1, y) -> flow direction (-1, 0)
      if (x + 1 < width) {
        const nIdx = idx + 1;
        const nCd = coastalDist[nIdx];
        let w = nCd < cd ? 2.4 : nCd > cd ? 0.55 : 1.0;
        if (windX < 0) w += -windX * 0.65;
        wSum += w;
        valSum += w * seaFogCurr[nIdx];
      }
      // North neighbor (x, y - 1) -> flow direction (0, +1)
      if (y > 0) {
        const nIdx = idx - width;
        const nCd = coastalDist[nIdx];
        let w = nCd < cd ? 2.4 : nCd > cd ? 0.55 : 1.0;
        if (windY > 0) w += windY * 0.65;
        wSum += w;
        valSum += w * seaFogCurr[nIdx];
      }
      // South neighbor (x, y + 1) -> flow direction (0, -1)
      if (y + 1 < height) {
        const nIdx = idx + width;
        const nCd = coastalDist[nIdx];
        let w = nCd < cd ? 2.4 : nCd > cd ? 0.55 : 1.0;
        if (windY < 0) w += -windY * 0.65;
        wSum += w;
        valSum += w * seaFogCurr[nIdx];
      }

      const avg = wSum > 0 ? valSum / wSum : 0;
      let baseD =
        terrain === TerrainId.SHOALS_BEACH ||
        terrain === TerrainId.MARSH_BOG ||
        terrain === TerrainId.FRESHWATER_STREAM
          ? 0.58
          : terrain === TerrainId.CLIFF_ROCK
            ? 0.16
            : 0.48;

      // Topographical valley channeling: inland mountain peaks (>= 4.5m) naturally resist heavy sea-fog
      const elev = elevation[idx];
      if (cd > 4 && elev > 4.5) {
        const heightDamp = Math.max(0.28, 1 - (elev - 4.5) * 0.1);
        baseD *= heightDamp;
      }

      const diffRate = Math.min(0.85, baseD * dtScale);
      const cur = seaFogCurr[idx];
      const sink = wardStrength[idx] * SEA_FOG_WARD_SINK_RATE * safeDt;
      let next = cur + diffRate * (avg - cur) - sink;
      if (next < 0) next = 0;
      else if (next > 1) next = 1;
      seaFogNext[idx] = next;
    }
  }

  seaFogCurr.set(seaFogNext);
  for (let c = 0; c < chunkDirty.length; c++) chunkDirty[c] |= DIRTY_FOG;
  grid.seaFogVersion++;
}

/**
 * Finds deterministic, spatially distributed coastal walkable spawn tiles engulfed by Sea-Fog
 * outside the Safe Haven ward perimeter.
 */
export function findCoastalSpawnTiles(
  grid: WorldGrid,
  minSeaFog: number,
  maxWard: number,
  limit: number,
): number[] {
  if (limit <= 0) return [];
  const {
    terrainId,
    moveCost,
    coastalDist,
    seaFogCurr,
    wardStrength,
    buildingAt,
    obstacleAt,
    shrineAt,
    cavePortalAt,
  } = grid;
  const size = grid.width * grid.height;

  const coastalCandidates: number[] = [];
  const inlandFallback: number[] = [];

  for (let i = 0; i < size; i++) {
    if (!isWalkableTerrainId(terrainId[i])) continue;
    if (moveCost[i] >= MOVE_COST_IMPASSABLE) continue;
    if (buildingAt[i] !== 0 || obstacleAt[i] !== 0 || shrineAt[i] !== 0 || cavePortalAt[i] !== 0) {
      continue;
    }
    if (seaFogCurr[i] < minSeaFog || wardStrength[i] > maxWard) continue;

    if (coastalDist[i] >= 1 && coastalDist[i] <= 6) {
      coastalCandidates.push(i);
    } else {
      inlandFallback.push(i);
    }
  }

  const pool = coastalCandidates.length > 0 ? coastalCandidates : inlandFallback;
  if (pool.length <= limit) return pool;

  // Deterministic stride selection spreads spawn tiles evenly across all coastal directions
  const selected: number[] = [];
  const step = pool.length / limit;
  for (let k = 0; k < limit; k++) {
    selected.push(pool[Math.floor(k * step)]);
  }
  return selected;
}
