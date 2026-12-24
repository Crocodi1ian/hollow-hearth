# Hollow Hearth — Revision 4.0

**A living 3D storybook diorama Halloween island township, farming, cavern exploration, pet-companion, and mist-defense game** built with TypeScript, Three.js WebGL2 (`three@0.187.0` + `postprocessing@6.39.6`), Preact 11 + `@preact/signals` + `lucide-preact`, and procedural spatial Web Audio.

Begin on a warm, lantern-lit autumn plateau in the Whispering Pine Woods, where real-time pines and crimson maples sway in autumn gusts, mountain streams cascade down basalt waterfalls into tidal coves, wild deer graze beside glowing hillside cave mouths, and translucent swirling **Ancient Island Miasma** parts around your smoke-curling Crooked Cabin. Push back the mist with Hearth Beacons, Lantern Spires, and Biome Shrines; dive into subterranean crystal caverns; shelter from autumn thunderstorms; rescue 12 signature villagers and befriend 6 magical companions starting with **Bramble the Black Cat**; and defend your coastal hamlet from nighttime rolling **Sea-Fog** until you light the **Grand Harbor Lighthouse**.

---

## Key Features (Revision 4.0)

### 1. Stylized 3D Storybook Diorama Renderer & Modernized HUD
- **Three.js WebGL2 + Postprocessing Pipeline (`three@0.187.0`, `postprocessing@^6.39.6`):** Telephoto miniature diorama camera (`30° FOV`) with smooth 3D orbital yaw, zoom-coupled pitch easing, analytical O(1) heightfield picking, directional sun/moon shadows (`PCFShadowMap`), GPU-instanced wind-swaying flora, custom biome-splat & cliff-stratification terrain shaders, rain wetness puddles, frost rime, and merged `EffectPass` selective HDR Kawase Bloom + Vignette + AgX tone mapping.
- **Live 3D Title Screen & New Island Studio:** The Title Screen orbits directly over a live procedural 3D autumn island, and the New Island Studio modal renders an instant live topographic minimap preview across sizes and seeds.
- **Preact 11 + `@preact/signals` + `lucide-preact` HUD:** Fine-grained 10 Hz signal-batched HUD with bespoke SVG icons and villager/pet portraits (zero raw OS emoji mismatches), a single unified Top Bar with live Weather & Wind Barometer, unlocked-first Build & Tend Dock, 3-tab Cabin Drawer (`Hearth | Brewing | Shrines`), auto-collapsing 5-mode Minimap (`Bio | Fog | Town | Wave | Cave`), and zero layout overlaps across all 6 Multi-OLED viewport tiers.
- **Verified Gate 2 Chrome QA & Performance Budgets:** `0` console/shader/autoplay errors, `128–135 FPS`, `57–60` desktop (`21` cavern) and `34–41` mobile draw calls, `40.3–42.0 MB` desktop / `8.9 MB` mobile VRAM, `11.36%` desktop core HUD / `22.80%` mobile portrait HUD footprint, `0 px` overlaps, and `100%` of mobile touch targets `>= 44×44 px` (see [Gate 2 Live Chrome QA Report](docs/audit/rev4-live-qa-report.md)).

### 2. Living Topographical Island & Explorable Subterranean Caverns
- **Sculpted Geomorphology (`64×64`, `80×80` default, `96×96`, or `128×128` Sovereign Archipelago):** Multi-pass deterministic worldgen combining warped FBM + ridged **Obsidian Mountains (`7–16 m`)**, thermal and hydraulic erosion, **sea cliffs**, **freshwater streams, meadow ponds, and foaming waterfalls (`Δh >= 1.2 m`)**, animated **lunar tides (`±0.35 m`)**, auto-carved switchback ramps, and **3-stratum wind-swaying forests** (canopy pines/maples/yews/apple trees, understory ferns/brambles/reeds, and instanced wind-rippling grass & fallen leaf carpets).
- **7 Organic Surface Biomes + Animated Ocean:** *Whispering Pine Woods, Pumpkin Patch Hollow, Misty Saltmarsh, Moonlit Graveyard, Cinder Orchard, Obsidian Basalt Crags,* and *Haunted Shoals* — placed organically by elevation, slope, moisture, and alluvial flow rather than radial wedges.
- **Translucent Dual-Layer Fog:**
  - **Layer 1 — Reclaimable Ancient Island Miasma:** Translucent swirling twilight height-mist revealing silhouetted mountain peaks, swaying pines, and soft volumetric Shrine pillars; pushed back permanently by Hearth Beacons, Lantern Spires, Cabin Tiers 1–4, and 6 Surface Biome Shrines.
  - **Layer 2 — Nighttime Rolling Sea-Fog:** Bioluminescent spectral sea-teal mist advected by live wind vectors off the coast at dusk, carrying 8 Halloween fog-beast archetypes (*Fog Wisp, Briar Stalker, Bog Wraith, Saltbone Raider, Cinder Imp, Dread Lantern, Hollow Shambler,* and *Brine Leviathan Herald*).
- **Stacked Subterranean `CavernGrid` (`[V]` Cutaway Dive):**
  - **3–5 Sculpted Hillside Cave Mouths** connect seamlessly to a shared-coordinate underground cavern network with zero loading screens and an animated 3D cutaway camera dive (paired with muffled storm audio and procedural cavern reverb).
  - **5 Distinct Cavern Zones:** *Witchstone Crystal Grotto* (renewable Witchstone & Cut Stone), *Bioluminescent Mycelium Hollow* (underground Glowcap farming immune to Frost & Sea-Fog), *Subterranean Thermal Spring* (steaming `+20` warmth storm shelter), *Vaulted Dusk Bat Roost* (dusk bat streams & Pipistrelle boost), and the optional **Deepheart Crystal Sanctum** subterranean shrine (permanent cavern wards + daily Witchstone & Storm-Shield blessing).
  - Portal-aware pathfinding lets Stone Masons, Apothecaries, and sheltering villagers walk seamlessly between Surface and Cavern layers.

### 3. Dynamic 6-State Physical Weather & Autonomous Island Ecology
- **Continuous 6-State Weather Simulation (`WeatherSystem`) + 24h Barometer Forecast:** Driven deterministically by atmospheric pressure, humidity, temperature (with altitude lapse rate), orographic wind, and lunar tide:
  1. **Golden Autumn** (*Crisp Golden Autumn*) — Warm directional sun, gentle leaf drift, peak villager cheer (`+5` morale).
  2. **Leaf Gale** (*Gusty Leaf Gales*) — Strong canopy bend, swirling maple leaf ribbons, **2× Weathervane Windmill Embers**, downwind Sea-Fog acceleration.
  3. **Coastal Mist** (*Rolling Coastal Mist*) — Low-altitude valley mist, coastal dew hydration, early dusk Sea-Fog roll-in.
  4. **Autumn Drizzle** (*Gentle Autumn Drizzle*) — Slanted GPU rain streaks, puddle reflections, **automatically waters all outdoor crops**, sprouts post-rain wildflowers & mushrooms.
  5. **Thunderstorm** (*Autumn Thunderstorm*) — Heavy rain sheets, **3D lightning bolts + distance-delayed stereo thunder**, villagers don **hooded storm cloaks** and shelter indoors or in nearby Caves.
  6. **Moonlit Frost** (*Moonlit Frost*) — Crystal-clear twilight frost rime on highland peaks & shingled roofs, **2× Frostleaf Mint** yields, cozy hearth contrast.
- **6 Autonomous Island Wildlife Guilds (`WildlifeSystem` & GPU Ambience):** Active from Tick 0 independently of player actions:
  1. **Autumn Deer** — Woodland herds grazing meadows, drinking at streams at dawn/dusk, sheltering under pines in storms.
  2. **Crows & Owls** (*Autumn Crows* & *Twilight Owls*) — Crows wheel on live wind currents & perch on roofs by day; Owls glide over mist banks with stereo hoots at dusk.
  3. **Fireflies** (*Fireflies & Lantern Moths*) — Rhythmic glowing amber-mint dusk clouds around ponds, shrines, and lit lanterns.
  4. **Shore Crabs** (*Tidal Shore Crabs*) — Emerge across wet sand flats at low tide and duck into burrows as waves rise.
  5. **Stream Fish** (*Leaping Stream Fish*) — Silver-amber brook trout arcing over ponds and streams with ripple rings (surging during Drizzle).
  6. **Dusk Cavern Bats** — Roost in subterranean vaults by day and stream out of surface Cave Mouths at dusk as living landmarks.

### 4. Expanded Township Life-Sim, Companions & Lossless Saves
- **28 Buildable Structures:** All 24 Rev 3.0 Civic, Home, Workplace, Defense/Fog & Decor buildings (including Cabin Hearth T1–T4 and Grand Harbor Lighthouse) **+ 4 Rev 4.0 structures:** *Timber Footbridge* (stream crossings), *Weathervane Windmill* (live wind-powered Ember & farm boost), *Cavern Crystal Lantern* (underground illumination & mining boost), and *Glowcap Fungal Bed* (weather-proof subterranean mushroom terrace).
- **8 Crops & 8 Recipes:**
  - *Crops:* **Cinder Pumpkin, Wisp Berry, Bone Turnip, Moonbloom, Cinder Apple** *(perennial)*, **Salt Lavender**, plus **Glowcap Shroom** *(subterranean, self-hydrated)* and **Frostleaf Mint** *(highland `>= 4.5 m`, 2× in Frost/Drizzle)*.
  - *Recipes:* **Pumpkin Spice Cider, Ghostberry Jam, Warding Incense, Bog-Peat Hearth Oil, Ward Crystal, All Hallows' Feast**, plus **Spiced Frostward Tea** *(2-day chill/storm ward)* and **Cavern Crystal Lens** *(permanent `+2` storm/mist beacon range)*.
- **9 Shrines & Landmarks:** 6 Surface Biome Shrines + **Old Ferry Pier** + **Sunken Lighthouse Cape** (Grand Harbor Lighthouse climax → *Peaceful Eternal Autumn* or voluntary *Coastal Fog Raids*) + optional subterranean **Deepheart Crystal Sanctum**.
- **12 Curated Villagers & 8 Jobs:** *Woodcutter, Pumpkin Farmer, Stone Mason, Tinker & Carpenter, Apothecary, Lanternsmith, Night Watch Constable,* and *Baker & Innkeeper* — with 6-block circadian schedules, 5-Heart bonds, villager friendships, Lantern Nights, storm cloaks, cave commuting, and zero-death / Tinkers auto-repair coziness.
- **6 Adoptable Magical Companions (1★–5★ Affection):** Start with **Bramble the Black Cat**, and befriend **Poe the Velvet Raven**, **Pip the Moss-Backed Toad**, **Wisp the Spectral Hound Pup**, **Ember the Autumn Pumpkin Fox**, and **Pipistrelle the Velvet Moon Bat** — each with weather, terrain, and cavern synergies.
- **Multi-OLED Responsive Support, Offline PWA & Lossless `v1 → v2 → v3 → v4` Saves:**
  - Adaptive across 6 profiles (*Desktop, 32:9 Super-Ultrawide, 4K OLED TV 160% + Gamepad, Touch Laptop, Mobile Portrait, Mobile Compact Landscape*) with offline service worker (`public/sw.js`) and web manifest (`public/manifest.webmanifest`).
  - Automatically migrates legacy **v1, v2, and v3** saves cleanly into **Rev 4.0** (`HH4.` / `HH4U.` compressed seed+delta codes, importing `HH1`/`HH2`/`HH3`/`HH4`) with **automatic flat terracing** beneath migrated structures and crops.

---

## 10-Layer Modular Architecture

Hollow Hearth Rev 4.0 enforces strict one-way layering (`core ← content ← world ← sim ← persistence | platform ← (render, audio, ui) ← app`) with **zero DOM, WebGL, Three.js, Preact, or `Math.random()` inside the deterministic headless kernel** (`core`, `content`, `world`, `sim`, `persistence`):

```text
src/
├── core/          # Deterministic sfc32 PRNG substreams, 60 Hz fixed clock, layer-aware deduplicated SpatialHashGrid, typed EventBus, GameCommands, schema validator
├── content/       # Frozen, schema-validated v4 registries (biomes, caverns, resources, crops, recipes, buildings, jobs, villagers, pets, wildlife, weathers, enemies, shrines, progression)
├── world/         # Multi-pass geomorphology & erosion, hydrology (streams/ponds/waterfalls), stacked CavernGrid generator, organic biomes, split miasma/sea-fog fields, zero-alloc Dijkstra flow-field, portal-aware A*
├── sim/           # Headless deterministic 60 Hz SimulationEngine & 16 systems (time, fog, weather, wildlife, cavern, farming, building, economy, villager, schedule, relationship, pet, combat, wave, onboarding, progression)
├── persistence/   # Versioned SavePayloadV4 schemas, compressed HH4. seed+delta codec, lossless v1→v2→v3→v4 migrations with auto-terracing, serialized SaveManager
├── platform/      # Web/IndexedDB adapter, ResizeObserver-cached unified 3D InputManager (mouse/touch/trackpad/keyboard/gamepad), 6-tier Multi-OLED ViewportManager
├── render/        # Three.js WebGL2 diorama renderer, pmndrs/postprocessing EffectPass, DioramaCamera3D + analytical heightfield picker, 128² GPU field/lightmap DataTextures, terrain/cavern/water/fog/sky shaders, procedural 3D building/character/flora kits, GPU weather VFX, 5-mode minimap
├── audio/         # Modular procedural Web Audio synth (musicSequencer, sfxSynth, ambientBeds, cavernReverb) with stereo spatial weather, stream proximity & cave occlusion
├── ui/            # Preact 11 + @preact/signals HUD (TopBar, WeatherDial, DockBar, SideDrawer, Town/Pets/Cabin/Inspector/FieldGuide/Settings panels, TitleOverlay, NewIslandStudio, focusNav), bespoke SVG icons/portraits, layered CSS
└── app/           # Bootstrap, 60 Hz accumulator GameController, PWA registration & entry point
```

**Runtime stack (`dependencies`):** `three@0.187.0`, `postprocessing@^6.39.6`, `preact@^11.3.0`, `@preact/signals@^2.12.0`, `lucide-preact@^1.96.0`.

---

## Controls (Revision 4.0)

| Action | Mouse & Keyboard | Touch / Trackpad | Gamepad (4K TV / Deck) |
| --- | --- | --- | --- |
| **Interact / Gather / Till / Plant / Spark** | Left Click (drag to paint-tend plots) | Tap (hold-drag to paint-tend) | **A / Cross** (`Enter`) |
| **Pan Camera** | `WASD` / Arrow Keys / Middle-Drag / `Space`+Left-Drag / `Shift`+Right-Drag | 1-Finger Drag (inertial fling) / 2-Finger Trackpad Pan | **Left Stick** |
| **3D Orbital Yaw (Rotate Camera)** | `Q` / `E`, `[` / `]`, `Shift+A` / `Shift+D`, `Shift+Left` / `Shift+Right`, Right-Drag (`> 8px`) | 2-Finger Twist | **Right Stick X** or **LB / RB** |
| **Reset Orbit** | `Backspace` / `\` | Compass Reset | **L3** *(with Camera Home)* |
| **Zoom Camera** | Mouse Wheel / `+` & `-` | 2-Finger Pinch / Trackpad `Ctrl`+Wheel | **Right Stick Y** or **LT / RT** |
| **Camera Home (+ Reset Orbit)** | `R` / `Home` / `0` | Tap Cabin / Minimap | **L3** |
| **Surface ↔ Cavern Cutaway Dive** | `V` *(or click any Cave Mouth)* | Top Bar Layer Toggle / Tap Cave Mouth | **LB + RB** *(simultaneous chord)* |
| **Build Dock / Place / Cancel** | `B` (Right-Click tap / `Esc` to cancel) | Dock Tap | **X / Square** (**B / Circle** cancels) |
| **Town / Pets / Cabin Drawers** | `T` (Town), `P` (Pets), `C` (Cabin) | Top-Right Rail Buttons | **Y / Triangle** (Town) / **D-Pad** |
| **UI Focus Navigation** | `Tab` / Click | Tap | **D-Pad** + **A** to confirm |
| **Field Guide / Settings / Minimap** | `G` / `H` / `?` (Guide), `O` / `,` (Settings), `M` (Minimap) | HUD Buttons | **Select** (Minimap) |
| **Pause / Cycle Speed (`1×/2×/3×`)** | `Space` (tap) / `Pause`, `F` (Speed) | Top Bar Controls | **Start / Menu** (Pause) |
| **Ring Dusk Bell (Start Night Early)** | `N` | Dusk Bell Button | **R3** |

---

## Development & Verification

```bash
# Install dependencies
npm install

# Run dev server with HMR
npm run dev

# Strict TypeScript check
npm run typecheck

# Run full Vitest suite (architecture, core/spatial hash, v4 worldgen & caverns, weather/ecology/sim, v1→v4 persistence & terracing, platform/input, render/audio, Preact UI, E2E & balance soak)
npm test

# Production build (runs tsc --noEmit + Vite bundle) & local preview
npm run build
npm run preview
```

---

## Design & Audit Documentation

- **Master Blueprint:** [Rev 4.0 Redesign Blueprint](docs/design/rev4-redesign-blueprint.md)
- **Live Release QA:** [Rev 4.0 Gate 2 Live Chrome QA Report](docs/audit/rev4-live-qa-report.md)
- **Pre-Rebuild Audits & Research:**
  - [Rev 3.0 Code & Operational Health Audit](docs/audit/code-health-audit.md)
  - [Rev 4.0 Technology & Engine Research](docs/audit/tech-engine-research.md)
  - [Rev 3.0 Live Visual & UX Audit](docs/audit/visual-ux-audit.md)
