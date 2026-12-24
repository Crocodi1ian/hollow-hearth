import { COZINESS_STAR_THRESHOLDS } from '../content/progression.ts';
import type { ContentRegistries } from '../content/registry.ts';
import type { SimulationEventBus } from '../core/events.ts';
import { FNV1A_OFFSET, fnv1aStep, fnv1aString, SeededRng } from '../core/prng.ts';
import type { SpatialHashGrid } from '../core/spatialHash.ts';
import {
  CROP_IDS,
  JOB_IDS,
  RESOURCE_IDS,
  type BiomeId,
  type BuildingId,
  type CommandResult,
  type CropId,
  type DifficultyPreset,
  type EnemyId,
  type EntityId,
  type JobId,
  type MapSizePreset,
  type MoonModifier,
  type ObstacleKind,
  type OnboardingStepId,
  type PetId,
  type Phase,
  type ProjectileKind,
  type RecipeId,
  type ResourceId,
  type ResourceWallet,
  type ScheduleBlock,
  type SeedWallet,
  type ShrineId,
  type SimSpeed,
  type SpeechTopic,
  type StartPreset,
  type TileCoord,
  type TowerTargeting,
  type TraitId,
  type VillagerArchetypeId,
  type VillagerMood,
  type WarmthTier,
} from '../core/types.ts';
import {
  allocateWorldGrid,
  CHUNK_SIZE,
  DIRTY_FOG,
  DIRTY_NAV,
  DIRTY_TERRAIN,
  MOVE_COST_BUILDING_BREACH,
  MOVE_COST_IMPASSABLE,
  MOVE_COST_NORMAL,
  MOVE_COST_PATH,
  MOVE_COST_ROUGH,
  MOVE_COST_WALL_BREACH,
  TerrainId,
  TILE_FLAG_PATH,
  TILE_FLAG_RECLAIMED_EVER,
  TILE_FLAG_TILLED,
  type GeneratedShrinePlacement,
  type IWorldState,
  type PathHandle,
  type WardEmitter,
  type WorldGrid,
} from '../world/types.ts';

export interface BuildingEntity {
  readonly id: EntityId;
  readonly defId: BuildingId;
  readonly tx: number;
  readonly ty: number;
  readonly width: number;
  readonly height: number;
  level: number;
  hp: number;
  maxHp: number;
  ruined: boolean;
  constructionProgress: number;
  overbright: boolean;
  cooldown: number;
  lastAngle: number;
  pulseTimer: number;
  targeting: TowerTargeting;
  assignedVillagerIds: EntityId[];
}

export interface CropEntity {
  readonly id: EntityId;
  readonly cropId: CropId;
  readonly tx: number;
  readonly ty: number;
  growth: number;
  wateredToday: boolean;
  wateredBonus: boolean;
  perennialCooldown: number;
}

export interface ObstacleEntity {
  readonly id: EntityId;
  readonly kind: ObstacleKind;
  readonly tx: number;
  readonly ty: number;
  hp: number;
  maxHp: number;
}

export interface ShrineEntity {
  readonly id: EntityId;
  readonly shrineId: ShrineId;
  readonly biomeId: BiomeId;
  readonly tx: number;
  readonly ty: number;
  discovered: boolean;
  cleansed: boolean;
  usedToday: boolean;
  pulseTimer: number;
}

export interface CozyFavor {
  readonly id: string;
  readonly kind: 'harvest_crop' | 'place_building' | 'gift_item' | 'pet_companion';
  readonly targetId: string;
  readonly requiredCount: number;
  progress: number;
  readonly rewardEmbers: number;
  readonly rewardFriendship: number;
}

export interface VillagerEntity {
  readonly id: EntityId;
  readonly archetypeId: VillagerArchetypeId | string;
  readonly name: string;
  readonly title: string;
  readonly visualVariant: number;
  readonly traits: readonly [TraitId, TraitId];
  readonly preferredJob: JobId;
  readonly favoriteGift: ResourceId;

  x: number;
  y: number;
  prevX: number;
  prevY: number;
  facingX: number;

  homeId: EntityId | null;
  jobId: JobId | null;
  workplaceId: EntityId | null;

  scheduleBlock: ScheduleBlock;
  taskKind: 'idle' | 'commute' | 'work' | 'socialize' | 'shelter' | 'patrol' | 'repair' | 'retreat';
  taskTargetX: number;
  taskTargetY: number;
  taskTimer: number;
  activePath: TileCoord[];
  pathIndex: number;
  pendingPath: PathHandle | null;
  reservedKey: number | null;
  indoors: boolean;

  warmth: number;
  rest: number;
  social: number;
  mood: VillagerMood;
  spookedTimer: number;

  playerFriendship: number;
  chattedToday: boolean;
  giftedToday: boolean;
  perkUnlocked: boolean;
  bonds: Record<EntityId, number>;
  activeFavor: CozyFavor | null;
  speechTopic: SpeechTopic | null;
  speechTimer: number;
}

export interface PendingVisitor {
  readonly id: EntityId;
  readonly archetypeId: string;
  readonly name: string;
  readonly title: string;
  readonly traits: readonly [TraitId, TraitId];
  readonly preferredJob: JobId;
  readonly favoriteGift: ResourceId;
  readonly arrivalDay: number;
}

export interface PetEntity {
  readonly id: EntityId;
  readonly petId: PetId;
  adopted: boolean;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  homeX: number;
  homeY: number;
  facingX: number;
  affection: number;
  pettedToday: boolean;
  treatedToday: boolean;
  behaviorState: 'nap' | 'roam' | 'follow' | 'alert' | 'perk';
  behaviorTimer: number;
  perkCooldown: number;
}

export interface EnemyEntity {
  readonly id: EntityId;
  readonly defId: EnemyId;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  facingX: number;
  facingY: number;
  hp: number;
  maxHp: number;
  speed: number;
  damage: number;
  flying: boolean;
  stealthed: boolean;
  shroudRadius: number;
  attackCooldown: number;
  slowTimer: number;
  slowFactor: number;
  stunTimer: number;
  summonTimer: number;
  hitFlash: number;
}

export interface ProjectileEntity {
  readonly id: EntityId;
  readonly kind: ProjectileKind;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  targetX: number;
  targetY: number;
  targetId: EntityId | null;
  speed: number;
  damage: number;
  splashRadius: number;
  homing: boolean;
  antiFogMultiplier: number;
  color: string;
}

export interface DropEntity {
  readonly id: EntityId;
  x: number;
  y: number;
  embers: number;
  timber: number;
  stone: number;
  witchstone: number;
  age: number;
}

export interface WaveSpawnEntry {
  delay: number;
  enemyDefId: EnemyId;
  sectorIdx: number;
  spawnTileIdx: number;
}

export interface WaveForecastSector {
  readonly sectorIdx: number;
  readonly direction:
    | 'north'
    | 'northeast'
    | 'east'
    | 'southeast'
    | 'south'
    | 'southwest'
    | 'west'
    | 'northwest';
  readonly coastalX: number;
  readonly coastalY: number;
  readonly counts: Partial<Record<EnemyId, number>>;
}

export interface WaveForecast {
  readonly nightNumber: number;
  readonly moonModifier: MoonModifier;
  readonly totalEnemies: number;
  readonly hasBoss: boolean;
  readonly sectors: readonly WaveForecastSector[];
}

export interface ActiveBuffs {
  ciderDaysLeft: number;
  incenseNightsLeft: number;
  hearthOilNightsLeft: number;
  petZoomies: boolean;
  festivalActiveTonight: boolean;
}

export interface OnboardingState {
  active: boolean;
  dismissed: boolean;
  step: OnboardingStepId;
  flags: {
    harvested: boolean;
    pettedBramble: boolean;
    placedBeacon: boolean;
    builtDefense: boolean;
    survivedNight: boolean;
    rescuedVillager: boolean;
  };
}

export interface OnboardingPointer {
  readonly wx: number;
  readonly wy: number;
  readonly labelKey: string;
}

export interface DawnSummary {
  readonly nightNumber: number;
  readonly survived: boolean;
  readonly monstersDefeated: number;
  readonly embersEarned: number;
  readonly timberBonus: number;
  readonly stoneBonus: number;
  readonly cropsMatured: number;
  readonly buildingsRepaired: number;
  readonly cozinessDelta: number;
  readonly reclaimedPct: number;
  readonly bossDefeated: boolean;
}

export interface LightEmitterSnapshot {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly color: string;
  readonly flicker: number;
  readonly kind:
    | 'cabin'
    | 'beacon'
    | 'spire'
    | 'cottage'
    | 'lamp'
    | 'shrine'
    | 'watch'
    | 'lighthouse'
    | 'crop';
}

export interface SimState {
  readonly saveVersion: 3;
  tick: number;
  nextEntityId: EntityId;
  readonly world: IWorldState;
  readonly rngSim: SeededRng;

  day: number;
  phase: Phase;
  clockHour: number;
  phaseElapsed: number;
  dayDurationSeconds: number;
  duskDurationSeconds: number;
  paused: boolean;
  speed: SimSpeed;
  difficulty: DifficultyPreset;
  peacefulMode: boolean;
  moonModifier: MoonModifier;
  isLanternNight: boolean;

  wallet: ResourceWallet;
  seeds: SeedWallet;
  selectedSeed: CropId;
  cabinBuildingId: EntityId;
  cabinWarmth: number;
  cabinMaxWarmth: number;
  cabinWardCooldown: number;
  sparkCooldown: number;
  cozinessScore: number;
  cozinessStars: number;
  reclamationTier: number;
  reclaimedPct: number;
  lighthouseLit: boolean;
  ferryPierRestored: boolean;

  buildings: Map<EntityId, BuildingEntity>;
  crops: Map<EntityId, CropEntity>;
  obstacles: Map<EntityId, ObstacleEntity>;
  shrines: Map<ShrineId, ShrineEntity>;
  villagers: Map<EntityId, VillagerEntity>;
  pendingVisitors: PendingVisitor[];
  pets: Map<PetId, PetEntity>;
  enemies: Map<EntityId, EnemyEntity>;
  projectiles: Map<EntityId, ProjectileEntity>;
  drops: Map<EntityId, DropEntity>;

  waveForecast: WaveForecast | null;
  waveQueue: WaveSpawnEntry[];
  nightStats: {
    elapsed: number;
    monstersDefeated: number;
    embersCollected: number;
    bossDefeated: boolean;
    totalWaveMonsters: number;
  };
  buffs: ActiveBuffs;
  onboarding: OnboardingState;

  totalNightsSurvived: number;
  totalMonstersDefeated: number;
  trophyUnlocked: boolean;
  lastDawnSummary: DawnSummary | null;

  wardFieldDirty: boolean;
  flowFieldDirty: boolean;
  cozinessDirty: boolean;
  lightsDirty: boolean;
  cachedStaticLights: LightEmitterSnapshot[];
  cachedOnboardingPointer: OnboardingPointer | null;
  uiRevision: number;
}

export interface WorldSnapshot {
  readonly tick: number;
  readonly day: number;
  readonly phase: Phase;
  readonly clockHour: number;
  readonly moonModifier: MoonModifier;
  readonly cabinWarmth: number;
  readonly warmthTier: WarmthTier;
  readonly lighthouseLit: boolean;
  readonly reclaimedPct: number;
  readonly grid: WorldGrid;
  readonly cabinCenterX: number;
  readonly cabinCenterY: number;
  readonly buildings: ReadonlyMap<EntityId, BuildingEntity>;
  readonly crops: ReadonlyMap<EntityId, CropEntity>;
  readonly obstacles: ReadonlyMap<EntityId, ObstacleEntity>;
  readonly shrines: ReadonlyMap<ShrineId, ShrineEntity>;
  readonly villagers: ReadonlyMap<EntityId, VillagerEntity>;
  readonly pets: ReadonlyMap<PetId, PetEntity>;
  readonly enemies: ReadonlyMap<EntityId, EnemyEntity>;
  readonly projectiles: ReadonlyMap<EntityId, ProjectileEntity>;
  readonly drops: ReadonlyMap<EntityId, DropEntity>;
  readonly waveForecast: WaveForecast | null;
  readonly onboardingPointer: OnboardingPointer | null;
  readonly lights: readonly LightEmitterSnapshot[];
}

export interface UiViewModel {
  readonly revision: number;
  readonly day: number;
  readonly phase: Phase;
  readonly clockHour: number;
  readonly paused: boolean;
  readonly speed: SimSpeed;
  readonly difficulty: DifficultyPreset;
  readonly peacefulMode: boolean;
  readonly moonModifier: MoonModifier;
  readonly isLanternNight: boolean;
  readonly wallet: Readonly<ResourceWallet>;
  readonly seeds: Readonly<SeedWallet>;
  readonly selectedSeed: CropId;
  readonly cabinLevel: number;
  readonly cabinHp: number;
  readonly cabinMaxHp: number;
  readonly cabinWarmth: number;
  readonly warmthTier: WarmthTier;
  readonly sparkCooldownRatio: number;
  readonly cozinessScore: number;
  readonly cozinessStars: number;
  readonly reclamationTier: number;
  readonly reclaimedPct: number;
  readonly cleansedShrinesCount: number;
  readonly lighthouseLit: boolean;
  readonly canLightLighthouse: boolean;
  readonly popCurrent: number;
  readonly popBeds: number;
  readonly popCap: number;
  readonly jobCounts: Readonly<Record<JobId, number>>;
  readonly villagers: readonly VillagerEntity[];
  readonly pendingVisitors: readonly PendingVisitor[];
  readonly pets: readonly PetEntity[];
  readonly shrines: readonly ShrineEntity[];
  readonly buildings: readonly BuildingEntity[];
  readonly waveForecast: WaveForecast | null;
  readonly activeBoss: { readonly name: string; readonly hp: number; readonly maxHp: number } | null;
  readonly buffs: Readonly<ActiveBuffs>;
  readonly onboarding: Readonly<OnboardingState>;
  readonly lastDawnSummary: DawnSummary | null;
  readonly worldSeed: string;
  readonly mapSize: number;
}

export type PhaseTransitionSignal = 'none' | 'to_dusk' | 'to_night' | 'to_dawn';

export interface SimSystemBundle {
  // Worker B (sim-town)
  stepTime(state: SimState, content: ContentRegistries, bus: SimulationEventBus, dt: number): PhaseTransitionSignal;
  onDayStart(state: SimState, content: ContentRegistries, bus: SimulationEventBus): void;
  resolveDawn(state: SimState, content: ContentRegistries, bus: SimulationEventBus, survived: boolean): DawnSummary;
  ringDuskBell(state: SimState, content: ContentRegistries, bus: SimulationEventBus): CommandResult;
  dismissDawnSummary(state: SimState, content: ContentRegistries, bus: SimulationEventBus): CommandResult;
  computeOnboardingPointer(state: SimState, content: ContentRegistries): OnboardingPointer | null;
  tendTile(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    tx: number,
    ty: number,
    seedId?: CropId,
  ): CommandResult;
  clearObstacle(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    tx: number,
    ty: number,
  ): CommandResult;
  buySeed(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    cropId: CropId,
    count: number,
  ): CommandResult;
  stepFarmingDaily(state: SimState, content: ContentRegistries, bus: SimulationEventBus): number;
  placeBuilding(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    defId: BuildingId,
    tx: number,
    ty: number,
  ): CommandResult;
  upgradeBuilding(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    entityId: EntityId,
  ): CommandResult;
  repairBuilding(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    entityId: EntityId,
    freeByTinker?: boolean,
  ): CommandResult;
  salvageBuilding(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    entityId: EntityId,
  ): CommandResult;
  setTowerTargeting(
    state: SimState,
    bus: SimulationEventBus,
    entityId: EntityId,
    targeting: TowerTargeting,
  ): CommandResult;
  stepBuildingAutoRepair(state: SimState, content: ContentRegistries, bus: SimulationEventBus, dt: number): number;
  stepEconomy1Hz(state: SimState, content: ContentRegistries, bus: SimulationEventBus): void;
  stokeHearth(state: SimState, content: ContentRegistries, bus: SimulationEventBus): CommandResult;
  upgradeCabin(state: SimState, content: ContentRegistries, bus: SimulationEventBus): CommandResult;
  craftRecipe(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    recipeId: RecipeId,
  ): CommandResult;
  useCraftedItem(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    recipeId: RecipeId,
    targetVillagerId?: EntityId,
  ): CommandResult;
  stepVillagers(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    dt: number,
    staggerSlot: number,
  ): void;
  welcomeVisitor(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    visitorId: EntityId,
  ): CommandResult;
  assignVillagerJob(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    villagerId: EntityId,
    jobId: JobId | null,
    workplaceId?: EntityId,
  ): CommandResult;
  assignVillagerHome(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    villagerId: EntityId,
    homeId: EntityId | null,
  ): CommandResult;
  stepSchedules(state: SimState, content: ContentRegistries, bus: SimulationEventBus): void;
  stepRelationships1Hz(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    spatialHash: SpatialHashGrid,
  ): void;
  chatVillager(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    villagerId: EntityId,
  ): CommandResult;
  giftVillager(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    villagerId: EntityId,
    resourceId: ResourceId,
  ): CommandResult;
  completeFavor(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    villagerId: EntityId,
  ): CommandResult;
  stepPets(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    spatialHash: SpatialHashGrid,
    dt: number,
  ): void;
  petCompanion(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    petId: PetId,
  ): CommandResult;
  treatCompanion(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    petId: PetId,
    resourceId: ResourceId,
  ): CommandResult;
  adoptPet(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    petId: PetId,
  ): CommandResult;
  stepOnboarding(state: SimState, bus: SimulationEventBus): void;
  skipOnboarding(state: SimState, bus: SimulationEventBus): CommandResult;
  restartOnboarding(state: SimState, bus: SimulationEventBus): CommandResult;
  stepProgression1Hz(state: SimState, content: ContentRegistries, bus: SimulationEventBus): void;
  cleanseShrine(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    shrineId: ShrineId,
  ): CommandResult;
  useShrineBlessing(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    shrineId: ShrineId,
  ): CommandResult;
  lightGrandLighthouse(state: SimState, content: ContentRegistries, bus: SimulationEventBus): CommandResult;

  // Worker C (sim-combat)
  stepFog(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    dtFog: number,
    runDiffusionTick: boolean,
  ): void;
  buildWaveForecast(state: SimState, content: ContentRegistries, bus: SimulationEventBus): WaveForecast;
  startNightWave(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    forcedModifier?: MoonModifier,
  ): void;
  stepCombat(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    spatialHash: SpatialHashGrid,
    dt: number,
  ): void;
  castHearthSpark(
    state: SimState,
    content: ContentRegistries,
    bus: SimulationEventBus,
    wx: number,
    wy: number,
  ): CommandResult;
  collectDropsNear(
    state: SimState,
    bus: SimulationEventBus,
    wx: number,
    wy: number,
    radius: number,
  ): CommandResult;
}

export interface NewGameOptions {
  readonly seed: string;
  readonly mapSize: MapSizePreset;
  readonly difficulty: DifficultyPreset;
  readonly peacefulMode: boolean;
  readonly startPreset: StartPreset;
}

export function createEmptyWallet(): ResourceWallet {
  const wallet = {} as ResourceWallet;
  for (const id of RESOURCE_IDS) {
    wallet[id] = 0;
  }
  return wallet;
}

export function createEmptySeeds(): SeedWallet {
  const seeds = {} as SeedWallet;
  for (const id of CROP_IDS) {
    seeds[id] = 0;
  }
  return seeds;
}

export function getWarmthTier(warmth: number): WarmthTier {
  if (warmth >= 70) return 'toasty';
  if (warmth >= 35) return 'cozy';
  return 'chilly';
}

export function computeCozinessStars(score: number): number {
  let stars = 0;
  for (let i = 0; i < COZINESS_STAR_THRESHOLDS.length; i++) {
    if (score >= COZINESS_STAR_THRESHOLDS[i]) stars = i + 1;
  }
  return stars;
}

/** Lightweight deterministic test world for isolated Wave 2 unit tests without importing src/world/islandGen.ts */
export function createFlatTestWorld(width = 64, height = 64, seed = 'TEST-ISLAND'): IWorldState {
  const grid = allocateWorldGrid(width, height);
  const cx = Math.floor(width / 2);
  const cy = Math.floor(height / 2);
  const cabinAnchor: TileCoord = { tx: cx - 1, ty: cy - 1 };
  const porchCoord: TileCoord = { tx: cx, ty: cy + 2 };

  let totalLandTiles = 0;
  let reclaimedLandTiles = 0;

  for (let ty = 0; ty < height; ty++) {
    for (let tx = 0; tx < width; tx++) {
      const idx = ty * width + tx;
      const borderDist = Math.min(tx, ty, width - 1 - tx, height - 1 - ty);
      if (borderDist < 4) {
        grid.terrainId[idx] = TerrainId.DEEP_OCEAN;
        grid.biomeIndex[idx] = 0;
        grid.elevation[idx] = 0.1;
        grid.coastalDist[idx] = 0;
        grid.moveCost[idx] = MOVE_COST_IMPASSABLE;
        grid.islandMiasma[idx] = 1;
      } else if (borderDist === 4) {
        grid.terrainId[idx] = TerrainId.SHALLOW_WATER;
        grid.biomeIndex[idx] = 0;
        grid.elevation[idx] = 0.24;
        grid.coastalDist[idx] = 0;
        grid.moveCost[idx] = MOVE_COST_IMPASSABLE;
        grid.islandMiasma[idx] = 1;
      } else {
        totalLandTiles++;
        const distFromCenter = Math.hypot(tx - cx, ty - cy);
        const isCoast = borderDist <= 6;
        grid.terrainId[idx] = isCoast ? TerrainId.SHOALS_BEACH : TerrainId.PINE_MOSS;
        grid.biomeIndex[idx] = isCoast ? 7 : 1;
        grid.elevation[idx] = isCoast ? 0.32 : 0.5;
        grid.moisture[idx] = 0.5;
        grid.spookiness[idx] = Math.min(1, distFromCenter / (width * 0.5));
        grid.coastalDist[idx] = Math.min(255, borderDist - 4);
        grid.moveCost[idx] = MOVE_COST_NORMAL;
        if (distFromCenter <= 11) {
          grid.islandMiasma[idx] = 0;
          grid.wardStrength[idx] = 1;
          grid.tileFlags[idx] |= TILE_FLAG_RECLAIMED_EVER;
          reclaimedLandTiles++;
        } else {
          grid.islandMiasma[idx] = 1;
        }
      }
    }
  }

  const shrines: GeneratedShrinePlacement[] = [
    { shrineId: 'hollow_hearth_stump', tx: cx + 13, ty: cy, biomeId: 'whispering_pine_woods' },
    { shrineId: 'sun_gourd_shrine', tx: cx, ty: cy + 14, biomeId: 'pumpkin_patch_hollow' },
    { shrineId: 'forgotten_wishing_well', tx: cx - 14, ty: cy, biomeId: 'misty_saltmarsh' },
    { shrineId: 'ancient_runed_waystone', tx: cx, ty: cy - 15, biomeId: 'moonlit_graveyard' },
    { shrineId: 'cinder_press_arbor', tx: cx + 14, ty: cy + 12, biomeId: 'cinder_orchard' },
    { shrineId: 'witchstone_bell_tower', tx: cx - 14, ty: cy - 14, biomeId: 'obsidian_crags' },
    { shrineId: 'old_ferry_pier', tx: cx, ty: height - 6, biomeId: 'haunted_shoals' },
    { shrineId: 'sunken_lighthouse_cape', tx: cx, ty: 6, biomeId: 'haunted_shoals' },
  ];

  const starterPlots: TileCoord[] = [
    { tx: cx - 2, ty: cy + 2 },
    { tx: cx - 1, ty: cy + 2 },
  ];

  const reservations = new Map<number, { ownerId: EntityId; expiresAt: number }>();
  let tickClock = 0;
  let nextPathId = 1;

  const world: IWorldState = {
    config: { seed, width, height, generatorVersion: 3 },
    grid,
    cabinAnchor,
    porchCoord,
    initialShrines: shrines,
    initialObstacles: [
      { tx: cx - 5, ty: cy - 3, kind: 'pine_tree', hp: 2 },
      { tx: cx + 5, ty: cy - 3, kind: 'pine_tree', hp: 2 },
      { tx: cx - 5, ty: cy + 4, kind: 'stone_boulder', hp: 3 },
      { tx: cx + 5, ty: cy + 4, kind: 'bramble_patch', hp: 1 },
    ],
    starterPlots,
    totalLandTiles,
    reclaimedLandTiles,

    inBounds(tx, ty) {
      return tx >= 0 && ty >= 0 && tx < width && ty < height;
    },
    tileIndex(tx, ty) {
      return ty * width + tx;
    },
    isWalkableTerrain(tx, ty) {
      if (tx < 0 || ty < 0 || tx >= width || ty >= height) return false;
      const t = grid.terrainId[ty * width + tx];
      return t >= TerrainId.SHOALS_BEACH && t <= TerrainId.BASALT_CRAG;
    },
    markChunkDirty(tx, ty, flags) {
      const chx = Math.floor(tx / CHUNK_SIZE);
      const chy = Math.floor(ty / CHUNK_SIZE);
      if (chx >= 0 && chy >= 0 && chx < grid.chunksX && chy < grid.chunksY) {
        grid.chunkDirty[chy * grid.chunksX + chx] |= flags;
      }
      if ((flags & DIRTY_NAV) !== 0) grid.navVersion++;
      if ((flags & DIRTY_FOG) !== 0) grid.fogVersion++;
    },
    setTileFlag(tx, ty, flag, value) {
      if (!world.inBounds(tx, ty)) return;
      const idx = ty * width + tx;
      if (value) grid.tileFlags[idx] |= flag;
      else grid.tileFlags[idx] &= ~flag;
      world.markChunkDirty(tx, ty, DIRTY_TERRAIN);
    },
    recomputePathWallMaskAround(tx, ty) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const x = tx + dx;
          const y = ty + dy;
          if (!world.inBounds(x, y)) continue;
          const idx = y * width + x;
          let mask = 0;
          if (y > 0 && (grid.tileFlags[idx - width] & TILE_FLAG_PATH) !== 0) mask |= 1;
          if (x + 1 < width && (grid.tileFlags[idx + 1] & TILE_FLAG_PATH) !== 0) mask |= 2;
          if (y + 1 < height && (grid.tileFlags[idx + width] & TILE_FLAG_PATH) !== 0) mask |= 4;
          if (x > 0 && (grid.tileFlags[idx - 1] & TILE_FLAG_PATH) !== 0) mask |= 8;
          grid.pathWallMask[idx] = mask;
        }
      }
    },
    updateMoveCostAt(tx, ty, cost) {
      if (!world.inBounds(tx, ty)) return;
      grid.moveCost[ty * width + tx] = cost;
      world.markChunkDirty(tx, ty, DIRTY_NAV);
    },
    stampWardField(emitters: readonly WardEmitter[]) {
      grid.wardStrength.fill(0);
      for (const em of emitters) {
        const r = Math.ceil(Math.abs(em.radius));
        const minX = Math.max(0, Math.floor(em.x) - r);
        const maxX = Math.min(width - 1, Math.ceil(em.x) + r);
        const minY = Math.max(0, Math.floor(em.y) - r);
        const maxY = Math.min(height - 1, Math.ceil(em.y) + r);
        const rSq = em.radius * em.radius;
        for (let y = minY; y <= maxY; y++) {
          for (let x = minX; x <= maxX; x++) {
            const dx = x + 0.5 - em.x;
            const dy = y + 0.5 - em.y;
            const dSq = dx * dx + dy * dy;
            if (dSq <= rSq && rSq > 0) {
              const falloff = 1 - dSq / rSq;
              const idx = y * width + x;
              grid.wardStrength[idx] = Math.max(0, grid.wardStrength[idx] + falloff * em.power);
            }
          }
        }
      }
      grid.fogVersion++;
    },
    erodeIslandMiasma(dtSeconds) {
      let newlyCleared = 0;
      let reclaimed = 0;
      for (let i = 0; i < grid.islandMiasma.length; i++) {
        const t = grid.terrainId[i];
        const isLand = t >= TerrainId.SHOALS_BEACH && t <= TerrainId.CLIFF_ROCK;
        if (grid.wardStrength[i] >= 0.35 && grid.islandMiasma[i] > 0) {
          const wasShrouded = grid.islandMiasma[i] >= 0.35;
          grid.islandMiasma[i] = Math.max(0, grid.islandMiasma[i] - 0.55 * dtSeconds);
          if (wasShrouded && grid.islandMiasma[i] < 0.35) {
            grid.tileFlags[i] |= TILE_FLAG_RECLAIMED_EVER;
            if (isLand) newlyCleared++;
          }
        }
        if (isLand && grid.islandMiasma[i] < 0.35) reclaimed++;
      }
      world.reclaimedLandTiles = reclaimed;
      if (newlyCleared > 0) grid.fogVersion++;
      return {
        newlyCleared,
        reclaimedPct: totalLandTiles > 0 ? Math.min(100, (reclaimed / totalLandTiles) * 100) : 100,
      };
    },
    stepSeaFogDiffusion(dtFog, nightIntensity, _windX, _windY, isDaytime, peacefulOffshoreOnly) {
      const size = width * height;
      for (let i = 0; i < size; i++) {
        const isOcean = grid.terrainId[i] <= TerrainId.SHALLOW_WATER;
        if (isDaytime) {
          grid.seaFogCurr[i] = Math.max(0, grid.seaFogCurr[i] - 0.35 * dtFog);
        } else if (peacefulOffshoreOnly) {
          grid.seaFogCurr[i] = isOcean ? 0.45 : 0;
        } else if (isOcean) {
          grid.seaFogCurr[i] = nightIntensity;
        } else {
          const target = Math.max(0, nightIntensity - grid.wardStrength[i] * 0.9);
          grid.seaFogCurr[i] = Math.min(1, grid.seaFogCurr[i] + (target - grid.seaFogCurr[i]) * 0.45 * dtFog);
        }
      }
      grid.fogVersion++;
    },
    isWithinSafeHavenChain(tx, ty, maxChainTiles) {
      if (!world.inBounds(tx, ty)) return false;
      const r = Math.ceil(maxChainTiles);
      const rSq = maxChainTiles * maxChainTiles;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (dx * dx + dy * dy > rSq) continue;
          const nx = tx + dx;
          const ny = ty + dy;
          if (!world.inBounds(nx, ny)) continue;
          if (grid.islandMiasma[ny * width + nx] < 0.35) return true;
        }
      }
      return false;
    },
    findCoastalSpawnTiles(minSeaFog, maxWard, limit) {
      const found: number[] = [];
      for (let i = 0; i < grid.seaFogCurr.length && found.length < limit; i++) {
        if (
          grid.moveCost[i] < MOVE_COST_IMPASSABLE &&
          grid.seaFogCurr[i] >= minSeaFog &&
          grid.wardStrength[i] <= maxWard
        ) {
          found.push(i);
        }
      }
      return found;
    },
    rebuildFlowField() {
      // Flat test stub: sampleFlow steers directly toward cabin center
    },
    sampleFlow(wx, wy) {
      const dx = cx + 0.5 - wx;
      const dy = cy + 0.5 - wy;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.001) return { vx: 0, vy: 0, dist: 0 };
      return { vx: dx / dist, vy: dy / dist, dist };
    },
    requestPath(startTx, startTy, goalTx, goalTy) {
      const waypoints: TileCoord[] = [];
      let x = startTx;
      let y = startTy;
      let guard = 0;
      while ((x !== goalTx || y !== goalTy) && guard < 256) {
        if (x < goalTx) x++;
        else if (x > goalTx) x--;
        else if (y < goalTy) y++;
        else if (y > goalTy) y--;
        waypoints.push({ tx: x, ty: y });
        guard++;
      }
      return { id: nextPathId++, status: 'ready', waypoints };
    },
    stepPathfindingBudget() {},
    reserveTarget(targetKey, ownerId, ttlTicks) {
      const cur = reservations.get(targetKey);
      if (cur && cur.ownerId !== ownerId && cur.expiresAt > tickClock) return false;
      reservations.set(targetKey, { ownerId, expiresAt: tickClock + ttlTicks });
      return true;
    },
    releaseReservation(targetKey, ownerId) {
      const cur = reservations.get(targetKey);
      if (cur && cur.ownerId === ownerId) reservations.delete(targetKey);
    },
    releaseAllReservationsFor(ownerId) {
      for (const [k, v] of reservations.entries()) {
        if (v.ownerId === ownerId) reservations.delete(k);
      }
    },
    tickReservations() {
      tickClock++;
      for (const [k, v] of reservations.entries()) {
        if (v.expiresAt <= tickClock) reservations.delete(k);
      }
    },
  };

  return world;
}

export function createInitialSimState(
  world: IWorldState,
  content: ContentRegistries,
  options: NewGameOptions,
): SimState {
  const isQuickHamlet = options.startPreset === 'quick_hamlet';
  const wallet = createEmptyWallet();
  wallet.timber = isQuickHamlet ? 60 : 24;
  wallet.stone = isQuickHamlet ? 35 : 12;
  wallet.embers = isQuickHamlet ? 75 : 30;
  wallet.provisions = isQuickHamlet ? 20 : 8;

  const seeds = createEmptySeeds();
  seeds.cinder_pumpkin = isQuickHamlet ? 6 : 3;
  seeds.wisp_berry = isQuickHamlet ? 4 : 2;
  seeds.bone_turnip = isQuickHamlet ? 4 : 1;

  let nextEntityId = 1;
  const allocId = (): EntityId => nextEntityId++;

  const buildings = new Map<EntityId, BuildingEntity>();
  const crops = new Map<EntityId, CropEntity>();
  const obstacles = new Map<EntityId, ObstacleEntity>();
  const shrines = new Map<ShrineId, ShrineEntity>();
  const villagers = new Map<EntityId, VillagerEntity>();
  const pets = new Map<PetId, PetEntity>();

  const clearObstacleAt = (tx: number, ty: number): void => {
    if (!world.inBounds(tx, ty)) return;
    const idx = world.tileIndex(tx, ty);
    const prevObs = world.grid.obstacleAt[idx];
    if (prevObs !== 0) {
      obstacles.delete(prevObs);
      world.grid.obstacleAt[idx] = 0;
      world.updateMoveCostAt(tx, ty, MOVE_COST_NORMAL);
    }
  };

  const placeInternalBuilding = (defId: BuildingId, tx: number, ty: number, level = 1): BuildingEntity => {
    const def = content.buildings.get(defId);
    const id = allocId();
    const maxHp = defId === 'cabin_hearth' ? content.cabinTiers[level - 1].maxHp : def.maxHp;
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
    buildings.set(id, entity);
    const tileMoveCost = def.isPathFlag
      ? MOVE_COST_PATH
      : def.walkableTrap
        ? MOVE_COST_ROUGH
        : def.isWall
          ? MOVE_COST_WALL_BREACH
          : MOVE_COST_BUILDING_BREACH;
    for (let dy = 0; dy < def.size[1]; dy++) {
      for (let dx = 0; dx < def.size[0]; dx++) {
        const px = tx + dx;
        const py = ty + dy;
        if (world.inBounds(px, py)) {
          clearObstacleAt(px, py);
          const idx = world.tileIndex(px, py);
          if (!def.isPathFlag) {
            world.grid.buildingAt[idx] = id;
          }
          world.updateMoveCostAt(px, py, tileMoveCost);
          world.markChunkDirty(px, py, DIRTY_TERRAIN | DIRTY_NAV);
        }
      }
    }
    return entity;
  };

  const cabin = placeInternalBuilding('cabin_hearth', world.cabinAnchor.tx, world.cabinAnchor.ty, 1);

  // Obstacles from worldgen
  for (const obs of world.initialObstacles) {
    if (!world.inBounds(obs.tx, obs.ty)) continue;
    const idx = world.tileIndex(obs.tx, obs.ty);
    if (world.grid.buildingAt[idx] !== 0 || world.grid.shrineAt[idx] !== 0) continue;
    const id = allocId();
    const def = content.obstacles[obs.kind];
    obstacles.set(id, {
      id,
      kind: obs.kind,
      tx: obs.tx,
      ty: obs.ty,
      hp: obs.hp,
      maxHp: def.maxHp,
    });
    world.grid.obstacleAt[idx] = id;
    world.updateMoveCostAt(obs.tx, obs.ty, MOVE_COST_IMPASSABLE);
  }

  // Shrines from worldgen
  for (const sh of world.initialShrines) {
    const id = allocId();
    const idx = world.inBounds(sh.tx, sh.ty) ? world.tileIndex(sh.tx, sh.ty) : -1;
    shrines.set(sh.shrineId, {
      id,
      shrineId: sh.shrineId,
      biomeId: sh.biomeId,
      tx: sh.tx,
      ty: sh.ty,
      discovered: sh.shrineId === 'hollow_hearth_stump',
      cleansed: false,
      usedToday: false,
      pulseTimer: 0,
    });
    if (idx >= 0) {
      clearObstacleAt(sh.tx, sh.ty);
      world.grid.shrineAt[idx] = id;
    }
  }

  // Starter tilled plots (1 ripe Cinder Pumpkin for immediate Minute-1 harvest joy!)
  for (let i = 0; i < world.starterPlots.length; i++) {
    const plot = world.starterPlots[i];
    if (!world.inBounds(plot.tx, plot.ty)) continue;
    const idx = world.tileIndex(plot.tx, plot.ty);
    if (world.grid.buildingAt[idx] !== 0) continue;
    clearObstacleAt(plot.tx, plot.ty);
    world.setTileFlag(plot.tx, plot.ty, TILE_FLAG_TILLED, true);
    if (i === 0) {
      const cropId = allocId();
      const pumpkinDef = content.crops.get('cinder_pumpkin');
      crops.set(cropId, {
        id: cropId,
        cropId: 'cinder_pumpkin',
        tx: plot.tx,
        ty: plot.ty,
        growth: pumpkinDef.growthDays,
        wateredToday: true,
        wateredBonus: true,
        perennialCooldown: 0,
      });
      world.grid.cropAt[idx] = cropId;
    }
  }

  // All 6 Pets registered (Bramble adopted at porch on Day 1!)
  for (const petDef of content.pets.all()) {
    const id = allocId();
    const homeX = world.porchCoord.tx + 0.65;
    const homeY = world.porchCoord.ty + 0.35;
    pets.set(petDef.id, {
      id,
      petId: petDef.id,
      adopted: petDef.starter,
      x: homeX,
      y: homeY,
      prevX: homeX,
      prevY: homeY,
      homeX,
      homeY,
      facingX: 1,
      affection: petDef.starter ? 100 : 0,
      pettedToday: false,
      treatedToday: false,
      behaviorState: 'nap',
      behaviorTimer: 2,
      perkCooldown: 0,
    });
  }

  // Quick Start Hamlet preset: starter Cottage, Lumber Mill, Hearth Beacon, Barnaby & Pippa!
  if (isQuickHamlet) {
    const cottage = placeInternalBuilding('cozy_cottage', world.cabinAnchor.tx + 4, world.cabinAnchor.ty, 1);
    const mill = placeInternalBuilding('lumber_mill', world.cabinAnchor.tx - 3, world.cabinAnchor.ty, 1);
    placeInternalBuilding('hearth_beacon', world.cabinAnchor.tx + 7, world.cabinAnchor.ty + 1, 1);

    const starterArchetypes: readonly VillagerArchetypeId[] = ['barnaby_oak', 'pippa_gourd'];
    for (let i = 0; i < starterArchetypes.length; i++) {
      const tmpl = content.villagers.get(starterArchetypes[i]);
      const vId = allocId();
      const vx = world.porchCoord.tx + (i === 0 ? -1.2 : 1.5);
      const vy = world.porchCoord.ty + 1.2;
      const isWood = tmpl.preferredJob === 'woodcutter';
      villagers.set(vId, {
        id: vId,
        archetypeId: tmpl.id,
        name: tmpl.name,
        title: tmpl.title,
        visualVariant: i,
        traits: tmpl.traits,
        preferredJob: tmpl.preferredJob,
        favoriteGift: tmpl.favoriteGift,
        x: vx,
        y: vy,
        prevX: vx,
        prevY: vy,
        facingX: 1,
        homeId: cottage.id,
        jobId: isWood ? 'woodcutter' : 'pumpkin_farmer',
        workplaceId: isWood ? mill.id : null,
        scheduleBlock: 'morning_shift',
        taskKind: 'idle',
        taskTargetX: vx,
        taskTargetY: vy,
        taskTimer: 0,
        activePath: [],
        pathIndex: 0,
        pendingPath: null,
        reservedKey: null,
        indoors: false,
        warmth: 90,
        rest: 95,
        social: 75,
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
      });
      cottage.assignedVillagerIds.push(vId);
      if (isWood) mill.assignedVillagerIds.push(vId);
    }
  }

  const reclaimedPct =
    world.totalLandTiles > 0
      ? Math.min(100, (world.reclaimedLandTiles / world.totalLandTiles) * 100)
      : 100;

  const state: SimState = {
    saveVersion: 3,
    tick: 0,
    nextEntityId,
    world,
    rngSim: SeededRng.forDomain(options.seed, 'sim'),
    day: 1,
    phase: 'day',
    clockHour: 7.0,
    phaseElapsed: 0,
    dayDurationSeconds: 240,
    duskDurationSeconds: 24,
    paused: !isQuickHamlet, // Gentle auto-pause on Day 1 Lone Cabin until first player interaction
    speed: 1,
    difficulty: options.difficulty,
    peacefulMode: options.peacefulMode,
    moonModifier: options.peacefulMode ? 'peaceful_autumn' : 'none',
    isLanternNight: false,
    wallet,
    seeds,
    selectedSeed: 'cinder_pumpkin',
    cabinBuildingId: cabin.id,
    cabinWarmth: 85,
    cabinMaxWarmth: 100,
    cabinWardCooldown: 0,
    sparkCooldown: 0,
    cozinessScore: isQuickHamlet ? 38 : 20,
    cozinessStars: isQuickHamlet ? 1 : 0,
    reclamationTier: isQuickHamlet ? 1 : 0,
    reclaimedPct,
    lighthouseLit: false,
    ferryPierRestored: false,
    buildings,
    crops,
    obstacles,
    shrines,
    villagers,
    pendingVisitors: [],
    pets,
    enemies: new Map(),
    projectiles: new Map(),
    drops: new Map(),
    waveForecast: null,
    waveQueue: [],
    nightStats: {
      elapsed: 0,
      monstersDefeated: 0,
      embersCollected: 0,
      bossDefeated: false,
      totalWaveMonsters: 0,
    },
    buffs: {
      ciderDaysLeft: 0,
      incenseNightsLeft: 0,
      hearthOilNightsLeft: 0,
      petZoomies: false,
      festivalActiveTonight: false,
    },
    onboarding: {
      active: !isQuickHamlet,
      dismissed: isQuickHamlet,
      step: isQuickHamlet ? 'complete' : 'harvest_crop',
      flags: {
        harvested: isQuickHamlet,
        pettedBramble: isQuickHamlet,
        placedBeacon: isQuickHamlet,
        builtDefense: isQuickHamlet,
        survivedNight: isQuickHamlet,
        rescuedVillager: isQuickHamlet,
      },
    },
    totalNightsSurvived: 0,
    totalMonstersDefeated: 0,
    trophyUnlocked: false,
    lastDawnSummary: null,
    wardFieldDirty: true,
    flowFieldDirty: true,
    cozinessDirty: true,
    lightsDirty: true,
    cachedStaticLights: [],
    cachedOnboardingPointer: null,
    uiRevision: 1,
  };

  rebuildStaticLightCache(state, content);
  return state;
}

export function rebuildStaticLightCache(state: SimState, content: ContentRegistries): void {
  const lights: LightEmitterSnapshot[] = [];

  for (const b of state.buildings.values()) {
    if (b.ruined) continue;
    const def = content.buildings.get(b.defId);
    const radius =
      b.defId === 'cabin_hearth'
        ? content.cabinTiers[Math.min(content.cabinTiers.length - 1, Math.max(0, b.level - 1))].fogPushRadius
        : def.fogPushRadius + (b.overbright ? def.overbrightBonus : 0) + (b.level > 1 && def.isFogAnchor ? 2 : 0);
    if (radius <= 0) continue;

    let kind: LightEmitterSnapshot['kind'] = 'lamp';
    let color = '#ffb84d';
    if (b.defId === 'cabin_hearth') {
      kind = 'cabin';
      color = '#ffd166';
    } else if (b.defId === 'grand_lighthouse') {
      kind = 'lighthouse';
      color = '#fff6d1';
    } else if (b.defId === 'hearth_beacon') {
      kind = 'beacon';
      color = '#ff9e42';
    } else if (b.defId === 'lantern_spire') {
      kind = 'spire';
      color = '#ffe09e';
    } else if (def.category === 'homes') {
      kind = 'cottage';
      color = '#ffb84d';
    }

    lights.push({
      x: b.tx + b.width * 0.5,
      y: b.ty + b.height * 0.5,
      radius: Math.min(24, radius),
      color,
      flicker: kind === 'beacon' || kind === 'cabin' ? 0.12 : 0.06,
      kind,
    });
  }

  for (const sh of state.shrines.values()) {
    if (!sh.cleansed && !sh.discovered) continue;
    const def = content.shrines.get(sh.shrineId);
    lights.push({
      x: sh.tx + 0.5,
      y: sh.ty + 0.5,
      radius: sh.cleansed ? Math.min(18, def.fogPushRadius) : 3.5,
      color: sh.cleansed ? '#76f7df' : '#c9a7ff',
      flicker: 0.08,
      kind: 'shrine',
    });
  }

  for (const crop of state.crops.values()) {
    const def = content.crops.get(crop.cropId);
    if (!def.glowColor || crop.growth < def.growthDays) continue;
    lights.push({
      x: crop.tx + 0.5,
      y: crop.ty + 0.5,
      radius: 1.8,
      color: def.glowColor,
      flicker: 0.05,
      kind: 'crop',
    });
  }

  state.cachedStaticLights = lights;
  state.lightsDirty = false;
}

export function buildWorldSnapshot(state: SimState, content: ContentRegistries): WorldSnapshot {
  if (state.lightsDirty) {
    rebuildStaticLightCache(state, content);
  }

  let lights: readonly LightEmitterSnapshot[] = state.cachedStaticLights;
  if (state.phase === 'dusk' || state.phase === 'night') {
    const watchLights: LightEmitterSnapshot[] = [];
    for (const v of state.villagers.values()) {
      if (!v.indoors && v.jobId === 'night_watch') {
        watchLights.push({
          x: v.x,
          y: v.y,
          radius: 4.5,
          color: '#ffd166',
          flicker: 0.1,
          kind: 'watch',
        });
      }
    }
    if (watchLights.length > 0) {
      lights = [...state.cachedStaticLights, ...watchLights];
    }
  }

  const cabin = state.buildings.get(state.cabinBuildingId);
  const cabinCenterX = cabin ? cabin.tx + cabin.width * 0.5 : state.world.cabinAnchor.tx + 1.5;
  const cabinCenterY = cabin ? cabin.ty + cabin.height * 0.5 : state.world.cabinAnchor.ty + 1.5;

  return {
    tick: state.tick,
    day: state.day,
    phase: state.phase,
    clockHour: state.clockHour,
    moonModifier: state.moonModifier,
    cabinWarmth: state.cabinWarmth,
    warmthTier: getWarmthTier(state.cabinWarmth),
    lighthouseLit: state.lighthouseLit,
    reclaimedPct: state.reclaimedPct,
    grid: state.world.grid,
    cabinCenterX,
    cabinCenterY,
    buildings: state.buildings,
    crops: state.crops,
    obstacles: state.obstacles,
    shrines: state.shrines,
    villagers: state.villagers,
    pets: state.pets,
    enemies: state.enemies,
    projectiles: state.projectiles,
    drops: state.drops,
    waveForecast: state.waveForecast,
    onboardingPointer: state.cachedOnboardingPointer,
    lights,
  };
}

export function buildUiViewModel(state: SimState, content: ContentRegistries): UiViewModel {
  const cabin = state.buildings.get(state.cabinBuildingId);
  const jobCounts = {} as Record<JobId, number>;
  for (const jId of JOB_IDS) jobCounts[jId] = 0;

  const villagersArr: VillagerEntity[] = [];
  for (const v of state.villagers.values()) {
    villagersArr.push(v);
    if (v.jobId) jobCounts[v.jobId]++;
  }

  let popBeds = 0;
  const buildingsArr: BuildingEntity[] = [];
  for (const b of state.buildings.values()) {
    buildingsArr.push(b);
    if (!b.ruined) {
      const def = content.buildings.get(b.defId);
      if (def.housingCap > 0) {
        popBeds += def.housingCap + (b.level > 1 ? 1 : 0);
      }
    }
  }

  let cleansedShrinesCount = 0;
  let capeReclaimed = false;
  const shrinesArr: ShrineEntity[] = [];
  for (const sh of state.shrines.values()) {
    shrinesArr.push(sh);
    const def = content.shrines.get(sh.shrineId);
    if (def.countsTowardSixShrines && sh.cleansed) cleansedShrinesCount++;
    if (def.isLighthouseCape && state.world.inBounds(sh.tx, sh.ty)) {
      const idx = state.world.tileIndex(sh.tx, sh.ty);
      if (state.world.grid.islandMiasma[idx] < 0.35) capeReclaimed = true;
    }
  }

  let activeBoss: UiViewModel['activeBoss'] = null;
  for (const e of state.enemies.values()) {
    const def = content.enemies.get(e.defId);
    if (def.isBoss) {
      activeBoss = { name: def.label, hp: e.hp, maxHp: e.maxHp };
      break;
    }
  }

  const tierDef =
    content.reclamationTiers[Math.min(content.reclamationTiers.length - 1, state.reclamationTier)];
  const canLightLighthouse =
    !state.lighthouseLit &&
    capeReclaimed &&
    (cleansedShrinesCount >= 6 || state.reclaimedPct >= 80);

  return {
    revision: state.uiRevision,
    day: state.day,
    phase: state.phase,
    clockHour: state.clockHour,
    paused: state.paused,
    speed: state.speed,
    difficulty: state.difficulty,
    peacefulMode: state.peacefulMode,
    moonModifier: state.moonModifier,
    isLanternNight: state.isLanternNight,
    wallet: { ...state.wallet },
    seeds: { ...state.seeds },
    selectedSeed: state.selectedSeed,
    cabinLevel: cabin?.level ?? 1,
    cabinHp: cabin?.hp ?? 0,
    cabinMaxHp: cabin?.maxHp ?? 250,
    cabinWarmth: state.cabinWarmth,
    warmthTier: getWarmthTier(state.cabinWarmth),
    sparkCooldownRatio: Math.max(0, Math.min(1, state.sparkCooldown / 1.1)),
    cozinessScore: state.cozinessScore,
    cozinessStars: state.cozinessStars,
    reclamationTier: state.reclamationTier,
    reclaimedPct: state.reclaimedPct,
    cleansedShrinesCount,
    lighthouseLit: state.lighthouseLit,
    canLightLighthouse,
    popCurrent: villagersArr.length,
    popBeds,
    popCap: tierDef.popCap,
    jobCounts,
    villagers: villagersArr,
    pendingVisitors: [...state.pendingVisitors],
    pets: Array.from(state.pets.values()),
    shrines: shrinesArr,
    buildings: buildingsArr,
    waveForecast: state.waveForecast,
    activeBoss,
    buffs: { ...state.buffs },
    onboarding: { ...state.onboarding, flags: { ...state.onboarding.flags } },
    lastDawnSummary: state.lastDawnSummary,
    worldSeed: state.world.config.seed,
    mapSize: state.world.config.width,
  };
}

export function computeStateChecksum(state: SimState): number {
  let h = FNV1A_OFFSET;
  h = fnv1aStep(h, state.tick);
  h = fnv1aStep(h, state.day);
  h = fnv1aString(state.phase, h);
  h = fnv1aStep(h, Math.round(state.clockHour * 100));
  h = fnv1aStep(h, Math.round(state.cabinWarmth * 10));
  h = fnv1aStep(h, Math.round(state.reclaimedPct * 100));

  const rngState = state.rngSim.getState();
  for (let i = 0; i < 4; i++) h = fnv1aStep(h, rngState[i]);

  for (const id of RESOURCE_IDS) {
    h = fnv1aStep(h, Math.round(state.wallet[id] * 10));
  }
  for (const id of CROP_IDS) {
    h = fnv1aStep(h, state.seeds[id]);
  }

  const buildingIds = Array.from(state.buildings.keys()).sort((a, b) => a - b);
  for (const id of buildingIds) {
    const b = state.buildings.get(id)!;
    h = fnv1aStep(h, b.id);
    h = fnv1aString(b.defId, h);
    h = fnv1aStep(h, b.level);
    h = fnv1aStep(h, Math.round(b.hp * 10));
    h = fnv1aStep(h, b.ruined ? 1 : 0);
  }

  const villagerIds = Array.from(state.villagers.keys()).sort((a, b) => a - b);
  for (const id of villagerIds) {
    const v = state.villagers.get(id)!;
    h = fnv1aStep(h, v.id);
    h = fnv1aStep(h, Math.round(v.x * 100));
    h = fnv1aStep(h, Math.round(v.y * 100));
    h = fnv1aStep(h, Math.round(v.playerFriendship));
  }

  const enemyIds = Array.from(state.enemies.keys()).sort((a, b) => a - b);
  for (const id of enemyIds) {
    const e = state.enemies.get(id)!;
    h = fnv1aStep(h, e.id);
    h = fnv1aStep(h, Math.round(e.x * 100));
    h = fnv1aStep(h, Math.round(e.y * 100));
    h = fnv1aStep(h, Math.round(e.hp * 10));
  }

  const miasma = state.world.grid.islandMiasma;
  const sea = state.world.grid.seaFogCurr;
  const stride = Math.max(1, Math.floor(miasma.length / 256));
  for (let i = 0; i < miasma.length; i += stride) {
    h = fnv1aStep(h, Math.round(miasma[i] * 1000));
    h = fnv1aStep(h, Math.round(sea[i] * 1000));
  }

  return h >>> 0;
}
