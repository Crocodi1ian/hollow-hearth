import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '../src/content/index.ts';
import { FNV1A_OFFSET, fnv1aStep, fnv1aString, SeededRng } from '../src/core/prng.ts';
import {
  isLandTerrain,
  isTraversableSurfaceTile,
  isWalkableTerrainId,
} from '../src/world/autotile.ts';
import { CLIFF_SLOPE_THRESHOLD } from '../src/world/biomes.ts';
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
  const { grid, cavern } = world;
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
    h = fnv1aStep(h, Math.round(grid.elevation[i] * 1000) | 0);
  }
  for (let i = 0; i < cavern.solid.length; i++) {
    h = fnv1aStep(h, cavern.solid[i] | (cavern.biomeIndex[i] << 2) | (cavern.portalAt[i] << 6));
  }
  for (const sh of world.shrines) {
    h = fnv1aString(sh.shrineId, h);
    h = fnv1aStep(h, sh.tx);
    h = fnv1aStep(h, sh.ty);
    h = fnv1aStep(h, sh.layer ?? 0);
  }
  for (const obs of world.initialObstacles) {
    h = fnv1aString(obs.kind, h);
    h = fnv1aStep(h, obs.tx);
    h = fnv1aStep(h, obs.ty);
    h = fnv1aStep(h, obs.layer ?? 0);
  }
  return h >>> 0;
}

function assertRev4SurfaceCore(world: GeneratedWorldData): void {
  const { grid, config, cabinAnchor, porchCoord, shrines, initialObstacles, starterPlots, totalLandTiles } =
    world;
  const { width, height } = config;
  const cabinCx = cabinAnchor.tx + 1.5;
  const cabinCy = cabinAnchor.ty + 1.5;

  // 1. Hard abyssal ocean moat >= 5 tiles on all 4 borders (-3.5m .. 0.0m)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const borderDist = Math.min(x, y, width - 1 - x, height - 1 - y);
      if (borderDist < 5) {
        const idx = y * width + x;
        expect(grid.terrainId[idx]).toBe(TerrainId.DEEP_OCEAN);
        expect(grid.biomeIndex[idx]).toBe(0);
        expect(grid.elevation[idx]).toBeLessThan(0);
        expect(grid.elevation[idx]).toBeGreaterThanOrEqual(-3.5);
        expect(grid.coastalDist[idx]).toBe(0);
      }
    }
  }

  // 2. Flat Whispering Pine Woods cabin plateau (~2.2m) + porch + starter plots
  for (let dy = -2; dy <= 3; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const tx = cabinAnchor.tx + 1 + dx;
      const ty = cabinAnchor.ty + 1 + dy;
      const idx = ty * width + tx;
      expect(grid.biomeIndex[idx]).toBe(1); // whispering_pine_woods
      expect(grid.terrainId[idx]).toBe(TerrainId.PINE_MOSS);
      expect(grid.elevation[idx]).toBeGreaterThanOrEqual(1.8);
      expect(grid.elevation[idx]).toBeLessThanOrEqual(2.6);
      expect(grid.slope[idx]).toBeLessThanOrEqual(0.25);
      expect(grid.islandMiasma[idx]).toBe(0);
      expect((grid.tileFlags[idx] & TILE_FLAG_RECLAIMED_EVER) !== 0).toBe(true);
    }
  }
  expect(isTraversableSurfaceTile(grid, porchCoord.ty * width + porchCoord.tx)).toBe(true);
  expect(starterPlots.length).toBe(2);

  // Starter resource ring inside Safe Haven (r <= 10): >=6 pine, >=4 boulder, >=2 bramble
  let starterPines = 0;
  let starterBoulders = 0;
  let starterBrambles = 0;
  const surfaceOccupied = new Set<number>();
  const cavernOccupied = new Set<number>();
  for (const obs of initialObstacles) {
    const idx = obs.ty * width + obs.tx;
    if ((obs.layer ?? 0) === 1) {
      expect(cavernOccupied.has(idx)).toBe(false);
      cavernOccupied.add(idx);
      expect(world.cavern.solid[idx]).toBe(0);
      continue;
    }

    expect(surfaceOccupied.has(idx)).toBe(false);
    surfaceOccupied.add(idx);
    expect(isWalkableTerrainId(grid.terrainId[idx])).toBe(true);
    expect(grid.slope[idx]).toBeLessThanOrEqual(CLIFF_SLOPE_THRESHOLD);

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
  expect(cavernOccupied.size).toBeGreaterThanOrEqual(12);

  // 3. Land count & all 7 surface biomes + fertile loam present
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
  expect(biomeCounts[0]).toBeGreaterThan(width * height * 0.25);
  const minQuota = width <= 64 ? 85 : 130;
  for (let b = 1; b <= 7; b++) {
    expect(biomeCounts[b]).toBeGreaterThanOrEqual(minQuota);
  }
  expect(fertileLoamTiles).toBeGreaterThanOrEqual(minQuota * 0.6);

  // 4. All 9 shrines (8 surface + 1 subterranean deepheart_sanctum) placed cleanly
  expect(shrines.length).toBe(9);
  const seenIds = new Set<string>();
  let ferry: { tx: number; ty: number } | null = null;
  let cape: { tx: number; ty: number } | null = null;

  for (const sh of shrines) {
    expect(seenIds.has(sh.shrineId)).toBe(false);
    seenIds.add(sh.shrineId);

    const idx = sh.ty * width + sh.tx;
    if ((sh.layer ?? 0) === 1) {
      expect(sh.shrineId).toBe('deepheart_sanctum');
      expect(world.cavern.solid[idx]).toBe(0);
      expect(cavernOccupied.has(idx)).toBe(false);
      continue;
    }

    expect(isWalkableTerrainId(grid.terrainId[idx])).toBe(true);
    expect(BIOME_INDEX_TO_ID[grid.biomeIndex[idx]]).toBe(sh.biomeId);
    expect(surfaceOccupied.has(idx)).toBe(false);

    if (sh.shrineId === 'hollow_hearth_stump') {
      const dist = Math.hypot(sh.tx + 0.5 - cabinCx, sh.ty + 0.5 - cabinCy);
      expect(dist).toBeGreaterThanOrEqual(11.5);
      expect(dist).toBeLessThanOrEqual(17.5);
    }

    if (sh.shrineId === 'old_ferry_pier' || sh.shrineId === 'sunken_lighthouse_cape') {
      expect(sh.biomeId).toBe('haunted_shoals');
      expect(grid.coastalDist[idx]).toBe(1);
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
  expect(Math.hypot(ferry!.tx - cape!.tx, ferry!.ty - cape!.ty)).toBeGreaterThanOrEqual(width * 0.3);
}

describe('Procedural Worldgen Core (OpenSimplex2S, Ridged Multifractal & Rev 4.0 Compatibility)', () => {
  it('produces continuous, bounded, deterministic 2D OpenSimplex2S noise, FBM, domain warping, and ridged multifractal', () => {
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

        const nearby = n1.noise2D(fx + 0.01, fy + 0.01);
        const delta = Math.abs(nearby - a);
        if (delta > maxStepDelta) maxStepDelta = delta;

        const r1 = n1.ridged2D(fx, fy, 4);
        const r2 = n2.ridged2D(fx, fy, 4);
        expect(r1).toBe(r2);
        expect(r1).toBeGreaterThanOrEqual(0);
        expect(r1).toBeLessThanOrEqual(1);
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

    const wr1 = n1.warpedRidged2D(25.5, 31.2, 0.05, 0.025, 6.0, 4);
    const wr2 = n2.warpedRidged2D(25.5, 31.2, 0.05, 0.025, 6.0, 4);
    expect(wr1).toBe(wr2);
    expect(wr1).toBeGreaterThanOrEqual(0);
    expect(wr1).toBeLessThanOrEqual(1);
  });

  it('matches bitwise determinism on identical seeds and generates valid 64/80/96/128 worlds cleanly', () => {
    const genA = generateIsland(
      { seed: 'AUTUMN-DETERMINISM-99', width: 80, height: 80, generatorVersion: 4 },
      DEFAULT_CONTENT,
    );
    const genB = generateIsland(
      { seed: 'AUTUMN-DETERMINISM-99', width: 80, height: 80, generatorVersion: 4 },
      DEFAULT_CONTENT,
    );
    const genDiff = generateIsland(
      { seed: 'AUTUMN-DETERMINISM-100', width: 80, height: 80, generatorVersion: 4 },
      DEFAULT_CONTENT,
    );

    expect(computeWorldChecksum(genA)).toBe(computeWorldChecksum(genB));
    expect(computeWorldChecksum(genA)).not.toBe(computeWorldChecksum(genDiff));

    for (const size of [64, 80, 96, 128] as const) {
      const world = createProceduralWorld(
        { seed: `SIZE-CHECK-${size}`, width: size, height: size, generatorVersion: 4 },
        DEFAULT_CONTENT,
      );
      expect(world.config.generatorVersion).toBe(4);
      expect(world.portals.length).toBeGreaterThanOrEqual(3);
      expect(world.portals.length).toBeLessThanOrEqual(5);
      expect(world.waterfalls.length).toBeGreaterThanOrEqual(1);
      assertRev4SurfaceCore({
        config: world.config,
        grid: world.grid,
        cavern: world.cavern,
        portals: world.portals,
        waterfalls: world.waterfalls,
        cabinAnchor: world.cabinAnchor,
        porchCoord: world.porchCoord,
        shrines: world.initialShrines,
        initialObstacles: world.initialObstacles,
        starterPlots: world.starterPlots,
        totalLandTiles: world.totalLandTiles,
      });
    }
  });
});
