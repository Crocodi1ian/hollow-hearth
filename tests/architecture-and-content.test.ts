import { describe, expect, it } from 'vitest';
import {
  CAVERN_BIOMES,
  createContentRegistries,
  DEFAULT_CONTENT,
  WEATHERS,
  WILDLIFE,
  type ModPack,
} from '../src/content/index.ts';
import { FIXED_DT, FixedTimestepDriver, getScheduleBlockForHour } from '../src/core/clock.ts';
import { CommandQueue } from '../src/core/commands.ts';
import { SimulationEventBus } from '../src/core/events.ts';
import { SeededRng } from '../src/core/prng.ts';
import { applyPathOp } from '../src/core/schema.ts';
import {
  AGENT_FLAG_BUILDING,
  AGENT_FLAG_ENEMY,
  AGENT_FLAG_OBSTACLE,
  AGENT_FLAG_PET,
  AGENT_FLAG_VILLAGER,
  AGENT_FLAG_WILDLIFE,
  SpatialHashGrid,
} from '../src/core/spatialHash.ts';
import {
  allocateCavernGrid,
  allocateWorldGrid,
  MOVE_COST_IMPASSABLE,
  MOVE_COST_NORMAL,
} from '../src/world/types.ts';

const HEADLESS_SOURCES = import.meta.glob<string>(
  '../src/{core,content,world,sim,persistence}/**/*.ts',
  { query: '?raw', import: 'default', eager: true },
);

describe('Rev 4.0 Architecture Boundaries & Data-Driven Registries', () => {
  it('enforces zero Three.js, Postprocessing, Preact, Lucide, DOM, Canvas, storage, Math.random, or presentation imports in headless layers', () => {
    const entries = Object.entries(HEADLESS_SOURCES);
    expect(entries.length).toBeGreaterThanOrEqual(26);

    const forbiddenPatterns: Array<{ name: string; regex: RegExp }> = [
      { name: 'three import', regex: /from\s+['"]three(?:\/[^'"]*)?['"]/ },
      { name: 'postprocessing import', regex: /from\s+['"]postprocessing(?:\/[^'"]*)?['"]/ },
      { name: 'preact import', regex: /from\s+['"](?:@?preact)(?:\/[^'"]*)?['"]/ },
      { name: 'lucide-preact import', regex: /from\s+['"]lucide-preact(?:\/[^'"]*)?['"]/ },
      { name: 'window', regex: /\bwindow\b/ },
      { name: 'document', regex: /\bdocument\b/ },
      { name: 'HTMLCanvasElement', regex: /\bHTMLCanvasElement\b/ },
      { name: 'OffscreenCanvas', regex: /\bOffscreenCanvas\b/ },
      { name: 'WebGLRenderingContext', regex: /\bWebGLRenderingContext\b/ },
      { name: 'localStorage', regex: /\blocalStorage\b/ },
      { name: 'indexedDB', regex: /\bindexedDB\b/ },
      { name: 'navigator', regex: /\bnavigator\b/ },
      { name: 'Math.random', regex: /\bMath\.random\b/ },
      { name: 'render/audio/ui/app import', regex: /from\s+['"][^'"]*\/(render|audio|ui|app)\// },
    ];

    const violations: string[] = [];
    for (const [relPath, content] of entries) {
      for (const rule of forbiddenPatterns) {
        if (rule.regex.test(content)) {
          violations.push(`${relPath} matched forbidden ${rule.name}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('validates all Rev 4.0 content registries with zero dangling cross-references and deepFreeze immutability', () => {
    expect(DEFAULT_CONTENT.biomes.size).toBe(8);
    expect(DEFAULT_CONTENT.resources.size).toBe(23);
    expect(DEFAULT_CONTENT.crops.size).toBe(8);
    expect(DEFAULT_CONTENT.recipes.size).toBe(8);
    expect(DEFAULT_CONTENT.buildings.size).toBe(28);
    expect(DEFAULT_CONTENT.jobs.size).toBe(8);
    expect(DEFAULT_CONTENT.traits.size).toBe(17);
    expect(DEFAULT_CONTENT.villagers.size).toBe(12);
    expect(DEFAULT_CONTENT.pets.size).toBe(6);
    expect(DEFAULT_CONTENT.enemies.size).toBe(8);
    expect(DEFAULT_CONTENT.shrines.size).toBe(9);
    expect(DEFAULT_CONTENT.weathers.size).toBe(6);
    expect(DEFAULT_CONTENT.cavernBiomes.size).toBe(6);
    expect(DEFAULT_CONTENT.wildlife.size).toBe(6);
    expect(Object.keys(DEFAULT_CONTENT.obstacles).length).toBe(8);
    expect(DEFAULT_CONTENT.validateCrossReferences()).toEqual([]);

    // Preserved Rev 3.0 invariants
    expect(DEFAULT_CONTENT.buildings.get('cobble_path').isPathFlag).toBe(true);
    expect(DEFAULT_CONTENT.buildings.get('cobble_path').allowBothLayers).toBe(true);
    expect(DEFAULT_CONTENT.buildings.get('bramble_snare').walkableTrap).toBe(true);
    expect(DEFAULT_CONTENT.enemies.get('brine_herald').witchstoneDrop).toBe(2);

    // Rev 4.0 building, crop, recipe & subterranean shrine invariants
    expect(DEFAULT_CONTENT.buildings.get('timber_bridge').layer).toBe(0);
    expect(DEFAULT_CONTENT.buildings.get('timber_bridge').requiresWater).toBe(true);
    expect(DEFAULT_CONTENT.buildings.get('timber_bridge').isBridge).toBe(true);
    expect(DEFAULT_CONTENT.buildings.get('weathervane_windmill').layer).toBe(0);
    expect(DEFAULT_CONTENT.buildings.get('cavern_lantern').layer).toBe(1);
    expect(DEFAULT_CONTENT.buildings.get('glowcap_bed').layer).toBe(1);
    expect(DEFAULT_CONTENT.crops.get('glowcap_mushroom').layer).toBe(1);
    expect(DEFAULT_CONTENT.crops.get('glowcap_mushroom').selfHydrating).toBe(true);
    expect(DEFAULT_CONTENT.crops.get('frostleaf_mint').minElevation).toBe(4.5);
    expect(DEFAULT_CONTENT.recipes.get('frostward_tea').stormShieldDays).toBe(2);
    expect(DEFAULT_CONTENT.recipes.get('crystal_lens').crystalLensBonus).toBe(2);
    expect(DEFAULT_CONTENT.shrines.get('deepheart_sanctum').layer).toBe(1);
    expect(DEFAULT_CONTENT.shrines.get('deepheart_sanctum').countsTowardSixShrines).toBe(false);

    // Frozen Rev 4.0 top-level dictionaries
    expect(Object.keys(WEATHERS).length).toBe(6);
    expect(Object.keys(CAVERN_BIOMES).length).toBe(6);
    expect(Object.keys(WILDLIFE).length).toBe(6);
    expect(Object.isFrozen(WEATHERS)).toBe(true);
    expect(Object.isFrozen(WEATHERS.thunderstorm)).toBe(true);
    expect(Object.isFrozen(CAVERN_BIOMES.crystal_grotto)).toBe(true);
    expect(Object.isFrozen(WILDLIFE.autumn_deer)).toBe(true);

    // Verify deepFreeze prevents mutation
    const candle = DEFAULT_CONTENT.buildings.get('candle_turret');
    expect(Object.isFrozen(candle)).toBe(true);
    expect(Object.isFrozen(candle.cost)).toBe(true);
    expect(() => {
      (candle as { maxHp: number }).maxHp = 9999;
    }).toThrow();
    expect(() => {
      (WEATHERS.thunderstorm as { rainIntensity: number }).rainIntensity = 0;
    }).toThrow();
  });

  it('supports topological mod patches, quarantines malformed mods, and blocks prototype pollution paths', () => {
    const validMod: ModPack = {
      modId: 'cozy-boost',
      version: '1.0.0',
      patches: [
        {
          table: 'buildings',
          targetId: 'candle_turret',
          ops: [{ op: 'replace', path: '/maxHp', value: 150 }],
        },
        {
          table: 'jobs',
          targetId: 'woodcutter',
          ops: [
            { op: 'add', path: '/preferredTraits/-', value: 'helpful' },
            { op: 'remove', path: '/preferredTraits/1' },
          ],
        },
        {
          table: 'weathers',
          targetId: 'leaf_gale',
          ops: [{ op: 'replace', path: '/windmillEmberMult', value: 2.5 }],
        },
      ],
    };

    const dependentMod: ModPack = {
      modId: 'cozy-boost-addon',
      version: '1.0.0',
      requires: ['cozy-boost'],
      patches: [
        {
          table: 'buildings',
          targetId: 'candle_turret',
          ops: [{ op: 'replace', path: '/coziness', value: 7 }],
        },
      ],
    };

    const brokenMod: ModPack = {
      modId: 'broken-mod',
      version: '0.1.0',
      patches: [
        {
          table: 'buildings',
          targetId: 'hearth_beacon',
          ops: [{ op: 'replace', path: '/maxHp', value: -500 }],
        },
      ],
    };

    const modded = createContentRegistries([dependentMod, brokenMod, validMod]);
    expect(modded.buildings.get('candle_turret').maxHp).toBe(150);
    expect(modded.buildings.get('candle_turret').coziness).toBe(7);
    expect(modded.jobs.get('woodcutter').preferredTraits).toEqual(['sturdy', 'helpful']);
    expect(modded.weathers.get('leaf_gale').windmillEmberMult).toBe(2.5);

    expect(modded.buildings.get('hearth_beacon').maxHp).toBe(110);
    expect(modded.modDiagnostics).toEqual([
      { modId: 'cozy-boost', status: 'applied' },
      { modId: 'cozy-boost-addon', status: 'applied' },
      expect.objectContaining({ modId: 'broken-mod', status: 'quarantined' }),
    ]);
    expect(modded.validateCrossReferences()).toEqual([]);

    // P2 Security Hygiene: reject prototype-pollution path segments
    expect(() =>
      applyPathOp({}, { op: 'replace', path: '/__proto__/polluted', value: true }),
    ).toThrow(/Forbidden prototype key/);
    expect(() =>
      applyPathOp({}, { op: 'replace', path: '/constructor/prototype/evil', value: true }),
    ).toThrow(/Forbidden prototype key/);
  });

  it('produces deterministic sfc32 streams, Rev 4.0 commands/events, fixed-timestep alpha, and multi-layer SpatialHashGrid queries', () => {
    const rngA = SeededRng.forDomain('AUTUMN-2026', 'world');
    const rngB = SeededRng.forDomain('AUTUMN-2026', 'world');
    const rngOther = SeededRng.forDomain('AUTUMN-2026', 'weather');

    const seqA = Array.from({ length: 20 }, () => rngA.next());
    const seqB = Array.from({ length: 20 }, () => rngB.next());
    const seqOther = Array.from({ length: 20 }, () => rngOther.next());
    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqOther);

    const savedState = rngA.getState();
    const expectedNext = [rngA.next(), rngA.next(), rngA.next()];
    rngA.setState(savedState);
    expect([rngA.next(), rngA.next(), rngA.next()]).toEqual(expectedNext);

    // CommandQueue deterministic (tick, seq) draining including Rev 4.0 commands
    const queue = new CommandQueue();
    queue.enqueue(5, { type: 'SET_WEATHER_OVERRIDE', weatherId: 'thunderstorm' });
    queue.enqueue(2, { type: 'SET_ACTIVE_LAYER', layer: 1, portalId: 1 });
    queue.enqueue(2, { type: 'FORAGE_CAVERN_NODE', tx: 14, ty: 18 });
    queue.enqueue(3, { type: 'PLACE_BUILDING', defId: 'cavern_lantern', tx: 15, ty: 18, layer: 1 });
    expect(queue.drainForTick(2).map((c) => c.type)).toEqual(['SET_ACTIVE_LAYER', 'FORAGE_CAVERN_NODE']);
    expect(queue.drainForTick(3).map((c) => c.type)).toEqual(['PLACE_BUILDING']);
    expect(queue.drainForTick(5).map((c) => c.type)).toEqual(['SET_WEATHER_OVERRIDE']);

    // FixedTimestepDriver & schedule blocks
    const driver = new FixedTimestepDriver();
    let ticks = 0;
    const alpha = driver.step(FIXED_DT * 2.5, false, 1, () => {
      ticks++;
    });
    expect(ticks).toBe(2);
    expect(alpha).toBeCloseTo(0.5, 4);
    expect(getScheduleBlockForHour(9.0, false)).toBe('morning_shift');
    expect(getScheduleBlockForHour(9.0, true)).toBe('watch_sleep');
    expect(getScheduleBlockForHour(21.0, true)).toBe('night_patrol');

    // SpatialHashGrid capacity, flags, and multi-layer queries
    const hash = new SpatialHashGrid();
    expect(hash.maxAgents).toBeGreaterThanOrEqual(1024);
    for (let i = 1; i <= 1100; i++) {
      const flag =
        i % 4 === 0
          ? AGENT_FLAG_ENEMY
          : i % 4 === 1
            ? AGENT_FLAG_VILLAGER
            : i % 4 === 2
              ? AGENT_FLAG_PET | AGENT_FLAG_WILDLIFE
              : AGENT_FLAG_BUILDING | AGENT_FLAG_OBSTACLE;
      hash.insert(i, (i % 40) * 1.5, Math.floor(i / 40) * 1.5, flag, 0);
    }
    expect(hash.count).toBe(1100);
    expect(hash.maxAgents).toBeGreaterThanOrEqual(2048);

    const out = new Int32Array(64);
    const enemyHits = hash.queryRadius(6.0, 0, 3.0, AGENT_FLAG_ENEMY, out, 0);
    expect(enemyHits).toBeGreaterThan(0);
    expect(new Set(out.subarray(0, enemyHits)).size).toBe(enemyHits);
    for (let i = 0; i < enemyHits; i++) {
      expect(out[i] % 4).toBe(0);
    }

    // EventBus typed emission & drain for Rev 4.0 events
    const bus = new SimulationEventBus();
    let sawLightning = false;
    let sawLayer = -1;
    bus.on('weather:lightning', (ev) => {
      sawLightning = ev.intensity > 0;
    });
    bus.on('cavern:layerChanged', (ev) => {
      sawLayer = ev.layer;
    });
    bus.emit('weather:changed', {
      prev: 'golden_autumn',
      next: 'thunderstorm',
      windSpeed: 0.85,
      rainIntensity: 1.0,
    });
    bus.emit('weather:lightning', { wx: 40, wz: 32, distanceFactor: 0.4, intensity: 1.0 });
    bus.emit('cavern:portalDiscovered', {
      portalId: 1,
      surfaceTx: 20,
      surfaceTy: 15,
      cavernBiome: 'crystal_grotto',
    });
    bus.emit('cavern:layerChanged', { layer: 1, portalId: 1, focusX: 20, focusY: 15 });
    bus.emit('wildlife:spooked', { wildlifeId: 'autumn_deer', wx: 35, wz: 42 });
    bus.emit('flora:bloomed', { tx: 18, ty: 22, layer: 1, kind: 'glowcap' });

    expect(sawLightning).toBe(true);
    expect(sawLayer).toBe(1);
    expect(bus.drainFrameEvents().length).toBe(6);
    expect(bus.drainFrameEvents().length).toBe(0);
  });

  it('allocates Rev 4.0 WorldGrid and CavernGrid SoA buffers with split fog versions', () => {
    const grid = allocateWorldGrid(128, 128);
    expect(grid.elevation.length).toBe(128 * 128);
    expect(grid.slope.length).toBe(128 * 128);
    expect(grid.waterDepth.length).toBe(128 * 128);
    expect(grid.flowAccum.length).toBe(128 * 128);
    expect(grid.temperature.length).toBe(128 * 128);
    expect(grid.wetness.length).toBe(128 * 128);
    expect(grid.canopyDensity.length).toBe(128 * 128);
    expect(grid.cavePortalAt.length).toBe(128 * 128);
    expect(grid.windGridW).toBe(grid.chunksX * 2);
    expect(grid.windGridH).toBe(grid.chunksY * 2);
    expect(grid.windGridX.length).toBe(grid.windGridW * grid.windGridH);
    expect(grid.windGridZ.length).toBe(grid.windGridW * grid.windGridH);
    expect(grid.moveCost[0]).toBe(MOVE_COST_NORMAL);

    // Split miasmaVersion / seaFogVersion + aggregate fogVersion compatibility
    const initFog = grid.fogVersion;
    grid.miasmaVersion++;
    expect(grid.fogVersion).toBe(initFog + 1);
    grid.seaFogVersion++;
    expect(grid.fogVersion).toBe(initFog + 2);
    grid.fogVersion++;
    expect(grid.seaFogVersion).toBe(3);

    const cavern = allocateCavernGrid(128, 128);
    expect(cavern.solid.length).toBe(128 * 128);
    expect(cavern.solid[0]).toBe(1);
    expect(cavern.moveCost[0]).toBe(MOVE_COST_IMPASSABLE);
    expect(cavern.floorY[0]).toBeLessThan(0);
    expect(cavern.ceilingY[0]).toBeGreaterThan(2);
    expect(cavern.portalAt.length).toBe(128 * 128);
  });
});
