import { s, type SchemaValidator } from '../core/schema.ts';
import {
  OBSTACLE_KINDS,
  ONBOARDING_STEP_IDS,
  RESOURCE_IDS,
  type DifficultyPreset,
  type MoonModifier,
  type ObstacleKind,
  type OnboardingStepId,
  type ResourceCost,
} from '../core/types.ts';

export interface ReclamationTierDef {
  readonly tier: number;
  readonly title: string;
  readonly reclaimedPctMin: number;
  readonly shrinesMin: number;
  readonly popCap: number;
  readonly cozinessTarget: number;
  readonly summary: string;
}

export interface MoonModifierDef {
  readonly id: MoonModifier;
  readonly label: string;
  readonly icon: string;
  readonly fogIntensity: number;
  readonly enemyHpMult: number;
  readonly enemyCountMult: number;
  readonly emberRewardMult: number;
  readonly cropGrowthMult: number;
  readonly description: string;
}

export interface DifficultyDef {
  readonly id: DifficultyPreset;
  readonly label: string;
  readonly enemyHpMult: number;
  readonly enemyDamageMult: number;
  readonly waveSizeMult: number;
  readonly warmthDecayMult: number;
  readonly description: string;
}

export interface OnboardingStepDef {
  readonly id: OnboardingStepId;
  readonly title: string;
  readonly detail: string;
}

export interface ObstacleDef {
  readonly kind: ObstacleKind;
  readonly label: string;
  readonly maxHp: number;
  readonly drops: ResourceCost;
}

const COST_SCHEMA: SchemaValidator<ResourceCost> = s.record(
  s.oneOf(RESOURCE_IDS),
  s.int({ min: 1, max: 999 }),
);

export const OBSTACLE_DEF_SCHEMA: SchemaValidator<ObstacleDef> = s.object({
  kind: s.oneOf(OBSTACLE_KINDS),
  label: s.string({ minLength: 1 }),
  maxHp: s.int({ min: 1, max: 20 }),
  drops: COST_SCHEMA,
});

export const OBSTACLE_DEFS: readonly ObstacleDef[] = [
  { kind: 'pine_tree', label: 'Whispering Pine', maxHp: 2, drops: { timber: 4 } },
  { kind: 'autumn_maple', label: 'Crimson Maple', maxHp: 2, drops: { timber: 5, embers: 2 } },
  { kind: 'stone_boulder', label: 'Mossy Boulder', maxHp: 3, drops: { stone: 4 } },
  { kind: 'bramble_patch', label: 'Briar Bramble', maxHp: 1, drops: { timber: 2, embers: 3 } },
  { kind: 'witchstone_vein', label: 'Witchstone Geode', maxHp: 4, drops: { stone: 3, witchstone: 2 } },
  { kind: 'driftwood_pile', label: 'Salt Driftwood', maxHp: 2, drops: { timber: 4, sea_salt: 1 } },
  { kind: 'stalagmite', label: 'Basalt Stalagmite', maxHp: 3, drops: { stone: 4 } },
  { kind: 'glowcap_cluster', label: 'Wild Glowcap Cluster', maxHp: 1, drops: { glowcap_mushroom: 2, embers: 6 } },
];

export const RECLAMATION_TIERS: readonly ReclamationTierDef[] = [
  {
    tier: 0,
    title: 'The Lone Clearing',
    reclaimedPctMin: 0,
    shrinesMin: 0,
    popCap: 2,
    cozinessTarget: 0,
    summary: 'Cabin Hearth, Bramble, Starter Crops, Hearth Beacon, Candle Turret & Cottage.',
  },
  {
    tier: 1,
    title: 'Lantern Hamlet',
    reclaimedPctMin: 12,
    shrinesMin: 1,
    popCap: 5,
    cozinessTarget: 35,
    summary: 'Unlocks Farmstead, Mason Yard, Tinker Auto-Repair, Pet Nook, Jack-o’-Cannon & Snares.',
  },
  {
    tier: 2,
    title: 'Whispering Village',
    reclaimedPctMin: 30,
    shrinesMin: 2,
    popCap: 9,
    cozinessTarget: 95,
    summary: 'Unlocks Apothecary, Bakery/Tavern Lantern Nights, Lantern Spire, Watchpost & Salt-Bell.',
  },
  {
    tier: 3,
    title: 'Autumn Township',
    reclaimedPctMin: 52,
    shrinesMin: 4,
    popCap: 13,
    cozinessTarget: 185,
    summary: 'Unlocks Obsidian Crags Witchstone upgrades, Townhouses & Harvest Moon celebrations.',
  },
  {
    tier: 4,
    title: 'Hearth Haven',
    reclaimedPctMin: 74,
    shrinesMin: 5,
    popCap: 16,
    cozinessTarget: 300,
    summary: 'All 6 Shrines within reach; unlocks Grand Harbor Lighthouse construction on Lighthouse Cape!',
  },
  {
    tier: 5,
    title: 'Sovereign Halloween Isle',
    reclaimedPctMin: 95,
    shrinesMin: 6,
    popCap: 18,
    cozinessTarget: 450,
    summary: 'Grand Lighthouse Lit! Ancient Miasma banished shore-to-shore; Peaceful & Coastal Raid modes open.',
  },
];

export const COZINESS_STAR_THRESHOLDS: readonly number[] = [35, 95, 185, 300, 450] as const;

export const MOON_MODIFIERS: readonly MoonModifierDef[] = [
  {
    id: 'none',
    label: 'Autumn Moon',
    icon: '🌙',
    fogIntensity: 0.85,
    enemyHpMult: 1.0,
    enemyCountMult: 1.0,
    emberRewardMult: 1.0,
    cropGrowthMult: 1.0,
    description: 'Standard rolling Sea-Fog tide from the coastal waters.',
  },
  {
    id: 'harvest_moon',
    label: 'Harvest Moon',
    icon: '🌕',
    fogIntensity: 0.9,
    enemyHpMult: 1.05,
    enemyCountMult: 1.15,
    emberRewardMult: 1.5,
    cropGrowthMult: 2.0,
    description: 'Crops grow 2x faster overnight and waves drop +50% golden Embers!',
  },
  {
    id: 'sea_squall',
    label: 'Misty Sea-Squall',
    icon: '🌊',
    fogIntensity: 1.0,
    enemyHpMult: 1.08,
    enemyCountMult: 1.2,
    emberRewardMult: 1.35,
    cropGrowthMult: 1.0,
    description: 'Heavy ocean mist surges closer unless Beacons are Overbright; +35% Embers.',
  },
  {
    id: 'blood_moon',
    label: 'Blood Moon Tide',
    icon: '🩸',
    fogIntensity: 1.0,
    enemyHpMult: 1.22,
    enemyCountMult: 1.35,
    emberRewardMult: 2.0,
    cropGrowthMult: 1.0,
    description: 'Multi-shore surge led by a Brine Leviathan Herald; 2x Embers & Witchstone!',
  },
  {
    id: 'all_hallows',
    label: "All Hallows' Festival",
    icon: '🏮',
    fogIntensity: 0.35,
    enemyHpMult: 0,
    enemyCountMult: 0,
    emberRewardMult: 1.0,
    cropGrowthMult: 1.5,
    description: 'Zero raids tonight! The whole township parades under sky lanterns for 2x bonds.',
  },
  {
    id: 'peaceful_autumn',
    label: 'Peaceful Eternal Autumn',
    icon: '🍂',
    fogIntensity: 0.45,
    enemyHpMult: 0,
    enemyCountMult: 0,
    emberRewardMult: 1.0,
    cropGrowthMult: 1.0,
    description: 'Ocean mist stays peacefully offshore; pure cozy island life-sim & decorating.',
  },
];

export const DIFFICULTY_DEFS: readonly DifficultyDef[] = [
  {
    id: 'cozy_breeze',
    label: 'Cozy Breeze',
    enemyHpMult: 0.6,
    enemyDamageMult: 0.65,
    waveSizeMult: 0.75,
    warmthDecayMult: 0.7,
    description: 'Relaxed story pacing with gentler fog waves and generous hearth warmth.',
  },
  {
    id: 'standard_hearth',
    label: 'Standard Hearth',
    enemyHpMult: 1.0,
    enemyDamageMult: 1.0,
    waveSizeMult: 1.0,
    warmthDecayMult: 1.0,
    description: 'Intended Hollow Hearth balance of cozy township life and tactical coastal nights.',
  },
  {
    id: 'spooky_challenge',
    label: 'Spooky Challenge',
    enemyHpMult: 1.35,
    enemyDamageMult: 1.25,
    waveSizeMult: 1.3,
    warmthDecayMult: 1.2,
    description: 'Brisker Sea-Fog raids and bolder Blood Moons for seasoned defenders.',
  },
];

export const ONBOARDING_STEPS: readonly OnboardingStepDef[] = [
  {
    id: ONBOARDING_STEP_IDS[0],
    title: 'Harvest Your Ripe Cinder Pumpkin',
    detail: 'Tap the glowing pumpkin by your porch (0 energy!) to gather Embers and Provisions.',
  },
  {
    id: ONBOARDING_STEP_IDS[1],
    title: 'Pet Bramble the Black Cat',
    detail: 'Say hello to Bramble on the porch for purrs, bonus seeds, and hearth luck!',
  },
  {
    id: ONBOARDING_STEP_IDS[2],
    title: 'Push Back the Miasma with a Hearth Beacon',
    detail: 'Open Build [B] -> Fog & Defense -> place a Hearth Beacon near the glowing edge to reclaim land!',
  },
  {
    id: ONBOARDING_STEP_IDS[3],
    title: 'Set Up a Candle Turret',
    detail: 'Place a Candle Turret along the fog approach before Dusk falls.',
  },
  {
    id: ONBOARDING_STEP_IDS[4],
    title: 'Ring the Dusk Bell & Cast a Hearth Spark',
    detail: 'Press Dusk Bell [N] when ready, then tap/click advancing Sea-Fog beasts to throw Sparks!',
  },
  {
    id: ONBOARDING_STEP_IDS[5],
    title: 'Cleanse the Hollow Hearth Stump & Welcome Barnaby',
    detail: 'Reach the glowing pine stump shrine to rescue your first villager, then build a Crooked Cottage!',
  },
  {
    id: ONBOARDING_STEP_IDS[6],
    title: 'Island Mayor Ready!',
    detail: 'Push back the Miasma, grow your cozy Halloween township, and light the Grand Lighthouse!',
  },
];
