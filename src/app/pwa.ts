/**
 * Registers the offline-first Hollow Hearth Rev 4.0 PWA service worker strictly
 * in production secure contexts.
 */
export function registerPwaServiceWorker(): void {
  if (
    !import.meta.env.PROD ||
    typeof navigator === 'undefined' ||
    !('serviceWorker' in navigator) ||
    typeof window === 'undefined'
  ) {
    return;
  }

  if (!window.isSecureContext && window.location.hostname !== 'localhost') {
    return;
  }

  const doRegister = (): void => {
    void navigator.serviceWorker.register('./sw.js').catch(() => {
      // Offline caching is progressive enhancement
    });
  };

  if (document.readyState === 'complete') {
    doRegister();
  } else {
    window.addEventListener('load', doRegister, { once: true });
  }
}
