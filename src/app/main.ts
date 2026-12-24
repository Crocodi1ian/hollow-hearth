import { bootstrapHollowHearth } from './bootstrap.ts';

async function launch(): Promise<void> {
  const rootEl = document.getElementById('app');
  if (!rootEl) {
    throw new Error('[Hollow Hearth] Missing #app root container');
  }

  await bootstrapHollowHearth(rootEl);

  // Register offline-first PWA service worker strictly in production secure contexts
  if (
    import.meta.env.PROD &&
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    (window.isSecureContext || window.location.hostname === 'localhost')
  ) {
    const registerSw = (): void => {
      void navigator.serviceWorker.register('./sw.js').catch(() => {
        // Offline cache registration is progressive enhancement
      });
    };
    if (document.readyState === 'complete') {
      registerSw();
    } else {
      window.addEventListener('load', registerSw, { once: true });
    }
  }
}

void launch();
