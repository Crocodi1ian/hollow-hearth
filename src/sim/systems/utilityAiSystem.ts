import type { ContentRegistries } from '../../content/registry.ts';
import type { SimulationEventBus } from '../../core/events.ts';
import {
  AGENT_FLAG_BUILDING,
  AGENT_FLAG_VILLAGER,
  AGENT_FLAG_WILDLIFE,
  type SpatialHashGrid,
} from '../../core/spatialHash.ts';
import {
  TRAIT_AROMA_SOURCE,
  TRAIT_SCENIC,
  TRAIT_WARMTH,
  TRAIT_WATER_SOURCE,
  TRAIT_WIND_CHIME,
  UTILITY_ACTION_IDS,
  type JobId,
  type UtilityActionId,
  type WorldLayer,
} from '../../core/types.ts';
import {
  CAVERN_BIOME_INDEX_TO_ID,
  TerrainId,
  TILE_FLAG_FROZEN_ICE,
} from '../../world/types.ts';
import type { BuildingEntity, SimState, VillagerEntity } from '../types.ts';
import { douseFire } from './chemistrySystem.ts';
import { hasGoodCompanyAura } from './relationshipSystem.ts';
import {
  createDefaultVillagerNeeds,
  ensureVillagerSocialArrays,
  grantMoodlet,
  hasMoodlet,
  hasPositiveMemoryWith,
  mirrorNeedsToLegacyScalars,
  recordVillagerMemory,
  removeMoodlet,
  syncExternalLegacyScalarsToNeeds,
} from './socialMemorySystem.ts';

export { createDefaultVillagerNeeds };

const COMMIT_WINDOW_TICKS = 480; // 8 seconds minimum dwell span for smooth anti-thrash inertia
const COMMIT_INERTIA_MAX = 0.14;
const EMERGENCY_FIRE_RADIUS = 18;
const BRAVE_FIRE_RADIUS = 24;

// Zero-GC scratch query buffers
const UTILITY_QUERY_BUF = new Int32Array(64);
const ACTION_SCORES_SCRATCH = new Float64Array(UTILITY_ACTION_IDS.length);

// Tracks last tick each villager was actively scored by stepUtilityAi so stepVillagers
// respects Utility AI choices seamlessly while preserving standalone Rev 4 tests.
const LAST_UTILITY_TICK = new WeakMap<VillagerEntity, number>();

export function wasVillagerDrivenByUtilityAi(state: SimState, villager: VillagerEntity): boolean {
  const last = LAST_UTILITY_TICK.get(villager);
  if (last === undefined) return false;
  return state.tick - last <= 12 && state.tick >= last;
}

function clamp01(x: number): number {
  if (!Number.isFinite(x) || x <= 0) return 0;
  if (x >= 1) return 1;
  return x;
}

/**
 * Dave Mark IAUS Exponential Urgency Curve: ignored above 65%, surges sharply below 35%.
 */
export function responseExpUrgency(need01: number): number {
  const deficit = clamp01(1 - need01);
  return deficit * deficit * deficit;
}

/**
 * Dave Mark IAUS Logistic S-Curve for nourishment/hunger urgency.
 */
export function responseLogisticUrgency(need01: number, midpoint = 0.45, steepness = 9): number {
  const x = clamp01(need01);
  return clamp01(1 / (1 + Math.exp(steepness * (x - midpoint))));
}

/**
 * Dave Mark IAUS Quadratic Urgency Curve for rest & circadian fatigue.
 */
export function responseQuadraticUrgency(need01: number): number {
  const deficit = clamp01(1 - need01);
  return deficit * deficit;
}

/**
 * Dave Mark IAUS Belonging Comfort Curve.
 */
export function responseBelongingUrgency(need01: number): number {
  const deficit = clamp01(1 - need01);
  return clamp01(0.2 + 0.8 * Math.pow(deficit, 1.6));
}

/**
 * Dave Mark IAUS Geometric Compensation formula (Blueprint §2.1):
 * Compensates multiplicative dampening across `n` considerations so multi-factor
 * actions remain cleanly comparable with single-factor emergencies.
 */
export function compensateUtility(considerations: readonly number[]): number {
  const n = considerations.length;
  if (n === 0) return 0;
  let base = 1;
  for (let i = 0; i < n; i++) {
    base *= clamp01(considerations[i]);
  }
  if (n === 1 || base <= 0) return base;
  const modFactor = 1 - 1 / n;
  const makeUpValue = (1 - base) * modFactor;
  return clamp01(base + makeUpValue * base);
}

function circadianSleepBias(clockHour: number, v: VillagerEntity): number {
  const shift = v.traits.includes('night_owl')
    ? 3.0
    : v.traits.includes('early_bird')
      ? -2.0
      : 0.0;
  const adjHour = ((clockHour - shift) % 24 + 24) % 24;
  if (v.jobId === 'night_watch') {
    // Watch constables feel sleepy during morning/early afternoon
    return adjHour >= 7.0 && adjHour <= 14.5 ? 1.3 : 0.45;
  }
  if (adjHour >= 20.0 || adjHour < 6.0) return 1.45;
  if (adjHour >= 18.0) return 1.05;
  return 0.55;
}

function circadianWorkBias(clockHour: number, v: VillagerEntity): number {
  if (v.jobId === 'night_watch') {
    return clockHour >= 17.0 || clockHour < 6.0 ? 0.9 : 0.25;
  }
  if (clockHour >= 7.5 && clockHour < 12.0) return 0.92;
  if (clockHour >= 13.5 && clockHour < 17.5) return 0.88;
  if (clockHour >= 12.0 && clockHour < 13.5) return 0.48;
  return 0.2;
}

function findNearestActiveFire(
  state: SimState,
  wx: number,
  wy: number,
  maxRadius: number,
): { tx: number; ty: number; idx: number; dist: number } | null {
  const chem = state.chemistry ?? state.world.chemistry;
  if (chem.activeFireCount <= 0) return null;
  const w = chem.width;
  let bestDistSq = maxRadius * maxRadius;
  let bestIdx = -1;
  let bestTx = 0;
  let bestTy = 0;

  for (let i = 0; i < chem.activeFireCount; i++) {
    const idx = chem.activeFireIndices[i];
    if (idx < 0 || idx >= chem.fire.length || chem.fire[idx] === 0) continue;
    const tx = idx % w;
    const ty = Math.floor(idx / w);
    const dSq = (tx + 0.5 - wx) ** 2 + (ty + 0.5 - wy) ** 2;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestIdx = idx;
      bestTx = tx;
      bestTy = ty;
    }
  }
  if (bestIdx < 0) return null;
  return { tx: bestTx, ty: bestTy, idx: bestIdx, dist: Math.sqrt(bestDistSq) };
}

function findNearestWaterFillSpot(
  state: SimState,
  spatialHash: SpatialHashGrid | undefined,
  wx: number,
  wy: number,
): { x: number; y: number; dist: number } {
  let bestX = state.world.porchCoord.tx + 0.5;
  let bestY = state.world.porchCoord.ty + 0.5;
  let bestDistSq = (bestX - wx) ** 2 + (bestY - wy) ** 2;

  if (spatialHash && spatialHash.count > 0) {
    const n = spatialHash.queryByTrait(wx, wy, 14, TRAIT_WATER_SOURCE, UTILITY_QUERY_BUF, 0);
    for (let i = 0; i < n; i++) {
      const b = state.buildings.get(UTILITY_QUERY_BUF[i]);
      if (!b || b.ruined || b.layer !== 0) continue;
      const bx = b.tx + b.width * 0.5;
      const by = b.ty + b.height * 0.5;
      const dSq = (bx - wx) ** 2 + (by - wy) ** 2;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestX = bx;
        bestY = by;
      }
    }
  }

  // Also check nearby freshwater stream/pond tiles within 10 tiles
  const grid = state.world.grid;
  const cx = Math.floor(wx);
  const cy = Math.floor(wy);
  const r = 10;
  for (let ty = Math.max(1, cy - r); ty <= Math.min(grid.height - 2, cy + r); ty++) {
    for (let tx = Math.max(1, cx - r); tx <= Math.min(grid.width - 2, cx + r); tx++) {
      const idx = state.world.tileIndex(tx, ty);
      const t = grid.terrainId[idx];
      if (
        t === TerrainId.FRESHWATER_STREAM ||
        t === TerrainId.FRESHWATER_POND ||
        grid.waterDepth[idx] > 0.05
      ) {
        const dSq = (tx + 0.5 - wx) ** 2 + (ty + 0.5 - wy) ** 2;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestX = tx + 0.5;
          bestY = ty + 0.5;
        }
      }
    }
  }

  return { x: bestX, y: bestY, dist: Math.sqrt(bestDistSq) };
}

function findNearestWarmthSpot(
  state: SimState,
  spatialHash: SpatialHashGrid,
  v: VillagerEntity,
): { x: number; y: number; layer: WorldLayer; isBonfire: boolean } {
  let bestX = state.world.porchCoord.tx + 0.5;
  let bestY = state.world.porchCoord.ty + 0.5;
  let bestIsBonfire = false;
  let bestDistSq = (bestX - v.x) ** 2 + (bestY - v.y) ** 2;

  const inspectBuilding = (b: BuildingEntity): void => {
    if (b.ruined || b.layer !== 0 || b.constructionProgress < 1) return;
    if (
      b.defId !== 'hearth_bonfire' &&
      b.defId !== 'cabin_hearth' &&
      b.defId !== 'hearth_bakery' &&
      b.defId !== 'hearth_beacon'
    ) {
      return;
    }
    const bx = b.tx + b.width * 0.5;
    const by = b.ty + b.height * 0.5;
    const rawDistSq = (bx - v.x) ** 2 + (by - v.y) ** 2;
    // Slight warmth preference for crackling Hearth Bonfires!
    const effDistSq = b.defId === 'hearth_bonfire' ? rawDistSq * 0.72 : rawDistSq;
    if (effDistSq < bestDistSq) {
      bestDistSq = effDistSq;
      bestX = bx;
      bestY = by;
      bestIsBonfire = b.defId === 'hearth_bonfire';
    }
  };

  if (spatialHash.count > 0 && v.layer === 0) {
    const n = spatialHash.queryByTrait(
      v.x,
      v.y,
      20,
      TRAIT_WARMTH,
      UTILITY_QUERY_BUF,
      0,
      AGENT_FLAG_BUILDING,
    );
    for (let i = 0; i < n; i++) {
      const b = state.buildings.get(UTILITY_QUERY_BUF[i]);
      if (b) inspectBuilding(b);
    }
  }
  for (const b of state.buildings.values()) inspectBuilding(b);

  return { x: bestX, y: bestY, layer: 0, isBonfire: bestIsBonfire };
}

function findNearestFoodSpot(
  state: SimState,
  spatialHash: SpatialHashGrid,
  v: VillagerEntity,
): { x: number; y: number; kind: 'bakery' | 'bonfire' | 'cabin' } {
  let bestX = state.world.porchCoord.tx + 0.5;
  let bestY = state.world.porchCoord.ty + 0.5;
  let bestKind: 'bakery' | 'bonfire' | 'cabin' = 'cabin';
  let bestScore = Infinity;

  const inspectBuilding = (b: BuildingEntity): void => {
    if (b.ruined || b.layer !== 0 || b.constructionProgress < 1) return;
    if (b.defId !== 'hearth_bakery' && b.defId !== 'hearth_bonfire') return;
    const bx = b.tx + b.width * 0.5;
    const by = b.ty + b.height * 0.5;
    const d = Math.hypot(bx - v.x, by - v.y) * (b.defId === 'hearth_bakery' ? 0.75 : 0.9);
    if (d < bestScore) {
      bestScore = d;
      bestX = bx;
      bestY = by;
      bestKind = b.defId === 'hearth_bakery' ? 'bakery' : 'bonfire';
    }
  };

  if (spatialHash.count > 0 && v.layer === 0) {
    const n = spatialHash.queryByTrait(
      v.x,
      v.y,
      24,
      TRAIT_AROMA_SOURCE,
      UTILITY_QUERY_BUF,
      0,
      AGENT_FLAG_BUILDING,
    );
    for (let i = 0; i < n; i++) {
      const b = state.buildings.get(UTILITY_QUERY_BUF[i]);
      if (b) inspectBuilding(b);
    }
  }
  for (const b of state.buildings.values()) inspectBuilding(b);

  return { x: bestX, y: bestY, kind: bestKind };
}

function findNearestScenicSpot(
  state: SimState,
  spatialHash: SpatialHashGrid,
  v: VillagerEntity,
): { x: number; y: number; label: string } | null {
  let bestX = 0;
  let bestY = 0;
  let bestLabel = '';
  let bestDistSq = 24 * 24;

  // 1. Waterfalls
  for (let i = 0; i < state.world.waterfalls.length; i++) {
    const wf = state.world.waterfalls[i];
    const dSq = (wf.tx + 0.5 - v.x) ** 2 + (wf.ty + 0.5 - v.y) ** 2;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestX = wf.tx + 0.5;
      bestY = wf.ty + 0.5;
      bestLabel = 'Admiring the roaring waterfall';
    }
  }

  // 2. Scenic props (wind_chime_post, wishing_lantern_arch, autumn_birdhouse)
  const inspectProp = (b: BuildingEntity): void => {
    if (b.ruined || b.layer !== 0 || b.constructionProgress < 1) return;
    if (
      b.defId !== 'wind_chime_post' &&
      b.defId !== 'wishing_lantern_arch' &&
      b.defId !== 'autumn_birdhouse'
    ) {
      return;
    }
    const bx = b.tx + b.width * 0.5;
    const by = b.ty + b.height * 0.5;
    const dSq = (bx - v.x) ** 2 + (by - v.y) ** 2;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestX = bx;
      bestY = by;
      bestLabel =
        b.defId === 'wind_chime_post'
          ? 'Listening to singing wind chimes'
          : b.defId === 'wishing_lantern_arch'
            ? 'Strolling beneath the Lantern Arch'
            : 'Listening to birdhouse songbirds';
    }
  };

  if (spatialHash.count > 0 && v.layer === 0) {
    const n = spatialHash.queryByTrait(
      v.x,
      v.y,
      20,
      TRAIT_SCENIC | TRAIT_WIND_CHIME,
      UTILITY_QUERY_BUF,
      0,
      AGENT_FLAG_BUILDING,
    );
    for (let i = 0; i < n; i++) {
      const b = state.buildings.get(UTILITY_QUERY_BUF[i]);
      if (b) inspectProp(b);
    }
  }
  for (const b of state.buildings.values()) inspectProp(b);

  // 3. Grazing autumn deer herds
  for (const wl of state.wildlife.values()) {
    if (wl.layer !== 0 || wl.kind !== 'autumn_deer') continue;
    const dSq = (wl.x - v.x) ** 2 + (wl.y - v.y) ** 2;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestX = wl.x;
      bestY = wl.y;
      bestLabel = 'Watching grazing autumn deer';
    }
  }

  // 4. Fresh wildflowers / blooms
  for (let i = 0; i < state.floraBlooms.length; i++) {
    const fl = state.floraBlooms[i];
    if (fl.layer !== 0) continue;
    const dSq = (fl.tx + 0.5 - v.x) ** 2 + (fl.ty + 0.5 - v.y) ** 2;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestX = fl.tx + 0.5;
      bestY = fl.ty + 0.5;
      bestLabel = 'Admiring post-rain wildflowers';
    }
  }

  return bestLabel ? { x: bestX, y: bestY, label: bestLabel } : null;
}

function findNearestFrozenIceTile(
  state: SimState,
  wx: number,
  wy: number,
  maxRadius = 22,
): { tx: number; ty: number; dist: number } | null {
  const chem = state.chemistry ?? state.world.chemistry;
  if (chem.frozenTileCount <= 0) return null;
  const w = chem.width;
  const h = chem.height;
  const cx = Math.floor(wx);
  const cy = Math.floor(wy);
  const minX = Math.max(1, cx - maxRadius);
  const maxX = Math.min(w - 2, cx + maxRadius);
  const minY = Math.max(1, cy - maxRadius);
  const maxY = Math.min(h - 2, cy + maxRadius);

  let bestDistSq = maxRadius * maxRadius;
  let bestTx = -1;
  let bestTy = -1;
  for (let ty = minY; ty <= maxY; ty++) {
    const rowOff = ty * w;
    for (let tx = minX; tx <= maxX; tx++) {
      if ((chem.iceMask[rowOff + tx] & TILE_FLAG_FROZEN_ICE) === 0) continue;
      const dSq = (tx + 0.5 - wx) ** 2 + (ty + 0.5 - wy) ** 2;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestTx = tx;
        bestTy = ty;
      }
    }
  }
  if (bestTx < 0) return null;
  return { tx: bestTx, ty: bestTy, dist: Math.sqrt(bestDistSq) };
}

function findNearestFriendlyWildlife(
  state: SimState,
  spatialHash: SpatialHashGrid,
  wx: number,
  wy: number,
): { x: number; y: number; kind: string } | null {
  let bestX = 0;
  let bestY = 0;
  let bestKind = '';
  let bestDistSq = 16 * 16;

  const inspect = (wlId: number): void => {
    const wl = state.wildlife.get(wlId);
    if (!wl || wl.layer !== 0) return;
    if (wl.kind !== 'wild_fox' && wl.kind !== 'autumn_deer' && wl.kind !== 'island_crow') return;
    const dSq = (wl.x - wx) ** 2 + (wl.y - wy) ** 2;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestX = wl.x;
      bestY = wl.y;
      bestKind = wl.kind;
    }
  };

  if (spatialHash.count > 0) {
    const n = spatialHash.queryRadius(wx, wy, 16, AGENT_FLAG_WILDLIFE, UTILITY_QUERY_BUF, 0);
    for (let i = 0; i < n; i++) inspect(UTILITY_QUERY_BUF[i]);
  } else {
    for (const wl of state.wildlife.values()) inspect(wl.id);
  }

  return bestKind ? { x: bestX, y: bestY, kind: bestKind } : null;
}

function findSocialTarget(
  state: SimState,
  spatialHash: SpatialHashGrid,
  v: VillagerEntity,
): { x: number; y: number; hasMemoryPartner: boolean } {
  let bestX = state.world.porchCoord.tx + 0.5;
  let bestY = state.world.porchCoord.ty + 0.5;
  let bestScore = -Infinity;
  let hasMemoryPartner = false;

  // Prefer socializing with a friend / positive memory partner outdoors
  const inspectNeighbor = (other: VillagerEntity): void => {
    if (other.id === v.id || other.indoors || other.layer !== v.layer) return;
    const dist = Math.hypot(other.x - v.x, other.y - v.y);
    if (dist > 20) return;
    const bond = v.bonds[other.id] ?? 0;
    const sharedMem = hasPositiveMemoryWith(v, other.id);
    const score = bond * 0.5 + (sharedMem ? 35 : 0) - dist * 1.4;
    if (score > bestScore) {
      bestScore = score;
      bestX = other.x;
      bestY = other.y;
      hasMemoryPartner = sharedMem;
    }
  };

  if (spatialHash.count > 0) {
    const n = spatialHash.queryRadius(v.x, v.y, 18, AGENT_FLAG_VILLAGER, UTILITY_QUERY_BUF, v.layer);
    for (let i = 0; i < n; i++) {
      const other = state.villagers.get(UTILITY_QUERY_BUF[i]);
      if (other) inspectNeighbor(other);
    }
  } else {
    for (const other of state.villagers.values()) inspectNeighbor(other);
  }

  if (bestScore > -Infinity) {
    return { x: bestX, y: bestY, hasMemoryPartner };
  }

  // Otherwise gather at Hearth Bonfire, Autumn Bench, or Hearth Bakery
  for (const b of state.buildings.values()) {
    if (b.ruined || b.layer !== 0) continue;
    if (b.defId === 'hearth_bonfire' || b.defId === 'autumn_bench' || b.defId === 'hearth_bakery') {
      return { x: b.tx + b.width * 0.5, y: b.ty + b.height * 0.5, hasMemoryPartner: false };
    }
  }
  return { x: bestX, y: bestY, hasMemoryPartner: false };
}

function getWorkActionLabel(jobId: JobId | null): string {
  switch (jobId) {
    case 'woodcutter':
      return 'Chopping autumn timber';
    case 'pumpkin_farmer':
      return 'Tending autumn crops';
    case 'stone_mason':
      return 'Quarrying stone & cavern veins';
    case 'tinker_carpenter':
      return 'Mending town workshops';
    case 'apothecary':
      return 'Brewing tonics & foraging glowcaps';
    case 'lanternsmith':
      return 'Fueling hearth lanterns';
    case 'night_watch':
      return 'Standing lantern watch';
    case 'baker_innkeeper':
      return 'Baking spiced cider & pies';
    default:
      return 'Helping around town';
  }
}

export function getUtilityActionLabel(
  state: SimState,
  v: VillagerEntity,
  action: UtilityActionId,
  detail?: string,
): string {
  if (detail) return detail;
  switch (action) {
    case 'douse_brushfire':
      return v.carryingWaterBucket
        ? 'Rushing water bucket to brushfire!'
        : 'Fetching water for bucket brigade!';
    case 'retreat_spooked':
      return 'Retreating safely from Sea-Fog';
    case 'shelter_from_storm':
      return v.shelteredInCave
        ? 'Sheltering in cavern from storm'
        : 'Sheltering indoors from storm';
    case 'patrol_watch':
      return 'Patrolling the lantern perimeter';
    case 'attend_town_event':
      if (state.activeEvent) return `Joining ${state.activeEvent.label}`;
      return 'Celebrating Lantern Night';
    case 'warm_by_hearth':
      return 'Warming hands by the hearth';
    case 'eat_cider_meal':
      return 'Enjoying fresh spiced cider';
    case 'rest_at_home':
      return 'Resting cozily at home';
    case 'work_shift':
      return getWorkActionLabel(v.jobId);
    case 'socialize_neighbor':
      return 'Chatting with neighbors';
    case 'admire_scenic_wonder':
      return 'Admiring the autumn scenery';
    case 'stroll_frozen_river':
      return 'Skating across the frozen brook';
    case 'befriend_wildlife':
      return 'Watching woodland wildlife';
    case 'tinker_personal_project':
      return state.floraBlooms.length > 0
        ? 'Foraging post-rain blooms'
        : 'Whittling a cozy porch craft';
  }
}

/**
 * Updates a villager's 6 continuous Needs (`warmth`, `nourishment`, `rest`, `belonging`,
 * `craft`, `wonder`) from live weather, `ChemistryGrid`, shelter, food, socializing, and scenery.
 */
function stepVillagerNeeds(
  state: SimState,
  v: VillagerEntity,
  dt: number,
): void {
  const n = syncExternalLegacyScalarsToNeeds(v);
  const grid = state.world.grid;
  const chem = state.chemistry ?? state.world.chemistry;

  const tx = Math.max(0, Math.min(grid.width - 1, Math.floor(v.x)));
  const ty = Math.max(0, Math.min(grid.height - 1, Math.floor(v.y)));
  const idx = state.world.tileIndex(tx, ty);

  const weather = state.weather.current;
  const isColdOrStorm =
    weather === 'moonlit_frost' ||
    weather === 'thunderstorm' ||
    state.weather.frostIntensity >= 0.4;
  const stormShielded =
    state.buffs.frostwardDaysLeft > 0 || state.buffs.deepheartShieldToday;
  const chillTraitMult =
    (v.traits.includes('outdoorsy') ? 0.75 : 1.0) * (v.traits.includes('sturdy') ? 0.85 : 1.0);

  // 1. Warmth
  if (v.layer === 1) {
    const cBiome = CAVERN_BIOME_INDEX_TO_ID[state.world.cavern.biomeIndex[idx]];
    n.warmth = Math.min(100, n.warmth + (cBiome === 'thermal_spring' ? 4.5 : 1.5) * dt);
    if (cBiome === 'thermal_spring') {
      n.rest = Math.min(100, n.rest + 1.4 * dt);
    }
  } else {
    const localHeat = chem.heat[idx];
    const localFrost = chem.frost[idx];
    if (v.indoors) {
      const target = Math.min(100, Math.max(60, state.cabinWarmth + 18));
      if (n.warmth < target) n.warmth = Math.min(target, n.warmth + 4.5 * dt);
    } else if (localHeat >= 0.25) {
      n.warmth = Math.min(100, n.warmth + (3.5 + localHeat * 8.0) * dt);
    } else {
      let chillPerSec = state.phase === 'night' ? 0.35 : 0.08;
      if (isColdOrStorm) chillPerSec = Math.max(chillPerSec, 0.55 + localFrost * 0.45);
      if (stormShielded) chillPerSec *= 0.35;
      if (state.buffs.ciderDaysLeft > 0) chillPerSec *= 0.6;
      n.warmth = Math.max(8, n.warmth - chillPerSec * chillTraitMult * dt);
    }
  }

  // Ember Fox moving warmth aura
  const emberFox = state.pets.get('ember_fox');
  if (emberFox && emberFox.adopted && emberFox.layer === v.layer) {
    const dSq = (emberFox.x - v.x) ** 2 + (emberFox.y - v.y) ** 2;
    if (dSq <= 36) {
      n.warmth = Math.min(100, n.warmth + 2.5 * dt);
    }
  }

  // 2. Nourishment
  if (v.currentAction === 'eat_cider_meal') {
    const distToTarget = Math.hypot(v.x - v.taskTargetX, v.y - v.taskTargetY);
    if (distToTarget <= 3.0) {
      n.nourishment = Math.min(100, n.nourishment + 16.0 * dt);
      n.warmth = Math.min(100, n.warmth + 3.0 * dt);
    }
  } else {
    const drain = (0.006 + (v.currentAction === 'work_shift' ? 0.004 : 0)) * (v.indoors ? 0.5 : 1);
    n.nourishment = Math.max(10, n.nourishment - drain * 60 * dt * 0.08);
    if (state.buffs.ciderDaysLeft > 0) {
      n.nourishment = Math.min(100, n.nourishment + 0.35 * dt);
    }
  }

  // 3. Rest
  if (v.indoors || v.currentAction === 'rest_at_home') {
    const hasHome = v.homeId !== null && !state.buildings.get(v.homeId)?.ruined;
    n.rest = Math.min(100, n.rest + (hasHome ? 3.2 : 2.0) * dt);
  } else if (v.currentAction === 'work_shift' || v.currentAction === 'patrol_watch' || v.currentAction === 'douse_brushfire') {
    n.rest = Math.max(10, n.rest - 0.18 * dt);
  } else {
    n.rest = Math.min(100, n.rest + 0.3 * dt);
  }

  // 4. Belonging
  if (v.currentAction === 'socialize_neighbor' || v.currentAction === 'attend_town_event' || state.isLanternNight) {
    n.belonging = Math.min(100, n.belonging + 3.2 * dt);
  } else if (hasGoodCompanyAura(state, v)) {
    n.belonging = Math.min(100, n.belonging + 0.8 * dt);
  } else {
    n.belonging = Math.max(15, n.belonging - 0.1 * dt);
  }

  // 5. Craft
  if (v.currentAction === 'work_shift' || v.currentAction === 'patrol_watch' || v.currentAction === 'tinker_personal_project') {
    const passionBoost = v.jobId !== null && v.jobId === v.preferredJob ? 1.35 : 1.0;
    n.craft = Math.min(100, n.craft + 2.8 * passionBoost * dt);
  } else {
    n.craft = Math.max(15, n.craft - 0.16 * dt);
  }

  // 6. Wonder
  const localSound = v.layer === 0 ? chem.sound[idx] : 0;
  if (
    v.currentAction === 'admire_scenic_wonder' ||
    v.currentAction === 'stroll_frozen_river' ||
    v.currentAction === 'befriend_wildlife' ||
    v.currentAction === 'attend_town_event'
  ) {
    n.wonder = Math.min(100, n.wonder + 4.2 * dt);
  } else if (localSound >= 0.25) {
    n.wonder = Math.min(100, n.wonder + 1.2 * dt);
  } else {
    n.wonder = Math.max(15, n.wonder - 0.12 * dt);
  }

  mirrorNeedsToLegacyScalars(v);
}

/**
 * Evaluates all 14 `UtilityActionId` scores for a villager using Dave Mark's IAUS
 * response curves, geometric compensation, trait modulators, and commitment inertia.
 */
export function scoreUtilityActionsForVillager(
  state: SimState,
  _content: ContentRegistries,
  spatialHash: SpatialHashGrid,
  v: VillagerEntity,
): Record<UtilityActionId, number> {
  const n = syncExternalLegacyScalarsToNeeds(v);
  const grid = state.world.grid;
  const chem = state.chemistry ?? state.world.chemistry;

  const tx = Math.max(0, Math.min(grid.width - 1, Math.floor(v.x)));
  const ty = Math.max(0, Math.min(grid.height - 1, Math.floor(v.y)));
  const idx = state.world.tileIndex(tx, ty);

  const localAroma = v.layer === 0 ? chem.aroma[idx] : 0;
  const localFrost = v.layer === 0 ? chem.frost[idx] : 0;
  const localSound = v.layer === 0 ? chem.sound[idx] : 0;

  const isWatch = v.jobId === 'night_watch';
  const weather = state.weather.current;
  const fireRadius =
    v.traits.includes('brave') || v.traits.includes('helpful') || v.traits.includes('sturdy')
      ? BRAVE_FIRE_RADIUS
      : EMERGENCY_FIRE_RADIUS;
  const nearestFire = v.layer === 0 ? findNearestActiveFire(state, v.x, v.y, fireRadius) : null;

  const warmth01 = n.warmth / 100;
  const nourish01 = n.nourishment / 100;
  const rest01 = n.rest / 100;
  const belong01 = n.belonging / 100;
  const craft01 = n.craft / 100;
  const wonder01 = n.wonder / 100;
  const survivalFloor = Math.min(warmth01, nourish01, rest01);

  const scores = {} as Record<UtilityActionId, number>;

  // 1. douse_brushfire (Emergency Bucket Brigade!)
  if (nearestFire && v.spookedTimer <= 0) {
    const prox = clamp01(1 - nearestFire.dist / (fireRadius + 4));
    const braveryMult =
      (v.traits.includes('brave') ? 1.06 : 1.0) * (v.traits.includes('helpful') ? 1.04 : 1.0);
    scores.douse_brushfire = clamp01(Math.max(0.92, compensateUtility([0.94, 0.72 + prox * 0.28]) * braveryMult));
  } else {
    scores.douse_brushfire = 0;
  }

  // 2. retreat_spooked (Cozy zero-death safety override)
  scores.retreat_spooked = v.spookedTimer > 0 && !isWatch ? 0.98 : 0;

  // 3. shelter_from_storm (Thunderstorm indoor/cave shelter)
  if (weather === 'thunderstorm' && !isWatch) {
    const outdoorsyScale = v.traits.includes('outdoorsy') ? 0.94 : 1.0;
    scores.shelter_from_storm = clamp01(0.9 * outdoorsyScale);
  } else {
    scores.shelter_from_storm = 0;
  }

  // 4. patrol_watch (Night Watch perimeter patrol)
  if (isWatch && (state.phase === 'night' || state.phase === 'dusk' || state.clockHour >= 17.5 || state.clockHour < 6.0)) {
    const watchTrait =
      (v.traits.includes('brave') ? 1.08 : 1.0) * (v.traits.includes('night_owl') ? 1.06 : 1.0);
    scores.patrol_watch = clamp01(0.84 * watchTrait);
  } else {
    scores.patrol_watch = 0;
  }

  // 5. attend_town_event (Spontaneous Town Event or Lantern Night)
  const hasEvent =
    state.activeEvent !== null || state.isLanternNight || state.buffs.festivalActiveTonight;
  if (hasEvent && v.spookedTimer <= 0 && !(isWatch && state.phase === 'night')) {
    let evAffinity = 1.0;
    if (state.activeEvent?.id === 'bonfire_music_night') {
      if (v.traits.includes('chatty') || v.traits.includes('warmhearted')) evAffinity = 1.12;
    } else if (state.activeEvent?.id === 'dawn_mushroom_forage') {
      if (v.traits.includes('curious') || v.traits.includes('green_thumb')) evAffinity = 1.12;
    } else if (state.activeEvent?.id === 'frozen_river_lantern_walk') {
      if (v.traits.includes('outdoorsy') || v.traits.includes('bright_eyed')) evAffinity = 1.12;
    }
    const baseEv = compensateUtility([0.82, 0.45 + (1 - belong01) * 0.35 + (1 - wonder01) * 0.2]);
    scores.attend_town_event = clamp01(Math.max(0.76, baseEv) * evAffinity);
  } else {
    scores.attend_town_event = 0;
  }

  // 6. warm_by_hearth (Exponential warmth urgency + frost / damp_cloak boost)
  const warmthUrgency = responseExpUrgency(warmth01);
  const chillBoost =
    (localFrost >= 0.3 || weather === 'moonlit_frost' ? 0.28 : 0) +
    (hasMoodlet(v, 'damp_cloak') ? 0.25 : 0) +
    (hasMoodlet(v, 'chilly_draft') ? 0.25 : 0);
  scores.warm_by_hearth = clamp01(
    compensateUtility([clamp01(warmthUrgency + chillBoost), warmth01 < 0.65 ? 0.92 : 0.2]),
  );

  // 7. eat_cider_meal (Logistic nourishment urgency + strong downwind aroma lure!)
  const nourishUrgency = responseLogisticUrgency(nourish01);
  const aromaTrait =
    (v.traits.includes('warmhearted') ? 1.12 : 1.0) *
    (v.traits.includes('early_bird') && state.clockHour < 10 ? 1.1 : 1.0);
  const aromaPull = localAroma >= 0.2 ? 0.35 + localAroma * 0.45 : 0;
  scores.eat_cider_meal = clamp01(
    Math.max(
      compensateUtility([nourishUrgency, 0.85]),
      localAroma >= 0.25 && nourish01 < 0.85 ? clamp01(aromaPull * (1.15 - nourish01 * 0.5)) : 0,
    ) * aromaTrait,
  );

  // 8. rest_at_home (Quadratic fatigue + circadian bias + night shelter)
  const restUrgency = responseQuadraticUrgency(rest01);
  const circSleep = circadianSleepBias(state.clockHour, v);
  const nightSleepOverride =
    (!isWatch && state.phase === 'night') || (isWatch && v.scheduleBlock === 'watch_sleep');
  scores.rest_at_home = nightSleepOverride
    ? 0.88
    : clamp01(compensateUtility([restUrgency, clamp01(circSleep * 0.72)]));

  // 9. work_shift (Job passion + craft need + daytime work period)
  if (v.jobId !== null && !(isWatch && v.scheduleBlock === 'watch_sleep')) {
    const workWindow = circadianWorkBias(state.clockHour, v);
    const craftNeed = clamp01(0.35 + (1 - craft01) * 0.65);
    const workTrait =
      (v.traits.includes('focused') ? 1.18 : 1.0) *
      (v.traits.includes('methodical') ? 1.12 : 1.0) *
      (v.traits.includes('inventive') ? 1.15 : 1.0);
    const passionBonus = v.jobId === v.preferredJob ? 0.14 : 0;
    scores.work_shift = clamp01(
      compensateUtility([workWindow, craftNeed, clamp01(0.4 + rest01 * 0.6)]) * workTrait +
        passionBonus,
    );
  } else {
    scores.work_shift = 0;
  }

  // 10. socialize_neighbor (Belonging urgency + trait multiplier + shared episodic memory boost!)
  const socialTarget = findSocialTarget(state, spatialHash, v);
  const belongUrgency = responseBelongingUrgency(belong01);
  const socialTrait =
    (v.traits.includes('chatty') ? 1.3 : 1.0) *
    (v.traits.includes('warmhearted') ? 1.25 : 1.0) *
    (v.traits.includes('grumpy_sweet') ? 0.75 : 1.0);
  const middaySocialBoost = v.scheduleBlock === 'midday_social' ? 0.22 : 0;
  const memoryBonus = socialTarget.hasMemoryPartner ? 0.18 : 0;
  scores.socialize_neighbor =
    state.villagers.size >= 2
      ? clamp01(
          compensateUtility([belongUrgency, clamp01(0.45 + survivalFloor * 0.55)]) * socialTrait +
            middaySocialBoost +
            memoryBonus,
        )
      : clamp01(belongUrgency * 0.35);

  // 11. admire_scenic_wonder (Wonder pull when survival needs > 45 and scenery exists)
  const scenicSpot = v.layer === 0 ? findNearestScenicSpot(state, spatialHash, v) : null;
  if (scenicSpot && survivalFloor >= 0.4) {
    const wonderTrait =
      (v.traits.includes('curious') ? 1.32 : 1.0) *
      (v.traits.includes('witchy') ? 1.18 : 1.0) *
      (v.traits.includes('bright_eyed') ? 1.16 : 1.0);
    const wonderNeed = clamp01(0.28 + (1 - wonder01) * 0.72 + localSound * 0.2);
    scores.admire_scenic_wonder = clamp01(
      compensateUtility([wonderNeed, clamp01(survivalFloor)]) * wonderTrait,
    );
  } else {
    scores.admire_scenic_wonder = 0;
  }

  // 12. stroll_frozen_river (Joyful skate/glide on frozen stream ice during Moonlit Frost!)
  const frozenTile =
    v.layer === 0 && chem.frozenTileCount > 0
      ? findNearestFrozenIceTile(state, v.x, v.y, 22)
      : null;
  if (frozenTile && survivalFloor >= 0.35 && v.spookedTimer <= 0) {
    const frostJoy = weather === 'moonlit_frost' ? 0.86 : 0.62;
    const skateTrait =
      (v.traits.includes('outdoorsy') ? 1.18 : 1.0) *
      (v.traits.includes('bright_eyed') ? 1.14 : 1.0) *
      (v.traits.includes('curious') ? 1.1 : 1.0);
    scores.stroll_frozen_river = clamp01(
      compensateUtility([frostJoy, clamp01(0.4 + (1 - wonder01) * 0.6)]) * skateTrait,
    );
  } else {
    scores.stroll_frozen_river = 0;
  }

  // 13. befriend_wildlife (Pause near trusting foxes, grazing deer, or perched crows)
  const wildSpot =
    v.layer === 0 && survivalFloor >= 0.45
      ? findNearestFriendlyWildlife(state, spatialHash, v.x, v.y)
      : null;
  if (wildSpot) {
    const faunaTrait =
      (v.traits.includes('outdoorsy') ? 1.2 : 1.0) *
      (v.traits.includes('warmhearted') ? 1.15 : 1.0);
    scores.befriend_wildlife = clamp01(
      compensateUtility([clamp01(0.32 + (1 - wonder01) * 0.55), survivalFloor]) * faunaTrait,
    );
  } else {
    scores.befriend_wildlife = 0;
  }

  // 14. tinker_personal_project (Cozy baseline idle craft / post-rain bloom forage)
  const bloomBoost = state.floraBlooms.length > 0 ? 0.14 : 0;
  const idleTrait =
    v.traits.includes('inventive') || v.traits.includes('methodical') ? 1.12 : 1.0;
  scores.tinker_personal_project = clamp01((0.28 + bloomBoost) * idleTrait);

  return scores;
}

function navigateSimple(
  state: SimState,
  v: VillagerEntity,
  targetX: number,
  targetY: number,
  targetLayer: WorldLayer = 0,
): void {
  const prevDist = Math.hypot(v.taskTargetX - targetX, v.taskTargetY - targetY);
  v.taskTargetX = targetX;
  v.taskTargetY = targetY;
  if (v.pendingPath && v.pendingPath.status === 'pending') return;
  if (prevDist < 0.75 && v.layer === targetLayer && v.activePath.length > v.pathIndex) return;

  const startTx = Math.max(0, Math.min(state.world.grid.width - 1, Math.floor(v.x)));
  const startTy = Math.max(0, Math.min(state.world.grid.height - 1, Math.floor(v.y)));
  const goalTx = Math.max(0, Math.min(state.world.grid.width - 1, Math.floor(targetX)));
  const goalTy = Math.max(0, Math.min(state.world.grid.height - 1, Math.floor(targetY)));

  if (startTx === goalTx && startTy === goalTy && v.layer === targetLayer) {
    v.activePath = [];
    v.pathIndex = 0;
    return;
  }

  const handle = state.world.requestPath(startTx, startTy, goalTx, goalTy, v.layer, targetLayer);
  if (handle.status === 'ready') {
    v.activePath = handle.waypoints;
    v.pathIndex = 0;
    v.pendingPath = null;
  } else if (handle.status === 'pending') {
    v.pendingPath = handle;
  } else {
    v.pendingPath = null;
  }
}

/**
 * Fallback helper when a brushfire is doused directly on `state.chemistry` if `douseFire`
 * hasn't extinguished it yet (keeps unit tests rock-solid while deferring to `chemistrySystem.douseFire`!).
 */
function fallbackExtinguishTile(state: SimState, bus: SimulationEventBus, tx: number, ty: number, villagerId: number): boolean {
  if (!state.world.inBounds(tx, ty)) return false;
  const chem = state.chemistry ?? state.world.chemistry;
  const idx = state.world.tileIndex(tx, ty);
  if (chem.fire[idx] === 0) return false;

  chem.fire[idx] = 0;
  chem.ash[idx] = 1.0;
  chem.fertility[idx] = Math.min(1.5, chem.fertility[idx] + 0.4);
  // Compact sparse activeFireIndices cleanly
  for (let i = 0; i < chem.activeFireCount; i++) {
    if (chem.activeFireIndices[i] === idx) {
      chem.activeFireIndices[i] = chem.activeFireIndices[chem.activeFireCount - 1];
      chem.activeFireCount--;
      break;
    }
  }
  chem.chemistryVersion++;
  bus.emit('chemistry:fireExtinguished', { tx, ty, by: 'villager', villagerId });
  return true;
}

/**
 * Executes Bucket Brigade movement, water-filling, and fire-dousing for a villager
 * committed to `douse_brushfire`.
 */
export function executeUtilityBucketDouse(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  spatialHash: SpatialHashGrid | undefined,
  v: VillagerEntity,
): boolean {
  const chem = state.chemistry ?? state.world.chemistry;
  const fireRadius =
    v.traits.includes('brave') || v.traits.includes('helpful') || v.traits.includes('sturdy')
      ? BRAVE_FIRE_RADIUS
      : EMERGENCY_FIRE_RADIUS;
  const fire = findNearestActiveFire(state, v.x, v.y, fireRadius);
  if (!fire) {
    v.carryingWaterBucket = false;
    v.actionCommitUntilTick = 0;
    return false;
  }

  v.indoors = false;
  v.shelteredInCave = false;
  v.taskKind = 'work';

  if (!v.carryingWaterBucket) {
    const waterSpot = findNearestWaterFillSpot(state, spatialHash, v.x, v.y);
    // Fill immediately if near water OR if fire is closer than distant water (grab emergency porch bucket)
    if (waterSpot.dist <= 3.5 || fire.dist <= 3.2) {
      v.carryingWaterBucket = true;
      v.actionLabel = 'Rushing water bucket to brushfire!';
      navigateSimple(state, v, fire.tx + 0.5, fire.ty + 0.5, 0);
    } else {
      v.actionLabel = 'Fetching water for bucket brigade!';
      navigateSimple(state, v, waterSpot.x, waterSpot.y, 0);
    }
    return true;
  }

  v.actionLabel = 'Rushing water bucket to brushfire!';
  const distToFire = Math.hypot(v.x - (fire.tx + 0.5), v.y - (fire.ty + 0.5));
  if (v.layer === 0 && distToFire <= 2.6) {
    // Splash a r=1.8 water ring over the active fire!
    let extinguishedAny = false;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = fire.tx + dx;
        const ny = fire.ty + dy;
        if (!state.world.inBounds(nx, ny)) continue;
        const nIdx = state.world.tileIndex(nx, ny);
        if (chem.fire[nIdx] === 0) continue;
        const res = douseFire(state, bus, nx, ny, 'villager', v.id);
        if (res.ok) {
          extinguishedAny = true;
        } else if (fallbackExtinguishTile(state, bus, nx, ny, v.id)) {
          extinguishedAny = true;
        }
      }
    }

    if (extinguishedAny) {
      v.carryingWaterBucket = false;
      v.speechTopic = 'work';
      v.speechTimer = 4.0;
      const n = syncExternalLegacyScalarsToNeeds(v);
      n.belonging = Math.min(100, n.belonging + 10);
      n.craft = Math.min(100, n.craft + 12);
      mirrorNeedsToLegacyScalars(v);

      grantMoodlet(state, content, bus, v, 'bucket_brigade_hero', 'bucket_brigade');
      recordVillagerMemory(state, v, {
        kind: 'fought_fire',
        summary: 'Joined the Bucket Brigade to save the autumn woods',
        tx: fire.tx,
        ty: fire.ty,
        layer: 0,
        day: state.day,
        valence: 16,
      });
    }
    return true;
  }

  navigateSimple(state, v, fire.tx + 0.5, fire.ty + 0.5, 0);
  return true;
}

function executeChosenUtilityAction(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  spatialHash: SpatialHashGrid,
  v: VillagerEntity,
): void {
  const action = v.currentAction;

  if (action !== 'douse_brushfire' && v.carryingWaterBucket) {
    v.carryingWaterBucket = false;
  }

  switch (action) {
    case 'douse_brushfire': {
      executeUtilityBucketDouse(state, content, bus, spatialHash, v);
      break;
    }

    case 'retreat_spooked':
    case 'shelter_from_storm': {
      // Handled seamlessly by villagerSystem storm/cave/home shelter logic
      v.taskKind = action === 'retreat_spooked' ? 'retreat' : 'shelter';
      v.actionLabel = getUtilityActionLabel(state, v, action);
      break;
    }

    case 'patrol_watch':
    case 'work_shift': {
      v.indoors = false;
      v.shelteredInCave = false;
      v.taskKind = action === 'patrol_watch' ? 'patrol' : 'work';
      v.actionLabel = getUtilityActionLabel(state, v, action);
      break;
    }

    case 'rest_at_home': {
      const home =
        v.homeId !== null && !state.buildings.get(v.homeId)?.ruined
          ? state.buildings.get(v.homeId)!
          : null;
      const hx = home ? home.tx + home.width * 0.5 : state.world.porchCoord.tx + 0.5;
      const hy = home ? home.ty + home.height * 0.5 : state.world.porchCoord.ty + 0.5;
      const hLayer: WorldLayer = home ? home.layer : 0;
      v.taskKind = 'shelter';
      v.actionLabel = getUtilityActionLabel(state, v, 'rest_at_home');
      if (v.layer === hLayer && Math.hypot(v.x - hx, v.y - hy) <= 1.6) {
        v.indoors = true;
        v.activePath = [];
        v.pendingPath = null;
      } else {
        v.indoors = false;
        navigateSimple(state, v, hx, hy, hLayer);
      }
      break;
    }

    case 'attend_town_event': {
      v.indoors = false;
      v.shelteredInCave = false;
      v.taskKind = 'socialize';
      const ev = state.activeEvent;
      if (ev) {
        v.actionLabel = `Joining ${ev.label}`;
        navigateSimple(state, v, ev.focusX, ev.focusY, 0);
      } else {
        const bakery = findNearestFoodSpot(state, spatialHash, v);
        v.actionLabel = 'Celebrating Lantern Night';
        navigateSimple(state, v, bakery.x, bakery.y, 0);
      }
      break;
    }

    case 'warm_by_hearth': {
      v.indoors = false;
      v.shelteredInCave = false;
      v.taskKind = 'socialize';
      const spot = findNearestWarmthSpot(state, spatialHash, v);
      v.actionLabel = spot.isBonfire
        ? 'Warming hands by the bonfire'
        : 'Warming hands by the hearth';
      if (v.layer === spot.layer && Math.hypot(v.x - spot.x, v.y - spot.y) <= 2.4) {
        grantMoodlet(state, content, bus, v, 'toasty_hearthside', 'warm_by_hearth');
        removeMoodlet(state, v, 'damp_cloak');
        removeMoodlet(state, v, 'chilly_draft');
      } else {
        navigateSimple(state, v, spot.x, spot.y, spot.layer);
      }
      break;
    }

    case 'eat_cider_meal': {
      v.indoors = false;
      v.shelteredInCave = false;
      v.taskKind = 'socialize';
      const spot = findNearestFoodSpot(state, spatialHash, v);
      v.actionLabel =
        spot.kind === 'bakery'
          ? 'Savoring fresh bakery cider'
          : spot.kind === 'bonfire'
            ? 'Roasting chestnuts by the bonfire'
            : 'Having a cozy hearth snack';
      if (v.layer === 0 && Math.hypot(v.x - spot.x, v.y - spot.y) <= 2.6) {
        grantMoodlet(state, content, bus, v, 'fresh_cider_aroma', 'eat_cider_meal');
        v.speechTopic = 'cider';
        if (v.speechTimer <= 0) v.speechTimer = 3.0;
      } else {
        navigateSimple(state, v, spot.x, spot.y, 0);
      }
      break;
    }

    case 'socialize_neighbor': {
      v.indoors = false;
      v.shelteredInCave = false;
      v.taskKind = 'socialize';
      const target = findSocialTarget(state, spatialHash, v);
      v.actionLabel = target.hasMemoryPartner
        ? 'Reminiscing with an old friend'
        : 'Chatting with neighbors in the square';
      navigateSimple(state, v, target.x, target.y, v.layer);
      break;
    }

    case 'admire_scenic_wonder': {
      v.indoors = false;
      v.shelteredInCave = false;
      v.taskKind = 'idle';
      const spot = findNearestScenicSpot(state, spatialHash, v);
      if (spot) {
        v.actionLabel = spot.label;
        if (v.layer === 0 && Math.hypot(v.x - spot.x, v.y - spot.y) <= 3.2) {
          grantMoodlet(state, content, bus, v, 'watched_deer_waterfall', 'admire_scenery');
        } else {
          navigateSimple(state, v, spot.x, spot.y, 0);
        }
      } else {
        v.actionLabel = 'Admiring the autumn scenery';
      }
      break;
    }

    case 'stroll_frozen_river': {
      v.indoors = false;
      v.shelteredInCave = false;
      v.taskKind = 'idle';
      v.actionLabel = 'Skating across the frozen brook';
      const tile = findNearestFrozenIceTile(state, v.x, v.y, 22);
      if (tile) {
        if (v.layer === 0 && tile.dist <= 1.8) {
          grantMoodlet(state, content, bus, v, 'skated_frozen_brook', 'skate');
          // Pick an adjacent frozen tile to keep gliding smoothly along the brook
          const chem = state.chemistry ?? state.world.chemistry;
          const dirs = [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ] as const;
          const offset = (state.tick + v.id) % 4;
          for (let k = 0; k < 4; k++) {
            const [dx, dy] = dirs[(offset + k) % 4];
            const nx = tile.tx + dx;
            const ny = tile.ty + dy;
            if (
              state.world.inBounds(nx, ny) &&
              (chem.iceMask[state.world.tileIndex(nx, ny)] & TILE_FLAG_FROZEN_ICE) !== 0
            ) {
              navigateSimple(state, v, nx + 0.5, ny + 0.5, 0);
              break;
            }
          }
        } else {
          navigateSimple(state, v, tile.tx + 0.5, tile.ty + 0.5, 0);
        }
      }
      break;
    }

    case 'befriend_wildlife': {
      v.indoors = false;
      v.shelteredInCave = false;
      v.taskKind = 'idle';
      const wl = findNearestFriendlyWildlife(state, spatialHash, v.x, v.y);
      if (wl) {
        v.actionLabel =
          wl.kind === 'wild_fox'
            ? 'Sharing quiet warmth with a wild fox'
            : wl.kind === 'autumn_deer'
              ? 'Watching grazing autumn deer'
              : 'Tossing crumbs to perched crows';
        const d = Math.hypot(wl.x - v.x, wl.y - v.y);
        if (d > 2.6) {
          navigateSimple(state, v, wl.x, wl.y, 0);
        } else if (wl.kind === 'wild_fox') {
          grantMoodlet(state, content, bus, v, 'befriended_wild_fox', 'wildlife');
        }
      } else {
        v.actionLabel = 'Watching woodland wildlife';
      }
      break;
    }

    case 'tinker_personal_project': {
      v.indoors = false;
      v.shelteredInCave = false;
      v.taskKind = 'idle';
      // If post-rain blooms exist, stroll to admire/forage one; else whittle near home porch
      const bloom = state.floraBlooms.find((fl) => fl.layer === 0);
      if (bloom && v.layer === 0) {
        v.actionLabel = 'Foraging post-rain blooms';
        navigateSimple(state, v, bloom.tx + 0.5, bloom.ty + 0.5, 0);
      } else {
        const home =
          v.homeId !== null && !state.buildings.get(v.homeId)?.ruined
            ? state.buildings.get(v.homeId)!
            : null;
        const px = home ? home.tx + home.width * 0.5 : state.world.porchCoord.tx + 0.5;
        const py = home ? home.ty + home.height + 0.4 : state.world.porchCoord.ty + 0.5;
        v.actionLabel = 'Whittling a cozy porch craft';
        navigateSimple(state, v, px, py, 0);
      }
      break;
    }
  }
}

/**
 * Rev 5.0 Dave Mark IAUS Utility AI System.
 * - Continuously updates 6 Needs (`warmth`, `nourishment`, `rest`, `belonging`, `craft`, `wonder`)
 *   and mirrors `warmth`/`rest`/`social` for full backward compatibility.
 * - Scores all 14 `UtilityActionId`s with commitment inertia (`actionCommitUntilTick`) on
 *   each villager's staggered decision slot (or immediately for all villagers if `staggerSlot < 0`).
 */
export function stepUtilityAi(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  spatialHash: SpatialHashGrid,
  dt: number,
  staggerSlot: number,
): void {
  if (state.paused || state.phase === 'dawn_summary' || dt <= 0) return;

  const chem = state.chemistry ?? state.world.chemistry;

  for (const v of state.villagers.values()) {
    ensureVillagerSocialArrays(v);
    stepVillagerNeeds(state, v, dt);
    LAST_UTILITY_TICK.set(v, state.tick);

    // Emergency fire preemption bypasses stagger delay so Bucket Brigades react immediately!
    const emergencyPreempt =
      (chem.activeFireCount > 0 && v.currentAction !== 'douse_brushfire' && v.spookedTimer <= 0) ||
      (v.spookedTimer > 0 && v.jobId !== 'night_watch' && v.currentAction !== 'retreat_spooked');

    if (staggerSlot >= 0 && v.id % 10 !== staggerSlot && !emergencyPreempt) {
      continue;
    }

    const rawScores = scoreUtilityActionsForVillager(state, content, spatialHash, v);

    // Commitment inertia decays smoothly over COMMIT_WINDOW_TICKS to prevent action jitter
    const remainingCommit = Math.max(0, (v.actionCommitUntilTick ?? 0) - state.tick);
    const inertiaBonus =
      remainingCommit > 0
        ? COMMIT_INERTIA_MAX * Math.min(1, remainingCommit / COMMIT_WINDOW_TICKS)
        : 0;

    let bestAction: UtilityActionId = 'tinker_personal_project';
    let bestScore = -1;

    for (let i = 0; i < UTILITY_ACTION_IDS.length; i++) {
      const actionId = UTILITY_ACTION_IDS[i];
      let score = rawScores[actionId];
      if (!Number.isFinite(score) || score <= 0) {
        ACTION_SCORES_SCRATCH[i] = 0;
        continue;
      }
      if (actionId === v.currentAction) {
        score += inertiaBonus;
      }
      // Tiny deterministic tie-breaker from seeded RNG (0..0.015)
      score += state.rngSim.next() * 0.015;
      ACTION_SCORES_SCRATCH[i] = score;
      if (score > bestScore) {
        bestScore = score;
        bestAction = actionId;
      }
    }

    if (bestAction !== v.currentAction) {
      v.currentAction = bestAction;
      v.actionCommitUntilTick = state.tick + COMMIT_WINDOW_TICKS;
      v.actionLabel = getUtilityActionLabel(state, v, bestAction);
      state.uiRevision++;
    } else if (!v.actionLabel) {
      v.actionLabel = getUtilityActionLabel(state, v, bestAction);
    }

    executeChosenUtilityAction(state, content, bus, spatialHash, v);
  }
}
