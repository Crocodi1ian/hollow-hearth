# Hollow Hearth Rev 3.0 — Cozy Life-Sim, Fog-Reclamation & Town-Builder Design Research Dossier

**Date:** 2026-12-25  
**Role:** Cozy Life-Sim & Game Design Research (`research-design`)  
**Scope:** Ground-up Rev 3.0 game design blueprint, benchmark synthesis, progression pacing, systemic design, cross-platform UX/UI architecture, and engineer-ready data registries for **Hollow Hearth**.  
**Continuity Anchor:** Preserves and elevates beloved Rev 2.0 heritage (Crooked Cabin in the Woods, Bramble the Black Cat, Cinder Pumpkins/Wisp Berries/Bone Turnips/Moonblooms, Hearth Warmth & Sparks, Candle/Jack-o'-Cannon/Lantern/Salt-Bell defenses, Thronefall-style Wave Forecasts, Endless Moon Modifiers, Portable Save Codes, and 5-tier Multi-OLED Responsive Scaling) while transforming the fixed `19×15` clearing into a living, procedurally generated **Halloween Island Life-Sim & Township**.

---

## Executive Summary & Design Pillars

Hollow Hearth Rev 3.0 unites four proven indie design lineages into one unmistakable fantasy: **reclaiming a fog-shrouded autumn island from the sea, turning a lone cabin clearing into a thriving, cozy Halloween town where villagers and pets live, work, bond, repair, and stand watch together.**

### Benchmark Research Synthesis

| Reference Game(s) | Core Mechanic Studied | How Rev 3.0 Adapts & Elevates It |
| :--- | :--- | :--- |
| **Cozy Grove** | Grayscale-to-color island reclamation via central campfire + daisy-chained lamps + major spirit beacons; lit terrain enables resource harvesting. | **Safe Haven Perimeter:** Unreclaimed island tiles appear desaturated, mist-choked, and unbuildable. Central Cabin Hearth + daisy-chained Hearth Beacons + 6 restored Biome Shrines flood tiles with warm autumn color, unlocking build plots, fertile soil, and villagers waiting in the mist. |
| **Kingdom Two Crowns** & **Against the Storm** | Strict Day/Dusk/Night heartbeat; expanding perimeter trades safety buffer for vital resources; dusk worker retreat ritual. | **Tidal Sea-Fog & Lantern Bell Ritual:** Daytime is peaceful life-sim & expansion. At Dusk, the Lantern Bell rings: civilians hurry indoors, Tinkers patch outer walls, Night Watch marches to beacons, and **Ocean Sea-Fog** creeps over beaches into unreclaimed wilds. |
| **Thronefall** | Radical clarity, daytime wave forecasting, direct player hero participation, non-punishing building recovery. | **Zero-Anxiety Cozy Defense:** Daytime displays glowing coastal fog-surge forecast arrows & enemy silhouettes. Player casts **Hearth Sparks** alongside towers & Night Watch. Damaged structures leave repairable blueprints automatically mended by Tinkers at Dawn. |
| **Stardew Valley**, **RimWorld** & **Clanfolk** | Hybrid circadian schedules + utility task picking; proximity-smart jobs; automated threshold repair; needs & hearth warmth. | **Hybrid Routine-Task Villagers:** Legible 6-block daily circadian wheel (Dawn → Morning → Midday Break → Afternoon → Dusk Lantern Ritual → Night Shelter/Watch) combined with autonomous local task execution (harvesting, hauling, fueling beacons, auto-repairing). |
| **Fields of Mistria**, **Spiritfarer** & **Cult of the Lamb** | "Resources with faces"; horizontal villager-to-villager bonds; non-FOMO weekly Tavern nights; contextual ambient speech bubbles; early solo play smoothly transitioning into delegation. | **Living Ensemble Township:** Villagers form organic friendships/rivalries during Midday Breaks & weekly **Lantern Nights at the Hearth Tavern**, communicating through crisp icon speech bubbles (no text walls) and gaining productivity/morale buffs from friends. |
| **Animal Crossing**, **Littlewood** & **Dragon Quest Builders 2** | Town Coziness scoring (nature + light + architecture + decor); checklist + rescue villager recruitment; functional props NPCs actively use. | **Functional Coziness Economy:** Cobble paths, benches, banners, and pumpkin lanterns boost **Town Coziness**, attracting ferry-boat newcomers once homes are built—and villagers physically sit on benches, eat at bakeries, and pet companions. |
| **Dredge**, **Wylde Flowers**, **Graveyard Keeper** & **Sun Haven** | "Spooky-Cozy" triangle (Comfort Anchor + Looming Fog Threat + Charming Taboo Crafting); encroaching ocean mist; witchy alchemy. | **Cozy-Spooky Ocean Island:** Dark tidal waters surround 7 distinct autumn-Halloween biomes. Fog-beasts emerge from sea mist—spooky in silhouette yet charmingly stylized—while Apothecary & Bakery craft ciders, incense, and ward crystals. |
| **Roots of Pacha** & **Fae Farm** | Distinct pet roles, bonding rewards, and mid-game chore reduction (auto-petters / pet habitats). | **6 Functional Island Companions:** Starting with **Bramble the Black Cat** at the Cabin, plus 5 biome-linked pets (Ghost Pup, Velvet Raven, Moss Toad, Pumpkin Fox, Moon Bat) offering scouting, watering, warming, and early-warning perks; **Pet Nooks** prevent chore fatigue. |

### The Five Non-Negotiable Design Pillars
1. **Cozy First, Tense Second, Never Punishing:** Players can always pause, adjust difficulty (including *Peaceful Eternal Autumn*), and never lose villagers or hours of town progress to a rough night.
2. **Every Inch Reclaimed Feels Magical:** Pushing the fog back physically transforms the island—muted silver-indigo mist blooms into amber pines, glowing jack-o'-lanterns, warm chimney smoke, and bustling paths.
3. **Delegation Without Spreadsheet Fatigue:** Minutes 1–20 are hands-on cabin life; Hours 1–5 gradually hand woodcutting, farming, beacon-fueling, and wall repairs to charming, inspectable villagers.
4. **Everything Connects to the Township:** Biomes feed Jobs → Jobs craft Buildings, Treats & Wards → Buildings & Coziness attract Villagers & Pets → Villagers & Pets defend and push back the Sea-Fog → Reclaiming Fog unlocks new Biomes & Shrines.
5. **Effortless Play on Every Screen:** One unified visual grammar and data model scaling cleanly across Desktop, 32:9 Super-Ultrawide OLED, 4K OLED TV (10-foot UI + Gamepad), Touchscreen Laptop, and OLED Smartphone (Portrait & Compact Landscape).

---

## 1. Core Fantasy & Gameplay Loop

### 1.1 The Four-Phase Rhythmic Loop

```mermaid
flowchart LR
    DAY["DAY: Cozy Life-Sim & Expansion\n(Farm, Build, Assign Jobs,\nChat/Gift, Pet, Push Beacons)"]
    DUSK["DUSK: Lantern Bell Ritual\n(Review Wave Forecast, Stoke Hearth,\nCivilians Shelter, Watch Deploys)"]
    NIGHT["NIGHT: Rolling Sea-Fog & Defense\n(Ocean Fog Creeps Ashore, Fog-Beasts\nAssault Perimeter, Towers + Watch + Sparks)"]
    DAWN["DAWN: Fog Recedes & Reclamation\n(Sea-Fog Retreats to Ocean, Tinkers Auto-Repair,\nYields & Coziness Tallied, Ferry/Shrine Unlocks)"]

    DAY -->|"Time or Dusk Bell [N]"| DUSK
    DUSK -->|"30s Transition / Instant Start"| NIGHT
    NIGHT -->|"Final Fog-Beast Cleared"| DAWN
    DAWN -->|"Sunrise Chime"| DAY
```

#### Phase A — Day: Cozy Life-Sim & Town Expansion (~4–6 min real-time, pausable, or player-paced)
- **Hands-on or Mayor Play:** Clear stray timber/boulders, till & paint-tend crops (`0⚡` cozy farming preserved from Rev 2.0), place cottages, workshops, paths, lanterns, and decorative props.
- **Push Back the Fog:** Place **Hearth Beacons** or **Lantern Spires** along the outer edge of the **Safe Haven Perimeter** (daisy-chain rule: new light anchors must sit within the Safe Haven or within `3 tiles` of an active Safe Haven edge) to permanently burn back **Ancient Island Miasma**.
- **Community Life:** Chat with villagers, deliver favorite gifts, pet companions, fulfill bite-sized **Cozy Favors** (e.g., *"Place 2 benches near the Bakery"*, *"Harvest 4 Ghostberries"*), and watch villagers walk to workplaces, gather for Midday Break, and forge friendships.
- **Wave Forecast Visibility (Thronefall Principle):** By Midday, subtle shimmering **Mist Forecast Trails** appear along the shoreline sectors where tonight's sea-fog surge will intensify, showing exact enemy archetype icons and wave strength so planning feels empowering, never cheap.

#### Phase B — Dusk: The Lantern Bell Ritual (~20–30 seconds, or triggerable immediately via Dusk Bell `N`)
- The sky shifts from golden autumn amber to violet twilight; a warm brass bell tolls across the clearing.
- **Diegetic World Shift:** Street lanterns ignite in sequence radiating outward from the Cabin Hearth. Villagers stow tools and walk briskly home (speed `+35%`), lighting cozy golden cottage windows as they enter. **Tinkers** prioritize patching any weakened perimeter walls. **Night Watch Constables** light handheld storm-lanterns and march to outer Guard Posts and Towers.
- **Player Final Prep:** Stoke the Cabin Hearth for **Toasty Warmth** (`+15%` tower fire rate, wider beacon glare, stronger Hearth Sparks), consume a brewed Apothecary incense/cider if desired, or ring the Dusk Bell early once ready.

#### Phase C — Night: Rolling Ocean Sea-Fog & Perimeter Defense (~45–90 seconds; supports `1× / 2×` speed)
- **How the Sea-Fog Rolls In:** Dense, animated silver-teal **Sea Fog** rises off the surrounding `abyssal_ocean` tiles, washes onto the **Haunted Shoals** beaches, and advances inward tile-by-tile across all **unreclaimed** island land.
- **The Perimeter Collision:** Where advancing Sea-Fog meets your glowing **Safe Haven Perimeter**, it churns against the golden lantern aura and halts! (During *Blood Moon* or *Sea-Squall* nights, aggressive fog-tendrils briefly press `1–2 tiles` into dim outer corners unless boosted by fueled Lantern Spires or Warding Incense.)
- **Enemy Emergence:** Fog-beasts emerge directly from deep Sea-Fog pockets along the active fog front—**the further out you push your Safe Haven Perimeter, the closer spawns are forced back toward the ocean shoreline**, giving your town safer interior districts and longer coastal sightlines!
- **Active Cozy Defense:** Towers fire automatically, **Night Watch** villagers engage/slow fog-beasts and supercharge nearby towers, **Wisp the Ghost Pup** barks directional alerts, and the player casts tactile **Hearth Sparks** (tap/click/hold) or triggers Cabin Hearth Pulse to assist hot spots.

#### Phase D — Dawn: Fog Retreat, Auto-Repair & Township Growth
- As warm sunrise breaks, the Sea-Fog visibly ebbs back off the meadows, across the beaches, and into the ocean waves.
- **Cozy Morning Roll-Up (3-second unobtrusive toast/summary):** Overnight production, crop ripeness, Town Coziness delta, and any **Auto-Repairs** queued for Tinkers.
- **Zero-Punishment Recovery Contract:**
  - *Battered Structures:* Destroyed defenses/buildings never vanish permanently—they collapse into **Repairable Ruins** (preserving layout & upgrade tier!) that Tinkers auto-mend at Dawn for `50%` timber/stone cost (or free if player clicks to help).
  - *Spooked Villagers:* Villagers never die. If a monster reaches a cottage or overwhelms a Night Watch constable, they retreat safely with a temporary **Spooked (-15% speed)** mood state, easily cured by Bakery Cider, a friendly chat, or a warm hearth.
  - *Snuffed Hearth:* If monsters extinguish the Central Cabin Hearth, the night ends safely at Dawn as **"A Chilly Morning"**—re-stoking costs a modest handful of Timber/Embers, zero lost buildings or villagers.

---

### 1.2 Two-Layer Fog Architecture (Gameplay Rules)

To harmonize the user's twin visions—*"we start with just the cabin in a small space surrounded by fog, and we fight it back until we have the whole island"* AND *"at night, a fog rolls in over the water and onto the shore, and from it comes the enemies"*—Rev 3.0 defines **two distinct, interacting fog layers** (matching `@research-tech`'s tile/chunk density field design):

| Layer | Name | Scope & Visuals | Mechanical Behavior | How Player Fights It Back |
| :--- | :--- | :--- | :--- | :--- |
| **Layer A** | **Ancient Island Miasma** *(Reclaimable Territory Fog)* | Covers ~95% of the island on Day 1. Desaturated charcoal-lavender haze; terrain underneath appears muted/silhouetted; tall **Biome Shrines** glow faintly through it on the horizon. | Blocks building placement, villager workplaces, and fertile farming. Slows manual exploration. Recedes **permanently** when inside active Safe Haven power or Cleansed Shrine radius. | 1. Upgrade **Cabin Hearth** (Tier 1→4).<br>2. Daisy-chain **Hearth Beacons** & **Lantern Spires** outward.<br>3. Cleanse **6 Biome Fog Shrines** (massive permanent sector burst!). |
| **Layer B** | **Nighttime Rolling Sea-Fog** *(Tidal Enemy Mist)* | Originates strictly on `abyssal_ocean` tiles at Dusk; rolls onto beaches and across unreclaimed Miasma land in billowing teal-silver waves; retreats to ocean at Dawn. | Carries **Nighttime Fog-Beasts**. Spawn nodes form along the inner front of the Sea-Fog (`2–4 tiles` outside Safe Haven Perimeter). Pushing Layer A back pushes Layer B's spawn line all the way back to the outer beaches & ocean shoals! | 1. Expand **Safe Haven Perimeter** to deny inland staging ground.<br>2. Fuel **Lantern Spires** & **Salt-Bell Wards** (repel fog tendrils & strip stealth).<br>3. Light the **Grand Harbor Lighthouse** at 95%+ reclamation to hold Sea-Fog off the island permanently (unlocking optional Coastal Raid modes). |

#### Daisy-Chaining & Fueling Rules (Cozy Grove × Frostpunk Lite)
- **Zero Tedious Micro-Fueling:** Hearth Beacons and Lantern Spires operate at `100%` baseline radius automatically once built (so your reclaimed territory *never* frustratingly collapses overnight).
- **Overbright Bonus:** When **Lanternsmiths** are on shift (or player drops Embers/Hearth Oil into the Central Hearth), connected Beacons gain **Overbright Aura (+2 tiles radius, +15% nearby tower damage, blocks Blood Moon fog creep)**. Losing fuel merely drops Overbright back to baseline—rewarding economy without cruel punishment.

---

### 1.3 Minute 1 to Hour 10+ Progression Curve

| Phase & Playtime | Player Identity | Island State & Map Scale | Key Milestones & Emotional Beats | Mechanical Unlocks |
| :--- | :--- | :--- | :--- | :--- |
| **Act I: The First Ember** *(Min 1 – 20; Days 1–3)* | **Cabin Caretaker** | `~5% → 15%` reclaimed. Cozy `11-tile` pine clearing around Cabin, surrounded by mysterious mist; first Shrine silhouette glows nearby. | **Minute 1 Hook:** Instant ripe Cinder Pumpkin harvest + pet **Bramble the Black Cat** on porch + stoke Cabin Hearth. **Day 1 Night:** Gentle 1-lane north mist wave teaches Candle Turret + Hearth Sparks. **Day 2:** Place first Hearth Beacon into the fog → terrain blooms into golden Pumpkin Patch Hollow → rescue **Barnaby the Woodcutter**! | Cabin T1→T2, Basic Farming (`0⚡`), Hearth Beacon, Candle Turret, Briar Fence, First Villager & Cottage, Job Assignment UI. |
| **Act II: The Lantern Village** *(Min 20 – 90; Days 4–10)* | **Village Founder** | `15% → 45%` reclaimed. Pine Woods, Pumpkin Patch Hollow, and first edge of Saltmarsh or Graveyard open. 4–7 villagers, 2–3 pets. | **Delegation Clicks In:** Barnaby chops timber, Pippa farms pumpkins, **Gideon the Tinker** auto-repairs walls every dawn! Build the **Hearth Tavern & Bakery** → first **Lantern Night** social gathering with cute speech bubbles. Rescue **Wisp the Ghost Pup** & **Poe the Raven**. | Tier 2 Workplaces (Lumber Mill, Mason's Yard, Apothecary, Bakery), Lantern Spire, Jack-o'-Cannon, Bramble Snare, Town Coziness Stars (1–3★), Ferry Arrivals. |
| **Act III: The Reclaiming Township** *(Hr 1.5 – 5; Days 11–25)* | **Township Mayor** | `45% → 90%` reclaimed. All 6 inland biomes pierced (Cinder Orchard, Moonlit Graveyard, Obsidian Crags, Haunted Shoals). 8–14 villagers, 5–6 pets. | **Grand District Design:** Dedicated farming meadows, cliffside quarry district, bustling cobbled town square, perimeter wall rings with **Night Watch Constables** patrolling by lantern-light. Villagers reach 3–5 Hearts, become Best Friends/Hearthmates, and unlock unique town perks. First **Harvest Moon** & **Blood Moon** events! | Cabin T3→T4 (*Hearth Sanctuary*), Lantern Workshop, Witchstone Upgrades, Salt-Bell Ward, Guard Posts, Pet Nooks, District Cozy Combos, All 6 Biome Shrines. |
| **Act IV: Sovereign Halloween Isle** *(Hr 5 – 10+; Day 26+)* | **Island Architect** | `95% → 100%` reclaimed! Whole procedural island (`80×80` default) cleared to the ocean beaches. 14–18 villagers, full pet sanctuary. | **Climax:** Restore the **Grand Harbor Lighthouse** on Haunted Shoals → dramatic island-wide dawn wave banishes Ancient Miasma forever! **Post-Reclamation Choice:** Switch freely between **Peaceful Eternal Autumn** (pure cozy sandbox decorating, festivals, maxing relationships) OR **Coastal Fog Raids & Eternal Moon Nights** (defending your scenic coastal piers & festival town against sea-fog armadas for prestige trophies & rare decor!). | Grand Lighthouse, Festival Plaza, Terraforming Paths & Bridges, Rare Festival Props, Endless Moon Modifiers, Photo/HUD-Off Mode. |

---

## 2. Procedural Halloween Island & 7 Distinct Biomes

### 2.1 Island Topology & Procedural Guarantees

To pair seamlessly with chunked rendering (`16×16` tile chunks) and concentric difficulty pacing, the default island is **`80×80` tiles** (`6,400` tiles; with World Size options: `64×64` Cozy Cove, `80×80` Standard Isle, `96×96` Grand Archipelago).

- **Macro Shape:** Organic island silhouette carved by low-frequency radial noise surrounded on all sides by a `6–10 tile` ring of navigable/animated **`abyssal_ocean`** water (where Night Sea-Fog spawns and drifts ashore).
- **Concentric + Climate Placement:**
  - **Ring 0 (`r <= 11` from island heart):** Guaranteed **`whispering_pine_woods`** Cabin clearing with flat buildable ground, Cabin footprint (`3×3`), porch spot for Bramble, starter pumpkin plot (`2×2`), and accessible starter trees/rocks.
  - **Ring 1 (`r = 12..24`):** Guaranteed adjacency to **`pumpkin_patch_hollow`** (south/east warm fertile arc) and **`misty_saltmarsh`** (west/low-moisture basin) so early farming & alchemy progression is never RNG-locked.
  - **Ring 2 (`r = 22..34`):** Procedural sector allocation across **`moonlit_graveyard`**, **`cinder_orchard`**, and **`obsidian_crags`** driven by elevation & spookiness noise with guaranteed minimum tile quotas (`>= 180 tiles` each).
  - **Ring 3 (Outer Coastal Fringe):** **`haunted_shoals`** beaches, tidepools, sea-cliffs, driftwood coves, and a guaranteed **Old Ferry Pier** + **Sunken Lighthouse Cape** touching `abyssal_ocean`.
- **Connectivity Invariant:** Flood-fill verification ensures every Biome Shrine, Ferry Pier, and Lighthouse Cape has at least two traversable land paths back to the Cabin clearing without requiring water traversal.

### 2.2 Master Biome Data Table (Engineer-Ready)

| Biome ID | Display Name | Ring / Elevation / Moisture | Reclaimed Palette (Ground / Accent / Foliage) | Fog-Shrouded Palette | Native Flora & Terrain Props | Unique Resources & Biome Crops | Signature Shrine / Landmark | Ambient Audio & VFX |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `abyssal_ocean` | **Abyssal Sea** *(Border)* | Outer Rim / Elev `< 0.18` / Wet | `#121826` / `#1E2B42` / `#3A5472` (moonlit ripples) | `#0B0F1A` / `#263547` (thick sea-fog bank) | Sea stacks, bobbing buoys, distant ghost-ship silhouettes | *(Non-buildable except Pier tiles; source of Night Sea-Fog)* | **Distant Foghorn Buoy** (audibly warns Dusk tide) | Rolling surf, distant foghorn at Dusk, drifting sea-mist ribbons |
| `whispering_pine_woods` | **Whispering Pine Woods** *(Cabin Start)* | Ring 0 / Elev `0.45–0.65` / Med | `#3D4A35` (moss turf) / `#B86B35` (fallen needles) / `#2B3D2C` (pines) | `#23282E` / `#3D444E` | Tall crooked pines, glowing bracket mushrooms, hollow stumps, fern rings | **Timber**, **Kindling**, wild **Forest Shrooms** | **Hollow Hearth Stump** *(Starter Shrine — lowers Hearth decay & yields dawn Timber)* | Gentle wind in pines, owls, fireplace crackle, warm fireflies |
| `pumpkin_patch_hollow` | **Pumpkin Patch Hollow** *(Amber Meadow)* | Ring 1 / Elev `0.35–0.55` / Med-High | `#5C542B` (amber loam) / `#D97A2B` (marigold) / `#C95B2A` (autumn maples) | `#2C2B2E` / `#4A474F` | Rich tilled loam (`+25%` crop growth speed!), giant wild gourd vines, hay bales, scarecrow posts | **Cinder Pumpkin**, **Bone Turnip**, **Golden Straw** | **Sun-Gourd Scarecrow Shrine** *(Rescues Farmer; blesses island crop yields +15%)* | Warm cricket chorus, rustling cornstalks, floating golden autumn leaves |
| `misty_saltmarsh` | **Misty Saltmarsh** *(Bog of Will-o'-Wisps)* | Ring 1–2 / Elev `0.22–0.36` / High | `#2E4742` (peat moss) / `#4DD4B0` (wisp teal) / `#3B5949` (weeping willows) | `#1B262B` / `#334A4E` | Cypress knees, shallow lily bogs, glowing lantern-reeds, mossy stepping stones | **Wisp Berry**, **Bog Peat** *(rich Hearth fuel)*, **Glow-Reeds** | **Forgotten Wishing Well** *(Waters dry crops daily & rescues Pip the Moss Toad)* | Soft frog croaks, bubbling marsh pools, drifting teal will-o'-wisps |
| `moonlit_graveyard` | **Moonlit Graveyard** *(Whispering Cairn)* | Ring 2 / Elev `0.40–0.62` / Low-Med | `#363A47` (silver turf) / `#9D8CE8` (spectral violet) / `#4D455E` (twisted yews) | `#1D1F29` / `#383A4A` | Crooked mossy headstones, wrought-iron gates, spirit-blooms, stone cairns | **Moonbloom**, **Spectral Dust** *(Ward crafting)*, **Cut Stone** | **Ancient Runed Waystone** *(Rescues Wisp the Ghost Pup & Archivist; +15% global Ember drops)* | Soft windchimes, cozy spectral hums, floating lavender spirit motes |
| `cinder_orchard` | **Cinder Orchard** *(Haunted Briarwood)* | Ring 2 / Elev `0.48–0.70` / Med | `#4F3331` (crimson leaf-floor) / `#E85D3F` (ember blossom) / `#6E2C2B` (scarlet apple trees) | `#282026` / `#4A3942` | Twisted cinder-apple trees, crimson bramble hedges, glowing sap trunks, cider barrels | **Cinder Apple** *(new Rev 3.0 crop/forage)*, **Briar Thorns**, **Spiced Timber** | **Cinder Press Arbor** *(Rescues Baker/Innkeeper & Ember the Pumpkin Fox; boosts Cider/Bakery morale)* | Crackling dry leaves, orchard breeze, drifting ember-petals |
| `obsidian_crags` | **Obsidian Basalt Crags** *(Witchstone Ridge)* | Ring 2–3 / Elev `0.68–0.92` / Low | `#36333D` (basalt slate) / `#B85CFF` (witchstone veins) / `#544F61` (lichen boulders) | `#1A1921` / `#373342` | Hexagonal basalt pillars, glowing purple Witchstone geodes, wind-carved arches, quarry shelves | **Cut Stone**, **Saltstone**, **Witchstone Shards** *(Tier 3–4 upgrades & spires)* | **Witchstone Bell-Tower** *(Rescues Stone Mason & Pipistrelle the Moon Bat; unlocks Tier 3–4 defenses)* | Crisp highland wind, resonant crystal chimes, purple aurora shimmer |
| `haunted_shoals` | **Haunted Shoals** *(Foggy Shoreline & Pier)* | Ring 3 / Elev `0.18–0.28` / Coastal | `#4E4A42` (pebble sand) / `#6BD6D1` (sea-foam glow) / `#695645` (driftwood) | `#1F272E` / `#3A4954` | Wet pebble beaches, salt-crusted piers, tidepools, shipwrecks, sea-glass clusters | **Driftwood Timber**, **Sea Salt** *(Salt-Bell Wards)*, **Tide Pearls** *(luxury gifts)* | **Old Ferry Pier** *(Villager arrival hub)* & **Grand Harbor Lighthouse** *(Final Reclamation Climax!)* | Gentle lap of waves, creaking pier timber, gull calls, lighthouse beam sweep |

---

## 3. Halloween Town Jobs, Buildings, Resources & Cozy Economy

### 3.1 Streamlined Cozy Resource Architecture

Following *Thronefall* and *Animal Crossing* minimalism, the **Top HUD displays only 5 crisp core resources** (`Timber`, `Stone`, `Embers`, `Harvest/Food`, `Witchstone`) so players never feel buried in spreadsheets. Individual crops, spices, and brews live inside the clean **Pantry & Apothecary** popover and feed automatic recipes cleanly.

| Resource ID | Icon & Name | Primary Sources | Core Sinks | HUD Tier |
| :--- | :--- | :--- | :--- | :--- |
| `timber` | 🪵 **Timber** | Clearing trees, **Woodcutter**, Driftwood | Cottages, Workplaces, Fences, Hearth Fuel, Repairs | Top HUD (Primary) |
| `stone` | 🪨 **Cut Stone** | Clearing boulders, **Stone Mason**, Graveyard/Crags | Foundations, Walls, Towers, Masonry Upgrades, Lighthouse | Top HUD (Primary) |
| `embers` | ✨ **Embers** | Crop harvests, Night wave clears, Lanternsmiths, Shrine blessings | Recruits, Upgrades, Research, Beacon Overbright, Festival Props | Top HUD (Primary) |
| `provisions` | 🎃 **Provisions** *(Pantry Pool)* | All 6 harvested crops & **Baker** goods | Villager daily warmth/morale meals, Brewing, Gifting, Festival Feasts | Top HUD (Primary) |
| `witchstone` | 🔮 **Witchstone** | **Obsidian Crags** mining, **Moonblooms**, Shrine quests | Lantern Spires, Salt-Bell Wards, Tier 3–4 Upgrades, Grand Lighthouse | Top HUD (Appears once Crags/Tier 2 reached) |
| `coziness` | 🏮 **Town Coziness** *(Rating 0–5★)* | Decor props, lit paths, upgraded homes, high villager morale, pet happiness | Attracts Ferry Villagers, multiplies Ember & harvest yields, unlocks Festival Tiers | Top HUD (Star Badge) |

### 3.2 Halloween Crops & Foraged Harvests (6 Varieties)

| Crop ID | Name | Unlock Biome | Growth Days | Base Yield | Sell / Ember Value | Culinary / Alchemy Role |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `cinder_pumpkin` | **Cinder Pumpkin** | Starter / Pumpkin Hollow | 2 Days | 2 Provisions + 8 ✨ | 8 ✨ | Core food, **Pumpkin Spice Cider**, Jack-o'-Cannon ammo boost |
| `wisp_berry` | **Wisp Berry** *(Ghostberry)* | Starter / Misty Saltmarsh | 2 Days | 2 Provisions + 10 ✨ | 10 ✨ | **Ghostberry Jam** (heals Spooked mood), favorite gift of many villagers |
| `bone_turnip` | **Bone Turnip** | Pumpkin Patch Hollow | 1 Day *(Fast)* | 2 Provisions + 6 ✨ | 6 ✨ | Quick early food & **Harvest Stew** for Tavern nights |
| `moonbloom` | **Moonbloom** | Moonlit Graveyard | 3 Days *(Night-glows)* | 1 Provision + 22 ✨ + 1 Spectral Dust | 22 ✨ | **Warding Incense**, Ward Crystals, high-value luxury gift |
| `cinder_apple` | **Cinder Apple** *(Orchard Tree)* | Cinder Orchard | Perennial *(Yields every 2 days)* | 3 Provisions + 14 ✨ | 14 ✨ | **Spiced Cider Pie**, fuels Hearth Warmth passively when baked |
| `salt_lavender` | **Salt Lavender** | Haunted Shoals | 2 Days | 1 Provision + 16 ✨ + 1 Sea Salt | 16 ✨ | **Sea-Ward Sachet** (slows coastal fog creep), calming villager tea |

### 3.3 Crafted Cozy Goods & Wards (Apothecary & Bakery)

| Recipe ID | Name | Station | Inputs | Effect & Usage |
| :--- | :--- | :--- | :--- | :--- |
| `pumpkin_cider` | **Pumpkin Spice Cider** | Cabin / Bakery | 2 Cinder Pumpkin + 1 Cinder Apple | Town Toast: `+15` Morale to all villagers & `+25` Hearth Warmth for 1 day. |
| `ghostberry_jam` | **Ghostberry Jam** | Cabin / Bakery | 2 Wisp Berry + 1 Bone Turnip | Instantly clears **Spooked** status, restores villager energy, `+25` Gift Friendship! |
| `warding_incense` | **Warding Incense** | Apothecary | 1 Moonbloom + 1 Salt Lavender | Night Buff: All perimeter Beacons gain **Overbright (+2 radius)** and fog-beasts move `-15%` slower tonight. |
| `hearth_oil` | **Bog-Peat Hearth Oil** | Apothecary | 3 Timber + 1 Wisp Berry | Auto-fuels Cabin Hearth & nearby Lantern Spires for 2 full nights (`+40` Warmth). |
| `ward_crystal` | **Ward Crystal** | Lantern Workshop | 1 Witchstone + 1 Moonbloom | Required to cleanse high-tier Biome Shrines & upgrade Lantern Spires / Salt-Bell Wards to Tier 3. |
| `harvest_feast` | **All Hallows' Feast** | Hearth Tavern | 2 Cinder Pumpkin + 2 Cinder Apple + 2 Bone Turnip | Triggers a **Lantern Festival** at Dusk: `+30%` friendship gain across town & bonus Ferry visitor! |

### 3.4 The 8 Halloween Town Jobs (Engineer-Ready Registry)

Every villager can be assigned to any unlocked job with **1 click** (or auto-matched to their **Preferred Job** for a `+20%` Passion Bonus and happy whistle animation!).

| Job ID | Display Title | Workplace Building | Shift Schedule | Primary Output / Shift | Autonomous Town Duty | Preferred Trait Synergy |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `woodcutter` | **Woodcutter** | Lumber Mill | Day (08:00–17:30) | `+8🪵 Timber`, `+2 Kindling` | Chops player-flagged trees, clears brambles, delivers Hearth logs to Cabin. | *Sturdy*, *Outdoorsy* |
| `pumpkin_farmer` | **Pumpkin Farmer** | Farmstead / Patch | Day (08:00–17:30) | Tends up to `12` crop tiles | Automatically plants preferred seeds, waters dry loam, harvests ripe crops into Pantry. | *Green Thumb*, *Early Bird* |
| `stone_mason` | **Stone Mason** | Mason's Yard | Day (08:00–17:30) | `+6🪨 Stone`, `+1🔮 Witchstone` *(T2+)* | Quarries boulders/basalt veins, reinforces adjacent walls (`+15%` max HP aura). | *Steadfast*, *Methodical* |
| `tinker_carpenter` | **Tinker & Carpenter** | Tinker's Shed | Day + Dusk Prep | Builds queued plots `2×` faster | **Auto-Repairs** all damaged walls, turrets, cottages & ruins every Dawn & Dusk! Handles building upgrades. | *Inventive*, *Helpful* |
| `apothecary` | **Apothecary** | Apothecary Hut | Day (08:00–17:30) | Crafts `1–2` queued Brews/Incense | Automatically brews Hearth Oil & Warding Incense when Pantry ingredients exist; heals Spooked villagers. | *Witchy*, *Curious* |
| `lanternsmith` | **Lanternsmith** | Lantern Workshop | Day + Dusk Ritual | `+12✨ Embers`, `1 Ward Crystal` *(T2+)* | Fuels Beacons & Lantern Spires to **Overbright** (`+2` fog push radius), extends Safe Haven light strength. | *Bright-Eyed*, *Focused* |
| `night_watch` | **Night Watch Constable** | Watchpost / Barracks | **Night Shift** (17:30–06:00; sleeps 07:00–13:00) | Patrols perimeter & mans towers | Mans nearest defense tower (`+35%` fire rate), slows nearby fog-beasts with lantern sweep, sounds early fog warning! | *Brave*, *Night Owl* |
| `baker_innkeeper` | **Baker & Innkeeper** | Bakery / Hearth Tavern | Day + Evening Social | `+6🎃 Provisions`, `+15 Town Coziness` | Bakes daily treats into Pantry, hosts **Midday Lunches & Lantern Nights**, passively boosts town morale `+10`/day. | *Warmhearted*, *Chatty* |

### 3.5 Comprehensive Buildings & Props Registry (Engineer-Ready)

Organized into the **5 Build Palette Categories** used in the UI (`homes`, `workplaces`, `defense_fog`, `civic`, `decor`).

| Building ID | Name | Category | Size | Unlock Tier | Build Cost | Max HP | Coziness | Fog Push Radius | Capacity / Output / Special Mechanic | Upgrade Path |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `cabin_hearth` | **Player's Cabin Hearth** | `civic` | `3×3` | Start | Pre-built | 250→600 | +20→+60 | `11 → 14 → 17 → 20` | Central Safe Haven anchor, Kitchen, Hearth Warmth & Sparks hub. | T1 *Drafty Shanty* → T2 *Lantern Cottage* → T3 *Witchwood Manor* → T4 *Hearth Sanctuary* |
| `cozy_cottage` | **Crooked Cottage** | `homes` | `2×2` | Tier 0 | `12🪵 4🪨` | 120 | +8 | `3` *(warm window)* | Houses **2 Villagers**; shelters residents at night (`+10` Rest). | T2 *Stone-Hearth Cottage* (Houses 3, `+14` Coziness) |
| `autumn_townhouse` | **Lantern Townhouse** | `homes` | `2×3` | Tier 2 | `24🪵 18🪨 25✨` | 200 | +18 | `4` | Houses **4 Villagers**; grants Neighbor Bond speed `+20%`. | T2 *Gabled Manor* (Houses 5, `+28` Coziness) |
| `pet_nook` | **Cozy Pet Nook** | `homes` | `1×1` | Tier 1 | `8🪵 10✨` | 80 | +10 | `2` | Houses/cares for up to **3 Pets**; auto-pets & feeds daily (zero chore fatigue!), boosts pet perk radius `+25%`. | T2 *Sanctuary Den* (All 6 pets, `+18` Coziness) |
| `lumber_mill` | **Whispering Lumber Mill** | `workplaces` | `2×2` | Tier 1 | `14🪵 6🪨` | 140 | +4 | `2` | Assigns **2 Woodcutters**; auto-replants pine saplings so woods never go bald! | T2 *Sawmill* (`+35%` Timber output, 3 slots) |
| `farmstead_shed` | **Pumpkin Farmstead** | `workplaces` | `2×2` | Tier 1 | `12🪵 6🪨 10✨` | 130 | +6 | `2` | Assigns **2 Pumpkin Farmers**; defines a `7×7` auto-tended farming zone around shed. | T2 *Glass Greenhouse* (grows crops `25%` faster even on foggy nights) |
| `masons_yard` | **Stone Mason's Yard** | `workplaces` | `2×2` | Tier 1 | `14🪵 10🪨` | 180 | +4 | `2` | Assigns **2 Stone Masons**; extracts Cut Stone & Witchstone from nearby crags/boulders. | T2 *Witchstone Foundry* (`+1` Witchstone/shift) |
| `tinkers_shed` | **Tinker & Carpenter Shed** | `workplaces` | `2×2` | Tier 1 | `16🪵 8🪨 15✨` | 160 | +6 | `2` | Assigns **2 Tinkers**; unlocks **Auto-Repair Sweep** across a `18-tile` radius (island-wide at T2!). | T2 *Master Workshop* (Island-wide auto-repair, `-25%` repair cost) |
| `apothecary_hut` | **Witch's Apothecary** | `workplaces` | `2×2` | Tier 2 | `18🪵 12🪨 25✨` | 140 | +12 | `3` | Assigns **2 Apothecaries**; auto-brews Cider, Jam, Hearth Oil & Warding Incense. | T2 *Grand Conservatory* (`25%` chance double brew) |
| `lantern_workshop` | **Lanternsmith Workshop** | `workplaces` | `2×2` | Tier 2 | `20🪵 14🪨 30✨ 2🔮` | 160 | +14 | `4` | Assigns **2 Lanternsmiths**; crafts Ward Crystals & keeps Beacons **Overbright**. | T2 *Astral Glassworks* (`+1` fog radius on all Beacons island-wide) |
| `hearth_bakery` | **Hearth Bakery & Tavern** | `workplaces` | `3×2` | Tier 2 | `26🪵 16🪨 35✨` | 200 | +24 | `5` | Assigns **2 Bakers/Innkeepers**; **Social Hub** for Midday Lunch & weekly **Lantern Nights**! | T2 *The Pumpkin & Pipe Inn* (`+40` Coziness, +20% bond rate) |
| `watchpost` | **Constable Watchpost** | `defense_fog` | `2×2` | Tier 2 | `16🪵 14🪨 20✨` | 220 | +6 | `4` | Assigns **2 Night Watch Constables**; patrol outer beacons & man nearby towers (`+35%` fire rate). | T2 *Township Watchtower* (3 Constables, reveals hidden fog-beasts) |
| `hearth_beacon` | **Hearth Beacon** *(Fog-Pusher)* | `defense_fog` | `1×1` | Tier 0 | `8🪵 6🪨 12✨` | 110 | +6 | **`8`** *(10 Overbright)* | **Primary Fog-Reclaimer!** Daisy-chains from Safe Haven to permanently clear Ancient Miasma & hold back Sea-Fog. | T2 *Great Brazier* (`11` radius, `+10%` nearby tower damage) |
| `lantern_spire` | **Lantern Spire** | `defense_fog` | `1×1` | Tier 2 | `10🪵 12🪨 30✨ 2🔮` | 160 | +10 | **`11`** *(13 Overbright)* | Long-range fog-reclaimer + fires searing **Sunbeam Bolts** at fog-beasts (anti-air & reveals stealth). | T2 *Solar Spire* (Chains beam to 2 enemies, `13` radius) |
| `candle_turret` | **Candle Turret** | `defense_fog` | `1×1` | Tier 0 | `6🪵 4🪨 10✨` | 100 | +3 | `3` | Fast, reliable single-target wax-fire bolts; supports `Closest / Strongest / Fastest` targeting. | T2 *Candelabra Turret* (Triple volley, +range) |
| `jack_o_cannon` | **Jack-o'-Cannon** | `defense_fog` | `1×1` | Tier 1 | `10🪵 10🪨 22✨` | 140 | +5 | `3` | Lobbed flaming pumpkin mortar dealing heavy **AoE splash** to fog-beast swarms. | T2 *Cinder Mortar* (Leaves burning ember patch for 3s) |
| `bramble_snare` | **Bramble Snare** | `defense_fog` | `1×1` | Tier 1 | `8🪵 12✨` | 90 | +2 | `1` | Ground trap tile: thorns slow passing fog-beasts by `45%` and deal bleed damage; villagers walk over freely. | T2 *Witch-Briar Patch* (60% slow + roots fast hounds briefly) |
| `salt_bell_ward` | **Salt-Bell Ward** | `defense_fog` | `1×1` | Tier 2 | `8🪵 14🪨 28✨ 2🔮` | 150 | +8 | `6` | Periodic sonic sea-salt chime: knocks back fog-beasts, pushes creeping Sea-Fog tendrils back, strips banshee shields! | T2 *Resonant Carillon* (Wide stun pulse + heals nearby walls) |
| `briar_wall` | **Briar / Iron Fence** | `defense_fog` | `1×1` | Tier 0 | `3🪵 2🪨` | 140 | +1 | `0` | Funneling perimeter barrier (auto-tiles into neat fences & gates for villagers!). | T2 *Spiked Wrought-Iron Wall* (300 HP, reflects thorn damage) |
| `cobble_path` | **Cobblestone Path** | `decor` | `1×1` | Tier 0 | `1🪨` | — | +0.5 | `0` | Villagers walk `+30%` faster on paths! Auto-tiles seamlessly around squares and doors. | T2 *Lantern-Edged Flagstone* (`+40%` speed, soft glow) |
| `pumpkin_lamp` | **Jack-o'-Lantern Post** | `decor` | `1×1` | Tier 0 | `2🪵 4✨` | 40 | +3 | `4` | Cozy street illumination along paths; prevents dark pockets inside town. | T2 *Wrought-Iron Pumpkin Lamp* (+5 Coziness, `5` radius) |
| `autumn_bench` | **Carved Bench** | `decor` | `1×1` | Tier 1 | `4🪵 5✨` | 50 | +4 | `0` | **Functional Prop:** Villagers sit here during Midday Break & chat, boosting Villager↔Villager bond rate `+25%`! | — |
| `festival_banner` | **Harvest Banner & Bunting** | `decor` | `1×1` | Tier 1 | `3🪵 8✨` | 40 | +6 | `1` | Festive Halloween charm; 4+ banners near Tavern unlock **Festive Square** (`+10` global Morale). | — |
| `grand_lighthouse` | **Grand Harbor Lighthouse** | `civic` | `3×3` | Tier 5 *(Climax)* | `80🪵 80🪨 200✨ 12🔮` | 1000 | +100 | **Full Island** | Restored on Haunted Shoals Cape. Banishes remaining Ancient Miasma, sweeps rotating golden beam over ocean, unlocks Endgame Modes! | — |

---

## 4. Villagers: Homes, Schedules, Relationships & Life-Sim Soul

### 4.1 Recruitment & Town Growth (Dual-Path)
Players grow their township through two mutually reinforcing cozy loops:
1. **Fog-Bound Rescues (6 Signature Islanders):** Cleansing each of the 6 Biome Shrines reveals a charming Halloween villager who was sheltering beneath its fading lantern (e.g., Barnaby inside the Hollow Hearth Stump, Pippa at the Sun-Gourd Shrine, Maren at the Runed Waystone). They immediately join the town with a mini celebration!
2. **Ferry & Trail Newcomers (Up to 18 Total Villagers):** Once the **Old Ferry Pier** is reclaimed (or via forest trail in Tier 1–2), new villagers arrive at Dawn whenever:
   - `Available Home Beds > Current Villagers`, **AND**
   - `Town Coziness Rating >= Next Milestone` (e.g., 25 / 60 / 110 / 180 / 260 / 360 Coziness).
   - Just like *Animal Crossing* / *Littlewood*, newcomers visit the Hearth Tavern or Pier first with a charming preview bubble so the player can **Welcome Them In** with one click!

### 4.2 Legible Daily Circadian Schedule

All villagers run on a clean, readable **6-block Circadian Wheel** (`00:00–24:00` mapped onto the Day/Dusk/Night cycle), with an alternate **Night Watch Shift** so constables are rested when twilight falls:

```mermaid
stateDiagram-v2
    [*] --> DawnWake: 06:00 Dawn Chime
    DawnWake --> MorningShift: 08:00 Breakfast & Pet Greet
    MorningShift --> MiddaySocial: 12:00 Lunch Bell (Tavern / Benches)
    MiddaySocial --> AfternoonShift: 14:00 Back to Station
    AfternoonShift --> DuskRitual: 17:30 Lantern Bell (Pack Up / Repair)
    DuskRitual --> NightShelter: 19:30 Sea-Fog Rolls In (Civilians Indoors)
    DuskRitual --> NightPatrol: 19:30 Sea-Fog Rolls In (Night Watch On Duty)
    NightShelter --> DawnWake: 06:00 Rested
    NightPatrol --> MorningSleep: 06:00 Watch Relieved (Sleeps 07:00-13:00)
    MorningSleep --> AfternoonShift: 13:00 Patrol Prep & Social
```

- **Weekly Lantern Night at the Hearth Tavern (Every 4th Dusk, Non-FOMO):** Inspired by *Fields of Mistria*, every 4th day (e.g. Days 4, 8, 12…) triggers a cozy pre-dusk **Lantern Night** if a Bakery/Tavern exists. Villagers cluster into playful social groups (ghost-story circle, cider tasting, pumpkin carving, tabletop dice), sparking `2×` Villager↔Villager relationship gains and unique overhead micro-banter. If the player is busy defending or building, the special conversation milestone queues gently for the next gathering—**zero FOMO**.

### 4.3 Two-Dimensional Relationship System

#### A. Player ↔ Villager Friendship (5 Hearts)
- **Actions:** Daily Chat (`+8 pts`), Favorite Gift (`+25 pts`), Liked Gift (`+12 pts`), Completing a Cozy Favor (`+30 pts`), Assigning Preferred Job (`+4/day`), Living in High-Coziness Cottage (`+3/day`).
- **Tiers & Payoffs:**
  - ♥ **1 Heart (Neighbor):** Unlocks Favorite Gift hint & custom greeting lines.
  - ♥♥ **2 Hearts (Friend):** `+10%` personal job speed; shares island lore rumor pointing toward a hidden shrine or pet.
  - ♥♥♥ **3 Hearts (Close Friend):** Unlocks **Signature Town Perk** (e.g., Barnaby grants `-10%` Timber build cost; Gideon increases auto-repair speed `+25%`).
  - ♥♥♥♥ **4 Hearts (Confidant):** Gifts the player a unique **Decorative Blueprint** (e.g., Carved Owl Totem, Witch's Herb Arch).
  - ♥♥♥♥♥ **5 Hearts (Hearthkin):** Max `+25%` job efficiency, immune to **Spooked** panic at night, celebrates player at Festivals with custom golden cottage wreath!

#### B. Villager ↔ Villager Horizontal Bonds (Living Community)
- Every pair of villagers holds a dynamic affinity (`-20` to `+100`) evolving through:
  - **Shared Midday Breaks & Benches** (`+4`), **Shared Workplace** (`+3/day`), **Neighboring Cottages within 5 tiles** (`+3/day`), **Lantern Nights** (`+8`), and **Trait Compatibility** (e.g., *Chatty + Warmhearted* bond `1.5×` faster; *Grumpy + Chatty* start playfully prickly before warming up!).
- **Bond Tiers:** `Acquaintance` → `Work Buddy (25+)` → `Good Friend (55+)` → `Best Friend / Hearthmate (85+)`.
- **Visible Without Text Clutter:** When two villagers cross paths or share a bench, tiny expressive **Icon Speech Bubbles** pop above them (☕ Cider Chat, 🎃 Gourd Talk, 👻 Ghost Story, 🎵 Humming, 💛 Bond Up, 💢 Mild Grumble).
- **Systemic Rewards:**
  - Working within `6 tiles` of a Friend grants **"Good Company" (`+15%` speed & `+8` Morale)**.
  - Friends automatically visit and cheer up a **Spooked** villager at Dawn.
  - High-bond Best Friends/Hearthmates ask if they can share a Upgraded Cottage, freeing beds and emitting bonus Town Coziness (`+6`).

### 4.4 Curated Starter & Archetype Villager Roster (12 Distinct Personalities)

| Villager ID | Name & Whimsical Persona | Visual Archetype | Preferred Job | Personality Traits | Favorite Gift | Arrival Trigger | 3-Heart Town Perk |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `barnaby_oak` | **Barnaby Bough** *(Gentle flannel lumberjack with mossy beard)* | Cozy Woodsman | `woodcutter` | *Sturdy*, *Warmhearted* | `pumpkin_cider` | Rescue: Hollow Hearth Stump (Day 2) | **Seasoned Timber:** `-10%` Timber cost on all buildings. |
| `pippa_gourd` | **Pippa Patch** *(Brim-hatted pumpkin witch who talks to sprouts)* | Harvest Witch | `pumpkin_farmer` | *Green Thumb*, *Early Bird* | `cinder_pumpkin` | Rescue: Sun-Gourd Shrine | **Bountiful Vines:** `+15%` double-harvest chance island-wide. |
| `gideon_cog` | **Gideon Brasswick** *(Goggle-wearing lantern tinker & carpenter)* | Clockwork Tinker | `tinker_carpenter` | *Inventive*, *Helpful* | `bone_turnip` | Town Coziness `25` + Free Bed | **Swift Mending:** Auto-repairs cost `-25%` materials and finish `30%` faster. |
| `maren_wisp` | **Maren Quill** *(Spectacled ghost-historian in lavender cloak)* | Graveyard Archivist | `lanternsmith` | *Curious*, *Bright-Eyed* | `moonbloom` | Rescue: Ancient Runed Waystone | **Clear Sight:** All Hearth Beacons gain `+1` permanent fog-push radius. |
| `bram_hearth` | **Bram Crumb** *(Jolly round baker dusted in cinnamon flour)* | Autumn Baker | `baker_innkeeper` | *Warmhearted*, *Chatty* | `cinder_apple` | Rescue: Cinder Press Arbor | **Warm Oven Aroma:** Cabin Hearth loses `20%` less warmth each night. |
| `vesper_thorn` | **Vesper Thorne** *(Dry-witted apothecary with bubbling satchel)* | Swamp Alchemist | `apothecary` | *Witchy*, *Methodical* | `wisp_berry` | Rescue: Forgotten Wishing Well | **Potent Brews:** Incense & Cider buffs last `1` extra day/night. |
| `corvus_watch` | **Constable Corvus** *(Tall cape-draped raven-masked night watchman)* | Lantern Constable | `night_watch` | *Brave*, *Night Owl* | `ghostberry_jam` | Town Coziness `60` + Watchpost/Bed | **Steady Watch:** Towers manned by Night Watch gain `+15%` extra range. |
| `petra_slate` | **Petra Basalt** *(Stoic quarrywoman who carves cute gargoyles)* | Crag Mason | `stone_mason` | *Steadfast*, *Grumpy-Sweet* | `ward_crystal` | Rescue: Witchstone Bell-Tower | **Gargoyle Masonry:** All Walls & Towers gain `+20%` Max HP. |
| `fiona_tide` | **Fiona Saltwind** *(Retired lighthouse keeper in yellow slicker)* | Coastal Mariner | `night_watch` | *Brave*, *Outdoorsy* | `salt_lavender` | Reclaim Old Ferry Pier | **Foghorn Warning:** Sea-Fog enemies move `-10%` slower on Haunted Shoals. |
| `toby_wick` | **Toby Taper** *(Enthusiastic young candle-maker with soot nose)* | Apprentice Chandler | `lanternsmith` | *Chatty*, *Bright-Eyed* | `cinder_pumpkin` | Town Coziness `110` + Free Bed | **Long-Burn Wax:** Candle Turrets fire `+12%` faster globally. |
| `hazel_bramble` | **Hazel Reed** *(Dreamy herb-gardener & toad whisperer)* | Marsh Herbalist | `pumpkin_farmer` | *Green Thumb*, *Curious* | `wisp_berry` | Town Coziness `160` + Free Bed | **Dew-Kissed Loam:** Crops in Marsh/Hollow stay watered for `2` days. |
| `orion_bell` | **Orion Toll** *(Cheerful clockmaker & bell-ringer in velvet vest)* | Festival Artisan | `tinker_carpenter` | *Methodical*, *Warmhearted* | `harvest_feast` | Town Coziness `220` + Free Bed | **Festive Spirit:** Decorative Props grant `+20%` bonus Town Coziness. |

*(Beyond the 12 curated signature villagers, procedural ferry visitors up to 18 pop draw cleanly from these 8 job archetypes + trait pool with whimsical Halloween name tables so large `96×96` islands feel bustling without losing curated depth.)*

### 4.5 Inspectable Character Card Blueprint
Clicking/tapping any villager in the world (or selecting them in the Town Roster) opens a clean, non-blocking **Character Card** in the Right Side-Drawer (Desktop/TV) or Bottom Sheet (Mobile):
- **Header:** Animated portrait sprite, Name + Title, Mood Badge (*Radiant / Cozy / Content / Tired / Spooked*), Current Action Tag (e.g., *"Mending North Wall"*).
- **Quick Assignment Strip:** Home pill (click to jump/reassign) · Job pill (1-click dropdown across all 8 jobs, starred if Preferred!) · Camera Follow toggle (`🎯`).
- **Visual 24h Schedule Ring:** Compact radial dial showing Dawn / Work / Social / Dusk / Night wedges with a live dot on their current phase.
- **Needs & Stats Bars (3 Clean Bars Only):** Warmth · Rest · Social (soft color fill, zero alarming red sirens).
- **Traits & Perks:** 2 trait badges + Heart progress bar (`♥♥♥♡♡`) with next perk tooltip.
- **Relationships Mini-Web:** Player Heart bar + Top 3 Villager Bond chips (avatar + bond icon: 🤝 Buddy / 💛 Best Friend).
- **Footer Actions:** `[💬 Chat]` · `[🎁 Gift]` (opens quick favorite-tagged Pantry strip) · `[🏠 Locate Home]`.

---

## 5. Pets & Companions

### 5.1 The 6 Adoptable Island Pets (Engineer-Ready Registry)

Pets roam freely inside the Safe Haven Perimeter, sleep by glowing Hearths and Pet Nooks, chase autumn leaves and fireflies, alert the player to incoming fog-beasts, and provide charming, tangible town bonuses!

| Pet ID | Name & Species | Unlock Biome / Method | Primary Personality & Idle Behaviors | Active / Town Bonus (1★ → 5★ Scaling) | Favorite Treat |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `bramble_cat` | **Bramble** *(Black Cat with Amber Eyes)* | **Starter** (Cabin Porch, Day 1!) | Naps by Cabin Hearth, stretches on porch, chases fireflies, follows player nearby, arches back & hisses toward first approaching fog wave. | Gifts `1` random seed at Dawn (`2` rare seeds at 4★); boosts Cabin Hearth Warmth retention by `+5% → +15%`. | `cinder_pumpkin` / Fish Treat |
| `wisp_pup` | **Wisp** *(Translucent Spectral Hound Pup)* | **Moonlit Graveyard** (Cleanse Runed Waystone & pet with Bone Turnip) | Zoomies around town square, accompanies **Night Watch** on dusk patrol, barks directional spectral ping (`!`) before night wave spawns. | **Spectral Bark:** Slows fog-beasts within `5 tiles` by `20% → 35%` and reveals stealth Mist-Wisps! | `bone_turnip` |
| `poe_raven` | **Poe** *(Velvet Raven with Tiny Brass Bell)* | **Whispering Pine Woods** (Build first Lantern Spire & offer Wisp Berry) | Perches atop Lantern Spires & Cabin roof, caws greetings to Lanternsmiths, swoops over outer fog edge. | **Mist Scout:** Pushes fog-of-war silhouette scouting `+6 → +10 tiles` beyond perimeter, spotting Shrines & dropping `+6 → +15✨` shiny Embers daily! | `wisp_berry` |
| `pip_toad` | **Pip** *(Plump Moss-Backed Toad with Dew Crown)* | **Misty Saltmarsh** (Restore Forgotten Wishing Well) | Hops happily along farm furrows & puddles, croaks softly in rain/dusk, naps under giant pumpkin leaves. | **Dew Hopper:** Passively waters `3 → 8` dry crop tiles every morning and adds `+10% → +20%` Apothecary herb/berry yield! | `salt_lavender` |
| `ember_fox` | **Ember** *(Glowing-Tailed Autumn Pumpkin Fox)* | **Cinder Orchard** (Restore Cinder Press Arbor) | Trots beside villagers on errands, curls into a glowing cinnamon loaf near benches, digs playful leaf piles. | **Hearth Tail:** Emits a moving `4-tile` cozy warmth aura (`+10%` speed to nearby villagers) and forages `1–2` Cinder Apples / Timber daily! | `cinder_apple` |
| `pipistrelle_bat` | **Pipistrelle** *(Velvet Fruit-Sized Moon Bat)* | **Obsidian Crags** (Restore Witchstone Bell-Tower) | Hangs upside down under Cabin eaves by day, flutters playfully around outer Beacons & Night Watch at night. | **Night-Eyes:** Extends tower targeting range by `+8% → +15%` during Night and grants nearby Night Watch immunity to **Spooked**! | `moonbloom` |

### 5.2 Anti-Chore Pet Care Loop
- **Direct Petting:** Clicking/tapping any pet triggers an instant tactile purr/bark/croak, floating heart particles, `+1` daily affection, and immediate delight.
- **Villager Adoration & Pet Nooks:** Once a **Pet Nook** is built, villagers stop by during Midday Breaks to pet and feed companions automatically—preserving daily affection and keeping all pet town perks active effortlessly even when the player has 6 pets and an 18-villager island!

---

## 6. Fog Reclamation Tiers, Enemies & Night Balance

### 6.1 The 6 Island Reclamation Tiers (Progression Backbone)

| Tier | Title | Reclaimed Land % | Shrines Cleansed | Pop Soft Cap | Coziness Target | Key Unlocks & World Transformation |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Tier 0** | **The Lone Clearing** | `4% – 12%` | `0 / 6` | 1–2 | `0` | Cabin T1, Bramble, Starter crops, Hearth Beacon, Candle Turret, Briar Fence. Tight fog wall surrounds woods. |
| **Tier 1** | **Lantern Hamlet** | `12% – 30%` | `1–2 / 6` | 5 | `35` (1★) | Pumpkin Patch Hollow & Saltmarsh open; Lumber Mill, Farmstead, Mason's Yard, Tinker Shed (Auto-Repair!), Pet Nook, Jack-o'-Cannon, Bramble Snare. |
| **Tier 2** | **Whispering Village** | `30% – 55%` | `3 / 6` | 9 | `95` (2★) | Graveyard & Cinder Orchard open; Apothecary, Hearth Bakery & Tavern (**Lantern Nights!**), Lantern Workshop, Lantern Spire, Watchpost, Ferry Pier arrivals. |
| **Tier 3** | **Autumn Township** | `55% – 78%` | `4–5 / 6` | 13 | `185` (3★) | Obsidian Crags & Haunted Shoals reached; Witchstone mining, Salt-Bell Ward, Cabin T3 (*Witchwood Manor*), Tier 2 Workplace upgrades, Harvest Moon events. |
| **Tier 4** | **Hearth Haven** | `78% – 94%` | `6 / 6` | 16 | `300` (4★) | All 6 Biome Shrines active; Cabin T4 (*Hearth Sanctuary*), Island-wide Tinker Master Workshop, all 6 Pets adoptable, Blood Moon challenge available. |
| **Tier 5** | **Sovereign Halloween Isle** | `95% – 100%` | `6 / 6` + **Lighthouse** | 18 | `450+` (5★) | **Grand Harbor Lighthouse Lit!** Ancient Miasma banished shore-to-shore. Unlock **Peaceful Eternal Autumn** toggle, **Coastal Fog Raids**, Festival Plaza, & Photo Mode! |

### 6.2 Nighttime Sea-Fog Enemies (8 Distinct Silhouettes & Counterplay)

All enemies emerge from the creeping **Night Sea-Fog** with distinct color-coded silhouettes (readable even at mobile zoom and for colorblind players via shape + movement gait):

| Enemy ID | Name | First Appearance | Speed / HP / Dmg | Special Fog Behavior | Best Cozy Counterplay | Ember Drop |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `fog_wisp` | **Sea-Mist Wisp** | Night 1 *(All shores)* | Med / Low (`28`) / Low (`6`) | Floats in small clusters along fog lanes; weak to bright light. | **Candle Turret**, Hearth Sparks | `4✨` |
| `driftwood_creeper` | **Driftwood Creeper** | Night 2 *(Shoals/Woods)* | Slow / Med (`65`) / Med (`12`) | Gnaws on outer Briar Fences & Walls to open paths for wisps. | **Jack-o'-Cannon**, Spiked Iron Walls | `7✨` |
| `tidemist_hound` | **Tide-Mist Hound** | Night 4 *(Marsh/Shoals)* | **Fast** / Low-Med (`45`) / Med (`10`) | Sprints ahead of waves to slip past slow mortars toward cottages. | **Bramble Snare**, **Wisp the Ghost Pup**, Candle Turrets (`Fastest`) | `9✨` |
| `pumpkin_shambler` | **Hollow Shambler** | Night 6 *(Patch/Orchard)* | Slow / **High (`145`)** / High (`18`) | Hulking root-gourd brute; absorbs single-target bolts steadily. | **Lantern Spire**, `Strongest` targeting, Night Watch slow | `15✨` |
| `mist_crow` | **Dread Mist-Gull** *(Flying)* | Night 8 *(Coastal/Crags)* | Fast / Low (`38`) / Med (`10`) | Glides **over Briar Walls & Snares**, targeting Beacons & Turrets! | **Lantern Spire** (anti-air), **Candle Turrets**, Hearth Sparks | `11✨` |
| `lantern_snuffer` | **Banshee Snuffer** | Night 10 *(Graveyard/Crags)* | Med / Med (`85`) / Light (`8`) | Emits chill shroud that **dims nearby Beacon radius by 2 tiles** until popped! | **Salt-Bell Ward** (strips shroud & stuns!), **Lantern Spire** | `18✨` |
| `salt_golem` | **Barnacle Siege Golem** | Night 13+ *(Crags/Shoals)* | Very Slow / **Very High (`280`)** / Siege (`30`) | Hurls brine boulders at perimeter towers from mid-range. | **Jack-o'-Cannon** + **Salt-Bell Ward** + Player Hearth Sparks | `28✨` |
| `brine_herald` | **Brine Leviathan Herald** *(Mini-Boss)* | Blood Moon / Coastal Raid Climax | Slow / **Boss (`520`)** / Heavy (`35`) | Surges off the Haunted Shoals trailing live Sea-Fog, spawning Fog Wisps every 6s until banished! | Full perimeter synergy: **Overbright Spires + Salt-Bell + Night Watch + Hearth Pulse** | `75✨ + 2🔮` |

### 6.3 Endless & Post-Reclamation Moon Modifiers

| Modifier ID | Name | Frequency / Trigger | Atmosphere & VFX | Gameplay Twist | Bonus Reward |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `harvest_moon` | **Harvest Moon** | Every 5th Night (Day 5, 10, 15…) | Giant warm golden moon, glowing amber dew on crops. | Crops grow `2×` faster overnight; waves `15%` brisker but drop golden embers. | `+50% ✨ Embers` & guaranteed Rare Seed |
| `sea_squall` | **Misty Sea-Squall** | Tier 2+ Coastal Weather (Forecast 1 day ahead) | Wind-blown teal sea-spray, louder surf & foghorn. | Sea-Fog pushes `1 tile` further inward unless Beacons are Overbright; extra Mist-Gulls. | `+35% ✨` & bonus Driftwood/Sea Salt wash ashore at Dawn |
| `blood_moon` | **Blood Moon Tide** | Every 10th Night (or toggled Post-Reclamation) | Deep crimson horizon, dramatic orchestral chime, glowing red sea-caps. | Multi-directional coastal surge led by a **Brine Herald**; thrilling defensive showcase! | `2× ✨`, `+2🔮 Witchstone`, Prestige Trophy Decor |
| `all_hallows` | **All Hallows' Eve Festival** | Triggered by Player via **Harvest Feast** at Tavern | Floating sky lanterns, festive fiddle music, bunting glows gold. | **Zero Enemy Attack Tonight!** Entire town parades through lit squares, doubling friendships & Coziness! | `2×` Friendship Bonds, `+1` Bonus Ferry Villager |
| `peaceful_autumn` | **Peaceful Eternal Autumn** | Optional Toggle (Anytime in Settings or Post-Lighthouse) | Gentle ocean mist stays strictly offshore; golden perpetual autumn. | Zero night raids; pure cozy island life-sim, farming, building, decorating, and relationships! | Full access to all crops, shrines, pets & decorations |

---

## 7. Cross-Platform UX/UI & Accessibility Architecture

Building directly on Rev 2.0's proven OLED scaling foundation while expanding cleanly to support Township Management (Roster, Jobs, Relationships, Pets, Large Island Minimap):

### 7.1 Zero-Clutter Cozy HUD Principles
1. **Canvas Is Always the Hero:** Never block the center viewport with opaque modal walls. Keep `>= 72%` of the screen unobstructed even on compact landscape phones, and `>= 82%` on desktop/TV.
2. **Contextual Reveal:** Build Palette collapses to a single warm button (`🔨 Build [B]`) during peaceful strolling/tending; Resource Details expand on hover/tap; Wave Forecast ribbon pulses softly only approaching Dusk.
3. **Warm Parchment & Obsidian-OLED Glass Palette:** Translucent smoked-espresso / warm-charcoal glass (`rgba(22, 18, 28, 0.82)` with subtle amber border `#E8A654`) ensures true-black OLED power efficiency, zero glare on 4K TVs, and crisp readability across golden Day and indigo Night.
4. **Diegetic World Signifiers Over Spreadsheets:** Villagers show tiny overhead job/mood/chat icons; damaged buildings emit gentle amber dust wisps; reclaimed fog borders shimmer softly; Beacon placement previews live glowing Safe Haven expansion rings right on the map!

### 7.2 Five-Profile Responsive Layout Matrix

| Device Profile | Resolution / Viewport | Primary Input | HUD Layout & Ergonomics | Minimap & Drawer Behavior | Scaling & Performance Targets |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Desktop Standard** | `1920×1080` – `2560×1440` | Mouse + Keyboard (`WASD`, `1–8`, `B/T/R/M/Space`) | Floating top status bar; bottom centered 5-tab Build Dock; rich `0.15s` hover tooltips + live World Cursor Action Chip. | Collapsible bottom-right interactive Minimap (`M`); non-blocking Right Slide-Over Drawer (`360px`) for Roster/Character Card/Pets/Guide. | `100%–115%` UI scale; 60–120fps; full dynamic lightmaps & fog wisps. |
| **32:9 Super-Ultrawide OLED** | `5120×1440` | Mouse + Keyboard | Edge-to-edge procedural island fills panoramic canvas! All floating HUD pods constrained inside ergonomic **centered `1920px` safe zone** (zero neck strain). | Minimap & Right Drawer anchored to inner `1920px` frame; ambient deep-ocean & mist vistas frame outer OLED wings. | Zero HUD stretching; pixel-burn-in safe subtle glass borders. |
| **4K OLED TV (10-Foot)** | `3840×2160` | **Gamepad** (D-pad / Sticks / Radial Wheel) or Couch Mouse | Automatic **`160%` UI Scale** (`>= 24px` effective font), `5%` TV overscan safe margins, high-contrast warm amber focus rings, Shoulder-Button **Radial Menu** for Build/Tend/Town. | Minimap toggleable via `Select/View`; Right Drawer navigates cleanly via D-pad snap-focus (zero virtual cursor required!). | `<= 8.5M px` internal canvas cap / chunk caching for locked 60–120fps. |
| **OLED Touchscreen Laptop** | `1280×800` – `2880×1800` | Hybrid Mouse + Direct Touch + Trackpad Pinch/Pan | Dynamic `.is-touch-input` switching: mouse shows hover tooltips, touch switches cleanly to 1-line bottom stat ribbon & `44px+` hitboxes; silky `Ctrl+Wheel` pinch zoom. | Tap Minimap to expand/pan; swipe-right to dismiss Side Drawer cleanly. | Instant hybrid transitions with zero double-tap zoom misfires. |
| **OLED Smartphone (Portrait & Compact Landscape)** | `412×915` / `915×412` | 1-Finger Pan, 2-Finger Pinch, Tap | `env(safe-area-inset-*)` on all 4 sides; **`48×48dp` minimum touch targets**; thumb-zone bottom action dock (Build / Town / Dusk Bell); Compact Landscape uses single-row scrollable build tabs (`>72%` playfield visible!). | Collapsible corner Mini-Radar pill (tap to open full-screen island fog overlay); Character Card & Roster slide up as clean half-height Bottom Sheets. | `<= 2.25` DPR cap, `overscroll-behavior: none`, crisp `mobile-crisp` fog shader. |

### 7.3 Five Core Town Management Views (All Sharing One Unified Drawer/Sheet)

1. **Town Roster & 1-Click Job Matrix:** Compact list of all villagers showing Avatar, Mood Orb, Current Job Pill (1-click reassign dropdown with ★ on Preferred Job), Home status, and Heart count. Includes top **Job Balance Strip** (`🪵2 🎃2 🪨1 🔧2 ⚗️1 🏮1 🛡️2 🥧1`) so players see workforce balance at a glance!
2. **Character Card & Relationship Web:** Tapping any villager opens their card (§4.5) plus a toggleable **Community Constellation View** (clean radial graph of villager avatars linked by warm gold/teal lines showing Best Friends & Buddies—readable on phones and stunning on 4K!).
3. **Build Palette (5 Clean Tabs):** `🏠 Homes` · `⚒️ Jobs` · `🔥 Fog & Defense` · `🎃 Crops` · `🏮 Cozy Decor`. Selecting any fog-pusher or tower immediately highlights the **live Safe Haven expansion ring & tower range** on the world canvas before confirming placement!
4. **Interactive Island Minimap (4 Overlay Toggles):**
   - *Fog & Safe Haven Perimeter* (default: warm amber reclaimed land vs charcoal Miasma vs pulsing teal Night Sea-Fog).
   - *Biomes & Shrines* (highlights undiscovered Shrine silhouettes poking through the fog!).
   - *Town Life* (live colored dots for Villagers, Pets, and unassigned Homes).
   - *Night Wave Forecast* (glowing red/teal arrows showing exact coastal landing zones).
5. **World Hover/Tap Inspector:** Hovering (Desktop) or single-tapping (Touch) *anything* in the world—a Villager, Pet, Building, Crop Plot, Unclaimed Shrine, or Sea-Fog Edge—raises a compact contextual action pill (e.g., `[💬 Chat] [🎁 Gift] [👤 Card]` on a villager; `[⬆️ Upgrade] [🔧 Repair] [🎯 Target]` on a tower; `[✨ Cleanse Shrine]` on a landmark).

### 7.4 Accessibility & Cozy Player Autonomy
- **Difficulty Presets (Switchable Anytime):**
  - *Cozy Breeze (Story):* `-40%` enemy HP, zero fog pushback on Blood Moons, slower night waves, generous Hearth warmth.
  - *Standard Hearth (Balanced):* Intended Rev 3.0 cozy-tactical experience.
  - *Spooky Challenge:* Stronger Blood Moons & Sea-Squalls, higher Overbright upkeep rewards for tactics fans.
  - *Peaceful Eternal Autumn Toggle:* Disables night combat entirely while keeping atmospheric coastal twilight and full life-sim/reclamation progression!
- **Sensory & Visual Accessibility:** Colorblind-safe Biome & Threat signifiers (distinct shapes, dashed vs solid perimeters, patterned overlays—never red/green alone), **HUD Opacity Mode** (`Full / Minimal / Photo Mode`), **Reduced Motion** (calms swaying fog wisps & camera shake), independent **Master / Music / Ambient Nature / SFX** sliders, and full **Keyboard + Gamepad Remapping**.

---

## 8. Engineering Handoff: Data Registries & Simulation Invariants

To support Rev 3.0's strictly data-driven, modular architecture (zero hardcoded entity tables in simulation or renderer code), every table in this dossier maps 1-to-1 to declarative JSON/TypeScript registries under `src/data/`:

| Registry File | Contents from This Dossier | Key Schema Fields |
| :--- | :--- | :--- |
| `src/data/biomes.ts` | 7 Halloween Biomes + `abyssal_ocean` (§2.2) | `id, name, ringMin, ringMax, elevRange, moistureRange, paletteReclaimed, paletteFogged, floraTable, resourceNodes, shrineId, growthMult` |
| `src/data/resources.ts` | 6 Core Resources, 6 Crops, 6 Recipes (§3.1–3.3) | `id, category, icon, hudVisible, unlockBiome, growthDays, inputs, outputs, moodDelta, warmthDelta, giftPoints` |
| `src/data/jobs.ts` | 8 Halloween Town Jobs (§3.4) | `id, title, workplaceBuildingId, shiftType ('day'\|'night'), baseOutputs, taskBehaviors[], preferredTraits[]` |
| `src/data/buildings.ts` | 24 Buildings & Decorative Props (§3.5) | `id, category, size:[w,h], unlockTier, cost, maxHp, coziness, fogPushRadius, overbrightBonus, housingCap, jobSlots, towerStats?, upgradeTo?` |
| `src/data/villagers.ts` | 12 Signature Villagers + Procedural Pool (§4.4) | `id, name, title, archetype, preferredJob, traits[], favoriteGift, arrivalTrigger, heartPerks[], portraitPalette` |
| `src/data/pets.ts` | 6 Adoptable Island Pets (§5.1) | `id, name, species, unlockCondition, favoriteTreat, aiBehaviors[], passivePerk: { type, tier1Value, tier5Value }` |
| `src/data/enemies.ts` | 8 Fog-Beast Archetypes + Wave Templates (§6.2) | `id, name, minNight, speed, hp, damage, flying, fogAura?, targetPriority, emberDrop, silhouetteShape` |
| `src/data/progression.ts` | 6 Reclamation Tiers & 5 Moon Modifiers (§6.1, §6.3) | `tier, reclaimedPctMin, shrinesMin, popCap, cozinessTarget, unlockedBuildingIds[]`; `modifierId, interval, fogPushDelta, rewardMult` |

### Critical Simulation Invariants for Automated Soak & Property Tests
1. **Day 1 Playability Guarantee:** Every generated island seed MUST place `cabin_hearth` inside `whispering_pine_woods` with `>= 85%` walkable tiles inside `r <= 11`, at least 1 starter Shrine silhouette within `18 tiles`, and connected land paths to all 6 Biome Shrines and the Haunted Shoals Ferry Pier.
2. **No-Softlock Economy Guarantee:** Clearing basic trees/rocks + 1 Woodcutter + 1 Pumpkin Farmer MUST generate strictly positive net Timber/Provisions/Embers before Day 4 under automated Monte Carlo playtests (preventing deadlock even if player loses Night 1–3).
3. **Fog Monotonicity Guarantee:** Permanent **Ancient Island Miasma** (`Layer A`) only decreases as Beacons/Shrines are built/restored (even if Overbright fuel runs dry, baseline Safe Haven radius holds), while **Nighttime Sea-Fog** (`Layer B`) always originates from `abyssal_ocean` tiles, never spawns enemies inside active Safe Haven tiles, and returns to `0` across all land tiles at Dawn.
4. **Zero-Death Cozy Contract:** Villager HP/fright transitions strictly to `Spooked` + indoor retreat—never entity deletion. Destroyed player structures transition strictly to `BatteredRuin` preserving `buildingId` and `tier` for automated Tinker repair.
5. **Cross-Device Save Compatibility:** All Rev 3.0 registries use stable string IDs (`cinder_pumpkin`, `bramble_cat`, `candle_turret`) so v1/v2→v3 save migration cleanly carries veteran Cabin Tiers, Embers, Crops, and Bramble into a freshly seeded Rev 3.0 island!

---

## Sources & Design References Researched
- **Cozy Grove:** Spry Fox & community design breakdowns on lamp daisy-chaining, Flamey campfire perimeter growth, grayscale-to-color visual rewards, and lit-resource gating.
- **Kingdom Two Crowns & Against the Storm:** Day/night temporal pacing, dusk worker retreat cycles, glade/forest perimeter expansion tension, and hostility balancing.
- **Thronefall:** Grizzly Games subtraction philosophy, daytime wave forecasting, direct player hero intervention, distinct enemy roles, and non-punishing building recovery loops.
- **Stardew Valley, RimWorld, Clanfolk & Fields of Mistria:** Hybrid circadian-utility NPC scheduling, proximity-aware labor & threshold auto-repair, horizontal villager-to-villager bonds, ambient speech bubbles, and non-FOMO weekly Tavern Nights.
- **Animal Crossing, Littlewood & Dragon Quest Builders 2:** Town coziness ratings, checklist + architectural villager recruitment, and functional decorative props inhabited by AI villagers.
- **Dredge, Wylde Flowers, Graveyard Keeper & Sun Haven:** "Spooky-Cozy" atmospheric triangle, encroaching ocean fog tension, witchy alchemy loops, and community secrets.
- **Roots of Pacha & Fae Farm:** Companion bonding roles, progression-linked pet perks, and late-game anti-chore pet automation.
- **Don't Starve, Necesse, Forager, The Last Spell, Frostpunk & Creeper World:** Concentric procedural island difficulty rings, horizon landmark silhouettes piercing fog-of-war, dynamic elastic fog frontlines, and Minute 1 → Hour 10+ cozy progression pacing.
- **Cross-Platform Cozy UI/UX Standards:** Mobile-first thumb-zone minimalism, contextual HUD fading, 10-foot 4K TV SDF scaling & gamepad spatial focus graphs, and Hollow Hearth Rev 2.0's verified 5-tier Multi-OLED scaling specs (`README.md`).
