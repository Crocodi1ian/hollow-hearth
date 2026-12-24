import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '../src/content/index.ts';
import { SimulationEventBus } from '../src/core/events.ts';
import type { BuildingId, CommandResult, EntityId, WorldLayer } from '../src/core/types.ts';
import {
  createFullSystemBundle,
  createInitialSimState,
  SimulationEngine,
  type BuildingEntity,
  type SimState,
  type SimSystemBundle,
} from '../src/sim/index.ts';
import {
  collectWardEmitters,
  discoverNearbyShrines,
  getPoeScoutBonus,
  SHRINE_DISCOVERY_BASE_RADIUS,
  stepFog,
} from '../src/sim/systems/fogSystem.ts';
import {
  buildWaveForecast,
  startNightWave,
  stepWaveSpawning,
} from '../src/sim/systems/waveSystem.ts';
import {
  allocateCavernGrid,
  allocateWorldGrid,
  MOVE_COST_IMPASSABLE,
  MOVE_COST_NORMAL,
  MOVE_COST_ROUGH,
  TerrainId,
  TILE_FLAG_RECLAIMED_EVER,
  type GeneratedShrinePlacement,
  type GeneratedWorldData,
  type IWorldState,
} from '../src/world/types.ts';
import { createProceduralWorld, createWorldState } from '../src/world/worldState.ts';

function ok(entityId?: EntityId): CommandResult {
  return entityId !== undefined ? { ok: true, reason: 'ok', entityId } : { ok: true, reason: 'ok' };
}

/**
 * Self-contained deterministic Rev 4.0 flat-island + subterranean-cavern test world
 * with exact known geometry for unit-testing ward radii, Crystal Lens piercing,
 * unified Shrine scouting radii, and Cavern Sea-Fog immunity.
 */
function createRev4FogTestWorld(width = 64, height = 64, seed = 'FOG-V4-TEST'): IWorldState {
  const grid = allocateWorldGrid(width, height);
  const cavern = allocateCavernGrid(width, height);
  const cx = Math.floor(width / 2);
  const cy = Math.floor(height / 2);
  const cabinAnchor = { tx: cx - 1, ty: cy - 1 };
  const porchCoord = { tx: cx, ty: cy + 2 };

  let totalLandTiles = 0;

  for (let ty = 0; ty < height; ty++) {
    for (let tx = 0; tx < width; tx++) {
      const idx = ty * width + tx;
      const borderDist = Math.min(tx, ty, width - 1 - tx, height - 1 - ty);

      if (borderDist < 4) {
        grid.terrainId[idx] = TerrainId.DEEP_OCEAN;
        grid.biomeIndex[idx] = 0;
        grid.elevation[idx] = -2.6;
        grid.coastalDist[idx] = 0;
        grid.moveCost[idx] = MOVE_COST_IMPASSABLE;
        grid.islandMiasma[idx] = 1;
        grid.wetness[idx] = 1;
        continue;
      }

      if (borderDist === 4) {
        grid.terrainId[idx] = TerrainId.SHALLOW_WATER;
        grid.biomeIndex[idx] = 0;
        grid.elevation[idx] = -0.35;
        grid.coastalDist[idx] = 0;
        grid.moveCost[idx] = MOVE_COST_IMPASSABLE;
        grid.islandMiasma[idx] = 1;
        grid.wetness[idx] = 1;
        continue;
      }

      totalLandTiles++;
      const dist = Math.hypot(tx - cx, ty - cy);
      grid.coastalDist[idx] = Math.min(255, borderDist - 4);
      grid.spookiness[idx] = Math.min(1, dist / (width * 0.5));
      grid.moisture[idx] = 0.5;
      grid.wetness[idx] = 0.1;

      if (borderDist <= 6) {
        grid.terrainId[idx] = TerrainId.SHOALS_BEACH;
        grid.biomeIndex[idx] = 7;
        grid.elevation[idx] = 0.6;
        grid.moveCost[idx] = MOVE_COST_ROUGH;
      } else {
        grid.terrainId[idx] = TerrainId.PINE_MOSS;
        grid.biomeIndex[idx] = 1;
        grid.elevation[idx] = 2.0;
        grid.moveCost[idx] = MOVE_COST_NORMAL;
      }

      if (dist <= 11) {
        grid.islandMiasma[idx] = 0;
        grid.tileFlags[idx] |= TILE_FLAG_RECLAIMED_EVER;
      } else {
        grid.islandMiasma[idx] = 1;
      }
    }
  }

  // Carve subterranean cavern chambers (layer 1) directly under island interior
  cavern.solid.fill(1);
  cavern.moveCost.fill(MOVE_COST_IMPASSABLE);
  for (let ty = cy - 12; ty <= cy + 12; ty++) {
    for (let tx = cx - 12; tx <= cx + 12; tx++) {
      if (Math.hypot(tx - cx, ty - cy) <= 10.5) {
        const idx = ty * width + tx;
        cavern.solid[idx] = 0;
        cavern.biomeIndex[idx] = Math.hypot(tx - cx, ty - cy) <= 3.5 ? 5 : 1;
        cavern.floorY[idx] = -6.0;
        cavern.ceilingY[idx] = 3.8;
        cavern.lightField[idx] = 0.3;
        cavern.moveCost[idx] = MOVE_COST_NORMAL;
      }
    }
  }

  const portal = {
    id: 1,
    name: 'Crystal Archway',
    surfaceTx: cx - 5,
    surfaceTy: cy - 5,
    surfaceExitTx: cx - 4,
    surfaceExitTy: cy - 5,
    cavernTx: cx - 5,
    cavernTy: cy - 5,
    cavernBiome: 'crystal_grotto' as const,
    facingAngle: 0,
    discovered: true,
  };
  grid.cavePortalAt[portal.surfaceTy * width + portal.surfaceTx] = portal.id;
  cavern.portalAt[portal.cavernTy * width + portal.cavernTx] = portal.id;

  const shrines: GeneratedShrinePlacement[] = [
    { shrineId: 'hollow_hearth_stump', biomeId: 'whispering_pine_woods', tx: cx - 8, ty: cy - 6, layer: 0 },
    { shrineId: 'sun_gourd_shrine', biomeId: 'pumpkin_patch_hollow', tx: cx + 10, ty: cy - 10, layer: 0 },
    { shrineId: 'forgotten_wishing_well', biomeId: 'misty_saltmarsh', tx: cx - 18, ty: cy + 16, layer: 0 },
    { shrineId: 'ancient_runed_waystone', biomeId: 'moonlit_graveyard', tx: cx + 2, ty: cy - 22, layer: 0 },
    // ~7.8 tiles outside Safe Haven edge (dist 18.44 from center): requires Poe (4.5 + 6 = 10.5)
    { shrineId: 'cinder_press_arbor', biomeId: 'cinder_orchard', tx: cx + 14, ty: cy + 12, layer: 0 },
    // ~12.0 tiles outside Safe Haven edge (dist 23.34 from center): requires Poe + Leaf Gale (+3 tailwind -> 13.5)
    { shrineId: 'witchstone_bell_tower', biomeId: 'obsidian_crags', tx: cx - 17, ty: cy - 16, layer: 0 },
    { shrineId: 'old_ferry_pier', biomeId: 'haunted_shoals', tx: 6, ty: cy, layer: 0 },
    { shrineId: 'sunken_lighthouse_cape', biomeId: 'haunted_shoals', tx: width - 8, ty: cy, layer: 0 },
    { shrineId: 'deepheart_sanctum', biomeId: 'obsidian_crags', tx: cx + 3, ty: cy - 3, layer: 1 },
  ];

  const generated: GeneratedWorldData = {
    config: { seed, width, height, generatorVersion: 4 },
    grid,
    cavern,
    portals: [portal],
    waterfalls: [],
    cabinAnchor,
    porchCoord,
    shrines,
    initialObstacles: [],
    starterPlots: [
      { tx: cx - 1, ty: cy + 2 },
      { tx: cx + 1, ty: cy + 2 },
    ],
    totalLandTiles,
  };

  return createWorldState(generated);
}

function addBuilding(
  state: SimState,
  defId: BuildingId,
  tx: number,
  ty: number,
  level = 1,
  overbright = false,
  layer: WorldLayer = 0,
  crystalLensInstalled = false,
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
    layer,
    level,
    hp: def.maxHp,
    maxHp: def.maxHp,
    ruined: false,
    constructionProgress: 1,
    overbright,
    crystalLensInstalled,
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
  const world = createRev4FogTestWorld(64, 64, seed);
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
    ...createFullSystemBundle(),
    stepTime: () => 'none',
    stepWeather2Hz: () => {},
    stepWildlife10Hz: () => {},
    stepFlora1Hz: () => {},
    stepVillagers: () => {},
    stepSchedules: () => {},
    stepRelationships1Hz: () => {},
    stepEconomy1Hz: () => {},
    stepProgression1Hz: () => {},
    stepCavern1Hz: () => {},
    stepPets: () => {},
    stepOnboarding: () => {},
    lightGrandLighthouse: (state) => {
      state.lighthouseLit = true;
      return ok();
    },
    stepFog,
    buildWaveForecast,
    startNightWave,
  };
}

describe('Rev 4.0 Dual-Layer Fog Orchestration, Ward Aggregation, Crystal Lens & Reclamation', () => {
  it('aggregates Cabin Warmth tiers, Beacons, Spires, Overbright (+2), Crystal Lens (+2 mist-piercing), Shrines, Lighthouse & Layer-1 isolation', () => {
    const { state } = createFogTestState('WARD-AGG-V4');

    // Cabin T1: base radius 11; Toasty warmth (85) adds +2 -> 13
    state.cabinWarmth = 85;
    let emitters = collectWardEmitters(state, DEFAULT_CONTENT);
    expect(emitters[0].radius).toBe(13);

    // Cozy warmth (50) -> base 11
    state.cabinWarmth = 50;
    emitters = collectWardEmitters(state, DEFAULT_CONTENT);
    expect(emitters[0].radius).toBe(11);

    // Chilly warmth (20) -> 10
    state.cabinWarmth = 20;
    emitters = collectWardEmitters(state, DEFAULT_CONTENT);
    expect(emitters[0].radius).toBe(10);

    // Hearth Beacon baseline (8) vs Lanternsmith Overbright (+2 -> 10)
    const beacon = addBuilding(state, 'hearth_beacon', 42, 32, 1, false, 0, false);
    addBuilding(state, 'lantern_spire', 20, 32, 1, false, 0, false);
    emitters = collectWardEmitters(state, DEFAULT_CONTENT);
    expect(emitters.find((e) => e.x === 42.5 && e.y === 32.5)?.radius).toBe(8);
    expect(emitters.find((e) => e.x === 20.5 && e.y === 32.5)?.radius).toBe(11);

    // Coastal Mist dims un-lensed non-overbright fog anchors by -1 (8 -> 7, 11 -> 10)
    state.weather.current = 'coastal_mist';
    emitters = collectWardEmitters(state, DEFAULT_CONTENT);
    expect(emitters.find((e) => e.x === 42.5 && e.y === 32.5)?.radius).toBe(7);
    expect(emitters.find((e) => e.x === 20.5 && e.y === 32.5)?.radius).toBe(10);

    // Installing a Rev 4.0 Cavern Crystal Lens adds permanent +2 range AND pierces Coastal Mist dimming (8 + 2 = 10!)
    beacon.crystalLensInstalled = true;
    emitters = collectWardEmitters(state, DEFAULT_CONTENT);
    expect(emitters.find((e) => e.x === 42.5 && e.y === 32.5)?.radius).toBe(10);

    // Overbright stacks cleanly with Crystal Lens (8 + 2 + 2 = 12!)
    state.weather.current = 'golden_autumn';
    beacon.overbright = true;
    emitters = collectWardEmitters(state, DEFAULT_CONTENT);
    expect(emitters.find((e) => e.x === 42.5 && e.y === 32.5)?.radius).toBe(12);

    // Global Warding Incense also grants +2 Overbright to Lantern Spire
    state.buffs.incenseNightsLeft = 1;
    emitters = collectWardEmitters(state, DEFAULT_CONTENT);
    expect(emitters.find((e) => e.x === 20.5 && e.y === 32.5)?.radius).toBe(13);

    // Layer-1 isolation: Cavern Lantern & subterranean Deepheart Sanctum MUST NOT emit surface ward circles
    addBuilding(state, 'cavern_lantern', 30, 30, 1, false, 1, false);
    const deepheart = state.shrines.get('deepheart_sanctum')!;
    deepheart.cleansed = true;
    emitters = collectWardEmitters(state, DEFAULT_CONTENT);
    expect(emitters.some((e) => e.x === 30.5 && e.y === 30.5)).toBe(false);
    expect(emitters.some((e) => e.x === deepheart.tx + 0.5 && e.y === deepheart.ty + 0.5)).toBe(
      false,
    );

    // Cleansed surface Shrine adds its fogPushRadius emitter
    const stump = state.shrines.get('hollow_hearth_stump')!;
    stump.cleansed = true;
    emitters = collectWardEmitters(state, DEFAULT_CONTENT);
    const shrineEmitter = emitters.find((e) => e.x === stump.tx + 0.5 && e.y === stump.ty + 0.5);
    expect(shrineEmitter?.radius).toBe(
      DEFAULT_CONTENT.shrines.get('hollow_hearth_stump').fogPushRadius,
    );

    // Grand Lighthouse emits full-island banishment radius
    state.lighthouseLit = true;
    emitters = collectWardEmitters(state, DEFAULT_CONTENT);
    expect(emitters.some((e) => e.radius >= 64)).toBe(true);
  });

  it('runs BOTH erodeIslandMiasma and stepSeaFogDiffusion strictly at 4 Hz, splits miasmaVersion/seaFogVersion, preserves Cozy Monotonicity & Cavern Sea-Fog immunity', () => {
    const { world, state, bus } = createFogTestState('FOUR-HZ-STRICT-V4');

    let erodeCalls = 0;
    let diffuseCalls = 0;
    const origErode = world.erodeIslandMiasma.bind(world);
    const origDiffuse = world.stepSeaFogDiffusion.bind(world);
    world.erodeIslandMiasma = (dt: number) => {
      erodeCalls++;
      return origErode(dt);
    };
    world.stepSeaFogDiffusion = (
      dtFog: number,
      nightIntensity: number,
      windX: number,
      windY: number,
      isDaytime: boolean,
      peacefulOffshoreOnly: boolean,
    ) => {
      diffuseCalls++;
      return origDiffuse(dtFog, nightIntensity, windX, windY, isDaytime, peacefulOffshoreOnly);
    };

    // Calling stepFog with runDiffusionTick=false MUST execute neither erosion nor diffusion
    stepFog(state, DEFAULT_CONTENT, bus, 1 / 60, false);
    expect(erodeCalls).toBe(0);
    expect(diffuseCalls).toBe(0);

    // Place an Overbright Hearth Beacon at edge of Safe Haven so new miasma tiles reclaim
    addBuilding(state, 'hearth_beacon', 43, 32, 1, true, 0, false);
    const initialReclaimed = state.reclaimedPct;
    const initialMiasmaVer = world.grid.miasmaVersion;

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
    expect(world.grid.miasmaVersion).toBeGreaterThan(initialMiasmaVer);

    // Cozy Monotonicity: turning off Overbright NEVER brings reclaimed islandMiasma back
    const reclaimedPeak = state.reclaimedPct;
    for (const b of state.buildings.values()) b.overbright = false;
    state.wardFieldDirty = true;
    engine.stepFixed(60);
    expect(state.reclaimedPct).toBeGreaterThanOrEqual(reclaimedPeak);

    // Split version counters & Cavern immunity to Night Sea-Fog:
    // Settle erosion, then run stormy night Sea-Fog diffusion and verify ONLY seaFogVersion bumps
    // while world.cavern (layer 1) remains completely untouched!
    engine.stepFixed(60);
    const settledMiasmaVer = world.grid.miasmaVersion;
    const preNightSeaVer = world.grid.seaFogVersion;
    const preCavernVer = world.cavern.cavernVersion;
    const cavernLightSnapshot = new Float32Array(world.cavern.lightField);

    state.phase = 'night';
    state.weather.current = 'thunderstorm';
    state.weather.windX = 0.85;
    state.weather.windZ = 0.35;
    for (let i = 0; i < 16; i++) {
      stepFog(state, DEFAULT_CONTENT, bus, 0.25, true);
    }

    expect(world.grid.seaFogVersion).toBeGreaterThan(preNightSeaVer);
    expect(world.grid.miasmaVersion).toBe(settledMiasmaVer);
    expect(world.cavern.cavernVersion).toBe(preCavernVer);
    expect(Array.from(world.cavern.lightField)).toEqual(Array.from(cavernLightSnapshot));
  });

  it('uses unified Shrine discovery radius (4.5), extends with Poe the Velvet Raven + Leaf Gale tailwind, and isolates Layer-1 Deepheart Sanctum', () => {
    const { state, bus } = createFogTestState('POE-SCOUT-V4');

    expect(SHRINE_DISCOVERY_BASE_RADIUS).toBe(4.5);

    const arbor = state.shrines.get('cinder_press_arbor')!;
    const bellTower = state.shrines.get('witchstone_bell_tower')!;
    const deepheart = state.shrines.get('deepheart_sanctum')!;
    expect(arbor.discovered).toBe(false);
    expect(bellTower.discovered).toBe(false);
    expect(deepheart.discovered).toBe(false);

    // Without Poe, arbor (~7.8 tiles outside Safe Haven) is beyond base 4.5 radius
    discoverNearbyShrines(state, DEFAULT_CONTENT, bus);
    expect(arbor.discovered).toBe(false);
    expect(bellTower.discovered).toBe(false);
    expect(deepheart.discovered).toBe(false);

    // Adopt Poe at 1★ (affection=100 -> +6 tiles => total scouting radius 10.5)
    const discoveredIds: string[] = [];
    bus.on('shrine:discovered', (ev) => {
      discoveredIds.push(ev.shrineId);
      expect(ev.layer).toBe(0);
    });

    const poe = state.pets.get('poe_raven')!;
    poe.adopted = true;
    poe.affection = 100;
    expect(getPoeScoutBonus(state, DEFAULT_CONTENT)).toBe(6);

    const found1 = discoverNearbyShrines(state, DEFAULT_CONTENT, bus);
    expect(found1).toBeGreaterThan(0);
    expect(arbor.discovered).toBe(true);
    expect(discoveredIds).toContain('cinder_press_arbor');
    // bellTower (~12.0 tiles out) is still beyond 10.5 without tailwind, and deepheart is on layer 1
    expect(bellTower.discovered).toBe(false);
    expect(deepheart.discovered).toBe(false);

    // During Leaf Gale weather, Poe gains +3 tailwind bonus (+9 total => 13.5 scouting radius) -> spots bellTower!
    state.weather.current = 'leaf_gale';
    expect(getPoeScoutBonus(state, DEFAULT_CONTENT)).toBe(9);
    const found2 = discoverNearbyShrines(state, DEFAULT_CONTENT, bus);
    expect(found2).toBeGreaterThan(0);
    expect(bellTower.discovered).toBe(true);
    expect(discoveredIds).toContain('witchstone_bell_tower');
    // Surface discovery NEVER spuriously discovers subterranean Deepheart Sanctum
    expect(deepheart.discovered).toBe(false);
  });

  it('scales WaveForecast on a real generatorVersion: 4 island and spawns enemies strictly on deep coastal seaFog >= 0.45 outside Safe Haven', () => {
    const world = createProceduralWorld(
      { seed: 'COASTAL-SPAWNS-V4', width: 64, height: 64, generatorVersion: 4 },
      DEFAULT_CONTENT,
    );
    const state = createInitialSimState(world, DEFAULT_CONTENT, {
      seed: 'COASTAL-SPAWNS-V4',
      mapSize: 64,
      difficulty: 'standard_hearth',
      peacefulMode: false,
      startPreset: 'lone_cabin',
    });
    state.paused = false;
    const bus = new SimulationEventBus();

    // Prime flow field so coastal sector anchor filter runs realistically
    const cx = world.cabinAnchor.tx + 1;
    const cy = world.cabinAnchor.ty + 1;
    world.rebuildFlowField([{ idx: world.tileIndex(cx, cy), seedCost: 0 }]);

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

    // Drain full wave queue & verify EVERY spawn tile satisfies layer === 0, seaFog >= 0.45 AND wardStrength <= 0.25!
    const grid = state.world.grid;
    for (let step = 0; step < 80; step++) {
      stepWaveSpawning(state, DEFAULT_CONTENT, bus, 0.5);
    }

    expect(state.waveQueue.length).toBe(0);
    expect(state.enemies.size).toBe(bloodForecast.totalEnemies);

    for (const e of state.enemies.values()) {
      expect(e.layer).toBe(0);
      const tx = Math.floor(e.x);
      const ty = Math.floor(e.y);
      const idx = state.world.tileIndex(tx, ty);
      expect(grid.seaFogCurr[idx]).toBeGreaterThanOrEqual(0.45);
      expect(grid.wardStrength[idx]).toBeLessThanOrEqual(0.25);
    }
  });

  it('gates TRIGGER_COASTAL_RAID behind Grand Lighthouse reclamation, caps raid-night halo (<= 8), and relocates stale interior spawns to coastalDist === 1', () => {
    const { state, bus } = createFogTestState('LIGHTHOUSE-RAID-V4');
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
    const cape = state.shrines.get('sunken_lighthouse_cape')!;
    addBuilding(state, 'grand_lighthouse', cape.tx, cape.ty, 1, false, 0, false);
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
