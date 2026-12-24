import type * as THREE from 'three';
import type { SimEvent } from '../core/events.ts';
import type {
  BuildingId,
  CropId,
  ObstacleKind,
  RenderQualityPreset,
  ShrineId,
  WildlifeId,
  WorldLayer,
} from '../core/types.ts';
import type { QualityTier, RenderOverlayState } from '../platform/types.ts';
import type { WorldSnapshot } from '../sim/types.ts';

/**
 * Shared 3D Coordinate Convention (authoritative for `render-world` and `render-assets-vfx`):
 * - Headless grid X (`tx`, `wx`) maps to Three.js `+X` (East), 1 tile = 1.0 world meter.
 * - Headless grid Y (`ty`, `wy`) maps to Three.js `+Z` (South), 1 tile = 1.0 world meter.
 * - Continuous elevation / cavernFloorY / wildlife altitude `z` maps to Three.js `+Y` (Up).
 */
export interface TerrainHeightSampler {
  sampleSurfaceHeight(wx: number, wz: number): number;
  sampleCavernFloor(wx: number, wz: number): number;
  sampleCavernCeiling(wx: number, wz: number): number;
  sampleHeight(wx: number, wz: number, layer: WorldLayer): number;
  sampleSlope(wx: number, wz: number): number;
  sampleWaterDepth(wx: number, wz: number): number;
}

/**
 * Live GPU uniforms owned by `render-world` and shared directly with `render-assets-vfx`
 * shaders (wind-swaying flora, wet roofs, frost rim, lantern lightmap, lightning flash).
 */
export interface LightingUniforms {
  readonly uTime: { value: number };
  readonly uWindDir: { value: THREE.Vector2 };
  readonly uWindSpeed: { value: number };
  readonly uRainIntensity: { value: number };
  readonly uFrostIntensity: { value: number };
  readonly uLightningFlash: { value: number };
  readonly uNightFactor: { value: number };
  readonly uTideHeight: { value: number };
  readonly uWorldSize: { value: THREE.Vector2 };
  readonly uFieldTex: { value: THREE.DataTexture };
  readonly uLightmapTex: { value: THREE.DataTexture };
  readonly uFogColor: { value: THREE.Color };
  readonly uSunDir: { value: THREE.Vector3 };
  readonly uSunColor: { value: THREE.Color };
  readonly uCavernBlend: { value: number }; // 0 = Surface Island, 1 = Subterranean Cavern
}

/**
 * Context passed from `render-world` (`src/render/renderer.ts`) to `render-assets-vfx`
 * (`src/render/entityLayer.ts`) during initialization.
 */
export interface SceneContext3D {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly surfaceGroup: THREE.Group;
  readonly cavernGroup: THREE.Group;
  readonly vfxGroup: THREE.Group;
  readonly overlayGroup: THREE.Group;
  readonly uniforms: LightingUniforms;
  readonly heightSampler: TerrainHeightSampler;
  readonly qualityTier: QualityTier;
  readonly renderQuality: RenderQualityPreset;
}

/**
 * Procedural low-poly geometry cache with optional async Blender `.glb` hero overrides.
 * Implemented by `render-assets-vfx` (`src/render/assetRegistry.ts`).
 */
export interface IWorldAssetKit {
  getBuildingGeometry(defId: BuildingId, level?: number): THREE.BufferGeometry;
  getObstacleGeometry(kind: ObstacleKind, variant?: number): THREE.BufferGeometry;
  getCropGeometry(cropId: CropId, stage: number): THREE.BufferGeometry;
  getShrineGeometry(shrineId: ShrineId): THREE.BufferGeometry;
  getWildlifeGeometry(kind: WildlifeId): THREE.BufferGeometry;
  preloadGlbOverride(key: string, url: string): Promise<boolean>;
  hasGlbOverride(key: string): boolean;
  dispose(): void;
}

/**
 * Presentation layer owned by `render-assets-vfx` (`src/render/entityLayer.ts`) and
 * orchestrated per frame by `render-world` (`src/render/renderer.ts`).
 */
export interface IEntityAndVfxLayer {
  init(ctx: SceneContext3D): void;
  setQuality(qualityTier: QualityTier, renderQuality: RenderQualityPreset): void;
  consumeEvents(events: readonly SimEvent[], snapshot: WorldSnapshot): void;
  syncWorldStatic(snapshot: WorldSnapshot): void;
  update(
    snapshot: WorldSnapshot,
    alpha: number,
    overlay: RenderOverlayState,
    dtSeconds: number,
  ): void;
  dispose(): void;
}
