# Hollow Hearth Rev 4.0 — QA Research, Live Chrome Playtest, Form-Factor Morphing, Accessibility & Pixel 11 Pro PWA Audit

> **Author:** Lead Game QA & Accessibility Researcher + Live Playtester (`qa-playtester`)  
> **Target Build:** Hollow Hearth Rev 4.0 (`dist/` production bundle via `npm run preview -- --host 127.0.0.1 --port 4173`)  
> **Test Environment:** Real Google Chrome (`ANGLE AMD Radeon RX 9070 XT D3D11`, WebGL 2.0) driven via Playwright `1.66.1`, plus an exact GitHub Pages subpath simulator (`http://localhost:4179/hollow-hearth` -> `301` -> `/hollow-hearth/`) emulated as Android 16 / Pixel 11 Pro Chrome (`412×915`, `dpr: 2.625`, `hasTouch: true`).  
> **Evidence Artifacts:** 19 full-window screenshots + complete raw telemetry (`scratch/live-qa-results.json`) archived under `C:\Users\Crocodilian\.gemini\antigravity\brain\a069c446-8af3-48d5-8282-a1d95043fad2\`.

---

## Executive Summary & Overall Verdict

Hollow Hearth Rev 4.0 delivers a **technically rock-solid, visually charming 3D storybook foundation**: `0` JS console errors, `0` Three.js/WebGL shader warnings, `0` failed network requests, silky **`129–135 FPS`** (`7.55 ms` average frame time, **`8.1 ms` p95/p99**, **`0` dropped frames > 16.6 ms**), and rock-solid GPU/JS memory stability (**`+0.12 MB` heap delta** across 6 Surface↔Cavern dives).

However, **hands-on multi-day playtesting, continuous mid-game form-factor morphing (without page reload), WCAG 2.2 / XAG accessibility testing, and a live Pixel 11 Pro GitHub Pages subpath PWA simulation exposed critical P0/P1 defects that MUST be solved in Rev 5.0:**

| Audit Pillar | Status | Critical Findings (Empirically Proven in Live Chrome) |
| :--- | :---: | :--- |
| **Runtime Stability & WebGL2 Perf** | **PASS** | `0` console errors/warnings; `7.55 ms` avg / `8.1 ms` p99 frame pacing; `57–61` desktop DC / `35–42` mobile DC / `23` cavern DC; `+0.12 MB` heap delta across 6 cave dives. |
| **Live Mid-Game Form-Factor Morphing** | **FAIL (P0)** | **Massive top-bar collisions across `900–1220 px`** (`1024×768`: `250×40 px` burying Cabin Vitals; `900×900` & `960×560`: 3-pod pileup `301×40 px` + `65×40 px`); **`.hh-dock` shoved `-87 px` off left edge** when morphing with Drawer open (`915×412`); Barometer+Drawer+Dock overlap (`19,440 px²`); unfolded foldable `884×1104` snaps to phone tier; **Minimap permanently lost** after Desktop→Mobile→Desktop morph; **`--ui-scale` (`130%`/`160% TV`) is a visual no-op (`0 px` change on HUD bars/buttons/cards)!** |
| **Pixel 11 Pro GitHub Pages PWA** | **FAIL (P0)** | **First-install offline launch FAILS completely (`firstVisitOfflineOk: false`, 6× `503 Offline` on all Vite JS/CSS bundles -> blank screen)** because hand-rolled `public/sw.js` only precaches HTML/icons on `install`. `manifest.webmanifest` lacks `id`, `scope`, `screenshots`, `display_override`, and uses `"any maskable"` on `icon-512.png` whose pumpkin/porch extend outside Android's 80% safe circle. |
| **Accessibility (WCAG 2.2 / GAG / XAG)** | **FAIL (P0)** | **Global `Space` hijack breaks keyboard button activation** (pauses sim instead of clicking focused button); **global `Enter` double-fires** (clicks focused button AND clicks 3D world tile underneath); broken modal/drawer Tab traps (`NewIslandStudio` leaks at step 16, `SideDrawer` leaks 28/40 Tabs); `DawnSummaryModal` ignores `Escape`; **`0` web fonts loaded**; WCAG 2.5.8 (`< 24×24 px`) failures on 9 desktop + 2 mobile controls; dynamic `prefers-reduced-motion` ignored by `prefs`/3D; unlabeled save `<textarea>` & canvases; zero Visual Sound Captions / CVD palettes / keyboard 3D tile reticle. |
| **Multi-Day Gameplay & Persistence** | **WARN (P1)** | Core loop works cleanly end-to-end (farm, build, villagers, pets, weather, caves, night wave, dawn, `HH4.` save import exact match), **but 5 real bugs caught**: (1) `dawn:resolved` auto-saves stale `dawn_summary` modal that traps reloads; (2) Cozy Favors omit their objective text in `TownPanel.tsx`; (3) 3D world callouts clip off left screen edge (`"se Hollow Hearth Stump"`); (4) Night `Sea-Fog Foe` pills overlap vertically; (5) Desktop Drawer shifts dock into Toast rail (`play-02`). |
| **Emergent Sandbox & Life-Sim Depth** | **CRITIQUE** | Charming diorama, but Day 2+ flattens into a scripted Beacon-chain checklist: rigid clock-block villagers with zero memories/wishes, siloed weather without world chemistry, decorative non-interactive wildlife, and zero terraforming or sandbox agency. |

---

## Part 1: Industry-Best Web-Game QA & Accessibility Research (2025–2026)

To establish a modern, automated QA pipeline for Hollow Hearth Rev 5.0, we surveyed 2025–2026 indie and AAA browser/WebGL game QA standards across six disciplines:

### 1.1 Playwright Automated WebGL2 E2E & Deterministic Visual Regression
- **Hardware-Accelerated Chromium Launch:** Default headless Chromium falls back to software rendering or stalls timer precision. Modern WebGL2 Playwright configs (`@playwright/test`) launch with `--enable-gpu`, `--use-gl=angle`, `--enable-unsafe-webgl`, `--ignore-gpu-blocklist`, `--disable-background-timer-throttling`, and `--js-flags=--expose-gc` (using local `channel: 'chrome'` on developer workstations and SwiftShader ANGLE in headless CI runners like `ubuntu-latest`).
- **Taming Shader/Animation Flakiness:** Before pixel-diff screenshots (`toHaveScreenshot`), freeze the simulation clock and shader `uTime`, step a deterministic seed (`stepTicks(N)`), settle post-processing passes, and apply calibrated GPU anti-aliasing tolerances (`maxDiffPixelRatio: 0.03–0.05`, `threshold: 0.2`).
- **Continuous Mid-Game Form-Factor Morphing Tests:** Static per-device screenshot specs miss layout regressions that only surface *when a player resizes a window, rotates a phone, or unfolds a foldable mid-session*. Modern Playwright harnesses run a **single live gameplay session** across a continuous resize/orientation/posture matrix (`1440×900 → 412×915 → 915×412 → 884×1104 → 1024×768 → 640×820 → 960×540 → 2560×1080 → 1440×900` plus cliff boundaries and open Drawer/Popover/Build-mode permutations) asserting: `0 px` pod overlaps, `0` off-screen clipped pods, `0` WCAG 2.5.8 target violations (`>= 24×24 px` desktop, `>= 44×44 px` touch), preserved WebGL camera aspect/projection, and preserved interactive state.

### 1.2 Automated & Manual Game Accessibility (`@axe-core/playwright`, WCAG 2.2, GAG, XAG)
- **Automated DOM Shell Coverage (`@axe-core/playwright`):** Runs WCAG 2.0/2.1/2.2 A & AA tag suites (`['wcag2a', 'wcag2aa', 'wcag22aa']`) across Title Screen, Modals, HUD, Drawers, and Popovers to catch contrast (`1.4.3`, `1.4.11`), missing accessible names, invalid ARIA roles, Target Size Minimum (`2.5.8` — `>= 24×24 CSS px`), and Focus Not Obscured (`2.4.11`).
- **Game Accessibility Guidelines (GAG) & Xbox Accessibility Guidelines (XAG):** Automated DOM checks cannot verify gameplay-layer inclusivity. Best-in-class cozy web games pair automated axe scans with:
  - **XAG 101 / 102 (Text, Typography & Colorblindness):** Bundle self-hosted legible typefaces including Braille Institute's **Atkinson Hyperlegible Next** (`@fontsource-variable/atkinson-hyperlegible-next`), true continuous text/UI scaling (`85%–160%`) affecting *every* HUD control, never encode state by color alone (pair shapes/patterns/icons with color), and offer **Okabe-Ito / Deuteranopia / Protanopia / Tritanopia** modes + High-Contrast borders.
  - **XAG 103 / 104 (Multi-Sensory Cues & Visual Sound Captions):** Never lock critical gameplay cues behind audio alone. Surface live **Visual Sound Captions & Spatial Sound Radar** (e.g., `[Thunderclap · NW]`, `[Owl Hoot · E]`, `[Bramble Purrs]`, `[Sea-Fog Horn · NE]`) directly from `SoundEngine` even when muted!
  - **XAG 105 / 107 / 112 (Granular Audio, Focus & Input Parity):** Independent Master/Music/SFX/Ambience sliders, strict keyboard/gamepad modal focus trapping (`focus-trap`), visible 3D world tile selection reticle for keyboard-only play, zero `Space`/`Enter` button hijacks, independent Reduced Motion / Screen Shake / Reduce Flashes toggles, and Cozy zero-stress toggles (no punitive timers, optional pause-on-drawer).

### 1.3 Property-Based Fuzzing (`fast-check`) & Monte Carlo Soak Telemetry
- **Stateful Model-Based Invariants (`fast-check`):** Instead of only hand-written unit tests, generate chaotic 50–200 command sequences (plant, build, salvage, craft, gift, weather override, chemistry spread, layer switch, dawn transition) across randomized seeds and assert invariants after *every step*:
  1. **Non-Negative Balances & Finite Numbers:** Zero `NaN`, `Infinity`, or `< 0` wallet/seed/warmth/HP/chemistry values.
  2. **Save-State Isomorphism (Roundtrip):** `deserialize(serialize(state))` produces identical checksums, entities, grid fields, and deterministic next-100-tick outputs.
  3. **Cozy Safety & World Chemistry Invariants:** Wildfire never permanently deletes player homes (`BatteredRuin` contract holds); frozen river `moveCost` cleanly melts back to water at Dawn; Utility AI never deadlocks or leaks path reservations.
  4. **Automatic Shrinking:** When a 200-step chaotic trace triggers an exploit or crash, `fast-check` automatically shrinks it to the minimal 3–4 command reproducer.
- **Monte Carlo Soak Telemetry:** Run 20–50 day headless multi-seed soaks tracking resource inflation/deflation curves, villager moodlet distributions, wildfire frequency, and tick cost (`< 0.15 ms/tick` budget) to detect statistical drift early.

### 1.4 GPU Frame-Pacing & Memory-Leak Profiling
- **Frame Pacing (`rAF` Delta Distribution):** Average FPS hides micro-stutters; capture 120+ frame `requestAnimationFrame` delta histograms (`avg`, `p95`, `p99`, `max`, count `> 16.67 ms`) under weather/night/cavern load and high-refresh 120 Hz mobile displays.
- **GPU & V8 Heap Leak Detection:** Expose `renderer.info.memory` (`geometries`, `textures`, `programs`) alongside CDP `Performance.getMetrics` (`JSHeapUsedSize` after forced `window.gc()`), then repeatedly exercise heavy transitions (10× Surface↔Cavern dives, New Island regenerations, Weather swaps, and Viewport resizes) asserting bounded geometry/texture counts and `< 5 MB` net heap drift.

### 1.5 Recommended Rev 5.0 Automated QA Architecture
Keep `npm test` (`vitest run`) fast (`< 15s`) for unit + `fast-check` property/soak suites, and add dedicated `e2e/` Playwright scripts (`npm run test:e2e`, `npm run test:a11y`) covering:
1. `e2e/gameplay-loop.spec.ts` — Multi-day farm/build/villager/weather/cavern/night/dawn/save-roundtrip flow.
2. `e2e/form-factor-morph.spec.ts` — Single-session no-reload resize matrix (Phone Portrait/Landscape, Foldable Unfolded, Tablet, Split-Screen, Ultrawide + open Drawer/Popover assertions).
3. `e2e/accessibility.spec.ts` — `@axe-core/playwright` (`wcag2a`, `wcag2aa`, `wcag22aa`) + keyboard `Tab`/`Space`/`Enter`/`Escape` trap & activation checks.
4. `e2e/pwa-subpath-offline.spec.ts` — Serves `dist/` at `/hollow-hearth/` with `301` trailing-slash redirect and asserts `firstVisitOfflineOk === true` (`0` `503`s) and valid manifest `id`/`scope`/`icons`.

---

## Part 2: Live Chrome Multi-Day Playtest Results (Rev 4.0)

We played through a full multi-day session in real Google Chrome (`Quick Start Hamlet`, seed `QA-PLAYTEST-40`, `80×80` island) executing real gameplay actions, transitions, weather overrides, cavern foraging, night combat, dawn summary, and `HH4.` save export/import.

### 2.1 End-to-End Gameplay Flow Verification
| Gameplay Flow | Outcome | Measured Live Telemetry & Observations |
| :--- | :---: | :--- |
| **Title Screen & New Island Studio** | **PASS** | Live orbiting 3D island (`0` beam artifact); Studio renders 256×256 topo preview cleanly; launched `QA-PLAYTEST-40` (`Quick Start Hamlet`, `83` autonomous wildlife). |
| **Farming (Till / Plant / Water / Harvest)** | **PASS** | Tilled, planted & watered `5` crops (`cinder_pumpkin`, `wisp_berry`, `bone_turnip`); Night 1 matured `1` crop; Day 2 harvested cleanly (`provisions 60 → 71`, `embers → 357`). |
| **Building Placement (Homes, Workplaces, Beacons, Decor, Bridge, Windmill)** | **WARN** | Placed `farmstead_shed`, `hearth_beacon`, `autumn_bench`, `pumpkin_lamp` cleanly (`buildingsCount 4 → 8`, `play-01-hamlet-day1-crops-builds.png`). **UX Friction:** Selecting `timber_bridge` gives no highlight of valid freshwater stream tiles, and `weathervane_windmill` gives generic `"Cannot build or plant on that terrain"` without explaining slope/elevation constraints. |
| **Villagers & Companions (Chat, Gift, Jobs, Bramble)** | **WARN** | Chatted with Barnaby (`friendship 100 → 108`, mood `radiant`), petted & treated Bramble (`petRes.ok`, `treatRes.ok`), inspected 24h SVG Circadian Schedule Wheel (`play-02-villager-card-schedule.png`). **BUG-2:** Barnaby's Cozy Favor box renders `"Cozy Favor 0/1 · Reward: +22 Embers & +30 Bond"` with **NO text telling the player what item/task is requested** (`pumpkin_cider`)! Also opening Town Drawer at `1440×900` shifts `.hh-dock` left directly under `.hh-toast-rail`, obscuring `"1 Pumpkin"`. |
| **Dynamic Weather (`thunderstorm` & `moonlit_frost`)** | **PASS** | Thunderstorm triggered slanted GPU rain streaks, puddles (`rainIntensity: 1.0`), auto-hydrated `6/6` crops, and sent both Barnaby & Pippa indoors (`indoors: true`, `warmth: 100`, `play-03-thunderstorm-active.png`). Moonlit Frost applied crisp snow/rime across terrain & roofs (`frostIntensity: 0.9`, `0.5°C`, `play-04-moonlit-frost.png`). |
| **Subterranean Caverns (`[V]`, Forage & Build)** | **WARN** | `[V]` smoothly dove to `activeLayer: 1`, auto-switched Minimap to `Cave`, dropped draw calls to `23` (`132 FPS`), foraged `3` cavern nodes, and placed a `cavern_lantern` (`play-05-cavern-forage-build.png`). **Visual Polish:** At standard camera pitch, the south cutaway rock slab covers ~30% of the bottom screen, partially occluding the foreground chamber, and clustered glowcaps bloom into bright near-white orbs. |
| **Full Night Wave + Hearth Spark + Dawn Summary** | **WARN** | Dusk Bell (`N`) advanced into Night (`20:10`), spawned coastal wave (`4` active -> `8` total banished), Hearth Spark fired cleanly with glowing ground ring (`play-06-night-wave-combat.png`), and surviving triggered `"Dawn Breaks — Night 1 Clear"` (`+43 Embers`, `+13 Timber`, `play-07-dawn-summary.png`). **BUG-4:** Right-edge `"Sea-Fog Foe"` threat pills stack directly over each other, clipping text. |
| **Save Export (`HH4.`) & Reload Restoration** | **FAIL (P1)** | Exported `HH4.9bba767c...` (`10,551` chars) on Day 2, reloaded browser, imported via Settings -> exact state restoration (`Day 2`, `9` buildings, `2` villagers, `357` Embers, `play-08-save-export-reloaded.png`). **BUG-1 (P1):** Plain `page.reload()` BEFORE importing **restored the stale `dawn_summary` modal (`reloadRestoredStaleDawnSummary: true`)** because `dawn:resolved` auto-saved during `dawn_summary`, while clicking `"Begin Day 2"` (`DISMISS_DAWN_SUMMARY`) never triggered a follow-up save! |

### 2.2 Live GPU Frame-Pacing & Memory-Leak Telemetry
| Metric | Measured Result | Budget / Target | Verdict |
| :--- | ---: | :---: | :---: |
| **Console Errors / Warnings / Page Errors / 404s** | `0 / 0 / 0 / 0` | `0` | **PASS** |
| **120-Frame `rAF` Pacing (`avg` / `p95` / `p99` / `max`)** | `7.55 ms` / `8.10 ms` / `8.10 ms` / `8.10 ms` | `< 16.67 ms` (`60 FPS+`) | **PASS** |
| **Dropped Frames (`> 17.5 ms`)** | `0 / 120` | `0` | **PASS** |
| **Draw Calls (Desktop Surface / Mobile / Cavern)** | `57–61` / `35–42` / `23` | `<= 85` / `<= 55` | **PASS** |
| **JS Heap Before → After 6× Surface↔Cavern Dives** | `15.52 MB → 15.64 MB` (**`+0.12 MB`**) | `< +5.0 MB` | **PASS** |
| **Draw Calls Stability Before → After 6× Layer Dives** | `60 → 60` (zero leaked meshes) | Constant | **PASS** |

### 2.3 Gameplay & UX Bugs Discovered Live
- **`BUG-1` (P1 — Stale `dawn_summary` Auto-Save Trap):** In [GameController.ts](file:///C:/Games/Crocodilian/hollow-hearth/src/app/GameController.ts#L740-L760), `dawn:resolved` triggers `flushSaveNow()` while `state.phase === 'dawn_summary'`, but `DISMISS_DAWN_SUMMARY` emits no save trigger. Reloading on Day 2 morning re-traps the player on Night 1's `"Morning Roll-Up"` dialog. **Fix:** Save on `DISMISS_DAWN_SUMMARY` (or serialize `dawn_summary` as `day` morning after Dawn rewards are applied).
- **`BUG-2` (P1 — Invisible Cozy Favor Objective):** In [TownPanel.tsx](file:///C:/Games/Crocodilian/hollow-hearth/src/ui/components/TownPanel.tsx#L651-L674), the Cozy Favor card prints `activeFavor.progress / requiredCount` and `Reward: ...`, completely omitting a human-readable objective string (e.g., `"Bring 1 Pumpkin Spice Cider"` or `"Harvest 2 Cinder Pumpkins"`). Visible in `play-02-villager-card-schedule.png`.
- **`BUG-3` (P1 — Left-Edge Clipped 3D World Callouts):** In [GameController.ts](file:///C:/Games/Crocodilian/hollow-hearth/src/app/GameController.ts#L604-L660) and [Overlays.tsx](file:///C:/Games/Crocodilian/hollow-hearth/src/ui/components/Overlays.tsx#L53-L60), `.hh-callout` centers itself with `translate(-50%, -100%)`, while projection clamping only checks `sx >= margins.left` (`~12 px`) instead of `margins.left + halfPillWidth` (`~115 px`). Result: `"Cleanse Hollow Hearth Stump"` clips off the left edge as `"se Hollow Hearth Stump"` across `play-01`, `play-02`, `play-03`, `play-04`, `play-06`, `play-07`, `play-08`, and `morph-07`.
- **`BUG-4` (P2 — Overlapping Night Threat Pills):** Off-screen `Sea-Fog Foe` pills (`play-06-night-wave-combat.png`) clamp onto identical edge angles without vertical separation or count-clustering (`"2× Sea-Fog Foes"`).
- **`BUG-5` (P2 — Desktop Drawer-Open Toast/Dock Collision):** Opening any Side Drawer at `1440×900` shifts `.hh-dock-wrap` left via `left: calc(50% - min(180px, 16vw))`, slamming `.hh-toast-rail` directly over the `"1 Pumpkin"` seed card (`play-02-villager-card-schedule.png`).
- **`BUG-6` (P2 — Bridge & Windmill Placement Clarity + Cavern Foreground Occlusion):** Bridges lack valid-stream tile highlighting; Windmills give generic terrain errors; close Cavern pitch allows the south cutaway rock slab to cover ~30% of the viewport (`play-05-cavern-forage-build.png`).

---

## Part 3: Live Mid-Game Form-Factor Morphing Stress Test (NO RELOAD)

Starting from a live Day 2 game at Desktop `1440×900` (with Minimap OPEN), we dynamically morphed the viewport **WITHOUT reloading the page** across every target form factor, discrete cliff boundaries, and open-Drawer/Popover/Build states.

### 3.1 Continuous Form-Factor Morph Matrix (Live Chrome Measurements)
| # | Viewport & Form Factor | Assigned Tier (`viewport.ts`) | `uiScale` (Declared vs Actual!) | Core HUD % | Hard Pod Overlaps | Clipped / Off-Screen | Sub-44px Controls | Sub-24px (WCAG 2.5.8!) | WebGL Aspect / Center | Minimap State | Verdict |
| :-: | :--- | :--- | :---: | ---: | :--- | :--- | ---: | ---: | :---: | :---: | :---: |
| 1 | **Desktop `1440×900`** (Baseline) | `desktop-standard` | `1.0` | `11.50%` | `0` | `0` | `42` (mouse) | **`9`** (`17×20`, `29×20`) | `1.60` / `(0.5, 0.5)` | Open | **WARN** (2.5.8) |
| 2 | **Pixel 11 Pro Portrait `412×915`** | `mobile-portrait` | `1.0` | `21.07%` | `0` | `0` | **`1`** (`.hh-callout` `26px`) | `0` | `0.45` / `(0.5, 0.5)` | Auto-closed | **WARN** |
| 3 | **Pixel 11 Pro Landscape `915×412`** | `mobile-compact-landscape` | `1.0` | `21.27%` | `0` | `0` | `0` | `0` | `2.221` / `(0.5, 0.5)` | Closed | **PASS** (base HUD) |
| 4 | **Unfolded Foldable `884×1104`** | `mobile-portrait` *(WRONG!)* | `1.0` | `17.76%` | `0` | `0` | `0` | `0` | `0.801` / `(0.5, 0.5)` | Closed | **FAIL (P1 Cliff)** |
| 5 | **Square Tablet `1024×768`** | `desktop-standard` | `1.0` | `19.60%` | **`.hh-unified-bar` × `.hh-res-bar` `250×40 px` (`10,016 px²`)!** | `0` | `35` | **`8`** (`29×20`) | `1.333` / `(0.5, 0.5)` | Closed | **FAIL (P0)** |
| 6 | **Split-Screen `640×820`** | `mobile-portrait` | `1.0` | `23.78%` | `0` | `0` | `0` | `0` | `0.780` / `(0.5, 0.5)` | Closed | **WARN (Sparse)** |
| 7 | **Split-Screen `960×540`** | `mobile-compact-landscape` *(WRONG!)* | `1.0` | `15.46%` | `0` | Callout clipped left | **`1`** (`26px`) | `0` | `1.778` / `(0.5, 0.5)` | Closed | **FAIL (P1 Cliff)** |
| 8 | **Ultrawide `2560×1080`** | `ultrawide-32-9` | **`1.3` (NO-OP! `1.0` actual)** | `5.39%` | `0` | `0` | `36` | **`8`** (`29×20`) | `2.370` / `(0.5, 0.5)` | Closed *(LOST!)* | **FAIL (P1 Scale)** |
| 9 | **Return Desktop `1440×900`** | `desktop-standard` | `1.0` | `11.50%` | `0` | `0` | `35` | **`8`** (`29×20`) | `1.60` / `(0.5, 0.5)` | **Closed (PERMANENTLY LOST!)** | **FAIL (P1 State)** |

### 3.2 Discrete Cliff Probes & Mid-Morph Open Drawer/Popover/Build Stress Matrix
| Probe Scenario | Assigned Tier | Hard Overlaps / Clipping | Root Cause |
| :--- | :--- | :--- | :--- |
| **Cliff `899×900` → `900×900`** (1 px width!) | `mobile-portrait` → `desktop-standard` | **`301×40 px` (`.hh-unified-bar` × `.hh-res-bar`) + `65×40 px` (`.hh-unified-bar` × `.hh-util-rail`)** — 3-pod collision! | Hardcoded `COMPACT_MAX_WIDTH = 899` cliff jumps straight into full 1,242 px-wide 3-pod desktop topbar. |
| **Cliff `960×559` → `960×560`** (1 px height!) | `mobile-compact-landscape` → `desktop-standard` | **`301×40 px` + `5×40 px`**; HUD jumps **`14.94% → 27.98%`** on a 1 px resize! | Hardcoded `COMPACT_LANDSCAPE_MAX_HEIGHT = 559` cliff with zero progressive condensation. |
| **Narrow Desktop `1100×768`** | `desktop-standard` | **`174×40 px`** (`.hh-unified-bar` × `.hh-res-bar`)! | `@media (max-width: 1360px)` only saves ~78 px (`622 → 544 px`), leaving `544 + 301 + 397 = 1,242 px > 1,100 px`. |
| **Laptop `1280×720`** | `desktop-standard` | `0 px` overlaps (`5.6 px` margin between bars!) | Barely passes by 5.6 px; breaks immediately below `1266 px`. |
| **Mid-Morph w/ Build (`hearth_beacon`) + Town Drawer + Barometer → `915×412`** (`morph-09`) | `mobile-compact-landscape` | **`.hh-dock` clipped `-86.9 px` OFF LEFT EDGE!** + Barometer × Dock **`360×54 px` (`19,440 px²`)** + Drawer × Dock **`162×55 px` (`8,916 px²`)** + **`9` sub-44px / `2` sub-24px drawer controls!** | [layout.css](file:///C:/Games/Crocodilian/hollow-hearth/src/ui/styles/layout.css#L125-L127) applies `.hh-shell.has-open-drawer .hh-dock-wrap { left: calc(50% - min(180px, 16vw)); }` globally even in compact landscape where dock is `796 px` wide! |
| **Mid-Morph w/ Build + Town Drawer + Barometer → `412×915`** | `mobile-portrait` | Barometer overlaps `.hh-res-bar` (`3,724 px²`), `.hh-util-rail` (`9,506 px²`), and `.hh-drawer` (`8,710 px²`); `.hh-drawer` covers `.hh-dock` (`42,000 px²`); **`9` sub-44px / `2` sub-24px drawer controls** (`.hh-link-name` `17 px` tall!). | Hardcoded `position: fixed; top: 54px` popovers instead of dynamic collision-aware `@floating-ui/dom` positioning; no mutual exclusion between popovers and bottom-sheet drawers. |

### 3.3 Key Form-Factor Morphing Defects Summary (`MORPH-1` – `MORPH-6`)
- **`MORPH-1` (P0):** Top-bar collisions destroy Cabin Vitals & Surface toggle across **`900 px – 1265 px`** (`1024×768` iPad/tablet, `1100×768` narrow desktop, `900×900`, `960×560`). Visual proof: `morph-05-square-tablet-1024x768.png`.
- **`MORPH-2` (P0):** Opening a Drawer on `915×412` mobile landscape shoves `.hh-dock` **`-87 px` off the left screen edge** while Barometer & Drawer smash over the Dock. Visual proof: `morph-09-popover-drawer-stress.png`.
- **`MORPH-3` (P1):** Unfolded foldable **`884×1104`** (`morph-04`) and Split-Screen **`960×540`** (`morph-07`) hit arbitrary 1px discrete cliffs (`< 900w` / `< 560h`), producing sparse stretched phone rails (`753 px` wide for 5 icons) or hiding speed/resources/minimap on desktop mouse split-screen.
- **`MORPH-4` (P1):** **`--ui-scale` is completely broken across all HUD components!** Both Ultrawide `2560×1080` (`uiScale: 1.3`, `morph-08`) and manual `160% TV` (`uiScale: 1.6`, `a11y-01`) keep `.hh-unified-bar` (`622×40 px`), `.hh-dock` (`677×129.8 px`), `.hh-drawer` (`384 px`), and all buttons (`30×30 px`) **pixel-identical to `100%`** because `components.css` sets fixed pixel sizes (`font-size: var(--text-xs)` = `12px`, `height: 40px`) instead of `calc(... * var(--ui-scale))` / `rem` scaling.
- **`MORPH-5` (P1):** **Permanent Minimap loss on round-trip morph** (`morph-10`): [GameController.ts](file:///C:/Games/Crocodilian/hollow-hearth/src/app/GameController.ts#L326-L328) forces `toggleMinimap(false)` on entering compact mode without preserving `userDesiredMinimapOpen` to restore when returning to desktop/ultrawide.
- **`MORPH-6` (PASS — WebGL Stability):** WebGL2 canvas dimensions, `Three.PerspectiveCamera.aspect`, world-center projection (`normX: 0.5, normY: 0.5`), `mode: 'build'`, `selectedBuildId: 'hearth_beacon'`, and `activeDrawer: 'town'` survived every single mid-game resize intact with `0` context losses.

---

## Part 4: Accessibility Audit (WCAG 2.2 AA/AAA + GAG + XAG)

| ID | Sev | Standard | Defect & Exact Live Chrome Evidence | Recommended Rev 5.0 Fix |
| :--- | :---: | :--- | :--- | :--- |
| **`A11Y-1`** | **P0** | WCAG 2.1.1 (Keyboard) | **Global `Space` Key Hijack Breaks Button Activation:** Focusing `[data-drawer-btn="pets"]` and pressing `Space` **paused the game (`paused: true`) and failed to open Pets (`activeDrawer: 'none'`)**. Cause: [inputManager.ts](file:///C:/Games/Crocodilian/hollow-hearth/src/platform/inputManager.ts#L877-L916) calls `ev.preventDefault()` on `Space` for every non-editable element, hijacking `<button>` / `[role="tab"]` activation. | Ignore `Space` and `Enter` world bindings whenever `ev.target` is inside `button, a, [role="tab"], [role="button"], [role="dialog"]` (only pause/act when canvas/body is focused). |
| **`A11Y-2`** | **P0** | WCAG 2.1.1 (Keyboard) | **Global `Enter` Key Fires Dual Action:** Pressing `Enter` on focused `[data-drawer-btn="pets"]` opened Pets **AND clicked 3D tile `(38, 40)` (`selectedTileAfterEnter: {tx: 38, ty: 40}`)**! On Title/Studio, `Enter` fires native click AND `navigateFocus('confirm')` (`active.click()`), double-activating buttons. | Gate `primary_act` on `Enter` strictly to canvas-focused play (never fire when a DOM button/control already has focus). |
| **`A11Y-3`** | **P0** | WCAG 2.1.2 / 2.4.3 / XAG 107 | **Broken Modal/Dialog Focus Traps & Missing `Escape` on Dawn Summary:** `NewIslandStudio` (`aria-modal="true"`) leaks Tab focus to `BODY` at step 16; `SideDrawer` leaks **28/40** Tab presses and never returns focus to its opener; `DawnSummaryModal` **ignores `Escape`** (`dawnDismissedByEsc: false`) and fails to auto-focus `"Begin Day 2"`. | Adopt `focus-trap` across all modals, drawers, and popovers; bind `Escape` on `DawnSummaryModal` (respecting 450 ms grace); restore focus to trigger element on close. |
| **`A11Y-4`** | **P0** | WCAG 1.4.4 / XAG 101 | **Zero Web Fonts Loaded & Non-Functional `115%–160%` UI Scale:** `document.fonts.size === 0` (`Fraunces` & `Plus Jakarta Sans` silently fall back to OS fonts; no dyslexia/low-vision option). Selecting `160% TV` yields **`0 px` size increase** across HUD bars, dock, and buttons (`a11y-01`). | Bundle `@fontsource/fraunces`, `@fontsource-variable/plus-jakarta-sans`, and `@fontsource-variable/atkinson-hyperlegible-next` (toggleable); drive all HUD typography/controls from `rem`/fluid `--user-ui-scale` (`85%–160%`). |
| **`A11Y-5`** | **P1** | WCAG 2.5.8 (AA) & XAG Touch | **Target Size Failures (`< 24×24 px` Desktop & `< 44×44 px` Mobile Drawers):** Desktop fails 24×24 minimum on `.hh-toast-close` (`17×20`), all 8 `.hh-dock-buy-btn` (`29×20`), Settings checkboxes (`18×18`) & range sliders (`16 px`). Mobile Portrait/Landscape fail 44×44 inside Drawers (`9` controls: `.hh-link-name` **`17 px`** — fails 24×24 too!, `.hh-subtab-btn` `34 px`, `<select>` `34 px`, `.hh-btn--xs` `28 px`) and on world `.hh-callout` (`26 px`). | Enforce strict `>= 24×24 px` floor on desktop (`>= 28 px` recommended) and `>= 44×44 px` (ideally `48 px`) on ALL touch controls including Drawer rows, `<select>`, sub-tabs, and 3D world callouts. |
| **`A11Y-6`** | **P1** | WCAG 2.3.3 / XAG 106 | **Dynamic `prefers-reduced-motion: reduce` Ignored by `prefs` & 3D Shaders:** Switching OS reduced motion mid-session left `prefsReducedMotion: false` and `shellHasReducedClass: false` (`WebPlatformAdapter` only reads `matchMedia` once on cold boot). Even when enabled, Three.js still flashes `uLightningFlash` strobes, rain streaks, and wind sway. | Subscribe live to `matchMedia('(prefers-reduced-motion: reduce)')`; separate **Reduced Motion**, **Screen Shake**, and **Reduce Lightning/Bloom Flashes** toggles feeding `uReducedMotion` & `uReduceFlashes` into 3D shaders. |
| **`A11Y-7`** | **P1** | WCAG 1.4.3 (Contrast) | **Contrast Failures on Opacity-Dimmed HUD Elements:** `.hh-dock-slot-num` (`3.13:1`), `.hh-cavern-pill` on other-layer cards (`3.67:1`), `.hh-dock-card-meta` (`4.33:1`), `.hh-clock-sep` (`4.0:1`), and `.hh-pantry-item.is-zero` (`opacity: 0.5`) fall below WCAG AA `4.5:1`. | Raise muted ink luminance (`#d4c9e4`+), replace low `opacity` dimming on text/badges with solid desaturated slate surfaces + crisp border/badge states, and add a **High-Contrast Mode** toggle. |
| **`A11Y-8`** | **P1** | WCAG 1.3.1 / 4.1.2 | **Missing Landmarks, Unlabeled Save `<textarea>` & Unlabeled Canvases:** `0` `<main>` landmarks; `0` `<h1>` once Title dismisses; `<textarea class="hh-savecode-input">` has no `<label>` or `aria-label`; `<canvas class="game-canvas">` & `<canvas class="hh-minimap-canvas">` lack `role`/`aria-label`; `role="tablist"` groups lack WAI-ARIA Left/Right arrow navigation. | Add `<main>` stage wrapper, visually hidden `<h1>` in HUD, `<label for="savecode-input">`, descriptive canvas ARIA labels + live status summary, and roving-tabindex arrow keys on all `tablist` components. |
| **`A11Y-9`** | **P1** | XAG 103 / 104 / 101 / 102 | **Zero Visual Sound Captions & Color-Only Game Cues:** Rich `SoundEngine` cues (thunderclaps, owls, pet warning barks, wave horns, cave chimes) have **0 visual captions / spatial radar** for d/Deaf or muted mobile players. Build ghosts (green vs red), minimap overlays, crop hydration, and mood badges rely heavily on hue with **0 CVD palettes**. | Add a **Visual Sound Captions & Spatial Sound Radar** tapped into `SoundEngine` (active even when muted); add distinct icons/hatched patterns on build ghosts + **Okabe-Ito / Deuteranopia / Protanopia / Tritanopia** color modes. |
| **`A11Y-10`** | **P1** | WCAG 2.1.1 / 2.4.7 | **Blind Keyboard-Only 3D World Interaction:** Panning (`WASD`) and acting (`Enter`) operates on `Math.floor(cam.x/y)` with **no visible 3D selection reticle** on the terrain. | Render a crisp high-contrast 3D ground **Keyboard/Gamepad World Reticle** + tile announcement (`aria-live="polite"`) whenever keyboard/gamepad world navigation is active. |

---

## Part 5: Pixel 11 Pro PWA & GitHub Pages Subpath (`/hollow-hearth/`) Audit

We inspected [manifest.webmanifest](file:///C:/Games/Crocodilian/hollow-hearth/public/manifest.webmanifest), [sw.js](file:///C:/Games/Crocodilian/hollow-hearth/public/sw.js), [pwa.ts](file:///C:/Games/Crocodilian/hollow-hearth/src/app/pwa.ts), [index.html](file:///C:/Games/Crocodilian/hollow-hearth/index.html), [vite.config.ts](file:///C:/Games/Crocodilian/hollow-hearth/vite.config.ts), [deploy-pages.yml](file:///C:/Games/Crocodilian/hollow-hearth/.github/workflows/deploy-pages.yml), and `public/art/icon-512.png`, AND ran a **live Pixel 11 Pro Chrome simulation against a local GitHub Pages subpath server** (`http://localhost:4179/hollow-hearth` -> `301` -> `/hollow-hearth/`).

### 5.1 Live Subpath Simulation Results
| Check | Measured Result | Verdict |
| :--- | :--- | :---: |
| **Trailing-Slash Redirect (`/hollow-hearth` → `/hollow-hearth/`)** | `finalUrl: http://localhost:4179/hollow-hearth/`; `swRegistered: true`; `swScope: http://localhost:4179/hollow-hearth/` | **PASS** (online) |
| **First-Install Offline Relaunch (`firstVisitOfflineOk`)** | **`false` — SIX `503 Offline` errors** on `index-*.js`, `sim-world-*.js`, `vendor-three-*.js`, `render-audio-*.js`, `vendor-ui-*.js`, `index-*.css` -> **PERMANENT BLANK SCREEN!** | **FAIL (P0)** |
| **Second-Visit Offline Relaunch (`secondVisitOfflineOk`)** | `true` (only works AFTER user manually refreshes online a second time!) | **WARN** |
| **Manifest Subpath Identity & Scope (`id`, `scope`, `start_url`)** | `start_url: "./"` only; **missing `id`**, **missing `scope`**, **missing `display_override`**, **missing `screenshots`** (no Rich Install sheet on Pixel 11 Pro Chrome!) | **FAIL (P1)** |
| **Android Adaptive Icon Safe Zone (`icon-512.png`)** | Declares anti-pattern `"purpose": "any maskable"` on the same asset; visual inspection proves the glowing pumpkin (~88% bottom-right) and porch steps extend **outside Android's 80% safe circle (`r = 40%`)** -> clipped by Pixel 11 Pro's circular/squircle launcher! | **FAIL (P1)** |
| **Hand-Rolled `sw.js` Subpath & Update Hazards** | HTML regex `/(?:\.\/\|\/)assets\/[A-Za-z0-9._-]+/g` breaks if leading `/` ever resolves to domain root `/assets/` (`404`); `skipWaiting()` + `clients.claim()` force-swaps mid-session without prompting to save first; misses `.woff2` fonts when offline. | **FAIL (P1)** |
| **Pixel 11 Pro Viewport / Cutout / Foldable Events** | `viewport-fit=cover` is present (good!), but [webAdapter.ts](file:///C:/Games/Crocodilian/hollow-hearth/src/platform/webAdapter.ts#L198-L216) ignores `window.visualViewport` (`resize`/`scroll` — Chrome address bar & soft keyboard shifts!) and `window.viewport?.segments` (foldable posture changes). | **FAIL (P1)** |

### 5.2 Exact Rev 5.0 PWA Fix Plan (Aligned with `@oss-tech-scout`)
1. Replace hand-rolled `public/sw.js` and static manifest with **`vite-plugin-pwa` (Workbox `generateSW`) + `workbox-window`**: generates a complete build-time precache manifest including all hashed JS/CSS/Latin WOFF2/art assets so **first-install offline launch succeeds 100% (`0` `503`s)**!
2. Configure env-driven `VITE_BASE_PATH` (`/` local, `/hollow-hearth/` in `.github/workflows/deploy-pages.yml` + `dist/404.html` fallback), explicit manifest `"id": "/hollow-hearth/"`, `"scope": "/hollow-hearth/"`, `"start_url": "/hollow-hearth/"`, `"display_override": ["standalone", "minimal-ui"]`, and Android Rich Install `"screenshots"`.
3. Split icon entries cleanly into separate `"purpose": "any"` (`icon-192.png`, `icon-512.png`) and dedicated padded `"purpose": "maskable"` (`icon-maskable-512.png` keeping cabin & pumpkin strictly inside the central 72–76% circle!).
4. Use `registerType: 'prompt'` with a cozy **"New Update Ready — Save & Refresh"** toast so Pixel 11 Pro players never lose unsaved progress on a background SW update.

---

## Part 6: Brutally Honest Designer & QA Lead Critique — Fun, Game Feel & Emergent Depth

Rev 4.0 looks lovely in motion—the warm mullioned Cabin windows, soft feathered smoke, crimson maples, deer herds, slanted thunderstorm rain, and sculpted cavern grottos are genuinely delightful. **Yet if we are brutally honest as a seasoned game designer playing for 30+ minutes, the game still plays like a scripted cozy diorama checklist rather than a living, surprising emergent sandbox:**

1. **Clockwork Villagers With Zero Inner Life or World Reactions:** Villagers follow deterministic fixed-hour blocks (`06–08 Dawn`, `08–12 Work`, `12–14 Social`, `14–17:30 Work`, `17:30–19:30 Dusk`, `19:30+ Sleep`). Aside from ducking indoors during rain, they never react creatively to the world you build. They have no **Memories or Moodlets** (*"Toasty Hearthside +12"*, *"Watched Deer at Waterfall +8"*, *"Braved the Storm Together +10"*), no **Rumor Network** sharing discoveries of hidden cave mouths or glowcap hollows, no visible **Personal Wishes** (*"A bench overlooking the waterfall would be dreamy!"*), and even their current Cozy Favors are broken in the UI (`BUG-2`).
2. **Siloed Weather & Zero Systemic World Chemistry:** Weather is mostly a lighting + rain auto-water + highland `-15%` frost modifier. There are no **Breath-of-the-Wild-style elemental chains**:
   - Lightning bolts flash visually but **never spark dry brushfires** that spread downwind along live `windX/Z` for Rain, Streams, Pip the Toad, or autonomous **Villager Bucket Brigades** to douse into **Ash-Enriched Soil (`+40%` crop growth + wildflowers)**!
   - `moonlit_frost` tints roofs white but **never freezes shallow streams into glittering walkable Ice Bridges** that let villagers, deer, and players cross rivers until dawn melt!
   - Wind bends grass visually but **never carries Bakery cider aromas downwind** (luring hungry villagers & foxes) or **blows apple/pumpkin/glowcap spores downwind** to sprout autonomous wild volunteer flora!
3. **Passive Scenery Wildlife (`83` Uninteractive Creatures):** Seeing 14 deer, crows, owls, crabs, fish, and bats is charming for 2 minutes, then you realize **none of them interact with your actions**. You cannot leave pumpkins/berries to befriend wandering foxes or deer, place an `autumn_birdhouse` so crows drop shiny amber/witchstone trinkets, or attract firefly swarms that pollinate adjacent crops.
4. **Zero Landscape & Sandbox Creative Agency:** Terrain is frozen solid at map generation. Players cannot sculpt cozy hills or pond bends, plant wild crimson maple groves, drop an outdoor **`hearth_bonfire`** that turns into a spontaneous twilight music hub, place **`wind_chime_post`** props that musically chime proportionally to live wind speed, launch sky lanterns from a **`wishing_lantern_arch`**, or toggle live **Sandbox Dials** (`Free Build / Creative Mode`, `Weather Intensity`, `Wildlife Abundance`, `Wildfire Sparks`, `Cozy Peaceful vs Mist Frontier`, `Time Flow`) mid-game!
5. **Repetitive Mid-Game Loop (Beacon Chain → Dusk → Spark → Repeat):** Once the Day 1 novelty wears off, progression loops identically: stamp `Hearth Beacon` every 3.5 tiles → click Shrine → press `N` → click `Hearth Spark` on wisps → dismiss Dawn. **Spontaneous Emergent Town Events** driven by live world state (*Bonfire Music Night*, *Storm Hearth Huddle*, *Dawn Post-Rain Mushroom Party*, *Frozen River Lantern Walk*, *Firefly Migration*) combined with systemic chemistry, Utility AI needs/moodlets/wishes, and tactile terraforming will transform Hollow Hearth Rev 5.0 from a pretty checklist into an endlessly replayable living autumn toybox.

---

## Part 7: Prioritized Rev 5.0 Remediation Backlog & Screenshot Evidence Index

### 7.1 Prioritized Backlog
- **P0 Blockers (Must Fix First):**
  1. Replace 6 discrete `LayoutTier` cliffs + hardcoded top-bar widths with continuous fluid `@container` + `ViewportMetrics` layout (`MORPH-1`, `MORPH-2`, `MORPH-3`).
  2. Replace hand-rolled `public/sw.js` with `vite-plugin-pwa` (Workbox build-time precache + `/hollow-hearth/` subpath config + separate padded maskable icon + save-before-reload prompt) so Pixel 11 Pro first-install offline launch passes 100% (`PWA-1`).
  3. Fix global `Space` & `Enter` keyboard hijacks in `inputManager.ts` / `GameController.ts` (`A11Y-1`, `A11Y-2`).
  4. Add `focus-trap` + focus-return across all modals/drawers/popovers + `Escape` on `DawnSummaryModal` (`A11Y-3`).
  5. Bundle offline `@fontsource` fonts (incl. `Atkinson Hyperlegible Next`) and fix `--ui-scale` (`85%–160%`) to actually scale all HUD controls (`MORPH-4`, `A11Y-4`).
- **P1 High Priority:**
  6. Fix `DISMISS_DAWN_SUMMARY` auto-save timing so reloads never restore stale `dawn_summary` (`BUG-1`).
  7. Render Cozy Favor objective description in `TownPanel.tsx` (`BUG-2`).
  8. Clamp 3D world callouts by pill half-width & de-overlap Night threat pills (`BUG-3`, `BUG-4`).
  9. Anchor Popovers via `@floating-ui/dom`, anchor Toasts above dynamic `--dock-height` without Drawer collisions (`BUG-5`, `MORPH-2`), and preserve user Minimap preference across Desktop↔Mobile morphs (`MORPH-5`).
  10. Fix all WCAG 2.5.8 (`>= 24 px` desktop) & touch (`>= 44 px` mobile drawers/callouts) targets (`A11Y-5`), dimmed contrast (`A11Y-7`), dynamic `prefers-reduced-motion` + flash/shake toggles (`A11Y-6`), ARIA landmarks/labels (`A11Y-8`), **Visual Sound Captions + Spatial Radar** + CVD color modes (`A11Y-9`), and keyboard 3D world tile reticle (`A11Y-10`).
  11. Wire `visualViewport` & `window.viewport.segments` (foldable posture) into `AdaptiveViewportObserver` (`PWA-4`).
  12. Add automated Playwright + `@axe-core/playwright` + `fast-check` QA harness (§1.5).

### 7.2 Captured Full-Window Screenshot Evidence Index
All 19 screenshots are saved in `C:\Users\Crocodilian\.gemini\antigravity\brain\a069c446-8af3-48d5-8282-a1d95043fad2\`:
- `play-01-hamlet-day1-crops-builds.png` — Day 1 multi-build town + crops (`BUG-3` left-edge clipped callout)
- `play-02-villager-card-schedule.png` — Barnaby Character Card (`BUG-2` missing Cozy Favor objective, `BUG-5` toast overlapping `"1 Pumpkin"` when Drawer open)
- `play-03-thunderstorm-active.png` — Live Thunderstorm rain, puddles, auto-hydrated crops & sheltered villagers
- `play-04-moonlit-frost.png` — Live Moonlit Frost ground & roof rime
- `play-05-cavern-forage-build.png` — Live Subterranean Cavern (`[V]`) foraging & Cavern Lantern placement (`BUG-6` foreground slab)
- `play-06-night-wave-combat.png` — Active Night wave, Hearth Spark & stacked `Sea-Fog Foe` edge pills (`BUG-4`)
- `play-07-dawn-summary.png` — Dawn Summary modal (`A11Y-3` ignores `Escape`, `BUG-1` stale auto-save)
- `play-08-save-export-reloaded.png` — Reloaded Day 2 island restored identically from `HH4.` save code
- `morph-01-desktop-1440x900.png` — Desktop `1440×900` morph baseline (Minimap open)
- `morph-02-pixel11pro-portrait-412x915.png` — Live morph to Pixel 11 Pro Portrait (`412×915`)
- `morph-03-pixel11pro-landscape-915x412.png` — Live morph to Pixel 11 Pro Landscape (`915×412`)
- `morph-04-foldable-unfolded-884x1104.png` — Live morph to Unfolded Foldable (`884×1104`, `MORPH-3` awkward phone-tier stretch)
- `morph-05-square-tablet-1024x768.png` — Live morph to Square Tablet (`1024×768`, **`MORPH-1` P0 `250×40 px` top-bar smash burying Cabin Vitals!**)
- `morph-06-splitscreen-640x820.png` — Live morph to Split-Screen (`640×820`)
- `morph-07-splitscreen-960x540.png` — Live morph to Split-Screen (`960×540`, `MORPH-3` forced mobile landscape + `BUG-3` clipped callout)
- `morph-08-ultrawide-2560x1080.png` — Live morph to Ultrawide (`2560×1080`, `MORPH-4` `1.3×` no-op scale + lost Minimap)
- `morph-09-popover-drawer-stress.png` — Live morph with Drawer + Barometer + Build Mode (`915×412`, **`MORPH-2` P0 `-87 px` left-clipped Dock + Barometer/Drawer collisions!**)
- `morph-10-return-desktop-1440x900.png` — Return morph to `1440×900` (`MORPH-5` Minimap permanently lost!)
- `a11y-01-keyboard-focus-and-scale160.png` — Settings `160% TV` UI Scale selected (`MORPH-4`/`A11Y-4` `0 px` scaling on HUD bars/dock/buttons!)
