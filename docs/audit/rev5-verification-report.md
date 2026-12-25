# Hollow Hearth Rev 5.0 — Automated QA Harness, Real-Chrome WebGL2, Morph, Axe WCAG 2.2 AA & Pixel 11 Pro PWA Verification Report

**Date:** 2026-12-25  
**Verifier:** `qa-harness-verifier` (Wave 4 Automated QA & Visual Verification)  
**Workspace:** `C:\Games\Crocodilian\hollow-hearth`  
**Final Verdict:** **PASS — 100% GREEN ACROSS ALL AUTOMATED GATES & VISUAL AUDIT (Round 2)**

---

## 1. Executive Summary & Final Round 2 Gate Scorecard

Hollow Hearth Rev 5.0's permanent automated QA suite (`tests/integration-e2e.test.ts`, `tests/propertyFuzz.test.ts`, and `e2e/{gameplay-loop,form-factor-morph,accessibility,pwa-subpath-offline,helpers}.spec.ts`) caught **6 real defects in Round 1** (including a critical P0 save-validation data-loss bug on fractional `lastEventEndDay`, a `17px` `1440×900` top-bar graze, 5 Axe `aria-prohibited-attr` nodes on star/heart pips, `Escape` focus-return drops to `BODY`, and 4 legacy Rev 4 test mock breaks).

Following surgical fixes from `@kernel-patch-fixer` (`#101`) and `@ui-adaptive-a11y` (`#102`), **Round 2 re-verification passed 100% of every TypeScript, Vitest, `fast-check` fuzzing, production build, real-Chrome WebGL2 gameplay, 12-viewport continuous morphing, Axe WCAG 2.2 AA, Pixel 11 Pro `/hollow-hearth/` offline PWA, and visual craft gate with ZERO errors and ZERO warnings!**

| Verification Gate | Command | Round 1 | Round 2 (Final) | Exact Round 2 Metrics |
| :--- | :--- | :---: | :---: | :--- |
| **TypeScript Strict Check** | `npm run typecheck` | FAIL (`4` mock errs) | **PASS** | **exit 0** (`0` TS errors across `src/` & `tests/`) |
| **Full Vitest + `fast-check` Suite** | `npm test` | FAIL (`13` fails) | **PASS** | **23/23 files, 159/159 tests passed** in **`17.82s`** (`< 20s` budget; `propertyFuzz.test.ts` `7/7`, `integration-e2e.test.ts` `4/4`, 20-day 4-archetype soak at **`0.0606–0.0866 ms/tick`**!) |
| **Production Build + Workbox PWA** | `npm run build` | — | **PASS** | **exit 0** (`2.77s`, `24` Workbox precache entries, `dist/sw.js`, `dist/manifest.webmanifest`, `dist/404.html`, 11 bundled `.woff2` fonts) |
| **E2E: Full Real-Chrome Suite** | `npm run test:e2e` | FAIL (`3/5` fails) | **PASS** | **5/5 tests passed in `16.6s`** (`0` console errors, `0` page errors, `0` WebGL errors, `0` autoplay warnings) |
| — `e2e/gameplay-loop.spec.ts` | Real Chrome WebGL2 | FAIL (`DEFECT-PERSIST-1`) | **PASS** | **`3.9s`** — Title → Studio → Sculpt (`raise_hill`/`sculpt_water`/`plant_grove`) → `hearth_bonfire` + `wind_chime_post` → Brushfire + `DOUSE_FIRE` + Ash `+40%` → Moonlit Frost Ice Bridge → Mind Card (6 Needs, Moodlets, Rumors, explicit `VillagerWish.objectiveText`) → Sandbox Dials + `wandering_peddler` trade → `DawnSummaryModal` `Escape` + full page reload (`BUG-1` fixed!) → `HH5.` export/import round-trip! |
| — `e2e/form-factor-morph.spec.ts` | 12-Viewport Zero-Reload Morph | FAIL (`1440×900` graze) | **PASS** | **`5.3s`** — **12/12 viewports `0 px` overlap**, **`0` clipped docks/callouts**, Popover/Drawer mutual exclusion (`MORPH-2`), Minimap restored on return (`MORPH-5`), real pixel scaling `uiScalePct` `100% → 140%` (`MORPH-4`)! |
| — `e2e/accessibility.spec.ts` | `npm run test:a11y` (Axe WCAG 2.2 AA) | FAIL (`5` ARIA + `Escape`) | **PASS** | **`2/2` passed in `9.5s`** — **`0` Axe WCAG 2.2 AA violations across all 9 surfaces** (Title, Studio, Active HUD, Town Roster & Mind Card, Sandbox, Cabin, Settings, High-Contrast+Atkinson+Okabe-Ito, Dawn Summary); `document.fonts.size >= 3` loaded; `Space`/`Enter` non-hijack (`A11Y-1`/`A11Y-2`); `focus-trap` + `Escape` focus return (`A11Y-3`); `>= 24×24px` desktop & `>= 44×44px` Pixel 11 Pro touch targets (`A11Y-5`); Visual Sound Captions active while muted (`A11Y-9`)! |
| — `e2e/pwa-subpath-offline.spec.ts` | Pixel 11 Pro `/hollow-hearth/` PWA | PASS | **PASS** | **`6.7s`** — `/hollow-hearth` → `301` → `/hollow-hearth/`, Workbox SW activated on **FIRST VISIT**, offline reload **`firstVisitOfflineOk === true`** (`0` `503`s, `0` failed requests), valid manifest (`id`/`scope`/`start_url`, separate `any` & `maskable` icons), `dist/404.html` verified! |

---

## 2. Round 1 → Round 2 Defect Resolution Ledger

Every single defect caught in Round 1 was fixed cleanly by its owner and verified closed in Round 2:

| Defect ID (Sev) | Owner | Root Cause Caught in Round 1 | Round 2 Verification |
| :--- | :--- | :--- | :---: |
| **`DEFECT-PERSIST-1` (P0)** | `kernel-patch-fixer` | `emergentEventSystem.ts:233` stored fractional `lastEventEndDay = day + clockHour / 24`, rejected by `isNonNegInt` at `src/persistence/schema.ts:2570` (wiping saves on reload after any emergent event). | **VERIFIED FIXED** (`isNonNegNum`; `gameplay-loop.spec.ts` full page reload after Peddler + Lantern Walk preserves island & Day cleanly!) |
| **`DEFECT-UI-1` (P0)** | `ui-adaptive-a11y` | `17px` (`698 px²`) top-bar overlap between `.hh-unified-bar` & `.hh-res-bar` at `1440×900` (+ P2 `Chem` minimap tab clip & Spatial Radar peeking behind open `.hh-drawer`). | **VERIFIED FIXED** (`12/12` viewports `0 px` overlap; visual audit confirms generous daylight at `1440×900`, crisp 248px 6-tab Minimap `Bio Fog Town Wave Cave Chem`, clean Radar clearance!) |
| **`DEFECT-UI-2` (P0)** | `ui-adaptive-a11y` | `HeartPips` & `StarPips` (`GameIcons.tsx:411,430`) lacked `role="img"` on `<span aria-label>`, causing `5` Axe `aria-prohibited-attr` violations. | **VERIFIED FIXED** (`0` Axe WCAG 2.2 AA violations across all 9 audited surfaces!) |
| **`DEFECT-UI-3` (P1)** | `ui-adaptive-a11y` + `kernel-patch-fixer` | Pressing `Escape` on `NewIslandStudio` or `SideDrawer` dropped focus to `BODY` instead of returning to the trigger button (`TitleOverlay` unmounting button + `useFocusTrap` `setReturnFocus` & `InputManager` `Escape` race). | **VERIFIED FIXED** (`Escape` cleanly restores focus to `new-island-btn` and `[data-drawer-btn="*"]` across Studio & Drawers!) |
| **`DEFECT-TESTS-1` (P0)** | `kernel-patch-fixer` | Legacy Rev 4 test mocks in `tests/sim-combat.test.ts` & `tests/sim-town.test.ts` lacked `chemistry`, `needs`, and `stepUtilityAi` (4 TS errors, 10 Vitest failures). | **VERIFIED FIXED** (`npm run typecheck` exit 0; `npm test` `23/23` files, `159/159` tests green in `17.82s`!) |
| **`DEFECT-SIM-1` (P2)** | `kernel-patch-fixer` | `createRev5EngineFromState` ran `stepFog(0.01)` & `stepChemistry2Hz(0.01)` even when `state.tick > 0`, slightly advancing partially eroded miasma on reload. | **VERIFIED FIXED** (guarded behind `if (state.tick === 0)`; `propertyFuzz.test.ts` `7/7` green!) |

---

## 3. Permanent QA Harness Coverage Delivered

1. **`tests/integration-e2e.test.ts`:** Aligned to Rev 5.0 (`createRev5Engine`, `saveVersion: 5`, `HH5.`), verifying 64/80/96/128 map sizes, `quick_hamlet` Utility AI + Wishes, `wild_fox`, Sculpt & Sandbox props (`raise_hill`, `hearth_bonfire`, `wind_chime_post`), Cave Portal dive, Day 1 → Night 1 → Dawn Summary → Day 2, lossless `v1/v2 → v5` migration + `HH5.` deterministic replay parity, and Shrine/Deepheart/Lighthouse victory + voluntary raid.
2. **`tests/propertyFuzz.test.ts` (`fast-check@5.0.1`):** 7 randomized property invariants covering:
   - `0` NaNs / `0` negative resources across chaotic economy, crafting, building, terraforming, offering & sandbox streams.
   - `ChemistryGrid` value bounds (`[0..1]`/`[0..1.5]`/`[0..255]`) & strict `activeFireIndices` bijection.
   - Cozy Safety Contract (`cabin_hearth`, `grand_lighthouse`, shrines 100% fireproof; `cozyFireSafeHomes: true` protects intact homes; `false` degrades to `BatteredRuin`, never deleting).
   - Zero-stranding safe shore nudge on frozen stream thaw.
   - Utility AI strictly finite scores, bounded 6 Needs `[0..100]`, and non-empty `VillagerWish.objectiveText`.
   - Terraforming guardrails (5-tile ocean moat, cabin, shrines, cave portals & exits, buildings strictly protected).
   - `HH5.` save round-trip checksum & field isomorphism + double round-trip idempotence.
3. **`e2e/gameplay-loop.spec.ts`**, **`e2e/form-factor-morph.spec.ts`**, **`e2e/accessibility.spec.ts`**, **`e2e/pwa-subpath-offline.spec.ts`**, and **`e2e/helpers.ts`**: Permanent real-Chrome WebGL2 CI-ready Playwright suites.

---

## 4. Round 2 Visual Verification Screenshot Audit

All 9 full-window real-Chrome verification screenshots were refreshed in Round 2 under `C:\Users\Crocodilian\.gemini\antigravity\brain\64eb83d4-9888-4a44-b025-d7c9de90ebda\` and visually verified via `read_file`:

| Screenshot | Viewport | Round 2 Visual Verification |
| :--- | :---: | :--- |
| `01-title-screen.png` | `1440×900` | **PASS** — Crisp Fraunces + Plus Jakarta Sans typography over live orbiting 3D autumn island with wild fox trotting below the hero card. |
| `02-daytime-sandbox-bonfire-chimes-sculpt.png` | `1440×900` | **PASS** — Generous daylight between all 3 top-bar pods (`0 px` overlap!), unclipped 6-tab Minimap (`Bio Fog Town Wave Cave Chem`), sparkling sculpted pond, glowing Hearth Bonfire & Wind Chimes, 5-prop Decor dock. |
| `03-villager-mind-and-captions.png` | `1440×900` | **PASS** — Crisp `Township, Minds & Wishes` drawer (`Barnaby Bough · Radiant`, 6 Needs, 4 Moodlets, explicit Wish `Breezy Orchard Chimes: Build 1 Autumn Wind Chimes in Cinder Orchard`), Rumor toast, and directional Sound Captions + Spatial Radar cleanly spaced left of the drawer. |
| `03b-sandbox-peddler-and-captions.png` | `1440×900` | **PASS** — Clean `Sandbox, Events & Wildlife` drawer (`32 Frozen Ice`, `Wandering Island Peddler` 3 trades, live Sandbox Rules dials), zero Radar overlap. |
| `04-night-ice-fire-chemistry.png` | `1440×900` | **PASS** — Stunning Moonlit Frost rime, golden frost-free Cabin/Bonfire warmth halo, blazing HDR brushfire, single-row status pills (`Frozen River Lantern Walk` + `1 Brushfire`), crisp unclipped golden `Chem` tab on Minimap showing cyan frozen brook + warm hearth + active brushfire dot, clamped World Callouts! |
| `05-pixel11-portrait-412x915.png` | `412×915` | **PASS** — Clean 2-row top bar, `>= 44×44` touch targets, toasts cleanly above 2-row dock, `0 px` overlap. |
| `06-pixel11-landscape-915x412.png` | `915×412` | **PASS** — Ultra-crisp single-row top bar & horizontal dock, Sound Caption floats cleanly above dock, `0 px` overlap (`MORPH-2` fixed). |
| `07-tablet-1024x768.png` | `1024×768` | **PASS** — Clean compact pantry pill, generous spacing (`MORPH-1` permanently fixed), crisp Minimap. |
| `08-foldable-884x1104.png` | `884×1104` | **PASS** — Clean tablet-class unfolded layout (`MORPH-3` permanently fixed), full 8-card dock, crisp Minimap, `0 px` overlap. |

**Process Cleanup Verified:** `Get-NetTCPConnection -LocalPort 4173 -State Listen` returned `0` lingering server processes.
