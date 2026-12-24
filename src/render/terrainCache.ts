import { CABIN_BOUNDS, COLS, GameState, ROWS, Tile } from '../game/types.ts';
import {
  getBiomeGroundColors,
  getMoodBucketKey,
  PALETTE,
  rgba,
  TimeMood,
} from './palette.ts';
import { roundedRectPath } from './sprites.ts';

function hash2d(a: number, b: number): number {
  const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

export class TerrainCache {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private tilePx = 96;
  private lastMoodKey = '';
  private lastGroundHash = 0;
  private lastQualityTier: 'desktop-rich' | 'mobile-crisp' = 'desktop-rich';
  private dirty = true;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 1;
    this.canvas.height = 1;
    this.ctx = this.canvas.getContext('2d');
  }

  invalidate(): void {
    this.dirty = true;
  }

  ensureBuilt(
    state: GameState,
    mood: TimeMood,
    qualityTier: 'desktop-rich' | 'mobile-crisp',
    targetTilePx = 0,
  ): void {
    const desiredTilePx =
      qualityTier === 'mobile-crisp' ? 64 : targetTilePx > 96 ? 128 : 96;
    const moodKey = getMoodBucketKey(mood);
    const groundHash = this.computeGroundHash(state);

    if (
      !this.dirty &&
      this.tilePx === desiredTilePx &&
      this.lastQualityTier === qualityTier &&
      this.lastMoodKey === moodKey &&
      this.lastGroundHash === groundHash
    ) {
      return;
    }

    this.tilePx = desiredTilePx;
    this.lastQualityTier = qualityTier;
    this.lastMoodKey = moodKey;
    this.lastGroundHash = groundHash;
    this.dirty = false;

    const targetW = COLS * this.tilePx;
    const targetH = ROWS * this.tilePx;
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    const ctx = this.ctx;
    if (!ctx) return;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, targetW, targetH);

    const s = this.tilePx;

    // 1. Base ground tiles across the 19x15 valley
    for (let row = 0; row < ROWS; row++) {
      const rowTiles = state.tiles[row];
      if (!rowTiles) continue;
      for (let col = 0; col < COLS; col++) {
        const tile = rowTiles[col];
        if (!tile) continue;
        this.bakeStaticTile(ctx, state, tile, col * s, row * s, s, mood);
      }
    }

    // 2. Soft storybook perimeter pine shadows cast inward onto adjacent clearing tiles
    this.bakeForestEdgeShadows(ctx, state, s, mood);

    ctx.restore();
  }

  drawTo(
    mainCtx: CanvasRenderingContext2D,
    originX: number,
    originY: number,
    zoom: number,
    cssWidth: number,
    cssHeight: number,
  ): void {
    if (this.canvas.width <= 1 || this.canvas.height <= 1 || zoom <= 0) return;

    const worldLeft = Math.max(0, Math.min(COLS, (0 - originX) / zoom));
    const worldTop = Math.max(0, Math.min(ROWS, (0 - originY) / zoom));
    const worldRight = Math.max(0, Math.min(COLS, (cssWidth - originX) / zoom));
    const worldBottom = Math.max(0, Math.min(ROWS, (cssHeight - originY) / zoom));

    if (worldRight <= worldLeft || worldBottom <= worldTop) return;

    const sx = worldLeft * this.tilePx;
    const sy = worldTop * this.tilePx;
    const sw = (worldRight - worldLeft) * this.tilePx;
    const sh = (worldBottom - worldTop) * this.tilePx;

    const dx = originX + worldLeft * zoom;
    const dy = originY + worldTop * zoom;
    const dw = (worldRight - worldLeft) * zoom;
    const dh = (worldBottom - worldTop) * zoom;

    mainCtx.save();
    mainCtx.imageSmoothingEnabled = true;
    mainCtx.imageSmoothingQuality = 'medium';
    mainCtx.drawImage(this.canvas, sx, sy, sw, sh, dx, dy, dw, dh);
    mainCtx.restore();
  }

  dispose(): void {
    this.canvas.width = 1;
    this.canvas.height = 1;
    this.dirty = true;
  }

  private computeGroundHash(state: GameState): number {
    // Fast FNV-1a integer hash across ground-affecting fields of the 19x15 grid
    let h = 2166136261 ^ (state.gridVersion ?? 0);
    for (let row = 0; row < ROWS; row++) {
      const rowTiles = state.tiles[row];
      if (!rowTiles) continue;
      for (let col = 0; col < COLS; col++) {
        const t = rowTiles[col];
        if (!t) continue;
        const kindBits =
          t.kind === 'forest'
            ? 1
            : t.kind === 'gate'
              ? 2
              : t.kind === 'cabin'
                ? 3
                : t.kind === 'porch_path'
                  ? 4
                  : 5;
        const biomeBits =
          t.biome === 'fertile_glade'
            ? 1
            : t.biome === 'meadow'
              ? 2
              : t.biome === 'deep_woods'
                ? 3
                : t.biome === 'forest_edge'
                  ? 4
                  : 0;
        const flags =
          kindBits |
          (biomeBits << 3) |
          (t.tilled ? 1 << 6 : 0) |
          (t.crop?.watered ? 1 << 7 : 0) |
          (t.structure ? 1 << 8 : 0) |
          (t.landmark?.restored ? 1 << 9 : 0) |
          ((t.decorVariant & 3) << 10);
        h ^= flags;
        h = Math.imul(h, 16777619);
      }
    }
    return h >>> 0;
  }

  private isCardinalTrailTile(col: number, row: number): boolean {
    const midCol = Math.floor(CABIN_BOUNDS.centerX);
    const midRow = Math.floor(CABIN_BOUNDS.centerY);
    if (col === midCol && (row >= 1 && row < CABIN_BOUNDS.minRow)) return true;
    if (col === midCol && (row > CABIN_BOUNDS.maxRow + 1 && row <= ROWS - 2)) return true;
    if (row === midRow && (col >= 1 && col < CABIN_BOUNDS.minCol)) return true;
    if (row === midRow && (col >= CABIN_BOUNDS.maxCol && col <= COLS - 2)) return true;
    return false;
  }

  private bakeStaticTile(
    ctx: CanvasRenderingContext2D,
    _state: GameState,
    tile: Tile,
    x: number,
    y: number,
    s: number,
    mood: TimeMood,
  ): void {
    const { col, row, kind, decorVariant, biome } = tile;
    const h1 = hash2d(col * 3 + 1, row * 5 + 2);
    const h2 = hash2d(col * 7 + 4, row * 2 + 9);

    if (kind === 'forest') {
      ctx.fillStyle = mood.forestFloorColor;
      ctx.fillRect(x - 0.5, y - 0.5, s + 1, s + 1);

      ctx.fillStyle = rgba(PALETTE.autumnOrange, 0.22);
      ctx.beginPath();
      ctx.ellipse(
        x + s * (0.25 + h1 * 0.5),
        y + s * (0.35 + h2 * 0.45),
        s * 0.08,
        s * 0.04,
        h1 * 3,
        0,
        Math.PI * 2,
      );
      ctx.fill();
      return;
    }

    const biomeColors = getBiomeGroundColors(biome, mood);
    const isAlt = (col + row + decorVariant) % 2 === 0;
    ctx.fillStyle = isAlt ? biomeColors.base : biomeColors.alt;
    ctx.fillRect(x - 0.5, y - 0.5, s + 1, s + 1);

    if (kind === 'clearing') {
      // Soft organic biome moss/loam patches
      ctx.fillStyle =
        decorVariant % 2 === 0
          ? rgba(biomeColors.accent, biomeColors.patchAlpha)
          : rgba(PALETTE.pineDark, biomeColors.patchAlpha * 0.85);
      ctx.beginPath();
      ctx.ellipse(
        x + s * (0.28 + h1 * 0.44),
        y + s * (0.3 + h2 * 0.42),
        s * (0.26 + h2 * 0.14),
        s * (0.18 + h1 * 0.1),
        h1 * Math.PI,
        0,
        Math.PI * 2,
      );
      ctx.fill();

      // Sunlit Fertile Glade golden-loam clover bed accents
      if (biome === 'fertile_glade') {
        const loamAlpha = 0.26 * (1 - mood.nightFactor * 0.5);
        ctx.fillStyle = rgba(PALETTE.fertileLoamGold, loamAlpha);
        ctx.beginPath();
        ctx.ellipse(
          x + s * (0.5 + (h1 - 0.5) * 0.2),
          y + s * (0.5 + (h2 - 0.5) * 0.2),
          s * 0.36,
          s * 0.28,
          h2 * Math.PI,
          0,
          Math.PI * 2,
        );
        ctx.fill();

        if (!tile.tilled && !tile.structure) {
          // Tiny golden clover blooms
          const fx = x + s * (0.24 + h1 * 0.52);
          const fy = y + s * (0.24 + h2 * 0.52);
          ctx.fillStyle = rgba(PALETTE.fertileSparkle, 0.58 * (1 - mood.nightFactor * 0.45));
          ctx.beginPath();
          ctx.arc(fx, fy, s * 0.036, 0, Math.PI * 2);
          ctx.arc(fx + s * 0.075, fy + s * 0.04, s * 0.028, 0, Math.PI * 2);
          ctx.arc(fx - s * 0.055, fy + s * 0.06, s * 0.025, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Subtle worn dirt & stepping pebbles along the 4 cardinal woodland trails
      if (!tile.tilled && this.isCardinalTrailTile(col, row)) {
        const isVertical = col === Math.floor(CABIN_BOUNDS.centerX);
        ctx.fillStyle = rgba(PALETTE.pathDirt, 0.28 * (1 - mood.nightFactor * 0.2));
        if (isVertical) {
          roundedRectPath(ctx, x + s * 0.22, y - 0.5, s * 0.56, s + 1, s * 0.14);
        } else {
          roundedRectPath(ctx, x - 0.5, y + s * 0.22, s + 1, s * 0.56, s * 0.14);
        }
        ctx.fill();

        ctx.fillStyle = rgba(PALETTE.stoneBase, 0.36 * (1 - mood.nightFactor * 0.3));
        ctx.beginPath();
        ctx.ellipse(
          x + s * (0.34 + h1 * 0.32),
          y + s * (0.34 + h2 * 0.32),
          s * 0.085,
          s * 0.058,
          h1 * 2,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }

      // Grass tufts & tiny autumn leaves when untiled
      if (!tile.tilled && !tile.structure && !tile.landmark) {
        const tuftX = x + s * (0.2 + h1 * 0.6);
        const tuftY = y + s * (0.32 + h2 * 0.52);
        const tuftColor = biome === 'fertile_glade' ? PALETTE.fertileLoamGold : PALETTE.cloverLight;
        ctx.strokeStyle = rgba(tuftColor, 0.44 * (1 - mood.nightFactor * 0.35));
        ctx.lineWidth = Math.max(1, s * 0.032);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(tuftX, tuftY);
        ctx.lineTo(tuftX - s * 0.06, tuftY - s * 0.09);
        ctx.moveTo(tuftX, tuftY);
        ctx.lineTo(tuftX + s * 0.01, tuftY - s * 0.11);
        ctx.moveTo(tuftX, tuftY);
        ctx.lineTo(tuftX + s * 0.07, tuftY - s * 0.08);
        ctx.stroke();

        if (decorVariant === 3) {
          ctx.fillStyle = rgba(PALETTE.autumnGold, 0.48 * (1 - mood.nightFactor * 0.35));
          ctx.beginPath();
          ctx.ellipse(x + s * 0.72, y + s * 0.28, s * 0.065, s * 0.036, 0.6, 0, Math.PI * 2);
          ctx.fill();
        } else if (decorVariant === 1) {
          ctx.fillStyle = rgba(PALETTE.autumnOrange, 0.38 * (1 - mood.nightFactor * 0.35));
          ctx.beginPath();
          ctx.ellipse(x + s * 0.25, y + s * 0.76, s * 0.06, s * 0.032, -0.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Porch path: worn earthy lane with warm mossy stepping stones
    if (kind === 'porch_path') {
      const pad = s * 0.11;
      roundedRectPath(ctx, x + pad, y - 0.5, s - pad * 2, s + 1, s * 0.16);
      ctx.fillStyle = rgba(PALETTE.pathDirt, 0.78);
      ctx.fill();

      const stones = [
        { cx: 0.46, cy: 0.26, rx: 0.24, ry: 0.15, rot: -0.08 },
        { cx: 0.56, cy: 0.62, rx: 0.22, ry: 0.14, rot: 0.1 },
        { cx: 0.34, cy: 0.78, rx: 0.13, ry: 0.1, rot: -0.15 },
      ];
      for (const st of stones) {
        const sx = x + s * st.cx;
        const sy = y + s * st.cy;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(st.rot + (row % 2 === 0 ? 0.08 : -0.08));
        ctx.fillStyle = rgba(PALETTE.stoneDark, 0.85);
        ctx.beginPath();
        ctx.ellipse(0, s * 0.025, s * st.rx, s * st.ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = PALETTE.stoneBase;
        ctx.beginPath();
        ctx.ellipse(0, 0, s * st.rx, s * st.ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = rgba(PALETTE.stoneLight, 0.52);
        ctx.beginPath();
        ctx.ellipse(
          -s * st.rx * 0.2,
          -s * st.ry * 0.22,
          s * st.rx * 0.55,
          s * st.ry * 0.42,
          0,
          0,
          Math.PI * 2,
        );
        ctx.fill();
        ctx.restore();
      }
      return;
    }

    // Gate dirt trail floor
    if (kind === 'gate') {
      ctx.fillStyle = mood.forestFloorColor;
      ctx.fillRect(x - 0.5, y - 0.5, s + 1, s + 1);

      const isHorizontalGate = col === 0 || col === COLS - 1;
      ctx.fillStyle = rgba(PALETTE.pathDirt, 0.86);
      if (isHorizontalGate) {
        roundedRectPath(ctx, x - 1, y + s * 0.18, s + 2, s * 0.64, s * 0.12);
      } else {
        roundedRectPath(ctx, x + s * 0.18, y - 1, s * 0.64, s + 2, s * 0.12);
      }
      ctx.fill();

      ctx.fillStyle = rgba(PALETTE.stoneBase, 0.45);
      ctx.beginPath();
      ctx.ellipse(x + s * 0.42, y + s * 0.44, s * 0.1, s * 0.07, 0.3, 0, Math.PI * 2);
      ctx.ellipse(x + s * 0.6, y + s * 0.62, s * 0.08, s * 0.06, -0.4, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    // Cabin gravel foundation apron
    if (kind === 'cabin') {
      ctx.fillStyle = rgba(PALETTE.pathDirtEdge, 0.55);
      ctx.fillRect(x - 0.5, y - 0.5, s + 1, s + 1);
      return;
    }

    // Tilled soil plot (warm golden-edged rim on fertile_glade!)
    if (tile.tilled) {
      const watered = tile.crop?.watered ?? false;
      const isFertile = biome === 'fertile_glade';
      const pad = s * 0.08;
      const pw = s - pad * 2;
      const ph = s - pad * 2;

      if (isFertile) {
        roundedRectPath(ctx, x + pad - s * 0.035, y + pad - s * 0.035, pw + s * 0.07, ph + s * 0.07, s * 0.18);
        ctx.fillStyle = rgba(PALETTE.fertileSparkle, 0.22 * (1 - mood.nightFactor * 0.4));
        ctx.fill();
      }

      roundedRectPath(ctx, x + pad - 1, y + pad - 1, pw + 2, ph + 2, s * 0.16);
      ctx.fillStyle = PALETTE.soilBorder;
      ctx.fill();

      roundedRectPath(ctx, x + pad, y + pad, pw, ph, s * 0.14);
      ctx.fillStyle = watered ? PALETTE.soilWetBase : PALETTE.soilBase;
      ctx.fill();

      ctx.strokeStyle = watered
        ? rgba(PALETTE.soilWetSheen, 0.46)
        : isFertile
          ? rgba(PALETTE.fertileLoamGold, 0.58)
          : rgba(PALETTE.soilHighlight, 0.45);
      ctx.lineWidth = Math.max(1, s * 0.032);
      ctx.stroke();

      const furrowColor = watered ? PALETTE.soilWetFurrow : PALETTE.soilFurrow;
      const ridgeColor = watered ? rgba(PALETTE.soilWetSheen, 0.28) : rgba(PALETTE.soilHighlight, 0.36);
      for (let i = 0; i < 4; i++) {
        const fy = y + pad + ph * (0.2 + i * 0.2);
        ctx.strokeStyle = furrowColor;
        ctx.lineWidth = Math.max(1.2, s * 0.055);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x + pad + pw * 0.12, fy);
        ctx.quadraticCurveTo(x + s * 0.5, fy + s * 0.025, x + pad + pw * 0.88, fy);
        ctx.stroke();

        ctx.strokeStyle = ridgeColor;
        ctx.lineWidth = Math.max(0.8, s * 0.024);
        ctx.beginPath();
        ctx.moveTo(x + pad + pw * 0.16, fy - s * 0.032);
        ctx.quadraticCurveTo(x + s * 0.5, fy - s * 0.01, x + pad + pw * 0.84, fy - s * 0.032);
        ctx.stroke();
      }
    }
  }

  private bakeForestEdgeShadows(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    s: number,
    mood: TimeMood,
  ): void {
    const shadowAlpha = 0.26 * (1 - mood.nightFactor * 0.35);
    const band = s * 0.34;

    for (let row = 0; row < ROWS; row++) {
      for (let col = 0; col < COLS; col++) {
        const tile = state.tiles[row]?.[col];
        if (!tile || tile.kind === 'forest' || tile.kind === 'gate') continue;

        const x = col * s;
        const y = row * s;

        // Cast soft edge shadow from neighboring forest tiles
        if (row > 0 && state.tiles[row - 1]?.[col]?.kind === 'forest') {
          const g = ctx.createLinearGradient(x, y, x, y + band);
          g.addColorStop(0, rgba(PALETTE.pineShadow, shadowAlpha));
          g.addColorStop(1, rgba(PALETTE.pineShadow, 0));
          ctx.fillStyle = g;
          ctx.fillRect(x, y, s, band);
        }
        if (row < ROWS - 1 && state.tiles[row + 1]?.[col]?.kind === 'forest') {
          const g = ctx.createLinearGradient(x, y + s, x, y + s - band);
          g.addColorStop(0, rgba(PALETTE.pineShadow, shadowAlpha * 0.85));
          g.addColorStop(1, rgba(PALETTE.pineShadow, 0));
          ctx.fillStyle = g;
          ctx.fillRect(x, y + s - band, s, band);
        }
        if (col > 0 && state.tiles[row]?.[col - 1]?.kind === 'forest') {
          const g = ctx.createLinearGradient(x, y, x + band, y);
          g.addColorStop(0, rgba(PALETTE.pineShadow, shadowAlpha * 0.85));
          g.addColorStop(1, rgba(PALETTE.pineShadow, 0));
          ctx.fillStyle = g;
          ctx.fillRect(x, y, band, s);
        }
        if (col < COLS - 1 && state.tiles[row]?.[col + 1]?.kind === 'forest') {
          const g = ctx.createLinearGradient(x + s, y, x + s - band, y);
          g.addColorStop(0, rgba(PALETTE.pineShadow, shadowAlpha * 0.85));
          g.addColorStop(1, rgba(PALETTE.pineShadow, 0));
          ctx.fillStyle = g;
          ctx.fillRect(x + s - band, y, band, s);
        }
      }
    }
  }
}
