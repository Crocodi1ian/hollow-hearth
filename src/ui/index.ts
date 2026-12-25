import './styles/index.css';

import { createRef, h, render } from 'preact';
import type { ContentRegistries } from '../content/registry.ts';
import type {
  HudActionCallbacks,
  IHudShell,
  UserPrefs,
  ViewportMetrics,
  ViewportProfile,
} from '../platform/types.ts';
import type { UiViewModel } from '../sim/types.ts';
import { AriaLiveAnnouncer } from './components/AriaLiveAnnouncer.tsx';
import { HudRoot } from './components/HudRoot.tsx';
import { navigateSpatialFocus, resolveActiveFocusScope } from './focusNav.ts';
import { extractViewportMetrics, UiSignalStore } from './store.ts';

export * from './store.ts';
export * from './focusNav.ts';
export { useFloatingPopover } from './hooks/useFloatingPopover.ts';
export { useFocusTrap } from './hooks/useFocusTrap.ts';
export { HudRoot } from './components/HudRoot.tsx';
export { TopBar } from './components/TopBar.tsx';
export { WeatherDial } from './components/WeatherDial.tsx';
export { DockBar } from './components/DockBar.tsx';
export { SideDrawer } from './components/SideDrawer.tsx';
export { TownPanel } from './components/TownPanel.tsx';
export { PetsPanel } from './components/PetsPanel.tsx';
export { CabinPanel } from './components/CabinPanel.tsx';
export { SandboxPanel } from './components/SandboxPanel.tsx';
export { InspectorPanel } from './components/InspectorPanel.tsx';
export { FieldGuidePanel } from './components/FieldGuidePanel.tsx';
export { SettingsPanel } from './components/SettingsPanel.tsx';
export { TitleOverlay } from './components/TitleOverlay.tsx';
export { NewIslandStudio } from './components/NewIslandStudio.tsx';
export { SoundCaptionsOverlay } from './components/SoundCaptionsOverlay.tsx';
export { PwaUpdateBanner } from './components/PwaUpdateBanner.tsx';
export { AriaLiveAnnouncer };
export {
  CursorChip,
  DAWN_DISMISS_GRACE_MS,
  DawnSummaryModal,
  OnboardingPill,
  ThreatIndicators,
  Toasts,
  WorldCallouts,
} from './components/Overlays.tsx';

export interface HudSafeMargins {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export interface MountedHud extends IHudShell {
  readonly store: UiSignalStore;
  getShellElement(): HTMLElement | null;
  getHudSafeMargins(): HudSafeMargins;
  syncViewModel(vm: UiViewModel, hasSavedGame?: boolean, forceImmediate?: boolean): void;
}

/**
 * Mounts the Rev 5.0 Fluid & Foldable Preact 11 + Signals Storybook HUD into `rootEl`.
 */
export function mountHud(
  rootEl: HTMLElement,
  content: ContentRegistries,
  store: UiSignalStore,
  callbacks: HudActionCallbacks,
): MountedHud {
  const shellRef = createRef<HTMLDivElement>();
  const stageRef = createRef<HTMLDivElement>();
  const gameCanvasRef = createRef<HTMLCanvasElement>();
  const minimapCanvasRef = createRef<HTMLCanvasElement>();
  const photoExitRef = createRef<HTMLButtonElement>();

  render(
    h(HudRoot, {
      content,
      store,
      callbacks,
      shellRef,
      stageRef,
      gameCanvasRef,
      minimapCanvasRef,
      photoExitRef,
    }),
    rootEl,
  );

  const onMousePointerMove = (ev: PointerEvent): void => {
    if (ev.pointerType === 'mouse') {
      store.setGamepadNavActive(false);
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('pointermove', onMousePointerMove, { passive: true });
  }

  return {
    store,
    getShellElement(): HTMLElement | null {
      return shellRef.current;
    },
    getGameCanvas(): HTMLCanvasElement {
      const el = gameCanvasRef.current;
      if (!el) throw new Error('[Hollow Hearth UI] Game canvas not mounted');
      return el;
    },
    getStageElement(): HTMLElement {
      const el = stageRef.current;
      if (!el) throw new Error('[Hollow Hearth UI] Stage element not mounted');
      return el;
    },
    getMinimapCanvas(): HTMLCanvasElement {
      const el = minimapCanvasRef.current;
      if (!el) throw new Error('[Hollow Hearth UI] Minimap canvas not mounted');
      return el;
    },
    applyViewport(viewportInput: ViewportMetrics | ViewportProfile, prefs: UserPrefs): void {
      const metrics = extractViewportMetrics(viewportInput);
      const scale = Math.max(0.85, Math.min(1.6, (prefs.a11y?.uiScalePct ?? 100) / 100));
      if (typeof document !== 'undefined' && document.documentElement) {
        const html = document.documentElement;
        html.style.setProperty('--user-ui-scale', String(scale));
        html.style.setProperty('--ui-scale', String(scale));
        html.style.setProperty('--safe-top', `${metrics.safeArea.top}px`);
        html.style.setProperty('--safe-right', `${metrics.safeArea.right}px`);
        html.style.setProperty('--safe-bottom', `${metrics.safeArea.bottom}px`);
        html.style.setProperty('--safe-left', `${metrics.safeArea.left}px`);
        if (prefs.a11y) {
          html.dataset.font = prefs.a11y.fontMode;
          html.dataset.cvd = prefs.a11y.colorVisionMode;
          html.dataset.contrast = prefs.a11y.highContrast ? 'high' : 'standard';
        }
      }
      store.setViewportAndPrefs(viewportInput, prefs);
    },
    syncViewModel(vm: UiViewModel, hasSavedGame = false, forceImmediate = false): void {
      store.syncFromViewModel(vm, hasSavedGame, forceImmediate);
    },
    showToast(text: string, severity: 'info' | 'good' | 'warn'): void {
      store.pushToast(text, severity);
    },
    updateCursorChip(text: string | null, x: number, y: number): void {
      if (!text) {
        store.updateCursorChip(null);
        return;
      }
      const lower = text.toLowerCase();
      const tone =
        lower.includes('locked') ||
        lower.includes('occupied') ||
        lower.includes('invalid') ||
        lower.includes('miasma') ||
        lower.includes('requires') ||
        lower.includes('protected') ||
        lower.includes('steep') ||
        lower.includes('wrong layer')
          ? 'blocked'
          : lower.includes('harvest') ||
              lower.includes('cleanse') ||
              lower.includes('enter cavern') ||
              lower.includes('douse') ||
              lower.includes('offering')
            ? 'good'
            : 'normal';
      store.updateCursorChip({ text, tone, x, y });
    },
    getHudSafeMargins(): HudSafeMargins {
      const m = store.viewportMetricsSignal.peek();
      const drawerOpen = store.activeDrawerSignal.peek() !== 'none';
      const minimapVisible = store.minimapVisibleSignal.peek();
      const time = store.timeSignal.peek();
      const status = store.townStatusSignal.peek();
      const measuredDock = store.dockHeightSignal.peek();
      const scale = Math.max(0.85, Math.min(1.6, (store.prefsSignal.peek().a11y?.uiScalePct ?? 100) / 100));
      const hasNightSpark =
        time.phase === 'night' && (!time.peacefulMode || status.activeBoss !== null);

      const isNarrowPortrait = m.inlineSize < 760 && m.blockSize >= 540;
      const isShortLandscape = m.blockSize < 540;

      const topBase = isNarrowPortrait
        ? Math.round(112 * scale)
        : isShortLandscape
          ? Math.round(58 * scale)
          : Math.round(92 * scale);
      const bottomBase = Math.max(
        measuredDock + 26,
        isShortLandscape
          ? hasNightSpark
            ? 122
            : 78
          : hasNightSpark
            ? Math.round(234 * Math.min(scale, 1.3))
            : Math.round(176 * Math.min(scale, 1.3)),
      );

      const maxRail = Math.min(m.inlineSize - 16, Math.max(1920, m.blockSize * 1.55));
      const railMargin = Math.max(12, Math.round((m.inlineSize - maxRail) / 2));

      const rightSafe =
        drawerOpen && !isNarrowPortrait
          ? Math.max(railMargin, m.safeArea.right) + Math.round(410 * Math.min(scale, 1.25))
          : minimapVisible
            ? Math.max(railMargin, m.safeArea.right) + 224
            : Math.max(railMargin + 16, m.safeArea.right + 16);

      return {
        top: Math.max(topBase, m.safeArea.top + topBase - 4),
        bottom: Math.max(bottomBase, m.safeArea.bottom + bottomBase),
        left: Math.max(railMargin + 16, m.safeArea.left + 16),
        right: rightSafe,
      };
    },
    navigateFocus(dir: 'up' | 'down' | 'left' | 'right' | 'confirm'): void {
      store.setGamepadNavActive(true);
      const shell = shellRef.current;
      if (!shell) return;
      const scope = resolveActiveFocusScope(shell);
      const isPhoto =
        !store.showTitleSignal.peek() &&
        !store.newIslandModalOpenSignal.peek() &&
        store.isPhotoActiveSignal.peek();
      navigateSpatialFocus({
        scope,
        direction: dir,
        photoExitButton: photoExitRef.current,
        isPhotoMode: isPhoto,
      });
    },
    dispose(): void {
      if (typeof window !== 'undefined') {
        window.removeEventListener('pointermove', onMousePointerMove);
      }
      store.dispose();
      render(null, rootEl);
    },
  };
}
