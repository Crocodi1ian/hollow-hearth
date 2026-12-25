import {
  clampUiScalePct,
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
  loadUserMinimapPref,
  loadUserPrefsFromSyncStore,
  MAX_UI_SCALE_PCT,
  MIN_UI_SCALE_PCT,
  normalizePrefsForSave,
  PREFS_KEY_V3,
  PREFS_KEY_V4,
  PREFS_KEY_V5,
  saveUserMinimapPref,
  saveUserPrefsToSyncStore,
  WebStorageAdapter,
  type StoredUserPrefsV5,
  type SyncKeyValueStore,
} from './storage.ts';
import type {
  ActiveInputModality,
  IHapticsAdapter,
  IPlatformAdapter,
  IStorageAdapter,
  PlatformKind,
  UserPrefs,
  ViewportMetrics,
  ViewportProfile,
} from './types.ts';
import {
  AdaptiveViewportObserver,
  computeViewportProfileFromMetrics,
  detectDefaultQualityTier,
  detectDefaultRenderQuality,
  type AdaptiveViewportObserverOptions,
} from './viewport.ts';

export {
  clampUiScalePct,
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
  loadUserMinimapPref,
  loadUserPrefsFromSyncStore,
  MAX_UI_SCALE_PCT,
  MIN_UI_SCALE_PCT,
  PREFS_KEY_V3,
  PREFS_KEY_V4,
  PREFS_KEY_V5,
  saveUserMinimapPref,
  saveUserPrefsToSyncStore,
  WebStorageAdapter,
  type StoredUserPrefsV5,
  type SyncKeyValueStore,
};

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
  private readonly viewportObserver: AdaptiveViewportObserver;
  private readonly profileListeners = new Set<(profile: ViewportProfile) => void>();
  private readonly unsubInternalObserver: () => void;

  private cachedPrefs: StoredUserPrefsV5;
  private hasExplicitReducedMotionPref = false;
  private hasExplicitHighContrastPref = false;
  private wakeLockSentinel: WakeLockSentinelLike | null = null;

  constructor(
    syncStore?: SyncKeyValueStore | null,
    viewportOptions?: AdaptiveViewportObserverOptions,
  ) {
    this.syncStore = syncStore === undefined ? getBrowserLocalStorage() : syncStore;
    this.storage = new WebStorageAdapter(this.syncStore);
    this.haptics = new WebHapticsAdapter();

    this.viewportObserver = new AdaptiveViewportObserver(viewportOptions);
    const initialMetrics = this.viewportObserver.getMetrics();
    const initialProfile = computeViewportProfileFromMetrics(initialMetrics);
    const defaultQuality = detectDefaultQualityTier(initialProfile);
    const defaultRenderQuality = detectDefaultRenderQuality(initialProfile);

    // Detect if user previously saved an explicit reducedMotion / highContrast preference
    if (this.syncStore) {
      try {
        const rawV5 = this.syncStore.getItem(PREFS_KEY_V5);
        if (rawV5) {
          const parsed = JSON.parse(rawV5) as { a11y?: { reducedMotion?: unknown; highContrast?: unknown } };
          if (typeof parsed?.a11y?.reducedMotion === 'boolean') {
            this.hasExplicitReducedMotionPref = true;
          }
          if (typeof parsed?.a11y?.highContrast === 'boolean') {
            this.hasExplicitHighContrastPref = true;
          }
        }
      } catch {
        // Ignore parse failure
      }
    }

    this.cachedPrefs = loadUserPrefsFromSyncStore(
      this.syncStore,
      defaultQuality,
      initialMetrics.prefersReducedMotion,
      defaultRenderQuality,
      initialMetrics.prefersHighContrast,
    );

    // Keep OS accessibility media changes live-synced when user hasn't explicitly overridden them (A11Y-6)
    this.unsubInternalObserver = this.viewportObserver.subscribe((metrics) => {
      if (!this.hasExplicitReducedMotionPref) {
        this.cachedPrefs.a11y.reducedMotion = metrics.prefersReducedMotion;
        this.cachedPrefs.reducedMotion = metrics.prefersReducedMotion;
      }
      if (!this.hasExplicitHighContrastPref) {
        this.cachedPrefs.a11y.highContrast = metrics.prefersHighContrast;
      }
      if (this.profileListeners.size > 0) {
        const profile = this.deriveProfile(metrics);
        for (const cb of this.profileListeners) {
          cb(profile);
        }
      }
    });
  }

  getViewportObserver(): AdaptiveViewportObserver {
    return this.viewportObserver;
  }

  observeViewportElement(el: Element | null): void {
    this.viewportObserver.observeElement(el);
  }

  loadPrefs(): StoredUserPrefsV5 {
    return {
      ...this.cachedPrefs,
      a11y: { ...this.cachedPrefs.a11y },
      audio: { ...this.cachedPrefs.audio },
    };
  }

  savePrefs(prefs: UserPrefs & { userMinimapPref?: boolean }): void {
    const prevScalePct = this.cachedPrefs.a11y.uiScalePct;
    const prevScalePref = this.cachedPrefs.uiScalePref;

    if (
      prefs.a11y &&
      prefs.a11y.reducedMotion !== this.cachedPrefs.a11y.reducedMotion
    ) {
      this.hasExplicitReducedMotionPref = true;
    }
    if (
      prefs.a11y &&
      prefs.a11y.highContrast !== this.cachedPrefs.a11y.highContrast
    ) {
      this.hasExplicitHighContrastPref = true;
    }

    this.cachedPrefs = normalizePrefsForSave(prefs, this.cachedPrefs.userMinimapPref);
    saveUserPrefsToSyncStore(this.syncStore, this.cachedPrefs);

    if (
      (prevScalePct !== this.cachedPrefs.a11y.uiScalePct ||
        prevScalePref !== this.cachedPrefs.uiScalePref) &&
      this.profileListeners.size > 0
    ) {
      const profile = this.deriveProfile(this.viewportObserver.getMetrics());
      for (const cb of this.profileListeners) {
        cb(profile);
      }
    }
  }

  getUserMinimapPref(): boolean {
    return this.cachedPrefs.userMinimapPref;
  }

  setUserMinimapPref(open: boolean): void {
    this.cachedPrefs.userMinimapPref = Boolean(open);
    saveUserPrefsToSyncStore(this.syncStore, this.cachedPrefs);
  }

  setActiveInput(modality: ActiveInputModality): void {
    this.viewportObserver.setActiveInput(modality);
  }

  setTouchActive(active: boolean): void {
    this.viewportObserver.setTouchActive(active);
  }

  getViewportMetrics(): ViewportMetrics {
    return this.viewportObserver.getMetrics();
  }

  onViewportMetricsChange(cb: (metrics: ViewportMetrics) => void): () => void {
    return this.viewportObserver.subscribe(cb);
  }

  /** @deprecated Transitional Wave 3 compatibility helper; prefer `getViewportMetrics()`. */
  getViewportProfile(): ViewportProfile {
    return this.deriveProfile(this.viewportObserver.getMetrics());
  }

  /** @deprecated Transitional Wave 3 compatibility helper; prefer `onViewportMetricsChange()`. */
  onViewportChange(cb: (profile: ViewportProfile) => void): () => void {
    this.profileListeners.add(cb);
    return () => {
      this.profileListeners.delete(cb);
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

  dispose(): void {
    this.unsubInternalObserver();
    this.viewportObserver.dispose();
    this.profileListeners.clear();
  }

  private deriveProfile(metrics: ViewportMetrics): ViewportProfile {
    return computeViewportProfileFromMetrics(metrics, {
      uiScalePct: this.cachedPrefs.a11y.uiScalePct,
      uiScalePref: this.cachedPrefs.uiScalePref,
    });
  }
}

export function createWebPlatformAdapter(): IPlatformAdapter {
  return new WebPlatformAdapter();
}
