import type { JSX, RefObject } from 'preact';
import { useEffect } from 'preact/hooks';
import type { ContentRegistries } from '../../content/registry.ts';
import type { HudActionCallbacks } from '../../platform/types.ts';
import { HudContext } from '../context.ts';
import { Camera } from '../icons/GameIcons.tsx';
import type { UiSignalStore } from '../store.ts';
import { AriaLiveAnnouncer } from './AriaLiveAnnouncer.tsx';
import { DockBar } from './DockBar.tsx';
import { NewIslandStudio } from './NewIslandStudio.tsx';
import {
  CursorChip,
  DawnSummaryModal,
  ThreatIndicators,
  Toasts,
  WorldCallouts,
} from './Overlays.tsx';
import { PwaUpdateBanner } from './PwaUpdateBanner.tsx';
import { SideDrawer } from './SideDrawer.tsx';
import { SoundCaptionsOverlay } from './SoundCaptionsOverlay.tsx';
import { TitleOverlay } from './TitleOverlay.tsx';
import { TopBar } from './TopBar.tsx';

export interface HudRootProps {
  readonly content: ContentRegistries;
  readonly store: UiSignalStore;
  readonly callbacks: HudActionCallbacks;
  readonly shellRef: RefObject<HTMLDivElement | null>;
  readonly stageRef: RefObject<HTMLDivElement | null>;
  readonly gameCanvasRef: RefObject<HTMLCanvasElement | null>;
  readonly minimapCanvasRef: RefObject<HTMLCanvasElement | null>;
  readonly photoExitRef: RefObject<HTMLButtonElement | null>;
}

/**
 * Root Rev 5.0 Preact 11 + Signals Fluid & Foldable Storybook HUD Shell.
 *
 * Guarantees:
 * - Zero hardcoded device tiers (`.tier-*` permanently removed!).
 * - Continuous `--user-ui-scale` (`0.85..1.60`), `--dock-height`, and foldable segment CSS vars.
 * - Semantic landmarks (`<main>`, `<h1>`, skip links), labeled `<canvas>`, SVG Daltonization
 *   filters scoped strictly to `.hh-stage`, `<SoundCaptionsOverlay />`, `<PwaUpdateBanner />`,
 *   and `<AriaLiveAnnouncer />`.
 */
export function HudRoot({
  content,
  store,
  callbacks,
  shellRef,
  stageRef,
  gameCanvasRef,
  minimapCanvasRef,
  photoExitRef,
}: HudRootProps): JSX.Element {
  const metrics = store.viewportMetricsSignal.value;
  const prefs = store.prefsSignal.value;
  const a11y = prefs.a11y;
  const activeDrawer = store.activeDrawerSignal.value;
  const showTitle = store.showTitleSignal.value;
  const isPhoto = store.isPhotoActiveSignal.value;
  const gamepadNav = store.gamepadNavActiveSignal.value;
  const weatherTint = store.weatherTintSignal.value;
  const activeLayer = store.activeLayerSignal.value;
  const dockHeight = store.dockHeightSignal.value;

  const userScale = Math.max(0.85, Math.min(1.6, (a11y.uiScalePct || 100) / 100));
  const isTouch = metrics.activeInput === 'touch' || metrics.pointerCoarse;

  // Keep root <html> synchronized for Fontsource & CVD/Contrast accessibility modes
  useEffect(() => {
    if (typeof document === 'undefined' || !document.documentElement) return;
    const html = document.documentElement;
    html.dataset.font = a11y.fontMode;
    html.dataset.cvd = a11y.colorVisionMode;
    html.dataset.contrast = a11y.highContrast ? 'high' : 'standard';
    html.style.setProperty('--user-ui-scale', String(userScale));
    html.style.setProperty('--ui-scale', String(userScale));
  }, [a11y.fontMode, a11y.colorVisionMode, a11y.highContrast, userScale]);

  const shellClasses = [
    'hh-shell',
    prefs.performanceMode === 'performance' ? 'quality-mobile-crisp' : 'quality-desktop-rich',
    activeLayer === 1 ? 'is-cavern-layer' : 'is-surface-layer',
    isTouch ? 'is-touch-input' : '',
    a11y.reducedMotion ? 'is-reduced-motion' : '',
    prefs.hudOpacity === 'minimal' ? 'hud-minimal' : '',
    isPhoto ? 'is-photo-mode' : '',
    gamepadNav ? 'is-gamepad-nav' : '',
    activeDrawer !== 'none' ? 'has-open-drawer' : '',
    showTitle ? 'is-title-active' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const seg0 = metrics.segments[0];
  const seg1 = metrics.segments[1];
  const shellStyleVars = [
    `--weather-tint: ${weatherTint}`,
    `--user-ui-scale: ${userScale}`,
    `--ui-scale: ${userScale}`,
    `--dock-height: ${dockHeight}px`,
    `--safe-top: ${metrics.safeArea.top}px`,
    `--safe-right: ${metrics.safeArea.right}px`,
    `--safe-bottom: ${metrics.safeArea.bottom}px`,
    `--safe-left: ${metrics.safeArea.left}px`,
    seg0 ? `--seg0-left: ${seg0.left}px; --seg0-width: ${seg0.width}px; --seg0-height: ${seg0.height}px` : '',
    seg1 ? `--seg1-left: ${seg1.left}px; --seg1-top: ${seg1.top}px; --seg1-width: ${seg1.width}px` : '',
  ]
    .filter(Boolean)
    .join('; ');

  return (
    <HudContext.Provider value={{ content, store, callbacks }}>
      <div
        ref={shellRef}
        class={shellClasses}
        data-input={metrics.activeInput}
        data-fold-posture={metrics.foldPosture}
        data-font={a11y.fontMode}
        data-cvd={a11y.colorVisionMode}
        data-contrast={a11y.highContrast ? 'high' : 'standard'}
        data-dock-align={a11y.dockAlignment}
        style={shellStyleVars}
      >
        {/* Hidden-until-focused WCAG 2.2 Skip Links */}
        {!showTitle && (
          <div class="hh-skip-links">
            <a
              href="#hh-game-canvas"
              class="hh-skip-link"
              onClick={(ev) => {
                ev.preventDefault();
                gameCanvasRef.current?.focus();
              }}
            >
              Skip to Island Canvas
            </a>
            <a
              href="#hh-dock-nav"
              class="hh-skip-link"
              onClick={(ev) => {
                ev.preventDefault();
                document.querySelector<HTMLElement>('#hh-dock-nav button')?.focus();
              }}
            >
              Skip to Build Dock
            </a>
            <a
              href="#hh-controls-rail"
              class="hh-skip-link"
              onClick={(ev) => {
                ev.preventDefault();
                document.querySelector<HTMLElement>('#hh-controls-rail button')?.focus();
              }}
            >
              Skip to Town Controls
            </a>
          </div>
        )}

        {/* Inline SVG Daltonization Filters scoped strictly to 3D Stage (HUD stays crisp Okabe-Ito!) */}
        <svg class="hh-cvd-svg-defs" aria-hidden="true" focusable="false">
          <defs>
            <filter id="hh-cvd-deuteranopia">
              <feColorMatrix
                type="matrix"
                values="0.625 0.375 0 0 0  0.700 0.300 0 0 0  0 0.300 0.700 0 0  0 0 0 1 0"
              />
            </filter>
            <filter id="hh-cvd-protanopia">
              <feColorMatrix
                type="matrix"
                values="0.567 0.433 0 0 0  0.558 0.442 0 0 0  0 0.242 0.758 0 0  0 0 0 1 0"
              />
            </filter>
            <filter id="hh-cvd-tritanopia">
              <feColorMatrix
                type="matrix"
                values="0.950 0.050 0 0 0  0 0.433 0.567 0 0  0 0.475 0.525 0 0  0 0 0 1 0"
              />
            </filter>
          </defs>
        </svg>

        {/* Semantic Main 3D WebGL2 Canvas Stage (Always Stably Mounted!) */}
        <main
          ref={stageRef as RefObject<HTMLElement>}
          class="hh-stage"
          aria-label="Hollow Hearth 3D Island Stage"
        >
          {!showTitle && <h1 class="hh-sr-only">Hollow Hearth Living Autumn Island</h1>}
          <canvas
            id="hh-game-canvas"
            ref={gameCanvasRef}
            class="game-canvas"
            tabIndex={0}
            role="application"
            aria-label="Hollow Hearth 3D Autumn Island — Use WASD to pan, Q and E to orbit, Alt+W for keyboard tile reticle, Enter to act"
          />
        </main>

        {/* Interactive HUD Layer */}
        <div class="hh-hud-layer" data-focus-scope="hud">
          <TopBar minimapCanvasRef={minimapCanvasRef} />
          <PwaUpdateBanner />
          <WorldCallouts />
          <ThreatIndicators />
          <SoundCaptionsOverlay />
          <Toasts />
          <CursorChip />
          <DockBar />
          <SideDrawer />
          <DawnSummaryModal />
        </div>

        {/* Screen-Reader Live Region Announcer */}
        <AriaLiveAnnouncer />

        {/* Title Overlay & New Island Studio */}
        <TitleOverlay />
        <NewIslandStudio />

        {/* Photo Mode Exit Button */}
        <button
          ref={photoExitRef}
          type="button"
          class={
            isPhoto && !showTitle
              ? 'hh-photo-exit hh-pod hh-interactive'
              : 'hh-photo-exit hh-pod is-hidden'
          }
          onClick={() => {
            callbacks.onUiClick();
            store.setPhotoMode(false);
            callbacks.onUpdatePrefs({ hudOpacity: 'full' });
          }}
        >
          <Camera size={16} />
          Exit Photo Mode
        </button>
      </div>
    </HudContext.Provider>
  );
}
