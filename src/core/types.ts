export type EntityId = number; // Monotonic positive integer >= 1 (0 means "none")

export type MapSizePreset = 64 | 80 | 96 | 128;
export type WorldLayer = 0 | 1; // 0 = Surface Island, 1 = Subterranean Caverns
export const WORLD_LAYERS = [0, 1] as const;

export type RenderQualityPreset = 'ultra' | 'high' | 'balanced' | 'battery';
export const RENDER_QUALITY_PRESETS = ['ultra', 'high', 'balanced', 'battery'] as const;

export type StartPreset = 'lone_cabin' | 'quick_hamlet';
export type DifficultyPreset = 'cozy_breeze' | 'standard_hearth' | 'spooky_challenge';

export type Phase = 'day' | 'dusk' | 'night' | 'dawn_summary';
export type WarmthTier = 'toasty' | 'cozy' | 'chilly';
export type TowerTargeting = 'closest' | 'strongest' | 'fastest' | 'fogborn';
export type SimSpeed = 1 | 2 | 3;

export type MoonModifier =
  | 'none'
  | 'harvest_moon'
  | 'sea_squall'
  | 'blood_moon'
  | 'all_hallows'
  | 'peaceful_autumn';

export const WEATHER_IDS = [
  'golden_autumn',
  'leaf_gale',
  'coastal_mist',
  'autumn_drizzle',
  'thunderstorm',
  'moonlit_frost',
] as const;
export type WeatherId = (typeof WEATHER_IDS)[number];

export const CAVERN_BIOME_IDS = [
  'solid_rock',
  'crystal_grotto',
  'mycelium_hollow',
  'thermal_spring',
  'bat_roost',
  'deepheart_sanctum',
] as const;
export type CavernBiomeId = (typeof CAVERN_BIOME_IDS)[number];

export const WILDLIFE_IDS = [
  'autumn_deer',
  'island_crow',
  'twilight_owl',
  'shore_crab',
  'stream_fish',
  'cavern_bat',
] as const;
export type WildlifeId = (typeof WILDLIFE_IDS)[number];

export const BIOME_IDS = [
  'abyssal_ocean',
  'whispering_pine_woods',
  'pumpkin_patch_hollow',
  'misty_saltmarsh',
  'moonlit_graveyard',
  'cinder_orchard',
  'obsidian_crags',
  'haunted_shoals',
] as const;
export type BiomeId = (typeof BIOME_IDS)[number];

export const PRIMARY_RESOURCE_IDS = [
  'timber',
  'stone',
  'embers',
  'provisions',
  'witchstone',
] as const;
export type PrimaryResourceId = (typeof PRIMARY_RESOURCE_IDS)[number];

export const CROP_IDS = [
  'cinder_pumpkin',
  'wisp_berry',
  'bone_turnip',
  'moonbloom',
  'cinder_apple',
  'salt_lavender',
  'glowcap_mushroom',
  'frostleaf_mint',
] as const;
export type CropId = (typeof CROP_IDS)[number];
export type CropIdV4 = CropId;

export const SPECIALTY_RESOURCE_IDS = ['spectral_dust', 'sea_salt'] as const;
export type SpecialtyResourceId = (typeof SPECIALTY_RESOURCE_IDS)[number];

export const RECIPE_IDS = [
  'pumpkin_cider',
  'ghostberry_jam',
  'warding_incense',
  'hearth_oil',
  'ward_crystal',
  'harvest_feast',
  'frostward_tea',
  'crystal_lens',
] as const;
export type RecipeId = (typeof RECIPE_IDS)[number];
export type RecipeIdV4 = RecipeId;

export const RESOURCE_IDS = [
  ...PRIMARY_RESOURCE_IDS,
  ...CROP_IDS,
  ...SPECIALTY_RESOURCE_IDS,
  ...RECIPE_IDS,
] as const;
export type ResourceId = (typeof RESOURCE_IDS)[number];

export type ResourceWallet = Record<ResourceId, number>;
export type ResourceCost = Partial<Record<ResourceId, number>>;
export type SeedWallet = Record<CropId, number>;

export const BUILDING_CATEGORIES = [
  'homes',
  'workplaces',
  'defense_fog',
  'civic',
  'decor',
] as const;
export type BuildingCategory = (typeof BUILDING_CATEGORIES)[number];

export const BUILDING_IDS = [
  'cabin_hearth',
  'cozy_cottage',
  'autumn_townhouse',
  'pet_nook',
  'lumber_mill',
  'farmstead_shed',
  'masons_yard',
  'tinkers_shed',
  'apothecary_hut',
  'lantern_workshop',
  'hearth_bakery',
  'watchpost',
  'hearth_beacon',
  'lantern_spire',
  'candle_turret',
  'jack_o_cannon',
  'bramble_snare',
  'salt_bell_ward',
  'briar_wall',
  'cobble_path',
  'pumpkin_lamp',
  'autumn_bench',
  'festival_banner',
  'grand_lighthouse',
  'timber_bridge',
  'weathervane_windmill',
  'cavern_lantern',
  'glowcap_bed',
] as const;
export type BuildingId = (typeof BUILDING_IDS)[number];
export type BuildingIdV4 = BuildingId;

export const JOB_IDS = [
  'woodcutter',
  'pumpkin_farmer',
  'stone_mason',
  'tinker_carpenter',
  'apothecary',
  'lanternsmith',
  'night_watch',
  'baker_innkeeper',
] as const;
export type JobId = (typeof JOB_IDS)[number];

export const TRAIT_IDS = [
  'sturdy',
  'outdoorsy',
  'green_thumb',
  'early_bird',
  'steadfast',
  'methodical',
  'inventive',
  'helpful',
  'witchy',
  'curious',
  'bright_eyed',
  'focused',
  'brave',
  'night_owl',
  'warmhearted',
  'chatty',
  'grumpy_sweet',
] as const;
export type TraitId = (typeof TRAIT_IDS)[number];

export const VILLAGER_ARCHETYPE_IDS = [
  'barnaby_oak',
  'pippa_gourd',
  'gideon_cog',
  'maren_wisp',
  'bram_hearth',
  'vesper_thorn',
  'corvus_watch',
  'petra_slate',
  'fiona_tide',
  'toby_wick',
  'hazel_bramble',
  'orion_bell',
] as const;
export type VillagerArchetypeId = (typeof VILLAGER_ARCHETYPE_IDS)[number];

export type VillagerMood = 'radiant' | 'cozy' | 'content' | 'tired' | 'spooked';
export type ScheduleBlock =
  | 'dawn_wake'
  | 'morning_shift'
  | 'midday_social'
  | 'afternoon_shift'
  | 'dusk_ritual'
  | 'night_shelter'
  | 'night_patrol'
  | 'watch_sleep';
export type BondTier = 'acquaintance' | 'work_buddy' | 'good_friend' | 'hearthmate';
export type SpeechTopic =
  | 'cider'
  | 'gourd'
  | 'ghost'
  | 'music'
  | 'bond_up'
  | 'grumble'
  | 'pet'
  | 'work';

export const PET_IDS = [
  'bramble_cat',
  'wisp_pup',
  'poe_raven',
  'pip_toad',
  'ember_fox',
  'pipistrelle_bat',
] as const;
export type PetId = (typeof PET_IDS)[number];

export const ENEMY_IDS = [
  'fog_wisp',
  'cinder_imp',
  'briar_stalker',
  'bog_wraith',
  'saltbone_raider',
  'dread_lantern',
  'hollow_shambler',
  'brine_herald',
] as const;
export type EnemyId = (typeof ENEMY_IDS)[number];

export const SHRINE_IDS = [
  'hollow_hearth_stump',
  'sun_gourd_shrine',
  'forgotten_wishing_well',
  'ancient_runed_waystone',
  'cinder_press_arbor',
  'witchstone_bell_tower',
  'old_ferry_pier',
  'sunken_lighthouse_cape',
  'deepheart_sanctum',
] as const;
export type ShrineId = (typeof SHRINE_IDS)[number];
export type ShrineIdV4 = ShrineId;

export const OBSTACLE_KINDS = [
  'pine_tree',
  'autumn_maple',
  'stone_boulder',
  'bramble_patch',
  'witchstone_vein',
  'driftwood_pile',
  'stalagmite',
  'glowcap_cluster',
] as const;
export type ObstacleKind = (typeof OBSTACLE_KINDS)[number];

export const ONBOARDING_STEP_IDS = [
  'harvest_crop',
  'pet_bramble',
  'place_beacon',
  'build_defense',
  'survive_night',
  'rescue_villager',
  'complete',
] as const;
export type OnboardingStepId = (typeof ONBOARDING_STEP_IDS)[number];

export type ProjectileKind =
  | 'candle'
  | 'cannon'
  | 'lantern'
  | 'spark'
  | 'cabin_ward'
  | 'brine_boulder';

export interface TileCoord {
  readonly tx: number;
  readonly ty: number;
}

export type ActionReason =
  | 'ok'
  | 'out_of_bounds'
  | 'dawn_summary_active'
  | 'not_day'
  | 'not_night'
  | 'in_fog'
  | 'too_far_from_haven'
  | 'invalid_terrain'
  | 'occupied'
  | 'tier_locked'
  | 'insufficient_resources'
  | 'no_seeds'
  | 'already_watered'
  | 'already_full_hp'
  | 'already_full_warmth'
  | 'max_level'
  | 'not_found'
  | 'cooldown'
  | 'already_done_today'
  | 'no_beds'
  | 'no_workplace_slot'
  | 'shrine_locked'
  | 'lighthouse_requirements_unmet'
  | 'cannot_salvage_civic'
  | 'wrong_layer'
  | 'requires_water'
  | 'portal_undiscovered';

export interface CommandResult {
  readonly ok: boolean;
  readonly reason: ActionReason;
  readonly entityId?: EntityId;
}
