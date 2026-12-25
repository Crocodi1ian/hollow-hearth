import type { ContentRegistries } from '../../content/registry.ts';
import { getScheduleBlockForHour } from '../../core/clock.ts';
import type { SimulationEventBus } from '../../core/events.ts';
import type { VillagerMood } from '../../core/types.ts';
import { CAVERN_BIOME_INDEX_TO_ID } from '../../world/types.ts';
import type { SimState, VillagerEntity } from '../types.ts';
import { hasFestiveSquare } from './economySystem.ts';
import { hasGoodCompanyAura } from './relationshipSystem.ts';
import {
  computeMoodletDeltaSum,
  mirrorNeedsToLegacyScalars,
  syncExternalLegacyScalarsToNeeds,
} from './socialMemorySystem.ts';

export function isLanternNightEligible(state: SimState): boolean {
  if (state.buffs.festivalActiveTonight) return true;
  if (state.day % 4 !== 0) return false;
  for (const b of state.buildings.values()) {
    if (!b.ruined && b.defId === 'hearth_bakery') return true;
  }
  return false;
}

export function computeVillagerMood(
  state: SimState,
  villager: VillagerEntity,
): VillagerMood {
  if (villager.spookedTimer > 0) return 'spooked';

  let score = (villager.warmth + villager.rest + villager.social) / 3;
  // Rev 5.0 Storybook Moodlets feed directly into villager morale!
  score += computeMoodletDeltaSum(villager);

  if (state.buffs.ciderDaysLeft > 0) score += 15;
  if (state.buffs.frostwardDaysLeft > 0) score += 10;
  if (hasGoodCompanyAura(state, villager)) score += 8;

  // Dynamic weather morale coupling
  const weather = state.weather.current;
  const sheltered = villager.indoors || villager.shelteredInCave || villager.layer === 1;
  const chillProtected =
    state.buffs.frostwardDaysLeft > 0 || state.buffs.deepheartShieldToday;

  if (weather === 'golden_autumn') {
    score += 5;
  } else if (weather === 'autumn_drizzle') {
    score += 2;
  } else if (weather === 'thunderstorm') {
    score += sheltered || chillProtected ? 4 : -4;
  } else if (weather === 'moonlit_frost') {
    score += sheltered || chillProtected ? 3 : -1;
  }

  if (score >= 85 && villager.rest >= 55 && villager.warmth >= 55) return 'radiant';
  if (score >= 68) return 'cozy';
  if (score >= 45) return 'content';
  return 'tired';
}

export function stepSchedules(
  state: SimState,
  _content: ContentRegistries,
  bus: SimulationEventBus,
): void {
  if (state.phase === 'dawn_summary') return;

  // Non-FOMO every-4th-day Lantern Night at Hearth Bakery/Tavern
  if (
    !state.isLanternNight &&
    (state.phase === 'dusk' || state.clockHour >= 17.0) &&
    isLanternNightEligible(state)
  ) {
    state.isLanternNight = true;
    state.cozinessDirty = true;
    state.uiRevision++;

    for (const v of state.villagers.values()) {
      const n = syncExternalLegacyScalarsToNeeds(v);
      n.belonging = Math.min(100, n.belonging + 12);
      n.warmth = Math.min(100, n.warmth + 8);
      mirrorNeedsToLegacyScalars(v);
      if (v.spookedTimer > 0) v.spookedTimer = 0;
    }

    bus.emit('festival:lanternNight', {
      day: state.day,
      attendees: state.villagers.size,
    });
    bus.emit('notice:feedback', {
      code: 'lantern_night',
      severity: 'good',
    });
  }

  let hasActiveBaker = false;
  for (const v of state.villagers.values()) {
    if (v.jobId === 'baker_innkeeper' && v.spookedTimer <= 0) {
      hasActiveBaker = true;
      break;
    }
  }
  const festiveSquare = hasFestiveSquare(state);
  const emberFox = state.pets.get('ember_fox');
  const emberActive = Boolean(emberFox && emberFox.adopted);
  const pipistrelleActive = Boolean(state.pets.get('pipistrelle_bat')?.adopted);

  const weather = state.weather.current;
  const isRainOrStorm =
    weather === 'autumn_drizzle' ||
    weather === 'thunderstorm' ||
    state.weather.rainIntensity >= 0.3;
  const isHarshColdOrStorm =
    weather === 'thunderstorm' ||
    weather === 'moonlit_frost' ||
    state.weather.frostIntensity >= 0.5;
  const stormShielded =
    state.buffs.frostwardDaysLeft > 0 || state.buffs.deepheartShieldToday;
  const emberAuraRadiusSq = isHarshColdOrStorm ? 36 : 25;
  const emberAuraWarmthBonus = isHarshColdOrStorm ? 22 : 14;

  for (const v of state.villagers.values()) {
    const n = syncExternalLegacyScalarsToNeeds(v);
    const isWatch = v.jobId === 'night_watch';

    // Phase overrides keep advisory circadian block responsive even when Dusk Bell is rung early
    if (state.phase === 'night') {
      v.scheduleBlock = isWatch ? 'night_patrol' : 'night_shelter';
    } else if (state.phase === 'dusk') {
      v.scheduleBlock = 'dusk_ritual';
    } else {
      v.scheduleBlock = getScheduleBlockForHour(state.clockHour, isWatch);
    }

    // Weather rain/storm cloak visual state (surface outdoor villagers don hooded autumn cloaks!)
    v.wearingCloak = isRainOrStorm && !v.indoors && v.layer === 0;

    // 5-Heart Hearthkin & Pipistrelle Bat Night Watch immunity to Spooked panic
    if (v.playerFriendship >= 500 || (isWatch && pipistrelleActive)) {
      v.spookedTimer = 0;
    } else if (v.spookedTimer > 0) {
      const recovery = v.indoors || v.shelteredInCave ? 2.5 : 1.0;
      v.spookedTimer = Math.max(0, v.spookedTimer - recovery);
    }

    // 1. Warmth Need (0..100)
    let warmthTarget = Math.max(45, state.cabinWarmth);
    if (v.indoors) warmthTarget = Math.min(100, warmthTarget + 18);
    if (v.layer === 1) {
      const tx = Math.max(0, Math.min(state.world.cavern.width - 1, Math.floor(v.x)));
      const ty = Math.max(0, Math.min(state.world.cavern.height - 1, Math.floor(v.y)));
      const cBiome = CAVERN_BIOME_INDEX_TO_ID[state.world.cavern.biomeIndex[state.world.tileIndex(tx, ty)]];
      if (cBiome === 'thermal_spring') {
        warmthTarget = Math.min(100, warmthTarget + 20);
        n.rest = Math.min(100, n.rest + 0.8);
      } else {
        warmthTarget = Math.min(100, warmthTarget + 10);
      }
    }
    if (state.buffs.ciderDaysLeft > 0) warmthTarget = Math.min(100, warmthTarget + 15);
    if (state.buffs.frostwardDaysLeft > 0) warmthTarget = Math.min(100, warmthTarget + 16);
    if (emberActive && emberFox && emberFox.layer === v.layer) {
      const dx = emberFox.x - v.x;
      const dy = emberFox.y - v.y;
      if (dx * dx + dy * dy <= emberAuraRadiusSq) {
        warmthTarget = Math.min(100, warmthTarget + emberAuraWarmthBonus);
      }
    }

    if (n.warmth < warmthTarget) {
      n.warmth = Math.min(warmthTarget, n.warmth + (v.indoors || v.shelteredInCave ? 1.8 : 0.8));
    } else {
      let chillRate = state.phase === 'night' && !v.indoors && v.layer === 0 ? 0.35 : 0.12;
      if (isHarshColdOrStorm && !v.indoors && v.layer === 0 && !stormShielded) {
        chillRate = Math.max(chillRate, 0.45);
      } else if (stormShielded) {
        chillRate *= 0.4;
      }
      n.warmth = Math.max(warmthTarget, n.warmth - chillRate);
    }

    // 2. Rest Need (0..100)
    const isSleeping =
      v.scheduleBlock === 'night_shelter' || v.scheduleBlock === 'watch_sleep';
    if (isSleeping) {
      const hasHome = v.homeId !== null && !state.buildings.get(v.homeId)?.ruined;
      n.rest = Math.min(100, n.rest + (hasHome ? 2.8 : 1.8));
    } else if (
      v.scheduleBlock === 'morning_shift' ||
      v.scheduleBlock === 'afternoon_shift' ||
      v.scheduleBlock === 'night_patrol'
    ) {
      n.rest = Math.max(10, n.rest - 0.18);
    } else {
      n.rest = Math.min(100, n.rest + 0.35);
    }

    // 3. Social / Belonging Need (0..100)
    if (v.scheduleBlock === 'midday_social' || state.isLanternNight) {
      n.belonging = Math.min(100, n.belonging + (state.isLanternNight ? 2.8 : 1.6));
    } else if (hasGoodCompanyAura(state, v)) {
      n.belonging = Math.min(100, n.belonging + 0.5);
    } else {
      n.belonging = Math.max(15, n.belonging - 0.1);
    }

    // Cozy hearth-gathering lift while sheltering indoors or inside a cave during rain/storms
    if (isRainOrStorm && (v.indoors || v.shelteredInCave)) {
      n.belonging = Math.min(100, n.belonging + 0.45);
      n.warmth = Math.min(100, n.warmth + 0.4);
    }

    if (hasActiveBaker) {
      n.belonging = Math.min(100, n.belonging + 0.2);
      n.warmth = Math.min(100, n.warmth + 0.15);
    }
    if (festiveSquare) {
      n.belonging = Math.min(100, n.belonging + 0.25);
    }

    mirrorNeedsToLegacyScalars(v);

    const nextMood = computeVillagerMood(state, v);
    if (nextMood !== v.mood) {
      v.mood = nextMood;
      state.cozinessDirty = true;
      state.uiRevision++;
    }
  }
}
