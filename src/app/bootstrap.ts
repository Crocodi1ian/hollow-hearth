import { DEFAULT_CONTENT } from '../content/index.ts';
import type { ContentRegistries } from '../content/registry.ts';
import type { MigratedSourceVersion } from '../persistence/codec.ts';
import { SaveManager } from '../persistence/saveManager.ts';
import type { IPlatformAdapter } from '../platform/types.ts';
import { createWebPlatformAdapter } from '../platform/webAdapter.ts';
import {
  createFullSystemBundle,
  createRev4Engine,
  createRev4EngineFromState,
  createRev5Engine,
  createRev5EngineFromState,
  type NewGameOptions,
  type SimState,
  type SimulationEngine,
} from '../sim/index.ts';
import { generateIslandV4 } from '../world/islandGen.ts';
import { createWorldState } from '../world/worldState.ts';
import { GameController } from './GameController.ts';

export {
  createFullSystemBundle,
  createRev4Engine,
  createRev4EngineFromState,
  createRev5Engine,
  createRev5EngineFromState,
};

export const DEFAULT_BOOT_OPTIONS: NewGameOptions = {
  seed: 'AUTUMN-COVE-404',
  mapSize: 80,
  difficulty: 'standard_hearth',
  peacefulMode: false,
  startPreset: 'lone_cabin',
};

export interface BootstrapOptions {
  readonly content?: ContentRegistries;
  readonly platform?: IPlatformAdapter;
}

/**
 * Composes and launches Hollow Hearth Rev 5.0 inside `rootEl`, transparently restoring
 * v5 saves or auto-migrating legacy v4/v3/v2/v1 homesteads before presenting the live
 * orbiting 3D Title Screen.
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
    generateIslandV4,
    createWorldState,
  );

  let loaded: { state: SimState; migratedFrom?: MigratedSourceVersion } | null = null;
  try {
    loaded = await saveManager.loadActive();
  } catch {
    loaded = null;
  }

  const initialEngine: SimulationEngine = loaded
    ? createRev5EngineFromState(loaded.state, content)
    : createRev5Engine(DEFAULT_BOOT_OPTIONS, content);

  const controller = new GameController({
    rootEl,
    content,
    platform,
    saveManager,
    initialEngine,
    hasSavedGame: loaded !== null,
    migratedFrom: loaded?.migratedFrom,
    createEngineForNewGame: (newOpts) => createRev5Engine(newOpts, content),
    createEngineFromState: (state) => createRev5EngineFromState(state, content),
  });

  if (typeof window !== 'undefined') {
    window.__HOLLOW_HEARTH__ = controller.createDebugApi();
  }

  controller.start();
  return controller;
}
