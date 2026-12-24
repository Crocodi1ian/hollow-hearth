import { s, type SchemaValidator } from '../core/schema.ts';
import {
  BUILDING_IDS,
  JOB_IDS,
  RESOURCE_IDS,
  TRAIT_IDS,
  type BuildingId,
  type JobId,
  type ResourceCost,
  type TraitId,
} from '../core/types.ts';

export interface JobDef {
  readonly id: JobId;
  readonly label: string;
  readonly icon: string;
  readonly workplaceBuildingId: BuildingId;
  readonly shiftType: 'day' | 'night';
  readonly dailyOutputs: ResourceCost;
  readonly tier2BonusOutputs: ResourceCost;
  readonly preferredTraits: readonly TraitId[];
  readonly hatColor: string;
  readonly dutySummary: string;
}

const OUTPUT_SCHEMA: SchemaValidator<ResourceCost> = s.record(
  s.oneOf(RESOURCE_IDS),
  s.int({ min: 1, max: 500 }),
);

export const JOB_DEF_SCHEMA: SchemaValidator<JobDef> = s.object({
  id: s.oneOf(JOB_IDS),
  label: s.string({ minLength: 1 }),
  icon: s.string({ minLength: 1 }),
  workplaceBuildingId: s.oneOf(BUILDING_IDS),
  shiftType: s.oneOf(['day', 'night'] as const),
  dailyOutputs: OUTPUT_SCHEMA,
  tier2BonusOutputs: OUTPUT_SCHEMA,
  preferredTraits: s.array(s.oneOf(TRAIT_IDS), { minLength: 1 }),
  hatColor: s.string({ minLength: 4 }),
  dutySummary: s.string({ minLength: 1 }),
});

export const JOB_DEFS: readonly JobDef[] = [
  {
    id: 'woodcutter',
    label: 'Woodcutter',
    icon: '🪵',
    workplaceBuildingId: 'lumber_mill',
    shiftType: 'day',
    dailyOutputs: { timber: 8 },
    tier2BonusOutputs: { timber: 4 },
    preferredTraits: ['sturdy', 'outdoorsy'],
    hatColor: '#b85334',
    dutySummary: 'Chops timber, clears stray brambles, replants pine saplings & delivers hearth logs.',
  },
  {
    id: 'pumpkin_farmer',
    label: 'Pumpkin Farmer',
    icon: '🎃',
    workplaceBuildingId: 'farmstead_shed',
    shiftType: 'day',
    dailyOutputs: { provisions: 4, embers: 6 },
    tier2BonusOutputs: { provisions: 2, cinder_pumpkin: 1 },
    preferredTraits: ['green_thumb', 'early_bird'],
    hatColor: '#d97a2b',
    dutySummary: 'Plants, waters, and harvests up to 12 crop plots around the Farmstead.',
  },
  {
    id: 'stone_mason',
    label: 'Stone Mason',
    icon: '🪨',
    workplaceBuildingId: 'masons_yard',
    shiftType: 'day',
    dailyOutputs: { stone: 6 },
    tier2BonusOutputs: { stone: 2, witchstone: 1 },
    preferredTraits: ['steadfast', 'methodical'],
    hatColor: '#8d8799',
    dutySummary: 'Quarries stone and Witchstone veins and reinforces nearby perimeter walls (+15% HP).',
  },
  {
    id: 'tinker_carpenter',
    label: 'Tinker & Carpenter',
    icon: '🔧',
    workplaceBuildingId: 'tinkers_shed',
    shiftType: 'day',
    dailyOutputs: { embers: 5 },
    tier2BonusOutputs: { embers: 5 },
    preferredTraits: ['inventive', 'helpful'],
    hatColor: '#e6ba53',
    dutySummary: 'Builds new structures 2x faster and Auto-Repairs battered ruins every Dawn & Dusk!',
  },
  {
    id: 'apothecary',
    label: 'Apothecary',
    icon: '⚗️',
    workplaceBuildingId: 'apothecary_hut',
    shiftType: 'day',
    dailyOutputs: { embers: 8 },
    tier2BonusOutputs: { hearth_oil: 1 },
    preferredTraits: ['witchy', 'curious'],
    hatColor: '#7c4c8a',
    dutySummary: 'Brews Hearth Oil & Warding Incense when stocked and cures Spooked villagers.',
  },
  {
    id: 'lanternsmith',
    label: 'Lanternsmith',
    icon: '🏮',
    workplaceBuildingId: 'lantern_workshop',
    shiftType: 'day',
    dailyOutputs: { embers: 12 },
    tier2BonusOutputs: { ward_crystal: 1 },
    preferredTraits: ['bright_eyed', 'focused'],
    hatColor: '#ffd166',
    dutySummary: 'Fuels Hearth Beacons & Lantern Spires to Overbright (+2 fog push radius).',
  },
  {
    id: 'night_watch',
    label: 'Night Watch Constable',
    icon: '🛡️',
    workplaceBuildingId: 'watchpost',
    shiftType: 'night',
    dailyOutputs: { embers: 6 },
    tier2BonusOutputs: { embers: 4 },
    preferredTraits: ['brave', 'night_owl'],
    hatColor: '#4c6594',
    dutySummary: 'Patrols outer beacons at night, mans towers (+35% fire rate) & slows fog-beasts.',
  },
  {
    id: 'baker_innkeeper',
    label: 'Baker & Innkeeper',
    icon: '🥧',
    workplaceBuildingId: 'hearth_bakery',
    shiftType: 'day',
    dailyOutputs: { provisions: 6 },
    tier2BonusOutputs: { provisions: 4, pumpkin_cider: 1 },
    preferredTraits: ['warmhearted', 'chatty'],
    hatColor: '#f6ecde',
    dutySummary: 'Bakes provisions, boosts town morale (+10/day) and hosts Lantern Nights.',
  },
];
