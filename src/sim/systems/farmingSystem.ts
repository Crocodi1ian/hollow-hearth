import type { ContentRegistries } from '../../content/registry.ts';
import type { SimulationEventBus } from '../../core/events.ts';
import type { CommandResult, CropId, EntityId, PetId } from '../../core/types.ts';
import {
  BIOME_INDEX_TO_ID,
  CHUNK_SIZE,
  DIRTY_NAV,
  DIRTY_TERRAIN,
  MOVE_COST_BOG,
  MOVE_COST_IMPASSABLE,
  MOVE_COST_NORMAL,
  MOVE_COST_PATH,
  MOVE_COST_ROUGH,
  TerrainId,
  TILE_FLAG_FERTILE_LOAM,
  TILE_FLAG_PATH,
  TILE_FLAG_TILLED,
  TILE_FLAG_WATERED,
  TILE_FLAG_WATERED_BONUS,
} from '../../world/types.ts';
import type { CropEntity, SimState } from '../state.ts';
import { creditResources, getPetScaledValue, hasVillagerPerk } from './economySystem.ts';
import { markOnboardingFlag } from './onboardingSystem.ts';
import { advanceCozyFavor } from './relationshipSystem.ts';

export function getBaseTerrainMoveCost(terrain: number, tileFlags: number): number {
  if ((tileFlags & TILE_FLAG_PATH) !== 0) return MOVE_COST_PATH;
  switch (terrain) {
    case TerrainId.DEEP_OCEAN:
    case TerrainId.SHALLOW_WATER:
    case TerrainId.CLIFF_ROCK:
      return MOVE_COST_IMPASSABLE;
    case TerrainId.MARSH_BOG:
      return MOVE_COST_BOG;
    case TerrainId.SHOALS_BEACH:
    case TerrainId.BASALT_CRAG:
      return MOVE_COST_ROUGH;
    default:
      return MOVE_COST_NORMAL;
  }
}

export function chunkIndexForTile(state: SimState, tx: number, ty: number): number {
  const chx = Math.floor(tx / CHUNK_SIZE);
  const chy = Math.floor(ty / CHUNK_SIZE);
  return chy * state.world.grid.chunksX + chx;
}

export function waterCropTile(
  state: SimState,
  bus: SimulationEventBus,
  tx: number,
  ty: number,
  source?: { byPet?: PetId; byVillager?: EntityId },
): boolean {
  if (!state.world.inBounds(tx, ty)) return false;
  const idx = state.world.tileIndex(tx, ty);
  const cropId = state.world.grid.cropAt[idx];
  if (cropId === 0) return false;
  const crop = state.crops.get(cropId);
  if (!crop || crop.wateredToday) return false;

  crop.wateredToday = true;
  crop.wateredBonus = true;
  state.world.setTileFlag(tx, ty, TILE_FLAG_WATERED, true);
  state.world.setTileFlag(tx, ty, TILE_FLAG_WATERED_BONUS, true);
  state.uiRevision++;

  bus.emit('crop:watered', {
    tx,
    ty,
    byPet: source?.byPet,
    byVillager: source?.byVillager,
  });
  bus.emit('tile:changed', {
    tx,
    ty,
    chunkIdx: chunkIndexForTile(state, tx, ty),
    reason: 'water',
  });
  return true;
}

export function tendTile(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  tx: number,
  ty: number,
  seedId?: CropId,
): CommandResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  if (!state.world.inBounds(tx, ty)) {
    return { ok: false, reason: 'out_of_bounds' };
  }

  const grid = state.world.grid;
  const idx = state.world.tileIndex(tx, ty);

  if (grid.islandMiasma[idx] >= 0.35) {
    return { ok: false, reason: 'in_fog' };
  }
  if (!state.world.isWalkableTerrain(tx, ty)) {
    return { ok: false, reason: 'invalid_terrain' };
  }
  if (
    grid.buildingAt[idx] !== 0 ||
    grid.obstacleAt[idx] !== 0 ||
    grid.shrineAt[idx] !== 0 ||
    (grid.tileFlags[idx] & TILE_FLAG_PATH) !== 0
  ) {
    return { ok: false, reason: 'occupied' };
  }

  // 1. Existing crop on tile: Harvest if ripe, else Water (0-energy!)
  const existingCropId = grid.cropAt[idx];
  if (existingCropId !== 0) {
    const crop = state.crops.get(existingCropId);
    if (!crop) {
      grid.cropAt[idx] = 0;
    } else {
      const def = content.crops.get(crop.cropId);
      const isRipe = crop.growth >= def.growthDays && crop.perennialCooldown <= 0;
      if (isRipe) {
        return harvestCropEntity(state, content, bus, crop);
      }
      if (crop.wateredToday) {
        return { ok: false, reason: 'already_watered' };
      }
      waterCropTile(state, bus, tx, ty);
      return { ok: true, reason: 'ok', entityId: crop.id };
    }
  }

  // 2. Empty tilled soil: Plant seed
  if ((grid.tileFlags[idx] & TILE_FLAG_TILLED) !== 0) {
    const chosenCrop = seedId ?? state.selectedSeed;
    if (!content.crops.has(chosenCrop)) {
      return { ok: false, reason: 'not_found' };
    }
    if (state.seeds[chosenCrop] <= 0) {
      return { ok: false, reason: 'no_seeds' };
    }
    state.seeds[chosenCrop] -= 1;

    const id = state.nextEntityId++;
    const entity: CropEntity = {
      id,
      cropId: chosenCrop,
      tx,
      ty,
      growth: 0,
      wateredToday: false,
      wateredBonus: false,
      perennialCooldown: 0,
    };
    state.crops.set(id, entity);
    grid.cropAt[idx] = id;
    state.world.markChunkDirty(tx, ty, DIRTY_TERRAIN);
    state.uiRevision++;

    bus.emit('crop:planted', { tx, ty, cropId: chosenCrop });
    return { ok: true, reason: 'ok', entityId: id };
  }

  // 3. Untilled reclaimed land: Till soil (0-energy!)
  state.world.setTileFlag(tx, ty, TILE_FLAG_TILLED, true);
  if (BIOME_INDEX_TO_ID[grid.biomeIndex[idx]] === 'pumpkin_patch_hollow') {
    state.world.setTileFlag(tx, ty, TILE_FLAG_FERTILE_LOAM, true);
  }
  state.uiRevision++;

  bus.emit('tile:changed', {
    tx,
    ty,
    chunkIdx: chunkIndexForTile(state, tx, ty),
    reason: 'till',
  });
  return { ok: true, reason: 'ok' };
}

function harvestCropEntity(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  crop: CropEntity,
): CommandResult {
  const def = content.crops.get(crop.cropId);
  const idx = state.world.tileIndex(crop.tx, crop.ty);

  // Watered crops reliably trigger 2x harvest; unwatered crops scale with Coziness & Pippa's 3-Heart perk
  let doubled = crop.wateredBonus;
  if (!doubled) {
    let chance = state.cozinessStars * 0.08;
    if (hasVillagerPerk(state, content, 'bountiful_vines')) {
      chance += 0.15;
    }
    if (chance > 0) {
      doubled = state.rngSim.chance(Math.min(0.95, chance));
    }
  }

  const mult = doubled ? 2 : 1;
  const sunGourdBlessed = state.shrines.get('sun_gourd_shrine')?.usedToday === true;
  const sunGourdMult = sunGourdBlessed ? 1.15 : 1.0;

  let embers = Math.round(def.harvestEmbers * mult * sunGourdMult);
  let provisions = def.harvestProvisions * mult;
  let itemCount = 1 * mult;

  // Pip the Toad boosts marsh berry / herb yields
  if (
    (crop.cropId === 'wisp_berry' || crop.cropId === 'salt_lavender') &&
    getPetScaledValue(state, content, 'pip_toad') > 0
  ) {
    embers += 2;
    provisions += 1;
  }

  state.wallet.embers += embers;
  state.wallet.provisions += provisions;
  state.wallet[def.harvestItemId] += itemCount;
  if (def.bonusResourceId) {
    state.wallet[def.bonusResourceId] += 1 * mult;
  }

  if (def.perennial) {
    // Perennial crops (Cinder Apple) stay rooted and regrow every growthDays
    crop.growth = 0;
    crop.perennialCooldown = def.growthDays;
    crop.wateredToday = false;
    crop.wateredBonus = false;
    state.world.setTileFlag(crop.tx, crop.ty, TILE_FLAG_WATERED, false);
    state.world.setTileFlag(crop.tx, crop.ty, TILE_FLAG_WATERED_BONUS, false);
  } else {
    state.crops.delete(crop.id);
    state.world.grid.cropAt[idx] = 0;
    state.world.setTileFlag(crop.tx, crop.ty, TILE_FLAG_WATERED, false);
    state.world.setTileFlag(crop.tx, crop.ty, TILE_FLAG_WATERED_BONUS, false);
  }

  if (def.glowColor) {
    state.lightsDirty = true;
  }
  state.world.markChunkDirty(crop.tx, crop.ty, DIRTY_TERRAIN);
  state.uiRevision++;

  markOnboardingFlag(state, bus, 'harvested');
  advanceCozyFavor(state, 'harvest_crop', crop.cropId, 1);

  bus.emit('crop:harvested', {
    tx: crop.tx,
    ty: crop.ty,
    cropId: crop.cropId,
    doubled,
    embers,
    provisions,
  });
  return { ok: true, reason: 'ok', entityId: crop.id };
}

export function clearObstacle(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  tx: number,
  ty: number,
): CommandResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  if (!state.world.inBounds(tx, ty)) {
    return { ok: false, reason: 'out_of_bounds' };
  }

  const grid = state.world.grid;
  const idx = state.world.tileIndex(tx, ty);
  if (grid.islandMiasma[idx] >= 0.35) {
    return { ok: false, reason: 'in_fog' };
  }

  const obsId = grid.obstacleAt[idx];
  if (obsId === 0) {
    return { ok: false, reason: 'not_found' };
  }
  const obs = state.obstacles.get(obsId);
  if (!obs) {
    grid.obstacleAt[idx] = 0;
    return { ok: false, reason: 'not_found' };
  }

  obs.hp -= 1;
  if (obs.hp <= 0) {
    const def = content.obstacles[obs.kind];
    creditResources(state.wallet, def.drops);
    state.obstacles.delete(obsId);
    grid.obstacleAt[idx] = 0;

    const restoredCost = getBaseTerrainMoveCost(grid.terrainId[idx], grid.tileFlags[idx]);
    state.world.updateMoveCostAt(tx, ty, restoredCost);
    state.world.markChunkDirty(tx, ty, DIRTY_TERRAIN | DIRTY_NAV);
    state.flowFieldDirty = true;
    state.uiRevision++;

    bus.emit('obstacle:hit', {
      tx,
      ty,
      kind: obs.kind,
      cleared: true,
      drops: def.drops,
    });
    bus.emit('tile:changed', {
      tx,
      ty,
      chunkIdx: chunkIndexForTile(state, tx, ty),
      reason: 'obstacle',
    });
    return { ok: true, reason: 'ok', entityId: obsId };
  }

  state.uiRevision++;
  bus.emit('obstacle:hit', {
    tx,
    ty,
    kind: obs.kind,
    cleared: false,
  });
  return { ok: true, reason: 'ok', entityId: obsId };
}

export function buySeed(
  state: SimState,
  content: ContentRegistries,
  _bus: SimulationEventBus,
  cropId: CropId,
  count: number,
): CommandResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  const def = content.crops.tryGet(cropId);
  if (!def) {
    return { ok: false, reason: 'not_found' };
  }

  const qty = Math.max(1, Math.floor(count || 1));
  const totalCost = def.seedCostEmbers * qty;
  if (state.wallet.embers < totalCost) {
    return { ok: false, reason: 'insufficient_resources' };
  }

  state.wallet.embers -= totalCost;
  state.seeds[cropId] += qty;
  state.uiRevision++;
  return { ok: true, reason: 'ok' };
}

export function stepFarmingDaily(
  state: SimState,
  content: ContentRegistries,
  _bus: SimulationEventBus,
): number {
  const moonGrowthMult = content.moonModifiers[state.moonModifier].cropGrowthMult;
  const hasHazelPerk = hasVillagerPerk(state, content, 'dew_kissed_loam');

  // Collect Tier 2 Glass Greenhouse farmsteads (+25% growth within 7 tiles)
  const greenhouses: Array<{ x: number; y: number }> = [];
  for (const b of state.buildings.values()) {
    if (!b.ruined && b.defId === 'farmstead_shed' && b.level >= 2) {
      greenhouses.push({ x: b.tx + b.width * 0.5, y: b.ty + b.height * 0.5 });
    }
  }

  let cropsMatured = 0;

  for (const crop of state.crops.values()) {
    const def = content.crops.get(crop.cropId);
    const idx = state.world.tileIndex(crop.tx, crop.ty);
    const biomeId = BIOME_INDEX_TO_ID[state.world.grid.biomeIndex[idx]] ?? 'whispering_pine_woods';
    const biomeDef = content.biomes.get(biomeId);
    let growthMult = Math.max(0.75, biomeDef.cropGrowthMult) * Math.max(1.0, moonGrowthMult);

    for (const gh of greenhouses) {
      const dx = crop.tx + 0.5 - gh.x;
      const dy = crop.ty + 0.5 - gh.y;
      if (dx * dx + dy * dy <= 49) {
        growthMult *= 1.25;
        break;
      }
    }

    const wasRipe = crop.growth >= def.growthDays && crop.perennialCooldown <= 0;

    if (crop.perennialCooldown > 0) {
      crop.perennialCooldown = Math.max(0, crop.perennialCooldown - growthMult);
    }
    if (crop.growth < def.growthDays) {
      crop.growth = Math.min(def.growthDays, crop.growth + growthMult);
    }

    const isNowRipe = crop.growth >= def.growthDays && crop.perennialCooldown <= 0;
    if (!wasRipe && isNowRipe) {
      cropsMatured++;
      if (def.glowColor) {
        state.lightsDirty = true;
      }
    }

    // Watered state transitions cleanly to the new morning
    if (crop.wateredToday) {
      crop.wateredBonus = true;
      state.world.setTileFlag(crop.tx, crop.ty, TILE_FLAG_WATERED_BONUS, true);
      crop.wateredToday = false;
      state.world.setTileFlag(crop.tx, crop.ty, TILE_FLAG_WATERED, false);
    } else if (!isNowRipe && !hasHazelPerk) {
      crop.wateredBonus = false;
      state.world.setTileFlag(crop.tx, crop.ty, TILE_FLAG_WATERED_BONUS, false);
    }
  }

  return cropsMatured;
}
