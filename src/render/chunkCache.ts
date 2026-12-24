import type { CameraViewport, QualityTier } from '../platform/types.ts';
import {
  CHUNK_SIZE,
  DIRTY_TERRAIN,
  TerrainId,
  TILE_FLAG_FERTILE_LOAM,
  TILE_FLAG_PATH,
  TILE_FLAG_PATH_TIER2,
  TILE_FLAG_PIER,
  TILE_FLAG_TILLED,
  TILE_FLAG_WATERED,
  type WorldGrid,
} from '../world/types.ts';
import {
  getMoodBucketKey,
  getTerrainColors,
  lerpHex,
  PALETTE,
  rgba,
  smoothstep,
  type TimeMood,
} from './palette.ts';

export type OffscreenSurface = HTMLCanvasElement | OffscreenCanvas;
export type OffscreenCtx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface ChunkSurfaceFactory {
  (width: number, height: number): {
    canvas: OffscreenSurface;
    ctx: OffscreenCtx2D;
  } | null;
}

interface CachedChunkEntry {
  readonly chunkIdx: number;
  readonly cx: number;
  readonly cy: number;
  readonly canvas: OffscreenSurface;
  readonly ctx: OffscreenCtx2D;
  lastUsedFrame: number;
  builtMoodKey: string;
  builtMiasmaSig: number;
  lastCheckedFogVersion: number;
  dirty: boolean;
}

export const CHUNK_LRU_CAP_MOBILE = 24;
export const CHUNK_LRU_CAP_DESKTOP = 36;
export const CHUNK_TEXELS_MOBILE = 48; // 16 * 48 = 768x768
export const CHUNK_TEXELS_DESKTOP = 64; // 16 * 64 = 1024x1024
export const MAX_CHUNK_REBUILDS_PER_FRAME = 2;

function defaultSurfaceFactory(
  width: number,
  height: number,
): { canvas: OffscreenSurface; ctx: OffscreenCtx2D } | null {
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

function hashTile(tx: number, ty: number, salt: number): number {
  let h = (tx * 374761393 + ty * 668265263 + salt * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function isLandTerrain(terrainId: number): boolean {
  return terrainId >= TerrainId.SHOALS_BEACH;
}

/**
 * Smooth multi-tile organic tint mix (~3-5% luminance shift across 5-8 tile meadow patches)
 * replacing harsh 1-tile checkerboard contrast.
 */
function computeOrganicGroundMix(tx: number, ty: number): number {
  const w1 = Math.sin(tx * 0.37 + ty * 0.29) * Math.cos(tx * 0.21 - ty * 0.43);
  const w2 = Math.sin(tx * 0.17 - ty * 0.23 + 1.4) * 0.5;
  const patch = (w1 * 0.55 + w2 * 0.45) * 0.5 + 0.5;
  const micro = (hashTile(tx, ty, 5) - 0.5) * 0.07;
  return Math.max(0, Math.min(1, 0.08 + patch * 0.38 + micro));
}

function sampleGridMiasma(grid: WorldGrid, tx: number, ty: number): number {
  const cx = tx < 0 ? 0 : tx >= grid.width ? grid.width - 1 : tx;
  const cy = ty < 0 ? 0 : ty >= grid.height ? grid.height - 1 : ty;
  return grid.islandMiasma[cy * grid.width + cx];
}

/**
 * Computes a fast coarse signature of a chunk's Miasma reclamation state (including
 * a 1-tile clamped border halo so corner-blended ground seams stay stitched across chunks).
 */
function computeChunkMiasmaSignature(grid: WorldGrid, cx: number, cy: number): number {
  const startX = Math.max(0, cx * CHUNK_SIZE - 1);
  const startY = Math.max(0, cy * CHUNK_SIZE - 1);
  const endX = Math.min(grid.width, (cx + 1) * CHUNK_SIZE + 1);
  const endY = Math.min(grid.height, (cy + 1) * CHUNK_SIZE + 1);
  let sig = 2166136261;
  for (let ty = startY; ty < endY; ty++) {
    const rowOff = ty * grid.width;
    for (let tx = startX; tx < endX; tx++) {
      // Quantize miasma to 6 steps so smooth reclaimed boundaries update cleanly without thrashing
      const q = Math.min(5, Math.floor(grid.islandMiasma[rowOff + tx] * 5.99));
      sig = Math.imul(sig ^ q, 16777619);
    }
  }
  return sig >>> 0;
}

/**
 * 16x16 Dirty-Flagged Offscreen Terrain Chunk Cache.
 * - Decoupled fixed world texel density (768^2 mobile-crisp / 1024^2 desktop-rich)
 * - Strict LRU eviction cap (24 mobile / 36 desktop)
 * - Hard rebuild throttle of <= 2 dirty chunks per frame
 * - Dual-Grid organic rounded shorelines & biome blends, auto-tiled paths & tilled soil
 */
export class ChunkTerrainCache {
  private readonly entries = new Map<number, CachedChunkEntry>();
  private readonly surfaceFactory: ChunkSurfaceFactory;

  private qualityTier: QualityTier = 'desktop-rich';
  private tilePx = CHUNK_TEXELS_DESKTOP;
  private maxResident = CHUNK_LRU_CAP_DESKTOP;

  private gridWidth = 0;
  private gridHeight = 0;
  private chunksX = 0;
  private chunksY = 0;

  private frameCounter = 0;
  private lastFrameRebuiltCount = 0;
  private totalRebuilds = 0;

  constructor(qualityTier: QualityTier = 'desktop-rich', surfaceFactory?: ChunkSurfaceFactory) {
    this.surfaceFactory = surfaceFactory ?? defaultSurfaceFactory;
    this.setQualityTier(qualityTier);
  }

  public setQualityTier(tier: QualityTier): void {
    const nextTilePx = tier === 'mobile-crisp' ? CHUNK_TEXELS_MOBILE : CHUNK_TEXELS_DESKTOP;
    const nextMaxResident = tier === 'mobile-crisp' ? CHUNK_LRU_CAP_MOBILE : CHUNK_LRU_CAP_DESKTOP;
    const resolutionChanged = nextTilePx !== this.tilePx;
    this.qualityTier = tier;
    this.tilePx = nextTilePx;
    this.maxResident = nextMaxResident;

    if (resolutionChanged) {
      this.clear();
    } else {
      this.evictToCap(-1, -1, 0, 0);
    }
  }

  public getQualityTier(): QualityTier {
    return this.qualityTier;
  }

  public getChunkPixelSize(): number {
    return this.tilePx * CHUNK_SIZE;
  }

  public getMaxResident(): number {
    return this.maxResident;
  }

  public getResidentCount(): number {
    return this.entries.size;
  }

  public getLastFrameRebuiltCount(): number {
    return this.lastFrameRebuiltCount;
  }

  public getTotalRebuilds(): number {
    return this.totalRebuilds;
  }

  public invalidateAll(): void {
    for (const entry of this.entries.values()) {
      entry.dirty = true;
    }
  }

  public markChunkDirty(chunkIdx: number): void {
    const entry = this.entries.get(chunkIdx);
    if (entry) {
      entry.dirty = true;
    }
  }

  public markTileDirty(tx: number, ty: number): void {
    if (this.chunksX <= 0 || this.chunksY <= 0) return;
    const cx = Math.floor(tx / CHUNK_SIZE);
    const cy = Math.floor(ty / CHUNK_SIZE);
    this.markChunkCoordDirty(cx, cy);

    // Dual-Grid & auto-tile neighbors on chunk edges also need repaint
    const localX = tx - cx * CHUNK_SIZE;
    const localY = ty - cy * CHUNK_SIZE;
    if (localX === 0) this.markChunkCoordDirty(cx - 1, cy);
    if (localX === CHUNK_SIZE - 1) this.markChunkCoordDirty(cx + 1, cy);
    if (localY === 0) this.markChunkCoordDirty(cx, cy - 1);
    if (localY === CHUNK_SIZE - 1) this.markChunkCoordDirty(cx, cy + 1);
  }

  private markChunkCoordDirty(cx: number, cy: number): void {
    if (cx < 0 || cy < 0 || cx >= this.chunksX || cy >= this.chunksY) return;
    this.markChunkDirty(cy * this.chunksX + cx);
  }

  public clear(): void {
    this.entries.clear();
  }

  /**
   * Ensures visible chunks are prepared (at most 2 dirty rebuilds per frame)
   * and returns the visible resident chunk canvases for blitting.
   */
  public prepareVisibleChunks(
    grid: WorldGrid,
    viewport: CameraViewport,
    mood: TimeMood,
  ): Array<{ cx: number; cy: number; canvas: OffscreenSurface }> {
    this.frameCounter++;
    this.lastFrameRebuiltCount = 0;

    if (grid.width !== this.gridWidth || grid.height !== this.gridHeight) {
      this.gridWidth = grid.width;
      this.gridHeight = grid.height;
      this.chunksX = grid.chunksX;
      this.chunksY = grid.chunksY;
      this.clear();
    }

    const moodKey = getMoodBucketKey(mood);

    const minCx = Math.max(0, Math.floor(viewport.minCol / CHUNK_SIZE));
    const maxCx = Math.min(grid.chunksX - 1, Math.floor(viewport.maxCol / CHUNK_SIZE));
    const minCy = Math.max(0, Math.floor(viewport.minRow / CHUNK_SIZE));
    const maxCy = Math.min(grid.chunksY - 1, Math.floor(viewport.maxRow / CHUNK_SIZE));

    const centerCx = viewport.x / CHUNK_SIZE;
    const centerCy = viewport.y / CHUNK_SIZE;

    // Collect visible chunk coordinates sorted closest-to-camera first
    const visibleCandidates: Array<{ cx: number; cy: number; chunkIdx: number; distSq: number }> = [];
    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const chunkIdx = cy * grid.chunksX + cx;
        const dx = cx + 0.5 - centerCx;
        const dy = cy + 0.5 - centerCy;
        visibleCandidates.push({ cx, cy, chunkIdx, distSq: dx * dx + dy * dy });
      }
    }
    visibleCandidates.sort((a, b) => a.distSq - b.distSq);

    const readyList: Array<{ cx: number; cy: number; canvas: OffscreenSurface }> = [];
    let rebuildsThisFrame = 0;

    for (const cand of visibleCandidates) {
      let entry = this.entries.get(cand.chunkIdx);
      let needsRebuild = false;

      if (!entry) {
        needsRebuild = true;
      } else {
        entry.lastUsedFrame = this.frameCounter;
        const gridMarkedDirty = (grid.chunkDirty[cand.chunkIdx] & DIRTY_TERRAIN) !== 0;
        if (entry.lastCheckedFogVersion !== grid.fogVersion) {
          const nextSig = computeChunkMiasmaSignature(grid, cand.cx, cand.cy);
          if (nextSig !== entry.builtMiasmaSig) {
            entry.dirty = true;
          }
          entry.lastCheckedFogVersion = grid.fogVersion;
        }
        if (entry.dirty || gridMarkedDirty || entry.builtMoodKey !== moodKey) {
          needsRebuild = true;
        }
      }

      if (needsRebuild && rebuildsThisFrame < MAX_CHUNK_REBUILDS_PER_FRAME) {
        if (!entry) {
          const pxSize = this.tilePx * CHUNK_SIZE;
          const surface = this.surfaceFactory(pxSize, pxSize);
          if (surface) {
            entry = {
              chunkIdx: cand.chunkIdx,
              cx: cand.cx,
              cy: cand.cy,
              canvas: surface.canvas,
              ctx: surface.ctx,
              lastUsedFrame: this.frameCounter,
              builtMoodKey: '',
              builtMiasmaSig: 0,
              lastCheckedFogVersion: -1,
              dirty: true,
            };
            this.entries.set(cand.chunkIdx, entry);
          }
        }

        if (entry) {
          this.bakeChunk(entry, grid, mood, moodKey);
          rebuildsThisFrame++;
          this.totalRebuilds++;
        }
      }

      if (entry) {
        readyList.push({ cx: entry.cx, cy: entry.cy, canvas: entry.canvas });
      }
    }

    this.lastFrameRebuiltCount = rebuildsThisFrame;

    // Enforce strict LRU cap by evicting oldest/furthest non-visible chunks
    this.evictToCap(minCx, maxCx, minCy, maxCy, centerCx, centerCy);

    return readyList;
  }

  /**
   * Blits all visible baked chunks onto the main canvas.
   * For any visible chunk still awaiting its throttled rebuild slot, paints a fast
   * low-cost solid biome fill so there is NEVER a blank flicker on zoom-out.
   */
  public blitVisibleChunks(
    ctx: CanvasRenderingContext2D,
    grid: WorldGrid,
    viewport: CameraViewport,
    originX: number,
    originY: number,
    mood: TimeMood,
  ): void {
    const ready = this.prepareVisibleChunks(grid, viewport, mood);
    const chunkWorldPx = CHUNK_SIZE * viewport.zoom;

    const minCx = Math.max(0, Math.floor(viewport.minCol / CHUNK_SIZE));
    const maxCx = Math.min(grid.chunksX - 1, Math.floor(viewport.maxCol / CHUNK_SIZE));
    const minCy = Math.max(0, Math.floor(viewport.minRow / CHUNK_SIZE));
    const maxCy = Math.min(grid.chunksY - 1, Math.floor(viewport.maxRow / CHUNK_SIZE));

    // Paint quick coarse fallback only if a visible chunk hasn't baked yet
    if (ready.length < (maxCx - minCx + 1) * (maxCy - minCy + 1)) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        for (let cx = minCx; cx <= maxCx; cx++) {
          const chunkIdx = cy * grid.chunksX + cx;
          if (this.entries.has(chunkIdx)) continue;
          const sampleTx = Math.min(grid.width - 1, cx * CHUNK_SIZE + 8);
          const sampleTy = Math.min(grid.height - 1, cy * CHUNK_SIZE + 8);
          const idx = sampleTy * grid.width + sampleTx;
          const colors = getTerrainColors(
            grid.terrainId[idx],
            grid.biomeIndex[idx],
            mood,
            grid.islandMiasma[idx],
          );
          ctx.fillStyle = colors.base;
          ctx.fillRect(
            originX + cx * chunkWorldPx,
            originY + cy * chunkWorldPx,
            chunkWorldPx + 0.5,
            chunkWorldPx + 0.5,
          );
        }
      }
    }

    for (const chunk of ready) {
      const dx = originX + chunk.cx * chunkWorldPx;
      const dy = originY + chunk.cy * chunkWorldPx;
      ctx.drawImage(chunk.canvas, dx, dy, chunkWorldPx + 0.5, chunkWorldPx + 0.5);
    }
  }

  private evictToCap(
    visMinCx: number,
    visMaxCx: number,
    visMinCy: number,
    visMaxCy: number,
    centerCx = 0,
    centerCy = 0,
  ): void {
    while (this.entries.size > this.maxResident) {
      let victimKey = -1;
      let victimScore = Infinity;

      for (const [key, entry] of this.entries.entries()) {
        const isVisible =
          entry.cx >= visMinCx &&
          entry.cx <= visMaxCx &&
          entry.cy >= visMinCy &&
          entry.cy <= visMaxCy;
        const dx = entry.cx + 0.5 - centerCx;
        const dy = entry.cy + 0.5 - centerCy;
        const dist = dx * dx + dy * dy;
        // Prefer evicting non-visible, oldest-used, furthest chunks
        const score = (isVisible ? 1e9 : 0) + entry.lastUsedFrame * 100 - dist;
        if (score < victimScore) {
          victimScore = score;
          victimKey = key;
        }
      }

      if (victimKey === -1) break;
      this.entries.delete(victimKey);
    }
  }

  private bakeChunk(
    entry: CachedChunkEntry,
    grid: WorldGrid,
    mood: TimeMood,
    moodKey: string,
  ): void {
    const ctx = entry.ctx;
    const px = this.tilePx;
    const chunkPx = CHUNK_SIZE * px;
    const baseTx = entry.cx * CHUNK_SIZE;
    const baseTy = entry.cy * CHUNK_SIZE;

    ctx.clearRect(0, 0, chunkPx, chunkPx);

    // Pass A: Organic multi-tile ocean/ground fill with continuous corner-blended Miasma transitions
    const subPx = px * 0.25;
    for (let ly = 0; ly < CHUNK_SIZE; ly++) {
      const ty = baseTy + ly;
      if (ty >= grid.height) break;
      const rowOff = ty * grid.width;

      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const tx = baseTx + lx;
        if (tx >= grid.width) break;
        const idx = rowOff + tx;
        const terrain = grid.terrainId[idx];
        const biome = grid.biomeIndex[idx];
        const variant = grid.decorVariant[idx];
        const x = lx * px;
        const y = ly * px;
        const organicMix = computeOrganicGroundMix(tx, ty);

        if (!isLandTerrain(terrain)) {
          const colors = getTerrainColors(terrain, biome, mood, 0);
          ctx.fillStyle = lerpHex(colors.base, colors.alt, organicMix);
          ctx.fillRect(x, y, px + 0.5, px + 0.5);
          this.drawWaterBaseDetails(ctx, x, y, px, tx, ty, terrain, mood);
          continue;
        }

        // Compute 4 shared corner miasma densities via 2x2 tile-corner averaging + smoothstep
        const mC = grid.islandMiasma[idx];
        const mN = sampleGridMiasma(grid, tx, ty - 1);
        const mS = sampleGridMiasma(grid, tx, ty + 1);
        const mW = sampleGridMiasma(grid, tx - 1, ty);
        const mE = sampleGridMiasma(grid, tx + 1, ty);
        const mNW = sampleGridMiasma(grid, tx - 1, ty - 1);
        const mNE = sampleGridMiasma(grid, tx + 1, ty - 1);
        const mSW = sampleGridMiasma(grid, tx - 1, ty + 1);
        const mSE = sampleGridMiasma(grid, tx + 1, ty + 1);

        const cTL = smoothstep((mC + mN + mW + mNW) * 0.25);
        const cTR = smoothstep((mC + mN + mE + mNE) * 0.25);
        const cBL = smoothstep((mC + mS + mW + mSW) * 0.25);
        const cBR = smoothstep((mC + mS + mE + mSE) * 0.25);

        const minC = Math.min(cTL, cTR, cBL, cBR);
        const maxC = Math.max(cTL, cTR, cBL, cBR);
        const avgC = (cTL + cTR + cBL + cBR) * 0.25;
        const colors = getTerrainColors(terrain, biome, mood, avgC);

        if (maxC - minC < 0.04) {
          // Uniform interior (fully reclaimed or fully shrouded): single fast organic fill
          ctx.fillStyle = lerpHex(colors.base, colors.alt, organicMix);
          ctx.fillRect(x, y, px + 0.5, px + 0.5);
        } else {
          // Smooth 4x4 bilinear corner interpolation across Miasma perimeter tiles (zero stair-stepping!)
          const warmColors = getTerrainColors(terrain, biome, mood, 0);
          const fogColors = getTerrainColors(terrain, biome, mood, 1);
          const warmFill = lerpHex(warmColors.base, warmColors.alt, organicMix);
          const fogFill = lerpHex(fogColors.base, fogColors.alt, organicMix);
          for (let sy = 0; sy < 4; sy++) {
            const v = (sy + 0.5) * 0.25;
            const fy = y + sy * subPx;
            for (let sx = 0; sx < 4; sx++) {
              const u = (sx + 0.5) * 0.25;
              const topM = cTL + (cTR - cTL) * u;
              const botM = cBL + (cBR - cBL) * u;
              const cellM = topM + (botM - topM) * v;
              ctx.fillStyle = lerpHex(warmFill, fogFill, cellM);
              ctx.fillRect(x + sx * subPx, fy, subPx + 0.65, subPx + 0.65);
            }
          }
        }

        // Sparse (~28-35%) storybook biome micro-details so buildings & characters pop cleanly
        this.drawBiomeGroundDetails(ctx, x, y, px, tx, ty, terrain, biome, variant, colors, avgC);
      }
    }

    // Pass B: Dual-Grid organic rounded shorelines & biome transitions
    this.drawDualGridTransitions(ctx, grid, baseTx, baseTy, px, mood);

    // Pass C: Auto-tiled Tilled Soil, Cobblestone Paths, and Ferry Pier Planks
    for (let ly = 0; ly < CHUNK_SIZE; ly++) {
      const ty = baseTy + ly;
      if (ty >= grid.height) break;
      const rowOff = ty * grid.width;

      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const tx = baseTx + lx;
        if (tx >= grid.width) break;
        const idx = rowOff + tx;
        const flags = grid.tileFlags[idx];
        if (flags === 0) continue;

        const x = lx * px;
        const y = ly * px;

        if ((flags & TILE_FLAG_PIER) !== 0) {
          this.drawPierPlanks(ctx, x, y, px);
        }
        if ((flags & TILE_FLAG_TILLED) !== 0) {
          this.drawTilledSoil(ctx, grid, tx, ty, x, y, px, flags);
        }
        if ((flags & (TILE_FLAG_PATH | TILE_FLAG_PATH_TIER2)) !== 0) {
          this.drawCobblePath(ctx, grid, tx, ty, x, y, px, flags, grid.pathWallMask[idx] & 0x0f);
        }
      }
    }

    entry.dirty = false;
    entry.builtMoodKey = moodKey;
    entry.builtMiasmaSig = computeChunkMiasmaSignature(grid, entry.cx, entry.cy);
    entry.lastCheckedFogVersion = grid.fogVersion;
    // Clear terrain dirty bit once baked
    grid.chunkDirty[entry.chunkIdx] &= ~DIRTY_TERRAIN;
  }

  private drawWaterBaseDetails(
    ctx: OffscreenCtx2D,
    x: number,
    y: number,
    px: number,
    tx: number,
    ty: number,
    terrain: number,
    mood: TimeMood,
  ): void {
    const r = hashTile(tx, ty, 17);
    if (terrain === TerrainId.SHALLOW_WATER) {
      ctx.fillStyle = rgba(mood.foamColor, 0.08 + r * 0.06);
      ctx.beginPath();
      ctx.ellipse(
        x + px * (0.28 + r * 0.44),
        y + px * (0.35 + hashTile(tx, ty, 31) * 0.35),
        px * 0.32,
        px * 0.1,
        0,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    } else if (r > 0.65) {
      ctx.fillStyle = rgba(mood.oceanShallow, 0.16);
      ctx.fillRect(x + px * 0.15, y + px * (0.4 + (r - 0.65)), px * 0.52, Math.max(1.5, px * 0.05));
    }
  }

  private drawBiomeGroundDetails(
    ctx: OffscreenCtx2D,
    x: number,
    y: number,
    px: number,
    tx: number,
    ty: number,
    terrain: number,
    biome: number,
    variant: number,
    colors: { base: string; alt: string; accent: string; foliage: string; patchAlpha: number },
    miasma: number,
  ): void {
    const rSelect = hashTile(tx, ty, 3);
    const r1 = hashTile(tx, ty, 11);
    const r2 = hashTile(tx, ty, 23);
    const r3 = hashTile(tx, ty, 41);
    const clarity = 1 - miasma * 0.45;

    // Very sparse (~13%) whisper-soft organic watercolor moss/loam mottling (no per-tile ovals!)
    if (rSelect < 0.13) {
      ctx.fillStyle = rgba(colors.accent, 0.065 * clarity);
      ctx.beginPath();
      ctx.ellipse(
        x + px * (0.26 + r1 * 0.48),
        y + px * (0.28 + r2 * 0.44),
        px * (0.24 + r1 * 0.12),
        px * (0.14 + r2 * 0.08),
        r3 * Math.PI,
        0,
        Math.PI * 2,
      );
      ctx.fill();
      return;
    }

    // Leave ~55-60% of tiles clean open ground so buildings, crops, villagers & pets pop clearly
    if (rSelect < 0.68) return;

    const ox = x + px * (0.2 + r1 * 0.6);
    const oy = y + px * (0.24 + r2 * 0.54);

    if (terrain === TerrainId.CLIFF_ROCK || biome === 6) {
      // Obsidian Crags: sparse basalt fracture strokes, mossy crag pebbles & rare witchstone flecks
      if (r3 < 0.55) {
        ctx.strokeStyle = rgba('#0b0a12', 0.34 * clarity);
        ctx.lineWidth = Math.max(1, px * 0.028);
        ctx.beginPath();
        ctx.moveTo(x + px * (0.16 + r1 * 0.16), y + px * (0.32 + r2 * 0.32));
        ctx.lineTo(x + px * (0.48 + r2 * 0.12), y + px * (0.44 + r1 * 0.18));
        ctx.lineTo(x + px * (0.76 + r1 * 0.1), y + px * (0.34 + r3 * 0.24));
        ctx.stroke();
      } else {
        ctx.fillStyle = rgba(colors.accent, 0.34 * clarity);
        ctx.beginPath();
        ctx.ellipse(ox, oy, px * 0.07, px * 0.045, r1 * 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = rgba(colors.foliage, 0.26 * clarity);
        ctx.beginPath();
        ctx.arc(ox + px * 0.08, oy + px * 0.04, px * 0.032, 0, Math.PI * 2);
        ctx.fill();
      }
      if (variant % 4 === 0 && miasma < 0.55) {
        ctx.fillStyle = rgba(PALETTE.witchstonePurple, 0.48 * clarity);
        ctx.beginPath();
        ctx.moveTo(ox, oy - px * 0.055);
        ctx.lineTo(ox + px * 0.04, oy);
        ctx.lineTo(ox, oy + px * 0.055);
        ctx.lineTo(ox - px * 0.04, oy);
        ctx.closePath();
        ctx.fill();
      }
      return;
    }

    if (terrain === TerrainId.SHOALS_BEACH || biome === 7) {
      // Haunted Shoals: delicate wind-rippled sand arcs, sea-salt pebbles & shell glints
      if (r3 < 0.55) {
        ctx.strokeStyle = rgba(colors.accent, 0.24 * clarity);
        ctx.lineWidth = Math.max(1, px * 0.025);
        ctx.beginPath();
        ctx.moveTo(ox - px * 0.14, oy);
        ctx.quadraticCurveTo(ox, oy - px * 0.05, ox + px * 0.15, oy + px * 0.01);
        ctx.stroke();
      } else {
        ctx.fillStyle = rgba(PALETTE.seaSaltIce, 0.34 * clarity);
        ctx.beginPath();
        ctx.ellipse(ox, oy, px * 0.055, px * 0.035, r1 * 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = rgba(colors.accent, 0.3 * clarity);
        ctx.beginPath();
        ctx.arc(ox - px * 0.08, oy + px * 0.05, px * 0.026, 0, Math.PI * 2);
        ctx.fill();
      }
      return;
    }

    if (biome === 1) {
      // Whispering Pine Woods: delicate 3-blade grass tufts, fallen pine-needle clusters & tiny clover
      if (r3 < 0.52) {
        ctx.strokeStyle = rgba(colors.foliage, 0.42 * clarity);
        ctx.lineWidth = Math.max(1, px * 0.028);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(ox, oy + px * 0.05);
        ctx.quadraticCurveTo(ox - px * 0.05, oy - px * 0.03, ox - px * 0.08, oy - px * 0.07);
        ctx.moveTo(ox, oy + px * 0.05);
        ctx.quadraticCurveTo(ox + px * 0.01, oy - px * 0.04, ox + px * 0.02, oy - px * 0.09);
        ctx.moveTo(ox, oy + px * 0.05);
        ctx.quadraticCurveTo(ox + px * 0.06, oy - px * 0.02, ox + px * 0.09, oy - px * 0.06);
        ctx.stroke();
      } else if (r3 < 0.84) {
        // Fallen russet pine-needle cluster
        const needleCol = miasma > 0.5 ? colors.accent : '#8d6243';
        ctx.strokeStyle = rgba(needleCol, 0.38 * clarity);
        ctx.lineWidth = Math.max(1, px * 0.022);
        ctx.beginPath();
        ctx.moveTo(ox - px * 0.07, oy + px * 0.03);
        ctx.lineTo(ox + px * 0.06, oy - px * 0.04);
        ctx.moveTo(ox - px * 0.04, oy - px * 0.05);
        ctx.lineTo(ox + px * 0.07, oy + px * 0.04);
        ctx.stroke();
      } else {
        // Tiny warm autumn clover & blossom speck
        ctx.fillStyle = rgba(colors.foliage, 0.4 * clarity);
        ctx.beginPath();
        ctx.arc(ox - px * 0.035, oy, px * 0.03, 0, Math.PI * 2);
        ctx.arc(ox + px * 0.035, oy, px * 0.03, 0, Math.PI * 2);
        ctx.arc(ox, oy - px * 0.035, px * 0.03, 0, Math.PI * 2);
        ctx.fill();
        if (miasma < 0.5) {
          ctx.fillStyle = rgba(PALETTE.autumnGold, 0.48);
          ctx.beginPath();
          ctx.arc(ox, oy - px * 0.01, px * 0.02, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (biome === 2) {
      // Pumpkin Patch Hollow: sparse angled autumn leaves & golden harvest blossom specks
      if (r3 < 0.72) {
        const leafA = miasma > 0.5 ? colors.accent : PALETTE.autumnOrange;
        const leafB = miasma > 0.5 ? colors.foliage : PALETTE.autumnGold;
        ctx.fillStyle = rgba(leafA, 0.42 * clarity);
        ctx.beginPath();
        ctx.ellipse(ox, oy, px * 0.07, px * 0.036, r1 * 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = rgba(leafB, 0.38 * clarity);
        ctx.beginPath();
        ctx.ellipse(ox + px * 0.09, oy + px * 0.06, px * 0.052, px * 0.028, r2 * 2.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.strokeStyle = rgba(colors.foliage, 0.4 * clarity);
        ctx.lineWidth = Math.max(1, px * 0.026);
        ctx.beginPath();
        ctx.moveTo(ox, oy + px * 0.05);
        ctx.lineTo(ox - px * 0.04, oy - px * 0.06);
        ctx.moveTo(ox, oy + px * 0.05);
        ctx.lineTo(ox + px * 0.05, oy - px * 0.05);
        ctx.stroke();
        if (miasma < 0.5) {
          ctx.fillStyle = rgba(PALETTE.hearthGold, 0.55);
          ctx.beginPath();
          ctx.arc(ox - px * 0.04, oy - px * 0.065, px * 0.025, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (biome === 3) {
      // Misty Saltmarsh: slender leaning marsh reed blades & delicate misty shimmer
      if (r3 < 0.75) {
        ctx.strokeStyle = rgba(colors.foliage, 0.44 * clarity);
        ctx.lineWidth = Math.max(1, px * 0.028);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(ox - px * 0.03, oy + px * 0.06);
        ctx.quadraticCurveTo(ox - px * 0.05, oy - px * 0.03, ox - px * 0.02, oy - px * 0.1);
        ctx.moveTo(ox + px * 0.02, oy + px * 0.06);
        ctx.quadraticCurveTo(ox + px * 0.05, oy - px * 0.02, ox + px * 0.07, oy - px * 0.09);
        ctx.stroke();
      } else {
        ctx.strokeStyle = rgba(colors.accent, 0.3 * clarity);
        ctx.lineWidth = Math.max(1, px * 0.025);
        ctx.beginPath();
        ctx.moveTo(ox - px * 0.1, oy);
        ctx.lineTo(ox + px * 0.1, oy);
        ctx.stroke();
      }
    } else if (biome === 4) {
      // Moonlit Graveyard: mossy slate flagstone flecks & tiny moon-lavender sprigs
      if (r3 < 0.48) {
        ctx.fillStyle = rgba(PALETTE.stoneLight, 0.2 * clarity);
        ctx.beginPath();
        ctx.ellipse(ox, oy, px * 0.085, px * 0.05, r1 * 0.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = rgba(colors.foliage, 0.26 * clarity);
        ctx.beginPath();
        ctx.ellipse(ox + px * 0.09, oy + px * 0.05, px * 0.05, px * 0.032, r2 * 0.8, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.strokeStyle = rgba(colors.foliage, 0.36 * clarity);
        ctx.lineWidth = Math.max(1, px * 0.024);
        ctx.beginPath();
        ctx.moveTo(ox, oy + px * 0.05);
        ctx.lineTo(ox - px * 0.03, oy - px * 0.05);
        ctx.moveTo(ox, oy + px * 0.05);
        ctx.lineTo(ox + px * 0.04, oy - px * 0.04);
        ctx.stroke();
        ctx.fillStyle = rgba(miasma > 0.55 ? colors.accent : PALETTE.moonLavender, 0.46 * clarity);
        ctx.beginPath();
        ctx.arc(ox - px * 0.03, oy - px * 0.055, px * 0.026, 0, Math.PI * 2);
        ctx.arc(ox + px * 0.04, oy - px * 0.045, px * 0.022, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (biome === 5) {
      // Cinder Orchard: warm crimson & cider-gold fallen orchard leaves
      const petalCol = miasma > 0.5 ? colors.accent : '#d9573b';
      const goldCol = miasma > 0.5 ? colors.foliage : PALETTE.autumnGold;
      ctx.fillStyle = rgba(petalCol, 0.42 * clarity);
      ctx.beginPath();
      ctx.ellipse(ox, oy, px * 0.06, px * 0.034, r1 * 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = rgba(goldCol, 0.34 * clarity);
      ctx.beginPath();
      ctx.ellipse(ox - px * 0.08, oy + px * 0.06, px * 0.048, px * 0.028, r2 * 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /**
   * Dual-Grid Marching-Squares pass shifted by (-0.5, -0.5) tiles:
   * Draws organically rounded coves/peninsulas along water<->land boundaries and
   * smooth rounded biome-edge transitions without blocky 90-degree corners.
   */
  private drawDualGridTransitions(
    ctx: OffscreenCtx2D,
    grid: WorldGrid,
    baseTx: number,
    baseTy: number,
    px: number,
    mood: TimeMood,
  ): void {
    const sampleTerrain = (tx: number, ty: number): number => {
      if (tx < 0 || ty < 0 || tx >= grid.width || ty >= grid.height) return TerrainId.DEEP_OCEAN;
      return grid.terrainId[ty * grid.width + tx];
    };
    const sampleBiome = (tx: number, ty: number): number => {
      if (tx < 0 || ty < 0 || tx >= grid.width || ty >= grid.height) return 0;
      return grid.biomeIndex[ty * grid.width + tx];
    };
    const sampleMiasma = (tx: number, ty: number): number => {
      if (tx < 0 || ty < 0 || tx >= grid.width || ty >= grid.height) return 1;
      return grid.islandMiasma[ty * grid.width + tx];
    };

    const half = px * 0.5;
    const beachColors = getTerrainColors(TerrainId.SHOALS_BEACH, 7, mood, 0.2);

    // Visual cells cover [-1..CHUNK_SIZE] so rounded corners seamlessly stitch across chunk seams
    for (let ly = -1; ly < CHUNK_SIZE; ly++) {
      const ty = baseTy + ly;
      for (let lx = -1; lx < CHUNK_SIZE; lx++) {
        const tx = baseTx + lx;

        const tTL = sampleTerrain(tx, ty);
        const tTR = sampleTerrain(tx + 1, ty);
        const tBL = sampleTerrain(tx, ty + 1);
        const tBR = sampleTerrain(tx + 1, ty + 1);

        const lTL = isLandTerrain(tTL) ? 1 : 0;
        const lTR = isLandTerrain(tTR) ? 2 : 0;
        const lBL = isLandTerrain(tBL) ? 4 : 0;
        const lBR = isLandTerrain(tBR) ? 8 : 0;
        const landMask = lTL | lTR | lBL | lBR;

        const cx = (lx + 0.5) * px;
        const cy = (ly + 0.5) * px;

        if (landMask > 0 && landMask < 15) {
          // Organic rounded shoreline curve + gentle coastal foam rim!
          const landMiasma = Math.min(
            lTL ? sampleMiasma(tx, ty) : 1,
            lTR ? sampleMiasma(tx + 1, ty) : 1,
            lBL ? sampleMiasma(tx, ty + 1) : 1,
            lBR ? sampleMiasma(tx + 1, ty + 1) : 1,
          );
          const shoreColor = lerpHex(beachColors.base, PALETTE.wetSandNight, landMiasma * 0.55);
          this.drawDualMaskShape(ctx, cx, cy, px, landMask, mood.oceanShallow, shoreColor, mood.foamColor);
          continue;
        }

        // Biome-to-biome soft rounded corner blend on interior land tiles
        if (landMask === 15) {
          const bTL = sampleBiome(tx, ty);
          const bTR = sampleBiome(tx + 1, ty);
          const bBL = sampleBiome(tx, ty + 1);
          const bBR = sampleBiome(tx + 1, ty + 1);
          if (bTL !== bTR || bTL !== bBL || bTL !== bBR) {
            // Paint a soft feathered overlap dot at the junction corner using smoothed 4-tile miasma
            const dominant = Math.max(bTL, bTR, bBL, bBR);
            const avgMiasma = smoothstep(
              (sampleMiasma(tx, ty) +
                sampleMiasma(tx + 1, ty) +
                sampleMiasma(tx, ty + 1) +
                sampleMiasma(tx + 1, ty + 1)) *
                0.25,
            );
            const domColors = getTerrainColors(
              TerrainId.PINE_MOSS,
              dominant,
              mood,
              avgMiasma,
            );
            ctx.fillStyle = rgba(domColors.base, 0.24);
            ctx.beginPath();
            ctx.arc(cx + half, cy + half, px * 0.34, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }
  }

  private drawDualMaskShape(
    ctx: OffscreenCtx2D,
    x: number,
    y: number,
    px: number,
    mask: number,
    waterColor: string,
    shoreColor: string,
    foamColor: string,
  ): void {
    const r = px * 0.5;
    ctx.save();

    // Base water under the dual cell
    ctx.fillStyle = waterColor;
    ctx.fillRect(x, y, px, px);

    // Draw organic rounded land geometry matching the 4-bit corner mask (TL=1, TR=2, BL=4, BR=8)
    ctx.fillStyle = shoreColor;
    ctx.strokeStyle = rgba(foamColor, 0.42);
    ctx.lineWidth = Math.max(1.5, px * 0.065);

    const drawCornerArc = (cx: number, cy: number, startA: number, endA: number): void => {
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r, startA, endA);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx, cy, r, startA, endA);
      ctx.stroke();
    };

    switch (mask) {
      case 1: // TL only
        drawCornerArc(x, y, 0, Math.PI * 0.5);
        break;
      case 2: // TR only
        drawCornerArc(x + px, y, Math.PI * 0.5, Math.PI);
        break;
      case 4: // BL only
        drawCornerArc(x, y + px, -Math.PI * 0.5, 0);
        break;
      case 8: // BR only
        drawCornerArc(x + px, y + px, Math.PI, Math.PI * 1.5);
        break;

      case 3: // Top half (TL+TR)
        ctx.fillRect(x, y, px, r);
        ctx.beginPath();
        ctx.moveTo(x, y + r);
        ctx.lineTo(x + px, y + r);
        ctx.stroke();
        break;
      case 12: // Bottom half (BL+BR)
        ctx.fillRect(x, y + r, px, r);
        ctx.beginPath();
        ctx.moveTo(x, y + r);
        ctx.lineTo(x + px, y + r);
        ctx.stroke();
        break;
      case 5: // Left half (TL+BL)
        ctx.fillRect(x, y, r, px);
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.lineTo(x + r, y + px);
        ctx.stroke();
        break;
      case 10: // Right half (TR+BR)
        ctx.fillRect(x + r, y, r, px);
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.lineTo(x + r, y + px);
        ctx.stroke();
        break;

      case 9: // Diagonal TL+BR saddle
        drawCornerArc(x, y, 0, Math.PI * 0.5);
        drawCornerArc(x + px, y + px, Math.PI, Math.PI * 1.5);
        break;
      case 6: // Diagonal TR+BL saddle
        drawCornerArc(x + px, y, Math.PI * 0.5, Math.PI);
        drawCornerArc(x, y + px, -Math.PI * 0.5, 0);
        break;

      case 14: // Missing TL (concave cove)
        ctx.fillRect(x, y, px, px);
        ctx.fillStyle = waterColor;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.arc(x, y, r, 0, Math.PI * 0.5);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 0.5);
        ctx.stroke();
        break;
      case 13: // Missing TR
        ctx.fillRect(x, y, px, px);
        ctx.fillStyle = waterColor;
        ctx.beginPath();
        ctx.moveTo(x + px, y);
        ctx.arc(x + px, y, r, Math.PI * 0.5, Math.PI);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x + px, y, r, Math.PI * 0.5, Math.PI);
        ctx.stroke();
        break;
      case 11: // Missing BL
        ctx.fillRect(x, y, px, px);
        ctx.fillStyle = waterColor;
        ctx.beginPath();
        ctx.moveTo(x, y + px);
        ctx.arc(x, y + px, r, -Math.PI * 0.5, 0);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x, y + px, r, -Math.PI * 0.5, 0);
        ctx.stroke();
        break;
      case 7: // Missing BR
        ctx.fillRect(x, y, px, px);
        ctx.fillStyle = waterColor;
        ctx.beginPath();
        ctx.moveTo(x + px, y + px);
        ctx.arc(x + px, y + px, r, Math.PI, Math.PI * 1.5);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x + px, y + px, r, Math.PI, Math.PI * 1.5);
        ctx.stroke();
        break;
    }

    ctx.restore();
  }

  private drawTilledSoil(
    ctx: OffscreenCtx2D,
    grid: WorldGrid,
    tx: number,
    ty: number,
    x: number,
    y: number,
    px: number,
    flags: number,
  ): void {
    const wet = (flags & TILE_FLAG_WATERED) !== 0;
    const fertile = (flags & TILE_FLAG_FERTILE_LOAM) !== 0;

    const hasNeighborTilled = (nx: number, ny: number): boolean => {
      if (nx < 0 || ny < 0 || nx >= grid.width || ny >= grid.height) return false;
      return (grid.tileFlags[ny * grid.width + nx] & TILE_FLAG_TILLED) !== 0;
    };

    const padN = hasNeighborTilled(tx, ty - 1) ? 0 : px * 0.08;
    const padS = hasNeighborTilled(tx, ty + 1) ? 0 : px * 0.08;
    const padW = hasNeighborTilled(tx - 1, ty) ? 0 : px * 0.08;
    const padE = hasNeighborTilled(tx + 1, ty) ? 0 : px * 0.08;

    const bx = x + padW;
    const by = y + padN;
    const bw = px - padW - padE;
    const bh = px - padN - padS;

    ctx.fillStyle = wet ? PALETTE.soilWetBase : PALETTE.soilBase;
    ctx.fillRect(bx, by, bw, bh);

    // Rich horizontal planting furrows
    ctx.fillStyle = wet ? PALETTE.soilWetFurrow : PALETTE.soilFurrow;
    const rows = 4;
    const rowStep = bh / rows;
    for (let i = 0; i < rows; i++) {
      ctx.fillRect(bx + px * 0.05, by + i * rowStep + rowStep * 0.42, bw - px * 0.1, Math.max(1.5, px * 0.06));
    }

    // Wet sheen or fertile gold rim
    if (wet) {
      ctx.fillStyle = rgba(PALETTE.soilWetSheen, 0.22);
      ctx.fillRect(bx + px * 0.08, by + px * 0.08, bw - px * 0.16, px * 0.1);
    } else if (fertile) {
      ctx.strokeStyle = rgba(PALETTE.fertileLoamGold, 0.45);
      ctx.lineWidth = Math.max(1, px * 0.03);
      ctx.strokeRect(bx + 1, by + 1, bw - 2, bh - 2);
    }
  }

  private drawCobblePath(
    ctx: OffscreenCtx2D,
    grid: WorldGrid,
    tx: number,
    ty: number,
    x: number,
    y: number,
    px: number,
    flags: number,
    maskFromGrid: number,
  ): void {
    // Derive 4-bit cardinal mask if pathWallMask wasn't populated yet
    let mask = maskFromGrid;
    if (mask === 0) {
      const hasPath = (nx: number, ny: number): boolean => {
        if (nx < 0 || ny < 0 || nx >= grid.width || ny >= grid.height) return false;
        return (grid.tileFlags[ny * grid.width + nx] & (TILE_FLAG_PATH | TILE_FLAG_PATH_TIER2)) !== 0;
      };
      mask =
        (hasPath(tx, ty - 1) ? 1 : 0) |
        (hasPath(tx + 1, ty) ? 2 : 0) |
        (hasPath(tx, ty + 1) ? 4 : 0) |
        (hasPath(tx - 1, ty) ? 8 : 0);
    }

    const tier2 = (flags & TILE_FLAG_PATH_TIER2) !== 0;
    const cx = x + px * 0.5;
    const cy = y + px * 0.5;
    const roadW = px * 0.64;
    const halfW = roadW * 0.5;

    // Warm compacted grout bed
    ctx.fillStyle = tier2 ? PALETTE.cobbleGrout : PALETTE.pathDirtEdge;
    ctx.beginPath();
    ctx.arc(cx, cy, halfW, 0, Math.PI * 2);
    ctx.fill();
    if (mask & 1) ctx.fillRect(cx - halfW, y, roadW, px * 0.5);
    if (mask & 2) ctx.fillRect(cx, cy - halfW, px * 0.5, roadW);
    if (mask & 4) ctx.fillRect(cx - halfW, cy, roadW, px * 0.5);
    if (mask & 8) ctx.fillRect(x, cy - halfW, px * 0.5, roadW);

    // Individual cozy rounded flagstones
    const stoneFill = tier2 ? PALETTE.cobbleLight : PALETTE.cobbleMid;
    const stoneHi = tier2 ? '#b3abc2' : PALETTE.stoneLight;
    const stones: Array<[number, number, number, number]> = [
      [0.34, 0.34, 0.24, 0.18],
      [0.64, 0.36, 0.22, 0.18],
      [0.38, 0.64, 0.24, 0.18],
      [0.66, 0.65, 0.2, 0.17],
    ];
    for (let i = 0; i < stones.length; i++) {
      const [sx, sy, sw, sh] = stones[i];
      const jitter = (hashTile(tx, ty, 50 + i) - 0.5) * 0.05;
      const rx = x + (sx + jitter) * px;
      const ry = y + (sy - jitter) * px;
      ctx.fillStyle = i % 2 === 0 ? stoneFill : PALETTE.cobbleDark;
      ctx.beginPath();
      ctx.ellipse(rx, ry, sw * px * 0.5, sh * px * 0.5, jitter, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = rgba(stoneHi, 0.35);
      ctx.beginPath();
      ctx.ellipse(rx - px * 0.02, ry - px * 0.02, sw * px * 0.25, sh * px * 0.2, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawPierPlanks(ctx: OffscreenCtx2D, x: number, y: number, px: number): void {
    ctx.fillStyle = PALETTE.pierWoodDark;
    ctx.fillRect(x, y, px, px);
    ctx.fillStyle = PALETTE.pierWood;
    const planks = 4;
    const step = px / planks;
    for (let i = 0; i < planks; i++) {
      ctx.fillRect(x + 1, y + i * step + 1, px - 2, step - 2.5);
    }
  }
}
