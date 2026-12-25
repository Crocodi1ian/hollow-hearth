import {
  autoUpdate,
  computePosition,
  flip,
  limitShift,
  offset,
  shift,
  size,
  type Boundary,
  type Placement,
} from '@floating-ui/dom';
import type { RefObject } from 'preact';
import { useEffect } from 'preact/hooks';
import type { ViewportSegmentRect } from '../../platform/types.ts';

export interface UseFloatingPopoverOptions {
  readonly open: boolean;
  readonly anchorRef: RefObject<HTMLElement | null>;
  readonly floatingRef: RefObject<HTMLElement | null>;
  readonly placement?: Placement;
  readonly offsetPx?: number;
  readonly paddingPx?: number;
  readonly segments?: readonly ViewportSegmentRect[];
}

function resolveSegmentBoundary(
  anchorEl: HTMLElement,
  segments?: readonly ViewportSegmentRect[],
): Boundary | undefined {
  if (!segments || segments.length < 2) return undefined;
  const rect = anchorEl.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return undefined;
  const cx = rect.left + rect.width * 0.5;
  const cy = rect.top + rect.height * 0.5;

  for (const seg of segments) {
    if (
      cx >= seg.left &&
      cx <= seg.left + seg.width &&
      cy >= seg.top &&
      cy <= seg.top + seg.height
    ) {
      return {
        x: seg.left,
        y: seg.top,
        width: seg.width,
        height: seg.height,
      };
    }
  }
  const first = segments[0];
  return first
    ? { x: first.left, y: first.top, width: first.width, height: first.height }
    : undefined;
}

/**
 * Dynamic collision-free popover positioning powered by `@floating-ui/dom`.
 * Automatically flips, shifts, clamps max dimensions for short viewports,
 * and respects foldable dual-screen `ViewportSegmentRect` boundaries so
 * popovers never clip off-screen or straddle a hinge crease.
 */
export function useFloatingPopover({
  open,
  anchorRef,
  floatingRef,
  placement = 'bottom-start',
  offsetPx = 8,
  paddingPx = 10,
  segments,
}: UseFloatingPopoverOptions): void {
  useEffect(() => {
    if (!open) return;
    const anchorEl = anchorRef.current;
    const floatingEl = floatingRef.current;
    if (!anchorEl || !floatingEl) return;

    let cancelled = false;

    const update = (): void => {
      if (cancelled || !anchorEl.isConnected || !floatingEl.isConnected) return;
      const anchorRect = anchorEl.getBoundingClientRect();
      // Gracefully skip positioning in headless happy-dom when layout rects are all 0
      if (anchorRect.width === 0 && anchorRect.height === 0) return;

      const boundary = resolveSegmentBoundary(anchorEl, segments);
      const boundaryOpts = boundary ? { boundary } : {};

      void computePosition(anchorEl, floatingEl, {
        strategy: 'fixed',
        placement,
        middleware: [
          offset(offsetPx),
          flip({
            padding: paddingPx,
            fallbackAxisSideDirection: 'start',
            ...boundaryOpts,
          }),
          shift({
            padding: paddingPx,
            limiter: limitShift({ offset: 12 }),
            ...boundaryOpts,
          }),
          size({
            padding: paddingPx,
            ...boundaryOpts,
            apply({ availableWidth, availableHeight, elements }) {
              if (Number.isFinite(availableWidth) && availableWidth > 120) {
                elements.floating.style.maxWidth = `${Math.floor(availableWidth)}px`;
              }
              if (Number.isFinite(availableHeight) && availableHeight > 120) {
                elements.floating.style.maxHeight = `${Math.floor(availableHeight)}px`;
              }
            },
          }),
        ],
      })
        .then(({ x, y, placement: finalPlacement }) => {
          if (cancelled || !floatingEl.isConnected) return;
          if (!Number.isFinite(x) || !Number.isFinite(y)) return;
          floatingEl.style.position = 'fixed';
          floatingEl.style.left = `${Math.round(x)}px`;
          floatingEl.style.top = `${Math.round(y)}px`;
          floatingEl.style.right = 'auto';
          floatingEl.style.bottom = 'auto';
          floatingEl.style.transform = 'none';
          floatingEl.dataset.floatingPlacement = finalPlacement;
        })
        .catch(() => {
          // Ignore transient positioning errors during rapid unmounts
        });
    };

    const cleanup = autoUpdate(anchorEl, floatingEl, update, {
      ancestorScroll: true,
      ancestorResize: true,
      elementResize: true,
      layoutShift: true,
    });

    return () => {
      cancelled = true;
      cleanup();
    };
  }, [open, anchorRef, floatingRef, placement, offsetPx, paddingPx, segments]);
}
