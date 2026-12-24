# Hollow Hearth Rev 3.0 — Master Architecture & Game Design Specification

**Date:** 2026-12-25  
**Author:** Principal Game Architect (`architect`)  
**Status:** Authoritative Engineering & Design Contract (Rev 3.0 Ground-Up Overhaul)  
**Supersedes:** Rev 2.0 (`19×15` valley monolith)  
**Inputs Synthesized:**
- `docs/superpowers/specs/2026-12-25-rev3-codebase-audit.md`
- `docs/superpowers/specs/2026-12-25-rev3-design-research.md`
- `docs/superpowers/specs/2026-12-25-rev3-tech-research.md`
- Rev 2.0 baseline contracts (`src/game/storage.ts`, `src/game/types.ts`, `src/render/palette.ts`, `src/audio/soundEngine.ts`, `src/ui/styles.css`, `vite.config.ts`)

---

## 0. Executive Mandate & Non-Negotiable Invariants

Hollow Hearth Rev 3.0 transforms the fixed `19×15` Rev 2.0 clearing into a **procedural, open-island Halloween cozy life-sim, fog-reclamation adventure, and living township builder** (`80×80` default; `64×64` Cozy Cove and `96×96` Grand Isle selectable with custom seed input), while preserving **zero external runtime dependencies**, Vite `base: './'` static PWA compatibility, lossless **`v1 → v2 → v3`** save migration, procedural spatial Web Audio, and 5-profile Multi-OLED responsive scaling.

### Hard Engineering Invariants (CI-Enforced)
1. **Strict Headless Core:** `src/core/`, `src/content/`, `src/world/`, `src/sim/`, and `src/persistence/` MUST NEVER reference `window`, `document`, `HTMLCanvasElement`, `OffscreenCanvas`, `localStorage`, `indexedDB`, `navigator`, `Math.random`, or import from `src/render/`, `src/audio/`, `src/ui/`, or `src/app/`.
2. **Unidirectional Dependency DAG:**
   `core` ← `content` ← `world` ← `sim` ← `persistence` | `platform` ← `render` / `audio` / `ui` ← `app`. No reverse or circular imports.
3. **Zero-Runtime-Dep Build:** `package.json` keeps `0` runtime dependencies (`typescript`, `vite`, `vitest` remain `devDependencies` only). Compatible with Node 22+ CI and `vite.config.ts` (`base: './'`, `target: 'es2022'`, `allowedHosts: true`).
4. **Fixed-Timestep Determinism:** Simulation steps exclusively at `FIXED_DT = 1 / 60` s (`60 Hz`), using domain-isolated `sfc32` PRNG substreams. Replaying identical `(seed, config, commands)` yields bitwise-identical `computeStateChecksum()` across `60Hz`, `120Hz`, and headless Node runs.
5. **Command-In / Event-Out Mutation Discipline:** Presentation layers (`ui/`, `render/`, `audio/`) NEVER mutate `SimState`. Every mutation enters via `SimulationEngine.dispatch(cmd: GameCommand)` and emits strongly typed `SimEvent` records (zero localized UI strings parsed by Audio or Render!).
6. **Zero-Death / Zero-Softlock Cozy Contract:** Villagers never die (they retreat `spooked` indoors). Destroyed structures convert into `BatteredRuin` (preserving `defId` & `level`) automatically repaired by Tinkers at Dawn/Dusk. Building walls NEVER blocks pathfinding or rejects placement due to finite wall-breach flow-field costs.
7. **Large-Map Performance Ceiling:** Zero full-map terrain canvases, zero per-frame Dijkstra calls in build mode, zero per-frame full-grid minimap `fillRect` loops, zero per-frame spatial-hash heap allocations.

---

## 1. Strict Layered Directory Architecture (`src/`)

Every file below has a single owner and strict layer boundary:

```text
src/
├── core/                           # Layer 0: Pure headless math, PRNG, ECS-lite primitives, schemas (0 DOM/Math.random)
│   ├── types.ts                    # Canonical IDs, enums, EntityId, ResourceWallet, Result, ActionReason
│   ├── prng.ts                     # cyrb128, sfc32 SeededRng, domain streams, fnv1a32 hash
│   ├── events.ts                   # SimEventMap, SimEvent, SimulationEventBus (sync + per-frame drain)
│   ├── commands.ts                 # GameCommand discriminated union, CommandQueue, CommandResult
│   ├── clock.ts                    # FIXED_DT=1/60, FixedTimestepDriver, 24h circadian clock helpers
│   ├── spatialHash.ts              # Zero-alloc Int32Array intrusive linked-list SpatialHashGrid + agent flags
│   └── schema.ts                   # Zero-dep declarative runtime validator, deepFreeze, JSON-path patcher
│
├── content/                        # Layer 1: Immutable data-driven registries & mod-patch loader (0 DOM)
│   ├── registry.ts                 # BaseDef, ContentTable<T>, ContentPatch, ModManifest, cross-ref checker
│   ├── biomes.ts                   # 8 BiomeDefs (abyssal_ocean + 7 Halloween island biomes)
│   ├── resources.ts                # 19 ResourceDefs (5 HUD materials, 6 crops, 2 specialty, 6 crafted)
│   ├── crops.ts                    # 6 CropDefs (growth, yields, biome bonuses, seed prices)
│   ├── recipes.ts                  # 6 RecipeDefs (Bakery, Apothecary, Lantern Workshop, Tavern)
│   ├── buildings.ts                # 24 BuildingDefs + 4 CabinTierDefs (Homes, Workplaces, Defense/Fog, Decor, Civic)
│   ├── jobs.ts                     # 8 JobDefs (Woodcutter, Farmer, Mason, Tinker, Apothecary, Lanternsmith, Watch, Baker)
│   ├── villagers.ts                # 17 TraitDefs, 12 Signature VillagerTemplates, Procedural Pool, Cozy Favor templates
│   ├── pets.ts                     # 6 PetDefs (Bramble + 5 unlockable island companions)
│   ├── enemies.ts                  # 8 EnemyDefs (Fog Wisp..Brine Herald) + WaveScalingRules
│   ├── shrines.ts                  # 8 Shrine/LandmarkDefs (6 Biome Shrines + Old Ferry Pier + Lighthouse Cape)
│   ├── progression.ts              # 6 ReclamationTiers, 6 MoonModifiers, 3 Difficulties, 6 OnboardingSteps, 6 Obstacles
│   └── index.ts                    # createContentRegistries(mods?) & frozen DEFAULT_CONTENT singleton
│
├── world/                          # Layer 2: Procedural island, SoA grids, Dual-Grid, Fog Field, Pathing (0 DOM)
│   ├── types.ts                    # TerrainId, BiomeIndex, WorldConfig, WorldGrid (SoA), IWorldState, WorldFactoryFn
│   ├── noise.ts                    # Pure TS 2D OpenSimplex2S, FBM, Domain Warping
│   ├── biomes.ts                   # 3-axis Whittaker classifier (Elevation x Moisture x Spookiness) + ring quotas
│   ├── islandGen.ts                # Deterministic 6-pass island generator (64/80/96), moat, BFS bridge, Poisson-disc
│   ├── autotile.ts                 # 16-tile Dual-Grid shoreline/terrain mask + 4-bit cardinal path/wall mask
│   ├── fogField.ts                 # Layer A Miasma erosion + Ward field + Layer B 4Hz Sea-Fog diffusion + Daisy-chain check
│   ├── flowField.ts                # Dial's O(V+E) bucketed multi-goal Dijkstra FlowField w/ finite wall-breach costs
│   ├── pathfinding.ts              # TimeSlicedAStar (<=250 nodes/tick, epoch-stamped, 256-LRU) + ReservationManager
│   └── worldState.ts               # Concrete WorldState implementing IWorldState (grid + fog + flow + A* + reservations)
│
├── sim/                            # Layer 3: Headless deterministic game simulation (0 DOM/Canvas)
│   ├── state.ts                    # SimState, entity shapes, SimSystemBundle, WorldSnapshot, UiViewModel, createInitialSimState, computeStateChecksum
│   ├── engine.ts                   # SimulationEngine (command dispatcher, staggered 60/15/6/4/1Hz tick pipeline, snapshots)
│   └── systems/
│       ├── timeSystem.ts           # 24h clock, Day/Dusk/Night/Dawn transitions, Moon calendar, Morning Roll-Up
│       ├── fogSystem.ts            # Ward emitter aggregation, Overbright, Miasma reclamation, 4Hz Sea-Fog step
│       ├── farmingSystem.ts        # 0-energy till/plant/water/harvest, biome loam bonus, 2x watered bonus
│       ├── buildingSystem.ts       # Placement, construction, Tinker build speed & Dawn/Dusk auto-repair, upgrades, salvage
│       ├── economySystem.ts        # Wallet ledger, crafting, Hearth warmth/stoke, Town Coziness (0-5★), job shifts
│       ├── villagerSystem.ts       # Rescues, Ferry arrivals, job/home assignment, autonomous work tasks, A* movement
│       ├── scheduleSystem.ts       # 6-block circadian wheel, Night Watch shift, Warmth/Rest/Social needs, Lantern Nights
│       ├── relationshipSystem.ts   # 5-Heart Player bonds, Villager<->Villager bonds, Speech icons, Cozy Favors, Perks
│       ├── petSystem.ts            # Roaming, petting, treats, Pet Nook auto-care, 1★-5★ perks, fog alerts
│       ├── combatSystem.ts         # SpatialHash tower targeting, Night Watch manning, projectiles, Salt-Bell, Hearth Sparks
│       ├── waveSystem.ts           # Daytime coastal Wave Forecast, dynamic Sea-Fog wave generator & spawner
│       ├── onboardingSystem.ts     # Action-first resilient onboarding FSM, out-of-order flags, 1-click Skip, Quick Hamlet
│       └── progressionSystem.ts    # Reclamation Tiers 0-5, Shrine cleansing, Ferry Pier, Grand Lighthouse climax
│
├── persistence/                    # Layer 4A: Compressed Seed+Delta Saves & Lossless v1->v2->v3 Migrations (0 DOM)
│   ├── schema.ts                   # SAVE_VERSION=3, v1/v2/v3 validators, SavePayloadV3, RleMask, TileDeltaRecord
│   ├── codec.ts                    # Seed+Delta serializer/hydrator, CRC32, deflate-raw CompressionStream, HH3./HH3U. codes
│   ├── migrations.ts               # Lossless v1->v2 (verbatim fidelity) + v2->v3 (homestead carryover + backup)
│   └── saveManager.ts              # SaveManager over IStorageAdapter (active+backup ring, legacy auto-migration, prefs)
│
├── platform/                       # Layer 4B: Host OS/Browser Abstraction Layer
│   ├── types.ts                    # IPlatformAdapter, IStorageAdapter, IHapticsAdapter, ViewportProfile, UserPrefs, InputAction
│   ├── viewport.ts                 # 5-profile Multi-OLED layout classifier, UI scale, HUD safe-width, canvas pixel budget
│   ├── webAdapter.ts               # IndexedDB primary + localStorage fallback, clipboard, vibration, WakeLock, pref migration
│   └── inputManager.ts             # Unified PointerEvents (mouse/touch/pen/pinch), Trackpad, Keyboard, Gamepad API polling
│
├── render/                         # Layer 5A: Chunked Canvas2D Presentation (Read-only WorldSnapshot + alpha)
│   ├── palette.ts                  # OLED Storybook & 7-biome reclaimed/fog palettes, TimeMood (0 sim system imports!)
│   ├── camera.ts                   # Dynamic-island Camera2D (64/80/96 bounds, damped focus, fling, entity follow)
│   ├── chunkCache.ts               # 16x16 dirty-flagged offscreen chunk cache (LRU 24/36, <=2 rebuilds/frame)
│   ├── spriteAtlas.ts              # Modular procedural Canvas2D art for biomes, 24 buildings, 8 shrines, villagers, 6 pets, 8 enemies
│   ├── worldRenderer.ts            # Chunk blitter, animated ocean/shore waves, crops, build ghosts & Safe Haven rings
│   ├── entityRenderer.ts           # Allocation-free Y-sorted interpolated entity & speech-bubble renderer
│   ├── fogRenderer.ts              # 2px/tile world fog buffer + bilinear upscale + seamless scrolling wisp pattern + shrine glow
│   ├── lightingRenderer.ts         # 0.25x night lightmap + 4 pre-baked radial glow sprites + additive blooms + Lighthouse beam
│   ├── particleRenderer.ts         # 1024-slot Float32Array viewport-culled particle/arc/text ring buffer
│   ├── minimapRenderer.ts          # Cached ImageData island minimap + 4 overlay modes (fog/biomes/town/waves)
│   └── renderer.ts                 # Master 6-pass GameRenderer (alpha:false, <=4096 / <=8.5M px cap, SimEvent VFX consumer)
│
├── audio/                          # Layer 5B: Procedural Spatial Web Audio
│   └── soundEngine.ts              # Event-bus driven synth (Kalimba Day, 3/4 Waltz Night, Dawn, Ocean Surf, Sea-Fog, 6 Pets, fixed 2x/Try)
│
├── ui/                             # Layer 5C: Modular Reactive DOM HUD & Multi-OLED Styles
│   ├── store.ts                    # Reactive UiStore (local UI state + dirty-revision UiViewModel subscriptions)
│   ├── hudShell.ts                 # Fullscreen shell, canvas stage, responsive classes, Gamepad spatial focus nav
│   ├── topBar.ts                   # Phase/Clock/Hearth, 5 primary resources + Pantry, Coziness ★, Reclaimed %, Utility icons
│   ├── dockBar.ts                  # Tend/Build/Town/Cabin switcher, 6-crop Seeds, 5-tab Categorized Build Palette, Night strip
│   ├── sideDrawer.ts               # Non-blocking Right Drawer (Desktop/TV) / Bottom Sheet (Mobile) container
│   ├── townPanel.ts                # Town Roster & 1-Click Job Matrix, Character Card (24h Ring/Needs/Bonds), Constellation Web
│   ├── petPanel.ts                 # Adoptable Companions (Bramble + 5 pets, 1★-5★ perks, Pet/Treat/Follow, Pet Nook status)
│   ├── cabinPanel.ts               # Cabin T1-T4, Stoke/Repair, Apothecary/Bakery Recipes, Shrine Checklist & Lighthouse Endgame
│   ├── inspectorPanel.ts           # Contextual Building/Ruin/Shrine/Crop inspector (Upgrade, Repair, Target, 2-tap Salvage)
│   ├── fieldGuidePanel.ts          # Data-driven Almanac generated directly from ContentRegistries
│   ├── settingsPanel.ts            # Difficulty, Peaceful toggle, Audio, Quality, UI Scale, Trackpad, Reduced Motion, HH3 Save Codes
│   ├── titleOverlay.ts             # Hero art Title Screen + Continue + New Island Setup (64/80/96, Seed, Difficulty, Quick Hamlet)
│   ├── toastsAndChips.ts           # Toasts, Hover Tooltips, World Cursor Chip, Dawn Roll-Up (450ms grace)
│   ├── onboardingGuide.ts          # Action-first guided Day-1 Quest Pill + 1-click Skip
│   └── styles/                     # Split modular CSS (imported via styles/index.css)
│       ├── index.css               # Strict cascade import manifest
│       ├── tokens.css              # OLED palette tokens, --ui-scale, --safe-*, --hud-inset-x, 4K TV override
│       ├── layout.css              # Fullscreen shell, canvas stage, HUD overlay pointer passthrough
│       ├── hud.css                 # Top bar, resource bar, minimap, bottom dock, tooltips, chips, toasts
│       ├── drawers.css             # Side drawer, Town Roster, Character Card, Schedule Ring, Pets, Cabin, Inspector, Guide, Settings
│       ├── overlays.css            # Title screen, New Island modal, Dawn Roll-Up, Photo Mode, Gamepad focus rings, keyframes
│       └── responsive.css          # 5-device Multi-OLED breakpoints (Desktop, 32:9, 4K TV, Hybrid Touch, Portrait, Compact Landscape)
│
└── app/                            # Layer 6: Thin Composition Root (ONLY layer wiring all concrete modules)
    ├── bootstrap.ts                # Boots registries, platform, SaveManager, engine, renderer, audio, input, UI, SW, debug hook
    ├── gameController.ts           # FixedTimestepDriver RAF loop, InputManager->Commands, EventBus fanout, autosave
    └── main.ts                     # Minimal DOM entry point referenced by index.html
```

---

## 2. Canonical Shared TypeScript Contracts & Exact IDs

Parallel workers MUST treat every type, ID, and signature in Sections 2–6 as an immutable contract.

### 2.1 Core Types & Exact Registry IDs (`src/core/types.ts`)

```typescript
export type EntityId = number; // Monotonic positive integer >= 1 (0 means "none")

export type MapSizePreset = 64 | 80 | 96; // Engine supports multiples of 16 up to 128; UI exposes 64/80/96 (default 80)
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

// 8 Biomes (Outer Ocean + 7 Halloween Island Biomes)
export type BiomeId =
  | 'abyssal_ocean'
  | 'whispering_pine_woods'
  | 'pumpkin_patch_hollow'
  | 'misty_saltmarsh'
  | 'moonlit_graveyard'
  | 'cinder_orchard'
  | 'obsidian_crags'
  | 'haunted_shoals';

// 19 Unified Resources (5 Primary HUD Materials + 6 Crops + 2 Specialty + 6 Crafted)
export type PrimaryResourceId = 'timber' | 'stone' | 'embers' | 'provisions' | 'witchstone';
export type CropId =
  | 'cinder_pumpkin'
  | 'wisp_berry'
  | 'bone_turnip'
  | 'moonbloom'
  | 'cinder_apple'
  | 'salt_lavender';
export type SpecialtyResourceId = 'spectral_dust' | 'sea_salt';
export type RecipeId =
  | 'pumpkin_cider'
  | 'ghostberry_jam'
  | 'warding_incense'
  | 'hearth_oil'
  | 'ward_crystal'
  | 'harvest_feast';

export type ResourceId = PrimaryResourceId | CropId | SpecialtyResourceId | RecipeId;
export type ResourceWallet = Record<ResourceId, number>;
export type ResourceCost = Partial<Record<ResourceId, number>>;
export type SeedWallet = Record<CropId, number>;

// 24 Structures across 5 Build Categories
export type BuildingCategory = 'homes' | 'workplaces' | 'defense_fog' | 'civic' | 'decor';
export type BuildingId =
  | 'cabin_hearth'
  | 'cozy_cottage'
  | 'autumn_townhouse'
  | 'pet_nook'
  | 'lumber_mill'
  | 'farmstead_shed'
  | 'masons_yard'
  | 'tinkers_shed'
  | 'apothecary_hut'
  | 'lantern_workshop'
  | 'hearth_bakery'
  | 'watchpost'
  | 'hearth_beacon'
  | 'lantern_spire'
  | 'candle_turret'
  | 'jack_o_cannon'
  | 'bramble_snare'
  | 'salt_bell_ward'
  | 'briar_wall'
  | 'cobble_path'
  | 'pumpkin_lamp'
  | 'autumn_bench'
  | 'festival_banner'
  | 'grand_lighthouse';

// 8 Halloween Town Jobs
export type JobId =
  | 'woodcutter'
  | 'pumpkin_farmer'
  | 'stone_mason'
  | 'tinker_carpenter'
  | 'apothecary'
  | 'lanternsmith'
  | 'night_watch'
  | 'baker_innkeeper';

// 17 Personality Traits
export type TraitId =
  | 'sturdy'
  | 'outdoorsy'
  | 'green_thumb'
  | 'early_bird'
  | 'steadfast'
  | 'methodical'
  | 'inventive'
  | 'helpful'
  | 'witchy'
  | 'curious'
  | 'bright_eyed'
  | 'focused'
  | 'brave'
  | 'night_owl'
  | 'warmhearted'
  | 'chatty'
  | 'grumpy_sweet';

// 12 Curated Signature Villager Archetypes (+ procedural visitors use id 'proc_<n>')
export type VillagerArchetypeId =
  | 'barnaby_oak'
  | 'pippa_gourd'
  | 'gideon_cog'
  | 'maren_wisp'
  | 'bram_hearth'
  | 'vesper_thorn'
  | 'corvus_watch'
  | 'petra_slate'
  | 'fiona_tide'
  | 'toby_wick'
  | 'hazel_bramble'
  | 'orion_bell';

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
export type SpeechTopic = 'cider' | 'gourd' | 'ghost' | 'music' | 'bond_up' | 'grumble' | 'pet' | 'work';

// 6 Adoptable Island Pets
export type PetId =
  | 'bramble_cat'
  | 'wisp_pup'
  | 'poe_raven'
  | 'pip_toad'
  | 'ember_fox'
  | 'pipistrelle_bat';

// 8 Nighttime Sea-Fog Enemies (all 6 Brief #8 names + 2 late-game/boss archetypes)
export type EnemyId =
  | 'fog_wisp'
  | 'cinder_imp'
  | 'briar_stalker'
  | 'bog_wraith'
  | 'saltbone_raider'
  | 'dread_lantern'
  | 'hollow_shambler'
  | 'brine_herald';

// 8 Island Landmarks (6 Cleansable Biome Shrines + 2 Haunted Shoals Coastal Hubs)
export type ShrineId =
  | 'hollow_hearth_stump'
  | 'sun_gourd_shrine'
  | 'forgotten_wishing_well'
  | 'ancient_runed_waystone'
  | 'cinder_press_arbor'
  | 'witchstone_bell_tower'
  | 'old_ferry_pier'
  | 'sunken_lighthouse_cape';

export type ObstacleKind =
  | 'pine_tree'
  | 'autumn_maple'
  | 'stone_boulder'
  | 'bramble_patch'
  | 'witchstone_vein'
  | 'driftwood_pile';

export type OnboardingStepId =
  | 'harvest_crop'
  | 'pet_bramble'
  | 'place_beacon'
  | 'build_defense'
  | 'survive_night'
  | 'rescue_villager'
  | 'complete';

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
  | 'cannot_salvage_civic';

export interface CommandResult {
  readonly ok: boolean;
  readonly reason: ActionReason;
  readonly entityId?: EntityId;
}
```

### 2.2 Discriminated `GameCommand` Union (`src/core/commands.ts`)

Every user or bot action enters the simulation ONLY through `SimulationEngine.dispatch(cmd)`:

```typescript
export type GameCommand =
  // World & Farming
  | { readonly type: 'TEND_TILE'; readonly tx: number; readonly ty: number; readonly seedId?: CropId }
  | { readonly type: 'SELECT_SEED'; readonly cropId: CropId }
  | { readonly type: 'CLEAR_OBSTACLE'; readonly tx: number; readonly ty: number }
  | { readonly type: 'BUY_SEED'; readonly cropId: CropId; readonly count?: number }
  // Buildings, Fog & Defenses
  | { readonly type: 'PLACE_BUILDING'; readonly defId: BuildingId; readonly tx: number; readonly ty: number }
  | { readonly type: 'UPGRADE_BUILDING'; readonly entityId: EntityId }
  | { readonly type: 'REPAIR_BUILDING'; readonly entityId: EntityId }
  | { readonly type: 'SALVAGE_BUILDING'; readonly entityId: EntityId }
  | { readonly type: 'SET_TOWER_TARGETING'; readonly entityId: EntityId; readonly targeting: TowerTargeting }
  // Cabin, Economy & Crafting
  | { readonly type: 'STOKE_HEARTH' }
  | { readonly type: 'UPGRADE_CABIN' }
  | { readonly type: 'CRAFT_RECIPE'; readonly recipeId: RecipeId }
  | { readonly type: 'USE_ITEM'; readonly recipeId: RecipeId; readonly targetVillagerId?: EntityId }
  // Shrines & Progression
  | { readonly type: 'CLEANSE_SHRINE'; readonly shrineId: ShrineId }
  | { readonly type: 'USE_SHRINE_BLESSING'; readonly shrineId: ShrineId }
  | { readonly type: 'LIGHT_GRAND_LIGHTHOUSE' }
  // Township: Villagers, Jobs, Schedules & Relationships
  | { readonly type: 'WELCOME_VISITOR'; readonly visitorId: EntityId }
  | { readonly type: 'ASSIGN_VILLAGER_JOB'; readonly villagerId: EntityId; readonly jobId: JobId | null; readonly workplaceId?: EntityId }
  | { readonly type: 'ASSIGN_VILLAGER_HOME'; readonly villagerId: EntityId; readonly homeId: EntityId | null }
  | { readonly type: 'CHAT_VILLAGER'; readonly villagerId: EntityId }
  | { readonly type: 'GIFT_VILLAGER'; readonly villagerId: EntityId; readonly resourceId: ResourceId }
  | { readonly type: 'COMPLETE_FAVOR'; readonly villagerId: EntityId }
  // Pets
  | { readonly type: 'PET_COMPANION'; readonly petId: PetId }
  | { readonly type: 'TREAT_COMPANION'; readonly petId: PetId; readonly resourceId: ResourceId }
  | { readonly type: 'ADOPT_PET'; readonly petId: PetId }
  // Combat, Time & Modes
  | { readonly type: 'CAST_HEARTH_SPARK'; readonly wx: number; readonly wy: number }
  | { readonly type: 'COLLECT_DROPS'; readonly wx: number; readonly wy: number; readonly radius?: number }
  | { readonly type: 'RING_DUSK_BELL' }
  | { readonly type: 'DISMISS_DAWN_SUMMARY' }
  | { readonly type: 'SET_TIME_CONTROL'; readonly paused?: boolean; readonly speed?: SimSpeed }
  | { readonly type: 'SET_DIFFICULTY'; readonly difficulty: DifficultyPreset }
  | { readonly type: 'SET_PEACEFUL_MODE'; readonly enabled: boolean }
  | { readonly type: 'TRIGGER_COASTAL_RAID'; readonly modifier?: MoonModifier }
  // Onboarding
  | { readonly type: 'SKIP_ONBOARDING' }
  | { readonly type: 'RESTART_ONBOARDING' };
```

### 2.3 Typed `SimEventMap` (`src/core/events.ts`)

Zero UI copy inside `SimEvent`s — Audio, Renderer, and UI react purely to typed fields (permanently eliminating Rev 2.0's `'2x'` and `'Try'` string-parsing bugs!):

```typescript
export type SimEventMap = {
  'tile:changed': { tx: number; ty: number; chunkIdx: number; reason: 'till' | 'water' | 'path' | 'obstacle' | 'building' };
  'obstacle:hit': { tx: number; ty: number; kind: ObstacleKind; cleared: boolean; drops?: ResourceCost };
  'crop:planted': { tx: number; ty: number; cropId: CropId };
  'crop:watered': { tx: number; ty: number; byPet?: PetId; byVillager?: EntityId };
  'crop:harvested': { tx: number; ty: number; cropId: CropId; doubled: boolean; embers: number; provisions: number };
  'building:placed': { entityId: EntityId; defId: BuildingId; tx: number; ty: number };
  'building:upgraded': { entityId: EntityId; defId: BuildingId; newLevel: number; tx: number; ty: number };
  'building:damaged': { entityId: EntityId; defId: BuildingId; tx: number; ty: number; hp: number; maxHp: number; ruined: boolean };
  'building:repaired': { entityId: EntityId; defId: BuildingId; tx: number; ty: number; byTinker: boolean };
  'building:salvaged': { entityId: EntityId; defId: BuildingId; tx: number; ty: number };
  'cabin:stoked': { tx: number; ty: number; warmth: number; warmthTier: WarmthTier };
  'cabin:upgraded': { newLevel: number; tx: number; ty: number };
  'recipe:crafted': { recipeId: RecipeId; count: number; wx: number; wy: number };
  'fog:reclaimed': { newlyClearedTiles: number; reclaimedPct: number; originX: number; originY: number };
  'shrine:discovered': { shrineId: ShrineId; tx: number; ty: number };
  'shrine:cleansed': { shrineId: ShrineId; tx: number; ty: number; rescuedVillagerId?: EntityId; unlockedPetId?: PetId };
  'shrine:blessing': { shrineId: ShrineId; tx: number; ty: number };
  'lighthouse:lit': { tx: number; ty: number };
  'tier:advanced': { newTier: number; titleKey: string };
  'villager:joined': { villagerId: EntityId; archetypeId: string; name: string; source: 'shrine' | 'ferry' | 'starter'; wx: number; wy: number };
  'villager:visitorArrived': { visitorId: EntityId; name: string; preferredJob: JobId; wx: number; wy: number };
  'villager:assigned': { villagerId: EntityId; jobId: JobId | null; homeId: EntityId | null };
  'villager:chatted': { villagerId: EntityId; wx: number; wy: number; hearts: number; heartUp: boolean };
  'villager:gifted': { villagerId: EntityId; resourceId: ResourceId; favorite: boolean; wx: number; wy: number; hearts: number; heartUp: boolean };
  'villager:socialized': { aId: EntityId; bId: EntityId; topic: SpeechTopic; bondDelta: number; newTier?: BondTier; wx: number; wy: number };
  'villager:spooked': { villagerId: EntityId; wx: number; wy: number };
  'villager:favorCompleted': { villagerId: EntityId; rewardEmbers: number; wx: number; wy: number };
  'festival:lanternNight': { day: number; attendees: number };
  'pet:adopted': { petId: PetId; wx: number; wy: number };
  'pet:petted': { petId: PetId; firstToday: boolean; stars: number; wx: number; wy: number };
  'pet:alert': { petId: PetId; wx: number; wy: number; threatX: number; threatY: number };
  'combat:towerFired': { buildingId: EntityId; defId: BuildingId; wx: number; wy: number; targetX: number; targetY: number };
  'combat:projectileImpact': { kind: ProjectileKind; wx: number; wy: number; splashRadius: number };
  'combat:saltBellPulse': { wx: number; wy: number; radius: number };
  'combat:snarePulse': { wx: number; wy: number };
  'combat:sparkCast': { wx: number; wy: number; targetX: number; targetY: number };
  'combat:enemyHit': { enemyId: EntityId; enemyDefId: EnemyId; wx: number; wy: number; damage: number; crit: boolean };
  'combat:enemyDied': { enemyId: EntityId; enemyDefId: EnemyId; wx: number; wy: number; isBoss: boolean; embers: number };
  'combat:bossSpawned': { enemyId: EntityId; enemyDefId: EnemyId; wx: number; wy: number };
  'drop:collected': { wx: number; wy: number; embers: number; timber: number; stone: number; witchstone: number };
  'phase:changed': { phase: Phase; day: number; moonModifier: MoonModifier };
  'wave:forecastReady': { nightNumber: number; moonModifier: MoonModifier; sectorCount: number; avgThreatX: number };
  'dawn:resolved': { nightNumber: number; survived: boolean; repairedCount: number; cropsMatured: number; bossDefeated: boolean };
  'onboarding:advanced': { step: OnboardingStepId };
  'notice:feedback': { code: ActionReason | 'lantern_night' | 'ferry_arrived' | 'legacy_migrated' | 'lighthouse_victory'; severity: 'info' | 'good' | 'warn'; param?: string };
};

export type SimEventType = keyof SimEventMap;
export type SimEvent<K extends SimEventType = SimEventType> = {
  readonly seq: number;
  readonly type: K;
  readonly payload: SimEventMap[K];
};
```

### 2.4 Spatial Grid & TypedArray Layout (`src/world/types.ts`)

```typescript
export const CHUNK_SIZE = 16 as const;
export const DIRTY_TERRAIN = 1 as const;
export const DIRTY_FOG = 2 as const;
export const DIRTY_NAV = 4 as const;

export const TILE_FLAG_PATH = 1 << 0;
export const TILE_FLAG_TILLED = 1 << 1;
export const TILE_FLAG_WATERED = 1 << 2;
export const TILE_FLAG_WATERED_BONUS = 1 << 3;
export const TILE_FLAG_RECLAIMED_EVER = 1 << 4;
export const TILE_FLAG_FERTILE_LOAM = 1 << 5;
export const TILE_FLAG_PATH_TIER2 = 1 << 6;
export const TILE_FLAG_PIER = 1 << 7;

export const enum TerrainId {
  DEEP_OCEAN = 0,
  SHALLOW_WATER = 1,
  SHOALS_BEACH = 2,
  MARSH_BOG = 3,
  PINE_MOSS = 4,
  PUMPKIN_LOAM = 5,
  GRAVEYARD_TURF = 6,
  ORCHARD_FLOOR = 7,
  BASALT_CRAG = 8,
  CLIFF_ROCK = 9,
}

export const BIOME_INDEX_TO_ID: readonly BiomeId[] = [
  'abyssal_ocean',
  'whispering_pine_woods',
  'pumpkin_patch_hollow',
  'misty_saltmarsh',
  'moonlit_graveyard',
  'cinder_orchard',
  'obsidian_crags',
  'haunted_shoals',
] as const;

export interface WorldConfig {
  readonly seed: string;
  readonly width: number;          // 64, 80 (default), 96 (multiples of 16)
  readonly height: number;
  readonly generatorVersion: 3;
}

export interface WorldGrid {
  readonly width: number;
  readonly height: number;
  readonly chunkSize: 16;
  readonly chunksX: number;
  readonly chunksY: number;

  // Per-tile SoA fields (length = width * height, idx = ty * width + tx)
  readonly elevation: Float32Array;     // [0..1]
  readonly moisture: Float32Array;      // [0..1]
  readonly spookiness: Float32Array;    // [0..1]
  readonly coastalDist: Uint8Array;     // BFS distance in tiles from ocean (0 on water, 1+ inland)
  readonly biomeIndex: Uint8Array;      // 0..7 indexing BIOME_INDEX_TO_ID
  readonly terrainId: Uint8Array;       // TerrainId enum 0..9
  readonly tileFlags: Uint8Array;       // TILE_FLAG_* bitfield
  readonly decorVariant: Uint8Array;    // Deterministic visual variation 0..15
  readonly pathWallMask: Uint8Array;    // Low nibble (0..3): path N/E/S/W; High nibble (4..7): wall N/E/S/W
  readonly buildingAt: Int32Array;      // Building EntityId or 0
  readonly obstacleAt: Int32Array;      // Obstacle EntityId or 0
  readonly cropAt: Int32Array;          // Crop EntityId or 0
  readonly shrineAt: Int32Array;        // Shrine EntityId or 0

  // Dual-Grid shoreline corner mask (length = (width + 1) * (height + 1))
  readonly dualShoreMask: Uint8Array;

  // Dynamic Fog & Navigation SoA
  readonly islandMiasma: Float32Array;  // Layer A [0..1]: 0=reclaimed, 1=shrouded
  readonly seaFogCurr: Float32Array;    // Layer B [0..1]: current night sea-fog
  readonly seaFogNext: Float32Array;    // Layer B [0..1]: swap buffer
  readonly wardStrength: Float32Array;  // [0..2]: Safe Haven ward field
  readonly moveCost: Uint8Array;        // 1=path, 2=grass, 3=beach/crag, 4=bog, 18=wall, 24=building, 255=impassable
  readonly chunkDirty: Uint8Array;      // Bitmask DIRTY_TERRAIN | DIRTY_FOG | DIRTY_NAV
  navVersion: number;
  fogVersion: number;
}

export interface WardEmitter {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly power: number; // >= 1.0 full Safe Haven, negative for Dread Lantern chill-shroud!
}

export interface PathHandle {
  readonly id: number;
  status: 'pending' | 'ready' | 'failed';
  waypoints: TileCoord[];
}

export interface GeneratedWorldData {
  readonly config: WorldConfig;
  readonly grid: WorldGrid;
  readonly cabinAnchor: TileCoord;      // Top-left tile of 3x3 cabin_hearth
  readonly porchCoord: TileCoord;       // Cabin porch spawn tile (Bramble & Cabin center focus)
  readonly shrines: ReadonlyArray<{ shrineId: ShrineId; tx: number; ty: number; biomeId: BiomeId }>;
  readonly initialObstacles: ReadonlyArray<{ tx: number; ty: number; kind: ObstacleKind; hp: number }>;
  readonly starterPlots: ReadonlyArray<TileCoord>;
  readonly totalLandTiles: number;
}

/** Narrow interface on SimState.world so sim/systems/* and persistence/* NEVER depend on concrete world/* files during Wave 2! */
export interface IWorldState {
  readonly config: WorldConfig;
  readonly grid: WorldGrid;
  readonly cabinAnchor: TileCoord;
  readonly porchCoord: TileCoord;
  readonly totalLandTiles: number;
  reclaimedLandTiles: number;

  // Tile & Chunk ops
  inBounds(tx: number, ty: number): boolean;
  tileIndex(tx: number, ty: number): number;
  markChunkDirty(tx: number, ty: number, flags: number): void;
  setTileFlag(tx: number, ty: number, flag: number, value: boolean): void;
  recomputePathWallMaskAround(tx: number, ty: number): void;
  updateMoveCostAt(tx: number, ty: number, cost: number): void;

  // Fog ops (implemented in src/world/fogField.ts)
  stampWardField(emitters: readonly WardEmitter[]): void;
  erodeIslandMiasma(dtSeconds: number): { newlyCleared: number; reclaimedPct: number };
  stepSeaFogDiffusion(dtFog: number, nightIntensity: number, windX: number, windY: number, isDaytime: boolean, peacefulOffshoreOnly: boolean): void;
  isWithinSafeHavenChain(tx: number, ty: number, maxChainTiles: number): boolean;
  findCoastalSpawnTiles(minSeaFog: number, maxWard: number, limit: number): number[];

  // Flow-Field & A* ops (implemented in src/world/flowField.ts & pathfinding.ts)
  rebuildFlowField(goals: ReadonlyArray<{ idx: number; seedCost: number }>): void;
  sampleFlow(wx: number, wy: number): { vx: number; vy: number; dist: number };
  requestPath(startTx: number, startTy: number, goalTx: number, goalTy: number): PathHandle;
  stepPathfindingBudget(maxNodes: number): void;
  reserveTarget(targetKey: number, ownerId: EntityId, ttlTicks: number): boolean;
  releaseReservation(targetKey: number, ownerId: EntityId): void;
  releaseAllReservationsFor(ownerId: EntityId): void;
  tickReservations(): void;
}

export type WorldGeneratorFn = (config: WorldConfig, content: ContentRegistries) => GeneratedWorldData;
export type WorldStateFactoryFn = (generated: GeneratedWorldData) => IWorldState;
```

### 2.5 Core Simulation State & Entity Shapes (`src/sim/state.ts`)

```typescript
export type ProjectileKind = 'candle' | 'cannon' | 'lantern' | 'spark' | 'cabin_ward' | 'brine_boulder';

export interface BuildingEntity {
  readonly id: EntityId;
  readonly defId: BuildingId;
  readonly tx: number;                  // Top-left footprint tile
  readonly ty: number;
  readonly width: number;
  readonly height: number;
  level: number;                        // 1..maxLevel (Cabin 1..4; others 1..2)
  hp: number;
  maxHp: number;
  ruined: boolean;                      // Zero-punishment BatteredRuin state (preserves defId & level!)
  constructionProgress: number;         // 0..1 (1 = built; instant for T0 or accelerated by Tinkers)
  overbright: boolean;                  // True when fueled by Lanternsmith or Warding Incense
  cooldown: number;
  lastAngle: number;
  pulseTimer: number;
  targeting: TowerTargeting;
  assignedVillagerIds: EntityId[];      // Residents (homes) or workers (workplaces)
}

export interface CropEntity {
  readonly id: EntityId;
  readonly cropId: CropId;
  readonly tx: number;
  readonly ty: number;
  growth: number;                       // Days grown (reaches def.growthDays when ripe)
  wateredToday: boolean;
  wateredBonus: boolean;                // True if watered consistently -> 2x yield chance!
  perennialCooldown: number;            // For Cinder Apple orchard trees
}

export interface ObstacleEntity {
  readonly id: EntityId;
  readonly kind: ObstacleKind;
  readonly tx: number;
  readonly ty: number;
  hp: number;
  maxHp: number;
}

export interface ShrineEntity {
  readonly id: EntityId;
  readonly shrineId: ShrineId;
  readonly biomeId: BiomeId;
  readonly tx: number;
  readonly ty: number;
  discovered: boolean;                  // Silhouette spotted / approached
  cleansed: boolean;
  usedToday: boolean;
  pulseTimer: number;
}

export interface CozyFavor {
  readonly id: string;
  readonly kind: 'harvest_crop' | 'place_building' | 'gift_item' | 'pet_companion';
  readonly targetId: string;
  readonly requiredCount: number;
  progress: number;
  readonly rewardEmbers: number;
  readonly rewardFriendship: number;
}

export interface VillagerEntity {
  readonly id: EntityId;
  readonly archetypeId: VillagerArchetypeId | string; // Signature or procedural ID
  readonly name: string;
  readonly title: string;
  readonly visualVariant: number;
  readonly traits: readonly [TraitId, TraitId];
  readonly preferredJob: JobId;
  readonly favoriteGift: ResourceId;

  // Position & Render Interpolation
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  facingX: number;

  // Assignments
  homeId: EntityId | null;
  jobId: JobId | null;
  workplaceId: EntityId | null;

  // Circadian AI & Pathing
  scheduleBlock: ScheduleBlock;
  taskKind: 'idle' | 'commute' | 'work' | 'socialize' | 'shelter' | 'patrol' | 'repair' | 'retreat';
  taskTargetX: number;
  taskTargetY: number;
  taskTimer: number;
  activePath: TileCoord[];
  pathIndex: number;
  pendingPath: PathHandle | null;       // Guards against duplicate 6Hz A* enqueue while pending!
  reservedKey: number | null;
  indoors: boolean;

  // Needs & Mood (0..100)
  warmth: number;
  rest: number;
  social: number;
  mood: VillagerMood;
  spookedTimer: number;                 // Clears on Cider/Jam/Chat/Friend cheer/Dawn

  // Relationships
  playerFriendship: number;             // 0..500 (100 pts per Heart -> 0..5 Hearts)
  chattedToday: boolean;
  giftedToday: boolean;
  perkUnlocked: boolean;                // True at >= 300 pts (3 Hearts)
  bonds: Record<EntityId, number>;      // Horizontal Villager<->Villager affinity (-20..100)
  activeFavor: CozyFavor | null;
  speechTopic: SpeechTopic | null;
  speechTimer: number;
}

export interface PendingVisitor {
  readonly id: EntityId;
  readonly archetypeId: string;
  readonly name: string;
  readonly title: string;
  readonly traits: readonly [TraitId, TraitId];
  readonly preferredJob: JobId;
  readonly favoriteGift: ResourceId;
  readonly arrivalDay: number;
}

export interface PetEntity {
  readonly id: EntityId;
  readonly petId: PetId;
  adopted: boolean;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  homeX: number;
  homeY: number;
  facingX: number;
  affection: number;                    // 0..500 (100 pts per Star -> 1★..5★)
  pettedToday: boolean;
  treatedToday: boolean;
  behaviorState: 'nap' | 'roam' | 'follow' | 'alert' | 'perk';
  behaviorTimer: number;
  perkCooldown: number;
}

export interface EnemyEntity {
  readonly id: EntityId;
  readonly defId: EnemyId;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  facingX: number;
  facingY: number;
  hp: number;
  maxHp: number;
  speed: number;
  damage: number;
  flying: boolean;
  stealthed: boolean;
  shroudRadius: number;                 // Non-zero for dread_lantern
  attackCooldown: number;
  slowTimer: number;
  slowFactor: number;                   // 0..0.7
  stunTimer: number;
  summonTimer: number;
  hitFlash: number;
}

export interface ProjectileEntity {
  readonly id: EntityId;
  readonly kind: ProjectileKind;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  targetX: number;
  targetY: number;
  targetId: EntityId | null;
  speed: number;
  damage: number;
  splashRadius: number;
  homing: boolean;
  antiFogMultiplier: number;
  color: string;
}

export interface DropEntity {
  readonly id: EntityId;
  x: number;
  y: number;
  embers: number;
  timber: number;
  stone: number;
  witchstone: number;
  age: number;
}

export interface WaveSpawnEntry {
  delay: number;
  enemyDefId: EnemyId;
  sectorIdx: number;
  spawnTileIdx: number;
}

export interface WaveForecastSector {
  readonly sectorIdx: number;
  readonly direction: 'north' | 'northeast' | 'east' | 'southeast' | 'south' | 'southwest' | 'west' | 'northwest';
  readonly coastalX: number;
  readonly coastalY: number;
  readonly counts: Partial<Record<EnemyId, number>>;
}

export interface WaveForecast {
  readonly nightNumber: number;
  readonly moonModifier: MoonModifier;
  readonly totalEnemies: number;
  readonly hasBoss: boolean;
  readonly sectors: readonly WaveForecastSector[];
}

export interface ActiveBuffs {
  ciderDaysLeft: number;
  incenseNightsLeft: number;
  hearthOilNightsLeft: number;
  petZoomies: boolean;
  festivalActiveTonight: boolean;
}

export interface OnboardingState {
  active: boolean;
  dismissed: boolean;
  step: OnboardingStepId;
  flags: {
    harvested: boolean;
    pettedBramble: boolean;
    placedBeacon: boolean;
    builtDefense: boolean;
    survivedNight: boolean;
    rescuedVillager: boolean;
  };
}

export interface DawnSummary {
  readonly nightNumber: number;
  readonly survived: boolean;
  readonly monstersDefeated: number;
  readonly embersEarned: number;
  readonly timberBonus: number;
  readonly stoneBonus: number;
  readonly cropsMatured: number;
  readonly buildingsRepaired: number;
  readonly cozinessDelta: number;
  readonly reclaimedPct: number;
  readonly bossDefeated: boolean;
}

export interface SimState {
  readonly saveVersion: 3;
  tick: number;
  nextEntityId: EntityId;
  readonly world: IWorldState;
  readonly rngSim: SeededRng;

  // Time & Mode
  day: number;
  phase: Phase;
  clockHour: number;                    // 6.0 (Dawn) -> 17.5 (Dusk) -> 19.5 (Night) -> 6.0
  phaseElapsed: number;
  dayDurationSeconds: number;           // Default 240s (4 min), pausable or Dusk Bell anytime
  duskDurationSeconds: number;          // Default 24s
  paused: boolean;
  speed: SimSpeed;
  difficulty: DifficultyPreset;
  peacefulMode: boolean;
  moonModifier: MoonModifier;
  isLanternNight: boolean;

  // Economy & Cabin Core
  wallet: ResourceWallet;
  seeds: SeedWallet;
  selectedSeed: CropId;
  cabinBuildingId: EntityId;
  cabinWarmth: number;                  // 0..100
  cabinMaxWarmth: number;
  cabinWardCooldown: number;
  sparkCooldown: number;
  cozinessScore: number;
  cozinessStars: number;                // 0..5
  reclamationTier: number;              // 0..5
  reclaimedPct: number;                 // 0..100
  lighthouseLit: boolean;
  ferryPierRestored: boolean;

  // Entity Tables (Hybrid ECS-lite Store)
  buildings: Map<EntityId, BuildingEntity>;
  crops: Map<EntityId, CropEntity>;
  obstacles: Map<EntityId, ObstacleEntity>;
  shrines: Map<ShrineId, ShrineEntity>;
  villagers: Map<EntityId, VillagerEntity>;
  pendingVisitors: PendingVisitor[];
  pets: Map<PetId, PetEntity>;
  enemies: Map<EntityId, EnemyEntity>;
  projectiles: Map<EntityId, ProjectileEntity>;
  drops: Map<EntityId, DropEntity>;

  // Combat & Night State
  waveForecast: WaveForecast | null;
  waveQueue: WaveSpawnEntry[];
  nightStats: {
    elapsed: number;
    monstersDefeated: number;
    embersCollected: number;
    bossDefeated: boolean;
    totalWaveMonsters: number;
  };
  buffs: ActiveBuffs;
  onboarding: OnboardingState;

  // Lifetime Telemetry & Summary
  totalNightsSurvived: number;
  totalMonstersDefeated: number;
  trophyUnlocked: boolean;
  lastDawnSummary: DawnSummary | null;

  // Dirty Flags & Cached Static Lights (Zero-GC hot-path guards)
  wardFieldDirty: boolean;
  flowFieldDirty: boolean;
  cozinessDirty: boolean;
  lightsDirty: boolean;
  cachedStaticLights: LightEmitterSnapshot[];
  cachedOnboardingPointer: { readonly wx: number; readonly wy: number; readonly labelKey: string } | null;
  uiRevision: number;
}
```

### 2.6 `WorldSnapshot` & `UiViewModel` Presentation Contracts (`src/sim/state.ts`)

`render/` reads `WorldSnapshot` + `alpha` (`[0, 1)`). `ui/` subscribes to `UiViewModel` (rebuilt only when `state.uiRevision` advances or every `150ms` max):

```typescript
export interface LightEmitterSnapshot {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly color: string;
  readonly flicker: number;
  readonly kind: 'cabin' | 'beacon' | 'spire' | 'cottage' | 'lamp' | 'shrine' | 'watch' | 'lighthouse' | 'crop';
}

export interface WorldSnapshot {
  readonly tick: number;
  readonly day: number;
  readonly phase: Phase;
  readonly clockHour: number;
  readonly moonModifier: MoonModifier;
  readonly cabinWarmth: number;
  readonly warmthTier: WarmthTier;
  readonly lighthouseLit: boolean;
  readonly reclaimedPct: number;
  readonly grid: WorldGrid;                         // Read-only view of SoA TypedArrays
  readonly cabinCenterX: number;
  readonly cabinCenterY: number;
  readonly buildings: ReadonlyMap<EntityId, BuildingEntity>;
  readonly crops: ReadonlyMap<EntityId, CropEntity>;
  readonly obstacles: ReadonlyMap<EntityId, ObstacleEntity>;
  readonly shrines: ReadonlyMap<ShrineId, ShrineEntity>;
  readonly villagers: ReadonlyMap<EntityId, VillagerEntity>;
  readonly pets: ReadonlyMap<PetId, PetEntity>;
  readonly enemies: ReadonlyMap<EntityId, EnemyEntity>;
  readonly projectiles: ReadonlyMap<EntityId, ProjectileEntity>;
  readonly drops: ReadonlyMap<EntityId, DropEntity>;
  readonly waveForecast: WaveForecast | null;
  readonly onboardingPointer: { readonly wx: number; readonly wy: number; readonly labelKey: string } | null;
  readonly lights: readonly LightEmitterSnapshot[];
}

export interface UiViewModel {
  readonly revision: number;
  readonly day: number;
  readonly phase: Phase;
  readonly clockHour: number;
  readonly paused: boolean;
  readonly speed: SimSpeed;
  readonly difficulty: DifficultyPreset;
  readonly peacefulMode: boolean;
  readonly moonModifier: MoonModifier;
  readonly isLanternNight: boolean;
  readonly wallet: Readonly<ResourceWallet>;
  readonly seeds: Readonly<SeedWallet>;
  readonly selectedSeed: CropId;
  readonly cabinLevel: number;
  readonly cabinHp: number;
  readonly cabinMaxHp: number;
  readonly cabinWarmth: number;
  readonly warmthTier: WarmthTier;
  readonly sparkCooldownRatio: number;
  readonly cozinessScore: number;
  readonly cozinessStars: number;
  readonly reclamationTier: number;
  readonly reclaimedPct: number;
  readonly cleansedShrinesCount: number;
  readonly lighthouseLit: boolean;
  readonly canLightLighthouse: boolean;
  readonly popCurrent: number;
  readonly popBeds: number;
  readonly popCap: number;
  readonly jobCounts: Readonly<Record<JobId, number>>;
  readonly villagers: readonly VillagerEntity[];
  readonly pendingVisitors: readonly PendingVisitor[];
  readonly pets: readonly PetEntity[];
  readonly shrines: readonly ShrineEntity[];
  readonly buildings: readonly BuildingEntity[];
  readonly waveForecast: WaveForecast | null;
  readonly activeBoss: { readonly name: string; readonly hp: number; readonly maxHp: number } | null;
  readonly buffs: Readonly<ActiveBuffs>;
  readonly onboarding: Readonly<OnboardingState>;
  readonly lastDawnSummary: DawnSummary | null;
  readonly worldSeed: string;
  readonly mapSize: number;
}
```

### 2.7 `SimSystemBundle` Dependency-Injection Contract (`src/sim/state.ts`)

Guarantees **ZERO cross-worker compile dependencies in Wave 2** between `sim-town` (Worker B) and `sim-combat` (Worker C):

```typescript
export type PhaseTransitionSignal = 'none' | 'to_dusk' | 'to_night' | 'to_dawn';

export interface SimSystemBundle {
  // Worker B (sim-town) exports:
  stepTime(state: SimState, content: ContentRegistries, bus: SimulationEventBus, dt: number): PhaseTransitionSignal;
  onDayStart(state: SimState, content: ContentRegistries, bus: SimulationEventBus): void;
  resolveDawn(state: SimState, content: ContentRegistries, bus: SimulationEventBus, survived: boolean): DawnSummary;
  ringDuskBell(state: SimState, content: ContentRegistries, bus: SimulationEventBus): CommandResult;
  dismissDawnSummary(state: SimState, content: ContentRegistries, bus: SimulationEventBus): CommandResult;
  computeOnboardingPointer(state: SimState, content: ContentRegistries): { readonly wx: number; readonly wy: number; readonly labelKey: string } | null;
  tendTile(state: SimState, content: ContentRegistries, bus: SimulationEventBus, tx: number, ty: number, seedId?: CropId): CommandResult;
  clearObstacle(state: SimState, content: ContentRegistries, bus: SimulationEventBus, tx: number, ty: number): CommandResult;
  buySeed(state: SimState, content: ContentRegistries, bus: SimulationEventBus, cropId: CropId, count: number): CommandResult;
  stepFarmingDaily(state: SimState, content: ContentRegistries, bus: SimulationEventBus): number;
  placeBuilding(state: SimState, content: ContentRegistries, bus: SimulationEventBus, defId: BuildingId, tx: number, ty: number): CommandResult;
  upgradeBuilding(state: SimState, content: ContentRegistries, bus: SimulationEventBus, entityId: EntityId): CommandResult;
  repairBuilding(state: SimState, content: ContentRegistries, bus: SimulationEventBus, entityId: EntityId, freeByTinker?: boolean): CommandResult;
  salvageBuilding(state: SimState, content: ContentRegistries, bus: SimulationEventBus, entityId: EntityId): CommandResult;
  setTowerTargeting(state: SimState, bus: SimulationEventBus, entityId: EntityId, targeting: TowerTargeting): CommandResult;
  stepBuildingAutoRepair(state: SimState, content: ContentRegistries, bus: SimulationEventBus, dt: number): number;
  stepEconomy1Hz(state: SimState, content: ContentRegistries, bus: SimulationEventBus): void;
  stokeHearth(state: SimState, content: ContentRegistries, bus: SimulationEventBus): CommandResult;
  upgradeCabin(state: SimState, content: ContentRegistries, bus: SimulationEventBus): CommandResult;
  craftRecipe(state: SimState, content: ContentRegistries, bus: SimulationEventBus, recipeId: RecipeId): CommandResult;
  useCraftedItem(state: SimState, content: ContentRegistries, bus: SimulationEventBus, recipeId: RecipeId, targetVillagerId?: EntityId): CommandResult;
  stepVillagers(state: SimState, content: ContentRegistries, bus: SimulationEventBus, dt: number, staggerSlot: number): void;
  welcomeVisitor(state: SimState, content: ContentRegistries, bus: SimulationEventBus, visitorId: EntityId): CommandResult;
  assignVillagerJob(state: SimState, content: ContentRegistries, bus: SimulationEventBus, villagerId: EntityId, jobId: JobId | null, workplaceId?: EntityId): CommandResult;
  assignVillagerHome(state: SimState, content: ContentRegistries, bus: SimulationEventBus, villagerId: EntityId, homeId: EntityId | null): CommandResult;
  stepSchedules(state: SimState, content: ContentRegistries, bus: SimulationEventBus): void;
  stepRelationships1Hz(state: SimState, content: ContentRegistries, bus: SimulationEventBus, spatialHash: SpatialHashGrid): void;
  chatVillager(state: SimState, content: ContentRegistries, bus: SimulationEventBus, villagerId: EntityId): CommandResult;
  giftVillager(state: SimState, content: ContentRegistries, bus: SimulationEventBus, villagerId: EntityId, resourceId: ResourceId): CommandResult;
  completeFavor(state: SimState, content: ContentRegistries, bus: SimulationEventBus, villagerId: EntityId): CommandResult;
  stepPets(state: SimState, content: ContentRegistries, bus: SimulationEventBus, spatialHash: SpatialHashGrid, dt: number): void;
  petCompanion(state: SimState, content: ContentRegistries, bus: SimulationEventBus, petId: PetId): CommandResult;
  treatCompanion(state: SimState, content: ContentRegistries, bus: SimulationEventBus, petId: PetId, resourceId: ResourceId): CommandResult;
  adoptPet(state: SimState, content: ContentRegistries, bus: SimulationEventBus, petId: PetId): CommandResult;
  stepOnboarding(state: SimState, bus: SimulationEventBus): void;
  skipOnboarding(state: SimState, bus: SimulationEventBus): CommandResult;
  restartOnboarding(state: SimState, bus: SimulationEventBus): CommandResult;
  stepProgression1Hz(state: SimState, content: ContentRegistries, bus: SimulationEventBus): void;
  cleanseShrine(state: SimState, content: ContentRegistries, bus: SimulationEventBus, shrineId: ShrineId): CommandResult;
  useShrineBlessing(state: SimState, content: ContentRegistries, bus: SimulationEventBus, shrineId: ShrineId): CommandResult;
  lightGrandLighthouse(state: SimState, content: ContentRegistries, bus: SimulationEventBus): CommandResult;

  // Worker C (sim-combat) exports:
  stepFog(state: SimState, content: ContentRegistries, bus: SimulationEventBus, dt: number, runDiffusionTick: boolean): void;
  buildWaveForecast(state: SimState, content: ContentRegistries, bus: SimulationEventBus): WaveForecast;
  startNightWave(state: SimState, content: ContentRegistries, bus: SimulationEventBus, forcedModifier?: MoonModifier): void;
  stepCombat(state: SimState, content: ContentRegistries, bus: SimulationEventBus, spatialHash: SpatialHashGrid, dt: number): void;
  castHearthSpark(state: SimState, content: ContentRegistries, bus: SimulationEventBus, wx: number, wy: number): CommandResult;
  collectDropsNear(state: SimState, bus: SimulationEventBus, wx: number, wy: number, radius: number): CommandResult;
}
```

### 2.8 Exact Cross-Boundary Class & Function Signatures (Wave 1 → Wave 2 → Wave 3)

Every parallel worker MUST export these exact symbols so Wave 3 integration (`src/app/*`) compiles on the first pass with zero adapters:

```typescript
// ─── Wave 1: src/core/spatialHash.ts ────────────────────────────────────────
export const AGENT_FLAG_ENEMY = 1 << 0;
export const AGENT_FLAG_VILLAGER = 1 << 1;
export const AGENT_FLAG_PET = 1 << 2;
export const AGENT_FLAG_BEACON = 1 << 3;
export declare class SpatialHashGrid {
  constructor(maxAgents?: number, tableSizePow2?: number, cellSizeTiles?: number);
  clear(): void;
  insert(entityId: EntityId, x: number, y: number, flags: number): void;
  /** Zero-alloc query writing matching EntityIds into pre-allocated outIds; returns count */
  queryRadius(qx: number, qy: number, radius: number, requiredMask: number, outIds: Int32Array): number;
}

// ─── Wave 1: src/platform/types.ts ──────────────────────────────────────────
export type PlatformKind = 'web-pwa' | 'tauri' | 'capacitor' | 'electron';
export type LayoutTier =
  | 'mobile-portrait'
  | 'mobile-compact-landscape'
  | 'touch-laptop'
  | 'desktop-standard'
  | 'ultrawide-32-9'
  | 'tv-4k-10ft';
export type QualityTier = 'desktop-rich' | 'mobile-crisp';
export type UiScalePref = 'auto' | '100' | '115' | '130' | '160';
export type TrackpadMode = 'auto' | 'zoom';
export type HudOpacityMode = 'full' | 'minimal' | 'photo';

export interface SafeAreaInsets { readonly top: number; readonly right: number; readonly bottom: number; readonly left: number; }
export interface AudioPrefs { musicMuted: boolean; sfxMuted: boolean; ambienceMuted: boolean; musicVolume: number; sfxVolume: number; ambienceVolume: number; }
export interface UserPrefs {
  qualityTier: QualityTier;
  uiScalePref: UiScalePref;
  trackpadMode: TrackpadMode;
  reducedMotion: boolean;
  hudOpacity: HudOpacityMode;
  audio: AudioPrefs;
}
export interface ViewportProfile {
  readonly cssWidth: number;
  readonly cssHeight: number;
  readonly dpr: number;
  readonly effectiveDpr: number;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly layoutTier: LayoutTier;
  readonly isCompact: boolean;
  readonly isCompactLandscape: boolean;
  readonly uiScale: number;
  readonly hudSafeWidth: number;
  readonly safeArea: SafeAreaInsets;
  readonly isCoarsePointer: boolean;
  readonly isTouchActive: boolean;
}
export interface IStorageAdapter {
  read(key: string): Promise<string | null>;
  write(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
  readLegacySync(key: string): string | null;
  removeLegacySync(key: string): void;
  exportToClipboard(text: string): Promise<boolean>;
}
export interface IHapticsAdapter { impact(style: 'light' | 'medium' | 'heavy'): void; }
export interface IPlatformAdapter {
  readonly kind: PlatformKind;
  readonly storage: IStorageAdapter;
  readonly haptics: IHapticsAdapter;
  loadPrefs(): UserPrefs;
  savePrefs(prefs: UserPrefs): void;
  getViewportProfile(): ViewportProfile;
  onViewportChange(cb: (profile: ViewportProfile) => void): () => void;
  requestWakeLock(): Promise<void>;
}
export type InputAction =
  | 'pan_up' | 'pan_down' | 'pan_left' | 'pan_right' | 'zoom_in' | 'zoom_out'
  | 'primary_act' | 'cancel' | 'toggle_build' | 'toggle_town' | 'toggle_pets'
  | 'toggle_cabin' | 'toggle_minimap' | 'toggle_guide' | 'toggle_settings'
  | 'toggle_pause' | 'ring_dusk' | 'reset_camera' | 'cycle_speed'
  | 'focus_up' | 'focus_down' | 'focus_left' | 'focus_right' | 'focus_confirm';

export interface InputCallbacks {
  onTapWorld(clientX: number, clientY: number, isTouch: boolean): void;
  onDragTendWorld(clientX: number, clientY: number): void;
  onHoverWorld(clientX: number, clientY: number): void;
  onPanScreen(dxPx: number, dyPx: number): void;
  onFlingScreen(vxPx: number, vyPx: number): void;
  onZoomAtScreen(factor: number, clientX: number, clientY: number): void;
  onAction(action: InputAction): void;
  onTouchActiveChange(active: boolean): void;
  onFirstGestureUnlockAudio(): void;
}

export interface HudActionCallbacks {
  onDispatch(cmd: GameCommand): void;
  onNewIsland(options: NewGameOptions): void;
  onContinueSave(): void;
  onResetSave(): void;
  onFocusWorld(wx: number, wy: number, immediate?: boolean): void;
  onFollowEntity(entityId: EntityId | null, kind: 'villager' | 'pet' | null): void;
  onZoomStep(sign: 1 | -1): void;
  onResetCamera(): void;
  onUpdatePrefs(partial: Partial<UserPrefs>): void;
  onExportSaveCode(): Promise<string>;
  onImportSaveCode(rawCode: string): Promise<boolean>;
  onMinimapModeChange(mode: 'fog' | 'biomes' | 'town' | 'waves'): void;
  onMinimapNavigate(wx: number, wy: number, immediate: boolean): void;
  onUiClick(): void;
  onHoverTick(): void;
}

// ─── Wave 1: src/sim/state.ts Helpers ───────────────────────────────────────
export interface NewGameOptions {
  readonly seed: string;
  readonly mapSize: MapSizePreset;
  readonly difficulty: DifficultyPreset;
  readonly peacefulMode: boolean;
  readonly startPreset: StartPreset;
}
export declare function createEmptyWallet(): ResourceWallet;
export declare function createEmptySeeds(): SeedWallet;
export declare function getWarmthTier(warmth: number): WarmthTier;
export declare function createFlatTestWorld(width?: number, height?: number, seed?: string): IWorldState;
export declare function createInitialSimState(
  world: IWorldState,
  content: ContentRegistries,
  options: NewGameOptions,
): SimState;
export declare function buildWorldSnapshot(state: SimState, content: ContentRegistries): WorldSnapshot;
export declare function buildUiViewModel(state: SimState, content: ContentRegistries): UiViewModel;
export declare function computeStateChecksum(state: SimState): number;

// ─── Wave 2A: Worker A (world-eng) ──────────────────────────────────────────
// src/world/islandGen.ts:   export function generateIsland(config: WorldConfig, content: ContentRegistries): GeneratedWorldData
// src/world/worldState.ts:  export class WorldState implements IWorldState { constructor(generated: GeneratedWorldData); }
//                           export function createWorldState(generated: GeneratedWorldData): WorldState

// ─── Wave 2A: Worker C (sim-combat) ─────────────────────────────────────────
// src/sim/engine.ts:
export declare class SimulationEngine {
  readonly state: SimState;
  readonly content: ContentRegistries;
  readonly bus: SimulationEventBus;
  constructor(state: SimState, content: ContentRegistries, systems: SimSystemBundle);
  dispatch(cmd: GameCommand): CommandResult;
  enqueueCommand(cmd: GameCommand, delayTicks?: number): void;
  stepTick(): void;
  getSnapshot(): WorldSnapshot;
  getUiViewModel(): UiViewModel;
  drainFrameEvents(): readonly SimEvent[];
  getChecksum(): number;
}

// ─── Wave 2A: Worker D (platform-save) ──────────────────────────────────────
// src/persistence/codec.ts:
export declare function encodeStateToV3Payload(state: SimState): SavePayloadV3;
export declare function hydrateV3PayloadToState(
  payload: SavePayloadV3,
  content: ContentRegistries,
  generateWorld: WorldGeneratorFn,
  createWorld: WorldStateFactoryFn,
): SimState;
export declare function exportSaveCodeAsync(state: SimState): Promise<string>;
export declare function importSaveCodeAsync(
  rawCode: string,
  content: ContentRegistries,
  generateWorld: WorldGeneratorFn,
  createWorld: WorldStateFactoryFn,
): Promise<{ state: SimState; migratedFrom?: 1 | 2 } | null>;
// src/persistence/saveManager.ts:
export declare class SaveManager {
  constructor(
    storage: IStorageAdapter,
    content: ContentRegistries,
    generateWorld: WorldGeneratorFn,
    createWorld: WorldStateFactoryFn,
  );
  saveActive(state: SimState): Promise<boolean>;
  loadActive(): Promise<{ state: SimState; migratedFrom?: 1 | 2 } | null>;
  hasActiveSave(): Promise<boolean>;
  clearActive(): Promise<void>;
  exportCode(state: SimState): Promise<string>;
  importCode(code: string): Promise<{ state: SimState; migratedFrom?: 1 | 2 } | null>;
}
// src/platform/webAdapter.ts:   export function createWebPlatformAdapter(): IPlatformAdapter
// src/platform/inputManager.ts: export class InputManager { constructor(stageEl: HTMLElement, callbacks: InputCallbacks); pollGamepad(dt: number): void; setTrackpadMode(m: TrackpadMode): void; dispose(): void; }

export interface CameraViewport {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
  readonly cssWidth: number;
  readonly cssHeight: number;
  readonly minCol: number;
  readonly maxCol: number;
  readonly minRow: number;
  readonly maxRow: number;
}

export interface ICamera2D {
  setWorldBounds(width: number, height: number, homeX: number, homeY: number): void;
  resize(cssWidth: number, cssHeight: number, isCompact?: boolean): void;
  update(dtSeconds: number, followTarget?: { x: number; y: number } | null): void;
  panByScreenDelta(dxPx: number, dyPx: number): void;
  panByWorldDelta(dxWorld: number, dyWorld: number): void;
  fling(vxPxPerSec: number, vyPxPerSec: number): void;
  zoomAtScreenPoint(factor: number, sx: number, sy: number): void;
  zoomStep(sign: 1 | -1): void;
  focusOn(wx: number, wy: number): void;
  setCenterImmediate(wx: number, wy: number): void;
  resetToHome(): void;
  follow(entityId: EntityId | null, kind: 'villager' | 'pet' | null): void;
  getFollowTarget(): { entityId: EntityId; kind: 'villager' | 'pet' } | null;
  screenToWorld(sx: number, sy: number): { wx: number; wy: number };
  worldToScreen(wx: number, wy: number): { sx: number; sy: number };
  getViewport(): CameraViewport;
  getHalfVisibleCols(): number;
}

export interface IGameRenderer {
  getCamera(): ICamera2D;
  resize(profile: ViewportProfile, qualityTier: QualityTier): void;
  setWorldBounds(width: number, height: number, homeX: number, homeY: number): void;
  invalidateAllChunks(): void;
  consumeEvents(events: readonly SimEvent[]): void;
  render(snapshot: WorldSnapshot, alpha: number, overlay: RenderOverlayState, dtSeconds: number): void;
  hitTestEdgeIndicator(sx: number, sy: number): { wx: number; wy: number } | null;
  getPerfStats(): { fps: number; frameMs: number; chunksResident: number; chunksRebuiltLastFrame: number };
  dispose(): void;
}

export type DrawerKind = 'none' | 'town' | 'pets' | 'cabin' | 'inspector' | 'guide' | 'settings';
export type InteractionMode = 'tend' | 'build' | 'inspect';

export interface UiLocalState {
  mode: InteractionMode;
  buildCategory: BuildingCategory;
  selectedBuildId: BuildingId | null;
  selectedSeedId: CropId;
  activeDrawer: DrawerKind;
  townSubTab: 'roster' | 'card' | 'constellation';
  hoveredTile: TileCoord | null;
  selectedTile: TileCoord | null;
  selectedEntityId: EntityId | null;
  selectedEntityKind: 'building' | 'villager' | 'pet' | 'shrine' | 'crop' | null;
  minimapMode: 'fog' | 'biomes' | 'town' | 'waves';
  minimapOpen: boolean;
  wavePreviewPinned: boolean;
  showTitle: boolean;
  newIslandModalOpen: boolean;
  photoMode: boolean;
  salvageConfirmEntityId: EntityId | null;
  salvageConfirmUntilMs: number;
}

export interface IUiStore {
  getState(): Readonly<UiLocalState>;
  getOverlayState(qualityTier: QualityTier, reducedMotion: boolean): RenderOverlayState;
  setMode(mode: InteractionMode): void;
  setBuildCategory(cat: BuildingCategory): void;
  selectBuild(defId: BuildingId | null): void;
  selectSeed(cropId: CropId): void;
  setHoveredTile(tile: TileCoord | null): void;
  selectTile(tile: TileCoord | null): void;
  selectEntity(entityId: EntityId | null, kind: UiLocalState['selectedEntityKind']): void;
  openDrawer(drawer: DrawerKind): void;
  closeDrawers(): void;
  isBlockingDrawerOpen(): boolean;
  setMinimapMode(mode: UiLocalState['minimapMode']): void;
  toggleMinimap(open?: boolean): void;
  setWavePreviewPinned(pinned: boolean): void;
  setTitleVisible(visible: boolean): void;
  setPhotoMode(enabled: boolean): void;
  requestSalvageConfirm(entityId: EntityId, nowMs: number): boolean;
  clearSalvageConfirm(): void;
  subscribe(listener: (state: Readonly<UiLocalState>) => void): () => void;
}

// ─── Wave 2A: Worker E (render-audio) ───────────────────────────────────────
// src/render/spriteAtlas.ts may delegate to clean sub-modules under src/render/sprites/*
// (primitives.ts, terrain.ts, buildings.ts, villagers.ts, pets.ts, enemies.ts, shrines.ts).
// src/render/renderer.ts: export class GameRenderer implements IGameRenderer
export interface RenderOverlayState {
  mode: 'tend' | 'build' | 'inspect';
  selectedBuildId: BuildingId | null;
  selectedSeedId: CropId;
  hoveredTile: TileCoord | null;
  selectedTile: TileCoord | null;
  selectedEntityId: EntityId | null;
  showWaveForecast: boolean;
  qualityTier: QualityTier;
  reducedMotion: boolean;
}
export declare class GameRenderer {
  constructor(canvas: HTMLCanvasElement, content: ContentRegistries);
  getCamera(): Camera2D;
  resize(profile: ViewportProfile, qualityTier: QualityTier): void;
  setWorldBounds(width: number, height: number, homeX: number, homeY: number): void;
  invalidateAllChunks(): void;
  consumeEvents(events: readonly SimEvent[]): void;
  render(snapshot: WorldSnapshot, alpha: number, overlay: RenderOverlayState, dtSeconds: number): void;
  getPerfStats(): { fps: number; frameMs: number; chunksResident: number; chunksRebuiltLastFrame: number };
  dispose(): void;
}
// src/render/minimapRenderer.ts:
export type MinimapMode = 'fog' | 'biomes' | 'town' | 'waves';
export declare class MinimapRenderer {
  constructor(canvas: HTMLCanvasElement, content: ContentRegistries);
  setMode(mode: MinimapMode): void;
  render(snapshot: WorldSnapshot, cameraViewport: { minCol: number; maxCol: number; minRow: number; maxRow: number }): void;
  screenToWorld(clientX: number, clientY: number, snapshot: WorldSnapshot): { wx: number; wy: number } | null;
}
// src/audio/soundEngine.ts:
export declare class SoundEngine {
  constructor(initialPrefs: AudioPrefs, onPrefsChanged: (prefs: AudioPrefs) => void);
  unlock(): void;
  getPrefs(): AudioPrefs;
  setPrefs(partial: Partial<AudioPrefs>): void;
  playUiClick(): void;
  playHoverTick(): void;
  consumeEvents(events: readonly SimEvent[], listenerX: number, halfViewCols: number): void;
  updateAmbience(snapshot: WorldSnapshot, dtSeconds: number, cameraX: number, cameraY: number): void;
  dispose(): void;
}

// ─── Wave 2A: Worker F (ui-ux) ──────────────────────────────────────────────
// src/ui/store.ts:    export class UiStore { ... }
// src/ui/hudShell.ts: export class HudShell {
//   constructor(rootEl: HTMLElement, content: ContentRegistries, store: UiStore, callbacks: HudActionCallbacks);
//   getGameCanvas(): HTMLCanvasElement;
//   getStageElement(): HTMLElement;
//   getMinimapCanvas(): HTMLCanvasElement;
//   applyViewport(profile: ViewportProfile, prefs: UserPrefs): void;
//   syncViewModel(vm: UiViewModel): void;
//   showToast(text: string, severity: 'info' | 'good' | 'warn'): void;
//   updateCursorChip(text: string | null, x: number, y: number): void;
//   navigateFocus(dir: 'up' | 'down' | 'left' | 'right' | 'confirm'): void;
//   dispose(): void;
// }
```

---

## 3. Data-Driven Content Registries & Mod Patch Pipeline (`src/content/`)

### 3.1 Registry Architecture (`src/content/registry.ts`)
- Built-in definitions register into 11 immutable `ContentTable<T>` tables: `biomes`, `resources`, `crops`, `recipes`, `buildings`, `jobs`, `traits`, `villagers`, `pets`, `enemies`, `shrines`, plus `progression` config.
- **4-Stage Boot Pipeline:**
  1. Core Registration + runtime validation via `src/core/schema.ts`.
  2. Optional Mod Manifest topological sort (`requires` / `loadAfter`).
  3. Selective JSON-path `ContentPatch` (`add` / `replace` / `remove`) re-validated against schema; invalid patches quarantine only the offending mod without crashing boot.
  4. `validateCrossReferences()` verifies every foreign key (`crop.biomeId`, `building.jobId`, `villager.preferredJob`, `villager.favoriteGift`, `shrine.rescuesVillagerId`, `shrine.unlocksPetId`, `recipe.inputs`, `job.workplaceBuildingId`) and recursively `deepFreeze()`s all tables.

### 3.2 Canonical Game Content Summary Tables

#### Biomes (`src/content/biomes.ts` — 8 Entries)
| BiomeId | Name | TerrainId | Reclaimed Ground / Accent | Fogged Base | Key Resources / Crops | Landmark |
| --- | --- | --- | --- | --- | --- | --- |
| `abyssal_ocean` | Abyssal Sea | `DEEP_OCEAN` / `SHALLOW_WATER` | `#121826` / `#3A5472` | `#0B0F1A` | Night Sea-Fog origin | Distant Foghorn Buoy |
| `whispering_pine_woods` | Whispering Pine Woods | `PINE_MOSS` | `#3D4A35` / `#B86B35` | `#23282E` | `timber`, pine stumps | `hollow_hearth_stump` |
| `pumpkin_patch_hollow` | Pumpkin Patch Hollow | `PUMPKIN_LOAM` (`+25%` crop growth) | `#5C542B` / `#D97A2B` | `#2C2B2E` | `cinder_pumpkin`, `bone_turnip` | `sun_gourd_shrine` |
| `misty_saltmarsh` | Misty Saltmarsh | `MARSH_BOG` | `#2E4742` / `#4DD4B0` | `#1B262B` | `wisp_berry`, bog peat | `forgotten_wishing_well` |
| `moonlit_graveyard` | Moonlit Graveyard | `GRAVEYARD_TURF` | `#363A47` / `#9D8CE8` | `#1D1F29` | `moonbloom`, `spectral_dust`, `stone` | `ancient_runed_waystone` |
| `cinder_orchard` | Cinder Orchard | `ORCHARD_FLOOR` | `#4F3331` / `#E85D3F` | `#282026` | `cinder_apple`, `timber` | `cinder_press_arbor` |
| `obsidian_crags` | Obsidian Basalt Crags | `BASALT_CRAG` / `CLIFF_ROCK` | `#36333D` / `#B85CFF` | `#1A1921` | `stone`, `witchstone` | `witchstone_bell_tower` |
| `haunted_shoals` | Haunted Shoals | `SHOALS_BEACH` | `#4E4A42` / `#6BD6D1` | `#1F272E` | `timber` (driftwood), `salt_lavender`, `sea_salt` | `old_ferry_pier`, `sunken_lighthouse_cape` |

#### Crops (`src/content/crops.ts` — 6 Entries)
| CropId | Growth Days | Seed Cost | Harvest Yield (Normal / 2× Watered) | Perennial | Unlock Biome |
| --- | :---: | :---: | --- | :---: | --- |
| `cinder_pumpkin` | 2 | `6✨` | `2 provisions, 8✨, 1 cinder_pumpkin` | No | `whispering_pine_woods` |
| `wisp_berry` | 2 | `8✨` | `2 provisions, 10✨, 1 wisp_berry` | No | `whispering_pine_woods` |
| `bone_turnip` | 1 | `5✨` | `2 provisions, 6✨, 1 bone_turnip` | No | `pumpkin_patch_hollow` |
| `moonbloom` | 3 | `16✨` | `1 provisions, 22✨, 1 moonbloom, 1 spectral_dust` | No | `moonlit_graveyard` |
| `cinder_apple` | 2 | `14✨` | `3 provisions, 14✨, 1 cinder_apple` | **Yes** (re-yields every 2d) | `cinder_orchard` |
| `salt_lavender` | 2 | `12✨` | `1 provisions, 16✨, 1 salt_lavender, 1 sea_salt` | No | `haunted_shoals` |

#### Buildings (`src/content/buildings.ts` — 24 Structures + 4 Cabin Tiers)
Exact stats match Design Research §3.5:
- **Civic (2):** `cabin_hearth` (`3×3`, T1→T4: HP `250/350/480/600`, fog radius `11/14/17/20`, Coziness `20/32/46/60`), `grand_lighthouse` (`3×3`, `80🪵 80🪨 200✨ 12🔮`, HP `1000`, Coziness `+100`, full-island Miasma banishment).
- **Homes (3):** `cozy_cottage` (`2×2`, `12🪵 4🪨`, 2→3 beds, Coziness `8→14`), `autumn_townhouse` (`2×3`, `24🪵 18🪨 25✨`, 4→5 beds, Coziness `18→28`), `pet_nook` (`1×1`, `8🪵 10✨`, cares for 3→6 pets, Coziness `10→18`).
- **Workplaces (7):** `lumber_mill` (`2×2`, 2–3 Woodcutters), `farmstead_shed` (`2×2`, 2 Farmers, 7×7 zone), `masons_yard` (`2×2`, 2 Masons), `tinkers_shed` (`2×2`, 2 Tinkers, 18-tile→island-wide auto-repair), `apothecary_hut` (`2×2`, 2 Apothecaries), `lantern_workshop` (`2×2`, 2 Lanternsmiths, Beacon Overbright), `hearth_bakery` (`3×2`, 2 Bakers, Tavern Lantern Night hub).
- **Fog & Defense (8):** `watchpost` (`2×2`, 2–3 Night Watch), `hearth_beacon` (`1×1`, `8🪵 6🪨 12✨`, fog radius `8`→`10` Overbright, T2 `11`), `lantern_spire` (`1×1`, `10🪵 12🪨 30✨ 2🔮`, fog radius `11`→`13` Overbright + anti-air beam), `candle_turret` (`1×1`, fast wax bolts), `jack_o_cannon` (`1×1`, AoE splash mortar), `bramble_snare` (`1×1`, walkable trap `moveCost = 3`, NOT `24`, slows & bleeds enemies), `salt_bell_ward` (`1×1`, sonic knockback + Sea-Fog tendril repel + shroud strip), `briar_wall` (`1×1`, auto-tiled fence/gate, finite flow cost `18`, T2 reflects thorns).
- **Decor (4):** `cobble_path` (`1×1`, `1🪨`, sets `TILE_FLAG_PATH` & `moveCost = 1` WITHOUT occupying `buildingAt[]` so it never blocks entities or draws combat aggro, `+30%` villager speed, `+0.5` Coziness), `pumpkin_lamp` (`1×1`, `2🪵 4✨`, `4` light radius, `+3` Coziness), `autumn_bench` (`1×1`, `4🪵 5✨`, functional sit/chat prop `+25%` bond rate, `+4` Coziness), `festival_banner` (`1×1`, `3🪵 8✨`, `+6` Coziness; 4+ near Tavern = Festive Square `+10` morale).

#### Enemies (`src/content/enemies.ts` — 8 Sea-Fog Silhouettes)
| EnemyId | Name | Min Night | Base HP | Speed | Damage | Special Mechanics | Ember Drop |
| --- | --- | :---: | :---: | :---: | :---: | --- | :---: |
| `fog_wisp` | Fog Wisp | 1 | 28 | 1.35 | 6 | Floating coastal mist spirit; `1.4×` dmg from Lantern Spire | `4✨` |
| `cinder_imp` | Cinder Imp | 1 | 38 | 1.50 | 8 | Nimble beach rusher; prioritizes nearest fence or beacon | `5✨` |
| `briar_stalker` | Briar Stalker | 3 | 72 | 1.65 | 12 | Fast thorny prowler; bonus damage vs `briar_wall`, countered by `bramble_snare` & Wisp | `8✨` |
| `bog_wraith` | Bog Wraith | 5 | 52 | 1.45 | 11 | **Flying** + initial **Stealth** (unstealthed by Lantern Spire, Salt-Bell, or Wisp bark) | `11✨` |
| `saltbone_raider` | Saltbone Raider | 7 | 150 | 0.95 | 18 | Heavy barnacled buccaneer tank; breaches walls steadily | `15✨` |
| `dread_lantern` | Dread Lantern | 9 | 95 | 1.15 | 10 | **Flying** + **Chill Shroud** (dims Beacons within `4.5` tiles by `-2` radius until stunned/killed!) | `18✨` |
| `hollow_shambler` | Hollow Shambler | 12 | 275 | 0.72 | 28 | Hulking siege brute; hurls `brine_boulder` at range `3.5` tiles | `26✨` |
| `brine_herald` | Brine Leviathan Herald | 10 *(Boss)* | 540 | 0.68 | 34 | **Boss:** Trails live Sea-Fog (`+0.35`), summons 2 `fog_wisp`s every 6.5s | `75✨ + 2🔮` |

#### Villagers, Jobs, Pets & Shrines
- **8 Jobs (`src/content/jobs.ts`):** `woodcutter`, `pumpkin_farmer`, `stone_mason`, `tinker_carpenter`, `apothecary`, `lanternsmith`, `night_watch`, `baker_innkeeper`. Preferred Job grants `+20%` speed & `+4` daily friendship.
- **12 Signature Villagers (`src/content/villagers.ts`):** `barnaby_oak`, `pippa_gourd`, `gideon_cog`, `maren_wisp`, `bram_hearth`, `vesper_thorn`, `corvus_watch`, `petra_slate`, `fiona_tide`, `toby_wick`, `hazel_bramble`, `orion_bell` (each with exact traits, favorite gift, arrival trigger, and 3-Heart Town Perk from Design Research §4.4), plus deterministic procedural ferry newcomers up to pop cap `18`.
- **6 Pets (`src/content/pets.ts`):** `bramble_cat` (Day 1 starter), `wisp_pup` (Waystone), `poe_raven` (1st Lantern Spire), `pip_toad` (Wishing Well), `ember_fox` (Cinder Press Arbor), `pipistrelle_bat` (Witchstone Bell-Tower).
- **8 Shrines/Landmarks (`src/content/shrines.ts`):** 6 Biome Shrines + `old_ferry_pier` + `sunken_lighthouse_cape`.

---

## 4. Worldgen, Dual Fog & Large-Map Pathfinding Specifications (`src/world/`)

### 4.1 Deterministic 6-Pass Procedural Island Generator (`src/world/islandGen.ts`)
Input: `WorldConfig { seed, width, height, generatorVersion: 3 }`. Domain-isolated `sfc32` streams (`terrain`, `biome`, `landmark`, `flora`). Target runtime: **`<= 30 ms`** on `80×80` / `96×96`.

1. **Pass 1 — Warped Elevation, Radial Moat, Moisture & Spookiness:**
   - 2D OpenSimplex2S FBM (4 octaves) with domain warp (`warpFreq = 0.025`, `warpAmp = width * 0.09`).
   - 3-to-5 lobe harmonic angular modulation `1 + 0.14*cos(3θ+φ1) + 0.09*sin(5θ+φ2)` for natural coves/peninsulas.
   - Steep outer moat clamp guaranteeing `terrainId = DEEP_OCEAN` (`elevation < 0.18`) for all tiles within `>= 5` tiles of all 4 map borders.
   - `spookiness` combines radial distance from center + 2-octave low-freq noise (cozy inner woods → wild gothic outer capes).
2. **Pass 2 — Guaranteed Cozy Cabin Clearing (`whispering_pine_woods`):**
   - Select highest-scoring plateau within central `12×12` window; smoothly blend elevation over `r <= 9` toward `0.50` (`PINE_MOSS`).
   - Place `cabinAnchor` (`3×3`) + clear `5×5` porch/garden apron + 2 starter tilled plots (1 pre-planted ripe `cinder_pumpkin` on Day 1 `lone_cabin`).
   - Guarantee starter resource ring (`r = 4.5..9.5`): `>= 6` `pine_tree`, `>= 4` `stone_boulder`, `>= 2` `bramble_patch`.
3. **Pass 3 — Flood-Fill Connectivity & Auto-Bridging:**
   - `Int32Array` BFS from `porchCoord` across all walkable land (`terrainId >= 2 && terrainId <= 8`).
   - Disconnected islets `< 12` tiles submerge to `SHALLOW_WATER` sea-stacks.
   - Disconnected peninsulas `>= 12` tiles are joined to the main component via a 3-tile-wide `SHOALS_BEACH` sandy causeway along shortest segment. Guarantee `>= 98%` land connectivity.
4. **Pass 4 — Concentric Biome Guarantees & Coastal Distance BFS:**
   - Multi-source BFS from ocean tiles populates `coastalDist: Uint8Array`.
   - Enforce Ring 1 adjacency (`r = 12..24`) for `pumpkin_patch_hollow` & `misty_saltmarsh`, Ring 2 quotas (`>= 120` tiles each on `64×64`, `>= 180` on `80×80+`) for `moonlit_graveyard`, `cinder_orchard`, `obsidian_crags`, and coastal ring `haunted_shoals`.
5. **Pass 5 — Bridson Poisson-Disc Shrines & Flora:**
   - Place all 6 inland Biome Shrines inside matching biomes (`minDist >= 12`, `hollow_hearth_stump` guaranteed `12..17` tiles from Cabin so Day 1 players spot its soft glow through the Miasma!).
   - Snap `old_ferry_pier` and `sunken_lighthouse_cape` onto opposite `haunted_shoals` beach promontories adjacent to `SHALLOW_WATER`.
   - Scatter biome obstacles via Bridson Poisson-disc (`minDist = 3.2`) never blocking 1-tile corridors or shrine aprons.
6. **Pass 6 — Initial Fog, Auto-Tile Masks & Invariant Verification:**
   - Set `islandMiasma = 1.0` everywhere, then stamp initial Cabin T1 Safe Haven (`radius = 11` for `lone_cabin`, `16` for `quick_hamlet`) setting `islandMiasma = 0` & `TILE_FLAG_RECLAIMED_EVER`.
   - Precompute `dualShoreMask` (`(width+1)*(height+1)`) and initial `moveCost` array.

### 4.2 Dual-Field Fog Rules (`src/world/fogField.ts`)
- **Layer A (`islandMiasma`):** Permanent territory reclamation. When `wardStrength[idx] >= 0.35`, `islandMiasma[idx]` erodes at `-0.55/s` toward `0`, setting `TILE_FLAG_RECLAIMED_EVER`. Once reclaimed, `islandMiasma` NEVER returns even if Overbright fuel runs dry (Cozy Monotonicity Invariant).
- **Daisy-Chaining (`isWithinSafeHavenChain`):** `hearth_beacon` and `lantern_spire` may be placed on any walkable land tile within Chebyshev/Euclidean distance `<= 3.5` of any tile where `islandMiasma < 0.35`.
- **Layer B (`seaFogCurr` / `seaFogNext` @ `4 Hz`):**
  - On `dusk`/`night` (when `!peacefulMode`): Ocean tiles (`DEEP_OCEAN | SHALLOW_WATER`) inject `seaFog = nightIntensity` (`0.85` standard, `1.0` on `sea_squall`/`blood_moon`). Each land tile diffuses from 4 neighbors with inward bias along `coastalDist` gradient minus `wardStrength[idx] * 0.42 * dtFog`.
  - On `peacefulMode`: Ocean tiles keep gentle decorative coastal mist (`0.45`) with zero inland diffusion (`seaFog` clamped to `0` on land).
  - On `dawn_summary`/`day`: Ocean source shuts off and sunlight dissipates land `seaFog` at `-0.35/s` (reset to `0` by Dawn roll-up).

### 4.3 Dual Pathfinding (`src/world/flowField.ts` & `src/world/pathfinding.ts`)
- **Night Enemies (`FlowField`):** Dial's 32-bucket $O(V + E)$ Dijkstra over `moveCost` (`1` path, `2` grass, `3` beach/crag, `4` bog, `18` `briar_wall`, `24` destructible building, `255` ocean/cliff). Multi-goal seeded with Cabin (`0`) and outer Beacons/Towers (`4`). Rebuilt at most at `15 Hz` (`tick % 4 === 0 && flowFieldDirty`).
- **Daytime Villagers & Pets (`TimeSlicedAStar` + `ReservationManager`):** Epoch-stamped typed arrays (`gScore`, `fScore`, `cameFrom`, `closedEpoch`), hard cap `<= 250` node expansions/tick (`< 0.25 ms`), 256-entry LRU cache keyed by `(startIdx, goalIdx, navVersion)`. Villagers treat `briar_wall` gates and `cobble_path` as preferred (`cost = 1`) and stay inside reclaimed safe territory (`islandMiasma < 0.45`). `ReservationManager` atomically reserves trees/crops/ruins with TTL expiry.

---

## 5. Simulation Cadences, Life-Sim & Combat Mechanics (`src/sim/`)

### 5.1 Staggered Fixed-Timestep Pipeline & Phase Orchestration (`src/sim/engine.ts`)
`SimulationEngine` (`engine.ts`) is the **sole phase-transition orchestrator** across `sim-town` and `sim-combat`:
- `day → dusk` (on `stepTime === 'to_dusk'` or `RING_DUSK_BELL`): transitions to `dusk`, calls `buildWaveForecast` if missing, emits `phase:changed`.
- `dusk → night` (on `stepTime === 'to_night'`): if `peacefulMode` or `buffs.festivalActiveTonight`, resolves straight to Dawn via `resolveDawn(..., true)`; otherwise sets `phase = 'night'` and calls `startNightWave`.
- `night → dawn_summary` (when all wave enemies cleared or Cabin HP reaches 0): calls `resolveDawn(state, content, bus, survived)` (which runs `stepFarmingDaily`, Tinker auto-repair, visitor checks, and populates `lastDawnSummary`).
- `dawn_summary → day` (on `DISMISS_DAWN_SUMMARY`): calls `dismissDawnSummary`, `onDayStart`, and `buildWaveForecast`.

Every fixed tick (`FIXED_DT = 1 / 60`):
1. Drain queued `GameCommand`s in deterministic `(tick, seq)` order.
2. Rebuild zero-alloc `SpatialHashGrid` (`maxAgents >= 1024`) from active `enemies`, `villagers`, `pets`.
3. `60 Hz`: `stepTime` (handling returned `PhaseTransitionSignal`), `stepCombat`, `stepPets`, `stepBuildingAutoRepair`, `world.stepPathfindingBudget(250)`, `world.tickReservations()`, smooth villager movement interpolation (`prevX/Y = x/y`).
4. `≤ 15 Hz` (`tick % 4 === 0`): If `flowFieldDirty`, rebuild `FlowField`.
5. `6 Hz` (`tick % 10 === slot`): Staggered villager AI & job task decisions (`villager.id % 10 === slot`; skips enqueueing A* if `villager.pendingPath?.status === 'pending'`).
6. **`4 Hz` (`tick % 15 === 0`):** Run BOTH `erodeIslandMiasma` AND `stepSeaFogDiffusion` strictly at `4 Hz` (`dtFog = 0.25`) inside `stepFog(..., runDiffusionTick = true)` (NEVER 60 Hz!).
7. `1 Hz` (`tick % 60 === 0`): `stepSchedules`, `stepEconomy1Hz`, `stepRelationships1Hz`, `stepProgression1Hz`, `stepOnboarding` (refreshing `cachedOnboardingPointer`). Also rebuild `cachedStaticLights` ONLY when `lightsDirty || wardFieldDirty`.

### 5.2 Life-Sim & Combat Key Formulas
- **Town Coziness (`0..5★`):** `sum(building.coziness) + 0.5 * pathTiles + sum(villagerMoodBonus) + sum(petStarBonus) + festiveSquareBonus`. Star thresholds: `1★=35`, `2★=95`, `3★=185`, `4★=300`, `5★=450`.
- **Ferry Newcomers:** At Dawn, if `ferryPierRestored` (or Tier 1 trail arrival for first 3 villagers) AND `popBeds > villagers.size` AND `villagers.size < popCap` AND `cozinessScore >= nextCozinessThreshold`, push 1 `PendingVisitor` (max 2 queued) and emit `'villager:visitorArrived'`.
- **Lantern Nights:** Every 4th day (`day % 4 === 0`) when at least one `hearth_bakery` exists (or triggered by `harvest_feast`), Dusk hosts a Lantern Night (`2×` Villager↔Villager bond rate, `+12` social & morale).
- **Dawn Auto-Repair:** Each assigned `tinker_carpenter` repairs `ruined` and damaged buildings at Dawn for `50%` timber/stone cost (further `-25%` with Gideon's 3-Heart perk or T2 Master Workshop; free if player clicks `[🔧 Repair]` manually!).
- **Wave Scaling:** Total wave budget scales smoothly with `day`, `reclaimedPct`, `difficulty` (`0.6×` Cozy Breeze, `1.0×` Standard, `1.35×` Spooky Challenge), and `moonModifier`. Spawns strictly on tiles from `findCoastalSpawnTiles(0.45, 0.25)` so enemies ALWAYS emerge from visible creeping Sea-Fog outside the Safe Haven Perimeter!

---

## 6. Persistence, Compression & Lossless `v1 → v2 → v3` Migration (`src/persistence/`)

### 6.1 Seed + Sparse Delta Schema (`src/persistence/schema.ts` & `codec.ts`)
- **Storage Keys:**
  - Primary v3: `hollow_hearth_save_v3` (IndexedDB `hollow-hearth-db` store `saves` with `slot_active` + `slot_backup`, mirrored/fallback to `localStorage`).
  - Legacy detection: `hollow_hearth_save_v2`, `hollow_hearth_save_v1`.
  - Pre-migration safety backup: `hollow_hearth_legacy_backup`.
- **Portable Save Code Envelopes:**
  - Compressed (default): `HH3.<crc32_8hex>.<base64url(deflate-raw(utf8(json)))>` (`~1.5–4.5 KB` for Day 30 `80×80` island!).
  - Uncompressed fallback (when `CompressionStream` unavailable): `HH3U.<crc32_8hex>.<base64url(utf8(json))>`.
  - Legacy imports transparently accepted: `HH2:...`, `HH1:...`, raw JSON (`version: 1 | 2 | 3`).
- **`SavePayloadV3` Compact Fields:**
  - `version: 3`, `worldConfig: { seed, width, height, generatorVersion: 3 }`, `rngSimState: [a,b,c,d]`, `tick`, `day`, `phase`, `clockHour`, `difficulty`, `peacefulMode`, `moonModifier`, `wallet`, `seeds`, `selectedSeed`, `cabinWarmth`, `lighthouseLit`, `ferryPierRestored`, `buffs`, `onboarding`, `stats`, `lastDawnSummary`.
  - **Compact World Deltas:**
    - `reclaimedRle: string` (run-length encoded bitset of `islandMiasma < 0.35`, `< 300` bytes!)
    - `tileFlagDeltas: Array<[idx: number, flags: number]>` (only tilled/watered/path tiles!)
    - `clearedObstacleTiles: number[]` (only tile indices whose initial procedural obstacle was cleared!)
    - `addedObstacles: Array<[tx: number, ty: number, kind: ObstacleKind, hp: number]>` (e.g. Woodcutter-replanted saplings)
  - **Structured Entities:** `buildings[]`, `crops[]`, `shrines[]`, `villagers[]`, `pendingVisitors[]`, `pets[]`, `enemies[]`, `projectiles[]`, `drops[]`, `waveQueue[]`.

### 6.2 Exact Lossless `v1 → v2 → v3` Migration Contract (`src/persistence/migrations.ts`)
1. **Self-Contained Legacy Validators (Zero Dependency on Deleted `src/game/*`):** `src/persistence/schema.ts` & `migrations.ts` define self-contained `LegacyV1State` (`9×11`) and `LegacyV2State` (`19×15`) validators and translate v1→v2 interior data cleanly into `migrateV2ToV3` without importing any legacy code.
2. **Stage B (`v2 → v3`):**
   - Validates `LegacyV2State` strictly (rejecting corrupt/negative/NaN/out-of-range inputs with `null`).
   - Seeds a deterministic `80×80` Rev 3.0 island from `seed = "LEGACY-" + ((v2.rngState >>> 0).toString(36).toUpperCase())` via injected `WorldGeneratorFn`.
   - **Cabin & Safe Haven:** Sets `cabin_hearth` level to `v2.cabin.level` (`1..4`), scales `hp` proportionally and clamps `>= Math.ceil(v3MaxHp * 0.5)` so mid-defeat saves recover safely, copies `warmth`, and stamps initial Safe Haven radius `11 + (level - 1) * 3`.
   - **Resources, Pantry, Seeds, Buffs & Telemetry (100% Preserved):**
     - `wood → timber`, `stone → stone`, `embers → embers`.
     - `pumpkins → cinder_pumpkin` (+ `2 * pumpkins` `provisions`), `ghostberries → wisp_berry` (+ `2 * ghostberries` `provisions`), `boneturnips → bone_turnip` (+ `2 * boneturnips` `provisions`), `moonblooms → moonbloom` (+ `1 * moonblooms` `provisions`).
     - `seeds`: `pumpkin → cinder_pumpkin`, `wispberry → wisp_berry`, `boneturnip → bone_turnip`, `moonbloom → moonbloom`.
     - `buffs`: `ciderBuff → ciderDaysLeft = 1`, `incenseBuff → incenseNightsLeft = 1`, `catZoomies → petZoomies = true`.
     - Explicitly preserves `nextEntityId` (`Math.max(state.nextEntityId, v2.nextEntityId)`), `day`, `totalNightsSurvived`, `totalMonstersDefeated`, and `trophyUnlocked`.
   - **Relative Coordinate Translation (`3×2 → 3×3` Cabin Shift):** For every tile in v2 (`19×15`, cabin center `(9, 7)`), computes `dx = col - 9`, `dy = row - 7`, and shifts south-of-cabin placements by `+1` (`targetY = v3CabinCenterY + dy + (dy >= 1 ? 1 : 0)`) so v2's starter crops at row 8 (`dy = +1`) sit neatly in front of v3's `3×3` cabin porch instead of colliding with its bottom row! Any remaining collision spiral-searches nearest open tile within `r <= 6`, or refunds 100% build cost into `wallet`.
     - Structures: `candle → candle_turret`, `pumpkin_cannon → jack_o_cannon`, `bramble_snare → bramble_snare`, `lantern_spire → lantern_spire`, `salt_bell → salt_bell_ward`, `fence → briar_wall`, `torch → hearth_beacon` (first 2, then `pumpkin_lamp`), `scarecrow → pumpkin_lamp` + `10✨`. Level 3 v2 towers map to Level 2 + `+20✨, +8🪵, +8🪨` refund.
     - Crops: mapped to v3 `CropId` with `growth`, `watered`, `wateredBonus`, and `TILE_FLAG_TILLED` preserved.
   - **Landmarks & Bramble:** Each restored v2 landmark grants a *Legacy Pioneer Boon* (`+20🪵, +15🪨, +35✨, +1🔮`); restored `hollow_stump` auto-rescues `barnaby_oak`; restored `wishing_well` unlocks `pip_toad`. `v2.cat` hydrates `pets['bramble_cat']` with `pettedToday` and veteran affection `Math.min(500, 100 + totalNightsSurvived * 25)`.
   - **Mid-Night & Reset Safety:** If `v2.phase === 'night'`, collects any ground `drops` directly into `wallet` and transitions safely to Day `v2.day` morning (`clockHour = 8.0`). If `v2.phase === 'dawn_summary'`, preserves `dawn_summary` with migrated `DawnSummary`. `SaveManager.clearActive()` removes v3 AND legacy `hollow_hearth_save_v2`/`v1` keys so Reset Homestead never re-migrates on reload. `DecompressionStream` calls are fully wrapped in stream-error `try/catch` so hostile bytes safely return `null`.
   - **Veteran Onboarding:** `v2.day > 1 || v2.totalNightsSurvived > 0 || v2.onboarding.step === 'complete'` marks Rev 3.0 onboarding complete automatically.

---

## 7. Platform, Multi-OLED Responsive & Audio Specifications (`src/platform/`, `src/render/`, `src/audio/`, `src/ui/`)

### 7.1 Multi-OLED 5-Profile Viewport & CSS Contract (`src/platform/viewport.ts` & `src/ui/styles/responsive.css`)
Preserves **100%** of Rev 2.0's proven Multi-OLED scaling while adding 10-foot Gamepad navigation:

| Profile | Detection Rule | `--ui-scale` (`Auto`) | `--hud-inset-x` / Safe Area | Canvas Buffer / DPR Cap | Layout & Input Rules |
| --- | --- | :---: | --- | --- | --- |
| **Desktop Standard** | `w >= 900 && h >= 560` | `1.0` (`1.1` at 1080p, `1.3` at 1440p+) | `12px` | `<= 4096px`, `<= 8.5M px`, DPR `<= 3` | Floating top pods, centered 5-tab Build Dock, `360px` Right Drawer, bottom-right Minimap |
| **32:9 Super-Ultrawide** | `w >= 2400 && w / h > 2.0` | `1.3` | `max(12px, (100vw - 1920px) / 2)` | `<= 4096px` or `5120×1440` (`7.37M px` fits `<= 8.5M`!) — allow `maxEdge = 5120` when `pixels <= 8_500_000`! | Edge-to-edge procedural ocean & island; HUD centered in ergonomic `1920px` safe zone |
| **4K OLED TV (10-Foot)** | `w >= 3200 && h >= 1800 && w / h <= 2.0` | **`1.6`** | `max(36px, (100vw - 3400px) / 2)` | `<= 4096px`, `<= 8.5M px` | High-contrast amber Gamepad focus ring, D-pad Drawer nav, L-stick pan/cursor, R-stick zoom |
| **Hybrid Touch Laptop** | Desktop class + `.is-touch-input` | `1.0–1.3` | `12px` | `<= 8.5M px` | Dynamic `pointerType` switch (`700ms` mouse hysteresis), `44px+` targets, trackpad `ctrlKey` pinch + 2-finger pan |
| **Mobile Portrait** | `(w < 900 && h >= 560) \|\| w < 560` | `1.0` | `env(safe-area-inset-*)` 4 sides | Coarse DPR `<= 2.25`, `mobile-crisp` 768² chunks | `100dvh`, `48dp` thumb dock, Bottom Sheets (`70dvh`), collapsible Mini-Radar |
| **Mobile Compact Landscape** | `h < 560 && w >= 560` | `1.0` | `env(safe-area-inset-*)` 4 sides | Coarse DPR `<= 2.25` | `> 72%` unobstructed vertical playfield, compact single-row dock, zero pod overlap |

*(Note: Setting `maxEdge = 5120` while keeping `maxPixels = 8_500_000` preserves crisp 1:1 native rendering on `5120×1440` 32:9 OLEDs (`7.37M px`) while capping 4K `3840×2160` (`8.29M px`) cleanly at `1×` native resolution!)*

### 7.2 Renderer 6-Pass Pipeline (`src/render/renderer.ts`)
1. **Pass 1 (`ChunkTerrainCache`):** `alpha: false` canvas context. Blit only frustum-visible `16×16` chunks (`6–20` `drawImage` calls). LRU cap: `24` chunks mobile (`768²`), `36` chunks desktop (`1024²`). Rebuild max `2` dirty chunks/frame.
2. **Pass 2 (`WorldRenderer`):** Animated `abyssal_ocean` wave shimmer & beach foam, crops, cobble path sheen, daytime coastal Wave Forecast arrows, and interactive build ghost + live Safe Haven radius & tower range preview (O(1) grid lookups — ZERO Dijkstra calls!).
3. **Pass 3 (`EntityRenderer`):** Allocation-free pre-allocated Y-sort array rendering alpha-interpolated buildings/ruins, shrines, obstacles, villagers (with job hats & overhead speech/mood icons), pets, enemies, projectiles, and drops.
4. **Pass 4 (`LightingRenderer`):** `0.25×` offscreen night veil + 4 pre-baked radial glow sprite cutouts (`destination-out`) + additive blooms + cottage window spills + rotating Grand Lighthouse beam.
5. **Pass 5 (`FogRenderer`):** `2 px/tile` world-space fog canvas updated at `4 Hz` via `Uint32Array` (`islandMiasma` deep lavender-charcoal + `seaFogCurr` eerie sea-teal), bilinear-upscaled + seamless `256×256` counter-drifting mist wisp pattern + glowing horizon Shrine silhouettes peeking through Miasma.
6. **Pass 6 (`ParticleRenderer` & Diegetic Overlays):** `1,024`-slot `Float32Array` viewport-culled particles (leaves, fireflies, smoke, sea-spray, sparks, hearts, floating text) + off-screen threat chevrons + onboarding world pointer.

### 7.3 Audio Engine Parity & Upgrades (`src/audio/soundEngine.ts`)
- Preserves Rev 2.0's warm kalimba Day phrases, 3/4 D-harmonic-minor celesta/pizzicato Night waltz, Dawn Maj7 arpeggio, master DynamicsCompressor, stereo warmth delay, 7 stereo pan buckets, breeze & hearth crackle beds.
- **Fixes Rev 2.0 bugs:** Consumes `'crop:harvested'` (`ev.doubled` triggers 4th harmonic chime) and `'dawn:resolved'` (`ev.survived` selects triumphant vs gentle recovery cadence).
- **Rev 3.0 additions:** Ocean surf noise bed (proximity-attenuated to coastline), Sea-Fog dusk horn & ambient hum, Lantern Bell ritual toll, Fog pushback sparkle, Shrine harp fanfare, Villager chatter blips, Bond chime, 6 distinct Pet cues, Grand Lighthouse sunrise fanfare.
- Reads/writes `AudioPrefs` exclusively via `IPlatformAdapter` (migrating legacy `hollow_hearth_audio_v2` / `v1`).

---

## 8. Performance Budgets & Verification Acceptance Criteria

| Gate / Metric | Target Budget | Verification Method |
| --- | --- | --- |
| TypeScript Strict Check | `0` errors (`strict`, `noUnusedLocals`, `noUnusedParameters`) | `npm run typecheck` |
| Headless Layer Boundary | `0` DOM / Canvas / `Math.random` refs in `core/content/world/sim/persistence` | `tests/architecture-and-content.test.ts` |
| Registry Cross-References | `0` dangling foreign keys; mod patch quarantine tested | `tests/architecture-and-content.test.ts` |
| Worldgen (`80×80` / `96×96`) | `<= 35 ms` avg; 100% invariants across 100+ random seeds | `tests/worldgen.test.ts` |
| Flow Field Rebuild (`96×96`) | `<= 1.2 ms`; zero per-frame build-mode calls | `tests/pathfinding-and-fog.test.ts` |
| Fixed Sim Tick (`60 Hz`) | `<= 2.5 ms` avg w/ 18 villagers, 6 pets, 60 enemies | `tests/balance-soak.test.ts` |
| Replay Determinism | Bitwise-identical `computeStateChecksum()` across 5 full Day/Night cycles | `tests/sim-combat.test.ts` |
| Portable Save Code (`HH3.`) | `<= 8 KB` compressed for Day-30 `80×80` island; lossless `v1→v2→v3` | `tests/persistence-v3.test.ts` |
| Production Bundle & PWA | `npm run build` exits `0`, `public/sw.js` at `hollow-hearth-v3` | `npm run build` |
| Live Chrome Multi-Viewport QA | `0` console/page errors, `0` HUD overlaps across `1280×800`, `5120×1440`, `3840×2160`, `412×915`, `915×412` | Headless Chrome / Playwright visual & telemetry check |
