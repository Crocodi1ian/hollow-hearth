import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '../src/content/index.ts';
import { PATH_E, PATH_W, WALL_E, WALL_N, WALL_S, WALL_W } from '../src/world/autotile.ts';
import { FLOW_INF } from '../src/world/flowField.ts';
import {
  DIRTY_TERRAIN,
  MOVE_COST_BUILDING_BREACH,
  MOVE_COST_PATH,
  MOVE_COST_ROUGH,
  MOVE_COST_WALL_BREACH,
  TerrainId,
  TILE_FLAG_PATH,
  TILE_FLAG_RECLAIMED_EVER,
} from '../src/world/types.ts';
import { createProceduralWorld } from '../src/world/worldState.ts';

describe('Rev 3.0 Flow Field, Time-Sliced A*, Reservations & Dual Fog Field', () => {
  it('rebuilds a 96x96 Dial FlowField in <= 1.2ms avg and never soft-locks enclosed walled towns', () => {
    const world = createProceduralWorld(
      { seed: 'FLOW-PERF-96', width: 96, height: 96, generatorVersion: 3 },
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
    for (let i = 0; i < 5; i++) {
      world.rebuildFlowField(goals);
    }

    const runs = 25;
    const t0 = performance.now();
    for (let i = 0; i < runs; i++) {
      world.rebuildFlowField(goals);
    }
    const avgMs = (performance.now() - t0) / runs;
    console.info(`[flowField bench] 96x96 rebuild avg=${avgMs.toFixed(3)}ms (${runs} runs)`);
    const isCi = Boolean(
      (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.CI,
    );
    const flowBudgetMs = isCi ? 4.0 : 1.2;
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

    const sampleEnclosed = world.sampleFlow(cx + 5.5, cy + 0.5);
    expect(sampleEnclosed.dist).toBeLessThan(FLOW_INF);
    expect(sampleEnclosed.vx).toBeLessThan(-0.5); // Steers west toward the wall to breach

    // Open a cobble_path gate (cost 1) on the east wall + place a walkable bramble_snare (cost 3)
    world.updateMoveCostAt(cx + 3, cy, MOVE_COST_PATH);
    world.setTileFlag(cx + 3, cy, TILE_FLAG_PATH, true);
    world.setTileFlag(cx + 4, cy, TILE_FLAG_PATH, true);
    world.updateMoveCostAt(cx + 4, cy, MOVE_COST_PATH);
    world.updateMoveCostAt(cx + 2, cy, MOVE_COST_ROUGH); // bramble_snare walkable trap

    // Verify low nibble path neighbor mask
    const gateMask = grid.pathWallMask[world.tileIndex(cx + 3, cy)];
    expect((gateMask & PATH_E) !== 0).toBe(true);
    expect((grid.pathWallMask[world.tileIndex(cx + 4, cy)] & PATH_W) !== 0).toBe(true);

    world.rebuildFlowField([{ idx: world.tileIndex(cx, cy), seedCost: 0 }]);
    const distThroughGate = world.flowField.integration[outsideIdx];
    expect(distThroughGate).toBeLessThan(outsideDist - 10);

    // Enemies standing near wall offset (cx + 4, cy + 2) funnel north toward the open gate instead of breaching wall!
    const funnelSample = world.sampleFlow(cx + 4.5, cy + 2.5);
    expect(funnelSample.vy).toBeLessThan(0);
  });

  it('enforces TimeSlicedAStar node budget, pending-request dedup, LRU cache hits, and navVersion invalidation', () => {
    const world = createProceduralWorld(
      { seed: 'ASTAR-TEST-80', width: 80, height: 80, generatorVersion: 3 },
      DEFAULT_CONTENT,
    );
    const { grid, cabinAnchor } = world;
    const cx = cabinAnchor.tx + 1;
    const cy = cabinAnchor.ty + 1;

    // Reclaim a wide corridor so we can test a multi-tile route within safe territory
    world.stampWardField([{ x: cx + 0.5, y: cy + 0.5, radius: 30, power: 1.8 }]);
    for (let i = 0; i < 12; i++) {
      world.erodeIslandMiasma(0.25);
    }

    // Find a reachable safe walkable goal ~16 tiles away
    let goalTx = cx;
    let goalTy = cy;
    for (let r = 18; r >= 8; r--) {
      if (
        world.isWalkableTerrain(cx + r, cy) &&
        grid.islandMiasma[world.tileIndex(cx + r, cy)] < 0.35
      ) {
        goalTx = cx + r;
        goalTy = cy;
        break;
      }
    }
    expect(goalTx).toBeGreaterThan(cx + 6);

    // Lay a cobble path along the route and verify villagers prefer it
    for (let x = cx; x <= goalTx; x++) {
      world.setTileFlag(x, cy, TILE_FLAG_PATH, true);
      world.updateMoveCostAt(x, cy, MOVE_COST_PATH);
    }
    // Add a briar_wall gate along the path -> villagers still walk straight through (cost 1)
    world.updateMoveCostAt(cx + 4, cy, MOVE_COST_WALL_BREACH);

    // Request identical path twice BEFORE stepping -> duplicate pending-request guard (#10)
    const h1 = world.requestPath(cx, cy, goalTx, goalTy);
    const h2 = world.requestPath(cx, cy, goalTx, goalTy);
    expect(h1.status).toBe('pending');
    expect(h1.id).toBe(h2.id);
    expect(world.astar.getCacheStats().pendingCount).toBe(1);
    expect(world.astar.getCacheStats().dedupHits).toBe(1);

    // Enforce tiny per-tick slice budget (<= 5 nodes/tick) -> takes multiple ticks without exceeding cap
    let ticks = 0;
    while (h1.status === 'pending' && ticks < 200) {
      const expanded = world.astar.stepBudget(grid, 5);
      expect(expanded).toBeLessThanOrEqual(5);
      ticks++;
    }
    expect(ticks).toBeGreaterThan(1);
    expect(h1.status).toBe('ready');
    expect(h2.status).toBe('ready');
    expect(h1.waypoints.length).toBeGreaterThan(0);
    expect(h1.waypoints[h1.waypoints.length - 1]).toEqual({ tx: goalTx, ty: goalTy });

    // Repeat same route 10 times -> 100% instant LRU cache hits
    const hitsBefore = world.astar.getCacheStats().hits;
    for (let i = 0; i < 10; i++) {
      const cached = world.requestPath(cx, cy, goalTx, goalTy);
      expect(cached.status).toBe('ready');
      expect(cached.waypoints[cached.waypoints.length - 1]).toEqual({ tx: goalTx, ty: goalTy });
    }
    const statsAfter = world.astar.getCacheStats();
    expect(statsAfter.hits - hitsBefore).toBe(10);
    expect(statsAfter.hits / (statsAfter.hits + statsAfter.misses)).toBeGreaterThanOrEqual(0.8);

    // Mutating navigation invalidates LRU via navVersion bump
    const navBefore = grid.navVersion;
    world.updateMoveCostAt(cx + 2, cy, MOVE_COST_BUILDING_BREACH);
    grid.buildingAt[world.tileIndex(cx + 2, cy)] = 999;
    expect(grid.navVersion).toBeGreaterThan(navBefore);

    const hInvalidated = world.requestPath(cx, cy, goalTx, goalTy);
    expect(hInvalidated.status).toBe('pending');
    world.stepPathfindingBudget(250);
    expect(hInvalidated.status).toBe('ready');
    // Route must detour around the solid building at (cx + 2, cy)
    expect(hInvalidated.waypoints.some((w) => w.tx === cx + 2 && w.ty === cy)).toBe(false);

    // Multi-tile 3x3 cabin exit: villager starting at center of cabin exits cleanly
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const bIdx = world.tileIndex(cx + dx, cy + dy);
        grid.buildingAt[bIdx] = 1;
        grid.moveCost[bIdx] = MOVE_COST_BUILDING_BREACH;
      }
    }
    const hExitCabin = world.requestPath(cx, cy, cx + 6, cy);
    world.stepPathfindingBudget(250);
    expect(hExitCabin.status).toBe('ready');
    expect(hExitCabin.waypoints[hExitCabin.waypoints.length - 1]).toEqual({ tx: cx + 6, ty: cy });

    // LRU 256-entry eviction cap holds under 280 distinct routes
    for (let dx = -5; dx <= 5; dx++) {
      for (let dy = -5; dy <= 5; dy++) {
        for (let t = 0; t < 3; t++) {
          const sx = cx + 6 + (t % 2);
          const sy = cy + t;
          const gx = cx + dx;
          const gy = cy + dy;
          if (sx === gx && sy === gy) continue;
          const h = world.requestPath(sx, sy, gx, gy);
          if (h.status === 'pending') {
            world.stepPathfindingBudget(250);
          }
        }
      }
    }
    expect(world.astar.getCacheStats().size).toBeLessThanOrEqual(256);

    // Chunk border dirty propagation marks both adjacent chunks on 16-tile boundary
    grid.chunkDirty.fill(0);
    world.markChunkDirty(16, 10, DIRTY_TERRAIN);
    expect((grid.chunkDirty[0 * grid.chunksX + 1] & DIRTY_TERRAIN) !== 0).toBe(true);
    expect((grid.chunkDirty[0 * grid.chunksX + 0] & DIRTY_TERRAIN) !== 0).toBe(true);
  });

  it('enforces ReservationManager exclusivity, owner renewal, releaseAllFor, and TTL expiry', () => {
    const world = createProceduralWorld(
      { seed: 'RES-TEST-64', width: 64, height: 64, generatorVersion: 3 },
      DEFAULT_CONTENT,
    );

    const treeKey = 1234;
    expect(world.reserveTarget(treeKey, 10, 5)).toBe(true);
    // Different villager blocked
    expect(world.reserveTarget(treeKey, 20, 5)).toBe(false);
    // Same villager can renew TTL
    expect(world.reserveTarget(treeKey, 10, 6)).toBe(true);

    // Non-owner cannot release
    world.releaseReservation(treeKey, 20);
    expect(world.reserveTarget(treeKey, 20, 5)).toBe(false);

    // Advance 5 ticks -> still active (expires at tick 6)
    for (let t = 0; t < 5; t++) world.tickReservations();
    expect(world.reserveTarget(treeKey, 20, 5)).toBe(false);

    // 6th tick expires reservation -> villager 20 claims it cleanly
    world.tickReservations();
    expect(world.reserveTarget(treeKey, 20, 10)).toBe(true);
    expect(world.reserveTarget(5678, 20, 10)).toBe(true);
    expect(world.reservations.getActiveCount()).toBe(2);

    // releaseAllReservationsFor frees all targets held by villager 20
    world.releaseAllReservationsFor(20);
    expect(world.reservations.getActiveCount()).toBe(0);
    expect(world.reserveTarget(treeKey, 30, 5)).toBe(true);
  });

  it('enforces Layer A monotonic Miasma reclamation, daisy-chaining, and Layer B 4Hz Sea-Fog diffusion & Dawn clearance', () => {
    const world = createProceduralWorld(
      { seed: 'FOG-DUAL-80', width: 80, height: 80, generatorVersion: 3 },
      DEFAULT_CONTENT,
    );
    const { grid, cabinAnchor } = world;
    const cx = cabinAnchor.tx + 1;
    const cy = cabinAnchor.ty + 1;

    // 1. Daisy-chain check: tile 3 tiles beyond radius-11 clearing is within 3.5 chain; tile 8 tiles beyond is not
    const nearEdgeTx = cx + 13;
    const farEdgeTx = cx + 22;
    expect(grid.islandMiasma[world.tileIndex(nearEdgeTx, cy)]).toBeGreaterThan(0.5);
    expect(world.isWithinSafeHavenChain(nearEdgeTx, cy, 3.5)).toBe(true);
    expect(world.isWithinSafeHavenChain(farEdgeTx, cy, 3.5)).toBe(false);

    // 2. Stamp Beacon at (nearEdgeTx, cy) -> smooth Miasma erosion over 4Hz ticks
    const initialReclaimed = world.reclaimedLandTiles;
    world.stampWardField([
      { x: cx + 0.5, y: cy + 0.5, radius: 11, power: 1.5 },
      { x: nearEdgeTx + 0.5, y: cy + 0.5, radius: 8, power: 1.4 },
    ]);

    let totalNewlyCleared = 0;
    let prevPct = 0;
    for (let tick = 0; tick < 10; tick++) {
      const res = world.erodeIslandMiasma(0.25);
      totalNewlyCleared += res.newlyCleared;
      expect(res.reclaimedPct).toBeGreaterThanOrEqual(prevPct);
      prevPct = res.reclaimedPct;
    }
    expect(totalNewlyCleared).toBeGreaterThan(30);
    expect(world.reclaimedLandTiles).toBeGreaterThan(initialReclaimed);
    const beaconIdx = world.tileIndex(nearEdgeTx, cy);
    expect(grid.islandMiasma[beaconIdx]).toBe(0);
    expect((grid.tileFlags[beaconIdx] & TILE_FLAG_RECLAIMED_EVER) !== 0).toBe(true);

    // 3. Cozy Monotonicity Invariant: even if Beacon extinguishes AND a Dread Lantern casts negative shroud,
    //    islandMiasma NEVER increases back!
    const miasmaSnapshot = new Float32Array(grid.islandMiasma);
    world.stampWardField([
      { x: cx + 0.5, y: cy + 0.5, radius: 11, power: 1.5 },
      { x: nearEdgeTx + 0.5, y: cy + 0.5, radius: 5, power: -1.5 }, // Dread Lantern chill-shroud
    ]);
    expect(grid.wardStrength[beaconIdx]).toBe(0);
    for (let tick = 0; tick < 8; tick++) {
      world.erodeIslandMiasma(0.25);
    }
    for (let i = 0; i < grid.islandMiasma.length; i++) {
      expect(grid.islandMiasma[i]).toBeLessThanOrEqual(miasmaSnapshot[i]);
    }

    // 4. Layer B: Night 4Hz Sea-Fog diffusion rolls from ocean onto unwarded beaches while Cabin stays fog-free
    world.stampWardField([{ x: cx + 0.5, y: cy + 0.5, radius: 11, power: 1.6 }]);
    for (let tick = 0; tick < 24; tick++) {
      world.stepSeaFogDiffusion(0.25, 0.9, 0.2, 0.1, false, false);
    }

    // Ocean has high seaFog, Cabin center stays clear (0.0), coastal spawn tiles populate
    expect(grid.seaFogCurr[0]).toBeCloseTo(0.9, 3);
    expect(grid.seaFogCurr[world.tileIndex(cx, cy)]).toBe(0);

    const spawns = world.findCoastalSpawnTiles(0.45, 0.25, 32);
    expect(spawns.length).toBeGreaterThanOrEqual(8);
    for (const sIdx of spawns) {
      expect(grid.seaFogCurr[sIdx]).toBeGreaterThanOrEqual(0.45);
      expect(grid.wardStrength[sIdx]).toBeLessThanOrEqual(0.25);
      expect(grid.terrainId[sIdx]).toBeGreaterThanOrEqual(TerrainId.SHOALS_BEACH);
    }

    // 5. Dawn / Day sunlight clears all Sea-Fog smoothly back to 0
    for (let tick = 0; tick < 16; tick++) {
      world.stepSeaFogDiffusion(0.25, 0.9, 0, 0, true, false);
    }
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
});
