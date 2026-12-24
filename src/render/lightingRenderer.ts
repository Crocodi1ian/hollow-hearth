import type { CameraViewport } from '../platform/types.ts';
import type { WorldSnapshot } from '../sim/state.ts';
import type { OffscreenCtx2D, OffscreenSurface } from './chunkCache.ts';
import { clamp, lerp, PALETTE, rgba, type TimeMood } from './palette.ts';

type GlowSpriteKind = 'warmHearth' | 'amberLantern' | 'spectralWaystone' | 'torchFlicker';

const GLOW_SPRITE_SIZE = 128;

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
 * Pass 4 Lighting Renderer:
 * - 0.25x viewport offscreen night lightmap (16x fill-rate reduction on 4K & mobile OLEDs)
 * - 4 pre-baked 128x128 radial gradient glow sprites (ZERO per-frame createRadialGradient!)
 * - Soft destination-out light holes + warm additive blooms + rotating Grand Lighthouse sweep beam
 */
export class LightingRenderer {
  private lightCanvas: OffscreenSurface | null = null;
  private lightCtx: OffscreenCtx2D | null = null;
  private lightW = 0;
  private lightH = 0;

  private cutoutSprite: OffscreenSurface | null = null;
  private readonly glowSprites: Partial<Record<GlowSpriteKind, OffscreenSurface | null>> = {};
  private spritesInitialized = false;

  public resize(cssWidth: number, cssHeight: number): void {
    const targetW = Math.max(16, Math.round(cssWidth * 0.25));
    const targetH = Math.max(16, Math.round(cssHeight * 0.25));
    if (this.lightCanvas && this.lightW === targetW && this.lightH === targetH) return;

    const surface = createOffscreen(targetW, targetH);
    if (!surface) return;
    this.lightCanvas = surface.canvas;
    this.lightCtx = surface.ctx;
    this.lightW = targetW;
    this.lightH = targetH;
  }

  private ensureGlowSprites(): void {
    if (this.spritesInitialized) return;
    this.spritesInitialized = true;

    this.cutoutSprite = this.bakeRadialSprite([
      [0, 'rgba(255,255,255,1)'],
      [0.42, 'rgba(255,255,255,0.82)'],
      [0.74, 'rgba(255,255,255,0.28)'],
      [1, 'rgba(255,255,255,0)'],
    ]);

    this.glowSprites.warmHearth = this.bakeRadialSprite([
      [0, rgba(PALETTE.hearthCore, 0.42)],
      [0.32, rgba(PALETTE.hearthGold, 0.24)],
      [0.68, rgba(PALETTE.hearthWarm, 0.08)],
      [1, 'rgba(255,158,66,0)'],
    ]);

    this.glowSprites.amberLantern = this.bakeRadialSprite([
      [0, rgba(PALETTE.hearthGold, 0.36)],
      [0.36, rgba(PALETTE.candleAmber, 0.2)],
      [0.72, rgba(PALETTE.pumpkinBright, 0.06)],
      [1, 'rgba(255,133,51,0)'],
    ]);

    this.glowSprites.spectralWaystone = this.bakeRadialSprite([
      [0, rgba(PALETTE.spectralMint, 0.34)],
      [0.38, rgba(PALETTE.moonLavender, 0.18)],
      [0.75, rgba(PALETTE.wispTeal, 0.06)],
      [1, 'rgba(70,199,186,0)'],
    ]);

    this.glowSprites.torchFlicker = this.bakeRadialSprite([
      [0, rgba(PALETTE.hearthCore, 0.38)],
      [0.35, rgba(PALETTE.pumpkinBright, 0.2)],
      [0.7, rgba(PALETTE.pumpkinMid, 0.06)],
      [1, 'rgba(230,96,30,0)'],
    ]);
  }

  private bakeRadialSprite(stops: readonly [number, string][]): OffscreenSurface | null {
    const surface = createOffscreen(GLOW_SPRITE_SIZE, GLOW_SPRITE_SIZE);
    if (!surface) return null;
    const { canvas, ctx } = surface;
    const half = GLOW_SPRITE_SIZE * 0.5;
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    for (const [offset, color] of stops) {
      grad.addColorStop(offset, color);
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, GLOW_SPRITE_SIZE, GLOW_SPRITE_SIZE);
    return canvas;
  }

  public renderLighting(
    ctx: CanvasRenderingContext2D,
    snapshot: WorldSnapshot,
    viewport: CameraViewport,
    originX: number,
    originY: number,
    alpha: number,
    mood: TimeMood,
    timeSec: number,
    reducedMotion: boolean,
  ): void {
    this.ensureGlowSprites();
    this.resize(viewport.cssWidth, viewport.cssHeight);

    const z = viewport.zoom;

    // 1. Quarter-res night veil with destination-out glow punches
    if (mood.darknessAlpha > 0.02 && this.lightCanvas && this.lightCtx && this.cutoutSprite) {
      const lctx = this.lightCtx;
      const sxScale = this.lightW / Math.max(1, viewport.cssWidth);
      const syScale = this.lightH / Math.max(1, viewport.cssHeight);

      lctx.save();
      lctx.globalCompositeOperation = 'source-over';
      lctx.clearRect(0, 0, this.lightW, this.lightH);
      lctx.fillStyle = rgba(mood.veilColor, mood.darknessAlpha);
      lctx.fillRect(0, 0, this.lightW, this.lightH);

      lctx.globalCompositeOperation = 'destination-out';

      // Static & night-watch light emitters from snapshot.lights
      for (const light of snapshot.lights) {
        const flicker = reducedMotion
          ? 1
          : 1 + Math.sin(timeSec * 6.5 + light.x * 1.7 + light.y * 2.3) * light.flicker;
        const rWorld = Math.max(1.2, light.radius * 0.72 * flicker * mood.warmthGlowMult);
        const cx = (originX + light.x * z) * sxScale;
        const cy = (originY + light.y * z) * syScale;
        const rx = rWorld * z * sxScale;
        const ry = rWorld * z * syScale;
        if (cx + rx < 0 || cx - rx > this.lightW || cy + ry < 0 || cy - ry > this.lightH) {
          continue;
        }
        lctx.drawImage(this.cutoutSprite, cx - rx, cy - ry, rx * 2, ry * 2);
      }

      // Dynamic projectile light cutouts
      for (const p of snapshot.projectiles.values()) {
        const px = lerp(p.prevX, p.x, alpha);
        const py = lerp(p.prevY, p.y, alpha);
        const cx = (originX + px * z) * sxScale;
        const cy = (originY + py * z) * syScale;
        const r = 1.9 * z * sxScale;
        if (cx + r < 0 || cx - r > this.lightW || cy + r < 0 || cy - r > this.lightH) continue;
        lctx.drawImage(this.cutoutSprite, cx - r, cy - r, r * 2, r * 2);
      }

      lctx.restore();

      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.lightCanvas, 0, 0, viewport.cssWidth, viewport.cssHeight);
      ctx.restore();
    }

    // 2. Cozy additive lantern / hearth / shrine blooms (pre-baked sprites only!)
    if (mood.bloomStrength > 0.1) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = clamp(mood.bloomStrength * 0.72, 0.15, 0.92);

      for (const light of snapshot.lights) {
        const spriteKey: GlowSpriteKind =
          light.kind === 'cabin' || light.kind === 'lighthouse'
            ? 'warmHearth'
            : light.kind === 'shrine' || light.kind === 'crop'
              ? 'spectralWaystone'
              : light.kind === 'beacon'
                ? 'torchFlicker'
                : 'amberLantern';
        const sprite = this.glowSprites[spriteKey];
        if (!sprite) continue;

        const flicker = reducedMotion
          ? 1
          : 1 + Math.sin(timeSec * 7.2 + light.x * 2.1) * light.flicker;
        const rPx = Math.min(z * 6.5, light.radius * 0.42 * z * flicker);
        const cx = originX + light.x * z;
        const cy = originY + light.y * z;
        if (cx + rPx < 0 || cx - rPx > viewport.cssWidth || cy + rPx < 0 || cy - rPx > viewport.cssHeight) {
          continue;
        }
        ctx.drawImage(sprite, cx - rPx, cy - rPx, rPx * 2, rPx * 2);
      }
      ctx.restore();
    }

    // 3. Rotating Grand Harbor Lighthouse golden sweep beam!
    if (snapshot.lighthouseLit) {
      this.drawLighthouseSweepBeam(ctx, snapshot, viewport, originX, originY, timeSec, reducedMotion);
    }
  }

  private drawLighthouseSweepBeam(
    ctx: CanvasRenderingContext2D,
    snapshot: WorldSnapshot,
    viewport: CameraViewport,
    originX: number,
    originY: number,
    timeSec: number,
    reducedMotion: boolean,
  ): void {
    let lx = snapshot.cabinCenterX;
    let ly = snapshot.cabinCenterY;
    let found = false;

    for (const b of snapshot.buildings.values()) {
      if (b.defId === 'grand_lighthouse' && !b.ruined) {
        lx = b.tx + b.width * 0.5;
        ly = b.ty + b.height * 0.25;
        found = true;
        break;
      }
    }
    if (!found) {
      const cape = snapshot.shrines.get('sunken_lighthouse_cape');
      if (cape) {
        lx = cape.tx + 0.5;
        ly = cape.ty + 0.25;
      }
    }

    const sx = originX + lx * viewport.zoom;
    const sy = originY + ly * viewport.zoom;
    const beamLen = Math.max(viewport.cssWidth, viewport.cssHeight) * 1.15;
    const sweepAngle = reducedMotion ? -0.45 : timeSec * 0.42;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 2; k++) {
      const a = sweepAngle + k * Math.PI;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(a);
      ctx.fillStyle = rgba(PALETTE.hearthCore, 0.11);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(beamLen, -beamLen * 0.16);
      ctx.lineTo(beamLen, beamLen * 0.16);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  public dispose(): void {
    this.lightCanvas = null;
    this.lightCtx = null;
    this.cutoutSprite = null;
    this.spritesInitialized = false;
  }
}
