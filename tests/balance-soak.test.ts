import { describe, expect, it } from 'vitest';
import {
  createInitialState,
  LANDMARK_DEFS,
  STARTER_EMPTY_PLOT_COORD,
  STARTER_LOG_COORD,
  STARTER_RIPE_PUMPKIN_COORD,
} from '../src/game/config.ts';
import {
  brewRecipe,
  buildStructure,
  buySeed,
  canBuildAt,
  dismissDawnSummary,
  isLandmarkRestored,
  performTileTap,
  petCat,
  repairCabin,
  restoreLandmark,
  startNight,
  stepSimulation,
  stokeHearth,
  triggerHearthSpark,
  upgradeCabin,
  upgradeStructure,
  useLandmark,
} from '../src/game/simulation.ts';
import { CABIN_BOUNDS, COLS, GameState, LandmarkType, ROWS, StructureType } from '../src/game/types.ts';

interface BuildSlot {
  col: number;
  row: number;
  type: StructureType;
}

interface SoakResult {
  state: GameState;
  night1HpRatio: number;
  nightDurations: number[];
  bossesDefeated: number;
}

function tendExistingFarm(state: GameState, buyUpToPlots: number): void {
  // 1. Harvest ripe crops & water dry crops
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

  // 2. Plant & water on empty tilled plots
  let plantedCount = 0;
  for (let r = 1; r < ROWS - 1; r++) {
    for (let c = 1; c < COLS - 1; c++) {
      const tile = state.tiles[r][c];
      if (tile.tilled && !tile.crop && !tile.structure && !tile.obstacle && !tile.landmark) {
        if (state.seeds.moonbloom > 0) {
          state.selectedSeed = 'moonbloom';
        } else if (state.seeds.wispberry > 0) {
          state.selectedSeed = 'wispberry';
        } else if (state.seeds.boneturnip > 0) {
          state.selectedSeed = 'boneturnip';
        } else if (state.seeds.pumpkin > 0) {
          state.selectedSeed = 'pumpkin';
        } else if (plantedCount < buyUpToPlots && state.resources.embers >= 22) {
          const buyType = state.day >= 3 && state.resources.embers >= 36 ? 'boneturnip' : 'pumpkin';
          if (buySeed(state, buyType).ok) {
            state.selectedSeed = buyType;
          }
        }
        if (state.seeds[state.selectedSeed] > 0) {
          performTileTap(state, c, r); // plant
          performTileTap(state, c, r); // water
          plantedCount++;
        }
      }
    }
  }
}

function clearObstaclesNearCenter(state: GameState, maxEnergySpend: number): void {
  const candidates: Array<{ col: number; row: number; dist: number }> = [];
  for (let r = 1; r < ROWS - 1; r++) {
    for (let c = 1; c < COLS - 1; c++) {
      if (state.tiles[r][c].obstacle) {
        candidates.push({
          col: c,
          row: r,
          dist: Math.hypot(c + 0.5 - CABIN_BOUNDS.centerX, r + 0.5 - CABIN_BOUNDS.centerY),
        });
      }
    }
  }
  candidates.sort((a, b) => a.dist - b.dist);

  let spent = 0;
  for (const pos of candidates) {
    while (state.tiles[pos.row][pos.col].obstacle && state.energy > 0 && spent < maxEnergySpend) {
      const res = performTileTap(state, pos.col, pos.row);
      if (!res.ok) break;
      spent++;
    }
    if (state.energy <= 0 || spent >= maxEnergySpend) break;
  }
}

function tryRestoreLandmarks(state: GameState, order: readonly LandmarkType[]): void {
  for (const lm of order) {
    if (!isLandmarkRestored(state, lm)) {
      const def = LANDMARK_DEFS[lm];
      restoreLandmark(state, def.col, def.row);
    }
  }
}

function useRestoredDailyLandmarks(state: GameState): void {
  const well = LANDMARK_DEFS.wishing_well;
  if (isLandmarkRestored(state, 'wishing_well')) {
    useLandmark(state, well.col, well.row);
  }
  const berry = LANDMARK_DEFS.berry_thicket;
  if (isLandmarkRestored(state, 'berry_thicket')) {
    useLandmark(state, berry.col, berry.row);
  }
}

function playNight(
  state: GameState,
  sparkAggression: 'light' | 'active',
): number {
  expect(startNight(state).ok).toBe(true);

  let steps = 0;
  const maxSteps = 2600; // 130s safety cap
  let sparkCadenceCounter = 0;

  while (state.phase === 'night' && steps < maxSteps) {
    stepSimulation(state, 0.05);
    steps++;
    sparkCadenceCounter++;

    const canSparkNow =
      sparkAggression === 'active'
        ? state.sparkCooldown <= 0
        : state.sparkCooldown <= 0 && sparkCadenceCounter >= 45; // light player clicks every ~2.25s

    if (canSparkNow && state.monsters.length > 0) {
      sparkCadenceCounter = 0;
      let target = state.monsters[0];
      let bestScore = Infinity;
      for (const m of state.monsters) {
        const d = Math.hypot(m.x - CABIN_BOUNDS.centerX, m.y - CABIN_BOUNDS.centerY);
        const priority = m.type === 'stag_boss' ? d - 2.5 : m.type === 'wisp' ? d - 1.5 : d;
        if (priority < bestScore) {
          bestScore = priority;
          target = m;
        }
      }
      triggerHearthSpark(state, target.x, target.y);
    }

    // Strict invariants every tick
    expect(Number.isFinite(state.cabin.hp)).toBe(true);
    expect(state.resources.wood).toBeGreaterThanOrEqual(0);
    expect(state.resources.stone).toBeGreaterThanOrEqual(0);
    expect(state.resources.embers).toBeGreaterThanOrEqual(0);
  }

  expect(steps).toBeLessThan(maxSteps);
  expect(state.phase).toBe('dawn_summary');
  return state.nightStats.elapsed;
}

/**
 * Archetype 1: BeginnerBot
 * Follows guided Day 1 onboarding, builds modest Candle/Cannon towers, light Hearth Sparks.
 * Must survive Nights 1-3 across 10 seeds with Night 1 ending Cabin HP >= 75%.
 */
function runBeginnerBot(seed: number): SoakResult {
  const state = createInitialState(seed);
  const nightDurations: number[] = [];
  let night1HpRatio = 0;

  const modestPlan: BuildSlot[] = [
    { col: 8, row: 5, type: 'candle' },
    { col: 11, row: 6, type: 'candle' },
    { col: 10, row: 5, type: 'pumpkin_cannon' },
    { col: 7, row: 6, type: 'candle' },
    { col: 8, row: 10, type: 'candle' },
  ];

  for (let night = 1; night <= 3; night++) {
    if (night === 1) {
      // Exact guided Day 1 onboarding steps
      performTileTap(state, STARTER_RIPE_PUMPKIN_COORD.col, STARTER_RIPE_PUMPKIN_COORD.row);
      performTileTap(state, STARTER_EMPTY_PLOT_COORD.col, STARTER_EMPTY_PLOT_COORD.row);
      performTileTap(state, STARTER_EMPTY_PLOT_COORD.col, STARTER_EMPTY_PLOT_COORD.row);
      performTileTap(state, STARTER_LOG_COORD.col, STARTER_LOG_COORD.row);
      performTileTap(state, STARTER_LOG_COORD.col, STARTER_LOG_COORD.row);
      petCat(state);
      buildStructure(state, 8, 5, 'candle');
    } else {
      petCat(state);
      tendExistingFarm(state, 6);
      clearObstaclesNearCenter(state, 8);
      if (state.cabin.hp < state.cabin.maxHp - 15) repairCabin(state);
      if (state.cabin.warmth < 70) stokeHearth(state);
      for (const slot of modestPlan) {
        if (
          !state.tiles[slot.row][slot.col].structure &&
          canBuildAt(state, slot.col, slot.row, slot.type).ok
        ) {
          buildStructure(state, slot.col, slot.row, slot.type);
        }
      }
    }

    const dur = playNight(state, 'light');
    nightDurations.push(dur);
    expect(state.lastDawnSummary?.survived).toBe(true);
    if (night === 1) {
      night1HpRatio = state.cabin.hp / state.cabin.maxHp;
    }
    dismissDawnSummary(state);
  }

  return { state, night1HpRatio, nightDurations, bossesDefeated: 0 };
}

/**
 * Archetype 2: CozyFarmerBot
 * Farm-first: expands into Fertile Glade, restores Wishing Well & Berry Thicket, brews Cider/Jam/Incense,
 * builds a cozy inner defense ring. Must survive Nights 1-7 + defeat Stag Boss across 5 seeds.
 */
function runCozyFarmerBot(seed: number): SoakResult {
  const state = createInitialState(seed);
  const nightDurations: number[] = [];
  let bossesDefeated = 0;

  const fertileTargets: Array<[number, number]> = [
    [6, 10],
    [7, 10],
    [8, 10],
    [10, 10],
    [11, 10],
    [12, 10],
  ];

  const cozyDefenses: BuildSlot[] = [
    { col: 8, row: 5, type: 'candle' },
    { col: 10, row: 5, type: 'pumpkin_cannon' },
    { col: 7, row: 6, type: 'lantern_spire' },
    { col: 11, row: 6, type: 'lantern_spire' },
    { col: 8, row: 4, type: 'lantern_spire' },
    { col: 10, row: 4, type: 'bramble_snare' },
    { col: 11, row: 7, type: 'torch' },
    { col: 7, row: 9, type: 'scarecrow' },
    { col: 11, row: 9, type: 'lantern_spire' },
    { col: 9, row: 5, type: 'fence' },
  ];

  for (let night = 1; night <= 7; night++) {
    petCat(state);
    useRestoredDailyLandmarks(state);
    tendExistingFarm(state, 12);

    // Expand onto southern Fertile Glade plots early
    for (const [c, r] of fertileTargets) {
      if (state.energy <= 4) break;
      const t = state.tiles[r][c];
      while (t.obstacle && state.energy > 2) performTileTap(state, c, r);
      if (!t.tilled && !t.obstacle && !t.structure && state.energy > 2) {
        performTileTap(state, c, r);
      }
    }
    tendExistingFarm(state, 12);

    // Restore Cozy Landmarks: Wishing Well & Berry Thicket
    if (night >= 2) {
      tryRestoreLandmarks(state, ['wishing_well', 'berry_thicket', 'hollow_stump']);
      useRestoredDailyLandmarks(state);
    }

    // Clear nearby timber/stone for building
    clearObstaclesNearCenter(state, state.energy);

    // Brew cozy treats!
    if (state.inventory.pumpkins >= 2) brewRecipe(state, 'cider');
    if (state.inventory.ghostberries >= 2 && (state.cabin.hp < state.cabin.maxHp || night >= 5)) {
      brewRecipe(state, 'jam');
    }
    if (state.inventory.moonblooms >= 1 && night >= 6) brewRecipe(state, 'incense');

    while (state.cabin.hp < state.cabin.maxHp - 20 && state.resources.wood >= 3) {
      if (!repairCabin(state).ok) break;
    }
    while (state.cabin.warmth < 75 && (state.resources.wood >= 3 || state.resources.embers >= 25)) {
      if (!stokeHearth(state).ok) break;
    }

    if (state.cabin.level < 3) upgradeCabin(state);

    for (const slot of cozyDefenses) {
      const tile = state.tiles[slot.row][slot.col];
      if (!tile.structure && canBuildAt(state, slot.col, slot.row, slot.type).ok) {
        buildStructure(state, slot.col, slot.row, slot.type);
      }
    }
    for (const slot of cozyDefenses) {
      const s = state.tiles[slot.row][slot.col].structure;
      if (s && s.level < 3 && (s.type === 'lantern_spire' || s.type === 'pumpkin_cannon' || s.type === 'candle')) {
        upgradeStructure(state, slot.col, slot.row);
      }
    }

    const dur = playNight(state, 'active');
    nightDurations.push(dur);
    expect(state.lastDawnSummary?.survived).toBe(true);
    if (state.lastDawnSummary?.bossDefeated) bossesDefeated++;
    dismissDawnSummary(state);
  }

  return { state, night1HpRatio: 1, nightDurations, bossesDefeated };
}

/**
 * Archetype 3: DefenseArchitectBot
 * Focuses on Waystone + Hollow Stump landmarks, layered killboxes, snares, bells & spikes.
 * Must survive Nights 1-10 across 5 seeds.
 */
function runDefenseArchitectBot(seed: number): SoakResult {
  const state = createInitialState(seed);
  const nightDurations: number[] = [];
  let bossesDefeated = 0;

  const defensePlan: BuildSlot[] = [
    { col: 8, row: 5, type: 'candle' },
    { col: 10, row: 5, type: 'pumpkin_cannon' },
    { col: 7, row: 6, type: 'lantern_spire' },
    { col: 11, row: 6, type: 'lantern_spire' },
    { col: 8, row: 4, type: 'bramble_snare' },
    { col: 10, row: 4, type: 'lantern_spire' },
    { col: 9, row: 5, type: 'fence' },
    { col: 11, row: 5, type: 'torch' },
    { col: 12, row: 6, type: 'pumpkin_cannon' },
    { col: 6, row: 8, type: 'lantern_spire' },
    { col: 12, row: 8, type: 'salt_bell' },
    { col: 8, row: 10, type: 'lantern_spire' },
    { col: 10, row: 10, type: 'pumpkin_cannon' },
    { col: 14, row: 4, type: 'lantern_spire' }, // inside Waystone +15% range aura!
  ];

  for (let night = 1; night <= 10; night++) {
    petCat(state);
    tendExistingFarm(state, 6);
    clearObstaclesNearCenter(state, state.energy);

    if (night >= 2) {
      tryRestoreLandmarks(state, ['hollow_stump', 'waystone']);
    }

    if (state.inventory.pumpkins >= 2) brewRecipe(state, 'cider');
    if (state.inventory.ghostberries >= 2 && state.cabin.hp < state.cabin.maxHp) {
      brewRecipe(state, 'jam');
    }

    while (state.cabin.hp < state.cabin.maxHp - 20 && state.resources.wood >= 3) {
      if (!repairCabin(state).ok) break;
    }
    while (state.cabin.warmth < 75 && (state.resources.wood >= 3 || state.resources.embers >= 25)) {
      if (!stokeHearth(state).ok) break;
    }

    if (state.cabin.level < 4 && night >= 3) upgradeCabin(state);

    for (const slot of defensePlan) {
      const tile = state.tiles[slot.row][slot.col];
      if (!tile.structure && canBuildAt(state, slot.col, slot.row, slot.type).ok) {
        buildStructure(state, slot.col, slot.row, slot.type);
      }
    }
    for (const slot of defensePlan) {
      const s = state.tiles[slot.row][slot.col].structure;
      if (s && s.level < 3 && s.type !== 'torch') {
        upgradeStructure(state, slot.col, slot.row);
      }
    }

    const dur = playNight(state, 'active');
    nightDurations.push(dur);
    expect(state.lastDawnSummary?.survived).toBe(true);
    if (state.lastDawnSummary?.bossDefeated) bossesDefeated++;
    dismissDawnSummary(state);
  }

  return { state, night1HpRatio: 1, nightDurations, bossesDefeated };
}

/**
 * Archetype 4: BalancedHomesteadBot
 * Restores all 4 landmarks, upgrades Cabin T1->T4, farms Fertile Glade, brews, builds layered defenses.
 * Must survive Nights 1-12 + defeat Night 7 & Night 12 Stag Bosses across 5 seeds, with night durations 15s-70s.
 */
function runBalancedHomesteadBot(seed: number): SoakResult {
  const state = createInitialState(seed);
  const nightDurations: number[] = [];
  let bossesDefeated = 0;

  const fullPlan: BuildSlot[] = [
    { col: 8, row: 5, type: 'candle' },
    { col: 10, row: 5, type: 'pumpkin_cannon' },
    { col: 7, row: 6, type: 'lantern_spire' },
    { col: 11, row: 6, type: 'lantern_spire' },
    { col: 8, row: 4, type: 'bramble_snare' },
    { col: 10, row: 4, type: 'lantern_spire' },
    { col: 11, row: 5, type: 'torch' },
    { col: 9, row: 5, type: 'fence' },
    { col: 12, row: 6, type: 'pumpkin_cannon' },
    { col: 6, row: 6, type: 'candle' },
    { col: 12, row: 8, type: 'salt_bell' },
    { col: 7, row: 10, type: 'lantern_spire' },
    { col: 11, row: 10, type: 'lantern_spire' },
    { col: 14, row: 4, type: 'lantern_spire' },
    { col: 8, row: 3, type: 'pumpkin_cannon' },
    { col: 10, row: 3, type: 'bramble_snare' },
  ];

  for (let night = 1; night <= 12; night++) {
    petCat(state);
    useRestoredDailyLandmarks(state);
    tendExistingFarm(state, 10);

    // Restore all 4 landmarks progressively
    if (night >= 2) {
      tryRestoreLandmarks(state, ['hollow_stump', 'wishing_well', 'berry_thicket', 'waystone']);
      useRestoredDailyLandmarks(state);
    }

    // Till a couple southern fertile glade plots on Day 2-3
    if (night <= 3) {
      for (const [c, r] of [
        [6, 10],
        [8, 10],
        [10, 10],
        [12, 10],
      ]) {
        const t = state.tiles[r][c];
        if (!t.obstacle && !t.tilled && !t.structure && state.energy > 4) {
          performTileTap(state, c, r);
        }
      }
      tendExistingFarm(state, 10);
    }

    clearObstaclesNearCenter(state, state.energy);

    if (state.inventory.pumpkins >= 2) brewRecipe(state, 'cider');
    if (state.inventory.ghostberries >= 2 && (state.cabin.hp < state.cabin.maxHp || night >= 6)) {
      brewRecipe(state, 'jam');
    }
    if (state.inventory.moonblooms >= 1 && (night === 7 || night === 12)) {
      brewRecipe(state, 'incense');
    }

    while (state.cabin.hp < state.cabin.maxHp - 20 && state.resources.wood >= 3) {
      if (!repairCabin(state).ok) break;
    }
    while (state.cabin.warmth < 75 && (state.resources.wood >= 3 || state.resources.embers >= 20)) {
      if (!stokeHearth(state).ok) break;
    }

    // Upgrade Cabin all the way to Tier 4 Sanctuary
    upgradeCabin(state);

    for (const slot of fullPlan) {
      const tile = state.tiles[slot.row][slot.col];
      if (!tile.structure && canBuildAt(state, slot.col, slot.row, slot.type).ok) {
        buildStructure(state, slot.col, slot.row, slot.type);
      }
    }
    // Save Stone/Wood for Cabin Tier 3 (Nights 5+) and Tier 4 Sanctuary (Nights 8+) before tower upgrades
    const savingForCabin =
      (state.cabin.level === 2 && night >= 5) || (state.cabin.level === 3 && night >= 8);
    if (!savingForCabin) {
      for (const slot of fullPlan) {
        const s = state.tiles[slot.row][slot.col].structure;
        if (s && s.level < 3) {
          upgradeStructure(state, slot.col, slot.row);
        }
      }
    }

    const dur = playNight(state, 'active');
    nightDurations.push(dur);
    expect(state.lastDawnSummary?.survived).toBe(true);
    if (state.lastDawnSummary?.bossDefeated) bossesDefeated++;
    dismissDawnSummary(state);
  }

  return { state, night1HpRatio: 1, nightDurations, bossesDefeated };
}

describe('4-Archetype Monte Carlo Balance Soak (19x15 Valley)', () => {
  it('BeginnerBot: 100% survival Nights 1-3 across 10 seeds with Night 1 Cabin HP >= 75%', () => {
    const seeds = [101, 202, 303, 404, 505, 606, 707, 808, 909, 1010];
    for (const seed of seeds) {
      const res = runBeginnerBot(seed);
      expect(res.state.totalNightsSurvived).toBe(3);
      expect(res.night1HpRatio).toBeGreaterThanOrEqual(0.75);
    }
  });

  it('CozyFarmerBot: 100% survival Nights 1-7 + Stag Boss defeat across 5 seeds', () => {
    for (const seed of [777, 1337, 2026, 4242, 9999]) {
      const res = runCozyFarmerBot(seed);
      expect(res.state.totalNightsSurvived).toBe(7);
      expect(res.state.trophyUnlocked).toBe(true);
      expect(res.bossesDefeated).toBe(1);
    }
  });

  it('DefenseArchitectBot: 100% survival Nights 1-10 across 5 seeds', () => {
    for (const seed of [512, 1024, 2048, 4096, 8192]) {
      const res = runDefenseArchitectBot(seed);
      expect(res.state.totalNightsSurvived).toBe(10);
      expect(res.state.trophyUnlocked).toBe(true);
      expect(res.bossesDefeated).toBe(1);
    }
  });

  it('BalancedHomesteadBot: 100% survival Nights 1-12 + both Bosses across 5 seeds with crisp 15s-70s nights', () => {
    for (const seed of [314, 1618, 2718, 6283, 20261]) {
      const res = runBalancedHomesteadBot(seed);
      expect(res.state.totalNightsSurvived).toBe(12);
      expect(res.state.trophyUnlocked).toBe(true);
      expect(res.bossesDefeated).toBe(2);
      expect(res.state.cabin.level).toBe(4);
      expect(isLandmarkRestored(res.state, 'wishing_well')).toBe(true);
      expect(isLandmarkRestored(res.state, 'waystone')).toBe(true);
      expect(isLandmarkRestored(res.state, 'berry_thicket')).toBe(true);
      expect(isLandmarkRestored(res.state, 'hollow_stump')).toBe(true);
      for (const dur of res.nightDurations) {
        expect(dur).toBeGreaterThanOrEqual(15);
        expect(dur).toBeLessThanOrEqual(70);
      }
    }
  });
});
