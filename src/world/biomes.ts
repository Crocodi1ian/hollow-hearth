import type { BiomeDef } from '../content/biomes.ts';
import type { ContentRegistries } from '../content/registry.ts';
import type { SeededRng } from '../core/prng.ts';
import type { BiomeId } from '../core/types.ts';
import { isFreshwaterTerrainId, isLandTerrain } from './autotile.ts';
import type { OpenSimplex2S } from './noise.ts';
import {
  BIOME_INDEX_TO_ID,
  CHUNK_SIZE,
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

export const CLIFF_SLOPE_THRESHOLD = 0.58;
export const SWITCHBACK_MAX_SLOPE = 0.42;

const LAND_BIOME_INDICES: readonly number[] = [1, 2, 3, 4, 5, 6, 7];

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function biomeIdToIndex(id: BiomeId): number {
  const idx = BIOME_INDEX_TO_ID.indexOf(id);
  return idx >= 0 ? idx : 0;
}

export function terrainForBiome(biomeIndex: number, elevation: number): TerrainIdValue {
  switch (biomeIndex) {
    case BIOME_OCEAN:
      return elevation < -0.85 ? TerrainId.DEEP_OCEAN : TerrainId.SHALLOW_WATER;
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

export function moveCostForTerrain(terrain: number, slope = 0): number {
  switch (terrain) {
    case TerrainId.DEEP_OCEAN:
    case TerrainId.SHALLOW_WATER:
    case TerrainId.CLIFF_ROCK:
    case TerrainId.FRESHWATER_POND:
      return MOVE_COST_IMPASSABLE;
    case TerrainId.SHOALS_BEACH:
    case TerrainId.BASALT_CRAG:
      return MOVE_COST_ROUGH;
    case TerrainId.MARSH_BOG:
      return MOVE_COST_BOG;
    case TerrainId.SWITCHBACK_RAMP:
      return MOVE_COST_NORMAL;
    default: {
      const hillStep = slope > 0.34 ? 1 : 0;
      return Math.min(MOVE_COST_ROUGH, MOVE_COST_NORMAL + hillStep);
    }
  }
}

export interface OrganicBiomeContext {
  readonly cabinCenterX: number;
  readonly cabinCenterY: number;
  readonly plateauRadius: number;
  readonly pineCorridorAngle: number;
  readonly sedimentDeposit: Float32Array;
  readonly climateNoise: OpenSimplex2S;
}

/**
 * Pass 6A Organic Non-Pie Biome Classification:
 * Replaces Rev 3's 6x60° radial pie slices with physical elevation + slope + moisture +
 * erosion sediment + flowAccum + coastal/spookiness + solar aspect geography,
 * followed by majority speckle-smoothing and landform-aware minimum biome quotas
 * guaranteeing all 7 surface biomes exist cleanly on every seed.
 */
export function classifyOrganicIslandBiomes(
  grid: WorldGrid,
  ctx: OrganicBiomeContext,
  content: ContentRegistries,
  _rng: SeededRng,
): void {
  const {
    width,
    height,
    elevation,
    slope,
    moisture,
    spookiness,
    flowAccum,
    coastalDist,
    biomeIndex,
    terrainId,
    moveCost,
    tileFlags,
  } = grid;
  const size = width * height;

  const defsByIndex: BiomeDef[] = new Array(8);
  for (const def of content.biomes.all()) {
    defsByIndex[def.index] = def;
  }

  let totalLandTiles = 0;

  // Step 1: Pure Landform, Hydrology & Climate Classification (zero radial pie wedges!)
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    const dyCabin = y + 0.5 - ctx.cabinCenterY;
    for (let x = 0; x < width; x++) {
      const idx = rowOff + x;
      const t = terrainId[idx];
      if (t <= TerrainId.SHALLOW_WATER) {
        biomeIndex[idx] = BIOME_OCEAN;
        continue;
      }

      totalLandTiles++;
      const dxCabin = x + 0.5 - ctx.cabinCenterX;
      const distCabin = Math.hypot(dxCabin, dyCabin);

      // 1. Sheltered Whispering Pine Woods central Cabin Plateau
      if (distCabin <= ctx.plateauRadius + 0.8) {
        biomeIndex[idx] = BIOME_PINE_WOODS;
        continue;
      }

      const h = elevation[idx];
      const sl = slope[idx];
      const m = moisture[idx];
      const sp = spookiness[idx];
      const cd = coastalDist[idx];
      const sed = ctx.sedimentDeposit[idx];
      const fa = flowAccum[idx];

      // 2. Windward Sea Cliffs vs Leeward Sandy Coves (Haunted Shoals)
      if (cd <= 2) {
        if (h >= 3.2) {
          biomeIndex[idx] = BIOME_OBSIDIAN_CRAGS;
        } else {
          biomeIndex[idx] = BIOME_HAUNTED_SHOALS;
        }
        continue;
      }
      if (cd === 3 && h < 1.05 && sl < 0.34) {
        biomeIndex[idx] = BIOME_HAUNTED_SHOALS;
        continue;
      }

      // 3. Obsidian Mountain Spine & Rocky Basalt Highlands (strictly high/steep geography!)
      if (h >= 5.6 || (h >= 4.6 && sl >= 0.36)) {
        biomeIndex[idx] = BIOME_OBSIDIAN_CRAGS;
        continue;
      }

      // 4. Natural pine woodland corridor extending toward Day-1 Hollow Hearth Stump (r = 12..17)
      if (distCabin <= 16.5 && h >= 1.5 && h <= 5.5) {
        const ang = Math.atan2(dyCabin, dxCabin);
        let dAng = ang - ctx.pineCorridorAngle;
        while (dAng > Math.PI) dAng -= Math.PI * 2;
        while (dAng < -Math.PI) dAng += Math.PI * 2;
        if (Math.abs(dAng) < 0.32 && m < 0.72) {
          biomeIndex[idx] = BIOME_PINE_WOODS;
          continue;
        }
      }

      // 5. Evaluate continuous physical suitability scores for the 5 lowland/hill biomes
      // Solar south-facing slope aspect (positive when sloping down toward +y sun)
      const southAspect =
        y + 1 < height && y > 0
          ? clamp((elevation[(y - 1) * width + x] - elevation[(y + 1) * width + x]) * 0.5, -1, 1)
          : 0;
      const regionalWarmth = ctx.climateNoise.fbm01(x * 0.04 + 7.3, y * 0.04 - 5.1, 2, 2.0, 0.5);

      // Misty Saltmarsh: wet lowlands & stream deltas
      const marshScore =
        (m >= 0.52 ? (m - 0.52) * 3.0 : -0.8) +
        (h <= 2.3 ? (2.3 - h) * 0.75 : -(h - 2.3) * 0.9) +
        (sl <= 0.28 ? 0.45 : -sl * 1.4) +
        (cd <= 6 ? 0.35 : 0);

      // Pumpkin Patch Hollow: fertile alluvial valley basins & gentle meadows
      const alluvialBonus = Math.min(0.85, sed * 4.5 + (fa >= 6 ? 0.35 : 0));
      const hollowScore =
        alluvialBonus +
        (h >= 0.9 && h <= 3.7 ? 0.85 - Math.abs(h - 2.2) * 0.35 : -0.7) +
        (sl <= 0.3 ? 0.65 - sl * 1.2 : -0.8) +
        (m >= 0.32 && m <= 0.68 ? 0.45 : -0.3) +
        (regionalWarmth - 0.45) * 0.6;

      // Cinder Orchard: warm, sun-facing dry upland hillsides
      const orchardScore =
        (h >= 2.3 && h <= 6.2 ? 0.95 - Math.abs(h - 4.0) * 0.25 : -0.8) +
        (m <= 0.52 ? (0.52 - m) * 2.4 : -(m - 0.52) * 2.0) +
        southAspect * 0.65 +
        (regionalWarmth - 0.42) * 1.1;

      // Moonlit Graveyard: atmospheric spooky elevated knolls & mist-trapped saddles
      const graveyardScore =
        (sp >= 0.48 ? (sp - 0.48) * 3.2 : -0.9) +
        (h >= 1.6 && h <= 5.8 ? 0.55 : -0.5) +
        (0.5 - regionalWarmth) * 0.65;

      // Whispering Pine Woods: cool mid-elevation ridges & evergreen slopes
      const pineScore =
        (h >= 1.8 && h <= 5.8 ? 0.75 - Math.abs(h - 3.4) * 0.2 : -0.5) +
        (m >= 0.35 && m <= 0.68 ? 0.45 : 0) +
        (sp <= 0.5 ? 0.35 : -0.25) +
        (distCabin <= 18 ? 0.35 : 0);

      let bestB = BIOME_PINE_WOODS;
      let bestS = pineScore;
      if (hollowScore > bestS) {
        bestS = hollowScore;
        bestB = BIOME_PUMPKIN_HOLLOW;
      }
      if (marshScore > bestS) {
        bestS = marshScore;
        bestB = BIOME_SALTMARSH;
      }
      if (orchardScore > bestS) {
        bestS = orchardScore;
        bestB = BIOME_CINDER_ORCHARD;
      }
      if (graveyardScore > bestS) {
        bestS = graveyardScore;
        bestB = BIOME_GRAVEYARD;
      }

      biomeIndex[idx] = bestB;
    }
  }

  // Step 2: 1-pass majority smoothing on non-clearing inland tiles to eliminate 1-tile speckles
  const smoothed = new Uint8Array(biomeIndex);
  const counts = new Uint8Array(8);
  const clearRSq = (ctx.plateauRadius + 0.8) * (ctx.plateauRadius + 0.8);

  for (let y = 1; y < height - 1; y++) {
    const rowOff = y * width;
    const dy = y + 0.5 - ctx.cabinCenterY;
    for (let x = 1; x < width - 1; x++) {
      const idx = rowOff + x;
      const cur = biomeIndex[idx];
      if (cur === BIOME_OCEAN || cur === BIOME_HAUNTED_SHOALS) continue;
      if (coastalDist[idx] <= 2 || elevation[idx] >= 6.4) continue;
      const dx = x + 0.5 - ctx.cabinCenterX;
      if (dx * dx + dy * dy <= clearRSq) continue;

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

  // Step 3: Landform-aware minimum biome quota balancing guaranteeing all 7 surface biomes
  const baseMin = width <= 64 ? 95 : 140;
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

  let sumTargets = 0;
  for (let i = 0; i < LAND_BIOME_INDICES.length; i++) {
    sumTargets += minTargets[LAND_BIOME_INDICES[i]];
  }
  if (sumTargets > totalLandTiles * 0.82 && sumTargets > 0) {
    const scale = (totalLandTiles * 0.82) / sumTargets;
    for (let i = 0; i < LAND_BIOME_INDICES.length; i++) {
      const b = LAND_BIOME_INDICES[i];
      minTargets[b] = Math.max(55, Math.floor(minTargets[b] * scale));
    }
  }

  const queue = new Int32Array(size);
  const visited = new Uint8Array(size);

  const scoreSeedForBiome = (idx: number, b: number): number => {
    const h = elevation[idx];
    const m = moisture[idx];
    const sp = spookiness[idx];
    const sl = slope[idx];
    const cd = coastalDist[idx];
    switch (b) {
      case BIOME_OBSIDIAN_CRAGS:
        return h * 3.0 + sl * 4.0;
      case BIOME_HAUNTED_SHOALS:
        return (cd <= 2 ? 12 : -cd * 2) - h * 2.0 - sl * 4.0;
      case BIOME_SALTMARSH:
        return m * 6.0 - h * 1.6 - sl * 3.0;
      case BIOME_PUMPKIN_HOLLOW:
        return ctx.sedimentDeposit[idx] * 8.0 + (3.2 - Math.abs(h - 2.2)) * 1.8 - sl * 4.0;
      case BIOME_CINDER_ORCHARD:
        return (1 - m) * 5.0 + (4.5 - Math.abs(h - 4.0)) * 1.4;
      case BIOME_GRAVEYARD:
        return sp * 7.0 + (3.5 - Math.abs(h - 3.2));
      default:
        return (3.5 - Math.abs(h - 3.0)) + m * 1.5;
    }
  };

  for (let i = 0; i < LAND_BIOME_INDICES.length; i++) {
    const targetBiome = LAND_BIOME_INDICES[i];
    if (biomeCounts[targetBiome] >= minTargets[targetBiome]) continue;

    // For Obsidian Crags, always expand strictly onto the highest remaining ridges (never flat plains!)
    if (targetBiome === BIOME_OBSIDIAN_CRAGS) {
      const highCandidates: Array<{ idx: number; h: number }> = [];
      for (let y = 0; y < height; y++) {
        const rowOff = y * width;
        const dy = y + 0.5 - ctx.cabinCenterY;
        for (let x = 0; x < width; x++) {
          const idx = rowOff + x;
          const curB = biomeIndex[idx];
          if (curB === BIOME_OCEAN || curB === BIOME_OBSIDIAN_CRAGS) continue;
          if (coastalDist[idx] <= 1) continue;
          const dx = x + 0.5 - ctx.cabinCenterX;
          if (dx * dx + dy * dy <= clearRSq) continue;
          highCandidates.push({ idx, h: elevation[idx] });
        }
      }
      highCandidates.sort((a, b) => b.h - a.h);
      for (let k = 0; k < highCandidates.length && biomeCounts[BIOME_OBSIDIAN_CRAGS] < minTargets[BIOME_OBSIDIAN_CRAGS]; k++) {
        const idx = highCandidates[k].idx;
        const curB = biomeIndex[idx];
        if (biomeCounts[curB] <= minTargets[curB] + 4) continue;
        biomeCounts[curB]--;
        biomeIndex[idx] = BIOME_OBSIDIAN_CRAGS;
        biomeCounts[BIOME_OBSIDIAN_CRAGS]++;
      }
      continue;
    }

    visited.fill(0);
    let qHead = 0;
    let qTail = 0;

    if (biomeCounts[targetBiome] > 0) {
      for (let idx = 0; idx < size; idx++) {
        if (biomeIndex[idx] === targetBiome) {
          visited[idx] = 1;
          queue[qTail++] = idx;
        }
      }
    } else {
      let bestIdx = -1;
      let bestScore = -Infinity;
      for (let y = 0; y < height; y++) {
        const rowOff = y * width;
        const dy = y + 0.5 - ctx.cabinCenterY;
        for (let x = 0; x < width; x++) {
          const idx = rowOff + x;
          const curB = biomeIndex[idx];
          if (curB === BIOME_OCEAN) continue;
          const dx = x + 0.5 - ctx.cabinCenterX;
          if (dx * dx + dy * dy <= clearRSq) continue;
          if (targetBiome !== BIOME_HAUNTED_SHOALS && coastalDist[idx] <= 1) continue;
          if (biomeCounts[curB] <= minTargets[curB] + 6) continue;
          const sc = scoreSeedForBiome(idx, targetBiome);
          if (sc > bestScore) {
            bestScore = sc;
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

    while (qHead < qTail && biomeCounts[targetBiome] < minTargets[targetBiome]) {
      const curr = queue[qHead++];
      const cx = curr % width;
      const cy = (curr / width) | 0;

      for (let dir = 0; dir < 4; dir++) {
        const nx = dir === 0 ? cx - 1 : dir === 1 ? cx + 1 : cx;
        const ny = dir === 2 ? cy - 1 : dir === 3 ? cy + 1 : cy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const nIdx = ny * width + nx;
        if (visited[nIdx] !== 0) continue;
        visited[nIdx] = 1;

        const nb = biomeIndex[nIdx];
        if (nb === BIOME_OCEAN) continue;

        const dx = nx + 0.5 - ctx.cabinCenterX;
        const dy = ny + 0.5 - ctx.cabinCenterY;
        if (dx * dx + dy * dy <= clearRSq && targetBiome !== BIOME_PINE_WOODS) continue;
        if (targetBiome !== BIOME_HAUNTED_SHOALS && coastalDist[nIdx] <= 1) continue;
        // Never flatten high Obsidian peaks into lowland marshes/hollows
        if (nb === BIOME_OBSIDIAN_CRAGS && elevation[nIdx] >= 6.8 && targetBiome !== BIOME_OBSIDIAN_CRAGS) {
          continue;
        }

        if (nb !== targetBiome && biomeCounts[nb] > minTargets[nb] + 4) {
          biomeCounts[nb]--;
          biomeIndex[nIdx] = targetBiome;
          biomeCounts[targetBiome]++;
          queue[qTail++] = nIdx;
          if (biomeCounts[targetBiome] >= minTargets[targetBiome]) break;
        } else {
          queue[qTail++] = nIdx;
        }
      }
    }
  }

  // Step 4: Write final TerrainId, moveCost, and TILE_FLAG_FERTILE_LOAM while preserving hydrology & ramps
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    const dy = y + 0.5 - ctx.cabinCenterY;
    for (let x = 0; x < width; x++) {
      const idx = rowOff + x;
      const existingT = terrainId[idx];

      // Preserve ocean & freshwater streams/ponds intact
      if (existingT <= TerrainId.SHALLOW_WATER) {
        biomeIndex[idx] = BIOME_OCEAN;
        moveCost[idx] = MOVE_COST_IMPASSABLE;
        continue;
      }
      if (isFreshwaterTerrainId(existingT)) {
        tileFlags[idx] &= ~TILE_FLAG_FERTILE_LOAM;
        continue;
      }
      if (existingT === TerrainId.SWITCHBACK_RAMP) {
        moveCost[idx] = MOVE_COST_NORMAL;
        continue;
      }

      const b = biomeIndex[idx];
      const dx = x + 0.5 - ctx.cabinCenterX;
      const inClearing = dx * dx + dy * dy <= clearRSq;
      const sl = slope[idx];

      // Steep terrain (slope > 0.58) becomes impassable CLIFF_ROCK (except protected flat clearing)
      if (!inClearing && sl > CLIFF_SLOPE_THRESHOLD) {
        terrainId[idx] = TerrainId.CLIFF_ROCK;
        moveCost[idx] = MOVE_COST_IMPASSABLE;
        tileFlags[idx] &= ~TILE_FLAG_FERTILE_LOAM;
        continue;
      }

      const terrain = terrainForBiome(b, elevation[idx]);
      terrainId[idx] = terrain;
      moveCost[idx] = moveCostForTerrain(terrain, sl);
      if (terrain === TerrainId.PUMPKIN_LOAM) {
        tileFlags[idx] |= TILE_FLAG_FERTILE_LOAM;
      } else {
        tileFlags[idx] &= ~TILE_FLAG_FERTILE_LOAM;
      }
    }
  }
}

/**
 * Pass 6B: Populates continuous local `temperature`, clustered forest `canopyDensity`
 * (dense groves + sun-dappled glades), initial `wetness` (stream halos, tides, marsh),
 * and coarse orographic wind field (`windGridX`, `windGridZ`) deflected around Obsidian peaks.
 */
export function computeClimateCanopyAndWind(
  grid: WorldGrid,
  cabinCenterX: number,
  cabinCenterY: number,
  climateNoise: OpenSimplex2S,
  canopyNoise: OpenSimplex2S,
): void {
  const {
    width,
    height,
    elevation,
    slope,
    waterDepth,
    moisture,
    biomeIndex,
    terrainId,
    temperature,
    wetness,
    canopyDensity,
    windGridW,
    windGridH,
    windGridX,
    windGridZ,
  } = grid;

  // 1. Temperature (-6..+24°C), Canopy Density (0..255), and initial Wetness (0..1)
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    const dyCabin = y + 0.5 - cabinCenterY;
    for (let x = 0; x < width; x++) {
      const idx = rowOff + x;
      const h = elevation[idx];
      const t = terrainId[idx];
      const b = biomeIndex[idx];

      // Altitude lapse rate (-0.55°C per meter) + biome thermal signature
      const localVar = climateNoise.fbm2D(x * 0.05, y * 0.05, 2, 2.0, 0.5) * 1.4;
      let temp = 15.2 - 0.55 * Math.max(0, h) + localVar;
      if (b === BIOME_CINDER_ORCHARD) temp += 1.8;
      else if (b === BIOME_SALTMARSH || b === BIOME_GRAVEYARD) temp -= 1.4;
      else if (b === BIOME_OCEAN) temp = 10.5 + localVar * 0.5;
      temperature[idx] = clamp(temp, -6.0, 24.0);

      // Initial wetness: high along streams/ponds, tidal beaches, and saltmarsh
      let wet = moisture[idx] * 0.45;
      if (t <= TerrainId.SHALLOW_WATER || waterDepth[idx] > 0) {
        wet = 1.0;
      } else if (b === BIOME_SALTMARSH) {
        wet = clamp(0.62 + moisture[idx] * 0.3, 0, 1);
      } else if (b === BIOME_HAUNTED_SHOALS && h < 0.75) {
        wet = clamp(0.55 + (0.75 - h) * 0.45, 0, 1);
      } else if (b === BIOME_CINDER_ORCHARD || b === BIOME_OBSIDIAN_CRAGS) {
        wet = clamp(moisture[idx] * 0.32, 0.08, 0.45);
      }
      wetness[idx] = clamp(wet, 0, 1);

      // Layered forest canopy density (dense groves + sun-dappled glades)
      if (!isLandTerrain(t) || isFreshwaterTerrainId(t) || t === TerrainId.CLIFF_ROCK || t === TerrainId.SWITCHBACK_RAMP) {
        canopyDensity[idx] = 0;
        continue;
      }
      const dxCabin = x + 0.5 - cabinCenterX;
      const distCabin = Math.hypot(dxCabin, dyCabin);
      if (distCabin < 5.2) {
        canopyDensity[idx] = 0;
        continue;
      }

      // Multi-scale grove/glade modulation: clusters trees into lush groves with open sunlit clearings
      const groveFbm = canopyNoise.fbm2D(x * 0.085 + 13.2, y * 0.085 - 8.4, 3, 2.0, 0.5);
      const gladeDetail = canopyNoise.noise2D(x * 0.22 - 3.7, y * 0.22 + 11.1);
      const rawGrove = clamp((groveFbm + 0.18 + gladeDetail * 0.08) / 0.36, 0, 1);
      const groveSignal = rawGrove * rawGrove * (3 - 2 * rawGrove);

      let biomeCanopyMax = 0;
      switch (b) {
        case BIOME_PINE_WOODS:
          biomeCanopyMax = 250;
          break;
        case BIOME_CINDER_ORCHARD:
          biomeCanopyMax = 235;
          break;
        case BIOME_GRAVEYARD:
          biomeCanopyMax = 185;
          break;
        case BIOME_PUMPKIN_HOLLOW:
          biomeCanopyMax = 170;
          break;
        case BIOME_SALTMARSH:
          biomeCanopyMax = 125;
          break;
        case BIOME_OBSIDIAN_CRAGS:
          biomeCanopyMax = slope[idx] < 0.35 && h < 8.5 ? 65 : 0;
          break;
        case BIOME_HAUNTED_SHOALS:
          biomeCanopyMax = 45;
          break;
        default:
          biomeCanopyMax = 0;
          break;
      }

      const cabinRimFade = distCabin < 8.5 ? clamp((distCabin - 5.2) / 3.3, 0, 1) : 1;
      canopyDensity[idx] = Math.round(clamp(groveSignal * biomeCanopyMax * cabinRimFade, 0, 255));
    }
  }

  // Boost wetness gently within r <= 3 of every freshwater tile for lush riverbanks
  for (let y = 5; y < height - 5; y++) {
    const rowOff = y * width;
    for (let x = 5; x < width - 5; x++) {
      if (waterDepth[rowOff + x] <= 0) continue;
      for (let oy = -3; oy <= 3; oy++) {
        const ny = y + oy;
        if (ny < 0 || ny >= height) continue;
        const nRow = ny * width;
        for (let ox = -3; ox <= 3; ox++) {
          const nx = x + ox;
          if (nx < 0 || nx >= width) continue;
          const d = Math.hypot(ox, oy);
          if (d <= 3.1) {
            const targetW = 0.92 - d * 0.15;
            const nIdx = nRow + nx;
            if (targetW > wetness[nIdx]) wetness[nIdx] = targetW;
          }
        }
      }
    }
  }

  // 2. Coarse Orographic Wind Field (windGridW x windGridH = chunksX*2 x chunksY*2)
  // Prevailing autumn NW -> SE breeze deflected smoothly around high Obsidian Mountain peaks
  const baseWx = 0.78;
  const baseWz = 0.62;
  const cellTiles = CHUNK_SIZE / 2; // 8 tiles per wind cell

  for (let wy = 0; wy < windGridH; wy++) {
    const ty0 = Math.min(height - 1, wy * cellTiles);
    const ty1 = Math.min(height - 1, ty0 + cellTiles - 1);
    const wRow = wy * windGridW;

    for (let wx = 0; wx < windGridW; wx++) {
      const tx0 = Math.min(width - 1, wx * cellTiles);
      const tx1 = Math.min(width - 1, tx0 + cellTiles - 1);

      let sumH = 0;
      let maxH = 0;
      let sumGx = 0;
      let sumGz = 0;
      let count = 0;

      for (let ty = ty0; ty <= ty1; ty++) {
        const rOff = ty * width;
        const rUp = Math.max(0, ty - 1) * width;
        const rDn = Math.min(height - 1, ty + 1) * width;
        for (let tx = tx0; tx <= tx1; tx++) {
          const h = elevation[rOff + tx];
          if (h > 0) {
            sumH += h;
            if (h > maxH) maxH = h;
          }
          const xL = tx > 0 ? tx - 1 : 0;
          const xR = tx + 1 < width ? tx + 1 : width - 1;
          sumGx += 0.5 * (elevation[rOff + xR] - elevation[rOff + xL]);
          sumGz += 0.5 * (elevation[rDn + tx] - elevation[rUp + tx]);
          count++;
        }
      }

      const avgH = count > 0 ? sumH / count : 0;
      const effH = avgH * 0.6 + maxH * 0.4;
      const gx = count > 0 ? sumGx / count : 0;
      const gz = count > 0 ? sumGz / count : 0;
      const gradMag = Math.hypot(gx, gz);

      let ux = baseWx;
      let uz = baseWz;

      if (gradMag > 0.03 && effH > 2.0) {
        const nx = gx / gradMag;
        const nz = gz / gradMag;
        const dot = ux * nx + uz * nz;

        // Wind hitting an upslope peak deflects tangentially around the ridge
        const deflectStrength = clamp((effH - 2.0) / 7.0, 0, 0.9) * clamp(gradMag * 2.2, 0, 1);
        if (dot > 0) {
          const txDir = -nz;
          const tzDir = nx;
          const sideSign = ux * txDir + uz * tzDir >= 0 ? 1 : -1;
          ux = ux - nx * dot * deflectStrength + txDir * sideSign * dot * deflectStrength * 0.8;
          uz = uz - nz * dot * deflectStrength + tzDir * sideSign * dot * deflectStrength * 0.8;
        } else {
          // Leeward shelter behind mountain ridge softens wind slightly
          const leeDamp = 1 - deflectStrength * 0.38;
          ux *= leeDamp;
          uz *= leeDamp;
        }
      }

      // Ridge crest speedup on exposed mountain summits
      const crestBoost = effH > 6.0 ? 1 + clamp((effH - 6.0) * 0.045, 0, 0.38) : 1;
      windGridX[wRow + wx] = ux * crestBoost;
      windGridZ[wRow + wx] = uz * crestBoost;
    }
  }
}
