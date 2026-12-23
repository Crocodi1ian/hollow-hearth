import { describe, expect, it } from 'vitest';
import { createInitialState, MONSTER_DEFS, SPARK_COOLDOWN } from '../src/game/config.ts';
import {
  buildStructure,
  canBuildAt,
  collectDropsNear,
  drainEvents,
  getLightSources,
  getWarmthTier,
  startNight,
  stepSimulation,
  triggerHearthSpark,
  upgradeStructure,
} from '../src/game/simulation.ts';
import { Monster, MonsterType } from '../src/game/types.ts';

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
  state.resources = { wood: 300, stone: 300, embers: 300 };
  state.cabin.level = 2;
  // Clear interior obstacles for deterministic tests
  for (let r = 1; r < 10; r++) {
    for (let c = 1; c < 8; c++) {
      state.tiles[r][c].obstacle = null;
    }
  }
  return state;
}

describe('night combat, towers, monsters, boss & lighting', () => {
  it('Candle Turret fires bolts and defeats an Imp, dropping Embers', () => {
    const state = enterCleanNight(301);
    expect(buildStructure(state, 3, 2, 'candle').ok).toBe(true);
    startNight(state);
    state.waveQueue = [];

    spawnTestMonster(state, 'imp', 4.5, 2.2, 25);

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
    expect(buildStructure(state, 3, 2, 'pumpkin_cannon').ok).toBe(true);
    startNight(state);
    state.waveQueue = [];

    const m1 = spawnTestMonster(state, 'mimic', 4.5, 2.3, 95);
    const m2 = spawnTestMonster(state, 'mimic', 4.9, 2.5, 95);

    for (let i = 0; i < 20; i++) {
      stepSimulation(state, 0.05);
    }

    // Both mimics should have taken splash damage from the first mortar
    expect(m1.hp).toBeLessThan(95);
    expect(m2.hp).toBeLessThan(95);
  });

  it('Bramble Snare pulses AoE damage and slows nearby monsters', () => {
    const state = enterCleanNight(303);
    expect(buildStructure(state, 3, 2, 'bramble_snare').ok).toBe(true);
    startNight(state);
    state.waveQueue = [];

    const m = spawnTestMonster(state, 'mimic', 4.4, 2.5, 95);
    stepSimulation(state, 0.05);

    expect(m.hp).toBe(95 - 6);
    expect(m.slowAmount).toBeCloseTo(0.4, 2);
    expect(m.slowTimer).toBeGreaterThan(2.0);
  });

  it('Lantern Spire deals 1.5x weakness damage to Wisps while non-lantern attacks suffer 25% resistance', () => {
    // Non-lantern Candle vs Wisp
    const stateA = enterCleanNight(304);
    expect(buildStructure(stateA, 3, 2, 'candle').ok).toBe(true);
    startNight(stateA);
    stateA.waveQueue = [];
    const wispA = spawnTestMonster(stateA, 'wisp', 4.2, 2.5, 200);
    // Let exactly 1 bolt fire and land
    stepSimulation(stateA, 0.05);
    stateA.tiles[2][3].structure!.cooldown = 99;
    for (let i = 0; i < 15; i++) stepSimulation(stateA, 0.05);
    // 9 * 0.75 = 6.75 -> rounded 7
    expect(200 - wispA.hp).toBe(7);

    // Lantern Spire vs Wisp
    const stateB = enterCleanNight(305);
    expect(buildStructure(stateB, 3, 2, 'lantern_spire').ok).toBe(true);
    startNight(stateB);
    stateB.waveQueue = [];
    const wispB = spawnTestMonster(stateB, 'wisp', 4.2, 2.5, 200);
    stepSimulation(stateB, 0.05);
    stateB.tiles[2][3].structure!.cooldown = 99;
    for (let i = 0; i < 15; i++) stepSimulation(stateB, 0.05);
    // 22 * 1.5 = 33
    expect(200 - wispB.hp).toBe(33);
  });

  it('Salt-Bell Ward deals AoE damage, stuns, and knocks back monsters away from the cabin', () => {
    const state = enterCleanNight(306);
    expect(buildStructure(state, 3, 2, 'salt_bell').ok).toBe(true);
    startNight(state);
    state.waveQueue = [];

    const m = spawnTestMonster(state, 'mimic', 4.5, 2.5, 100);
    const startDistToCabin = Math.hypot(m.x - 4.5, m.y - 5.0);

    stepSimulation(state, 0.05);

    expect(m.hp).toBe(100 - 14);
    expect(m.stunTimer).toBeGreaterThan(0.7);
    const newDistToCabin = Math.hypot(m.x - 4.5, m.y - 5.0);
    expect(newDistToCabin).toBeGreaterThan(startDistToCabin);
  });

  it('applies Torch adjacency haste, Warmth haste, and Cider fire-rate buff to tower cooldowns', () => {
    const stateChilly = enterCleanNight(307);
    stateChilly.cabin.warmth = 20; // Chilly: -10%
    expect(getWarmthTier(stateChilly.cabin.warmth)).toBe('chilly');
    expect(buildStructure(stateChilly, 6, 2, 'candle').ok).toBe(true);
    startNight(stateChilly);
    stateChilly.waveQueue = [];
    spawnTestMonster(stateChilly, 'mimic', 6.5, 1.5, 500);
    stepSimulation(stateChilly, 0.05);
    const chillyCd = stateChilly.tiles[2][6].structure!.cooldown;

    const stateBuffed = enterCleanNight(308);
    stateBuffed.cabin.warmth = 85; // Toasty: +15%
    stateBuffed.buffs.ciderBuff = true; // Cider: +25%
    expect(getWarmthTier(stateBuffed.cabin.warmth)).toBe('toasty');
    expect(buildStructure(stateBuffed, 6, 2, 'candle').ok).toBe(true);
    expect(buildStructure(stateBuffed, 5, 2, 'torch').ok).toBe(true); // Adjacent Torch: +15%
    startNight(stateBuffed);
    stateBuffed.waveQueue = [];
    spawnTestMonster(stateBuffed, 'mimic', 6.5, 1.5, 500);
    stepSimulation(stateBuffed, 0.05);
    const buffedCd = stateBuffed.tiles[2][6].structure!.cooldown;

    // Buffed tower fires dramatically faster (shorter cooldown)
    expect(buffedCd).toBeLessThan(chillyCd * 0.65);
  });

  it('flying Bats ignore fences while ground Hounds deal 2x fence damage and take Spiked Iron thorns', () => {
    const state = enterCleanNight(309);
    state.tiles[6][3].crop = null;
    state.tiles[6][5].crop = null;
    // Wall off North approach with Lv2 Spiked Iron Fence at (4,3)
    expect(buildStructure(state, 4, 3, 'fence').ok).toBe(true);
    expect(upgradeStructure(state, 4, 3).ok).toBe(true); // Lv2: 140 HP, 6 thorns
    // Wall flanking tiles so Hound targets (4,3)
    expect(buildStructure(state, 3, 3, 'fence').ok).toBe(true);
    expect(buildStructure(state, 5, 3, 'fence').ok).toBe(true);
    expect(buildStructure(state, 2, 3, 'fence').ok).toBe(true);
    expect(buildStructure(state, 6, 3, 'fence').ok).toBe(true);
    expect(buildStructure(state, 2, 4, 'fence').ok).toBe(true);
    expect(buildStructure(state, 6, 4, 'fence').ok).toBe(true);
    expect(buildStructure(state, 6, 5, 'fence').ok).toBe(true);
    expect(buildStructure(state, 2, 6, 'fence').ok).toBe(true);
    expect(buildStructure(state, 3, 6, 'fence').ok).toBe(true);
    expect(buildStructure(state, 5, 6, 'fence').ok).toBe(true);
    expect(buildStructure(state, 6, 6, 'fence').ok).toBe(true);
    expect(buildStructure(state, 4, 8, 'fence').ok).toBe(true);

    startNight(state);
    state.waveQueue = [];

    // Bat starts north of the fence and flies right over it toward the cabin
    const bat = spawnTestMonster(state, 'bat', 4.5, 2.2);
    // Hound starts right against fence (4,3)
    const hound = spawnTestMonster(state, 'hound', 4.5, 2.8);

    const fence = state.tiles[3][4].structure!;
    const fenceHpBefore = fence.hp;
    const houndHpBefore = hound.hp;

    for (let i = 0; i < 20; i++) {
      stepSimulation(state, 0.05);
    }

    // Bat flew south past row 3.5 directly toward cabin
    expect(bat.y).toBeGreaterThan(3.4);
    // Hound hit fence for 2x damage (10 * 2 = 20) and suffered 6 thorns reflection
    expect(fenceHpBefore - fence.hp).toBeGreaterThanOrEqual(20);
    expect(houndHpBefore - hound.hp).toBeGreaterThanOrEqual(6);
  });

  it('Hearth Spark respects cooldown, targets nearest monster, deals 1.5x to Wisps, and collects drops', () => {
    const state = enterCleanNight(310);
    startNight(state);
    state.waveQueue = [];

    const wisp = spawnTestMonster(state, 'wisp', 4.5, 2.5, 100);
    state.drops.push({ id: 999, x: 4.6, y: 2.6, embers: 7, wood: 1, stone: 0, age: 0 });
    const embersBefore = state.resources.embers;

    const first = triggerHearthSpark(state, 4.5, 2.5);
    expect(first).toEqual({ ok: true, reason: 'spark_fired' });
    expect(state.sparkCooldown).toBeCloseTo(SPARK_COOLDOWN, 2);
    expect(state.drops.length).toBe(0);
    expect(state.resources.embers).toBe(embersBefore + 7);

    // Immediate rapid second tap respects cooldown
    const rapid = triggerHearthSpark(state, 4.5, 2.5);
    expect(rapid).toEqual({ ok: false, reason: 'cooldown' });

    // Let spark projectile impact wisp: 14 * 1.5 = 21 dmg
    for (let i = 0; i < 15; i++) {
      stepSimulation(state, 0.05);
    }
    expect(100 - wisp.hp).toBe(21);
    expect(collectDropsNear(state, 4.5, 2.5)).toBe(0);
  });

  it('Stag Boss summons a Wisp every 8s and defeating it on Night 7 unlocks trophy', () => {
    const state = enterCleanNight(311);
    state.day = 7;
    startNight(state);
    state.waveQueue = [];

    const boss = spawnTestMonster(state, 'stag_boss', 4.5, 1.5, 500);
    // Step 8.2s so boss summons a wisp
    for (let i = 0; i < 164; i++) {
      stepSimulation(state, 0.05);
      // Keep boss alive & away from cabin for summon check
      boss.y = 1.5;
    }

    expect(state.monsters.some((m) => m.type === 'wisp')).toBe(true);

    // Now finish off remaining monsters cleanly via Hearth Sparks / Lantern Spires
    expect(buildStructure(state, 3, 2, 'lantern_spire').ok).toBe(true);
    expect(buildStructure(state, 5, 2, 'lantern_spire').ok).toBe(true);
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

    const mimic = spawnTestMonster(state, 'mimic', 3.6, 6.2, 95);
    for (let i = 0; i < 35; i++) {
      stepSimulation(state, 0.05);
    }

    // Both Tier 4 ward spark and Bramble swipe should have damaged the mimic
    expect(mimic.hp).toBeLessThan(70);
  });

  it('auto-starts Night when Day timer runs out unless paused, and forgivingly recovers on defeat', () => {
    const state = createInitialState(313);
    state.dayPaused = true;
    state.dayTimeLeft = 0.2;
    stepSimulation(state, 0.25);
    expect(state.phase).toBe('day');

    state.dayPaused = false;
    stepSimulation(state, 0.25);
    expect(state.phase).toBe('night');

    // Simulate defeat at cabin
    state.resources.embers = 50;
    state.cabin.hp = 5;
    state.waveQueue = [];
    spawnTestMonster(state, 'mimic', 4.5, 5.8);
    stepSimulation(state, 0.1);

    expect(state.phase).toBe('dawn_summary');
    expect(state.lastDawnSummary?.survived).toBe(false);
    expect(state.day).toBe(1); // retries Night 1
    expect(state.cabin.hp).toBe(50); // 50% of 100
    expect(state.resources.embers).toBe(40); // lost 20% = 10 (<= max 15)
    // Pre-built starter torch is still intact!
    expect(state.tiles[5][2].structure?.type).toBe('torch');
  });

  it('computes dynamic night light sources from Cabin warmth, structures, mature Moonblooms, and projectiles', () => {
    const state = enterCleanNight(314);
    state.cabin.warmth = 80; // Toasty -> 4.4 radius
    state.tiles[6][3].crop = {
      type: 'moonbloom',
      growth: 2,
      maxGrowth: 2,
      watered: true,
      wateredBonus: true,
    };
    const lights = getLightSources(state);

    // Cabin light + starter torch + mature moonbloom
    expect(lights.length).toBeGreaterThanOrEqual(3);
    expect(lights[0].radius).toBeCloseTo(4.4, 2);
    expect(lights.some((l) => l.radius === 2.0)).toBe(true);
  });

  it('slows monsters near mature Moonblooms and under Warding Incense, and respects 2x nightSpeed', () => {
    const stateBase = enterCleanNight(315);
    startNight(stateBase);
    stateBase.waveQueue = [];
    const mBase = spawnTestMonster(stateBase, 'imp', 4.5, 1.5);
    for (let i = 0; i < 10; i++) stepSimulation(stateBase, 0.05);
    const distBase = mBase.y - 1.5;

    const stateSlowed = enterCleanNight(316);
    stateSlowed.buffs.incenseBuff = true;
    stateSlowed.tiles[2][3].crop = {
      type: 'moonbloom',
      growth: 2,
      maxGrowth: 2,
      watered: true,
      wateredBonus: true,
    };
    startNight(stateSlowed);
    stateSlowed.waveQueue = [];
    const mSlow = spawnTestMonster(stateSlowed, 'imp', 4.5, 1.5);
    for (let i = 0; i < 10; i++) stepSimulation(stateSlowed, 0.05);
    const distSlow = mSlow.y - 1.5;

    expect(distSlow).toBeLessThan(distBase * 0.7);

    // 2x night speed advances elapsed time twice as fast
    const stateFast = enterCleanNight(317);
    stateFast.nightSpeed = 2;
    startNight(stateFast);
    stateFast.waveQueue = [];
    spawnTestMonster(stateFast, 'imp', 4.5, 1.5);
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
    const imp = spawnTestMonster(state, 'imp', 4.5, 2.0);
    stepSimulation(state, Number.NaN);
    stepSimulation(state, Number.POSITIVE_INFINITY);
    expect(Number.isFinite(state.nightStats.elapsed)).toBe(true);
    expect(state.nightStats.elapsed).toBe(0);
    expect(Number.isFinite(imp.x)).toBe(true);
    expect(Number.isFinite(imp.y)).toBe(true);
  });

  it('applies 50% CC resistance to Stag Boss vs Salt-Bell Ward and never knocks ground monsters into fence tiles', () => {
    // Compare mimic vs stag_boss hit by identical Lv1 Salt-Bell Ward
    const stateMimic = enterCleanNight(319);
    expect(buildStructure(stateMimic, 3, 2, 'salt_bell').ok).toBe(true);
    startNight(stateMimic);
    stateMimic.waveQueue = [];
    const mimic = spawnTestMonster(stateMimic, 'mimic', 4.5, 2.5, 200);
    mimic.speed = 0;
    const mimicStartY = mimic.y;
    stepSimulation(stateMimic, 0.05);

    const stateBoss = enterCleanNight(320);
    expect(buildStructure(stateBoss, 3, 2, 'salt_bell').ok).toBe(true);
    startNight(stateBoss);
    stateBoss.waveQueue = [];
    const boss = spawnTestMonster(stateBoss, 'stag_boss', 4.5, 2.5, 500);
    boss.speed = 0;
    const bossStartY = boss.y;
    stepSimulation(stateBoss, 0.05);

    expect(boss.stunTimer).toBeCloseTo(mimic.stunTimer * 0.5, 4);
    expect(bossStartY - boss.y).toBeCloseTo((mimicStartY - mimic.y) * 0.5, 4);

    // Knockback must not push a ground monster into a fence tile behind it
    const stateFenceKb = enterCleanNight(321);
    expect(buildStructure(stateFenceKb, 4, 1, 'fence').ok).toBe(true);
    expect(buildStructure(stateFenceKb, 3, 2, 'salt_bell').ok).toBe(true);
    startNight(stateFenceKb);
    stateFenceKb.waveQueue = [];
    const blockerTest = spawnTestMonster(stateFenceKb, 'mimic', 4.5, 2.15, 200);
    stepSimulation(stateFenceKb, 0.05);
    // Fence occupies row 1 ([1, 2)); monster must remain outside row 1 (y >= 2.0)
    expect(Math.floor(blockerTest.y)).toBeGreaterThanOrEqual(2);
  });

  it('blocks building on tile corners occupied by a monster, formats Wood/Stone in drop_collect, and summons Boss wisps outside Cabin', () => {
    const state = enterCleanNight(322);
    startNight(state);
    state.waveQueue = [];

    // Monster at extreme corner of tile (3, 2): distance to (3.5, 2.5) is ~0.69 > 0.65
    spawnTestMonster(state, 'imp', 3.01, 2.01);
    expect(canBuildAt(state, 3, 2, 'fence')).toEqual({ ok: false, reason: 'monster_present' });

    // drop_collect event text includes Wood & Stone when present
    drainEvents(state);
    state.drops.push({ id: 888, x: 4.5, y: 2.5, embers: 8, wood: 1, stone: 2, age: 0 });
    expect(collectDropsNear(state, 4.5, 2.5)).toBe(1);
    const dropEvent = drainEvents(state).find((e) => e.kind === 'drop_collect');
    expect(dropEvent?.text).toContain('+8E');
    expect(dropEvent?.text).toContain('Wood');
    expect(dropEvent?.text).toContain('Stone');

    // Stag Boss right against cabin edge summons Wisps strictly outside Cabin rect [3,6] x [4,6]
    state.monsters = [];
    const boss = spawnTestMonster(state, 'stag_boss', 4.5, 3.85, 1000);
    for (let summons = 0; summons < 6; summons++) {
      boss.summonTimer = 0.02;
      boss.x = 4.5;
      boss.y = 3.85;
      stepSimulation(state, 0.05);
    }
    const wisps = state.monsters.filter((m) => m.type === 'wisp');
    expect(wisps.length).toBeGreaterThanOrEqual(6);
    for (const w of wisps) {
      const insideCabin = w.x >= 3 && w.x <= 6 && w.y >= 4 && w.y <= 6;
      expect(insideCabin).toBe(false);
    }
  });
});
