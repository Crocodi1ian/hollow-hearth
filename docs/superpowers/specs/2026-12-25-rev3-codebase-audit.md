# Hollow Hearth — Revision 3.0 Codebase & Baseline Audit

**Date:** 2026-12-25  
**Audited Baseline:** Revision 2.0 (`package.json` v2.0.0, Git HEAD `331de74`)  
**Scope:** Read-only full-repository inspection (`src/`, `tests/`, `docs/`, `public/`, configs, CI), baseline verification (`typecheck`, `test`, `build`), local hardware/tooling inventory, and modular refactoring blueprint for the ground-up Rev 3.0 overhaul.

---

## Executive Summary

Hollow Hearth v2.0 is a remarkably polished, fast-booting, zero-dependency TypeScript + Vite web/PWA game (`24,844` total `src/` lines; `95.29 kB` gzipped JS; `60/60` Vitest tests passing in `3.16s`). Its core simulation (`src/game/`) already runs cleanly headless in Node, its multi-OLED responsive scaling (32:9 ultrawide, 4K TV, hybrid touchscreen laptop, portrait & compact-landscape phones) is thoughtfully engineered, and its procedural Web Audio and tactile juice give the game genuine cozy-spooky charm.

However, transforming Hollow Hearth into **Rev 3.0** — a large procedural Halloween island (`64×64` to `128×128+` tiles) with multi-biome exploration, dynamic fog-of-war reclamation, nightly sea-fog invasions from coastlines, Halloween town jobs, villagers with homes/schedules/relationships, and adoptable pets — hits **six hard architectural walls** in the current codebase:

1. **Fixed `19×15` Valley & Single-Cabin Constants (`287` hardwired references across 12 `src/` files):** Grid size (`COLS=19`, `ROWS=15`), a single fixed `CABIN_BOUNDS`, and 4 fixed cardinal `FOREST_GATES` are baked into types, pathfinding, simulation, camera, lighting, sprites, terrain cache, and minimap.
2. **Six Monolithic God-Files (`17,807` lines / `71.7%` of `src/`):** `sprites.ts` (`4,157` L), `styles.css` (`3,397` L), `hud.ts` (`3,095` L), `simulation.ts` (`3,014` L), `renderer.ts` (`2,627` L), and `main.ts` (`1,917` L) concentrate disparate domains into massive files that cannot be safely developed by multiple engineers in parallel.
3. **Closed Unions & Hardcoded Per-ID Logic:** Adding any new biome, crop, building, job, villager, pet, landmark, or enemy requires coordinated edits across 7–8 files (`types.ts`, `config.ts`, `simulation.ts`, `storage.ts`, `sprites.ts`, `renderer.ts`, `hud.ts`, `soundEngine.ts`).
4. **Catastrophic Large-Map Performance Cliffs:**
   - **Build-mode per-frame Dijkstra storm:** `renderer.ts:2091-2103` calls `canBuildAt()` → `wouldBlockAnyGate()` → full uncached `computeFlowField()` for *every visible clearing tile on every frame* (60–120fps).
   - **Monolithic `TerrainCache` canvas overflow:** A single `(W × tilePx) × (H × tilePx)` offscreen canvas exceeds mobile/iOS canvas memory caps and GPU `MAX_TEXTURE_SIZE` at `64×64+` tiles, hashes the whole grid every frame, and re-bakes the entire world on any 1-tile edit.
   - **No spatial indexing, per-frame full-grid minimap redraws, and single-target-only pathfinding.**
5. **Cross-Layer Coupling & Latent Bugs:** UI copy and tooltip strings live inside `simulation.ts`; `soundEngine.ts` parses rendered UI strings (`'2x'` vs `'2×!'` — **a live bug silencing the double-harvest bonus chime**, and `'Try'` for dawn recovery); `localStorage` is scattered across 3 files; and variable-`dt` stepping breaks cross-refresh-rate determinism (`60Hz` vs `120Hz`).
6. **Uncompressed Per-Tile Save JSON Bloat:** Serializing every tile as a full JSON object works at `285` tiles (~40 KB) but balloons to `1.5–4.0 MB` on a `96×96`–`128×128` island, breaking `localStorage` quotas and making portable save codes unpasteable.

---

## 1. Current Codebase Map

### 1.1 Repository File Inventory (Exact Sizes & Line Counts)

Total codebase footprint: **`24,844` lines in `src/`** (`21,447` TS + `3,397` CSS), **`2,877` lines in `tests/`**, **`831` lines in `docs/`**, **`0` external runtime dependencies**.

| File Path | Bytes | Lines | Layer | Primary Responsibility |
| --- | ---: | ---: | --- | --- |
| `src/game/types.ts` | 9,262 | 432 | Core Types | Closed literal unions, `GameState` schema, hardcoded `19×15` / `CABIN_BOUNDS` / `FOREST_GATES` / `V1_OFFSET` constants |
| `src/game/config.ts` | 37,875 | 1,226 | Content / Init | Balance constants, `CROP_DEFS`, `LANDMARK_DEFS`, `STRUCTURE_DEFS`, `OBSTACLE_DEFS`, `MONSTER_DEFS`, `CABIN_TIERS`, `BREW_DEFS`, Mulberry32 PRNG, `createInitialState()`, hardcoded Nights 1–7 + endless wave generator |
| `src/game/pathfinding.ts` | 9,065 | 357 | Pathfinding | Typed-array binary min-heap Dijkstra flow field to `CABIN_TILES`, `WeakMap` cache with FNV-1a topology hash, `wouldBlockAnyGate()`, `traceFlowPath()` |
| `src/game/simulation.ts` | 92,512 | 3,014 | Simulation (Monolith) | Onboarding FSM, wave preview, landmark logic, farming/clearing/planting, UI tile hints, building/upgrading/salvaging, cabin/hearth/brews/pet, night combat/towers/projectiles/boss, dawn resolution, light-source extraction |
| `src/game/storage.ts` | 29,919 | 953 | Persistence | Strict manual schema validators (`v1` & `v2`), lossless `v1 → v2` migration, JSON serialize/deserialize, `HH2:` base64url save codes, `localStorage` adapter |
| `src/audio/soundEngine.ts` | 47,045 | 1,421 | Audio | Zero-dep Web Audio synth: compressor, music warmth delay, 7 stereo pan buckets, kalimba/waltz/dawn sequencers, breeze + hearth crackle beds, throttled spatial SFX, audio prefs in `localStorage` |
| `src/render/palette.ts` | 13,486 | 426 | Render / Mood | Storybook OLED color palette, cached `hexToRgb`/`lerpHex`/`rgba`, 4-biome ground colors, Day/Dusk/Night/Dawn + Harvest/Blood Moon `TimeMood`, quantized mood buckets |
| `src/render/camera.ts` | 12,313 | 392 | Render / Camera | `Camera2D` damped focus, inertial fling, cursor/pinch-anchored zoom, soft bounds clamping, viewport layout predicates (`isCompactLayout`, `isCompactLandscape`) |
| `src/render/lighting.ts` | 10,896 | 290 | Render / Lighting | Capped offscreen darkness veil (`<=2048px`, `<=2.4M px`), frustum-culled radial light cutouts, additive blooms, directional cabin window spills, moon sheen |
| `src/render/terrainCache.ts` | 16,908 | 503 | Render / Terrain | Single full-map offscreen `<canvas>` (`19×15 × tilePx`), FNV-1a ground hash, static tile & forest-edge shadow baking |
| `src/render/sprites.ts` | 145,707 | 4,157 | Render / Art (Monolith) | All procedural Canvas2D art (trees, gates, obstacles, crops, 4-tier cabin, Bramble, 8 structures, 6 monsters, projectiles, drops, 4 landmarks, lane trails, pointers) + ~200 lines dead `drawGroundTile()` |
| `src/render/renderer.ts` | 86,740 | 2,627 | Render / Orchestrator | Multi-pass canvas pipeline, DPR/buffer capping (`<=4096`, `<=8.5M px`), event→VFX consumer, particles/rings/arcs/text/leaves/fireflies/mist, Y-sorting, interactive build/hover overlays, off-screen threat chevrons |
| `src/ui/tooltips.ts` | 10,233 | 321 | UI / Overlays | Floating rich hover tooltip, world cursor action chip, homestead pantry popover, resource cost badge builder |
| `src/ui/minimap.ts` | 10,865 | 315 | UI / Minimap | Interactive click/drag canvas minimap rendering every tile + entities + viewport frustum box |
| `src/ui/hud.ts` | 124,414 | 3,095 | UI / HUD (Monolith) | Full DOM shell construction & diff-key sync: top pods, resource bar, boss bar, bottom dock (Seeds/Build/Night), right side-drawers / mobile sheets (Inspector, Cabin, 5-tab Field Guide, Settings + Save Codes), Dawn overlay, Title screen |
| `src/ui/styles.css` | 75,921 | 3,397 | UI / Styling (Monolith) | Design tokens, `--ui-scale`, safe-area insets, 32:9 ultrawide safe-zone, 4K TV overrides, desktop, compact landscape (`max-height: 559px`), mobile portrait, `.is-touch-input` hybrid styles |
| `src/main.ts` | 58,756 | 1,917 | App Entry (Monolith) | Bootstrapping, pref persistence, 43 HUD callbacks, canvas tap/night combat guard, mouse/touch/pinch/trackpad/paint-tend gestures, keyboard bindings, RAF loop, SW registration, `window.__HOLLOW_HEARTH__` |
| `src/vite-env.d.ts` | 39 | 1 | Build Types | Vite client types |
| `tests/*.test.ts` (8 files) | 108,331 | 2,877 | Automated Tests | Unit tests (farming, building/cabin, combat/waves, pathfinding, onboarding/landmarks, palette, storage+v1→v2 migration) + 4-archetype Monte Carlo balance soak |
| `public/sw.js` | 1,997 | 65 | PWA | Offline cache (`hollow-hearth-v2`), network-first HTML, stale-while-revalidate assets |
| `public/manifest.webmanifest` | 611 | 24 | PWA | Standalone app manifest, theme/background `#141122`, 192 & 512 maskable icons |
| `public/art/*` (4 images) | 1,018,975 | — | Static Assets | `title-hero.jpg` (212 KB), `icon-512.png` (628 KB), `icon-192.png` (95 KB), `apple-touch-icon.png` (83 KB) |
| `index.html`, configs, CI | 3,667 | 151 | Config / CI | `index.html`, `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `.github/workflows/deploy-pages.yml` |
| `docs/superpowers/*` (3 files) | 62,927 | 831 | Specs / Plans | Rev 1.0 design & plan + Rev 2.0 master design specification |

### 1.2 Module Dependency Graph

```mermaid
flowchart TD
  main["src/main.ts (1,917 L)"]
  styles["src/ui/styles.css (3,397 L)"]
  hud["src/ui/hud.ts (3,095 L)"]
  minimap["src/ui/minimap.ts (315 L)"]
  tooltips["src/ui/tooltips.ts (321 L)"]
  sound["src/audio/soundEngine.ts (1,421 L)"]
  renderer["src/render/renderer.ts (2,627 L)"]
  camera["src/render/camera.ts (392 L)"]
  lighting["src/render/lighting.ts (290 L)"]
  terrain["src/render/terrainCache.ts (503 L)"]
  sprites["src/render/sprites.ts (4,157 L)"]
  palette["src/render/palette.ts (426 L)"]
  sim["src/game/simulation.ts (3,014 L)"]
  storage["src/game/storage.ts (953 L)"]
  path["src/game/pathfinding.ts (357 L)"]
  config["src/game/config.ts (1,226 L)"]
  types["src/game/types.ts (432 L)"]

  main --> styles
  main --> sound
  main --> hud
  main --> tooltips
  main --> renderer
  main --> camera
  main --> sim
  main --> storage
  main --> config
  main --> types

  hud --> minimap
  hud --> tooltips
  hud --> camera
  hud --> sim
  hud --> config
  hud --> types

  minimap --> types
  tooltips --> types
  sound --> types

  renderer --> camera
  renderer --> lighting
  renderer --> terrain
  renderer --> sprites
  renderer --> palette
  renderer --> sim
  renderer --> config
  renderer --> types

  lighting --> sim
  lighting --> palette
  lighting --> types
  terrain --> sprites
  terrain --> palette
  terrain --> types
  sprites --> sim
  sprites --> palette
  sprites --> types
  palette --> sim
  palette --> types
  camera --> palette
  camera --> types

  sim --> path
  sim --> config
  sim --> types
  storage --> config
  storage --> types
  path --> types
  config --> types
```

**Dependency Hygiene Observations:**
- **Good:** `src/game/*` has **zero** imports from `render/`, `ui/`, `audio/`, or DOM/Canvas APIs (strictly headless and acyclic!).
- **Leaks to clean up in Rev 3.0:**
  - `ui/hud.ts:36` imports `isCompactLayout` from `render/camera.ts` (UI layer reaches into Renderer layer for viewport math).
  - `render/palette.ts:1` imports `getWarmthTier` from `game/simulation.ts`, and `render/lighting.ts:1` calls `getLightSources` directly inside the render pass rather than consuming a render snapshot.
  - `render/terrainCache.ts:9` imports `roundedRectPath` from `render/sprites.ts` (4,157-line art monolith) just for a 15-line geometry helper.
  - `main.ts` imports nearly every module in the project (`10` direct imports), acting as a central wiring monolith.

---

## 2. Comprehensive Catalog of Hardcoded & Fragile Systems

### 2.1 Fixed `19×15` Grid, Single-Cabin Footprint & 4-Gate World Topology

A static scan found **287 direct references** to `COLS`, `ROWS`, `CABIN_BOUNDS`, `CABIN_TILES`, `FOREST_GATES`, `PORCH_PATH_TILES`, `CAT_HOME`, and `STARTER_TORCH_COORD` across 12 `src/` files:

| File | Exact Line Ranges | Hardcoded Assumption Breaking Rev 3.0 Open Island |
| --- | --- | --- |
| `src/game/types.ts` | `1–54` | Compile-time `COLS=19`, `ROWS=15`, `CABIN_BOUNDS` (`8..11, 6..8`), `CABIN_TILES`, `PORCH_PATH_TILES`, `CAT_HOME`, `STARTER_TORCH_COORD`, `FOREST_GATES[0..3]`. `GameState` stores no `width`, `height`, `seed`, `worldMeta`, `fogGrid`, or multi-building footprint registry. |
| `src/game/config.ts` | `71–78`, `167–220`, `694–752`, `820–972` | Fixed coordinates for starter garden/log/build tips, 4 quadrant landmarks (`(3,3)`, `(15,3)`, `(3,11)`, `(15,11)`), `ORGANIC_FOREST_CORNERS`, `RESERVED_CLEAR_TRAIL_KEYS`, `STARTER_TILLED_KEYS`, hard geometric `isFertileGladeTile()` / `getTileBiome()`, and 54-obstacle hand-counted ring pools. Zero procedural island landmass, ocean water, coastline, or biome noise generation. |
| `src/game/pathfinding.ts` | `1`, `23`, `65–78`, `161–218`, `245–253`, `278–296`, `337` | Module-level `const TOTAL_CELLS = COLS * ROWS` (`23`) freezes heap/array allocation size at import time. Always seeds Dijkstra solely from `CABIN_TILES` (`166–170`), checks reachability strictly against `FOREST_GATES` (`247–251`), and breaks ties toward `CABIN_BOUNDS.centerX/Y` (`279–280`, `295–296`). |
| `src/game/simulation.ts` | `175–193`, `329–340`, `476–480`, `587–619`, `653–685`, `817–827`, `1720–1727`, `1973–2014`, `2100`, `2126–2163`, `2209–2230`, `2274–2344`, `2464–2474`, `2598–2625`, `2660–2670`, `2702–2755`, `2805–2812`, `2892–2911`, `2947–2999` | 95 hardcoded refs assuming a `19×15` rectangular clearing surrounded by a 1-tile forest wall (`r = 1..ROWS-2, c = 1..COLS-2`), 1 fixed cabin hitbox, and 4 fixed perimeter gates. Enemies cannot spawn from rolling coastal sea-fog or attack outer town buildings/beacons. |
| `src/game/storage.ts` | `525–533`, `551–559`, `566–648` | Strictly rejects any save whose `tiles.length !== 15` or `tiles[r].length !== 19` (`551–558`); `migrateV1ToV2` hardcodes `(+5, +2)` embedding. |
| `src/render/camera.ts` | `32–37`, `68–73`, `89–90`, `226–228`, `293`, `314–317`, `360–390` | `minZoom` forces full-map fit (`Math.min(w/(COLS+1.2), h/(ROWS+1.2))`, lines `68–72`). On a `100×100` island at `1280×800`, `fitZoom` drops to `7.9px/tile`, while `resetToCabin()` and `getDistanceToCabin()` hardcode `CABIN_BOUNDS`. |
| `src/render/lighting.ts` | `228–230`, `256–257` | Hardcodes 2 porch window spill beams and Tier 4 pulse directly to `CABIN_BOUNDS` rather than iterating buildings/homes/beacons with light-emitter metadata. |
| `src/render/terrainCache.ts` | `63–68`, `80–88`, `106–110`, `139–144`, `180–188`, `378`, `463–500` | Single-canvas bake over `COLS × ROWS`; `isCardinalTrailTile` hardcodes cross-shaped dirt paths from cabin to 4 edges; `bakeForestEdgeShadows` hardcodes 1-tile perimeter shadow scan. |
| `src/render/sprites.ts` | `350`, `638`, `688`, `752`, `1313–1337`, `1857–1858` | Infers gate axis from `col === 0 \|\| col === COLS - 1`; hardcodes 3×2 cabin dimensions & chimney coords from `CABIN_BOUNDS`. |
| `src/render/renderer.ts` | `791–803`, `894–897`, `956–966`, `1189–1190`, `1246`, `1420–1458`, `1514–1566`, `1646–1647`, `1712–1734`, `1810–1825`, `2075–2089`, `2149`, `2376`, `2428` | Spawns leaves/fireflies across `0..COLS, 0..ROWS` (wasting particles off-screen on large islands!), hardcodes 4 mist bands along `y = 1.55 / 2.35 / ROWS-2.35 / ROWS-1.45`, and anchors ember arcs & shockwaves to `CABIN_BOUNDS`. |
| `src/ui/minimap.ts` | `26–27`, `153–263` | Hardcodes `FOREST_GATES` beacons and `CABIN_BOUNDS` rectangle; no biome/ocean/fog-of-war/villager/township layers. |
| `src/main.ts` | `884–896` | `playNightGateHorn()` averages pan position across `FOREST_GATES[g.gateIndex]` with fallback `9.5`. |

### 2.2 Monolithic God-Files & Dead Code

1. **`src/game/simulation.ts` (`3,014` lines):** Conflates 12 subsystems in one flat procedural module:
   - Bounds/resources (`171–243`), Landmarks (`245–256`, `744–893`), Onboarding FSM (`258–566`), Wave forecast & lane polylines (`568–669`), Farming/Clearing/Tap router (`671–701`, `895–1116`), **UI Tooltip/Cursor Hint String Builder** (`getTileActionHint`, `1118–1350`), Building/Upgrade/Salvage/Targeting (`703–742`, `1368–1501`), Cabin/Hearth/Kitchen/Cat (`1503–1693`), Night Combat/Waves/AI/Projectiles (`1695–2648`), Step & Dawn lifecycle (`2650–2938`), Render Lighting Extractor (`2940–3014`).
2. **`src/ui/hud.ts` (`3,095` lines):** Single class holding 105+ raw `HTMLElement` fields (`303–463`), a 1,168-line DOM builder constructor (`498–1667`), 10 monolithic string-key diff sync methods (`2090–2880`), and 5 static guide builders (`2886–3094`). Adding Rev 3.0's Town Roster, Villager Character Cards, Job Assignment Board, Relationship Web, Pet Panel, and Categorized Build Palette inside this class would push it past 6,000+ lines.
3. **`src/render/sprites.ts` (`4,157` lines):** All procedural vector art in one file with mega-switches (`drawCrop` `983–1309`, `drawCabin` `1320–1848`, `drawStructure` `2078–2787`, `drawMonster` `2788–3266`, `drawLandmark` `3560–3956`).
   - **Verified Dead Code:** `export function drawGroundTile(...)` at `src/render/sprites.ts:229–428` (**200 lines**) has **zero callers** anywhere in `src/` or `tests/` — completely superseded by `TerrainCache.bakeStaticTile()`.
4. **`src/render/renderer.ts` (`2,627` lines):** Mixes canvas lifecycle, 546-line event-to-VFX `switch` (`307–853`), 7 animation/particle pools, Y-sorted rendering, interactive build/selection overlays, and screen-space threat indicators.
5. **`src/main.ts` (`1,917` lines):** Mixes preference persistence (`69–118`, `713–768`), 43 HUD action handlers (`357–862`), game-rule hit testing (`972–1160`), multi-touch/mouse/trackpad/paint-tend input FSM (`1166–1496`), keyboard routing (`1502–1755`), and the RAF simulation loop (`1774–1881`).
6. **`src/ui/styles.css` (`3,397` lines):** Monolithic stylesheet without CSS component layering; fragile cascade across 3 major breakpoint zones (`2489`, `2545`, `2983`).

### 2.3 Hardcoded Entity, Crop, Building, Landmark & Wave Definitions

| Fragile Pattern | Exact Locations | Impact on Rev 3.0 Data-Driven Goals |
| --- | --- | --- |
| **Closed TypeScript string unions** | `src/game/types.ts:58–90`, `120–198` | Every new biome, resource, crop, structure, town job, villager role, pet, enemy, or event requires editing `types.ts` plus every exhaustive `Record<..., ...>` and `switch` across the repo. |
| **Hardcoded upgrade formulas & fixed 3-level tuples** | `src/game/config.ts:248`, `400–425` | `StructureDef.levels` is a fixed 3-tuple; `getUpgradeCost()` hardcodes `if (type === 'fence')` and hardcoded multipliers (`0.9/1.1/1.15` and `1.4/1.8/1.9`). |
| **Per-ID branching in simulation** | `src/game/simulation.ts:251–256`, `810–891`, `987–996`, `1465`, `1601–1624`, `1654`, `1942`, `2101–2108`, `2145`, `2204`, `2341`, `2359–2452`, `2457`, `2777` | Abilities (Waystone aura, Wishing Well watering, Bone Turnip bonus, Moonbloom slow, Stag summon, Cabin Tier 2/3/4 perks, brew effects, tower projectile vs AoE behavior) are hardcoded by string ID rather than composable behavior/effect definitions in registries. |
| **Hardcoded manual waves (Nights 1–7) + fixed 4-gate modulo** | `src/game/config.ts:1061–1226` | Every Night 1–7 spawn is a literal `{ delay, type, gateIndex }` array; Night 8+ uses `(i + n) % FOREST_GATES.length`. Cannot spawn enemies from dynamic fog-shrouded beaches/ocean edges or scale waves based on reclaimed island percentage and biome zones. |
| **Duplicated metadata/icon registries in 4+ files** | `src/ui/hud.ts:118–197`, `src/ui/minimap.ts:10–15`, `src/render/renderer.ts:2378–2389`, `src/ui/tooltips.ts:35–66` | Icons, short labels, display order, minimap colors, and stat summaries are copied across HUD, Minimap, Renderer, and Tooltips instead of reading from canonical Content Registries. |
| **Hardcoded 6-currency `ResourceCost` & 3× duplicated formatters** | `src/game/types.ts:200–222`, `src/game/simulation.ts:208–229`, `src/ui/tooltips.ts:35–66`, `src/ui/hud.ts:220–238`, `src/main.ts:214–224` | Resources are split arbitrarily across `Resources` (3 fields), `Inventory` (4 fields), and `SeedInventory` (4 fields). Rev 3.0 town jobs (Timber, Kindling, Cut Stone, Saltstone, Pumpkins, Ghostberries, Moonblooms, Cider, Ward Crystals, etc.) need a unified `Record<ResourceId, number>` wallet + generic cost/ledger helpers. |
| **Duplicated business rules across layers** | `src/game/simulation.ts:251–256` ↔ `src/render/renderer.ts:1700–1707` (Waystone range); `simulation.ts:1094–1101` ↔ `main.ts:201–212` (auto-switch seed); `simulation.ts:1601–1609` ↔ `hud.ts:2750–2753` (redundant brew check); `hud.ts:269–279` (`hasDefenseTowers`) | Any balance change must be patched in multiple layers or UI/rendering silently desyncs from simulation rules. |

### 2.4 Large-Map Performance & Pathfinding Scalability Limits (`64×64` to `128×128+`)

| Severity | Bottleneck | Exact Location | Current Cost (`19×15` = 285 tiles) | Projected Failure at `96×96` (9,216 tiles) / `128×128` (16,384 tiles) |
| --- | --- | --- | --- | --- |
| **CRITICAL** | **Build-mode per-frame full Dijkstra storm** | `src/render/renderer.ts:2091–2103` → `src/game/simulation.ts:738` → `src/game/pathfinding.ts:245–253` | Calls `wouldBlockAnyGate()` (full uncached Dijkstra!) for ~150 visible tiles × 60–120fps = ~9K–18K Dijkstras/sec; only survives because 285 cells is tiny. | **Total browser freeze (<0.5 FPS).** 300 visible tiles × 10,000-cell Dijkstra per frame = 3,000,000+ heap ops/frame! Must only test reachability on hovered/clicked tile (or use incremental connectivity / articulation-point / cached placement mask). |
| **CRITICAL** | **Single monolithic `TerrainCache` `<canvas>`** | `src/render/terrainCache.ts:63–94`, `136–178` | `19×128 = 2432×1920` (18.7 MB RGBA); full-grid hash every frame; full re-bake on any 1-tile edit or mood tick. | At `96×96 × 128px` = **`12288×12288` (~604 MB RGBA)** — **crashes iOS/mobile (`~16.7M px` cap) and exceeds GPU `MAX_TEXTURE_SIZE`**. Must become **chunked `16×16` offscreen canvases** with per-chunk dirty flags & viewport-only lazy baking. |
| **HIGH** | **Single-target flow field + per-call full-grid hash + no villager pathing** | `src/game/pathfinding.ts:23`, `62–79`, `156–238` | `getCachedFlowField()` runs `computeTopologyHash` across all cells *even on cache hit* (`line 222`); returns nested `number[][]` copy; only routes to `CABIN_TILES`. | Hashing 16,384 tiles every call wastes CPU; 2D array allocations churn GC; cannot route 20–60 daytime villagers/pets to arbitrary homes/workplaces/friends (needs **flat `Float32Array` multi-target coastal-defense flow field** + **time-sliced / cached A\* or HPA\*** for villagers/pets). |
| **HIGH** | **Repeated full-grid `O(W×H)` scans every tick & every frame** | `src/game/simulation.ts:671–686`, `2126–2151`, `2343–2454`, `2660–2670`, `2956–2999`; `src/ui/hud.ts:269–279` | Scans 285 tiles 4–6× per tick/frame (`getLightSources` runs on every render frame via `lighting.ts:78`). | Scans 10,000–16,384 tiles repeatedly per frame even when only 50 structures/lights exist. Must maintain **typed entity indices** (`structures`, `lights`, `crops`, `workplaces`) + **spatial hash grid** for O(1) local queries (`O(N×M)` tower/AoE/social/fog-beacon checks). |
| **HIGH** | **Per-frame full-grid `MinimapController` redraw** | `src/ui/minimap.ts:153–238` | 285 `fillRect` + arcs/diamonds × 60–120fps. | 10,000+ tiles × 120fps = **1.2M Canvas2D draw calls/sec** just for the corner minimap! Must cache terrain/biome/fog into an offscreen `ImageData` buffer (dirty-flagged) and draw only moving dots + viewport box per frame. |
| **MEDIUM** | **Per-frame `syncHud()` & Y-sort closure allocations** | `src/main.ts:1878`; `src/render/renderer.ts:953–1095` | Recomputes 9 string diff keys & allocates ~150+ draw closures every RAF tick. | At 120Hz with 60 villagers/pets + buildings + fog props, GC pressure spikes. Drive HUD from throttled/event-driven dirty flags; sort lightweight `{ sortY, kind, ref }` structs without per-frame closures. |
| **MEDIUM** | **Variable-`dt` simulation loop** | `src/main.ts:1776–1800` | `rawDt = Math.min(0.05, ...)` fed straight to `stepSimulation`. | 60Hz, 120Hz, and 144Hz devices accumulate subtly different float trajectories, breaking deterministic replay/desync checks. Switch to a **fixed-timestep accumulator** (e.g., `dt = 1/30` or `1/60s`) with render interpolation. |

### 2.5 Coupled DOM / Render / Simulation / Audio Assumptions & Latent Bugs

1. **Live Bug — Silent Double-Harvest Audio Chime (`src/audio/soundEngine.ts:960` ↔ `src/game/simulation.ts:1022`):**
   - `simulation.ts:1022` emits `labelParts.unshift('2×!')` (Unicode `×`, U+00D7).
   - `soundEngine.ts:960` checks `Boolean(ev.text && ev.text.includes('2x'))` (ASCII `x`) — **always `false`**, silently disabling the celebratory 4th harmonic chime!
2. **Fragile String Parsing in Audio (`src/audio/soundEngine.ts:1127`):**
   - `const retry = Boolean(ev.text && ev.text.includes('Try'));` infers defeat vs victory music by grepping localized UI text instead of reading a typed event property (`survived: boolean`).
3. **UI Copy & Hint Formatting Embedded in Core Simulation (`src/game/simulation.ts:343–519`, `621–639`, `1118–1350`):**
   - `getTileActionHint`, `getOnboardingMeta`, and `getUpcomingWavePreview` bake English strings, emojis, and keybinding hints (`[B]`, `[C]`, `[N]`) directly into `simulation.ts`.
4. **Inferred VFX Instead of Explicit Events (`src/render/renderer.ts:1312–1333`):**
   - `renderer.ts` maintains `activeCannons` and `activeEmpoweredSparks` maps and triggers explosion particles whenever a projectile ID disappears from `state.projectiles` between frames — breaks if projectiles despawn cleanly or if simulation steps multiple times per render frame.
5. **Ad-Hoc Event Flushing (`src/main.ts`):**
   - `flushEvents()` must be manually invoked after every single simulation call (19 separate call sites in `main.ts:430..1800`). No typed `EventBus` or `CommandDispatcher`.
6. **Scattered Direct `localStorage` Coupling:**
   - `src/audio/soundEngine.ts:132, 140, 156, 179, 186` (`hollow_hearth_audio_v2` / `v1`)
   - `src/main.ts:77, 92, 110, 718, 737, 757` (`hollow_hearth_quality_v2`, `hollow_hearth_uiscale_v2`, `hollow_hearth_trackpad_v2`)
   - `src/game/storage.ts:898–950` (`hollow_hearth_save_v2` / `v1`)
   - Blocks unified preference/save adapters for IndexedDB, Electron/Tauri, or Capacitor.
7. **Zero Gamepad / TV Remote Navigation (`src/main.ts:1225–1755`):**
   - 4K OLED TV mode scales UI to `160%`, yet has no Gamepad API polling, virtual cursor/tile focus ring, or D-pad menu navigation.

### 2.6 Save Format Coupling & `v1 → v2 → v3` Migration Path

- **Current State (`src/game/storage.ts:1–953`):**
  - `SAVE_KEY = 'hollow_hearth_save_v2'`, `LEGACY_SAVE_KEY = 'hollow_hearth_save_v1'`, `SAVE_CODE_PREFIX = 'HH2:'`.
  - Hand-written imperative validators (`lines 122–560`) duplicate every enum and field shape from `types.ts`.
  - `serializeState()` dumps the full 2D `tiles` grid as verbose uncompressed JSON (`~35–45 KB` for `19×15`).
  - `migrateV1ToV2()` (`lines 562–824`) creates a fresh v2 `19×15` state, embeds the v1 `9×11` interior at `(+5, +2)`, translates entity coords, upgrades energy caps, preserves resources/inventory/seeds/cabin/cat, and bypasses onboarding for veterans (`day > 1 || totalNightsSurvived > 0`).
- **Why v2's Save Layout Breaks in Rev 3.0:**
  - Serializing `10,000–16,384` full `Tile` JSON objects produces **`1.5–4.0 MB` raw JSON** — blowing through `localStorage`'s `~5 MB` origin limit and creating unusable multi-megabyte copy/paste save codes.
- **Recommended Rev 3.0 Persistence & Migration Strategy:**
  1. **Seed + Delta Chunk Format (`SAVE_VERSION = 3`, key `hollow_hearth_save_v3`, code prefix `HH3:`):** Persist `{ worldSeed, worldGenVersion, width, height }` plus compact RLE/bitfield layers for mutable world state (fog/reclamation mask, cleared obstacles, tilled/path overlays) and structured arrays for buildings, crops, villagers (homes/jobs/schedules/relationships), pets, inventory, and progression. Keeps a full `96×96` island save to **~15–40 KB raw JSON** and **~4–10 KB compressed**.
  2. **Native Compression for Portable Codes (`HH3:`):** Use standard `CompressionStream('deflate-raw')` (supported in Chrome/Edge/Safari/Firefox/Node 22+) with uncompressed fallback so cross-device copy/paste stays tiny and zero-dependency.
  3. **Ordered Migration Chain (`v1 → v2 → v3`):**
     - Retain `validateV1GameState` + `migrateV1ToV2` verbatim inside `src/persistence/migrations/v1ToV2.ts`.
     - Add `src/persistence/migrations/v2ToV3.ts`: reads a validated `v2` save, generates a deterministic Rev 3.0 island from `v2.rngState`, expands the initial cleared cabin glade to match the player's progress, imports Cabin tier (`1–4`), Bramble, resources, pantry inventory, seeds, trophy, and converts existing v2 towers/crops into starter island placements (or equivalent starter blueprints + refunded materials + a "Homestead Pioneer" bonus), automatically marking veteran onboarding complete.
  4. **IndexedDB Primary + `localStorage` Mirror/Fallback:** Abstract behind `PlatformStorageAdapter` so multi-slot saves never hit `localStorage` quotas while remaining readable in headless Node tests.

---

## 3. Existing Strengths & Features That MUST Be Preserved & Elevated

| Strength / Feature | Current Implementation | How Rev 3.0 Should Preserve & Elevate It |
| --- | --- | --- |
| **Multi-OLED Adaptive Scaling (Zero Duplicated UI)** | `styles.css:24–40, 2200, 2489, 2545, 2983`; `main.ts:120–134, 927–949`; `renderer.ts:184–186, 252–273`; `lighting.ts:16–17, 50–55` | Preserve all 5 device classes (Desktop, 32:9 centered `1920px` HUD safe zone + obsidian wings, 4K TV `160%` `--ui-scale` + overscan insets + `<=4096 / 8.5M px` buffer caps, Hybrid Touch Laptop `.is-touch-input` + trackpad pinch/2-finger pan, Portrait & Compact-Landscape phones with `env(safe-area-inset-*)` and coarse DPR `<=2.25`). **Elevate** by adding Gamepad / 10-foot TV focus navigation and dynamic layout tokens. |
| **Offline-First PWA & Remote Play** | `public/manifest.webmanifest`, `public/sw.js`, `vite.config.ts` (`base: './'`, `allowedHosts: true`), `index.html` | Keep zero-lock-in standard PWA, Antigravity Remote Control compatibility (`npm run preview`), and bump `CACHE_NAME` to `'hollow-hearth-v3'`. |
| **Portable Cross-Device Save Codes** | `src/game/storage.ts:43–120, 860–894`; `src/ui/hud.ts:1393–1445` | Keep 1-click Copy/Load save codes supporting `HH1:`, `HH2:`, `HH3:`, and raw JSON fallback, upgraded with deflate compression for large islands. |
| **Zero-Dependency Procedural Spatial Web Audio** | `src/audio/soundEngine.ts` (compressor, stereo warmth delay, 7 pan buckets, kalimba/waltz/dawn sequencers, breeze + distance-modulated hearth crackle) | Preserve the warm acoustic/spooky-cute musical identity and zero audio asset bloat; modularize into Audio Engine + Music Sequencer + Data-Driven SFX Bank; add ocean surf, rolling sea-fog drone, biome ambience, villager chatter, and pet sounds; fix the `'2x'`/`'Try'` string bugs. |
| **Tactile Game Feel & Cozy Ergonomics** | Elastic `tilePops`, magnetic ember arcs, damped screen shake, window light spills, chimney smoke, fireflies, zero-energy farming, hold-drag paint-tend, `450ms` Dawn grace, forgiving recovery, 2-tap destructive confirms, night combat click-through guard | Preserve every single polish detail! Keep cozy zero-punishment recovery (fog retreats at dawn; damaged town buildings are repaired by villagers/Tinkers rather than permanently lost). |
| **Action-First Resilient Onboarding** | `src/game/simulation.ts:258–566` (auto-paused Day 1 guided prep, out-of-order flag completion, diegetic world pointers, Skip + Settings replay) | Elevate into a data-driven Quest/Onboarding milestone engine guiding the opening arc: *Lone Cabin in the Woods → Chop & Farm → Pet Bramble → Light First Lantern Beacon to Push Back Fog → Survive First Coastal Fog Night → Rescue First Villager*. |
| **Headless Deterministic Core + Vitest + Monte Carlo Soak** | `vitest.config.ts` (`environment: 'node'`), 8 test suites (60 tests, `3.16s`), 4-archetype multi-seed survival bots (`tests/balance-soak.test.ts`) | Preserve strict headless separation and fast Node test execution. Expand with procedural worldgen property tests, fog-reclamation invariants, villager schedule/job/relationship tests, and multi-day Rev 3.0 economy + combat soak bots. |
| **Zero-Dependency Ultra-Fast Build & Debug Hook** | `package.json` (`0` runtime deps; `333ms` build; `95.29 kB` gzip JS), strict `tsconfig.json`, `window.__HOLLOW_HEARTH__` (`main.ts:1901–1914`), GitHub Pages CI | Keep `0` runtime dependencies (or strictly justified zero-bloat libs only if essential) and strict TypeScript; enrich `window.__HOLLOW_HEARTH__` for Playwright visual/state verification. |

---

## 4. Baseline Verification & Local Environment Inventory

### 4.1 Baseline Check Output (Captured 2026-12-25)

All three baseline verification gates **PASS cleanly** with exit code `0`:

| Check | Command | Exit Code | Key Output / Metrics |
| --- | --- | ---: | --- |
| **Typecheck** | `npm run typecheck` (`tsc --noEmit`) | `0` | 0 errors, 0 warnings (`strict`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`) |
| **Unit + Soak Tests** | `npm test` (`vitest run`) | `0` | **8/8 test files passed, 60/60 tests passed** in **3.16s** (`palette`: 3 tests / 4ms; `building-and-cabin`: 9 / 9ms; `onboarding-and-landmarks`: 4 / 14ms; `farming`: 9 / 9ms; `pathfinding`: 8 / 27ms; `combat-and-waves`: 17 / 38ms; `storage`: 6 / 29ms; `balance-soak`: 4 / 2,799ms across 25 seeded multi-night runs) |
| **Production Build** | `npm run build` (`tsc --noEmit && vite build`) | `0` | Built in **333ms** (19 modules): `dist/index.html` `1.17 kB` (`0.55 kB` gz), `dist/assets/index-*.css` `53.23 kB` (`9.81 kB` gz), `dist/assets/index-*.js` `334.07 kB` (`95.29 kB` gz) |

### 4.2 Local Hardware & Tooling Inventory

| Component | Verified Value | Implications for Rev 3.0 Dev & QA |
| --- | --- | --- |
| **OS** | Microsoft Windows 11 Pro `10.0.26300` (PowerShell 5.1) | Use PowerShell syntax in automated scripts; verify cross-platform paths (`./` relative URLs). |
| **CPU** | AMD Ryzen 7 7800X3D (8 Physical Cores / 16 Logical Threads) | Abundant parallelism for Vitest workers, heavy Monte Carlo soaks, and parallel multi-agent builds. |
| **RAM** | 47.12 GB (~48 GB installed) | Ample headroom for Vite dev/preview + headless browser testing simultaneously. |
| **GPU** | AMD Radeon RX 9070 XT (primary) + integrated AMD Radeon Graphics | High-end desktop GPU; **must explicitly test throttled / mobile-tier DPR & buffer caps** so desktop speed doesn't mask mobile performance issues. |
| **Runtime / Tooling** | Node `v26.13.1`, npm `11.20.0`, Git `2.56.1.windows.1` | Native `CompressionStream`, modern ES2022+, fast V8 execution. Note CI (`deploy-pages.yml:27`) runs Node `22` — avoid Node 26-only APIs. |
| **Installed Browsers** | Google Chrome (`C:\Program Files\Google\Chrome\Application\chrome.exe`), Microsoft Edge (`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`) | Ready for live visual/gameplay QA across simulated desktop, ultrawide, 4K TV, and mobile viewports. |
| **Playwright** | Not installed globally (`none`), no cached binaries (`%LOCALAPPDATA%\ms-playwright` absent) | If browser-automated E2E / screenshot QA is desired in Rev 3.0, Playwright can launch the already-installed local Chrome via `channel: 'chrome'` (avoiding a large browser download) or be added as a `devDependency`. |

---

## 5. Concrete Modular Refactoring Boundaries for Parallel Rev 3.0 Development

To allow multiple specialist agents to build Rev 3.0 simultaneously without merge conflicts or file collisions, replace the flat `src/game/` + monolithic `render/`/`ui/` structure with **9 strictly layered domains** with one-way acyclic dependencies:

```mermaid
flowchart LR
  content["src/content/\nData Registries & Schemas"]
  core["src/core/\nMath, PRNG, SpatialHash,\nEventBus, Commands"]
  world["src/world/\nProcedural Island Gen,\nChunk Grid, Fog Field"]
  sim["src/sim/\nHeadless Sim Kernel:\nEconomy, Town, Villagers,\nPets, Combat, Pathing"]
  persist["src/persistence/\nSeed+Delta Codec,\nCompression, v1->v2->v3"]
  platform["src/platform/\nStorage, Input, Gamepad,\nViewport, Audio Adapters"]
  render["src/render/\nChunked Terrain, Fog VFX,\nLighting, Split Sprites"]
  audio["src/audio/\nWebAudio Synth,\nBiome/Ocean Ambience"]
  ui["src/ui/\nModular HUD, Drawers,\nTown/Villager/Pet Panels"]
  app["src/app/\nThin Bootstrapper &\nFixed-Timestep Loop"]

  core --> content
  world --> core
  world --> content
  sim --> world
  sim --> core
  sim --> content
  persist --> sim
  persist --> world
  persist --> content
  render --> sim
  render --> world
  render --> content
  render --> platform
  audio --> core
  audio --> content
  audio --> platform
  ui --> sim
  ui --> content
  ui --> platform
  app --> sim
  app --> persist
  app --> platform
  app --> render
  app --> audio
  app --> ui
```

### 5.1 Hard Layer Invariants (Enforced by Code Review & Vitest)

1. **`src/core/`, `src/content/`, `src/world/`, `src/sim/`, `src/persistence/` MUST NEVER import `window`, `document`, `HTMLCanvasElement`, `localStorage`, `src/render/`, `src/ui/`, or `src/audio/`.** Every gameplay system runs 100% deterministically headless in Node.
2. **All game content lives in `src/content/` registries** (biomes, tiles, resources, crops, structures, town jobs, villager archetypes/traits, pets, enemies, fog tiers, recipes, onboarding milestones) with runtime validation — **zero** `switch (id)` behavior branching in UI or audio, and **zero** UI display copy inside `src/sim/`.
3. **All state mutations flow through typed `GameCommand` dispatchers** (`src/sim/commands.ts`), emitting strongly typed `SimEvent` records (never UI strings!) to a dedicated `EventBus` consumed cleanly by `render/`, `audio/`, `ui/`, and `persistence/`.
4. **Fixed-timestep simulation loop** (`FIXED_DT = 1 / 30` or `1 / 60` sec) inside `src/app/gameLoop.ts` so `60Hz`, `120Hz`, and headless Node tests execute identically.

### 5.2 Parallel Agent Ownership Map (Zero File Overlap)

| Workstream / Owner | Owned Directory & Modules | Key Responsibilities |
| --- | --- | --- |
| **1. Core, Registries & Contracts** *(Foundation — lands first)* | `src/core/` (`rng.ts`, `math.ts`, `spatialHash.ts`, `eventBus.ts`, `types.ts`)<br>`src/content/` (`biomes.ts`, `resources.ts`, `crops.ts`, `buildings.ts`, `jobs.ts`, `villagers.ts`, `pets.ts`, `enemies.ts`, `recipes.ts`, `onboarding.ts`, `registry.ts`) | Seeded PRNG (`mulberry32`/`sfc32`), 2D spatial hash grid, typed `SimEvent` & `GameCommand` unions, validated data-driven content registries, shared read-only state/snapshot interfaces. |
| **2. Procedural Island, Chunks & Dynamic Fog** | `src/world/` (`islandGen.ts`, `biomesGen.ts`, `chunkGrid.ts`, `fogField.ts`, `autotile.ts`, `invariants.ts`) | Deterministic seeded procedural island (`64×64`–`96×96`+), ocean/shoreline/cove mask, 6–7 Halloween biomes, guaranteed wooded cabin clearing + landmarks + connectivity check, chunked tile storage (`16×16` chunks), dual fog simulation (reclaimable Island Miasma + nightly rolling Sea Fog waves). |
| **3. Town Life-Sim: Villagers, Jobs, Relationships & Pets** | `src/sim/town/` (`economy.ts`, `farming.ts`, `building.ts`, `jobs.ts`, `villagers.ts`, `schedules.ts`, `relationships.ts`, `pets.ts`, `coziness.ts`, `onboarding.ts`) | Unified resource wallet, building placement/upgrades/repairs, town jobs producing resources & repairing/protecting structures, villager daily circadian schedules, player↔villager & villager↔villager relationships, Bramble + adoptable island pets. |
| **4. Night Defense, Pathfinding & Sim Kernel** | `src/sim/combat/` (`flowField.ts`, `astar.ts`, `waves.ts`, `combat.ts`, `towers.ts`, `projectiles.ts`)<br>`src/sim/` (`state.ts`, `commands.ts`, `step.ts`, `dawn.ts`, `queries.ts`) | Flat `Float32Array` multi-target coastal-invasion flow field (no full-grid rehash on cache hit; cached build-validity mask), time-sliced A\* for villagers/pets, dynamic sea-fog shoreline wave spawner, tower targeting via `SpatialHash`, unified command dispatcher & deterministic `stepSimulation()`. |
| **5. Chunked Renderer, Fog VFX & Modular Sprites** | `src/render/` (`camera.ts`, `palette.ts`, `chunkTerrainCache.ts`, `fogRenderer.ts`, `lighting.ts`, `particles.ts`, `edgeIndicators.ts`, `renderer.ts`)<br>`src/render/sprites/` (`primitives.ts`, `terrain.ts`, `buildings.ts`, `crops.ts`, `villagers.ts`, `pets.ts`, `monsters.ts`, `landmarks.ts`, `overlays.ts`) | Dynamic-world `Camera2D`, `16×16` dirty-flagged chunk terrain caches, layered GPU-friendly rolling sea-fog & soft beacon light cutouts, modular sprite files per entity family (deleting dead `drawGroundTile`), allocation-free Y-sort. |
| **6. Platform Layer, Persistence & Audio** | `src/platform/` (`storageAdapter.ts`, `inputManager.ts`, `gamepad.ts`, `viewport.ts`, `prefs.ts`)<br>`src/persistence/` (`codec.ts`, `schema.ts`, `saveCodes.ts`, `migrations/v1ToV2.ts`, `migrations/v2ToV3.ts`)<br>`src/audio/` (`soundEngine.ts`, `musicSequencer.ts`, `ambience.ts`, `sfxBank.ts`) | Unified IndexedDB/`localStorage` adapter, unified Mouse/Touch/Trackpad/Keyboard/Gamepad input manager, compressed seed+delta `HH3:` saves + lossless `v1→v2→v3` migrations, modular Web Audio with ocean/fog ambience and typed event cues. |
| **7. Adaptive Multi-Platform UI & App Shell** | `src/ui/` (`shell.ts`, `topHud.ts`, `bottomDock.ts`, `minimap.ts`, `tooltips.ts`, `inspector.ts`, `cabinDrawer.ts`, `townRoster.ts`, `villagerCard.ts`, `guideDrawer.ts`, `settingsDrawer.ts`, `titleOverlay.ts`, `dawnOverlay.ts`)<br>`src/ui/styles/` (`tokens.css`, `layout.css`, `hud.css`, `drawers.css`, `overlays.css`, `responsive.css`)<br>`src/app/` (`bootstrap.ts`, `gameLoop.ts`) | Event-driven UI modules (eliminating per-frame full DOM key churn), cached `ImageData` island minimap with fog/biome/villager toggles, Town/Villager/Pet management panels, preserved 32:9 / 4K TV / touch-laptop / mobile-portrait / compact-landscape ergonomics, thin `src/main.ts` entrypoint. |
| **8. Automated Verification & Balance QA** | `tests/` (`worldgen.test.ts`, `fog-reclamation.test.ts`, `town-villagers-pets.test.ts`, `pathfinding-scale.test.ts`, `combat-coastal.test.ts`, `persistence-v3.test.ts`, `soak-rev3.test.ts`) | Seeded worldgen invariant tests, `128×128` pathfinding/chunk perf budgets, villager schedule & relationship tests, `v1→v2→v3` lossless migration tests, multi-archetype Rev 3.0 island-reclamation Monte Carlo soak, plus optional Playwright multi-viewport visual QA. |

### 5.3 Recommended Refactoring Gates

1. **Gate 1 (Contracts + Headless Core):** `src/core/`, `src/content/`, `src/world/`, `src/sim/`, `src/persistence/` compile with `tsc --noEmit` and pass deterministic Vitest unit + worldgen + `v1→v2→v3` migration + soak tests before UI wiring finishes.
2. **Gate 2 (Chunked Render + Audio + Platform):** `96×96` island renders at `>=60fps` (zero full-map canvas allocations, zero per-frame Dijkstra calls in build mode, cached minimap terrain), verified across desktop (`1280×800`), 32:9 (`5120×1440`), 4K TV (`3840×2160`), portrait mobile (`412×915`), and compact landscape (`915×412`).
3. **Gate 3 (Full Integration & CI):** `npm run typecheck`, `npm test`, and `npm run build` pass cleanly with PWA `sw.js` updated to `v3` and zero console errors.
