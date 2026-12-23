import { getLightSources } from '../game/simulation.ts';
import { COLS, GameState, LightSource, ROWS } from '../game/types.ts';
import { clamp, PALETTE, rgba, TimeMood } from './palette.ts';

export interface LightViewport {
  readonly cssWidth: number;
  readonly cssHeight: number;
  readonly originX: number;
  readonly originY: number;
  readonly tileSize: number;
  readonly shakeX: number;
  readonly shakeY: number;
}

export class LightLayer {
  private offscreen: HTMLCanvasElement;
  private offCtx: CanvasRenderingContext2D | null;
  private cssWidth = 1;
  private cssHeight = 1;
  private scale = 1;

  constructor() {
    this.offscreen = document.createElement('canvas');
    this.offscreen.width = 1;
    this.offscreen.height = 1;
    this.offCtx = this.offscreen.getContext('2d');
  }

  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    this.cssWidth = Math.max(1, cssWidth);
    this.cssHeight = Math.max(1, cssHeight);
    // Keep lightmap crisp yet ultra-fast at 60fps on mobile phones
    this.scale = clamp(dpr * 0.65, 0.75, 1.25);

    const targetW = Math.max(1, Math.round(this.cssWidth * this.scale));
    const targetH = Math.max(1, Math.round(this.cssHeight * this.scale));
    if (this.offscreen.width !== targetW || this.offscreen.height !== targetH) {
      this.offscreen.width = targetW;
      this.offscreen.height = targetH;
    }
  }

  render(
    mainCtx: CanvasRenderingContext2D,
    state: GameState,
    viewport: LightViewport,
    mood: TimeMood,
    timeSec: number,
  ): void {
    const lights = getLightSources(state);
    this.renderDarknessVeil(mainCtx, lights, viewport, mood, timeSec);
    this.renderLightBlooms(mainCtx, state, lights, viewport, mood, timeSec);
  }

  private computeFlickerRadius(light: LightSource, tileSize: number, timeSec: number): number {
    const seed = light.x * 4.13 + light.y * 6.71;
    const wave =
      Math.sin(timeSec * 6.4 + seed) * 0.62 +
      Math.sin(timeSec * 14.7 + seed * 1.9) * 0.28 +
      Math.sin(timeSec * 23.1 + seed * 0.7) * 0.1;
    const mult = 1 + wave * light.flicker;
    return Math.max(4, light.radius * tileSize * mult);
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

    offCtx.save();
    offCtx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    offCtx.globalCompositeOperation = 'source-over';
    offCtx.clearRect(0, 0, w, h);

    // 1. Base twilight / dusk / midnight darkness fill
    offCtx.fillStyle = rgba(mood.veilColor, mood.darknessAlpha);
    offCtx.fillRect(0, 0, w, h);

    // 2. Subtle storybook perimeter wood-shadow vignette
    const boardCx = viewport.originX + viewport.shakeX + COLS * 0.5 * viewport.tileSize;
    const boardCy = viewport.originY + viewport.shakeY + ROWS * 0.5 * viewport.tileSize;
    const vigInner = Math.min(COLS, ROWS) * 0.38 * viewport.tileSize;
    const vigOuter = Math.hypot(COLS * 0.62, ROWS * 0.58) * viewport.tileSize;
    const vigAlpha = clamp(0.14 + mood.duskFactor * 0.14 + mood.nightFactor * 0.08, 0.12, 0.36);
    const vigGrad = offCtx.createRadialGradient(boardCx, boardCy, vigInner, boardCx, boardCy, vigOuter);
    vigGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vigGrad.addColorStop(0.65, rgba(PALETTE.veilNight, vigAlpha * 0.35));
    vigGrad.addColorStop(1, rgba(PALETTE.veilNight, vigAlpha));
    offCtx.fillStyle = vigGrad;
    offCtx.fillRect(0, 0, w, h);

    // 3. Punch out smooth flickering radial light pools
    offCtx.globalCompositeOperation = 'destination-out';
    for (const light of lights) {
      const sx = viewport.originX + viewport.shakeX + light.x * viewport.tileSize;
      const sy = viewport.originY + viewport.shakeY + light.y * viewport.tileSize;
      const radius = this.computeFlickerRadius(light, viewport.tileSize, timeSec);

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

    mainCtx.save();
    mainCtx.globalCompositeOperation = 'lighter';

    for (const light of lights) {
      const sx = viewport.originX + viewport.shakeX + light.x * viewport.tileSize;
      const sy = viewport.originY + viewport.shakeY + light.y * viewport.tileSize;
      const baseRadius = this.computeFlickerRadius(light, viewport.tileSize, timeSec);
      const bloomRadius = baseRadius * 0.78;

      // Keep large cabin hearth bloom cozy and warm rather than over-bright
      const isLargeCabin = light.radius >= 2.35 && Math.abs(light.x - 4.5) < 0.2 && Math.abs(light.y - 4.9) < 0.25;
      const intensity = (isLargeCabin ? 0.17 : 0.23) * mood.bloomStrength;

      const grad = mainCtx.createRadialGradient(sx, sy, 0, sx, sy, bloomRadius);
      grad.addColorStop(0, rgba(light.color, intensity));
      grad.addColorStop(0.42, rgba(light.color, intensity * 0.42));
      grad.addColorStop(1, rgba(light.color, 0));

      mainCtx.fillStyle = grad;
      mainCtx.beginPath();
      mainCtx.arc(sx, sy, bloomRadius, 0, Math.PI * 2);
      mainCtx.fill();
    }

    // Extra warm golden sanctuary pulse for Tier 4 Cabin at night
    if (state.cabin.level >= 4 && (mood.duskFactor > 0.3 || mood.nightFactor > 0)) {
      const pulse = 0.5 + 0.5 * Math.sin(timeSec * 2.4);
      const sx = viewport.originX + viewport.shakeX + 4.5 * viewport.tileSize;
      const sy = viewport.originY + viewport.shakeY + 5.0 * viewport.tileSize;
      const r = viewport.tileSize * (2.2 + pulse * 0.25);
      const alpha = (0.08 + pulse * 0.05) * mood.bloomStrength;

      const grad = mainCtx.createRadialGradient(sx, sy, viewport.tileSize * 0.4, sx, sy, r);
      grad.addColorStop(0, rgba(PALETTE.hearthGold, alpha));
      grad.addColorStop(0.65, rgba(PALETTE.hearthWarm, alpha * 0.4));
      grad.addColorStop(1, rgba(PALETTE.hearthWarm, 0));
      mainCtx.fillStyle = grad;
      mainCtx.beginPath();
      mainCtx.arc(sx, sy, r, 0, Math.PI * 2);
      mainCtx.fill();
    }

    mainCtx.restore();
  }

  dispose(): void {
    this.offscreen.width = 1;
    this.offscreen.height = 1;
    this.offCtx = null;
  }
}
