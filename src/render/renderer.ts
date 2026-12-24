import {
  BloomEffect,
  EffectComposer,
  EffectPass,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import * as THREE from 'three';
import type { ContentRegistries } from '../content/registry.ts';
import type { SimEvent } from '../core/events.ts';
import type { RenderQualityPreset, WorldLayer } from '../core/types.ts';
import type {
  IGameRenderer3D,
  ProjectedScreenPoint,
  QualityTier,
  RenderOverlayState,
  RenderPerfStats,
  ViewportProfile,
} from '../platform/types.ts';
import type { WorldSnapshot } from '../sim/types.ts';
import { DioramaCamera3D } from './camera.ts';
import { CavernMeshBuilder } from './cavern/cavernMesh.ts';
import { EntityAndVfxLayer } from './entityLayer.ts';
import { WorldFieldTexture } from './fieldTexture.ts';
import { VolumetricFogSystem } from './fog/fogSystem.ts';
import { clamp, lerp, TerrainHeightSamplerImpl } from './heightSampler.ts';
import { SkyAndLightingSystem } from './sky/skyAndLighting.ts';
import { WorldOverlaySystem } from './terrain/overlays.ts';
import { TerrainChunkManager } from './terrain/terrainChunks.ts';
import type { IEntityAndVfxLayer, LightingUniforms, SceneContext3D } from './types.ts';
import { WaterSystem3D } from './water/waterSystem.ts';

const MAX_BACKING_EDGE = 5120;
const MAX_BACKING_PIXELS_DESKTOP = 8_500_000;
const MAX_BACKING_PIXELS_MOBILE = 2_500_000;

export interface GameRenderer3DPerfStats extends RenderPerfStats {
  readonly quality: RenderQualityPreset;
}

function qualityTierToDefaultPreset(tier: QualityTier): RenderQualityPreset {
  return tier === 'mobile-crisp' ? 'balanced' : 'high';
}

/**
 * Hollow Hearth Rev 4.0 Master Stylized 3D Storybook Diorama World Renderer (`IGameRenderer3D`).
 *
 * Pipeline (`three@0.187.0` WebGL2 + `postprocessing@6.39.6`):
 * - Pass 0: Dirty-gated `128×128` Field `DataTexture` & 200+ dynamic Lantern Lightmap `DataTexture`
 * - Pass 1: Texel-snapped `DirectionalLight` `PCFSoftShadowMap` (`2048/1024/512` by preset)
 * - Pass 2: Chunked sculpted 3D terrain (`16×16` chunks, `33×33` verts, zero seams) OR Cutaway
 *           Subterranean Cavern diorama (`0.55s` animated dive), Tidal Ocean / Streams / Waterfalls,
 *           Translucent Dual-Layer Miasma & Coastal Sea-Fog, `EntityAndVfxLayer`, and 3D Overlays
 * - Pass 3: Single merged `EffectPass` (selective HDR Kawase Bloom @ `0.92`, Vignette, AgX Tone Mapping)
 *           with automatic direct-render fallback on `battery` preset or constrained software WebGL
 */
export class GameRenderer3D implements IGameRenderer3D {
  private readonly canvas: HTMLCanvasElement;
  private readonly content: ContentRegistries;

  private readonly heightSampler: TerrainHeightSamplerImpl;
  private readonly camera: DioramaCamera3D;
  private readonly fieldTexture: WorldFieldTexture;
  private readonly uniforms: LightingUniforms;

  private readonly scene: THREE.Scene;
  private readonly surfaceGroup: THREE.Group;
  private readonly cavernGroup: THREE.Group;
  private readonly vfxGroup: THREE.Group;
  private readonly overlayGroup: THREE.Group;

  private readonly terrainChunks: TerrainChunkManager;
  private readonly cavernMesh: CavernMeshBuilder;
  private readonly waterSystem: WaterSystem3D;
  private readonly fogSystem: VolumetricFogSystem;
  private readonly skyAndLighting: SkyAndLightingSystem;
  private readonly overlays: WorldOverlaySystem;
  private readonly entityLayer: IEntityAndVfxLayer;

  private webglRenderer: THREE.WebGLRenderer | null = null;
  private composer: EffectComposer | null = null;
  private bloomEffect: BloomEffect | null = null;
  private postProcessingEnabled = false;
  private contextLost = false;
  private headlessFallback = false;

  private cssWidth = 1280;
  private cssHeight = 800;
  private backingWidth = 1280;
  private backingHeight = 800;
  private qualityTier: QualityTier = 'desktop-rich';
  private renderQuality: RenderQualityPreset = 'high';
  private isCompactViewport = false;
  private appliedEntityTier: QualityTier = 'desktop-rich';
  private appliedEntityQuality: RenderQualityPreset = 'high';

  private timeSec = 0;
  private shakeStrength = 0;
  private smoothedFps = 60;
  private smoothedFrameMs = 16.6;
  private lastDrawCalls = 0;
  private lastTriangles = 0;
  private lastActiveLayer: WorldLayer = 0;
  private worldStaticSynced = false;
  private syncedWorldWidth = 0;
  private syncedWorldHeight = 0;
  private disposed = false;

  private readonly queuedEvents: SimEvent[] = [];
  private readonly targetPosScratch = new THREE.Vector3();

  private readonly onContextLost = (ev: Event): void => {
    ev.preventDefault();
    this.contextLost = true;
  };

  private readonly onContextRestored = (): void => {
    this.contextLost = false;
    this.fieldTexture.invalidate();
    this.terrainChunks.invalidateAll();
    this.cavernMesh.invalidate();
    this.waterSystem.invalidate();
    this.worldStaticSynced = false;
    this.rebuildPostProcessing();
  };

  constructor(canvas: HTMLCanvasElement, content: ContentRegistries) {
    this.canvas = canvas;
    this.content = content;

    this.heightSampler = new TerrainHeightSamplerImpl();
    this.camera = new DioramaCamera3D(this.heightSampler, 80, 80, 40, 40.35);
    this.fieldTexture = new WorldFieldTexture();

    this.uniforms = {
      uTime: { value: 0 },
      uWindDir: { value: new THREE.Vector2(0.8, 0.4) },
      uWindSpeed: { value: 0.2 },
      uRainIntensity: { value: 0 },
      uFrostIntensity: { value: 0 },
      uLightningFlash: { value: 0 },
      uNightFactor: { value: 0 },
      uTideHeight: { value: 0 },
      uWorldSize: { value: new THREE.Vector2(80, 80) },
      uFieldTex: { value: this.fieldTexture.fieldTex },
      uLightmapTex: { value: this.fieldTexture.lightmapTex },
      uFogColor: { value: new THREE.Color('#2f3d56') },
      uSunDir: { value: new THREE.Vector3(-0.4, 0.74, 0.54).normalize() },
      uSunColor: { value: new THREE.Color('#ffe4b5') },
      uCavernBlend: { value: 0 },
    };

    // Scene Graph Hierarchy
    this.scene = new THREE.Scene();
    this.surfaceGroup = new THREE.Group();
    this.surfaceGroup.name = 'SurfaceWorldGroup';
    this.cavernGroup = new THREE.Group();
    this.cavernGroup.name = 'CavernWorldGroup';
    this.cavernGroup.visible = false;
    this.vfxGroup = new THREE.Group();
    this.vfxGroup.name = 'VfxGroup';
    this.overlayGroup = new THREE.Group();
    this.overlayGroup.name = 'OverlayGroup';

    this.scene.add(this.surfaceGroup);
    this.scene.add(this.cavernGroup);
    this.scene.add(this.vfxGroup);
    this.scene.add(this.overlayGroup);

    // World Subsystems
    this.terrainChunks = new TerrainChunkManager(this.uniforms, this.heightSampler);
    this.surfaceGroup.add(this.terrainChunks.group);

    this.waterSystem = new WaterSystem3D(
      this.uniforms,
      this.terrainChunks.elevTex,
      this.heightSampler,
    );
    this.surfaceGroup.add(this.waterSystem.group);

    this.fogSystem = new VolumetricFogSystem(this.uniforms, this.terrainChunks.elevTex);
    this.surfaceGroup.add(this.fogSystem.group);

    this.cavernMesh = new CavernMeshBuilder(this.uniforms, this.heightSampler);
    this.cavernGroup.add(this.cavernMesh.group);

    this.skyAndLighting = new SkyAndLightingSystem(
      this.scene,
      this.uniforms,
      this.heightSampler,
    );

    this.overlays = new WorldOverlaySystem(this.overlayGroup, this.heightSampler, this.content);

    // Initialize WebGL2 Renderer (gracefully degrades to headless no-op on non-WebGL mock canvases)
    this.initWebGLRenderer();

    // Mount peer EntityAndVfxLayer via frozen SceneContext3D contract
    this.entityLayer = new EntityAndVfxLayer(this.content);
    if (this.webglRenderer) {
      const ctx: SceneContext3D = {
        scene: this.scene,
        camera: this.camera.getThreeCamera(),
        renderer: this.webglRenderer,
        surfaceGroup: this.surfaceGroup,
        cavernGroup: this.cavernGroup,
        vfxGroup: this.vfxGroup,
        overlayGroup: this.overlayGroup,
        uniforms: this.uniforms,
        heightSampler: this.heightSampler,
        qualityTier: this.qualityTier,
        renderQuality: this.renderQuality,
      };
      this.entityLayer.init(ctx);
    }

    if (typeof this.canvas.addEventListener === 'function') {
      this.canvas.addEventListener('webglcontextlost', this.onContextLost, false);
      this.canvas.addEventListener('webglcontextrestored', this.onContextRestored, false);
    }
  }

  private initWebGLRenderer(): void {
    try {
      const hasGetContext = typeof this.canvas.getContext === 'function';
      if (!hasGetContext) {
        this.headlessFallback = true;
        return;
      }

      // Check real WebGL capability cleanly before Three constructs (avoids noisy mock canvas errors)
      const glProbe =
        this.canvas.getContext('webgl2', {
          antialias: false,
          powerPreference: 'high-performance',
          alpha: false,
          depth: true,
          stencil: false,
        }) ??
        this.canvas.getContext('webgl', {
          antialias: false,
          powerPreference: 'high-performance',
          alpha: false,
          depth: true,
          stencil: false,
        });

      if (!glProbe || typeof (glProbe as WebGLRenderingContext).getShaderPrecisionFormat !== 'function') {
        this.headlessFallback = true;
        return;
      }

      const renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        context: glProbe as WebGLRenderingContext,
        antialias: false,
        powerPreference: 'high-performance',
        alpha: false,
        depth: true,
        stencil: false,
      });

      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFShadowMap;
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.toneMappingExposure = 1.04;
      renderer.info.autoReset = false;

      this.webglRenderer = renderer;
      this.rebuildPostProcessing();
    } catch {
      this.webglRenderer = null;
      this.headlessFallback = true;
    }
  }

  private shouldUseMobileDrawBudget(): boolean {
    return (
      this.isCompactViewport ||
      this.qualityTier === 'mobile-crisp' ||
      this.renderQuality === 'battery'
    );
  }

  private syncEffectiveQualitySubsystems(): void {
    const mobileBudget = this.shouldUseMobileDrawBudget();
    const effQuality: RenderQualityPreset =
      this.renderQuality === 'battery'
        ? 'battery'
        : mobileBudget
          ? 'balanced'
          : this.renderQuality;
    const effTier: QualityTier = mobileBudget ? 'mobile-crisp' : this.qualityTier;

    this.skyAndLighting.setQuality(effQuality);

    if (
      !this.headlessFallback &&
      (effTier !== this.appliedEntityTier || effQuality !== this.appliedEntityQuality)
    ) {
      this.appliedEntityTier = effTier;
      this.appliedEntityQuality = effQuality;
      this.entityLayer.setQuality(effTier, effQuality);
    }
  }

  private rebuildPostProcessing(): void {
    this.disposeComposer();
    const renderer = this.webglRenderer;
    if (!renderer) return;

    // On mobile/compact viewports or battery preset, direct WebGL2 render with built-in AgX
    // saves ~14-17 full-screen composer blits & ~14 MB VRAM, keeping mobile strictly <= 55 DC!
    const wantComposer = !this.shouldUseMobileDrawBudget();
    if (!wantComposer) {
      renderer.toneMapping = THREE.AgXToneMapping;
      this.postProcessingEnabled = false;
      return;
    }

    try {
      const isWebGL2 = renderer.capabilities.isWebGL2;
      const msaaSamples =
        isWebGL2 && (this.renderQuality === 'ultra' || this.renderQuality === 'high') ? 4 : 0;

      const composer = new EffectComposer(renderer, {
        depthBuffer: true,
        stencilBuffer: false,
        multisampling: msaaSamples,
        frameBufferType: THREE.HalfFloatType,
      });

      const renderPass = new RenderPass(this.scene, this.camera.getThreeCamera());
      composer.addPass(renderPass);

      const bloom = new BloomEffect({
        mipmapBlur: true,
        levels: this.renderQuality === 'balanced' ? 4 : 5,
        luminanceThreshold: 0.92,
        luminanceSmoothing: 0.14,
        intensity: 0.56,
        radius: 0.72,
      });
      const vignette = new VignetteEffect({
        offset: 0.34,
        darkness: 0.42,
      });
      const toneMapping = new ToneMappingEffect({
        mode: ToneMappingMode.AGX,
      });

      // Single merged EffectPass (Kawase Bloom + Vignette + AgX Tone Mapping)
      const effectPass = new EffectPass(
        this.camera.getThreeCamera(),
        bloom,
        vignette,
        toneMapping,
      );
      composer.addPass(effectPass);

      composer.setSize(this.backingWidth, this.backingHeight, false);
      renderer.toneMapping = THREE.NoToneMapping;

      this.composer = composer;
      this.bloomEffect = bloom;
      this.postProcessingEnabled = true;
    } catch {
      // Graceful fallback to direct WebGL render with built-in AgX tone mapping
      this.disposeComposer();
      renderer.toneMapping = THREE.AgXToneMapping;
      this.postProcessingEnabled = false;
    }
  }

  private disposeComposer(): void {
    if (this.composer) {
      this.composer.dispose();
      this.composer = null;
    }
    this.bloomEffect = null;
    this.postProcessingEnabled = false;
  }

  public getCamera(): DioramaCamera3D {
    return this.camera;
  }

  public setTitleShowcaseMode(active: boolean): void {
    this.camera.setTitleShowcaseMode(active);
  }

  public orbitYawBy(deltaRad: number): void {
    this.camera.orbitYawBy(deltaRad);
  }

  public resetOrbit(): void {
    this.camera.resetOrbit();
  }

  public transitionToLayer(layer: WorldLayer, portalPos?: { wx: number; wy: number }): void {
    this.camera.transitionToLayer(layer, portalPos);
  }

  public projectWorldToScreen(
    wx: number,
    wy: number,
    wz: number,
    out: ProjectedScreenPoint,
  ): void {
    this.camera.projectWorldToScreen(wx, wy, wz, out);
  }

  public resize(
    profile: ViewportProfile,
    qualityTier: QualityTier,
    renderQuality?: RenderQualityPreset,
  ): void {
    this.cssWidth = Math.max(1, Math.round(profile.cssWidth));
    this.cssHeight = Math.max(1, Math.round(profile.cssHeight));
    const prevMobileBudget = this.shouldUseMobileDrawBudget();
    this.qualityTier = qualityTier;
    this.isCompactViewport = profile.isCompact;

    const nextPreset = renderQuality ?? qualityTierToDefaultPreset(qualityTier);
    const presetChanged =
      nextPreset !== this.renderQuality || prevMobileBudget !== this.shouldUseMobileDrawBudget();
    this.renderQuality = nextPreset;

    const maxPixels =
      this.shouldUseMobileDrawBudget()
        ? MAX_BACKING_PIXELS_MOBILE
        : MAX_BACKING_PIXELS_DESKTOP;

    const dprCap =
      nextPreset === 'battery'
        ? 1.0
        : qualityTier === 'mobile-crisp'
          ? Math.min(2.0, profile.effectiveDpr)
          : Math.min(2.0, profile.effectiveDpr);

    let bufW = Math.max(
      1,
      Math.round(
        profile.canvasWidth
          ? Math.min(profile.canvasWidth, this.cssWidth * dprCap)
          : this.cssWidth * dprCap,
      ),
    );
    let bufH = Math.max(
      1,
      Math.round(
        profile.canvasHeight
          ? Math.min(profile.canvasHeight, this.cssHeight * dprCap)
          : this.cssHeight * dprCap,
      ),
    );

    const maxEdge = Math.max(bufW, bufH);
    if (maxEdge > MAX_BACKING_EDGE) {
      const s = MAX_BACKING_EDGE / maxEdge;
      bufW = Math.max(1, Math.round(bufW * s));
      bufH = Math.max(1, Math.round(bufH * s));
    }
    const pixels = bufW * bufH;
    if (pixels > maxPixels) {
      const s = Math.sqrt(maxPixels / pixels);
      bufW = Math.max(1, Math.round(bufW * s));
      bufH = Math.max(1, Math.round(bufH * s));
    }

    this.backingWidth = bufW;
    this.backingHeight = bufH;

    if (this.webglRenderer) {
      this.webglRenderer.setPixelRatio(1);
      this.webglRenderer.setSize(bufW, bufH, false);
    } else {
      if (this.canvas.width !== bufW) this.canvas.width = bufW;
      if (this.canvas.height !== bufH) this.canvas.height = bufH;
    }

    this.camera.resize(this.cssWidth, this.cssHeight, profile.isCompact);
    this.syncEffectiveQualitySubsystems();

    if (presetChanged) {
      this.rebuildPostProcessing();
    } else if (this.composer) {
      this.composer.setSize(bufW, bufH, false);
    }
  }

  public setWorldBounds(width: number, height: number, homeX: number, homeY: number): void {
    this.camera.setWorldBounds(width, height, homeX, homeY);
    this.uniforms.uWorldSize.value.set(width, height);
    this.invalidateAllChunks();
  }

  public invalidateAllChunks(): void {
    this.fieldTexture.invalidate();
    this.terrainChunks.invalidateAll();
    this.cavernMesh.invalidate();
    this.waterSystem.invalidate();
    this.worldStaticSynced = false;
  }

  public consumeEvents(events: readonly SimEvent[]): void {
    if (this.disposed || events.length === 0) return;

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (this.queuedEvents.length < 2048) {
        this.queuedEvents.push(ev);
      }

      switch (ev.type) {
        case 'tile:changed': {
          const p = ev.payload as { tx: number; ty: number; layer?: WorldLayer };
          if ((p.layer ?? 0) === 0) {
            this.terrainChunks.markTileDirty(p.tx, p.ty);
          }
          break;
        }
        case 'building:placed':
        case 'building:salvaged': {
          const p = ev.payload as { tx: number; ty: number; layer?: WorldLayer };
          if ((p.layer ?? 0) === 0) {
            this.terrainChunks.markTileDirty(p.tx, p.ty);
          }
          break;
        }
        case 'weather:lightning': {
          const p = ev.payload as { intensity: number };
          this.skyAndLighting.triggerLightningFlash(p.intensity);
          this.shakeStrength = Math.max(this.shakeStrength, 0.14 * clamp(p.intensity, 0.5, 1.0));
          break;
        }
        case 'cavern:layerChanged': {
          const p = ev.payload as { layer: WorldLayer; focusX: number; focusY: number };
          this.camera.transitionToLayer(p.layer, { wx: p.focusX, wy: p.focusY });
          break;
        }
        case 'building:damaged': {
          const p = ev.payload as { defId: string; ruined: boolean };
          if (p.defId === 'cabin_hearth' || p.ruined) {
            this.shakeStrength = Math.max(
              this.shakeStrength,
              p.defId === 'cabin_hearth' ? 0.28 : 0.15,
            );
          }
          break;
        }
        case 'combat:bossSpawned':
          this.shakeStrength = Math.max(this.shakeStrength, 0.25);
          break;
        case 'lighthouse:lit':
          this.shakeStrength = Math.max(this.shakeStrength, 0.32);
          break;
      }
    }
  }

  public render(
    snapshot: WorldSnapshot,
    alpha: number,
    overlay: RenderOverlayState,
    dtSeconds: number,
  ): void {
    if (this.disposed) return;

    const frameStart = typeof performance !== 'undefined' ? performance.now() : 0;
    const dt = clamp(Number.isFinite(dtSeconds) ? dtSeconds : 1 / 60, 0, 0.1);
    this.timeSec += dt;

    // Bind live height/cavern SoA references
    this.heightSampler.bind(snapshot.grid, snapshot.cavern);
    this.heightSampler.setTideHeight(snapshot.weather.tideHeight);
    this.camera.setReducedMotion(overlay.reducedMotion);

    // Keep quality preset synced if changed via overlay state
    const desiredQuality = overlay.renderQuality ?? qualityTierToDefaultPreset(overlay.qualityTier);
    if (desiredQuality !== this.renderQuality || overlay.qualityTier !== this.qualityTier) {
      this.qualityTier = overlay.qualityTier;
      this.renderQuality = desiredQuality;
      this.syncEffectiveQualitySubsystems();
      this.rebuildPostProcessing();
    }

    // Keep camera cutaway layer synced if changed externally (save load / debug bridge)
    if (overlay.activeLayer !== this.camera.getActiveLayer()) {
      this.camera.transitionToLayer(overlay.activeLayer);
    }

    // Smooth camera shake decay (world-meter amplitude, disabled on reducedMotion)
    if (this.shakeStrength > 0.004) {
      if (!overlay.reducedMotion) {
        this.camera.setShakeOffset(
          Math.sin(this.timeSec * 54) * this.shakeStrength,
          Math.cos(this.timeSec * 47) * this.shakeStrength * 0.45,
          Math.cos(this.timeSec * 61) * this.shakeStrength,
        );
      } else {
        this.camera.setShakeOffset(0, 0, 0);
      }
      this.shakeStrength *= Math.exp(-dt * 11);
    } else {
      this.shakeStrength = 0;
      this.camera.setShakeOffset(0, 0, 0);
    }

    // Update DioramaCamera3D (entity follow, focus, fling, title orbit, 0.55s cutaway dive)
    const followPos = this.resolveFollowPosition(snapshot, alpha);
    this.camera.update(dt, followPos);

    const activeLayer = this.camera.getActiveLayer();
    const layerBlend = this.camera.getLayerBlend();
    this.lastActiveLayer = activeLayer;

    // Expose live Title Showcase state cleanly on surfaceGroup.userData for peer EntityAndVfxLayer
    this.surfaceGroup.userData.titleShowcase = this.camera.isTitleShowcaseMode();

    // Toggle Surface vs Cavern groups cleanly (zero surface draw calls when inside cavern & vice versa!)
    this.surfaceGroup.visible = layerBlend < 0.985;
    this.cavernGroup.visible = layerBlend > 0.015;

    // Pass 0: GPU Field & 200+ Dynamic Lightmap DataTextures
    const lightLayer: WorldLayer = layerBlend >= 0.5 ? 1 : 0;
    this.fieldTexture.sync(snapshot, lightLayer, this.timeSec, dt, overlay.reducedMotion);

    // Sync Terrain Chunks, Water, Caverns & Fog
    this.terrainChunks.sync(snapshot.grid);
    this.waterSystem.sync(snapshot.grid, snapshot.waterfalls);
    this.fogSystem.update(snapshot, dt, this.shouldUseMobileDrawBudget());
    if (this.cavernGroup.visible) {
      this.cavernMesh.sync(snapshot.cavern);
    }

    // Update Sky Dome, Sun/Moon Shadow Camera, Weather Lighting & <=6 Pooled PointLights
    const camPos = this.camera.getThreeCamera().position;
    this.camera.getTargetWorldPosition(this.targetPosScratch);
    const { bloomBoost } = this.skyAndLighting.update(
      this.scene,
      snapshot,
      this.uniforms,
      this.waterSystem.oceanExtra,
      camPos,
      this.targetPosScratch,
      lightLayer,
      layerBlend,
      this.timeSec,
      dt,
      overlay.reducedMotion,
    );

    if (this.bloomEffect) {
      this.bloomEffect.intensity = lerp(0.38, 0.82, clamp(bloomBoost, 0, 1));
    }

    // Sync interactive terrain-conforming 3D Overlays & Edge Indicators
    this.overlays.update(
      snapshot,
      overlay,
      this.camera,
      this.timeSec,
      this.cssWidth,
      this.cssHeight,
    );

    // Sync peer EntityAndVfxLayer (buildings, flora, villagers, pets, wildlife, enemies, weather VFX)
    if (!this.headlessFallback) {
      const worldDimsChanged =
        snapshot.grid.width !== this.syncedWorldWidth ||
        snapshot.grid.height !== this.syncedWorldHeight;
      if (!this.worldStaticSynced || worldDimsChanged) {
        this.entityLayer.syncWorldStatic(snapshot);
        this.worldStaticSynced = true;
        this.syncedWorldWidth = snapshot.grid.width;
        this.syncedWorldHeight = snapshot.grid.height;
      }

      if (this.queuedEvents.length > 0) {
        this.entityLayer.consumeEvents(this.queuedEvents, snapshot);
        this.queuedEvents.length = 0;
      }

      this.entityLayer.update(snapshot, alpha, overlay, dt);
    } else {
      this.queuedEvents.length = 0;
    }

    // Execute WebGL2 Render + Post-Processing Pass
    if (this.webglRenderer && !this.contextLost) {
      this.webglRenderer.info.reset();
      if (this.postProcessingEnabled && this.composer) {
        try {
          this.composer.render(dt);
        } catch {
          // Automatic clean fallback if postprocessing fails on software WebGL
          this.disposeComposer();
          this.webglRenderer.toneMapping = THREE.AgXToneMapping;
          this.webglRenderer.render(this.scene, this.camera.getThreeCamera());
        }
      } else {
        this.webglRenderer.render(this.scene, this.camera.getThreeCamera());
      }
      this.lastDrawCalls = this.webglRenderer.info.render.calls;
      this.lastTriangles = this.webglRenderer.info.render.triangles;
    }

    // Live Perf Telemetry Smoothing
    if (dt > 0.0005) {
      const instFps = clamp(1 / dt, 1, 240);
      this.smoothedFps = this.smoothedFps * 0.9 + instFps * 0.1;
    }
    if (typeof performance !== 'undefined') {
      const elapsed = performance.now() - frameStart;
      this.smoothedFrameMs = this.smoothedFrameMs * 0.88 + elapsed * 0.12;
    }
  }

  private resolveFollowPosition(
    snapshot: WorldSnapshot,
    alpha: number,
  ): { x: number; y: number } | null {
    const target = this.camera.getFollowTarget();
    if (!target) return null;

    if (target.kind === 'villager') {
      const v = snapshot.villagers.get(target.entityId);
      if (v) {
        return { x: lerp(v.prevX, v.x, alpha), y: lerp(v.prevY, v.y, alpha) };
      }
    } else if (target.kind === 'pet') {
      for (const pet of snapshot.pets.values()) {
        if (pet.id === target.entityId && pet.adopted) {
          return { x: lerp(pet.prevX, pet.x, alpha), y: lerp(pet.prevY, pet.y, alpha) };
        }
      }
    }
    return null;
  }

  public hitTestEdgeIndicator(sx: number, sy: number): { wx: number; wy: number } | null {
    return this.overlays.hitTestEdgeIndicator(sx, sy);
  }

  private estimateVramMb(): number {
    // Scene geometry + world DataTextures + shadow map + active composer HDR targets
    const worldBytes =
      this.terrainChunks.getVramBytes() +
      this.cavernMesh.getVramBytes() +
      this.waterSystem.getVramBytes() +
      this.fogSystem.getVramBytes() +
      128 * 128 * 4 * 2 + // fieldTex + lightmapTex
      this.skyAndLighting.getShadowMapVramBytes();

    const entityEstimateBytes = this.webglRenderer
      ? this.webglRenderer.info.memory.geometries * 28_000 +
        this.webglRenderer.info.memory.textures * 120_000
      : 0;

    // Conservative scene VRAM estimate (excluding browser swapchain)
    const composerBytes = this.postProcessingEnabled
      ? this.backingWidth * this.backingHeight * 8 * 2 // HalfFloat ping-pong
      : 0;

    const totalMb = (worldBytes + entityEstimateBytes + composerBytes) / (1024 * 1024);
    return Number(totalMb.toFixed(1));
  }

  public getPerfStats(): GameRenderer3DPerfStats {
    return {
      fps: Math.round(this.smoothedFps),
      frameMs: Number(this.smoothedFrameMs.toFixed(2)),
      drawCalls: this.lastDrawCalls,
      triangles: this.lastTriangles,
      vramEstimateMb: this.estimateVramMb(),
      activeLayer: this.lastActiveLayer,
      chunksResident: this.terrainChunks.getResidentCount(),
      chunksRebuiltLastFrame: this.terrainChunks.getLastFrameRebuiltCount(),
      quality: this.renderQuality,
    };
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    if (typeof this.canvas.removeEventListener === 'function') {
      this.canvas.removeEventListener('webglcontextlost', this.onContextLost, false);
      this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored, false);
    }

    this.queuedEvents.length = 0;
    this.entityLayer.dispose();
    this.overlays.dispose();
    this.terrainChunks.dispose();
    this.cavernMesh.dispose();
    this.waterSystem.dispose();
    this.fogSystem.dispose();
    this.skyAndLighting.dispose();
    this.fieldTexture.dispose();
    this.disposeComposer();

    if (this.webglRenderer) {
      this.webglRenderer.dispose();
      this.webglRenderer = null;
    }
  }
}

export { GameRenderer3D as GameRenderer };

export function createGameRenderer3D(
  canvas: HTMLCanvasElement,
  content: ContentRegistries,
): GameRenderer3D {
  return new GameRenderer3D(canvas, content);
}
