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
import type {
  PerformanceMode,
  RenderQualityPreset,
  TileCoord,
  WorldLayer,
} from '../core/types.ts';
import {
  DEFAULT_ACCESSIBILITY_PREFS,
  type AccessibilityVisualConfig,
  type GovernorTelemetry,
  type IGameRenderer3D,
  type ProjectedScreenPoint,
  type QualityBudget,
  type QualityTier,
  type RenderOverlayState,
  type RenderPerfStats,
  type ViewportMetrics,
  type ViewportProfile,
} from '../platform/types.ts';
import type { WorldSnapshot } from '../sim/types.ts';
import { AdaptivePerfGovernor, getBloomMipLevels } from './adaptiveGovernor.ts';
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
const MAX_BACKING_PIXELS = 8_500_000;

export interface GameRenderer3DPerfStats extends RenderPerfStats {
  readonly quality: RenderQualityPreset;
  readonly governorRung: number;
  readonly performanceMode: PerformanceMode;
}

function qualityTierToDefaultPreset(tier: QualityTier): RenderQualityPreset {
  return tier === 'mobile-crisp' ? 'balanced' : 'high';
}

function isViewportMetrics(
  profile: ViewportMetrics | ViewportProfile,
): profile is ViewportMetrics {
  return 'inlineSize' in profile;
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
  private readonly governor: AdaptivePerfGovernor;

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
  private lastComposerSig = '';
  private contextLost = false;
  private headlessFallback = false;

  private cssWidth = 1280;
  private cssHeight = 800;
  private rawDpr = 1;
  private requestedMaxCanvasW = 0;
  private requestedMaxCanvasH = 0;
  private backingWidth = 1280;
  private backingHeight = 800;
  private qualityTier: QualityTier = 'desktop-rich';
  private renderQuality: RenderQualityPreset = 'high';
  private currentBudget: QualityBudget;
  private appliedEntityTier: QualityTier = 'desktop-rich';
  private appliedEntityQuality: RenderQualityPreset = 'high';

  private hasExplicitA11yConfig = false;
  private a11yConfig: AccessibilityVisualConfig = {
    reducedMotion: DEFAULT_ACCESSIBILITY_PREFS.reducedMotion,
    screenShake: DEFAULT_ACCESSIBILITY_PREFS.screenShake,
    reduceFlashes: DEFAULT_ACCESSIBILITY_PREFS.reduceFlashes,
    colorVisionMode: DEFAULT_ACCESSIBILITY_PREFS.colorVisionMode,
    highContrast: DEFAULT_ACCESSIBILITY_PREFS.highContrast,
  };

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

  private readonly onVisibilityChange = (): void => {
    this.governor.interrupt();
  };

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
    this.governor = new AdaptivePerfGovernor({ initialMode: 'auto' });
    this.currentBudget = this.governor.getBudget();

    this.uniforms = {
      uTime: { value: 0 },
      uWindDir: { value: new THREE.Vector2(0.8, 0.4) },
      uWindSpeed: { value: 0.2 },
      uRainIntensity: { value: 0 },
      uFrostIntensity: { value: 0 },
      uLightningFlash: { value: 0 },
      uReduceFlashes: { value: 0 },
      uReducedMotion: { value: 0 },
      uNightFactor: { value: 0 },
      uTideHeight: { value: 0 },
      uWorldSize: { value: new THREE.Vector2(80, 80) },
      uFieldTex: { value: this.fieldTexture.fieldTex },
      uLightmapTex: { value: this.fieldTexture.lightmapTex },
      uChemTex: { value: this.fieldTexture.chemTex },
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
      this.entityLayer.applyQualityBudget?.(this.currentBudget);
    }

    this.skyAndLighting.applyQualityBudget(this.currentBudget);

    if (typeof this.canvas.addEventListener === 'function') {
      this.canvas.addEventListener('webglcontextlost', this.onContextLost, false);
      this.canvas.addEventListener('webglcontextrestored', this.onContextRestored, false);
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', this.onVisibilityChange, false);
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

  private getComposerSignature(budget: QualityBudget): string {
    return `${budget.bloomMode}:${getBloomMipLevels(budget)}:${budget.msaaSamples}`;
  }

  private updateBackingBufferSize(): void {
    const budgetDpr = Math.min(this.rawDpr, this.currentBudget.dprCap);
    const effDpr = Math.max(0.5, budgetDpr);

    let bufW = Math.max(1, Math.round(this.cssWidth * effDpr));
    let bufH = Math.max(1, Math.round(this.cssHeight * effDpr));

    if (this.requestedMaxCanvasW > 0) {
      bufW = Math.min(bufW, this.requestedMaxCanvasW);
    }
    if (this.requestedMaxCanvasH > 0) {
      bufH = Math.min(bufH, this.requestedMaxCanvasH);
    }

    const maxEdge = Math.max(bufW, bufH);
    if (maxEdge > MAX_BACKING_EDGE) {
      const s = MAX_BACKING_EDGE / maxEdge;
      bufW = Math.max(1, Math.round(bufW * s));
      bufH = Math.max(1, Math.round(bufH * s));
    }
    const pixels = bufW * bufH;
    if (pixels > MAX_BACKING_PIXELS) {
      const s = Math.sqrt(MAX_BACKING_PIXELS / pixels);
      bufW = Math.max(1, Math.floor(bufW * s));
      bufH = Math.max(1, Math.floor(bufH * s));
    }

    const sizeChanged = bufW !== this.backingWidth || bufH !== this.backingHeight;
    this.backingWidth = bufW;
    this.backingHeight = bufH;

    const actualDpr = bufW / Math.max(1, this.cssWidth);
    this.governor.setEffectiveDpr(actualDpr);

    if (this.webglRenderer) {
      if (sizeChanged) {
        this.webglRenderer.setPixelRatio(1);
        this.webglRenderer.setSize(bufW, bufH, false);
      }
    } else {
      if (this.canvas.width !== bufW) this.canvas.width = bufW;
      if (this.canvas.height !== bufH) this.canvas.height = bufH;
    }

    if (this.composer && sizeChanged) {
      this.composer.setSize(bufW, bufH, false);
    }
  }

  private syncLegacyQualitySubsystems(): void {
    if (
      !this.headlessFallback &&
      (this.qualityTier !== this.appliedEntityTier ||
        this.renderQuality !== this.appliedEntityQuality)
    ) {
      this.appliedEntityTier = this.qualityTier;
      this.appliedEntityQuality = this.renderQuality;
      this.entityLayer.setQuality(this.qualityTier, this.renderQuality);
    }
  }

  private rebuildPostProcessing(): void {
    this.disposeComposer();
    const renderer = this.webglRenderer;
    if (!renderer) return;

    const budget = this.currentBudget;
    this.lastComposerSig = this.getComposerSignature(budget);

    // Closed-loop governor decides bloom & MSAA purely by live frame budget (never compact-screen guessing!)
    if (budget.bloomMode === 'off') {
      renderer.toneMapping = THREE.AgXToneMapping;
      this.postProcessingEnabled = false;
      return;
    }

    try {
      const isWebGL2 = renderer.capabilities.isWebGL2;
      const msaaSamples = isWebGL2 ? budget.msaaSamples : 0;
      const mipLevels = Math.max(3, getBloomMipLevels(budget));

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
        levels: mipLevels,
        luminanceThreshold: 0.92,
        luminanceSmoothing: 0.14,
        intensity: 0.56,
        radius: budget.bloomMode === 'full' ? 0.72 : 0.62,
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

  public getUniforms(): Readonly<LightingUniforms> {
    return this.uniforms;
  }

  public getGovernor(): AdaptivePerfGovernor {
    return this.governor;
  }

  public getGovernorTelemetry(): GovernorTelemetry {
    return this.governor.getTelemetry();
  }

  public getWaterSyncStats(): { syncedWaterVersion: number; freshwaterRebuilds: number } {
    return {
      syncedWaterVersion: this.waterSystem.getSyncedWaterVersion(),
      freshwaterRebuilds: this.waterSystem.getFreshwaterRebuildCount(),
    };
  }

  public getReticleState(): { tile: TileCoord | null; layer: WorldLayer; active: boolean } {
    return this.overlays.getReticleState();
  }

  public applyQualityBudget(budget: QualityBudget): void {
    this.currentBudget = budget;
    this.skyAndLighting.applyQualityBudget(budget);
    this.updateBackingBufferSize();

    const nextSig = this.getComposerSignature(budget);
    if (this.webglRenderer && nextSig !== this.lastComposerSig) {
      this.rebuildPostProcessing();
    }

    this.entityLayer.applyQualityBudget?.(budget);
  }

  public setPerformanceMode(mode: PerformanceMode): void {
    const budget = this.governor.setMode(mode);
    this.applyQualityBudget(budget);
  }

  public setReticleTile(tile: TileCoord | null, layer?: WorldLayer, active?: boolean): void;
  public setReticleTile(tx: number, ty: number, layer?: WorldLayer, active?: boolean): void;
  public setReticleTile(
    tileOrTx: TileCoord | null | number,
    tyOrLayer?: number | WorldLayer,
    layerOrActive?: WorldLayer | boolean,
    activeArg?: boolean,
  ): void {
    if (typeof tileOrTx === 'number') {
      const tx = tileOrTx;
      const ty = typeof tyOrLayer === 'number' ? tyOrLayer : 0;
      const layer: WorldLayer =
        layerOrActive === 0 || layerOrActive === 1
          ? layerOrActive
          : this.camera.getActiveLayer();
      const active =
        typeof activeArg === 'boolean'
          ? activeArg
          : typeof layerOrActive === 'boolean'
            ? layerOrActive
            : true;
      this.overlays.setReticleTile({ tx, ty }, layer, active);
      return;
    }

    const layer: WorldLayer =
      tyOrLayer === 0 || tyOrLayer === 1 ? tyOrLayer : this.camera.getActiveLayer();
    const active =
      typeof layerOrActive === 'boolean' ? layerOrActive : tileOrTx !== null;
    this.overlays.setReticleTile(tileOrTx, layer, active);
  }

  public setAccessibilityVisuals(config: AccessibilityVisualConfig): void {
    this.hasExplicitA11yConfig = true;
    this.a11yConfig = { ...config };
    this.uniforms.uReduceFlashes.value = config.reduceFlashes ? 1 : 0;
    this.uniforms.uReducedMotion.value = config.reducedMotion ? 1 : 0;
    this.camera.setReducedMotion(config.reducedMotion);
    this.camera.setScreenShakeEnabled(config.screenShake && !config.reducedMotion);
    this.overlays.setAccessibilityVisuals(config);
    if (config.reduceFlashes) {
      this.uniforms.uLightningFlash.value = 0;
    }
    if (!config.screenShake || config.reducedMotion) {
      this.shakeStrength = 0;
      this.camera.setShakeOffset(0, 0, 0);
    }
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
    this.governor.interrupt();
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
    profile: ViewportMetrics | ViewportProfile,
    qualityTier?: QualityTier,
    renderQuality?: RenderQualityPreset,
  ): void {
    this.governor.interrupt();

    if (isViewportMetrics(profile)) {
      this.cssWidth = Math.max(1, Math.round(profile.inlineSize));
      this.cssHeight = Math.max(1, Math.round(profile.blockSize));
      this.rawDpr = Math.max(0.5, Number.isFinite(profile.rawDpr) ? profile.rawDpr : 1);
      this.requestedMaxCanvasW = 0;
      this.requestedMaxCanvasH = 0;
    } else {
      this.cssWidth = Math.max(1, Math.round(profile.cssWidth));
      this.cssHeight = Math.max(1, Math.round(profile.cssHeight));
      const dprCandidate = profile.effectiveDpr || profile.dpr || 1;
      this.rawDpr = Math.max(0.5, Number.isFinite(dprCandidate) ? dprCandidate : 1);
      this.requestedMaxCanvasW = profile.canvasWidth > 0 ? Math.round(profile.canvasWidth) : 0;
      this.requestedMaxCanvasH = profile.canvasHeight > 0 ? Math.round(profile.canvasHeight) : 0;
    }

    this.governor.setRawDpr(this.rawDpr);

    if (qualityTier !== undefined) {
      this.qualityTier = qualityTier;
    }
    if (renderQuality !== undefined) {
      this.renderQuality = renderQuality;
    } else if (qualityTier !== undefined) {
      this.renderQuality = qualityTierToDefaultPreset(qualityTier);
    }

    this.camera.resize(profile);
    this.updateBackingBufferSize();
    this.syncLegacyQualitySubsystems();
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
        case 'sandbox:terraformed': {
          const p = ev.payload as { tx: number; ty: number; waterChanged: boolean };
          this.terrainChunks.markRegionDirty(p.tx - 3, p.tx + 3, p.ty - 3, p.ty + 3);
          break;
        }
        case 'weather:lightning': {
          const p = ev.payload as { intensity: number };
          const suppressFlashes =
            this.uniforms.uReduceFlashes.value > 0.5 || this.a11yConfig.reduceFlashes;
          this.skyAndLighting.triggerLightningFlash(p.intensity, suppressFlashes);
          if (this.camera.isScreenShakeEnabled()) {
            this.shakeStrength = Math.max(this.shakeStrength, 0.14 * clamp(p.intensity, 0.5, 1.0));
          }
          break;
        }
        case 'cavern:layerChanged': {
          const p = ev.payload as { layer: WorldLayer; focusX: number; focusY: number };
          this.governor.interrupt();
          this.camera.transitionToLayer(p.layer, { wx: p.focusX, wy: p.focusY });
          break;
        }
        case 'building:damaged': {
          const p = ev.payload as { defId: string; ruined: boolean };
          if (this.camera.isScreenShakeEnabled() && (p.defId === 'cabin_hearth' || p.ruined)) {
            this.shakeStrength = Math.max(
              this.shakeStrength,
              p.defId === 'cabin_hearth' ? 0.28 : 0.15,
            );
          }
          break;
        }
        case 'combat:bossSpawned':
          if (this.camera.isScreenShakeEnabled()) {
            this.shakeStrength = Math.max(this.shakeStrength, 0.25);
          }
          break;
        case 'lighthouse:lit':
          if (this.camera.isScreenShakeEnabled()) {
            this.shakeStrength = Math.max(this.shakeStrength, 0.32);
          }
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
    const rawWallMs = Number.isFinite(dtSeconds) && dtSeconds > 0 ? dtSeconds * 1000 : 16.67;
    const dt = clamp(Number.isFinite(dtSeconds) ? dtSeconds : 1 / 60, 0, 0.1);
    this.timeSec += dt;

    // Bind live height/cavern SoA references
    this.heightSampler.bind(snapshot.grid, snapshot.cavern);
    this.heightSampler.setTideHeight(snapshot.weather.tideHeight);

    // Sync accessibility visual flags (explicit setAccessibilityVisuals or overlay fallback)
    const effectiveReducedMotion = this.hasExplicitA11yConfig
      ? this.a11yConfig.reducedMotion
      : overlay.reducedMotion;
    const effectiveReduceFlashes = this.hasExplicitA11yConfig
      ? this.a11yConfig.reduceFlashes
      : Boolean(overlay.reduceFlashes);
    const effectiveScreenShake =
      (this.hasExplicitA11yConfig ? this.a11yConfig.screenShake : (overlay.screenShake ?? true)) &&
      !effectiveReducedMotion;

    this.uniforms.uReducedMotion.value = effectiveReducedMotion ? 1 : 0;
    this.uniforms.uReduceFlashes.value = effectiveReduceFlashes ? 1 : 0;
    this.camera.setReducedMotion(effectiveReducedMotion);
    this.camera.setScreenShakeEnabled(effectiveScreenShake);

    // Sync PerformanceMode if updated via overlay state
    if (overlay.performanceMode && overlay.performanceMode !== this.governor.getMode()) {
      this.setPerformanceMode(overlay.performanceMode);
    }

    // Keep legacy quality preset synced if changed via overlay state
    const desiredQuality = overlay.renderQuality ?? qualityTierToDefaultPreset(overlay.qualityTier);
    if (desiredQuality !== this.renderQuality || overlay.qualityTier !== this.qualityTier) {
      this.qualityTier = overlay.qualityTier;
      this.renderQuality = desiredQuality;
      this.syncLegacyQualitySubsystems();
    }

    // Keep camera cutaway layer synced if changed externally (save load / debug bridge)
    if (overlay.activeLayer !== this.camera.getActiveLayer()) {
      this.governor.interrupt();
      this.camera.transitionToLayer(overlay.activeLayer);
    }

    // Smooth camera shake decay (world-meter amplitude, disabled on !screenShake or reducedMotion)
    if (this.shakeStrength > 0.004) {
      if (effectiveScreenShake) {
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

    // Pass 0: GPU Field, Chemistry (uChemTex) & 200+ Dynamic Lightmap DataTextures
    const lightLayer: WorldLayer = layerBlend >= 0.5 ? 1 : 0;
    this.fieldTexture.sync(snapshot, lightLayer, this.timeSec, dt, effectiveReducedMotion);

    // Sync Terrain Chunks (incremental dirty 16x16), Water (live waterVersion), Caverns & Fog
    this.terrainChunks.sync(snapshot.grid);
    this.waterSystem.sync(snapshot.grid, snapshot.waterfalls);
    this.fogSystem.update(snapshot, dt, this.currentBudget.rung <= 1);

    // Update Sky Dome, Sun/Moon Shadow Camera, Weather Lighting & <=6 Pooled PointLights
    const camPos = this.camera.getThreeCamera().position;
    this.camera.getTargetWorldPosition(this.targetPosScratch);

    if (this.cavernGroup.visible) {
      this.cavernMesh.sync(snapshot.cavern);
      this.cavernMesh.updateCameraFocus(this.targetPosScratch);
    }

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
      effectiveReducedMotion,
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

    // Live Perf Telemetry Smoothing & Closed-Loop AdaptivePerfGovernor Pacing
    if (dt > 0.0005) {
      const instFps = clamp(1 / dt, 1, 240);
      this.smoothedFps = this.smoothedFps * 0.9 + instFps * 0.1;
    }
    let jsElapsedMs = 0;
    if (typeof performance !== 'undefined') {
      jsElapsedMs = Math.max(0, performance.now() - frameStart);
      this.smoothedFrameMs = this.smoothedFrameMs * 0.88 + jsElapsedMs * 0.12;
    }
    const nextBudget = this.governor.recordFrame(rawWallMs, jsElapsedMs);
    if (nextBudget !== null) {
      this.applyQualityBudget(nextBudget);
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
      128 * 128 * 4 * 3 + // fieldTex + lightmapTex + chemTex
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
      governorRung: this.currentBudget.rung,
      performanceMode: this.governor.getMode(),
    };
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    if (typeof this.canvas.removeEventListener === 'function') {
      this.canvas.removeEventListener('webglcontextlost', this.onContextLost, false);
      this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored, false);
    }
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', this.onVisibilityChange, false);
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
