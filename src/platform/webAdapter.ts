import {
  createMemoryStorageAdapter,
  DEFAULT_AUDIO_PREFS,
  getBrowserLocalStorage,
  IDB_NAME,
  IDB_STORE,
  IDB_VERSION,
  LEGACY_AUDIO_PREFS_KEY_V1,
  LEGACY_AUDIO_PREFS_KEY_V2,
  LEGACY_QUALITY_PREF_KEY_V2,
  LEGACY_TRACKPAD_PREF_KEY_V2,
  LEGACY_UI_SCALE_PREF_KEY_V2,
  loadUserPrefsFromSyncStore,
  PREFS_KEY_V3,
  PREFS_KEY_V4,
  saveUserPrefsToSyncStore,
  WebStorageAdapter,
  type SyncKeyValueStore,
} from './storage.ts';
import type {
  IHapticsAdapter,
  IPlatformAdapter,
  IStorageAdapter,
  PlatformKind,
  UserPrefs,
  ViewportProfile,
} from './types.ts';
import {
  detectDefaultQualityTier,
  detectDefaultRenderQuality,
  ViewportManager,
} from './viewport.ts';

export {
  createMemoryStorageAdapter,
  DEFAULT_AUDIO_PREFS,
  IDB_NAME,
  IDB_STORE,
  IDB_VERSION,
  LEGACY_AUDIO_PREFS_KEY_V1,
  LEGACY_AUDIO_PREFS_KEY_V2,
  LEGACY_QUALITY_PREF_KEY_V2,
  LEGACY_TRACKPAD_PREF_KEY_V2,
  LEGACY_UI_SCALE_PREF_KEY_V2,
  loadUserPrefsFromSyncStore,
  PREFS_KEY_V3,
  PREFS_KEY_V4,
  saveUserPrefsToSyncStore,
  WebStorageAdapter,
  type SyncKeyValueStore,
};

function detectPrefersReducedMotion(): boolean {
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }
  } catch {
    // Ignore matchMedia failure
  }
  return false;
}

// ─── Web Haptics Adapter (Vibration + Gamepad Rumble) ────────────────────────
const HAPTIC_MS: Record<'light' | 'medium' | 'heavy', number> = {
  light: 10,
  medium: 22,
  heavy: 42,
};

const HAPTIC_RUMBLE: Record<
  'light' | 'medium' | 'heavy',
  { weak: number; strong: number; ms: number }
> = {
  light: { weak: 0.25, strong: 0.1, ms: 35 },
  medium: { weak: 0.45, strong: 0.3, ms: 60 },
  heavy: { weak: 0.7, strong: 0.65, ms: 95 },
};

class WebHapticsAdapter implements IHapticsAdapter {
  impact(style: 'light' | 'medium' | 'heavy'): void {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(HAPTIC_MS[style]);
      }
    } catch {
      // Ignore vibration failures
    }

    try {
      if (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function') {
        const pads = navigator.getGamepads();
        const cfg = HAPTIC_RUMBLE[style];
        for (const pad of pads) {
          const actuator = (
            pad as unknown as {
              vibrationActuator?: {
                playEffect?: (
                  type: string,
                  params: {
                    duration: number;
                    weakMagnitude: number;
                    strongMagnitude: number;
                  },
                ) => Promise<unknown>;
              };
            } | null
          )?.vibrationActuator;
          if (actuator && typeof actuator.playEffect === 'function') {
            void actuator
              .playEffect('dual-rumble', {
                duration: cfg.ms,
                weakMagnitude: cfg.weak,
                strongMagnitude: cfg.strong,
              })
              .catch(() => undefined);
            break;
          }
        }
      }
    } catch {
      // Ignore gamepad rumble errors
    }
  }
}

// ─── WebPlatformAdapter ──────────────────────────────────────────────────────
interface WakeLockSentinelLike {
  released?: boolean;
  release(): Promise<void>;
}

interface NavigatorWithWakeLock {
  wakeLock?: {
    request(type: 'screen'): Promise<WakeLockSentinelLike>;
  };
}

export class WebPlatformAdapter implements IPlatformAdapter {
  readonly kind: PlatformKind = 'web-pwa';
  readonly storage: IStorageAdapter;
  readonly haptics: IHapticsAdapter;

  private readonly syncStore: SyncKeyValueStore | null;
  private readonly viewportManager: ViewportManager;
  private cachedPrefs: UserPrefs;
  private wakeLockSentinel: WakeLockSentinelLike | null = null;

  constructor(syncStore?: SyncKeyValueStore | null) {
    this.syncStore = syncStore === undefined ? getBrowserLocalStorage() : syncStore;
    this.storage = new WebStorageAdapter(this.syncStore);
    this.haptics = new WebHapticsAdapter();

    this.viewportManager = new ViewportManager({ uiScalePref: 'auto' });
    const initialProfile = this.viewportManager.getProfile();
    const defaultQuality = detectDefaultQualityTier(initialProfile);
    const defaultRenderQuality = detectDefaultRenderQuality(initialProfile);

    this.cachedPrefs = loadUserPrefsFromSyncStore(
      this.syncStore,
      defaultQuality,
      detectPrefersReducedMotion(),
      defaultRenderQuality,
    );
    this.viewportManager.setUiScalePref(this.cachedPrefs.uiScalePref);
  }

  getViewportManager(): ViewportManager {
    return this.viewportManager;
  }

  loadPrefs(): UserPrefs {
    return {
      ...this.cachedPrefs,
      audio: { ...this.cachedPrefs.audio },
    };
  }

  savePrefs(prefs: UserPrefs): void {
    const prevScalePref = this.cachedPrefs.uiScalePref;
    this.cachedPrefs = {
      ...prefs,
      audio: { ...prefs.audio },
    };
    saveUserPrefsToSyncStore(this.syncStore, this.cachedPrefs);
    if (prevScalePref !== this.cachedPrefs.uiScalePref) {
      this.viewportManager.setUiScalePref(this.cachedPrefs.uiScalePref);
    }
  }

  setTouchActive(active: boolean): void {
    this.viewportManager.setTouchActive(active);
  }

  getViewportProfile(): ViewportProfile {
    return this.viewportManager.getProfile();
  }

  onViewportChange(cb: (profile: ViewportProfile) => void): () => void {
    const unsubManager = this.viewportManager.subscribe(cb);

    const handleWindowChange = () => {
      this.viewportManager.refresh(true);
    };

    let mql: MediaQueryList | null = null;
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', handleWindowChange, { passive: true });
      window.addEventListener('orientationchange', handleWindowChange, { passive: true });
      try {
        if (typeof window.matchMedia === 'function') {
          mql = window.matchMedia('(pointer: coarse)');
          mql.addEventListener?.('change', handleWindowChange);
        }
      } catch {
        // Ignore matchMedia listener errors
      }
    }

    return () => {
      unsubManager();
      if (typeof window !== 'undefined') {
        window.removeEventListener('resize', handleWindowChange);
        window.removeEventListener('orientationchange', handleWindowChange);
      }
      try {
        mql?.removeEventListener?.('change', handleWindowChange);
      } catch {
        // Ignore
      }
    };
  }

  async requestWakeLock(): Promise<void> {
    try {
      if (typeof navigator === 'undefined') return;
      const wl = (navigator as unknown as NavigatorWithWakeLock).wakeLock;
      if (!wl || typeof wl.request !== 'function') return;
      if (this.wakeLockSentinel && !this.wakeLockSentinel.released) return;
      this.wakeLockSentinel = await wl.request('screen');
    } catch {
      // WakeLock unavailable or rejected by browser power policy
    }
  }
}

export function createWebPlatformAdapter(): IPlatformAdapter {
  return new WebPlatformAdapter();
}
