import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '../src/content/index.ts';
import type {
  BuildingId,
  CommandResult,
  EnemyId,
  EntityId,
  JobId,
  VillagerArchetypeId,
} from '../src/core/types.ts';
import { SimulationEngine } from '../src/sim/engine.ts';
import {
  createFlatTestWorld,
  createInitialSimState,
  type BuildingEntity,
  type DawnSummary,
  type PhaseTransitionSignal,
  type SimState,
  type SimSystemBundle,
  type VillagerEntity,
} from '../src/sim/state.ts';
import {
  castHearthSpark,
  collectDropsNear,
  stepCombat,
} from '../src/sim/systems/combatSystem.ts';
import { collectWardEmitters, stepFog } from '../src/sim/systems/fogSystem.ts';
import {
  buildWaveForecast,
  spawnEnemyEntity,
  startNightWave,
} from '../src/sim/systems/waveSystem.ts';
import {
  MOVE_COST_BUILDING_BREACH,
  MOVE_COST_NORMAL,
  MOVE_COST_ROUGH,
  MOVE_COST_WALL_BREACH,
} from '../src/world/types.ts';

interface CadenceSpy {
  stepTimeCalls: number;
  stepCombatCalls: number;
  stepPetsCalls: number;
  stepAutoRepairCalls: number;
  stepVillagersCalls: number;
  villagerSlotsSeen: number[];
  stepFogCalls: number;
  stepFogTicks: number[];
  stepSchedulesCalls: number;
  stepEconomyCalls: number;
  stepRelationshipsCalls: number;
  stepProgressionCalls: number;
  stepOnboardingCalls: number;
  flowRebuildCalls: number;
  resolveDawnCalls: Array<{ survived: boolean; nightNumber: number }>;
  onDayStartCalls: number;
}

function ok(entityId?: EntityId): CommandResult {
  return entityId !== undefined ? { ok: true, reason: 'ok', entityId } : { ok: true, reason: 'ok' };
}

function placeTestBuilding(
  state: SimState,
  defId: BuildingId,
  tx: number,
  ty: number,
  level = 1,
): BuildingEntity {
  const def = DEFAULT_CONTENT.buildings.get(defId);
  const id = state.nextEntityId++;
  const maxHp = Math.round(def.maxHp * (level > 1 ? 1.4 : 1));
  const entity: BuildingEntity = {
    id,
    defId,
    tx,
    ty,
    width: def.size[0],
    height: def.size[1],
    level,
    hp: maxHp,
    maxHp,
    ruined: false,
    constructionProgress: 1,
    overbright: false,
    cooldown: 0,
    lastAngle: 0,
    pulseTimer: 0,
    targeting: 'closest',
    assignedVillagerIds: [],
  };
  state.buildings.set(id, entity);
  const moveCost = def.walkableTrap
    ? MOVE_COST_ROUGH
    : def.isWall
      ? MOVE_COST_WALL_BREACH
      : MOVE_COST_BUILDING_BREACH;
  for (let dy = 0; dy < def.size[1]; dy++) {
    for (let dx = 0; dx < def.size[0]; dx++) {
      const idx = state.world.tileIndex(tx + dx, ty + dy);
      if (!def.isPathFlag) {
        state.world.grid.buildingAt[idx] = id;
      }
      state.world.updateMoveCostAt(tx + dx, ty + dy, moveCost);
    }
  }
  state.wardFieldDirty = true;
  state.flowFieldDirty = true;
  state.lightsDirty = true;
  return entity;
}

function addTestVillager(
  state: SimState,
  archetypeId: VillagerArchetypeId,
  x: number,
  y: number,
  jobId: JobId | null,
  overrides: Partial<VillagerEntity> = {},
): VillagerEntity {
  const tmpl = DEFAULT_CONTENT.villagers.get(archetypeId);
  const id = state.nextEntityId++;
  const v: VillagerEntity = {
    id,
    archetypeId,
    name: tmpl.name,
    title: tmpl.title,
    visualVariant: 0,
    traits: tmpl.traits,
    preferredJob: tmpl.preferredJob,
    favoriteGift: tmpl.favoriteGift,
    x,
    y,
    prevX: x,
    prevY: y,
    facingX: 1,
    homeId: null,
    jobId,
    workplaceId: null,
    scheduleBlock: jobId === 'night_watch' ? 'night_patrol' : 'morning_shift',
    taskKind: jobId === 'night_watch' ? 'patrol' : 'idle',
    taskTargetX: x,
    taskTargetY: y,
    taskTimer: 0,
    activePath: [],
    pathIndex: 0,
    pendingPath: null,
    reservedKey: null,
    indoors: false,
    warmth: 90,
    rest: 90,
    social: 80,
    mood: 'cozy',
    spookedTimer: 0,
    playerFriendship: 100,
    chattedToday: false,
    giftedToday: false,
    perkUnlocked: false,
    bonds: {},
    activeFavor: null,
    speechTopic: null,
    speechTimer: 0,
    ...overrides,
  };
  state.villagers.set(id, v);
  return v;
}

function createMockSystemBundle(spy?: CadenceSpy): SimSystemBundle {
  return {
    stepTime(state, _content, _bus, dt): PhaseTransitionSignal {
      if (spy) spy.stepTimeCalls++;
      state.phaseElapsed += dt;
      if (state.phase === 'day') {
        state.clockHour = 6 + Math.min(11.5, (state.phaseElapsed / state.dayDurationSeconds) * 11.5);
        if (state.phaseElapsed >= state.dayDurationSeconds) {
          return 'to_dusk';
        }
      } else if (state.phase === 'dusk') {
        state.clockHour = 17.5 + Math.min(2.0, (state.phaseElapsed / state.duskDurationSeconds) * 2.0);
        if (state.phaseElapsed >= state.duskDurationSeconds) {
          return 'to_night';
        }
      }
      return 'none';
    },
    onDayStart(state) {
      if (spy) spy.onDayStartCalls++;
      state.day++;
      state.moonModifier = state.peacefulMode ? 'peaceful_autumn' : 'none';
      const cabin = state.buildings.get(state.cabinBuildingId);
      if (cabin && cabin.hp <= 0) {
        cabin.hp = Math.ceil(cabin.maxHp * 0.5);
      }
    },
    resolveDawn(state, _content, bus, survived): DawnSummary {
      if (spy) spy.resolveDawnCalls.push({ survived, nightNumber: state.day });
      if (survived) state.totalNightsSurvived++;
      const summary: DawnSummary = {
        nightNumber: state.day,
        survived,
        monstersDefeated: state.nightStats.monstersDefeated,
        embersEarned: state.nightStats.embersCollected,
        timberBonus: survived ? 4 : 0,
        stoneBonus: survived ? 2 : 0,
        cropsMatured: 0,
        buildingsRepaired: 0,
        cozinessDelta: 0,
        reclaimedPct: state.reclaimedPct,
        bossDefeated: state.nightStats.bossDefeated,
      };
      bus.emit('dawn:resolved', {
        nightNumber: summary.nightNumber,
        survived,
        repairedCount: 0,
        cropsMatured: 0,
        bossDefeated: summary.bossDefeated,
      });
      return summary;
    },
    ringDuskBell(state) {
      if (state.phase === 'dawn_summary') return { ok: false, reason: 'dawn_summary_active' };
      if (state.phase === 'night') return { ok: false, reason: 'not_day' };
      return ok();
    },
    dismissDawnSummary(state) {
      if (state.phase !== 'dawn_summary') return { ok: false, reason: 'not_day' };
      return ok();
    },
    computeOnboardingPointer() {
      return null;
    },
    tendTile() {
      return ok();
    },
    clearObstacle() {
      return ok();
    },
    buySeed() {
      return ok();
    },
    stepFarmingDaily() {
      return 0;
    },
    placeBuilding(state, _content, _bus, defId, tx, ty) {
      const b = placeTestBuilding(state, defId, tx, ty, 1);
      return ok(b.id);
    },
    upgradeBuilding(state, _content, _bus, entityId) {
      const b = state.buildings.get(entityId);
      if (!b) return { ok: false, reason: 'not_found' };
      b.level++;
      return ok(b.id);
    },
    repairBuilding(state, _content, _bus, entityId) {
      const b = state.buildings.get(entityId);
      if (!b) return { ok: false, reason: 'not_found' };
      b.ruined = false;
      b.hp = b.maxHp;
      return ok(b.id);
    },
    salvageBuilding(state, _content, _bus, entityId) {
      if (!state.buildings.delete(entityId)) return { ok: false, reason: 'not_found' };
      return ok(entityId);
    },
    setTowerTargeting(state, _bus, entityId, targeting) {
      const b = state.buildings.get(entityId);
      if (!b) return { ok: false, reason: 'not_found' };
      b.targeting = targeting;
      return ok(b.id);
    },
    stepBuildingAutoRepair() {
      if (spy) spy.stepAutoRepairCalls++;
      return 0;
    },
    stepEconomy1Hz() {
      if (spy) spy.stepEconomyCalls++;
    },
    stokeHearth(state) {
      state.cabinWarmth = Math.min(state.cabinMaxWarmth, state.cabinWarmth + 20);
      return ok();
    },
    upgradeCabin() {
      return ok();
    },
    craftRecipe() {
      return ok();
    },
    useCraftedItem() {
      return ok();
    },
    stepVillagers(_state, _content, _bus, _dt, staggerSlot) {
      if (spy) {
        spy.stepVillagersCalls++;
        spy.villagerSlotsSeen.push(staggerSlot);
      }
    },
    welcomeVisitor() {
      return ok();
    },
    assignVillagerJob() {
      return ok();
    },
    assignVillagerHome() {
      return ok();
    },
    stepSchedules() {
      if (spy) spy.stepSchedulesCalls++;
    },
    stepRelationships1Hz() {
      if (spy) spy.stepRelationshipsCalls++;
    },
    chatVillager() {
      return ok();
    },
    giftVillager() {
      return ok();
    },
    completeFavor() {
      return ok();
    },
    stepPets() {
      if (spy) spy.stepPetsCalls++;
    },
    petCompanion() {
      return ok();
    },
    treatCompanion() {
      return ok();
    },
    adoptPet() {
      return ok();
    },
    stepOnboarding() {
      if (spy) spy.stepOnboardingCalls++;
    },
    skipOnboarding() {
      return ok();
    },
    restartOnboarding() {
      return ok();
    },
    stepProgression1Hz() {
      if (spy) spy.stepProgressionCalls++;
    },
    cleanseShrine() {
      return ok();
    },
    useShrineBlessing() {
      return ok();
    },
    lightGrandLighthouse(state) {
      state.lighthouseLit = true;
      return ok();
    },

    // Real Worker C systems under test:
    stepFog(state, content, bus, dtFog, runDiffusionTick) {
      if (spy) {
        spy.stepFogCalls++;
        spy.stepFogTicks.push(state.tick);
      }
      stepFog(state, content, bus, dtFog, runDiffusionTick);
    },
    buildWaveForecast,
    startNightWave,
    stepCombat(state, content, bus, spatialHash, dt) {
      if (spy) spy.stepCombatCalls++;
      stepCombat(state, content, bus, spatialHash, dt);
    },
    castHearthSpark,
    collectDropsNear,
  };
}

function createTestEngine(seed = 'COMBAT-TEST', spy?: CadenceSpy) {
  const world = createFlatTestWorld(64, 64, seed);
  if (spy) {
    const origRebuild = world.rebuildFlowField.bind(world);
    world.rebuildFlowField = (goals) => {
      spy.flowRebuildCalls++;
      origRebuild(goals);
    };
  }
  const state = createInitialSimState(world, DEFAULT_CONTENT, {
    seed,
    mapSize: 64,
    difficulty: 'standard_hearth',
    peacefulMode: false,
    startPreset: 'lone_cabin',
  });
  state.paused = false;
  const engine = new SimulationEngine(state, DEFAULT_CONTENT, createMockSystemBundle(spy));
  return { engine, state, world };
}

describe('SimulationEngine Cadences, Commands & Deterministic Replay', () => {
  it('enforces exact 60 / <=15 / 6 / 4 / 1 Hz staggered cadences and dispatches commands deterministically', () => {
    const spy: CadenceSpy = {
      stepTimeCalls: 0,
      stepCombatCalls: 0,
      stepPetsCalls: 0,
      stepAutoRepairCalls: 0,
      stepVillagersCalls: 0,
      villagerSlotsSeen: [],
      stepFogCalls: 0,
      stepFogTicks: [],
      stepSchedulesCalls: 0,
      stepEconomyCalls: 0,
      stepRelationshipsCalls: 0,
      stepProgressionCalls: 0,
      stepOnboardingCalls: 0,
      flowRebuildCalls: 0,
      resolveDawnCalls: [],
      onDayStartCalls: 0,
    };

    const { engine, state } = createTestEngine('CADENCE-CHECK', spy);

    // Enqueue commands out of tick order to verify deterministic draining
    engine.enqueue({ type: 'SELECT_SEED', cropId: 'moonbloom' }, 5);
    engine.enqueue({ type: 'SET_TIME_CONTROL', speed: 2 }, 2);
    engine.enqueue({ type: 'PLACE_BUILDING', defId: 'candle_turret', tx: 36, ty: 32 }, 2);

    // Step exactly 60 ticks (1 simulated second)
    engine.stepFixed(60);

    expect(state.tick).toBe(60);
    expect(state.speed).toBe(2);
    expect(state.selectedSeed).toBe('moonbloom');
    expect(engine.getState()).toBe(state);

    // 60 Hz systems ran every single tick
    expect(spy.stepTimeCalls).toBe(60);
    expect(spy.stepCombatCalls).toBe(60);
    expect(spy.stepPetsCalls).toBe(60);
    expect(spy.stepAutoRepairCalls).toBe(60);
    expect(spy.stepVillagersCalls).toBe(60);

    // 6 Hz staggered slots cycle 0..9 cleanly (6 times each across 60 ticks)
    for (let slot = 0; slot < 10; slot++) {
      expect(spy.villagerSlotsSeen.filter((s) => s === slot).length).toBe(6);
    }

    // Strict 4 Hz fog cadence: ticks 0, 15, 30, 45 (never 60 Hz!)
    expect(spy.stepFogCalls).toBe(4);
    expect(spy.stepFogTicks).toEqual([0, 15, 30, 45]);

    // 1 Hz macro systems: tick 0 only during [0..59]
    expect(spy.stepSchedulesCalls).toBe(1);
    expect(spy.stepEconomyCalls).toBe(1);
    expect(spy.stepRelationshipsCalls).toBe(1);
    expect(spy.stepProgressionCalls).toBe(1);
    expect(spy.stepOnboardingCalls).toBe(1);

    // <= 15 Hz debounced flow rebuild: initial dirty (tick 0) + post-build dirty (tick 4) = 2 rebuilds
    expect(spy.flowRebuildCalls).toBe(2);

    // Snapshot & ViewModel contracts
    const snap = engine.getSnapshot();
    const vm = engine.getUiViewModel();
    expect(snap.tick).toBe(60);
    expect(vm.selectedSeed).toBe('moonbloom');
    expect(vm.waveForecast).not.toBeNull();
    expect(engine.drainFrameEvents().length).toBeGreaterThan(0);
    expect(engine.drainFrameEvents().length).toBe(0);
  });

  it('produces bitwise-identical checksums across 5 full Day/Dusk/Night/Dawn replay cycles', () => {
    const runFiveDayReplay = (seed: string): number[] => {
      const { engine, state } = createTestEngine(seed);
      // Place perimeter defenses around the clearing for real multi-night combat
      engine.dispatch({ type: 'PLACE_BUILDING', defId: 'candle_turret', tx: 36, ty: 32 });
      engine.dispatch({ type: 'PLACE_BUILDING', defId: 'candle_turret', tx: 27, ty: 32 });
      engine.dispatch({ type: 'PLACE_BUILDING', defId: 'lantern_spire', tx: 32, ty: 27 });
      engine.dispatch({ type: 'PLACE_BUILDING', defId: 'jack_o_cannon', tx: 32, ty: 36 });
      engine.dispatch({ type: 'PLACE_BUILDING', defId: 'salt_bell_ward', tx: 35, ty: 35 });

      const dailyChecksums: number[] = [];

      for (let day = 1; day <= 5; day++) {
        // Run brief morning activity
        engine.stepFixed(30);
        // Ring Dusk Bell -> Dusk
        expect(engine.dispatch({ type: 'RING_DUSK_BELL' }).ok).toBe(true);
        expect(state.phase).toBe('dusk');

        // Let Dusk run 120 ticks (2s) so 4 Hz Sea-Fog creeps ashore, then start Night via Dusk Bell
        engine.stepFixed(120);
        expect(engine.dispatch({ type: 'RING_DUSK_BELL' }).ok).toBe(true);
        expect(state.phase).toBe('night');

        // Fight until dawn_summary (cast player Hearth Sparks periodically at closest enemy)
        let guard = 0;
        while (state.phase === 'night' && guard < 3600) {
          if (guard % 90 === 0 && state.enemies.size > 0) {
            const firstEnemy = state.enemies.values().next().value;
            if (firstEnemy) {
              engine.dispatch({
                type: 'CAST_HEARTH_SPARK',
                wx: firstEnemy.x,
                wy: firstEnemy.y,
              });
            }
          }
          engine.stepFixed(1);
          guard++;
        }

        expect(state.phase).toBe('dawn_summary');
        expect(state.lastDawnSummary).not.toBeNull();
        dailyChecksums.push(engine.getChecksum());

        // Dismiss Dawn Summary -> next Day
        expect(engine.dispatch({ type: 'DISMISS_DAWN_SUMMARY' }).ok).toBe(true);
        expect(state.phase).toBe('day');
        expect(state.day).toBe(day + 1);
      }

      return dailyChecksums;
    };

    const runA = runFiveDayReplay('DETERMINISTIC-5-DAY');
    const runB = runFiveDayReplay('DETERMINISTIC-5-DAY');
    const runOther = runFiveDayReplay('DIFFERENT-ISLAND');

    expect(runA).toEqual(runB);
    expect(runA[4]).not.toBe(runOther[4]);
  });

  it('orchestrates Peaceful Mode and All Hallows Festival dusk straight to Sunrise without combat', () => {
    const spy: CadenceSpy = {
      stepTimeCalls: 0,
      stepCombatCalls: 0,
      stepPetsCalls: 0,
      stepAutoRepairCalls: 0,
      stepVillagersCalls: 0,
      villagerSlotsSeen: [],
      stepFogCalls: 0,
      stepFogTicks: [],
      stepSchedulesCalls: 0,
      stepEconomyCalls: 0,
      stepRelationshipsCalls: 0,
      stepProgressionCalls: 0,
      stepOnboardingCalls: 0,
      flowRebuildCalls: 0,
      resolveDawnCalls: [],
      onDayStartCalls: 0,
    };

    const { engine, state } = createTestEngine('PEACEFUL-FLOW', spy);
    engine.dispatch({ type: 'SET_PEACEFUL_MODE', enabled: true });
    expect(state.waveForecast?.totalEnemies).toBe(0);

    engine.dispatch({ type: 'RING_DUSK_BELL' });
    expect(state.phase).toBe('dusk');

    // Ring Dusk Bell again to conclude dusk -> skips night straight into dawn_summary!
    engine.dispatch({ type: 'RING_DUSK_BELL' });
    expect(state.phase).toBe('dawn_summary');
    expect(spy.resolveDawnCalls).toHaveLength(1);
    expect(spy.resolveDawnCalls[0].survived).toBe(true);
    expect(state.enemies.size).toBe(0);
  });
});

describe('Coastal Combat: All 8 Enemies, Towers, Salt-Bell, Night Watch & Cozy Safety', () => {
  it('supports all 8 enemy behaviors, anti-fog Lantern Spire bonus, stealth Bog Wraith, and Brine Herald boss + 2 witchstone drop', () => {
    const { engine, state } = createTestEngine('ALL-8-ENEMIES');
    state.phase = 'night';
    state.moonModifier = 'blood_moon';
    state.nightStats.elapsed = 1;
    // Keep night active across isolated enemy sub-tests by holding a delayed sentinel entry
    state.waveQueue = [{ delay: 999, enemyDefId: 'fog_wisp', sectorIdx: 0, spawnTileIdx: 0 }];

    // 1. Fog Wisp takes 1.4x anti-fog damage from Lantern Spire
    const spire = placeTestBuilding(state, 'lantern_spire', 36, 32, 1);
    const wisp = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'fog_wisp', 39, 32.5);
    const wispInitialHp = wisp.hp;
    engine.stepFixed(20);
    // Lantern Spire base dmg 24 * 1.4 = 34 > wisp HP (~28-34) -> kills or chunks wisp with crit
    expect(wisp.hp < wispInitialHp - 24 || !state.enemies.has(wisp.id)).toBe(true);
    state.buildings.delete(spire.id);
    state.enemies.clear();
    state.projectiles.clear();

    // 2. Bog Wraith starts stealthed & flying: Candle Turret ignores it until unstealthed by Wisp Pup / Lantern Spire
    const candle = placeTestBuilding(state, 'candle_turret', 36, 32, 1);
    const wraith = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'bog_wraith', 39, 32.5);
    expect(wraith.flying).toBe(true);
    expect(wraith.stealthed).toBe(true);
    engine.stepFixed(15);
    // Still stealthed -> candle did NOT shoot it
    expect(state.projectiles.size).toBe(0);

    // Adopt Wisp the Ghost Pup nearby -> exposes stealth & slows, letting Candle Turret fire & hit!
    const wispPup = state.pets.get('wisp_pup')!;
    wispPup.adopted = true;
    wispPup.x = 38.5;
    wispPup.y = 32.5;
    const wraithHpBefore = wraith.hp;
    engine.stepFixed(2);
    expect(wraith.stealthed).toBe(false);
    expect(wraith.slowFactor).toBeGreaterThanOrEqual(0.2);
    expect(state.projectiles.size).toBeGreaterThan(0);
    engine.stepFixed(15);
    expect(wraith.hp).toBeLessThan(wraithHpBefore);
    state.buildings.delete(candle.id);
    state.enemies.clear();
    state.projectiles.clear();

    // 3. Briar Stalker vs Briar Wall (1.6x wall dmg) & Bramble Snare slow/bleed counterplay
    const wall = placeTestBuilding(state, 'briar_wall', 36, 32, 2); // T2 reflects thorns!
    const snare = placeTestBuilding(state, 'bramble_snare', 37, 32, 1);
    const stalker = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'briar_stalker', 37.3, 32.5);
    const wallHpBefore = wall.hp;
    const stalkerHpBefore = stalker.hp;
    engine.stepFixed(60);
    expect(stalker.slowFactor).toBeGreaterThanOrEqual(0.45);
    expect(stalker.hp).toBeLessThan(stalkerHpBefore);
    expect(wall.hp).toBeLessThan(wallHpBefore);
    expect(snare.hp).toBe(snare.maxHp); // Walkable trap never attacked by enemies!
    state.buildings.delete(wall.id);
    state.buildings.delete(snare.id);
    state.enemies.clear();

    // 4. Cinder Imp & Saltbone Raider attack perimeter structures steadily
    const fence = placeTestBuilding(state, 'briar_wall', 36, 34, 1);
    const imp = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'cinder_imp', 37.2, 34.5);
    const raider = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'saltbone_raider', 37.5, 34.5);
    const fenceHpStart = fence.hp;
    engine.stepFixed(90);
    expect(fence.hp).toBeLessThan(fenceHpStart);
    expect(imp.id).toBeGreaterThan(0);
    expect(raider.id).toBeGreaterThan(0);
    state.buildings.delete(fence.id);
    state.enemies.clear();

    // 5. Hollow Shambler hurls ranged brine_boulder from ~3 tiles away
    const targetWall = placeTestBuilding(state, 'briar_wall', 36, 30, 1);
    spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'hollow_shambler', 39.2, 30.5);
    let sawBoulder = false;
    engine.bus.on('combat:projectileImpact', (ev) => {
      if (ev.kind === 'brine_boulder') sawBoulder = true;
    });
    engine.stepFixed(120);
    expect(sawBoulder).toBe(true);
    expect(targetWall.hp).toBeLessThan(targetWall.maxHp);
    state.buildings.delete(targetWall.id);
    state.enemies.clear();
    state.projectiles.clear();

    // 6. Brine Leviathan Herald Boss: trails live Sea-Fog, summons 2 fog_wisps every 6.5s, drops 2 witchstone!
    let bossSpawnEventFired = false;
    engine.bus.on('combat:bossSpawned', (ev) => {
      if (ev.enemyDefId === 'brine_herald') bossSpawnEventFired = true;
    });

    const herald = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'brine_herald', 44.5, 32.5);
    expect(bossSpawnEventFired).toBe(true);
    const bossTileIdx = state.world.tileIndex(44, 32);
    state.world.grid.seaFogCurr[bossTileIdx] = 0;

    // Fast-forward summon timer close to trigger & step
    herald.summonTimer = 0.05;
    engine.stepFixed(10);

    // Boss trailed live Sea-Fog (>= 0.35) & summoned 2 fog_wisps!
    expect(state.world.grid.seaFogCurr[bossTileIdx]).toBeGreaterThanOrEqual(0.35);
    const summonedWisps = Array.from(state.enemies.values()).filter((e) => e.defId === 'fog_wisp');
    expect(summonedWisps.length).toBe(2);

    // Finish the Brine Herald with a Hearth Spark and verify 2🔮 witchstone drop + collection!
    herald.hp = 5;
    state.sparkCooldown = 0;
    const sparkRes = engine.dispatch({ type: 'CAST_HEARTH_SPARK', wx: herald.x, wy: herald.y });
    expect(sparkRes.ok).toBe(true);
    engine.stepFixed(90);

    expect(state.enemies.has(herald.id)).toBe(false);
    expect(state.nightStats.bossDefeated).toBe(true);

    // Verify 2 witchstone either already magnetically collected or sitting in a DropEntity ready to collect
    const drops = Array.from(state.drops.values());
    const dropWitchstone = drops.reduce((sum, d) => sum + d.witchstone, 0);
    if (dropWitchstone > 0) {
      const bossDrop = drops.find((d) => d.witchstone === 2)!;
      expect(bossDrop.embers).toBeGreaterThanOrEqual(75);
      const collectRes = engine.dispatch({
        type: 'COLLECT_DROPS',
        wx: bossDrop.x,
        wy: bossDrop.y,
        radius: 3,
      });
      expect(collectRes.ok).toBe(true);
    }
    expect(state.wallet.witchstone).toBeGreaterThanOrEqual(2);
  });

  it('Dread Lantern dims nearby Hearth Beacons by -2 radius and Salt-Bell Ward strips shroud, knocks back, and repels Sea-Fog', () => {
    const { engine, state } = createTestEngine('SALT-BELL-DREAD');
    state.phase = 'night';
    state.nightStats.elapsed = 1;
    state.waveQueue = [{ delay: 999, enemyDefId: 'fog_wisp', sectorIdx: 0, spawnTileIdx: 0 }];

    const beacon = placeTestBuilding(state, 'hearth_beacon', 40, 32, 1);
    const bell = placeTestBuilding(state, 'salt_bell_ward', 41, 32, 1);

    // Baseline beacon radius = 8
    const emittersClean = collectWardEmitters(state, DEFAULT_CONTENT);
    const beaconClean = emittersClean.find((em) => em.x === beacon.tx + 0.5 && em.y === beacon.ty + 0.5)!;
    expect(beaconClean.radius).toBe(8);

    // Spawn Dread Lantern within 4.5 shroud radius of the beacon
    const dread = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'dread_lantern', 42.5, 32.5);
    const wraith = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'bog_wraith', 42.8, 32.5);
    expect(wraith.stealthed).toBe(true);

    // Seed creeping Sea-Fog tendrils around the Salt-Bell
    const fogTileIdx = state.world.tileIndex(42, 32);
    state.world.grid.seaFogCurr[fogTileIdx] = 0.85;

    // While Dread Lantern is unstunned, beacon radius is dimmed by -2 (8 -> 6) AND negative emitter exists
    const emittersShrouded = collectWardEmitters(state, DEFAULT_CONTENT);
    const beaconShrouded = emittersShrouded.find(
      (em) => em.x === beacon.tx + 0.5 && em.y === beacon.ty + 0.5 && em.power > 0,
    )!;
    expect(beaconShrouded.radius).toBe(6);
    expect(emittersShrouded.some((em) => em.power < 0)).toBe(true);

    // Hold bell off cooldown and step 1 tick -> Salt-Bell pulses!
    bell.cooldown = 0;
    const dreadXBefore = dread.x;
    let sawBellPulse = false;
    engine.bus.on('combat:saltBellPulse', () => {
      sawBellPulse = true;
    });

    engine.stepFixed(2);

    expect(sawBellPulse).toBe(true);
    expect(dread.stunTimer).toBeGreaterThan(1.5); // Stunned!
    expect(dread.x).toBeGreaterThan(dreadXBefore + 0.5); // Knocked back away from bell!
    expect(wraith.stealthed).toBe(false); // Stealth stripped!
    expect(state.world.grid.seaFogCurr[fogTileIdx]).toBeLessThan(0.5); // Sea-Fog tendrils repelled!

    // With Dread Lantern stunned, beacon radius immediately recovers to full 8!
    const emittersRecovered = collectWardEmitters(state, DEFAULT_CONTENT);
    const beaconRecovered = emittersRecovered.find(
      (em) => em.x === beacon.tx + 0.5 && em.y === beacon.ty + 0.5 && em.power > 0,
    )!;
    expect(beaconRecovered.radius).toBe(8);
    expect(emittersRecovered.some((em) => em.power < 0)).toBe(false);
  });

  it('Night Watch tower-manning boosts fire rate +35%, applies lantern slow, and respects targeting modes', () => {
    const { engine, state } = createTestEngine('NIGHT-WATCH-TOWERS');
    state.phase = 'night';
    state.cabinWarmth = 50; // Cozy tier (no Toasty +15% multiplier, isolating Night Watch +35% cleanly)
    state.nightStats.elapsed = 1;
    state.waveQueue = [{ delay: 999, enemyDefId: 'fog_wisp', sectorIdx: 0, spawnTileIdx: 0 }];

    const unmannedTower = placeTestBuilding(state, 'candle_turret', 26, 32, 1);
    const mannedTower = placeTestBuilding(state, 'candle_turret', 38, 32, 1);
    addTestVillager(state, 'corvus_watch', 38.5, 33.2, 'night_watch', { perkUnlocked: true });

    // Place identical enemies in range of each tower
    spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'saltbone_raider', 24, 32.5);
    const mannedTarget = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'saltbone_raider', 40.5, 32.5);

    engine.stepFixed(2);

    // Base Candle cooldown = 0.72; manned = 0.72 / 1.35 = 0.5333s!
    expect(unmannedTower.cooldown).toBeGreaterThan(0.65);
    expect(mannedTower.cooldown).toBeLessThan(0.56);
    expect(unmannedTower.cooldown / mannedTower.cooldown).toBeCloseTo(1.35, 1);
    // Night Watch lantern sweep slowed nearby enemy
    expect(mannedTarget.slowFactor).toBeGreaterThanOrEqual(0.25);

    // Test targeting priority modes: strongest vs fastest vs fogborn
    state.enemies.clear();
    state.projectiles.clear();
    const t = placeTestBuilding(state, 'lantern_spire', 32, 24, 1);
    const weakFast = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'briar_stalker', 32.5, 21.5);
    const strongTank = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'saltbone_raider', 34.5, 22.5);
    const dreadFog = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'dread_lantern', 35.0, 24.5);

    engine.dispatch({ type: 'SET_TOWER_TARGETING', entityId: t.id, targeting: 'strongest' });
    t.cooldown = 0;
    engine.stepFixed(1);
    expect(Array.from(state.projectiles.values())[0]?.targetId).toBe(strongTank.id);

    state.projectiles.clear();
    engine.dispatch({ type: 'SET_TOWER_TARGETING', entityId: t.id, targeting: 'fastest' });
    t.cooldown = 0;
    engine.stepFixed(1);
    expect(Array.from(state.projectiles.values())[0]?.targetId).toBe(weakFast.id);

    state.projectiles.clear();
    engine.dispatch({ type: 'SET_TOWER_TARGETING', entityId: t.id, targeting: 'fogborn' });
    t.cooldown = 0;
    engine.stepFixed(1);
    expect(Array.from(state.projectiles.values())[0]?.targetId).toBe(dreadFog.id);
  });

  it('enforces Zero-Death Villager spooked retreat, 5-Heart Hearthkin immunity, and BatteredRuin preservation', () => {
    const spy: CadenceSpy = {
      stepTimeCalls: 0,
      stepCombatCalls: 0,
      stepPetsCalls: 0,
      stepAutoRepairCalls: 0,
      stepVillagersCalls: 0,
      villagerSlotsSeen: [],
      stepFogCalls: 0,
      stepFogTicks: [],
      stepSchedulesCalls: 0,
      stepEconomyCalls: 0,
      stepRelationshipsCalls: 0,
      stepProgressionCalls: 0,
      stepOnboardingCalls: 0,
      flowRebuildCalls: 0,
      resolveDawnCalls: [],
      onDayStartCalls: 0,
    };
    const { engine, state } = createTestEngine('ZERO-DEATH-COZY', spy);
    state.phase = 'night';
    state.nightStats.elapsed = 1;
    state.waveQueue = [{ delay: 999, enemyDefId: 'fog_wisp', sectorIdx: 0, spawnTileIdx: 0 }];

    // 1. Level-2 Candle Turret reduced to 0 HP becomes BatteredRuin (NEVER deleted, preserves defId & level!)
    const turret = placeTestBuilding(state, 'candle_turret', 38, 32, 2);
    turret.hp = 5;
    turret.cooldown = 99;
    const tileIdx = state.world.tileIndex(38, 32);

    // 2. Exposed civilian + 5-Heart Hearthkin villager near enemy
    const civilian = addTestVillager(state, 'pippa_gourd', 39.2, 32.5, 'pumpkin_farmer', {
      playerFriendship: 120,
    });
    const hearthkin = addTestVillager(state, 'barnaby_oak', 39.4, 32.5, 'woodcutter', {
      playerFriendship: 500, // 5 Hearts -> immune to Spooked!
    });

    const spookedIds: EntityId[] = [];
    let sawRuinEvent = false;
    engine.bus.on('villager:spooked', (ev) => spookedIds.push(ev.villagerId));
    engine.bus.on('building:damaged', (ev) => {
      if (ev.entityId === turret.id && ev.ruined) sawRuinEvent = true;
    });

    const raider = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'saltbone_raider', 39.0, 32.5);
    raider.attackCooldown = 0;

    engine.stepFixed(5);

    // Zero-death invariant: BOTH villagers still exist!
    expect(state.villagers.has(civilian.id)).toBe(true);
    expect(state.villagers.has(hearthkin.id)).toBe(true);
    expect(civilian.mood).toBe('spooked');
    expect(civilian.taskKind).toBe('retreat');
    expect(spookedIds).toContain(civilian.id);
    expect(hearthkin.mood).not.toBe('spooked');

    // BatteredRuin invariant: turret preserved with exact defId & level=2, moveCost cleared!
    expect(state.buildings.has(turret.id)).toBe(true);
    expect(turret.ruined).toBe(true);
    expect(turret.defId).toBe('candle_turret');
    expect(turret.level).toBe(2);
    expect(sawRuinEvent).toBe(true);
    expect(state.world.grid.moveCost[tileIdx]).toBe(MOVE_COST_NORMAL);
    expect(state.world.grid.buildingAt[tileIdx]).toBe(turret.id);

    // Snuffed Hearth (Cabin HP -> 0) transitions safely to Chilly Morning (survived: false) without deleting Cabin
    const cabin = state.buildings.get(state.cabinBuildingId)!;
    cabin.hp = 1;
    state.enemies.clear();
    const attacker = spawnEnemyEntity(
      state,
      DEFAULT_CONTENT,
      engine.bus,
      'saltbone_raider',
      cabin.tx + cabin.width + 0.4,
      cabin.ty + 1.5,
    );
    attacker.attackCooldown = 0;
    engine.stepFixed(5);

    expect(state.phase).toBe('dawn_summary');
    expect(spy.resolveDawnCalls[0]?.survived).toBe(false);
    expect(state.buildings.has(state.cabinBuildingId)).toBe(true);
    expect(state.villagers.size).toBe(2);
  });

  it('handles Jack-o-Cannon ground AoE splash and all 8 EnemyIds defined in DEFAULT_CONTENT', () => {
    const { engine, state } = createTestEngine('CANNON-SPLASH');
    state.phase = 'night';
    state.nightStats.elapsed = 1;
    state.waveQueue = [{ delay: 999, enemyDefId: 'fog_wisp', sectorIdx: 0, spawnTileIdx: 0 }];

    // Verify every EnemyId in registry spawns cleanly without error
    const allIds: EnemyId[] = DEFAULT_CONTENT.enemies.all().map((e) => e.id);
    expect(allIds).toHaveLength(8);
    for (let i = 0; i < allIds.length; i++) {
      const spawned = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, allIds[i], 45 + i, 32.5);
      expect(spawned.maxHp).toBeGreaterThan(0);
    }
    state.enemies.clear();

    // Jack-o'-Cannon hits grouped ground enemies with splash, ignoring flying bog_wraith
    placeTestBuilding(state, 'jack_o_cannon', 36, 32, 1);
    const g1 = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'fog_wisp', 39.5, 32.5);
    const g2 = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'cinder_imp', 40.0, 32.5);
    const flyer = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'bog_wraith', 39.6, 32.5);
    flyer.stealthed = false;
    g1.hp = 200;
    g2.hp = 200;
    const flyerHpBefore = flyer.hp;

    engine.stepFixed(45);

    expect(g1.hp).toBeLessThan(200);
    expect(g2.hp).toBeLessThan(200);
    expect(flyer.hp).toBe(flyerHpBefore);
  });

  it('fires Cabin Ward auto-pulse, enforces Hearth Spark cooldowns, separates clustered enemies, and collects multi-resource drops', () => {
    const { engine, state } = createTestEngine('WARD-SPARK-SEP');

    // Day cast with no enemies rejected with not_night
    const daySpark = engine.dispatch({ type: 'CAST_HEARTH_SPARK', wx: 35, wy: 32 });
    expect(daySpark.ok).toBe(false);
    expect(daySpark.reason).toBe('not_night');

    // Empty drop collection returns not_found
    const emptyCollect = engine.dispatch({ type: 'COLLECT_DROPS', wx: 32, wy: 32, radius: 4 });
    expect(emptyCollect.ok).toBe(false);
    expect(emptyCollect.reason).toBe('not_found');

    state.phase = 'night';
    state.nightStats.elapsed = 1;
    state.waveQueue = [{ delay: 999, enemyDefId: 'fog_wisp', sectorIdx: 0, spawnTileIdx: 0 }];

    // Spawn two tightly clustered enemies near Cabin -> Cabin Ward fires & Reynolds separation pushes them apart
    const e1 = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'saltbone_raider', 36.0, 32.5);
    const e2 = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'saltbone_raider', 36.08, 32.52);
    const initialGap = Math.hypot(e1.x - e2.x, e1.y - e2.y);

    let sawCabinWardImpact = false;
    engine.bus.on('combat:projectileImpact', (ev) => {
      if (ev.kind === 'cabin_ward') sawCabinWardImpact = true;
    });

    engine.stepFixed(35);
    expect(sawCabinWardImpact).toBe(true);
    expect(Math.hypot(e1.x - e2.x, e1.y - e2.y)).toBeGreaterThan(initialGap);

    // Hearth Spark cast succeeds, then immediately hits cooldown on second back-to-back cast
    const firstSpark = engine.dispatch({ type: 'CAST_HEARTH_SPARK', wx: e1.x, wy: e1.y });
    expect(firstSpark.ok).toBe(true);
    const secondSpark = engine.dispatch({ type: 'CAST_HEARTH_SPARK', wx: e1.x, wy: e1.y });
    expect(secondSpark.ok).toBe(false);
    expect(secondSpark.reason).toBe('cooldown');

    // Multi-resource DropEntity collection (embers + timber + stone + witchstone)
    const dropId = state.nextEntityId++;
    state.drops.set(dropId, {
      id: dropId,
      x: 45,
      y: 45,
      embers: 12,
      timber: 3,
      stone: 2,
      witchstone: 2,
      age: 0,
    });
    const prevEmbers = state.wallet.embers;
    const prevWitchstone = state.wallet.witchstone;
    const collectRes = engine.dispatch({ type: 'COLLECT_DROPS', wx: 45, wy: 45, radius: 2 });
    expect(collectRes.ok).toBe(true);
    expect(state.wallet.embers).toBe(prevEmbers + 12);
    expect(state.wallet.witchstone).toBe(prevWitchstone + 2);
  });

  it('regressions: flyers bypass fences/cottages to reach beacons, Salt-Bell never knocks ground enemies inside walls, and coastal Brine Herald summons stay on walkable land', () => {
    const { engine, state } = createTestEngine('AUDITOR-REGRESSIONS');
    state.phase = 'night';
    state.nightStats.elapsed = 1;
    state.waveQueue = [{ delay: 999, enemyDefId: 'fog_wisp', sectorIdx: 0, spawnTileIdx: 0 }];

    // 1. Flying Bog Wraith & Dread Lantern bypass closer fence + cottage (never stall!) to attack distant Hearth Beacon
    const fence = placeTestBuilding(state, 'briar_wall', 46, 32, 1);
    const cottage = placeTestBuilding(state, 'cozy_cottage', 44, 31, 1);
    const beacon = placeTestBuilding(state, 'hearth_beacon', 36, 32, 1);
    const flyer = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'dread_lantern', 47.4, 32.5);
    const wraith = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'bog_wraith', 47.2, 32.5);

    // Step long enough for flyers to fly straight over fence (46) & cottage (44..45) and reach beacon (36)
    engine.stepFixed(700);
    expect(fence.hp).toBe(fence.maxHp);
    expect(cottage.hp).toBe(cottage.maxHp);
    expect(beacon.hp).toBeLessThan(beacon.maxHp);
    expect(flyer.x).toBeLessThan(43);
    expect(wraith.x).toBeLessThan(43);

    state.enemies.clear();
    state.buildings.delete(fence.id);
    state.buildings.delete(cottage.id);
    state.buildings.delete(beacon.id);

    // 2. Salt-Bell knockback NEVER pushes a ground enemy inside a standing wall or building
    const bell = placeTestBuilding(state, 'salt_bell_ward', 38, 32, 1);
    const solidWall = placeTestBuilding(state, 'briar_wall', 40, 32, 1);
    const solidWall2 = placeTestBuilding(state, 'briar_wall', 41, 32, 1);
    const raider = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'saltbone_raider', 39.3, 32.5);
    bell.cooldown = 0;

    engine.stepFixed(3);
    const raiderTx = Math.floor(raider.x);
    const raiderTy = Math.floor(raider.y);
    const raiderTileBld = state.world.grid.buildingAt[state.world.tileIndex(raiderTx, raiderTy)];
    expect(raiderTileBld).toBe(0);
    expect(solidWall.ruined).toBe(false);
    expect(solidWall2.ruined).toBe(false);

    state.enemies.clear();
    state.buildings.delete(bell.id);
    state.buildings.delete(solidWall.id);
    state.buildings.delete(solidWall2.id);

    // 3. Coastal Brine Herald summoning right next to SHALLOW_WATER (tx=4) & wall (tx=6) spawns ground fog_wisps ONLY on walkable land
    const blockerWall = placeTestBuilding(state, 'briar_wall', 6, 32, 1);
    const coastalBoss = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'brine_herald', 5.3, 32.5);
    coastalBoss.summonTimer = 0.01;
    engine.stepFixed(4);

    const wisps = Array.from(state.enemies.values()).filter((e) => e.defId === 'fog_wisp');
    expect(wisps).toHaveLength(2);
    for (const w of wisps) {
      const tx = Math.floor(w.x);
      const ty = Math.floor(w.y);
      const idx = state.world.tileIndex(tx, ty);
      expect(state.world.grid.terrainId[idx]).toBeGreaterThan(1); // Not DEEP_OCEAN or SHALLOW_WATER
      expect(state.world.grid.buildingAt[idx]).toBe(0); // Not inside blockerWall
    }
    state.buildings.delete(blockerWall.id);
  });

  it('sets flowFieldDirty on CLEAR_OBSTACLE, lightsDirty on STOKE_HEARTH/USE_ITEM, and avoids double phase:changed on DISMISS_DAWN_SUMMARY', () => {
    const world = createFlatTestWorld(64, 64, 'DIRTY-FLAGS-TEST');
    const state = createInitialSimState(world, DEFAULT_CONTENT, {
      seed: 'DIRTY-FLAGS-TEST',
      mapSize: 64,
      difficulty: 'standard_hearth',
      peacefulMode: false,
      startPreset: 'lone_cabin',
    });
    const bundle = createMockSystemBundle();
    // Simulate a Worker B dismissDawnSummary that itself mutates state.phase = 'day' and emits phase:changed
    bundle.dismissDawnSummary = (s, _c, bus) => {
      if (s.phase !== 'dawn_summary') return { ok: false, reason: 'not_day' };
      s.phase = 'day';
      bus.emit('phase:changed', { phase: 'day', day: s.day, moonModifier: s.moonModifier });
      return ok();
    };
    const engine = new SimulationEngine(state, DEFAULT_CONTENT, bundle);

    state.flowFieldDirty = false;
    expect(engine.dispatch({ type: 'CLEAR_OBSTACLE', tx: 27, ty: 29 }).ok).toBe(true);
    expect(state.flowFieldDirty).toBe(true);

    state.wardFieldDirty = false;
    state.lightsDirty = false;
    expect(engine.dispatch({ type: 'STOKE_HEARTH' }).ok).toBe(true);
    expect(state.wardFieldDirty).toBe(true);
    expect(state.lightsDirty).toBe(true);

    state.wardFieldDirty = false;
    state.lightsDirty = false;
    expect(engine.dispatch({ type: 'USE_ITEM', recipeId: 'warding_incense' }).ok).toBe(true);
    expect(state.wardFieldDirty).toBe(true);
    expect(state.lightsDirty).toBe(true);

    // Verify DISMISS_DAWN_SUMMARY emits phase:changed exactly ONCE even if dismissDawnSummary already mutated phase
    state.phase = 'dawn_summary';
    let dayPhaseEvents = 0;
    engine.bus.on('phase:changed', (ev) => {
      if (ev.phase === 'day') dayPhaseEvents++;
    });
    expect(engine.dispatch({ type: 'DISMISS_DAWN_SUMMARY' }).ok).toBe(true);
    expect(dayPhaseEvents).toBe(1);
  });
});
