import * as THREE from 'three';
import { CHUNK_SIZE, DIRTY_TERRAIN, type WorldGrid } from '../../world/types.ts';
import { clamp, clamp01, type TerrainHeightSamplerImpl } from '../heightSampler.ts';
import { createTerrainMaterial, type TerrainMaterialBundle } from '../shaders/terrainShader.ts';
import type { LightingUniforms } from '../types.ts';

const VERTS_PER_SIDE = CHUNK_SIZE * 2 + 1; // 33x33 vertices per 16x16 chunk (0.5m spacing!)
const ELEV_TEX_SIZE = 128;
const MAX_DIRTY_REBUILDS_PER_FRAME = 4;

interface ChunkEntry {
  readonly cx: number;
  readonly cz: number;
  readonly mesh: THREE.Mesh;
  readonly geometry: THREE.BufferGeometry;
  dirty: boolean;
}

/**
 * Chunked Sculpted 3D Terrain Manager (`16×16` chunks, `33×33` vertices/chunk).
 *
 * - Samples continuous `SurfaceGrid.elevation` via shared `TerrainHeightSamplerImpl`
 * - Computes analytical central-difference normals across chunk borders (ZERO chunk seams!)
 * - Maintains compact `tileDataTex` (`gridW×gridH`) for noise-perturbed 4-corner biome splatting
 *   plus `elevTex` (`128×128`) shared with Water & Volumetric Fog shaders
 */
export class TerrainChunkManager {
  public readonly group = new THREE.Group();
  public readonly elevTex: THREE.DataTexture;

  private readonly heightSampler: TerrainHeightSamplerImpl;
  private readonly elevData: Uint8Array;
  private tileData: Uint8Array;
  private tileDataTex: THREE.DataTexture;
  private readonly materialBundle: TerrainMaterialBundle;

  private chunks: ChunkEntry[] = [];
  private sharedIndexBuffer: THREE.BufferAttribute;
  private worldWidth = 0;
  private worldHeight = 0;
  private chunksX = 0;
  private chunksY = 0;
  private cachedTerrainVersion = -1;
  private lastFrameRebuilt = 0;
  private tileDataDirty = true;
  private vramBytes = 0;

  private readonly normalScratch: [number, number, number] = [0, 1, 0];

  constructor(uniforms: LightingUniforms, heightSampler: TerrainHeightSamplerImpl) {
    this.group.name = 'TerrainChunksGroup';
    this.heightSampler = heightSampler;

    this.elevData = new Uint8Array(ELEV_TEX_SIZE * ELEV_TEX_SIZE * 4);
    this.elevTex = new THREE.DataTexture(
      this.elevData,
      ELEV_TEX_SIZE,
      ELEV_TEX_SIZE,
      THREE.RGBAFormat,
      THREE.UnsignedByteType,
    );
    this.elevTex.minFilter = THREE.LinearFilter;
    this.elevTex.magFilter = THREE.LinearFilter;
    this.elevTex.wrapS = THREE.ClampToEdgeWrapping;
    this.elevTex.wrapT = THREE.ClampToEdgeWrapping;
    this.elevTex.generateMipmaps = false;
    this.elevTex.flipY = false;
    this.elevTex.needsUpdate = true;

    // Initial 1x1 placeholder tileDataTex replaced on first sync
    this.tileData = new Uint8Array(4);
    this.tileDataTex = this.createTileDataTexture(1, 1, this.tileData);
    this.materialBundle = createTerrainMaterial(uniforms, this.tileDataTex, this.elevTex);
    this.sharedIndexBuffer = this.buildSharedChunkIndices();
  }

  private createTileDataTexture(w: number, h: number, data: Uint8Array): THREE.DataTexture {
    const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.minFilter = THREE.NearestFilter;
    tex.magFilter = THREE.NearestFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.generateMipmaps = false;
    tex.flipY = false;
    tex.needsUpdate = true;
    return tex;
  }

  private buildSharedChunkIndices(): THREE.BufferAttribute {
    const quads = VERTS_PER_SIDE - 1;
    const indices = new Uint16Array(quads * quads * 6);
    let ptr = 0;
    for (let z = 0; z < quads; z++) {
      const row0 = z * VERTS_PER_SIDE;
      const row1 = row0 + VERTS_PER_SIDE;
      for (let x = 0; x < quads; x++) {
        const a = row0 + x;
        const b = row0 + x + 1;
        const c = row1 + x;
        const d = row1 + x + 1;
        // Counter-clockwise upward-facing triangles (+Y up, +X right, +Z south)
        indices[ptr++] = a;
        indices[ptr++] = c;
        indices[ptr++] = b;
        indices[ptr++] = b;
        indices[ptr++] = c;
        indices[ptr++] = d;
      }
    }
    return new THREE.BufferAttribute(indices, 1);
  }

  public invalidateAll(): void {
    this.tileDataDirty = true;
    this.cachedTerrainVersion = -1;
    for (let i = 0; i < this.chunks.length; i++) {
      this.chunks[i].dirty = true;
    }
  }

  public markTileDirty(tx: number, ty: number): void {
    this.tileDataDirty = true;
    if (this.chunksX <= 0 || this.chunksY <= 0) return;
    // Mark neighbor chunks too when tile lies on a 16-tile chunk border so seams never crack
    const minCx = clamp(Math.floor((tx - 1) / CHUNK_SIZE), 0, this.chunksX - 1);
    const maxCx = clamp(Math.floor((tx + 1) / CHUNK_SIZE), 0, this.chunksX - 1);
    const minCz = clamp(Math.floor((ty - 1) / CHUNK_SIZE), 0, this.chunksY - 1);
    const maxCz = clamp(Math.floor((ty + 1) / CHUNK_SIZE), 0, this.chunksY - 1);
    for (let cz = minCz; cz <= maxCz; cz++) {
      const rowOff = cz * this.chunksX;
      for (let cx = minCx; cx <= maxCx; cx++) {
        const entry = this.chunks[rowOff + cx];
        if (entry) entry.dirty = true;
      }
    }
  }

  public markRegionDirty(minTx: number, maxTx: number, minTy: number, maxTy: number): void {
    this.tileDataDirty = true;
    if (this.chunksX <= 0 || this.chunksY <= 0) return;
    const minCx = clamp(Math.floor(minTx / CHUNK_SIZE), 0, this.chunksX - 1);
    const maxCx = clamp(Math.floor(maxTx / CHUNK_SIZE), 0, this.chunksX - 1);
    const minCz = clamp(Math.floor(minTy / CHUNK_SIZE), 0, this.chunksY - 1);
    const maxCz = clamp(Math.floor(maxTy / CHUNK_SIZE), 0, this.chunksY - 1);
    for (let cz = minCz; cz <= maxCz; cz++) {
      const rowOff = cz * this.chunksX;
      for (let cx = minCx; cx <= maxCx; cx++) {
        const entry = this.chunks[rowOff + cx];
        if (entry) entry.dirty = true;
      }
    }
  }

  public sync(grid: WorldGrid): void {
    this.lastFrameRebuilt = 0;

    if (grid.width !== this.worldWidth || grid.height !== this.worldHeight) {
      this.rebuildForNewWorld(grid);
      return;
    }

    const versionChanged = grid.terrainVersion !== this.cachedTerrainVersion;

    // Detect DIRTY_TERRAIN flags set by headless simulation (tilling, paths, live terraforming, bridges)
    // Incrementally rebuild ONLY dirty 16x16 chunks (zero full-island stall!)
    let anyTileDirty = this.tileDataDirty || versionChanged;
    for (let i = 0; i < grid.chunkDirty.length; i++) {
      if ((grid.chunkDirty[i] & DIRTY_TERRAIN) !== 0) {
        anyTileDirty = true;
        if (this.chunks[i]) {
          this.chunks[i].dirty = true;
        }
        grid.chunkDirty[i] &= ~DIRTY_TERRAIN;
      }
    }

    if (anyTileDirty) {
      this.uploadTileData(grid);
      this.uploadElevTex(grid);
      this.tileDataDirty = false;
      this.cachedTerrainVersion = grid.terrainVersion;
    }

    // Incrementally rebuild dirty chunk geometries (bounded per frame)
    for (let i = 0; i < this.chunks.length; i++) {
      const entry = this.chunks[i];
      if (!entry.dirty) continue;
      if (this.lastFrameRebuilt >= MAX_DIRTY_REBUILDS_PER_FRAME) break;
      this.fillChunkGeometry(entry, grid);
      entry.dirty = false;
      this.lastFrameRebuilt++;
    }
  }

  private rebuildForNewWorld(grid: WorldGrid): void {
    this.disposeChunks();
    this.worldWidth = grid.width;
    this.worldHeight = grid.height;
    this.chunksX = grid.chunksX;
    this.chunksY = grid.chunksY;

    // Recreate tileDataTex at exact world dimensions
    this.tileDataTex.dispose();
    this.tileData = new Uint8Array(grid.width * grid.height * 4);
    this.tileDataTex = this.createTileDataTexture(grid.width, grid.height, this.tileData);
    this.materialBundle.uTileTex.value = this.tileDataTex;

    this.uploadTileData(grid);
    this.uploadElevTex(grid);
    this.tileDataDirty = false;

    const vertCount = VERTS_PER_SIDE * VERTS_PER_SIDE;
    let totalGeomBytes = 0;

    for (let cz = 0; cz < this.chunksY; cz++) {
      for (let cx = 0; cx < this.chunksX; cx++) {
        const geometry = new THREE.BufferGeometry();
        const positions = new Float32Array(vertCount * 3);
        const normals = new Float32Array(vertCount * 3);
        geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
        geometry.setIndex(this.sharedIndexBuffer);

        const mesh = new THREE.Mesh(geometry, this.materialBundle.material);
        mesh.name = `TerrainChunk_${cx}_${cz}`;
        mesh.receiveShadow = true;
        // Terrain receives crisp shadows from trees/buildings/units without wasting 25 shadow-pass draw calls
        mesh.castShadow = false;
        mesh.frustumCulled = true;

        const entry: ChunkEntry = { cx, cz, mesh, geometry, dirty: false };
        this.fillChunkGeometry(entry, grid);
        this.group.add(mesh);
        this.chunks.push(entry);

        totalGeomBytes += positions.byteLength + normals.byteLength;
      }
    }

    // Clear initial terrain dirty flags so we don't double-build on frame 2
    for (let i = 0; i < grid.chunkDirty.length; i++) {
      grid.chunkDirty[i] &= ~DIRTY_TERRAIN;
    }

    this.cachedTerrainVersion = grid.terrainVersion;
    this.lastFrameRebuilt = this.chunks.length;
    this.vramBytes =
      totalGeomBytes +
      this.sharedIndexBuffer.array.byteLength +
      this.tileData.byteLength +
      this.elevData.byteLength;
  }

  private fillChunkGeometry(entry: ChunkEntry, grid: WorldGrid): void {
    const posAttr = entry.geometry.getAttribute('position') as THREE.BufferAttribute;
    const normAttr = entry.geometry.getAttribute('normal') as THREE.BufferAttribute;
    const positions = posAttr.array as Float32Array;
    const normals = normAttr.array as Float32Array;

    const startX = entry.cx * CHUNK_SIZE;
    const startZ = entry.cz * CHUNK_SIZE;
    const endX = Math.min(grid.width, startX + CHUNK_SIZE);
    const endZ = Math.min(grid.height, startZ + CHUNK_SIZE);
    const spanX = Math.max(0.5, endX - startX);
    const spanZ = Math.max(0.5, endZ - startZ);
    const stepX = spanX / (VERTS_PER_SIDE - 1);
    const stepZ = spanZ / (VERTS_PER_SIDE - 1);

    let vPtr = 0;
    for (let iz = 0; iz < VERTS_PER_SIDE; iz++) {
      const wz = startZ + iz * stepZ;
      for (let ix = 0; ix < VERTS_PER_SIDE; ix++) {
        const wx = startX + ix * stepX;
        const wy = this.heightSampler.sampleSurfaceHeight(wx, wz);

        positions[vPtr] = wx;
        positions[vPtr + 1] = wy;
        positions[vPtr + 2] = wz;

        this.heightSampler.sampleSurfaceNormalInto(wx, wz, this.normalScratch);
        normals[vPtr] = this.normalScratch[0];
        normals[vPtr + 1] = this.normalScratch[1];
        normals[vPtr + 2] = this.normalScratch[2];

        vPtr += 3;
      }
    }

    posAttr.needsUpdate = true;
    normAttr.needsUpdate = true;
    entry.geometry.computeBoundingBox();
    entry.geometry.computeBoundingSphere();
  }

  private uploadTileData(grid: WorldGrid): void {
    const total = grid.width * grid.height;
    const out = this.tileData;
    const biome = grid.biomeIndex;
    const terrain = grid.terrainId;
    const flags = grid.tileFlags;
    const moisture = grid.moisture;

    for (let i = 0; i < total; i++) {
      const off = i * 4;
      out[off] = biome[i];
      out[off + 1] = terrain[i];
      out[off + 2] = flags[i];
      out[off + 3] = (clamp01(moisture[i]) * 255 + 0.5) | 0;
    }
    this.tileDataTex.needsUpdate = true;
  }

  private uploadElevTex(grid: WorldGrid): void {
    const out = this.elevData;
    const scaleX = grid.width / ELEV_TEX_SIZE;
    const scaleZ = grid.height / ELEV_TEX_SIZE;

    for (let pz = 0; pz < ELEV_TEX_SIZE; pz++) {
      const wz = (pz + 0.5) * scaleZ;
      const dstRow = pz * ELEV_TEX_SIZE;
      for (let px = 0; px < ELEV_TEX_SIZE; px++) {
        const wx = (px + 0.5) * scaleX;
        const elev = this.heightSampler.sampleSurfaceHeight(wx, wz);
        const slope = this.heightSampler.sampleSlope(wx, wz);
        const water = this.heightSampler.sampleWaterDepth(wx, wz);

        const off = (dstRow + px) * 4;
        // Encode elevation [-4..+16] into [0..255]
        out[off] = (clamp01((elev + 4.0) / 20.0) * 255 + 0.5) | 0;
        out[off + 1] = (clamp01(slope / 1.5) * 255 + 0.5) | 0;
        out[off + 2] = (clamp01(water / 2.5) * 255 + 0.5) | 0;
        out[off + 3] = 255;
      }
    }
    this.elevTex.needsUpdate = true;
  }

  public getResidentCount(): number {
    return this.chunks.length;
  }

  public getLastFrameRebuiltCount(): number {
    return this.lastFrameRebuilt;
  }

  public getVramBytes(): number {
    return this.vramBytes;
  }

  private disposeChunks(): void {
    for (let i = 0; i < this.chunks.length; i++) {
      this.group.remove(this.chunks[i].mesh);
      this.chunks[i].geometry.dispose();
    }
    this.chunks = [];
  }

  public dispose(): void {
    this.disposeChunks();
    this.tileDataTex.dispose();
    this.elevTex.dispose();
    this.materialBundle.material.dispose();
  }
}
