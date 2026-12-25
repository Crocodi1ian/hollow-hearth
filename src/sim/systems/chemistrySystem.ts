import type { ContentRegistries } from '../../content/registry.ts';
import type { SimulationEventBus } from '../../core/events.ts';
import type { SpatialHashGrid } from '../../core/spatialHash.ts';
import type { CommandResult, EntityId, WorldLayer } from '../../core/types.ts';
import {
  BIOME_INDEX_TO_ID,
  CAVERN_BIOME_INDEX_TO_ID,
  DIRTY_NAV,
  DIRTY_TERRAIN,
  ICE_FREEZE_THRESHOLD,
  ICE_MELT_THRESHOLD,
  MAX_ACTIVE_FIRES,
  MOVE_COST_IMPASSABLE,
  MOVE_COST_NORMAL,
  TerrainId,
  TILE_FLAG_FROZEN_ICE,
  TILE_FLAG_PATH,
  TILE_FLAG_TILLED,
  type ChemistryGrid,
  type WorldGrid,
} from '../../world/types.ts';
import type { CropEntity, SimState } from '../types.ts';
import { getBaseTerrainMoveCost, isFreshwaterTile } from './farmingSystem.ts';

const NATURAL_ACTIVE_FIRE_CAP = 28;
const MAX_VOLUNTEER_CROPS_TOTAL = 64;
const MAX_FLORA_BLOOMS_CAP = 64;
const WIND_CHIME_NOTES = 5;

const NEIGHBOR8_DX = [0, 1, 1, 1, 0, -1, -1, -1] as const;
const NEIGHBOR8_DY = [-1, -1, 0, 1, 1, 1, 0, -1] as const;
const INV_SQRT2 = Math.SQRT1_2;
const NEIGHBOR8_NX = [0, INV_SQRT2, 1, INV_SQRT2, 0, -INV_SQRT2, -1, -INV_SQRT2] as const;
const NEIGHBOR8_NY = [-1, -INV_SQRT2, 0, INV_SQRT2, 1, INV_SQRT2, 0, -INV_SQRT2] as const;

const CARDINAL_DX = [0, 1, 0, -1] as const;
const CARDINAL_DY = [-1, 0, 1, 0] as const;

// Reusable zero-GC scratch buffer for semi-Lagrangian aroma advection
let aromaScratch = new Float32Array(0);

// Reusable zero-GC scratch snapshot of active fire indices during 2 Hz iteration
const activeFireStepScratch = new Int32Array(256);

interface FreshwaterCache {
  waterVersion: number;
  indices: Int32Array;
  count: number;
}

const freshwaterCaches = new WeakMap<WorldGrid, FreshwaterCache>();

interface OptionalWorldIceHelper {
  updateIceWalkability?: (tx: number, ty: number, frozen: boolean) => void;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function getFreshwaterCache(grid: WorldGrid): FreshwaterCache {
  let cache = freshwaterCaches.get(grid);
  if (cache && cache.waterVersion === grid.waterVersion) {
    return cache;
  }

  const len = grid.terrainId.length;
  let count = 0;
  for (let i = 0; i < len; i++) {
    const t = grid.terrainId[i];
    if (
      t !== TerrainId.DEEP_OCEAN &&
      t !== TerrainId.SHALLOW_WATER &&
      (grid.waterDepth[i] > 0 || t === TerrainId.FRESHWATER_STREAM || t === TerrainId.FRESHWATER_POND)
    ) {
      count++;
    }
  }

  const indices =
    cache && cache.indices.length >= count ? cache.indices : new Int32Array(Math.max(16, count));
  let write = 0;
  for (let i = 0; i < len; i++) {
    const t = grid.terrainId[i];
    if (
      t !== TerrainId.DEEP_OCEAN &&
      t !== TerrainId.SHALLOW_WATER &&
      (grid.waterDepth[i] > 0 || t === TerrainId.FRESHWATER_STREAM || t === TerrainId.FRESHWATER_POND)
    ) {
      indices[write++] = i;
    }
  }

  cache = {
    waterVersion: grid.waterVersion,
    indices,
    count: write,
  };
  freshwaterCaches.set(grid, cache);
  return cache;
}

function stampDiscMax(
  field: Float32Array,
  width: number,
  height: number,
  cx: number,
  cy: number,
  radius: number,
  strength: number,
): void {
  if (radius <= 0 || strength <= 0) return;
  const r = Math.ceil(radius);
  const minX = Math.max(0, Math.floor(cx) - r);
  const maxX = Math.min(width - 1, Math.ceil(cx) + r);
  const minY = Math.max(0, Math.floor(cy) - r);
  const maxY = Math.min(height - 1, Math.ceil(cy) + r);
  const rSq = radius * radius;
  const invRSq = 1 / rSq;

  for (let y = minY; y <= maxY; y++) {
    const dy = y + 0.5 - cy;
    const dySq = dy * dy;
    const rowOff = y * width;
    for (let x = minX; x <= maxX; x++) {
      const dx = x + 0.5 - cx;
      const dSq = dx * dx + dySq;
      if (dSq >= rSq) continue;
      const falloff = 1 - dSq * invRSq;
      const v = strength * falloff;
      const idx = rowOff + x;
      if (v > field[idx]) {
        field[idx] = v > 1 ? 1 : v;
      }
    }
  }
}

function addActiveFireIndex(chem: ChemistryGrid, idx: number): boolean {
  const list = chem.activeFireIndices;
  for (let i = 0; i < chem.activeFireCount; i++) {
    if (list[i] === idx) return false;
  }
  if (chem.activeFireCount >= list.length || chem.activeFireCount >= MAX_ACTIVE_FIRES) {
    return false;
  }
  list[chem.activeFireCount++] = idx;
  return true;
}

function removeActiveFireIndex(chem: ChemistryGrid, idx: number): void {
  const list = chem.activeFireIndices;
  for (let i = 0; i < chem.activeFireCount; i++) {
    if (list[i] === idx) {
      chem.activeFireCount--;
      list[i] = list[chem.activeFireCount];
      list[chem.activeFireCount] = 0;
      return;
    }
  }
}

/**
 * Ensures `activeFireIndices` matches non-zero entries in `chemistry.fire`
 * (guards against freshly deserialized saves or external test mutations).
 */
export function syncActiveFireIndices(chem: ChemistryGrid): void {
  let write = 0;
  for (let i = 0; i < chem.activeFireCount; i++) {
    const idx = chem.activeFireIndices[i];
    if (idx >= 0 && idx < chem.fire.length && chem.fire[idx] > 0) {
      chem.activeFireIndices[write++] = idx;
    }
  }
  chem.activeFireCount = write;
}

function isTileProtectedFromFire(state: SimState, idx: number): boolean {
  const grid = state.world.grid;
  const chem = state.chemistry;

  const terrain = grid.terrainId[idx];
  if (
    terrain <= TerrainId.SHALLOW_WATER ||
    terrain === TerrainId.CLIFF_ROCK ||
    terrain === TerrainId.FRESHWATER_STREAM ||
    terrain === TerrainId.FRESHWATER_POND
  ) {
    return true;
  }
  if (grid.waterDepth[idx] > 0.05 || chem.ice[idx] > 0) {
    return true;
  }
  if (grid.shrineAt[idx] !== 0 || grid.cavePortalAt[idx] !== 0) {
    return true;
  }
  if ((grid.tileFlags[idx] & TILE_FLAG_PATH) !== 0) {
    return true;
  }

  const buildingId = grid.buildingAt[idx];
  if (buildingId !== 0) {
    const b = state.buildings.get(buildingId);
    if (!b) return true;
    // Cabin Hearth, Grand Lighthouse, bridges, and stone fords are ALWAYS 100% fireproof
    if (
      b.defId === 'cabin_hearth' ||
      b.defId === 'grand_lighthouse' ||
      b.defId === 'hearth_bonfire' ||
      b.defId === 'stone_stepping_ford' ||
      b.defId === 'timber_bridge'
    ) {
      return true;
    }
    // Cozy Fire-Safe Homes guarantees player buildings NEVER catch fire by default
    if (state.sandboxRules.cozyFireSafeHomes) {
      return true;
    }
  }

  return false;
}

function getTileFuelWeight(state: SimState, idx: number): number {
  if (isTileProtectedFromFire(state, idx)) return 0;
  const grid = state.world.grid;

  const obsId = grid.obstacleAt[idx];
  if (obsId !== 0) {
    const obs = state.obstacles.get(obsId);
    if (obs) {
      if (obs.kind === 'bramble_patch' || obs.kind === 'driftwood_pile') return 1.0;
      if (obs.kind === 'pine_tree' || obs.kind === 'autumn_maple') return 0.78;
      if (obs.kind === 'stone_boulder' || obs.kind === 'witchstone_vein') return 0;
    }
  }

  if (grid.buildingAt[idx] !== 0) {
    // Only reached when cozyFireSafeHomes === false and not cabin/lighthouse
    return 0.35;
  }

  switch (grid.terrainId[idx]) {
    case TerrainId.PINE_MOSS:
    case TerrainId.PUMPKIN_LOAM:
    case TerrainId.ORCHARD_FLOOR:
    case TerrainId.GRAVEYARD_TURF:
      return 0.48;
    case TerrainId.MARSH_BOG:
    case TerrainId.BASALT_CRAG:
    case TerrainId.SHOALS_BEACH:
      return 0.18;
    default:
      return 0.25;
  }
}

function isAdjacentToFreshwater(state: SimState, tx: number, ty: number): boolean {
  const grid = state.world.grid;
  const chem = state.chemistry;
  for (let d = 0; d < 4; d++) {
    const nx = tx + CARDINAL_DX[d];
    const ny = ty + CARDINAL_DY[d];
    if (!state.world.inBounds(nx, ny)) continue;
    const nIdx = ny * grid.width + nx;
    if (isFreshwaterTile(state, nIdx) && (chem.iceMask[nIdx] & TILE_FLAG_FROZEN_ICE) === 0) {
      return true;
    }
  }
  return false;
}

function extinguishSingleFireTile(
  state: SimState,
  bus: SimulationEventBus,
  tx: number,
  ty: number,
  idx: number,
  by: 'rain' | 'stream' | 'pip' | 'villager' | 'player' | 'burnout',
  villagerId?: EntityId,
): boolean {
  const chem = state.chemistry;
  if (chem.fire[idx] <= 0) return false;

  chem.fire[idx] = 0;
  removeActiveFireIndex(chem, idx);

  // Pyrophytic Ash Fertility Loop: extinguishing deposits rich ash (+40% crop growth!)
  chem.ash[idx] = 1.0;
  const baseFert = Math.max(0.75, chem.fertility[idx]);
  chem.fertility[idx] = Math.min(1.5, Math.max(baseFert, 0.75 + 0.4));

  if (by !== 'burnout') {
    state.world.grid.wetness[idx] = Math.min(
      1,
      Math.round((state.world.grid.wetness[idx] + 0.45) * 1000) / 1000,
    );
  }

  bus.emit('chemistry:fireExtinguished', {
    tx,
    ty,
    by,
    villagerId,
  });
  return true;
}

function igniteTileInternal(
  state: SimState,
  bus: SimulationEventBus,
  tx: number,
  ty: number,
  cause: 'lightning' | 'gale_spark' | 'test',
  isSpread: boolean,
): boolean {
  if (!state.world.inBounds(tx, ty)) return false;

  const grid = state.world.grid;
  const chem = state.chemistry;
  const idx = ty * grid.width + tx;

  if (isTileProtectedFromFire(state, idx)) return false;
  if (isAdjacentToFreshwater(state, tx, ty) && cause !== 'test') return false;

  if (cause !== 'test' && !isSpread) {
    if (!state.sandboxRules.wildfireSparks) return false;
    if (state.day < 2) return false;
    if (chem.activeFireCount >= NATURAL_ACTIVE_FIRE_CAP) return false;
    const maxWet = cause === 'lightning' ? 0.58 : 0.35;
    if (grid.wetness[idx] >= maxWet) return false;
  } else if (isSpread) {
    if (chem.activeFireCount >= NATURAL_ACTIVE_FIRE_CAP) return false;
  } else {
    if (chem.activeFireCount >= MAX_ACTIVE_FIRES) return false;
  }

  if (chem.fire[idx] > 0) {
    chem.fire[idx] = Math.max(chem.fire[idx], 185);
    return false;
  }

  const prevCount = chem.activeFireCount;
  if (!addActiveFireIndex(chem, idx)) return false;

  chem.fire[idx] = cause === 'test' ? 200 : 180;
  chem.chemistryVersion++;
  state.lightsDirty = true;
  state.uiRevision++;

  bus.emit('chemistry:fireIgnited', { tx, ty, cause });
  if (prevCount === 0) {
    bus.emit('notice:feedback', {
      code: 'brushfire_ignited',
      severity: 'warn',
    });
  }
  return true;
}

/**
 * Ignites a brushfire tile if flammable and permitted by Cozy Safety & SandboxRules.
 */
export function igniteBrushfire(
  state: SimState,
  bus: SimulationEventBus,
  tx: number,
  ty: number,
  cause: 'lightning' | 'gale_spark' | 'test',
): boolean {
  return igniteTileInternal(state, bus, tx, ty, cause, false);
}

/**
 * Extinguishes fire at `(tx, ty)` (and cozy splash radius for player/villager/Pip),
 * depositing Ash-Enriched Soil (`ash = 1.0`, `+40%` fertility).
 */
export function douseFire(
  state: SimState,
  bus: SimulationEventBus,
  tx: number,
  ty: number,
  by: 'rain' | 'stream' | 'pip' | 'villager' | 'player' | 'burnout',
  villagerId?: EntityId,
): CommandResult {
  if (!state.world.inBounds(tx, ty)) {
    return { ok: false, reason: 'out_of_bounds' };
  }

  const radius =
    by === 'pip'
      ? 2.2
      : by === 'villager'
        ? 1.8
        : by === 'player'
          ? 1.5
          : 0;

  return douseFireRadius(state, bus, tx + 0.5, ty + 0.5, radius, by, villagerId);
}

/**
 * Convenience alias matching peer coordination signature `douseFireAt(state, bus, tx, ty, by?, villagerId?)`.
 */
export function douseFireAt(
  state: SimState,
  bus: SimulationEventBus,
  tx: number,
  ty: number,
  by: 'rain' | 'stream' | 'pip' | 'villager' | 'player' | 'burnout' = 'villager',
  villagerId?: EntityId,
): CommandResult {
  return douseFire(state, bus, tx, ty, by, villagerId);
}

/**
 * Extinguishes all active fires within `radius` tiles of `(wx, wy)`.
 */
export function douseFireRadius(
  state: SimState,
  bus: SimulationEventBus,
  wx: number,
  wy: number,
  radius: number,
  by: 'rain' | 'stream' | 'pip' | 'villager' | 'player' | 'burnout',
  villagerId?: EntityId,
): CommandResult {
  const grid = state.world.grid;
  const cx = Math.floor(wx);
  const cy = Math.floor(wy);
  if (!state.world.inBounds(cx, cy)) {
    return { ok: false, reason: 'out_of_bounds' };
  }

  let extinguished = 0;

  if (radius <= 0) {
    const idx = cy * grid.width + cx;
    if (extinguishSingleFireTile(state, bus, cx, cy, idx, by, villagerId)) {
      extinguished++;
    }
  } else {
    const rCeil = Math.ceil(radius);
    const rSq = radius * radius;
    const minX = Math.max(0, cx - rCeil);
    const maxX = Math.min(grid.width - 1, cx + rCeil);
    const minY = Math.max(0, cy - rCeil);
    const maxY = Math.min(grid.height - 1, cy + rCeil);

    for (let y = minY; y <= maxY; y++) {
      const dy = y + 0.5 - wy;
      const dySq = dy * dy;
      const rowOff = y * grid.width;
      for (let x = minX; x <= maxX; x++) {
        const dx = x + 0.5 - wx;
        if (dx * dx + dySq > rSq) continue;
        const idx = rowOff + x;
        if (extinguishSingleFireTile(state, bus, x, y, idx, by, villagerId)) {
          extinguished++;
        } else if (by !== 'burnout' && grid.terrainId[idx] >= TerrainId.SHOALS_BEACH) {
          grid.wetness[idx] = Math.min(
            1,
            Math.round((grid.wetness[idx] + 0.25) * 1000) / 1000,
          );
        }
      }
    }
  }

  if (extinguished === 0) {
    return { ok: false, reason: 'no_fire_here' };
  }

  state.chemistry.chemistryVersion++;
  state.lightsDirty = true;
  state.uiRevision++;

  if (by === 'player') {
    bus.emit('notice:feedback', {
      code: 'brushfire_doused',
      severity: 'good',
    });
  }
  return { ok: true, reason: 'ok' };
}

/**
 * Finds the nearest dry, walkable shore tile adjacent to a melting ice tile (zero stranding!).
 */
function findNearestDryShoreTile(
  state: SimState,
  tx: number,
  ty: number,
): { tx: number; ty: number } | null {
  const grid = state.world.grid;
  const chem = state.chemistry;

  for (let r = 1; r <= 6; r++) {
    let bestTx = -1;
    let bestTy = -1;
    let bestDistSq = Infinity;

    const minX = Math.max(1, tx - r);
    const maxX = Math.min(grid.width - 2, tx + r);
    const minY = Math.max(1, ty - r);
    const maxY = Math.min(grid.height - 2, ty + r);

    for (let y = minY; y <= maxY; y++) {
      const rowOff = y * grid.width;
      for (let x = minX; x <= maxX; x++) {
        const idx = rowOff + x;
        const terrain = grid.terrainId[idx];
        if (
          terrain < TerrainId.SHOALS_BEACH ||
          terrain === TerrainId.CLIFF_ROCK ||
          terrain === TerrainId.FRESHWATER_STREAM ||
          terrain === TerrainId.FRESHWATER_POND
        ) {
          continue;
        }
        if (grid.waterDepth[idx] > 0.05) continue;
        if ((chem.iceMask[idx] & TILE_FLAG_FROZEN_ICE) !== 0) continue;
        if (grid.moveCost[idx] >= MOVE_COST_IMPASSABLE) continue;
        if (grid.buildingAt[idx] !== 0 || grid.obstacleAt[idx] !== 0) continue;

        const dx = x - tx;
        const dy = y - ty;
        const dSq = dx * dx + dy * dy;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestTx = x;
          bestTy = y;
        }
      }
    }

    if (bestTx >= 0) {
      return { tx: bestTx, ty: bestTy };
    }
  }

  return { tx: state.world.porchCoord.tx, ty: state.world.porchCoord.ty };
}

/**
 * Gently nudges any villager, adopted pet, or ground wildlife standing on a melting ice tile
 * onto the nearest walkable dry shore tile so NO entity is ever stranded in water!
 */
function nudgeEntitiesOffMeltingIce(state: SimState, tx: number, ty: number): void {
  const cx = tx + 0.5;
  const cy = ty + 0.5;
  let shore: { tx: number; ty: number } | null = null;

  const ensureShore = (): { tx: number; ty: number } => {
    if (shore === null) {
      shore = findNearestDryShoreTile(state, tx, ty) ?? {
        tx: state.world.porchCoord.tx,
        ty: state.world.porchCoord.ty,
      };
    }
    return shore;
  };

  for (const v of state.villagers.values()) {
    if (v.layer !== 0 || v.indoors) continue;
    const onTile =
      (Math.floor(v.x) === tx && Math.floor(v.y) === ty) ||
      (v.x - cx) * (v.x - cx) + (v.y - cy) * (v.y - cy) <= 0.64;
    if (!onTile) continue;

    const safe = ensureShore();
    v.x = safe.tx + 0.5;
    v.y = safe.ty + 0.5;
    v.prevX = v.x;
    v.prevY = v.y;
    v.activePath.length = 0;
    v.pathIndex = 0;
    v.pendingPath = null;
  }

  for (const pet of state.pets.values()) {
    if (!pet.adopted || pet.layer !== 0) continue;
    if (pet.petId === 'poe_raven' || pet.petId === 'pipistrelle_bat') continue;
    const onTile =
      (Math.floor(pet.x) === tx && Math.floor(pet.y) === ty) ||
      (pet.x - cx) * (pet.x - cx) + (pet.y - cy) * (pet.y - cy) <= 0.64;
    if (!onTile) continue;

    const safe = ensureShore();
    pet.x = safe.tx + 0.5;
    pet.y = safe.ty + 0.5;
    pet.prevX = pet.x;
    pet.prevY = pet.y;
    pet.homeX = pet.x;
    pet.homeY = pet.y;
  }

  for (const wl of state.wildlife.values()) {
    if (wl.layer !== 0) continue;
    if (wl.kind !== 'autumn_deer' && wl.kind !== 'wild_fox' && wl.kind !== 'shore_crab') {
      continue;
    }
    const onTile =
      (Math.floor(wl.x) === tx && Math.floor(wl.y) === ty) ||
      (wl.x - cx) * (wl.x - cx) + (wl.y - cy) * (wl.y - cy) <= 0.64;
    if (!onTile) continue;

    const safe = ensureShore();
    wl.x = safe.tx + 0.5;
    wl.y = safe.ty + 0.5;
    wl.prevX = wl.x;
    wl.prevY = wl.y;
    wl.vx = 0;
    wl.vy = 0;
  }
}

function setIceWalkabilityOnWorld(
  state: SimState,
  tx: number,
  ty: number,
  idx: number,
  frozen: boolean,
): void {
  const chem = state.chemistry;
  const grid = state.world.grid;

  const worldHelper = state.world as unknown as OptionalWorldIceHelper;
  if (typeof worldHelper.updateIceWalkability === 'function') {
    worldHelper.updateIceWalkability(tx, ty, frozen);
  } else {
    if (frozen) {
      chem.iceMask[idx] |= TILE_FLAG_FROZEN_ICE;
    } else {
      chem.iceMask[idx] &= ~TILE_FLAG_FROZEN_ICE;
    }
    if (grid.buildingAt[idx] === 0) {
      const cost = frozen
        ? MOVE_COST_NORMAL
        : getBaseTerrainMoveCost(grid.terrainId[idx], grid.tileFlags[idx], grid.waterDepth[idx]);
      state.world.updateMoveCostOnLayer(tx, ty, 0, cost);
    }
  }

  state.world.markChunkDirty(tx, ty, DIRTY_TERRAIN | DIRTY_NAV);
  state.flowFieldDirty = true;
}

function getBaseBiomeFertility(biomeIndex: number): number {
  const biomeId = BIOME_INDEX_TO_ID[biomeIndex];
  switch (biomeId) {
    case 'pumpkin_patch_hollow':
      return 0.95;
    case 'cinder_orchard':
      return 0.9;
    case 'whispering_pine_woods':
      return 0.8;
    case 'misty_saltmarsh':
      return 0.78;
    case 'moonlit_graveyard':
      return 0.72;
    case 'obsidian_crags':
      return 0.6;
    case 'haunted_shoals':
      return 0.55;
    default:
      return 0.5;
  }
}

/**
 * Checks whether an outdoor crop at `(tx, ty)` is within firefly pollination range
 * (near freshwater ponds/streams, `autumn_birdhouse`, `hearth_bonfire`, `wishing_lantern_arch`,
 * or island-wide during `firefly_migration`).
 */
export function isCropFireflyPollinated(state: SimState, tx: number, ty: number): boolean {
  if (state.activeEvent?.id === 'firefly_migration') return true;

  const grid = state.world.grid;
  const r = 4;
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
      if (dx * dx + dySq > 16) continue;
      if (isFreshwaterTile(state, rowOff + x)) return true;
    }
  }

  for (const b of state.buildings.values()) {
    if (b.ruined || b.layer !== 0 || b.constructionProgress < 1) continue;
    if (
      b.defId !== 'autumn_birdhouse' &&
      b.defId !== 'wishing_lantern_arch' &&
      b.defId !== 'hearth_bonfire'
    ) {
      continue;
    }
    const dx = tx + 0.5 - (b.tx + b.width * 0.5);
    const dy = ty + 0.5 - (b.ty + b.height * 0.5);
    if (dx * dx + dy * dy <= 36) {
      return true;
    }
  }

  return false;
}

/**
 * 2 Hz Systemic World Chemistry Engine (`dtChem = 0.5s`):
 * - Stamps `heat`, `light`, and `sound` fields (incl. wind-scaled `wind_chime_post` notes)
 * - Heat dries wet soil & melts frost rings
 * - Frost accumulation & shallow freshwater Ice-Bridge freeze/melt hysteresis + safe shore nudge
 * - Wildfire spread along live `windX/Z`, rain/stream/burnout extinguishing, Cozy home safety
 * - Semi-Lagrangian downwind `aroma` advection (10–14 tile plumes from Bakery, Bonfire & Offerings)
 */
export function stepChemistry2Hz(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  _spatialHash: SpatialHashGrid,
  dtChem: number,
): void {
  if (state.paused || state.phase === 'dawn_summary' || dtChem <= 0) return;

  const grid = state.world.grid;
  const chem = state.chemistry;
  const { width, height } = grid;
  const size = width * height;
  const weather = state.weather;
  let chemDirty = false;

  syncActiveFireIndices(chem);

  // ── 1. Rebuild Heat, Light & Sound Fields from Live Emitters ─────────────────
  chem.heat.fill(0);
  chem.light.fill(0);
  chem.sound.fill(0);

  const isMusicNight = state.activeEvent?.id === 'bonfire_music_night';
  const isDaytime = state.clockHour >= 6.0 && state.clockHour <= 19.5;
  let hasAromaEmitter = false;

  for (const b of state.buildings.values()) {
    if (b.ruined || b.layer !== 0 || b.constructionProgress < 1) continue;
    const bx = b.tx + b.width * 0.5;
    const by = b.ty + b.height * 0.5;

    switch (b.defId) {
      case 'cabin_hearth':
        stampDiscMax(chem.heat, width, height, bx, by, 8, clamp(0.45 + state.cabinWarmth / 160, 0.45, 1.0));
        stampDiscMax(chem.light, width, height, bx, by, 9, 1.0);
        break;
      case 'hearth_bonfire':
        stampDiscMax(chem.heat, width, height, bx, by, 7, 0.95);
        stampDiscMax(chem.light, width, height, bx, by, 8, 0.95);
        stampDiscMax(chem.sound, width, height, bx, by, isMusicNight ? 9 : 6, isMusicNight ? 0.95 : 0.48);
        stampDiscMax(chem.aroma, width, height, bx, by, 2.2, 0.92);
        hasAromaEmitter = true;
        break;
      case 'hearth_bakery':
        stampDiscMax(chem.heat, width, height, bx, by, 6, 0.78);
        stampDiscMax(chem.light, width, height, bx, by, 6, 0.75);
        stampDiscMax(chem.aroma, width, height, bx, by, 2.6, 1.0);
        hasAromaEmitter = true;
        break;
      case 'hearth_beacon':
        stampDiscMax(chem.heat, width, height, bx, by, 5, 0.62);
        stampDiscMax(chem.light, width, height, bx, by, 8, 0.85);
        break;
      case 'lantern_spire':
        stampDiscMax(chem.heat, width, height, bx, by, 4, 0.5);
        stampDiscMax(chem.light, width, height, bx, by, 10, 0.9);
        break;
      case 'pumpkin_lamp':
        stampDiscMax(chem.heat, width, height, bx, by, 2.5, 0.3);
        stampDiscMax(chem.light, width, height, bx, by, 4.5, 0.7);
        break;
      case 'wishing_lantern_arch':
        stampDiscMax(chem.light, width, height, bx, by, 6.5, 0.85);
        stampDiscMax(chem.sound, width, height, bx, by, 4, 0.25);
        break;
      case 'wind_chime_post': {
        const chimeStrength = clamp(0.22 + weather.windSpeed * 0.82, 0.22, 1.0);
        stampDiscMax(chem.sound, width, height, bx, by, 7, chimeStrength);
        // Physically chime pentatonic notes at a cadence proportional to live windSpeed
        if (weather.windSpeed >= 0.16) {
          const stepsBetween = Math.max(4, Math.round(16 - weather.windSpeed * 11));
          const stepIndex = Math.floor(state.tick / 30);
          if ((stepIndex + b.id * 3) % stepsBetween === 0) {
            const pitchIdx = (stepIndex + b.id) % WIND_CHIME_NOTES;
            bus.emit('chemistry:windChime', {
              wx: bx,
              wy: by,
              windSpeed: weather.windSpeed,
              pitchIdx,
            });
          }
        }
        break;
      }
      case 'autumn_birdhouse':
        if (isDaytime) {
          stampDiscMax(chem.sound, width, height, bx, by, 5.5, 0.42);
        }
        break;
      default: {
        const def = content.buildings.get(b.defId);
        if (def.fogPushRadius > 0) {
          stampDiscMax(chem.light, width, height, bx, by, Math.min(8, def.fogPushRadius), 0.6);
        }
        break;
      }
    }
  }

  // Waterfalls radiate soothing ambient sound
  for (let i = 0; i < state.world.waterfalls.length; i++) {
    const wf = state.world.waterfalls[i];
    stampDiscMax(chem.sound, width, height, wf.tx + 0.5, wf.ty + 0.5, 6.5, 0.62);
  }

  // Ember the Fox pet radiates a warm traveling halo
  const emberFox = state.pets.get('ember_fox');
  if (emberFox && emberFox.adopted && emberFox.layer === 0) {
    stampDiscMax(chem.heat, width, height, emberFox.x, emberFox.y, 4.0, 0.55);
  }

  // Ripe aromatic crops & wildlife offerings stamp aroma sources
  for (const crop of state.crops.values()) {
    if (crop.layer !== 0) continue;
    if (crop.cropId !== 'cinder_apple' && crop.cropId !== 'cinder_pumpkin') continue;
    const def = content.crops.get(crop.cropId);
    if (crop.growth >= def.growthDays && crop.perennialCooldown <= 0) {
      const idx = crop.ty * width + crop.tx;
      if (chem.aroma[idx] < 0.65) chem.aroma[idx] = 0.65;
      hasAromaEmitter = true;
    }
  }
  for (let i = 0; i < state.wildlifeOfferings.length; i++) {
    const off = state.wildlifeOfferings[i];
    if (off.remainingCharges <= 0) continue;
    stampDiscMax(chem.aroma, width, height, off.tx + 0.5, off.ty + 0.5, 2.2, 1.0);
    hasAromaEmitter = true;
  }

  // Active brushfires radiate intense local heat & flickering light
  for (let i = 0; i < chem.activeFireCount; i++) {
    const fIdx = chem.activeFireIndices[i];
    const intensity = chem.fire[fIdx] / 255;
    if (intensity <= 0) continue;
    const fx = (fIdx % width) + 0.5;
    const fy = ((fIdx / width) | 0) + 0.5;
    stampDiscMax(chem.heat, width, height, fx, fy, 3.2, 0.85 * intensity);
    stampDiscMax(chem.light, width, height, fx, fy, 4.5, 0.9 * intensity);
  }

  // ── 2. Heat Dries Wet Soil & Updates Surface Frost Field ────────────────────
  const frostDriver = weather.frostIntensity;
  const globalCold = frostDriver > 0.05 || weather.temperatureC <= 3.0;

  for (let i = 0; i < size; i++) {
    const h = chem.heat[i];
    const terrain = grid.terrainId[i];

    // Heat gently dries rain-soaked non-water tiles
    if (
      h > 0.05 &&
      terrain >= TerrainId.SHOALS_BEACH &&
      terrain !== TerrainId.FRESHWATER_STREAM &&
      terrain !== TerrainId.FRESHWATER_POND &&
      grid.waterDepth[i] <= 0.02 &&
      grid.wetness[i] > 0
    ) {
      const dried = Math.max(0, grid.wetness[i] - h * 0.12 * dtChem);
      grid.wetness[i] = Math.round(dried * 1000) / 1000;
    }

    // Frost accumulates during Moonlit Frost / sub-zero chills and melts cleanly near Heat
    let targetFrost = 0;
    if (globalCold && terrain > TerrainId.SHALLOW_WATER) {
      const localTemp = grid.temperature[i];
      const coldScale = localTemp <= 1.2 ? 1.0 : localTemp <= 3.5 ? 0.55 : 0.15;
      const baseFrost = Math.max(frostDriver, localTemp <= 0.5 ? 0.8 : 0);
      targetFrost = clamp01(baseFrost * coldScale - h * 1.6);
    }

    const curFrost = chem.frost[i];
    if (targetFrost > curFrost) {
      chem.frost[i] = Math.min(targetFrost, curFrost + 0.42 * dtChem);
    } else if (curFrost > targetFrost) {
      const meltRate = h >= 0.25 ? 1.1 : 0.58;
      chem.frost[i] = Math.max(targetFrost, curFrost - meltRate * dtChem);
    }
  }

  // ── 3. Freshwater Freezing Ice-Bridge Physics (O(freshwater) cached scan) ───
  const fwCache = getFreshwaterCache(grid);
  let frozenCount = 0;
  let notifiedIceBridge = false;

  for (let k = 0; k < fwCache.count; k++) {
    const idx = fwCache.indices[k];
    const depth = grid.waterDepth[idx];
    const tx = idx % width;
    const ty = (idx / width) | 0;
    const wasFrozen = (chem.iceMask[idx] & TILE_FLAG_FROZEN_ICE) !== 0;

    // Only shallow freshwater (<= 0.85m) without bridges/fords freezes into ice bridges
    const eligibleToFreeze = depth > 0 && depth <= 0.85 && grid.buildingAt[idx] === 0;
    const canFreeze =
      eligibleToFreeze &&
      chem.frost[idx] >= 0.42 &&
      grid.temperature[idx] <= 1.6 &&
      chem.heat[idx] < 0.25 &&
      weather.rainIntensity < 0.35;
    const shouldMelt =
      !eligibleToFreeze ||
      grid.temperature[idx] > 2.0 ||
      chem.heat[idx] >= 0.25 ||
      weather.rainIntensity >= 0.35 ||
      (weather.frostIntensity < 0.15 && chem.frost[idx] < 0.2);

    const prevIce = chem.ice[idx];
    let nextIce = prevIce;

    if (canFreeze) {
      nextIce = Math.min(255, Math.round(prevIce + 44 * dtChem));
    } else if (shouldMelt && prevIce > 0) {
      nextIce = Math.max(0, Math.round(prevIce - 54 * dtChem));
    }

    if (nextIce !== prevIce) {
      chem.ice[idx] = nextIce;
      chemDirty = true;
    }

    if (!wasFrozen && nextIce >= ICE_FREEZE_THRESHOLD) {
      setIceWalkabilityOnWorld(state, tx, ty, idx, true);
      chemDirty = true;
      bus.emit('chemistry:iceChanged', { tx, ty, frozen: true });
      if (!notifiedIceBridge && chem.frozenTileCount === 0) {
        notifiedIceBridge = true;
        bus.emit('notice:feedback', {
          code: 'ice_bridge_formed',
          severity: 'info',
        });
      }
      frozenCount++;
    } else if (wasFrozen && nextIce <= ICE_MELT_THRESHOLD) {
      // Zero-Stranding Safety: nudge any standing villager, pet, or wildlife to dry shore BEFORE thawing
      nudgeEntitiesOffMeltingIce(state, tx, ty);
      setIceWalkabilityOnWorld(state, tx, ty, idx, false);
      chemDirty = true;
      bus.emit('chemistry:iceChanged', { tx, ty, frozen: false });
    } else if (wasFrozen) {
      frozenCount++;
    }
  }

  if (chem.frozenTileCount !== frozenCount) {
    chem.frozenTileCount = frozenCount;
    state.uiRevision++;
  }

  // ── 4. Dynamic Wildfire & Ash Fertility Loop (O(activeFireCount)!) ──────────
  // 4a. Rare dry leaf_gale ember sparks downwind from outdoor bonfires/beacons
  if (
    state.sandboxRules.wildfireSparks &&
    state.day >= 2 &&
    weather.current === 'leaf_gale' &&
    weather.humidity < 0.55 &&
    chem.activeFireCount < NATURAL_ACTIVE_FIRE_CAP
  ) {
    const wMag = Math.hypot(weather.windX, weather.windZ);
    if (wMag > 0.1) {
      const wDirX = weather.windX / wMag;
      const wDirZ = weather.windZ / wMag;
      for (const b of state.buildings.values()) {
        if (b.ruined || b.layer !== 0 || b.constructionProgress < 1) continue;
        if (b.defId !== 'hearth_bonfire' && b.defId !== 'hearth_beacon') continue;
        if (!state.rngSim.chance(0.015 * dtChem)) continue;
        const bx = b.tx + b.width * 0.5;
        const by = b.ty + b.height * 0.5;
        const dist = state.rngSim.range(2.0, 3.2);
        const stx = Math.floor(bx + wDirX * dist);
        const sty = Math.floor(by + wDirZ * dist);
        if (!state.world.inBounds(stx, sty)) continue;
        const sIdx = sty * width + stx;
        const obsId = grid.obstacleAt[sIdx];
        const obs = obsId !== 0 ? state.obstacles.get(obsId) : undefined;
        if (obs && (obs.kind === 'bramble_patch' || obs.kind === 'pine_tree' || obs.kind === 'autumn_maple')) {
          if (igniteTileInternal(state, bus, stx, sty, 'gale_spark', false)) {
            chemDirty = true;
          }
        }
      }
    }
  }

  // 4b. Evolve active fires (rain/stream extinguish, burnout, cozy-safe damage, anisotropic downwind spread)
  const snapshotCount = Math.min(chem.activeFireCount, activeFireStepScratch.length);
  for (let i = 0; i < snapshotCount; i++) {
    activeFireStepScratch[i] = chem.activeFireIndices[i];
  }

  for (let i = 0; i < snapshotCount; i++) {
    const idx = activeFireStepScratch[i];
    const curFire = chem.fire[idx];
    if (curFire <= 0) continue;

    const tx = idx % width;
    const ty = (idx / width) | 0;

    // Adjacent flowing streams/ponds organically extinguish fire
    if (isAdjacentToFreshwater(state, tx, ty)) {
      if (extinguishSingleFireTile(state, bus, tx, ty, idx, 'stream')) {
        chemDirty = true;
        state.lightsDirty = true;
        state.uiRevision++;
      }
      continue;
    }

    // Rain suppression (rainIntensity >= 0.25)
    if (weather.rainIntensity >= 0.25) {
      const loss = Math.max(1, Math.round((16 + 75 * weather.rainIntensity) * dtChem));
      if (curFire <= loss) {
        if (extinguishSingleFireTile(state, bus, tx, ty, idx, 'rain')) {
          chemDirty = true;
          state.lightsDirty = true;
          state.uiRevision++;
        }
      } else {
        chem.fire[idx] = curFire - loss;
        chemDirty = true;
      }
      continue;
    }

    // Cozy Building Safety check if fire ever occupies a building tile
    const buildingId = grid.buildingAt[idx];
    if (buildingId !== 0) {
      const b = state.buildings.get(buildingId);
      if (!b || b.defId === 'cabin_hearth' || b.defId === 'grand_lighthouse' || state.sandboxRules.cozyFireSafeHomes) {
        if (extinguishSingleFireTile(state, bus, tx, ty, idx, 'burnout')) {
          chemDirty = true;
          state.lightsDirty = true;
          state.uiRevision++;
        }
        continue;
      }
      // Custom non-cozy mode: fire may batter structure into BatteredRuin (NEVER deletes it!)
      if (!b.ruined) {
        b.hp = Math.max(0, b.hp - 12 * dtChem);
        const justRuined = b.hp <= 0;
        if (justRuined) {
          b.ruined = true;
          state.wardFieldDirty = true;
          state.lightsDirty = true;
          state.cozinessDirty = true;
          state.uiRevision++;
        }
        bus.emit('building:damaged', {
          entityId: b.id,
          defId: b.defId,
          tx: b.tx,
          ty: b.ty,
          hp: b.hp,
          maxHp: b.maxHp,
          ruined: b.ruined,
        });
      }
    }

    // Natural fuel burnout
    const burnLoss = Math.max(1, Math.round(14 * dtChem));
    if (curFire <= burnLoss) {
      if (extinguishSingleFireTile(state, bus, tx, ty, idx, 'burnout')) {
        chemDirty = true;
        state.lightsDirty = true;
        state.uiRevision++;
      }
      continue;
    }
    chem.fire[idx] = curFire - burnLoss;
    chemDirty = true;

    // Anisotropic downwind spread along live windX/Z
    if (chem.activeFireCount < NATURAL_ACTIVE_FIRE_CAP && curFire >= 55) {
      const wx = weather.windX;
      const wz = weather.windZ;

      for (let d = 0; d < 8; d++) {
        if (chem.activeFireCount >= NATURAL_ACTIVE_FIRE_CAP) break;
        const nx = tx + NEIGHBOR8_DX[d];
        const ny = ty + NEIGHBOR8_DY[d];
        if (!state.world.inBounds(nx, ny)) continue;
        const nIdx = ny * width + nx;
        if (chem.fire[nIdx] > 0) continue;

        const fuel = getTileFuelWeight(state, nIdx);
        if (fuel <= 0) continue;

        const dry = Math.max(0.02, 1 - grid.wetness[nIdx]);
        const dot = NEIGHBOR8_NX[d] * wx + NEIGHBOR8_NY[d] * wz;
        const windBias = 1 + 2.4 * Math.max(0, dot);
        const pSpread = Math.min(0.65, 0.085 * fuel * dry * dry * windBias * dtChem);

        if (state.rngSim.chance(pSpread)) {
          if (igniteTileInternal(state, bus, nx, ny, 'gale_spark', true)) {
            chemDirty = true;
          }
        }
      }
    }
  }

  // ── 5. Semi-Lagrangian Downwind Aroma Plume Advection (10–14 tile reach) ────
  let hasAnyAroma = hasAromaEmitter;
  if (!hasAnyAroma) {
    for (let i = 0; i < size; i++) {
      if (chem.aroma[i] > 0.02) {
        hasAnyAroma = true;
        break;
      }
    }
  }
  if (hasAnyAroma) {
    if (aromaScratch.length !== size) {
      aromaScratch = new Float32Array(size);
    }

    const wMag = Math.hypot(weather.windX, weather.windZ);
    const dirX = wMag > 0.01 ? weather.windX / wMag : Math.cos(weather.windAngle);
    const dirZ = wMag > 0.01 ? weather.windZ / wMag : Math.sin(weather.windAngle);
    const advectStep = 0.85 + clamp(wMag, 0.2, 1.0) * 0.45; // ~1.0..1.3 tiles per 0.5s
    const ux = dirX * advectStep;
    const uz = dirZ * advectStep;

    for (let ty = 0; ty < height; ty++) {
      const rowOff = ty * width;
      const srcY = ty - uz;
      const y0 = Math.floor(srcY);
      const fy = srcY - y0;
      const y0c = y0 < 0 ? 0 : y0 >= height ? height - 1 : y0;
      const y1c = y0 + 1 < 0 ? 0 : y0 + 1 >= height ? height - 1 : y0 + 1;
      const r0 = y0c * width;
      const r1 = y1c * width;

      for (let tx = 0; tx < width; tx++) {
        const idx = rowOff + tx;
        const srcX = tx - ux;
        const x0 = Math.floor(srcX);
        const fx = srcX - x0;
        const x0c = x0 < 0 ? 0 : x0 >= width ? width - 1 : x0;
        const x1c = x0 + 1 < 0 ? 0 : x0 + 1 >= width ? width - 1 : x0 + 1;

        const a00 = chem.aroma[r0 + x0c];
        const a10 = chem.aroma[r0 + x1c];
        const a01 = chem.aroma[r1 + x0c];
        const a11 = chem.aroma[r1 + x1c];
        const top = a00 + (a10 - a00) * fx;
        const bot = a01 + (a11 - a01) * fx;
        const advected = (top + (bot - top) * fy) * 0.91;

        // Preserve fresh source stamps so bakery/bonfire core stays at full aroma
        const kept = chem.aroma[idx] >= 0.85 ? chem.aroma[idx] : 0;
        const val = advected > kept ? advected : kept;
        aromaScratch[idx] = val < 0.01 ? 0 : val > 1 ? 1 : val;
      }
    }

    chem.aroma.set(aromaScratch);
  }

  if (chemDirty) {
    chem.chemistryVersion++;
  }
}

/**
 * 1 Hz Macro Ecological Chemistry Step:
 * - Decays ash over ~4 days while keeping ash-enriched fertility & spawning ember wildflowers
 * - Alluvial rain-wash fertility enrichment along `flowAccum` valley basins
 * - Windborne seed/spore dispersal sprouting autonomous wild volunteer flora
 * - Firefly pollination fertility aura around ponds, birdhouses & lanterns
 */
export function stepChemistry1Hz(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  _spatialHash: SpatialHashGrid,
): void {
  if (state.paused || state.phase === 'dawn_summary') return;

  const grid = state.world.grid;
  const chem = state.chemistry;
  const { width, height } = grid;
  const size = width * height;
  const rng = state.rngEcology;
  let chemDirty = false;

  // ── 1. Ash Decay, Alluvial Rain Fertility Bloom & Ember Wildflower Blooms ──
  const isRaining = state.weather.rainIntensity >= 0.25;
  const rainFertilityGain = isRaining ? 0.008 * state.weather.rainIntensity : 0;
  let ashBloomSpawned = false;

  for (let i = 0; i < size; i++) {
    const a = chem.ash[i];
    if (a > 0) {
      const nextAsh = a > 0.002 ? a - 0.002 : 0;
      chem.ash[i] = nextAsh;
      if (Math.floor(a * 20) !== Math.floor(nextAsh * 20)) {
        chemDirty = true;
      }

      // Cool ash-enriched soil occasionally bursts into ember wildflowers
      if (
        !ashBloomSpawned &&
        nextAsh >= 0.45 &&
        chem.fire[i] === 0 &&
        state.floraBlooms.length < MAX_FLORA_BLOOMS_CAP &&
        grid.buildingAt[i] === 0 &&
        grid.cropAt[i] === 0 &&
        grid.obstacleAt[i] === 0 &&
        grid.shrineAt[i] === 0 &&
        rng.chance(0.04)
      ) {
        const tx = i % width;
        const ty = (i / width) | 0;
        state.floraBlooms.push({
          tx,
          ty,
          layer: 0,
          kind: 'wildflower',
          spawnedTick: state.tick,
        });
        bus.emit('flora:bloomed', { tx, ty, layer: 0, kind: 'wildflower' });
        ashBloomSpawned = true;
      }
    }

    // Alluvial Erosion Fertility Bloom: rain enriches valley floors & stream deltas (flowAccum >= 18)
    let alluvialBoosted = false;
    if (isRaining && grid.flowAccum[i] >= 18 && grid.slope[i] < 0.28 && grid.waterDepth[i] <= 0.05) {
      const terrain = grid.terrainId[i];
      if (terrain >= TerrainId.MARSH_BOG && terrain <= TerrainId.ORCHARD_FLOOR) {
        if (chem.fertility[i] < 1.35) {
          chem.fertility[i] = Math.min(1.35, chem.fertility[i] + rainFertilityGain);
          chemDirty = true;
        }
        alluvialBoosted = true;
      }
    }

    const baseTarget = getBaseBiomeFertility(grid.biomeIndex[i]) + chem.ash[i] * 0.4;
    if (!alluvialBoosted && chem.fertility[i] > baseTarget) {
      chem.fertility[i] = Math.max(baseTarget, chem.fertility[i] - 0.0004);
    } else if (chem.fertility[i] < baseTarget) {
      chem.fertility[i] = Math.min(1.5, Math.min(baseTarget, chem.fertility[i] + 0.02));
    }
  }

  // ── 3. Firefly Pollination Fertility Boost near Ponds/Birdhouses/Lanterns ───
  const isPollinationWindow =
    state.activeEvent?.id === 'firefly_migration' ||
    state.clockHour >= 17.0 ||
    state.clockHour <= 7.0;
  if (isPollinationWindow && state.crops.size > 0) {
    for (const crop of state.crops.values()) {
      if (crop.layer !== 0) continue;
      if (!isCropFireflyPollinated(state, crop.tx, crop.ty)) continue;
      const idx = crop.ty * width + crop.tx;
      if (chem.fertility[idx] < 1.4) {
        chem.fertility[idx] = Math.min(1.4, chem.fertility[idx] + 0.025);
        chemDirty = true;
      }
    }
  }

  // ── 4. Windborne Volunteer Flora Seeding (Gusts >= 0.40) ────────────────────
  const windSpeed = state.weather.windSpeed;
  if (windSpeed >= 0.4) {
    const wMag = Math.hypot(state.weather.windX, state.weather.windZ);
    const dirX = wMag > 0.01 ? state.weather.windX / wMag : Math.cos(state.weather.windAngle);
    const dirZ = wMag > 0.01 ? state.weather.windZ / wMag : Math.sin(state.weather.windAngle);

    // 4a. Surface mature Cinder Apple / ripe Cinder Pumpkin windborne seed scatter
    for (const crop of state.crops.values()) {
      if (crop.layer !== 0) continue;
      if (crop.cropId !== 'cinder_apple' && crop.cropId !== 'cinder_pumpkin') continue;
      const def = content.crops.get(crop.cropId);
      if (crop.growth < def.growthDays || crop.perennialCooldown > 0) continue;
      if (!rng.chance(Math.min(0.45, 0.16 * windSpeed))) continue;

      const dist = rng.range(4, 10);
      const ltx = Math.floor(crop.tx + 0.5 + dirX * dist);
      const lty = Math.floor(crop.ty + 0.5 + dirZ * dist);
      if (!state.world.inBounds(ltx, lty)) continue;
      const lIdx = lty * width + ltx;
      if (
        !state.world.isWalkableTerrain(ltx, lty) ||
        isFreshwaterTile(state, lIdx) ||
        grid.islandMiasma[lIdx] >= 0.35 ||
        grid.buildingAt[lIdx] !== 0 ||
        grid.cropAt[lIdx] !== 0 ||
        grid.obstacleAt[lIdx] !== 0 ||
        grid.shrineAt[lIdx] !== 0 ||
        grid.cavePortalAt[lIdx] !== 0 ||
        (grid.tileFlags[lIdx] & TILE_FLAG_PATH) !== 0 ||
        chem.fire[lIdx] > 0 ||
        chem.fertility[lIdx] < 0.65 ||
        (grid.wetness[lIdx] < 0.2 && grid.moisture[lIdx] < 0.25)
      ) {
        continue;
      }

      if (state.crops.size < MAX_VOLUNTEER_CROPS_TOTAL) {
        const cropId = state.nextEntityId++;
        const sprout: CropEntity = {
          id: cropId,
          cropId: crop.cropId,
          tx: ltx,
          ty: lty,
          layer: 0,
          growth: 0.35,
          wateredToday: grid.wetness[lIdx] >= 0.45,
          wateredBonus: grid.wetness[lIdx] >= 0.45,
          perennialCooldown: 0,
        };
        state.crops.set(cropId, sprout);
        grid.cropAt[lIdx] = cropId;
        state.world.setTileFlag(ltx, lty, TILE_FLAG_TILLED, true);
        state.world.markChunkDirty(ltx, lty, DIRTY_TERRAIN);
        state.uiRevision++;
        bus.emit('chemistry:volunteerSprouted', {
          tx: ltx,
          ty: lty,
          kind: crop.cropId,
          layer: 0,
        });
      } else if (state.floraBlooms.length < MAX_FLORA_BLOOMS_CAP) {
        state.floraBlooms.push({
          tx: ltx,
          ty: lty,
          layer: 0,
          kind: 'wildflower',
          spawnedTick: state.tick,
        });
        bus.emit('chemistry:volunteerSprouted', {
          tx: ltx,
          ty: lty,
          kind: 'wildflower',
          layer: 0,
        });
      }
      break;
    }

    // 4b. Subterranean Glowcap spore drift (drafts inside Mycelium Hollow)
    const cavern = state.world.cavern;
    if (rng.chance(0.08 * windSpeed) && state.floraBlooms.length < MAX_FLORA_BLOOMS_CAP) {
      for (const obs of state.obstacles.values()) {
        if (obs.layer !== 1 || obs.kind !== 'glowcap_cluster') continue;
        const ltx = obs.tx + rng.int(-4, 4);
        const lty = obs.ty + rng.int(-4, 4);
        if (!state.world.inBounds(ltx, lty)) continue;
        const lIdx = lty * cavern.width + ltx;
        if (
          cavern.solid[lIdx] !== 0 ||
          CAVERN_BIOME_INDEX_TO_ID[cavern.biomeIndex[lIdx]] !== 'mycelium_hollow' ||
          cavern.buildingAt[lIdx] !== 0 ||
          cavern.obstacleAt[lIdx] !== 0 ||
          cavern.cropAt[lIdx] !== 0 ||
          cavern.shrineAt[lIdx] !== 0 ||
          cavern.portalAt[lIdx] !== 0
        ) {
          continue;
        }
        const layer: WorldLayer = 1;
        state.floraBlooms.push({
          tx: ltx,
          ty: lty,
          layer,
          kind: 'glowcap',
          spawnedTick: state.tick,
        });
        bus.emit('chemistry:volunteerSprouted', {
          tx: ltx,
          ty: lty,
          kind: 'glowcap_mushroom',
          layer,
        });
        break;
      }
    }
  }

  if (chemDirty) {
    chem.chemistryVersion++;
  }
}
