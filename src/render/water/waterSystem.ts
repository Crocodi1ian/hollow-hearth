import * as THREE from 'three';
import type { WaterfallAnchor, WorldGrid } from '../../world/types.ts';
import type { TerrainHeightSamplerImpl } from '../heightSampler.ts';
import {
  createFreshwaterMaterial,
  createOceanMaterial,
  createWaterfallMaterial,
  type OceanMaterialUniforms,
} from '../shaders/waterShader.ts';
import type { LightingUniforms } from '../types.ts';

function smoothWaterDepthField(src: Float32Array, w: number, h: number): Float32Array {
  const curr = new Float32Array(src);
  const tmp = new Float32Array(w * h);
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < h; y++) {
      const r = y * w;
      for (let x = 0; x < w; x++) {
        const l = curr[r + (x > 0 ? x - 1 : 0)];
        const c = curr[r + x];
        const ri = curr[r + (x + 1 < w ? x + 1 : w - 1)];
        tmp[r + x] = l * 0.25 + c * 0.5 + ri * 0.25;
      }
    }
    for (let y = 0; y < h; y++) {
      const rU = (y > 0 ? y - 1 : 0) * w;
      const rC = y * w;
      const rD = (y + 1 < h ? y + 1 : h - 1) * w;
      for (let x = 0; x < w; x++) {
        curr[rC + x] = tmp[rU + x] * 0.25 + tmp[rC + x] * 0.5 + tmp[rD + x] * 0.25;
      }
    }
  }
  return curr;
}

function sampleFieldBilinear(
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
 * Stylized 3D Water System (`3` draw calls total):
 * 1. Animated Tidal Ocean Mesh (covering world + extended ±95m horizon skirt, depth absorption & surf foam)
 * 2. Smooth Organic Curving Freshwater Streams & Meadow Ponds (`0.5m` smoothed depth contours & bank foam)
 * 3. Arched Foaming Waterfalls (`WaterfallAnchor`s with `Δh >= 1.2m` + misty plunge-pool foam discs)
 */
export class WaterSystem3D {
  public readonly group = new THREE.Group();
  public readonly oceanExtra: OceanMaterialUniforms;

  private readonly heightSampler: TerrainHeightSamplerImpl;
  private readonly oceanMat: THREE.ShaderMaterial;
  private readonly streamMat: THREE.ShaderMaterial;
  private readonly waterfallMat: THREE.ShaderMaterial;

  private oceanMesh: THREE.Mesh | null = null;
  private streamMesh: THREE.Mesh | null = null;
  private waterfallMesh: THREE.Mesh | null = null;

  private cachedWidth = 0;
  private cachedHeight = 0;
  private cachedWaterfallCount = -1;
  private cachedWaterVersion = -1;
  private oceanBytes = 0;
  private streamBytes = 0;
  private waterfallBytes = 0;
  private vramBytes = 0;
  private freshwaterRebuildCount = 0;

  constructor(
    uniforms: LightingUniforms,
    elevTex: THREE.DataTexture,
    heightSampler: TerrainHeightSamplerImpl,
  ) {
    this.group.name = 'WaterSystemGroup';
    this.heightSampler = heightSampler;

    const oceanBundle = createOceanMaterial(uniforms, elevTex);
    this.oceanMat = oceanBundle.material;
    this.oceanExtra = oceanBundle.extra;
    this.streamMat = createFreshwaterMaterial(uniforms);
    this.waterfallMat = createWaterfallMaterial(uniforms);
  }

  public invalidate(): void {
    this.cachedWidth = 0;
    this.cachedHeight = 0;
    this.cachedWaterfallCount = -1;
    this.cachedWaterVersion = -1;
  }

  public getSyncedWaterVersion(): number {
    return this.cachedWaterVersion;
  }

  public getFreshwaterRebuildCount(): number {
    return this.freshwaterRebuildCount;
  }

  public sync(grid: WorldGrid, waterfalls: readonly WaterfallAnchor[]): void {
    const sizeChanged = grid.width !== this.cachedWidth || grid.height !== this.cachedHeight;
    const waterChanged = grid.waterVersion !== this.cachedWaterVersion;
    const waterfallsChanged = waterfalls.length !== this.cachedWaterfallCount;

    if (!sizeChanged && !waterChanged && !waterfallsChanged) {
      return;
    }

    // 1. Rebuild Ocean plane only when world dimensions change (or on invalidate)
    if (sizeChanged) {
      this.disposeMeshes();
      this.cachedWidth = grid.width;
      this.cachedHeight = grid.height;

      const spanW = grid.width + 190;
      const spanH = grid.height + 190;
      const oceanGeom = new THREE.PlaneGeometry(spanW, spanH, 96, 96);
      oceanGeom.rotateX(-Math.PI / 2);
      oceanGeom.translate(grid.width * 0.5, 0, grid.height * 0.5);
      this.oceanMesh = new THREE.Mesh(oceanGeom, this.oceanMat);
      this.oceanMesh.name = 'OceanMesh';
      this.oceanMesh.frustumCulled = false;
      this.group.add(this.oceanMesh);
      this.oceanBytes = this.estimateGeomBytes(oceanGeom);
    }

    // 2. Refresh ONLY freshwater stream/pond geometry whenever player terraforms (`grid.waterVersion`!)
    if (sizeChanged || waterChanged) {
      if (this.streamMesh) {
        this.group.remove(this.streamMesh);
        this.streamMesh.geometry.dispose();
        this.streamMesh = null;
      }
      this.streamBytes = 0;
      const streamGeom = this.buildFreshwaterGeometry(grid);
      if (streamGeom) {
        this.streamMesh = new THREE.Mesh(streamGeom, this.streamMat);
        this.streamMesh.name = 'FreshwaterStreamsMesh';
        this.streamMesh.renderOrder = 3;
        this.group.add(this.streamMesh);
        this.streamBytes = this.estimateGeomBytes(streamGeom);
      }
      this.cachedWaterVersion = grid.waterVersion;
      this.freshwaterRebuildCount++;
    }

    // 3. Arched foaming waterfalls
    if (sizeChanged || waterfallsChanged) {
      if (this.waterfallMesh) {
        this.group.remove(this.waterfallMesh);
        this.waterfallMesh.geometry.dispose();
        this.waterfallMesh = null;
      }
      this.waterfallBytes = 0;
      const wfGeom = this.buildWaterfallGeometry(waterfalls);
      if (wfGeom) {
        this.waterfallMesh = new THREE.Mesh(wfGeom, this.waterfallMat);
        this.waterfallMesh.name = 'WaterfallsMesh';
        this.waterfallMesh.renderOrder = 4;
        this.group.add(this.waterfallMesh);
        this.waterfallBytes = this.estimateGeomBytes(wfGeom);
      }
      this.cachedWaterfallCount = waterfalls.length;
    }

    this.vramBytes = this.oceanBytes + this.streamBytes + this.waterfallBytes;
  }

  private buildFreshwaterGeometry(grid: WorldGrid): THREE.BufferGeometry | null {
    const w = grid.width;
    const h = grid.height;
    const smoothWd = smoothWaterDepthField(grid.waterDepth, w, h);

    const positions: number[] = [];
    const flowDirs: number[] = [];
    const depths: number[] = [];
    const indices: number[] = [];
    let vCount = 0;

    const sampleFlowAt = (wx: number, wz: number): [number, number] => {
      const eps = 0.65;
      const gx =
        this.heightSampler.sampleSurfaceHeight(wx - eps, wz) -
        this.heightSampler.sampleSurfaceHeight(wx + eps, wz);
      const gz =
        this.heightSampler.sampleSurfaceHeight(wx, wz - eps) -
        this.heightSampler.sampleSurfaceHeight(wx, wz + eps);
      const len = Math.hypot(gx, gz);
      if (len < 1e-4) return [0.0, 1.0];
      return [gx / len, gz / len];
    };

    const sampleStreamSurfaceY = (wx: number, wz: number, wd: number): number => {
      const e = this.heightSampler.sampleSurfaceHeight(wx, wz);
      // Taper gently into bank elevation as depth -> 0 so stream edges tuck naturally under mossy shores!
      const lift = Math.min(0.4, wd * 0.65) + (wd > 0.04 ? 0.08 : -0.04);
      return Math.max(0.06, e + lift);
    };

    const step = 0.5;
    for (let ty = 0; ty < h; ty++) {
      for (let tx = 0; tx < w; tx++) {
        // Include stream tiles + 1-tile feathered shore apron for smooth curved banks
        let nearWater = false;
        for (let oy = -1; oy <= 1 && !nearWater; oy++) {
          const ny = ty + oy;
          if (ny < 0 || ny >= h) continue;
          const r = ny * w;
          for (let ox = -1; ox <= 1; ox++) {
            const nx = tx + ox;
            if (nx < 0 || nx >= w) continue;
            if (grid.waterDepth[r + nx] > 0.04) {
              nearWater = true;
              break;
            }
          }
        }
        if (!nearWater) continue;

        for (let sz = 0; sz < 2; sz++) {
          for (let sx = 0; sx < 2; sx++) {
            const x0 = tx + sx * step;
            const x1 = x0 + step;
            const z0 = ty + sz * step;
            const z1 = z0 + step;

            const d00 = sampleFieldBilinear(smoothWd, w, h, x0, z0);
            const d10 = sampleFieldBilinear(smoothWd, w, h, x1, z0);
            const d01 = sampleFieldBilinear(smoothWd, w, h, x0, z1);
            const d11 = sampleFieldBilinear(smoothWd, w, h, x1, z1);
            if (Math.max(d00, d10, d01, d11) < 0.025) continue;

            const y00 = sampleStreamSurfaceY(x0, z0, d00);
            const y10 = sampleStreamSurfaceY(x1, z0, d10);
            const y01 = sampleStreamSurfaceY(x0, z1, d01);
            const y11 = sampleStreamSurfaceY(x1, z1, d11);

            const [fx00, fz00] = sampleFlowAt(x0, z0);
            const [fx10, fz10] = sampleFlowAt(x1, z0);
            const [fx01, fz01] = sampleFlowAt(x0, z1);
            const [fx11, fz11] = sampleFlowAt(x1, z1);

            const base = vCount;
            positions.push(x0, y00, z0, x1, y10, z0, x0, y01, z1, x1, y11, z1);
            flowDirs.push(fx00, fz00, fx10, fz10, fx01, fz01, fx11, fz11);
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
    geom.setAttribute('aFlowDir', new THREE.Float32BufferAttribute(flowDirs, 2));
    geom.setAttribute('aWaterDepth', new THREE.Float32BufferAttribute(depths, 1));
    geom.setIndex(indices);
    geom.computeBoundingBox();
    geom.computeBoundingSphere();
    return geom;
  }

  private buildWaterfallGeometry(waterfalls: readonly WaterfallAnchor[]): THREE.BufferGeometry | null {
    if (waterfalls.length === 0) return null;

    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    let vCount = 0;

    const segs = 6;
    const halfWidth = 0.56;

    for (let i = 0; i < waterfalls.length; i++) {
      const wf = waterfalls[i];
      const len = Math.max(1e-4, Math.hypot(wf.dirX, wf.dirY));
      const dx = wf.dirX / len;
      const dz = wf.dirY / len;
      const px = -dz * halfWidth;
      const pz = dx * halfWidth;

      const startX = wf.tx + 0.5 - dx * 0.12;
      const startZ = wf.ty + 0.5 - dz * 0.12;
      const dropSpan = 1.05;
      const topY = wf.topY + 0.16;
      const botY = Math.max(-0.05, wf.bottomY + 0.08);

      const base = vCount;
      for (let s = 0; s <= segs; s++) {
        const t = s / segs;
        const horiz = dropSpan * Math.pow(t, 0.72);
        const vert = topY + (botY - topY) * (t * t * 0.78 + t * 0.22);
        const cx = startX + dx * horiz;
        const cz = startZ + dz * horiz;

        positions.push(cx - px, vert, cz - pz, cx + px, vert, cz + pz);
        uvs.push(0, t, 1, t);
        vCount += 2;
      }

      for (let s = 0; s < segs; s++) {
        const a = base + s * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, c, b, b, c, d);
      }

      // Foaming plunge pool disc at base of waterfall
      const poolX = startX + dx * dropSpan;
      const poolZ = startZ + dz * dropSpan;
      const poolY = botY + 0.08;
      const pBase = vCount;
      const r = 0.72;
      positions.push(
        poolX - r,
        poolY,
        poolZ - r,
        poolX + r,
        poolY,
        poolZ - r,
        poolX - r,
        poolY,
        poolZ + r,
        poolX + r,
        poolY,
        poolZ + r,
      );
      uvs.push(0.15, 0.92, 0.85, 0.92, 0.15, 0.98, 0.85, 0.98);
      indices.push(pBase, pBase + 2, pBase + 1, pBase + 1, pBase + 2, pBase + 3);
      vCount += 4;
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geom.setIndex(indices);
    geom.computeBoundingBox();
    geom.computeBoundingSphere();
    return geom;
  }

  private estimateGeomBytes(geom: THREE.BufferGeometry): number {
    let total = 0;
    for (const k of Object.keys(geom.attributes)) {
      total += geom.attributes[k].array.byteLength;
    }
    if (geom.index) total += geom.index.array.byteLength;
    return total;
  }

  public getVramBytes(): number {
    return this.vramBytes;
  }

  private disposeMeshes(): void {
    if (this.oceanMesh) {
      this.group.remove(this.oceanMesh);
      this.oceanMesh.geometry.dispose();
      this.oceanMesh = null;
    }
    if (this.streamMesh) {
      this.group.remove(this.streamMesh);
      this.streamMesh.geometry.dispose();
      this.streamMesh = null;
    }
    if (this.waterfallMesh) {
      this.group.remove(this.waterfallMesh);
      this.waterfallMesh.geometry.dispose();
      this.waterfallMesh = null;
    }
  }

  public dispose(): void {
    this.disposeMeshes();
    this.oceanMat.dispose();
    this.streamMat.dispose();
    this.waterfallMat.dispose();
  }
}
