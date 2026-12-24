# Hollow Hearth Rev 5.0 — Systemic Sandbox, Emergent Life-Sim & Fluid Adaptive Architecture Blueprint

**Date:** 2026-12-25  
**Author:** Principal Systemic Game Designer & Modular Architecture Lead (`emergent-game-designer`)  
**Status:** Authoritative Rev 5.0 Design, Contracts & Parallel Engineering Blueprint  
**Workspace:** `C:\Games\Crocodilian\hollow-hearth`  
**Supersedes:** Rev 4.0 (`docs/design/rev4-redesign-blueprint.md`)  
**Synthesized Evidence & Aligned Contracts:**
- **Live Chrome Playtest, Form-Factor Morphing, WCAG 2.2/XAG & Pixel 11 Pro PWA Audit:** [`docs/audit/rev4-qa-playtest-and-accessibility.md`](../audit/rev4-qa-playtest-and-accessibility.md) (`@qa-playtester` — empirical proof of `MORPH-1..6`, `PWA-1..4`, `A11Y-1..10`, `BUG-1..6`, and emergent depth critique)
- **Verified Open-Source Tech, Fluid Adaptive & Closed-Loop Governor Spec:** [`docs/audit/oss-tech-and-adaptive-architecture.md`](../audit/oss-tech-and-adaptive-architecture.md) (`@oss-tech-scout` — npm-verified runtime/dev stack, zero-tier fluid & foldable engine, 8-rung `AdaptivePerfGovernor`, WCAG 2.2/XAG suite)

---

## 0. Vision, Invariants & Empirical Defect Traceability

### 0.1 The Rev 5.0 Creative & Architectural Leap
Hollow Hearth Rev 4.0 proved that a browser-native 3D storybook autumn diorama can run cleanly at `129–135 FPS` (`7.55 ms` avg, `0.05 ms/tick` headless sim, `0` leaks). Yet empirical live playtesting proved two major gaps:
1. **Gameplay Still Feels Like a Scripted Diorama Checklist:** Villagers run on rigid clock-blocks without memories, moods, rumors, or legible wishes; weather never triggers world-altering elemental loops; 83 wild creatures are passive scenery; and the island cannot be sculpted or customized as a true creative sandbox.
2. **Hardcoded Device Tiers, Fragile PWA & Accessibility Gaps Break Real Devices:** Six discrete `LayoutTier` buckets smash the top bar by `250×40 px` on `1024×768`, shove the Dock `-87 px` off-screen on `915×412` when a drawer opens, break `--ui-scale` (`0 px` effect at `160%`), fail Pixel 11 Pro first-install offline relaunch (`6× 503 Offline`), hijack keyboard `Space`/`Enter` on focused HUD buttons, and ship zero loaded web fonts or sound captions.

**Hollow Hearth Rev 5.0 transforms the game on both axes simultaneously:**
- **Multiplicative Systemic Sandbox & Emergent Life-Sim:** Inspired by *Breath of the Wild*'s 3-rule Chemistry Engine, *Far Cry 2*/*Noita* wind-driven fire ecology, Dave Mark's *Infinite Axis Utility System (IAUS)*, *RimWorld*/*The Sims* Moodlets & Social Memory Graphs, and *Tiny Glade*'s zero-failure tactile landscaping — every element (`heat`, `moisture`, `wind`, `frost`, `ice`, `fire`, `ash`, `fertility`, `aroma`, `light`, `sound`), every villager, every wild creature, and every player brush stroke cross-couples into surprising, cozy emergent stories!
- **Modern Zero-Hardcoded-Tiers Fluid Web App & Pixel 11 Pro PWA:** Powered by battle-tested open-source primitives (`vite-plugin-pwa`, `@floating-ui/dom`, `focus-trap`, self-hosted `@fontsource` fonts incl. `Atkinson Hyperlegible Next`, `fast-check`, `@playwright/test`, `@axe-core/playwright`), pure continuous CSS `@container`/`clamp()`/foldable `viewport-segments`, closed-loop 60/90/120/144Hz `AdaptivePerfGovernor`, and gold-standard WCAG 2.2 AA / GAG / XAG accessibility.

### 0.2 Non-Negotiable Rev 5.0 Engineering & Cozy Invariants (CI-Enforced)
1. **Strict Headless Deterministic Kernel:** `src/core/`, `src/content/`, `src/world/`, `src/sim/`, and `src/persistence/` MUST NEVER import `three`, `postprocessing`, `preact`, `@floating-ui/dom`, `focus-trap`, `window`, `document`, `localStorage`, `indexedDB`, `navigator`, or `Math.random()`.
2. **Unidirectional 10-Layer DAG:** `core` ← `content` ← `world` ← `sim` ← `persistence` | `platform` ← (`render`, `audio`, `ui`) ← `app`.
3. **60 Hz Fixed-Timestep Determinism & Budget:** Identical `(seed, config, commands)` produce bitwise-identical `computeStateChecksum()` across headless Node/Vitest and Chrome runs at **`<= 0.50 ms/tick` steady-state** (target `<= 0.15 ms/tick` with Chemistry + Utility AI + Sandbox active!).
4. **Zero-Death / Zero-Softlock Cozy Safety Contract:**
   - Villagers never die and never enter destructive mental breaks (negative moodlets gently motivate warming up, sheltering, or cheering chats).
   - **Cozy Wildfire Safeguard:** Brushfires NEVER permanently delete `cabin_hearth`, player cottages, or unique shrines (`BatteredRuin` auto-repair holds, and default `cozyFireSafeHomes: true` protects intact homes from burning).
   - **Zero-Stranding Ice Melt & Terraforming:** Melting frozen streams gently nudge standing entities onto the nearest dry bank; terraforming brushes preserve Cabin, buildings, shrines, portals, and the 5-tile outer ocean moat while auto-smoothing illegal cliffs.
5. **Lossless Save Continuity (`v1 → v2 → v3 → v4 → v5`, `HH5.`):** Every existing `HH1`/`HH2`/`HH3`/`HH4` save migrates cleanly into `SAVE_VERSION = 5` with deterministic defaults for `ChemistryGrid`, `SandboxRules`, `VillagerMind`, and `WildlifeTrust`.
6. **Zero-Reinventing-the-Wheel OSS Discipline:** Use verified lightweight MIT/OFL packages for PWA (`vite-plugin-pwa`), dynamic popovers (`@floating-ui/dom`), focus trapping (`focus-trap`), offline fonts (`@fontsource/*`), property fuzzing (`fast-check`), and Chrome/Axe E2E (`@playwright/test`, `@axe-core/playwright`) — while keeping Hollow Hearth's fast zero-alloc typed-array simulation core (`0.05 ms/tick`) free of heavy ECS/AI rewrites.

### 0.3 Complete Audit Defect → Rev 5.0 Fix Traceability Matrix

| Audit ID (Sev) | Verified Live Chrome / Codebase Defect | Authoritative Rev 5.0 Architectural Solution | Owning Wave / Module |
| :--- | :--- | :--- | :--- |
| **`MORPH-1` (P0)** | `900–1265 px` top-bar pileup (`1024×768`: `250×40 px` burying Cabin Vitals; `900×900` & `960×560` 3-pod smash) | Delete all 6 `LayoutTier` strings; replace with `container: shell / size` + `container: topbar / inline-size` tuned continuous condensation (`>1260px` full → `1080–1260px` hide verbose meta + extra camera buttons → `760–1080px` compact Pantry pill → `<760px` 2-row grid / `<540px` height single row) | Wave 2 (`platform-persistence`) + Wave 3 (`ui-adaptive-a11y`) |
| **`MORPH-2` (P0)** | `915×412` Drawer open shoves `.hh-dock` `-87 px` off left screen edge; Barometer + Drawer overlap Dock (`19,440 px²`) | Remove global `.has-open-drawer .hh-dock-wrap` left-shift hack; migrate all popovers to `@floating-ui/dom` (`flip`/`shift`/`size` + foldable boundary); auto-close floating popovers when opening a blocking drawer | Wave 3 (`ui-adaptive-a11y`) |
| **`MORPH-3` (P1)** | `884×1104` unfolded foldable & `960×540` split-screen snap into arbitrary phone tiers (`< 900w` / `< 560h`) | Pure continuous `ViewportMetrics` (`ResizeObserver` + `visualViewport` + `window.viewport.segments`) + CSS `@container` + `@media (horizontal-viewport-segments: 2)` / `(vertical-viewport-segments: 2)` | Wave 2 (`platform-persistence`) + Wave 3 (`ui-adaptive-a11y`) |
| **`MORPH-4` + `A11Y-4` (P0)** | `--ui-scale` (`130%`/`160% TV`) produces `0 px` change on HUD bars/dock/buttons; `0` web fonts loaded | Bundle `@fontsource/fraunces` (600/700), `@fontsource-variable/plus-jakarta-sans`, `@fontsource-variable/atkinson-hyperlegible-next`; drive ALL typography, bar heights & paddings from `calc(... * var(--user-ui-scale))` (`85%–160%` on every screen!) | Wave 1 (`infra-pwa-core`) + Wave 3 (`ui-adaptive-a11y`) |
| **`MORPH-5` (P1)** | Round-trip Desktop → Mobile → Desktop morph permanently loses Minimap | Track `userMinimapPref` separately from automatic narrow-viewport auto-collapse so Minimap restores faithfully when widening | Wave 3 (`ui-adaptive-a11y`) |
| **`PWA-1..4` (P0)** | First-install offline relaunch fails (`6× 503 Offline` blank screen); missing manifest `id`/`scope`/`display_override`/`screenshots`; `"any maskable"` clips `icon-512.png` on Pixel 11 Pro; missing `visualViewport` | Replace hand-rolled `public/sw.js` & manifest with `vite-plugin-pwa@2.0.0` + `workbox-window@7.4.1`, env-driven `VITE_BASE_PATH` (`/hollow-hearth/` in CI + `dist/404.html`), separate padded `icon-maskable-*.png` (74% safe zone), `registerType: 'prompt'` Save-Before-Reload toast, `visualViewport` observer | Wave 1 (`infra-pwa-core`) + Wave 2 (`platform-persistence`) + Wave 3 (`ui-adaptive-a11y`) |
| **`A11Y-1` + `A11Y-2` (P0)** | Global `Space` hijacks focused `<button>` to pause sim; `Enter` clicks button AND 3D world tile underneath (and double-activates Title/Studio buttons) | Gate `Space`/`Enter` world shortcuts in `InputManager` to non-interactive targets only (ignore whenever `target.closest('button, a, input, select, textarea, [role="button"], [role="tab"], [role="menuitem"], [role="slider"]')`) | Wave 2 (`platform-persistence`) |
| **`A11Y-3` (P0)** | `NewIslandStudio` & `SideDrawer` leak Tab focus and never return focus; `DawnSummaryModal` ignores `Escape` | Wrap every modal, drawer, and floating popover with `focus-trap@8.2.6` (`escapeDeactivates: true`, `returnFocusOnDeactivate: true`); wire `Escape` + auto-focus on `DawnSummaryModal` | Wave 3 (`ui-adaptive-a11y`) |
| **`A11Y-5..10` (P1)** | `< 24px` desktop / `< 44px` mobile drawer targets; dimmed `< 4.5:1` contrast; dynamic `prefers-reduced-motion` ignored; unlabeled `<textarea>`/`<canvas>`; zero Sound Captions / CVD / keyboard 3D reticle | Capability-driven `--min-hit-target` (`>= 28px` fine / `>= 44px` coarse or touch, incl. drawer controls & callouts); raised muted contrast + High Contrast mode; live `matchMedia` reduced-motion + `screenShake` + `reduceFlashes`; `<main>`/`<h1>`/ARIA labels; **`SoundCaptionsOverlay` + Spatial Sound Radar**; **Okabe-Ito + CVD modes**; **3D Keyboard World Reticle** | Wave 2 (`platform-persistence`, `audio-captions`) + Wave 3 (`render-governor-world`, `ui-adaptive-a11y`) |
| **`BUG-1` (P1)** | `dawn:resolved` saves stale `dawn_summary` modal; `DISMISS_DAWN_SUMMARY` never saves -> reload re-traps player | Trigger `saveManager.flushNow()` on `DISMISS_DAWN_SUMMARY` AND normalize serialized `dawn_summary` saves gracefully on load | Wave 2 (`platform-persistence`) + Wave 3 (`ui-adaptive-a11y`) |
| **`BUG-2` (P1)** | Cozy Favor box in `TownPanel.tsx` omits what item/action is requested | Upgrade Cozy Favors into **Villager Wishes** carrying explicit `objectiveText` + world pin + milestone progress rendered clearly in Town Drawer & Inspector | Wave 2 (`sim-utility-social`) + Wave 3 (`ui-adaptive-a11y`) |
| **`BUG-3` + `BUG-4` + `BUG-5` (P1/P2)** | 3D world callouts clip off left edge; Night threat pills overlap vertically; Desktop Toast rail collides with Dock when Drawer opens | Clamp callouts by `margins.left + halfPillWidth`; vertically de-overlap & cluster Night threat pills (`"2× Sea-Fog Foes"`); anchor Toast rail & Sound Captions dynamically via `ResizeObserver` `--dock-height` (never overlapping Dock!) | Wave 3 (`ui-adaptive-a11y`) |
| **`BUG-6` (P2)** | Bridge/Windmill placement lacks clear tile highlight/feedback; Cavern foreground cutaway slab occludes bottom 30% of screen | Highlight valid water tiles when Bridge/Ford selected; return specific terrain reasons (`too_steep`, `requires_water`); push Cavern cutaway plane slightly further south/higher behind camera pitch | Wave 3 (`render-governor-world`, `ui-adaptive-a11y`) |

---

## 1. Systemic World Chemistry Engine (`src/sim/systems/chemistrySystem.ts`)

### 1.1 Design Philosophy: *Breath of the Wild* 3-Rule Multiplicative Architecture
Instead of scattering special-case `if (weather === 'autumn_drizzle')` checks across `farmingSystem.ts`, `scheduleSystem.ts`, and `fogSystem.ts`, Rev 5.0 introduces a unified **Elemental & Ecological Chemistry Engine** governed by three strict rules:
1. **Elements (`ChemistryGrid` Fields) Transform Materials/Entities:** `heat` dries `moisture`, melts `frost`/`ice`, and warms villagers; `fire` ignites `TRAIT_FLAMMABLE` brush; `frost` freezes shallow water into walkable `ice`; `aroma` lures `hungry` villagers & `wild_fox`; `ash` enriches soil `fertility`.
2. **Elements Transform Other Elements:** `moisture`/Rain extinguishes `fire` and deposits `ash`; `wind` skews `fire` spread downwind, advects `aroma` plumes, and carries crop spores downwind; `heat` melts `frost`/`ice` and lowers `moisture`.
3. **Entities Interact Through Fields & `TraitMask` Bitflags (Zero Ad-Hoc Cross-Imports):** Buildings, crops, obstacles, wildlife, pets, and villagers stamp or read canonical `ChemistryGrid` fields and query `SpatialHashGrid` by **`TraitMask`** — enabling multiplicative emergent chains automatically whenever new props or weather states are added!

```mermaid
flowchart LR
  W["WeatherSystem<br/>windX/Z, rain, temp, lightning"] -->|"drifts / cools / sparks"| CG
  P["Player Sandbox & Props<br/>Bonfire, Bakery, Wind Chime,<br/>Ponds, Offerings"] -->|"stamps heat, aroma,<br/>light, sound, water"| CG

  subgraph CG["ChemistryGrid (Dense TypedArray SoA, 2 Hz Active + 1 Hz Macro)"]
    direction TB
    F1["heat & light (0..1)"]
    F2["moisture & frost (0..1) + ice (0..255)"]
    F3["fire (0..255, sparse active list) -> ash (0..1)"]
    F4["fertility (0..1.5) & aroma (0..1) & sound (0..1)"]
  end

  CG -->|"ice >= 160 -> moveCost=2<br/>ash -> +40% crop growth"| WLD["WorldGrid Nav & Farming"]
  CG -->|"aroma, heat, fire emergency,<br/>sound/wonder"| UAI["Utility AI Villagers<br/>(Bucket Brigades, Huddles,<br/>Ice Skating, Wishes)"]
  CG -->|"heat/aroma/light/flowers"| ECO["Wildlife & Volunteer Flora<br/>(Foxes, Crows, Deer,<br/>Firefly Pollination, Spores)"]
```

### 1.2 Data Layout: `ChemistryGrid` & `SpatialHashGrid` `TraitMask`
All continuous chemistry fields live in zero-GC TypedArrays (`src/world/chemistryGrid.ts`) sized `width × height` (`80×80 = 6,400` tiles → `~200 KB` total RAM, cache-resident!):

| Field Array | Type & Range | Cadence | Primary Emitters / Sources | Gameplay & Visual Consumers |
| :--- | :--- | :---: | :--- | :--- |
| **`heat`** | `Float32Array` `[0..1]` | `2 Hz` | `cabin_hearth` (`r=8`), `hearth_bonfire` (`r=7`), `hearth_beacon` (`r=5`), `hearth_bakery` (`r=6`), `thermal_spring` (`r=6`), active `fire` (`r=3`) | Warms villagers/foxes (`UtilityAI`), melts `frost`/`ice`, dries adjacent `wetness`, protects highland crops from frost chill |
| **`moisture`** | Synchronized w/ `grid.wetness` `[0..1]` | `2 Hz` | Rain (`rainIntensity`), Streams/Ponds (`r=3`), Coastal Mist dew, Pip the Toad splashes, Bucket Brigades | Auto-waters crops (`>= 0.55`), dampens fire ignition `(1 - moisture)`, renders wet puddle sheen |
| **`frost`** | `Float32Array` `[0..1]` | `2 Hz` | `moonlit_frost` + local `temperature <= 1.0°C`, dissipated by `heat >= 0.25` & daytime sun | Builds `ice` on shallow freshwater, adds highland chill, renders glittering rime in `terrainShader.ts` |
| **`ice`** | `Uint8Array` `[0..255]` | `2 Hz` | Shallow `FRESHWATER_STREAM`/`FRESHWATER_POND` (`waterDepth > 0 && <= 0.85`) when `frost >= 0.45 && heat < 0.25` | **`ice >= 160` unlocks glittering walkable Ice Bridges (`moveCost = 2`)**; renders reflective blue-white ice crust in `waterShader.ts` |
| **`fire`** | `Uint8Array` `[0..255]` + `activeFireIndices: Int32Array` | `2 Hz` | Lightning strike on dry brush (`wetness < 0.40`), or rare dry `leaf_gale` spark (gated by `sandboxRules.wildfireSparks`) | Spreads downwind via *Far Cry 2* kernel, emits flickering fire/smoke VFX, triggers **Villager Bucket Brigades** & Pip splashes, leaves `ash` |
| **`ash`** | `Float32Array` `[0..1]` | `1 Hz` | Deposited (`= 1.0`) whenever a burning tile extinguishes; decays `-0.002/s` (~4 days) | **Ash-Enriched Soil (`+40%` crop growth speed)** + sprouts rare ember-gold wildflower blooms; renders warm dark charcoal-ember soil flecks |
| **`fertility`** | `Float32Array` `[0..1.5]` | `1 Hz` | Base biome loam (`0.5..1.0`) + `ash * 0.40` + **Alluvial Rain Wash (`flowAccum`)** + Deer trails (`+0.15`) + Firefly pollination (`+0.25`) | Multiplies crop maturation & double-harvest chance, governs wild volunteer flora sprouting |
| **`aroma`** | `Float32Array` `[0..1]` | `2 Hz` | `hearth_bakery` (cider/pie), `hearth_bonfire` (roasting chestnuts), ripe `cinder_apple`/`cinder_pumpkin`, `TRAIT_FOOD_OFFERING` | Advected `8–14` tiles downwind along `windGridX/Z`; grants *"Fresh Cider Aroma +9"* moodlet & attracts hungry villagers + wild foxes! |
| **`light`** | `Float32Array` `[0..1]` | `1 Hz` | Reuses static light emitters + `hearth_bonfire` + `wishing_lantern_arch` + active `fire` | Attracts GPU fireflies, lantern moths, dusk bats, and dusk/night villager socialization |
| **`sound`** | `Float32Array` `[0..1]` | `2 Hz` | `wind_chime_post` (scales w/ `windSpeed`!), `hearth_bonfire` music, `waterfalls`, `autumn_birdhouse` songbirds | Boosts nearby villager `wonder` & `belonging`, triggers *"Singing Wind Chimes +7"* moodlet, calms `spooked` villagers |

**Bitflag `TraitMask` on `SpatialHashGrid` (`src/core/spatialHash.ts`):**
Instead of adding a heavy external ECS library, `SpatialHashGrid.insert(id, x, y, agentFlags, layerId, traitMask)` stores a second parallel `Uint32Array` of modular chemistry/social traits queried in O(1):
- `TRAIT_FLAMMABLE = 1 << 0` (pines, maples, brambles, dry brush)
- `TRAIT_WARMTH = 1 << 1` (cabin, bonfire, bakery, beacon, Ember the Fox)
- `TRAIT_WATER_SOURCE = 1 << 2` (wells, streams, ponds, thermal springs)
- `TRAIT_AROMA_SOURCE = 1 << 3` (bakery, bonfire, food offerings, ripe orchards)
- `TRAIT_LIGHT_SOURCE = 1 << 4` (lamps, beacons, spires, bonfires, lantern arches)
- `TRAIT_SCENIC = 1 << 5` (waterfalls, lantern arches, wind chimes, flower meadows, deer herds)
- `TRAIT_SHELTER = 1 << 6` (cabin, cottages, townhouses, bakery, cave portals)
- `TRAIT_WIND_CHIME = 1 << 7` (`wind_chime_post`)
- `TRAIT_BIRD_HABITAT = 1 << 8` (`autumn_birdhouse`, mature trees)
- `TRAIT_FOOD_OFFERING = 1 << 9` (dropped pumpkin/berry/apple offerings for wild fauna)

### 1.3 Exact Equations & Cozy Safeguards for the Four Signature Chemistry Loops

#### Loop A: Dynamic Wildfire & Ash Fertility Loop (Pyrophytic Cozy Ecology)
- **Ignition Gate:** Only runs if `sandboxRules.wildfireSparks === true` AND `state.day >= 2` AND `activeFireCount < 28` (strict performance & coziness cap!).
  1. **Lightning Strike:** When `weather:lightning` fires at `(wx, wz)`, if `grid.wetness[idx] < 0.55` and the tile has flammable brush/trees/meadow (not water/ocean/rock/cabin), ignites `fire[idx] = 180`.
  2. **Dry `leaf_gale` Ember Spark:** During `leaf_gale` with `humidity < 0.45`, an outdoor `hearth_bonfire` or `hearth_beacon` adjacent to dry bramble (`wetness < 0.25`) has a tiny `0.015/s` chance to cast a downwind spark 2–3 tiles onto dry brush.
- **Anisotropic Wind-Spread Kernel (`2 Hz` over `activeFireIndices` only — O(1) when 0 fires!):**
  - Burning tile loses `-14` intensity/sec as fuel burns; Rain suppresses by `-70 * rainIntensity/sec`.
  - For each of the 8 neighbors `n` with direction unit vector `d`:
    $$P_{\text{spread}}(n) = 0.085 \cdot \text{fuel}(n) \cdot (1 - \text{moisture}[n])^2 \cdot \bigl(1 + 2.4 \cdot \max(0, \vec{d} \cdot \vec{w})\bigr) \cdot \Delta t$$
    where `fuel(n)` is `1.0` for `bramble_patch`, `0.75` for `pine_tree`/`autumn_maple`, `0.45` for dry meadow grass, and **`0.0`** for streams, ponds, cobble paths, stone walls, cliffs, snow/ice, and `cabin_hearth`!
- **Cozy Safety Guarantee:**
  - `cabin_hearth`, `grand_lighthouse`, and `shrines` are **100% fireproof**.
  - When `sandboxRules.cozyFireSafeHomes === true` (default `true`), intact homes/workplaces resist ignition (`fuel = 0`); if turned off in custom Frontier Sandbox, fire can singe a structure down to `BatteredRuin` (hp = 0, `ruined = true`), **never deleting it** — Tinkers auto-repair it cleanly at Dawn/Dusk!
- **Multi-Agent Organic Extinguishing:**
  - Rain (`rainIntensity >= 0.35`), adjacent Streams/Ponds (`r = 1`), **Pip the Toad** (bounds toward nearest fire within 12 tiles and splashes a `r = 2.2` water ring!), **Player Click/Water Action** (`DOUSE_FIRE` on burning tile — instant splash!), and **Autonomous Villager Bucket Brigades** (Utility AI emergency action `douse_brushfire`: villagers sprint to nearest water/well/cabin, carry a water bucket to the fire edge, and splash `r = 1.8` water, earning the *"Bucket Brigade Hero +14"* moodlet!).
- **Pyrophytic Reward:** Whenever `fire[idx]` drops from `> 0` to `0`, deposit **`ash[idx] = 1.0`**, immediately raising `fertility[idx]` by **`+0.40`** (`+40%` crop growth rate for 4 days!) and spawning ember-gold **Wildflower / Cinder-Bloom** flora once cooled!

#### Loop B: Water & Freezing Ice-Bridge Physics
- **Freeze Rule (`2 Hz` on freshwater tiles only — pre-cached `freshwaterIndices: Int32Array`!):**
  - Eligible tiles: `waterDepth > 0 && waterDepth <= 0.85` (shallow streams & meadow ponds; deep waterfalls keep flowing!) with `buildingAt[idx] === 0` (bridges stay bridges).
  - If `frost[idx] >= 0.42 && temperature[idx] <= 0.5 && heat[idx] < 0.25`: `ice[idx] = min(255, ice[idx] + 38 * dt)`.
  - If `temperature[idx] > 1.2 || heat[idx] >= 0.30 || rainIntensity >= 0.35`: `ice[idx] = max(0, ice[idx] - 48 * dt)`.
- **Dynamic Walkability Hysteresis (Zero Rapid Flip-Flop):**
  - Freeze threshold: crosses `ice >= 160` → sets `TILE_FLAG_FROZEN_ICE` on `chemistry.iceMask`, updates `grid.moveCost[idx] = MOVE_COST_NORMAL` (`2`), marks `DIRTY_NAV`, emits `'chemistry:iceChanged'`.
  - Melt threshold: crosses `ice <= 70` → before restoring `grid.moveCost[idx]` to `MOVE_COST_IMPASSABLE` / `MOVE_COST_SHALLOW_FORD`, scans `SpatialHashGrid` at `(tx + 0.5, ty + 0.5, r = 1.2)` for any Villager, Pet, or Wildlife standing on the melting tile and **gently slides them to the nearest adjacent dry bank tile** (zero stranded entities!).

#### Loop C: Erosion Fertility, Downwind Bakery Aroma & Windborne Seeding
- **Alluvial Erosion Bloom (`1 Hz` during `rainIntensity >= 0.30`):**
  - Samples tiles with high watershed `grid.flowAccum[idx] >= 18` and low slope (`slope < 0.28`): incrementally boosts `fertility[idx]` up to `1.35` and triggers wildflower blooms along valley floors & stream deltas!
- **Semi-Lagrangian Aroma Advection (`2 Hz`, lightweight coarse pass):**
  - `hearth_bakery` (when staffed or recent bake), `hearth_bonfire`, and `TRAIT_FOOD_OFFERING` stamp `aroma = 1.0`; advection transports `aroma` downwind along `(windGridX, windGridZ)` with gentle decay (`0.84/step`), creating unmistakable **10–14 tile scented trails**!
  - Villagers entering `aroma >= 0.25` gain the *"Fresh Cider Aroma +9"* moodlet and a Utility AI pull toward the Bakery/Bonfire; wild foxes trace aroma trails right into cozy firelit clearings!
- **Windborne Volunteer Flora (`1 Hz`, `windSpeed >= 0.45`):**
  - Mature `cinder_apple` trees, ripe `cinder_pumpkin` crops, and cavern-adjacent `glowcap_mushroom` patches periodically cast deterministic downwind spore/seed arcs (`4–10` tiles along `windVec`).
  - If landing on empty fertile soil (`fertility >= 0.65`, `moisture >= 0.30`, reclaimed land, `volunteerCount < 16`), sprouts an **autonomous wild volunteer crop/sapling/glowcap** (`'chemistry:volunteerSprouted'`) that players or farmers can harvest or admire!

#### Loop D: Light, Warmth & Gathering Ecology
- `hearth_bonfire`, `cabin_hearth`, `pumpkin_lamp` clusters, and `wishing_lantern_arch` stamp `heat` + `light` fields:
  - Dries adjacent rain-soaked soil (`wetness -= heat * 0.12 * dt`) and keeps a warm frost-free patio ring during `moonlit_frost`.
  - Concentrates GPU firefly swarms & lantern moths near ponds/crops (pollination radius `r = 4` → `fertility += 0.20` & `+25%` double-harvest chance!).
  - Draws befriended `wild_fox` packs to curl up asleep beside bonfires at dusk!

---

## 2. True Utility AI + 6 Needs + Memories, Moodlets, Rumors & Emergent Life-Sim

Rev 5.0 retires rigid hourly state blocks (`scheduleSystem.ts`) in favor of a deeply modular, data-driven **Life-Sim Trilogy**:
1. **`src/sim/systems/utilityAiSystem.ts`** — Dave Mark's Infinite Axis Utility System (IAUS) scoring 14 behaviors across 6 continuous Needs.
2. **`src/sim/systems/socialMemorySystem.ts`** — 16 Storybook Moodlets, 12-slot Episodic Memory Ring, Rumor Propagation Graph, and world-aware Villager Wishes.
3. **`src/sim/systems/emergentEventSystem.ts`** — World-State-Driven Spontaneous Town Event Director (5 dynamic community gatherings).

### 2.1 The 6 Continuous Villager Needs & Response Curves (`utilityAiSystem.ts`)

Every villager maintains 6 continuous normalized Needs (`0..100`, where `100` = completely satisfied, `0` = urgent):

| Need | Decay / Replenish Drivers | Trait Curve Modulators | Response Curve Shape (Dave Mark IAUS) |
| :--- | :--- | :--- | :--- |
| **`warmth`** | Drops in `moonlit_frost`/`thunderstorm`/night outdoors; rises rapidly near `chemistry.heat` (`cabin`, `hearth_bonfire`, `thermal_spring`, Ember Fox, `frostward_tea`) | `outdoorsy` (-25% chill), `sturdy` (-15% chill) | Exponential urgency: $u(x) = (1 - x)^3$ (ignored above 65%, surges sharply below 35%) |
| **`nourishment`** | Gentle `-0.35/min` daily hunger; spiked by downwind `chemistry.aroma` from `hearth_bakery` or `hearth_bonfire`; restored by Bakery meal, harvest snack, or Cider | `warmhearted` (+aroma pull), `early_bird` (earlier breakfast peak) | Logistic S-curve: $u(x) = \frac{1}{1 + e^{9(x - 0.45)}}$ |
| **`rest`** | Drains during work/patrol (`-0.22/s` scaled); restored sleeping in Cottage/Townhouse or napping on Bench/Thermal Spring | `night_owl` (+3h phase shift), `early_bird` (-2h phase shift) | Smooth quadratic + circadian tide bias: $u(x) = (1 - x)^2 \cdot c_{\text{circadian}}(h)$ |
| **`belonging`** | Drains gently when working solo; rises via neighbor chats, `autumn_bench`, `hearth_bonfire`, Spontaneous Events, Hearthmate aura | `chatty` (`1.35×`), `warmhearted` (`1.3×`), `grumpy_sweet` (`0.75×`, boosts near best friends) | Linear-quadratic comfort curve: $u(x) = 0.2 + 0.8(1 - x)^{1.6}$ |
| **`craft`** | Drains slowly when idle; satisfied by working assigned job, mining cavern veins, crafting brews, or repairing ruins | `focused` (`1.25×`), `methodical` (`1.2×`), `inventive` (`1.25×`), `preferredJob` (`+0.18` bonus!) | Bell-shaped daytime passion peak during work hours, tempered by fatigue |
| **`wonder`** | Satisfied by visiting scenic spots (`TRAIT_SCENIC`: Waterfalls, `wind_chime_post`, `wishing_lantern_arch`, deer herds, newly sculpted ponds, Crystal Caverns, frozen rivers!) | `curious` (`1.4×`), `witchy` (`1.25×` at twilight/caverns), `bright_eyed` (`1.2×`) | Soft exploratory pull when survival needs (`warmth`/`nourishment`/`rest`) are `> 50` |

#### IAUS Geometric Compensation & Anti-Thrash Commitment
For each candidate action $A$ with considerations $c_1, \dots, c_n \in [0, 1]$ and trait/moodlet multiplier $m_A$:
$$\text{Base}(A) = \prod_{i=1}^{n} c_i, \qquad \text{Compensated}(A) = \text{Base}(A) + \bigl(1 - \text{Base}(A)\bigr) \cdot \text{Base}(A) \cdot \left(1 - \frac{1}{n}\right)$$
$$\text{Score}(A) = \text{Compensated}(A) \cdot m_A + \text{CommitmentInertia}(A) + \epsilon_{\text{rngSim}}$$
- **Commitment Inertia (`+0.14`):** Decays linearly over the action's minimum dwell window (`6–12s`), preventing flip-flopping between two similarly scored actions.
- **Deterministic Tie-Breaking:** Tiny seeded jitter `ε ∈ [0, 0.015]` from `state.rngSim` keeps parallel villagers feeling organic while guaranteeing bitwise-identical replay hashes!

#### The 14 Scored Utility Actions
1. `douse_brushfire` *(Emergency Bucket Brigade — spikes to `0.95` when an active fire is within 18 tiles and villager isn't `spooked`!)*
2. `retreat_spooked` *(Cozy safety flee to Cabin/Home/Cave when startled by Sea-Fog beasts)*
3. `shelter_from_storm` *(Seek Cottage, Bakery, Cabin, or nearby Cave Mouth during `thunderstorm`)*
4. `patrol_watch` *(Night Watch Constables patrolling lit Beacons/Watchposts at dusk/night)*
5. `attend_town_event` *(Join active Spontaneous Event: Bonfire Music Night, Storm Hearth Huddle, Foraging Party, Frozen River Lantern Walk!)*
6. `warm_by_hearth` *(Gather beside `hearth_bonfire`, `cabin_hearth`, or Cavern `thermal_spring` when `warmth < 55` or `frost > 0.3`)*
7. `eat_cider_meal` *(Head to `hearth_bakery` or `hearth_bonfire` — boosted strongly when smelling downwind `chemistry.aroma`!)*
8. `rest_at_home` *(Sleep at assigned Cottage/Townhouse or Cabin when `rest` is low or Night falls)*
9. `work_shift` *(Execute job duties — Woodcutter, Farmer, Mason incl. Cave mining, Tinker repair, Apothecary, Lanternsmith, Baker)*
10. `socialize_neighbor` *(Walk to a friend, `autumn_bench`, or `hearth_bonfire` to chat, trade **Rumors**, and grow bonds)*
11. `admire_scenic_wonder` *(Stroll to a Waterfall, `wind_chime_post`, `wishing_lantern_arch`, newly sculpted pond, or grazing Deer herd!)*
12. `stroll_frozen_river` *(Joyfully walk/glide across solid frozen stream ice during `moonlit_frost`!)*
13. `befriend_wildlife` *(Pause to watch/toss crumbs to a curious Fox, perched Crow, or grazing Deer)*
14. `tinker_personal_project` *(Small cozy idle craft: whittling by porch, sketching a waterfall, checking lanterns)*

### 2.2 Storybook Moodlets, Episodic Memories & Rumor Graph (`socialMemorySystem.ts`)

#### A. 16 Curated Storybook Moodlets (`MoodletId`)
Each villager holds up to `8` simultaneous active moodlets (`{ id, label, delta, expiresTick, sourceTag }`). Net moodlet sum shifts the villager's continuous happiness score directly into `VillagerMood` (`radiant | cozy | content | tired | spooked`) and displays cleanly as color-blind-safe pill badges (`+12` / `-5`) in the Town Drawer!

| `MoodletId` | Storybook Label | Mood Delta | Duration | Trigger Condition |
| :--- | :--- | :---: | :---: | :--- |
| `toasty_hearthside` | *Toasty Hearthside* | **`+12`** | 180s | Warmed up beside `hearth_bonfire`, `cabin_hearth`, or `thermal_spring` |
| `watched_deer_waterfall` | *Watched Deer at Waterfall* | **`+8`** | 240s | Admired a waterfall or grazing deer herd (`wonder` action) |
| `braved_storm_together` | *Braved the Storm Together* | **`+10`** | 300s | Sheltered indoors/cave with a neighbor during `thunderstorm` |
| `fresh_cider_aroma` | *Fresh Cider Aroma* | **`+9`** | 150s | Walked through downwind Bakery/Bonfire `chemistry.aroma >= 0.25` |
| `bucket_brigade_hero` | *Bucket Brigade Hero* | **`+14`** | 360s | Helped extinguish a lightning/gale brushfire! |
| `singing_wind_chimes` | *Singing Wind Chimes* | **`+7`** | 180s | Heard a `wind_chime_post` ringing in the breeze (`chemistry.sound`) |
| `skated_frozen_brook` | *Skated the Frozen Brook* | **`+11`** | 240s | Walked across frozen stream ice during `moonlit_frost` |
| `fulfilled_hearts_wish` | *Fulfilled Heart's Wish* | **`+18`** | 480s | Player fulfilled this villager's personal Wish! |
| `bonfire_melody` | *Bonfire Melody* | **`+12`** | 300s | Attended a *Spontaneous Bonfire Music Night* |
| `befriended_wild_fox` | *Befriended a Wild Fox* | **`+9`** | 240s | Shared fireside warmth with a befriended `wild_fox` |
| `alluvial_bloom_stroll` | *Wildflower Stroll* | **`+6`** | 180s | Walked through post-rain wildflowers or ash-bloom meadow |
| `warm_cavern_spring` | *Steaming Mineral Spring* | **`+10`** | 240s | Rested inside a subterranean `thermal_spring` vault |
| `cozy_neighbor_chat` | *Cozy Neighbor Chat* | **`+7`** | 150s | Shared a warm rumor or bond-up conversation |
| `damp_cloak` | *Damp Cloak* | **`-5`** | 120s | Caught outdoors in heavy rain (`wetness > 0.75`); clears instantly near any `heat` source! |
| `chilly_draft` | *Chilly Draft* | **`-6`** | 120s | Low warmth (`< 35`) in `moonlit_frost` without Frostward Tea or fire |
| `spooked_by_mist` | *Spooked by Sea-Fog* | **`-10`** | 90s | Startled by a fog-beast (soothed immediately by chat, friend, or wind chimes) |

#### B. Episodic Memory Ring & Rumor Propagation Network
- **Memories (`memories: MemoryEntry[]`, max `12` per villager):** Records concrete island history (`{ kind: 'fought_fire' | 'storm_huddle' | 'shared_bonfire' | 'received_gift' | 'discovered_spot' | 'wish_granted', partnerId?, tx, ty, layer, day, valence }`). When scoring `socialize_neighbor`, positive shared memories with villager B boost utility by `+0.18` and surface warm tailored chatter (*"Still laughing about our bucket brigade with Barnaby!"*).
- **Rumor Network (`rumors: RumorEntry[]`, max `6` per villager):**
  - Villagers organically generate rumors when they wander near an **undiscovered Cave Mouth**, a **rich Glowcap/Witchstone hollow**, a **scenic Waterfall**, a **high-fertility Alluvial/Ash Bloom**, or a **Wild Fox sighting** (`{ id, kind, text, tx, ty, layer, originVillagerId, hops, expiresDay }`).
  - Whenever two villagers socialize (`stepSocialMemory1Hz`), they pass 1 unknown rumor across their social edge (`hops++`, up to 4 hops).
  - **Player Gameplay Payoff:** Chatting with a villager (`CHAT_VILLAGER`) immediately surfaces their freshest rumor as a warm storybook dialogue card AND places a pulsing **Rumor Pin** on the Minimap + World Callout (e.g., *"Maren heard whispers of an untouched hillside Cave Mouth to the Northwest!"*) — turning social life into genuine exploration intelligence!

### 2.3 Spontaneous Emergent Town Events (`emergentEventSystem.ts`)
Evaluated at `1 Hz` purely from live world chemistry, weather, props, and villager mood (zero fixed calendar day-modulo triggers; Rev 4's every-4th-day Lantern Night upgrades gracefully into the *Bonfire Music Night* / *All Hallows' Festival* system!). Max 1 active event at a time; cooldown `1.5` days; never interrupts Blood Moon combat or Dawn Summary:

| Event ID (`EmergentEventId`) | Organic World-State Trigger Conditions | Gameplay, Social & Audio-Visual Payoff |
| :--- | :--- | :--- |
| **`bonfire_music_night`** *(Spontaneous Bonfire Music Night)* | `phase === 'dusk'` (or `17:00–21:00`) + clear weather (`golden_autumn`) + intact `hearth_bonfire` + avg villager mood `>= cozy` | Villagers & befriended foxes gather around the bonfire; warm kalimba + acoustic strum stems bloom in `SoundEngine`; sparks & musical notes float upward; **`+12 Bonfire Melody`** moodlet & `2×` friendship gain! |
| **`storm_hearth_huddle`** *(Storm Hearth Huddle)* | `weather === 'thunderstorm'` + (`hearth_bakery` OR `cabin_hearth` warmth `>= 60`) + `>= 2` villagers | Villagers huddle indoors sharing warm cider & trading rumors at `2×` speed; Cabin warmth loss reduced `-25%`; grants **`+10 Braved the Storm Together`**! |
| **`dawn_mushroom_forage`** *(Dawn Mushroom Foraging Party)* | Morning (`06:30–10:30`) after recent rain (`floraBlooms.length >= 3` OR wet glades) + `>= 2` villagers | Curious villagers & Apothecaries stroll together to blooming wildflower/mushroom glades, harvesting bonus `wisp_berry`, `glowcap_mushroom`, and `embers` while bonding! |
| **`frozen_river_lantern_walk`** *(Frozen River Lantern Walk)* | `weather === 'moonlit_frost'` + `>= 6` solid frozen stream tiles (`ice >= 160`) + dusk/evening | Villagers carry glowing amber paper lanterns onto the frozen brook, gliding across the ice with shimmering light trails; grants **`+11 Skated the Frozen Brook`** + `+12` Coziness! |
| **`firefly_migration`** *(Twilight Firefly Migration)* | Dusk/early night + `golden_autumn`/`coastal_mist` + (`>= 2` sculpted ponds OR `autumn_birdhouse`s) | Hundreds of golden-mint fireflies drift across the island, actively **pollinating all outdoor crops (`+30%` growth + guaranteed double-harvest bonus)** and lifting `wonder` to 100! |
| **`wandering_peddler`** *(Wandering Island Peddler)* | Morning (`day >= 3`) + `cozinessStars >= 2` (or Ferry Pier restored) + clear/misty coast | A lantern-lit skiff anchors at the Ferry Pier/beach for 1 day, offering 3 rotating cozy curiosities (rare seeds, Witchstone, Frostward Tea, or bonus Embers) for simple crop/timber trades! |

### 2.4 World-Aware Villager Wishes (`VillagerWish`, Solving `BUG-2`)
Replaces Rev 4's bare `CozyFavor` (`"Cozy Favor 0/1"` with missing description!) with expressive, spatially grounded **Villager Wishes** generated dynamically from the island's actual geography and villager traits:
- **Five Rich Wish Kinds:**
  1. `place_near_landmark` — e.g., *"I wish we had a Carved Bench overlooking the Whispering Waterfall!"* (checks `autumn_bench` within `r = 6` of a `WaterfallAnchor` or Cave Mouth)
  2. `place_in_biome` — e.g., *"A Wind Chime Post in Cinder Orchard would sing beautifully in these gales!"* (checks `wind_chime_post` in `cinder_orchard`)
  3. `terraform_landscape` — e.g., *"A tranquil sculpted pond or Crimson Maple grove near my cottage would feel like home!"* (checks `sculpt_water` or `plant_grove` within `r = 7` of villager's cottage!)
  4. `place_building` — e.g., *"Let's light a Hearth Bonfire in the square for twilight songs!"* (checks `hearth_bonfire`, `autumn_birdhouse`, `wishing_lantern_arch`, `stone_stepping_ford`, `timber_bridge`, `cavern_lantern`)
  5. `gift_item` / `harvest_crop` — e.g., *"I've been dreaming of a warm mug of Pumpkin Spice Cider!"* (checks gifting or harvesting a specific named resource)
- **Non-Negotiable UI Clarity Contract:** Every `VillagerWish` carries a complete human-readable **`title`**, **`objectiveText`** (e.g., `"Place 1 Carved Bench within 6 tiles of the Waterfall"`), optional **`targetCoord`** (with a 1-click **"Show Spot"** camera button!), progress bar (`0/1`), and celebratory reward (`+18 Fulfilled Heart's Wish` moodlet, `+50` friendship, `+30` Embers, and floating sky-lantern celebration!).

---

## 3. Rich Sandbox & Creative Island Agency (`src/sim/systems/sandboxSystem.ts`)

### 3.1 Tactile Terraforming & Living Landscaping (*Tiny Glade* Zero-Failure Agency)
Players gain a dedicated **`Sculpt & Grove`** dock tab with 5 responsive brushes (`TERRAFORM_TILE` command) that smoothly reshape the living 3D island in real time — **without ever creating ugly cliffs, broken pathfinding, or soft-locked caves**:

| Brush Tool (`TerraformToolId`) | Cost (Standard / Free Build) | Effect on `WorldGrid` & `ChemistryGrid` | Real-Time 3D Mesh & Hydrology Coupling |
| :--- | :--- | :--- | :--- |
| **`raise_hill`** *(Raise Knoll)* | `2 Stone` / `0` | Gaussian `r = 2.2` smooth elevation lift (`+0.40m` peak, max `13.5m`); updates local `slope` & `terrainId` (auto-blending grass/basalt) | Marks local `DIRTY_TERRAIN | DIRTY_NAV`, bumps `terrainVersion`; `TerrainChunkManager` smoothly rebuilds `1–2` chunks in `< 1.0 ms`! |
| **`lower_basin`** *(Carve Hollow)* | `2 Stone` / `0` | Gaussian `r = 2.2` smooth elevation dip (`-0.40m` peak, clamped `>= 0.25m` inland so you never punch ocean breaches!) | Recomputes local `slope` & `flowAccum`; dampens low hollows into fertile meadows |
| **`soften_terrace`** *(Smooth Terrace)* | `1 Stone` / `0` | `3×3` Gaussian elevation averaging + softens `CLIFF_ROCK` (`slope > 0.44`) into walkable buildable terrace (`slope <= 0.30`)! | Instant tactile hillside terracing so players can carve scenic cliffside overlooks for Cottages, Windmills, or Lantern Arches! |
| **`sculpt_water`** *(Sculpt Pond / Stream)* | `3 Stone, 4 Embers` / `0` | Gently depresses basin `-0.35m`, sets `terrainId = FRESHWATER_POND` (or `FRESHWATER_STREAM` if adjacent to flowing channel), sets `waterDepth = 0.45m`, stamps `r = 3` moisture halo & spawns leaping stream fish! | Bumps `grid.waterVersion`; `WaterSystem3D` smoothly regenerates the organic curved freshwater ribbon mesh in `< 1.2 ms` and updates `elevTex`! |
| **`plant_grove`** *(Plant Living Grove)* | `2 Timber` / `0` (cycles Pine / Crimson Maple / Wildflower Meadow) | Plants living swaying `pine_tree`, `autumn_maple`, or `wildflower` blooms (boosting `canopyDensity`, local wind shelter, wildlife habitat & `fertility`) | Instanced foliage bounces up with a cozy `0.4s` spring-scale sprout animation + falling leaf burst! |

**Hard Terraforming Safety Guardrails (Enforced in `sandboxSystem.ts` + Fuzzed by `fast-check`):**
1. Rejects edits within the 5-tile outer deep ocean moat (`tx < 5 || tx >= w - 5 || ty < 5 || ty >= h - 5`).
2. Rejects elevation/water edits directly on occupied footprints (`buildingAt !== 0`, `shrineAt !== 0`, `cavePortalAt !== 0`, or within 1 tile of `cabin_hearth` porch/cave portal landing tile).
3. Enforces max elevation step between neighbors (`<= 1.4m` unless already cliff) and immediately refreshes `moveCost` + `navVersion` so villagers and wildlife seamlessly adapt paths around newly sculpted ponds or terraced hills!

### 3.2 Five New Interactive Sandbox & Living-World Props (`28 → 33` Total Structures)
All 28 Rev 4.0 `BuildingId`s remain 100% intact. Rev 5.0 appends 5 deeply systemic, tactile living-world structures crafted cleanly using built-in `three/addons` (`BufferGeometryUtils`, `RoundedBoxGeometry` — `0 KB` extra npm deps):

| `BuildingId` | Category | Size | Unlock | Standard Cost | Systemic Chemistry, Audio & Life-Sim Hooks |
| :--- | :---: | :---: | :---: | :--- | :--- |
| **`hearth_bonfire`** *(Hearth Bonfire)* | `decor` | `2×2` | Tier `0` | `8 Timber, 6 Stone, 8 Embers` | Stamps `heat` (`r=7`), `light` (`r=8`), `aroma`, `sound`; dries wet tiles, melts frost/ice halos, invites befriended foxes to curl up, anchors *Spontaneous Bonfire Music Night*, grants `+12` Coziness! |
| **`wind_chime_post`** *(Autumn Wind Chimes)* | `decor` | `1×1` | Tier `0` | `4 Timber, 2 Stone, 4 Embers` | **Physically chimes pentatonic brass/bamboo notes in `SoundEngine` proportional to live `weather.windSpeed`** (emitting `"Wind chimes sing"` Sound Captions!); radiates `sound` (`r=7`), lifts villager `wonder` (`+7 Singing Wind Chimes`), soothes `spooked` villagers! |
| **`autumn_birdhouse`** *(Autumn Birdhouse)* | `decor` | `1×1` | Tier `0` | `5 Timber, 3 Embers` | Attracts perched Island Crows & woodland songbirds; boosts nearby pollination/wildflowers (`r=6`); befriended crows periodically drop gleaming **Trinket Drops** (Witchstone shards, Embers, rare seeds) nearby! |
| **`wishing_lantern_arch`** *(Wishing Lantern Arch)* | `decor` | `2×1` | Tier `1` | `10 Timber, 4 Stone, 12 Embers` | Ornate timber lantern archway framing trails, bridges, and overlooks; releases **drifting glowing 3D sky lanterns every Dusk**; boosts `wonder`, `light` (`r=6`), and `+10` Coziness! |
| **`stone_stepping_ford`** *(Stone Stepping Ford)* | `decor` | `1×1` | Tier `0` | `4 Stone` (`requiresWater: true`, `isBridge: true`) | Flat mossy stepping stones across shallow streams/ponds (`moveCost = 1`) — natural rustic alternative to Timber Footbridges that blends seamlessly into sculpted *Tiny Glade* creek beds! |

### 3.3 Live Mid-Game Sandbox Dials (`SandboxRules` — Zero Rigid Locked Walls!)
Players can tune their island's vibe **at New Island creation OR live mid-game** via the clean **Sandbox Rules** popover/drawer (`UPDATE_SANDBOX_RULES` command, persisted in `HH5.`):

```ts
export interface SandboxRules {
  creativeFreeBuild: boolean;                              // Zero resource cost, all 33 structures & sculpt brushes unlocked!
  weatherIntensity: 'calm' | 'natural' | 'dramatic';       // Modulates storm/gale/frost cadence & wind gusts
  wildlifeAbundance: 'quiet' | 'lively' | 'abundant';      // 0.5x / 1.0x / 1.6x dynamic fauna budgets
  wildfireSparks: boolean;                                 // Toggle lightning/gale brushfires On/Off (default: true)
  cozyFireSafeHomes: boolean;                              // Guarantees brushfires never burn homes (default: true)
  frontierMode: 'cozy_peaceful' | 'mist_frontier';         // Seamless live toggle: Peaceful Eternal Autumn <-> Mist Frontier nights
  timeFlow: 'frozen_day' | 'relaxed' | 'standard' | 'brisk'; // 0x (golden-hour building) / 0.5x / 1.0x / 1.5x day clock
}
```

### 3.4 Emergent Wildlife Taming & Ecological Feedback (`wildlifeSystem.ts`)
Expands Rev 4's 6 autonomous guilds to **7 living guilds** by adding **`wild_fox`** (*Autumn Red Fox*, 4–7 wild foxes roaming Pine/Orchard woods), and turns ALL wildlife into interactive ecological partners:
- **Food Offerings (`LEAVE_WILDLIFE_OFFERING`):** From the Tend/Sandbox bar (or clicking a wild creature), players can place a cozy offering (`cinder_pumpkin`, `wisp_berry`, or `cinder_apple`, cost 1) on any dry tile (`TRAIT_FOOD_OFFERING` + `aroma` burst).
- **Per-Species Trust (`wildlifeTrust: Record<WildlifeId, number>`, `0..100`) & Individual `tameLevel` (`0..3`):**
  - **Autumn Red Foxes (`wild_fox`):** Drawn downwind by `hearth_bakery`/`hearth_bonfire` aromas and berry offerings. At Trust `>= 40`, foxes stop fleeing and **curl up warmly beside lit `hearth_bonfire` rings**, granting nearby villagers *"Befriended a Wild Fox +9"*!
  - **Island Crows (`island_crow`):** Placing `autumn_birdhouse`s and berry offerings raises Crow Trust; at Trust `>= 35`, perched crows periodically drop gleaming **Shiny Trinkets** (`+1 Witchstone` or `+12 Embers` or a rare seed) beside your Cabin porch or birdhouse!
  - **Autumn Deer (`autumn_deer`):** Grazing near sculpted ponds, planted maple groves, or pumpkin offerings raises Deer Trust; trusting herds visit your orchards peacefully, fertilizing tiles (`fertility += 0.15`) and inspiring villager *"Watched Deer at Waterfall +8"* moodlets!
  - **Firefly Swarms (`firefly_pollination`):** Drawn to ponds, birdhouses, wildflowers, and lanterns; hovering fireflies actively **pollinate adjacent outdoor crops** (`+25%` double-harvest chance + golden sparkle aura)!
  - **Stream Fish & Shore Crabs & Dusk Bats:** Sculpting ponds spawns new leaping fish; low-tide crabs scatter playful driftwood/sea-salt curiosities when befriended; cavern bats lead villagers to undiscovered crystal veins!

---

## 4. Fluid Continuous Adaptive UI, Accessibility, PWA & Closed-Loop Performance Governor

Synthesizes `@oss-tech-scout`'s verified library & architecture spec with `@qa-playtester`'s empirical Chrome findings into one unified Rev 5.0 presentation architecture.

### 4.1 Verified Open-Source Adoption Ledger (Zero Wheel-Reinventing)
- **Runtime Dependencies (`+11.1 KB` gz JS + `~126 KB` offline Latin WOFF2 cached once):**
  - `@floating-ui/dom@^1.8.1` (MIT) — `useFloatingPopover` (`offset`, `flip`, `shift`, `size`, `autoUpdate` + foldable segment boundary) for Barometer, Pantry, Sandbox Dials, Locked Build Tip, and World Inspector.
  - `focus-trap@^8.2.6` (MIT) — WCAG 2.2 keyboard focus trapping & focus return across every Modal, Drawer, and Popover (`A11Y-3`).
  - `@fontsource/fraunces@^5.3.2` (Latin `600`/`700` ~50 KB), `@fontsource-variable/plus-jakarta-sans@^5.3.1` (~38 KB), `@fontsource-variable/atkinson-hyperlegible-next@^5.3.1` (~38 KB — Braille Institute 2025 low-vision variable font) (`A11Y-4`).
  - Built-in `three/addons/*` (`BufferGeometryUtils`, `RoundedBoxGeometry` — `0 KB` new deps) for crisp procedural Rev 5.0 sandbox props.
- **Dev / Build / QA Dependencies (`0 KB` production JS):**
  - `vite-plugin-pwa@^2.0.0` + `workbox-window@^7.4.1` (MIT) — build-time Workbox precache (fixes `PWA-1` first-install offline `503`s!), env-driven `VITE_BASE_PATH` (`/` local, `/hollow-hearth/` in CI + `dist/404.html`), manifest `id`/`scope`/`display_override`/`screenshots` (wide + narrow for Android Rich Install!), separate padded `icon-maskable-192.png`/`512.png`, `registerType: 'prompt'` Save-Before-Reload toast on Pixel 11 Pro (`PWA-1..4`).
  - `fast-check@^5.0.1` (MIT; invoke `fc.assert` directly in Vitest 3.2.7 — **do not** install `@fast-check/vitest@0.6.2`).
  - `@playwright/test@^1.66.1` + `@axe-core/playwright@^4.14.1` — separate `e2e/` suite (`npm run test:e2e`, `npm run test:a11y`; uses local `channel: 'chrome'` on Windows and SwiftShader Chromium on `ubuntu-latest`, keeping `npm test` blazing fast!).
- **Explicitly Rejected:** `bitecs`, `koota`, `miniplex`, `yuka`, `simplex-noise`, `immer`, `three-mesh-bvh` (Hollow Hearth's typed-array `SimState` + `OpenSimplex2S` + analytical heightfield picker + Preact Signals already run at `0.05 ms/tick` with lossless `HH1..HH5` save determinism).

### 4.2 Zero-Hardcoded-Tiers Fluid & Foldable Engine (`src/platform/viewport.ts` + CSS)
- **Complete Removal of `LayoutTier`:** Delete all 6 discrete tier names (`mobile-portrait`, `mobile-compact-landscape`, `touch-laptop`, `desktop-standard`, `ultrawide-32-9`, `tv-4k-10ft`) and the 554-line `.tier-*` cliff rules.
- **`AdaptiveViewportObserver`:** Single live observer combining `ResizeObserver` on `.hh-shell`, `window.visualViewport` (`resize`/`scroll` for Pixel 11 Pro Chrome URL bar & soft keyboard), `window.viewport?.segments` + `(horizontal-viewport-segments: 2)` / `(vertical-viewport-segments: 2)` (live foldable posture morphing!), capability `matchMedia` (`(pointer: coarse)`, `(hover: hover)`, `(prefers-reduced-motion: reduce)`, `(prefers-contrast: more)`, `(forced-colors: active)`), and seamless live `activeInput: 'mouse' | 'touch' | 'keyboard' | 'gamepad'` modality switching (`700ms` touch hysteresis).
- **Pure CSS Continuous Layout Choreography:**
  - `.hh-shell { width: 100dvw; height: 100dvh; container: shell / size; }`
  - Single ergonomic safe-rail formula: `--hud-max-inline: min(calc(100dvw - 2 * var(--hud-pad-inline)), max(1920px, 155dvh));` (automatically scales from `360px` phone to `1920px` 21:9 rail to `2232px` 32:9 rail to `3348px` 4K TV overscan rail with ZERO tier cliffs!).
  - **Working Continuous `--user-ui-scale` (`0.85..1.60`):** EVERY font token (`--text-xs`..`--text-xl`), bar height (`calc(42px * var(--user-ui-scale))`), button padding, and dock card dimension multiplies cleanly by `--user-ui-scale` on **every screen size** (permanently fixing `MORPH-4` & `A11Y-4`!).
  - **Progressive Top-Bar Condensation (`@container topbar`):** Tuned to empirical Chrome measurements (`#67`/`#69`): `> 1260px` full 3-pod bar, `1080–1260px` hide verbose meta + desktop camera extras, `760–1080px` switch to compact Pantry pill, `< 760px` 2-row grid (`block-size >= 540px`) or single row (`block-size < 540px`) — eliminating `MORPH-1` completely across `900–1265 px` (`1024×768`, `1100×768`, `900×900`, `960×560` — guaranteed `0 px` overlap at EVERY width from `320px` to `5120px`!).
  - **Mutual Popover/Drawer Exclusion & Zero Left-Shift Hack:** Opening any Drawer closes active Barometer/Pantry popovers, and `.has-open-drawer .hh-dock-wrap` negative left-shift is deleted permanently (solving `MORPH-2`'s `-87 px` left-clipped Dock on `915×412` and `BUG-5`'s toast-over-Pumpkin overlap on `1440×900`).
  - **Foldable Segment Rules:** `horizontal-viewport-segments: 2` docks Drawer cleanly in Segment 1 and centers Dock in Segment 0 (zero hinge straddling!); `vertical-viewport-segments: 2` (tabletop posture) puts Controls/Drawer in the lower half and applies `camera.setViewOffset(...)` to center the 3D island cleanly in the upper screen!
  - **Dynamic `--dock-height` Measurement:** A lightweight `ResizeObserver` on `.hh-dock-wrap` drives `--dock-height` on `.hh-shell` so Toasts, Night Threat Chevrons, and Sound Captions always float `10px` above the Dock (`0 px` overlap at every scale or Drawer state, fixing `BUG-5` & `MORPH-2`!).
  - **Preserved Minimap State (`MORPH-5`):** Stores `userMinimapPref` separately from narrow-viewport auto-hide so widening back to desktop/tablet always restores the player's Minimap!

### 4.3 Closed-Loop Dynamic `AdaptivePerfGovernor` (`src/render/adaptiveGovernor.ts`)
- Deletes `detectDefaultRenderQuality` (CPU core count & `isCompact` penalty that stripped bloom on flagship Pixel 11 Pro!).
- Continuously measures `p10` display refresh cadence (`60 / 90 / 120 / 144 Hz`) and `p75` dual wall+JS frame time over a 45-frame sliding window, steering an **8-rung `QualityBudget` ladder** (`dprCap: 0.75..2.0`, `bloomMode: off/half/full`, `msaaSamples: 0|4`, `shadowMapSize: 512|1024|2048`, O(1) `foliageDensity`, `particleBudget`, `pointLightBudget`, `simMaxSubsteps`).
- Smart 120Hz OLED policy (Pixel 11 Pro): runs silky 120 FPS on rungs `4..7`, and smoothly locks to rock-steady 60 FPS on rungs `2..5` under sustained thermal load rather than killing bloom to chase 120Hz; thermal anti-thrash backoff doubles upgrade cooldown (`4s → 8s → 16s → 30s`).
- Replaces 4 cryptic presets in Settings with a clean 3-mode toggle: **`Auto | Performance | Quality`** (losslessly migrating saved `V4` presets).

### 4.4 Gold-Standard Accessibility Suite (WCAG 2.2 AA + GAG + XAG)
- **Zero Keyboard Hijacks (`A11Y-1`, `A11Y-2`):** `Space`/`Enter` world shortcuts strictly ignore interactive DOM elements; roving tabindex arrow keys on all `role="tablist"` groups; `focus-trap` on every Modal/Drawer/Popover; `Escape` works everywhere including `DawnSummaryModal`!
- **3D Keyboard & Gamepad World Reticle (`A11Y-10`):** Pressing `Tab` / `Alt+W` (or moving Gamepad stick) displays a crisp high-contrast 3D ground selection reticle on Surface or Cavern tiles, announcing tile biome, elevation, chemistry (e.g., *"Ash-Enriched Loam, Cinder Pumpkin Ripe"*), and occupant via `<AriaLiveAnnouncer />` (`aria-live="polite"`).
- **Target Size & Contrast Floors (`A11Y-5`, `A11Y-7`):** Strict `>= 28×28 px` fine-pointer floor (exceeding WCAG 2.5.8 `24px`) and `>= 44×44 px` coarse/touch floor across ALL buttons, `<select>` dropdowns, drawer tabs, toast close buttons, seed buy buttons, and 3D world callouts! Minimum `>= 4.5:1` AA contrast across all muted text & badges + optional `>= 7:1` AAA **High-Contrast Mode**.
- **Colorblindness Support (`A11Y-9`):** Zero color-only cues (build ghosts pair solid/dashed rings with `✓`/`×` glyphs + reason text; minimap pairs unique shapes with luminance); built-in **Okabe-Ito Palette** + calibrated SVG daltonization filters (`deuteranopia`, `protanopia`, `tritanopia`) scoped strictly to `.hh-stage` canvases so HUD text stays razor-sharp!
- **Visual Sound Captions & Spatial Sound Radar (`A11Y-9`):** Direct callback bridge from `src/audio/soundEngine.ts` emitting `SoundCaptionEvent`s **even when muted** (`Off | Essential [default] | All`) showing up to 3 subtle directional pills (`◄ ⚡ Thunder rolls`, `► 🔔 Wind chimes sing`, `● 🔥 Bonfire crackles`, `◄ ⚠️ Brushfire ignited!`) + optional edge-compass Spatial Sound Radar!
- **Typography, Motion & Motor Comfort:** Offline **Atkinson Hyperlegible Next** toggle, continuous `85%–160%` UI Scale, live OS `prefers-reduced-motion` subscription + independent **Screen Shake** & **Reduce Flashes** (`WCAG 2.3.1` suppressing lightning sky flashes in shaders!), **One-Handed Dock Alignment** (`center | left | right`), and **Cozy Pause-on-Drawer**!

### 4.5 Rev 5.0 New & Upgraded UI Surfaces
1. **Dock Bar (`DockBar.tsx`):** Adds the **`Sculpt & Grove`** tab (`Raise Hill`, `Carve Hollow`, `Smooth Terrace`, `Sculpt Pond/Stream`, `Plant Grove`, `Leave Offering`) alongside `Tend`, `Homes`, `Workplaces`, `Defense & Ward`, and `Decor` (now housing `hearth_bonfire`, `wind_chime_post`, `autumn_birdhouse`, `wishing_lantern_arch`, `stone_stepping_ford`).
2. **Villager Mind Card (`TownPanel.tsx`):** Upgrades each villager's drawer card with:
   - All **6 Needs** meters (`Warmth`, `Nourishment`, `Rest`, `Belonging`, `Craft`, `Wonder`) + current Utility AI thought bubble (*"Warming hands by the Bonfire"*, *"Rushing water to the pine glade!"*).
   - Active **Moodlets** pill tray (`+12 Toasty Hearthside`, `+9 Fresh Cider Aroma`, `-5 Damp Cloak`).
   - **Active Villager Wish** banner with complete human-readable `objectiveText` + 1-click **"Focus Spot"** button (`BUG-2` solved!).
   - **Memories & Rumors** collapsible section (click any rumor pin to pan directly to the whispered Cave Mouth or Waterfall!).
3. **Sandbox Dials Popover/Panel (`SandboxPanel.tsx`):** Accessible from a clean sliders icon on the Top Utility Rail AND inside New Island Studio — live mid-game toggles for `Free Build / Creative`, `Weather Intensity`, `Wildlife Abundance`, `Wildfire Sparks`, `Cozy Peaceful vs Mist Frontier`, and `Time Flow`.
4. **Spontaneous Event & PWA Update Banners (`Overlays.tsx`, `PwaUpdateBanner.tsx`):** Non-blocking celebratory pills with 1-click **"Watch Event"** camera focus, plus `"Update Ready — Save & Refresh"` on Pixel 11 Pro.
5. **World Callouts & Minimap Upgrade (`Overlays.tsx`, `minimapRenderer.ts`):** Half-width clamped 3D callouts (`BUG-3`), clustered/separated Night threat badges (`BUG-4`), plus a **`Chemistry`** minimap lens showing live Heat halos, Ash-Enriched Fertility, Frozen Ice crossings, active Brushfires, and Rumor Pins!

---

## 5. Canonical Rev 5.0 Frozen TypeScript Contracts

> **Contract Rule:** Wave 1 (`infra-pwa-core`) freezes ALL shared types, registries, commands, events, and grid interfaces below BEFORE Waves 2 and 3 fan out in parallel.

### 5.1 Core Types, Commands & Events Additions (`src/core/`)

```typescript
// ── src/core/types.ts (append-only additions preserving 100% of Rev 4.0 IDs!) ──
export const WILDLIFE_IDS_V5 = [
  'autumn_deer', 'island_crow', 'twilight_owl', 'shore_crab', 'stream_fish', 'cavern_bat',
  'wild_fox', // Rev 5.0 7th guild: curious bonfire-loving autumn fox
] as const;

export const BUILDING_IDS_V5 = [
  // All 28 Rev 4.0 IDs preserved intact, plus 5 Rev 5.0 living-world sandbox props:
  'hearth_bonfire', 'wind_chime_post', 'autumn_birdhouse', 'wishing_lantern_arch', 'stone_stepping_ford',
] as const;

export const TERRAFORM_TOOL_IDS = [
  'raise_hill', 'lower_basin', 'soften_terrace', 'sculpt_water', 'plant_grove',
] as const;
export type TerraformToolId = (typeof TERRAFORM_TOOL_IDS)[number];
export type GrovePlantKind = 'pine_tree' | 'autumn_maple' | 'wildflower';

export const NEED_IDS = ['warmth', 'nourishment', 'rest', 'belonging', 'craft', 'wonder'] as const;
export type NeedId = (typeof NEED_IDS)[number];

export const MOODLET_IDS = [
  'toasty_hearthside', 'watched_deer_waterfall', 'braved_storm_together', 'fresh_cider_aroma',
  'bucket_brigade_hero', 'singing_wind_chimes', 'skated_frozen_brook', 'fulfilled_hearts_wish',
  'bonfire_melody', 'befriended_wild_fox', 'alluvial_bloom_stroll', 'warm_cavern_spring',
  'cozy_neighbor_chat', 'damp_cloak', 'chilly_draft', 'spooked_by_mist',
] as const;
export type MoodletId = (typeof MOODLET_IDS)[number];

export const EMERGENT_EVENT_IDS = [
  'bonfire_music_night', 'storm_hearth_huddle', 'dawn_mushroom_forage',
  'frozen_river_lantern_walk', 'firefly_migration', 'wandering_peddler',
] as const;
export type EmergentEventId = (typeof EMERGENT_EVENT_IDS)[number];

export type UtilityActionId =
  | 'douse_brushfire' | 'retreat_spooked' | 'shelter_from_storm' | 'patrol_watch'
  | 'attend_town_event' | 'warm_by_hearth' | 'eat_cider_meal' | 'rest_at_home'
  | 'work_shift' | 'socialize_neighbor' | 'admire_scenic_wonder' | 'stroll_frozen_river'
  | 'befriend_wildlife' | 'tinker_personal_project';

export interface SandboxRules {
  creativeFreeBuild: boolean;
  weatherIntensity: 'calm' | 'natural' | 'dramatic';
  wildlifeAbundance: 'quiet' | 'lively' | 'abundant';
  wildfireSparks: boolean;
  cozyFireSafeHomes: boolean;
  frontierMode: 'cozy_peaceful' | 'mist_frontier';
  timeFlow: 'frozen_day' | 'relaxed' | 'standard' | 'brisk';
}

// Extended ActionReason additions:
// | 'too_steep' | 'protected_landmark' | 'no_fire_here' | 'peddler_absent'
```

**New `GameCommand` Variants (`src/core/commands.ts`):**
- `{ readonly type: 'TERRAFORM_TILE'; readonly tool: TerraformToolId; readonly tx: number; readonly ty: number; readonly groveKind?: GrovePlantKind }`
- `{ readonly type: 'DOUSE_FIRE'; readonly tx: number; readonly ty: number }`
- `{ readonly type: 'IGNITE_SPARK_TEST'; readonly tx: number; readonly ty: number }` *(deterministic testing / creative hook)*
- `{ readonly type: 'LEAVE_WILDLIFE_OFFERING'; readonly tx: number; readonly ty: number; readonly resourceId: 'cinder_pumpkin' | 'wisp_berry' | 'cinder_apple' }`
- `{ readonly type: 'UPDATE_SANDBOX_RULES'; readonly patch: Partial<SandboxRules> }`
- `{ readonly type: 'CLAIM_WISH'; readonly villagerId: EntityId }`
- `{ readonly type: 'TRADE_PEDDLER'; readonly offerIdx: number }`

**New `SimEventMap` Variants (`src/core/events.ts`):**
- `'chemistry:fireIgnited'`: `{ tx: number; ty: number; cause: 'lightning' | 'gale_spark' | 'test' }`
- `'chemistry:fireExtinguished'`: `{ tx: number; ty: number; by: 'rain' | 'stream' | 'pip' | 'villager' | 'player' | 'burnout'; villagerId?: EntityId }`
- `'chemistry:iceChanged'`: `{ tx: number; ty: number; frozen: boolean }`
- `'chemistry:volunteerSprouted'`: `{ tx: number; ty: number; kind: 'cinder_pumpkin' | 'cinder_apple' | 'glowcap_mushroom' | 'wildflower'; layer: WorldLayer }`
- `'chemistry:windChime'`: `{ wx: number; wy: number; windSpeed: number; pitchIdx: number }`
- `'sandbox:terraformed'`: `{ tx: number; ty: number; tool: TerraformToolId; waterChanged: boolean }`
- `'sandbox:rulesChanged'`: `{ rules: SandboxRules }`
- `'villager:moodletGained'`: `{ villagerId: EntityId; moodletId: MoodletId; label: string; delta: number }`
- `'villager:rumorShared'`: `{ fromId: EntityId; toId: EntityId; rumorId: string; kind: RumorKind; tx: number; ty: number; layer: WorldLayer }`
- `'villager:wishFulfilled'`: `{ villagerId: EntityId; wishId: string; title: string; wx: number; wy: number }`
- `'event:started'`: `{ eventId: EmergentEventId; label: string; focusX: number; focusY: number }`
- `'event:ended'`: `{ eventId: EmergentEventId }`
- `'wildlife:befriended'`: `{ wildlifeId: WildlifeId; trust: number; wx: number; wy: number }`
- `'wildlife:trinketDropped'`: `{ wildlifeId: WildlifeId; wx: number; wy: number; resourceId: ResourceId; amount: number }`

### 5.2 `ChemistryGrid`, `VillagerMind` & `SimState` Extensions (`src/world/chemistryGrid.ts`, `src/sim/types.ts`)

```typescript
export interface ChemistryGrid {
  readonly width: number;
  readonly height: number;
  readonly heat: Float32Array;             // 0..1 warmth field
  readonly frost: Float32Array;            // 0..1 frost coverage
  readonly ice: Uint8Array;                // 0..255 freshwater ice thickness (>=160 walkable)
  readonly fire: Uint8Array;               // 0..255 active brushfire intensity
  readonly ash: Float32Array;              // 0..1 post-fire ash (+40% fertility)
  readonly fertility: Float32Array;        // 0..1.5 soil fertility (loam + ash + alluvial + pollination)
  readonly aroma: Float32Array;            // 0..1 downwind bakery/bonfire/offering aroma
  readonly light: Float32Array;            // 0..1 cached light ecology density
  readonly sound: Float32Array;            // 0..1 wind chimes / bonfire music / waterfalls
  readonly activeFireIndices: Int32Array;  // Sparse active fire list (zero scan cost when 0 fires!)
  activeFireCount: number;
  frozenTileCount: number;
  chemistryVersion: number;                // Bumped on visible fire/ash/ice/fertility changes for GPU upload
}

export interface VillagerNeeds {
  warmth: number;                          // 0..100
  nourishment: number;                     // 0..100
  rest: number;                            // 0..100
  belonging: number;                       // 0..100
  craft: number;                           // 0..100
  wonder: number;                          // 0..100
}

export interface MoodletInstance {
  readonly id: MoodletId;
  readonly label: string;
  readonly delta: number;
  expiresTick: number;
}

export interface MemoryEntry {
  readonly kind: 'fought_fire' | 'storm_huddle' | 'shared_bonfire' | 'received_gift' | 'discovered_spot' | 'wish_granted';
  readonly partnerId?: EntityId;
  readonly summary: string;
  readonly tx: number;
  readonly ty: number;
  readonly layer: WorldLayer;
  readonly day: number;
  readonly valence: number;                // -10..+20
}

export type RumorKind = 'undiscovered_portal' | 'glowcap_hollow' | 'scenic_waterfall' | 'fox_den' | 'ash_bloom' | 'shrine_whisper';

export interface RumorEntry {
  readonly id: string;
  readonly kind: RumorKind;
  readonly text: string;
  readonly tx: number;
  readonly ty: number;
  readonly layer: WorldLayer;
  readonly originVillagerId: EntityId;
  hops: number;
  readonly expiresDay: number;
  sharedWithPlayer: boolean;
}

export interface VillagerWish {
  readonly id: string;
  readonly kind: 'place_near_landmark' | 'place_in_biome' | 'terraform_landscape' | 'place_building' | 'gift_item' | 'harvest_crop';
  readonly title: string;
  readonly objectiveText: string;          // Always explicit human-readable text (kills BUG-2!)
  readonly targetId: string;
  readonly targetTx?: number;
  readonly targetTy?: number;
  readonly targetRadius?: number;
  readonly requiredCount: number;
  progress: number;
  readonly rewardEmbers: number;
  readonly rewardFriendship: number;
}

export interface ActiveEmergentEvent {
  readonly id: EmergentEventId;
  readonly label: string;
  readonly description: string;
  readonly focusX: number;
  readonly focusY: number;
  readonly startedTick: number;
  readonly endsTick: number;
  readonly peddlerOffers?: readonly PeddlerOffer[];
}

export interface PeddlerOffer {
  readonly giveResource: ResourceId;
  readonly giveAmount: number;
  readonly receiveResource: ResourceId;
  readonly receiveAmount: number;
  purchased: boolean;
}

export interface WildlifeOffering {
  readonly id: EntityId;
  readonly resourceId: 'cinder_pumpkin' | 'wisp_berry' | 'cinder_apple';
  readonly tx: number;
  readonly ty: number;
  readonly spawnedTick: number;
  remainingCharges: number;
}
```

**`SimState` Rev 5.0 Additions (`saveVersion: 5`):**
- `readonly chemistry: ChemistryGrid;` (allocated on `WorldState` and mirrored on `WorldSnapshot` zero-alloc!)
- `sandboxRules: SandboxRules;`
- `activeEvent: ActiveEmergentEvent | null; lastEventEndDay: number;`
- `wildlifeTrust: Record<WildlifeId, number>; wildlifeOfferings: WildlifeOffering[];`
- `discoveredRumors: RumorEntry[];` (player-learned rumor pins shown on Minimap!)
- `WorldGrid` gains `terrainVersion: number` and `waterVersion: number` so live terraforming triggers O(1) dirty-checked `TerrainChunkManager` & `WaterSystem3D` rebuilds!
- `VillagerEntity` gains `needs: VillagerNeeds`, `currentAction: UtilityActionId`, `actionLabel: string`, `actionCommitUntilTick: number`, `carryingWaterBucket: boolean`, `moodlets: MoodletInstance[]`, `memories: MemoryEntry[]`, `rumors: RumorEntry[]`, `activeWish: VillagerWish | null` (preserving legacy `warmth`/`rest`/`social` synchronized from `needs` and legacy `activeFavor` alias so existing tests migrate smoothly!).

### 5.3 Platform, Governor & Accessibility Contracts (`src/platform/types.ts`, `src/render/adaptiveGovernor.ts`, `src/audio/soundEngine.ts`)
- **`ViewportMetrics`** (`inlineSize`, `blockSize`, `aspectRatio`, `rawDpr`, `safeArea`, `segments`, `foldPosture`, `hingeRect`, `pointerCoarse`, `anyPointerCoarse`, `canHover`, `activeInput`, `prefersReducedMotion`, `prefersHighContrast`) replaces `LayoutTier` / `ViewportProfile`.
- **`PerformanceMode = 'auto' | 'performance' | 'quality'`** + **`QualityBudget`** + **`GovernorTelemetry`** in `src/render/adaptiveGovernor.ts`.
- **`AccessibilityPrefs`** (`fontMode`, `uiScalePct: 85..160`, `colorVisionMode`, `highContrast`, `reducedMotion`, `screenShake`, `reduceFlashes`, `soundCaptions`, `spatialSoundRadar`, `dockAlignment`, `pauseOnDrawer`) in `UserPrefs` (`PREFS_KEY_V5`, lossless `V4 → V5` migration).
- **`SoundCaptionEvent`** (`{ id, category, text, bearing, importance, worldX?, worldY?, timestampMs }`) emitted via `ISoundEngine.onCaption(cb)` even when muted!
- **`SAVE_VERSION = 5` (`HH5.` / `HH5U.`)** in `src/persistence/`: serializes `sandboxRules`, RLE-compressed `chemistry` (`ash`, `fertility`, `ice`, `fire`) & live terraform height/water deltas (`terraformDeltas`), `wildlifeTrust`, `wildlifeOfferings`, villager `needs`/`moodlets`/`memories`/`rumors`/`activeWish`, and `activeEvent`, while migrating `v1→v2→v3→v4→v5` losslessly and normalizing `dawn_summary` safely (`BUG-1`)!

---

## 6. Exact Zero-Collision Parallel Engineering Module Map & QA Harness

### 6.1 Non-Overlapping Module Ownership Matrix (Waves 1–4)

| Wave & Worker Role | Exclusive File Ownership (Globs) | Must NOT Touch | Core Deliverables & Acceptance Gate |
| :--- | :--- | :--- | :--- |
| **Wave 1: `infra-pwa-core`** *(Foundation Freeze)* | `package.json`, `package-lock.json`, `vite.config.ts`, `playwright.config.ts`, `.github/workflows/deploy-pages.yml`, `index.html`, `src/vite-env.d.ts`, `public/art/icon-maskable-*.png`, remove `public/sw.js` & `public/manifest.webmanifest`, `src/core/*`, `src/content/*`, `src/world/types.ts`, `src/world/chemistryGrid.ts`, `src/platform/types.ts`, `src/sim/types.ts`, stub files for new `src/sim/systems/{chemistry,sandbox,utilityAi,socialMemory,emergentEvent}System.ts` | `src/world/islandGen.ts`, `src/sim/engine.ts`, `src/render/`, `src/audio/`, `src/ui/`, `src/persistence/` | Install all verified npm packages (`@floating-ui/dom`, `focus-trap`, `@fontsource/*`, `vite-plugin-pwa`, `workbox-window`, `fast-check`, `@playwright/test`, `@axe-core/playwright`); configure `VitePWA` env-driven `VITE_BASE_PATH` (`/hollow-hearth/`) + padded maskable icons + `dist/404.html`; add `TraitMask` to `SpatialHashGrid`; register 5 new props + `wild_fox` + `TerraformToolId` + `MoodletId` + `EmergentEventId`; freeze ALL Rev 5 TypeScript contracts (`npm run typecheck` passes green!). |
| **Wave 2A: `world-terraform`** *(Parallel)* | `src/world/worldState.ts`, `src/world/terraform.ts`, `src/world/hydrology.ts`, `src/world/autotile.ts`, `src/world/pathfinding.ts`, `src/world/index.ts`, `tests/worldgen-v4.test.ts`, `tests/pathfinding-and-fog.test.ts` | `src/core/`, `src/content/`, `src/sim/`, `src/render/`, `src/ui/` | Implement real-time incremental `applyTerraformBrush` (Gaussian hill/basin/terrace/pond-stream with safety guardrails, local `slope`/`flowAccum`/`moveCost` updates, `terrainVersion`/`waterVersion`), `TILE_FLAG_FROZEN_ICE` walkability support, and attach `ChemistryGrid` cleanly to `WorldState`. |
| **Wave 2B: `sim-chemistry-sandbox`** *(Parallel)* | `src/sim/state.ts`, `src/sim/engine.ts`, `src/sim/index.ts`, `src/sim/systems/{chemistry,sandbox,wildlife,weather,farming,building,fog,pet,time}System.ts`, `tests/chemistry-sandbox.test.ts`, `tests/weather-ecology-caves.test.ts` | `src/sim/systems/{utilityAi,socialMemory,emergentEvent,villager,schedule,relationship}System.ts`, `src/world/`, `src/render/`, `src/ui/` | Implement full `chemistrySystem.ts` (Wildfire+Ash, Frozen Ice Bridges w/ safe melt-nudge, Alluvial Bloom, Downwind Aroma, Windborne Volunteer Flora, Heat/Light/Sound fields), `sandboxSystem.ts` (Terraform commands, 5 new props, live `SandboxRules`), `wild_fox` + wildlife taming/offerings/trinkets/pollination, Pip fire-dousing, and wire `engine.ts` multi-cadence loop cleanly via `SimSystemBundle`. |
| **Wave 2C: `sim-utility-social`** *(Parallel)* | `src/sim/systems/{utilityAi,socialMemory,emergentEvent,villager,schedule,relationship}System.ts`, `tests/utility-ai-social.test.ts`, `tests/villagers-pets.test.ts` | `src/sim/engine.ts`, `src/sim/state.ts`, `src/sim/systems/{chemistry,sandbox,wildlife,weather,farming,building}System.ts`, `src/render/`, `src/ui/` | Replace rigid schedules with Dave Mark IAUS `utilityAiSystem.ts` (6 continuous Needs, 14 scored actions incl. Bucket Brigade & Ice Skating & Scenic Admiration), `socialMemorySystem.ts` (16 Moodlets, 12-slot Memories, Rumor Propagation Graph, world-aware `VillagerWish` w/ explicit `objectiveText`), and `emergentEventSystem.ts` (6 organic world-state Spontaneous Town Events + Peddler trades). |
| **Wave 2D: `platform-persistence`** *(Parallel)* | `src/platform/{viewport,webAdapter,storage,inputManager,index}.ts`, `src/persistence/*`, `tests/persistence-v5.test.ts`, `tests/viewport-and-input.test.ts` | `src/core/`, `src/sim/`, `src/world/`, `src/render/`, `src/ui/` | Implement continuous zero-tier `AdaptiveViewportObserver` (`ResizeObserver` + `visualViewport` + `window.viewport.segments` + capability `matchMedia` + live modality), fix `A11Y-1`/`A11Y-2` global `Space`/`Enter` keyboard hijacks in `InputManager`, add Keyboard World Reticle commands, persist `AccessibilityPrefs` & `PerformanceMode` (`V4→V5`), and build lossless `SAVE_VERSION = 5` (`HH5.`) + `v1→v2→v3→v4→v5` migrator (normalizing stale `dawn_summary` for `BUG-1`). |
| **Wave 3A: `render-governor-world`** *(Parallel)* | `src/render/adaptiveGovernor.ts`, `src/render/{renderer,camera,fieldTexture,heightSampler,minimapRenderer,types,index}.ts`, `src/render/shaders/*`, `src/render/terrain/*`, `src/render/water/*`, `src/render/fog/*`, `src/render/sky/*`, `src/render/cavern/*` | `src/render/meshes/`, `src/render/vfx/`, `src/render/entityLayer.ts`, `src/sim/`, `src/ui/` | Implement closed-loop 8-rung `AdaptivePerfGovernor` (60/90/120/144Hz detection, p75 pacing, thermal backoff), continuous aspect camera + tabletop foldable `setViewOffset`, real-time `waterVersion`/`terrainVersion` incremental mesh sync, glittering frozen stream ice shader, ash-enriched soil & heat glow rendering, `uReduceFlashes`/`uReducedMotion`, 3D Keyboard World Reticle + valid-water Bridge highlight, fixed foreground Cavern cutaway (`BUG-6`), and `Chemistry` Minimap lens + Rumor pins. |
| **Wave 3B: `render-sandbox-vfx`** *(Parallel)* | `src/render/meshes/*`, `src/render/vfx/*`, `src/render/entityLayer.ts`, `src/render/assetRegistry.ts` | `src/render/renderer.ts`, `src/render/shaders/`, `src/render/terrain/`, `src/render/water/`, `src/ui/` | Build stylized 3D kits (`three/addons` `BufferGeometryUtils`/`RoundedBoxGeometry`) for all 5 new props (`hearth_bonfire`, swaying `wind_chime_post`, `autumn_birdhouse`, `wishing_lantern_arch`, `stone_stepping_ford`), 3D `wild_fox` & curled-by-fire pose, bucket-carrying villagers, GPU brushfire flames + embers + ash motes, drifting dusk wishing sky lanterns, firefly pollination sparkles, and O(1) `foliageDensity`/`particleBudget` scaling from governor! |
| **Wave 3C: `audio-captions`** *(Parallel)* | `src/audio/*`, `tests/audio-v5.test.ts` | `src/render/`, `src/ui/`, `src/sim/` | Add procedural Web Audio synthesis for pentatonic `wind_chime_post` (rate/timbre driven by live `windSpeed`), bonfire crackle & Spontaneous Music Night stems, frozen ice crunch/chime, brushfire whoosh & bucket water splash, wild fox yip, AND the **`SoundCaptionEvent` + Spatial Bearing bridge** (`onCaption`) emitting captions even when muted (`A11Y-9`)! |
| **Wave 3D: `ui-adaptive-a11y`** *(Parallel)* | `src/ui/*`, `src/app/*`, `tests/ui-preact.test.tsx`, `tests/ui-store.test.ts` | `src/core/`, `src/world/`, `src/sim/`, `src/render/`, `src/audio/` | Delete 6-tier CSS cliffs; implement pure `@container` + `clamp()` + foldable `viewport-segments` CSS + working `--user-ui-scale` (`85%–160%`) + Fontsource fonts; wire `@floating-ui/dom` (`useFloatingPopover`) & `focus-trap`; build `<SoundCaptionsOverlay />`, `<PwaUpdateBanner />`, `<SandboxPanel />`, `<AriaLiveAnnouncer />`, `Sculpt & Grove` dock tab, **Villager Mind Card + Wish text**, Okabe-Ito/CVD/High-Contrast/One-Handed/Pause-on-Drawer controls; fix `BUG-1` (`DISMISS_DAWN_SUMMARY` save), `BUG-2` (Wish text), `BUG-3`/`BUG-4`/`BUG-5` (clamped callouts, clustered threats, `--dock-height` toasts), `MORPH-5` (Minimap restore), `A11Y-3`/`A11Y-5..8`! |
| **Wave 4: `qa-harness-release`** *(Verification & Deploy)* | `tests/propertyFuzz.test.ts`, `tests/integration-e2e.test.ts`, `e2e/*`, `README.md`, `docs/audit/rev5-verification-report.md` | `src/` *(bugfixes handed back to owners if found)* | Author `fast-check` property fuzz suites (worldgen, chemistry conservation, Utility AI liveness, economy & `HH5.` roundtrip), Playwright `e2e/` suites (`gameplay-loop`, `form-factor-morph` zero-reload across all 12 viewports + open drawer/popover, `@axe-core/playwright` WCAG 2.2 AA `0` violations, `pwa-subpath-offline` `/hollow-hearth/` `firstVisitOfflineOk === true`), verify full green CI + live Chrome + Pixel 11 Pro PWA readiness! |

### 6.2 Parallel Wave Execution DAG & Hard Verification Gates

```mermaid
flowchart TD
  W1["Wave 1: Foundation Freeze<br/>infra-pwa-core<br/>(npm OSS stack, VitePWA, core/content/world/sim/platform frozen contracts)"]
  W2A["Wave 2A: world-terraform<br/>(ChemistryGrid, Real-Time Sculpt,<br/>Ice Nav, Hydrology)"]
  W2B["Wave 2B: sim-chemistry-sandbox<br/>(Wildfire/Ash, Ice Bridges, Aroma,<br/>Sandbox Dials, Foxes/Taming)"]
  W2C["Wave 2C: sim-utility-social<br/>(IAUS 6-Need Utility AI, 16 Moodlets,<br/>Memories/Rumors, Wishes, 6 Events)"]
  W2D["Wave 2D: platform-persistence<br/>(AdaptiveViewportObserver, Space/Enter Fix,<br/>HH5 Save & v4->v5 Migration)"]
  G1{"Gate 1: Headless Kernel Green<br/>tsc --noEmit + vitest run<br/>(<= 0.15ms/tick, 0 NaN, HH4->HH5 lossless)"}
  W3A["Wave 3A: render-governor-world<br/>(AdaptivePerfGovernor, Ice/Ash Shaders,<br/>Terraform Sync, 3D Reticle)"]
  W3B["Wave 3B: render-sandbox-vfx<br/>(5 Sandbox Props, Wild Fox, Flames,<br/>Sky Lanterns, Bucket Brigades)"]
  W3C["Wave 3C: audio-captions<br/>(Wind Chimes, Music Night, Fire/Ice SFX,<br/>Visual Sound Caption Bridge)"]
  W3D["Wave 3D: ui-adaptive-a11y<br/>(Fluid @container + Foldable CSS,<br/>FloatingUI, FocusTrap, Fonts, MindCard, Captions)"]
  G2{"Gate 2: Automated QA & Live Chrome Gate<br/>fast-check fuzz + Playwright WebGL2 Morph<br/>+ Axe WCAG 2.2 AA (0 violations)<br/>+ /hollow-hearth/ First-Visit Offline PWA PASS"}

  W1 --> W2A & W2B & W2C & W2D
  W2A & W2B & W2C & W2D --> G1
  G1 --> W3A & W3B & W3C & W3D
  W3A & W3B & W3C & W3D --> G2
```

### 6.3 Automated QA Harness & Definition of Done (Rev 5.0 Acceptance Criteria)
1. **Typecheck, Unit & `fast-check` Property Fuzzing (`npm run typecheck && npm test`):**
   - `0` TypeScript errors (`strict: true`); all existing + Rev 5.0 Vitest suites pass in `< 18s`.
   - `tests/propertyFuzz.test.ts` (`fast-check@5.0.1`) verifies across randomized seeds & chaotic command streams: `0` NaN/negative resources, `ChemistryGrid` bounds `[0..1]`/`[0..255]`, Cozy wildfire home immunity, safe ice-melt unstranding, Utility AI finite scores, terraforming landmark protection, and bitwise `HH5.` encode/decode round-trip isomorphism!
2. **Automated Playwright WebGL2 + Morph + Accessibility + PWA Suite (`npm run test:e2e && npm run test:a11y`):**
   - **`e2e/gameplay-loop.spec.ts`:** Exercises terraforming, placing `hearth_bonfire` + `wind_chime_post`, triggering brushfire → Bucket Brigade → Ash-Enriched Soil, `moonlit_frost` → walkable Frozen Ice Bridge → safe Dawn melt, Villager Wish completion + Rumor pin, Spontaneous Event, Dawn dismiss + reload (proving `BUG-1` fixed!), and `HH5.` export/import.
   - **`e2e/form-factor-morph.spec.ts`:** Single no-reload session morphing through `1440×900 → 412×915 → 915×412 → 884×1104 → 1024×768 → 1100×768 → 900×900 → 960×560 → 640×820 → 960×540 → 2560×1080 → 1440×900` (including open Drawer + Popover + Build states): asserts **`0 px` pod overlaps**, **`0` off-screen clipped docks/callouts**, **Minimap restored**, and **actual pixel scaling** when changing `uiScalePct` (`100% → 140%`)!
   - **`e2e/accessibility.spec.ts`:** `@axe-core/playwright` (`wcag2a`, `wcag2aa`, `wcag21aa`, `wcag22aa`) returns **`0` violations** across Title, Studio, Active HUD, Town/Cabin/Settings Drawers, and Dawn Summary; verifies `document.fonts.size >= 3`, working `Space`/`Enter` on focused HUD buttons, strict `focus-trap` containment + `Escape` focus return, `>= 24×24` desktop / `>= 44×44` touch targets, Okabe-Ito & Atkinson Hyperlegible toggles, and Visual Sound Captions active while muted!
   - **`e2e/pwa-subpath-offline.spec.ts`:** Serves production build built with `VITE_BASE_PATH=/hollow-hearth/` under simulated GitHub Pages subpath (`301` redirect) on emulated Pixel 11 Pro (`412×915`, touch): asserts **`firstVisitOfflineOk === true` (`0` `503`s)**, valid manifest `id`/`scope`/`start_url`, separate `any` and padded `maskable` icons, and `dist/404.html` presence!
3. **Performance & Bundle Discipline:**
   - Locked `60 FPS` (and silky `120 FPS` auto-capable on Pixel 11 Pro OLED via `AdaptivePerfGovernor`), `<= 0.15 ms/tick` headless soak, `<= 85` draw calls desktop / `<= 55` mobile, `+11.1 KB` gz runtime JS delta, `~126 KB` offline Latin WOFF2 fonts, `0` console errors/warnings!
