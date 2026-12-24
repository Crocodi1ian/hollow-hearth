import type { ContentRegistries } from '../../content/registry.ts';
import type { SimulationEventBus } from '../../core/events.ts';
import type { CommandResult, WorldLayer } from '../../core/types.ts';
import {
  CAVERN_BIOME_INDEX_TO_ID,
  MOVE_COST_NORMAL,
  TerrainId,
  type CavePortal,
} from '../../world/types.ts';
import type { SimState } from '../types.ts';
import { creditResources } from './economySystem.ts';
import { getPoeScoutBonus } from './fogSystem.ts';

const PORTAL_AUTO_DISCOVER_RADIUS = 4.0;
const ENTITY_PORTAL_SCOUT_RADIUS = 4.5;
const DEEPHEART_SHRINE_ID = 'deepheart_sanctum' as const;

function countDiscoveredPortals(portals: readonly CavePortal[]): number {
  let count = 0;
  for (let i = 0; i < portals.length; i++) {
    if (portals[i].discovered) count++;
  }
  return count;
}

function stampCavernLightDisc(
  lightField: Float32Array,
  solid: Uint8Array,
  width: number,
  height: number,
  cx: number,
  cy: number,
  radius: number,
  power: number,
): void {
  if (radius <= 0 || power <= 0) return;
  const r = Math.ceil(radius);
  const minX = Math.max(0, Math.floor(cx) - r);
  const maxX = Math.min(width - 1, Math.ceil(cx) + r);
  const minY = Math.max(0, Math.floor(cy) - r);
  const maxY = Math.min(height - 1, Math.ceil(cy) + r);
  const invRSq = 1 / (radius * radius);

  for (let y = minY; y <= maxY; y++) {
    const dy = y + 0.5 - cy;
    const dySq = dy * dy;
    const rowOff = y * width;
    for (let x = minX; x <= maxX; x++) {
      const idx = rowOff + x;
      if (solid[idx] !== 0) continue;
      const dx = x + 0.5 - cx;
      const dSq = dx * dx + dySq;
      if (dSq < radius * radius) {
        const falloff = 1 - dSq * invRSq;
        lightField[idx] += falloff * power;
      }
    }
  }
}

/**
 * Recomputes `world.cavern.lightField` (0..2) from static subterranean biome bounce,
 * exposed Witchstone veins / Glowcap clusters, Cave Portals, placed Cavern Crystal Lanterns,
 * Glowcap Beds, and the Deepheart Crystal Sanctum.
 */
export function recomputeCavernLightField(
  state: SimState,
  content: ContentRegistries,
): void {
  const cavern = state.world.cavern;
  const { width, height, solid, biomeIndex, lightField } = cavern;
  const size = width * height;
  const sanctumBonus = state.deepheartCleansed ? 0.35 : 0;

  // 1. Base ambient glow per carved cavern zone
  for (let i = 0; i < size; i++) {
    if (solid[i] !== 0) {
      lightField[i] = 0;
      continue;
    }
    const biomeId = CAVERN_BIOME_INDEX_TO_ID[biomeIndex[i]];
    const def = content.cavernBiomes.get(biomeId);
    lightField[i] = def.baseLight * 0.45 + sanctumBonus;
  }

  // 2. Cave Portal entrance light spill
  const portals = state.world.portals;
  for (let i = 0; i < portals.length; i++) {
    const p = portals[i];
    stampCavernLightDisc(lightField, solid, width, height, p.cavernTx + 0.5, p.cavernTy + 0.5, 4.5, 0.65);
  }

  // 3. Static bioluminescent subterranean obstacles (Witchstone veins & Glowcap clusters)
  for (const obs of state.obstacles.values()) {
    if (obs.layer !== 1) continue;
    if (obs.kind === 'witchstone_vein') {
      stampCavernLightDisc(lightField, solid, width, height, obs.tx + 0.5, obs.ty + 0.5, 3.5, 0.55);
    } else if (obs.kind === 'glowcap_cluster') {
      stampCavernLightDisc(lightField, solid, width, height, obs.tx + 0.5, obs.ty + 0.5, 3.0, 0.5);
    }
  }

  // 4. Placed subterranean buildings (Cavern Crystal Lanterns & Glowcap Beds)
  const pipistrelleAdopted = state.pets.get('pipistrelle_bat')?.adopted === true;
  for (const b of state.buildings.values()) {
    if (b.layer !== 1 || b.ruined || b.constructionProgress < 1) continue;
    const def = content.buildings.get(b.defId);
    if (def.fogPushRadius <= 0) continue;

    let radius = def.fogPushRadius;
    if (b.defId === 'cavern_lantern') {
      if (b.level > 1) radius += 2;
      if (b.overbright) radius += def.overbrightBonus;
      if (pipistrelleAdopted) radius += 2;
    }
    const power = b.defId === 'cavern_lantern' ? 1.35 : 0.75;
    stampCavernLightDisc(
      lightField,
      solid,
      width,
      height,
      b.tx + b.width * 0.5,
      b.ty + b.height * 0.5,
      radius,
      power,
    );
  }

  // 5. Deepheart Crystal Sanctum monolith
  const dh = state.shrines.get(DEEPHEART_SHRINE_ID);
  if (dh) {
    const def = content.shrines.get(DEEPHEART_SHRINE_ID);
    const radius = dh.cleansed ? Math.max(18, def.fogPushRadius) : 5.5;
    const power = dh.cleansed ? 1.65 : 0.75;
    stampCavernLightDisc(lightField, solid, width, height, dh.tx + 0.5, dh.ty + 0.5, radius, power);
  }

  // Clamp cleanly to [0, 2]
  for (let i = 0; i < size; i++) {
    const v = lightField[i];
    if (v < 0) lightField[i] = 0;
    else if (v > 2) lightField[i] = 2;
  }

  cavern.cavernVersion++;
}

/**
 * Switches the player's active diorama layer between Surface (`0`) and Subterranean Cavern (`1`).
 */
export function setActiveLayer(
  state: SimState,
  bus: SimulationEventBus,
  layer: WorldLayer,
  portalId?: number,
): CommandResult {
  const portals = state.world.portals;

  if (layer === 1) {
    let targetPortal: CavePortal | undefined;
    if (portalId !== undefined) {
      targetPortal = portals.find((p) => p.id === portalId);
      if (!targetPortal) {
        return { ok: false, reason: 'not_found' };
      }
      if (!targetPortal.discovered) {
        return { ok: false, reason: 'portal_undiscovered' };
      }
    } else {
      targetPortal = portals.find((p) => p.discovered);
      if (!targetPortal) {
        return { ok: false, reason: 'portal_undiscovered' };
      }
    }

    state.activeLayer = 1;
    state.uiRevision++;
    bus.emit('cavern:layerChanged', {
      layer: 1,
      portalId: targetPortal.id,
      focusX: targetPortal.cavernTx + 0.5,
      focusY: targetPortal.cavernTy + 0.5,
    });
    return { ok: true, reason: 'ok' };
  }

  // Returning to Surface layer (0)
  let focusX = state.world.cabinAnchor.tx + 1.5;
  let focusY = state.world.cabinAnchor.ty + 1.5;
  if (portalId !== undefined) {
    const portal = portals.find((p) => p.id === portalId);
    if (portal) {
      focusX = portal.surfaceExitTx + 0.5;
      focusY = portal.surfaceExitTy + 0.5;
    }
  }

  state.activeLayer = 0;
  state.uiRevision++;
  bus.emit('cavern:layerChanged', {
    layer: 0,
    portalId,
    focusX,
    focusY,
  });
  return { ok: true, reason: 'ok' };
}

/**
 * Discovers a surface Cave Mouth portal, enabling subterranean cutaway exploration and commuting.
 */
export function discoverCavePortal(
  state: SimState,
  bus: SimulationEventBus,
  portalId: number,
): CommandResult {
  const portal = state.world.portals.find((p) => p.id === portalId);
  if (!portal) {
    return { ok: false, reason: 'not_found' };
  }
  if (portal.discovered) {
    state.discoveredPortalsCount = countDiscoveredPortals(state.world.portals);
    return { ok: true, reason: 'ok' };
  }

  portal.discovered = true;
  state.discoveredPortalsCount = countDiscoveredPortals(state.world.portals);
  state.lightsDirty = true;
  state.uiRevision++;

  bus.emit('cavern:portalDiscovered', {
    portalId: portal.id,
    surfaceTx: portal.surfaceTx,
    surfaceTy: portal.surfaceTy,
    cavernBiome: portal.cavernBiome,
  });
  bus.emit('notice:feedback', {
    code: 'cavern_discovered',
    severity: 'good',
    param: portal.name,
  });

  return { ok: true, reason: 'ok' };
}

/**
 * Forages subterranean Glowcap clusters or mines exposed Witchstone veins / stalagmites on `layer = 1`.
 */
export function forageCavernNode(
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

  const cavern = state.world.cavern;
  const idx = state.world.tileIndex(tx, ty);
  if (cavern.solid[idx] !== 0) {
    return { ok: false, reason: 'invalid_terrain' };
  }

  const obsId = cavern.obstacleAt[idx];
  if (obsId === 0) {
    return { ok: false, reason: 'not_found' };
  }

  const obs = state.obstacles.get(obsId);
  if (!obs || obs.layer !== 1) {
    cavern.obstacleAt[idx] = 0;
    return { ok: false, reason: 'not_found' };
  }

  const def = content.obstacles[obs.kind];
  obs.hp -= 1;

  if (obs.hp <= 0) {
    state.obstacles.delete(obs.id);
    cavern.obstacleAt[idx] = 0;
    state.world.updateMoveCostOnLayer(tx, ty, 1, MOVE_COST_NORMAL);
    state.world.markCavernDirty(tx, ty);
    creditResources(state.wallet, def.drops);

    // Wild Glowcap clusters also yield a spore seed for subterranean Glowcap Beds
    if (obs.kind === 'glowcap_cluster') {
      state.seeds.glowcap_mushroom += 1;
    }

    recomputeCavernLightField(state, content);
    state.lightsDirty = true;
    state.uiRevision++;

    bus.emit('obstacle:hit', {
      tx,
      ty,
      kind: obs.kind,
      cleared: true,
      drops: def.drops,
      layer: 1,
    });
    return { ok: true, reason: 'ok', entityId: obs.id };
  }

  state.uiRevision++;
  bus.emit('obstacle:hit', {
    tx,
    ty,
    kind: obs.kind,
    cleared: false,
    layer: 1,
  });
  return { ok: true, reason: 'ok', entityId: obs.id };
}

/**
 * Grants the daily Deepheart Crystal Sanctum blessing at Dawn (+2 Witchstone + Storm Shield)
 * once the subterranean shrine has been cleansed.
 */
export function runDawnDeepheartBlessing(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
): void {
  const dh = state.shrines.get(DEEPHEART_SHRINE_ID);
  const isCleansed = state.deepheartCleansed || dh?.cleansed === true;
  state.deepheartCleansed = isCleansed;

  if (!isCleansed) {
    state.buffs.deepheartShieldToday = false;
    return;
  }

  state.wallet.witchstone += 2;
  state.buffs.deepheartShieldToday = true;
  recomputeCavernLightField(state, content);
  state.lightsDirty = true;
  state.uiRevision++;

  if (dh) {
    bus.emit('shrine:blessing', {
      shrineId: DEEPHEART_SHRINE_ID,
      tx: dh.tx,
      ty: dh.ty,
    });
  }
}

function isPortalWithinReclaimedLand(
  state: SimState,
  portal: CavePortal,
  radius: number,
): boolean {
  const grid = state.world.grid;
  const r = Math.ceil(radius);
  const rSq = radius * radius;
  const minX = Math.max(0, portal.surfaceTx - r);
  const maxX = Math.min(grid.width - 1, portal.surfaceTx + r);
  const minY = Math.max(0, portal.surfaceTy - r);
  const maxY = Math.min(grid.height - 1, portal.surfaceTy + r);

  for (let y = minY; y <= maxY; y++) {
    const dy = y - portal.surfaceTy;
    const dySq = dy * dy;
    const rowOff = y * grid.width;
    for (let x = minX; x <= maxX; x++) {
      const dx = x - portal.surfaceTx;
      if (dx * dx + dySq > rSq) continue;
      const idx = rowOff + x;
      if (grid.terrainId[idx] > TerrainId.SHALLOW_WATER && grid.islandMiasma[idx] < 0.35) {
        return true;
      }
    }
  }
  return false;
}

/**
 * 1 Hz CavernSystem step:
 * - Auto-discovers Cave Portals within 4 tiles of reclaimed land, villagers, or Poe/Pipistrelle scouting
 * - Syncs Deepheart Sanctum discovery/cleansed lighting
 * - Grants Thermal Spring warmth & cozy underground shelter comfort
 */
export function stepCavern1Hz(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
): void {
  if (state.phase === 'dawn_summary') return;

  const portals = state.world.portals;
  const poeBonus = getPoeScoutBonus(state, content);
  const pipistrelle = state.pets.get('pipistrelle_bat');
  const poe = state.pets.get('poe_raven');
  const reclaimScoutRadius =
    PORTAL_AUTO_DISCOVER_RADIUS + poeBonus * 0.5 + (pipistrelle?.adopted ? 2.5 : 0);
  const entityRadiusSq = ENTITY_PORTAL_SCOUT_RADIUS * ENTITY_PORTAL_SCOUT_RADIUS;

  // 1. Auto-discover Cave Portals
  for (let i = 0; i < portals.length; i++) {
    const portal = portals[i];
    if (portal.discovered) continue;

    let spotted = isPortalWithinReclaimedLand(state, portal, reclaimScoutRadius);

    if (!spotted) {
      const px = portal.surfaceExitTx + 0.5;
      const py = portal.surfaceExitTy + 0.5;

      for (const v of state.villagers.values()) {
        if (v.layer !== 0) continue;
        const dx = v.x - px;
        const dy = v.y - py;
        if (dx * dx + dy * dy <= entityRadiusSq) {
          spotted = true;
          break;
        }
      }

      if (!spotted && poe?.adopted) {
        const r = ENTITY_PORTAL_SCOUT_RADIUS + poeBonus;
        const dx = poe.x - px;
        const dy = poe.y - py;
        if (dx * dx + dy * dy <= r * r) {
          spotted = true;
        }
      }

      if (!spotted && pipistrelle?.adopted) {
        const r = ENTITY_PORTAL_SCOUT_RADIUS + 4.0;
        const dx = pipistrelle.x - px;
        const dy = pipistrelle.y - py;
        if (dx * dx + dy * dy <= r * r) {
          spotted = true;
        }
      }
    }

    if (spotted) {
      discoverCavePortal(state, bus, portal.id);
    }
  }

  state.discoveredPortalsCount = countDiscoveredPortals(portals);

  // 2. Deepheart Crystal Sanctum discovery & cleansed sync
  const dh = state.shrines.get(DEEPHEART_SHRINE_ID);
  if (dh) {
    if (!dh.discovered && state.discoveredPortalsCount > 0) {
      const idx = state.world.tileIndex(dh.tx, dh.ty);
      let revealed =
        state.activeLayer === 1 ||
        pipistrelle?.adopted === true ||
        state.world.cavern.lightField[idx] >= 0.9;

      if (!revealed) {
        for (const v of state.villagers.values()) {
          if (v.layer === 1 && Math.hypot(v.x - (dh.tx + 0.5), v.y - (dh.ty + 0.5)) <= 10) {
            revealed = true;
            break;
          }
        }
      }

      if (revealed) {
        dh.discovered = true;
        state.lightsDirty = true;
        state.uiRevision++;
        bus.emit('shrine:discovered', {
          shrineId: DEEPHEART_SHRINE_ID,
          tx: dh.tx,
          ty: dh.ty,
          layer: 1,
        });
      }
    }

    if (dh.cleansed && !state.deepheartCleansed) {
      state.deepheartCleansed = true;
      state.buffs.deepheartShieldToday = true;
      recomputeCavernLightField(state, content);
      state.lightsDirty = true;
      state.uiRevision++;
    }
  }

  // 3. Recompute cavern lightField whenever subterranean lights/buildings changed
  if (state.lightsDirty || state.wardFieldDirty) {
    recomputeCavernLightField(state, content);
  }

  // 4. Thermal Spring warmth & cozy underground shelter recovery
  const cavern = state.world.cavern;
  for (const v of state.villagers.values()) {
    if (v.layer !== 1) continue;
    const tx = Math.max(0, Math.min(cavern.width - 1, Math.floor(v.x)));
    const ty = Math.max(0, Math.min(cavern.height - 1, Math.floor(v.y)));
    const idx = ty * cavern.width + tx;
    const biomeId = CAVERN_BIOME_INDEX_TO_ID[cavern.biomeIndex[idx]];
    const biomeDef = content.cavernBiomes.get(biomeId);

    if (biomeId === 'thermal_spring') {
      v.warmth = Math.min(100, v.warmth + biomeDef.warmthBonus * 0.25);
      v.rest = Math.min(100, v.rest + 3.0);
    } else if (biomeDef.warmthBonus > 0) {
      v.warmth = Math.min(100, v.warmth + biomeDef.warmthBonus * 0.12);
    }
  }
}
