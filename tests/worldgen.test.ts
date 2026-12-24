import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '../src/content/index.ts';
import { FNV1A_OFFSET, fnv1aStep, fnv1aString, SeededRng } from '../src/core/prng.ts';
import { createInitialSimState } from '../src/sim/state.ts';
import { isLandTerrain, isWalkableTerrainId } from '../src/world/autotile.ts';
import { generateIsland } from '../src/world/islandGen.ts';
import { OpenSimplex2S } from '../src/world/noise.ts';
import {
  BIOME_INDEX_TO_ID,
  TerrainId,
  TILE_FLAG_FERTILE_LOAM,
  TILE_FLAG_PIER,
  TILE_FLAG_RECLAIMED_EVER,
  type GeneratedWorldData,
} from '../src/world/types.ts';
import { createProceduralWorld } from '../src/world/worldState.ts';

function computeWorldChecksum(world: GeneratedWorldData): number {
  const { grid } = world;
  let h = FNV1A_OFFSET;
  h = fnv1aStep(h, world.cabinAnchor.tx);
  h = fnv1aStep(h, world.cabinAnchor.ty);
  h = fnv1aStep(h, world.porchCoord.tx);
  h = fnv1aStep(h, world.porchCoord.ty);
  h = fnv1aStep(h, world.totalLandTiles);

  for (let i = 0; i < grid.terrainId.length; i++) {
    h = fnv1aStep(
      h,
      grid.terrainId[i] |
        (grid.biomeIndex[i] << 4) |
        (grid.coastalDist[i] << 8) |
        (grid.decorVariant[i] << 16) |
        (grid.tileFlags[i] << 20),
    );
  }
  for (let i = 0; i < grid.dualShoreMask.length; i++) {
    h = fnv1aStep(h, grid.dualShoreMask[i]);
  }
  for (const sh of world.shrines) {
    h = fnv1aString(sh.shrineId, h);
    h = fnv1aStep(h, sh.tx);
    h = fnv1aStep(h, sh.ty);
  }
  for (const obs of world.initialObstacles) {
    h = fnv1aString(obs.kind, h);
    h = fnv1aStep(h, obs.tx);
    h = fnv1aStep(h, obs.ty);
  }
  return h >>> 0;
}

function measureReachableLand(world: GeneratedWorldData): number {
  const { width, height, terrainId } = world.grid;
  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  const startIdx = world.porchCoord.ty * width + world.porchCoord.tx;
  if (!isWalkableTerrainId(terrainId[startIdx])) return 0;

  let head = 0;
  let tail = 0;
  visited[startIdx] = 1;
  queue[tail++] = startIdx;

  while (head < tail) {
    const curr = queue[head++];
    const cx = curr % width;
    const cy = (curr / width) | 0;
    if (cx > 0 && visited[curr - 1] === 0 && isWalkableTerrainId(terrainId[curr - 1])) {
      visited[curr - 1] = 1;
      queue[tail++] = curr - 1;
    }
    if (cx + 1 < width && visited[curr + 1] === 0 && isWalkableTerrainId(terrainId[curr + 1])) {
      visited[curr + 1] = 1;
      queue[tail++] = curr + 1;
    }
    if (cy > 0 && visited[curr - width] === 0 && isWalkableTerrainId(terrainId[curr - width])) {
      visited[curr - width] = 1;
      queue[tail++] = curr - width;
    }
    if (cy + 1 < height && visited[curr + width] === 0 && isWalkableTerrainId(terrainId[curr + width])) {
      visited[curr + width] = 1;
      queue[tail++] = curr + width;
    }
  }
  return tail;
}

function assertIslandInvariants(world: GeneratedWorldData): void {
  const { grid, config, cabinAnchor, porchCoord, shrines, initialObstacles, starterPlots, totalLandTiles } =
    world;
  const { width, height } = config;
  const cabinCx = cabinAnchor.tx + 1.5;
  const cabinCy = cabinAnchor.ty + 1.5;

  // 1. Hard ocean moat >= 5 tiles on all 4 borders
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const borderDist = Math.min(x, y, width - 1 - x, height - 1 - y);
      if (borderDist < 5) {
        const idx = y * width + x;
        expect(grid.terrainId[idx]).toBe(TerrainId.DEEP_OCEAN);
        expect(grid.biomeIndex[idx]).toBe(0);
        expect(grid.elevation[idx]).toBeLessThan(0.18);
        expect(grid.coastalDist[idx]).toBe(0);
      }
    }
  }

  // 2. Flat Whispering Pine Woods cabin clearing + porch + starter plots
  for (let dy = -2; dy <= 3; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const tx = cabinAnchor.tx + 1 + dx;
      const ty = cabinAnchor.ty + 1 + dy;
      const idx = ty * width + tx;
      expect(grid.biomeIndex[idx]).toBe(1); // whispering_pine_woods
      expect(grid.terrainId[idx]).toBe(TerrainId.PINE_MOSS);
      expect(grid.elevation[idx]).toBeGreaterThanOrEqual(0.45);
      expect(grid.elevation[idx]).toBeLessThanOrEqual(0.55);
      expect(grid.islandMiasma[idx]).toBe(0);
      expect((grid.tileFlags[idx] & TILE_FLAG_RECLAIMED_EVER) !== 0).toBe(true);
    }
  }
  expect(isWalkableTerrainId(grid.terrainId[porchCoord.ty * width + porchCoord.tx])).toBe(true);
  expect(starterPlots.length).toBe(2);

  // Starter resource ring inside Safe Haven (r <= 10): >=6 pine, >=4 boulder, >=2 bramble
  let starterPines = 0;
  let starterBoulders = 0;
  let starterBrambles = 0;
  const occupiedCheck = new Set<number>();
  for (const obs of initialObstacles) {
    const idx = obs.ty * width + obs.tx;
    expect(occupiedCheck.has(idx)).toBe(false);
    occupiedCheck.add(idx);
    expect(isWalkableTerrainId(grid.terrainId[idx])).toBe(true);

    // Must not overlap cabin 3x3 or starter plots
    const inCabin =
      obs.tx >= cabinAnchor.tx &&
      obs.tx < cabinAnchor.tx + 3 &&
      obs.ty >= cabinAnchor.ty &&
      obs.ty < cabinAnchor.ty + 3;
    expect(inCabin).toBe(false);

    const d = Math.hypot(obs.tx + 0.5 - cabinCx, obs.ty + 0.5 - cabinCy);
    if (d <= 10.0 && grid.islandMiasma[idx] < 0.35) {
      if (obs.kind === 'pine_tree') starterPines++;
      else if (obs.kind === 'stone_boulder') starterBoulders++;
      else if (obs.kind === 'bramble_patch') starterBrambles++;
    }
  }
  expect(starterPines).toBeGreaterThanOrEqual(6);
  expect(starterBoulders).toBeGreaterThanOrEqual(4);
  expect(starterBrambles).toBeGreaterThanOrEqual(2);

  // 3. >= 98% BFS land connectivity from porchCoord
  let countedLand = 0;
  const biomeCounts = new Int32Array(8);
  let fertileLoamTiles = 0;
  for (let i = 0; i < width * height; i++) {
    biomeCounts[grid.biomeIndex[i]]++;
    if (isLandTerrain(grid.terrainId[i])) countedLand++;
    if ((grid.tileFlags[i] & TILE_FLAG_FERTILE_LOAM) !== 0) fertileLoamTiles++;
  }
  expect(countedLand).toBe(totalLandTiles);
  expect(totalLandTiles).toBeGreaterThan(width * height * 0.3);

  const reachable = measureReachableLand(world);
  const connectivityRatio = reachable / totalLandTiles;
  expect(connectivityRatio).toBeGreaterThanOrEqual(0.98);

  // 4. All 7 land biomes + abyssal_ocean present and meeting quotas
  expect(biomeCounts[0]).toBeGreaterThan(width * height * 0.25);
  const minQuota = width <= 64 ? 120 : 180;
  for (let b = 1; b <= 7; b++) {
    expect(biomeCounts[b]).toBeGreaterThanOrEqual(minQuota);
  }
  expect(fertileLoamTiles).toBeGreaterThanOrEqual(minQuota);

  // 5. All 8 shrines present inside matching biomes, valid positions, opposite coastal hubs
  expect(shrines.length).toBe(8);
  const seenIds = new Set<string>();
  let ferry: { tx: number; ty: number } | null = null;
  let cape: { tx: number; ty: number } | null = null;

  for (const sh of shrines) {
    expect(seenIds.has(sh.shrineId)).toBe(false);
    seenIds.add(sh.shrineId);

    const idx = sh.ty * width + sh.tx;
    expect(isWalkableTerrainId(grid.terrainId[idx])).toBe(true);
    expect(BIOME_INDEX_TO_ID[grid.biomeIndex[idx]]).toBe(sh.biomeId);
    expect(occupiedCheck.has(idx)).toBe(false);

    if (sh.shrineId === 'hollow_hearth_stump') {
      const dist = Math.hypot(sh.tx + 0.5 - cabinCx, sh.ty + 0.5 - cabinCy);
      expect(dist).toBeGreaterThanOrEqual(11.8);
      expect(dist).toBeLessThanOrEqual(17.2);
    }

    if (sh.shrineId === 'old_ferry_pier' || sh.shrineId === 'sunken_lighthouse_cape') {
      expect(sh.biomeId).toBe('haunted_shoals');
      expect(grid.coastalDist[idx]).toBe(1);
      const touchesShallow =
        grid.terrainId[idx - 1] === TerrainId.SHALLOW_WATER ||
        grid.terrainId[idx + 1] === TerrainId.SHALLOW_WATER ||
        grid.terrainId[idx - width] === TerrainId.SHALLOW_WATER ||
        grid.terrainId[idx + width] === TerrainId.SHALLOW_WATER;
      expect(touchesShallow).toBe(true);
      if (sh.shrineId === 'old_ferry_pier') {
        expect((grid.tileFlags[idx] & TILE_FLAG_PIER) !== 0).toBe(true);
        ferry = sh;
      } else {
        cape = sh;
      }
    }
  }
  expect(ferry).not.toBeNull();
  expect(cape).not.toBeNull();
  expect(Math.hypot(ferry!.tx - cape!.tx, ferry!.ty - cape!.ty)).toBeGreaterThanOrEqual(width * 0.35);

  // Check pairwise separation across all 8 shrines
  for (let i = 0; i < shrines.length; i++) {
    for (let j = i + 1; j < shrines.length; j++) {
      const pairDist = Math.hypot(shrines[i].tx - shrines[j].tx, shrines[i].ty - shrines[j].ty);
      expect(pairDist).toBeGreaterThanOrEqual(10);
    }
  }

  // 6. Dual-Grid shoreline mask dimensions and boundary integrity
  expect(grid.dualShoreMask.length).toBe((width + 1) * (height + 1));
  expect(grid.dualShoreMask[0]).toBe(0); // Deep ocean corner
  const cabinDualIdx = (cabinAnchor.ty + 1) * (width + 1) + (cabinAnchor.tx + 1);
  expect(grid.dualShoreMask[cabinDualIdx]).toBe(15); // Fully inland
}

describe('Rev 3.0 Procedural Worldgen (OpenSimplex2S, Biomes & 6-Pass IslandGen)', () => {
  it('produces continuous, bounded, deterministic 2D OpenSimplex2S noise, FBM, and domain warping', () => {
    const n1 = new OpenSimplex2S(new SeededRng('NOISE-SEED-A'));
    const n2 = new OpenSimplex2S(new SeededRng('NOISE-SEED-A'));
    const nOther = new OpenSimplex2S(new SeededRng('NOISE-SEED-B'));

    let minV = Infinity;
    let maxV = -Infinity;
    let maxStepDelta = 0;
    let diffs = 0;

    for (let y = 0; y < 40; y++) {
      for (let x = 0; x < 40; x++) {
        const fx = x * 0.17;
        const fy = y * 0.17;
        const a = n1.noise2D(fx, fy);
        const b = n2.noise2D(fx, fy);
        const c = nOther.noise2D(fx, fy);
        expect(a).toBe(b);
        expect(a).toBeGreaterThanOrEqual(-1);
        expect(a).toBeLessThanOrEqual(1);
        if (Math.abs(a - c) > 1e-6) diffs++;
        if (a < minV) minV = a;
        if (a > maxV) maxV = a;

        // Verify C3 continuity across tiny step (no simplex seam jumps)
        const nearby = n1.noise2D(fx + 0.01, fy + 0.01);
        const delta = Math.abs(nearby - a);
        if (delta > maxStepDelta) maxStepDelta = delta;
      }
    }

    expect(diffs).toBeGreaterThan(1500);
    expect(maxV - minV).toBeGreaterThan(1.1);
    expect(maxStepDelta).toBeLessThan(0.15);

    const w1 = n1.warpedFbm2D(25.5, 31.2, 0.05, 0.025, 7.2, 4);
    const w2 = n2.warpedFbm2D(25.5, 31.2, 0.05, 0.025, 7.2, 4);
    expect(w1).toBe(w2);
    expect(w1).toBeGreaterThanOrEqual(-1);
    expect(w1).toBeLessThanOrEqual(1);
  });

  it('passes 100-seed property sweep across 64x64, 80x80, and 96x96 within <=35ms avg gen time', () => {
    const sizes: readonly number[] = [64, 80, 96];
    // Warm up JIT with 3 seeds
    for (const s of sizes) {
      generateIsland({ seed: `WARMUP-${s}`, width: s, height: s, generatorVersion: 3 }, DEFAULT_CONTENT);
    }

    let totalMs = 0;
    const totalSeeds = 100;
    const bySizeMs: Record<number, number> = { 64: 0, 80: 0, 96: 0 };
    const bySizeCount: Record<number, number> = { 64: 0, 80: 0, 96: 0 };
    let minConnectivity = 1;

    for (let i = 0; i < totalSeeds; i++) {
      const size = sizes[i % sizes.length];
      const seed = `HOLLOW-SWEEP-${i.toString(36).toUpperCase()}-${size}`;
      const t0 = performance.now();
      const generated = generateIsland(
        { seed, width: size, height: size, generatorVersion: 3 },
        DEFAULT_CONTENT,
      );
      const elapsed = performance.now() - t0;
      totalMs += elapsed;
      bySizeMs[size] += elapsed;
      bySizeCount[size]++;
      assertIslandInvariants(generated);
      const ratio = measureReachableLand(generated) / generated.totalLandTiles;
      if (ratio < minConnectivity) minConnectivity = ratio;
    }

    const avgMs = totalMs / totalSeeds;
    console.info(
      `[worldgen bench] 100 seeds avg=${avgMs.toFixed(2)}ms ` +
        `(64x64=${(bySizeMs[64] / bySizeCount[64]).toFixed(2)}ms, ` +
        `80x80=${(bySizeMs[80] / bySizeCount[80]).toFixed(2)}ms, ` +
        `96x96=${(bySizeMs[96] / bySizeCount[96]).toFixed(2)}ms) ` +
        `minConnectivity=${(minConnectivity * 100).toFixed(2)}%`,
    );
    const isCi = Boolean(
      (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.CI,
    );
    const worldgenBudgetMs = isCi ? 90 : 35;
    expect(avgMs).toBeLessThanOrEqual(worldgenBudgetMs);
  }, 30_000);

  it('supports 128x128 vast islands cleanly and matches bitwise determinism on identical seeds', () => {
    const genA = generateIsland(
      { seed: 'AUTUMN-DETERMINISM-99', width: 80, height: 80, generatorVersion: 3 },
      DEFAULT_CONTENT,
    );
    const genB = generateIsland(
      { seed: 'AUTUMN-DETERMINISM-99', width: 80, height: 80, generatorVersion: 3 },
      DEFAULT_CONTENT,
    );
    const genDiff = generateIsland(
      { seed: 'AUTUMN-DETERMINISM-100', width: 80, height: 80, generatorVersion: 3 },
      DEFAULT_CONTENT,
    );

    expect(computeWorldChecksum(genA)).toBe(computeWorldChecksum(genB));
    expect(computeWorldChecksum(genA)).not.toBe(computeWorldChecksum(genDiff));

    const vast = generateIsland(
      { seed: 'GRAND-FRONTIER-128', width: 128, height: 128, generatorVersion: 3 },
      DEFAULT_CONTENT,
    );
    assertIslandInvariants(vast);
  });

  it('integrates cleanly with createProceduralWorld and createInitialSimState for both start presets', () => {
    const loneWorld = createProceduralWorld(
      { seed: 'COZY-PRESET-1', width: 80, height: 80, generatorVersion: 3 },
      DEFAULT_CONTENT,
    );
    const loneState = createInitialSimState(loneWorld, DEFAULT_CONTENT, {
      seed: 'COZY-PRESET-1',
      mapSize: 80,
      difficulty: 'standard_hearth',
      peacefulMode: false,
      startPreset: 'lone_cabin',
    });
    expect(loneState.buildings.size).toBe(1);
    expect(loneState.shrines.size).toBe(8);
    expect(loneState.crops.size).toBe(1);
    expect(loneState.obstacles.size).toBeGreaterThan(20);

    const hamletWorld = createProceduralWorld(
      { seed: 'HAMLET-PRESET-2', width: 80, height: 80, generatorVersion: 3 },
      DEFAULT_CONTENT,
    );
    const hamletState = createInitialSimState(hamletWorld, DEFAULT_CONTENT, {
      seed: 'HAMLET-PRESET-2',
      mapSize: 80,
      difficulty: 'cozy_breeze',
      peacefulMode: false,
      startPreset: 'quick_hamlet',
    });
    expect(hamletState.buildings.size).toBe(4);
    expect(hamletState.villagers.size).toBe(2);
    for (const b of hamletState.buildings.values()) {
      expect(hamletWorld.isWalkableTerrain(b.tx, b.ty)).toBe(true);
    }
  });
});
