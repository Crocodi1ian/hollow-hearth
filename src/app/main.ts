import '@fontsource/fraunces/600.css';
import '@fontsource/fraunces/700.css';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource-variable/atkinson-hyperlegible-next';

import { bootstrapHollowHearth } from './bootstrap.ts';
import { registerPwaServiceWorker } from './pwa.ts';

async function launch(): Promise<void> {
  const rootEl = document.getElementById('app');
  if (!rootEl) {
    throw new Error('[Hollow Hearth] Missing #app root container');
  }

  const controller = await bootstrapHollowHearth(rootEl);

  // Honor Pixel 11 Pro PWA Home-Screen Shortcut (`?studio=1`)
  if (typeof window !== 'undefined' && window.location.search.includes('studio=1')) {
    controller.openNewIslandStudio();
  }

  registerPwaServiceWorker({
    onBeforeReload: () => controller.flushSaveNow(),
    onUpdateAvailable: (applyUpdate) => {
      controller.notifyPwaUpdateAvailable(applyUpdate);
    },
  });
}

void launch();
