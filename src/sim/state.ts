import { COZINESS_STAR_THRESHOLDS } from '../content/progression.ts';
import type { ContentRegistries } from '../content/registry.ts';
import { FNV1A_OFFSET, fnv1aStep, fnv1aString, SeededRng } from '../core/prng.ts';
import {
  CROP_IDS,
  DEFAULT_SANDBOX_RULES,
  JOB_IDS,
  RESOURCE_IDS,
  WILDLIFE_IDS,
  type BuildingId,
  type EntityId,
  type JobId,
  type ObstacleKind,
  type PetId,
  type ResourceWallet,
  type SandboxRules,
  type SeedWallet,
  type ShrineId,
  type VillagerArchetypeId,
  type WarmthTier,
  type WildlifeId,
  type WorldLayer,
} from '../core/types.ts';
import {
  allocateChemistryGrid,
  CAVERN_BIOME_INDEX_TO_ID,
  DIRTY_NAV,
  DIRTY_TERRAIN,
  MOVE_COST_BUILDING_BREACH,
  MOVE_COST_IMPASSABLE,
  MOVE_COST_NORMAL,
  MOVE_COST_PATH,
  MOVE_COST_ROUGH,
  MOVE_COST_WALL_BREACH,
  TILE_FLAG_TILLED,
  type IWorldState,
} from '../world/types.ts';
import type {
  BuildingEntity,
  CropEntity,
  LightEmitterSnapshot,
  NewGameOptions,
  ObstacleEntity,
  PetEntity,
  ShrineEntity,
  SimState,
  UiViewModel,
  VillagerEntity,
  VillagerNeeds,
  WeatherState,
  WildlifeEntity,
  WorldSnapshot,
} from './types.ts';
import { recomputeCavernLightField } from './systems/cavernSystem.ts';
import { createInitialWeatherState } from './systems/weatherSystem.ts';
import { spawnInitialWildlife } from './systems/wildlifeSystem.ts';

// Re-export all canonical Rev 4.0 simulation contracts from frozen ./types.ts
export * from './types.ts';
export { createInitialWeatherState } from './systems/weatherSystem.ts';
export { spawnInitialWildlife } from './systems/wildlifeSystem.ts';
export { recomputeCavernLightField } from './systems/cavernSystem.ts';

/** Convenience alias for persistence migration adapters restoring legacy saves into Rev 4.0. */
export function createDefaultWeatherState(): WeatherState {
  return createInitialWeatherState();
}

/** Convenience alias for persistence migration adapters populating autonomous wildlife on migrated worlds. */
export function populateInitialWildlife(state: SimState, content: ContentRegistries): void {
  spawnInitialWildlife(state, content);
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

export function createInitialWildlifeTrust(): Record<WildlifeId, number> {
  const trust = {} as Record<WildlifeId, number>;
  for (const id of WILDLIFE_IDS) {
    trust[id] = 0;
  }
  return trust;
}

export function createDefaultSandboxRules(peacefulMode = false): SandboxRules {
  return {
    ...DEFAULT_SANDBOX_RULES,
    frontierMode: peacefulMode ? 'cozy_peaceful' : 'mist_frontier',
  };
}

export function createStarterVillagerNeeds(): VillagerNeeds {
  return {
    warmth: 90,
    nourishment: 85,
    rest: 95,
    belonging: 75,
    craft: 70,
    wonder: 70,
  };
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

/**
 * Ensures subterranean cavern zones always contain rich mineable Witchstone veins,
 * stalagmites, and harvestable Glowcap clusters if the world generator did not supply
 * explicit layer-1 initial obstacles.
 */
function populateFallbackCavernObstacles(
  world: IWorldState,
  content: ContentRegistries,
  obstacles: Map<EntityId, ObstacleEntity>,
  rng: SeededRng,
  allocId: () => EntityId,
): void {
  const cavern = world.cavern;
  const { width, height, solid, biomeIndex, obstacleAt, shrineAt, portalAt, buildingAt } = cavern;

  let existingCavernObstacles = 0;
  for (const obs of obstacles.values()) {
    if (obs.layer === 1) existingCavernObstacles++;
  }
  if (existingCavernObstacles >= 12) return;

  const crystalTiles: number[] = [];
  const myceliumTiles: number[] = [];
  const stalagmiteTiles: number[] = [];

  for (let ty = 2; ty < height - 2; ty++) {
    const rowOff = ty * width;
    for (let tx = 2; tx < width - 2; tx++) {
      const idx = rowOff + tx;
      if (
        solid[idx] !== 0 ||
        obstacleAt[idx] !== 0 ||
        shrineAt[idx] !== 0 ||
        portalAt[idx] !== 0 ||
        buildingAt[idx] !== 0
      ) {
        continue;
      }

      // Leave a 2-tile clear apron immediately around cave portals so villagers never snag
      let nearPortal = false;
      for (let p = 0; p < world.portals.length; p++) {
        const portal = world.portals[p];
        if (Math.abs(tx - portal.cavernTx) <= 2 && Math.abs(ty - portal.cavernTy) <= 2) {
          nearPortal = true;
          break;
        }
      }
      if (nearPortal) continue;

      const biomeId = CAVERN_BIOME_INDEX_TO_ID[biomeIndex[idx]];
      if (biomeId === 'crystal_grotto') {
        crystalTiles.push(idx);
      } else if (biomeId === 'mycelium_hollow') {
        myceliumTiles.push(idx);
      } else if (biomeId === 'bat_roost' || biomeId === 'thermal_spring') {
        stalagmiteTiles.push(idx);
      }
    }
  }

  const placeFromPool = (pool: number[], kind: ObstacleKind, count: number): void => {
    if (pool.length === 0 || count <= 0) return;
    rng.shuffle(pool);
    const def = content.obstacles[kind];
    let placed = 0;
    for (let i = 0; i < pool.length && placed < count; i++) {
      const idx = pool[i];
      if (obstacleAt[idx] !== 0 || shrineAt[idx] !== 0 || portalAt[idx] !== 0) continue;
      const tx = idx % width;
      const ty = (idx / width) | 0;
      const id = allocId();
      obstacles.set(id, {
        id,
        kind,
        tx,
        ty,
        layer: 1,
        hp: def.maxHp,
        maxHp: def.maxHp,
      });
      obstacleAt[idx] = id;
      world.updateMoveCostOnLayer(tx, ty, 1, MOVE_COST_IMPASSABLE);
      placed++;
    }
  };

  placeFromPool(crystalTiles, 'witchstone_vein', Math.min(10, Math.ceil(crystalTiles.length * 0.08)));
  placeFromPool(myceliumTiles, 'glowcap_cluster', Math.min(10, Math.ceil(myceliumTiles.length * 0.09)));
  placeFromPool(stalagmiteTiles, 'stalagmite', Math.min(12, Math.ceil(stalagmiteTiles.length * 0.06)));
}

function findDeepheartSanctumFallbackTile(world: IWorldState): { tx: number; ty: number } | null {
  const cavern = world.cavern;
  const { width, height, solid, biomeIndex, portalAt } = cavern;
  let sumX = 0;
  let sumY = 0;
  let count = 0;

  for (let ty = 1; ty < height - 1; ty++) {
    const rowOff = ty * width;
    for (let tx = 1; tx < width - 1; tx++) {
      const idx = rowOff + tx;
      if (solid[idx] === 0 && CAVERN_BIOME_INDEX_TO_ID[biomeIndex[idx]] === 'deepheart_sanctum') {
        sumX += tx;
        sumY += ty;
        count++;
      }
    }
  }

  if (count > 0) {
    const cx = Math.round(sumX / count);
    const cy = Math.round(sumY / count);
    if (solid[cy * width + cx] === 0 && portalAt[cy * width + cx] === 0) {
      return { tx: cx, ty: cy };
    }
  }

  // Fallback: carved tile farthest from the first cave portal
  let bestTx = -1;
  let bestTy = -1;
  let bestDistSq = -1;
  const refX = world.portals.length > 0 ? world.portals[0].cavernTx : world.cabinAnchor.tx;
  const refY = world.portals.length > 0 ? world.portals[0].cavernTy : world.cabinAnchor.ty;

  for (let ty = 1; ty < height - 1; ty++) {
    const rowOff = ty * width;
    for (let tx = 1; tx < width - 1; tx++) {
      const idx = rowOff + tx;
      if (solid[idx] !== 0 || portalAt[idx] !== 0) continue;
      const dx = tx - refX;
      const dy = ty - refY;
      const dSq = dx * dx + dy * dy;
      if (dSq > bestDistSq) {
        bestDistSq = dSq;
        bestTx = tx;
        bestTy = ty;
      }
    }
  }

  return bestTx >= 0 ? { tx: bestTx, ty: bestTy } : null;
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

  const rngSim = SeededRng.forDomain(options.seed, 'sim');
  const rngWeather = SeededRng.forDomain(options.seed, 'weather');
  const rngEcology = SeededRng.forDomain(options.seed, 'ecology');

  const buildings = new Map<EntityId, BuildingEntity>();
  const crops = new Map<EntityId, CropEntity>();
  const obstacles = new Map<EntityId, ObstacleEntity>();
  const shrines = new Map<ShrineId, ShrineEntity>();
  const villagers = new Map<EntityId, VillagerEntity>();
  const pets = new Map<PetId, PetEntity>();
  const wildlife = new Map<EntityId, WildlifeEntity>();

  const clearObstacleAt = (tx: number, ty: number, layer: WorldLayer = 0): void => {
    if (!world.inBounds(tx, ty)) return;
    const idx = world.tileIndex(tx, ty);
    const obstacleArr = layer === 1 ? world.cavern.obstacleAt : world.grid.obstacleAt;
    const prevObs = obstacleArr[idx];
    if (prevObs !== 0) {
      obstacles.delete(prevObs);
      obstacleArr[idx] = 0;
      world.updateMoveCostOnLayer(tx, ty, layer, MOVE_COST_NORMAL);
    }
  };

  const placeInternalBuilding = (
    defId: BuildingId,
    tx: number,
    ty: number,
    level = 1,
    layer: WorldLayer = 0,
  ): BuildingEntity => {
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
      layer,
      level,
      hp: maxHp,
      maxHp,
      ruined: false,
      constructionProgress: 1,
      overbright: false,
      crystalLensInstalled: false,
      cooldown: 0,
      lastAngle: 0,
      pulseTimer: 0,
      targeting: 'closest',
      assignedVillagerIds: [],
    };
    buildings.set(id, entity);
    const tileMoveCost =
      def.isPathFlag || def.isBridge
        ? MOVE_COST_PATH
        : def.walkableTrap
          ? MOVE_COST_ROUGH
          : def.isWall
            ? MOVE_COST_WALL_BREACH
            : MOVE_COST_BUILDING_BREACH;

    const buildingArr = layer === 1 ? world.cavern.buildingAt : world.grid.buildingAt;
    for (let dy = 0; dy < def.size[1]; dy++) {
      for (let dx = 0; dx < def.size[0]; dx++) {
        const px = tx + dx;
        const py = ty + dy;
        if (world.inBounds(px, py)) {
          clearObstacleAt(px, py, layer);
          const idx = world.tileIndex(px, py);
          if (!def.isPathFlag) {
            buildingArr[idx] = id;
          }
          world.updateMoveCostOnLayer(px, py, layer, tileMoveCost);
          if (layer === 1) {
            world.markCavernDirty(px, py);
          } else {
            world.markChunkDirty(px, py, DIRTY_TERRAIN | DIRTY_NAV);
          }
        }
      }
    }
    return entity;
  };

  const cabin = placeInternalBuilding('cabin_hearth', world.cabinAnchor.tx, world.cabinAnchor.ty, 1, 0);

  // Shrines across BOTH layers (6 surface shrines + Ferry + Lighthouse on layer 0, Deepheart Sanctum on layer 1)
  for (const sh of world.initialShrines) {
    const id = allocId();
    const def = content.shrines.get(sh.shrineId);
    const layer: WorldLayer = sh.layer ?? def.layer;
    const idx = world.inBounds(sh.tx, sh.ty) ? world.tileIndex(sh.tx, sh.ty) : -1;

    shrines.set(sh.shrineId, {
      id,
      shrineId: sh.shrineId,
      biomeId: sh.biomeId,
      tx: sh.tx,
      ty: sh.ty,
      layer,
      discovered: sh.shrineId === 'hollow_hearth_stump',
      cleansed: false,
      usedToday: false,
      pulseTimer: 0,
    });

    if (idx >= 0) {
      clearObstacleAt(sh.tx, sh.ty, layer);
      if (layer === 1) {
        world.cavern.shrineAt[idx] = id;
      } else {
        world.grid.shrineAt[idx] = id;
      }
    }
  }

  // Guarantee subterranean Deepheart Crystal Sanctum landmark if cavern chambers exist
  if (!shrines.has('deepheart_sanctum')) {
    const dhTile = findDeepheartSanctumFallbackTile(world);
    if (dhTile) {
      const id = allocId();
      const idx = world.tileIndex(dhTile.tx, dhTile.ty);
      shrines.set('deepheart_sanctum', {
        id,
        shrineId: 'deepheart_sanctum',
        biomeId: 'obsidian_crags',
        tx: dhTile.tx,
        ty: dhTile.ty,
        layer: 1,
        discovered: false,
        cleansed: false,
        usedToday: false,
        pulseTimer: 0,
      });
      world.cavern.shrineAt[idx] = id;
    }
  }

  // Obstacles across BOTH layers (Surface pines/maples/boulders/driftwood + Subterranean Witchstone/stalagmites/Glowcaps)
  for (const obs of world.initialObstacles) {
    if (!world.inBounds(obs.tx, obs.ty)) continue;
    const idx = world.tileIndex(obs.tx, obs.ty);
    const layer: WorldLayer = obs.layer ?? 0;

    if (layer === 1) {
      if (
        world.cavern.solid[idx] !== 0 ||
        world.cavern.buildingAt[idx] !== 0 ||
        world.cavern.shrineAt[idx] !== 0 ||
        world.cavern.portalAt[idx] !== 0 ||
        world.cavern.obstacleAt[idx] !== 0
      ) {
        continue;
      }
      const id = allocId();
      const def = content.obstacles[obs.kind];
      obstacles.set(id, {
        id,
        kind: obs.kind,
        tx: obs.tx,
        ty: obs.ty,
        layer: 1,
        hp: obs.hp,
        maxHp: def.maxHp,
      });
      world.cavern.obstacleAt[idx] = id;
      world.updateMoveCostOnLayer(obs.tx, obs.ty, 1, MOVE_COST_IMPASSABLE);
    } else {
      if (
        world.grid.buildingAt[idx] !== 0 ||
        world.grid.shrineAt[idx] !== 0 ||
        world.grid.obstacleAt[idx] !== 0 ||
        world.grid.cavePortalAt[idx] !== 0
      ) {
        continue;
      }
      const id = allocId();
      const def = content.obstacles[obs.kind];
      obstacles.set(id, {
        id,
        kind: obs.kind,
        tx: obs.tx,
        ty: obs.ty,
        layer: 0,
        hp: obs.hp,
        maxHp: def.maxHp,
      });
      world.grid.obstacleAt[idx] = id;
      world.updateMoveCostOnLayer(obs.tx, obs.ty, 0, MOVE_COST_IMPASSABLE);
    }
  }

  // Ensure subterranean veins, stalagmites, and glowcap clusters populate carved cavern zones
  populateFallbackCavernObstacles(world, content, obstacles, rngEcology, allocId);

  // Starter tilled plots (1 ripe Cinder Pumpkin for immediate Minute-1 harvest joy!)
  for (let i = 0; i < world.starterPlots.length; i++) {
    const plot = world.starterPlots[i];
    if (!world.inBounds(plot.tx, plot.ty)) continue;
    const idx = world.tileIndex(plot.tx, plot.ty);
    if (world.grid.buildingAt[idx] !== 0) continue;
    clearObstacleAt(plot.tx, plot.ty, 0);
    world.setTileFlag(plot.tx, plot.ty, TILE_FLAG_TILLED, true);
    if (i === 0) {
      const cropId = allocId();
      const pumpkinDef = content.crops.get('cinder_pumpkin');
      crops.set(cropId, {
        id: cropId,
        cropId: 'cinder_pumpkin',
        tx: plot.tx,
        ty: plot.ty,
        layer: 0,
        growth: pumpkinDef.growthDays,
        wateredToday: true,
        wateredBonus: true,
        perennialCooldown: 0,
      });
      world.grid.cropAt[idx] = cropId;
    }
  }

  // All 6 Companions registered (Bramble adopted at porch on Day 1!)
  for (const petDef of content.pets.all()) {
    const id = allocId();
    const homeX = world.porchCoord.tx + 0.65;
    const homeY = world.porchCoord.ty + 0.35;
    pets.set(petDef.id, {
      id,
      petId: petDef.id,
      adopted: petDef.starter,
      layer: 0,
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

  // Quick Start Hamlet preset
  if (isQuickHamlet) {
    const cottage = placeInternalBuilding('cozy_cottage', world.cabinAnchor.tx + 4, world.cabinAnchor.ty, 1, 0);
    const mill = placeInternalBuilding('lumber_mill', world.cabinAnchor.tx - 3, world.cabinAnchor.ty, 1, 0);
    placeInternalBuilding('hearth_beacon', world.cabinAnchor.tx + 7, world.cabinAnchor.ty + 1, 1, 0);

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
        layer: 0,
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
        wearingCloak: false,
        shelteredInCave: false,
        warmth: 90,
        rest: 95,
        social: 75,
        mood: 'cozy',
        spookedTimer: 0,
        needs: createStarterVillagerNeeds(),
        currentAction: 'work_shift',
        actionLabel: 'Settling into the hamlet',
        actionCommitUntilTick: 0,
        carryingWaterBucket: false,
        moodlets: [],
        memories: [],
        rumors: [],
        activeWish: null,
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

  let discoveredPortalsCount = 0;
  for (let i = 0; i < world.portals.length; i++) {
    if (world.portals[i].discovered) discoveredPortalsCount++;
  }

  const resolvedFrontierMode =
    options.sandboxRules?.frontierMode ??
    (options.peacefulMode ? 'cozy_peaceful' : 'mist_frontier');
  const sandboxRules: SandboxRules = {
    ...DEFAULT_SANDBOX_RULES,
    ...(options.sandboxRules ?? {}),
    frontierMode: resolvedFrontierMode,
  };
  const effectivePeaceful = sandboxRules.frontierMode === 'cozy_peaceful';
  const chemistry =
    world.chemistry ?? allocateChemistryGrid(world.grid.width, world.grid.height);

  const state: SimState = {
    saveVersion: 5,
    tick: 0,
    nextEntityId,
    world,
    chemistry,
    rngSim,
    rngWeather,
    rngEcology,
    day: 1,
    phase: 'day',
    clockHour: 7.0,
    phaseElapsed: 0,
    dayDurationSeconds: 240,
    duskDurationSeconds: 24,
    paused: !isQuickHamlet,
    speed: 1,
    difficulty: options.difficulty,
    peacefulMode: effectivePeaceful,
    moonModifier: effectivePeaceful ? 'peaceful_autumn' : 'none',
    isLanternNight: false,
    sandboxRules,
    activeLayer: 0,
    weather: createInitialWeatherState(),
    discoveredPortalsCount,
    deepheartCleansed: false,
    activeEvent: null,
    lastEventEndDay: 0,
    wildlifeTrust: createInitialWildlifeTrust(),
    wildlifeOfferings: [],
    discoveredRumors: [],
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
    wildlife,
    floraBlooms: [],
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
      frostwardDaysLeft: 0,
      deepheartShieldToday: false,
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

  // Populate autonomous island ecology across all 6 creature guilds at Tick 0
  spawnInitialWildlife(state, content);

  // Prime subterranean lighting and static surface/cavern light emitters
  recomputeCavernLightField(state, content);
  rebuildStaticLightCache(state, content);
  return state;
}

export function rebuildStaticLightCache(state: SimState, content: ContentRegistries): void {
  const lights: LightEmitterSnapshot[] = [];

  // 1. Surface & Cavern Buildings
  for (const b of state.buildings.values()) {
    if (b.ruined) continue;
    const def = content.buildings.get(b.defId);
    let radius =
      b.defId === 'cabin_hearth'
        ? content.cabinTiers[Math.min(content.cabinTiers.length - 1, Math.max(0, b.level - 1))].fogPushRadius
        : def.fogPushRadius +
          (b.overbright ? def.overbrightBonus : 0) +
          (b.level > 1 && (def.isFogAnchor || b.defId === 'cavern_lantern') ? 2 : 0) +
          (b.crystalLensInstalled ? 2 : 0);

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
      color = b.crystalLensInstalled ? '#ffca7a' : '#ff9e42';
    } else if (b.defId === 'lantern_spire') {
      kind = 'spire';
      color = b.crystalLensInstalled ? '#a8f5eb' : '#ffe09e';
    } else if (b.defId === 'cavern_lantern') {
      kind = 'cavern_lantern';
      color = '#54e5d1';
    } else if (b.defId === 'glowcap_bed') {
      kind = 'crop';
      color = '#54e5d1';
    } else if (b.defId === 'hearth_bonfire') {
      kind = 'bonfire';
      color = '#ff9436';
    } else if (b.defId === 'wishing_lantern_arch') {
      kind = 'lantern_arch';
      color = '#ffd67a';
    } else if (def.category === 'homes') {
      kind = 'cottage';
      color = '#ffb84d';
    }

    lights.push({
      x: b.tx + b.width * 0.5,
      y: b.ty + b.height * 0.5,
      layer: b.layer,
      radius: Math.min(24, radius),
      color,
      flicker:
        kind === 'bonfire'
          ? 0.16
          : kind === 'beacon' || kind === 'cabin'
            ? 0.12
            : kind === 'cavern_lantern'
              ? 0.05
              : 0.06,
      kind,
    });
  }

  // 2. Surface & Subterranean Shrines
  for (const sh of state.shrines.values()) {
    if (!sh.cleansed && !sh.discovered && sh.layer === 0) continue;
    const def = content.shrines.get(sh.shrineId);
    const isCavern = sh.layer === 1;
    lights.push({
      x: sh.tx + 0.5,
      y: sh.ty + 0.5,
      layer: sh.layer,
      radius: sh.cleansed ? Math.min(20, def.fogPushRadius) : isCavern ? 6.0 : 3.5,
      color: sh.cleansed ? '#76f7df' : isCavern ? '#b85cff' : '#c9a7ff',
      flicker: 0.08,
      kind: 'shrine',
    });
  }

  // 3. Glowing Mature Crops (Surface & Cavern Glowcaps)
  for (const crop of state.crops.values()) {
    const def = content.crops.get(crop.cropId);
    if (!def.glowColor || crop.growth < def.growthDays) continue;
    lights.push({
      x: crop.tx + 0.5,
      y: crop.ty + 0.5,
      layer: crop.layer,
      radius: crop.layer === 1 ? 2.6 : 1.8,
      color: def.glowColor,
      flicker: 0.05,
      kind: 'crop',
    });
  }

  // 4. Cave Portal bounce lights (teal-violet archway glow on Surface + daylight spill inside Cavern)
  for (let i = 0; i < state.world.portals.length; i++) {
    const p = state.world.portals[i];
    lights.push({
      x: p.surfaceTx + 0.5,
      y: p.surfaceTy + 0.5,
      layer: 0,
      radius: p.discovered ? 5.0 : 3.2,
      color: '#54e5d1',
      flicker: 0.04,
      kind: 'portal',
    });
    lights.push({
      x: p.cavernTx + 0.5,
      y: p.cavernTy + 0.5,
      layer: 1,
      radius: 4.8,
      color: '#7ea6e0',
      flicker: 0.03,
      kind: 'portal',
    });
  }

  // 5. Subterranean Witchstone Crystal & Wild Glowcap bioluminescent emitters (capped at 36 for lightmap speed)
  let crystalLights = 0;
  for (const obs of state.obstacles.values()) {
    if (obs.layer !== 1) continue;
    if (obs.kind !== 'witchstone_vein' && obs.kind !== 'glowcap_cluster') continue;
    if (crystalLights >= 36) break;
    lights.push({
      x: obs.tx + 0.5,
      y: obs.ty + 0.5,
      layer: 1,
      radius: obs.kind === 'witchstone_vein' ? 3.5 : 3.0,
      color: obs.kind === 'witchstone_vein' ? '#b85cff' : '#54e5d1',
      flicker: 0.04,
      kind: 'crystal',
    });
    crystalLights++;
  }

  state.cachedStaticLights = lights;
  state.lightsDirty = false;
}

export interface MutableLightEmitter {
  x: number;
  y: number;
  layer: WorldLayer;
  radius: number;
  color: string;
  flicker: number;
  kind: LightEmitterSnapshot['kind'];
}

export interface MutableWorldSnapshot {
  tick: number;
  day: number;
  phase: SimState['phase'];
  clockHour: number;
  moonModifier: SimState['moonModifier'];
  activeLayer: WorldLayer;
  cabinWarmth: number;
  warmthTier: WarmthTier;
  lighthouseLit: boolean;
  reclaimedPct: number;
  terrainVersion: number;
  waterVersion: number;
  miasmaVersion: number;
  seaFogVersion: number;
  cavernVersion: number;
  chemistryVersion: number;
  grid: SimState['world']['grid'];
  cavern: SimState['world']['cavern'];
  chemistry: SimState['chemistry'];
  sandboxRules: Readonly<SandboxRules>;
  activeEvent: SimState['activeEvent'];
  wildlifeOfferings: SimState['wildlifeOfferings'];
  discoveredRumors: SimState['discoveredRumors'];
  portals: SimState['world']['portals'];
  waterfalls: SimState['world']['waterfalls'];
  weather: Readonly<WeatherState>;
  cabinCenterX: number;
  cabinCenterY: number;
  buildings: SimState['buildings'];
  crops: SimState['crops'];
  obstacles: SimState['obstacles'];
  shrines: SimState['shrines'];
  villagers: SimState['villagers'];
  pets: SimState['pets'];
  wildlife: SimState['wildlife'];
  floraBlooms: SimState['floraBlooms'];
  enemies: SimState['enemies'];
  projectiles: SimState['projectiles'];
  drops: SimState['drops'];
  waveForecast: SimState['waveForecast'];
  onboardingPointer: SimState['cachedOnboardingPointer'];
  lights: readonly LightEmitterSnapshot[];
}

export interface ReusableSnapshotPool {
  readonly snapshot: MutableWorldSnapshot;
  readonly lightsBuffer: LightEmitterSnapshot[];
  readonly watchLightPool: MutableLightEmitter[];
  readonly fireLightPool: MutableLightEmitter[];
}

/**
 * Allocates a single reusable snapshot + light buffer pair for zero-allocation 60 Hz rendering.
 */
export function createReusableSnapshotPool(state: SimState): ReusableSnapshotPool {
  const lightsBuffer: LightEmitterSnapshot[] = [];
  const watchLightPool: MutableLightEmitter[] = [];
  const fireLightPool: MutableLightEmitter[] = [];
  for (let i = 0; i < 24; i++) {
    watchLightPool.push({
      x: 0,
      y: 0,
      layer: 0,
      radius: 4.5,
      color: '#ffd166',
      flicker: 0.1,
      kind: 'watch',
    });
  }
  for (let i = 0; i < 16; i++) {
    fireLightPool.push({
      x: 0,
      y: 0,
      layer: 0,
      radius: 4.2,
      color: '#ff6a26',
      flicker: 0.22,
      kind: 'fire',
    });
  }

  const snapshot: MutableWorldSnapshot = {
    tick: state.tick,
    day: state.day,
    phase: state.phase,
    clockHour: state.clockHour,
    moonModifier: state.moonModifier,
    activeLayer: state.activeLayer,
    cabinWarmth: state.cabinWarmth,
    warmthTier: getWarmthTier(state.cabinWarmth),
    lighthouseLit: state.lighthouseLit,
    reclaimedPct: state.reclaimedPct,
    terrainVersion: state.world.grid.terrainVersion,
    waterVersion: state.world.grid.waterVersion,
    miasmaVersion: state.world.grid.miasmaVersion,
    seaFogVersion: state.world.grid.seaFogVersion,
    cavernVersion: state.world.cavern.cavernVersion,
    chemistryVersion: state.chemistry.chemistryVersion,
    grid: state.world.grid,
    cavern: state.world.cavern,
    chemistry: state.chemistry,
    sandboxRules: state.sandboxRules,
    activeEvent: state.activeEvent,
    wildlifeOfferings: state.wildlifeOfferings,
    discoveredRumors: state.discoveredRumors,
    portals: state.world.portals,
    waterfalls: state.world.waterfalls,
    weather: state.weather,
    cabinCenterX: state.world.cabinAnchor.tx + 1.5,
    cabinCenterY: state.world.cabinAnchor.ty + 1.5,
    buildings: state.buildings,
    crops: state.crops,
    obstacles: state.obstacles,
    shrines: state.shrines,
    villagers: state.villagers,
    pets: state.pets,
    wildlife: state.wildlife,
    floraBlooms: state.floraBlooms,
    enemies: state.enemies,
    projectiles: state.projectiles,
    drops: state.drops,
    waveForecast: state.waveForecast,
    onboardingPointer: state.cachedOnboardingPointer,
    lights: lightsBuffer,
  };

  return { snapshot, lightsBuffer, watchLightPool, fireLightPool };
}

/**
 * Populates a `WorldSnapshot` with ZERO per-frame heap allocations when `pool` is provided.
 */
export function fillWorldSnapshot(
  pool: ReusableSnapshotPool,
  state: SimState,
  content: ContentRegistries,
): WorldSnapshot {
  if (state.lightsDirty) {
    rebuildStaticLightCache(state, content);
  }

  const { snapshot, lightsBuffer, watchLightPool, fireLightPool } = pool;
  lightsBuffer.length = 0;

  const staticLights = state.cachedStaticLights;
  for (let i = 0; i < staticLights.length; i++) {
    lightsBuffer.push(staticLights[i]);
  }

  if (state.phase === 'dusk' || state.phase === 'night') {
    let watchIdx = 0;
    for (const v of state.villagers.values()) {
      if (!v.indoors && v.jobId === 'night_watch') {
        if (watchIdx >= watchLightPool.length) {
          watchLightPool.push({
            x: v.x,
            y: v.y,
            layer: v.layer,
            radius: 4.5,
            color: '#ffd166',
            flicker: 0.1,
            kind: 'watch',
          });
        }
        const slot = watchLightPool[watchIdx++];
        slot.x = v.x;
        slot.y = v.y;
        slot.layer = v.layer;
        lightsBuffer.push(slot);
      }
    }
  }

  // Dynamic flickering firelight for active brushfires (zero per-frame heap alloc)
  const chem = state.chemistry;
  if (chem.activeFireCount > 0) {
    const w = state.world.grid.width;
    const cap = Math.min(fireLightPool.length, chem.activeFireCount);
    for (let i = 0; i < cap; i++) {
      const idx = chem.activeFireIndices[i];
      if (chem.fire[idx] <= 0) continue;
      const slot = fireLightPool[i];
      slot.x = (idx % w) + 0.5;
      slot.y = ((idx / w) | 0) + 0.5;
      slot.radius = 2.8 + (chem.fire[idx] / 255) * 2.2;
      lightsBuffer.push(slot);
    }
  }

  const cabin = state.buildings.get(state.cabinBuildingId);
  snapshot.tick = state.tick;
  snapshot.day = state.day;
  snapshot.phase = state.phase;
  snapshot.clockHour = state.clockHour;
  snapshot.moonModifier = state.moonModifier;
  snapshot.activeLayer = state.activeLayer;
  snapshot.cabinWarmth = state.cabinWarmth;
  snapshot.warmthTier = getWarmthTier(state.cabinWarmth);
  snapshot.lighthouseLit = state.lighthouseLit;
  snapshot.reclaimedPct = state.reclaimedPct;
  snapshot.terrainVersion = state.world.grid.terrainVersion;
  snapshot.waterVersion = state.world.grid.waterVersion;
  snapshot.miasmaVersion = state.world.grid.miasmaVersion;
  snapshot.seaFogVersion = state.world.grid.seaFogVersion;
  snapshot.cavernVersion = state.world.cavern.cavernVersion;
  snapshot.chemistryVersion = state.chemistry.chemistryVersion;
  snapshot.grid = state.world.grid;
  snapshot.cavern = state.world.cavern;
  snapshot.chemistry = state.chemistry;
  snapshot.sandboxRules = state.sandboxRules;
  snapshot.activeEvent = state.activeEvent;
  snapshot.wildlifeOfferings = state.wildlifeOfferings;
  snapshot.discoveredRumors = state.discoveredRumors;
  snapshot.portals = state.world.portals;
  snapshot.waterfalls = state.world.waterfalls;
  snapshot.weather = state.weather;
  snapshot.cabinCenterX = cabin ? cabin.tx + cabin.width * 0.5 : state.world.cabinAnchor.tx + 1.5;
  snapshot.cabinCenterY = cabin ? cabin.ty + cabin.height * 0.5 : state.world.cabinAnchor.ty + 1.5;
  snapshot.buildings = state.buildings;
  snapshot.crops = state.crops;
  snapshot.obstacles = state.obstacles;
  snapshot.shrines = state.shrines;
  snapshot.villagers = state.villagers;
  snapshot.pets = state.pets;
  snapshot.wildlife = state.wildlife;
  snapshot.floraBlooms = state.floraBlooms;
  snapshot.enemies = state.enemies;
  snapshot.projectiles = state.projectiles;
  snapshot.drops = state.drops;
  snapshot.waveForecast = state.waveForecast;
  snapshot.onboardingPointer = state.cachedOnboardingPointer;
  snapshot.lights = lightsBuffer;

  return snapshot;
}

export function buildWorldSnapshot(
  state: SimState,
  content: ContentRegistries,
  pool?: ReusableSnapshotPool,
): WorldSnapshot {
  if (pool) {
    return fillWorldSnapshot(pool, state, content);
  }
  return fillWorldSnapshot(createReusableSnapshotPool(state), state, content);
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
    sandboxRules: { ...state.sandboxRules },
    activeEvent: state.activeEvent,
    activeFireCount: state.chemistry.activeFireCount,
    frozenTileCount: state.chemistry.frozenTileCount,
    wildlifeTrust: { ...state.wildlifeTrust },
    discoveredRumors: [...state.discoveredRumors],
    activeLayer: state.activeLayer,
    weather: { ...state.weather },
    portals: state.world.portals,
    discoveredPortalsCount: state.discoveredPortalsCount,
    wildlifeCount: state.wildlife.size,
    deepheartCleansed: state.deepheartCleansed,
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
  h = fnv1aStep(h, state.activeLayer);
  h = fnv1aStep(h, state.discoveredPortalsCount);
  h = fnv1aStep(h, state.deepheartCleansed ? 1 : 0);
  h = fnv1aStep(h, state.buffs.frostwardDaysLeft);
  h = fnv1aStep(h, state.buffs.deepheartShieldToday ? 1 : 0);

  // Rev 5.0 Sandbox Rules, Active Event, Wildlife Trust & Offerings
  const sr = state.sandboxRules;
  h = fnv1aStep(h, sr.creativeFreeBuild ? 1 : 0);
  h = fnv1aString(sr.weatherIntensity, h);
  h = fnv1aString(sr.wildlifeAbundance, h);
  h = fnv1aStep(h, sr.wildfireSparks ? 1 : 0);
  h = fnv1aStep(h, sr.cozyFireSafeHomes ? 1 : 0);
  h = fnv1aString(sr.frontierMode, h);
  h = fnv1aString(sr.timeFlow, h);
  h = fnv1aString(state.activeEvent?.id ?? 'none', h);
  h = fnv1aStep(h, state.lastEventEndDay);
  for (const wId of WILDLIFE_IDS) {
    h = fnv1aStep(h, Math.round((state.wildlifeTrust[wId] ?? 0) * 10));
  }
  h = fnv1aStep(h, state.wildlifeOfferings.length);
  h = fnv1aStep(h, state.discoveredRumors.length);
  h = fnv1aStep(h, state.chemistry.activeFireCount);
  h = fnv1aStep(h, state.chemistry.frozenTileCount);

  // Isolated PRNG substreams (sim, weather, ecology)
  const rngSimState = state.rngSim.getState();
  for (let i = 0; i < 4; i++) h = fnv1aStep(h, rngSimState[i]);
  const rngWeatherState = state.rngWeather.getState();
  for (let i = 0; i < 4; i++) h = fnv1aStep(h, rngWeatherState[i]);
  const rngEcologyState = state.rngEcology.getState();
  for (let i = 0; i < 4; i++) h = fnv1aStep(h, rngEcologyState[i]);

  // Dynamic Weather state
  const w = state.weather;
  h = fnv1aString(w.current, h);
  h = fnv1aString(w.target, h);
  h = fnv1aStep(h, Math.round(w.transitionProgress * 1000));
  h = fnv1aStep(h, Math.round(w.pressureHpa * 100));
  h = fnv1aStep(h, Math.round(w.humidity * 1000));
  h = fnv1aStep(h, Math.round(w.temperatureC * 100));
  h = fnv1aStep(h, Math.round(w.windAngle * 1000));
  h = fnv1aStep(h, Math.round(w.windSpeed * 1000));
  h = fnv1aStep(h, Math.round(w.rainIntensity * 1000));
  h = fnv1aStep(h, Math.round(w.frostIntensity * 1000));
  h = fnv1aStep(h, Math.round(w.cloudCover * 1000));
  h = fnv1aStep(h, Math.round(w.tideHeight * 1000));
  h = fnv1aStep(h, Math.round(w.lightningFlash * 1000));
  h = fnv1aString(w.forecastNext, h);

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
    h = fnv1aStep(h, b.layer);
    h = fnv1aStep(h, b.level);
    h = fnv1aStep(h, Math.round(b.hp * 10));
    h = fnv1aStep(h, b.ruined ? 1 : 0);
    h = fnv1aStep(h, b.crystalLensInstalled ? 1 : 0);
  }

  const villagerIds = Array.from(state.villagers.keys()).sort((a, b) => a - b);
  for (const id of villagerIds) {
    const v = state.villagers.get(id)!;
    h = fnv1aStep(h, v.id);
    h = fnv1aStep(h, v.layer);
    h = fnv1aStep(h, Math.round(v.x * 100));
    h = fnv1aStep(h, Math.round(v.y * 100));
    h = fnv1aStep(h, Math.round(v.playerFriendship));
    h = fnv1aString(v.currentAction, h);
    h = fnv1aStep(h, v.moodlets.length);
    h = fnv1aStep(h, v.memories.length);
    h = fnv1aStep(h, v.rumors.length);
  }

  const wildlifeIds = Array.from(state.wildlife.keys()).sort((a, b) => a - b);
  for (const id of wildlifeIds) {
    const wl = state.wildlife.get(id)!;
    h = fnv1aStep(h, wl.id);
    h = fnv1aString(wl.kind, h);
    h = fnv1aStep(h, wl.layer);
    h = fnv1aStep(h, Math.round(wl.x * 100));
    h = fnv1aStep(h, Math.round(wl.y * 100));
    h = fnv1aStep(h, Math.round(wl.z * 100));
    h = fnv1aString(wl.state, h);
  }

  const enemyIds = Array.from(state.enemies.keys()).sort((a, b) => a - b);
  for (const id of enemyIds) {
    const e = state.enemies.get(id)!;
    h = fnv1aStep(h, e.id);
    h = fnv1aStep(h, Math.round(e.x * 100));
    h = fnv1aStep(h, Math.round(e.y * 100));
    h = fnv1aStep(h, Math.round(e.hp * 10));
  }

  // Cave Portals & Flora Blooms
  for (let i = 0; i < state.world.portals.length; i++) {
    const p = state.world.portals[i];
    h = fnv1aStep(h, p.id);
    h = fnv1aStep(h, p.discovered ? 1 : 0);
  }
  h = fnv1aStep(h, state.floraBlooms.length);

  // Strided Surface Fog, Wetness, Chemistry & Cavern LightField samples
  const miasma = state.world.grid.islandMiasma;
  const sea = state.world.grid.seaFogCurr;
  const wetness = state.world.grid.wetness;
  const cavernLight = state.world.cavern.lightField;
  const chem = state.chemistry;
  const stride = Math.max(1, Math.floor(miasma.length / 256));
  for (let i = 0; i < miasma.length; i += stride) {
    h = fnv1aStep(h, Math.round(miasma[i] * 1000));
    h = fnv1aStep(h, Math.round(sea[i] * 1000));
    h = fnv1aStep(h, Math.round(wetness[i] * 1000));
    h = fnv1aStep(h, Math.round(cavernLight[i] * 1000));
    h = fnv1aStep(h, chem.fire[i]);
    h = fnv1aStep(h, chem.ice[i]);
    h = fnv1aStep(h, Math.round(chem.ash[i] * 1000));
    h = fnv1aStep(h, Math.round(chem.fertility[i] * 1000));
    h = fnv1aStep(h, Math.round(chem.aroma[i] * 1000));
  }

  return h >>> 0;
}
