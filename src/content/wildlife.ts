import { s, type SchemaValidator } from '../core/schema.ts';
import {
  BIOME_IDS,
  WILDLIFE_IDS,
  WORLD_LAYERS,
  type BiomeId,
  type WildlifeId,
  type WorldLayer,
} from '../core/types.ts';

export interface WildlifeDef {
  readonly id: WildlifeId;
  readonly label: string;
  readonly species: string;
  readonly nativeLayer: WorldLayer;
  readonly canTraversePortals: boolean;
  readonly budgetMin: number;
  readonly budgetMax: number;
  readonly herdSizeMin: number;
  readonly herdSizeMax: number;
  readonly moveSpeed: number;
  readonly flightAltitude: number;
  readonly activeHours: readonly [number, number];
  readonly sheltersInStorm: boolean;
  readonly requiresLowTide: boolean;
  readonly requiresFreshWater: boolean;
  readonly preferredBiomes: readonly BiomeId[];
  readonly primaryColor: string;
  readonly accentColor: string;
  readonly description: string;
}

export const WILDLIFE_DEF_SCHEMA: SchemaValidator<WildlifeDef> = s.object({
  id: s.oneOf(WILDLIFE_IDS),
  label: s.string({ minLength: 1 }),
  species: s.string({ minLength: 1 }),
  nativeLayer: s.oneOf(WORLD_LAYERS),
  canTraversePortals: s.boolean(),
  budgetMin: s.int({ min: 1, max: 64 }),
  budgetMax: s.int({ min: 1, max: 64 }),
  herdSizeMin: s.int({ min: 1, max: 24 }),
  herdSizeMax: s.int({ min: 1, max: 24 }),
  moveSpeed: s.number({ min: 0.2, max: 8 }),
  flightAltitude: s.number({ min: 0, max: 12 }),
  activeHours: s.tuple2(s.number({ min: 0, max: 24 }), s.number({ min: 0, max: 24 })),
  sheltersInStorm: s.boolean(),
  requiresLowTide: s.boolean(),
  requiresFreshWater: s.boolean(),
  preferredBiomes: s.array(s.oneOf(BIOME_IDS), { minLength: 1 }),
  primaryColor: s.string({ minLength: 4 }),
  accentColor: s.string({ minLength: 4 }),
  description: s.string({ minLength: 1 }),
});

export const WILDLIFE_DEFS: readonly WildlifeDef[] = [
  {
    id: 'autumn_deer',
    label: 'Autumn Deer',
    species: 'Hearthwood Stag & Doe',
    nativeLayer: 0,
    canTraversePortals: false,
    budgetMin: 9,
    budgetMax: 14,
    herdSizeMin: 3,
    herdSizeMax: 5,
    moveSpeed: 1.5,
    flightAltitude: 0,
    activeHours: [6, 19.5],
    sheltersInStorm: true,
    requiresLowTide: false,
    requiresFreshWater: false,
    preferredBiomes: ['whispering_pine_woods', 'cinder_orchard', 'pumpkin_patch_hollow'],
    primaryColor: '#a86b42',
    accentColor: '#f2e4cf',
    description: 'Gentle woodland herds that graze sunlit glades, drink at streams at dawn/dusk, and shelter under pines in storms.',
  },
  {
    id: 'island_crow',
    label: 'Autumn Crow',
    species: 'Scarecrow Ravenling',
    nativeLayer: 0,
    canTraversePortals: false,
    budgetMin: 6,
    budgetMax: 10,
    herdSizeMin: 2,
    herdSizeMax: 4,
    moveSpeed: 3.2,
    flightAltitude: 4.2,
    activeHours: [6.5, 18.5],
    sheltersInStorm: true,
    requiresLowTide: false,
    requiresFreshWater: false,
    preferredBiomes: ['pumpkin_patch_hollow', 'moonlit_graveyard', 'obsidian_crags'],
    primaryColor: '#232234',
    accentColor: '#606888',
    description: 'Wheels along live autumn wind currents by day and perches on rooftops, fences, and orchard ridges.',
  },
  {
    id: 'twilight_owl',
    label: 'Twilight Owl',
    species: 'Mistwood Barn Owl',
    nativeLayer: 0,
    canTraversePortals: false,
    budgetMin: 4,
    budgetMax: 6,
    herdSizeMin: 1,
    herdSizeMax: 2,
    moveSpeed: 2.6,
    flightAltitude: 4.8,
    activeHours: [17.5, 6.5],
    sheltersInStorm: true,
    requiresLowTide: false,
    requiresFreshWater: false,
    preferredBiomes: ['moonlit_graveyard', 'whispering_pine_woods', 'misty_saltmarsh'],
    primaryColor: '#d9cbb8',
    accentColor: '#ffb84d',
    description: 'Glides silently over twilight mist banks and emits cozy stereo hoots across coastal valleys.',
  },
  {
    id: 'shore_crab',
    label: 'Tidal Shore Crab',
    species: 'Amber Sand Crab',
    nativeLayer: 0,
    canTraversePortals: false,
    budgetMin: 6,
    budgetMax: 10,
    herdSizeMin: 2,
    herdSizeMax: 3,
    moveSpeed: 1.25,
    flightAltitude: 0,
    activeHours: [0, 24],
    sheltersInStorm: true,
    requiresLowTide: true,
    requiresFreshWater: false,
    preferredBiomes: ['haunted_shoals'],
    primaryColor: '#d4613b',
    accentColor: '#f5b878',
    description: 'Scuttles sideways across exposed wet-sand flats at low tide and ducks into burrows as waves rise.',
  },
  {
    id: 'stream_fish',
    label: 'Leaping Stream Fish',
    species: 'Copper Brook Trout',
    nativeLayer: 0,
    canTraversePortals: false,
    budgetMin: 6,
    budgetMax: 10,
    herdSizeMin: 2,
    herdSizeMax: 3,
    moveSpeed: 1.1,
    flightAltitude: 0.75,
    activeHours: [5.5, 20.5],
    sheltersInStorm: false,
    requiresLowTide: false,
    requiresFreshWater: true,
    preferredBiomes: ['whispering_pine_woods', 'pumpkin_patch_hollow', 'misty_saltmarsh'],
    primaryColor: '#d9a45b',
    accentColor: '#9ce7e0',
    description: 'Leaps in sparkling silver-amber arcs above freshwater streams and ponds, surging during Autumn Drizzle.',
  },
  {
    id: 'cavern_bat',
    label: 'Dusk Cavern Bat',
    species: 'Crystal-Wing Bat',
    nativeLayer: 1,
    canTraversePortals: true,
    budgetMin: 16,
    budgetMax: 24,
    herdSizeMin: 4,
    herdSizeMax: 8,
    moveSpeed: 3.6,
    flightAltitude: 3.2,
    activeHours: [17.5, 6.0],
    sheltersInStorm: true,
    requiresLowTide: false,
    requiresFreshWater: false,
    preferredBiomes: ['obsidian_crags', 'whispering_pine_woods', 'moonlit_graveyard'],
    primaryColor: '#3c2e56',
    accentColor: '#b85cff',
    description: 'Roosts inside subterranean bat vaults by day and streams out of surface Cave Mouths at Dusk as a living landmark.',
  },
];
