import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '../src/content/index.ts';
import { SimulationEventBus } from '../src/core/events.ts';
import type { BuildingId, CommandResult, EntityId } from '../src/core/types.ts';
import { SimulationEngine } from '../src/sim/engine.ts';
import {
  createFlatTestWorld,
  createInitialSimState,
  type BuildingEntity,
  type DawnSummary,
  type SimState,
  type SimSystemBundle,
} from '../src/sim/state.ts';
import {
  castHearthSpark,
  collectDropsNear,
  stepCombat,
} from '../src/sim/systems/combatSystem.ts';
import {
  collectWardEmitters,
  discoverNearbyShrines,
  stepFog,
} from '../src/sim/systems/fogSystem.ts';
import {
  buildWaveForecast,
  startNightWave,
  stepWaveSpawning,
} from '../src/sim/systems/waveSystem.ts';

function ok(entityId?: EntityId): CommandResult {
  return entityId !== undefined ? { ok: true, reason: 'ok', entityId } : { ok: true, reason: 'ok' };
}

function addBuilding(
  state: SimState,
  defId: BuildingId,
  tx: number,
  ty: number,
  level = 1,
  overbright = false,
): BuildingEntity {
  const def = DEFAULT_CONTENT.buildings.get(defId);
  const id = state.nextEntityId++;
  const b: BuildingEntity = {
    id,
    defId,
    tx,
    ty,
    width: def.size[0],
    height: def.size[1],
    level,
    hp: def.maxHp,
    maxHp: def.maxHp,
    ruined: false,
    constructionProgress: 1,
    overbright,
    cooldown: 0,
    lastAngle: 0,
    pulseTimer: 0,
    targeting: 'closest',
    assignedVillagerIds: [],
  };
  state.buildings.set(id, b);
  state.wardFieldDirty = true;
  state.lightsDirty = true;
  return b;
}

function createFogTestState(seed = 'FOG-TEST') {
  const world = createFlatTestWorld(64, 64, seed);
  const state = createInitialSimState(world, DEFAULT_CONTENT, {
    seed,
    mapSize: 64,
    difficulty: 'standard_hearth',
    peacefulMode: false,
    startPreset: 'lone_cabin',
  });
  state.paused = false;
  const bus = new SimulationEventBus();
  return { world, state, bus };
}

function createStubSystemsForFog(): SimSystemBundle {
  return {
    stepTime: () => 'none',
    onDayStart: () => {},
    resolveDawn: (state, _c, _b, survived): DawnSummary => ({
      nightNumber: state.day,
      survived,
      monstersDefeated: 0,
      embersEarned: 0,
      timberBonus: 0,
      stoneBonus: 0,
      cropsMatured: 0,
      buildingsRepaired: 0,
      cozinessDelta: 0,
      reclaimedPct: state.reclaimedPct,
      bossDefeated: false,
    }),
    ringDuskBell: () => ok(),
    dismissDawnSummary: () => ok(),
    computeOnboardingPointer: () => null,
    tendTile: () => ok(),
    clearObstacle: () => ok(),
    buySeed: () => ok(),
    stepFarmingDaily: () => 0,
    placeBuilding: () => ok(),
    upgradeBuilding: () => ok(),
    repairBuilding: () => ok(),
    salvageBuilding: () => ok(),
    setTowerTargeting: () => ok(),
    stepBuildingAutoRepair: () => 0,
    stepEconomy1Hz: () => {},
    stokeHearth: () => ok(),
    upgradeCabin: () => ok(),
    craftRecipe: () => ok(),
    useCraftedItem: () => ok(),
    stepVillagers: () => {},
    welcomeVisitor: () => ok(),
    assignVillagerJob: () => ok(),
    assignVillagerHome: () => ok(),
    stepSchedules: () => {},
    stepRelationships1Hz: () => {},
    chatVillager: () => ok(),
    giftVillager: () => ok(),
    completeFavor: () => ok(),
    stepPets: () => {},
    petCompanion: () => ok(),
    treatCompanion: () => ok(),
    adoptPet: () => ok(),
    stepOnboarding: () => {},
    skipOnboarding: () => ok(),
    restartOnboarding: () => ok(),
    stepProgression1Hz: () => {},
    cleanseShrine: () => ok(),
    useShrineBlessing: () => ok(),
    lightGrandLighthouse: (state) => {
      state.lighthouseLit = true;
      return ok();
    },
    stepFog,
    buildWaveForecast,
    startNightWave,
    stepCombat,
    castHearthSpark,
    collectDropsNear,
  };
}

describe('Dual-Layer Fog Orchestration, Ward Aggregation & Reclamation', () => {
  it('aggregates Cabin Warmth tiers, Hearth Beacons, Lantern Spires, Overbright (+2), Cleansed Shrines, and Grand Lighthouse', () => {
    const { state } = createFogTestState('WARD-AGG');

    // Cabin T1: base radius 11; Toasty warmth (85) adds +2 -> 13
    state.cabinWarmth = 85;
    let emitters = collectWardEmitters(state, DEFAULT_CONTENT);
    const cabinToasty = emitters[0];
    expect(cabinToasty.radius).toBe(13);

    // Cozy warmth (50) -> base 11
    state.cabinWarmth = 50;
    emitters = collectWardEmitters(state, DEFAULT_CONTENT);
    expect(emitters[0].radius).toBe(11);

    // Chilly warmth (20) -> 10
    state.cabinWarmth = 20;
    emitters = collectWardEmitters(state, DEFAULT_CONTENT);
    expect(emitters[0].radius).toBe(10);

    // Hearth Beacon baseline (8) vs Lanternsmith Overbright (+2 -> 10)
    const beacon = addBuilding(state, 'hearth_beacon', 42, 32, 1, false);
    addBuilding(state, 'lantern_spire', 20, 32, 1, false);
    emitters = collectWardEmitters(state, DEFAULT_CONTENT);
    expect(emitters.find((e) => e.x === 42.5 && e.y === 32.5)?.radius).toBe(8);
    expect(emitters.find((e) => e.x === 20.5 && e.y === 32.5)?.radius).toBe(11);

    beacon.overbright = true;
    emitters = collectWardEmitters(state, DEFAULT_CONTENT);
    expect(emitters.find((e) => e.x === 42.5 && e.y === 32.5)?.radius).toBe(10);

    // Global Warding Incense also grants +2 Overbright to Lantern Spire
    state.buffs.incenseNightsLeft = 1;
    emitters = collectWardEmitters(state, DEFAULT_CONTENT);
    expect(emitters.find((e) => e.x === 20.5 && e.y === 32.5)?.radius).toBe(13);

    // Cleansed Shrine adds its fogPushRadius emitter
    const stump = state.shrines.get('hollow_hearth_stump')!;
    stump.cleansed = true;
    emitters = collectWardEmitters(state, DEFAULT_CONTENT);
    const shrineEmitter = emitters.find((e) => e.x === stump.tx + 0.5 && e.y === stump.ty + 0.5);
    expect(shrineEmitter?.radius).toBe(DEFAULT_CONTENT.shrines.get('hollow_hearth_stump').fogPushRadius);

    // Grand Lighthouse emits full-island banishment radius
    state.lighthouseLit = true;
    emitters = collectWardEmitters(state, DEFAULT_CONTENT);
    expect(emitters.some((e) => e.radius >= 64)).toBe(true);
  });

  it('runs BOTH erodeIslandMiasma and stepSeaFogDiffusion strictly at 4 Hz and emits fog:reclaimed', () => {
    const { world, state, bus } = createFogTestState('FOUR-HZ-STRICT');

    let erodeCalls = 0;
    let diffuseCalls = 0;
    const origErode = world.erodeIslandMiasma.bind(world);
    const origDiffuse = world.stepSeaFogDiffusion.bind(world);
    world.erodeIslandMiasma = (dt) => {
      erodeCalls++;
      return origErode(dt);
    };
    world.stepSeaFogDiffusion = (...args) => {
      diffuseCalls++;
      return origDiffuse(...args);
    };

    // Calling stepFog with runDiffusionTick=false MUST execute neither erosion nor diffusion
    stepFog(state, DEFAULT_CONTENT, bus, 1 / 60, false);
    expect(erodeCalls).toBe(0);
    expect(diffuseCalls).toBe(0);

    // Place an Overbright Hearth Beacon at edge of Safe Haven so new miasma tiles reclaim
    addBuilding(state, 'hearth_beacon', 43, 32, 1, true);
    const initialReclaimed = state.reclaimedPct;

    let reclaimedEvents = 0;
    let totalClearedReported = 0;
    bus.on('fog:reclaimed', (ev) => {
      reclaimedEvents++;
      totalClearedReported += ev.newlyClearedTiles;
    });

    // Run SimulationEngine for 120 ticks (2 simulated seconds -> exactly 8 ticks at 4 Hz!)
    const engine = new SimulationEngine(state, DEFAULT_CONTENT, createStubSystemsForFog(), bus);
    engine.stepFixed(120);

    expect(erodeCalls).toBe(8);
    expect(diffuseCalls).toBe(8);
    expect(reclaimedEvents).toBeGreaterThan(0);
    expect(totalClearedReported).toBeGreaterThan(10);
    expect(state.reclaimedPct).toBeGreaterThan(initialReclaimed);

    // Cozy Monotonicity: turning off Overbright NEVER brings reclaimed islandMiasma back
    const reclaimedPeak = state.reclaimedPct;
    for (const b of state.buildings.values()) b.overbright = false;
    state.wardFieldDirty = true;
    engine.stepFixed(60);
    expect(state.reclaimedPct).toBeGreaterThanOrEqual(reclaimedPeak);
  });

  it('discovers veiled Shrines within scouting range and extends discovery with Poe the Velvet Raven', () => {
    const { state, bus } = createFogTestState('POE-SCOUT');

    // In createFlatTestWorld(64, 64), center is (32, 32), reclaimed radius is 11.
    // cinder_press_arbor is at (46, 44) -> dist from center ~18.4 (7.4 tiles outside Safe Haven edge)
    const arbor = state.shrines.get('cinder_press_arbor')!;
    expect(arbor.discovered).toBe(false);

    // Without Poe, arbor (7.4 tiles beyond Safe Haven) is NOT discovered
    discoverNearbyShrines(state, DEFAULT_CONTENT, bus);
    expect(arbor.discovered).toBe(false);

    // Adopt Poe the Velvet Raven (1★ = +6 tiles -> total scouting margin 8.5 tiles!)
    const discoveredIds: string[] = [];
    bus.on('shrine:discovered', (ev) => discoveredIds.push(ev.shrineId));

    const poe = state.pets.get('poe_raven')!;
    poe.adopted = true;
    poe.affection = 100; // 2★ -> +7 tiles scouting bonus

    const found = discoverNearbyShrines(state, DEFAULT_CONTENT, bus);
    expect(found).toBeGreaterThan(0);
    expect(arbor.discovered).toBe(true);
    expect(discoveredIds).toContain('cinder_press_arbor');
  });

  it('scales WaveForecast across difficulty/moon/day and spawns enemies strictly on deep seaFog >= 0.45 outside Safe Haven', () => {
    const { state, bus } = createFogTestState('COASTAL-SPAWNS');

    // Compare difficulty scaling
    state.day = 4;
    state.difficulty = 'cozy_breeze';
    const cozyForecast = buildWaveForecast(state, DEFAULT_CONTENT, bus);

    state.difficulty = 'spooky_challenge';
    const spookyForecast = buildWaveForecast(state, DEFAULT_CONTENT, bus);
    expect(spookyForecast.totalEnemies).toBeGreaterThan(cozyForecast.totalEnemies);

    // Blood Moon on Day 10 guarantees boss flag
    state.day = 10;
    state.difficulty = 'standard_hearth';
    state.moonModifier = 'blood_moon';
    const bloodForecast = buildWaveForecast(state, DEFAULT_CONTENT, bus);
    expect(bloodForecast.hasBoss).toBe(true);
    expect(bloodForecast.sectors.length).toBeGreaterThanOrEqual(2);

    // Run Dusk sea-fog diffusion at 4 Hz, then start Night Wave and spawn every wave entry
    state.phase = 'dusk';
    for (let i = 0; i < 24; i++) {
      stepFog(state, DEFAULT_CONTENT, bus, 0.25, true);
    }

    state.phase = 'night';
    startNightWave(state, DEFAULT_CONTENT, bus, 'blood_moon');
    expect(state.waveQueue.length).toBe(bloodForecast.totalEnemies);

    // Drain full wave queue & verify EVERY spawn tile satisfies seaFog >= 0.45 AND wardStrength <= 0.25!
    const grid = state.world.grid;
    const spawnedPositions: Array<{ x: number; y: number }> = [];
    for (let step = 0; step < 80; step++) {
      const before = state.enemies.size;
      stepWaveSpawning(state, DEFAULT_CONTENT, bus, 0.5);
      if (state.enemies.size > before) {
        for (const e of state.enemies.values()) {
          spawnedPositions.push({ x: e.x, y: e.y });
        }
      }
    }

    expect(state.waveQueue.length).toBe(0);
    expect(state.enemies.size).toBe(bloodForecast.totalEnemies);

    for (const e of state.enemies.values()) {
      const tx = Math.floor(e.x);
      const ty = Math.floor(e.y);
      const idx = state.world.tileIndex(tx, ty);
      expect(grid.seaFogCurr[idx]).toBeGreaterThanOrEqual(0.45);
      expect(grid.wardStrength[idx]).toBeLessThanOrEqual(0.25);
    }
  });

  it('gates TRIGGER_COASTAL_RAID behind Grand Lighthouse reclamation and launches coastal raids cleanly', () => {
    const { state, bus } = createFogTestState('LIGHTHOUSE-RAID');
    const engine = new SimulationEngine(state, DEFAULT_CONTENT, createStubSystemsForFog(), bus);

    // Blocked before Grand Lighthouse is lit
    const blocked = engine.dispatch({ type: 'TRIGGER_COASTAL_RAID', modifier: 'blood_moon' });
    expect(blocked.ok).toBe(false);
    expect(blocked.reason).toBe('lighthouse_requirements_unmet');

    // Light Grand Lighthouse & banish 100% Ancient Miasma
    expect(engine.dispatch({ type: 'LIGHT_GRAND_LIGHTHOUSE' }).ok).toBe(true);
    for (let i = 0; i < 16; i++) {
      stepFog(state, DEFAULT_CONTENT, bus, 0.25, true);
    }
    expect(state.reclaimedPct).toBeCloseTo(100, 0);

    // Even if player enabled Peaceful Mode post-reclamation, triggering a voluntary Coastal Raid works!
    engine.dispatch({ type: 'SET_PEACEFUL_MODE', enabled: true });
    state.day = 15;
    const raidRes = engine.dispatch({ type: 'TRIGGER_COASTAL_RAID', modifier: 'blood_moon' });
    expect(raidRes.ok).toBe(true);
    expect(state.phase).toBe('night');
    expect(state.moonModifier).toBe('blood_moon');
    expect(state.waveForecast?.hasBoss).toBe(true);
    expect(state.waveQueue.length).toBeGreaterThan(5);

    // Step enough ticks for coastal raiders to emerge from deep beach Sea-Fog while Miasma stays 100% cleared!
    engine.stepFixed(420);
    expect(state.reclaimedPct).toBeCloseTo(100, 0);
    expect(state.enemies.size + state.nightStats.monstersDefeated).toBeGreaterThan(0);

    // Regression: placed grand_lighthouse on coastal cape keeps raid-night halo capped (<= 8 tiles)
    // and stepWaveSpawning never spawns on a stale warded interior tile!
    const cape = state.shrines.get('sunken_lighthouse_cape')!;
    addBuilding(state, 'grand_lighthouse', cape.tx, cape.ty, 1, false);
    const raidEmitters = collectWardEmitters(state, DEFAULT_CONTENT);
    const lhEmitter = raidEmitters.find(
      (em) => em.x === cape.tx + 1.5 && em.y === cape.ty + 1.5,
    );
    expect(lhEmitter).toBeDefined();
    expect(lhEmitter!.radius).toBeLessThanOrEqual(8);

    // Stale interior warded tile in waveQueue must relocate to outermost coastalDist===1 tile even when all land is heavily warded
    state.enemies.clear();
    state.world.grid.wardStrength.fill(1.5);
    const cabinInteriorIdx = state.world.tileIndex(32, 32);
    state.waveQueue = [
      { delay: 0.01, enemyDefId: 'fog_wisp', sectorIdx: 0, spawnTileIdx: cabinInteriorIdx },
    ];
    stepWaveSpawning(state, DEFAULT_CONTENT, bus, 0.1);
    expect(state.enemies.size).toBe(1);
    const relocated = Array.from(state.enemies.values())[0];
    const relIdx = state.world.tileIndex(Math.floor(relocated.x), Math.floor(relocated.y));
    expect(relIdx).not.toBe(cabinInteriorIdx);
    expect(state.world.grid.coastalDist[relIdx]).toBe(1);
    expect(state.world.grid.seaFogCurr[relIdx]).toBeGreaterThanOrEqual(0.45);
  });
});
