import { describe, expect, it } from 'vitest';
import {
  createInitialState,
  getNightModifier,
  getWaveForNight,
  LANDMARK_DEFS,
  STARTER_GROWING_PUMPKIN_COORD,
  STARTER_LOG_COORD,
  STARTER_RIPE_PUMPKIN_COORD,
} from '../src/game/config.ts';
import {
  computeFlowField,
  getCachedFlowField,
  getNextMoveStep,
  getNextMoveVector,
  traceFlowPath,
  wouldBlockAnyGate,
} from '../src/game/pathfinding.ts';
import { buildStructure, salvageStructure } from '../src/game/simulation.ts';
import {
  CABIN_TILES,
  COLS,
  FOREST_GATES,
  PORCH_PATH_TILES,
  ROWS,
  STARTER_TORCH_COORD,
} from '../src/game/types.ts';

describe('19x15 valley map, landmarks & binary-heap cached pathfinding', () => {
  it('initializes 19x15 valley with cabin, 4 gates, organic corners, 6 tilled plots, 1 ripe + 1 growing pumpkin, starter torch, 4 landmarks, and 54 obstacles', () => {
    const state = createInitialState(1337);
    expect(state.tiles.length).toBe(ROWS);
    expect(state.tiles[0].length).toBe(COLS);
    expect(COLS).toBe(19);
    expect(ROWS).toBe(15);

    // Cabin tiles
    for (const { col, row } of CABIN_TILES) {
      expect(state.tiles[row][col].kind).toBe('cabin');
      expect(state.tiles[row][col].biome).toBe('homestead');
    }

    // Forest gates
    for (const { col, row } of FOREST_GATES) {
      expect(state.tiles[row][col].kind).toBe('gate');
      expect(state.tiles[row][col].biome).toBe('forest_edge');
    }

    // Organic pine corners
    for (const [col, row] of [
      [1, 1],
      [17, 1],
      [1, 13],
      [17, 13],
    ]) {
      expect(state.tiles[row][col].kind).toBe('forest');
    }

    // Porch walkway
    for (const { col, row } of PORCH_PATH_TILES) {
      expect(state.tiles[row][col].kind).toBe('porch_path');
    }

    // Pre-built starter torch at (7, 7)
    expect(state.tiles[STARTER_TORCH_COORD.row][STARTER_TORCH_COORD.col].structure?.type).toBe(
      'torch',
    );

    // Garden plots & starter pumpkins (1 ripe at (8,8), 1 growing watered at (10,8))
    const tilledCoords = [
      [7, 8],
      [8, 8],
      [10, 8],
      [11, 8],
      [8, 9],
      [10, 9],
    ];
    for (const [col, row] of tilledCoords) {
      expect(state.tiles[row][col].tilled).toBe(true);
    }
    expect(
      state.tiles[STARTER_RIPE_PUMPKIN_COORD.row][STARTER_RIPE_PUMPKIN_COORD.col].crop,
    ).toMatchObject({ type: 'pumpkin', growth: 2, maxGrowth: 2 });
    expect(
      state.tiles[STARTER_GROWING_PUMPKIN_COORD.row][STARTER_GROWING_PUMPKIN_COORD.col].crop,
    ).toMatchObject({ type: 'pumpkin', growth: 1, watered: true });

    // Guaranteed starter Fallen Log at (12, 8)
    expect(state.tiles[STARTER_LOG_COORD.row][STARTER_LOG_COORD.col].obstacle?.type).toBe('wood');

    // All 4 dormant quadrant landmarks
    for (const def of Object.values(LANDMARK_DEFS)) {
      const tile = state.tiles[def.row][def.col];
      expect(tile.landmark).toMatchObject({ type: def.type, restored: false, usedToday: false });
    }

    // Fertile glade southern tiles exist
    let fertileCount = 0;
    let obstacleCount = 0;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (state.tiles[r][c].biome === 'fertile_glade') fertileCount++;
        if (state.tiles[r][c].obstacle) obstacleCount++;
      }
    }
    expect(fertileCount).toBeGreaterThanOrEqual(16);
    expect(obstacleCount).toBe(54);

    // Starting resources & energy match Rev 2.0 spec
    expect(state.resources).toEqual({ wood: 22, stone: 10, embers: 30 });
    expect(state.energy).toBe(16);
    expect(state.maxEnergy).toBe(16);
    expect(state.cabin.warmth).toBe(75);
    expect(state.seeds).toEqual({ pumpkin: 5, wispberry: 2, boneturnip: 0, moonbloom: 0 });
  });

  it('has open direct paths with zero obstacles from all 4 forest gates to the cabin', () => {
    const state = createInitialState(42);
    const field = computeFlowField(state);

    for (const gate of FOREST_GATES) {
      expect(Number.isFinite(field.dist[gate.row][gate.col])).toBe(true);
      expect(field.dist[gate.row][gate.col]).toBeLessThanOrEqual(10);

      const path = traceFlowPath(field, gate.col, gate.row);
      expect(path.length).toBeGreaterThanOrEqual(6);
      const last = path[path.length - 1];
      expect(state.tiles[Math.floor(last.y)][Math.floor(last.x)].kind).toBe('cabin');
    }

    // Direct trail tiles must have no obstacles
    const directTrails = [
      [9, 1], [9, 2], [9, 3], [9, 4], [9, 5], // North
      [1, 7], [2, 7], [3, 7], [4, 7], [5, 7], [6, 7], [6, 6], [7, 6], // West around starter torch
      [11, 7], [12, 7], [13, 7], [14, 7], [15, 7], [16, 7], [17, 7], // East
      [9, 10], [9, 11], [9, 12], [9, 13], // South
    ];
    for (const [col, row] of directTrails) {
      expect(state.tiles[row][col].obstacle).toBeNull();
    }
  });

  it('routes ground monsters around a partial fence barricade toward open corridors', () => {
    const state = createInitialState(7);
    for (let r = 1; r < ROWS - 1; r++) {
      for (let c = 1; c < COLS - 1; c++) {
        state.tiles[r][c].obstacle = null;
      }
    }

    // Place a fence right in front of the North cabin approach at (9, 5)
    state.tiles[5][9].structure = {
      id: 901,
      type: 'fence',
      level: 1,
      hp: 75,
      maxHp: 75,
      cooldown: 0,
      lastAngle: 0,
      pulseTimer: 0,
      targeting: 'closest',
    };

    const field = computeFlowField(state);
    // Standing at (9, 4), going directly south through fence costs 7; side-stepping costs 3
    const step = getNextMoveStep(field, 9.5, 4.5);
    expect(step.targetRow).toBe(4);
    expect([8, 10]).toContain(step.targetCol);
  });

  it('still produces a finite path through the nearest fence when all 4 lanes are walled off with fences', () => {
    const state = createInitialState(99);
    // Surround the entire cabin ring [7..11] x [5..8] with fences
    const ringCoords: Array<[number, number]> = [
      [7, 5], [8, 5], [9, 5], [10, 5], [11, 5],
      [7, 6], [11, 6],
      [7, 7], [11, 7],
      [7, 8], [8, 8], [9, 8], [10, 8], [11, 8],
    ];
    let id = 1000;
    for (const [col, row] of ringCoords) {
      state.tiles[row][col].obstacle = null;
      state.tiles[row][col].crop = null;
      state.tiles[row][col].structure = {
        id: id++,
        type: 'fence',
        level: 1,
        hp: 75,
        maxHp: 75,
        cooldown: 0,
        lastAngle: 0,
        pulseTimer: 0,
        targeting: 'closest',
      };
    }

    const field = computeFlowField(state);
    for (const gate of FOREST_GATES) {
      expect(Number.isFinite(field.dist[gate.row][gate.col])).toBe(true);
      const step = getNextMoveStep(field, gate.col + 0.5, gate.row + 0.5);
      expect(Number.isFinite(step.dx)).toBe(true);
      expect(Number.isFinite(step.dy)).toBe(true);
      expect(Math.hypot(step.dx, step.dy)).toBeGreaterThan(0.9);
    }

    // Standing right outside North fence at (9.5, 4.5), monster walks straight into fence (9,5)
    const step = getNextMoveStep(field, 9.5, 4.5);
    expect(step.targetCol).toBe(9);
    expect(step.targetRow).toBe(5);
  });

  it('detects when placing an impassable tower would completely seal off a forest gate', () => {
    const state = createInitialState(11);
    // North gate (9, 0) connects exclusively via (9, 1)
    expect(wouldBlockAnyGate(state, 9, 1)).toBe(true);
    // Placing beside it at (8, 1) does not block any gate
    expect(wouldBlockAnyGate(state, 8, 1)).toBe(false);
  });

  it('never produces NaN vectors anywhere on the board including cabin center, landmarks, and corners', () => {
    const state = createInitialState(2026);
    const field = computeFlowField(state);

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const vec = getNextMoveVector(field, c + 0.5, r + 0.5);
        expect(Number.isNaN(vec.dx)).toBe(false);
        expect(Number.isNaN(vec.dy)).toBe(false);
      }
    }
  });

  it('caches flow field across unchanged ticks, invalidates on build/salvage, and executes 100 computes quickly', () => {
    const state = createInitialState(2027);
    state.resources = { wood: 100, stone: 100, embers: 100 };

    const f1 = getCachedFlowField(state);
    const f2 = getCachedFlowField(state);
    expect(f1).toBe(f2); // exact reference cache hit

    const prevGridVersion = state.gridVersion;
    expect(buildStructure(state, 8, 5, 'candle').ok).toBe(true);
    expect(state.gridVersion).toBe(prevGridVersion + 1);

    const f3 = getCachedFlowField(state);
    expect(f3).not.toBe(f1);
    expect(f3.dist[5][8]).toBe(Infinity);

    expect(salvageStructure(state, 8, 5).ok).toBe(true);
    const f4 = getCachedFlowField(state);
    expect(f4).not.toBe(f3);
    expect(Number.isFinite(f4.dist[5][8])).toBe(true);

    // Warm up JIT, then verify 100 full 19x15 flow field computations stay fast even on shared CI runners (< 1.2ms/call)
    for (let i = 0; i < 10; i++) {
      computeFlowField(state);
    }
    const t0 = performance.now();
    for (let i = 0; i < 100; i++) {
      computeFlowField(state);
    }
    const elapsedMs = performance.now() - t0;
    expect(elapsedMs).toBeLessThan(120);
  });

  it('generates progressive multi-lane waves for Nights 1 through 17 with North-only Night 1 and Endless Moon modifiers', () => {
    const w1 = getWaveForNight(1);
    const w2 = getWaveForNight(2);
    const w3 = getWaveForNight(3);
    const w7 = getWaveForNight(7);
    const w12 = getWaveForNight(12);

    // Night 1: North gate (0) only, 5 imps
    expect(w1.length).toBe(5);
    expect(w1.every((e) => e.type === 'imp' && e.gateIndex === 0)).toBe(true);

    // Night 2: North + East only, introduces Bats
    expect(new Set(w2.map((e) => e.gateIndex))).toEqual(new Set([0, 2]));
    expect(w2.some((e) => e.type === 'bat')).toBe(true);

    // Night 3: North + West + South, introduces Mimics
    expect(new Set(w3.map((e) => e.gateIndex))).toEqual(new Set([0, 1, 3]));
    expect(w3.some((e) => e.type === 'mimic')).toBe(true);

    // Nights 7 and 12 include Stag Boss
    expect(w7.some((e) => e.type === 'stag_boss')).toBe(true);
    expect(w12.some((e) => e.type === 'stag_boss')).toBe(true);
    expect(w12.length).toBeGreaterThan(w7.length);

    // Endless Moon modifiers
    expect(getNightModifier(7)).toBe('none');
    expect(getNightModifier(10)).toBe('harvest_moon');
    expect(getNightModifier(12)).toBe('blood_moon');
    expect(getNightModifier(13)).toBe('harvest_moon');
  });
});
