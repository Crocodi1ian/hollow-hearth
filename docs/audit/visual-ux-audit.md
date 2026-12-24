# Hollow Hearth Rev 3.0 — Live Visual, Graphics & UX Audit

> **Audit Scope**: Live browser inspection of Hollow Hearth Rev 3.0 (`http://127.0.0.1:4173`) in Google Chrome at `1440×900` desktop (`tier-desktop-standard`), `390×844` mobile portrait (`tier-mobile-portrait`), and `844×390` mobile landscape (`tier-mobile-compact-landscape`), cross-referenced against the Canvas 2D rendering pipeline (`src/render/`) and DOM/CSS UI stack (`src/ui/`, `src/platform/`).
> **Goal**: Diagnose concretely why Rev 3.0 feels visually dated, flat, and cluttered, and establish actionable graphics & UX modernization requirements for the Rev 4.0 redesign.

---

## 1. Executive Summary & Runtime Scorecard

Hollow Hearth Rev 3.0 is **technically stable and fast**, with clean simulation foundations and thoughtful cozy-game mechanics — yet **visually and ergonomically it falls far short of a modern indie release**. The gap between its hand-painted title hero illustration and the flat geometric vector clipart rendered in-game creates immediate visual whiplash. Worse, the island reads as a lifeless, pancake-flat green circle floating inside an opaque purple void rather than a living autumn archipelago with hills, forests, coastlines, weather, and mysteries.

| Audit Dimension | Live Rev 3.0 Status | Quantitative Measurement / Evidence | Priority |
| :--- | :--- | :--- | :--- |
| **Runtime Stability** | Clean (minor warning) | `0` uncaught exceptions, `0` failed network requests, `2` deprecation warnings (`apple-mobile-web-app-capable` meta tag) | Low |
| **Live Performance** | Massive headroom | `130.4 FPS` daytime (`0.35 ms` JS render, `rAF` P95 `8.1 ms`); `130.6 FPS` active night (`0.66 ms` JS render, `25` chunks) | Preserve 60+ FPS budget |
| **Art Direction & Cohesion** | **Critical disconnect** | Painted storybook title art (`720×1280` portrait JPEG stretched 2× on desktop) vs. flat primitive Canvas 2D clipart in gameplay | **P0 — Full Redesign** |
| **Terrain & World Presence** | **Flat & barren** | Zero elevation/topography, harsh 90° stair-stepped biome edges, opaque purple fog erasing coastline/horizon (`07b`) | **P0 — Full Redesign** |
| **Lighting, Fog & Weather** | **Dated & static** | Dim dusk tint, fuzzy `destination-out` spotlight circles at night, zero shadows, zero weather simulation, zero wildlife | **P0 — Full Redesign** |
| **Desktop HUD & Layout** | **Cluttered + overlap** | `19.3–22.3%` HUD area across `34–35` buttons; 4-row top-left stack; open drawers bury Minimap by `390×172 px` | **P0 — Full Redesign** |
| **Mobile & Responsive UX** | **Severely crowded** | Portrait HUD covers `46.11%` (before toasts) with `374×48 px` overlap; Cabin HP/Warmth hidden; `18` sub-36px targets in landscape | **P0 — Full Redesign** |
| **Iconography & Contrast** | **Inconsistent / muddy** | 100% raw OS color emojis; dark timber/witchstone invisible on dark pills; yellow emojis vanish on gold buttons | **P1 — Replace with SVG** |
| **Interaction Polish** | **Multiple UX bugs** | `[H]` tooltip claims Center Camera but opens Field Guide; locked Tier-2 buildings sit in Slot 1 and spawn selectable ghosts | **P1 — Fix in Rev 4.0** |

**Core Strategic Insight**: Because Rev 3.0 uses less than **0.7 ms/frame** for rendering on desktop, the project has enormous GPU and CPU headroom to graduate from flat Canvas 2D primitives to a **modernized GPU-accelerated stylized 3D/2.5D diorama renderer** (sculpted hills, mountains, streams, dense swaying forests, subterranean caves, real directional lighting/shadows, volumetric mist, and dynamic weather) while comfortably maintaining locked 60 FPS across desktop, ultrawide, 4K TV, and mobile.

---

## 2. Visual & Graphics Critique: Why Rev 3.0 Feels Dated & Flat

### 2.1 Jarring Art-Style Bait-and-Switch (Title Screen vs. In-Game)
- **Title Screen (`01-title-screen.png`)**: Presents an atmospheric, hand-painted storybook illustration (`public/art/title-hero.jpg`) with weathered wood grain, mossy shingles, warm glowing string lights, volumetric forest haze, fireflies, and a peeking black cat.
  - *Asset defect*: `title-hero.jpg` has native dimensions **`720×1280` (9:16 vertical portrait)**! On a `1440×900` desktop monitor it is stretched `2.0×` horizontally with `object-fit: cover`, severely cropping the cabin porch and cat while introducing soft upscaling blur.
- **Gameplay Transition (`03-daytime-lone-cabin.png`, `04-daytime-gameplay-default.png`, `05-daytime-zoomed-in.png`)**: The moment the player enters the island, all hand-crafted texture, depth, and atmospheric artistry vanish into elementary Canvas 2D geometric shapes (`fillRect`, solid triangles, flat circles, no surface shading, no ambient occlusion). The visual gap feels like two completely different games.

### 2.2 Pancake-Flat Terrain & Blocky Pixelated Biome Borders
- **Zero Topography**: The entire 80×80 island is an unshaded 2D plane. There are no rolling hills, elevated ridges, rugged mountain crags, coastal sea cliffs, winding streams/waterfalls, or subterranean cave mouths. Nothing casts height cues or parallax depth when panning.
- **Stair-Stepped Biome Seams (`src/render/chunkCache.ts:870-895`)**: Although shorelines use dual-grid marching-squares rounding, interior biome boundaries render as **hard 90-degree square tiles** with a single `0.24`-alpha circle dabbed at tile corners (`ctx.arc(cx + half, cy + half, px * 0.34)`). In `03-daytime-lone-cabin.png`, `04-daytime-gameplay-default.png`, and `06-build-dock-ghost.png`, Whispering Pine Woods (muddy olive), Pumpkin Patch Hollow (mustard yellow), and Cinder Orchard (brick brown) collide in jarring jagged pixel staircases right inside the starting clearing.
- **Blurry Zoom-In Upscaling (`05-daytime-zoomed-in.png`)**: Desktop terrain chunks bake at fixed `64 px/tile`. At close zoom (`137.5 px/tile` verified live), the terrain canvas scales up `>2.1×`, turning ground grass ticks and soil mottling into soft smudges against crisp vector UI.
- **Empty Bowling-Lawn Ground**: Leaving 55–60% of tiles bare solid-fill olive soup (`#3d4a35`) with sparse tiny diagonal ticks makes the cleared homestead look sterile instead of cozy and overgrown.

### 2.3 Opaque "Purple Void" Fog Erases World Presence
- **Featureless Void Beyond Safe Haven (`07-zoomed-out-island-pantry.png`, `07b-coastline-biomes.png`)**: `FogRenderer` combines Ancient Miasma (`0.84`) and Sea-Fog (`0.78`) up to `0.92` alpha (`src/render/fogRenderer.ts:187-189`) on top of heavily desaturated shrouded tiles. Panning 18 tiles south to explore the shoreline (`07b-coastline-biomes.png`) results in a **100% blank solid dark-purple rectangle** filling the entire `1440×900` viewport.
- **Minimap "Biomes" Overlay Defeated**: Switching the Minimap to `Biomes` mode (`07b-coastline-biomes.png`) still blankets un-reclaimed regions in opaque purple fog, hiding the island's biome layout entirely.
- **World Feels Like a Petri Dish**: Instead of teasing mountain silhouettes, swaying pines, distant ruins, and coastal surf through translucent rolling mist, the island feels like a tiny green spotlight floating in empty space.

### 2.4 ClipArt Sprites, Poor Silhouette Readability & Y-Sort Bugs
- **Buildings (`05-daytime-zoomed-in.png`, `src/render/sprites/buildings.ts`)**: Rendered as flat front-elevation cardboard boxes with solid purple triangles on top and centered dark-grey oval shadows (`drawSoftShadow`).
  - The **Lumber Mill** (left of Cabin in `05`) is literally a brown rectangle, purple trapezoid roof, one square window, and three beige circles — completely unrecognizable as a lumber mill without hovering a tooltip.
  - Chimney smoke consists of flat grey semi-transparent circles ascending vertically in a rigid column.
  - Farm plots are flat brown squares with four dark lines, identical green "T" sprout vectors, and giant cartoon blue water droplets stamped in the upper-right corners.
- **Characters & Pets (`05-daytime-zoomed-in.png`, `src/render/sprites/characters.ts`)**:
  - Villagers (e.g., Pippa in `05`) are upside-down orange bell trapezoids with circular peach heads, two black dots for eyes, no arms/legs/clothing folds, and oversized circular icon speech bubbles.
  - **Y-Sort Roof Overlap Bug (`05-daytime-zoomed-in.png`)**: Because pitched roof polygons extend vertically above `b.ty`, Bramble the Black Cat walking behind the Cabin appears to stand **on top of the purple roof ridge**.
- **Flora & Ambient Life (`04`, `06`)**: Trees are lonely 3-triangle geometric pines placed like board-game pawns; boulders are flat grey pentagons; drifting autumn leaves read as floating brown pills. There is **zero ambient wildlife** (no deer, crows, owls, fireflies, shore crabs, stream fish, or cave bats) — the island has no autonomous life outside the player's clearing.
- **Night Enemies (`15-night-lighting-fog.png`)**: Approaching Sea-Fog foes render as tiny pale-cyan teardrop blobs barely bigger than a crop sprout, lacking distinct spooky silhouettes, glowing trails, or readable threat weight.

### 2.5 Weak Dusk/Night Lighting & Complete Absence of Weather
- **Underwhelming Dusk (`14-dusk-transition.png`)**: At `17:30` Dusk, the scene barely shifts beyond slightly darkening the olive grass. There is no golden-hour directional sunlight, no long cast shadows, no amber sky/water bounce, and no dramatic transition cue.
- **Flat Night Lightmap (`15-night-lighting-fog.png`)**: `LightingRenderer` (`src/render/lightingRenderer.ts`) punches quarter-res `destination-out` radial holes into a uniform navy veil and overlays pre-baked radial gradient sprites. Because nothing casts directional or occluded shadows, lanterns look like fuzzy beige smudges pasted on top of flat sprites.
- **Miasma vs. Sea-Fog Conflation**: Although the Minimap in `15-night-lighting-fog.png` clearly shows bright teal Sea-Fog surging inward from the coast, in the main playfield the Sea-Fog blends into indistinguishable dark-indigo edge haze.
- **Zero Dynamic Weather**: No wind gusts, rain, storms, lightning flashes, wet specular reflections, puddles, rolling mist banks, or frost.

---

## 3. UI/UX, Layout, Contrast & Ergonomics Critique

### 3.1 Desktop HUD Bloat & Top-Left 4-Row Pileup
- Measured HUD coverage on `1440×900` desktop (`03-daytime-lone-cabin.png`, `04-daytime-gameplay-default.png`): **`22.29%`** during Lone Cabin onboarding (`35` visible buttons) and **`19.30%`** in Hamlet (`34` visible buttons).
- **Forced Row Wrapping (`src/ui/styles/hud.css:15`)**: `.hh-top-left` caps width at `540px`, forcing the Cabin HP/Warmth pod to wrap onto Row 2 (`T1 · 250/250 | 85% Toasty`), pushing Coziness/Reclaimed/Wave Forecast onto Row 3, and the Onboarding Quest Pill onto Row 4 — forming a `540×207 px` wall of stacked pill boxes.
- **Redundant Controls**: Both the `Day 1 · 07:00 [PAUSED]` clock pod AND the immediately adjacent `▶ / ⏸` button perform the exact same Pause/Resume toggle.
- **Toast Wall Collision (`04`, `06b`, `16`, `17`)**: Multiple startup/discovery toast banners stack directly above the Bottom Dock, eating vertical playfield center-bottom right over the player's crops and cabin porch.

### 3.2 Verified Layout Collisions (Desktop & Mobile)
Automated DOM bounding-box checks caught multiple hard overlaps in the live build:
1. **Desktop Side Drawer Buries the Minimap (`08`–`11`)**: Opening Town, Pets, Cabin, or Inspector mounts `.hh-sheet` (`390×828 px`, `top: 60px`, `z-index: 30`) directly on top of `.hh-minimap-card` (`topRight`), creating a **`390×172 px` overlap** while leaving the `🗺️` Minimap toggle button glowing active right above the drawer.
2. **Duplicate 6-Tab Drawer Chrome (`08`–`13`)**: The top-right bar already displays 6 drawer buttons (`🏘️ 🐈 🏡 📖 ... ⚙️`), and immediately 12px beneath it every open drawer renders a duplicate 6-tab switcher (`Town | Pets | Cabin | Inspect | Guide | Settings`), wasting ~55px of vertical drawer height and adding visual noise.
3. **Mobile Portrait (`390×844`, `16-mobile-portrait-390x844.png`) — Critical Crowding**:
   - HUD pods cover **`46.11%`** of the viewport even *before* counting the two multi-line toast banners!
   - `topLeft` and `topCenter` bounding boxes overlap by **`374×48 px`**.
   - Four top rows (Clock/Controls -> 5 Resources -> Coziness/Reclaimed -> Wave Forecast) plus four bottom layers (2 Toasts -> 5 floating mid-screen icon buttons -> truncated Info Ribbon -> 2-row Build Dock) leave only a narrow central slit for the island.
   - **Critical Information Loss**: `.hh-vital-btn` (Cabin HP & Hearth Warmth) is completely hidden (`display: none`) on both Mobile Portrait and Mobile Landscape!
4. **Mobile Compact Landscape (`844×390`, `17-mobile-landscape-844x390.png`)**:
   - HUD covers `25.95%`, Cabin HP/Warmth is hidden, and **`18` interactive buttons shrink below 36px** (e.g., Pause, Speed, Dusk Bell, Coziness, Reclaimed, Wave Chip drop to `26px` height — well below the 44–48px touch ergonomics standard).
   - Stacked toasts + info ribbon + bottom dock directly cover the Cabin porch and crops.

### 3.3 Iconography, Contrast & "Dark-Mode Admin Dashboard" Aesthetic
- **Over-Reliance on Raw OS Emojis**: Every resource, tool, tab, button, and avatar relies on platform-rendered Segoe UI Color Emojis. They clash against the serif storybook logo, shift appearance across OSes, look blurry at `9.5–11px`, and cause severe legibility failures:
  - **Low-Contrast Resource Icons (`03`, `04`)**: Brown Timber (`🪵`) and dark-purple Witchstone (`🔮`) virtually disappear against dark `#0e0a1a` resource pills.
  - **Low-Contrast Primary Buttons (`10`, `11`)**: Bright gold-orange gradient buttons (`💛 Pet`, `🔥 Stoke Hearth`) contain yellow/orange emojis that melt invisibly into the button fill.
  - **Low-Contrast Avatar Badge (`10-drawer-pets.png`)**: Wisp's pastel-mint avatar square swallows its pale-orange dog emoji.
- **Generic SaaS Panel Aesthetic (`02`, `08`–`13`)**: Uniform 1px amber borders, nested flat plum cards, default `Segoe UI` body font, and dense vertical text walls give every modal and drawer the feel of a developer utility dashboard rather than a crafted Halloween storybook journal.
  - **Missing Character Portraits (`08`, `09`)**: Villagers like Barnaby Bough and Pippa Patch are represented by a log emoji (`🪵`) and pumpkin emoji (`🎃`) rather than expressive character portraits.
  - **Raw Internal Identifiers Exposed**: `Pets` (`10`) prints raw enum state (`· roam`); `Settings` (`13`) prints internal chunk texel sizes (`Desktop Rich (1024²)`, `Mobile Crisp (768²)`).
  - **Long Single-Column Cabin Scroll (`11`)**: Hearth status, Cabin upgrades, 6 crafting recipes, Shrines, and Lighthouse are stacked in one vertical scroll — Shrines & Lighthouse are completely hidden below the fold.
  - **Clipped Chip Strip (`12-drawer-guide.png`)**: The Field Guide category chips clip `"Beasts"` mid-word off the right edge (`Biomes | Crops | Jobs | Builds | Be`).
  - **Micro-Typography**: `9.5px` text on Minimap mode tabs (`20px` tall) and Drawer tab labels, plus cramped Unicode star/heart strings (`☆☆☆☆☆`, `♥♥♥♥♥`) that blur together at normal viewing distance.

### 3.4 Verified Interactive UX Bugs & Friction
1. **Hotkey vs. Tooltip Mismatch (`src/ui/topBar.ts:368` vs `src/platform/inputManager.ts:742-757`)**:
   - The camera-center icon button tooltip reads `Center Camera on Cabin [H]`.
   - Live browser verification: pressing `H` opens the **Field Guide drawer** (`activeDrawer: "guide"`), while `R`, `Home`, and `0` actually recenter the camera.
2. **Locked Buildings in Primary Slots & Selectable Locked Ghosts (`06-build-dock-ghost.png`, `06b`)**:
   - In `Fog & Defense`, Tier-2 locked structures occupy slots **1** (`Watchpost`), **3** (`Spire`), and **7** (`Salt Bell`) ahead of Day-1 unlocked tools (`Beacon` at 2, `Candle` at 4).
   - Clicking a locked building pill still activates Build Mode and renders a gold-outlined placement ghost + dashed range ring on the island while showing a floating `🔒 Unlocks at Tier 2` cursor chip — violating progressive disclosure.
3. **Inconsistent Modal Scrims & Canvas Click-Through**:
   - `Guide` and `Settings` blur and dim the entire viewport including the top bar (`12`, `13`), whereas `Town`, `Pets`, and `Cabin` leave the world crisp (`08`–`11`).
   - Clicking outside the Pantry popover to dismiss it leaks the click onto the world canvas, unintentionally selecting an underlying tile (`08`–`11`).
4. **Off-Screen Threat Arrow Collision (`15-night-lighting-fog.png`)**:
   - In `src/render/renderer.ts:340`, `padY = 76` does not account for the `144px`-tall top-left HUD stack, allowing red off-screen enemy chevrons to spawn tightly wedged against the Cabin HP/Warmth pod.

---

## 4. What Works Well & Must Be Preserved in Rev 4.0

A complete visual & UI modernization should **keep and elevate** these proven Rev 3.0 strengths:
1. **Color Palette Soul**: Deep OLED twilight plum/indigo contrasted with warm amber hearth-gold and spectral sea-mint is an iconic cozy-spooky palette — it just needs real painterly/3D lighting, material texture, and warm-to-cool atmospheric depth.
2. **Cozy Interaction Mechanics**: Zero-energy click/drag paint-tending for farming, non-punishing BatteredRuin auto-repair at Dawn, and instant visual preview rings (Safe Haven fog-push radius + tower combat range) during building placement (`06b`).
3. **24-Hour Circadian Schedule Wheel (`09-drawer-town-character.png`)**: The circular SVG schedule dial paired with Warmth/Rest/Social bars in the Villager Character Card is genuinely charming and readable — a standout UI widget worth elevating with custom portraits and cleaner spacing.
4. **Thoughtful Pacing & Accessibility Controls**: Pause/1x/2x/3x speed controls, Dusk Lantern Bell (`N`), Day-1 Onboarding with non-blocking Skip, Peaceful Eternal Autumn mode, 32:9 ultrawide ergonomic safe-zone framing, 4K TV `160%` scale + gamepad spatial focus rings, Reduced Motion, and Photo Mode.
5. **Headless Simulation Decoupling**: Sub-millisecond simulation/UI sync keeps the architecture clean for swapping in a modern 3D renderer and modern UI layer without breaking game logic or saves.

---

## 5. Concrete Rev 4.0 Visual & UX Modernization Requirements

### R1. Cohesive Stylized 3D / Storybook Diorama Rendering Pipeline
- **Eliminate the Title-to-Gameplay Gap**: Replace flat Canvas 2D geometric clipart with a unified, GPU-accelerated stylized 3D diorama (e.g., Three.js WebGL2/WebGPU isometric-orbital camera with gentle tilt/zoom/orbit) featuring painterly roughness/albedo shading, rim lighting, subtle contact ambient occlusion, and crisp stylized silhouettes.
- **True Topographical Landforms**: Sculpt continuous multi-octave island elevation — rolling meadow hills, elevated autumn plateaus, jagged Obsidian Mountain ridges, steep coastal sea cliffs, carved riverbeds/ponds/waterfalls, and sloped sandy coves.
- **Seamless Biome Splatting**: Replace square tile fills with continuous noise-perturbed shader splat-blending across all biomes plus 3D ground cover (instanced swaying grass tufts, ferns, fallen autumn leaf clusters, wildflowers, mossy rocks, cobblestone flagstones) — **zero 90° stair-stepped biome seams at any zoom level**.
- **Explorable Caves & Subterranean Caverns**: Carve unmistakable rocky cave mouths (timber-braced shafts, glowing crystal crevices, mist wisps) into hills and Obsidian Mountains with a smooth camera transition / Surface-vs-Cavern layer toggle revealing glowing witchstone veins, bioluminescent fungi, underground springs, ancient shrines, and cave bats.
- **Architectural & Character Craft**: Give every building distinct 3D architectural storytelling (sawwheel & timber stack on Lumber Mill, shingled pitched roofs with warm interior window light emission, curling volumetric chimney smoke, porch lanterns) and give villagers/pets charming stylized proportions, expressive animations, directional cast shadows, and clean depth sorting (no floating-on-roof sorting bugs).

### R2. Atmospheric Lighting, Translucent Fog & Dynamic Weather Simulation
- **Real Time-of-Day Sun/Moon & Cast Shadows**: Crisp directional sun arcing across Dawn (peach-gold long shadows), Day (warm crisp autumn sun), Golden Dusk (dramatic long amber shadows + glowing water reflections), and Moonlit Night (cool indigo/silver moonlight + Moon Modifier color grading for Harvest/Blood/Squall/Festival nights).
- **Real Point-Light Hearth & Lantern Illumination**: Cabin Hearth, Beacons, Spires, Windows, and Watch Patrol lanterns illuminate nearby 3D walls, roofs, ground foliage, and fog volumes with warm flickering amber falloff.
- **Translucent Atmospheric Mist (Kill the Solid Purple Void)**: Ancient Miasma should roll as layered volumetric/height mist that **veils rather than erases** — letting players glimpse silhouetted mountain peaks, swaying tree tops, cliff contours, and pulsing shrine beacons through swirling purple twilight haze. Coastal Night Sea-Fog must visually read as distinct eerie rolling teal surf-mist surging inland along terrain valleys.
- **Dynamic Weather System**: Simulate continuous wind vectors, humidity, temperature, and weather states (Crisp Golden Autumn, Gusty Leaf Gales, Rolling Coastal Mist, Gentle Autumn Drizzle, Dramatic Thunderstorm with lightning flashes & reflective puddles, Moonlit Frost) driving tree/grass wind shaders, water ripples, precipitation particles, villager cloaks/sheltering, and ambient audio.
- **Autonomous Living Ecology**: Populate forests, hills, streams, shores, and caves with autonomous ambient wildlife (grazing deer, perched/circling crows & owls, dusk fireflies & lantern moths, darting shore crabs, leaping stream fish, emerging cave bats) so the island feels alive before the player places a single building.

### R3. Modernized, De-Cluttered Storybook UI & HUD Architecture
- **Uncluttered Top HUD (`<= 12%` Desktop Area, `<= 24%` Mobile Portrait)**:
  - Consolidate Top-Left into a **single sleek Storybook Compass/Clock/Weather Pod**: Day, Live Clock, Live Weather & Wind Icon, Surface/Cave Elevation toggle, Pause/Speed (`1×/2×/3×`), and Dusk Bell — eliminating duplicate Pause controls and the 4-row vertical pileup.
  - Integrate a compact **Cabin Hearth Heartbeat & Warmth Meter** cleanly into the top bar so it **remains visible on Mobile Portrait and Landscape** instead of vanishing via `display: none`.
  - Keep Coziness, Reclamation Progress, and Wave Alert in one crisp secondary status chip strip with readable custom icons (never tiny cramped `☆☆☆☆☆` Unicode strings).
- **100% Custom Crisp SVG Icon System (Zero Raw OS Emojis)**:
  - Replace every HUD, resource, dock, drawer, and button emoji with a cohesive, high-contrast hand-crafted SVG icon set (light parchment/amber/mint strokes & warm fills) designed specifically for dark obsidian-plum surfaces and warm gold CTAs.
- **Eliminate All Layout Overlaps**:
  - **Drawer <-> Minimap Coordination**: Automatically collapse or dock-slide the Minimap cleanly when a right-hand drawer opens (zero overlap), and remove the redundant 6-tab bar inside drawers OR turn the top-right bar into a clean single-row icon dock that morphs smoothly into the drawer rail.
  - **Non-Intrusive Toasts**: Anchor compact single-line notification chips cleanly above the top-center or bottom-left margin (auto-stack cap of 2) so they NEVER block the Cabin, farm plots, or mobile center playfield.
  - **Mobile Ergonomics**: Enforce `>= 44×44 px` minimum touch targets on every mobile/touch control (fixing all 18 undersized mobile landscape targets), collapse secondary status chips into an expandable pill on narrow portrait screens, and preserve `>= 72%` unobstructed playfield on all devices.
- **Tactile Storybook Materiality & Typography**:
  - Pair a bespoke storybook display font (e.g., `Cinzel` / `Fraunces` bundled locally) with a crisp legible geometric/humanist UI font (e.g., `Plus Jakarta Sans` / `Inter` bundled locally) and `tabular-nums`, maintaining `>= 12px` minimum body/label size (ban `9.5px` micro-labels).
  - Replace generic thin 1px SaaS boxes with warm carved-slate/vellum cards, subtle brass filigree corners, soft backdrop blur, and clear primary/secondary visual hierarchy.

### R4. Modernized Screens, Drawers & UX Bug Fixes
- **Live 3D Title Screen & New Island Studio**:
  - Replace the upscaled portrait `720×1280` JPEG on the Title Screen with a **live, real-time animated 3D camera orbit over a procedurally generated living autumn island** (with swaying pines, drifting mist, glowing cabin chimney smoke, and cycling weather) framed behind refined crest typography.
  - Upgrade the New Island Setup modal with a **live interactive topographic island preview** that updates as the player tweaks Map Size and rolls Seeds.
- **Drawer Overhauls**:
  - **Town & Pets**: Render live miniature portraits/avatars (custom SVG or 3D snapshot portraits) instead of `🪵`/`🎃` emojis; map all behavior enums (`roam` -> `Exploring the clearing`) to warm storybook copy.
  - **Cabin**: Split into clean sub-tabs (`Hearth & Upgrades` | `Brewing & Bakery` | `Shrines & Lighthouse`) so players never scroll past 6 recipes to inspect Island Shrines.
  - **Field Guide**: Use a clean 2-row wrapped pill bar or icon rail so tabs never clip (`Beasts`).
  - **Settings**: Replace developer texel jargon (`1024²` / `768²`) with player-friendly quality presets (`Ultra` / `High` / `Balanced` / `Battery Saver`).
  - **Minimap**: Fix `Biomes` mode to show discovered/scouted topography and biome contours clearly, and add a `Caves` / `Elevation` indicator.
- **Mandatory Interaction Bug Fixes**:
  - Fix `[H]` vs `[R]` camera-recenter hotkey/tooltip mismatch (`topBar.ts` vs `inputManager.ts`).
  - Sort Build Dock items **unlocked-first** (grouped cleanly by unlock tier) and make locked items inspect-only (never spawn a selectable Build Ghost on the map).
  - Stop click-through from dismissing popovers (Pantry) onto the underlying world canvas.
  - Update off-screen threat edge-indicator safe margins dynamically from measured HUD rects so arrows never collide with HUD pods.
  - Fix `<meta name="mobile-web-app-capable" content="yes">` in `index.html` for a 100% zero-warning browser console.

---

## 6. Screenshot Evidence Index

All screenshots captured at `1440×900` desktop (plus `390×844` mobile portrait and `844×390` mobile landscape) in live Google Chrome:

- `01-title-screen.png` — Title screen showing cropped/upscaled `720×1280` hero art promising hand-painted storybook quality.
- `02-new-island-modal.png` — New Island Setup modal showing generic dark-mode dashboard card styling and emoji labels.
- `03-daytime-lone-cabin.png` — Day 1 Lone Cabin showing stark art-style drop, blocky left-edge biome stairs, and 4-row top-left HUD pileup.
- `04-daytime-gameplay-default.png` — Quick Start Hamlet daytime gameplay showing flat terrain, clipart structures, and stacked bottom toasts.
- `05-daytime-zoomed-in.png` — Zoomed-in close-up exposing blurry chunk terrain, flat vector villagers/buildings, unreadable Lumber Mill, and Bramble Y-sorting onto Cabin roof.
- `06-build-dock-ghost.png` — Fog & Defense dock showing locked Tier-2 Watchpost at Slot 1 spawning a selectable gold Build Ghost.
- `06b-build-dock-beacon-ghost.png` — Hearth Beacon placement preview showing fog-push radius ring alongside dim 10px cost emojis and interleaved locked tabs.
- `07-zoomed-out-island-pantry.png` — Zoomed-out island showing "green petri dish in purple void", pixelated biome edges, and Pantry popover.
- `07b-coastline-biomes.png` — Panning south toward coast showing solid dark-purple void and fogged-out Minimap Biomes mode.
- `08-drawer-town.png` — Town drawer burying Minimap (`390×172 px` overlap), duplicate 6-tab header, and emoji villager avatars.
- `09-drawer-town-character.png` — Villager Character Card showing strong 24h Schedule Wheel alongside emoji avatar and canvas click-through selection box.
- `10-drawer-pets.png` — Pets drawer exposing raw `roam` state string, low-contrast Wisp avatar, and yellow heart vanishing on gold Pet button.
- `11-drawer-cabin.png` — Cabin drawer stacking Hearth, Upgrade, Recipes, and hidden-below-fold Shrines in one long scroll.
- `12-drawer-guide.png` — Field Guide drawer with full-screen modal blur scrim and `"Beasts"` chip clipped off right edge.
- `13-drawer-settings.png` — Settings drawer exposing internal `1024²`/`768²` render texel jargon.
- `14-dusk-transition.png` — Dusk (`17:30`) lighting showing minimal atmospheric shift and lack of golden-hour shadows or warmth.
- `15-night-lighting-fog.png` — Night (`19:30`, 6 enemies) showing fuzzy radial light cutouts, tiny blob enemies, indistinct Sea-Fog, and top-left threat arrow crowding HUD.
- `16-mobile-portrait-390x844.png` — Mobile Portrait (`390×844`) with `46.11%` HUD coverage, `374×48 px` top overlap, hidden Cabin HP/Warmth, and cramped playfield slit.
- `17-mobile-landscape-844x390.png` — Mobile Landscape (`844×390`) with 18 undersized touch buttons, hidden Cabin HP/Warmth, and toasts obscuring Cabin porch.
