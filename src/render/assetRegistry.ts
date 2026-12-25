import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type {
  BuildingId,
  CropId,
  ObstacleKind,
  ShrineId,
  WildlifeId,
  WildlifeOfferingResourceId,
} from '../core/types.ts';
import {
  buildBuildingGeometry,
  buildCropGeometry,
  buildShrineGeometry,
  buildWildlifeOfferingGeometry,
} from './meshes/buildingKits.ts';
import { buildWildlifeGeometry } from './meshes/characters.ts';
import { buildObstacleGeometry } from './meshes/flora.ts';
import {
  GeometryBuilder,
  normalizeToStorybookGeometry,
} from './meshes/geometryKit.ts';
import type { IWorldAssetKit } from './types.ts';

/**
 * Procedural low-poly 3D geometry cache with optional lazy Blender 5.3 `.glb` hero overrides.
 * Implements frozen `IWorldAssetKit` from `src/render/types.ts`.
 *
 * Defaults 100% to instant, deterministic procedural kits (< 2 MB VRAM), while allowing
 * future `.glb` assets (e.g. `preloadGlbOverride('building:cabin_hearth:1', '/models/cabin.glb')`
 * or `preloadGlbOverride('cabin_hearth', '/models/cabin.glb')`) to drop straight into the
 * exact same low-draw-call rendering pipeline without changing game or renderer code!
 */
export class AssetRegistry3D implements IWorldAssetKit {
  private readonly proceduralCache = new Map<string, THREE.BufferGeometry>();
  private readonly glbOverrides = new Map<string, THREE.BufferGeometry>();
  private gltfLoader: GLTFLoader | null = null;
  private overrideVersion = 0;

  get version(): number {
    return this.overrideVersion;
  }

  getBuildingGeometry(defId: BuildingId, level = 1): THREE.BufferGeometry {
    const lvl = Math.max(1, Math.min(4, Math.floor(level)));
    const exactKey = `building:${defId}:${lvl}`;
    const baseKey = `building:${defId}`;
    const override =
      this.glbOverrides.get(exactKey) ??
      this.glbOverrides.get(baseKey) ??
      this.glbOverrides.get(defId);
    if (override) return override;

    let geo = this.proceduralCache.get(exactKey);
    if (!geo) {
      geo = buildBuildingGeometry(defId, lvl);
      this.proceduralCache.set(exactKey, geo);
    }
    return geo;
  }

  getObstacleGeometry(kind: ObstacleKind, variant = 0): THREE.BufferGeometry {
    const v = Math.abs(Math.floor(variant));
    const exactKey = `obstacle:${kind}:${v}`;
    const baseKey = `obstacle:${kind}`;
    const override =
      this.glbOverrides.get(exactKey) ??
      this.glbOverrides.get(baseKey) ??
      this.glbOverrides.get(kind);
    if (override) return override;

    let geo = this.proceduralCache.get(exactKey);
    if (!geo) {
      geo = buildObstacleGeometry(kind, v);
      this.proceduralCache.set(exactKey, geo);
    }
    return geo;
  }

  getCropGeometry(cropId: CropId, stage: number): THREE.BufferGeometry {
    const s = Math.max(0, Math.min(2, Math.floor(stage)));
    const exactKey = `crop:${cropId}:${s}`;
    const baseKey = `crop:${cropId}`;
    const override =
      this.glbOverrides.get(exactKey) ??
      this.glbOverrides.get(baseKey) ??
      this.glbOverrides.get(cropId);
    if (override) return override;

    let geo = this.proceduralCache.get(exactKey);
    if (!geo) {
      geo = buildCropGeometry(cropId, s);
      this.proceduralCache.set(exactKey, geo);
    }
    return geo;
  }

  getShrineGeometry(shrineId: ShrineId, cleansed = true): THREE.BufferGeometry {
    const exactKey = `shrine:${shrineId}:${cleansed ? 'lit' : 'dim'}`;
    const baseKey = `shrine:${shrineId}`;
    const override =
      this.glbOverrides.get(exactKey) ??
      this.glbOverrides.get(baseKey) ??
      this.glbOverrides.get(shrineId);
    if (override) return override;

    let geo = this.proceduralCache.get(exactKey);
    if (!geo) {
      geo = buildShrineGeometry(shrineId, cleansed);
      this.proceduralCache.set(exactKey, geo);
    }
    return geo;
  }

  getWildlifeGeometry(kind: WildlifeId): THREE.BufferGeometry {
    const exactKey = `wildlife:${kind}`;
    const override = this.glbOverrides.get(exactKey) ?? this.glbOverrides.get(kind);
    if (override) return override;

    let geo = this.proceduralCache.get(exactKey);
    if (!geo) {
      geo = buildWildlifeGeometry(kind);
      this.proceduralCache.set(exactKey, geo);
    }
    return geo;
  }

  getOfferingGeometry(resourceId: WildlifeOfferingResourceId): THREE.BufferGeometry {
    const exactKey = `offering:${resourceId}`;
    const override = this.glbOverrides.get(exactKey);
    if (override) return override;

    let geo = this.proceduralCache.get(exactKey);
    if (!geo) {
      geo = buildWildlifeOfferingGeometry(resourceId);
      this.proceduralCache.set(exactKey, geo);
    }
    return geo;
  }

  hasGlbOverride(key: string): boolean {
    return this.glbOverrides.has(key);
  }

  async preloadGlbOverride(key: string, url: string): Promise<boolean> {
    try {
      if (!this.gltfLoader) {
        this.gltfLoader = new GLTFLoader();
      }
      const gltf = await this.gltfLoader.loadAsync(url);
      gltf.scene.updateMatrixWorld(true);

      const builder = new GeometryBuilder();
      let foundMesh = false;

      gltf.scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.geometry instanceof THREE.BufferGeometry) {
          const cloned = obj.geometry.clone();
          cloned.applyMatrix4(obj.matrixWorld);
          let fallbackHex = 0x9e97a8;
          let emissive = 0;
          const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
          if (mat instanceof THREE.MeshStandardMaterial) {
            fallbackHex = mat.color.getHex();
            if (mat.emissiveIntensity > 0.25 && mat.emissive.getHex() > 0) {
              emissive = Math.min(3.0, mat.emissiveIntensity);
            }
          }
          const normalized = normalizeToStorybookGeometry(cloned, fallbackHex, emissive, 0);
          builder.appendGeometry(normalized);
          cloned.dispose();
          normalized.dispose();
          foundMesh = true;
        }
      });

      if (!foundMesh) return false;
      const merged = builder.build();
      const prev = this.glbOverrides.get(key);
      if (prev) prev.dispose();
      this.glbOverrides.set(key, merged);
      this.overrideVersion++;
      return true;
    } catch {
      return false;
    }
  }

  dispose(): void {
    for (const geo of this.proceduralCache.values()) {
      geo.dispose();
    }
    for (const geo of this.glbOverrides.values()) {
      geo.dispose();
    }
    this.proceduralCache.clear();
    this.glbOverrides.clear();
    this.gltfLoader = null;
  }
}
