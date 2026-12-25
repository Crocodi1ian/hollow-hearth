import type {
  ColorVisionMode,
  DockAlignment,
  FontMode,
  PerformanceMode,
  RenderQualityPreset,
  SoundCaptionLevel,
} from '../core/types.ts';
import {
  DEFAULT_ACCESSIBILITY_PREFS,
  type AccessibilityPrefs,
  type AudioPrefs,
  type HudOpacityMode,
  type IStorageAdapter,
  type QualityTier,
  type TrackpadMode,
  type UiScalePref,
  type UserPrefs,
} from './types.ts';
import { legacyTierToRenderQuality, renderQualityToLegacyTier } from './viewport.ts';

export const IDB_NAME = 'hollow-hearth-db';
export const IDB_VERSION = 1;
export const IDB_STORE = 'saves';

export const PREFS_KEY_V5 = 'hollow_hearth_prefs_v5';
export const PREFS_KEY_V4 = 'hollow_hearth_prefs_v4';
export const PREFS_KEY_V3 = 'hollow_hearth_prefs_v3';
export const LEGACY_AUDIO_PREFS_KEY_V2 = 'hollow_hearth_audio_v2';
export const LEGACY_AUDIO_PREFS_KEY_V1 = 'hollow_hearth_audio_v1';
export const LEGACY_QUALITY_PREF_KEY_V2 = 'hollow_hearth_quality_v2';
export const LEGACY_UI_SCALE_PREF_KEY_V2 = 'hollow_hearth_uiscale_v2';
export const LEGACY_TRACKPAD_PREF_KEY_V2 = 'hollow_hearth_trackpad_v2';

export const MIN_UI_SCALE_PCT = 85;
export const MAX_UI_SCALE_PCT = 160;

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

/**
 * Persisted Rev 5.0 preferences envelope extending frozen `UserPrefs` with
 * non-destructive `userMinimapPref` (preserving player minimap toggle across
 * Desktop <-> Mobile form-factor morphs, solving MORPH-5).
 */
export interface StoredUserPrefsV5 extends UserPrefs {
  userMinimapPref: boolean;
}

function clampUnit(val: unknown, fallback: number): number {
  return typeof val === 'number' && Number.isFinite(val)
    ? Math.max(0, Math.min(1, val))
    : fallback;
}

export function clampUiScalePct(val: unknown, fallback = DEFAULT_ACCESSIBILITY_PREFS.uiScalePct): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(MIN_UI_SCALE_PCT, Math.min(MAX_UI_SCALE_PCT, Math.round(val)));
}

export function isValidQuality(v: unknown): v is QualityTier {
  return v === 'desktop-rich' || v === 'mobile-crisp';
}

export function isValidRenderQuality(v: unknown): v is RenderQualityPreset {
  return v === 'ultra' || v === 'high' || v === 'balanced' || v === 'battery';
}

export function isValidPerformanceMode(v: unknown): v is PerformanceMode {
  return v === 'auto' || v === 'performance' || v === 'quality';
}

export function isValidFontMode(v: unknown): v is FontMode {
  return v === 'storybook' || v === 'hyperlegible';
}

export function isValidColorVisionMode(v: unknown): v is ColorVisionMode {
  return (
    v === 'standard' ||
    v === 'okabe-ito' ||
    v === 'deuteranopia' ||
    v === 'protanopia' ||
    v === 'tritanopia'
  );
}

export function isValidSoundCaptionLevel(v: unknown): v is SoundCaptionLevel {
  return v === 'off' || v === 'essential' || v === 'all';
}

export function isValidDockAlignment(v: unknown): v is DockAlignment {
  return v === 'center' || v === 'left' || v === 'right';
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

export function renderQualityToPerformanceMode(preset: RenderQualityPreset): PerformanceMode {
  if (preset === 'ultra' || preset === 'high') return 'quality';
  if (preset === 'battery') return 'performance';
  return 'auto';
}

export function performanceModeToRenderQuality(mode: PerformanceMode): RenderQualityPreset {
  if (mode === 'quality') return 'high';
  if (mode === 'performance') return 'battery';
  return 'balanced';
}

export function uiScalePrefToPct(pref: UiScalePref): number {
  if (pref === '115') return 115;
  if (pref === '130') return 130;
  if (pref === '160') return 160;
  return 100;
}

export function uiScalePctToPref(pct: number): UiScalePref {
  const clamped = clampUiScalePct(pct);
  if (clamped >= 145) return '160';
  if (clamped >= 123) return '130';
  if (clamped >= 108) return '115';
  return '100';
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

function buildDefaultAccessibilityPrefs(
  defaultReducedMotion: boolean,
  defaultHighContrast: boolean,
): AccessibilityPrefs {
  return {
    ...DEFAULT_ACCESSIBILITY_PREFS,
    highContrast: defaultHighContrast,
    reducedMotion: defaultReducedMotion,
    screenShake: !defaultReducedMotion,
  };
}

function parseAudioPrefs(raw: unknown): AudioPrefs {
  const audioRaw: Partial<AudioPrefs> =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Partial<AudioPrefs>) : {};
  return {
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
  };
}

function parseAccessibilityPrefs(
  raw: unknown,
  fallbackA11y: AccessibilityPrefs,
  legacyReducedMotion?: unknown,
  legacyUiScalePref?: UiScalePref,
): AccessibilityPrefs {
  const a11yRaw: Partial<AccessibilityPrefs> =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Partial<AccessibilityPrefs>)
      : {};

  const reducedMotion =
    typeof a11yRaw.reducedMotion === 'boolean'
      ? a11yRaw.reducedMotion
      : typeof legacyReducedMotion === 'boolean'
        ? legacyReducedMotion
        : fallbackA11y.reducedMotion;

  const fallbackScalePct =
    legacyUiScalePref && legacyUiScalePref !== 'auto'
      ? uiScalePrefToPct(legacyUiScalePref)
      : fallbackA11y.uiScalePct;

  const screenShake =
    typeof a11yRaw.screenShake === 'boolean'
      ? a11yRaw.screenShake
      : typeof a11yRaw.reducedMotion === 'boolean' || typeof legacyReducedMotion === 'boolean'
        ? !reducedMotion
        : fallbackA11y.screenShake;

  return {
    fontMode: isValidFontMode(a11yRaw.fontMode) ? a11yRaw.fontMode : fallbackA11y.fontMode,
    uiScalePct: clampUiScalePct(a11yRaw.uiScalePct, fallbackScalePct),
    colorVisionMode: isValidColorVisionMode(a11yRaw.colorVisionMode)
      ? a11yRaw.colorVisionMode
      : fallbackA11y.colorVisionMode,
    highContrast:
      typeof a11yRaw.highContrast === 'boolean' ? a11yRaw.highContrast : fallbackA11y.highContrast,
    reducedMotion,
    screenShake,
    reduceFlashes:
      typeof a11yRaw.reduceFlashes === 'boolean'
        ? a11yRaw.reduceFlashes
        : fallbackA11y.reduceFlashes,
    soundCaptions: isValidSoundCaptionLevel(a11yRaw.soundCaptions)
      ? a11yRaw.soundCaptions
      : fallbackA11y.soundCaptions,
    spatialSoundRadar:
      typeof a11yRaw.spatialSoundRadar === 'boolean'
        ? a11yRaw.spatialSoundRadar
        : fallbackA11y.spatialSoundRadar,
    dockAlignment: isValidDockAlignment(a11yRaw.dockAlignment)
      ? a11yRaw.dockAlignment
      : fallbackA11y.dockAlignment,
    pauseOnDrawer:
      typeof a11yRaw.pauseOnDrawer === 'boolean'
        ? a11yRaw.pauseOnDrawer
        : fallbackA11y.pauseOnDrawer,
  };
}

function parseUnifiedPrefsBlob(
  raw: string,
  defaults: StoredUserPrefsV5,
  sourceVersion: 3 | 4 | 5,
): StoredUserPrefsV5 | null {
  const parsed = JSON.parse(raw) as Partial<StoredUserPrefsV5> & {
    audio?: Partial<AudioPrefs>;
    a11y?: Partial<AccessibilityPrefs>;
  };
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }

  let renderQuality: RenderQualityPreset;
  let qualityTier: QualityTier;
  let performanceMode: PerformanceMode;

  if (sourceVersion === 5 && isValidPerformanceMode(parsed.performanceMode)) {
    performanceMode = parsed.performanceMode;
    renderQuality = isValidRenderQuality(parsed.renderQuality)
      ? parsed.renderQuality
      : performanceModeToRenderQuality(performanceMode);
    qualityTier = isValidQuality(parsed.qualityTier)
      ? parsed.qualityTier
      : renderQualityToLegacyTier(renderQuality);
  } else if (isValidRenderQuality(parsed.renderQuality)) {
    renderQuality = parsed.renderQuality;
    qualityTier = isValidQuality(parsed.qualityTier)
      ? parsed.qualityTier
      : renderQualityToLegacyTier(renderQuality);
    performanceMode = isValidPerformanceMode(parsed.performanceMode)
      ? parsed.performanceMode
      : renderQualityToPerformanceMode(renderQuality);
  } else if (isValidQuality(parsed.qualityTier)) {
    qualityTier = parsed.qualityTier;
    renderQuality =
      sourceVersion === 3 ? legacyTierToRenderQuality(qualityTier) : defaults.renderQuality;
    performanceMode = isValidPerformanceMode(parsed.performanceMode)
      ? parsed.performanceMode
      : renderQualityToPerformanceMode(renderQuality);
  } else {
    qualityTier = defaults.qualityTier;
    renderQuality = defaults.renderQuality;
    performanceMode = defaults.performanceMode;
  }

  const parsedUiScalePref = isValidUiScale(parsed.uiScalePref) ? parsed.uiScalePref : undefined;
  const a11y = parseAccessibilityPrefs(
    parsed.a11y,
    defaults.a11y,
    parsed.reducedMotion,
    parsedUiScalePref,
  );
  const uiScalePref: UiScalePref =
    parsedUiScalePref ??
    (parsed.a11y && typeof parsed.a11y.uiScalePct === 'number'
      ? uiScalePctToPref(a11y.uiScalePct)
      : defaults.uiScalePref);

  const userMinimapPref =
    typeof parsed.userMinimapPref === 'boolean'
      ? parsed.userMinimapPref
      : defaults.userMinimapPref;

  return {
    performanceMode,
    a11y,
    qualityTier,
    renderQuality,
    uiScalePref,
    trackpadMode: isValidTrackpadMode(parsed.trackpadMode)
      ? parsed.trackpadMode
      : defaults.trackpadMode,
    reducedMotion: a11y.reducedMotion,
    hudOpacity: isValidHudOpacity(parsed.hudOpacity) ? parsed.hudOpacity : defaults.hudOpacity,
    audio: parseAudioPrefs(parsed.audio),
    userMinimapPref,
  };
}

// ─── Preference Loading & Lossless v5 / v4 / v3 / v2 / v1 Migration ──────────
export function loadUserPrefsFromSyncStore(
  syncStore: SyncKeyValueStore | null,
  defaultQuality: QualityTier = 'desktop-rich',
  defaultReducedMotion = false,
  defaultRenderQuality: RenderQualityPreset = legacyTierToRenderQuality(defaultQuality),
  defaultHighContrast = false,
): StoredUserPrefsV5 {
  const defaults: StoredUserPrefsV5 = {
    performanceMode: 'auto',
    a11y: buildDefaultAccessibilityPrefs(defaultReducedMotion, defaultHighContrast),
    qualityTier: defaultQuality,
    renderQuality: defaultRenderQuality,
    uiScalePref: 'auto',
    trackpadMode: 'auto',
    reducedMotion: defaultReducedMotion,
    hudOpacity: 'full',
    audio: { ...DEFAULT_AUDIO_PREFS },
    userMinimapPref: true,
  };

  if (!syncStore) return defaults;

  // 1. Primary Rev 5.0 unified preferences blob
  try {
    const rawV5 = syncStore.getItem(PREFS_KEY_V5);
    if (rawV5) {
      const parsed = parseUnifiedPrefsBlob(rawV5, defaults, 5);
      if (parsed) return parsed;
    }
  } catch {
    // Fall through to Rev 4.0 prefs
  }

  // 2. Lossless migration from Rev 4.0 preferences blob
  try {
    const rawV4 = syncStore.getItem(PREFS_KEY_V4);
    if (rawV4) {
      const parsed = parseUnifiedPrefsBlob(rawV4, defaults, 4);
      if (parsed) return parsed;
    }
  } catch {
    // Fall through to Rev 3.0 prefs
  }

  // 3. Lossless migration from Rev 3.0 preferences blob
  try {
    const rawV3 = syncStore.getItem(PREFS_KEY_V3);
    if (rawV3) {
      const parsed = parseUnifiedPrefsBlob(rawV3, defaults, 3);
      if (parsed) return parsed;
    }
  } catch {
    // Fall through to legacy v2/v1 pref keys
  }

  // 4. Migrate legacy Rev 2.0 / Rev 1.0 pref keys cleanly
  const migrated: StoredUserPrefsV5 = {
    ...defaults,
    a11y: { ...defaults.a11y },
    audio: { ...DEFAULT_AUDIO_PREFS },
  };

  try {
    const rawQuality = syncStore.getItem(LEGACY_QUALITY_PREF_KEY_V2);
    if (isValidQuality(rawQuality)) {
      migrated.qualityTier = rawQuality;
      migrated.renderQuality = legacyTierToRenderQuality(rawQuality);
      migrated.performanceMode = renderQualityToPerformanceMode(migrated.renderQuality);
    }
  } catch {
    // Ignore
  }

  try {
    const rawScale = syncStore.getItem(LEGACY_UI_SCALE_PREF_KEY_V2);
    if (isValidUiScale(rawScale)) {
      migrated.uiScalePref = rawScale;
      if (rawScale !== 'auto') {
        migrated.a11y.uiScalePct = uiScalePrefToPct(rawScale);
      }
    }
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

export function normalizePrefsForSave(
  prefs: UserPrefs & { userMinimapPref?: boolean },
  existingMinimapPref = true,
): StoredUserPrefsV5 {
  const performanceMode: PerformanceMode = isValidPerformanceMode(prefs.performanceMode)
    ? prefs.performanceMode
    : isValidRenderQuality(prefs.renderQuality)
      ? renderQualityToPerformanceMode(prefs.renderQuality)
      : 'auto';

  const renderQuality: RenderQualityPreset = isValidRenderQuality(prefs.renderQuality)
    ? prefs.renderQuality
    : performanceModeToRenderQuality(performanceMode);

  const qualityTier: QualityTier = isValidQuality(prefs.qualityTier)
    ? prefs.qualityTier
    : renderQualityToLegacyTier(renderQuality);

  const rawA11y = prefs.a11y ?? DEFAULT_ACCESSIBILITY_PREFS;
  const reducedMotion =
    typeof rawA11y.reducedMotion === 'boolean'
      ? rawA11y.reducedMotion
      : Boolean(prefs.reducedMotion);
  const uiScalePct = clampUiScalePct(rawA11y.uiScalePct, DEFAULT_ACCESSIBILITY_PREFS.uiScalePct);

  const a11y: AccessibilityPrefs = {
    fontMode: isValidFontMode(rawA11y.fontMode)
      ? rawA11y.fontMode
      : DEFAULT_ACCESSIBILITY_PREFS.fontMode,
    uiScalePct,
    colorVisionMode: isValidColorVisionMode(rawA11y.colorVisionMode)
      ? rawA11y.colorVisionMode
      : DEFAULT_ACCESSIBILITY_PREFS.colorVisionMode,
    highContrast: Boolean(rawA11y.highContrast),
    reducedMotion,
    screenShake:
      typeof rawA11y.screenShake === 'boolean' ? rawA11y.screenShake : !reducedMotion,
    reduceFlashes: Boolean(rawA11y.reduceFlashes),
    soundCaptions: isValidSoundCaptionLevel(rawA11y.soundCaptions)
      ? rawA11y.soundCaptions
      : DEFAULT_ACCESSIBILITY_PREFS.soundCaptions,
    spatialSoundRadar: Boolean(rawA11y.spatialSoundRadar),
    dockAlignment: isValidDockAlignment(rawA11y.dockAlignment)
      ? rawA11y.dockAlignment
      : DEFAULT_ACCESSIBILITY_PREFS.dockAlignment,
    pauseOnDrawer: Boolean(rawA11y.pauseOnDrawer),
  };

  return {
    performanceMode,
    a11y,
    qualityTier,
    renderQuality,
    uiScalePref: isValidUiScale(prefs.uiScalePref) ? prefs.uiScalePref : uiScalePctToPref(uiScalePct),
    trackpadMode: isValidTrackpadMode(prefs.trackpadMode) ? prefs.trackpadMode : 'auto',
    reducedMotion: a11y.reducedMotion,
    hudOpacity: isValidHudOpacity(prefs.hudOpacity) ? prefs.hudOpacity : 'full',
    audio: parseAudioPrefs(prefs.audio),
    userMinimapPref:
      typeof prefs.userMinimapPref === 'boolean' ? prefs.userMinimapPref : existingMinimapPref,
  };
}

export function loadUserMinimapPref(
  syncStore: SyncKeyValueStore | null,
  fallback = true,
): boolean {
  if (!syncStore) return fallback;
  try {
    const rawV5 = syncStore.getItem(PREFS_KEY_V5);
    if (!rawV5) return fallback;
    const parsed = JSON.parse(rawV5) as { userMinimapPref?: unknown };
    if (parsed && typeof parsed === 'object' && typeof parsed.userMinimapPref === 'boolean') {
      return parsed.userMinimapPref;
    }
  } catch {
    // Ignore parse failure
  }
  return fallback;
}

export function saveUserMinimapPref(
  syncStore: SyncKeyValueStore | null,
  open: boolean,
): void {
  if (!syncStore) return;
  const current = loadUserPrefsFromSyncStore(syncStore);
  current.userMinimapPref = Boolean(open);
  saveUserPrefsToSyncStore(syncStore, current);
}

export function saveUserPrefsToSyncStore(
  syncStore: SyncKeyValueStore | null,
  prefs: UserPrefs & { userMinimapPref?: boolean },
): void {
  if (!syncStore) return;
  try {
    const existingMinimapPref = loadUserMinimapPref(syncStore, true);
    const normalized = normalizePrefsForSave(prefs, existingMinimapPref);
    syncStore.setItem(PREFS_KEY_V5, JSON.stringify(normalized));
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
