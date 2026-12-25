import type { ContentRegistries } from '../content/registry.ts';
import { FIXED_DT } from '../core/clock.ts';
import { CommandQueue, type GameCommand } from '../core/commands.ts';
import { SimulationEventBus, type SimEvent } from '../core/events.ts';
import {
  AGENT_FLAG_BEACON,
  AGENT_FLAG_BUILDING,
  AGENT_FLAG_ENEMY,
  AGENT_FLAG_OBSTACLE,
  AGENT_FLAG_PET,
  AGENT_FLAG_VILLAGER,
  AGENT_FLAG_WILDLIFE,
  SpatialHashGrid,
  TRAIT_AROMA_SOURCE,
  TRAIT_BIRD_HABITAT,
  TRAIT_FLAMMABLE,
  TRAIT_FOOD_OFFERING,
  TRAIT_LIGHT_SOURCE,
  TRAIT_NONE,
  TRAIT_SCENIC,
  TRAIT_SHELTER,
  TRAIT_WARMTH,
  TRAIT_WATER_SOURCE,
  TRAIT_WIND_CHIME,
} from '../core/spatialHash.ts';
import type { BuildingId, CommandResult, ObstacleKind } from '../core/types.ts';
import {
  buildUiViewModel,
  computeStateChecksum,
  createReusableSnapshotPool,
  fillWorldSnapshot,
  rebuildStaticLightCache,
  type PhaseTransitionSignal,
  type ReusableSnapshotPool,
  type SimState,
  type SimSystemBundle,
  type UiViewModel,
  type WorldSnapshot,
} from './state.ts';
import { stepWeatherFlash60Hz } from './systems/weatherSystem.ts';
import { triggerCoastalRaid } from './systems/waveSystem.ts';

const FLOW_REBUILD_INTERVAL_TICKS = 4; // <= 15 Hz
const WILDLIFE_STAGGER_SLOTS = 6; // 10 Hz staggered AI per creature (60 / 6)
const VILLAGER_STAGGER_SLOTS = 10; // 6 Hz staggered AI per villager (60 / 10)
const FOG_CADENCE_INTERVAL_TICKS = 15; // Strict 4 Hz (dtFog = 0.25s)
const WEATHER_2HZ_INTERVAL_TICKS = 30; // Strict 2 Hz (dtWeather = 0.5s)
const MACRO_1HZ_INTERVAL_TICKS = 60; // Strict 1 Hz
const ASTAR_TICK_NODE_BUDGET = 250;

function buildingTraitMask(defId: BuildingId): number {
  switch (defId) {
    case 'cabin_hearth':
      return TRAIT_WARMTH | TRAIT_LIGHT_SOURCE | TRAIT_SHELTER | TRAIT_WATER_SOURCE;
    case 'hearth_bonfire':
      return TRAIT_WARMTH | TRAIT_LIGHT_SOURCE | TRAIT_AROMA_SOURCE | TRAIT_SCENIC;
    case 'hearth_bakery':
      return TRAIT_WARMTH | TRAIT_AROMA_SOURCE | TRAIT_SHELTER | TRAIT_LIGHT_SOURCE;
    case 'cozy_cottage':
    case 'autumn_townhouse':
      return TRAIT_SHELTER | TRAIT_WARMTH | TRAIT_LIGHT_SOURCE;
    case 'hearth_beacon':
    case 'lantern_spire':
      return TRAIT_WARMTH | TRAIT_LIGHT_SOURCE;
    case 'pumpkin_lamp':
    case 'cavern_lantern':
    case 'grand_lighthouse':
      return TRAIT_LIGHT_SOURCE;
    case 'wind_chime_post':
      return TRAIT_WIND_CHIME | TRAIT_SCENIC;
    case 'autumn_birdhouse':
      return TRAIT_BIRD_HABITAT | TRAIT_SCENIC;
    case 'wishing_lantern_arch':
      return TRAIT_LIGHT_SOURCE | TRAIT_SCENIC;
    case 'autumn_bench':
    case 'festival_banner':
      return TRAIT_SCENIC;
    case 'stone_stepping_ford':
    case 'timber_bridge':
      return TRAIT_WATER_SOURCE | TRAIT_SCENIC;
    default:
      return TRAIT_NONE;
  }
}

function obstacleTraitMask(kind: ObstacleKind): number {
  switch (kind) {
    case 'pine_tree':
    case 'autumn_maple':
      return TRAIT_FLAMMABLE | TRAIT_BIRD_HABITAT;
    case 'bramble_patch':
    case 'driftwood_pile':
      return TRAIT_FLAMMABLE;
    default:
      return TRAIT_NONE;
  }
}

/**
 * Headless deterministic Rev 5.0 SimulationEngine (60 Hz fixed-timestep).
 * Sole phase-transition orchestrator (`day -> dusk -> night -> dawn_summary -> day`),
 * command dispatcher, layer-aware SpatialHashGrid owner, zero-alloc WorldSnapshot pooler,
 * and multi-cadence scheduler (60 Hz / 10 Hz / 6 Hz / 4 Hz / 2 Hz / 1 Hz).
 */
export class SimulationEngine {
  readonly state: SimState;
  readonly content: ContentRegistries;
  readonly bus: SimulationEventBus;
  readonly spatialHash: SpatialHashGrid;

  private readonly systems: SimSystemBundle;
  private readonly commandQueue = new CommandQueue();
  private readonly snapshotPool: ReusableSnapshotPool;
  private cachedViewModel: UiViewModel | null = null;
  private cachedViewModelRev = -1;

  constructor(
    state: SimState,
    content: ContentRegistries,
    systems: SimSystemBundle,
    bus?: SimulationEventBus,
  ) {
    this.state = state;
    this.content = content;
    this.systems = systems;
    this.bus = bus ?? new SimulationEventBus();
    this.spatialHash = new SpatialHashGrid(2048, 4096, 4);
    this.snapshotPool = createReusableSnapshotPool(state);
  }

  getState(): SimState {
    return this.state;
  }

  enqueueCommand(cmd: GameCommand, delayTicks = 0): void {
    const targetTick = this.state.tick + Math.max(0, Math.floor(delayTicks));
    this.commandQueue.enqueue(targetTick, cmd);
  }

  /** Alias for enqueueCommand */
  enqueue(cmd: GameCommand, delayTicks = 0): void {
    this.enqueueCommand(cmd, delayTicks);
  }

  dispatch(cmd: GameCommand): CommandResult {
    const res = this.dispatchInternal(cmd);
    if (res.ok && this.state.onboarding.active) {
      this.state.cachedOnboardingPointer = this.systems.computeOnboardingPointer(
        this.state,
        this.content,
      );
    }
    return res;
  }

  private dispatchInternal(cmd: GameCommand): CommandResult {
    const { state, content, bus, systems } = this;

    switch (cmd.type) {
      case 'TEND_TILE':
        return systems.tendTile(
          state,
          content,
          bus,
          cmd.tx,
          cmd.ty,
          cmd.seedId ?? state.selectedSeed,
          cmd.layer ?? state.activeLayer,
        );

      case 'SELECT_SEED': {
        if (!content.crops.has(cmd.cropId)) {
          return { ok: false, reason: 'not_found' };
        }
        state.selectedSeed = cmd.cropId;
        state.uiRevision++;
        return { ok: true, reason: 'ok' };
      }

      case 'CLEAR_OBSTACLE': {
        const layer = cmd.layer ?? state.activeLayer;
        const res = systems.clearObstacle(state, content, bus, cmd.tx, cmd.ty, layer);
        if (res.ok) {
          state.flowFieldDirty = true;
          state.lightsDirty = true;
          systems.spookWildlifeNear(state, bus, cmd.tx + 0.5, cmd.ty + 0.5, 4.0, layer);
        }
        return res;
      }

      case 'BUY_SEED':
        return systems.buySeed(state, content, bus, cmd.cropId, cmd.count ?? 1);

      case 'PLACE_BUILDING': {
        const layer = cmd.layer ?? state.activeLayer;
        const res = systems.placeBuilding(state, content, bus, cmd.defId, cmd.tx, cmd.ty, layer);
        if (res.ok) {
          state.wardFieldDirty = true;
          state.flowFieldDirty = true;
          state.lightsDirty = true;
          systems.spookWildlifeNear(state, bus, cmd.tx + 0.5, cmd.ty + 0.5, 4.5, layer);
        }
        return res;
      }

      case 'UPGRADE_BUILDING': {
        const res = systems.upgradeBuilding(state, content, bus, cmd.entityId);
        if (res.ok) {
          state.wardFieldDirty = true;
          state.lightsDirty = true;
        }
        return res;
      }

      case 'REPAIR_BUILDING': {
        const res = systems.repairBuilding(state, content, bus, cmd.entityId, false);
        if (res.ok) {
          state.wardFieldDirty = true;
          state.flowFieldDirty = true;
          state.lightsDirty = true;
        }
        return res;
      }

      case 'SALVAGE_BUILDING': {
        const res = systems.salvageBuilding(state, content, bus, cmd.entityId);
        if (res.ok) {
          state.wardFieldDirty = true;
          state.flowFieldDirty = true;
          state.lightsDirty = true;
        }
        return res;
      }

      case 'SET_TOWER_TARGETING':
        return systems.setTowerTargeting(state, bus, cmd.entityId, cmd.targeting);

      case 'SET_ACTIVE_LAYER':
        return systems.setActiveLayer(state, bus, cmd.layer, cmd.portalId);

      case 'DISCOVER_CAVE_PORTAL':
        return systems.discoverCavePortal(state, bus, cmd.portalId);

      case 'FORAGE_CAVERN_NODE':
        return systems.forageCavernNode(state, content, bus, cmd.tx, cmd.ty);

      case 'SET_WEATHER_OVERRIDE':
        return systems.setWeatherOverride(state, content, bus, cmd.weatherId);

      case 'TERRAFORM_TILE': {
        const res = systems.terraformTile(
          state,
          content,
          bus,
          cmd.tool,
          cmd.tx,
          cmd.ty,
          cmd.groveKind,
        );
        if (res.ok) {
          state.flowFieldDirty = true;
          state.lightsDirty = true;
          systems.spookWildlifeNear(state, bus, cmd.tx + 0.5, cmd.ty + 0.5, 4.0, 0);
        }
        return res;
      }

      case 'SET_SANDBOX_RULES': {
        const res = systems.setSandboxRules(state, bus, cmd.patch);
        if (res.ok) {
          if (state.peacefulMode && state.phase === 'night') {
            this.transitionToDawn(true);
          } else if (state.phase === 'day' || state.phase === 'dusk') {
            systems.buildWaveForecast(state, content, bus);
          }
          state.wardFieldDirty = true;
        }
        return res;
      }

      case 'LEAVE_WILDLIFE_OFFERING':
        return systems.leaveWildlifeOffering(
          state,
          content,
          bus,
          cmd.tx,
          cmd.ty,
          cmd.resourceId,
        );

      case 'DOUSE_FIRE':
        return systems.douseFire(state, bus, cmd.tx, cmd.ty, 'player');

      case 'ACCEPT_PEDDLER_OFFER':
        return systems.acceptPeddlerOffer(state, content, bus, cmd.offerIndex);

      case 'LEARN_RUMOR':
        return systems.learnRumorFromVillager(state, bus, cmd.villagerId, cmd.rumorId);

      case 'SET_ACTIVE_EVENT_DEBUG':
        return systems.setActiveEventDebug(state, content, bus, cmd.eventId);

      case 'STOKE_HEARTH': {
        const res = systems.stokeHearth(state, content, bus);
        if (res.ok) {
          state.wardFieldDirty = true;
          state.lightsDirty = true;
        }
        return res;
      }

      case 'UPGRADE_CABIN': {
        const res = systems.upgradeCabin(state, content, bus);
        if (res.ok) {
          state.wardFieldDirty = true;
          state.lightsDirty = true;
        }
        return res;
      }

      case 'CRAFT_RECIPE':
        return systems.craftRecipe(state, content, bus, cmd.recipeId);

      case 'USE_ITEM': {
        const res = systems.useCraftedItem(state, content, bus, cmd.recipeId, cmd.targetVillagerId);
        if (res.ok) {
          state.wardFieldDirty = true;
          state.lightsDirty = true;
        }
        return res;
      }

      case 'CLEANSE_SHRINE': {
        const res = systems.cleanseShrine(state, content, bus, cmd.shrineId);
        if (res.ok) {
          state.wardFieldDirty = true;
          state.lightsDirty = true;
          if (cmd.shrineId === 'deepheart_sanctum') {
            state.deepheartCleansed = true;
            state.buffs.deepheartShieldToday = true;
          }
        }
        return res;
      }

      case 'USE_SHRINE_BLESSING':
        return systems.useShrineBlessing(state, content, bus, cmd.shrineId);

      case 'LIGHT_GRAND_LIGHTHOUSE': {
        const res = systems.lightGrandLighthouse(state, content, bus);
        if (res.ok) {
          state.wardFieldDirty = true;
          state.lightsDirty = true;
        }
        return res;
      }

      case 'WELCOME_VISITOR':
        return systems.welcomeVisitor(state, content, bus, cmd.visitorId);

      case 'ASSIGN_VILLAGER_JOB':
        return systems.assignVillagerJob(
          state,
          content,
          bus,
          cmd.villagerId,
          cmd.jobId,
          cmd.workplaceId,
        );

      case 'ASSIGN_VILLAGER_HOME':
        return systems.assignVillagerHome(state, content, bus, cmd.villagerId, cmd.homeId);

      case 'CHAT_VILLAGER':
        return systems.chatVillager(state, content, bus, cmd.villagerId);

      case 'GIFT_VILLAGER':
        return systems.giftVillager(state, content, bus, cmd.villagerId, cmd.resourceId);

      case 'COMPLETE_FAVOR':
        return systems.completeFavor(state, content, bus, cmd.villagerId);

      case 'PET_COMPANION':
        return systems.petCompanion(state, content, bus, cmd.petId);

      case 'TREAT_COMPANION':
        return systems.treatCompanion(state, content, bus, cmd.petId, cmd.resourceId);

      case 'ADOPT_PET':
        return systems.adoptPet(state, content, bus, cmd.petId);

      case 'CAST_HEARTH_SPARK':
        return systems.castHearthSpark(state, content, bus, cmd.wx, cmd.wy);

      case 'COLLECT_DROPS':
        return systems.collectDropsNear(state, bus, cmd.wx, cmd.wy, cmd.radius ?? 3.5);

      case 'RING_DUSK_BELL': {
        const prevPhase = state.phase;
        const res = systems.ringDuskBell(state, content, bus);
        if (!res.ok) return res;

        if (prevPhase === 'day') {
          const alreadyMutatedToDusk = state.phase === 'dusk';
          this.transitionToDusk(alreadyMutatedToDusk);
        } else if (prevPhase === 'dusk') {
          const alreadyMutatedToNight = state.phase === 'night';
          this.transitionToNight(alreadyMutatedToNight);
        }
        return res;
      }

      case 'DISMISS_DAWN_SUMMARY': {
        const prevPhase = state.phase;
        const res = systems.dismissDawnSummary(state, content, bus);
        if (!res.ok) return res;

        if (prevPhase === 'dawn_summary') {
          const alreadyMutatedToDay = state.phase === 'day';
          this.transitionToDayAfterDawn(alreadyMutatedToDay);
        }
        return res;
      }

      case 'SET_TIME_CONTROL': {
        if (cmd.paused !== undefined) state.paused = cmd.paused;
        if (cmd.speed !== undefined) state.speed = cmd.speed;
        state.uiRevision++;
        return { ok: true, reason: 'ok' };
      }

      case 'SET_DIFFICULTY': {
        state.difficulty = cmd.difficulty;
        if (state.phase === 'day' || state.phase === 'dusk') {
          systems.buildWaveForecast(state, content, bus);
        }
        state.uiRevision++;
        return { ok: true, reason: 'ok' };
      }

      case 'SET_PEACEFUL_MODE': {
        state.peacefulMode = cmd.enabled;
        state.sandboxRules = {
          ...state.sandboxRules,
          frontierMode: cmd.enabled ? 'cozy_peaceful' : 'mist_frontier',
        };
        if (cmd.enabled) {
          state.moonModifier = 'peaceful_autumn';
          if (state.phase === 'night') {
            this.transitionToDawn(true);
          } else if (state.phase === 'day' || state.phase === 'dusk') {
            systems.buildWaveForecast(state, content, bus);
          }
        } else {
          if (state.moonModifier === 'peaceful_autumn') {
            state.moonModifier = 'none';
          }
          if (state.phase === 'day' || state.phase === 'dusk') {
            systems.buildWaveForecast(state, content, bus);
          }
        }
        state.wardFieldDirty = true;
        state.uiRevision++;
        return { ok: true, reason: 'ok' };
      }

      case 'TRIGGER_COASTAL_RAID': {
        const res = triggerCoastalRaid(state, content, bus, cmd.modifier);
        if (res.ok) {
          this.rebuildFlowFieldGoals();
          state.flowFieldDirty = false;
        }
        return res;
      }

      case 'SKIP_ONBOARDING':
        return systems.skipOnboarding(state, bus);

      case 'RESTART_ONBOARDING':
        return systems.restartOnboarding(state, bus);

      default: {
        const exhaustive: never = cmd;
        throw new Error(`[SimulationEngine] Unhandled command: ${JSON.stringify(exhaustive)}`);
      }
    }
  }

  /** Executes `steps` fixed 60 Hz simulation ticks (default 1). */
  stepFixed(steps = 1): void {
    const count = Math.max(0, Math.floor(steps));
    for (let i = 0; i < count; i++) {
      this.stepTick();
    }
  }

  stepTick(): void {
    const { state, content, bus, systems } = this;

    // 1. Drain queued commands in deterministic (tick, seq) order
    const dueCommands = this.commandQueue.drainForTick(state.tick);
    for (let i = 0; i < dueCommands.length; i++) {
      this.dispatch(dueCommands[i]);
    }

    // Smooth 60 Hz lightning flash decay
    stepWeatherFlash60Hz(state, FIXED_DT);

    // While Dawn Summary modal awaits dismissal, pause combat/day timers but keep 4 Hz sunrise fog fade
    if (state.phase === 'dawn_summary') {
      if (state.tick % FOG_CADENCE_INTERVAL_TICKS === 0) {
        systems.stepFog(state, content, bus, 0.25, true);
      }
      state.tick++;
      return;
    }

    // Ensure a daytime forecast is ready on Day 1 or freshly hydrated saves
    if (state.phase === 'day' && state.waveForecast === null) {
      systems.buildWaveForecast(state, content, bus);
    }

    // 2. Rebuild layer-aware zero-alloc SpatialHashGrid mirror from active entities
    this.rebuildSpatialHash();

    // 3. 60 Hz Time & Phase-Transition Orchestration
    const signal = systems.stepTime(state, content, bus, FIXED_DT);
    if (this.handlePhaseSignal(signal)) {
      state.tick++;
      return;
    }

    // 4. <= 15 Hz Debounced Flow-Field Rebuild (surface goals only)
    if (state.tick % FLOW_REBUILD_INTERVAL_TICKS === 0 && state.flowFieldDirty) {
      this.rebuildFlowFieldGoals();
      state.flowFieldDirty = false;
    }

    // 5. 60 Hz Combat, Pets, Auto-Repair, Time-Sliced A* & Reservations
    systems.stepCombat(state, content, bus, this.spatialHash, FIXED_DT);
    if (this.checkNightCompletion()) {
      state.tick++;
      return;
    }

    systems.stepPets(state, content, bus, this.spatialHash, FIXED_DT);
    systems.stepBuildingAutoRepair(state, content, bus, FIXED_DT);
    state.world.stepPathfindingBudget(ASTAR_TICK_NODE_BUDGET);
    state.world.tickReservations();

    // 6. 60 Hz Smooth Interpolation + 10 Hz Staggered Wildlife Ecology AI (tick % 6)
    systems.stepWildlife10Hz(
      state,
      content,
      bus,
      FIXED_DT,
      state.tick % WILDLIFE_STAGGER_SLOTS,
    );

    // 7. 60 Hz Smooth Interpolation + 6 Hz Staggered Utility AI & Villager Execution (tick % 10)
    const villagerSlot = state.tick % VILLAGER_STAGGER_SLOTS;
    systems.stepUtilityAi(
      state,
      content,
      bus,
      this.spatialHash,
      FIXED_DT,
      villagerSlot,
    );
    systems.stepVillagers(
      state,
      content,
      bus,
      FIXED_DT,
      villagerSlot,
      this.spatialHash,
    );

    // 8. Strict 4 Hz Fog Cadence (tick % 15 === 0): Miasma erosion & Wind-Advected Sea-Fog
    if (state.tick % FOG_CADENCE_INTERVAL_TICKS === 0) {
      systems.stepFog(state, content, bus, 0.25, true);
    }

    // 9. Strict 2 Hz Atmospheric Weather & Systemic Chemistry Engine (tick % 30 === 0)
    if (state.tick % WEATHER_2HZ_INTERVAL_TICKS === 0) {
      systems.stepWeather2Hz(state, content, bus, 0.5);
      systems.stepChemistry2Hz(state, content, bus, this.spatialHash, 0.5);
    }

    // 10. Strict 1 Hz Macro Chemistry, Social Memory, Emergent Events, Cavern & Flora (tick % 60 === 0)
    if (state.tick % MACRO_1HZ_INTERVAL_TICKS === 0) {
      systems.stepChemistry1Hz(state, content, bus, this.spatialHash);
      systems.stepEmergentEvents1Hz(state, content, bus);
      systems.stepSocialMemory1Hz(state, content, bus, this.spatialHash);
      systems.checkVillagerWishes(state, content, bus);
      systems.stepSchedules(state, content, bus);
      systems.stepEconomy1Hz(state, content, bus);
      systems.stepRelationships1Hz(state, content, bus, this.spatialHash);
      systems.stepProgression1Hz(state, content, bus);
      systems.stepCavern1Hz(state, content, bus);
      systems.stepFlora1Hz(state, content, bus);
      systems.stepOnboarding(state, bus);
      state.cachedOnboardingPointer = systems.computeOnboardingPointer(state, content);

      if (state.lightsDirty) {
        rebuildStaticLightCache(state, content);
      }
    }

    state.tick++;
  }

  /**
   * Returns a zero-allocation reusable frame snapshot for 60 Hz rendering & audio.
   */
  getSnapshot(): WorldSnapshot {
    return fillWorldSnapshot(this.snapshotPool, this.state, this.content);
  }

  getUiViewModel(): UiViewModel {
    if (this.cachedViewModel && this.cachedViewModelRev === this.state.uiRevision) {
      return this.cachedViewModel;
    }
    this.cachedViewModel = buildUiViewModel(this.state, this.content);
    this.cachedViewModelRev = this.state.uiRevision;
    return this.cachedViewModel;
  }

  drainFrameEvents(): readonly SimEvent[] {
    return this.bus.drainFrameEvents();
  }

  getChecksum(): number {
    return computeStateChecksum(this.state);
  }

  private rebuildSpatialHash(): void {
    const { state, content, spatialHash } = this;
    spatialHash.clear();

    for (const enemy of state.enemies.values()) {
      spatialHash.insert(enemy.id, enemy.x, enemy.y, AGENT_FLAG_ENEMY, enemy.layer, TRAIT_NONE);
    }
    for (const villager of state.villagers.values()) {
      spatialHash.insert(
        villager.id,
        villager.x,
        villager.y,
        AGENT_FLAG_VILLAGER,
        villager.layer,
        TRAIT_NONE,
      );
    }
    for (const pet of state.pets.values()) {
      if (pet.adopted) {
        const petTraits =
          pet.petId === 'ember_fox'
            ? TRAIT_WARMTH
            : pet.petId === 'pip_toad'
              ? TRAIT_WATER_SOURCE
              : TRAIT_NONE;
        spatialHash.insert(pet.id, pet.x, pet.y, AGENT_FLAG_PET, pet.layer, petTraits);
      }
    }
    for (const wl of state.wildlife.values()) {
      const wlTraits =
        wl.kind === 'autumn_deer' || wl.kind === 'wild_fox' ? TRAIT_SCENIC : TRAIT_NONE;
      spatialHash.insert(wl.id, wl.x, wl.y, AGENT_FLAG_WILDLIFE, wl.layer, wlTraits);
    }
    for (const b of state.buildings.values()) {
      if (b.ruined) continue;
      const def = content.buildings.get(b.defId);
      const flags =
        b.constructionProgress >= 1 && def.isFogAnchor
          ? AGENT_FLAG_BUILDING | AGENT_FLAG_BEACON
          : AGENT_FLAG_BUILDING;
      const traits = b.constructionProgress >= 1 ? buildingTraitMask(b.defId) : TRAIT_NONE;
      spatialHash.insert(
        b.id,
        b.tx + b.width * 0.5,
        b.ty + b.height * 0.5,
        flags,
        b.layer,
        traits,
      );
    }
    for (const obs of state.obstacles.values()) {
      spatialHash.insert(
        obs.id,
        obs.tx + 0.5,
        obs.ty + 0.5,
        AGENT_FLAG_OBSTACLE,
        obs.layer,
        obstacleTraitMask(obs.kind),
      );
    }
    for (let i = 0; i < state.wildlifeOfferings.length; i++) {
      const off = state.wildlifeOfferings[i];
      if (off.remainingCharges <= 0) continue;
      spatialHash.insert(
        off.id,
        off.tx + 0.5,
        off.ty + 0.5,
        0,
        0,
        TRAIT_FOOD_OFFERING | TRAIT_AROMA_SOURCE,
      );
    }
  }

  private rebuildFlowFieldGoals(): void {
    const { state, content } = this;
    const goals: Array<{ idx: number; seedCost: number }> = [];

    for (const b of state.buildings.values()) {
      if (b.ruined || b.layer !== 0) continue;
      const def = content.buildings.get(b.defId);
      const isCabin = b.id === state.cabinBuildingId;
      const isPriorityDefense =
        def.isFogAnchor || def.combat !== null || b.defId === 'watchpost';
      if (!isCabin && !isPriorityDefense) continue;

      const seedCost = isCabin ? 0 : 4;
      for (let dy = 0; dy < b.height; dy++) {
        for (let dx = 0; dx < b.width; dx++) {
          const tx = b.tx + dx;
          const ty = b.ty + dy;
          if (state.world.inBounds(tx, ty)) {
            goals.push({ idx: state.world.tileIndex(tx, ty), seedCost });
          }
        }
      }
    }

    if (goals.length === 0) {
      goals.push({
        idx: state.world.tileIndex(state.world.cabinAnchor.tx + 1, state.world.cabinAnchor.ty + 1),
        seedCost: 0,
      });
    }

    state.world.rebuildFlowField(goals);
  }

  /** Returns true if phase transitioned into dawn_summary. */
  private handlePhaseSignal(signal: PhaseTransitionSignal): boolean {
    switch (signal) {
      case 'none':
        return false;
      case 'to_dusk':
        this.transitionToDusk(false);
        return false;
      case 'to_night':
        this.transitionToNight(false);
        return this.state.phase === 'dawn_summary';
      case 'to_dawn':
        this.transitionToDawn(true);
        return true;
    }
  }

  private transitionToDusk(alreadyMutated: boolean): void {
    const { state, content, bus, systems } = this;
    state.phase = 'dusk';
    state.phaseElapsed = 0;
    if (state.clockHour < 17.5) state.clockHour = 17.5;
    if (!state.waveForecast || state.waveForecast.nightNumber !== state.day) {
      systems.buildWaveForecast(state, content, bus);
    }
    state.wardFieldDirty = true;
    state.flowFieldDirty = true;
    state.uiRevision++;
    if (!alreadyMutated) {
      bus.emit('phase:changed', {
        phase: 'dusk',
        day: state.day,
        moonModifier: state.moonModifier,
      });
    }
  }

  private transitionToNight(alreadyMutated: boolean): void {
    const { state, content, bus, systems } = this;

    // Peaceful Eternal Autumn & All Hallows' Festival skip combat straight to Sunrise!
    if (
      state.peacefulMode ||
      state.sandboxRules.frontierMode === 'cozy_peaceful' ||
      state.buffs.festivalActiveTonight ||
      state.moonModifier === 'peaceful_autumn' ||
      state.moonModifier === 'all_hallows'
    ) {
      this.transitionToDawn(true);
      return;
    }

    state.phase = 'night';
    state.phaseElapsed = 0;
    if (state.clockHour < 19.5) state.clockHour = 19.5;
    state.wardFieldDirty = true;
    this.rebuildFlowFieldGoals();
    state.flowFieldDirty = false;

    systems.startNightWave(state, content, bus);
    state.uiRevision++;

    if (!alreadyMutated) {
      bus.emit('phase:changed', {
        phase: 'night',
        day: state.day,
        moonModifier: state.moonModifier,
      });
    }
  }

  /** Returns true if night completed and transitioned into dawn_summary. */
  private checkNightCompletion(): boolean {
    const { state } = this;
    if (state.phase !== 'night') return false;

    const cabin = state.buildings.get(state.cabinBuildingId);
    if (cabin && cabin.hp <= 0) {
      this.transitionToDawn(false);
      return true;
    }

    if (
      state.waveQueue.length === 0 &&
      state.enemies.size === 0 &&
      state.nightStats.elapsed > 0
    ) {
      this.transitionToDawn(true);
      return true;
    }
    return false;
  }

  private transitionToDawn(survived: boolean): void {
    const { state, content, bus, systems } = this;
    if (state.phase === 'dawn_summary') return;

    if (survived && state.drops.size > 0) {
      let embers = 0;
      let timber = 0;
      let stone = 0;
      let witchstone = 0;
      for (const drop of state.drops.values()) {
        embers += drop.embers;
        timber += drop.timber;
        stone += drop.stone;
        witchstone += drop.witchstone;
      }
      state.drops.clear();
      state.wallet.embers += embers;
      state.wallet.timber += timber;
      state.wallet.stone += stone;
      state.wallet.witchstone += witchstone;
      state.nightStats.embersCollected += embers;
      bus.emit('drop:collected', {
        wx: state.world.cabinAnchor.tx + 1.5,
        wy: state.world.cabinAnchor.ty + 1.5,
        embers,
        timber,
        stone,
        witchstone,
      });
    } else {
      state.drops.clear();
    }

    state.enemies.clear();
    state.projectiles.clear();
    state.waveQueue = [];

    state.phase = 'dawn_summary';
    state.phaseElapsed = 0;
    state.clockHour = 6.0;

    const summary = systems.resolveDawn(state, content, bus, survived);
    state.lastDawnSummary = summary;
    state.wardFieldDirty = true;
    state.flowFieldDirty = true;
    state.lightsDirty = true;
    state.uiRevision++;

    bus.emit('phase:changed', {
      phase: 'dawn_summary',
      day: state.day,
      moonModifier: state.moonModifier,
    });
  }

  /**
   * P1 BUG FIX: Invokes `onDayStart()` AT MOST ONCE per Dawn dismissal.
   * When `dismissDawnSummary` has already mutated `state.phase` to `'day'` and run `onDayStart()`,
   * we only refresh the daytime WaveForecast and dirty flags without double-firing `onDayStart()`.
   */
  private transitionToDayAfterDawn(alreadyMutated: boolean): void {
    const { state, content, bus, systems } = this;

    state.phase = 'day';
    state.phaseElapsed = 0;
    state.clockHour = 6.0;
    state.lastDawnSummary = null;

    if (!alreadyMutated) {
      systems.onDayStart(state, content, bus);
      bus.emit('phase:changed', {
        phase: 'day',
        day: state.day,
        moonModifier: state.moonModifier,
      });
    }

    systems.buildWaveForecast(state, content, bus);
    state.wardFieldDirty = true;
    state.lightsDirty = true;
    state.uiRevision++;
  }
}
