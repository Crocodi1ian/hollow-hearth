import type { ContentRegistries } from '../content/registry.ts';
import type { BuildingId } from '../core/types.ts';
import type { CameraViewport, RenderOverlayState } from '../platform/types.ts';
import type { BuildingEntity, WorldSnapshot } from '../sim/state.ts';
import {
  TerrainId,
  TILE_FLAG_PATH,
  TILE_FLAG_PATH_TIER2,
  type WorldGrid,
} from '../world/types.ts';
import { ChunkTerrainCache } from './chunkCache.ts';
import { clamp, lerpHex, PALETTE, rgba, type TimeMood } from './palette.ts';
import { drawBuildingSprite, roundRectPath } from './spriteAtlas.ts';

export interface BuildGhostEvaluation {
  readonly valid: boolean;
  readonly reason: 'ok' | 'out_of_bounds' | 'invalid_terrain' | 'occupied' | 'in_fog';
  readonly fogRadius: number;
  readonly combatRange: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Pure O(1) footprint validation for interactive Build Ghost previews.
 * Strictly reads SoA TypedArrays on WorldGrid — ZERO Dijkstra, FlowField, or A* calls!
 */
export function evaluateBuildGhostFootprint(
  snapshot: WorldSnapshot,
  content: ContentRegistries,
  defId: BuildingId,
  tx: number,
  ty: number,
): BuildGhostEvaluation {
  const def = content.buildings.get(defId);
  const [bw, bh] = def.size;
  const grid = snapshot.grid;
  const fogRadius = def.fogPushRadius;
  const combatRange = def.combat ? def.combat.range : 0;

  if (tx < 0 || ty < 0 || tx + bw > grid.width || ty + bh > grid.height) {
    return { valid: false, reason: 'out_of_bounds', fogRadius, combatRange, width: bw, height: bh };
  }

  for (let dy = 0; dy < bh; dy++) {
    for (let dx = 0; dx < bw; dx++) {
      const cx = tx + dx;
      const cy = ty + dy;
      const idx = cy * grid.width + cx;
      const terrain = grid.terrainId[idx];

      if (terrain < TerrainId.SHOALS_BEACH || terrain === TerrainId.CLIFF_ROCK) {
        return { valid: false, reason: 'invalid_terrain', fogRadius, combatRange, width: bw, height: bh };
      }

      if (def.isPathFlag) {
        if (
          grid.buildingAt[idx] !== 0 ||
          grid.obstacleAt[idx] !== 0 ||
          grid.shrineAt[idx] !== 0 ||
          grid.cropAt[idx] !== 0 ||
          (grid.tileFlags[idx] & (TILE_FLAG_PATH | TILE_FLAG_PATH_TIER2)) !== 0
        ) {
          return { valid: false, reason: 'occupied', fogRadius, combatRange, width: bw, height: bh };
        }
      } else {
        if (
          grid.buildingAt[idx] !== 0 ||
          grid.obstacleAt[idx] !== 0 ||
          grid.shrineAt[idx] !== 0 ||
          grid.cropAt[idx] !== 0
        ) {
          return { valid: false, reason: 'occupied', fogRadius, combatRange, width: bw, height: bh };
        }
      }

      // Fog reclamation check: Fog anchors can daisy-chain up to 3.5 tiles beyond reclaimed edge
      const inMiasma = grid.islandMiasma[idx] >= 0.35;
      if (inMiasma) {
        if (!def.isFogAnchor || !isWithinReclaimedChainO1(grid, cx, cy, 3.5)) {
          return { valid: false, reason: 'in_fog', fogRadius, combatRange, width: bw, height: bh };
        }
      }
    }
  }

  return { valid: true, reason: 'ok', fogRadius, combatRange, width: bw, height: bh };
}

function isWithinReclaimedChainO1(
  grid: WorldGrid,
  tx: number,
  ty: number,
  maxDist: number,
): boolean {
  const r = Math.ceil(maxDist);
  const maxSq = maxDist * maxDist;
  const minX = Math.max(0, tx - r);
  const maxX = Math.min(grid.width - 1, tx + r);
  const minY = Math.max(0, ty - r);
  const maxY = Math.min(grid.height - 1, ty + r);

  for (let y = minY; y <= maxY; y++) {
    const rowOff = y * grid.width;
    const dy = y - ty;
    for (let x = minX; x <= maxX; x++) {
      const dx = x - tx;
      if (dx * dx + dy * dy <= maxSq && grid.islandMiasma[rowOff + x] < 0.35) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Pass 1 & 2 Renderer:
 * - Blits frustum-visible 16x16 terrain chunks from ChunkTerrainCache
 * - Draws animated ocean wave glints & shoreline surf foam
 * - Draws daytime/dusk coastal Wave Forecast direction indicators
 * - Draws hover/selection cues and zero-Dijkstra Build Ghost with live Safe Haven & range rings
 */
export class WorldRenderer {
  private readonly ghostStub: BuildingEntity = {
    id: 0,
    defId: 'hearth_beacon',
    tx: 0,
    ty: 0,
    width: 1,
    height: 1,
    level: 1,
    hp: 100,
    maxHp: 100,
    ruined: false,
    constructionProgress: 1,
    overbright: false,
    cooldown: 0,
    lastAngle: 0,
    pulseTimer: 0,
    targeting: 'closest',
    assignedVillagerIds: [],
  };

  public renderTerrainAndOverlays(
    ctx: CanvasRenderingContext2D,
    chunkCache: ChunkTerrainCache,
    snapshot: WorldSnapshot,
    content: ContentRegistries,
    viewport: CameraViewport,
    originX: number,
    originY: number,
    mood: TimeMood,
    overlay: RenderOverlayState,
    timeSec: number,
  ): void {
    // Pass 1A: Seamless deep abyssal ocean backdrop matching the outer misted ocean moat
    ctx.fillStyle = snapshot.lighthouseLit
      ? mood.oceanDeep
      : lerpHex(mood.oceanDeep, mood.miasmaColor, 0.78);
    ctx.fillRect(0, 0, viewport.cssWidth, viewport.cssHeight);

    // Pass 1B: Blit frustum-visible 16x16 cached terrain chunks
    chunkCache.blitVisibleChunks(ctx, snapshot.grid, viewport, originX, originY, mood);

    // Pass 2A: Animated ocean ripples & coastal beach surf (frustum culled)
    if (!overlay.reducedMotion) {
      this.drawAnimatedOceanSurf(ctx, snapshot.grid, viewport, originX, originY, mood, timeSec);
    }

    // Pass 2B: Daytime/Dusk Coastal Wave Forecast sector arrows
    if (
      snapshot.waveForecast &&
      snapshot.waveForecast.sectors.length > 0 &&
      (overlay.showWaveForecast || snapshot.phase === 'dusk')
    ) {
      this.drawWaveForecastArrows(ctx, snapshot, viewport, originX, originY, timeSec);
    }

    // Pass 2C: Selected tile highlight
    if (overlay.selectedTile) {
      const { tx, ty } = overlay.selectedTile;
      const sx = originX + tx * viewport.zoom;
      const sy = originY + ty * viewport.zoom;
      ctx.strokeStyle = rgba(PALETTE.hearthGold, 0.85);
      ctx.lineWidth = Math.max(2, viewport.zoom * 0.055);
      roundRectPath(ctx, sx + 2, sy + 2, viewport.zoom - 4, viewport.zoom - 4, viewport.zoom * 0.14);
      ctx.stroke();
    }

    // Pass 2D: Hover highlight or Interactive Build Ghost
    if (overlay.hoveredTile) {
      if (overlay.mode === 'build' && overlay.selectedBuildId) {
        this.drawBuildGhost(
          ctx,
          snapshot,
          content,
          overlay.selectedBuildId,
          overlay.hoveredTile.tx,
          overlay.hoveredTile.ty,
          viewport.zoom,
          originX,
          originY,
          timeSec,
        );
      } else {
        const { tx, ty } = overlay.hoveredTile;
        const sx = originX + tx * viewport.zoom;
        const sy = originY + ty * viewport.zoom;
        ctx.strokeStyle = rgba(PALETTE.hearthCore, 0.52);
        ctx.lineWidth = Math.max(1.5, viewport.zoom * 0.04);
        roundRectPath(ctx, sx + 1.5, sy + 1.5, viewport.zoom - 3, viewport.zoom - 3, viewport.zoom * 0.12);
        ctx.stroke();
      }
    }
  }

  private drawAnimatedOceanSurf(
    ctx: CanvasRenderingContext2D,
    grid: WorldGrid,
    viewport: CameraViewport,
    originX: number,
    originY: number,
    mood: TimeMood,
    timeSec: number,
  ): void {
    const z = viewport.zoom;
    if (z < 12) return;

    const stride = z < 24 ? 2 : 1;
    ctx.save();
    ctx.lineCap = 'round';

    for (let ty = viewport.minRow; ty <= viewport.maxRow; ty += stride) {
      const rowOff = ty * grid.width;
      for (let tx = viewport.minCol; tx <= viewport.maxCol; tx += stride) {
        const idx = rowOff + tx;
        const terrain = grid.terrainId[idx];
        if (terrain > TerrainId.SHALLOW_WATER) continue;

        const sx = originX + tx * z;
        const sy = originY + ty * z;
        const phase = timeSec * 1.65 + tx * 0.45 + ty * 0.3;

        if (terrain === TerrainId.SHALLOW_WATER) {
          // Animated coastal surf line gently surging toward the beach
          const wave = Math.sin(phase);
          const alpha = 0.16 + (wave * 0.5 + 0.5) * 0.2;
          ctx.strokeStyle = rgba(mood.foamColor, alpha);
          ctx.lineWidth = Math.max(1.2, z * 0.055);
          ctx.beginPath();
          ctx.moveTo(sx + z * 0.16, sy + z * (0.5 + wave * 0.09));
          ctx.quadraticCurveTo(
            sx + z * 0.5,
            sy + z * (0.42 + wave * 0.09),
            sx + z * 0.84,
            sy + z * (0.52 + wave * 0.09),
          );
          ctx.stroke();
        } else if (((tx * 7 + ty * 13) & 7) === 0) {
          // Sparse deep ocean moonlit wave glint
          const glint = Math.sin(phase * 0.8);
          if (glint > 0.25) {
            ctx.strokeStyle = rgba(mood.foamColor, (glint - 0.25) * 0.24);
            ctx.lineWidth = Math.max(1, z * 0.04);
            ctx.beginPath();
            ctx.moveTo(sx + z * 0.2, sy + z * 0.5);
            ctx.lineTo(sx + z * 0.72, sy + z * 0.5);
            ctx.stroke();
          }
        }
      }
    }
    ctx.restore();
  }

  private drawWaveForecastArrows(
    ctx: CanvasRenderingContext2D,
    snapshot: WorldSnapshot,
    viewport: CameraViewport,
    originX: number,
    originY: number,
    timeSec: number,
  ): void {
    const forecast = snapshot.waveForecast;
    if (!forecast) return;
    const z = viewport.zoom;
    const pulse = 0.65 + Math.sin(timeSec * 4.5) * 0.28;
    const color =
      forecast.moonModifier === 'blood_moon'
        ? PALETTE.bloodMoonCrimson
        : forecast.moonModifier === 'harvest_moon'
          ? PALETTE.harvestMoonAmber
          : PALETTE.seaSaltIce;

    ctx.save();
    for (const sector of forecast.sectors) {
      const sx = originX + (sector.coastalX + 0.5) * z;
      const sy = originY + (sector.coastalY + 0.5) * z;
      if (sx < -z * 2 || sx > viewport.cssWidth + z * 2 || sy < -z * 2 || sy > viewport.cssHeight + z * 2) {
        continue;
      }

      const angle = Math.atan2(snapshot.cabinCenterY - sector.coastalY, snapshot.cabinCenterX - sector.coastalX);
      const bob = Math.sin(timeSec * 5 + sector.sectorIdx) * z * 0.14;

      ctx.save();
      ctx.translate(sx + Math.cos(angle) * bob, sy + Math.sin(angle) * bob);
      ctx.rotate(angle);

      ctx.fillStyle = rgba(color, pulse * 0.85);
      ctx.beginPath();
      ctx.moveTo(z * 0.45, 0);
      ctx.lineTo(-z * 0.22, -z * 0.3);
      ctx.lineTo(-z * 0.08, 0);
      ctx.lineTo(-z * 0.22, z * 0.3);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  private drawBuildGhost(
    ctx: CanvasRenderingContext2D,
    snapshot: WorldSnapshot,
    content: ContentRegistries,
    defId: BuildingId,
    tx: number,
    ty: number,
    tilePx: number,
    originX: number,
    originY: number,
    timeSec: number,
  ): void {
    const evalResult = evaluateBuildGhostFootprint(snapshot, content, defId, tx, ty);
    const sx = originX + tx * tilePx;
    const sy = originY + ty * tilePx;
    const w = evalResult.width * tilePx;
    const h = evalResult.height * tilePx;
    const cx = sx + w * 0.5;
    const cy = sy + h * 0.5;
    const tint = evalResult.valid ? PALETTE.validGold : PALETTE.invalidCoral;

    ctx.save();

    // Live Safe Haven Fog-Push Preview Ring
    if (evalResult.fogRadius > 0) {
      const rPx = evalResult.fogRadius * tilePx;
      ctx.fillStyle = rgba(evalResult.valid ? PALETTE.hearthGold : PALETTE.invalidCoral, 0.08);
      ctx.strokeStyle = rgba(evalResult.valid ? PALETTE.hearthGold : PALETTE.invalidCoral, 0.58);
      ctx.lineWidth = Math.max(1.5, tilePx * 0.045);
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.arc(cx, cy, rPx, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Live Tower Combat Range Preview Ring
    if (evalResult.combatRange > 0) {
      const rPx = evalResult.combatRange * tilePx;
      ctx.fillStyle = rgba(PALETTE.spectralMint, 0.07);
      ctx.strokeStyle = rgba(PALETTE.spectralMint, 0.62);
      ctx.lineWidth = Math.max(1.5, tilePx * 0.045);
      ctx.beginPath();
      ctx.arc(cx, cy, rPx, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Footprint tile pad
    ctx.fillStyle = rgba(tint, 0.24);
    ctx.strokeStyle = rgba(tint, 0.9);
    ctx.lineWidth = Math.max(2, tilePx * 0.055);
    roundRectPath(ctx, sx + 2, sy + 2, w - 4, h - 4, clamp(tilePx * 0.12, 3, 12));
    ctx.fill();
    ctx.stroke();

    // Semi-transparent building silhouette preview (reuses pre-allocated stub!)
    const stub = this.ghostStub as {
      defId: BuildingId;
      tx: number;
      ty: number;
      width: number;
      height: number;
    };
    stub.defId = defId;
    stub.tx = tx;
    stub.ty = ty;
    stub.width = evalResult.width;
    stub.height = evalResult.height;

    ctx.globalAlpha = evalResult.valid ? 0.72 : 0.42;
    drawBuildingSprite(ctx, this.ghostStub, sx, sy, tilePx, 0, 0.8, timeSec);
    ctx.restore();
  }
}
