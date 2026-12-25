import { Workbox } from 'workbox-window';

const UPDATE_CHECK_MIN_INTERVAL_MS = 15 * 60 * 1000;

export interface PwaUpdateRegistrationOptions {
  readonly onUpdateAvailable?: (applyUpdate: () => Promise<void>) => void;
  readonly onBeforeReload?: () => Promise<void>;
}

export interface PwaRegistrationHandle {
  readonly checkForUpdate: () => Promise<void>;
  readonly dispose: () => void;
}

/**
 * Registers the VitePWA / Workbox service worker (`import.meta.env.BASE_URL + 'sw.js'`)
 * with safe Save-Before-Reload update prompting for Pixel 11 Pro & desktop PWAs.
 *
 * Guarantees:
 * - Never auto-reloads mid-session or mid-Night-wave.
 * - Flushes active `SaveManager` state via `onBeforeReload` before calling `messageSkipWaiting()`.
 * - Re-checks for fresh GitHub Pages deployments when a backgrounded PWA resumes (throttled 15m).
 */
export function registerPwaServiceWorker(
  options: PwaUpdateRegistrationOptions = {},
): PwaRegistrationHandle {
  const noopHandle: PwaRegistrationHandle = {
    checkForUpdate: async () => undefined,
    dispose: () => undefined,
  };

  if (
    !import.meta.env.PROD ||
    typeof navigator === 'undefined' ||
    !('serviceWorker' in navigator) ||
    typeof window === 'undefined'
  ) {
    return noopHandle;
  }

  if (!window.isSecureContext && window.location.hostname !== 'localhost') {
    return noopHandle;
  }

  const rawBase = import.meta.env.BASE_URL || '/';
  const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  const swUrl = `${base}sw.js`;

  const wb = new Workbox(swUrl, { scope: base });
  let reloading = false;
  let userRequestedUpdate = false;
  let lastCheckAt = Date.now();
  let disposed = false;

  const triggerReloadOnce = (): void => {
    if (reloading || disposed) return;
    reloading = true;
    window.location.reload();
  };

  const applyUpdate = async (): Promise<void> => {
    if (reloading || disposed) return;
    userRequestedUpdate = true;
    try {
      await options.onBeforeReload?.();
    } catch {
      // Best-effort save flush; still proceed with update reload
    }
    try {
      wb.messageSkipWaiting();
    } catch {
      triggerReloadOnce();
      return;
    }
    // Safety fallback if controllerchange was already processed before listener fired
    window.setTimeout(() => {
      if (!reloading && !disposed) {
        triggerReloadOnce();
      }
    }, 2500);
  };

  wb.addEventListener('waiting', () => {
    if (disposed) return;
    options.onUpdateAvailable?.(applyUpdate);
  });

  wb.addEventListener('controlling', () => {
    if (userRequestedUpdate) {
      triggerReloadOnce();
    }
  });

  const checkForUpdate = async (): Promise<void> => {
    if (disposed) return;
    const now = Date.now();
    if (now - lastCheckAt < UPDATE_CHECK_MIN_INTERVAL_MS) return;
    lastCheckAt = now;
    try {
      await wb.update();
    } catch {
      // Offline or transient network error — ignore gracefully
    }
  };

  const onVisibilityChange = (): void => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      void checkForUpdate();
    }
  };

  const doRegister = (): void => {
    if (disposed) return;
    void wb.register().catch(() => {
      // Offline caching is progressive enhancement
    });
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  if (typeof document !== 'undefined' && document.readyState === 'complete') {
    doRegister();
  } else {
    window.addEventListener('load', doRegister, { once: true });
  }

  return {
    checkForUpdate,
    dispose: () => {
      disposed = true;
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      window.removeEventListener('load', doRegister);
    },
  };
}
