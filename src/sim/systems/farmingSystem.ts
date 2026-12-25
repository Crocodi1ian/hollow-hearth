import type { ContentRegistries } from '../../content/registry.ts';
import type { SimulationEventBus } from '../../core/events.ts';
import type { CommandResult, CropId, EntityId, PetId, WorldLayer } from '../../core/types.ts';
import {
  BIOME_INDEX_TO_ID,
  CAVERN_BIOME_INDEX_TO_ID,
  CHUNK_SIZE,
  DIRTY_NAV,
  DIRTY_TERRAIN,
  MOVE_COST_BOG,
  MOVE_COST_IMPASSABLE,
  MOVE_COST_NORMAL,
  MOVE_COST_PATH,
  MOVE_COST_ROUGH,
  MOVE_COST_SHALLOW_FORD,
  TerrainId,
  TILE_FLAG_FERTILE_LOAM,
  TILE_FLAG_PATH,
  TILE_FLAG_TILLED,
  TILE_FLAG_WATERED,
  TILE_FLAG_WATERED_BONUS,
} from '../../world/types.ts';
import type { CropEntity, SimState } from '../types.ts';
import { creditResources, getPetScaledValue, hasVillagerPerk } from './economySystem.ts';
import { isCropFireflyPollinated } from './chemistrySystem.ts';
import { markOnboardingFlag } from './onboardingSystem.ts';
import { advanceCozyFavor } from './relationshipSystem.ts';

export const RAIN_AUTO_WATER_THRESHOLD = 0.3;
export const SOIL_WETNESS_AUTO_WATER_THRESHOLD = 0.55;
export const STREAM_MOISTURE_RADIUS = 3;
export const HIGHLAND_FROST_CHILL_ELEV = 5.0;

export function getBaseTerrainMoveCost(
  terrain: number,
  tileFlags: number,
  waterDepth = 0,
): number {
  if ((tileFlags & TILE_FLAG_PATH) !== 0) return MOVE_COST_PATH;
  switch (terrain) {
    case TerrainId.DEEP_OCEAN:
    case TerrainId.SHALLOW_WATER:
    case TerrainId.CLIFF_ROCK:
    case TerrainId.FRESHWATER_POND:
      return MOVE_COST_IMPASSABLE;
    case TerrainId.FRESHWATER_STREAM:
      return waterDepth >= 0.25 ? MOVE_COST_IMPASSABLE : MOVE_COST_SHALLOW_FORD;
    case TerrainId.MARSH_BOG:
      return MOVE_COST_BOG;
    case TerrainId.SHOALS_BEACH:
    case TerrainId.BASALT_CRAG:
      return MOVE_COST_ROUGH;
    case TerrainId.SWITCHBACK_RAMP:
    default:
      return MOVE_COST_NORMAL;
  }
}

export function chunkIndexForTile(state: SimState, tx: number, ty: number): number {
  const chx = Math.floor(tx / CHUNK_SIZE);
  const chy = Math.floor(ty / CHUNK_SIZE);
  return chy * state.world.grid.chunksX + chx;
}

export function isFreshwaterTile(state: SimState, idx: number): boolean {
  const grid = state.world.grid;
  const t = grid.terrainId[idx];
  if (t === TerrainId.DEEP_OCEAN || t === TerrainId.SHALLOW_WATER) return false;
  return (
    grid.waterDepth[idx] > 0 ||
    t === TerrainId.FRESHWATER_STREAM ||
    t === TerrainId.FRESHWATER_POND
  );
}

export function isNearFreshwater(
  state: SimState,
  tx: number,
  ty: number,
  radius = STREAM_MOISTURE_RADIUS,
): boolean {
  const grid = state.world.grid;
  const r = Math.ceil(radius);
  const rSq = radius * radius;
  const minX = Math.max(0, tx - r);
  const maxX = Math.min(grid.width - 1, tx + r);
  const minY = Math.max(0, ty - r);
  const maxY = Math.min(grid.height - 1, ty + r);

  for (let y = minY; y <= maxY; y++) {
    const dy = y - ty;
    const dySq = dy * dy;
    const rowOff = y * grid.width;
    for (let x = minX; x <= maxX; x++) {
      const dx = x - tx;
      if (dx * dx + dySq > rSq) continue;
      if (isFreshwaterTile(state, rowOff + x)) {
        return true;
      }
    }
  }
  return false;
}

function isNearIntactGlowcapBed(state: SimState, tx: number, ty: number, radius = 2): boolean {
  const rSq = radius * radius;
  for (const b of state.buildings.values()) {
    if (b.ruined || b.layer !== 1 || b.defId !== 'glowcap_bed') continue;
    if (tx >= b.tx && tx < b.tx + b.width && ty >= b.ty && ty < b.ty + b.height) {
      return true;
    }
    const cx = b.tx + b.width * 0.5;
    const cy = b.ty + b.height * 0.5;
    const dx = tx + 0.5 - cx;
    const dy = ty + 0.5 - cy;
    if (dx * dx + dy * dy <= rSq) {
      return true;
    }
  }
  return false;
}

function getWindmillFarmYieldMult(state: SimState, tx: number, ty: number): number {
  let mult = 1.0;
  const isGale = state.weather.current === 'leaf_gale';
  for (const b of state.buildings.values()) {
    if (b.ruined || b.layer !== 0 || b.defId !== 'weathervane_windmill') continue;
    if (b.constructionProgress < 1) continue;
    const dx = tx + 0.5 - (b.tx + b.width * 0.5);
    const dy = ty + 0.5 - (b.ty + b.height * 0.5);
    if (dx * dx + dy * dy <= 100) {
      const bonus = b.level > 1 || isGale ? 1.2 : 1.15;
      if (bonus > mult) mult = bonus;
    }
  }
  return mult;
}

export function waterCropTile(
  state: SimState,
  bus: SimulationEventBus,
  tx: number,
  ty: number,
  source?: { byPet?: PetId; byVillager?: EntityId; byRain?: boolean },
  layer: WorldLayer = 0,
): boolean {
  if (!state.world.inBounds(tx, ty)) return false;
  const idx = state.world.tileIndex(tx, ty);
  const cropId =
    layer === 1 ? state.world.cavern.cropAt[idx] : state.world.grid.cropAt[idx];
  if (cropId === 0) return false;
  const crop = state.crops.get(cropId);
  if (!crop || crop.wateredToday) return false;

  crop.wateredToday = true;
  crop.wateredBonus = true;
  if (layer === 1) {
    state.world.cavern.tileFlags[idx] |= TILE_FLAG_WATERED | TILE_FLAG_WATERED_BONUS;
    state.world.markCavernDirty(tx, ty);
  } else {
    state.world.setTileFlag(tx, ty, TILE_FLAG_WATERED, true);
    state.world.setTileFlag(tx, ty, TILE_FLAG_WATERED_BONUS, true);
  }
  state.uiRevision++;

  bus.emit('crop:watered', {
    tx,
    ty,
    byPet: source?.byPet,
    byVillager: source?.byVillager,
    byRain: source?.byRain,
  });
  bus.emit('tile:changed', {
    tx,
    ty,
    chunkIdx: chunkIndexForTile(state, tx, ty),
    reason: 'water',
    layer,
  });
  return true;
}

/**
 * 1 Hz Weather & Stream crop hydration coupling:
 * - Rain (rainIntensity >= 0.30) or wet soil (wetness >= 0.55) automatically hydrates outdoor crops.
 * - Tiles within r <= 3 of freshwater (waterDepth > 0) gain passive soil moisture.
 * - Subterranean self-hydrating crops (glowcap_mushroom) stay continuously hydrated.
 */
export function stepCropWeatherHydration1Hz(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
): number {
  if (state.crops.size === 0) return 0;

  const grid = state.world.grid;
  const isRaining = state.weather.rainIntensity >= RAIN_AUTO_WATER_THRESHOLD;
  let hydratedCount = 0;

  for (const crop of state.crops.values()) {
    const idx = state.world.tileIndex(crop.tx, crop.ty);
    const def = content.crops.get(crop.cropId);

    if (crop.layer === 1 || def.selfHydrating) {
      if (!crop.wateredToday) {
        if (waterCropTile(state, bus, crop.tx, crop.ty, undefined, crop.layer)) {
          hydratedCount++;
        }
      }
      continue;
    }

    // Passive stream moisture halo for outdoor crops within r <= 3 of freshwater
    if (isNearFreshwater(state, crop.tx, crop.ty, STREAM_MOISTURE_RADIUS)) {
      if (grid.wetness[idx] < 0.58) {
        grid.wetness[idx] = 0.58;
      }
    }

    if (!crop.wateredToday && (isRaining || grid.wetness[idx] >= SOIL_WETNESS_AUTO_WATER_THRESHOLD)) {
      if (waterCropTile(state, bus, crop.tx, crop.ty, { byRain: isRaining }, 0)) {
        hydratedCount++;
      }
    }
  }

  return hydratedCount;
}

export function tendTile(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  tx: number,
  ty: number,
  seedId?: CropId,
  layer: WorldLayer = 0,
): CommandResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  if (!state.world.inBounds(tx, ty)) {
    return { ok: false, reason: 'out_of_bounds' };
  }

  const idx = state.world.tileIndex(tx, ty);

  // Subterranean Cavern Farming (layer === 1): Glowcap Shrooms on Mycelium Hollow or Glowcap Fungal Beds
  if (layer === 1) {
    const cavern = state.world.cavern;
    if (cavern.solid[idx] !== 0 || cavern.waterDepth[idx] >= 0.25 || !state.world.isWalkableOnLayer(tx, ty, 1)) {
      return { ok: false, reason: 'invalid_terrain' };
    }
    if (
      cavern.obstacleAt[idx] !== 0 ||
      cavern.shrineAt[idx] !== 0 ||
      cavern.portalAt[idx] !== 0 ||
      (cavern.tileFlags[idx] & TILE_FLAG_PATH) !== 0
    ) {
      return { ok: false, reason: 'occupied' };
    }

    let onGlowcapBed = false;
    const bId = cavern.buildingAt[idx];
    if (bId !== 0) {
      const b = state.buildings.get(bId);
      if (!b || b.ruined || b.defId !== 'glowcap_bed') {
        return { ok: false, reason: 'occupied' };
      }
      onGlowcapBed = true;
    }

    const existingCropId = cavern.cropAt[idx];
    if (existingCropId !== 0) {
      const crop = state.crops.get(existingCropId);
      if (!crop) {
        cavern.cropAt[idx] = 0;
      } else {
        const def = content.crops.get(crop.cropId);
        const isRipe = crop.growth >= def.growthDays && crop.perennialCooldown <= 0;
        if (isRipe) {
          return harvestCropEntity(state, content, bus, crop);
        }
        if (crop.wateredToday) {
          return { ok: false, reason: 'already_watered' };
        }
        waterCropTile(state, bus, tx, ty, undefined, 1);
        return { ok: true, reason: 'ok', entityId: crop.id };
      }
    }

    const isMycelium = CAVERN_BIOME_INDEX_TO_ID[cavern.biomeIndex[idx]] === 'mycelium_hollow';
    const canFarmHere = onGlowcapBed || isMycelium || isNearIntactGlowcapBed(state, tx, ty, 2);
    if (!canFarmHere) {
      return { ok: false, reason: 'invalid_terrain' };
    }

    // Plant immediately if tilled OR sitting directly on a Glowcap Bed
    if ((cavern.tileFlags[idx] & TILE_FLAG_TILLED) !== 0 || onGlowcapBed) {
      const chosenCrop = seedId ?? state.selectedSeed;
      const cropDef = content.crops.tryGet(chosenCrop);
      if (!cropDef) {
        return { ok: false, reason: 'not_found' };
      }
      if (cropDef.layer !== 1) {
        return { ok: false, reason: 'wrong_layer' };
      }
      if (state.seeds[chosenCrop] <= 0) {
        return { ok: false, reason: 'no_seeds' };
      }
      state.seeds[chosenCrop] -= 1;

      const selfHydrated = Boolean(cropDef.selfHydrating);
      const id = state.nextEntityId++;
      const entity: CropEntity = {
        id,
        cropId: chosenCrop,
        tx,
        ty,
        layer: 1,
        growth: 0,
        wateredToday: selfHydrated,
        wateredBonus: selfHydrated,
        perennialCooldown: 0,
      };
      state.crops.set(id, entity);
      cavern.cropAt[idx] = id;
      cavern.tileFlags[idx] |= TILE_FLAG_TILLED;
      if (selfHydrated) {
        cavern.tileFlags[idx] |= TILE_FLAG_WATERED | TILE_FLAG_WATERED_BONUS;
      }
      state.world.markCavernDirty(tx, ty);
      state.uiRevision++;

      bus.emit('crop:planted', { tx, ty, cropId: chosenCrop, layer: 1 });
      return { ok: true, reason: 'ok', entityId: id };
    }

    // Untilled cavern mycelium soil -> till
    cavern.tileFlags[idx] |= TILE_FLAG_TILLED;
    state.world.markCavernDirty(tx, ty);
    state.uiRevision++;
    bus.emit('tile:changed', {
      tx,
      ty,
      chunkIdx: chunkIndexForTile(state, tx, ty),
      reason: 'till',
      layer: 1,
    });
    return { ok: true, reason: 'ok' };
  }

  // Surface Island Farming (layer === 0)
  const grid = state.world.grid;

  if (grid.islandMiasma[idx] >= 0.35) {
    return { ok: false, reason: 'in_fog' };
  }
  if (!state.world.isWalkableTerrain(tx, ty) || isFreshwaterTile(state, idx)) {
    return { ok: false, reason: 'invalid_terrain' };
  }
  if (
    grid.buildingAt[idx] !== 0 ||
    grid.obstacleAt[idx] !== 0 ||
    grid.shrineAt[idx] !== 0 ||
    grid.cavePortalAt[idx] !== 0 ||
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
      waterCropTile(state, bus, tx, ty, undefined, 0);
      return { ok: true, reason: 'ok', entityId: crop.id };
    }
  }

  // 2. Empty tilled soil: Plant seed
  if ((grid.tileFlags[idx] & TILE_FLAG_TILLED) !== 0) {
    const chosenCrop = seedId ?? state.selectedSeed;
    const cropDef = content.crops.tryGet(chosenCrop);
    if (!cropDef) {
      return { ok: false, reason: 'not_found' };
    }
    if (cropDef.layer !== 0) {
      return { ok: false, reason: 'wrong_layer' };
    }
    if (cropDef.minElevation !== undefined && grid.elevation[idx] < cropDef.minElevation) {
      return { ok: false, reason: 'invalid_terrain' };
    }
    if (state.seeds[chosenCrop] <= 0) {
      return { ok: false, reason: 'no_seeds' };
    }
    state.seeds[chosenCrop] -= 1;

    const autoHydratedByRain = state.weather.rainIntensity >= RAIN_AUTO_WATER_THRESHOLD;
    const autoHydrated = autoHydratedByRain || grid.wetness[idx] >= SOIL_WETNESS_AUTO_WATER_THRESHOLD;

    const id = state.nextEntityId++;
    const entity: CropEntity = {
      id,
      cropId: chosenCrop,
      tx,
      ty,
      layer: 0,
      growth: 0,
      wateredToday: autoHydrated,
      wateredBonus: autoHydrated,
      perennialCooldown: 0,
    };
    state.crops.set(id, entity);
    grid.cropAt[idx] = id;
    if (autoHydrated) {
      state.world.setTileFlag(tx, ty, TILE_FLAG_WATERED, true);
      state.world.setTileFlag(tx, ty, TILE_FLAG_WATERED_BONUS, true);
    }
    state.world.markChunkDirty(tx, ty, DIRTY_TERRAIN);
    state.uiRevision++;

    bus.emit('crop:planted', { tx, ty, cropId: chosenCrop, layer: 0 });
    if (autoHydrated) {
      bus.emit('crop:watered', { tx, ty, byRain: autoHydratedByRain });
    }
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
    layer: 0,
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

  // Watered crops reliably trigger 2x harvest; unwatered crops scale with Coziness, Pippa's perk, & Firefly pollination
  const fireflyMigration = crop.layer === 0 && state.activeEvent?.id === 'firefly_migration';
  const fireflyPollinated =
    crop.layer === 0 && (fireflyMigration || isCropFireflyPollinated(state, crop.tx, crop.ty));
  let doubled = crop.wateredBonus || fireflyMigration;
  if (!doubled) {
    let chance = state.cozinessStars * 0.08;
    if (hasVillagerPerk(state, content, 'bountiful_vines')) {
      chance += 0.15;
    }
    if (fireflyPollinated) {
      chance += 0.25;
    }
    if (chance > 0) {
      doubled = state.rngSim.chance(Math.min(0.95, chance));
    }
  }

  const mult = doubled ? 2 : 1;
  const sunGourdBlessed = state.shrines.get('sun_gourd_shrine')?.usedToday === true;
  const sunGourdMult = sunGourdBlessed ? 1.15 : 1.0;

  // Frostleaf Mint gains a 2x yield bonus during Moonlit Frost or Autumn Drizzle!
  const frostleafWeatherBonus =
    crop.cropId === 'frostleaf_mint' &&
    (state.weather.current === 'moonlit_frost' || state.weather.current === 'autumn_drizzle');
  const mintMult = frostleafWeatherBonus ? 2 : 1;
  if (frostleafWeatherBonus) {
    doubled = true;
  }

  // Nearby Weathervane Windmill adds +15% farm yield (+20% at T2 or Leaf Gale)
  const windmillMult = crop.layer === 0 ? getWindmillFarmYieldMult(state, crop.tx, crop.ty) : 1.0;

  let embers = Math.round(def.harvestEmbers * mult * mintMult * sunGourdMult * windmillMult);
  let provisions = def.harvestProvisions * mult * mintMult;
  const itemCount = 1 * mult * mintMult;

  // Pip the Toad: marsh berry/lavender bonus + Rev 4.0 +25% drizzle/stream yield boost
  const pipVal = getPetScaledValue(state, content, 'pip_toad');
  if (pipVal > 0) {
    if (crop.cropId === 'wisp_berry' || crop.cropId === 'salt_lavender') {
      embers += 2;
      provisions += 1;
    }
    if (
      crop.layer === 0 &&
      (state.weather.current === 'autumn_drizzle' ||
        isNearFreshwater(state, crop.tx, crop.ty, STREAM_MOISTURE_RADIUS))
    ) {
      embers = Math.round(embers * 1.25);
    }
  }

  state.wallet.embers += embers;
  state.wallet.provisions += provisions;
  state.wallet[def.harvestItemId] += itemCount;
  if (def.bonusResourceId) {
    state.wallet[def.bonusResourceId] += 1 * mult * mintMult;
  }

  if (def.perennial) {
    // Perennial crops (Cinder Apple) stay rooted and regrow every growthDays
    crop.growth = 0;
    crop.perennialCooldown = def.growthDays;
    crop.wateredToday = false;
    crop.wateredBonus = false;
    if (crop.layer === 1) {
      state.world.cavern.tileFlags[idx] &= ~(TILE_FLAG_WATERED | TILE_FLAG_WATERED_BONUS);
      state.world.markCavernDirty(crop.tx, crop.ty);
    } else {
      state.world.setTileFlag(crop.tx, crop.ty, TILE_FLAG_WATERED, false);
      state.world.setTileFlag(crop.tx, crop.ty, TILE_FLAG_WATERED_BONUS, false);
    }
  } else {
    state.crops.delete(crop.id);
    if (crop.layer === 1) {
      state.world.cavern.cropAt[idx] = 0;
      state.world.cavern.tileFlags[idx] &= ~(TILE_FLAG_WATERED | TILE_FLAG_WATERED_BONUS);
      state.world.markCavernDirty(crop.tx, crop.ty);
    } else {
      state.world.grid.cropAt[idx] = 0;
      state.world.setTileFlag(crop.tx, crop.ty, TILE_FLAG_WATERED, false);
      state.world.setTileFlag(crop.tx, crop.ty, TILE_FLAG_WATERED_BONUS, false);
    }
  }

  if (def.glowColor) {
    state.lightsDirty = true;
  }
  if (crop.layer === 0) {
    state.world.markChunkDirty(crop.tx, crop.ty, DIRTY_TERRAIN);
  }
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
    layer: crop.layer,
  });
  return { ok: true, reason: 'ok', entityId: crop.id };
}

export function clearObstacle(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  tx: number,
  ty: number,
  layer: WorldLayer = 0,
): CommandResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  if (!state.world.inBounds(tx, ty)) {
    return { ok: false, reason: 'out_of_bounds' };
  }

  const idx = state.world.tileIndex(tx, ty);

  if (layer === 1) {
    const cavern = state.world.cavern;
    const obsId = cavern.obstacleAt[idx];
    if (obsId === 0) {
      return { ok: false, reason: 'not_found' };
    }
    const obs = state.obstacles.get(obsId);
    if (!obs) {
      cavern.obstacleAt[idx] = 0;
      return { ok: false, reason: 'not_found' };
    }

    obs.hp -= 1;
    if (obs.hp <= 0) {
      const def = content.obstacles[obs.kind];
      creditResources(state.wallet, def.drops);
      state.obstacles.delete(obsId);
      cavern.obstacleAt[idx] = 0;

      const restoredCost =
        (cavern.tileFlags[idx] & TILE_FLAG_PATH) !== 0 ? MOVE_COST_PATH : MOVE_COST_NORMAL;
      state.world.updateMoveCostOnLayer(tx, ty, 1, restoredCost);
      state.world.markCavernDirty(tx, ty);
      state.uiRevision++;

      bus.emit('obstacle:hit', {
        tx,
        ty,
        kind: obs.kind,
        cleared: true,
        drops: def.drops,
        layer: 1,
      });
      bus.emit('tile:changed', {
        tx,
        ty,
        chunkIdx: chunkIndexForTile(state, tx, ty),
        reason: 'obstacle',
        layer: 1,
      });
      return { ok: true, reason: 'ok', entityId: obsId };
    }

    state.uiRevision++;
    bus.emit('obstacle:hit', {
      tx,
      ty,
      kind: obs.kind,
      cleared: false,
      layer: 1,
    });
    return { ok: true, reason: 'ok', entityId: obsId };
  }

  const grid = state.world.grid;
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

    const restoredCost = getBaseTerrainMoveCost(
      grid.terrainId[idx],
      grid.tileFlags[idx],
      grid.waterDepth[idx],
    );
    state.world.updateMoveCostOnLayer(tx, ty, 0, restoredCost);
    state.world.markChunkDirty(tx, ty, DIRTY_TERRAIN | DIRTY_NAV);
    state.flowFieldDirty = true;
    state.uiRevision++;

    bus.emit('obstacle:hit', {
      tx,
      ty,
      kind: obs.kind,
      cleared: true,
      drops: def.drops,
      layer: 0,
    });
    bus.emit('tile:changed', {
      tx,
      ty,
      chunkIdx: chunkIndexForTile(state, tx, ty),
      reason: 'obstacle',
      layer: 0,
    });
    return { ok: true, reason: 'ok', entityId: obsId };
  }

  state.uiRevision++;
  bus.emit('obstacle:hit', {
    tx,
    ty,
    kind: obs.kind,
    cleared: false,
    layer: 0,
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
  if (!state.sandboxRules.creativeFreeBuild) {
    const totalCost = def.seedCostEmbers * qty;
    if (state.wallet.embers < totalCost) {
      return { ok: false, reason: 'insufficient_resources' };
    }
    state.wallet.embers -= totalCost;
  }

  state.seeds[cropId] += qty;
  state.uiRevision++;
  return { ok: true, reason: 'ok' };
}

export function stepFarmingDaily(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
): number {
  // Apply any rain, stream wetness, or self-hydration before daily growth resolves
  stepCropWeatherHydration1Hz(state, content, bus);

  const moonGrowthMult = content.moonModifiers[state.moonModifier].cropGrowthMult;
  const hasHazelPerk = hasVillagerPerk(state, content, 'dew_kissed_loam');
  const isMoonlitFrost =
    state.weather.current === 'moonlit_frost' || state.weather.frostIntensity >= 0.5;
  const globalFrostWard = state.buffs.frostwardDaysLeft > 0 || state.buffs.deepheartShieldToday;
  const isRaining = state.weather.rainIntensity >= RAIN_AUTO_WATER_THRESHOLD;

  // Collect Tier 2 Glass Greenhouse farmsteads (+25% growth), surface frost warmers, and cavern lanterns
  const greenhouses: Array<{ x: number; y: number }> = [];
  const frostWarmers: Array<{ x: number; y: number; rSq: number }> = [];
  const cavernLanterns: Array<{ x: number; y: number; rSq: number }> = [];

  for (const b of state.buildings.values()) {
    if (b.ruined) continue;
    const cx = b.tx + b.width * 0.5;
    const cy = b.ty + b.height * 0.5;

    if (b.layer === 1) {
      if (b.defId === 'cavern_lantern') {
        const rad = 9 + (b.overbright ? 2 : 0) + (b.level > 1 ? 2 : 0);
        cavernLanterns.push({ x: cx, y: cy, rSq: rad * rad });
      }
      continue;
    }

    if (b.defId === 'farmstead_shed') {
      frostWarmers.push({ x: cx, y: cy, rSq: 49 });
      if (b.level >= 2) {
        greenhouses.push({ x: cx, y: cy });
      }
    } else if (b.defId === 'hearth_beacon') {
      const r = 9 + (b.crystalLensInstalled ? 2 : 0);
      frostWarmers.push({ x: cx, y: cy, rSq: r * r });
    } else if (b.defId === 'lantern_spire') {
      const r = 11 + (b.crystalLensInstalled ? 2 : 0);
      frostWarmers.push({ x: cx, y: cy, rSq: r * r });
    } else if (b.defId === 'cabin_hearth') {
      frostWarmers.push({ x: cx, y: cy, rSq: 121 });
    } else if (b.defId === 'hearth_bonfire') {
      frostWarmers.push({ x: cx, y: cy, rSq: 49 });
    }
  }

  const emberFox = state.pets.get('ember_fox');
  if (emberFox && emberFox.adopted) {
    frostWarmers.push({ x: emberFox.x, y: emberFox.y, rSq: 36 });
  }

  let cropsMatured = 0;

  for (const crop of state.crops.values()) {
    const def = content.crops.get(crop.cropId);
    const idx = state.world.tileIndex(crop.tx, crop.ty);
    let growthMult: number;

    if (crop.layer === 1) {
      // Subterranean Glowcap Shrooms are immune to Frost & Sea-Fog; boosted by Glowcap Beds & Cavern Lanterns
      growthMult = Math.max(1.0, moonGrowthMult);
      const onBed = state.world.cavern.buildingAt[idx] !== 0;
      let litBoost = onBed;
      if (!litBoost) {
        for (const cl of cavernLanterns) {
          const dx = crop.tx + 0.5 - cl.x;
          const dy = crop.ty + 0.5 - cl.y;
          if (dx * dx + dy * dy <= cl.rSq) {
            litBoost = true;
            break;
          }
        }
      }
      if (litBoost) {
        growthMult *= 1.2;
      }
    } else {
      const biomeId = BIOME_INDEX_TO_ID[state.world.grid.biomeIndex[idx]] ?? 'whispering_pine_woods';
      const biomeDef = content.biomes.get(biomeId);
      growthMult = Math.max(0.75, biomeDef.cropGrowthMult) * Math.max(1.0, moonGrowthMult);

      for (const gh of greenhouses) {
        const dx = crop.tx + 0.5 - gh.x;
        const dy = crop.ty + 0.5 - gh.y;
        if (dx * dx + dy * dy <= 49) {
          growthMult *= 1.25;
          break;
        }
      }

      // Rev 5.0 Systemic Chemistry: Ash-Enriched Soil (+40%), Alluvial/Deer Fertility & Firefly Pollination (+25% / +30%)
      const chem = state.chemistry;
      const ashVal = chem.ash[idx];
      if (ashVal > 0.05) {
        growthMult *= 1 + 0.4 * Math.min(1, ashVal);
      }
      const nonAshExtraFert = Math.max(0, chem.fertility[idx] - 0.75 - ashVal * 0.4);
      if (nonAshExtraFert > 0.02) {
        growthMult *= 1 + nonAshExtraFert * 0.5;
      }
      if (state.activeEvent?.id === 'firefly_migration') {
        growthMult *= 1.3;
      } else if (isCropFireflyPollinated(state, crop.tx, crop.ty)) {
        growthMult *= 1.25;
      }

      // Moonlit Frost highland chill (-15% growth above 5.0m unless warmed by heat/hearth or Frostleaf Mint)
      if (
        isMoonlitFrost &&
        !globalFrostWard &&
        crop.cropId !== 'frostleaf_mint' &&
        state.world.grid.elevation[idx] > HIGHLAND_FROST_CHILL_ELEV
      ) {
        let warmed = chem.heat[idx] >= 0.2;
        if (!warmed) {
          for (const w of frostWarmers) {
            const dx = crop.tx + 0.5 - w.x;
            const dy = crop.ty + 0.5 - w.y;
            if (dx * dx + dy * dy <= w.rSq) {
              warmed = true;
              break;
            }
          }
        }
        if (!warmed) {
          growthMult *= 0.85;
        }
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
    if (crop.layer === 1 || def.selfHydrating) {
      crop.wateredToday = true;
      crop.wateredBonus = true;
      state.world.cavern.tileFlags[idx] |= TILE_FLAG_WATERED | TILE_FLAG_WATERED_BONUS;
    } else if (crop.wateredToday) {
      crop.wateredBonus = true;
      state.world.setTileFlag(crop.tx, crop.ty, TILE_FLAG_WATERED_BONUS, true);
      if (!isRaining) {
        crop.wateredToday = false;
        state.world.setTileFlag(crop.tx, crop.ty, TILE_FLAG_WATERED, false);
      }
    } else if (!isNowRipe && !hasHazelPerk) {
      crop.wateredBonus = false;
      state.world.setTileFlag(crop.tx, crop.ty, TILE_FLAG_WATERED_BONUS, false);
    }
  }

  return cropsMatured;
}
