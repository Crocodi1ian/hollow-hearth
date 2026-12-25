import * as THREE from 'three';
import { CAVERN_BIOME_DEFS } from '../../content/caverns.ts';
import { TILE_FLAG_PATH, type CavernGrid } from '../../world/types.ts';
import { clamp, clamp01, lerp, smoothstep, type TerrainHeightSamplerImpl } from '../heightSampler.ts';
import { createCavernMaterial, type CavernMaterialBundle } from '../shaders/cavernShader.ts';
import { createThermalPoolMaterial } from '../shaders/waterShader.ts';
import type { LightingUniforms } from '../types.ts';

const CAVERN_TEX_SIZE = 128;

// Precomputed linear RGB floor tint per CavernBiomeId index (0..5)
const CAVERN_BIOME_LINEAR_RGB: readonly [number, number, number][] = CAVERN_BIOME_DEFS.map(
  (def, idx) => {
    const c = new THREE.Color(def.floorColor);
    if (idx > 0) {
      c.offsetHSL(0, 0.1, 0.08);
    }
    return [c.r, c.g, c.b] as const;
  },
);

function blurGrid2D(src: Float32Array, w: number, h: number, passes: number): Float32Array {
  let curr = new Float32Array(src);
  let next = new Float32Array(w * h);

  for (let p = 0; p < passes; p++) {
    // Horizontal 3-tap [0.25, 0.5, 0.25]
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const l = curr[row + (x > 0 ? x - 1 : 0)];
        const c = curr[row + x];
        const r = curr[row + (x + 1 < w ? x + 1 : w - 1)];
        next[row + x] = l * 0.25 + c * 0.5 + r * 0.25;
      }
    }
    // Vertical 3-tap [0.25, 0.5, 0.25]
    for (let y = 0; y < h; y++) {
      const rU = (y > 0 ? y - 1 : 0) * w;
      const rC = y * w;
      const rD = (y + 1 < h ? y + 1 : h - 1) * w;
      for (let x = 0; x < w; x++) {
        curr[rC + x] = next[rU + x] * 0.25 + next[rC + x] * 0.5 + next[rD + x] * 0.25;
      }
    }
  }
  return curr;
}

function sampleBilinear(
  arr: Float32Array,
  w: number,
  h: number,
  wx: number,
  wz: number,
): number {
  let fx = wx - 0.5;
  let fz = wz - 0.5;
  const maxX = w - 1;
  const maxZ = h - 1;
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

  const r0 = z0 * w;
  const r1 = z1 * w;
  const a = arr[r0 + x0] * (1 - u) + arr[r0 + x1] * u;
  const b = arr[r1 + x0] * (1 - u) + arr[r1 + x1] * u;
  return a * (1 - v) + b * v;
}

/**
 * Organic Sculpted Cutaway 3D Subterranean Cavern Diorama Builder (`layer = 1`, `2` draw calls total!).
 *
 * Replaces boxy 90° Minecraft walls with a continuous 0.5m-resolution Gaussian-smoothed
 * organic rock cutaway heightfield:
 * 1. Single continuous sculpted cavern floor + rounded basalt cliff walls + chamfered
 *    dark slate-indigo cutaway plateau top (ZERO vertical seams, ZERO black squares!)
 * 2. Smooth sunken turquoise Thermal Spring water basins intersecting the curved stone bowls organically!
 */
export class CavernMeshBuilder {
  public readonly group = new THREE.Group();

  private readonly heightSampler: TerrainHeightSamplerImpl;
  private readonly colorData: Uint8Array;
  private readonly metaData: Uint8Array;
  private readonly cavernColorTex: THREE.DataTexture;
  private readonly cavernMetaTex: THREE.DataTexture;
  private readonly cavernMatBundle: CavernMaterialBundle;
  private readonly thermalMat: THREE.ShaderMaterial;

  private cavernMesh: THREE.Mesh | null = null;
  private thermalMesh: THREE.Mesh | null = null;

  private cachedWidth = 0;
  private cachedHeight = 0;
  private cachedCavernVersion = -1;
  private geometryBuilt = false;
  private vramBytes = 0;

  constructor(uniforms: LightingUniforms, heightSampler: TerrainHeightSamplerImpl) {
    this.group.name = 'CavernArchitectureGroup';
    this.heightSampler = heightSampler;

    const bytes = CAVERN_TEX_SIZE * CAVERN_TEX_SIZE * 4;
    this.colorData = new Uint8Array(bytes);
    this.metaData = new Uint8Array(bytes);

    this.cavernColorTex = this.createLinearTex(this.colorData);
    this.cavernMetaTex = this.createLinearTex(this.metaData);

    this.cavernMatBundle = createCavernMaterial(
      uniforms,
      this.cavernColorTex,
      this.cavernMetaTex,
    );
    this.thermalMat = createThermalPoolMaterial(uniforms, this.cavernMetaTex);
  }

  private createLinearTex(data: Uint8Array): THREE.DataTexture {
    const tex = new THREE.DataTexture(
      data,
      CAVERN_TEX_SIZE,
      CAVERN_TEX_SIZE,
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
    this.geometryBuilt = false;
    this.cachedCavernVersion = -1;
  }

  /**
   * Feeds the live camera look-at target into the cutaway vertex shader (BUG-6 fix)
   * so camera-side foreground rim walls lower smoothly at any orbital yaw!
   */
  public updateCameraFocus(targetPos: THREE.Vector3): void {
    this.cavernMatBundle.uCamTarget.value.copy(targetPos);
  }

  public sync(cavern: CavernGrid): void {
    const sizeChanged =
      cavern.width !== this.cachedWidth || cavern.height !== this.cachedHeight;

    if (sizeChanged || !this.geometryBuilt) {
      this.cachedWidth = cavern.width;
      this.cachedHeight = cavern.height;
      const { smoothSolid, smoothWater } = this.uploadSmoothTextures(cavern);
      this.rebuildMeshes(cavern, smoothSolid, smoothWater);
      this.cachedCavernVersion = cavern.cavernVersion;
      this.geometryBuilt = true;
      return;
    }

    if (cavern.cavernVersion !== this.cachedCavernVersion) {
      this.uploadSmoothTextures(cavern);
      this.cachedCavernVersion = cavern.cavernVersion;
    }
  }

  private uploadSmoothTextures(cavern: CavernGrid): {
    smoothSolid: Float32Array;
    smoothWater: Float32Array;
  } {
    const w = cavern.width;
    const h = cavern.height;
    const total = w * h;

    // 1. Build smoothly diffused solid, water, lightField, path & biome RGB fields
    const rawSolid = new Float32Array(total);
    const rawWater = new Float32Array(total);
    const rawLight = new Float32Array(total);
    const rawPath = new Float32Array(total);
    const rawR = new Float32Array(total);
    const rawG = new Float32Array(total);
    const rawB = new Float32Array(total);
    const rawWeight = new Float32Array(total);

    for (let i = 0; i < total; i++) {
      const isSolid = cavern.solid[i] !== 0;
      rawSolid[i] = isSolid ? 1.0 : 0.0;
      rawWater[i] = isSolid ? 0.0 : clamp01(cavern.waterDepth[i] / 1.2);
      rawLight[i] = isSolid ? 0.0 : clamp01(cavern.lightField[i] * 0.5);
      rawPath[i] = !isSolid && (cavern.tileFlags[i] & TILE_FLAG_PATH) !== 0 ? 1.0 : 0.0;

      if (!isSolid) {
        const bIdx = clamp(cavern.biomeIndex[i], 1, CAVERN_BIOME_LINEAR_RGB.length - 1);
        const rgb = CAVERN_BIOME_LINEAR_RGB[bIdx];
        rawR[i] = rgb[0];
        rawG[i] = rgb[1];
        rawB[i] = rgb[2];
        rawWeight[i] = 1.0;
      }
    }

    // Smooth solid (1 pass + walkable center clamp so narrow corridors stay 100% open & flat while corners curve organically!)
    const smoothSolid = blurGrid2D(rawSolid, w, h, 1);
    for (let i = 0; i < total; i++) {
      if (cavern.solid[i] === 0 && smoothSolid[i] > 0.28) {
        smoothSolid[i] = 0.28;
      }
    }
    const smoothWater = blurGrid2D(rawWater, w, h, 2);
    const smoothLight = blurGrid2D(rawLight, w, h, 2);
    const smoothPath = blurGrid2D(rawPath, w, h, 1);

    // 4-pass weighted biome RGB bleed so solid walls seamlessly inherit adjacent chamber hues!
    const blurR = blurGrid2D(rawR, w, h, 4);
    const blurG = blurGrid2D(rawG, w, h, 4);
    const blurB = blurGrid2D(rawB, w, h, 4);
    const blurW = blurGrid2D(rawWeight, w, h, 4);

    const scaleX = w / CAVERN_TEX_SIZE;
    const scaleZ = h / CAVERN_TEX_SIZE;
    const fallbackRgb = CAVERN_BIOME_LINEAR_RGB[1];

    for (let pz = 0; pz < CAVERN_TEX_SIZE; pz++) {
      const wz = (pz + 0.5) * scaleZ;
      const dstRow = pz * CAVERN_TEX_SIZE;
      for (let px = 0; px < CAVERN_TEX_SIZE; px++) {
        const wx = (px + 0.5) * scaleX;
        const off = (dstRow + px) * 4;

        const bw = sampleBilinear(blurW, w, h, wx, wz);
        let r = fallbackRgb[0];
        let g = fallbackRgb[1];
        let b = fallbackRgb[2];
        if (bw > 0.005) {
          const invW = 1 / bw;
          r = clamp01(sampleBilinear(blurR, w, h, wx, wz) * invW);
          g = clamp01(sampleBilinear(blurG, w, h, wx, wz) * invW);
          b = clamp01(sampleBilinear(blurB, w, h, wx, wz) * invW);
        }

        const lf = clamp01(sampleBilinear(smoothLight, w, h, wx, wz));
        const wd = clamp01(sampleBilinear(smoothWater, w, h, wx, wz));
        const pth = clamp01(sampleBilinear(smoothPath, w, h, wx, wz));
        const sol = clamp01(sampleBilinear(smoothSolid, w, h, wx, wz));

        this.colorData[off] = (r * 255 + 0.5) | 0;
        this.colorData[off + 1] = (g * 255 + 0.5) | 0;
        this.colorData[off + 2] = (b * 255 + 0.5) | 0;
        this.colorData[off + 3] = (lf * 255 + 0.5) | 0;

        this.metaData[off] = (wd * 255 + 0.5) | 0;
        this.metaData[off + 1] = (pth * 255 + 0.5) | 0;
        this.metaData[off + 2] = (lf * 255 + 0.5) | 0;
        this.metaData[off + 3] = (sol * 255 + 0.5) | 0;
      }
    }

    this.cavernColorTex.needsUpdate = true;
    this.cavernMetaTex.needsUpdate = true;

    return { smoothSolid, smoothWater };
  }

  private rebuildMeshes(
    cavern: CavernGrid,
    smoothSolid: Float32Array,
    smoothWater: Float32Array,
  ): void {
    this.disposeMeshes();
    let bytes = this.colorData.byteLength + this.metaData.byteLength;

    const geom = this.buildOrganicCavernGeometry(cavern, smoothSolid, smoothWater);
    if (geom) {
      this.cavernMesh = new THREE.Mesh(geom, this.cavernMatBundle.material);
      this.cavernMesh.name = 'CavernOrganicCutawayMesh';
      this.cavernMesh.receiveShadow = true;
      this.cavernMesh.castShadow = false;
      this.group.add(this.cavernMesh);
      bytes += this.estimateGeometryBytes(geom);
    }

    const thermalGeom = this.buildOrganicThermalPoolsGeometry(cavern, smoothWater);
    if (thermalGeom) {
      this.thermalMesh = new THREE.Mesh(thermalGeom, this.thermalMat);
      this.thermalMesh.name = 'CavernThermalSpringsMesh';
      this.thermalMesh.renderOrder = 3;
      this.group.add(this.thermalMesh);
      bytes += this.estimateGeometryBytes(thermalGeom);
    }

    this.vramBytes = bytes;
  }

  private buildOrganicCavernGeometry(
    cavern: CavernGrid,
    smoothSolid: Float32Array,
    smoothWater: Float32Array,
  ): THREE.BufferGeometry | null {
    const w = cavern.width;
    const h = cavern.height;

    // Find tight bounding box of carved cavern chambers + 4-tile dark slate border
    let minTx = w;
    let maxTx = -1;
    let minTy = h;
    let maxTy = -1;
    for (let ty = 0; ty < h; ty++) {
      const row = ty * w;
      for (let tx = 0; tx < w; tx++) {
        if (cavern.solid[row + tx] === 0) {
          if (tx < minTx) minTx = tx;
          if (tx > maxTx) maxTx = tx;
          if (ty < minTy) minTy = ty;
          if (ty > maxTy) maxTy = ty;
        }
      }
    }
    if (maxTx < minTx) return null;

    const pad = 5;
    const x0 = Math.max(0, minTx - pad);
    const x1 = Math.min(w, maxTx + 1 + pad);
    const z0 = Math.max(0, minTy - pad);
    const z1 = Math.min(h, maxTy + 1 + pad);

    // 0.5m resolution sculpted cutaway heightfield
    const step = 0.5;
    const cols = Math.round((x1 - x0) / step) + 1;
    const rows = Math.round((z1 - z0) / step) + 1;
    const vertCount = cols * rows;

    const heights = new Float32Array(vertCount);
    const wallRises = new Float32Array(vertCount);
    const bakedAos = new Float32Array(vertCount);
    const rimLips = new Float32Array(vertCount);

    const evalPoint = (wx: number, wz: number): [number, number, number, number] => {
      const rawS = sampleBilinear(smoothSolid, w, h, wx, wz);
      // Organic rock-ridge contour perturbation (breaks 90° grid alignment cleanly!)
      const rockWobble =
        Math.sin(wx * 1.15 + wz * 0.85) * 0.048 +
        Math.cos(wx * 2.05 - wz * 1.65) * 0.028;
      const s = clamp01(rawS + rockWobble * (1.0 - Math.abs(rawS * 2.0 - 1.0)));

      // Smooth S-curve wall rise starting cleanly outside walkable tile centers (s=0.34..0.78)
      const wallT = smoothstep((s - 0.34) / 0.44);
      const cliffRise = Math.pow(wallT, 0.88);

      const baseFloor = this.heightSampler.sampleCavernFloor(wx, wz);
      const waterD = sampleBilinear(smoothWater, w, h, wx, wz);
      // Carve smooth sunken stone bowl underneath Thermal Springs so water sits recessed!
      const basinCarve = Math.min(0.44, waterD * 0.62) * (1.0 - wallT);
      const floorY = baseFloor - basinCarve;

      // Gently undulating sculpted cutaway plateau top (lowered cleanly from 2.95m -> 2.35m for BUG-6 readability!)
      const capRelief = Math.sin(wx * 0.45) * Math.cos(wz * 0.45) * 0.12;
      const cutTopY = baseFloor + 2.35 + capRelief;
      const y = lerp(floorY, cutTopY, cliffRise);

      // Soft ambient occlusion in wall-floor cove crease
      const coveCrease = Math.exp(-Math.pow((wallT - 0.18) / 0.16, 2));
      const ao = 1.0 - coveCrease * 0.36;

      // Crisp chamfered lip highlight along upper chamber rim
      const rim = Math.exp(-Math.pow((wallT - 0.88) / 0.09, 2));

      return [y, cliffRise, ao, rim];
    };

    for (let iz = 0; iz < rows; iz++) {
      const wz = z0 + iz * step;
      const rowOff = iz * cols;
      for (let ix = 0; ix < cols; ix++) {
        const wx = x0 + ix * step;
        const idx = rowOff + ix;
        const [y, rise, ao, rim] = evalPoint(wx, wz);
        heights[idx] = y;
        wallRises[idx] = rise;
        bakedAos[idx] = ao;
        rimLips[idx] = rim;
      }
    }

    const positions = new Float32Array(vertCount * 3);
    const normals = new Float32Array(vertCount * 3);
    const masks = new Float32Array(vertCount * 3);

    for (let iz = 0; iz < rows; iz++) {
      const wz = z0 + iz * step;
      const rowOff = iz * cols;
      const rU = (iz > 0 ? iz - 1 : 0) * cols;
      const rD = (iz + 1 < rows ? iz + 1 : rows - 1) * cols;

      for (let ix = 0; ix < cols; ix++) {
        const wx = x0 + ix * step;
        const idx = rowOff + ix;
        const v3 = idx * 3;

        positions[v3] = wx;
        positions[v3 + 1] = heights[idx];
        positions[v3 + 2] = wz;

        const hL = heights[rowOff + (ix > 0 ? ix - 1 : 0)];
        const hR = heights[rowOff + (ix + 1 < cols ? ix + 1 : cols - 1)];
        const hU = heights[rU + ix];
        const hD = heights[rD + ix];
        const dx = (hR - hL) / (2 * step);
        const dz = (hD - hU) / (2 * step);
        const inv = 1 / Math.hypot(-dx, 1.0, -dz);

        normals[v3] = -dx * inv;
        normals[v3 + 1] = inv;
        normals[v3 + 2] = -dz * inv;

        masks[v3] = wallRises[idx];
        masks[v3 + 1] = bakedAos[idx];
        masks[v3 + 2] = rimLips[idx];
      }
    }

    // Emit triangles everywhere inside the cavern bounding box (solid plateau creates clean frame!)
    const quadsX = cols - 1;
    const quadsZ = rows - 1;
    const indices = new Uint32Array(quadsX * quadsZ * 6);
    let ptr = 0;
    for (let iz = 0; iz < quadsZ; iz++) {
      const r0 = iz * cols;
      const r1 = r0 + cols;
      for (let ix = 0; ix < quadsX; ix++) {
        const a = r0 + ix;
        const b = r0 + ix + 1;
        const c = r1 + ix;
        const d = r1 + ix + 1;
        indices[ptr++] = a;
        indices[ptr++] = c;
        indices[ptr++] = b;
        indices[ptr++] = b;
        indices[ptr++] = c;
        indices[ptr++] = d;
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geom.setAttribute('aCavernMask', new THREE.BufferAttribute(masks, 3));
    geom.setIndex(new THREE.BufferAttribute(indices, 1));
    geom.computeBoundingBox();
    geom.computeBoundingSphere();
    return geom;
  }

  private buildOrganicThermalPoolsGeometry(
    cavern: CavernGrid,
    smoothWater: Float32Array,
  ): THREE.BufferGeometry | null {
    const w = cavern.width;
    const h = cavern.height;
    const positions: number[] = [];
    const depths: number[] = [];
    const indices: number[] = [];
    let vCount = 0;

    // Emit smooth 0.5m sub-quads across all smoothed thermal spring basins & aprons
    const step = 0.5;
    for (let ty = 0; ty < h; ty++) {
      for (let tx = 0; tx < w; tx++) {
        // Check if tile or immediate neighbor has thermal spring water
        let hasPool = false;
        for (let oy = -1; oy <= 1 && !hasPool; oy++) {
          const ny = ty + oy;
          if (ny < 0 || ny >= h) continue;
          for (let ox = -1; ox <= 1; ox++) {
            const nx = tx + ox;
            if (nx < 0 || nx >= w) continue;
            if (smoothWater[ny * w + nx] > 0.025) {
              hasPool = true;
              break;
            }
          }
        }
        if (!hasPool) continue;

        for (let sz = 0; sz < 2; sz++) {
          for (let sx = 0; sx < 2; sx++) {
            const x0 = tx + sx * step;
            const x1 = x0 + step;
            const z0 = ty + sz * step;
            const z1 = z0 + step;

            const d00 = sampleBilinear(smoothWater, w, h, x0, z0);
            const d10 = sampleBilinear(smoothWater, w, h, x1, z0);
            const d01 = sampleBilinear(smoothWater, w, h, x0, z1);
            const d11 = sampleBilinear(smoothWater, w, h, x1, z1);
            if (Math.max(d00, d10, d01, d11) < 0.02) continue;

            // Sit calmly inside the recessed stone basin (floorY - 0.07) so curved walls clip naturally!
            const y00 = this.heightSampler.sampleCavernFloor(x0, z0) - 0.07;
            const y10 = this.heightSampler.sampleCavernFloor(x1, z0) - 0.07;
            const y01 = this.heightSampler.sampleCavernFloor(x0, z1) - 0.07;
            const y11 = this.heightSampler.sampleCavernFloor(x1, z1) - 0.07;

            const base = vCount;
            positions.push(x0, y00, z0, x1, y10, z0, x0, y01, z1, x1, y11, z1);
            depths.push(d00, d10, d01, d11);
            indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
            vCount += 4;
          }
        }
      }
    }

    if (vCount === 0) return null;

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('aPoolDepth', new THREE.Float32BufferAttribute(depths, 1));
    geom.setIndex(indices);
    geom.computeBoundingBox();
    geom.computeBoundingSphere();
    return geom;
  }

  private estimateGeometryBytes(geom: THREE.BufferGeometry): number {
    let total = 0;
    for (const key of Object.keys(geom.attributes)) {
      total += geom.attributes[key].array.byteLength;
    }
    if (geom.index) total += geom.index.array.byteLength;
    return total;
  }

  public getVramBytes(): number {
    return this.vramBytes;
  }

  private disposeMeshes(): void {
    if (this.cavernMesh) {
      this.group.remove(this.cavernMesh);
      this.cavernMesh.geometry.dispose();
      this.cavernMesh = null;
    }
    if (this.thermalMesh) {
      this.group.remove(this.thermalMesh);
      this.thermalMesh.geometry.dispose();
      this.thermalMesh = null;
    }
  }

  public dispose(): void {
    this.disposeMeshes();
    this.cavernColorTex.dispose();
    this.cavernMetaTex.dispose();
    this.cavernMatBundle.material.dispose();
    this.thermalMat.dispose();
  }
}
