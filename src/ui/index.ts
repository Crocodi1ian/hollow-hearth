import './styles/index.css';

import { createRef, h, render } from 'preact';
import type { ContentRegistries } from '../content/registry.ts';
import type {
  HudActionCallbacks,
  IHudShell,
  UserPrefs,
  ViewportProfile,
} from '../platform/types.ts';
import type { UiViewModel } from '../sim/types.ts';
import { HudRoot } from './components/HudRoot.tsx';
import { navigateSpatialFocus, resolveActiveFocusScope } from './focusNav.ts';
import { UiSignalStore } from './store.ts';

export * from './store.ts';
export * from './focusNav.ts';
export { HudRoot } from './components/HudRoot.tsx';
export { TopBar } from './components/TopBar.tsx';
export { WeatherDial } from './components/WeatherDial.tsx';
export { DockBar } from './components/DockBar.tsx';
export { SideDrawer } from './components/SideDrawer.tsx';
export { TownPanel } from './components/TownPanel.tsx';
export { PetsPanel } from './components/PetsPanel.tsx';
export { CabinPanel } from './components/CabinPanel.tsx';
export { InspectorPanel } from './components/InspectorPanel.tsx';
export { FieldGuidePanel } from './components/FieldGuidePanel.tsx';
export { SettingsPanel } from './components/SettingsPanel.tsx';
export { TitleOverlay } from './components/TitleOverlay.tsx';
export { NewIslandStudio } from './components/NewIslandStudio.tsx';
export {
  CursorChip,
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
  getHudSafeMargins(): HudSafeMargins;
  syncViewModel(vm: UiViewModel, hasSavedGame?: boolean, forceImmediate?: boolean): void;
}

/**
 * Mounts the Rev 4.0 Preact 11 + Signals Storybook HUD into `rootEl` and returns a clean
 * `MountedHud` handle implementing `IHudShell` with zero imperative DOM teardowns.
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
    applyViewport(profile: ViewportProfile, prefs: UserPrefs): void {
      if (typeof document !== 'undefined' && document.documentElement) {
        const rootStyle = document.documentElement.style;
        rootStyle.setProperty('--ui-scale', String(profile.uiScale));
        const insetX = Math.max(12, Math.round((profile.cssWidth - profile.hudSafeWidth) / 2));
        rootStyle.setProperty('--hud-inset-x', `${insetX}px`);
        rootStyle.setProperty('--safe-top', `${profile.safeArea.top}px`);
        rootStyle.setProperty('--safe-right', `${profile.safeArea.right}px`);
        rootStyle.setProperty('--safe-bottom', `${profile.safeArea.bottom}px`);
        rootStyle.setProperty('--safe-left', `${profile.safeArea.left}px`);
      }
      store.setViewportAndPrefs(profile, prefs);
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
        lower.includes('wrong layer')
          ? 'blocked'
          : lower.includes('harvest') || lower.includes('cleanse') || lower.includes('enter cavern')
            ? 'good'
            : 'normal';
      store.updateCursorChip({ text, tone, x, y });
    },
    getHudSafeMargins(): HudSafeMargins {
      const vp = store.viewportSignal.peek();
      const drawerOpen = store.activeDrawerSignal.peek() !== 'none';
      const minimapVisible = store.minimapVisibleSignal.peek();
      const time = store.timeSignal.peek();
      const status = store.townStatusSignal.peek();
      const hasNightSpark =
        time.phase === 'night' && (!time.peacefulMode || status.activeBoss !== null);
      const insetX = Math.max(12, Math.round((vp.cssWidth - vp.hudSafeWidth) / 2));

      if (vp.isCompact) {
        const topSafe = vp.isCompactLandscape
          ? Math.max(60, vp.safeArea.top + 58)
          : Math.max(112, vp.safeArea.top + 108);
        const bottomSafe = vp.isCompactLandscape
          ? Math.max(hasNightSpark ? 118 : 74, vp.safeArea.bottom + (hasNightSpark ? 114 : 70))
          : Math.max(hasNightSpark ? 166 : 122, vp.safeArea.bottom + (hasNightSpark ? 162 : 118));
        return {
          top: topSafe,
          bottom: bottomSafe,
          left: Math.max(16, vp.safeArea.left + 12),
          right: Math.max(16, vp.safeArea.right + 12),
        };
      }

      const rightSafe = drawerOpen
        ? insetX + 404
        : minimapVisible
          ? insetX + 224
          : insetX + 24;

      // Clear slim Desktop Build Dock + Night Hearth Spark strip with generous margin
      const desktopBottom = hasNightSpark ? 236 : 178;

      return {
        top: Math.max(96, vp.safeArea.top + 92),
        bottom: Math.max(desktopBottom, vp.safeArea.bottom + desktopBottom - 4),
        left: insetX + 24,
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
