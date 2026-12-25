import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '../src/content/index.ts';
import { PATH_E, PATH_W, WALL_E, WALL_N, WALL_S, WALL_W } from '../src/world/autotile.ts';
import { FLOW_INF } from '../src/world/flowField.ts';
import {
  DIRTY_CAVERN,
  DIRTY_TERRAIN,
  MOVE_COST_BUILDING_BREACH,
  MOVE_COST_IMPASSABLE,
  MOVE_COST_NORMAL,
  MOVE_COST_PATH,
  MOVE_COST_ROUGH,
  MOVE_COST_SHALLOW_FORD,
  MOVE_COST_WALL_BREACH,
  TerrainId,
  TILE_FLAG_FROZEN_ICE,
  TILE_FLAG_PATH,
  TILE_FLAG_RECLAIMED_EVER,
  type FlowSample,
} from '../src/world/types.ts';
import { createProceduralWorld } from '../src/world/worldState.ts';

describe('Rev 4.0 Zero-Alloc FlowField, Portal-Aware Layered A*, Reservations & Split Dual Fog', () => {
  it('rebuilds a 96x96 Dial FlowField in <= 0.5ms avg (non-CI), supports zero-alloc sampleInto, and never soft-locks walled towns', () => {
    const world = createProceduralWorld(
      { seed: 'FLOW-PERF-96', width: 96, height: 96, generatorVersion: 4 },
      DEFAULT_CONTENT,
    );
    const { grid, cabinAnchor } = world;
    const cx = cabinAnchor.tx + 1;
    const cy = cabinAnchor.ty + 1;
    const goals = [
      { idx: world.tileIndex(cx, cy), seedCost: 0 },
      { idx: world.tileIndex(cx + 5, cy), seedCost: 4 },
    ];

    // Warm up JIT
    for (let i = 0; i < 8; i++) {
      world.rebuildFlowField(goals);
    }

    const runs = 30;
    const t0 = performance.now();
    for (let i = 0; i < runs; i++) {
      world.rebuildFlowField(goals);
    }
    const avgMs = (performance.now() - t0) / runs;
    console.info(`[flowField bench] 96x96 rebuild avg=${avgMs.toFixed(3)}ms (${runs} runs)`);
    const isCi = Boolean(
      (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.CI,
    );
    const flowBudgetMs = isCi ? 2.5 : 0.5;
    expect(avgMs).toBeLessThanOrEqual(flowBudgetMs);

    // Build a completely enclosed 7x7 briar_wall ring around the cabin (cost = 18)
    for (let dx = -3; dx <= 3; dx++) {
      world.updateMoveCostAt(cx + dx, cy - 3, MOVE_COST_WALL_BREACH);
      world.updateMoveCostAt(cx + dx, cy + 3, MOVE_COST_WALL_BREACH);
    }
    for (let dy = -2; dy <= 2; dy++) {
      world.updateMoveCostAt(cx - 3, cy + dy, MOVE_COST_WALL_BREACH);
      world.updateMoveCostAt(cx + 3, cy + dy, MOVE_COST_WALL_BREACH);
    }

    // Verify 4-bit wall auto-tile high nibble packed cleanly on wall corners & edges
    const topWallMask = grid.pathWallMask[world.tileIndex(cx, cy - 3)];
    expect((topWallMask & (WALL_E | WALL_W)) === (WALL_E | WALL_W)).toBe(true);
    const cornerMask = grid.pathWallMask[world.tileIndex(cx - 3, cy - 3)];
    expect((cornerMask & (WALL_E | WALL_S)) === (WALL_E | WALL_S)).toBe(true);
    expect((cornerMask & (WALL_N | WALL_W)) === 0).toBe(true);

    // Rebuild FlowField with only cabin center as goal -> outside tiles must still have finite distance!
    world.rebuildFlowField([{ idx: world.tileIndex(cx, cy), seedCost: 0 }]);
    const outsideIdx = world.tileIndex(cx + 5, cy);
    const outsideDist = world.flowField.integration[outsideIdx];
    expect(outsideDist).toBeLessThan(FLOW_INF);
    expect(outsideDist).toBeGreaterThanOrEqual(MOVE_COST_WALL_BREACH);

    // Zero-allocation sampleFlowInto matches legacy sampleFlow exactly and reuses the same scratch object
    const scratch: FlowSample = { vx: 0, vy: 0, dist: FLOW_INF };
    world.sampleFlowInto(cx + 5.5, cy + 0.5, scratch);
    const legacy = world.sampleFlow(cx + 5.5, cy + 0.5);
    expect(scratch.vx).toBeCloseTo(legacy.vx, 6);
    expect(scratch.vy).toBeCloseTo(legacy.vy, 6);
    expect(scratch.dist).toBeCloseTo(legacy.dist, 6);
    expect(scratch.dist).toBeLessThan(FLOW_INF);
    expect(scratch.vx).toBeLessThan(-0.5); // Steers west toward the wall to breach

    // Stress zero-alloc sampleFlowInto across 10,000 samples reusing a single FlowSample struct
    const st0 = performance.now();
    for (let i = 0; i < 10_000; i++) {
      world.sampleFlowInto(cx + 1.2 + (i % 7) * 0.45, cy - 1.5 + ((i >> 3) % 7) * 0.45, scratch);
    }
    const sample10kMs = performance.now() - st0;
    console.info(`[flowField sampleInto] 10k samples=${sample10kMs.toFixed(3)}ms`);
    expect(Number.isFinite(scratch.vx)).toBe(true);
    expect(Number.isFinite(scratch.vy)).toBe(true);

    // Open a cobble_path gate (cost 1) on the east wall + place a walkable bramble_snare (cost 3)
    world.updateMoveCostAt(cx + 3, cy, MOVE_COST_PATH);
    world.setTileFlag(cx + 3, cy, TILE_FLAG_PATH, true);
    world.setTileFlag(cx + 4, cy, TILE_FLAG_PATH, true);
    world.updateMoveCostAt(cx + 4, cy, MOVE_COST_PATH);
    world.updateMoveCostAt(cx + 2, cy, MOVE_COST_ROUGH);

    const gateMask = grid.pathWallMask[world.tileIndex(cx + 3, cy)];
    expect((gateMask & PATH_E) !== 0).toBe(true);
    expect((grid.pathWallMask[world.tileIndex(cx + 4, cy)] & PATH_W) !== 0).toBe(true);

    world.rebuildFlowField([{ idx: world.tileIndex(cx, cy), seedCost: 0 }]);
    const distThroughGate = world.flowField.integration[outsideIdx];
    expect(distThroughGate).toBeLessThan(outsideDist - 10);

    world.sampleFlowInto(cx + 4.5, cy + 2.5, scratch);
    expect(scratch.vy).toBeLessThan(0);
  });

  it('routes cross-layer paths cleanly: Surface Cabin -> Discovered Cave Mouth -> Underground Chamber -> Surface', () => {
    const world = createProceduralWorld(
      { seed: 'PORTAL-ASTAR-80', width: 80, height: 80, generatorVersion: 4 },
      DEFAULT_CONTENT,
    );
    const { grid, cavern, portals, cabinAnchor } = world;
    const cx = cabinAnchor.tx + 1;
    const cy = cabinAnchor.ty + 1;

    expect(portals.length).toBeGreaterThanOrEqual(3);
    const deepheart = world.initialShrines.find((s) => s.shrineId === 'deepheart_sanctum')!;
    expect(deepheart).toBeDefined();
    expect(deepheart.layer).toBe(1);

    // 1. Before any portal is discovered, cross-layer surface -> cavern request fails cleanly
    const blocked = world.requestPath(cx, cy, deepheart.tx, deepheart.ty, 0, 1);
    expect(blocked.status).toBe('failed');

    // 2. Discover Portal #1 ONLY -> cross-layer path must route strictly through Portal #1!
    const p1 = portals[0];
    p1.discovered = true;
    // Reclaim a generous corridor so route stays safe
    world.stampWardField([
      { x: cx + 0.5, y: cy + 0.5, radius: 45, power: 1.8 },
    ]);
    for (let i = 0; i < 10; i++) world.erodeIslandMiasma(0.25);

    const downHandle = world.requestPath(cx, cy, deepheart.tx, deepheart.ty, 0, 1);
    expect(downHandle.status).toBe('pending');
    for (let step = 0; step < 30 && downHandle.status === 'pending'; step++) {
      world.stepPathfindingBudget(250);
    }
    expect(downHandle.status).toBe('ready');
    expect(downHandle.waypoints.length).toBeGreaterThan(2);

    // Must start on surface (layer 0), transition through p1 into cavern (layer 1), and end at deepheart on layer 1!
    expect(downHandle.waypoints[0].layer).toBe(0);
    const lastDown = downHandle.waypoints[downHandle.waypoints.length - 1];
    expect(lastDown).toEqual({ tx: deepheart.tx, ty: deepheart.ty, layer: 1 });

    const transitionIdx = downHandle.waypoints.findIndex(
      (w, idx) => idx > 0 && downHandle.waypoints[idx - 1].layer === 0 && w.layer === 1,
    );
    expect(transitionIdx).toBeGreaterThan(0);
    const entryWp = downHandle.waypoints[transitionIdx];
    expect(entryWp.tx).toBe(p1.cavernTx);
    expect(entryWp.ty).toBe(p1.cavernTy);

    // 3. Return trip: Underground Deepheart Chamber (layer 1) -> Surface Cabin (layer 0)
    const upHandle = world.requestPath(deepheart.tx, deepheart.ty, cx, cy, 1, 0);
    for (let step = 0; step < 30 && upHandle.status === 'pending'; step++) {
      world.stepPathfindingBudget(250);
    }
    expect(upHandle.status).toBe('ready');
    expect(upHandle.waypoints[0].layer).toBe(1);
    expect(upHandle.waypoints[upHandle.waypoints.length - 1]).toEqual({ tx: cx, ty: cy, layer: 0 });
    const exitTransitionIdx = upHandle.waypoints.findIndex(
      (w, idx) => idx > 0 && upHandle.waypoints[idx - 1].layer === 1 && w.layer === 0,
    );
    expect(exitTransitionIdx).toBeGreaterThan(0);
    expect(upHandle.waypoints[exitTransitionIdx].tx).toBe(p1.surfaceExitTx);
    expect(upHandle.waypoints[exitTransitionIdx].ty).toBe(p1.surfaceExitTy);

    // 4. Cavern-only pathfinding & updateMoveCostOnLayer + markCavernDirty + sampleElevation
    expect(world.isWalkableOnLayer(deepheart.tx, deepheart.ty, 1)).toBe(true);
    const surfaceElev = world.sampleElevation(cx + 0.5, cy + 0.5, 0);
    const cavernElev = world.sampleElevation(deepheart.tx + 0.5, deepheart.ty + 0.5, 1);
    expect(surfaceElev).toBeCloseTo(grid.elevation[world.tileIndex(cx, cy)], 4);
    expect(cavernElev).toBeCloseTo(cavern.floorY[world.tileIndex(deepheart.tx, deepheart.ty)], 4);
    expect(cavernElev).toBeLessThan(-3.5);

    const prevCavernVer = cavern.cavernVersion;
    const prevNavVer = grid.navVersion;
    world.updateMoveCostOnLayer(deepheart.tx, deepheart.ty, 1, MOVE_COST_PATH);
    expect(cavern.cavernVersion).toBeGreaterThan(prevCavernVer);
    expect(grid.navVersion).toBeGreaterThan(prevNavVer);
    const chIdx =
      Math.floor(deepheart.ty / cavern.chunkSize) * cavern.chunksX +
      Math.floor(deepheart.tx / cavern.chunkSize);
    expect((cavern.chunkDirty[chIdx] & DIRTY_CAVERN) !== 0).toBe(true);
  });

  it('enforces TimeSlicedAStar node budget, dedup, LRU cache, navVersion invalidation, and timber_bridge river crossings', () => {
    const world = createProceduralWorld(
      { seed: 'ASTAR-TEST-80', width: 80, height: 80, generatorVersion: 4 },
      DEFAULT_CONTENT,
    );
    const { grid, cabinAnchor } = world;
    const cx = cabinAnchor.tx + 1;
    const cy = cabinAnchor.ty + 1;

    world.stampWardField([{ x: cx + 0.5, y: cy + 0.5, radius: 30, power: 1.8 }]);
    for (let i = 0; i < 12; i++) {
      world.erodeIslandMiasma(0.25);
    }

    // Prepare a clean dry horizontal stretch on the flat Cabin plateau + beyond
    let goalTx = cx;
    const goalTy = cy;
    for (let r = 14; r >= 6; r--) {
      if (
        world.isWalkableTerrain(cx + r, cy) &&
        grid.islandMiasma[world.tileIndex(cx + r, cy)] < 0.35
      ) {
        goalTx = cx + r;
        break;
      }
    }
    expect(goalTx).toBeGreaterThan(cx + 5);

    for (let x = cx; x <= goalTx; x++) {
      const idx = world.tileIndex(x, cy);
      if (!world.isWalkableTerrain(x, cy)) {
        grid.terrainId[idx] = TerrainId.PINE_MOSS;
        grid.moveCost[idx] = MOVE_COST_NORMAL;
      }
      world.setTileFlag(x, cy, TILE_FLAG_PATH, true);
      world.updateMoveCostAt(x, cy, MOVE_COST_PATH);
    }
    world.updateMoveCostAt(cx + 4, cy, MOVE_COST_WALL_BREACH);

    // Duplicate pending-request guard
    const h1 = world.requestPath(cx, cy, goalTx, goalTy);
    const h2 = world.requestPath(cx, cy, goalTx, goalTy);
    expect(h1.status).toBe('pending');
    expect(h1.id).toBe(h2.id);
    expect(world.astar.getCacheStats().pendingCount).toBe(1);
    expect(world.astar.getCacheStats().dedupHits).toBe(1);

    // Tiny per-tick budget (<= 5 nodes/tick)
    let ticks = 0;
    while (h1.status === 'pending' && ticks < 200) {
      const expanded = world.astar.stepBudget(grid, 5, world.cavern);
      expect(expanded).toBeLessThanOrEqual(5);
      ticks++;
    }
    expect(ticks).toBeGreaterThan(1);
    expect(h1.status).toBe('ready');
    expect(h2.status).toBe('ready');
    expect(h1.waypoints[h1.waypoints.length - 1]).toEqual({ tx: goalTx, ty: goalTy });

    // Instant LRU cache hits
    const hitsBefore = world.astar.getCacheStats().hits;
    for (let i = 0; i < 10; i++) {
      const cached = world.requestPath(cx, cy, goalTx, goalTy);
      expect(cached.status).toBe('ready');
      expect(cached.waypoints[cached.waypoints.length - 1]).toEqual({ tx: goalTx, ty: goalTy });
    }
    expect(world.astar.getCacheStats().hits - hitsBefore).toBe(10);

    // Mutating navigation invalidates LRU via navVersion bump
    const navBefore = grid.navVersion;
    world.updateMoveCostAt(cx + 2, cy, MOVE_COST_BUILDING_BREACH);
    grid.buildingAt[world.tileIndex(cx + 2, cy)] = 999;
    expect(grid.navVersion).toBeGreaterThan(navBefore);

    const hInvalidated = world.requestPath(cx, cy, goalTx, goalTy);
    expect(hInvalidated.status).toBe('pending');
    world.stepPathfindingBudget(250);
    expect(hInvalidated.status).toBe('ready');
    expect(hInvalidated.waypoints.some((w) => w.tx === cx + 2 && w.ty === cy)).toBe(false);

    // Timber bridge on deep FRESHWATER_STREAM tile restores walkability cleanly
    const streamIdx = world.tileIndex(cx + 3, cy);
    grid.terrainId[streamIdx] = TerrainId.FRESHWATER_STREAM;
    grid.waterDepth[streamIdx] = 0.65;
    world.updateMoveCostAt(cx + 3, cy, MOVE_COST_IMPASSABLE);
    expect(world.isWalkableTerrain(cx + 3, cy)).toBe(false);

    // Building a timber_bridge sets moveCost = MOVE_COST_PATH -> tile becomes walkable again!
    world.updateMoveCostAt(cx + 3, cy, MOVE_COST_PATH);
    expect(world.isWalkableTerrain(cx + 3, cy)).toBe(true);

    // Shallow ford is also walkable
    grid.waterDepth[streamIdx] = 0.18;
    world.updateMoveCostAt(cx + 3, cy, MOVE_COST_SHALLOW_FORD);
    expect(world.isWalkableTerrain(cx + 3, cy)).toBe(true);

    // Chunk border dirty propagation marks both adjacent chunks on 16-tile boundary
    grid.chunkDirty.fill(0);
    world.markChunkDirty(16, 10, DIRTY_TERRAIN);
    expect((grid.chunkDirty[0 * grid.chunksX + 1] & DIRTY_TERRAIN) !== 0).toBe(true);
    expect((grid.chunkDirty[0 * grid.chunksX + 0] & DIRTY_TERRAIN) !== 0).toBe(true);
  });

  it('enforces ReservationManager exclusivity, owner renewal, releaseAllFor, and TTL expiry', () => {
    const world = createProceduralWorld(
      { seed: 'RES-TEST-64', width: 64, height: 64, generatorVersion: 4 },
      DEFAULT_CONTENT,
    );

    const treeKey = 1234;
    expect(world.reserveTarget(treeKey, 10, 5)).toBe(true);
    expect(world.reserveTarget(treeKey, 20, 5)).toBe(false);
    expect(world.reserveTarget(treeKey, 10, 6)).toBe(true);

    world.releaseReservation(treeKey, 20);
    expect(world.reserveTarget(treeKey, 20, 5)).toBe(false);

    for (let t = 0; t < 5; t++) world.tickReservations();
    expect(world.reserveTarget(treeKey, 20, 5)).toBe(false);

    world.tickReservations();
    expect(world.reserveTarget(treeKey, 20, 10)).toBe(true);
    expect(world.reserveTarget(5678, 20, 10)).toBe(true);
    expect(world.reservations.getActiveCount()).toBe(2);

    world.releaseAllReservationsFor(20);
    expect(world.reservations.getActiveCount()).toBe(0);
    expect(world.reserveTarget(treeKey, 30, 5)).toBe(true);
  });

  it('strictly separates miasmaVersion vs seaFogVersion while preserving Layer A monotonicity and Layer B Sea-Fog', () => {
    const world = createProceduralWorld(
      { seed: 'FOG-DUAL-80', width: 80, height: 80, generatorVersion: 4 },
      DEFAULT_CONTENT,
    );
    const { grid, cabinAnchor } = world;
    const cx = cabinAnchor.tx + 1;
    const cy = cabinAnchor.ty + 1;

    // 1. Daisy-chain check
    const nearEdgeTx = cx + 13;
    const farEdgeTx = cx + 22;
    expect(grid.islandMiasma[world.tileIndex(nearEdgeTx, cy)]).toBeGreaterThan(0.5);
    expect(world.isWithinSafeHavenChain(nearEdgeTx, cy, 3.5)).toBe(true);
    expect(world.isWithinSafeHavenChain(farEdgeTx, cy, 3.5)).toBe(false);

    // 2. Miasma erosion bumps ONLY miasmaVersion, NEVER seaFogVersion!
    world.stampWardField([
      { x: cx + 0.5, y: cy + 0.5, radius: 11, power: 1.5 },
      { x: nearEdgeTx + 0.5, y: cy + 0.5, radius: 8, power: 1.4 },
    ]);
    const miasmaVerBefore = grid.miasmaVersion;
    const seaVerBefore = grid.seaFogVersion;

    let totalNewlyCleared = 0;
    let prevPct = 0;
    for (let tick = 0; tick < 10; tick++) {
      const res = world.erodeIslandMiasma(0.25);
      totalNewlyCleared += res.newlyCleared;
      expect(res.reclaimedPct).toBeGreaterThanOrEqual(prevPct);
      prevPct = res.reclaimedPct;
    }
    expect(totalNewlyCleared).toBeGreaterThan(25);
    expect(grid.miasmaVersion).toBeGreaterThan(miasmaVerBefore);
    expect(grid.seaFogVersion).toBe(seaVerBefore); // STRICT SPLIT!

    const beaconIdx = world.tileIndex(nearEdgeTx, cy);
    expect(grid.islandMiasma[beaconIdx]).toBe(0);
    expect((grid.tileFlags[beaconIdx] & TILE_FLAG_RECLAIMED_EVER) !== 0).toBe(true);

    // 3. Monotonicity: Dread Lantern chill-shroud never restores islandMiasma
    const miasmaSnapshot = new Float32Array(grid.islandMiasma);
    world.stampWardField([
      { x: cx + 0.5, y: cy + 0.5, radius: 11, power: 1.5 },
      { x: nearEdgeTx + 0.5, y: cy + 0.5, radius: 5, power: -1.5 },
    ]);
    expect(grid.wardStrength[beaconIdx]).toBe(0);
    for (let tick = 0; tick < 8; tick++) {
      world.erodeIslandMiasma(0.25);
    }
    for (let i = 0; i < grid.islandMiasma.length; i++) {
      expect(grid.islandMiasma[i]).toBeLessThanOrEqual(miasmaSnapshot[i]);
    }

    // 4. Layer B Sea-Fog diffusion bumps ONLY seaFogVersion, NEVER miasmaVersion!
    world.stampWardField([{ x: cx + 0.5, y: cy + 0.5, radius: 11, power: 1.6 }]);
    const miasmaVerBeforeSea = grid.miasmaVersion;
    const seaVerBeforeSea = grid.seaFogVersion;

    for (let tick = 0; tick < 24; tick++) {
      world.stepSeaFogDiffusion(0.25, 0.9, 0.2, 0.1, false, false);
    }
    expect(grid.miasmaVersion).toBe(miasmaVerBeforeSea); // STRICT SPLIT!
    expect(grid.seaFogVersion).toBeGreaterThan(seaVerBeforeSea);

    expect(grid.seaFogCurr[0]).toBeCloseTo(0.9, 3);
    expect(grid.seaFogCurr[world.tileIndex(cx, cy)]).toBe(0);

    const spawns = world.findCoastalSpawnTiles(0.45, 0.25, 32);
    expect(spawns.length).toBeGreaterThanOrEqual(8);
    for (const sIdx of spawns) {
      expect(grid.seaFogCurr[sIdx]).toBeGreaterThanOrEqual(0.45);
      expect(grid.wardStrength[sIdx]).toBeLessThanOrEqual(0.25);
      expect(grid.terrainId[sIdx]).toBeGreaterThanOrEqual(TerrainId.SHOALS_BEACH);
    }

    // 5. Dawn / Day sunlight clears Sea-Fog smoothly back to 0 without touching miasmaVersion
    const miasmaVerBeforeDawn = grid.miasmaVersion;
    for (let tick = 0; tick < 16; tick++) {
      world.stepSeaFogDiffusion(0.25, 0.9, 0, 0, true, false);
    }
    expect(grid.miasmaVersion).toBe(miasmaVerBeforeDawn);
    let maxFogAfterDawn = 0;
    for (let i = 0; i < grid.seaFogCurr.length; i++) {
      if (grid.seaFogCurr[i] > maxFogAfterDawn) maxFogAfterDawn = grid.seaFogCurr[i];
    }
    expect(maxFogAfterDawn).toBe(0);

    // 6. Peaceful Mode: ocean keeps gentle 0.45 mist, land strictly 0
    world.stepSeaFogDiffusion(0.25, 0.9, 0, 0, false, true);
    expect(grid.seaFogCurr[0]).toBeCloseTo(0.45, 4);
    for (let i = 0; i < grid.seaFogCurr.length; i++) {
      if (grid.terrainId[i] >= TerrainId.SHOALS_BEACH) {
        expect(grid.seaFogCurr[i]).toBe(0);
      }
    }
  });

  it('enables Frozen Ice Bridge A* pathing across a deep stream & restores exact moveCost on thaw (respecting bridges & fords)', () => {
    const world = createProceduralWorld(
      { seed: 'FROZEN-ICE-BRIDGE-80', width: 80, height: 80, generatorVersion: 4 },
      DEFAULT_CONTENT,
    );
    const { grid, chemistry, cabinAnchor } = world;
    const cx = cabinAnchor.tx + 1;
    const cy = cabinAnchor.ty + 1;

    // Clear miasma around a clean test arena
    world.stampWardField([{ x: cx + 0.5, y: cy + 0.5, radius: 24, power: 1.8 }]);
    for (let i = 0; i < 10; i++) world.erodeIslandMiasma(0.25);

    // Construct an enclosed 5x5 dry island pocket separated from an adjacent goal by a solid ring of deep FRESHWATER_STREAM
    const bx = cx + 8;
    const by = cy;
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const tx = bx + dx;
        const ty = by + dy;
        const idx = world.tileIndex(tx, ty);
        grid.obstacleAt[idx] = 0;
        grid.buildingAt[idx] = 0;
        grid.tileFlags[idx] &= ~TILE_FLAG_PATH;
        grid.terrainId[idx] = TerrainId.PINE_MOSS;
        grid.waterDepth[idx] = 0;
        grid.slope[idx] = 0.05;
        world.updateMoveCostAt(tx, ty, MOVE_COST_NORMAL);
      }
    }

    // Ring (bx, by) completely with deep impassable stream tiles at Chebyshev distance 1
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const tx = bx + dx;
        const ty = by + dy;
        const idx = world.tileIndex(tx, ty);
        grid.terrainId[idx] = TerrainId.FRESHWATER_STREAM;
        grid.waterDepth[idx] = 0.65;
        world.updateMoveCostAt(tx, ty, MOVE_COST_IMPASSABLE);
      }
    }

    const startTx = bx - 2;
    const startTy = by;
    const bridgeTx = bx - 1;
    const bridgeTy = by;
    const bridgeIdx = world.tileIndex(bridgeTx, bridgeTy);

    // 1. Before freeze: deep stream is impassable -> cannot enter pocket (bx, by)
    expect(world.isWalkableOnLayer(bridgeTx, bridgeTy, 0)).toBe(false);
    const blockedPath = world.requestPath(startTx, startTy, bx, by, 0, 0);
    for (let s = 0; s < 10 && blockedPath.status === 'pending'; s++) {
      world.stepPathfindingBudget(250);
    }
    expect(blockedPath.status).toBe('failed');

    // 2. Freeze bridge tile via O(1) updateIceWalkability -> smoothly walkable (moveCost = 2), flowDirty = true!
    world.flowDirty = false;
    const navBeforeFreeze = grid.navVersion;
    const chemBeforeFreeze = chemistry.chemistryVersion;
    expect(world.updateIceWalkability(bridgeTx, bridgeTy, true)).toBe(true);
    expect((chemistry.iceMask[bridgeIdx] & TILE_FLAG_FROZEN_ICE) !== 0).toBe(true);
    expect(chemistry.frozenTileCount).toBe(1);
    expect(grid.moveCost[bridgeIdx]).toBe(MOVE_COST_NORMAL);
    expect(world.isWalkableOnLayer(bridgeTx, bridgeTy, 0)).toBe(true);
    expect(world.flowDirty).toBe(true);
    expect(grid.navVersion).toBeGreaterThan(navBeforeFreeze);
    expect(chemistry.chemistryVersion).toBeGreaterThan(chemBeforeFreeze);

    // A* routes straight across the frozen ice bridge into the pocket!
    const icePath = world.requestPath(startTx, startTy, bx, by, 0, 0);
    for (let s = 0; s < 10 && icePath.status === 'pending'; s++) {
      world.stepPathfindingBudget(250);
    }
    expect(icePath.status).toBe('ready');
    expect(icePath.waypoints.some((w) => w.tx === bridgeTx && w.ty === bridgeTy)).toBe(true);
    expect(icePath.waypoints[icePath.waypoints.length - 1]).toEqual({ tx: bx, ty: by, layer: 0 });

    // Rebuilding FlowField clears flowDirty and routes across the frozen stream cleanly
    world.rebuildFlowField([{ idx: world.tileIndex(bx, by), seedCost: 0 }]);
    expect(world.flowDirty).toBe(false);
    expect(world.flowField.integration[world.tileIndex(startTx, startTy)]).toBeLessThan(FLOW_INF);

    // 3. Thaw bridge tile -> clears flag, restores exact MOVE_COST_IMPASSABLE, A* blocked again!
    const navBeforeThaw = grid.navVersion;
    expect(world.updateIceWalkability(bridgeTx, bridgeTy, false)).toBe(true);
    expect((chemistry.iceMask[bridgeIdx] & TILE_FLAG_FROZEN_ICE) !== 0).toBe(false);
    expect(chemistry.frozenTileCount).toBe(0);
    expect(grid.moveCost[bridgeIdx]).toBe(MOVE_COST_IMPASSABLE);
    expect(world.isWalkableOnLayer(bridgeTx, bridgeTy, 0)).toBe(false);
    expect(world.flowDirty).toBe(true);
    expect(grid.navVersion).toBeGreaterThan(navBeforeThaw);

    const thawedPath = world.requestPath(startTx, startTy, bx, by, 0, 0);
    for (let s = 0; s < 10 && thawedPath.status === 'pending'; s++) {
      world.stepPathfindingBudget(250);
    }
    expect(thawedPath.status).toBe('failed');

    // 4. Shallow ford restores exact MOVE_COST_SHALLOW_FORD (5) on thaw
    const fordTx = bx + 1;
    const fordTy = by;
    const fordIdx = world.tileIndex(fordTx, fordTy);
    grid.terrainId[fordIdx] = TerrainId.FRESHWATER_STREAM;
    grid.waterDepth[fordIdx] = 0.18;
    grid.moveCost[fordIdx] = MOVE_COST_SHALLOW_FORD;
    expect(world.updateIceWalkability(fordTx, fordTy, true)).toBe(true);
    expect(grid.moveCost[fordIdx]).toBe(MOVE_COST_NORMAL);
    expect(world.updateIceWalkability(fordTx, fordTy, false)).toBe(true);
    expect(grid.moveCost[fordIdx]).toBe(MOVE_COST_SHALLOW_FORD);

    // 5. Pond tile freezes via direct iceMask + refreshTileNavForChemistry & restores MOVE_COST_IMPASSABLE on thaw
    const pondTx = bx;
    const pondTy = by - 1;
    const pondIdx = world.tileIndex(pondTx, pondTy);
    grid.terrainId[pondIdx] = TerrainId.FRESHWATER_POND;
    grid.waterDepth[pondIdx] = 0.65;
    grid.moveCost[pondIdx] = MOVE_COST_IMPASSABLE;
    chemistry.iceMask[pondIdx] |= TILE_FLAG_FROZEN_ICE;
    expect(world.refreshTileNavForChemistry(pondIdx)).toBe(true);
    expect(grid.moveCost[pondIdx]).toBe(MOVE_COST_NORMAL);
    expect(world.isWalkableTerrain(pondTx, pondTy)).toBe(true);
    chemistry.iceMask[pondIdx] &= ~TILE_FLAG_FROZEN_ICE;
    expect(world.refreshTileNavForChemistry(pondIdx)).toBe(true);
    expect(grid.moveCost[pondIdx]).toBe(MOVE_COST_IMPASSABLE);
    expect(world.isWalkableTerrain(pondTx, pondTy)).toBe(false);

    // 6. Bridged stream (timber_bridge / stone_stepping_ford) retains MOVE_COST_PATH (1) through freeze & thaw!
    grid.buildingAt[bridgeIdx] = 888;
    world.updateMoveCostAt(bridgeTx, bridgeTy, MOVE_COST_PATH);
    world.updateIceWalkability(bridgeTx, bridgeTy, true);
    expect(grid.moveCost[bridgeIdx]).toBe(MOVE_COST_PATH);
    expect(world.isWalkableOnLayer(bridgeTx, bridgeTy, 0)).toBe(true);
    // Simulate bridge placed while already frozen then thawing at dawn
    chemistry.iceMask[bridgeIdx] |= TILE_FLAG_FROZEN_ICE;
    world.updateIceWalkability(bridgeTx, bridgeTy, false);
    expect(grid.moveCost[bridgeIdx]).toBe(MOVE_COST_PATH);
    expect(world.isWalkableOnLayer(bridgeTx, bridgeTy, 0)).toBe(true);
  });
});
