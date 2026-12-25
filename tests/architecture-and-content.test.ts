import { describe, expect, it } from 'vitest';
import {
  CAVERN_BIOMES,
  createContentRegistries,
  DEFAULT_CONTENT,
  EMERGENT_EVENTS,
  MOODLETS,
  TERRAFORM_TOOLS,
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
  TRAIT_AROMA_SOURCE,
  TRAIT_LIGHT_SOURCE,
  TRAIT_WARMTH,
} from '../src/core/spatialHash.ts';
import { DEFAULT_SANDBOX_RULES } from '../src/core/types.ts';
import {
  allocateCavernGrid,
  allocateChemistryGrid,
  allocateWorldGrid,
  MOVE_COST_IMPASSABLE,
  MOVE_COST_NORMAL,
  TILE_FLAG_FROZEN_ICE,
} from '../src/world/types.ts';

const HEADLESS_SOURCES = import.meta.glob<string>(
  '../src/{core,content,world,sim,persistence}/**/*.ts',
  { query: '?raw', import: 'default', eager: true },
);

describe('Rev 5.0 Architecture Boundaries & Data-Driven Registries', () => {
  it('enforces zero UI, 3D, PWA, OSS browser/test-only, DOM, storage, Math.random, or presentation imports in headless layers', () => {
    const entries = Object.entries(HEADLESS_SOURCES);
    expect(entries.length).toBeGreaterThanOrEqual(34);

    const forbiddenPatterns: Array<{ name: string; regex: RegExp }> = [
      { name: 'three import', regex: /from\s+['"]three(?:\/[^'"]*)?['"]/ },
      { name: 'postprocessing import', regex: /from\s+['"]postprocessing(?:\/[^'"]*)?['"]/ },
      { name: 'preact import', regex: /from\s+['"](?:@?preact)(?:\/[^'"]*)?['"]/ },
      { name: 'lucide-preact import', regex: /from\s+['"]lucide-preact(?:\/[^'"]*)?['"]/ },
      { name: '@floating-ui import', regex: /from\s+['"]@floating-ui(?:\/[^'"]*)?['"]/ },
      { name: 'focus-trap import', regex: /from\s+['"]focus-trap(?:\/[^'"]*)?['"]/ },
      { name: 'vite-plugin-pwa import', regex: /from\s+['"](?:vite-plugin-pwa|virtual:pwa-register)(?:\/[^'"]*)?['"]/ },
      { name: 'workbox-window import', regex: /from\s+['"]workbox-window(?:\/[^'"]*)?['"]/ },
      { name: '@fontsource import', regex: /from\s+['"]@fontsource(?:-variable)?(?:\/[^'"]*)?['"]/ },
      { name: 'fast-check import', regex: /from\s+['"]fast-check(?:\/[^'"]*)?['"]/ },
      { name: 'playwright/axe import', regex: /from\s+['"](?:@playwright|@axe-core)(?:\/[^'"]*)?['"]/ },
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

  it('validates all Rev 5.0 content registries with zero dangling cross-references and deepFreeze immutability', () => {
    expect(DEFAULT_CONTENT.biomes.size).toBe(8);
    expect(DEFAULT_CONTENT.resources.size).toBe(23);
    expect(DEFAULT_CONTENT.crops.size).toBe(8);
    expect(DEFAULT_CONTENT.recipes.size).toBe(8);
    expect(DEFAULT_CONTENT.buildings.size).toBe(33);
    expect(DEFAULT_CONTENT.jobs.size).toBe(8);
    expect(DEFAULT_CONTENT.traits.size).toBe(17);
    expect(DEFAULT_CONTENT.villagers.size).toBe(12);
    expect(DEFAULT_CONTENT.pets.size).toBe(6);
    expect(DEFAULT_CONTENT.enemies.size).toBe(8);
    expect(DEFAULT_CONTENT.shrines.size).toBe(9);
    expect(DEFAULT_CONTENT.weathers.size).toBe(6);
    expect(DEFAULT_CONTENT.cavernBiomes.size).toBe(6);
    expect(DEFAULT_CONTENT.wildlife.size).toBe(7);
    expect(DEFAULT_CONTENT.moodlets.size).toBe(16);
    expect(DEFAULT_CONTENT.emergentEvents.size).toBe(6);
    expect(DEFAULT_CONTENT.terraformTools.size).toBe(5);
    expect(Object.keys(DEFAULT_CONTENT.obstacles).length).toBe(8);
    expect(DEFAULT_CONTENT.validateCrossReferences()).toEqual([]);

    // Preserved Rev 3.0 & Rev 4.0 invariants
    expect(DEFAULT_CONTENT.buildings.get('cobble_path').isPathFlag).toBe(true);
    expect(DEFAULT_CONTENT.buildings.get('cobble_path').allowBothLayers).toBe(true);
    expect(DEFAULT_CONTENT.buildings.get('bramble_snare').walkableTrap).toBe(true);
    expect(DEFAULT_CONTENT.enemies.get('brine_herald').witchstoneDrop).toBe(2);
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

    // Rev 5.0 sandbox props, wild_fox, moodlets, emergent events & terraform tools
    expect(DEFAULT_CONTENT.buildings.get('hearth_bonfire').isSocialHub).toBe(true);
    expect(DEFAULT_CONTENT.buildings.get('hearth_bonfire').size).toEqual([2, 2]);
    expect(DEFAULT_CONTENT.buildings.get('wind_chime_post').category).toBe('decor');
    expect(DEFAULT_CONTENT.buildings.get('autumn_birdhouse').coziness).toBe(7);
    expect(DEFAULT_CONTENT.buildings.get('wishing_lantern_arch').size).toEqual([2, 1]);
    expect(DEFAULT_CONTENT.buildings.get('stone_stepping_ford').requiresWater).toBe(true);
    expect(DEFAULT_CONTENT.buildings.get('stone_stepping_ford').isBridge).toBe(true);
    expect(DEFAULT_CONTENT.wildlife.get('wild_fox').nativeLayer).toBe(0);

    // Frozen Rev 4.0 & Rev 5.0 top-level dictionaries
    expect(Object.keys(WEATHERS).length).toBe(6);
    expect(Object.keys(CAVERN_BIOMES).length).toBe(6);
    expect(Object.keys(WILDLIFE).length).toBe(7);
    expect(Object.keys(MOODLETS).length).toBe(16);
    expect(Object.keys(EMERGENT_EVENTS).length).toBe(6);
    expect(Object.keys(TERRAFORM_TOOLS).length).toBe(5);
    expect(Object.isFrozen(WEATHERS)).toBe(true);
    expect(Object.isFrozen(WEATHERS.thunderstorm)).toBe(true);
    expect(Object.isFrozen(CAVERN_BIOMES.crystal_grotto)).toBe(true);
    expect(Object.isFrozen(WILDLIFE.wild_fox)).toBe(true);
    expect(Object.isFrozen(MOODLETS)).toBe(true);
    expect(Object.isFrozen(MOODLETS.bucket_brigade_hero)).toBe(true);
    expect(Object.isFrozen(EMERGENT_EVENTS)).toBe(true);
    expect(Object.isFrozen(EMERGENT_EVENTS.bonfire_music_night)).toBe(true);
    expect(Object.isFrozen(TERRAFORM_TOOLS)).toBe(true);
    expect(Object.isFrozen(TERRAFORM_TOOLS.sculpt_water)).toBe(true);
    expect(TERRAFORM_TOOLS.sculpt_water.modifiesWater).toBe(true);

    // Verify deepFreeze prevents mutation
    const candle = DEFAULT_CONTENT.buildings.get('candle_turret');
    expect(Object.isFrozen(candle)).toBe(true);
    expect(Object.isFrozen(candle.cost)).toBe(true);
    expect(() => {
      (candle as { maxHp: number }).maxHp = 9999;
    }).toThrow();
    expect(() => {
      (MOODLETS.toasty_hearthside as { delta: number }).delta = 99;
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
        {
          table: 'moodlets',
          targetId: 'toasty_hearthside',
          ops: [{ op: 'replace', path: '/delta', value: 15 }],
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
    expect(modded.moodlets.get('toasty_hearthside').delta).toBe(15);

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

  it('produces deterministic sfc32 streams, Rev 5.0 commands/events, fixed-timestep alpha, and TraitMask SpatialHashGrid queries', () => {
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

    // CommandQueue deterministic (tick, seq) draining including Rev 5.0 commands
    const queue = new CommandQueue();
    queue.enqueue(5, { type: 'SET_ACTIVE_EVENT_DEBUG', eventId: 'bonfire_music_night' });
    queue.enqueue(2, { type: 'TERRAFORM_TILE', tool: 'sculpt_water', tx: 30, ty: 32 });
    queue.enqueue(2, { type: 'SET_SANDBOX_RULES', patch: { creativeFreeBuild: true } });
    queue.enqueue(3, { type: 'LEAVE_WILDLIFE_OFFERING', tx: 31, ty: 32, resourceId: 'wisp_berry' });
    queue.enqueue(3, { type: 'DOUSE_FIRE', tx: 29, ty: 31 });
    queue.enqueue(4, { type: 'ACCEPT_PEDDLER_OFFER', offerIndex: 0 });
    queue.enqueue(4, { type: 'LEARN_RUMOR', villagerId: 7 });
    expect(queue.drainForTick(2).map((c) => c.type)).toEqual(['TERRAFORM_TILE', 'SET_SANDBOX_RULES']);
    expect(queue.drainForTick(3).map((c) => c.type)).toEqual(['LEAVE_WILDLIFE_OFFERING', 'DOUSE_FIRE']);
    expect(queue.drainForTick(4).map((c) => c.type)).toEqual(['ACCEPT_PEDDLER_OFFER', 'LEARN_RUMOR']);
    expect(queue.drainForTick(5).map((c) => c.type)).toEqual(['SET_ACTIVE_EVENT_DEBUG']);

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

    // SpatialHashGrid capacity, flags, traits, and multi-layer queries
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
      const trait = i % 4 === 3 ? TRAIT_WARMTH | TRAIT_LIGHT_SOURCE | TRAIT_AROMA_SOURCE : 0;
      hash.insert(i, (i % 40) * 1.5, Math.floor(i / 40) * 1.5, flag, 0, trait);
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

    const warmHits = hash.queryByTrait(6.0, 0, 4.5, TRAIT_WARMTH | TRAIT_AROMA_SOURCE, out, 0);
    expect(warmHits).toBeGreaterThan(0);
    for (let i = 0; i < warmHits; i++) {
      expect(out[i] % 4).toBe(3);
    }

    // EventBus typed emission & drain for Rev 5.0 events
    const bus = new SimulationEventBus();
    let sawFire = false;
    let sawEvent = '';
    bus.on('chemistry:fireIgnited', (ev) => {
      sawFire = ev.cause === 'lightning';
    });
    bus.on('event:started', (ev) => {
      sawEvent = ev.eventId;
    });
    bus.emit('chemistry:fireIgnited', { tx: 22, ty: 19, cause: 'lightning' });
    bus.emit('chemistry:fireExtinguished', { tx: 22, ty: 19, by: 'villager', villagerId: 3 });
    bus.emit('chemistry:iceChanged', { tx: 34, ty: 28, frozen: true });
    bus.emit('chemistry:volunteerSprouted', { tx: 23, ty: 20, kind: 'cinder_pumpkin', layer: 0 });
    bus.emit('chemistry:windChime', { wx: 40, wy: 40, windSpeed: 0.72, pitchIdx: 3 });
    bus.emit('sandbox:terraformed', { tx: 30, ty: 32, tool: 'sculpt_water', waterChanged: true });
    bus.emit('sandbox:rulesChanged', { rules: { ...DEFAULT_SANDBOX_RULES, creativeFreeBuild: true } });
    bus.emit('villager:moodletGained', {
      villagerId: 3,
      moodletId: 'bucket_brigade_hero',
      label: 'Bucket Brigade Hero',
      delta: 14,
    });
    bus.emit('villager:rumorShared', {
      fromId: 3,
      toId: 4,
      rumorId: 'rumor-1',
      kind: 'undiscovered_portal',
      tx: 14,
      ty: 55,
      layer: 0,
    });
    bus.emit('villager:wishFulfilled', {
      villagerId: 3,
      wishId: 'wish-1',
      title: 'Waterfall Bench',
      wx: 42,
      wy: 38,
    });
    bus.emit('event:started', {
      eventId: 'bonfire_music_night',
      label: 'Spontaneous Bonfire Music Night',
      focusX: 40,
      focusY: 40,
    });
    bus.emit('event:ended', { eventId: 'bonfire_music_night' });
    bus.emit('wildlife:befriended', { wildlifeId: 'wild_fox', trust: 45, wx: 38, wy: 41 });
    bus.emit('wildlife:trinketDropped', {
      wildlifeId: 'island_crow',
      wx: 41,
      wy: 39,
      resourceId: 'witchstone',
      amount: 1,
    });

    expect(sawFire).toBe(true);
    expect(sawEvent).toBe('bonfire_music_night');
    expect(bus.drainFrameEvents().length).toBe(14);
    expect(bus.drainFrameEvents().length).toBe(0);
  });

  it('allocates Rev 5.0 WorldGrid, CavernGrid, and ChemistryGrid SoA buffers cleanly', () => {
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
    expect(grid.terrainVersion).toBe(1);
    expect(grid.waterVersion).toBe(1);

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

    const chem = allocateChemistryGrid(80, 80);
    expect(chem.width).toBe(80);
    expect(chem.height).toBe(80);
    expect(chem.heat.length).toBe(6400);
    expect(chem.frost.length).toBe(6400);
    expect(chem.ice.length).toBe(6400);
    expect(chem.iceMask.length).toBe(6400);
    expect(chem.fire.length).toBe(6400);
    expect(chem.ash.length).toBe(6400);
    expect(chem.fertility.length).toBe(6400);
    expect(chem.fertility[0]).toBeCloseTo(0.75, 4);
    expect(chem.aroma.length).toBe(6400);
    expect(chem.light.length).toBe(6400);
    expect(chem.sound.length).toBe(6400);
    expect(chem.activeFireCount).toBe(0);
    expect(chem.frozenTileCount).toBe(0);
    expect(chem.chemistryVersion).toBe(1);
    expect(TILE_FLAG_FROZEN_ICE).toBe(1);
  });
});
