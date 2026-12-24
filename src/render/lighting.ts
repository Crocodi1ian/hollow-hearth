import { getLightSources } from '../game/simulation.ts';
import { CABIN_BOUNDS, GameState, LightSource } from '../game/types.ts';
import { clamp, PALETTE, rgba, TimeMood } from './palette.ts';

export interface LightViewport {
  readonly cssWidth: number;
  readonly cssHeight: number;
  readonly originX: number;
  readonly originY: number;
  readonly zoom: number;
  readonly shakeX: number;
  readonly shakeY: number;
  readonly qualityTier: 'desktop-rich' | 'mobile-crisp';
}

const MAX_LIGHT_AXIS = 2048;
const MAX_LIGHT_PIXELS = 2_400_000;

export class LightLayer {
  private offscreen: HTMLCanvasElement;
  private offCtx: CanvasRenderingContext2D | null;
  private cssWidth = 1;
  private cssHeight = 1;
  private scaleX = 1;
  private scaleY = 1;
  private lastQualityTier: 'desktop-rich' | 'mobile-crisp' = 'desktop-rich';

  constructor() {
    this.offscreen = document.createElement('canvas');
    this.offscreen.width = 1;
    this.offscreen.height = 1;
    this.offCtx = this.offscreen.getContext('2d');
  }

  resize(
    cssWidth: number,
    cssHeight: number,
    dpr: number,
    qualityTier: 'desktop-rich' | 'mobile-crisp' = this.lastQualityTier,
  ): void {
    this.cssWidth = Math.max(1, cssWidth);
    this.cssHeight = Math.max(1, cssHeight);
    this.lastQualityTier = qualityTier;

    const baseScale =
      qualityTier === 'desktop-rich'
        ? clamp(dpr * 0.85, 1.0, 1.75)
        : clamp(dpr * 0.65, 0.75, 1.25);

    // Cap lightmap offscreen backing buffer cleanly on 32:9 ultrawide & 4K TVs
    // (soft radial light gradients upscale seamlessly via GPU bilinear filtering)
    const axisCap = Math.min(MAX_LIGHT_AXIS / this.cssWidth, MAX_LIGHT_AXIS / this.cssHeight);
    const pixelCap = Math.sqrt(MAX_LIGHT_PIXELS / Math.max(1, this.cssWidth * this.cssHeight));
    const scale = Math.max(0.25, Math.min(baseScale, axisCap, pixelCap));

    const targetW = Math.max(1, Math.round(this.cssWidth * scale));
    const targetH = Math.max(1, Math.round(this.cssHeight * scale));
    if (this.offscreen.width !== targetW || this.offscreen.height !== targetH) {
      this.offscreen.width = targetW;
      this.offscreen.height = targetH;
    }
    this.scaleX = targetW / this.cssWidth;
    this.scaleY = targetH / this.cssHeight;
  }

  render(
    mainCtx: CanvasRenderingContext2D,
    state: GameState,
    viewport: LightViewport,
    mood: TimeMood,
    timeSec: number,
  ): void {
    if (viewport.qualityTier !== this.lastQualityTier) {
      const approxDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
      this.resize(viewport.cssWidth, viewport.cssHeight, approxDpr, viewport.qualityTier);
    }

    const lights = getLightSources(state);
    this.renderDarknessVeil(mainCtx, lights, viewport, mood, timeSec);
    this.renderLightBlooms(mainCtx, state, lights, viewport, mood, timeSec);
  }

  private computeFlickerRadius(light: LightSource, zoom: number, timeSec: number): number {
    const seed = light.x * 4.13 + light.y * 6.71;
    const wave =
      Math.sin(timeSec * 6.4 + seed) * 0.62 +
      Math.sin(timeSec * 14.7 + seed * 1.9) * 0.28 +
      Math.sin(timeSec * 23.1 + seed * 0.7) * 0.1;
    const mult = 1 + wave * light.flicker;
    return Math.max(4, light.radius * zoom * mult);
  }

  private isCircleVisible(
    sx: number,
    sy: number,
    radius: number,
    w: number,
    h: number,
  ): boolean {
    return sx + radius >= 0 && sx - radius <= w && sy + radius >= 0 && sy - radius <= h;
  }

  private renderDarknessVeil(
    mainCtx: CanvasRenderingContext2D,
    lights: readonly LightSource[],
    viewport: LightViewport,
    mood: TimeMood,
    timeSec: number,
  ): void {
    const offCtx = this.offCtx;
    if (!offCtx) return;

    const w = this.cssWidth;
    const h = this.cssHeight;
    const ox = viewport.originX + viewport.shakeX;
    const oy = viewport.originY + viewport.shakeY;
    const s = viewport.zoom;

    offCtx.save();
    offCtx.setTransform(this.scaleX, 0, 0, this.scaleY, 0, 0);
    offCtx.globalCompositeOperation = 'source-over';
    offCtx.clearRect(0, 0, w, h);

    // 1. Base twilight / dusk / night / moon-modifier darkness fill
    offCtx.fillStyle = rgba(mood.veilColor, mood.darknessAlpha);
    offCtx.fillRect(0, 0, w, h);

    // 2. Storybook viewport perimeter vignette (camera-friendly)
    const cx = w * 0.5;
    const cy = h * 0.5;
    const vigInner = Math.min(w, h) * 0.34;
    const vigOuter = Math.hypot(w * 0.56, h * 0.56);
    const vigAlpha = clamp(0.14 + mood.duskFactor * 0.13 + mood.nightFactor * 0.1, 0.12, 0.38);
    const vigColor =
      mood.nightModifier === 'blood_moon'
        ? PALETTE.veilBloodNight
        : mood.nightModifier === 'harvest_moon'
          ? PALETTE.veilHarvestNight
          : PALETTE.veilNight;

    const vigGrad = offCtx.createRadialGradient(cx, cy, vigInner, cx, cy, vigOuter);
    vigGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vigGrad.addColorStop(0.65, rgba(vigColor, vigAlpha * 0.35));
    vigGrad.addColorStop(1, rgba(vigColor, vigAlpha));
    offCtx.fillStyle = vigGrad;
    offCtx.fillRect(0, 0, w, h);

    // 3. Punch out smooth flickering radial light pools (frustum-culled)
    offCtx.globalCompositeOperation = 'destination-out';
    for (const light of lights) {
      const sx = ox + light.x * s;
      const sy = oy + light.y * s;
      const radius = this.computeFlickerRadius(light, s, timeSec);
      if (!this.isCircleVisible(sx, sy, radius, w, h)) continue;

      const grad = offCtx.createRadialGradient(sx, sy, 0, sx, sy, radius);
      grad.addColorStop(0, 'rgba(0, 0, 0, 1)');
      grad.addColorStop(0.32, 'rgba(0, 0, 0, 0.92)');
      grad.addColorStop(0.68, 'rgba(0, 0, 0, 0.42)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');

      offCtx.fillStyle = grad;
      offCtx.beginPath();
      offCtx.arc(sx, sy, radius, 0, Math.PI * 2);
      offCtx.fill();
    }

    offCtx.restore();

    // Composite darkness veil onto the main canvas
    mainCtx.save();
    mainCtx.imageSmoothingEnabled = true;
    mainCtx.drawImage(this.offscreen, 0, 0, w, h);
    mainCtx.restore();
  }

  private renderLightBlooms(
    mainCtx: CanvasRenderingContext2D,
    state: GameState,
    lights: readonly LightSource[],
    viewport: LightViewport,
    mood: TimeMood,
    timeSec: number,
  ): void {
    if (mood.bloomStrength <= 0.02) return;

    const w = this.cssWidth;
    const h = this.cssHeight;
    const ox = viewport.originX + viewport.shakeX;
    const oy = viewport.originY + viewport.shakeY;
    const s = viewport.zoom;

    mainCtx.save();
    mainCtx.globalCompositeOperation = 'lighter';

    for (const light of lights) {
      const sx = ox + light.x * s;
      const sy = oy + light.y * s;
      const baseRadius = this.computeFlickerRadius(light, s, timeSec);
      const bloomRadius = baseRadius * 0.78;
      if (!this.isCircleVisible(sx, sy, bloomRadius, w, h)) continue;

      const isCabin = light.sourceKind === 'cabin';
      const isLandmark = light.sourceKind === 'landmark';
      const intensity = (isCabin ? 0.16 : isLandmark ? 0.21 : 0.22) * mood.bloomStrength;

      const grad = mainCtx.createRadialGradient(sx, sy, 0, sx, sy, bloomRadius);
      grad.addColorStop(0, rgba(light.color, intensity));
      grad.addColorStop(0.42, rgba(light.color, intensity * 0.42));
      grad.addColorStop(1, rgba(light.color, 0));

      mainCtx.fillStyle = grad;
      mainCtx.beginPath();
      mainCtx.arc(sx, sy, bloomRadius, 0, Math.PI * 2);
      mainCtx.fill();
    }

    // Directional warm cabin window light spills projecting forward onto porch & southern yard
    if (mood.duskFactor > 0.18 || mood.nightFactor > 0) {
      const warmthRatio = clamp(state.cabin.warmth / Math.max(1, state.cabin.maxWarmth), 0.2, 1);
      const flicker = 0.92 + 0.08 * Math.sin(timeSec * 6.8);
      const spillAlpha =
        (viewport.qualityTier === 'desktop-rich' ? 0.17 : 0.11) *
        warmthRatio *
        flicker *
        mood.bloomStrength;

      const leftWinX = ox + (CABIN_BOUNDS.minCol + 0.72) * s;
      const rightWinX = ox + (CABIN_BOUNDS.maxCol - 0.72) * s;
      const porchY = oy + (CABIN_BOUNDS.maxRow + 0.04) * s;
      const spillLen = s * 1.45;
      const spillW = s * 0.85;

      for (const wx of [leftWinX, rightWinX]) {
        if (!this.isCircleVisible(wx, porchY + spillLen * 0.4, spillLen, w, h)) continue;

        const sg = mainCtx.createLinearGradient(wx, porchY - s * 0.15, wx, porchY + spillLen);
        sg.addColorStop(0, rgba(PALETTE.candleAmber, spillAlpha));
        sg.addColorStop(0.55, rgba(PALETTE.hearthWarm, spillAlpha * 0.45));
        sg.addColorStop(1, rgba(PALETTE.hearthWarm, 0));

        mainCtx.fillStyle = sg;
        mainCtx.beginPath();
        mainCtx.moveTo(wx - s * 0.22, porchY - s * 0.12);
        mainCtx.lineTo(wx + s * 0.22, porchY - s * 0.12);
        mainCtx.lineTo(wx + spillW * 0.65, porchY + spillLen);
        mainCtx.lineTo(wx - spillW * 0.65, porchY + spillLen);
        mainCtx.closePath();
        mainCtx.fill();
      }
    }

    // Extra warm golden sanctuary pulse for Tier 4 Cabin at Dusk / Night
    if (state.cabin.level >= 4 && (mood.duskFactor > 0.3 || mood.nightFactor > 0)) {
      const pulse = 0.5 + 0.5 * Math.sin(timeSec * 2.4);
      const sx = ox + CABIN_BOUNDS.centerX * s;
      const sy = oy + CABIN_BOUNDS.centerY * s;
      const r = s * (2.4 + pulse * 0.28);
      if (this.isCircleVisible(sx, sy, r, w, h)) {
        const alpha = (0.08 + pulse * 0.05) * mood.bloomStrength;
        const grad = mainCtx.createRadialGradient(sx, sy, s * 0.4, sx, sy, r);
        grad.addColorStop(0, rgba(PALETTE.hearthGold, alpha));
        grad.addColorStop(0.65, rgba(PALETTE.hearthWarm, alpha * 0.4));
        grad.addColorStop(1, rgba(PALETTE.hearthWarm, 0));
        mainCtx.fillStyle = grad;
        mainCtx.beginPath();
        mainCtx.arc(sx, sy, r, 0, Math.PI * 2);
        mainCtx.fill();
      }
    }

    // Subtle moon-modifier atmospheric sheen on Harvest Moon & Blood Moon nights
    if (mood.nightFactor > 0.5 && mood.nightModifier !== 'none') {
      const washAlpha = mood.nightModifier === 'harvest_moon' ? 0.055 : 0.065;
      const mg = mainCtx.createRadialGradient(w * 0.5, h * 0.1, 0, w * 0.5, h * 0.1, Math.max(w, h) * 0.85);
      mg.addColorStop(0, rgba(mood.moonTintColor, washAlpha));
      mg.addColorStop(1, rgba(mood.moonTintColor, 0));
      mainCtx.fillStyle = mg;
      mainCtx.fillRect(0, 0, w, h);
    }

    mainCtx.restore();
  }

  dispose(): void {
    this.offscreen.width = 1;
    this.offscreen.height = 1;
    this.offCtx = null;
  }
}
