import type { ContentRegistries } from '../../content/registry.ts';
import type { SimulationEventBus } from '../../core/events.ts';
import {
  AGENT_FLAG_ENEMY,
  AGENT_FLAG_VILLAGER,
  type SpatialHashGrid,
} from '../../core/spatialHash.ts';
import type { CommandResult, CropId, PetId, ResourceId } from '../../core/types.ts';
import type { EnemyEntity, PetEntity, SimState } from '../types.ts';
import { douseFire } from './chemistrySystem.ts';
import { getPetScaledValue, getPetStars } from './economySystem.ts';
import { isNearFreshwater, waterCropTile } from './farmingSystem.ts';
import { getPoeScoutBonus, SHRINE_DISCOVERY_BASE_RADIUS } from './fogSystem.ts';
import { markOnboardingFlag } from './onboardingSystem.ts';
import { advanceCozyFavor } from './relationshipSystem.ts';

const PET_QUERY_BUF = new Int32Array(32);

const COMMON_SEEDS: readonly CropId[] = ['cinder_pumpkin', 'wisp_berry', 'bone_turnip'];
const RARE_SEEDS: readonly CropId[] = [
  'moonbloom',
  'cinder_apple',
  'salt_lavender',
  'frostleaf_mint',
];

export function getTotalPetNookCapacity(
  state: SimState,
  content: ContentRegistries,
): number {
  let cap = 0;
  for (const b of state.buildings.values()) {
    if (b.ruined || b.defId !== 'pet_nook') continue;
    const def = content.buildings.get(b.defId);
    cap += def.petCareCap + (b.level > 1 ? 3 : 0);
  }
  return cap;
}

export function petCompanion(
  state: SimState,
  _content: ContentRegistries,
  bus: SimulationEventBus,
  petId: PetId,
): CommandResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  const pet = state.pets.get(petId);
  if (!pet || !pet.adopted) {
    return { ok: false, reason: 'not_found' };
  }

  const firstToday = !pet.pettedToday;
  if (firstToday) {
    pet.pettedToday = true;
    pet.affection = Math.min(500, pet.affection + 25);
    state.cozinessDirty = true;
  }

  pet.behaviorState = 'follow';
  pet.behaviorTimer = 4.0;
  state.uiRevision++;

  if (petId === 'bramble_cat') {
    markOnboardingFlag(state, bus, 'pettedBramble');
  }
  advanceCozyFavor(state, 'pet_companion', petId, 1);

  bus.emit('pet:petted', {
    petId,
    firstToday,
    stars: getPetStars(pet),
    wx: pet.x,
    wy: pet.y,
  });
  return { ok: true, reason: 'ok', entityId: pet.id };
}

export function treatCompanion(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  petId: PetId,
  resourceId: ResourceId,
): CommandResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  const pet = state.pets.get(petId);
  const def = content.pets.tryGet(petId);
  if (!pet || !pet.adopted || !def) {
    return { ok: false, reason: 'not_found' };
  }
  if (pet.treatedToday) {
    return { ok: false, reason: 'already_done_today' };
  }
  if (state.wallet[resourceId] < 1) {
    return { ok: false, reason: 'insufficient_resources' };
  }

  state.wallet[resourceId] -= 1;
  pet.treatedToday = true;
  const favorite = def.favoriteTreat === resourceId;
  pet.affection = Math.min(500, pet.affection + (favorite ? 55 : 25));
  if (favorite) {
    state.buffs.petZoomies = true;
  }
  pet.behaviorState = 'follow';
  pet.behaviorTimer = 5.0;

  state.cozinessDirty = true;
  state.uiRevision++;

  bus.emit('pet:petted', {
    petId,
    firstToday: true,
    stars: getPetStars(pet),
    wx: pet.x,
    wy: pet.y,
  });
  return { ok: true, reason: 'ok', entityId: pet.id };
}

export function adoptPet(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  petId: PetId,
): CommandResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  const pet = state.pets.get(petId);
  const def = content.pets.tryGet(petId);
  if (!pet || !def) {
    return { ok: false, reason: 'not_found' };
  }
  if (pet.adopted) {
    return { ok: false, reason: 'already_done_today' };
  }

  // Verify unlock condition
  if (def.unlockShrineId !== null) {
    const sh = state.shrines.get(def.unlockShrineId);
    if (!sh || !sh.cleansed) {
      return { ok: false, reason: 'shrine_locked' };
    }
  } else if (!def.starter && petId === 'poe_raven') {
    let hasSpire = false;
    for (const b of state.buildings.values()) {
      if (!b.ruined && b.defId === 'lantern_spire') {
        hasSpire = true;
        break;
      }
    }
    if (!hasSpire) {
      return { ok: false, reason: 'tier_locked' };
    }
  }

  pet.adopted = true;
  pet.layer = 0;
  pet.affection = Math.max(100, pet.affection);
  pet.homeX = state.world.porchCoord.tx + 0.65;
  pet.homeY = state.world.porchCoord.ty + 0.35;
  pet.x = pet.homeX;
  pet.y = pet.homeY;
  pet.prevX = pet.x;
  pet.prevY = pet.y;
  pet.behaviorState = 'roam';
  pet.behaviorTimer = 3.0;

  state.cozinessDirty = true;
  state.uiRevision++;

  bus.emit('pet:adopted', {
    petId,
    wx: pet.x,
    wy: pet.y,
  });
  return { ok: true, reason: 'ok', entityId: pet.id };
}

function findNearestEnemy(
  state: SimState,
  spatialHash: SpatialHashGrid,
  x: number,
  y: number,
  radius: number,
): EnemyEntity | null {
  let best: EnemyEntity | null = null;
  let bestDistSq = radius * radius;

  if (spatialHash.count > 0) {
    const n = spatialHash.queryRadius(x, y, radius, AGENT_FLAG_ENEMY, PET_QUERY_BUF, 0);
    for (let i = 0; i < n; i++) {
      const e = state.enemies.get(PET_QUERY_BUF[i]);
      if (!e || e.hp <= 0) continue;
      const dSq = (e.x - x) * (e.x - x) + (e.y - y) * (e.y - y);
      if (dSq <= bestDistSq) {
        bestDistSq = dSq;
        best = e;
      }
    }
    return best;
  }

  for (const e of state.enemies.values()) {
    if (e.hp <= 0) continue;
    const dSq = (e.x - x) * (e.x - x) + (e.y - y) * (e.y - y);
    if (dSq <= bestDistSq) {
      bestDistSq = dSq;
      best = e;
    }
  }
  return best;
}

function discoverPortalsWithin(
  state: SimState,
  bus: SimulationEventBus,
  scoutRadius: number,
): number {
  let newlyDiscovered = 0;
  for (let i = 0; i < state.world.portals.length; i++) {
    const portal = state.world.portals[i];
    if (portal.discovered) continue;
    if (
      state.world.isWithinSafeHavenChain(portal.surfaceExitTx, portal.surfaceExitTy, scoutRadius)
    ) {
      portal.discovered = true;
      state.discoveredPortalsCount++;
      state.lightsDirty = true;
      state.uiRevision++;
      newlyDiscovered++;
      bus.emit('cavern:portalDiscovered', {
        portalId: portal.id,
        surfaceTx: portal.surfaceTx,
        surfaceTy: portal.surfaceTy,
        cavernBiome: portal.cavernBiome,
      });
    }
  }
  return newlyDiscovered;
}

function stepPetRealtimePerk(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  spatialHash: SpatialHashGrid,
  pet: PetEntity,
  nookRadiusMult: number,
  dt: number,
): void {
  const weather = state.weather.current;

  // Bramble curls warmly near Cabin porch in Thunderstorms & Frost, adding gentle hearth warmth
  if (
    pet.petId === 'bramble_cat' &&
    (weather === 'thunderstorm' || weather === 'moonlit_frost') &&
    state.cabinWarmth < 75
  ) {
    state.cabinWarmth = Math.min(75, state.cabinWarmth + 0.08 * dt);
  }

  if (pet.perkCooldown > 0) return;

  switch (pet.petId) {
    case 'wisp_pup': {
      // Spectral Bark: slows nearby fog-beasts (20%-35%), reveals stealth & emits directional alerts
      const barkRadius = 5.0 * nookRadiusMult;
      if (state.enemies.size > 0) {
        const slowFactor = getPetScaledValue(state, content, 'wisp_pup') / 100;
        let alertTarget: EnemyEntity | null = null;
        let bestDistSq = Infinity;

        if (spatialHash.count > 0) {
          const n = spatialHash.queryRadius(pet.x, pet.y, barkRadius, AGENT_FLAG_ENEMY, PET_QUERY_BUF, 0);
          for (let i = 0; i < n; i++) {
            const e = state.enemies.get(PET_QUERY_BUF[i]);
            if (!e || e.hp <= 0) continue;
            e.slowFactor = Math.max(e.slowFactor, slowFactor);
            e.slowTimer = Math.max(e.slowTimer, 2.5);
            if (e.stealthed) e.stealthed = false;
            const dSq = (e.x - pet.x) * (e.x - pet.x) + (e.y - pet.y) * (e.y - pet.y);
            if (dSq < bestDistSq) {
              bestDistSq = dSq;
              alertTarget = e;
            }
          }
        }
        if (!alertTarget) {
          for (const e of state.enemies.values()) {
            if (e.hp <= 0) continue;
            const dSq = (e.x - pet.x) * (e.x - pet.x) + (e.y - pet.y) * (e.y - pet.y);
            if (dSq <= barkRadius * barkRadius) {
              e.slowFactor = Math.max(e.slowFactor, slowFactor);
              e.slowTimer = Math.max(e.slowTimer, 2.5);
              if (e.stealthed) e.stealthed = false;
            }
            if (dSq < bestDistSq) {
              bestDistSq = dSq;
              alertTarget = e;
            }
          }
        }
        if (alertTarget) {
          pet.behaviorState = 'alert';
          pet.behaviorTimer = 2.0;
          pet.perkCooldown = 4.5;
          bus.emit('pet:alert', {
            petId: 'wisp_pup',
            wx: pet.x,
            wy: pet.y,
            threatX: alertTarget.x,
            threatY: alertTarget.y,
          });
        }
      } else if (
        state.phase === 'dusk' &&
        state.waveForecast &&
        state.waveForecast.sectors.length > 0
      ) {
        const sector = state.waveForecast.sectors[0];
        pet.behaviorState = 'alert';
        pet.behaviorTimer = 2.0;
        pet.perkCooldown = 12.0;
        bus.emit('pet:alert', {
          petId: 'wisp_pup',
          wx: pet.x,
          wy: pet.y,
          threatX: sector.coastalX,
          threatY: sector.coastalY,
        });
      } else if (
        weather === 'thunderstorm' ||
        weather === 'coastal_mist' ||
        state.weather.forecastNext === 'thunderstorm' ||
        state.weather.forecastNext === 'coastal_mist'
      ) {
        // Rev 4.0 Early Storm / Coastal Mist alert howl!
        const alertWeather =
          weather === 'thunderstorm' || weather === 'coastal_mist'
            ? weather
            : state.weather.forecastNext;
        pet.behaviorState = 'alert';
        pet.behaviorTimer = 2.0;
        pet.perkCooldown = 45.0;
        bus.emit('pet:alert', {
          petId: 'wisp_pup',
          wx: pet.x,
          wy: pet.y,
          threatX: pet.x + state.weather.windX * 10,
          threatY: pet.y + state.weather.windZ * 10,
        });
        bus.emit('notice:feedback', {
          code: 'weather_storm_warning',
          severity: 'info',
          param: alertWeather,
        });
      }
      break;
    }

    case 'bramble_cat': {
      // Arches back & warns when enemies approach the Cabin perimeter
      if (state.phase === 'night' && state.enemies.size > 0) {
        const threat = findNearestEnemy(state, spatialHash, pet.x, pet.y, 12 * nookRadiusMult);
        if (threat) {
          pet.behaviorState = 'alert';
          pet.behaviorTimer = 1.8;
          pet.perkCooldown = 10.0;
          bus.emit('pet:alert', {
            petId: 'bramble_cat',
            wx: pet.x,
            wy: pet.y,
            threatX: threat.x,
            threatY: threat.y,
          });
        }
      }
      break;
    }

    case 'poe_raven': {
      // Mist Scout: rides Leaf Gale tailwinds (+3 range via getPoeScoutBonus) to discover mountain Shrines & Cave Portals!
      const extraScout = getPoeScoutBonus(state, content);
      const scoutRadius = SHRINE_DISCOVERY_BASE_RADIUS + extraScout * nookRadiusMult;

      for (const sh of state.shrines.values()) {
        if (sh.discovered || sh.layer !== 0) continue;
        if (state.world.isWithinSafeHavenChain(sh.tx, sh.ty, scoutRadius)) {
          sh.discovered = true;
          state.lightsDirty = true;
          state.uiRevision++;
          bus.emit('shrine:discovered', {
            shrineId: sh.shrineId,
            tx: sh.tx,
            ty: sh.ty,
            layer: 0,
          });
        }
      }

      // Discover hidden hillside Cave Portals on the wind
      discoverPortalsWithin(state, bus, scoutRadius);
      pet.perkCooldown = 4.0;
      break;
    }

    case 'pip_toad': {
      // Rev 5.0 Systemic Chemistry: Pip autonomously bounds toward nearby brushfires (r <= 12) and splashes them out!
      const chem = state.chemistry;
      if (chem.activeFireCount > 0 && pet.layer === 0) {
        const w = state.world.grid.width;
        let nearestTx = -1;
        let nearestTy = -1;
        let bestDistSq = 12 * 12;
        for (let i = 0; i < chem.activeFireCount; i++) {
          const idx = chem.activeFireIndices[i];
          if (chem.fire[idx] <= 0) continue;
          const fx = idx % w;
          const fy = (idx / w) | 0;
          const dx = fx + 0.5 - pet.x;
          const dy = fy + 0.5 - pet.y;
          const dSq = dx * dx + dy * dy;
          if (dSq <= bestDistSq) {
            bestDistSq = dSq;
            nearestTx = fx;
            nearestTy = fy;
          }
        }
        if (nearestTx >= 0) {
          if (bestDistSq <= 2.8 * 2.8) {
            const res = douseFire(state, bus, nearestTx, nearestTy, 'pip');
            if (res.ok) {
              pet.behaviorState = 'perk';
              pet.behaviorTimer = 2.0;
              pet.perkCooldown = 1.6;
              break;
            }
          } else {
            pet.homeX = nearestTx + 0.5;
            pet.homeY = nearestTy + 0.5;
            pet.behaviorState = 'follow';
            pet.behaviorTimer = 2.0;
            pet.perkCooldown = 0.4;
            break;
          }
        }
      }

      // Opportunistically waters a nearby dry crop during daytime (faster in Drizzle or near streams!)
      if (state.phase === 'day') {
        const drizzleOrStream =
          weather === 'autumn_drizzle' ||
          isNearFreshwater(state, Math.floor(pet.x), Math.floor(pet.y), 4);
        for (const crop of state.crops.values()) {
          if (crop.layer !== 0 || crop.wateredToday) continue;
          const def = content.crops.get(crop.cropId);
          if (crop.growth >= def.growthDays && crop.perennialCooldown <= 0) continue;
          if (waterCropTile(state, bus, crop.tx, crop.ty, { byPet: 'pip_toad' }, 0)) {
            pet.behaviorState = 'perk';
            pet.behaviorTimer = 2.0;
            pet.perkCooldown = drizzleOrStream ? 14.0 : 18.0;
            break;
          }
        }
      }
      break;
    }

    case 'ember_fox': {
      // Moving warmth aura shines extra bright during Moonlit Frost & Thunderstorms!
      const isColdOrStorm = weather === 'moonlit_frost' || weather === 'thunderstorm';
      const auraRadius = (isColdOrStorm ? 6.0 : 4.0) * nookRadiusMult;
      const warmthGain = isColdOrStorm ? 5.0 : 2.5;

      if (spatialHash.count > 0) {
        const n = spatialHash.queryRadius(
          pet.x,
          pet.y,
          auraRadius,
          AGENT_FLAG_VILLAGER,
          PET_QUERY_BUF,
          pet.layer,
        );
        for (let i = 0; i < n; i++) {
          const v = state.villagers.get(PET_QUERY_BUF[i]);
          if (v && !v.indoors && v.layer === pet.layer) {
            v.warmth = Math.min(100, v.warmth + warmthGain);
            v.needs.warmth = Math.min(100, v.needs.warmth + warmthGain);
          }
        }
      } else {
        for (const v of state.villagers.values()) {
          if (v.indoors || v.layer !== pet.layer) continue;
          const dSq = (v.x - pet.x) * (v.x - pet.x) + (v.y - pet.y) * (v.y - pet.y);
          if (dSq <= auraRadius * auraRadius) {
            v.warmth = Math.min(100, v.warmth + warmthGain);
            v.needs.warmth = Math.min(100, v.needs.warmth + warmthGain);
          }
        }
      }

      if (isColdOrStorm) {
        const cx = state.world.cabinAnchor.tx + 1.5;
        const cy = state.world.cabinAnchor.ty + 1.5;
        if ((pet.x - cx) ** 2 + (pet.y - cy) ** 2 <= 36 && state.cabinWarmth < state.cabinMaxWarmth) {
          state.cabinWarmth = Math.min(state.cabinMaxWarmth, state.cabinWarmth + 0.4);
        }
      }

      pet.perkCooldown = 2.0;
      break;
    }

    case 'pipistrelle_bat': {
      // Scouts Cave Portals & subterranean Witchstone/Deepheart Sanctum, plus boosts Cavern Lanterns & night towers!
      discoverPortalsWithin(state, bus, 8.0 * nookRadiusMult);
      if (state.discoveredPortalsCount > 0) {
        const deepheart = state.shrines.get('deepheart_sanctum');
        if (deepheart && !deepheart.discovered) {
          deepheart.discovered = true;
          state.lightsDirty = true;
          state.uiRevision++;
          bus.emit('shrine:discovered', {
            shrineId: deepheart.shrineId,
            tx: deepheart.tx,
            ty: deepheart.ty,
            layer: 1,
          });
        }
      }
      pet.perkCooldown = 5.0;
      break;
    }
  }
}

export function stepPets(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  spatialHash: SpatialHashGrid,
  dt: number,
): void {
  if (state.paused || state.phase === 'dawn_summary' || dt <= 0) return;

  const nookCap = getTotalPetNookCapacity(state, content);
  const nookRadiusMult = nookCap > 0 ? 1.25 : 1.0;
  const isStorm = state.weather.current === 'thunderstorm';

  let nookHomeX = state.world.porchCoord.tx + 0.65;
  let nookHomeY = state.world.porchCoord.ty + 0.35;
  for (const b of state.buildings.values()) {
    if (!b.ruined && b.layer === 0 && b.defId === 'pet_nook') {
      nookHomeX = b.tx + 0.5;
      nookHomeY = b.ty + 0.5;
      break;
    }
  }

  for (const pet of state.pets.values()) {
    if (!pet.adopted) continue;

    pet.prevX = pet.x;
    pet.prevY = pet.y;
    pet.behaviorTimer = Math.max(0, pet.behaviorTimer - dt);
    pet.perkCooldown = Math.max(0, pet.perkCooldown - dt);

    stepPetRealtimePerk(state, content, bus, spatialHash, pet, nookRadiusMult, dt);

    // Bramble curls on Cabin porch during thunderstorms!
    if (pet.petId === 'bramble_cat' && isStorm) {
      const porchX = state.world.porchCoord.tx + 0.5;
      const porchY = state.world.porchCoord.ty + 0.35;
      pet.homeX = porchX;
      pet.homeY = porchY;
      if (Math.hypot(pet.x - porchX, pet.y - porchY) <= 0.6) {
        pet.behaviorState = 'nap';
        pet.behaviorTimer = 2.0;
      } else {
        pet.behaviorState = 'roam';
      }
    } else if (pet.behaviorTimer <= 0) {
      const roll = state.rngSim.next();
      if (roll < 0.35) {
        pet.behaviorState = 'nap';
        pet.behaviorTimer = state.rngSim.range(3.0, 6.0);
      } else if (roll < 0.78) {
        pet.behaviorState = 'roam';
        pet.behaviorTimer = state.rngSim.range(2.5, 5.0);
        const anchorX = pet.petId === 'bramble_cat' ? state.world.porchCoord.tx + 0.5 : nookHomeX;
        const anchorY = pet.petId === 'bramble_cat' ? state.world.porchCoord.ty + 0.5 : nookHomeY;
        const candX = Math.max(
          1,
          Math.min(state.world.grid.width - 2, anchorX + state.rngSim.range(-4.5, 4.5)),
        );
        const candY = Math.max(
          1,
          Math.min(state.world.grid.height - 2, anchorY + state.rngSim.range(-4.5, 4.5)),
        );
        const tx = Math.floor(candX);
        const ty = Math.floor(candY);
        if (
          state.world.isWalkableTerrain(tx, ty) &&
          state.world.grid.islandMiasma[state.world.tileIndex(tx, ty)] < 0.35
        ) {
          pet.homeX = candX;
          pet.homeY = candY;
        }
      } else {
        pet.behaviorState = 'follow';
        pet.behaviorTimer = state.rngSim.range(2.5, 4.5);
        // Follow nearest outdoor villager or cabin porch
        let followX = state.world.porchCoord.tx + 0.5;
        let followY = state.world.porchCoord.ty + 0.5;
        for (const v of state.villagers.values()) {
          if (!v.indoors && v.layer === pet.layer) {
            followX = v.x;
            followY = v.y;
            break;
          }
        }
        pet.homeX = followX;
        pet.homeY = followY;
      }
    }

    if (pet.behaviorState === 'roam' || pet.behaviorState === 'follow') {
      const dx = pet.homeX - pet.x;
      const dy = pet.homeY - pet.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.2) {
        const pipFireSprint =
          pet.petId === 'pip_toad' && state.chemistry.activeFireCount > 0 ? 2.8 : 0;
        const speed = Math.max(pipFireSprint, state.buffs.petZoomies ? 2.4 : 1.45);
        const step = Math.min(dist, speed * dt);
        const nx = pet.x + (dx / dist) * step;
        const ny = pet.y + (dy / dist) * step;
        const ntx = Math.floor(nx);
        const nty = Math.floor(ny);
        const canStep =
          pet.petId === 'poe_raven' ||
          pet.petId === 'pipistrelle_bat' ||
          (state.world.isWalkableTerrain(ntx, nty) &&
            state.world.grid.islandMiasma[state.world.tileIndex(ntx, nty)] < 0.45);
        if (canStep) {
          pet.x = nx;
          pet.y = ny;
          if (Math.abs(dx) > 0.02) {
            pet.facingX = dx > 0 ? 1 : -1;
          }
        } else {
          pet.behaviorState = 'nap';
          pet.behaviorTimer = 2.0;
        }
      }
    }
  }
}

export function runDawnPetPerks(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
): void {
  // 1. Pet Nook auto-care prevents chore fatigue (T1: 3 pets, T2: 6 pets)
  let nookRemaining = getTotalPetNookCapacity(state, content);
  for (const pet of state.pets.values()) {
    if (!pet.adopted) continue;
    if (nookRemaining > 0) {
      nookRemaining--;
      if (!pet.pettedToday) {
        pet.affection = Math.min(500, pet.affection + 20);
        pet.pettedToday = true;
        state.cozinessDirty = true;
      }
    }
  }

  // 2. Bramble: gifts 1 seed at Dawn (2 rare seeds at 4★+)
  const bramble = state.pets.get('bramble_cat');
  if (bramble && bramble.adopted) {
    const stars = getPetStars(bramble);
    if (stars >= 4) {
      const s1 = state.rngSim.pick(RARE_SEEDS);
      const s2 = state.rngSim.pick(RARE_SEEDS);
      state.seeds[s1] += 1;
      state.seeds[s2] += 1;
    } else {
      const s = state.rngSim.pick(COMMON_SEEDS);
      state.seeds[s] += 1;
    }
  }

  // 3. Poe the Raven: drops +6..+15 shiny Embers daily (+3 bonus during Leaf Gale!)
  const poe = state.pets.get('poe_raven');
  if (poe && poe.adopted) {
    const stars = getPetStars(poe);
    const galeBonus = state.weather.current === 'leaf_gale' ? 3 : 0;
    const shinyEmbers = Math.round(6 + (stars - 1) * 2.25) + galeBonus;
    state.wallet.embers += shinyEmbers;
  }

  // 4. Pip the Toad: passively waters 3..8 dry crop plots each morning (+25% in Drizzle or near streams!)
  const pip = state.pets.get('pip_toad');
  if (pip && pip.adopted) {
    const baseWaters = getPetScaledValue(state, content, 'pip_toad');
    const streamBoost =
      state.weather.current === 'autumn_drizzle' ||
      isNearFreshwater(state, Math.floor(pip.x), Math.floor(pip.y), 4);
    let watersLeft = Math.round(baseWaters * (streamBoost ? 1.25 : 1.0));
    for (const crop of state.crops.values()) {
      if (watersLeft <= 0) break;
      if (crop.layer !== 0 || crop.wateredToday) continue;
      if (waterCropTile(state, bus, crop.tx, crop.ty, { byPet: 'pip_toad' }, 0)) {
        watersLeft--;
      }
    }
  }

  // 5. Ember the Fox: forages Cinder Apples & Timber daily
  const ember = state.pets.get('ember_fox');
  if (ember && ember.adopted) {
    const stars = getPetStars(ember);
    state.wallet.cinder_apple += stars >= 4 ? 2 : 1;
    state.wallet.timber += stars >= 4 ? 4 : 2;
  }

  // 6. Pipistrelle the Moon Bat: scouts subterranean Witchstone shards when caves are discovered!
  const pipistrelle = state.pets.get('pipistrelle_bat');
  if (pipistrelle && pipistrelle.adopted && state.discoveredPortalsCount > 0) {
    const stars = getPetStars(pipistrelle);
    if (stars >= 4 || state.rngSim.chance(0.5)) {
      state.wallet.witchstone += 1;
    }
  }

  // Reset daily care flags for the new morning
  for (const pet of state.pets.values()) {
    pet.pettedToday = false;
    pet.treatedToday = false;
  }
  state.buffs.petZoomies = false;
}
