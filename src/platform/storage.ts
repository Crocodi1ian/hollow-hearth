import type { RenderQualityPreset } from '../core/types.ts';
import type {
  AudioPrefs,
  HudOpacityMode,
  IStorageAdapter,
  QualityTier,
  TrackpadMode,
  UiScalePref,
  UserPrefs,
} from './types.ts';
import { legacyTierToRenderQuality, renderQualityToLegacyTier } from './viewport.ts';

export const IDB_NAME = 'hollow-hearth-db';
export const IDB_VERSION = 1;
export const IDB_STORE = 'saves';

export const PREFS_KEY_V4 = 'hollow_hearth_prefs_v4';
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

export function isValidQuality(v: unknown): v is QualityTier {
  return v === 'desktop-rich' || v === 'mobile-crisp';
}

export function isValidRenderQuality(v: unknown): v is RenderQualityPreset {
  return v === 'ultra' || v === 'high' || v === 'balanced' || v === 'battery';
}

export function isValidUiScale(v: unknown): v is UiScalePref {
  return v === 'auto' || v === '100' || v === '115' || v === '130' || v === '160';
}

export function isValidTrackpadMode(v: unknown): v is TrackpadMode {
  return v === 'auto' || v === 'zoom';
}

export function isValidHudOpacity(v: unknown): v is HudOpacityMode {
  return v === 'full' || v === 'minimal' || v === 'photo';
}

export function getBrowserLocalStorage(): SyncKeyValueStore | null {
  try {
    if (typeof localStorage !== 'undefined' && localStorage) {
      return localStorage;
    }
  } catch {
    // Private browsing or restricted sandbox
  }
  return null;
}

function parseUnifiedPrefsBlob(
  raw: string,
  defaults: UserPrefs,
  fallbackRenderQualityFromQualityTier: boolean,
): UserPrefs | null {
  const parsed = JSON.parse(raw) as Partial<UserPrefs> & {
    audio?: Partial<AudioPrefs>;
  };
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }

  const audioRaw: Partial<AudioPrefs> =
    parsed.audio && typeof parsed.audio === 'object' ? parsed.audio : {};

  let renderQuality: RenderQualityPreset;
  let qualityTier: QualityTier;

  if (isValidRenderQuality(parsed.renderQuality)) {
    renderQuality = parsed.renderQuality;
    qualityTier = isValidQuality(parsed.qualityTier)
      ? parsed.qualityTier
      : renderQualityToLegacyTier(renderQuality);
  } else if (isValidQuality(parsed.qualityTier)) {
    qualityTier = parsed.qualityTier;
    renderQuality = fallbackRenderQualityFromQualityTier
      ? legacyTierToRenderQuality(qualityTier)
      : defaults.renderQuality;
  } else {
    qualityTier = defaults.qualityTier;
    renderQuality = defaults.renderQuality;
  }

  return {
    qualityTier,
    renderQuality,
    uiScalePref: isValidUiScale(parsed.uiScalePref) ? parsed.uiScalePref : defaults.uiScalePref,
    trackpadMode: isValidTrackpadMode(parsed.trackpadMode)
      ? parsed.trackpadMode
      : defaults.trackpadMode,
    reducedMotion:
      typeof parsed.reducedMotion === 'boolean' ? parsed.reducedMotion : defaults.reducedMotion,
    hudOpacity: isValidHudOpacity(parsed.hudOpacity) ? parsed.hudOpacity : defaults.hudOpacity,
    audio: {
      musicMuted:
        typeof audioRaw.musicMuted === 'boolean'
          ? audioRaw.musicMuted
          : DEFAULT_AUDIO_PREFS.musicMuted,
      sfxMuted:
        typeof audioRaw.sfxMuted === 'boolean' ? audioRaw.sfxMuted : DEFAULT_AUDIO_PREFS.sfxMuted,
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

// ─── Preference Loading & Legacy v3/v2/v1 Migration ──────────────────────────
export function loadUserPrefsFromSyncStore(
  syncStore: SyncKeyValueStore | null,
  defaultQuality: QualityTier = 'desktop-rich',
  defaultReducedMotion = false,
  defaultRenderQuality: RenderQualityPreset = legacyTierToRenderQuality(defaultQuality),
): UserPrefs {
  const defaults: UserPrefs = {
    qualityTier: defaultQuality,
    renderQuality: defaultRenderQuality,
    uiScalePref: 'auto',
    trackpadMode: 'auto',
    reducedMotion: defaultReducedMotion,
    hudOpacity: 'full',
    audio: { ...DEFAULT_AUDIO_PREFS },
  };

  if (!syncStore) return defaults;

  // 1. Primary Rev 4.0 unified preferences blob
  try {
    const rawV4 = syncStore.getItem(PREFS_KEY_V4);
    if (rawV4) {
      const parsed = parseUnifiedPrefsBlob(rawV4, defaults, false);
      if (parsed) return parsed;
    }
  } catch {
    // Fall through to Rev 3.0 prefs
  }

  // 2. Fallback & upgrade from Rev 3.0 preferences blob (mapping qualityTier -> renderQuality)
  try {
    const rawV3 = syncStore.getItem(PREFS_KEY_V3);
    if (rawV3) {
      const parsed = parseUnifiedPrefsBlob(rawV3, defaults, true);
      if (parsed) return parsed;
    }
  } catch {
    // Fall through to legacy v2/v1 pref keys
  }

  // 3. Migrate legacy Rev 2.0 / Rev 1.0 pref keys cleanly
  const migrated: UserPrefs = {
    ...defaults,
    audio: { ...DEFAULT_AUDIO_PREFS },
  };

  try {
    const rawQuality = syncStore.getItem(LEGACY_QUALITY_PREF_KEY_V2);
    if (isValidQuality(rawQuality)) {
      migrated.qualityTier = rawQuality;
      migrated.renderQuality = legacyTierToRenderQuality(rawQuality);
    }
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
    syncStore.setItem(PREFS_KEY_V4, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or security errors
  }
}

// ─── IndexedDB Primary + localStorage Fallback Storage Adapter ───────────────
export class WebStorageAdapter implements IStorageAdapter {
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
