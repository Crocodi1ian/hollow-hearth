import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '../src/content/index.ts';
import { SimulationEventBus } from '../src/core/events.ts';
import type { EntityId, TileCoord, WorldLayer } from '../src/core/types.ts';
import { createInitialSimState } from '../src/sim/state.ts';
import {
  placeBuilding,
  repairBuilding,
  salvageBuilding,
  setTowerTargeting,
  stepBuildingAutoRepair,
  upgradeBuilding,
} from '../src/sim/systems/buildingSystem.ts';
import {
  canAfford,
  craftRecipe,
  creditResources,
  recomputeCoziness,
  spendResources,
  stepEconomy1Hz,
  stokeHearth,
  upgradeCabin,
  useCraftedItem,
} from '../src/sim/systems/economySystem.ts';
import {
  buySeed,
  clearObstacle,
  stepCropWeatherHydration1Hz,
  stepFarmingDaily,
  tendTile,
} from '../src/sim/systems/farmingSystem.ts';
import {
  computeOnboardingPointer,
  getContextualWorldHint,
  restartOnboarding,
  skipOnboarding,
  stepOnboarding,
} from '../src/sim/systems/onboardingSystem.ts';
import { petCompanion } from '../src/sim/systems/petSystem.ts';
import {
  cleanseShrine,
  lightGrandLighthouse,
  SHRINE_DISCOVERY_BASE_RADIUS,
  stepProgression1Hz,
  useShrineBlessing,
} from '../src/sim/systems/progressionSystem.ts';
import {
  computeMoonModifierForDay,
  createTownSystems,
  dismissDawnSummary,
  onDayStart,
  resolveDawn,
  ringDuskBell,
  stepTime,
} from '../src/sim/systems/timeSystem.ts';
import { assignVillagerJob, spawnVillagerFromArchetype } from '../src/sim/systems/villagerSystem.ts';
import type { SimState } from '../src/sim/types.ts';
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
  MOVE_COST_PATH,
  MOVE_COST_ROUGH,
  MOVE_COST_SHALLOW_FORD,
  MOVE_COST_WALL_BREACH,
  TerrainId,
  TILE_FLAG_PATH,
  TILE_FLAG_RECLAIMED_EVER,
  TILE_FLAG_TILLED,
  type CavePortal,
  type FlowSample,
  type GeneratedObstaclePlacement,
  type GeneratedShrinePlacement,
  type IWorldState,
  type PathWaypoint,
  type WardEmitter,
} from '../src/world/types.ts';

function createFlatTestWorldV4(width = 64, height = 64, seed = 'TOWN-TEST'): IWorldState {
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
        grid.slope[idx] = 0;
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

      // Carve subterranean cavern vaults beneath central island
      if (Math.abs(tx - cx) <= 16 && Math.abs(ty - cy) <= 16) {
        cavern.solid[idx] = 0;
        cavern.floorY[idx] = -6.0;
        cavern.ceilingY[idx] = 4.0;
        cavern.moveCost[idx] = MOVE_COST_NORMAL;
        cavern.biomeIndex[idx] = tx < cx ? 2 : ty >= cy + 8 ? 3 : 1; // mycelium / thermal / crystal
        cavern.lightField[idx] = 0.45;
      }
    }
  }

  const portals: CavePortal[] = [
    {
      id: 1,
      name: 'Crystal Hollow Arch',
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
      const idx = ty * width + tx;
      const t = grid.terrainId[idx];
      if (t === TerrainId.FRESHWATER_STREAM) return grid.waterDepth[idx] < 0.25;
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
        if (!portal) {
          return { id: nextPathId++, status: 'failed', waypoints: [] };
        }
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

function makeTestContext(options?: {
  seed?: string;
  peacefulMode?: boolean;
  startPreset?: 'lone_cabin' | 'quick_hamlet';
}): { state: SimState; bus: SimulationEventBus } {
  const world = createFlatTestWorldV4(64, 64, options?.seed ?? 'TOWN-TEST');
  const state = createInitialSimState(world, DEFAULT_CONTENT, {
    seed: options?.seed ?? 'TOWN-TEST',
    mapSize: 64,
    difficulty: 'standard_hearth',
    peacefulMode: options?.peacefulMode ?? false,
    startPreset: options?.startPreset ?? 'lone_cabin',
  });
  state.paused = false;
  const bus = new SimulationEventBus();
  return { state, bus };
}

describe('Rev 4.0 Cozy Town Systems (Time, Farming, Building, Economy, Onboarding, Progression)', () => {
  it('exports the complete Town SimSystemBundle slice via createTownSystems()', () => {
    const bundle = createTownSystems();
    expect(Object.keys(bundle).length).toBe(41);
    expect(typeof bundle.stepTime).toBe('function');
    expect(typeof bundle.resolveDawn).toBe('function');
    expect(typeof bundle.lightGrandLighthouse).toBe('function');
  });

  it('drives 24h clock transitions, Lantern Bell, Peaceful mode skip, Moon calendar, and Dawn recovery', () => {
    const { state, bus } = makeTestContext();
    state.clockHour = 6.0;

    // Day advances smoothly toward 17:30 Dusk
    expect(stepTime(state, DEFAULT_CONTENT, bus, 120)).toBe('none');
    expect(state.clockHour).toBeGreaterThan(11);
    expect(stepTime(state, DEFAULT_CONTENT, bus, 130)).toBe('to_dusk');
    expect(state.clockHour).toBe(17.5);

    // Dusk Bell transitions Day -> Dusk cleanly
    state.phase = 'day';
    state.clockHour = 9.0;
    const bellRes = ringDuskBell(state, DEFAULT_CONTENT, bus);
    expect(bellRes.ok).toBe(true);
    expect(state.phase).toBe('dusk');
    expect(state.clockHour).toBe(17.5);

    // Standard Dusk transitions -> 'to_night'
    expect(stepTime(state, DEFAULT_CONTENT, bus, state.duskDurationSeconds + 1)).toBe('to_night');

    // Peaceful Mode skips standard Dusk straight to 'to_dawn'
    state.peacefulMode = true;
    state.phase = 'dusk';
    state.clockHour = 17.5;
    state.phaseElapsed = 0;
    expect(ringDuskBell(state, DEFAULT_CONTENT, bus).ok).toBe(true);
    expect(state.phase).toBe('dusk');
    expect(stepTime(state, DEFAULT_CONTENT, bus, 0.05)).toBe('to_dawn');

    // Voluntary Coastal Raid in Peaceful Mode MUST NOT abort while waveQueue or enemies are active
    state.phase = 'night';
    state.clockHour = 19.5;
    state.phaseElapsed = 0;
    state.nightStats.elapsed = 0;
    state.waveQueue.push({ delay: 2, enemyDefId: 'fog_wisp', sectorIdx: 0, spawnTileIdx: 10 });
    expect(stepTime(state, DEFAULT_CONTENT, bus, 0.5)).toBe('none');
    expect(state.nightStats.elapsed).toBe(0);
    state.waveQueue.length = 0;
    expect(stepTime(state, DEFAULT_CONTENT, bus, 0.6)).toBe('to_dawn');

    // Moon Modifier calendar across standard, Harvest Moon, Sea-Squall, Blood Moon, Festival, Peaceful
    expect(computeMoonModifierForDay(1, false, false, 0)).toBe('none');
    expect(computeMoonModifierForDay(5, false, false, 1)).toBe('harvest_moon');
    expect(computeMoonModifierForDay(9, false, false, 2)).toBe('sea_squall');
    expect(computeMoonModifierForDay(10, false, false, 2)).toBe('blood_moon');
    expect(computeMoonModifierForDay(3, false, true, 1)).toBe('all_hallows');
    expect(computeMoonModifierForDay(10, true, false, 3)).toBe('peaceful_autumn');

    // Zero-punishment Snuffed Hearth recovery + Sea-Fog clearance + drop rescue
    state.peacefulMode = false;
    const cabin = state.buildings.get(state.cabinBuildingId)!;
    cabin.hp = 0;
    cabin.ruined = true;
    state.cabinWarmth = 5;
    state.world.grid.seaFogCurr.fill(0.8);
    state.drops.set(999, {
      id: 999,
      layer: 0,
      x: 32,
      y: 32,
      embers: 14,
      timber: 3,
      stone: 2,
      witchstone: 1,
      age: 1,
    });
    const embersBefore = state.wallet.embers;
    let phaseChangedCount = 0;
    const unsubPhase = bus.on('phase:changed', () => {
      phaseChangedCount++;
    });
    const summary = resolveDawn(state, DEFAULT_CONTENT, bus, false);
    unsubPhase();
    expect(phaseChangedCount).toBe(0);
    expect(summary.survived).toBe(false);
    expect(state.phase).toBe('dawn_summary');
    expect(cabin.ruined).toBe(false);
    expect(cabin.hp).toBeGreaterThanOrEqual(Math.ceil(cabin.maxHp * 0.5));
    expect(state.cabinWarmth).toBeGreaterThanOrEqual(30);
    expect(state.world.grid.seaFogCurr[0]).toBe(0);
    expect(state.wallet.embers).toBeGreaterThanOrEqual(embersBefore + 14);
    expect(state.wallet.witchstone).toBeGreaterThanOrEqual(1);

    // Dismissing Dawn Summary advances day cleanly and runs onDayStart
    const dismissRes = dismissDawnSummary(state, DEFAULT_CONTENT, bus);
    expect(dismissRes.ok).toBe(true);
    expect(state.day).toBe(2);
    expect(state.phase).toBe('day');
    expect(state.lastDawnSummary).toBeNull();
    onDayStart(state, DEFAULT_CONTENT, bus);
    expect(state.day).toBe(2);
  });

  it('supports 0-energy farming across all 8 crops, weather rain/stream auto-watering, Frostleaf highland 2x bonus, Frost Chill, and subterranean Glowcap Shrooms', () => {
    const { state, bus } = makeTestContext();
    const cx = Math.floor(state.world.grid.width / 2);
    const cy = Math.floor(state.world.grid.height / 2);

    const harvestedEvents: Array<{ cropId: string; doubled: boolean; embers: number }> = [];
    const wateredEvents: Array<{ tx: number; ty: number; byRain?: boolean }> = [];
    bus.on('crop:harvested', (ev) => harvestedEvents.push(ev));
    bus.on('crop:watered', (ev) => wateredEvents.push(ev));

    // Starter plot 0 has a ripe watered Cinder Pumpkin -> immediate 2x harvest!
    const starterPlot = state.world.starterPlots[0];
    expect(tendTile(state, DEFAULT_CONTENT, bus, starterPlot.tx, starterPlot.ty).ok).toBe(true);
    expect(harvestedEvents[0].cropId).toBe('cinder_pumpkin');
    expect(harvestedEvents[0].doubled).toBe(true);
    expect(harvestedEvents[0].embers).toBe(16);

    // Buy seeds for all crops (6 Rev 3 + 2 Rev 4)
    state.wallet.embers = 600;
    expect(buySeed(state, DEFAULT_CONTENT, bus, 'moonbloom', 2).ok).toBe(true);
    expect(buySeed(state, DEFAULT_CONTENT, bus, 'cinder_apple', 1).ok).toBe(true);
    expect(buySeed(state, DEFAULT_CONTENT, bus, 'salt_lavender', 1).ok).toBe(true);
    expect(buySeed(state, DEFAULT_CONTENT, bus, 'frostleaf_mint', 2).ok).toBe(true);
    expect(buySeed(state, DEFAULT_CONTENT, bus, 'glowcap_mushroom', 2).ok).toBe(true);

    // Mark tile (cx + 2, cy + 3) as Pumpkin Patch Hollow (biomeIndex = 2) for +25% growth speed
    const hollowTx = cx + 2;
    const hollowTy = cy + 3;
    const pineTx = cx + 3;
    const pineTy = cy + 3;
    state.world.grid.biomeIndex[state.world.tileIndex(hollowTx, hollowTy)] = 2;

    expect(tendTile(state, DEFAULT_CONTENT, bus, hollowTx, hollowTy).ok).toBe(true);
    expect(tendTile(state, DEFAULT_CONTENT, bus, hollowTx, hollowTy, 'moonbloom').ok).toBe(true);
    expect(tendTile(state, DEFAULT_CONTENT, bus, hollowTx, hollowTy).ok).toBe(true);

    expect(tendTile(state, DEFAULT_CONTENT, bus, pineTx, pineTy).ok).toBe(true);
    expect(tendTile(state, DEFAULT_CONTENT, bus, pineTx, pineTy, 'moonbloom').ok).toBe(true);

    // Plant perennial Cinder Apple & coastal Salt Lavender
    const appleTx = cx + 4;
    const appleTy = cy + 3;
    const lavTx = cx + 5;
    const lavTy = cy + 3;
    expect(tendTile(state, DEFAULT_CONTENT, bus, appleTx, appleTy).ok).toBe(true);
    expect(tendTile(state, DEFAULT_CONTENT, bus, appleTx, appleTy, 'cinder_apple').ok).toBe(true);
    expect(tendTile(state, DEFAULT_CONTENT, bus, lavTx, lavTy).ok).toBe(true);
    expect(tendTile(state, DEFAULT_CONTENT, bus, lavTx, lavTy, 'salt_lavender').ok).toBe(true);

    // Day 1 overnight growth
    stepFarmingDaily(state, DEFAULT_CONTENT, bus);
    const hollowCrop = state.crops.get(state.world.grid.cropAt[state.world.tileIndex(hollowTx, hollowTy)])!;
    const pineCrop = state.crops.get(state.world.grid.cropAt[state.world.tileIndex(pineTx, pineTy)])!;
    expect(hollowCrop.growth).toBeCloseTo(1.25, 4);
    expect(pineCrop.growth).toBeCloseTo(1.0, 4);

    // Water hollow Moonbloom again on Day 2 to preserve wateredBonus
    expect(tendTile(state, DEFAULT_CONTENT, bus, hollowTx, hollowTy).ok).toBe(true);
    const maturedDay2 = stepFarmingDaily(state, DEFAULT_CONTENT, bus);
    expect(maturedDay2).toBeGreaterThanOrEqual(2);
    expect(tendTile(state, DEFAULT_CONTENT, bus, hollowTx, hollowTy).ok).toBe(true);

    // Harvest Salt Lavender -> sea_salt bonus
    expect(tendTile(state, DEFAULT_CONTENT, bus, lavTx, lavTy).ok).toBe(true);
    expect(state.wallet.sea_salt).toBeGreaterThanOrEqual(1);

    // Harvest perennial Cinder Apple -> stays rooted & regrows in 2 days!
    const appleId = state.world.grid.cropAt[state.world.tileIndex(appleTx, appleTy)];
    expect(tendTile(state, DEFAULT_CONTENT, bus, appleTx, appleTy).ok).toBe(true);
    expect(state.crops.has(appleId)).toBe(true);
    expect(state.crops.get(appleId)!.perennialCooldown).toBe(2);
    stepFarmingDaily(state, DEFAULT_CONTENT, bus);
    stepFarmingDaily(state, DEFAULT_CONTENT, bus);
    expect(state.crops.get(appleId)!.perennialCooldown).toBe(0);
    expect(tendTile(state, DEFAULT_CONTENT, bus, appleTx, appleTy).ok).toBe(true);
    expect(state.wallet.cinder_apple).toBeGreaterThanOrEqual(2);

    // Harvest watered Moonbloom -> doubled + spectral_dust bonus
    expect(tendTile(state, DEFAULT_CONTENT, bus, hollowTx, hollowTy).ok).toBe(true);
    expect(state.wallet.spectral_dust).toBeGreaterThanOrEqual(2);

    // --- Rev 4.0 Weather, Stream, Highland & Subterranean Farming ---
    // 1. Rain auto-watering: plant a dry pumpkin, set rainIntensity = 0.48 -> auto-waters with byRain: true!
    const rainTx = cx - 3;
    const rainTy = cy + 2;
    expect(tendTile(state, DEFAULT_CONTENT, bus, rainTx, rainTy).ok).toBe(true);
    expect(tendTile(state, DEFAULT_CONTENT, bus, rainTx, rainTy, 'cinder_pumpkin').ok).toBe(true);
    const rainCrop = state.crops.get(state.world.grid.cropAt[state.world.tileIndex(rainTx, rainTy)])!;
    expect(rainCrop.wateredToday).toBe(false);
    state.weather.current = 'autumn_drizzle';
    state.weather.rainIntensity = 0.48;
    expect(stepCropWeatherHydration1Hz(state, DEFAULT_CONTENT, bus)).toBeGreaterThanOrEqual(1);
    expect(rainCrop.wateredToday).toBe(true);
    expect(wateredEvents.some((e) => e.tx === rainTx && e.byRain === true)).toBe(true);
    state.weather.current = 'golden_autumn';
    state.weather.rainIntensity = 0;

    // 2. Freshwater stream moisture halo (r <= 3 of waterDepth > 0) passively hydrates nearby crop!
    const streamTx = cx - 7;
    const streamTy = cy + 5;
    const streamIdx = state.world.tileIndex(streamTx, streamTy);
    state.world.grid.terrainId[streamIdx] = TerrainId.FRESHWATER_STREAM;
    state.world.grid.waterDepth[streamIdx] = 0.5;
    const bankTx = cx - 5;
    const bankTy = cy + 5;
    expect(tendTile(state, DEFAULT_CONTENT, bus, bankTx, bankTy).ok).toBe(true);
    expect(tendTile(state, DEFAULT_CONTENT, bus, bankTx, bankTy, 'bone_turnip').ok).toBe(true);
    const bankCrop = state.crops.get(state.world.grid.cropAt[state.world.tileIndex(bankTx, bankTy)])!;
    expect(bankCrop.wateredToday).toBe(false);
    stepCropWeatherHydration1Hz(state, DEFAULT_CONTENT, bus);
    expect(state.world.grid.wetness[state.world.tileIndex(bankTx, bankTy)]).toBeGreaterThanOrEqual(0.55);
    expect(bankCrop.wateredToday).toBe(true);

    // 3. Frostleaf Mint requires highland elev >= 4.5m & gets 2x yield during moonlit_frost!
    expect(tendTile(state, DEFAULT_CONTENT, bus, hollowTx, hollowTy, 'frostleaf_mint').reason).toBe('invalid_terrain');
    const hiTx = cx + 8;
    const hiTy = cy - 8;
    const hiIdx = state.world.tileIndex(hiTx, hiTy);
    state.world.grid.elevation[hiIdx] = 6.0;
    state.world.grid.islandMiasma[hiIdx] = 0;
    expect(tendTile(state, DEFAULT_CONTENT, bus, hiTx, hiTy).ok).toBe(true);
    expect(tendTile(state, DEFAULT_CONTENT, bus, hiTx, hiTy, 'frostleaf_mint').ok).toBe(true);
    const mintCrop = state.crops.get(state.world.grid.cropAt[hiIdx])!;
    mintCrop.growth = 2; // Ripe
    mintCrop.wateredBonus = false;
    state.weather.current = 'moonlit_frost';
    state.weather.frostIntensity = 0.9;
    const mintEmbersBefore = state.wallet.embers;
    expect(tendTile(state, DEFAULT_CONTENT, bus, hiTx, hiTy).ok).toBe(true);
    // Base frostleaf_mint harvestEmbers = 14 -> 2x in moonlit_frost = 28!
    expect(state.wallet.embers - mintEmbersBefore).toBeGreaterThanOrEqual(28);
    expect(state.wallet.frostleaf_mint).toBeGreaterThanOrEqual(2);

    // 4. Highland Frost Chill: unwarded highland crop (elev > 5.0m) grows 15% slower during moonlit_frost!
    const chillTx = cx + 9;
    const chillTy = cy - 8;
    const chillIdx = state.world.tileIndex(chillTx, chillTy);
    state.world.grid.elevation[chillIdx] = 6.5;
    state.world.grid.islandMiasma[chillIdx] = 0;
    state.seeds.cinder_pumpkin += 2;
    expect(tendTile(state, DEFAULT_CONTENT, bus, chillTx, chillTy).ok).toBe(true);
    expect(tendTile(state, DEFAULT_CONTENT, bus, chillTx, chillTy, 'cinder_pumpkin').ok).toBe(true);
    stepFarmingDaily(state, DEFAULT_CONTENT, bus);
    const chilledCrop = state.crops.get(state.world.grid.cropAt[chillIdx])!;
    expect(chilledCrop.growth).toBeCloseTo(0.85, 3);

    // With Frostward Tea active, Frost Chill is neutralized (full 1.0 growth!)
    state.buffs.frostwardDaysLeft = 2;
    chilledCrop.growth = 0;
    stepFarmingDaily(state, DEFAULT_CONTENT, bus);
    expect(chilledCrop.growth).toBeCloseTo(1.0, 3);
    state.buffs.frostwardDaysLeft = 0;

    // 5. Subterranean Glowcap Shroom: wrong_layer on surface, self-hydrating & Frost-immune on layer 1!
    expect(tendTile(state, DEFAULT_CONTENT, bus, hollowTx, hollowTy, 'glowcap_mushroom', 0).reason).toBe('wrong_layer');
    const caveTx = cx - 4;
    const caveTy = cy - 4;
    expect(tendTile(state, DEFAULT_CONTENT, bus, caveTx, caveTy, undefined, 1).ok).toBe(true); // till mycelium_hollow
    expect(tendTile(state, DEFAULT_CONTENT, bus, caveTx, caveTy, 'cinder_pumpkin', 1).reason).toBe('wrong_layer');
    expect(tendTile(state, DEFAULT_CONTENT, bus, caveTx, caveTy, 'glowcap_mushroom', 1).ok).toBe(true);
    const glowId = state.world.cavern.cropAt[state.world.tileIndex(caveTx, caveTy)];
    const glowCrop = state.crops.get(glowId)!;
    expect(glowCrop.layer).toBe(1);
    expect(glowCrop.wateredToday).toBe(true); // Self-hydrating!
    stepFarmingDaily(state, DEFAULT_CONTENT, bus);
    expect(glowCrop.growth).toBeGreaterThanOrEqual(1.0); // Immune to Moonlit Frost!

    // Clearing obstacles restores moveCost & drops materials (Surface + Cavern!)
    const obs = Array.from(state.obstacles.values()).find((o) => o.layer === 0)!;
    const obsIdx = state.world.tileIndex(obs.tx, obs.ty);
    const hp = obs.hp;
    for (let i = 0; i < hp; i++) {
      expect(clearObstacle(state, DEFAULT_CONTENT, bus, obs.tx, obs.ty, 0).ok).toBe(true);
    }
    expect(state.world.grid.obstacleAt[obsIdx]).toBe(0);
    expect(state.world.grid.moveCost[obsIdx]).toBe(MOVE_COST_NORMAL);

    const caveObs = Array.from(state.obstacles.values()).find((o) => o.layer === 1 && o.kind === 'glowcap_cluster')!;
    expect(clearObstacle(state, DEFAULT_CONTENT, bus, caveObs.tx, caveObs.ty, 1).ok).toBe(true);
    expect(state.wallet.glowcap_mushroom).toBeGreaterThanOrEqual(2);
  });

  it('enforces layer rules, timber_bridge water placement, slope limits, cavern buildings, beacon daisy-chain, Tinker auto-repair, and 75% salvage', () => {
    const { state, bus } = makeTestContext();
    const cx = Math.floor(state.world.grid.width / 2);
    const cy = Math.floor(state.world.grid.height / 2);
    state.reclamationTier = 2;
    state.wallet.timber = 400;
    state.wallet.stone = 400;
    state.wallet.embers = 600;
    state.wallet.witchstone = 25;

    // 1. Reject normal building in fog, allow Hearth Beacon within 3.5 tiles of Safe Haven edge, reject far fog
    expect(placeBuilding(state, DEFAULT_CONTENT, bus, 'candle_turret', cx + 13, cy + 2).reason).toBe('in_fog');
    expect(placeBuilding(state, DEFAULT_CONTENT, bus, 'hearth_beacon', cx + 19, cy + 2).reason).toBe('too_far_from_haven');
    state.lightsDirty = false;
    state.wardFieldDirty = false;
    const beaconRes = placeBuilding(state, DEFAULT_CONTENT, bus, 'hearth_beacon', cx + 13, cy + 2);
    expect(beaconRes.ok).toBe(true);
    expect(state.lightsDirty).toBe(true);
    expect(state.wardFieldDirty).toBe(true);

    // 2. Layer validation: wrong_layer rejections + allowBothLayers for cobble_path & autumn_bench
    expect(placeBuilding(state, DEFAULT_CONTENT, bus, 'cavern_lantern', cx + 3, cy + 2, 0).reason).toBe('wrong_layer');
    expect(placeBuilding(state, DEFAULT_CONTENT, bus, 'glowcap_bed', cx + 3, cy + 2, 0).reason).toBe('wrong_layer');
    expect(placeBuilding(state, DEFAULT_CONTENT, bus, 'candle_turret', cx - 3, cy - 3, 1).reason).toBe('wrong_layer');
    expect(placeBuilding(state, DEFAULT_CONTENT, bus, 'cobble_path', cx - 3, cy - 3, 1).ok).toBe(true);
    expect(placeBuilding(state, DEFAULT_CONTENT, bus, 'autumn_bench', cx - 2, cy - 3, 1).ok).toBe(true);

    // 3. Cavern structures: cavern_lantern illuminates cavern.lightField + glowcap_bed pre-tills tiles
    const lanternRes = placeBuilding(state, DEFAULT_CONTENT, bus, 'cavern_lantern', cx + 2, cy + 2, 1);
    expect(lanternRes.ok).toBe(true);
    expect(state.world.cavern.lightField[state.world.tileIndex(cx + 2, cy + 2)]).toBeGreaterThan(1.0);
    const bedRes = placeBuilding(state, DEFAULT_CONTENT, bus, 'glowcap_bed', cx - 5, cy + 2, 1);
    expect(bedRes.ok).toBe(true);
    expect((state.world.cavern.tileFlags[state.world.tileIndex(cx - 5, cy + 2)] & TILE_FLAG_TILLED) !== 0).toBe(true);

    // 4. timber_bridge requires freshwater stream tile, sets moveCost=1, and restores moveCost on salvage!
    expect(placeBuilding(state, DEFAULT_CONTENT, bus, 'timber_bridge', cx + 3, cy + 2, 0).reason).toBe('requires_water');
    const fordTx = cx + 2;
    const fordTy = cy - 4;
    const fordIdx = state.world.tileIndex(fordTx, fordTy);
    state.world.grid.terrainId[fordIdx] = TerrainId.FRESHWATER_STREAM;
    state.world.grid.waterDepth[fordIdx] = 0.2;
    state.world.updateMoveCostOnLayer(fordTx, fordTy, 0, MOVE_COST_SHALLOW_FORD);
    const bridgeRes = placeBuilding(state, DEFAULT_CONTENT, bus, 'timber_bridge', fordTx, fordTy, 0);
    expect(bridgeRes.ok).toBe(true);
    expect(state.world.grid.moveCost[fordIdx]).toBe(MOVE_COST_PATH);
    expect(salvageBuilding(state, DEFAULT_CONTENT, bus, bridgeRes.entityId!).ok).toBe(true);
    expect(state.world.grid.moveCost[fordIdx]).toBe(MOVE_COST_SHALLOW_FORD);

    // 5. Steep terrain slope > 0.44 rejects surface building placement; minor slope auto-levels cleanly
    const steepTx = cx - 4;
    const steepTy = cy - 4;
    state.world.grid.slope[state.world.tileIndex(steepTx, steepTy)] = 0.65;
    expect(placeBuilding(state, DEFAULT_CONTENT, bus, 'candle_turret', steepTx, steepTy, 0).reason).toBe('invalid_terrain');

    // 6. Weathervane Windmill placement
    const millRes = placeBuilding(state, DEFAULT_CONTENT, bus, 'weathervane_windmill', cx - 8, cy - 6, 0);
    expect(millRes.ok).toBe(true);

    // 7. cobble_path writes TILE_FLAG_PATH + moveCost=1 WITHOUT occupying buildingAt[]
    const pathTx = cx + 3;
    const pathTy = cy + 2;
    const pathIdx = state.world.tileIndex(pathTx, pathTy);
    const bCountBefore = state.buildings.size;
    expect(placeBuilding(state, DEFAULT_CONTENT, bus, 'cobble_path', pathTx, pathTy).ok).toBe(true);
    expect((state.world.grid.tileFlags[pathIdx] & TILE_FLAG_PATH) !== 0).toBe(true);
    expect(state.world.grid.moveCost[pathIdx]).toBe(MOVE_COST_PATH);
    expect(state.world.grid.buildingAt[pathIdx]).toBe(0);
    expect(state.buildings.size).toBe(bCountBefore);

    // 8. bramble_snare stays walkable with moveCost=3
    const snareTx = cx + 4;
    const snareTy = cy + 2;
    const snareIdx = state.world.tileIndex(snareTx, snareTy);
    const snareRes = placeBuilding(state, DEFAULT_CONTENT, bus, 'bramble_snare', snareTx, snareTy);
    expect(snareRes.ok).toBe(true);
    expect(state.world.grid.moveCost[snareIdx]).toBe(MOVE_COST_ROUGH);
    expect(state.world.grid.buildingAt[snareIdx]).toBe(snareRes.entityId);

    // 9. Construction progress + Tinker 2x acceleration
    const shedRes = placeBuilding(state, DEFAULT_CONTENT, bus, 'tinkers_shed', cx + 6, cy - 3);
    expect(shedRes.ok).toBe(true);
    const shed = state.buildings.get(shedRes.entityId!)!;
    expect(shed.constructionProgress).toBeLessThan(1);
    const p0 = shed.constructionProgress;
    stepBuildingAutoRepair(state, DEFAULT_CONTENT, bus, 1.0);
    const gainNoTinker = shed.constructionProgress - p0;

    const gideon = spawnVillagerFromArchetype(state, DEFAULT_CONTENT, bus, 'gideon_cog', 'ferry', cx + 5, cy - 2)!;
    expect(assignVillagerJob(state, DEFAULT_CONTENT, bus, gideon.id, 'tinker_carpenter', shed.id).ok).toBe(true);
    const p1 = shed.constructionProgress;
    stepBuildingAutoRepair(state, DEFAULT_CONTENT, bus, 1.0);
    const gainWithTinker = shed.constructionProgress - p1;
    expect(gainWithTinker).toBeCloseTo(gainNoTinker * 2, 3);

    // 10. Dawn Tinker auto-repair of BatteredRuin at 50% cost, further -25% with Gideon 3-Heart perk
    const turretRes = placeBuilding(state, DEFAULT_CONTENT, bus, 'candle_turret', cx + 3, cy - 2);
    expect(turretRes.ok).toBe(true);
    const turret = state.buildings.get(turretRes.entityId!)!;
    turret.hp = 0;
    turret.ruined = true;

    const timberBeforeBase = state.wallet.timber;
    const stoneBeforeBase = state.wallet.stone;
    const dawn1 = resolveDawn(state, DEFAULT_CONTENT, bus, true);
    expect(dawn1.buildingsRepaired).toBe(1);
    expect(turret.ruined).toBe(false);
    expect(turret.hp).toBe(turret.maxHp);
    expect(timberBeforeBase - state.wallet.timber).toBe(3);
    expect(stoneBeforeBase - state.wallet.stone).toBe(2);

    dismissDawnSummary(state, DEFAULT_CONTENT, bus);
    gideon.playerFriendship = 320;
    gideon.perkUnlocked = true;
    const cotRes = placeBuilding(state, DEFAULT_CONTENT, bus, 'cozy_cottage', cx - 5, cy + 1);
    expect(cotRes.ok).toBe(true);
    const cottage = state.buildings.get(cotRes.entityId!)!;
    cottage.hp = 0;
    cottage.ruined = true;

    const timberBeforeGideon = state.wallet.timber;
    const dawn2 = resolveDawn(state, DEFAULT_CONTENT, bus, true);
    expect(dawn2.buildingsRepaired).toBe(1);
    expect(cottage.ruined).toBe(false);
    expect(timberBeforeGideon - state.wallet.timber).toBe(5);
    dismissDawnSummary(state, DEFAULT_CONTENT, bus);

    // Manual player repair is FREE
    turret.hp = 10;
    turret.ruined = true;
    const timberBeforeManual = state.wallet.timber;
    expect(repairBuilding(state, DEFAULT_CONTENT, bus, turret.id).ok).toBe(true);
    expect(turret.ruined).toBe(false);
    expect(state.wallet.timber).toBe(timberBeforeManual);

    // Targeting mode, T1->T2 upgrade, and 75% salvage (plus civic salvage rejection)
    expect(setTowerTargeting(state, bus, turret.id, 'fogborn').ok).toBe(true);
    expect(turret.targeting).toBe('fogborn');

    expect(upgradeBuilding(state, DEFAULT_CONTENT, bus, turret.id).ok).toBe(true);
    expect(turret.level).toBe(2);
    expect(upgradeBuilding(state, DEFAULT_CONTENT, bus, turret.id).reason).toBe('max_level');

    expect(salvageBuilding(state, DEFAULT_CONTENT, bus, state.cabinBuildingId).reason).toBe('cannot_salvage_civic');
    const timberBeforeSalvage = state.wallet.timber;
    expect(salvageBuilding(state, DEFAULT_CONTENT, bus, turret.id).ok).toBe(true);
    expect(state.buildings.has(turret.id)).toBe(false);
    expect(state.wallet.timber - timberBeforeSalvage).toBe(11);

    // Salvaging a workplace clears BOTH workplaceId AND jobId
    expect(salvageBuilding(state, DEFAULT_CONTENT, bus, shed.id).ok).toBe(true);
    expect(gideon.workplaceId).toBeNull();
    expect(gideon.jobId).toBeNull();

    // Upgrading a ruined wall restores intact wall moveCost & marks flowFieldDirty
    const wallRes = placeBuilding(state, DEFAULT_CONTENT, bus, 'briar_wall', cx + 3, cy - 2);
    expect(wallRes.ok).toBe(true);
    const wall = state.buildings.get(wallRes.entityId!)!;
    wall.ruined = true;
    wall.hp = 0;
    state.world.updateMoveCostOnLayer(wall.tx, wall.ty, 0, MOVE_COST_NORMAL);
    state.flowFieldDirty = false;
    expect(upgradeBuilding(state, DEFAULT_CONTENT, bus, wall.id).ok).toBe(true);
    expect(wall.ruined).toBe(false);
    expect(state.world.grid.moveCost[state.world.tileIndex(wall.tx, wall.ty)]).toBe(MOVE_COST_WALL_BREACH);
    expect(state.flowFieldDirty).toBe(true);
  });

  it('handles Cabin T1->T4 upgrades, all 8 recipes (incl. frostward_tea & crystal_lens), thunderstorm warmth modulation, windmill leaf_gale 2x Embers, and 0-5★ Town Coziness', () => {
    const { state, bus } = makeTestContext();
    const cx = Math.floor(state.world.grid.width / 2);
    const cy = Math.floor(state.world.grid.height / 2);

    creditResources(state.wallet, { timber: 500, stone: 500, embers: 1000, witchstone: 50 });
    expect(canAfford(state.wallet, { timber: 100, witchstone: 10 })).toBe(true);
    expect(spendResources(state.wallet, { timber: 10 })).toBe(true);

    // Stoke Hearth
    state.cabinWarmth = 40;
    expect(stokeHearth(state, DEFAULT_CONTENT, bus).ok).toBe(true);
    expect(state.cabinWarmth).toBe(65);

    // Thunderstorm warmth decay is 1.25x faster than golden_autumn, buffered by frostwardDaysLeft!
    state.phase = 'night';
    state.weather.current = 'golden_autumn';
    state.cabinWarmth = 80;
    stepEconomy1Hz(state, DEFAULT_CONTENT, bus);
    const goldenLoss = 80 - state.cabinWarmth;

    state.weather.current = 'thunderstorm';
    state.cabinWarmth = 80;
    stepEconomy1Hz(state, DEFAULT_CONTENT, bus);
    const stormLoss = 80 - state.cabinWarmth;
    expect(stormLoss).toBeGreaterThan(goldenLoss);

    state.buffs.frostwardDaysLeft = 2;
    state.cabinWarmth = 80;
    stepEconomy1Hz(state, DEFAULT_CONTENT, bus);
    const bufferedLoss = 80 - state.cabinWarmth;
    expect(bufferedLoss).toBeLessThan(stormLoss);
    state.buffs.frostwardDaysLeft = 0;
    state.phase = 'day';
    state.weather.current = 'golden_autumn';

    // Upgrade Cabin T1 -> T2 -> T3 -> T4 -> max_level
    for (let targetLvl = 2; targetLvl <= 4; targetLvl++) {
      expect(upgradeCabin(state, DEFAULT_CONTENT, bus).ok).toBe(true);
      expect(state.buildings.get(state.cabinBuildingId)!.level).toBe(targetLvl);
    }
    expect(upgradeCabin(state, DEFAULT_CONTENT, bus).reason).toBe('max_level');

    // Craft & consume all 8 recipes (6 Rev 3 + frostward_tea + crystal_lens)
    state.reclamationTier = 3;
    expect(placeBuilding(state, DEFAULT_CONTENT, bus, 'apothecary_hut', cx - 8, cy - 1).ok).toBe(true);
    expect(placeBuilding(state, DEFAULT_CONTENT, bus, 'lantern_workshop', cx + 4, cy - 6).ok).toBe(true);
    expect(placeBuilding(state, DEFAULT_CONTENT, bus, 'hearth_bakery', cx - 4, cy + 5).ok).toBe(true);
    const beaconRes = placeBuilding(state, DEFAULT_CONTENT, bus, 'hearth_beacon', cx + 6, cy);
    expect(beaconRes.ok).toBe(true);

    creditResources(state.wallet, {
      cinder_pumpkin: 10,
      wisp_berry: 10,
      bone_turnip: 10,
      moonbloom: 10,
      cinder_apple: 10,
      salt_lavender: 10,
      frostleaf_mint: 10,
      glowcap_mushroom: 10,
    });

    const recipes = [
      'pumpkin_cider',
      'ghostberry_jam',
      'warding_incense',
      'hearth_oil',
      'ward_crystal',
      'harvest_feast',
      'frostward_tea',
      'crystal_lens',
    ] as const;
    for (const r of recipes) {
      expect(craftRecipe(state, DEFAULT_CONTENT, bus, r).ok).toBe(true);
      expect(state.wallet[r]).toBeGreaterThanOrEqual(1);
    }

    // Consume buffs
    expect(useCraftedItem(state, DEFAULT_CONTENT, bus, 'pumpkin_cider').ok).toBe(true);
    expect(state.buffs.ciderDaysLeft).toBeGreaterThanOrEqual(1);

    expect(useCraftedItem(state, DEFAULT_CONTENT, bus, 'frostward_tea').ok).toBe(true);
    expect(state.buffs.frostwardDaysLeft).toBeGreaterThanOrEqual(2);

    expect(useCraftedItem(state, DEFAULT_CONTENT, bus, 'crystal_lens').ok).toBe(true);
    expect(state.buildings.get(beaconRes.entityId!)!.crystalLensInstalled).toBe(true);

    expect(useCraftedItem(state, DEFAULT_CONTENT, bus, 'warding_incense').ok).toBe(true);
    expect(state.buffs.incenseNightsLeft).toBeGreaterThanOrEqual(1);
    expect(state.buildings.get(beaconRes.entityId!)!.overbright).toBe(true);

    expect(useCraftedItem(state, DEFAULT_CONTENT, bus, 'hearth_oil').ok).toBe(true);
    expect(state.buffs.hearthOilNightsLeft).toBeGreaterThanOrEqual(2);

    expect(useCraftedItem(state, DEFAULT_CONTENT, bus, 'harvest_feast').ok).toBe(true);
    expect(state.buffs.festivalActiveTonight).toBe(true);
    expect(state.moonModifier).toBe('all_hallows');

    // Weathervane Windmill generates 2x bonus Embers during leaf_gale
    const millRes = placeBuilding(state, DEFAULT_CONTENT, bus, 'weathervane_windmill', cx - 8, cy - 6);
    expect(millRes.ok).toBe(true);
    state.buildings.get(millRes.entityId!)!.constructionProgress = 1;
    state.weather.current = 'golden_autumn';
    state.tick = 900;
    const embersBeforeGolden = state.wallet.embers;
    stepEconomy1Hz(state, DEFAULT_CONTENT, bus);
    const goldenGain = state.wallet.embers - embersBeforeGolden;

    state.weather.current = 'leaf_gale';
    const embersBeforeGale = state.wallet.embers;
    stepEconomy1Hz(state, DEFAULT_CONTENT, bus);
    const galeGain = state.wallet.embers - embersBeforeGale;
    expect(galeGain).toBe(goldenGain * 2);

    // Festive Square boosts Town Coziness
    const baseCoziness = recomputeCoziness(state, DEFAULT_CONTENT);
    expect(state.cozinessScore).toBeGreaterThan(80);
    expect(typeof baseCoziness).toBe('number');
    for (let i = 0; i < 4; i++) {
      expect(placeBuilding(state, DEFAULT_CONTENT, bus, 'festival_banner', cx - 4 + i, cy + 7).ok).toBe(true);
    }
    const delta = recomputeCoziness(state, DEFAULT_CONTENT);
    expect(delta).toBeGreaterThanOrEqual(4 * 6 + 15);
    expect(state.cozinessStars).toBeGreaterThanOrEqual(2);
  });

  it('tracks out-of-order 6-step onboarding FSM, pointer coordinates, contextual weather/cave hints, Skip, and Quick Hamlet', () => {
    const { state, bus } = makeTestContext();
    expect(state.onboarding.step).toBe('harvest_crop');

    const ptr1 = computeOnboardingPointer(state, DEFAULT_CONTENT);
    expect(ptr1?.labelKey).toBe('harvest_crop');
    expect(ptr1?.layer).toBe(0);

    // Contextual hints respond to weather & discovered caves
    state.weather.current = 'autumn_drizzle';
    expect(getContextualWorldHint(state)).toContain('Drizzle');
    state.discoveredPortalsCount = 1;
    expect(getContextualWorldHint(state)).toContain('Cave');

    // Pet Bramble OUT OF ORDER (before harvesting)
    expect(petCompanion(state, DEFAULT_CONTENT, bus, 'bramble_cat').ok).toBe(true);
    expect(state.onboarding.flags.pettedBramble).toBe(true);
    expect(state.onboarding.step).toBe('harvest_crop');

    // Now harvest starter pumpkin -> automatically skips step 2 straight to place_beacon!
    const plot = state.world.starterPlots[0];
    expect(tendTile(state, DEFAULT_CONTENT, bus, plot.tx, plot.ty).ok).toBe(true);
    expect(state.onboarding.step).toBe('place_beacon');
    expect(computeOnboardingPointer(state, DEFAULT_CONTENT)?.labelKey).toBe('place_beacon');

    // 1-click Skip & Restart
    expect(skipOnboarding(state, bus).ok).toBe(true);
    expect(state.onboarding.active).toBe(false);
    expect(state.onboarding.step).toBe('complete');
    expect(computeOnboardingPointer(state, DEFAULT_CONTENT)).toBeNull();

    expect(restartOnboarding(state, bus).ok).toBe(true);
    expect(state.onboarding.step).toBe('harvest_crop');
    stepOnboarding(state, bus);
    expect(state.onboarding.active).toBe(true);

    const hamlet = makeTestContext({ startPreset: 'quick_hamlet' }).state;
    expect(hamlet.onboarding.active).toBe(false);
    expect(hamlet.onboarding.step).toBe('complete');
  });

  it('progresses Reclamation Tiers 0-5, enforces single shrine radius, supports optional Deepheart Sanctum (layer 1), and preserves 6-Surface-Shrine Lighthouse requirement', () => {
    const { state, bus } = makeTestContext();
    creditResources(state.wallet, { timber: 500, stone: 500, embers: 1000, witchstone: 50 });

    expect(SHRINE_DISCOVERY_BASE_RADIUS).toBe(4.5);

    // Optional 9th shrine: deepheart_sanctum (layer 1, countsTowardSixShrines: false)
    const deepheart = state.shrines.get('deepheart_sanctum')!;
    expect(deepheart.layer).toBe(1);
    expect(cleanseShrine(state, DEFAULT_CONTENT, bus, 'deepheart_sanctum').reason).toBe('portal_undiscovered');
    state.world.portals[0].discovered = true;
    state.discoveredPortalsCount = 1;
    expect(cleanseShrine(state, DEFAULT_CONTENT, bus, 'deepheart_sanctum').ok).toBe(true);
    expect(state.deepheartCleansed).toBe(true);
    expect(state.buffs.deepheartShieldToday).toBe(true);

    // Deepheart blessing grants +2 Witchstone & Storm Shield
    const wsBefore = state.wallet.witchstone;
    expect(useShrineBlessing(state, DEFAULT_CONTENT, bus, 'deepheart_sanctum').ok).toBe(true);
    expect(state.wallet.witchstone).toBe(wsBefore + 2);

    // Cleansing deepheart_sanctum does NOT bypass the 6-Surface-Shrine Lighthouse requirement!
    const cape = state.shrines.get('sunken_lighthouse_cape')!;
    state.world.grid.islandMiasma[state.world.tileIndex(cape.tx, cape.ty)] = 0;
    expect(lightGrandLighthouse(state, DEFAULT_CONTENT, bus).reason).toBe('lighthouse_requirements_unmet');

    const sixShrines = [
      'hollow_hearth_stump',
      'sun_gourd_shrine',
      'forgotten_wishing_well',
      'ancient_runed_waystone',
      'cinder_press_arbor',
      'witchstone_bell_tower',
    ] as const;

    state.world.grid.chunkDirty.fill(0);
    for (const shId of sixShrines) {
      const sh = state.shrines.get(shId)!;
      state.world.grid.islandMiasma[state.world.tileIndex(sh.tx, sh.ty)] = 0;
      const res = cleanseShrine(state, DEFAULT_CONTENT, bus, shId);
      expect(res.ok).toBe(true);
      expect(sh.cleansed).toBe(true);
      const chIdx = Math.floor(sh.ty / 16) * state.world.grid.chunksX + Math.floor(sh.tx / 16);
      expect(state.world.grid.chunkDirty[chIdx] & (DIRTY_TERRAIN | DIRTY_FOG)).toBe(DIRTY_TERRAIN | DIRTY_FOG);
    }
    expect(state.villagers.size).toBe(6);

    const timberBefore = state.wallet.timber;
    expect(useShrineBlessing(state, DEFAULT_CONTENT, bus, 'hollow_hearth_stump').ok).toBe(true);
    expect(state.wallet.timber).toBe(timberBefore + 8);
    expect(useShrineBlessing(state, DEFAULT_CONTENT, bus, 'hollow_hearth_stump').reason).toBe('already_done_today');

    const pier = state.shrines.get('old_ferry_pier')!;
    state.world.grid.islandMiasma[state.world.tileIndex(pier.tx, pier.ty)] = 0;
    expect(cleanseShrine(state, DEFAULT_CONTENT, bus, 'old_ferry_pier').ok).toBe(true);
    expect(state.ferryPierRestored).toBe(true);
    expect(state.villagers.size).toBe(7);

    // Grand Harbor Lighthouse Cape: verify NO double-charge whether invoked via cleanseShrine or lightGrandLighthouse
    state.world.grid.islandMiasma[state.world.tileIndex(cape.tx, cape.ty)] = 1;
    expect(lightGrandLighthouse(state, DEFAULT_CONTENT, bus).reason).toBe('lighthouse_requirements_unmet');

    state.world.grid.islandMiasma[state.world.tileIndex(cape.tx, cape.ty)] = 0;
    state.wallet.timber = 80;
    state.wallet.stone = 80;
    state.wallet.embers = 200;
    state.wallet.witchstone = 12;

    state.world.grid.chunkDirty.fill(0);
    const lhRes = cleanseShrine(state, DEFAULT_CONTENT, bus, 'sunken_lighthouse_cape');
    expect(lhRes.ok).toBe(true);
    expect(state.lighthouseLit).toBe(true);
    expect(cape.cleansed).toBe(true);
    for (let i = 0; i < state.world.grid.chunkDirty.length; i++) {
      expect(state.world.grid.chunkDirty[i] & (DIRTY_TERRAIN | DIRTY_FOG)).toBe(DIRTY_TERRAIN | DIRTY_FOG);
    }
    expect(state.wallet.timber).toBe(0);
    expect(state.wallet.stone).toBe(0);
    expect(state.wallet.embers).toBe(0);
    expect(state.wallet.witchstone).toBe(0);
    expect(state.reclaimedPct).toBe(100);
    expect(state.reclamationTier).toBe(5);
    expect(state.trophyUnlocked).toBe(true);

    expect(lightGrandLighthouse(state, DEFAULT_CONTENT, bus).reason).toBe('already_done_today');
    stepProgression1Hz(state, DEFAULT_CONTENT, bus);
    expect(state.reclamationTier).toBe(5);
    expect((state.world.grid.tileFlags[state.world.tileIndex(state.world.starterPlots[0].tx, state.world.starterPlots[0].ty)] & TILE_FLAG_TILLED) !== 0).toBe(true);
  });
});
