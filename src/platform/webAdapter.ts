import type {
  AudioPrefs,
  HudOpacityMode,
  IHapticsAdapter,
  IPlatformAdapter,
  IStorageAdapter,
  PlatformKind,
  QualityTier,
  TrackpadMode,
  UiScalePref,
  UserPrefs,
  ViewportProfile,
} from './types.ts';
import { classifyViewport, detectDefaultQualityTier, readSafeAreaInsets } from './viewport.ts';

export const IDB_NAME = 'hollow-hearth-db';
export const IDB_VERSION = 1;
export const IDB_STORE = 'saves';

export const PREFS_KEY_V3 = 'hollow_hearth_prefs_v3';
export const LEGACY_AUDIO_PREFS_KEY_V2 = 'hollow_hearth_audio_v2';
export const LEGACY_AUDIO_PREFS_KEY_V1 = 'hollow_hearth_audio_v1';
export const LEGACY_QUALITY_PREF_KEY_V2 = 'hollow_hearth_quality_v2';
export const LEGACY_UI_SCALE_PREF_KEY_V2 = 'hollow_hearth_uiscale_v2';
export const LEGACY_TRACKPAD_PREF_KEY_V2 = 'hollow_hearth_trackpad_v2';

export const DEFAULT_AUDIO_PREFS: Readonly<AudioPrefs> = Object.freeze({
  musicMuted: false,
  sfxMuted: false,
  ambienceMuted: false,
  musicVolume: 0.72,
  sfxVolume: 0.8,
  ambienceVolume: 0.65,
});

export interface SyncKeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function clampUnit(val: unknown, fallback: number): number {
  return typeof val === 'number' && Number.isFinite(val)
    ? Math.max(0, Math.min(1, val))
    : fallback;
}

function isValidQuality(v: unknown): v is QualityTier {
  return v === 'desktop-rich' || v === 'mobile-crisp';
}

function isValidUiScale(v: unknown): v is UiScalePref {
  return v === 'auto' || v === '100' || v === '115' || v === '130' || v === '160';
}

function isValidTrackpadMode(v: unknown): v is TrackpadMode {
  return v === 'auto' || v === 'zoom';
}

function isValidHudOpacity(v: unknown): v is HudOpacityMode {
  return v === 'full' || v === 'minimal' || v === 'photo';
}

function getBrowserLocalStorage(): SyncKeyValueStore | null {
  try {
    if (typeof localStorage !== 'undefined' && localStorage) {
      return localStorage;
    }
  } catch {
    // Private browsing or restricted sandbox
  }
  return null;
}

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

function detectCoarsePointer(): boolean {
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(pointer: coarse)').matches;
    }
  } catch {
    // Ignore matchMedia failure
  }
  return false;
}

// ─── Preference Loading & Legacy v1/v2 Migration ─────────────────────────────
export function loadUserPrefsFromSyncStore(
  syncStore: SyncKeyValueStore | null,
  defaultQuality: QualityTier = 'desktop-rich',
  defaultReducedMotion = false,
): UserPrefs {
  const defaults: UserPrefs = {
    qualityTier: defaultQuality,
    uiScalePref: 'auto',
    trackpadMode: 'auto',
    reducedMotion: defaultReducedMotion,
    hudOpacity: 'full',
    audio: { ...DEFAULT_AUDIO_PREFS },
  };

  if (!syncStore) return defaults;

  // 1. Primary Rev 3.0 unified preferences blob
  try {
    const rawV3 = syncStore.getItem(PREFS_KEY_V3);
    if (rawV3) {
      const parsed = JSON.parse(rawV3) as Partial<UserPrefs> & {
        audio?: Partial<AudioPrefs>;
      };
      if (parsed && typeof parsed === 'object') {
        const audioRaw: Partial<AudioPrefs> =
          parsed.audio && typeof parsed.audio === 'object' ? parsed.audio : {};
        return {
          qualityTier: isValidQuality(parsed.qualityTier)
            ? parsed.qualityTier
            : defaults.qualityTier,
          uiScalePref: isValidUiScale(parsed.uiScalePref)
            ? parsed.uiScalePref
            : defaults.uiScalePref,
          trackpadMode: isValidTrackpadMode(parsed.trackpadMode)
            ? parsed.trackpadMode
            : defaults.trackpadMode,
          reducedMotion:
            typeof parsed.reducedMotion === 'boolean'
              ? parsed.reducedMotion
              : defaults.reducedMotion,
          hudOpacity: isValidHudOpacity(parsed.hudOpacity)
            ? parsed.hudOpacity
            : defaults.hudOpacity,
          audio: {
            musicMuted:
              typeof audioRaw.musicMuted === 'boolean'
                ? audioRaw.musicMuted
                : DEFAULT_AUDIO_PREFS.musicMuted,
            sfxMuted:
              typeof audioRaw.sfxMuted === 'boolean'
                ? audioRaw.sfxMuted
                : DEFAULT_AUDIO_PREFS.sfxMuted,
            ambienceMuted:
              typeof audioRaw.ambienceMuted === 'boolean'
                ? audioRaw.ambienceMuted
                : DEFAULT_AUDIO_PREFS.ambienceMuted,
            musicVolume: clampUnit(audioRaw.musicVolume, DEFAULT_AUDIO_PREFS.musicVolume),
            sfxVolume: clampUnit(audioRaw.sfxVolume, DEFAULT_AUDIO_PREFS.sfxVolume),
            ambienceVolume: clampUnit(audioRaw.ambienceVolume, DEFAULT_AUDIO_PREFS.ambienceVolume),
          },
        };
      }
    }
  } catch {
    // Fall through to legacy pref keys
  }

  // 2. Migrate legacy Rev 2.0 / Rev 1.0 pref keys cleanly
  const migrated: UserPrefs = {
    ...defaults,
    audio: { ...DEFAULT_AUDIO_PREFS },
  };

  try {
    const rawQuality = syncStore.getItem(LEGACY_QUALITY_PREF_KEY_V2);
    if (isValidQuality(rawQuality)) migrated.qualityTier = rawQuality;
  } catch {
    // Ignore
  }

  try {
    const rawScale = syncStore.getItem(LEGACY_UI_SCALE_PREF_KEY_V2);
    if (isValidUiScale(rawScale)) migrated.uiScalePref = rawScale;
  } catch {
    // Ignore
  }

  try {
    const rawTrackpad = syncStore.getItem(LEGACY_TRACKPAD_PREF_KEY_V2);
    if (isValidTrackpadMode(rawTrackpad)) migrated.trackpadMode = rawTrackpad;
  } catch {
    // Ignore
  }

  try {
    const rawAudioV2 = syncStore.getItem(LEGACY_AUDIO_PREFS_KEY_V2);
    if (rawAudioV2) {
      const parsed = JSON.parse(rawAudioV2) as Partial<AudioPrefs>;
      if (parsed && typeof parsed === 'object') {
        migrated.audio.musicMuted = Boolean(parsed.musicMuted);
        migrated.audio.sfxMuted = Boolean(parsed.sfxMuted);
        migrated.audio.ambienceMuted = Boolean(parsed.musicMuted && parsed.sfxMuted);
        migrated.audio.musicVolume = clampUnit(
          parsed.musicVolume,
          DEFAULT_AUDIO_PREFS.musicVolume,
        );
        migrated.audio.sfxVolume = clampUnit(parsed.sfxVolume, DEFAULT_AUDIO_PREFS.sfxVolume);
      }
    } else {
      const rawAudioV1 = syncStore.getItem(LEGACY_AUDIO_PREFS_KEY_V1);
      if (rawAudioV1) {
        const parsed = JSON.parse(rawAudioV1) as Partial<AudioPrefs>;
        if (parsed && typeof parsed === 'object') {
          migrated.audio.musicMuted = Boolean(parsed.musicMuted);
          migrated.audio.sfxMuted = Boolean(parsed.sfxMuted);
          migrated.audio.ambienceMuted = Boolean(parsed.musicMuted && parsed.sfxMuted);
        }
      }
    }
  } catch {
    // Ignore
  }

  return migrated;
}

export function saveUserPrefsToSyncStore(
  syncStore: SyncKeyValueStore | null,
  prefs: UserPrefs,
): void {
  if (!syncStore) return;
  try {
    syncStore.setItem(PREFS_KEY_V3, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or security errors
  }
}

// ─── IndexedDB Primary + localStorage Fallback Storage Adapter ───────────────
class WebStorageAdapter implements IStorageAdapter {
  private dbPromise: Promise<IDBDatabase | null> | null = null;
  private readonly fallbackMem = new Map<string, string>();

  constructor(private readonly syncStore: SyncKeyValueStore | null = getBrowserLocalStorage()) {}

  private openDb(): Promise<IDBDatabase | null> {
    if (this.dbPromise) return this.dbPromise;
    if (typeof indexedDB === 'undefined' || !indexedDB) {
      this.dbPromise = Promise.resolve(null);
      return this.dbPromise;
    }

    this.dbPromise = new Promise<IDBDatabase | null>((resolve) => {
      try {
        const req = indexedDB.open(IDB_NAME, IDB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return this.dbPromise;
  }

  private async idbGet(key: string): Promise<string | null> {
    const db = await this.openDb();
    if (!db) return null;
    return new Promise<string | null>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const store = tx.objectStore(IDB_STORE);
        const req = store.get(key);
        req.onsuccess = () => {
          resolve(typeof req.result === 'string' ? req.result : null);
        };
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  private async idbPut(key: string, value: string): Promise<boolean> {
    const db = await this.openDb();
    if (!db) return false;
    return new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        const store = tx.objectStore(IDB_STORE);
        store.put(value, key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  private async idbDelete(key: string): Promise<boolean> {
    const db = await this.openDb();
    if (!db) return false;
    return new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        const store = tx.objectStore(IDB_STORE);
        store.delete(key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  async read(key: string): Promise<string | null> {
    const fromIdb = await this.idbGet(key);
    if (fromIdb !== null) return fromIdb;

    if (this.syncStore) {
      try {
        const fromLs = this.syncStore.getItem(key);
        if (fromLs !== null) return fromLs;
      } catch {
        // Ignore storage error
      }
    }

    return this.fallbackMem.has(key) ? this.fallbackMem.get(key)! : null;
  }

  async write(key: string, value: string): Promise<void> {
    this.fallbackMem.set(key, value);
    const idbOk = await this.idbPut(key, value);

    // Mirror/fallback to localStorage so restricted sessions stay resilient
    let lsOk = false;
    if (this.syncStore) {
      try {
        this.syncStore.setItem(key, value);
        lsOk = true;
      } catch {
        // QuotaExceededError or private mode
      }
    }

    if (!idbOk && !lsOk) {
      // Kept in fallbackMem so active session continues cleanly
    }
  }

  async remove(key: string): Promise<void> {
    this.fallbackMem.delete(key);
    await this.idbDelete(key);
    if (this.syncStore) {
      try {
        this.syncStore.removeItem(key);
      } catch {
        // Ignore
      }
    }
  }

  readLegacySync(key: string): string | null {
    if (this.syncStore) {
      try {
        return this.syncStore.getItem(key);
      } catch {
        return null;
      }
    }
    return this.fallbackMem.has(key) ? this.fallbackMem.get(key)! : null;
  }

  removeLegacySync(key: string): void {
    this.fallbackMem.delete(key);
    if (this.syncStore) {
      try {
        this.syncStore.removeItem(key);
      } catch {
        // Ignore
      }
    }
  }

  async exportToClipboard(text: string): Promise<boolean> {
    try {
      if (
        typeof navigator !== 'undefined' &&
        navigator.clipboard &&
        typeof navigator.clipboard.writeText === 'function'
      ) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Try DOM textarea fallback
    }

    try {
      if (typeof document !== 'undefined' && document.body) {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', 'true');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        ta.style.pointerEvents = 'none';
        document.body.appendChild(ta);
        ta.select();
        const ok = typeof document.execCommand === 'function' && document.execCommand('copy');
        ta.remove();
        return ok;
      }
    } catch {
      // Clipboard unavailable
    }

    return false;
  }
}

export function createMemoryStorageAdapter(): IStorageAdapter {
  const asyncMap = new Map<string, string>();
  const legacyMap = new Map<string, string>();

  return {
    async read(key: string): Promise<string | null> {
      return asyncMap.has(key) ? asyncMap.get(key)! : null;
    },
    async write(key: string, value: string): Promise<void> {
      asyncMap.set(key, value);
    },
    async remove(key: string): Promise<void> {
      asyncMap.delete(key);
    },
    readLegacySync(key: string): string | null {
      return legacyMap.has(key) ? legacyMap.get(key)! : null;
    },
    removeLegacySync(key: string): void {
      legacyMap.delete(key);
    },
    async exportToClipboard(): Promise<boolean> {
      return true;
    },
  };
}

// ─── Web Haptics Adapter (Vibration + Gamepad Rumble) ────────────────────────
const HAPTIC_MS: Record<'light' | 'medium' | 'heavy', number> = {
  light: 10,
  medium: 22,
  heavy: 42,
};

const HAPTIC_RUMBLE: Record<'light' | 'medium' | 'heavy', { weak: number; strong: number; ms: number }> = {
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
  private cachedPrefs: UserPrefs;
  private touchActive = false;
  private wakeLockSentinel: WakeLockSentinelLike | null = null;
  private readonly viewportListeners = new Set<(profile: ViewportProfile) => void>();

  constructor(syncStore?: SyncKeyValueStore | null) {
    this.syncStore = syncStore === undefined ? getBrowserLocalStorage() : syncStore;
    this.storage = new WebStorageAdapter(this.syncStore);
    this.haptics = new WebHapticsAdapter();

    const initialProfile = this.computeViewportProfile('auto');
    const defaultQuality = detectDefaultQualityTier(initialProfile);
    this.cachedPrefs = loadUserPrefsFromSyncStore(
      this.syncStore,
      defaultQuality,
      detectPrefersReducedMotion(),
    );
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
      this.notifyViewportListeners();
    }
  }

  setTouchActive(active: boolean): void {
    if (this.touchActive === active) return;
    this.touchActive = active;
    this.notifyViewportListeners();
  }

  getViewportProfile(): ViewportProfile {
    return this.computeViewportProfile(this.cachedPrefs.uiScalePref);
  }

  onViewportChange(cb: (profile: ViewportProfile) => void): () => void {
    this.viewportListeners.add(cb);

    const handleChange = () => {
      cb(this.getViewportProfile());
    };

    let mql: MediaQueryList | null = null;
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', handleChange);
      window.addEventListener('orientationchange', handleChange);
      try {
        if (typeof window.matchMedia === 'function') {
          mql = window.matchMedia('(pointer: coarse)');
          mql.addEventListener?.('change', handleChange);
        }
      } catch {
        // Ignore matchMedia listener errors
      }
    }

    return () => {
      this.viewportListeners.delete(cb);
      if (typeof window !== 'undefined') {
        window.removeEventListener('resize', handleChange);
        window.removeEventListener('orientationchange', handleChange);
      }
      try {
        mql?.removeEventListener?.('change', handleChange);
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

  private computeViewportProfile(uiScalePref: UiScalePref): ViewportProfile {
    const cssWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const cssHeight = typeof window !== 'undefined' ? window.innerHeight : 800;
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const isCoarsePointer = detectCoarsePointer();

    return classifyViewport({
      cssWidth,
      cssHeight,
      dpr,
      uiScalePref,
      safeArea: readSafeAreaInsets(),
      isCoarsePointer,
      isTouchActive: this.touchActive,
    });
  }

  private notifyViewportListeners(): void {
    const profile = this.getViewportProfile();
    for (const cb of this.viewportListeners) {
      cb(profile);
    }
  }
}

export function createWebPlatformAdapter(): IPlatformAdapter {
  return new WebPlatformAdapter();
}
