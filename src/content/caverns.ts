import { s, type SchemaValidator } from '../core/schema.ts';
import {
  CAVERN_BIOME_IDS,
  OBSTACLE_KINDS,
  RESOURCE_IDS,
  type CavernBiomeId,
  type ObstacleKind,
  type ResourceId,
} from '../core/types.ts';

export interface CavernBiomeDef {
  readonly id: CavernBiomeId;
  readonly index: number;
  readonly label: string;
  readonly subtitle: string;
  readonly walkable: boolean;
  readonly baseLight: number;
  readonly warmthBonus: number;
  readonly ceilingHeightMin: number;
  readonly ceilingHeightMax: number;
  readonly floorColor: string;
  readonly wallColor: string;
  readonly emissiveColor: string;
  readonly nativeObstacles: readonly ObstacleKind[];
  readonly forageResourceId: ResourceId | null;
  readonly description: string;
}

export const CAVERN_BIOME_DEF_SCHEMA: SchemaValidator<CavernBiomeDef> = s.object({
  id: s.oneOf(CAVERN_BIOME_IDS),
  index: s.int({ min: 0, max: 5 }),
  label: s.string({ minLength: 1 }),
  subtitle: s.string({ minLength: 1 }),
  walkable: s.boolean(),
  baseLight: s.number({ min: 0, max: 2 }),
  warmthBonus: s.number({ min: 0, max: 40 }),
  ceilingHeightMin: s.number({ min: 0, max: 12 }),
  ceilingHeightMax: s.number({ min: 0, max: 12 }),
  floorColor: s.string({ minLength: 4 }),
  wallColor: s.string({ minLength: 4 }),
  emissiveColor: s.string({ minLength: 4 }),
  nativeObstacles: s.array(s.oneOf(OBSTACLE_KINDS)),
  forageResourceId: s.nullable(s.oneOf(RESOURCE_IDS)),
  description: s.string({ minLength: 1 }),
});

export const CAVERN_BIOME_DEFS: readonly CavernBiomeDef[] = [
  {
    id: 'solid_rock',
    index: 0,
    label: 'Basalt Bedrock',
    subtitle: 'Uncarved subterranean island foundation',
    walkable: false,
    baseLight: 0,
    warmthBonus: 0,
    ceilingHeightMin: 0,
    ceilingHeightMax: 0,
    floorColor: '#12131f',
    wallColor: '#1c1d2e',
    emissiveColor: '#000000',
    nativeObstacles: [],
    forageResourceId: null,
    description: 'Dense volcanic basalt separating subterranean cavern chambers.',
  },
  {
    id: 'crystal_grotto',
    index: 1,
    label: 'Witchstone Crystal Grotto',
    subtitle: 'Jagged basalt arches studded with glowing violet-teal crystals',
    walkable: true,
    baseLight: 0.45,
    warmthBonus: 4,
    ceilingHeightMin: 3.4,
    ceilingHeightMax: 5.2,
    floorColor: '#24223a',
    wallColor: '#2d2846',
    emissiveColor: '#b85cff',
    nativeObstacles: ['witchstone_vein', 'stalagmite'],
    forageResourceId: 'witchstone',
    description: 'Primary renewable subterranean Witchstone & Cut Stone mining chambers.',
  },
  {
    id: 'mycelium_hollow',
    index: 2,
    label: 'Bioluminescent Mycelium Hollow',
    subtitle: 'Damp mossy loam lit by giant turquoise-amber Glowcaps',
    walkable: true,
    baseLight: 0.55,
    warmthBonus: 6,
    ceilingHeightMin: 3.0,
    ceilingHeightMax: 4.5,
    floorColor: '#1e3236',
    wallColor: '#222d38',
    emissiveColor: '#54e5d1',
    nativeObstacles: ['glowcap_cluster', 'stalagmite'],
    forageResourceId: 'glowcap_mushroom',
    description: 'Prime underground farming vaults for Glowcap Shrooms & Glowcap Fungal Beds.',
  },
  {
    id: 'thermal_spring',
    index: 3,
    label: 'Subterranean Thermal Spring',
    subtitle: 'Steaming mineral pools radiating cozy underground warmth',
    walkable: true,
    baseLight: 0.6,
    warmthBonus: 20,
    ceilingHeightMin: 3.2,
    ceilingHeightMax: 4.8,
    floorColor: '#243a44',
    wallColor: '#2b3242',
    emissiveColor: '#6bd6d1',
    nativeObstacles: ['stalagmite'],
    forageResourceId: 'sea_salt',
    description: 'Natural +20 Warmth sanctuary where villagers recover rest & shelter from Thunderstorms.',
  },
  {
    id: 'bat_roost',
    index: 4,
    label: 'Vaulted Dusk Bat Roost',
    subtitle: 'High stalactite domes alive with fluttering twilight bats',
    walkable: true,
    baseLight: 0.25,
    warmthBonus: 2,
    ceilingHeightMin: 4.6,
    ceilingHeightMax: 6.0,
    floorColor: '#1c1d2c',
    wallColor: '#242336',
    emissiveColor: '#8d7ad6',
    nativeObstacles: ['stalagmite', 'stone_boulder'],
    forageResourceId: 'spectral_dust',
    description: 'Home to autonomous Cavern Bats that stream out of cave mouths at Dusk; boosts Pipistrelle scouting.',
  },
  {
    id: 'deepheart_sanctum',
    index: 5,
    label: 'Deepheart Crystal Sanctum',
    subtitle: 'Ancient carved prism chamber deep beneath the Obsidian Mountains',
    walkable: true,
    baseLight: 0.85,
    warmthBonus: 12,
    ceilingHeightMin: 4.8,
    ceilingHeightMax: 6.0,
    floorColor: '#272342',
    wallColor: '#342c54',
    emissiveColor: '#76f7df',
    nativeObstacles: ['witchstone_vein'],
    forageResourceId: 'witchstone',
    description: 'Houses the optional Deepheart Sanctum shrine granting permanent cavern light and daily Storm-Ward blessings.',
  },
];
