import type {
  ActiveInputModality,
  FoldPosture,
  RenderQualityPreset,
} from '../core/types.ts';
import type {
  LayoutTier,
  QualityTier,
  SafeAreaInsets,
  UiScalePref,
  ViewportMetrics,
  ViewportProfile,
  ViewportSegmentRect,
} from './types.ts';

export const MAX_CANVAS_EDGE = 5120;
export const MAX_CANVAS_PIXELS = 8_500_000;
export const MAX_FINE_DPR = 3;
export const MAX_COARSE_DPR = 2.25;

export const ULTRAWIDE_HUD_SAFE_WIDTH = 1920;
export const TV_4K_HUD_SAFE_WIDTH = 3400;
export const COMPACT_MAX_WIDTH = 899;
export const COMPACT_LANDSCAPE_MAX_HEIGHT = 559;
export const VIEWPORT_TOUCH_HYSTERESIS_MS = 700;

export const ZERO_SAFE_AREA: SafeAreaInsets = Object.freeze({
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
});

export interface ViewportClassifyInput {
  readonly cssWidth: number;
  readonly cssHeight: number;
  readonly dpr?: number;
  readonly uiScalePref?: UiScalePref;
  readonly uiScalePct?: number;
  readonly safeArea?: SafeAreaInsets;
  readonly isCoarsePointer?: boolean;
  readonly isTouchActive?: boolean;
}

export interface MediaQueryListLike {
  readonly matches: boolean;
  addEventListener?(type: 'change', listener: () => void): void;
  removeEventListener?(type: 'change', listener: () => void): void;
  addListener?(listener: () => void): void;
  removeListener?(listener: () => void): void;
}

export interface VisualViewportLike {
  readonly width: number;
  readonly height: number;
  readonly scale?: number;
  readonly offsetLeft?: number;
  readonly offsetTop?: number;
  addEventListener?(
    type: 'resize' | 'scroll',
    listener: () => void,
    options?: AddEventListenerOptions | boolean,
  ): void;
  removeEventListener?(type: 'resize' | 'scroll', listener: () => void): void;
}

export interface ViewportApiLike {
  readonly segments?: readonly ViewportSegmentRect[] | null;
}

export interface ViewportWindowLike {
  readonly innerWidth: number;
  readonly innerHeight: number;
  readonly devicePixelRatio?: number;
  readonly visualViewport?: VisualViewportLike | null;
  readonly viewport?: ViewportApiLike | null;
  matchMedia?(query: string): MediaQueryListLike;
  addEventListener?(
    type: string,
    listener: () => void,
    options?: AddEventListenerOptions | boolean,
  ): void;
  removeEventListener?(type: string, listener: () => void): void;
}

export interface ViewportResizeObserverEntryLike {
  readonly contentRect?: { readonly width: number; readonly height: number };
}

export interface ViewportResizeObserverLike {
  observe(target: Element): void;
  unobserve?(target: Element): void;
  disconnect(): void;
}

export type ViewportResizeObserverCtorLike = new (
  callback: (entries: ReadonlyArray<ViewportResizeObserverEntryLike>) => void,
) => ViewportResizeObserverLike;

export interface AdaptiveViewportObserverOptions {
  readonly targetEl?: Element | null;
  readonly win?: ViewportWindowLike | null;
  readonly doc?: Document | null;
  readonly resizeObserverCtor?: ViewportResizeObserverCtorLike | null;
  readonly readSafeArea?: () => SafeAreaInsets;
  readonly now?: () => number;
  readonly initialInput?: ActiveInputModality;
  readonly getDimensions?: () => {
    readonly inlineSize: number;
    readonly blockSize: number;
    readonly rawDpr: number;
  };
  readonly getSegments?: () => readonly ViewportSegmentRect[] | null | undefined;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function sanitizeSafeArea(raw?: SafeAreaInsets | null): SafeAreaInsets {
  if (!raw) return ZERO_SAFE_AREA;
  return {
    top: Math.max(0, Number.isFinite(raw.top) ? raw.top : 0),
    right: Math.max(0, Number.isFinite(raw.right) ? raw.right : 0),
    bottom: Math.max(0, Number.isFinite(raw.bottom) ? raw.bottom : 0),
    left: Math.max(0, Number.isFinite(raw.left) ? raw.left : 0),
  };
}

function sanitizeSegmentRect(seg: ViewportSegmentRect): ViewportSegmentRect | null {
  if (
    !seg ||
    !Number.isFinite(seg.left) ||
    !Number.isFinite(seg.top) ||
    !Number.isFinite(seg.width) ||
    !Number.isFinite(seg.height) ||
    seg.width <= 0 ||
    seg.height <= 0
  ) {
    return null;
  }
  return {
    left: seg.left,
    top: seg.top,
    width: seg.width,
    height: seg.height,
  };
}

/**
 * Classifies foldable / multi-segment posture (`flat` | `book` | `tabletop`) and computes
 * the exact crease/hinge rectangle between display segments so HUD drawers and floating
 * popovers never straddle a fold.
 */
export function classifyFoldPosture(
  rawSegments: readonly ViewportSegmentRect[] | null | undefined,
  inlineSize: number,
  blockSize: number,
  horizontalDualHint = false,
  verticalDualHint = false,
): {
  readonly segments: readonly ViewportSegmentRect[];
  readonly foldPosture: FoldPosture;
  readonly hingeRect: ViewportSegmentRect | null;
} {
  const safeW = Math.max(1, inlineSize);
  const safeH = Math.max(1, blockSize);
  const valid: ViewportSegmentRect[] = [];

  if (Array.isArray(rawSegments)) {
    for (const seg of rawSegments) {
      const clean = sanitizeSegmentRect(seg);
      if (clean) valid.push(clean);
    }
  }

  if (valid.length >= 2) {
    const a = valid[0];
    const b = valid[1];
    const dx = Math.abs(b.left - a.left);
    const dy = Math.abs(b.top - a.top);

    if (dx > dy) {
      const ordered = [...valid].sort((s1, s2) => s1.left - s2.left || s1.top - s2.top);
      const first = ordered[0];
      const second = ordered[1];
      const hingeLeft = first.left + first.width;
      const hingeWidth = Math.max(0, second.left - hingeLeft);
      const hingeTop = Math.min(first.top, second.top);
      const hingeBottom = Math.max(first.top + first.height, second.top + second.height);
      return {
        segments: ordered,
        foldPosture: 'book',
        hingeRect: {
          left: hingeLeft,
          top: hingeTop,
          width: hingeWidth,
          height: Math.max(0, hingeBottom - hingeTop),
        },
      };
    }

    const ordered = [...valid].sort((s1, s2) => s1.top - s2.top || s1.left - s2.left);
    const first = ordered[0];
    const second = ordered[1];
    const hingeTop = first.top + first.height;
    const hingeHeight = Math.max(0, second.top - hingeTop);
    const hingeLeft = Math.min(first.left, second.left);
    const hingeRight = Math.max(first.left + first.width, second.left + second.width);
    return {
      segments: ordered,
      foldPosture: 'tabletop',
      hingeRect: {
        left: hingeLeft,
        top: hingeTop,
        width: Math.max(0, hingeRight - hingeLeft),
        height: hingeHeight,
      },
    };
  }

  if (horizontalDualHint) {
    const halfW = Math.floor(safeW / 2);
    return {
      segments: [
        { left: 0, top: 0, width: halfW, height: safeH },
        { left: halfW, top: 0, width: safeW - halfW, height: safeH },
      ],
      foldPosture: 'book',
      hingeRect: { left: halfW, top: 0, width: 0, height: safeH },
    };
  }

  if (verticalDualHint) {
    const halfH = Math.floor(safeH / 2);
    return {
      segments: [
        { left: 0, top: 0, width: safeW, height: halfH },
        { left: 0, top: halfH, width: safeW, height: safeH - halfH },
      ],
      foldPosture: 'tabletop',
      hingeRect: { left: 0, top: halfH, width: safeW, height: 0 },
    };
  }

  const single =
    valid.length === 1 ? valid : [{ left: 0, top: 0, width: safeW, height: safeH }];
  return {
    segments: single,
    foldPosture: 'flat',
    hingeRect: null,
  };
}

function rectEqual(a: ViewportSegmentRect | null, b: ViewportSegmentRect | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;
}

function segmentsEqual(
  a: readonly ViewportSegmentRect[],
  b: readonly ViewportSegmentRect[],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (!rectEqual(a[i], b[i])) return false;
  }
  return true;
}

function metricsEqual(a: ViewportMetrics, b: ViewportMetrics): boolean {
  return (
    a.inlineSize === b.inlineSize &&
    a.blockSize === b.blockSize &&
    a.rawDpr === b.rawDpr &&
    a.foldPosture === b.foldPosture &&
    a.pointerCoarse === b.pointerCoarse &&
    a.anyPointerCoarse === b.anyPointerCoarse &&
    a.canHover === b.canHover &&
    a.activeInput === b.activeInput &&
    a.prefersReducedMotion === b.prefersReducedMotion &&
    a.prefersHighContrast === b.prefersHighContrast &&
    a.safeArea.top === b.safeArea.top &&
    a.safeArea.right === b.safeArea.right &&
    a.safeArea.bottom === b.safeArea.bottom &&
    a.safeArea.left === b.safeArea.left &&
    rectEqual(a.hingeRect, b.hingeRect) &&
    segmentsEqual(a.segments, b.segments)
  );
}

function defaultNow(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function defaultResizeObserverCtor(): ViewportResizeObserverCtorLike | null {
  try {
    const g = globalThis as unknown as { ResizeObserver?: ViewportResizeObserverCtorLike };
    return typeof g.ResizeObserver === 'function' ? g.ResizeObserver : null;
  } catch {
    return null;
  }
}

function parseCssPx(raw: string | null | undefined): number {
  if (!raw) return 0;
  const val = Number.parseFloat(raw);
  return Number.isFinite(val) && val > 0 ? val : 0;
}

/**
 * Safely reads CSS `env(safe-area-inset-*)` values in browsers with notches,
 * punch-holes, or TV overscan, degrading cleanly to zero insets in headless runs.
 */
export function readSafeAreaInsets(doc?: Document | null): SafeAreaInsets {
  const targetDoc = doc ?? (typeof document !== 'undefined' ? document : null);
  if (
    !targetDoc ||
    !targetDoc.body ||
    typeof getComputedStyle !== 'function' ||
    typeof targetDoc.createElement !== 'function'
  ) {
    return ZERO_SAFE_AREA;
  }

  try {
    const probe = targetDoc.createElement('div');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.position = 'fixed';
    probe.style.top = '0';
    probe.style.left = '0';
    probe.style.width = '0';
    probe.style.height = '0';
    probe.style.visibility = 'hidden';
    probe.style.pointerEvents = 'none';
    probe.style.paddingTop = 'env(safe-area-inset-top, 0px)';
    probe.style.paddingRight = 'env(safe-area-inset-right, 0px)';
    probe.style.paddingBottom = 'env(safe-area-inset-bottom, 0px)';
    probe.style.paddingLeft = 'env(safe-area-inset-left, 0px)';

    targetDoc.body.appendChild(probe);
    const cs = getComputedStyle(probe);
    const insets: SafeAreaInsets = {
      top: parseCssPx(cs.paddingTop),
      right: parseCssPx(cs.paddingRight),
      bottom: parseCssPx(cs.paddingBottom),
      left: parseCssPx(cs.paddingLeft),
    };
    probe.remove();
    return insets;
  } catch {
    return ZERO_SAFE_AREA;
  }
}

function subscribeMediaQuery(
  mql: MediaQueryListLike | null,
  listener: () => void,
): () => void {
  if (!mql) return () => {};
  try {
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', listener);
      return () => {
        try {
          mql.removeEventListener?.('change', listener);
        } catch {
          // Ignore teardown errors
        }
      };
    }
    if (typeof mql.addListener === 'function') {
      mql.addListener(listener);
      return () => {
        try {
          mql.removeListener?.(listener);
        } catch {
          // Ignore teardown errors
        }
      };
    }
  } catch {
    // Ignore matchMedia subscription errors
  }
  return () => {};
}

/**
 * Authoritative Rev 5.0 continuous fluid & foldable `AdaptiveViewportObserver`.
 * Zero hardcoded device tiers: combines `ResizeObserver`, `window.visualViewport` (`resize`/`scroll`),
 * `window.viewport?.segments` (Book / Tabletop foldables + hinge rect), CSS `env(safe-area-inset-*)`,
 * live hardware capability & OS accessibility `matchMedia` listeners, and live input modality tracking.
 */
export class AdaptiveViewportObserver {
  private readonly win: ViewportWindowLike | null;
  private readonly doc: Document | null;
  private readonly roCtor: ViewportResizeObserverCtorLike | null;
  private readonly readSafeAreaFn: () => SafeAreaInsets;
  private readonly now: () => number;
  private readonly getDimensionsFn?: () => {
    readonly inlineSize: number;
    readonly blockSize: number;
    readonly rawDpr: number;
  };
  private readonly getSegmentsFn?: () => readonly ViewportSegmentRect[] | null | undefined;

  private readonly listeners = new Set<(metrics: ViewportMetrics) => void>();
  private readonly mediaCleanups: Array<() => void> = [];

  private targetEl: Element | null = null;
  private resizeObserver: ViewportResizeObserverLike | null = null;
  private observedSize: { width: number; height: number } | null = null;

  private mqlPointerCoarse: MediaQueryListLike | null = null;
  private mqlAnyPointerCoarse: MediaQueryListLike | null = null;
  private mqlCanHover: MediaQueryListLike | null = null;
  private mqlReducedMotion: MediaQueryListLike | null = null;
  private mqlHighContrast: MediaQueryListLike | null = null;
  private mqlForcedColors: MediaQueryListLike | null = null;
  private mqlHorizontalSegments: MediaQueryListLike | null = null;
  private mqlVerticalSegments: MediaQueryListLike | null = null;

  private activeInput: ActiveInputModality;
  private lastTouchAt = -Infinity;
  private cachedSafeArea: SafeAreaInsets;
  private cachedMetrics: ViewportMetrics;
  private disposed = false;

  constructor(options?: AdaptiveViewportObserverOptions) {
    this.win =
      options?.win !== undefined
        ? options.win
        : typeof window !== 'undefined'
          ? (window as unknown as ViewportWindowLike)
          : null;
    this.doc =
      options?.doc !== undefined
        ? options.doc
        : typeof document !== 'undefined'
          ? document
          : null;
    this.roCtor =
      options?.resizeObserverCtor !== undefined
        ? options.resizeObserverCtor
        : defaultResizeObserverCtor();
    this.readSafeAreaFn = options?.readSafeArea ?? (() => readSafeAreaInsets(this.doc));
    this.now = options?.now ?? defaultNow;
    this.getDimensionsFn = options?.getDimensions;
    this.getSegmentsFn = options?.getSegments;

    this.initMediaQueries();
    this.activeInput =
      options?.initialInput ?? (this.mqlPointerCoarse?.matches ? 'touch' : 'mouse');
    if (this.activeInput === 'touch') {
      this.lastTouchAt = this.now();
    }

    this.cachedSafeArea = sanitizeSafeArea(this.readSafeAreaFn());
    this.attachWindowListeners();
    if (options?.targetEl) {
      this.observeElementInternal(options.targetEl);
    }

    this.cachedMetrics = this.computeMetrics();
  }

  getMetrics(): ViewportMetrics {
    return this.cachedMetrics;
  }

  getProfile(options?: { uiScalePct?: number; uiScalePref?: UiScalePref }): ViewportProfile {
    return computeViewportProfileFromMetrics(this.cachedMetrics, options);
  }

  observeElement(el: Element | null): void {
    if (this.disposed) return;
    if (this.targetEl === el) return;
    this.detachResizeObserver();
    this.observedSize = null;
    if (el) {
      this.observeElementInternal(el);
    }
    this.refresh(false);
  }

  /**
   * Live active input modality tracker (`mouse` | `touch` | `keyboard` | `gamepad`)
   * preserving 700ms touch hysteresis on hybrid touchscreen laptops unless `immediate = true`.
   */
  setActiveInput(modality: ActiveInputModality, immediate = false): ViewportMetrics {
    if (this.disposed) return this.cachedMetrics;
    const t = this.now();
    if (modality === 'touch') {
      this.lastTouchAt = t;
    } else if (
      modality === 'mouse' &&
      !immediate &&
      this.activeInput === 'touch' &&
      t - this.lastTouchAt <= VIEWPORT_TOUCH_HYSTERESIS_MS
    ) {
      return this.cachedMetrics;
    }

    if (this.activeInput === modality) {
      return this.cachedMetrics;
    }
    this.activeInput = modality;
    return this.refresh(false);
  }

  setTouchActive(active: boolean): ViewportMetrics {
    return this.setActiveInput(active ? 'touch' : 'mouse', !active);
  }

  refresh(reprobeSafeArea = true): ViewportMetrics {
    if (this.disposed) return this.cachedMetrics;
    if (reprobeSafeArea) {
      this.cachedSafeArea = sanitizeSafeArea(this.readSafeAreaFn());
    }
    const next = this.computeMetrics();
    if (!metricsEqual(this.cachedMetrics, next)) {
      this.cachedMetrics = next;
      for (const cb of this.listeners) {
        cb(this.cachedMetrics);
      }
    }
    return this.cachedMetrics;
  }

  subscribe(cb: (metrics: ViewportMetrics) => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.detachResizeObserver();
    if (this.win) {
      try {
        this.win.removeEventListener?.('resize', this.onViewportResize);
        this.win.removeEventListener?.('orientationchange', this.onViewportResize);
        this.win.visualViewport?.removeEventListener?.('resize', this.onVisualViewportChange);
        this.win.visualViewport?.removeEventListener?.('scroll', this.onVisualViewportChange);
      } catch {
        // Ignore teardown errors
      }
    }
    for (const cleanup of this.mediaCleanups) {
      cleanup();
    }
    this.mediaCleanups.length = 0;
    this.listeners.clear();
  }

  private readonly onViewportResize = (): void => {
    this.observedSize = null;
    this.refresh(true);
  };

  private readonly onVisualViewportChange = (): void => {
    this.refresh(false);
  };

  private readonly onMediaQueryChange = (): void => {
    this.refresh(false);
  };

  private queryMedia(query: string): MediaQueryListLike | null {
    if (!this.win || typeof this.win.matchMedia !== 'function') return null;
    try {
      return this.win.matchMedia(query);
    } catch {
      return null;
    }
  }

  private initMediaQueries(): void {
    this.mqlPointerCoarse = this.queryMedia('(pointer: coarse)');
    this.mqlAnyPointerCoarse = this.queryMedia('(any-pointer: coarse)');
    this.mqlCanHover = this.queryMedia('(hover: hover)');
    this.mqlReducedMotion = this.queryMedia('(prefers-reduced-motion: reduce)');
    this.mqlHighContrast = this.queryMedia('(prefers-contrast: more)');
    this.mqlForcedColors = this.queryMedia('(forced-colors: active)');
    this.mqlHorizontalSegments = this.queryMedia('(horizontal-viewport-segments: 2)');
    this.mqlVerticalSegments = this.queryMedia('(vertical-viewport-segments: 2)');

    const queries = [
      this.mqlPointerCoarse,
      this.mqlAnyPointerCoarse,
      this.mqlCanHover,
      this.mqlReducedMotion,
      this.mqlHighContrast,
      this.mqlForcedColors,
      this.mqlHorizontalSegments,
      this.mqlVerticalSegments,
    ];
    for (const mql of queries) {
      if (mql) {
        this.mediaCleanups.push(subscribeMediaQuery(mql, this.onMediaQueryChange));
      }
    }
  }

  private attachWindowListeners(): void {
    if (!this.win) return;
    try {
      this.win.addEventListener?.('resize', this.onViewportResize, { passive: true });
      this.win.addEventListener?.('orientationchange', this.onViewportResize, { passive: true });
      this.win.visualViewport?.addEventListener?.('resize', this.onVisualViewportChange, {
        passive: true,
      });
      this.win.visualViewport?.addEventListener?.('scroll', this.onVisualViewportChange, {
        passive: true,
      });
    } catch {
      // Ignore event listener attachment errors
    }
  }

  private observeElementInternal(el: Element): void {
    this.targetEl = el;
    if (!this.roCtor) return;
    try {
      this.resizeObserver = new this.roCtor((entries) => {
        for (const entry of entries) {
          const rect = entry.contentRect;
          if (rect && rect.width > 0 && rect.height > 0) {
            this.observedSize = { width: rect.width, height: rect.height };
          }
        }
        this.refresh(false);
      });
      this.resizeObserver.observe(el);
    } catch {
      this.resizeObserver = null;
    }
  }

  private detachResizeObserver(): void {
    try {
      this.resizeObserver?.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    this.resizeObserver = null;
    this.targetEl = null;
  }

  private readDimensions(): {
    readonly inlineSize: number;
    readonly blockSize: number;
    readonly rawDpr: number;
  } {
    if (this.getDimensionsFn) {
      const dims = this.getDimensionsFn();
      return {
        inlineSize: Math.max(1, Math.round(Number.isFinite(dims.inlineSize) ? dims.inlineSize : 1280)),
        blockSize: Math.max(1, Math.round(Number.isFinite(dims.blockSize) ? dims.blockSize : 800)),
        rawDpr: Math.max(1, Number.isFinite(dims.rawDpr) ? dims.rawDpr : 1),
      };
    }

    const rawDpr = Math.max(
      1,
      this.win && Number.isFinite(this.win.devicePixelRatio) && (this.win.devicePixelRatio ?? 0) > 0
        ? this.win.devicePixelRatio!
        : 1,
    );

    if (this.observedSize && this.observedSize.width > 0 && this.observedSize.height > 0) {
      const vv = this.win?.visualViewport;
      const vvH =
        vv && Number.isFinite(vv.height) && vv.height > 0 && (vv.scale ?? 1) <= 1.01
          ? Math.min(this.observedSize.height, vv.height)
          : this.observedSize.height;
      return {
        inlineSize: Math.max(1, Math.round(this.observedSize.width)),
        blockSize: Math.max(1, Math.round(vvH)),
        rawDpr,
      };
    }

    const vv = this.win?.visualViewport;
    const rawW =
      vv && Number.isFinite(vv.width) && vv.width > 0
        ? vv.width
        : this.win && Number.isFinite(this.win.innerWidth) && this.win.innerWidth > 0
          ? this.win.innerWidth
          : 1280;
    const rawH =
      vv && Number.isFinite(vv.height) && vv.height > 0
        ? vv.height
        : this.win && Number.isFinite(this.win.innerHeight) && this.win.innerHeight > 0
          ? this.win.innerHeight
          : 800;

    return {
      inlineSize: Math.max(1, Math.round(rawW)),
      blockSize: Math.max(1, Math.round(rawH)),
      rawDpr,
    };
  }

  private computeMetrics(): ViewportMetrics {
    const { inlineSize, blockSize, rawDpr } = this.readDimensions();
    const rawSegments = this.getSegmentsFn
      ? this.getSegmentsFn()
      : this.win?.viewport?.segments ?? null;
    const fold = classifyFoldPosture(
      rawSegments,
      inlineSize,
      blockSize,
      Boolean(this.mqlHorizontalSegments?.matches),
      Boolean(this.mqlVerticalSegments?.matches),
    );

    const pointerCoarse = Boolean(this.mqlPointerCoarse?.matches);
    const anyPointerCoarse = Boolean(this.mqlAnyPointerCoarse?.matches) || pointerCoarse;
    const canHover =
      this.mqlCanHover !== null ? Boolean(this.mqlCanHover.matches) : !pointerCoarse;
    const prefersReducedMotion = Boolean(this.mqlReducedMotion?.matches);
    const prefersHighContrast =
      Boolean(this.mqlHighContrast?.matches) || Boolean(this.mqlForcedColors?.matches);

    return {
      inlineSize,
      blockSize,
      aspectRatio: inlineSize / Math.max(1, blockSize),
      rawDpr,
      safeArea: this.cachedSafeArea,
      segments: fold.segments,
      foldPosture: fold.foldPosture,
      hingeRect: fold.hingeRect,
      pointerCoarse,
      anyPointerCoarse,
      canHover,
      activeInput: this.activeInput,
      prefersReducedMotion,
      prefersHighContrast,
    };
  }
}

// ─── Canvas Budget & Transitional Rev 4/Wave 3 Compatibility Helpers ─────────
export function isCompactLayout(cssWidth: number, cssHeight: number): boolean {
  return cssWidth < 900 || cssHeight < 560;
}

export function isCompactLandscape(cssWidth: number, cssHeight: number): boolean {
  return cssHeight < 560 && cssWidth >= 560;
}

export function computeEffectiveUiScale(
  pref: UiScalePref,
  cssWidth: number,
  cssHeight: number,
  layoutTier: LayoutTier,
  uiScalePct?: number,
): number {
  if (typeof uiScalePct === 'number' && Number.isFinite(uiScalePct)) {
    return clamp(Math.round(uiScalePct), 85, 160) / 100;
  }
  if (pref === '100') return 1.0;
  if (pref === '115') return 1.15;
  if (pref === '130') return 1.3;
  if (pref === '160') return 1.6;

  if (layoutTier === 'mobile-portrait' || layoutTier === 'mobile-compact-landscape') {
    return 1.0;
  }
  if (layoutTier === 'tv-4k-10ft') return 1.6;
  if (layoutTier === 'ultrawide-32-9') return 1.3;
  if (cssWidth >= 2400 && cssHeight >= 1200) return 1.3;
  if (cssWidth >= 1900 && cssHeight >= 1050) return 1.1;
  return 1.0;
}

export function computeCanvasBudget(
  cssWidth: number,
  cssHeight: number,
  rawDpr: number,
  isCoarsePointer: boolean,
): {
  readonly dpr: number;
  readonly effectiveDpr: number;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
} {
  const safeCssW = Math.max(1, Math.floor(Number.isFinite(cssWidth) ? cssWidth : 1280));
  const safeCssH = Math.max(1, Math.floor(Number.isFinite(cssHeight) ? cssHeight : 800));
  const dpr = Math.max(1, Number.isFinite(rawDpr) ? rawDpr : 1);

  const pointerCap = isCoarsePointer ? MAX_COARSE_DPR : MAX_FINE_DPR;
  const cappedDpr = Math.min(dpr, pointerCap);
  const edgeCapDpr = Math.min(MAX_CANVAS_EDGE / safeCssW, MAX_CANVAS_EDGE / safeCssH);
  const pixelCapDpr = Math.sqrt(MAX_CANVAS_PIXELS / (safeCssW * safeCssH));

  const effectiveDpr = Math.max(0.25, Math.min(cappedDpr, edgeCapDpr, pixelCapDpr));
  let canvasWidth = Math.max(1, Math.min(MAX_CANVAS_EDGE, Math.floor(safeCssW * effectiveDpr)));
  let canvasHeight = Math.max(1, Math.min(MAX_CANVAS_EDGE, Math.floor(safeCssH * effectiveDpr)));

  if (canvasWidth * canvasHeight > MAX_CANVAS_PIXELS) {
    const scaleDown = Math.sqrt(MAX_CANVAS_PIXELS / (canvasWidth * canvasHeight));
    canvasWidth = Math.max(1, Math.floor(canvasWidth * scaleDown));
    canvasHeight = Math.max(1, Math.floor(canvasHeight * scaleDown));
  }

  return { dpr, effectiveDpr, canvasWidth, canvasHeight };
}

/**
 * Thin derived transitional helper mapping continuous `ViewportMetrics` into the deprecated
 * `ViewportProfile` shape ONLY for Wave 3 incremental compatibility while Wave 3D migrates
 * CSS layout to pure `@container` + continuous `ViewportMetrics`.
 */
export function computeViewportProfileFromMetrics(
  metrics: ViewportMetrics,
  options?: { readonly uiScalePct?: number; readonly uiScalePref?: UiScalePref },
): ViewportProfile {
  const cssWidth = Math.max(1, Math.floor(metrics.inlineSize));
  const cssHeight = Math.max(1, Math.floor(metrics.blockSize));
  const aspect = cssWidth / cssHeight;
  const isCoarsePointer = metrics.pointerCoarse;
  const isTouchActive = metrics.activeInput === 'touch';

  let layoutTier: LayoutTier;
  if (isCompactLandscape(cssWidth, cssHeight)) {
    layoutTier = 'mobile-compact-landscape';
  } else if (isCompactLayout(cssWidth, cssHeight)) {
    layoutTier = 'mobile-portrait';
  } else if (cssWidth >= 2400 && aspect > 2.0) {
    layoutTier = 'ultrawide-32-9';
  } else if (cssWidth >= 3200 && cssHeight >= 1800 && aspect <= 2.0) {
    layoutTier = 'tv-4k-10ft';
  } else if (isTouchActive || isCoarsePointer) {
    layoutTier = 'touch-laptop';
  } else {
    layoutTier = 'desktop-standard';
  }

  const isCompact =
    layoutTier === 'mobile-portrait' || layoutTier === 'mobile-compact-landscape';
  const compactLandscape = layoutTier === 'mobile-compact-landscape';
  const uiScale = computeEffectiveUiScale(
    options?.uiScalePref ?? 'auto',
    cssWidth,
    cssHeight,
    layoutTier,
    options?.uiScalePct,
  );

  let hudSafeWidth = cssWidth;
  if (layoutTier === 'ultrawide-32-9') {
    hudSafeWidth = Math.min(cssWidth, ULTRAWIDE_HUD_SAFE_WIDTH);
  } else if (layoutTier === 'tv-4k-10ft') {
    hudSafeWidth = Math.min(cssWidth, TV_4K_HUD_SAFE_WIDTH);
  }

  const budget = computeCanvasBudget(cssWidth, cssHeight, metrics.rawDpr, isCoarsePointer);

  return {
    cssWidth,
    cssHeight,
    dpr: budget.dpr,
    effectiveDpr: budget.effectiveDpr,
    canvasWidth: budget.canvasWidth,
    canvasHeight: budget.canvasHeight,
    layoutTier,
    isCompact,
    isCompactLandscape: compactLandscape,
    uiScale,
    hudSafeWidth,
    safeArea: metrics.safeArea,
    isCoarsePointer,
    isTouchActive,
    metrics,
  };
}

/**
 * @deprecated Transitional Rev 4.0 helper delegating to `computeViewportProfileFromMetrics`.
 */
export function classifyViewport(input: ViewportClassifyInput): ViewportProfile {
  const inlineSize = Math.max(
    1,
    Math.floor(Number.isFinite(input.cssWidth) ? input.cssWidth : 1280),
  );
  const blockSize = Math.max(
    1,
    Math.floor(Number.isFinite(input.cssHeight) ? input.cssHeight : 800),
  );
  const rawDpr = Math.max(1, Number.isFinite(input.dpr) ? input.dpr! : 1);
  const pointerCoarse = Boolean(input.isCoarsePointer);
  const activeInput: ActiveInputModality = input.isTouchActive
    ? 'touch'
    : pointerCoarse
      ? 'touch'
      : 'mouse';
  const safeArea = sanitizeSafeArea(input.safeArea);

  const metrics: ViewportMetrics = {
    inlineSize,
    blockSize,
    aspectRatio: inlineSize / Math.max(1, blockSize),
    rawDpr,
    safeArea,
    segments: [{ left: 0, top: 0, width: inlineSize, height: blockSize }],
    foldPosture: 'flat',
    hingeRect: null,
    pointerCoarse,
    anyPointerCoarse: pointerCoarse,
    canHover: !pointerCoarse,
    activeInput,
    prefersReducedMotion: false,
    prefersHighContrast: false,
  };

  return computeViewportProfileFromMetrics(metrics, {
    uiScalePct: input.uiScalePct,
    uiScalePref: input.uiScalePref,
  });
}

export function computeHudInsetX(profile: ViewportProfile): number {
  if (profile.layoutTier === 'ultrawide-32-9') {
    return Math.max(12, Math.floor((profile.cssWidth - ULTRAWIDE_HUD_SAFE_WIDTH) / 2));
  }
  if (profile.layoutTier === 'tv-4k-10ft') {
    return Math.max(36, Math.floor((profile.cssWidth - TV_4K_HUD_SAFE_WIDTH) / 2));
  }
  if (profile.isCompact) {
    return Math.max(profile.safeArea.left, profile.safeArea.right);
  }
  return 12;
}

function resolveHardwareConcurrency(hardwareConcurrency?: number): number {
  if (typeof hardwareConcurrency === 'number' && Number.isFinite(hardwareConcurrency)) {
    return Math.max(1, Math.floor(hardwareConcurrency));
  }
  if (typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number') {
    return Math.max(1, Math.floor(navigator.hardwareConcurrency));
  }
  return 4;
}

/** @deprecated Replaced by closed-loop `AdaptivePerfGovernor` in Rev 5.0. */
export function detectDefaultQualityTier(
  profile: ViewportProfile,
  hardwareConcurrency?: number,
): QualityTier {
  const cores = resolveHardwareConcurrency(hardwareConcurrency);
  return !profile.isCompact && cores >= 4 ? 'desktop-rich' : 'mobile-crisp';
}

/** @deprecated Replaced by closed-loop `AdaptivePerfGovernor` in Rev 5.0. */
export function detectDefaultRenderQuality(
  profile: ViewportProfile,
  hardwareConcurrency?: number,
): RenderQualityPreset {
  const cores = resolveHardwareConcurrency(hardwareConcurrency);

  if (profile.isCompact) {
    return cores >= 6 ? 'balanced' : 'battery';
  }

  if (profile.layoutTier === 'touch-laptop') {
    if (cores >= 8) return 'high';
    if (cores >= 4) return 'balanced';
    return 'battery';
  }

  if (cores >= 12) return 'ultra';
  if (cores >= 6) return 'high';
  if (cores >= 4) return 'balanced';
  return 'battery';
}

export function renderQualityToLegacyTier(preset: RenderQualityPreset): QualityTier {
  return preset === 'ultra' || preset === 'high' ? 'desktop-rich' : 'mobile-crisp';
}

export function legacyTierToRenderQuality(tier: QualityTier): RenderQualityPreset {
  return tier === 'desktop-rich' ? 'high' : 'balanced';
}

export interface ViewportManagerOptions {
  readonly uiScalePref?: UiScalePref;
  readonly uiScalePct?: number;
  readonly getMetrics?: () => {
    readonly cssWidth: number;
    readonly cssHeight: number;
    readonly dpr: number;
    readonly isCoarsePointer: boolean;
  };
  readonly readSafeArea?: () => SafeAreaInsets;
}

/**
 * @deprecated Transitional Rev 4.0 wrapper backed by `AdaptiveViewportObserver`.
 */
export class ViewportManager {
  private readonly observer: AdaptiveViewportObserver;
  private readonly getLegacyMetrics?: ViewportManagerOptions['getMetrics'];
  private readonly listeners = new Set<(profile: ViewportProfile) => void>();

  private uiScalePref: UiScalePref;
  private uiScalePct?: number;
  private cachedProfile: ViewportProfile;

  constructor(options?: ViewportManagerOptions) {
    this.getLegacyMetrics = options?.getMetrics;
    this.uiScalePref = options?.uiScalePref ?? 'auto';
    this.uiScalePct = options?.uiScalePct;
    this.observer = new AdaptiveViewportObserver({
      readSafeArea: options?.readSafeArea,
      getDimensions: this.getLegacyMetrics
        ? () => {
            const m = this.getLegacyMetrics!();
            return { inlineSize: m.cssWidth, blockSize: m.cssHeight, rawDpr: m.dpr };
          }
        : undefined,
    });
    this.cachedProfile = this.buildProfile();
    this.observer.subscribe(() => {
      this.cachedProfile = this.buildProfile();
      for (const cb of this.listeners) {
        cb(this.cachedProfile);
      }
    });
  }

  getObserver(): AdaptiveViewportObserver {
    return this.observer;
  }

  getMetrics(): ViewportMetrics {
    return this.observer.getMetrics();
  }

  getProfile(): ViewportProfile {
    return this.cachedProfile;
  }

  getRecommendedRenderQuality(hardwareConcurrency?: number): RenderQualityPreset {
    return detectDefaultRenderQuality(this.cachedProfile, hardwareConcurrency);
  }

  setUiScalePref(pref: UiScalePref): ViewportProfile {
    if (this.uiScalePref === pref) return this.cachedProfile;
    this.uiScalePref = pref;
    return this.refresh(false);
  }

  setUiScalePct(pct: number | undefined): ViewportProfile {
    if (this.uiScalePct === pct) return this.cachedProfile;
    this.uiScalePct = pct;
    return this.refresh(false);
  }

  setTouchActive(active: boolean): ViewportProfile {
    this.observer.setTouchActive(active);
    this.cachedProfile = this.buildProfile();
    return this.cachedProfile;
  }

  refresh(reprobeSafeArea = true): ViewportProfile {
    const prev = this.cachedProfile;
    this.observer.refresh(reprobeSafeArea);
    const next = this.buildProfile();
    if (next !== prev) {
      this.cachedProfile = next;
    }
    return this.cachedProfile;
  }

  subscribe(cb: (profile: ViewportProfile) => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  dispose(): void {
    this.observer.dispose();
    this.listeners.clear();
  }

  private buildProfile(): ViewportProfile {
    const base = this.observer.getMetrics();
    const metrics: ViewportMetrics = this.getLegacyMetrics
      ? {
          ...base,
          pointerCoarse: this.getLegacyMetrics().isCoarsePointer,
          anyPointerCoarse: this.getLegacyMetrics().isCoarsePointer || base.anyPointerCoarse,
          canHover: !this.getLegacyMetrics().isCoarsePointer,
        }
      : base;
    return computeViewportProfileFromMetrics(metrics, {
      uiScalePref: this.uiScalePref,
      uiScalePct: this.uiScalePct,
    });
  }
}
