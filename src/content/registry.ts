import {
  applyPathOp,
  deepFreeze,
  type PatchOp,
  type SchemaValidator,
} from '../core/schema.ts';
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
import type { BiomeDef } from './biomes.ts';
import type { BuildingDef, CabinTierDef } from './buildings.ts';
import type { CavernBiomeDef } from './caverns.ts';
import type { CropDef } from './crops.ts';
import type { EmergentEventDef } from './emergentEvents.ts';
import type { EnemyDef } from './enemies.ts';
import type { JobDef } from './jobs.ts';
import type { MoodletDef } from './moodlets.ts';
import type { PetDef } from './pets.ts';
import type {
  DifficultyDef,
  MoonModifierDef,
  ObstacleDef,
  OnboardingStepDef,
  ReclamationTierDef,
} from './progression.ts';
import type { RecipeDef } from './recipes.ts';
import type { ResourceDef } from './resources.ts';
import type { ShrineDef } from './shrines.ts';
import type { TerraformToolDef } from './terraformTools.ts';
import type { TraitDef, VillagerTemplateDef } from './villagers.ts';
import type { WeatherDef } from './weathers.ts';
import type { WildlifeDef } from './wildlife.ts';

export interface BaseDef<Id extends string = string> {
  readonly id: Id;
}

export type ContentTableName =
  | 'biomes'
  | 'resources'
  | 'crops'
  | 'recipes'
  | 'buildings'
  | 'jobs'
  | 'traits'
  | 'villagers'
  | 'pets'
  | 'enemies'
  | 'shrines'
  | 'weathers'
  | 'cavernBiomes'
  | 'wildlife'
  | 'moodlets'
  | 'emergentEvents'
  | 'terraformTools';

export interface ContentPatch {
  readonly table: ContentTableName;
  readonly targetId: string;
  readonly ops: readonly PatchOp[];
}

export interface ModPack {
  readonly modId: string;
  readonly version: string;
  readonly requires?: readonly string[];
  readonly loadAfter?: readonly string[];
  readonly patches: readonly ContentPatch[];
}

export interface ModLoadDiagnostic {
  readonly modId: string;
  readonly status: 'applied' | 'quarantined';
  readonly error?: string;
}

export class ContentTable<Id extends string, T extends BaseDef<Id>> {
  private readonly items = new Map<Id, Readonly<T>>();
  private readonly order: Id[] = [];

  constructor(
    public readonly name: ContentTableName,
    private readonly validator: SchemaValidator<T>,
  ) {}

  register(raw: unknown, source = 'core'): void {
    const def = this.validator.parse(raw, `${source}:${this.name}`);
    if (this.items.has(def.id)) {
      throw new Error(`[ContentTable:${this.name}] Duplicate id "${def.id}" (${source})`);
    }
    this.items.set(def.id, deepFreeze(def));
    this.order.push(def.id);
  }

  applyPatch(modId: string, patch: ContentPatch): void {
    const existing = this.items.get(patch.targetId as Id);
    if (!existing) {
      throw new Error(`[Mod:${modId}] Missing target ${this.name}/${patch.targetId}`);
    }
    const draft = structuredClone(existing) as Record<string, unknown>;
    for (let i = 0; i < patch.ops.length; i++) {
      applyPathOp(draft, patch.ops[i]);
    }
    const validated = this.validator.parse(draft, `mod:${modId}->${this.name}/${patch.targetId}`);
    if (validated.id !== existing.id) {
      throw new Error(`[Mod:${modId}] Patch may not mutate entity id (${existing.id})`);
    }
    this.items.set(validated.id, deepFreeze(validated));
  }

  snapshot(): Map<Id, Readonly<T>> {
    return new Map(this.items);
  }

  restore(snap: Map<Id, Readonly<T>>): void {
    this.items.clear();
    for (const [k, v] of snap.entries()) {
      this.items.set(k, v);
    }
  }

  get(id: Id): Readonly<T> {
    const def = this.items.get(id);
    if (!def) {
      throw new Error(`[ContentTable:${this.name}] Unknown id "${id}"`);
    }
    return def;
  }

  tryGet(id: string): Readonly<T> | undefined {
    return this.items.get(id as Id);
  }

  has(id: string): boolean {
    return this.items.has(id as Id);
  }

  all(): readonly Readonly<T>[] {
    return this.order.map((id) => this.items.get(id)!);
  }

  get size(): number {
    return this.items.size;
  }
}

export interface ContentRegistries {
  readonly biomes: ContentTable<BiomeId, BiomeDef>;
  readonly resources: ContentTable<ResourceId, ResourceDef>;
  readonly crops: ContentTable<CropId, CropDef>;
  readonly recipes: ContentTable<RecipeId, RecipeDef>;
  readonly buildings: ContentTable<BuildingId, BuildingDef>;
  readonly jobs: ContentTable<JobId, JobDef>;
  readonly traits: ContentTable<TraitId, TraitDef>;
  readonly villagers: ContentTable<VillagerArchetypeId, VillagerTemplateDef>;
  readonly pets: ContentTable<PetId, PetDef>;
  readonly enemies: ContentTable<EnemyId, EnemyDef>;
  readonly shrines: ContentTable<ShrineId, ShrineDef>;
  readonly weathers: ContentTable<WeatherId, WeatherDef>;
  readonly cavernBiomes: ContentTable<CavernBiomeId, CavernBiomeDef>;
  readonly wildlife: ContentTable<WildlifeId, WildlifeDef>;
  readonly moodlets: ContentTable<MoodletId, MoodletDef>;
  readonly emergentEvents: ContentTable<EmergentEventId, EmergentEventDef>;
  readonly terraformTools: ContentTable<TerraformToolId, TerraformToolDef>;
  readonly cabinTiers: readonly Readonly<CabinTierDef>[];
  readonly obstacles: Readonly<Record<ObstacleKind, Readonly<ObstacleDef>>>;
  readonly reclamationTiers: readonly Readonly<ReclamationTierDef>[];
  readonly moonModifiers: Readonly<Record<MoonModifier, Readonly<MoonModifierDef>>>;
  readonly difficulties: Readonly<Record<DifficultyPreset, Readonly<DifficultyDef>>>;
  readonly onboardingSteps: readonly Readonly<OnboardingStepDef>[];
  readonly modDiagnostics: readonly ModLoadDiagnostic[];
  validateCrossReferences(): string[];
}

export function sortModPacks(mods: readonly ModPack[]): ModPack[] {
  const byId = new Map<string, ModPack>();
  for (const mod of mods) {
    byId.set(mod.modId, mod);
  }
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const sorted: ModPack[] = [];

  const visit = (mod: ModPack): void => {
    if (visited.has(mod.modId)) return;
    if (visiting.has(mod.modId)) {
      throw new Error(`[ModLoader] Cyclic dependency detected involving "${mod.modId}"`);
    }
    visiting.add(mod.modId);
    const deps = [...(mod.requires ?? []), ...(mod.loadAfter ?? [])];
    for (const depId of deps) {
      const dep = byId.get(depId);
      if (dep) {
        visit(dep);
      } else if (mod.requires?.includes(depId)) {
        throw new Error(`[ModLoader] Mod "${mod.modId}" requires missing mod "${depId}"`);
      }
    }
    visiting.delete(mod.modId);
    visited.add(mod.modId);
    sorted.push(mod);
  };

  for (const mod of mods) {
    visit(mod);
  }
  return sorted;
}

export function runCrossReferenceValidation(reg: ContentRegistries): string[] {
  const errors: string[] = [];

  for (const b of reg.biomes.all()) {
    if (b.shrineId !== null && !reg.shrines.has(b.shrineId)) {
      errors.push(`biome:${b.id} references missing shrine:${b.shrineId}`);
    }
    for (const obs of b.nativeObstacles) {
      if (!(obs in reg.obstacles)) {
        errors.push(`biome:${b.id} references missing obstacle:${obs}`);
      }
    }
  }

  for (const c of reg.crops.all()) {
    if (!reg.biomes.has(c.unlockBiome)) {
      errors.push(`crop:${c.id} references missing biome:${c.unlockBiome}`);
    }
    if (!reg.resources.has(c.harvestItemId)) {
      errors.push(`crop:${c.id} references missing harvestItemId:${c.harvestItemId}`);
    }
    if (c.bonusResourceId && !reg.resources.has(c.bonusResourceId)) {
      errors.push(`crop:${c.id} references missing bonusResourceId:${c.bonusResourceId}`);
    }
  }

  for (const r of reg.recipes.all()) {
    if (!reg.buildings.has(r.stationBuildingId)) {
      errors.push(`recipe:${r.id} references missing building:${r.stationBuildingId}`);
    }
    if (!reg.resources.has(r.outputResourceId)) {
      errors.push(`recipe:${r.id} references missing outputResource:${r.outputResourceId}`);
    }
    for (const key of Object.keys(r.inputs)) {
      if (!reg.resources.has(key)) {
        errors.push(`recipe:${r.id} references missing input resource:${key}`);
      }
    }
  }

  for (const bld of reg.buildings.all()) {
    if (bld.jobId !== null && !reg.jobs.has(bld.jobId)) {
      errors.push(`building:${bld.id} references missing job:${bld.jobId}`);
    }
    for (const key of Object.keys(bld.cost)) {
      if (!reg.resources.has(key)) {
        errors.push(`building:${bld.id} cost references missing resource:${key}`);
      }
    }
    if (bld.upgradeCost) {
      for (const key of Object.keys(bld.upgradeCost)) {
        if (!reg.resources.has(key)) {
          errors.push(`building:${bld.id} upgradeCost references missing resource:${key}`);
        }
      }
    }
  }

  for (const j of reg.jobs.all()) {
    if (!reg.buildings.has(j.workplaceBuildingId)) {
      errors.push(`job:${j.id} references missing workplace:${j.workplaceBuildingId}`);
    }
    for (const t of j.preferredTraits) {
      if (!reg.traits.has(t)) {
        errors.push(`job:${j.id} references missing trait:${t}`);
      }
    }
    for (const key of [...Object.keys(j.dailyOutputs), ...Object.keys(j.tier2BonusOutputs)]) {
      if (!reg.resources.has(key)) {
        errors.push(`job:${j.id} output references missing resource:${key}`);
      }
    }
  }

  for (const v of reg.villagers.all()) {
    if (!reg.jobs.has(v.preferredJob)) {
      errors.push(`villager:${v.id} references missing preferredJob:${v.preferredJob}`);
    }
    if (!reg.resources.has(v.favoriteGift)) {
      errors.push(`villager:${v.id} references missing favoriteGift:${v.favoriteGift}`);
    }
    for (const t of v.traits) {
      if (!reg.traits.has(t)) {
        errors.push(`villager:${v.id} references missing trait:${t}`);
      }
    }
    if (v.arrivalShrineId !== null && !reg.shrines.has(v.arrivalShrineId)) {
      errors.push(`villager:${v.id} references missing shrine:${v.arrivalShrineId}`);
    }
  }

  for (const p of reg.pets.all()) {
    if (!reg.biomes.has(p.unlockBiome)) {
      errors.push(`pet:${p.id} references missing biome:${p.unlockBiome}`);
    }
    if (p.unlockShrineId !== null && !reg.shrines.has(p.unlockShrineId)) {
      errors.push(`pet:${p.id} references missing shrine:${p.unlockShrineId}`);
    }
    if (!reg.resources.has(p.favoriteTreat)) {
      errors.push(`pet:${p.id} references missing favoriteTreat:${p.favoriteTreat}`);
    }
  }

  for (const e of reg.enemies.all()) {
    if (e.summonsDefId !== null && !reg.enemies.has(e.summonsDefId)) {
      errors.push(`enemy:${e.id} references missing summonsDefId:${e.summonsDefId}`);
    }
  }

  for (const sh of reg.shrines.all()) {
    if (!reg.biomes.has(sh.biomeId)) {
      errors.push(`shrine:${sh.id} references missing biome:${sh.biomeId}`);
    }
    if (sh.rescuesVillagerId !== null && !reg.villagers.has(sh.rescuesVillagerId)) {
      errors.push(`shrine:${sh.id} references missing villager:${sh.rescuesVillagerId}`);
    }
    if (sh.unlocksPetId !== null && !reg.pets.has(sh.unlocksPetId)) {
      errors.push(`shrine:${sh.id} references missing pet:${sh.unlocksPetId}`);
    }
    for (const key of Object.keys(sh.cleanseCost)) {
      if (!reg.resources.has(key)) {
        errors.push(`shrine:${sh.id} cleanseCost references missing resource:${key}`);
      }
    }
  }

  for (const cb of reg.cavernBiomes.all()) {
    for (const obs of cb.nativeObstacles) {
      if (!(obs in reg.obstacles)) {
        errors.push(`cavernBiome:${cb.id} references missing obstacle:${obs}`);
      }
    }
    if (cb.forageResourceId !== null && !reg.resources.has(cb.forageResourceId)) {
      errors.push(`cavernBiome:${cb.id} references missing forageResourceId:${cb.forageResourceId}`);
    }
  }

  for (const w of reg.wildlife.all()) {
    for (const bId of w.preferredBiomes) {
      if (!reg.biomes.has(bId)) {
        errors.push(`wildlife:${w.id} references missing biome:${bId}`);
      }
    }
  }

  for (const ev of reg.emergentEvents.all()) {
    if (ev.moodletId !== null && !reg.moodlets.has(ev.moodletId)) {
      errors.push(`emergentEvent:${ev.id} references missing moodlet:${ev.moodletId}`);
    }
  }

  for (const tool of reg.terraformTools.all()) {
    for (const key of Object.keys(tool.cost)) {
      if (!reg.resources.has(key)) {
        errors.push(`terraformTool:${tool.id} cost references missing resource:${key}`);
      }
    }
  }

  return errors;
}
