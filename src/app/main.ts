import { bootstrapHollowHearth } from './bootstrap.ts';
import { registerPwaServiceWorker } from './pwa.ts';

async function launch(): Promise<void> {
  const rootEl = document.getElementById('app');
  if (!rootEl) {
    throw new Error('[Hollow Hearth] Missing #app root container');
  }

  await bootstrapHollowHearth(rootEl);
  registerPwaServiceWorker();
}

void launch();
