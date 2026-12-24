import type { ContentRegistries } from '../content/registry.ts';
import { SeededRng } from '../core/prng.ts';
import type { ObstacleKind, ShrineId, TileCoord } from '../core/types.ts';
import {
  computeAllPathWallMasks,
  computeDualShoreMask,
  isLandTerrain,
  isWalkableTerrainId,
} from './autotile.ts';
import {
  BIOME_HAUNTED_SHOALS,
  BIOME_OCEAN,
  BIOME_PINE_WOODS,
  biomeIdToIndex,
  classifyAndBalanceIslandBiomes,
  moveCostForTerrain,
} from './biomes.ts';
import { stampWardField } from './fogField.ts';
import { OpenSimplex2S } from './noise.ts';
import {
  allocateWorldGrid,
  BIOME_INDEX_TO_ID,
  DIRTY_FOG,
  DIRTY_NAV,
  DIRTY_TERRAIN,
  MOVE_COST_IMPASSABLE,
  MOVE_COST_NORMAL,
  MOVE_COST_ROUGH,
  TerrainId,
  TILE_FLAG_PIER,
  TILE_FLAG_RECLAIMED_EVER,
  type GeneratedObstaclePlacement,
  type GeneratedShrinePlacement,
  type GeneratedWorldData,
  type WorldConfig,
  type WorldGrid,
} from './types.ts';

const DEEP_OCEAN_MOAT_WIDTH = 5;
const CABIN_CLEARING_RADIUS = 9.0;
const INITIAL_HAVEN_RADIUS = 11.0;
const MIN_ISLET_TILES = 12;
const SHRINE_MIN_SPACING = 12;
const OBSTACLE_POISSON_MIN_DIST = 3.2;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Multi-source BFS from all water tiles populating `grid.coastalDist`.
 * Water tiles get `0`; coastline land tiles directly adjacent to water get `1`, etc.
 */
function computeCoastalDistanceField(grid: WorldGrid): void {
  const { width, height, terrainId, coastalDist } = grid;
  const size = width * height;
  coastalDist.fill(255);

  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;

  for (let i = 0; i < size; i++) {
    if (terrainId[i] <= TerrainId.SHALLOW_WATER) {
      coastalDist[i] = 0;
      queue[tail++] = i;
    }
  }

  while (head < tail) {
    const curr = queue[head++];
    const nextDist = coastalDist[curr] + 1;
    if (nextDist >= 255) continue;
    const cx = curr % width;
    const cy = (curr / width) | 0;

    if (cx > 0) {
      const n = curr - 1;
      if (coastalDist[n] > nextDist) {
        coastalDist[n] = nextDist;
        queue[tail++] = n;
      }
    }
    if (cx + 1 < width) {
      const n = curr + 1;
      if (coastalDist[n] > nextDist) {
        coastalDist[n] = nextDist;
        queue[tail++] = n;
      }
    }
    if (cy > 0) {
      const n = curr - width;
      if (coastalDist[n] > nextDist) {
        coastalDist[n] = nextDist;
        queue[tail++] = n;
      }
    }
    if (cy + 1 < height) {
      const n = curr + width;
      if (coastalDist[n] > nextDist) {
        coastalDist[n] = nextDist;
        queue[tail++] = n;
      }
    }
  }
}

/** Ensures every water tile bordering land is SHALLOW_WATER while preserving the 5-tile DEEP_OCEAN moat. */
function bandShallowWaterAroundCoast(grid: WorldGrid): void {
  const { width, height, terrainId, elevation } = grid;
  for (let y = DEEP_OCEAN_MOAT_WIDTH; y < height - DEEP_OCEAN_MOAT_WIDTH; y++) {
    const rowOff = y * width;
    for (let x = DEEP_OCEAN_MOAT_WIDTH; x < width - DEEP_OCEAN_MOAT_WIDTH; x++) {
      const idx = rowOff + x;
      if (terrainId[idx] !== TerrainId.DEEP_OCEAN) continue;
      if (
        isLandTerrain(terrainId[idx - 1]) ||
        isLandTerrain(terrainId[idx + 1]) ||
        isLandTerrain(terrainId[idx - width]) ||
        isLandTerrain(terrainId[idx + width])
      ) {
        terrainId[idx] = TerrainId.SHALLOW_WATER;
        elevation[idx] = Math.max(elevation[idx], 0.22);
      }
    }
  }
}

/** Carves a 3-tile-wide SHOALS_BEACH sandy causeway between two land tiles without violating the outer moat. */
function carveSandyCauseway(grid: WorldGrid, fromIdx: number, toIdx: number): void {
  const { width, height, terrainId, elevation, biomeIndex, moveCost } = grid;
  const x0 = fromIdx % width;
  const y0 = (fromIdx / width) | 0;
  const x1 = toIdx % width;
  const y1 = (toIdx / width) | 0;

  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1) * 2;
  const minCoord = DEEP_OCEAN_MOAT_WIDTH + 1;
  const maxX = width - DEEP_OCEAN_MOAT_WIDTH - 2;
  const maxY = height - DEEP_OCEAN_MOAT_WIDTH - 2;

  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const cx = Math.round(x0 + (x1 - x0) * t);
    const cy = Math.round(y0 + (y1 - y0) * t);

    for (let oy = -1; oy <= 1; oy++) {
      const ny = cy + oy;
      if (ny < minCoord || ny > maxY) continue;
      for (let ox = -1; ox <= 1; ox++) {
        const nx = cx + ox;
        if (nx < minCoord || nx > maxX) continue;
        const idx = ny * width + nx;
        if (!isWalkableTerrainId(terrainId[idx])) {
          terrainId[idx] = TerrainId.SHOALS_BEACH;
          biomeIndex[idx] = BIOME_HAUNTED_SHOALS;
          elevation[idx] = 0.32;
          moveCost[idx] = MOVE_COST_ROUGH;
        }
      }
    }
  }
}

/**
 * Pass 3: BFS from porchCoord across walkable land.
 * Submerges islets < 12 tiles into SHALLOW_WATER and auto-bridges peninsulas >= 12 tiles
 * with 3-tile-wide SHOALS_BEACH sandy causeways, guaranteeing >= 98% reachable landmass.
 */
function ensureLandConnectivity(grid: WorldGrid, porchCoord: TileCoord): void {
  const { width, height, terrainId, elevation, biomeIndex, moveCost } = grid;
  const size = width * height;
  const compId = new Int32Array(size);
  const queue = new Int32Array(size);

  const bfsMark = (startIdx: number, id: number): number[] => {
    const members: number[] = [];
    let head = 0;
    let tail = 0;
    compId[startIdx] = id;
    queue[tail++] = startIdx;

    while (head < tail) {
      const curr = queue[head++];
      members.push(curr);
      const cx = curr % width;
      const cy = (curr / width) | 0;

      if (cx > 0) {
        const n = curr - 1;
        if (compId[n] === 0 && isWalkableTerrainId(terrainId[n])) {
          compId[n] = id;
          queue[tail++] = n;
        }
      }
      if (cx + 1 < width) {
        const n = curr + 1;
        if (compId[n] === 0 && isWalkableTerrainId(terrainId[n])) {
          compId[n] = id;
          queue[tail++] = n;
        }
      }
      if (cy > 0) {
        const n = curr - width;
        if (compId[n] === 0 && isWalkableTerrainId(terrainId[n])) {
          compId[n] = id;
          queue[tail++] = n;
        }
      }
      if (cy + 1 < height) {
        const n = curr + width;
        if (compId[n] === 0 && isWalkableTerrainId(terrainId[n])) {
          compId[n] = id;
          queue[tail++] = n;
        }
      }
    }
    return members;
  };

  const porchIdx = porchCoord.ty * width + porchCoord.tx;
  const mainMembers = bfsMark(porchIdx, 1);

  const isBoundary = (idx: number): boolean => {
    const x = idx % width;
    const y = (idx / width) | 0;
    return (
      (x > 0 && !isWalkableTerrainId(terrainId[idx - 1])) ||
      (x + 1 < width && !isWalkableTerrainId(terrainId[idx + 1])) ||
      (y > 0 && !isWalkableTerrainId(terrainId[idx - width])) ||
      (y + 1 < height && !isWalkableTerrainId(terrainId[idx + width]))
    );
  };

  let mainBoundary = mainMembers.filter(isBoundary);
  let nextComp = 2;

  for (let i = 0; i < size; i++) {
    if (compId[i] !== 0 || !isWalkableTerrainId(terrainId[i])) continue;

    const members = bfsMark(i, nextComp++);
    if (members.length < MIN_ISLET_TILES) {
      // Submerge tiny disconnected islets into decorative shallow sea-stacks
      for (let m = 0; m < members.length; m++) {
        const idx = members[m];
        terrainId[idx] = TerrainId.SHALLOW_WATER;
        biomeIndex[idx] = BIOME_OCEAN;
        elevation[idx] = 0.24;
        moveCost[idx] = MOVE_COST_IMPASSABLE;
      }
      continue;
    }

    // Bridge disconnected peninsula >= 12 tiles via shortest 3-tile sandy causeway
    const compBoundary = members.filter(isBoundary);
    const srcList = compBoundary.length > 0 ? compBoundary : members;
    const dstList = mainBoundary.length > 0 ? mainBoundary : mainMembers;

    let bestA = dstList[0];
    let bestB = srcList[0];
    let bestDistSq = Infinity;

    for (let a = 0; a < dstList.length; a++) {
      const aIdx = dstList[a];
      const ax = aIdx % width;
      const ay = (aIdx / width) | 0;
      for (let b = 0; b < srcList.length; b++) {
        const bIdx = srcList[b];
        const dx = (bIdx % width) - ax;
        const dy = ((bIdx / width) | 0) - ay;
        const dSq = dx * dx + dy * dy;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestA = aIdx;
          bestB = bIdx;
        }
      }
    }

    carveSandyCauseway(grid, bestA, bestB);
    for (let m = 0; m < members.length; m++) {
      const mIdx = members[m];
      compId[mIdx] = 1;
      mainMembers.push(mIdx);
    }
    for (let b = 0; b < srcList.length; b++) {
      mainBoundary.push(srcList[b]);
    }
  }
}

/**
 * Checks the digital-topology simple-point condition on the 8-ring around (tx, ty):
 * if removing (tx, ty) yields <= 2 walkable/blocked transitions around its 8 neighbors,
 * placing an obstacle here CANNOT split a 1-tile corridor or disconnect local walkability.
 */
function canPlaceObstacleWithoutChokepoint(
  grid: WorldGrid,
  blocked: Uint8Array,
  tx: number,
  ty: number,
): boolean {
  const { width, height, terrainId } = grid;
  const ringOffsets: readonly [number, number][] = [
    [0, -1],
    [1, -1],
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
    [-1, 0],
    [-1, -1],
  ];

  let walkableCardinals = 0;
  let transitions = 0;
  let prevOpen = false;
  let firstOpen = false;

  for (let i = 0; i < 8; i++) {
    const nx = tx + ringOffsets[i][0];
    const ny = ty + ringOffsets[i][1];
    let open = false;
    if (nx >= 0 && ny >= 0 && nx < width && ny < height) {
      const nIdx = ny * width + nx;
      open = isWalkableTerrainId(terrainId[nIdx]) && blocked[nIdx] === 0;
    }
    if ((i & 1) === 0 && open) walkableCardinals++;
    if (i === 0) {
      firstOpen = open;
    } else if (open !== prevOpen) {
      transitions++;
    }
    prevOpen = open;
  }
  if (firstOpen !== prevOpen) transitions++;

  return walkableCardinals >= 2 && transitions <= 2;
}

/** Bridson O(N) 2D Poisson-disc point sampler across [0, width) x [0, height). */
function bridsonPoissonDisc(
  width: number,
  height: number,
  minDist: number,
  rng: SeededRng,
  kAttempts = 20,
): TileCoord[] {
  const cellSize = minDist / Math.SQRT2;
  const gridW = Math.ceil(width / cellSize);
  const gridH = Math.ceil(height / cellSize);
  const accel = new Int32Array(gridW * gridH);
  accel.fill(-1);

  const pointsX: number[] = [];
  const pointsY: number[] = [];
  const active: number[] = [];
  const minDistSq = minDist * minDist;

  const insert = (px: number, py: number): void => {
    const idx = pointsX.length;
    pointsX.push(px);
    pointsY.push(py);
    active.push(idx);
    const gx = Math.floor(px / cellSize);
    const gy = Math.floor(py / cellSize);
    accel[gy * gridW + gx] = idx;
  };

  const fits = (px: number, py: number): boolean => {
    if (px < 0 || py < 0 || px >= width || py >= height) return false;
    const gx = Math.floor(px / cellSize);
    const gy = Math.floor(py / cellSize);
    const minGx = Math.max(0, gx - 2);
    const maxGx = Math.min(gridW - 1, gx + 2);
    const minGy = Math.max(0, gy - 2);
    const maxGy = Math.min(gridH - 1, gy + 2);

    for (let cy = minGy; cy <= maxGy; cy++) {
      const rowOff = cy * gridW;
      for (let cx = minGx; cx <= maxGx; cx++) {
        const pIdx = accel[rowOff + cx];
        if (pIdx === -1) continue;
        const dx = pointsX[pIdx] - px;
        const dy = pointsY[pIdx] - py;
        if (dx * dx + dy * dy < minDistSq) return false;
      }
    }
    return true;
  };

  insert(width * 0.5 + rng.range(-2, 2), height * 0.5 + rng.range(-2, 2));

  while (active.length > 0) {
    const aPos = rng.int(0, active.length - 1);
    const pIdx = active[aPos];
    const ox = pointsX[pIdx];
    const oy = pointsY[pIdx];
    let placed = false;

    for (let attempt = 0; attempt < kAttempts; attempt++) {
      const angle = rng.range(0, Math.PI * 2);
      const radius = rng.range(minDist, minDist * 2);
      const nx = ox + Math.cos(angle) * radius;
      const ny = oy + Math.sin(angle) * radius;
      if (fits(nx, ny)) {
        insert(nx, ny);
        placed = true;
        break;
      }
    }

    if (!placed) {
      active[aPos] = active[active.length - 1];
      active.pop();
    }
  }

  const tiles: TileCoord[] = [];
  for (let i = 0; i < pointsX.length; i++) {
    tiles.push({ tx: Math.floor(pointsX[i]), ty: Math.floor(pointsY[i]) });
  }
  return tiles;
}

/**
 * Deterministic 6-pass procedural island generator supporting 64x64, 80x80, 96x96, and 128x128.
 * Guarantees hard >=5-tile deep-ocean moat, flat Whispering Pine Woods cabin clearing,
 * >=98% BFS land connectivity via 3-tile sandy causeways, all 7 land biomes meeting quotas,
 * all 8 Shrines/Landmarks placed cleanly, starter resource ring, initial Cabin Safe Haven,
 * and precomputed Dual-Grid shoreline & path/wall masks.
 */
export function generateIsland(
  config: WorldConfig,
  content: ContentRegistries,
): GeneratedWorldData {
  const { width, height, seed } = config;
  const grid = allocateWorldGrid(width, height);

  // Domain-isolated deterministic sfc32 PRNG streams
  const rngTerrain = SeededRng.forDomain(seed, 'terrain');
  const rngBiome = SeededRng.forDomain(seed, 'biome');
  const rngLandmark = SeededRng.forDomain(seed, 'landmark');
  const rngFlora = SeededRng.forDomain(seed, 'flora');

  const elevNoise = new OpenSimplex2S(rngTerrain);
  const moistNoise = new OpenSimplex2S(rngBiome);
  const spookNoise = new OpenSimplex2S(rngBiome);

  // ═══════════════════════════════════════════════════════════════════════════
  // PASS 1: Warped Elevation, Radial Moat, Moisture & Spookiness
  // ═══════════════════════════════════════════════════════════════════════════
  const halfW = width * 0.5;
  const halfH = height * 0.5;
  const usableRadius = Math.min(halfW, halfH) - (DEEP_OCEAN_MOAT_WIDTH + 1);
  const warpFreq = 0.025;
  const warpAmp = width * 0.09;
  const baseElevFreq = 0.048 * (80 / Math.max(64, width));
  const moistFreq = 0.036 * (80 / Math.max(64, width));
  const spookFreq = 0.03 * (80 / Math.max(64, width));
  const phi1 = rngTerrain.range(0, Math.PI * 2);
  const phi2 = rngTerrain.range(0, Math.PI * 2);

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const idx = rowOff + x;
      const borderDist = Math.min(x, y, width - 1 - x, height - 1 - y);

      const dx = x + 0.5 - halfW;
      const dy = y + 0.5 - halfH;
      const theta = Math.atan2(dy, dx);

      // Domain warp vector applied before both elevation FBM and coastal mask
      const wx = elevNoise.fbm2D(x * warpFreq + 3.1, y * warpFreq + 7.7, 2, 2.0, 0.5) * warpAmp;
      const wy = elevNoise.fbm2D(x * warpFreq - 6.4, y * warpFreq + 2.9, 2, 2.0, 0.5) * warpAmp;

      const wdx = dx + wx * 0.55;
      const wdy = dy + wy * 0.55;
      const dEuclid = Math.hypot(wdx, wdy) / usableRadius;
      const dCheb = Math.max(Math.abs(wdx), Math.abs(wdy)) / usableRadius;
      const dBlend = dEuclid * 0.72 + dCheb * 0.28;

      // 3-to-5 lobe harmonic angular modulation for coves & peninsulas
      const lobe = 1 + 0.14 * Math.cos(3 * theta + phi1) + 0.09 * Math.sin(5 * theta + phi2);
      const rEff = dBlend / (1.03 * lobe);
      const islandMask = clamp01(1 - Math.pow(Math.max(0, rEff), 2.7));

      const fbmVal = 0.5 + 0.5 * elevNoise.fbm2D((x + wx) * baseElevFreq, (y + wy) * baseElevFreq, 4, 2.0, 0.5);
      let elev = islandMask * (0.46 + 0.52 * fbmVal);

      // Steep hard outer moat clamp:
      // borderDist < 5  -> guaranteed DEEP_OCEAN (elevation < 0.18)
      // borderDist === 5 -> guaranteed ocean shelf (elevation <= 0.26, SHALLOW_WATER or DEEP_OCEAN)
      if (borderDist < DEEP_OCEAN_MOAT_WIDTH) {
        elev = Math.min(elev, 0.04 + (borderDist / DEEP_OCEAN_MOAT_WIDTH) * 0.12);
      } else if (borderDist === DEEP_OCEAN_MOAT_WIDTH) {
        elev = Math.min(elev, 0.26);
      } else if (borderDist === DEEP_OCEAN_MOAT_WIDTH + 1) {
        elev = Math.min(elev, 0.52);
      }

      grid.elevation[idx] = clamp01(elev);

      // Independent moisture field boosted near coasts/lowlands
      const rawMoist = moistNoise.fbm01(x * moistFreq + 19.3, y * moistFreq - 11.7, 3, 2.0, 0.5);
      const coastalBoost = elev < 0.38 ? (0.38 - elev) * 0.65 : 0;
      grid.moisture[idx] = clamp01(rawMoist * 0.88 + coastalBoost);

      // Spookiness combines radial distance from center + 2-octave low-freq noise
      const normDist = clamp01(Math.hypot(dx, dy) / usableRadius);
      const rawSpook = spookNoise.fbm01(x * spookFreq - 27.1, y * spookFreq + 14.5, 2, 2.0, 0.5);
      grid.spookiness[idx] = clamp01(normDist * 0.72 + rawSpook * 0.28);
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // PASS 2: Guaranteed Cozy Cabin Clearing (Whispering Pine Woods)
  // ═══════════════════════════════════════════════════════════════════════════
  const centerTileX = Math.floor(width / 2);
  const centerTileY = Math.floor(height / 2);
  let bestCabinX = centerTileX;
  let bestCabinY = centerTileY;
  let bestPlateauScore = -Infinity;

  // Search central 12x12 region for the highest-scoring natural plateau
  for (let ty = centerTileY - 6; ty <= centerTileY + 5; ty++) {
    for (let tx = centerTileX - 6; tx <= centerTileX + 5; tx++) {
      const idx = ty * width + tx;
      const e = grid.elevation[idx];
      const slope =
        Math.abs(grid.elevation[idx - 1] - grid.elevation[idx + 1]) +
        Math.abs(grid.elevation[idx - width] - grid.elevation[idx + width]);
      const centerDist = Math.hypot(tx - centerTileX, ty - centerTileY);
      const score =
        1.0 - Math.abs(e - 0.5) * 2.2 - slope * 1.8 - centerDist * 0.04 - Math.abs(grid.moisture[idx] - 0.48) * 0.4;
      if (score > bestPlateauScore) {
        bestPlateauScore = score;
        bestCabinX = tx;
        bestCabinY = ty;
      }
    }
  }

  const cabinAnchor: TileCoord = { tx: bestCabinX - 1, ty: bestCabinY - 1 };
  const porchCoord: TileCoord = { tx: bestCabinX, ty: bestCabinY + 2 };
  const cabinCenterX = cabinAnchor.tx + 1.5;
  const cabinCenterY = cabinAnchor.ty + 1.5;

  // Smoothly blend elevation over r <= 9 toward flat buildable 0.50 (PINE_MOSS)
  const blendR = Math.ceil(CABIN_CLEARING_RADIUS);
  for (let dy = -blendR; dy <= blendR; dy++) {
    const ty = bestCabinY + dy;
    if (ty <= DEEP_OCEAN_MOAT_WIDTH || ty >= height - DEEP_OCEAN_MOAT_WIDTH - 1) continue;
    for (let dx = -blendR; dx <= blendR; dx++) {
      const tx = bestCabinX + dx;
      if (tx <= DEEP_OCEAN_MOAT_WIDTH || tx >= width - DEEP_OCEAN_MOAT_WIDTH - 1) continue;
      const dist = Math.hypot(dx, dy);
      if (dist > CABIN_CLEARING_RADIUS) continue;

      const idx = ty * width + tx;
      const blend = dist <= 5.2 ? 1 : 1 - smoothstep(5.2, CABIN_CLEARING_RADIUS, dist);
      grid.elevation[idx] = grid.elevation[idx] * (1 - blend) + 0.5 * blend;
      grid.moisture[idx] = grid.moisture[idx] * (1 - blend * 0.8) + 0.48 * (blend * 0.8);
      grid.spookiness[idx] = grid.spookiness[idx] * (1 - blend * 0.85) + 0.16 * (blend * 0.85);
    }
  }

  // Assign preliminary ocean vs walkable land terrain before Pass 3 connectivity BFS
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const idx = rowOff + x;
      const e = grid.elevation[idx];
      if (e < 0.18) {
        grid.terrainId[idx] = TerrainId.DEEP_OCEAN;
        grid.biomeIndex[idx] = BIOME_OCEAN;
        grid.moveCost[idx] = MOVE_COST_IMPASSABLE;
      } else if (e < 0.28) {
        grid.terrainId[idx] = TerrainId.SHALLOW_WATER;
        grid.biomeIndex[idx] = BIOME_OCEAN;
        grid.moveCost[idx] = MOVE_COST_IMPASSABLE;
      } else {
        grid.terrainId[idx] = TerrainId.PINE_MOSS;
        grid.biomeIndex[idx] = BIOME_PINE_WOODS;
        grid.moveCost[idx] = MOVE_COST_NORMAL;
      }
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // PASS 3: Flood-Fill Connectivity & 3-Tile Sandy Causeway Auto-Bridging
  // ═══════════════════════════════════════════════════════════════════════════
  ensureLandConnectivity(grid, porchCoord);
  bandShallowWaterAroundCoast(grid);
  computeCoastalDistanceField(grid);

  // Pick a seeded pine ridge direction that reaches inland at least 17 tiles from cabin
  let pineRidgeAngle = rngBiome.range(0, Math.PI * 2);
  let bestRidgeScore = -Infinity;
  for (let k = 0; k < 16; k++) {
    const candAngle = pineRidgeAngle + (k * Math.PI * 2) / 16;
    const probeX = Math.round(cabinCenterX + Math.cos(candAngle) * 14.5);
    const probeY = Math.round(cabinCenterY + Math.sin(candAngle) * 14.5);
    if (probeX < 6 || probeY < 6 || probeX >= width - 6 || probeY >= height - 6) continue;
    const pIdx = probeY * width + probeX;
    if (!isWalkableTerrainId(grid.terrainId[pIdx])) continue;
    const score = grid.coastalDist[pIdx] * 2 + rngBiome.range(0, 1.5);
    if (score > bestRidgeScore) {
      bestRidgeScore = score;
      pineRidgeAngle = candAngle;
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // PASS 4: Concentric Biome Classification & Quota Balancing
  // ═══════════════════════════════════════════════════════════════════════════
  classifyAndBalanceIslandBiomes(
    grid,
    {
      cabinCenterX,
      cabinCenterY,
      pineRidgeAngle,
      clearingRadius: CABIN_CLEARING_RADIUS,
    },
    content,
    rngBiome,
  );

  // Re-band shallow water & refresh coastal distance after biome finalization
  bandShallowWaterAroundCoast(grid);
  computeCoastalDistanceField(grid);

  // ═══════════════════════════════════════════════════════════════════════════
  // PASS 5: Shrines/Landmarks & Bridson Poisson-Disc Obstacles
  // ═══════════════════════════════════════════════════════════════════════════
  const shrines: GeneratedShrinePlacement[] = [];
  const shrineCoords: TileCoord[] = [];

  const isFarEnoughFromShrines = (tx: number, ty: number, minDist: number): boolean => {
    const minSq = minDist * minDist;
    for (let i = 0; i < shrineCoords.length; i++) {
      const dx = tx - shrineCoords[i].tx;
      const dy = ty - shrineCoords[i].ty;
      if (dx * dx + dy * dy < minSq) return false;
    }
    return true;
  };

  const countSameBiomeNeighbors = (tx: number, ty: number, bIdx: number): number => {
    let count = 0;
    for (let oy = -2; oy <= 2; oy++) {
      const ny = ty + oy;
      if (ny < 0 || ny >= height) continue;
      for (let ox = -2; ox <= 2; ox++) {
        const nx = tx + ox;
        if (nx < 0 || nx >= width) continue;
        if (grid.biomeIndex[ny * width + nx] === bIdx) count++;
      }
    }
    return count;
  };

  const countWalkable8 = (tx: number, ty: number): number => {
    let count = 0;
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        if (ox === 0 && oy === 0) continue;
        const nx = tx + ox;
        const ny = ty + oy;
        if (nx >= 0 && ny >= 0 && nx < width && ny < height && isWalkableTerrainId(grid.terrainId[ny * width + nx])) {
          count++;
        }
      }
    }
    return count;
  };

  const hasCardinalShallowWater = (tx: number, ty: number): boolean => {
    return (
      (tx > 0 && grid.terrainId[ty * width + tx - 1] === TerrainId.SHALLOW_WATER) ||
      (tx + 1 < width && grid.terrainId[ty * width + tx + 1] === TerrainId.SHALLOW_WATER) ||
      (ty > 0 && grid.terrainId[(ty - 1) * width + tx] === TerrainId.SHALLOW_WATER) ||
      (ty + 1 < height && grid.terrainId[(ty + 1) * width + tx] === TerrainId.SHALLOW_WATER)
    );
  };

  // 5A. Place Day-1 Hollow Hearth Stump strictly 12..17 tiles from Cabin inside Whispering Pine Woods
  const placeHollowStump = (): GeneratedShrinePlacement => {
    let bestTx = -1;
    let bestTy = -1;
    let bestScore = -Infinity;

    // First look for existing Whispering Pine Woods tiles at distance 12..17
    for (let ty = DEEP_OCEAN_MOAT_WIDTH + 1; ty < height - DEEP_OCEAN_MOAT_WIDTH - 1; ty++) {
      for (let tx = DEEP_OCEAN_MOAT_WIDTH + 1; tx < width - DEEP_OCEAN_MOAT_WIDTH - 1; tx++) {
        const idx = ty * width + tx;
        if (!isWalkableTerrainId(grid.terrainId[idx])) continue;
        const dist = Math.hypot(tx + 0.5 - cabinCenterX, ty + 0.5 - cabinCenterY);
        if (dist < 12.0 || dist > 16.8) continue;

        const isPine = grid.biomeIndex[idx] === BIOME_PINE_WOODS;
        const walkNeighbors = countWalkable8(tx, ty);
        const cd = grid.coastalDist[idx];
        const score =
          (isPine ? 100 : 0) +
          Math.min(cd, 4) * 5 +
          walkNeighbors * 2 -
          Math.abs(dist - 14.2) * 2.5 +
          rngLandmark.range(0, 3);

        if (score > bestScore) {
          bestScore = score;
          bestTx = tx;
          bestTy = ty;
        }
      }
    }

    // Fallback: if chosen tile wasn't already pine woods, paint a cozy pine glade around it
    if (bestTx < 0) {
      bestTx = Math.min(width - 8, Math.max(7, Math.round(cabinCenterX + Math.cos(pineRidgeAngle) * 14)));
      bestTy = Math.min(height - 8, Math.max(7, Math.round(cabinCenterY + Math.sin(pineRidgeAngle) * 14)));
    }
    const chosenIdx = bestTy * width + bestTx;
    if (grid.biomeIndex[chosenIdx] !== BIOME_PINE_WOODS) {
      for (let oy = -2; oy <= 2; oy++) {
        for (let ox = -2; ox <= 2; ox++) {
          if (ox * ox + oy * oy > 5) continue;
          const nx = bestTx + ox;
          const ny = bestTy + oy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const nIdx = ny * width + nx;
          if (isWalkableTerrainId(grid.terrainId[nIdx]) && grid.coastalDist[nIdx] >= 2) {
            grid.biomeIndex[nIdx] = BIOME_PINE_WOODS;
            grid.terrainId[nIdx] = TerrainId.PINE_MOSS;
            grid.moveCost[nIdx] = MOVE_COST_NORMAL;
          }
        }
      }
      grid.biomeIndex[chosenIdx] = BIOME_PINE_WOODS;
      grid.terrainId[chosenIdx] = TerrainId.PINE_MOSS;
      grid.moveCost[chosenIdx] = MOVE_COST_NORMAL;
    }

    shrineCoords.push({ tx: bestTx, ty: bestTy });
    return {
      shrineId: 'hollow_hearth_stump',
      tx: bestTx,
      ty: bestTy,
      biomeId: 'whispering_pine_woods',
    };
  };

  shrines.push(placeHollowStump());

  // 5B. Place the remaining 5 inland Biome Shrines FIRST (most-constrained biome first, minDist >= 12)
  const biomeTileTotals = new Int32Array(8);
  for (let i = 0; i < width * height; i++) {
    biomeTileTotals[grid.biomeIndex[i]]++;
  }

  const remainingShrines = content.shrines
    .all()
    .filter(
      (s) =>
        s.id !== 'hollow_hearth_stump' &&
        s.id !== 'old_ferry_pier' &&
        s.id !== 'sunken_lighthouse_cape',
    )
    .sort((a, b) => biomeTileTotals[biomeIdToIndex(a.biomeId)] - biomeTileTotals[biomeIdToIndex(b.biomeId)]);

  // Use Bridson Poisson candidate set to encourage clean spatial separation across biomes
  const poissonShrinePoints = bridsonPoissonDisc(width, height, 6.0, rngLandmark, 16);

  for (let s = 0; s < remainingShrines.length; s++) {
    const def = remainingShrines[s];
    const targetBIdx = biomeIdToIndex(def.biomeId);
    let chosen: TileCoord | null = null;

    // First try Bridson Poisson-disc candidates inside the exact matching biome
    for (let minSp = SHRINE_MIN_SPACING; minSp >= 8 && chosen === null; minSp -= 1) {
      let bestScore = -Infinity;
      for (let i = 0; i < poissonShrinePoints.length; i++) {
        const pt = poissonShrinePoints[i];
        const idx = pt.ty * width + pt.tx;
        if (grid.biomeIndex[idx] !== targetBIdx) continue;
        if (!isWalkableTerrainId(grid.terrainId[idx])) continue;
        if (Math.hypot(pt.tx + 0.5 - cabinCenterX, pt.ty + 0.5 - cabinCenterY) < minSp) continue;
        if (!isFarEnoughFromShrines(pt.tx, pt.ty, minSp)) continue;

        const score =
          countSameBiomeNeighbors(pt.tx, pt.ty, targetBIdx) * 3 +
          countWalkable8(pt.tx, pt.ty) * 2 +
          Math.min(grid.coastalDist[idx], 5) * 2 +
          rngLandmark.range(0, 4);
        if (score > bestScore) {
          bestScore = score;
          chosen = pt;
        }
      }

      // If no Poisson sample landed inside this biome at minSp, scan all tiles of this biome directly
      if (chosen === null) {
        bestScore = -Infinity;
        for (let ty = DEEP_OCEAN_MOAT_WIDTH + 1; ty < height - DEEP_OCEAN_MOAT_WIDTH - 1; ty++) {
          const rowOff = ty * width;
          for (let tx = DEEP_OCEAN_MOAT_WIDTH + 1; tx < width - DEEP_OCEAN_MOAT_WIDTH - 1; tx++) {
            const idx = rowOff + tx;
            if (grid.biomeIndex[idx] !== targetBIdx) continue;
            if (!isWalkableTerrainId(grid.terrainId[idx])) continue;
            if (Math.hypot(tx + 0.5 - cabinCenterX, ty + 0.5 - cabinCenterY) < minSp) continue;
            if (!isFarEnoughFromShrines(tx, ty, minSp)) continue;

            const score =
              countSameBiomeNeighbors(tx, ty, targetBIdx) * 3 +
              countWalkable8(tx, ty) * 2 +
              Math.min(grid.coastalDist[idx], 5) * 2 +
              rngLandmark.range(0, 3);
            if (score > bestScore) {
              bestScore = score;
              chosen = { tx, ty };
            }
          }
        }
      }
    }

    // Final guarantee fallback (any walkable tile of target biome)
    if (chosen === null) {
      for (let i = 0; i < width * height; i++) {
        if (grid.biomeIndex[i] === targetBIdx && isWalkableTerrainId(grid.terrainId[i])) {
          chosen = { tx: i % width, ty: (i / width) | 0 };
          break;
        }
      }
    }

    const finalCoord = chosen ?? { tx: bestCabinX + 12, ty: bestCabinY };
    shrineCoords.push(finalCoord);
    shrines.push({
      shrineId: def.id,
      tx: finalCoord.tx,
      ty: finalCoord.ty,
      biomeId: def.biomeId,
    });
  }

  // 5C. Snap Old Ferry Pier & Sunken Lighthouse Cape onto opposite Haunted Shoals promontories touching SHALLOW_WATER
  const coastalPromontories: TileCoord[] = [];
  for (let ty = DEEP_OCEAN_MOAT_WIDTH + 1; ty < height - DEEP_OCEAN_MOAT_WIDTH - 1; ty++) {
    for (let tx = DEEP_OCEAN_MOAT_WIDTH + 1; tx < width - DEEP_OCEAN_MOAT_WIDTH - 1; tx++) {
      const idx = ty * width + tx;
      if (grid.biomeIndex[idx] !== BIOME_HAUNTED_SHOALS) continue;
      if (!isWalkableTerrainId(grid.terrainId[idx])) continue;
      if (grid.coastalDist[idx] !== 1) continue;
      if (!hasCardinalShallowWater(tx, ty)) continue;
      if (Math.hypot(tx + 0.5 - cabinCenterX, ty + 0.5 - cabinCenterY) < SHRINE_MIN_SPACING) continue;
      coastalPromontories.push({ tx, ty });
    }
  }

  const pickBestCoastalHub = (
    shrineId: ShrineId,
    opposeCoord: TileCoord | null,
  ): GeneratedShrinePlacement => {
    let best: TileCoord | null = null;
    let bestScore = -Infinity;

    for (let minSp = SHRINE_MIN_SPACING; minSp >= 6 && best === null; minSp -= 1) {
      for (let i = 0; i < coastalPromontories.length; i++) {
        const c = coastalPromontories[i];
        if (!isFarEnoughFromShrines(c.tx, c.ty, minSp)) continue;
        const walk8 = countWalkable8(c.tx, c.ty);
        if (walk8 < 2) continue;
        const oppBonus = opposeCoord
          ? Math.hypot(c.tx - opposeCoord.tx, c.ty - opposeCoord.ty) * 3.0
          : 0;
        const score = oppBonus + walk8 * 4 + rngLandmark.range(0, 6);
        if (score > bestScore) {
          bestScore = score;
          best = c;
        }
      }
    }

    // Ultra-safe fallback if a pathological coast had no coastalDist===1 tile far enough
    if (best === null) {
      for (let ty = DEEP_OCEAN_MOAT_WIDTH + 1; ty < height - DEEP_OCEAN_MOAT_WIDTH - 1; ty++) {
        for (let tx = DEEP_OCEAN_MOAT_WIDTH + 1; tx < width - DEEP_OCEAN_MOAT_WIDTH - 1; tx++) {
          const idx = ty * width + tx;
          if (!isWalkableTerrainId(grid.terrainId[idx]) || grid.coastalDist[idx] > 2) continue;
          const oppBonus = opposeCoord ? Math.hypot(tx - opposeCoord.tx, ty - opposeCoord.ty) * 3 : 0;
          if (oppBonus > bestScore) {
            bestScore = oppBonus;
            best = { tx, ty };
          }
        }
      }
    }

    const chosen = best ?? { tx: DEEP_OCEAN_MOAT_WIDTH + 2, ty: centerTileY };
    const cIdx = chosen.ty * width + chosen.tx;
    grid.biomeIndex[cIdx] = BIOME_HAUNTED_SHOALS;
    grid.terrainId[cIdx] = TerrainId.SHOALS_BEACH;
    grid.moveCost[cIdx] = moveCostForTerrain(TerrainId.SHOALS_BEACH);
    if (shrineId === 'old_ferry_pier') {
      grid.tileFlags[cIdx] |= TILE_FLAG_PIER;
    }

    shrineCoords.push(chosen);
    return {
      shrineId,
      tx: chosen.tx,
      ty: chosen.ty,
      biomeId: 'haunted_shoals',
    };
  };

  const ferryPier = pickBestCoastalHub('old_ferry_pier', null);
  shrines.push(ferryPier);
  const lighthouseCape = pickBestCoastalHub('sunken_lighthouse_cape', {
    tx: ferryPier.tx,
    ty: ferryPier.ty,
  });
  shrines.push(lighthouseCape);

  // Reorder shrines to match canonical content.shrines order for deterministic iteration
  const shrineById = new Map<ShrineId, GeneratedShrinePlacement>();
  for (let i = 0; i < shrines.length; i++) {
    shrineById.set(shrines[i].shrineId, shrines[i]);
  }
  const orderedShrines: GeneratedShrinePlacement[] = [];
  for (const def of content.shrines.all()) {
    const placed = shrineById.get(def.id);
    if (placed) orderedShrines.push(placed);
  }

  // 5D. Reserve footprints (Cabin 5x5 apron, starter plots, quick_hamlet starter lots, shrine 3x3 aprons)
  const starterPlots: TileCoord[] = [
    { tx: bestCabinX - 2, ty: bestCabinY + 2 },
    { tx: bestCabinX - 1, ty: bestCabinY + 2 },
  ];

  const reserved = new Uint8Array(width * height);
  const markReservedRect = (x0: number, y0: number, x1: number, y1: number): void => {
    const minX = Math.max(0, x0);
    const maxX = Math.min(width - 1, x1);
    const minY = Math.max(0, y0);
    const maxY = Math.min(height - 1, y1);
    for (let y = minY; y <= maxY; y++) {
      const rowOff = y * width;
      for (let x = minX; x <= maxX; x++) {
        reserved[rowOff + x] = 1;
      }
    }
  };

  // Cabin 3x3 + generous 5x5 garden/porch apron
  markReservedRect(bestCabinX - 2, bestCabinY - 2, bestCabinX + 2, bestCabinY + 3);
  // Quick Start Hamlet starter structures (cottage, lumber_mill, hearth_beacon)
  markReservedRect(cabinAnchor.tx + 4, cabinAnchor.ty, cabinAnchor.tx + 5, cabinAnchor.ty + 1);
  markReservedRect(cabinAnchor.tx - 3, cabinAnchor.ty, cabinAnchor.tx - 2, cabinAnchor.ty + 1);
  markReservedRect(cabinAnchor.tx + 7, cabinAnchor.ty + 1, cabinAnchor.tx + 7, cabinAnchor.ty + 1);
  // Starter plots
  for (const p of starterPlots) {
    markReservedRect(p.tx, p.ty, p.tx, p.ty);
  }
  // Shrine 5x5 walkable aprons (radius 2 keeps clearings breathing nicely)
  for (const sh of orderedShrines) {
    markReservedRect(sh.tx - 2, sh.ty - 2, sh.tx + 2, sh.ty + 2);
  }

  const initialObstacles: GeneratedObstaclePlacement[] = [];
  const obstacleOccupied = new Uint8Array(width * height);

  // 5E. Guaranteed Starter Resource Ring (r = 4.5..9.5): >= 6 pine_tree, >= 4 stone_boulder, >= 2 bramble_patch
  const starterCandidates: TileCoord[] = [];
  for (let ty = bestCabinY - 10; ty <= bestCabinY + 10; ty++) {
    if (ty < 0 || ty >= height) continue;
    for (let tx = bestCabinX - 10; tx <= bestCabinX + 10; tx++) {
      if (tx < 0 || tx >= width) continue;
      const dist = Math.hypot(tx + 0.5 - cabinCenterX, ty + 0.5 - cabinCenterY);
      if (dist < 4.5 || dist > 9.5) continue;
      const idx = ty * width + tx;
      if (reserved[idx] !== 0 || !isWalkableTerrainId(grid.terrainId[idx])) continue;
      starterCandidates.push({ tx, ty });
    }
  }
  rngFlora.shuffle(starterCandidates);

  const starterQuota: readonly ObstacleKind[] = [
    'pine_tree',
    'pine_tree',
    'pine_tree',
    'pine_tree',
    'pine_tree',
    'pine_tree',
    'stone_boulder',
    'stone_boulder',
    'stone_boulder',
    'stone_boulder',
    'bramble_patch',
    'bramble_patch',
    'pine_tree',
    'stone_boulder',
  ];

  const starterPlacedCoords: TileCoord[] = [];
  for (let q = 0; q < starterQuota.length; q++) {
    const kind = starterQuota[q];
    let placed = false;

    for (const minGap of [2.2, 1.4, 0]) {
      const gapSq = minGap * minGap;
      for (let c = 0; c < starterCandidates.length; c++) {
        const pt = starterCandidates[c];
        const idx = pt.ty * width + pt.tx;
        if (obstacleOccupied[idx] !== 0) continue;

        let tooClose = false;
        for (let p = 0; p < starterPlacedCoords.length; p++) {
          const dx = pt.tx - starterPlacedCoords[p].tx;
          const dy = pt.ty - starterPlacedCoords[p].ty;
          if (dx * dx + dy * dy < gapSq) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;
        if (!canPlaceObstacleWithoutChokepoint(grid, obstacleOccupied, pt.tx, pt.ty)) continue;

        obstacleOccupied[idx] = 1;
        starterPlacedCoords.push(pt);
        initialObstacles.push({
          tx: pt.tx,
          ty: pt.ty,
          kind,
          hp: content.obstacles[kind].maxHp,
        });
        placed = true;
        break;
      }
      if (placed) break;
    }
  }

  // 5F. Bridson Poisson-Disc scatter of biome obstacles across the rest of the island (minDist = 3.2)
  const floraPoints = bridsonPoissonDisc(width, height, OBSTACLE_POISSON_MIN_DIST, rngFlora, 20);
  const biomeDefsByIdx = new Array(8);
  for (const def of content.biomes.all()) {
    biomeDefsByIdx[def.index] = def;
  }

  for (let i = 0; i < floraPoints.length; i++) {
    const pt = floraPoints[i];
    const idx = pt.ty * width + pt.tx;
    if (reserved[idx] !== 0 || obstacleOccupied[idx] !== 0) continue;
    if (!isWalkableTerrainId(grid.terrainId[idx])) continue;

    // Starter ring (r <= 9.5) was already intentionally populated above
    const distFromCabin = Math.hypot(pt.tx + 0.5 - cabinCenterX, pt.ty + 0.5 - cabinCenterY);
    if (distFromCabin <= 9.5) continue;

    const bIdx = grid.biomeIndex[idx];
    const bDef = biomeDefsByIdx[bIdx];
    if (!bDef || bDef.nativeObstacles.length === 0) continue;

    if (!canPlaceObstacleWithoutChokepoint(grid, obstacleOccupied, pt.tx, pt.ty)) continue;

    const kind = rngFlora.pick(bDef.nativeObstacles) as ObstacleKind;
    obstacleOccupied[idx] = 1;
    initialObstacles.push({
      tx: pt.tx,
      ty: pt.ty,
      kind,
      hp: content.obstacles[kind].maxHp,
    });
  }

  // Deterministic visual tile variation 0..15
  for (let i = 0; i < grid.decorVariant.length; i++) {
    grid.decorVariant[i] = rngFlora.int(0, 15);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // PASS 6: Initial Fog, Auto-Tile Masks & Land Telemetry
  // ═══════════════════════════════════════════════════════════════════════════
  grid.islandMiasma.fill(1);
  grid.seaFogCurr.fill(0);
  grid.seaFogNext.fill(0);

  stampWardField(grid, [
    {
      x: cabinCenterX,
      y: cabinCenterY,
      radius: INITIAL_HAVEN_RADIUS,
      power: 1.5,
    },
  ]);

  let totalLandTiles = 0;
  const havenRSq = INITIAL_HAVEN_RADIUS * INITIAL_HAVEN_RADIUS;

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    const dy = y + 0.5 - cabinCenterY;
    const dySq = dy * dy;
    for (let x = 0; x < width; x++) {
      const idx = rowOff + x;
      if (isLandTerrain(grid.terrainId[idx])) {
        totalLandTiles++;
      }
      const dx = x + 0.5 - cabinCenterX;
      if (dx * dx + dySq <= havenRSq) {
        grid.islandMiasma[idx] = 0;
        grid.tileFlags[idx] |= TILE_FLAG_RECLAIMED_EVER;
      }
    }
  }

  // Validate every biome index stays in 0..7
  for (let i = 0; i < grid.biomeIndex.length; i++) {
    if (grid.biomeIndex[i] >= BIOME_INDEX_TO_ID.length) {
      grid.biomeIndex[i] = BIOME_PINE_WOODS;
    }
  }

  computeDualShoreMask(grid);
  computeAllPathWallMasks(grid);
  grid.chunkDirty.fill(DIRTY_TERRAIN | DIRTY_FOG | DIRTY_NAV);

  return {
    config,
    grid,
    cabinAnchor,
    porchCoord,
    shrines: orderedShrines,
    initialObstacles,
    starterPlots,
    totalLandTiles,
  };
}
