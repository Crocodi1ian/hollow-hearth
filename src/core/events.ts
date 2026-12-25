import type {
  ActionReason,
  BondTier,
  BuildingId,
  CavernBiomeId,
  CropId,
  EmergentEventId,
  EnemyId,
  EntityId,
  JobId,
  MoodletId,
  MoonModifier,
  ObstacleKind,
  OnboardingStepId,
  PetId,
  Phase,
  ProjectileKind,
  RecipeId,
  ResourceCost,
  ResourceId,
  RumorKind,
  SandboxRules,
  ShrineId,
  SpeechTopic,
  TerraformToolId,
  WarmthTier,
  WeatherId,
  WildlifeId,
  WorldLayer,
} from './types.ts';

export type SimEventMap = {
  'tile:changed': {
    tx: number;
    ty: number;
    chunkIdx: number;
    reason: 'till' | 'water' | 'path' | 'obstacle' | 'building' | 'terraform';
    layer?: WorldLayer;
  };
  'obstacle:hit': {
    tx: number;
    ty: number;
    kind: ObstacleKind;
    cleared: boolean;
    drops?: ResourceCost;
    layer?: WorldLayer;
  };
  'crop:planted': { tx: number; ty: number; cropId: CropId; layer?: WorldLayer };
  'crop:watered': { tx: number; ty: number; byPet?: PetId; byVillager?: EntityId; byRain?: boolean };
  'crop:harvested': {
    tx: number;
    ty: number;
    cropId: CropId;
    doubled: boolean;
    embers: number;
    provisions: number;
    layer?: WorldLayer;
  };
  'building:placed': { entityId: EntityId; defId: BuildingId; tx: number; ty: number; layer?: WorldLayer };
  'building:upgraded': {
    entityId: EntityId;
    defId: BuildingId;
    newLevel: number;
    tx: number;
    ty: number;
    layer?: WorldLayer;
  };
  'building:damaged': {
    entityId: EntityId;
    defId: BuildingId;
    tx: number;
    ty: number;
    hp: number;
    maxHp: number;
    ruined: boolean;
  };
  'building:repaired': {
    entityId: EntityId;
    defId: BuildingId;
    tx: number;
    ty: number;
    byTinker: boolean;
  };
  'building:salvaged': { entityId: EntityId; defId: BuildingId; tx: number; ty: number; layer?: WorldLayer };
  'cabin:stoked': { tx: number; ty: number; warmth: number; warmthTier: WarmthTier };
  'cabin:upgraded': { newLevel: number; tx: number; ty: number };
  'recipe:crafted': { recipeId: RecipeId; count: number; wx: number; wy: number };
  'fog:reclaimed': { newlyClearedTiles: number; reclaimedPct: number; originX: number; originY: number };
  'shrine:discovered': { shrineId: ShrineId; tx: number; ty: number; layer?: WorldLayer };
  'shrine:cleansed': {
    shrineId: ShrineId;
    tx: number;
    ty: number;
    rescuedVillagerId?: EntityId;
    unlockedPetId?: PetId;
    layer?: WorldLayer;
  };
  'shrine:blessing': { shrineId: ShrineId; tx: number; ty: number };
  'lighthouse:lit': { tx: number; ty: number };
  'tier:advanced': { newTier: number; titleKey: string };
  'villager:joined': {
    villagerId: EntityId;
    archetypeId: string;
    name: string;
    source: 'shrine' | 'ferry' | 'starter';
    wx: number;
    wy: number;
  };
  'villager:visitorArrived': {
    visitorId: EntityId;
    name: string;
    preferredJob: JobId;
    wx: number;
    wy: number;
  };
  'villager:assigned': { villagerId: EntityId; jobId: JobId | null; homeId: EntityId | null };
  'villager:chatted': { villagerId: EntityId; wx: number; wy: number; hearts: number; heartUp: boolean };
  'villager:gifted': {
    villagerId: EntityId;
    resourceId: ResourceId;
    favorite: boolean;
    wx: number;
    wy: number;
    hearts: number;
    heartUp: boolean;
  };
  'villager:socialized': {
    aId: EntityId;
    bId: EntityId;
    topic: SpeechTopic;
    bondDelta: number;
    newTier?: BondTier;
    wx: number;
    wy: number;
  };
  'villager:spooked': { villagerId: EntityId; wx: number; wy: number };
  'villager:favorCompleted': { villagerId: EntityId; rewardEmbers: number; wx: number; wy: number };
  'festival:lanternNight': { day: number; attendees: number };
  'pet:adopted': { petId: PetId; wx: number; wy: number };
  'pet:petted': { petId: PetId; firstToday: boolean; stars: number; wx: number; wy: number };
  'pet:alert': { petId: PetId; wx: number; wy: number; threatX: number; threatY: number };
  'combat:towerFired': {
    buildingId: EntityId;
    defId: BuildingId;
    wx: number;
    wy: number;
    targetX: number;
    targetY: number;
  };
  'combat:projectileImpact': { kind: ProjectileKind; wx: number; wy: number; splashRadius: number };
  'combat:saltBellPulse': { wx: number; wy: number; radius: number };
  'combat:snarePulse': { wx: number; wy: number };
  'combat:sparkCast': { wx: number; wy: number; targetX: number; targetY: number };
  'combat:enemyHit': {
    enemyId: EntityId;
    enemyDefId: EnemyId;
    wx: number;
    wy: number;
    damage: number;
    crit: boolean;
  };
  'combat:enemyDied': {
    enemyId: EntityId;
    enemyDefId: EnemyId;
    wx: number;
    wy: number;
    isBoss: boolean;
    embers: number;
  };
  'combat:bossSpawned': { enemyId: EntityId; enemyDefId: EnemyId; wx: number; wy: number };
  'drop:collected': {
    wx: number;
    wy: number;
    embers: number;
    timber: number;
    stone: number;
    witchstone: number;
  };
  'phase:changed': { phase: Phase; day: number; moonModifier: MoonModifier };
  'wave:forecastReady': {
    nightNumber: number;
    moonModifier: MoonModifier;
    sectorCount: number;
    avgThreatX: number;
  };
  'dawn:resolved': {
    nightNumber: number;
    survived: boolean;
    repairedCount: number;
    cropsMatured: number;
    bossDefeated: boolean;
  };
  // Rev 4.0 Living World, Weather & Cavern Events
  'weather:changed': {
    prev: WeatherId;
    next: WeatherId;
    windSpeed: number;
    rainIntensity: number;
  };
  'weather:lightning': {
    wx: number;
    wz: number;
    distanceFactor: number;
    intensity: number;
  };
  'cavern:portalDiscovered': {
    portalId: number;
    surfaceTx: number;
    surfaceTy: number;
    cavernBiome: CavernBiomeId;
  };
  'cavern:layerChanged': {
    layer: WorldLayer;
    portalId?: number;
    focusX: number;
    focusY: number;
  };
  'wildlife:spooked': {
    wildlifeId: WildlifeId;
    wx: number;
    wz: number;
  };
  'flora:bloomed': {
    tx: number;
    ty: number;
    layer: WorldLayer;
    kind: 'wildflower' | 'glowcap';
  };
  // Rev 5.0 Systemic Chemistry, Sandbox, Moodlets, Rumors, Wishes, Events & Wildlife Taming
  'chemistry:fireIgnited': {
    tx: number;
    ty: number;
    cause: 'lightning' | 'gale_spark' | 'test';
  };
  'chemistry:fireExtinguished': {
    tx: number;
    ty: number;
    by: 'rain' | 'stream' | 'pip' | 'villager' | 'player' | 'burnout';
    villagerId?: EntityId;
  };
  'chemistry:iceChanged': {
    tx: number;
    ty: number;
    frozen: boolean;
  };
  'chemistry:volunteerSprouted': {
    tx: number;
    ty: number;
    kind: 'cinder_pumpkin' | 'cinder_apple' | 'glowcap_mushroom' | 'wildflower';
    layer: WorldLayer;
  };
  'chemistry:windChime': {
    wx: number;
    wy: number;
    windSpeed: number;
    pitchIdx: number;
  };
  'sandbox:terraformed': {
    tx: number;
    ty: number;
    tool: TerraformToolId;
    waterChanged: boolean;
  };
  'sandbox:rulesChanged': {
    rules: SandboxRules;
  };
  'villager:moodletGained': {
    villagerId: EntityId;
    moodletId: MoodletId;
    label: string;
    delta: number;
  };
  'villager:rumorShared': {
    fromId: EntityId;
    toId: EntityId;
    rumorId: string;
    kind: RumorKind;
    tx: number;
    ty: number;
    layer: WorldLayer;
  };
  'villager:wishFulfilled': {
    villagerId: EntityId;
    wishId: string;
    title: string;
    wx: number;
    wy: number;
  };
  'event:started': {
    eventId: EmergentEventId;
    label: string;
    focusX: number;
    focusY: number;
  };
  'event:ended': {
    eventId: EmergentEventId;
  };
  'wildlife:befriended': {
    wildlifeId: WildlifeId;
    trust: number;
    wx: number;
    wy: number;
  };
  'wildlife:trinketDropped': {
    wildlifeId: WildlifeId;
    wx: number;
    wy: number;
    resourceId: ResourceId;
    amount: number;
  };
  'onboarding:advanced': { step: OnboardingStepId };
  'notice:feedback': {
    code:
      | ActionReason
      | 'lantern_night'
      | 'ferry_arrived'
      | 'legacy_migrated'
      | 'lighthouse_victory'
      | 'cavern_discovered'
      | 'weather_storm_warning'
      | 'brushfire_ignited'
      | 'brushfire_doused'
      | 'ice_bridge_formed'
      | 'emergent_event_started'
      | 'rumor_learned'
      | 'wish_fulfilled'
      | 'wildlife_trinket';
    severity: 'info' | 'good' | 'warn';
    param?: string;
  };
};

export type SimEventType = keyof SimEventMap;

export type SimEvent<K extends SimEventType = SimEventType> = {
  readonly seq: number;
  readonly type: K;
  readonly payload: SimEventMap[K];
};

type EventListener<K extends SimEventType> = (payload: SimEventMap[K]) => void;

const MAX_BUFFERED_FRAME_EVENTS = 2048;

export class SimulationEventBus {
  private readonly listeners = new Map<SimEventType, Set<EventListener<never>>>();
  private frameQueue: SimEvent[] = [];
  private nextSeq = 1;

  on<K extends SimEventType>(type: K, listener: EventListener<K>): () => void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener as EventListener<never>);
    return () => {
      set?.delete(listener as EventListener<never>);
    };
  }

  emit<K extends SimEventType>(type: K, payload: SimEventMap[K]): void {
    const ev: SimEvent<K> = { seq: this.nextSeq++, type, payload };
    if (this.frameQueue.length < MAX_BUFFERED_FRAME_EVENTS) {
      this.frameQueue.push(ev as SimEvent);
    }
    const set = this.listeners.get(type);
    if (!set || set.size === 0) return;
    for (const fn of set) {
      (fn as EventListener<K>)(payload);
    }
  }

  drainFrameEvents(): readonly SimEvent[] {
    if (this.frameQueue.length === 0) return [];
    const out = this.frameQueue;
    this.frameQueue = [];
    return out;
  }

  clear(): void {
    this.frameQueue = [];
  }
}
