import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '../src/content/index.ts';
import type {
  BuildingId,
  CommandResult,
  EnemyId,
  EntityId,
  JobId,
  TileCoord,
  VillagerArchetypeId,
  WorldLayer,
} from '../src/core/types.ts';
import { SimulationEngine } from '../src/sim/engine.ts';
import { createInitialSimState } from '../src/sim/state.ts';
import {
  castHearthSpark,
  collectDropsNear,
  stepCombat,
} from '../src/sim/systems/combatSystem.ts';
import { collectWardEmitters, stepFog } from '../src/sim/systems/fogSystem.ts';
import { computeMoonModifierForDay } from '../src/sim/systems/timeSystem.ts';
import {
  buildWaveForecast,
  resolveEffectiveMoonModifier,
  spawnEnemyEntity,
  startNightWave,
} from '../src/sim/systems/waveSystem.ts';
import type {
  BuildingEntity,
  DawnSummary,
  PhaseTransitionSignal,
  SimState,
  SimSystemBundle,
  VillagerEntity,
} from '../src/sim/types.ts';
import {
  allocateCavernGrid,
  allocateChemistryGrid,
  allocateWorldGrid,
  CHUNK_SIZE,
  DIRTY_CAVERN,
  DIRTY_NAV,
  DIRTY_TERRAIN,
  MOVE_COST_BUILDING_BREACH,
  MOVE_COST_IMPASSABLE,
  MOVE_COST_NORMAL,
  MOVE_COST_ROUGH,
  MOVE_COST_WALL_BREACH,
  TerrainId,
  TILE_FLAG_PATH,
  TILE_FLAG_RECLAIMED_EVER,
  type FlowSample,
  type GeneratedShrinePlacement,
  type IWorldState,
  type PathWaypoint,
  type WardEmitter,
} from '../src/world/types.ts';

interface CadenceSpy {
  stepTimeCalls: number;
  stepCombatCalls: number;
  stepPetsCalls: number;
  stepAutoRepairCalls: number;
  stepVillagersCalls: number;
  villagerSlotsSeen: number[];
  stepFogCalls: number;
  stepFogTicks: number[];
  stepSchedulesCalls: number;
  stepEconomyCalls: number;
  stepRelationshipsCalls: number;
  stepProgressionCalls: number;
  stepOnboardingCalls: number;
  flowRebuildCalls: number;
  resolveDawnCalls: Array<{ survived: boolean; nightNumber: number }>;
  onDayStartCalls: number;
}

function createFlatTestWorldV4(width = 64, height = 64, seed = 'COMBAT-TEST'): IWorldState {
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
        grid.coastalDist[idx] = 0;
        grid.moveCost[idx] = MOVE_COST_IMPASSABLE;
        grid.islandMiasma[idx] = 1;
      } else if (borderDist === 4) {
        grid.terrainId[idx] = TerrainId.SHALLOW_WATER;
        grid.biomeIndex[idx] = 0;
        grid.elevation[idx] = -0.3;
        grid.coastalDist[idx] = 0;
        grid.moveCost[idx] = MOVE_COST_IMPASSABLE;
        grid.islandMiasma[idx] = 1;
      } else {
        totalLandTiles++;
        const distFromCenter = Math.hypot(tx - cx, ty - cy);
        const isCoast = borderDist <= 6;
        grid.terrainId[idx] = isCoast ? TerrainId.SHOALS_BEACH : TerrainId.PINE_MOSS;
        grid.biomeIndex[idx] = isCoast ? 7 : 1;
        grid.elevation[idx] = isCoast ? 0.5 : 2.2;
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
      if (Math.abs(tx - cx) <= 14 && Math.abs(ty - cy) <= 14) {
        cavern.solid[idx] = 0;
        cavern.moveCost[idx] = MOVE_COST_NORMAL;
        cavern.biomeIndex[idx] = 1;
      }
    }
  }

  const shrines: GeneratedShrinePlacement[] = [
    { shrineId: 'hollow_hearth_stump', tx: cx + 13, ty: cy, biomeId: 'whispering_pine_woods', layer: 0 },
    { shrineId: 'sun_gourd_shrine', tx: cx, ty: cy + 14, biomeId: 'pumpkin_patch_hollow', layer: 0 },
    { shrineId: 'forgotten_wishing_well', tx: cx - 14, ty: cy, biomeId: 'misty_saltmarsh', layer: 0 },
    { shrineId: 'ancient_runed_waystone', tx: cx, ty: cy - 15, biomeId: 'moonlit_graveyard', layer: 0 },
    { shrineId: 'cinder_press_arbor', tx: cx + 14, ty: cy + 12, biomeId: 'cinder_orchard', layer: 0 },
    { shrineId: 'witchstone_bell_tower', tx: cx - 14, ty: cy - 14, biomeId: 'obsidian_crags', layer: 0 },
    { shrineId: 'old_ferry_pier', tx: cx, ty: height - 6, biomeId: 'haunted_shoals', layer: 0 },
    { shrineId: 'sunken_lighthouse_cape', tx: cx, ty: 6, biomeId: 'haunted_shoals', layer: 0 },
    { shrineId: 'deepheart_sanctum', tx: cx + 8, ty: cy + 8, biomeId: 'obsidian_crags', layer: 1 },
  ];

  const starterPlots: TileCoord[] = [
    { tx: cx - 2, ty: cy + 2 },
    { tx: cx - 1, ty: cy + 2 },
  ];

  const reservations = new Map<number, { ownerId: EntityId; expiresAt: number }>();
  let tickClock = 0;
  let nextPathId = 1;

  const world: IWorldState = {
    config: { seed, width, height, generatorVersion: 4 },
    grid,
    cavern,
    chemistry,
    portals: [],
    waterfalls: [],
    cabinAnchor,
    porchCoord,
    initialShrines: shrines,
    initialObstacles: [
      { tx: cx - 5, ty: cy - 3, kind: 'pine_tree', hp: 2, layer: 0 },
      { tx: cx + 5, ty: cy - 3, kind: 'pine_tree', hp: 2, layer: 0 },
      { tx: cx - 5, ty: cy + 4, kind: 'stone_boulder', hp: 3, layer: 0 },
      { tx: cx + 5, ty: cy + 4, kind: 'bramble_patch', hp: 1, layer: 0 },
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
      return t >= TerrainId.SHOALS_BEACH && t !== TerrainId.CLIFF_ROCK && t !== TerrainId.FRESHWATER_POND;
    },
    isWalkableOnLayer(tx, ty, layer) {
      if (!world.inBounds(tx, ty)) return false;
      if (layer === 1) return cavern.solid[ty * width + tx] === 0;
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
    },
    erodeIslandMiasma(dtSeconds) {
      let newlyCleared = 0;
      let reclaimed = 0;
      for (let i = 0; i < grid.islandMiasma.length; i++) {
        const isLand = grid.terrainId[i] >= TerrainId.SHOALS_BEACH;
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
      if (newlyCleared > 0) grid.miasmaVersion++;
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
      grid.seaFogVersion++;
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
    rebuildFlowField() {},
    sampleFlowInto(wx: number, wy: number, out: FlowSample) {
      const dx = cx + 0.5 - wx;
      const dy = cy + 0.5 - wy;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.001) {
        out.vx = 0;
        out.vy = 0;
        out.dist = 0;
      } else {
        out.vx = dx / dist;
        out.vy = dy / dist;
        out.dist = dist;
      }
    },
    sampleFlow(wx, wy) {
      const out: FlowSample = { vx: 0, vy: 0, dist: 0 };
      world.sampleFlowInto(wx, wy, out);
      return out;
    },
    requestPath(startTx, startTy, goalTx, goalTy, startLayer: WorldLayer = 0) {
      const waypoints: PathWaypoint[] = [];
      let x = startTx;
      let y = startTy;
      let guard = 0;
      while ((x !== goalTx || y !== goalTy) && guard < 256) {
        if (x < goalTx) x++;
        else if (x > goalTx) x--;
        else if (y < goalTy) y++;
        else if (y > goalTy) y--;
        waypoints.push({ tx: x, ty: y, layer: startLayer });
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

function ok(entityId?: EntityId): CommandResult {
  return entityId !== undefined ? { ok: true, reason: 'ok', entityId } : { ok: true, reason: 'ok' };
}

function placeTestBuilding(
  state: SimState,
  defId: BuildingId,
  tx: number,
  ty: number,
  level = 1,
  layer: WorldLayer = 0,
): BuildingEntity {
  const def = DEFAULT_CONTENT.buildings.get(defId);
  const id = state.nextEntityId++;
  const maxHp = Math.round(def.maxHp * (level > 1 ? 1.4 : 1));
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
    cooldown: 0,
    lastAngle: 0,
    pulseTimer: 0,
    targeting: 'closest',
    assignedVillagerIds: [],
  };
  state.buildings.set(id, entity);
  const moveCost = def.walkableTrap
    ? MOVE_COST_ROUGH
    : def.isWall
      ? MOVE_COST_WALL_BREACH
      : MOVE_COST_BUILDING_BREACH;
  for (let dy = 0; dy < def.size[1]; dy++) {
    for (let dx = 0; dx < def.size[0]; dx++) {
      const idx = state.world.tileIndex(tx + dx, ty + dy);
      if (!def.isPathFlag) {
        if (layer === 1) state.world.cavern.buildingAt[idx] = id;
        else state.world.grid.buildingAt[idx] = id;
      }
      state.world.updateMoveCostOnLayer(tx + dx, ty + dy, layer, moveCost);
    }
  }
  state.wardFieldDirty = true;
  state.flowFieldDirty = true;
  state.lightsDirty = true;
  return entity;
}

function addTestVillager(
  state: SimState,
  archetypeId: VillagerArchetypeId,
  x: number,
  y: number,
  jobId: JobId | null,
  overrides: Partial<VillagerEntity> = {},
): VillagerEntity {
  const tmpl = DEFAULT_CONTENT.villagers.get(archetypeId);
  const id = state.nextEntityId++;
  const v: VillagerEntity = {
    id,
    archetypeId,
    name: tmpl.name,
    title: tmpl.title,
    visualVariant: 0,
    traits: tmpl.traits,
    preferredJob: tmpl.preferredJob,
    favoriteGift: tmpl.favoriteGift,
    layer: 0,
    x,
    y,
    prevX: x,
    prevY: y,
    facingX: 1,
    homeId: null,
    jobId,
    workplaceId: null,
    scheduleBlock: jobId === 'night_watch' ? 'night_patrol' : 'morning_shift',
    taskKind: jobId === 'night_watch' ? 'patrol' : 'idle',
    taskTargetX: x,
    taskTargetY: y,
    taskTimer: 0,
    activePath: [],
    pathIndex: 0,
    pendingPath: null,
    reservedKey: null,
    indoors: false,
    wearingCloak: false,
    shelteredInCave: false,
    warmth: 90,
    rest: 90,
    social: 80,
    mood: 'cozy',
    spookedTimer: 0,
    needs: {
      warmth: 90,
      nourishment: 85,
      rest: 90,
      belonging: 80,
      craft: 70,
      wonder: 70,
    },
    currentAction: jobId === 'night_watch' ? 'patrol_watch' : 'work_shift',
    actionLabel: jobId === 'night_watch' ? 'Patrolling watch' : 'Working shift',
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
    ...overrides,
  };
  state.villagers.set(id, v);
  return v;
}

function createMockSystemBundle(spy?: CadenceSpy): SimSystemBundle {
  return {
    stepTime(state, _content, _bus, dt): PhaseTransitionSignal {
      if (spy) spy.stepTimeCalls++;
      state.phaseElapsed += dt;
      if (state.phase === 'day') {
        state.clockHour = 6 + Math.min(11.5, (state.phaseElapsed / state.dayDurationSeconds) * 11.5);
        if (state.phaseElapsed >= state.dayDurationSeconds) {
          return 'to_dusk';
        }
      } else if (state.phase === 'dusk') {
        state.clockHour = 17.5 + Math.min(2.0, (state.phaseElapsed / state.duskDurationSeconds) * 2.0);
        if (state.phaseElapsed >= state.duskDurationSeconds) {
          return 'to_night';
        }
      }
      return 'none';
    },
    onDayStart(state) {
      if (spy) spy.onDayStartCalls++;
      state.day++;
      state.moonModifier = state.peacefulMode ? 'peaceful_autumn' : 'none';
      const cabin = state.buildings.get(state.cabinBuildingId);
      if (cabin && cabin.hp <= 0) {
        cabin.hp = Math.ceil(cabin.maxHp * 0.5);
      }
    },
    resolveDawn(state, _content, bus, survived): DawnSummary {
      if (spy) spy.resolveDawnCalls.push({ survived, nightNumber: state.day });
      if (survived) state.totalNightsSurvived++;
      const summary: DawnSummary = {
        nightNumber: state.day,
        survived,
        monstersDefeated: state.nightStats.monstersDefeated,
        embersEarned: state.nightStats.embersCollected,
        timberBonus: survived ? 4 : 0,
        stoneBonus: survived ? 2 : 0,
        cropsMatured: 0,
        buildingsRepaired: 0,
        cozinessDelta: 0,
        reclaimedPct: state.reclaimedPct,
        bossDefeated: state.nightStats.bossDefeated,
      };
      bus.emit('dawn:resolved', {
        nightNumber: summary.nightNumber,
        survived,
        repairedCount: 0,
        cropsMatured: 0,
        bossDefeated: summary.bossDefeated,
      });
      return summary;
    },
    ringDuskBell(state) {
      if (state.phase === 'dawn_summary') return { ok: false, reason: 'dawn_summary_active' };
      if (state.phase === 'night') return { ok: false, reason: 'not_day' };
      return ok();
    },
    dismissDawnSummary(state) {
      if (state.phase !== 'dawn_summary') return { ok: false, reason: 'not_day' };
      return ok();
    },
    stepWeather2Hz() {},
    setWeatherOverride() {
      return ok();
    },
    stepChemistry2Hz() {},
    stepChemistry1Hz() {},
    igniteBrushfire() {
      return false;
    },
    douseFire() {
      return ok();
    },
    terraformTile() {
      return ok();
    },
    setSandboxRules() {
      return ok();
    },
    leaveWildlifeOffering() {
      return ok();
    },
    stepWildlife10Hz() {},
    stepFlora1Hz() {},
    spookWildlifeNear() {},
    setActiveLayer() {
      return ok();
    },
    discoverCavePortal() {
      return ok();
    },
    forageCavernNode() {
      return ok();
    },
    stepCavern1Hz() {},
    computeOnboardingPointer() {
      return null;
    },
    tendTile() {
      return ok();
    },
    clearObstacle() {
      return ok();
    },
    buySeed() {
      return ok();
    },
    stepFarmingDaily() {
      return 0;
    },
    placeBuilding(state, _content, _bus, defId, tx, ty, layer = 0) {
      const b = placeTestBuilding(state, defId, tx, ty, 1, layer);
      return ok(b.id);
    },
    upgradeBuilding(state, _content, _bus, entityId) {
      const b = state.buildings.get(entityId);
      if (!b) return { ok: false, reason: 'not_found' };
      b.level++;
      return ok(b.id);
    },
    repairBuilding(state, _content, _bus, entityId) {
      const b = state.buildings.get(entityId);
      if (!b) return { ok: false, reason: 'not_found' };
      b.ruined = false;
      b.hp = b.maxHp;
      return ok(b.id);
    },
    salvageBuilding(state, _content, _bus, entityId) {
      if (!state.buildings.delete(entityId)) return { ok: false, reason: 'not_found' };
      return ok(entityId);
    },
    setTowerTargeting(state, _bus, entityId, targeting) {
      const b = state.buildings.get(entityId);
      if (!b) return { ok: false, reason: 'not_found' };
      b.targeting = targeting;
      return ok(b.id);
    },
    stepBuildingAutoRepair() {
      if (spy) spy.stepAutoRepairCalls++;
      return 0;
    },
    stepEconomy1Hz() {
      if (spy) spy.stepEconomyCalls++;
    },
    stokeHearth(state) {
      state.cabinWarmth = Math.min(state.cabinMaxWarmth, state.cabinWarmth + 20);
      return ok();
    },
    upgradeCabin() {
      return ok();
    },
    craftRecipe() {
      return ok();
    },
    useCraftedItem() {
      return ok();
    },
    stepVillagers(_state, _content, _bus, _dt, staggerSlot) {
      if (spy) {
        spy.stepVillagersCalls++;
        spy.villagerSlotsSeen.push(staggerSlot);
      }
    },
    stepUtilityAi() {},
    stepSocialMemory1Hz() {},
    grantMoodlet() {},
    learnRumorFromVillager() {
      return ok();
    },
    checkVillagerWishes() {},
    stepEmergentEvents1Hz() {},
    acceptPeddlerOffer() {
      return ok();
    },
    setActiveEventDebug() {
      return ok();
    },
    welcomeVisitor() {
      return ok();
    },
    assignVillagerJob() {
      return ok();
    },
    assignVillagerHome() {
      return ok();
    },
    stepSchedules() {
      if (spy) spy.stepSchedulesCalls++;
    },
    stepRelationships1Hz() {
      if (spy) spy.stepRelationshipsCalls++;
    },
    chatVillager() {
      return ok();
    },
    giftVillager() {
      return ok();
    },
    completeFavor() {
      return ok();
    },
    stepPets() {
      if (spy) spy.stepPetsCalls++;
    },
    petCompanion() {
      return ok();
    },
    treatCompanion() {
      return ok();
    },
    adoptPet() {
      return ok();
    },
    stepOnboarding() {
      if (spy) spy.stepOnboardingCalls++;
    },
    skipOnboarding() {
      return ok();
    },
    restartOnboarding() {
      return ok();
    },
    stepProgression1Hz() {
      if (spy) spy.stepProgressionCalls++;
    },
    cleanseShrine() {
      return ok();
    },
    useShrineBlessing() {
      return ok();
    },
    lightGrandLighthouse(state) {
      state.lighthouseLit = true;
      return ok();
    },

    // Real Combat & Fog systems under test:
    stepFog(state, content, bus, dtFog, runDiffusionTick) {
      if (spy) {
        spy.stepFogCalls++;
        spy.stepFogTicks.push(state.tick);
      }
      stepFog(state, content, bus, dtFog, runDiffusionTick);
    },
    buildWaveForecast,
    startNightWave,
    stepCombat(state, content, bus, spatialHash, dt) {
      if (spy) spy.stepCombatCalls++;
      stepCombat(state, content, bus, spatialHash, dt);
    },
    castHearthSpark,
    collectDropsNear,
  };
}

function createTestEngine(seed = 'COMBAT-TEST', spy?: CadenceSpy) {
  const world = createFlatTestWorldV4(64, 64, seed);
  if (spy) {
    const origRebuild = world.rebuildFlowField.bind(world);
    world.rebuildFlowField = (goals) => {
      spy.flowRebuildCalls++;
      origRebuild(goals);
    };
  }
  const state = createInitialSimState(world, DEFAULT_CONTENT, {
    seed,
    mapSize: 64,
    difficulty: 'standard_hearth',
    peacefulMode: false,
    startPreset: 'lone_cabin',
  });
  state.paused = false;
  const engine = new SimulationEngine(state, DEFAULT_CONTENT, createMockSystemBundle(spy));
  return { engine, state, world };
}

describe('SimulationEngine Cadences, Commands & Deterministic Replay', () => {
  it('enforces exact 60 / <=15 / 6 / 4 / 1 Hz staggered cadences and dispatches commands deterministically', () => {
    const spy: CadenceSpy = {
      stepTimeCalls: 0,
      stepCombatCalls: 0,
      stepPetsCalls: 0,
      stepAutoRepairCalls: 0,
      stepVillagersCalls: 0,
      villagerSlotsSeen: [],
      stepFogCalls: 0,
      stepFogTicks: [],
      stepSchedulesCalls: 0,
      stepEconomyCalls: 0,
      stepRelationshipsCalls: 0,
      stepProgressionCalls: 0,
      stepOnboardingCalls: 0,
      flowRebuildCalls: 0,
      resolveDawnCalls: [],
      onDayStartCalls: 0,
    };

    const { engine, state } = createTestEngine('CADENCE-CHECK', spy);

    engine.enqueue({ type: 'SELECT_SEED', cropId: 'moonbloom' }, 5);
    engine.enqueue({ type: 'SET_TIME_CONTROL', speed: 2 }, 2);
    engine.enqueue({ type: 'PLACE_BUILDING', defId: 'candle_turret', tx: 36, ty: 32 }, 2);

    engine.stepFixed(60);

    expect(state.tick).toBe(60);
    expect(state.speed).toBe(2);
    expect(state.selectedSeed).toBe('moonbloom');
    expect(engine.getState()).toBe(state);

    expect(spy.stepTimeCalls).toBe(60);
    expect(spy.stepCombatCalls).toBe(60);
    expect(spy.stepPetsCalls).toBe(60);
    expect(spy.stepAutoRepairCalls).toBe(60);
    expect(spy.stepVillagersCalls).toBe(60);

    for (let slot = 0; slot < 10; slot++) {
      expect(spy.villagerSlotsSeen.filter((s) => s === slot).length).toBe(6);
    }

    expect(spy.stepFogCalls).toBe(4);
    expect(spy.stepFogTicks).toEqual([0, 15, 30, 45]);

    expect(spy.stepSchedulesCalls).toBe(1);
    expect(spy.stepEconomyCalls).toBe(1);
    expect(spy.stepRelationshipsCalls).toBe(1);
    expect(spy.stepProgressionCalls).toBe(1);
    expect(spy.stepOnboardingCalls).toBe(1);

    expect(spy.flowRebuildCalls).toBe(2);

    const snap = engine.getSnapshot();
    const vm = engine.getUiViewModel();
    expect(snap.tick).toBe(60);
    expect(vm.selectedSeed).toBe('moonbloom');
    expect(vm.waveForecast).not.toBeNull();
    expect(engine.drainFrameEvents().length).toBeGreaterThan(0);
    expect(engine.drainFrameEvents().length).toBe(0);
  });

  it('produces bitwise-identical checksums across 5 full Day/Dusk/Night/Dawn replay cycles', () => {
    const runFiveDayReplay = (seed: string): number[] => {
      const { engine, state } = createTestEngine(seed);
      engine.dispatch({ type: 'PLACE_BUILDING', defId: 'candle_turret', tx: 36, ty: 32 });
      engine.dispatch({ type: 'PLACE_BUILDING', defId: 'candle_turret', tx: 27, ty: 32 });
      engine.dispatch({ type: 'PLACE_BUILDING', defId: 'lantern_spire', tx: 32, ty: 27 });
      engine.dispatch({ type: 'PLACE_BUILDING', defId: 'jack_o_cannon', tx: 32, ty: 36 });
      engine.dispatch({ type: 'PLACE_BUILDING', defId: 'salt_bell_ward', tx: 35, ty: 35 });

      const dailyChecksums: number[] = [];

      for (let day = 1; day <= 5; day++) {
        engine.stepFixed(30);
        expect(engine.dispatch({ type: 'RING_DUSK_BELL' }).ok).toBe(true);
        expect(state.phase).toBe('dusk');

        engine.stepFixed(120);
        expect(engine.dispatch({ type: 'RING_DUSK_BELL' }).ok).toBe(true);
        expect(state.phase).toBe('night');

        let guard = 0;
        while (state.phase === 'night' && guard < 3600) {
          if (guard % 90 === 0 && state.enemies.size > 0) {
            const firstEnemy = state.enemies.values().next().value;
            if (firstEnemy) {
              engine.dispatch({
                type: 'CAST_HEARTH_SPARK',
                wx: firstEnemy.x,
                wy: firstEnemy.y,
              });
            }
          }
          engine.stepFixed(1);
          guard++;
        }

        expect(state.phase).toBe('dawn_summary');
        expect(state.lastDawnSummary).not.toBeNull();
        dailyChecksums.push(engine.getChecksum());

        expect(engine.dispatch({ type: 'DISMISS_DAWN_SUMMARY' }).ok).toBe(true);
        expect(state.phase).toBe('day');
        expect(state.day).toBe(day + 1);
      }

      return dailyChecksums;
    };

    const runA = runFiveDayReplay('DETERMINISTIC-5-DAY');
    const runB = runFiveDayReplay('DETERMINISTIC-5-DAY');
    const runOther = runFiveDayReplay('DIFFERENT-ISLAND');

    expect(runA).toEqual(runB);
    expect(runA[4]).not.toBe(runOther[4]);
  });

  it('orchestrates Peaceful Mode and All Hallows Festival dusk straight to Sunrise without combat', () => {
    const spy: CadenceSpy = {
      stepTimeCalls: 0,
      stepCombatCalls: 0,
      stepPetsCalls: 0,
      stepAutoRepairCalls: 0,
      stepVillagersCalls: 0,
      villagerSlotsSeen: [],
      stepFogCalls: 0,
      stepFogTicks: [],
      stepSchedulesCalls: 0,
      stepEconomyCalls: 0,
      stepRelationshipsCalls: 0,
      stepProgressionCalls: 0,
      stepOnboardingCalls: 0,
      flowRebuildCalls: 0,
      resolveDawnCalls: [],
      onDayStartCalls: 0,
    };

    const { engine, state } = createTestEngine('PEACEFUL-FLOW', spy);
    engine.dispatch({ type: 'SET_PEACEFUL_MODE', enabled: true });
    expect(state.waveForecast?.totalEnemies).toBe(0);

    engine.dispatch({ type: 'RING_DUSK_BELL' });
    expect(state.phase).toBe('dusk');

    engine.dispatch({ type: 'RING_DUSK_BELL' });
    expect(state.phase).toBe('dawn_summary');
    expect(spy.resolveDawnCalls).toHaveLength(1);
    expect(spy.resolveDawnCalls[0].survived).toBe(true);
    expect(state.enemies.size).toBe(0);
  });
});

describe('Rev 4.0 Combat & P1 Performance Fixes: 8 Enemies, 4 Hz Boss Trail, Zero-Alloc Flow & Cavern Isolation', () => {
  it('supports all 8 enemy behaviors, 4 Hz Brine Herald fog trail (seaFogVersion only), zero-alloc sampleFlowInto, and unified sea_squall schedule', () => {
    const { engine, state, world } = createTestEngine('ALL-8-ENEMIES');
    state.phase = 'night';
    state.moonModifier = 'blood_moon';
    state.nightStats.elapsed = 1;
    state.waveQueue = [{ delay: 999, enemyDefId: 'fog_wisp', sectorIdx: 0, spawnTileIdx: 0 }];

    // Verify P1 unified Moon Modifier schedule (day 9 = sea_squall, day 7 = none, matching timeSystem!)
    const tempDay = state.day;
    const tempTier = state.reclamationTier;
    const tempMod = state.moonModifier;
    state.moonModifier = 'none';
    state.reclamationTier = 2;
    state.day = 9;
    expect(resolveEffectiveMoonModifier(state)).toBe(computeMoonModifierForDay(9, false, false, 2));
    expect(resolveEffectiveMoonModifier(state)).toBe('sea_squall');
    state.day = 7;
    expect(resolveEffectiveMoonModifier(state)).toBe(computeMoonModifierForDay(7, false, false, 2));
    expect(resolveEffectiveMoonModifier(state)).toBe('none');
    state.day = tempDay;
    state.reclamationTier = tempTier;
    state.moonModifier = tempMod;

    // Spy on sampleFlow vs sampleFlowInto to confirm zero-alloc steering!
    let allocFlowCalls = 0;
    let zeroAllocFlowCalls = 0;
    const origSampleFlow = world.sampleFlow.bind(world);
    const origSampleFlowInto = world.sampleFlowInto.bind(world);
    world.sampleFlow = (wx, wy) => {
      allocFlowCalls++;
      return origSampleFlow(wx, wy);
    };
    world.sampleFlowInto = (wx, wy, out) => {
      zeroAllocFlowCalls++;
      origSampleFlowInto(wx, wy, out);
    };

    // 1. Fog Wisp takes 1.4x anti-fog damage from Lantern Spire & uses zero-alloc sampleFlowInto
    const spire = placeTestBuilding(state, 'lantern_spire', 36, 32, 1);
    const wisp = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'fog_wisp', 39, 32.5);
    expect(wisp.layer).toBe(0);
    const wispInitialHp = wisp.hp;
    engine.stepFixed(20);
    expect(zeroAllocFlowCalls).toBeGreaterThan(0);
    expect(allocFlowCalls).toBe(0);
    expect(wisp.hp < wispInitialHp - 24 || !state.enemies.has(wisp.id)).toBe(true);
    state.buildings.delete(spire.id);
    state.enemies.clear();
    state.projectiles.clear();

    // 2. Bog Wraith starts stealthed & flying: Candle Turret ignores until unstealthed by Wisp Pup
    const candle = placeTestBuilding(state, 'candle_turret', 36, 32, 1);
    const wraith = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'bog_wraith', 39, 32.5);
    expect(wraith.flying).toBe(true);
    expect(wraith.stealthed).toBe(true);
    engine.stepFixed(15);
    expect(state.projectiles.size).toBe(0);

    const wispPup = state.pets.get('wisp_pup')!;
    wispPup.adopted = true;
    wispPup.x = 38.5;
    wispPup.y = 32.5;
    const wraithHpBefore = wraith.hp;
    engine.stepFixed(2);
    expect(wraith.stealthed).toBe(false);
    expect(wraith.slowFactor).toBeGreaterThanOrEqual(0.2);
    expect(state.projectiles.size).toBeGreaterThan(0);
    engine.stepFixed(15);
    expect(wraith.hp).toBeLessThan(wraithHpBefore);
    state.buildings.delete(candle.id);
    state.enemies.clear();
    state.projectiles.clear();

    // 3. Briar Stalker vs Briar Wall & Bramble Snare
    const wall = placeTestBuilding(state, 'briar_wall', 36, 32, 2);
    const snare = placeTestBuilding(state, 'bramble_snare', 37, 32, 1);
    const stalker = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'briar_stalker', 37.3, 32.5);
    const wallHpBefore = wall.hp;
    const stalkerHpBefore = stalker.hp;
    engine.stepFixed(60);
    expect(stalker.slowFactor).toBeGreaterThanOrEqual(0.45);
    expect(stalker.hp).toBeLessThan(stalkerHpBefore);
    expect(wall.hp).toBeLessThan(wallHpBefore);
    expect(snare.hp).toBe(snare.maxHp);
    state.buildings.delete(wall.id);
    state.buildings.delete(snare.id);
    state.enemies.clear();

    // 4. Cinder Imp & Saltbone Raider attack perimeter structures steadily
    const fence = placeTestBuilding(state, 'briar_wall', 36, 34, 1);
    const imp = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'cinder_imp', 37.2, 34.5);
    const raider = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'saltbone_raider', 37.5, 34.5);
    const fenceHpStart = fence.hp;
    engine.stepFixed(90);
    expect(fence.hp).toBeLessThan(fenceHpStart);
    expect(imp.id).toBeGreaterThan(0);
    expect(raider.id).toBeGreaterThan(0);
    state.buildings.delete(fence.id);
    state.enemies.clear();

    // 5. Hollow Shambler hurls ranged brine_boulder
    const targetWall = placeTestBuilding(state, 'briar_wall', 36, 30, 1);
    spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'hollow_shambler', 39.2, 30.5);
    let sawBoulder = false;
    engine.bus.on('combat:projectileImpact', (ev) => {
      if (ev.kind === 'brine_boulder') sawBoulder = true;
    });
    engine.stepFixed(120);
    expect(sawBoulder).toBe(true);
    expect(targetWall.hp).toBeLessThan(targetWall.maxHp);
    state.buildings.delete(targetWall.id);
    state.enemies.clear();
    state.projectiles.clear();

    // 6. Brine Leviathan Herald Boss: 4 Hz throttled sea-fog trail (NEVER 60 Hz, NEVER bumps miasmaVersion!), summons 2 wisps, drops 2 witchstone!
    let bossSpawnEventFired = false;
    engine.bus.on('combat:bossSpawned', (ev) => {
      if (ev.enemyDefId === 'brine_herald') bossSpawnEventFired = true;
    });

    const herald = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'brine_herald', 44.5, 32.5);
    expect(bossSpawnEventFired).toBe(true);
    const bossTileIdx = state.world.tileIndex(44, 32);
    state.world.grid.seaFogCurr[bossTileIdx] = 0;

    const miasmaVerBefore = state.world.grid.miasmaVersion;
    const seaFogVerBefore = state.world.grid.seaFogVersion;
    herald.summonTimer = 0.05;
    // Step 15 ticks (one 4 Hz fog cadence window) so 4 Hz boss trail fires cleanly
    engine.stepFixed(15);

    expect(state.world.grid.seaFogCurr[bossTileIdx]).toBeGreaterThanOrEqual(0.35);
    expect(state.world.grid.miasmaVersion).toBe(miasmaVerBefore); // NEVER bumps miasmaVersion!
    // Step 45 more ticks (total 60 ticks = 1s): seaFogVersion bumped at <= 4 Hz (max ~8 with stepFog + boss trail, never 60!)
    engine.stepFixed(45);
    expect(state.world.grid.seaFogVersion - seaFogVerBefore).toBeLessThanOrEqual(10);
    expect(state.world.grid.miasmaVersion).toBe(miasmaVerBefore);

    const summonedWisps = Array.from(state.enemies.values()).filter((e) => e.defId === 'fog_wisp');
    expect(summonedWisps.length).toBeGreaterThanOrEqual(2);

    herald.hp = 5;
    state.sparkCooldown = 0;
    expect(engine.dispatch({ type: 'CAST_HEARTH_SPARK', wx: herald.x, wy: herald.y }).ok).toBe(true);
    engine.stepFixed(90);

    expect(state.enemies.has(herald.id)).toBe(false);
    expect(state.nightStats.bossDefeated).toBe(true);

    const drops = Array.from(state.drops.values());
    const dropWitchstone = drops.reduce((sum, d) => sum + d.witchstone, 0);
    if (dropWitchstone > 0) {
      const bossDrop = drops.find((d) => d.witchstone === 2)!;
      expect(bossDrop.embers).toBeGreaterThanOrEqual(75);
      expect(
        engine.dispatch({ type: 'COLLECT_DROPS', wx: bossDrop.x, wy: bossDrop.y, radius: 3 }).ok,
      ).toBe(true);
    }
    expect(state.wallet.witchstone).toBeGreaterThanOrEqual(2);
  });

  it('keeps subterranean cavern buildings and villagers 100% isolated from surface enemies at the same (x, y)', () => {
    const { engine, state } = createTestEngine('CAVERN-SANCTUARY');
    state.phase = 'night';
    state.nightStats.elapsed = 1;
    state.waveQueue = [{ delay: 999, enemyDefId: 'fog_wisp', sectorIdx: 0, spawnTileIdx: 0 }];

    const caveLantern = placeTestBuilding(state, 'cavern_lantern', 40, 32, 1, 1);
    const caveMiner = addTestVillager(state, 'petra_slate', 40.5, 32.5, 'stone_mason', {
      layer: 1,
      shelteredInCave: true,
    });
    const raider = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'saltbone_raider', 40.5, 32.5);
    raider.attackCooldown = 0;

    engine.stepFixed(30);

    // Cavern structure & subterranean villager are untouched by surface raiders!
    expect(caveLantern.hp).toBe(caveLantern.maxHp);
    expect(caveLantern.ruined).toBe(false);
    expect(caveMiner.spookedTimer).toBe(0);
    expect(caveMiner.mood).not.toBe('spooked');
  });

  it('Dread Lantern dims nearby Hearth Beacons by -2 radius and Salt-Bell Ward strips shroud, knocks back, and repels Sea-Fog', () => {
    const { engine, state } = createTestEngine('SALT-BELL-DREAD');
    state.phase = 'night';
    state.nightStats.elapsed = 1;
    state.waveQueue = [{ delay: 999, enemyDefId: 'fog_wisp', sectorIdx: 0, spawnTileIdx: 0 }];

    const beacon = placeTestBuilding(state, 'hearth_beacon', 40, 32, 1);
    const bell = placeTestBuilding(state, 'salt_bell_ward', 41, 32, 1);

    const emittersClean = collectWardEmitters(state, DEFAULT_CONTENT);
    const beaconClean = emittersClean.find((em) => em.x === beacon.tx + 0.5 && em.y === beacon.ty + 0.5)!;
    expect(beaconClean.radius).toBe(8);

    const dread = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'dread_lantern', 42.5, 32.5);
    const wraith = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'bog_wraith', 42.8, 32.5);
    expect(wraith.stealthed).toBe(true);

    const fogTileIdx = state.world.tileIndex(42, 32);
    state.world.grid.seaFogCurr[fogTileIdx] = 0.85;

    const emittersShrouded = collectWardEmitters(state, DEFAULT_CONTENT);
    const beaconShrouded = emittersShrouded.find(
      (em) => em.x === beacon.tx + 0.5 && em.y === beacon.ty + 0.5 && em.power > 0,
    )!;
    expect(beaconShrouded.radius).toBe(6);
    expect(emittersShrouded.some((em) => em.power < 0)).toBe(true);

    bell.cooldown = 0;
    const dreadXBefore = dread.x;
    let sawBellPulse = false;
    engine.bus.on('combat:saltBellPulse', () => {
      sawBellPulse = true;
    });

    engine.stepFixed(2);

    expect(sawBellPulse).toBe(true);
    expect(dread.stunTimer).toBeGreaterThan(1.5);
    expect(dread.x).toBeGreaterThan(dreadXBefore + 0.5);
    expect(wraith.stealthed).toBe(false);
    expect(state.world.grid.seaFogCurr[fogTileIdx]).toBeLessThan(0.5);

    const emittersRecovered = collectWardEmitters(state, DEFAULT_CONTENT);
    const beaconRecovered = emittersRecovered.find(
      (em) => em.x === beacon.tx + 0.5 && em.y === beacon.ty + 0.5 && em.power > 0,
    )!;
    expect(beaconRecovered.radius).toBe(8);
    expect(emittersRecovered.some((em) => em.power < 0)).toBe(false);
  });

  it('Night Watch tower-manning boosts fire rate +35%, applies lantern slow, and respects targeting modes', () => {
    const { engine, state } = createTestEngine('NIGHT-WATCH-TOWERS');
    state.phase = 'night';
    state.cabinWarmth = 50;
    state.nightStats.elapsed = 1;
    state.waveQueue = [{ delay: 999, enemyDefId: 'fog_wisp', sectorIdx: 0, spawnTileIdx: 0 }];

    const unmannedTower = placeTestBuilding(state, 'candle_turret', 26, 32, 1);
    const mannedTower = placeTestBuilding(state, 'candle_turret', 38, 32, 1);
    addTestVillager(state, 'corvus_watch', 38.5, 33.2, 'night_watch', { perkUnlocked: true });

    spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'saltbone_raider', 24, 32.5);
    const mannedTarget = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'saltbone_raider', 40.5, 32.5);

    engine.stepFixed(2);

    expect(unmannedTower.cooldown).toBeGreaterThan(0.65);
    expect(mannedTower.cooldown).toBeLessThan(0.56);
    expect(unmannedTower.cooldown / mannedTower.cooldown).toBeCloseTo(1.35, 1);
    expect(mannedTarget.slowFactor).toBeGreaterThanOrEqual(0.25);

    state.enemies.clear();
    state.projectiles.clear();
    const t = placeTestBuilding(state, 'lantern_spire', 32, 24, 1);
    const weakFast = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'briar_stalker', 32.5, 21.5);
    const strongTank = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'saltbone_raider', 34.5, 22.5);
    const dreadFog = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'dread_lantern', 35.0, 24.5);

    engine.dispatch({ type: 'SET_TOWER_TARGETING', entityId: t.id, targeting: 'strongest' });
    t.cooldown = 0;
    engine.stepFixed(1);
    expect(Array.from(state.projectiles.values())[0]?.targetId).toBe(strongTank.id);

    state.projectiles.clear();
    engine.dispatch({ type: 'SET_TOWER_TARGETING', entityId: t.id, targeting: 'fastest' });
    t.cooldown = 0;
    engine.stepFixed(1);
    expect(Array.from(state.projectiles.values())[0]?.targetId).toBe(weakFast.id);

    state.projectiles.clear();
    engine.dispatch({ type: 'SET_TOWER_TARGETING', entityId: t.id, targeting: 'fogborn' });
    t.cooldown = 0;
    engine.stepFixed(1);
    expect(Array.from(state.projectiles.values())[0]?.targetId).toBe(dreadFog.id);
  });

  it('enforces Zero-Death Villager spooked retreat, 5-Heart Hearthkin immunity, and BatteredRuin preservation', () => {
    const spy: CadenceSpy = {
      stepTimeCalls: 0,
      stepCombatCalls: 0,
      stepPetsCalls: 0,
      stepAutoRepairCalls: 0,
      stepVillagersCalls: 0,
      villagerSlotsSeen: [],
      stepFogCalls: 0,
      stepFogTicks: [],
      stepSchedulesCalls: 0,
      stepEconomyCalls: 0,
      stepRelationshipsCalls: 0,
      stepProgressionCalls: 0,
      stepOnboardingCalls: 0,
      flowRebuildCalls: 0,
      resolveDawnCalls: [],
      onDayStartCalls: 0,
    };
    const { engine, state } = createTestEngine('ZERO-DEATH-COZY', spy);
    state.phase = 'night';
    state.nightStats.elapsed = 1;
    state.waveQueue = [{ delay: 999, enemyDefId: 'fog_wisp', sectorIdx: 0, spawnTileIdx: 0 }];

    const turret = placeTestBuilding(state, 'candle_turret', 38, 32, 2);
    turret.hp = 5;
    turret.cooldown = 99;
    const tileIdx = state.world.tileIndex(38, 32);

    const civilian = addTestVillager(state, 'pippa_gourd', 39.2, 32.5, 'pumpkin_farmer', {
      playerFriendship: 120,
    });
    const hearthkin = addTestVillager(state, 'barnaby_oak', 39.4, 32.5, 'woodcutter', {
      playerFriendship: 500,
    });

    const spookedIds: EntityId[] = [];
    let sawRuinEvent = false;
    engine.bus.on('villager:spooked', (ev) => spookedIds.push(ev.villagerId));
    engine.bus.on('building:damaged', (ev) => {
      if (ev.entityId === turret.id && ev.ruined) sawRuinEvent = true;
    });

    const raider = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'saltbone_raider', 39.0, 32.5);
    raider.attackCooldown = 0;

    engine.stepFixed(5);

    expect(state.villagers.has(civilian.id)).toBe(true);
    expect(state.villagers.has(hearthkin.id)).toBe(true);
    expect(civilian.mood).toBe('spooked');
    expect(civilian.taskKind).toBe('retreat');
    expect(spookedIds).toContain(civilian.id);
    expect(hearthkin.mood).not.toBe('spooked');

    expect(state.buildings.has(turret.id)).toBe(true);
    expect(turret.ruined).toBe(true);
    expect(turret.defId).toBe('candle_turret');
    expect(turret.level).toBe(2);
    expect(sawRuinEvent).toBe(true);
    expect(state.world.grid.moveCost[tileIdx]).toBe(MOVE_COST_NORMAL);
    expect(state.world.grid.buildingAt[tileIdx]).toBe(turret.id);

    const cabin = state.buildings.get(state.cabinBuildingId)!;
    cabin.hp = 1;
    state.enemies.clear();
    const attacker = spawnEnemyEntity(
      state,
      DEFAULT_CONTENT,
      engine.bus,
      'saltbone_raider',
      cabin.tx + cabin.width + 0.4,
      cabin.ty + 1.5,
    );
    attacker.attackCooldown = 0;
    engine.stepFixed(5);

    expect(state.phase).toBe('dawn_summary');
    expect(spy.resolveDawnCalls[0]?.survived).toBe(false);
    expect(state.buildings.has(state.cabinBuildingId)).toBe(true);
    expect(state.villagers.size).toBe(2);
  });

  it('handles Jack-o-Cannon ground AoE splash and all 8 EnemyIds defined in DEFAULT_CONTENT', () => {
    const { engine, state } = createTestEngine('CANNON-SPLASH');
    state.phase = 'night';
    state.nightStats.elapsed = 1;
    state.waveQueue = [{ delay: 999, enemyDefId: 'fog_wisp', sectorIdx: 0, spawnTileIdx: 0 }];

    const allIds: EnemyId[] = DEFAULT_CONTENT.enemies.all().map((e) => e.id);
    expect(allIds).toHaveLength(8);
    for (let i = 0; i < allIds.length; i++) {
      const spawned = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, allIds[i], 45 + i, 32.5);
      expect(spawned.maxHp).toBeGreaterThan(0);
    }
    state.enemies.clear();

    placeTestBuilding(state, 'jack_o_cannon', 36, 32, 1);
    const g1 = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'fog_wisp', 39.5, 32.5);
    const g2 = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'cinder_imp', 40.0, 32.5);
    const flyer = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'bog_wraith', 39.6, 32.5);
    flyer.stealthed = false;
    g1.hp = 200;
    g2.hp = 200;
    const flyerHpBefore = flyer.hp;

    engine.stepFixed(45);

    expect(g1.hp).toBeLessThan(200);
    expect(g2.hp).toBeLessThan(200);
    expect(flyer.hp).toBe(flyerHpBefore);
  });

  it('fires Cabin Ward auto-pulse, enforces Hearth Spark cooldowns, separates clustered enemies, and collects multi-resource drops', () => {
    const { engine, state } = createTestEngine('WARD-SPARK-SEP');

    const daySpark = engine.dispatch({ type: 'CAST_HEARTH_SPARK', wx: 35, wy: 32 });
    expect(daySpark.ok).toBe(false);
    expect(daySpark.reason).toBe('not_night');

    const emptyCollect = engine.dispatch({ type: 'COLLECT_DROPS', wx: 32, wy: 32, radius: 4 });
    expect(emptyCollect.ok).toBe(false);
    expect(emptyCollect.reason).toBe('not_found');

    state.phase = 'night';
    state.nightStats.elapsed = 1;
    state.waveQueue = [{ delay: 999, enemyDefId: 'fog_wisp', sectorIdx: 0, spawnTileIdx: 0 }];

    const e1 = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'saltbone_raider', 36.0, 32.5);
    const e2 = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'saltbone_raider', 36.08, 32.52);
    const initialGap = Math.hypot(e1.x - e2.x, e1.y - e2.y);

    let sawCabinWardImpact = false;
    engine.bus.on('combat:projectileImpact', (ev) => {
      if (ev.kind === 'cabin_ward') sawCabinWardImpact = true;
    });

    engine.stepFixed(35);
    expect(sawCabinWardImpact).toBe(true);
    expect(Math.hypot(e1.x - e2.x, e1.y - e2.y)).toBeGreaterThan(initialGap);

    const firstSpark = engine.dispatch({ type: 'CAST_HEARTH_SPARK', wx: e1.x, wy: e1.y });
    expect(firstSpark.ok).toBe(true);
    const secondSpark = engine.dispatch({ type: 'CAST_HEARTH_SPARK', wx: e1.x, wy: e1.y });
    expect(secondSpark.ok).toBe(false);
    expect(secondSpark.reason).toBe('cooldown');

    const dropId = state.nextEntityId++;
    state.drops.set(dropId, {
      id: dropId,
      layer: 0,
      x: 45,
      y: 45,
      embers: 12,
      timber: 3,
      stone: 2,
      witchstone: 2,
      age: 0,
    });
    const prevEmbers = state.wallet.embers;
    const prevWitchstone = state.wallet.witchstone;
    const collectRes = engine.dispatch({ type: 'COLLECT_DROPS', wx: 45, wy: 45, radius: 2 });
    expect(collectRes.ok).toBe(true);
    expect(state.wallet.embers).toBe(prevEmbers + 12);
    expect(state.wallet.witchstone).toBe(prevWitchstone + 2);
  });

  it('regressions: flyers bypass fences/cottages to reach beacons, Salt-Bell never knocks ground enemies inside walls, and coastal Brine Herald summons stay on walkable land', () => {
    const { engine, state } = createTestEngine('AUDITOR-REGRESSIONS');
    state.phase = 'night';
    state.nightStats.elapsed = 1;
    state.waveQueue = [{ delay: 999, enemyDefId: 'fog_wisp', sectorIdx: 0, spawnTileIdx: 0 }];

    const fence = placeTestBuilding(state, 'briar_wall', 46, 32, 1);
    const cottage = placeTestBuilding(state, 'cozy_cottage', 44, 31, 1);
    const beacon = placeTestBuilding(state, 'hearth_beacon', 36, 32, 1);
    const flyer = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'dread_lantern', 47.4, 32.5);
    const wraith = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'bog_wraith', 47.2, 32.5);

    engine.stepFixed(700);
    expect(fence.hp).toBe(fence.maxHp);
    expect(cottage.hp).toBe(cottage.maxHp);
    expect(beacon.hp).toBeLessThan(beacon.maxHp);
    expect(flyer.x).toBeLessThan(43);
    expect(wraith.x).toBeLessThan(43);

    state.enemies.clear();
    state.buildings.delete(fence.id);
    state.buildings.delete(cottage.id);
    state.buildings.delete(beacon.id);

    const bell = placeTestBuilding(state, 'salt_bell_ward', 38, 32, 1);
    const solidWall = placeTestBuilding(state, 'briar_wall', 40, 32, 1);
    const solidWall2 = placeTestBuilding(state, 'briar_wall', 41, 32, 1);
    const raider = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'saltbone_raider', 39.3, 32.5);
    bell.cooldown = 0;

    engine.stepFixed(3);
    const raiderTx = Math.floor(raider.x);
    const raiderTy = Math.floor(raider.y);
    const raiderTileBld = state.world.grid.buildingAt[state.world.tileIndex(raiderTx, raiderTy)];
    expect(raiderTileBld).toBe(0);
    expect(solidWall.ruined).toBe(false);
    expect(solidWall2.ruined).toBe(false);

    state.enemies.clear();
    state.buildings.delete(bell.id);
    state.buildings.delete(solidWall.id);
    state.buildings.delete(solidWall2.id);

    const blockerWall = placeTestBuilding(state, 'briar_wall', 6, 32, 1);
    const coastalBoss = spawnEnemyEntity(state, DEFAULT_CONTENT, engine.bus, 'brine_herald', 5.3, 32.5);
    coastalBoss.summonTimer = 0.01;
    engine.stepFixed(4);

    const wisps = Array.from(state.enemies.values()).filter((e) => e.defId === 'fog_wisp');
    expect(wisps).toHaveLength(2);
    for (const w of wisps) {
      const tx = Math.floor(w.x);
      const ty = Math.floor(w.y);
      const idx = state.world.tileIndex(tx, ty);
      expect(state.world.grid.terrainId[idx]).toBeGreaterThan(1);
      expect(state.world.grid.buildingAt[idx]).toBe(0);
    }
    state.buildings.delete(blockerWall.id);
  });

  it('sets flowFieldDirty on CLEAR_OBSTACLE, lightsDirty on STOKE_HEARTH/USE_ITEM, and avoids double phase:changed on DISMISS_DAWN_SUMMARY', () => {
    const world = createFlatTestWorldV4(64, 64, 'DIRTY-FLAGS-TEST');
    const state = createInitialSimState(world, DEFAULT_CONTENT, {
      seed: 'DIRTY-FLAGS-TEST',
      mapSize: 64,
      difficulty: 'standard_hearth',
      peacefulMode: false,
      startPreset: 'lone_cabin',
    });
    const bundle = createMockSystemBundle();
    bundle.dismissDawnSummary = (s, _c, bus) => {
      if (s.phase !== 'dawn_summary') return { ok: false, reason: 'not_day' };
      s.phase = 'day';
      bus.emit('phase:changed', { phase: 'day', day: s.day, moonModifier: s.moonModifier });
      return ok();
    };
    const engine = new SimulationEngine(state, DEFAULT_CONTENT, bundle);

    state.flowFieldDirty = false;
    expect(engine.dispatch({ type: 'CLEAR_OBSTACLE', tx: 27, ty: 29 }).ok).toBe(true);
    expect(state.flowFieldDirty).toBe(true);

    state.wardFieldDirty = false;
    state.lightsDirty = false;
    expect(engine.dispatch({ type: 'STOKE_HEARTH' }).ok).toBe(true);
    expect(state.wardFieldDirty).toBe(true);
    expect(state.lightsDirty).toBe(true);

    state.wardFieldDirty = false;
    state.lightsDirty = false;
    expect(engine.dispatch({ type: 'USE_ITEM', recipeId: 'warding_incense' }).ok).toBe(true);
    expect(state.wardFieldDirty).toBe(true);
    expect(state.lightsDirty).toBe(true);

    state.phase = 'dawn_summary';
    let dayPhaseEvents = 0;
    engine.bus.on('phase:changed', (ev) => {
      if (ev.phase === 'day') dayPhaseEvents++;
    });
    expect(engine.dispatch({ type: 'DISMISS_DAWN_SUMMARY' }).ok).toBe(true);
    expect(dayPhaseEvents).toBe(1);
  });
});
