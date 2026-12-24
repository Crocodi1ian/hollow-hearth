import { describe, expect, it } from 'vitest';
import {
  createInitialState,
  FERTILE_GLADE_BONUS_EMBERS,
  STARTER_RIPE_PUMPKIN_COORD,
} from '../src/game/config.ts';
import {
  buildStructure,
  buySeed,
  dismissDawnSummary,
  performTileTap,
  resolveDawn,
} from '../src/game/simulation.ts';
import { COLS, ROWS } from '../src/game/types.ts';

function findObstacleTile(
  state: ReturnType<typeof createInitialState>,
  type: 'wood' | 'stone' | 'bramble',
) {
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (state.tiles[r][c].obstacle?.type === type) {
        return { col: c, row: r };
      }
    }
  }
  throw new Error(`No obstacle of type ${type} found`);
}

describe('farming, clearing, fertile glade & economy', () => {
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

  it('allows immediate Day 1 harvest of the ripe starter Cinder Pumpkin for instant embers and pumpkin', () => {
    const state = createInitialState(100);
    state.cabin.warmth = 50; // Cozy -> deterministic 1x harvest
    const embers0 = state.resources.embers;
    const res = performTileTap(state, STARTER_RIPE_PUMPKIN_COORD.col, STARTER_RIPE_PUMPKIN_COORD.row);
    expect(res).toEqual({ ok: true, reason: 'harvested' });
    expect(state.resources.embers).toBe(embers0 + 10);
    expect(state.inventory.pumpkins).toBe(1);
    expect(state.tiles[STARTER_RIPE_PUMPKIN_COORD.row][STARTER_RIPE_PUMPKIN_COORD.col].crop).toBeNull();
  });

  it('tills for 1 energy, while planting, watering, and harvesting cost 0 energy even at 0 energy', () => {
    const state = createInitialState(102);
    // Clear (9, 1) is open North trail clearing
    expect(state.tiles[1][9].tilled).toBe(false);
    const e0 = state.energy;

    // Till (9, 1): costs 1 energy
    expect(performTileTap(state, 9, 1)).toEqual({ ok: true, reason: 'tilled' });
    expect(state.energy).toBe(e0 - 1);
    expect(state.tiles[1][9].tilled).toBe(true);

    // Drain energy to 0
    state.energy = 0;

    // Cannot till another tile at 0 energy
    expect(performTileTap(state, 9, 2)).toEqual({ ok: false, reason: 'no_energy' });

    // CAN plant at 0 energy
    state.selectedSeed = 'pumpkin';
    const seedsBefore = state.seeds.pumpkin;
    expect(performTileTap(state, 9, 1)).toEqual({ ok: true, reason: 'planted' });
    expect(state.seeds.pumpkin).toBe(seedsBefore - 1);
    expect(state.energy).toBe(0);

    // CAN water at 0 energy
    expect(performTileTap(state, 9, 1)).toEqual({ ok: true, reason: 'watered' });
    expect(state.tiles[1][9].crop?.watered).toBe(true);
    expect(state.energy).toBe(0);

    // Mature overnight -> CAN harvest at 0 energy
    resolveDawn(state, true);
    dismissDawnSummary(state);
    state.energy = 0;
    const embersBefore = state.resources.embers;
    expect(performTileTap(state, 9, 1)).toEqual({ ok: true, reason: 'harvested' });
    expect(state.resources.embers).toBeGreaterThanOrEqual(embersBefore + 10);
    expect(state.inventory.pumpkins).toBeGreaterThanOrEqual(1);
    expect(state.tiles[1][9].crop).toBeNull();
    expect(state.energy).toBe(0);
  });

  it('auto-switches selectedSeed to another owned seed when planting the last seed of a crop', () => {
    const state = createInitialState(108);
    state.seeds = { pumpkin: 1, wispberry: 2, boneturnip: 0, moonbloom: 0 };
    state.selectedSeed = 'pumpkin';

    // Plant last pumpkin on empty starter tilled tile (7, 8)
    expect(performTileTap(state, 7, 8)).toEqual({ ok: true, reason: 'planted' });
    expect(state.seeds.pumpkin).toBe(0);
    expect(state.selectedSeed).toBe('wispberry');
  });

  it('grows watered crops by +2 and dry crops by +1 at Dawn, and regrows Wisp Berry & Moonbloom to stage 1', () => {
    const state = createInitialState(103);
    state.cabin.level = 2;
    state.seeds.wispberry = 2;
    state.seeds.moonbloom = 1;

    // Plant watered wispberry at (7, 8)
    state.selectedSeed = 'wispberry';
    performTileTap(state, 7, 8); // plant
    performTileTap(state, 7, 8); // water

    // Plant dry wispberry at (11, 8)
    performTileTap(state, 11, 8); // plant (leave dry)

    // Plant watered moonbloom at (8, 9)
    state.selectedSeed = 'moonbloom';
    performTileTap(state, 8, 9); // plant
    performTileTap(state, 8, 9); // water

    resolveDawn(state, true);
    dismissDawnSummary(state);

    // Watered crops matured to 2; dry crop grew to 1
    expect(state.tiles[8][7].crop?.growth).toBe(2);
    expect(state.tiles[8][11].crop?.growth).toBe(1);
    expect(state.tiles[9][8].crop?.growth).toBe(2);

    // Harvesting regrowing crops leaves them at growth 1
    expect(performTileTap(state, 7, 8).reason).toBe('harvested');
    expect(state.tiles[8][7].crop).toMatchObject({ type: 'wispberry', growth: 1, watered: false });
    expect(state.inventory.ghostberries).toBeGreaterThanOrEqual(1);

    expect(performTileTap(state, 8, 9).reason).toBe('harvested');
    expect(state.tiles[9][8].crop).toMatchObject({ type: 'moonbloom', growth: 1, watered: false });
    expect(state.inventory.moonblooms).toBeGreaterThanOrEqual(1);
  });

  it('grants Bone Turnip its +2 Stone and +4 watered harvest bonus embers, plus Fertile Glade bonus embers & 2x chance', () => {
    const state = createInitialState(104);
    state.cabin.warmth = 50; // Cozy -> 0% base double harvest chance
    state.seeds.boneturnip = 2;
    state.selectedSeed = 'boneturnip';

    // Watered bone turnip on regular homestead tile (7, 8)
    performTileTap(state, 7, 8);
    performTileTap(state, 7, 8);

    // Dry bone turnip on regular homestead tile (11, 8)
    performTileTap(state, 11, 8);

    resolveDawn(state, true);
    dismissDawnSummary(state);
    state.cabin.warmth = 50;

    const embers1 = state.resources.embers;
    const stone1 = state.resources.stone;
    expect(performTileTap(state, 7, 8).reason).toBe('harvested');
    expect(state.resources.embers - embers1).toBe(26); // 22 + 4 watered bonus
    expect(state.resources.stone - stone1).toBe(2);

    resolveDawn(state, true);
    dismissDawnSummary(state);
    state.cabin.warmth = 50;

    const embers2 = state.resources.embers;
    const stone2 = state.resources.stone;
    expect(performTileTap(state, 11, 8).reason).toBe('harvested');
    expect(state.resources.embers - embers2).toBe(22); // base 22
    expect(state.resources.stone - stone2).toBe(2);

    // Fertile Glade harvest test at (6, 10)
    const fertileTile = state.tiles[10][6];
    expect(fertileTile.biome).toBe('fertile_glade');
    fertileTile.obstacle = null;
    fertileTile.tilled = true;
    let sawDouble = false;
    for (let i = 0; i < 30; i++) {
      fertileTile.crop = {
        type: 'pumpkin',
        growth: 2,
        maxGrowth: 2,
        watered: true,
        wateredBonus: true,
      };
      const before = state.resources.embers;
      expect(performTileTap(state, 6, 10).reason).toBe('harvested');
      const delta = state.resources.embers - before;
      // Base 10 + 2 fertile bonus = 12 (or 24 on 2x)
      expect([10 + FERTILE_GLADE_BONUS_EMBERS, (10 + FERTILE_GLADE_BONUS_EMBERS) * 2]).toContain(
        delta,
      );
      if (delta === (10 + FERTILE_GLADE_BONUS_EMBERS) * 2) sawDouble = true;
    }
    expect(sawDouble).toBe(true);
  });

  it('auto-waters nearby crops at Dawn when a Scarecrow is placed within 2.3 tiles', () => {
    const state = createInitialState(105);
    state.inventory.pumpkins = 1;
    state.resources.wood = 20;
    state.resources.embers = 20;

    // Place scarecrow at (7, 9) beside starter plot (7, 8)
    state.tiles[9][7].obstacle = null;
    expect(buildStructure(state, 7, 9, 'scarecrow').ok).toBe(true);

    // Plant dry pumpkin at (7, 8) (dist 1.0) and dry pumpkin at (11, 8) (dist > 4.0)
    state.selectedSeed = 'pumpkin';
    performTileTap(state, 7, 8);
    performTileTap(state, 11, 8);

    resolveDawn(state, true);
    dismissDawnSummary(state);

    // Nearby crop was auto-watered for next morning; far crop stayed dry
    expect(state.tiles[8][7].crop?.watered).toBe(true);
    expect(state.tiles[8][11].crop?.watered).toBe(false);
  });

  it('enforces seed purchase cost and Cabin Tier 2 gate for Moonbloom', () => {
    const state = createInitialState(106);
    state.resources.embers = 30;

    expect(buySeed(state, 'moonbloom')).toEqual({ ok: false, reason: 'cabin_level_required' });
    expect(buySeed(state, 'pumpkin').ok).toBe(true);
    expect(state.resources.embers).toBe(25);
    expect(state.seeds.pumpkin).toBe(6);

    state.cabin.level = 2;
    expect(buySeed(state, 'moonbloom').ok).toBe(true);
    expect(state.resources.embers).toBe(7);
    expect(state.seeds.moonbloom).toBe(1);

    // Cannot buy with insufficient embers
    expect(buySeed(state, 'boneturnip')).toEqual({ ok: false, reason: 'insufficient_resources' });
    expect(state.resources.embers).toBe(7);
  });

  it('provides safety-net starter wood/seed on broke defeat and regrows up to 12 outer obstacles', () => {
    const state = createInitialState(107);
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
    expect(obstacleCount).toBeLessThanOrEqual(3);
  });
});
