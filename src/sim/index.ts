import { DEFAULT_CONTENT } from '../content/index.ts';
import type { ContentRegistries } from '../content/registry.ts';
import { SimulationEventBus } from '../core/events.ts';
import { createProceduralWorld } from '../world/worldState.ts';
import { SimulationEngine } from './engine.ts';
import {
  createInitialSimState,
  rebuildStaticLightCache,
  type NewGameOptions,
  type SimState,
  type SimSystemBundle,
} from './state.ts';
import {
  discoverCavePortal,
  forageCavernNode,
  recomputeCavernLightField,
  runDawnDeepheartBlessing,
  setActiveLayer,
  stepCavern1Hz,
} from './systems/cavernSystem.ts';
import {
  douseFire,
  douseFireAt,
  douseFireRadius,
  igniteBrushfire,
  isCropFireflyPollinated,
  stepChemistry1Hz,
  stepChemistry2Hz,
  syncActiveFireIndices,
} from './systems/chemistrySystem.ts';
import { castHearthSpark, collectDropsNear, stepCombat } from './systems/combatSystem.ts';
import {
  acceptPeddlerOffer,
  setActiveEventDebug,
  stepEmergentEvents1Hz,
} from './systems/emergentEventSystem.ts';
import {
  collectWardEmitters,
  discoverNearbyShrines,
  getPoeScoutBonus,
  SHRINE_DISCOVERY_BASE_RADIUS,
  stepFog,
} from './systems/fogSystem.ts';
import {
  leaveWildlifeOffering,
  setSandboxRules,
  terraformTile,
} from './systems/sandboxSystem.ts';
import {
  checkVillagerWishes,
  grantMoodlet,
  learnRumorFromVillager,
  stepSocialMemory1Hz,
} from './systems/socialMemorySystem.ts';
import {
  computeMoonModifierForDay,
  createTownSystems,
  DAWN_HOUR,
  dismissDawnSummary,
  DUSK_HOUR,
  NIGHT_HOUR,
  onDayStart,
  resolveDawn,
  ringDuskBell,
  stepTime,
} from './systems/timeSystem.ts';
import { stepUtilityAi } from './systems/utilityAiSystem.ts';
import { buildWaveForecast, startNightWave, triggerCoastalRaid } from './systems/waveSystem.ts';
import {
  createInitialWeatherState,
  isThunderstormAllowed,
  setWeatherOverride,
  stepFlora1Hz,
  stepWeather2Hz,
  stepWeatherFlash60Hz,
} from './systems/weatherSystem.ts';
import {
  spawnInitialWildlife,
  spookWildlifeNear,
  stepWildlife10Hz,
} from './systems/wildlifeSystem.ts';

export * from './types.ts';
export * from './state.ts';
export { SimulationEngine } from './engine.ts';

export {
  createInitialWeatherState,
  isThunderstormAllowed,
  setWeatherOverride,
  stepFlora1Hz,
  stepWeather2Hz,
  stepWeatherFlash60Hz,
  stepChemistry2Hz,
  stepChemistry1Hz,
  igniteBrushfire,
  douseFire,
  douseFireAt,
  douseFireRadius,
  syncActiveFireIndices,
  isCropFireflyPollinated,
  terraformTile,
  setSandboxRules,
  leaveWildlifeOffering,
  stepUtilityAi,
  stepSocialMemory1Hz,
  grantMoodlet,
  learnRumorFromVillager,
  checkVillagerWishes,
  stepEmergentEvents1Hz,
  acceptPeddlerOffer,
  setActiveEventDebug,
  spawnInitialWildlife,
  spookWildlifeNear,
  stepWildlife10Hz,
  discoverCavePortal,
  forageCavernNode,
  recomputeCavernLightField,
  runDawnDeepheartBlessing,
  setActiveLayer,
  stepCavern1Hz,
  collectWardEmitters,
  discoverNearbyShrines,
  getPoeScoutBonus,
  SHRINE_DISCOVERY_BASE_RADIUS,
  stepFog,
  computeMoonModifierForDay,
  createTownSystems,
  DAWN_HOUR,
  DUSK_HOUR,
  NIGHT_HOUR,
  dismissDawnSummary,
  onDayStart,
  resolveDawn,
  ringDuskBell,
  stepTime,
  triggerCoastalRaid,
};

export type LivingSystemBundle = Pick<
  SimSystemBundle,
  | 'stepTime'
  | 'onDayStart'
  | 'resolveDawn'
  | 'ringDuskBell'
  | 'dismissDawnSummary'
  | 'stepWeather2Hz'
  | 'setWeatherOverride'
  | 'stepChemistry2Hz'
  | 'stepChemistry1Hz'
  | 'igniteBrushfire'
  | 'douseFire'
  | 'terraformTile'
  | 'setSandboxRules'
  | 'leaveWildlifeOffering'
  | 'stepWildlife10Hz'
  | 'stepFlora1Hz'
  | 'spookWildlifeNear'
  | 'setActiveLayer'
  | 'discoverCavePortal'
  | 'forageCavernNode'
  | 'stepCavern1Hz'
  | 'stepFog'
>;

export function createLivingSystems(): LivingSystemBundle {
  return {
    stepTime,
    onDayStart,
    resolveDawn,
    ringDuskBell,
    dismissDawnSummary,
    stepWeather2Hz,
    setWeatherOverride,
    stepChemistry2Hz,
    stepChemistry1Hz,
    igniteBrushfire,
    douseFire,
    terraformTile,
    setSandboxRules,
    leaveWildlifeOffering,
    stepWildlife10Hz,
    stepFlora1Hz,
    spookWildlifeNear,
    setActiveLayer,
    discoverCavePortal,
    forageCavernNode,
    stepCavern1Hz,
    stepFog,
  };
}

/**
 * Assembles the complete Rev 5.0 SimSystemBundle across all 21 simulation systems.
 */
export function createFullSystemBundle(): SimSystemBundle {
  return {
    ...createTownSystems(),
    ...createLivingSystems(),
    stepUtilityAi,
    stepSocialMemory1Hz,
    grantMoodlet,
    learnRumorFromVillager,
    checkVillagerWishes,
    stepEmergentEvents1Hz,
    acceptPeddlerOffer,
    setActiveEventDebug,
    buildWaveForecast,
    startNightWave,
    stepCombat,
    castHearthSpark,
    collectDropsNear,
  };
}

/**
 * Wraps an initialized or restored Rev 5.0 SimState inside a primed SimulationEngine.
 */
export function createRev5EngineFromState(
  state: SimState,
  content: ContentRegistries = DEFAULT_CONTENT,
): SimulationEngine {
  const systems = createFullSystemBundle();
  const bus = new SimulationEventBus();
  const engine = new SimulationEngine(state, content, systems, bus);

  if (state.tick === 0) {
    systems.stepFog(state, content, bus, 0.01, true);
    systems.stepChemistry2Hz(state, content, bus, engine.spatialHash, 0.01);
  }
  recomputeCavernLightField(state, content);
  rebuildStaticLightCache(state, content);
  if (state.phase === 'day' && state.waveForecast === null) {
    systems.buildWaveForecast(state, content, bus);
  }
  if (state.onboarding.active) {
    state.cachedOnboardingPointer = systems.computeOnboardingPointer(state, content);
  }
  bus.drainFrameEvents();
  return engine;
}

/**
 * Builds a complete deterministic Rev 5.0 headless SimulationEngine backed by `generatorVersion: 5`.
 */
export function createRev5Engine(
  options: NewGameOptions,
  content: ContentRegistries = DEFAULT_CONTENT,
): SimulationEngine {
  const world = createProceduralWorld(
    {
      seed: options.seed,
      width: options.mapSize,
      height: options.mapSize,
      generatorVersion: 5,
    },
    content,
  );
  const state = createInitialSimState(world, content, options);
  return createRev5EngineFromState(state, content);
}

/** Backward-compatible Rev 4.0 alias delegating directly to the Rev 5.0 engine factory. */
export function createRev4EngineFromState(
  state: SimState,
  content: ContentRegistries = DEFAULT_CONTENT,
): SimulationEngine {
  return createRev5EngineFromState(state, content);
}

/** Backward-compatible Rev 4.0 alias building a deterministic engine. */
export function createRev4Engine(
  options: NewGameOptions,
  content: ContentRegistries = DEFAULT_CONTENT,
): SimulationEngine {
  return createRev5Engine(options, content);
}
