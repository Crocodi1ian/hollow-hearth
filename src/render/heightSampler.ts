import type { WorldLayer } from '../core/types.ts';
import type { CavernGrid, WorldGrid } from '../world/types.ts';
import type { TerrainHeightSampler } from './types.ts';

export interface RGB {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

export function parseHexRgb(hex: string): RGB {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  if (clean.length === 3) {
    return {
      r: parseInt(clean[0] + clean[0], 16) || 0,
      g: parseInt(clean[1] + clean[1], 16) || 0,
      b: parseInt(clean[2] + clean[2], 16) || 0,
    };
  }
  if (clean.length >= 6) {
    return {
      r: parseInt(clean.slice(0, 2), 16) || 0,
      g: parseInt(clean.slice(2, 4), 16) || 0,
      b: parseInt(clean.slice(4, 6), 16) || 0,
    };
  }
  return { r: 255, g: 255, b: 255 };
}

export function packRgba32(r: number, g: number, b: number, a: number): number {
  return (
    ((clamp(Math.round(a), 0, 255) & 0xff) << 24) |
    ((clamp(Math.round(b), 0, 255) & 0xff) << 16) |
    ((clamp(Math.round(g), 0, 255) & 0xff) << 8) |
    (clamp(Math.round(r), 0, 255) & 0xff)
  ) >>> 0;
}

function sampleBilinearFloat32(
  arr: Float32Array,
  width: number,
  height: number,
  wx: number,
  wz: number,
): number {
  let fx = wx - 0.5;
  let fz = wz - 0.5;
  const maxX = width - 1;
  const maxZ = height - 1;
  if (fx < 0) fx = 0;
  else if (fx > maxX) fx = maxX;
  if (fz < 0) fz = 0;
  else if (fz > maxZ) fz = maxZ;

  const x0 = Math.floor(fx);
  const z0 = Math.floor(fz);
  const x1 = x0 < maxX ? x0 + 1 : maxX;
  const z1 = z0 < maxZ ? z0 + 1 : maxZ;
  const u = fx - x0;
  const v = fz - z0;

  const row0 = z0 * width;
  const row1 = z1 * width;
  const h0 = arr[row0 + x0] * (1 - u) + arr[row0 + x1] * u;
  const h1 = arr[row1 + x0] * (1 - u) + arr[row1 + x1] * u;
  return h0 * (1 - v) + h1 * v;
}

/**
 * Zero-allocation bilinear height, slope, and water-depth sampler shared across
 * `DioramaCamera3D`, `TerrainChunkManager`, `CavernMeshBuilder`, `WaterSystem3D`,
 * and `EntityAndVfxLayer` (via `SceneContext3D.heightSampler`).
 *
 * Matches `WorldState.sampleElevation(wx, wy, layer)` mathematically verbatim:
 * tile `(tx, ty)` has center at `(wx = tx + 0.5, wz = ty + 0.5)`.
 */
export class TerrainHeightSamplerImpl implements TerrainHeightSampler {
  private grid: WorldGrid | null = null;
  private cavern: CavernGrid | null = null;
  private tideHeight = 0;

  public bind(grid: WorldGrid | null, cavern: CavernGrid | null): void {
    this.grid = grid;
    this.cavern = cavern;
  }

  public setTideHeight(tideHeight: number): void {
    this.tideHeight = tideHeight;
  }

  public getTideHeight(): number {
    return this.tideHeight;
  }

  public isBound(): boolean {
    return this.grid !== null;
  }

  public getGrid(): WorldGrid | null {
    return this.grid;
  }

  public getCavern(): CavernGrid | null {
    return this.cavern;
  }

  public sampleSurfaceHeight(wx: number, wz: number): number {
    const g = this.grid;
    if (!g) return 0;
    return sampleBilinearFloat32(g.elevation, g.width, g.height, wx, wz);
  }

  public sampleCavernFloor(wx: number, wz: number): number {
    const c = this.cavern;
    if (!c) return -6.0;
    return sampleBilinearFloat32(c.floorY, c.width, c.height, wx, wz);
  }

  public sampleCavernCeiling(wx: number, wz: number): number {
    const c = this.cavern;
    if (!c) return 3.8;
    return sampleBilinearFloat32(c.ceilingY, c.width, c.height, wx, wz);
  }

  public sampleHeight(wx: number, wz: number, layer: WorldLayer): number {
    return layer === 1 ? this.sampleCavernFloor(wx, wz) : this.sampleSurfaceHeight(wx, wz);
  }

  public sampleSlope(wx: number, wz: number): number {
    const g = this.grid;
    if (!g) return 0;
    return sampleBilinearFloat32(g.slope, g.width, g.height, wx, wz);
  }

  public sampleWaterDepth(wx: number, wz: number): number {
    const g = this.grid;
    if (!g) return 0;
    return sampleBilinearFloat32(g.waterDepth, g.width, g.height, wx, wz);
  }

  /**
   * Computes smooth analytical surface normal using central differences on the
   * continuous bilinear elevation field so adjacent chunks share identical edge normals.
   */
  public sampleSurfaceNormalInto(wx: number, wz: number, out: [number, number, number]): void {
    const eps = 0.45;
    const hL = this.sampleSurfaceHeight(wx - eps, wz);
    const hR = this.sampleSurfaceHeight(wx + eps, wz);
    const hU = this.sampleSurfaceHeight(wx, wz - eps);
    const hD = this.sampleSurfaceHeight(wx, wz + eps);
    const dx = (hR - hL) / (2 * eps);
    const dz = (hD - hU) / (2 * eps);
    const nx = -dx;
    const ny = 1.0;
    const nz = -dz;
    const invLen = 1 / Math.hypot(nx, ny, nz);
    out[0] = nx * invLen;
    out[1] = ny * invLen;
    out[2] = nz * invLen;
  }
}
