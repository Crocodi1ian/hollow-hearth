import { SeededRng } from '../core/prng.ts';

const SQRT3 = Math.sqrt(3);
const F2 = 0.5 * (SQRT3 - 1);
const G2 = (3 - SQRT3) / 6;
const G2_2 = 2 * G2;
const G2_3 = 3 * G2;
const R_SQ = 2 / 3;
// Normalization factor for (2/3 - r^2)^4 * (g . d) across 4 active OpenSimplex2S vertices
const NORM_2D = 18.28;

// 32 evenly distributed unit-length gradient vectors (half-step offset avoids exact axis alignment)
const GRAD_COUNT = 32;
const GRAD_MASK = GRAD_COUNT - 1;
const GRAD2 = new Float64Array(GRAD_COUNT * 2);
for (let i = 0; i < GRAD_COUNT; i++) {
  const angle = ((i + 0.5) / GRAD_COUNT) * Math.PI * 2;
  GRAD2[i * 2] = Math.cos(angle);
  GRAD2[i * 2 + 1] = Math.sin(angle);
}

/**
 * Pure TypeScript 2D OpenSimplex2S (SuperSimplex) noise with FBM, domain warping,
 * and Ridged Multifractal mountain synthesis.
 * C3-continuous across simplex boundaries with zero runtime heap allocations during sampling.
 */
export class OpenSimplex2S {
  private readonly perm: Uint8Array;
  private readonly permGrad: Uint8Array;

  constructor(seedOrRng: string | SeededRng) {
    const rng = typeof seedOrRng === 'string' ? new SeededRng(seedOrRng) : seedOrRng;
    const base = new Uint8Array(256);
    for (let i = 0; i < 256; i++) {
      base[i] = i;
    }
    for (let i = 255; i > 0; i--) {
      const j = rng.int(0, i);
      const tmp = base[i];
      base[i] = base[j];
      base[j] = tmp;
    }
    this.perm = new Uint8Array(512);
    this.permGrad = new Uint8Array(512);
    for (let i = 0; i < 512; i++) {
      const v = base[i & 255];
      this.perm[i] = v;
      this.permGrad[i] = (v & GRAD_MASK) << 1;
    }
  }

  private contribute(ix: number, iy: number, dx: number, dy: number): number {
    const attn = R_SQ - dx * dx - dy * dy;
    if (attn <= 0) return 0;
    const gi = this.permGrad[this.perm[ix & 255] + (iy & 255)];
    const attn2 = attn * attn;
    return attn2 * attn2 * (GRAD2[gi] * dx + GRAD2[gi + 1] * dy);
  }

  /** Smooth isotropic 2D OpenSimplex2S noise in [-1, 1] */
  noise2D(x: number, y: number): number {
    const s = (x + y) * F2;
    const xs = x + s;
    const ys = y + s;
    const xsb = Math.floor(xs);
    const ysb = Math.floor(ys);
    const xsi = xs - xsb;
    const ysi = ys - ysb;

    const t = (xsi + ysi) * G2;
    const dx0 = xsi - t;
    const dy0 = ysi - t;

    // Shared 4 vertices of the skewed unit rhombus
    let value =
      this.contribute(xsb, ysb, dx0, dy0) +
      this.contribute(xsb + 1, ysb, dx0 - 1 + G2, dy0 + G2) +
      this.contribute(xsb, ysb + 1, dx0 + G2, dy0 - 1 + G2) +
      this.contribute(xsb + 1, ysb + 1, dx0 - 1 + G2_2, dy0 - 1 + G2_2);

    // Remaining 2 edge-opposite vertices of the active equilateral simplex
    if (xsi >= ysi) {
      value +=
        this.contribute(xsb, ysb - 1, dx0 - G2, dy0 + 1 - G2) +
        this.contribute(xsb + 2, ysb + 1, dx0 - 2 + G2_3, dy0 - 1 + G2_3);
    } else {
      value +=
        this.contribute(xsb - 1, ysb, dx0 + 1 - G2, dy0 - G2) +
        this.contribute(xsb + 1, ysb + 2, dx0 - 1 + G2_3, dy0 - 2 + G2_3);
    }

    const scaled = value * NORM_2D;
    if (scaled > 1) return 1;
    if (scaled < -1) return -1;
    return scaled;
  }

  /** Multi-octave Fractal Brownian Motion normalized to [-1, 1] */
  fbm2D(x: number, y: number, octaves = 4, lacunarity = 2.0, persistence = 0.5): number {
    let sum = 0;
    let amp = 1;
    let freq = 1;
    let maxAmp = 0;

    for (let o = 0; o < octaves; o++) {
      // Slight per-octave offset prevents correlation around the origin
      sum += this.noise2D(x * freq + o * 31.7, y * freq - o * 17.3) * amp;
      maxAmp += amp;
      amp *= persistence;
      freq *= lacunarity;
    }

    return maxAmp > 0 ? sum / maxAmp : 0;
  }

  /** Normalized FBM mapped to [0, 1] */
  fbm01(x: number, y: number, octaves = 4, lacunarity = 2.0, persistence = 0.5): number {
    return 0.5 + 0.5 * this.fbm2D(x, y, octaves, lacunarity, persistence);
  }

  /** Compute a 2D domain-warped coordinate displacement and sample FBM in [-1, 1] */
  warpedFbm2D(
    x: number,
    y: number,
    baseFreq: number,
    warpFreq: number,
    warpAmp: number,
    octaves = 4,
    lacunarity = 2.0,
    persistence = 0.5,
  ): number {
    const wx = this.fbm2D(x * warpFreq + 5.2, y * warpFreq + 1.3, 2, 2.0, 0.5) * warpAmp;
    const wy = this.fbm2D(x * warpFreq - 9.1, y * warpFreq + 7.4, 2, 2.0, 0.5) * warpAmp;
    return this.fbm2D((x + wx) * baseFreq, (y + wy) * baseFreq, octaves, lacunarity, persistence);
  }

  /**
   * Musgrave Ridged Multifractal in [0, 1] for crisp stratified Obsidian Mountain spines
   * and dramatic jagged highland crests.
   */
  ridged2D(
    x: number,
    y: number,
    octaves = 4,
    lacunarity = 2.05,
    persistence = 0.5,
    gain = 2.0,
  ): number {
    let sum = 0;
    let amp = 1;
    let freq = 1;
    let weight = 1;
    let maxAmp = 0;

    for (let o = 0; o < octaves; o++) {
      let signal = 1 - Math.abs(this.noise2D(x * freq + o * 37.1, y * freq - o * 23.9));
      signal = signal * signal * weight;
      weight = signal * gain;
      if (weight > 1) weight = 1;
      else if (weight < 0) weight = 0;

      sum += signal * amp;
      maxAmp += amp;
      freq *= lacunarity;
      amp *= persistence;
    }

    const v = maxAmp > 0 ? sum / maxAmp : 0;
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  /** Domain-warped Ridged Multifractal in [0, 1] for sinuous mountain ridges. */
  warpedRidged2D(
    x: number,
    y: number,
    baseFreq: number,
    warpFreq: number,
    warpAmp: number,
    octaves = 4,
    lacunarity = 2.05,
    persistence = 0.5,
  ): number {
    const wx = this.fbm2D(x * warpFreq - 4.7, y * warpFreq + 8.3, 2, 2.0, 0.5) * warpAmp;
    const wy = this.fbm2D(x * warpFreq + 11.4, y * warpFreq - 3.6, 2, 2.0, 0.5) * warpAmp;
    return this.ridged2D((x + wx) * baseFreq, (y + wy) * baseFreq, octaves, lacunarity, persistence);
  }
}

export function createNoise2D(seedOrRng: string | SeededRng): OpenSimplex2S {
  return new OpenSimplex2S(seedOrRng);
}
