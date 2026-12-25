import { describe, expect, it, vi } from 'vitest';
import {
  applyRadialDeadzone,
  GAMEPAD_DEADZONE,
  InputManager,
  isInteractiveControl,
  TOUCH_HYSTERESIS_MS,
  type GamepadLike,
  type ResizeObserverCtorLike,
} from '../src/platform/inputManager.ts';
import {
  LEGACY_AUDIO_PREFS_KEY_V1,
  LEGACY_AUDIO_PREFS_KEY_V2,
  LEGACY_QUALITY_PREF_KEY_V2,
  LEGACY_TRACKPAD_PREF_KEY_V2,
  LEGACY_UI_SCALE_PREF_KEY_V2,
  loadUserMinimapPref,
  loadUserPrefsFromSyncStore,
  PREFS_KEY_V3,
  PREFS_KEY_V4,
  PREFS_KEY_V5,
  saveUserMinimapPref,
  saveUserPrefsToSyncStore,
  type SyncKeyValueStore,
} from '../src/platform/storage.ts';
import type {
  ActiveInputModality,
  CameraOrbitDelta,
  InputAction,
  InputCallbacks,
  ViewportMetrics,
  ViewportSegmentRect,
} from '../src/platform/types.ts';
import {
  AdaptiveViewportObserver,
  classifyViewport,
  computeHudInsetX,
  computeViewportProfileFromMetrics,
  detectDefaultRenderQuality,
  legacyTierToRenderQuality,
  MAX_CANVAS_EDGE,
  MAX_CANVAS_PIXELS,
  MAX_COARSE_DPR,
  readSafeAreaInsets,
  renderQualityToLegacyTier,
  TV_4K_HUD_SAFE_WIDTH,
  ULTRAWIDE_HUD_SAFE_WIDTH,
  ViewportManager,
  type MediaQueryListLike,
  type ViewportResizeObserverCtorLike,
  type ViewportWindowLike,
} from '../src/platform/viewport.ts';
import { WebPlatformAdapter } from '../src/platform/webAdapter.ts';

// ─── Minimal Deterministic EventTarget Mock for Headless Node Input Tests ────
class MockEventTarget implements EventTarget {
  private readonly listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();
  rect = { left: 0, top: 0, width: 1280, height: 800, right: 1280, bottom: 800 };
  readonly getBoundingClientRect = vi.fn(() => this.rect);

  addEventListener(type: string, listener: EventListenerOrEventListenerObject | null): void {
    if (!listener) return;
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null): void {
    if (!listener) return;
    this.listeners.get(type)?.delete(listener);
  }

  dispatchEvent(event: Event): boolean {
    const set = this.listeners.get(event.type);
    if (!set) return true;
    for (const listener of Array.from(set)) {
      if (typeof listener === 'function') {
        listener.call(this, event);
      } else {
        listener.handleEvent(event);
      }
    }
    return true;
  }

  emit(type: string, props: Record<string, unknown> = {}): void {
    const ev = {
      type,
      preventDefault() {},
      ...props,
    } as unknown as Event;
    this.dispatchEvent(ev);
  }
}

function createRecordingCallbacks(opts?: { includeOrbit?: boolean; includeLayerToggle?: boolean }) {
  const taps: Array<{ x: number; y: number; isTouch: boolean }> = [];
  const dragTends: Array<{ x: number; y: number }> = [];
  const hovers: Array<{ x: number; y: number }> = [];
  const pans: Array<{ dx: number; dy: number }> = [];
  const flings: Array<{ vx: number; vy: number }> = [];
  const zooms: Array<{ factor: number; x: number; y: number }> = [];
  const orbits: CameraOrbitDelta[] = [];
  const actions: InputAction[] = [];
  const touchChanges: boolean[] = [];
  let layerToggles = 0;
  let audioUnlocks = 0;

  const callbacks: InputCallbacks = {
    onTapWorld(x, y, isTouch) {
      taps.push({ x, y, isTouch });
    },
    onDragTendWorld(x, y) {
      dragTends.push({ x, y });
    },
    onHoverWorld(x, y) {
      hovers.push({ x, y });
    },
    onPanScreen(dx, dy) {
      pans.push({ dx, dy });
    },
    onFlingScreen(vx, vy) {
      flings.push({ vx, vy });
    },
    onZoomAtScreen(factor, x, y) {
      zooms.push({ factor, x, y });
    },
    onAction(action) {
      actions.push(action);
    },
    onTouchActiveChange(active) {
      touchChanges.push(active);
    },
    onFirstGestureUnlockAudio() {
      audioUnlocks++;
    },
  };

  if (opts?.includeOrbit !== false) {
    callbacks.onOrbitDelta = (delta) => {
      orbits.push(delta);
    };
  }
  if (opts?.includeLayerToggle) {
    callbacks.onToggleLayer = () => {
      layerToggles++;
    };
  }

  return {
    callbacks,
    taps,
    dragTends,
    hovers,
    pans,
    flings,
    zooms,
    orbits,
    actions,
    touchChanges,
    getLayerToggles: () => layerToggles,
    getAudioUnlocks: () => audioUnlocks,
  };
}

function createMemorySyncStore(): SyncKeyValueStore & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem(k: string) {
      return map.has(k) ? map.get(k)! : null;
    },
    setItem(k: string, v: string) {
      map.set(k, v);
    },
    removeItem(k: string) {
      map.delete(k);
    },
  };
}

function makeGamepad(
  axes: [number, number, number, number] = [0, 0, 0, 0],
  pressedIndices: readonly number[] = [],
): GamepadLike {
  const pressedSet = new Set(pressedIndices);
  const buttons = Array.from({ length: 16 }, (_, idx) => ({
    pressed: pressedSet.has(idx),
    value: pressedSet.has(idx) ? 1 : 0,
  }));
  return { connected: true, axes, buttons };
}

describe('Multi-OLED 6-Tier Viewport Classifier, RenderQualityPresets & Storage', () => {
  it('classifies all 6 Multi-OLED LayoutTiers with exact UI scales, HUD safe zones & RenderQuality defaults', () => {
    // 1. Desktop Standard (1280x800, 1080p, 1440p)
    const desktop = classifyViewport({ cssWidth: 1280, cssHeight: 800, dpr: 2 });
    expect(desktop.layoutTier).toBe('desktop-standard');
    expect(desktop.isCompact).toBe(false);
    expect(desktop.uiScale).toBe(1.0);
    expect(desktop.hudSafeWidth).toBe(1280);
    expect(computeHudInsetX(desktop)).toBe(12);
    expect(detectDefaultRenderQuality(desktop, 16)).toBe('ultra');
    expect(detectDefaultRenderQuality(desktop, 8)).toBe('high');
    expect(detectDefaultRenderQuality(desktop, 4)).toBe('balanced');
    expect(detectDefaultRenderQuality(desktop, 2)).toBe('battery');

    const desktop1080 = classifyViewport({ cssWidth: 1920, cssHeight: 1080, dpr: 1 });
    expect(desktop1080.layoutTier).toBe('desktop-standard');
    expect(desktop1080.uiScale).toBe(1.1);

    const desktop1440 = classifyViewport({ cssWidth: 2560, cssHeight: 1440, dpr: 1 });
    expect(desktop1440.layoutTier).toBe('desktop-standard');
    expect(desktop1440.uiScale).toBe(1.3);

    // 2. 32:9 Super-Ultrawide OLED (5120x1440) -> 1920px safe zone, 1.3x scale, crisp native 5120x1440
    const ultrawide = classifyViewport({ cssWidth: 5120, cssHeight: 1440, dpr: 1 });
    expect(ultrawide.layoutTier).toBe('ultrawide-32-9');
    expect(ultrawide.uiScale).toBe(1.3);
    expect(ultrawide.hudSafeWidth).toBe(ULTRAWIDE_HUD_SAFE_WIDTH);
    expect(computeHudInsetX(ultrawide)).toBe(1600);
    expect(ultrawide.canvasWidth).toBe(5120);
    expect(ultrawide.canvasHeight).toBe(1440);
    expect(ultrawide.canvasWidth * ultrawide.canvasHeight).toBeLessThanOrEqual(MAX_CANVAS_PIXELS);
    expect(detectDefaultRenderQuality(ultrawide, 12)).toBe('ultra');

    // 3. 4K OLED TV 10-Foot (3840x2160) -> auto 160% UI scale + 3400px overscan safe width
    const tv4k = classifyViewport({ cssWidth: 3840, cssHeight: 2160, dpr: 2 });
    expect(tv4k.layoutTier).toBe('tv-4k-10ft');
    expect(tv4k.uiScale).toBe(1.6);
    expect(tv4k.hudSafeWidth).toBe(TV_4K_HUD_SAFE_WIDTH);
    expect(computeHudInsetX(tv4k)).toBe(220);
    expect(tv4k.canvasWidth).toBeLessThanOrEqual(MAX_CANVAS_EDGE);
    expect(tv4k.canvasWidth * tv4k.canvasHeight).toBeLessThanOrEqual(MAX_CANVAS_PIXELS);
    expect(detectDefaultRenderQuality(tv4k, 8)).toBe('high');

    // 4. Touchscreen Laptop (1440x900 with touch active)
    const touchLaptop = classifyViewport({
      cssWidth: 1440,
      cssHeight: 900,
      dpr: 2,
      isTouchActive: true,
    });
    expect(touchLaptop.layoutTier).toBe('touch-laptop');
    expect(touchLaptop.isCompact).toBe(false);
    expect(touchLaptop.isTouchActive).toBe(true);
    expect(detectDefaultRenderQuality(touchLaptop, 8)).toBe('high');
    expect(detectDefaultRenderQuality(touchLaptop, 4)).toBe('balanced');

    // 5A. Mobile Portrait (412x915, coarse DPR 3 -> capped <= 2.25)
    const mobilePortrait = classifyViewport({
      cssWidth: 412,
      cssHeight: 915,
      dpr: 3,
      isCoarsePointer: true,
      safeArea: { top: 44, right: 0, bottom: 34, left: 0 },
    });
    expect(mobilePortrait.layoutTier).toBe('mobile-portrait');
    expect(mobilePortrait.isCompact).toBe(true);
    expect(mobilePortrait.isCompactLandscape).toBe(false);
    expect(mobilePortrait.uiScale).toBe(1.0);
    expect(mobilePortrait.effectiveDpr).toBeLessThanOrEqual(MAX_COARSE_DPR);
    expect(mobilePortrait.effectiveDpr).toBe(2.25);
    expect(mobilePortrait.safeArea).toEqual({ top: 44, right: 0, bottom: 34, left: 0 });
    expect(detectDefaultRenderQuality(mobilePortrait, 8)).toBe('balanced');
    expect(detectDefaultRenderQuality(mobilePortrait, 4)).toBe('battery');

    // 5B. Mobile Compact Landscape (max-height: 559px)
    const compactLand = classifyViewport({
      cssWidth: 915,
      cssHeight: 412,
      dpr: 3,
      isCoarsePointer: true,
    });
    expect(compactLand.layoutTier).toBe('mobile-compact-landscape');
    expect(compactLand.isCompact).toBe(true);
    expect(compactLand.isCompactLandscape).toBe(true);
    expect(compactLand.uiScale).toBe(1.0);
    expect(compactLand.effectiveDpr).toBeLessThanOrEqual(MAX_COARSE_DPR);

    // Exact 559px vs 560px compact landscape boundary
    expect(classifyViewport({ cssWidth: 900, cssHeight: 559 }).layoutTier).toBe(
      'mobile-compact-landscape',
    );
    expect(classifyViewport({ cssWidth: 900, cssHeight: 560 }).layoutTier).toBe('desktop-standard');

    // Quality tier conversion helpers
    expect(renderQualityToLegacyTier('ultra')).toBe('desktop-rich');
    expect(renderQualityToLegacyTier('high')).toBe('desktop-rich');
    expect(renderQualityToLegacyTier('balanced')).toBe('mobile-crisp');
    expect(renderQualityToLegacyTier('battery')).toBe('mobile-crisp');
    expect(legacyTierToRenderQuality('desktop-rich')).toBe('high');
    expect(legacyTierToRenderQuality('mobile-crisp')).toBe('balanced');
  });

  it('caches safe-area insets in ViewportManager (zero DOM probe churn on repeated reads) and enforces canvas budgets', () => {
    let metrics = { cssWidth: 1440, cssHeight: 900, dpr: 2, isCoarsePointer: false };
    const safeAreaSpy = vi.fn(() => ({ top: 0, right: 0, bottom: 0, left: 0 }));
    const vm = new ViewportManager({
      getMetrics: () => metrics,
      readSafeArea: safeAreaSpy,
    });

    expect(safeAreaSpy).toHaveBeenCalledTimes(1);
    expect(vm.getProfile().layoutTier).toBe('desktop-standard');
    expect(vm.getProfile().cssWidth).toBe(1440);
    expect(vm.getProfile().cssHeight).toBe(900);
    // Repeated reads never re-probe DOM safe area
    expect(safeAreaSpy).toHaveBeenCalledTimes(1);

    const seenTiers: string[] = [];
    const unsub = vm.subscribe((p) => seenTiers.push(p.layoutTier));

    vm.setTouchActive(true);
    expect(vm.getProfile().layoutTier).toBe('touch-laptop');
    expect(safeAreaSpy).toHaveBeenCalledTimes(1);

    metrics = { cssWidth: 3840, cssHeight: 2160, dpr: 2, isCoarsePointer: false };
    vm.refresh(true);
    expect(safeAreaSpy).toHaveBeenCalledTimes(2);
    expect(vm.getProfile().layoutTier).toBe('tv-4k-10ft');
    expect(vm.getRecommendedRenderQuality(12)).toBe('ultra');
    expect(seenTiers).toEqual(['touch-laptop', 'tv-4k-10ft']);
    unsub();

    // Canvas pixel & edge caps on extreme displays
    const ultra8k = classifyViewport({ cssWidth: 7680, cssHeight: 4320, dpr: 2 });
    expect(ultra8k.canvasWidth).toBeLessThanOrEqual(MAX_CANVAS_EDGE);
    expect(ultra8k.canvasHeight).toBeLessThanOrEqual(MAX_CANVAS_EDGE);
    expect(ultra8k.canvasWidth * ultra8k.canvasHeight).toBeLessThanOrEqual(MAX_CANVAS_PIXELS);

    const highDprUltrawide = classifyViewport({ cssWidth: 5120, cssHeight: 1440, dpr: 3 });
    expect(highDprUltrawide.canvasWidth).toBeLessThanOrEqual(MAX_CANVAS_EDGE);
    expect(highDprUltrawide.canvasWidth * highDprUltrawide.canvasHeight).toBeLessThanOrEqual(
      MAX_CANVAS_PIXELS,
    );

    expect(classifyViewport({ cssWidth: 1280, cssHeight: 800, uiScalePref: '160' }).uiScale).toBe(
      1.6,
    );
    expect(classifyViewport({ cssWidth: 412, cssHeight: 915, uiScalePref: '160' }).uiScale).toBe(
      1.6,
    );
    expect(classifyViewport({ cssWidth: 412, cssHeight: 915, uiScalePct: 140 }).uiScale).toBe(
      1.4,
    );
    expect(readSafeAreaInsets(null)).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
  });

  it('persists Rev 4.0 renderQuality prefs and seamlessly migrates Rev 3/v2/v1 user prefs', async () => {
    // 1. Legacy v2 -> v4
    const store = createMemorySyncStore();
    store.setItem(
      LEGACY_AUDIO_PREFS_KEY_V2,
      JSON.stringify({ musicMuted: true, sfxMuted: false, musicVolume: 0.4, sfxVolume: 0.9 }),
    );
    store.setItem(LEGACY_QUALITY_PREF_KEY_V2, 'mobile-crisp');
    store.setItem(LEGACY_UI_SCALE_PREF_KEY_V2, '130');
    store.setItem(LEGACY_TRACKPAD_PREF_KEY_V2, 'zoom');

    const migrated = loadUserPrefsFromSyncStore(store);
    expect(migrated.qualityTier).toBe('mobile-crisp');
    expect(migrated.renderQuality).toBe('balanced');
    expect(migrated.uiScalePref).toBe('130');
    expect(migrated.trackpadMode).toBe('zoom');
    expect(migrated.audio.musicMuted).toBe(true);
    expect(migrated.audio.sfxMuted).toBe(false);
    expect(migrated.audio.musicVolume).toBe(0.4);
    expect(migrated.audio.sfxVolume).toBe(0.9);

    // 2. Legacy v1 -> v4
    const v1Store = createMemorySyncStore();
    v1Store.setItem(
      LEGACY_AUDIO_PREFS_KEY_V1,
      JSON.stringify({ musicMuted: true, sfxMuted: true }),
    );
    const fromV1 = loadUserPrefsFromSyncStore(v1Store, 'desktop-rich', false, 'high');
    expect(fromV1.renderQuality).toBe('high');
    expect(fromV1.audio.musicMuted).toBe(true);
    expect(fromV1.audio.sfxMuted).toBe(true);
    expect(fromV1.audio.ambienceMuted).toBe(true);

    // 3. Existing Rev 3 prefs (without renderQuality) upgrade cleanly with fallback
    const v3Store = createMemorySyncStore();
    v3Store.setItem(
      PREFS_KEY_V3,
      JSON.stringify({
        qualityTier: 'desktop-rich',
        uiScalePref: '115',
        trackpadMode: 'auto',
        reducedMotion: true,
        hudOpacity: 'minimal',
        audio: { musicVolume: 0.5 },
      }),
    );
    const fromV3 = loadUserPrefsFromSyncStore(v3Store);
    expect(fromV3.qualityTier).toBe('desktop-rich');
    expect(fromV3.renderQuality).toBe('high');
    expect(fromV3.uiScalePref).toBe('115');
    expect(fromV3.reducedMotion).toBe(true);
    expect(fromV3.hudOpacity).toBe('minimal');
    expect(fromV3.audio.musicVolume).toBe(0.5);

    // 4. Saving v5 prefs persists AccessibilityPrefs, performanceMode & userMinimapPref cleanly
    migrated.uiScalePref = '160';
    migrated.renderQuality = 'ultra';
    migrated.performanceMode = 'quality';
    migrated.a11y.fontMode = 'hyperlegible';
    migrated.a11y.uiScalePct = 145;
    migrated.a11y.colorVisionMode = 'okabe-ito';
    migrated.a11y.reduceFlashes = true;
    migrated.a11y.soundCaptions = 'all';
    migrated.a11y.spatialSoundRadar = true;
    migrated.a11y.dockAlignment = 'right';
    migrated.a11y.pauseOnDrawer = true;
    migrated.userMinimapPref = false;
    saveUserPrefsToSyncStore(store, migrated);
    expect(store.getItem(PREFS_KEY_V5)).not.toBeNull();
    const reloaded = loadUserPrefsFromSyncStore(store);
    expect(reloaded.uiScalePref).toBe('160');
    expect(reloaded.renderQuality).toBe('ultra');
    expect(reloaded.performanceMode).toBe('quality');
    expect(reloaded.a11y.fontMode).toBe('hyperlegible');
    expect(reloaded.a11y.uiScalePct).toBe(145);
    expect(reloaded.a11y.colorVisionMode).toBe('okabe-ito');
    expect(reloaded.a11y.reduceFlashes).toBe(true);
    expect(reloaded.a11y.soundCaptions).toBe('all');
    expect(reloaded.a11y.spatialSoundRadar).toBe(true);
    expect(reloaded.a11y.dockAlignment).toBe('right');
    expect(reloaded.a11y.pauseOnDrawer).toBe(true);
    expect(reloaded.userMinimapPref).toBe(false);
    expect(loadUserMinimapPref(store)).toBe(false);
    saveUserMinimapPref(store, true);
    expect(loadUserMinimapPref(store)).toBe(true);

    // Migrating V4 renderQuality -> V5 performanceMode losslessly
    const v4OnlyStore = createMemorySyncStore();
    v4OnlyStore.setItem(
      PREFS_KEY_V4,
      JSON.stringify({ renderQuality: 'battery', uiScalePref: '130', reducedMotion: true }),
    );
    const fromV4Battery = loadUserPrefsFromSyncStore(v4OnlyStore);
    expect(fromV4Battery.performanceMode).toBe('performance');
    expect(fromV4Battery.a11y.uiScalePct).toBe(130);
    expect(fromV4Battery.a11y.reducedMotion).toBe(true);
    expect(fromV4Battery.a11y.screenShake).toBe(false);

    // Invalid renderQuality in stored JSON falls back safely
    store.removeItem(PREFS_KEY_V5);
    store.setItem(PREFS_KEY_V4, JSON.stringify({ renderQuality: 'bogus_tier', uiScalePref: '100' }));
    const sanitized = loadUserPrefsFromSyncStore(store, 'desktop-rich', false, 'balanced');
    expect(sanitized.renderQuality).toBe('balanced');
    expect(sanitized.performanceMode).toBe('auto');

    // WebPlatformAdapter works seamlessly in headless Node (sanitized bogus value falls back to host default)
    const adapter = new WebPlatformAdapter(store);
    expect(adapter.kind).toBe('web-pwa');
    expect(adapter.loadPrefs().renderQuality).toBe(
      detectDefaultRenderQuality(adapter.getViewportProfile()),
    );
    // Persisting a valid renderQuality preference restores it verbatim across adapter re-creation
    const nextPrefs = adapter.loadPrefs();
    nextPrefs.renderQuality = 'balanced';
    adapter.savePrefs(nextPrefs);
    expect(new WebPlatformAdapter(store).loadPrefs().renderQuality).toBe('balanced');
    await adapter.storage.write('slot_test', 'hello-rev4');
    expect(await adapter.storage.read('slot_test')).toBe('hello-rev4');
    await adapter.storage.remove('slot_test');
    expect(await adapter.storage.read('slot_test')).toBeNull();
    expect(() => adapter.haptics.impact('medium')).not.toThrow();
    await expect(adapter.requestWakeLock()).resolves.toBeUndefined();
  });
});

describe('Rev 4.0 InputManager: Zero Reflows, 3D Orbit, Layer Toggle, Hotkey Fixes, Touch & Gamepad', () => {
  it('NEVER calls getBoundingClientRect() during pointermove / wheel / pollGamepad and updates cached rect on ResizeObserver & resize', () => {
    const stage = new MockEventTarget();
    const globalWin = new MockEventTarget();
    const rec = createRecordingCallbacks();
    const roHolder: {
      cb: ((entries: ReadonlyArray<{ readonly contentRect?: DOMRectReadOnly }>) => void) | null;
    } = { cb: null };
    const roDisconnect = vi.fn();

    const MockResizeObserver: ResizeObserverCtorLike = class {
      constructor(cb: (entries: ReadonlyArray<{ readonly contentRect?: DOMRectReadOnly }>) => void) {
        roHolder.cb = cb;
      }
      observe(): void {}
      disconnect(): void {
        roDisconnect();
      }
    };

    const mgr = new InputManager(stage as unknown as HTMLElement, rec.callbacks, {
      globalTarget: globalWin,
      resizeObserverCtor: MockResizeObserver,
      getGamepads: () => [makeGamepad([0, 0, 0.5, -0.5], [])],
    });

    // Seeded exactly once during construction
    expect(stage.getBoundingClientRect).toHaveBeenCalledTimes(1);
    expect(mgr.getCachedStageRect()).toEqual({ left: 0, top: 0, width: 1280, height: 800 });

    // Spam 60 pointermove hover events, right-drag orbit, wheel zoom, and 30 gamepad polls
    for (let i = 0; i < 60; i++) {
      stage.emit('pointermove', { pointerType: 'mouse', clientX: 100 + i * 5, clientY: 200 + i });
    }
    stage.emit('pointerdown', { pointerType: 'mouse', button: 2, clientX: 400, clientY: 300 });
    for (let i = 0; i < 10; i++) {
      stage.emit('pointermove', {
        pointerType: 'mouse',
        button: 2,
        clientX: 400 + i * 6,
        clientY: 300 + i * 2,
      });
    }
    stage.emit('pointerup', { pointerType: 'mouse', button: 2, clientX: 460, clientY: 320 });
    stage.emit('wheel', { ctrlKey: false, deltaMode: 1, deltaX: 0, deltaY: -3, clientX: 500, clientY: 300 });
    for (let i = 0; i < 30; i++) {
      mgr.pollGamepad(1 / 60);
    }

    // ZERO layout reflows triggered during the entire hot-path burst!
    expect(stage.getBoundingClientRect).toHaveBeenCalledTimes(1);
    expect(rec.hovers.length).toBe(70);
    expect(rec.orbits.length).toBeGreaterThan(0);

    // ResizeObserver & window resize cleanly update cached rect
    stage.rect = { left: 20, top: 10, width: 1920, height: 1080, right: 1940, bottom: 1090 };
    roHolder.cb?.([]);
    expect(stage.getBoundingClientRect).toHaveBeenCalledTimes(2);
    expect(mgr.getCachedStageRect()).toEqual({ left: 20, top: 10, width: 1920, height: 1080 });
    expect(mgr.clientToStageLocal(120, 60)).toEqual({ sx: 100, sy: 50 });

    stage.rect = { left: 0, top: 0, width: 2560, height: 1440, right: 2560, bottom: 1440 };
    globalWin.emit('resize');
    expect(stage.getBoundingClientRect).toHaveBeenCalledTimes(3);
    expect(mgr.getCachedStageRect().width).toBe(2560);

    mgr.dispose();
    expect(roDisconnect).toHaveBeenCalledTimes(1);
  });

  it('fixes [H] vs [R] bindings and handles 3D orbit keys (Q/E, [/], Shift+A/D, Backspace) + V layer toggle without collisions', () => {
    const stage = new MockEventTarget();
    const globalWin = new MockEventTarget();
    const rec = createRecordingCallbacks({ includeLayerToggle: true });

    const mgr = new InputManager(stage as unknown as HTMLElement, rec.callbacks, {
      globalTarget: globalWin,
    });

    // R / Home / 0 -> reset_camera (never toggle_guide!)
    globalWin.emit('keydown', { key: 'r', code: 'KeyR' });
    globalWin.emit('keydown', { key: 'Home', code: 'Home' });
    globalWin.emit('keydown', { key: '0', code: 'Digit0' });

    // G / H / ? -> toggle_guide (never reset_camera!)
    globalWin.emit('keydown', { key: 'g', code: 'KeyG' });
    globalWin.emit('keydown', { key: 'h', code: 'KeyH' });
    globalWin.emit('keydown', { key: '?', code: 'Slash', shiftKey: true });

    // 3D Orbit Yaw keys + reset_orbit
    globalWin.emit('keydown', { key: 'q', code: 'KeyQ' });
    globalWin.emit('keydown', { key: 'e', code: 'KeyE' });
    globalWin.emit('keydown', { key: '[', code: 'BracketLeft' });
    globalWin.emit('keydown', { key: ']', code: 'BracketRight' });
    globalWin.emit('keydown', { key: 'A', code: 'KeyA', shiftKey: true });
    globalWin.emit('keydown', { key: 'D', code: 'KeyD', shiftKey: true });
    globalWin.emit('keydown', { key: 'ArrowLeft', code: 'ArrowLeft', shiftKey: true });
    globalWin.emit('keydown', { key: 'ArrowRight', code: 'ArrowRight', shiftKey: true });
    globalWin.emit('keydown', { key: 'Backspace', code: 'Backspace' });

    // Normal unshifted A/D still pan
    globalWin.emit('keydown', { key: 'a', code: 'KeyA', shiftKey: false });
    globalWin.emit('keydown', { key: 'd', code: 'KeyD', shiftKey: false });

    // V fires dedicated onToggleLayer without double-firing onAction('toggle_layer')
    globalWin.emit('keydown', { key: 'v', code: 'KeyV' });
    expect(rec.getLayerToggles()).toBe(1);

    expect(rec.actions).toEqual([
      'reset_camera',
      'reset_camera',
      'reset_camera',
      'toggle_guide',
      'toggle_guide',
      'toggle_guide',
      'orbit_left',
      'orbit_right',
      'orbit_left',
      'orbit_right',
      'orbit_left',
      'orbit_right',
      'orbit_left',
      'orbit_right',
      'reset_orbit',
      'pan_left',
      'pan_right',
    ]);

    mgr.dispose();

    // When onToggleLayer is omitted, V falls back to onAction('toggle_layer')
    const recFallback = createRecordingCallbacks({ includeLayerToggle: false });
    const mgrFallback = new InputManager(stage as unknown as HTMLElement, recFallback.callbacks, {
      globalTarget: globalWin,
    });
    globalWin.emit('keydown', { key: 'v', code: 'KeyV' });
    expect(recFallback.actions).toEqual(['toggle_layer']);
    mgrFallback.dispose();
  });

  it('enforces 700ms touch hysteresis, 1-finger tap/pan/paint-tend, 2-finger pinch zoom & 2-finger twist 3D orbit', () => {
    let clockMs = 1000;
    const stage = new MockEventTarget();
    const globalWin = new MockEventTarget();
    const rec = createRecordingCallbacks();

    const mgr = new InputManager(stage as unknown as HTMLElement, rec.callbacks, {
      globalTarget: globalWin,
      now: () => clockMs,
    });

    // 1. Touch switches hybrid mode ON; mouse event within 700ms does NOT flip it back OFF
    globalWin.emit('pointerdown', { pointerType: 'touch' });
    expect(mgr.isTouchActive()).toBe(true);
    expect(rec.touchChanges).toEqual([true]);

    clockMs += 300;
    globalWin.emit('pointermove', { pointerType: 'mouse' });
    expect(mgr.isTouchActive()).toBe(true);

    clockMs += TOUCH_HYSTERESIS_MS + 10;
    globalWin.emit('pointermove', { pointerType: 'mouse' });
    expect(mgr.isTouchActive()).toBe(false);
    expect(rec.touchChanges).toEqual([true, false]);

    // 2. 1-finger tap
    stage.emit('pointerdown', { pointerType: 'touch', pointerId: 1, clientX: 200, clientY: 180 });
    clockMs += 40;
    stage.emit('pointerup', { pointerType: 'touch', pointerId: 1, clientX: 203, clientY: 182 });
    expect(rec.taps).toEqual([{ x: 203, y: 182, isTouch: true }]);

    // 3. 1-finger pan + inertial fling
    stage.emit('pointerdown', { pointerType: 'touch', pointerId: 2, clientX: 300, clientY: 300 });
    clockMs += 16;
    stage.emit('pointermove', { pointerType: 'touch', pointerId: 2, clientX: 330, clientY: 310 });
    clockMs += 16;
    stage.emit('pointermove', { pointerType: 'touch', pointerId: 2, clientX: 360, clientY: 320 });
    stage.emit('pointerup', { pointerType: 'touch', pointerId: 2, clientX: 360, clientY: 320 });
    expect(rec.pans.length).toBeGreaterThanOrEqual(2);
    expect(rec.flings.length).toBe(1);

    // 4. 1-finger hold-drag paint-tend (>= 260ms hold before moving > 14px)
    stage.emit('pointerdown', { pointerType: 'touch', pointerId: 3, clientX: 100, clientY: 100 });
    clockMs += 300;
    stage.emit('pointermove', { pointerType: 'touch', pointerId: 3, clientX: 125, clientY: 100 });
    stage.emit('pointermove', { pointerType: 'touch', pointerId: 3, clientX: 150, clientY: 100 });
    stage.emit('pointerup', { pointerType: 'touch', pointerId: 3, clientX: 150, clientY: 100 });
    expect(rec.dragTends.length).toBeGreaterThanOrEqual(2);

    // 5. Straight 2-finger pinch zoom (zero false twist orbit)
    stage.emit('pointerdown', { pointerType: 'touch', pointerId: 10, clientX: 200, clientY: 200 });
    stage.emit('pointerdown', { pointerType: 'touch', pointerId: 11, clientX: 300, clientY: 200 });
    stage.emit('pointermove', { pointerType: 'touch', pointerId: 11, clientX: 400, clientY: 200 });
    stage.emit('pointerup', { pointerType: 'touch', pointerId: 10, clientX: 200, clientY: 200 });
    stage.emit('pointerup', { pointerType: 'touch', pointerId: 11, clientX: 400, clientY: 200 });
    expect(rec.zooms.length).toBe(1);
    expect(rec.zooms[0].factor).toBeCloseTo(2.0, 2);
    expect(rec.orbits.length).toBe(0);

    // 6. 2-finger twist rotation emits 3D orbital yaw delta
    stage.emit('pointerdown', { pointerType: 'touch', pointerId: 20, clientX: 200, clientY: 200 });
    stage.emit('pointerdown', { pointerType: 'touch', pointerId: 21, clientX: 300, clientY: 200 });
    // Rotate finger 21 around finger 20 by ~45 deg
    stage.emit('pointermove', { pointerType: 'touch', pointerId: 21, clientX: 271, clientY: 271 });
    stage.emit('pointerup', { pointerType: 'touch', pointerId: 20, clientX: 200, clientY: 200 });
    stage.emit('pointerup', { pointerType: 'touch', pointerId: 21, clientX: 271, clientY: 271 });
    expect(rec.orbits.length).toBe(1);
    expect(rec.orbits[0].yawRad).toBeGreaterThan(0.5);

    mgr.dispose();
  });

  it('handles right-drag 3D orbit, right-click tap cancel, middle-drag pan, trackpad modes, and keyboard input guards', () => {
    const stage = new MockEventTarget();
    const globalWin = new MockEventTarget();
    const rec = createRecordingCallbacks();

    const mgr = new InputManager(stage as unknown as HTMLElement, rec.callbacks, {
      globalTarget: globalWin,
      trackpadMode: 'auto',
    });

    // Right-click tap (<= 8px) -> cancel (not orbit)
    stage.emit('pointerdown', { pointerType: 'mouse', button: 2, clientX: 200, clientY: 200 });
    stage.emit('pointermove', { pointerType: 'mouse', button: 2, clientX: 203, clientY: 202 });
    stage.emit('pointerup', { pointerType: 'mouse', button: 2, clientX: 203, clientY: 202 });
    expect(rec.actions).toEqual(['cancel']);
    expect(rec.orbits.length).toBe(0);

    // Right-drag (> 8px) -> smooth 3D orbital yaw/pitch
    stage.emit('pointerdown', { pointerType: 'mouse', button: 2, clientX: 200, clientY: 200 });
    stage.emit('pointermove', { pointerType: 'mouse', button: 2, clientX: 240, clientY: 210 });
    stage.emit('pointerup', { pointerType: 'mouse', button: 2, clientX: 240, clientY: 210 });
    expect(rec.orbits.length).toBe(1);
    expect(rec.orbits[0].yawRad).toBeLessThan(0);
    expect(rec.orbits[0].pitchRad).toBeGreaterThan(0);

    // Middle-drag -> camera pan
    stage.emit('pointerdown', { pointerType: 'mouse', button: 1, clientX: 300, clientY: 300 });
    stage.emit('pointermove', { pointerType: 'mouse', button: 1, clientX: 330, clientY: 315 });
    stage.emit('pointerup', { pointerType: 'mouse', button: 1, clientX: 330, clientY: 315 });
    expect(rec.pans).toEqual([{ dx: 30, dy: 15 }]);

    // Trackpad ctrlKey pinch zooms at cursor
    stage.emit('wheel', { ctrlKey: true, deltaMode: 0, deltaX: 0, deltaY: -20, clientX: 400, clientY: 300 });
    expect(rec.zooms.length).toBe(1);
    expect(rec.zooms[0].factor).toBeGreaterThan(1);

    // Trackpad 2-finger smooth pan in 'auto' mode
    stage.emit('wheel', { ctrlKey: false, deltaMode: 0, deltaX: 12, deltaY: -8, clientX: 400, clientY: 300 });
    expect(rec.pans.at(-1)).toEqual({ dx: -12, dy: 8 });

    // Switching trackpad mode to 'zoom' makes smooth scroll zoom directly
    mgr.setTrackpadMode('zoom');
    stage.emit('wheel', { ctrlKey: false, deltaMode: 0, deltaX: 0, deltaY: -20, clientX: 400, clientY: 300 });
    expect(rec.zooms.length).toBe(2);

    // Keyboard hotkeys + Space pause + input-element guard
    globalWin.emit('keydown', { key: 'b', code: 'KeyB' });
    globalWin.emit('keydown', { key: 't', code: 'KeyT' });
    globalWin.emit('keydown', { key: 'n', code: 'KeyN' });
    globalWin.emit('keydown', { key: ' ', code: 'Space' });
    globalWin.emit('keyup', { key: ' ', code: 'Space' });
    // Ignored when focused on an INPUT element (except Escape)
    globalWin.emit('keydown', { key: 'b', code: 'KeyB', target: { tagName: 'INPUT' } });
    globalWin.emit('keydown', { key: 'Escape', code: 'Escape', target: { tagName: 'INPUT' } });

    expect(rec.actions).toEqual([
      'cancel',
      'toggle_build',
      'toggle_town',
      'ring_dusk',
      'toggle_pause',
      'cancel',
    ]);

    mgr.dispose();
  });

  it('polls Gamepad API with 0.15 radial deadzones, L-stick pan, R-stick orbit+zoom, LB/RB orbit, LB+RB layer toggle & D-pad focus', () => {
    expect(applyRadialDeadzone(0.1, 0.08, GAMEPAD_DEADZONE)).toEqual({ x: 0, y: 0 });
    const outer = applyRadialDeadzone(1, 0, GAMEPAD_DEADZONE);
    expect(outer.x).toBeCloseTo(1, 4);
    expect(outer.y).toBe(0);
    const mid = applyRadialDeadzone(0.575, 0, GAMEPAD_DEADZONE);
    expect(mid.x).toBeCloseTo(0.5, 4);

    const stage = new MockEventTarget();
    const globalWin = new MockEventTarget();
    const rec = createRecordingCallbacks({ includeLayerToggle: true });
    let currentPad: GamepadLike | null = makeGamepad([0.09, -0.09, 0.05, 0.11], []);

    const mgr = new InputManager(stage as unknown as HTMLElement, rec.callbacks, {
      globalTarget: globalWin,
      getGamepads: () => [currentPad],
    });

    // Inside 0.15 deadzone -> zero pan, zero zoom, zero orbit
    mgr.pollGamepad(1 / 60);
    expect(rec.pans.length).toBe(0);
    expect(rec.zooms.length).toBe(0);
    expect(rec.orbits.length).toBe(0);

    // L-stick right (+0.8) pans; R-stick right (+0.7) orbits; R-stick up (-0.8) zooms IN
    currentPad = makeGamepad([0.8, 0, 0.7, -0.8], []);
    mgr.pollGamepad(0.1);
    expect(rec.pans.length).toBe(1);
    expect(rec.pans[0].dx).toBeLessThan(0);
    expect(rec.orbits.length).toBe(1);
    expect(rec.orbits[0].yawRad).toBeLessThan(0);
    expect(rec.zooms.length).toBe(1);
    expect(rec.zooms[0].factor).toBeGreaterThan(1);

    // World-mode A button -> 'primary_act' (rising edge only)
    currentPad = makeGamepad([0, 0, 0, 0], [0]);
    mgr.pollGamepad(1 / 60);
    mgr.pollGamepad(1 / 60);
    expect(rec.actions).toEqual(['primary_act']);

    // D-pad Down enters focus mode -> A confirms UI focus ('focus_confirm') -> B cancels back to world
    currentPad = makeGamepad([0, 0, 0, 0], [13]);
    mgr.pollGamepad(1 / 60);
    currentPad = makeGamepad([0, 0, 0, 0], [0]);
    mgr.pollGamepad(1 / 60);
    currentPad = makeGamepad([0, 0, 0, 0], [1]);
    mgr.pollGamepad(1 / 60);

    // Solo LB (4) -> orbit_left, then release, then solo RB (5) -> orbit_right
    currentPad = makeGamepad([0, 0, 0, 0], [4]);
    mgr.pollGamepad(1 / 60);
    currentPad = makeGamepad([0, 0, 0, 0], []);
    mgr.pollGamepad(1 / 60);
    currentPad = makeGamepad([0, 0, 0, 0], [5]);
    mgr.pollGamepad(1 / 60);
    currentPad = makeGamepad([0, 0, 0, 0], []);
    mgr.pollGamepad(1 / 60);

    // Simultaneous LB+RB chord -> fires onToggleLayer cleanly WITHOUT firing orbit_left/orbit_right!
    currentPad = makeGamepad([0, 0, 0, 0], [4, 5]);
    mgr.pollGamepad(1 / 60);
    expect(rec.getLayerToggles()).toBe(1);

    // Release & test X / Y / Select / Start / L3 / R3 rising edges
    currentPad = makeGamepad([0, 0, 0, 0], []);
    mgr.pollGamepad(1 / 60);
    currentPad = makeGamepad([0, 0, 0, 0], [2, 3, 8, 9, 10, 11]);
    mgr.pollGamepad(1 / 60);

    expect(rec.actions).toEqual([
      'primary_act',
      'focus_down',
      'focus_confirm',
      'cancel',
      'orbit_left',
      'orbit_right',
      'toggle_build',
      'toggle_town',
      'toggle_minimap',
      'toggle_pause',
      'reset_camera',
      'ring_dusk',
    ]);

    mgr.dispose();
  });
});

// ─── Rev 5.0 AdaptiveViewportObserver, Foldable Segments & A11Y-1/A11Y-2 Tests
describe('Rev 5.0 Continuous AdaptiveViewportObserver, Foldables, Modality & WCAG A11Y-1/A11Y-2 Input Guards', () => {
  function createMockMediaEnv() {
    const queries = new Map<
      string,
      { matches: boolean; listeners: Set<() => void>; mql: MediaQueryListLike }
    >();

    const getOrCreate = (query: string) => {
      let entry = queries.get(query);
      if (!entry) {
        const listeners = new Set<() => void>();
        const state = {
          matches: query === '(hover: hover)',
          listeners,
          mql: {
            get matches() {
              return state.matches;
            },
            addEventListener(_type: 'change', fn: () => void) {
              listeners.add(fn);
            },
            removeEventListener(_type: 'change', fn: () => void) {
              listeners.delete(fn);
            },
          } as MediaQueryListLike,
        };
        entry = state;
        queries.set(query, entry);
      }
      return entry;
    };

    const setMatch = (query: string, matches: boolean) => {
      const entry = getOrCreate(query);
      entry.matches = matches;
      for (const fn of Array.from(entry.listeners)) fn();
    };

    return {
      matchMedia: (q: string) => getOrCreate(q).mql,
      setMatch,
    };
  }

  it('tracks live ResizeObserver morphing, visualViewport keyboard shrink, foldable book/tabletop segments & reactive prefersReducedMotion', () => {
    const media = createMockMediaEnv();
    const winListeners = new Map<string, Set<() => void>>();
    const vvListeners = new Map<string, Set<() => void>>();

    let innerWidth = 1440;
    let innerHeight = 900;
    let dpr = 2;
    let vvWidth = 1440;
    let vvHeight = 900;
    let segments: ViewportSegmentRect[] = [{ left: 0, top: 0, width: 1440, height: 900 }];
    let clockMs = 1000;

    const mockWin: ViewportWindowLike = {
      get innerWidth() {
        return innerWidth;
      },
      get innerHeight() {
        return innerHeight;
      },
      get devicePixelRatio() {
        return dpr;
      },
      visualViewport: {
        get width() {
          return vvWidth;
        },
        get height() {
          return vvHeight;
        },
        get scale() {
          return 1;
        },
        addEventListener(type, fn) {
          let set = vvListeners.get(type);
          if (!set) {
            set = new Set();
            vvListeners.set(type, set);
          }
          set.add(fn);
        },
        removeEventListener(type, fn) {
          vvListeners.get(type)?.delete(fn);
        },
      },
      viewport: {
        get segments() {
          return segments;
        },
      },
      matchMedia: media.matchMedia,
      addEventListener(type, fn) {
        let set = winListeners.get(type);
        if (!set) {
          set = new Set();
          winListeners.set(type, set);
        }
        set.add(fn);
      },
      removeEventListener(type, fn) {
        winListeners.get(type)?.delete(fn);
      },
    };

    const emitWin = (type: string) => {
      for (const fn of Array.from(winListeners.get(type) ?? [])) fn();
    };
    const emitVV = (type: string) => {
      for (const fn of Array.from(vvListeners.get(type) ?? [])) fn();
    };

    const roHolder: {
      cb:
        | ((
            entries: ReadonlyArray<{ readonly contentRect?: { width: number; height: number } }>,
          ) => void)
        | null;
    } = { cb: null };
    const MockRO: ViewportResizeObserverCtorLike = class {
      constructor(
        cb: (
          entries: ReadonlyArray<{ readonly contentRect?: { width: number; height: number } }>,
        ) => void,
      ) {
        roHolder.cb = cb;
      }
      observe(): void {}
      disconnect(): void {}
    };

    const seen: ViewportMetrics[] = [];
    const fakeEl = {} as Element;
    const observer = new AdaptiveViewportObserver({
      targetEl: fakeEl,
      win: mockWin,
      resizeObserverCtor: MockRO,
      readSafeArea: () => ({ top: 44, right: 0, bottom: 24, left: 0 }),
      now: () => clockMs,
    });
    const unsub = observer.subscribe((m) => seen.push(m));

    // Initial desktop metrics
    expect(observer.getMetrics().inlineSize).toBe(1440);
    expect(observer.getMetrics().blockSize).toBe(900);
    expect(observer.getMetrics().foldPosture).toBe('flat');
    expect(observer.getMetrics().hingeRect).toBeNull();
    expect(observer.getMetrics().canHover).toBe(true);
    expect(observer.getMetrics().prefersReducedMotion).toBe(false);
    expect(observer.getMetrics().safeArea).toEqual({ top: 44, right: 0, bottom: 24, left: 0 });

    // 1. Live ResizeObserver morph -> Pixel 11 Pro Portrait (412x915)
    innerWidth = 412;
    innerHeight = 915;
    vvWidth = 412;
    vvHeight = 915;
    dpr = 2.625;
    segments = [{ left: 0, top: 0, width: 412, height: 915 }];
    roHolder.cb?.([{ contentRect: { width: 412, height: 915 } }]);
    expect(observer.getMetrics().inlineSize).toBe(412);
    expect(observer.getMetrics().blockSize).toBe(915);
    expect(observer.getMetrics().aspectRatio).toBeCloseTo(412 / 915, 4);

    // 2. Android soft keyboard opens -> visualViewport shrinks blockSize smoothly!
    vvHeight = 520;
    emitVV('resize');
    expect(observer.getMetrics().blockSize).toBe(520);

    // 3. Foldable unfolded into BOOK posture (2 horizontal segments with 24px hinge crease!)
    innerWidth = 884;
    innerHeight = 1104;
    vvWidth = 884;
    vvHeight = 1104;
    segments = [
      { left: 0, top: 0, width: 430, height: 1104 },
      { left: 454, top: 0, width: 430, height: 1104 },
    ];
    emitWin('resize');
    expect(observer.getMetrics().foldPosture).toBe('book');
    expect(observer.getMetrics().segments).toHaveLength(2);
    expect(observer.getMetrics().hingeRect).toEqual({
      left: 430,
      top: 0,
      width: 24,
      height: 1104,
    });

    // 4. Foldable bent into TABLETOP posture (2 vertical segments with 16px horizontal hinge!)
    innerWidth = 1104;
    innerHeight = 884;
    vvWidth = 1104;
    vvHeight = 884;
    segments = [
      { left: 0, top: 0, width: 1104, height: 434 },
      { left: 0, top: 450, width: 1104, height: 434 },
    ];
    emitWin('orientationchange');
    expect(observer.getMetrics().foldPosture).toBe('tabletop');
    expect(observer.getMetrics().hingeRect).toEqual({
      left: 0,
      top: 434,
      width: 1104,
      height: 16,
    });

    // 5. Reactive OS prefers-reduced-motion & prefers-contrast flip live mid-session!
    media.setMatch('(prefers-reduced-motion: reduce)', true);
    expect(observer.getMetrics().prefersReducedMotion).toBe(true);
    media.setMatch('(prefers-contrast: more)', true);
    expect(observer.getMetrics().prefersHighContrast).toBe(true);
    media.setMatch('(pointer: coarse)', true);
    expect(observer.getMetrics().pointerCoarse).toBe(true);
    expect(observer.getMetrics().anyPointerCoarse).toBe(true);

    // 6. Live setActiveInput modality tracking with 700ms touch hysteresis
    observer.setActiveInput('touch');
    expect(observer.getMetrics().activeInput).toBe('touch');
    clockMs += 300;
    observer.setActiveInput('mouse');
    expect(observer.getMetrics().activeInput).toBe('touch'); // held by hysteresis
    clockMs += 500;
    observer.setActiveInput('mouse');
    expect(observer.getMetrics().activeInput).toBe('mouse');
    observer.setActiveInput('keyboard');
    expect(observer.getMetrics().activeInput).toBe('keyboard');
    observer.setActiveInput('gamepad');
    expect(observer.getMetrics().activeInput).toBe('gamepad');

    // 7. Derived transitional profile carries live metrics & allows continuous 85..160% scale on any screen!
    const derived = computeViewportProfileFromMetrics(observer.getMetrics(), { uiScalePct: 145 });
    expect(derived.uiScale).toBeCloseTo(1.45, 3);
    expect(derived.metrics).toBe(observer.getMetrics());
    expect(seen.length).toBeGreaterThanOrEqual(8);

    unsub();
    observer.dispose();

    // 8. WebPlatformAdapter exposes getViewportMetrics() + onViewportMetricsChange() & live reducedMotion sync!
    const syncStore = createMemorySyncStore();
    media.setMatch('(prefers-reduced-motion: reduce)', false);
    const adapter = new WebPlatformAdapter(syncStore, { win: mockWin });
    const receivedMetrics: ViewportMetrics[] = [];
    const unsubAdapter = adapter.onViewportMetricsChange((m) => receivedMetrics.push(m));
    expect(adapter.getViewportMetrics().prefersReducedMotion).toBe(false);
    expect(adapter.loadPrefs().a11y.reducedMotion).toBe(false);

    media.setMatch('(prefers-reduced-motion: reduce)', true);
    expect(adapter.getViewportMetrics().prefersReducedMotion).toBe(true);
    expect(adapter.loadPrefs().a11y.reducedMotion).toBe(true);
    expect(receivedMetrics.length).toBeGreaterThanOrEqual(1);

    unsubAdapter();
    adapter.dispose();
  });

  it('FIXES A11Y-1 & A11Y-2: Space and Enter on focused interactive controls NEVER pause sim or click 3D canvas, while Escape closes overlays', () => {
    const stage = new MockEventTarget();
    const globalWin = new MockEventTarget();
    const rec = createRecordingCallbacks();
    const modalities: ActiveInputModality[] = [];
    rec.callbacks.onInputModalityChange = (m) => modalities.push(m);

    const observerSetCalls: ActiveInputModality[] = [];
    const mgr = new InputManager(stage as unknown as HTMLElement, rec.callbacks, {
      globalTarget: globalWin,
      viewportObserver: {
        setActiveInput(m) {
          observerSetCalls.push(m);
        },
      },
    });

    const interactiveTargets = [
      { tagName: 'BUTTON' },
      { tagName: 'SPAN', parentElement: { tagName: 'BUTTON' } },
      { tagName: 'A', href: '#guide' },
      { tagName: 'INPUT' },
      { tagName: 'SELECT' },
      { tagName: 'TEXTAREA' },
      { tagName: 'SUMMARY' },
      { tagName: 'DIV', role: 'button' },
      { tagName: 'DIV', role: 'tab' },
      { tagName: 'DIV', role: 'menuitem' },
      { tagName: 'DIV', role: 'switch' },
      { tagName: 'DIV', role: 'slider' },
      { tagName: 'DIV', getAttribute: (k: string) => (k === 'contenteditable' ? 'true' : null) },
      {
        tagName: 'DIV',
        tabIndex: 0,
        parentElement: { tagName: 'DIV', role: 'dialog' },
      },
    ];

    for (const target of interactiveTargets) {
      expect(isInteractiveControl(target as unknown as EventTarget)).toBe(true);

      const spacePrevent = vi.fn();
      globalWin.emit('keydown', {
        key: ' ',
        code: 'Space',
        target,
        preventDefault: spacePrevent,
      });
      globalWin.emit('keyup', {
        key: ' ',
        code: 'Space',
        target,
      });
      expect(spacePrevent).not.toHaveBeenCalled();

      const enterPrevent = vi.fn();
      globalWin.emit('keydown', {
        key: 'Enter',
        code: 'Enter',
        target,
        preventDefault: enterPrevent,
      });
      expect(enterPrevent).not.toHaveBeenCalled();
    }

    // Zero toggle_pause, primary_act, or reticle_act actions fired on ANY interactive control!
    expect(rec.actions).toEqual([]);

    // Escape ALWAYS cleanly fires 'cancel' even when focused on a button, select, input, or dialog!
    globalWin.emit('keydown', { key: 'Escape', code: 'Escape', target: { tagName: 'BUTTON' } });
    globalWin.emit('keydown', { key: 'Escape', code: 'Escape', target: { tagName: 'SELECT' } });
    globalWin.emit('keydown', {
      key: 'Escape',
      code: 'Escape',
      target: { tagName: 'DIV', tabIndex: 0, parentElement: { tagName: 'DIV', role: 'dialog' } },
    });
    expect(rec.actions).toEqual(['cancel', 'cancel', 'cancel']);

    // When canvas/stage or body owns focus, Space pauses & Enter acts cleanly!
    const canvasTarget = { tagName: 'CANVAS' };
    expect(isInteractiveControl(canvasTarget as unknown as EventTarget)).toBe(false);
    globalWin.emit('keydown', { key: ' ', code: 'Space', target: canvasTarget });
    globalWin.emit('keyup', { key: ' ', code: 'Space', target: canvasTarget });
    globalWin.emit('keydown', { key: 'Enter', code: 'Enter', target: canvasTarget });

    // Keyboard 3D World Reticle: Alt+W enters reticle mode, arrows/WASD step tiles, Enter fires reticle_act, Escape exits!
    globalWin.emit('keydown', { key: 'w', code: 'KeyW', altKey: true, target: canvasTarget });
    expect(mgr.isReticleActive()).toBe(true);
    globalWin.emit('keydown', { key: 'ArrowUp', code: 'ArrowUp', target: canvasTarget });
    globalWin.emit('keydown', { key: 'd', code: 'KeyD', target: canvasTarget });
    globalWin.emit('keydown', { key: 'Enter', code: 'Enter', target: canvasTarget });
    // Even while reticle is active, focusing a HUD button + Enter MUST NOT fire reticle_act!
    globalWin.emit('keydown', { key: 'Enter', code: 'Enter', target: { tagName: 'BUTTON' } });
    globalWin.emit('keydown', { key: 'Escape', code: 'Escape', target: canvasTarget });
    expect(mgr.isReticleActive()).toBe(false);

    expect(rec.actions).toEqual([
      'cancel',
      'cancel',
      'cancel',
      'toggle_pause',
      'primary_act',
      'toggle_reticle',
      'reticle_up',
      'reticle_right',
      'reticle_act',
      'cancel',
    ]);

    // Modality notifications reached both onInputModalityChange and AdaptiveViewportObserver!
    expect(modalities).toContain('keyboard');
    expect(observerSetCalls).toContain('keyboard');

    mgr.dispose();
  });
});
