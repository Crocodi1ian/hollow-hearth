import { DEFAULT_CONTENT } from '../content/index.ts';
import type { ContentRegistries } from '../content/registry.ts';
import { SimulationEventBus } from '../core/events.ts';
import { SaveManager } from '../persistence/saveManager.ts';
import type { IPlatformAdapter } from '../platform/types.ts';
import { createWebPlatformAdapter } from '../platform/webAdapter.ts';
import { SimulationEngine } from '../sim/engine.ts';
import {
  createInitialSimState,
  rebuildStaticLightCache,
  type NewGameOptions,
  type SimState,
  type SimSystemBundle,
} from '../sim/state.ts';
import { castHearthSpark, collectDropsNear, stepCombat } from '../sim/systems/combatSystem.ts';
import { stepFog } from '../sim/systems/fogSystem.ts';
import { createTownSystems } from '../sim/systems/timeSystem.ts';
import { buildWaveForecast, startNightWave } from '../sim/systems/waveSystem.ts';
import { generateIsland } from '../world/islandGen.ts';
import { createProceduralWorld, createWorldState } from '../world/worldState.ts';
import { GameController } from './gameController.ts';

export const DEFAULT_BOOT_OPTIONS: NewGameOptions = {
  seed: 'AUTUMN-COVE-303',
  mapSize: 80,
  difficulty: 'standard_hearth',
  peacefulMode: false,
  startPreset: 'lone_cabin',
};

/**
 * Assembles the complete Rev 3.0 SimSystemBundle from Worker B (sim-town)
 * and Worker C (sim-combat) with zero stub methods.
 */
export function createFullSystemBundle(): SimSystemBundle {
  return {
    ...createTownSystems(),
    stepFog,
    buildWaveForecast,
    startNightWave,
    stepCombat,
    castHearthSpark,
    collectDropsNear,
  };
}

/**
 * Builds a fresh deterministic SimulationEngine backed by a real procedural island
 * (`createProceduralWorld`) and the full Rev 3.0 system bundle.
 */
export function createRev3Engine(
  options: NewGameOptions = DEFAULT_BOOT_OPTIONS,
  content: ContentRegistries = DEFAULT_CONTENT,
): SimulationEngine {
  const world = createProceduralWorld(
    {
      seed: options.seed,
      width: options.mapSize,
      height: options.mapSize,
      generatorVersion: 3,
    },
    content,
  );
  const state = createInitialSimState(world, content, options);
  return createRev3EngineFromState(state, content);
}

/**
 * Wraps an existing or hydrated/migrated SimState inside a live SimulationEngine,
 * priming static light cache, ward field, onboarding pointer, and daytime wave forecast.
 */
export function createRev3EngineFromState(
  state: SimState,
  content: ContentRegistries = DEFAULT_CONTENT,
): SimulationEngine {
  const systems = createFullSystemBundle();
  const bus = new SimulationEventBus();
  const engine = new SimulationEngine(state, content, systems, bus);

  // Prime ward field, static lights, onboarding pointer, and wave forecast cleanly before first render
  systems.stepFog(state, content, bus, 0.01, true);
  rebuildStaticLightCache(state, content);
  if (state.phase === 'day' && state.waveForecast === null) {
    systems.buildWaveForecast(state, content, bus);
  }
  if (state.onboarding.active) {
    state.cachedOnboardingPointer = systems.computeOnboardingPointer(state, content);
  }
  // Discard silent boot-prime events so first frame doesn't fire phantom audio cues
  bus.drainFrameEvents();

  return engine;
}

export interface BootstrapOptions {
  readonly content?: ContentRegistries;
  readonly platform?: IPlatformAdapter;
}

/**
 * Composes and launches Hollow Hearth Rev 3.0 inside `rootEl`, transparently restoring
 * v3 saves or auto-migrating legacy v2/v1 homesteads before presenting the live Title Screen.
 */
export async function bootstrapHollowHearth(
  rootEl: HTMLElement,
  opts: BootstrapOptions = {},
): Promise<GameController> {
  const content = opts.content ?? DEFAULT_CONTENT;
  const platform = opts.platform ?? createWebPlatformAdapter();
  const saveManager = new SaveManager(
    platform.storage,
    content,
    generateIsland,
    createWorldState,
  );

  let loaded: { state: SimState; migratedFrom?: 1 | 2 } | null = null;
  try {
    loaded = await saveManager.loadActive();
  } catch {
    loaded = null;
  }

  const initialEngine = loaded
    ? createRev3EngineFromState(loaded.state, content)
    : createRev3Engine(DEFAULT_BOOT_OPTIONS, content);

  const controller = new GameController({
    rootEl,
    content,
    platform,
    saveManager,
    initialEngine,
    hasSavedGame: loaded !== null,
    migratedFrom: loaded?.migratedFrom,
    createEngineForNewGame: (newOpts) => createRev3Engine(newOpts, content),
    createEngineFromState: (state) => createRev3EngineFromState(state, content),
  });

  if (typeof window !== 'undefined') {
    window.__HOLLOW_HEARTH__ = controller.createDebugApi();
  }

  controller.start();
  return controller;
}
