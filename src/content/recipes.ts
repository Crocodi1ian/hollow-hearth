import { s, type SchemaValidator } from '../core/schema.ts';
import {
  BUILDING_IDS,
  RECIPE_IDS,
  RESOURCE_IDS,
  type BuildingId,
  type RecipeId,
  type ResourceCost,
  type ResourceId,
} from '../core/types.ts';

export interface RecipeDef {
  readonly id: RecipeId;
  readonly label: string;
  readonly icon: string;
  readonly stationBuildingId: BuildingId;
  readonly inputs: ResourceCost;
  readonly outputResourceId: ResourceId;
  readonly outputAmount: number;
  readonly warmthDelta: number;
  readonly moraleDelta: number;
  readonly clearsSpooked: boolean;
  readonly overbrightNights: number;
  readonly triggersFestival: boolean;
  readonly stormShieldDays?: number;
  readonly crystalLensBonus?: number;
  readonly description: string;
}

const RESOURCE_COST_SCHEMA: SchemaValidator<ResourceCost> = s.record(
  s.oneOf(RESOURCE_IDS),
  s.int({ min: 1, max: 9999 }),
);

export const RECIPE_DEF_SCHEMA: SchemaValidator<RecipeDef> = s.object({
  id: s.oneOf(RECIPE_IDS),
  label: s.string({ minLength: 1 }),
  icon: s.string({ minLength: 1 }),
  stationBuildingId: s.oneOf(BUILDING_IDS),
  inputs: RESOURCE_COST_SCHEMA,
  outputResourceId: s.oneOf(RESOURCE_IDS),
  outputAmount: s.int({ min: 1, max: 20 }),
  warmthDelta: s.int({ min: 0, max: 100 }),
  moraleDelta: s.int({ min: 0, max: 100 }),
  clearsSpooked: s.boolean(),
  overbrightNights: s.int({ min: 0, max: 10 }),
  triggersFestival: s.boolean(),
  stormShieldDays: s.optional(s.int({ min: 0, max: 10 })),
  crystalLensBonus: s.optional(s.int({ min: 0, max: 8 })),
  description: s.string({ minLength: 1 }),
});

export const RECIPE_DEFS: readonly RecipeDef[] = [
  {
    id: 'pumpkin_cider',
    label: 'Pumpkin Spice Cider',
    icon: '☕',
    stationBuildingId: 'cabin_hearth',
    inputs: { cinder_pumpkin: 2, embers: 4 },
    outputResourceId: 'pumpkin_cider',
    outputAmount: 1,
    warmthDelta: 25,
    moraleDelta: 15,
    clearsSpooked: false,
    overbrightNights: 0,
    triggersFestival: false,
    description: 'Warms the Cabin Hearth (+25) and raises every villager’s morale (+15) for 1 day.',
  },
  {
    id: 'ghostberry_jam',
    label: 'Ghostberry Jam',
    icon: '🫙',
    stationBuildingId: 'cabin_hearth',
    inputs: { wisp_berry: 2, bone_turnip: 1 },
    outputResourceId: 'ghostberry_jam',
    outputAmount: 1,
    warmthDelta: 10,
    moraleDelta: 12,
    clearsSpooked: true,
    overbrightNights: 0,
    triggersFestival: false,
    description: 'Clears Spooked mood immediately and makes a top-tier comfort gift.',
  },
  {
    id: 'warding_incense',
    label: 'Warding Incense',
    icon: '🕯️',
    stationBuildingId: 'apothecary_hut',
    inputs: { moonbloom: 1, salt_lavender: 1 },
    outputResourceId: 'warding_incense',
    outputAmount: 1,
    warmthDelta: 0,
    moraleDelta: 5,
    clearsSpooked: false,
    overbrightNights: 1,
    triggersFestival: false,
    description: 'All perimeter Beacons shine Overbright (+2 radius) and Sea-Fog enemies move 15% slower tonight.',
  },
  {
    id: 'hearth_oil',
    label: 'Bog-Peat Hearth Oil',
    icon: '🪔',
    stationBuildingId: 'apothecary_hut',
    inputs: { timber: 3, wisp_berry: 1 },
    outputResourceId: 'hearth_oil',
    outputAmount: 1,
    warmthDelta: 40,
    moraleDelta: 0,
    clearsSpooked: false,
    overbrightNights: 2,
    triggersFestival: false,
    description: 'Rich peat oil keeping the Cabin Hearth toasty (+40) and Beacons Overbright for 2 nights.',
  },
  {
    id: 'ward_crystal',
    label: 'Ward Crystal',
    icon: '💎',
    stationBuildingId: 'lantern_workshop',
    inputs: { witchstone: 1, moonbloom: 1 },
    outputResourceId: 'ward_crystal',
    outputAmount: 1,
    warmthDelta: 0,
    moraleDelta: 0,
    clearsSpooked: false,
    overbrightNights: 0,
    triggersFestival: false,
    description: 'Refined crystal lens used to cleanse outer Shrines and upgrade Lantern Spires.',
  },
  {
    id: 'harvest_feast',
    label: "All Hallows' Feast",
    icon: '🥧',
    stationBuildingId: 'hearth_bakery',
    inputs: { cinder_pumpkin: 2, cinder_apple: 2, bone_turnip: 2 },
    outputResourceId: 'harvest_feast',
    outputAmount: 1,
    warmthDelta: 20,
    moraleDelta: 25,
    clearsSpooked: true,
    overbrightNights: 0,
    triggersFestival: true,
    description: 'Hosts a peaceful Lantern Festival tonight: zero raids, 2x friendship bonds & a bonus Ferry visitor!',
  },
  {
    id: 'frostward_tea',
    label: 'Spiced Frostward Tea',
    icon: '🫖',
    stationBuildingId: 'cabin_hearth',
    inputs: { frostleaf_mint: 1, cinder_apple: 1 },
    outputResourceId: 'frostward_tea',
    outputAmount: 1,
    warmthDelta: 30,
    moraleDelta: 15,
    clearsSpooked: false,
    overbrightNights: 0,
    triggersFestival: false,
    stormShieldDays: 2,
    description: 'Protects villagers from frost and thunderstorm chill for 2 days & grants +15 morale.',
  },
  {
    id: 'crystal_lens',
    label: 'Cavern Crystal Lens',
    icon: '🔷',
    stationBuildingId: 'lantern_workshop',
    inputs: { witchstone: 2, glowcap_mushroom: 2 },
    outputResourceId: 'crystal_lens',
    outputAmount: 1,
    warmthDelta: 0,
    moraleDelta: 0,
    clearsSpooked: false,
    overbrightNights: 2,
    triggersFestival: false,
    crystalLensBonus: 2,
    description: 'Upgrades a Hearth Beacon or Lantern Spire to pierce Mist & Thunderstorm fog penalties (+2 light range).',
  },
];
