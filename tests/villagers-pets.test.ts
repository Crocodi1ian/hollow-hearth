import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '../src/content/index.ts';
import { SimulationEventBus } from '../src/core/events.ts';
import {
  AGENT_FLAG_ENEMY,
  AGENT_FLAG_OBSTACLE,
  AGENT_FLAG_VILLAGER,
  SpatialHashGrid,
} from '../src/core/spatialHash.ts';
import type { EntityId, TileCoord, WorldLayer } from '../src/core/types.ts';
import { createInitialSimState } from '../src/sim/state.ts';
import { placeBuilding } from '../src/sim/systems/buildingSystem.ts';
import { creditResources, getPetScaledValue, getPetStars } from '../src/sim/systems/economySystem.ts';
import { tendTile } from '../src/sim/systems/farmingSystem.ts';
import {
  adoptPet,
  petCompanion,
  runDawnPetPerks,
  stepPets,
  treatCompanion,
} from '../src/sim/systems/petSystem.ts';
import { cleanseShrine } from '../src/sim/systems/progressionSystem.ts';
import {
  adjustVillagerBond,
  chatVillager,
  completeFavor,
  getBondTier,
  giftVillager,
  hasGoodCompanyAura,
  stepRelationships1Hz,
} from '../src/sim/systems/relationshipSystem.ts';
import { stepSchedules } from '../src/sim/systems/scheduleSystem.ts';
import { dismissDawnSummary, resolveDawn } from '../src/sim/systems/timeSystem.ts';
import {
  assignVillagerHome,
  assignVillagerJob,
  spawnVillagerFromArchetype,
  stepVillagers,
  tryEnqueueFerryVisitor,
  welcomeVisitor,
} from '../src/sim/systems/villagerSystem.ts';
import type { SimState } from '../src/sim/types.ts';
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
  TILE_FLAG_PATH,
  TILE_FLAG_RECLAIMED_EVER,
  type CavePortal,
  type FlowSample,
  type GeneratedObstaclePlacement,
  type GeneratedShrinePlacement,
  type IWorldState,
  type PathWaypoint,
  type WardEmitter,
} from '../src/world/types.ts';

function createFlatTestWorldV4(width = 64, height = 64, seed = 'VILLAGER-PET-TEST'): IWorldState {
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
        grid.moisture[idx] = 0.45;
        grid.wetness[idx] = 0.2;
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

      if (Math.abs(tx - cx) <= 16 && Math.abs(ty - cy) <= 16) {
        cavern.solid[idx] = 0;
        cavern.floorY[idx] = -6.0;
        cavern.ceilingY[idx] = 4.0;
        cavern.moveCost[idx] = MOVE_COST_NORMAL;
        cavern.biomeIndex[idx] = tx < cx ? 2 : 1;
        cavern.lightField[idx] = 0.45;
      }
    }
  }

  const portals: CavePortal[] = [
    {
      id: 1,
      name: 'Obsidian Shelf Tunnel',
      surfaceTx: cx - 10,
      surfaceTy: cy - 10,
      surfaceExitTx: cx - 10,
      surfaceExitTy: cy - 9,
      cavernTx: cx - 10,
      cavernTy: cy - 9,
      facingAngle: Math.PI * 0.5,
      cavernBiome: 'crystal_grotto',
      discovered: false,
    },
  ];
  grid.cavePortalAt[(cy - 10) * width + (cx - 10)] = 1;
  cavern.portalAt[(cy - 9) * width + (cx - 10)] = 1;

  const shrines: GeneratedShrinePlacement[] = [
    { shrineId: 'hollow_hearth_stump', tx: cx + 13, ty: cy, biomeId: 'whispering_pine_woods', layer: 0 },
    { shrineId: 'sun_gourd_shrine', tx: cx, ty: cy + 14, biomeId: 'pumpkin_patch_hollow', layer: 0 },
    { shrineId: 'forgotten_wishing_well', tx: cx - 14, ty: cy, biomeId: 'misty_saltmarsh', layer: 0 },
    { shrineId: 'ancient_runed_waystone', tx: cx, ty: cy - 15, biomeId: 'moonlit_graveyard', layer: 0 },
    { shrineId: 'cinder_press_arbor', tx: cx + 14, ty: cy + 12, biomeId: 'cinder_orchard', layer: 0 },
    { shrineId: 'witchstone_bell_tower', tx: cx - 14, ty: cy - 14, biomeId: 'obsidian_crags', layer: 0 },
    { shrineId: 'old_ferry_pier', tx: cx, ty: height - 6, biomeId: 'haunted_shoals', layer: 0 },
    { shrineId: 'sunken_lighthouse_cape', tx: cx, ty: 6, biomeId: 'haunted_shoals', layer: 0 },
    { shrineId: 'deepheart_sanctum', tx: cx + 10, ty: cy + 10, biomeId: 'obsidian_crags', layer: 1 },
  ];

  const initialObstacles: GeneratedObstaclePlacement[] = [
    { tx: cx - 5, ty: cy - 3, kind: 'pine_tree', hp: 2, layer: 0 },
    { tx: cx + 5, ty: cy - 3, kind: 'pine_tree', hp: 2, layer: 0 },
    { tx: cx - 5, ty: cy + 4, kind: 'stone_boulder', hp: 3, layer: 0 },
    { tx: cx + 5, ty: cy + 4, kind: 'bramble_patch', hp: 1, layer: 0 },
    { tx: cx - 8, ty: cy - 8, kind: 'witchstone_vein', hp: 4, layer: 1 },
    { tx: cx - 6, ty: cy - 6, kind: 'glowcap_cluster', hp: 1, layer: 1 },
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
    portals,
    waterfalls: [],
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
      const t = grid.terrainId[ty * width + tx];
      return t >= TerrainId.SHOALS_BEACH && t !== TerrainId.CLIFF_ROCK && t !== TerrainId.FRESHWATER_POND;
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
    requestPath(startTx, startTy, goalTx, goalTy, startLayer: WorldLayer = 0, goalLayer: WorldLayer = 0) {
      const waypoints: PathWaypoint[] = [];
      const walkSegment = (x0: number, y0: number, x1: number, y1: number, layer: WorldLayer) => {
        let x = x0;
        let y = y0;
        let guard = 0;
        while ((x !== x1 || y !== y1) && guard < 256) {
          if (x < x1) x++;
          else if (x > x1) x--;
          else if (y < y1) y++;
          else if (y > y1) y--;
          waypoints.push({ tx: x, ty: y, layer });
          guard++;
        }
      };

      if (startLayer === goalLayer) {
        walkSegment(startTx, startTy, goalTx, goalTy, startLayer);
      } else {
        const portal = portals.find((p) => p.discovered) ?? portals[0];
        if (!portal) return { id: nextPathId++, status: 'failed', waypoints: [] };
        const entryX = startLayer === 0 ? portal.surfaceExitTx : portal.cavernTx;
        const entryY = startLayer === 0 ? portal.surfaceExitTy : portal.cavernTy;
        const exitX = goalLayer === 0 ? portal.surfaceExitTx : portal.cavernTx;
        const exitY = goalLayer === 0 ? portal.surfaceExitTy : portal.cavernTy;
        walkSegment(startTx, startTy, entryX, entryY, startLayer);
        waypoints.push({ tx: exitX, ty: exitY, layer: goalLayer });
        walkSegment(exitX, exitY, goalTx, goalTy, goalLayer);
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

function makeTown(startPreset: 'lone_cabin' | 'quick_hamlet' = 'lone_cabin'): {
  state: SimState;
  bus: SimulationEventBus;
  hash: SpatialHashGrid;
} {
  const world = createFlatTestWorldV4(64, 64, 'VILLAGER-PET-TEST');
  const state = createInitialSimState(world, DEFAULT_CONTENT, {
    seed: 'VILLAGER-PET-TEST',
    mapSize: 64,
    difficulty: 'standard_hearth',
    peacefulMode: false,
    startPreset,
  });
  state.paused = false;
  return { state, bus: new SimulationEventBus(), hash: new SpatialHashGrid() };
}

describe('Rev 4.0 Villagers, Jobs, Weather Cloaks, Subterranean Commuting, Relationships & Pets', () => {
  it('safely runs Quick Hamlet Pippa (workplaceId === null), executes all 8 job AIs, and uses SpatialHashGrid for obstacle queries', () => {
    const { state, bus, hash } = makeTown('quick_hamlet');
    const cx = Math.floor(state.world.grid.width / 2);
    const cy = Math.floor(state.world.grid.height / 2);

    const pippa = Array.from(state.villagers.values()).find((v) => v.archetypeId === 'pippa_gourd')!;
    expect(pippa.jobId).toBe('pumpkin_farmer');
    expect(pippa.workplaceId).toBeNull();

    pippa.x = state.world.starterPlots[0].tx + 0.5;
    pippa.y = state.world.starterPlots[0].ty + 0.5;
    pippa.scheduleBlock = 'morning_shift';
    stepVillagers(state, DEFAULT_CONTENT, bus, 0.2, -1);
    expect(state.crops.size).toBe(0);

    state.reclamationTier = 3;
    creditResources(state.wallet, {
      timber: 500,
      stone: 500,
      embers: 1000,
      witchstone: 50,
      wisp_berry: 10,
    });

    const masonYard = placeBuilding(state, DEFAULT_CONTENT, bus, 'masons_yard', cx - 8, cy + 1).entityId!;
    const tinkerShed = placeBuilding(state, DEFAULT_CONTENT, bus, 'tinkers_shed', cx - 3, cy + 5).entityId!;
    const apothHut = placeBuilding(state, DEFAULT_CONTENT, bus, 'apothecary_hut', cx + 1, cy + 5).entityId!;
    const lanternShop = placeBuilding(state, DEFAULT_CONTENT, bus, 'lantern_workshop', cx + 4, cy + 6).entityId!;
    const watchpost = placeBuilding(state, DEFAULT_CONTENT, bus, 'watchpost', cx - 3, cy - 6).entityId!;
    const bakery = placeBuilding(state, DEFAULT_CONTENT, bus, 'hearth_bakery', cx + 4, cy - 6).entityId!;
    const tower1 = placeBuilding(state, DEFAULT_CONTENT, bus, 'candle_turret', cx + 7, cy - 2).entityId!;
    const tower2 = placeBuilding(state, DEFAULT_CONTENT, bus, 'candle_turret', cx - 7, cy - 2).entityId!;
    const beacon = Array.from(state.buildings.values()).find((b) => b.defId === 'hearth_beacon')!;
    beacon.overbright = false;

    const petra = spawnVillagerFromArchetype(state, DEFAULT_CONTENT, bus, 'petra_slate', 'shrine', cx - 5, cy + 4)!;
    const gideon = spawnVillagerFromArchetype(state, DEFAULT_CONTENT, bus, 'gideon_cog', 'ferry', cx - 2, cy + 5)!;
    const vesper = spawnVillagerFromArchetype(state, DEFAULT_CONTENT, bus, 'vesper_thorn', 'shrine', cx + 1, cy + 5)!;
    const maren = spawnVillagerFromArchetype(state, DEFAULT_CONTENT, bus, 'maren_wisp', 'shrine', beacon.tx + 0.5, beacon.ty + 0.5)!;
    const corvus = spawnVillagerFromArchetype(state, DEFAULT_CONTENT, bus, 'corvus_watch', 'ferry', cx - 5, cy - 4)!;
    const fiona = spawnVillagerFromArchetype(state, DEFAULT_CONTENT, bus, 'fiona_tide', 'shrine', cx - 4, cy - 4)!;
    const bram = spawnVillagerFromArchetype(state, DEFAULT_CONTENT, bus, 'bram_hearth', 'shrine', cx + 5, cy - 4)!;

    expect(assignVillagerJob(state, DEFAULT_CONTENT, bus, petra.id, 'stone_mason', masonYard).ok).toBe(true);
    expect(assignVillagerJob(state, DEFAULT_CONTENT, bus, gideon.id, 'tinker_carpenter', tinkerShed).ok).toBe(true);
    expect(assignVillagerJob(state, DEFAULT_CONTENT, bus, vesper.id, 'apothecary', apothHut).ok).toBe(true);
    expect(assignVillagerJob(state, DEFAULT_CONTENT, bus, maren.id, 'lanternsmith', lanternShop).ok).toBe(true);
    expect(assignVillagerJob(state, DEFAULT_CONTENT, bus, corvus.id, 'night_watch', watchpost).ok).toBe(true);
    expect(assignVillagerJob(state, DEFAULT_CONTENT, bus, fiona.id, 'night_watch', watchpost).ok).toBe(true);
    expect(assignVillagerJob(state, DEFAULT_CONTENT, bus, bram.id, 'baker_innkeeper', bakery).ok).toBe(true);

    expect(assignVillagerJob(state, DEFAULT_CONTENT, bus, pippa.id, 'night_watch', watchpost).reason).toBe('no_workplace_slot');

    // Lanternsmith fuels Hearth Beacon to Overbright
    maren.scheduleBlock = 'morning_shift';
    stepVillagers(state, DEFAULT_CONTENT, bus, 0.2, -1);
    expect(beacon.overbright).toBe(true);

    // Apothecary cures Spooked neighbor AND brews Hearth Oil when ingredients exist
    bram.spookedTimer = 25;
    bram.mood = 'spooked';
    vesper.x = bram.x;
    vesper.y = bram.y;
    vesper.scheduleBlock = 'morning_shift';
    stepVillagers(state, DEFAULT_CONTENT, bus, 0.2, -1);
    expect(bram.spookedTimer).toBe(0);

    vesper.x = cx + 2;
    vesper.y = cy + 6;
    vesper.taskTimer = 0;
    const oilBefore = state.wallet.hearth_oil;
    stepVillagers(state, DEFAULT_CONTENT, bus, 0.2, -1);
    expect(state.wallet.hearth_oil).toBeGreaterThan(oilBefore);

    // Two Night Watch constables reserve distinct towers
    corvus.scheduleBlock = 'night_patrol';
    fiona.scheduleBlock = 'night_patrol';
    corvus.reservedKey = null;
    fiona.reservedKey = null;
    stepVillagers(state, DEFAULT_CONTENT, bus, 0.2, -1);
    expect(corvus.reservedKey).not.toBeNull();
    expect(fiona.reservedKey).not.toBeNull();
    expect(corvus.reservedKey).not.toBe(fiona.reservedKey);
    expect(state.buildings.has(tower1) && state.buildings.has(tower2)).toBe(true);

    // Zero-death Spooked civilian retreats indoors cleanly
    pippa.spookedTimer = 30;
    pippa.mood = 'spooked';
    const home = state.buildings.get(pippa.homeId!)!;
    pippa.x = home.tx + 1;
    pippa.y = home.ty + 1;
    stepVillagers(state, DEFAULT_CONTENT, bus, 0.2, -1);
    expect(pippa.indoors).toBe(true);
    expect(state.villagers.has(pippa.id)).toBe(true);

    // Woodcutter & Stone Mason use SpatialHashGrid AGENT_FLAG_OBSTACLE lookups cleanly!
    hash.clear();
    for (const obs of state.obstacles.values()) {
      hash.insert(obs.id, obs.tx + 0.5, obs.ty + 0.5, AGENT_FLAG_OBSTACLE, obs.layer);
    }

    const barnaby = Array.from(state.villagers.values()).find((v) => v.archetypeId === 'barnaby_oak')!;
    const pineObs = Array.from(state.obstacles.values()).find((o) => o.layer === 0 && o.kind === 'pine_tree')!;
    barnaby.x = pineObs.tx + 0.5;
    barnaby.y = pineObs.ty + 0.5;
    barnaby.scheduleBlock = 'morning_shift';
    barnaby.taskTimer = 0;
    const pineHpBefore = pineObs.hp;
    stepVillagers(state, DEFAULT_CONTENT, bus, 0.2, -1, hash);
    expect(pineObs.hp).toBeLessThan(pineHpBefore);

    const stoneObs = Array.from(state.obstacles.values()).find((o) => o.layer === 0 && o.kind === 'stone_boulder')!;
    petra.x = stoneObs.tx + 0.5;
    petra.y = stoneObs.ty + 0.5;
    petra.scheduleBlock = 'morning_shift';
    petra.taskTimer = 0;
    const stoneHpBefore = stoneObs.hp;
    stepVillagers(state, DEFAULT_CONTENT, bus, 0.2, -1, hash);
    expect(stoneObs.hp).toBeLessThan(stoneHpBefore);

    // Baker boosts nearby villagers' warmth & social
    bram.x = cx + 5.5;
    bram.y = cy - 5;
    bram.scheduleBlock = 'morning_shift';
    bram.taskTimer = 0;
    maren.x = bram.x + 1;
    maren.y = bram.y;
    maren.warmth = 70;
    maren.social = 70;
    stepVillagers(state, DEFAULT_CONTENT, bus, 0.2, -1);
    expect(maren.warmth).toBeGreaterThan(70);
    expect(maren.social).toBeGreaterThan(70);

    // Pending A* path dedup guard & water-walk guard
    let requestCalls = 0;
    const origRequestPath = state.world.requestPath.bind(state.world);
    state.world.requestPath = (sx, sy, gx, gy, sl, gl) => {
      requestCalls++;
      return origRequestPath(sx, sy, gx, gy, sl, gl);
    };
    gideon.pendingPath = { id: 9999, status: 'pending', waypoints: [] };
    gideon.activePath = [];
    gideon.pathIndex = 0;
    gideon.x = cx - 8;
    gideon.y = cy - 8;
    gideon.taskTargetX = 1.5;
    gideon.taskTargetY = 1.5;
    gideon.scheduleBlock = 'morning_shift';
    stepVillagers(state, DEFAULT_CONTENT, bus, 0.2, gideon.id % 10);
    expect(requestCalls).toBe(0);
    expect(gideon.x).toBe(cx - 8);

    gideon.pendingPath = null;
    gideon.x = 5.1;
    gideon.y = cy + 0.5;
    gideon.taskTargetX = 1.0;
    gideon.taskTargetY = cy + 0.5;
    stepVillagers(state, DEFAULT_CONTENT, bus, 0.5, -1);
    expect(state.world.isWalkableTerrain(Math.floor(gideon.x), Math.floor(gideon.y))).toBe(true);

    // Tinker manual build completion marks dirty flags
    const bellRes = placeBuilding(state, DEFAULT_CONTENT, bus, 'salt_bell_ward', cx - 1, cy + 5);
    expect(bellRes.ok).toBe(true);
    const bell = state.buildings.get(bellRes.entityId!)!;
    bell.constructionProgress = 0.85;
    gideon.x = bell.tx + 0.5;
    gideon.y = bell.ty + 0.5;
    gideon.taskTimer = 0;
    gideon.reservedKey = null;
    state.cozinessDirty = false;
    state.wardFieldDirty = false;
    state.lightsDirty = false;
    stepVillagers(state, DEFAULT_CONTENT, bus, 0.1, -1);
    expect(bell.constructionProgress).toBe(1);
    expect(state.cozinessDirty).toBe(true);
    expect(state.wardFieldDirty).toBe(true);
    expect(state.lightsDirty).toBe(true);
  });

  it('equips storm cloaks in rain/storms, shelters civilians in discovered CavePortals during thunderstorms, and commutes Stone Masons/Apothecaries/Lanternsmiths underground', () => {
    const { state, bus } = makeTown();
    const cx = Math.floor(state.world.grid.width / 2);
    const cy = Math.floor(state.world.grid.height / 2);
    state.reclamationTier = 3;
    creditResources(state.wallet, { timber: 300, stone: 300, embers: 400, witchstone: 20 });

    const portal = state.world.portals[0];
    portal.discovered = true;
    state.discoveredPortalsCount = 1;

    const masonYard = placeBuilding(state, DEFAULT_CONTENT, bus, 'masons_yard', cx - 8, cy + 1).entityId!;
    const apothHut = placeBuilding(state, DEFAULT_CONTENT, bus, 'apothecary_hut', cx + 1, cy + 5).entityId!;
    const lanternShop = placeBuilding(state, DEFAULT_CONTENT, bus, 'lantern_workshop', cx + 4, cy + 6).entityId!;
    const watchpost = placeBuilding(state, DEFAULT_CONTENT, bus, 'watchpost', cx - 3, cy - 6).entityId!;
    const caveLampId = placeBuilding(state, DEFAULT_CONTENT, bus, 'cavern_lantern', cx - 7, cy - 7, 1).entityId!;
    const caveLamp = state.buildings.get(caveLampId)!;
    caveLamp.overbright = false;

    const petra = spawnVillagerFromArchetype(state, DEFAULT_CONTENT, bus, 'petra_slate', 'shrine', portal.surfaceExitTx + 0.5, portal.surfaceExitTy + 0.5)!;
    const vesper = spawnVillagerFromArchetype(state, DEFAULT_CONTENT, bus, 'vesper_thorn', 'shrine', cx - 6, cy - 6)!;
    const maren = spawnVillagerFromArchetype(state, DEFAULT_CONTENT, bus, 'maren_wisp', 'shrine', cx - 7, cy - 7)!;
    const corvus = spawnVillagerFromArchetype(state, DEFAULT_CONTENT, bus, 'corvus_watch', 'ferry', cx - 3, cy - 5)!;
    assignVillagerJob(state, DEFAULT_CONTENT, bus, petra.id, 'stone_mason', masonYard);
    assignVillagerJob(state, DEFAULT_CONTENT, bus, vesper.id, 'apothecary', apothHut);
    assignVillagerJob(state, DEFAULT_CONTENT, bus, maren.id, 'lanternsmith', lanternShop);
    assignVillagerJob(state, DEFAULT_CONTENT, bus, corvus.id, 'night_watch', watchpost);

    // 1. Drizzle -> wearingCloak = true outdoors on surface
    state.weather.current = 'autumn_drizzle';
    state.weather.rainIntensity = 0.48;
    petra.scheduleBlock = 'morning_shift';
    stepSchedules(state, DEFAULT_CONTENT, bus);
    expect(petra.wearingCloak).toBe(true);

    // 2. Thunderstorm -> non-Night-Watch villager near discovered CavePortal shelters inside cavern (layer 1)!
    state.weather.current = 'thunderstorm';
    state.weather.rainIntensity = 1.0;
    petra.x = portal.surfaceExitTx + 0.5;
    petra.y = portal.surfaceExitTy + 0.5;
    corvus.scheduleBlock = 'night_patrol';
    stepVillagers(state, DEFAULT_CONTENT, bus, 0.2, -1);
    expect(petra.layer).toBe(1);
    expect(petra.shelteredInCave).toBe(true);
    expect(petra.taskKind).toBe('shelter');
    // Night Watch stays on surface patrol during storms!
    expect(corvus.layer).toBe(0);
    expect(corvus.shelteredInCave).toBe(false);

    // 3. Storm clears -> Subterranean commuting for Mason (Witchstone vein), Apothecary (Glowcap cluster), Lanternsmith (Cavern Lantern)!
    state.weather.current = 'golden_autumn';
    state.weather.rainIntensity = 0;
    // Remove surface boulders so Petra targets subterranean Witchstone vein
    for (const obs of Array.from(state.obstacles.values())) {
      if (obs.layer === 0 && (obs.kind === 'stone_boulder' || obs.kind === 'witchstone_vein')) {
        state.obstacles.delete(obs.id);
        state.world.grid.obstacleAt[state.world.tileIndex(obs.tx, obs.ty)] = 0;
      }
    }
    const caveVein = Array.from(state.obstacles.values()).find((o) => o.layer === 1 && o.kind === 'witchstone_vein')!;
    petra.layer = 1;
    petra.x = caveVein.tx + 0.5;
    petra.y = caveVein.ty + 0.5;
    petra.activePath = [];
    petra.pendingPath = null;
    petra.taskTimer = 0;
    petra.scheduleBlock = 'morning_shift';
    const veinHpBefore = caveVein.hp;
    stepVillagers(state, DEFAULT_CONTENT, bus, 0.2, -1);
    expect(caveVein.hp).toBeLessThan(veinHpBefore);

    // Apothecary forages subterranean glowcap_cluster on layer 1
    vesper.layer = 1;
    vesper.x = cx - 6 + 0.5;
    vesper.y = cy - 6 + 0.5;
    vesper.activePath = [];
    vesper.pendingPath = null;
    vesper.taskTimer = 0;
    vesper.scheduleBlock = 'morning_shift';
    const glowBefore = state.wallet.glowcap_mushroom;
    stepVillagers(state, DEFAULT_CONTENT, bus, 0.2, -1);
    expect(state.wallet.glowcap_mushroom).toBeGreaterThan(glowBefore);

    // Lanternsmith fuels Cavern Crystal Lantern to Overbright on layer 1
    maren.layer = 1;
    maren.x = caveLamp.tx + 0.5;
    maren.y = caveLamp.ty + 0.5;
    maren.activePath = [];
    maren.pendingPath = null;
    maren.taskTimer = 0;
    maren.scheduleBlock = 'morning_shift';
    stepVillagers(state, DEFAULT_CONTENT, bus, 0.2, -1);
    expect(caveLamp.overbright).toBe(true);
  });

  it('queues Ferry newcomers at Dawn and welcomes them in 1 click when beds & Coziness allow', () => {
    const { state, bus } = makeTown();
    const cx = Math.floor(state.world.grid.width / 2);
    const cy = Math.floor(state.world.grid.height / 2);
    creditResources(state.wallet, { timber: 100, stone: 100, embers: 100 });
    state.reclamationTier = 2;
    state.ferryPierRestored = true;
    state.cozinessScore = 80;

    expect(tryEnqueueFerryVisitor(state, DEFAULT_CONTENT, bus, false)).toBeNull();

    const cotId = placeBuilding(state, DEFAULT_CONTENT, bus, 'cozy_cottage', cx + 4, cy).entityId!;
    const visitor = tryEnqueueFerryVisitor(state, DEFAULT_CONTENT, bus, false);
    expect(visitor).not.toBeNull();
    expect(state.pendingVisitors.length).toBe(1);

    const welcomeRes = welcomeVisitor(state, DEFAULT_CONTENT, bus, visitor!.id);
    expect(welcomeRes.ok).toBe(true);
    expect(state.pendingVisitors.length).toBe(0);
    expect(state.villagers.size).toBe(1);
    const joined = state.villagers.get(welcomeRes.entityId!)!;
    expect(joined.homeId).toBe(cotId);

    expect(assignVillagerHome(state, DEFAULT_CONTENT, bus, joined.id, null).ok).toBe(true);
    expect(joined.homeId).toBeNull();
    expect(assignVillagerHome(state, DEFAULT_CONTENT, bus, joined.id, cotId).ok).toBe(true);
    expect(joined.homeId).toBe(cotId);
  });

  it('runs 6-block circadian schedules, Night Watch daytime sleep, 5 Mood tiers, and every-4th-day Lantern Nights', () => {
    const { state, bus } = makeTown();
    const cx = Math.floor(state.world.grid.width / 2);
    const cy = Math.floor(state.world.grid.height / 2);
    state.reclamationTier = 2;
    creditResources(state.wallet, { timber: 200, stone: 200, embers: 200 });

    const watchpost = placeBuilding(state, DEFAULT_CONTENT, bus, 'watchpost', cx - 3, cy - 6).entityId!;
    placeBuilding(state, DEFAULT_CONTENT, bus, 'hearth_bakery', cx + 4, cy - 6);
    const barnaby = spawnVillagerFromArchetype(state, DEFAULT_CONTENT, bus, 'barnaby_oak', 'shrine', cx, cy + 3)!;
    const corvus = spawnVillagerFromArchetype(state, DEFAULT_CONTENT, bus, 'corvus_watch', 'ferry', cx + 1, cy + 3)!;
    assignVillagerJob(state, DEFAULT_CONTENT, bus, corvus.id, 'night_watch', watchpost);

    state.clockHour = 9.0;
    state.phase = 'day';
    stepSchedules(state, DEFAULT_CONTENT, bus);
    expect(barnaby.scheduleBlock).toBe('morning_shift');
    expect(corvus.scheduleBlock).toBe('watch_sleep');

    state.clockHour = 12.5;
    stepSchedules(state, DEFAULT_CONTENT, bus);
    expect(barnaby.scheduleBlock).toBe('midday_social');

    state.phase = 'night';
    state.clockHour = 21.0;
    stepSchedules(state, DEFAULT_CONTENT, bus);
    expect(barnaby.scheduleBlock).toBe('night_shelter');
    expect(corvus.scheduleBlock).toBe('night_patrol');

    state.phase = 'day';
    state.clockHour = 10.0;
    barnaby.warmth = 95;
    barnaby.rest = 95;
    barnaby.social = 95;
    barnaby.spookedTimer = 0;
    stepSchedules(state, DEFAULT_CONTENT, bus);
    expect(barnaby.mood).toBe('radiant');

    barnaby.warmth = 30;
    barnaby.rest = 25;
    barnaby.social = 25;
    stepSchedules(state, DEFAULT_CONTENT, bus);
    expect(barnaby.mood).toBe('tired');

    barnaby.spookedTimer = 20;
    stepSchedules(state, DEFAULT_CONTENT, bus);
    expect(barnaby.mood).toBe('spooked');

    let festivalEvents = 0;
    bus.on('festival:lanternNight', () => {
      festivalEvents++;
    });
    state.day = 4;
    state.phase = 'dusk';
    state.clockHour = 17.5;
    state.isLanternNight = false;
    stepSchedules(state, DEFAULT_CONTENT, bus);
    expect(state.isLanternNight).toBe(true);
    expect(festivalEvents).toBe(1);
    expect(barnaby.spookedTimer).toBe(0);
  });

  it('tracks Player 5-Heart bonds, Frostward Tea gifting, indoor storm hearth gathering, Cozy Favors, and Villager<->Villager bonds', () => {
    const { state, bus, hash } = makeTown();
    const cx = Math.floor(state.world.grid.width / 2);
    const cy = Math.floor(state.world.grid.height / 2);

    const barnaby = spawnVillagerFromArchetype(state, DEFAULT_CONTENT, bus, 'barnaby_oak', 'shrine', cx + 1, cy + 2)!;
    const pippa = spawnVillagerFromArchetype(state, DEFAULT_CONTENT, bus, 'pippa_gourd', 'shrine', cx + 2, cy + 2)!;

    barnaby.spookedTimer = 15;
    const chatRes = chatVillager(state, DEFAULT_CONTENT, bus, barnaby.id);
    expect(chatRes.ok).toBe(true);
    expect(barnaby.spookedTimer).toBe(0);
    expect(barnaby.playerFriendship).toBe(108);
    expect(barnaby.activeFavor).not.toBeNull();
    expect(chatVillager(state, DEFAULT_CONTENT, bus, barnaby.id).reason).toBe('already_done_today');

    barnaby.activeFavor!.progress = barnaby.activeFavor!.requiredCount;
    const embersBefore = state.wallet.embers;
    expect(completeFavor(state, DEFAULT_CONTENT, bus, barnaby.id).ok).toBe(true);
    expect(barnaby.activeFavor).toBeNull();
    expect(state.wallet.embers).toBeGreaterThan(embersBefore);
    expect(barnaby.playerFriendship).toBe(138);

    // Gifting Frostward Tea soothes Spooked & gives generous warmth/friendship
    pippa.spookedTimer = 20;
    pippa.warmth = 50;
    state.wallet.frostward_tea = 1;
    expect(giftVillager(state, DEFAULT_CONTENT, bus, pippa.id, 'frostward_tea').ok).toBe(true);
    expect(pippa.spookedTimer).toBe(0);
    expect(pippa.warmth).toBeGreaterThanOrEqual(70);

    // Favorite gift unlocks 3-Heart Town Perk at >= 300 pts
    barnaby.playerFriendship = 280;
    state.wallet.pumpkin_cider = 2;
    const giftRes = giftVillager(state, DEFAULT_CONTENT, bus, barnaby.id, 'pumpkin_cider');
    expect(giftRes.ok).toBe(true);
    expect(barnaby.playerFriendship).toBe(305);
    expect(barnaby.perkUnlocked).toBe(true);

    // 5-Heart Hearthkin immunity
    barnaby.playerFriendship = 500;
    barnaby.spookedTimer = 30;
    stepSchedules(state, DEFAULT_CONTENT, bus);
    expect(barnaby.spookedTimer).toBe(0);

    // Villager <-> Villager horizontal bonds & Good Company aura
    const socialEvents: Array<{ bondDelta: number; topic: string }> = [];
    bus.on('villager:socialized', (ev) => socialEvents.push(ev));

    barnaby.speechTimer = 0;
    pippa.speechTimer = 0;
    barnaby.scheduleBlock = 'midday_social';
    pippa.scheduleBlock = 'midday_social';
    hash.clear();
    hash.insert(barnaby.id, barnaby.x, barnaby.y, AGENT_FLAG_VILLAGER, 0);
    hash.insert(pippa.id, pippa.x, pippa.y, AGENT_FLAG_VILLAGER, 0);

    stepRelationships1Hz(state, DEFAULT_CONTENT, bus, hash);
    expect(socialEvents.length).toBe(1);
    expect(barnaby.bonds[pippa.id]).toBeGreaterThan(0);
    expect(barnaby.bonds[pippa.id]).toBe(pippa.bonds[barnaby.id]);

    const { newTier } = adjustVillagerBond(barnaby, pippa, 60);
    expect(getBondTier(barnaby.bonds[pippa.id])).toBe('good_friend');
    expect(newTier).toBe('good_friend');
    expect(hasGoodCompanyAura(state, barnaby)).toBe(true);

    // Indoor storm hearth-gathering morale lift
    state.weather.current = 'thunderstorm';
    state.weather.rainIntensity = 1.0;
    barnaby.indoors = true;
    pippa.indoors = true;
    barnaby.social = 60;
    pippa.social = 60;
    stepRelationships1Hz(state, DEFAULT_CONTENT, bus, hash);
    expect(barnaby.social).toBeGreaterThan(60);
    expect(pippa.social).toBeGreaterThan(60);
  });

  it('supports Bramble + all 5 adoptable island pets with Rev 4.0 weather & cavern synergies', () => {
    const { state, bus, hash } = makeTown();
    const cx = Math.floor(state.world.grid.width / 2);
    const cy = Math.floor(state.world.grid.height / 2);
    state.reclamationTier = 3;
    creditResources(state.wallet, {
      timber: 500,
      stone: 500,
      embers: 1000,
      witchstone: 50,
      cinder_pumpkin: 5,
      bone_turnip: 5,
    });

    const bramble = state.pets.get('bramble_cat')!;
    expect(bramble.adopted).toBe(true);
    expect(getPetStars(bramble)).toBe(1);
    expect(petCompanion(state, DEFAULT_CONTENT, bus, 'bramble_cat').ok).toBe(true);
    expect(treatCompanion(state, DEFAULT_CONTENT, bus, 'bramble_cat', 'cinder_pumpkin').ok).toBe(true);
    expect(state.buffs.petZoomies).toBe(true);
    expect(bramble.affection).toBe(180);

    expect(adoptPet(state, DEFAULT_CONTENT, bus, 'wisp_pup').reason).toBe('shrine_locked');
    expect(adoptPet(state, DEFAULT_CONTENT, bus, 'poe_raven').reason).toBe('tier_locked');

    const petShrines = [
      'ancient_runed_waystone',
      'forgotten_wishing_well',
      'cinder_press_arbor',
      'witchstone_bell_tower',
    ] as const;
    for (const shId of petShrines) {
      const sh = state.shrines.get(shId)!;
      state.world.grid.islandMiasma[state.world.tileIndex(sh.tx, sh.ty)] = 0;
      expect(cleanseShrine(state, DEFAULT_CONTENT, bus, shId).ok).toBe(true);
    }
    expect(placeBuilding(state, DEFAULT_CONTENT, bus, 'lantern_spire', cx + 6, cy).ok).toBe(true);

    for (const petId of ['wisp_pup', 'poe_raven', 'pip_toad', 'ember_fox', 'pipistrelle_bat'] as const) {
      expect(adoptPet(state, DEFAULT_CONTENT, bus, petId).ok).toBe(true);
      expect(state.pets.get(petId)!.adopted).toBe(true);
    }

    // 1. Wisp Spectral Bark + Early Storm Warning
    const alerts: Array<{ petId: string; threatX: number; threatY: number }> = [];
    const notices: string[] = [];
    bus.on('pet:alert', (ev) => alerts.push(ev));
    bus.on('notice:feedback', (ev) => notices.push(ev.code));

    const wisp = state.pets.get('wisp_pup')!;
    wisp.perkCooldown = 0;
    state.phase = 'night';
    state.enemies.set(500, {
      id: 500,
      defId: 'bog_wraith',
      layer: 0,
      x: wisp.x + 2,
      y: wisp.y,
      prevX: wisp.x + 2,
      prevY: wisp.y,
      facingX: -1,
      facingY: 0,
      hp: 50,
      maxHp: 50,
      speed: 1.4,
      damage: 10,
      flying: true,
      stealthed: true,
      shroudRadius: 0,
      attackCooldown: 0,
      slowTimer: 0,
      slowFactor: 0,
      stunTimer: 0,
      summonTimer: 0,
      hitFlash: 0,
    });
    hash.clear();
    hash.insert(500, wisp.x + 2, wisp.y, AGENT_FLAG_ENEMY, 0);
    stepPets(state, DEFAULT_CONTENT, bus, hash, 0.05);
    const wraith = state.enemies.get(500)!;
    expect(wraith.stealthed).toBe(false);
    expect(wraith.slowTimer).toBeGreaterThan(0);
    expect(alerts.some((a) => a.petId === 'wisp_pup')).toBe(true);

    // Wisp early storm warning during daytime when storm approaches
    state.enemies.clear();
    state.phase = 'day';
    wisp.perkCooldown = 0;
    state.weather.forecastNext = 'thunderstorm';
    stepPets(state, DEFAULT_CONTENT, bus, hash, 0.05);
    expect(notices).toContain('weather_storm_warning');

    // 2. Poe discovers CavePortals on leaf_gale tailwinds & Pipistrelle discovers deepheart_sanctum!
    const poe = state.pets.get('poe_raven')!;
    poe.perkCooldown = 0;
    state.weather.current = 'leaf_gale';
    const pipistrelle = state.pets.get('pipistrelle_bat')!;
    pipistrelle.perkCooldown = 0;
    stepPets(state, DEFAULT_CONTENT, bus, hash, 0.05);
    expect(state.world.portals[0].discovered).toBe(true);
    expect(state.discoveredPortalsCount).toBeGreaterThanOrEqual(1);
    expect(state.shrines.get('deepheart_sanctum')!.discovered).toBe(true);

    // 3. Bramble curls near Cabin porch in thunderstorms & adds hearth warmth
    state.weather.current = 'thunderstorm';
    state.cabinWarmth = 60;
    bramble.x = state.world.porchCoord.tx + 0.5;
    bramble.y = state.world.porchCoord.ty + 0.35;
    stepPets(state, DEFAULT_CONTENT, bus, hash, 1.0);
    expect(bramble.behaviorState).toBe('nap');
    expect(state.cabinWarmth).toBeGreaterThan(60);

    // 4. Pipistrelle Bat scaled night tower range value (8%..15%)
    expect(getPetScaledValue(state, DEFAULT_CONTENT, 'pipistrelle_bat')).toBeCloseTo(8, 2);
    pipistrelle.affection = 500;
    expect(getPetScaledValue(state, DEFAULT_CONTENT, 'pipistrelle_bat')).toBeCloseTo(15, 2);

    // 5. Pet Nook T1 auto-care + Dawn perks (Bramble seeds, Poe embers, Pip waters crops, Ember apples, Pipistrelle witchstone)
    state.weather.current = 'golden_autumn';
    state.weather.rainIntensity = 0;
    expect(placeBuilding(state, DEFAULT_CONTENT, bus, 'pet_nook', cx + 3, cy + 3).ok).toBe(true);

    const plot2 = state.world.starterPlots[1];
    expect(tendTile(state, DEFAULT_CONTENT, bus, plot2.tx, plot2.ty, 'cinder_pumpkin').ok).toBe(true);
    const dryCrop = state.crops.get(state.world.grid.cropAt[state.world.tileIndex(plot2.tx, plot2.ty)])!;
    expect(dryCrop.wateredToday).toBe(false);

    const totalSeedsBefore = Object.values(state.seeds).reduce((a, b) => a + b, 0);
    const embersBefore = state.wallet.embers;
    const applesBefore = state.wallet.cinder_apple;
    const wsBefore = state.wallet.witchstone;
    const wispAffBefore = wisp.affection;

    runDawnPetPerks(state, DEFAULT_CONTENT, bus);
    const totalSeedsAfter = Object.values(state.seeds).reduce((a, b) => a + b, 0);
    expect(totalSeedsAfter).toBeGreaterThan(totalSeedsBefore);
    expect(state.wallet.embers).toBeGreaterThan(embersBefore);
    expect(state.wallet.cinder_apple).toBeGreaterThan(applesBefore);
    expect(state.wallet.witchstone).toBeGreaterThan(wsBefore);
    expect(dryCrop.wateredToday).toBe(true);
    expect(wisp.affection).toBeGreaterThan(wispAffBefore);

    resolveDawn(state, DEFAULT_CONTENT, bus, true);
    expect(dismissDawnSummary(state, DEFAULT_CONTENT, bus).ok).toBe(true);
  });
});
