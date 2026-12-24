# Hollow Hearth Rev 3.0 — Operational Health Scorecard & Technical Audit

**Date:** 2026-12-25  
**Audited Baseline:** `hollow-hearth@3.0.0` (Rev 3.0 zero-dependency TypeScript + Vite + Vitest + HTML5 Canvas 2D + Vanilla DOM + Web Audio)  
**Workspace:** `C:\Games\Crocodilian\hollow-hearth`  
**Audit Scope:** Full read-only inspection of all 10 `src/` layers (`core`, `content`, `world`, `sim`, `persistence`, `platform`, `render`, `audio`, `ui`, `app`), `tests/`, `public/`, `docs/`, and root configs (`package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `index.html`), plus live execution of `npm run typecheck`, `npm test`, and `npm run build`.

---

## Executive Summary & Operational Health Scorecard

Hollow Hearth Rev 3.0 is a **remarkably disciplined headless simulation foundation paired with a Canvas 2D presentation layer and imperative vanilla DOM UI that have hit hard visual, memory, GC, and scalability ceilings**.

The good news is substantial: the codebase builds cleanly in **2.66 s**, passes strict TypeScript 5.7 (`0` `as any`, `0` `@ts-` suppressions, `0` `TODO/FIXME`), passes **13/13 Vitest suites (78/78 tests)** in **6.97 s** with verified bitwise deterministic replay across 5 full Day/Dusk/Night/Dawn cycles, executes a 20-day headless simulation soak at **0.021–0.030 ms/tick** (~550× faster than the 16.67 ms 60 Hz budget), and enforces strict one-way architectural boundaries via an automated regex guard test.

However, scaling Hollow Hearth into **Rev 4.0** — a modern living island with sculpted hills, rugged mountains, streams, explorable subterranean caves, dynamic weather, autonomous wildlife, rich 3D/2.5D visuals, and a responsive modern UI — exposes **six structural walls** and **eight concrete defects** in Rev 3.0:
1. **Flat single-layer 2D world model where `grid.elevation` is completely unused by rendering, pathfinding, weather, and audio** (`0` reads outside `src/world/`), with `dualShoreMask` allocated and computed as dead memory.
2. **Canvas 2D architectural ceiling:** `144 MB` chunk bitmap cache at `96×96` (already thrashing mobile's 24-chunk LRU cap at `80×80` and breaking desktop's 36-chunk cap at `128×128`), dusk mood-bucket chunk rebuild storms, unbounded `rgbCache` memory leak, uncached per-frame procedural vector sprite re-rasterization (`100k–240k` temp allocs/sec), and `73.7k` array allocs/sec in fog texel updates.
3. **Active `SpatialHashGrid.queryRadius()` hash-collision duplicate-entity bug** (`src/core/spatialHash.ts:110-125`) causing double AoE/snare/Salt-Bell damage and knockback, alongside `O(E × B)` 60 Hz enemy building scans (`1.92M+` checks/sec at scale) and `60 Hz` boss `fogVersion` storms.
4. **Severe UI DOM thrashing & forced synchronous layouts:** `getBoundingClientRect()` reflow after DOM mutation on every `pointermove`, `UiStore.setHoveredTile()` bumping global `store.revision` and triggering full HUD syncs on every tile hovered, and **16 `replaceChildren()` full-subtree teardowns** that nuke active dropdowns, hover states, and keyboard/gamepad focus on every resource tick.
5. **Split-brain simulation debt:** double `onDayStart()` invocation on Dawn dismissal (`timeSystem.ts:403` + `engine.ts:657`), divergent `sea_squall` Moon Modifier schedules (`day % 6 === 3` vs `day % 7 === 0`), and duplicate shrine-discovery systems running at different cadences and radii (`2.5` tiles at 4 Hz vs `4.5` tiles at 1 Hz).
6. **Packaging & PWA hygiene gaps:** Rollup `manualChunks` leaves `340.19 kB` (55% of JS) in the entry chunk, `public/sw.js` does not precache Vite's hashed JS/CSS bundles, `public/art/*` adds `998 KB` (`icon-512.png` alone is `628 KB`), and `index.html` sets `maximum-scale=1.0, user-scalable=no`.

### Operational Health Scorecard (Rev 3.0 Baseline vs. Rev 4.0 Scale Readiness)

| Dimension | Score | Rating | Quantitative Evidence & Key Finding |
| --- | ---: | :---: | --- |
| **Build, Type Safety & Toolchain** | **92 / 100** | Strong | `tsc --noEmit` 1.83 s, `vite build` 0.55 s (`0` errors, `0` `as any`, `0` `@ts-`). Minor hit for unbalanced `manualChunks` (`index.js` = 340 kB) and `sw.js` missing hashed precache. |
| **Automated Test & Determinism Health** | **90 / 100** | Strong | 13/13 suites, 78/78 tests pass in 6.97 s. Covers headless boundaries, 5-day bitwise replay, 100-seed worldgen sweep, v1→v2→v3 save migration, and 20-day soak. Gap: zero real-browser/visual/GPU regression tests; `SpatialHashGrid` collision bug untested. |
| **Architecture & Layer Discipline** | **86 / 100** | Strong | Clean 10-layer DAG; frozen schema-validated registries (`24` buildings, `8` biomes, `12` villagers, `6` pets, `8` enemies, `8` shrines); zero DOM/`Math.random` in headless kernel. Deductions for split-brain `timeSystem`/`engine` phase logic, duplicate shrine/moon code, and `createFlatTestWorld` inside `src/sim/state.ts`. |
| **Persistence & Migration Resilience** | **88 / 100** | Strong | Lossless `v1 → v2 → v3`, CRC32 + `deflate-raw` `HH3.` codes, IDB + `localStorage` dual-slot backup ring, stream DoS cap (16 MB). Must freeze a self-contained v3 translator before Rev 4.0 worldgen changes seed topology. |
| **Simulation Hot-Path Scalability** | **74 / 100** | Fair | Fast today (`0.021–0.030 ms/tick` at ~25 buildings, 6 villagers), **but degrades super-linearly** at scale due to `O(E × B)` 60 Hz scans, `O(V × O)` scans, `57.6k` allocs/sec in `FlowField.sample()`, 60 Hz boss `fogVersion` storms, and `SpatialHashGrid` duplicate-hit bug. |
| **Worldgen & Environmental Extensibility** | **42 / 100** | Bottleneck | Fast 2D island gen (`8.76 ms` avg), **but fundamentally flat 1-layer 2D grid**: `elevation` unread outside worldgen, 6-wedge radial pie layout, no streams/waterfalls, no coastal cliffs, no subterranean cave layer, no weather/climate fields, no autonomous wildlife. |
| **Rendering Performance & Visual Ceiling** | **38 / 100** | Critical | `144 MB` chunk cache at `96×96`, LRU thrash on mobile `80×80`+ and desktop `128×128`, 10× dusk chunk-rebuild storms, unbounded `rgbCache` leak, uncached per-frame vector sprite redraws, `73.7k` fog array allocs/sec, zero 3D height/normal/shadow capability. |
| **UI Performance & Maintainability** | **40 / 100** | Critical | `8,195` LOC imperative DOM (`489` `createElement`, `116` `addEventListener`, `16` `replaceChildren`), forced reflow on every `pointermove`, global `store.revision` bump on tile hover, full dock/drawer teardown on every resource tick, `9` `backdrop-filter` blurs, `user-scalable=no`. |
| **Overall Rev 3.0 Health (for Rev 4.0 Goals)** | **68.8 / 100** | **C+** | **Keep & harden headless kernel (`core`, `content`, `persistence`, `platform`, `audio` synth core); replace `render`, `ui`, and evolve `world` + `sim` for 3D/topography/caves/weather.** |

---

## 1. Build, Typecheck, Test Suite & Bundle Baseline

All commands were executed sequentially against the unmodified workspace on Windows (`Node` + `Vite v6.4.6` + `TypeScript ^5.7.3` + `Vitest v3.2.7`).

### 1.1 Command Execution Summary

| Command | Exit Code | Wall Time | Result Summary |
| --- | :---: | ---: | --- |
| `npm run typecheck` (`tsc --noEmit`) | `0` | **1,828.5 ms** | Strict mode (`strict`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`) — 0 errors, 0 warnings. |
| `npm test` (`vitest run`) | `0` | **6,973.8 ms** | **13/13 test files, 78/78 tests passed** (Vitest internal duration `6.31 s`: transform `1.95 s`, collect `6.92 s`, tests `10.29 s`). |
| `npm run build` (`tsc --noEmit && vite build`) | `0` | **2,657.0 ms** | 88 modules transformed; Vite Rollup bundle completed in **553 ms**. |

### 1.2 Per-Suite Vitest Breakdown & Built-In Benchmarks

| Test File | Tests | Duration | Key Verified Invariants / Measured Benchmarks |
| --- | ---: | ---: | --- |
| `tests/viewport-and-input.test.ts` | 6 | 6 ms | 5 OLED profiles (6 layout tiers), canvas 8.5M px cap, touch hysteresis, gamepad radial deadzone |
| `tests/architecture-and-content.test.ts` | 5 | 11 ms | Zero DOM/Canvas/`Math.random` in headless layers; 11 registries cross-ref + `deepFreeze`; mod patch quarantine |
| `tests/ui-store.test.ts` | 7 | 17 ms | `UiStore` transitions, 2-tap salvage confirm window, seed sanitization |
| `tests/villagers-pets.test.ts` | 5 | 21 ms | Villager schedules, jobs, 5-heart perks, bonds, 6 pet perks |
| `tests/sim-town.test.ts` | 7 | 26 ms | Farming, building, Tinker auto-repair, cabin stoking, crafting, coziness |
| `tests/fog-reclamation.test.ts` | 5 | 51 ms | Dual-layer Miasma monotonicity, daisy-chain safe haven, Sea-Fog surges |
| `tests/persistence-v3.test.ts` | 10 | 68 ms | `HH3.` CRC32 + `deflate-raw` round-trip, lossless `v1 → v2 → v3` migration, backup slot rotation |
| `tests/render-and-audio.test.ts` | 9 | 160 ms | Mock-canvas 6-pass render, chunk LRU cap, `SoundEngine` spatial panning & event cues |
| `tests/pathfinding-and-fog.test.ts` | 4 | 233 ms | **Bench:** `96×96` Dial FlowField rebuild = **0.472 ms avg** (25 runs); time-sliced A* <= 250 nodes/tick |
| `tests/integration-e2e.test.ts` | 4 | 300 ms | Full controller bootstrap, command wiring, save/reload E2E |
| `tests/sim-combat.test.ts` | 11 | 501 ms | Tower targeting, BatteredRuin contract, **5-day bitwise-identical replay checksum** (466 ms) |
| `tests/worldgen.test.ts` | 4 | 3,680 ms | **Bench (100-seed sweep):** avg **8.76 ms** (`64×64`: 5.68 ms, `80×80`: 8.55 ms, `96×96`: 12.16 ms), **100.00%** connectivity |
| `tests/balance-soak.test.ts` | 1 | 5,220 ms | **Bench (20-day 4-archetype soak, 185,100 total ticks):** `cozy_farmer` 0.0276 ms/tick (20/20 survived, 32.5% reclaimed); `lantern_expander` 0.0296 ms/tick (20/20, 75.3% reclaimed, 6 shrines); `town_mayor` 0.0285 ms/tick (19/20, 68.4%); `minimalist` 0.0210 ms/tick (1/20) |

### 1.3 Production Bundle & Static Asset Footprint

| Artifact (`dist/` & `public/`) | Raw Size | Gzip Size | Share / Assessment |
| --- | ---: | ---: | --- |
| `dist/index.html` | 1.42 kB | 0.65 kB | Clean entry, **but** contains `maximum-scale=1.0, user-scalable=no` (accessibility defect). |
| `dist/assets/index-*.css` | 54.99 kB | 10.09 kB | Heavy hand-authored CSS (`3,235` raw LOC across 7 files). |
| `dist/assets/sim-world-*.js` | 137.45 kB | 43.54 kB | Manual chunk (`content/index`, `world/islandGen`, `world/worldState`, `sim/engine`). |
| `dist/assets/render-audio-*.js` | 141.70 kB | 40.49 kB | Manual chunk (`render/renderer`, `audio/soundEngine`). |
| `dist/assets/index-*.js` | **340.19 kB** | **92.11 kB** | **55% of all JS.** Rollup dumps `ui/`, `persistence/`, `platform/`, `app/`, and shared sim/render submodules here because `vite.config.ts:12-20` only lists 6 entry files in `manualChunks`. |
| **Total Code (`HTML + CSS + JS`)** | **675.75 kB** | **186.88 kB** | Zero runtime npm dependencies (`package.json`). `createFlatTestWorld` verified tree-shaken (`0` matches in `dist/`). |
| `public/art/icon-512.png` | 628.44 kB | — | Unoptimized PNG (could be ~40–80 KB quantized/WebP). |
| `public/art/title-hero.jpg` | 212.47 kB | — | Acceptable; WebP/AVIF would save ~45%. |
| `public/art/icon-192.png` + `apple-touch-icon.png` | 178.07 kB | — | Unoptimized PNGs. |
| `public/sw.js` + `manifest.webmanifest` | 2.75 kB | — | **PWA gap:** `sw.js:2-10` only precaches static art + `index.html`, NOT Vite's hashed `dist/assets/*.js|css` bundles, so first-visit offline launch fails unless every chunk was fetched post-activation. |

---

## 2. 10-Layer Codebase Inventory & Architectural Health

Total codebase footprint: **`40,988` LOC (`1,426.9 KB`) across `94` files in `src/`**, **`7,095` LOC across `13` files in `tests/`**, and **`3,885` LOC across `8` files in `docs/`**.

| Layer | Files | Lines | Size (KB) | Largest Files | Architectural Role & Health Verdict |
| --- | ---: | ---: | ---: | --- | --- |
| `src/core` | 7 | 1,117 | 34.2 | `types.ts` (256 L), `schema.ts` (242 L), `events.ts` (233 L) | Pure deterministic primitives. **Preserve**; fix `SpatialHashGrid` duplicate-hit bug & add `layerId`. |
| `src/content` | 13 | 3,393 | 99.5 | `buildings.ts` (874 L), `registry.ts` (301 L), `biomes.ts` (261 L) | Frozen, schema-validated tables + topological mod patches. **Preserve & extend** for caves, weather, wildlife. |
| `src/world` | 9 | 3,334 | 124.7 | `islandGen.ts` (1,030 L), `pathfinding.ts` (478 L), `flowField.ts` (429 L) | Fast SoA 2D grid + OpenSimplex2S + Dial's flow-field + time-sliced A*. **Major redesign needed** for true elevation, hydrology, multi-layer caves, and climate fields. |
| `src/sim` | 15 | 9,380 | 307.1 | `state.ts` (1,549 L), `combatSystem.ts` (1,460 L), `villagerSystem.ts` (1,176 L) | Deterministic 60 Hz engine + 13 systems. **Preserve core kernel**; eliminate `O(E×B)`/`O(V×O)` scans, fix split-brain phase transitions, add weather + ecosystem + cave systems. |
| `src/persistence` | 4 | 3,641 | 119.3 | `schema.ts` (1,558 L), `codec.ts` (1,027 L), `migrations.ts` (854 L) | Robust versioned save pipeline (`HH1→HH2→HH3`). **Preserve & add `v3 → v4` migrator** with frozen v3 geometry adapter. |
| `src/platform` | 4 | 1,781 | 63.3 | `inputManager.ts` (691 L), `webAdapter.ts` (587 L) | Multi-OLED viewport classification, unified pointer/touch/trackpad/gamepad input, IDB+LS storage, haptics. **Preserve & extend** for 3D camera orbit/tilt & cave-layer toggle. |
| `src/render` | 16 | 7,106 | 264.4 | `sprites/buildings.ts` (1,110 L), `chunkCache.ts` (1,061 L), `palette.ts` (605 L) | 6-pass Canvas 2D renderer. **Replace in Rev 4.0** — hit hard memory, GC, and visual-flatness ceilings. |
| `src/audio` | 1 | 1,589 | 63.3 | `soundEngine.ts` (1,589 L) | Zero-dep procedural Web Audio synth + adaptive music + 7 stereo pan buckets. **Preserve musical soul & modularize**; add procedural weather (rain/wind/thunder) & cave reverb/acoustics. |
| `src/ui` | 21 | 8,195 | 298.3 | `townPanel.ts` (816 L), `hud.css` (857 L), `drawers.css` (740 L) | Hand-rolled imperative DOM + 7 CSS files. **Replace in Rev 4.0** with fine-grained reactive UI + design tokens + SVG icons. |
| `src/app` | 3 | 1,451 | 52.8 | `gameController.ts` (1,291 L), `bootstrap.ts` (133 L) | RAF loop, command/event bridge, debug API (`window.__HOLLOW_HEARTH__`). **Refactor** to slim orchestrator without per-frame snapshot/DOM coupling. |
| **Total `src/`** | **94** | **40,988** | **1,426.9** | (+ `vite-env.d.ts`: 1 L) | Clean strict TS (`0` `as any`, `0` `@ts-`, `16` `as unknown as`). |

### Dependency Architecture

```mermaid
flowchart TD
  core["src/core (1,117 L)"]
  content["src/content (3,393 L)"]
  world["src/world (3,334 L)"]
  sim["src/sim (9,380 L)"]
  persistence["src/persistence (3,641 L)"]
  platform["src/platform (1,781 L)"]
  render["src/render (7,106 L) - REPLACE"]
  audio["src/audio (1,589 L) - MODULARIZE"]
  ui["src/ui (8,195 L) - REPLACE"]
  app["src/app (1,451 L) - REFACTOR"]

  content --> core
  world --> content
  world --> core
  sim --> world
  sim --> content
  sim --> core
  persistence --> sim
  persistence --> world
  persistence --> content
  persistence --> core
  persistence --> platform
  render --> sim
  render --> world
  render --> content
  render --> platform
  audio --> sim
  audio --> platform
  ui --> sim
  ui --> content
  ui --> platform
  app --> sim
  app --> world
  app --> persistence
  app --> platform
  app --> render
  app --> audio
  app --> ui
```

**Static Hygiene Verification:**
- `tests/architecture-and-content.test.ts:28-54` validates all headless sources (`core`, `content`, `world`, `sim`, `persistence`) contain zero `window`, `document`, `HTMLCanvasElement`, `OffscreenCanvas`, `localStorage`, `indexedDB`, `navigator`, `Math.random`, or upward imports from `render`/`audio`/`ui`/`app`. **0 violations.**
- `as any`: **0** | `@ts-ignore` / `@ts-expect-error`: **0** | `TODO` / `FIXME` / `HACK`: **0** | `as unknown as`: **16** (mostly browser API feature-detection and mock contexts).

---

## 3. Deep Performance, GC & Scalability Bottleneck Analysis

### 3.1 Rendering Pipeline Hot Paths & Canvas 2D Ceiling (`src/render/`)

| Bottleneck | Exact Source Location | Measured / Quantified Impact | Why It Fails at Rev 4.0 Scale |
| --- | --- | --- | --- |
| **144 MB Terrain Bitmap Cache & LRU Thrash Cliff** | `src/render/chunkCache.ts:47-51, 230-331, 395-418` | Each chunk is `1024×1024×4B = 4 MB` desktop (`36` cap = **144 MB**); `768×768×4B = 2.36 MB` mobile (`24` cap = **56.6 MB**). Compare with `0.87 MB` for the entire `96×96` headless world+nav grid (**165× ratio**). | At `80×80` (`25` chunks) or `96×96` (`36` chunks), zooming out on `mobile-crisp` (cap `24`) evicts visible chunks **every single frame**, triggering perpetual `2`-chunk/frame rebuild thrashing. At `128×128` (`64` chunks), even `desktop-rich` thrashes continuously. |
| **Dusk/Dawn 10-Wave Chunk Rebuild Storm** | `src/render/palette.ts:434-440` + `src/render/chunkCache.ts:287-292` | `getMoodBucketKey` quantizes dusk into 11 discrete keys (`day:0..day:10`). Each bucket tick invalidates **all resident chunks simultaneously**, forcing up to `36` full `16×16` chunk bakes (18 frames at 2/frame) with visible color-mismatch seams between adjacent chunks. | At 3× simulation speed, a 25–36 chunk viewport never finishes baking one dusk bucket before the next bucket invalidates everything again. Dynamic weather lighting/wetness cannot be baked into CPU offscreen bitmaps without multiplying this storm by 10×. |
| **Unbounded `rgbCache` Memory Leak & Color String GC** | `src/render/palette.ts:271-334` + `src/render/sprites/flora.ts:24-215` | `rgbCache` (`Map<string, RGB>`) grows forever with no eviction cap. Every visible obstacle calls `lerpHex(...)` 3–5 times **per frame** (`flora.ts:30, 34-36, 59, 69-72, 91-93, 125`) and allocates inline tuple arrays (`tiers`, `puffs`, `shards`, `logs`). | For `250` visible obstacles at 60 FPS: **~150,000 short-lived array/string allocations/sec** plus thousands of unique interpolated `#rrggbb` entries leaked permanently into `rgbCache`. |
| **Zero Sprite Caching (Per-Frame Procedural Vector Rasterization)** | `src/render/entityRenderer.ts:149-319`, `src/render/sprites/*.ts` (`2,449` L) | Every tree, boulder, cottage, turret, villager, pet, and enemy executes 15–80 immediate Canvas 2D path/arc/quadraticCurve/fill/stroke calls **every frame**, preceded by a full linear scan of all 9 entity `Map`s (no spatial render culling index). | Adding denser multi-layered forests, wild fauna herds, weather-swaying flora, and elevation stratification will collapse 60 FPS on mobile/4K (`MAX_BACKING_PIXELS = 8.5M px`). |
| **Fog Texel Update Allocation Storm & Non-World-Locked Wisps** | `src/render/fogRenderer.ts:126-206, 274-295` | `updateFogTexels()` allocates **two 4-element arrays (`subM`, `subS`) per tile**: at `96×96`, that is **18,432 arrays per fog tick** = **73,728 allocs/sec at 4 Hz** (or up to **1.1M/sec** during Brine Herald boss 60 Hz `fogVersion` spikes!). Plus `compCanvas` tiles `wispPattern` in screen pixels without zoom scaling, causing mist texture scale to drift when zooming. | CPU `putImageData` + `0.25x` `source-atop` software compositing cannot deliver volumetric/height-graded fog, mountain mist layers, or lightning-illuminated rain clouds. |
| **Unbatched Particles & Ocean Surf** | `src/render/particleRenderer.ts:423-489`, `src/render/worldRenderer.ts:217-274` | Despite the Float32Array particle ring buffer (`1,024` slots), rendering calls `rgba(color, fade)` (string alloc + CSS parse) and individual `beginPath/arc/fill` (plus `save/translate/rotate/restore` per leaf) **for every particle** and **every shallow-water tile** per frame. | Rain sheets (500–2,000 droplets), blowing autumn leaves, puddles, fireflies, and cave spores require GPU instancing / point shaders, not CPU 2D arcs. |
| **Unused `elevation` & Dead `dualShoreMask` Memory** | `src/render/chunkCache.ts:435-509, 812-899`, `src/world/autotile.ts:47-62` | Static search confirms **`grid.elevation` has 0 references anywhere in `src/render/`** and `grid.dualShoreMask` (`(W+1)×(H+1)`) is **never read anywhere** — `drawDualGridTransitions()` recomputes the 4-bit land mask from `terrainId` from scratch on every chunk bake. | Terrain renders as a completely flat 2D pancake with zero hill shading, cliff faces, contours, or elevation depth. |
| **Redundant 4 Hz Minimap & Chunk Miasma Hashing** | `src/render/chunkCache.ts:280-286`, `src/render/minimapRenderer.ts:82-185` | `grid.fogVersion` is shared by both permanent `islandMiasma` AND volatile `seaFogCurr`. Every 4 Hz night tick (or 60 Hz boss tick!), `ChunkTerrainCache` re-hashes `18×18 = 324` tiles per visible chunk (`~11,664` tile reads) even when `islandMiasma` did not change, and `MinimapRenderer` repacks all `9,216` pixels calling `hexToRgb()` per tile. | Splitting `miasmaVersion` vs `seaFogVersion` immediately eliminates unnecessary night-time chunk hashing. |

### 3.2 Simulation & Pathfinding Hot Paths (`src/sim/`, `src/world/`, `src/core/`)

Headless tick cost is currently excellent (`0.021–0.030 ms/tick` in 20-day soaks), because soak towns stay small (`17–25` buildings, `1–6` villagers, `80×80` map). Under Rev 4.0's larger worlds (`128×128+`, `150+` buildings/walls, `18+` villagers, `100+` wildlife agents, `160` raid enemies), **five super-linear bottlenecks and active bugs emerge**:

1. **Active Bug — `SpatialHashGrid.queryRadius()` Returns Duplicate EntityIds (`src/core/spatialHash.ts:110-125`):**
   - `SpatialHashGrid` hashes `(cx, cy)` into a fixed `2048`-bucket open-chained table (`cellSizeTiles = 4`) without storing `(cx, cy)` per slot or tracking a `queryEpoch` visited stamp.
   - Whenever two cells inside `[minCx..maxCx] × [minCy..maxCy]` collide in the hash table (birthday collision probability **~14.6%** for a 5×5 cell tower query, **~45%** for a 7×7 query), the **same entity is returned twice in `outIds`**.
   - `combatSystem.ts` iterates `outIds` blindly without deduplication in Bramble Snare (`563-574`), Salt-Bell Ward (`590-622`), and splash projectiles (`887-892`), causing **phantom double damage and double knockback on the same tick**.
   - Furthermore, `SpatialHashGrid` has no `layerId` dimension — surface and subterranean cave entities at the same `(x, y)` would collide in radius queries.
2. **`O(E × B)` Linear Building Scans at 60 Hz (`src/sim/systems/combatSystem.ts:318-340, 930-977, 1175, 1232, 1249`):**
   - Every ground enemy scans ALL `state.buildings.values()` every tick (`1175`) to check melee/ranged reach; flying enemies and `cinder_imp`s scan ALL buildings **twice per tick** (`1232`, `1249`). Every firing tower also scans ALL buildings for nearby beacon damage multipliers (`325`).
   - Because `briar_wall` segments are stored as individual `BuildingEntity` entries in `state.buildings`, a walled town of `150` buildings × `160` enemies × `60 Hz` = **1.44M–2.88M building checks/sec** (instead of `O(1)` 3×3 tile lookup on `grid.buildingAt[]` or spatial hash).
3. **`FlowField.sample()` Per-Tick Heap Allocations (`src/world/flowField.ts:418-473`):**
   - Dial's 32-bucket `rebuild()` is zero-allocation and blazingly fast (**0.472 ms** at `96×96`, scaling linearly to ~0.84 ms at `128×128` and ~3.4 ms at `256×256`).
   - However, `sample(wx, wy)` allocates **5 temporary arrays** (`corners` + 4 inner tuples at lines `432-437`) plus a `{ vx, vy, dist }` result object on **every call** — `160` enemies × `60 Hz` = **57,600 temporary objects/sec** in enemy steering alone.
4. **60 Hz Brine Herald Boss `fogVersion` Storm (`src/sim/systems/combatSystem.ts:1053-1081, 1137`):**
   - `depositBossSeaFogTrail()` runs inside 60 Hz `stepEnemies()` and increments `grid.fogVersion++` (`1079`) every tick the boss touches new tiles, bypassing the strict 4 Hz fog cadence and forcing `FogRenderer`, `MinimapRenderer`, and `ChunkTerrainCache` to rebuild up to **15× faster than intended**.
   - Similarly, `fogSystem.ts:298` re-stamps ALL ward emitters across the entire map at 4 Hz whenever any `dread_lantern` or `brine_herald` is alive.
5. **`O(V × O)` & `O(V × B)` Un-Spatialized Villager AI + Per-Frame Snapshot Alloc (`src/sim/systems/villagerSystem.ts:630, 803, 864, 1024`; `src/sim/state.ts:1430-1485`):**
   - Woodcutters (`630`) and Stone Masons (`803`) linearly scan all `state.obstacles.values()` (300–700+ entries) at 6 Hz per worker instead of probing local tiles via `grid.obstacleAt[]`.
   - Tinkers (`864`) and Night Watch (`1024`) allocate & sort arrays over all `state.buildings.values()` at 6 Hz.
   - `buildWorldSnapshot()` (`state.ts:1430-1485`) allocates a fresh `WorldSnapshot` object + `[...cachedStaticLights, ...watchLights]` spread copy **every single render frame** during dusk/night.
   - `SimulationEventBus.emit()` (`src/core/events.ts:202, 221-225`) silently drops frame events beyond `MAX_BUFFERED_FRAME_EVENTS = 512` (reachable during large waves/AoE bursts) while still invoking sync listeners.

### 3.3 Worldgen & Spatial Model Scalability Limits (`src/world/`)

While `islandGen.ts` is clean, deterministic, and fast (**8.76 ms avg** across 100 seeds, **100%** connectivity), its data model **cannot represent Rev 4.0's living island** without structural redesign:

| Rev 4.0 Requirement | Rev 3.0 Implementation (`src/world/`) | Hard Structural Limit |
| --- | --- | --- |
| **Rolling Hills, Ridges & Rugged Mountains** | `elevation: Float32Array` clamped `[0,1]`; `<0.6%` isolated 1-tile `CLIFF_ROCK` pixels (`biomes.ts:410, 438-461`); Cabin clearing flattened to `0.50` (`islandGen.ts:568`). | No ridge noise, hydraulic/thermal erosion, slope array (`slopeX`/`slopeY`), elevation tiers/terraces, cliff faces, or slope-weighted movement costs. `elevation` is never read outside `src/world/`. |
| **Coastal Sea Cliffs & Organic Geography** | Hard `DEEP_OCEAN_MOAT_WIDTH = 5` border; `coastalDist <= 2` forced to `BIOME_HAUNTED_SHOALS` (`biomes.ts:214`); 6 forced 60° radial pie wedges around Cabin (`biomes.ts:156-172`). | Every island has an identical concentric circular beach ring and radial pie-slice biome distribution; impossible to generate headlands, sea cliffs, mountain ranges, or sheltered valleys. |
| **Winding Streams, Ponds & Waterfalls** | **Absent.** Only `DEEP_OCEAN` (`0`) and `SHALLOW_WATER` (`1`) exist (`world/types.ts:24-35`). | No freshwater elevation flow routing, river carving, waterfalls across cliff steps, bridge tiles, or crop irrigation proximity. |
| **Explorable Caves & Subterranean Caverns** | **Absent.** Flat single-layer `idx = ty * width + tx` (`world/types.ts:71`). | Cannot store overlapping surface terrain AND underground caverns/tunnels/resources/shrines at the same `(tx, ty)`, nor route entities/lighting/camera/audio between surface and cavern layers. |
| **Dynamic Weather & Atmospheric Simulation** | Global cosine wind vector (`windAngle = tick * 0.0015` in `fogSystem.ts:349`) + 5 discrete night `MoonModifier` multipliers. | Zero climate/weather fields (`temperature`, `humidity`, `pressure`, `windX/Y`, `wetness/puddles`, `precipitation`, `lightning`), zero shelter-seeking behavior, and no weather influence on flora sway, water ripples, crop hydration, or audio. |
| **Autonomous Living Island Ecology** | Static `ObstacleEntity` map + max 6 player pets + night-only enemies. | Zero wildlife entity archetype/budget, flocking/herding AI, circadian ambient fauna (deer, crows/owls, fireflies, shore crabs, stream fish, dusk cave bats), or flora growth/regeneration independent of the player. |
| **Large Island Scaling (`128×128`–`256×256`)** | `MapSizePreset = 64 | 80 | 96` (`core/types.ts:3`). Headless RAM = **97 B/tile** (`0.87 MB` at `96×96`, `1.55 MB` at `128×128`, `6.06 MB` at `256×256`). | Headless SoA scales cleanly up to `256×256` (`~6 MB` RAM), **except** `FlowField.rebuild` (`~3.4 ms` at `256×256`, should be chunked/hierarchical or throttled <= 4 Hz), `islandGen` Bridson/BFS passes (`ensureLandConnectivity` has an `O(B1 × B2)` boundary-pair loop at `islandGen.ts:268-283`), and Canvas 2D `ChunkTerrainCache` explodes past GPU/RAM limits above `96×96`. |

### 3.4 UI Layer DOM Thrashing, Forced Reflows & Architecture Debt (`src/ui/`)

Static inspection of `src/ui/` (`14` TS files = `4,960` L + `7` CSS files = `3,235` L) exposed severe runtime DOM and maintainability problems:

1. **Forced Synchronous Reflow (`Layout Thrashing`) on Every Mouse Move:**
   - `GameController.handleHoverWorld()` (`src/app/gameController.ts:1075-1092`) calls `screenToWorld()` → `gameCanvas.getBoundingClientRect()` (`853`) AND `hudShell.updateCursorChip()` → `toastsAndChips.ts:188-202`, which writes `textContent` + removes `.is-hidden`, **immediately reads `cursorChipEl.getBoundingClientRect()` (forcing synchronous style + layout recalculation!)**, then writes `style.left`/`style.top` (triggering another layout pass instead of GPU `transform: translate3d()`).
2. **Mouse Hover Triggers Full HUD Sync Across All Top/Dock/Drawer Views:**
   - Moving the cursor to a new tile calls `store.setHoveredTile()` (`store.ts:326-333`), which increments global `store.revision++` and invokes `HudShell`'s subscriber (`hudShell.ts:144-152`) → `syncViewModel()`.
   - Because `syncKey` (`hudShell.ts:209`) includes `this.store.getRevision()`, **every single tile hover** re-runs `titleOverlay.sync()`, `toastsAndChips.syncDawnSummary()`, `topBar.sync()` (~25 DOM text/style/class mutations + full Pantry `replaceChildren()` if open!), `onboardingGuide.sync()`, `dockBar.sync()`, and `sideDrawer.sync()`.
3. **16 Full-Subtree `replaceChildren()` Teardowns Break Interaction & Focus:**
   - Every panel uses coarse dirty keys (`vm.revision` or resource counts) and destroys its entire DOM tree with `replaceChildren()`, recreating **489 `createElement` templates and 116 `addEventListener` closures**:
     - `dockBar.ts:184-199`: Destroys and recreates every build/seed button whenever `timber`, `stone`, `embers`, or `witchstone` changes (every tree chop, drop pickup, or enemy death!).
     - `townPanel.ts:128-139`: Destroys the entire Town Roster / Character Card / Bonds Web on every `vm.revision` OR every 10 in-game minutes (`Math.floor(vm.clockHour * 6)`), **closing open `<select>` job dropdowns mid-selection** and resetting scroll & gamepad focus.
     - `inspectorPanel.ts:44-54`: Destroys the entire Inspector on every `vm.revision` (every combat hit/drop while inspecting a tower!).
     - `topBar.ts:521-523, 538`: Destroys the Pantry popover on every `sync()` (including mouse tile hovers!).
4. **CSS & Visual Ergonomics Debt (`3,235` LOC / `54.99 kB` minified):**
   - **9 `backdrop-filter`** glass blur surfaces across `hud.css`, `drawers.css`, `layout.css`, `overlays.css` compound GPU overdraw on mobile OLEDs and 4K TVs (especially layered over an animated 3D/WebGL canvas).
   - **Emoji-dependent iconography** throughout `content/` and `ui/` (`🔥`, `🏡`, `🏘️`, `🐈`, `📖`, `⚙️`, `🎃`) renders inconsistently across Windows Segoe UI Emoji, macOS Apple Color Emoji, and Linux/Android fonts, undermining cohesive storybook art direction.

### 3.5 Persistence, Platform & Audio Scalability Notes

- **Persistence (`src/persistence/` — Strong, One Critical Rev 4.0 Migration Note):**
  - `SaveManager` + `codec.ts` + `migrations.ts` is one of the strongest subsystems in the repo: dual-slot active/backup ring, IndexedDB primary + `localStorage` fallback, IEEE 802.3 CRC32 + `CompressionStream('deflate-raw')` with 16 MB DoS decompression guard, and lossless `v1 → v2 → v3`.
  - **Rev 4.0 Coupling Warning:** `encodeStateToV3Payload()` (`codec.ts:269-350`) stores tile deltas (`reclaimedRle`, `tileFlagDeltas`, `clearedObstacleTiles`) as flat `ty * width + tx` indices relative to deterministic `generateIsland(v3)`. Because Rev 4.0 will overhaul worldgen (topography, hydrology, caves), **Rev 4.0 must keep a self-contained v3→v4 migration adapter** (just as `migrations.ts` kept self-contained v1/v2 translators) that maps legacy HH3 buildings/villagers/pets/shrines/wallet/reclaimedPct cleanly onto the new Rev 4.0 island without blocking Rev 4.0 terrain generation.
- **Platform (`src/platform/` — Strong, Minor Refinements Needed):**
  - `viewport.ts` (`6` layout tiers, safe-area insets, `8.5M` pixel budget) and `inputManager.ts` (700 ms touch hysteresis, trackpad auto/zoom, W3C Gamepad polling with 0.15 radial deadzone and D-pad repeat) are clean and well-tested.
  - **Minor issues:** `webAdapter.ts:637` calls `readSafeAreaInsets()` (appends/removes a DOM probe + `getComputedStyle`) on every viewport event; `inputManager.ts:327` calls `stageEl.getBoundingClientRect()` on gamepad zoom; needs orbit/tilt/elevation-layer input actions for 3D + caves.
- **Audio (`src/audio/soundEngine.ts` — Strong Musical Soul, Monolithic File):**
  - `1,589` lines in a single file, cleanly event-driven (zero UI string parsing), zero-GC 7-bucket stereo panner, DynamicsCompressor, warm kalimba Day + 3/4 D-harmonic-minor Night waltz + Dawn Maj7 shimmer + 4 ambient beds (breeze, hearth, ocean surf, sea-fog drone).
  - **Missing for Rev 4.0:** Modularization into `musicSequencer`, `sfxSynth`, `ambientBeds`; procedural weather audio (gentle rain → storm downpour, wind gusts, thunder rumbles); cave acoustic bus (lowpass + wet reverb/drip ambience when entering subterranean caverns).

---

## 4. Concrete Bugs & Architecture Debt Register

| Priority | Category | File & Line(s) | Exact Issue & Impact |
| :---: | --- | --- | --- |
| **P0** | Sim Correctness | `src/core/spatialHash.ts:110-125` + `src/sim/systems/combatSystem.ts:563, 590, 887` | `queryRadius()` does not check `(cx, cy)` or deduplicate visited slots across hash collisions (~14.6% on 5×5 cell queries), causing **duplicate EntityIds** → double AoE/snare/Salt-Bell damage & knockback. |
| **P0** | Render Memory / Perf | `src/render/palette.ts:271-334` + `src/render/sprites/flora.ts:30-215` | Unbounded `rgbCache` memory leak fed every frame by per-obstacle `lerpHex()` string allocations (~150k temp allocs/sec). |
| **P0** | UI Perf / UX | `src/ui/toastsAndChips.ts:188-202` + `src/ui/store.ts:326-333` + `src/ui/hudShell.ts:144, 209` | Forced synchronous reflow (`getBoundingClientRect` after DOM write) on every `pointermove`; tile hover bumps global `store.revision` and re-syncs all HUD views; `replaceChildren()` tears down dock & open `<select>` dropdowns on every resource tick. |
| **P1** | Sim / Render Coupling | `src/sim/systems/combatSystem.ts:1053-1081, 1137` | Brine Herald boss increments `grid.fogVersion++` at **60 Hz** inside `stepEnemies()`, triggering 60 Hz fog/minimap/chunk re-hashing instead of 4 Hz. |
| **P1** | Sim Logic Bug | `src/sim/systems/timeSystem.ts:388-411` + `src/sim/engine.ts:268-278, 650-671` | Dismissing Dawn Summary calls `onDayStart()` **twice** (`timeSystem.ts:403` and `engine.ts:657`), duplicating coziness/progression/fog reset work and splitting phase authority. |
| **P1** | Sim Logic Divergence | `src/sim/systems/timeSystem.ts:83` vs `src/sim/systems/waveSystem.ts:62` | Divergent `sea_squall` schedule formulas: `day % 6 === 3` in `timeSystem.ts` vs `day % 7 === 0` in `waveSystem.ts`. |
| **P1** | Sim Redundancy | `src/sim/systems/fogSystem.ts:196-250` vs `src/sim/systems/progressionSystem.ts:76-93` | Duplicate shrine-discovery implementations running simultaneously with mismatched base radii (`2.5` tiles at 4 Hz vs `4.5` tiles at 1 Hz). |
| **P1** | Render Scalability | `src/render/chunkCache.ts:47-51, 280-292` + `src/render/palette.ts:434-440` | `144 MB` desktop / `56.6 MB` mobile bitmap cache thrashes LRU on mobile `80×80`+ and desktop `128×128`; 11 dusk buckets trigger rolling chunk-rebuild storms; `dualShoreMask` is unused dead memory. |
| **P1** | Sim Scalability | `src/sim/systems/combatSystem.ts:318, 930, 1175` + `src/world/flowField.ts:432-437` | `O(E × B)` 60 Hz building scans (up to 2.88M checks/sec at scale) and `57.6k` temp array/object allocs/sec in `FlowField.sample()`. |
| **P2** | Security Hygiene | `src/core/schema.ts:207-261` | `applyPathOp()` does not reject `__proto__`, `constructor`, or `prototype` path segments if third-party `ModPack` JSON is ever loaded. |
| **P2** | Build / PWA / A11y | `vite.config.ts:12-20`, `public/sw.js:2-10`, `index.html:7`, `public/art/icon-512.png` | Entry chunk holds 55% of JS (340 kB); SW omits hashed Vite assets from precache; `maximum-scale=1.0, user-scalable=no` fails accessibility audits; unoptimized 628 KB PNG icon. |
| **P2** | Code Hygiene | `src/sim/state.ts:749-1026`, `src/core/events.ts:202` | `createFlatTestWorld` (277 L test stub) lives in production `src/sim/state.ts`; `SimulationEventBus` silently drops frame events past 512/frame. |

---

## 5. Keep vs. Refactor vs. Replace Matrix for Rev 4.0

| Subsystem / Layer | Verdict | Rationale & Exact Rev 4.0 Action |
| --- | :---: | --- |
| **`src/core/`** (PRNG, Clock, Commands, EventBus, Schema) | **KEEP + HARDEN** | Deterministic `sfc32` PRNG, fixed 60 Hz accumulator, typed command queue, and schema validator are rock-solid. Fix `SpatialHashGrid` (add cell-coord/epoch dedup + `layerId` + building/wildlife flags), guard `applyPathOp` against prototype keys, and raise/ring-buffer `SimulationEventBus` capacity. |
| **`src/content/`** (11 Frozen Registries + Mod Loader) | **KEEP + EXTEND** | Zero-dangling-reference validated data tables are a superpower. Extend schemas for terrain elevation/slope traits, cave biomes/resources, weather states, and autonomous wildlife species; replace raw emoji icons with typed icon asset IDs. |
| **`src/persistence/`** (SaveManager, Codec, Migrations) | **KEEP + EXTEND** | Preserve the IDB+LS dual-slot ring, CRC32 + `deflate-raw` codec, and `v1→v2→v3` migrations verbatim. Add `SAVE_VERSION = 4` (`HH4.`) plus a frozen self-contained `v3 → v4` migrator (mapping HH3 layouts onto Rev 4.0's new terrain/cavern world). |
| **`src/platform/`** (Viewport, InputManager, WebAdapter) | **KEEP + EXTEND** | 5-profile Multi-OLED scaling, 700 ms touch hysteresis, trackpad mode, and Gamepad D-pad/stick polling are production-grade. Add 3D camera orbit/tilt gestures, subterranean layer toggle hotkeys/buttons, and cached stage bounds (remove per-frame `getBoundingClientRect`). |
| **`src/audio/`** (Procedural Web Audio Synth) | **KEEP CORE + MODULARIZE** | Keep the cozy-spooky musical identity (kalimba Day, 3/4 Night waltz, Dawn Maj7, stereo pan buckets, compressor). Split the 1,589-line monolith into modules and add procedural weather (rain/gale/thunder) + subterranean cave reverb/drip acoustic beds. |
| **`src/world/`** (WorldGrid, IslandGen, FlowField, A*) | **MAJOR REDESIGN** | Retain `OpenSimplex2S`, Dial's O(V+E) `FlowField` (zero-alloc `sample()`!), and epoch-stamped `TimeSlicedAStar` + `ReservationManager`. Redesign `WorldGrid` into a **multi-layer SoA terrain + hydrology + climate + cavern model** with real elevation/ridges/cliffs, streams/ponds, cave entrances + connected cavern graphs, and slope-aware navigation. |
| **`src/sim/`** (60 Hz Headless Engine & 13 Systems) | **REFACTOR + EXPAND** | Keep headless 60 Hz determinism and 100% of core town/farming/pet/shrine/combat gameplay loops. Fix `O(E×B)`/`O(V×O)` scans via grid/spatial indexing, unify phase/moon/shrine authority, separate `miasmaVersion` vs `seaFogVersion`, move `createFlatTestWorld` into `tests/`, and add **WeatherSystem**, **WildlifeEcologySystem**, and **CavernSystem**. |
| **`src/render/`** (Canvas 2D 6-Pass Renderer) | **FULL REPLACE** | Canvas 2D cannot deliver sculpted 3D hills/mountains, real dynamic lighting/shadows, volumetric weather/fog, subterranean caverns, or GPU-instanced lush forests at 60 FPS across 4K/mobile without blowing past memory (`144 MB` chunk cap) and CPU budgets. Replace with a modern WebGL2/WebGPU 3D/2.5D engine driven purely by `WorldSnapshot` + `SimEvent`. |
| **`src/ui/`** (Imperative Vanilla DOM + 3.2k LOC CSS) | **FULL REPLACE** | Replace hand-rolled `createElement`/`replaceChildren` panels with a lightweight reactive component stack + fine-grained signals/subscriptions, GPU-composited cursor overlays, crisp custom SVG iconography, design tokens, reduced blur overdraw, and zero forced reflows. |
| **`src/app/`** (`GameController`, `vite.config.ts`, `sw.js`) | **REFACTOR** | Slim down `GameController` (split world-picking/input routing from RAF loop), fix Vite `manualChunks` & `sw.js` asset precaching, optimize `public/art/*`, and remove `user-scalable=no` from `index.html`. |

---

## 6. Architectural Constraints & Recommendations for Rev 4.0

### For `@tech-researcher` (Engine, UI Stack & Performance Budgets)
1. **Rendering Engine Replacement Imperative:** Rev 3.0's Canvas 2D renderer consumes **144 MB** of terrain bitmaps at `96×96`, thrashes LRU on mobile `80×80`+ and desktop `128×128`, burns CPU on per-frame vector paths (`150k+` temp allocs/sec), and discards `grid.elevation`. Moving to a GPU-accelerated WebGL2/WebGPU engine (e.g., Three.js instanced stylized 3D diorama with heightmap mesh + instanced flora/buildings + custom weather/fog/water shaders + real shadow maps & point lights) eliminates the bitmap memory wall, enables true hills/mountains/cliffs/caves, and scales cleanly to `128×128–256×256` at 60 FPS on Desktop/4K/Mobile.
2. **UI Framework Replacement Imperative:** Rev 3.0's `8,195`-line vanilla DOM layer suffers from `16` full-subtree `replaceChildren()` teardowns, forced `getBoundingClientRect()` reflows on `pointermove`, and hover-induced global `store.revision` thrashing. A fine-grained reactive UI layer (e.g., **Preact + Signals** or **SolidJS**, <10 kB gzip) cleanly decouples high-frequency hover/clock/resource bindings from structural list renders, prevents `<select>`/focus loss, and slashes UI LOC.
3. **Preserve Headless Node/Vitest Simulation Speed:** Whatever rendering/UI stack is chosen MUST stay strictly behind `WorldSnapshot` + `SimEvent` + `GameCommand` boundaries so `src/{core,content,world,sim,persistence}` keeps **zero GPU/DOM dependencies** and retains sub-millisecond Vitest verification (`<= 0.5 ms/tick`, full suite `< 10 s`).
4. **Hard Performance & Memory Budgets to Target for Rev 4.0:**
   - Headless tick (`128×128`, 160 enemies, 18 villagers, 80 wildlife, 150 buildings): **<= 0.5 ms avg / <= 2.0 ms p99** (zero per-tick heap allocations in `FlowField.sample()`, `SpatialHashGrid.queryRadius()`, and `WorldSnapshot` reuse).
   - Terrain + World GPU Memory: **<= 48 MB total VRAM** (vs. Rev 3.0's 144 MB CPU/2D chunk bitmaps).
   - Draw calls: **<= 120 draw calls/frame** via GPU instancing for trees, grass, rocks, walls, paths, crops, particles, and rain.
   - Initial JS + CSS Gzip Budget: **<= 350 kB gzip** (even with Three.js + Preact, via clean chunk splitting and lazy-loaded drawers/audio) + optimize `public/art/*` from `998 KB` down to `< 250 KB`.

### For `@world-designer` (Worldgen, Caves, Weather & Simulation Architecture)
1. **Multi-Layer World Topology (`SurfaceLayer` + `CavernLayer`):** Replace the single flat `WorldGrid` with an explicit layered model:
   - **Surface Grid (`128×128` default, `96/128/160` presets):** Continuous `elevation: Float32Array` (real hills, rolling ridges, mountain peaks, coastal cliffs), derived `slope: Float32Array`, `waterDepth` + `streamFlowDir` (freshwater streams/ponds/waterfalls), `moisture`, `temperature`, `wetness`, `canopyDensity`, `biomeIndex`, plus decoupled `miasmaVersion` and `seaFogVersion`.
   - **Subterranean Cavern Layer (`CavernNetwork`):** Discrete cave-mouth portals embedded into hill/mountain cliff faces linking surface `(tx, ty)` to connected underground cavern rooms/tunnels (`layerId = 1`) with their own `moveCost`, `cavernWallMask`, bioluminescent light emitters, witchstone crystal veins, underground springs, shrines, cave bats, and storm-shelter tags.
2. **Spatial & Navigation Upgrades:**
   - Upgrade `SpatialHashGrid` to be **layer-aware** (`layerId`), collision-deduplicated, and index **buildings, wildlife, and obstacles** alongside enemies/villagers/pets — eliminating all `O(E × B)` and `O(V × O)` loops.
   - Upgrade `FlowField` and `TimeSlicedAStar` to factor **elevation slope cost** (impassable cliff steps, slower uphill mountain trails, carved stone stairs/bridges across streams) and per-layer navigation graphs.
3. **Dynamic Weather & Living Ecology Integration:**
   - Replace the static `MoonModifier`-only night system with a continuous deterministic **Weather & Atmosphere State Machine** (pressure, wind vector, humidity, temperature → Clear Golden Autumn, Leaf Gales, Rolling Mist, Autumn Drizzle, Thunderstorm + Lightning, Moonlit Frost) feeding directly into `stepSeaFogDiffusion`, crop auto-watering, villager cloaks/shelter AI, wildlife activity, 3D shader uniforms, and procedural Web Audio.
4. **Lossless `HH3 → HH4` Save Migration Contract:**
   - Because Rev 4.0 changes island topography and generator math, **do NOT reuse `generatorVersion: 3` indices in Rev 4.0 saves**. Freeze a self-contained v3 payload translator in `src/persistence/migrations.ts` that deterministically extracts a player's HH3 resources, cabin tier, buildings, villagers (with friendships/bonds), adopted pets, cleansed shrines, and reclamation progress, and re-anchors them onto the Rev 4.0 island's starting clearing & biome shrines cleanly.
