# Hollow Hearth — Game Design Specification

**Date:** 2026-12-24
**Genre:** Cozy-Spooky Mobile Farming, Cabin Life-Sim, Base Builder & Nighttime Tower Defense
**Target Platform:** Mobile-first Progressive Web App (Portrait 360×800 – 430×932 primary; centered handheld frame on tablet/desktop), deployed to Cloudflare Workers Static Assets.

## 1. Vision & Core Pillars

**Hollow Hearth** is a warm, atmospheric, one-thumb-friendly mobile game set in a crooked wooden cabin nestled inside an autumn Halloween forest.

1. **Cozy-Spooky Atmosphere:** Warm hearth firelight against indigo twilight pines, drifting autumn leaves, fireflies, glowing jack-o'-lanterns, and adorable-yet-eerie nighttime visitors. Dynamic Day → Dusk → Night → Dawn lighting with real flickering radial light pools in the dark.
2. **Cabin Care & Life-Sim:** Stoke the hearth to keep Warmth high (widens night light, speeds towers, boosts double harvests), repair and upgrade the cabin across 4 architectural tiers, brew cozy kitchen treats (Pumpkin Spice Cider, Ghostberry Jam, Warding Incense), and pet **Bramble the Black Cat** on the porch.
3. **Simple Farming:** Clear wild logs, rocks, and brambles to expand your sunny garden. Smart one-tap interaction tills, plants, waters, and harvests 4 Halloween crops (Cinder Pumpkin, Wisp Berry, Bone Turnip, Moonbloom) with 0-energy watering/planting/harvesting so farming stays breezy and joyful.
4. **Base Building:** Place Briar Fences (upgradeable to Spiked Iron), Hearth Torches (light + tower haste aura), Scarecrows (farm aura), and 5 Halloween defense towers anywhere on cleared interior tiles.
5. **Nighttime Survival & Tower Defense:** When Dusk falls (or immediately when tapping **Start Night**), monsters emerge from 4 forest trails using dynamic weighted pathfinding toward your cabin. Defend with your towers AND actively tap monsters to fling **Hearth Sparks** from your lantern, collect dropped **Ember Shards**, and watch Bramble scoop loot. Forgiving Dawn recovery ensures your cozy homestead is never wiped out.

## 2. World Layout & Controls

- **Grid:** `9 columns × 11 rows` (`COLS = 9, ROWS = 11`), single-screen portrait layout with no fiddly camera scrolling.
- **Outer Rim:** Dense Whispering Pines framing the clearing except 4 Forest Entry Gates: North `(4, 0)`, West `(0, 5)`, East `(8, 5)`, South `(4, 10)`.
- **Cabin Footprint:** 3×2 tiles occupying `cols 3..5, rows 4..5`, with porch facing South at `(4, 6)` and Bramble lounging near `(3.55, 5.95)`.
- **Starting Clearing (Day 1):**
  - 6 pre-tilled garden plots south of the cabin (`(2,6)`, `(3,6)`, `(5,6)`, `(6,6)`, `(3,7)`, `(5,7)`), 2 pre-planted & watered Cinder Pumpkins at `(3,6)` and `(5,6)`.
  - 1 pre-built Hearth Torch at `(2,5)`.
  - Clear walkways from all 4 forest gates to the cabin.
  - 18 scattered obstacles (`wood` logs, `stone` mossy rocks, `bramble` thickets) around the outer clearing.
- **Mobile Touch Modes:**
  - **Tend (Default):** Context-sensitive one-tap — chop/mine obstacles (1 energy), till grass (1 energy), plant selected seed (0 energy), water dry crop (0 energy), harvest ripe crop (0 energy), open Cabin drawer on cabin tap, pet Bramble on cat tap, inspect/upgrade/salvage on structure tap. During Night, tapping near a monster launches a Hearth Spark (0.65s cooldown) and tapping near an Ember drop collects it.
  - **Build:** Highlights valid buildable tiles; tapping a tile places the selected structure immediately if affordable.

## 3. Economy, Crops, Cabin & Combat Numbers

- **Starting Resources:** `wood: 18`, `stone: 10`, `embers: 30`, `energy: 12 / 12`, `warmth: 75 / 100`, `seeds: { pumpkin: 5, wispberry: 2, boneturnip: 0, moonbloom: 0 }`.
- **Obstacles:**
  - `wood` (2 taps, 1 energy per tap): yields `4 Wood` on clear.
  - `stone` (2 taps, 1 energy per tap): yields `3 Stone + 1 Ember` on clear.
  - `bramble` (1 tap, 1 energy): yields `2 Wood + 1 Pumpkin Seed` on clear.
- **Crops:**
  - `pumpkin` (Seed 5E): 2 growth points to mature (watered = +2/night, dry = +1/night). Yields `1 Pumpkin + 10 Embers` (+40% chance of 1 Pumpkin Seed).
  - `wispberry` (Seed 10E): 2 growth points to mature; regrows back to stage 1 after harvest. Yields `1 Ghostberry + 8 Embers`.
  - `boneturnip` (Seed 14E): 2 growth points (hardy: grows +1 even dry, +2 watered; watered harvest bonus +4 Embers). Yields `1 Bone Turnip + 22 Embers + 2 Stone`.
  - `moonbloom` (Seed 18E, Cabin Tier 2+): 2 growth points; regrows to stage 1; emits moonlight (2.0 tiles) and slows monsters within 1.6 tiles by 20% when mature. Yields `1 Moonbloom + 16 Embers`.
- **Cabin Tiers (1–4):**
  - Tier 1 (*Drafty Shanty*): `100 Max HP`, `12 Max Energy`.
  - Tier 2 (*Lantern Cottage*): `24W, 14S, 35E` → `160 Max HP`, `15 Max Energy`, unlocks `moonbloom` & `salt_bell`.
  - Tier 3 (*Witchwood Manor*): `40W, 26S, 75E` → `240 Max HP`, `18 Max Energy`, `+10%` global tower damage.
  - Tier 4 (*Hearth Sanctuary*): `60W, 40S, 130E` → `340 Max HP`, `22 Max Energy`, cabin hearth auto-fires golden ward spark every 2.5s at night.
- **Kitchen Brews:**
  - *Pumpkin Spice Cider* (`2 Pumpkins`): Refills Energy to Max + `ciderBuff` (+25% tower fire rate for current/next night).
  - *Ghostberry Jam* (`2 Ghostberries`): Heals Cabin `+55 HP` + `catZoomies` (Bramble auto-collects drops & swipes monsters for 12 dmg).
  - *Warding Incense* (`1 Moonbloom + 4 Wood`): `incenseBuff` (-20% monster movement speed for current/next night).
- **Warmth Tiers:** `>=70` Toasty (+15% tower haste, 4.4 light radius, +20% double harvest); `35..69` Cozy (3.4 light); `<35` Chilly (-10% tower haste, 2.4 light). Decays 18 at Dawn. Stoke Hearth costs `3 Wood` (or `4 Embers` if Wood < 3) for `+30 Warmth`.
- **Structures (Upgradeable Lv 1 → 3):**
  - `candle` (8W, 2S, 10E): Dmg 9, Range 2.8, Rate 1.8/s, light 2.2.
  - `pumpkin_cannon` (10W, 4S, 12E): Dmg 18, Range 3.1, Rate 0.72/s, Splash 1.15, light 2.6.
  - `bramble_snare` (10W, 4S, 14E): Dmg 6 pulse, Range 2.2, Rate 0.8/s, Slow 40% for 2.2s.
  - `lantern_spire` (10W, 6S, 18E): Dmg 22, Range 3.5, Rate 0.95/s, 1.5× vs Wisps & Boss, light 3.2.
  - `salt_bell` (12W, 8S, 22E, Cabin Lv 2+): Dmg 14 AoE, Range 2.1, Rate 0.45/s, Knockback 0.7 + Stun 0.9s.
  - `fence` (4W): 75 HP barricade (Lv 2: 140 HP + 6 thorns; Lv 3: 220 HP + 12 thorns).
  - `torch` (5W, 4E): Light 2.8 + gives adjacent towers (`dist <= 1.55`) `+15%` attack speed.
  - `scarecrow` (10W, 8E, 1 Pumpkin): Adjacent crops (`dist <= 2.1`) gain `+45%` double harvest & auto-watered at Dawn.
- **Monsters:** `imp`, `bat` (flying), `mimic` (heavy, drops stone), `wisp` (flying, 25% resist non-lantern, 1.5× weak to lantern & spark), `hound` (2× fence dmg), `stag_boss` (Night 7 & every 5th night thereafter, summons wisps).
- **Day/Night Timing:**
  - Daytime defaults to 75 seconds with an optional **Chill Pause** toggle and an instant **Ring Dusk Bell (Start Night)** CTA.
  - Nighttime supports `1x` / `2x` speed toggle.
  - Defeat recovery: If Cabin HP reaches 0, night ends safely at Dawn, Cabin restores to 50% Max HP, player loses 20% of loose Embers (max 15), and can retry that same night number without losing buildings or crops.

## 4. Technical & Visual Constraints

- TypeScript strict mode (`tsc --noEmit` must exit 0).
- Zero external runtime dependencies beyond Vite build tooling (lightweight mobile bundle, instant boot).
- Procedural Web Audio API sound engine with independent Music/SFX toggles, cleanly unlocked on first gesture.
- Bespoke generated art assets (`public/art/`) for Title Key Art & PWA App Icons (192×192, 512×512, apple-touch-icon).
- Full PWA manifest + offline Service Worker + safe-area insets + `localStorage` autosave with schema versioning (`version: 1`).
- Deployed live to Cloudflare Workers Static Assets so it is playable directly on mobile over HTTPS.
