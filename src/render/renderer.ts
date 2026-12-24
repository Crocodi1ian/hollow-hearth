import type { ContentRegistries } from '../content/registry.ts';
import type { SimEvent } from '../core/events.ts';
import type {
  IGameRenderer,
  QualityTier,
  RenderOverlayState,
  ViewportProfile,
} from '../platform/types.ts';
import type { WorldSnapshot } from '../sim/state.ts';
import { Camera2D } from './camera.ts';
import { ChunkTerrainCache } from './chunkCache.ts';
import { EntityRenderer } from './entityRenderer.ts';
import { FogRenderer } from './fogRenderer.ts';
import { LightingRenderer } from './lightingRenderer.ts';
import { clamp, computeTimeMood, lerp, PALETTE, rgba } from './palette.ts';
import { ParticleRenderer } from './particleRenderer.ts';
import { WorldRenderer } from './worldRenderer.ts';

const MAX_BACKING_EDGE = 5120;
const MAX_BACKING_PIXELS = 8_500_000;
const EDGE_INDICATOR_HIT_RADIUS_PX = 28;

interface EdgeIndicatorRecord {
  sx: number;
  sy: number;
  wx: number;
  wy: number;
  color: string;
  angle: number;
  kind: 'threat' | 'forecast' | 'onboarding';
}

/**
 * Master 6-Pass Canvas2D GameRenderer implementing IGameRenderer verbatim.
 *
 * Pass 1: ChunkTerrainCache (alpha:false, 6-20 drawImage calls, LRU 24/36, <=2 rebuilds/frame)
 * Pass 2: WorldRenderer (animated ocean surf, wave forecast arrows, zero-Dijkstra Build Ghost)
 * Pass 3: EntityRenderer (allocation-free in-place Y-sort, alpha-interpolated entities)
 * Pass 4: LightingRenderer (0.25x lightmap + 4 pre-baked radial glows + Lighthouse sweep beam)
 * Pass 5: FogRenderer (2px/tile dual-layer fog + seamless 256x256 counter-drifting wisps + horizon shrines)
 * Pass 6: ParticleRenderer (1,024-slot Float32Array pool) + onboarding pointer & clickable edge indicators
 */
export class GameRenderer implements IGameRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly content: ContentRegistries;

  private readonly camera: Camera2D;
  private readonly chunkCache: ChunkTerrainCache;
  private readonly worldRenderer: WorldRenderer;
  private readonly entityRenderer: EntityRenderer;
  private readonly lightingRenderer: LightingRenderer;
  private readonly fogRenderer: FogRenderer;
  private readonly particleRenderer: ParticleRenderer;

  private cssWidth = 1280;
  private cssHeight = 800;
  private scaleX = 1;
  private scaleY = 1;
  private qualityTier: QualityTier = 'desktop-rich';

  private timeSec = 0;
  private shakeStrength = 0;
  private smoothedFps = 60;
  private smoothedFrameMs = 16.6;

  private readonly edgeIndicators: EdgeIndicatorRecord[] = [];
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, content: ContentRegistries) {
    this.canvas = canvas;
    this.content = content;
    this.ctx = canvas.getContext('2d', { alpha: false, desynchronized: false });

    this.camera = new Camera2D(80, 80, 40, 40.35);
    this.chunkCache = new ChunkTerrainCache('desktop-rich');
    this.worldRenderer = new WorldRenderer();
    this.entityRenderer = new EntityRenderer();
    this.lightingRenderer = new LightingRenderer();
    this.fogRenderer = new FogRenderer();
    this.particleRenderer = new ParticleRenderer();
  }

  public getCamera(): Camera2D {
    return this.camera;
  }

  public resize(profile: ViewportProfile, qualityTier: QualityTier): void {
    this.cssWidth = Math.max(1, Math.round(profile.cssWidth));
    this.cssHeight = Math.max(1, Math.round(profile.cssHeight));
    this.qualityTier = qualityTier;

    // Enforce Master Spec canvas buffer cap: <= 5120px edge & <= 8.5M pixels
    let bufW = Math.max(1, Math.round(profile.canvasWidth || this.cssWidth * profile.effectiveDpr));
    let bufH = Math.max(1, Math.round(profile.canvasHeight || this.cssHeight * profile.effectiveDpr));

    const maxEdge = Math.max(bufW, bufH);
    if (maxEdge > MAX_BACKING_EDGE) {
      const s = MAX_BACKING_EDGE / maxEdge;
      bufW = Math.max(1, Math.round(bufW * s));
      bufH = Math.max(1, Math.round(bufH * s));
    }
    const pixels = bufW * bufH;
    if (pixels > MAX_BACKING_PIXELS) {
      const s = Math.sqrt(MAX_BACKING_PIXELS / pixels);
      bufW = Math.max(1, Math.round(bufW * s));
      bufH = Math.max(1, Math.round(bufH * s));
    }

    if (this.canvas.width !== bufW) this.canvas.width = bufW;
    if (this.canvas.height !== bufH) this.canvas.height = bufH;

    this.scaleX = bufW / this.cssWidth;
    this.scaleY = bufH / this.cssHeight;

    this.camera.resize(this.cssWidth, this.cssHeight, profile.isCompact);
    this.chunkCache.setQualityTier(qualityTier);
    this.lightingRenderer.resize(this.cssWidth, this.cssHeight);
    this.fogRenderer.resize(this.cssWidth, this.cssHeight);
  }

  public setWorldBounds(width: number, height: number, homeX: number, homeY: number): void {
    this.camera.setWorldBounds(width, height, homeX, homeY);
    this.chunkCache.clear();
  }

  public invalidateAllChunks(): void {
    this.chunkCache.invalidateAll();
  }

  public consumeEvents(events: readonly SimEvent[]): void {
    if (this.disposed || events.length === 0) return;

    this.particleRenderer.consumeEvents(events);

    for (const ev of events) {
      switch (ev.type) {
        case 'tile:changed': {
          const p = ev.payload as { tx: number; ty: number };
          this.chunkCache.markTileDirty(p.tx, p.ty);
          break;
        }
        case 'building:placed':
        case 'building:salvaged': {
          const p = ev.payload as { tx: number; ty: number };
          this.chunkCache.markTileDirty(p.tx, p.ty);
          break;
        }
        case 'obstacle:hit': {
          const p = ev.payload as { tx: number; ty: number; cleared: boolean };
          if (p.cleared) this.chunkCache.markTileDirty(p.tx, p.ty);
          break;
        }
        case 'building:damaged': {
          const p = ev.payload as { defId: string; ruined: boolean };
          if (p.defId === 'cabin_hearth' || p.ruined) {
            this.shakeStrength = Math.max(this.shakeStrength, p.defId === 'cabin_hearth' ? 5.5 : 3.0);
          }
          break;
        }
        case 'combat:projectileImpact': {
          const p = ev.payload as { splashRadius: number };
          if (p.splashRadius >= 1.5) {
            this.shakeStrength = Math.max(this.shakeStrength, 2.2);
          }
          break;
        }
        case 'combat:bossSpawned':
          this.shakeStrength = Math.max(this.shakeStrength, 5.0);
          break;
        case 'lighthouse:lit':
          this.shakeStrength = Math.max(this.shakeStrength, 6.0);
          break;
      }
    }
  }

  public render(
    snapshot: WorldSnapshot,
    alpha: number,
    overlay: RenderOverlayState,
    dtSeconds: number,
  ): void {
    if (this.disposed || !this.ctx) return;

    const frameStart = typeof performance !== 'undefined' ? performance.now() : 0;
    const dt = clamp(Number.isFinite(dtSeconds) ? dtSeconds : 1 / 60, 0, 0.1);
    this.timeSec += dt;

    if (overlay.qualityTier !== this.qualityTier) {
      this.qualityTier = overlay.qualityTier;
      this.chunkCache.setQualityTier(overlay.qualityTier);
    }

    // Resolve smooth entity-follow target if active
    const followPos = this.resolveFollowPosition(snapshot, alpha);
    this.camera.update(dt, followPos);

    // Decay subtle micro camera shake (respecting reducedMotion)
    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeStrength > 0.05) {
      if (!overlay.reducedMotion) {
        shakeX = Math.sin(this.timeSec * 57) * this.shakeStrength;
        shakeY = Math.cos(this.timeSec * 63) * this.shakeStrength * 0.75;
      }
      this.shakeStrength *= Math.exp(-dt * 12);
    } else {
      this.shakeStrength = 0;
    }

    const viewport = this.camera.getViewport();
    const { originX, originY } = this.camera.getOrigin();
    const mood = computeTimeMood(snapshot);
    const ctx = this.ctx;

    ctx.save();
    ctx.setTransform(
      this.scaleX,
      0,
      0,
      this.scaleY,
      shakeX * this.scaleX,
      shakeY * this.scaleY,
    );

    // Passes 1 & 2: Chunked Terrain, Animated Ocean Surf, Wave Forecast & Zero-Dijkstra Build Ghost
    this.worldRenderer.renderTerrainAndOverlays(
      ctx,
      this.chunkCache,
      snapshot,
      this.content,
      viewport,
      originX,
      originY,
      mood,
      overlay,
      this.timeSec,
    );

    // Pass 3: Allocation-Free Y-Sorted Interpolated Entities
    this.entityRenderer.renderEntities(
      ctx,
      snapshot,
      this.content,
      viewport,
      originX,
      originY,
      alpha,
      mood,
      overlay,
      this.timeSec,
    );

    // Pass 4: 0.25x Night Lightmap, Pre-Baked Radial Glows & Grand Lighthouse Beam
    this.lightingRenderer.renderLighting(
      ctx,
      snapshot,
      viewport,
      originX,
      originY,
      alpha,
      mood,
      this.timeSec,
      overlay.reducedMotion,
    );

    // Pass 5: 2px/tile Bilinear Dual-Layer Fog, Seamless Counter-Drifting Wisps & Horizon Shrines
    this.fogRenderer.renderFog(
      ctx,
      snapshot,
      viewport,
      originX,
      originY,
      mood,
      this.timeSec,
      overlay.reducedMotion,
    );

    // Pass 6A: 1,024-Slot Viewport-Culled Particles, Rings, Beams & Floating Text
    this.particleRenderer.updateAndRender(
      ctx,
      snapshot,
      viewport,
      originX,
      originY,
      mood,
      dt,
      overlay.reducedMotion,
    );

    // Pass 6B: Diegetic Onboarding World Pointer & Off-Screen Edge Indicators
    this.renderDiegeticPointers(ctx, snapshot, viewport, originX, originY, overlay);

    ctx.restore();

    // Telemetry update
    if (dt > 0.0005) {
      const instFps = clamp(1 / dt, 1, 240);
      this.smoothedFps = this.smoothedFps * 0.9 + instFps * 0.1;
    }
    if (typeof performance !== 'undefined') {
      const elapsed = performance.now() - frameStart;
      this.smoothedFrameMs = this.smoothedFrameMs * 0.88 + elapsed * 0.12;
    }
  }

  private resolveFollowPosition(
    snapshot: WorldSnapshot,
    alpha: number,
  ): { x: number; y: number } | null {
    const target = this.camera.getFollowTarget();
    if (!target) return null;

    if (target.kind === 'villager') {
      const v = snapshot.villagers.get(target.entityId);
      if (v) {
        return { x: lerp(v.prevX, v.x, alpha), y: lerp(v.prevY, v.y, alpha) };
      }
    } else if (target.kind === 'pet') {
      for (const pet of snapshot.pets.values()) {
        if (pet.id === target.entityId && pet.adopted) {
          return { x: lerp(pet.prevX, pet.x, alpha), y: lerp(pet.prevY, pet.y, alpha) };
        }
      }
    }
    return null;
  }

  private renderDiegeticPointers(
    ctx: CanvasRenderingContext2D,
    snapshot: WorldSnapshot,
    viewport: { x: number; y: number; zoom: number; cssWidth: number; cssHeight: number },
    originX: number,
    originY: number,
    overlay: RenderOverlayState,
  ): void {
    this.edgeIndicators.length = 0;
    const padX = 42;
    const padY = 76;

    const addOffscreenIndicator = (
      wx: number,
      wy: number,
      color: string,
      kind: EdgeIndicatorRecord['kind'],
    ): void => {
      const sx = originX + wx * viewport.zoom;
      const sy = originY + wy * viewport.zoom;
      if (sx >= 24 && sx <= viewport.cssWidth - 24 && sy >= 24 && sy <= viewport.cssHeight - 24) {
        return;
      }
      const cx = viewport.cssWidth * 0.5;
      const cy = viewport.cssHeight * 0.5;
      const dx = sx - cx;
      const dy = sy - cy;
      const halfW = Math.max(20, cx - padX);
      const halfH = Math.max(20, cy - padY);
      const t = Math.min(
        Math.abs(dx) > 0.001 ? halfW / Math.abs(dx) : Infinity,
        Math.abs(dy) > 0.001 ? halfH / Math.abs(dy) : Infinity,
      );
      const ix = clamp(cx + dx * t, padX, viewport.cssWidth - padX);
      const iy = clamp(cy + dy * t, padY, viewport.cssHeight - padY);

      // Avoid stacking indicators right on top of each other
      for (const existing of this.edgeIndicators) {
        if (Math.hypot(existing.sx - ix, existing.sy - iy) < 34) return;
      }

      this.edgeIndicators.push({
        sx: ix,
        sy: iy,
        wx,
        wy,
        color,
        angle: Math.atan2(dy, dx),
        kind,
      });
    };

    // Onboarding world pointer (on-screen pulsing beacon or off-screen edge arrow)
    if (snapshot.onboardingPointer) {
      const { wx, wy } = snapshot.onboardingPointer;
      const sx = originX + wx * viewport.zoom;
      const sy = originY + wy * viewport.zoom;
      if (sx >= 24 && sx <= viewport.cssWidth - 24 && sy >= 24 && sy <= viewport.cssHeight - 24) {
        const bob = overlay.reducedMotion ? 0 : Math.sin(this.timeSec * 5) * 6;
        ctx.save();
        ctx.translate(sx, sy - viewport.zoom * 0.72 + bob);
        ctx.fillStyle = PALETTE.hearthGold;
        ctx.strokeStyle = '#1d1529';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, 10);
        ctx.lineTo(-9, -6);
        ctx.lineTo(9, -6);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else {
        addOffscreenIndicator(wx, wy, PALETTE.hearthGold, 'onboarding');
      }
    }

    // Off-screen active night enemies (prioritize bosses first, cap at 5 indicators)
    if (snapshot.enemies.size > 0) {
      for (const e of snapshot.enemies.values()) {
        if (this.edgeIndicators.length >= 6) break;
        const color = e.defId === 'brine_herald' ? PALETTE.bloodMoonCrimson : PALETTE.invalidCoral;
        addOffscreenIndicator(e.x, e.y, color, 'threat');
      }
    } else if (
      snapshot.waveForecast &&
      (overlay.showWaveForecast || snapshot.phase === 'dusk')
    ) {
      for (const sec of snapshot.waveForecast.sectors) {
        if (this.edgeIndicators.length >= 4) break;
        addOffscreenIndicator(sec.coastalX, sec.coastalY, PALETTE.seaSaltIce, 'forecast');
      }
    }

    // Draw clickable edge chevrons
    for (const ind of this.edgeIndicators) {
      ctx.save();
      ctx.translate(ind.sx, ind.sy);

      ctx.fillStyle = rgba('#120e1e', 0.82);
      ctx.strokeStyle = ind.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.rotate(ind.angle);
      ctx.fillStyle = ind.color;
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.lineTo(-5, -6);
      ctx.lineTo(-2, 0);
      ctx.lineTo(-5, 6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  public hitTestEdgeIndicator(sx: number, sy: number): { wx: number; wy: number } | null {
    let best: EdgeIndicatorRecord | null = null;
    let bestDist = EDGE_INDICATOR_HIT_RADIUS_PX;
    for (const ind of this.edgeIndicators) {
      const dist = Math.hypot(ind.sx - sx, ind.sy - sy);
      if (dist <= bestDist) {
        bestDist = dist;
        best = ind;
      }
    }
    return best ? { wx: best.wx, wy: best.wy } : null;
  }

  public getPerfStats(): {
    fps: number;
    frameMs: number;
    chunksResident: number;
    chunksRebuiltLastFrame: number;
  } {
    return {
      fps: Math.round(this.smoothedFps),
      frameMs: Number(this.smoothedFrameMs.toFixed(2)),
      chunksResident: this.chunkCache.getResidentCount(),
      chunksRebuiltLastFrame: this.chunkCache.getLastFrameRebuiltCount(),
    };
  }

  public dispose(): void {
    this.disposed = true;
    this.chunkCache.clear();
    this.lightingRenderer.dispose();
    this.fogRenderer.dispose();
    this.particleRenderer.clear();
    this.edgeIndicators.length = 0;
  }
}
