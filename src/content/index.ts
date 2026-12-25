import { deepFreeze } from '../core/schema.ts';
import type {
  BiomeId,
  BuildingId,
  CavernBiomeId,
  CropId,
  DifficultyPreset,
  EmergentEventId,
  EnemyId,
  JobId,
  MoodletId,
  MoonModifier,
  ObstacleKind,
  PetId,
  RecipeId,
  ResourceId,
  ShrineId,
  TerraformToolId,
  TraitId,
  VillagerArchetypeId,
  WeatherId,
  WildlifeId,
} from '../core/types.ts';
import { BIOME_DEF_SCHEMA, BIOME_DEFS, type BiomeDef } from './biomes.ts';
import {
  BUILDING_DEF_SCHEMA,
  BUILDING_DEFS,
  CABIN_TIERS,
  type BuildingDef,
  type CabinTierDef,
} from './buildings.ts';
import { CAVERN_BIOME_DEF_SCHEMA, CAVERN_BIOME_DEFS, type CavernBiomeDef } from './caverns.ts';
import { CROP_DEF_SCHEMA, CROP_DEFS, type CropDef } from './crops.ts';
import {
  EMERGENT_EVENT_DEF_SCHEMA,
  EMERGENT_EVENT_DEFS,
  type EmergentEventDef,
} from './emergentEvents.ts';
import { ENEMY_DEF_SCHEMA, ENEMY_DEFS, type EnemyDef } from './enemies.ts';
import { JOB_DEF_SCHEMA, JOB_DEFS, type JobDef } from './jobs.ts';
import {
  MOODLET_DEF_SCHEMA,
  MOODLET_DEFS,
  type MoodletCategory,
  type MoodletDef,
} from './moodlets.ts';
import { PET_DEF_SCHEMA, PET_DEFS, type PetDef } from './pets.ts';
import {
  COZINESS_STAR_THRESHOLDS,
  DIFFICULTY_DEFS,
  MOON_MODIFIERS,
  OBSTACLE_DEF_SCHEMA,
  OBSTACLE_DEFS,
  ONBOARDING_STEPS,
  RECLAMATION_TIERS,
  type DifficultyDef,
  type MoonModifierDef,
  type ObstacleDef,
  type OnboardingStepDef,
  type ReclamationTierDef,
} from './progression.ts';
import { RECIPE_DEF_SCHEMA, RECIPE_DEFS, type RecipeDef } from './recipes.ts';
import {
  ContentTable,
  runCrossReferenceValidation,
  sortModPacks,
  type ContentRegistries,
  type ContentTableName,
  type ModLoadDiagnostic,
  type ModPack,
} from './registry.ts';
import { RESOURCE_DEF_SCHEMA, RESOURCE_DEFS, type ResourceDef } from './resources.ts';
import { SHRINE_DEF_SCHEMA, SHRINE_DEFS, type ShrineDef } from './shrines.ts';
import {
  TERRAFORM_TOOL_DEF_SCHEMA,
  TERRAFORM_TOOL_DEFS,
  type TerraformToolDef,
} from './terraformTools.ts';
import {
  PROCEDURAL_FIRST_NAMES,
  PROCEDURAL_LAST_NAMES,
  TRAIT_DEF_SCHEMA,
  TRAIT_DEFS,
  VILLAGER_TEMPLATE_SCHEMA,
  VILLAGER_TEMPLATES,
  type TraitDef,
  type VillagerTemplateDef,
} from './villagers.ts';
import { WEATHER_DEF_SCHEMA, WEATHER_DEFS, type WeatherDef } from './weathers.ts';
import { WILDLIFE_DEF_SCHEMA, WILDLIFE_DEFS, type WildlifeDef } from './wildlife.ts';

export function createContentRegistries(mods: readonly ModPack[] = []): ContentRegistries {
  const biomes = new ContentTable<BiomeId, BiomeDef>('biomes', BIOME_DEF_SCHEMA);
  const resources = new ContentTable<ResourceId, ResourceDef>('resources', RESOURCE_DEF_SCHEMA);
  const crops = new ContentTable<CropId, CropDef>('crops', CROP_DEF_SCHEMA);
  const recipes = new ContentTable<RecipeId, RecipeDef>('recipes', RECIPE_DEF_SCHEMA);
  const buildings = new ContentTable<BuildingId, BuildingDef>('buildings', BUILDING_DEF_SCHEMA);
  const jobs = new ContentTable<JobId, JobDef>('jobs', JOB_DEF_SCHEMA);
  const traits = new ContentTable<TraitId, TraitDef>('traits', TRAIT_DEF_SCHEMA);
  const villagers = new ContentTable<VillagerArchetypeId, VillagerTemplateDef>(
    'villagers',
    VILLAGER_TEMPLATE_SCHEMA,
  );
  const pets = new ContentTable<PetId, PetDef>('pets', PET_DEF_SCHEMA);
  const enemies = new ContentTable<EnemyId, EnemyDef>('enemies', ENEMY_DEF_SCHEMA);
  const shrines = new ContentTable<ShrineId, ShrineDef>('shrines', SHRINE_DEF_SCHEMA);
  const weathers = new ContentTable<WeatherId, WeatherDef>('weathers', WEATHER_DEF_SCHEMA);
  const cavernBiomes = new ContentTable<CavernBiomeId, CavernBiomeDef>(
    'cavernBiomes',
    CAVERN_BIOME_DEF_SCHEMA,
  );
  const wildlife = new ContentTable<WildlifeId, WildlifeDef>('wildlife', WILDLIFE_DEF_SCHEMA);
  const moodlets = new ContentTable<MoodletId, MoodletDef>('moodlets', MOODLET_DEF_SCHEMA);
  const emergentEvents = new ContentTable<EmergentEventId, EmergentEventDef>(
    'emergentEvents',
    EMERGENT_EVENT_DEF_SCHEMA,
  );
  const terraformTools = new ContentTable<TerraformToolId, TerraformToolDef>(
    'terraformTools',
    TERRAFORM_TOOL_DEF_SCHEMA,
  );

  for (const def of BIOME_DEFS) biomes.register(def);
  for (const def of RESOURCE_DEFS) resources.register(def);
  for (const def of CROP_DEFS) crops.register(def);
  for (const def of RECIPE_DEFS) recipes.register(def);
  for (const def of BUILDING_DEFS) buildings.register(def);
  for (const def of JOB_DEFS) jobs.register(def);
  for (const def of TRAIT_DEFS) traits.register(def);
  for (const def of VILLAGER_TEMPLATES) villagers.register(def);
  for (const def of PET_DEFS) pets.register(def);
  for (const def of ENEMY_DEFS) enemies.register(def);
  for (const def of SHRINE_DEFS) shrines.register(def);
  for (const def of WEATHER_DEFS) weathers.register(def);
  for (const def of CAVERN_BIOME_DEFS) cavernBiomes.register(def);
  for (const def of WILDLIFE_DEFS) wildlife.register(def);
  for (const def of MOODLET_DEFS) moodlets.register(def);
  for (const def of EMERGENT_EVENT_DEFS) emergentEvents.register(def);
  for (const def of TERRAFORM_TOOL_DEFS) terraformTools.register(def);

  const tableMap: Record<ContentTableName, ContentTable<string, { readonly id: string }>> = {
    biomes: biomes as unknown as ContentTable<string, { readonly id: string }>,
    resources: resources as unknown as ContentTable<string, { readonly id: string }>,
    crops: crops as unknown as ContentTable<string, { readonly id: string }>,
    recipes: recipes as unknown as ContentTable<string, { readonly id: string }>,
    buildings: buildings as unknown as ContentTable<string, { readonly id: string }>,
    jobs: jobs as unknown as ContentTable<string, { readonly id: string }>,
    traits: traits as unknown as ContentTable<string, { readonly id: string }>,
    villagers: villagers as unknown as ContentTable<string, { readonly id: string }>,
    pets: pets as unknown as ContentTable<string, { readonly id: string }>,
    enemies: enemies as unknown as ContentTable<string, { readonly id: string }>,
    shrines: shrines as unknown as ContentTable<string, { readonly id: string }>,
    weathers: weathers as unknown as ContentTable<string, { readonly id: string }>,
    cavernBiomes: cavernBiomes as unknown as ContentTable<string, { readonly id: string }>,
    wildlife: wildlife as unknown as ContentTable<string, { readonly id: string }>,
    moodlets: moodlets as unknown as ContentTable<string, { readonly id: string }>,
    emergentEvents: emergentEvents as unknown as ContentTable<string, { readonly id: string }>,
    terraformTools: terraformTools as unknown as ContentTable<string, { readonly id: string }>,
  };

  const diagnostics: ModLoadDiagnostic[] = [];
  if (mods.length > 0) {
    let ordered: ModPack[] = [];
    try {
      ordered = sortModPacks(mods);
    } catch (err) {
      diagnostics.push({
        modId: 'mod-loader',
        status: 'quarantined',
        error: err instanceof Error ? err.message : String(err),
      });
    }

    for (const mod of ordered) {
      const touchedTables = new Set<ContentTableName>();
      const snapshots = new Map<ContentTableName, Map<string, Readonly<{ readonly id: string }>>>();
      try {
        for (const patch of mod.patches) {
          const table = tableMap[patch.table];
          if (!table) {
            throw new Error(`Unknown content table "${String(patch.table)}"`);
          }
          if (!touchedTables.has(patch.table)) {
            touchedTables.add(patch.table);
            snapshots.set(patch.table, table.snapshot());
          }
          table.applyPatch(mod.modId, patch);
        }
        diagnostics.push({ modId: mod.modId, status: 'applied' });
      } catch (err) {
        for (const [tName, snap] of snapshots.entries()) {
          tableMap[tName].restore(snap);
        }
        diagnostics.push({
          modId: mod.modId,
          status: 'quarantined',
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  const obstaclesRecord = {} as Record<ObstacleKind, Readonly<ObstacleDef>>;
  for (const rawObs of OBSTACLE_DEFS) {
    const parsed = OBSTACLE_DEF_SCHEMA.parse(rawObs, `core:obstacles:${rawObs.kind}`);
    obstaclesRecord[parsed.kind] = deepFreeze(parsed);
  }

  const moonRecord = {} as Record<MoonModifier, Readonly<MoonModifierDef>>;
  for (const m of MOON_MODIFIERS) {
    moonRecord[m.id] = deepFreeze(m);
  }

  const diffRecord = {} as Record<DifficultyPreset, Readonly<DifficultyDef>>;
  for (const d of DIFFICULTY_DEFS) {
    diffRecord[d.id] = deepFreeze(d);
  }

  const registries: ContentRegistries = {
    biomes,
    resources,
    crops,
    recipes,
    buildings,
    jobs,
    traits,
    villagers,
    pets,
    enemies,
    shrines,
    weathers,
    cavernBiomes,
    wildlife,
    moodlets,
    emergentEvents,
    terraformTools,
    cabinTiers: deepFreeze([...CABIN_TIERS]),
    obstacles: deepFreeze(obstaclesRecord),
    reclamationTiers: deepFreeze([...RECLAMATION_TIERS]),
    moonModifiers: deepFreeze(moonRecord),
    difficulties: deepFreeze(diffRecord),
    onboardingSteps: deepFreeze([...ONBOARDING_STEPS]),
    modDiagnostics: deepFreeze(diagnostics),
    validateCrossReferences(): string[] {
      return runCrossReferenceValidation(registries);
    },
  };

  const crossRefErrors = registries.validateCrossReferences();
  if (crossRefErrors.length > 0 && mods.length === 0) {
    throw new Error(`[ContentRegistry] Core cross-reference errors:\n${crossRefErrors.join('\n')}`);
  }

  return Object.freeze(registries);
}

export const DEFAULT_CONTENT: ContentRegistries = createContentRegistries();

function buildFrozenRecord<Id extends string, T extends { readonly id: Id }>(
  items: readonly Readonly<T>[],
): Readonly<Record<Id, Readonly<T>>> {
  const out = {} as Record<Id, Readonly<T>>;
  for (const item of items) {
    out[item.id] = item;
  }
  return deepFreeze(out);
}

export const WEATHERS: Readonly<Record<WeatherId, Readonly<WeatherDef>>> = buildFrozenRecord(
  DEFAULT_CONTENT.weathers.all(),
);

export const CAVERN_BIOMES: Readonly<Record<CavernBiomeId, Readonly<CavernBiomeDef>>> =
  buildFrozenRecord(DEFAULT_CONTENT.cavernBiomes.all());

export const WILDLIFE: Readonly<Record<WildlifeId, Readonly<WildlifeDef>>> = buildFrozenRecord(
  DEFAULT_CONTENT.wildlife.all(),
);

export const MOODLETS: Readonly<Record<MoodletId, Readonly<MoodletDef>>> = buildFrozenRecord(
  DEFAULT_CONTENT.moodlets.all(),
);

export const EMERGENT_EVENTS: Readonly<Record<EmergentEventId, Readonly<EmergentEventDef>>> =
  buildFrozenRecord(DEFAULT_CONTENT.emergentEvents.all());

export const TERRAFORM_TOOLS: Readonly<Record<TerraformToolId, Readonly<TerraformToolDef>>> =
  buildFrozenRecord(DEFAULT_CONTENT.terraformTools.all());

export {
  BIOME_DEFS,
  BUILDING_DEFS,
  CABIN_TIERS,
  CAVERN_BIOME_DEFS,
  COZINESS_STAR_THRESHOLDS,
  CROP_DEFS,
  DIFFICULTY_DEFS,
  EMERGENT_EVENT_DEFS,
  ENEMY_DEFS,
  JOB_DEFS,
  MOODLET_DEFS,
  MOON_MODIFIERS,
  OBSTACLE_DEFS,
  ONBOARDING_STEPS,
  PET_DEFS,
  PROCEDURAL_FIRST_NAMES,
  PROCEDURAL_LAST_NAMES,
  RECIPE_DEFS,
  RECLAMATION_TIERS,
  RESOURCE_DEFS,
  SHRINE_DEFS,
  TERRAFORM_TOOL_DEFS,
  TRAIT_DEFS,
  VILLAGER_TEMPLATES,
  WEATHER_DEFS,
  WILDLIFE_DEFS,
};

export type {
  BiomeDef,
  BuildingDef,
  CabinTierDef,
  CavernBiomeDef,
  ContentRegistries,
  CropDef,
  DifficultyDef,
  EmergentEventDef,
  EnemyDef,
  JobDef,
  ModLoadDiagnostic,
  ModPack,
  MoodletCategory,
  MoodletDef,
  MoonModifierDef,
  ObstacleDef,
  OnboardingStepDef,
  PetDef,
  RecipeDef,
  ReclamationTierDef,
  ResourceDef,
  ShrineDef,
  TerraformToolDef,
  TraitDef,
  VillagerTemplateDef,
  WeatherDef,
  WildlifeDef,
};
