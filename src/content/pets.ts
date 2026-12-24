import { s, type SchemaValidator } from '../core/schema.ts';
import {
  BIOME_IDS,
  PET_IDS,
  RESOURCE_IDS,
  SHRINE_IDS,
  type BiomeId,
  type PetId,
  type ResourceId,
  type ShrineId,
} from '../core/types.ts';

export type PetPerkKind =
  | 'seed_gift_and_warmth'
  | 'spectral_bark_slow'
  | 'mist_scout_and_embers'
  | 'morning_water_crops'
  | 'warmth_aura_and_forage'
  | 'night_tower_range';

export interface PetDef {
  readonly id: PetId;
  readonly name: string;
  readonly species: string;
  readonly icon: string;
  readonly starter: boolean;
  readonly unlockBiome: BiomeId;
  readonly unlockShrineId: ShrineId | null;
  readonly favoriteTreat: ResourceId;
  readonly perkKind: PetPerkKind;
  readonly perkTier1Value: number;
  readonly perkTier5Value: number;
  readonly perkSummary: string;
  readonly coatColor: string;
  readonly accentColor: string;
}

export const PET_DEF_SCHEMA: SchemaValidator<PetDef> = s.object({
  id: s.oneOf(PET_IDS),
  name: s.string({ minLength: 1 }),
  species: s.string({ minLength: 1 }),
  icon: s.string({ minLength: 1 }),
  starter: s.boolean(),
  unlockBiome: s.oneOf(BIOME_IDS),
  unlockShrineId: s.nullable(s.oneOf(SHRINE_IDS)),
  favoriteTreat: s.oneOf(RESOURCE_IDS),
  perkKind: s.oneOf([
    'seed_gift_and_warmth',
    'spectral_bark_slow',
    'mist_scout_and_embers',
    'morning_water_crops',
    'warmth_aura_and_forage',
    'night_tower_range',
  ] as const),
  perkTier1Value: s.number({ min: 0, max: 100 }),
  perkTier5Value: s.number({ min: 0, max: 100 }),
  perkSummary: s.string({ minLength: 1 }),
  coatColor: s.string({ minLength: 4 }),
  accentColor: s.string({ minLength: 4 }),
});

export const PET_DEFS: readonly PetDef[] = [
  {
    id: 'bramble_cat',
    name: 'Bramble',
    species: 'Black Cat',
    icon: '🐈‍⬛',
    starter: true,
    unlockBiome: 'whispering_pine_woods',
    unlockShrineId: null,
    favoriteTreat: 'cinder_pumpkin',
    perkKind: 'seed_gift_and_warmth',
    perkTier1Value: 5,
    perkTier5Value: 15,
    perkSummary: 'Gifts seeds each Dawn & boosts Cabin Hearth warmth retention (+5% to +15%).',
    coatColor: '#1a1726',
    accentColor: '#ffb84d',
  },
  {
    id: 'wisp_pup',
    name: 'Wisp',
    species: 'Spectral Hound Pup',
    icon: '🐕',
    starter: false,
    unlockBiome: 'moonlit_graveyard',
    unlockShrineId: 'ancient_runed_waystone',
    favoriteTreat: 'bone_turnip',
    perkKind: 'spectral_bark_slow',
    perkTier1Value: 20,
    perkTier5Value: 35,
    perkSummary: 'Barks directional wave alerts, slows nearby fog-beasts (20%-35%) & reveals stealth!',
    coatColor: '#a7f3e3',
    accentColor: '#76f7df',
  },
  {
    id: 'poe_raven',
    name: 'Poe',
    species: 'Velvet Raven',
    icon: '🐦‍⬛',
    starter: false,
    unlockBiome: 'whispering_pine_woods',
    unlockShrineId: null,
    favoriteTreat: 'wisp_berry',
    perkKind: 'mist_scout_and_embers',
    perkTier1Value: 6,
    perkTier5Value: 10,
    perkSummary: 'Scouts Shrine silhouettes +6 to +10 tiles into Miasma & drops shiny Embers daily!',
    coatColor: '#242238',
    accentColor: '#e6ba53',
  },
  {
    id: 'pip_toad',
    name: 'Pip',
    species: 'Moss-Backed Toad',
    icon: '🐸',
    starter: false,
    unlockBiome: 'misty_saltmarsh',
    unlockShrineId: 'forgotten_wishing_well',
    favoriteTreat: 'salt_lavender',
    perkKind: 'morning_water_crops',
    perkTier1Value: 3,
    perkTier5Value: 8,
    perkSummary: 'Passively waters 3 to 8 dry crop plots each morning & boosts marsh berry yields.',
    coatColor: '#4e7a4f',
    accentColor: '#76f7df',
  },
  {
    id: 'ember_fox',
    name: 'Ember',
    species: 'Autumn Pumpkin Fox',
    icon: '🦊',
    starter: false,
    unlockBiome: 'cinder_orchard',
    unlockShrineId: 'cinder_press_arbor',
    favoriteTreat: 'cinder_apple',
    perkKind: 'warmth_aura_and_forage',
    perkTier1Value: 10,
    perkTier5Value: 22,
    perkSummary: 'Moving warmth aura boosting nearby villagers (+10%) & forages apples/timber daily.',
    coatColor: '#e6601e',
    accentColor: '#ffd166',
  },
  {
    id: 'pipistrelle_bat',
    name: 'Pipistrelle',
    species: 'Velvet Moon Bat',
    icon: '🦇',
    starter: false,
    unlockBiome: 'obsidian_crags',
    unlockShrineId: 'witchstone_bell_tower',
    favoriteTreat: 'moonbloom',
    perkKind: 'night_tower_range',
    perkTier1Value: 8,
    perkTier5Value: 15,
    perkSummary: 'Extends defense tower range (+8% to +15%) at night & steadies Night Watch nerves.',
    coatColor: '#4c3a6e',
    accentColor: '#c9a7ff',
  },
];
