import type { ContentRegistries } from '../content/registry.ts';
import type { IMinimapRenderer, MinimapMode } from '../platform/types.ts';
import type { WorldSnapshot } from '../sim/state.ts';
import { TerrainId, type WorldGrid } from '../world/types.ts';
import type { OffscreenCtx2D, OffscreenSurface } from './chunkCache.ts';
import { clamp, getBiomePalette, hexToRgb, lerp, packRgba32, PALETTE, rgba } from './palette.ts';

function createBufferSurface(
  w: number,
  h: number,
): { canvas: OffscreenSurface; ctx: OffscreenCtx2D } | null {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    if (ctx) return { canvas, ctx };
  }
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (ctx) return { canvas, ctx };
  }
  return null;
}

/**
 * Cached ImageData 4-Mode Island Minimap Renderer implementing IMinimapRenderer verbatim.
 * Zero per-frame full-grid fillRect loops: packs 1px/tile Uint32Array only when
 * fogVersion, navVersion, mode, or world dimensions change.
 */
export class MinimapRenderer implements IMinimapRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly content: ContentRegistries;

  private mode: MinimapMode = 'fog';

  private bufCanvas: OffscreenSurface | null = null;
  private bufCtx: OffscreenCtx2D | null = null;
  private imgData: ImageData | null = null;
  private px32: Uint32Array | null = null;

  private cachedWidth = 0;
  private cachedHeight = 0;
  private cachedFogVersion = -1;
  private cachedNavVersion = -1;
  private cachedMode: MinimapMode | null = null;

  constructor(canvas: HTMLCanvasElement, content: ContentRegistries) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.content = content;
  }

  public setMode(mode: MinimapMode): void {
    this.mode = mode;
  }

  public getMode(): MinimapMode {
    return this.mode;
  }

  private ensurePixelBuffer(grid: WorldGrid): boolean {
    if (this.bufCanvas && this.cachedWidth === grid.width && this.cachedHeight === grid.height) {
      return true;
    }
    const surface = createBufferSurface(grid.width, grid.height);
    if (!surface) return false;
    this.bufCanvas = surface.canvas;
    this.bufCtx = surface.ctx;
    this.imgData = surface.ctx.createImageData(grid.width, grid.height);
    this.px32 = new Uint32Array(this.imgData.data.buffer);
    this.cachedWidth = grid.width;
    this.cachedHeight = grid.height;
    this.cachedFogVersion = -1;
    this.cachedNavVersion = -1;
    this.cachedMode = null;
    return true;
  }

  private rebuildPixelBuffer(grid: WorldGrid): void {
    if (!this.bufCtx || !this.imgData || !this.px32) return;

    const w = grid.width;
    const h = grid.height;
    const total = w * h;
    const px32 = this.px32;

    const deepOceanRgb = hexToRgb('#0b1120');
    const shallowRgb = hexToRgb('#1a334d');
    const miasmaRgb = hexToRgb('#1e1830');
    const seaFogRgb = hexToRgb('#3cb4c4');

    for (let i = 0; i < total; i++) {
      const terrain = grid.terrainId[i];
      if (terrain === TerrainId.DEEP_OCEAN) {
        const s = this.mode === 'waves' || this.mode === 'fog' ? grid.seaFogCurr[i] : 0;
        px32[i] = packRgba32(
          lerp(deepOceanRgb.r, seaFogRgb.r, s * 0.5),
          lerp(deepOceanRgb.g, seaFogRgb.g, s * 0.5),
          lerp(deepOceanRgb.b, seaFogRgb.b, s * 0.5),
          255,
        );
        continue;
      }

      if (terrain === TerrainId.SHALLOW_WATER) {
        const s = this.mode === 'waves' || this.mode === 'fog' ? grid.seaFogCurr[i] : 0;
        px32[i] = packRgba32(
          lerp(shallowRgb.r, seaFogRgb.r, s * 0.6),
          lerp(shallowRgb.g, seaFogRgb.g, s * 0.6),
          lerp(shallowRgb.b, seaFogRgb.b, s * 0.6),
          255,
        );
        continue;
      }

      const bp = getBiomePalette(grid.biomeIndex[i]);
      const baseRgb = hexToRgb(bp.reclaimedGround);
      const miasma = grid.islandMiasma[i];
      const seaFog = grid.seaFogCurr[i];

      let r = baseRgb.r;
      let g = baseRgb.g;
      let b = baseRgb.b;

      if (this.mode === 'biomes') {
        const accentRgb = hexToRgb(bp.reclaimedAccent);
        r = lerp(r, accentRgb.r, 0.28);
        g = lerp(g, accentRgb.g, 0.28);
        b = lerp(b, accentRgb.b, 0.28);
        if (miasma > 0.5) {
          r *= 0.62;
          g *= 0.62;
          b *= 0.68;
        }
      } else if (this.mode === 'fog') {
        r = lerp(r, miasmaRgb.r, miasma * 0.78);
        g = lerp(g, miasmaRgb.g, miasma * 0.78);
        b = lerp(b, miasmaRgb.b, miasma * 0.78);
        if (seaFog > 0.05) {
          r = lerp(r, seaFogRgb.r, seaFog * 0.7);
          g = lerp(g, seaFogRgb.g, seaFog * 0.7);
          b = lerp(b, seaFogRgb.b, seaFog * 0.7);
        }
      } else if (this.mode === 'town') {
        r = lerp(r * 0.85, miasmaRgb.r, miasma * 0.65);
        g = lerp(g * 0.85, miasmaRgb.g, miasma * 0.65);
        b = lerp(b * 0.85, miasmaRgb.b, miasma * 0.65);
      } else {
        // 'waves' mode: darken safe interior, strongly highlight creeping Sea-Fog
        r = lerp(r * 0.6, seaFogRgb.r, seaFog * 0.88);
        g = lerp(g * 0.6, seaFogRgb.g, seaFog * 0.88);
        b = lerp(b * 0.6, seaFogRgb.b, seaFog * 0.88);
      }

      px32[i] = packRgba32(r, g, b, 255);
    }

    this.bufCtx.putImageData(this.imgData, 0, 0);
  }

  public render(
    snapshot: WorldSnapshot,
    cameraViewport: { minCol: number; maxCol: number; minRow: number; maxRow: number },
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const grid = snapshot.grid;
    const cw = Math.max(1, this.canvas.width);
    const ch = Math.max(1, this.canvas.height);

    if (this.ensurePixelBuffer(grid)) {
      if (
        grid.fogVersion !== this.cachedFogVersion ||
        grid.navVersion !== this.cachedNavVersion ||
        this.mode !== this.cachedMode
      ) {
        this.rebuildPixelBuffer(grid);
        this.cachedFogVersion = grid.fogVersion;
        this.cachedNavVersion = grid.navVersion;
        this.cachedMode = this.mode;
      }

      if (this.bufCanvas) {
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(this.bufCanvas, 0, 0, cw, ch);
      }
    } else {
      ctx.fillStyle = PALETTE.oceanDeepNight;
      ctx.fillRect(0, 0, cw, ch);
    }

    const sx = cw / Math.max(1, grid.width);
    const sy = ch / Math.max(1, grid.height);

    // Overlay buildings
    for (const b of snapshot.buildings.values()) {
      const def = this.content.buildings.get(b.defId);
      if (b.defId === 'cabin_hearth') {
        ctx.fillStyle = PALETTE.hearthCore;
      } else if (b.ruined) {
        ctx.fillStyle = PALETTE.invalidCoral;
      } else if (def.isFogAnchor) {
        ctx.fillStyle = PALETTE.hearthGold;
      } else if (this.mode === 'town') {
        ctx.fillStyle =
          def.category === 'homes'
            ? PALETTE.candleAmber
            : def.category === 'workplaces'
              ? PALETTE.spectralMint
              : PALETTE.moonBlue;
      } else {
        ctx.fillStyle = rgba(PALETTE.hearthGold, 0.72);
      }
      ctx.fillRect(
        b.tx * sx,
        b.ty * sy,
        Math.max(2, b.width * sx),
        Math.max(2, b.height * sy),
      );
    }

    // Overlay Shrines
    for (const sh of snapshot.shrines.values()) {
      if (!sh.cleansed && !sh.discovered && this.mode !== 'biomes') continue;
      ctx.fillStyle = sh.cleansed ? PALETTE.spectralMint : PALETTE.moonLavender;
      const x = (sh.tx + 0.5) * sx;
      const y = (sh.ty + 0.5) * sy;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(2.5, sx * 1.15), 0, Math.PI * 2);
      ctx.fill();
    }

    // Overlay Villagers & Pets in town/fog modes
    if (this.mode === 'town' || this.mode === 'fog') {
      ctx.fillStyle = '#9be8ff';
      for (const v of snapshot.villagers.values()) {
        if (v.indoors) continue;
        ctx.fillRect(v.x * sx - 1, v.y * sy - 1, 2.5, 2.5);
      }
      ctx.fillStyle = PALETTE.catHeartPink;
      for (const p of snapshot.pets.values()) {
        if (!p.adopted) continue;
        ctx.fillRect(p.x * sx - 1, p.y * sy - 1, 2.5, 2.5);
      }
    }

    // Overlay Wave Forecast sectors & active Enemies
    if (snapshot.waveForecast && (this.mode === 'waves' || snapshot.phase === 'dusk')) {
      ctx.fillStyle = PALETTE.harvestMoonAmber;
      for (const sec of snapshot.waveForecast.sectors) {
        ctx.beginPath();
        ctx.arc(sec.coastalX * sx, sec.coastalY * sy, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (snapshot.enemies.size > 0) {
      ctx.fillStyle = PALETTE.bloodMoonCrimson;
      for (const e of snapshot.enemies.values()) {
        ctx.fillRect(e.x * sx - 1.2, e.y * sy - 1.2, 2.8, 2.8);
      }
    }

    // Camera viewport frame
    const rx = cameraViewport.minCol * sx;
    const ry = cameraViewport.minRow * sy;
    const rw = Math.max(4, (cameraViewport.maxCol - cameraViewport.minCol + 1) * sx);
    const rh = Math.max(4, (cameraViewport.maxRow - cameraViewport.minRow + 1) * sy);
    ctx.strokeStyle = PALETTE.hearthGold;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1);
  }

  public screenToWorld(
    clientX: number,
    clientY: number,
    snapshot: WorldSnapshot,
  ): { wx: number; wy: number } | null {
    if (typeof this.canvas.getBoundingClientRect !== 'function') return null;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    const u = (clientX - rect.left) / rect.width;
    const v = (clientY - rect.top) / rect.height;
    if (u < 0 || u > 1 || v < 0 || v > 1) return null;

    return {
      wx: clamp(u * snapshot.grid.width, 0, snapshot.grid.width - 0.001),
      wy: clamp(v * snapshot.grid.height, 0, snapshot.grid.height - 0.001),
    };
  }
}
