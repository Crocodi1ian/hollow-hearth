import type { ContentRegistries } from '../../content/registry.ts';
import type { SimulationEventBus } from '../../core/events.ts';
import type {
  CommandResult,
  EntityId,
  PetId,
  RecipeId,
  ResourceCost,
  ResourceId,
  ResourceWallet,
  VillagerMood,
} from '../../core/types.ts';
import { TILE_FLAG_PATH } from '../../world/types.ts';
import { computeCozinessStars, getWarmthTier } from '../state.ts';
import type { BuildingEntity, PetEntity, SimState, VillagerEntity } from '../types.ts';
import { stepCropWeatherHydration1Hz } from './farmingSystem.ts';

export const HEARTH_STOKE_COST: ResourceCost = { timber: 3, embers: 4 };
export const HEARTH_STOKE_WARMTH_GAIN = 25;

export function canAfford(wallet: Readonly<ResourceWallet>, cost: ResourceCost): boolean {
  for (const key of Object.keys(cost) as ResourceId[]) {
    const needed = cost[key] ?? 0;
    if (needed > 0 && wallet[key] < needed) {
      return false;
    }
  }
  return true;
}

export function spendResources(wallet: ResourceWallet, cost: ResourceCost): boolean {
  if (!canAfford(wallet, cost)) return false;
  for (const key of Object.keys(cost) as ResourceId[]) {
    const needed = cost[key] ?? 0;
    if (needed > 0) {
      wallet[key] = Math.max(0, wallet[key] - needed);
    }
  }
  return true;
}

export function creditResources(wallet: ResourceWallet, gain: ResourceCost): void {
  for (const key of Object.keys(gain) as ResourceId[]) {
    const amount = gain[key] ?? 0;
    if (amount > 0) {
      wallet[key] += amount;
    }
  }
}

export function scaleCost(cost: ResourceCost, factor: number): ResourceCost {
  if (factor <= 0) return {};
  const scaled: Partial<Record<ResourceId, number>> = {};
  for (const key of Object.keys(cost) as ResourceId[]) {
    const base = cost[key] ?? 0;
    if (base > 0) {
      scaled[key] = Math.max(1, Math.round(base * factor));
    }
  }
  return scaled;
}

export function applyTimberBuildDiscount(
  state: SimState,
  content: ContentRegistries,
  cost: ResourceCost,
): ResourceCost {
  if (!cost.timber || cost.timber <= 1) return cost;
  if (!hasVillagerPerk(state, content, 'seasoned_timber')) return cost;
  return {
    ...cost,
    timber: Math.max(1, Math.round(cost.timber * 0.9)),
  };
}

export function hasVillagerPerk(
  state: SimState,
  content: ContentRegistries,
  perkId: string,
): boolean {
  for (const v of state.villagers.values()) {
    if (!v.perkUnlocked && v.playerFriendship < 300) continue;
    const tmpl = content.villagers.tryGet(v.archetypeId);
    if (tmpl && tmpl.perkId === perkId) return true;
  }
  return false;
}

export function getPetStars(pet: Pick<PetEntity, 'affection'>): number {
  return Math.max(1, Math.min(5, Math.floor(pet.affection / 100)));
}

export function getPetScaledValue(
  state: SimState,
  content: ContentRegistries,
  petId: PetId,
): number {
  const pet = state.pets.get(petId);
  if (!pet || !pet.adopted) return 0;
  const def = content.pets.tryGet(petId);
  if (!def) return 0;
  const stars = getPetStars(pet);
  const t = (stars - 1) / 4;
  return def.perkTier1Value + (def.perkTier5Value - def.perkTier1Value) * t;
}

export function getMoodEfficiencyMultiplier(mood: VillagerMood): number {
  switch (mood) {
    case 'radiant':
      return 1.2;
    case 'cozy':
      return 1.1;
    case 'content':
      return 1.0;
    case 'tired':
      return 0.85;
    case 'spooked':
      return 0.85;
  }
}

export function hasFestiveSquare(state: SimState): boolean {
  const bakeries: Array<{ x: number; y: number }> = [];
  const banners: Array<{ x: number; y: number }> = [];

  for (const b of state.buildings.values()) {
    if (b.ruined || b.layer !== 0) continue;
    if (b.defId === 'hearth_bakery') {
      bakeries.push({ x: b.tx + b.width * 0.5, y: b.ty + b.height * 0.5 });
    } else if (b.defId === 'festival_banner') {
      banners.push({ x: b.tx + 0.5, y: b.ty + 0.5 });
    }
  }
  if (bakeries.length === 0 || banners.length < 4) return false;

  for (const bakery of bakeries) {
    let nearCount = 0;
    for (const banner of banners) {
      const dx = banner.x - bakery.x;
      const dy = banner.y - bakery.y;
      if (dx * dx + dy * dy <= 100) {
        nearCount++;
        if (nearCount >= 4) return true;
      }
    }
  }
  return false;
}

export interface CozinessBreakdown {
  readonly score: number;
  readonly stars: number;
  readonly festiveSquare: boolean;
}

export function computeTownCoziness(
  state: SimState,
  content: ContentRegistries,
): CozinessBreakdown {
  const decorMult = hasVillagerPerk(state, content, 'festive_spirit') ? 1.2 : 1.0;
  let score = 0;

  for (const b of state.buildings.values()) {
    if (b.ruined) continue;
    const def = content.buildings.get(b.defId);
    let bCoziness: number;
    if (b.defId === 'cabin_hearth') {
      const tierIdx = Math.min(content.cabinTiers.length - 1, Math.max(0, b.level - 1));
      bCoziness = content.cabinTiers[tierIdx].coziness;
    } else {
      bCoziness = b.level > 1 ? Math.round(def.coziness * 1.65) : def.coziness;
    }
    if (def.category === 'decor') {
      bCoziness *= decorMult;
    }
    score += bCoziness;
  }

  // Cobblestone path tiles stored as tile flags on both Surface & Cavern layers (+0.5 each)
  const surfFlags = state.world.grid.tileFlags;
  const caveFlags = state.world.cavern.tileFlags;
  let pathTiles = 0;
  for (let i = 0; i < surfFlags.length; i++) {
    if ((surfFlags[i] & TILE_FLAG_PATH) !== 0) {
      pathTiles++;
    }
  }
  for (let i = 0; i < caveFlags.length; i++) {
    if ((caveFlags[i] & TILE_FLAG_PATH) !== 0) {
      pathTiles++;
    }
  }
  score += pathTiles * 0.5 * decorMult;

  // Deepheart Crystal Sanctum optional cavern landmark bonus (+25 Coziness)
  if (state.deepheartCleansed || state.shrines.get('deepheart_sanctum')?.cleansed) {
    score += 25;
  }

  // Villager mood contributions + Hearthmate shared-home coziness bonus (+6 per pair)
  const seenPairs = new Set<string>();
  for (const v of state.villagers.values()) {
    if (v.mood === 'radiant') score += 6;
    else if (v.mood === 'cozy') score += 3;
    else if (v.mood === 'content') score += 1;

    if (v.homeId !== null) {
      for (const [otherKey, bond] of Object.entries(v.bonds)) {
        if (bond < 85) continue;
        const otherId = Number(otherKey);
        const other = state.villagers.get(otherId);
        if (!other || other.homeId !== v.homeId) continue;
        const pairKey = v.id < otherId ? `${v.id}:${otherId}` : `${otherId}:${v.id}`;
        if (!seenPairs.has(pairKey)) {
          seenPairs.add(pairKey);
          score += 6;
        }
      }
    }
  }

  // Adopted pet star contributions (3..15 per adopted pet)
  for (const pet of state.pets.values()) {
    if (!pet.adopted) continue;
    score += getPetStars(pet) * 3;
  }

  const festiveSquare = hasFestiveSquare(state);
  if (festiveSquare) score += 15;
  if (state.isLanternNight || state.buffs.festivalActiveTonight) score += 15;

  const rounded = Math.round(score);
  return {
    score: rounded,
    stars: computeCozinessStars(rounded),
    festiveSquare,
  };
}

export function recomputeCoziness(state: SimState, content: ContentRegistries): number {
  const prevScore = state.cozinessScore;
  const result = computeTownCoziness(state, content);
  state.cozinessScore = result.score;
  state.cozinessStars = result.stars;
  state.cozinessDirty = false;
  if (result.score !== prevScore) {
    state.uiRevision++;
  }
  return result.score - prevScore;
}

export function computeVillagerJobEfficiency(
  state: SimState,
  content: ContentRegistries,
  villager: VillagerEntity,
): number {
  let mult = getMoodEfficiencyMultiplier(villager.mood);
  if (villager.jobId !== null && villager.jobId === villager.preferredJob) {
    mult *= 1.2;
  }
  const hearts = Math.floor(villager.playerFriendship / 100);
  if (hearts >= 5) mult *= 1.25;
  else if (hearts >= 2) mult *= 1.1;

  let traitSpeed = 0;
  for (const t of villager.traits) {
    const tDef = content.traits.tryGet(t);
    if (tDef) traitSpeed += tDef.speedBonus;
  }
  mult *= 1 + traitSpeed;

  // Good Company proximity aura (+15% when working near a Good Friend/Hearthmate on same layer)
  for (const other of state.villagers.values()) {
    if (other.id === villager.id || other.indoors || other.layer !== villager.layer) continue;
    if ((villager.bonds[other.id] ?? 0) < 55) continue;
    const dx = other.x - villager.x;
    const dy = other.y - villager.y;
    if (dx * dx + dy * dy <= 36) {
      mult *= 1.15;
      break;
    }
  }

  return mult;
}

export function applyDailyJobOutputs(
  state: SimState,
  content: ContentRegistries,
): ResourceCost {
  const totals: Partial<Record<ResourceId, number>> = {};
  const addTotal = (id: ResourceId, amt: number): void => {
    if (amt <= 0) return;
    state.wallet[id] += amt;
    totals[id] = (totals[id] ?? 0) + amt;
  };

  for (const v of state.villagers.values()) {
    if (v.jobId === null) continue;
    const jobDef = content.jobs.tryGet(v.jobId);
    if (!jobDef) continue;

    const workplace = v.workplaceId !== null ? state.buildings.get(v.workplaceId) ?? null : null;
    const eff = computeVillagerJobEfficiency(state, content, v);

    // Handle workplaceId === null (e.g. Quick Hamlet Pippa) gracefully at 0.75x
    let stationMult = 1.0;
    if (workplace === null) {
      stationMult = 0.75;
    } else if (workplace.ruined) {
      stationMult = 0.5;
    } else if (workplace.level >= 2 && workplace.defId === 'lumber_mill') {
      stationMult = 1.35;
    }

    for (const key of Object.keys(jobDef.dailyOutputs) as ResourceId[]) {
      const base = jobDef.dailyOutputs[key] ?? 0;
      if (base > 0) {
        addTotal(key, Math.max(1, Math.round(base * eff * stationMult)));
      }
    }

    if (workplace && !workplace.ruined && workplace.level >= 2) {
      for (const key of Object.keys(jobDef.tier2BonusOutputs) as ResourceId[]) {
        const bonus = jobDef.tier2BonusOutputs[key] ?? 0;
        if (bonus > 0) {
          addTotal(key, Math.max(1, Math.round(bonus * Math.min(1.5, eff))));
        }
      }
    }
  }

  // Weathervane Windmills generate daily bonus Embers (2x during Leaf Gales!)
  const weatherDef = content.weathers.tryGet(state.weather.current);
  const windEmberMult = weatherDef ? weatherDef.windmillEmberMult : 1.0;
  for (const b of state.buildings.values()) {
    if (b.ruined || b.defId !== 'weathervane_windmill' || b.constructionProgress < 1) continue;
    const baseDaily = b.level > 1 ? 10 : 6;
    addTotal('embers', Math.max(1, Math.round(baseDaily * windEmberMult)));
  }

  return totals;
}

export function stokeHearth(
  state: SimState,
  _content: ContentRegistries,
  bus: SimulationEventBus,
): CommandResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  if (state.cabinWarmth >= state.cabinMaxWarmth) {
    return { ok: false, reason: 'already_full_warmth' };
  }
  if (!spendResources(state.wallet, HEARTH_STOKE_COST)) {
    return { ok: false, reason: 'insufficient_resources' };
  }

  state.cabinWarmth = Math.min(state.cabinMaxWarmth, state.cabinWarmth + HEARTH_STOKE_WARMTH_GAIN);
  state.wardFieldDirty = true;
  state.lightsDirty = true;
  state.uiRevision++;

  const cabin = state.buildings.get(state.cabinBuildingId);
  const tx = cabin ? cabin.tx : state.world.cabinAnchor.tx;
  const ty = cabin ? cabin.ty : state.world.cabinAnchor.ty;
  bus.emit('cabin:stoked', {
    tx,
    ty,
    warmth: state.cabinWarmth,
    warmthTier: getWarmthTier(state.cabinWarmth),
  });
  return { ok: true, reason: 'ok', entityId: state.cabinBuildingId };
}

export function upgradeCabin(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
): CommandResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  const cabin = state.buildings.get(state.cabinBuildingId);
  if (!cabin) {
    return { ok: false, reason: 'not_found' };
  }
  if (cabin.level >= content.cabinTiers.length) {
    return { ok: false, reason: 'max_level' };
  }

  const nextTier = content.cabinTiers[cabin.level];
  if (!nextTier || !nextTier.upgradeCost) {
    return { ok: false, reason: 'max_level' };
  }

  const effectiveCost = applyTimberBuildDiscount(state, content, nextTier.upgradeCost);
  if (!spendResources(state.wallet, effectiveCost)) {
    return { ok: false, reason: 'insufficient_resources' };
  }

  const hpGain = Math.max(0, nextTier.maxHp - cabin.maxHp);
  cabin.level = nextTier.level;
  cabin.maxHp = nextTier.maxHp;
  cabin.hp = Math.min(cabin.maxHp, cabin.hp + Math.max(hpGain, Math.ceil(cabin.maxHp * 0.4)));
  cabin.ruined = false;
  state.cabinWarmth = Math.min(state.cabinMaxWarmth, state.cabinWarmth + 20);

  state.wardFieldDirty = true;
  state.lightsDirty = true;
  state.cozinessDirty = true;
  state.uiRevision++;

  bus.emit('cabin:upgraded', {
    newLevel: cabin.level,
    tx: cabin.tx,
    ty: cabin.ty,
  });
  return { ok: true, reason: 'ok', entityId: cabin.id };
}

export function craftRecipe(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  recipeId: RecipeId,
): CommandResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  const recipe = content.recipes.tryGet(recipeId);
  if (!recipe) {
    return { ok: false, reason: 'not_found' };
  }

  let station: BuildingEntity | null = null;
  let hasT2Apothecary = false;
  for (const b of state.buildings.values()) {
    if (b.ruined) continue;
    if (b.defId === recipe.stationBuildingId) {
      station = b;
      if (b.defId === 'apothecary_hut' && b.level >= 2) {
        hasT2Apothecary = true;
      }
    } else if (recipe.stationBuildingId === 'cabin_hearth' && b.defId === 'hearth_bakery') {
      station ??= b;
    }
  }
  if (!station) {
    return { ok: false, reason: 'tier_locked' };
  }

  if (!spendResources(state.wallet, recipe.inputs)) {
    return { ok: false, reason: 'insufficient_resources' };
  }

  let count = recipe.outputAmount;
  if (recipe.stationBuildingId === 'apothecary_hut' && hasT2Apothecary && state.rngSim.chance(0.25)) {
    count *= 2;
  }
  state.wallet[recipe.outputResourceId] += count;
  state.uiRevision++;

  bus.emit('recipe:crafted', {
    recipeId,
    count,
    wx: station.tx + station.width * 0.5,
    wy: station.ty + station.height * 0.5,
  });
  return { ok: true, reason: 'ok', entityId: station.id };
}

function pickCrystalLensTarget(
  state: SimState,
  preferredEntityId?: EntityId,
): BuildingEntity | null {
  if (preferredEntityId !== undefined) {
    const candidate = state.buildings.get(preferredEntityId);
    if (
      candidate &&
      !candidate.ruined &&
      candidate.layer === 0 &&
      (candidate.defId === 'hearth_beacon' || candidate.defId === 'lantern_spire') &&
      !candidate.crystalLensInstalled
    ) {
      return candidate;
    }
  }

  // Prefer furthest intact un-lensed Lantern Spire or Hearth Beacon from Cabin so frontier expands!
  const cx = state.world.cabinAnchor.tx + 1.5;
  const cy = state.world.cabinAnchor.ty + 1.5;
  let best: BuildingEntity | null = null;
  let bestScore = -Infinity;

  for (const b of state.buildings.values()) {
    if (b.ruined || b.layer !== 0 || b.crystalLensInstalled) continue;
    if (b.defId !== 'hearth_beacon' && b.defId !== 'lantern_spire') continue;
    const dist = Math.hypot(b.tx + 0.5 - cx, b.ty + 0.5 - cy);
    const score = (b.defId === 'lantern_spire' ? 10 : 0) + b.level * 5 + dist;
    if (score > bestScore) {
      bestScore = score;
      best = b;
    }
  }
  return best;
}

export function useCraftedItem(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  recipeId: RecipeId,
  targetVillagerId?: EntityId,
): CommandResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  const recipe = content.recipes.tryGet(recipeId);
  if (!recipe) {
    return { ok: false, reason: 'not_found' };
  }

  const isConsumable =
    recipe.warmthDelta > 0 ||
    recipe.moraleDelta > 0 ||
    recipe.clearsSpooked ||
    recipe.overbrightNights > 0 ||
    recipe.triggersFestival ||
    (recipe.stormShieldDays ?? 0) > 0 ||
    (recipe.crystalLensBonus ?? 0) > 0;
  if (!isConsumable) {
    return { ok: false, reason: 'not_found' };
  }

  if (state.wallet[recipe.outputResourceId] < 1) {
    return { ok: false, reason: 'insufficient_resources' };
  }

  let targetVillager: VillagerEntity | undefined;
  let upgradedLensTarget: BuildingEntity | null = null;

  if (recipeId === 'crystal_lens') {
    upgradedLensTarget = pickCrystalLensTarget(state, targetVillagerId);
  } else if (targetVillagerId !== undefined) {
    targetVillager = state.villagers.get(targetVillagerId);
    if (!targetVillager) {
      return { ok: false, reason: 'not_found' };
    }
  }

  state.wallet[recipe.outputResourceId] -= 1;

  const extraDuration = hasVillagerPerk(state, content, 'potent_brews') ? 1 : 0;

  if (recipe.warmthDelta > 0) {
    state.cabinWarmth = Math.min(state.cabinMaxWarmth, state.cabinWarmth + recipe.warmthDelta);
    state.wardFieldDirty = true;
    state.lightsDirty = true;
    const cabin = state.buildings.get(state.cabinBuildingId);
    bus.emit('cabin:stoked', {
      tx: cabin ? cabin.tx : state.world.cabinAnchor.tx,
      ty: cabin ? cabin.ty : state.world.cabinAnchor.ty,
      warmth: state.cabinWarmth,
      warmthTier: getWarmthTier(state.cabinWarmth),
    });
  }

  if (recipeId === 'pumpkin_cider') {
    state.buffs.ciderDaysLeft = Math.max(state.buffs.ciderDaysLeft, 1 + extraDuration);
  }
  if (recipeId === 'frostward_tea' || (recipe.stormShieldDays ?? 0) > 0) {
    const days = (recipe.stormShieldDays ?? 2) + extraDuration;
    state.buffs.frostwardDaysLeft = Math.max(state.buffs.frostwardDaysLeft, days);
  }
  if (recipeId === 'warding_incense') {
    state.buffs.incenseNightsLeft = Math.max(
      state.buffs.incenseNightsLeft,
      recipe.overbrightNights + extraDuration,
    );
  }
  if (recipeId === 'hearth_oil') {
    state.buffs.hearthOilNightsLeft = Math.max(
      state.buffs.hearthOilNightsLeft,
      recipe.overbrightNights + extraDuration,
    );
  }

  // Crystal Lens permanently upgrades an eligible Hearth Beacon / Lantern Spire (+2 fog/light range)
  if (recipeId === 'crystal_lens') {
    if (upgradedLensTarget) {
      upgradedLensTarget.crystalLensInstalled = true;
      upgradedLensTarget.overbright = true;
    } else {
      // Fallback: if all beacons already have lenses or none built yet, install on Cabin Hearth!
      const cabin = state.buildings.get(state.cabinBuildingId);
      if (cabin) {
        cabin.crystalLensInstalled = true;
        cabin.overbright = true;
        upgradedLensTarget = cabin;
      }
    }
    state.buffs.incenseNightsLeft = Math.max(
      state.buffs.incenseNightsLeft,
      Math.max(1, recipe.overbrightNights),
    );
    state.wardFieldDirty = true;
    state.lightsDirty = true;
  }

  if (recipe.overbrightNights > 0) {
    for (const b of state.buildings.values()) {
      if (b.ruined) continue;
      const bDef = content.buildings.get(b.defId);
      if (bDef.isFogAnchor && bDef.overbrightBonus > 0) {
        b.overbright = true;
      }
    }
    state.wardFieldDirty = true;
    state.lightsDirty = true;
  }

  const applyToVillager = (v: VillagerEntity): void => {
    if (recipe.clearsSpooked) {
      v.spookedTimer = 0;
      if (v.mood === 'spooked') v.mood = 'content';
    }
    if (recipe.moraleDelta > 0) {
      v.social = Math.min(100, v.social + recipe.moraleDelta);
      v.warmth = Math.min(100, v.warmth + Math.round(recipe.moraleDelta * 0.6));
      v.rest = Math.min(100, v.rest + Math.round(recipe.moraleDelta * 0.6));
    }
  };

  if (targetVillager) {
    applyToVillager(targetVillager);
  } else if (recipe.clearsSpooked || recipe.moraleDelta > 0) {
    for (const v of state.villagers.values()) {
      applyToVillager(v);
    }
  }

  if (recipe.triggersFestival) {
    state.buffs.festivalActiveTonight = true;
    state.isLanternNight = true;
    if (!state.peacefulMode) {
      state.moonModifier = 'all_hallows';
    }
    bus.emit('festival:lanternNight', {
      day: state.day,
      attendees: state.villagers.size,
    });
    bus.emit('notice:feedback', {
      code: 'lantern_night',
      severity: 'good',
      param: recipeId,
    });
  }

  state.cozinessDirty = true;
  state.uiRevision++;
  return {
    ok: true,
    reason: 'ok',
    entityId: upgradedLensTarget?.id ?? targetVillager?.id,
  };
}

export function stepEconomy1Hz(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
): void {
  if (state.phase === 'dawn_summary') return;

  // 1 Hz Rain, Wetness & Stream crop auto-hydration coupling
  stepCropWeatherHydration1Hz(state, content, bus);

  if (state.cozinessDirty) {
    recomputeCoziness(state, content);
  }

  const weatherDef = content.weathers.tryGet(state.weather.current);

  // Periodic Weathervane Windmill Ember pulse during Day/Dusk (2x in Leaf Gale!)
  if ((state.phase === 'day' || state.phase === 'dusk') && state.tick > 0 && state.tick % 900 === 0) {
    const windMult = weatherDef ? weatherDef.windmillEmberMult : 1.0;
    let windEmbers = 0;
    for (const b of state.buildings.values()) {
      if (b.ruined || b.defId !== 'weathervane_windmill' || b.constructionProgress < 1) continue;
      windEmbers += Math.max(1, Math.round((b.level > 1 ? 2 : 1) * windMult));
    }
    if (windEmbers > 0) {
      state.wallet.embers += windEmbers;
      state.uiRevision++;
    }
  }

  // Hearth warmth retention & gentle weather-modulated decay
  const prevTier = getWarmthTier(state.cabinWarmth);
  if (state.buffs.hearthOilNightsLeft > 0) {
    // Bog-Peat Hearth Oil auto-stokes and stabilizes warmth
    if (state.cabinWarmth < 85) {
      state.cabinWarmth = Math.min(85, state.cabinWarmth + 0.35);
    }
  } else {
    let baseDecay = state.phase === 'night' ? 0.22 : state.phase === 'dusk' ? 0.06 : 0.02;
    baseDecay *= content.difficulties[state.difficulty].warmthDecayMult;

    // Weather warmth decay modulation (1.25x in Thunderstorm, 1.2x in Frost), buffered by Frostward Tea & Deepheart Blessing
    let weatherWarmthMult = weatherDef ? weatherDef.warmthDecayMult : 1.0;
    const hasFrostward = state.buffs.frostwardDaysLeft > 0;
    const hasDeepheartShield = state.buffs.deepheartShieldToday || state.deepheartCleansed;
    if (hasFrostward || hasDeepheartShield) {
      weatherWarmthMult = Math.min(1.0, weatherWarmthMult);
    }
    baseDecay *= weatherWarmthMult;

    if (hasFrostward) {
      baseDecay *= 0.7;
    }
    if (hasDeepheartShield) {
      baseDecay *= 0.8;
    }

    const brambleRetention = getPetScaledValue(state, content, 'bramble_cat');
    baseDecay *= Math.max(0.5, 1 - brambleRetention / 100);

    // Bramble storm/frost cozy porch warmth bonus
    if (
      brambleRetention > 0 &&
      (state.weather.current === 'thunderstorm' || state.weather.current === 'moonlit_frost')
    ) {
      baseDecay *= 0.85;
    }

    if (hasVillagerPerk(state, content, 'warm_oven_aroma')) {
      baseDecay *= 0.8;
    }
    if (state.shrines.get('hollow_hearth_stump')?.cleansed) {
      baseDecay *= 0.85;
    }
    if (state.buffs.ciderDaysLeft > 0) {
      baseDecay *= 0.65;
    }

    state.cabinWarmth = Math.max(0, state.cabinWarmth - baseDecay);
  }

  if (getWarmthTier(state.cabinWarmth) !== prevTier) {
    state.wardFieldDirty = true;
    state.lightsDirty = true;
    state.uiRevision++;
  }

  // Keep beacons Overbright while Incense or Hearth Oil buffs are active
  if (state.buffs.incenseNightsLeft > 0 || state.buffs.hearthOilNightsLeft > 0) {
    let changed = false;
    for (const b of state.buildings.values()) {
      if (b.ruined || b.overbright) continue;
      const bDef = content.buildings.get(b.defId);
      if (bDef.isFogAnchor && bDef.overbrightBonus > 0) {
        b.overbright = true;
        changed = true;
      }
    }
    if (changed) {
      state.wardFieldDirty = true;
      state.lightsDirty = true;
    }
  }
}
