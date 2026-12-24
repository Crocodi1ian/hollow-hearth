import { describe, expect, it } from 'vitest';
import {
  createInitialState,
  LANDMARK_DEFS,
  MONSTER_DEFS,
  SPARK_COOLDOWN,
} from '../src/game/config.ts';
import {
  buildStructure,
  canBuildAt,
  collectDropsNear,
  cycleTowerTargeting,
  drainEvents,
  getLightSources,
  getWarmthTier,
  restoreLandmark,
  skipOnboarding,
  startNight,
  stepSimulation,
  triggerHearthSpark,
  upgradeStructure,
} from '../src/game/simulation.ts';
import {
  CABIN_BOUNDS,
  COLS,
  Monster,
  MonsterType,
  ROWS,
  STARTER_TORCH_COORD,
} from '../src/game/types.ts';

function spawnTestMonster(
  state: ReturnType<typeof createInitialState>,
  type: MonsterType,
  x: number,
  y: number,
  hpOverride?: number,
): Monster {
  const def = MONSTER_DEFS[type];
  const monster: Monster = {
    id: state.nextEntityId++,
    type,
    x,
    y,
    hp: hpOverride ?? def.maxHp,
    maxHp: hpOverride ?? def.maxHp,
    speed: def.speed,
    damage: def.damage,
    flying: def.flying,
    attackCooldown: 0,
    slowTimer: 0,
    slowAmount: 0,
    stunTimer: 0,
    summonTimer: type === 'stag_boss' ? 8.0 : 0,
    hitFlash: 0,
    facingX: 0,
    facingY: 1,
  };
  state.monsters.push(monster);
  return monster;
}

function enterCleanNight(seed: number) {
  const state = createInitialState(seed);
  skipOnboarding(state);
  state.resources = { wood: 300, stone: 300, embers: 300 };
  state.cabin.level = 2;
  for (let r = 1; r < ROWS - 1; r++) {
    for (let c = 1; c < COLS - 1; c++) {
      state.tiles[r][c].obstacle = null;
    }
  }
  return state;
}

describe('night combat, towers, monsters, targeting, boss, moon modifiers & lighting', () => {
  it('Candle Turret fires bolts and defeats an Imp, dropping Embers', () => {
    const state = enterCleanNight(301);
    expect(buildStructure(state, 8, 4, 'candle').ok).toBe(true);
    startNight(state);
    state.waveQueue = [];

    spawnTestMonster(state, 'imp', 9.5, 4.2, 25);

    for (let i = 0; i < 60; i++) {
      stepSimulation(state, 0.05);
      if (state.phase !== 'night') break;
    }

    expect(state.phase).toBe('dawn_summary');
    expect(state.lastDawnSummary?.survived).toBe(true);
    expect(state.lastDawnSummary?.monstersDefeated).toBe(1);
  });

  it('Jack-o-Cannon deals splash damage to clustered monsters', () => {
    const state = enterCleanNight(302);
    expect(buildStructure(state, 8, 4, 'pumpkin_cannon').ok).toBe(true);
    startNight(state);
    state.waveQueue = [];

    const m1 = spawnTestMonster(state, 'mimic', 9.5, 4.3, 95);
    const m2 = spawnTestMonster(state, 'mimic', 9.9, 4.5, 95);

    for (let i = 0; i < 20; i++) {
      stepSimulation(state, 0.05);
    }

    expect(m1.hp).toBeLessThan(95);
    expect(m2.hp).toBeLessThan(95);
  });

  it('Bramble Snare pulses AoE damage and slows nearby monsters', () => {
    const state = enterCleanNight(303);
    expect(buildStructure(state, 8, 4, 'bramble_snare').ok).toBe(true);
    startNight(state);
    state.waveQueue = [];

    const m = spawnTestMonster(state, 'mimic', 9.4, 4.5, 95);
    stepSimulation(state, 0.05);

    expect(m.hp).toBe(95 - 6);
    expect(m.slowAmount).toBeCloseTo(0.4, 2);
    expect(m.slowTimer).toBeGreaterThan(2.0);
  });

  it('Lantern Spire deals 1.5x weakness damage to Wisps while non-lantern attacks suffer 25% resistance', () => {
    const stateA = enterCleanNight(304);
    expect(buildStructure(stateA, 8, 4, 'candle').ok).toBe(true);
    startNight(stateA);
    stateA.waveQueue = [];
    const wispA = spawnTestMonster(stateA, 'wisp', 9.2, 4.5, 200);
    stepSimulation(stateA, 0.05);
    stateA.tiles[4][8].structure!.cooldown = 99;
    for (let i = 0; i < 15; i++) stepSimulation(stateA, 0.05);
    // 9 * 0.75 = 6.75 -> rounded 7
    expect(200 - wispA.hp).toBe(7);

    const stateB = enterCleanNight(305);
    expect(buildStructure(stateB, 8, 4, 'lantern_spire').ok).toBe(true);
    startNight(stateB);
    stateB.waveQueue = [];
    const wispB = spawnTestMonster(stateB, 'wisp', 9.2, 4.5, 200);
    stepSimulation(stateB, 0.05);
    stateB.tiles[4][8].structure!.cooldown = 99;
    for (let i = 0; i < 15; i++) stepSimulation(stateB, 0.05);
    // 22 * 1.5 = 33
    expect(200 - wispB.hp).toBe(33);
  });

  it('respects tower targeting modes (closest, strongest, fastest)', () => {
    const state = enterCleanNight(330);
    expect(buildStructure(state, 8, 4, 'candle').ok).toBe(true);
    // Cycle candle to 'strongest'
    expect(cycleTowerTargeting(state, 8, 4).ok).toBe(true);
    expect(state.tiles[4][8].structure?.targeting).toBe('strongest');

    startNight(state);
    state.waveQueue = [];
    // Closer low-HP imp vs slightly farther high-HP mimic (both inside range 3.2)
    const imp = spawnTestMonster(state, 'imp', 9.5, 5.2, 30);
    const mimic = spawnTestMonster(state, 'mimic', 9.5, 3.0, 200);
    stepSimulation(state, 0.05);
    state.tiles[4][8].structure!.cooldown = 99;
    for (let i = 0; i < 15; i++) stepSimulation(state, 0.05);

    expect(mimic.hp).toBeLessThan(200);
    expect(imp.hp).toBe(30);

    // Cycle candle to 'fastest' -> should prioritize swift Bat over slow Mimic
    expect(cycleTowerTargeting(state, 8, 4).ok).toBe(true);
    expect(state.tiles[4][8].structure?.targeting).toBe('fastest');
    const bat = spawnTestMonster(state, 'bat', 9.5, 2.8, 50);
    const mimicHpBefore = mimic.hp;
    state.tiles[4][8].structure!.cooldown = 0;
    stepSimulation(state, 0.05);
    state.tiles[4][8].structure!.cooldown = 99;
    for (let i = 0; i < 15; i++) stepSimulation(state, 0.05);

    expect(bat.hp).toBeLessThan(50);
    expect(mimic.hp).toBe(mimicHpBefore);
  });

  it('Salt-Bell Ward deals AoE damage, stuns, and knocks back monsters away from the cabin', () => {
    const state = enterCleanNight(306);
    expect(buildStructure(state, 8, 4, 'salt_bell').ok).toBe(true);
    startNight(state);
    state.waveQueue = [];

    const m = spawnTestMonster(state, 'mimic', 9.5, 4.5, 100);
    const startDistToCabin = Math.hypot(m.x - CABIN_BOUNDS.centerX, m.y - CABIN_BOUNDS.centerY);

    stepSimulation(state, 0.05);

    expect(m.hp).toBe(100 - 14);
    expect(m.stunTimer).toBeGreaterThan(0.7);
    const newDistToCabin = Math.hypot(m.x - CABIN_BOUNDS.centerX, m.y - CABIN_BOUNDS.centerY);
    expect(newDistToCabin).toBeGreaterThan(startDistToCabin);
  });

  it('applies Torch adjacency haste, Warmth haste, Cider fire-rate buff, and Waystone +15% range boost', () => {
    const stateChilly = enterCleanNight(307);
    stateChilly.cabin.warmth = 20;
    expect(getWarmthTier(stateChilly.cabin.warmth)).toBe('chilly');
    expect(buildStructure(stateChilly, 11, 4, 'candle').ok).toBe(true);
    startNight(stateChilly);
    stateChilly.waveQueue = [];
    spawnTestMonster(stateChilly, 'mimic', 11.5, 3.0, 500);
    stepSimulation(stateChilly, 0.05);
    const chillyCd = stateChilly.tiles[4][11].structure!.cooldown;

    const stateBuffed = enterCleanNight(308);
    stateBuffed.cabin.warmth = 85;
    stateBuffed.buffs.ciderBuff = true;
    expect(getWarmthTier(stateBuffed.cabin.warmth)).toBe('toasty');
    expect(buildStructure(stateBuffed, 11, 4, 'candle').ok).toBe(true);
    expect(buildStructure(stateBuffed, 10, 4, 'torch').ok).toBe(true);
    startNight(stateBuffed);
    stateBuffed.waveQueue = [];
    spawnTestMonster(stateBuffed, 'mimic', 11.5, 3.0, 500);
    stepSimulation(stateBuffed, 0.05);
    const buffedCd = stateBuffed.tiles[4][11].structure!.cooldown;
    expect(buffedCd).toBeLessThan(chillyCd * 0.65);

    // Restored Waystone at (15, 3) extends nearby Candle Turret (14, 3) range from 3.2 -> 3.68
    const stateWaystone = enterCleanNight(331);
    expect(buildStructure(stateWaystone, 14, 3, 'candle').ok).toBe(true);
    startNight(stateWaystone);
    stateWaystone.waveQueue = [];
    // Monster at distance 3.5 from (14.5, 3.5): out of base 3.2 range, inside 3.68 boosted range!
    const target = spawnTestMonster(stateWaystone, 'mimic', 14.5, 7.0, 200);
    target.speed = 0;
    stepSimulation(stateWaystone, 0.05);
    expect(stateWaystone.projectiles.length).toBe(0);

    // Restore Waystone and step again -> Candle now fires!
    const ws = LANDMARK_DEFS.waystone;
    expect(restoreLandmark(stateWaystone, ws.col, ws.row).ok).toBe(true);
    stepSimulation(stateWaystone, 0.05);
    expect(stateWaystone.projectiles.length).toBe(1);
  });

  it('flying Bats ignore fences while ground Hounds deal 2x fence damage and take Spiked Iron thorns', () => {
    const state = enterCleanNight(309);
    // Clear starter crops so we can enclose cabin ring [7..11] x [5..8]
    for (let r = 5; r <= 8; r++) {
      for (let c = 7; c <= 11; c++) {
        state.tiles[r][c].crop = null;
      }
    }
    const ring: Array<[number, number]> = [
      [7, 5], [8, 5], [9, 5], [10, 5], [11, 5],
      [7, 6], [11, 6],
      [11, 7],
      [7, 8], [8, 8], [10, 8], [11, 8],
      [9, 10],
    ];
    for (const [c, r] of ring) {
      expect(buildStructure(state, c, r, 'fence').ok).toBe(true);
    }
    expect(upgradeStructure(state, 9, 5).ok).toBe(true); // Lv2: 140 HP, 6 thorns

    startNight(state);
    state.waveQueue = [];

    const bat = spawnTestMonster(state, 'bat', 9.5, 4.2);
    const hound = spawnTestMonster(state, 'hound', 9.5, 4.8);

    const fence = state.tiles[5][9].structure!;
    const fenceHpBefore = fence.hp;
    const houndHpBefore = hound.hp;

    for (let i = 0; i < 20; i++) {
      stepSimulation(state, 0.05);
    }

    expect(bat.y).toBeGreaterThan(5.4);
    expect(fenceHpBefore - fence.hp).toBeGreaterThanOrEqual(20);
    expect(houndHpBefore - hound.hp).toBeGreaterThanOrEqual(6);
  });

  it('Hearth Spark deals 14 dmg at Cozy warmth and 18 dmg + 0.85 splash when Toasty, respects cooldown, and collects drops', () => {
    // Cozy (non-Toasty) single-target spark vs Wisp: 14 * 1.5 = 21 dmg
    const stateCozy = enterCleanNight(310);
    stateCozy.cabin.warmth = 50;
    startNight(stateCozy);
    stateCozy.waveQueue = [];

    const wisp = spawnTestMonster(stateCozy, 'wisp', 9.5, 4.5, 100);
    stateCozy.drops.push({ id: 999, x: 9.6, y: 4.6, embers: 7, wood: 1, stone: 0, age: 0 });
    const embersBefore = stateCozy.resources.embers;

    const first = triggerHearthSpark(stateCozy, 9.5, 4.5);
    expect(first).toEqual({ ok: true, reason: 'spark_fired' });
    expect(stateCozy.sparkCooldown).toBeCloseTo(SPARK_COOLDOWN, 2);
    expect(stateCozy.drops.length).toBe(0);
    expect(stateCozy.resources.embers).toBe(embersBefore + 7);

    const rapid = triggerHearthSpark(stateCozy, 9.5, 4.5);
    expect(rapid).toEqual({ ok: false, reason: 'cooldown' });

    for (let i = 0; i < 15; i++) stepSimulation(stateCozy, 0.05);
    expect(100 - wisp.hp).toBe(21);
    expect(collectDropsNear(stateCozy, 9.5, 4.5)).toBe(0);

    // Toasty Empowered Spark: 18 dmg + 0.85-tile splash hits both nearby imps!
    const stateToasty = enterCleanNight(332);
    stateToasty.cabin.warmth = 85;
    startNight(stateToasty);
    stateToasty.waveQueue = [];

    const imp1 = spawnTestMonster(stateToasty, 'imp', 9.5, 4.5, 100);
    const imp2 = spawnTestMonster(stateToasty, 'imp', 9.9, 4.6, 100);
    imp1.speed = 0;
    imp2.speed = 0;

    expect(triggerHearthSpark(stateToasty, 9.5, 4.5)).toEqual({ ok: true, reason: 'spark_fired' });
    for (let i = 0; i < 15; i++) stepSimulation(stateToasty, 0.05);
    expect(100 - imp1.hp).toBe(18);
    expect(100 - imp2.hp).toBe(18);
  });

  it('Stag Boss summons a Wisp every 8s and defeating it on Night 7 unlocks trophy', () => {
    const state = enterCleanNight(311);
    state.day = 7;
    startNight(state);
    state.waveQueue = [];

    const boss = spawnTestMonster(state, 'stag_boss', 9.5, 2.5, 500);
    for (let i = 0; i < 164; i++) {
      stepSimulation(state, 0.05);
      boss.y = 2.5;
    }

    expect(state.monsters.some((m) => m.type === 'wisp')).toBe(true);

    expect(buildStructure(state, 8, 3, 'lantern_spire').ok).toBe(true);
    expect(buildStructure(state, 10, 3, 'lantern_spire').ok).toBe(true);
    boss.hp = 20;
    for (const m of state.monsters) {
      if (m.type === 'wisp') m.hp = 10;
    }
    for (let i = 0; i < 60; i++) {
      stepSimulation(state, 0.05);
      if (state.phase !== 'night') break;
    }

    expect(state.phase).toBe('dawn_summary');
    expect(state.lastDawnSummary?.bossDefeated).toBe(true);
    expect(state.trophyUnlocked).toBe(true);
  });

  it('Cabin Tier 4 auto-fires golden ward sparks and Bramble Zoomies swipes monsters', () => {
    const state = enterCleanNight(312);
    state.cabin.level = 4;
    state.buffs.catZoomies = true;
    startNight(state);
    state.waveQueue = [];

    const mimic = spawnTestMonster(state, 'mimic', 8.6, 8.2, 95);
    for (let i = 0; i < 35; i++) {
      stepSimulation(state, 0.05);
    }

    expect(mimic.hp).toBeLessThan(70);
  });

  it('supports nightPaused tactical pause, Harvest Moon +50% ember drops, and forgiving defeat recovery', () => {
    const state = createInitialState(313);
    skipOnboarding(state);
    state.dayPaused = true;
    state.dayTimeLeft = 0.2;
    stepSimulation(state, 0.25);
    expect(state.phase).toBe('day');

    state.dayPaused = false;
    stepSimulation(state, 0.25);
    expect(state.phase).toBe('night');

    // Night pause freezes elapsed time and monster movement
    state.nightPaused = true;
    state.waveQueue = [];
    const imp = spawnTestMonster(state, 'imp', 9.5, 3.0);
    stepSimulation(state, 0.2);
    expect(state.nightStats.elapsed).toBe(0);
    expect(imp.y).toBe(3.0);
    state.nightPaused = false;

    // Simulate defeat at cabin
    state.resources.embers = 50;
    state.cabin.hp = 5;
    state.monsters = [];
    spawnTestMonster(state, 'mimic', CABIN_BOUNDS.centerX, CABIN_BOUNDS.maxRow + 0.1);
    stepSimulation(state, 0.1);

    expect(state.phase).toBe('dawn_summary');
    expect(state.lastDawnSummary?.survived).toBe(false);
    expect(state.day).toBe(1);
    expect(state.cabin.hp).toBe(50);
    expect(state.resources.embers).toBe(40);
    expect(
      state.tiles[STARTER_TORCH_COORD.row][STARTER_TORCH_COORD.col].structure?.type,
    ).toBe('torch');

    // Harvest Moon (Night 10): +50% Ember drops (Imp 4 -> 6)
    const stateHarvest = enterCleanNight(333);
    stateHarvest.day = 10;
    startNight(stateHarvest);
    expect(stateHarvest.nightModifier).toBe('harvest_moon');
    stateHarvest.waveQueue = [];
    spawnTestMonster(stateHarvest, 'imp', 9.5, 4.5, 10);
    expect(triggerHearthSpark(stateHarvest, 9.5, 4.5).ok).toBe(true);
    for (let i = 0; i < 20; i++) {
      stepSimulation(stateHarvest, 0.05);
      if (stateHarvest.phase !== 'night') break;
    }
    expect(stateHarvest.nightStats.embersCollected).toBe(6);
  });

  it('computes typed dynamic night light sources including cabin, structures, landmarks, Moonblooms, and projectiles', () => {
    const state = enterCleanNight(314);
    state.cabin.warmth = 80; // Toasty -> 5.2 radius
    state.tiles[8][8].crop = {
      type: 'moonbloom',
      growth: 2,
      maxGrowth: 2,
      watered: true,
      wateredBonus: true,
    };
    const ws = LANDMARK_DEFS.waystone;
    expect(restoreLandmark(state, ws.col, ws.row).ok).toBe(true);

    const lights = getLightSources(state);
    expect(lights[0]).toMatchObject({ sourceKind: 'cabin', radius: 5.2 });
    expect(lights.some((l) => l.sourceKind === 'structure')).toBe(true);
    expect(lights.some((l) => l.sourceKind === 'crop' && l.radius === 2.0)).toBe(true);
    expect(lights.some((l) => l.sourceKind === 'landmark' && l.radius === ws.lightRadius)).toBe(
      true,
    );
  });

  it('slows monsters near mature Moonblooms and under Warding Incense, and respects 2x nightSpeed', () => {
    const stateBase = enterCleanNight(315);
    startNight(stateBase);
    stateBase.waveQueue = [];
    const mBase = spawnTestMonster(stateBase, 'imp', 9.5, 2.5);
    for (let i = 0; i < 10; i++) stepSimulation(stateBase, 0.05);
    const distBase = mBase.y - 2.5;

    const stateSlowed = enterCleanNight(316);
    stateSlowed.buffs.incenseBuff = true;
    stateSlowed.tiles[3][8].crop = {
      type: 'moonbloom',
      growth: 2,
      maxGrowth: 2,
      watered: true,
      wateredBonus: true,
    };
    startNight(stateSlowed);
    stateSlowed.waveQueue = [];
    const mSlow = spawnTestMonster(stateSlowed, 'imp', 9.5, 2.5);
    for (let i = 0; i < 10; i++) stepSimulation(stateSlowed, 0.05);
    const distSlow = mSlow.y - 2.5;

    expect(distSlow).toBeLessThan(distBase * 0.7);

    const stateFast = enterCleanNight(317);
    stateFast.nightSpeed = 2;
    startNight(stateFast);
    stateFast.waveQueue = [];
    spawnTestMonster(stateFast, 'imp', 9.5, 2.5);
    stepSimulation(stateFast, 0.05);
    expect(stateFast.nightStats.elapsed).toBeCloseTo(0.1, 4);
  });

  it('guards stepSimulation against NaN, Infinity, and negative dt without corrupting state', () => {
    const state = enterCleanNight(318);
    const dayTimeBefore = state.dayTimeLeft;
    stepSimulation(state, Number.NaN);
    stepSimulation(state, Number.POSITIVE_INFINITY);
    stepSimulation(state, Number.NEGATIVE_INFINITY);
    stepSimulation(state, -5);
    expect(state.dayTimeLeft).toBe(dayTimeBefore);

    startNight(state);
    state.waveQueue = [];
    const imp = spawnTestMonster(state, 'imp', 9.5, 3.0);
    stepSimulation(state, Number.NaN);
    stepSimulation(state, Number.POSITIVE_INFINITY);
    expect(Number.isFinite(state.nightStats.elapsed)).toBe(true);
    expect(state.nightStats.elapsed).toBe(0);
    expect(Number.isFinite(imp.x)).toBe(true);
    expect(Number.isFinite(imp.y)).toBe(true);
  });

  it('applies 50% CC resistance to Stag Boss vs Salt-Bell Ward and never knocks ground monsters into fence tiles', () => {
    const stateMimic = enterCleanNight(319);
    expect(buildStructure(stateMimic, 8, 4, 'salt_bell').ok).toBe(true);
    startNight(stateMimic);
    stateMimic.waveQueue = [];
    const mimic = spawnTestMonster(stateMimic, 'mimic', 9.5, 4.5, 200);
    mimic.speed = 0;
    const mimicStartY = mimic.y;
    stepSimulation(stateMimic, 0.05);

    const stateBoss = enterCleanNight(320);
    expect(buildStructure(stateBoss, 8, 4, 'salt_bell').ok).toBe(true);
    startNight(stateBoss);
    stateBoss.waveQueue = [];
    const boss = spawnTestMonster(stateBoss, 'stag_boss', 9.5, 4.5, 500);
    boss.speed = 0;
    const bossStartY = boss.y;
    stepSimulation(stateBoss, 0.05);

    expect(boss.stunTimer).toBeCloseTo(mimic.stunTimer * 0.5, 4);
    expect(bossStartY - boss.y).toBeCloseTo((mimicStartY - mimic.y) * 0.5, 4);

    const stateFenceKb = enterCleanNight(321);
    expect(buildStructure(stateFenceKb, 9, 3, 'fence').ok).toBe(true);
    expect(buildStructure(stateFenceKb, 8, 4, 'salt_bell').ok).toBe(true);
    startNight(stateFenceKb);
    stateFenceKb.waveQueue = [];
    const blockerTest = spawnTestMonster(stateFenceKb, 'mimic', 9.5, 4.15, 200);
    stepSimulation(stateFenceKb, 0.05);
    expect(Math.floor(blockerTest.y)).toBeGreaterThanOrEqual(4);
  });

  it('blocks building on tile corners occupied by a monster, formats ✨/🪵/🪨 in drop_collect, and summons Boss wisps outside Cabin', () => {
    const state = enterCleanNight(322);
    startNight(state);
    state.waveQueue = [];

    spawnTestMonster(state, 'imp', 8.01, 4.01);
    expect(canBuildAt(state, 8, 4, 'fence')).toEqual({ ok: false, reason: 'monster_present' });

    drainEvents(state);
    state.drops.push({ id: 888, x: 9.5, y: 4.5, embers: 8, wood: 1, stone: 2, age: 0 });
    expect(collectDropsNear(state, 9.5, 4.5)).toBe(1);
    const dropEvent = drainEvents(state).find((e) => e.kind === 'drop_collect');
    expect(dropEvent?.text).toContain('+8✨');
    expect(dropEvent?.text).toContain('+1🪵');
    expect(dropEvent?.text).toContain('+2🪨');

    state.monsters = [];
    const boss = spawnTestMonster(state, 'stag_boss', CABIN_BOUNDS.centerX, CABIN_BOUNDS.minRow - 0.15, 1000);
    for (let summons = 0; summons < 6; summons++) {
      boss.summonTimer = 0.02;
      boss.x = CABIN_BOUNDS.centerX;
      boss.y = CABIN_BOUNDS.minRow - 0.15;
      stepSimulation(state, 0.05);
    }
    const wisps = state.monsters.filter((m) => m.type === 'wisp');
    expect(wisps.length).toBeGreaterThanOrEqual(6);
    for (const w of wisps) {
      const insideCabin =
        w.x >= CABIN_BOUNDS.minCol &&
        w.x <= CABIN_BOUNDS.maxCol &&
        w.y >= CABIN_BOUNDS.minRow &&
        w.y <= CABIN_BOUNDS.maxRow;
      expect(insideCabin).toBe(false);
    }
  });
});
