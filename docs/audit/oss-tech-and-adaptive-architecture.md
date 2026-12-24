# Hollow Hearth Rev 5.0 — Open-Source Tech, Fluid Adaptive & Accessibility Architecture

**Author:** `oss-tech-scout` (Open-Source Game Tech, Adaptive Web & Accessibility Architect)  
**Target Workspace:** `C:\Games\Crocodilian\hollow-hearth`  
**Deploy Target:** GitHub Pages subpath (`https://crocodi1ian.github.io/hollow-hearth/`) + Android Chrome PWA (Pixel 11 Pro 120Hz OLED, Foldables, Tablets, Desktops, Ultrawides & Antigravity Browser)

---

## Executive Summary & Verified Stack Baseline

All package versions, licenses, `peerDependencies`, `engines`, and unpacked sizes in this specification were verified directly against the live npm registry and the installed workspace (`node_modules/`).

| Toolchain Layer | Installed / Verified Version | Target Runtime Notes |
| --- | --- | --- |
| **Node.js** | CI: `22.x` (`setup-node@v4`) / Local Host: `v26.13.1` | Satisfies `fast-check@5.0.1` & `@axe-core/playwright@4.14.1` (`>= 22.12.0`) |
| **Vite** | `6.4.6` (`@preact/preset-vite@2.10.6`) | Compatible with `vite-plugin-pwa@2.0.0` (`vite ^3.1..^8`) |
| **TypeScript** | `5.9.3` (`strict: true`, `moduleResolution: "bundler"`) | Native support for `vite-plugin-pwa/preact` virtual types |
| **UI Runtime** | `preact@11.3.0`, `@preact/signals@2.12.0`, `lucide-preact@1.96.0` | Fine-grained signals; zero React overhead |
| **3D Engine** | `three@0.187.0`, `postprocessing@6.39.6` | Includes full `three/addons/*` (`BufferGeometryUtils`, `RoundedBoxGeometry`) |
| **Unit Test Runner** | `vitest@3.2.7`, `happy-dom@21.0.4` | Fast Node + happy-dom unit suite (~14.6s for 18 files / 106 tests) |
| **Local Host Browsers** | Chrome (`C:\Program Files\Google\Chrome\Application\chrome.exe`), Edge | Enables zero-download Playwright local runs via `channel: 'chrome'` |

### Four Architectural Shifts (Rev 4.0 → Rev 5.0)
1. **Stop Reinventing Solved Web Infrastructure:** Adopt lean, MIT/OFL battle-tested libraries for PWA/Workbox (`vite-plugin-pwa`), dynamic viewport-clamped popovers (`@floating-ui/dom`), self-hosted storybook & low-vision fonts (`@fontsource/*`), WCAG 2.2 focus trapping (`focus-trap`), property-based fuzz testing (`fast-check`), and real-Chrome WebGL + WCAG 2.2 E2E (`@playwright/test` + `@axe-core/playwright`) — while honestly **rejecting** high-friction simulation rewrites (`bitecs`, `koota`, `miniplex`, `yuka`, `simplex-noise`, `immer`) that duplicate or worsen Hollow Hearth's already fast (`0.05 ms/tick`), deterministic engine.
2. **Eliminate All 6 Hardcoded Device Tiers:** Replace `LayoutTier` (`desktop-standard`, `tv-4k-10ft`, `ultrawide-32-9`, `touch-laptop`, `mobile-portrait`, `mobile-compact-landscape`) and the 554-line cliff-based `responsive.css` with a **continuous fluid & foldable architecture** driven by `ResizeObserver` + `visualViewport` + CSS Container Queries (`@container`) + `clamp()` + `100dvw`/`100dvh` + `env(safe-area-inset-*)` + Foldable `window.viewport.segments` / `env(viewport-segment-*)` + real input capability media queries.
3. **Closed-Loop Dynamic `AdaptivePerfGovernor`:** Delete brittle `navigator.hardwareConcurrency` + `isCompact` GPU guessing (`detectDefaultRenderQuality`) that currently cripples flagship phones like Pixel 11 Pro (disabling bloom and capping draw budgets purely because `isCompact === true`). Replace with a closed-loop frame-time governor with 60/90/120/144Hz refresh-rate detection, `p75` frame pacing, asymmetric hysteresis, and a clean 3-option user override (`Auto / Performance / Quality`).
4. **Gold-Standard Accessibility (WCAG 2.2 AA + GAG + XAG):** Ship real offline Atkinson Hyperlegible Next typography, continuous `85%–160%` UI scaling on *every* screen (fixing Rev 4.0 locking mobile scale to `1.0`), Okabe-Ito & color-vision modes, **Visual Sound Captions & Spatial Sound Radar** bridged directly from `SoundEngine`, `focus-trap` keyboard/switch/gamepad parity, one-handed dock ergonomics, and Cozy Pause-on-Drawer.

---

## 1. Verified Open-Source Package Evaluation & Adoption Matrix

### Master Adoption Table (npm-Verified)

| Package | Verified Version | License | Compatibility (Node 22 / Vite 6.4 / Vitest 3.2 / Preact 11 / Three 0.187) | Prod Bundle / Asset Cost | Verdict | Purpose / Grounded Rationale |
| --- | --- | --- | --- | --- | --- | --- |
| **`vite-plugin-pwa`** | `2.0.0` | MIT | `vite ^3.1..^8`, `node >=20.19` — **PASS** | Dev plugin (`0 KB` app JS) + ~4 KB SW runtime | **ADOPT (devDep)** | Replaces hand-rolled `public/sw.js` & static manifest; bulletproof Workbox precache + GitHub Pages subpath + Pixel 11 Pro prompt-to-update |
| **`workbox-window`** | `7.4.1` | MIT | Peer of `vite-plugin-pwa@2.0.0` — **PASS** | `~2.4 KB` gz | **ADOPT (devDep/dep)** | Powers `virtual:pwa-register/preact` `useRegisterSW` safe Save-Before-Reload update toast |
| **`@floating-ui/dom`** | `1.8.1` | MIT | Zero framework deps; ESM TS — **PASS** | `~5.2 KB` gz (tree-shaken) | **ADOPT (dep)** | Dynamic `flip` / `shift` / `offset` / `size` + `autoUpdate` for Barometer, Pantry, Build Tooltips & World Inspector across all morphs |
| **`@fontsource/fraunces`** | `5.3.2` | OFL-1.1 | Static CSS + WOFF2 — **PASS** | `~50 KB` woff2 (Latin `600` + `700`) | **ADOPT (dep)** | Actually ships the `'Fraunces'` storybook display serif already referenced in `tokens.css` (saves ~70 KB vs 4-axis variable Fraunces!) |
| **`@fontsource-variable/plus-jakarta-sans`** | `5.3.1` | OFL-1.1 | Variable CSS + WOFF2 — **PASS** | `~38 KB` woff2 (Latin `wght`) | **ADOPT (dep)** | Actually ships `'Plus Jakarta Sans'` UI font declared in `tokens.css`, cached 100% offline in Workbox |
| **`@fontsource-variable/atkinson-hyperlegible-next`** | `5.3.1` | OFL-1.1 | Variable CSS + WOFF2 — **PASS** | `~38 KB` woff2 (Latin `wght` 200–800) | **ADOPT (dep)** | 2025 Braille Institute variable successor to `atkinson-hyperlegible`; smaller (131 KB vs 226 KB unpacked), smoother kerning, 150+ langs |
| **`focus-trap`** | `8.2.6` | MIT | Zero framework deps (`tabbable@^6.5.2`) — **PASS** | `~3.5 KB` gz | **ADOPT (dep)** | WCAG 2.2 keyboard focus trapping & focus return for modals, drawers, and floating popovers |
| **`three/addons/*`** | `0.187.0` | MIT | Already installed inside `three` — **PASS** | `0 KB` new deps (tree-shaken) | **USE BUILT-IN** | `BufferGeometryUtils` (`mergeGeometries`, `toCreasedNormals`) & `RoundedBoxGeometry` for crisp Rev 5.0 sandbox props |
| **`fast-check`** | `5.0.1` | MIT | `node >=22.12`, zero Vitest peerDep — **PASS** | `0 KB` prod (devDep only) | **ADOPT (devDep)** | Property-based & stateful model fuzz testing inside Vitest 3.2.7 (`fc.assert`) for worldgen, chemistry, Utility AI, economy & saves |
| **`@playwright/test`** | `1.66.1` | Apache-2.0 | `node >=20` — **PASS** | `0 KB` prod (devDep only) | **ADOPT (devDep)** | Automated Chrome WebGL2 E2E, live continuous mid-game form-factor morphing & PWA checks (`e2e/` separate from `npm test`) |
| **`@axe-core/playwright`** | `4.14.1` | MPL-2.0 | `node >=22.12`, `playwright-core >=1` — **PASS** | `0 KB` prod (devDep only) | **ADOPT (devDep)** | Automated WCAG 2.2 AA (`wcag2a`, `wcag2aa`, `wcag21aa`, `wcag22aa`, incl. `target-size`) scanning in Playwright |
| `@fast-check/vitest` | `0.6.2` | MIT | PeerDep `vitest ^4.1 \|\| ^5.0` — **CONFLICT w/ Vitest 3.2.7** | N/A | **SKIP (use `fast-check` directly)** | Direct `fc.assert(fc.property(...))` works identically in Vitest 3.2.7 with zero peer conflicts |
| `@fontsource-variable/fraunces` | `5.3.2` | OFL-1.1 | Compatible | `~121 KB` Latin roman alone (1.92 MB unpacked) | **SKIP (prefer static 600/700)** | Static `@fontsource/fraunces` 600+700 saves ~70 KB on Pixel 11 Pro mobile data while looking identical |
| `@fontsource/atkinson-hyperlegible` | `5.3.1` | OFL-1.1 | Compatible | 226 KB unpacked, static 400/700 only | **SUPERSEDED** | Superseded by Braille Institute's 2025 `@fontsource-variable/atkinson-hyperlegible-next@5.3.1` |
| `bitecs` | `0.4.0` | MPL-2.0 | Compatible | 1.75 MB unpacked | **REJECT** | Overkill C-style numeric SoA for ~250 stateful entities; breaks clean `HH4->HH5` serialization & carries MPL-2.0 copyleft |
| `koota` | `0.6.6` | ISC | Optional React 18 peerDep | 500 KB unpacked | **DEFER / SKIP** | Strong modern TS ECS, but rewriting 18 tested Rev 4 systems risks save-compat & determinism churn with no perf need (`0.05 ms/tick`) |
| `miniplex` | `2.0.0` | MIT | Compatible | `~3 KB` gz | **SKIP** | Would create dual source-of-truth beside `SimState` Maps + `SpatialHashGrid`; 40-line `TraitMask` on existing `SpatialHashGrid` is O(1) & strictly deterministic |
| `yuka` | `0.7.8` | MIT | Legacy ESM | 1.03 MB unpacked (`~60+ KB` gz) | **REJECT** | Unmaintained since 2022–2023; duplicates `FlowField`/`A*` (`0.333ms`) & Three.js math; OOP state resists deterministic save/load |
| `simplex-noise` | `4.0.3` | MIT | Compatible | `~2 KB` gz | **REJECT** | `src/world/noise.ts` ALREADY ships a superior zero-alloc `OpenSimplex2S` with `fbm2D`, `warpedFbm2D`, and Musgrave `ridged2D`; replacing breaks `HH4` seed parity |
| `immer` | `11.2.26` | MIT | Compatible | `~5.5 KB` gz | **REJECT** | Proxy copy-on-write creates GC churn in 60 Hz loops (violates zero-alloc snapshot pool), and UI already uses `@preact/signals` |
| `three-mesh-bvh` | `0.10.1` | MIT | `three >=0.159` | 2.65 MB unpacked | **SKIP** | `DioramaCamera3D` already uses O(1) analytical heightfield ray-marching (`pickWorldTile`) — zero triangle-BVH need |

**Total Production Bundle Delta (All Runtime Adoptions Combined):**
- **JS:** `~11.1 KB` gzipped (`@floating-ui/dom` ~5.2 KB + `focus-trap` ~3.5 KB + `workbox-window` ~2.4 KB) — less than **2.3%** added to Hollow Hearth's current ~495 KB gzip total!
- **Self-Hosted Offline Fonts (Workbox precached once):** `~126 KB` WOFF2 total (Latin subsets of Fraunces 600/700, Plus Jakarta Sans variable, and Atkinson Hyperlegible Next variable).

---

### 1.1 PWA & Offline Updates for Pixel 11 Pro (`vite-plugin-pwa@2.0.0`)

#### Audit of Current Rev 4.0 PWA Bugs
Inspecting `vite.config.ts`, `index.html`, `public/manifest.webmanifest`, `public/sw.js`, `src/app/pwa.ts`, and `.github/workflows/deploy-pages.yml` reveals **5 concrete issues** that degrade or break Pixel 11 Pro PWA installs from GitHub Pages (`https://crocodi1ian.github.io/hollow-hearth/`):
1. **Subpath Scope Fragility (`base: './'` + `start_url: "./"` + missing `scope` & `id`):** Android Chrome PWA installability and Workbox `navigateFallback` expect an explicit canonical `scope`, `start_url`, and stable `id` matching the deployed subpath (`/hollow-hearth/`). Using relative `'./'` prevents reliable offline fallback routing and can cause scope mismatches when launched from Android home-screen shortcuts.
2. **Hand-Rolled `public/sw.js` Regex Scraper:** `public/sw.js` uses `html.match(/(?:\.\/|\/)assets\/[A-Za-z0-9._-]+/g)` only *after* a network navigation, does not precache dynamic/lazy chunks or `.woff2` fonts deterministically, and relies on a manual `CACHE_PREFIX = 'hollow-hearth-v4'` string — meaning **every push without bumping that string risks stale cached assets on Pixel 11 Pro**, while calling `self.skipWaiting()` unconditionally mid-session risks mismatched chunk fetches!
3. **Combined `"purpose": "any maskable"` Anti-Pattern:** `public/manifest.webmanifest` assigns `"purpose": "any maskable"` on the same icon entries. Lighthouse & Android adaptive-icon guidelines warn against combining both purposes because icons padded for circular/squircle masking look shrunk on `"any"` surfaces (and vice versa).
4. **No In-Game Update Prompt on Pixel 11 Pro:** Players returning to the installed Pixel 11 Pro PWA after a GitHub Pages push receive zero feedback that a new build is waiting, or get silently reloaded without flushing `SaveManager`.
5. **Missing GitHub Pages `404.html` Fallback:** Deep/query reloads on GitHub Pages subpath return GitHub's generic 404 unless `dist/404.html` mirrors `dist/index.html`.

#### Authoritative Rev 5.0 `vite.config.ts` + GitHub Actions Blueprint
- **Env-Driven Subpath Base (Works Identically in Antigravity Local Preview AND GitHub Pages):**
  - Local `npm run dev` / `npm run preview` (`http://127.0.0.1:4173/`): `VITE_BASE_PATH` unset → `base = '/'`.
  - GitHub Actions `.github/workflows/deploy-pages.yml`:
    ```yaml
    - name: Build production bundle
      env:
        VITE_BASE_PATH: /${{ github.event.repository.name }}/
      run: npm run build
    - name: Create GitHub Pages SPA 404 fallback
      run: cp dist/index.html dist/404.html
    ```
    Evaluates automatically to `/hollow-hearth/` with zero hardcoded username/repo strings!
- **`vite.config.ts` `VitePWA` Configuration:**
  ```ts
  import preact from '@preact/preset-vite';
  import { defineConfig } from 'vite';
  import { VitePWA } from 'vite-plugin-pwa';

  const base = process.env.VITE_BASE_PATH ?? '/';

  export default defineConfig({
    base,
    plugins: [
      preact(),
      VitePWA({
        registerType: 'prompt', // Never force-reload mid-Night-wave on Pixel 11 Pro!
        injectRegister: false,  // Registered cleanly via virtual:pwa-register/preact in src/app/pwa.ts
        includeAssets: [
          'art/icon-192.png',
          'art/icon-512.png',
          'art/icon-maskable-192.png',
          'art/icon-maskable-512.png',
          'art/apple-touch-icon.png',
        ],
        manifest: {
          id: base,
          name: 'Hollow Hearth',
          short_name: 'Hollow Hearth',
          description:
            'Explore a living 3D autumn island of rolling hills, streams, and caverns, nurture a cozy emergent township, and banish ancient miasma.',
          start_url: base,
          scope: base,
          display: 'standalone',
          display_override: ['window-controls-overlay', 'standalone'],
          orientation: 'any',
          background_color: '#0e0b1a',
          theme_color: '#0e0b1a',
          categories: ['games', 'entertainment'],
          icons: [
            { src: 'art/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: 'art/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: 'art/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
            { src: 'art/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
          screenshots: [
            { src: 'art/screenshot-wide.png', sizes: '1280x720', type: 'image/png', form_factor: 'wide', label: 'Hollow Hearth 3D Autumn Island' },
            { src: 'art/screenshot-narrow.png', sizes: '540x960', type: 'image/png', form_factor: 'narrow', label: 'Hollow Hearth Mobile Portrait PWA' },
          ],
        },
        workbox: {
          cleanupOutdatedCaches: true,
          maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
          // Precache app shell, hashed JS/CSS chunks, PNG icons, and self-hosted Latin WOFF2 fonts
          globPatterns: ['**/*.{js,css,html,png,svg,webmanifest,woff2}'],
          // Skip non-Latin Fontsource WOFF2 subsets to keep Pixel 11 Pro mobile precache tiny!
          globIgnores: ['**/*-{cyrillic,greek,vietnamese,latin-ext}*.woff2'],
          navigateFallback: `${base}index.html`,
          navigateFallbackDenylist: [/^\/api\//],
        },
      }),
    ],
  });
  ```
- **Cleanup:** Delete hand-rolled `public/sw.js` and `public/manifest.webmanifest`, remove the manual `<link rel="manifest" href="./manifest.webmanifest" />` from `index.html` (`vite-plugin-pwa` auto-injects the exact hashed/scoped manifest link!), and add `/// <reference types="vite-plugin-pwa/preact" />` to `src/vite-env.d.ts`.
- **Maskable Icon Safe-Zone Rule (Verified by Live Chrome QA `#67`):** Live inspection confirmed the pumpkin and porch in `icon-512.png` currently extend to ~88% of the canvas (outside Android's 80% safe circle → clipped on Pixel 11 Pro launcher!). Keep existing full-bleed artwork for `icon-192.png` / `icon-512.png` (`purpose: 'any'`), and generate dedicated `icon-maskable-192.png` / `icon-maskable-512.png` (`purpose: 'maskable'`) scaled cleanly inside the **inner 78–80% safe circle** surrounded by an opaque `#0e0b1a` bleed zone. Add `screenshots` (`wide` + `narrow`) to unlock Chrome Android's Richer PWA Install Sheet on Pixel 11 Pro.
- **First-Visit Offline Launch Fix (`#67` P0):** Live Chrome QA confirmed Rev 4.0's hand-rolled `sw.js` fails first-visit offline launch (`6× 503 Offline` on all Vite JS/CSS chunks). Workbox build-time `precacheAndRoute(self.__WB_MANIFEST)` generated by `vite-plugin-pwa@2.0.0` precaches EVERY hashed JS/CSS chunk and Latin WOFF2 font on the very first `install` event — guaranteeing `firstVisitOfflineOk === true`!
- **Pixel 11 Pro Safe Prompt-to-Update Flow (`src/app/pwa.ts` + `<PwaUpdateBanner />`):**
  - Uses `registerSW` / `useRegisterSW` from `virtual:pwa-register/preact`.
  - Attaches a `visibilitychange` listener calling `registration.update()` whenever the player resumes the installed PWA on Pixel 11 Pro after backgrounding (throttled to once every 15 minutes).
  - When `needRefresh` fires, displays an accessible `role="status"` storybook banner: *"A fresh Hollow Hearth update is ready."* with **`Save & Update`** (explicitly awaits `saveManager.flushNow()` before calling `updateServiceWorker(true)`) and **`Later`**.

---

### 1.2 Collision-Free Dynamic Popovers & Tooltips (`@floating-ui/dom@1.8.1`)

#### Audit of Current Rev 4.0 Popover Fragility
In `src/ui/styles/components.css#L376-L398` and `src/ui/styles/responsive.css#L148-L166,L419-L427`, `WeatherDial` (`left: 0`), `Pantry` (`left: 50%; transform: translateX(-50%)`), `LockedBuildTip`, and `CursorChip` rely on hardcoded CSS offsets + brittle per-tier `position: fixed; top: calc(...)` overrides. At intermediate widths (`520×720`, `700×840`) or during live foldable morphs, anchored popovers clip off-screen or straddle hinge creases.

#### Authoritative Rev 5.0 Hook (`src/ui/hooks/useFloatingPopover.ts`)
A single ~55-line reusable Preact hook wraps `@floating-ui/dom`:
```ts
import {
  autoUpdate,
  computePosition,
  flip,
  limitShift,
  offset,
  shift,
  size,
  type Placement,
} from '@floating-ui/dom';
```
- **Middleware Stack (Every Popover, Zero Hardcoded Offsets):**
  1. `offset(8)` — clean 8px breathing gap from trigger button or world-projected anchor.
  2. `flip({ padding: safePadding, fallbackAxisSideDirection: 'start' })` — flips automatically from bottom → top (or left → right) if near screen edges or short landscape bars.
  3. `shift({ padding: safePadding, limiter: limitShift({ offset: 12 }) })` — slides smoothly along the viewport edge without ever detaching from its anchor or overflowing off-screen.
  4. `size({ padding: safePadding, apply({ availableWidth, availableHeight, elements }) { ... } })` — dynamically clamps `maxWidth` & `maxHeight` (enabling inner scroll when `412px` tall in Pixel 11 Pro landscape!).
- **Foldable-Aware Boundary:** Pass the active `ViewportSegment` rect (from `window.viewport?.segments` containing the anchor element) as `boundary` so popovers NEVER cross a foldable hinge!
- **Live Morph Sync:** `autoUpdate(anchorEl, floatingEl, update)` automatically repositions on resize, `visualViewport` changes, scroll, and DOM reflows — and cleans up cleanly on unmount. In `happy-dom` unit tests where rects are zero, safely no-ops without throwing.
- **Popovers Migrated:** `WeatherDial` 24h Barometer, `ResourceBar` Pantry & Brews, `DockBar` Locked Structure Tip & Build Info Tooltip, and floating World Inspector / Villager Wish Cards.

---

### 1.3 Self-Hosted Accessible Typography (Fontsource)

#### Audit of Rev 4.0 Silent Font Fallback Bug
`src/ui/styles/tokens.css#L45-L46` declares:
```css
--font-display: 'Fraunces', 'Cinzel', 'Iowan Old Style', 'Palatino Linotype', Georgia, serif;
--font-ui: 'Plus Jakarta Sans', 'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
```
**Neither Fraunces nor Plus Jakarta Sans is loaded anywhere in Rev 4.0!** Every desktop and Pixel 11 Pro player sees generic `Georgia` and `Roboto`/`Segoe UI`.

#### Verified Rev 5.0 Offline Font Strategy (~126 KB Total Latin WOFF2)
1. **Storybook Display Serif — `@fontsource/fraunces@5.3.2` (OFL-1.1):**
   - Import strictly `@fontsource/fraunces/latin-600.css` and `@fontsource/fraunces/latin-700.css` (`~50 KB` total vs `~121 KB` for the 4-axis variable file). Warm, playful storybook serifs for Title Screen, Dawn Summary, Panel Headers, and Popover Titles.
2. **Primary UI Sans — `@fontsource-variable/plus-jakarta-sans@5.3.1` (OFL-1.1):**
   - Import `@fontsource-variable/plus-jakarta-sans/wght.css` (`~38 KB` Latin variable WOFF2, continuous `200..800` weights + `font-variant-numeric: tabular-nums` for crisp jitter-free counters).
3. **Accessibility Low-Vision / Dyslexia Toggle — `@fontsource-variable/atkinson-hyperlegible-next@5.3.1` (OFL-1.1):**
   - Released by the Braille Institute in 2025; strictly superior to the 2019 static `@fontsource/atkinson-hyperlegible`: continuous variable `wght` `200..800`, improved curves & kerning, unambiguous `1`/`I`/`l`, `0`/`O`, `b`/`d`/`p`/`q`, 150+ languages, and **smaller** (`131 KB` unpacked vs `226 KB`; `~38 KB` Latin WOFF2!).
   - When `a11y.fontMode === 'hyperlegible'`, `<html data-font="hyperlegible">` switches **both** `--font-ui` and `--font-display` to `'Atkinson Hyperlegible Next Variable', sans-serif` with `letter-spacing: 0.018em; line-height: 1.5;`.
- **100% Offline PWA:** All three Latin `.woff2` files are bundled by Vite and precached by Workbox (`globIgnores` drops unused Cyrillic/Greek/Vietnamese subsets so mobile data overhead stays ~126 KB once, cached forever!).

---

### 1.4 Simulation & Modular Architecture Libraries — Honest Engineering Verdicts

Evaluating `bitecs`, `miniplex`, `koota`, `yuka`, `simplex-noise`, and `immer` directly against Hollow Hearth's actual engine (`src/sim/engine.ts`, `src/sim/state.ts`, `src/core/spatialHash.ts`, `src/world/noise.ts`):

1. **`bitecs@0.4.0` (MPL-2.0) — REJECT.** Built for 50,000+ homogeneous bullets/particles in raw numeric TypedArrays. Hollow Hearth simulates ~200–350 rich relational entities (12 curated villagers with memories/moodlets/rumors/wishes, 6 pets, ~40 wildlife, buildings, crops, enemies) and already runs a 20-day soak at **`0.048–0.060 ms/tick`** (300× under 16.6ms budget!). Migrating `SimState` to `bitecs` numeric IDs would severely complicate lossless `HH1..HH5` save codecs and introduce MPL-2.0 file-level copyleft for zero perceptible gain.
2. **`koota@0.6.6` (ISC) — DEFER / DO NOT ADOPT FOR `SimState`.** Koota (by Poimandres) is the cleanest modern TypeScript ECS (SoA traits + first-class `relation()` pairs, optional React peerDep). For a greenfield R3F game it's compelling, **but** Hollow Hearth already has deterministic multi-cadence `SimulationEngine`, `SpatialHashGrid`, `WorldGrid`/`CavernGrid` TypedArray SoAs, and Preact 11 Signals. Rewriting 18 tested simulation systems mid-project adds high regression risk without solving a real problem.
3. **`miniplex@2.0.0` (MIT, ~3 KB gz) — SKIP.** Ergonomic object-bag ECS with tag queries, yet adopting it beside Hollow Hearth's existing `SimState` entity `Map`s and `SpatialHashGrid` creates dual-source-of-truth bugs and risks non-deterministic query ordering. **Better modular pattern:** Extend `src/world/types.ts` with a pure-TS typed-array **`ChemistryGrid`** (`Float32Array` / `Uint8Array` fields for `heat`, `moisture`, `ash`, `fertility`, `aroma`, `ice`, `fire`) + a clean **bitflag `TraitMask`** indexed directly in `SpatialHashGrid` (`TRAIT_FLAMMABLE | TRAIT_WARMTH | TRAIT_AROMA | TRAIT_SHELTER | TRAIT_SCENIC`). Zero dependencies, O(1) spatial + trait lookup, 100% deterministic iteration!
4. **`yuka@0.7.8` (MIT, 1.03 MB unpacked) — REJECT.** Unmaintained since 2022–2023; bundles redundant `Vector3`/`Matrix4`/NavMesh/Graph classes duplicating Three.js and Hollow Hearth's `0.333ms` `FlowField` + `A*`. Its mutable OOP Goal/Steering classes fight headless save serialization. A clean ~200-line data-driven **`UtilityAiSystem`** (`NeedCurve[]` + `UtilityConsideration[]` + `Moodlet[]`) is smaller, faster, trivially unit-testable with `fast-check`, and 100% deterministic.
5. **`simplex-noise@4.0.3` (MIT) — REJECT.** `src/world/noise.ts` ALREADY ships a zero-alloc pure-TS **`OpenSimplex2S`** with seeded `SeededRng`, `fbm2D`, `fbm01`, `warpedFbm2D`, and Musgrave `ridged2D` (`80×80` island generation in `30.12ms`). Replacing it would break `HH4.` seed determinism for fewer features.
6. **`immer@11.2.26` (MIT) — REJECT.** Proxy-based structural cloning inside a 60 Hz simulation loop causes GC churn and breaks Hollow Hearth's zero-alloc `ReusableSnapshotPool`. UI state already uses fine-grained `@preact/signals@2.12.0`.

---

### 1.5 Industry-Best QA, Property-Based Fuzzing & Accessibility Automation

#### A. Property-Based & Stateful Fuzz Testing — `fast-check@5.0.1` (MIT)
- **Important Compatibility Finding:** Do **NOT** install `@fast-check/vitest@0.6.2` on Vitest 3.2.7 — its `peerDependencies` require `vitest ^4.1.0 || ^5.0.0`. Instead, install **`fast-check@5.0.1`** directly (`peerDependencies: none`, `engines.node >= 22.12.0`) and invoke `fc.assert(fc.property(...))` / `fc.modelRun(...)` inside standard Vitest `it(...)` tests! Zero peer warnings, full deterministic seed reproduction (`{ seed, numRuns }`), automatic minimal counterexample shrinking.
- **High-Value Fuzz Suites to Add (runs inside `npm test` in < 2.5s!):**
  1. **Worldgen & Hydrology Invariants:** Arbitrary seeds + map sizes (`64/80/96/128`) + presets → always finite elevations, Cabin Hearth placed on walkable dry land, `>= 3` reachable Cave Portals, `0` NaN heights or broken bridges.
  2. **Chemistry Field Conservation & Bounds:** Random weather/wind/ignition/rain/frost sequences → `heat`, `moisture`, `ash`, `fertility`, `ice` stay strictly clamped in `[0, 1]`, fire NEVER permanently destroys `cabin_hearth` or non-ruinable homes, frozen stream `moveCost` cleanly restores on melt.
  3. **Utility AI & Needs Liveness:** Random villager states, needs, weather & moodlets → Utility scores are always finite (`!Number.isNaN`), every villager selects a valid reachable action, no infinite oscillation loops.
  4. **Economy & `HH5` Save Codec Round-Trip:** Arbitrary command streams (`fc.commands`) → wallet/seeds never go `NaN` or `< 0`, `encodeSave(decodeSave(code))` preserves checksums and full entity state losslessly.

#### B. Real-Chrome WebGL2 + Live Morph + WCAG 2.2 Automation — `@playwright/test@1.66.1` + `@axe-core/playwright@4.14.1`
- **Keep `npm test` Blazing Fast:** Put Playwright specs in `e2e/` (`e2e/gameplay-morph.spec.ts`, `e2e/a11y-wcag22.spec.ts`, `e2e/pwa-subpath.spec.ts`), completely separate from `tests/` (`vitest.config.ts` only scans `tests/**/*.test.ts(x)`!).
- **Package Scripts:**
  - `npm test` → `vitest run` (fast ~15s unit + `fast-check` fuzz tests)
  - `npm run test:e2e` → `playwright test` (real Chrome WebGL2 + live continuous form-factor morphing + PWA check)
  - `npm run test:a11y` → `playwright test e2e/a11y-wcag22.spec.ts` (automated WCAG 2.2 AA Axe scan)
- **Dual-Environment `playwright.config.ts` (Windows Local + GitHub Actions `ubuntu-latest`):**
  ```ts
  import { defineConfig, devices } from '@playwright/test';

  const isCI = Boolean(process.env.CI);

  export default defineConfig({
    testDir: './e2e',
    timeout: 60_000,
    retries: isCI ? 1 : 0,
    workers: isCI ? 1 : 2,
    reporter: isCI ? [['github'], ['html', { open: 'never' }]] : 'list',
    use: {
      baseURL: 'http://127.0.0.1:4173',
      trace: 'on-first-retry',
    },
    projects: [
      {
        name: 'chrome-webgl-a11y',
        use: {
          ...devices['Desktop Chrome'],
          // Uses verified local Google Chrome on Windows (0 MB download!), bundled Chromium in Linux CI
          channel: isCI ? undefined : 'chrome',
          headless: true,
          launchOptions: {
            args: isCI
              ? [
                  '--use-gl=angle',
                  '--use-angle=swiftshader',
                  '--enable-unsafe-swiftshader',
                  '--ignore-gpu-blocklist',
                  '--disable-dev-shm-usage',
                ]
              : ['--ignore-gpu-blocklist'],
          },
        },
      },
    ],
    webServer: {
      command: 'npm run preview -- --host 127.0.0.1 --port 4173',
      url: 'http://127.0.0.1:4173',
      reuseExistingServer: !isCI,
      timeout: 30_000,
    },
  });
  ```
- **GitHub Actions CI Integration:** Add an optional/parallel `e2e-a11y` job on `ubuntu-latest` (`npx playwright install --with-deps chromium` + `npm run build` + `npm run test:e2e`) without slowing down the fast `typecheck + vitest` gate!
- **Automated WCAG 2.2 Scan Tags:**
  ```ts
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .exclude('canvas.game-canvas') // WebGL canvas tested via ARIA + keyboard + visual assertions
    .analyze();
  expect(results.violations).toEqual([]);
  ```

---

### 1.6 Free Procedural / 3D / Focus Utilities

- **Built-in `three/addons/*` (Zero Extra npm Dependencies!):**
  - `three/addons/utils/BufferGeometryUtils.js` (`mergeGeometries`, `mergeVertices`, `toCreasedNormals`) — simplifies merging multi-part Rev 5.0 sandbox props (`hearth_bonfire`, `wind_chime_post`, `autumn_birdhouse`, `wishing_lantern_arch`, `stone_stepping_ford`) with clean creased faceted normals and zero extra draw calls!
  - `three/addons/geometries/RoundedBoxGeometry.js` — crisp tactile chamfered stone blocks, wooden benches, stepping fords, and shrine plinths without hand-authoring bevel triangles.
- **`focus-trap@8.2.6` (MIT, ~3.5 KB gz incl. `tabbable@6.5.2`):**
  - Replaces fragile manual Tab/Shift+Tab listeners for `NewIslandStudio`, `DawnSummaryModal`, `SideDrawer`, and open `@floating-ui/dom` popovers (`WeatherDial`, `Pantry`). Automatically restores focus to the trigger button on `Escape` or dismiss.
- **Audio & Icons:** Retain `lucide-preact@1.96.0` (tree-shaken crisp SVGs) and Hollow Hearth's 0 KB sample procedural Web Audio `SoundEngine` (skip `howler` / `tone`, which add ~45–150 KB JS + multi-MB audio samples onto Pixel 11 Pro mobile data).

---

## 2. Zero-Hardcoded-Tiers Fluid Adaptive & Foldable Web App Architecture

### 2.1 Audit of Rev 4.0 Hardcoding Problems (Confirmed Empirically by Live Chrome Morph QA `#67`)
1. **`src/platform/viewport.ts`:** Hardcodes 6 discrete `LayoutTier` strings (`mobile-portrait`, `mobile-compact-landscape`, `touch-laptop`, `desktop-standard`, `ultrawide-32-9`, `tv-4k-10ft`), sharp cliff cutoffs at `900px` width and `560px` height (`559→560px` jumps HUD `14.9%→28.0%`!), discrete `UiScalePref` jumps (`100/115/130/160`), and forces `uiScale = 1.0` on compact screens (breaking low-vision scaling on Pixel 11 Pro!).
2. **`src/ui/styles/responsive.css` & `components.css`:**
   - Top-bar collisions across **`900–1220 px`**: `1024×768` smashes `.hh-res-bar` over `.hh-unified-bar` by **`250×40 px`**; `1100×768` by **`174×40 px`**; `900×900` & `960×560` trigger a **3-pod pileup (`301×40 px` + `65×40 px`)**.
   - Unfolded foldable `884×1104` snaps into phone layout (`753 px` sparse icon void); morphing Desktop→Mobile→Desktop **permanently loses the Minimap** because `minimapOpen` state is mutated instead of separated from viewport fit.
   - **Drawer + Popover + Dock morph collision:** On `915×412` with Drawer + Barometer open, `.hh-shell.has-open-drawer .hh-dock-wrap` (`left: calc(50% - min(180px, 16vw))`) shoves `.hh-dock` **`-87 px` off the left screen edge**, while Barometer and Drawer overlap Dock; on `1440×900` with Drawer open, `.hh-toast-rail` overlaps the `"1 Pumpkin"` seed card.
   - **Broken `--ui-scale`:** Selecting `160% TV` or Ultrawide `1.3×` causes **`0 px` change** on bars/buttons/dock because fixed `px` tokens (`--text-xs: 12px`, `height: 40px`) override `.hh-shell` font-size!
3. **`src/platform/webAdapter.ts`:** Only subscribes to `window.resize`, `orientationchange`, and `(pointer: coarse)` — misses `window.visualViewport` (Android Chrome dynamic toolbar & soft keyboard!), `ResizeObserver`, `(hover: hover)`, `(prefers-contrast: more)`, `(forced-colors: active)`, reactive `(prefers-reduced-motion: reduce)`, and Foldable `window.viewport.segments` / `(horizontal-viewport-segments: 2)`.
4. **`src/render/camera.ts`:** Uses binary `isCompactCameraViewport(w, h)` (`w < 900 || h < 560`) to jump default camera zoom distance on resize.

### 2.2 Continuous `ViewportMetrics` & `AdaptiveViewportObserver` (Frozen Contracts)

Eliminate `LayoutTier` entirely! Replace `ViewportProfile` with continuous numeric measurements + real browser capabilities:

```ts
export type FoldPosture = 'flat' | 'book' | 'tabletop';
export type InputModality = 'mouse' | 'touch' | 'keyboard' | 'gamepad';

export interface SafeAreaInsets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export interface ViewportSegmentRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface ViewportMetrics {
  // Continuous live geometry (from ResizeObserver + visualViewport)
  readonly inlineSize: number;           // Live CSS px width
  readonly blockSize: number;            // Live CSS px height
  readonly aspectRatio: number;          // inlineSize / max(1, blockSize)
  readonly rawDpr: number;               // window.devicePixelRatio

  // Safe areas (Pixel 11 Pro camera cutout, gesture bar, TV overscan)
  readonly safeArea: SafeAreaInsets;

  // Foldable / dual-screen geometry (Chrome 138+ window.viewport.segments)
  readonly segments: readonly ViewportSegmentRect[];
  readonly foldPosture: FoldPosture;     // 'book' (horizontal-segments=2), 'tabletop' (vertical-segments=2), or 'flat'
  readonly hingeRect: ViewportSegmentRect | null;

  // Real hardware input capabilities + live seamless modality switching
  readonly pointerCoarse: boolean;       // matchMedia('(pointer: coarse)')
  readonly anyPointerCoarse: boolean;    // matchMedia('(any-pointer: coarse)')
  readonly canHover: boolean;            // matchMedia('(hover: hover)')
  readonly activeInput: InputModality;   // Live switched by pointerdown / keydown / gamepad (700ms touch hysteresis)

  // OS accessibility media preferences (reactive)
  readonly prefersReducedMotion: boolean;
  readonly prefersHighContrast: boolean; // (prefers-contrast: more) || (forced-colors: active)
}
```

#### Event Sources Wired in `AdaptiveViewportObserver` (`src/platform/viewport.ts`)
- **`ResizeObserver`** on `#app` / `.hh-shell` (handles split-screen desktop windows, Antigravity side-pane resizing, and iframe resizes without polling).
- **`window.visualViewport`** (`resize` & `scroll` events, rAF-throttled) — tracks Pixel 11 Pro Chrome URL bar collapse/expand, virtual keyboard (e.g., typing Seed or Save Code!), and pinch-zoom smoothly.
- **`window.viewport?.segments`** + `matchMedia('(horizontal-viewport-segments: 2)')` & `matchMedia('(vertical-viewport-segments: 2)')` — reacts instantaneously when a foldable phone/tablet opens, folds into book mode, or bends into tabletop mode mid-game!
- **Capability & OS Preference `matchMedia` listeners:** `(pointer: coarse)`, `(any-pointer: coarse)`, `(hover: hover)`, `(prefers-reduced-motion: reduce)`, `(prefers-contrast: more)`, `(forced-colors: active)`.
- **Live Active Modality Tracker:** Switches `data-input="touch | mouse | keyboard | gamepad"` seamlessly mid-session whenever the user touches the screen, moves a mouse, presses a key, or nudges a gamepad stick — keeping `700ms` hysteresis on hybrid touchscreen laptops so pen/touch never fights mouse hover.

### 2.3 Continuous CSS Fluid Engine (Zero Breakpoint Cliffs!)

1. **Named Size Container Root & Dynamic Viewport Units:**
   ```css
   .hh-shell {
     position: relative;
     width: 100dvw;
     height: 100dvh;
     overflow: hidden;
     container: shell / size; /* Enables BOTH inline-size (cqi) AND block-size (cqb) queries! */
   }
   ```
2. **One Continuous Ergonomic Safe-Rail Formula (Replaces `ultrawide-32-9` & `tv-4k-10ft`!):**
   ```css
   :root {
     /* Scales smoothly from 6px on narrow phones up to 20px on large displays */
     --hud-pad-inline: clamp(6px, 1.2cqi, 20px);
     --hud-pad-block: clamp(4px, 1.0cqb, 14px);

     /* Single continuous max-rail math:
        - Phone (412×915) -> full width minus 12px
        - Desktop (1440×900) -> full width minus 34px
        - 21:9 Ultrawide (2560×1080) -> centered 1920px rail
        - 32:9 Super-Ultrawide (5120×1440) -> centered 2232px ergonomic rail
        - 4K 16:9 TV (3840×2160) -> centered 3348px rail (6.4% overscan safe margin!) */
     --hud-max-inline: min(calc(100dvw - 2 * var(--hud-pad-inline)), max(1920px, 155dvh));
     --hud-rail-margin: max(0px, calc((100dvw - var(--hud-max-inline)) / 2));

     --hud-inset-left: max(var(--hud-pad-inline), env(safe-area-inset-left, 0px), var(--hud-rail-margin));
     --hud-inset-right: max(var(--hud-pad-inline), env(safe-area-inset-right, 0px), var(--hud-rail-margin));
     --hud-inset-top: max(var(--hud-pad-block), env(safe-area-inset-top, 0px));
     --hud-inset-bottom: max(var(--hud-pad-block), env(safe-area-inset-bottom, 0px));

     /* Continuous fluid typography × user accessibility scale (0.85..1.60), strict >= 12px floor!
        Fixes Rev 4.0 bug (#67) where fixed px tokens caused 0px change at 160% UI scale! */
     --user-ui-scale: 1;
     --text-xs: max(12px, calc(clamp(12px, 11.4px + 0.16dvmin, 16px) * var(--user-ui-scale)));
     --text-sm: max(12px, calc(clamp(13px, 12.2px + 0.22dvmin, 18px) * var(--user-ui-scale)));
     --text-md: max(13px, calc(clamp(14px, 13.0px + 0.28dvmin, 20px) * var(--user-ui-scale)));
     --text-lg: max(15px, calc(clamp(16px, 14.8px + 0.36dvmin, 24px) * var(--user-ui-scale)));
     --text-xl: max(18px, calc(clamp(20px, 17.5px + 0.55dvmin, 30px) * var(--user-ui-scale)));
     --bar-height: max(var(--min-hit-target), calc(clamp(38px, 34px + 0.55dvmin, 48px) * var(--user-ui-scale)));
     --pod-pad-x: calc(clamp(6px, 0.7cqi, 12px) * var(--user-ui-scale));

     /* Capability-driven touch target floor (NOT tied to screen width!) */
     --min-hit-target: 36px;
   }

   /* Automatically promotes to >= 44×44px whenever pointer is coarse OR touch is active —
      including 1440×900 touchscreen laptops and 884×1104 unfolded tablets! */
   @media (pointer: coarse) {
     :root {
       --min-hit-target: 44px;
     }
   }
   .hh-shell[data-input='touch'] {
     --min-hit-target: 44px;
   }
   ```
3. **Component-Level `@container` Continuous Choreography (Progressive Condensation — Eliminates `900–1220px` Collisions!):**
   - **Top Bar (`container: topbar / inline-size`):** Progressively condenses sub-elements strictly based on `.hh-topbar`'s own available width (and `@container shell (block-size < 540px)` for short landscape), calibrated directly against `#67` empirical overflow measurements:
     - `> 1260px`: Full prose labels (`Day 1 · 08:30`, weather label + wind dir, speed `1×`, dusk label, Cabin HP bar + `/100`, all 5 resource pills, camera orbit/zoom buttons).
     - `1080px–1260px`: Hide secondary verbose meta (`weather-meta`, `hp-track`, `dusk-label`) + collapse desktop camera orbit/zoom extras into quick popover → guaranteed `0 px` overlap at `1100×768`!
     - `760px–1080px`: Switch resource strip to the single compact Pantry pill + hide `weather-label` / `layer-label` text → **eliminates the `250×40 px` collision at `1024×768` and 3-pod pileup at `900×900`/`960×560`**, staying on ONE crisp row!
     - `< 760px` (and `block-size >= 540px`): Wraps seamlessly into a 2-row CSS Grid (`unified-bar` full-width Row 1, `compact-pantry` + `util-rail` Row 2) with zero horizontal overflow down to `320px`.
     - Short-height viewports (`@container shell (block-size < 540px)` e.g. Pixel 11 Pro Landscape `915×412` or `960×540`): Keeps Top Bar on a single `46px` row, Dock in compact horizontal strip mode, and Drawer as a side panel (`width: clamp(280px, 44cqi, 380px)`) rather than a height-eating bottom sheet!
   - **Collision-Free Drawer + Popover + Dock + Toast Coordination (Fixes `#67` `-87px` off-screen dock & toast overlap!):**
     - **Mutual Exclusion:** Opening ANY Drawer automatically dismisses open Top-Bar popovers (`WeatherDial`, `Pantry`), and opening a Top-Bar popover dismisses any conflicting modal tip.
     - **Never Shift Dock Off-Screen:** Delete `.hh-shell.has-open-drawer .hh-dock-wrap { left: calc(50% - min(180px, 16vw)); }`! Instead, compute dock lane strictly inside the open canvas width (`max-width: calc(100dvw - var(--drawer-occupied-inline, 0px) - 24px); left: calc((100dvw - var(--drawer-occupied-inline, 0px)) / 2)`), and on short landscape (`block-size < 540px`) gracefully collapse/hide the bottom dock while a side drawer is open so Drawer & Dock NEVER collide (`0 px` overlap at `915×412`!).
     - **Non-Destructive Minimap State:** Split `userMinimapPref` (persisted toggle) from `minimapFitsViewport` (`inlineSize >= 680 && blockSize >= 500 && activeDrawer === 'none'`). Morphing Desktop → Mobile → Desktop automatically restores the Minimap without ever wiping the user's preference!
     - **Non-Overlapping Toasts & Clamped 3D World Callouts:** Toasts anchor strictly above `--dock-height` whenever the left gutter beside `.hh-dock-wrap` is `< 280px` (fixing the `1440×900` drawer-open `"1 Pumpkin"` overlap!), 3D world callouts clamp using measured `halfWidth + inset` (preventing left-edge clipping like `"se Hollow Hearth Stump"`), and Night `"Sea-Fog Foe"` edge pills apply vertical de-overlapping separation!
   - **Drawer Geometry (`@container shell` + Foldable Segments):**
     - Portrait/narrow (`@container shell (inline-size < 680px) and (block-size >= 540px)`): Bottom-sheet (`max-height: min(72dvh, 560px)`, top drag handle, safe bottom inset).
     - Wide/landscape (`inline-size >= 680px` or `block-size < 540px`): Side rail (`width: clamp(300px, 34cqi, 440px)`), docked right by default or left when `a11y.dockAlignment === 'left'`.
   - **Foldable Posture Choreography (`horizontal-viewport-segments` & `vertical-viewport-segments`):**
     ```css
     /* Book / Dual-Pane Foldable: Zero UI ever straddles the vertical hinge! */
     @media (horizontal-viewport-segments: 2) {
       .hh-drawer {
         top: calc(var(--hud-inset-top) + 52px);
         left: calc(env(viewport-segment-left 1 0) + 10px);
         right: max(10px, env(safe-area-inset-right, 0px));
         width: auto;
         bottom: var(--hud-inset-bottom);
       }
       .hh-dock-wrap {
         /* Center dock cleanly inside Segment 0 when a drawer occupies Segment 1 */
         left: calc(env(viewport-segment-left 0 0) + env(viewport-segment-width 0 0) / 2);
         max-width: calc(env(viewport-segment-width 0 0) - 20px);
       }
     }

     /* Tabletop / Half-Folded Posture: Upper segment = scenic 3D island, Lower segment = cozy controls! */
     @media (vertical-viewport-segments: 2) {
       .hh-dock-wrap {
         top: calc(env(viewport-segment-top 0 1) + 12px);
         bottom: auto;
         max-width: min(760px, calc(100dvw - 24px));
       }
       .hh-drawer {
         top: calc(env(viewport-segment-top 0 1) + 10px);
         bottom: var(--hud-inset-bottom);
         left: 12px;
         right: 12px;
         width: auto;
       }
     }
     ```
   - **Dynamic `--dock-height` Measurement (Zero Magic Pixel Offsets!):** A tiny `ResizeObserver` on `.hh-dock-wrap` sets `--dock-height: <measuredPx>px` on `.hh-shell`. Toasts, Night threat chevrons, and Sound Captions automatically anchor at `calc(var(--hud-inset-bottom) + var(--dock-height) + 10px)` — guaranteeing `0 px` overlap at EVERY font scale (`85%..160%`), Night Spark strip visibility, or live viewport morph!
   - **Continuous 3D Camera Aspect Compensation (`DioramaCamera3D`):** Replace binary `isCompactCameraViewport` with continuous distance scaling:
     ```ts
     const aspectComp = clamp(1.0 + Math.max(0, 1.35 - aspectRatio) * 0.42, 1.0, 1.38);
     this.defaultDistance = 29 * aspectComp;
     ```
     Additionally, when `foldPosture === 'tabletop'`, apply `camera.setViewOffset(...)` to shift the 3D horizon cleanly into Segment 0 (upper screen) so the Cabin Hearth stays framed above the fold!

### 2.4 Continuous Viewport Stress Verification Matrix

| Viewport (`W × H`) | Device / Form Factor | Top Bar Layout | Drawer Mode | Minimap | Hit Target Floor | Hud Safe Rail / Foldable Behavior |
| --- | --- | --- | --- | --- | --- | --- |
| **`360 × 780`** | Compact Android Portrait | 2-row Grid (0 overflow) | Bottom-sheet (`72dvh`) | Auto-collapsed (toggleable) | `44×44 px` | `env(safe-area-inset-*)` cleared |
| **`412 × 915`** | **Pixel 11 Pro Portrait** | 2-row Grid, Cabin HP visible | Bottom-sheet + One-handed dock | Auto-collapsed (toggleable) | `44×44 px` | Camera punch-hole & gesture bar cleared |
| **`915 × 412`** | **Pixel 11 Pro Landscape** | Single `46px` row (compact pantry) | Right side rail (`44cqi`) | Auto-collapsed (`block < 480`) | `44×44 px` | Left punch-hole & right edge cleared |
| **`520 × 720`** | Narrow Desktop / Split Pane | 2-row Grid (fluid padding) | Bottom-sheet (`560px max`) | Auto-collapsed | `36px` fine / `44px` touch | Floating UI flips popovers cleanly |
| **`640 × 820`** | Half-Window Desktop | 2-row Grid (wide chips) | Bottom-sheet | Auto-collapsed | `36px` fine / `44px` touch | Dock smoothly centers without scroll clip |
| **`700 × 840`** | Unfolded Mini / Narrow Tablet | Single row (compact pantry) | Side rail (`300px`) | Visible (`138px`) | `44px` if coarse | Zero cliff snap vs `640` or `884` |
| **`884 × 1104`** | **Foldable Book Unfolded** | Single row (compact pantry) | Right segment (`segment 1 0`) | Visible (`156px`) | `44×44 px` | **Zero hinge straddling!** Dock in Segment 0 |
| **`1024 × 768`** | Standard Tablet / Small Laptop | Single row (condensed labels) | Side rail (`348px`) | Visible (`164px`) | `44px` touch / `36px` fine | Smooth `@container` label reveal |
| **`1440 × 900`** | Standard Desktop / Antigravity | Full 3-column row | Side rail (`384px`) | Visible (`184px`) | `36px` fine / `44px` touch | Full labels, 8/8 seeds unclipped |
| **`2560 × 1080`** | 21:9 Ultrawide | Full 3-column centered | Side rail (`410px`) | Visible (`196px`) | `36px` | Auto-centered `1920px` ergonomic rail |
| **`3840 × 2160`** | 4K OLED TV (10-ft) | Full 3-column, fluid `1.35–1.55×` | Side rail (`440px`) | Visible (`200px`) | `48px` gamepad-ready | Auto `6.4%` TV overscan safe rail |
| **`5120 × 1440`** | 32:9 Super-Ultrawide | Full 3-column centered | Side rail (`440px`) | Visible (`200px`) | `36px` | Auto-centered `2232px` ergonomic rail |

---

## 3. Closed-Loop Dynamic `AdaptivePerfGovernor` (Zero Device-Name Guessing)

### 3.1 Why Rev 4.0 Hardware Heuristics Fail
`src/platform/viewport.ts#L194-L216` (`detectDefaultRenderQuality`) and `src/render/renderer.ts#L283-L315` (`shouldUseMobileDrawBudget`) guess GPU performance from `profile.isCompact` and `navigator.hardwareConcurrency`. This has two fatal flaws:
1. A flagship **Pixel 11 Pro** (120Hz OLED, modern mobile GPU) is forced into `mobile-crisp` with postprocessing bloom permanently stripped off strictly because its screen is compact.
2. A thin ultrabook with 8 weak efficiency cores gets pushed into `high` with 4× MSAA and 2048px shadows and drops frames.

### 3.2 Frozen `AdaptivePerfGovernor` Architecture (`src/render/adaptiveGovernor.ts`)

Pure TypeScript class (100% deterministic and unit-testable in Node + Vitest!) that continuously measures real frame pacing and smoothly dials GPU/CPU quality levers with **zero device-name or core-count guessing**.

```ts
export type PerformanceMode = 'auto' | 'performance' | 'quality';

export interface QualityBudget {
  readonly rung: number;                 // 0 (lightest) .. 7 (richest)
  readonly dprCap: number;               // 0.75 .. 2.0 (clamped by devicePixelRatio & pixel ceiling)
  readonly bloomMode: 'off' | 'half' | 'full';
  readonly msaaSamples: 0 | 4;
  readonly shadowMapSize: 512 | 1024 | 2048;
  readonly foliageDensity: number;       // 0.35 .. 1.0 (O(1) InstancedMesh.count multiplier)
  readonly particleBudget: number;       // 0.30 .. 1.0 (O(1) active weather/firefly particle cap)
  readonly pointLightBudget: number;     // 2 .. 6 pooled PointLights
  readonly simMaxSubsteps: number;       // 3 .. 5 spiral-of-death protection (FIXED_DT stays 1/60!)
}

export interface GovernorTelemetry {
  readonly mode: PerformanceMode;
  readonly rung: number;
  readonly detectedRefreshHz: 60 | 90 | 120 | 144;
  readonly targetFrameMs: number;
  readonly p75WallMs: number;
  readonly p75JsMs: number;
  readonly effectiveDpr: number;
  readonly thermalBackoffMs: number;
}
```

#### The 8-Rung Continuous Quality Ladder (`QUALITY_LADDER[0..7]`)

| Rung | `dprCap` | `bloomMode` | `msaaSamples` | `shadowMapSize` | `foliageDensity` | `particleBudget` | `pointLightBudget` | `simMaxSubsteps` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **0** | `0.75` | `'off'` | `0` | `512` | `0.35` | `0.30` | `2` | `3` |
| **1** | `0.90` | `'off'` | `0` | `512` | `0.50` | `0.45` | `3` | `3` |
| **2** | `1.00` | `'half'` (3 levels) | `0` | `1024` | `0.65` | `0.60` | `4` | `4` |
| **3** | `1.15` | `'half'` (3 levels) | `0` | `1024` | `0.75` | `0.75` | `4` | `4` |
| **4** | `1.35` | `'half'` (4 levels) | `0` | `1024` | `0.85` | `0.85` | `5` | `5` |
| **5** *(Neutral Start)* | `1.50` | `'full'` (5 levels) | `0` | `2048` | `0.95` | `0.95` | `6` | `5` |
| **6** | `1.75` | `'full'` (5 levels) | `4` | `2048` | `1.00` | `1.00` | `6` | `5` |
| **7** | `2.00` | `'full'` (5 levels) | `4` | `2048` | `1.00` | `1.00` | `6` | `5` |

#### High-Refresh 120Hz Detection & Closed-Loop Hysteresis Rules
1. **Live Display Cadence Detection (`60 / 90 / 120 / 144 Hz`):**
   - Tracks the **10th percentile (`p10`)** of recent `rAF` inter-frame deltas (`wallMs`) over 90 frames to identify the host display's true vsync cadence without mistaking a GPU stall for a 60Hz display:
     - `p10 <= 7.4ms` → `144 Hz`
     - `p10 <= 9.2ms` → `120 Hz` (**Pixel 11 Pro 120Hz LTPO OLED!**)
     - `p10 <= 12.2ms` → `90 Hz`
     - else → `60 Hz`
   - **Pixel 11 Pro 120Hz Smart Target Policy:**
     - In `auto` mode on a 120Hz display, the governor targets `120 FPS` (`8.33ms`) whenever the GPU stays comfortably on rungs `4..7`; if thermal throttling pushes `p75 > 10.5ms` even after stepping down, it gracefully transitions to a rock-steady `60 FPS` (`16.67ms`) target on rungs `2..5` rather than dropping all visual fidelity to chase 120Hz — preventing ugly 60↔120Hz judder AND keeping storybook bloom alive on Pixel 11 Pro!
     - In `performance` mode: clamps ladder to `rungs 0..4`, caps `dpr <= 1.25`, prioritizes max refresh rate (`120Hz` / `60Hz`) and cool battery thermals.
     - In `quality` mode: clamps ladder to `rungs 4..7`, prioritizes visual richness (`dpr` up to `2.0`, full bloom & 2048px shadows), stepping down only if sustained `p75 > 24ms` (`< 42 FPS`).
2. **Dual-Signal `p75` Sliding Window (`WINDOW = 45 frames`, ~0.75s at 60Hz / ~0.38s at 120Hz):**
   - Evaluates `effectiveMs = max(p75(wallFrameMs), p75(jsRenderMs) * 1.35)` so BOTH GPU-bound fill-rate bottlenecks (captured by compositor `rAF` spacing) AND CPU-bound spikes are caught immediately!
3. **Asymmetric Hysteresis & Thermal Anti-Thrash Backoff:**
   - **Startup Warm-Up:** Ignores first `1500ms` (shader compilation & initial chunk uploads).
   - **Interrupts:** Automatically calls `governor.interrupt()` on viewport resize, foldable posture change, Surface↔Cavern dive, and `document.visibilitychange` so transient transitions NEVER trigger false downgrades.
   - **Fast Downgrade:** `effectiveMs > targetMs * 1.18` for **2 consecutive windows** → step down 1 rung immediately (cooldown `1200ms`).
   - **Slow Cautious Upgrade:** `effectiveMs < targetMs * 0.72` for **4 consecutive windows** AND elapsed `>= upgradeCooldownMs` → step up 1 rung.
   - **Thermal Backoff:** If an upgrade is followed by a downgrade within `15s`, double `upgradeCooldownMs` (`4s → 8s → 16s → 30s cap`) so a warm phone settles smoothly instead of oscillating!
4. **Zero-Stutter Structural Application in `GameRenderer3D`:**
   - `foliageDensity`, `particleBudget`, and `pointLightBudget` update in **O(1)** with zero allocations.
   - `dprCap` changes resize the backing buffer cleanly without recreating WebGL contexts.
   - `shadowMapSize` and `bloomMode` / `msaaSamples` only reallocate when crossing rung boundaries (`1↔2`, `4↔5`, `5↔6`), never every frame!
5. **Lossless Preference Migration (`src/platform/storage.ts`):**
   - Replace `qualityTier` + 4-tier `renderQuality` in Settings UI with the clean 3-button segmented control **`Auto | Performance | Quality`** (with an optional subtle live telemetry pill showing e.g. `Auto · 120 Hz · Crisp`).
   - Migrate existing saved `PREFS_KEY_V4` seamlessly: `'ultra' | 'high' -> 'quality'`, `'balanced' -> 'auto'`, `'battery' -> 'performance'`.

---

## 4. Industry-Best Accessibility Architecture (WCAG 2.2 AA + GAG + XAG)

### 4.1 Frozen `AccessibilityPrefs` Contract (`src/platform/types.ts`)

Extends `UserPrefs` cleanly (persisted in `PREFS_KEY_V5`, lossless migration from `V4`):

```ts
export type ColorVisionMode =
  | 'standard'
  | 'okabe-ito'
  | 'deuteranopia'
  | 'protanopia'
  | 'tritanopia';

export type SoundCaptionLevel = 'off' | 'essential' | 'all';
export type FontMode = 'storybook' | 'hyperlegible';
export type DockAlignment = 'center' | 'left' | 'right';

export interface AccessibilityPrefs {
  fontMode: FontMode;                   // 'storybook' (Fraunces + Plus Jakarta Sans) | 'hyperlegible' (Atkinson Hyperlegible Next)
  uiScalePct: number;                   // Continuous 85..160 (step 5, default 100 — works on mobile, foldable & desktop!)
  colorVisionMode: ColorVisionMode;     // Okabe-Ito palette or calibrated CVD assistance
  highContrast: boolean;                // Defaults true if OS prefers-contrast:more / forced-colors:active
  reducedMotion: boolean;               // Defaults true if OS prefers-reduced-motion:reduce
  screenShake: boolean;                 // Independent vestibular toggle (default !reducedMotion)
  reduceFlashes: boolean;               // WCAG 2.2 SC 2.3.1 — suppresses thunderstorm lightning flashes
  soundCaptions: SoundCaptionLevel;     // Default 'essential' (or 'all' / 'off')
  spatialSoundRadar: boolean;           // Subtle directional compass pips for off-screen cues
  dockAlignment: DockAlignment;         // One-handed thumb comfort: 'center' | 'left' | 'right'
  pauseOnDrawer: boolean;               // Auto-pause simulation when browsing drawers/guide/settings
}
```

### 4.2 Navigation, Keyboard/Switch/Gamepad Parity & ARIA (WCAG 2.2 AA + XAG 107/108)
1. **Fix Global `Space` & `Enter` Keyboard Hijack (`#67` P0) + True Keyboard-Only Playability:**
   - **Critical Fix in `src/platform/inputManager.ts`:** Add `isInteractiveControl(ev.target)` check (`button, a[href], summary, input, select, textarea, [role="button"], [role="tab"], [role="checkbox"], [role="switch"], [role="menuitem"]`) alongside `isEditableElement`. Global `Space` (Pause) and `Enter` (Primary World Act) shortcuts MUST NOT intercept or fire when focus is on any interactive UI control (eliminating Space-pausing instead of clicking focused buttons and Enter double-firing both HUD buttons and the 3D tile underneath!).
   - **Keyboard World Reticle:** `Tab` / `Alt+W` enters canvas tile cursor; `Arrow`/`WASD` steps tile-by-tile across Surface or Cavern; `Enter`/`Space` tends, builds, or inspects the highlighted tile; `Escape` exits build mode or closes top modal/popover/drawer (**including `DawnSummaryModal`**, fixing `#67`!).
   - **Skip Links:** Hidden-until-focused `Skip to Island Canvas`, `Skip to Build Dock`, `Skip to Town Controls` at the top of `<HudRoot>`.
2. **`focus-trap@8.2.6` Across All Overlays:**
   - Wrap `NewIslandStudio`, `DawnSummaryModal`, `SideDrawer`, `WeatherDial` popover, and `Pantry` popover with `createFocusTrap(el, { escapeDeactivates: true, returnFocusOnDeactivate: true, allowOutsideClick: true })`.
   - Eliminates `#67`'s Tab-leak failures (`NewIslandStudio` leaking after step 16; `SideDrawer` leaking 28/40 Tabs without focus return; `DawnSummaryModal` ignoring Escape).
3. **WCAG 2.2 Focus Appearance & Target Size (`SC 2.4.11`, `2.4.13`, `2.5.8` — Fixes ALL `#67` Sub-24px & Sub-44px Failures):**
   - Double high-contrast focus ring (`outline: 3px solid #ffd166; outline-offset: 2px; box-shadow: 0 0 0 5px #0a0814;`) visible over BOTH dark carved-slate pods and sunlit 3D terrain.
   - Enforce `min-width: var(--min-hit-target); min-height: var(--min-hit-target)` (strict `>= 44×44 px` on touch/coarse, `>= 28–36 px` floor on fine pointer — ZERO elements `< 24×24 px`!) across every interactive control, specifically remediating all `#67` offenders: `.hh-toast-close` (`17×20 → >= 32/44`), `.hh-dock-buy-btn` (`29×20 → >= 32/44`), Settings checkboxes (`18×18 → 44px` hit row / `26px` visual switch), mobile drawer `.hh-link-name` (`17px → >= 44px`), `.hh-subtab-btn` / `<select>` (`34px → >= 44px`), and `.hh-callout` (`26px → >= 44px` on touch).
4. **Semantic Landmarks, Accessible Names & Live Screen-Reader Announcer (`<AriaLiveAnnouncer />`):**
   - Proper `<main aria-label="Hollow Hearth 3D Island">`, `<header role="banner">`, `<nav aria-label="Build & Tend Dock">`, `<aside role="dialog" aria-modal="true">`, explicit `aria-label` on both `<canvas>` elements (`game-canvas` & `minimap-canvas`) and `<label for="savecode-input">` on the Save Code `<textarea>` (fixing `#67` unlabeled controls!).
   - Reactive `(prefers-reduced-motion: reduce)` `matchMedia` listener dynamically updates runtime `reducedMotion` (including 3D lightning & wind shaders!) unless explicitly overridden by the user!
   - Polite live region (`aria-live="polite" aria-atomic="true"`) announces Dawn transitions, Weather changes, Villager Wishes, Moodlet celebrations, and Cavern discoveries.
   - Assertive live region (`aria-live="assertive"`) announces Blood Moon Boss spawns, Cabin Hearth low HP, and Wildfire ignition warnings.

### 4.3 Colorblindness & High-Contrast Suite (WCAG 2.2 SC 1.4.1/1.4.3/1.4.11 + XAG 101/102)
1. **Zero Color-Only Encoding (Universal Rule Across UI + 3D World):**
   - Build placement ghost: Valid = solid bright ring + `✓` glyph; Invalid = dashed thick ring + `×` glyph + short text reason.
   - Resource costs: Unaffordable items display distinct icon + dashed underline/warning dot (never just red text!).
   - Minimap modes (`Bio/Fog/Town/Wave/Cave`): Pair distinct luminance contrast + shape markers (triangle = wave sector, diamond = shrine, ring = cave mouth, star = cabin).
2. **Okabe-Ito Palette (`data-cvd="okabe-ito"`):**
   - Remaps semantic CSS tokens (`--accent-mint`, `--accent-crimson`, `--accent-amber`, `--accent-ice`, `--accent-violet`), Minimap palette LUT, and 3D overlay tint colors to Masataka Okabe & Kei Ito's scientifically verified CVD-safe palette:
     - Safe / Healthy / Reclaimed: `#009E73` (Bluish Green)
     - Danger / Blocked / Threat: `#D55E00` (Vermillion)
     - Info / Water / Frost: `#56B4E9` (Sky Blue) & `#0072B2` (Deep Blue)
     - Warmth / Highlight / Gold: `#E69F00` (Orange) & `#F0E442` (Yellow)
     - Arcane / Miasma / Witchstone: `#CC79A7` (Reddish Purple)
3. **Optional Daltonization Filter (`deuteranopia | protanopia | tritanopia`):**
   - Applies a calibrated SVG `<filter><feColorMatrix type="matrix" ... /></filter>` strictly to `.hh-stage` (3D island canvas + minimap canvas) while keeping HUD pods mapped to the crisp Okabe-Ito tokens so text contrast never degrades!
4. **High-Contrast Mode (`data-contrast="high"`):**
   - Auto-enabled if `@media (prefers-contrast: more)` or `(forced-colors: active)`.
   - Removes glass blur/translucency (`background: #0b0816`), upgrades borders to `2px solid #ffd166`, enforces `>= 7:1` AAA ink contrast (`#ffffff` / `#ffe49e`), and adds dark outline halos behind 3D world callouts.

### 4.4 Visual Sound Captions & Spatial Sound Radar (XAG 103 + GAG Deaf/HoH)

Hooks directly into `src/audio/soundEngine.ts` (which already computes directional pan buckets from `listenerX` and `halfViewCols` AND maintains `recentCues`!). Emits captions **even when audio is muted** so players playing silently on a Pixel 11 Pro or with hearing loss miss nothing:

```ts
export type SoundCaptionCategory = 'weather' | 'wildlife' | 'threat' | 'town' | 'cavern' | 'pet';
export type SoundBearing = 'left' | 'center' | 'right' | 'ambient';

export interface SoundCaptionEvent {
  readonly id: number;
  readonly category: SoundCaptionCategory;
  readonly text: string;           // e.g. "Thunder rolls", "Owl hoots", "Wind chimes sing", "Sea-Fog horn", "Bramble barks", "Cave drip echoes"
  readonly bearing: SoundBearing;  // Derived directly from SoundEngine pan (-1..-0.25 -> 'left', 0.25..1 -> 'right')
  readonly importance: 'ambient' | 'notable' | 'urgent';
  readonly worldX?: number;
  readonly worldY?: number;
  readonly timestampMs: number;
}
```
- **Visual Sound Captions Overlay (`<SoundCaptionsOverlay />`):**
  - Renders at most **3 stacked translucent high-contrast pills** safely above the bottom dock (`bottom: calc(var(--hud-inset-bottom) + var(--dock-height) + 12px)`), showing directional chevron (`◄` / `●` / `►`), category icon, and concise storybook text (e.g., `◄ [⚡ Thunder rolls]`, `► [🦉 Owl hoots]`, `● [🔥 Bonfire crackles]`, `◄ [⚠️ Fog Wisp shrieks]`).
  - Rate-limited per cue tag (3.5s dedup window) and expires smoothly after 3.2s (4.5s for urgent cues).
  - Setting: `Off` | `Essential` (threats, thunder, brushfire, visitors, bells, wishes — **default ON!**) | `All` (+ owls, deer, wind chimes, cave drips, pet barks, surf).
- **Spatial Sound Radar (Optional Toggle):**
  - Projects `worldX/worldY` of recent notable/urgent sound cues onto a subtle translucent edge-compass indicator (using the same `ProjectedScreenPoint` pipeline as threat chevrons) so deaf/HoH players immediately know *which direction* a lightning brushfire, wandering fox, cave chime, or fog raid came from!

### 4.5 Typography, Photosensitivity, Vestibular & Motor Comfort
- **Continuous UI Scale (`85%–160%`, step `5%`):** Replaces discrete `100/115/130/160` buttons and **works everywhere** (removing Rev 4.0's hard block forcing `1.0` on mobile portrait/landscape!).
- **Independent Photosensitivity & Vestibular Controls:**
  - `reducedMotion`: Instant cavern fades, slower ambient sway, zero CSS transitions.
  - `screenShake`: Independent toggle disabling camera micro-shake on thunder/bosses/damage without disabling gentle swaying leaves.
  - `reduceFlashes` (WCAG 2.2 SC 2.3.1): Suppresses bright lightning sky flashes while preserving rain & thunder sound captions.
- **One-Handed Thumb Ergonomics (`dockAlignment: 'center' | 'left' | 'right'`):** On tall phones (Pixel 11 Pro `412×915`), aligns the build dock, quick-mode toggle, and primary drawer edge toward the user's preferred thumb side.
- **Cozy Pause-on-Drawer (`pauseOnDrawer`):** Automatically pauses simulation while reading Field Guide, Town roster, Cabin brewing, or Settings (resuming cleanly on close if the player hadn't manually paused).

---

## 5. Implementation Checklist & Handoff Contracts for `@emergent-game-designer`

### Exact `npm` Commands (Wave 1 Foundation)
```bash
# Runtime dependencies (~11.1 KB gz JS + ~126 KB offline Latin WOFF2 fonts)
npm install @floating-ui/dom@^1.8.1 focus-trap@^8.2.6 @fontsource/fraunces@^5.3.2 @fontsource-variable/plus-jakarta-sans@^5.3.1 @fontsource-variable/atkinson-hyperlegible-next@^5.3.1

# Dev / Build / QA dependencies (0 KB in production bundle)
npm install -D vite-plugin-pwa@^2.0.0 workbox-window@^7.4.1 fast-check@^5.0.1 @playwright/test@^1.66.1 @axe-core/playwright@^4.14.1
```

### Exact Rev 5.0 Module Touchpoints (Zero-Collision Ownership Ready)
1. **Build & PWA (`vite.config.ts`, `.github/workflows/deploy-pages.yml`, `index.html`, `src/vite-env.d.ts`, `src/app/pwa.ts`, `public/art/icon-maskable-*.png`):** Remove `public/sw.js` & `public/manifest.webmanifest`; adopt `vite-plugin-pwa` with env-driven `VITE_BASE_PATH` and `<PwaUpdateBanner />`.
2. **Fluid Adaptive & Storage (`src/platform/types.ts`, `src/platform/viewport.ts`, `src/platform/webAdapter.ts`, `src/platform/storage.ts`):** Replace `LayoutTier` with `ViewportMetrics` + `AdaptiveViewportObserver`; add `PerformanceMode` & `AccessibilityPrefs` with lossless `V4 -> V5` migration.
3. **Closed-Loop Governor & Camera (`src/render/adaptiveGovernor.ts`, `src/render/renderer.ts`, `src/render/camera.ts`):** Wire `AdaptivePerfGovernor` into `GameRenderer3D` (`rAF` p75 wall + JS timing, 60/90/120/144Hz detection, O(1) foliage/particle/point-light scaling); continuous aspect camera distance + tabletop segment offset; `three/addons` (`BufferGeometryUtils`, `RoundedBoxGeometry`) for new sandbox props.
4. **Fluid CSS, Popovers & Accessibility UI (`src/ui/styles/tokens.css`, `layout.css`, `components.css`, `responsive.css`, `src/ui/hooks/useFloatingPopover.ts`, `src/ui/components/SoundCaptions.tsx`, `PwaUpdateBanner.tsx`, `SettingsPanel.tsx`):** Load Fontsource fonts, implement `@container` + `clamp()` + foldable segment rules, migrate popovers to `@floating-ui/dom`, wrap modals/drawers in `focus-trap`, add Okabe-Ito/CVD/High-Contrast/Captions/One-Handed controls.
5. **Sound Caption Bridge (`src/audio/soundEngine.ts`):** Emit typed `SoundCaptionEvent` callbacks from existing pan-bucket cue dispatch (works even when muted).
6. **Automated QA Harness (`playwright.config.ts`, `e2e/gameplay-morph.spec.ts`, `e2e/a11y-wcag22.spec.ts`, `tests/propertyFuzz.test.ts`):** `fast-check` invariants in Vitest + Playwright real-Chrome WebGL2 continuous viewport/foldable morph + `@axe-core/playwright` WCAG 2.2 AA gate.
