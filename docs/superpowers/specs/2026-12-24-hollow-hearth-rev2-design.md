# Hollow Hearth — Revision 2.0 Design & Engineering Specification

**Date:** 2026-12-24
**Status:** Approved Phase 1 Master Specification (Ready for Phase 2 Parallel Implementation)
**Baseline Audited:** Revision 1.0 (`9×11` single-screen mobile-framed PWA; 47/47 tests passing, 0 runtime console errors)
**Audit Sources Synthesized:**
- Live Browser Desktop (`1280×800`) & Mobile (`390×844`) Playtest Audit (`#8`)
- UI/UX, Onboarding, Camera & Visual/Audio Audit (`#6`)
- Simulation, Map, Pathfinding & Save Migration Architecture Audit (`#7`)
- Industry Design Benchmarks (*Thronefall*, *Dome Keeper*, *Kingdom Two Crowns*, *Stardew Valley*, *Plants vs. Zombies*, *Dave the Diver*, *Forager*)

---

## 1. Executive Summary & Revision 2.0 Pillars

Revision 1.0 proved Hollow Hearth's core magic: warm lantern firelight against indigo autumn pines, adorable-spooky creatures, tactile zero-energy farming, Bramble the Black Cat, and forgiving Dawn recovery. However, real hands-on playtesting exposed four structural ceilings:
1. **Cramped `9×11` Map:** Only 63 playable interior tiles, leaving just 2–3 tiles between East/West gates and the Cabin (enemies hit the cabin within 4.5s on Night 1) with no space for layered defenses, chokepoints, or farm expansion.
2. **Anxious, Blind Onboarding:** Day 1's `1:15` countdown starts immediately with no explanation of icons, a tip banner covering the North Gate, a deceptive `+14✨` seed-buy trap, and a blind 4-gate Night 1 rush that wipes new players.
3. **Uncomfortable Desktop & Cramped Mobile UI:** Desktop is trapped inside a `454px` phone bezel wasting 65% of the screen; `hh-build-strip` silently hides 3–4 structures (`Bell`, `Fence`, `Torch`, `Scarecrow`) off-screen; there are zero hover tooltips or keyboard shortcuts; and live bugs cause Night combat click-throughs into modals and duplicate toasts.
4. **Untapped Hardware & Mid-Game Depth:** Powerful desktop hardware can drive an edge-to-edge 60–120fps animated autumn valley with richer lighting, mist, stereo spatial audio, discoverable forest landmarks, wave-lane telegraphing, and multi-archetype automated balance testing — without sacrificing zero-dependency fast boot or smooth mobile touch play.

### Revision 2.0 Core Pillars
1. **The `19×15` Autumn Valley (~3.5× Playable Area):** Expansive landscape-friendly clearing with 4 micro-biomes, a fertile southern garden glade, 4 discoverable/restorable quadrant landmarks, organic pine corners, and smooth damped `Camera2D` pan/zoom + interactive minimap + off-screen threat chevrons.
2. **Zero-Friction, Action-First Onboarding:** Calm Day 1 guided prep (timer gently paused until ready), milestone-backed simulation FSM with diegetic world pointers, instant Day 1 ripe pumpkin harvest, single-lane North Night 1 triumph, progressive UI disclosure, and 1-click Skip / Settings replay.
3. **Truly Comfortable Dual-Platform UI:** Edge-to-edge fullscreen canvas (`100vw × 100dvh`) with translucent floating HUD pods, non-blocking desktop right side-drawer, all 8 buildables visible simultaneously (single desktop row with `1–8` hotkeys; 4×2 compact mobile grid), instant hover tooltips + world cursor action chip, full desktop keyboard/mouse ergonomics, and thumb-friendly mobile touch/pinch gestures.
4. **High-Impact Gameplay, Visual & Audio Upgrades:** *Thronefall*-style daytime wave preview & glowing lane-path telegraphing, Toasty Empowered Hearth Sparks, Bramble Lucky Paw, tower targeting priority, Endless Moon modifiers, cached binary-heap flow fields, offscreen terrain caching + frustum culling, forest mist & directional window spills, and stereo spatial Web Audio + cozy hearth crackle.

### What MUST Be Preserved from v1.0
- Warm painterly storybook aesthetic, crooked cabin tiers 1–4, blinking pine-border eyes, fireflies, drifting autumn leaves, and glowing lantern pools.
- Zero-energy planting, watering, harvesting, and petting Bramble (energy spent only on clearing obstacles & tilling).
- Forgiving Dawn Recovery (never wipes structures or crops; retries same night with 50% Cabin HP).
- Zero external runtime dependencies, strict TypeScript (`tsc --noEmit`), deterministic seeded RNG, and lossless `localStorage` autosave (upgraded seamlessly from `v1` → `v2`).

---

## 2. Map Expansion Design (`19×15` Autumn Valley)

### 2.1 Grid Geometry & Canonical Constants (`src/game/types.ts`)
All modules MUST read map geometry from shared constants — zero hardcoded `9`, `11`, `4.5`, `5.0`, or `3, 4` anywhere in `src/`.

| Constant | Revision 1.0 | Revision 2.0 | Notes |
| --- | --- | --- | --- |
| `COLS × ROWS` | `9 × 11` (99 tiles / 63 interior) | **`19 × 15`** (285 tiles / **217 interior**) | `1.27:1` landscape ratio; ~3.5× playable area |
| `CABIN_BOUNDS` | `3..6, 4..6` (center `4.5, 5.0`) | **`minCol: 8, maxCol: 11, minRow: 6, maxRow: 8`** (`centerX: 9.5, centerY: 7.0`) | Exact 3×2 footprint centered cleanly |
| `V1_OFFSET` | — | **`V1_OFFSET_COL = 5, V1_OFFSET_ROW = 2`** | Lossless 1:1 embedding of v1 interior `(1..7, 1..9)` → `(6..12, 3..11)` |
| `PORCH_PATH_TILES` | `(4,6), (4,7)` | **`(9,8), (9,9)`** | Stepping stones south of porch |
| `CAT_HOME` | `(3.55, 5.95)` | **`{ x: 8.55, y: 7.95 }`** | Bramble lounging spot on porch |
| `STARTER_TORCH` | `(2,5)` | **`{ col: 7, row: 7 }`** | Warm welcome beside western cabin wall |
| `FOREST_GATES` | N `(4,0)`, W `(0,5)`, E `(8,5)`, S `(4,10)` | **0: North `(9,0)`**, **1: West `(0,7)`**, **2: East `(18,7)`**, **3: South `(9,14)`** | 6–8 tiles from Cabin (5–11s monster march vs 2.6–4.3s in v1) |
| Organic Forest Corners | None | **`(1,1), (17,1), (1,13), (17,13)`** set to `kind: 'forest'` | Hand-carved natural woodland clearing silhouette |

### 2.2 Spatial Rings & Micro-Biomes (`Tile.biome: TileBiome`)
Every tile carries a `biome: 'homestead' | 'meadow' | 'fertile_glade' | 'deep_woods' | 'forest_edge'`:
1. **`homestead` (Inner Core, `cols 5..13, rows 3..11` excluding fertile glade):**
   - Cozy sunny turf immediately around the Cabin.
   - **6 Pre-Tilled Plots:** `(7,8), (8,8), (10,8), (11,8), (8,9), (10,9)`.
   - **Day 1 Starter Crops:**
     - `(8,8)`: **Ripe Cinder Pumpkin** (`growth: 2, maxGrowth: 2, watered: false`) — immediate 1-click harvest dopamine!
     - `(10,8)`: **Growing Watered Cinder Pumpkin** (`growth: 1, maxGrowth: 2, watered: true, wateredBonus: true`).
     - `(7,8)`: Empty tilled soil ready for guided Day 1 planting & watering.
   - **Guaranteed Starter Fallen Log** at `(12,8)` for the Day 1 clearing beat.
   - Light obstacle density (~9 obstacles total in inner core, never blocking trails) so the homestead feels open and inviting.
2. **`fertile_glade` (Sunlit Southern Loam Patches):**
   - Two sunlit clover-rich loam patches flanking the South garden trail (`cols 5..8, rows 10..11` and `cols 10..13, rows 10..11`, plus `(6..8, 12)` and `(10..12, 12)`, excluding starter plots & trails — ~16 tiles).
   - **Gameplay Perk:** Crops harvested on `fertile_glade` gain **`+25%` double-harvest chance** and **`+2✨` bonus Embers** (rendered with warm golden-green loam speckles & soft clover sparkle). Rewards expanding the farm southward!
3. **`meadow` (Mid Ring):**
   - Connects the homestead to the 4 cardinal trails and outer glades; ~20 medium-density obstacles (logs, rocks, brambles) offering a steady Day 2–4 supply of Wood and Stone.
   - Reserved open cardinal trails (`(9,1..5)`, `(1..6,7)` + `(6,6),(7,6)`, `(11..17,7)`, `(9,10..13)`) start completely clear of obstacles so Night 1–3 lane previews read cleanly.
4. **`deep_woods` (Outer Ring & Quadrant Glades, `col <= 4 || col >= 14 || row <= 2 || row >= 12`):**
   - ~25 denser timber/boulder/bramble obstacles guarding **4 Discoverable & Restorable Quadrant Landmarks**.

### 2.3 Four Discoverable & Restorable Forest Landmarks (`Tile.landmark`)
Each landmark occupies a single impassable clearing tile (`tile.kind = 'clearing'`, `tile.landmark != null`), never blocks any Forest Gate, starts **dormant** (`restored: false`), and can be restored once the player clears/reaches it or clicks it with enough resources (`restoreLandmark(state, col, row)`). Restored landmarks emit cozy night light and provide daily active or passive rewards:

| Quadrant | Coord | Type (`LandmarkType`) | Name | Restore Cost | Effect Once Restored | Night Light |
| --- | --- | --- | --- | --- | --- | --- |
| **NW** | `(3, 3)` | `wishing_well` | Forgotten Wishing Well | `6🪵 6🪨` | **Daily Free Tap (`0⚡`)**: Restores **`+4⚡` Energy** & auto-waters up to **4 dry crops** across the homestead! | `2.8` tiles (`#8ec5ff`) |
| **NE** | `(15, 3)` | `waystone` | Ancient Runed Waystone | `8🪨 12✨` | **Passive Aura**: **`+15%` tower range** to all towers within `4.5` tiles + **`+10%` global Ember drops** from monsters! | `3.5` tiles (`#76f7df`) |
| **SW** | `(3, 11)` | `berry_thicket` | Wild Berry Thicket | `6🪵 10✨` | **Daily Free Harvest (`0⚡`)**: Yields **`+1 Ghostberry, +8✨`**, and **50% chance of `+1` random seed**! | `2.8` tiles (`#c9a7ff`) |
| **SE** | `(15, 11)` | `hollow_stump` | Hollow Hearth Stump | `8🪵 8✨` | **Passive Dawn Blessing**: Reduces Dawn warmth decay by `6` (`18 → 12`) & grants **`+4🪵 +2🪨`** every Dawn! | `3.0` tiles (`#ffb84d`) |

### 2.4 Scaled Economy, Combat & Lighting Tuning for `19×15`
Addresses both the 3.5× larger map and Playtester's Day 2 Wood starvation observation (`#8`):
- **Starting Resources:** **`wood: 22`**, `stone: 10`, `embers: 30`, `warmth: 75`, `seeds: { pumpkin: 5, wispberry: 2, boneturnip: 0, moonbloom: 0 }`.
- **Total Initial Obstacles:** ~54 across rings (`~26` Fallen Logs, `~16` Mossy Boulders, `~12` Wild Brambles).
- **Cabin Tier Max Energy:** Tier 1→4: **`16 / 20 / 24 / 28`** (was `12 / 15 / 18 / 22`).
- **Day Duration:** **`90s`** (auto-paused during Day 1 onboarding steps; `Chill Day Mode` toggle always available).
- **Dawn Survival Bonuses:** `emberBonus = 5 + nightNumber * 2`, **`woodBonus = 4 + Math.floor(nightNumber / 2)`**, **`stoneBonus = 1 + Math.floor(nightNumber / 3)`**.
- **Dawn Obstacle Regrowth:** Maintains up to **`12`** wild obstacles (`1–3` regrown per Dawn on empty non-trail `meadow`/`deep_woods` tiles).
- **Tower Ranges (+12–18% for wider lanes):**
  - `candle`: `3.2 / 3.45 / 3.7` (light `2.6 / 2.9 / 3.2`)
  - `pumpkin_cannon`: `3.6 / 3.85 / 4.1` (splash `1.2 / 1.4 / 1.6`, light `2.9 / 3.2 / 3.5`)
  - `bramble_snare`: `2.5 / 2.75 / 3.0`
  - `lantern_spire`: `4.2 / 4.5 / 4.8` (light `3.8 / 4.3 / 4.8`)
  - `salt_bell`: `2.4 / 2.65 / 2.9` (light `2.2 / 2.5 / 2.8`)
  - `torch`: light `3.4 / 4.1 / 4.8`, haste aura radius `1.85` (covers full 8-neighbor ring generously)
  - `scarecrow`: aura radius `2.3 / 2.7 / 3.2`
  - Cabin Tier 4 Auto-Ward range: **`5.6`** tiles; Cabin Hearth Light: **`5.2` (Toasty) / `4.0` (Cozy) / `2.8` (Chilly)**.
- **Combat & Bramble Reach:**
  - Hearth Spark speed: `14.5` tiles/sec; tap drop-collect radius: `1.7` tiles.
  - Bramble drop search radius: `5.5` (base) / `24.0` (whole-map during Ghostberry Zoomies!); Bramble Zoomies swipe radius: `6.5` tiles around Cabin.
  - Monster speeds remain faithful to v1 (`imp 1.15`, `bat 1.65`, `mimic 0.72`, `wisp 1.25`, `hound 1.48`, `stag_boss 0.62`), giving 5–11s march times for genuine tactical tower defense.

### 2.5 Camera Pan, Zoom, Framing & Off-Screen Indicators (`src/render/camera.ts`)
- **`Camera2D`** state: `x, y` (world center), `zoom` (CSS pixels per world tile), `vx, vy` (inertial pan velocity), `targetX, targetY, targetZoom` (smooth exponential lerp for `focusOn()`).
- **Smart Zoom Bounds:**
  - `minZoom = Math.min(viewportW / (COLS + 1.2), viewportH / (ROWS + 1.2))` — lets players zoom out to see the entire `19×15` valley at once.
  - `defaultZoom`: Desktop (`>= 900px`): `clamp(Math.min(viewportW / 13.5, viewportH / 9.5), 48, 76)` (~62px/tile on `1280×800`, framing the full Homestead Core + North/South trail approaches); Mobile (`< 900px`): `clamp(viewportW / 8.5, 42, 56)` (~46px/tile on `390×844`, crisp fat-finger tiles around Cabin & starter garden!).
  - `maxZoom = 108` px/tile.
- **Soft Bounds Clamp:** Keeps camera center within `[1.5, COLS - 1.5] × [1.5, ROWS - 1.5]` (when zoomed out to `minZoom`, smoothly centers on `(COLS/2, ROWS/2)`).
- **Cursor-Anchored Wheel Zoom & Pinch-Midpoint Zoom:** World point under cursor/pinch center stays locked during zoom.
- **Off-Screen Threat & Active Gate Edge Indicators (Canvas Pass 6):**
  - Any live monster, Stag Boss, or active Dusk Gate outside the camera frustum renders a sleek clamped directional chevron along the viewport safe perimeter (clustered per edge sector with count e.g. `👺 ×3`, pulsing coral when near the Cabin, purple antlers for `stag_boss`).
  - **Interactive:** Clicking/tapping an edge chevron smoothly glides the camera (`camera.focusOn(wx, wy)`) straight to that threat!

---

## 3. New-Player Onboarding Flow (Zero Text Walls)

### 3.1 Core Principles
- **Calm Day 1 Start:** While `state.onboarding.active && state.day === 1 && state.phase === 'day'`, the Day 1 countdown is **auto-paused** (labeled `☀ Day 1 · Guided Prep`) until the player finishes the micro-goals, rings the Dusk Bell, or clicks `Skip`. Zero first-minute timer panic.
- **Simulation-Backed Out-of-Order Resilient FSM (`state.onboarding`):** Persisted in save state. If a player performs a later step early (e.g., pets Bramble before chopping), `completedFlags` records it and automatically skips ahead so the player is never trapped or forced to repeat actions.
- **Compact Single-Goal Quest Pill + Diegetic World Pointers:** Anchored Top-Left *below* the Phase/Cabin pod (never spanning across the North Gate!). Simultaneously renders a pulsing golden ring & bobbing lantern chevron in world space on the target tile/entity.

### 3.2 Step-by-Step Interactive Beats (`OnboardingStep`)

| Step | ID | Trigger / Phase | Quest Pill Text (Short!) | World Pointer / UI Highlight | Auto-Completes When |
| --- | --- | --- | --- | --- | --- |
| 1 | `harvest_crop` | Day 1 | **1/6 · Harvest the ripe Pumpkin** | Golden ring on `(8,8)` ripe Cinder Pumpkin | Any crop harvested (`+10✨ +1🎃` instant joy!) |
| 2 | `plant_and_water` | Day 1 | **2/6 · Plant & water a seed (0⚡)** | Golden ring on `(7,8)` empty tilled plot | Any crop planted AND watered (`planted` & `watered` flags) |
| 3 | `clear_obstacle` | Day 1 | **3/6 · Chop the Fallen Log (+4🪵)** | Golden ring on `(12,8)` Fallen Log (or nearest obstacle) | Any obstacle cleared |
| 4 | `pet_cat` | Day 1 | **4/6 · Pet Bramble on the porch** | Soft pink-gold ring on Bramble `(8.55, 7.95)` | Bramble petted (`+5✨ +15🔥`, reveals warmth & porch charm) |
| 5 | `build_tower` | Day 1 | **5/6 · Build a Candle Turret by North Trail** | Pulses `🔨 Build` button; auto-selects Candle; shows **glowing North Night-1 lane trail** + soft highlight at `(8,5)` & `(10,5)` | Any defense tower built anywhere |
| 6 | `start_night` | Day 1 | **6/6 · Ring the Dusk Bell when ready!** | Pulses `🔔 Start Night` CTA | Night 1 begins (`startNight`) |
| 7 | `cast_spark` | Night 1 | **Night · Click/Tap an Imp for Hearth Spark!** | Subtle golden ring around first spawned Imp | First Hearth Spark cast (or Night 1 ends) |
| 8 | `day2_expand` | Day 2 | **Day 2 · Visit Cabin Kitchen or restore a Landmark** | Soft pulse on `🏡 Cabin` button + nearest landmark glints | Cabin opened, brew/upgrade done, landmark restored, or Night 2 started |
| 9 | `complete` | Done | *(Quest Pill hidden)* | None | Permanently finished |

### 3.3 Triumphant Night 1 Wave & Progressive Disclosure
- **Night 1 Wave Composition:** **5 Hollow Imps from North Gate (`gateIndex: 0`) ONLY** (`delays: 1.0, 3.8, 6.8, 9.8, 13.0s`), telegraphed during Day 1 via the Wave Preview chip & glowing North trail. The player's guided Candle Turret + 1–2 Hearth Sparks crush the lane cleanly with >= 80% Cabin HP!
- **Progressive Multi-Lane Ramp:**
  - **Night 1:** North only (`5` Imps) — teaches tower coverage & Hearth Sparks.
  - **Night 2:** North + East (`8` Imps + Bats) — introduces flying threats & a second flank!
  - **Night 3:** North + West + South (`11` Imps, Bats, Mimics) — introduces heavy brutes & Stone drops.
  - **Night 4:** 3–4 gates (`14` incl. Lantern Wisps) — teaches Lantern Spire / Spark weakness.
  - **Night 5:** 4 gates (`16` incl. Bramble Hounds) — teaches Spiked Fences & crowd control.
  - **Night 6:** 4 gates (`20` mixed assault).
  - **Night 7:** **The Hollow Stag** (North) + 4-gate escort (`16` total).
  - **Night 8+:** Endless scaling with deterministic **Endless Moon Modifiers** on Night 10+ (every 3rd/5th endless night cycles `harvest_moon` or `blood_moon`).
- **Progressive UI Disclosure:**
  - During Day 1 Steps 1–4, Tier 2+ locked items (`Moonbloom`, `Salt-Bell`) appear softly dimmed (`opacity: 0.45`, compact lock icon) without hiding them from view; the Wave Preview chip expands naturally at Step 5 (`build_tower`).
  - **Zero-Tower Guardrail:** If a player tries to start Night 1 with 0 towers built, show a brief non-blocking inline confirmation toast/prompt (*"No towers built yet — press Night again to brave the dark with Sparks alone!"*, armed for 4s).
  - **Skip & Replay:** Every Quest Pill includes a subtle `Skip` button (`skipOnboarding(state)`). Settings includes a `Replay Guided Hints` toggle (`restartOnboarding(state)`). Migrated v1 saves with `day > 1 || totalNightsSurvived > 0` automatically set `onboarding.active = false, step = 'complete'`.

---

## 4. Comfortable Dual-Platform UI & Controls Redesign

### 4.1 Break Out of the Phone Frame (`index.html`, `src/ui/styles.css`, `src/ui/hud.ts`)
- **Edge-to-Edge Viewport:** `#app` and `.hh-shell` fill `100vw × 100dvh` on ALL viewports. Remove `@media (min-width: 560px) { max-width: 454px }` completely!
- **Floating Translucent Pods:** Warm dark-plum glass (`rgba(26, 20, 42, 0.84)`, `backdrop-filter: blur(10px)`, warm amber `1px` border) anchored cleanly at screen edges so **80%+ of the viewport is live playable valley**.
- **Responsive Title Screen:** Full-bleed responsive composition — on wide desktops (`>= 900px`), displays the glowing cabin key art full-bleed with a rich asymmetric editorial scrim (crest + Continue/New Homestead CTAs comfortably framed on left/center-bottom without cropping the cabin); on mobile portrait, keeps the crisp vertical framing.
- **Custom Dark Scrollbars & High-Contrast Disabled States:** Style `scrollbar-color: rgba(246,183,86,0.45) rgba(20,15,34,0.8)` and `::-webkit-scrollbar` across all panels; disabled buttons keep high-contrast readable labels (`color: var(--parchment)`, `opacity: 0.72` border/bg) while highlighting ONLY the specific insufficient resource in soft coral (`#ff8a7a`).

### 4.2 Desktop Layout (`>= 900px` / fine pointer)
```
+---------------------------------------------------------------------------------+
| [☀ Day 1 · Guided Prep ⏸] [⚔ Night: N (5 Imps)]     [🪵22 🪨10 ✨30 🎃1⚡16/16]  | [Minimap 160x126]
| [❤ 100/100  🔥 75 Toasty]                                                       | [-][⌂][+] [🔊][📖][⚙]
| [✦ 5/6 Build a Candle Turret   Skip]                                            |
|                                                                                 |  +---------------+
|                                                                                 |  | Non-blocking  |
|                            FULLSCREEN 19×15 VALLEY                              |  | Right Drawer  |
|                              (LIVE CANVAS 60-120fps)                            |  | (360px wide)  |
|                                                                                 |  | Cabin / Guide |
|                                                                                 |  | Settings /    |
|                                                                                 |  | Inspector     |
|                                                                                 |  +---------------+
|                                                                                 |
|    [🌱 Tend T | 🔨 Build B]  [All 4 Seeds OR All 8 Structures (1–8)]  [🏡 C] [🔔 Night N]   |
+---------------------------------------------------------------------------------+
```
- **Top-Left Pod:**
  - Phase Pill (`☀ Day X · 1:30 [⏸]` or `🌙 Night X · N left [⏸]`) — clicking pauses/resumes Day **or** Night (real tactical pause!).
  - **Next-Night Wave Preview Chip** (`⚔ N • E · 8 Spookies` during Day; active remaining breakdown during Night). Hovering shows full per-gate monster counts + tactical counter hint AND illuminates glowing lane trails on the canvas!
  - Cabin Vitals Pill (`❤ HP` bar + `🔥 Warmth` badge). Clicking (or `C`) toggles the Cabin Side-Drawer.
- **Top-Center Floating Resource Bar:** `🪵 Wood`, `🪨 Stone`, `✨ Embers`, **Pantry Chip** (`🎃 N` — hover/click reveals all 4 crops `🎃 🫐 🦴 🌙` cleanly!), and `⚡ Energy` (softly hidden/muted during Night so `0/16` never flashes false alarm).
- **Top-Right Cluster:**
  - **Interactive Minimap (`src/ui/minimap.ts`, `160×126px`)**: Click or drag anywhere to pan camera; displays biome tints, paths, Cabin, tilled/ripe farm plots, structures, dormant/restored landmarks, active wave gates, pulsing red monster blips, and crisp camera frustum box.
  - Compact zoom & utility strip right beneath: `−` / `⌂` (recenter Cabin) / `+`, Audio Mute, Almanac (`📖`), Settings (`⚙`).
- **Bottom-Center Unified Dock:**
  - Mode Switch (`🌱 Tend [T]` during Day / `✨ Spark [T]` during Night, and `🔨 Build [B]`).
  - **Zero Hidden Items:**
    - In Tend (Day): All 4 Seed pills with hotkey badges `1–4`. Zero-stock pills display **`Buy 14✨`** (NEVER `+14✨`!) so cost is unmistakable.
    - In Build: **ALL 8 Structure pills visible simultaneously** in one crisp centered row with hotkey badges `1–8` (zero scrolling!).
    - In Spark (Night): Sleek Hearth Spark cooldown bar + active Brew buff badges + Quick-Stoke button when Warmth `< 70`.
  - Cabin button (`🏡 [C]` with subtle attention dot when upgradeable / chilly / Bramble unpetted) + Primary Action CTA (`🔔 Night [N]` during Day / `⚡ 1x/2x [F]` during Night — zero duplicate speed button!).
- **Non-Blocking Right Side-Drawer (`360px` wide):** Cabin Hearth, Field Guide, Settings, and Structure Inspector slide in cleanly on the right edge without darkening or burying the whole valley! (Opening Cabin/Guide/Settings softly pauses countdown/combat so you can browse safely; Structure Inspector stays live without pausing.)
- **Instant Hover Tooltips (`src/ui/tooltips.ts`) & World Cursor Action Chip:**
  - Hovering any Seed pill, Build pill, Resource pill, or Wave Preview shows an instant warm-parchment popover with stats, yields, synergies, and exact missing resource callouts.
  - Hovering any world tile shows a slim floating cursor chip powered by `getTileActionHint(state, col, row)` (e.g., `🪓 Chop Log (1⚡ → +4🪵)`, `🌾 Harvest Pumpkin (+10✨)`, `🏛 Restore Wishing Well (6🪵 6🪨)`, or in Build mode: live cost & exact invalid reason).

### 4.3 Mobile Touch Layout (`< 900px` / coarse pointer)
- Fullscreen edge-to-edge canvas with `env(safe-area-inset-*)` padding.
- **Slim Floating Top Bar:** Phase Pill (with Pause) + Compact Cabin Vitals + 4 core resources (`🪵 🪨 ✨ ⚡`) + collapsible Mini-Radar toggle (`🗺`) + Audio/Settings. Wave Preview chip sits cleanly below top-left alongside/above the compact Quest Pill (tappable to toggle glowing lane preview).
- **Zero Hidden Buildables on Mobile (`4×2` Compact Grid!):**
  - When in **Build** mode, the context tray renders a clean **4-column × 2-row grid** (`~90×46px` per button on `390px` width) so **ALL 8 structures (`Candle, Cannon, Snare, Spire` / `Bell, Fence, Torch, Scarecrow`) are 100% visible at once with zero horizontal scrolling!**
  - Above the Build grid or Seed row sits a sleek **1-line Selected Item Info Ribbon** (e.g. `🕯 Candle Turret · 9 Dmg · 3.2 Rng · Rapid lantern bolts`), replacing desktop hover tooltips cleanly.
- **Mobile Inspector & Drawers:** Compact slide-up bottom sheets (max 65% height) with smooth swipe-friendly scrollbars; selecting a tower gently nudges `Camera2D` upward if the bottom inspector would overlap the selected tile.
- **Touch Ergonomics:** Every interactive control `>= 44×44px` (`>= 46px` on dock & build tiles).

### 4.4 Conflict-Free Dual Input, Hotkeys & Critical Bug Fixes (`src/main.ts`)
- **Desktop Controls:**
  - **Left-Click:** Context action (Tend / Build / Inspect / Spark / Landmark). Dragging with Left Mouse Button in Tend mode during Day safely **paint-tends** matching farm actions (`harvest`, `water`, or `plant`) across neighboring plots (never accidentally chops obstacles on a farming sweep!).
  - **Camera Pan:** `WASD` / Arrow Keys, Right-Mouse Drag, Middle-Mouse Drag, or `Space` + Left-Drag.
  - **Camera Zoom:** Mouse Wheel (cursor-anchored), `+` / `-`, or HUD zoom buttons. `H` / `Home` smoothly centers on Cabin at `defaultZoom`.
  - **Right-Click Tap (`<= 6px` drag):** Cancels Build mode or closes Inspector.
  - **Keyboard Shortcuts (ignored if modifier keys held):**
    - `T`: Tend / Spark mode · `B`: Build mode · `Tab`: Toggle Tend/Build
    - `1–4`: Select Seed (in Tend Day) · `1–8`: Select Structure & enter Build mode
    - `C`: Toggle Cabin Drawer · `G`: Toggle Field Guide · `M`: Toggle Minimap
    - `Space`: Pause / Resume Day or Night · `F`: Toggle Night `1x` / `2x` Speed · `N`: Ring Dusk Bell (Start Night)
    - `U`: Upgrade inspected structure · `R`: Cycle tower targeting priority · `Delete`/`Backspace`: Salvage inspected structure
    - `Escape`: Layered dismiss (Close Modal → Close Inspector → Exit Build Mode)
- **Mobile Touch Controls:**
  - **1-Finger Tap (`<= 14px` movement):** Act on world tile/monster/drop.
  - **1-Finger Drag (`> 14px` movement):** Smooth inertial camera pan.
  - **2-Finger Pinch + Pan:** Midpoint-anchored zoom & pan; immediately cancels any pending single-finger tap so pinching never accidentally builds or spends energy!
- **Four Critical Live Bugs Explicitly Fixed:**
  1. **Night Combat Click-Through Fix (`#8`):** During Night in Tend/Spark mode, if tap/click is within `2.35` tiles of ANY live monster, ALWAYS treat as a combat attempt — if Spark is on cooldown, pulse the cooldown bar and emit subtle feedback, **NEVER fall through to open Cabin Modal or Structure Inspector!**
  2. **`450ms` Dawn Summary Input Grace (`#8`):** Record `dawnShownAt = performance.now()` when entering `dawn_summary`; ignore Dawn CTA clicks for `450ms` so frantic end-of-night clicks never skip rewards or till Day 2 grass.
  3. **Canonical `ActionReason` & Zero Duplicate Toasts (`#6`, `#7`, `#8`):** `simulation.ts` returns typed `ActionReason` values and stops emitting redundant `toast` events for standard action rejections (`no_energy`, `no_seeds`, `blocks_path`); `main.ts` formats every `ActionReason` cleanly in one place with a 1.2s identical-message dedupe guard.
  4. **Zero-Seed Auto-Switch + Consistent Icons (`#8`):** Planting the last seed of a type auto-switches `state.selectedSeed` to another owned seed (if any). All floating text uses `✨` for Embers (`+4✨`, `+10✨`), `🪵` Wood, `🪨` Stone, `⚡` Energy — never ambiguous `+4E`.

---

## 5. High-Impact Gameplay, Visual & Audio Upgrades

### 5.1 High-Joy Gameplay Upgrades (`src/game/*`)
1. ***Thronefall*-Style Daytime Wave Preview & Live Lane Paths:**
   - `getUpcomingWavePreview(state)` returns `{ nightNumber, activeGates, totalMonsters, modifier, summaryTip }` with per-gate monster counts & flying/boss flags.
   - `getPreviewLanePaths(state)` traces real polylines from each active Forest Gate to the Cabin using the cached flow field — when placing Fences in Build mode, the player sees monsters rerouting in real time!
2. **Toasty Empowered Hearth Spark:**
   - When Cabin Warmth is **Toasty (`>= 70`)**, Hearth Sparks upgrade from `14` single-target damage to **`18` damage with `0.85`-tile golden mini-splash**! Directly rewards cabin warmth care with visceral night-combat firepower.
3. **Bramble's "Lucky Paw":**
   - At Cabin Tier 2+, petting Bramble daily gifts **`+1` bonus seed** (50% Cinder Pumpkin, 30% Wisp Berry, 20% Bone Turnip) in addition to `+5✨ +15🔥`.
4. **Tower Targeting Priority (`closest` | `strongest` | `fastest`):**
   - Optional 1-click cycle (`cycleTowerTargeting(state, col, row)`) inside the Structure Inspector (and `R` hotkey) so strategy fans can aim Lantern Spires at `strongest` (Stag Boss/Mimics) or Candles at `fastest` (Bats/Hounds). Defaults to `'closest'` for zero beginner clutter.
5. **Endless Moon Modifiers (Night 10+):**
   - Deterministic `nightModifier: 'none' | 'harvest_moon' | 'blood_moon'`:
     - Every 3rd endless night (10, 13, 16...): **`harvest_moon`** — `+50%` Ember drops, slightly swifter Bats & Wisps, warm amber moonlight tint.
     - Nights 12, 17, 22... (Boss nights): **`blood_moon`** — crimson twilight hue, Stag Boss (twin Stags on Night 17+), extra Hounds & Stone/Ember rewards.
6. **Cached Binary-Heap Flow Field (`src/game/pathfinding.ts`):**
   - Replaces `O(V²)` linear extraction with a lightweight Binary Min-Heap + **grid topology version counter (`state.gridVersion`)**, caching the flow field across ticks until a structure or obstacle actually changes (~10× speedup on `19×15`).

### 5.2 Desktop-Grade Visuals & Rendering Engine (`src/render/*`)
- **Offscreen Terrain Cache (`src/render/terrainCache.ts`) + Frustum Culling:**
  - Pre-renders all 285 static ground tiles (biome grass tones, `fertile_glade` golden loam, stone trails, porch stones, tilled/wet furrows, subtle pine border shadows) to an offscreen canvas invalidated ONLY on tile ground mutation or discrete lighting mood-bucket change (12 buckets across day→dusk→night).
  - Strict camera frustum culling (`visibleCols/visibleRows ± 2` tile margin) across ground overlays, trees, crops, structures, monsters, lights, and particles → locked **60–120fps** at HiDPI on desktop and mobile.
- **Adaptive Quality Tier (`desktop-rich` vs `mobile-crisp`):**
  - Automatically detected (`viewport >= 900px && hardwareConcurrency >= 4` → `desktop-rich`, else `mobile-crisp`; user-overridable in Settings if desired).
  - `desktop-rich`: Higher-res `LightLayer` (`scale = clamp(dpr * 0.85, 1.0, 1.75)`), 500 particle cap, 48 fireflies, 32 autumn leaves, drifting forest mist ribbons, directional cabin window ground light spills, traveling autumn wind sway across foliage/crops.
  - `mobile-crisp`: Balanced `LightLayer` (`scale = clamp(dpr * 0.65, 0.75, 1.25)`), 220 particle cap, 20 fireflies, 14 leaves, crisp silhouettes.
- **New Bespoke Procedural Sprites (`src/render/sprites.ts`):**
  - Dormant & Restored visual states for all 4 Landmarks: **Forgotten Wishing Well** (mossy stonework → glowing moonwater bucket & ripples), **Ancient Runed Waystone** (cracked monolith → floating teal rune ring), **Wild Berry Thicket** (tangled thorny hedge → glowing violet-blue berry bush), **Hollow Hearth Stump** (dark carved trunk → glowing ember fairy-door hearth).
  - Ground **Wave-Lane Telegraph Motes** (flowing glowing dotted runes from active gates toward the Cabin).
  - **Diegetic Onboarding Pointer** (pulsing ground halo + bobbing golden lantern arrow).
- **Tactile Game Feel ("Juice"):**
  - Squash-and-stretch spring animations (`0.22s` elastic pop) on plant, water, harvest, build, upgrade, landmark restore, and obstacle chop recoil.
  - Magnetic arc-flying Ember trails when drops are collected (by player tap or Bramble).
  - Golden ember burst ring on Toasty Empowered Hearth Spark splash hits.

### 5.3 Spatial & Cozy Audio Polish (`src/audio/soundEngine.ts`)
- **Stereo Spatial Panning:** Routes world-positioned SFX through `StereoPannerNode` using `pan = clamp((event.x - camera.x) / halfViewTiles, -0.75, 0.75)` (gracefully bypassed if `StereoPannerNode` unavailable).
- **Cozy Hearth Crackle Bed:** Subtle procedural fireplace crackle modulated by Cabin Warmth tier (`toasty` warmest, `chilly` faint) and camera proximity to `CABIN_BOUNDS`.
- **Lush Music Warmth & Volume Sliders:** Lightweight zero-asset stereo feedback-delay warmth tail (`180ms` / `260ms`, subtle lowpass) on the kalimba/celesta bus, plus independent **Music Volume (0–100%)** and **SFX Volume (0–100%)** sliders alongside quick Mute toggles (persisted in `hollow_hearth_audio_v2` with v1 fallback).
- **New Procedural Cues:** Landmark restore chord fanfare, landmark daily blessing chime, onboarding step chime, subtle wooden hover tick (desktop, heavily throttled), 15-second Dusk warning chime, and directional wave-gate horn at Night start.

---

## 6. Lossless Save Migration (`version: 1` → `version: 2`)

- **Keys:** `SAVE_KEY = 'hollow_hearth_save_v2'`, `LEGACY_SAVE_KEY = 'hollow_hearth_save_v1'`.
- `loadFromStorage()` reads `SAVE_KEY` first; if absent, loads `LEGACY_SAVE_KEY` and transparently migrates it. `clearStorage()` clears both keys.
- **Deterministic Migration Algorithm (`deserializeState(raw)`):**
  1. If `parsed.version === 2`: run strict v2 validation (`19×15` grid, landmarks, onboarding, biomes, targeting) and return.
  2. If `parsed.version === 1`: run full v1 validation (`9×11` grid, all corruption checks preserved!).
  3. Build deterministic `19×15` v2 world via `createInitialState(v1.rngState)` (yielding outer biomes, outer obstacles, and 4 dormant quadrant landmarks).
  4. Clear generated obstacles/crops/structures inside the embedded core (`cols 6..12, rows 3..11`), then copy every `v1` interior tile `(c, r)` (`1..7, 1..9`) to **`(c + 5, r + 2)`** — preserving 100% of tilled plots, crops, structures (adding `targeting: 'closest'`), HP, levels, and obstacles!
  5. Discard v1's old perimeter forest/gate ring so the homestead opens seamlessly into the meadow, and ensure the 4 outer cardinal trails are clear of obstacles.
  6. Translate `cat` (`x, y, homeX, homeY`), `monsters`, `projectiles`, and `drops` coordinates by `(+5, +2)`.
  7. Upgrade `maxEnergy` to match v2 Cabin tier (`16/20/24/28`), capping `energy` cleanly; set `dayDuration = 90` (preserving `dayTimeLeft`); set `nightPaused = false`, `gridVersion = 1`.
  8. Set `onboarding`: if `v1.day > 1 || v1.totalNightsSurvived > 0`, mark `{ active: false, step: 'complete', ... }` so veteran players never get a tutorial popup; otherwise start fresh Day 1 onboarding.
  9. Validate the migrated v2 `GameState` before returning (returns `null` on any corruption).

---

## 7. Exact File Ownership & Shared Interface Contracts (Phase 2)

Phase 2 runs **3 parallel engineers** with **ZERO overlapping files**:

### Workstream A — Systems, Map, Save Migration & Balance (`systems-eng`)
- **Owns exclusively:**
  - `src/game/types.ts`
  - `src/game/config.ts`
  - `src/game/pathfinding.ts`
  - `src/game/simulation.ts`
  - `src/game/storage.ts`
  - `tests/*.test.ts` (all existing tests updated for `19×15` + new migration, onboarding, landmark, pathfinding perf, and 4-archetype balance soak tests)

### Workstream B — Camera, Renderer, Terrain Cache, Sprites, Lighting & Audio (`render-audio-eng`)
- **Owns exclusively:**
  - `src/render/camera.ts` *(new)*
  - `src/render/terrainCache.ts` *(new)*
  - `src/render/palette.ts`
  - `src/render/lighting.ts`
  - `src/render/sprites.ts`
  - `src/render/renderer.ts`
  - `src/audio/soundEngine.ts`

### Workstream C — Fullscreen HUD, Tooltips, Minimap, Styles & Input Integration (`ui-input-eng`)
- **Owns exclusively:**
  - `index.html`
  - `src/ui/styles.css`
  - `src/ui/tooltips.ts` *(new)*
  - `src/ui/minimap.ts` *(new)*
  - `src/ui/hud.ts`
  - `src/main.ts`

### Locked Cross-Module TypeScript Contract

#### A. Exports from `src/game/types.ts`
```ts
export const COLS = 19;
export const ROWS = 15;
export const SAVE_VERSION = 2;
export const V1_COLS = 9;
export const V1_ROWS = 11;
export const V1_OFFSET_COL = 5;
export const V1_OFFSET_ROW = 2;

export type GateDirection = 'north' | 'west' | 'east' | 'south';
export interface ForestGate extends GridCoord {
  readonly index: number;
  readonly direction: GateDirection;
  readonly label: string;
}

export const CABIN_BOUNDS = {
  minCol: 8,
  maxCol: 11,
  minRow: 6,
  maxRow: 8,
  centerX: 9.5,
  centerY: 7.0,
} as const;

export const CAT_HOME = { x: 8.55, y: 7.95 } as const;
export const STARTER_TORCH_COORD: GridCoord = { col: 7, row: 7 };
export const FOREST_GATES: readonly ForestGate[] = [
  { index: 0, col: 9, row: 0, direction: 'north', label: 'North Trail' },
  { index: 1, col: 0, row: 7, direction: 'west', label: 'West Trail' },
  { index: 2, col: 18, row: 7, direction: 'east', label: 'East Trail' },
  { index: 3, col: 9, row: 14, direction: 'south', label: 'South Trail' },
];

export type TileBiome = 'homestead' | 'meadow' | 'fertile_glade' | 'deep_woods' | 'forest_edge';
export type LandmarkType = 'wishing_well' | 'waystone' | 'berry_thicket' | 'hollow_stump';
export type TowerTargeting = 'closest' | 'strongest' | 'fastest';
export type NightModifier = 'none' | 'harvest_moon' | 'blood_moon';
export type LightSourceKind = 'cabin' | 'structure' | 'crop' | 'landmark' | 'projectile';

export type OnboardingStep =
  | 'harvest_crop'
  | 'plant_and_water'
  | 'clear_obstacle'
  | 'pet_cat'
  | 'build_tower'
  | 'start_night'
  | 'cast_spark'
  | 'day2_expand'
  | 'complete';

export interface OnboardingState {
  active: boolean;
  step: OnboardingStep;
  dismissed: boolean;
  completedFlags: {
    harvested: boolean;
    planted: boolean;
    watered: boolean;
    clearedObstacle: boolean;
    pettedCat: boolean;
    builtTower: boolean;
    startedNight: boolean;
    castSpark: boolean;
    day2Explored: boolean;
  };
}

export interface LandmarkInstance {
  type: LandmarkType;
  restored: boolean;
  usedToday: boolean;
  pulseTimer: number;
}

export type ActionReason =
  | 'out_of_bounds'
  | 'dawn_summary_active'
  | 'not_day'
  | 'not_night'
  | 'not_dawn_summary'
  | 'not_interactive'
  | 'cabin_level_required'
  | 'invalid_tile'
  | 'obstacle_present'
  | 'crop_present'
  | 'occupied'
  | 'landmark_present'
  | 'monster_present'
  | 'blocks_path'
  | 'no_energy'
  | 'no_seeds'
  | 'insufficient_resources'
  | 'no_structure'
  | 'no_landmark'
  | 'landmark_already_restored'
  | 'landmark_not_restored'
  | 'landmark_already_used'
  | 'landmark_passive'
  | 'max_level'
  | 'already_active'
  | 'already_full_hp'
  | 'already_full_warmth'
  | 'already_watered'
  | 'cooldown'
  | 'no_target'
  | 'open_cabin'
  | 'inspect_structure'
  | 'inspect_landmark'
  | 'landmark_restored'
  | 'landmark_used'
  | 'obstacle_cleared'
  | 'obstacle_damaged'
  | 'harvested'
  | 'watered'
  | 'tilled'
  | 'planted'
  | 'collected_drops'
  | 'spark_fired'
  | 'first_pet_bonus'
  | 'purr';

export interface ActionResult {
  ok: boolean;
  reason?: ActionReason;
}

export interface Tile {
  col: number;
  row: number;
  kind: TileKind;
  biome: TileBiome;
  tilled: boolean;
  obstacle: ObstacleInstance | null;
  crop: CropInstance | null;
  structure: StructureInstance | null;
  landmark: LandmarkInstance | null;
  decorVariant: number;
}

export interface StructureInstance {
  id: number;
  type: StructureType;
  level: number;
  hp: number;
  maxHp: number;
  cooldown: number;
  lastAngle: number;
  pulseTimer: number;
  targeting: TowerTargeting;
}

export interface LightSource {
  x: number;
  y: number;
  radius: number;
  color: string;
  flicker: number;
  sourceKind: LightSourceKind;
}

// GameEventKind adds: 'landmark_restore' | 'landmark_use' | 'onboarding_step'
// GameState adds: nightPaused: boolean; gridVersion: number; nightModifier: NightModifier; onboarding: OnboardingState;
```

#### B. Exports from `src/game/config.ts` & `src/game/simulation.ts`
```ts
// config.ts
export interface LandmarkDef {
  type: LandmarkType;
  name: string;
  col: number;
  row: number;
  cost: ResourceCost;
  lightRadius: number;
  lightColor: string;
  interactiveDaily: boolean;
  shortBenefit: string;
  description: string;
}
export const LANDMARK_DEFS: Record<LandmarkType, LandmarkDef>;
export function getNightModifier(night: number): NightModifier;

// simulation.ts
export interface OnboardingMeta {
  step: OnboardingStep;
  stepNumber: number; // 1..6 during Day 1, 0 when night/day2/complete
  totalDay1Steps: number;
  title: string;
  detail: string;
  targetCoord: GridCoord | null;
  targetCat: boolean;
  focusControl: 'build_btn' | 'dusk_bell' | 'cabin_btn' | null;
  recommendedBuildCoords: readonly GridCoord[];
  showNorthLaneHint: boolean;
}

export interface WaveGatePreview {
  gateIndex: number;
  direction: GateDirection;
  label: string;
  counts: Partial<Record<MonsterType, number>>;
  total: number;
  hasFlying: boolean;
  hasBoss: boolean;
}

export interface WavePreview {
  nightNumber: number;
  modifier: NightModifier;
  totalMonsters: number;
  gates: readonly WaveGatePreview[];
  countsByType: Partial<Record<MonsterType, number>>;
  hasFlying: boolean;
  hasBoss: boolean;
  tip: string;
}

export interface LanePathPreview {
  gateIndex: number;
  direction: GateDirection;
  points: readonly { x: number; y: number }[]; // world-space polyline gate -> cabin
}

export type TileHintAction =
  | 'harvest'
  | 'water'
  | 'plant'
  | 'till'
  | 'chop'
  | 'mine'
  | 'clear_bramble'
  | 'open_cabin'
  | 'inspect_structure'
  | 'restore_landmark'
  | 'use_landmark'
  | 'inspect_landmark'
  | 'pet_cat'
  | 'build'
  | 'spark'
  | 'none';

export interface TileActionHint {
  action: TileHintAction;
  label: string;
  sublabel?: string;
  energyCost: number;
  cost?: ResourceCost;
  affordable: boolean;
  reason?: ActionReason;
}

export function getOnboardingMeta(state: GameState): OnboardingMeta | null;
export function skipOnboarding(state: GameState): ActionResult;
export function restartOnboarding(state: GameState): ActionResult;
export function notifyCabinOpened(state: GameState): void;
export function getUpcomingWavePreview(state: GameState): WavePreview;
export function getPreviewLanePaths(state: GameState): LanePathPreview[];
export function getTileActionHint(
  state: GameState,
  col: number,
  row: number,
  mode: 'tend' | 'build',
  selectedBuild: StructureType,
): TileActionHint;
export function restoreLandmark(state: GameState, col: number, row: number): ActionResult;
export function useLandmark(state: GameState, col: number, row: number): ActionResult;
export function cycleTowerTargeting(state: GameState, col: number, row: number): ActionResult;
```

#### C. Renderer / Camera / Audio Contract (`src/render/*`, `src/audio/*`)
```ts
// src/render/camera.ts
export interface CameraViewport {
  x: number; y: number; zoom: number;
  cssWidth: number; cssHeight: number;
  minCol: number; maxCol: number; minRow: number; maxRow: number;
}
export class Camera2D {
  resize(cssWidth: number, cssHeight: number, isMobile: boolean): void;
  panByScreenDelta(dxPx: number, dyPx: number): void;
  fling(vxPxPerSec: number, vyPxPerSec: number): void;
  zoomAtScreenPoint(factor: number, screenX: number, screenY: number): void;
  zoomStep(deltaSign: 1 | -1): void;
  focusOn(worldX: number, worldY: number, zoom?: number): void;
  resetToCabin(): void;
  update(dt: number): void;
  worldToScreen(wx: number, wy: number): { x: number; y: number };
  screenToWorld(sx: number, sy: number): { x: number; y: number; col: number; row: number } | null;
  getViewport(): CameraViewport;
}

// src/render/renderer.ts
export interface RenderOverlayState {
  mode: 'tend' | 'build';
  selectedBuild: StructureType;
  inspectedTile: { col: number; row: number } | null;
  hoveredTile: { col: number; row: number } | null;
  showWavePreviewLanes: boolean;
  qualityTier: 'desktop-rich' | 'mobile-crisp';
}
export interface ThreatIndicatorHit {
  worldX: number;
  worldY: number;
}
// GameRenderer exposes:
// - getCamera(): Camera2D
// - hitTestEdgeIndicator(offsetX: number, offsetY: number): ThreatIndicatorHit | null
// - invalidateTerrain(): void

// src/audio/soundEngine.ts
// Adds:
// - playEvents(events: readonly GameEvent[], listenerX?: number, halfViewCols?: number): void
// - updateAmbience(phase: Phase, dtSeconds: number, warmth?: number, cameraDistToCabin?: number): void
// - playHoverTick(): void
// - setMusicVolume(v: number): void; getMusicVolume(): number;
// - setSfxVolume(v: number): void; getSfxVolume(): number;
```

---

## 8. Verification & Acceptance Criteria (Phase 3)

### 8.1 Automated Unit, Migration, Perf & Multi-Archetype Balance Soak (`npm test`)
All tests run in parallel via Vitest on the desktop's 16-core CPU (`tsc --noEmit` = 0 errors, `npm run build` succeeds cleanly):
1. **Core Gameplay & Geometry Tests:** Updated `farming.test.ts`, `building-and-cabin.test.ts`, `combat-and-waves.test.ts`, `palette.test.ts`, `pathfinding.test.ts` validating `19×15` bounds, `fertile_glade` harvest bonuses, all 4 Landmarks (restore, daily use, passive bonuses, lighting), Toasty Empowered Spark splash, Bramble Lucky Paw, tower targeting priority, and `getTileActionHint`.
2. **Pathfinding Performance Test:** 100 `computeFlowField` calls on `19×15` execute in `< 20ms`, and cached flow field avoids recomputation when `gridVersion` is unchanged.
3. **Save Migration (`v1 → v2`) & Corruption Suite (`storage.test.ts`):**
   - Losslessly migrates `v1` Day, Night (with active monsters/projectiles/drops), and Dawn saves into `19×15` at exact `(+5, +2)` offset, keeping 100% of crops/structures/resources and marking veteran saves `onboarding.active = false`.
   - Still rejects malformed/corrupted `v1` and `v2` payloads cleanly.
4. **Onboarding FSM Tests:** Full step-by-step progression, out-of-order completion resilience, Day 1 auto-pause while active, Skip & Restart transitions.
5. **Multi-Archetype Monte Carlo Balance Soak (`balance-soak.test.ts`):**
   - `BeginnerBot` (follows onboarding, minimal towers, light sparks): **100% survival Nights 1–3** across 10 seeds, Night 1 ending Cabin HP `>= 75%`.
   - `CozyFarmerBot` (farm-first + Wishing Well & Berry Thicket + brews + modest towers): **100% survival Nights 1–7 + Stag Boss defeat** across 5 seeds.
   - `DefenseArchitectBot` (Waystone & Hollow Stump + chokepoint killboxes): **100% survival Nights 1–10** across 5 seeds.
   - `BalancedHomesteadBot` (all 4 landmarks + Cabin T1→T4 + full economy/defense): **100% survival Nights 1–12 + Night 7 & Night 12 Bosses** across 5 seeds; night duration `15s–70s`; zero NaN/negative/soft-lock invariants.

### 8.2 Real Browser Playtest Checklist (`playtester` — Desktop `1280×800` + Mobile `390×844`)
- **Zero Console Errors / Exceptions** across full session + reload/Continue + v1 localStorage save injection migration test!
- **Desktop (`1280×800`) Verification:**
  - Fullscreen edge-to-edge valley (zero 454px phone bezel!), smooth 60fps pan (`WASD`, Right-drag) & wheel zoom, interactive Minimap click-to-pan, recenter `H` hotkey.
  - Complete Day 1 Onboarding flow without timer panic, without North Gate obscured, and without confusing `+14✨` buy labels; North-only Night 1 feels clear and triumphant.
  - All 8 structures visible at once in Build mode with hover tooltips + live range & lane-redirection preview; non-blocking Right Side-Drawer for Cabin/Guide/Settings/Inspector; custom dark scrollbars.
  - Hold-drag paint-tend across crops; Night combat rapid-clicking near towers/Cabin NEVER opens modals; `450ms` Dawn Summary grace prevents accidental dismissal.
  - Restore at least 1 Quadrant Landmark and verify visual transformation + effect.
- **Mobile (`390×844`, DPR 2, touch) Verification:**
  - Clean fullscreen canvas, 1-finger inertial pan, 2-finger pinch zoom without accidental taps.
  - All 8 structures 100% visible in the 4×2 mobile Build grid + 1-line stat ribbon; all tap targets `>= 44px`.
  - Off-screen monster edge chevron appears when zoomed in during Night and pans to threat on tap.
- **Before vs After Screenshot Comparison:** Capture matching `1280×800` desktop and `390×844` mobile screenshots (Title, Day 1 Onboarding, Build + Wave Lane Preview, Cabin Side-Drawer, Night Combat + Lighting/Mist, Zoomed-Out `19×15` Valley with Landmarks) to compare directly against the v1.0 baseline.
