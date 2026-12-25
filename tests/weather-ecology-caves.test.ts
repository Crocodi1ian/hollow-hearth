import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '../src/content/index.ts';
import { SimulationEventBus } from '../src/core/events.ts';
import {
  AGENT_FLAG_BUILDING,
  AGENT_FLAG_OBSTACLE,
  AGENT_FLAG_WILDLIFE,
} from '../src/core/spatialHash.ts';
import type { CommandResult, EntityId, TileCoord, WorldLayer } from '../src/core/types.ts';
import { SimulationEngine } from '../src/sim/engine.ts';
import {
  createInitialSimState,
  type BuildingEntity,
  type DawnSummary,
  type SimSystemBundle,
  type VillagerEntity,
} from '../src/sim/state.ts';
import {
  discoverCavePortal,
  forageCavernNode,
  recomputeCavernLightField,
  runDawnDeepheartBlessing,
  setActiveLayer,
  stepCavern1Hz,
} from '../src/sim/systems/cavernSystem.ts';
import {
  douseFire,
  igniteBrushfire,
  stepChemistry1Hz,
  stepChemistry2Hz,
} from '../src/sim/systems/chemistrySystem.ts';
import {
  acceptPeddlerOffer,
  setActiveEventDebug,
  stepEmergentEvents1Hz,
} from '../src/sim/systems/emergentEventSystem.ts';
import { collectWardEmitters, stepFog } from '../src/sim/systems/fogSystem.ts';
import {
  leaveWildlifeOffering,
  setSandboxRules,
  terraformTile,
} from '../src/sim/systems/sandboxSystem.ts';
import {
  checkVillagerWishes,
  grantMoodlet,
  learnRumorFromVillager,
  stepSocialMemory1Hz,
} from '../src/sim/systems/socialMemorySystem.ts';
import {
  computeMoonModifierForDay,
  dismissDawnSummary,
  onDayStart,
  resolveDawn,
  ringDuskBell,
  stepTime,
} from '../src/sim/systems/timeSystem.ts';
import { stepUtilityAi } from '../src/sim/systems/utilityAiSystem.ts';
import {
  isThunderstormAllowed,
  setWeatherOverride,
  stepFlora1Hz,
  stepWeather2Hz,
} from '../src/sim/systems/weatherSystem.ts';
import { spookWildlifeNear, stepWildlife10Hz } from '../src/sim/systems/wildlifeSystem.ts';
import {
  allocateCavernGrid,
  allocateChemistryGrid,
  allocateWorldGrid,
  CHUNK_SIZE,
  DIRTY_CAVERN,
  DIRTY_FOG,
  DIRTY_NAV,
  DIRTY_TERRAIN,
  MOVE_COST_IMPASSABLE,
  MOVE_COST_NORMAL,
  MOVE_COST_SHALLOW_FORD,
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
import { createProceduralWorld } from '../src/world/worldState.ts';

/**
 * Self-contained Rev 4.0 test world with continuous 3D elevation (-3m..12m),
 * freshwater stream/pond/waterfall, 7 surface biomes, and a 5-zone stacked CavernGrid
 * with 2 CavePortals so living-world sim tests run completely isolated from worldgen.
 */
function createRev4LivingTestWorld(width = 64, height = 64, seed = 'LIVING-TEST'): IWorldState {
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
        grid.elevation[idx] = -2.8;
        grid.coastalDist[idx] = 0;
        grid.moveCost[idx] = MOVE_COST_IMPASSABLE;
        grid.islandMiasma[idx] = 1;
        grid.wetness[idx] = 1;
        continue;
      }

      if (borderDist === 4) {
        grid.terrainId[idx] = TerrainId.SHALLOW_WATER;
        grid.biomeIndex[idx] = 0;
        grid.elevation[idx] = -0.35;
        grid.coastalDist[idx] = 0;
        grid.moveCost[idx] = MOVE_COST_IMPASSABLE;
        grid.islandMiasma[idx] = 1;
        grid.wetness[idx] = 1;
        continue;
      }

      totalLandTiles++;
      const distFromCenter = Math.hypot(tx - cx, ty - cy);
      grid.coastalDist[idx] = Math.min(255, borderDist - 4);
      grid.spookiness[idx] = Math.min(1, distFromCenter / (width * 0.5));
      grid.moisture[idx] = 0.5;
      grid.wetness[idx] = 0.15;

      // North-west Obsidian Mountain massif (elevation 6..12m)
      const mountainDist = Math.hypot(tx - (cx - 12), ty - (cy - 12));
      if (borderDist <= 6) {
        grid.terrainId[idx] = TerrainId.SHOALS_BEACH;
        grid.biomeIndex[idx] = 7; // haunted_shoals
        grid.elevation[idx] = 0.65;
        grid.moveCost[idx] = 3;
      } else if (mountainDist <= 9) {
        const peakElev = Math.max(4.5, 12.0 - mountainDist * 0.8);
        grid.terrainId[idx] = TerrainId.BASALT_CRAG;
        grid.biomeIndex[idx] = 6; // obsidian_crags
        grid.elevation[idx] = peakElev;
        grid.slope[idx] = peakElev > 9 ? 0.52 : 0.35;
        grid.moveCost[idx] = 3;
      } else if (tx >= cx + 5 && ty >= cy + 4) {
        grid.terrainId[idx] = TerrainId.PUMPKIN_LOAM;
        grid.biomeIndex[idx] = 2; // pumpkin_patch_hollow
        grid.elevation[idx] = 1.8;
        grid.moveCost[idx] = MOVE_COST_NORMAL;
      } else if (tx <= cx - 6 && ty >= cy + 4) {
        grid.terrainId[idx] = TerrainId.MARSH_BOG;
        grid.biomeIndex[idx] = 3; // misty_saltmarsh
        grid.elevation[idx] = 1.1;
        grid.moisture[idx] = 0.85;
        grid.moveCost[idx] = 4;
      } else if (tx >= cx + 6 && ty <= cy - 6) {
        grid.terrainId[idx] = TerrainId.ORCHARD_FLOOR;
        grid.biomeIndex[idx] = 5; // cinder_orchard
        grid.elevation[idx] = 3.2;
        grid.moveCost[idx] = MOVE_COST_NORMAL;
      } else if (ty <= cy - 9) {
        grid.terrainId[idx] = TerrainId.GRAVEYARD_TURF;
        grid.biomeIndex[idx] = 4; // moonlit_graveyard
        grid.elevation[idx] = 2.8;
        grid.moveCost[idx] = MOVE_COST_NORMAL;
      } else {
        grid.terrainId[idx] = TerrainId.PINE_MOSS;
        grid.biomeIndex[idx] = 1; // whispering_pine_woods
        grid.elevation[idx] = 2.2;
        grid.canopyDensity[idx] = distFromCenter > 6 ? 180 : 40;
        grid.moveCost[idx] = MOVE_COST_NORMAL;
      }

      // Carve a freshwater stream & pond running east of the Cabin plateau
      if (tx === cx + 6 && ty >= cy - 5 && ty <= cy + 8) {
        grid.terrainId[idx] =
          ty >= cy + 2 && ty <= cy + 4 ? TerrainId.FRESHWATER_POND : TerrainId.FRESHWATER_STREAM;
        grid.waterDepth[idx] = ty >= cy + 2 && ty <= cy + 4 ? 0.65 : 0.2;
        grid.moisture[idx] = 1.0;
        grid.wetness[idx] = 1.0;
        grid.moveCost[idx] =
          grid.waterDepth[idx] < 0.25 ? MOVE_COST_SHALLOW_FORD : MOVE_COST_IMPASSABLE;
      }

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

  // Carve a rich 5-zone subterranean cavern beneath the central & NW highland
  const carveRoom = (rx: number, ry: number, rad: number, biomeIdx: number): void => {
    for (let y = ry - rad; y <= ry + rad; y++) {
      for (let x = rx - rad; x <= rx + rad; x++) {
        if (x < 2 || y < 2 || x >= width - 2 || y >= height - 2) continue;
        if ((x - rx) * (x - rx) + (y - ry) * (y - ry) <= rad * rad) {
          const idx = y * width + x;
          cavern.solid[idx] = 0;
          cavern.biomeIndex[idx] = biomeIdx;
          cavern.floorY[idx] = -6.0;
          cavern.ceilingY[idx] = biomeIdx === 4 || biomeIdx === 5 ? 5.2 : 3.8;
          cavern.moveCost[idx] = MOVE_COST_NORMAL;
          if (biomeIdx === 3) {
            cavern.waterDepth[idx] = 0.35;
          }
        }
      }
    }
  };

  // Rooms: 1=crystal_grotto, 2=mycelium_hollow, 3=thermal_spring, 4=bat_roost, 5=deepheart_sanctum
  carveRoom(cx - 10, cy - 6, 4, 1); // crystal_grotto (portal 1 near here)
  carveRoom(cx - 4, cy - 10, 4, 2); // mycelium_hollow
  carveRoom(cx - 10, cy - 13, 4, 3); // thermal_spring
  carveRoom(cx + 8, cy - 10, 4, 4); // bat_roost (portal 2 near here)
  carveRoom(cx - 14, cy - 14, 4, 5); // deepheart_sanctum

  // Connect rooms via corridor
  for (let x = cx - 14; x <= cx + 8; x++) {
    const idx = (cy - 10) * width + x;
    cavern.solid[idx] = 0;
    if (cavern.biomeIndex[idx] === 0) cavern.biomeIndex[idx] = 1;
    cavern.moveCost[idx] = MOVE_COST_NORMAL;
  }

  const portals: CavePortal[] = [
    {
      id: 1,
      name: 'Crystal Arch Cavern',
      surfaceTx: cx - 10,
      surfaceTy: cy - 6,
      surfaceExitTx: cx - 9,
      surfaceExitTy: cy - 5,
      cavernTx: cx - 10,
      cavernTy: cy - 6,
      facingAngle: 0.78,
      cavernBiome: 'crystal_grotto',
      discovered: false,
    },
    {
      id: 2,
      name: 'Duskwing Roost Mouth',
      surfaceTx: cx + 8,
      surfaceTy: cy - 10,
      surfaceExitTx: cx + 8,
      surfaceExitTy: cy - 9,
      cavernTx: cx + 8,
      cavernTy: cy - 10,
      facingAngle: 1.57,
      cavernBiome: 'bat_roost',
      discovered: false,
    },
  ];

  for (const p of portals) {
    grid.cavePortalAt[p.surfaceTy * width + p.surfaceTx] = p.id;
    cavern.portalAt[p.cavernTy * width + p.cavernTx] = p.id;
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
    { shrineId: 'deepheart_sanctum', tx: cx - 14, ty: cy - 14, biomeId: 'obsidian_crags', layer: 1 },
  ];

  const initialObstacles: GeneratedObstaclePlacement[] = [
    { tx: cx - 5, ty: cy - 3, kind: 'pine_tree', hp: 2, layer: 0 },
    { tx: cx + 5, ty: cy - 3, kind: 'autumn_maple', hp: 2, layer: 0 },
    { tx: cx - 5, ty: cy + 4, kind: 'stone_boulder', hp: 3, layer: 0 },
    { tx: cx - 11, ty: cy - 7, kind: 'witchstone_vein', hp: 4, layer: 1 },
    { tx: cx - 4, ty: cy - 11, kind: 'glowcap_cluster', hp: 1, layer: 1 },
    { tx: cx - 9, ty: cy - 12, kind: 'stalagmite', hp: 3, layer: 1 },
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
    waterfalls: [{ tx: cx + 6, ty: cy - 2, topY: 3.5, bottomY: 1.8, dirX: 0, dirY: 1 }],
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
      if (!world.inBounds(tx, ty)) return false;
      const t = grid.terrainId[ty * width + tx];
      return t >= TerrainId.SHOALS_BEACH && t !== TerrainId.CLIFF_ROCK && grid.moveCost[ty * width + tx] < MOVE_COST_IMPASSABLE;
    },
    isWalkableOnLayer(tx, ty, layer: WorldLayer) {
      if (!world.inBounds(tx, ty)) return false;
      if (layer === 1) {
        const idx = ty * width + tx;
        return cavern.solid[idx] === 0 && cavern.moveCost[idx] < MOVE_COST_IMPASSABLE;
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
      if ((flags & DIRTY_FOG) !== 0) grid.seaFogVersion++;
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
      if (!world.inBounds(tx, ty)) return;
      grid.moveCost[ty * width + tx] = cost;
      world.markChunkDirty(tx, ty, DIRTY_NAV);
    },
    updateMoveCostOnLayer(tx, ty, layer, cost) {
      if (!world.inBounds(tx, ty)) return;
      if (layer === 1) {
        cavern.moveCost[ty * width + tx] = cost;
        world.markCavernDirty(tx, ty);
      } else {
        world.updateMoveCostAt(tx, ty, cost);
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
        const t = grid.terrainId[i];
        const isLand = t >= TerrainId.SHOALS_BEACH;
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
      let changed = false;
      for (let i = 0; i < size; i++) {
        const isOcean = grid.terrainId[i] <= TerrainId.SHALLOW_WATER;
        const prev = grid.seaFogCurr[i];
        let next = prev;
        if (isDaytime) {
          next = Math.max(0, prev - 0.35 * dtFog);
        } else if (peacefulOffshoreOnly) {
          next = isOcean ? 0.45 : 0;
        } else if (isOcean) {
          next = nightIntensity;
        } else {
          const target = Math.max(0, nightIntensity - grid.wardStrength[i] * 0.9);
          next = Math.min(1, prev + (target - prev) * 0.45 * dtFog);
        }
        if (next !== prev) changed = true;
        grid.seaFogCurr[i] = next;
      }
      if (changed) grid.seaFogVersion++;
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
    sampleFlowInto(wx, wy, out: FlowSample) {
      const dx = cx + 0.5 - wx;
      const dy = cy + 0.5 - wy;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.001) {
        out.vx = 0;
        out.vy = 0;
        out.dist = 0;
        return;
      }
      out.vx = dx / dist;
      out.vy = dy / dist;
      out.dist = dist;
    },
    sampleFlow(wx, wy) {
      const out: FlowSample = { vx: 0, vy: 0, dist: 0 };
      world.sampleFlowInto(wx, wy, out);
      return out;
    },
    requestPath(startTx, startTy, goalTx, goalTy, startLayer = 0) {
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

function ok(): CommandResult {
  return { ok: true, reason: 'ok' };
}

function createLivingEngineBundle(overrides?: Partial<SimSystemBundle>): SimSystemBundle {
  return {
    stepTime,
    onDayStart,
    resolveDawn,
    ringDuskBell,
    dismissDawnSummary,
    stepWeather2Hz,
    setWeatherOverride,
    stepChemistry2Hz,
    stepChemistry1Hz,
    igniteBrushfire,
    douseFire,
    terraformTile,
    setSandboxRules,
    leaveWildlifeOffering,
    stepWildlife10Hz,
    stepFlora1Hz,
    spookWildlifeNear,
    setActiveLayer,
    discoverCavePortal,
    forageCavernNode,
    stepCavern1Hz,
    stepFog,

    // Lightweight no-op town/combat stubs for isolated living-world testing
    computeOnboardingPointer: () => null,
    tendTile: () => ok(),
    clearObstacle: () => ok(),
    buySeed: () => ok(),
    stepFarmingDaily: () => 0,
    placeBuilding: () => ok(),
    upgradeBuilding: () => ok(),
    repairBuilding: () => ok(),
    salvageBuilding: () => ok(),
    setTowerTargeting: () => ok(),
    stepBuildingAutoRepair: () => 0,
    stepEconomy1Hz: () => {},
    stokeHearth: () => ok(),
    upgradeCabin: () => ok(),
    craftRecipe: () => ok(),
    useCraftedItem: () => ok(),
    stepVillagers: () => {},
    stepUtilityAi,
    stepSocialMemory1Hz,
    grantMoodlet,
    learnRumorFromVillager,
    checkVillagerWishes,
    stepEmergentEvents1Hz,
    acceptPeddlerOffer,
    setActiveEventDebug,
    welcomeVisitor: () => ok(),
    assignVillagerJob: () => ok(),
    assignVillagerHome: () => ok(),
    stepSchedules: () => {},
    stepRelationships1Hz: () => {},
    chatVillager: () => ok(),
    giftVillager: () => ok(),
    completeFavor: () => ok(),
    stepPets: () => {},
    petCompanion: () => ok(),
    treatCompanion: () => ok(),
    adoptPet: () => ok(),
    stepOnboarding: () => {},
    skipOnboarding: () => ok(),
    restartOnboarding: () => ok(),
    stepProgression1Hz: () => {},
    cleanseShrine: () => ok(),
    useShrineBlessing: () => ok(),
    lightGrandLighthouse: () => ok(),
    buildWaveForecast: (state) => {
      const f = {
        nightNumber: state.day,
        moonModifier: state.moonModifier,
        totalEnemies: 0,
        hasBoss: false,
        sectors: [],
      };
      state.waveForecast = f;
      return f;
    },
    startNightWave: () => {},
    stepCombat: () => {},
    castHearthSpark: () => ok(),
    collectDropsNear: () => ok(),
    ...overrides,
  };
}

function makeTestEngine(
  seed = 'REV4-LIVING',
  overrides?: Partial<SimSystemBundle>,
  opts?: { difficulty?: 'cozy_breeze' | 'standard_hearth' | 'spooky_challenge'; peacefulMode?: boolean },
) {
  const world = createRev4LivingTestWorld(64, 64, seed);
  const state = createInitialSimState(world, DEFAULT_CONTENT, {
    seed,
    mapSize: 64,
    difficulty: opts?.difficulty ?? 'standard_hearth',
    peacefulMode: opts?.peacefulMode ?? false,
    startPreset: 'lone_cabin',
  });
  state.paused = false;
  const bus = new SimulationEventBus();
  const systems = createLivingEngineBundle(overrides);
  const engine = new SimulationEngine(state, DEFAULT_CONTENT, systems, bus);
  return { world, state, bus, engine };
}

describe('Rev 4.0 Living World: Weather, Autonomous Ecology, Caverns & Engine Fixes', () => {
  it('initializes SimState v5 with both surface and subterranean obstacles/shrines and all 7 wildlife guilds at Tick 0', () => {
    const { state } = makeTestEngine('INIT-V4');

    expect(state.saveVersion).toBe(5);
    expect(state.activeLayer).toBe(0);
    expect(state.weather.current).toBe('golden_autumn');
    expect(state.weather.pressureHpa).toBe(1022);
    expect(state.weather.overrideWeather).toBeNull();
    expect(state.buffs.frostwardDaysLeft).toBe(0);
    expect(state.buffs.deepheartShieldToday).toBe(false);

    // Shrines span both Layer 0 (8 surface landmarks) and Layer 1 (Deepheart Sanctum)
    const surfaceShrines = Array.from(state.shrines.values()).filter((s) => s.layer === 0);
    const cavernShrines = Array.from(state.shrines.values()).filter((s) => s.layer === 1);
    expect(surfaceShrines.length).toBe(8);
    expect(cavernShrines.map((s) => s.shrineId)).toEqual(['deepheart_sanctum']);

    // Obstacles span both Layer 0 and Layer 1 (Witchstone veins, stalagmites, Glowcap clusters)
    const layer0Obs = Array.from(state.obstacles.values()).filter((o) => o.layer === 0);
    const layer1Obs = Array.from(state.obstacles.values()).filter((o) => o.layer === 1);
    expect(layer0Obs.length).toBeGreaterThanOrEqual(3);
    expect(layer1Obs.length).toBeGreaterThanOrEqual(3);
    expect(layer1Obs.some((o) => o.kind === 'witchstone_vein')).toBe(true);
    expect(layer1Obs.some((o) => o.kind === 'glowcap_cluster')).toBe(true);
    expect(layer1Obs.some((o) => o.kind === 'stalagmite')).toBe(true);

    // All 7 autonomous wildlife guilds populated at Tick 0 (including Rev 5.0 wild_fox!)
    const countsByKind = new Map<string, number>();
    for (const w of state.wildlife.values()) {
      countsByKind.set(w.kind, (countsByKind.get(w.kind) ?? 0) + 1);
    }
    expect(countsByKind.get('autumn_deer') ?? 0).toBeGreaterThanOrEqual(9);
    expect(countsByKind.get('island_crow') ?? 0).toBeGreaterThanOrEqual(6);
    expect(countsByKind.get('twilight_owl') ?? 0).toBeGreaterThanOrEqual(4);
    expect(countsByKind.get('shore_crab') ?? 0).toBeGreaterThanOrEqual(6);
    expect(countsByKind.get('stream_fish') ?? 0).toBeGreaterThanOrEqual(6);
    expect(countsByKind.get('cavern_bat') ?? 0).toBeGreaterThanOrEqual(16);
    expect(countsByKind.get('wild_fox') ?? 0).toBeGreaterThanOrEqual(4);

    // Verify standard 80x80 island scales into the 80-120 autonomous ambient wildlife target
    const world80 = createRev4LivingTestWorld(80, 80, 'BUDGET-80');
    const state80 = createInitialSimState(world80, DEFAULT_CONTENT, {
      seed: 'BUDGET-80',
      mapSize: 80,
      difficulty: 'standard_hearth',
      peacefulMode: false,
      startPreset: 'lone_cabin',
    });
    expect(state80.wildlife.size).toBeGreaterThanOrEqual(80);
    expect(state80.wildlife.size).toBeLessThanOrEqual(120);

    // Both surface and cavern light emitters present in cachedStaticLights
    expect(state.cachedStaticLights.some((l) => l.layer === 0)).toBe(true);
    expect(state.cachedStaticLights.some((l) => l.layer === 1)).toBe(true);
  });

  it('enforces Day-1 Golden Autumn guarantee, Cozy Fairness thunderstorm gating, and smooth weather transitions', () => {
    const { state, bus, engine } = makeTestEngine('WEATHER-FAIRNESS');

    // Day 1 stays crisp Golden Autumn even across many 2 Hz ticks
    for (let i = 0; i < 80; i++) {
      stepWeather2Hz(state, DEFAULT_CONTENT, bus, 0.5);
    }
    expect(state.weather.current).toBe('golden_autumn');
    expect(isThunderstormAllowed(state)).toBe(false);

    // Day 2 still forbids Thunderstorm
    state.day = 2;
    expect(isThunderstormAllowed(state)).toBe(false);

    // Day 10 Blood Moon forbids Thunderstorm in Cozy/Standard, allows in Spooky Challenge
    state.day = 10;
    state.moonModifier = 'blood_moon';
    state.difficulty = 'standard_hearth';
    expect(isThunderstormAllowed(state)).toBe(false);
    state.difficulty = 'cozy_breeze';
    expect(isThunderstormAllowed(state)).toBe(false);
    state.difficulty = 'spooky_challenge';
    expect(isThunderstormAllowed(state)).toBe(true);

    // Unified sea_squall Moon Modifier drives organic coastal_mist / leaf_gale transition
    state.day = 9;
    state.difficulty = 'standard_hearth';
    state.moonModifier = computeMoonModifierForDay(9, false, false, 2);
    expect(state.moonModifier).toBe('sea_squall');

    const weatherEvents: Array<{ prev: string; next: string }> = [];
    bus.on('weather:changed', (ev) => weatherEvents.push({ prev: ev.prev, next: ev.next }));

    let sawMidCrossfade = false;
    for (let i = 0; i < 120; i++) {
      stepWeather2Hz(state, DEFAULT_CONTENT, bus, 0.5);
      if (state.weather.transitionProgress > 0 && state.weather.transitionProgress < 1) {
        sawMidCrossfade = true;
      }
    }
    expect(sawMidCrossfade).toBe(true);
    expect(['coastal_mist', 'leaf_gale']).toContain(state.weather.current);
    expect(weatherEvents.length).toBeGreaterThanOrEqual(1);

    // SET_WEATHER_OVERRIDE cleanly overrides and clears weather
    const res = engine.dispatch({ type: 'SET_WEATHER_OVERRIDE', weatherId: 'moonlit_frost' });
    expect(res.ok).toBe(true);
    expect(state.weather.current).toBe('moonlit_frost');
    expect(state.weather.frostIntensity).toBeGreaterThan(0.5);

    expect(engine.dispatch({ type: 'SET_WEATHER_OVERRIDE', weatherId: null }).ok).toBe(true);
    expect(state.weather.overrideWeather).toBeNull();
  });

  it('schedules deterministic lightning bolts, sinusoidal lunar tides, rain wetness, altitude temperature lapse, and post-rain flora blooms', () => {
    const { world, state, bus, engine } = makeTestEngine('STORM-FLORA-TIDE');

    // 1. Sinusoidal lunar tide sweeps both low (< 0) and high (> 0) within [-0.35, +0.35]
    let minTide = Infinity;
    let maxTide = -Infinity;
    for (let h = 0; h < 24; h += 0.5) {
      state.clockHour = h;
      stepWeather2Hz(state, DEFAULT_CONTENT, bus, 0.5);
      minTide = Math.min(minTide, state.weather.tideHeight);
      maxTide = Math.max(maxTide, state.weather.tideHeight);
    }
    expect(minTide).toBeGreaterThanOrEqual(-0.35);
    expect(maxTide).toBeLessThanOrEqual(0.35);
    expect(minTide).toBeLessThan(-0.25);
    expect(maxTide).toBeGreaterThan(0.25);

    // 2. Altitude lapse rate (-0.55°C / m): Obsidian peak vs Cabin plateau
    const cabinIdx = world.tileIndex(world.cabinAnchor.tx, world.cabinAnchor.ty);
    const peakIdx = world.tileIndex(20, 20); // NW Obsidian peak ~12m
    expect(world.grid.elevation[peakIdx]).toBeGreaterThan(world.grid.elevation[cabinIdx] + 6);
    expect(world.grid.temperature[peakIdx]).toBeLessThan(world.grid.temperature[cabinIdx] - 3);

    // 3. Thunderstorm triggers lightning bolts + flash decay + wetness rise
    const lightningEvents: Array<{ wx: number; wz: number; distanceFactor: number }> = [];
    bus.on('weather:lightning', (ev) => lightningEvents.push(ev));

    const dryBefore = world.grid.wetness[cabinIdx];
    engine.dispatch({ type: 'SET_WEATHER_OVERRIDE', weatherId: 'thunderstorm' });
    state.weather.lightningCooldown = 0.2;

    let peakFlash = 0;
    for (let t = 0; t < 360; t++) {
      engine.stepFixed(1);
      if (state.weather.lightningFlash > peakFlash) {
        peakFlash = state.weather.lightningFlash;
      }
    }
    expect(lightningEvents.length).toBeGreaterThanOrEqual(1);
    expect(peakFlash).toBeCloseTo(1.0, 2);
    expect(lightningEvents[0].distanceFactor).toBeGreaterThanOrEqual(0);
    expect(lightningEvents[0].distanceFactor).toBeLessThanOrEqual(1);
    expect(world.grid.wetness[cabinIdx]).toBeGreaterThan(dryBefore + 0.3);

    // 4. FloraSystem spawns post-rain wildflowers (layer 0) & cavern glowcaps (layer 1)
    const blooms: Array<{ layer: number; kind: string }> = [];
    bus.on('flora:bloomed', (ev) => blooms.push({ layer: ev.layer, kind: ev.kind }));
    for (let i = 0; i < 45; i++) {
      stepFlora1Hz(state, DEFAULT_CONTENT, bus);
    }
    expect(blooms.some((b) => b.layer === 0 && b.kind === 'wildflower')).toBe(true);
    expect(blooms.some((b) => b.layer === 1 && b.kind === 'glowcap')).toBe(true);

    // 5. Drying in sunny Golden Autumn lowers tile wetness cleanly
    const soakedWetness = world.grid.wetness[cabinIdx];
    engine.dispatch({ type: 'SET_WEATHER_OVERRIDE', weatherId: 'golden_autumn' });
    for (let i = 0; i < 30; i++) {
      stepWeather2Hz(state, DEFAULT_CONTENT, bus, 0.5);
    }
    expect(world.grid.wetness[cabinIdx]).toBeLessThan(soakedWetness);
  });

  it('fixes P1 onDayStart() double-fire bug and separates miasmaVersion from 4 Hz seaFogVersion with elevation channeling & cavern immunity', () => {
    let extraOnDayStartCalls = 0;
    const { world, state, bus, engine } = makeTestEngine('P1-TIME-FOG', {
      onDayStart: (st, content, b) => {
        extraOnDayStartCalls++;
        onDayStart(st, content, b);
      },
      resolveDawn: (st, content, b, survived): DawnSummary => {
        return resolveDawn(st, content, b, survived);
      },
    });

    // Advance into Dawn Summary via Dusk Bell -> Peaceful skip -> Dismiss Dawn Summary
    state.peacefulMode = true;
    expect(engine.dispatch({ type: 'RING_DUSK_BELL' }).ok).toBe(true);
    expect(state.phase).toBe('dusk');
    expect(engine.dispatch({ type: 'RING_DUSK_BELL' }).ok).toBe(true);
    expect(state.phase).toBe('dawn_summary');

    extraOnDayStartCalls = 0;
    let dayPhaseEvents = 0;
    bus.on('phase:changed', (ev) => {
      if (ev.phase === 'day') dayPhaseEvents++;
    });

    const prevDay = state.day;
    const seaFogVerBeforeDismiss = world.grid.seaFogVersion;
    const dismissRes = engine.dispatch({ type: 'DISMISS_DAWN_SUMMARY' });
    expect(dismissRes.ok).toBe(true);
    expect(state.phase).toBe('day');
    expect(state.day).toBe(prevDay + 1);
    // P1 FIX ASSERTION: dismissDawnSummary ran onDayStart() ONCE internally, and engine did NOT fire a 2nd call!
    expect(extraOnDayStartCalls).toBe(0);
    expect(world.grid.seaFogVersion - seaFogVerBeforeDismiss).toBe(1);
    expect(dayPhaseEvents).toBe(1);

    // Also verify stubbed dismissDawnSummary (non-mutating mock) fires systems.onDayStart() EXACTLY ONCE!
    let stubOnDayStartCalls = 0;
    const stubbed = makeTestEngine('P1-TIME-STUB', {
      dismissDawnSummary: (st) =>
        st.phase === 'dawn_summary' ? ok() : { ok: false, reason: 'not_day' },
      onDayStart: (st, content, b) => {
        stubOnDayStartCalls++;
        st.day += 1;
        onDayStart(st, content, b);
      },
    });
    stubbed.state.phase = 'dawn_summary';
    expect(stubbed.engine.dispatch({ type: 'DISMISS_DAWN_SUMMARY' }).ok).toBe(true);
    expect(stubOnDayStartCalls).toBe(1);
    expect(stubbed.state.day).toBe(2);

    // P1 FIX ASSERTION: Night Sea-Fog diffusion bumps ONLY seaFogVersion, never miasmaVersion!
    state.peacefulMode = false;
    state.moonModifier = 'none';
    state.phase = 'night';
    state.wardFieldDirty = false;
    // Freeze miasma so only Sea-Fog updates
    world.grid.wardStrength.fill(0);

    const miasmaVerBefore = world.grid.miasmaVersion;
    const seaFogVerBefore = world.grid.seaFogVersion;
    const cavernVerBefore = world.cavern.cavernVersion;

    // Spy on stepSeaFogDiffusion to verify live weather.windX/windZ advection coupling
    let lastWindX = 0;
    let lastWindZ = 0;
    const origDiffuse = world.stepSeaFogDiffusion.bind(world);
    world.stepSeaFogDiffusion = (dt, intensity, wx, wz, isDay, peaceful) => {
      lastWindX = wx;
      lastWindZ = wz;
      origDiffuse(dt, intensity, wx, wz, isDay, peaceful);
    };

    engine.dispatch({ type: 'SET_WEATHER_OVERRIDE', weatherId: 'leaf_gale' });
    for (let i = 0; i < 8; i++) {
      stepFog(state, DEFAULT_CONTENT, bus, 0.25, true);
    }

    expect(Math.hypot(lastWindX, lastWindZ)).toBeGreaterThan(0.5);
    expect(world.grid.miasmaVersion).toBe(miasmaVerBefore);
    expect(world.grid.seaFogVersion).toBeGreaterThan(seaFogVerBefore);
    // Cavern layer is 100% immune to Sea-Fog
    expect(world.cavern.cavernVersion).toBe(cavernVerBefore);

    // Elevation channeling: high Obsidian peak (>= 4m) holds far less sea-fog than low beach (< 1m)
    const beachIdx = world.tileIndex(5, 32);
    const peakIdx = world.tileIndex(20, 20);
    expect(world.grid.seaFogCurr[peakIdx]).toBeLessThan(world.grid.seaFogCurr[beachIdx]);

    // Crystal Lens adds +2 range and pierces coastal_mist/thunderstorm beacon dimming
    const bId = state.nextEntityId++;
    const beacon: BuildingEntity = {
      id: bId,
      defId: 'hearth_beacon',
      tx: 34,
      ty: 32,
      width: 1,
      height: 1,
      layer: 0,
      level: 1,
      hp: 110,
      maxHp: 110,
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
    state.buildings.set(bId, beacon);
    engine.dispatch({ type: 'SET_WEATHER_OVERRIDE', weatherId: 'thunderstorm' });
    const unlensed = collectWardEmitters(state, DEFAULT_CONTENT).find(
      (e) => e.x === 34.5 && e.y === 32.5,
    )!;
    beacon.crystalLensInstalled = true;
    const lensed = collectWardEmitters(state, DEFAULT_CONTENT).find(
      (e) => e.x === 34.5 && e.y === 32.5,
    )!;
    expect(lensed.radius).toBeGreaterThanOrEqual(unlensed.radius + 3);
  });

  it('simulates all 6 autonomous wildlife guilds (deer shelter/spook, crows/owls, tidal crabs, leaping fish, dusk cavern bats)', () => {
    const { state, bus, engine } = makeTestEngine('WILDLIFE-GUILDS');

    // 1. Shore crabs emerge at low tide and burrow at high tide / storm
    state.weather.tideHeight = -0.25;
    engine.dispatch({ type: 'SET_WEATHER_OVERRIDE', weatherId: 'golden_autumn' });
    for (let i = 0; i < 30; i++) {
      stepWildlife10Hz(state, DEFAULT_CONTENT, bus, 0.1, -1);
    }
    const crabs = Array.from(state.wildlife.values()).filter((w) => w.kind === 'shore_crab');
    expect(crabs.some((c) => c.state === 'roam' || c.state === 'emerge')).toBe(true);

    state.weather.tideHeight = 0.25;
    stepWildlife10Hz(state, DEFAULT_CONTENT, bus, 0.1, -1);
    expect(crabs.every((c) => c.state === 'burrow')).toBe(true);

    // 2. Owls roost by day (11:00) and glide ('soar') at Dusk (18:30)
    const owls = Array.from(state.wildlife.values()).filter((w) => w.kind === 'twilight_owl');
    state.clockHour = 11.0;
    for (let i = 0; i < 30; i++) stepWildlife10Hz(state, DEFAULT_CONTENT, bus, 0.1, -1);
    expect(owls.every((o) => o.state === 'perch')).toBe(true);

    state.clockHour = 18.5;
    for (let i = 0; i < 40; i++) stepWildlife10Hz(state, DEFAULT_CONTENT, bus, 0.1, -1);
    expect(owls.some((o) => o.state === 'soar' && o.z >= 3.5)).toBe(true);

    // 3. Stream fish leap (z > 0) during drizzle
    engine.dispatch({ type: 'SET_WEATHER_OVERRIDE', weatherId: 'autumn_drizzle' });
    let sawFishLeap = false;
    for (let i = 0; i < 120; i++) {
      stepWildlife10Hz(state, DEFAULT_CONTENT, bus, 0.1, -1);
      for (const w of state.wildlife.values()) {
        if (w.kind === 'stream_fish' && w.state === 'leap' && w.z > 0) {
          sawFishLeap = true;
        }
      }
    }
    expect(sawFishLeap).toBe(true);

    // 4. Deer shelter during thunderstorm & spook gently on spookWildlifeNear
    engine.dispatch({ type: 'SET_WEATHER_OVERRIDE', weatherId: 'thunderstorm' });
    for (let i = 0; i < 60; i++) stepWildlife10Hz(state, DEFAULT_CONTENT, bus, 0.1, -1);
    const deer = Array.from(state.wildlife.values()).filter((w) => w.kind === 'autumn_deer');
    expect(deer.some((d) => d.state === 'shelter')).toBe(true);

    let spookedEvents = 0;
    bus.on('wildlife:spooked', () => spookedEvents++);
    spookWildlifeNear(state, bus, deer[0].x, deer[0].y, 5, 0);
    expect(spookedEvents).toBeGreaterThanOrEqual(1);

    // 5. Cavern bats roost on layer 1 by day, stream out through CavePortals onto layer 0 at Dusk, and return at Dawn!
    engine.dispatch({ type: 'SET_WEATHER_OVERRIDE', weatherId: 'golden_autumn' });
    const bats = Array.from(state.wildlife.values()).filter((w) => w.kind === 'cavern_bat');
    expect(bats.every((b) => b.layer === 1)).toBe(true);

    state.clockHour = 18.2;
    for (let i = 0; i < 120; i++) {
      stepWildlife10Hz(state, DEFAULT_CONTENT, bus, 0.1, -1);
    }
    expect(bats.some((b) => b.layer === 0 && b.state === 'soar')).toBe(true);

    // Return to cavern at Dawn
    state.clockHour = 7.5;
    for (let i = 0; i < 160; i++) {
      stepWildlife10Hz(state, DEFAULT_CONTENT, bus, 0.1, -1);
    }
    expect(bats.every((b) => b.layer === 1)).toBe(true);
  });

  it('handles cave portal discovery, layer toggling, cavern foraging, cavern lighting, Thermal Spring warmth, and Deepheart Sanctum blessing', () => {
    const { world, state, bus, engine } = makeTestEngine('CAVERNS-DEEPHEART');

    // Cannot dive into Cavern before any CavePortal is discovered
    const blockedDive = engine.dispatch({ type: 'SET_ACTIVE_LAYER', layer: 1 });
    expect(blockedDive.ok).toBe(false);
    expect(blockedDive.reason).toBe('portal_undiscovered');

    // Auto-discovery spots Portal 1 when reclaimed land is within 4 tiles
    const p1 = world.portals[0];
    world.grid.islandMiasma[world.tileIndex(p1.surfaceTx + 2, p1.surfaceTy)] = 0;
    const portalEvents: number[] = [];
    bus.on('cavern:portalDiscovered', (ev) => portalEvents.push(ev.portalId));

    stepCavern1Hz(state, DEFAULT_CONTENT, bus);
    expect(p1.discovered).toBe(true);
    expect(state.discoveredPortalsCount).toBeGreaterThanOrEqual(1);
    expect(portalEvents).toContain(1);

    // Explicit SET_ACTIVE_LAYER(1) now succeeds and emits cavern:layerChanged
    let lastLayer = -1;
    bus.on('cavern:layerChanged', (ev) => {
      lastLayer = ev.layer;
    });
    expect(engine.dispatch({ type: 'SET_ACTIVE_LAYER', layer: 1, portalId: 1 }).ok).toBe(true);
    expect(state.activeLayer).toBe(1);
    expect(lastLayer).toBe(1);

    // Forage wild subterranean Glowcap cluster (grants glowcap_mushroom + embers + spore seed!)
    const glowcapObs = Array.from(state.obstacles.values()).find(
      (o) => o.layer === 1 && o.kind === 'glowcap_cluster',
    )!;
    const prevMushrooms = state.wallet.glowcap_mushroom;
    const prevSeeds = state.seeds.glowcap_mushroom;
    const forageRes = engine.dispatch({
      type: 'FORAGE_CAVERN_NODE',
      tx: glowcapObs.tx,
      ty: glowcapObs.ty,
    });
    expect(forageRes.ok).toBe(true);
    expect(state.wallet.glowcap_mushroom).toBeGreaterThan(prevMushrooms);
    expect(state.seeds.glowcap_mushroom).toBe(prevSeeds + 1);
    expect(world.cavern.obstacleAt[world.tileIndex(glowcapObs.tx, glowcapObs.ty)]).toBe(0);

    // Multi-hit mining of subterranean Witchstone vein grants stone + witchstone upon depletion
    const veinObs = Array.from(state.obstacles.values()).find(
      (o) => o.layer === 1 && o.kind === 'witchstone_vein',
    )!;
    const wsBefore = state.wallet.witchstone;
    const stoneBefore = state.wallet.stone;
    for (let hit = 0; hit < veinObs.maxHp; hit++) {
      expect(
        engine.dispatch({ type: 'FORAGE_CAVERN_NODE', tx: veinObs.tx, ty: veinObs.ty }).ok,
      ).toBe(true);
    }
    expect(state.wallet.witchstone).toBe(wsBefore + 2);
    expect(state.wallet.stone).toBe(stoneBefore + 3);
    expect(world.cavern.obstacleAt[world.tileIndex(veinObs.tx, veinObs.ty)]).toBe(0);

    // Placing a Cavern Crystal Lantern illuminates cavern.lightField significantly
    const lanternTx = p1.cavernTx + 1;
    const lanternTy = p1.cavernTy;
    const idx = world.tileIndex(lanternTx, lanternTy);
    const lightBefore = world.cavern.lightField[idx];
    const lId = state.nextEntityId++;
    state.buildings.set(lId, {
      id: lId,
      defId: 'cavern_lantern',
      tx: lanternTx,
      ty: lanternTy,
      width: 1,
      height: 1,
      layer: 1,
      level: 1,
      hp: 110,
      maxHp: 110,
      ruined: false,
      constructionProgress: 1,
      overbright: false,
      cooldown: 0,
      lastAngle: 0,
      pulseTimer: 0,
      targeting: 'closest',
      assignedVillagerIds: [],
    });
    recomputeCavernLightField(state, DEFAULT_CONTENT);
    expect(world.cavern.lightField[idx]).toBeGreaterThan(lightBefore + 0.5);

    // Thermal Spring warms villagers inside layer 1 thermal_spring chamber
    const vId = state.nextEntityId++;
    const villager: VillagerEntity = {
      id: vId,
      archetypeId: 'petra_slate',
      name: 'Petra',
      title: 'Stone Mason',
      visualVariant: 0,
      traits: ['steadfast', 'sturdy'],
      preferredJob: 'stone_mason',
      favoriteGift: 'stone',
      layer: 1,
      x: 22.5, // Inside thermal_spring room (cx-10=22, cy-13=19)
      y: 19.5,
      prevX: 22.5,
      prevY: 19.5,
      facingX: 1,
      homeId: null,
      jobId: 'stone_mason',
      workplaceId: null,
      scheduleBlock: 'morning_shift',
      taskKind: 'shelter',
      taskTargetX: 22.5,
      taskTargetY: 19.5,
      taskTimer: 0,
      activePath: [],
      pathIndex: 0,
      pendingPath: null,
      reservedKey: null,
      indoors: false,
      wearingCloak: false,
      shelteredInCave: true,
      warmth: 50,
      rest: 50,
      social: 60,
      mood: 'content',
      spookedTimer: 0,
      needs: {
        warmth: 50,
        nourishment: 80,
        rest: 50,
        belonging: 60,
        craft: 70,
        wonder: 70,
      },
      currentAction: 'warm_by_hearth',
      actionLabel: 'Warming at Thermal Spring',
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
    };
    state.villagers.set(vId, villager);
    stepCavern1Hz(state, DEFAULT_CONTENT, bus);
    expect(villager.warmth).toBeGreaterThan(50);
    expect(villager.rest).toBeGreaterThan(50);

    // Deepheart Crystal Sanctum daily blessing grants +2 Witchstone & Storm Shield
    const dh = state.shrines.get('deepheart_sanctum')!;
    dh.cleansed = true;
    const prevWitchstone = state.wallet.witchstone;
    runDawnDeepheartBlessing(state, DEFAULT_CONTENT, bus);
    expect(state.deepheartCleansed).toBe(true);
    expect(state.buffs.deepheartShieldToday).toBe(true);
    expect(state.wallet.witchstone).toBe(prevWitchstone + 2);
  });

  it('maintains zero-alloc WorldSnapshot reuse, layer-isolated SpatialHashGrid, bitwise deterministic replay, and <= 0.50 ms/tick performance', () => {
    // 1. Zero-allocation WorldSnapshot & lights buffer reuse
    const runA = makeTestEngine('DETERMINISTIC-REPLAY');

    const snap1 = runA.engine.getSnapshot();
    const snap2 = runA.engine.getSnapshot();
    expect(snap1).toBe(snap2);
    expect(snap1.lights).toBe(snap2.lights);

    // 2. Layer-aware SpatialHashGrid indexing (buildings, obstacles, wildlife isolated by layer)
    runA.engine.stepFixed(1);
    const out = new Int32Array(64);
    const surfaceBuildings = runA.engine.spatialHash.queryRadius(
      32,
      32,
      10,
      AGENT_FLAG_BUILDING,
      out,
      0,
    );
    const cavernBuildings = runA.engine.spatialHash.queryRadius(
      32,
      32,
      10,
      AGENT_FLAG_BUILDING,
      out,
      1,
    );
    expect(surfaceBuildings).toBeGreaterThanOrEqual(1);
    expect(cavernBuildings).toBe(0);

    const cavernObs = runA.engine.spatialHash.queryRadius(
      21,
      25,
      12,
      AGENT_FLAG_OBSTACLE,
      out,
      1,
    );
    expect(cavernObs).toBeGreaterThanOrEqual(1);

    const cavernBats = runA.engine.spatialHash.queryRadius(
      40,
      22,
      15,
      AGENT_FLAG_WILDLIFE,
      out,
      1,
    );
    expect(cavernBats).toBeGreaterThanOrEqual(1);

    // 3. Bitwise-identical deterministic replay across 1,200 ticks + Rev 4 commands + perf measurement
    const replayA = makeTestEngine('DETERMINISTIC-REPLAY-PAIR');
    const replayB = makeTestEngine('DETERMINISTIC-REPLAY-PAIR');
    const runScript = (eng: SimulationEngine): number => {
      eng.enqueueCommand({ type: 'DISCOVER_CAVE_PORTAL', portalId: 1 }, 5);
      eng.enqueueCommand({ type: 'SET_ACTIVE_LAYER', layer: 1, portalId: 1 }, 10);
      eng.enqueueCommand({ type: 'SET_WEATHER_OVERRIDE', weatherId: 'thunderstorm' }, 30);
      eng.enqueueCommand({ type: 'SET_ACTIVE_LAYER', layer: 0, portalId: 1 }, 180);
      eng.enqueueCommand({ type: 'SET_WEATHER_OVERRIDE', weatherId: null }, 360);
      eng.stepFixed(1200);
      return eng.getChecksum();
    };

    const startMs = performance.now();
    const hashA = runScript(replayA.engine);
    const elapsedMs = performance.now() - startMs;
    const hashB = runScript(replayB.engine);

    expect(hashA).toBe(hashB);
    expect(elapsedMs / 1200).toBeLessThan(0.5);
  });

  it('integrates cleanly with a real generatorVersion: 4 procedural 80x80 living island (topography, streams, caverns, 80-120 wildlife, <= 0.50 ms/tick)', () => {
    const worldA = createProceduralWorld(
      { seed: 'HOLLOW-REV4-LIVE', width: 80, height: 80, generatorVersion: 4 },
      DEFAULT_CONTENT,
    );
    const worldB = createProceduralWorld(
      { seed: 'HOLLOW-REV4-LIVE', width: 80, height: 80, generatorVersion: 4 },
      DEFAULT_CONTENT,
    );

    const stateA = createInitialSimState(worldA, DEFAULT_CONTENT, {
      seed: 'HOLLOW-REV4-LIVE',
      mapSize: 80,
      difficulty: 'standard_hearth',
      peacefulMode: false,
      startPreset: 'lone_cabin',
    });
    const stateB = createInitialSimState(worldB, DEFAULT_CONTENT, {
      seed: 'HOLLOW-REV4-LIVE',
      mapSize: 80,
      difficulty: 'standard_hearth',
      peacefulMode: false,
      startPreset: 'lone_cabin',
    });
    stateA.paused = false;
    stateB.paused = false;

    expect(stateA.world.portals.length).toBeGreaterThanOrEqual(3);
    expect(stateA.wildlife.size).toBeGreaterThanOrEqual(80);
    expect(stateA.wildlife.size).toBeLessThanOrEqual(120);
    expect(stateA.shrines.has('deepheart_sanctum')).toBe(true);
    expect(Array.from(stateA.obstacles.values()).some((o) => o.layer === 1)).toBe(true);

    const engA = new SimulationEngine(
      stateA,
      DEFAULT_CONTENT,
      createLivingEngineBundle(),
      new SimulationEventBus(),
    );
    const engB = new SimulationEngine(
      stateB,
      DEFAULT_CONTENT,
      createLivingEngineBundle(),
      new SimulationEventBus(),
    );

    const t0 = performance.now();
    engA.stepFixed(600);
    const msPerTick = (performance.now() - t0) / 600;
    engB.stepFixed(600);

    expect(engA.getChecksum()).toBe(engB.getChecksum());
    expect(msPerTick).toBeLessThan(0.5);
  });
});
