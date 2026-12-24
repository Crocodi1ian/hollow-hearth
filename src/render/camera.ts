import type { EntityId } from '../core/types.ts';
import type { CameraViewport, ICamera2D } from '../platform/types.ts';
import { clamp } from './palette.ts';

const MIN_ZOOM_FLOOR = 14;
const MIN_MAX_ZOOM = 116;
const SOFT_OVERSCROLL_TILES = 2.0;
const MIN_WORLD_CENTER_MARGIN = 2.0;
const MAX_FLING_TILES_PER_SEC = 36;

type CameraLayoutMode = 'desktop' | 'portrait' | 'compact-landscape';

export function isCompactCameraViewport(cssWidth: number, cssHeight: number): boolean {
  return cssWidth < 900 || cssHeight < 560;
}

export function isCompactLandscapeViewport(cssWidth: number, cssHeight: number): boolean {
  return cssHeight < 560 && cssWidth >= 560;
}

/**
 * Dynamic-island 2D Camera supporting 64 / 80 / 96 / 128 islands with:
 * - minZoom = 14 px/tile for sweeping island overviews
 * - exponential damped focus transitions
 * - inertial touch/trackpad fling
 * - cursor-anchored & pinch zoom
 * - smooth entity-follow mode (villager / pet)
 */
export class Camera2D implements ICamera2D {
  private worldWidth = 80;
  private worldHeight = 80;
  private homeX = 40;
  private homeY = 40.35;

  private x = 40;
  private y = 40.35;
  private zoom = 54;

  private targetX = 40;
  private targetY = 40.35;
  private targetZoom = 54;

  private vx = 0;
  private vy = 0;
  private animatingFocus = false;

  private followState: { entityId: EntityId; kind: 'villager' | 'pet' } | null = null;

  private cssWidth = 1280;
  private cssHeight = 800;
  private isCompact = false;
  private layoutMode: CameraLayoutMode = 'desktop';
  private minZoom = MIN_ZOOM_FLOOR;
  private defaultZoom = 54;
  private maxZoom = MIN_MAX_ZOOM;
  private initialized = false;

  constructor(width = 80, height = 80, homeX = width * 0.5, homeY = height * 0.5) {
    this.setWorldBounds(width, height, homeX, homeY);
  }

  public setWorldBounds(width: number, height: number, homeX: number, homeY: number): void {
    this.worldWidth = Math.max(16, Math.round(width));
    this.worldHeight = Math.max(16, Math.round(height));
    this.homeX = clamp(homeX, 1, this.worldWidth - 1);
    this.homeY = clamp(homeY, 1, this.worldHeight - 1);

    this.recomputeZoomLimits();
    this.x = this.homeX;
    this.y = this.homeY;
    this.targetX = this.homeX;
    this.targetY = this.homeY;
    this.vx = 0;
    this.vy = 0;
    this.animatingFocus = false;
    this.followState = null;

    const clamped = this.clampCenterForZoom(this.x, this.y, this.zoom);
    this.x = clamped.x;
    this.y = clamped.y;
    this.targetX = clamped.x;
    this.targetY = clamped.y;
  }

  public resize(cssWidth: number, cssHeight: number, isCompact?: boolean): void {
    this.cssWidth = Math.max(1, cssWidth);
    this.cssHeight = Math.max(1, cssHeight);

    const compactLandscape = isCompactLandscapeViewport(this.cssWidth, this.cssHeight);
    const compact = isCompact ?? isCompactCameraViewport(this.cssWidth, this.cssHeight);
    this.isCompact = compact;

    const nextLayoutMode: CameraLayoutMode = compactLandscape
      ? 'compact-landscape'
      : compact
        ? 'portrait'
        : 'desktop';

    const prevDefaultZoom = this.defaultZoom;
    this.recomputeZoomLimits();

    if (!this.initialized) {
      this.initialized = true;
      this.layoutMode = nextLayoutMode;
      this.zoom = this.defaultZoom;
      this.targetZoom = this.defaultZoom;
      const clamped = this.clampCenterForZoom(this.homeX, this.homeY, this.zoom);
      this.x = clamped.x;
      this.y = clamped.y;
      this.targetX = clamped.x;
      this.targetY = clamped.y;
      return;
    }

    const defaultShiftRatio =
      prevDefaultZoom > 0 ? Math.abs(this.defaultZoom - prevDefaultZoom) / prevDefaultZoom : 0;
    if (nextLayoutMode !== this.layoutMode || defaultShiftRatio > 0.28) {
      const ratio = prevDefaultZoom > 0 ? this.zoom / prevDefaultZoom : 1;
      this.layoutMode = nextLayoutMode;
      this.zoom = clamp(this.defaultZoom * clamp(ratio, 0.72, 1.35), this.minZoom, this.maxZoom);
      this.targetZoom = this.zoom;
    } else {
      this.zoom = clamp(this.zoom, this.minZoom, this.maxZoom);
      this.targetZoom = clamp(this.targetZoom, this.minZoom, this.maxZoom);
    }

    const cur = this.clampCenterForZoom(this.x, this.y, this.zoom);
    this.x = cur.x;
    this.y = cur.y;
    const tgt = this.clampCenterForZoom(this.targetX, this.targetY, this.targetZoom);
    this.targetX = tgt.x;
    this.targetY = tgt.y;
  }

  private recomputeZoomLimits(): void {
    this.minZoom = MIN_ZOOM_FLOOR;

    const compactLandscape = isCompactLandscapeViewport(this.cssWidth, this.cssHeight);
    const rawDefault = compactLandscape
      ? clamp(Math.min(this.cssWidth / 17.5, this.cssHeight / 8.8), 36, 54)
      : this.isCompact
        ? clamp(this.cssWidth / 9.5, 38, 54)
        : clamp(Math.min(this.cssWidth / 22, this.cssHeight / 13.5), 44, 78);

    this.maxZoom = Math.max(MIN_MAX_ZOOM, rawDefault * 2.1);
    this.defaultZoom = clamp(rawDefault, this.minZoom, this.maxZoom);
  }

  public update(dtSeconds: number, followTarget?: { x: number; y: number } | null): void {
    const clampedDt = clamp(Number.isFinite(dtSeconds) ? dtSeconds : 0, 0, 0.08);
    if (clampedDt <= 0) return;

    // Entity-follow mode overrides idle/focus gently until cancelled by user pan
    if (this.followState && followTarget) {
      const clampedFollow = this.clampCenterForZoom(followTarget.x, followTarget.y, this.zoom);
      const alpha = 1 - Math.exp(-clampedDt * 8.5);
      this.x += (clampedFollow.x - this.x) * alpha;
      this.y += (clampedFollow.y - this.y) * alpha;
      this.targetX = clampedFollow.x;
      this.targetY = clampedFollow.y;
      if (this.animatingFocus) {
        this.zoom += (this.targetZoom - this.zoom) * alpha;
        if (Math.abs(this.targetZoom - this.zoom) < 0.08) {
          this.zoom = this.targetZoom;
          this.animatingFocus = false;
        }
      }
      return;
    }

    if (this.animatingFocus) {
      const alpha = 1 - Math.exp(-clampedDt * 9.5);
      this.zoom += (this.targetZoom - this.zoom) * alpha;
      this.x += (this.targetX - this.x) * alpha;
      this.y += (this.targetY - this.y) * alpha;

      const clamped = this.clampCenterForZoom(this.x, this.y, this.zoom);
      this.x = clamped.x;
      this.y = clamped.y;

      if (
        Math.abs(this.targetX - this.x) < 0.004 &&
        Math.abs(this.targetY - this.y) < 0.004 &&
        Math.abs(this.targetZoom - this.zoom) < Math.max(0.1, this.zoom * 0.002)
      ) {
        this.x = this.targetX;
        this.y = this.targetY;
        this.zoom = this.targetZoom;
        this.animatingFocus = false;
      }
      return;
    }

    if (Math.abs(this.vx) > 0.015 || Math.abs(this.vy) > 0.015) {
      const nextX = this.x + this.vx * clampedDt;
      const nextY = this.y + this.vy * clampedDt;
      const clamped = this.clampCenterForZoom(nextX, nextY, this.zoom);

      if (Math.abs(clamped.x - nextX) > 1e-4) this.vx = 0;
      if (Math.abs(clamped.y - nextY) > 1e-4) this.vy = 0;

      this.x = clamped.x;
      this.y = clamped.y;
      this.targetX = clamped.x;
      this.targetY = clamped.y;

      const decay = Math.exp(-clampedDt * 7.5);
      this.vx *= decay;
      this.vy *= decay;

      if (Math.abs(this.vx) <= 0.015) this.vx = 0;
      if (Math.abs(this.vy) <= 0.015) this.vy = 0;
    }
  }

  public panByScreenDelta(dxPx: number, dyPx: number): void {
    if (this.zoom <= 0) return;
    this.animatingFocus = false;
    this.followState = null;
    this.vx = 0;
    this.vy = 0;
    const next = this.clampCenterForZoom(
      this.x - dxPx / this.zoom,
      this.y - dyPx / this.zoom,
      this.zoom,
    );
    this.x = next.x;
    this.y = next.y;
    this.targetX = next.x;
    this.targetY = next.y;
    this.targetZoom = this.zoom;
  }

  public panByWorldDelta(dxWorld: number, dyWorld: number): void {
    this.animatingFocus = false;
    this.followState = null;
    this.vx = 0;
    this.vy = 0;
    const next = this.clampCenterForZoom(this.x + dxWorld, this.y + dyWorld, this.zoom);
    this.x = next.x;
    this.y = next.y;
    this.targetX = next.x;
    this.targetY = next.y;
    this.targetZoom = this.zoom;
  }

  public fling(vxPxPerSec: number, vyPxPerSec: number): void {
    if (this.zoom <= 0) return;
    this.animatingFocus = false;
    this.followState = null;
    const rawVx = -vxPxPerSec / this.zoom;
    const rawVy = -vyPxPerSec / this.zoom;
    const speed = Math.hypot(rawVx, rawVy);
    if (speed > MAX_FLING_TILES_PER_SEC) {
      const scale = MAX_FLING_TILES_PER_SEC / speed;
      this.vx = rawVx * scale;
      this.vy = rawVy * scale;
    } else {
      this.vx = rawVx;
      this.vy = rawVy;
    }
  }

  public zoomAtScreenPoint(factor: number, sx: number, sy: number): void {
    if (!Number.isFinite(factor) || factor <= 0) return;
    const prevZoom = this.zoom;
    const nextZoom = clamp(prevZoom * factor, this.minZoom, this.maxZoom);
    if (Math.abs(nextZoom - prevZoom) < 1e-5) return;

    const anchorWorldX = (sx - this.cssWidth * 0.5) / prevZoom + this.x;
    const anchorWorldY = (sy - this.cssHeight * 0.5) / prevZoom + this.y;

    this.animatingFocus = false;
    this.vx = 0;
    this.vy = 0;
    this.zoom = nextZoom;
    this.targetZoom = nextZoom;

    const rawX = anchorWorldX - (sx - this.cssWidth * 0.5) / nextZoom;
    const rawY = anchorWorldY - (sy - this.cssHeight * 0.5) / nextZoom;
    const clamped = this.clampCenterForZoom(rawX, rawY, nextZoom);
    this.x = clamped.x;
    this.y = clamped.y;
    this.targetX = clamped.x;
    this.targetY = clamped.y;
  }

  public zoomStep(sign: 1 | -1): void {
    const base = this.animatingFocus ? this.targetZoom : this.zoom;
    const stepFactor = sign > 0 ? 1.24 : 1 / 1.24;
    const nextZoom = clamp(base * stepFactor, this.minZoom, this.maxZoom);
    const focusX = this.animatingFocus ? this.targetX : this.x;
    const focusY = this.animatingFocus ? this.targetY : this.y;
    this.focusOn(focusX, focusY, nextZoom);
  }

  public focusOn(wx: number, wy: number, zoom?: number): void {
    const nextZoom =
      zoom !== undefined
        ? clamp(zoom, this.minZoom, this.maxZoom)
        : this.animatingFocus
          ? this.targetZoom
          : this.zoom;
    const clamped = this.clampCenterForZoom(wx, wy, nextZoom);
    this.targetX = clamped.x;
    this.targetY = clamped.y;
    this.targetZoom = nextZoom;
    this.vx = 0;
    this.vy = 0;
    this.animatingFocus = true;
  }

  public setCenterImmediate(wx: number, wy: number): void {
    this.animatingFocus = false;
    this.followState = null;
    this.vx = 0;
    this.vy = 0;
    const next = this.clampCenterForZoom(wx, wy, this.zoom);
    this.x = next.x;
    this.y = next.y;
    this.targetX = next.x;
    this.targetY = next.y;
    this.targetZoom = this.zoom;
  }

  public resetToHome(): void {
    this.followState = null;
    this.focusOn(this.homeX, this.homeY, this.defaultZoom);
  }

  public follow(entityId: EntityId | null, kind: 'villager' | 'pet' | null): void {
    if (entityId === null || entityId <= 0 || kind === null) {
      this.followState = null;
      return;
    }
    this.followState = { entityId, kind };
    this.vx = 0;
    this.vy = 0;
  }

  public getFollowTarget(): { entityId: EntityId; kind: 'villager' | 'pet' } | null {
    return this.followState ? { ...this.followState } : null;
  }

  public screenToWorld(sx: number, sy: number): { wx: number; wy: number } {
    const safeZoom = Math.max(1e-3, this.zoom);
    return {
      wx: (sx - this.cssWidth * 0.5) / safeZoom + this.x,
      wy: (sy - this.cssHeight * 0.5) / safeZoom + this.y,
    };
  }

  public worldToScreen(wx: number, wy: number): { sx: number; sy: number } {
    return {
      sx: this.cssWidth * 0.5 + (wx - this.x) * this.zoom,
      sy: this.cssHeight * 0.5 + (wy - this.y) * this.zoom,
    };
  }

  public getViewport(): CameraViewport {
    const originX = this.cssWidth * 0.5 - this.x * this.zoom;
    const originY = this.cssHeight * 0.5 - this.y * this.zoom;
    const minCol = clamp(Math.floor((0 - originX) / this.zoom), 0, this.worldWidth - 1);
    const maxCol = clamp(Math.ceil((this.cssWidth - originX) / this.zoom), 0, this.worldWidth - 1);
    const minRow = clamp(Math.floor((0 - originY) / this.zoom), 0, this.worldHeight - 1);
    const maxRow = clamp(Math.ceil((this.cssHeight - originY) / this.zoom), 0, this.worldHeight - 1);

    return {
      x: this.x,
      y: this.y,
      zoom: this.zoom,
      cssWidth: this.cssWidth,
      cssHeight: this.cssHeight,
      minCol,
      maxCol,
      minRow,
      maxRow,
    };
  }

  public getHalfVisibleCols(): number {
    return (this.cssWidth * 0.5) / Math.max(1, this.zoom);
  }

  public getOrigin(): { originX: number; originY: number } {
    return {
      originX: this.cssWidth * 0.5 - this.x * this.zoom,
      originY: this.cssHeight * 0.5 - this.y * this.zoom,
    };
  }

  public getMinZoom(): number {
    return this.minZoom;
  }

  public getDefaultZoom(): number {
    return this.defaultZoom;
  }

  public getMaxZoom(): number {
    return this.maxZoom;
  }

  public getWorldBounds(): { width: number; height: number; homeX: number; homeY: number } {
    return {
      width: this.worldWidth,
      height: this.worldHeight,
      homeX: this.homeX,
      homeY: this.homeY,
    };
  }

  private clampCenterForZoom(cx: number, cy: number, zoom: number): { x: number; y: number } {
    const halfW = (this.cssWidth * 0.5) / Math.max(1, zoom);
    const halfH = (this.cssHeight * 0.5) / Math.max(1, zoom);

    let clampedX: number;
    if (halfW >= this.worldWidth * 0.5 + SOFT_OVERSCROLL_TILES * 0.5) {
      clampedX = this.worldWidth * 0.5;
    } else {
      const minX = Math.max(MIN_WORLD_CENTER_MARGIN, halfW - SOFT_OVERSCROLL_TILES);
      const maxX = Math.min(
        this.worldWidth - MIN_WORLD_CENTER_MARGIN,
        this.worldWidth - halfW + SOFT_OVERSCROLL_TILES,
      );
      clampedX = minX <= maxX ? clamp(cx, minX, maxX) : this.worldWidth * 0.5;
    }

    let clampedY: number;
    if (halfH >= this.worldHeight * 0.5 + SOFT_OVERSCROLL_TILES * 0.5) {
      clampedY = this.worldHeight * 0.5;
    } else {
      const minY = Math.max(MIN_WORLD_CENTER_MARGIN, halfH - SOFT_OVERSCROLL_TILES);
      const maxY = Math.min(
        this.worldHeight - MIN_WORLD_CENTER_MARGIN,
        this.worldHeight - halfH + SOFT_OVERSCROLL_TILES,
      );
      clampedY = minY <= maxY ? clamp(cy, minY, maxY) : this.worldHeight * 0.5;
    }

    return { x: clampedX, y: clampedY };
  }
}
