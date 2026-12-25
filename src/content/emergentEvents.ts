import { s, type SchemaValidator } from '../core/schema.ts';
import {
  EMERGENT_EVENT_IDS,
  MOODLET_IDS,
  type EmergentEventId,
  type MoodletId,
} from '../core/types.ts';

export interface EmergentEventDef {
  readonly id: EmergentEventId;
  readonly label: string;
  readonly shortLabel: string;
  readonly icon: string;
  readonly durationSeconds: number;
  readonly cozinessBonus: number;
  readonly bondMultiplier: number;
  readonly moodletId: MoodletId | null;
  readonly description: string;
}

export const EMERGENT_EVENT_DEF_SCHEMA: SchemaValidator<EmergentEventDef> = s.object({
  id: s.oneOf(EMERGENT_EVENT_IDS),
  label: s.string({ minLength: 1 }),
  shortLabel: s.string({ minLength: 1 }),
  icon: s.string({ minLength: 1 }),
  durationSeconds: s.int({ min: 30, max: 600 }),
  cozinessBonus: s.int({ min: 0, max: 50 }),
  bondMultiplier: s.number({ min: 1.0, max: 3.0 }),
  moodletId: s.nullable(s.oneOf(MOODLET_IDS)),
  description: s.string({ minLength: 1 }),
});

export const EMERGENT_EVENT_DEFS: readonly EmergentEventDef[] = [
  {
    id: 'bonfire_music_night',
    label: 'Spontaneous Bonfire Music Night',
    shortLabel: 'Bonfire Music',
    icon: '🎵',
    durationSeconds: 150,
    cozinessBonus: 14,
    bondMultiplier: 2.0,
    moodletId: 'bonfire_melody',
    description: 'Villagers and befriended foxes gather around a glowing Hearth Bonfire for twilight acoustic melodies and 2x friendship gain.',
  },
  {
    id: 'storm_hearth_huddle',
    label: 'Storm Hearth Huddle',
    shortLabel: 'Storm Huddle',
    icon: '⛈️',
    durationSeconds: 140,
    cozinessBonus: 10,
    bondMultiplier: 1.75,
    moodletId: 'braved_storm_together',
    description: 'Neighbors shelter indoors sharing warm cider and trading island rumors at 2x speed while Cabin warmth holds steady.',
  },
  {
    id: 'dawn_mushroom_forage',
    label: 'Dawn Mushroom Foraging Party',
    shortLabel: 'Mushroom Party',
    icon: '🍄',
    durationSeconds: 130,
    cozinessBonus: 8,
    bondMultiplier: 1.5,
    moodletId: 'alluvial_bloom_stroll',
    description: 'Curious townsfolk stroll out after the rain to gather wild berries, wildflowers, and bonus Glowcap mushrooms together.',
  },
  {
    id: 'frozen_river_lantern_walk',
    label: 'Frozen River Lantern Walk',
    shortLabel: 'Lantern Walk',
    icon: '❄️',
    durationSeconds: 140,
    cozinessBonus: 12,
    bondMultiplier: 1.75,
    moodletId: 'skated_frozen_brook',
    description: 'Townsfolk carry glowing amber lanterns across glittering frozen streams during a crisp Moonlit Frost evening.',
  },
  {
    id: 'firefly_migration',
    label: 'Twilight Firefly Migration',
    shortLabel: 'Firefly Bloom',
    icon: '✨',
    durationSeconds: 150,
    cozinessBonus: 12,
    bondMultiplier: 1.4,
    moodletId: 'watched_deer_waterfall',
    description: 'Golden-mint firefly swarms sweep across ponds and crops, pollinating outdoor gardens (+30% growth & double harvests).',
  },
  {
    id: 'wandering_peddler',
    label: 'Wandering Island Peddler',
    shortLabel: 'Peddler Skiff',
    icon: '⛵',
    durationSeconds: 240,
    cozinessBonus: 6,
    bondMultiplier: 1.2,
    moodletId: null,
    description: 'A lantern-lit autumn skiff moors along the coast offering three rotating cozy trades of rare seeds, teas, and Witchstone.',
  },
];
