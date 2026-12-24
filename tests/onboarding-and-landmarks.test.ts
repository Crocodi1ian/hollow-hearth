import { describe, expect, it } from 'vitest';
import {
  BERRY_THICKET_EMBERS,
  createInitialState,
  DAWN_WARMTH_DECAY,
  HOLLOW_STUMP_DAWN_STONE,
  HOLLOW_STUMP_DAWN_WOOD,
  HOLLOW_STUMP_WARMTH_DECAY_REDUCTION,
  LANDMARK_DEFS,
  STARTER_EMPTY_PLOT_COORD,
  STARTER_LOG_COORD,
  STARTER_RIPE_PUMPKIN_COORD,
  WISHING_WELL_ENERGY_GAIN,
} from '../src/game/config.ts';
import {
  buildStructure,
  dismissDawnSummary,
  getOnboardingMeta,
  getPreviewLanePaths,
  getTileActionHint,
  getUpcomingWavePreview,
  notifyCabinOpened,
  performTileTap,
  petCat,
  resolveDawn,
  restartOnboarding,
  restoreLandmark,
  skipOnboarding,
  startNight,
  stepSimulation,
  triggerHearthSpark,
  useLandmark,
} from '../src/game/simulation.ts';
import { CABIN_BOUNDS } from '../src/game/types.ts';

describe('onboarding FSM, landmarks, wave preview & tile action hints', () => {
  it('auto-pauses Day 1 countdown during onboarding and steps cleanly from harvest -> plant/water -> clear -> pet -> build -> night -> spark -> day2 -> complete', () => {
    const state = createInitialState(601);
    const startClock = state.dayTimeLeft;

    // Day 1 timer stays gently paused while onboarding is active
    stepSimulation(state, 0.2);
    stepSimulation(state, 0.2);
    expect(state.dayTimeLeft).toBe(startClock);

    // Step 1: harvest_crop
    expect(getOnboardingMeta(state)?.step).toBe('harvest_crop');
    expect(getOnboardingMeta(state)?.targetCoord).toEqual(STARTER_RIPE_PUMPKIN_COORD);
    expect(
      performTileTap(state, STARTER_RIPE_PUMPKIN_COORD.col, STARTER_RIPE_PUMPKIN_COORD.row).reason,
    ).toBe('harvested');

    // Step 2: plant_and_water
    expect(getOnboardingMeta(state)?.step).toBe('plant_and_water');
    expect(
      performTileTap(state, STARTER_EMPTY_PLOT_COORD.col, STARTER_EMPTY_PLOT_COORD.row).reason,
    ).toBe('planted');
    expect(getOnboardingMeta(state)?.step).toBe('plant_and_water'); // still needs watering
    expect(
      performTileTap(state, STARTER_EMPTY_PLOT_COORD.col, STARTER_EMPTY_PLOT_COORD.row).reason,
    ).toBe('watered');

    // Step 3: clear_obstacle
    expect(getOnboardingMeta(state)?.step).toBe('clear_obstacle');
    expect(getOnboardingMeta(state)?.targetCoord).toEqual(STARTER_LOG_COORD);
    performTileTap(state, STARTER_LOG_COORD.col, STARTER_LOG_COORD.row);
    performTileTap(state, STARTER_LOG_COORD.col, STARTER_LOG_COORD.row);

    // Step 4: pet_cat
    expect(getOnboardingMeta(state)?.step).toBe('pet_cat');
    expect(getOnboardingMeta(state)?.targetCat).toBe(true);
    expect(petCat(state).ok).toBe(true);

    // Step 5: build_tower
    const buildMeta = getOnboardingMeta(state)!;
    expect(buildMeta.step).toBe('build_tower');
    expect(buildMeta.focusControl).toBe('build_btn');
    expect(buildMeta.showNorthLaneHint).toBe(true);
    expect(buildStructure(state, 8, 5, 'candle').ok).toBe(true);

    // Step 6: start_night
    expect(getOnboardingMeta(state)?.step).toBe('start_night');
    expect(getOnboardingMeta(state)?.focusControl).toBe('dusk_bell');
    expect(startNight(state).ok).toBe(true);

    // Step 7: cast_spark during Night 1
    expect(getOnboardingMeta(state)?.step).toBe('cast_spark');
    // Step 1.2s so first imp spawns at North gate
    for (let i = 0; i < 25; i++) stepSimulation(state, 0.05);
    expect(state.monsters.length).toBeGreaterThanOrEqual(1);
    const m = state.monsters[0];
    expect(triggerHearthSpark(state, m.x, m.y).ok).toBe(true);
    // Pill hides cleanly during rest of Night 1
    expect(getOnboardingMeta(state)).toBeNull();

    // Advance to Day 2 morning -> Day 2 expand nudge
    resolveDawn(state, true);
    expect(getOnboardingMeta(state)).toBeNull(); // hidden during dawn_summary
    dismissDawnSummary(state);
    expect(getOnboardingMeta(state)?.step).toBe('day2_expand');

    // Opening Cabin completes onboarding permanently
    notifyCabinOpened(state);
    expect(state.onboarding.active).toBe(false);
    expect(state.onboarding.step).toBe('complete');
    expect(getOnboardingMeta(state)).toBeNull();
  });

  it('credits out-of-order actions without soft-locking and supports Skip & Restart', () => {
    const state = createInitialState(602);
    // Pet Bramble and chop starter log BEFORE harvesting the ripe pumpkin!
    expect(petCat(state).ok).toBe(true);
    performTileTap(state, STARTER_LOG_COORD.col, STARTER_LOG_COORD.row);
    performTileTap(state, STARTER_LOG_COORD.col, STARTER_LOG_COORD.row);

    // Still on harvest_crop first
    expect(getOnboardingMeta(state)?.step).toBe('harvest_crop');

    // Harvest -> plant -> water: should auto-skip past clear_obstacle AND pet_cat straight to build_tower!
    performTileTap(state, STARTER_RIPE_PUMPKIN_COORD.col, STARTER_RIPE_PUMPKIN_COORD.row);
    performTileTap(state, STARTER_EMPTY_PLOT_COORD.col, STARTER_EMPTY_PLOT_COORD.row);
    performTileTap(state, STARTER_EMPTY_PLOT_COORD.col, STARTER_EMPTY_PLOT_COORD.row);
    expect(getOnboardingMeta(state)?.step).toBe('build_tower');

    // Skip immediately disables onboarding and unpauses Day 1 timer
    expect(skipOnboarding(state).ok).toBe(true);
    expect(getOnboardingMeta(state)).toBeNull();
    const tBefore = state.dayTimeLeft;
    stepSimulation(state, 0.2);
    expect(state.dayTimeLeft).toBeLessThan(tBefore);

    // Restart brings onboarding back cleanly
    expect(restartOnboarding(state).ok).toBe(true);
    expect(state.onboarding.active).toBe(true);
    expect(getOnboardingMeta(state)).not.toBeNull();
  });

  it('restores and activates all 4 quadrant landmarks with exact daily & passive effects', () => {
    const state = createInitialState(603);
    skipOnboarding(state);
    state.resources = { wood: 100, stone: 100, embers: 100 };

    // 1. Wishing Well (3, 3): +4 Energy and waters up to 4 dry crops daily
    const well = LANDMARK_DEFS.wishing_well;
    // Tapping dormant landmark returns inspect_landmark
    expect(performTileTap(state, well.col, well.row)).toEqual({
      ok: true,
      reason: 'inspect_landmark',
    });
    expect(useLandmark(state, well.col, well.row)).toEqual({
      ok: false,
      reason: 'landmark_not_restored',
    });
    expect(restoreLandmark(state, well.col, well.row)).toEqual({
      ok: true,
      reason: 'landmark_restored',
    });
    expect(restoreLandmark(state, well.col, well.row)).toEqual({
      ok: false,
      reason: 'landmark_already_restored',
    });

    // Plant 5 dry pumpkins and drain energy
    const plotCoords: Array<[number, number]> = [
      [7, 8],
      [11, 8],
      [8, 9],
      [10, 9],
    ];
    state.seeds.pumpkin = 5;
    state.selectedSeed = 'pumpkin';
    for (const [c, r] of plotCoords) {
      expect(performTileTap(state, c, r).reason).toBe('planted');
    }
    state.energy = 6;

    // Tapping restored Wishing Well invokes useLandmark directly!
    expect(performTileTap(state, well.col, well.row)).toEqual({
      ok: true,
      reason: 'landmark_used',
    });
    expect(state.energy).toBe(6 + WISHING_WELL_ENERGY_GAIN);
    for (const [c, r] of plotCoords) {
      expect(state.tiles[r][c].crop?.watered).toBe(true);
    }
    // Second use same day rejected
    expect(useLandmark(state, well.col, well.row)).toEqual({
      ok: false,
      reason: 'landmark_already_used',
    });

    // 2. Wild Berry Thicket (3, 11): +1 Ghostberry, +8 Embers daily
    const berry = LANDMARK_DEFS.berry_thicket;
    expect(restoreLandmark(state, berry.col, berry.row).ok).toBe(true);
    const gb0 = state.inventory.ghostberries;
    const em0 = state.resources.embers;
    expect(useLandmark(state, berry.col, berry.row)).toEqual({ ok: true, reason: 'landmark_used' });
    expect(state.inventory.ghostberries).toBe(gb0 + 1);
    expect(state.resources.embers).toBe(em0 + BERRY_THICKET_EMBERS);

    // 3. Ancient Runed Waystone (15, 3): passive (rejects daily use)
    const ws = LANDMARK_DEFS.waystone;
    expect(restoreLandmark(state, ws.col, ws.row).ok).toBe(true);
    expect(useLandmark(state, ws.col, ws.row)).toEqual({ ok: false, reason: 'landmark_passive' });

    // 4. Hollow Hearth Stump (15, 11): -6 Dawn warmth decay & +4 Wood, +2 Stone every Dawn
    const stump = LANDMARK_DEFS.hollow_stump;
    expect(restoreLandmark(state, stump.col, stump.row).ok).toBe(true);
    state.cabin.warmth = 80;
    const summary = resolveDawn(state, true);
    expect(state.cabin.warmth).toBe(80 - (DAWN_WARMTH_DECAY - HOLLOW_STUMP_WARMTH_DECAY_REDUCTION));
    // Base Night 1 Dawn bonus is 4W, 1S + Stump (+4W, +2S) = 8W, 3S
    expect(summary.woodBonus).toBe(4 + HOLLOW_STUMP_DAWN_WOOD);
    expect(summary.stoneBonus).toBe(1 + HOLLOW_STUMP_DAWN_STONE);

    // Dawn resets interactive landmark daily uses
    expect(state.tiles[well.row][well.col].landmark?.usedToday).toBe(false);
    expect(state.tiles[berry.row][berry.col].landmark?.usedToday).toBe(false);
  });

  it('produces accurate daytime wave previews, live rerouting lane polylines, and contextual tile action hints', () => {
    const state = createInitialState(604);
    const p1 = getUpcomingWavePreview(state);
    expect(p1.nightNumber).toBe(1);
    expect(p1.totalMonsters).toBe(5);
    expect(p1.gates.length).toBe(1);
    expect(p1.gates[0].direction).toBe('north');
    expect(p1.hasFlying).toBe(false);
    expect(p1.hasBoss).toBe(false);

    const lanes1 = getPreviewLanePaths(state);
    expect(lanes1.length).toBe(1);
    expect(lanes1[0].direction).toBe('north');
    expect(lanes1[0].points[0]).toEqual({ x: 9.5, y: 0.5 });

    // Placing a fence on (9, 3) visibly reroutes the preview lane around (9, 3)!
    state.resources.wood = 20;
    expect(buildStructure(state, 9, 3, 'fence').ok).toBe(true);
    const lanesAfterFence = getPreviewLanePaths(state);
    expect(lanesAfterFence[0].points.some((pt) => pt.x !== 9.5)).toBe(true);

    // Night 7 preview flags Stag Boss and all 4 gates
    state.day = 7;
    const p7 = getUpcomingWavePreview(state);
    expect(p7.hasBoss).toBe(true);
    expect(p7.gates.length).toBe(4);

    // Tile action hints across tile kinds
    state.day = 1;
    expect(
      getTileActionHint(state, STARTER_RIPE_PUMPKIN_COORD.col, STARTER_RIPE_PUMPKIN_COORD.row, 'tend', 'candle').action,
    ).toBe('harvest');
    expect(
      getTileActionHint(state, STARTER_EMPTY_PLOT_COORD.col, STARTER_EMPTY_PLOT_COORD.row, 'tend', 'candle').action,
    ).toBe('plant');
    expect(
      getTileActionHint(state, STARTER_LOG_COORD.col, STARTER_LOG_COORD.row, 'tend', 'candle').action,
    ).toBe('chop');
    expect(
      getTileActionHint(state, CABIN_BOUNDS.minCol, CABIN_BOUNDS.minRow, 'tend', 'candle').action,
    ).toBe('open_cabin');
    expect(
      getTileActionHint(state, LANDMARK_DEFS.wishing_well.col, LANDMARK_DEFS.wishing_well.row, 'tend', 'candle').action,
    ).toBe('restore_landmark');
    expect(getTileActionHint(state, 8, 5, 'build', 'candle')).toMatchObject({
      action: 'build',
      affordable: true,
    });
    expect(getTileActionHint(state, 9, 1, 'build', 'candle')).toMatchObject({
      action: 'build',
      affordable: false,
      reason: 'blocks_path',
    });
  });
});
