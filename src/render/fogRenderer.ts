import type { CameraViewport } from '../platform/types.ts';
import type { WorldSnapshot } from '../sim/state.ts';
import type { WorldGrid } from '../world/types.ts';
import type { OffscreenCtx2D, OffscreenSurface } from './chunkCache.ts';
import { clamp, hexToRgb, lerp, packRgba32, PALETTE, rgba, type TimeMood } from './palette.ts';

const WISP_PATTERN_SIZE = 256;
const SHRINE_GLOW_SPRITE_SIZE = 96;

function createOffscreen(
  w: number,
  h: number,
): { canvas: OffscreenSurface; ctx: OffscreenCtx2D } | null {
  const width = Math.max(1, Math.round(w));
  const height = Math.max(1, Math.round(h));
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (ctx) return { canvas, ctx };
  }
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) return { canvas, ctx };
  }
  return null;
}

/**
 * Pass 5 Dual-Layer Fog Renderer:
 * - World-space 2px/tile fog density canvas (160x160 for 80x80 island) packed via Uint32Array
 *   ONLY when grid.fogVersion updates (4Hz!) for zero CPU overhead at 120fps.
 * - Pre-baked seamless 256x256 organic mist wisp texture tiled in two counter-drifting layers
 *   strictly inside fogged regions via quarter-res source-atop compositing.
 * - Soft glowing horizon Shrine silhouettes peeking through Ancient Miasma.
 */
export class FogRenderer {
  private fogCanvas: OffscreenSurface | null = null;
  private fogCtx: OffscreenCtx2D | null = null;
  private fogImageData: ImageData | null = null;
  private fogPixels32: Uint32Array | null = null;
  private fogGridW = 0;
  private fogGridH = 0;
  private lastFogVersion = -1;
  private lastMoonKey = '';

  private compCanvas: OffscreenSurface | null = null;
  private compCtx: OffscreenCtx2D | null = null;
  private compW = 0;
  private compH = 0;

  private wispCanvas: OffscreenSurface | null = null;
  private wispPattern: CanvasPattern | null = null;

  private shrineAmethystGlow: OffscreenSurface | null = null;
  private shrineGoldGlow: OffscreenSurface | null = null;

  public resize(cssWidth: number, cssHeight: number): void {
    const targetW = Math.max(16, Math.round(cssWidth * 0.25));
    const targetH = Math.max(16, Math.round(cssHeight * 0.25));
    if (this.compCanvas && this.compW === targetW && this.compH === targetH) return;

    const surface = createOffscreen(targetW, targetH);
    if (!surface) return;
    this.compCanvas = surface.canvas;
    this.compCtx = surface.ctx;
    this.compW = targetW;
    this.compH = targetH;
    this.wispPattern = this.wispCanvas ? this.compCtx.createPattern(this.wispCanvas, 'repeat') : null;
  }

  private ensureWispTexture(): void {
    if (this.wispCanvas) return;
    const surface = createOffscreen(WISP_PATTERN_SIZE, WISP_PATTERN_SIZE);
    if (!surface) return;

    const { canvas, ctx } = surface;
    const img = ctx.createImageData(WISP_PATTERN_SIZE, WISP_PATTERN_SIZE);
    const px32 = new Uint32Array(img.data.buffer);
    const tau = Math.PI * 2;

    // Seamless periodic trigonometric cloud FBM (wraps seamlessly at 256x256 edges!)
    for (let y = 0; y < WISP_PATTERN_SIZE; y++) {
      const ny = (y / WISP_PATTERN_SIZE) * tau;
      for (let x = 0; x < WISP_PATTERN_SIZE; x++) {
        const nx = (x / WISP_PATTERN_SIZE) * tau;
        const v1 = Math.sin(nx * 2 + Math.cos(ny * 2)) * 0.5 + 0.5;
        const v2 = Math.cos(ny * 3 - Math.sin(nx * 3 + 1.1)) * 0.5 + 0.5;
        const v3 = Math.sin((nx + ny) * 5 + 0.6) * 0.5 + 0.5;
        const v4 = Math.cos((nx * 4 - ny * 5) + 2.3) * 0.5 + 0.5;
        const cloud = v1 * 0.42 + v2 * 0.3 + v3 * 0.18 + v4 * 0.1;
        const wispy = Math.pow(clamp((cloud - 0.32) / 0.68, 0, 1), 1.45);
        const alpha = Math.round(wispy * 92);
        px32[y * WISP_PATTERN_SIZE + x] = packRgba32(215, 224, 245, alpha);
      }
    }

    ctx.putImageData(img, 0, 0);
    this.wispCanvas = canvas;
    if (this.compCtx) {
      this.wispPattern = this.compCtx.createPattern(canvas, 'repeat');
    }
  }

  private ensureFogBuffer(grid: WorldGrid): boolean {
    const texW = grid.width * 2;
    const texH = grid.height * 2;
    if (this.fogCanvas && this.fogGridW === grid.width && this.fogGridH === grid.height) {
      return true;
    }

    const surface = createOffscreen(texW, texH);
    if (!surface) return false;
    this.fogCanvas = surface.canvas;
    this.fogCtx = surface.ctx;
    this.fogImageData = surface.ctx.createImageData(texW, texH);
    this.fogPixels32 = new Uint32Array(this.fogImageData.data.buffer);
    this.fogGridW = grid.width;
    this.fogGridH = grid.height;
    this.lastFogVersion = -1;
    return true;
  }

  private updateFogTexels(grid: WorldGrid, mood: TimeMood): void {
    if (!this.fogCtx || !this.fogImageData || !this.fogPixels32) return;

    const w = grid.width;
    const h = grid.height;
    const texW = w * 2;
    const miasma = grid.islandMiasma;
    const sea = grid.seaFogCurr;
    const px32 = this.fogPixels32;

    const miasmaRgb = hexToRgb(mood.miasmaColor);
    const seaRgb = hexToRgb(mood.seaFogColor);

    const sampleM = (tx: number, ty: number): number => {
      const cx = tx < 0 ? 0 : tx >= w ? w - 1 : tx;
      const cy = ty < 0 ? 0 : ty >= h ? h - 1 : ty;
      return miasma[cy * w + cx];
    };
    const sampleS = (tx: number, ty: number): number => {
      const cx = tx < 0 ? 0 : tx >= w ? w - 1 : tx;
      const cy = ty < 0 ? 0 : ty >= h ? h - 1 : ty;
      return sea[cy * w + cx];
    };

    // Pack 2x2 sub-texels per tile with smooth neighbor averaging so bilinear upscale looks painterly
    for (let ty = 0; ty < h; ty++) {
      for (let tx = 0; tx < w; tx++) {
        const idx = ty * w + tx;
        const mC = miasma[idx];
        const sC = sea[idx];

        const mN = sampleM(tx, ty - 1);
        const mS = sampleM(tx, ty + 1);
        const mW = sampleM(tx - 1, ty);
        const mE = sampleM(tx + 1, ty);

        const sN = sampleS(tx, ty - 1);
        const sS = sampleS(tx, ty + 1);
        const sW = sampleS(tx - 1, ty);
        const sE = sampleS(tx + 1, ty);

        const subM = [
          mC * 0.6 + (mN + mW) * 0.2,
          mC * 0.6 + (mN + mE) * 0.2,
          mC * 0.6 + (mS + mW) * 0.2,
          mC * 0.6 + (mS + mE) * 0.2,
        ];
        const subS = [
          sC * 0.6 + (sN + sW) * 0.2,
          sC * 0.6 + (sN + sE) * 0.2,
          sC * 0.6 + (sS + sW) * 0.2,
          sC * 0.6 + (sS + sE) * 0.2,
        ];

        for (let q = 0; q < 4; q++) {
          const sx = tx * 2 + (q & 1);
          const sy = ty * 2 + (q >>> 1);
          const m = clamp(subM[q], 0, 1);
          const s = clamp(subS[q], 0, 1);

          // Combine Layer A Miasma (deep lavender-charcoal) + Layer B Sea-Fog (eerie sea-teal)
          const mAlpha = m * 0.84;
          const sAlpha = s * 0.78;
          const combinedAlpha = clamp(1 - (1 - mAlpha) * (1 - sAlpha), 0, 0.92);

          if (combinedAlpha <= 0.008) {
            px32[sy * texW + sx] = 0;
            continue;
          }

          const seaRatio = sAlpha / Math.max(0.001, mAlpha + sAlpha);
          const r = lerp(miasmaRgb.r, seaRgb.r, seaRatio);
          const g = lerp(miasmaRgb.g, seaRgb.g, seaRatio);
          const b = lerp(miasmaRgb.b, seaRgb.b, seaRatio);
          px32[sy * texW + sx] = packRgba32(r, g, b, combinedAlpha * 255);
        }
      }
    }

    this.fogCtx.putImageData(this.fogImageData, 0, 0);
  }

  public renderFog(
    ctx: CanvasRenderingContext2D,
    snapshot: WorldSnapshot,
    viewport: CameraViewport,
    originX: number,
    originY: number,
    mood: TimeMood,
    timeSec: number,
    reducedMotion: boolean,
  ): void {
    const grid = snapshot.grid;
    if (!this.ensureFogBuffer(grid)) return;
    this.ensureWispTexture();
    this.resize(viewport.cssWidth, viewport.cssHeight);

    const moonKey = `${mood.moonModifier}:${mood.nightFactor > 0.5 ? 1 : 0}`;
    if (grid.fogVersion !== this.lastFogVersion || moonKey !== this.lastMoonKey) {
      this.updateFogTexels(grid, mood);
      this.lastFogVersion = grid.fogVersion;
      this.lastMoonKey = moonKey;
    }

    if (!this.fogCanvas) return;

    const worldLeft = (0 - originX) / viewport.zoom;
    const worldTop = (0 - originY) / viewport.zoom;
    const worldRight = (viewport.cssWidth - originX) / viewport.zoom;
    const worldBottom = (viewport.cssHeight - originY) / viewport.zoom;

    const srcX = clamp(worldLeft * 2, 0, grid.width * 2);
    const srcY = clamp(worldTop * 2, 0, grid.height * 2);
    const srcR = clamp(worldRight * 2, 0, grid.width * 2);
    const srcB = clamp(worldBottom * 2, 0, grid.height * 2);
    const srcW = srcR - srcX;
    const srcH = srcB - srcY;

    if (srcW > 0.01 && srcH > 0.01) {
      const dstX = originX + (srcX * 0.5) * viewport.zoom;
      const dstY = originY + (srcY * 0.5) * viewport.zoom;
      const dstW = (srcW * 0.5) * viewport.zoom;
      const dstH = (srcH * 0.5) * viewport.zoom;

      if (this.compCanvas && this.compCtx && this.wispPattern) {
        const cctx = this.compCtx;
        const sxScale = this.compW / Math.max(1, viewport.cssWidth);
        const syScale = this.compH / Math.max(1, viewport.cssHeight);

        cctx.save();
        cctx.globalCompositeOperation = 'source-over';
        cctx.clearRect(0, 0, this.compW, this.compH);
        cctx.imageSmoothingEnabled = true;
        cctx.imageSmoothingQuality = 'high';
        cctx.drawImage(
          this.fogCanvas,
          srcX,
          srcY,
          srcW,
          srcH,
          dstX * sxScale,
          dstY * syScale,
          dstW * sxScale,
          dstH * syScale,
        );

        // Two counter-drifting seamless wisp layers masked STRICTLY inside fog density!
        // originX/Y already move with the world origin on screen, so + originX/Y keeps wisps world-locked.
        cctx.globalCompositeOperation = 'source-atop';
        const driftScale = reducedMotion ? 0 : 1;
        const wrapPattern = (v: number): number => ((v % WISP_PATTERN_SIZE) + WISP_PATTERN_SIZE) % WISP_PATTERN_SIZE;
        const drift1X = wrapPattern(timeSec * 8.5 * driftScale + originX * sxScale);
        const drift1Y = wrapPattern(timeSec * 4.2 * driftScale + originY * syScale);
        cctx.save();
        cctx.globalAlpha = 0.45;
        cctx.translate(drift1X, drift1Y);
        cctx.fillStyle = this.wispPattern;
        cctx.fillRect(-WISP_PATTERN_SIZE, -WISP_PATTERN_SIZE, this.compW + WISP_PATTERN_SIZE * 2, this.compH + WISP_PATTERN_SIZE * 2);
        cctx.restore();

        const drift2X = wrapPattern(-timeSec * 6.0 * driftScale + originX * sxScale);
        const drift2Y = wrapPattern(timeSec * 5.4 * driftScale + originY * syScale);
        cctx.save();
        cctx.globalAlpha = 0.3;
        cctx.translate(drift2X, drift2Y);
        cctx.fillStyle = this.wispPattern;
        cctx.fillRect(-WISP_PATTERN_SIZE, -WISP_PATTERN_SIZE, this.compW + WISP_PATTERN_SIZE * 2, this.compH + WISP_PATTERN_SIZE * 2);
        cctx.restore();
        cctx.restore();

        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(this.compCanvas, 0, 0, viewport.cssWidth, viewport.cssHeight);
        ctx.restore();
      } else {
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(this.fogCanvas, srcX, srcY, srcW, srcH, dstX, dstY, dstW, dstH);
        ctx.restore();
      }
    }

    // Horizon Shrine Glows peeking softly through the Ancient Miasma!
    this.drawHorizonShrineGlows(ctx, snapshot, viewport, originX, originY, timeSec);
  }

  private ensureShrineGlowSprites(): void {
    if (this.shrineAmethystGlow && this.shrineGoldGlow) return;
    const size = SHRINE_GLOW_SPRITE_SIZE;
    const half = size * 0.5;

    const bakeGlow = (stops: readonly [number, string][]): OffscreenSurface | null => {
      const surface = createOffscreen(size, size);
      if (!surface) return null;
      const { canvas, ctx } = surface;
      const grad = ctx.createRadialGradient(half, half, 2, half, half, half);
      for (let i = 0; i < stops.length; i++) {
        grad.addColorStop(stops[i][0], stops[i][1]);
      }
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
      return canvas;
    };

    // Warm amethyst + hearth-amber feathered halo for veiled Biome Shrines (baked once!)
    this.shrineAmethystGlow = bakeGlow([
      [0.0, 'rgba(255, 232, 174, 0.95)'],
      [0.18, 'rgba(245, 174, 112, 0.65)'],
      [0.42, 'rgba(178, 124, 248, 0.38)'],
      [0.72, 'rgba(130, 84, 214, 0.13)'],
      [1.0, 'rgba(130, 84, 214, 0.0)'],
    ]);

    // Radiant golden beacon halo for Sunken Lighthouse Cape (baked once!)
    this.shrineGoldGlow = bakeGlow([
      [0.0, 'rgba(255, 246, 206, 0.96)'],
      [0.22, 'rgba(255, 202, 98, 0.72)'],
      [0.52, 'rgba(244, 148, 62, 0.34)'],
      [0.78, 'rgba(224, 118, 52, 0.11)'],
      [1.0, 'rgba(224, 118, 52, 0.0)'],
    ]);
  }

  private drawHorizonShrineGlows(
    ctx: CanvasRenderingContext2D,
    snapshot: WorldSnapshot,
    viewport: CameraViewport,
    originX: number,
    originY: number,
    timeSec: number,
  ): void {
    this.ensureShrineGlowSprites();
    const grid = snapshot.grid;
    const z = viewport.zoom;

    ctx.save();
    for (const sh of snapshot.shrines.values()) {
      if (sh.cleansed) continue;
      if (sh.tx < 0 || sh.ty < 0 || sh.tx >= grid.width || sh.ty >= grid.height) continue;
      const miasma = grid.islandMiasma[sh.ty * grid.width + sh.tx];
      if (miasma < 0.25) continue;

      const distToCabin = Math.hypot(sh.tx - snapshot.cabinCenterX, sh.ty - snapshot.cabinCenterY);
      if (!sh.discovered && distToCabin > 20) continue;

      const sx = originX + (sh.tx + 0.5) * z;
      const sy = originY + (sh.ty + 0.5) * z;
      if (sx < -z * 3.5 || sx > viewport.cssWidth + z * 3.5 || sy < -z * 3.5 || sy > viewport.cssHeight + z * 3.5) {
        continue;
      }

      const isLighthouse = sh.shrineId === 'sunken_lighthouse_cape';
      const phase = timeSec * 2.2 + sh.tx * 0.7 + sh.ty * 0.4;
      const breathe = 0.5 + Math.sin(phase) * 0.5; // [0..1]
      const glowSprite = isLighthouse ? this.shrineGoldGlow : this.shrineAmethystGlow;
      const primaryColor = isLighthouse ? PALETTE.hearthGold : '#c89bff';
      const accentColor = isLighthouse ? PALETTE.hearthCore : PALETTE.hearthGold;

      // 1. Soft feathered mystical radial bloom (pre-baked sprite, zero hard circle edges!)
      if (glowSprite) {
        const haloR = z * (1.75 + breathe * 0.38);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.58 + breathe * 0.26;
        ctx.drawImage(glowSprite, sx - haloR, sy - haloR, haloR * 2, haloR * 2);
        ctx.restore();
      }

      // 2. Delicate rotating twin runic arcs framing the crest
      const arcR = z * (0.52 + breathe * 0.08);
      const rot = timeSec * 0.55 + sh.tx;
      ctx.strokeStyle = rgba(primaryColor, 0.32 + breathe * 0.22);
      ctx.lineWidth = Math.max(1.25, z * 0.036);
      ctx.beginPath();
      ctx.arc(sx, sy, arcR, rot, rot + Math.PI * 0.58);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(sx, sy, arcR, rot + Math.PI, rot + Math.PI * 1.58);
      ctx.stroke();

      // 3. Glowing 4-point runic star / diamond crest
      const crestH = z * (0.38 + breathe * 0.07);
      const crestW = z * (0.24 + breathe * 0.04);
      const pinch = z * 0.085;
      ctx.fillStyle = rgba(primaryColor, 0.34 + breathe * 0.24);
      ctx.strokeStyle = rgba(accentColor, 0.72 + breathe * 0.22);
      ctx.lineWidth = Math.max(1.2, z * 0.032);
      ctx.beginPath();
      ctx.moveTo(sx, sy - crestH);
      ctx.lineTo(sx + pinch, sy - pinch);
      ctx.lineTo(sx + crestW, sy);
      ctx.lineTo(sx + pinch, sy + pinch);
      ctx.lineTo(sx, sy + crestH);
      ctx.lineTo(sx - pinch, sy + pinch);
      ctx.lineTo(sx - crestW, sy);
      ctx.lineTo(sx - pinch, sy - pinch);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Inner warm glowing hearth-amber diamond core
      const coreR = z * (0.11 + breathe * 0.03);
      ctx.fillStyle = rgba(PALETTE.hearthCore, 0.85 + breathe * 0.15);
      ctx.beginPath();
      ctx.moveTo(sx, sy - coreR * 1.3);
      ctx.lineTo(sx + coreR, sy);
      ctx.lineTo(sx, sy + coreR * 1.3);
      ctx.lineTo(sx - coreR, sy);
      ctx.closePath();
      ctx.fill();

      // 4. Three gently orbiting luminous runic motes
      for (let m = 0; m < 3; m++) {
        const angle = timeSec * (0.85 + m * 0.28) + m * ((Math.PI * 2) / 3) + sh.ty;
        const orbitR = z * (0.64 + m * 0.16 + Math.sin(phase + m) * 0.08);
        const mx = sx + Math.cos(angle) * orbitR;
        const my = sy + Math.sin(angle) * orbitR * 0.72 - Math.sin(phase * 0.8 + m) * z * 0.1;
        const moteR = Math.max(1.6, z * (0.045 + (m === 0 ? 0.015 : 0)));
        ctx.fillStyle = rgba(m === 1 ? primaryColor : accentColor, 0.62 + breathe * 0.3);
        ctx.beginPath();
        ctx.arc(mx, my, moteR, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  public dispose(): void {
    this.fogCanvas = null;
    this.fogCtx = null;
    this.fogImageData = null;
    this.fogPixels32 = null;
    this.compCanvas = null;
    this.compCtx = null;
    this.wispCanvas = null;
    this.wispPattern = null;
    this.shrineAmethystGlow = null;
    this.shrineGoldGlow = null;
  }
}
