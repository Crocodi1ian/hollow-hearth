import type { ContentRegistries } from '../../content/registry.ts';
import type { SimulationEventBus } from '../../core/events.ts';
import type { CommandResult, ShrineId } from '../../core/types.ts';
import {
  DIRTY_FOG,
  DIRTY_NAV,
  DIRTY_TERRAIN,
  MOVE_COST_BUILDING_BREACH,
  TerrainId,
  TILE_FLAG_RECLAIMED_EVER,
} from '../../world/types.ts';
import { getWarmthTier } from '../state.ts';
import type { BuildingEntity, SimState } from '../types.ts';
import { recomputeCavernLightField } from './cavernSystem.ts';
import {
  applyTimberBuildDiscount,
  spendResources,
} from './economySystem.ts';
import { waterCropTile } from './farmingSystem.ts';
import { getPoeScoutBonus, SHRINE_DISCOVERY_BASE_RADIUS } from './fogSystem.ts';
import { spawnVillagerFromArchetype, tryEnqueueFerryVisitor } from './villagerSystem.ts';

export { SHRINE_DISCOVERY_BASE_RADIUS };

function isSurfaceLandTerrain(terrain: number): boolean {
  return terrain >= TerrainId.SHOALS_BEACH;
}

export function countCleansedBiomeShrines(
  state: SimState,
  content: ContentRegistries,
): number {
  let count = 0;
  for (const sh of state.shrines.values()) {
    const def = content.shrines.get(sh.shrineId);
    if (def.countsTowardSixShrines && sh.cleansed) {
      count++;
    }
  }
  return count;
}

export function evaluateReclamationTier(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
): void {
  const cleansedSix = countCleansedBiomeShrines(state, content);
  let targetTier = state.reclamationTier;

  for (const tierDef of content.reclamationTiers) {
    if (tierDef.tier <= targetTier) continue;
    if (tierDef.tier === 5) {
      if (state.lighthouseLit || (state.reclaimedPct >= 95 && cleansedSix >= 6)) {
        targetTier = 5;
      }
    } else if (
      state.reclaimedPct >= tierDef.reclaimedPctMin &&
      cleansedSix >= tierDef.shrinesMin
    ) {
      targetTier = tierDef.tier;
    }
  }

  if (targetTier > state.reclamationTier) {
    state.reclamationTier = targetTier;
    const achieved =
      content.reclamationTiers[Math.min(content.reclamationTiers.length - 1, targetTier)];
    state.uiRevision++;
    bus.emit('tier:advanced', {
      newTier: targetTier,
      titleKey: achieved.title,
    });
  }
}

/**
 * Single authoritative 1 Hz shrine discovery & reclamation progression pass.
 * Fixes the P1 dual-shrine-radius bug by using ONE constant (`SHRINE_DISCOVERY_BASE_RADIUS`)
 * across both surface Shrines and the optional subterranean Deepheart Crystal Sanctum.
 */
export function stepProgression1Hz(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
): void {
  if (state.phase === 'dawn_summary') return;

  const poeBonus = getPoeScoutBonus(state, content);
  const discoverChainDist = SHRINE_DISCOVERY_BASE_RADIUS + poeBonus;
  const cavernDiscoverRSq = (SHRINE_DISCOVERY_BASE_RADIUS + 2) ** 2;

  for (const sh of state.shrines.values()) {
    if (sh.pulseTimer > 0) {
      sh.pulseTimer = Math.max(0, sh.pulseTimer - 1);
    }
    if (sh.discovered) continue;

    let spotted = false;
    if (sh.layer === 1) {
      // Subterranean Deepheart Sanctum discovery via cavern exploration, Cavern Lanterns, or Pipistrelle
      if (state.discoveredPortalsCount > 0) {
        const idx = state.world.tileIndex(sh.tx, sh.ty);
        if (state.world.cavern.lightField[idx] >= 0.9) {
          spotted = true;
        }
        if (!spotted) {
          for (const v of state.villagers.values()) {
            if (v.layer !== 1) continue;
            const dx = v.x - (sh.tx + 0.5);
            const dy = v.y - (sh.ty + 0.5);
            if (dx * dx + dy * dy <= cavernDiscoverRSq) {
              spotted = true;
              break;
            }
          }
        }
        if (!spotted) {
          for (const b of state.buildings.values()) {
            if (b.ruined || b.layer !== 1 || b.defId !== 'cavern_lantern') continue;
            const dx = b.tx + 0.5 - (sh.tx + 0.5);
            const dy = b.ty + 0.5 - (sh.ty + 0.5);
            if (dx * dx + dy * dy <= 144) {
              spotted = true;
              break;
            }
          }
        }
      }
    } else {
      spotted = state.world.isWithinSafeHavenChain(sh.tx, sh.ty, discoverChainDist);
    }

    if (spotted) {
      sh.discovered = true;
      state.lightsDirty = true;
      state.uiRevision++;
      bus.emit('shrine:discovered', {
        shrineId: sh.shrineId,
        tx: sh.tx,
        ty: sh.ty,
        layer: sh.layer,
      });
    }
  }

  evaluateReclamationTier(state, content, bus);
}

function clearMiasmaBurst(
  state: SimState,
  cx: number,
  cy: number,
  radius: number,
): number {
  const grid = state.world.grid;
  const r = Math.ceil(radius);
  const rSq = radius * radius;
  const minX = Math.max(0, cx - r);
  const maxX = Math.min(grid.width - 1, cx + r);
  const minY = Math.max(0, cy - r);
  const maxY = Math.min(grid.height - 1, cy + r);
  let newlyCleared = 0;

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy > rSq) continue;
      const idx = state.world.tileIndex(x, y);
      const isLand = isSurfaceLandTerrain(grid.terrainId[idx]);
      if (grid.islandMiasma[idx] >= 0.35 && isLand) {
        newlyCleared++;
      }
      grid.islandMiasma[idx] = 0;
      grid.tileFlags[idx] |= TILE_FLAG_RECLAIMED_EVER;
      state.world.markChunkDirty(x, y, DIRTY_TERRAIN | DIRTY_FOG);
    }
  }

  let totalReclaimed = 0;
  for (let i = 0; i < grid.islandMiasma.length; i++) {
    if (isSurfaceLandTerrain(grid.terrainId[i]) && grid.islandMiasma[i] < 0.35) {
      totalReclaimed++;
    }
  }
  state.world.reclaimedLandTiles = totalReclaimed;
  state.reclaimedPct =
    state.world.totalLandTiles > 0
      ? Math.min(100, (totalReclaimed / state.world.totalLandTiles) * 100)
      : 100;
  grid.miasmaVersion++;
  return newlyCleared;
}

export function cleanseShrine(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  shrineId: ShrineId,
): CommandResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }

  const sh = state.shrines.get(shrineId);
  const def = content.shrines.tryGet(shrineId);
  if (!sh || !def) {
    return { ok: false, reason: 'not_found' };
  }

  // Per #13: avoid double-charging sunken_lighthouse_cape.cleanseCost vs grand_lighthouse.cost!
  if (def.isLighthouseCape) {
    return lightGrandLighthouse(state, content, bus);
  }

  if (sh.cleansed) {
    return { ok: false, reason: 'already_done_today' };
  }

  if (sh.layer === 1) {
    // Subterranean Deepheart Crystal Sanctum requires cave portal access or discovery
    const reachableCave = sh.discovered || state.discoveredPortalsCount > 0;
    if (!reachableCave) {
      return { ok: false, reason: 'portal_undiscovered' };
    }
  } else {
    const idx = state.world.tileIndex(sh.tx, sh.ty);
    const reachable =
      state.world.grid.islandMiasma[idx] < 0.35 ||
      state.world.isWithinSafeHavenChain(sh.tx, sh.ty, SHRINE_DISCOVERY_BASE_RADIUS);
    if (!reachable) {
      return { ok: false, reason: 'in_fog' };
    }
  }

  if (!spendResources(state.wallet, def.cleanseCost)) {
    return { ok: false, reason: 'insufficient_resources' };
  }

  sh.discovered = true;
  sh.cleansed = true;
  sh.pulseTimer = 3.5;

  if (def.isFerryPier) {
    state.ferryPierRestored = true;
  }

  let newlyCleared = 0;
  if (sh.layer === 1) {
    if (shrineId === 'deepheart_sanctum') {
      state.deepheartCleansed = true;
      state.buffs.deepheartShieldToday = true;
    }
    recomputeCavernLightField(state, content);
    state.world.markCavernDirty(sh.tx, sh.ty);
  } else {
    newlyCleared = clearMiasmaBurst(state, sh.tx, sh.ty, def.fogPushRadius);
  }

  let rescuedVillagerId: number | undefined;
  if (def.rescuesVillagerId !== null) {
    const rescued = spawnVillagerFromArchetype(
      state,
      content,
      bus,
      def.rescuesVillagerId,
      'shrine',
      sh.tx + 0.5,
      Math.min(state.world.grid.height - 1.5, sh.ty + 1.2),
    );
    if (rescued) {
      rescuedVillagerId = rescued.id;
    }
  }

  // Unlock companion pet so player can adopt via ADOPT_PET
  if (def.unlocksPetId !== null) {
    const pet = state.pets.get(def.unlocksPetId);
    if (pet && !pet.adopted) {
      pet.x = sh.tx + 0.5;
      pet.y = sh.ty + 0.5;
      pet.prevX = pet.x;
      pet.prevY = pet.y;
    }
  }

  state.wardFieldDirty = true;
  state.lightsDirty = true;
  state.cozinessDirty = true;
  state.uiRevision++;

  if (newlyCleared > 0) {
    bus.emit('fog:reclaimed', {
      newlyClearedTiles: newlyCleared,
      reclaimedPct: state.reclaimedPct,
      originX: sh.tx + 0.5,
      originY: sh.ty + 0.5,
    });
  }

  bus.emit('shrine:cleansed', {
    shrineId,
    tx: sh.tx,
    ty: sh.ty,
    rescuedVillagerId,
    unlockedPetId: def.unlocksPetId ?? undefined,
    layer: sh.layer,
  });

  evaluateReclamationTier(state, content, bus);
  return { ok: true, reason: 'ok', entityId: sh.id };
}

export function useShrineBlessing(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  shrineId: ShrineId,
): CommandResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  const sh = state.shrines.get(shrineId);
  if (!sh) {
    return { ok: false, reason: 'not_found' };
  }
  if (!sh.cleansed) {
    return { ok: false, reason: 'shrine_locked' };
  }
  if (sh.usedToday) {
    return { ok: false, reason: 'already_done_today' };
  }

  sh.usedToday = true;
  sh.pulseTimer = 2.5;

  switch (shrineId) {
    case 'hollow_hearth_stump':
      state.wallet.timber += 8;
      break;
    case 'sun_gourd_shrine':
      // +15% harvest yield bonus for today (read in farmingSystem) + 2 pumpkin seeds
      state.seeds.cinder_pumpkin += 2;
      break;
    case 'forgotten_wishing_well':
      for (const crop of state.crops.values()) {
        if (!crop.wateredToday) {
          waterCropTile(state, bus, crop.tx, crop.ty, undefined, crop.layer);
        }
      }
      break;
    case 'ancient_runed_waystone':
      state.wallet.embers += 20;
      break;
    case 'cinder_press_arbor': {
      state.cabinWarmth = Math.min(state.cabinMaxWarmth, state.cabinWarmth + 15);
      const cabin = state.buildings.get(state.cabinBuildingId);
      bus.emit('cabin:stoked', {
        tx: cabin ? cabin.tx : state.world.cabinAnchor.tx,
        ty: cabin ? cabin.ty : state.world.cabinAnchor.ty,
        warmth: state.cabinWarmth,
        warmthTier: getWarmthTier(state.cabinWarmth),
      });
      break;
    }
    case 'witchstone_bell_tower':
      state.wallet.witchstone += 2;
      break;
    case 'old_ferry_pier':
      tryEnqueueFerryVisitor(state, content, bus, true);
      break;
    case 'sunken_lighthouse_cape': {
      state.world.grid.seaFogCurr.fill(0);
      state.world.grid.seaFogVersion++;
      state.cabinWarmth = Math.min(state.cabinMaxWarmth, state.cabinWarmth + 10);
      for (const b of state.buildings.values()) {
        const def = content.buildings.get(b.defId);
        if (!b.ruined && def.isFogAnchor && def.overbrightBonus > 0) {
          b.overbright = true;
        }
      }
      state.wardFieldDirty = true;
      state.lightsDirty = true;
      break;
    }
    case 'deepheart_sanctum': {
      state.wallet.witchstone += 2;
      state.buffs.deepheartShieldToday = true;
      state.cabinWarmth = Math.min(state.cabinMaxWarmth, state.cabinWarmth + 10);
      break;
    }
  }

  state.uiRevision++;
  bus.emit('shrine:blessing', {
    shrineId,
    tx: sh.tx,
    ty: sh.ty,
  });
  return { ok: true, reason: 'ok', entityId: sh.id };
}

export function lightGrandLighthouse(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
): CommandResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  if (state.lighthouseLit) {
    return { ok: false, reason: 'already_done_today' };
  }

  const cape = state.shrines.get('sunken_lighthouse_cape');
  if (!cape) {
    return { ok: false, reason: 'not_found' };
  }

  const capeIdx = state.world.tileIndex(cape.tx, cape.ty);
  const capeReclaimed = state.world.grid.islandMiasma[capeIdx] < 0.35;
  const cleansedSix = countCleansedBiomeShrines(state, content);

  // Preserves exact 6-Surface-Shrine / 80%-Reclaimed Grand Harbor Lighthouse requirement!
  if (!capeReclaimed || (cleansedSix < 6 && state.reclaimedPct < 80)) {
    return { ok: false, reason: 'lighthouse_requirements_unmet' };
  }

  // Single charge only (never double-charge cape.cleanseCost + grand_lighthouse.cost!)
  const lhDef = content.buildings.get('grand_lighthouse');
  const effectiveCost = applyTimberBuildDiscount(state, content, lhDef.cost);
  if (!spendResources(state.wallet, effectiveCost)) {
    return { ok: false, reason: 'insufficient_resources' };
  }

  cape.discovered = true;
  cape.cleansed = true;
  cape.pulseTimer = 5.0;
  state.lighthouseLit = true;
  state.trophyUnlocked = true;

  // Register Grand Harbor Lighthouse structure if not already placed
  let lhEntity: BuildingEntity | undefined;
  for (const b of state.buildings.values()) {
    if (b.defId === 'grand_lighthouse') {
      lhEntity = b;
      break;
    }
  }
  if (!lhEntity) {
    const id = state.nextEntityId++;
    const tx = Math.max(0, Math.min(state.world.grid.width - lhDef.size[0], cape.tx - 1));
    const ty = Math.max(0, Math.min(state.world.grid.height - lhDef.size[1], cape.ty - 1));
    lhEntity = {
      id,
      defId: 'grand_lighthouse',
      tx,
      ty,
      width: lhDef.size[0],
      height: lhDef.size[1],
      layer: 0,
      level: 1,
      hp: lhDef.maxHp,
      maxHp: lhDef.maxHp,
      ruined: false,
      constructionProgress: 1,
      overbright: true,
      cooldown: 0,
      lastAngle: 0,
      pulseTimer: 5,
      targeting: 'closest',
      assignedVillagerIds: [],
    };
    state.buildings.set(id, lhEntity);
    state.world.updateMoveCostOnLayer(cape.tx, cape.ty, 0, MOVE_COST_BUILDING_BREACH);
    state.world.markChunkDirty(cape.tx, cape.ty, DIRTY_TERRAIN | DIRTY_NAV | DIRTY_FOG);
  }

  // Banish 100% of Ancient Island Miasma shore-to-shore!
  const grid = state.world.grid;
  let newlyCleared = 0;
  for (let i = 0; i < grid.islandMiasma.length; i++) {
    const isLand = isSurfaceLandTerrain(grid.terrainId[i]);
    if (isLand && grid.islandMiasma[i] >= 0.35) {
      newlyCleared++;
    }
    grid.islandMiasma[i] = 0;
    grid.seaFogCurr[i] = 0;
    grid.seaFogNext[i] = 0;
    if (isLand) {
      grid.tileFlags[i] |= TILE_FLAG_RECLAIMED_EVER;
    }
  }
  for (let i = 0; i < grid.chunkDirty.length; i++) {
    grid.chunkDirty[i] |= DIRTY_TERRAIN | DIRTY_FOG;
  }
  grid.miasmaVersion++;
  grid.seaFogVersion++;

  state.world.reclaimedLandTiles = state.world.totalLandTiles;
  state.reclaimedPct = 100;

  for (const sh of state.shrines.values()) {
    if (sh.layer === 0) {
      sh.discovered = true;
    }
  }

  state.wardFieldDirty = true;
  state.lightsDirty = true;
  state.cozinessDirty = true;
  state.uiRevision++;

  evaluateReclamationTier(state, content, bus);

  bus.emit('lighthouse:lit', { tx: cape.tx, ty: cape.ty });
  bus.emit('fog:reclaimed', {
    newlyClearedTiles: newlyCleared,
    reclaimedPct: 100,
    originX: cape.tx + 0.5,
    originY: cape.ty + 0.5,
  });
  bus.emit('notice:feedback', {
    code: 'lighthouse_victory',
    severity: 'good',
  });
  return { ok: true, reason: 'ok', entityId: lhEntity.id };
}

export function resetShrinesForDawn(state: SimState): void {
  for (const sh of state.shrines.values()) {
    sh.usedToday = false;
  }
}
