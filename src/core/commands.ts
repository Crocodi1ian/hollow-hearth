import type {
  BuildingId,
  CropId,
  DifficultyPreset,
  EmergentEventId,
  EntityId,
  GrovePlantKind,
  JobId,
  MoonModifier,
  PetId,
  RecipeId,
  ResourceId,
  SandboxRules,
  ShrineId,
  SimSpeed,
  TerraformToolId,
  TowerTargeting,
  WeatherId,
  WildlifeOfferingResourceId,
  WorldLayer,
} from './types.ts';

export type GameCommand =
  // World & Farming
  | {
      readonly type: 'TEND_TILE';
      readonly tx: number;
      readonly ty: number;
      readonly seedId?: CropId;
      readonly layer?: WorldLayer;
    }
  | { readonly type: 'SELECT_SEED'; readonly cropId: CropId }
  | { readonly type: 'CLEAR_OBSTACLE'; readonly tx: number; readonly ty: number; readonly layer?: WorldLayer }
  | { readonly type: 'BUY_SEED'; readonly cropId: CropId; readonly count?: number }
  // Buildings, Fog & Defenses
  | {
      readonly type: 'PLACE_BUILDING';
      readonly defId: BuildingId;
      readonly tx: number;
      readonly ty: number;
      readonly layer?: WorldLayer;
    }
  | { readonly type: 'UPGRADE_BUILDING'; readonly entityId: EntityId }
  | { readonly type: 'REPAIR_BUILDING'; readonly entityId: EntityId }
  | { readonly type: 'SALVAGE_BUILDING'; readonly entityId: EntityId }
  | { readonly type: 'SET_TOWER_TARGETING'; readonly entityId: EntityId; readonly targeting: TowerTargeting }
  // Subterranean Caverns & Living Weather (Rev 4.0)
  | { readonly type: 'SET_ACTIVE_LAYER'; readonly layer: WorldLayer; readonly portalId?: number }
  | { readonly type: 'DISCOVER_CAVE_PORTAL'; readonly portalId: number }
  | { readonly type: 'FORAGE_CAVERN_NODE'; readonly tx: number; readonly ty: number }
  | { readonly type: 'SET_WEATHER_OVERRIDE'; readonly weatherId: WeatherId | null }
  // Systemic Sandbox, Chemistry, Wildlife Offerings, Rumors & Emergent Events (Rev 5.0)
  | {
      readonly type: 'TERRAFORM_TILE';
      readonly tool: TerraformToolId;
      readonly tx: number;
      readonly ty: number;
      readonly groveKind?: GrovePlantKind;
    }
  | { readonly type: 'SET_SANDBOX_RULES'; readonly patch: Partial<SandboxRules> }
  | {
      readonly type: 'LEAVE_WILDLIFE_OFFERING';
      readonly tx: number;
      readonly ty: number;
      readonly resourceId: WildlifeOfferingResourceId;
    }
  | { readonly type: 'DOUSE_FIRE'; readonly tx: number; readonly ty: number }
  | { readonly type: 'ACCEPT_PEDDLER_OFFER'; readonly offerIndex: number }
  | { readonly type: 'LEARN_RUMOR'; readonly villagerId: EntityId; readonly rumorId?: string }
  | { readonly type: 'SET_ACTIVE_EVENT_DEBUG'; readonly eventId: EmergentEventId | null }
  // Cabin, Economy & Crafting
  | { readonly type: 'STOKE_HEARTH' }
  | { readonly type: 'UPGRADE_CABIN' }
  | { readonly type: 'CRAFT_RECIPE'; readonly recipeId: RecipeId }
  | { readonly type: 'USE_ITEM'; readonly recipeId: RecipeId; readonly targetVillagerId?: EntityId }
  // Shrines & Progression
  | { readonly type: 'CLEANSE_SHRINE'; readonly shrineId: ShrineId }
  | { readonly type: 'USE_SHRINE_BLESSING'; readonly shrineId: ShrineId }
  | { readonly type: 'LIGHT_GRAND_LIGHTHOUSE' }
  // Township: Villagers, Jobs, Schedules & Relationships
  | { readonly type: 'WELCOME_VISITOR'; readonly visitorId: EntityId }
  | {
      readonly type: 'ASSIGN_VILLAGER_JOB';
      readonly villagerId: EntityId;
      readonly jobId: JobId | null;
      readonly workplaceId?: EntityId;
    }
  | { readonly type: 'ASSIGN_VILLAGER_HOME'; readonly villagerId: EntityId; readonly homeId: EntityId | null }
  | { readonly type: 'CHAT_VILLAGER'; readonly villagerId: EntityId }
  | { readonly type: 'GIFT_VILLAGER'; readonly villagerId: EntityId; readonly resourceId: ResourceId }
  | { readonly type: 'COMPLETE_FAVOR'; readonly villagerId: EntityId }
  // Pets
  | { readonly type: 'PET_COMPANION'; readonly petId: PetId }
  | { readonly type: 'TREAT_COMPANION'; readonly petId: PetId; readonly resourceId: ResourceId }
  | { readonly type: 'ADOPT_PET'; readonly petId: PetId }
  // Combat, Time & Modes
  | { readonly type: 'CAST_HEARTH_SPARK'; readonly wx: number; readonly wy: number }
  | { readonly type: 'COLLECT_DROPS'; readonly wx: number; readonly wy: number; readonly radius?: number }
  | { readonly type: 'RING_DUSK_BELL' }
  | { readonly type: 'DISMISS_DAWN_SUMMARY' }
  | { readonly type: 'SET_TIME_CONTROL'; readonly paused?: boolean; readonly speed?: SimSpeed }
  | { readonly type: 'SET_DIFFICULTY'; readonly difficulty: DifficultyPreset }
  | { readonly type: 'SET_PEACEFUL_MODE'; readonly enabled: boolean }
  | { readonly type: 'TRIGGER_COASTAL_RAID'; readonly modifier?: MoonModifier }
  // Onboarding
  | { readonly type: 'SKIP_ONBOARDING' }
  | { readonly type: 'RESTART_ONBOARDING' };

export interface ScheduledCommand {
  readonly tick: number;
  readonly seq: number;
  readonly command: GameCommand;
}

export class CommandQueue {
  private pending: ScheduledCommand[] = [];
  private nextSeq = 0;

  enqueue(tick: number, command: GameCommand): void {
    this.pending.push({ tick, seq: this.nextSeq++, command });
  }

  drainForTick(tick: number): GameCommand[] {
    if (this.pending.length === 0) return [];
    const due: ScheduledCommand[] = [];
    const remaining: ScheduledCommand[] = [];
    for (let i = 0; i < this.pending.length; i++) {
      const item = this.pending[i];
      if (item.tick <= tick) {
        due.push(item);
      } else {
        remaining.push(item);
      }
    }
    this.pending = remaining;
    if (due.length > 1) {
      due.sort((a, b) => a.tick - b.tick || a.seq - b.seq);
    }
    const commands: GameCommand[] = new Array(due.length);
    for (let i = 0; i < due.length; i++) {
      commands[i] = due[i].command;
    }
    return commands;
  }

  get size(): number {
    return this.pending.length;
  }

  clear(): void {
    this.pending = [];
  }
}
