import type { ContentRegistries } from '../content/registry.ts';
import { SeededRng } from '../core/prng.ts';
import type { ObstacleKind, ShrineId, TileCoord } from '../core/types.ts';
import {
  computeAllPathWallMasks,
  isFreshwaterTerrainId,
  isLandTerrain,
  isTraversableSurfaceTile,
  isWalkableTerrainId,
} from './autotile.ts';
import {
  BIOME_HAUNTED_SHOALS,
  BIOME_OCEAN,
  BIOME_PINE_WOODS,
  biomeIdToIndex,
  classifyOrganicIslandBiomes,
  CLIFF_SLOPE_THRESHOLD,
  computeClimateCanopyAndWind,
  moveCostForTerrain,
  SWITCHBACK_MAX_SLOPE,
  terrainForBiome,
} from './biomes.ts';
import { generateCaverns } from './cavernGen.ts';
import { computeSlopeField, runHydraulicErosion, runThermalErosion } from './erosion.ts';
import { stampWardField } from './fogField.ts';
import { generateHydrology } from './hydrology.ts';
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
  MOVE_COST_SHALLOW_FORD,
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
const CABIN_PLATEAU_RADIUS = 7.0;
const INITIAL_HAVEN_RADIUS = 11.0;
const MIN_ISLET_TILES = 12;
const SHRINE_MIN_SPACING = 12;
const OBSTACLE_POISSON_MIN_DIST = 3.2;

const CARDINAL_DX = [0, 1, 0, -1] as const;
const CARDINAL_DY = [-1, 0, 1, 0] as const;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function angleDiffSigned(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Multi-source BFS from all ocean tiles (`DEEP_OCEAN` / `SHALLOW_WATER`) populating `grid.coastalDist`.
 * Ocean tiles get `0`; coastline land tiles touching ocean get `1`, etc.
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

/** Ensures every ocean tile bordering land is `SHALLOW_WATER` while preserving the 5-tile `DEEP_OCEAN` moat. */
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
        elevation[idx] = Math.max(elevation[idx], -0.45);
      }
    }
  }
}

/** Carves a 3-tile-wide `SHOALS_BEACH` sandy causeway connecting an isolated peninsula >= 12 tiles. */
function carveSandyCauseway(grid: WorldGrid, fromIdx: number, toIdx: number): void {
  const { width, height, terrainId, elevation, biomeIndex, moveCost, waterDepth } = grid;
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
        if (terrainId[idx] <= TerrainId.SHALLOW_WATER) {
          terrainId[idx] = TerrainId.SHOALS_BEACH;
          biomeIndex[idx] = BIOME_HAUNTED_SHOALS;
          elevation[idx] = 0.45;
          waterDepth[idx] = 0;
          moveCost[idx] = MOVE_COST_ROUGH;
        }
      }
    }
  }
}

/**
 * Ensures landmass continuity across ocean channels:
 * submerges tiny isolated ocean islets (< 12 tiles) into `SHALLOW_WATER` and bridges
 * disconnected peninsulas (>= 12 tiles) with 3-tile sandy causeways.
 */
function ensureIslandMassConnectivity(grid: WorldGrid, porchCoord: TileCoord): void {
  const { width, height, terrainId, elevation, biomeIndex, moveCost, waterDepth } = grid;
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

      if (cx > 0 && compId[curr - 1] === 0 && isLandTerrain(terrainId[curr - 1])) {
        compId[curr - 1] = id;
        queue[tail++] = curr - 1;
      }
      if (cx + 1 < width && compId[curr + 1] === 0 && isLandTerrain(terrainId[curr + 1])) {
        compId[curr + 1] = id;
        queue[tail++] = curr + 1;
      }
      if (cy > 0 && compId[curr - width] === 0 && isLandTerrain(terrainId[curr - width])) {
        compId[curr - width] = id;
        queue[tail++] = curr - width;
      }
      if (cy + 1 < height && compId[curr + width] === 0 && isLandTerrain(terrainId[curr + width])) {
        compId[curr + width] = id;
        queue[tail++] = curr + width;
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
      (x > 0 && !isLandTerrain(terrainId[idx - 1])) ||
      (x + 1 < width && !isLandTerrain(terrainId[idx + 1])) ||
      (y > 0 && !isLandTerrain(terrainId[idx - width])) ||
      (y + 1 < height && !isLandTerrain(terrainId[idx + width]))
    );
  };

  const mainBoundary = mainMembers.filter(isBoundary);
  let nextComp = 2;

  for (let i = 0; i < size; i++) {
    if (compId[i] !== 0 || !isLandTerrain(terrainId[i])) continue;

    const members = bfsMark(i, nextComp++);
    if (members.length < MIN_ISLET_TILES) {
      for (let m = 0; m < members.length; m++) {
        const idx = members[m];
        terrainId[idx] = TerrainId.SHALLOW_WATER;
        biomeIndex[idx] = BIOME_OCEAN;
        elevation[idx] = -0.35;
        waterDepth[idx] = 0;
        moveCost[idx] = MOVE_COST_IMPASSABLE;
      }
      continue;
    }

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
 * Slope-constrained BFS from `startIdx` across traversable surface tiles (`slope <= 0.58`,
 * `moveCost < MOVE_COST_IMPASSABLE`, not ocean/cliff/deep water).
 */
function runSlopeConstrainedBfs(
  grid: WorldGrid,
  startIdx: number,
  outVisited: Uint8Array,
  queue: Int32Array,
): number {
  const { width, height, slope } = grid;
  outVisited.fill(0);
  if (!isTraversableSurfaceTile(grid, startIdx)) return 0;

  let head = 0;
  let tail = 0;
  outVisited[startIdx] = 1;
  queue[tail++] = startIdx;

  while (head < tail) {
    const curr = queue[head++];
    const cx = curr % width;
    const cy = (curr / width) | 0;

    if (cx > 0) {
      const n = curr - 1;
      if (outVisited[n] === 0 && slope[n] <= CLIFF_SLOPE_THRESHOLD && isTraversableSurfaceTile(grid, n)) {
        outVisited[n] = 1;
        queue[tail++] = n;
      }
    }
    if (cx + 1 < width) {
      const n = curr + 1;
      if (outVisited[n] === 0 && slope[n] <= CLIFF_SLOPE_THRESHOLD && isTraversableSurfaceTile(grid, n)) {
        outVisited[n] = 1;
        queue[tail++] = n;
      }
    }
    if (cy > 0) {
      const n = curr - width;
      if (outVisited[n] === 0 && slope[n] <= CLIFF_SLOPE_THRESHOLD && isTraversableSurfaceTile(grid, n)) {
        outVisited[n] = 1;
        queue[tail++] = n;
      }
    }
    if (cy + 1 < height) {
      const n = curr + width;
      if (outVisited[n] === 0 && slope[n] <= CLIFF_SLOPE_THRESHOLD && isTraversableSurfaceTile(grid, n)) {
        outVisited[n] = 1;
        queue[tail++] = n;
      }
    }
  }

  return tail;
}

/**
 * Smoothly grades a gentle landing pad around a landmark or cave exit so monuments
 * sit grounded on flat/walkable terrain (`slope <= 0.40`).
 */
function levelSmallLandingPad(
  grid: WorldGrid,
  cx: number,
  cy: number,
  cabinCenterX: number,
  cabinCenterY: number,
  targetElevationOverride?: number,
): void {
  const { width, height, elevation, terrainId, moveCost, biomeIndex } = grid;
  const cIdx = cy * width + cx;
  const targetH =
    targetElevationOverride !== undefined
      ? targetElevationOverride
      : Math.max(0.35, elevation[cIdx]);

  for (let oy = -2; oy <= 2; oy++) {
    const ny = cy + oy;
    if (ny <= DEEP_OCEAN_MOAT_WIDTH || ny >= height - DEEP_OCEAN_MOAT_WIDTH - 1) continue;
    for (let ox = -2; ox <= 2; ox++) {
      const nx = cx + ox;
      if (nx <= DEEP_OCEAN_MOAT_WIDTH || nx >= width - DEEP_OCEAN_MOAT_WIDTH - 1) continue;
      const d = Math.hypot(ox, oy);
      if (d > 2.25) continue;
      if (Math.hypot(nx + 0.5 - cabinCenterX, ny + 0.5 - cabinCenterY) <= 5.5) continue;
      const nIdx = ny * width + nx;
      const nt = terrainId[nIdx];
      if (nt === TerrainId.DEEP_OCEAN) continue;
      if (nt === TerrainId.SHALLOW_WATER) {
        if (d <= 1.1) {
          elevation[nIdx] = Math.max(elevation[nIdx], -0.22);
        }
        continue;
      }
      if (isFreshwaterTerrainId(nt)) continue;

      const weight = d === 0 ? 1.0 : d <= 1.05 ? 0.72 : 0.38;
      let nextH = elevation[nIdx] * (1 - weight) + targetH * weight;
      if (grid.cavePortalAt[nIdx] !== 0 && nextH < 3.05) {
        nextH = 3.05;
      }
      elevation[nIdx] = nextH;
      if (nt === TerrainId.CLIFF_ROCK && d <= 1.5) {
        const b = biomeIndex[nIdx];
        const nextTerrain = terrainForBiome(b, elevation[nIdx]);
        terrainId[nIdx] = nextTerrain;
        moveCost[nIdx] = moveCostForTerrain(nextTerrain, 0.2);
      }
    }
  }
}

/**
 * Carves a smooth `SWITCHBACK_RAMP` trail (`slope <= 0.42`) from the currently reachable set
 * to an unreachable landmark or Cave Mouth using minimum-slope Dijkstra + smooth shoulder grading.
 */
function carveSwitchbackTrailToTarget(
  grid: WorldGrid,
  reachable: Uint8Array,
  targetIdx: number,
  cabinCenterX: number,
  cabinCenterY: number,
  distBuf: Float32Array,
  prevBuf: Int32Array,
  useLaplacianBlend = false,
): void {
  const { width, height, elevation, slope, terrainId, waterDepth, moveCost, biomeIndex } = grid;
  const size = width * height;

  distBuf.fill(Infinity);
  prevBuf.fill(-1);

  // Simple binary min-heap for fast multi-source Dijkstra from reachable frontier to targetIdx
  let heapCap = Math.max(512, size);
  let heapNodes = new Int32Array(heapCap);
  let heapD = new Float32Array(heapCap);
  let heapSize = 0;

  const push = (node: number, d: number): void => {
    if (heapSize >= heapCap) {
      heapCap *= 2;
      const nextN = new Int32Array(heapCap);
      const nextD = new Float32Array(heapCap);
      nextN.set(heapNodes);
      nextD.set(heapD);
      heapNodes = nextN;
      heapD = nextD;
    }
    let i = heapSize++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heapD[p] <= d) break;
      heapNodes[i] = heapNodes[p];
      heapD[i] = heapD[p];
      i = p;
    }
    heapNodes[i] = node;
    heapD[i] = d;
  };

  const pop = (): number => {
    const top = heapNodes[0];
    const last = --heapSize;
    if (last > 0) {
      const ln = heapNodes[last];
      const ld = heapD[last];
      let i = 0;
      const half = last >> 1;
      while (i < half) {
        let ch = (i << 1) + 1;
        const r = ch + 1;
        if (r < last && heapD[r] < heapD[ch]) ch = r;
        if (ld <= heapD[ch]) break;
        heapNodes[i] = heapNodes[ch];
        heapD[i] = heapD[ch];
        i = ch;
      }
      heapNodes[i] = ln;
      heapD[i] = ld;
    }
    return top;
  };

  // Seed frontier tiles of the reachable component
  for (let i = 0; i < size; i++) {
    if (reachable[i] === 0) continue;
    const x = i % width;
    const y = (i / width) | 0;
    const onFrontier =
      (x > 0 && reachable[i - 1] === 0) ||
      (x + 1 < width && reachable[i + 1] === 0) ||
      (y > 0 && reachable[i - width] === 0) ||
      (y + 1 < height && reachable[i + width] === 0);
    if (onFrontier) {
      distBuf[i] = 0;
      push(i, 0);
    }
  }

  let found = false;
  while (heapSize > 0) {
    const poppedD = heapD[0];
    const curr = pop();
    const currD = distBuf[curr];
    if (poppedD > currD) continue;
    if (curr === targetIdx) {
      found = true;
      break;
    }

    const cx = curr % width;
    const cy = (curr / width) | 0;
    const currH = elevation[curr];

    for (let d = 0; d < 4; d++) {
      const nx = cx + CARDINAL_DX[d];
      const ny = cy + CARDINAL_DY[d];
      if (
        nx <= DEEP_OCEAN_MOAT_WIDTH ||
        nx >= width - DEEP_OCEAN_MOAT_WIDTH - 1 ||
        ny <= DEEP_OCEAN_MOAT_WIDTH ||
        ny >= height - DEEP_OCEAN_MOAT_WIDTH - 1
      ) {
        continue;
      }
      const nIdx = ny * width + nx;
      const nt = terrainId[nIdx];
      if (nt === TerrainId.DEEP_OCEAN) continue;

      const dh = Math.abs(elevation[nIdx] - currH);
      let stepCost = 1.0 + dh * 3.5;

      // Prefer routing cleanly inland away from ocean edges & other CavePortals (except at targetIdx)
      if (nIdx !== targetIdx && grid.coastalDist[nIdx] <= 1) {
        stepCost += 22.0;
      }
      if (nIdx !== targetIdx && grid.cavePortalAt[nIdx] !== 0) {
        stepCost += 60.0;
      }

      if (nt === TerrainId.SHALLOW_WATER) {
        // Emergency shallow-cove sandy causeway bridge (never enters DEEP_OCEAN or 5-tile moat)
        stepCost += 260.0;
      } else if (nt === TerrainId.FRESHWATER_POND) {
        stepCost += 180.0;
      } else if (nt === TerrainId.FRESHWATER_STREAM) {
        stepCost += moveCost[nIdx] >= MOVE_COST_IMPASSABLE ? 14.0 : 3.5;
      } else if (nt === TerrainId.CLIFF_ROCK || slope[nIdx] > CLIFF_SLOPE_THRESHOLD) {
        stepCost += 9.0 + slope[nIdx] * 14.0;
      } else if (slope[nIdx] > SWITCHBACK_MAX_SLOPE) {
        stepCost += 2.5 + slope[nIdx] * 4.0;
      }

      const nd = currD + stepCost;
      if (nd < distBuf[nIdx]) {
        distBuf[nIdx] = nd;
        prevBuf[nIdx] = curr;
        push(nIdx, nd);
      }
    }
  }

  if (!found) return;

  // Trace path back from targetIdx to reachable frontier
  const path: number[] = [];
  let cur = targetIdx;
  let guard = 0;
  while (cur !== -1 && guard <= size) {
    path.push(cur);
    if (reachable[cur] !== 0) break;
    cur = prevBuf[cur];
    guard++;
  }
  path.reverse();
  if (path.length < 2) return;

  // Compute mathematically feasible smooth height profile along the carved path (max step <= 0.34m)
  const pathLen = path.length;
  const MAX_STEP = 0.34;
  const maxTotalDelta = (pathLen - 1) * MAX_STEP;
  const startH = Math.max(0.28, elevation[path[0]]);
  const rawEndH = Math.max(0.28, elevation[path[pathLen - 1]]);
  const isCoastalTarget = grid.coastalDist[targetIdx] <= 1;
  // Keep coastal hubs grounded near sea level; otherwise saddle tall narrow crests cleanly
  const endH = isCoastalTarget
    ? clamp(rawEndH, 0.25, 0.55)
    : Math.max(0.28, clamp(rawEndH, startH - maxTotalDelta, startH + maxTotalDelta));
  const desiredH = new Float32Array(pathLen);

  for (let i = 0; i < pathLen; i++) {
    const t = i / (pathLen - 1);
    desiredH[i] = startH + (endH - startH) * t;
  }

  const rampIndices: number[] = [];

  // When height difference exceeds pathLen * MAX_STEP, also smoothly flare the approach apron around path[0]
  const excessH = Math.abs(startH - endH) - maxTotalDelta;
  if (excessH > 0.1) {
    const flareR = Math.min(7, Math.ceil(excessH / MAX_STEP) + 1);
    const p0x = path[0] % width;
    const p0y = (path[0] / width) | 0;
    const anchorH =
      endH < startH
        ? Math.max(0.28, endH + maxTotalDelta * 0.85)
        : Math.min(15.5, endH - maxTotalDelta * 0.85);
    for (let oy = -flareR; oy <= flareR; oy++) {
      const ny = p0y + oy;
      if (ny <= DEEP_OCEAN_MOAT_WIDTH || ny >= height - DEEP_OCEAN_MOAT_WIDTH - 1) continue;
      for (let ox = -flareR; ox <= flareR; ox++) {
        const nx = p0x + ox;
        if (nx <= DEEP_OCEAN_MOAT_WIDTH || nx >= width - DEEP_OCEAN_MOAT_WIDTH - 1) continue;
        const d = Math.hypot(ox, oy);
        if (d > flareR) continue;
        if (Math.hypot(nx + 0.5 - cabinCenterX, ny + 0.5 - cabinCenterY) <= 5.5) continue;
        const nIdx = ny * width + nx;
        const nt = terrainId[nIdx];
        if (nt <= TerrainId.SHALLOW_WATER || isFreshwaterTerrainId(nt) || grid.cavePortalAt[nIdx] !== 0) continue;
        const maxAllowedDiff = d * MAX_STEP + 0.15;
        elevation[nIdx] = clamp(elevation[nIdx], anchorH - maxAllowedDiff, anchorH + maxAllowedDiff);
        if (d <= 2.5) rampIndices.push(nIdx);
      }
    }
    desiredH[0] = clamp(elevation[path[0]], endH - maxTotalDelta, endH + maxTotalDelta);
    for (let i = 0; i < pathLen; i++) {
      const t = i / (pathLen - 1);
      desiredH[i] = desiredH[0] + (endH - desiredH[0]) * t;
    }
  }

  // Gently pull interior tiles toward natural terrain while strictly preserving <= MAX_STEP everywhere
  for (let iter = 0; iter < 3; iter++) {
    for (let i = 1; i < pathLen - 1; i++) {
      const natural = Math.max(0.28, elevation[path[i]]);
      const blended = desiredH[i] * 0.72 + natural * 0.28;
      const lo = Math.max(desiredH[i - 1] - MAX_STEP, desiredH[i + 1] - MAX_STEP);
      const hi = Math.min(desiredH[i - 1] + MAX_STEP, desiredH[i + 1] + MAX_STEP);
      desiredH[i] = lo <= hi ? clamp(blended, lo, hi) : 0.5 * (desiredH[i - 1] + desiredH[i + 1]);
    }
  }
  for (let i = 0; i < pathLen; i++) {
    const idx = path[i];
    const tx = idx % width;
    const ty = (idx / width) | 0;
    const t = terrainId[idx];

    if (t === TerrainId.SHALLOW_WATER) {
      terrainId[idx] = TerrainId.SHOALS_BEACH;
      biomeIndex[idx] = BIOME_HAUNTED_SHOALS;
      waterDepth[idx] = 0;
      elevation[idx] = Math.max(0.35, desiredH[i]);
      moveCost[idx] = MOVE_COST_ROUGH;
      rampIndices.push(idx);
      continue;
    }

    if (t === TerrainId.FRESHWATER_STREAM || t === TerrainId.FRESHWATER_POND) {
      terrainId[idx] = TerrainId.FRESHWATER_STREAM;
      waterDepth[idx] = 0.18;
      moveCost[idx] = MOVE_COST_SHALLOW_FORD;
      elevation[idx] = Math.max(0.18, desiredH[i]);
      rampIndices.push(idx);
      continue;
    }

    const wasSteepOrBlocked =
      t === TerrainId.CLIFF_ROCK ||
      slope[idx] > SWITCHBACK_MAX_SLOPE ||
      moveCost[idx] >= MOVE_COST_IMPASSABLE;

    // Never deform the flat central Cabin 5x5 core or lower a CavePortal rock archway below 3.05m
    if (Math.hypot(tx + 0.5 - cabinCenterX, ty + 0.5 - cabinCenterY) > 5.5) {
      let nextH = Math.max(0.28, desiredH[i]);
      if (grid.cavePortalAt[idx] !== 0 && nextH < 3.05) {
        nextH = 3.05;
      }
      elevation[idx] = nextH;
    }

    if (wasSteepOrBlocked && i > 0 && i < pathLen - 1) {
      terrainId[idx] = TerrainId.SWITCHBACK_RAMP;
      moveCost[idx] = MOVE_COST_NORMAL;
    } else if (t === TerrainId.CLIFF_ROCK || moveCost[idx] >= MOVE_COST_IMPASSABLE) {
      const b = biomeIndex[idx];
      const nextT = terrainForBiome(b, elevation[idx]);
      terrainId[idx] = nextT;
      moveCost[idx] = moveCostForTerrain(nextT, 0.25);
    }
    rampIndices.push(idx);
  }

  // Gently grade a 2-tile shoulder around the switchback so central-difference slope stays <= 0.42!
  for (let pass = 0; pass < 4; pass++) {
    for (let i = 0; i < rampIndices.length; i++) {
      const rIdx = rampIndices[i];
      const rx = rIdx % width;
      const ry = (rIdx / width) | 0;
      const rh = elevation[rIdx];

      for (let oy = -2; oy <= 2; oy++) {
        const ny = ry + oy;
        if (ny <= DEEP_OCEAN_MOAT_WIDTH || ny >= height - DEEP_OCEAN_MOAT_WIDTH - 1) continue;
        for (let ox = -2; ox <= 2; ox++) {
          if (ox === 0 && oy === 0) continue;
          const nx = rx + ox;
          if (nx <= DEEP_OCEAN_MOAT_WIDTH || nx >= width - DEEP_OCEAN_MOAT_WIDTH - 1) continue;
          const dist = Math.hypot(ox, oy);
          if (dist > 2.25) continue;
          if (Math.hypot(nx + 0.5 - cabinCenterX, ny + 0.5 - cabinCenterY) <= 5.5) continue;

          const nIdx = ny * width + nx;
          const nt = terrainId[nIdx];
          if (nt === TerrainId.DEEP_OCEAN) continue;
          if (nt === TerrainId.SHALLOW_WATER) {
            if (dist <= 1.05) {
              elevation[nIdx] = Math.max(elevation[nIdx], -0.2);
            }
            continue;
          }

          const maxDelta = dist <= 1.05 ? 0.3 : 0.62;
          let clamped = clamp(elevation[nIdx], rh - maxDelta, rh + maxDelta);
          if (grid.cavePortalAt[nIdx] !== 0 && clamped < 3.05) {
            clamped = 3.05;
          }
          elevation[nIdx] = clamped;
        }
      }
    }
  }

  // Closed-form central-difference slope guarantor along the carved trail:
  // Ensures |hR - hL| * 0.5 <= 0.28 and |hD - hU| * 0.5 <= 0.28 -> slope <= 0.40 <= SWITCHBACK_MAX_SLOPE!
  const isFixedNeighbor = (nIdx: number): boolean => {
    const nt = terrainId[nIdx];
    if (nt <= TerrainId.SHALLOW_WATER) return true;
    const nx = nIdx % width;
    const ny = (nIdx / width) | 0;
    return Math.hypot(nx + 0.5 - cabinCenterX, ny + 0.5 - cabinCenterY) <= 5.5;
  };

  const minElevForTile = (nIdx: number): number => (grid.cavePortalAt[nIdx] !== 0 ? 3.05 : 0.22);

  // Track modified bounding box so all softened CLIFF_ROCK tiles in the corridor are updated
  let modMinX = width;
  let modMaxX = 0;
  let modMinY = height;
  let modMaxY = 0;
  for (let i = 0; i < rampIndices.length; i++) {
    const rx = rampIndices[i] % width;
    const ry = (rampIndices[i] / width) | 0;
    if (rx < modMinX) modMinX = rx;
    if (rx > modMaxX) modMaxX = rx;
    if (ry < modMinY) modMinY = ry;
    if (ry > modMaxY) modMaxY = ry;
  }
  const bx0 = Math.max(DEEP_OCEAN_MOAT_WIDTH + 1, modMinX - 3);
  const bx1 = Math.min(width - DEEP_OCEAN_MOAT_WIDTH - 2, modMaxX + 3);
  const by0 = Math.max(DEEP_OCEAN_MOAT_WIDTH + 1, modMinY - 3);
  const by1 = Math.min(height - DEEP_OCEAN_MOAT_WIDTH - 2, modMaxY + 3);

  // When resolving a multi-trail collision (round >= 1), run a local Laplacian saddle blend
  // BEFORE enforceAxisPair while protecting tall non-ramp Obsidian summits (>= 7.5m).
  if (useLaplacianBlend && rampIndices.length > 0) {
    const onPath = new Uint8Array(size);
    for (let i = 0; i < pathLen; i++) onPath[path[i]] = 1;
    const boxW = bx1 - bx0 + 1;
    const boxH = by1 - by0 + 1;
    const tmp = new Float32Array(boxW * boxH);

    for (let iter = 0; iter < 5; iter++) {
      for (let y = by0; y <= by1; y++) {
        const rowOff = y * width;
        const tRow = (y - by0) * boxW;
        for (let x = bx0; x <= bx1; x++) {
          const idx = rowOff + x;
          const nt = terrainId[idx];
          if (
            nt <= TerrainId.SHALLOW_WATER ||
            Math.hypot(x + 0.5 - cabinCenterX, y + 0.5 - cabinCenterY) <= 5.5 ||
            (onPath[idx] === 0 && elevation[idx] >= 7.5)
          ) {
            tmp[tRow + (x - bx0)] = elevation[idx];
            continue;
          }
          const avg =
            0.4 * elevation[idx] +
            0.15 * (elevation[idx - 1] + elevation[idx + 1] + elevation[idx - width] + elevation[idx + width]);
          tmp[tRow + (x - bx0)] = Math.max(minElevForTile(idx), avg);
        }
      }
      for (let y = by0; y <= by1; y++) {
        const rowOff = y * width;
        const tRow = (y - by0) * boxW;
        for (let x = bx0; x <= bx1; x++) {
          elevation[rowOff + x] = tmp[tRow + (x - bx0)];
        }
      }
    }
  }

  const enforceAxisPair = (idxA: number, idxB: number, maxDiff: number): void => {
    const hA = elevation[idxA];
    const hB = elevation[idxB];
    const diff = hB - hA;
    if (Math.abs(diff) <= maxDiff) return;

    const fixA = isFixedNeighbor(idxA);
    const fixB = isFixedNeighbor(idxB);
    if (fixA && !fixB) {
      elevation[idxB] = Math.max(minElevForTile(idxB), hA + (diff > 0 ? maxDiff : -maxDiff));
    } else if (fixB && !fixA) {
      elevation[idxA] = Math.max(minElevForTile(idxA), hB - (diff > 0 ? maxDiff : -maxDiff));
    } else if (!fixA && !fixB) {
      const mid = 0.5 * (hA + hB);
      const half = maxDiff * 0.48;
      elevation[idxA] = Math.max(minElevForTile(idxA), diff > 0 ? mid - half : mid + half);
      elevation[idxB] = Math.max(minElevForTile(idxB), diff > 0 ? mid + half : mid - half);
      // Re-symmetrize if one side hit its CavePortal 3.05m minimum floor
      if (elevation[idxA] - elevation[idxB] > maxDiff) {
        elevation[idxB] = Math.max(minElevForTile(idxB), elevation[idxA] - maxDiff);
      } else if (elevation[idxB] - elevation[idxA] > maxDiff) {
        elevation[idxA] = Math.max(minElevForTile(idxA), elevation[idxB] - maxDiff);
      }
    }
  };

  // For any coastal ramp tile still bordering SHALLOW_WATER, gently shelve adjacent shallow water to -0.05m
  for (let i = 0; i < pathLen; i++) {
    const pIdx = path[i];
    const px = pIdx % width;
    const py = (pIdx / width) | 0;
    for (let d = 0; d < 4; d++) {
      const nx = px + CARDINAL_DX[d];
      const ny = py + CARDINAL_DY[d];
      if (nx <= DEEP_OCEAN_MOAT_WIDTH - 1 || nx >= width - DEEP_OCEAN_MOAT_WIDTH || ny <= DEEP_OCEAN_MOAT_WIDTH - 1 || ny >= height - DEEP_OCEAN_MOAT_WIDTH) {
        continue;
      }
      const nIdx = ny * width + nx;
      if (terrainId[nIdx] === TerrainId.SHALLOW_WATER) {
        elevation[nIdx] = Math.max(elevation[nIdx], -0.06);
      }
    }
  }

  for (let pass = 0; pass < 6; pass++) {
    for (let i = 0; i < rampIndices.length; i++) {
      const rIdx = rampIndices[i];
      const rx = rIdx % width;
      const ry = (rIdx / width) | 0;
      if (rx > 0) enforceAxisPair(rIdx, rIdx - 1, 0.36);
      if (rx + 1 < width) enforceAxisPair(rIdx, rIdx + 1, 0.36);
      if (ry > 0) enforceAxisPair(rIdx, rIdx - width, 0.36);
      if (ry + 1 < height) enforceAxisPair(rIdx, rIdx + width, 0.36);
      if (rx > 0 && rx + 1 < width) {
        enforceAxisPair(rIdx - 1, rIdx + 1, 0.54);
      }
      if (ry > 0 && ry + 1 < height) {
        enforceAxisPair(rIdx - width, rIdx + width, 0.54);
      }
    }
  }

  // Recompute continuous slope field and clear any lingering CLIFF_ROCK across the entire smoothed corridor box
  computeSlopeField(elevation, slope, width, height);
  for (let y = by0; y <= by1; y++) {
    const rowOff = y * width;
    for (let x = bx0; x <= bx1; x++) {
      const nIdx = rowOff + x;
      const nt = terrainId[nIdx];
      if (nt === TerrainId.CLIFF_ROCK && slope[nIdx] <= CLIFF_SLOPE_THRESHOLD) {
        const nextT = terrainForBiome(biomeIndex[nIdx], elevation[nIdx]);
        terrainId[nIdx] = nextT;
        moveCost[nIdx] = moveCostForTerrain(nextT, slope[nIdx]);
      }
    }
  }
}

/**
 * Checks the digital-topology simple-point condition on the 8-ring around `(tx, ty)`:
 * placing an obstacle here CANNOT split a 1-tile corridor or disconnect local walkability.
 */
function canPlaceObstacleWithoutChokepoint(
  grid: WorldGrid,
  blocked: Uint8Array,
  tx: number,
  ty: number,
): boolean {
  const { width, height, slope } = grid;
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
      open =
        isTraversableSurfaceTile(grid, nIdx) &&
        slope[nIdx] <= CLIFF_SLOPE_THRESHOLD &&
        blocked[nIdx] === 0;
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

/** Bridson O(N) 2D Poisson-disc point sampler across `[0, width) x [0, height)`. */
function bridsonPoissonDisc(
  width: number,
  height: number,
  minDist: number,
  rng: SeededRng,
  kAttempts = 18,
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
 * Rev 4.0 6-Pass Living-Island Procedural Generator (`generatorVersion: 4`, supports 64/80/96/128):
 * - Pass 1: Warped FBM landmass + Ridged Multifractal Obsidian Mountain spine (`7..16m`) + sea cliffs + 5-tile abyssal moat (`-3.5..0m`)
 * - Pass 2: 6x Thermal Erosion + Deterministic Droplet Hydraulic Erosion + continuous `slope`
 * - Pass 3: Hydrology (2–4 springs -> streams, ponds, waterfalls `Δh >= 1.2m`, `waterDepth`, `flowAccum`, shallow fords)
 * - Pass 4: Cabin plateau terracing (`r = 7`, `~2.2m`) + island continuity + slope-constrained BFS & `SWITCHBACK_RAMP` trail carving
 * - Pass 5: Stacked Subterranean `CavernGrid` (3–5 cliff `CavePortal`s, 6–10 vaulted chambers, Prim's MST + 2 loops, 3x CA, 5 cavern zones, `deepheart_sanctum`)
 * - Pass 6: Organic non-pie biome classification + quotas + climate/canopy/wetness + coarse orographic wind field + landmarks & obstacles.
 */
export function generateIslandV4(
  config: WorldConfig,
  content: ContentRegistries,
): GeneratedWorldData {
  const { width, height, seed } = config;
  const size = width * height;
  const grid = allocateWorldGrid(width, height);

  // Domain-isolated deterministic sfc32 PRNG substreams
  const rngTerrain = SeededRng.forDomain(seed, 'v4-terrain');
  const rngErosion = SeededRng.forDomain(seed, 'v4-erosion');
  const rngHydro = SeededRng.forDomain(seed, 'v4-hydro');
  const rngBiome = SeededRng.forDomain(seed, 'v4-biome');
  const rngCavern = SeededRng.forDomain(seed, 'v4-cavern');
  const rngLandmark = SeededRng.forDomain(seed, 'v4-landmark');
  const rngFlora = SeededRng.forDomain(seed, 'v4-flora');

  const elevNoise = new OpenSimplex2S(rngTerrain);
  const ridgeNoise = new OpenSimplex2S(rngTerrain);
  const moistNoise = new OpenSimplex2S(rngBiome);
  const spookNoise = new OpenSimplex2S(rngBiome);
  const climateNoise = new OpenSimplex2S(rngBiome);
  const canopyNoise = new OpenSimplex2S(rngFlora);

  // ═══════════════════════════════════════════════════════════════════════════
  // PASS 1: Continental Mask, Warped FBM Hills, Ridged Obsidian Mountains & Moat
  // ═══════════════════════════════════════════════════════════════════════════
  const halfW = width * 0.5;
  const halfH = height * 0.5;
  const usableRadius = Math.min(halfW, halfH) - (DEEP_OCEAN_MOAT_WIDTH + 1);
  const scaleNorm = 80 / Math.max(64, width);

  const warpFreq = 0.024 * scaleNorm;
  const warpAmp = width * 0.085;
  const hillFreq = 0.044 * scaleNorm;
  const ridgeFreq = 0.056 * scaleNorm;
  const moistFreq = 0.034 * scaleNorm;
  const spookFreq = 0.03 * scaleNorm;

  const phi1 = rngTerrain.range(0, Math.PI * 2);
  const phi2 = rngTerrain.range(0, Math.PI * 2);
  // Seeded Obsidian Mountain Spine arc offset away from central valley
  const spineAngle = rngTerrain.range(0, Math.PI * 2);
  const cliffCoastAngle = spineAngle + rngTerrain.range(-0.35, 0.35);

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    const dy = y + 0.5 - halfH;
    for (let x = 0; x < width; x++) {
      const idx = rowOff + x;
      const borderDist = Math.min(x, y, width - 1 - x, height - 1 - y);
      const dx = x + 0.5 - halfW;
      const theta = Math.atan2(dy, dx);

      // Domain-warped coordinates for organic coastline & rolling relief
      const wx = elevNoise.fbm2D(x * warpFreq + 3.1, y * warpFreq + 7.7, 2, 2.0, 0.5) * warpAmp;
      const wy = elevNoise.fbm2D(x * warpFreq - 6.4, y * warpFreq + 2.9, 2, 2.0, 0.5) * warpAmp;

      const wdx = dx + wx * 0.52;
      const wdy = dy + wy * 0.52;
      const dEuclid = Math.hypot(wdx, wdy) / usableRadius;
      const dCheb = Math.max(Math.abs(wdx), Math.abs(wdy)) / usableRadius;
      const dBlend = dEuclid * 0.74 + dCheb * 0.26;

      // 3-to-5 lobe harmonic modulation producing coves & capes
      const lobe = 1 + 0.13 * Math.cos(3 * theta + phi1) + 0.08 * Math.sin(5 * theta + phi2);
      const rEff = dBlend / (1.03 * lobe);

      // Smooth continental mask: > 0 inland, < 0 ocean
      const landFactor = 1 - Math.pow(Math.max(0, rEff), 2.55);

      let elev: number;
      if (landFactor <= 0) {
        // Ocean shelf descending smoothly down to -3.5m abyss
        const seaDepthT = clamp01(-landFactor * 2.2);
        elev = -0.18 - seaDepthT * 3.1;
      } else {
        // Base rolling autumn hills (0.25m .. 5.2m)
        const hillFbm = elevNoise.fbm01((x + wx) * hillFreq, (y + wy) * hillFreq, 4, 2.0, 0.5);
        const shelfProfile = Math.pow(landFactor, 0.72);
        elev = 0.25 + shelfProfile * (1.55 + hillFbm * 3.85);

        // Obsidian Mountain Spine: ridged multifractal arc rising 7.0m..15.8m
        const normR = Math.hypot(dx, dy) / usableRadius;
        const dSpineAng = Math.abs(angleDiffSigned(theta, spineAngle));
        const angEnvelope = 1 - smoothstep(0.42, 1.32, dSpineAng);
        const radEnvelope =
          smoothstep(0.24, 0.46, normR) * (1 - smoothstep(0.76, 0.98, normR));
        const spineMask = angEnvelope * radEnvelope;

        if (spineMask > 0.005) {
          const ridged = ridgeNoise.warpedRidged2D(
            x,
            y,
            ridgeFreq,
            warpFreq * 1.1,
            warpAmp * 0.45,
            4,
            2.05,
            0.52,
          );
          elev += spineMask * (4.8 + ridged * 8.4);
        }

        // Windward coastal sea cliffs near mountain flank vs gentle leeward sandy coves
        const dCliffAng = Math.abs(angleDiffSigned(theta, cliffCoastAngle));
        if (dCliffAng < 0.75 && normR > 0.62 && landFactor > 0.06) {
          const cliffMask = (1 - smoothstep(0.2, 0.75, dCliffAng)) * smoothstep(0.62, 0.85, normR);
          elev += cliffMask * 2.4;
        }

        // Gentle central valley bias so Cabin sits in a sheltered hollow framed by hills/mountains
        const distCenter = Math.hypot(dx, dy);
        if (distCenter < 11.5) {
          const valleyBlend = 1 - smoothstep(4.5, 11.5, distCenter);
          elev = elev * (1 - valleyBlend * 0.75) + 2.35 * (valleyBlend * 0.75);
        }
      }

      // Hard outer 5-tile deep abyssal ocean moat (-3.5m .. -1.2m)
      if (borderDist < DEEP_OCEAN_MOAT_WIDTH) {
        const moatT = borderDist / DEEP_OCEAN_MOAT_WIDTH;
        elev = -3.45 + moatT * 1.95; // -3.45m at rim .. -1.50m at borderDist 4
      } else if (borderDist === DEEP_OCEAN_MOAT_WIDTH) {
        elev = Math.min(elev, -0.35);
      } else if (borderDist === DEEP_OCEAN_MOAT_WIDTH + 1) {
        elev = Math.min(elev, 1.4);
      }

      grid.elevation[idx] = clamp(elev, -3.5, 16.0);

      // Independent moisture & spookiness fields
      const rawMoist = moistNoise.fbm01(x * moistFreq + 19.3, y * moistFreq - 11.7, 3, 2.0, 0.5);
      const lowBoost = elev >= 0 && elev < 1.8 ? (1.8 - elev) * 0.18 : 0;
      const highDry = elev > 5.0 ? Math.min(0.28, (elev - 5.0) * 0.04) : 0;
      grid.moisture[idx] = clamp01(rawMoist * 0.88 + lowBoost - highDry);

      const normDist = clamp01(Math.hypot(dx, dy) / usableRadius);
      const rawSpook = spookNoise.fbm01(x * spookFreq - 27.1, y * spookFreq + 14.5, 2, 2.0, 0.5);
      grid.spookiness[idx] = clamp01(normDist * 0.56 + rawSpook * 0.44);
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // PASS 2: Geomorphology — 6x Thermal Erosion + Droplet Hydraulic Erosion
  // ═══════════════════════════════════════════════════════════════════════════
  runThermalErosion(grid.elevation, width, height, 6, 0.74, 0.28);

  const dropletCount =
    width <= 64 ? 5000 : width <= 80 ? 8000 : width <= 96 ? 10500 : 14000;
  const sedimentDeposit = new Float32Array(size);
  runHydraulicErosion(grid.elevation, sedimentDeposit, width, height, dropletCount, rngErosion);

  // Re-enforce hard 5-tile abyssal moat & guarantee dramatic Obsidian peak relief (8.5..15.8m)
  let maxPeak = 0;
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const idx = rowOff + x;
      const borderDist = Math.min(x, y, width - 1 - x, height - 1 - y);
      if (borderDist < DEEP_OCEAN_MOAT_WIDTH) {
        const moatT = borderDist / DEEP_OCEAN_MOAT_WIDTH;
        grid.elevation[idx] = -3.45 + moatT * 1.95;
      } else if (borderDist === DEEP_OCEAN_MOAT_WIDTH) {
        grid.elevation[idx] = Math.min(grid.elevation[idx], -0.25);
      } else if (grid.elevation[idx] > maxPeak) {
        maxPeak = grid.elevation[idx];
      }
    }
  }

  if (maxPeak > 3.0 && maxPeak < 9.5) {
    const boostTarget = 11.2;
    const scale = (boostTarget - 3.0) / (maxPeak - 3.0);
    for (let i = 0; i < size; i++) {
      if (grid.elevation[i] > 3.0) {
        grid.elevation[i] = clamp(3.0 + (grid.elevation[i] - 3.0) * scale, -3.5, 15.8);
      }
    }
  }

  computeSlopeField(grid.elevation, grid.slope, width, height);

  // ═══════════════════════════════════════════════════════════════════════════
  // PASS 3: Hydrology — Springs, Streams, Ponds, Waterfalls, Fords & FlowAccum
  // ═══════════════════════════════════════════════════════════════════════════
  const centerTileX = Math.floor(width / 2);
  const centerTileY = Math.floor(height / 2);
  const hydro = generateHydrology(grid, centerTileX, centerTileY, rngHydro);
  computeSlopeField(grid.elevation, grid.slope, width, height);

  // ═══════════════════════════════════════════════════════════════════════════
  // PASS 4A: Cabin Plateau Terracing (r = 7, ~2.2m near stream) & Island Continuity
  // ═══════════════════════════════════════════════════════════════════════════
  // Distance from every central tile to nearest freshwater stream for cozy riverside Cabin placement
  const streamCoords: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < size; i++) {
    if (isFreshwaterTerrainId(grid.terrainId[i])) {
      streamCoords.push({ x: i % width, y: (i / width) | 0 });
    }
  }

  let bestCabinX = centerTileX;
  let bestCabinY = centerTileY;
  let bestPlateauScore = -Infinity;

  for (let ty = centerTileY - 6; ty <= centerTileY + 5; ty++) {
    for (let tx = centerTileX - 6; tx <= centerTileX + 5; tx++) {
      const idx = ty * width + tx;
      if (grid.elevation[idx] < 0.6 || grid.waterDepth[idx] > 0) continue;

      // Ensure no freshwater cuts through immediate Cabin 5x5 core or overlaps a waterfall
      let touchesWaterInCore = false;
      for (let oy = -5; oy <= 5 && !touchesWaterInCore; oy++) {
        for (let ox = -5; ox <= 5; ox++) {
          if (ox * ox + oy * oy > 30) continue;
          const nIdx = (ty + oy) * width + (tx + ox);
          if (grid.waterDepth[nIdx] > 0 || grid.elevation[nIdx] <= 0.1) {
            touchesWaterInCore = true;
            break;
          }
        }
      }
      if (touchesWaterInCore) continue;

      let minStreamDist = 30;
      for (let s = 0; s < streamCoords.length; s++) {
        const d = Math.hypot(tx - streamCoords[s].x, ty - streamCoords[s].y);
        if (d < minStreamDist) minStreamDist = d;
      }
      // Prefer a flat central spot comfortably near a freshwater stream (8..15 tiles away)
      const streamBonus = minStreamDist >= 7.5 && minStreamDist <= 16 ? 1.4 - Math.abs(minStreamDist - 10.5) * 0.12 : 0;
      const centerDist = Math.hypot(tx - centerTileX, ty - centerTileY);
      const score =
        2.0 -
        Math.abs(grid.elevation[idx] - 2.2) * 0.65 -
        grid.slope[idx] * 3.0 -
        centerDist * 0.12 +
        streamBonus;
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

  // Smoothly terrace central Whispering Pine Woods Cabin plateau (r = 7, flat ~2.2m)
  const blendR = Math.ceil(CABIN_PLATEAU_RADIUS + 1.5);
  for (let dy = -blendR; dy <= blendR; dy++) {
    const ty = bestCabinY + dy;
    if (ty <= DEEP_OCEAN_MOAT_WIDTH || ty >= height - DEEP_OCEAN_MOAT_WIDTH - 1) continue;
    for (let dx = -blendR; dx <= blendR; dx++) {
      const tx = bestCabinX + dx;
      if (tx <= DEEP_OCEAN_MOAT_WIDTH || tx >= width - DEEP_OCEAN_MOAT_WIDTH - 1) continue;
      const dist = Math.hypot(dx, dy);
      if (dist > CABIN_PLATEAU_RADIUS + 1.2) continue;

      const idx = ty * width + tx;
      // Preserve nearby streams outside the core Cabin 5.5-tile apron
      if (dist > 5.5 && isFreshwaterTerrainId(grid.terrainId[idx])) continue;

      const blend = dist <= 5.8 ? 1 : 1 - smoothstep(5.8, CABIN_PLATEAU_RADIUS + 1.2, dist);
      grid.elevation[idx] = grid.elevation[idx] * (1 - blend) + 2.2 * blend;
      grid.moisture[idx] = grid.moisture[idx] * (1 - blend * 0.7) + 0.48 * (blend * 0.7);
      grid.spookiness[idx] = grid.spookiness[idx] * (1 - blend * 0.85) + 0.16 * (blend * 0.85);
      if (dist <= 5.5) {
        grid.waterDepth[idx] = 0;
        grid.terrainId[idx] = TerrainId.PINE_MOSS;
        grid.biomeIndex[idx] = BIOME_PINE_WOODS;
        grid.moveCost[idx] = MOVE_COST_NORMAL;
      }
    }
  }

  // Assign preliminary ocean vs land before continuity pass (preserving streams & ponds!)
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const idx = rowOff + x;
      const existing = grid.terrainId[idx];
      if (isFreshwaterTerrainId(existing) && grid.elevation[idx] > 0.0) {
        continue;
      }
      const h = grid.elevation[idx];
      if (h < -0.85) {
        grid.terrainId[idx] = TerrainId.DEEP_OCEAN;
        grid.biomeIndex[idx] = BIOME_OCEAN;
        grid.waterDepth[idx] = 0;
        grid.moveCost[idx] = MOVE_COST_IMPASSABLE;
      } else if (h < 0.0) {
        grid.terrainId[idx] = TerrainId.SHALLOW_WATER;
        grid.biomeIndex[idx] = BIOME_OCEAN;
        grid.waterDepth[idx] = 0;
        grid.moveCost[idx] = MOVE_COST_IMPASSABLE;
      } else {
        grid.terrainId[idx] = TerrainId.PINE_MOSS;
        grid.biomeIndex[idx] = BIOME_PINE_WOODS;
        grid.moveCost[idx] = MOVE_COST_NORMAL;
      }
    }
  }

  // Ensure main landmass connectivity across ocean bays + band shallow coast + compute coastalDist
  ensureIslandMassConnectivity(grid, porchCoord);
  bandShallowWaterAroundCoast(grid);
  computeCoastalDistanceField(grid);
  computeSlopeField(grid.elevation, grid.slope, width, height);

  // Pick a natural sheltered pine corridor angle (pointing away from mountains/ocean) for Day-1 Stump
  let pineCorridorAngle = angleDiffSigned(spineAngle + Math.PI, 0);
  let bestCorridorScore = -Infinity;
  for (let k = 0; k < 16; k++) {
    const candAngle = (k * Math.PI * 2) / 16 + rngBiome.range(-0.1, 0.1);
    const probeX = Math.round(cabinCenterX + Math.cos(candAngle) * 14.0);
    const probeY = Math.round(cabinCenterY + Math.sin(candAngle) * 14.0);
    if (probeX < 7 || probeY < 7 || probeX >= width - 7 || probeY >= height - 7) continue;
    const pIdx = probeY * width + probeX;
    if (!isWalkableTerrainId(grid.terrainId[pIdx])) continue;
    const h = grid.elevation[pIdx];
    const score =
      (h >= 1.4 && h <= 5.2 ? 6.0 : -4.0) -
      grid.slope[pIdx] * 5.0 +
      Math.min(grid.coastalDist[pIdx], 6) * 0.8 +
      rngBiome.range(0, 1.2);
    if (score > bestCorridorScore) {
      bestCorridorScore = score;
      pineCorridorAngle = candAngle;
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // PASS 6A: Organic Non-Pie Surface Biomes & Minimum Area Quotas
  // ═══════════════════════════════════════════════════════════════════════════
  classifyOrganicIslandBiomes(
    grid,
    {
      cabinCenterX,
      cabinCenterY,
      plateauRadius: CABIN_PLATEAU_RADIUS,
      pineCorridorAngle,
      sedimentDeposit,
      climateNoise,
    },
    content,
    rngBiome,
  );
  bandShallowWaterAroundCoast(grid);
  computeCoastalDistanceField(grid);

  // ═══════════════════════════════════════════════════════════════════════════
  // PASS 5: Stacked Subterranean CavernGrid & Sculpted Surface Cave Mouths
  // ═══════════════════════════════════════════════════════════════════════════
  const cavernResult = generateCaverns(grid, cabinCenterX, cabinCenterY, content, rngCavern);
  const { cavern, portals, cavernShrine, cavernObstacles } = cavernResult;
  computeSlopeField(grid.elevation, grid.slope, width, height);

  // ═══════════════════════════════════════════════════════════════════════════
  // PASS 4B: Place All 8 Surface Landmarks & Carve Guaranteed Switchback Ramps
  // ═══════════════════════════════════════════════════════════════════════════
  const shrines: GeneratedShrinePlacement[] = [];
  const surfaceShrineCoords: TileCoord[] = [];

  const isFarEnoughFromShrinesAndPortals = (tx: number, ty: number, minDist: number): boolean => {
    const minSq = minDist * minDist;
    for (let i = 0; i < surfaceShrineCoords.length; i++) {
      const dx = tx - surfaceShrineCoords[i].tx;
      const dy = ty - surfaceShrineCoords[i].ty;
      if (dx * dx + dy * dy < minSq) return false;
    }
    for (let p = 0; p < portals.length; p++) {
      const dPortal = Math.hypot(tx - portals[p].surfaceTx, ty - portals[p].surfaceTy);
      const dExit = Math.hypot(tx - portals[p].surfaceExitTx, ty - portals[p].surfaceExitTy);
      if (dPortal < 3.5 || dExit < 3.0) return false;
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

  const countDryWalkable8 = (tx: number, ty: number): number => {
    let count = 0;
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        if (ox === 0 && oy === 0) continue;
        const nx = tx + ox;
        const ny = ty + oy;
        if (
          nx >= 0 &&
          ny >= 0 &&
          nx < width &&
          ny < height &&
          isWalkableTerrainId(grid.terrainId[ny * width + nx])
        ) {
          count++;
        }
      }
    }
    return count;
  };

  const hasCardinalShallowWater = (tx: number, ty: number): boolean =>
    (tx > 0 && grid.terrainId[ty * width + tx - 1] === TerrainId.SHALLOW_WATER) ||
    (tx + 1 < width && grid.terrainId[ty * width + tx + 1] === TerrainId.SHALLOW_WATER) ||
    (ty > 0 && grid.terrainId[(ty - 1) * width + tx] === TerrainId.SHALLOW_WATER) ||
    (ty + 1 < height && grid.terrainId[(ty + 1) * width + tx] === TerrainId.SHALLOW_WATER);

  // Place Day-1 Hollow Hearth Stump strictly 12..17 tiles from Cabin in Whispering Pine Woods
  const placeHollowStump = (): GeneratedShrinePlacement => {
    let bestTx = -1;
    let bestTy = -1;
    let bestScore = -Infinity;

    for (let ty = DEEP_OCEAN_MOAT_WIDTH + 1; ty < height - DEEP_OCEAN_MOAT_WIDTH - 1; ty++) {
      for (let tx = DEEP_OCEAN_MOAT_WIDTH + 1; tx < width - DEEP_OCEAN_MOAT_WIDTH - 1; tx++) {
        const idx = ty * width + tx;
        if (!isWalkableTerrainId(grid.terrainId[idx])) continue;
        if (grid.cavePortalAt[idx] !== 0) continue;
        const dist = Math.hypot(tx + 0.5 - cabinCenterX, ty + 0.5 - cabinCenterY);
        if (dist < 12.0 || dist > 16.8) continue;
        if (!isFarEnoughFromShrinesAndPortals(tx, ty, 3.5)) continue;

        const isPine = grid.biomeIndex[idx] === BIOME_PINE_WOODS;
        const score =
          (isPine ? 100 : 0) +
          Math.min(grid.coastalDist[idx], 4) * 5 +
          countDryWalkable8(tx, ty) * 2.5 -
          grid.slope[idx] * 8 -
          Math.abs(dist - 14.2) * 2.5 +
          rngLandmark.range(0, 2.5);

        if (score > bestScore) {
          bestScore = score;
          bestTx = tx;
          bestTy = ty;
        }
      }
    }

    if (bestTx < 0) {
      bestTx = clamp(Math.round(cabinCenterX + Math.cos(pineCorridorAngle) * 14), 7, width - 8);
      bestTy = clamp(Math.round(cabinCenterY + Math.sin(pineCorridorAngle) * 14), 7, height - 8);
    }

    const chosenIdx = bestTy * width + bestTx;
    if (grid.biomeIndex[chosenIdx] !== BIOME_PINE_WOODS || !isWalkableTerrainId(grid.terrainId[chosenIdx])) {
      for (let oy = -2; oy <= 2; oy++) {
        for (let ox = -2; ox <= 2; ox++) {
          if (ox * ox + oy * oy > 5) continue;
          const nx = bestTx + ox;
          const ny = bestTy + oy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const nIdx = ny * width + nx;
          if (isLandTerrain(grid.terrainId[nIdx]) && !isFreshwaterTerrainId(grid.terrainId[nIdx]) && grid.coastalDist[nIdx] >= 2) {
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

    levelSmallLandingPad(grid, bestTx, bestTy, cabinCenterX, cabinCenterY);
    surfaceShrineCoords.push({ tx: bestTx, ty: bestTy });
    return {
      shrineId: 'hollow_hearth_stump',
      tx: bestTx,
      ty: bestTy,
      biomeId: 'whispering_pine_woods',
      layer: 0,
    };
  };

  shrines.push(placeHollowStump());

  // Place the remaining 5 inland surface Biome Shrines (most constrained biome first)
  const biomeTileTotals = new Int32Array(8);
  for (let i = 0; i < size; i++) {
    biomeTileTotals[grid.biomeIndex[i]]++;
  }

  const remainingSurfaceShrines = content.shrines
    .all()
    .filter(
      (s) =>
        s.layer === 0 &&
        s.id !== 'hollow_hearth_stump' &&
        s.id !== 'old_ferry_pier' &&
        s.id !== 'sunken_lighthouse_cape',
    )
    .sort((a, b) => biomeTileTotals[biomeIdToIndex(a.biomeId)] - biomeTileTotals[biomeIdToIndex(b.biomeId)]);

  const poissonShrinePoints = bridsonPoissonDisc(width, height, 6.0, rngLandmark, 16);

  for (let s = 0; s < remainingSurfaceShrines.length; s++) {
    const def = remainingSurfaceShrines[s];
    const targetBIdx = biomeIdToIndex(def.biomeId);
    let chosen: TileCoord | null = null;

    for (let minSp = SHRINE_MIN_SPACING; minSp >= 7 && chosen === null; minSp -= 1) {
      let bestScore = -Infinity;

      for (let i = 0; i < poissonShrinePoints.length; i++) {
        const pt = poissonShrinePoints[i];
        const idx = pt.ty * width + pt.tx;
        if (grid.biomeIndex[idx] !== targetBIdx) continue;
        if (!isWalkableTerrainId(grid.terrainId[idx])) continue;
        if (Math.hypot(pt.tx + 0.5 - cabinCenterX, pt.ty + 0.5 - cabinCenterY) < minSp) continue;
        if (!isFarEnoughFromShrinesAndPortals(pt.tx, pt.ty, minSp)) continue;

        const score =
          countSameBiomeNeighbors(pt.tx, pt.ty, targetBIdx) * 3 +
          countDryWalkable8(pt.tx, pt.ty) * 2.5 -
          grid.slope[idx] * 6 +
          Math.min(grid.coastalDist[idx], 5) * 1.5 +
          rngLandmark.range(0, 3);
        if (score > bestScore) {
          bestScore = score;
          chosen = pt;
        }
      }

      if (chosen === null) {
        bestScore = -Infinity;
        for (let ty = DEEP_OCEAN_MOAT_WIDTH + 1; ty < height - DEEP_OCEAN_MOAT_WIDTH - 1; ty++) {
          const rowOff = ty * width;
          for (let tx = DEEP_OCEAN_MOAT_WIDTH + 1; tx < width - DEEP_OCEAN_MOAT_WIDTH - 1; tx++) {
            const idx = rowOff + tx;
            if (grid.biomeIndex[idx] !== targetBIdx) continue;
            if (!isWalkableTerrainId(grid.terrainId[idx])) continue;
            if (Math.hypot(tx + 0.5 - cabinCenterX, ty + 0.5 - cabinCenterY) < minSp) continue;
            if (!isFarEnoughFromShrinesAndPortals(tx, ty, minSp)) continue;

            const score =
              countSameBiomeNeighbors(tx, ty, targetBIdx) * 3 +
              countDryWalkable8(tx, ty) * 2.5 -
              grid.slope[idx] * 6 +
              Math.min(grid.coastalDist[idx], 5) * 1.5 +
              rngLandmark.range(0, 2.5);
            if (score > bestScore) {
              bestScore = score;
              chosen = { tx, ty };
            }
          }
        }
      }
    }

    // Fallback: any tile of target biome (even if cliff, we level a landing pad!)
    if (chosen === null) {
      for (let i = 0; i < size; i++) {
        if (
          grid.biomeIndex[i] === targetBIdx &&
          isLandTerrain(grid.terrainId[i]) &&
          !isFreshwaterTerrainId(grid.terrainId[i]) &&
          grid.cavePortalAt[i] === 0
        ) {
          chosen = { tx: i % width, ty: (i / width) | 0 };
          break;
        }
      }
    }

    const finalCoord = chosen ?? { tx: clamp(bestCabinX + 12, 7, width - 8), ty: bestCabinY };
    const fIdx = finalCoord.ty * width + finalCoord.tx;
    grid.biomeIndex[fIdx] = targetBIdx;
    grid.terrainId[fIdx] = terrainForBiome(targetBIdx, grid.elevation[fIdx]);
    grid.moveCost[fIdx] = moveCostForTerrain(grid.terrainId[fIdx], 0.2);
    levelSmallLandingPad(grid, finalCoord.tx, finalCoord.ty, cabinCenterX, cabinCenterY);

    surfaceShrineCoords.push(finalCoord);
    shrines.push({
      shrineId: def.id,
      tx: finalCoord.tx,
      ty: finalCoord.ty,
      biomeId: def.biomeId,
      layer: 0,
    });
  }

  // Place Old Ferry Pier & Sunken Lighthouse Cape on opposite Haunted Shoals promontories touching SHALLOW_WATER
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
        if (!isFarEnoughFromShrinesAndPortals(c.tx, c.ty, minSp)) continue;
        const walk8 = countDryWalkable8(c.tx, c.ty);
        if (walk8 < 2) continue;
        const oppBonus = opposeCoord ? Math.hypot(c.tx - opposeCoord.tx, c.ty - opposeCoord.ty) * 3.0 : 0;
        const score = oppBonus + walk8 * 4 - grid.slope[c.ty * width + c.tx] * 6 + rngLandmark.range(0, 5);
        if (score > bestScore) {
          bestScore = score;
          best = c;
        }
      }
    }

    // Fallback: any coastalDist === 1 land tile touching shallow water
    if (best === null) {
      for (let ty = DEEP_OCEAN_MOAT_WIDTH + 1; ty < height - DEEP_OCEAN_MOAT_WIDTH - 1; ty++) {
        for (let tx = DEEP_OCEAN_MOAT_WIDTH + 1; tx < width - DEEP_OCEAN_MOAT_WIDTH - 1; tx++) {
          const idx = ty * width + tx;
          if (!isLandTerrain(grid.terrainId[idx]) || isFreshwaterTerrainId(grid.terrainId[idx])) continue;
          if (grid.coastalDist[idx] !== 1 || !hasCardinalShallowWater(tx, ty)) continue;
          const oppBonus = opposeCoord ? Math.hypot(tx - opposeCoord.tx, ty - opposeCoord.ty) * 3 : 0;
          const score = oppBonus + countDryWalkable8(tx, ty) * 2;
          if (score > bestScore) {
            bestScore = score;
            best = { tx, ty };
          }
        }
      }
    }

    const chosen = best ?? { tx: DEEP_OCEAN_MOAT_WIDTH + 2, ty: centerTileY };
    const cIdx = chosen.ty * width + chosen.tx;
    grid.biomeIndex[cIdx] = BIOME_HAUNTED_SHOALS;
    grid.terrainId[cIdx] = TerrainId.SHOALS_BEACH;
    grid.elevation[cIdx] = 0.34;
    grid.moveCost[cIdx] = moveCostForTerrain(TerrainId.SHOALS_BEACH);
    if (shrineId === 'old_ferry_pier') {
      grid.tileFlags[cIdx] |= TILE_FLAG_PIER;
    }
    levelSmallLandingPad(grid, chosen.tx, chosen.ty, cabinCenterX, cabinCenterY, 0.34);

    surfaceShrineCoords.push(chosen);
    return {
      shrineId,
      tx: chosen.tx,
      ty: chosen.ty,
      biomeId: 'haunted_shoals',
      layer: 0,
    };
  };

  const ferryPier = pickBestCoastalHub('old_ferry_pier', null);
  shrines.push(ferryPier);
  const lighthouseCape = pickBestCoastalHub('sunken_lighthouse_cape', {
    tx: ferryPier.tx,
    ty: ferryPier.ty,
  });
  shrines.push(lighthouseCape);

  // Add the 9th shrine: subterranean Deepheart Crystal Sanctum (layer: 1)
  shrines.push(cavernShrine);

  // Order shrines canonically matching content.shrines.all()
  const shrineById = new Map<ShrineId, GeneratedShrinePlacement>();
  for (let i = 0; i < shrines.length; i++) {
    shrineById.set(shrines[i].shrineId, shrines[i]);
  }
  const orderedShrines: GeneratedShrinePlacement[] = [];
  for (const def of content.shrines.all()) {
    const placed = shrineById.get(def.id);
    if (placed) orderedShrines.push(placed);
  }

  // Recompute slopes after shrine landing pads
  computeSlopeField(grid.elevation, grid.slope, width, height);

  // ═══════════════════════════════════════════════════════════════════════════
  // GUARANTEED ACCESS PASS: Slope-Constrained BFS + SWITCHBACK_RAMP Trails
  // Ensures 100% reachability from Cabin porch to ALL 8 surface landmarks AND ALL Cave Mouths!
  // ═══════════════════════════════════════════════════════════════════════════
  const porchIdx = porchCoord.ty * width + porchCoord.tx;
  const bfsVisited = new Uint8Array(size);
  const bfsQueue = new Int32Array(size);
  const dijkstraDist = new Float32Array(size);
  const dijkstraPrev = new Int32Array(size);

  // Ensure every Cave Portal exit tile has a smooth walkable apron right beneath its >=3.05m rock archway
  for (let p = 0; p < portals.length; p++) {
    const portal = portals[p];
    const sIdx = portal.surfaceTy * width + portal.surfaceTx;
    const eIdx = portal.surfaceExitTy * width + portal.surfaceExitTx;
    const portalH = Math.max(3.05, grid.elevation[sIdx]);
    grid.elevation[sIdx] = portalH;
    const exitTargetH = clamp(grid.elevation[eIdx], portalH - 0.45, portalH - 0.15);
    levelSmallLandingPad(
      grid,
      portal.surfaceExitTx,
      portal.surfaceExitTy,
      cabinCenterX,
      cabinCenterY,
      exitTargetH,
    );
    if (!isWalkableTerrainId(grid.terrainId[eIdx])) {
      grid.terrainId[eIdx] = terrainForBiome(grid.biomeIndex[eIdx], grid.elevation[eIdx]);
      grid.moveCost[eIdx] = MOVE_COST_NORMAL;
    }
  }
  computeSlopeField(grid.elevation, grid.slope, width, height);

  const criticalTargets: number[] = [];
  for (let i = 0; i < orderedShrines.length; i++) {
    const sh = orderedShrines[i];
    if ((sh.layer ?? 0) === 0) {
      criticalTargets.push(sh.ty * width + sh.tx);
    }
  }
  for (let p = 0; p < portals.length; p++) {
    criticalTargets.push(portals[p].surfaceExitTy * width + portals[p].surfaceExitTx);
  }

  const ensureAllCriticalTargetsReachable = (): void => {
    for (let round = 0; round < 5; round++) {
      runSlopeConstrainedBfs(grid, porchIdx, bfsVisited, bfsQueue);
      let anyUnreachable = false;
      for (let t = 0; t < criticalTargets.length; t++) {
        const targetIdx = criticalTargets[t];
        if (bfsVisited[targetIdx] !== 0) continue;
        anyUnreachable = true;
        for (let attempt = 0; attempt < 16 && bfsVisited[targetIdx] === 0; attempt++) {
          const tx = targetIdx % width;
          const ty = (targetIdx / width) | 0;
          if (grid.slope[targetIdx] > CLIFF_SLOPE_THRESHOLD || !isTraversableSurfaceTile(grid, targetIdx)) {
            const isCoastal = grid.coastalDist[targetIdx] <= 1;
            levelSmallLandingPad(
              grid,
              tx,
              ty,
              cabinCenterX,
              cabinCenterY,
              isCoastal ? 0.34 : undefined,
            );
            if (!isWalkableTerrainId(grid.terrainId[targetIdx])) {
              const nextT = terrainForBiome(grid.biomeIndex[targetIdx], grid.elevation[targetIdx]);
              grid.terrainId[targetIdx] = nextT;
            }
            grid.moveCost[targetIdx] = MOVE_COST_NORMAL;
            computeSlopeField(grid.elevation, grid.slope, width, height);
          }
          carveSwitchbackTrailToTarget(
            grid,
            bfsVisited,
            targetIdx,
            cabinCenterX,
            cabinCenterY,
            dijkstraDist,
            dijkstraPrev,
            round >= 1 || attempt >= 3,
          );
          runSlopeConstrainedBfs(grid, porchIdx, bfsVisited, bfsQueue);
        }
      }
      if (!anyUnreachable) break;
    }
  };

  ensureAllCriticalTargetsReachable();

  // Also link any large walkable cliff-isolated plateau (>= 16 tiles) with a scenic switchback ramp
  const plateauChecked = new Uint8Array(size);
  let extraRamps = 0;
  for (let i = 0; i < size && extraRamps < 4; i++) {
    if (bfsVisited[i] !== 0 || plateauChecked[i] !== 0) continue;
    if (grid.slope[i] > CLIFF_SLOPE_THRESHOLD || !isTraversableSurfaceTile(grid, i)) continue;

    // Count isolated component size
    let qH = 0;
    let qT = 0;
    plateauChecked[i] = 1;
    bfsQueue[qT++] = i;
    while (qH < qT) {
      const c = bfsQueue[qH++];
      const cx = c % width;
      const cy = (c / width) | 0;
      if (cx > 0 && bfsVisited[c - 1] === 0 && plateauChecked[c - 1] === 0 && grid.slope[c - 1] <= CLIFF_SLOPE_THRESHOLD && isTraversableSurfaceTile(grid, c - 1)) {
        plateauChecked[c - 1] = 1;
        bfsQueue[qT++] = c - 1;
      }
      if (cx + 1 < width && bfsVisited[c + 1] === 0 && plateauChecked[c + 1] === 0 && grid.slope[c + 1] <= CLIFF_SLOPE_THRESHOLD && isTraversableSurfaceTile(grid, c + 1)) {
        plateauChecked[c + 1] = 1;
        bfsQueue[qT++] = c + 1;
      }
      if (cy > 0 && bfsVisited[c - width] === 0 && plateauChecked[c - width] === 0 && grid.slope[c - width] <= CLIFF_SLOPE_THRESHOLD && isTraversableSurfaceTile(grid, c - width)) {
        plateauChecked[c - width] = 1;
        bfsQueue[qT++] = c - width;
      }
      if (cy + 1 < height && bfsVisited[c + width] === 0 && plateauChecked[c + width] === 0 && grid.slope[c + width] <= CLIFF_SLOPE_THRESHOLD && isTraversableSurfaceTile(grid, c + width)) {
        plateauChecked[c + width] = 1;
        bfsQueue[qT++] = c + width;
      }
    }

    if (qT >= 16) {
      carveSwitchbackTrailToTarget(
        grid,
        bfsVisited,
        i,
        cabinCenterX,
        cabinCenterY,
        dijkstraDist,
        dijkstraPrev,
      );
      runSlopeConstrainedBfs(grid, porchIdx, bfsVisited, bfsQueue);
      extraRamps++;
    }
  }

  // Re-verify 100% reachability of all 8 landmarks & all Cave Mouths after extra plateau ramps
  ensureAllCriticalTargetsReachable();

  // Final hard check: enforce 5-tile deep ocean moat untouched and refresh coastalDist
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const borderDist = Math.min(x, y, width - 1 - x, height - 1 - y);
      if (borderDist < DEEP_OCEAN_MOAT_WIDTH) {
        const idx = rowOff + x;
        grid.terrainId[idx] = TerrainId.DEEP_OCEAN;
        grid.biomeIndex[idx] = BIOME_OCEAN;
        grid.moveCost[idx] = MOVE_COST_IMPASSABLE;
        grid.waterDepth[idx] = 0;
        if (grid.elevation[idx] >= -0.85) {
          grid.elevation[idx] = -1.8;
        }
      }
    }
  }
  bandShallowWaterAroundCoast(grid);
  computeCoastalDistanceField(grid);
  computeSlopeField(grid.elevation, grid.slope, width, height);

  // ═══════════════════════════════════════════════════════════════════════════
  // PASS 6B: Surface Obstacles, Climate, Forest Canopy, Wetness & Orographic Wind
  // ═══════════════════════════════════════════════════════════════════════════
  const starterPlots: TileCoord[] = [
    { tx: bestCabinX - 2, ty: bestCabinY + 2 },
    { tx: bestCabinX - 1, ty: bestCabinY + 2 },
  ];

  const reserved = new Uint8Array(size);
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

  // Cabin 3x3 + 5x5 porch/garden apron + Quick Start Hamlet starter footprints
  markReservedRect(bestCabinX - 2, bestCabinY - 2, bestCabinX + 2, bestCabinY + 3);
  markReservedRect(cabinAnchor.tx + 4, cabinAnchor.ty, cabinAnchor.tx + 5, cabinAnchor.ty + 1);
  markReservedRect(cabinAnchor.tx - 3, cabinAnchor.ty, cabinAnchor.tx - 2, cabinAnchor.ty + 1);
  markReservedRect(cabinAnchor.tx + 7, cabinAnchor.ty + 1, cabinAnchor.tx + 7, cabinAnchor.ty + 1);
  for (const p of starterPlots) {
    markReservedRect(p.tx, p.ty, p.tx, p.ty);
  }
  for (const sh of orderedShrines) {
    if ((sh.layer ?? 0) === 0) {
      markReservedRect(sh.tx - 2, sh.ty - 2, sh.tx + 2, sh.ty + 2);
    }
  }
  for (const portal of portals) {
    markReservedRect(portal.surfaceTx - 2, portal.surfaceTy - 2, portal.surfaceTx + 2, portal.surfaceTy + 2);
    markReservedRect(
      portal.surfaceExitTx - 1,
      portal.surfaceExitTy - 1,
      portal.surfaceExitTx + 1,
      portal.surfaceExitTy + 1,
    );
  }

  const initialObstacles: GeneratedObstaclePlacement[] = [];
  const obstacleOccupied = new Uint8Array(size);

  // Guaranteed Starter Resource Ring (r = 4.5..9.5): >= 6 pine_tree, >= 4 stone_boulder, >= 2 bramble_patch
  const starterCandidates: TileCoord[] = [];
  for (let ty = bestCabinY - 10; ty <= bestCabinY + 10; ty++) {
    if (ty < 0 || ty >= height) continue;
    for (let tx = bestCabinX - 10; tx <= bestCabinX + 10; tx++) {
      if (tx < 0 || tx >= width) continue;
      const dist = Math.hypot(tx + 0.5 - cabinCenterX, ty + 0.5 - cabinCenterY);
      if (dist < 4.5 || dist > 9.5) continue;
      const idx = ty * width + tx;
      if (reserved[idx] !== 0) continue;
      const t = grid.terrainId[idx];
      if (!isWalkableTerrainId(t) || t === TerrainId.SWITCHBACK_RAMP) continue;
      if (grid.slope[idx] > CLIFF_SLOPE_THRESHOLD) continue;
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

    for (const minGap of [2.1, 1.3, 0]) {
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
          layer: 0,
        });
        placed = true;
        break;
      }
      if (placed) break;
    }
  }

  // Bridson Poisson-Disc scatter of biome obstacles across the rest of the surface island
  const floraPoints = bridsonPoissonDisc(width, height, OBSTACLE_POISSON_MIN_DIST, rngFlora, 18);
  const biomeDefsByIdx = new Array(8);
  for (const def of content.biomes.all()) {
    biomeDefsByIdx[def.index] = def;
  }

  for (let i = 0; i < floraPoints.length; i++) {
    const pt = floraPoints[i];
    const idx = pt.ty * width + pt.tx;
    if (reserved[idx] !== 0 || obstacleOccupied[idx] !== 0) continue;
    const t = grid.terrainId[idx];
    if (!isWalkableTerrainId(t) || t === TerrainId.SWITCHBACK_RAMP) continue;
    if (grid.slope[idx] > CLIFF_SLOPE_THRESHOLD) continue;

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
      layer: 0,
    });
  }

  // Append subterranean cavern obstacles (layer: 1) cleanly into initialObstacles
  for (let i = 0; i < cavernObstacles.length; i++) {
    initialObstacles.push(cavernObstacles[i]);
  }

  // Deterministic visual tile variation 0..15
  for (let i = 0; i < grid.decorVariant.length; i++) {
    grid.decorVariant[i] = rngFlora.int(0, 15);
  }

  // Climate temperature, clustered forest canopy density, wetness & orographic wind field
  computeClimateCanopyAndWind(grid, cabinCenterX, cabinCenterY, climateNoise, canopyNoise);

  // Initial Dual-Layer Fog: Cabin Safe Haven Miasma clearing + clean version counters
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

  // Guard all biome indices strictly within 0..7
  for (let i = 0; i < grid.biomeIndex.length; i++) {
    if (grid.biomeIndex[i] >= BIOME_INDEX_TO_ID.length) {
      grid.biomeIndex[i] = BIOME_PINE_WOODS;
    }
  }

  computeAllPathWallMasks(grid);
  grid.chunkDirty.fill(DIRTY_TERRAIN | DIRTY_FOG | DIRTY_NAV);
  grid.miasmaVersion = 1;
  grid.seaFogVersion = 1;

  return {
    config: { ...config, generatorVersion: 4 },
    grid,
    cavern,
    portals,
    waterfalls: hydro.waterfalls,
    cabinAnchor,
    porchCoord,
    shrines: orderedShrines,
    initialObstacles,
    starterPlots,
    totalLandTiles,
  };
}

/** Canonical world generator entry point (routes cleanly to Rev 4.0 living-island generation). */
export function generateIsland(
  config: WorldConfig,
  content: ContentRegistries,
): GeneratedWorldData {
  return generateIslandV4(config, content);
}
