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
  DIRTY_TERRAIN,
  MOVE_COST_IMPASSABLE,
  MOVE_COST_SHALLOW_FORD,
  TerrainId,
  TILE_FLAG_FERTILE_LOAM,
  type GeneratedWorldData,
} from '../src/world/types.ts';
import { createProceduralWorld } from '../src/world/worldState.ts';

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

describe('Rev 5.0 WorldState ChemistryGrid & Real-Time Incremental Terraforming', () => {
  it('initializes deterministic ChemistryGrid baseline fertility, cabin heat/light, waterfall sound, and terrain/water versions', () => {
    const worldA = createProceduralWorld(
      { seed: 'REV5-CHEM-INIT-80', width: 80, height: 80, generatorVersion: 4 },
      DEFAULT_CONTENT,
    );
    const worldB = createProceduralWorld(
      { seed: 'REV5-CHEM-INIT-80', width: 80, height: 80, generatorVersion: 4 },
      DEFAULT_CONTENT,
    );

    const { grid, chemistry, cabinAnchor, waterfalls } = worldA;
    expect(grid.terrainVersion).toBe(1);
    expect(grid.waterVersion).toBe(1);
    expect(chemistry.width).toBe(80);
    expect(chemistry.height).toBe(80);
    expect(chemistry.activeFireCount).toBe(0);
    expect(chemistry.frozenTileCount).toBe(0);
    expect(chemistry.chemistryVersion).toBe(1);

    // Deterministic parity across identical seeds
    expect(chemistry.fertility).toEqual(worldB.chemistry.fertility);
    expect(chemistry.heat).toEqual(worldB.chemistry.heat);
    expect(chemistry.light).toEqual(worldB.chemistry.light);
    expect(chemistry.sound).toEqual(worldB.chemistry.sound);

    // Baseline fertility: ocean=0, fertile loam >= 0.90, loam richer than crag/beach
    let loamSum = 0;
    let loamCount = 0;
    let rockSum = 0;
    let rockCount = 0;
    for (let i = 0; i < grid.elevation.length; i++) {
      const f = chemistry.fertility[i];
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThanOrEqual(1.5);
      const t = grid.terrainId[i];
      if (t <= TerrainId.SHALLOW_WATER) {
        expect(f).toBe(0);
      } else if ((grid.tileFlags[i] & TILE_FLAG_FERTILE_LOAM) !== 0) {
        expect(f).toBeGreaterThanOrEqual(Math.fround(0.9));
        loamSum += f;
        loamCount++;
      } else if (t === TerrainId.BASALT_CRAG || t === TerrainId.SHOALS_BEACH) {
        rockSum += f;
        rockCount++;
      }
    }
    expect(loamCount).toBeGreaterThan(20);
    expect(rockCount).toBeGreaterThan(20);
    expect(loamSum / loamCount).toBeGreaterThan(rockSum / rockCount + 0.25);

    // Baseline Cabin Hearth heat & light halo
    const cabinIdx = worldA.tileIndex(cabinAnchor.tx + 1, cabinAnchor.ty + 1);
    expect(chemistry.heat[cabinIdx]).toBeGreaterThan(0.75);
    expect(chemistry.light[cabinIdx]).toBeGreaterThan(0.75);
    expect(chemistry.heat[0]).toBe(0);
    expect(chemistry.light[0]).toBe(0);

    // Baseline Waterfall sound halo
    expect(waterfalls.length).toBeGreaterThanOrEqual(1);
    const wfIdx = worldA.tileIndex(waterfalls[0].tx, waterfalls[0].ty);
    expect(chemistry.sound[wfIdx]).toBeGreaterThan(0.5);
  });

  it('supports all 5 real-time terraforming brushes in < 0.5ms with strict landmark, building & moat guardrails', () => {
    const world = createProceduralWorld(
      { seed: 'REV5-TERRAFORM-80', width: 80, height: 80, generatorVersion: 4 },
      DEFAULT_CONTENT,
    );
    const { grid, chemistry, cabinAnchor, porchCoord, portals, initialShrines } = world;
    const { width, height } = grid;

    // Helper: find an open, safe dry inland tile far from landmarks/portals/shrines/buildings
    const findSafeDryTile = (): { tx: number; ty: number } => {
      for (let y = 12; y < height - 12; y++) {
        for (let x = 12; x < width - 12; x++) {
          const idx = world.tileIndex(x, y);
          if (grid.terrainId[idx] !== TerrainId.PINE_MOSS && grid.terrainId[idx] !== TerrainId.PUMPKIN_LOAM) {
            continue;
          }
          if (grid.coastalDist[idx] < 5 || grid.slope[idx] > 0.25) continue;
          if (Math.hypot(x - cabinAnchor.tx, y - cabinAnchor.ty) < 9) continue;
          if (
            grid.buildingAt[idx] !== 0 ||
            grid.obstacleAt[idx] !== 0 ||
            grid.cropAt[idx] !== 0 ||
            grid.shrineAt[idx] !== 0 ||
            grid.cavePortalAt[idx] !== 0
          ) {
            continue;
          }
          let nearLandmark = false;
          for (const sh of initialShrines) {
            if ((sh.layer ?? 0) === 0 && Math.hypot(x - sh.tx, y - sh.ty) < 4) nearLandmark = true;
          }
          for (const p of portals) {
            if (Math.hypot(x - p.surfaceTx, y - p.surfaceTy) < 4 || Math.hypot(x - p.surfaceExitTx, y - p.surfaceExitTy) < 4) {
              nearLandmark = true;
            }
          }
          if (!nearLandmark) return { tx: x, ty: y };
        }
      }
      throw new Error('Expected at least one safe dry inland tile');
    };

    // 1. Hard Safety Guardrails: moat, cabin/porch, shrine, cave portal exit, existing building
    expect(world.applyTerraformBrush('raise_hill', 2, 2)).toMatchObject({
      ok: false,
      reason: 'invalid_terrain',
      changedTiles: 0,
      waterChanged: false,
    });
    expect(world.applyTerraformBrush('raise_hill', -1, 10)).toMatchObject({
      ok: false,
      reason: 'out_of_bounds',
    });
    expect(world.applyTerraformBrush('lower_basin', cabinAnchor.tx + 1, cabinAnchor.ty + 1)).toMatchObject({
      ok: false,
      reason: 'protected_landmark',
    });
    expect(world.applyTerraformBrush('sculpt_water', porchCoord.tx, porchCoord.ty)).toMatchObject({
      ok: false,
      reason: 'protected_landmark',
    });

    const surfaceShrine = initialShrines.find((s) => (s.layer ?? 0) === 0)!;
    expect(world.applyTerraformBrush('lower_basin', surfaceShrine.tx, surfaceShrine.ty)).toMatchObject({
      ok: false,
      reason: 'protected_landmark',
    });
    expect(world.applyTerraformBrush('sculpt_water', surfaceShrine.tx + 1, surfaceShrine.ty)).toMatchObject({
      ok: false,
      reason: 'protected_landmark',
    });

    const portal = portals[0];
    expect(world.applyTerraformBrush('raise_hill', portal.surfaceTx, portal.surfaceTy)).toMatchObject({
      ok: false,
      reason: 'protected_landmark',
    });
    expect(world.applyTerraformBrush('sculpt_water', portal.surfaceExitTx, portal.surfaceExitTy)).toMatchObject({
      ok: false,
      reason: 'protected_landmark',
    });

    const safeA = findSafeDryTile();
    const safeIdx = world.tileIndex(safeA.tx, safeA.ty);
    const elevBeforeBlocked = grid.elevation[safeIdx];
    grid.buildingAt[safeIdx] = 505;
    expect(world.applyTerraformBrush('raise_hill', safeA.tx, safeA.ty)).toMatchObject({
      ok: false,
      reason: 'occupied',
      changedTiles: 0,
    });
    expect(grid.elevation[safeIdx]).toBe(elevBeforeBlocked);
    grid.buildingAt[safeIdx] = 0;

    // 2. raise_hill: smooth Gaussian lift, bumps terrainVersion (not waterVersion), marks chunk & flowDirty
    grid.chunkDirty.fill(0);
    world.flowDirty = false;
    const tv0 = grid.terrainVersion;
    const wv0 = grid.waterVersion;
    const elev0 = grid.elevation[safeIdx];
    const raiseRes = world.applyTerraformBrush('raise_hill', safeA.tx, safeA.ty);
    expect(raiseRes.ok).toBe(true);
    expect(raiseRes.waterChanged).toBe(false);
    expect(raiseRes.changedTiles).toBeGreaterThanOrEqual(5);
    expect(grid.elevation[safeIdx]).toBeCloseTo(elev0 + 0.4, 2);
    expect(grid.terrainVersion).toBe(tv0 + 1);
    expect(grid.waterVersion).toBe(wv0);
    expect(world.flowDirty).toBe(true);
    const chIdx =
      Math.floor(safeA.ty / grid.chunkSize) * grid.chunksX + Math.floor(safeA.tx / grid.chunkSize);
    expect((grid.chunkDirty[chIdx] & DIRTY_TERRAIN) !== 0).toBe(true);

    // 3. lower_basin: lowers smoothly and clamps >= 0.25m inland (never breaches sea level!)
    const tv1 = grid.terrainVersion;
    const lowerRes = world.applyTerraformBrush('lower_basin', safeA.tx, safeA.ty);
    expect(lowerRes.ok).toBe(true);
    expect(lowerRes.waterChanged).toBe(false);
    expect(grid.elevation[safeIdx]).toBeLessThan(elev0 + 0.35);
    expect(grid.terrainVersion).toBe(tv1 + 1);
    expect(grid.waterVersion).toBe(wv0);

    // Repeated lowering never punches below 0.25m inland floor
    for (let k = 0; k < 20; k++) {
      world.applyTerraformBrush('lower_basin', safeA.tx, safeA.ty);
    }
    expect(grid.elevation[safeIdx]).toBeGreaterThanOrEqual(0.25);
    expect(grid.terrainId[safeIdx]).toBeGreaterThan(TerrainId.SHALLOW_WATER);

    // 4. soften_terrace: smooths a synthetic steep cliff back into walkable buildable terrace
    grid.elevation[safeIdx] = 4.0;
    grid.elevation[safeIdx - 1] = 2.6;
    grid.elevation[safeIdx + 1] = 5.4;
    grid.elevation[safeIdx - width] = 4.0;
    grid.elevation[safeIdx + width] = 4.0;
    grid.slope[safeIdx] = 1.4;
    grid.terrainId[safeIdx] = TerrainId.CLIFF_ROCK;
    grid.moveCost[safeIdx] = MOVE_COST_IMPASSABLE;
    expect(world.isWalkableTerrain(safeA.tx, safeA.ty)).toBe(false);

    const terraceRes1 = world.applyTerraformBrush('soften_terrace', safeA.tx, safeA.ty);
    const terraceRes2 = world.applyTerraformBrush('soften_terrace', safeA.tx, safeA.ty);
    expect(terraceRes1.ok).toBe(true);
    expect(terraceRes2.ok).toBe(true);
    expect(grid.slope[safeIdx]).toBeLessThanOrEqual(CLIFF_SLOPE_THRESHOLD);
    expect(grid.terrainId[safeIdx]).not.toBe(TerrainId.CLIFF_ROCK);
    expect(world.isWalkableTerrain(safeA.tx, safeA.ty)).toBe(true);

    // 5. plant_grove: boosts canopyDensity & fertility without changing waterVersion
    const tvBeforeGrove = grid.terrainVersion;
    const wvBeforeGrove = grid.waterVersion;
    grid.canopyDensity[safeIdx] = 20;
    const fertBeforeGrove = chemistry.fertility[safeIdx];
    const groveRes = world.applyTerraformBrush('plant_grove', safeA.tx, safeA.ty, 'autumn_maple');
    expect(groveRes.ok).toBe(true);
    expect(groveRes.waterChanged).toBe(false);
    expect(grid.canopyDensity[safeIdx]).toBeGreaterThan(140);
    expect(chemistry.fertility[safeIdx]).toBeGreaterThan(fertBeforeGrove);
    expect(grid.terrainVersion).toBe(tvBeforeGrove + 1);
    expect(grid.waterVersion).toBe(wvBeforeGrove);

    const flowerRes = world.applyTerraformBrush('plant_grove', safeA.tx, safeA.ty, 'wildflower');
    expect(flowerRes.ok).toBe(true);
    expect(chemistry.fertility[safeIdx]).toBeGreaterThan(fertBeforeGrove + 0.15);

    // 6. sculpt_water: carves cozy pond (bumps BOTH terrainVersion & waterVersion!) and connects to streams!
    const tvBeforeWater = grid.terrainVersion;
    const wvBeforeWater = grid.waterVersion;
    const waterRes = world.applyTerraformBrush('sculpt_water', safeA.tx, safeA.ty);
    expect(waterRes.ok).toBe(true);
    expect(waterRes.waterChanged).toBe(true);
    expect(isFreshwaterTerrainId(grid.terrainId[safeIdx])).toBe(true);
    expect(grid.waterDepth[safeIdx]).toBeGreaterThanOrEqual(0.4);
    expect(grid.terrainVersion).toBe(tvBeforeWater + 1);
    expect(grid.waterVersion).toBe(wvBeforeWater + 1);

    // Sculpting adjacent to a FRESHWATER_STREAM extends it naturally as FRESHWATER_STREAM
    const streamNeighborX = safeA.tx + 2;
    const streamNeighborY = safeA.ty;
    const streamNeighborIdx = world.tileIndex(streamNeighborX, streamNeighborY);
    grid.terrainId[safeIdx] = TerrainId.FRESHWATER_STREAM;
    grid.terrainId[streamNeighborIdx] = TerrainId.PINE_MOSS;
    grid.waterDepth[streamNeighborIdx] = 0;
    grid.slope[streamNeighborIdx] = 0.1;
    grid.obstacleAt[streamNeighborIdx] = 0;
    grid.cropAt[streamNeighborIdx] = 0;
    grid.buildingAt[streamNeighborIdx] = 0;
    const connectRes = world.applyTerraformBrush('sculpt_water', streamNeighborX, streamNeighborY);
    expect(connectRes.ok).toBe(true);
    expect(connectRes.waterChanged).toBe(true);
    expect(grid.terrainId[streamNeighborIdx]).toBe(TerrainId.FRESHWATER_STREAM);

    // 7. Outer 5-tile abyssal moat remains 100% untouched
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (x < 5 || x >= width - 5 || y < 5 || y >= height - 5) {
          expect(grid.terrainId[y * width + x]).toBe(TerrainId.DEEP_OCEAN);
        }
      }
    }

    // 8. Performance budget: < 0.5ms average per real-time brush stroke
    const benchTile = findSafeDryTile();
    for (let i = 0; i < 5; i++) world.applyTerraformBrush('raise_hill', benchTile.tx, benchTile.ty);
    const runs = 40;
    const t0 = performance.now();
    for (let i = 0; i < runs; i++) {
      world.applyTerraformBrush(i % 2 === 0 ? 'raise_hill' : 'lower_basin', benchTile.tx, benchTile.ty);
    }
    const avgMs = (performance.now() - t0) / runs;
    const isCi = Boolean(
      (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.CI,
    );
    expect(avgMs).toBeLessThanOrEqual(isCi ? 2.0 : 0.5);
  });
});
