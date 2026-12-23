import { describe, expect, it } from 'vitest';
import { createInitialState } from '../src/game/config.ts';
import {
  brewRecipe,
  buildStructure,
  buySeed,
  canBuildAt,
  dismissDawnSummary,
  performTileTap,
  petCat,
  repairCabin,
  startNight,
  stepSimulation,
  stokeHearth,
  triggerHearthSpark,
  upgradeCabin,
  upgradeStructure,
} from '../src/game/simulation.ts';
import { COLS, ROWS, StructureType } from '../src/game/types.ts';

function runSevenNightBot(seed: number) {
  const state = createInitialState(seed);

  const buildPlan: Array<{ col: number; row: number; type: StructureType }> = [
    { col: 3, row: 3, type: 'candle' },
    { col: 5, row: 3, type: 'pumpkin_cannon' },
    { col: 2, row: 4, type: 'lantern_spire' },
    { col: 6, row: 4, type: 'candle' },
    { col: 6, row: 5, type: 'torch' },
    { col: 4, row: 3, type: 'fence' },
    { col: 3, row: 2, type: 'bramble_snare' },
    { col: 5, row: 2, type: 'lantern_spire' },
    { col: 6, row: 6, type: 'lantern_spire' },
    { col: 2, row: 7, type: 'salt_bell' },
    { col: 6, row: 7, type: 'pumpkin_cannon' },
  ];

  for (let targetNight = 1; targetNight <= 7; targetNight++) {
    expect(state.phase).toBe('day');
    expect(state.day).toBe(targetNight);

    // 1. Pet Bramble every morning
    petCat(state);

    // 2. Harvest ripe crops & water growing crops (0 energy)
    for (let r = 1; r < ROWS - 1; r++) {
      for (let c = 1; c < COLS - 1; c++) {
        const tile = state.tiles[r][c];
        if (tile.crop && tile.crop.growth >= tile.crop.maxGrowth) {
          performTileTap(state, c, r);
        }
        if (tile.crop && !tile.crop.watered) {
          performTileTap(state, c, r);
        }
      }
    }

    // 3. Buy & plant seeds on empty tilled garden plots
    for (let r = 1; r < ROWS - 1; r++) {
      for (let c = 1; c < COLS - 1; c++) {
        const tile = state.tiles[r][c];
        if (tile.tilled && !tile.crop && !tile.structure && !tile.obstacle) {
          if (state.seeds.wispberry > 0) {
            state.selectedSeed = 'wispberry';
          } else if (state.seeds.pumpkin > 0) {
            state.selectedSeed = 'pumpkin';
          } else if (state.resources.embers >= 25) {
            buySeed(state, 'pumpkin');
            state.selectedSeed = 'pumpkin';
          }
          if (state.seeds[state.selectedSeed] > 0) {
            performTileTap(state, c, r); // plant
            performTileTap(state, c, r); // water
          }
        }
      }
    }

    // 4. Clear obstacles with available energy for Wood & Stone
    for (let r = 1; r < ROWS - 1 && state.energy > 0; r++) {
      for (let c = 1; c < COLS - 1 && state.energy > 0; c++) {
        while (state.tiles[r][c].obstacle && state.energy > 0) {
          const res = performTileTap(state, c, r);
          if (!res.ok) break;
        }
      }
    }

    // 5. Brew cozy kitchen buffs if ingredients available
    if (state.inventory.pumpkins >= 2) {
      brewRecipe(state, 'cider');
    }
    if (state.inventory.ghostberries >= 2 && state.cabin.hp < state.cabin.maxHp) {
      brewRecipe(state, 'jam');
    }

    // 6. Repair cabin & keep warmth Toasty
    while (state.cabin.hp < state.cabin.maxHp - 20 && state.resources.wood >= 3) {
      if (!repairCabin(state).ok) break;
    }
    while (state.cabin.warmth < 75 && (state.resources.wood >= 3 || state.resources.embers >= 20)) {
      if (!stokeHearth(state).ok) break;
    }

    // 7. Upgrade Cabin when affordable
    if (state.cabin.level < 3) {
      upgradeCabin(state);
    }

    // 8. Build planned defenses (skipping tiles that still have obstacles/crops)
    for (const spot of buildPlan) {
      const tile = state.tiles[spot.row][spot.col];
      if (!tile.structure && canBuildAt(state, spot.col, spot.row, spot.type).ok) {
        buildStructure(state, spot.col, spot.row, spot.type);
      }
    }

    // 9. Upgrade key towers when resources allow
    for (const spot of buildPlan) {
      const s = state.tiles[spot.row][spot.col].structure;
      if (
        s &&
        s.level < 3 &&
        (s.type === 'lantern_spire' ||
          s.type === 'candle' ||
          s.type === 'pumpkin_cannon' ||
          s.type === 'fence')
      ) {
        upgradeStructure(state, spot.col, spot.row);
      }
    }

    // 10. Start Night & defend actively with Hearth Sparks
    expect(startNight(state).ok).toBe(true);

    let steps = 0;
    const maxSteps = 2600; // 130 seconds max per night
    while (state.phase === 'night' && steps < maxSteps) {
      stepSimulation(state, 0.05);
      steps++;

      // Bot actively taps drops and fires Hearth Sparks at closest monster to cabin
      if (state.sparkCooldown <= 0 && state.monsters.length > 0) {
        let target = state.monsters[0];
        let bestDist = Infinity;
        for (const m of state.monsters) {
          const d = Math.hypot(m.x - 4.5, m.y - 5.0);
          const priority = m.type === 'stag_boss' ? d - 2.0 : m.type === 'wisp' ? d - 1.2 : d;
          if (priority < bestDist) {
            bestDist = priority;
            target = m;
          }
        }
        triggerHearthSpark(state, target.x, target.y);
      }

      // Invariant checks: never NaN or negative resources
      expect(Number.isFinite(state.cabin.hp)).toBe(true);
      expect(state.resources.wood).toBeGreaterThanOrEqual(0);
      expect(state.resources.stone).toBeGreaterThanOrEqual(0);
      expect(state.resources.embers).toBeGreaterThanOrEqual(0);
    }

    expect(steps).toBeLessThan(maxSteps);
    expect(state.phase).toBe('dawn_summary');
    expect(state.lastDawnSummary?.survived).toBe(true);

    if (targetNight === 7) {
      expect(state.lastDawnSummary?.bossDefeated).toBe(true);
      expect(state.trophyUnlocked).toBe(true);
    }

    dismissDawnSummary(state);
  }

  return state;
}

describe('Nights 1-7 headless balance soak', () => {
  it('survives Nights 1 through 7 across multiple seeds, defeats the Stag Boss, and unlocks the trophy cleanly', () => {
    for (const seed of [777, 2026, 31415]) {
      const finalState = runSevenNightBot(seed);
      expect(finalState.totalNightsSurvived).toBe(7);
      expect(finalState.day).toBe(8);
      expect(finalState.trophyUnlocked).toBe(true);
    }
  });
});
