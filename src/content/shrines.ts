import { s, type SchemaValidator } from '../core/schema.ts';
import {
  BIOME_IDS,
  PET_IDS,
  RESOURCE_IDS,
  SHRINE_IDS,
  VILLAGER_ARCHETYPE_IDS,
  type BiomeId,
  type PetId,
  type ResourceCost,
  type ShrineId,
  type VillagerArchetypeId,
} from '../core/types.ts';

export interface ShrineDef {
  readonly id: ShrineId;
  readonly label: string;
  readonly icon: string;
  readonly biomeId: BiomeId;
  readonly countsTowardSixShrines: boolean;
  readonly isFerryPier: boolean;
  readonly isLighthouseCape: boolean;
  readonly cleanseCost: ResourceCost;
  readonly fogPushRadius: number;
  readonly rescuesVillagerId: VillagerArchetypeId | null;
  readonly unlocksPetId: PetId | null;
  readonly dailyBlessingLabel: string;
  readonly loreSummary: string;
}

const COST_SCHEMA: SchemaValidator<ResourceCost> = s.record(
  s.oneOf(RESOURCE_IDS),
  s.int({ min: 1, max: 9999 }),
);

export const SHRINE_DEF_SCHEMA: SchemaValidator<ShrineDef> = s.object({
  id: s.oneOf(SHRINE_IDS),
  label: s.string({ minLength: 1 }),
  icon: s.string({ minLength: 1 }),
  biomeId: s.oneOf(BIOME_IDS),
  countsTowardSixShrines: s.boolean(),
  isFerryPier: s.boolean(),
  isLighthouseCape: s.boolean(),
  cleanseCost: COST_SCHEMA,
  fogPushRadius: s.number({ min: 4, max: 128 }),
  rescuesVillagerId: s.nullable(s.oneOf(VILLAGER_ARCHETYPE_IDS)),
  unlocksPetId: s.nullable(s.oneOf(PET_IDS)),
  dailyBlessingLabel: s.string({ minLength: 1 }),
  loreSummary: s.string({ minLength: 1 }),
});

export const SHRINE_DEFS: readonly ShrineDef[] = [
  {
    id: 'hollow_hearth_stump',
    label: 'Hollow Hearth Stump',
    icon: '🪵',
    biomeId: 'whispering_pine_woods',
    countsTowardSixShrines: true,
    isFerryPier: false,
    isLighthouseCape: false,
    cleanseCost: { timber: 10, embers: 15 },
    fogPushRadius: 12,
    rescuesVillagerId: 'barnaby_oak',
    unlocksPetId: null,
    dailyBlessingLabel: 'Gather 8 Seasoned Timber',
    loreSummary: 'An ancient amber-sap stump sheltering Barnaby Bough beneath its glowing canopy.',
  },
  {
    id: 'sun_gourd_shrine',
    label: 'Sun-Gourd Scarecrow Shrine',
    icon: '🎃',
    biomeId: 'pumpkin_patch_hollow',
    countsTowardSixShrines: true,
    isFerryPier: false,
    isLighthouseCape: false,
    cleanseCost: { timber: 14, embers: 24 },
    fogPushRadius: 13,
    rescuesVillagerId: 'pippa_gourd',
    unlocksPetId: null,
    dailyBlessingLabel: 'Bless Crops (+15% Yield)',
    loreSummary: 'A golden harvest shrine where Pippa Patch tended the last heirloom pumpkin vines.',
  },
  {
    id: 'forgotten_wishing_well',
    label: 'Forgotten Wishing Well',
    icon: '⛲',
    biomeId: 'misty_saltmarsh',
    countsTowardSixShrines: true,
    isFerryPier: false,
    isLighthouseCape: false,
    cleanseCost: { stone: 14, embers: 28 },
    fogPushRadius: 13,
    rescuesVillagerId: 'vesper_thorn',
    unlocksPetId: 'pip_toad',
    dailyBlessingLabel: 'Water All Dry Crops',
    loreSummary: 'Teal-lit peat well guarded by Vesper Thorne and Pip the Moss-Backed Toad.',
  },
  {
    id: 'ancient_runed_waystone',
    label: 'Ancient Runed Waystone',
    icon: '🪨',
    biomeId: 'moonlit_graveyard',
    countsTowardSixShrines: true,
    isFerryPier: false,
    isLighthouseCape: false,
    cleanseCost: { stone: 20, embers: 40 },
    fogPushRadius: 14,
    rescuesVillagerId: 'maren_wisp',
    unlocksPetId: 'wisp_pup',
    dailyBlessingLabel: 'Gather 20 Spectral Embers',
    loreSummary: 'Violet cairn obelisk where Maren Quill and Wisp the Ghost Pup watched the stars.',
  },
  {
    id: 'cinder_press_arbor',
    label: 'Cinder Press Arbor',
    icon: '🍎',
    biomeId: 'cinder_orchard',
    countsTowardSixShrines: true,
    isFerryPier: false,
    isLighthouseCape: false,
    cleanseCost: { timber: 22, embers: 45 },
    fogPushRadius: 14,
    rescuesVillagerId: 'bram_hearth',
    unlocksPetId: 'ember_fox',
    dailyBlessingLabel: 'Warm Orchard Cider (+15 Warmth)',
    loreSummary: 'Cinnamon-scented cider press where Bram Crumb and Ember the Fox kept a tiny fire lit.',
  },
  {
    id: 'witchstone_bell_tower',
    label: 'Witchstone Bell-Tower',
    icon: '🔔',
    biomeId: 'obsidian_crags',
    countsTowardSixShrines: true,
    isFerryPier: false,
    isLighthouseCape: false,
    cleanseCost: { stone: 28, embers: 60, witchstone: 2 },
    fogPushRadius: 15,
    rescuesVillagerId: 'petra_slate',
    unlocksPetId: 'pipistrelle_bat',
    dailyBlessingLabel: 'Chime Resonance (+2 Witchstone)',
    loreSummary: 'Highland basalt belfry sheltering Petra Basalt and Pipistrelle the Moon Bat.',
  },
  {
    id: 'old_ferry_pier',
    label: 'Old Ferry Pier',
    icon: '⛵',
    biomeId: 'haunted_shoals',
    countsTowardSixShrines: false,
    isFerryPier: true,
    isLighthouseCape: false,
    cleanseCost: { timber: 24, stone: 12, embers: 35 },
    fogPushRadius: 12,
    rescuesVillagerId: 'fiona_tide',
    unlocksPetId: null,
    dailyBlessingLabel: 'Sound Ferry Bell (Attract Visitors)',
    loreSummary: 'Restoring the pier opens regular autumn ferry arrivals for new villagers!',
  },
  {
    id: 'sunken_lighthouse_cape',
    label: 'Sunken Lighthouse Cape',
    icon: '🗼',
    biomeId: 'haunted_shoals',
    countsTowardSixShrines: false,
    isFerryPier: false,
    isLighthouseCape: true,
    cleanseCost: { timber: 80, stone: 80, embers: 200, witchstone: 12 },
    fogPushRadius: 128,
    rescuesVillagerId: null,
    unlocksPetId: null,
    dailyBlessingLabel: 'Sweep Golden Lighthouse Beam',
    loreSummary: 'Build & light the Grand Harbor Lighthouse here to banish Ancient Miasma forever!',
  },
];
