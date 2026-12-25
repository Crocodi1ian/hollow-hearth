import type { ContentRegistries } from '../../content/registry.ts';
import type { SimulationEventBus } from '../../core/events.ts';
import { AGENT_FLAG_VILLAGER, type SpatialHashGrid } from '../../core/spatialHash.ts';
import type {
  BondTier,
  CommandResult,
  EntityId,
  ResourceId,
  SpeechTopic,
  WorldLayer,
} from '../../core/types.ts';
import type { CozyFavor, SimState, VillagerEntity } from '../types.ts';
import {
  ensureVillagerSocialArrays,
  generateVillagerWish,
  grantMoodlet,
  learnRumorFromVillager,
  mirrorNeedsToLegacyScalars,
  propagateRumorsBetweenVillagers,
  recordVillagerMemory,
  removeMoodlet,
  syncExternalLegacyScalarsToNeeds,
  syncFavorFromWish,
} from './socialMemorySystem.ts';

const NEARBY_BUFFER = new Int32Array(32);

const SOCIAL_TOPICS: readonly SpeechTopic[] = ['cider', 'gourd', 'ghost', 'music', 'pet', 'work'];

const FAVOR_TEMPLATES: readonly Omit<CozyFavor, 'progress'>[] = [
  {
    id: 'favor_pumpkins',
    kind: 'harvest_crop',
    targetId: 'cinder_pumpkin',
    requiredCount: 2,
    rewardEmbers: 18,
    rewardFriendship: 30,
  },
  {
    id: 'favor_berries',
    kind: 'harvest_crop',
    targetId: 'wisp_berry',
    requiredCount: 2,
    rewardEmbers: 20,
    rewardFriendship: 30,
  },
  {
    id: 'favor_bench',
    kind: 'place_building',
    targetId: 'autumn_bench',
    requiredCount: 1,
    rewardEmbers: 16,
    rewardFriendship: 30,
  },
  {
    id: 'favor_lamp',
    kind: 'place_building',
    targetId: 'pumpkin_lamp',
    requiredCount: 2,
    rewardEmbers: 18,
    rewardFriendship: 30,
  },
  {
    id: 'favor_pet_bramble',
    kind: 'pet_companion',
    targetId: 'bramble_cat',
    requiredCount: 1,
    rewardEmbers: 14,
    rewardFriendship: 30,
  },
];

const REV4_FAVOR_TEMPLATES: readonly Omit<CozyFavor, 'progress'>[] = [
  {
    id: 'favor_bridge',
    kind: 'place_building',
    targetId: 'timber_bridge',
    requiredCount: 1,
    rewardEmbers: 18,
    rewardFriendship: 30,
  },
  {
    id: 'favor_cavern_lantern',
    kind: 'place_building',
    targetId: 'cavern_lantern',
    requiredCount: 1,
    rewardEmbers: 24,
    rewardFriendship: 35,
  },
  {
    id: 'favor_glowcaps',
    kind: 'harvest_crop',
    targetId: 'glowcap_mushroom',
    requiredCount: 2,
    rewardEmbers: 26,
    rewardFriendship: 35,
  },
];

export function getVillagerHearts(villager: Pick<VillagerEntity, 'playerFriendship'>): number {
  return Math.floor(Math.max(0, Math.min(500, villager.playerFriendship)) / 100);
}

export function getBondTier(score: number): BondTier {
  if (score >= 85) return 'hearthmate';
  if (score >= 55) return 'good_friend';
  if (score >= 25) return 'work_buddy';
  return 'acquaintance';
}

export function hasGoodCompanyAura(state: SimState, villager: VillagerEntity): boolean {
  for (const other of state.villagers.values()) {
    if (other.id === villager.id || other.indoors || other.layer !== villager.layer) continue;
    if ((villager.bonds[other.id] ?? 0) < 55) continue;
    const dx = other.x - villager.x;
    const dy = other.y - villager.y;
    if (dx * dx + dy * dy <= 36) {
      return true;
    }
  }
  return false;
}

export function addPlayerFriendship(
  state: SimState,
  content: ContentRegistries,
  villager: VillagerEntity,
  delta: number,
): { hearts: number; heartUp: boolean; perkJustUnlocked: boolean } {
  const prevHearts = getVillagerHearts(villager);
  villager.playerFriendship = Math.max(0, Math.min(500, villager.playerFriendship + delta));
  const hearts = getVillagerHearts(villager);
  let perkJustUnlocked = false;

  if (hearts >= 3 && !villager.perkUnlocked) {
    villager.perkUnlocked = true;
    perkJustUnlocked = true;
    state.wardFieldDirty = true;
    state.lightsDirty = true;
    state.cozinessDirty = true;

    // Immediately apply Petra's Gargoyle Masonry (+20% Max HP to walls & towers)
    const tmpl = content.villagers.tryGet(villager.archetypeId);
    if (tmpl?.perkId === 'gargoyle_masonry') {
      for (const b of state.buildings.values()) {
        const bDef = content.buildings.get(b.defId);
        if (bDef.isWall || bDef.combat !== null) {
          const bonus = Math.round(b.maxHp * 0.2);
          b.maxHp += bonus;
          if (!b.ruined) b.hp = Math.min(b.maxHp, b.hp + bonus);
        }
      }
    }
  }

  // 5-Heart Hearthkin grants permanent Spooked immunity
  if (hearts >= 5 && villager.spookedTimer > 0) {
    villager.spookedTimer = 0;
    removeMoodlet(state, villager, 'spooked_by_mist');
    if (villager.mood === 'spooked') villager.mood = 'cozy';
  }

  return {
    hearts,
    heartUp: hearts > prevHearts,
    perkJustUnlocked,
  };
}

export function adjustVillagerBond(
  a: VillagerEntity,
  b: VillagerEntity,
  delta: number,
): { before: number; after: number; newTier?: BondTier } {
  const before = a.bonds[b.id] ?? 0;
  const after = Math.max(-20, Math.min(100, before + delta));
  a.bonds[b.id] = after;
  b.bonds[a.id] = after;

  const oldTier = getBondTier(before);
  const curTier = getBondTier(after);
  const newTier = curTier !== oldTier && after > before ? curTier : undefined;
  return { before, after, newTier };
}

export function generateCozyFavor(state: SimState, villager: VillagerEntity): CozyFavor {
  if (villager.favoriteGift && state.rngSim.chance(0.25)) {
    return {
      id: `favor_gift_${villager.id}_${state.day}`,
      kind: 'gift_item',
      targetId: villager.favoriteGift,
      requiredCount: 1,
      progress: 0,
      rewardEmbers: 22,
      rewardFriendship: 30,
    };
  }
  if (state.discoveredPortalsCount > 0 && state.reclamationTier >= 1 && state.rngSim.chance(0.25)) {
    const rev4Tmpl = state.rngSim.pick(REV4_FAVOR_TEMPLATES);
    return { ...rev4Tmpl, progress: 0 };
  }
  const tmpl = state.rngSim.pick(FAVOR_TEMPLATES);
  return {
    ...tmpl,
    progress: 0,
  };
}

export function advanceCozyFavor(
  state: SimState,
  kind: CozyFavor['kind'],
  targetId: string,
  amount = 1,
): void {
  for (const v of state.villagers.values()) {
    const f = v.activeFavor;
    if (f && f.kind === kind && f.targetId === targetId && f.progress < f.requiredCount) {
      f.progress = Math.min(f.requiredCount, f.progress + amount);
      state.uiRevision++;
    }

    const w = v.activeWish;
    if (!w || w.progress >= w.requiredCount || w.targetId !== targetId) continue;
    const wishMatches =
      (kind === 'harvest_crop' && w.kind === 'harvest_crop') ||
      (kind === 'gift_item' && w.kind === 'gift_item') ||
      (kind === 'place_building' && w.kind === 'place_building');
    if (wishMatches) {
      w.progress = Math.min(w.requiredCount, w.progress + amount);
      if (v.activeFavor && v.activeFavor.id === w.id) {
        v.activeFavor.progress = w.progress;
      }
      state.uiRevision++;
    }
  }
}

export function chatVillager(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  villagerId: EntityId,
): CommandResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  const v = state.villagers.get(villagerId);
  if (!v) {
    return { ok: false, reason: 'not_found' };
  }
  if (v.chattedToday) {
    return { ok: false, reason: 'already_done_today' };
  }

  ensureVillagerSocialArrays(v);
  const n = syncExternalLegacyScalarsToNeeds(v);

  v.chattedToday = true;
  // Friendly chat soothes Spooked state
  if (v.spookedTimer > 0) {
    v.spookedTimer = 0;
    removeMoodlet(state, v, 'spooked_by_mist');
    if (v.mood === 'spooked') v.mood = 'content';
  }
  n.belonging = Math.min(100, n.belonging + 15);
  mirrorNeedsToLegacyScalars(v);

  v.speechTopic = 'cider';
  v.speechTimer = 3.5;

  grantMoodlet(state, content, bus, v, 'cozy_neighbor_chat', 'player_chat');

  const { hearts, heartUp } = addPlayerFriendship(state, content, v, 8);

  // World-aware Villager Wish generation (permanently resolves QA BUG-2!)
  if (!v.activeWish) {
    const wish = generateVillagerWish(state, content, v);
    v.activeWish = wish;
    v.activeFavor = syncFavorFromWish(wish);
  } else if (!v.activeFavor) {
    v.activeFavor = syncFavorFromWish(v.activeWish);
  }

  // Talking with a villager teaches their freshest unshared rumor to the player!
  if (v.rumors.some((r) => !r.sharedWithPlayer)) {
    learnRumorFromVillager(state, bus, v.id);
  }

  state.cozinessDirty = true;
  state.uiRevision++;
  bus.emit('villager:chatted', {
    villagerId: v.id,
    wx: v.x,
    wy: v.y,
    hearts,
    heartUp,
  });
  return { ok: true, reason: 'ok', entityId: v.id };
}

export function giftVillager(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  villagerId: EntityId,
  resourceId: ResourceId,
): CommandResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  const v = state.villagers.get(villagerId);
  if (!v) {
    return { ok: false, reason: 'not_found' };
  }
  if (v.giftedToday) {
    return { ok: false, reason: 'already_done_today' };
  }

  const resDef = content.resources.tryGet(resourceId);
  if (!resDef) {
    return { ok: false, reason: 'not_found' };
  }
  if (state.wallet[resourceId] < 1) {
    return { ok: false, reason: 'insufficient_resources' };
  }

  ensureVillagerSocialArrays(v);
  const n = syncExternalLegacyScalarsToNeeds(v);

  state.wallet[resourceId] -= 1;
  v.giftedToday = true;

  const favorite = v.favoriteGift === resourceId;
  const isTea = resourceId === 'frostward_tea';
  const isStormOrFrost =
    state.weather.current === 'thunderstorm' || state.weather.current === 'moonlit_frost';

  let pts = favorite ? 25 : Math.max(12, resDef.giftBasePoints);
  if (isTea) {
    pts = Math.max(pts, isStormOrFrost ? 24 : 20);
    n.warmth = Math.min(100, n.warmth + 20);
    n.rest = Math.min(100, n.rest + 10);
    removeMoodlet(state, v, 'chilly_draft');
    removeMoodlet(state, v, 'damp_cloak');
    grantMoodlet(state, content, bus, v, 'toasty_hearthside', 'frostward_tea');
  }
  if (resDef.category === 'crop' || resDef.category === 'crafted') {
    n.nourishment = Math.min(100, n.nourishment + 18);
  }

  if (favorite || resourceId === 'ghostberry_jam' || isTea) {
    v.spookedTimer = 0;
    removeMoodlet(state, v, 'spooked_by_mist');
    if (v.mood === 'spooked') v.mood = 'cozy';
  }
  n.belonging = Math.min(100, n.belonging + (favorite || isTea ? 20 : 12));
  mirrorNeedsToLegacyScalars(v);

  v.speechTopic = favorite || isTea ? 'bond_up' : 'cider';
  v.speechTimer = 4.0;

  if (v.activeFavor && v.activeFavor.kind === 'gift_item' && v.activeFavor.targetId === resourceId) {
    v.activeFavor.progress = Math.min(v.activeFavor.requiredCount, v.activeFavor.progress + 1);
  }
  if (v.activeWish && v.activeWish.kind === 'gift_item' && v.activeWish.targetId === resourceId) {
    v.activeWish.progress = Math.min(v.activeWish.requiredCount, v.activeWish.progress + 1);
    if (v.activeFavor && v.activeFavor.id === v.activeWish.id) {
      v.activeFavor.progress = v.activeWish.progress;
    }
  }

  recordVillagerMemory(state, v, {
    kind: 'received_gift',
    summary: favorite
      ? `Received beloved ${resDef.label} from the Keeper!`
      : `Received a thoughtful gift of ${resDef.label}`,
    tx: Math.floor(v.x),
    ty: Math.floor(v.y),
    layer: v.layer,
    day: state.day,
    valence: favorite ? 14 : 8,
  });

  const { hearts, heartUp } = addPlayerFriendship(state, content, v, pts);
  state.cozinessDirty = true;
  state.uiRevision++;

  bus.emit('villager:gifted', {
    villagerId: v.id,
    resourceId,
    favorite,
    wx: v.x,
    wy: v.y,
    hearts,
    heartUp,
  });
  return { ok: true, reason: 'ok', entityId: v.id };
}

export function completeFavor(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  villagerId: EntityId,
): CommandResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  const v = state.villagers.get(villagerId);
  if (!v || (!v.activeFavor && !v.activeWish)) {
    return { ok: false, reason: 'not_found' };
  }

  const wish = v.activeWish;
  const favor = v.activeFavor;
  const wishReady = wish !== null && wish.progress >= wish.requiredCount;
  const favorReady = favor !== null && favor.progress >= favor.requiredCount;

  if (!wishReady && !favorReady) {
    return { ok: false, reason: 'insufficient_resources' };
  }

  const rewardEmbers = wish ? wish.rewardEmbers : favor!.rewardEmbers;
  const rewardFriendship = wish ? wish.rewardFriendship : favor!.rewardFriendship;
  state.wallet.embers += rewardEmbers;

  const n = syncExternalLegacyScalarsToNeeds(v);
  n.belonging = Math.min(100, n.belonging + 15);
  n.wonder = Math.min(100, n.wonder + 18);
  mirrorNeedsToLegacyScalars(v);

  v.activeFavor = null;
  v.activeWish = null;
  v.speechTopic = 'bond_up';
  v.speechTimer = 4.0;

  grantMoodlet(state, content, bus, v, 'fulfilled_hearts_wish', wish?.id ?? favor?.id);
  recordVillagerMemory(state, v, {
    kind: 'wish_granted',
    summary: wish ? `Had their wish "${wish.title}" fulfilled!` : 'Had a cozy town favor fulfilled!',
    tx: Math.floor(v.x),
    ty: Math.floor(v.y),
    layer: v.layer,
    day: state.day,
    valence: 20,
  });

  addPlayerFriendship(state, content, v, rewardFriendship);
  state.cozinessDirty = true;
  state.uiRevision++;

  if (wish) {
    bus.emit('villager:wishFulfilled', {
      villagerId: v.id,
      wishId: wish.id,
      title: wish.title,
      wx: v.x,
      wy: v.y,
    });
  }

  bus.emit('villager:favorCompleted', {
    villagerId: v.id,
    rewardEmbers,
    wx: v.x,
    wy: v.y,
  });
  return { ok: true, reason: 'ok', entityId: v.id };
}

function getTraitBondCompat(
  content: ContentRegistries,
  a: VillagerEntity,
  b: VillagerEntity,
  currentBond: number,
): { mult: number; prickly: boolean } {
  let multSum = 0;
  let count = 0;
  for (const t of [...a.traits, ...b.traits]) {
    const def = content.traits.tryGet(t);
    if (def) {
      multSum += def.bondRateMult;
      count++;
    }
  }
  let mult = count > 0 ? multSum / count : 1.0;

  const aGrumpy = a.traits.includes('grumpy_sweet');
  const bGrumpy = b.traits.includes('grumpy_sweet');
  const aChatty = a.traits.includes('chatty');
  const bChatty = b.traits.includes('chatty');
  const prickly = ((aGrumpy && bChatty) || (bGrumpy && aChatty)) && currentBond < 10;
  if (prickly) {
    mult *= 0.7;
  }
  return { mult, prickly };
}

function hasPropNear(
  state: SimState,
  x: number,
  y: number,
  layer: WorldLayer,
  radiusSq: number,
  predicate: (defId: string, level: number) => boolean,
): boolean {
  for (const b of state.buildings.values()) {
    if (b.ruined || b.layer !== layer) continue;
    if (!predicate(b.defId, b.level)) continue;
    const dx = b.tx + b.width * 0.5 - x;
    const dy = b.ty + b.height * 0.5 - y;
    if (dx * dx + dy * dy <= radiusSq) return true;
  }
  return false;
}

export function stepRelationships1Hz(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  spatialHash: SpatialHashGrid,
): void {
  if (state.phase === 'dawn_summary') return;

  const isRainOrStorm =
    state.weather.current === 'autumn_drizzle' ||
    state.weather.current === 'thunderstorm' ||
    state.weather.rainIntensity >= 0.3;

  const activeEvDef = state.activeEvent
    ? content.emergentEvents.tryGet(state.activeEvent.id)
    : undefined;
  const eventBondMult = activeEvDef ? activeEvDef.bondMultiplier : 1.0;

  for (const v of state.villagers.values()) {
    if (v.speechTimer > 0) {
      v.speechTimer = Math.max(0, v.speechTimer - 1);
      if (v.speechTimer === 0) {
        v.speechTopic = null;
      }
    }
    // Cozy hearth-gathering lift for villagers sheltering indoors or inside caves during rain/storms
    if (isRainOrStorm && (v.indoors || v.shelteredInCave)) {
      const n = syncExternalLegacyScalarsToNeeds(v);
      n.belonging = Math.min(100, n.belonging + 0.5);
      n.warmth = Math.min(100, n.warmth + 0.5);
      mirrorNeedsToLegacyScalars(v);
    }
  }

  if (state.villagers.size < 2) return;

  // Indoor/cave storm-shelter hearth gathering bonds during rain/storms
  if (isRainOrStorm) {
    const sheltered = Array.from(state.villagers.values()).filter(
      (v) => v.indoors || v.shelteredInCave,
    );
    for (let i = 0; i < sheltered.length; i++) {
      const a = sheltered[i];
      for (let j = i + 1; j < sheltered.length; j++) {
        const b = sheltered[j];
        const sameShelter =
          (a.shelteredInCave && b.shelteredInCave) ||
          (a.indoors && b.indoors && a.homeId === b.homeId);
        if (!sameShelter) continue;

        const na = syncExternalLegacyScalarsToNeeds(a);
        const nb = syncExternalLegacyScalarsToNeeds(b);
        na.belonging = Math.min(100, na.belonging + 1.0);
        nb.belonging = Math.min(100, nb.belonging + 1.0);
        mirrorNeedsToLegacyScalars(a);
        mirrorNeedsToLegacyScalars(b);

        if (a.speechTimer === 0 && b.speechTimer === 0 && state.rngSim.chance(0.25)) {
          const bondGain = Math.max(
            1,
            Math.round((state.buffs.frostwardDaysLeft > 0 ? 2 : 1) * eventBondMult),
          );
          const { newTier } = adjustVillagerBond(a, b, bondGain);
          a.speechTopic = 'cider';
          b.speechTopic = newTier ? 'bond_up' : 'cider';
          a.speechTimer = 4;
          b.speechTimer = 4;
          propagateRumorsBetweenVillagers(state, bus, a, b);
          if (newTier === 'hearthmate') state.cozinessDirty = true;
          state.uiRevision++;
          bus.emit('villager:socialized', {
            aId: a.id,
            bId: b.id,
            topic: 'cider',
            bondDelta: bondGain,
            newTier,
            wx: (a.x + b.x) * 0.5,
            wy: (a.y + b.y) * 0.5,
          });
        }
      }
    }
  }

  const useHash = spatialHash.count > 0;
  const allVillagers = useHash ? null : Array.from(state.villagers.values());

  for (const a of state.villagers.values()) {
    if (a.indoors) continue;

    let neighborCount = 0;
    if (useHash) {
      neighborCount = spatialHash.queryRadius(
        a.x,
        a.y,
        4.5,
        AGENT_FLAG_VILLAGER,
        NEARBY_BUFFER,
        a.layer,
      );
    }

    const processPair = (b: VillagerEntity): void => {
      if (b.id <= a.id || b.indoors || b.layer !== a.layer) return;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      if (dx * dx + dy * dy > 20.25) return; // 4.5^2

      // Friends cheer up spooked neighbors
      if (a.spookedTimer > 0 && b.spookedTimer <= 0 && (a.bonds[b.id] ?? 0) >= 25) {
        a.spookedTimer = Math.max(0, a.spookedTimer - 15);
        if (a.spookedTimer === 0) {
          removeMoodlet(state, a, 'spooked_by_mist');
          if (a.mood === 'spooked') a.mood = 'content';
        }
        b.speechTopic = 'bond_up';
        b.speechTimer = 3;
      } else if (b.spookedTimer > 0 && a.spookedTimer <= 0 && (b.bonds[a.id] ?? 0) >= 25) {
        b.spookedTimer = Math.max(0, b.spookedTimer - 15);
        if (b.spookedTimer === 0) {
          removeMoodlet(state, b, 'spooked_by_mist');
          if (b.mood === 'spooked') b.mood = 'content';
        }
        a.speechTopic = 'bond_up';
        a.speechTimer = 3;
      }

      // Throttle speech bubbles and bond ticks per pair
      if (a.speechTimer > 0 || b.speechTimer > 0) return;

      const midX = (a.x + b.x) * 0.5;
      const midY = (a.y + b.y) * 0.5;
      const isSocialBlock =
        a.scheduleBlock === 'midday_social' ||
        b.scheduleBlock === 'midday_social' ||
        a.currentAction === 'socialize_neighbor' ||
        b.currentAction === 'socialize_neighbor' ||
        a.currentAction === 'attend_town_event' ||
        b.currentAction === 'attend_town_event' ||
        state.isLanternNight ||
        state.buffs.festivalActiveTonight ||
        state.activeEvent !== null;
      const sharedWorkplace = a.workplaceId !== null && a.workplaceId === b.workplaceId;

      if (!isSocialBlock && !sharedWorkplace && !state.rngSim.chance(0.35)) {
        return;
      }

      const currentBond = a.bonds[b.id] ?? 0;
      const { mult: traitMult, prickly } = getTraitBondCompat(content, a, b, currentBond);

      let delta = isSocialBlock ? 4 : sharedWorkplace ? 3 : 2;
      if (state.isLanternNight || state.buffs.festivalActiveTonight) {
        delta *= 2;
      } else if (eventBondMult > 1.0) {
        delta *= eventBondMult;
      }
      if (state.buffs.frostwardDaysLeft > 0) {
        delta *= 1.2;
      }
      if (hasPropNear(state, midX, midY, a.layer, 9, (id) => id === 'autumn_bench')) {
        delta *= 1.25;
      }
      if (a.layer === 0 && hasPropNear(state, midX, midY, 0, 49, (id) => id === 'hearth_bonfire')) {
        delta *= 1.3;
      }
      if (a.layer === 0 && hasPropNear(state, midX, midY, 0, 36, (id) => id === 'wishing_lantern_arch')) {
        delta *= 1.15;
      }
      if (
        a.layer === 0 &&
        hasPropNear(state, midX, midY, 0, 36, (id, lvl) => id === 'hearth_bakery' && lvl >= 2)
      ) {
        delta *= 1.2;
      }
      if (
        a.homeId !== null &&
        a.homeId === b.homeId &&
        state.buildings.get(a.homeId)?.defId === 'autumn_townhouse'
      ) {
        delta *= 1.2;
      }

      let finalDelta = Math.max(1, Math.round(delta * traitMult));
      if (prickly && state.rngSim.chance(0.35)) {
        finalDelta = -2;
      }

      const { newTier } = adjustVillagerBond(a, b, finalDelta);
      const topic: SpeechTopic =
        finalDelta < 0
          ? 'grumble'
          : newTier
            ? 'bond_up'
            : state.isLanternNight || state.activeEvent?.id === 'bonfire_music_night'
              ? 'music'
              : state.rngSim.pick(SOCIAL_TOPICS);

      a.speechTopic = topic;
      b.speechTopic = newTier ? 'bond_up' : topic;
      a.speechTimer = 4;
      b.speechTimer = 4;

      const na = syncExternalLegacyScalarsToNeeds(a);
      const nb = syncExternalLegacyScalarsToNeeds(b);
      na.belonging = Math.min(100, na.belonging + 4);
      nb.belonging = Math.min(100, nb.belonging + 4);
      mirrorNeedsToLegacyScalars(a);
      mirrorNeedsToLegacyScalars(b);

      if (finalDelta > 0) {
        grantMoodlet(state, content, bus, a, 'cozy_neighbor_chat', `chat_${b.id}`);
        grantMoodlet(state, content, bus, b, 'cozy_neighbor_chat', `chat_${a.id}`);
      }
      // Trade rumors naturally along the social graph!
      propagateRumorsBetweenVillagers(state, bus, a, b);

      if (newTier === 'hearthmate') {
        state.cozinessDirty = true;
      }
      state.uiRevision++;

      bus.emit('villager:socialized', {
        aId: a.id,
        bId: b.id,
        topic,
        bondDelta: finalDelta,
        newTier,
        wx: midX,
        wy: midY,
      });
    };

    if (useHash) {
      for (let i = 0; i < neighborCount; i++) {
        const b = state.villagers.get(NEARBY_BUFFER[i]);
        if (b) processPair(b);
      }
    } else if (allVillagers) {
      for (let i = 0; i < allVillagers.length; i++) {
        processPair(allVillagers[i]);
      }
    }
  }
}

export function runDawnRelationshipUpdates(
  state: SimState,
  content: ContentRegistries,
  _bus: SimulationEventBus,
): void {
  const villagers = Array.from(state.villagers.values());

  for (const v of villagers) {
    ensureVillagerSocialArrays(v);
    v.chattedToday = false;
    v.giftedToday = false;

    // Preferred job daily Passion friendship (+4/day)
    if (v.jobId !== null && v.jobId === v.preferredJob) {
      addPlayerFriendship(state, content, v, 4);
    }

    // Living in a Cozy home (+3/day at Coziness >= 2★ or upgraded home)
    if (v.homeId !== null) {
      const home = state.buildings.get(v.homeId);
      if (home && !home.ruined && (state.cozinessStars >= 2 || home.level >= 2)) {
        addPlayerFriendship(state, content, v, 3);
      }
    }

    // Friends cheer Spooked neighbors at Dawn, and sunlight eases fright
    if (v.spookedTimer > 0) {
      v.spookedTimer = 0;
      removeMoodlet(state, v, 'spooked_by_mist');
      if (v.mood === 'spooked') v.mood = 'content';
    }

    // Prune expired rumors cleanly at Dawn
    for (let i = v.rumors.length - 1; i >= 0; i--) {
      if (v.rumors[i].expiresDay < state.day) {
        v.rumors.splice(i, 1);
      }
    }

    if (!v.activeWish && !v.activeFavor && state.rngSim.chance(0.45)) {
      const wish = generateVillagerWish(state, content, v);
      v.activeWish = wish;
      v.activeFavor = syncFavorFromWish(wish);
    }
  }

  // Daily coworker (+3) and neighboring-cottage (+3 within 5 tiles) horizontal bonds
  for (let i = 0; i < villagers.length; i++) {
    const a = villagers[i];
    const homeA = a.homeId !== null ? state.buildings.get(a.homeId) : undefined;
    for (let j = i + 1; j < villagers.length; j++) {
      const b = villagers[j];
      let bonus = 0;
      if (a.workplaceId !== null && a.workplaceId === b.workplaceId) {
        bonus += 3;
      }
      const homeB = b.homeId !== null ? state.buildings.get(b.homeId) : undefined;
      if (homeA && homeB && !homeA.ruined && !homeB.ruined) {
        const dx = homeA.tx - homeB.tx;
        const dy = homeA.ty - homeB.ty;
        if (dx * dx + dy * dy <= 25) {
          bonus += homeA.id === homeB.id && homeA.defId === 'autumn_townhouse' ? 4 : 3;
        }
      }
      if (bonus > 0) {
        adjustVillagerBond(a, b, bonus);
      }
    }
  }
}
