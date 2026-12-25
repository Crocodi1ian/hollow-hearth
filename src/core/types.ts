export type EntityId = number; // Monotonic positive integer >= 1 (0 means "none")

export type MapSizePreset = 64 | 80 | 96 | 128;
export type WorldLayer = 0 | 1; // 0 = Surface Island, 1 = Subterranean Caverns
export const WORLD_LAYERS = [0, 1] as const;

export type RenderQualityPreset = 'ultra' | 'high' | 'balanced' | 'battery';
export const RENDER_QUALITY_PRESETS = ['ultra', 'high', 'balanced', 'battery'] as const;

export const PERFORMANCE_MODES = ['auto', 'performance', 'quality'] as const;
export type PerformanceMode = (typeof PERFORMANCE_MODES)[number];

export const COLOR_VISION_MODES = [
  'standard',
  'okabe-ito',
  'deuteranopia',
  'protanopia',
  'tritanopia',
] as const;
export type ColorVisionMode = (typeof COLOR_VISION_MODES)[number];

export const FONT_MODES = ['storybook', 'hyperlegible'] as const;
export type FontMode = (typeof FONT_MODES)[number];

export const DOCK_ALIGNMENTS = ['center', 'left', 'right'] as const;
export type DockAlignment = (typeof DOCK_ALIGNMENTS)[number];

export const FOLD_POSTURES = ['flat', 'book', 'tabletop'] as const;
export type FoldPosture = (typeof FOLD_POSTURES)[number];

export const ACTIVE_INPUT_MODALITIES = ['mouse', 'touch', 'keyboard', 'gamepad'] as const;
export type ActiveInputModality = (typeof ACTIVE_INPUT_MODALITIES)[number];

export const SOUND_CAPTION_CATEGORIES = [
  'weather',
  'wildlife',
  'threat',
  'town',
  'cavern',
  'pet',
] as const;
export type SoundCaptionCategory = (typeof SOUND_CAPTION_CATEGORIES)[number];

export const SOUND_CAPTION_LEVELS = ['off', 'essential', 'all'] as const;
export type SoundCaptionLevel = (typeof SOUND_CAPTION_LEVELS)[number];

export const SOUND_BEARINGS = ['left', 'center', 'right', 'ambient'] as const;
export type SoundBearing = (typeof SOUND_BEARINGS)[number];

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
  'wild_fox',
] as const;
export const WILDLIFE_IDS_V5 = WILDLIFE_IDS;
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

export const WILDLIFE_OFFERING_RESOURCES = [
  'cinder_pumpkin',
  'wisp_berry',
  'cinder_apple',
] as const;
export type WildlifeOfferingResourceId = (typeof WILDLIFE_OFFERING_RESOURCES)[number];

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
  // Rev 5.0 Living-World Sandbox Props (5 -> 33 total structures)
  'hearth_bonfire',
  'wind_chime_post',
  'autumn_birdhouse',
  'wishing_lantern_arch',
  'stone_stepping_ford',
] as const;
export const BUILDING_IDS_V5 = BUILDING_IDS;
export type BuildingId = (typeof BUILDING_IDS)[number];
export type BuildingIdV4 = BuildingId;

export const TERRAFORM_TOOL_IDS = [
  'raise_hill',
  'lower_basin',
  'soften_terrace',
  'sculpt_water',
  'plant_grove',
] as const;
export type TerraformToolId = (typeof TERRAFORM_TOOL_IDS)[number];

export const GROVE_PLANT_KINDS = ['pine_tree', 'autumn_maple', 'wildflower'] as const;
export type GrovePlantKind = (typeof GROVE_PLANT_KINDS)[number];

export const NEED_IDS = [
  'warmth',
  'nourishment',
  'rest',
  'belonging',
  'craft',
  'wonder',
] as const;
export type NeedId = (typeof NEED_IDS)[number];

export const MOODLET_IDS = [
  'toasty_hearthside',
  'watched_deer_waterfall',
  'braved_storm_together',
  'fresh_cider_aroma',
  'bucket_brigade_hero',
  'singing_wind_chimes',
  'skated_frozen_brook',
  'fulfilled_hearts_wish',
  'bonfire_melody',
  'befriended_wild_fox',
  'alluvial_bloom_stroll',
  'warm_cavern_spring',
  'cozy_neighbor_chat',
  'damp_cloak',
  'chilly_draft',
  'spooked_by_mist',
] as const;
export type MoodletId = (typeof MOODLET_IDS)[number];

export const EMERGENT_EVENT_IDS = [
  'bonfire_music_night',
  'storm_hearth_huddle',
  'dawn_mushroom_forage',
  'frozen_river_lantern_walk',
  'firefly_migration',
  'wandering_peddler',
] as const;
export type EmergentEventId = (typeof EMERGENT_EVENT_IDS)[number];

export const UTILITY_ACTION_IDS = [
  'douse_brushfire',
  'retreat_spooked',
  'shelter_from_storm',
  'patrol_watch',
  'attend_town_event',
  'warm_by_hearth',
  'eat_cider_meal',
  'rest_at_home',
  'work_shift',
  'socialize_neighbor',
  'admire_scenic_wonder',
  'stroll_frozen_river',
  'befriend_wildlife',
  'tinker_personal_project',
] as const;
export type UtilityActionId = (typeof UTILITY_ACTION_IDS)[number];

export const RUMOR_KINDS = [
  'undiscovered_portal',
  'glowcap_hollow',
  'scenic_waterfall',
  'fox_den',
  'ash_bloom',
  'shrine_whisper',
] as const;
export type RumorKind = (typeof RUMOR_KINDS)[number];

export const SANDBOX_WEATHER_INTENSITIES = ['calm', 'natural', 'dramatic'] as const;
export type SandboxWeatherIntensity = (typeof SANDBOX_WEATHER_INTENSITIES)[number];

export const SANDBOX_WILDLIFE_ABUNDANCES = ['quiet', 'lively', 'abundant'] as const;
export type SandboxWildlifeAbundance = (typeof SANDBOX_WILDLIFE_ABUNDANCES)[number];

export const SANDBOX_FRONTIER_MODES = ['cozy_peaceful', 'mist_frontier'] as const;
export type SandboxFrontierMode = (typeof SANDBOX_FRONTIER_MODES)[number];

export const SANDBOX_TIME_FLOWS = ['frozen_day', 'relaxed', 'standard', 'brisk'] as const;
export type SandboxTimeFlow = (typeof SANDBOX_TIME_FLOWS)[number];

export interface SandboxRules {
  creativeFreeBuild: boolean;
  weatherIntensity: SandboxWeatherIntensity;
  wildlifeAbundance: SandboxWildlifeAbundance;
  wildfireSparks: boolean;
  cozyFireSafeHomes: boolean;
  frontierMode: SandboxFrontierMode;
  timeFlow: SandboxTimeFlow;
}

export const DEFAULT_SANDBOX_RULES: Readonly<SandboxRules> = Object.freeze({
  creativeFreeBuild: false,
  weatherIntensity: 'natural',
  wildlifeAbundance: 'lively',
  wildfireSparks: true,
  cozyFireSafeHomes: true,
  frontierMode: 'mist_frontier',
  timeFlow: 'standard',
});

// Modular Chemistry & Social Trait Bitflags indexed on SpatialHashGrid
export const TRAIT_NONE = 0;
export const TRAIT_FLAMMABLE = 1 << 0;
export const TRAIT_WARMTH = 1 << 1;
export const TRAIT_WATER_SOURCE = 1 << 2;
export const TRAIT_AROMA_SOURCE = 1 << 3;
export const TRAIT_LIGHT_SOURCE = 1 << 4;
export const TRAIT_SCENIC = 1 << 5;
export const TRAIT_SHELTER = 1 << 6;
export const TRAIT_WIND_CHIME = 1 << 7;
export const TRAIT_BIRD_HABITAT = 1 << 8;
export const TRAIT_FOOD_OFFERING = 1 << 9;

export const TraitMask = Object.freeze({
  NONE: TRAIT_NONE,
  FLAMMABLE: TRAIT_FLAMMABLE,
  WARMTH: TRAIT_WARMTH,
  WATER_SOURCE: TRAIT_WATER_SOURCE,
  AROMA_SOURCE: TRAIT_AROMA_SOURCE,
  LIGHT_SOURCE: TRAIT_LIGHT_SOURCE,
  SCENIC: TRAIT_SCENIC,
  SHELTER: TRAIT_SHELTER,
  WIND_CHIME: TRAIT_WIND_CHIME,
  BIRD_HABITAT: TRAIT_BIRD_HABITAT,
  FOOD_OFFERING: TRAIT_FOOD_OFFERING,
});
export type TraitMask = number;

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
  | 'too_steep'
  | 'protected_landmark'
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
  | 'portal_undiscovered'
  | 'no_fire_here'
  | 'peddler_absent'
  | 'no_rumor_available'
  | 'invalid_offer';

export interface CommandResult {
  readonly ok: boolean;
  readonly reason: ActionReason;
  readonly entityId?: EntityId;
}
