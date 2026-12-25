import { createFocusTrap, type FocusTrap } from 'focus-trap';
import type { RefObject } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';

export interface UseFocusTrapOptions {
  readonly active: boolean;
  readonly containerRef: RefObject<HTMLElement | null>;
  readonly onDeactivate?: () => void;
  readonly allowOutsideClick?: boolean;
  readonly clickOutsideDeactivates?: boolean;
  readonly escapeDeactivates?: boolean | ((ev: KeyboardEvent) => boolean);
  readonly returnFocusOnDeactivate?: boolean;
  /** Optional CSS selector queried if the original triggering DOM node unmounted while the dialog was open (e.g. TitleOverlay). */
  readonly returnFocusSelector?: string;
  /** Optional key identifying the active dialog view (e.g. drawer kind) so return-focus tracks drawer switches accurately. */
  readonly activeKey?: string;
  readonly initialFocus?: string | (() => HTMLElement | false);
}

/**
 * WCAG 2.2 keyboard focus trap powered by `focus-trap`.
 * Automatically traps Tab / Shift+Tab inside modals, side drawers, and popovers,
 * synchronously restores focus (`delayReturnFocus: false`) to the triggering control
 * or `returnFocusSelector` on dismiss (fixing `A11Y-3`), and adapts cleanly between
 * full browser layout checks and headless DOM unit test environments.
 */
export function useFocusTrap({
  active,
  containerRef,
  onDeactivate,
  allowOutsideClick = true,
  clickOutsideDeactivates = false,
  escapeDeactivates = true,
  returnFocusOnDeactivate = true,
  returnFocusSelector,
  activeKey,
  initialFocus,
}: UseFocusTrapOptions): void {
  const onDeactivateRef = useRef(onDeactivate);
  onDeactivateRef.current = onDeactivate;

  const escapeRef = useRef(escapeDeactivates);
  escapeRef.current = escapeDeactivates;

  const returnFocusSelectorRef = useRef(returnFocusSelector);
  returnFocusSelectorRef.current = returnFocusSelector;

  useLayoutEffect(() => {
    if (!active) return;
    const el = containerRef.current;
    if (!el) return;

    const capturedEl =
      typeof document !== 'undefined' &&
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body &&
      document.activeElement !== document.documentElement &&
      !el.contains(document.activeElement)
        ? document.activeElement
        : null;

    const resolveReturnTarget = (fallback?: Element | null): HTMLElement | null => {
      const sel = returnFocusSelectorRef.current;
      if (sel && typeof document !== 'undefined') {
        const matched = document.querySelector<HTMLElement>(sel);
        if (matched && matched.isConnected && !el.contains(matched)) {
          return matched;
        }
      }
      if (capturedEl && capturedEl.isConnected && !el.contains(capturedEl)) {
        return capturedEl;
      }
      if (
        fallback instanceof HTMLElement &&
        fallback !== document.body &&
        fallback !== document.documentElement &&
        fallback.isConnected &&
        !el.contains(fallback)
      ) {
        return fallback;
      }
      return null;
    };

    const restoreFocusIfLost = (): void => {
      if (!returnFocusOnDeactivate || typeof document === 'undefined') return;
      const currentActive = document.activeElement;
      const needsRestore =
        !currentActive ||
        currentActive === document.body ||
        currentActive === document.documentElement ||
        !currentActive.isConnected;
      if (!needsRestore) return;
      const target = resolveReturnTarget();
      if (target) {
        try {
          target.focus({ preventScroll: true });
        } catch {
          // Ignore restore focus errors
        }
      }
    };

    const rect = el.getBoundingClientRect();
    const isZeroLayoutTest = rect.width === 0 && rect.height === 0;

    let trap: FocusTrap | null = null;
    let deactivatedByHook = false;

    try {
      trap = createFocusTrap(el, {
        allowOutsideClick,
        clickOutsideDeactivates,
        delayInitialFocus: false,
        delayReturnFocus: false,
        escapeDeactivates: (ev) => {
          const esc = escapeRef.current;
          return typeof esc === 'function' ? esc(ev) : esc;
        },
        returnFocusOnDeactivate,
        setReturnFocus: (previousActiveElement) => {
          const resolved = resolveReturnTarget(previousActiveElement);
          return resolved ?? previousActiveElement;
        },
        fallbackFocus: () => el,
        initialFocus,
        tabbableOptions: {
          displayCheck: isZeroLayoutTest ? 'none' : 'full',
        },
        onPostDeactivate: () => {
          if (!deactivatedByHook) {
            onDeactivateRef.current?.();
            if (typeof queueMicrotask === 'function') {
              queueMicrotask(restoreFocusIfLost);
            }
          }
        },
      });
      trap.activate();
    } catch {
      // Fallback: ensure container or first focusable receives focus even if trap fails
      const firstFocusable = el.querySelector<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
      );
      (firstFocusable ?? el).focus();
    }

    return () => {
      deactivatedByHook = true;
      if (trap) {
        try {
          if (trap.active) {
            trap.deactivate({ returnFocus: returnFocusOnDeactivate });
          }
        } catch {
          // Ignore teardown focus errors
        }
      }
      restoreFocusIfLost();
    };
  }, [
    active,
    activeKey,
    containerRef,
    allowOutsideClick,
    clickOutsideDeactivates,
    returnFocusOnDeactivate,
    initialFocus,
  ]);
}
