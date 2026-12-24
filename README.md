# Hollow Hearth — Revision 3.0

**A cozy-spooky open-island Halloween township, farming, pet-companion, and mist-defense game** built from the ground up with TypeScript, HTML5 Canvas 2D, and procedural Web Audio — with **zero runtime dependencies**.

Begin at a warm, lantern-lit autumn Cabin nestled in the Whispering Pine Woods, surrounded by swirling **Ancient Island Miasma** and an endless moonlit sea. Push back the mist with Hearth Beacons, Lantern Spires, and six Biome Shrines; rescue quirky autumn villagers and welcome newcomers at the Old Ferry Pier; grow glowing crops, brew spiced remedies, befriend six magical pets starting with **Bramble the Black Cat**; and defend your growing coastal hamlet from nighttime rolling **Sea-Fog** until you light the **Grand Harbor Lighthouse**.

---

## Key Features (Revision 3.0)

### 1. Procedural Open Halloween Island & Dual-Layer Fog
- **Seeded Open-Island Worldgen (`64×64`, `80×80` default, or `96×96`):** Deterministic radial-continent generator with organic dual-grid rounded coastlines, sandy coves, natural clearing guarantees, and custom seed sharing on New Island creation.
- **7 Distinct Halloween Biomes + Surrounding Animated Ocean:**
  1. **Whispering Pine Woods** (starter sanctuary & Cabin clearing)
  2. **Pumpkin Patch Hollow** (fertile autumn loam & gourd vines)
  3. **Misty Saltmarsh** (peat bogs, reeds & Wisp Berries)
  4. **Moonlit Graveyard** (mossy flagstones, Moonbloom & Spectral Dust)
  5. **Cinder Orchard** (perennial Cinder Apples & spiced cider bluffs)
  6. **Obsidian Crags** (basalt cliffs & Witchstone veins)
  7. **Haunted Shoals** (coastal sands, Sea Salt, Old Ferry Pier & Sunken Lighthouse Cape)
- **Two-Layer Fog Field:**
  - **Layer 1 — Reclaimable Ancient Island Miasma:** Shrouds the wild island in desaturated twilight mist with mystical glowing Shrine beacons peeking through. Permanently pushed back by Cabin Hearth upgrades (Tiers 1–4), Hearth Beacons, Lantern Spires, and 6 Biome Shrines, revealing lush storybook autumn ground.
  - **Layer 2 — Nighttime Rolling Sea-Fog:** Creeps off the ocean at dusk onto beaches and unreclaimed wilds carrying Halloween fog-beasts (*Fog Wisp, Briar Stalker, Bog Wraith, Saltbone Raider, Cinder Imp, Dread Lantern, Hollow Shambler,* and *Brine Leviathan Herald*), and recedes into morning dew at dawn.
- **Grand Harbor Lighthouse Finale & Endless Modes:** Reclaim the island and light the Grand Harbor Lighthouse to banish Ancient Miasma forever, then continue in **Peaceful Eternal Autumn** or opt into voluntary **Coastal Fog Raids** and **All Hallows' Lantern Festivals**.

### 2. Cozy Township Life-Sim & Pet Companions
- **8 Simple Halloween Town Jobs:** *Woodcutter, Pumpkin Farmer, Stone Mason, Tinker & Carpenter, Apothecary, Lanternsmith, Night Watch Constable,* and *Baker & Innkeeper* — each paired with a dedicated workplace building, trait affinities, and visual attire.
- **24 Buildable Structures:** Organized across **Homes**, **Workplaces**, **Defense & Light**, and **Cozy Decor** (including Cottage, Lantern Townhouse, Lumber Mill, Farmstead Shed, Mason's Yard, Tinker's Shed, Apothecary Hut, Lantern Workshop, Watchpost, Hearth Bakery, Hearth Beacon, Lantern Spire, Candle Turret, Jack-o'-Cannon, Briar / Iron Fence, Salt-Bell Ward, Cobble Path, Lantern Post, Carved Bench, and more).
- **Living Villagers with Circadian Schedules & Relationships:**
  - 6-block daily routine (*Dawn Wake → Morning Work → Midday Break → Afternoon Work → Dusk Gather → Night Rest / Night Watch*).
  - **5-Heart Player Bonds** (Chat, Gift favorite items, Cozy Favors) + **Villager↔Villager Friendships** that brighten town morale and unlock **Lantern Nights**.
  - **Zero-Tedium Automation:** Tinkers automatically construct blueprints 2× faster and auto-repair battered structures every Dawn & Dusk; Farmers tend nearby plots; Lanternsmiths fuel Beacons to Overbright; Bakers lift town morale.
- **6 Crops & 6 Hearth/Apothecary Recipes:** *Cinder Pumpkin, Wisp Berry, Bone Turnip, Moonbloom, Cinder Apple* (perennial), and *Salt Lavender*, crafted into *Pumpkin Spice Cider, Ghostberry Jam, Warding Incense, Bog-Peat Hearth Oil, Ward Crystal,* and *All Hallows' Feast*.
- **6 Adoptable Magical Companions (1★–5★ Affection):** Start with **Bramble the Black Cat** (`🐈‍⬛`, Dawn seed gifts + Cabin Hearth warmth), and rescue/adopt **Poe the Velvet Raven** (mist Shrine scout), **Pip the Moss-Backed Toad** (morning crop watering), **Wisp the Spectral Hound Pup** (wave alerts + enemy slow/stealth reveal), **Ember the Autumn Pumpkin Fox** (moving warmth aura + foraging), and **Pipistrelle the Velvet Moon Bat** (night tower range boost).

### 3. Multi-OLED Viewport Scaling, PWA & Lossless Saves
- **5 Adaptive Multi-OLED Profiles:** Automatically scales HUD density, typography, touch hit-targets (`≥ 48px`), safe-area insets, and camera zoom across **Desktop / Ultrawide**, **32:9 Super-Ultrawide** (centered HUD safe rail), **4K OLED TV (`160%` 10-foot UI + full Gamepad D-pad focus)**, **Hybrid Touch Laptop (`700ms` touch hysteresis)**, **Mobile Portrait**, and **Mobile Compact Landscape** (`≤ 559px` height).
- **Offline PWA + Antigravity Remote Control Ready:** Ships with `public/manifest.webmanifest` and `public/sw.js` for installable offline play, plus full keyboard/gamepad/pointer responsiveness.
- **Lossless Save Migration & Portable Save Codes:**
  - Automatically migrates legacy **v1** and **v2** saves cleanly into **Rev 3.0** (`v1 → v2 → v3`) via IndexedDB + `localStorage` fallback.
  - Export/import compact **`HH3.`** compressed seed+delta Portable Save Codes anytime in Settings.

---

## 10-Layer Modular Architecture

Hollow Hearth Rev 3.0 enforces strict one-way layering with **zero DOM, Canvas, or `Math.random()` inside the deterministic simulation kernel** (`core`, `content`, `world`, `sim`):

```text
src/
├── core/          # Deterministic sfc32 PRNG, 60 Hz fixed clock, spatial hash, typed EventBus, commands, schema validator
├── content/       # Frozen, schema-validated data registries (biomes, resources, crops, recipes, buildings, jobs, villagers, pets, enemies, shrines, progression) + mod/patch loader
├── world/         # Seeded value/simplex noise, procedural open-island generator, dual-grid autotile masks, 2-layer fog field, Dial's 32-bucket Dijkstra flow-field, villager A*
├── sim/           # Headless deterministic 60 Hz simulation engine & 13 focused systems (time, fog, farming, building, economy, villager, schedule, relationship, pet, combat, wave, onboarding, progression)
├── persistence/   # Versioned schemas, compressed HH3. seed+delta codec, lossless v1→v2→v3 migrator, serialized SaveManager
├── platform/      # Web/IndexedDB adapter, unified Mouse/Touch/Trackpad/Keyboard/Gamepad InputManager, 5-profile Multi-OLED Viewport manager
├── render/        # 16×16 LRU offscreen chunk terrain cache, organic multi-tile biome detailing, procedural sprite atlas, 2-layer fog + mystical shrine glow, lighting, 1024-slot particles, 4-mode minimap
├── audio/         # Event-bus driven procedural Web Audio synth with stereo spatial panning & cozy/spooky dynamic ambience
├── ui/            # Cozy glass HUD shell, top bar, categorized build dock, Town/Pets/Cabin/Inspector/Field Guide/Settings drawers, Title & New Island modal, modular CSS
└── app/           # Bootstrap, 60 Hz accumulator GameController, PWA registration & entry point
```

**Runtime dependencies:** `0` (`vite`, `typescript`, and `vitest` are dev-only).

---

## Controls

| Action | Mouse & Keyboard | Touch / Trackpad | Gamepad (4K TV / Deck) |
| --- | --- | --- | --- |
| **Interact / Gather / Till / Plant / Spark** | Left Click (drag to paint-tend plots) | Tap (hold-drag to paint-tend) | **A / Cross** (`Enter`) |
| **Pan Camera** | `WASD` / Arrow Keys / Right-Drag / `Space`+Drag | 1-Finger Drag (inertial fling) / 2-Finger Trackpad Pan | **Left Stick** |
| **Zoom Camera** | Mouse Wheel / `+` & `-` | 2-Finger Pinch / Trackpad Pinch | **Right Stick** or **LT / RT** |
| **Reset Camera to Cabin** | `R` / `Home` / `0` | Tap Cabin / Minimap | **L3** |
| **Build Dock / Place** | `B` (Right-Click / `Esc` to cancel) | Dock Tap | **X / Square** (**B / Circle** cancels) |
| **Town / Pets / Cabin Drawers** | `T` (Town), `P` (Pets), `C` (Cabin) | Top/Dock Drawer Buttons | **Y** (Town), **RB** (Pets), **LB** (Cabin) |
| **UI Focus Navigation** | Tab / Click | Tap | **D-Pad** + **A** to confirm |
| **Field Guide / Settings / Minimap** | `G` / `H` / `?`, `O` / `,`, `M` | HUD Buttons | **Select** (Minimap) |
| **Pause / Cycle Speed (1×/2×/3×)** | `Space` (Pause), `F` (Speed) | Top Bar Controls | **Start / Menu** (Pause) |
| **Ring Dusk Bell (Start Night Early)** | `N` | Dusk Bell Button | **R3** |

---

## Development & Verification

```bash
# Install dev dependencies (TypeScript, Vite, Vitest — zero runtime deps)
npm install

# Run dev server with HMR
npm run dev

# Strict TypeScript check
npm run typecheck

# Run full Vitest suite (architecture, registries, worldgen, sim, persistence/v1-v2-v3, platform, render/audio, UI, E2E & 20-day balance soak)
npm test

# Production build & preview
npm run build
npm run preview
```
