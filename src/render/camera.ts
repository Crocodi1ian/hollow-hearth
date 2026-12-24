import { CABIN_BOUNDS, COLS, ROWS } from '../game/types.ts';
import { clamp } from './palette.ts';

export interface CameraViewport {
  x: number;
  y: number;
  zoom: number;
  cssWidth: number;
  cssHeight: number;
  minCol: number;
  maxCol: number;
  minRow: number;
  maxRow: number;
}

const MIN_MAX_ZOOM = 112;
const SOFT_OVERSCROLL_TILES = 0.75;
const MIN_WORLD_CENTER_MARGIN = 1.5;
const MAX_FLING_TILES_PER_SEC = 28;

export function isCompactLayout(cssWidth: number, cssHeight: number): boolean {
  return cssWidth < 900 || cssHeight < 560;
}

export function isCompactLandscape(cssWidth: number, cssHeight: number): boolean {
  return cssHeight < 560 && cssWidth >= 600;
}

type CameraLayoutMode = 'desktop' | 'portrait' | 'compact-landscape';

export class Camera2D {
  private x: number = CABIN_BOUNDS.centerX;
  private y: number = CABIN_BOUNDS.centerY + 0.35;
  private zoom = 56;

  private targetX: number = CABIN_BOUNDS.centerX;
  private targetY: number = CABIN_BOUNDS.centerY + 0.35;
  private targetZoom = 56;

  private vx = 0;
  private vy = 0;
  private animatingFocus = false;

  private cssWidth = 1280;
  private cssHeight = 800;
  private isMobile = false;
  private layoutMode: CameraLayoutMode = 'desktop';
  private minZoom = 32;
  private defaultZoom = 60;
  private maxZoom = MIN_MAX_ZOOM;
  private initialized = false;

  resize(cssWidth: number, cssHeight: number, isMobile?: boolean): void {
    this.cssWidth = Math.max(1, cssWidth);
    this.cssHeight = Math.max(1, cssHeight);
    const compactLandscape = isCompactLandscape(this.cssWidth, this.cssHeight);
    const compact = isMobile ?? isCompactLayout(this.cssWidth, this.cssHeight);
    this.isMobile = compact;

    const nextLayoutMode: CameraLayoutMode = compactLandscape
      ? 'compact-landscape'
      : compact
        ? 'portrait'
        : 'desktop';

    // Proportional zoom bounds guarantee minZoom <= defaultZoom <= maxZoom
    // from 360x640 mobile all the way to 5120x1440 (32:9) & 3840x2160 (4K TV).
    const fitZoom = Math.max(
      12,
      Math.min(this.cssWidth / (COLS + 1.2), this.cssHeight / (ROWS + 1.2)),
    );
    this.minZoom = fitZoom;
    this.maxZoom = Math.max(MIN_MAX_ZOOM, fitZoom * 2.5);

    const rawDefault = compactLandscape
      ? clamp(Math.min(this.cssWidth / 15.5, this.cssHeight / 8.2), 38, 56)
      : compact
        ? clamp(this.cssWidth / 8.5, 42, 56)
        : Math.max(fitZoom, Math.min(this.cssWidth / 14.5, this.cssHeight / 10.2));

    const prevDefaultZoom = this.defaultZoom;
    this.defaultZoom = clamp(rawDefault, this.minZoom, this.maxZoom);

    if (!this.initialized) {
      this.initialized = true;
      this.layoutMode = nextLayoutMode;
      this.zoom = this.defaultZoom;
      this.targetZoom = this.defaultZoom;
      this.x = CABIN_BOUNDS.centerX;
      this.y = CABIN_BOUNDS.centerY + 0.35;
      const clamped = this.clampCenterForZoom(this.x, this.y, this.zoom);
      this.x = clamped.x;
      this.y = clamped.y;
      this.targetX = clamped.x;
      this.targetY = clamped.y;
      return;
    }

    // If device rotated or moved to a very different viewport class (e.g. phone rotation or 4K resize), adapt zoom cleanly
    const defaultShiftRatio =
      prevDefaultZoom > 0 ? Math.abs(this.defaultZoom - prevDefaultZoom) / prevDefaultZoom : 0;
    if (nextLayoutMode !== this.layoutMode || defaultShiftRatio > 0.28) {
      const ratio = prevDefaultZoom > 0 ? this.zoom / prevDefaultZoom : 1;
      this.layoutMode = nextLayoutMode;
      this.zoom = clamp(this.defaultZoom * clamp(ratio, 0.75, 1.35), this.minZoom, this.maxZoom);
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

  panByScreenDelta(dxPx: number, dyPx: number): void {
    if (this.zoom <= 0) return;
    this.animatingFocus = false;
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

  panByWorldDelta(dxWorld: number, dyWorld: number): void {
    this.animatingFocus = false;
    this.vx = 0;
    this.vy = 0;
    const next = this.clampCenterForZoom(this.x + dxWorld, this.y + dyWorld, this.zoom);
    this.x = next.x;
    this.y = next.y;
    this.targetX = next.x;
    this.targetY = next.y;
    this.targetZoom = this.zoom;
  }

  setCenterImmediate(worldX: number, worldY: number): void {
    this.animatingFocus = false;
    this.vx = 0;
    this.vy = 0;
    const next = this.clampCenterForZoom(worldX, worldY, this.zoom);
    this.x = next.x;
    this.y = next.y;
    this.targetX = next.x;
    this.targetY = next.y;
    this.targetZoom = this.zoom;
  }

  fling(vxPxPerSec: number, vyPxPerSec: number): void {
    if (this.zoom <= 0) return;
    this.animatingFocus = false;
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

  zoomAtScreenPoint(factor: number, screenX: number, screenY: number): void {
    if (!Number.isFinite(factor) || factor <= 0) return;
    const prevZoom = this.zoom;
    const nextZoom = clamp(prevZoom * factor, this.minZoom, this.maxZoom);
    if (Math.abs(nextZoom - prevZoom) < 1e-5) return;

    const anchorWorldX = (screenX - this.cssWidth * 0.5) / prevZoom + this.x;
    const anchorWorldY = (screenY - this.cssHeight * 0.5) / prevZoom + this.y;

    this.animatingFocus = false;
    this.vx = 0;
    this.vy = 0;
    this.zoom = nextZoom;
    this.targetZoom = nextZoom;

    const rawX = anchorWorldX - (screenX - this.cssWidth * 0.5) / nextZoom;
    const rawY = anchorWorldY - (screenY - this.cssHeight * 0.5) / nextZoom;
    const clamped = this.clampCenterForZoom(rawX, rawY, nextZoom);
    this.x = clamped.x;
    this.y = clamped.y;
    this.targetX = clamped.x;
    this.targetY = clamped.y;
  }

  zoomStep(deltaSign: 1 | -1): void {
    const base = this.animatingFocus ? this.targetZoom : this.zoom;
    const stepFactor = deltaSign > 0 ? 1.22 : 1 / 1.22;
    const nextZoom = clamp(base * stepFactor, this.minZoom, this.maxZoom);
    const focusX = this.animatingFocus ? this.targetX : this.x;
    const focusY = this.animatingFocus ? this.targetY : this.y;
    this.focusOn(focusX, focusY, nextZoom);
  }

  focusOn(worldX: number, worldY: number, zoom?: number): void {
    const nextZoom =
      zoom !== undefined
        ? clamp(zoom, this.minZoom, this.maxZoom)
        : this.animatingFocus
          ? this.targetZoom
          : this.zoom;
    const clamped = this.clampCenterForZoom(worldX, worldY, nextZoom);
    this.targetX = clamped.x;
    this.targetY = clamped.y;
    this.targetZoom = nextZoom;
    this.vx = 0;
    this.vy = 0;
    this.animatingFocus = true;
  }

  resetToCabin(): void {
    this.focusOn(CABIN_BOUNDS.centerX, CABIN_BOUNDS.centerY + 0.35, this.defaultZoom);
  }

  update(dt: number): void {
    const clampedDt = clamp(dt, 0, 0.08);
    if (clampedDt <= 0) return;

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
        Math.abs(this.targetZoom - this.zoom) < Math.max(0.12, this.zoom * 0.002)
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

  worldToScreen(wx: number, wy: number): { x: number; y: number } {
    return {
      x: this.cssWidth * 0.5 + (wx - this.x) * this.zoom,
      y: this.cssHeight * 0.5 + (wy - this.y) * this.zoom,
    };
  }

  screenToWorld(
    sx: number,
    sy: number,
  ): { x: number; y: number; col: number; row: number } | null {
    if (this.zoom <= 0) return null;
    const wx = (sx - this.cssWidth * 0.5) / this.zoom + this.x;
    const wy = (sy - this.cssHeight * 0.5) / this.zoom + this.y;
    if (wx < 0 || wx >= COLS || wy < 0 || wy >= ROWS) {
      return null;
    }
    return {
      x: wx,
      y: wy,
      col: Math.floor(wx),
      row: Math.floor(wy),
    };
  }

  getOrigin(): { originX: number; originY: number } {
    return {
      originX: this.cssWidth * 0.5 - this.x * this.zoom,
      originY: this.cssHeight * 0.5 - this.y * this.zoom,
    };
  }

  getViewport(): CameraViewport {
    const originX = this.cssWidth * 0.5 - this.x * this.zoom;
    const originY = this.cssHeight * 0.5 - this.y * this.zoom;
    const minCol = clamp(Math.floor((0 - originX) / this.zoom), 0, COLS - 1);
    const maxCol = clamp(Math.ceil((this.cssWidth - originX) / this.zoom), 0, COLS - 1);
    const minRow = clamp(Math.floor((0 - originY) / this.zoom), 0, ROWS - 1);
    const maxRow = clamp(Math.ceil((this.cssHeight - originY) / this.zoom), 0, ROWS - 1);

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

  getMinZoom(): number {
    return this.minZoom;
  }

  getDefaultZoom(): number {
    return this.defaultZoom;
  }

  getMaxZoom(): number {
    return this.maxZoom;
  }

  getZoom(): number {
    return this.zoom;
  }

  isMobileViewport(): boolean {
    return this.isMobile;
  }

  isCompactLandscapeViewport(): boolean {
    return this.layoutMode === 'compact-landscape';
  }

  getHalfVisibleCols(): number {
    return (this.cssWidth * 0.5) / Math.max(1, this.zoom);
  }

  getDistanceToCabin(): number {
    return Math.hypot(this.x - CABIN_BOUNDS.centerX, this.y - CABIN_BOUNDS.centerY);
  }

  private clampCenterForZoom(
    cx: number,
    cy: number,
    zoom: number,
  ): { x: number; y: number } {
    const halfW = (this.cssWidth * 0.5) / Math.max(1, zoom);
    const halfH = (this.cssHeight * 0.5) / Math.max(1, zoom);

    let clampedX: number;
    if (halfW >= COLS * 0.5 + SOFT_OVERSCROLL_TILES * 0.5) {
      clampedX = COLS * 0.5;
    } else {
      const minX = Math.max(MIN_WORLD_CENTER_MARGIN, halfW - SOFT_OVERSCROLL_TILES);
      const maxX = Math.min(COLS - MIN_WORLD_CENTER_MARGIN, COLS - halfW + SOFT_OVERSCROLL_TILES);
      clampedX = minX <= maxX ? clamp(cx, minX, maxX) : COLS * 0.5;
    }

    let clampedY: number;
    if (halfH >= ROWS * 0.5 + SOFT_OVERSCROLL_TILES * 0.5) {
      clampedY = ROWS * 0.5;
    } else {
      const minY = Math.max(MIN_WORLD_CENTER_MARGIN, halfH - SOFT_OVERSCROLL_TILES);
      const maxY = Math.min(ROWS - MIN_WORLD_CENTER_MARGIN, ROWS - halfH + SOFT_OVERSCROLL_TILES);
      clampedY = minY <= maxY ? clamp(cy, minY, maxY) : ROWS * 0.5;
    }

    return { x: clampedX, y: clampedY };
  }
}
