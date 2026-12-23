import { describe, expect, it } from 'vitest';
import { createInitialState, getWaveForNight } from '../src/game/config.ts';
import { computeFlowField, getNextMoveStep, getNextMoveVector, wouldBlockAnyGate } from '../src/game/pathfinding.ts';
import { CABIN_TILES, COLS, FOREST_GATES, ROWS } from '../src/game/types.ts';

describe('initial map & pathfinding', () => {
  it('initializes 9x11 grid with cabin, 4 gates, 6 tilled plots, 2 pumpkins, 1 torch, and 18 obstacles', () => {
    const state = createInitialState(1337);
    expect(state.tiles.length).toBe(ROWS);
    expect(state.tiles[0].length).toBe(COLS);

    // Cabin tiles
    for (const { col, row } of CABIN_TILES) {
      expect(state.tiles[row][col].kind).toBe('cabin');
    }

    // Forest gates
    for (const { col, row } of FOREST_GATES) {
      expect(state.tiles[row][col].kind).toBe('gate');
    }

    // Porch walkway
    expect(state.tiles[6][4].kind).toBe('porch_path');
    expect(state.tiles[7][4].kind).toBe('porch_path');

    // Pre-built torch
    expect(state.tiles[5][2].structure?.type).toBe('torch');

    // Garden plots & starter pumpkins
    const tilledCoords = [
      [2, 6],
      [3, 6],
      [5, 6],
      [6, 6],
      [3, 7],
      [5, 7],
    ];
    for (const [col, row] of tilledCoords) {
      expect(state.tiles[row][col].tilled).toBe(true);
    }
    expect(state.tiles[6][3].crop).toMatchObject({ type: 'pumpkin', growth: 1, watered: true });
    expect(state.tiles[6][5].crop).toMatchObject({ type: 'pumpkin', growth: 1, watered: true });

    // Count obstacles
    let obstacleCount = 0;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (state.tiles[r][c].obstacle) obstacleCount++;
      }
    }
    expect(obstacleCount).toBe(18);

    // Starting resources match spec
    expect(state.resources).toEqual({ wood: 18, stone: 10, embers: 30 });
    expect(state.energy).toBe(12);
    expect(state.maxEnergy).toBe(12);
    expect(state.cabin.warmth).toBe(75);
    expect(state.seeds).toEqual({ pumpkin: 5, wispberry: 2, boneturnip: 0, moonbloom: 0 });
  });

  it('has open direct paths with zero obstacles from all 4 forest gates to the cabin', () => {
    const state = createInitialState(42);
    const field = computeFlowField(state);

    for (const gate of FOREST_GATES) {
      expect(Number.isFinite(field.dist[gate.row][gate.col])).toBe(true);
      expect(field.dist[gate.row][gate.col]).toBeLessThanOrEqual(8);
    }

    // Direct trail tiles must have no obstacles
    const directTrails = [
      [4, 1], [4, 2], [4, 3], // North
      [1, 5], [1, 4], [2, 4], // West around starter torch
      [7, 5], [6, 5], // East
      [4, 9], [4, 8], // South into porch
    ];
    for (const [col, row] of directTrails) {
      expect(state.tiles[row][col].obstacle).toBeNull();
    }
  });

  it('routes ground monsters around a partial fence barricade toward open corridors', () => {
    const state = createInitialState(7);
    // Clear interior obstacles for deterministic test
    for (let r = 1; r < ROWS - 1; r++) {
      for (let c = 1; c < COLS - 1; c++) {
        state.tiles[r][c].obstacle = null;
      }
    }

    // Place a fence right in front of the North cabin approach at (4, 3)
    state.tiles[3][4].structure = {
      id: 901,
      type: 'fence',
      level: 1,
      hp: 75,
      maxHp: 75,
      cooldown: 0,
      lastAngle: 0,
      pulseTimer: 0,
    };

    const field = computeFlowField(state);
    // Standing at (4, 2), going directly south through fence costs 7; going side-step to (3,2)->(3,3)->(3,4) costs 3
    const step = getNextMoveStep(field, 4.5, 2.5);
    expect(step.targetRow).toBe(2);
    expect([3, 5]).toContain(step.targetCol);
  });

  it('still produces a finite path through the nearest fence when all 4 lanes are walled off with fences', () => {
    const state = createInitialState(99);
    // Surround the entire cabin ring with fences
    const ringCoords: Array<[number, number]> = [
      [2, 3], [3, 3], [4, 3], [5, 3], [6, 3],
      [2, 4], [6, 4],
      [2, 5], [6, 5],
      [2, 6], [3, 6], [4, 6], [5, 6], [6, 6],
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

    // Standing right outside North fence at (4.5, 2.5), monster walks straight into fence (4,3)
    const step = getNextMoveStep(field, 4.5, 2.5);
    expect(step.targetCol).toBe(4);
    expect(step.targetRow).toBe(3);
  });

  it('detects when placing an impassable tower would completely seal off a forest gate', () => {
    const state = createInitialState(11);
    // Place impassable towers around North gate (4,0): only (4,1) connects it to interior!
    expect(wouldBlockAnyGate(state, 4, 1)).toBe(true);
    // Placing beside it at (3,1) does not block any gate
    expect(wouldBlockAnyGate(state, 3, 1)).toBe(false);
  });

  it('never produces NaN vectors anywhere on the board including cabin center and corners', () => {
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

  it('generates escalating waves for Nights 1 through 12 including Stag Boss on Nights 7 and 12', () => {
    const w1 = getWaveForNight(1);
    const w7 = getWaveForNight(7);
    const w12 = getWaveForNight(12);

    expect(w1.length).toBeGreaterThanOrEqual(5);
    expect(w1.every((e) => e.type === 'imp')).toBe(true);

    expect(w7.some((e) => e.type === 'stag_boss')).toBe(true);
    expect(w12.some((e) => e.type === 'stag_boss')).toBe(true);
    expect(w12.length).toBeGreaterThan(w7.length);
  });
});
