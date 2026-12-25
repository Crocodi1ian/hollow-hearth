import type { ContentRegistries } from '../../content/registry.ts';
import type { SimulationEventBus } from '../../core/events.ts';
import type {
  BuildingId,
  CommandResult,
  EntityId,
  ResourceCost,
  TowerTargeting,
  WorldLayer,
} from '../../core/types.ts';
import {
  DIRTY_NAV,
  DIRTY_TERRAIN,
  MOVE_COST_BUILDING_BREACH,
  MOVE_COST_NORMAL,
  MOVE_COST_PATH,
  MOVE_COST_ROUGH,
  MOVE_COST_WALL_BREACH,
  TerrainId,
  TILE_FLAG_FROZEN_ICE,
  TILE_FLAG_PATH,
  TILE_FLAG_TILLED,
} from '../../world/types.ts';
import type { BuildingEntity, SimState } from '../types.ts';
import { recomputeCavernLightField } from './cavernSystem.ts';
import {
  applyTimberBuildDiscount,
  canAfford,
  creditResources,
  hasVillagerPerk,
  scaleCost,
  spendResources,
  upgradeCabin,
} from './economySystem.ts';
import {
  chunkIndexForTile,
  getBaseTerrainMoveCost,
  isFreshwaterTile,
} from './farmingSystem.ts';
import { markOnboardingFlag } from './onboardingSystem.ts';
import { advanceCozyFavor } from './relationshipSystem.ts';

export const BEACON_DAISY_CHAIN_TILES = 3.5;
export const MAX_BUILD_SLOPE = 0.44;

function getIntactBuildingMoveCost(
  defId: BuildingId,
  content: ContentRegistries,
): number {
  const def = content.buildings.get(defId);
  if (def.isBridge || def.isPathFlag) return MOVE_COST_PATH;
  if (defId === 'glowcap_bed') return MOVE_COST_NORMAL;
  if (def.walkableTrap) return MOVE_COST_ROUGH;
  if (def.isWall) return MOVE_COST_WALL_BREACH;
  return MOVE_COST_BUILDING_BREACH;
}

export function getBuildingBedCount(
  building: BuildingEntity,
  content: ContentRegistries,
): number {
  if (building.ruined) return 0;
  const def = content.buildings.get(building.defId);
  if (def.housingCap <= 0) return 0;
  return def.housingCap + (building.level > 1 ? 1 : 0);
}

export function getBuildingJobSlots(
  building: BuildingEntity,
  content: ContentRegistries,
): number {
  if (building.ruined) return 0;
  const def = content.buildings.get(building.defId);
  if (def.jobSlots <= 0) return 0;
  const extraT2 =
    building.level > 1 && (building.defId === 'lumber_mill' || building.defId === 'watchpost')
      ? 1
      : 0;
  return def.jobSlots + extraT2;
}

export function getCavernLanternSpeedMultAt(
  state: SimState,
  wx: number,
  wy: number,
): number {
  const pipistrelleAdopted = state.pets.get('pipistrelle_bat')?.adopted === true;
  for (const b of state.buildings.values()) {
    if (b.ruined || b.layer !== 1 || b.defId !== 'cavern_lantern' || b.constructionProgress < 1) {
      continue;
    }
    const radius =
      9 +
      (b.overbright ? 2 : 0) +
      (b.level > 1 ? 2 : 0) +
      (pipistrelleAdopted ? 2 : 0);
    const dx = wx - (b.tx + 0.5);
    const dy = wy - (b.ty + 0.5);
    if (dx * dx + dy * dy <= radius * radius) {
      return 1.25;
    }
  }
  return 1.0;
}

export function applyCrystalLensToBuilding(
  state: SimState,
  building: BuildingEntity,
): boolean {
  if (building.ruined || building.layer !== 0) return false;
  if (building.defId !== 'hearth_beacon' && building.defId !== 'lantern_spire') return false;
  if (building.crystalLensInstalled) return false;

  building.crystalLensInstalled = true;
  building.overbright = true;
  state.wardFieldDirty = true;
  state.lightsDirty = true;
  state.cozinessDirty = true;
  state.uiRevision++;
  return true;
}

export function computeTinkerRepairCost(
  state: SimState,
  content: ContentRegistries,
  building: BuildingEntity,
): ResourceCost {
  const def = content.buildings.get(building.defId);
  const baseMaterialCost: Partial<Record<'timber' | 'stone', number>> = {};
  if (def.cost.timber && def.cost.timber > 0) baseMaterialCost.timber = def.cost.timber;
  if (def.cost.stone && def.cost.stone > 0) baseMaterialCost.stone = def.cost.stone;

  if (!baseMaterialCost.timber && !baseMaterialCost.stone) return {};

  let mult = 0.5; // 50% base Tinker repair cost
  if (hasVillagerPerk(state, content, 'swift_mending')) {
    mult *= 0.75; // -25% Gideon Brasswick 3-Heart perk
  }
  for (const b of state.buildings.values()) {
    if (!b.ruined && b.defId === 'tinkers_shed' && b.level >= 2) {
      mult *= 0.75; // -25% Tier 2 Master Workshop
      break;
    }
  }

  const damageRatio = building.ruined
    ? 1.0
    : Math.max(0.25, (building.maxHp - building.hp) / Math.max(1, building.maxHp));

  return scaleCost(baseMaterialCost, mult * damageRatio);
}

function getTinkerCoverage(state: SimState): {
  tinkerCount: number;
  islandWide: boolean;
  sheds: Array<{ x: number; y: number }>;
} {
  let tinkerCount = 0;
  for (const v of state.villagers.values()) {
    if (v.jobId === 'tinker_carpenter' && v.spookedTimer <= 0) {
      tinkerCount++;
    }
  }

  let islandWide = false;
  const sheds: Array<{ x: number; y: number }> = [];
  for (const b of state.buildings.values()) {
    if (!b.ruined && b.defId === 'tinkers_shed') {
      sheds.push({ x: b.tx + b.width * 0.5, y: b.ty + b.height * 0.5 });
      if (b.level >= 2) islandWide = true;
    }
  }

  return { tinkerCount, islandWide, sheds };
}

export function isBuildingInTinkerRange(
  building: BuildingEntity,
  islandWide: boolean,
  sheds: readonly { x: number; y: number }[],
): boolean {
  if (islandWide || sheds.length === 0) return true;
  const bx = building.tx + building.width * 0.5;
  const by = building.ty + building.height * 0.5;
  for (const shed of sheds) {
    const dx = bx - shed.x;
    const dy = by - shed.y;
    if (dx * dx + dy * dy <= 18 * 18) return true;
  }
  return false;
}

export function placeBuilding(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  defId: BuildingId,
  tx: number,
  ty: number,
  layer: WorldLayer = 0,
): CommandResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }

  const def = content.buildings.tryGet(defId);
  if (!def) {
    return { ok: false, reason: 'not_found' };
  }
  if (defId === 'cabin_hearth') {
    return { ok: false, reason: 'occupied' };
  }
  if (defId === 'grand_lighthouse') {
    return { ok: false, reason: 'lighthouse_requirements_unmet' };
  }
  if (!def.allowBothLayers && def.layer !== layer) {
    return { ok: false, reason: 'wrong_layer' };
  }
  const freeBuild = state.sandboxRules.creativeFreeBuild;
  if (!freeBuild && def.unlockTier > state.reclamationTier) {
    return { ok: false, reason: 'tier_locked' };
  }

  const [w, h] = def.size;
  const grid = state.world.grid;
  const cavern = state.world.cavern;

  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const px = tx + dx;
      const py = ty + dy;
      if (!state.world.inBounds(px, py)) {
        return { ok: false, reason: 'out_of_bounds' };
      }
      const idx = state.world.tileIndex(px, py);

      if (layer === 1) {
        if (
          cavern.solid[idx] !== 0 ||
          cavern.waterDepth[idx] >= 0.25 ||
          !state.world.isWalkableOnLayer(px, py, 1)
        ) {
          return { ok: false, reason: 'invalid_terrain' };
        }
        if (
          cavern.buildingAt[idx] !== 0 ||
          cavern.obstacleAt[idx] !== 0 ||
          cavern.shrineAt[idx] !== 0 ||
          cavern.cropAt[idx] !== 0 ||
          cavern.portalAt[idx] !== 0
        ) {
          return { ok: false, reason: 'occupied' };
        }
        if (def.isPathFlag && (cavern.tileFlags[idx] & TILE_FLAG_PATH) !== 0) {
          return { ok: false, reason: 'occupied' };
        }
        continue;
      }

      // Layer 0 (Surface Island) validation
      if (def.requiresWater) {
        if (!isFreshwaterTile(state, idx)) {
          return { ok: false, reason: 'requires_water' };
        }
      } else {
        if (!state.world.isWalkableTerrain(px, py) || isFreshwaterTile(state, idx)) {
          return { ok: false, reason: 'invalid_terrain' };
        }
        // Enforce reasonable terrain build slope (<= 0.44) except on paths, bridges, and switchback ramps
        if (
          !def.isPathFlag &&
          !def.isBridge &&
          grid.terrainId[idx] !== TerrainId.SWITCHBACK_RAMP &&
          grid.slope[idx] > MAX_BUILD_SLOPE
        ) {
          return { ok: false, reason: 'invalid_terrain' };
        }
      }

      if (
        grid.buildingAt[idx] !== 0 ||
        grid.obstacleAt[idx] !== 0 ||
        grid.shrineAt[idx] !== 0 ||
        grid.cropAt[idx] !== 0 ||
        grid.cavePortalAt[idx] !== 0
      ) {
        return { ok: false, reason: 'occupied' };
      }
      if (def.isPathFlag && (grid.tileFlags[idx] & TILE_FLAG_PATH) !== 0) {
        return { ok: false, reason: 'occupied' };
      }

      if (def.isFogAnchor) {
        const inCleared = grid.islandMiasma[idx] < 0.35;
        if (!inCleared && !state.world.isWithinSafeHavenChain(px, py, BEACON_DAISY_CHAIN_TILES)) {
          return { ok: false, reason: 'too_far_from_haven' };
        }
      } else if (grid.islandMiasma[idx] >= 0.35) {
        return { ok: false, reason: 'in_fog' };
      }
    }
  }

  if (!freeBuild) {
    const effectiveCost = applyTimberBuildDiscount(state, content, def.cost);
    if (!spendResources(state.wallet, effectiveCost)) {
      return { ok: false, reason: 'insufficient_resources' };
    }
  }

  // Cobblestone Path: writes TILE_FLAG_PATH + moveCost=1 WITHOUT occupying buildingAt[]
  if (def.isPathFlag) {
    if (layer === 1) {
      const idx = state.world.tileIndex(tx, ty);
      cavern.tileFlags[idx] |= TILE_FLAG_PATH;
      state.world.updateMoveCostOnLayer(tx, ty, 1, MOVE_COST_PATH);
      state.world.markCavernDirty(tx, ty);
    } else {
      state.world.setTileFlag(tx, ty, TILE_FLAG_PATH, true);
      state.world.updateMoveCostOnLayer(tx, ty, 0, MOVE_COST_PATH);
      state.world.recomputePathWallMaskAround(tx, ty);
      state.flowFieldDirty = true;
    }
    state.cozinessDirty = true;
    state.uiRevision++;

    advanceCozyFavor(state, 'place_building', defId, 1);
    bus.emit('tile:changed', {
      tx,
      ty,
      chunkIdx: chunkIndexForTile(state, tx, ty),
      reason: 'path',
      layer,
    });
    bus.emit('building:placed', { entityId: 0, defId, tx, ty, layer });
    return { ok: true, reason: 'ok' };
  }

  let maxHp = def.maxHp;
  if ((def.isWall || def.combat !== null) && hasVillagerPerk(state, content, 'gargoyle_masonry')) {
    maxHp = Math.round(maxHp * 1.2);
  }
  if (def.isWall) {
    for (const v of state.villagers.values()) {
      if (v.jobId === 'stone_mason' && v.spookedTimer <= 0) {
        maxHp = Math.round(maxHp * 1.15);
        break;
      }
    }
  }

  const id = state.nextEntityId++;
  const instantBuild =
    freeBuild ||
    def.unlockTier === 0 ||
    def.isFogAnchor ||
    def.isBridge ||
    defId === 'cavern_lantern' ||
    defId === 'hearth_bonfire' ||
    defId === 'wind_chime_post' ||
    defId === 'autumn_birdhouse' ||
    defId === 'wishing_lantern_arch' ||
    defId === 'stone_stepping_ford';
  const overbright =
    def.isFogAnchor &&
    def.overbrightBonus > 0 &&
    (state.buffs.incenseNightsLeft > 0 || state.buffs.hearthOilNightsLeft > 0);

  const entity: BuildingEntity = {
    id,
    defId,
    tx,
    ty,
    width: w,
    height: h,
    layer,
    level: 1,
    hp: maxHp,
    maxHp,
    ruined: false,
    constructionProgress: instantBuild ? 1 : 0.25,
    overbright,
    cooldown: 0,
    lastAngle: 0,
    pulseTimer: 0,
    targeting: 'closest',
    assignedVillagerIds: [],
  };
  state.buildings.set(id, entity);

  const tileMoveCost = getIntactBuildingMoveCost(defId, content);

  // Auto-level minor terrain bumpiness beneath surface non-bridge structures so 3D buildings sit cleanly
  if (layer === 0 && !def.isBridge && !def.isPathFlag) {
    let minElev = Infinity;
    let maxElev = -Infinity;
    let sumElev = 0;
    const tileCount = w * h;
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        const elev = grid.elevation[state.world.tileIndex(tx + dx, ty + dy)];
        if (elev < minElev) minElev = elev;
        if (elev > maxElev) maxElev = elev;
        sumElev += elev;
      }
    }
    if (tileCount > 0 && maxElev - minElev > 0.01) {
      const avgElev = sumElev / tileCount;
      for (let dy = 0; dy < h; dy++) {
        for (let dx = 0; dx < w; dx++) {
          const idx = state.world.tileIndex(tx + dx, ty + dy);
          grid.elevation[idx] = avgElev;
          grid.slope[idx] = Math.min(grid.slope[idx], 0.08);
        }
      }
    }
  }

  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const px = tx + dx;
      const py = ty + dy;
      const idx = state.world.tileIndex(px, py);
      if (layer === 1) {
        cavern.buildingAt[idx] = id;
        if (defId === 'glowcap_bed') {
          cavern.tileFlags[idx] |= TILE_FLAG_TILLED;
        }
        state.world.updateMoveCostOnLayer(px, py, 1, tileMoveCost);
        state.world.markCavernDirty(px, py);
      } else {
        grid.buildingAt[idx] = id;
        state.world.updateMoveCostOnLayer(px, py, 0, tileMoveCost);
        state.world.markChunkDirty(px, py, DIRTY_TERRAIN | DIRTY_NAV);
        if (def.isWall) {
          state.world.recomputePathWallMaskAround(px, py);
        }
      }
    }
  }

  if (layer === 0) {
    state.flowFieldDirty = true;
  }
  state.cozinessDirty = true;
  if (layer === 1 && (defId === 'cavern_lantern' || def.fogPushRadius > 0)) {
    recomputeCavernLightField(state, content);
    state.lightsDirty = true;
  } else if (
    def.fogPushRadius > 0 ||
    def.isFogAnchor ||
    defId === 'hearth_bonfire' ||
    defId === 'wishing_lantern_arch'
  ) {
    state.wardFieldDirty = true;
    state.lightsDirty = true;
  }
  if (defId === 'autumn_birdhouse') {
    state.wildlifeTrust.island_crow = Math.min(100, state.wildlifeTrust.island_crow + 6);
  }
  state.uiRevision++;

  if (def.isFogAnchor) {
    markOnboardingFlag(state, bus, 'placedBeacon');
  }
  if (def.combat !== null) {
    markOnboardingFlag(state, bus, 'builtDefense');
  }
  advanceCozyFavor(state, 'place_building', defId, 1);

  bus.emit('building:placed', { entityId: id, defId, tx, ty, layer });
  bus.emit('tile:changed', {
    tx,
    ty,
    chunkIdx: chunkIndexForTile(state, tx, ty),
    reason: 'building',
    layer,
  });
  return { ok: true, reason: 'ok', entityId: id };
}

export function upgradeBuilding(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  entityId: EntityId,
): CommandResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  const b = state.buildings.get(entityId);
  if (!b) {
    return { ok: false, reason: 'not_found' };
  }
  if (b.defId === 'cabin_hearth') {
    return upgradeCabin(state, content, bus);
  }

  const def = content.buildings.get(b.defId);
  if (b.level >= def.maxLevel || !def.upgradeCost) {
    return { ok: false, reason: 'max_level' };
  }

  if (!state.sandboxRules.creativeFreeBuild) {
    const effectiveCost = applyTimberBuildDiscount(state, content, def.upgradeCost);
    if (!spendResources(state.wallet, effectiveCost)) {
      return { ok: false, reason: 'insufficient_resources' };
    }
  }

  const wasRuined = b.ruined;
  b.level += 1;
  const nextMaxHp = Math.round(b.maxHp * 1.45);
  const hpGain = Math.max(1, nextMaxHp - b.maxHp);
  b.maxHp = nextMaxHp;
  b.hp = Math.min(b.maxHp, b.hp + hpGain);
  b.ruined = false;
  b.constructionProgress = 1;

  if (wasRuined) {
    const tileMoveCost = getIntactBuildingMoveCost(b.defId, content);
    for (let dy = 0; dy < b.height; dy++) {
      for (let dx = 0; dx < b.width; dx++) {
        state.world.updateMoveCostOnLayer(b.tx + dx, b.ty + dy, b.layer, tileMoveCost);
        if (b.layer === 1) {
          state.world.markCavernDirty(b.tx + dx, b.ty + dy);
        } else {
          state.world.markChunkDirty(b.tx + dx, b.ty + dy, DIRTY_TERRAIN | DIRTY_NAV);
          if (def.isWall) {
            state.world.recomputePathWallMaskAround(b.tx + dx, b.ty + dy);
          }
        }
      }
    }
    if (b.layer === 0) {
      state.flowFieldDirty = true;
    }
  }

  state.cozinessDirty = true;
  if (b.layer === 1 && b.defId === 'cavern_lantern') {
    recomputeCavernLightField(state, content);
    state.lightsDirty = true;
  } else if (def.fogPushRadius > 0 || def.isFogAnchor || b.defId === 'lantern_workshop') {
    state.wardFieldDirty = true;
    state.lightsDirty = true;
  }
  state.uiRevision++;

  bus.emit('building:upgraded', {
    entityId: b.id,
    defId: b.defId,
    newLevel: b.level,
    tx: b.tx,
    ty: b.ty,
    layer: b.layer,
  });
  return { ok: true, reason: 'ok', entityId: b.id };
}

export function repairBuilding(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  entityId: EntityId,
  freeByTinker = false,
): CommandResult {
  const b = state.buildings.get(entityId);
  if (!b) {
    return { ok: false, reason: 'not_found' };
  }
  if (!b.ruined && b.hp >= b.maxHp) {
    return { ok: false, reason: 'already_full_hp' };
  }

  const def = content.buildings.get(b.defId);
  b.ruined = false;
  b.hp = b.maxHp;
  b.constructionProgress = 1;

  const tileMoveCost = getIntactBuildingMoveCost(b.defId, content);
  for (let dy = 0; dy < b.height; dy++) {
    for (let dx = 0; dx < b.width; dx++) {
      state.world.updateMoveCostOnLayer(b.tx + dx, b.ty + dy, b.layer, tileMoveCost);
      if (b.layer === 1) {
        state.world.markCavernDirty(b.tx + dx, b.ty + dy);
      } else {
        state.world.markChunkDirty(b.tx + dx, b.ty + dy, DIRTY_TERRAIN | DIRTY_NAV);
        if (def.isWall) {
          state.world.recomputePathWallMaskAround(b.tx + dx, b.ty + dy);
        }
      }
    }
  }

  if (b.layer === 0) {
    state.flowFieldDirty = true;
  }
  state.cozinessDirty = true;
  if (b.layer === 1 && b.defId === 'cavern_lantern') {
    recomputeCavernLightField(state, content);
    state.lightsDirty = true;
  } else if (def.fogPushRadius > 0 || def.isFogAnchor) {
    state.wardFieldDirty = true;
    state.lightsDirty = true;
  }
  state.uiRevision++;

  bus.emit('building:repaired', {
    entityId: b.id,
    defId: b.defId,
    tx: b.tx,
    ty: b.ty,
    byTinker: Boolean(freeByTinker),
  });
  return { ok: true, reason: 'ok', entityId: b.id };
}

export function tryTinkerRepairBuilding(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  building: BuildingEntity,
): boolean {
  if (!building.ruined && building.hp >= building.maxHp) return false;
  const cost = computeTinkerRepairCost(state, content, building);
  if (!canAfford(state.wallet, cost)) return false;
  spendResources(state.wallet, cost);
  const res = repairBuilding(state, content, bus, building.id, true);
  return res.ok;
}

export function runDawnTinkerAutoRepair(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
): number {
  const { tinkerCount, islandWide, sheds } = getTinkerCoverage(state);
  if (tinkerCount <= 0) return 0;

  let repairedCount = 0;
  for (const b of state.buildings.values()) {
    if (b.defId === 'cabin_hearth') continue;
    if (!b.ruined && b.hp >= b.maxHp) continue;
    if (!isBuildingInTinkerRange(b, islandWide, sheds)) continue;
    if (tryTinkerRepairBuilding(state, content, bus, b)) {
      repairedCount++;
    }
  }
  return repairedCount;
}

function scaleRefund75(cost: ResourceCost): ResourceCost {
  const out: Partial<Record<keyof ResourceCost, number>> = {};
  for (const key of Object.keys(cost) as Array<keyof ResourceCost>) {
    const base = cost[key] ?? 0;
    const refund = Math.floor(base * 0.75);
    if (refund > 0) {
      out[key] = refund;
    }
  }
  return out;
}

export function salvageBuilding(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  entityId: EntityId,
): CommandResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  const b = state.buildings.get(entityId);
  if (!b) {
    return { ok: false, reason: 'not_found' };
  }
  const def = content.buildings.get(b.defId);
  if (def.category === 'civic') {
    return { ok: false, reason: 'cannot_salvage_civic' };
  }

  // 75% salvage refund of build cost (+ 75% upgrade cost if T2+)
  creditResources(state.wallet, scaleRefund75(def.cost));
  if (b.level > 1 && def.upgradeCost) {
    creditResources(state.wallet, scaleRefund75(def.upgradeCost));
  }

  // Detach assigned villagers safely (clear jobId too so salvaged workplaces don't leak outputs)
  for (const v of state.villagers.values()) {
    if (v.homeId === b.id) v.homeId = null;
    if (v.workplaceId === b.id) {
      v.workplaceId = null;
      v.jobId = null;
      v.taskKind = 'idle';
      state.world.releaseAllReservationsFor(v.id);
      v.reservedKey = null;
    }
  }

  const grid = state.world.grid;
  const cavern = state.world.cavern;
  for (let dy = 0; dy < b.height; dy++) {
    for (let dx = 0; dx < b.width; dx++) {
      const px = b.tx + dx;
      const py = b.ty + dy;
      if (!state.world.inBounds(px, py)) continue;
      const idx = state.world.tileIndex(px, py);
      if (b.layer === 1) {
        if (cavern.buildingAt[idx] === b.id) {
          cavern.buildingAt[idx] = 0;
        }
        const baseCost =
          (cavern.tileFlags[idx] & TILE_FLAG_PATH) !== 0 ? MOVE_COST_PATH : MOVE_COST_NORMAL;
        state.world.updateMoveCostOnLayer(px, py, 1, baseCost);
        state.world.markCavernDirty(px, py);
      } else {
        if (grid.buildingAt[idx] === b.id) {
          grid.buildingAt[idx] = 0;
        }
        const frozenIce = (state.chemistry.iceMask[idx] & TILE_FLAG_FROZEN_ICE) !== 0;
        const baseCost = frozenIce
          ? MOVE_COST_NORMAL
          : getBaseTerrainMoveCost(
              grid.terrainId[idx],
              grid.tileFlags[idx],
              grid.waterDepth[idx],
            );
        state.world.updateMoveCostOnLayer(px, py, 0, baseCost);
        state.world.markChunkDirty(px, py, DIRTY_TERRAIN | DIRTY_NAV);
        if (def.isWall) {
          state.world.recomputePathWallMaskAround(px, py);
        }
      }
    }
  }

  state.buildings.delete(b.id);
  if (b.layer === 0) {
    state.flowFieldDirty = true;
  }
  state.cozinessDirty = true;
  if (b.layer === 1 && b.defId === 'cavern_lantern') {
    recomputeCavernLightField(state, content);
    state.lightsDirty = true;
  } else if (def.fogPushRadius > 0 || def.isFogAnchor) {
    state.wardFieldDirty = true;
    state.lightsDirty = true;
  }
  state.uiRevision++;

  bus.emit('building:salvaged', {
    entityId: b.id,
    defId: b.defId,
    tx: b.tx,
    ty: b.ty,
    layer: b.layer,
  });
  bus.emit('tile:changed', {
    tx: b.tx,
    ty: b.ty,
    chunkIdx: chunkIndexForTile(state, b.tx, b.ty),
    reason: 'building',
    layer: b.layer,
  });
  return { ok: true, reason: 'ok', entityId: b.id };
}

export function setTowerTargeting(
  state: SimState,
  _bus: SimulationEventBus,
  entityId: EntityId,
  targeting: TowerTargeting,
): CommandResult {
  const b = state.buildings.get(entityId);
  if (!b) {
    return { ok: false, reason: 'not_found' };
  }
  b.targeting = targeting;
  state.uiRevision++;
  return { ok: true, reason: 'ok', entityId: b.id };
}

export function stepBuildingAutoRepair(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  dt: number,
): number {
  if (state.paused || state.phase === 'dawn_summary' || dt <= 0) return 0;

  const { tinkerCount, islandWide, sheds } = getTinkerCoverage(state);
  const hasGideon = hasVillagerPerk(state, content, 'swift_mending');
  const buildRate = 0.2 * (tinkerCount > 0 ? 2.0 : 1.0) * (hasGideon ? 1.3 : 1.0);
  let repairedCount = 0;

  for (const b of state.buildings.values()) {
    // Construction progress acceleration (2x with Tinkers, +30% with Gideon perk)
    if (!b.ruined && b.constructionProgress < 1) {
      b.constructionProgress = Math.min(1, b.constructionProgress + buildRate * dt);
      if (b.constructionProgress >= 1) {
        const def = content.buildings.get(b.defId);
        state.cozinessDirty = true;
        if (b.layer === 1 && b.defId === 'cavern_lantern') {
          recomputeCavernLightField(state, content);
          state.lightsDirty = true;
        } else if (def.fogPushRadius > 0 || def.isFogAnchor) {
          state.wardFieldDirty = true;
          state.lightsDirty = true;
        }
        state.uiRevision++;
      }
    }

    // Dusk Tinker auto-repair sweep for damaged walls/buildings & battered ruins
    if (state.phase === 'dusk' && tinkerCount > 0 && b.defId !== 'cabin_hearth') {
      if (!isBuildingInTinkerRange(b, islandWide, sheds)) continue;
      if (b.ruined) {
        if (tryTinkerRepairBuilding(state, content, bus, b)) {
          repairedCount++;
        }
      } else if (b.hp < b.maxHp) {
        const heal = 18 * tinkerCount * (hasGideon ? 1.3 : 1.0) * dt;
        b.hp = Math.min(b.maxHp, b.hp + heal);
        if (b.hp >= b.maxHp) {
          repairedCount++;
          bus.emit('building:repaired', {
            entityId: b.id,
            defId: b.defId,
            tx: b.tx,
            ty: b.ty,
            byTinker: true,
          });
          state.uiRevision++;
        }
      }
    }
  }

  return repairedCount;
}
