# Hollow Hearth — Revision 2.0

A cozy-spooky Halloween farming, cabin life-sim, base-builder, and nighttime tower-defense game where you tend a crooked wooden cabin in an autumn forest valley, restore ancient glades, grow ghostly crops, build lantern defenses, and survive waves of nighttime monsters.

Playable edge-to-edge as a zero-dependency standard Web App / Progressive Web App (PWA) across **Desktop**, **32:9 Super-Ultrawide OLED monitors (`5120×1440`)**, **Large 4K OLED TVs (`3840×2160`)**, **OLED Touchscreen Laptops** (hybrid touch + trackpad pinch/pan + mouse + keyboard), and **OLED Smartphones** (portrait & dedicated compact landscape, e.g. Pixel 11 Pro) — with offline support, automatic `localStorage` saving (lossless **v1 → v2 migration**), and **Portable Save Codes** to carry your homestead across devices.

## Play Anywhere (Including via Antigravity Remote Control)

Hollow Hearth is a 100% pure, standard web app with zero vendor lock-in:

- **Play via Antigravity (Remote Control on Phone or Laptop):** With Antigravity **Remote Control** enabled on your home machine, run `npm run preview` (serves `http://localhost:4173` on loopback with `allowedHosts: true` configured in `vite.config.ts`) and open the forwarded `http://localhost:4173` preview directly in the **Antigravity Mobile App** or **`antigravity.google.com`** browser!
- **Cross-Device Save Transfer:** Open **Settings → Portable Save Code** (`📋 Copy Code` / `📥 Load Code`) to move your homestead cleanly between your Windows Desktop, 4K OLED TV, touchscreen laptop, and phone (supports both v1 and v2 saves).
- **Adaptive Multi-Device OLED Scaling (Zero Duplicated UI):**
  - **32:9 Super-Ultrawide (`5120×1440`):** Single centered `19×15` valley with deep obsidian OLED wings and an ergonomic centered `1920px` HUD safe zone + radial-framed Title Screen.
  - **Large 4K OLED TV (`3840×2160`):** Automatic `160%` 10-foot UI scaling (`Auto / 100% / 115% / 130% / 160% TV` in Settings), overscan-safe corner framing, `128px` terrain tiles, and smart `<= 8.5M px` / `<= 4096` buffer caps for smooth 120Hz.
  - **Touchscreen Laptop (`>= 900px`):** Dynamic hybrid touch mode (`.is-touch-input` clears hover chips and reveals a 1-line item info ribbon), silky trackpad pinch-to-zoom (`Ctrl+Wheel`), and smooth 2-finger trackpad panning (toggleable in Settings).
  - **OLED Smartphone Portrait & Compact Landscape (`412×915` / `915×412`):** Dedicated Compact Landscape tier (>72% unobstructed playfield, all 8 buildables in 1 compact row, 2-column horizontal Title Screen), 4-side `env(safe-area-inset-*)` punch-hole padding, `overscroll-behavior: none`, and `<= 2.25` coarse-pointer DPR capping for cool 120Hz OLED play.

## Features (Revision 2.0)

- **Expansive `19×15` Autumn Valley (~3.5× Playable Area):** Explore 4 distinct micro-biomes — the sunny **Homestead Core**, surrounding **Autumn Meadow**, the sunlit southern **Fertile Glade** (`+25%` double-harvest chance & `+2✨` bonus Embers), and the outer **Deep Woods** — with smooth damped `Camera2D` pan/zoom, an interactive **Minimap**, and clickable off-screen threat indicators.
- **4 Discoverable & Restorable Quadrant Landmarks:**
  - **Forgotten Wishing Well (NW):** Free daily blessing (`0⚡`) restores `+4⚡` Energy and waters up to 4 dry crops.
  - **Ancient Runed Waystone (NE):** Permanent spectral light, `+15%` range to nearby towers, and `+10%` global Ember drops.
  - **Wild Berry Thicket (SW):** Free daily harvest (`0⚡`) for `+1 Ghostberry`, `+8✨`, and a 50% chance of a bonus seed.
  - **Hollow Hearth Stump (SE):** Reduces Dawn warmth decay by 6 and grants `+4🪵 +2🪨` every Dawn.
- **Zero-Friction Guided Onboarding:** Calm auto-paused Day 1 *Guided Prep* with diegetic world pointers, instant Day 1 ripe pumpkin harvest, Bramble porch petting, North-only triumphant Night 1 wave, 1-click Skip, and Settings replay (automatically bypassed for migrated veteran saves).
- **Comfortable Dual-Platform UI:**
  - **Desktop:** Edge-to-edge fullscreen canvas, floating translucent glass pods, non-blocking Right Side-Drawer (Cabin, Field Guide, Settings, Inspector), all 8 buildables visible at once (`1–8` badges), rich hover tooltips, live World Cursor Action Chips, Pantry popover, and hold-drag paint-tend farming.
  - **Mobile:** Edge-to-edge fullscreen canvas, conflict-free 1-finger inertial pan & 2-finger pinch zoom, collapsible Mini-Radar, and an all-8-visible `4×2` Build grid with a crisp selected-item stat ribbon.
- **Cabin Life-Sim & Hearth Care:** Stoke the hearth to keep Warmth *Toasty* (widens light, speeds towers, boosts double harvests, and empowers **Hearth Sparks** with bonus splash damage!), upgrade your cabin through 4 visual tiers (*Drafty Shanty* → *Lantern Cottage* → *Witchwood Manor* → *Hearth Sanctuary*), brew cozy kitchen treats (*Pumpkin Spice Cider*, *Ghostberry Jam*, *Warding Incense*), and pet **Bramble the Black Cat** on the porch (who gifts a daily bonus seed at Cabin Tier 2+).
- **Zero-Energy Cozy Farming:** Clear logs, boulders, and brambles to expand your clearing, then till, plant, water, and harvest 4 Halloween crops (*Cinder Pumpkin*, *Wisp Berry*, *Bone Turnip*, and *Moonbloom*). Planting, watering, harvesting, landmark blessings, and petting Bramble all cost `0⚡` Energy.
- **Tactical Night Defense & Wave Forecasting:** Plan ahead with *Thronefall*-style **Daytime Wave Forecasts** and glowing live flow-field lane trails. Build *Briar Fences* (upgradeable to Spiked Iron), *Hearth Torches*, *Scarecrows*, and 5 upgradeable Halloween towers (*Candle Turret*, *Jack-o'-Cannon*, *Bramble Snare*, *Lantern Spire*, and *Salt-Bell Ward*) with selectable targeting priorities (`Closest`, `Strongest`, `Fastest`), binary-heap cached pathfinding, and **Endless Moon Modifiers** (*Harvest Moon* & *Blood Moon*) past Night 10.
- **Rich Lighting & Spatial Procedural Web Audio:** Adaptive `desktop-rich` / `mobile-crisp` rendering with offscreen terrain caching, frustum culling, dynamic Day → Dusk → Night → Dawn lightmaps, directional cabin window spills, drifting forest mist, and zero-dependency Web Audio with stereo spatial panning, fireplace hearth crackle, and independent Music/SFX volume sliders.

## Desktop Controls & Hotkeys

- **Camera:** `WASD` / Arrow Keys, Right-Drag, Middle-Drag, or `Space` + Left-Drag to pan · Mouse Wheel / `+` / `-` to zoom · `H` / `Home` to recenter on Cabin · Click/drag **Minimap** (`M` to toggle)
- **Modes & Quick-Select:** `T` Tend / Spark · `B` Build · `Tab` toggle mode · `1–4` Seeds (Day Tend) · `1–8` Structures (Build) · Hold Left-Drag across crops to paint-tend
- **Drawers & Inspector:** `C` Cabin Hearth · `G` Field Guide · `U` Upgrade / Restore / Claim · `R` Cycle Tower Targeting · `Delete` / `Backspace` Salvage · `Right-Click` / `Esc` Cancel or Close
- **Time & Combat:** `Space` Pause / Resume Day or Night · `N` Ring Dusk Bell (Start Night) · `F` Toggle Night `1x` / `2x` Speed

## Local Development

```bash
npm install
npm run dev      # Start local dev server
npm test         # Run full Vitest suite (unit, v1->v2 migration, perf & 4-archetype Monte Carlo balance soak)
npm run typecheck
npm run build    # Typecheck & build production bundle into dist/
npm run preview  # Preview production build locally
```
