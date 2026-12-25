import type { ContentRegistries } from '../../content/registry.ts';
import type { SimulationEventBus } from '../../core/events.ts';
import type { CommandResult, MoonModifier } from '../../core/types.ts';
import type {
  DawnSummary,
  PhaseTransitionSignal,
  SimState,
  SimSystemBundle,
} from '../types.ts';
import {
  placeBuilding,
  repairBuilding,
  runDawnTinkerAutoRepair,
  salvageBuilding,
  setTowerTargeting,
  stepBuildingAutoRepair,
  upgradeBuilding,
} from './buildingSystem.ts';
import { runDawnDeepheartBlessing } from './cavernSystem.ts';
import {
  applyDailyJobOutputs,
  craftRecipe,
  recomputeCoziness,
  stepEconomy1Hz,
  stokeHearth,
  upgradeCabin,
  useCraftedItem,
} from './economySystem.ts';
import { buySeed, clearObstacle, stepFarmingDaily, tendTile } from './farmingSystem.ts';
import {
  computeOnboardingPointer,
  markOnboardingFlag,
  restartOnboarding,
  skipOnboarding,
  stepOnboarding,
} from './onboardingSystem.ts';
import {
  adoptPet,
  petCompanion,
  runDawnPetPerks,
  stepPets,
  treatCompanion,
} from './petSystem.ts';
import {
  cleanseShrine,
  evaluateReclamationTier,
  lightGrandLighthouse,
  resetShrinesForDawn,
  stepProgression1Hz,
  useShrineBlessing,
} from './progressionSystem.ts';
import {
  chatVillager,
  completeFavor,
  giftVillager,
  runDawnRelationshipUpdates,
  stepRelationships1Hz,
} from './relationshipSystem.ts';
import { isLanternNightEligible, stepSchedules } from './scheduleSystem.ts';
import {
  assignVillagerHome,
  assignVillagerJob,
  resetVillagersForDawn,
  stepVillagers,
  tryEnqueueFerryVisitor,
  welcomeVisitor,
} from './villagerSystem.ts';

export const DAWN_HOUR = 6.0;
export const DUSK_HOUR = 17.5;
export const NIGHT_HOUR = 19.5;
export const NIGHT_CLOCK_DURATION_SECONDS = 90;

/**
 * Single authoritative Moon Modifier schedule (eliminating Rev 3's split-brain day%6 vs day%7 drift).
 * `sea_squall` integrates organically with WeatherSystem (`coastal_mist` / `leaf_gale`).
 */
export function computeMoonModifierForDay(
  day: number,
  peacefulMode: boolean,
  festivalActiveTonight: boolean,
  reclamationTier: number,
): MoonModifier {
  if (peacefulMode) return 'peaceful_autumn';
  if (festivalActiveTonight) return 'all_hallows';
  if (day >= 10 && day % 10 === 0) return 'blood_moon';
  if (day >= 5 && day % 5 === 0) return 'harvest_moon';
  if (reclamationTier >= 2 && day >= 4 && day % 6 === 3) return 'sea_squall';
  return 'none';
}

function isCozyPeaceful(state: SimState): boolean {
  return state.peacefulMode || state.sandboxRules.frontierMode === 'cozy_peaceful';
}

export function stepTime(
  state: SimState,
  _content: ContentRegistries,
  _bus: SimulationEventBus,
  dt: number,
): PhaseTransitionSignal {
  if (state.paused || state.phase === 'dawn_summary' || dt <= 0) {
    return 'none';
  }

  const timeFlow = state.sandboxRules.timeFlow;
  if (state.phase === 'day' && timeFlow === 'frozen_day') {
    return 'none';
  }
  const timeMult =
    timeFlow === 'relaxed' ? 0.5 : timeFlow === 'brisk' ? 1.5 : 1.0;
  const scaledDt = dt * timeMult;
  const peaceful = isCozyPeaceful(state);

  state.phaseElapsed += scaledDt;

  if (state.phase === 'day') {
    const hoursPerSec = (DUSK_HOUR - DAWN_HOUR) / Math.max(1, state.dayDurationSeconds);
    state.clockHour += hoursPerSec * scaledDt;
    if (state.clockHour >= DUSK_HOUR) {
      state.clockHour = DUSK_HOUR;
      state.phaseElapsed = 0;
      return 'to_dusk';
    }
    return 'none';
  }

  if (state.phase === 'dusk') {
    const hoursPerSec = (NIGHT_HOUR - DUSK_HOUR) / Math.max(1, state.duskDurationSeconds);
    state.clockHour += hoursPerSec * scaledDt;
    if (state.clockHour >= NIGHT_HOUR || state.phaseElapsed >= state.duskDurationSeconds) {
      state.clockHour = NIGHT_HOUR;
      state.phaseElapsed = 0;
      if (peaceful || state.buffs.festivalActiveTonight) {
        return 'to_dawn';
      }
      return 'to_night';
    }
    return 'none';
  }

  // phase === 'night'
  if (
    (peaceful || state.buffs.festivalActiveTonight) &&
    state.waveQueue.length === 0 &&
    state.enemies.size === 0
  ) {
    state.clockHour = DAWN_HOUR;
    return 'to_dawn';
  }

  const nightHours = 24 - NIGHT_HOUR + DAWN_HOUR; // 10.5 hours (19:30 -> 06:00)
  const nightRate = nightHours / NIGHT_CLOCK_DURATION_SECONDS;

  const prevHour = state.clockHour;
  const nextHour = (prevHour + nightRate * scaledDt) % 24;
  const crossedDawn = prevHour < DAWN_HOUR && nextHour >= DAWN_HOUR;
  if (crossedDawn) {
    state.clockHour = 5.95;
  } else {
    state.clockHour = nextHour;
  }

  if (
    state.phaseElapsed >= 1 &&
    state.enemies.size === 0 &&
    state.waveQueue.length === 0
  ) {
    state.clockHour = DAWN_HOUR;
    return 'to_dawn';
  }

  return 'none';
}

export function ringDuskBell(
  state: SimState,
  _content: ContentRegistries,
  bus: SimulationEventBus,
): CommandResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  if (state.phase === 'night') {
    return { ok: false, reason: 'not_day' };
  }

  if (state.phase === 'day') {
    state.phase = 'dusk';
    state.clockHour = DUSK_HOUR;
    state.phaseElapsed = 0;
    state.paused = false;

    if (!state.isLanternNight && isLanternNightEligible(state)) {
      state.isLanternNight = true;
      bus.emit('festival:lanternNight', {
        day: state.day,
        attendees: state.villagers.size,
      });
    }

    state.moonModifier = computeMoonModifierForDay(
      state.day,
      isCozyPeaceful(state),
      state.buffs.festivalActiveTonight,
      state.reclamationTier,
    );
    state.uiRevision++;

    bus.emit('phase:changed', {
      phase: 'dusk',
      day: state.day,
      moonModifier: state.moonModifier,
    });
    return { ok: true, reason: 'ok' };
  }

  // Second bell press during Dusk accelerates cleanly into Night/Dawn transition
  state.clockHour = NIGHT_HOUR;
  state.phaseElapsed = state.duskDurationSeconds;
  state.paused = false;
  state.uiRevision++;
  return { ok: true, reason: 'ok' };
}

export function resolveDawn(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  survived: boolean,
): DawnSummary {
  const nightNumber = state.day;
  const skippedCombat = isCozyPeaceful(state) || state.buffs.festivalActiveTonight;

  // Auto-collect any remaining drops so players never lose loot at Dawn
  for (const drop of state.drops.values()) {
    state.wallet.embers += drop.embers;
    state.wallet.timber += drop.timber;
    state.wallet.stone += drop.stone;
    state.wallet.witchstone += drop.witchstone;
    state.nightStats.embersCollected += drop.embers;
  }
  state.drops.clear();
  state.enemies.clear();
  state.projectiles.clear();
  state.waveQueue.length = 0;

  // Clear Night Sea-Fog cleanly at sunrise (bumping ONLY seaFogVersion, never miasmaVersion!)
  state.world.grid.seaFogCurr.fill(0);
  state.world.grid.seaFogNext.fill(0);
  state.world.grid.seaFogVersion++;
  state.weather.lightningFlash = 0;

  if (survived && !skippedCombat) {
    state.totalNightsSurvived += 1;
  }
  if (survived) {
    markOnboardingFlag(state, bus, 'survivedNight');
  }

  // Zero-punishment Cabin recovery
  const cabin = state.buildings.get(state.cabinBuildingId);
  if (cabin) {
    cabin.ruined = false;
    if (!survived) {
      cabin.hp = Math.max(cabin.hp, Math.ceil(cabin.maxHp * 0.5));
      state.cabinWarmth = Math.max(30, state.cabinWarmth);
    } else if (cabin.hp < cabin.maxHp) {
      cabin.hp = Math.min(cabin.maxHp, cabin.hp + Math.ceil(cabin.maxHp * 0.15));
    }
  }

  // Moon modifier dawn rewards
  let squallTimber = 0;
  if (survived && state.moonModifier === 'sea_squall') {
    squallTimber = 6;
    state.wallet.timber += squallTimber;
    state.wallet.sea_salt += 2;
  } else if (survived && state.moonModifier === 'harvest_moon') {
    const rareSeed = state.rngSim.chance(0.5) ? 'moonbloom' : 'cinder_apple';
    state.seeds[rareSeed] += 1;
  } else if (survived && state.moonModifier === 'blood_moon') {
    state.wallet.witchstone += 2;
    state.trophyUnlocked = true;
  }

  // Overnight town, life-sim, and subterranean cavern resolution
  const cropsMatured = stepFarmingDaily(state, content, bus);
  const buildingsRepaired = runDawnTinkerAutoRepair(state, content, bus);
  const jobGains = applyDailyJobOutputs(state, content);
  runDawnPetPerks(state, content, bus);
  runDawnRelationshipUpdates(state, content, bus);
  runDawnDeepheartBlessing(state, content, bus);
  resetShrinesForDawn(state);
  resetVillagersForDawn(state);

  // Cozy non-punishing morning provisions meal for villagers
  for (const v of state.villagers.values()) {
    if (state.wallet.provisions >= 1) {
      state.wallet.provisions -= 1;
      v.warmth = Math.min(100, v.warmth + 8);
      v.rest = Math.min(100, v.rest + 10);
      v.needs.warmth = Math.min(100, v.needs.warmth + 8);
      v.needs.rest = Math.min(100, v.needs.rest + 10);
      v.needs.nourishment = Math.min(100, v.needs.nourishment + 25);
    }
  }

  // Tick down multi-day/night buffs
  const hadFestival = state.buffs.festivalActiveTonight;
  if (state.buffs.ciderDaysLeft > 0) state.buffs.ciderDaysLeft--;
  if (state.buffs.incenseNightsLeft > 0) state.buffs.incenseNightsLeft--;
  if (state.buffs.hearthOilNightsLeft > 0) state.buffs.hearthOilNightsLeft--;
  if (state.buffs.frostwardDaysLeft > 0) state.buffs.frostwardDaysLeft--;
  state.buffs.festivalActiveTonight = false;
  state.isLanternNight = false;

  // Refresh beacon Overbright (baseline reclaimed territory NEVER recedes!)
  if (state.buffs.incenseNightsLeft <= 0 && state.buffs.hearthOilNightsLeft <= 0) {
    let hasLanternsmith = false;
    for (const v of state.villagers.values()) {
      if (v.jobId === 'lanternsmith') {
        hasLanternsmith = true;
        break;
      }
    }
    if (!hasLanternsmith) {
      for (const b of state.buildings.values()) {
        if (b.defId !== 'grand_lighthouse' && b.overbright) {
          b.overbright = false;
        }
      }
    }
  }

  const cozinessDelta = recomputeCoziness(state, content);
  evaluateReclamationTier(state, content, bus);
  tryEnqueueFerryVisitor(state, content, bus, hadFestival);

  const summary: DawnSummary = {
    nightNumber,
    survived,
    monstersDefeated: state.nightStats.monstersDefeated,
    embersEarned: state.nightStats.embersCollected + (jobGains.embers ?? 0),
    timberBonus: (jobGains.timber ?? 0) + squallTimber,
    stoneBonus: jobGains.stone ?? 0,
    cropsMatured,
    buildingsRepaired,
    cozinessDelta,
    reclaimedPct: state.reclaimedPct,
    bossDefeated: state.nightStats.bossDefeated,
  };

  state.lastDawnSummary = summary;
  state.phase = 'dawn_summary';
  state.clockHour = DAWN_HOUR;
  state.phaseElapsed = 0;
  state.wardFieldDirty = true;
  state.lightsDirty = true;
  state.flowFieldDirty = true;
  state.uiRevision++;

  bus.emit('dawn:resolved', {
    nightNumber,
    survived,
    repairedCount: buildingsRepaired,
    cropsMatured,
    bossDefeated: summary.bossDefeated,
  });
  return summary;
}

export function onDayStart(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
): void {
  state.phase = 'day';
  state.phaseElapsed = 0;
  if (state.clockHour < DAWN_HOUR || state.clockHour >= DUSK_HOUR) {
    state.clockHour = DAWN_HOUR;
  }

  state.nightStats.elapsed = 0;
  state.nightStats.monstersDefeated = 0;
  state.nightStats.embersCollected = 0;
  state.nightStats.bossDefeated = false;
  state.nightStats.totalWaveMonsters = 0;
  state.isLanternNight = false;

  state.moonModifier = computeMoonModifierForDay(
    state.day,
    isCozyPeaceful(state),
    state.buffs.festivalActiveTonight,
    state.reclamationTier,
  );

  // Clear Night Sea-Fog cleanly (bumping ONLY seaFogVersion)
  state.world.grid.seaFogCurr.fill(0);
  state.world.grid.seaFogVersion++;

  recomputeCoziness(state, content);
  evaluateReclamationTier(state, content, bus);
  stepOnboarding(state, bus);
  state.cachedOnboardingPointer = computeOnboardingPointer(state, content);
  state.uiRevision++;
}

/**
 * Single authoritative Dawn Summary dismissal: advances the calendar day, invokes `onDayStart`
 * exactly ONCE (fixing Rev 3's P1 double-fire bug), and emits `'phase:changed'`.
 */
export function dismissDawnSummary(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
): CommandResult {
  if (state.phase !== 'dawn_summary') {
    return { ok: false, reason: 'not_day' };
  }

  state.lastDawnSummary = null;
  state.day += 1;
  state.phase = 'day';
  state.clockHour = DAWN_HOUR;
  state.phaseElapsed = 0;

  onDayStart(state, content, bus);

  bus.emit('phase:changed', {
    phase: 'day',
    day: state.day,
    moonModifier: state.moonModifier,
  });
  return { ok: true, reason: 'ok' };
}

export type TownSystemBundle = Pick<
  SimSystemBundle,
  | 'stepTime'
  | 'onDayStart'
  | 'resolveDawn'
  | 'ringDuskBell'
  | 'dismissDawnSummary'
  | 'computeOnboardingPointer'
  | 'tendTile'
  | 'clearObstacle'
  | 'buySeed'
  | 'stepFarmingDaily'
  | 'placeBuilding'
  | 'upgradeBuilding'
  | 'repairBuilding'
  | 'salvageBuilding'
  | 'setTowerTargeting'
  | 'stepBuildingAutoRepair'
  | 'stepEconomy1Hz'
  | 'stokeHearth'
  | 'upgradeCabin'
  | 'craftRecipe'
  | 'useCraftedItem'
  | 'stepVillagers'
  | 'welcomeVisitor'
  | 'assignVillagerJob'
  | 'assignVillagerHome'
  | 'stepSchedules'
  | 'stepRelationships1Hz'
  | 'chatVillager'
  | 'giftVillager'
  | 'completeFavor'
  | 'stepPets'
  | 'petCompanion'
  | 'treatCompanion'
  | 'adoptPet'
  | 'stepOnboarding'
  | 'skipOnboarding'
  | 'restartOnboarding'
  | 'stepProgression1Hz'
  | 'cleanseShrine'
  | 'useShrineBlessing'
  | 'lightGrandLighthouse'
>;

export function createTownSystems(): TownSystemBundle {
  return {
    stepTime,
    onDayStart,
    resolveDawn,
    ringDuskBell,
    dismissDawnSummary,
    computeOnboardingPointer,
    tendTile,
    clearObstacle,
    buySeed,
    stepFarmingDaily,
    placeBuilding,
    upgradeBuilding,
    repairBuilding,
    salvageBuilding,
    setTowerTargeting,
    stepBuildingAutoRepair,
    stepEconomy1Hz,
    stokeHearth,
    upgradeCabin,
    craftRecipe,
    useCraftedItem,
    stepVillagers,
    welcomeVisitor,
    assignVillagerJob,
    assignVillagerHome,
    stepSchedules,
    stepRelationships1Hz,
    chatVillager,
    giftVillager,
    completeFavor,
    stepPets,
    petCompanion,
    treatCompanion,
    adoptPet,
    stepOnboarding,
    skipOnboarding,
    restartOnboarding,
    stepProgression1Hz,
    cleanseShrine,
    useShrineBlessing,
    lightGrandLighthouse,
  };
}
