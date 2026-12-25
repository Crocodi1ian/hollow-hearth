import type { ContentRegistries } from '../../content/registry.ts';
import type { SimulationEventBus } from '../../core/events.ts';
import type { ResourceId, WildlifeId, WorldLayer } from '../../core/types.ts';
import {
  BIOME_INDEX_TO_ID,
  CAVERN_BIOME_INDEX_TO_ID,
  MOVE_COST_IMPASSABLE,
  TerrainId,
  TILE_FLAG_FROZEN_ICE,
  type CavePortal,
} from '../../world/types.ts';
import type { BuildingEntity, SimState, WildlifeEntity, WildlifeOffering } from '../types.ts';

const WILDLIFE_STAGGER_SLOTS = 6; // 60 Hz / 6 = 10 Hz staggered AI per entity
const OFFERING_MAX_AGE_TICKS = 18_000; // 5 minutes at 60 Hz
const CROW_TRINKET_TRUST_THRESHOLD = 35;
const FOX_BONFIRE_TRUST_THRESHOLD = 40;
const DEER_FERTILIZE_TRUST_THRESHOLD = 30;

// Zero-alloc reusable scratch coordinate for habitat probes inside the tick loop
const SCRATCH_TILE = { tx: 0, ty: 0 };

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function getAbundanceScale(state: SimState): number {
  switch (state.sandboxRules.wildlifeAbundance) {
    case 'quiet':
      return 0.55;
    case 'abundant':
      return 1.45;
    default:
      return 1.0;
  }
}

function scaleBudget(
  minBudget: number,
  maxBudget: number,
  mapWidth: number,
  abundanceScale: number,
): number {
  let base: number;
  if (mapWidth <= 64) {
    base = Math.max(minBudget, Math.round(maxBudget * 0.9));
  } else if (mapWidth >= 128) {
    base = Math.round(maxBudget * 1.55);
  } else if (mapWidth >= 96) {
    base = Math.round(maxBudget * 1.32);
  } else {
    // Default 80x80 (~90-102 active autonomous creatures across all 7 guilds, well inside 80..120)
    base = Math.max(minBudget, Math.round(maxBudget * 1.1));
  }
  return Math.max(1, Math.round(base * abundanceScale));
}

function raiseSpeciesTrust(
  state: SimState,
  bus: SimulationEventBus,
  kind: WildlifeId,
  delta: number,
  wx: number,
  wy: number,
): void {
  if (delta <= 0) return;
  const prev = state.wildlifeTrust[kind] ?? 0;
  const next = Math.min(100, prev + delta);
  if (next === prev) return;

  state.wildlifeTrust[kind] = next;
  state.uiRevision++;

  const crossedMilestone =
    (prev < 25 && next >= 25) ||
    (prev < 40 && next >= 40) ||
    (prev < 70 && next >= 70) ||
    (prev < 100 && next >= 100);
  if (crossedMilestone || delta >= 10) {
    bus.emit('wildlife:befriended', {
      wildlifeId: kind,
      trust: next,
      wx,
      wy,
    });
  }
}

function findNearestOfferingForKind(
  state: SimState,
  kind: WildlifeId,
  x: number,
  y: number,
  maxRadius: number,
): WildlifeOffering | null {
  if (state.wildlifeOfferings.length === 0) return null;
  let best: WildlifeOffering | null = null;
  let bestDistSq = maxRadius * maxRadius;

  for (let i = 0; i < state.wildlifeOfferings.length; i++) {
    const off = state.wildlifeOfferings[i];
    if (off.remainingCharges <= 0) continue;
    // All 3 offerings appeal to foxes; deer prefer pumpkin/apple; crows prefer berry/apple
    if (kind === 'autumn_deer' && off.resourceId === 'wisp_berry') continue;
    if (kind === 'island_crow' && off.resourceId === 'cinder_pumpkin') continue;

    const dx = off.tx + 0.5 - x;
    const dy = off.ty + 0.5 - y;
    const dSq = dx * dx + dy * dy;
    if (dSq <= bestDistSq) {
      bestDistSq = dSq;
      best = off;
    }
  }
  return best;
}

function findNearestWarmFireBuilding(
  state: SimState,
  x: number,
  y: number,
  maxRadius: number,
): BuildingEntity | null {
  let best: BuildingEntity | null = null;
  let bestDistSq = maxRadius * maxRadius;

  for (const b of state.buildings.values()) {
    if (b.ruined || b.layer !== 0 || b.constructionProgress < 1) continue;
    if (b.defId !== 'hearth_bonfire' && b.defId !== 'cabin_hearth') continue;
    const bx = b.tx + b.width * 0.5;
    const by = b.ty + b.height * 0.5;
    const dx = bx - x;
    const dy = by - y;
    const dSq = dx * dx + dy * dy;
    // Prefer Hearth Bonfire slightly over Cabin Hearth so foxes naturally gather at bonfires
    const weightedDistSq = b.defId === 'hearth_bonfire' ? dSq * 0.65 : dSq;
    if (dSq <= maxRadius * maxRadius && weightedDistSq < bestDistSq) {
      bestDistSq = weightedDistSq;
      best = b;
    }
  }
  return best;
}

function findNearestBirdhouse(
  state: SimState,
  x: number,
  y: number,
  maxRadius: number,
): BuildingEntity | null {
  let best: BuildingEntity | null = null;
  let bestDistSq = maxRadius * maxRadius;

  for (const b of state.buildings.values()) {
    if (b.ruined || b.layer !== 0 || b.constructionProgress < 1) continue;
    if (b.defId !== 'autumn_birdhouse') continue;
    const bx = b.tx + 0.5;
    const by = b.ty + 0.5;
    const dx = bx - x;
    const dy = by - y;
    const dSq = dx * dx + dy * dy;
    if (dSq <= bestDistSq) {
      bestDistSq = dSq;
      best = b;
    }
  }
  return best;
}

/**
 * Deterministic Tick-0 autonomous ecology population across all 7 creature guilds
 * (Autumn Deer, Island Crow, Twilight Owl, Shore Crab, Stream Fish, Cavern Bat, and Rev 5.0 Wild Fox)
 * using `state.rngEcology`.
 */
export function spawnInitialWildlife(state: SimState, content: ContentRegistries): void {
  const rng = state.rngEcology;
  const grid = state.world.grid;
  const cavern = state.world.cavern;
  const width = grid.width;
  const height = grid.height;
  const cx = state.world.cabinAnchor.tx + 1.5;
  const cy = state.world.cabinAnchor.ty + 1.5;
  const abundanceScale = getAbundanceScale(state);

  const deerTiles: number[] = [];
  const foxTiles: number[] = [];
  const crowTiles: number[] = [];
  const owlTiles: number[] = [];
  const crabTiles: number[] = [];
  const fishTiles: number[] = [];
  const fallbackLandTiles: number[] = [];
  const fallbackWaterTiles: number[] = [];

  for (let ty = 2; ty < height - 2; ty++) {
    const rowOff = ty * width;
    for (let tx = 2; tx < width - 2; tx++) {
      const idx = rowOff + tx;
      const terrain = grid.terrainId[idx];
      const biomeId = BIOME_INDEX_TO_ID[grid.biomeIndex[idx]];
      const distFromCabin = Math.hypot(tx + 0.5 - cx, ty + 0.5 - cy);

      if (
        terrain === TerrainId.FRESHWATER_STREAM ||
        terrain === TerrainId.FRESHWATER_POND ||
        grid.waterDepth[idx] > 0.08
      ) {
        fishTiles.push(idx);
        continue;
      }

      if (terrain === TerrainId.SHALLOW_WATER) {
        fallbackWaterTiles.push(idx);
        continue;
      }

      if (terrain < TerrainId.SHOALS_BEACH || grid.moveCost[idx] >= MOVE_COST_IMPASSABLE) {
        continue;
      }
      if (grid.buildingAt[idx] !== 0 || grid.obstacleAt[idx] !== 0 || grid.shrineAt[idx] !== 0) {
        continue;
      }

      if (distFromCabin >= 5.5) {
        fallbackLandTiles.push(idx);
      }

      if (
        distFromCabin >= 7.0 &&
        (biomeId === 'whispering_pine_woods' ||
          biomeId === 'cinder_orchard' ||
          biomeId === 'pumpkin_patch_hollow')
      ) {
        deerTiles.push(idx);
      }

      if (
        distFromCabin >= 6.0 &&
        (biomeId === 'whispering_pine_woods' ||
          biomeId === 'cinder_orchard' ||
          biomeId === 'pumpkin_patch_hollow')
      ) {
        foxTiles.push(idx);
      }

      if (
        biomeId === 'pumpkin_patch_hollow' ||
        biomeId === 'moonlit_graveyard' ||
        biomeId === 'obsidian_crags'
      ) {
        crowTiles.push(idx);
      }

      if (
        biomeId === 'moonlit_graveyard' ||
        biomeId === 'whispering_pine_woods' ||
        biomeId === 'misty_saltmarsh'
      ) {
        owlTiles.push(idx);
      }

      if (biomeId === 'haunted_shoals' || (grid.coastalDist[idx] >= 1 && grid.coastalDist[idx] <= 2)) {
        crabTiles.push(idx);
      }
    }
  }

  const batRoostTiles: number[] = [];
  const cavernWalkableTiles: number[] = [];
  for (let ty = 1; ty < cavern.height - 1; ty++) {
    const rowOff = ty * cavern.width;
    for (let tx = 1; tx < cavern.width - 1; tx++) {
      const idx = rowOff + tx;
      if (cavern.solid[idx] !== 0) continue;
      cavernWalkableTiles.push(idx);
      const cBiome = CAVERN_BIOME_INDEX_TO_ID[cavern.biomeIndex[idx]];
      if (cBiome === 'bat_roost') {
        batRoostTiles.push(idx);
      }
    }
  }

  const addCreature = (
    kind: WildlifeId,
    herdId: number,
    layer: WorldLayer,
    x: number,
    y: number,
    z: number,
    initialState: WildlifeEntity['state'],
    homeX: number,
    homeY: number,
  ): void => {
    const id = state.nextEntityId++;
    state.wildlife.set(id, {
      id,
      kind,
      herdId,
      layer,
      x,
      y,
      z,
      prevX: x,
      prevY: y,
      prevZ: z,
      vx: 0,
      vy: 0,
      state: initialState,
      stateTimer: rng.range(1.5, 6.0),
      homeX,
      homeY,
      tameLevel: 0,
      curledByFire: false,
      targetOfferingId: null,
    });
  };

  let nextHerdId = 1;

  // 1. Autumn Deer Herds (2-4 herds)
  {
    const def = content.wildlife.get('autumn_deer');
    const budget = scaleBudget(def.budgetMin, def.budgetMax, width, abundanceScale);
    const pool = deerTiles.length > 0 ? deerTiles : fallbackLandTiles;
    if (pool.length > 0) {
      let spawned = 0;
      const herdCount = Math.max(2, Math.min(4, Math.round(budget / 4)));
      for (let h = 0; h < herdCount && spawned < budget; h++) {
        const herdId = nextHerdId++;
        const anchorIdx = rng.pick(pool);
        const ax = (anchorIdx % width) + 0.5;
        const ay = Math.floor(anchorIdx / width) + 0.5;
        const size = Math.min(budget - spawned, rng.int(def.herdSizeMin, def.herdSizeMax));
        for (let k = 0; k < size; k++) {
          const ox = clamp(ax + rng.range(-2.2, 2.2), 2, width - 3);
          const oy = clamp(ay + rng.range(-2.2, 2.2), 2, height - 3);
          addCreature('autumn_deer', herdId, 0, ox, oy, 0, 'graze', ax, ay);
          spawned++;
        }
      }
    }
  }

  // 2. Island Crows
  {
    const def = content.wildlife.get('island_crow');
    const budget = scaleBudget(def.budgetMin, def.budgetMax, width, abundanceScale);
    const pool = crowTiles.length > 0 ? crowTiles : fallbackLandTiles;
    if (pool.length > 0) {
      let spawned = 0;
      while (spawned < budget) {
        const herdId = nextHerdId++;
        const anchorIdx = rng.pick(pool);
        const ax = (anchorIdx % width) + 0.5;
        const ay = Math.floor(anchorIdx / width) + 0.5;
        const flockSize = Math.min(budget - spawned, rng.int(def.herdSizeMin, def.herdSizeMax));
        for (let k = 0; k < flockSize; k++) {
          const soaring = k % 2 === 0;
          addCreature(
            'island_crow',
            herdId,
            0,
            clamp(ax + rng.range(-2.5, 2.5), 2, width - 3),
            clamp(ay + rng.range(-2.5, 2.5), 2, height - 3),
            soaring ? def.flightAltitude : 1.8,
            soaring ? 'soar' : 'perch',
            ax,
            ay,
          );
          spawned++;
        }
      }
    }
  }

  // 3. Twilight Owls (roosting quietly by day, gliding over mist at Dusk/Night)
  {
    const def = content.wildlife.get('twilight_owl');
    const budget = scaleBudget(def.budgetMin, def.budgetMax, width, abundanceScale);
    const pool = owlTiles.length > 0 ? owlTiles : fallbackLandTiles;
    if (pool.length > 0) {
      const isNightWindow = state.clockHour >= 17.5 || state.clockHour < 6.5;
      for (let i = 0; i < budget; i++) {
        const anchorIdx = rng.pick(pool);
        const ax = (anchorIdx % width) + 0.5;
        const ay = Math.floor(anchorIdx / width) + 0.5;
        addCreature(
          'twilight_owl',
          nextHerdId++,
          0,
          ax,
          ay,
          isNightWindow ? def.flightAltitude : 2.1,
          isNightWindow ? 'soar' : 'perch',
          ax,
          ay,
        );
      }
    }
  }

  // 4. Tidal Shore Crabs
  {
    const def = content.wildlife.get('shore_crab');
    const budget = scaleBudget(def.budgetMin, def.budgetMax, width, abundanceScale);
    const pool = crabTiles.length > 0 ? crabTiles : fallbackLandTiles;
    if (pool.length > 0) {
      const lowTide = state.weather.tideHeight < 0;
      for (let i = 0; i < budget; i++) {
        const anchorIdx = rng.pick(pool);
        const ax = (anchorIdx % width) + 0.5;
        const ay = Math.floor(anchorIdx / width) + 0.5;
        addCreature(
          'shore_crab',
          nextHerdId++,
          0,
          ax,
          ay,
          0,
          lowTide ? 'roam' : 'burrow',
          ax,
          ay,
        );
      }
    }
  }

  // 5. Leaping Stream Fish
  {
    const def = content.wildlife.get('stream_fish');
    const budget = scaleBudget(def.budgetMin, def.budgetMax, width, abundanceScale);
    const pool = fishTiles.length > 0 ? fishTiles : fallbackWaterTiles;
    if (pool.length > 0) {
      for (let i = 0; i < budget; i++) {
        const anchorIdx = rng.pick(pool);
        const ax = (anchorIdx % width) + 0.5;
        const ay = Math.floor(anchorIdx / width) + 0.5;
        addCreature('stream_fish', nextHerdId++, 0, ax, ay, 0, 'roam', ax, ay);
      }
    }
  }

  // 6. Dusk Cavern Bats (nativeLayer: 1 inside bat_roost caverns; emerge via CavePortals at Dusk)
  {
    const def = content.wildlife.get('cavern_bat');
    const budget = scaleBudget(def.budgetMin, def.budgetMax, width, abundanceScale);
    const cavernPool =
      batRoostTiles.length > 0 ? batRoostTiles : cavernWalkableTiles;
    const portals = state.world.portals;

    if (cavernPool.length > 0) {
      let spawned = 0;
      while (spawned < budget) {
        const herdId = nextHerdId++;
        const anchorIdx = rng.pick(cavernPool);
        const ax = (anchorIdx % cavern.width) + 0.5;
        const ay = Math.floor(anchorIdx / cavern.width) + 0.5;
        const cluster = Math.min(budget - spawned, rng.int(def.herdSizeMin, def.herdSizeMax));
        for (let k = 0; k < cluster; k++) {
          addCreature(
            'cavern_bat',
            herdId,
            1,
            clamp(ax + rng.range(-1.5, 1.5), 1, cavern.width - 2),
            clamp(ay + rng.range(-1.5, 1.5), 1, cavern.height - 2),
            2.6,
            'perch',
            ax,
            ay,
          );
          spawned++;
        }
      }
    } else if (portals.length > 0) {
      for (let i = 0; i < budget; i++) {
        const portal = portals[i % portals.length];
        addCreature(
          'cavern_bat',
          nextHerdId++,
          1,
          portal.cavernTx + 0.5,
          portal.cavernTy + 0.5,
          2.6,
          'perch',
          portal.cavernTx + 0.5,
          portal.cavernTy + 0.5,
        );
      }
    }
  }

  // 7. Rev 5.0 7th Guild: Autumn Red Foxes (curious woodland foxes drawn by aroma & bonfire heat!)
  {
    const def = content.wildlife.get('wild_fox');
    const budget = scaleBudget(def.budgetMin, def.budgetMax, width, abundanceScale);
    const pool = foxTiles.length > 0 ? foxTiles : fallbackLandTiles;
    if (pool.length > 0) {
      let spawned = 0;
      while (spawned < budget) {
        const herdId = nextHerdId++;
        const anchorIdx = rng.pick(pool);
        const ax = (anchorIdx % width) + 0.5;
        const ay = Math.floor(anchorIdx / width) + 0.5;
        const packSize = Math.min(budget - spawned, rng.int(def.herdSizeMin, def.herdSizeMax));
        for (let k = 0; k < packSize; k++) {
          addCreature(
            'wild_fox',
            herdId,
            0,
            clamp(ax + rng.range(-1.8, 1.8), 2, width - 3),
            clamp(ay + rng.range(-1.8, 1.8), 2, height - 3),
            0,
            'roam',
            ax,
            ay,
          );
          spawned++;
        }
      }
    }
  }
}

function findNearestPortalForBat(
  portals: readonly CavePortal[],
  x: number,
  y: number,
  layer: WorldLayer,
): CavePortal | null {
  if (portals.length === 0) return null;
  let best = portals[0];
  let bestDistSq = Infinity;
  for (let i = 0; i < portals.length; i++) {
    const p = portals[i];
    const px = layer === 1 ? p.cavernTx + 0.5 : p.surfaceExitTx + 0.5;
    const py = layer === 1 ? p.cavernTy + 0.5 : p.surfaceExitTy + 0.5;
    const dx = px - x;
    const dy = py - y;
    const dSq = dx * dx + dy * dy;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = p;
    }
  }
  return best;
}

function findNearbyWaterTile(
  state: SimState,
  cx: number,
  cy: number,
  maxRadius: number,
): boolean {
  const grid = state.world.grid;
  const ix = Math.floor(cx);
  const iy = Math.floor(cy);
  let bestTx = -1;
  let bestTy = -1;
  let bestDistSq = Infinity;

  const minY = Math.max(1, iy - maxRadius);
  const maxY = Math.min(grid.height - 2, iy + maxRadius);
  const minX = Math.max(1, ix - maxRadius);
  const maxX = Math.min(grid.width - 2, ix + maxRadius);

  for (let y = minY; y <= maxY; y += 2) {
    const rowOff = y * grid.width;
    for (let x = minX; x <= maxX; x += 2) {
      const idx = rowOff + x;
      const t = grid.terrainId[idx];
      if (
        t === TerrainId.FRESHWATER_STREAM ||
        t === TerrainId.FRESHWATER_POND ||
        grid.waterDepth[idx] > 0.05
      ) {
        const dx = x - ix;
        const dy = y - iy;
        const dSq = dx * dx + dy * dy;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestTx = x;
          bestTy = y;
        }
      }
    }
  }

  if (bestTx < 0) return false;
  SCRATCH_TILE.tx = bestTx;
  SCRATCH_TILE.ty = bestTy;
  return true;
}

function findNearbyPineTile(
  state: SimState,
  cx: number,
  cy: number,
  maxRadius: number,
): boolean {
  const grid = state.world.grid;
  const ix = Math.floor(cx);
  const iy = Math.floor(cy);
  let bestTx = -1;
  let bestTy = -1;
  let bestScore = -1;

  const minY = Math.max(1, iy - maxRadius);
  const maxY = Math.min(grid.height - 2, iy + maxRadius);
  const minX = Math.max(1, ix - maxRadius);
  const maxX = Math.min(grid.width - 2, ix + maxRadius);

  for (let y = minY; y <= maxY; y += 2) {
    const rowOff = y * grid.width;
    for (let x = minX; x <= maxX; x += 2) {
      const idx = rowOff + x;
      if (grid.moveCost[idx] >= MOVE_COST_IMPASSABLE || grid.waterDepth[idx] > 0.08) continue;
      const canopy = grid.canopyDensity[idx];
      const isPine = grid.biomeIndex[idx] === 1;
      const score = canopy + (isPine ? 80 : 0);
      if (score > bestScore) {
        bestScore = score;
        bestTx = x;
        bestTy = y;
      }
    }
  }

  if (bestTx < 0) return false;
  SCRATCH_TILE.tx = bestTx;
  SCRATCH_TILE.ty = bestTy;
  return true;
}

function stepDeerAi(
  w: WildlifeEntity,
  state: SimState,
  bus: SimulationEventBus,
  moveSpeed: number,
  aiDt: number,
): void {
  const rng = state.rngEcology;
  const isStorm = state.weather.current === 'thunderstorm';
  const isNight = state.clockHour >= 19.5 || state.clockHour < 5.5;
  const isDrinkHour =
    !isStorm &&
    ((state.clockHour >= 5.5 && state.clockHour <= 8.0) ||
      (state.clockHour >= 16.5 && state.clockHour <= 18.5));

  w.stateTimer = Math.max(0, w.stateTimer - aiDt);
  w.z = 0;

  if (isStorm || isNight) {
    if (w.state !== 'shelter') {
      if (findNearbyPineTile(state, w.x, w.y, 10)) {
        const dx = SCRATCH_TILE.tx + 0.5 - w.x;
        const dy = SCRATCH_TILE.ty + 0.5 - w.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 1.5) {
          w.vx = (dx / dist) * moveSpeed * 0.9;
          w.vy = (dy / dist) * moveSpeed * 0.9;
        } else {
          w.state = 'shelter';
          w.vx = 0;
          w.vy = 0;
        }
      } else {
        w.state = 'shelter';
        w.vx = 0;
        w.vy = 0;
      }
    } else {
      w.vx = 0;
      w.vy = 0;
    }
    return;
  }

  if (w.state === 'shelter') {
    w.state = 'graze';
    w.stateTimer = rng.range(2.0, 5.0);
  }

  // Ecological Taming: seek nearby pumpkin/apple food offerings
  const offering = findNearestOfferingForKind(state, 'autumn_deer', w.x, w.y, 14);
  if (offering) {
    const ox = offering.tx + 0.5;
    const oy = offering.ty + 0.5;
    const dx = ox - w.x;
    const dy = oy - w.y;
    const dist = Math.hypot(dx, dy);
    w.targetOfferingId = offering.id;
    w.state = 'forage_offering';
    if (dist <= 1.2) {
      offering.remainingCharges = Math.max(0, offering.remainingCharges - 1);
      w.tameLevel = Math.min(3, w.tameLevel + 1);
      w.vx = 0;
      w.vy = 0;
      w.stateTimer = 3.0;
      w.targetOfferingId = null;
      raiseSpeciesTrust(state, bus, 'autumn_deer', 14, w.x, w.y);
      return;
    }
    w.vx = (dx / dist) * moveSpeed * 0.95;
    w.vy = (dy / dist) * moveSpeed * 0.95;
    return;
  }
  w.targetOfferingId = null;

  // Befriended deer grazing in orchards/loam naturally enrich soil fertility (+0.15)!
  if (
    (w.tameLevel >= 1 || state.wildlifeTrust.autumn_deer >= DEER_FERTILIZE_TRUST_THRESHOLD) &&
    (w.state === 'graze' || w.state === 'forage_offering')
  ) {
    const tx = Math.floor(w.x);
    const ty = Math.floor(w.y);
    if (state.world.inBounds(tx, ty)) {
      const idx = ty * state.world.grid.width + tx;
      const t = state.world.grid.terrainId[idx];
      if (
        (t === TerrainId.ORCHARD_FLOOR || t === TerrainId.PUMPKIN_LOAM || t === TerrainId.PINE_MOSS) &&
        state.chemistry.fertility[idx] < 1.25
      ) {
        state.chemistry.fertility[idx] = Math.min(1.35, state.chemistry.fertility[idx] + 0.15);
        state.chemistry.chemistryVersion++;
      }
    }
  }

  if (isDrinkHour && w.state !== 'drink' && w.stateTimer <= 0) {
    if (findNearbyWaterTile(state, w.x, w.y, 14)) {
      const dx = SCRATCH_TILE.tx + 0.5 - w.x;
      const dy = SCRATCH_TILE.ty + 0.5 - w.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 1.8) {
        w.state = 'roam';
        w.vx = (dx / dist) * moveSpeed * 0.85;
        w.vy = (dy / dist) * moveSpeed * 0.85;
        w.stateTimer = 1.2;
        return;
      }
      w.state = 'drink';
      w.vx = 0;
      w.vy = 0;
      w.stateTimer = rng.range(3.5, 7.0);
      return;
    }
  }

  // Zero-alloc Boids-lite herd cohesion + gentle separation
  let cohX = 0;
  let cohY = 0;
  let sepX = 0;
  let sepY = 0;
  let herdNeighbors = 0;

  for (const other of state.wildlife.values()) {
    if (other.id === w.id || other.herdId !== w.herdId || other.kind !== 'autumn_deer') continue;
    const dx = other.x - w.x;
    const dy = other.y - w.y;
    const dSq = dx * dx + dy * dy;
    if (dSq < 64) {
      cohX += other.x;
      cohY += other.y;
      herdNeighbors++;
      if (dSq > 0.0001 && dSq < 2.25) {
        const inv = 1 / Math.sqrt(dSq);
        sepX -= dx * inv;
        sepY -= dy * inv;
      }
    }
  }

  if (w.stateTimer <= 0) {
    if (w.state === 'graze' || w.state === 'drink' || w.state === 'forage_offering') {
      w.state = 'roam';
      w.stateTimer = rng.range(2.5, 5.5);
      const ang = rng.range(0, Math.PI * 2);
      w.vx = Math.cos(ang) * moveSpeed * 0.65;
      w.vy = Math.sin(ang) * moveSpeed * 0.65;
    } else {
      w.state = 'graze';
      w.stateTimer = rng.range(3.0, 6.5);
      w.vx = 0;
      w.vy = 0;
    }
  }

  if (w.state === 'roam') {
    let steerX = w.vx;
    let steerY = w.vy;
    if (herdNeighbors > 0) {
      const avgX = cohX / herdNeighbors;
      const avgY = cohY / herdNeighbors;
      steerX += (avgX - w.x) * 0.14 + sepX * 0.45;
      steerY += (avgY - w.y) * 0.14 + sepY * 0.45;
    }
    const hdx = w.homeX - w.x;
    const hdy = w.homeY - w.y;
    if (hdx * hdx + hdy * hdy > 144) {
      steerX += hdx * 0.08;
      steerY += hdy * 0.08;
    }
    const speed = Math.hypot(steerX, steerY);
    if (speed > 0.001) {
      const clamped = Math.min(moveSpeed, speed);
      w.vx = (steerX / speed) * clamped;
      w.vy = (steerY / speed) * clamped;
    }
  }
}

function stepWildFoxAi(
  w: WildlifeEntity,
  state: SimState,
  bus: SimulationEventBus,
  moveSpeed: number,
  aiDt: number,
): void {
  const rng = state.rngEcology;
  const grid = state.world.grid;
  const chem = state.chemistry;
  const isStorm = state.weather.current === 'thunderstorm';
  const isFrostOrTwilight =
    state.weather.current === 'moonlit_frost' ||
    state.clockHour >= 16.5 ||
    state.clockHour < 7.0 ||
    state.activeEvent?.id === 'bonfire_music_night';
  const isTrusting = w.tameLevel >= 1 || state.wildlifeTrust.wild_fox >= FOX_BONFIRE_TRUST_THRESHOLD;

  w.stateTimer = Math.max(0, w.stateTimer - aiDt);
  w.z = 0;

  if (isStorm) {
    w.curledByFire = false;
    w.state = 'shelter';
    w.vx = 0;
    w.vy = 0;
    return;
  }

  // 1. Food offerings strongly attract wild foxes and rapidly build Fox Trust!
  const offering = findNearestOfferingForKind(state, 'wild_fox', w.x, w.y, 16);
  if (offering) {
    const ox = offering.tx + 0.5;
    const oy = offering.ty + 0.5;
    const dx = ox - w.x;
    const dy = oy - w.y;
    const dist = Math.hypot(dx, dy);
    w.curledByFire = false;
    w.targetOfferingId = offering.id;
    w.state = 'forage_offering';
    if (dist <= 1.25) {
      offering.remainingCharges = Math.max(0, offering.remainingCharges - 1);
      w.tameLevel = Math.min(3, w.tameLevel + 1);
      w.vx = 0;
      w.vy = 0;
      w.stateTimer = 2.6;
      w.targetOfferingId = null;
      raiseSpeciesTrust(state, bus, 'wild_fox', 16, w.x, w.y);
      return;
    }
    w.vx = (dx / dist) * moveSpeed;
    w.vy = (dy / dist) * moveSpeed;
    return;
  }
  w.targetOfferingId = null;

  // 2. Drawn by Bonfire/Cabin heat & aroma during Dusk/Night/Frost -> curls cozily beside the fire!
  const warmFire = findNearestWarmFireBuilding(state, w.x, w.y, isTrusting ? 24 : 14);
  if (warmFire && isFrostOrTwilight) {
    const fx = warmFire.tx + warmFire.width * 0.5;
    const fy = warmFire.ty + warmFire.height * 0.5;
    const dx = fx - w.x;
    const dy = fy - w.y;
    const dist = Math.hypot(dx, dy);
    const curlRadius = warmFire.defId === 'hearth_bonfire' ? 3.2 : 3.6;

    if (dist <= curlRadius && isTrusting) {
      w.state = 'curled';
      w.curledByFire = true;
      w.vx = 0;
      w.vy = 0;
      w.stateTimer = 4.0;
      return;
    }
    if (dist > curlRadius * 0.75) {
      w.curledByFire = false;
      w.state = 'roam';
      w.vx = (dx / dist) * moveSpeed * 0.88;
      w.vy = (dy / dist) * moveSpeed * 0.88;
      // Gently build trust whenever a curious fox lingers near a lit bonfire!
      if (dist <= 5.5 && warmFire.defId === 'hearth_bonfire' && rng.chance(0.12)) {
        raiseSpeciesTrust(state, bus, 'wild_fox', 3, w.x, w.y);
      }
      return;
    }
  }

  w.curledByFire = false;

  // 3. Follow downwind chemistry.aroma gradient toward Bakeries, Bonfires, or Offerings!
  const tx = clamp(Math.floor(w.x), 1, grid.width - 2);
  const ty = clamp(Math.floor(w.y), 1, grid.height - 2);
  const curAroma = chem.aroma[ty * grid.width + tx];
  if (curAroma >= 0.08) {
    let bestAroma = curAroma;
    let bestDx = 0;
    let bestDy = 0;
    for (let oy = -2; oy <= 2; oy += 2) {
      for (let ox = -2; ox <= 2; ox += 2) {
        if (ox === 0 && oy === 0) continue;
        const nx = clamp(tx + ox, 1, grid.width - 2);
        const ny = clamp(ty + oy, 1, grid.height - 2);
        const a = chem.aroma[ny * grid.width + nx];
        if (a > bestAroma + 0.02) {
          bestAroma = a;
          bestDx = ox;
          bestDy = oy;
        }
      }
    }
    if (bestDx !== 0 || bestDy !== 0) {
      const mag = Math.hypot(bestDx, bestDy);
      w.state = 'roam';
      w.vx = (bestDx / mag) * moveSpeed * 0.85;
      w.vy = (bestDy / mag) * moveSpeed * 0.85;
      w.stateTimer = 1.6;
      return;
    }
  }

  // 4. Natural woodland glade roaming & resting
  if (w.stateTimer <= 0) {
    if (w.state === 'curled' || w.state === 'graze' || w.state === 'forage_offering') {
      w.state = 'roam';
      w.stateTimer = rng.range(2.2, 5.0);
      const ang = rng.range(0, Math.PI * 2);
      const hdx = w.homeX - w.x;
      const hdy = w.homeY - w.y;
      const pull = Math.hypot(hdx, hdy) > 12 ? 0.35 : 0.04;
      const sx = Math.cos(ang) + hdx * pull;
      const sy = Math.sin(ang) + hdy * pull;
      const mag = Math.hypot(sx, sy) || 1;
      w.vx = (sx / mag) * moveSpeed * 0.72;
      w.vy = (sy / mag) * moveSpeed * 0.72;
    } else {
      w.state = 'graze';
      w.stateTimer = rng.range(2.0, 4.5);
      w.vx = 0;
      w.vy = 0;
    }
  }
}

function tryDropCrowTrinket(
  w: WildlifeEntity,
  state: SimState,
  bus: SimulationEventBus,
): void {
  if (state.wildlifeTrust.island_crow < CROW_TRINKET_TRUST_THRESHOLD) return;
  const rng = state.rngEcology;
  // Deterministic periodic gift drop (~every 20-35s per trusting flock)
  if (!rng.chance(0.035)) return;

  const birdhouse = findNearestBirdhouse(state, w.x, w.y, 18);
  const dropX = birdhouse ? birdhouse.tx + 0.5 : state.world.porchCoord.tx + 0.5;
  const dropY = birdhouse ? birdhouse.ty + 0.5 : state.world.porchCoord.ty + 0.5;

  const roll = rng.next();
  let resourceId: ResourceId = 'embers';
  let amount = 12;
  if (roll < 0.38) {
    resourceId = 'witchstone';
    amount = 1;
  } else if (roll < 0.75) {
    resourceId = 'embers';
    amount = 12;
  } else {
    resourceId = 'cinder_apple';
    amount = 2;
  }

  state.wallet[resourceId] += amount;
  state.uiRevision++;

  bus.emit('wildlife:trinketDropped', {
    wildlifeId: 'island_crow',
    wx: dropX,
    wy: dropY,
    resourceId,
    amount,
  });
  bus.emit('notice:feedback', {
    code: 'wildlife_trinket',
    severity: 'good',
    param: resourceId,
  });
}

function stepBirdAi(
  w: WildlifeEntity,
  state: SimState,
  bus: SimulationEventBus,
  moveSpeed: number,
  flightAltitude: number,
  isOwl: boolean,
  aiDt: number,
): void {
  const rng = state.rngEcology;
  const isStorm = state.weather.current === 'thunderstorm';
  const hour = state.clockHour;
  const active = isOwl ? hour >= 17.5 || hour < 6.5 : hour >= 6.5 && hour < 18.5;

  w.stateTimer = Math.max(0, w.stateTimer - aiDt);

  if (isStorm || !active) {
    const dx = w.homeX - w.x;
    const dy = w.homeY - w.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 1.8) {
      w.state = 'soar';
      w.vx = (dx / dist) * moveSpeed * 0.85;
      w.vy = (dy / dist) * moveSpeed * 0.85;
      w.z = flightAltitude * 0.8;
    } else {
      w.state = isStorm ? 'shelter' : 'perch';
      w.vx = 0;
      w.vy = 0;
      w.z = isOwl ? 2.1 : 1.7;
    }
    return;
  }

  // Island Crows interact with wildlife offerings & Autumn Birdhouses -> Trust + Shiny Trinkets!
  if (!isOwl) {
    const offering = findNearestOfferingForKind(state, 'island_crow', w.x, w.y, 16);
    if (offering) {
      const ox = offering.tx + 0.5;
      const oy = offering.ty + 0.5;
      const dx = ox - w.x;
      const dy = oy - w.y;
      const dist = Math.hypot(dx, dy);
      w.state = 'forage_offering';
      w.targetOfferingId = offering.id;
      if (dist <= 1.4) {
        offering.remainingCharges = Math.max(0, offering.remainingCharges - 1);
        w.tameLevel = Math.min(3, w.tameLevel + 1);
        w.z = 0.4;
        w.vx = 0;
        w.vy = 0;
        w.stateTimer = 2.0;
        w.targetOfferingId = null;
        raiseSpeciesTrust(state, bus, 'island_crow', 15, w.x, w.y);
        return;
      }
      w.vx = (dx / dist) * moveSpeed;
      w.vy = (dy / dist) * moveSpeed;
      w.z = Math.max(0.8, Math.min(flightAltitude, dist * 0.5));
      return;
    }
    w.targetOfferingId = null;

    const birdhouse = findNearestBirdhouse(state, w.x, w.y, 16);
    if (birdhouse) {
      if (rng.chance(0.05)) {
        raiseSpeciesTrust(state, bus, 'island_crow', 2, birdhouse.tx + 0.5, birdhouse.ty + 0.5);
      }
      if (w.state === 'perch' || rng.chance(0.1)) {
        tryDropCrowTrinket(w, state, bus);
      }
    } else if (state.wildlifeTrust.island_crow >= CROW_TRINKET_TRUST_THRESHOLD) {
      tryDropCrowTrinket(w, state, bus);
    }
  }

  if (w.stateTimer <= 0) {
    if (w.state === 'perch' || w.state === 'shelter' || w.state === 'forage_offering') {
      w.state = 'soar';
      w.stateTimer = rng.range(5.0, 11.0);
    } else if (!isOwl && rng.chance(0.32)) {
      w.state = 'perch';
      w.vx = 0;
      w.vy = 0;
      w.z = 1.8;
      w.stateTimer = rng.range(3.0, 7.0);
      return;
    } else {
      w.stateTimer = rng.range(4.0, 8.0);
    }
  }

  if (w.state === 'soar') {
    const orbitAng = (state.tick * 0.014 + w.id * 1.13) % (Math.PI * 2);
    const orbitRadius = isOwl ? 9.5 : 7.5;
    const targetX = w.homeX + Math.cos(orbitAng) * orbitRadius;
    const targetY = w.homeY + Math.sin(orbitAng) * orbitRadius;

    // Crows ride live wind gusts visibly; owls glide calmly over mist
    const windInfluence = isOwl ? 0.35 : 1.25;
    const dx = (targetX - w.x) * 0.45 + state.weather.windX * windInfluence * moveSpeed;
    const dy = (targetY - w.y) * 0.45 + state.weather.windZ * windInfluence * moveSpeed;
    const mag = Math.hypot(dx, dy);
    if (mag > 0.001) {
      w.vx = (dx / mag) * moveSpeed;
      w.vy = (dy / mag) * moveSpeed;
    }
    w.z = flightAltitude + Math.sin(state.tick * 0.03 + w.id) * 0.55;
  }
}

function stepShoreCrabAi(
  w: WildlifeEntity,
  state: SimState,
  moveSpeed: number,
  aiDt: number,
): void {
  const rng = state.rngEcology;
  const lowTide = state.weather.tideHeight < 0;
  const isStorm = state.weather.current === 'thunderstorm';

  w.z = 0;
  w.stateTimer = Math.max(0, w.stateTimer - aiDt);

  if (!lowTide || isStorm) {
    w.state = 'burrow';
    w.vx = 0;
    w.vy = 0;
    w.stateTimer = 1.5;
    return;
  }

  if (w.state === 'burrow') {
    w.state = 'emerge';
    w.stateTimer = 0.8;
    w.vx = 0;
    w.vy = 0;
    return;
  }

  if (w.state === 'emerge' || w.stateTimer <= 0) {
    w.state = 'roam';
    const ang = rng.range(0, Math.PI * 2);
    const hdx = w.homeX - w.x;
    const hdy = w.homeY - w.y;
    const pull = Math.hypot(hdx, hdy) > 5.0 ? 0.55 : 0.05;
    const vx = Math.cos(ang) + hdx * pull;
    const vy = Math.sin(ang) + hdy * pull;
    const mag = Math.hypot(vx, vy) || 1;
    w.vx = (vx / mag) * moveSpeed;
    w.vy = (vy / mag) * moveSpeed;
    w.stateTimer = rng.range(1.2, 3.2);
  }
}

function stepStreamFishAi(
  w: WildlifeEntity,
  state: SimState,
  moveSpeed: number,
  leapHeight: number,
  aiDt: number,
): void {
  const rng = state.rngEcology;
  const isDrizzle = state.weather.current === 'autumn_drizzle' || state.weather.rainIntensity >= 0.35;
  const isDawnDusk =
    (state.clockHour >= 5.5 && state.clockHour <= 8.5) ||
    (state.clockHour >= 17.0 && state.clockHour <= 19.5);
  const leapFreqMult = isDrizzle || isDawnDusk ? 2.0 : 1.0;

  w.stateTimer = Math.max(0, w.stateTimer - aiDt);

  // Fish stay calmly under frozen ice without leaping through solid crust
  const tx = clamp(Math.floor(w.x), 0, state.world.grid.width - 1);
  const ty = clamp(Math.floor(w.y), 0, state.world.grid.height - 1);
  const underIce = (state.chemistry.iceMask[ty * state.world.grid.width + tx] & TILE_FLAG_FROZEN_ICE) !== 0;

  if (w.state === 'leap') {
    if (underIce) {
      w.state = 'roam';
      w.z = 0;
      return;
    }
    const totalLeap = 0.9;
    const remaining = Math.max(0, w.stateTimer);
    const progress = clamp(1 - remaining / totalLeap, 0, 1);
    w.z = Math.sin(progress * Math.PI) * leapHeight;
    if (w.stateTimer <= 0) {
      w.state = 'roam';
      w.z = 0;
      w.stateTimer = rng.range(2.2, 5.2) / leapFreqMult;
    }
    return;
  }

  w.z = 0;
  if (w.stateTimer <= 0) {
    if (!underIce && rng.chance(Math.min(0.85, 0.36 * leapFreqMult))) {
      w.state = 'leap';
      w.stateTimer = 0.9;
      w.z = leapHeight * 0.35;
      const ang = rng.range(0, Math.PI * 2);
      w.vx = Math.cos(ang) * moveSpeed * 0.5;
      w.vy = Math.sin(ang) * moveSpeed * 0.5;
      return;
    }
    const hdx = w.homeX - w.x;
    const hdy = w.homeY - w.y;
    const ang = rng.range(0, Math.PI * 2);
    const vx = Math.cos(ang) * 0.5 + hdx * 0.35;
    const vy = Math.sin(ang) * 0.5 + hdy * 0.35;
    const mag = Math.hypot(vx, vy) || 1;
    w.vx = (vx / mag) * moveSpeed * 0.45;
    w.vy = (vy / mag) * moveSpeed * 0.45;
    w.stateTimer = rng.range(1.6, 3.6) / leapFreqMult;
  }
}

function stepCavernBatAi(
  w: WildlifeEntity,
  state: SimState,
  moveSpeed: number,
  flightAltitude: number,
  aiDt: number,
): void {
  const portals = state.world.portals;
  const isStorm = state.weather.current === 'thunderstorm';
  const hour = state.clockHour;
  const isTwilightOrNight = !isStorm && (hour >= 17.5 || hour < 5.75);

  w.stateTimer = Math.max(0, w.stateTimer - aiDt);

  if (isTwilightOrNight) {
    if (w.layer === 1) {
      const portal = findNearestPortalForBat(portals, w.x, w.y, 1);
      if (portal) {
        const px = portal.cavernTx + 0.5;
        const py = portal.cavernTy + 0.5;
        const dx = px - w.x;
        const dy = py - w.y;
        const dist = Math.hypot(dx, dy);
        w.state = 'emerge';
        if (dist <= 1.8) {
          w.layer = 0;
          w.x = portal.surfaceExitTx + 0.5;
          w.y = portal.surfaceExitTy + 0.5;
          w.prevX = w.x;
          w.prevY = w.y;
          w.z = 2.4;
          w.prevZ = 2.4;
          w.state = 'soar';
          w.vx = Math.cos(portal.facingAngle) * moveSpeed;
          w.vy = Math.sin(portal.facingAngle) * moveSpeed;
          w.stateTimer = 4.0;
          return;
        }
        w.vx = (dx / dist) * moveSpeed;
        w.vy = (dy / dist) * moveSpeed;
        w.z = 2.3;
        return;
      }
    } else {
      const portal = findNearestPortalForBat(portals, w.x, w.y, 0);
      const anchorX = portal ? portal.surfaceExitTx + 0.5 : w.homeX;
      const anchorY = portal ? portal.surfaceExitTy + 0.5 : w.homeY;
      const ang = (state.tick * 0.045 + w.id * 0.85) % (Math.PI * 2);
      const rad = 4.5 + (w.id % 5) * 1.4;
      const tx = anchorX + Math.cos(ang) * rad;
      const ty = anchorY + Math.sin(ang) * rad;
      const dx = tx - w.x;
      const dy = ty - w.y;
      const dist = Math.hypot(dx, dy) || 1;
      w.state = 'soar';
      w.vx = (dx / dist) * moveSpeed;
      w.vy = (dy / dist) * moveSpeed;
      w.z = flightAltitude + Math.sin(state.tick * 0.08 + w.id) * 0.65;
      return;
    }
  } else {
    if (w.layer === 0) {
      const portal = findNearestPortalForBat(portals, w.x, w.y, 0);
      if (portal) {
        const px = portal.surfaceExitTx + 0.5;
        const py = portal.surfaceExitTy + 0.5;
        const dx = px - w.x;
        const dy = py - w.y;
        const dist = Math.hypot(dx, dy);
        w.state = 'shelter';
        if (dist <= 1.8) {
          w.layer = 1;
          w.x = portal.cavernTx + 0.5;
          w.y = portal.cavernTy + 0.5;
          w.prevX = w.x;
          w.prevY = w.y;
          w.z = 2.6;
          w.prevZ = 2.6;
          w.state = 'perch';
          w.vx = 0;
          w.vy = 0;
          return;
        }
        w.vx = (dx / dist) * moveSpeed;
        w.vy = (dy / dist) * moveSpeed;
        w.z = 2.4;
        return;
      }
      w.layer = 1;
      w.x = w.homeX;
      w.y = w.homeY;
      w.prevX = w.x;
      w.prevY = w.y;
      w.state = 'perch';
      w.vx = 0;
      w.vy = 0;
      return;
    }

    const dx = w.homeX - w.x;
    const dy = w.homeY - w.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 2.0) {
      w.state = 'roam';
      w.vx = (dx / dist) * moveSpeed * 0.65;
      w.vy = (dy / dist) * moveSpeed * 0.65;
      w.z = 2.6;
    } else {
      w.state = 'perch';
      w.vx = 0;
      w.vy = 0;
      w.z = 2.6;
    }
  }
}

/**
 * Deterministic staggered 10 Hz Wildlife AI + smooth 60 Hz position integration
 * across all 7 living guilds (including Rev 5.0 `wild_fox` & ecological taming).
 * Zero heap allocations inside the tick loop.
 */
export function stepWildlife10Hz(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  dtWildlife: number,
  staggerSlot: number,
): void {
  if (state.paused || state.phase === 'dawn_summary' || dtWildlife <= 0) return;

  // Prune depleted or expired wildlife offerings in-place (zero GC)
  if (state.wildlifeOfferings.length > 0) {
    let write = 0;
    for (let i = 0; i < state.wildlifeOfferings.length; i++) {
      const off = state.wildlifeOfferings[i];
      if (off.remainingCharges > 0 && state.tick - off.spawnedTick <= OFFERING_MAX_AGE_TICKS) {
        state.wildlifeOfferings[write++] = off;
      }
    }
    state.wildlifeOfferings.length = write;
  }

  const grid = state.world.grid;
  const cavern = state.world.cavern;
  const chem = state.chemistry;
  const maxX = grid.width - 1.5;
  const maxY = grid.height - 1.5;
  const aiDt = staggerSlot < 0 ? dtWildlife : dtWildlife * WILDLIFE_STAGGER_SLOTS;
  const normalizedSlot = staggerSlot < 0 ? -1 : staggerSlot % WILDLIFE_STAGGER_SLOTS;

  for (const w of state.wildlife.values()) {
    w.prevX = w.x;
    w.prevY = w.y;
    w.prevZ = w.z;

    const def = content.wildlife.get(w.kind);

    if (normalizedSlot < 0 || w.id % WILDLIFE_STAGGER_SLOTS === normalizedSlot) {
      switch (w.kind) {
        case 'autumn_deer':
          stepDeerAi(w, state, bus, def.moveSpeed, aiDt);
          break;
        case 'wild_fox':
          stepWildFoxAi(w, state, bus, def.moveSpeed, aiDt);
          break;
        case 'island_crow':
          stepBirdAi(w, state, bus, def.moveSpeed, def.flightAltitude, false, aiDt);
          break;
        case 'twilight_owl':
          stepBirdAi(w, state, bus, def.moveSpeed, def.flightAltitude, true, aiDt);
          break;
        case 'shore_crab':
          stepShoreCrabAi(w, state, def.moveSpeed, aiDt);
          break;
        case 'stream_fish':
          stepStreamFishAi(w, state, def.moveSpeed, def.flightAltitude, aiDt);
          break;
        case 'cavern_bat':
          stepCavernBatAi(w, state, def.moveSpeed, def.flightAltitude, aiDt);
          break;
      }
    } else if (w.kind === 'stream_fish' && w.state === 'leap') {
      w.stateTimer = Math.max(0, w.stateTimer - dtWildlife);
      const progress = clamp(1 - w.stateTimer / 0.9, 0, 1);
      w.z = Math.sin(progress * Math.PI) * def.flightAltitude;
    }

    if (w.vx !== 0 || w.vy !== 0) {
      const nextX = clamp(w.x + w.vx * dtWildlife, 1.2, maxX);
      const nextY = clamp(w.y + w.vy * dtWildlife, 1.2, maxY);
      const ntx = Math.floor(nextX);
      const nty = Math.floor(nextY);
      const nIdx = nty * grid.width + ntx;

      if (w.kind === 'autumn_deer' || w.kind === 'wild_fox' || w.kind === 'shore_crab') {
        const isFrozenIce = (chem.iceMask[nIdx] & TILE_FLAG_FROZEN_ICE) !== 0;
        const walkable =
          (isFrozenIce ||
            (grid.terrainId[nIdx] >= TerrainId.SHOALS_BEACH &&
              grid.waterDepth[nIdx] <= 0.15)) &&
          grid.moveCost[nIdx] < MOVE_COST_IMPASSABLE &&
          grid.buildingAt[nIdx] === 0;
        if (walkable) {
          w.x = nextX;
          w.y = nextY;
        } else {
          w.vx = -w.vx * 0.6;
          w.vy = -w.vy * 0.6;
        }
      } else if (w.kind === 'stream_fish') {
        const isWater =
          grid.terrainId[nIdx] === TerrainId.FRESHWATER_STREAM ||
          grid.terrainId[nIdx] === TerrainId.FRESHWATER_POND ||
          grid.terrainId[nIdx] === TerrainId.SHALLOW_WATER ||
          grid.waterDepth[nIdx] > 0.05;
        if (isWater) {
          w.x = nextX;
          w.y = nextY;
        } else {
          w.vx = (w.homeX - w.x) * 0.5;
          w.vy = (w.homeY - w.y) * 0.5;
        }
      } else if (w.kind === 'cavern_bat' && w.layer === 1) {
        if (cavern.solid[nIdx] === 0) {
          w.x = nextX;
          w.y = nextY;
        } else {
          w.x = nextX;
          w.y = nextY;
        }
      } else {
        w.x = nextX;
        w.y = nextY;
      }
    }
  }
}

/**
 * Gently startles wildlife near `(wx, wy)` on `layer` without harming any creature.
 * Befriended foxes (`tameLevel >= 2` or `trust >= 60`) stay calm instead of bolting!
 */
export function spookWildlifeNear(
  state: SimState,
  bus: SimulationEventBus,
  wx: number,
  wy: number,
  radius: number,
  layer: WorldLayer,
): void {
  if (radius <= 0) return;
  const rSq = radius * radius;
  let emittedKindsMask = 0;

  for (const w of state.wildlife.values()) {
    if (w.layer !== layer) continue;
    const dx = w.x - wx;
    const dy = w.y - wy;
    const dSq = dx * dx + dy * dy;
    if (dSq > rSq) continue;

    if (
      w.kind === 'wild_fox' &&
      (w.tameLevel >= 2 || state.wildlifeTrust.wild_fox >= 60)
    ) {
      continue;
    }

    const dist = Math.sqrt(dSq);
    const dirX = dist > 0.01 ? dx / dist : 1;
    const dirY = dist > 0.01 ? dy / dist : 0;

    if (w.kind === 'shore_crab') {
      w.state = 'burrow';
      w.vx = 0;
      w.vy = 0;
      w.stateTimer = 4.0;
    } else if (w.kind === 'island_crow' || w.kind === 'twilight_owl' || w.kind === 'cavern_bat') {
      w.state = 'soar';
      w.vx = dirX * 3.4;
      w.vy = dirY * 3.4;
      w.z = Math.max(w.z, 3.6);
      w.stateTimer = 4.5;
    } else if (w.kind === 'autumn_deer' || w.kind === 'wild_fox') {
      w.state = 'roam';
      w.curledByFire = false;
      w.vx = dirX * 2.2;
      w.vy = dirY * 2.2;
      w.stateTimer = 4.0;
    } else {
      continue;
    }

    const kindBit =
      w.kind === 'autumn_deer'
        ? 1
        : w.kind === 'island_crow'
          ? 2
          : w.kind === 'twilight_owl'
            ? 4
            : w.kind === 'shore_crab'
              ? 8
              : w.kind === 'wild_fox'
                ? 32
                : 16;

    if ((emittedKindsMask & kindBit) === 0) {
      emittedKindsMask |= kindBit;
      bus.emit('wildlife:spooked', {
        wildlifeId: w.kind,
        wx: w.x,
        wz: w.y,
      });
    }
  }
}
