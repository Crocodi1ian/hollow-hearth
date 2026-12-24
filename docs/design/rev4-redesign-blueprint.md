# Hollow Hearth Rev 4.0 — Lead World, Visual, UI & Systems Redesign Blueprint

**Date:** 2026-12-25  
**Author:** Lead World, Visual & Systems Designer (`world-designer`)  
**Status:** Authoritative Rev 4.0 Design & Parallel Engineering Blueprint  
**Workspace:** `C:\Games\Crocodilian\hollow-hearth`  
**Supersedes:** Rev 3.0 (`docs/superpowers/specs/2026-12-25-hollow-hearth-rev3-master-spec.md`)  
**Synthesized Evidence & Aligned Contracts:**
- **Code & Operational Health Audit:** `docs/audit/code-health-audit.md` (`@code-auditor` — Scorecard 68.8/100; P0/P1 sim, render, UI & worldgen constraints)
- **Technology & Engine Research:** `docs/audit/tech-engine-research.md` (`@tech-researcher` — `three@0.187.0` WebGL2 + `postprocessing@^6.39.6` + `preact@^11.3.0` + `@preact/signals@^2.12.0` + `lucide-preact@^1.96.0`)
- **Live Visual & UX Audit:** `docs/audit/visual-ux-audit.md` (`@visual-auditor` — Chrome desktop/mobile screenshots, overlap measurements, contrast/UX defects)

---

## 0. Vision, North Star & Non-Negotiable Invariants

### 0.1 The Rev 4.0 Creative Vision
Hollow Hearth Rev 3.0 built an extraordinary cozy-spooky township simulation core, yet presented it as a flat Canvas 2D disc floating in an opaque purple void behind an overcrowded dashboard UI. **Rev 4.0 elevates Hollow Hearth into a living, sculpted 3D storybook diorama island** — a miniature tactile autumn world that breathes, weathers, and teems with life **before and without the player**.

When a player arrives in Rev 4.0:
- Even on the **Title Screen**, the camera glides smoothly over a real-time 3D procedural Halloween island: tall pines swaying in autumn gusts, crimson maples shedding embers of leaves across rolling hills, a rushing mountain stream cascading down a basalt waterfall into a tidal cove, wild deer grazing beside glowing cave mouths, and swirling translucent purple miasma parting around a warm, smoke-curling Crooked Cabin.
- Stepping into gameplay keeps **100% of Rev 3.0's beloved cozy-spooky soul** (0-energy paint-tend farming, 8 town jobs, 12 curated villagers with circadian schedules & 5-heart bonds, 6 magical companions starting with Bramble, dual-layer Miasma + Night Sea-Fog, 6 Biome Shrines, Grand Harbor Lighthouse finale, zero-death/BatteredRuin safety) while unlocking **vertical topography, explorable subterranean caverns, physically coupled 6-state weather, autonomous island wildlife, real directional sun/moon shadows, 200+ glowing lanterns, and a refined, uncluttered Preact + Signals storybook HUD**.

### 0.2 Hard Engineering & Product Invariants (CI-Enforced)
1. **Strict Headless Deterministic Kernel:** `src/core/`, `src/content/`, `src/world/`, `src/sim/`, and `src/persistence/` MUST NEVER import `three`, `postprocessing`, `preact`, `lucide-preact`, `window`, `document`, `HTMLCanvasElement`, `WebGLRenderingContext`, `localStorage`, `indexedDB`, `navigator`, or `Math.random()`.
2. **Unidirectional 10-Layer DAG:**
   `core` ← `content` ← `world` ← `sim` ← `persistence` | `platform` ← (`render`, `audio`, `ui`) ← `app`.
3. **60 Hz Fixed-Timestep Determinism (`FIXED_DT = 1/60s`):** Domain-isolated `sfc32` PRNG substreams ensure identical `(seed, config, commands)` produce bitwise-identical `computeStateChecksum()` across headless Node/Vitest and browser runs, at **`<= 0.50 ms/tick` steady-state** (and `<= 1.8 ms` worst-case rebuild ticks at `128×128`).
4. **Command-In / Event-Out Mutation Discipline:** Presentation layers (`render/`, `ui/`, `audio/`) NEVER mutate `SimState`. Every interaction enters via `SimulationEngine.dispatch(cmd: GameCommand)` and reacts via typed `SimEvent`s + fine-grained `UiSignalStore`.
5. **Mandatory Rev 3.0 Defect Elimination:** Rev 4.0 permanently fixes all P0/P1 audit bugs: `SpatialHashGrid.queryRadius()` hash-collision duplicate IDs (add `seenEpoch` dedup + `layerId` + building/obstacle/wildlife indexing), `FlowField.sample()` zero-allocation scratch out-vector, 4 Hz-throttled Brine Herald fog trails (split `miasmaVersion` vs `seaFogVersion`), single authoritative `onDayStart()`, unified `WeatherSystem` (eliminating `sea_squall` day%6 vs day%7 drift), unified Shrine discovery radius, zero `replaceChildren()` UI teardowns, zero `getBoundingClientRect()` reflows on `pointermove`, and zero hover-induced full HUD syncs.
6. **Zero-Death / Zero-Softlock Cozy Contract:** Villagers never die (they shelter indoors or inside Caves during storms/night and retreat `spooked` if startled); destroyed structures become `BatteredRuin` (auto-repaired by Tinkers at Dawn/Dusk); finite wall-breach flow costs ensure walls never soft-lock enemy paths; auto-carved switchback ramps ensure every Shrine, Cave Mouth, and Cove is always reachable.
7. **Lossless Save Continuity (`v1 → v2 → v3 → v4`):** Frozen self-contained v3 migration adapter maps Rev 3.0 saves (`HH3.` / IndexedDB v3) cleanly onto `generatorVersion: 4` islands with automatic flat terracing beneath migrated structures and crops.
8. **Hard Multi-OLED & Performance Budgets:** Locked `60 FPS` across Desktop, `32:9` Ultrawide, `4K OLED TV` (`160%` + Gamepad), Touch Laptop, Mobile Portrait, and Mobile Compact Landscape; `<= 85` draw calls desktop / `<= 55` mobile; `<= 48 MB` scene VRAM; `~260–275 KB` gzipped total JS+CSS; `<= 12%` desktop / `<= 24%` mobile portrait HUD footprint; `>= 44×44 px` minimum touch targets.

---

## 1. Rev 3.0 Preservation & Rev 4.0 Elevation Ledger

Everything players love in Rev 3.0 is preserved intact and upgraded to interact natively with **Topography, Hydrology, Caverns, Dynamic Weather, and Wildlife**:

| Beloved Rev 3.0 Pillar | Preserved Core Contract | Rev 4.0 Living-Island Elevation |
| :--- | :--- | :--- |
| **Open Halloween Island & 7 Biomes** | Seeded `64 / 80 (default) / 96` + new **`128×128`** Sovereign Archipelago; all 7 surface biomes + Abyssal Sea | Replaces flat 6×60° pie slices with true elevation/slope/moisture/temperature geography: rolling hills, Obsidian Mountains (`7–16m`), sea cliffs, freshwater streams/ponds/waterfalls, tidal coves, and **4 Subterranean Cavern Zones**. |
| **Dual-Layer Fog** | Layer A permanent **Ancient Island Miasma** (daisy-chained beacons, monotonic erosion) + Layer B **Night Rolling Sea-Fog** | Miasma becomes **translucent swirling height-mist** revealing silhouetted peaks, swaying trees, and pulsing shrine pillars (no opaque purple void). Sea-Fog becomes distinct **rolling coastal teal mist** advected by real `WeatherSystem` wind vectors & channeled around valleys. |
| **Villagers, 8 Jobs & Schedules** | 12 curated signature villagers + procedural pool (pop cap 18), 8 jobs, 6-block circadian schedule, 5-Heart bonds, Cozy Favors, Lantern Nights | Villagers don **hooded autumn rain/storm cloaks** in Drizzle/Thunderstorm, seek shelter indoors or inside **nearby Caves** during storms, commute seamlessly through Cave Mouths (Stone Masons mine underground Witchstone; Apothecaries forage Glowcap Mushrooms; Lanternsmiths fuel Crystal Lanterns), and show real 3D animations + illustrated portraits. |
| **24 Buildable Structures** | All 24 Civic, Home, Workplace, Defense/Fog & Decor buildings + Cabin Tiers 1–4 | Expands cleanly to **28 Structures** (+4 Rev 4.0 structures: *Timber Footbridge*, *Cavern Crystal Lantern*, *Glowcap Fungal Bed*, *Weathervane Windmill*), with distinct 3D architectural props (spinning saw-wheel, smoking bakery chimney, glowing glasshouse, turning wind vane). |
| **6 Crops & 6 Recipes** | *Cinder Pumpkin, Wisp Berry, Bone Turnip, Moonbloom, Cinder Apple* (perennial), *Salt Lavender*; all 6 Cabin/Apothecary/Lantern/Bakery recipes | **Rain auto-waters all outdoor crops**; stream adjacency grants passive moisture; adds **2 subterranean/weather crops** (*Glowcap Spore*, *Frostleaf Mint*) and **2 cozy recipes** (*Spiced Frostward Tea*, *Crystal Hearth Lens*). |
| **6 Magical Companions** | Start with **Bramble the Black Cat** + *Poe, Pip, Wisp, Ember, Pipistrelle* (1★–5★ affection, Pet Nook auto-care) | Rich weather/topography/cave synergy: **Bramble** curls by the hearth in storms & purrs near cave tremors; **Poe** glides on wind gusts scouting mountain shrines & cave mouths; **Pip** leaps joyfully in rain/streams (+yield); **Wisp** howls directional fog/storm alerts; **Ember** radiates Frost/Thunderstorm warmth; **Pipistrelle** scouts subterranean Witchstone veins & boosts Cavern Lanterns! |
| **6 Shrines + Ferry + Lighthouse** | 6 surface Biome Shrines + Old Ferry Pier + Sunken Lighthouse Cape climax; Peaceful Eternal Autumn & voluntary Coastal Raids | Preserves the exact 6-Shrine / 80%-Reclaimed Lighthouse victory path, PLUS adds 1 optional subterranean landmark (**Deepheart Crystal Sanctum**) granting a daily Cavern Crystal & Storm-Ward blessing. |
| **Multi-OLED & Lossless Saves** | 6 layout tiers, 32:9 safe rail, 4K TV 160% + Gamepad, touch hysteresis, `v1→v2→v3` lossless migration | Adds `v3→v4` frozen migrator (`HH4.`), live 3D camera orbit/tilt & `V` cave-layer toggle across mouse/touch/gamepad, and fixes all mobile/desktop HUD overlaps & touch-target violations. |

---

## 2. The Living Island: Topography, Hydrology & Explorable Caverns

### 2.1 Continuous 3D Topographical Landforms (`generatorVersion: 4`)
Instead of Rev 3.0's flat `elevation` array (0 reads in render) and forced 60° radial wedges, Rev 4.0 generates a true miniature topographical island (`elevation` measured in continuous world meters `-3.5m .. +16.0m`, `1 tile = 1.0m` horizontal):

```mermaid
flowchart LR
  P1["Pass 1: Continental Mask<br/>Warped FBM + Ridged Peaks<br/>(-3.5m .. +16m)"]
  P2["Pass 2: Geomorphology<br/>6× Thermal + 10k–16k Droplet<br/>Hydraulic Erosion"]
  P3["Pass 3: Hydrology<br/>2–4 Springs -> Streams<br/>Ponds & Waterfalls (Δh>=1.2m)"]
  P4["Pass 4: Plateau & Access<br/>Cabin Terrace + Slope BFS<br/>Switchback Ramps (<=0.42)"]
  P5["Pass 5: Subterranean Caverns<br/>3–5 Cliff Cave Mouths -> MST+2<br/>Loops -> 3× CA Vaults"]
  P6["Pass 6: Living Biomes & Flora<br/>Whittaker+Slope+Riparian<br/>Layered Forests & Shrines"]
  P1 --> P2 --> P3 --> P4 --> P5 --> P6
```

#### Landform Elevation Bands & Navigation Rules
| Landform Band | Elevation (`m`) | Slope (`|∇h|`) | Visual & Ecological Signature | Navigation & Buildability |
| :--- | :---: | :---: | :--- | :--- |
| **Abyssal & Shallow Ocean** | `-3.5 .. 0.0` | Any | Deep indigo ocean shelving to turquoise shallows; animated lunar tide (`±0.35m`), foaming surf | Impassable (`255`). Outer 5-tile deep moat guaranteed. |
| **Tidal Cove & Beach** | `0.0 .. 1.0` | `<= 0.35` | Wet tidal sand band (exposed at low tide for Shore Crabs), driftwood piles, Old Ferry Pier coves | Walkable (`moveCost = 3`). Buildable above `+0.35m`. |
| **Lowland Marsh & Alluvial Meadow** | `0.5 .. 2.8` | `<= 0.30` | Misty Saltmarsh peat pools & reed beds; fertile alluvial Pumpkin Patch Hollow loam deposited by erosion | Walkable (`2` loam / `4` bog). Prime farming (`1.25×` loam). |
| **Rolling Forest Hills & Ridges** | `2.5 .. 7.0` | `0.15 .. 0.55` | Whispering Pine Woods glades, Cinder Orchard bluffs, Moonlit Graveyard knolls, swaying multi-tier canopies | Walkable (`moveCost = 2 + floor(slope * 3)`). Flat terraces (`slope <= 0.35`) buildable. |
| **Obsidian Mountains & Sea Cliffs** | `7.0 .. 16.0` | `> 0.55` (cliff) | Jagged stratified basalt ridges, exposed Witchstone seams, windward coastal sea cliffs, highland frost caps | Cliff steps (`slope > 0.58`) impassable (`255`) except on **carved switchback trails** (`slope <= 0.42`) & cliff **Cave Mouths**. |
| **Freshwater Streams & Ponds** | Carved `-0.3 .. -0.8` below banks | Channel | 2–4 mountain springs carving meandering streams into meadow ponds, cascading over **Waterfalls** (`Δh >= 1.2m`) | Shallow fords (`waterDepth < 0.25m`) slow-walkable (`5`); deeper streams require **Timber Footbridges** (`1`). Grants passive moisture halo (`r = 3`). |

#### Organic Non-Pie Biome Placement
- **Whispering Pine Woods:** Anchors the sheltered central Cabin Plateau (`r = 7`, smoothly terraced at `~2.2m` near a freshwater stream) and extends along cool mid-elevation ridges (`2.0m–6.5m`).
- **Pumpkin Patch Hollow:** Forms organically in **alluvial valley basins** where hydraulic erosion deposits sediment (`flowAccum` high, low slope, moderate elevation `1.0m–3.5m`).
- **Misty Saltmarsh:** Forms in wet coastal lowlands (`elevation 0.4m–1.8m`, high moisture/stream deltas).
- **Cinder Orchard:** Forms on warm, sun-facing dry upland hillsides (`elevation 2.8m–6.8m`, low moisture).
- **Moonlit Graveyard:** Forms on atmospheric elevated knolls & mist-trapped saddles (`spookiness >= 0.55`, moderate elevation).
- **Obsidian Basalt Crags:** Forms naturally across the **Ridged Multifractal Mountain Spine** (`elevation >= 6.5m`), never painted onto flat low plains!
- **Haunted Shoals:** Forms along leeward sandy beaches, coves, Ferry Pier bay, and Sunken Lighthouse Cape (while windward highland coasts rise straight into dramatic **Obsidian Sea Cliffs**!).
- Minimum biome area quotas (verified across 500 seeds) ensure every island still contains all 7 surface biomes + all 8 surface landmarks, while eliminating the artificial Rev 3.0 6-wedge pie symmetry.

#### Dense Multi-Layered Forests (Not Lonely Board-Game Pawns)
Every wooded biome renders three organic ecological strata (GPU-instanced with wind-sway vertex shaders):
1. **Canopy Layer:** Tall Whispering Pines (3–4 scale variants, slightly leaning with prevailing wind), broad Crimson/Gold Autumn Maples, gnarled Graveyard Yews, and Cinder Apple trees — clustered organically in groves with open sun-dappled glades (not uniform spacing).
2. **Understory Layer:** Swaying fern fronds, mossy fallen timber logs, wildflower clusters, marsh lantern-reeds, and berry brambles.
3. **Ground Cover Layer:** `12,000` (desktop) / `4,000` (mobile) instanced wind-rippling grass blades, fallen maple leaf carpets, river pebbles, and scree talus aprons at cliff bases.

---

### 2.2 Explorable Caves & Subterranean Caverns (`CavernGrid`)

Caves are a signature gameplay, visual, and atmospheric pillar of Rev 4.0 — transforming Hollow Hearth from a single surface plane into a **two-layer living island** (`layerId: 0` Surface, `layerId: 1` Subterranean Cavern).

#### Architecture: Stacked Cutaway 3D Cavern Diorama
- **Spatial Alignment:** `CavernGrid` shares the exact `(width × height)` tile coordinates and `16×16` chunk structure of `SurfaceGrid` underneath island highlands (`elevation >= 2.2m`), allowing instant coordinate projection between a surface cliff mouth and its subterranean tunnel without loading screens.
- **Discovery & Entry (Zero Friction):**
  - **3–5 Sculpted Surface Cave Mouths** are carved into hillsides and Obsidian Mountain faces (`elevation >= 3.0m`, `slope >= 0.45`, guaranteed walkable switchback ramp to base).
  - Visually unmistakable on the surface: recessed timber-and-basalt rock archways emitting soft **teal-violet crystal bounce light**, drifting cool cave mist, and **streams of Dusk Cavern Bats** pouring out at twilight (`17:30–19:30`) as a natural diegetic breadcrumb!
  - **3 Seamless Ways to Switch Surface ↔ Cavern:**
    1. Click/tap any discovered Surface Cave Mouth (or the diegetic `[Enter Cavern]` 3D callout).
    2. Press **`V`** (Keyboard) / **`L1+R1` or `Down-Hold`** (Gamepad) / click the **Elevation Layer Toggle** (`Surface / Cavern`) in the top HUD pod.
    3. Click any subterranean pin on the Minimap (`Caverns` overlay mode).
  - **0.55s Cutaway Camera Dive:** Smoothly dips camera elevation toward `cavernFloorY`, fades the surface terrain lid out cleanly, shifts ambient light & exponential fog to deep resonant indigo-slate (`#070a14`), illuminates vaulted stalactite ceilings and glowing crystal veins, and activates the Web Audio **Cavern Acoustic Bus** (muffling surface storms to `180 Hz` overhead rumble + echoing water drips + procedural impulse reverb!).

#### Subterranean Generation & 5 Distinct Cavern Zones
Each island generates `6–10` vaulted chambers connected by **Prim's MST + 2 loop tunnels** (so players and miners explore satisfying loops rather than frustrating dead-ends) smoothed by 3 passes of 4-5 Cellular Automata:

| Cavern Zone (`CavernBiomeId`) | Visual Identity & Lighting | Resources, Features & Gameplay Role |
| :--- | :--- | :--- |
| **`crystal_grotto`** | Jagged basalt arches studded with glowing **purple-teal Witchstone crystal clusters** (`#b85cff` + `#54e5d1`) | Primary renewable subterranean **Witchstone Vein** & **Cut Stone** source. Stone Masons commute down through cave mouths to mine veins automatically! |
| **`mycelium_hollow`** | Carpeted in mossy loam & giant **bioluminescent turquoise-amber Glowcap Mushrooms** | Harvestable **Glowcap Spores** & buildable space for **Glowcap Fungal Beds** (year-round underground farming immune to Frost & Sea-Fog!). |
| **`thermal_spring`** | Steaming turquoise underground pools with mineral rim terraces and warm rising vapor | Radiates natural **passive warmth (`+20` Warmth)** & morale recovery. Ideal shelter hub during severe Thunderstorms or Moonlit Frost! |
| **`bat_roost`** | High vaulted stalactite domes (`ceilingY +5.5m`) with roosting silhouettes | Home to autonomous **Cavern Bats** that stream out at dusk. **Pipistrelle the Moon Bat** gains double scouting range here and reveals hidden veins. |
| **`deepheart_sanctum`** | Ancient carved basalt ring illuminated by a dormant prism monolith (1 per island, deep beneath Obsidian Mountains) | Optional **Subterranean Cavern Shrine**: cleansing it (`15 Stone, 40 Embers, 2 Witchstone`) lights a permanent cavern ward across the tunnel network, grants a daily **Crystal Blessing (+2 Witchstone + Storm Shield)**, and unlocks the **Crystal Hearth Lens** recipe. |

#### Subterranean Rules & Integration with Existing Gameplay
- **No Unwanted Combat Creep:** Nighttime coastal Sea-Fog **cannot enter caves** — making subterranean caverns a cozy, mysterious exploration, resource, fungal-farming, and **emergency Thunderstorm shelter** sanctuary rather than a second stressful tower-defense front!
- **Underground Fog of Discovery (`cavernLight`):** Deep chambers begin dim and atmospheric (lit faintly by crystal veins and glowing mushrooms); placing **Cavern Crystal Lanterns** (`6 Stone, 8 Embers, 1 Witchstone`) illuminates tunnels brightly in warm-teal glow, raises underground Coziness, and speeds up commuting Stone Masons & Apothecaries.
- **Seamless Portal-Graph Pathfinding:** `TimeSlicedAStar` treats each Cave Mouth as a zero-friction bidirectional portal edge `(surfaceTx, surfaceTy, layer=0) <-> (cavernTx, cavernTy, layer=1)`. Villagers seamlessly walk from surface cottages → cave mouth → mine Witchstone or tend Glowcap Beds → return home before Dusk!

---

## 3. Dynamic Weather & Environmental Simulation (`WeatherSystem`)

Weather transforms Hollow Hearth from a static lighting timer into a physically coherent, responsive autumn island. Driven deterministically at **2 Hz** from `rngWeather` + circadian solar heating + lunar cycle (replacing Rev 3.0's ad-hoc cosine wind and fixing the split-brain `sea_squall` bug).

### 3.1 Continuous Atmospheric State Model
```text
pressureHpa (985..1030)  ──┐
humidity    (0.0..1.0)   ──┼──▶ 6-State Hysteresis Weather Machine (15–30s smooth crossfade)
temperatureC (-2..+22°C) ──┤    + Local Altitude Lapse Rate (-0.55°C per meter elevation)
windAngle / windSpeed    ──┼──▶ Coarse Orographic Wind Field (deflected around Obsidian peaks)
cloudCover  (0.0..1.0)   ──┤    + Tide Elevation (±0.35m sinusoidal lunar cycle)
rainIntensity / frost    ──┘    + Deterministic Lightning Bolt Scheduler (flash + delayed thunder)
```

### 3.2 Six Seamless Weather States & Full Physical Coupling Matrix

| Weather State (`WeatherId`) | Pressure / Hum / Wind / Temp | Shaders, Lighting & VFX | Flora, Water & Fog Coupling | Crops, Villagers, Pets & Wildlife | Spatial Web Audio |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1. `golden_autumn`** *(Crisp Golden Autumn)* | `1018–1028 hPa` · Hum `<0.45` · Wind `0.15–0.35` · `11–18°C` | Crisp warm directional sun (`#ffd9a0`), sharp long shadows, sparkling cobalt-amber sea, drifting golden maple leaves | Gentle rhythmic tree/grass wind sway; calm lapping shore ripples; Sea-Fog recedes swiftly at dawn | Peak villager cheer (`+5` morale); deer herds graze open meadows; crows soar; butterflies/fireflies abundant | Warm kalimba Day melody, gentle breeze rustle, lapping surf & babbling streams |
| **2. `leaf_gale`** *(Gusty Leaf Gales)* | `1002–1012 hPa` · Hum `0.40–0.60` · Wind `0.70–1.00` · `8–14°C` | Dramatic wind-swept amber light, fast-scudding cloud shadows, dense swirling autumn leaf ribbons | Strong GPU foliage bend & flutter; choppy whitecap ocean waves; **accelerates Night Sea-Fog downwind** | Weathervane Windmills generate **+2× Embers/power**; Poe the Raven rides tailwinds (+3 scout range); deer tuck behind ridges; loose chimney smoke trails horizontally | Twin bandpass wind howl (`220 Hz` timber + `680 Hz` pine whip), rattling shutter/banner chimes |
| **3. `coastal_mist`** *(Rolling Coastal Mist)* | `1010–1018 hPa` · Hum `0.78–0.95` · Wind `0.05–0.25` · `6–11°C` | Dense low-altitude **height-fog** pooling in valleys, marshes, and stream beds; dreamy soft HDR lantern halos | Soft damp ground sheen; Sea-Fog rolls off beaches earlier at Dusk (absorbs Rev 3's `sea_squall` mechanic cleanly!) | Dew lightly hydrates Marsh & Shoals crops (`+35%` wetness); owls hoot early; Pip the Toad roams happily; rewards Lantern Spires | Muffled distant surf, eerie low foghorn breath, gentle echoing bird calls |
| **4. `autumn_drizzle`** *(Gentle Autumn Drizzle)* | `998–1008 hPa` · Hum `0.75–0.92` · Wind `0.25–0.50` · `7–12°C` | Cool slate-amber overcast light, **soft angled GPU rain streaks**, concentric water ripple rings on streams/ponds, darkened wet earth & roof specular sheen (`wetness → 1.0`) | Wet puddles reflect warm amber lantern light; spawns **post-rain wildflower & mushroom blooms** in damp glades | **Automatically waters ALL outdoor crops!** Villagers put on cozy hooded cloaks & continue work cheerfully; Pip the Toad gets `+25%` marsh bonus; leaping stream fish surge | Silky high-pass rain sheen (`1.8 kHz`), soft shingle/foliage patter (`700 Hz`), cozy hearth crackle boost |
| **5. `thunderstorm`** *(Dramatic Autumn Thunderstorm)* | `985–997 hPa` · Hum `0.90–1.00` · Wind `0.75–1.00` · `6–11°C` | Deep stormy slate-indigo sky, heavy slanted rain sheets, reflective wind-rippled puddles, **jagged 3D lightning bolts + 0.12s directional sky flash** illuminating mist silhouettes | Heavy wind thrashing + turbulent surf; lightning briefly reveals shrouded mountain ridges & shrines through Miasma; maximizes `wetness` | **Villagers don storm cloaks & seek shelter** inside Cottages, Bakery/Tavern, Cabin, or **nearby Cave Mouths** (unless Night Watch); Cabin Hearth loses warmth `1.25×` faster (encouraging extra stoking/cider); Bramble curls on porch; wildlife shelters under dense pines | Deep rain downpour, heavy gale gusts, **distance-delayed stereo thunder** (`dist / 343s`), muffled `180 Hz` cozy rumble if player dives into a Cave! |
| **6. `moonlit_frost`** *(Moonlit Frost)* | `1022–1030 hPa` · Hum `<0.40` · Wind `0.05–0.20` · `-2..+3°C` | Crystal-clear silver-blue twilight/night, shimmering **procedural frost rim shader** on highland peaks & shingled roofs, faint emerald-violet aurora over northern sea, visible breath/chimney plumes | Glassy calm water; sharp starfield reflections; Miasma sparkles faintly with frost motes | Unwarded highland crops (`elev > 5m`) grow `15%` slower unless warmed by a Hearth Beacon or Greenhouse; Ember the Fox's warmth aura shines extra bright; *Frostleaf Mint* & *Spiced Frostward Tea* thrive | Crystalline high-shimmer night celesta overtone, crisp silent air, crackling hearth pop |

#### Weather Forecast & Moon Modifier Synergy
- **Cozy Fairness Guarantee:** Day 1 always opens in **Crisp Golden Autumn** so onboarding is welcoming and sunlit. Severe **Thunderstorms** never spawn before Day 3 and never stack simultaneously with a **Blood Moon Tide** boss wave on `Cozy Breeze` or `Standard Hearth`.
- **Single Weather-Moon Contract:** Rev 3.0's `sea_squall` Moon Modifier now triggers an organic **`coastal_mist` / `leaf_gale`** surge through `WeatherSystem` (eliminating the Rev 3 `day % 6` vs `day % 7` divergence). `All Hallows' Festival` guarantees clear calm skies (`golden_autumn` / crisp starry night) for sky lanterns.
- **24-Hour Weather Forecast Barometer:** Hovering or tapping the Top-Left Weather Dial reveals the upcoming weather trend (e.g., *"Falling Barometer — Autumn Drizzle expected by Afternoon"*) so players can plan farming, cave mining, or hearth stoking proactively.

---

## 4. Autonomous Island Ecology & Ambient Life (`WildlifeSystem` & `FloraSystem`)

From **Tick 0** — even if the player sits on the Cabin porch watching the sunrise without placing a single building — the island is alive with six autonomous creature guilds (`80–120` active entities, `10 Hz` staggered AI + `60 Hz` render interpolation, zero-GC flat buffers):

| Creature Guild | Population Budget | Native Habitat | Autonomous Daily & Weather Cycle | Player & World Interaction |
| :--- | :---: | :--- | :--- | :--- |
| **1. Autumn Deer Herds** | `2–3` herds (`9–14` deer) | Pine glades, Orchard meadows, Stream banks | Boids-lite cohesion/separation: graze sun-dappled clearings by day, walk to freshwater streams/ponds to drink at dawn & dusk, bed down beneath dense pines during Thunderstorms & Night | Shy & gentle: step calmly aside if player builds or clicks nearby (never killed/harmed); watching a herd drink beside a waterfall is pure cozy magic |
| **2. Crows & Twilight Owls** | `10–16` birds | Pumpkin Hollow, Graveyard, Obsidian ridges, roofs | Crows wheel in loose flocks along live `windVec` by day and perch on rooftops, scarecrows, and dead snags; Owls wake at Dusk, glide silently over mist banks, and emit spatial stereo hoots | Clicking a perched crow makes it hop/caw and flutter to a nearby ridge; perched crows telegraph rising wind gales |
| **3. Fireflies & Lantern Moths** | `150–250` GPU particles (flat `Float32Array`) | Saltmarsh, Ponds, Cleansed Shrines, lit Lanterns | Sleep during bright daylight; drift upward at Dusk (`17:30+`) with warm amber-mint rhythmic pulse waves, congregating around ponds, shrines, and player Lantern Posts (scatter in heavy rain) | Pure atmospheric magic with selective HDR Bloom; zero JS object allocations |
| **4. Tidal Shore Crabs** | `6–10` crabs | Haunted Shoals tidal wet-sand flats | Emerge whenever `tideHeight < 0` (low tide), scuttle sideways between driftwood piles & tide pools, and duck into sand burrows at high tide or during Thunderstorms | Dart playfully away from cursor/villager footsteps |
| **5. Leaping Stream Fish** | `6–10` fish | Freshwater ponds & deep stream bends | Periodic silver-amber arcing leaps above stream surfaces with expanding water ripple rings & splash droplets; leap `2×` more frequently during Drizzle & Dawn/Dusk | Visual & audio signal of healthy freshwater habitats; Pip the Toad watches them from mossy rocks |
| **6. Dusk Cavern Bats** | `16–24` bats | Subterranean `bat_roost` chambers ↔ Surface Cave Mouths | Roost hanging inside caverns by day; at Dusk (`17:30–19:00`), pour in swirling ribbons **out of Surface Cave Mouths** across the twilight sky, returning at Dawn | Acts as a **natural diegetic beacon** helping observant players spot hidden hillside cave entrances through the autumn dusk! |

**Autonomous Flora (`FloraSystem`, `1 Hz`):**
- **Post-Rain Blooms:** After `autumn_drizzle` or `thunderstorm`, damp glades and cavern mycelium hollows sprout decorative wildflower tufts & harvestable Glowcap/forageable patches.
- **Living Wind Choreography:** All trees, grass blades, reeds, banners, and hanging porch lanterns share a single GPU wind phase driven by `WeatherSystem.windSpeed` + local orographic deflection — gusts visibly sweep across pine ridges and meadows in rolling waves!

---

## 5. Content Expansions (Preserving 100% of Rev 3.0 IDs)

All existing Rev 3.0 IDs (`BiomeId`, `ResourceId`, `CropId`, `RecipeId`, `BuildingId`, `JobId`, `VillagerArchetypeId`, `PetId`, `EnemyId`, `ShrineId`) remain **100% intact** for zero-friction HH3→HH4 migration. Rev 4.0 adds a focused, tightly scoped set of new living-world content entries:

### 5.1 Four New Rev 4.0 Structures (24 → 28 Total)
| `BuildingId` | Category | Size | Layer | Unlock Tier | Cost | Role & Living-World Synergy |
| :--- | :---: | :---: | :---: | :---: | :--- | :--- |
| **`timber_bridge`** | `decor` | `1×1` | Surface | `0` | `4 Timber, 2 Stone` | Placed directly on freshwater stream tiles (`waterDepth > 0`); restores fast pathing (`moveCost = 1`) and lets villagers/cart routes cross rivers cleanly! |
| **`weathervane_windmill`** | `workplaces` | `2×2` | Surface | `1` | `16 Timber, 10 Stone, 12 Embers` | Spins dynamically with live `weather.windSpeed`; boosts nearby Farmstead yields (`+15%`), generates bonus Embers during *Leaf Gales*, and extends the 24h Weather Barometer forecast. |
| **`cavern_lantern`** | `defense_fog` | `1×1` | Cavern | `1` | `6 Stone, 8 Embers, 1 Witchstone` | Warm-teal underground crystal sconce lighting `r = 9` cavern tiles, boosting underground Coziness (`+6`) and accelerating Stone Mason/Apothecary cave tasks by `+25%`. |
| **`glowcap_bed`** | `workplaces` | `2×2` | Cavern | `2` | `10 Timber, 12 Stone, 15 Embers` | Subterranean mushroom terrace where villagers (or player clicks) cultivate **Glowcap Spores** immune to Moonlit Frost, Thunderstorms, and Night Sea-Fog! |

### 5.2 Two New Crops, Two New Recipes & One Subterranean Shrine
- **New Crops (`CropId`):**
  1. **`glowcap_mushroom`** (*Glowcap Shroom*): Cultivated in Cavern `mycelium_hollow` or `glowcap_bed` (2d growth, self-hydrated by cave dampness, yields `12 Embers`, `2 Provisions`, glowing cyan-gold light).
  2. **`frostleaf_mint`** (*Frostleaf Mint*): Thrives on cool highlands (`elev >= 4.5m`) & gains `2×` yield bonus during **Moonlit Frost** or **Drizzle** (2d growth, yields `14 Embers`, `1 Provisions`).
- **New Recipes (`RecipeId`):**
  1. **`frostward_tea`** (*Spiced Frostward Tea*, Cabin Hearth / Bakery: `1 frostleaf_mint + 1 cinder_apple`): Protects all villagers from chill/storm warmth loss for 2 days & grants `+15` morale during Frost/Thunderstorms.
  2. **`crystal_lens`** (*Cavern Crystal Lens*, Lantern Workshop: `2 witchstone + 2 glowcap_mushroom`): Permanently upgrades a Hearth Beacon or Lantern Spire to pierce Mist/Thunderstorm fog penalties with `+2` extra light range.
- **New Optional Subterranean Shrine (`ShrineId`):**
  - **`deepheart_sanctum`** (*Deepheart Crystal Sanctum*, `countsTowardSixShrines: false`, Layer 1 Cavern): Cleansing (`15 Stone, 40 Embers, 2 Witchstone`) lights permanent subterranean cavern ways, grants `+25` Coziness, and unlocks a daily **Deepheart Blessing** (`+2 Witchstone` + shields town hearths against storm chill).

---

## 6. Graphics & 3D Stylized Art Direction Specification

Aligned 100% with `@tech-researcher`'s locked stack (**`three@0.187.0` WebGL2 + `postprocessing@^6.39.6`**) and designed to resolve every single visual defect documented by `@visual-auditor`.

### 6.1 Cohesive Storybook Diorama Art Direction
- **Visual Pillar — *"Hand-Crafted Miniature Autumn Diorama"*:** Think *Tunic* meets *Dorfromantik* meets *Luigi's Mansion* storybook charm. Clean beveled low-poly silhouettes, soft painterly vertex-color gradients (warm lit crests, cool plum-tinted crevices for baked ambient occlusion), matte hand-painted surface roughness (`roughness 0.78–0.92` on dry wood/earth, dropping to `0.15–0.30` when rain-soaked!), and **selective HDR emissive Bloom (`threshold 0.92`)** reserved exclusively for warm lantern cores, hearth windows, fireflies, shrines, Witchstone crystals, and lightning arcs.
- **Zero Title-to-Gameplay Art Disconnect:** The Title Screen mounts directly over the **live 3D Three.js canvas** running a gently orbiting camera over a seeded living autumn island (full weather, curling smoke, swaying trees, glowing cabin) — permanently retiring Rev 3's stretched `720×1280` portrait JPEG!
- **Recognizable Architectural Storytelling (`src/render/meshes/buildings.ts`):** Every one of the 28 structures is built from modular procedural 3D kits with unmistakable silhouettes at every zoom level (plus optional `.glb` overrides via `AssetRegistry3D`):
  - **Cabin Hearth (T1→T4):** Crooked timber walls, steeply pitched mossy shingles, stone chimney with rising volumetric curl-smoke, warm mullioned amber windows, front wooden porch with hanging lantern & Bramble's cushion; visually grows gables, stone turret, and wrap-around lantern veranda across Tiers 1–4.
  - **Whispering Lumber Mill:** Instantly recognizable spinning wooden water/saw wheel, open-sided timber canopy roof, stacked cut pine logs, and chopping block (fixing Rev 3's unreadable brown box!).
  - **Pumpkin Farmstead:** Rustic red-cedar barn with hanging gourd garlands (T2 adds a **glowing glass conservatory greenhouse roof**).
  - **Hearth Bakery & Tavern:** Wide twin-gable timber inn with glowing brick bake-oven chimney, warm patio lantern string lights, and outdoor cider tables.
  - **Candle Turret / Jack-o'-Cannon / Lantern Spire / Salt-Bell Ward:** Distinct silhouettes (melting wax brass brazier, carved brass-banded pumpkin mortar, tall wrought-iron Witchstone prism spire, arched coastal timber belfry with swinging bronze bell).
  - **Villagers, Pets & Enemies:** Charming stylized 3D figures with articulated head/body/arms/legs walk-bob, distinct **job hats & tools** (woodcutter's plaid cap & axe, witch's brimmed harvest hat, lanternsmith's brass lamp, constable's blue cloak & halberd), automatic **hooded storm cloaks** during rain/thunderstorms, expressive 3D pets with wagging tails/flapping wings, and unmistakable glowing ghostly enemy silhouettes (floating wisps with trails, thorny wolf-like Briar Stalkers, translucent hooded Bog Wraiths, skeletal Saltbone Raiders, towering Brine Leviathan Herald with glowing crimson-teal sea-mist crown). Real 3D Z-buffer depth **permanently eliminates** Rev 3's Bramble-on-Cabin-roof sorting bug!

### 6.2 Lighting, Color Grading & Atmospheric Palette Matrix

Preserves Rev 3.0's iconic **OLED twilight plum + warm amber hearth + spectral teal** identity while adding true sun/moon lighting arcs, cast shadows, and weather grading:

| Mood / Time / Layer | Directional Sun / Moon Light | Hemisphere Fill (Sky / Ground) | Exponential Height-Fog & Sky | Emissive Hearth / Lantern Bloom |
| :--- | :--- | :--- | :--- | :--- |
| **Dawn (`06:00–08:00`)** | Peach-gold `#ffb87a` (int `1.35`, low `18°` elevation → long warm shadows) | Sky `#7c86b8` / Ground `#3a2d36` | Warm violet-rose valley haze `#4a3b5c` | Soft lingering lantern glow (`0.6×`) |
| **Crisp Autumn Day (`08:00–15:30`)** | Warm sunlight `#ffe4b5` (int `1.65`, `48°` elevation → crisp readable shadows) | Sky `#8db4d8` / Ground `#443a2e` | Subtle crisp horizon mist `#2f3d56` | Hearth chimneys smoke; porch lamps warm (`0.35×`) |
| **Golden Dusk (`15:30–19:30`)** | Deep amber-tangerine `#ff7b3b` (int `1.40`, dropping `24°→8°` → dramatic golden shadows & water sparkle) | Sky `#5b3a6e` / Ground `#261b2e` | Rich amethyst-amber dusk `#2e1b3d` | Windows & lanterns ignite warmly (`1.15×`), fireflies & cave bats emerge! |
| **Standard Night (`19:30–06:00`)** | Crisp silver-indigo moonlight `#7ea6e0` (int `0.55`, `38°` elevation) | Sky `#1a2240` / Ground `#0c0e1c` | Deep OLED midnight `#080a18` | **Hero Contrast:** Warm amber `#ffb84d` (`1.45×`) pools illuminate snow/wet ground & nearby walls! |
| **Moon Modifiers** | *Harvest:* `#ffbf5e` (`0.72`) · *Blood:* `#ff4f6d` (`0.65`) · *Festival:* `#ffd485` (`0.75`) | Tinted violet/crimson/festive gold | Modulates horizon tint & Sea-Fog hue cleanly | Sky lanterns float upward on *All Hallows' Festival* |
| **Thunderstorm Override** | Cool slate-blue `#597094` (int `0.45`) + **`0.12s` `#e3f0ff` (`4.0`) lightning flash** | Sky `#242d42` / Ground `#121520` | Dense storm cloud veil `#151c2c` | Lanterns blaze vividly (`1.6×`) reflecting off wet roofs & puddles! |
| **Subterranean Cavern (`layer=1`)** | Soft overhead cyan-indigo bounce `#3a5878` (int `0.35`, no sun) | Sky `#162238` / Ground `#0c0a16` | Deep slate-indigo cavern haze `#070a14` | **Teal `#54e5d1` + Witchstone `#b85cff`** crystal & glowcap bloom vs warm amber torches! |

### 6.3 Core 3D Shader & Rendering Contracts (`src/render/`)
1. **Terrain Chunk Shader (`16×16` tiles, `33×33` verts/chunk, zero 90° biome stairs):**
   - Vertex height sampled continuously from `SurfaceGrid.elevation` (with smooth bilinear corner interpolation); normals precomputed cleanly across chunk borders (zero chunk seams!).
   - **Seamless Biome Splatting:** Fragment shader blends 4-corner biome weights perturbed by procedural world-space simplex noise + elevation/moisture micro-variation — **eliminating Rev 3.0's blocky 90° tile borders at every zoom level**.
   - **Slope-Driven Cliff Stratification:** When `slope > 0.45`, smoothly blends horizontally banded basalt/slate rock strata (triplanar-style vertical UV projection so steep cliffs never stretch textures!).
   - **Dynamic Weather Surface Response:** Samples the `128×128` GPU Field `DataTexture` (`R = wetness`, `G = islandMiasma`, `B = seaFog`, `A = wardStrength`) + `128×128` RGB8 **Lantern Lightmap `DataTexture`** (`200+` O(1) warm/teal point glows with sinusoidal hearth flicker!). High `wetness` darkens albedo and lowers roughness to form **reflective rain puddles** in flat lowlands; `frostIntensity` + high elevation adds sparkling silver-blue rim frost!
2. **Translucent Volumetric-Feel Dual-Layer Fog (Killing the Purple Void):**
   - **Layer A — Ancient Island Miasma:** Never renders as `0.92`-alpha solid purple paint! Instead, shrouded terrain shifts to cool desaturated moonlit indigo (`55%` saturation drop) covered by **two parallax-drifting translucent misty cloud planes + height-graded valley fog (`max opacity 0.62`)**. High mountain peaks, swaying pine crowns, cliffs, and **pulsing vertical Shrine Light Pillars** visibly poke through the swirling mist — creating magnetic curiosity and clear exploration landmarks!
   - **Layer B — Night Coastal Sea-Fog:** Distinct eerie **bioluminescent sea-teal mist (`#38b8c4`)** curling inland strictly through low valleys, beaches, and stream beds (`elevation < 4.0m` or wind-driven surges), visibly recoiling where it hits glowing amber Safe Haven wards!
3. **Stylized Water, Streams, Waterfalls & Tides:**
   - Ocean plane animates with vertex sine swells modulated by `windSpeed` + `tideHeight (±0.35m)`, depth-based indigo→turquoise color absorption, animated shoreline foam ribbons where `waterDepth < 0.35m`, and crisp specular sun/moon/lantern reflections.
   - Freshwater streams render as ribbon meshes following carved channels with UV flow animation; **Waterfalls** render arched foaming ribbons at `Δh >= 1.2m` drops with mist particles and spatial water audio.
4. **Camera Feel (`DioramaCamera3D`):**
   - **Telephoto Perspective (`FOV = 30°`)** for tactile miniature tabletop scale with genuine vertical mountain/cliff/waterfall parallax.
   - Smooth exponential damping on WASD/Arrow/Drag/Fling pan, cursor/pinch zoom (`distance 12m..58m`) with **auto-coupled pitch easing** (`54°` tactical island overview → `28°` cozy close-up), smooth **orbital yaw rotation** (`Q`/`E`, Right-Drag, or 2-finger twist — with compass-north reset), smooth entity follow-cam (click Follow on any villager or pet), and a `0.55s` **animated camera dive** for Surface ↔ Cavern transitions (respecting `reducedMotion` with an instant crossfade).
   - **O(1) Analytical Heightfield Picking:** Ray-marches against `SurfaceGrid.elevation` / `CavernGrid.cavernFloorY` (`< 0.01 ms`), paired with layer-aware `SpatialHashGrid` picking for entities — zero Three.js triangle BVH overhead!

---

## 7. Modernized UI & HUD Redesign Specification (`Preact 11 + Signals`)

Every single UI/UX defect found by `@visual-auditor` and `@code-auditor` is mapped explicitly to a verified architectural fix.

### 7.1 Audit Defect → Rev 4.0 Fix Traceability Table
| Verified Rev 3.0 Flaw (Audit Source) | Rev 4.0 Design & Engineering Solution |
| :--- | :--- |
| **Desktop 4-row Top-Left pileup (`19–22%` HUD) & duplicate Pause button** (`visual-ux-audit §3.1`) | Consolidated into **1 sleek Storybook Time/Weather/Hearth/Layer Bar** (`<= 12%` total desktop HUD) with one Pause/Play toggle + `1×/2×/3×` speed + live Weather/Wind Dial + Hearth HP/Warmth badge + Surface/Cavern toggle. |
| **Side Drawer buries Minimap (`390×172 px` overlap) + duplicate 6-tab bar** (`visual-ux-audit §3.2`) | Opening ANY right-hand drawer **automatically collapses/slides the Minimap out cleanly** (0 px overlap) and **removes the duplicate 6-tab bar inside drawers** (the top-right rail acts as the sole, clear active tab indicator). |
| **Mobile Portrait `46.11%` HUD, `374×48 px` overlap, hidden Cabin HP/Warmth, `18` sub-36px landscape targets** (`visual-ux-audit §3.2`) | Dedicated compact Mobile layout (`<= 24%` portrait HUD, `0 px` overlap): Hearth HP/Warmth stays **permanently visible** as a compact heart+flame meter in the top pill; secondary status chips collapse into 1 expandable pill; **all interactive buttons enforce `>= 44×44 px` minimum hit targets** on touch/mobile. |
| **Raw OS Emojis clash & vanish on dark pills (`🪵`/`🔮`) and gold CTAs (`💛`/`🔥`)** (`visual-ux-audit §3.3`) | **100% custom crisp SVG icon system** (`lucide-preact` + bespoke Halloween inline SVG sprite) tuned with light parchment/amber/mint strokes on dark slate and deep espresso ink (`#1a1118`) on bright gold CTAs. |
| **16 `replaceChildren()` teardowns closing `<select>` dropdowns; forced `getBoundingClientRect` on `pointermove`; hover bumps global `revision`** (`code-health-audit §3.4`) | **Preact 11 + `@preact/signals`** granular signal atoms (`10 Hz` `batch()` flush for continuous gauges; isolated `hoveredTile` signal; keyed lists never destroy open `<select>` controls); cached `ResizeObserver` canvas rect; pooled `WorldCallouts.tsx` (`<= 12` nodes) using GPU `transform: translate3d()`. |
| **9 overlapping `backdrop-filter` blur layers** (`code-health-audit §3.4`) | Strict cap of **`<= 2` active `backdrop-filter: blur(10px)` surfaces** on desktop and crisp high-contrast translucent carved-slate surfaces on `mobile-crisp`. |
| **Missing villager portraits; raw `roam` & `1024²/768²` strings; clipped `"Beasts"` chip; Cabin Shrines buried below recipes** (`visual-ux-audit §3.3`) | Bespoke procedural/SVG villager & pet portraits; warm storybook copy map for all states; **3-tab Cabin Drawer** (`Hearth` \| `Brewing` \| `Shrines`); wrapped 2-row Field Guide pills; player-friendly Quality presets (`Ultra / High / Balanced / Battery Saver`). |
| **`[H]` vs `[R]` hotkey mismatch; locked Tier-2 Watchpost at Slot 1 spawning Build Ghost; Pantry click-through; threat arrow colliding with HUD; `user-scalable=no` & `apple-mobile-web-app-capable`** (`visual-ux-audit §3.4`, `code-health-audit §4`) | Unified `[R]`/`[Home]` camera recenter & `[G]`/`[H]` Field Guide tooltips; Build Dock sorted **unlocked-first**, locked items **inspect-only** (never spawn ghost); Pantry backdrop consumes outside click (`stopPropagation`); dynamic HUD safe-rect margins for edge chevrons; remove `user-scalable=no` (rely on `touch-action: none` on `<canvas>`) and add `<meta name="mobile-web-app-capable" content="yes">`. |

### 7.2 Screen & HUD Wireframe Architecture

```text
┌─────────────────────────────────────────────────────────────────────────────────────────────────┐
│ [Day 4 · 14:20 | ⛅ Breeze NW | ⏸ 1× | 🔔 Dusk | 🏡 250/250 🔥88% | ⛰️ Surface ▾]              │
│ [🏮 ★★★ (142) · ✨ 38% T2 · 🌊 Night 4: 12 (E/S)]                                              │
│                                                                                                 │
│                        [🪵 48 | 🪨 32 | ✨ 95 | 🎃 18 ▾ | 🔮 4]                                 │
│                                                                                                 │
│  (Optional Compact                                      [🏘️ 🐾 🏡 📖 📷 🗺️ ⚙️ | ⟲ ⟳ + − ⌖]  │
│   Onboarding Quest Pill                                                         ┌─────────────┐ │
│   w/ 1-click Skip)                                                              │   MINIMAP   │ │
│                                                                                 │ [Bio|Fog|   │ │
│                       LIVE 3D STYLIZED DIORAMA ISLAND                           │  Twn|Cve]   │ │
│                    (>= 76–88% UNOBSTRUCTED PLAYFIELD)                           └─────────────┘ │
│                                                                               (Auto-collapses   │
│         [Diegetic 3D Callout: "⛰️ Enter Crystal Cave (V)"]                     when Right       │
│                                                                                Drawer opens!)   │
│                                                                                                 │
│ [Toast Slot: max 2 compact chips, bottom-left safe rail]                                        │
│                        ┌──────────────────────────────────────────────┐                         │
│                        │ [🌱 Tend (Q)] [🏠 Homes] [⚒️ Work] [🔥 Ward] [🏮 Decor] │              │
│                        │ Unlocked-First Tactile Cards (Signal-bound)  │                         │
│                        └──────────────────────────────────────────────┘                         │
└─────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 7.3 Key UI Surfaces & Visual Craft
- **Typography & Materiality (`src/ui/styles/tokens.css`):**
  - Bundled locally (or clean serif/sans fallback stack with `@font-face` WOFF2 subset): Display serif (`Fraunces` / `Cinzel` fallback `Georgia`) for titles & storybook headers; crisp humanist sans (`Plus Jakarta Sans` / `Inter` fallback `system-ui`) with `font-variant-numeric: tabular-nums` and **strict `>= 12px` minimum label size** (zero `9.5px` micro-text!).
  - Warm carved-slate/vellum aesthetic: deep twilight obsidian (`#110d1e` @ 88% opacity), soft burnished-brass inner hairline (`rgba(246, 183, 86, 0.34)`), warm parchment text (`#f5ebdc`), and subtle **weather-reactive accent borders** (`--weather-tint` shifts to icy cyan rim during Moonlit Frost, electric slate-blue during Thunderstorm, warm amber during Golden Autumn, teal crystal during Cavern view!).
- **Top-Left Unified Compass/Weather/Hearth Pod:**
  - Single row on Desktop (`<= 46px` tall): Day & Clock + **Live Weather & Wind Compass Dial** (SVG weather state icon + rotating wind needle; click/hover opens a crisp 24h Barometer Forecast popover) + single Pause/Play + Speed (`1×/2×/3×`) + Dusk Bell (`N`) + compact Cabin HP bar & Hearth Flame warmth pill + **Elevation Layer Toggle (`Surface` ↔ `Cavern [V]`)** (appears subtly once first cave is discovered or always clickable to preview).
- **Tactile Bottom Build & Tend Dock:**
  - 5 clean tabs (`Tend [Q]`, `Homes [B]`, `Workplaces`, `Defense & Ward`, `Decor & Bridges`); when inside **Cavern Layer (`layer = 1`)**, automatically surfaces subterranean-valid builds (`Cavern Crystal Lantern`, `Glowcap Fungal Bed`, `Cobble Path`, `Carved Bench`) first!
  - **Strict Progressive Disclosure:** Unlocked structures appear first in slots `1..N`; locked higher-tier items appear visually separated behind a subtle divider with a clear tier badge and are **inspect-only** (clicking shows a concise unlock tooltip, NEVER activates Build Mode or spawns a ghost).
  - During Night waves, a sleek compact Hearth Spark recharge bar + Quick Stoke button slides smoothly along the top lip of the dock without shifting dock height erratically.
- **Streamlined Non-Blocking Right Drawers (Bottom Sheet on Mobile):**
  - **Town Drawer (`T`):** Illustrated SVG villager portraits, **elevated 24h SVG Circadian Schedule Wheel** (showing current Storm Shelter / Cavern Mining state!), stable job-assignment dropdowns (never destroyed mid-click!), 5-heart progress pips, Favorite Gift quick-give, and Villager Constellation Bonds web.
  - **Pets Drawer (`P`):** High-contrast illustrated companion portraits, warm localized behavior descriptions (`"Curling by the warm hearth"`, `"Scouting mist ridges"` — zero raw enum strings!), 1★–5★ perk breakdown, Pet/Treat/Follow CTAs with high-contrast dark ink on gold buttons.
  - **Cabin Drawer (`C`):** Clean **3-Tab Header**:
    1. *Hearth & Upgrades* (Cabin Tier T1–T4 visual upgrade roadmap, Stoke Hearth, Weather Comfort status)
    2. *Kitchen & Brewing* (all 8 cozy/cavern/weather recipes with craft & quick-use buttons)
    3. *Shrines & Lighthouse* (instant at-a-glance 6 Surface Shrines + Ferry Pier + Deepheart Sanctum + Grand Harbor Lighthouse progress checklist & Click-to-Focus camera buttons!).
  - **Almanac / Field Guide (`G` / `H`):** Clean 2-row wrapped pill grid (`Biomes`, `Caverns`, `Weather`, `Wildlife`, `Crops`, `Jobs`, `Builds`, `Beasts`) — zero horizontal clipping!
  - **Settings (`O`):** Player-friendly quality selector (`Ultra` / `High` / `Balanced` / `Battery Saver`), Audio sliders (Music / SFX / Ambience & Weather), Multi-OLED UI Scale (`Auto / 100% / 115% / 130% / 160%`), Trackpad Mode, Reduced Motion, Difficulty/Peaceful toggle, and `HH4.` Save Code Export + `HH1/HH2/HH3/HH4` Import.
- **Title Screen & New Island Studio:**
  - **Title Screen:** Renders cleanly over the live, sunlit-to-dusk orbiting 3D island canvas with refined Hollow Hearth crest, **Continue Homestead** (showing Day, Reclaimed %, active Weather, Seed) and **New Island Studio** CTAs.
  - **New Island Studio Modal:** Features a **live procedural topographic minimap preview** (rendered on a small 2D height/biome/river/cave canvas directly from `generateIslandV4`) that regenerates in `< 50 ms` whenever the player changes Map Size (`64 / 80 / 96 / 128`) or clicks **Roll Seed**, alongside Difficulty, Peaceful Eternal Autumn toggle, and Start Preset (`Lone Cabin` vs `Quick Hamlet`).
- **Multi-OLED Responsive Contract (All 6 Layout Tiers):**
  - `desktop-standard`: Full single-row top clusters, auto-hiding Minimap on drawer open, `<= 12%` HUD.
  - `ultrawide-32-9`: Centered `1920px` ergonomic HUD safe rail (`--hud-inset-x`) while the 3D island extends edge-to-edge across `5120×1440`!
  - `tv-4k-10ft`: `1.6×` auto UI scale, `3400px` overscan-safe margins, glowing amber `:focus-visible` rings, complete Gamepad D-pad spatial navigation (`focusNav.ts`), plus `LT/RT` zoom, `LB/RB` orbit yaw, `R3` Dusk Bell, `Select` Minimap, `L3` Cabin Home.
  - `touch-laptop`: `>= 48px` hit targets, `700ms` touch hysteresis, bottom-right compact info ribbon.
  - `mobile-portrait`: `<= 24%` total HUD, single slim top bar (Clock/Weather + Hearth Heart/Flame + Compact Resources toggle + Menu drawer button), expandable status chip, bottom sheet drawers, **`>= 44×44 px` touch targets** everywhere.
  - `mobile-compact-landscape` (`h <= 559px`): Side-rail compact dock or slim bottom strip, Hearth vitals always visible, **`>= 44×44 px` touch targets**, zero toast occlusion over center viewport.

---

## 8. Canonical Rev 4.0 TypeScript Contracts (Shared Interface Freeze)

Parallel engineering workers MUST treat these exact data structures and signatures as the authoritative Rev 4.0 contract so modules compile cleanly together on first integration.

### 8.1 Core Types, Commands & Events Additions (`src/core/`)

```typescript
// Additions & upgrades in src/core/types.ts (preserving 100% of Rev 3.0 IDs!)
export type MapSizePreset = 64 | 80 | 96 | 128; // 80 default, 128 Sovereign Archipelago
export type WorldLayer = 0 | 1;               // 0 = Surface Island, 1 = Subterranean Caverns

export type WeatherId =
  | 'golden_autumn'
  | 'leaf_gale'
  | 'coastal_mist'
  | 'autumn_drizzle'
  | 'thunderstorm'
  | 'moonlit_frost';

export type CavernBiomeId =
  | 'solid_rock'
  | 'crystal_grotto'
  | 'mycelium_hollow'
  | 'thermal_spring'
  | 'bat_roost'
  | 'deepheart_sanctum';

export type WildlifeId =
  | 'autumn_deer'
  | 'island_crow'
  | 'twilight_owl'
  | 'shore_crab'
  | 'stream_fish'
  | 'cavern_bat';

// Extended registries (append-only so every Rev 3.0 ID remains valid!)
export type CropIdV4 =
  | 'cinder_pumpkin' | 'wisp_berry' | 'bone_turnip' | 'moonbloom' | 'cinder_apple' | 'salt_lavender'
  | 'glowcap_mushroom' | 'frostleaf_mint';

export type RecipeIdV4 =
  | 'pumpkin_cider' | 'ghostberry_jam' | 'warding_incense' | 'hearth_oil' | 'ward_crystal' | 'harvest_feast'
  | 'frostward_tea' | 'crystal_lens';

export type BuildingIdV4 =
  | 'cabin_hearth' | 'cozy_cottage' | 'autumn_townhouse' | 'pet_nook'
  | 'lumber_mill' | 'farmstead_shed' | 'masons_yard' | 'tinkers_shed'
  | 'apothecary_hut' | 'lantern_workshop' | 'hearth_bakery' | 'watchpost'
  | 'hearth_beacon' | 'lantern_spire' | 'candle_turret' | 'jack_o_cannon'
  | 'bramble_snare' | 'salt_bell_ward' | 'briar_wall' | 'cobble_path'
  | 'pumpkin_lamp' | 'autumn_bench' | 'festival_banner' | 'grand_lighthouse'
  | 'timber_bridge' | 'weathervane_windmill' | 'cavern_lantern' | 'glowcap_bed';

export type ShrineIdV4 =
  | 'hollow_hearth_stump' | 'sun_gourd_shrine' | 'forgotten_wishing_well'
  | 'ancient_runed_waystone' | 'cinder_press_arbor' | 'witchstone_bell_tower'
  | 'old_ferry_pier' | 'sunken_lighthouse_cape'
  | 'deepheart_sanctum';
```

**New `GameCommand` Variants (`src/core/commands.ts`):**
- Existing tile commands accept optional `layer?: WorldLayer` (default `0`): `TEND_TILE`, `CLEAR_OBSTACLE`, `PLACE_BUILDING`.
- `{ readonly type: 'SET_ACTIVE_LAYER'; readonly layer: WorldLayer; readonly portalId?: number }`
- `{ readonly type: 'DISCOVER_CAVE_PORTAL'; readonly portalId: number }`
- `{ readonly type: 'FORAGE_CAVERN_NODE'; readonly tx: number; readonly ty: number }`
- `{ readonly type: 'SET_WEATHER_OVERRIDE'; readonly weatherId: WeatherId | null }` *(debug / creative / testing hook)*

**New `SimEventMap` Variants (`src/core/events.ts`):**
- `'weather:changed'`: `{ prev: WeatherId; next: WeatherId; windSpeed: number; rainIntensity: number }`
- `'weather:lightning'`: `{ wx: number; wz: number; distanceFactor: number; intensity: number }`
- `'cavern:portalDiscovered'`: `{ portalId: number; surfaceTx: number; surfaceTy: number; cavernBiome: CavernBiomeId }`
- `'cavern:layerChanged'`: `{ layer: WorldLayer; portalId?: number; focusX: number; focusY: number }`
- `'wildlife:spooked'`: `{ wildlifeId: WildlifeId; wx: number; wz: number }`
- `'flora:bloomed'`: `{ tx: number; ty: number; layer: WorldLayer; kind: 'wildflower' | 'glowcap' }`

**Hardened `SpatialHashGrid` (`src/core/spatialHash.ts`):**
- Adds `layerId: WorldLayer` to `insert(id, x, y, flags, layerId)` and `queryRadius(x, y, r, mask, outIds, layerId)`.
- Adds pre-allocated `seenEpoch: Uint32Array` deduplication per entity slot (incremented per query), guaranteeing **zero duplicate EntityIds** even on hash collisions!
- Adds `AGENT_FLAG_BUILDING`, `AGENT_FLAG_OBSTACLE`, `AGENT_FLAG_WILDLIFE` so 60 Hz combat & villager queries run in `O(1)` local radius checks.

### 8.2 Multi-Layer World & Weather Contracts (`src/world/types.ts`, `src/sim/state.ts`)

```typescript
export interface CavePortal {
  readonly id: number;               // 1..N
  readonly name: string;
  readonly surfaceTx: number;
  readonly surfaceTy: number;
  readonly surfaceExitTx: number;    // Walkable landing tile right outside archway
  readonly surfaceExitTy: number;
  readonly cavernTx: number;         // Matching cavern entry tile
  readonly cavernTy: number;
  readonly facingAngle: number;      // Downhill slope direction (radians) for 3D archway orientation
  readonly cavernBiome: CavernBiomeId;
  discovered: boolean;
}

export interface WaterfallAnchor {
  readonly tx: number;
  readonly ty: number;
  readonly topY: number;
  readonly bottomY: number;
  readonly dirX: number;
  readonly dirY: number;
}

export interface CavernGrid {
  readonly width: number;
  readonly height: number;
  readonly solid: Uint8Array;        // 1 = solid rock, 0 = carved walkable cavern
  readonly floorY: Float32Array;     // Continuous underground floor height (-8.0m .. -4.0m)
  readonly ceilingY: Float32Array;   // Vault dome height above floor (+2.6m .. +6.0m)
  readonly biomeIndex: Uint8Array;   // Maps to CavernBiomeId
  readonly waterDepth: Float32Array; // Thermal pools & underground springs
  readonly lightField: Float32Array; // 0..2 static crystal + Cavern Lantern illumination
  readonly tileFlags: Uint8Array;
  readonly buildingAt: Int32Array;
  readonly obstacleAt: Int32Array;   // Witchstone veins, stalagmites, glowcap clusters
  readonly cropAt: Int32Array;
  readonly portalAt: Int16Array;     // CavePortal.id or 0
  readonly moveCost: Uint8Array;
  readonly chunkDirty: Uint8Array;
  cavernVersion: number;
}

export interface WeatherState {
  current: WeatherId;
  target: WeatherId;
  transitionProgress: number;        // 0..1 smooth 15-30s crossfade
  pressureHpa: number;               // 985..1030
  pressureTrend: -1 | 0 | 1;
  humidity: number;                  // 0..1
  temperatureC: number;              // -2..22
  windAngle: number;                 // radians
  windSpeed: number;                 // 0..1
  windX: number;
  windZ: number;
  rainIntensity: number;             // 0..1
  frostIntensity: number;            // 0..1
  cloudCover: number;                // 0..1
  tideHeight: number;                // -0.35..+0.35 meters
  lightningFlash: number;            // 0..1 rapid decay flash
  lightningCooldown: number;
  forecastNext: WeatherId;
  forecastHoursAway: number;
}

export interface WildlifeEntity {
  readonly id: EntityId;
  readonly kind: WildlifeId;
  readonly herdId: number;
  layer: WorldLayer;
  x: number;
  y: number;
  z: number;                         // Height above ground (birds/bats/leaping fish)
  prevX: number;
  prevY: number;
  prevZ: number;
  vx: number;
  vy: number;
  state: 'graze' | 'roam' | 'drink' | 'perch' | 'soar' | 'shelter' | 'emerge' | 'burrow' | 'leap';
  stateTimer: number;
  homeX: number;
  homeY: number;
}
```

**Surface Grid Upgrades (`WorldGrid`):**
- Retains all Rev 3.0 SoA arrays (dropping dead `dualShoreMask`), upgrades `elevation` to continuous meters (`-3.5..+16.0`), and adds `slope: Float32Array`, `waterDepth: Float32Array`, `flowAccum: Uint16Array`, `temperature: Float32Array`, `wetness: Float32Array`, `canopyDensity: Uint8Array`, `cavePortalAt: Int16Array`, `windGridX/Z: Float32Array` (coarse `chunksX*2 × chunksY*2`), and splits `miasmaVersion` vs `seaFogVersion`.
- `IWorldState` exposes `readonly cavern: CavernGrid`, `readonly portals: readonly CavePortal[]`, `readonly waterfalls: readonly WaterfallAnchor[]`, zero-alloc `sampleFlowInto(wx, wy, out: FlowSample)`, and layer-aware `requestPath(startTx, startTy, startLayer, goalTx, goalTy, goalLayer)`.

### 8.3 Presentation & Signal Boundaries (`src/platform/types.ts`, `src/ui/store.ts`)
- **`WorldSnapshot` Reuse:** `SimulationEngine` reuses a pre-allocated snapshot container & light array buffer (zero per-frame heap allocation!) exposing `activeLayer`, `weather`, `wildlife`, `cavern`, `portals`, `waterfalls`, `miasmaVersion`, `seaFogVersion`.
- **`IGameRenderer3D` (`src/platform/types.ts`):** Cleanly replaces `IGameRenderer` with `DioramaCamera3D` controls (`orbitYawBy(deltaRad)`, `resetOrbit()`, `transitionToLayer(layer, portalPos?)`, `projectWorldToScreen(wx, wy, wz, outVec)` for pooled `WorldCallouts`, plus `getPerfStats()` reporting `fps, frameMs, drawCalls, triangles, vramEstimateMb`).
- **`UiSignalStore` (`src/ui/store.ts`):** Granular Preact signals updated inside a single `10 Hz` `batch()` from `GameController` (discrete `SimEvent`s flush immediately); `hoveredTile` signal is strictly isolated so moving the cursor never triggers TopBar, DockBar, or Drawer work!

---

## 9. Parallel Engineering Module Map (Zero-Collision Swarm Split)

Rev 4.0 is partitioned into **9 strictly non-overlapping module ownership domains** across **4 build waves**, enabling parallel engineering agents to rebuild the entire codebase concurrently with zero file collisions.

### 9.1 Non-Overlapping Module Ownership Matrix

| Engineer Role | Exclusive File Ownership (Globs) | Must NOT Touch | Key Deliverables & Contracts |
| :--- | :--- | :--- | :--- |
| **1. `infra-core`** *(Wave 1)* | `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `index.html`, `public/sw.js`, `src/core/*`, `src/content/*` | `src/world/`, `src/sim/`, `src/render/`, `src/ui/`, `src/audio/` | Install verified npm stack (`three@0.187.0`, `postprocessing@^6.39.6`, `preact@^11.3.0`, `@preact/signals@^2.12.0`, `lucide-preact@^1.96.0`), configure Preact Vite preset & Rollup `vendor-three`/`vendor-ui` chunks, fix SW hashed precaching & `index.html` viewport/meta tags, harden `SpatialHashGrid` (P0 fix + `layerId`), extend `types.ts`/`commands.ts`/`events.ts` & frozen v4 registries. |
| **2. `world-engineer`** *(Wave 2)* | `src/world/*`, `tests/worldgen-v4.test.ts`, `tests/pathfinding-and-fog.test.ts` | `src/core/`, `src/content/`, `src/sim/`, `src/render/`, `src/ui/` | Multi-pass `generatorVersion: 4` (warped FBM + Ridged Obsidian Mountains + 6× Thermal + 10k–16k Hydraulic Erosion + Streams/Ponds/Waterfalls + Cabin plateau + switchback ramps + Stacked `CavernGrid` MST+CA generator), organic non-pie biomes, zero-alloc `FlowField.sampleInto()`, portal-aware `TimeSlicedAStar`, split `miasmaVersion`/`seaFogVersion`. |
| **3. `sim-living`** *(Wave 2)* | `src/sim/state.ts`, `src/sim/engine.ts`, `src/sim/systems/weatherSystem.ts`, `src/sim/systems/wildlifeSystem.ts`, `src/sim/systems/cavernSystem.ts`, `src/sim/systems/timeSystem.ts`, `src/sim/systems/fogSystem.ts`, `tests/weather-ecology-caves.test.ts` | `src/world/`, `src/render/`, `src/ui/`, `src/persistence/` | 6-state continuous `WeatherSystem`, autonomous `WildlifeSystem` (6 guilds) + `FloraSystem`, `CavernSystem` (portals, lighting, fungal beds, Deepheart Sanctum), fix `onDayStart()` double-fire & `sea_squall` split-brain & 60 Hz boss `fogVersion` bug, reuse zero-alloc `WorldSnapshot`. |
| **4. `sim-town-combat`** *(Wave 2)* | `src/sim/systems/{farming,building,economy,villager,schedule,relationship,pet,combat,wave,onboarding,progression}System.ts`, `tests/sim-town.test.ts`, `tests/sim-combat.test.ts`, `tests/villagers-pets.test.ts` | `src/sim/engine.ts`, `src/sim/state.ts`, `src/world/`, `src/render/`, `src/ui/` | Rain crop auto-watering & Glowcap/Frostleaf crops, 4 new buildings (incl. `timber_bridge` & cavern builds), villager storm cloaks + cave shelter + underground mining AI, pet weather/cave perks, replace 60 Hz `O(E×B)`/`O(V×O)` loops with `SpatialHashGrid` lookups, unify shrine discovery. |
| **5. `persistence-platform`** *(Wave 2)* | `src/persistence/*`, `src/platform/*`, `tests/persistence-v4.test.ts`, `tests/viewport-and-input.test.ts` | `src/sim/`, `src/world/`, `src/render/`, `src/ui/` | `SAVE_VERSION = 4` (`HH4.`), frozen self-contained `v3 → v4` migrator with auto-terracing around migrated structures/crops, preserve `v1→v2→v3`, extend `InputManager` with 3D orbital yaw (`Q/E`, Right-Drag, 2-finger twist), layer toggle (`V`), cached `ResizeObserver` bounds, remove `getBoundingClientRect` from hot paths. |
| **6. `render-world`** *(Wave 3)* | `src/render/renderer.ts`, `src/render/camera.ts`, `src/render/fieldTexture.ts`, `src/render/shaders/*`, `src/render/terrain/*`, `src/render/cavern/*`, `src/render/water/*`, `src/render/fog/*`, `src/render/sky/*`, `src/render/minimapRenderer.ts` | `src/render/meshes/`, `src/render/vfx/`, `src/sim/`, `src/ui/` | `WebGLRenderer` + `pmndrs/postprocessing` merged `EffectPass` (Kawase Bloom + Vignette + AgX), `DioramaCamera3D` + analytical heightfield picker, `128²` Field & Lantern Lightmap `DataTexture`, `16×16` sculpted 3D terrain/cliff/wetness/frost shaders, ocean/streams/waterfalls, translucent volumetric height-fog, Surface↔Cavern cutaway transition, upgraded 5-mode Minimap. |
| **7. `render-assets-vfx`** *(Wave 3)* | `src/render/meshes/*`, `src/render/vfx/*`, `src/render/assetRegistry.ts`, `src/render/entityLayer.ts` | `src/render/renderer.ts`, `src/render/shaders/`, `src/render/terrain/`, `src/ui/` | Procedural low-poly storybook 3D kits for all 28 buildings, 8+1 shrines, 12+ villagers (w/ job hats & storm cloaks), 6 pets, 6 wildlife guilds, 8 enemies, instanced GPU wind-swaying pines/maples/grass/crops, `BatchedMesh` rocks/stalactites/crystals, GPU rain/leaves/fireflies/lightning VFX, optional `.glb` loader (`AssetRegistry3D`). |
| **8. `audio-engineer`** *(Wave 3)* | `src/audio/*`, `tests/audio-v4.test.ts` | `src/render/`, `src/ui/`, `src/sim/` | Modularize `SoundEngine` (`musicSequencer.ts`, `sfxSynth.ts`, `ambientBeds.ts`, `cavernReverb.ts`); preserve kalimba Day / 3/4 Night waltz / Dawn Maj7 / 6 pets; add continuous bandpass wind, multi-band rain, distance-delayed stereo thunder, stream/waterfall proximity, and Cavern lowpass occlusion + procedural convolver reverb. |
| **9. `ui-app-engineer`** *(Wave 3–4)* | `src/ui/*`, `src/app/*`, `tests/ui-preact.test.tsx`, `tests/integration-e2e.test.ts` | `src/core/`, `src/world/`, `src/sim/`, `src/render/`, `src/audio/` | Full Preact 11 + Signals HUD & Drawer rebuild (`TopBar`, `WeatherDial`, `DockBar`, `SideDrawer`, `TownPanel`, `PetsPanel`, `CabinPanel`, `InspectorPanel`, `FieldGuidePanel`, `SettingsPanel`, `TitleOverlay`, `NewIslandStudio`, `WorldCallouts`, `Toasts`, `focusNav`), bespoke SVG icons + portraits, layered native CSS (`@layer`/`@container`, `<=2` blurs, 6 OLED profiles), slim `GameController` & `window.__HOLLOW_HEARTH__` debug API. |

### 9.2 Parallel Wave Execution DAG & Verification Gates

```mermaid
flowchart TD
  W1["Wave 1: Foundation Freeze<br/>infra-core (deps, core, content, configs)"]
  W2A["Wave 2A: world-engineer<br/>(Terrain, Streams, Caverns, Nav)"]
  W2B["Wave 2B: sim-living<br/>(Weather, Wildlife, Cavern, Engine)"]
  W2C["Wave 2C: sim-town-combat<br/>(Town, Farming, Pets, Combat)"]
  W2D["Wave 2D: persistence-platform<br/>(HH4, v3->v4, Input/Viewport)"]
  G1{"Gate 1: Headless Green<br/>typecheck + Vitest < 8s<br/>500-seed & 20-day soak"}
  W3A["Wave 3A: render-world<br/>(Three.js Terrain/Water/Fog/Caves)"]
  W3B["Wave 3B: render-assets-vfx<br/>(3D Kits, Flora, Units, Weather VFX)"]
  W3C["Wave 3C: audio-engineer<br/>(Weather & Cavern Reverb Audio)"]
  W3D["Wave 3D: ui-app-engineer<br/>(Preact Signals HUD + App Wire)"]
  G2{"Gate 2: Full Build & Visual QA<br/>Playwright WebGL Desktop/Mobile/4K<br/>60 FPS, <=85 DC, 0 console errors"}

  W1 --> W2A & W2B & W2C & W2D
  W2A & W2B & W2C & W2D --> G1
  G1 --> W3A & W3B & W3C & W3D
  W3A & W3B & W3C & W3D --> G2
```

### 9.3 Definition of Done (Rev 4.0 Release Acceptance Criteria)
1. **Build & Type Safety:** `npm run typecheck` (`0` errors, `0` `as any`) and `npm run build` succeed cleanly; first-play production JS+CSS `<= 275 KB` gzipped; `public/art/` optimized `< 250 KB`; `public/sw.js` precaches hashed bundles; `0` console warnings/errors.
2. **Headless Kernel Health:** All Vitest suites pass (`architecture-and-content`, `worldgen-v4` 500-seed sweep `100%` connected & `< 60 ms`, `weather-ecology-caves` deterministic replay hash, `persistence-v4` `v1→v2→v3→v4` lossless round-trip, `balance-soak` `<= 0.50 ms/tick`, `ui-preact` signal & focus-nav tests).
3. **Live Browser Visual & Performance Verification (Playwright Chromium):**
   - Verified screenshots across **Title (live 3D island)**, **Daytime Hills/Streams/Forests**, **Zoomed-In Village & Wildlife**, **Autumn Thunderstorm + Lightning + Puddles**, **Moonlit Night Lantern Glow + Translucent Mist**, **Cutaway Subterranean Crystal Cavern**, **All Streamlined Drawers**, and **Mobile Portrait (`390×844`) + Compact Landscape (`844×390`) + 32:9 + 4K TV**.
   - Measured `<= 85` draw calls desktop / `<= 55` mobile, `<= 48 MB` scene VRAM, `0` HUD overlaps, `<= 12%` desktop / `<= 24%` mobile portrait HUD footprint, Cabin HP/Warmth visible on every form factor, and `>= 44×44 px` touch hit targets everywhere.
