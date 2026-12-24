import type { JSX, RefObject } from 'preact';
import type { ContentRegistries } from '../../content/registry.ts';
import type { HudActionCallbacks } from '../../platform/types.ts';
import { HudContext } from '../context.ts';
import { Camera } from '../icons/GameIcons.tsx';
import type { UiSignalStore } from '../store.ts';
import { DockBar } from './DockBar.tsx';
import { NewIslandStudio } from './NewIslandStudio.tsx';
import {
  CursorChip,
  DawnSummaryModal,
  ThreatIndicators,
  Toasts,
  WorldCallouts,
} from './Overlays.tsx';
import { SideDrawer } from './SideDrawer.tsx';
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
 * Root Preact 11 Storybook HUD Shell.
 *
 * Notice how the 3D `<canvas class="game-canvas" />` and `<canvas class="hh-minimap-canvas" />`
 * stay stably mounted across all state transitions so WebGL2 and 2D contexts never churn!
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
  const viewport = store.viewportSignal.value;
  const prefs = store.prefsSignal.value;
  const activeDrawer = store.activeDrawerSignal.value;
  const showTitle = store.showTitleSignal.value;
  const isPhoto = store.isPhotoActiveSignal.value;
  const gamepadNav = store.gamepadNavActiveSignal.value;
  const weatherTint = store.weatherTintSignal.value;
  const activeLayer = store.activeLayerSignal.value;

  const isTouch = viewport.isTouchActive || viewport.isCoarsePointer;
  const shellClasses = [
    'hh-shell',
    `tier-${viewport.layoutTier}`,
    prefs.qualityTier === 'mobile-crisp' ? 'quality-mobile-crisp' : 'quality-desktop-rich',
    activeLayer === 1 ? 'is-cavern-layer' : 'is-surface-layer',
    isTouch ? 'is-touch-input' : '',
    prefs.reducedMotion ? 'is-reduced-motion' : '',
    prefs.hudOpacity === 'minimal' ? 'hud-minimal' : '',
    isPhoto ? 'is-photo-mode' : '',
    gamepadNav ? 'is-gamepad-nav' : '',
    activeDrawer !== 'none' ? 'has-open-drawer' : '',
    showTitle ? 'is-title-active' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <HudContext.Provider value={{ content, store, callbacks }}>
      <div
        ref={shellRef}
        class={shellClasses}
        style={`--weather-tint: ${weatherTint}`}
      >
        {/* 3D WebGL2 Canvas Stage (Always Mounted!) */}
        <div ref={stageRef} class="hh-stage">
          <canvas ref={gameCanvasRef} class="game-canvas" />
        </div>

        {/* Interactive HUD Layer */}
        <div class="hh-hud-layer" data-focus-scope="hud">
          <TopBar minimapCanvasRef={minimapCanvasRef} />
          <WorldCallouts />
          <ThreatIndicators />
          <Toasts />
          <CursorChip />
          <DockBar />
          <SideDrawer />
          <DawnSummaryModal />
        </div>

        {/* Title Overlay & New Island Studio */}
        <TitleOverlay />
        <NewIslandStudio />

        {/* Photo Mode Exit Button */}
        <button
          ref={photoExitRef}
          type="button"
          class={isPhoto && !showTitle ? 'hh-photo-exit hh-pod hh-interactive' : 'hh-photo-exit hh-pod is-hidden'}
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
