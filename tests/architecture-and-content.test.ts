import { describe, expect, it } from 'vitest';
import { createContentRegistries, DEFAULT_CONTENT, type ModPack } from '../src/content/index.ts';
import { FIXED_DT, FixedTimestepDriver, getScheduleBlockForHour } from '../src/core/clock.ts';
import { CommandQueue } from '../src/core/commands.ts';
import { SimulationEventBus } from '../src/core/events.ts';
import { SeededRng } from '../src/core/prng.ts';
import {
  AGENT_FLAG_ENEMY,
  AGENT_FLAG_PET,
  AGENT_FLAG_VILLAGER,
  SpatialHashGrid,
} from '../src/core/spatialHash.ts';
import {
  buildUiViewModel,
  buildWorldSnapshot,
  computeStateChecksum,
  createFlatTestWorld,
  createInitialSimState,
} from '../src/sim/state.ts';
import { MOVE_COST_BUILDING_BREACH, MOVE_COST_IMPASSABLE } from '../src/world/types.ts';

const HEADLESS_SOURCES = import.meta.glob<string>(
  '../src/{core,content,world,sim,persistence}/**/*.ts',
  { query: '?raw', import: 'default', eager: true },
);

describe('Rev 3.0 Architecture Boundaries & Data-Driven Registries', () => {
  it('enforces zero DOM, Canvas, storage, Math.random, or presentation imports in headless layers', () => {
    const entries = Object.entries(HEADLESS_SOURCES);
    expect(entries.length).toBeGreaterThanOrEqual(22);

    const forbiddenPatterns: Array<{ name: string; regex: RegExp }> = [
      { name: 'window', regex: /\bwindow\b/ },
      { name: 'document', regex: /\bdocument\b/ },
      { name: 'HTMLCanvasElement', regex: /\bHTMLCanvasElement\b/ },
      { name: 'OffscreenCanvas', regex: /\bOffscreenCanvas\b/ },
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

  it('validates all core content registries with zero dangling cross-references and deepFreeze immutability', () => {
    expect(DEFAULT_CONTENT.biomes.size).toBe(8);
    expect(DEFAULT_CONTENT.resources.size).toBe(19);
    expect(DEFAULT_CONTENT.crops.size).toBe(6);
    expect(DEFAULT_CONTENT.recipes.size).toBe(6);
    expect(DEFAULT_CONTENT.buildings.size).toBe(24);
    expect(DEFAULT_CONTENT.jobs.size).toBe(8);
    expect(DEFAULT_CONTENT.traits.size).toBe(17);
    expect(DEFAULT_CONTENT.villagers.size).toBe(12);
    expect(DEFAULT_CONTENT.pets.size).toBe(6);
    expect(DEFAULT_CONTENT.enemies.size).toBe(8);
    expect(DEFAULT_CONTENT.shrines.size).toBe(8);
    expect(DEFAULT_CONTENT.validateCrossReferences()).toEqual([]);

    // Verify specific #10 audit & gameplay invariants
    expect(DEFAULT_CONTENT.buildings.get('cobble_path').isPathFlag).toBe(true);
    expect(DEFAULT_CONTENT.buildings.get('bramble_snare').walkableTrap).toBe(true);
    expect(DEFAULT_CONTENT.enemies.get('brine_herald').witchstoneDrop).toBe(2);

    // Verify deepFreeze prevents mutation
    const candle = DEFAULT_CONTENT.buildings.get('candle_turret');
    expect(Object.isFrozen(candle)).toBe(true);
    expect(Object.isFrozen(candle.cost)).toBe(true);
    expect(() => {
      (candle as { maxHp: number }).maxHp = 9999;
    }).toThrow();
  });

  it('supports topological mod patches (add/replace/remove) and quarantines malformed mods safely', () => {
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
          ops: [{ op: 'replace', path: '/maxHp', value: -500 }], // Fails schema min: 1!
        },
      ],
    };

    // Pass dependentMod BEFORE validMod to confirm topological sort works
    const modded = createContentRegistries([dependentMod, brokenMod, validMod]);
    expect(modded.buildings.get('candle_turret').maxHp).toBe(150);
    expect(modded.buildings.get('candle_turret').coziness).toBe(7);
    expect(modded.jobs.get('woodcutter').preferredTraits).toEqual(['sturdy', 'helpful']);

    // Broken mod quarantined without tainting hearth_beacon
    expect(modded.buildings.get('hearth_beacon').maxHp).toBe(110);
    expect(modded.modDiagnostics).toEqual([
      { modId: 'cozy-boost', status: 'applied' },
      { modId: 'cozy-boost-addon', status: 'applied' },
      expect.objectContaining({ modId: 'broken-mod', status: 'quarantined' }),
    ]);
    expect(modded.validateCrossReferences()).toEqual([]);
  });

  it('produces deterministic sfc32 streams, command ordering, fixed-timestep alpha, and 1024+ SpatialHashGrid queries', () => {
    const rngA = SeededRng.forDomain('AUTUMN-2026', 'world');
    const rngB = SeededRng.forDomain('AUTUMN-2026', 'world');
    const rngOther = SeededRng.forDomain('AUTUMN-2026', 'sim');

    const seqA = Array.from({ length: 20 }, () => rngA.next());
    const seqB = Array.from({ length: 20 }, () => rngB.next());
    const seqOther = Array.from({ length: 20 }, () => rngOther.next());
    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqOther);

    // State save/restore reproducibility
    const savedState = rngA.getState();
    const expectedNext = [rngA.next(), rngA.next(), rngA.next()];
    rngA.setState(savedState);
    expect([rngA.next(), rngA.next(), rngA.next()]).toEqual(expectedNext);

    // CommandQueue deterministic (tick, seq) draining
    const queue = new CommandQueue();
    queue.enqueue(5, { type: 'STOKE_HEARTH' });
    queue.enqueue(2, { type: 'PET_COMPANION', petId: 'bramble_cat' });
    queue.enqueue(2, { type: 'RING_DUSK_BELL' });
    expect(queue.drainForTick(2).map((c) => c.type)).toEqual(['PET_COMPANION', 'RING_DUSK_BELL']);
    expect(queue.drainForTick(4)).toEqual([]);
    expect(queue.drainForTick(5).map((c) => c.type)).toEqual(['STOKE_HEARTH']);

    // FixedTimestepDriver spiral-of-death guard & clock blocks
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

    // SpatialHashGrid capacity >= 1024 + dynamic growth + bitmask filtering
    const hash = new SpatialHashGrid();
    expect(hash.maxAgents).toBeGreaterThanOrEqual(1024);
    for (let i = 1; i <= 1100; i++) {
      const flag = i % 3 === 0 ? AGENT_FLAG_ENEMY : i % 3 === 1 ? AGENT_FLAG_VILLAGER : AGENT_FLAG_PET;
      hash.insert(i, (i % 40) * 1.5, Math.floor(i / 40) * 1.5, flag);
    }
    expect(hash.count).toBe(1100);
    expect(hash.maxAgents).toBeGreaterThanOrEqual(2048);

    const out = new Int32Array(64);
    const enemyHits = hash.queryRadius(4.5, 0, 2.0, AGENT_FLAG_ENEMY, out);
    expect(enemyHits).toBeGreaterThan(0);
    for (let i = 0; i < enemyHits; i++) {
      expect(out[i] % 3).toBe(0);
    }
  });

  it('builds deterministic initial SimState (Lone Cabin & Quick Hamlet), WorldSnapshot, UiViewModel & EventBus', () => {
    const world1 = createFlatTestWorld(64, 64, 'COZY-SEED');
    const world2 = createFlatTestWorld(64, 64, 'COZY-SEED');
    const state1 = createInitialSimState(world1, DEFAULT_CONTENT, {
      seed: 'COZY-SEED',
      mapSize: 64,
      difficulty: 'standard_hearth',
      peacefulMode: false,
      startPreset: 'lone_cabin',
    });
    const state2 = createInitialSimState(world2, DEFAULT_CONTENT, {
      seed: 'COZY-SEED',
      mapSize: 64,
      difficulty: 'standard_hearth',
      peacefulMode: false,
      startPreset: 'lone_cabin',
    });

    expect(computeStateChecksum(state1)).toBe(computeStateChecksum(state2));
    expect(state1.pets.get('bramble_cat')?.adopted).toBe(true);
    expect(state1.crops.size).toBe(1);
    expect(state1.cachedStaticLights.length).toBeGreaterThan(0);

    const snap = buildWorldSnapshot(state1, DEFAULT_CONTENT);
    expect(snap.lights.length).toBeGreaterThan(0);

    // #13 pre-freeze fixes: cabin/obstacle moveCost, zero orphan obstacles, no redundant static light rebuilds
    const cabinIdx = world1.tileIndex(world1.cabinAnchor.tx, world1.cabinAnchor.ty);
    expect(world1.grid.moveCost[cabinIdx]).toBe(MOVE_COST_BUILDING_BREACH);
    for (const obs of state1.obstacles.values()) {
      const obsIdx = world1.tileIndex(obs.tx, obs.ty);
      expect(world1.grid.obstacleAt[obsIdx]).toBe(obs.id);
      expect(world1.grid.moveCost[obsIdx]).toBe(MOVE_COST_IMPASSABLE);
      expect(world1.grid.buildingAt[obsIdx]).toBe(0);
      expect(world1.grid.shrineAt[obsIdx]).toBe(0);
    }
    const cachedRefBefore = state1.cachedStaticLights;
    state1.wardFieldDirty = true;
    state1.lightsDirty = false;
    buildWorldSnapshot(state1, DEFAULT_CONTENT);
    expect(state1.cachedStaticLights).toBe(cachedRefBefore);

    const vm = buildUiViewModel(state1, DEFAULT_CONTENT);
    expect(vm.cabinLevel).toBe(1);
    expect(vm.worldSeed).toBe('COZY-SEED');

    // Quick Start Hamlet preset creates starter town & villagers
    const hamletWorld = createFlatTestWorld(80, 80, 'HAMLET-SEED');
    const hamlet = createInitialSimState(hamletWorld, DEFAULT_CONTENT, {
      seed: 'HAMLET-SEED',
      mapSize: 80,
      difficulty: 'standard_hearth',
      peacefulMode: false,
      startPreset: 'quick_hamlet',
    });
    expect(hamlet.villagers.size).toBe(2);
    expect(hamlet.buildings.size).toBe(4); // Cabin + Cottage + Lumber Mill + Hearth Beacon
    expect(hamlet.onboarding.active).toBe(false);

    // EventBus typed emission & drain
    const bus = new SimulationEventBus();
    let sawDoubled = false;
    bus.on('crop:harvested', (ev) => {
      sawDoubled = ev.doubled;
    });
    bus.emit('crop:harvested', {
      tx: 10,
      ty: 10,
      cropId: 'cinder_pumpkin',
      doubled: true,
      embers: 16,
      provisions: 4,
    });
    expect(sawDoubled).toBe(true);
    expect(bus.drainFrameEvents().length).toBe(1);
    expect(bus.drainFrameEvents().length).toBe(0);
  });
});
