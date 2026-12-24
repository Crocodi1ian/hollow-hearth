import type { BiomeDef } from '../content/biomes.ts';
import type { ContentRegistries } from '../content/registry.ts';
import type { SeededRng } from '../core/prng.ts';
import type { BiomeId } from '../core/types.ts';
import { isWalkableTerrainId } from './autotile.ts';
import {
  BIOME_INDEX_TO_ID,
  MOVE_COST_BOG,
  MOVE_COST_IMPASSABLE,
  MOVE_COST_NORMAL,
  MOVE_COST_ROUGH,
  TerrainId,
  TILE_FLAG_FERTILE_LOAM,
  type TerrainIdValue,
  type WorldGrid,
} from './types.ts';

export const BIOME_OCEAN = 0;
export const BIOME_PINE_WOODS = 1;
export const BIOME_PUMPKIN_HOLLOW = 2;
export const BIOME_SALTMARSH = 3;
export const BIOME_GRAVEYARD = 4;
export const BIOME_CINDER_ORCHARD = 5;
export const BIOME_OBSIDIAN_CRAGS = 6;
export const BIOME_HAUNTED_SHOALS = 7;

const LAND_BIOME_INDICES: readonly number[] = [1, 2, 3, 4, 5, 6, 7];
const INLAND_BIOME_INDICES: readonly number[] = [1, 2, 3, 4, 5, 6];

export function biomeIdToIndex(id: BiomeId): number {
  const idx = BIOME_INDEX_TO_ID.indexOf(id);
  return idx >= 0 ? idx : 0;
}

export function terrainForBiome(biomeIndex: number, elevation: number): TerrainIdValue {
  switch (biomeIndex) {
    case BIOME_OCEAN:
      return elevation < 0.18 ? TerrainId.DEEP_OCEAN : TerrainId.SHALLOW_WATER;
    case BIOME_PINE_WOODS:
      return TerrainId.PINE_MOSS;
    case BIOME_PUMPKIN_HOLLOW:
      return TerrainId.PUMPKIN_LOAM;
    case BIOME_SALTMARSH:
      return TerrainId.MARSH_BOG;
    case BIOME_GRAVEYARD:
      return TerrainId.GRAVEYARD_TURF;
    case BIOME_CINDER_ORCHARD:
      return TerrainId.ORCHARD_FLOOR;
    case BIOME_OBSIDIAN_CRAGS:
      return TerrainId.BASALT_CRAG;
    case BIOME_HAUNTED_SHOALS:
      return TerrainId.SHOALS_BEACH;
    default:
      return TerrainId.PINE_MOSS;
  }
}

export function moveCostForTerrain(terrain: TerrainIdValue): number {
  switch (terrain) {
    case TerrainId.DEEP_OCEAN:
    case TerrainId.SHALLOW_WATER:
    case TerrainId.CLIFF_ROCK:
      return MOVE_COST_IMPASSABLE;
    case TerrainId.SHOALS_BEACH:
    case TerrainId.BASALT_CRAG:
      return MOVE_COST_ROUGH;
    case TerrainId.MARSH_BOG:
      return MOVE_COST_BOG;
    default:
      return MOVE_COST_NORMAL;
  }
}

function rangePenalty(v: number, min: number, max: number): number {
  if (v < min) return min - v;
  if (v > max) return v - max;
  const mid = 0.5 * (min + max);
  const halfSpan = Math.max(0.05, 0.5 * (max - min));
  return Math.abs(v - mid) / halfSpan * 0.08;
}

function angleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d);
}

/**
 * 3-axis Whittaker classifier (`elevation x moisture x spookiness`) combined with
 * concentric ring affinity and optional seeded angular sector biases.
 */
export function classifyBiomeTile(
  elevation: number,
  moisture: number,
  spookiness: number,
  normRing: number,
  angle: number,
  defsByIndex: readonly BiomeDef[],
  sectorAngles: Float64Array,
): number {
  let bestBiome = BIOME_PINE_WOODS;
  let bestScore = Infinity;

  for (let i = 0; i < INLAND_BIOME_INDICES.length; i++) {
    const bIdx = INLAND_BIOME_INDICES[i];
    const def = defsByIndex[bIdx];

    const ePen = rangePenalty(elevation, def.elevRange[0], def.elevRange[1]);
    const mPen = rangePenalty(moisture, def.moistureRange[0], def.moistureRange[1]);
    const sPen = rangePenalty(spookiness, def.spookinessRange[0], def.spookinessRange[1]);
    const rPen = rangePenalty(normRing, def.ringMin, def.ringMax);

    // Subtle angular cohesion produces contiguous organic Halloween regions instead of confetti
    const aPen = (angleDiff(angle, sectorAngles[bIdx]) / Math.PI) * 0.42;

    const score = ePen * 1.45 + mPen * 1.25 + sPen * 1.35 + rPen * 1.55 + aPen;
    if (score < bestScore) {
      bestScore = score;
      bestBiome = bIdx;
    }
  }

  return bestBiome;
}

export interface BiomeClassificationContext {
  readonly cabinCenterX: number;
  readonly cabinCenterY: number;
  readonly pineRidgeAngle: number;
  readonly clearingRadius: number;
}

/**
 * Classifies all land tiles into the 7 Halloween island biomes with concentric ring bias,
 * coastal Haunted Shoals banding, sheltered Whispering Pine clearing + Day-1 pine ridge,
 * 1-pass majority smoothing, and strict minimum biome quota balancing.
 */
export function classifyAndBalanceIslandBiomes(
  grid: WorldGrid,
  ctx: BiomeClassificationContext,
  content: ContentRegistries,
  rng: SeededRng,
): void {
  const { width, height, elevation, moisture, spookiness, coastalDist, biomeIndex } = grid;
  const size = width * height;

  const defsByIndex: BiomeDef[] = new Array(8);
  for (const def of content.biomes.all()) {
    defsByIndex[def.index] = def;
  }

  // Assign 6 well-separated seeded 60-deg angular sectors around the compass so no two
  // inland biomes overlap radially on compact 64x64 islands while preserving concentric rings:
  // Sector 0 = Pine Ridge; Ring 1 pair on opposing sectors (1, 4 or 2, 5); Ring 2 trio on remaining 3.
  const sectorAngles = new Float64Array(8);
  const sectorStep = (Math.PI * 2) / 6;
  sectorAngles[BIOME_PINE_WOODS] = ctx.pineRidgeAngle;

  const ring1Pair = [BIOME_PUMPKIN_HOLLOW, BIOME_SALTMARSH];
  rng.shuffle(ring1Pair);
  const ring1Slots = rng.chance(0.5) ? [1, 4] : [2, 5];
  const ring2Slots = ring1Slots[0] === 1 ? [2, 3, 5] : [1, 3, 4];

  sectorAngles[ring1Pair[0]] = ctx.pineRidgeAngle + ring1Slots[0] * sectorStep + rng.range(-0.14, 0.14);
  sectorAngles[ring1Pair[1]] = ctx.pineRidgeAngle + ring1Slots[1] * sectorStep + rng.range(-0.14, 0.14);

  const ring2Order = [BIOME_GRAVEYARD, BIOME_CINDER_ORCHARD, BIOME_OBSIDIAN_CRAGS];
  rng.shuffle(ring2Order);
  for (let i = 0; i < 3; i++) {
    sectorAngles[ring2Order[i]] = ctx.pineRidgeAngle + ring2Slots[i] * sectorStep + rng.range(-0.14, 0.14);
  }

  // Estimate effective island radius from cabin center to furthest land tile
  let maxLandDist = Math.min(width, height) * 0.4;
  let totalLandTiles = 0;
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const idx = rowOff + x;
      if (isWalkableTerrainId(grid.terrainId[idx])) {
        totalLandTiles++;
        const d = Math.hypot(x + 0.5 - ctx.cabinCenterX, y + 0.5 - ctx.cabinCenterY);
        if (d > maxLandDist) maxLandDist = d;
      }
    }
  }
  const invMaxDist = 1 / Math.max(12, maxLandDist);

  // Step 1: Initial biome classification
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    const dy = y + 0.5 - ctx.cabinCenterY;
    for (let x = 0; x < width; x++) {
      const idx = rowOff + x;
      if (!isWalkableTerrainId(grid.terrainId[idx])) {
        biomeIndex[idx] = BIOME_OCEAN;
        continue;
      }

      const dx = x + 0.5 - ctx.cabinCenterX;
      const dist = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);
      const normRing = Math.min(1, dist * invMaxDist);

      // Guaranteed cozy Cabin clearing in Whispering Pine Woods
      if (dist <= ctx.clearingRadius) {
        biomeIndex[idx] = BIOME_PINE_WOODS;
        continue;
      }

      // Coastal Haunted Shoals perimeter band
      const cd = coastalDist[idx];
      if (cd <= 2 || (cd === 3 && elevation[idx] < 0.37)) {
        biomeIndex[idx] = BIOME_HAUNTED_SHOALS;
        continue;
      }

      // Extend a natural sheltered pine glade toward Day-1 Hollow Hearth Stump (r = 12..17)
      if (dist <= 16.8 && angleDiff(angle, ctx.pineRidgeAngle) < 0.42 && cd >= 2) {
        biomeIndex[idx] = BIOME_PINE_WOODS;
        continue;
      }

      biomeIndex[idx] = classifyBiomeTile(
        elevation[idx],
        moisture[idx],
        spookiness[idx],
        normRing,
        angle,
        defsByIndex,
        sectorAngles,
      );
    }
  }

  // Step 2: 1-pass majority smoothing on inland non-clearing tiles to remove 1-tile speckles
  const smoothed = new Uint8Array(biomeIndex);
  const counts = new Uint8Array(8);
  for (let y = 1; y < height - 1; y++) {
    const rowOff = y * width;
    const dy = y + 0.5 - ctx.cabinCenterY;
    for (let x = 1; x < width - 1; x++) {
      const idx = rowOff + x;
      const cur = biomeIndex[idx];
      if (cur === BIOME_OCEAN || cur === BIOME_HAUNTED_SHOALS) continue;
      if (coastalDist[idx] <= 2) continue;
      const dx = x + 0.5 - ctx.cabinCenterX;
      if (dx * dx + dy * dy <= ctx.clearingRadius * ctx.clearingRadius) continue;

      counts.fill(0);
      let sameCount = 0;
      for (let oy = -1; oy <= 1; oy++) {
        const nRow = (y + oy) * width;
        for (let ox = -1; ox <= 1; ox++) {
          const nb = biomeIndex[nRow + x + ox];
          if (nb >= 1 && nb <= 6) {
            counts[nb]++;
            if (nb === cur) sameCount++;
          }
        }
      }
      if (sameCount <= 3) {
        let bestB = cur;
        let bestC = sameCount;
        for (let b = 1; b <= 6; b++) {
          if (counts[b] > bestC) {
            bestC = counts[b];
            bestB = b;
          }
        }
        smoothed[idx] = bestB;
      }
    }
  }
  biomeIndex.set(smoothed);

  // Step 3: Minimum biome quota balancing across all 7 land biomes
  const baseMin = width <= 64 ? 120 : 180;
  const biomeCounts = new Int32Array(8);
  for (let i = 0; i < size; i++) {
    biomeCounts[biomeIndex[i]]++;
  }

  const minTargets = new Int32Array(8);
  for (let i = 0; i < LAND_BIOME_INDICES.length; i++) {
    const b = LAND_BIOME_INDICES[i];
    const shareTarget = Math.floor(totalLandTiles * defsByIndex[b].minAreaShare);
    minTargets[b] = Math.max(baseMin, shareTarget);
  }

  // Cap sum of targets safely below totalLandTiles in extreme edge cases
  let sumTargets = 0;
  for (let i = 0; i < LAND_BIOME_INDICES.length; i++) {
    sumTargets += minTargets[LAND_BIOME_INDICES[i]];
  }
  if (sumTargets > totalLandTiles * 0.85 && sumTargets > 0) {
    const scale = (totalLandTiles * 0.85) / sumTargets;
    for (let i = 0; i < LAND_BIOME_INDICES.length; i++) {
      const b = LAND_BIOME_INDICES[i];
      minTargets[b] = Math.max(60, Math.floor(minTargets[b] * scale));
    }
  }

  const queue = new Int32Array(size);
  const visited = new Uint8Array(size);

  for (let i = 0; i < LAND_BIOME_INDICES.length; i++) {
    const targetBiome = LAND_BIOME_INDICES[i];
    if (biomeCounts[targetBiome] >= minTargets[targetBiome]) continue;

    visited.fill(0);
    let qHead = 0;
    let qTail = 0;

    // Seed BFS from existing tiles of targetBiome (or best-scoring candidate tile if 0 exist)
    if (biomeCounts[targetBiome] > 0) {
      for (let idx = 0; idx < size; idx++) {
        if (biomeIndex[idx] === targetBiome) {
          visited[idx] = 1;
          queue[qTail++] = idx;
        }
      }
    } else {
      const def = defsByIndex[targetBiome];
      let bestIdx = -1;
      let bestScore = Infinity;

      for (let y = 0; y < height; y++) {
        const rowOff = y * width;
        const dy = y + 0.5 - ctx.cabinCenterY;
        for (let x = 0; x < width; x++) {
          const idx = rowOff + x;
          const curB = biomeIndex[idx];
          if (curB === BIOME_OCEAN) continue;
          const dx = x + 0.5 - ctx.cabinCenterX;
          const dist = Math.hypot(dx, dy);
          if (dist <= ctx.clearingRadius) continue;
          if (targetBiome !== BIOME_HAUNTED_SHOALS && coastalDist[idx] <= 1) continue;
          if (biomeCounts[curB] <= minTargets[curB] + 8) continue;

          const normRing = Math.min(1, dist * invMaxDist);
          const angle = Math.atan2(dy, dx);
          const score =
            rangePenalty(normRing, def.ringMin, def.ringMax) * 2.0 +
            rangePenalty(elevation[idx], def.elevRange[0], def.elevRange[1]) +
            rangePenalty(moisture[idx], def.moistureRange[0], def.moistureRange[1]) +
            rangePenalty(spookiness[idx], def.spookinessRange[0], def.spookinessRange[1]) +
            (angleDiff(angle, sectorAngles[targetBiome]) / Math.PI) * 0.6;

          if (score < bestScore) {
            bestScore = score;
            bestIdx = idx;
          }
        }
      }

      if (bestIdx >= 0) {
        const prevB = biomeIndex[bestIdx];
        biomeCounts[prevB]--;
        biomeIndex[bestIdx] = targetBiome;
        biomeCounts[targetBiome]++;
        visited[bestIdx] = 1;
        queue[qTail++] = bestIdx;
      }
    }

    // Grow contiguous patch outward by borrowing only from biomes with surplus above quota
    while (qHead < qTail && biomeCounts[targetBiome] < minTargets[targetBiome]) {
      const curr = queue[qHead++];
      const cx = curr % width;
      const cy = (curr / width) | 0;

      const neighbors = [
        cx > 0 ? curr - 1 : -1,
        cx + 1 < width ? curr + 1 : -1,
        cy > 0 ? curr - width : -1,
        cy + 1 < height ? curr + width : -1,
      ];

      for (let n = 0; n < 4; n++) {
        const nIdx = neighbors[n];
        if (nIdx < 0 || visited[nIdx] !== 0) continue;
        visited[nIdx] = 1;

        const nb = biomeIndex[nIdx];
        if (nb === BIOME_OCEAN) continue;

        const nx = nIdx % width;
        const ny = (nIdx / width) | 0;
        const dist = Math.hypot(nx + 0.5 - ctx.cabinCenterX, ny + 0.5 - ctx.cabinCenterY);
        if (dist <= ctx.clearingRadius && targetBiome !== BIOME_PINE_WOODS) continue;
        if (targetBiome !== BIOME_HAUNTED_SHOALS && coastalDist[nIdx] <= 1) continue;

        if (nb !== targetBiome && biomeCounts[nb] > minTargets[nb] + 4) {
          biomeCounts[nb]--;
          biomeIndex[nIdx] = targetBiome;
          biomeCounts[targetBiome]++;
          queue[qTail++] = nIdx;
          if (biomeCounts[targetBiome] >= minTargets[targetBiome]) break;
        } else {
          // Still traverse through non-stealable land so BFS can reach adjacent surplus biomes
          queue[qTail++] = nIdx;
        }
      }
    }
  }

  // Step 4: Write final TerrainId, moveCost, and fertile loam flags from biomeIndex
  let cliffBudget = Math.floor(totalLandTiles * 0.006);
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const idx = rowOff + x;
      const b = biomeIndex[idx];
      if (b === BIOME_OCEAN) {
        const t = grid.terrainId[idx] === TerrainId.SHALLOW_WATER
          ? TerrainId.SHALLOW_WATER
          : TerrainId.DEEP_OCEAN;
        grid.terrainId[idx] = t;
        grid.moveCost[idx] = MOVE_COST_IMPASSABLE;
        continue;
      }

      const terrain = terrainForBiome(b, elevation[idx]);
      grid.terrainId[idx] = terrain;
      grid.moveCost[idx] = moveCostForTerrain(terrain);
      if (terrain === TerrainId.PUMPKIN_LOAM) {
        grid.tileFlags[idx] |= TILE_FLAG_FERTILE_LOAM;
      } else {
        grid.tileFlags[idx] &= ~TILE_FLAG_FERTILE_LOAM;
      }
    }
  }

  // Optional rare decorative CLIFF_ROCK peaks strictly inside Obsidian Crags where all 8 neighbors
  // are walkable BASALT_CRAG (topologically guaranteed to never disconnect walkability).
  for (let y = 2; y < height - 2 && cliffBudget > 0; y++) {
    const rowOff = y * width;
    for (let x = 2; x < width - 2 && cliffBudget > 0; x++) {
      const idx = rowOff + x;
      if (biomeIndex[idx] !== BIOME_OBSIDIAN_CRAGS) continue;
      if (elevation[idx] < 0.91 || coastalDist[idx] < 4) continue;

      let allBasalt = true;
      for (let oy = -1; oy <= 1 && allBasalt; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          if (ox === 0 && oy === 0) continue;
          if (grid.terrainId[(y + oy) * width + (x + ox)] !== TerrainId.BASALT_CRAG) {
            allBasalt = false;
            break;
          }
        }
      }
      if (allBasalt) {
        grid.terrainId[idx] = TerrainId.CLIFF_ROCK;
        grid.moveCost[idx] = MOVE_COST_IMPASSABLE;
        cliffBudget--;
      }
    }
  }
}
