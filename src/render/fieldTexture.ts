import * as THREE from 'three';
import type { WorldLayer } from '../core/types.ts';
import type { LightEmitterSnapshot, WorldSnapshot } from '../sim/types.ts';
import type { CavernGrid, ChemistryGrid, WorldGrid } from '../world/types.ts';
import { clamp, clamp01, parseHexRgb } from './heightSampler.ts';

const TEX_SIZE = 128;
const TEX_PIXELS = TEX_SIZE * TEX_SIZE;
const LIGHTMAP_UPDATE_INTERVAL_SEC = 1 / 8; // 8 Hz CPU hearth breathing; 60 Hz shader micro-flicker

// Ambient crystal/bioluminescent base tint per CavernBiomeIndex (0..5)
const CAVERN_BIOME_GLOW_RGB: readonly [number, number, number][] = [
  [0.0, 0.0, 0.0], // 0: solid_rock
  [0.72, 0.36, 1.0], // 1: crystal_grotto (Witchstone violet)
  [0.33, 0.90, 0.82], // 2: mycelium_hollow (Bioluminescent turquoise)
  [0.42, 0.88, 0.84], // 3: thermal_spring (Steaming mineral cyan)
  [0.52, 0.45, 0.82], // 4: bat_roost (Dim twilight lavender)
  [0.46, 0.97, 0.87], // 5: deepheart_sanctum (Radiant prismatic teal)
];

/**
 * Manages the three `128×128` RGBA8 GPU `DataTexture`s shared across all world & entity shaders:
 * 1. `fieldTex`: `R = wetness`, `G = islandMiasma`, `B = seaFog`, `A = wardStrength`.
 *    Re-uploaded ONLY when `miasmaVersion`, `seaFogVersion`, or quantized wetness changes.
 * 2. `lightmapTex`: O(1) GPU lightmap splatting `200+` dynamic warm amber lanterns/hearths/shrines
 *    (`layer 0`) OR Witchstone crystals/cavern lanterns (`layer 1`) with subtle flicker!
 * 3. `chemTex`: `R = ash`, `G = ice/frost`, `B = fire/heat`, `A = fertility/aroma`.
 *    Re-uploaded strictly when `chemistry.chemistryVersion` (or grid dimensions) changes!
 */
export class WorldFieldTexture {
  public readonly fieldTex: THREE.DataTexture;
  public readonly lightmapTex: THREE.DataTexture;
  public readonly chemTex: THREE.DataTexture;

  private readonly fieldData: Uint8Array;
  private readonly lightmapData: Uint8Array;
  private readonly chemData: Uint8Array;
  private readonly lightAccumR: Float32Array;
  private readonly lightAccumG: Float32Array;
  private readonly lightAccumB: Float32Array;
  private readonly lightAccumA: Float32Array;

  private cachedMiasmaVersion = -1;
  private cachedSeaFogVersion = -1;
  private cachedWetnessBucket = -1;
  private cachedWorldWidth = 0;
  private cachedWorldHeight = 0;

  private cachedChemistryVersion = -1;
  private cachedChemWidth = 0;
  private cachedChemHeight = 0;

  private cachedLightLayer: WorldLayer = 0;
  private cachedCavernVersion = -1;
  private cachedLightCount = -1;
  private lightUpdateAccumSec = LIGHTMAP_UPDATE_INTERVAL_SEC;

  // Small bounded color parse cache (<= 64 distinct light hex colors)
  private readonly colorCache = new Map<string, readonly [number, number, number]>();

  constructor() {
    this.fieldData = new Uint8Array(TEX_PIXELS * 4);
    this.lightmapData = new Uint8Array(TEX_PIXELS * 4);
    this.chemData = new Uint8Array(TEX_PIXELS * 4);
    this.lightAccumR = new Float32Array(TEX_PIXELS);
    this.lightAccumG = new Float32Array(TEX_PIXELS);
    this.lightAccumB = new Float32Array(TEX_PIXELS);
    this.lightAccumA = new Float32Array(TEX_PIXELS);

    this.fieldTex = this.createRgbaTexture(this.fieldData);
    this.lightmapTex = this.createRgbaTexture(this.lightmapData);
    this.chemTex = this.createRgbaTexture(this.chemData);
  }

  private createRgbaTexture(data: Uint8Array): THREE.DataTexture {
    const tex = new THREE.DataTexture(
      data,
      TEX_SIZE,
      TEX_SIZE,
      THREE.RGBAFormat,
      THREE.UnsignedByteType,
    );
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.generateMipmaps = false;
    tex.flipY = false;
    tex.needsUpdate = true;
    return tex;
  }

  public invalidate(): void {
    this.cachedMiasmaVersion = -1;
    this.cachedSeaFogVersion = -1;
    this.cachedWetnessBucket = -1;
    this.cachedChemistryVersion = -1;
    this.cachedCavernVersion = -1;
    this.cachedLightCount = -1;
    this.lightUpdateAccumSec = LIGHTMAP_UPDATE_INTERVAL_SEC;
  }

  /**
   * Synchronizes `fieldTex` (dirty-gated) and `lightmapTex` (20 Hz or immediate on layer/light change).
   */
  public sync(
    snapshot: WorldSnapshot,
    activeLayer: WorldLayer,
    timeSec: number,
    dtSeconds: number,
    reducedMotion: boolean,
  ): void {
    const grid = snapshot.grid;
    const sizeChanged =
      grid.width !== this.cachedWorldWidth || grid.height !== this.cachedWorldHeight;

    // Sample a deterministic wetness bucket (center + rain intensity) to avoid uploading every frame
    const centerIdx = ((grid.height >> 1) * grid.width + (grid.width >> 1)) | 0;
    const wetnessSample = grid.wetness[centerIdx] ?? 0;
    const wetnessBucket =
      Math.round(wetnessSample * 24) + Math.round(snapshot.weather.rainIntensity * 16) * 32;

    if (
      sizeChanged ||
      snapshot.miasmaVersion !== this.cachedMiasmaVersion ||
      snapshot.seaFogVersion !== this.cachedSeaFogVersion ||
      wetnessBucket !== this.cachedWetnessBucket
    ) {
      this.rebuildFieldTexture(grid);
      this.cachedWorldWidth = grid.width;
      this.cachedWorldHeight = grid.height;
      this.cachedMiasmaVersion = snapshot.miasmaVersion;
      this.cachedSeaFogVersion = snapshot.seaFogVersion;
      this.cachedWetnessBucket = wetnessBucket;
    }

    // Chemistry GPU DataTexture: strictly version-gated on `chemistry.chemistryVersion`!
    const chem = snapshot.chemistry;
    const chemVersion = chem ? chem.chemistryVersion : snapshot.chemistryVersion;
    if (
      chem &&
      (sizeChanged ||
        chem.width !== this.cachedChemWidth ||
        chem.height !== this.cachedChemHeight ||
        chemVersion !== this.cachedChemistryVersion)
    ) {
      this.rebuildChemistryTexture(chem);
      this.cachedChemWidth = chem.width;
      this.cachedChemHeight = chem.height;
      this.cachedChemistryVersion = chemVersion;
    }

    this.lightUpdateAccumSec += dtSeconds;
    const lightsNeedImmediate =
      sizeChanged ||
      activeLayer !== this.cachedLightLayer ||
      snapshot.lights.length !== this.cachedLightCount ||
      (activeLayer === 1 && snapshot.cavernVersion !== this.cachedCavernVersion);

    if (lightsNeedImmediate || this.lightUpdateAccumSec >= LIGHTMAP_UPDATE_INTERVAL_SEC) {
      this.lightUpdateAccumSec = 0;
      this.cachedLightLayer = activeLayer;
      this.cachedLightCount = snapshot.lights.length;
      this.cachedCavernVersion = snapshot.cavernVersion;
      this.rebuildLightmapTexture(
        grid,
        snapshot.cavern,
        snapshot.lights,
        activeLayer,
        snapshot.warmthTier,
        timeSec,
        reducedMotion,
      );
    }
  }

  private rebuildFieldTexture(grid: WorldGrid): void {
    const w = grid.width;
    const h = grid.height;
    const maxX = w - 1;
    const maxY = h - 1;
    const wetness = grid.wetness;
    const miasma = grid.islandMiasma;
    const seaFog = grid.seaFogCurr;
    const ward = grid.wardStrength;
    const out = this.fieldData;

    const scaleX = w / TEX_SIZE;
    const scaleY = h / TEX_SIZE;

    for (let py = 0; py < TEX_SIZE; py++) {
      let fy = (py + 0.5) * scaleY - 0.5;
      if (fy < 0) fy = 0;
      else if (fy > maxY) fy = maxY;
      const y0 = Math.floor(fy);
      const y1 = y0 < maxY ? y0 + 1 : maxY;
      const vy = fy - y0;
      const invVy = 1 - vy;
      const row0 = y0 * w;
      const row1 = y1 * w;
      const dstRow = py * TEX_SIZE;

      for (let px = 0; px < TEX_SIZE; px++) {
        let fx = (px + 0.5) * scaleX - 0.5;
        if (fx < 0) fx = 0;
        else if (fx > maxX) fx = maxX;
        const x0 = Math.floor(fx);
        const x1 = x0 < maxX ? x0 + 1 : maxX;
        const vx = fx - x0;
        const invVx = 1 - vx;

        const w00 = invVx * invVy;
        const w10 = vx * invVy;
        const w01 = invVx * vy;
        const w11 = vx * vy;

        const i00 = row0 + x0;
        const i10 = row0 + x1;
        const i01 = row1 + x0;
        const i11 = row1 + x1;

        const rVal = wetness[i00] * w00 + wetness[i10] * w10 + wetness[i01] * w01 + wetness[i11] * w11;
        const gVal = miasma[i00] * w00 + miasma[i10] * w10 + miasma[i01] * w01 + miasma[i11] * w11;
        const bVal = seaFog[i00] * w00 + seaFog[i10] * w10 + seaFog[i01] * w01 + seaFog[i11] * w11;
        const aVal = ward[i00] * w00 + ward[i10] * w10 + ward[i01] * w01 + ward[i11] * w11;

        const off = (dstRow + px) * 4;
        out[off] = (clamp01(rVal) * 255 + 0.5) | 0;
        out[off + 1] = (clamp01(gVal) * 255 + 0.5) | 0;
        out[off + 2] = (clamp01(bVal) * 255 + 0.5) | 0;
        out[off + 3] = (clamp01(aVal) * 255 + 0.5) | 0;
      }
    }

    this.fieldTex.needsUpdate = true;
  }

  /**
   * Packs `ChemistryGrid` bilinearly into `128×128` RGBA8 `chemTex`:
   * - `R`: `ash` `[0..1]` (Ash-Enriched Soil visualization)
   * - `G`: `max(ice / 255, frost * 0.52)` (solid frozen ice bridges `>= 0.62`, frost rim `0.2..0.52`)
   * - `B`: `max(fire / 255, heat * 0.72)` (active brushfires & warm bonfire/hearth ground glow)
   * - `A`: `max(clamp01((fertility - 0.75) / 0.75), aroma)` (enriched fertility & downwind aroma)
   */
  private rebuildChemistryTexture(chem: ChemistryGrid): void {
    const w = chem.width;
    const h = chem.height;
    const maxX = w - 1;
    const maxY = h - 1;
    const ash = chem.ash;
    const ice = chem.ice;
    const frost = chem.frost;
    const fire = chem.fire;
    const heat = chem.heat;
    const fertility = chem.fertility;
    const aroma = chem.aroma;
    const out = this.chemData;

    const scaleX = w / TEX_SIZE;
    const scaleY = h / TEX_SIZE;
    const inv255 = 1 / 255;

    for (let py = 0; py < TEX_SIZE; py++) {
      let fy = (py + 0.5) * scaleY - 0.5;
      if (fy < 0) fy = 0;
      else if (fy > maxY) fy = maxY;
      const y0 = Math.floor(fy);
      const y1 = y0 < maxY ? y0 + 1 : maxY;
      const vy = fy - y0;
      const invVy = 1 - vy;
      const row0 = y0 * w;
      const row1 = y1 * w;
      const dstRow = py * TEX_SIZE;

      for (let px = 0; px < TEX_SIZE; px++) {
        let fx = (px + 0.5) * scaleX - 0.5;
        if (fx < 0) fx = 0;
        else if (fx > maxX) fx = maxX;
        const x0 = Math.floor(fx);
        const x1 = x0 < maxX ? x0 + 1 : maxX;
        const vx = fx - x0;
        const invVx = 1 - vx;

        const w00 = invVx * invVy;
        const w10 = vx * invVy;
        const w01 = invVx * vy;
        const w11 = vx * vy;

        const i00 = row0 + x0;
        const i10 = row0 + x1;
        const i01 = row1 + x0;
        const i11 = row1 + x1;

        const rVal = ash[i00] * w00 + ash[i10] * w10 + ash[i01] * w01 + ash[i11] * w11;

        const g00 = Math.max(ice[i00] * inv255, frost[i00] * 0.52);
        const g10 = Math.max(ice[i10] * inv255, frost[i10] * 0.52);
        const g01 = Math.max(ice[i01] * inv255, frost[i01] * 0.52);
        const g11 = Math.max(ice[i11] * inv255, frost[i11] * 0.52);
        const gVal = g00 * w00 + g10 * w10 + g01 * w01 + g11 * w11;

        const b00 = Math.max(fire[i00] * inv255, heat[i00] * 0.72);
        const b10 = Math.max(fire[i10] * inv255, heat[i10] * 0.72);
        const b01 = Math.max(fire[i01] * inv255, heat[i01] * 0.72);
        const b11 = Math.max(fire[i11] * inv255, heat[i11] * 0.72);
        const bVal = b00 * w00 + b10 * w10 + b01 * w01 + b11 * w11;

        const a00 = Math.max(clamp01((fertility[i00] - 0.75) / 0.75), aroma[i00]);
        const a10 = Math.max(clamp01((fertility[i10] - 0.75) / 0.75), aroma[i10]);
        const a01 = Math.max(clamp01((fertility[i01] - 0.75) / 0.75), aroma[i01]);
        const a11 = Math.max(clamp01((fertility[i11] - 0.75) / 0.75), aroma[i11]);
        const aVal = a00 * w00 + a10 * w10 + a01 * w01 + a11 * w11;

        const off = (dstRow + px) * 4;
        out[off] = (clamp01(rVal) * 255 + 0.5) | 0;
        out[off + 1] = (clamp01(gVal) * 255 + 0.5) | 0;
        out[off + 2] = (clamp01(bVal) * 255 + 0.5) | 0;
        out[off + 3] = (clamp01(aVal) * 255 + 0.5) | 0;
      }
    }

    this.chemTex.needsUpdate = true;
  }

  private getColorLinear(hex: string): readonly [number, number, number] {
    const cached = this.colorCache.get(hex);
    if (cached) return cached;
    const rgb = parseHexRgb(hex);
    // Approximate sRGB -> linear for additive light blending
    const r = Math.pow(rgb.r / 255, 2.2);
    const g = Math.pow(rgb.g / 255, 2.2);
    const b = Math.pow(rgb.b / 255, 2.2);
    const entry: readonly [number, number, number] = [r, g, b];
    if (this.colorCache.size < 64) {
      this.colorCache.set(hex, entry);
    }
    return entry;
  }

  private rebuildLightmapTexture(
    grid: WorldGrid,
    cavern: CavernGrid,
    lights: readonly LightEmitterSnapshot[],
    activeLayer: WorldLayer,
    warmthTier: 'toasty' | 'cozy' | 'chilly',
    timeSec: number,
    reducedMotion: boolean,
  ): void {
    const accR = this.lightAccumR;
    const accG = this.lightAccumG;
    const accB = this.lightAccumB;
    const accA = this.lightAccumA;
    accR.fill(0);
    accG.fill(0);
    accB.fill(0);
    accA.fill(0);

    const w = grid.width;
    const h = grid.height;

    // On Cavern Layer (1), seed ambient glow directly from cavern.lightField & cavern biome tint
    if (activeLayer === 1) {
      const scaleX = w / TEX_SIZE;
      const scaleY = h / TEX_SIZE;
      for (let py = 0; py < TEX_SIZE; py++) {
        const ty = clamp(Math.floor((py + 0.5) * scaleY), 0, h - 1);
        const rowOff = ty * w;
        const dstRow = py * TEX_SIZE;
        for (let px = 0; px < TEX_SIZE; px++) {
          const tx = clamp(Math.floor((px + 0.5) * scaleX), 0, w - 1);
          const idx = rowOff + tx;
          if (cavern.solid[idx] !== 0) continue;
          const lf = cavern.lightField[idx];
          if (lf <= 0.01) continue;
          const bIdx = clamp(cavern.biomeIndex[idx], 0, CAVERN_BIOME_GLOW_RGB.length - 1);
          const tint = CAVERN_BIOME_GLOW_RGB[bIdx];
          const k = lf * 0.52;
          const dst = dstRow + px;
          accR[dst] = tint[0] * k;
          accG[dst] = tint[1] * k;
          accB[dst] = tint[2] * k;
          accA[dst] = lf * 0.45;
        }
      }
    }

    const warmthMult = warmthTier === 'toasty' ? 1.12 : warmthTier === 'cozy' ? 1.0 : 0.88;
    const txScaleX = TEX_SIZE / w;
    const txScaleY = TEX_SIZE / h;

    for (let i = 0; i < lights.length; i++) {
      const l = lights[i];
      if (l.layer !== activeLayer) continue;

      // Slightly tighter optical glow radius on surface so hearth pools frame cozy havens cleanly at night
      const radiusScale = activeLayer === 0 ? 0.78 : 0.95;
      const radTiles = Math.max(1.5, l.radius * radiusScale);
      const cx = l.x * txScaleX;
      const cy = l.y * txScaleY;
      const rx = radTiles * txScaleX;
      const ry = radTiles * txScaleY;

      const minX = Math.max(0, Math.floor(cx - rx));
      const maxX = Math.min(TEX_SIZE - 1, Math.ceil(cx + rx));
      const minY = Math.max(0, Math.floor(cy - ry));
      const maxY = Math.min(TEX_SIZE - 1, Math.ceil(cy + ry));

      const col = this.getColorLinear(l.color);
      const flickerWave =
        reducedMotion || l.flicker <= 0
          ? 1.0
          : 1.0 +
            Math.sin(timeSec * (5.2 + (i % 7) * 0.55) + i * 1.91) * l.flicker * 0.14 +
            Math.cos(timeSec * 9.3 + i * 3.17) * l.flicker * 0.06;

      let baseIntensity = 0.85;
      switch (l.kind) {
        case 'cabin':
          baseIntensity = 1.45 * warmthMult;
          break;
        case 'lighthouse':
          baseIntensity = 1.6;
          break;
        case 'beacon':
        case 'spire':
          baseIntensity = 1.15 * warmthMult;
          break;
        case 'shrine':
        case 'portal':
          baseIntensity = 1.05;
          break;
        case 'cavern_lantern':
          baseIntensity = 1.3;
          break;
        case 'crystal':
          baseIntensity = 0.95;
          break;
        case 'bonfire':
          baseIntensity = 1.38 * warmthMult;
          break;
        case 'lantern_arch':
          baseIntensity = 1.12;
          break;
        case 'fire':
          baseIntensity = 1.32;
          break;
        case 'crop':
          baseIntensity = 0.55;
          break;
        default:
          baseIntensity = 0.92;
          break;
      }

      const intensity = baseIntensity * flickerWave;
      const isWarmHearthKind =
        l.kind === 'cabin' ||
        l.kind === 'beacon' ||
        l.kind === 'lamp' ||
        l.kind === 'cottage' ||
        l.kind === 'bonfire' ||
        l.kind === 'lantern_arch' ||
        l.kind === 'fire';
      const warmBiasR = activeLayer === 0 && isWarmHearthKind ? 1.16 : 1.0;
      const warmBiasG = activeLayer === 0 && isWarmHearthKind ? 0.88 : 1.0;
      const warmBiasB = activeLayer === 0 && isWarmHearthKind ? 0.56 : 1.0;
      const cR = col[0] * warmBiasR * intensity;
      const cG = col[1] * warmBiasG * intensity;
      const cB = col[2] * warmBiasB * intensity;
      const invRx = 1 / Math.max(0.5, rx);
      const invRy = 1 / Math.max(0.5, ry);

      for (let py = minY; py <= maxY; py++) {
        const dy = (py + 0.5 - cy) * invRy;
        const dy2 = dy * dy;
        if (dy2 >= 1) continue;
        const dstRow = py * TEX_SIZE;
        let dx = (minX + 0.5 - cx) * invRx;
        for (let px = minX; px <= maxX; px++) {
          const d2 = dx * dx + dy2;
          dx += invRx;
          if (d2 >= 1) continue;
          // Rich cubic hearth falloff: luminous warm core dropping cleanly into moonlit twilight
          const oneMinus = 1 - d2;
          const falloff = activeLayer === 0 ? oneMinus * oneMinus * oneMinus : oneMinus * oneMinus;
          const dst = dstRow + px;
          accR[dst] += cR * falloff;
          accG[dst] += cG * falloff;
          accB[dst] += cB * falloff;
          accA[dst] += intensity * falloff;
        }
      }
    }

    // Tone-compress gently into RGBA8 (unpacking * 2.0 in shader gives rich HDR bounce without clipping)
    const out = this.lightmapData;
    for (let p = 0; p < TEX_PIXELS; p++) {
      const off = p * 4;
      const r = accR[p] / (1 + accR[p] * 0.35);
      const g = accG[p] / (1 + accG[p] * 0.35);
      const b = accB[p] / (1 + accB[p] * 0.35);
      const a = accA[p] / (1 + accA[p] * 0.45);
      out[off] = (clamp01(r * 0.65) * 255 + 0.5) | 0;
      out[off + 1] = (clamp01(g * 0.65) * 255 + 0.5) | 0;
      out[off + 2] = (clamp01(b * 0.65) * 255 + 0.5) | 0;
      out[off + 3] = (clamp01(a * 0.65) * 255 + 0.5) | 0;
    }

    this.lightmapTex.needsUpdate = true;
  }

  public dispose(): void {
    this.fieldTex.dispose();
    this.lightmapTex.dispose();
    this.chemTex.dispose();
  }
}
