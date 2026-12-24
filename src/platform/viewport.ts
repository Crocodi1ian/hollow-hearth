import type {
  LayoutTier,
  QualityTier,
  SafeAreaInsets,
  UiScalePref,
  ViewportProfile,
} from './types.ts';

export const MAX_CANVAS_EDGE = 5120;
export const MAX_CANVAS_PIXELS = 8_500_000;
export const MAX_FINE_DPR = 3;
export const MAX_COARSE_DPR = 2.25;

export const ULTRAWIDE_HUD_SAFE_WIDTH = 1920;
export const TV_4K_HUD_SAFE_WIDTH = 3400;
export const COMPACT_MAX_WIDTH = 899;
export const COMPACT_LANDSCAPE_MAX_HEIGHT = 559;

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
  readonly safeArea?: SafeAreaInsets;
  readonly isCoarsePointer?: boolean;
  readonly isTouchActive?: boolean;
}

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
): number {
  if (layoutTier === 'mobile-portrait' || layoutTier === 'mobile-compact-landscape') {
    return 1.0;
  }
  if (pref === '100') return 1.0;
  if (pref === '115') return 1.15;
  if (pref === '130') return 1.3;
  if (pref === '160') return 1.6;

  // Auto multi-OLED legibility curve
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

  // Guard against floating-point edge rounding exceeding 8.5M pixel ceiling
  if (canvasWidth * canvasHeight > MAX_CANVAS_PIXELS) {
    const scaleDown = Math.sqrt(MAX_CANVAS_PIXELS / (canvasWidth * canvasHeight));
    canvasWidth = Math.max(1, Math.floor(canvasWidth * scaleDown));
    canvasHeight = Math.max(1, Math.floor(canvasHeight * scaleDown));
  }

  return { dpr, effectiveDpr, canvasWidth, canvasHeight };
}

/**
 * Classifies the host viewport into one of the exact 5 OLED device profiles
 * (6 LayoutTiers) per Master Spec §7.1:
 * - mobile-compact-landscape (h < 560 && w >= 560)
 * - mobile-portrait ((w < 900 && h >= 560) || w < 560)
 * - ultrawide-32-9 (w >= 2400 && w / h > 2.0, 1920px safe zone)
 * - tv-4k-10ft (w >= 3200 && h >= 1800 && w / h <= 2.0, 160% auto scale, 3400px overscan)
 * - touch-laptop (desktop dimensions with touch active or coarse pointer)
 * - desktop-standard (standard fine-pointer desktop/laptop)
 */
export function classifyViewport(input: ViewportClassifyInput): ViewportProfile {
  const cssWidth = Math.max(1, Math.floor(Number.isFinite(input.cssWidth) ? input.cssWidth : 1280));
  const cssHeight = Math.max(
    1,
    Math.floor(Number.isFinite(input.cssHeight) ? input.cssHeight : 800),
  );
  const isCoarsePointer = Boolean(input.isCoarsePointer);
  const isTouchActive = Boolean(input.isTouchActive);
  const uiScalePref: UiScalePref = input.uiScalePref ?? 'auto';
  const safeArea: SafeAreaInsets = input.safeArea
    ? {
        top: Math.max(0, Number.isFinite(input.safeArea.top) ? input.safeArea.top : 0),
        right: Math.max(0, Number.isFinite(input.safeArea.right) ? input.safeArea.right : 0),
        bottom: Math.max(0, Number.isFinite(input.safeArea.bottom) ? input.safeArea.bottom : 0),
        left: Math.max(0, Number.isFinite(input.safeArea.left) ? input.safeArea.left : 0),
      }
    : ZERO_SAFE_AREA;

  const aspect = cssWidth / cssHeight;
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
  const uiScale = computeEffectiveUiScale(uiScalePref, cssWidth, cssHeight, layoutTier);

  let hudSafeWidth = cssWidth;
  if (layoutTier === 'ultrawide-32-9') {
    hudSafeWidth = Math.min(cssWidth, ULTRAWIDE_HUD_SAFE_WIDTH);
  } else if (layoutTier === 'tv-4k-10ft') {
    hudSafeWidth = Math.min(cssWidth, TV_4K_HUD_SAFE_WIDTH);
  }

  const budget = computeCanvasBudget(cssWidth, cssHeight, input.dpr ?? 1, isCoarsePointer);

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
    safeArea,
    isCoarsePointer,
    isTouchActive,
  };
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

export function detectDefaultQualityTier(
  profile: ViewportProfile,
  hardwareConcurrency?: number,
): QualityTier {
  const cores =
    typeof hardwareConcurrency === 'number' && Number.isFinite(hardwareConcurrency)
      ? hardwareConcurrency
      : typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number'
        ? navigator.hardwareConcurrency
        : 4;
  return !profile.isCompact && cores >= 4 ? 'desktop-rich' : 'mobile-crisp';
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
