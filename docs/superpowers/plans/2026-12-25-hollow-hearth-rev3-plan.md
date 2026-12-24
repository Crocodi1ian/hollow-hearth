# Hollow Hearth Rev 3.0 — Parallel Implementation & Verification Plan

**Date:** 2026-12-25  
**Author:** Principal Game Architect (`architect`)  
**Master Specification:** [2026-12-25-hollow-hearth-rev3-master-spec.md](../specs/2026-12-25-hollow-hearth-rev3-master-spec.md)  
**Execution Strategy:** 3-Wave Strictly Disjoint Multi-Agent Pipeline (Zero File Collisions, Zero Cross-Worker Compile Dependencies in Wave 2)

---

## 1. Execution Overview & Dependency Waves

```mermaid
flowchart TD
    W1["WAVE 1: Foundation, Contracts & Registries\n(1 Worker: foundation)\nRemoves Rev 2.0 monoliths, builds src/core/*,\nsrc/content/*, src/world/types.ts, src/sim/state.ts,\nsrc/platform/types.ts + architecture tests"]

    W2A["WAVE 2 — Worker A (world-eng)\nsrc/world/* + worldgen/fog/path tests"]
    W2B["WAVE 2 — Worker B (sim-town)\nsrc/sim/systems/{time,farming,building,\neconomy,villager,schedule,relationship,\npet,onboarding,progression}System.ts"]
    W2C["WAVE 2 — Worker C (sim-combat)\nsrc/sim/systems/{fog,combat,wave}System.ts\n+ src/sim/engine.ts + combat/fog tests"]
    W2D["WAVE 2 — Worker D (platform-save)\nsrc/persistence/* + src/platform/*\n+ v1->v2->v3 migration & codec tests"]
    W2E["WAVE 2 — Worker E (render-audio)\nsrc/render/* + src/audio/soundEngine.ts\n+ palette/camera/audio unit tests"]
    W2F["WAVE 2 — Worker F (ui-ux)\nsrc/ui/* + src/ui/styles/*\n+ index.html + public/sw.js"]

    W3["WAVE 3: Integration, Soak & Live Multi-OLED QA\n(integrator + qa-verifier)\nMerge Wave 2 branches, wire src/app/*,\nrun 30-day soak + perf budgets + live Chrome\nacross 5 OLED viewports"]

    W1 --> W2A
    W1 --> W2B
    W1 --> W2C
    W1 --> W2D
    W1 --> W2E
    W1 --> W2F

    W2A --> W3
    W2B --> W3
    W2C --> W3
    W2D --> W3
    W2E --> W3
    W2F --> W3
```

### Why Wave 2 Has ZERO Cross-Worker Collisions or Compile Blockers
1. **Wave 1 lands and passes `npm run typecheck && npm test` BEFORE Wave 2 spawns**, establishing every shared ID, entity struct, `IWorldState`, `SimSystemBundle`, `WorldSnapshot`, `UiViewModel`, `SimEventMap`, `GameCommand`, `IPlatformAdapter`, `ViewportProfile`, and `createFlatTestWorld()`.
2. **Every Wave 2 worker imports ONLY from Wave 1 files** (`src/core/*`, `src/content/*`, `src/world/types.ts`, `src/sim/state.ts`, `src/platform/types.ts`). Zero Wave 2 worker imports from another Wave 2 worker!
3. **Every Wave 2 worker owns a 100% disjoint file set** — can execute simultaneously using `workspace:"share"` (or direct workspace edits) with zero merge conflicts.
4. **Wave 3** wires the thin composition root `src/app/{bootstrap,gameController,main}.ts` against the locked Section 2.8 signatures, runs full end-to-end integration tests, Monte Carlo soak tests, and live Chrome visual/DOM/perf QA across all 5 OLED viewport profiles.

---

## 2. Exact File Ownership Matrix (Zero Overlap Guaranteed)

| Wave | Worker Roster Name | Owned Files (Exclusive Write Scope) | Forbidden Files | Verification Gate Before Reporting `[done]` |
| :---: | :--- | :--- | :--- | :--- |
| **1** | `foundation` | **Delete legacy Rev 2.0:** `src/game/*`, `src/main.ts`, `src/render/*`, `src/audio/soundEngine.ts`, `src/ui/*`, legacy `tests/*.test.ts` (**preserve `src/vite-env.d.ts`!**)<br>**Create Wave 1:**<br>• `src/core/{types,prng,events,commands,clock,spatialHash,schema}.ts`<br>• `src/content/{registry,biomes,resources,crops,recipes,buildings,jobs,villagers,pets,enemies,shrines,progression,index}.ts`<br>• `src/world/types.ts`<br>• `src/sim/state.ts`<br>• `src/platform/types.ts` (incl. `ICamera2D`, `IGameRenderer`, `IUiStore`)<br>• `tests/architecture-and-content.test.ts` | `src/vite-env.d.ts`, `docs/*`, `vite.config.ts`, `public/*` | `npm run typecheck` (`0` errors) + `vitest run tests/architecture-and-content.test.ts` (passes headless boundary scan, schema validation, 0 dangling cross-refs, mod patch quarantine, `deepFreeze`, `sfc32` determinism, `SpatialHashGrid` 1024+ capacity). |
| **2** | `world-eng` | • `src/world/noise.ts`<br>• `src/world/biomes.ts`<br>• `src/world/islandGen.ts`<br>• `src/world/autotile.ts`<br>• `src/world/fogField.ts`<br>• `src/world/flowField.ts`<br>• `src/world/pathfinding.ts`<br>• `src/world/worldState.ts`<br>• `tests/worldgen.test.ts`<br>• `tests/pathfinding-and-fog.test.ts` | Everything outside `src/world/*` (except do NOT alter `src/world/types.ts`!) and its 2 test files | `npm run typecheck` + `vitest run tests/worldgen.test.ts tests/pathfinding-and-fog.test.ts` (100+ seeded islands `64/80/96` pass moat, cabin clearing, >=98% BFS connectivity, 7 biome quotas, 8 shrine placements, <=35ms gen, <=1.2ms flow rebuild, A* budget & reservations, dual fog monotonicity). |
| **2** | `sim-town` | • `src/sim/systems/timeSystem.ts`<br>• `src/sim/systems/farmingSystem.ts`<br>• `src/sim/systems/buildingSystem.ts`<br>• `src/sim/systems/economySystem.ts`<br>• `src/sim/systems/villagerSystem.ts`<br>• `src/sim/systems/scheduleSystem.ts`<br>• `src/sim/systems/relationshipSystem.ts`<br>• `src/sim/systems/petSystem.ts`<br>• `src/sim/systems/onboardingSystem.ts`<br>• `src/sim/systems/progressionSystem.ts`<br>• `tests/sim-town.test.ts`<br>• `tests/villagers-pets.test.ts` | `src/sim/state.ts`, `src/sim/engine.ts`, `src/sim/systems/{fog,combat,wave}System.ts`, all other dirs | `npm run typecheck` + `vitest run tests/sim-town.test.ts tests/villagers-pets.test.ts` (verifies 0-energy farming + `doubled` event, building/auto-repair/ruins, 8 jobs, 6-block circadian schedules, 5-Heart bonds + Villager↔Villager bonds + Lantern Nights, 6 pets + Pet Nook auto-care, Shrines + Lighthouse climax, onboarding + Quick Hamlet). |
| **2** | `sim-combat` | • `src/sim/systems/fogSystem.ts`<br>• `src/sim/systems/combatSystem.ts`<br>• `src/sim/systems/waveSystem.ts`<br>• `src/sim/engine.ts`<br>• `tests/sim-combat.test.ts`<br>• `tests/fog-reclamation.test.ts` | `src/sim/state.ts`, Worker B's 10 system files, all other dirs | `npm run typecheck` + `vitest run tests/sim-combat.test.ts tests/fog-reclamation.test.ts` (verifies `SimulationEngine` command dispatch & staggered 60/15/6/4/1Hz pipeline, deterministic replay checksum, all 8 enemies including Dread Lantern beacon-dimming & Brine Herald fog-trailing, Salt-Bell shroud strip, Night Watch manning, zero-death villager retreat & BatteredRuin fallback). |
| **2** | `platform-save` | • `src/persistence/schema.ts`<br>• `src/persistence/codec.ts`<br>• `src/persistence/migrations.ts`<br>• `src/persistence/saveManager.ts`<br>• `src/platform/viewport.ts`<br>• `src/platform/webAdapter.ts`<br>• `src/platform/inputManager.ts`<br>• `tests/persistence-v3.test.ts`<br>• `tests/viewport-and-input.test.ts` | `src/platform/types.ts`, all other dirs | `npm run typecheck` + `vitest run tests/persistence-v3.test.ts tests/viewport-and-input.test.ts` (verifies v1→v2→v3 lossless migration with Rev 1/Rev 2 golden fixtures, mid-night migration safety, `HH3.` deflate-raw + CRC32 + `HH3U.` + `HH2:` + `HH1:` + corrupt fuzzing, `<=8 KB` Day-30 code, all 5 OLED viewport profiles & Gamepad deadzones). |
| **2** | `render-audio` | • `src/render/palette.ts`<br>• `src/render/camera.ts`<br>• `src/render/chunkCache.ts`<br>• `src/render/spriteAtlas.ts` + optional `src/render/sprites/*` sub-modules<br>• `src/render/worldRenderer.ts`<br>• `src/render/entityRenderer.ts`<br>• `src/render/fogRenderer.ts`<br>• `src/render/lightingRenderer.ts`<br>• `src/render/particleRenderer.ts`<br>• `src/render/minimapRenderer.ts`<br>• `src/render/renderer.ts`<br>• `src/audio/soundEngine.ts`<br>• `tests/render-and-audio.test.ts` | All non-render/audio dirs | `npm run typecheck` + `vitest run tests/render-and-audio.test.ts` (verifies 7-biome reclaimed/fogged palettes, mood bucket quantization, dynamic 64/80/96 `Camera2D`, chunk LRU eviction & <=2 rebuild cap, 0 Dijkstra calls in build mode, `SoundEngine` typed `'crop:harvested'.doubled` & `'dawn:resolved'.survived` handling, safe headless/no-WebAudio degradation). |
| **2** | `ui-ux` | • `src/ui/store.ts`<br>• `src/ui/hudShell.ts`<br>• `src/ui/topBar.ts`<br>• `src/ui/dockBar.ts`<br>• `src/ui/sideDrawer.ts`<br>• `src/ui/townPanel.ts`<br>• `src/ui/petPanel.ts`<br>• `src/ui/cabinPanel.ts`<br>• `src/ui/inspectorPanel.ts`<br>• `src/ui/fieldGuidePanel.ts`<br>• `src/ui/settingsPanel.ts`<br>• `src/ui/titleOverlay.ts`<br>• `src/ui/toastsAndChips.ts`<br>• `src/ui/onboardingGuide.ts`<br>• `src/ui/styles/{index,tokens,layout,hud,drawers,overlays,responsive}.css`<br>• `index.html`<br>• `public/sw.js` (`hollow-hearth-v3`) & `public/manifest.webmanifest` (Rev 3.0 description)<br>• `tests/ui-store.test.ts` | All non-UI dirs (`src/app/*` deferred to Wave 3!) | `npm run typecheck` + `vitest run tests/ui-store.test.ts` (verifies `UiStore` dirty-revision subscriptions, modal/drawer exclusivity, 2-tap salvage guard, build category tabs, New Island seed/size state, and CSS import integrity). |
| **3** | `integrator` | • `src/app/bootstrap.ts`<br>• `src/app/gameController.ts`<br>• `src/app/main.ts`<br>• `package.json` (`version: "3.0.0"`, still `0` runtime deps!)<br>• `tests/integration-e2e.test.ts`<br>• `tests/balance-soak.test.ts` | Only fixes cross-module integration glitches after merging Wave 2 branches cleanly | `npm run typecheck` + `npm test` (100% green across ALL suites including 25-day 4-archetype Rev 3.0 Monte Carlo soak + full `v1→v2→v3` island hydration) + `npm run build` (`0` errors). |
| **3** | `qa-verifier` | Read-only live browser QA + report (`docs/superpowers/specs/2026-12-25-rev3-qa-report.md` if requested) | Does NOT edit `src/` (reports defects to `integrator`!) | Boots `vite preview`, launches local Chrome across all 5 viewports (`1280×800`, `5120×1440`, `3840×2160`, `412×915`, `915×412`), verifies `0` console/page errors, `>=60fps` frame budget, fog pushback visual, Town/Pet/Cabin drawers, New Island seed/size, HH3 save/reload, and zero HUD overlap. |

---

## 3. Detailed Wave-by-Wave Implementation Tasks

### Wave 1: Foundation, Core Primitives & Data-Driven Content Registries (`foundation`)
1. **Clean Slate Prep:** Remove legacy Rev 2.0 files (`src/game/*`, `src/main.ts`, `src/render/*`, `src/audio/soundEngine.ts`, `src/ui/*`, legacy `tests/*.test.ts`). Preserve `public/*`, `vite.config.ts`, `tsconfig.json`, `vitest.config.ts`, `.github/*`.
2. **Layer 0 (`src/core/*`):**
   - `types.ts`: Implement every canonical ID union, `ResourceWallet`, `SeedWallet`, `ActionReason`, `CommandResult` from Master Spec §2.1.
   - `prng.ts`: Implement `cyrb128`, `SeededRng` (`sfc32` with 15-round warmup, `next()`, `range()`, `int()`, `pick()`, `getState()`, `fork(domain)`), and `fnv1a32`.
   - `events.ts`: Implement `SimEventMap`, `SimEvent`, and `SimulationEventBus` (immediate listener dispatch + per-frame `drainFrameEvents()` queue + monotonic `seq`).
   - `commands.ts`: Implement `GameCommand` union, `ScheduledCommand`, and `CommandQueue` with deterministic `(tick, seq)` sorting.
   - `clock.ts`: Implement `FIXED_DT = 1 / 60`, `MAX_FRAME_DT = 0.1`, `FixedTimestepDriver`, and `getScheduleBlockForHour(clockHour, isNightWatch)`.
   - `spatialHash.ts`: Implement zero-alloc `Int32Array` intrusive linked-list `SpatialHashGrid` with agent bitmask constants (`AGENT_FLAG_ENEMY=1`, `AGENT_FLAG_VILLAGER=2`, `AGENT_FLAG_PET=4`, `AGENT_FLAG_BEACON=8`).
   - `schema.ts`: Implement declarative zero-dep schema validators (`s.string`, `s.number`, `s.int`, `s.boolean`, `s.literal`, `s.oneOf`, `s.array`, `s.object`, `s.optional`, `s.record`), `deepFreeze`, and `applyPathOp` (`add`/`replace`/`remove`).
3. **Layer 1 (`src/content/*`):**
   - Implement `registry.ts` (`ContentTable<T>`, topological mod loader, patch quarantine, `validateCrossReferences()`, `deepFreeze`) and all 11 content definition files (`biomes`, `resources`, `crops`, `recipes`, `buildings`, `jobs`, `villagers`, `pets`, `enemies`, `shrines`, `progression`) + `index.ts` exporting frozen `DEFAULT_CONTENT`.
   - Ensure every cross-reference matches Master Spec §3.2 (`0` dangling IDs).
4. **Shared Contracts (`src/world/types.ts`, `src/sim/state.ts`, `src/platform/types.ts`):**
   - Implement exact SoA `WorldGrid` & `IWorldState`, `SimState`, entity shapes, `SimSystemBundle`, `WorldSnapshot`, `UiViewModel`, `createFlatTestWorld()`, `createInitialSimState()`, `buildWorldSnapshot()`, `buildUiViewModel()`, `computeStateChecksum()`, and `IPlatformAdapter` / `ViewportProfile` / `UserPrefs`.
5. **Gate 1 Verification:**
   - Write `tests/architecture-and-content.test.ts` testing: static scan for zero forbidden DOM/`Math.random` tokens under `src/core/`, `src/content/`, `src/world/`, `src/sim/`, `src/persistence/`; `DEFAULT_CONTENT.validateCrossReferences()` === `[]`; `deepFreeze` immutability; valid & invalid mod patch handling; `sfc32` repeatability; `SpatialHashGrid` query accuracy.
   - Run `npm run typecheck && npm test`. **Must pass 100% before Wave 2 spawns.**

---

### Wave 2: Six Parallel Specialist Workstreams (Run Simultaneously!)

#### Worker A (`world-eng`): Procedural Island, Dual Fog & Large-Map Pathfinding
- `noise.ts`: Pure TS 2D OpenSimplex2S, 4-octave FBM, and domain warping.
- `biomes.ts`: 3-axis Whittaker classifier (`elevation × moisture × spookiness`), concentric ring enforcement, and minimum biome quota balancing.
- `islandGen.ts`: Deterministic 6-pass generator supporting `64×64`, `80×80`, `96×96` (and `128×128`), hard ocean moat (`>= 5` tiles), flat Whispering Pine Cabin clearing + starter resources, BFS connectivity + 3-tile sandy causeway auto-bridging, Bridson Poisson-disc placement of all 6 Biome Shrines + `old_ferry_pier` + `sunken_lighthouse_cape` + biome obstacles.
- `autotile.ts`: 16-tile Dual-Grid shoreline corner mask (`(width+1)*(height+1)`) + 4-bit cardinal path/wall neighbor bitmasks packed into `pathWallMask`.
- `fogField.ts`: Layer A `wardStrength` stamping + smooth `islandMiasma` erosion + daisy-chain `isWithinSafeHavenChain(tx, ty, 3.5)` + Layer B `4 Hz` double-buffered `seaFog` diffusion with inward `coastalDist` advection & ward sinks + coastal spawn finder.
- `flowField.ts`: Dial's 32-bucket $O(V + E)$ multi-goal Dijkstra `FlowField` with finite wall (`18`) / building (`24`) breach costs + bilinear flow sampler.
- `pathfinding.ts`: Epoch-stamped `TimeSlicedAStar` (`<= 250` nodes/tick, 256-entry LRU cache keyed by `(start, goal, navVersion)`) + `ReservationManager` with TTL cleanup.
- `worldState.ts`: `WorldState` class implementing `IWorldState`.
- **Tests:** `tests/worldgen.test.ts` (100-seed property sweep across `64/80/96` asserting moat, cabin clearing, >=98% connectivity, all 7 biomes & 8 shrines present, identical checksum on same seed, `<=35ms` avg gen time) and `tests/pathfinding-and-fog.test.ts` (`<=1.2ms` `96×96` flow rebuild, enclosed wall town never soft-locks, A* time-slice budget & LRU hit rate, reservation exclusivity, Miasma monotonic reclamation & Sea-Fog Dawn clearance).

#### Worker B (`sim-town`): Cozy Township Life-Sim, Jobs, Schedules, Relationships & Pets
- `timeSystem.ts`: 24h clock (`06:00` Dawn → `17:30` Dusk → `19:30` Night → `06:00`), Lantern Bell trigger, Peaceful mode skipping combat cleanly, Moon modifier calendar (`Harvest Moon` every 5th, `Blood Moon` every 10th, `Sea-Squall` forecast, `All Hallows'` via Feast), Dawn Morning Roll-Up & `dismissDawnSummary`.
- `farmingSystem.ts`: `0⚡` till/plant/water/harvest across all 6 crops, `pumpkin_patch_hollow` `+25%` speed, overnight crop growth, `Cinder Apple` perennial yield, watered `2×` bonus emitting `crop:harvested` with typed `doubled: boolean`.
- `buildingSystem.ts`: Safe Haven + 3-tile Beacon daisy-chain placement validation, `cobble_path` flag placement, construction progress + Tinker `2×` acceleration, Dawn/Dusk Tinker auto-repair of `BatteredRuin`s (`50%` cost, `-25%` Gideon perk, free on manual player repair), upgrades (`T1→T2`), `75%` salvage, targeting mode updates.
- `economySystem.ts`: Generic `ResourceWallet` affordability/spend/credit helpers, Cabin `T1→T4` upgrades & Hearth stoking, Apothecary/Bakery/Tavern crafting (`6` recipes) & item consumption, Town Coziness (`0–5★`) computation, job shift outputs & morale scaling.
- `villagerSystem.ts`: Shrine rescues, Ferry Dawn visitor queue + 1-click `welcomeVisitor`, 1-click job/home assignment (auto-linking workplace/home slots & Passion Bonus), staggered `6 Hz` autonomous work task AI for all 8 jobs (Woodcutter chop/replant, Farmer auto-tend 7×7, Mason quarry/wall-HP aura, Tinker build/repair, Apothecary auto-brew/cure Spooked, Lanternsmith Beacon Overbright, Night Watch patrol/man towers, Baker bake/host Tavern), `TimeSlicedAStar` movement + `ReservationManager` claims, zero-death `spooked` indoor retreat.
- `scheduleSystem.ts`: 6-block circadian wheel + alternate Night Watch daytime sleep (`07:00–13:00`), Warmth/Rest/Social needs & 5 Mood tiers, every-4th-day non-FOMO **Lantern Night** at Hearth Bakery/Tavern.
- `relationshipSystem.ts`: Player↔Villager 5-Heart bonds (Chat, Gift, Preferred Job, Cozy Favors, 3-Heart signature Town Perks, 5-Heart Hearthkin immunity) + Villager↔Villager horizontal bonds (`-20..100`, Buddy/Good Friend/Hearthmate, icon speech bubbles, "Good Company" `+15%` proximity aura, friends cheering Spooked neighbors).
- `petSystem.ts`: Bramble + 5 island pets roaming/following/napping, direct Pet & Treat (`1★–5★`), Pet Nook auto-care, all 6 distinct pet town perks & Wisp directional fog alerts.
- `onboardingSystem.ts` & `progressionSystem.ts`: Out-of-order 6-step Day-1 onboarding FSM + 1-click Skip + `Quick Start Hamlet` preset; Reclamation Tiers `0–5`, 6 Biome Shrine cleansings + daily blessings, Old Ferry Pier activation, and Grand Harbor Lighthouse climax (`100%` Miasma banishment + Peaceful/Raid endgame unlock).
- **Tests:** `tests/sim-town.test.ts` and `tests/villagers-pets.test.ts` (using `createFlatTestWorld()` for fast isolated verification).

#### Worker C (`sim-combat`): Dynamic Fog Orchestration, Coastal Waves, Combat & Engine Kernel
- `fogSystem.ts`: Aggregates active `WardEmitter`s (Cabin Hearth + Warmth bonus, Beacons, Lantern Spires, Overbright `+2` radius, Cleansed Shrines, Grand Lighthouse, minus active Dread Lantern chill-shroud debuffs), stamps `wardStrength`, erodes `islandMiasma`, discovers Shrines within scouting range (including Poe the Raven bonus), and drives `4 Hz` Sea-Fog diffusion.
- `waveSystem.ts`: Generates daytime `WaveForecast` (coastal direction sectors, enemy composition icons, boss flag) scaled by night number, `reclaimedPct`, `difficulty`, and `moonModifier`; enqueues `WaveSpawnEntry`s spawning strictly on deep `seaFog >= 0.45` tiles outside Safe Haven; supports Post-Reclamation `TRIGGER_COASTAL_RAID`.
- `combatSystem.ts`: Zero-alloc `SpatialHashGrid` tower targeting (`closest / strongest / fastest / fogborn`), Night Watch tower-manning (`+35%` fire rate + lantern slow), projectiles (`candle`, `cannon` splash, `lantern` anti-fog beam, `spark`, `cabin_ward`, `brine_boulder`), `bramble_snare` slow/bleed, `salt_bell_ward` sonic knockback + Sea-Fog tendril pushback + stealth/shroud strip, player Hearth Sparks & Cabin Ward pulse, enemy flow-field steering + Reynolds separation + wall/building attacks (transitioning buildings to `ruined: true` and nearby civilians to `spooked`), Ember drops & magnetic collection.
- `engine.ts`: `SimulationEngine` implementing Command Queue draining, Spatial Mirror rebuild, exact staggered cadence scheduler (`60/15/6/4/1 Hz`), snapshot/ViewModel generation, and `getChecksum()`.
- **Tests:** `tests/sim-combat.test.ts` (including 5-day deterministic replay checksum equality, all 8 enemies, Dread Lantern shroud, Brine Herald boss, Salt-Bell counterplay, zero-death/ruin safety) and `tests/fog-reclamation.test.ts`.

#### Worker D (`platform-save`): Persistence, Compression, Lossless `v1→v2→v3` Migration & Platform Adapters
- `persistence/schema.ts`: Strict zero-dep validators for `v1` (`9×11`), `v2` (`19×15`), and `v3` (`SavePayloadV3` seed+delta).
- `persistence/codec.ts`: Seed + Sparse Delta encoder/hydrator, RLE `reclaimedMask` bitset, CRC32 checksum, async `CompressionStream('deflate-raw')` + base64url (`HH3.<crc>.<payload>`) with transparent `HH3U.` fallback + legacy `HH2:` / `HH1:` / raw JSON importer.
- `persistence/migrations.ts`: Full lossless `v1 → v2 → v3` chain matching Master Spec §6.2 (exact v1 `(+5,+2)` migration, v2→v3 Cabin-relative structure/crop placement with spiral fallback & 100% cost refund on overflow, resource/pantry/seed/Bramble/landmark pioneer boon carryover, safe mid-night recovery, automatic `hollow_hearth_legacy_backup`).
- `persistence/saveManager.ts`: `SaveManager` managing `slot_active` + `slot_backup` ring, auto-migrating legacy keys on boot, and safe error handling when storage throws.
- `platform/viewport.ts`: Exact 5-profile Multi-OLED layout classifier, auto UI scaling (`1.0 / 1.1 / 1.3 / 1.6`), `32:9` `1920px` safe width, `4K TV` `3400px` overscan framing, canvas buffer budget (`<= 5120px` edge & `<= 8.5M px`, coarse DPR `<= 2.25`), and `env(safe-area-inset-*)` reader.
- `platform/webAdapter.ts`: IndexedDB (`hollow-hearth-db`) primary + `localStorage` fallback, legacy pref migration (`hollow_hearth_audio_v2/v1`, `hollow_hearth_quality_v2`, `hollow_hearth_uiscale_v2`, `hollow_hearth_trackpad_v2`), clipboard copy, vibration haptics, WakeLock.
- `platform/inputManager.ts`: Unified PointerEvents (mouse/touch/stylus, 1-finger pan/paint-tend, 2-finger pinch zoom), Trackpad (`ctrlKey` pinch + pan/zoom mode), Keyboard hotkeys, `700ms` hybrid touch hysteresis, and **Gamepad API polling** (`0.15` stick deadzones, L-stick camera/cursor, R-stick zoom, D-pad UI focus, `A/B/X/Y/LB/RB/Start/Select`).
- **Tests:** `tests/persistence-v3.test.ts` (including Rev 1 & Rev 2 golden fixtures ported from Rev 2.0's `tests/storage.test.ts`, mid-night migration, corrupt/truncated code fuzzing, Day-30 `<=8 KB` assertion) and `tests/viewport-and-input.test.ts`.

#### Worker E (`render-audio`): Chunked Canvas2D Renderer, Dual Fog VFX, Sprites & Spatial Audio
- `render/palette.ts`: OLED storybook palette + all 8 biomes' reclaimed & fogged palettes + `computeTimeMood(snapshot)` (zero sim-system imports) + `getMoodBucketKey()`.
- `render/camera.ts`: Dynamic-island `Camera2D` accepting `(width, height, homeX, homeY)`, `minZoom = 14`, damped focus, inertial fling, pinch/cursor-anchored zoom, and entity-follow mode.
- `render/chunkCache.ts`: `16×16` dirty-flagged offscreen chunk canvases (`768²` mobile-crisp, `1024²` desktop-rich), LRU cap (`24` mobile / `36` desktop), max `2` rebuilds/frame, Dual-Grid rounded shorelines & biome blends, auto-tiled paths & tilled soil, desaturated vs reclaimed tinting.
- `render/spriteAtlas.ts`: Clean modular procedural art for all 8 biomes' flora/obstacles, 6 crops, 24 buildings + `BatteredRuin`, 8 shrines, villagers (with job hats & overhead icon speech bubbles), 6 pets, 8 enemies, projectiles, and drops.
- `render/worldRenderer.ts`, `entityRenderer.ts`, `fogRenderer.ts`, `lightingRenderer.ts`, `particleRenderer.ts`, `minimapRenderer.ts`, `renderer.ts`: Full 6-pass pipeline (`alpha: false`, bilinear `2px/tile` dual-layer fog + seamless scrolling wisps + horizon shrine glow, `0.25×` pre-baked lightmap + Lighthouse beam, 1,024-slot viewport-culled particle pool, cached `ImageData` 4-mode minimap, allocation-free Y-sort, zero Dijkstra build-ghost checks).
- `audio/soundEngine.ts`: Preserves Rev 2.0 musical identity (kalimba Day, 3/4 Night waltz, Dawn arpeggio, compressor, stereo warmth delay, 7 pan buckets, breeze & hearth beds), **fixes `'2x'` & `'Try'` bugs** using typed `SimEvent` fields, adds Ocean surf, Sea-Fog dusk horn/drone, Lantern Bell, Fog shimmer, Shrine harp, Villager chatter, 6 Pet voices, and Lighthouse fanfare; prefs via `IPlatformAdapter`.
- **Tests:** `tests/render-and-audio.test.ts`.

#### Worker F (`ui-ux`): Cozy Multi-OLED Modular HUD, Township Drawers, Title/Seed Setup & PWA
- `ui/store.ts`: Reactive `UiStore` managing modes, build categories, drawer stack, 2-tap salvage confirm, minimap mode, photo mode, and throttled `UiViewModel` updates.
- `ui/hudShell.ts`, `topBar.ts`, `dockBar.ts`, `sideDrawer.ts`, `toastsAndChips.ts`, `onboardingGuide.ts`: Clean non-blocking HUD shell with `>= 72%` playfield unobstructed on compact landscape & `>= 82%` on desktop/TV, Gamepad spatial focus rings, 5-tab Build Dock (`Homes / Workplaces / Fog & Defense / Crops / Decor`), 5-pill Top Resource bar + Pantry popover + Coziness ★ + Reclaimed %, and 450ms-grace Dawn Roll-Up.
- `ui/townPanel.ts`: Full Town Roster & 1-Click Job Matrix (with Job Balance Strip & Ferry Welcome banner), inspectable Villager Character Card (24h Circadian Schedule Ring, 3 Needs bars, Traits & 3-Heart Perk, Player Hearts + Top Bonds, Chat/Gift/Locate, Follow Camera `🎯`), and Relationships Constellation graph.
- `ui/petPanel.ts`, `cabinPanel.ts`, `inspectorPanel.ts`, `fieldGuidePanel.ts`, `settingsPanel.ts`: Complete companion management, Cabin/Recipes/Shrines/Lighthouse endgame panel, contextual Building/Ruin/Shrine inspector, registry-driven Almanac, and Settings (`HH3.` save code copy/paste, difficulty/Peaceful, UI scale, quality, audio sliders, reduced motion, HUD opacity).
- `ui/titleOverlay.ts`: Hero art Title Screen (`./art/title-hero.jpg`) + Continue + **New Island Setup** (`64×64 Cozy Cove / 80×80 Standard Isle / 96×96 Grand Isle`, Custom Seed input + dice randomizer, Difficulty/Peaceful, `Day 1 Lone Cabin` vs `Quick Start Hamlet`).
- `ui/styles/{index,tokens,layout,hud,drawers,overlays,responsive}.css`: Cleanly split CSS preserving all 5 OLED device profiles (`32:9` `1920px` safe zone, `4K TV` `160%` + overscan, Hybrid `.is-touch-input`, Mobile Portrait `100dvh` + safe-area Bottom Sheets, Compact Landscape `max-height: 559px`).
- `index.html` (script `/src/app/main.ts`, updated Rev 3.0 description) & `public/sw.js` (`CACHE_NAME = 'hollow-hearth-v3'`).
- **Tests:** `tests/ui-store.test.ts`.

---

### Wave 3: Integration, Deep Balance Soak & Live Chrome Multi-OLED QA (`integrator` + `qa-verifier`)
1. **Merge & Wire (`integrator`):**
   - Merge all 6 Wave 2 branches (zero file conflicts!).
   - Implement `src/app/bootstrap.ts`, `src/app/gameController.ts`, and `src/app/main.ts`:
     - Assemble `SimSystemBundle` from all 13 `src/sim/systems/*.ts` modules.
     - Connect `SaveManager` (auto-loading v3 or migrating v2/v1), `SimulationEngine`, `FixedTimestepDriver` RAF loop, `GameRenderer`, `MinimapRenderer`, `SoundEngine`, `InputManager`, and `HudShell`.
     - Expose read-only `window.__HOLLOW_HEARTH__` QA hook (`getState()`, `getViewModel()`, `getPerf()`, `dispatch(cmd)` in dev/preview for automated Playwright/Chrome verification).
     - Bump `package.json` version to `"3.0.0"` (keeping `0` runtime deps).
2. **End-to-End Integration & 30-Day Balance Soak (`integrator`):**
   - `tests/integration-e2e.test.ts`: Full real-worldgen `v1→v2→v3` migration round-trip, `HH3.` compress→decompress→hydrate→step checksum match, Quick Hamlet boot, Lighthouse victory flow, and Peaceful Mode verification.
   - `tests/balance-soak.test.ts`: 4-archetype seeded Monte Carlo bot soak (*Cozy Farmer*, *Lantern Expander*, *Town Mayor*, *Minimalist*) across 20–30 game days asserting:
     - Positive net economy by Day 4 (no soft-lock),
     - Zero crashes, zero NaN positions/resources, zero leaked reservations, zero villager deaths,
     - Healthy island reclamation curve & `<= 2.5 ms` avg sim tick budget.
   - Run `npm run typecheck && npm test && npm run build` — **100% green required**.
3. **Live Chrome Multi-OLED Visual & Perf QA (`qa-verifier`):**
   - Start `npm run preview` (`http://127.0.0.1:4173`).
   - Drive local Chrome (`C:\Program Files\Google\Chrome\Application\chrome.exe`) across all 5 target viewports:
     1. **Desktop Standard:** `1280×800`
     2. **32:9 Super-Ultrawide OLED:** `5120×1440` (verify edge-to-edge island + centered `1920px` HUD safe zone)
     3. **4K OLED TV (10-Foot):** `3840×2160` (verify auto `160%` UI scale + overscan framing + buffer cap `<= 8.5M px`)
     4. **Mobile OLED Portrait:** `412×915` (touch/coarse pointer, verify Bottom Sheets, `48dp` targets, zero HUD overlap)
     5. **Mobile Compact Landscape:** `915×412` (verify `> 72%` unobstructed playfield, zero pod overlap)
   - Exercise real flows: Title Screen → New Island (`80×80` + custom seed) → Day 1 Harvest & Pet Bramble → Build Hearth Beacon (verify fog pushback!) → Open Town Roster / Character Card / Pet Drawer / Cabin Drawer / Field Guide / Settings → Trigger Dusk Bell & Night Sea-Fog combat → Dawn Roll-Up → Export `HH3.` save code & Reload!
   - Confirm `0` uncaught exceptions, `0` console errors, `0` broken images/assets, and smooth frame timing (`chunksResident <= 36`, frame budget met). Any defects found are handed directly to `integrator` and re-verified before final coordinator sign-off.
