import { s, type SchemaValidator } from '../core/schema.ts';
import {
  JOB_IDS,
  RESOURCE_IDS,
  SHRINE_IDS,
  TRAIT_IDS,
  VILLAGER_ARCHETYPE_IDS,
  type JobId,
  type ResourceId,
  type ShrineId,
  type TraitId,
  type VillagerArchetypeId,
} from '../core/types.ts';

export interface TraitDef {
  readonly id: TraitId;
  readonly label: string;
  readonly speedBonus: number;
  readonly bondRateMult: number;
  readonly spookResist: number;
  readonly description: string;
}

export interface VillagerTemplateDef {
  readonly id: VillagerArchetypeId;
  readonly name: string;
  readonly title: string;
  readonly preferredJob: JobId;
  readonly traits: readonly [TraitId, TraitId];
  readonly favoriteGift: ResourceId;
  readonly arrivalShrineId: ShrineId | null;
  readonly arrivalCozinessMin: number;
  readonly perkId: string;
  readonly perkSummary: string;
  readonly cloakColor: string;
  readonly hairColor: string;
}

export const TRAIT_DEF_SCHEMA: SchemaValidator<TraitDef> = s.object({
  id: s.oneOf(TRAIT_IDS),
  label: s.string({ minLength: 1 }),
  speedBonus: s.number({ min: -0.2, max: 0.5 }),
  bondRateMult: s.number({ min: 0.5, max: 2.0 }),
  spookResist: s.number({ min: 0, max: 1 }),
  description: s.string({ minLength: 1 }),
});

export const VILLAGER_TEMPLATE_SCHEMA: SchemaValidator<VillagerTemplateDef> = s.object({
  id: s.oneOf(VILLAGER_ARCHETYPE_IDS),
  name: s.string({ minLength: 1 }),
  title: s.string({ minLength: 1 }),
  preferredJob: s.oneOf(JOB_IDS),
  traits: s.tuple2(s.oneOf(TRAIT_IDS), s.oneOf(TRAIT_IDS)),
  favoriteGift: s.oneOf(RESOURCE_IDS),
  arrivalShrineId: s.nullable(s.oneOf(SHRINE_IDS)),
  arrivalCozinessMin: s.int({ min: 0, max: 500 }),
  perkId: s.string({ minLength: 1 }),
  perkSummary: s.string({ minLength: 1 }),
  cloakColor: s.string({ minLength: 4 }),
  hairColor: s.string({ minLength: 4 }),
});

export const TRAIT_DEFS: readonly TraitDef[] = [
  { id: 'sturdy', label: 'Sturdy', speedBonus: 0.1, bondRateMult: 1.0, spookResist: 0.25, description: '+10% heavy work speed.' },
  { id: 'outdoorsy', label: 'Outdoorsy', speedBonus: 0.08, bondRateMult: 1.0, spookResist: 0.2, description: 'Loves crisp autumn air.' },
  { id: 'green_thumb', label: 'Green Thumb', speedBonus: 0.12, bondRateMult: 1.05, spookResist: 0.1, description: 'Crops flourish under their care.' },
  { id: 'early_bird', label: 'Early Bird', speedBonus: 0.1, bondRateMult: 1.0, spookResist: 0.1, description: 'Starts Dawn chores briskly.' },
  { id: 'steadfast', label: 'Steadfast', speedBonus: 0.08, bondRateMult: 1.0, spookResist: 0.35, description: 'Steady under Sea-Fog skies.' },
  { id: 'methodical', label: 'Methodical', speedBonus: 0.1, bondRateMult: 0.95, spookResist: 0.15, description: 'Careful, reliable artisan.' },
  { id: 'inventive', label: 'Inventive', speedBonus: 0.12, bondRateMult: 1.05, spookResist: 0.15, description: 'Clever with timber and brass.' },
  { id: 'helpful', label: 'Helpful', speedBonus: 0.08, bondRateMult: 1.2, spookResist: 0.1, description: 'Always quick to lend a hand.' },
  { id: 'witchy', label: 'Witchy', speedBonus: 0.1, bondRateMult: 1.05, spookResist: 0.35, description: 'At home in haunted moonlight.' },
  { id: 'curious', label: 'Curious', speedBonus: 0.06, bondRateMult: 1.15, spookResist: 0.2, description: 'Fascinated by island lore.' },
  { id: 'bright_eyed', label: 'Bright-Eyed', speedBonus: 0.1, bondRateMult: 1.15, spookResist: 0.2, description: 'Keeps lanterns glowing bright.' },
  { id: 'focused', label: 'Focused', speedBonus: 0.12, bondRateMult: 0.95, spookResist: 0.2, description: 'Rarely distracted on shift.' },
  { id: 'brave', label: 'Brave', speedBonus: 0.08, bondRateMult: 1.05, spookResist: 0.65, description: 'Stands tall against fog-beasts.' },
  { id: 'night_owl', label: 'Night Owl', speedBonus: 0.12, bondRateMult: 1.0, spookResist: 0.45, description: 'Thrives during twilight patrols.' },
  { id: 'warmhearted', label: 'Warmhearted', speedBonus: 0.05, bondRateMult: 1.35, spookResist: 0.2, description: 'Bonds rapidly with neighbors.' },
  { id: 'chatty', label: 'Chatty', speedBonus: 0.0, bondRateMult: 1.35, spookResist: 0.1, description: 'Sparks cheerful tavern banter.' },
  { id: 'grumpy_sweet', label: 'Grumpy-Sweet', speedBonus: 0.1, bondRateMult: 0.85, spookResist: 0.3, description: 'Prickly outside, heart of gold.' },
];

export const VILLAGER_TEMPLATES: readonly VillagerTemplateDef[] = [
  {
    id: 'barnaby_oak',
    name: 'Barnaby Bough',
    title: 'Cozy Woodsman',
    preferredJob: 'woodcutter',
    traits: ['sturdy', 'warmhearted'],
    favoriteGift: 'pumpkin_cider',
    arrivalShrineId: 'hollow_hearth_stump',
    arrivalCozinessMin: 0,
    perkId: 'seasoned_timber',
    perkSummary: 'Seasoned Timber: -10% Timber cost on all buildings.',
    cloakColor: '#a84232',
    hairColor: '#5c4033',
  },
  {
    id: 'pippa_gourd',
    name: 'Pippa Patch',
    title: 'Harvest Witch',
    preferredJob: 'pumpkin_farmer',
    traits: ['green_thumb', 'early_bird'],
    favoriteGift: 'cinder_pumpkin',
    arrivalShrineId: 'sun_gourd_shrine',
    arrivalCozinessMin: 0,
    perkId: 'bountiful_vines',
    perkSummary: 'Bountiful Vines: +15% double-harvest chance island-wide.',
    cloakColor: '#d97a2b',
    hairColor: '#362642',
  },
  {
    id: 'gideon_cog',
    name: 'Gideon Brasswick',
    title: 'Clockwork Tinker',
    preferredJob: 'tinker_carpenter',
    traits: ['inventive', 'helpful'],
    favoriteGift: 'bone_turnip',
    arrivalShrineId: null,
    arrivalCozinessMin: 25,
    perkId: 'swift_mending',
    perkSummary: 'Swift Mending: Auto-repairs cost -25% materials and finish 30% faster.',
    cloakColor: '#9e7525',
    hairColor: '#6d5442',
  },
  {
    id: 'maren_wisp',
    name: 'Maren Quill',
    title: 'Graveyard Archivist',
    preferredJob: 'lanternsmith',
    traits: ['curious', 'bright_eyed'],
    favoriteGift: 'moonbloom',
    arrivalShrineId: 'ancient_runed_waystone',
    arrivalCozinessMin: 0,
    perkId: 'clear_sight',
    perkSummary: 'Clear Sight: All Hearth Beacons gain +1 permanent fog-push radius.',
    cloakColor: '#6b5b95',
    hairColor: '#d4cfe0',
  },
  {
    id: 'bram_hearth',
    name: 'Bram Crumb',
    title: 'Autumn Baker',
    preferredJob: 'baker_innkeeper',
    traits: ['warmhearted', 'chatty'],
    favoriteGift: 'cinder_apple',
    arrivalShrineId: 'cinder_press_arbor',
    arrivalCozinessMin: 0,
    perkId: 'warm_oven_aroma',
    perkSummary: 'Warm Oven Aroma: Cabin Hearth loses 20% less warmth each night.',
    cloakColor: '#c9884f',
    hairColor: '#9e532b',
  },
  {
    id: 'vesper_thorn',
    name: 'Vesper Thorne',
    title: 'Swamp Alchemist',
    preferredJob: 'apothecary',
    traits: ['witchy', 'methodical'],
    favoriteGift: 'wisp_berry',
    arrivalShrineId: 'forgotten_wishing_well',
    arrivalCozinessMin: 0,
    perkId: 'potent_brews',
    perkSummary: 'Potent Brews: Incense & Cider buffs last 1 extra day/night.',
    cloakColor: '#2d6a62',
    hairColor: '#1f2333',
  },
  {
    id: 'corvus_watch',
    name: 'Constable Corvus',
    title: 'Lantern Constable',
    preferredJob: 'night_watch',
    traits: ['brave', 'night_owl'],
    favoriteGift: 'ghostberry_jam',
    arrivalShrineId: null,
    arrivalCozinessMin: 60,
    perkId: 'steady_watch',
    perkSummary: 'Steady Watch: Towers manned by Night Watch gain +15% range.',
    cloakColor: '#2d3b5c',
    hairColor: '#1c1d26',
  },
  {
    id: 'petra_slate',
    name: 'Petra Basalt',
    title: 'Crag Mason',
    preferredJob: 'stone_mason',
    traits: ['steadfast', 'grumpy_sweet'],
    favoriteGift: 'ward_crystal',
    arrivalShrineId: 'witchstone_bell_tower',
    arrivalCozinessMin: 0,
    perkId: 'gargoyle_masonry',
    perkSummary: 'Gargoyle Masonry: All Walls & Towers gain +20% Max HP.',
    cloakColor: '#5c586b',
    hairColor: '#3a3442',
  },
  {
    id: 'fiona_tide',
    name: 'Fiona Saltwind',
    title: 'Coastal Mariner',
    preferredJob: 'night_watch',
    traits: ['brave', 'outdoorsy'],
    favoriteGift: 'salt_lavender',
    arrivalShrineId: 'old_ferry_pier',
    arrivalCozinessMin: 0,
    perkId: 'foghorn_warning',
    perkSummary: 'Foghorn Warning: Sea-Fog enemies move 10% slower on Haunted Shoals.',
    cloakColor: '#d9a42b',
    hairColor: '#8c4b2b',
  },
  {
    id: 'toby_wick',
    name: 'Toby Taper',
    title: 'Apprentice Chandler',
    preferredJob: 'lanternsmith',
    traits: ['chatty', 'bright_eyed'],
    favoriteGift: 'cinder_pumpkin',
    arrivalShrineId: null,
    arrivalCozinessMin: 110,
    perkId: 'long_burn_wax',
    perkSummary: 'Long-Burn Wax: Candle Turrets fire +12% faster globally.',
    cloakColor: '#b56e35',
    hairColor: '#d49a4a',
  },
  {
    id: 'hazel_bramble',
    name: 'Hazel Reed',
    title: 'Marsh Herbalist',
    preferredJob: 'pumpkin_farmer',
    traits: ['green_thumb', 'curious'],
    favoriteGift: 'wisp_berry',
    arrivalShrineId: null,
    arrivalCozinessMin: 160,
    perkId: 'dew_kissed_loam',
    perkSummary: 'Dew-Kissed Loam: Watered crops retain moisture bonus across days.',
    cloakColor: '#4e7a4f',
    hairColor: '#573628',
  },
  {
    id: 'orion_bell',
    name: 'Orion Toll',
    title: 'Festival Artisan',
    preferredJob: 'tinker_carpenter',
    traits: ['methodical', 'warmhearted'],
    favoriteGift: 'harvest_feast',
    arrivalShrineId: null,
    arrivalCozinessMin: 220,
    perkId: 'festive_spirit',
    perkSummary: 'Festive Spirit: Decorative Props grant +20% bonus Town Coziness.',
    cloakColor: '#7a3b69',
    hairColor: '#c9b8a5',
  },
];

export const PROCEDURAL_FIRST_NAMES: readonly string[] = [
  'Alder', 'Bramble', 'Clover', 'Dusk', 'Elm', 'Fern', 'Gourd', 'Hearth',
  'Ivy', 'Juniper', 'Lark', 'Maple', 'Nettle', 'Opal', 'Pippin', 'Rowan', 'Sage', 'Thistle',
];

export const PROCEDURAL_LAST_NAMES: readonly string[] = [
  'Ashwood', 'Briar', 'Cinder', 'Dewdrop', 'Ember', 'Flicker',
  'Hollow', 'Lantern', 'Moss', 'Nutmeg', 'Pebble', 'Wick',
];
