import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import { useHud } from '../context.ts';
import { RefreshCw, Sparkles, X } from '../icons/GameIcons.tsx';

/**
 * Pixel 11 Pro & Desktop PWA Safe Update Prompt (`registerType: 'prompt'`).
 * Saves active homestead progress via `SaveManager` BEFORE calling `messageSkipWaiting()` + reload.
 */
export function PwaUpdateBanner(): JSX.Element | null {
  const { store, callbacks } = useHud();
  const ready = store.pwaUpdateReadySignal.value;
  const [saving, setSaving] = useState(false);

  if (!ready) return null;

  return (
    <div
      class="hh-pwa-banner hh-pod hh-interactive"
      role="status"
      aria-live="polite"
      data-testid="pwa-update-banner"
    >
      <Sparkles size={16} color="#ffd166" />
      <span class="hh-pwa-banner-text">
        <strong>Update Ready</strong> — Save &amp; reload for the latest Hollow Hearth build.
      </span>
      <div class="hh-pwa-banner-actions">
        <button
          type="button"
          class="hh-btn hh-btn--primary hh-btn--xs"
          disabled={saving}
          onClick={() => {
            callbacks.onUiClick();
            setSaving(true);
            void store.applyPwaUpdate().finally(() => setSaving(false));
          }}
        >
          <RefreshCw size={14} />
          {saving ? 'Saving…' : 'Save & Reload'}
        </button>
        <button
          type="button"
          class="hh-icon-btn hh-icon-btn--sm"
          aria-label="Dismiss update banner"
          title="Later"
          onClick={() => {
            callbacks.onUiClick();
            store.setPwaUpdateReady(false);
          }}
        >
          <X size={14} />
        </button>
      </div>
    </div>
  );
}
