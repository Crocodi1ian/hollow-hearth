import type { ContentRegistries } from '../../content/registry.ts';
import type { SimulationEventBus } from '../../core/events.ts';
import type {
  BuildingId,
  CommandResult,
  EntityId,
  ResourceCost,
  TowerTargeting,
} from '../../core/types.ts';
import {
  DIRTY_NAV,
  DIRTY_TERRAIN,
  MOVE_COST_BUILDING_BREACH,
  MOVE_COST_PATH,
  MOVE_COST_ROUGH,
  MOVE_COST_WALL_BREACH,
  TILE_FLAG_PATH,
} from '../../world/types.ts';
import type { BuildingEntity, SimState } from '../state.ts';
import {
  applyTimberBuildDiscount,
  canAfford,
  creditResources,
  hasVillagerPerk,
  scaleCost,
  spendResources,
  upgradeCabin,
} from './economySystem.ts';
import { chunkIndexForTile, getBaseTerrainMoveCost } from './farmingSystem.ts';
import { markOnboardingFlag } from './onboardingSystem.ts';
import { advanceCozyFavor } from './relationshipSystem.ts';

export const BEACON_DAISY_CHAIN_TILES = 3.5;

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
  if (def.unlockTier > state.reclamationTier) {
    return { ok: false, reason: 'tier_locked' };
  }

  const [w, h] = def.size;
  const grid = state.world.grid;

  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const px = tx + dx;
      const py = ty + dy;
      if (!state.world.inBounds(px, py)) {
        return { ok: false, reason: 'out_of_bounds' };
      }
      if (!state.world.isWalkableTerrain(px, py)) {
        return { ok: false, reason: 'invalid_terrain' };
      }
      const idx = state.world.tileIndex(px, py);
      if (
        grid.buildingAt[idx] !== 0 ||
        grid.obstacleAt[idx] !== 0 ||
        grid.shrineAt[idx] !== 0 ||
        grid.cropAt[idx] !== 0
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

  const effectiveCost = applyTimberBuildDiscount(state, content, def.cost);
  if (!spendResources(state.wallet, effectiveCost)) {
    return { ok: false, reason: 'insufficient_resources' };
  }

  // Cobblestone Path: writes TILE_FLAG_PATH + moveCost=1 WITHOUT occupying buildingAt[]
  if (def.isPathFlag) {
    state.world.setTileFlag(tx, ty, TILE_FLAG_PATH, true);
    state.world.updateMoveCostAt(tx, ty, MOVE_COST_PATH);
    state.world.recomputePathWallMaskAround(tx, ty);
    state.flowFieldDirty = true;
    state.cozinessDirty = true;
    state.uiRevision++;

    advanceCozyFavor(state, 'place_building', defId, 1);
    bus.emit('tile:changed', {
      tx,
      ty,
      chunkIdx: chunkIndexForTile(state, tx, ty),
      reason: 'path',
    });
    bus.emit('building:placed', { entityId: 0, defId, tx, ty });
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
  const instantBuild = def.unlockTier === 0 || def.isFogAnchor;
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

  // Move costs: bramble_snare stays walkable (moveCost=3), briar_wall=18, normal building=24
  const tileMoveCost = def.walkableTrap
    ? MOVE_COST_ROUGH
    : def.isWall
      ? MOVE_COST_WALL_BREACH
      : MOVE_COST_BUILDING_BREACH;

  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const px = tx + dx;
      const py = ty + dy;
      const idx = state.world.tileIndex(px, py);
      grid.buildingAt[idx] = id;
      state.world.updateMoveCostAt(px, py, tileMoveCost);
      state.world.markChunkDirty(px, py, DIRTY_TERRAIN | DIRTY_NAV);
      if (def.isWall) {
        state.world.recomputePathWallMaskAround(px, py);
      }
    }
  }

  state.flowFieldDirty = true;
  state.cozinessDirty = true;
  if (def.fogPushRadius > 0 || def.isFogAnchor) {
    state.wardFieldDirty = true;
    state.lightsDirty = true;
  }
  state.uiRevision++;

  if (def.isFogAnchor) {
    markOnboardingFlag(state, bus, 'placedBeacon');
  }
  if (def.combat !== null) {
    markOnboardingFlag(state, bus, 'builtDefense');
  }
  advanceCozyFavor(state, 'place_building', defId, 1);

  bus.emit('building:placed', { entityId: id, defId, tx, ty });
  bus.emit('tile:changed', {
    tx,
    ty,
    chunkIdx: chunkIndexForTile(state, tx, ty),
    reason: 'building',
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

  const effectiveCost = applyTimberBuildDiscount(state, content, def.upgradeCost);
  if (!spendResources(state.wallet, effectiveCost)) {
    return { ok: false, reason: 'insufficient_resources' };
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
    const tileMoveCost = def.walkableTrap
      ? MOVE_COST_ROUGH
      : def.isWall
        ? MOVE_COST_WALL_BREACH
        : MOVE_COST_BUILDING_BREACH;
    for (let dy = 0; dy < b.height; dy++) {
      for (let dx = 0; dx < b.width; dx++) {
        state.world.updateMoveCostAt(b.tx + dx, b.ty + dy, tileMoveCost);
        state.world.markChunkDirty(b.tx + dx, b.ty + dy, DIRTY_TERRAIN | DIRTY_NAV);
        if (def.isWall) {
          state.world.recomputePathWallMaskAround(b.tx + dx, b.ty + dy);
        }
      }
    }
    state.flowFieldDirty = true;
  }

  state.cozinessDirty = true;
  if (def.fogPushRadius > 0 || def.isFogAnchor || b.defId === 'lantern_workshop') {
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

  // Ensure moveCost reflects intact structure
  const tileMoveCost = def.walkableTrap
    ? MOVE_COST_ROUGH
    : def.isWall
      ? MOVE_COST_WALL_BREACH
      : MOVE_COST_BUILDING_BREACH;
  for (let dy = 0; dy < b.height; dy++) {
    for (let dx = 0; dx < b.width; dx++) {
      state.world.updateMoveCostAt(b.tx + dx, b.ty + dy, tileMoveCost);
      state.world.markChunkDirty(b.tx + dx, b.ty + dy, DIRTY_TERRAIN | DIRTY_NAV);
      if (def.isWall) {
        state.world.recomputePathWallMaskAround(b.tx + dx, b.ty + dy);
      }
    }
  }

  state.flowFieldDirty = true;
  state.cozinessDirty = true;
  if (def.fogPushRadius > 0 || def.isFogAnchor) {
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
  for (let dy = 0; dy < b.height; dy++) {
    for (let dx = 0; dx < b.width; dx++) {
      const px = b.tx + dx;
      const py = b.ty + dy;
      if (!state.world.inBounds(px, py)) continue;
      const idx = state.world.tileIndex(px, py);
      if (grid.buildingAt[idx] === b.id) {
        grid.buildingAt[idx] = 0;
      }
      const baseCost = getBaseTerrainMoveCost(grid.terrainId[idx], grid.tileFlags[idx]);
      state.world.updateMoveCostAt(px, py, baseCost);
      state.world.markChunkDirty(px, py, DIRTY_TERRAIN | DIRTY_NAV);
      if (def.isWall) {
        state.world.recomputePathWallMaskAround(px, py);
      }
    }
  }

  state.buildings.delete(b.id);
  state.flowFieldDirty = true;
  state.cozinessDirty = true;
  if (def.fogPushRadius > 0 || def.isFogAnchor) {
    state.wardFieldDirty = true;
    state.lightsDirty = true;
  }
  state.uiRevision++;

  bus.emit('building:salvaged', {
    entityId: b.id,
    defId: b.defId,
    tx: b.tx,
    ty: b.ty,
  });
  bus.emit('tile:changed', {
    tx: b.tx,
    ty: b.ty,
    chunkIdx: chunkIndexForTile(state, b.tx, b.ty),
    reason: 'building',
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
        if (def.fogPushRadius > 0 || def.isFogAnchor) {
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
