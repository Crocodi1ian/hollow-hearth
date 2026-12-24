import type { ContentRegistries } from '../../content/registry.ts';
import { getScheduleBlockForHour } from '../../core/clock.ts';
import type { SimulationEventBus } from '../../core/events.ts';
import type { VillagerMood } from '../../core/types.ts';
import type { SimState, VillagerEntity } from '../state.ts';
import { hasFestiveSquare } from './economySystem.ts';
import { hasGoodCompanyAura } from './relationshipSystem.ts';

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
  if (state.buffs.ciderDaysLeft > 0) score += 15;
  if (hasGoodCompanyAura(state, villager)) score += 8;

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
      v.social = Math.min(100, v.social + 12);
      v.warmth = Math.min(100, v.warmth + 8);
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

  for (const v of state.villagers.values()) {
    const isWatch = v.jobId === 'night_watch';

    // Phase overrides keep schedule responsive even when Dusk Bell is rung early
    if (state.phase === 'night') {
      v.scheduleBlock = isWatch ? 'night_patrol' : 'night_shelter';
    } else if (state.phase === 'dusk') {
      v.scheduleBlock = 'dusk_ritual';
    } else {
      v.scheduleBlock = getScheduleBlockForHour(state.clockHour, isWatch);
    }

    // 5-Heart Hearthkin & Pipistrelle Bat Night Watch immunity to Spooked panic
    if (v.playerFriendship >= 500 || (isWatch && pipistrelleActive)) {
      v.spookedTimer = 0;
    } else if (v.spookedTimer > 0) {
      const recovery = v.indoors ? 2.5 : 1.0;
      v.spookedTimer = Math.max(0, v.spookedTimer - recovery);
    }

    // 1. Warmth Need (0..100)
    let warmthTarget = Math.max(45, state.cabinWarmth);
    if (v.indoors) warmthTarget = Math.min(100, warmthTarget + 18);
    if (state.buffs.ciderDaysLeft > 0) warmthTarget = Math.min(100, warmthTarget + 15);
    if (emberActive && emberFox) {
      const dx = emberFox.x - v.x;
      const dy = emberFox.y - v.y;
      if (dx * dx + dy * dy <= 25) {
        warmthTarget = Math.min(100, warmthTarget + 14);
      }
    }
    if (v.warmth < warmthTarget) {
      v.warmth = Math.min(warmthTarget, v.warmth + (v.indoors ? 1.8 : 0.8));
    } else {
      const chillRate = state.phase === 'night' && !v.indoors ? 0.35 : 0.12;
      v.warmth = Math.max(warmthTarget, v.warmth - chillRate);
    }

    // 2. Rest Need (0..100)
    const isSleeping =
      v.scheduleBlock === 'night_shelter' || v.scheduleBlock === 'watch_sleep';
    if (isSleeping) {
      const hasHome = v.homeId !== null && !state.buildings.get(v.homeId)?.ruined;
      v.rest = Math.min(100, v.rest + (hasHome ? 2.8 : 1.8));
    } else if (
      v.scheduleBlock === 'morning_shift' ||
      v.scheduleBlock === 'afternoon_shift' ||
      v.scheduleBlock === 'night_patrol'
    ) {
      v.rest = Math.max(10, v.rest - 0.18);
    } else {
      v.rest = Math.min(100, v.rest + 0.35);
    }

    // 3. Social Need (0..100)
    if (v.scheduleBlock === 'midday_social' || state.isLanternNight) {
      v.social = Math.min(100, v.social + (state.isLanternNight ? 2.8 : 1.6));
    } else if (hasGoodCompanyAura(state, v)) {
      v.social = Math.min(100, v.social + 0.5);
    } else {
      v.social = Math.max(15, v.social - 0.1);
    }

    if (hasActiveBaker) {
      v.social = Math.min(100, v.social + 0.2);
      v.warmth = Math.min(100, v.warmth + 0.15);
    }
    if (festiveSquare) {
      v.social = Math.min(100, v.social + 0.25);
    }

    const nextMood = computeVillagerMood(state, v);
    if (nextMood !== v.mood) {
      v.mood = nextMood;
      state.cozinessDirty = true;
      state.uiRevision++;
    }
  }
}
