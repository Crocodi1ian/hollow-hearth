import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '../src/content/index.ts';
import { SimulationEventBus } from '../src/core/events.ts';
import {
  AGENT_FLAG_BUILDING,
  AGENT_FLAG_VILLAGER,
  AGENT_FLAG_WILDLIFE,
  SpatialHashGrid,
} from '../src/core/spatialHash.ts';
import {
  DEFAULT_SANDBOX_RULES,
  EMERGENT_EVENT_IDS,
  MOODLET_IDS,
  TRAIT_AROMA_SOURCE,
  TRAIT_SCENIC,
  TRAIT_WARMTH,
  TRAIT_WIND_CHIME,
  UTILITY_ACTION_IDS,
  type EntityId,
  type TileCoord,
  type WorldLayer,
} from '../src/core/types.ts';
import { createInitialSimState } from '../src/sim/state.ts';
import { placeBuilding } from '../src/sim/systems/buildingSystem.ts';
import { creditResources } from '../src/sim/systems/economySystem.ts';
import {
  acceptPeddlerOffer,
  setActiveEventDebug,
  stepEmergentEvents1Hz,
  triggerEmergentEventDebug,
} from '../src/sim/systems/emergentEventSystem.ts';
import {
  chatVillager,
  completeFavor,
  giftVillager,
  stepRelationships1Hz,
} from '../src/sim/systems/relationshipSystem.ts';
import { computeVillagerMood, stepSchedules } from '../src/sim/systems/scheduleSystem.ts';
import {
  checkVillagerWishes,
  computeMoodletDeltaSum,
  generateVillagerWish,
  grantMoodlet,
  learnRumorFromVillager,
  MAX_EPISODIC_MEMORIES,
  propagateRumorsBetweenVillagers,
  recordVillagerMemory,
  stepSocialMemory1Hz,
  syncFavorFromWish,
} from '../src/sim/systems/socialMemorySystem.ts';
import {
  compensateUtility,
  responseBelongingUrgency,
  responseExpUrgency,
  responseLogisticUrgency,
  responseQuadraticUrgency,
  scoreUtilityActionsForVillager,
  stepUtilityAi,
} from '../src/sim/systems/utilityAiSystem.ts';
import {
  assignVillagerJob,
  spawnVillagerFromArchetype,
  stepVillagers,
} from '../src/sim/systems/villagerSystem.ts';
import type { SimState, VillagerWish } from '../src/sim/types.ts';
import {
  allocateCavernGrid,
  allocateChemistryGrid,
  allocateWorldGrid,
  CHUNK_SIZE,
  DIRTY_CAVERN,
  DIRTY_NAV,
  DIRTY_TERRAIN,
  MOVE_COST_IMPASSABLE,
  MOVE_COST_NORMAL,
  TerrainId,
  TILE_FLAG_FROZEN_ICE,
  TILE_FLAG_PATH,
  TILE_FLAG_RECLAIMED_EVER,
  type CavePortal,
  type FlowSample,
  type GeneratedObstaclePlacement,
  type GeneratedShrinePlacement,
  type IWorldState,
  type PathWaypoint,
  type WardEmitter,
  type WaterfallAnchor,
} from '../src/world/types.ts';

function createRev5TestWorld(width = 64, height = 64, seed = 'UTILITY-SOCIAL-TEST'): IWorldState {
  const grid = allocateWorldGrid(width, height);
  const cavern = allocateCavernGrid(width, height);
  const chemistry = allocateChemistryGrid(width, height);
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
        grid.elevation[idx] = -2.0;
        grid.moveCost[idx] = MOVE_COST_IMPASSABLE;
        grid.islandMiasma[idx] = 1;
      } else if (borderDist === 4) {
        grid.terrainId[idx] = TerrainId.SHALLOW_WATER;
        grid.biomeIndex[idx] = 0;
        grid.elevation[idx] = -0.3;
        grid.moveCost[idx] = MOVE_COST_IMPASSABLE;
        grid.islandMiasma[idx] = 1;
      } else {
        totalLandTiles++;
        const distFromCenter = Math.hypot(tx - cx, ty - cy);
        const isCoast = borderDist <= 6;
        // East side is Cinder Orchard (biome 5), center is Whispering Pine Woods (biome 1)
        const isOrchard = !isCoast && tx > cx + 4;
        grid.terrainId[idx] = isCoast
          ? TerrainId.SHOALS_BEACH
          : isOrchard
            ? TerrainId.ORCHARD_FLOOR
            : TerrainId.PINE_MOSS;
        grid.biomeIndex[idx] = isCoast ? 7 : isOrchard ? 5 : 1;
        grid.elevation[idx] = isCoast ? 0.5 : 2.2;
        grid.moisture[idx] = 0.45;
        grid.wetness[idx] = 0.2;
        grid.coastalDist[idx] = Math.min(255, borderDist - 4);
        grid.moveCost[idx] = MOVE_COST_NORMAL;
        if (distFromCenter <= 16) {
          grid.islandMiasma[idx] = 0;
          grid.wardStrength[idx] = 1;
          grid.tileFlags[idx] |= TILE_FLAG_RECLAIMED_EVER;
          reclaimedLandTiles++;
        } else {
          grid.islandMiasma[idx] = 1;
        }
      }

      if (Math.abs(tx - cx) <= 14 && Math.abs(ty - cy) <= 14) {
        cavern.solid[idx] = 0;
        cavern.floorY[idx] = -6.0;
        cavern.ceilingY[idx] = 4.0;
        cavern.moveCost[idx] = MOVE_COST_NORMAL;
        // Thermal spring on east half of cavern, mycelium hollow on west
        cavern.biomeIndex[idx] = tx >= cx ? 3 : 2;
        cavern.lightField[idx] = 0.5;
      }
    }
  }

  // Carve a freshwater brook on the west side (tx = cx - 6, ty = cy - 4..cy + 4)
  for (let ty = cy - 4; ty <= cy + 4; ty++) {
    const idx = ty * width + (cx - 6);
    grid.terrainId[idx] = TerrainId.FRESHWATER_STREAM;
    grid.waterDepth[idx] = 0.45;
    grid.moveCost[idx] = MOVE_COST_IMPASSABLE;
  }

  const portals: CavePortal[] = [
    {
      id: 1,
      name: 'Whispering Quartz Arch',
      surfaceTx: cx - 9,
      surfaceTy: cy - 8,
      surfaceExitTx: cx - 9,
      surfaceExitTy: cy - 7,
      cavernTx: cx - 9,
      cavernTy: cy - 7,
      facingAngle: Math.PI * 0.5,
      cavernBiome: 'mycelium_hollow',
      discovered: false,
    },
  ];
  grid.cavePortalAt[(cy - 8) * width + (cx - 9)] = 1;
  cavern.portalAt[(cy - 7) * width + (cx - 9)] = 1;

  const waterfalls: WaterfallAnchor[] = [
    { tx: cx - 6, ty: cy - 4, topY: 4.5, bottomY: 2.0, dirX: 0, dirY: 1 },
  ];

  const shrines: GeneratedShrinePlacement[] = [
    { shrineId: 'hollow_hearth_stump', tx: cx + 10, ty: cy, biomeId: 'whispering_pine_woods', layer: 0 },
    { shrineId: 'old_ferry_pier', tx: cx, ty: height - 6, biomeId: 'haunted_shoals', layer: 0 },
  ];

  const initialObstacles: GeneratedObstaclePlacement[] = [
    { tx: cx + 4, ty: cy - 3, kind: 'pine_tree', hp: 2, layer: 0 },
    { tx: cx - 4, ty: cy - 4, kind: 'glowcap_cluster', hp: 1, layer: 1 },
  ];

  const starterPlots: TileCoord[] = [{ tx: cx - 2, ty: cy + 2 }];
  const reservations = new Map<number, { ownerId: EntityId; expiresAt: number }>();
  let tickClock = 0;
  let nextPathId = 1;

  const world: IWorldState = {
    config: { seed, width, height, generatorVersion: 5 },
    grid,
    cavern,
    chemistry,
    portals,
    waterfalls,
    cabinAnchor,
    porchCoord,
    initialShrines: shrines,
    initialObstacles,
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
      const idx = ty * width + tx;
      if ((chemistry.iceMask[idx] & TILE_FLAG_FROZEN_ICE) !== 0) return true;
      const t = grid.terrainId[idx];
      return (
        t >= TerrainId.SHOALS_BEACH &&
        t !== TerrainId.CLIFF_ROCK &&
        t !== TerrainId.FRESHWATER_POND &&
        t !== TerrainId.FRESHWATER_STREAM
      );
    },
    isWalkableOnLayer(tx, ty, layer) {
      if (!world.inBounds(tx, ty)) return false;
      if (layer === 1) {
        const idx = ty * width + tx;
        return cavern.solid[idx] === 0 && cavern.waterDepth[idx] < 0.25;
      }
      return world.isWalkableTerrain(tx, ty);
    },
    sampleElevation(wx, wy, layer = 0) {
      const tx = Math.max(0, Math.min(width - 1, Math.floor(wx)));
      const ty = Math.max(0, Math.min(height - 1, Math.floor(wy)));
      return layer === 1 ? cavern.floorY[ty * width + tx] : grid.elevation[ty * width + tx];
    },
    markChunkDirty(tx, ty, flags) {
      const chx = Math.floor(tx / CHUNK_SIZE);
      const chy = Math.floor(ty / CHUNK_SIZE);
      if (chx >= 0 && chy >= 0 && chx < grid.chunksX && chy < grid.chunksY) {
        grid.chunkDirty[chy * grid.chunksX + chx] |= flags;
      }
      if ((flags & DIRTY_NAV) !== 0) grid.navVersion++;
    },
    markCavernDirty(tx, ty) {
      const chx = Math.floor(tx / CHUNK_SIZE);
      const chy = Math.floor(ty / CHUNK_SIZE);
      if (chx >= 0 && chy >= 0 && chx < cavern.chunksX && chy < cavern.chunksY) {
        cavern.chunkDirty[chy * cavern.chunksX + chx] |= DIRTY_CAVERN;
      }
      cavern.cavernVersion++;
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
      world.updateMoveCostOnLayer(tx, ty, 0, cost);
    },
    updateMoveCostOnLayer(tx, ty, layer, cost) {
      if (!world.inBounds(tx, ty)) return;
      if (layer === 1) {
        cavern.moveCost[ty * width + tx] = cost;
        world.markCavernDirty(tx, ty);
      } else {
        grid.moveCost[ty * width + tx] = cost;
        world.markChunkDirty(tx, ty, DIRTY_NAV);
      }
    },
    stampWardField(_emitters: readonly WardEmitter[]) {},
    erodeIslandMiasma() {
      return { newlyCleared: 0, reclaimedPct: 35 };
    },
    stepSeaFogDiffusion() {},
    isWithinSafeHavenChain(tx, ty, r) {
      return Math.hypot(tx - cx, ty - cy) <= 16 + r;
    },
    findCoastalSpawnTiles() {
      return [];
    },
    rebuildFlowField() {},
    sampleFlowInto(_wx, _wy, out: FlowSample) {
      out.vx = 0;
      out.vy = 0;
      out.dist = 0;
    },
    sampleFlow() {
      return { vx: 0, vy: 0, dist: 0 };
    },
    requestPath(startTx, startTy, goalTx, goalTy, startLayer: WorldLayer = 0, goalLayer: WorldLayer = 0) {
      const waypoints: PathWaypoint[] = [];
      let x = startTx;
      let y = startTy;
      let guard = 0;
      while ((x !== goalTx || y !== goalTy) && guard < 128) {
        if (x < goalTx) x++;
        else if (x > goalTx) x--;
        else if (y < goalTy) y++;
        else if (y > goalTy) y--;
        waypoints.push({ tx: x, ty: y, layer: goalLayer });
        guard++;
      }
      if (startLayer !== goalLayer) {
        waypoints.unshift({ tx: goalTx, ty: goalTy, layer: goalLayer });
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
    },
  };

  return world;
}

function makeRev5Sim(): { state: SimState; bus: SimulationEventBus; hash: SpatialHashGrid } {
  const world = createRev5TestWorld();
  const state = createInitialSimState(world, DEFAULT_CONTENT, {
    seed: 'UTILITY-SOCIAL-TEST',
    mapSize: 64,
    difficulty: 'standard_hearth',
    peacefulMode: false,
    startPreset: 'lone_cabin',
  });
  // Ensure Rev 5 fields exist even if state.ts is still mid-wave in parallel
  const mut = state as unknown as Record<string, unknown>;
  if (!state.chemistry) mut.chemistry = world.chemistry;
  if (!state.sandboxRules) mut.sandboxRules = { ...DEFAULT_SANDBOX_RULES };
  if (state.activeEvent === undefined) mut.activeEvent = null;
  if (state.lastEventEndDay === undefined) mut.lastEventEndDay = -2;
  if (!state.discoveredRumors) mut.discoveredRumors = [];
  if (!state.wildlifeTrust) {
    mut.wildlifeTrust = {
      autumn_deer: 0,
      island_crow: 0,
      twilight_owl: 0,
      shore_crab: 0,
      stream_fish: 0,
      cavern_bat: 0,
      wild_fox: 0,
    };
  }
  state.paused = false;
  state.reclamationTier = 3;
  creditResources(state.wallet, {
    timber: 300,
    stone: 300,
    embers: 500,
    provisions: 50,
    witchstone: 20,
    cinder_pumpkin: 10,
    wisp_berry: 10,
    bone_turnip: 10,
    cinder_apple: 10,
    pumpkin_cider: 5,
  });
  return { state, bus: new SimulationEventBus(), hash: new SpatialHashGrid() };
}

describe('Rev 5.0 Utility AI, Social Memory, Moodlets, Rumors, Wishes & Emergent Events', () => {
  it('scores all 14 IAUS UtilityActionIds with bounded response curves, aroma lure, commitment inertia, and legacy scalar mirroring', () => {
    // Verify Dave Mark IAUS curves & geometric compensation are strictly bounded [0..1]
    expect(responseExpUrgency(0.9)).toBeLessThan(0.01);
    expect(responseExpUrgency(0.1)).toBeGreaterThan(0.7);
    expect(responseLogisticUrgency(0.8)).toBeLessThan(0.1);
    expect(responseLogisticUrgency(0.2)).toBeGreaterThan(0.85);
    expect(responseQuadraticUrgency(0.2)).toBeCloseTo(0.64, 3);
    expect(responseBelongingUrgency(0.1)).toBeGreaterThan(0.85);
    expect(compensateUtility([0.8, 0.8])).toBeGreaterThan(0.64);
    expect(compensateUtility([0.8, 0.8])).toBeLessThanOrEqual(1);

    const { state, bus, hash } = makeRev5Sim();
    const cx = Math.floor(state.world.grid.width / 2);
    const cy = Math.floor(state.world.grid.height / 2);

    const barnaby = spawnVillagerFromArchetype(
      state,
      DEFAULT_CONTENT,
      bus,
      'barnaby_oak',
      'shrine',
      cx + 2.5,
      cy + 2.5,
    )!;
    const bakeryId = placeBuilding(state, DEFAULT_CONTENT, bus, 'hearth_bakery', cx + 4, cy + 2).entityId!;
    const chimeId = placeBuilding(state, DEFAULT_CONTENT, bus, 'wind_chime_post', cx + 1, cy + 4).entityId!;

    hash.clear();
    hash.insert(bakeryId, cx + 5.5, cy + 3, AGENT_FLAG_BUILDING, 0, TRAIT_AROMA_SOURCE | TRAIT_WARMTH);
    hash.insert(chimeId, cx + 1.5, cy + 4.5, AGENT_FLAG_BUILDING, 0, TRAIT_SCENIC | TRAIT_WIND_CHIME);

    // Every one of the 14 UtilityActionIds produces a finite [0..1] score
    const scores = scoreUtilityActionsForVillager(state, DEFAULT_CONTENT, hash, barnaby);
    for (const actionId of UTILITY_ACTION_IDS) {
      expect(Number.isFinite(scores[actionId])).toBe(true);
      expect(scores[actionId]).toBeGreaterThanOrEqual(0);
      expect(scores[actionId]).toBeLessThanOrEqual(1);
    }

    // Downwind Bakery aroma + low nourishment pulls villager to eat_cider_meal
    const bIdx = state.world.tileIndex(Math.floor(barnaby.x), Math.floor(barnaby.y));
    state.chemistry.aroma[bIdx] = 0.85;
    barnaby.needs.nourishment = 25;
    barnaby.needs.warmth = 85;
    barnaby.needs.rest = 85;
    barnaby.actionCommitUntilTick = 0;

    stepUtilityAi(state, DEFAULT_CONTENT, bus, hash, 0.25, -1);
    expect(barnaby.currentAction).toBe('eat_cider_meal');
    expect(barnaby.actionLabel.length).toBeGreaterThan(5);
    expect(barnaby.actionCommitUntilTick).toBeGreaterThan(state.tick);

    // Commitment inertia prevents rapid jitter even when another non-emergency need nudges up slightly
    const committedAction = barnaby.currentAction;
    barnaby.needs.nourishment = 44;
    barnaby.needs.wonder = 42;
    state.tick += 60;
    stepUtilityAi(state, DEFAULT_CONTENT, bus, hash, 0.25, -1);
    expect(barnaby.currentAction).toBe(committedAction);

    // Warmth & legacy mirroring stays synchronized from v.needs
    expect(barnaby.warmth).toBeCloseTo(barnaby.needs.warmth, 4);
    expect(barnaby.rest).toBeCloseTo(barnaby.needs.rest, 4);
    expect(barnaby.social).toBeCloseTo(barnaby.needs.belonging, 4);
  });

  it('triggers emergency Bucket Brigade (douse_brushfire) to extinguish fire, grant hero moodlet, and record memory', () => {
    const { state, bus, hash } = makeRev5Sim();
    const cx = Math.floor(state.world.grid.width / 2);
    const cy = Math.floor(state.world.grid.height / 2);

    const barnaby = spawnVillagerFromArchetype(
      state,
      DEFAULT_CONTENT,
      bus,
      'barnaby_oak',
      'shrine',
      cx + 1.5,
      cy + 2.5,
    )!;
    const fireTx = cx + 3;
    const fireTy = cy + 2;
    const fireIdx = state.world.tileIndex(fireTx, fireTy);

    // Ignite active brushfire in ChemistryGrid
    state.chemistry.fire[fireIdx] = 200;
    state.chemistry.activeFireIndices[0] = fireIdx;
    state.chemistry.activeFireCount = 1;

    const dousedEvents: Array<{ tx: number; ty: number; by: string }> = [];
    bus.on('chemistry:fireExtinguished', (ev) => dousedEvents.push(ev));

    // Step 1: Villager immediately overrides routine & grabs water bucket!
    stepUtilityAi(state, DEFAULT_CONTENT, bus, hash, 0.1, -1);
    expect(barnaby.currentAction).toBe('douse_brushfire');
    expect(barnaby.carryingWaterBucket).toBe(true);

    // Step 2: Move next to fire & step Utility AI + Villagers -> fire is doused!
    barnaby.x = fireTx - 0.8;
    barnaby.y = fireTy + 0.5;
    stepUtilityAi(state, DEFAULT_CONTENT, bus, hash, 0.1, -1);
    stepVillagers(state, DEFAULT_CONTENT, bus, 0.1, -1, hash);

    expect(state.chemistry.fire[fireIdx]).toBe(0);
    expect(state.chemistry.activeFireCount).toBe(0);
    expect(state.chemistry.ash[fireIdx]).toBeGreaterThan(0.5);
    expect(barnaby.carryingWaterBucket).toBe(false);
    expect(barnaby.moodlets.some((m) => m.id === 'bucket_brigade_hero')).toBe(true);
    expect(barnaby.memories.some((m) => m.kind === 'fought_fire')).toBe(true);
    expect(dousedEvents.length).toBeGreaterThanOrEqual(1);
  });

  it('lets villagers joyfully skate across frozen Ice Bridges during moonlit_frost and earn Skated the Frozen Brook', () => {
    const { state, bus, hash } = makeRev5Sim();
    const cx = Math.floor(state.world.grid.width / 2);
    const cy = Math.floor(state.world.grid.height / 2);

    // Freeze the brook tiles on cx - 6
    let frozenCount = 0;
    for (let ty = cy - 4; ty <= cy + 4; ty++) {
      const idx = state.world.tileIndex(cx - 6, ty);
      state.chemistry.ice[idx] = 220;
      state.chemistry.iceMask[idx] |= TILE_FLAG_FROZEN_ICE;
      state.world.grid.moveCost[idx] = MOVE_COST_NORMAL;
      frozenCount++;
    }
    state.chemistry.frozenTileCount = frozenCount;
    state.weather.current = 'moonlit_frost';
    state.weather.frostIntensity = 0.8;
    state.clockHour = 16.5;

    const pippa = spawnVillagerFromArchetype(
      state,
      DEFAULT_CONTENT,
      bus,
      'pippa_gourd',
      'shrine',
      cx - 5.2,
      cy + 0.5,
    )!;
    pippa.jobId = null; // Off-shift so she enjoys skating
    pippa.needs.warmth = 85;
    pippa.needs.nourishment = 85;
    pippa.needs.rest = 85;
    pippa.needs.wonder = 25;
    pippa.warmth = 85;
    pippa.rest = 85;
    pippa.actionCommitUntilTick = 0;

    stepUtilityAi(state, DEFAULT_CONTENT, bus, hash, 0.25, -1);
    expect(pippa.currentAction).toBe('stroll_frozen_river');
    expect(pippa.actionLabel.toLowerCase()).toContain('frozen');

    // Step movement straight onto the frozen brook tile!
    pippa.taskTargetX = cx - 6 + 0.5;
    pippa.taskTargetY = cy + 0.5;
    pippa.activePath = [{ tx: cx - 6, ty: cy, layer: 0 }];
    pippa.pathIndex = 0;
    stepVillagers(state, DEFAULT_CONTENT, bus, 0.5, -1, hash);
    expect(pippa.x).toBeLessThan(cx - 5.2);
    expect(pippa.moodlets.some((m) => m.id === 'skated_frozen_brook')).toBe(true);
  });

  it('supports all 16 Storybook Moodlets feeding morale, automatic world moodlets, and 12-slot episodic memory rings', () => {
    const { state, bus, hash } = makeRev5Sim();
    const cx = Math.floor(state.world.grid.width / 2);
    const cy = Math.floor(state.world.grid.height / 2);

    const maren = spawnVillagerFromArchetype(
      state,
      DEFAULT_CONTENT,
      bus,
      'maren_wisp',
      'shrine',
      cx + 2.5,
      cy + 2.5,
    )!;

    // 1. All 16 MOODLET_IDS exist in content registry and can be granted/refreshed cleanly
    expect(MOODLET_IDS.length).toBe(16);
    for (const mId of MOODLET_IDS) {
      maren.moodlets = [];
      grantMoodlet(state, DEFAULT_CONTENT, bus, maren, mId);
      expect(maren.moodlets.length).toBe(1);
      expect(maren.moodlets[0].id).toBe(mId);
      // Granting again refreshes expiry without duplicating
      grantMoodlet(state, DEFAULT_CONTENT, bus, maren, mId);
      expect(maren.moodlets.length).toBe(1);
    }

    // 2. Moodlets directly influence villager morale (computeVillagerMood)
    maren.moodlets = [];
    maren.warmth = 64;
    maren.rest = 64;
    maren.social = 64;
    maren.spookedTimer = 0;
    expect(computeVillagerMood(state, maren)).toBe('cozy');

    grantMoodlet(state, DEFAULT_CONTENT, bus, maren, 'fulfilled_hearts_wish'); // +18
    grantMoodlet(state, DEFAULT_CONTENT, bus, maren, 'toasty_hearthside'); // +12
    expect(computeMoodletDeltaSum(maren)).toBe(30);
    expect(computeVillagerMood(state, maren)).toBe('radiant');

    // 3. Automatic world moodlets: Damp Cloak -> cleared by Hearth heat -> Toasty Hearthside + Cider Aroma + Singing Wind Chimes
    maren.moodlets = [];
    const idx = state.world.tileIndex(Math.floor(maren.x), Math.floor(maren.y));
    state.world.grid.wetness[idx] = 0.9;
    state.weather.rainIntensity = 0.85;
    state.chemistry.heat[idx] = 0.0;
    stepSocialMemory1Hz(state, DEFAULT_CONTENT, bus, hash);
    expect(maren.moodlets.some((m) => m.id === 'damp_cloak')).toBe(true);

    // Warm by hearth + smell cider + hear wind chimes
    placeBuilding(state, DEFAULT_CONTENT, bus, 'wind_chime_post', cx + 3, cy + 2);
    state.weather.windSpeed = 0.5;
    state.chemistry.heat[idx] = 0.6;
    state.chemistry.aroma[idx] = 0.5;
    state.chemistry.sound[idx] = 0.4;
    stepSocialMemory1Hz(state, DEFAULT_CONTENT, bus, hash);
    expect(maren.moodlets.some((m) => m.id === 'damp_cloak')).toBe(false);
    expect(maren.moodlets.some((m) => m.id === 'toasty_hearthside')).toBe(true);
    expect(maren.moodlets.some((m) => m.id === 'fresh_cider_aroma')).toBe(true);
    expect(maren.moodlets.some((m) => m.id === 'singing_wind_chimes')).toBe(true);

    // 4. Cavern thermal spring moodlet
    maren.layer = 1;
    maren.x = cx + 2.5;
    maren.y = cy + 2.5;
    stepSocialMemory1Hz(state, DEFAULT_CONTENT, bus, hash);
    expect(maren.moodlets.some((m) => m.id === 'warm_cavern_spring')).toBe(true);

    // 5. 12-Slot Episodic Memory FIFO ring cap
    maren.memories = [];
    for (let i = 0; i < 16; i++) {
      recordVillagerMemory(state, maren, {
        kind: 'discovered_spot',
        summary: `Discovery #${i}`,
        tx: cx + i,
        ty: cy,
        layer: 0,
        day: i + 1,
        valence: 10,
      });
    }
    expect(maren.memories.length).toBe(MAX_EPISODIC_MEMORIES);
    expect(maren.memories[0].summary).toBe('Discovery #4');
    expect(maren.memories[11].summary).toBe('Discovery #15');
  });

  it('discovers island rumors organically, propagates them across socializing villagers, and teaches player Minimap Rumor Pins', () => {
    const { state, bus, hash } = makeRev5Sim();
    const cx = Math.floor(state.world.grid.width / 2);
    const cy = Math.floor(state.world.grid.height / 2);

    // Maren stands near the undiscovered Cave Mouth & Waterfall
    const maren = spawnVillagerFromArchetype(
      state,
      DEFAULT_CONTENT,
      bus,
      'maren_wisp',
      'shrine',
      cx - 8.5,
      cy - 6.5,
    )!;
    const barnaby = spawnVillagerFromArchetype(
      state,
      DEFAULT_CONTENT,
      bus,
      'barnaby_oak',
      'shrine',
      cx - 7.5,
      cy - 6.5,
    )!;

    stepSocialMemory1Hz(state, DEFAULT_CONTENT, bus, hash);
    expect(maren.rumors.length).toBeGreaterThan(0);
    expect(maren.rumors.some((r) => r.kind === 'undiscovered_portal')).toBe(true);

    // Propagate rumor from Maren -> Barnaby along the social graph
    const sharedEvents: Array<{ fromId: number; toId: number; rumorId: string }> = [];
    bus.on('villager:rumorShared', (ev) => sharedEvents.push(ev));

    barnaby.rumors = [];
    const propagated = propagateRumorsBetweenVillagers(state, bus, maren, barnaby);
    expect(propagated).toBe(true);
    expect(barnaby.rumors.length).toBeGreaterThan(0);
    expect(barnaby.rumors[0].hops).toBe(1);
    expect(sharedEvents.some((e) => e.fromId === maren.id && e.toId === barnaby.id)).toBe(true);

    // Player learns rumor via LEARN_RUMOR command handler
    const learnRes = learnRumorFromVillager(state, bus, barnaby.id);
    expect(learnRes.ok).toBe(true);
    expect(state.discoveredRumors.length).toBe(1);
    expect(state.discoveredRumors[0].sharedWithPlayer).toBe(true);
    expect(sharedEvents.some((e) => e.fromId === barnaby.id && e.toId === 0)).toBe(true);

    // Talking (chatVillager) also teaches any unshared rumor automatically!
    const marenRumorsCountBefore = state.discoveredRumors.length;
    maren.rumors.push({
      id: 'rumor_custom_fox',
      kind: 'fox_den',
      text: 'A glowing red fox curls by the northern pines!',
      tx: cx,
      ty: cy - 8,
      layer: 0,
      originVillagerId: maren.id,
      hops: 0,
      expiresDay: state.day + 4,
      sharedWithPlayer: false,
    });
    const chatRes = chatVillager(state, DEFAULT_CONTENT, bus, maren.id);
    expect(chatRes.ok).toBe(true);
    expect(state.discoveredRumors.length).toBeGreaterThan(marenRumorsCountBefore);
    expect(state.discoveredRumors.some((r) => r.id === 'rumor_custom_fox')).toBe(true);
  });

  it('generates world-aware Villager Wishes with explicit non-empty objectiveText (fixing BUG-2) and fulfills them live', () => {
    const { state, bus } = makeRev5Sim();
    const cx = Math.floor(state.world.grid.width / 2);
    const cy = Math.floor(state.world.grid.height / 2);

    const barnaby = spawnVillagerFromArchetype(
      state,
      DEFAULT_CONTENT,
      bus,
      'barnaby_oak',
      'shrine',
      cx + 1.5,
      cy + 2.5,
    )!;

    // Generate 15 wishes and verify EVERY single one carries explicit human-readable title + objectiveText
    for (let i = 0; i < 15; i++) {
      state.tick += 10;
      const w = generateVillagerWish(state, DEFAULT_CONTENT, barnaby);
      expect(w.title.trim().length).toBeGreaterThan(3);
      expect(w.objectiveText.trim().length).toBeGreaterThan(10);
      expect(w.rewardFriendship).toBe(30);
    }

    // Test landmark wish fulfillment (place Carved Bench within 6 tiles of the waterfall)
    const wf = state.world.waterfalls[0];
    const waterfallWish: VillagerWish = {
      id: 'wish_test_wf_bench',
      kind: 'place_near_landmark',
      title: 'Waterfall Overlook',
      objectiveText: 'Place 1 Carved Bench within 6 tiles of the roaring waterfall',
      targetId: 'autumn_bench',
      targetTx: wf.tx,
      targetTy: wf.ty,
      targetRadius: 6,
      requiredCount: 1,
      progress: 0,
      rewardEmbers: 26,
      rewardFriendship: 30,
    };
    barnaby.activeWish = waterfallWish;
    barnaby.activeFavor = syncFavorFromWish(waterfallWish);

    checkVillagerWishes(state, DEFAULT_CONTENT, bus);
    expect(barnaby.activeWish.progress).toBe(0);

    // Place Carved Bench 3 tiles from waterfall!
    const benchRes = placeBuilding(state, DEFAULT_CONTENT, bus, 'autumn_bench', wf.tx + 2, wf.ty + 1);
    expect(benchRes.ok).toBe(true);
    checkVillagerWishes(state, DEFAULT_CONTENT, bus);
    expect(barnaby.activeWish.progress).toBe(1);
    expect(barnaby.activeFavor!.progress).toBe(1);

    // Claim via COMPLETE_FAVOR -> awards embers, grants Fulfilled Heart's Wish moodlet & wishFulfilled event!
    const fulfilled: string[] = [];
    bus.on('villager:wishFulfilled', (ev) => fulfilled.push(ev.wishId));
    const embersBefore = state.wallet.embers;
    const claimRes = completeFavor(state, DEFAULT_CONTENT, bus, barnaby.id);
    expect(claimRes.ok).toBe(true);
    expect(barnaby.activeWish).toBeNull();
    expect(barnaby.activeFavor).toBeNull();
    expect(state.wallet.embers).toBe(embersBefore + 26);
    expect(fulfilled).toContain('wish_test_wf_bench');
    expect(barnaby.moodlets.some((m) => m.id === 'fulfilled_hearts_wish')).toBe(true);
    expect(barnaby.memories.some((m) => m.kind === 'wish_granted')).toBe(true);

    // Test gift wish completion via giftVillager
    const giftWish: VillagerWish = {
      id: 'wish_test_gift',
      kind: 'gift_item',
      title: 'Craving Cider',
      objectiveText: 'Gift Barnaby Bough 1 Pumpkin Spice Cider',
      targetId: 'pumpkin_cider',
      requiredCount: 1,
      progress: 0,
      rewardEmbers: 22,
      rewardFriendship: 30,
    };
    barnaby.activeWish = giftWish;
    barnaby.activeFavor = syncFavorFromWish(giftWish);
    expect(giftVillager(state, DEFAULT_CONTENT, bus, barnaby.id, 'pumpkin_cider').ok).toBe(true);
    expect(barnaby.activeWish.progress).toBe(1);
  });

  it('triggers all 6 Spontaneous Emergent Town Events from live world state, enforces cooldown, executes Peddler trades, and supports debug triggers', () => {
    const { state, bus } = makeRev5Sim();
    const cx = Math.floor(state.world.grid.width / 2);
    const cy = Math.floor(state.world.grid.height / 2);

    const barnaby = spawnVillagerFromArchetype(state, DEFAULT_CONTENT, bus, 'barnaby_oak', 'shrine', cx + 1, cy + 2)!;
    const pippa = spawnVillagerFromArchetype(state, DEFAULT_CONTENT, bus, 'pippa_gourd', 'shrine', cx + 2, cy + 2)!;
    barnaby.mood = 'radiant';
    pippa.mood = 'cozy';

    const started: string[] = [];
    const ended: string[] = [];
    bus.on('event:started', (ev) => started.push(ev.eventId));
    bus.on('event:ended', (ev) => ended.push(ev.eventId));

    const resetForNextTrigger = (): void => {
      state.activeEvent = null;
      state.lastEventEndDay = -10;
    };

    // 1. bonfire_music_night (clear dusk + hearth_bonfire + good morale)
    resetForNextTrigger();
    placeBuilding(state, DEFAULT_CONTENT, bus, 'hearth_bonfire', cx + 3, cy + 2);
    state.phase = 'dusk';
    state.clockHour = 18.0;
    state.weather.current = 'golden_autumn';
    stepEmergentEvents1Hz(state, DEFAULT_CONTENT, bus);
    expect(state.activeEvent?.id).toBe('bonfire_music_night');

    // Verify natural expiry & cooldown prevents immediate re-trigger
    state.tick = state.activeEvent!.endsTick + 1;
    stepEmergentEvents1Hz(state, DEFAULT_CONTENT, bus);
    expect(state.activeEvent).toBeNull();
    expect(ended).toContain('bonfire_music_night');

    stepEmergentEvents1Hz(state, DEFAULT_CONTENT, bus);
    expect(state.activeEvent).toBeNull(); // Cooldown active!

    // 2. storm_hearth_huddle (thunderstorm + warm cabin/bakery + >= 2 villagers)
    resetForNextTrigger();
    state.phase = 'day';
    state.clockHour = 13.0;
    state.weather.current = 'thunderstorm';
    state.cabinWarmth = 80;
    stepEmergentEvents1Hz(state, DEFAULT_CONTENT, bus);
    expect(state.activeEvent?.id).toBe('storm_hearth_huddle');

    // 3. dawn_mushroom_forage (morning after rain bloom + >= 2 villagers)
    resetForNextTrigger();
    state.phase = 'day';
    state.clockHour = 8.0;
    state.weather.current = 'golden_autumn';
    state.floraBlooms = [
      { tx: cx + 2, ty: cy + 3, layer: 0, kind: 'wildflower', spawnedTick: 1 },
      { tx: cx + 3, ty: cy + 3, layer: 0, kind: 'wildflower', spawnedTick: 2 },
      { tx: cx + 4, ty: cy + 3, layer: 0, kind: 'wildflower', spawnedTick: 3 },
    ];
    stepEmergentEvents1Hz(state, DEFAULT_CONTENT, bus);
    expect(state.activeEvent?.id).toBe('dawn_mushroom_forage');

    // 4. frozen_river_lantern_walk (moonlit_frost + frozenTileCount >= 6 + dusk)
    resetForNextTrigger();
    state.phase = 'dusk';
    state.clockHour = 18.0;
    state.weather.current = 'moonlit_frost';
    for (let ty = cy - 3; ty <= cy + 3; ty++) {
      state.chemistry.iceMask[state.world.tileIndex(cx - 6, ty)] |= TILE_FLAG_FROZEN_ICE;
    }
    state.chemistry.frozenTileCount = 7;
    stepEmergentEvents1Hz(state, DEFAULT_CONTENT, bus);
    expect(state.activeEvent?.id).toBe('frozen_river_lantern_walk');

    // 5. firefly_migration (warm clear/misty dusk + ponds/birdhouses/lanterns, without bonfire taking precedence)
    resetForNextTrigger();
    for (const [id, b] of Array.from(state.buildings.entries())) {
      if (b.defId === 'hearth_bonfire') state.buildings.delete(id);
    }
    placeBuilding(state, DEFAULT_CONTENT, bus, 'autumn_birdhouse', cx + 3, cy - 2);
    placeBuilding(state, DEFAULT_CONTENT, bus, 'wishing_lantern_arch', cx + 4, cy - 4);
    state.phase = 'dusk';
    state.clockHour = 18.0;
    state.weather.current = 'coastal_mist';
    state.weather.temperatureC = 14;
    stepEmergentEvents1Hz(state, DEFAULT_CONTENT, bus);
    expect(state.activeEvent?.id).toBe('firefly_migration');

    // 6. wandering_peddler (day >= 3, daytime, ferry restored, clear/misty coast -> 3 curated PeddlerOffers!)
    resetForNextTrigger();
    state.day = 3;
    state.phase = 'day';
    state.clockHour = 11.0;
    state.weather.current = 'golden_autumn';
    state.floraBlooms = [];
    state.ferryPierRestored = true;
    stepEmergentEvents1Hz(state, DEFAULT_CONTENT, bus);
    expect(state.activeEvent?.id).toBe('wandering_peddler');
    expect(state.activeEvent?.peddlerOffers?.length).toBe(3);

    // Execute a Peddler Offer trade cleanly and reject duplicate purchase / invalid index
    const offer0 = state.activeEvent!.peddlerOffers![0];
    const giveBefore = state.wallet[offer0.giveResource];
    const recBefore = state.wallet[offer0.receiveResource];
    expect(acceptPeddlerOffer(state, DEFAULT_CONTENT, bus, 0).ok).toBe(true);
    expect(state.wallet[offer0.giveResource]).toBe(giveBefore - offer0.giveAmount);
    expect(state.wallet[offer0.receiveResource]).toBe(recBefore + offer0.receiveAmount);
    expect(acceptPeddlerOffer(state, DEFAULT_CONTENT, bus, 0).reason).toBe('already_done_today');
    expect(acceptPeddlerOffer(state, DEFAULT_CONTENT, bus, 99).reason).toBe('invalid_offer');

    // Verify debug triggers work for all 6 EmergentEventIds & clear cleanly
    for (const evId of EMERGENT_EVENT_IDS) {
      expect(triggerEmergentEventDebug(state, evId, bus, DEFAULT_CONTENT).ok).toBe(true);
      expect(state.activeEvent?.id).toBe(evId);
    }
    expect(setActiveEventDebug(state, DEFAULT_CONTENT, bus, null).ok).toBe(true);
    expect(state.activeEvent).toBeNull();
    expect(started.length).toBeGreaterThanOrEqual(6);
  });

  it('integrates relationship social bond multipliers during Bonfire Music Night & storm shelters without breaking Rev 4 systems', () => {
    const { state, bus, hash } = makeRev5Sim();
    const cx = Math.floor(state.world.grid.width / 2);
    const cy = Math.floor(state.world.grid.height / 2);

    const a = spawnVillagerFromArchetype(state, DEFAULT_CONTENT, bus, 'barnaby_oak', 'shrine', cx + 3, cy + 3)!;
    const b = spawnVillagerFromArchetype(state, DEFAULT_CONTENT, bus, 'pippa_gourd', 'shrine', cx + 4, cy + 3)!;
    const watchpost = placeBuilding(state, DEFAULT_CONTENT, bus, 'watchpost', cx - 3, cy - 4).entityId!;
    const corvus = spawnVillagerFromArchetype(state, DEFAULT_CONTENT, bus, 'corvus_watch', 'ferry', cx - 3, cy - 3)!;
    assignVillagerJob(state, DEFAULT_CONTENT, bus, corvus.id, 'night_watch', watchpost);

    placeBuilding(state, DEFAULT_CONTENT, bus, 'hearth_bonfire', cx + 3, cy + 2);
    triggerEmergentEventDebug(state, 'bonfire_music_night', bus, DEFAULT_CONTENT);

    a.speechTimer = 0;
    b.speechTimer = 0;
    hash.clear();
    hash.insert(a.id, a.x, a.y, AGENT_FLAG_VILLAGER, 0);
    hash.insert(b.id, b.x, b.y, AGENT_FLAG_VILLAGER, 0);

    stepRelationships1Hz(state, DEFAULT_CONTENT, bus, hash);
    expect(a.bonds[b.id]).toBeGreaterThanOrEqual(8); // Boosted by bonfire + Bonfire Music Night 2x!
    expect(a.moodlets.some((m) => m.id === 'cozy_neighbor_chat')).toBe(true);

    // Night Watch stays on patrol during night while civilians rest at home
    state.phase = 'night';
    state.clockHour = 21.0;
    stepSchedules(state, DEFAULT_CONTENT, bus);
    stepUtilityAi(state, DEFAULT_CONTENT, bus, hash, 0.25, -1);
    expect(corvus.currentAction).toBe('patrol_watch');
  });

  it('covers storm CavePortal shelter, scenic wonder, bonfire warmth, moodlet expiry/8-slot cap, positive memory social bonus, terraform pond wish, and deterministic seeded replay', () => {
    const runScenario = (): { action: string; moodletCount: number; wishDone: boolean; socialScore: number } => {
      const { state, bus, hash } = makeRev5Sim();
      const cx = Math.floor(state.world.grid.width / 2);
      const cy = Math.floor(state.world.grid.height / 2);

      const portal = state.world.portals[0];
      portal.discovered = true;
      state.discoveredPortalsCount = 1;

      const v1 = spawnVillagerFromArchetype(
        state,
        DEFAULT_CONTENT,
        bus,
        'maren_wisp',
        'shrine',
        portal.surfaceExitTx + 0.5,
        portal.surfaceExitTy + 0.5,
      )!;
      const v2 = spawnVillagerFromArchetype(
        state,
        DEFAULT_CONTENT,
        bus,
        'barnaby_oak',
        'shrine',
        portal.surfaceExitTx + 2.0,
        portal.surfaceExitTy + 0.5,
      )!;

      // 1. Utility AI Storm Shelter drives villager straight into discovered CavePortal!
      state.weather.current = 'thunderstorm';
      state.weather.rainIntensity = 1.0;
      stepUtilityAi(state, DEFAULT_CONTENT, bus, hash, 0.2, -1);
      stepVillagers(state, DEFAULT_CONTENT, bus, 0.2, -1, hash);
      expect(v1.currentAction).toBe('shelter_from_storm');
      expect(v1.layer).toBe(1);
      expect(v1.shelteredInCave).toBe(true);

      // 2. Storm clears -> villager warms by Hearth Bonfire when chilly
      state.weather.current = 'golden_autumn';
      state.weather.rainIntensity = 0;
      v1.layer = 0;
      v1.shelteredInCave = false;
      v1.x = cx + 2.5;
      v1.y = cy + 2.5;
      v1.needs.warmth = 18;
      v1.warmth = 18;
      v1.actionCommitUntilTick = 0;
      const bonfireId = placeBuilding(state, DEFAULT_CONTENT, bus, 'hearth_bonfire', cx + 3, cy + 2).entityId!;
      hash.clear();
      hash.insert(bonfireId, cx + 4, cy + 3, AGENT_FLAG_BUILDING, 0, TRAIT_WARMTH | TRAIT_AROMA_SOURCE);
      stepUtilityAi(state, DEFAULT_CONTENT, bus, hash, 0.2, -1);
      expect(v1.currentAction).toBe('warm_by_hearth');

      // 3. Positive episodic memory boosts socialize_neighbor score vs baseline
      v1.needs.warmth = 88;
      v1.needs.nourishment = 88;
      v1.needs.rest = 88;
      v1.needs.belonging = 55;
      v1.warmth = 88;
      v1.rest = 88;
      v1.social = 55;
      v2.layer = 0;
      v2.indoors = false;
      v2.shelteredInCave = false;
      v2.x = v1.x + 2;
      v2.y = v1.y;
      hash.clear();
      hash.insert(v1.id, v1.x, v1.y, AGENT_FLAG_VILLAGER, 0);
      hash.insert(v2.id, v2.x, v2.y, AGENT_FLAG_VILLAGER, 0);
      const beforeMem = scoreUtilityActionsForVillager(state, DEFAULT_CONTENT, hash, v1).socialize_neighbor;
      recordVillagerMemory(state, v1, {
        kind: 'fought_fire',
        partnerId: v2.id,
        summary: 'Fought brushfire together',
        tx: cx,
        ty: cy,
        layer: 0,
        day: 1,
        valence: 16,
      });
      const afterMem = scoreUtilityActionsForVillager(state, DEFAULT_CONTENT, hash, v1).socialize_neighbor;
      expect(afterMem).toBeGreaterThan(beforeMem);

      // 4. Moodlet 8-slot cap & automatic expiry
      v1.moodlets = [];
      for (let i = 0; i < 10; i++) {
        grantMoodlet(state, DEFAULT_CONTENT, bus, v1, MOODLET_IDS[i]);
      }
      expect(v1.moodlets.length).toBe(8);
      state.tick += 600 * 60; // Advance past all durations
      stepSocialMemory1Hz(state, DEFAULT_CONTENT, bus, hash);
      const expired = v1.moodlets.filter((m) => m.id === 'watched_deer_waterfall');
      expect(expired.length).toBe(0);

      // 5. Wild fox proximity grants befriended_wild_fox moodlet via SpatialHashGrid
      const foxId = state.nextEntityId++;
      state.wildlife.set(foxId, {
        id: foxId,
        kind: 'wild_fox',
        herdId: 1,
        layer: 0,
        x: v1.x + 1,
        y: v1.y,
        z: 0,
        prevX: v1.x + 1,
        prevY: v1.y,
        prevZ: 0,
        vx: 0,
        vy: 0,
        state: 'curled',
        stateTimer: 5,
        homeX: v1.x + 1,
        homeY: v1.y,
        tameLevel: 2,
        curledByFire: true,
      });
      hash.insert(foxId, v1.x + 1, v1.y, AGENT_FLAG_WILDLIFE, 0);
      stepSocialMemory1Hz(state, DEFAULT_CONTENT, bus, hash);
      expect(v1.moodlets.some((m) => m.id === 'befriended_wild_fox')).toBe(true);

      // 6. Terraform pond wish completion check
      const pondWish: VillagerWish = {
        id: 'wish_sculpt_pond_test',
        kind: 'terraform_landscape',
        title: 'Cozy Glade Pond',
        objectiveText: 'Sculpt a pond or stream within 7 tiles of the Cabin glade',
        targetId: 'sculpt_water',
        targetTx: cx + 6,
        targetTy: cy + 6,
        targetRadius: 7,
        requiredCount: 1,
        progress: 0,
        rewardEmbers: 28,
        rewardFriendship: 30,
      };
      v1.activeWish = pondWish;
      v1.activeFavor = syncFavorFromWish(pondWish);
      checkVillagerWishes(state, DEFAULT_CONTENT, bus);
      expect(v1.activeWish.progress).toBe(0);

      // Sculpt freshwater pond tile within radius!
      const pIdx = state.world.tileIndex(cx + 7, cy + 6);
      state.world.grid.terrainId[pIdx] = TerrainId.FRESHWATER_POND;
      state.world.grid.waterDepth[pIdx] = 0.5;
      checkVillagerWishes(state, DEFAULT_CONTENT, bus);
      expect(v1.activeWish.progress).toBe(1);

      return {
        action: v1.currentAction,
        moodletCount: v1.moodlets.length,
        wishDone: v1.activeWish.progress === 1,
        socialScore: afterMem,
      };
    };

    const r1 = runScenario();
    const r2 = runScenario();
    expect(r1).toEqual(r2);
    expect(r1.wishDone).toBe(true);
  });
});
