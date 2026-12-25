import { s, type SchemaValidator } from '../core/schema.ts';
import { MOODLET_IDS, type MoodletId } from '../core/types.ts';

export type MoodletCategory = 'warmth' | 'nature' | 'social' | 'heroic' | 'comfort' | 'chill';

export interface MoodletDef {
  readonly id: MoodletId;
  readonly label: string;
  readonly delta: number;
  readonly durationSeconds: number;
  readonly icon: string;
  readonly category: MoodletCategory;
  readonly description: string;
}

const MOODLET_CATEGORIES = ['warmth', 'nature', 'social', 'heroic', 'comfort', 'chill'] as const;

export const MOODLET_DEF_SCHEMA: SchemaValidator<MoodletDef> = s.object({
  id: s.oneOf(MOODLET_IDS),
  label: s.string({ minLength: 1 }),
  delta: s.int({ min: -30, max: 30 }),
  durationSeconds: s.int({ min: 30, max: 1200 }),
  icon: s.string({ minLength: 1 }),
  category: s.oneOf(MOODLET_CATEGORIES),
  description: s.string({ minLength: 1 }),
});

export const MOODLET_DEFS: readonly MoodletDef[] = [
  {
    id: 'toasty_hearthside',
    label: 'Toasty Hearthside',
    delta: 12,
    durationSeconds: 180,
    icon: '🔥',
    category: 'warmth',
    description: 'Warmed hands beside a glowing Hearth Bonfire, Cabin Hearth, or steaming spring.',
  },
  {
    id: 'watched_deer_waterfall',
    label: 'Watched Deer at Waterfall',
    delta: 8,
    durationSeconds: 240,
    icon: '🦌',
    category: 'nature',
    description: 'Paused to admire a misty waterfall or peaceful autumn deer herd.',
  },
  {
    id: 'braved_storm_together',
    label: 'Braved the Storm Together',
    delta: 10,
    durationSeconds: 300,
    icon: '⛈️',
    category: 'social',
    description: 'Shared warm shelter with a neighbor while autumn thunder rolled overhead.',
  },
  {
    id: 'fresh_cider_aroma',
    label: 'Fresh Cider Aroma',
    delta: 9,
    durationSeconds: 150,
    icon: '🥧',
    category: 'comfort',
    description: 'Caught the spiced downwind scent of fresh bakery pie or roasting bonfire chestnuts.',
  },
  {
    id: 'bucket_brigade_hero',
    label: 'Bucket Brigade Hero',
    delta: 14,
    durationSeconds: 360,
    icon: '🪣',
    category: 'heroic',
    description: 'Rushed water to douse a wind-driven brushfire and keep the woods safe.',
  },
  {
    id: 'singing_wind_chimes',
    label: 'Singing Wind Chimes',
    delta: 7,
    durationSeconds: 180,
    icon: '🎐',
    category: 'nature',
    description: 'Soothed by pentatonic wind chimes dancing in the autumn breeze.',
  },
  {
    id: 'skated_frozen_brook',
    label: 'Skated the Frozen Brook',
    delta: 11,
    durationSeconds: 240,
    icon: '❄️',
    category: 'nature',
    description: 'Glided joyfully across a glittering frozen stream during Moonlit Frost.',
  },
  {
    id: 'fulfilled_hearts_wish',
    label: "Fulfilled Heart's Wish",
    delta: 18,
    durationSeconds: 480,
    icon: '✨',
    category: 'heroic',
    description: 'Saw a cherished personal island wish brought to life.',
  },
  {
    id: 'bonfire_melody',
    label: 'Bonfire Melody',
    delta: 12,
    durationSeconds: 300,
    icon: '🎵',
    category: 'social',
    description: 'Sang and traded stories around a crackling Spontaneous Bonfire Music Night.',
  },
  {
    id: 'befriended_wild_fox',
    label: 'Befriended a Wild Fox',
    delta: 9,
    durationSeconds: 240,
    icon: '🦊',
    category: 'nature',
    description: 'Shared quiet fireside warmth with a trusting Autumn Red Fox.',
  },
  {
    id: 'alluvial_bloom_stroll',
    label: 'Wildflower Stroll',
    delta: 6,
    durationSeconds: 180,
    icon: '🌼',
    category: 'nature',
    description: 'Strolled through fresh post-rain wildflowers or ash-enriched ember blooms.',
  },
  {
    id: 'warm_cavern_spring',
    label: 'Steaming Mineral Spring',
    delta: 10,
    durationSeconds: 240,
    icon: '♨️',
    category: 'warmth',
    description: 'Rested beside a glowing subterranean thermal mineral spring.',
  },
  {
    id: 'cozy_neighbor_chat',
    label: 'Cozy Neighbor Chat',
    delta: 7,
    durationSeconds: 150,
    icon: '💬',
    category: 'social',
    description: 'Exchanged warm island rumors and laughter with a friendly neighbor.',
  },
  {
    id: 'damp_cloak',
    label: 'Damp Cloak',
    delta: -5,
    durationSeconds: 120,
    icon: '🌧️',
    category: 'chill',
    description: 'Caught out in a heavy downpour — clears right away beside any hearth or bonfire.',
  },
  {
    id: 'chilly_draft',
    label: 'Chilly Draft',
    delta: -6,
    durationSeconds: 120,
    icon: '🥶',
    category: 'chill',
    description: 'Nippy frost breeze outdoors — longing for a warm bonfire or mug of Frostward Tea.',
  },
  {
    id: 'spooked_by_mist',
    label: 'Spooked by Sea-Fog',
    delta: -10,
    durationSeconds: 90,
    icon: '👻',
    category: 'chill',
    description: 'Startled by drifting Sea-Fog beasts — soothed swiftly by friends or wind chimes.',
  },
];
