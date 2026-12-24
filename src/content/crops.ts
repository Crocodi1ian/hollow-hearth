import { s, type SchemaValidator } from '../core/schema.ts';
import {
  BIOME_IDS,
  CROP_IDS,
  RESOURCE_IDS,
  type BiomeId,
  type CropId,
  type ResourceId,
} from '../core/types.ts';

export interface CropDef {
  readonly id: CropId;
  readonly label: string;
  readonly icon: string;
  readonly unlockBiome: BiomeId;
  readonly growthDays: number;
  readonly perennial: boolean;
  readonly seedCostEmbers: number;
  readonly harvestEmbers: number;
  readonly harvestProvisions: number;
  readonly harvestItemId: ResourceId;
  readonly bonusResourceId: ResourceId | null;
  readonly glowColor: string | null;
  readonly description: string;
}

export const CROP_DEF_SCHEMA: SchemaValidator<CropDef> = s.object({
  id: s.oneOf(CROP_IDS),
  label: s.string({ minLength: 1 }),
  icon: s.string({ minLength: 1 }),
  unlockBiome: s.oneOf(BIOME_IDS),
  growthDays: s.int({ min: 1, max: 10 }),
  perennial: s.boolean(),
  seedCostEmbers: s.int({ min: 1, max: 200 }),
  harvestEmbers: s.int({ min: 1, max: 500 }),
  harvestProvisions: s.int({ min: 0, max: 50 }),
  harvestItemId: s.oneOf(RESOURCE_IDS),
  bonusResourceId: s.nullable(s.oneOf(RESOURCE_IDS)),
  glowColor: s.nullable(s.string({ minLength: 4 })),
  description: s.string({ minLength: 1 }),
});

export const CROP_DEFS: readonly CropDef[] = [
  {
    id: 'cinder_pumpkin',
    label: 'Cinder Pumpkin',
    icon: '🎃',
    unlockBiome: 'whispering_pine_woods',
    growthDays: 2,
    perennial: false,
    seedCostEmbers: 6,
    harvestEmbers: 8,
    harvestProvisions: 2,
    harvestItemId: 'cinder_pumpkin',
    bonusResourceId: null,
    glowColor: '#ff9e42',
    description: 'Staple autumn gourd. Water daily for a crisp 2x harvest chime!',
  },
  {
    id: 'wisp_berry',
    label: 'Wisp Berry',
    icon: '🫐',
    unlockBiome: 'whispering_pine_woods',
    growthDays: 2,
    perennial: false,
    seedCostEmbers: 8,
    harvestEmbers: 10,
    harvestProvisions: 2,
    harvestItemId: 'wisp_berry',
    bonusResourceId: null,
    glowColor: '#4dd4b0',
    description: 'Glowing teal marsh berries used in calming Ghostberry Jam.',
  },
  {
    id: 'bone_turnip',
    label: 'Bone Turnip',
    icon: '🥕',
    unlockBiome: 'pumpkin_patch_hollow',
    growthDays: 1,
    perennial: false,
    seedCostEmbers: 5,
    harvestEmbers: 6,
    harvestProvisions: 2,
    harvestItemId: 'bone_turnip',
    bonusResourceId: null,
    glowColor: null,
    description: 'Fast 1-day harvest root ideal for early town provisions and Tinkers.',
  },
  {
    id: 'moonbloom',
    label: 'Moonbloom',
    icon: '🌙',
    unlockBiome: 'moonlit_graveyard',
    growthDays: 3,
    perennial: false,
    seedCostEmbers: 16,
    harvestEmbers: 22,
    harvestProvisions: 1,
    harvestItemId: 'moonbloom',
    bonusResourceId: 'spectral_dust',
    glowColor: '#c9a7ff',
    description: 'Luminous nocturnal flower yielding Spectral Dust for Warding Incense & Crystals.',
  },
  {
    id: 'cinder_apple',
    label: 'Cinder Apple',
    icon: '🍎',
    unlockBiome: 'cinder_orchard',
    growthDays: 2,
    perennial: true,
    seedCostEmbers: 14,
    harvestEmbers: 14,
    harvestProvisions: 3,
    harvestItemId: 'cinder_apple',
    bonusResourceId: null,
    glowColor: '#e85d3f',
    description: 'Perennial spiced orchard sapling that keeps yielding every 2 days.',
  },
  {
    id: 'salt_lavender',
    label: 'Salt Lavender',
    icon: '🪻',
    unlockBiome: 'haunted_shoals',
    growthDays: 2,
    perennial: false,
    seedCostEmbers: 12,
    harvestEmbers: 16,
    harvestProvisions: 1,
    harvestItemId: 'salt_lavender',
    bonusResourceId: 'sea_salt',
    glowColor: '#8ec5ff',
    description: 'Fragrant coastal bloom yielding Sea Salt to push back Sea-Fog tendrils.',
  },
];
