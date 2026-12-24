import type { ContentRegistries } from '../../content/registry.ts';
import type { SimulationEventBus } from '../../core/events.ts';
import type { CommandResult, OnboardingStepId } from '../../core/types.ts';
import type { OnboardingPointer, OnboardingState, SimState } from '../state.ts';

export type OnboardingFlagKey = keyof OnboardingState['flags'];

const ORDERED_STEPS: readonly { readonly step: OnboardingStepId; readonly flag: OnboardingFlagKey }[] = [
  { step: 'harvest_crop', flag: 'harvested' },
  { step: 'pet_bramble', flag: 'pettedBramble' },
  { step: 'place_beacon', flag: 'placedBeacon' },
  { step: 'build_defense', flag: 'builtDefense' },
  { step: 'survive_night', flag: 'survivedNight' },
  { step: 'rescue_villager', flag: 'rescuedVillager' },
];

export function reconcileOnboardingStep(state: SimState, bus: SimulationEventBus): void {
  const ob = state.onboarding;
  if (!ob.active || ob.dismissed) {
    state.cachedOnboardingPointer = null;
    return;
  }

  let nextStep: OnboardingStepId = 'complete';
  for (let i = 0; i < ORDERED_STEPS.length; i++) {
    if (!ob.flags[ORDERED_STEPS[i].flag]) {
      nextStep = ORDERED_STEPS[i].step;
      break;
    }
  }

  if (nextStep !== ob.step) {
    ob.step = nextStep;
    if (nextStep === 'complete') {
      ob.active = false;
      state.cachedOnboardingPointer = null;
    }
    state.uiRevision++;
    bus.emit('onboarding:advanced', { step: nextStep });
  }
}

export function markOnboardingFlag(
  state: SimState,
  bus: SimulationEventBus,
  flag: OnboardingFlagKey,
): void {
  if (!state.onboarding.flags[flag]) {
    state.onboarding.flags[flag] = true;
    state.uiRevision++;
  }
  reconcileOnboardingStep(state, bus);
}

export function stepOnboarding(state: SimState, bus: SimulationEventBus): void {
  const ob = state.onboarding;
  if (!ob.active || ob.dismissed) {
    state.cachedOnboardingPointer = null;
    return;
  }

  // Resilient out-of-order milestone detection from live state
  if (!ob.flags.pettedBramble && state.pets.get('bramble_cat')?.pettedToday) {
    ob.flags.pettedBramble = true;
  }
  if (!ob.flags.placedBeacon || !ob.flags.builtDefense) {
    for (const b of state.buildings.values()) {
      if (b.defId === 'hearth_beacon' || b.defId === 'lantern_spire') {
        ob.flags.placedBeacon = true;
      }
      if (
        b.defId === 'candle_turret' ||
        b.defId === 'jack_o_cannon' ||
        b.defId === 'bramble_snare' ||
        b.defId === 'salt_bell_ward' ||
        b.defId === 'lantern_spire'
      ) {
        ob.flags.builtDefense = true;
      }
    }
  }
  if (!ob.flags.survivedNight && state.totalNightsSurvived > 0) {
    ob.flags.survivedNight = true;
  }
  if (!ob.flags.rescuedVillager && state.villagers.size > 0) {
    ob.flags.rescuedVillager = true;
  }

  reconcileOnboardingStep(state, bus);
}

export function computeOnboardingPointer(
  state: SimState,
  content: ContentRegistries,
): OnboardingPointer | null {
  const ob = state.onboarding;
  if (!ob.active || ob.dismissed || ob.step === 'complete') {
    state.cachedOnboardingPointer = null;
    return null;
  }

  const cabin = state.buildings.get(state.cabinBuildingId);
  const cabinX = cabin ? cabin.tx + cabin.width * 0.5 : state.world.cabinAnchor.tx + 1.5;
  const cabinY = cabin ? cabin.ty + cabin.height * 0.5 : state.world.cabinAnchor.ty + 1.5;

  let pointer: OnboardingPointer | null = null;

  switch (ob.step) {
    case 'harvest_crop': {
      let bestCrop = null;
      for (const crop of state.crops.values()) {
        const def = content.crops.get(crop.cropId);
        if (crop.growth >= def.growthDays && crop.perennialCooldown <= 0) {
          bestCrop = crop;
          break;
        }
        bestCrop ??= crop;
      }
      if (bestCrop) {
        pointer = { wx: bestCrop.tx + 0.5, wy: bestCrop.ty + 0.5, labelKey: 'harvest_crop' };
      } else if (state.world.starterPlots.length > 0) {
        const p = state.world.starterPlots[0];
        pointer = { wx: p.tx + 0.5, wy: p.ty + 0.5, labelKey: 'harvest_crop' };
      }
      break;
    }
    case 'pet_bramble': {
      const bramble = state.pets.get('bramble_cat');
      if (bramble) {
        pointer = { wx: bramble.x, wy: bramble.y, labelKey: 'pet_bramble' };
      }
      break;
    }
    case 'place_beacon': {
      const stump = state.shrines.get('hollow_hearth_stump');
      if (stump) {
        const dx = stump.tx + 0.5 - cabinX;
        const dy = stump.ty + 0.5 - cabinY;
        const dist = Math.hypot(dx, dy) || 1;
        const stepDist = Math.min(9.5, dist * 0.72);
        pointer = {
          wx: Math.max(1, Math.min(state.world.grid.width - 2, cabinX + (dx / dist) * stepDist)),
          wy: Math.max(1, Math.min(state.world.grid.height - 2, cabinY + (dy / dist) * stepDist)),
          labelKey: 'place_beacon',
        };
      } else {
        pointer = { wx: cabinX + 8, wy: cabinY, labelKey: 'place_beacon' };
      }
      break;
    }
    case 'build_defense': {
      pointer = {
        wx: Math.max(1, Math.min(state.world.grid.width - 2, cabinX + 5)),
        wy: Math.max(1, Math.min(state.world.grid.height - 2, cabinY - 4)),
        labelKey: 'build_defense',
      };
      break;
    }
    case 'survive_night': {
      pointer = { wx: cabinX, wy: cabinY, labelKey: 'survive_night' };
      break;
    }
    case 'rescue_villager': {
      const stump = state.shrines.get('hollow_hearth_stump');
      if (stump && !stump.cleansed) {
        pointer = { wx: stump.tx + 0.5, wy: stump.ty + 0.5, labelKey: 'rescue_villager' };
      } else {
        for (const sh of state.shrines.values()) {
          if (!sh.cleansed) {
            pointer = { wx: sh.tx + 0.5, wy: sh.ty + 0.5, labelKey: 'rescue_villager' };
            break;
          }
        }
      }
      break;
    }
  }

  state.cachedOnboardingPointer = pointer;
  return pointer;
}

export function skipOnboarding(state: SimState, bus: SimulationEventBus): CommandResult {
  state.onboarding.active = false;
  state.onboarding.dismissed = true;
  state.onboarding.step = 'complete';
  state.cachedOnboardingPointer = null;
  state.paused = false;
  state.uiRevision++;
  bus.emit('onboarding:advanced', { step: 'complete' });
  return { ok: true, reason: 'ok' };
}

export function restartOnboarding(state: SimState, bus: SimulationEventBus): CommandResult {
  state.onboarding.active = true;
  state.onboarding.dismissed = false;
  state.onboarding.step = 'harvest_crop';
  state.onboarding.flags.harvested = false;
  state.onboarding.flags.pettedBramble = false;
  state.onboarding.flags.placedBeacon = false;
  state.onboarding.flags.builtDefense = false;
  state.onboarding.flags.survivedNight = false;
  state.onboarding.flags.rescuedVillager = false;
  state.uiRevision++;
  bus.emit('onboarding:advanced', { step: 'harvest_crop' });
  return { ok: true, reason: 'ok' };
}
