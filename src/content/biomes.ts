import { s, type SchemaValidator } from '../core/schema.ts';
import {
  BIOME_IDS,
  OBSTACLE_KINDS,
  SHRINE_IDS,
  type BiomeId,
  type ObstacleKind,
  type ShrineId,
} from '../core/types.ts';

export interface BiomeDef {
  readonly id: BiomeId;
  readonly index: number;
  readonly label: string;
  readonly subtitle: string;
  readonly ringMin: number;
  readonly ringMax: number;
  readonly elevRange: readonly [number, number];
  readonly moistureRange: readonly [number, number];
  readonly spookinessRange: readonly [number, number];
  readonly minAreaShare: number;
  readonly cropGrowthMult: number;
  readonly paletteReclaimed: {
    readonly ground: string;
    readonly groundAlt: string;
    readonly accent: string;
    readonly foliage: string;
  };
  readonly paletteFogged: {
    readonly ground: string;
    readonly accent: string;
  };
  readonly nativeObstacles: readonly ObstacleKind[];
  readonly shrineId: ShrineId | null;
}

export const BIOME_DEF_SCHEMA: SchemaValidator<BiomeDef> = s.object({
  id: s.oneOf(BIOME_IDS),
  index: s.int({ min: 0, max: 7 }),
  label: s.string({ minLength: 1 }),
  subtitle: s.string({ minLength: 1 }),
  ringMin: s.number({ min: 0, max: 1 }),
  ringMax: s.number({ min: 0, max: 1 }),
  elevRange: s.tuple2(s.number({ min: 0, max: 1 }), s.number({ min: 0, max: 1 })),
  moistureRange: s.tuple2(s.number({ min: 0, max: 1 }), s.number({ min: 0, max: 1 })),
  spookinessRange: s.tuple2(s.number({ min: 0, max: 1 }), s.number({ min: 0, max: 1 })),
  minAreaShare: s.number({ min: 0, max: 0.5 }),
  cropGrowthMult: s.number({ min: 0, max: 3 }),
  paletteReclaimed: s.object({
    ground: s.string({ minLength: 4 }),
    groundAlt: s.string({ minLength: 4 }),
    accent: s.string({ minLength: 4 }),
    foliage: s.string({ minLength: 4 }),
  }),
  paletteFogged: s.object({
    ground: s.string({ minLength: 4 }),
    accent: s.string({ minLength: 4 }),
  }),
  nativeObstacles: s.array(s.oneOf(OBSTACLE_KINDS)),
  shrineId: s.nullable(s.oneOf(SHRINE_IDS)),
});

export const BIOME_DEFS: readonly BiomeDef[] = [
  {
    id: 'abyssal_ocean',
    index: 0,
    label: 'Abyssal Sea',
    subtitle: 'Dark tidal waters where nightly Sea-Fog gathers',
    ringMin: 0.85,
    ringMax: 1.0,
    elevRange: [0.0, 0.28],
    moistureRange: [0.8, 1.0],
    spookinessRange: [0.4, 1.0],
    minAreaShare: 0.18,
    cropGrowthMult: 0,
    paletteReclaimed: {
      ground: '#121826',
      groundAlt: '#172236',
      accent: '#3A5472',
      foliage: '#28415C',
    },
    paletteFogged: {
      ground: '#0B0F1A',
      accent: '#263547',
    },
    nativeObstacles: [],
    shrineId: null,
  },
  {
    id: 'whispering_pine_woods',
    index: 1,
    label: 'Whispering Pine Woods',
    subtitle: 'Sheltered evergreen heart surrounding your Crooked Cabin',
    ringMin: 0.0,
    ringMax: 0.34,
    elevRange: [0.38, 0.68],
    moistureRange: [0.3, 0.68],
    spookinessRange: [0.0, 0.42],
    minAreaShare: 0.08,
    cropGrowthMult: 1.0,
    paletteReclaimed: {
      ground: '#3D4A35',
      groundAlt: '#34412E',
      accent: '#B86B35',
      foliage: '#2B3D2C',
    },
    paletteFogged: {
      ground: '#23282E',
      accent: '#3D444E',
    },
    nativeObstacles: ['pine_tree', 'stone_boulder', 'bramble_patch'],
    shrineId: 'hollow_hearth_stump',
  },
  {
    id: 'pumpkin_patch_hollow',
    index: 2,
    label: 'Pumpkin Patch Hollow',
    subtitle: 'Sun-dappled amber loam where crops grow 25% faster',
    ringMin: 0.2,
    ringMax: 0.62,
    elevRange: [0.34, 0.62],
    moistureRange: [0.32, 0.66],
    spookinessRange: [0.15, 0.56],
    minAreaShare: 0.08,
    cropGrowthMult: 1.25,
    paletteReclaimed: {
      ground: '#5C542B',
      groundAlt: '#4F4824',
      accent: '#D97A2B',
      foliage: '#C95B2A',
    },
    paletteFogged: {
      ground: '#2C2B2E',
      accent: '#4A474F',
    },
    nativeObstacles: ['autumn_maple', 'bramble_patch', 'stone_boulder'],
    shrineId: 'sun_gourd_shrine',
  },
  {
    id: 'misty_saltmarsh',
    index: 3,
    label: 'Misty Saltmarsh',
    subtitle: 'Peat-moss fen lit by teal will-o’-wisps and lantern-reeds',
    ringMin: 0.24,
    ringMax: 0.78,
    elevRange: [0.28, 0.48],
    moistureRange: [0.64, 1.0],
    spookinessRange: [0.25, 0.85],
    minAreaShare: 0.06,
    cropGrowthMult: 1.1,
    paletteReclaimed: {
      ground: '#2E4742',
      groundAlt: '#263D38',
      accent: '#4DD4B0',
      foliage: '#3B5949',
    },
    paletteFogged: {
      ground: '#1B262B',
      accent: '#334A4E',
    },
    nativeObstacles: ['pine_tree', 'bramble_patch'],
    shrineId: 'forgotten_wishing_well',
  },
  {
    id: 'moonlit_graveyard',
    index: 4,
    label: 'Moonlit Graveyard',
    subtitle: 'Mossy cairns, twisted yews, and silver-violet spirit blooms',
    ringMin: 0.42,
    ringMax: 0.84,
    elevRange: [0.38, 0.68],
    moistureRange: [0.25, 0.65],
    spookinessRange: [0.55, 1.0],
    minAreaShare: 0.05,
    cropGrowthMult: 1.0,
    paletteReclaimed: {
      ground: '#363A47',
      groundAlt: '#2E323E',
      accent: '#9D8CE8',
      foliage: '#4D455E',
    },
    paletteFogged: {
      ground: '#1D1F29',
      accent: '#383A4A',
    },
    nativeObstacles: ['stone_boulder', 'bramble_patch', 'pine_tree'],
    shrineId: 'ancient_runed_waystone',
  },
  {
    id: 'cinder_orchard',
    index: 5,
    label: 'Cinder Orchard',
    subtitle: 'Scarlet apple boughs, warm ember petals, and spiced timber',
    ringMin: 0.38,
    ringMax: 0.82,
    elevRange: [0.42, 0.72],
    moistureRange: [0.0, 0.45],
    spookinessRange: [0.35, 0.85],
    minAreaShare: 0.05,
    cropGrowthMult: 1.15,
    paletteReclaimed: {
      ground: '#4F3331',
      groundAlt: '#442B29',
      accent: '#E85D3F',
      foliage: '#6E2C2B',
    },
    paletteFogged: {
      ground: '#282026',
      accent: '#4A3942',
    },
    nativeObstacles: ['autumn_maple', 'bramble_patch'],
    shrineId: 'cinder_press_arbor',
  },
  {
    id: 'obsidian_crags',
    index: 6,
    label: 'Obsidian Basalt Crags',
    subtitle: 'Highland slate ridges veined with glowing purple Witchstone',
    ringMin: 0.48,
    ringMax: 0.88,
    elevRange: [0.7, 1.0],
    moistureRange: [0.0, 0.55],
    spookinessRange: [0.45, 1.0],
    minAreaShare: 0.04,
    cropGrowthMult: 0.75,
    paletteReclaimed: {
      ground: '#36333D',
      groundAlt: '#2D2A33',
      accent: '#B85CFF',
      foliage: '#544F61',
    },
    paletteFogged: {
      ground: '#1A1921',
      accent: '#373342',
    },
    nativeObstacles: ['stone_boulder', 'witchstone_vein'],
    shrineId: 'witchstone_bell_tower',
  },
  {
    id: 'haunted_shoals',
    index: 7,
    label: 'Haunted Shoals',
    subtitle: 'Driftwood coves, sea-salt beaches, Old Ferry Pier & Lighthouse Cape',
    ringMin: 0.7,
    ringMax: 0.96,
    elevRange: [0.28, 0.36],
    moistureRange: [0.45, 1.0],
    spookinessRange: [0.3, 1.0],
    minAreaShare: 0.06,
    cropGrowthMult: 0.9,
    paletteReclaimed: {
      ground: '#4E4A42',
      groundAlt: '#454038',
      accent: '#6BD6D1',
      foliage: '#695645',
    },
    paletteFogged: {
      ground: '#1F272E',
      accent: '#3A4954',
    },
    nativeObstacles: ['driftwood_pile', 'stone_boulder'],
    shrineId: 'old_ferry_pier',
  },
];
