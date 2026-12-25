# Hollow Hearth — Revision 5.0

**A living, systemic 3D storybook diorama Halloween island sandbox, emergent Utility AI township, subterranean cavern explorer, wildlife-taming, and mist-defense game** built with TypeScript, Three.js WebGL2 (`three@0.187.0` + `postprocessing@6.39.6`), Preact 11 + `@preact/signals`, procedural spatial Web Audio, and an offline-first Workbox PWA.

**Play Live (Desktop, Tablet, Foldable & Pixel 11 Pro Offline PWA):** [https://crocodi1ian.github.io/hollow-hearth/](https://crocodi1ian.github.io/hollow-hearth/)

Begin on a warm, lantern-lit autumn plateau in the Whispering Pine Woods, where winds sweep maple leaves, bakery aromas, and drifting embers across sculpted hills; mountain streams freeze into walkable moonlit ice bridges; villagers follow continuous personal needs, memories, rumors, and heart's wishes; wild foxes curl up beside crackling Hearth Bonfires; and translucent swirling **Ancient Island Miasma** parts around your Crooked Cabin until you light the **Grand Harbor Lighthouse** — or sculpt your own peaceful eternal autumn sanctuary.

---

## What's New & Core Systems (Revision 5.0)

### 1. Systemic World Chemistry Engine (`ChemistryGrid` & `chemistrySystem`)
Every surface tile runs a deterministic, wind-coupled 2 Hz physical chemistry simulation seamlessly bridged to terrain shaders, GPU overlays, pathfinding, and villager AI:
- **Downwind Wildfire, Ash `+40%` Fertility & Cozy Fire-Safe Homes:** Dry autumn gusts and lightning sparks can ignite brushfires that spread downwind across dry timber and grass (`activeFireIndices`), leaving rich ember ash that boosts crop & flora fertility by **`+40%`**. Villagers autonomously form **Bucket Brigades** (`douse_brushfire`) to rush freshwater onto flames, while the Cozy Safety Contract keeps `cabin_hearth`, `grand_lighthouse`, and Shrines 100% fireproof (and `cozyFireSafeHomes` shields intact cottages by default).
- **Moonlit Frost Walkable Frozen Ice Bridges:** During **Moonlit Frost**, freshwater streams and meadow ponds freeze solid into glittering **Frozen Ice Bridges** (`TILE_FLAG_FROZEN_ICE`, updating pathfinding `moveCost` live so villagers and wildlife can stroll or skate across brooks — with safe zero-stranding shore nudges when ice thaws beside warmth or sunrise).
- **Alluvial Bloom:** **Autumn Drizzle** and **Thunderstorms** hydrate low-lying valleys and sculpted hollows, automatically watering outdoor plots and sprouting wildflower blooms and mushrooms along fertile banks.
- **Downwind Aromas:** Semi-Lagrangian wind advection carries spiced **Hearth Bakery** cider and roasting **Hearth Bonfire** aromas downwind across the island, drawing villagers for comfort moodlets (`Fresh Cider Aroma`) and luring curious **Autumn Red Foxes** toward warm clearings.
- **Windborne Seeding:** Gusty autumn winds carry drifting seeds off mature crops to sprout volunteer pumpkin, berry, and herb patches downwind across fertile soil.

### 2. Emergent Utility AI Life-Sim, Social Memories & Spontaneous Town Events
Townsfolk are autonomous storytellers driven by a Dave Mark **Infinite Axis Utility System (IAUS)** rather than rigid scripts:
- **6 Continuous Villager Needs (`[0..100]`):** *Warmth, Nourishment, Rest, Belonging, Craft,* and *Wonder* — evaluated with smooth exponential, logistic, and quadratic urgency curves plus geometric compensation and anti-thrash commitment inertia.
- **14 IAUS Utility Actions:** `douse_brushfire`, `retreat_spooked`, `shelter_from_storm`, `patrol_watch`, `attend_town_event`, `warm_by_hearth`, `eat_cider_meal`, `rest_at_home`, `work_shift`, `socialize_neighbor`, `admire_scenic_wonder`, `stroll_frozen_river`, `befriend_wildlife`, and `tinker_personal_project`.
- **16 Moodlets & 12-Slot Episodic Memories:** Every villager carries up to 12 rich personal memories and active moodlets (e.g., *Toasty Hearthside, Bucket Brigade Hero, Skated the Frozen Brook, Singing Wind Chimes, Braved the Storm Together, Befriended a Wild Fox, Fulfilled Heart's Wish*).
- **Rumor Propagation Graph & World-Aware Wishes:** Neighbors exchange 6 rumor types (*Undiscovered Cave Portals, Glowcap Hollows, Scenic Waterfalls, Fox Dens, Ash Blooms, Shrine Whispers*) when chatting or huddling indoors, and generate world-aware **Villager Wishes** with explicit actionable objectives (such as placing Autumn Wind Chimes in a specific biome) visible in each villager's Mind Card.
- **6 Spontaneous Emergent Town Events + Wandering Peddler:**
  1. **Spontaneous Bonfire Music Night** — Twilight acoustic melodies around lit Hearth Bonfires (`2×` friendship gain).
  2. **Storm Hearth Huddle** — Neighbors shelter indoors sharing warm cider and trading rumors at `2×` speed.
  3. **Dawn Mushroom Foraging Party** — Post-rain group stroll gathering wild berries, wildflowers, and Glowcap Shrooms.
  4. **Frozen River Lantern Walk** — Lantern-lit twilight promenade across glittering frozen brooks during Moonlit Frost.
  5. **Twilight Firefly Migration** — Pollinating golden-mint swarms sweeping ponds and gardens (`+30%` crop growth & double harvests).
  6. **Wandering Island Peddler** — A lantern-lit coastal skiff mooring with three rotating cozy trades for rare seeds, teas, and Witchstone.

### 3. Tactile Sandbox, Live Terraforming & Wildlife Taming
- **5 Live Terraforming Brushes (`[L]` Sculpt Drawer):**
  - **Raise Knoll (`raise_hill`)** — Smooth Gaussian hilltop elevation (`+0.4 m`).
  - **Carve Hollow (`lower_basin`)** — Sheltered meadow basin (`-0.4 m`) gathering alluvial moisture.
  - **Smooth Terrace (`soften_terrace`)** — Softens steep slopes into buildable hillside terraces.
  - **Sculpt Pond & Stream (`sculpt_water`)** — Carves freshwater bends that hydrate soil, welcome trout, and freeze in Frost.
  - **Plant Living Grove (`plant_grove`)** — Sprouts swaying Pines, Crimson Maples, or Wildflower meadows.
  - All brushes enforce strict safety guardrails protecting the 5-tile coastal ocean moat, Cabin Hearth porch, Shrines, Cave Portal mouths/exits, and placed structures.
- **33 Total Buildable Structures:** All 28 Rev 4.0 Civic, Home, Workplace, Cavern, Defense/Fog & Decor buildings **+ 5 Rev 5.0 Living-World Sandbox Props:**
  - **Hearth Bonfire (`hearth_bonfire`)** — Crackling warmth/aroma gathering ring that melts frost halos, invites foxes, and anchors Bonfire Music Nights.
  - **Autumn Wind Chimes (`wind_chime_post`)** — Brass-and-bamboo chimes singing pentatonic melodies in live gusts, boosting wonder and soothing spooked villagers.
  - **Autumn Birdhouse (`autumn_birdhouse`)** — Roost attracting crows, songbirds, and fireflies whose befriended crows drop gleaming Witchstone & Ember trinkets.
  - **Wishing Lantern Arch (`wishing_lantern_arch`)** — Timber archway releasing glowing sky lanterns at Dusk.
  - **Stone Stepping Ford (`stone_stepping_ford`)** — Mossy stream stepping stones (`moveCost = 1`) for effortless creek crossings.
- **Live Mid-Game `SandboxRules` Dials (`[X]` Sandbox Drawer):** Toggle **Creative Free-Build**, **Weather Intensity** (`Calm / Natural / Dramatic`), **Wildlife Abundance** (`Quiet / Lively / Abundant`), **Wildfire Sparks**, **Cozy Fire-Safe Homes**, **Frontier Mode** (`Cozy Peaceful` vs `Mist Frontier`), and **Time Flow** (`Frozen Day / Relaxed / Standard / Brisk`) anytime without restarting.
- **7 Autonomous Wildlife Guilds & Wildlife Offerings:** *Autumn Deer, Autumn Crows, Twilight Owls, Tidal Shore Crabs, Leaping Stream Fish, Dusk Cavern Bats,* plus Rev 5.0's **Autumn Red Fox (`wild_fox`)**. Leave resource offerings (`PLACE_OFFERING`) to earn species Trust, watch befriended foxes nap beside Hearth Bonfires, and receive periodic gleaming trinket gifts.

### 4. Living Topographical Island, Subterranean Caverns, Weather & Lossless Saves
- **Sculpted Geomorphology (`64×64`, `80×80` default, `96×96`, or `128×128`) & Stacked Subterranean `CavernGrid` (`[V]`):** Multi-pass eroded Obsidian Mountains, 7 organic surface biomes, foaming waterfalls, lunar tides, 3–5 seamless hillside Cave Mouths leading to 5 underground cavern zones (*Witchstone Crystal Grotto, Bioluminescent Mycelium Hollow, Subterranean Thermal Spring, Vaulted Dusk Bat Roost,* and the **Deepheart Crystal Sanctum**), dual-layer translucent **Ancient Island Miasma** + wind-advected nighttime **Sea-Fog**, 6 physical weather states, 12 curated villagers, 6 adoptable magical companions starting with **Bramble the Black Cat**, 8 crops, and 8 recipes.
- **Lossless `v1 → v2 → v3 → v4 → v5` Saves:** Exports/imports compressed `HH5.` / `HH5U.` seed+delta save codes while automatically migrating legacy `HH1`/`HH2`/`HH3`/`HH4` islands cleanly with automatic flat terracing.

---

## Adaptive UI, Performance Governor, Accessibility & Offline PWA

### Battle-Tested OSS Stack
| Layer | Packages |
| --- | --- |
| **3D WebGL2 & Postprocessing** | `three@0.187.0`, `postprocessing@6.39.6` (selective HDR Kawase Bloom, Vignette, AgX tone mapping) |
| **Reactive HUD & Overlays** | `preact@11.3.0`, `@preact/signals`, `lucide-preact`, `@floating-ui/dom`, `focus-trap` |
| **Self-Hosted Typography** | `@fontsource/fraunces`, `@fontsource-variable/plus-jakarta-sans`, `@fontsource-variable/atkinson-hyperlegible-next` |
| **Offline-First PWA** | `vite-plugin-pwa`, `workbox-window` |
| **Verification & Fuzz QA** | `vitest`, `fast-check`, `@playwright/test`, `@axe-core/playwright` |

### Zero-Tier Continuous Fluid & Foldable Adaptive UI
- **Fluid CSS Architecture:** Powered by CSS Container Queries (`@container`), dynamic viewport units (`100dvw`/`100dvh`), notch/cutout safe areas (`env(safe-area-inset-*)`), foldable hinge detection (`window.viewport.segments`), and a real pixel-scaling **`85%–160%` UI Scale** (`--ui-scale`) setting.
- **6-Mode Auto-Collapsing Minimap:** `Bio | Fog | Town | Wave | Cave | Chem` (with live Chemistry overlay highlighting frozen ice bridges, warmth halos, and active brushfires).
- **Zero-Reload Continuous Morphing:** Verified at **`0 px` overlap** and **`0` clipped controls** across all 12 continuous viewports — from Pixel 11 Pro portrait (`412×915`) & landscape (`915×412`) through foldables (`884×1104`), tablets (`1024×768`), desktop (`1440×900`), ultrawide, and 4K TV.

### Closed-Loop 8-Rung 60/90/120/144Hz `AdaptivePerfGovernor`
- Auto-detects live display refresh cadence (`60 / 90 / 120 / 144 Hz`) and steers an **8-rung continuous quality ladder (`0..7`)** — dynamically tuning DPR cap (`0.75–2.0`), bloom (`off / half / full`), MSAA (`0 / 4×`), shadow map (`512 / 1024 / 2048`), foliage density, particle budget, point lights, and simulation substeps with warmup guards and exponential thermal-oscillation backoff (zero brittle device-name sniffing).

### Full WCAG 2.2 AA, Game Accessibility Guidelines (GAG) & Xbox Accessibility Guidelines (XAG)
- **`0` Axe WCAG 2.2 AA violations** verified across all 9 interactive surfaces (Title, New Island Studio, Active HUD, Town Roster & Mind Card, Sandbox Drawer, Cabin Drawer, Settings, High-Contrast + Atkinson + Okabe-Ito mode, and Dawn Summary).
- **Visual Sound Captions & 8-Way Spatial Sound Radar:** Rate-limited (`<= 4` per `1.5 s`), deduplicated semantic captions and directional compass radar (`N/NE/E/SE/S/SW/W/NW/CENTER`) that remain **100% active even when game audio is muted**.
- **Color, Typography & Motor Accessibility:** Okabe-Ito colorblind-safe / CVD palettes, High-Contrast theme, **Atkinson Hyperlegible Next** font toggle, `focus-trap` modal containment with reliable `Escape` focus return, non-hijacked `Space`/`Enter` HUD activation, `>= 24×24 px` desktop & `>= 44×44 px` mobile touch targets, and a full **3D Keyboard World Reticle (`Alt+W`)** for mouseless play.

### Pixel 11 Pro & GitHub Pages Offline-First PWA
- Served at **[https://crocodi1ian.github.io/hollow-hearth/](https://crocodi1ian.github.io/hollow-hearth/)** with `vite-plugin-pwa` Workbox precaching on **first visit**, dedicated `any` + `maskable` 192/512 icons, `dist/404.html` subpath fallback, and non-intrusive `PwaUpdateBanner` reload prompts.

---

## 10-Layer Modular Architecture

Hollow Hearth Rev 5.0 enforces strict one-way layering (`core ← content ← world ← sim ← persistence | platform ← (render, audio, ui) ← app`) with **zero DOM, WebGL, Three.js, Preact, or `Math.random()` inside the deterministic headless kernel**:

```text
src/
├── core/          # Deterministic sfc32 PRNG substreams, 60 Hz fixed clock, layer-aware SpatialHashGrid, typed EventBus, GameCommands, schema validator
├── content/       # Frozen, schema-validated v5 registries (biomes, caverns, resources, crops, recipes, 33 buildings, 5 terraform tools, 16 moodlets, 6 emergent events, jobs, villagers, pets, 7 wildlife guilds, weathers, enemies, shrines, progression)
├── world/         # Multi-pass geomorphology & erosion, hydrology, stacked CavernGrid, ChemistryGrid (fire/ash/ice/aroma/fertility), incremental Terraform brush engine, organic biomes, split miasma/sea-fog fields, flow-field & portal-aware A*
├── sim/           # Headless deterministic 60 Hz SimulationEngine & 21 systems (time, fog, weather, chemistry, wildlife, cavern, farming, building, economy, villager, utilityAi, socialMemory, schedule, relationship, emergentEvent, sandbox, pet, combat, wave, onboarding, progression)
├── persistence/   # Versioned SavePayloadV5 schemas, compressed HH5./HH5U. seed+delta codec, lossless v1→v2→v3→v4→v5 migrations with auto-terracing, serialized SaveManager
├── platform/      # Web/IndexedDB adapter, ResizeObserver-cached unified 3D InputManager (mouse/touch/trackpad/keyboard/3D reticle/gamepad), continuous fluid & foldable ViewportManager
├── render/        # Three.js WebGL2 diorama renderer, pmndrs/postprocessing EffectPass, closed-loop 8-rung AdaptivePerfGovernor, DioramaCamera3D + heightfield picker, GPU field/chemistry/lightmap textures, terrain/cavern/water/fog/sky shaders, procedural 3D kits, GPU weather VFX, 6-mode minimap
├── audio/         # Procedural Web Audio synth (musicSequencer, sfxSynth, ambientBeds, cavernReverb) + always-available Visual Sound Captions & 8-way Spatial Sound Radar (`captions.ts`)
├── ui/            # Preact 11 + @preact/signals fluid HUD (TopBar, WeatherDial, DockBar, SideDrawer, Town/Sandbox/Pets/Cabin/Inspector/FieldGuide/Settings panels, SoundCaptionsOverlay, AriaLiveAnnouncer, PwaUpdateBanner, TitleOverlay, NewIslandStudio, useFloatingPopover, useFocusTrap)
└── app/           # Bootstrap, 60 Hz accumulator GameController, Workbox PWA registration & entry point
```

---

## Controls (Revision 5.0)

| Action | Mouse & Keyboard | Touch / Trackpad | Gamepad (4K TV / Deck) |
| --- | --- | --- | --- |
| **Interact / Gather / Till / Plant / Douse / Spark** | Left Click (drag to paint-tend plots) | Tap (hold-drag to paint-tend) | **A / Cross** (`Enter`) |
| **3D Keyboard World Reticle (Mouseless Play)** | `Alt+W` to toggle, `WASD` / Arrows to step tile-by-tile, `Enter` to act, `Esc` to exit | — | **D-Pad** + **A** |
| **Pan Camera** | `WASD` / Arrow Keys / Middle-Drag / `Space`+Left-Drag / `Shift`+Right-Drag | 1-Finger Drag (inertial fling) / 2-Finger Trackpad Pan | **Left Stick** |
| **3D Orbital Yaw (Rotate Camera)** | `Q` / `E`, `[` / `]`, `Shift+A` / `Shift+D`, `Shift+Left` / `Shift+Right`, Right-Drag (`> 8px`) | 2-Finger Twist | **Right Stick X** or **LB / RB** |
| **Reset Orbit** | `Backspace` / `\` | Compass Reset | **L3** *(with Camera Home)* |
| **Zoom Camera** | Mouse Wheel / `+` & `-` | 2-Finger Pinch / Trackpad `Ctrl`+Wheel | **Right Stick Y** or **LT / RT** |
| **Camera Home (+ Reset Orbit)** | `R` / `Home` / `0` | Tap Cabin / Minimap | **L3** |
| **Surface ↔ Cavern Cutaway Dive** | `V` *(or click any Cave Mouth)* | Top Bar Layer Toggle / Tap Cave Mouth | **LB + RB** *(simultaneous chord)* |
| **Build / Sculpt Terraforming / Cancel** | `B` (Build), `L` (Sculpt), Right-Click tap / `Esc` to cancel | Dock Tap | **X / Square** (**B / Circle** cancels) |
| **Town / Sandbox / Pets / Cabin Drawers** | `T` (Town & Minds), `X` (Sandbox & Events), `P` (Pets), `C` (Cabin) | Top-Right Rail Buttons | **Y / Triangle** (Town) / **D-Pad** |
| **UI Focus Navigation** | `Tab` / `Shift+Tab`, `Space`/`Enter` on focused HUD controls, `Esc` returns focus | Tap | **D-Pad** + **A** to confirm |
| **Field Guide / Settings / Minimap** | `G` / `H` / `?` (Guide), `O` / `,` (Settings), `M` (Minimap) | HUD Buttons | **Select** (Minimap) |
| **Pause / Cycle Speed (`1×/2×/3×`)** | `Space` (tap when world focused) / `Pause`, `F` (Speed) | Top Bar Controls | **Start / Menu** (Pause) |
| **Ring Dusk Bell (Start Night Early)** | `N` | Dusk Bell Button | **R3** |

---

## Development & Verification Scripts

```bash
# Install dependencies
npm install

# Run dev server with HMR (http://127.0.0.1:5173)
npm run dev

# Strict TypeScript check across src/ and tests/
npm run typecheck

# Full Vitest + fast-check property-fuzz suite (23 files, 159 tests)
npm test

# Permanent real-Chrome WebGL2 Playwright E2E suite (gameplay loop, 12-viewport morph, Axe WCAG 2.2 AA, Pixel 11 Pro /hollow-hearth/ offline PWA)
npm run test:e2e

# Dedicated Axe WCAG 2.2 AA accessibility suite
npm run test:a11y

# Production build (tsc --noEmit + Vite + Workbox PWA + 404.html) & local preview
npm run build
npm run preview
```

For GitHub Pages subpath builds matching `.github/workflows/deploy-pages.yml`:

```bash
VITE_BASE_PATH=/hollow-hearth/ npm run build
```

---

## Design, Research & Verification Documentation

### Revision 5.0 Blueprint, Research & Verification
- **Rev 5.0 Master Architecture Blueprint:** [Rev 5.0 Systemic Architecture Blueprint](docs/design/rev5-systemic-architecture-blueprint.md)
- **Rev 5.0 Final Automated QA & Visual Verification Report:** [Rev 5.0 Verification Report](docs/audit/rev5-verification-report.md)
- **Phase A Live QA Playtest & Accessibility Audit:** [Rev 4.0 Live QA Playtest & Accessibility Audit](docs/audit/rev4-qa-playtest-and-accessibility.md)
- **Phase A OSS Tech, Adaptive Layout & PWA Architecture Research:** [OSS Tech & Adaptive Architecture Research](docs/audit/oss-tech-and-adaptive-architecture.md)

### Earlier Revision Audits & Blueprints
- **Rev 4.0 Master Blueprint:** [Rev 4.0 Redesign Blueprint](docs/design/rev4-redesign-blueprint.md)
- **Rev 4.0 Live Chrome QA:** [Rev 4.0 Gate 2 Live Chrome QA Report](docs/audit/rev4-live-qa-report.md)
- **Rev 3.0 Code & Operational Health Audit:** [Rev 3.0 Code & Operational Health Audit](docs/audit/code-health-audit.md)
- **Rev 4.0 Technology & Engine Research:** [Rev 4.0 Technology & Engine Research](docs/audit/tech-engine-research.md)
- **Rev 3.0 Live Visual & UX Audit:** [Rev 3.0 Live Visual & UX Audit](docs/audit/visual-ux-audit.md)
