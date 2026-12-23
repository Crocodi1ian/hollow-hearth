import { describe, expect, it } from 'vitest';
import { createInitialState } from '../src/game/config.ts';
import {
  buildStructure,
  buySeed,
  dismissDawnSummary,
  performTileTap,
  resolveDawn,
} from '../src/game/simulation.ts';
import { COLS, ROWS } from '../src/game/types.ts';

function findObstacleTile(state: ReturnType<typeof createInitialState>, type: 'wood' | 'stone' | 'bramble') {
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (state.tiles[r][c].obstacle?.type === type) {
        return { col: c, row: r };
      }
    }
  }
  throw new Error(`No obstacle of type ${type} found`);
}

describe('farming, clearing & economy', () => {
  it('chops wood logs (2 taps, 1 energy each) for +4 wood, mines stone (+3S +1E), clears bramble (+2W +1 seed)', () => {
    const state = createInitialState(101);
    const woodPos = findObstacleTile(state, 'wood');
    const stonePos = findObstacleTile(state, 'stone');
    const bramblePos = findObstacleTile(state, 'bramble');

    const startWood = state.resources.wood;
    const startStone = state.resources.stone;
    const startEmbers = state.resources.embers;
    const startPumpkinSeeds = state.seeds.pumpkin;
    const startEnergy = state.energy;

    // Chop wood: 2 taps
    expect(performTileTap(state, woodPos.col, woodPos.row).ok).toBe(true);
    expect(state.tiles[woodPos.row][woodPos.col].obstacle?.hp).toBe(1);
    expect(state.energy).toBe(startEnergy - 1);
    expect(performTileTap(state, woodPos.col, woodPos.row).ok).toBe(true);
    expect(state.tiles[woodPos.row][woodPos.col].obstacle).toBeNull();
    expect(state.resources.wood).toBe(startWood + 4);
    expect(state.energy).toBe(startEnergy - 2);

    // Mine stone: 2 taps
    expect(performTileTap(state, stonePos.col, stonePos.row).ok).toBe(true);
    expect(performTileTap(state, stonePos.col, stonePos.row).ok).toBe(true);
    expect(state.tiles[stonePos.row][stonePos.col].obstacle).toBeNull();
    expect(state.resources.stone).toBe(startStone + 3);
    expect(state.resources.embers).toBe(startEmbers + 1);
    expect(state.energy).toBe(startEnergy - 4);

    // Clear bramble: 1 tap
    expect(performTileTap(state, bramblePos.col, bramblePos.row).ok).toBe(true);
    expect(state.tiles[bramblePos.row][bramblePos.col].obstacle).toBeNull();
    expect(state.resources.wood).toBe(startWood + 6);
    expect(state.seeds.pumpkin).toBe(startPumpkinSeeds + 1);
    expect(state.energy).toBe(startEnergy - 5);
  });

  it('tills for 1 energy, while planting, watering, and harvesting cost 0 energy even at 0 energy', () => {
    const state = createInitialState(102);
    // Clear (4,1) is open clearing
    expect(state.tiles[1][4].tilled).toBe(false);
    const e0 = state.energy;

    // Till (4,1): costs 1 energy
    expect(performTileTap(state, 4, 1)).toEqual({ ok: true, reason: 'tilled' });
    expect(state.energy).toBe(e0 - 1);
    expect(state.tiles[1][4].tilled).toBe(true);

    // Drain energy to 0
    state.energy = 0;

    // Cannot till another tile at 0 energy
    expect(performTileTap(state, 4, 2).ok).toBe(false);

    // CAN plant at 0 energy
    state.selectedSeed = 'pumpkin';
    const seedsBefore = state.seeds.pumpkin;
    expect(performTileTap(state, 4, 1)).toEqual({ ok: true, reason: 'planted' });
    expect(state.seeds.pumpkin).toBe(seedsBefore - 1);
    expect(state.energy).toBe(0);

    // CAN water at 0 energy
    expect(performTileTap(state, 4, 1)).toEqual({ ok: true, reason: 'watered' });
    expect(state.tiles[1][4].crop?.watered).toBe(true);
    expect(state.energy).toBe(0);

    // Mature overnight -> CAN harvest at 0 energy
    resolveDawn(state, true);
    dismissDawnSummary(state);
    state.energy = 0;
    const embersBefore = state.resources.embers;
    expect(performTileTap(state, 4, 1)).toEqual({ ok: true, reason: 'harvested' });
    expect(state.resources.embers).toBeGreaterThanOrEqual(embersBefore + 10);
    expect(state.inventory.pumpkins).toBeGreaterThanOrEqual(1);
    expect(state.tiles[1][4].crop).toBeNull();
    expect(state.energy).toBe(0);
  });

  it('grows watered crops by +2 and dry crops by +1 at Dawn, and regrows Wisp Berry & Moonbloom to stage 1', () => {
    const state = createInitialState(103);
    state.cabin.level = 2;
    state.seeds.wispberry = 2;
    state.seeds.moonbloom = 1;

    // Plant watered wispberry at (2,6)
    state.selectedSeed = 'wispberry';
    performTileTap(state, 2, 6); // plant
    performTileTap(state, 2, 6); // water

    // Plant dry wispberry at (6,6)
    performTileTap(state, 6, 6); // plant (leave dry)

    // Plant watered moonbloom at (3,7)
    state.selectedSeed = 'moonbloom';
    performTileTap(state, 3, 7); // plant
    performTileTap(state, 3, 7); // water

    resolveDawn(state, true);
    dismissDawnSummary(state);

    // Watered crops matured to 2; dry crop grew to 1
    expect(state.tiles[6][2].crop?.growth).toBe(2);
    expect(state.tiles[6][6].crop?.growth).toBe(1);
    expect(state.tiles[7][3].crop?.growth).toBe(2);

    // Harvesting regrowing crops leaves them at growth 1
    expect(performTileTap(state, 2, 6).reason).toBe('harvested');
    expect(state.tiles[6][2].crop).toMatchObject({ type: 'wispberry', growth: 1, watered: false });
    expect(state.inventory.ghostberries).toBeGreaterThanOrEqual(1);

    expect(performTileTap(state, 3, 7).reason).toBe('harvested');
    expect(state.tiles[7][3].crop).toMatchObject({ type: 'moonbloom', growth: 1, watered: false });
    expect(state.inventory.moonblooms).toBeGreaterThanOrEqual(1);
  });

  it('grants Bone Turnip its +2 Stone and +4 watered harvest bonus embers', () => {
    const state = createInitialState(104);
    state.cabin.warmth = 50; // Cozy -> 0% double harvest chance for exact check
    state.seeds.boneturnip = 2;
    state.selectedSeed = 'boneturnip';

    // Watered bone turnip at (2,6)
    performTileTap(state, 2, 6);
    performTileTap(state, 2, 6);

    // Dry bone turnip at (6,6)
    performTileTap(state, 6, 6);

    // Night 1 -> watered turnip ready, dry turnip at stage 1
    resolveDawn(state, true);
    dismissDawnSummary(state);
    state.cabin.warmth = 50;

    const embers1 = state.resources.embers;
    const stone1 = state.resources.stone;
    expect(performTileTap(state, 2, 6).reason).toBe('harvested');
    expect(state.resources.embers - embers1).toBe(26); // 22 + 4 watered bonus
    expect(state.resources.stone - stone1).toBe(2);

    // Night 2 -> dry turnip matures without ever being watered
    resolveDawn(state, true);
    dismissDawnSummary(state);
    state.cabin.warmth = 50;

    const embers2 = state.resources.embers;
    const stone2 = state.resources.stone;
    expect(performTileTap(state, 6, 6).reason).toBe('harvested');
    expect(state.resources.embers - embers2).toBe(22); // base 22, no watered bonus
    expect(state.resources.stone - stone2).toBe(2);
  });

  it('auto-waters nearby crops at Dawn when a Scarecrow is placed within 2.1 tiles', () => {
    const state = createInitialState(105);
    state.inventory.pumpkins = 1;
    state.resources.wood = 20;
    state.resources.embers = 20;

    // Clear (4,8) is open trail — place scarecrow at (2,7) after clearing any obstacle
    state.tiles[7][2].obstacle = null;
    expect(buildStructure(state, 2, 7, 'scarecrow').ok).toBe(true);

    // Plant dry pumpkin at (2,6) (dist 1.0) and dry pumpkin at (6,6) (dist > 4.0)
    state.selectedSeed = 'pumpkin';
    performTileTap(state, 2, 6);
    performTileTap(state, 6, 6);

    resolveDawn(state, true);
    dismissDawnSummary(state);

    // Nearby crop was auto-watered for next morning; far crop stayed dry
    expect(state.tiles[6][2].crop?.watered).toBe(true);
    expect(state.tiles[6][6].crop?.watered).toBe(false);
  });

  it('enforces seed purchase cost and Cabin Tier 2 gate for Moonbloom', () => {
    const state = createInitialState(106);
    state.resources.embers = 30;

    expect(buySeed(state, 'moonbloom').ok).toBe(false);
    expect(buySeed(state, 'pumpkin').ok).toBe(true);
    expect(state.resources.embers).toBe(25);
    expect(state.seeds.pumpkin).toBe(6);

    state.cabin.level = 2;
    expect(buySeed(state, 'moonbloom').ok).toBe(true);
    expect(state.resources.embers).toBe(7);
    expect(state.seeds.moonbloom).toBe(1);

    // Cannot buy with insufficient embers
    expect(buySeed(state, 'boneturnip').ok).toBe(false);
    expect(state.resources.embers).toBe(7);
  });

  it('provides safety-net starter wood/seed on broke defeat and regrows obstacles when scarce', () => {
    const state = createInitialState(107);
    // Wipe all obstacles, seeds, crops, and resources
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        state.tiles[r][c].obstacle = null;
        state.tiles[r][c].crop = null;
      }
    }
    state.resources = { wood: 0, stone: 0, embers: 0 };
    state.seeds = { pumpkin: 0, wispberry: 0, boneturnip: 0, moonbloom: 0 };

    const summary = resolveDawn(state, false);
    expect(summary.survived).toBe(false);
    expect(state.resources.wood).toBeGreaterThanOrEqual(6);
    expect(state.seeds.pumpkin).toBeGreaterThanOrEqual(1);
    expect(state.cabin.hp).toBe(Math.ceil(state.cabin.maxHp * 0.5));

    dismissDawnSummary(state);
    let obstacleCount = 0;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (state.tiles[r][c].obstacle) obstacleCount++;
      }
    }
    expect(obstacleCount).toBeGreaterThanOrEqual(1);
  });
});
