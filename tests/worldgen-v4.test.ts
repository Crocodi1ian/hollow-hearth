import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '../src/content/index.ts';
import { FNV1A_OFFSET, fnv1aStep, fnv1aString } from '../src/core/prng.ts';
import {
  isFreshwaterTerrainId,
  isTraversableCavernTile,
  isTraversableSurfaceTile,
} from '../src/world/autotile.ts';
import {
  BIOME_HAUNTED_SHOALS,
  BIOME_OBSIDIAN_CRAGS,
  BIOME_SALTMARSH,
  CLIFF_SLOPE_THRESHOLD,
} from '../src/world/biomes.ts';
import { generateIslandV4 } from '../src/world/islandGen.ts';
import {
  MOVE_COST_IMPASSABLE,
  MOVE_COST_SHALLOW_FORD,
  TerrainId,
  type GeneratedWorldData,
} from '../src/world/types.ts';

function computeFullV4Checksum(world: GeneratedWorldData): number {
  const { grid, cavern, portals, waterfalls } = world;
  let h = FNV1A_OFFSET;
  h = fnv1aStep(h, world.cabinAnchor.tx);
  h = fnv1aStep(h, world.cabinAnchor.ty);
  h = fnv1aStep(h, world.porchCoord.tx);
  h = fnv1aStep(h, world.porchCoord.ty);
  h = fnv1aStep(h, world.totalLandTiles);

  for (let i = 0; i < grid.elevation.length; i++) {
    h = fnv1aStep(h, Math.round(grid.elevation[i] * 1000) | 0);
    h = fnv1aStep(h, Math.round(grid.slope[i] * 1000) | 0);
    h = fnv1aStep(h, Math.round(grid.waterDepth[i] * 1000) | 0);
    h = fnv1aStep(h, grid.flowAccum[i]);
    h = fnv1aStep(h, Math.round(grid.temperature[i] * 100) | 0);
    h = fnv1aStep(h, Math.round(grid.wetness[i] * 1000) | 0);
    h = fnv1aStep(h, grid.canopyDensity[i]);
    h = fnv1aStep(
      h,
      grid.terrainId[i] |
        (grid.biomeIndex[i] << 4) |
        (grid.moveCost[i] << 8) |
        (grid.cavePortalAt[i] << 16),
    );
  }
  for (let i = 0; i < grid.windGridX.length; i++) {
    h = fnv1aStep(h, Math.round(grid.windGridX[i] * 1000) | 0);
    h = fnv1aStep(h, Math.round(grid.windGridZ[i] * 1000) | 0);
  }
  for (let i = 0; i < cavern.solid.length; i++) {
    h = fnv1aStep(
      h,
      cavern.solid[i] |
        (cavern.biomeIndex[i] << 1) |
        (cavern.moveCost[i] << 5) |
        (cavern.portalAt[i] << 14),
    );
    h = fnv1aStep(h, Math.round(cavern.floorY[i] * 100) | 0);
    h = fnv1aStep(h, Math.round(cavern.ceilingY[i] * 100) | 0);
    h = fnv1aStep(h, Math.round(cavern.lightField[i] * 100) | 0);
  }
  for (const p of portals) {
    h = fnv1aString(p.name, h);
    h = fnv1aStep(h, p.surfaceTx | (p.surfaceTy << 8) | (p.surfaceExitTx << 16) | (p.surfaceExitTy << 24));
  }
  for (const wf of waterfalls) {
    h = fnv1aStep(h, wf.tx | (wf.ty << 16));
    h = fnv1aStep(h, Math.round((wf.topY - wf.bottomY) * 1000) | 0);
  }
  return h >>> 0;
}

/** Strict slope-constrained BFS (slope <= 0.58 AND traversable surface tile) from porchCoord. */
function computeSlopeConstrainedReachable(world: GeneratedWorldData): Uint8Array {
  const { grid, porchCoord } = world;
  const { width, height, slope } = grid;
  const size = width * height;
  const visited = new Uint8Array(size);
  const queue = new Int32Array(size);
  const startIdx = porchCoord.ty * width + porchCoord.tx;

  if (!isTraversableSurfaceTile(grid, startIdx)) return visited;

  let head = 0;
  let tail = 0;
  visited[startIdx] = 1;
  queue[tail++] = startIdx;

  while (head < tail) {
    const curr = queue[head++];
    const cx = curr % width;
    const cy = (curr / width) | 0;

    if (cx > 0) {
      const n = curr - 1;
      if (visited[n] === 0 && slope[n] <= CLIFF_SLOPE_THRESHOLD && isTraversableSurfaceTile(grid, n)) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
    if (cx + 1 < width) {
      const n = curr + 1;
      if (visited[n] === 0 && slope[n] <= CLIFF_SLOPE_THRESHOLD && isTraversableSurfaceTile(grid, n)) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
    if (cy > 0) {
      const n = curr - width;
      if (visited[n] === 0 && slope[n] <= CLIFF_SLOPE_THRESHOLD && isTraversableSurfaceTile(grid, n)) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
    if (cy + 1 < height) {
      const n = curr + width;
      if (visited[n] === 0 && slope[n] <= CLIFF_SLOPE_THRESHOLD && isTraversableSurfaceTile(grid, n)) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
  }
  return visited;
}

/** BFS across walkable CavernGrid tiles starting from Portal #1. */
function computeCavernReachable(world: GeneratedWorldData): Uint8Array {
  const { cavern, portals } = world;
  const { width, height } = cavern;
  const size = width * height;
  const visited = new Uint8Array(size);
  if (portals.length === 0) return visited;

  const queue = new Int32Array(size);
  const startIdx = portals[0].cavernTy * width + portals[0].cavernTx;
  if (!isTraversableCavernTile(cavern, startIdx)) return visited;

  let head = 0;
  let tail = 0;
  visited[startIdx] = 1;
  queue[tail++] = startIdx;

  while (head < tail) {
    const curr = queue[head++];
    const cx = curr % width;
    const cy = (curr / width) | 0;

    if (cx > 0 && visited[curr - 1] === 0 && isTraversableCavernTile(cavern, curr - 1)) {
      visited[curr - 1] = 1;
      queue[tail++] = curr - 1;
    }
    if (cx + 1 < width && visited[curr + 1] === 0 && isTraversableCavernTile(cavern, curr + 1)) {
      visited[curr + 1] = 1;
      queue[tail++] = curr + 1;
    }
    if (cy > 0 && visited[curr - width] === 0 && isTraversableCavernTile(cavern, curr - width)) {
      visited[curr - width] = 1;
      queue[tail++] = curr - width;
    }
    if (cy + 1 < height && visited[curr + width] === 0 && isTraversableCavernTile(cavern, curr + width)) {
      visited[curr + width] = 1;
      queue[tail++] = curr + width;
    }
  }
  return visited;
}

function assertRev4LivingIslandInvariants(world: GeneratedWorldData): void {
  const { grid, cavern, portals, waterfalls, shrines, config } = world;
  const { width, height } = config;
  const size = width * height;

  // 1. Mountains >= 7.0m (<= 16.0m), 5-tile abyssal moat (-3.5..0m), hydrology present
  let maxElev = -Infinity;
  let minElev = Infinity;
  let streamCount = 0;
  let pondCount = 0;
  let shallowFordCount = 0;
  let deepStreamCount = 0;
  let canopyActiveCount = 0;
  let obsidianElevSum = 0;
  let obsidianCount = 0;
  let lowlandElevSum = 0;
  let lowlandCount = 0;
  let invalidWaterRuleCount = 0;
  let invalidClimateCount = 0;
  const surfaceBiomeCounts = new Int32Array(8);

  for (let i = 0; i < size; i++) {
    const h = grid.elevation[i];
    if (h > maxElev) maxElev = h;
    if (h < minElev) minElev = h;
    const b = grid.biomeIndex[i];
    surfaceBiomeCounts[b]++;

    if (b === BIOME_OBSIDIAN_CRAGS) {
      obsidianElevSum += h;
      obsidianCount++;
    } else if (b === BIOME_HAUNTED_SHOALS || b === BIOME_SALTMARSH) {
      lowlandElevSum += h;
      lowlandCount++;
    }

    const t = grid.terrainId[i];
    if (t === TerrainId.FRESHWATER_STREAM) {
      streamCount++;
      if (grid.waterDepth[i] < 0.25) {
        if (grid.moveCost[i] !== MOVE_COST_SHALLOW_FORD) invalidWaterRuleCount++;
        shallowFordCount++;
      } else {
        if (grid.moveCost[i] !== MOVE_COST_IMPASSABLE) invalidWaterRuleCount++;
        deepStreamCount++;
      }
    } else if (t === TerrainId.FRESHWATER_POND) {
      pondCount++;
      if (grid.waterDepth[i] < 0.25 || grid.moveCost[i] !== MOVE_COST_IMPASSABLE) {
        invalidWaterRuleCount++;
      }
    }

    if (grid.canopyDensity[i] >= 120) canopyActiveCount++;
    const temp = grid.temperature[i];
    const wet = grid.wetness[i];
    if (temp < -6 || temp > 24 || wet < 0 || wet > 1) invalidClimateCount++;
  }

  expect(invalidWaterRuleCount).toBe(0);
  expect(invalidClimateCount).toBe(0);
  expect(maxElev).toBeGreaterThanOrEqual(7.0);
  expect(maxElev).toBeLessThanOrEqual(16.0);
  expect(minElev).toBeLessThanOrEqual(-1.2);
  expect(minElev).toBeGreaterThanOrEqual(-3.5);
  expect(streamCount).toBeGreaterThanOrEqual(8);
  expect(pondCount).toBeGreaterThanOrEqual(2);
  expect(shallowFordCount).toBeGreaterThanOrEqual(2);
  expect(deepStreamCount).toBeGreaterThanOrEqual(2);
  expect(canopyActiveCount).toBeGreaterThanOrEqual(80);

  // Organic non-pie biome check: Obsidian Crags live significantly higher than coastal Marsh/Shoals!
  expect(obsidianCount).toBeGreaterThan(0);
  expect(lowlandCount).toBeGreaterThan(0);
  expect(obsidianElevSum / obsidianCount).toBeGreaterThan(lowlandElevSum / lowlandCount + 2.0);

  // All 7 surface biomes present
  for (let b = 1; b <= 7; b++) {
    expect(surfaceBiomeCounts[b]).toBeGreaterThanOrEqual(width <= 64 ? 80 : 120);
  }

  // Waterfalls present with Δh >= 1.2m
  expect(waterfalls.length).toBeGreaterThanOrEqual(1);
  for (const wf of waterfalls) {
    expect(wf.topY - wf.bottomY).toBeGreaterThanOrEqual(1.19);
    expect(isFreshwaterTerrainId(grid.terrainId[wf.ty * width + wf.tx])).toBe(true);
  }

  // 2. 100% Slope-Constrained BFS reachability to ALL 8 Surface Landmarks AND ALL Cave Mouths!
  const reachableSurface = computeSlopeConstrainedReachable(world);
  let surfaceShrineCount = 0;
  let cavernShrineCount = 0;

  for (const sh of shrines) {
    const idx = sh.ty * width + sh.tx;
    if ((sh.layer ?? 0) === 0) {
      surfaceShrineCount++;
      expect(
        reachableSurface[idx],
        `seed=${config.seed} size=${width} shrine=${sh.shrineId} (${sh.tx},${sh.ty}) terrain=${grid.terrainId[idx]} elev=${grid.elevation[idx].toFixed(2)} slope=${grid.slope[idx].toFixed(3)} cost=${grid.moveCost[idx]} cd=${grid.coastalDist[idx]}`,
      ).toBe(1);
    } else {
      cavernShrineCount++;
    }
  }
  expect(surfaceShrineCount).toBe(8);
  expect(cavernShrineCount).toBe(1);

  expect(portals.length).toBeGreaterThanOrEqual(3);
  expect(portals.length).toBeLessThanOrEqual(5);
  for (const p of portals) {
    const sIdx = p.surfaceTy * width + p.surfaceTx;
    const eIdx = p.surfaceExitTy * width + p.surfaceExitTx;
    const cIdx = p.cavernTy * width + p.cavernTx;

    expect(grid.elevation[sIdx]).toBeGreaterThanOrEqual(3.0);
    expect(grid.cavePortalAt[sIdx]).toBe(p.id);
    expect(cavern.portalAt[cIdx]).toBe(p.id);
    expect(Number.isFinite(p.facingAngle)).toBe(true);
    expect(reachableSurface[eIdx]).toBe(1);
  }

  // 3. Stacked Subterranean CavernGrid invariants: all 5 zones, single connected network, valid floor/ceiling/pools/light
  const cavernBiomeCounts = new Int32Array(6);
  let openCavernTiles = 0;
  let thermalPoolTiles = 0;
  let litCavernTiles = 0;
  let invalidCavernTiles = 0;

  for (let i = 0; i < size; i++) {
    if (cavern.solid[i] === 0) {
      openCavernTiles++;
      const cb = cavern.biomeIndex[i];
      if (cb < 1 || cb > 5) {
        invalidCavernTiles++;
      } else {
        cavernBiomeCounts[cb]++;
      }

      const fy = cavern.floorY[i];
      const cy = cavern.ceilingY[i];
      if (fy < -8.01 || fy > -3.99 || cy < 2.59 || cy > 6.01) {
        invalidCavernTiles++;
      }
      if (cavern.waterDepth[i] > 0) thermalPoolTiles++;
      if (cavern.lightField[i] > 0.2) litCavernTiles++;
    } else if (cavern.moveCost[i] !== MOVE_COST_IMPASSABLE) {
      invalidCavernTiles++;
    }
  }

  expect(invalidCavernTiles).toBe(0);

  expect(openCavernTiles).toBeGreaterThanOrEqual(160);
  expect(litCavernTiles).toBeGreaterThanOrEqual(100);
  expect(thermalPoolTiles).toBeGreaterThanOrEqual(1);
  // All 5 walkable cavern zones present on every seed!
  for (let cb = 1; cb <= 5; cb++) {
    expect(cavernBiomeCounts[cb]).toBeGreaterThanOrEqual(8);
  }

  // Every portal and deepheart_sanctum connected inside CavernGrid
  const reachableCavern = computeCavernReachable(world);
  for (const p of portals) {
    expect(reachableCavern[p.cavernTy * width + p.cavernTx]).toBe(1);
  }
  const deepheart = shrines.find((s) => s.shrineId === 'deepheart_sanctum')!;
  expect(deepheart).toBeDefined();
  expect(deepheart.layer).toBe(1);
  expect(reachableCavern[deepheart.ty * width + deepheart.tx]).toBe(1);

  // 4. Coarse Orographic Wind Grid populated & non-uniform near topography
  let windNonZero = 0;
  let minWx = Infinity;
  let maxWx = -Infinity;
  let minWz = Infinity;
  let maxWz = -Infinity;
  for (let i = 0; i < grid.windGridX.length; i++) {
    const wx = grid.windGridX[i];
    const wz = grid.windGridZ[i];
    if (Math.hypot(wx, wz) > 0.1) windNonZero++;
    if (wx < minWx) minWx = wx;
    if (wx > maxWx) maxWx = wx;
    if (wz < minWz) minWz = wz;
    if (wz > maxWz) maxWz = wz;
  }
  expect(windNonZero).toBe(grid.windGridX.length);
  expect(Math.max(maxWx - minWx, maxWz - minWz)).toBeGreaterThan(0.03);
}

describe('Rev 4.0 Living-Island Worldgen (Topography, Erosion, Hydrology, Caverns & 100-Seed Sweep)', () => {
  it('guarantees bitwise determinism across all SoA surface, climate, wind, hydrology, and cavern layers', () => {
    const a = generateIslandV4(
      { seed: 'REV4-DET-SEED-ALPHA', width: 80, height: 80, generatorVersion: 4 },
      DEFAULT_CONTENT,
    );
    const b = generateIslandV4(
      { seed: 'REV4-DET-SEED-ALPHA', width: 80, height: 80, generatorVersion: 4 },
      DEFAULT_CONTENT,
    );
    const other = generateIslandV4(
      { seed: 'REV4-DET-SEED-BETA', width: 80, height: 80, generatorVersion: 4 },
      DEFAULT_CONTENT,
    );

    expect(computeFullV4Checksum(a)).toBe(computeFullV4Checksum(b));
    expect(computeFullV4Checksum(a)).not.toBe(computeFullV4Checksum(other));
    assertRev4LivingIslandInvariants(a);
  });

  it('passes 100-seed sweep across 64/80/96/128 with 100% reachability, all biomes/caverns, and <= 55ms avg at 80x80', () => {
    const sizes: readonly (64 | 80 | 96 | 128)[] = [64, 80, 96, 128];

    // Warm up JIT across sizes
    for (const s of sizes) {
      generateIslandV4({ seed: `V4-WARM-${s}`, width: s, height: s, generatorVersion: 4 }, DEFAULT_CONTENT);
    }

    const totalSeeds = 100;
    const msBySize: Record<number, number> = { 64: 0, 80: 0, 96: 0, 128: 0 };
    const countBySize: Record<number, number> = { 64: 0, 80: 0, 96: 0, 128: 0 };

    for (let i = 0; i < totalSeeds; i++) {
      const size = sizes[i % sizes.length];
      const seed = `HOLLOW-V4-${i.toString(36).toUpperCase()}-${size}`;
      const t0 = performance.now();
      const world = generateIslandV4(
        { seed, width: size, height: size, generatorVersion: 4 },
        DEFAULT_CONTENT,
      );
      const elapsed = performance.now() - t0;
      msBySize[size] += elapsed;
      countBySize[size]++;

      assertRev4LivingIslandInvariants(world);
    }

    const avg64 = msBySize[64] / countBySize[64];
    const avg80 = msBySize[80] / countBySize[80];
    const avg96 = msBySize[96] / countBySize[96];
    const avg128 = msBySize[128] / countBySize[128];

    console.info(
      `[worldgen v4 bench] 100 seeds: ` +
        `64x64=${avg64.toFixed(2)}ms, ` +
        `80x80=${avg80.toFixed(2)}ms, ` +
        `96x96=${avg96.toFixed(2)}ms, ` +
        `128x128=${avg128.toFixed(2)}ms`,
    );

    const isCi = Boolean(
      (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.CI,
    );
    expect(avg80).toBeLessThanOrEqual(isCi ? 110 : 55);
  }, 45_000);
});
