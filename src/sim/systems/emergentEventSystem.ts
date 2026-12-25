import { DEFAULT_CONTENT } from '../../content/index.ts';
import type { ContentRegistries } from '../../content/registry.ts';
import type { SimulationEventBus } from '../../core/events.ts';
import type {
  CommandResult,
  EmergentEventId,
  ResourceId,
} from '../../core/types.ts';
import { TerrainId, TILE_FLAG_FROZEN_ICE } from '../../world/types.ts';
import type {
  ActiveEmergentEvent,
  PeddlerOffer,
  SimState,
} from '../types.ts';
import {
  grantMoodlet,
  mirrorNeedsToLegacyScalars,
  syncExternalLegacyScalarsToNeeds,
} from './socialMemorySystem.ts';

const EVENT_COOLDOWN_DAYS = 1.5;
const TICKS_PER_SECOND = 60;

interface PeddlerOfferTemplate {
  readonly giveResource: ResourceId;
  readonly giveAmount: number;
  readonly receiveResource: ResourceId;
  readonly receiveAmount: number;
}

const PEDDLER_OFFER_POOL: readonly PeddlerOfferTemplate[] = [
  { giveResource: 'timber', giveAmount: 10, receiveResource: 'witchstone', receiveAmount: 1 },
  { giveResource: 'cinder_pumpkin', giveAmount: 2, receiveResource: 'frostward_tea', receiveAmount: 1 },
  { giveResource: 'stone', giveAmount: 8, receiveResource: 'embers', receiveAmount: 24 },
  { giveResource: 'wisp_berry', giveAmount: 2, receiveResource: 'moonbloom', receiveAmount: 2 },
  { giveResource: 'bone_turnip', giveAmount: 3, receiveResource: 'pumpkin_cider', receiveAmount: 1 },
  { giveResource: 'timber', giveAmount: 12, receiveResource: 'ward_crystal', receiveAmount: 1 },
  { giveResource: 'cinder_apple', giveAmount: 2, receiveResource: 'ghostberry_jam', receiveAmount: 1 },
];

function generateCuratedPeddlerOffers(state: SimState): PeddlerOffer[] {
  const indices = PEDDLER_OFFER_POOL.map((_, idx) => idx);
  state.rngSim.shuffle(indices);
  const offers: PeddlerOffer[] = [];
  for (let i = 0; i < 3 && i < indices.length; i++) {
    const tmpl = PEDDLER_OFFER_POOL[indices[i]];
    offers.push({
      giveResource: tmpl.giveResource,
      giveAmount: tmpl.giveAmount,
      receiveResource: tmpl.receiveResource,
      receiveAmount: tmpl.receiveAmount,
      purchased: false,
    });
  }
  return offers;
}

function getAverageVillagerMoraleScore(state: SimState): number {
  if (state.villagers.size === 0) return 0;
  let total = 0;
  for (const v of state.villagers.values()) {
    if (v.mood === 'radiant') total += 95;
    else if (v.mood === 'cozy') total += 78;
    else if (v.mood === 'content') total += 58;
    else if (v.mood === 'tired') total += 35;
    else total += 20;
  }
  return total / state.villagers.size;
}

function findBuildingFocus(state: SimState, defId: string): { x: number; y: number } | null {
  for (const b of state.buildings.values()) {
    if (b.ruined || b.layer !== 0 || b.constructionProgress < 1) continue;
    if (b.defId === defId) {
      return { x: b.tx + b.width * 0.5, y: b.ty + b.height * 0.5 };
    }
  }
  return null;
}

function findFrozenStreamCentroid(state: SimState): { x: number; y: number } | null {
  const chem = state.chemistry ?? state.world.chemistry;
  if (chem.frozenTileCount <= 0) return null;
  let sumX = 0;
  let sumY = 0;
  let count = 0;
  const w = chem.width;
  const mask = chem.iceMask;
  for (let i = 0; i < mask.length; i++) {
    if ((mask[i] & TILE_FLAG_FROZEN_ICE) !== 0) {
      sumX += (i % w) + 0.5;
      sumY += Math.floor(i / w) + 0.5;
      count++;
    }
  }
  if (count === 0) return null;
  return { x: sumX / count, y: sumY / count };
}

function findShorelineFocus(state: SimState): { x: number; y: number } {
  const pier = state.shrines.get('old_ferry_pier');
  if (pier) {
    return { x: pier.tx + 0.5, y: pier.ty + 0.5 };
  }
  const grid = state.world.grid;
  for (let ty = 3; ty < grid.height - 3; ty++) {
    for (let tx = 3; tx < grid.width - 3; tx++) {
      if (grid.terrainId[state.world.tileIndex(tx, ty)] === TerrainId.SHOALS_BEACH) {
        return { x: tx + 0.5, y: ty + 0.5 };
      }
    }
  }
  return { x: state.world.porchCoord.tx + 0.5, y: state.world.porchCoord.ty + 0.5 };
}

function findPondOrLanternFocus(state: SimState): { x: number; y: number; count: number } {
  let sumX = 0;
  let sumY = 0;
  let count = 0;

  for (const b of state.buildings.values()) {
    if (b.ruined || b.layer !== 0) continue;
    if (
      b.defId === 'autumn_birdhouse' ||
      b.defId === 'wishing_lantern_arch' ||
      b.defId === 'pumpkin_lamp'
    ) {
      sumX += b.tx + b.width * 0.5;
      sumY += b.ty + b.height * 0.5;
      count++;
    }
  }

  const grid = state.world.grid;
  let pondTiles = 0;
  for (let ty = 4; ty < grid.height - 4; ty++) {
    for (let tx = 4; tx < grid.width - 4; tx++) {
      const idx = state.world.tileIndex(tx, ty);
      if (grid.terrainId[idx] === TerrainId.FRESHWATER_POND) {
        pondTiles++;
        if (pondTiles <= 16) {
          sumX += tx + 0.5;
          sumY += ty + 0.5;
          count++;
        }
      }
    }
  }

  if (count === 0) {
    return {
      x: state.world.porchCoord.tx + 0.5,
      y: state.world.porchCoord.ty + 0.5,
      count: 0,
    };
  }
  return { x: sumX / count, y: sumY / count, count };
}

function resolveFocusForEvent(state: SimState, eventId: EmergentEventId): { x: number; y: number } {
  const porch = { x: state.world.porchCoord.tx + 0.5, y: state.world.porchCoord.ty + 0.5 };
  switch (eventId) {
    case 'bonfire_music_night':
      return findBuildingFocus(state, 'hearth_bonfire') ?? porch;
    case 'storm_hearth_huddle':
      return (
        findBuildingFocus(state, 'hearth_bakery') ??
        findBuildingFocus(state, 'cabin_hearth') ??
        porch
      );
    case 'dawn_mushroom_forage': {
      const surfBloom = state.floraBlooms.find((fl) => fl.layer === 0);
      return surfBloom ? { x: surfBloom.tx + 0.5, y: surfBloom.ty + 0.5 } : porch;
    }
    case 'frozen_river_lantern_walk':
      return findFrozenStreamCentroid(state) ?? porch;
    case 'firefly_migration': {
      const spot = findPondOrLanternFocus(state);
      return { x: spot.x, y: spot.y };
    }
    case 'wandering_peddler':
      return findShorelineFocus(state);
  }
}

function startEmergentEvent(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  eventId: EmergentEventId,
  focusOverride?: { x: number; y: number },
): ActiveEmergentEvent | null {
  const def = content.emergentEvents.tryGet(eventId);
  if (!def) return null;

  const focus = focusOverride ?? resolveFocusForEvent(state, eventId);
  const event: ActiveEmergentEvent = {
    id: def.id,
    label: def.label,
    description: def.description,
    focusX: focus.x,
    focusY: focus.y,
    startedTick: state.tick,
    endsTick: state.tick + def.durationSeconds * TICKS_PER_SECOND,
    ...(eventId === 'wandering_peddler'
      ? { peddlerOffers: generateCuratedPeddlerOffers(state) }
      : {}),
  };

  state.activeEvent = event;
  state.cozinessDirty = true;
  state.uiRevision++;

  bus.emit('event:started', {
    eventId: event.id,
    label: event.label,
    focusX: event.focusX,
    focusY: event.focusY,
  });
  bus.emit('notice:feedback', {
    code: 'emergent_event_started',
    severity: 'good',
    param: event.label,
  });
  return event;
}

function endActiveEmergentEvent(state: SimState, bus: SimulationEventBus): void {
  const prev = state.activeEvent;
  if (!prev) return;

  state.activeEvent = null;
  state.lastEventEndDay = state.day + state.clockHour / 24;
  state.cozinessDirty = true;
  state.uiRevision++;

  bus.emit('event:ended', { eventId: prev.id });
}

function evaluateSpontaneousEventCandidate(
  state: SimState,
): { eventId: EmergentEventId; focus: { x: number; y: number } } | null {
  const weather = state.weather.current;
  const chem = state.chemistry ?? state.world.chemistry;
  const isDuskWindow =
    state.phase === 'dusk' || (state.clockHour >= 17.0 && state.clockHour <= 21.0);

  // 1. Storm Hearth Huddle (thunderstorm + bakery or warm cabin + >= 2 villagers)
  if (weather === 'thunderstorm' && state.villagers.size >= 2) {
    const bakeryFocus = findBuildingFocus(state, 'hearth_bakery');
    if (bakeryFocus || state.cabinWarmth >= 60) {
      return {
        eventId: 'storm_hearth_huddle',
        focus: bakeryFocus ?? findBuildingFocus(state, 'cabin_hearth') ?? resolveFocusForEvent(state, 'storm_hearth_huddle'),
      };
    }
  }

  // 2. Frozen River Lantern Walk (moonlit_frost + >= 6 frozen stream tiles + dusk/evening)
  if (
    weather === 'moonlit_frost' &&
    chem.frozenTileCount >= 6 &&
    (isDuskWindow || state.clockHour >= 16.5 || state.phase === 'night') &&
    state.villagers.size >= 1
  ) {
    const centroid = findFrozenStreamCentroid(state);
    if (centroid) {
      return { eventId: 'frozen_river_lantern_walk', focus: centroid };
    }
  }

  // 3. Spontaneous Bonfire Music Night (clear dusk + intact hearth_bonfire + good morale)
  if (isDuskWindow && weather === 'golden_autumn' && state.villagers.size >= 1) {
    const bonfireFocus = findBuildingFocus(state, 'hearth_bonfire');
    if (bonfireFocus && getAverageVillagerMoraleScore(state) >= 68) {
      return { eventId: 'bonfire_music_night', focus: bonfireFocus };
    }
  }

  // 4. Twilight Firefly Migration (warm clear/misty dusk + ponds/birdhouses/lanterns)
  if (
    isDuskWindow &&
    (weather === 'golden_autumn' || weather === 'coastal_mist') &&
    state.weather.temperatureC >= 8
  ) {
    const spot = findPondOrLanternFocus(state);
    if (spot.count >= 2) {
      return { eventId: 'firefly_migration', focus: { x: spot.x, y: spot.y } };
    }
  }

  // 5. Dawn Mushroom Foraging Party (morning after rain / bloom + >= 2 villagers)
  if (
    state.phase === 'day' &&
    state.clockHour >= 6.5 &&
    state.clockHour <= 10.5 &&
    state.villagers.size >= 2
  ) {
    const hasPostRainBloom =
      state.floraBlooms.length >= 3 ||
      weather === 'autumn_drizzle' ||
      state.weather.humidity >= 0.68;
    if (hasPostRainBloom) {
      return {
        eventId: 'dawn_mushroom_forage',
        focus: resolveFocusForEvent(state, 'dawn_mushroom_forage'),
      };
    }
  }

  // 6. Wandering Island Peddler (daytime, day >= 3, clear/misty coast + ferry pier or 2★ coziness)
  if (
    state.phase === 'day' &&
    state.day >= 3 &&
    state.clockHour >= 7.0 &&
    state.clockHour <= 15.0 &&
    (state.cozinessStars >= 2 || state.ferryPierRestored) &&
    (weather === 'golden_autumn' || weather === 'coastal_mist')
  ) {
    return {
      eventId: 'wandering_peddler',
      focus: findShorelineFocus(state),
    };
  }

  return null;
}

function applyOngoingEventEffects1Hz(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
): void {
  const ev = state.activeEvent;
  if (!ev) return;

  const elapsedSec = Math.floor((state.tick - ev.startedTick) / TICKS_PER_SECOND);

  switch (ev.id) {
    case 'bonfire_music_night': {
      for (const v of state.villagers.values()) {
        if (v.indoors || v.layer !== 0) continue;
        if ((v.x - ev.focusX) ** 2 + (v.y - ev.focusY) ** 2 <= 121) {
          const n = syncExternalLegacyScalarsToNeeds(v);
          n.belonging = Math.min(100, n.belonging + 1.2);
          n.wonder = Math.min(100, n.wonder + 1.0);
          n.warmth = Math.min(100, n.warmth + 1.2);
          mirrorNeedsToLegacyScalars(v);
          grantMoodlet(state, content, bus, v, 'bonfire_melody', ev.id);
        }
      }
      break;
    }

    case 'storm_hearth_huddle': {
      // Gentle cabin warmth insulation while townsfolk huddle together
      if (state.cabinWarmth < state.cabinMaxWarmth) {
        state.cabinWarmth = Math.min(state.cabinMaxWarmth, state.cabinWarmth + 0.08);
      }
      for (const v of state.villagers.values()) {
        if (v.indoors || v.shelteredInCave) {
          const n = syncExternalLegacyScalarsToNeeds(v);
          n.belonging = Math.min(100, n.belonging + 1.0);
          mirrorNeedsToLegacyScalars(v);
          grantMoodlet(state, content, bus, v, 'braved_storm_together', ev.id);
        }
      }
      break;
    }

    case 'dawn_mushroom_forage': {
      // Periodic community mushroom & berry foraging finds
      if (elapsedSec > 0 && elapsedSec % 25 === 0) {
        let outdoorForagers = 0;
        for (const v of state.villagers.values()) {
          if (!v.indoors && v.spookedTimer <= 0) outdoorForagers++;
        }
        if (outdoorForagers > 0) {
          state.wallet.wisp_berry += 1;
          state.wallet.embers += 3;
          if (state.discoveredPortalsCount > 0 && state.rngSim.chance(0.5)) {
            state.wallet.glowcap_mushroom += 1;
          }
          state.uiRevision++;
        }
      }
      break;
    }

    case 'frozen_river_lantern_walk': {
      for (const v of state.villagers.values()) {
        if (v.indoors || v.layer !== 0) continue;
        if ((v.x - ev.focusX) ** 2 + (v.y - ev.focusY) ** 2 <= 144) {
          const n = syncExternalLegacyScalarsToNeeds(v);
          n.wonder = Math.min(100, n.wonder + 1.4);
          n.belonging = Math.min(100, n.belonging + 0.9);
          mirrorNeedsToLegacyScalars(v);
          grantMoodlet(state, content, bus, v, 'skated_frozen_brook', ev.id);
        }
      }
      break;
    }

    case 'firefly_migration': {
      const chem = state.chemistry ?? state.world.chemistry;
      for (const crop of state.crops.values()) {
        if (crop.layer !== 0) continue;
        const idx = state.world.tileIndex(crop.tx, crop.ty);
        if (chem.fertility[idx] < 1.35) {
          chem.fertility[idx] = Math.min(1.35, chem.fertility[idx] + 0.015);
        }
      }
      for (const v of state.villagers.values()) {
        if (v.indoors || v.layer !== 0) continue;
        const n = syncExternalLegacyScalarsToNeeds(v);
        n.wonder = Math.min(100, n.wonder + 1.8);
        mirrorNeedsToLegacyScalars(v);
      }
      break;
    }

    case 'wandering_peddler':
      // Curated trades remain available while skiff is moored
      break;
  }
}

/**
 * 1 Hz World-State Spontaneous Emergent Event Director.
 * Evaluates live chemistry, weather, props, and morale (never fixed calendar timers).
 */
export function stepEmergentEvents1Hz(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
): void {
  if (state.phase === 'dawn_summary') return;

  // Manage active event lifecycle
  if (state.activeEvent !== null) {
    if (
      state.tick >= state.activeEvent.endsTick ||
      (state.phase === 'night' && state.enemies.size > 0 && state.moonModifier === 'blood_moon')
    ) {
      endActiveEmergentEvent(state, bus);
      return;
    }
    applyOngoingEventEffects1Hz(state, content, bus);
    return;
  }

  // Never interrupt active Blood Moon / hostile combat nights
  if (state.phase === 'night' && (state.enemies.size > 0 || state.moonModifier === 'blood_moon')) {
    return;
  }

  // Enforce 1.5-day cooldown between spontaneous town events
  const currentDayTime = state.day + state.clockHour / 24;
  if (state.lastEventEndDay > 0 && currentDayTime - state.lastEventEndDay < EVENT_COOLDOWN_DAYS) {
    return;
  }

  const candidate = evaluateSpontaneousEventCandidate(state);
  if (candidate) {
    startEmergentEvent(state, content, bus, candidate.eventId, candidate.focus);
  }
}

/**
 * Executes one of the 3 curated Peddler Skiff trades while `wandering_peddler` is active.
 */
export function acceptPeddlerOffer(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  offerIndex: number,
): CommandResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  const ev = state.activeEvent;
  if (!ev || ev.id !== 'wandering_peddler' || !ev.peddlerOffers) {
    return { ok: false, reason: 'peddler_absent' };
  }
  if (!Number.isInteger(offerIndex) || offerIndex < 0 || offerIndex >= ev.peddlerOffers.length) {
    return { ok: false, reason: 'invalid_offer' };
  }

  const offer = ev.peddlerOffers[offerIndex];
  if (offer.purchased) {
    return { ok: false, reason: 'already_done_today' };
  }

  const freeBuild = state.sandboxRules?.creativeFreeBuild === true;
  if (!freeBuild && state.wallet[offer.giveResource] < offer.giveAmount) {
    return { ok: false, reason: 'insufficient_resources' };
  }

  if (!freeBuild) {
    state.wallet[offer.giveResource] -= offer.giveAmount;
  }
  state.wallet[offer.receiveResource] += offer.receiveAmount;
  offer.purchased = true;
  state.uiRevision++;

  const recDef = content.resources.tryGet(offer.receiveResource);
  bus.emit('notice:feedback', {
    code: 'ok',
    severity: 'good',
    param: `${offer.receiveAmount} ${recDef?.label ?? offer.receiveResource}`,
  });
  return { ok: true, reason: 'ok' };
}

/**
 * Canonical `SimSystemBundle` hook for `SET_ACTIVE_EVENT_DEBUG` (and Playwright E2E testing).
 */
export function setActiveEventDebug(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  eventId: EmergentEventId | null,
): CommandResult {
  if (eventId === null) {
    endActiveEmergentEvent(state, bus);
    return { ok: true, reason: 'ok' };
  }

  if (!content.emergentEvents.has(eventId)) {
    return { ok: false, reason: 'not_found' };
  }

  if (state.activeEvent !== null) {
    endActiveEmergentEvent(state, bus);
  }
  startEmergentEvent(state, content, bus, eventId);
  return { ok: true, reason: 'ok' };
}

/**
 * Convenience wrapper for E2E & unit tests calling `triggerEmergentEventDebug(state, eventId, bus)`.
 */
export function triggerEmergentEventDebug(
  state: SimState,
  eventId: EmergentEventId | null,
  bus: SimulationEventBus,
  content: ContentRegistries = DEFAULT_CONTENT,
): CommandResult {
  return setActiveEventDebug(state, content, bus, eventId);
}

/** Alias exported for smooth Wave 2/3 interop. */
export const stepEmergentEvents = stepEmergentEvents1Hz;
