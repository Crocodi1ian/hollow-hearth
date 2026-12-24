import { CABIN_BOUNDS, COLS, FOREST_GATES, GameState, LandmarkType, ROWS } from '../game/types.ts';

export interface MinimapViewportRect {
  readonly minCol: number;
  readonly maxCol: number;
  readonly minRow: number;
  readonly maxRow: number;
}

const LANDMARK_COLORS: Record<LandmarkType, string> = {
  wishing_well: '#8ec5ff',
  waystone: '#76f7df',
  berry_thicket: '#d9a7ff',
  hollow_stump: '#ffd166',
};

export class MinimapController {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly onNavigate: (worldX: number, worldY: number, immediate: boolean) => void;

  private cssWidth = 0;
  private cssHeight = 0;
  private dpr = 0;
  private dragging = false;
  private lastCols = COLS;
  private lastRows = ROWS;

  private readonly onPointerDown: (ev: PointerEvent) => void;
  private readonly onPointerMove: (ev: PointerEvent) => void;
  private readonly onPointerUp: (ev: PointerEvent) => void;
  private readonly resizeObserver: ResizeObserver | null;

  constructor(
    canvas: HTMLCanvasElement,
    onNavigate: (worldX: number, worldY: number, immediate: boolean) => void,
  ) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onNavigate = onNavigate;

    this.onPointerDown = (ev: PointerEvent) => {
      ev.stopPropagation();
      ev.preventDefault();
      this.dragging = true;
      try {
        this.canvas.setPointerCapture(ev.pointerId);
      } catch {
        // Ignore capture errors on synthetic events
      }
      this.emitFromEvent(ev, false);
    };

    this.onPointerMove = (ev: PointerEvent) => {
      if (!this.dragging) return;
      ev.stopPropagation();
      ev.preventDefault();
      this.emitFromEvent(ev, true);
    };

    this.onPointerUp = (ev: PointerEvent) => {
      if (!this.dragging) return;
      ev.stopPropagation();
      this.dragging = false;
      try {
        if (this.canvas.hasPointerCapture(ev.pointerId)) {
          this.canvas.releasePointerCapture(ev.pointerId);
        }
      } catch {
        // Ignore capture release errors
      }
    };

    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    this.canvas.addEventListener('pointermove', this.onPointerMove);
    this.canvas.addEventListener('pointerup', this.onPointerUp);
    this.canvas.addEventListener('pointercancel', this.onPointerUp);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.syncSize();
      });
      this.resizeObserver.observe(this.canvas);
    } else {
      this.resizeObserver = null;
    }
    this.syncSize();
  }

  private emitFromEvent(ev: PointerEvent, immediate: boolean): void {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (ev.clientY - rect.top) / rect.height));
    const worldX = Math.max(0.5, Math.min(this.lastCols - 0.5, nx * this.lastCols));
    const worldY = Math.max(0.5, Math.min(this.lastRows - 0.5, ny * this.lastRows));
    this.onNavigate(worldX, worldY, immediate);
  }

  private syncSize(): boolean {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.floor(rect.width);
    const h = Math.floor(rect.height);
    if (w <= 0 || h <= 0) return false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(1, Math.round(w * dpr));
    const targetH = Math.max(1, Math.round(h * dpr));
    if (
      w !== this.cssWidth ||
      h !== this.cssHeight ||
      dpr !== this.dpr ||
      this.canvas.width !== targetW ||
      this.canvas.height !== targetH
    ) {
      this.cssWidth = w;
      this.cssHeight = h;
      this.dpr = dpr;
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
    return true;
  }

  public render(
    state: GameState,
    viewport: MinimapViewportRect,
    activeGateIndices: readonly number[],
    nowMs: number,
  ): void {
    if (!this.ctx || !this.syncSize()) return;

    const rows = state.tiles.length;
    const cols = rows > 0 ? state.tiles[0].length : COLS;
    this.lastCols = cols;
    this.lastRows = rows;

    const ctx = this.ctx;
    const w = this.cssWidth;
    const h = this.cssHeight;
    const cellW = w / cols;
    const cellH = h / rows;
    const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.006);
    const activeGates = new Set(activeGateIndices);

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Base deep forest fill
    ctx.fillStyle = state.phase === 'night' ? '#0b111c' : '#12202a';
    ctx.fillRect(0, 0, w, h);

    // 1. Tile terrain, crops, obstacles, structures & landmarks
    for (let r = 0; r < rows; r++) {
      const rowTiles = state.tiles[r];
      const y = r * cellH;
      for (let c = 0; c < cols; c++) {
        const tile = rowTiles[c];
        const x = c * cellW;

        if (tile.kind === 'forest') {
          ctx.fillStyle = state.phase === 'night' ? '#0e1724' : '#152630';
        } else if (tile.kind === 'gate') {
          ctx.fillStyle = '#2d2244';
        } else if (tile.kind === 'porch_path') {
          ctx.fillStyle = state.phase === 'night' ? '#4a3a33' : '#6c5444';
        } else if (tile.kind === 'cabin') {
          ctx.fillStyle = '#5e3c24';
        } else {
          // Clearing tinted by micro-biome
          if (tile.biome === 'fertile_glade') {
            ctx.fillStyle = state.phase === 'night' ? '#243c35' : '#4a7046';
          } else if (tile.biome === 'homestead') {
            ctx.fillStyle = state.phase === 'night' ? '#1c2f36' : '#355c46';
          } else if (tile.biome === 'deep_woods') {
            ctx.fillStyle = state.phase === 'night' ? '#14222c' : '#213c35';
          } else {
            ctx.fillStyle = state.phase === 'night' ? '#182832' : '#2b4c3d';
          }
        }
        ctx.fillRect(x, y, cellW + 0.4, cellH + 0.4);

        if (tile.tilled) {
          ctx.fillStyle = '#633f2b';
          ctx.fillRect(x + cellW * 0.14, y + cellH * 0.14, cellW * 0.72, cellH * 0.72);
        }

        if (tile.crop) {
          const ripe = tile.crop.growth >= tile.crop.maxGrowth;
          ctx.fillStyle = ripe ? (pulse > 0.5 ? '#ffe794' : '#ffad42') : '#74cf84';
          ctx.beginPath();
          ctx.arc(x + cellW * 0.5, y + cellH * 0.5, Math.max(1.5, cellW * 0.28), 0, Math.PI * 2);
          ctx.fill();
        } else if (tile.obstacle) {
          ctx.fillStyle =
            tile.obstacle.type === 'wood'
              ? 'rgba(138, 92, 58, 0.72)'
              : tile.obstacle.type === 'stone'
                ? 'rgba(148, 144, 162, 0.75)'
                : 'rgba(126, 78, 146, 0.75)';
          ctx.fillRect(x + cellW * 0.24, y + cellH * 0.24, cellW * 0.52, cellH * 0.52);
        }

        if (tile.structure) {
          const st = tile.structure.type;
          ctx.fillStyle =
            st === 'fence'
              ? '#c59867'
              : st === 'lantern_spire'
                ? '#76f7df'
                : st === 'scarecrow'
                  ? '#a1e899'
                  : st === 'torch'
                    ? '#ffb84d'
                    : '#ffd166';
          ctx.fillRect(x + cellW * 0.14, y + cellH * 0.14, cellW * 0.72, cellH * 0.72);
        }

        if (tile.landmark) {
          const lm = tile.landmark;
          const cx = x + cellW * 0.5;
          const cy = y + cellH * 0.5;
          const rad = Math.max(2.8, cellW * 0.44);
          ctx.fillStyle = lm.restored ? LANDMARK_COLORS[lm.type] : '#b3a3d8';
          ctx.beginPath();
          ctx.moveTo(cx, cy - rad);
          ctx.lineTo(cx + rad, cy);
          ctx.lineTo(cx, cy + rad);
          ctx.lineTo(cx - rad, cy);
          ctx.closePath();
          ctx.fill();
          if (lm.restored && !lm.usedToday && (lm.type === 'wishing_well' || lm.type === 'berry_thicket')) {
            ctx.strokeStyle = `rgba(255, 244, 200, ${(0.5 + pulse * 0.5).toFixed(2)})`;
            ctx.lineWidth = 1.2;
            ctx.stroke();
          }
        }
      }
    }

    // 2. Active Wave Forest Gate Beacons
    for (const gate of FOREST_GATES) {
      const gx = (gate.col + 0.5) * cellW;
      const gy = (gate.row + 0.5) * cellH;
      const isActive = activeGates.has(gate.index);
      ctx.fillStyle = isActive
        ? `rgba(255, 118, 68, ${(0.65 + pulse * 0.35).toFixed(2)})`
        : 'rgba(148, 128, 196, 0.5)';
      ctx.beginPath();
      ctx.arc(gx, gy, isActive ? Math.max(3, cellW * 0.42) : Math.max(2, cellW * 0.26), 0, Math.PI * 2);
      ctx.fill();
    }

    // 3. Cabin Centerpiece
    const cabX = CABIN_BOUNDS.minCol * cellW;
    const cabY = CABIN_BOUNDS.minRow * cellH;
    const cabW = (CABIN_BOUNDS.maxCol - CABIN_BOUNDS.minCol) * cellW;
    const cabH = (CABIN_BOUNDS.maxRow - CABIN_BOUNDS.minRow) * cellH;
    ctx.fillStyle = '#f6b756';
    ctx.fillRect(cabX + 0.8, cabY + 0.8, cabW - 1.6, cabH - 1.6);
    ctx.strokeStyle = '#fff3cf';
    ctx.lineWidth = 1;
    ctx.strokeRect(cabX + 0.8, cabY + 0.8, cabW - 1.6, cabH - 1.6);

    // 4. Ember Drops
    if (state.drops.length > 0) {
      ctx.fillStyle = '#ffe58f';
      for (const d of state.drops) {
        ctx.fillRect(d.x * cellW - 1, d.y * cellH - 1, 2, 2);
      }
    }

    // 5. Bramble the Black Cat
    ctx.fillStyle = '#ff9ebb';
    ctx.beginPath();
    ctx.arc(state.cat.x * cellW, state.cat.y * cellH, 2.2, 0, Math.PI * 2);
    ctx.fill();

    // 6. Live Monsters
    for (const m of state.monsters) {
      if (m.hp <= 0) continue;
      const isBoss = m.type === 'stag_boss';
      ctx.fillStyle = isBoss ? '#e0aaff' : '#ff5a5f';
      ctx.beginPath();
      ctx.arc(
        m.x * cellW,
        m.y * cellH,
        isBoss ? 3.8 + pulse * 1.1 : 2.2 + pulse * 0.4,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }

    // 7. Camera Frustum Rectangle
    const vx1 = Math.max(0.5, Math.min(w - 1, viewport.minCol * cellW));
    const vy1 = Math.max(0.5, Math.min(h - 1, viewport.minRow * cellH));
    const vx2 = Math.max(vx1 + 4, Math.min(w - 0.5, viewport.maxCol * cellW));
    const vy2 = Math.max(vy1 + 4, Math.min(h - 0.5, viewport.maxRow * cellH));
    ctx.fillStyle = 'rgba(255, 226, 162, 0.08)';
    ctx.fillRect(vx1, vy1, vx2 - vx1, vy2 - vy1);
    ctx.strokeStyle = 'rgba(255, 240, 200, 0.92)';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(vx1, vy1, vx2 - vx1, vy2 - vy1);

    ctx.restore();
  }

  public dispose(): void {
    this.resizeObserver?.disconnect();
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerUp);
  }
}
