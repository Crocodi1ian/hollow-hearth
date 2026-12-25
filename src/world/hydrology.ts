import type { SeededRng } from '../core/prng.ts';
import {
  MOVE_COST_IMPASSABLE,
  MOVE_COST_NORMAL,
  MOVE_COST_PATH,
  MOVE_COST_SHALLOW_FORD,
  TerrainId,
  TILE_FLAG_FROZEN_ICE,
  TILE_FLAG_PATH,
  type ChemistryGrid,
  type WaterfallAnchor,
  type WorldGrid,
} from './types.ts';

export const SHALLOW_FORD_MAX_DEPTH = 0.25;
export const ICE_FREEZE_MAX_DEPTH = 0.85;
export const WATERFALL_MIN_DROP = 1.2;

/**
 * True when a tile is shallow/calm freshwater eligible to freeze into a walkable Ice Bridge
 * during `moonlit_frost` nights (excludes deep ocean, shallow sea, deep cascades > 0.85m,
 * and tiles already spanned by a bridge or stepping ford).
 */
export function isFreezableFreshwaterTile(grid: WorldGrid, idx: number): boolean {
  const t = grid.terrainId[idx];
  if (t !== TerrainId.FRESHWATER_STREAM && t !== TerrainId.FRESHWATER_POND) return false;
  if (grid.buildingAt[idx] !== 0) return false;
  if ((grid.tileFlags[idx] & TILE_FLAG_PATH) !== 0) return false;
  const depth = grid.waterDepth[idx];
  return depth > 0 && depth <= ICE_FREEZE_MAX_DEPTH;
}

/**
 * Computes the canonical navigation `moveCost` for a freshwater stream/pond tile,
 * prioritizing bridges (`timber_bridge` / `stone_stepping_ford` via `buildingAt !== 0`
 * or `TILE_FLAG_PATH`), then frozen Ice Bridges (`chemistry.iceMask[idx] & TILE_FLAG_FROZEN_ICE`
 * -> `MOVE_COST_NORMAL`), and finally restoring exact unfrozen shallow-ford vs deep-water cost.
 * Returns `grid.moveCost[idx]` unchanged for non-freshwater tiles.
 */
export function computeFreshwaterNavMoveCost(
  grid: WorldGrid,
  idx: number,
  chemistry?: ChemistryGrid,
): number {
  const t = grid.terrainId[idx];
  if (t !== TerrainId.FRESHWATER_STREAM && t !== TerrainId.FRESHWATER_POND) {
    return grid.moveCost[idx];
  }
  if ((grid.tileFlags[idx] & TILE_FLAG_PATH) !== 0 || grid.buildingAt[idx] !== 0) {
    return MOVE_COST_PATH;
  }
  if (chemistry !== undefined && (chemistry.iceMask[idx] & TILE_FLAG_FROZEN_ICE) !== 0) {
    return MOVE_COST_NORMAL;
  }
  if (t === TerrainId.FRESHWATER_STREAM) {
    return grid.waterDepth[idx] < SHALLOW_FORD_MAX_DEPTH
      ? MOVE_COST_SHALLOW_FORD
      : MOVE_COST_IMPASSABLE;
  }
  return MOVE_COST_IMPASSABLE;
}

const MOAT_BORDER = 5;
const CARDINAL_DX = [0, 1, 0, -1] as const;
const CARDINAL_DY = [-1, 0, 1, 0] as const;
const ALL8_DX = [0, 1, 1, 1, 0, -1, -1, -1] as const;
const ALL8_DY = [-1, -1, 0, 1, 1, 1, 0, -1] as const;

export interface HydrologyResult {
  readonly waterfalls: WaterfallAnchor[];
  readonly streamTileCount: number;
  readonly pondTileCount: number;
  readonly springCoords: Array<{ tx: number; ty: number }>;
}

/**
 * O(N) bucket-sorted D8 watershed flow accumulation across all tiles above sea level.
 * Populates `grid.flowAccum` (clamped to Uint16 range 0..65535).
 */
export function computeFlowAccumulation(grid: WorldGrid): void {
  const { width, height, elevation, flowAccum } = grid;
  const size = width * height;
  const accum = new Int32Array(size);

  // Quantize elevations [0..16m] into 512 buckets for O(N) descending order
  const BUCKETS = 512;
  const counts = new Int32Array(BUCKETS);
  const landCountEstimate = size;
  const order = new Int32Array(landCountEstimate);

  for (let i = 0; i < size; i++) {
    const h = elevation[i];
    if (h > 0) {
      accum[i] = 1;
      let b = Math.floor((h / 16.5) * (BUCKETS - 1));
      if (b < 0) b = 0;
      else if (b >= BUCKETS) b = BUCKETS - 1;
      counts[b]++;
    }
  }

  // Descending prefix sums: highest bucket first
  const offsets = new Int32Array(BUCKETS);
  let totalLand = 0;
  for (let b = BUCKETS - 1; b >= 0; b--) {
    offsets[b] = totalLand;
    totalLand += counts[b];
  }

  for (let i = 0; i < size; i++) {
    const h = elevation[i];
    if (h > 0) {
      let b = Math.floor((h / 16.5) * (BUCKETS - 1));
      if (b < 0) b = 0;
      else if (b >= BUCKETS) b = BUCKETS - 1;
      order[offsets[b]++] = i;
    }
  }

  const wM1 = width - 1;
  const hM1 = height - 1;
  for (let k = 0; k < totalLand; k++) {
    const idx = order[k];
    const h = elevation[idx];
    const y = (idx / width) | 0;
    const x = idx - y * width;
    if (x <= 0 || x >= wM1 || y <= 0 || y >= hM1) continue;

    let bestIdx = -1;
    let bestH = h;
    for (let d = 0; d < 8; d++) {
      const nIdx = (y + ALL8_DY[d]) * width + (x + ALL8_DX[d]);
      const nh = elevation[nIdx];
      if (nh < bestH) {
        bestH = nh;
        bestIdx = nIdx;
      }
    }
    if (bestIdx >= 0) {
      accum[bestIdx] += accum[idx];
    }
  }

  for (let i = 0; i < size; i++) {
    const v = accum[i];
    flowAccum[i] = v > 65535 ? 65535 : v < 0 ? 0 : v;
  }
}

/**
 * Pass 3 Hydrology:
 * - Computes D8 watershed `flowAccum`
 * - Places 2–4 upland mountain springs
 * - Traces steepest-descent `FRESHWATER_STREAM` channels carving `-0.3..-0.8m`
 * - Forms scenic lowland meadow `FRESHWATER_POND` basins
 * - Records `WaterfallAnchor[]` where stream drops `Δh >= 1.2m` (guaranteeing >= 1 dramatic waterfall)
 * - Populates `waterDepth`, shallow fords (`waterDepth < 0.25m` -> `MOVE_COST_SHALLOW_FORD`),
 *   deep bridgeable channels (`MOVE_COST_IMPASSABLE`), and a riparian moisture halo (`r <= 4`).
 */
export function generateHydrology(
  grid: WorldGrid,
  cabinHintX: number,
  cabinHintY: number,
  rng: SeededRng,
): HydrologyResult {
  const { width, height, elevation, waterDepth, flowAccum, moisture, terrainId, moveCost } = grid;
  const size = width * height;
  const halfW = width * 0.5;
  const halfH = height * 0.5;

  waterDepth.fill(0);
  computeFlowAccumulation(grid);

  const springTarget = width >= 128 ? 4 : 3;
  const minSpringSpacing = Math.max(9, Math.floor(width * 0.15));
  const usableRadius = Math.min(halfW, halfH) - (MOAT_BORDER + 1);

  // Gather upland spring candidates safely inland from coastal cliffs so streams carve long valleys
  const candidates: Array<{ tx: number; ty: number; score: number }> = [];
  for (let y = MOAT_BORDER + 5; y < height - MOAT_BORDER - 5; y++) {
    const rowOff = y * width;
    for (let x = MOAT_BORDER + 5; x < width - MOAT_BORDER - 5; x++) {
      const idx = rowOff + x;
      const h = elevation[idx];
      if (h < 3.4) continue;
      const dCabin = Math.hypot(x - cabinHintX, y - cabinHintY);
      if (dCabin < 9.5) continue;
      const distCenter = Math.hypot(x - halfW, y - halfH);
      if (distCenter > usableRadius * 0.78) continue;

      // Ensure at least a 3-tile dry land buffer around springhead so it doesn't fall straight into sea in 2 steps
      if (
        elevation[idx - 3] <= 0.1 ||
        elevation[idx + 3] <= 0.1 ||
        elevation[idx - 3 * width] <= 0.1 ||
        elevation[idx + 3 * width] <= 0.1
      ) {
        continue;
      }

      const inlandBonus = (1 - distCenter / Math.max(12, usableRadius)) * 3.0;
      const score = h * 1.35 + inlandBonus + Math.min(20, flowAccum[idx]) * 0.08 + rng.range(0, 1.5);
      candidates.push({ tx: x, ty: y, score });
    }
  }
  candidates.sort((a, b) => b.score - a.score);

  const springs: Array<{ tx: number; ty: number }> = [];
  for (const spacing of [minSpringSpacing, Math.floor(minSpringSpacing * 0.65), 6]) {
    const minSq = spacing * spacing;
    for (let i = 0; i < candidates.length && springs.length < springTarget; i++) {
      const c = candidates[i];
      let farEnough = true;
      for (let s = 0; s < springs.length; s++) {
        const dx = c.tx - springs[s].tx;
        const dy = c.ty - springs[s].ty;
        if (dx * dx + dy * dy < minSq) {
          farEnough = false;
          break;
        }
      }
      if (farEnough) {
        springs.push({ tx: c.tx, ty: c.ty });
      }
    }
    if (springs.length >= springTarget) break;
  }

  // Fallback if a seed somehow lacked high inland candidates
  if (springs.length < 2) {
    let bestIdx = Math.floor(halfH) * width + Math.floor(halfW + 11);
    let bestH = -Infinity;
    for (let y = MOAT_BORDER + 6; y < height - MOAT_BORDER - 6; y++) {
      for (let x = MOAT_BORDER + 6; x < width - MOAT_BORDER - 6; x++) {
        const dCabin = Math.hypot(x - cabinHintX, y - cabinHintY);
        if (dCabin < 9.5 || dCabin > usableRadius * 0.72) continue;
        const idx = y * width + x;
        if (elevation[idx] > bestH) {
          bestH = elevation[idx];
          bestIdx = idx;
        }
      }
    }
    const sx = bestIdx % width;
    const sy = (bestIdx / width) | 0;
    if (springs.length === 0) springs.push({ tx: sx, ty: sy });
    if (springs.length === 1) {
      const ox = Math.max(MOAT_BORDER + 7, Math.min(width - MOAT_BORDER - 8, width - 1 - sx));
      const oy = Math.max(MOAT_BORDER + 7, Math.min(height - MOAT_BORDER - 8, height - 1 - sy));
      springs.push({ tx: ox, ty: oy });
    }
  }

  const streamMask = new Uint8Array(size); // 1 = stream, 2 = pond
  const streamPaths: number[][] = [];
  const waterfalls: WaterfallAnchor[] = [];
  let pondTileCount = 0;

  // Keep a small protective bubble around cabin core so streams frame the plateau instead of flooding the porch
  const CABIN_PROTECT_R = 6.2;

  const carveMeadowPond = (cx: number, cy: number): void => {
    const centerIdx = cy * width + cx;
    const baseH = Math.max(0.35, Math.min(3.0, elevation[centerIdx] - 0.35));
    const offsets: readonly [number, number][] = [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [-1, 1],
    ];
    for (let i = 0; i < offsets.length; i++) {
      const px = cx + offsets[i][0];
      const py = cy + offsets[i][1];
      if (px <= MOAT_BORDER + 1 || px >= width - MOAT_BORDER - 2) continue;
      if (py <= MOAT_BORDER + 1 || py >= height - MOAT_BORDER - 2) continue;
      if (Math.hypot(px - cabinHintX, py - cabinHintY) < CABIN_PROTECT_R + 2.0) continue;
      const pIdx = py * width + px;
      if (elevation[pIdx] <= 0.12) continue;
      if (streamMask[pIdx] === 2) continue;
      // Preserve existing upstream/downstream channel tiles; expand pond cleanly into adjacent banks
      if (i > 0 && streamMask[pIdx] === 1) continue;
      if (i > 0 && Math.abs(elevation[pIdx] - elevation[centerIdx]) > 1.8) continue;

      streamMask[pIdx] = 2;
      elevation[pIdx] = Math.min(elevation[pIdx], baseH);
      waterDepth[pIdx] = i === 0 ? 1.15 : rng.range(0.65, 1.0);
      pondTileCount++;
    }
  };

  // Trace each spring downhill to the ocean
  for (let s = 0; s < springs.length; s++) {
    const start = springs[s];
    const visited = new Uint8Array(size);
    const path: number[] = [];

    let cx = start.tx;
    let cy = start.ty;
    let currIdx = cy * width + cx;
    let pondFormedOnThisStream = false;

    // For spring 0, softly guide first few steps so a stream flows near the Cabin plateau (r ~ 8..14) if convenient
    const preferNearCabin = s === 0;
    const maxSteps = width + height;

    for (let step = 0; step < maxSteps; step++) {
      if (cx <= MOAT_BORDER || cx >= width - MOAT_BORDER - 1 || cy <= MOAT_BORDER || cy >= height - MOAT_BORDER - 1) {
        break;
      }
      if (elevation[currIdx] <= 0.0) {
        break;
      }

      visited[currIdx] = 1;
      path.push(currIdx);

      // Merge cleanly into an already-carved stream after travelling at least 4 tiles
      if (step >= 4 && streamMask[currIdx] !== 0) {
        break;
      }

      const currH = elevation[currIdx];
      // Outward coastal vector away from island center
      const outX = cx - halfW;
      const outY = cy - halfH;
      const outLen = Math.max(1, Math.hypot(outX, outY));
      const outNx = outX / outLen;
      const outNy = outY / outLen;

      let bestNx = -1;
      let bestNy = -1;
      let bestScore = Infinity;
      let foundStrictlyLower = false;

      // Evaluate 4 cardinal neighbors for watertight crisp stream channels
      for (let d = 0; d < 4; d++) {
        const nx = cx + CARDINAL_DX[d];
        const ny = cy + CARDINAL_DY[d];
        if (nx <= MOAT_BORDER - 1 || nx >= width - MOAT_BORDER || ny <= MOAT_BORDER - 1 || ny >= height - MOAT_BORDER) {
          continue;
        }
        const nIdx = ny * width + nx;
        if (visited[nIdx] !== 0) continue;

        // Avoid carving right through the Cabin 5x5 core
        const dCabin = Math.hypot(nx - cabinHintX, ny - cabinHintY);
        if (dCabin < CABIN_PROTECT_R) continue;

        const nh = elevation[nIdx];
        if (nh < currH - 0.01) {
          foundStrictlyLower = true;
        }

        // Prefer downhill + subtle outward coastal bias + slight natural meander
        const coastDot = CARDINAL_DX[d] * outNx + CARDINAL_DY[d] * outNy;
        let score = nh - coastDot * 0.28 + rng.range(-0.08, 0.08);
        if (preferNearCabin && step < 18 && dCabin > 8.0 && dCabin < 18.0) {
          score -= 0.16;
        }
        // Encourage merging neatly if immediately adjacent to an existing stream
        if (step >= 5 && streamMask[nIdx] !== 0) {
          score -= 0.5;
        }

        if (score < bestScore) {
          bestScore = score;
          bestNx = nx;
          bestNy = ny;
        }
      }

      if (bestNx < 0) break;

      // If we hit a local basin in gentle lowlands, form a scenic meadow pond before spilling onward
      if (!foundStrictlyLower && !pondFormedOnThisStream && currH >= 0.7 && currH <= 3.4 && step >= 6) {
        carveMeadowPond(cx, cy);
        pondFormedOnThisStream = true;
      }

      cx = bestNx;
      cy = bestNy;
      currIdx = cy * width + cx;
    }

    if (path.length >= 4) {
      streamPaths.push(path);
      // Mark preliminary stream centerline so subsequent ponds expand into banks rather than eating the stream
      for (let k = 0; k < path.length; k++) {
        if (streamMask[path[k]] === 0) {
          streamMask[path[k]] = 1;
        }
      }
    }
  }

  // If total stream network is still short (< 14 tiles), trace 1 supplemental upland spring
  let prelimStreamTiles = 0;
  for (let i = 0; i < size; i++) {
    if (streamMask[i] === 1) prelimStreamTiles++;
  }
  if (prelimStreamTiles < 14) {
    for (let ci = 0; ci < candidates.length && prelimStreamTiles < 14; ci++) {
      const cand = candidates[ci];
      if (streamMask[cand.ty * width + cand.tx] !== 0) continue;
      const visited = new Uint8Array(size);
      const path: number[] = [];
      let cx = cand.tx;
      let cy = cand.ty;
      let currIdx = cy * width + cx;
      for (let step = 0; step < width + height; step++) {
        if (cx <= MOAT_BORDER || cx >= width - MOAT_BORDER - 1 || cy <= MOAT_BORDER || cy >= height - MOAT_BORDER - 1) {
          break;
        }
        if (elevation[currIdx] <= 0.0) break;
        visited[currIdx] = 1;
        path.push(currIdx);
        if (step >= 5 && streamMask[currIdx] !== 0) break;

        let bestNx = -1;
        let bestNy = -1;
        let bestScore = Infinity;
        for (let d = 0; d < 4; d++) {
          const nx = cx + CARDINAL_DX[d];
          const ny = cy + CARDINAL_DY[d];
          if (nx <= MOAT_BORDER - 1 || nx >= width - MOAT_BORDER || ny <= MOAT_BORDER - 1 || ny >= height - MOAT_BORDER) {
            continue;
          }
          const nIdx = ny * width + nx;
          if (visited[nIdx] !== 0) continue;
          if (Math.hypot(nx - cabinHintX, ny - cabinHintY) < CABIN_PROTECT_R) continue;
          const sc = elevation[nIdx] + rng.range(-0.06, 0.06);
          if (sc < bestScore) {
            bestScore = sc;
            bestNx = nx;
            bestNy = ny;
          }
        }
        if (bestNx < 0) break;
        cx = bestNx;
        cy = bestNy;
        currIdx = cy * width + cx;
      }
      if (path.length >= 6) {
        streamPaths.push(path);
        for (let k = 0; k < path.length; k++) {
          if (streamMask[path[k]] === 0) {
            streamMask[path[k]] = 1;
            prelimStreamTiles++;
          }
        }
      }
    }
  }

  // Guarantee at least 1 scenic meadow pond (>= 4 tiles) exists on every island
  if (pondTileCount < 4 && streamPaths.length > 0) {
    let bestPondIdx = -1;
    let bestPondScore = Infinity;
    for (let s = 0; s < streamPaths.length; s++) {
      const path = streamPaths[s];
      for (let i = 2; i < path.length - 1; i++) {
        const idx = path[i];
        const px = idx % width;
        const py = (idx / width) | 0;
        if (px <= MOAT_BORDER + 2 || px >= width - MOAT_BORDER - 3) continue;
        if (py <= MOAT_BORDER + 2 || py >= height - MOAT_BORDER - 3) continue;
        const dCabin = Math.hypot(px - cabinHintX, py - cabinHintY);
        if (dCabin < CABIN_PROTECT_R + 2.5) continue;
        const h = elevation[idx];
        if (h < 0.35) continue;
        const score = Math.abs(h - 2.0);
        if (score < bestPondScore) {
          bestPondScore = score;
          bestPondIdx = idx;
        }
      }
    }
    if (bestPondIdx >= 0) {
      const cx = bestPondIdx % width;
      const cy = (bestPondIdx / width) | 0;
      carveMeadowPond(cx, cy);
      if (pondTileCount < 4) {
        const baseH = Math.max(0.35, Math.min(3.0, elevation[bestPondIdx]));
        for (let d = 0; d < 8 && pondTileCount < 5; d++) {
          const nx = cx + ALL8_DX[d];
          const ny = cy + ALL8_DY[d];
          if (nx <= MOAT_BORDER + 1 || nx >= width - MOAT_BORDER - 2) continue;
          if (ny <= MOAT_BORDER + 1 || ny >= height - MOAT_BORDER - 2) continue;
          if (Math.hypot(nx - cabinHintX, ny - cabinHintY) < CABIN_PROTECT_R + 2.0) continue;
          const nIdx = ny * width + nx;
          if (streamMask[nIdx] === 2 || streamMask[nIdx] === 1 || elevation[nIdx] <= 0.12) continue;
          streamMask[nIdx] = 2;
          elevation[nIdx] = baseH;
          waterDepth[nIdx] = rng.range(0.68, 1.05);
          pondTileCount++;
        }
      }
    }
  }

  // Carve channel beds monotonically (-0.3..-0.75m), detect waterfalls, and set waterDepth/fords
  const waterfallSeen = new Uint8Array(size);
  let streamTileCount = 0;

  for (let s = 0; s < streamPaths.length; s++) {
    const path = streamPaths[s];
    const rawPreCarve = new Float32Array(path.length);
    for (let i = 0; i < path.length; i++) {
      rawPreCarve[i] = elevation[path[i]];
    }

    // Enforce smooth monotonic downhill profile and carve channel -0.35..-0.70m below banks
    let prevBed = rawPreCarve[0] - 0.32;
    for (let i = 0; i < path.length; i++) {
      const idx = path[i];
      const t = i / Math.max(1, path.length - 1);
      const carveDepth = 0.32 + 0.42 * t; // -0.32m near spring -> -0.74m lower valley
      let targetBed = rawPreCarve[i] - carveDepth;
      if (i > 0 && targetBed > prevBed - 0.04) {
        targetBed = prevBed - 0.04;
      }
      // Keep freshwater channels above ocean floor (> 0.05m) until last coastal outlet tile
      if (i < path.length - 1 && targetBed < 0.08) {
        targetBed = 0.08;
      }
      elevation[idx] = targetBed;
      prevBed = targetBed;

      // Record natural waterfalls wherever drop >= 1.2m on inland freshwater tiles above sea level
      if (i > 0 && i < path.length - 1 && targetBed >= 0.08) {
        const prevIdx = path[i - 1];
        const topY = elevation[prevIdx];
        const bottomY = elevation[idx];
        const drop = topY - bottomY;
        if (drop >= WATERFALL_MIN_DROP && waterfallSeen[idx] === 0 && waterfalls.length < 6) {
          const px = prevIdx % width;
          const py = (prevIdx / width) | 0;
          const tx = idx % width;
          const ty = (idx / width) | 0;
          waterfalls.push({
            tx,
            ty,
            topY,
            bottomY,
            dirX: tx - px,
            dirY: ty - py,
          });
          waterfallSeen[idx] = 1;
        }
      }

      // Accumulate upstream channel flow
      const boost = Math.min(200, 12 + i * 8);
      flowAccum[idx] = Math.min(65535, flowAccum[idx] + boost);

      if (streamMask[idx] === 2) {
        terrainId[idx] = TerrainId.FRESHWATER_POND;
        if (waterDepth[idx] < 0.65) waterDepth[idx] = 0.85;
        moveCost[idx] = MOVE_COST_IMPASSABLE;
        continue;
      }

      if (streamMask[idx] === 0) {
        streamMask[idx] = 1;
        streamTileCount++;
      }
      terrainId[idx] = TerrainId.FRESHWATER_STREAM;

      // Shallow crossing fords near headwaters & every 6th tile so island stays traversable while inviting bridges
      const isShallowFord = i <= 1 || i % 6 === 3 || i === path.length - 1;
      if (isShallowFord) {
        waterDepth[idx] = 0.16 + (i % 3) * 0.025; // 0.16..0.21m (< 0.25m ford threshold)
        moveCost[idx] = MOVE_COST_SHALLOW_FORD;
      } else {
        waterDepth[idx] = Math.min(0.95, 0.36 + 0.42 * t);
        moveCost[idx] = MOVE_COST_IMPASSABLE;
      }
    }
  }

  // Guarantee at least 1 dramatic WaterfallAnchor (Δh >= 1.2m) on every seed
  if (waterfalls.length === 0 && streamPaths.length > 0) {
    let bestStream = 0;
    let bestStep = -1;
    let bestDrop = -Infinity;

    for (let s = 0; s < streamPaths.length; s++) {
      const path = streamPaths[s];
      for (let i = 2; i < path.length - 2; i++) {
        const drop = elevation[path[i - 1]] - elevation[path[i]];
        if (elevation[path[i - 1]] >= 2.2 && drop > bestDrop) {
          bestDrop = drop;
          bestStream = s;
          bestStep = i;
        }
      }
    }

    if (bestStep < 0 && streamPaths[0].length >= 4) {
      bestStream = 0;
      bestStep = Math.floor(streamPaths[0].length * 0.35);
    }

    if (bestStep >= 1) {
      const path = streamPaths[bestStream];
      const prevIdx = path[bestStep - 1];
      const currIdx = path[bestStep];
      const currentDrop = elevation[prevIdx] - elevation[currIdx];
      const needed = Math.max(0, WATERFALL_MIN_DROP + 0.25 - currentDrop);
      if (needed > 0) {
        // Lift upper waterfall lip gently and lower plunge cascade downstream
        const lift = needed * 0.45;
        const dropDown = needed * 0.55;
        for (let k = 0; k < bestStep; k++) {
          elevation[path[k]] = Math.min(15.8, elevation[path[k]] + lift);
        }
        for (let k = bestStep; k < path.length; k++) {
          elevation[path[k]] = Math.max(0.12, elevation[path[k]] - dropDown);
        }
      }
      const topY = elevation[prevIdx];
      const bottomY = elevation[currIdx];
      if (topY - bottomY >= WATERFALL_MIN_DROP) {
        const px = prevIdx % width;
        const py = (prevIdx / width) | 0;
        const tx = currIdx % width;
        const ty = (currIdx / width) | 0;
        waterfalls.push({
          tx,
          ty,
          topY,
          bottomY,
          dirX: tx - px,
          dirY: ty - py,
        });
      }
    }
  }

  // Finalize all pond tiles that weren't directly on a path line
  for (let i = 0; i < size; i++) {
    if (streamMask[i] === 2) {
      terrainId[i] = TerrainId.FRESHWATER_POND;
      moveCost[i] = MOVE_COST_IMPASSABLE;
      if (waterDepth[i] < 0.65) waterDepth[i] = 0.85;
    }
  }

  // Riparian moisture halo (r <= 4) around all freshwater stream & pond tiles
  const haloR = 4;
  for (let y = MOAT_BORDER; y < height - MOAT_BORDER; y++) {
    const rowOff = y * width;
    for (let x = MOAT_BORDER; x < width - MOAT_BORDER; x++) {
      const idx = rowOff + x;
      if (streamMask[idx] === 0) continue;

      const minY = Math.max(MOAT_BORDER, y - haloR);
      const maxY = Math.min(height - MOAT_BORDER - 1, y + haloR);
      const minX = Math.max(MOAT_BORDER, x - haloR);
      const maxX = Math.min(width - MOAT_BORDER - 1, x + haloR);

      for (let ny = minY; ny <= maxY; ny++) {
        const dy = ny - y;
        const nRow = ny * width;
        for (let nx = minX; nx <= maxX; nx++) {
          const dx = nx - x;
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d <= haloR) {
            const boost = (1 - d / (haloR + 0.5)) * 0.42;
            const nIdx = nRow + nx;
            const nextM = moisture[nIdx] + boost;
            moisture[nIdx] = nextM > 1 ? 1 : nextM;
          }
        }
      }
    }
  }

  return {
    waterfalls,
    streamTileCount,
    pondTileCount,
    springCoords: springs,
  };
}
