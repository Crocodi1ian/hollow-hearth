# Hollow Hearth Implementation Plan

> **For agentic workers:** Follow TDD (`test-driven-development`) for every simulation and storage module. Keep files focused, strict TypeScript clean, and commit after each verified milestone.

**Goal:** Build and deploy **Hollow Hearth**, a polished, mobile-first cozy-spooky Halloween cabin farming, life-sim, base-builder, and nighttime tower-defense PWA.

**Architecture:** Deterministic pure-TypeScript simulation engine (`src/game/`) decoupled from the 60fps Canvas 2D cozy-spooky renderer (`src/render/`), procedural Web Audio synth (`src/audio/`), and mobile touch HUD (`src/ui/`), bundled with Vite and deployed to Cloudflare Workers Static Assets.

**Tech Stack:** Vite, TypeScript (strict), HTML5 Canvas 2D, Web Audio API, Vitest, PWA (Manifest + Service Worker), Cloudflare Workers Static Assets.

**Spec:** `docs/superpowers/specs/2026-12-24-hollow-hearth-design.md`

## Global Constraints

- Grid is `9 × 11` (`COLS = 9`, `ROWS = 11`), Cabin occupies `cols 3..5, rows 4..5`, Forest Entry Gates at `(4,0)`, `(0,5)`, `(8,5)`, `(4,10)`.
- Strict TypeScript (`npx tsc --noEmit` passes with 0 errors), Vitest suite passes with 0 failures, Vite production build passes with 0 errors.
- Mobile portrait primary viewport (`390×844` / `360×800`), minimum 44px touch targets on all HUD controls, safe-area insets, zero horizontal scroll or viewport clipping.
- Zero external runtime CDNs (fonts/audio/assets all local or procedural so offline PWA works 100%).
- Forgiving failure state: cabin reaching 0 HP restores to 50% HP at Dawn and retries the night without erasing the farm.

## Review Focus

1. **Complete Wall-Off Pathfinding:** Player walls off all 4 lanes with Briar Fences → ground monsters must still path cleanly to the nearest fence, attack it until broken, and proceed to the cabin (never NaN, never freeze).
2. **Zero-Resource / Low-Energy Edge Cases:** Player runs out of Wood/Energy/Seeds → watering/planting/harvesting/petting remain 0-energy, Stoke Hearth accepts Embers fallback, and Dawn always grants recovery energy + starter wood/seed safety net if completely broke.
3. **Rapid Multi-Tap & Mid-Night Actions:** Tapping rapidly on mobile during Night must respect Hearth Spark cooldown, collect nearby Ember drops without accidental building, and prevent negative resource balances.
4. **Corrupt or Old Save Data:** Malformed JSON or unknown version in `localStorage` must fall back gracefully to a fresh game without crashing boot.
5. **High-DPR / Resize / Audio Unlock:** Portrait-to-landscape resize, 2x/3x mobile DPR, and browser autoplay restrictions must never distort hit-testing coordinates or throw uncaught AudioContext errors.

---

### Task 1: Project Scaffold, Tooling & Bespoke Art Assets
**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `index.html`, `public/manifest.webmanifest`, `public/sw.js`
- Generate via `image-generator`: `public/art/title-hero.png`, `public/art/icon-raw.png` → resize into `public/art/icon-192.png`, `public/art/icon-512.png`, `public/art/apple-touch-icon.png`

### Task 2: Core Types, Config & Weighted Flow-Field Pathfinding (TDD)
**Files:**
- Create: `src/game/types.ts`, `src/game/config.ts`, `src/game/pathfinding.ts`
- Test: `tests/pathfinding.test.ts`
**Interfaces:**
- Produces: `GameState`, `Tile`, `StructureType`, `CropType`, `MonsterType`, `createInitialState(seed?: number): GameState`, `getWaveForNight(night: number): WaveSpawnEntry[]`, `computeFlowField(state: GameState): FlowField`, `getNextMoveVector(field: FlowField, x: number, y: number): { dx: number; dy: number }`

### Task 3: Farming, Clearing, Cabin Life-Sim & Building Simulation (TDD)
**Files:**
- Create: `src/game/simulation.ts` (Part 1: Day actions, farming, clearing, cabin upgrades, brews, cat, building, Dawn progression)
- Test: `tests/farming.test.ts`, `tests/building-and-cabin.test.ts`
**Interfaces:**
- Produces: `performTileTap(state, col, row): ActionResult`, `buildStructure(state, col, row, type): ActionResult`, `upgradeStructure(state, col, row): ActionResult`, `salvageStructure(state, col, row): ActionResult`, `buySeed(state, crop): ActionResult`, `stokeHearth(state): ActionResult`, `repairCabin(state): ActionResult`, `upgradeCabin(state): ActionResult`, `brewRecipe(state, brew): ActionResult`, `petCat(state): ActionResult`, `resolveDawn(state, survived: boolean): DawnSummary`

### Task 4: Nighttime Survival, Tower Defense Combat, Boss & Save Storage (TDD)
**Files:**
- Modify: `src/game/simulation.ts` (Part 2: `startNight`, `stepSimulation`, tower targeting, splash/slow/stun/knockback, Hearth Spark, Bramble night behavior, Boss wisp summon, drop collection)
- Create: `src/game/storage.ts`
- Test: `tests/combat-and-waves.test.ts`, `tests/storage.test.ts`, `tests/balance-soak.test.ts`

### Task 5: Cozy-Spooky Canvas 2D Renderer, Sprites & Dynamic Night Lighting
**Files:**
- Create: `src/render/palette.ts`, `src/render/sprites.ts`, `src/render/lighting.ts`, `src/render/renderer.ts`
**Interfaces:**
- Produces: `GameRenderer` class with `resize(cssW, cssH, dpr)`, `screenToTile(x, y)`, `render(state, uiOverlayState, nowMs)`, `spawnVisualBurst(...)`.

### Task 6: Procedural Web Audio Engine & Mobile-First HUD / UI
**Files:**
- Create: `src/audio/soundEngine.ts`, `src/ui/styles.css`, `src/ui/hud.ts`, `src/main.ts`
**Interfaces:**
- Produces: `SoundEngine` (unlock, playSfx, updateAmbience, setMusicMuted, setSfxMuted), `HudController` (title screen, top bar, bottom dock, seed strip, build strip, cabin drawer, inspector popover, almanac modal, dawn summary, toast notifications).

### Task 7: Integration, Balance Soak Verification & Real Mobile Browser Playtest
- Run full Vitest suite (including Nights 1–7 balance soak test), `tsc --noEmit`, `npm run build`.
- Dispatch `browser` subagent on `390×844` mobile viewport against local dev/preview server: verify title screen, tap Start, farm/water/chop/build, ring Dusk Bell, survive Night 1, verify Dawn summary, open Cabin Drawer & Almanac, check zero console errors & inspect screenshots!
- Fix any visual, layout, UX, or gameplay polish items discovered during playtesting.

### Task 8: Deploy Live to Cloudflare Workers Static Assets & Verify Live URL
- Deploy production `dist/` via Cloudflare Workers Static Assets (`hollow-hearth`) and verify live HTTPS URL loads cleanly with `browser` subagent on mobile viewport!
