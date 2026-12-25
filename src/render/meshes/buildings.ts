import * as THREE from 'three';
import type { ContentRegistries } from '../../content/registry.ts';
import type { BuildingId, CropId, RenderQualityPreset, WorldLayer } from '../../core/types.ts';
import type { QualityBudget, QualityTier, RenderOverlayState } from '../../platform/types.ts';
import type { BuildingEntity, WorldSnapshot } from '../../sim/types.ts';
import { TILE_FLAG_PATH } from '../../world/types.ts';
import type { AssetRegistry3D } from '../assetRegistry.ts';
import { evaluateBuildGhostFootprint } from '../terrain/overlays.ts';
import type { SceneContext3D } from '../types.ts';
import {
  buildBatteredRuinGeometry,
  buildCavePortalArchwayGeometry,
  buildLighthouseBeamGeometry,
  buildSawWheelGeometry,
  buildScaffoldingGeometry,
  buildShrinePillarGeometry,
  buildSwingingBellGeometry,
  buildWallConnectorGeometry,
  buildWindChimeClusterGeometry,
  buildWindmillBladesGeometry,
} from './buildingKits.ts';
import {
  DynamicGeometryBatch,
  GeometryBuilder,
  STORY_COLORS,
  createStorybookMaterial,
} from './geometryKit.ts';

interface SawWheelAnchor {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

interface WindmillAnchor {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly phase: number;
}

interface SaltBellAnchor {
  readonly buildingId: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  ringEnergy: number;
}

interface WindChimeAnchor {
  readonly buildingId: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly phase: number;
  chimeEnergy: number;
}

interface ShrinePillarAnchor {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly cleansed: boolean;
  readonly discovered: boolean;
  readonly layer: WorldLayer;
  readonly phase: number;
}

const DUMMY = new THREE.Object3D();
const SCRATCH_COLOR = new THREE.Color();

function buildCrystalLensHaloGeo(): THREE.BufferGeometry {
  const b = new GeometryBuilder();
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    b.addCrystal(Math.cos(a) * 0.42, 1.38, Math.sin(a) * 0.42, 0.06, 0.24, STORY_COLORS.crystalTeal, {
      emissive: 2.8,
      rotY: a,
      rotZ: 0.28,
    });
  }
  return b.build();
}

function buildOverlayRingGeometry(innerR: number, outerR: number, segs = 48): THREE.BufferGeometry {
  const geo = new THREE.RingGeometry(innerR, outerR, segs);
  geo.rotateX(-Math.PI * 0.5);
  return geo;
}

/**
 * Manages ALL 33 3D buildings, 9 shrines, active WildlifeOfferings, sculpted Cave Mouth archways,
 * 8 crops (3 stages), animated mechanical props (saw-wheels, windmills, wind chimes, salt-bells,
 * lighthouse beam, shrine pillars), and translucent 3D Build-Ghost + selection/range overlays!
 *
 * Surface active draw calls: 5–9 total (1 merged arch + 1 merged crops + up to 5 animated props + up to 2 overlay)!
 * Cavern active draw calls: 2–3 total!
 */
export class BuildingsAndShrinesLayer {
  private ctx: SceneContext3D | null = null;
  private readonly assetKit: AssetRegistry3D;
  private readonly content: ContentRegistries;

  private surfaceArchMat: THREE.MeshStandardMaterial | null = null;
  private cavernArchMat: THREE.MeshStandardMaterial | null = null;
  private surfaceCropMat: THREE.MeshStandardMaterial | null = null;
  private cavernCropMat: THREE.MeshStandardMaterial | null = null;
  private pillarMat: THREE.ShaderMaterial | null = null;
  private lighthouseBeamMat: THREE.MeshBasicMaterial | null = null;
  private ghostMat: THREE.MeshStandardMaterial | null = null;
  private ringMat: THREE.MeshBasicMaterial | null = null;

  private surfaceArchBatch: DynamicGeometryBatch | null = null;
  private cavernArchBatch: DynamicGeometryBatch | null = null;
  private surfaceCropBatch: DynamicGeometryBatch | null = null;
  private cavernCropBatch: DynamicGeometryBatch | null = null;

  // Cached modular helper geometries
  private portalDiscoveredGeo: THREE.BufferGeometry | null = null;
  private portalHiddenGeo: THREE.BufferGeometry | null = null;
  private wallConnL1Geo: THREE.BufferGeometry | null = null;
  private wallConnL2Geo: THREE.BufferGeometry | null = null;
  private lensHaloGeo: THREE.BufferGeometry | null = null;
  private readonly ruinGeoCache = new Map<string, THREE.BufferGeometry>();
  private readonly scaffoldGeoCache = new Map<string, THREE.BufferGeometry>();

  // Animated InstancedMesh props
  private sawWheelGeo: THREE.BufferGeometry | null = null;
  private sawWheelMesh: THREE.InstancedMesh | null = null;
  private windmillGeo: THREE.BufferGeometry | null = null;
  private windmillMesh: THREE.InstancedMesh | null = null;
  private bellGeo: THREE.BufferGeometry | null = null;
  private bellMesh: THREE.InstancedMesh | null = null;
  private chimeGeo: THREE.BufferGeometry | null = null;
  private chimeMesh: THREE.InstancedMesh | null = null;
  private pillarGeo: THREE.BufferGeometry | null = null;
  private surfacePillarMesh: THREE.InstancedMesh | null = null;
  private cavernPillarMesh: THREE.InstancedMesh | null = null;
  private lighthouseBeamGeo: THREE.BufferGeometry | null = null;
  private lighthouseBeamMesh: THREE.Mesh | null = null;

  // 3D Overlay (Translucent Build Ghost + Selection/Fog-Push Ring)
  private ghostMesh: THREE.Mesh | null = null;
  private ghostDefId: BuildingId | null = null;
  private ringGeo: THREE.BufferGeometry | null = null;
  private ringMesh: THREE.Mesh | null = null;

  // Tracked animated anchors
  private sawAnchors: SawWheelAnchor[] = [];
  private windmillAnchors: WindmillAnchor[] = [];
  private bellAnchors: SaltBellAnchor[] = [];
  private chimeAnchors: WindChimeAnchor[] = [];
  private shrinePillars: ShrinePillarAnchor[] = [];
  private lighthousePos: [number, number, number] | null = null;

  private lastArchSignature = '';
  private lastCropSignature = '';
  private lastOverrideVersion = -1;
  private windmillAngle = 0;
  private sawAngle = 0;
  private lighthouseAngle = 0;

  constructor(assetKit: AssetRegistry3D, content: ContentRegistries) {
    this.assetKit = assetKit;
    this.content = content;
  }

  init(ctx: SceneContext3D): void {
    this.ctx = ctx;

    this.surfaceArchMat = createStorybookMaterial(ctx.uniforms, {
      roughness: 0.82,
      metalness: 0.06,
      windStrength: 0.35,
      cacheKey: 'arch_surface',
    });
    this.cavernArchMat = createStorybookMaterial(ctx.uniforms, {
      roughness: 0.78,
      metalness: 0.08,
      windStrength: 0.0,
      isCavern: true,
      cacheKey: 'arch_cavern',
    });
    this.surfaceCropMat = createStorybookMaterial(ctx.uniforms, {
      roughness: 0.85,
      metalness: 0.02,
      windStrength: 0.9,
      cacheKey: 'crops_surface',
    });
    this.cavernCropMat = createStorybookMaterial(ctx.uniforms, {
      roughness: 0.8,
      metalness: 0.04,
      windStrength: 0.0,
      isCavern: true,
      cacheKey: 'crops_cavern',
    });

    const castShadows = ctx.renderQuality !== 'battery';

    // Pre-allocated zero-GC dynamic architecture & crop batches
    this.surfaceArchBatch = new DynamicGeometryBatch(78000, 140000, this.surfaceArchMat, {
      castShadow: castShadows,
      receiveShadow: true,
      dynamicUsage: false,
      name: 'SurfaceArchitectureBatch',
    });
    this.cavernArchBatch = new DynamicGeometryBatch(20000, 36000, this.cavernArchMat, {
      castShadow: false,
      receiveShadow: true,
      dynamicUsage: false,
      name: 'CavernArchitectureBatch',
    });
    this.surfaceCropBatch = new DynamicGeometryBatch(32000, 56000, this.surfaceCropMat, {
      castShadow: false,
      receiveShadow: true,
      dynamicUsage: false,
      name: 'SurfaceCropsBatch',
    });
    this.cavernCropBatch = new DynamicGeometryBatch(12000, 22000, this.cavernCropMat, {
      castShadow: false,
      receiveShadow: true,
      dynamicUsage: false,
      name: 'CavernCropsBatch',
    });

    ctx.surfaceGroup.add(this.surfaceArchBatch.mesh);
    ctx.surfaceGroup.add(this.surfaceCropBatch.mesh);
    ctx.cavernGroup.add(this.cavernArchBatch.mesh);
    ctx.cavernGroup.add(this.cavernCropBatch.mesh);

    // Modular cached architectural helper parts
    this.portalDiscoveredGeo = buildCavePortalArchwayGeometry(true);
    this.portalHiddenGeo = buildCavePortalArchwayGeometry(false);
    this.wallConnL1Geo = buildWallConnectorGeometry(1);
    this.wallConnL2Geo = buildWallConnectorGeometry(2);
    this.lensHaloGeo = buildCrystalLensHaloGeo();

    // Animated InstancedMeshes
    this.sawWheelGeo = buildSawWheelGeometry();
    this.sawWheelMesh = new THREE.InstancedMesh(this.sawWheelGeo, this.surfaceArchMat, 32);
    this.sawWheelMesh.name = 'AnimatedSawWheels';
    this.sawWheelMesh.castShadow = castShadows;
    this.sawWheelMesh.count = 0;
    this.sawWheelMesh.visible = false;
    ctx.surfaceGroup.add(this.sawWheelMesh);

    this.windmillGeo = buildWindmillBladesGeometry();
    this.windmillMesh = new THREE.InstancedMesh(this.windmillGeo, this.surfaceArchMat, 32);
    this.windmillMesh.name = 'AnimatedWindmillBlades';
    this.windmillMesh.castShadow = castShadows;
    this.windmillMesh.count = 0;
    this.windmillMesh.visible = false;
    ctx.surfaceGroup.add(this.windmillMesh);

    this.bellGeo = buildSwingingBellGeometry();
    this.bellMesh = new THREE.InstancedMesh(this.bellGeo, this.surfaceArchMat, 32);
    this.bellMesh.name = 'AnimatedSaltBells';
    this.bellMesh.count = 0;
    this.bellMesh.visible = false;
    ctx.surfaceGroup.add(this.bellMesh);

    this.chimeGeo = buildWindChimeClusterGeometry();
    this.chimeMesh = new THREE.InstancedMesh(this.chimeGeo, this.surfaceArchMat, 32);
    this.chimeMesh.name = 'AnimatedWindChimes';
    this.chimeMesh.count = 0;
    this.chimeMesh.visible = false;
    ctx.surfaceGroup.add(this.chimeMesh);

    this.pillarGeo = buildShrinePillarGeometry();
    this.pillarMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.FrontSide,
      toneMapped: false,
      uniforms: {
        uTime: ctx.uniforms.uTime,
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        varying vec3 vColorInst;

        void main() {
          vUv = uv;
          vec4 localPos = vec4(position, 1.0);
          vec3 nrm = normal;
          #ifdef USE_INSTANCING
            localPos = instanceMatrix * localPos;
            nrm = mat3(instanceMatrix) * nrm;
          #endif
          #ifdef USE_INSTANCING_COLOR
            vColorInst = instanceColor;
          #else
            vColorInst = vec3(1.0, 0.85, 0.5);
          #endif
          vec4 worldPos = modelMatrix * localPos;
          vWorldPos = worldPos.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * nrm);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        varying vec3 vColorInst;

        void main() {
          vec3 viewVec = cameraPosition - vWorldPos;
          float camDist = length(viewVec);
          vec3 viewDir = viewVec / max(camDist, 0.001);

          // Silky Fresnel radial edge feathering (eliminates hard cylinder borders!)
          float ndv = max(0.0001, abs(dot(normalize(vWorldNormal), viewDir)));
          float fresnel = pow(ndv, 2.5);

          // Smooth vertical taper: soft base emergence -> gentle dissolution into sky mist
          float h = clamp(vUv.y, 0.0, 1.0);
          float vFade = smoothstep(0.0, 0.14, h) * pow(max(0.0001, 1.0 - h), 2.35);

          // Near-camera safety fade so foreground pillars never slash across camera lens
          float nearFade = smoothstep(6.0, 15.5, camDist);

          // Gentle ascending starlight shimmer bands
          float shimmer = 0.78 + 0.22 * sin(h * 14.0 - uTime * 2.2 + vWorldPos.x * 0.7);
          float alpha = fresnel * vFade * nearFade * shimmer * 0.36;
          if (alpha < 0.004) discard;
          gl_FragColor = vec4(vColorInst * alpha, alpha);
        }
      `,
    });
    this.surfacePillarMesh = new THREE.InstancedMesh(this.pillarGeo, this.pillarMat, 12);
    this.surfacePillarMesh.name = 'SurfaceShrineLightPillars';
    this.surfacePillarMesh.count = 0;
    this.surfacePillarMesh.visible = false;
    this.surfacePillarMesh.frustumCulled = false;
    ctx.surfaceGroup.add(this.surfacePillarMesh);

    this.cavernPillarMesh = new THREE.InstancedMesh(this.pillarGeo, this.pillarMat, 4);
    this.cavernPillarMesh.name = 'CavernShrineLightPillars';
    this.cavernPillarMesh.count = 0;
    this.cavernPillarMesh.visible = false;
    this.cavernPillarMesh.frustumCulled = false;
    ctx.cavernGroup.add(this.cavernPillarMesh);

    this.lighthouseBeamGeo = buildLighthouseBeamGeometry();
    this.lighthouseBeamMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.4, 2.0, 1.15),
      vertexColors: true,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.lighthouseBeamMesh = new THREE.Mesh(this.lighthouseBeamGeo, this.lighthouseBeamMat);
    this.lighthouseBeamMesh.name = 'GrandLighthouseBeam';
    this.lighthouseBeamMesh.visible = false;
    this.lighthouseBeamMesh.frustumCulled = false;
    ctx.surfaceGroup.add(this.lighthouseBeamMesh);

    // 3D Translucent Build-Ghost & Range/Selection Halo in overlayGroup
    this.ghostMat = new THREE.MeshStandardMaterial({
      color: 0x76f7df,
      emissive: new THREE.Color(0x3ad1b8),
      emissiveIntensity: 0.75,
      roughness: 0.45,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    });
    this.ghostMesh = new THREE.Mesh(this.assetKit.getBuildingGeometry('cozy_cottage', 1), this.ghostMat);
    this.ghostMesh.name = 'BuildGhost3D';
    this.ghostMesh.visible = false;
    ctx.overlayGroup.add(this.ghostMesh);

    this.ringGeo = buildOverlayRingGeometry(0.92, 1.0, 56);
    this.ringMat = new THREE.MeshBasicMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.ringMesh = new THREE.Mesh(this.ringGeo, this.ringMat);
    this.ringMesh.name = 'BuildAndSelectionRing3D';
    this.ringMesh.visible = false;
    ctx.overlayGroup.add(this.ringMesh);
  }

  setQuality(qualityTier: QualityTier, renderQuality: RenderQualityPreset): void {
    const castShadows = renderQuality !== 'battery';
    const castDetailShadows = castShadows && qualityTier !== 'mobile-crisp';
    if (this.surfaceArchBatch) this.surfaceArchBatch.mesh.castShadow = castShadows;
    if (this.sawWheelMesh) this.sawWheelMesh.castShadow = castDetailShadows;
    if (this.windmillMesh) this.windmillMesh.castShadow = castDetailShadows;
  }

  applyQualityBudget(budget: QualityBudget): void {
    const castShadows = budget.rung >= 1;
    const castDetailShadows = budget.rung >= 3;
    if (this.surfaceArchBatch) this.surfaceArchBatch.mesh.castShadow = castShadows;
    if (this.sawWheelMesh) this.sawWheelMesh.castShadow = castDetailShadows;
    if (this.windmillMesh) this.windmillMesh.castShadow = castDetailShadows;
  }

  triggerSaltBellPulse(wx: number, wy: number): void {
    for (let i = 0; i < this.bellAnchors.length; i++) {
      const a = this.bellAnchors[i];
      if (Math.hypot(a.x - wx, a.z - wy) < 2.2) {
        a.ringEnergy = 1.0;
      }
    }
  }

  triggerWindChimePulse(wx: number, wy: number): void {
    for (let i = 0; i < this.chimeAnchors.length; i++) {
      const a = this.chimeAnchors[i];
      if (Math.hypot(a.x - wx, a.z - wy) < 2.4) {
        a.chimeEnergy = 1.0;
      }
    }
  }

  invalidateStatic(): void {
    this.lastArchSignature = '';
    this.lastCropSignature = '';
  }

  private getRuinGeo(w: number, h: number): THREE.BufferGeometry {
    const key = `${w}x${h}`;
    let geo = this.ruinGeoCache.get(key);
    if (!geo) {
      geo = buildBatteredRuinGeometry(w, h);
      this.ruinGeoCache.set(key, geo);
    }
    return geo;
  }

  private getScaffoldGeo(w: number, h: number): THREE.BufferGeometry {
    const key = `${w}x${h}`;
    let geo = this.scaffoldGeoCache.get(key);
    if (!geo) {
      geo = buildScaffoldingGeometry(w, h);
      this.scaffoldGeoCache.set(key, geo);
    }
    return geo;
  }

  private computeArchSignature(snapshot: WorldSnapshot): string {
    let hash =
      snapshot.buildings.size * 31 +
      snapshot.shrines.size * 131 +
      snapshot.portals.length * 17 +
      snapshot.wildlifeOfferings.length * 47;
    hash =
      (hash +
        snapshot.grid.navVersion * 7 +
        snapshot.grid.terrainVersion * 19 +
        snapshot.grid.waterVersion * 23 +
        snapshot.cavern.cavernVersion * 13 +
        this.assetKit.version * 97) |
      0;
    for (const b of snapshot.buildings.values()) {
      hash =
        (hash * 33 +
          b.id * 3 +
          b.level * 11 +
          (b.ruined ? 1 : 0) * 19 +
          (b.constructionProgress >= 0.99 ? 1 : 0) * 29 +
          (b.overbright ? 1 : 0) * 41 +
          (b.crystalLensInstalled ? 1 : 0) * 53) |
        0;
    }
    for (const s of snapshot.shrines.values()) {
      hash = (hash * 33 + s.id * 5 + (s.cleansed ? 1 : 0) * 17 + (s.discovered ? 1 : 0) * 37) | 0;
    }
    for (let i = 0; i < snapshot.portals.length; i++) {
      hash = (hash * 33 + snapshot.portals[i].id * 7 + (snapshot.portals[i].discovered ? 1 : 0) * 23) | 0;
    }
    for (let i = 0; i < snapshot.wildlifeOfferings.length; i++) {
      const off = snapshot.wildlifeOfferings[i];
      hash =
        (hash * 33 + off.id * 11 + off.tx * 7 + off.ty * 13 + off.remainingCharges * 29) | 0;
    }
    return `${hash}:${snapshot.buildings.size}:${snapshot.wildlifeOfferings.length}:${snapshot.lighthouseLit ? 1 : 0}`;
  }

  private computeCropSignature(snapshot: WorldSnapshot): string {
    let hash =
      snapshot.crops.size * 53 +
      snapshot.grid.terrainVersion * 17 +
      this.assetKit.version * 71;
    for (const c of snapshot.crops.values()) {
      const def = this.content.crops.tryGet(c.cropId);
      const days = def ? def.growthDays : 2;
      const stage = c.growth >= days ? 2 : c.growth >= 0.5 ? 1 : 0;
      hash = (hash * 31 + c.id * 3 + stage * 7 + (c.wateredToday ? 13 : 0)) | 0;
    }
    return `${hash}:${snapshot.crops.size}`;
  }

  private rebuildStaticArchitecture(snapshot: WorldSnapshot): void {
    if (!this.ctx || !this.surfaceArchBatch || !this.cavernArchBatch) return;

    this.surfaceArchBatch.reset();
    this.cavernArchBatch.reset();
    this.sawAnchors = [];
    this.windmillAnchors = [];
    this.bellAnchors = [];
    this.chimeAnchors = [];
    this.shrinePillars = [];
    this.lighthousePos = null;

    const sampler = this.ctx.heightSampler;
    const { grid, cavern } = snapshot;

    // 1. All 33 Placed Buildings (Surface + Cavern)
    let hasBuiltLighthouse = false;
    for (const bld of snapshot.buildings.values()) {
      const cx = bld.tx + bld.width * 0.5;
      const cz = bld.ty + bld.height * 0.5;
      const y = sampler.sampleHeight(cx, cz, bld.layer);
      const batch = bld.layer === 1 ? this.cavernArchBatch : this.surfaceArchBatch;

      if (bld.defId === 'grand_lighthouse') {
        hasBuiltLighthouse = true;
        this.lighthousePos = [cx, y + 5.1, cz - 0.1];
      }

      if (bld.ruined) {
        batch.append(this.getRuinGeo(bld.width, bld.height), cx, y - 0.04, cz, 0, 1, 1, 1, 0.85, 0.82, 0.86, 0);
        continue;
      }

      if (bld.constructionProgress < 0.99) {
        batch.append(this.getScaffoldGeo(bld.width, bld.height), cx, y - 0.02, cz);
        continue;
      }

      let rotY = 0;
      const isWaterCrossing = bld.defId === 'timber_bridge' || bld.defId === 'stone_stepping_ford';
      if (isWaterCrossing) {
        // Align bridge / stone ford cleanly perpendicular to stream channel
        const wN = bld.ty > 0 ? grid.waterDepth[(bld.ty - 1) * grid.width + bld.tx] : 0;
        const wS = bld.ty < grid.height - 1 ? grid.waterDepth[(bld.ty + 1) * grid.width + bld.tx] : 0;
        const wE = bld.tx < grid.width - 1 ? grid.waterDepth[bld.ty * grid.width + (bld.tx + 1)] : 0;
        const wW = bld.tx > 0 ? grid.waterDepth[bld.ty * grid.width + (bld.tx - 1)] : 0;
        // Default geometry spans X (-0.5..+0.5), ideal when stream runs N-S; rotate 90deg when stream runs E-W
        if (wE + wW > wN + wS + 0.05) {
          rotY = Math.PI * 0.5;
        }
      }

      const geo = this.assetKit.getBuildingGeometry(bld.defId, bld.level);
      const emissiveAdd = bld.overbright ? 0.55 : 0;
      const waterLift = sampler.sampleWaterDepth(cx, cz);
      const baseY =
        bld.defId === 'timber_bridge'
          ? Math.max(y, y + waterLift * 0.72)
          : bld.defId === 'stone_stepping_ford'
            ? Math.max(y - 0.02, y + waterLift * 0.52)
            : y - 0.03;
      batch.append(geo, cx, baseY, cz, rotY, 1, 1, 1, 1, 1, 1, emissiveAdd);

      // Crystal Lens visual halo upgrade on Hearth Beacon / Lantern Spire!
      if (bld.crystalLensInstalled && this.lensHaloGeo) {
        batch.append(this.lensHaloGeo, cx, y, cz);
      }

      // Auto-tiling Briar/Iron Fence connectors from pathWallMask high nibble (4:N, 5:E, 6:S, 7:W)
      if (bld.defId === 'briar_wall' && bld.layer === 0) {
        const mask = grid.pathWallMask[bld.ty * grid.width + bld.tx] >> 4;
        const connGeo = bld.level >= 2 ? this.wallConnL2Geo! : this.wallConnL1Geo!;
        // Connector extends along +Z (South); rotate for N(PI), E(PI/2), S(0), W(-PI/2)
        if ((mask & 1) !== 0) batch.append(connGeo, cx, y - 0.03, cz, Math.PI);
        if ((mask & 2) !== 0) batch.append(connGeo, cx, y - 0.03, cz, Math.PI * 0.5);
        if ((mask & 4) !== 0) batch.append(connGeo, cx, y - 0.03, cz, 0);
        if ((mask & 8) !== 0) batch.append(connGeo, cx, y - 0.03, cz, -Math.PI * 0.5);
      }

      // Register animated mechanical props
      if (bld.layer === 0) {
        if (bld.defId === 'lumber_mill') {
          this.sawAnchors.push({ x: cx + 0.84, y: y + 0.6, z: cz });
        } else if (bld.defId === 'weathervane_windmill') {
          this.windmillAnchors.push({ x: cx, y: y + 2.02, z: cz + 0.72, phase: bld.id * 1.1 });
        } else if (bld.defId === 'salt_bell_ward') {
          this.bellAnchors.push({ buildingId: bld.id, x: cx, y: y + 1.46, z: cz, ringEnergy: 0 });
        } else if (bld.defId === 'wind_chime_post') {
          this.chimeAnchors.push({
            buildingId: bld.id,
            x: cx + 0.24,
            y: y + 1.54,
            z: cz,
            phase: bld.id * 1.73,
            chimeEnergy: 0,
          });
        }
      }
    }

    // 2. Cobblestone Path Flagstones (stored via TILE_FLAG_PATH on Surface & Cavern grids!)
    const cobbleGeo = this.assetKit.getBuildingGeometry('cobble_path', 1);
    for (let ty = 1; ty < grid.height - 1; ty++) {
      for (let tx = 1; tx < grid.width - 1; tx++) {
        const idx = ty * grid.width + tx;
        if ((grid.tileFlags[idx] & TILE_FLAG_PATH) !== 0 && grid.buildingAt[idx] === 0) {
          const cx = tx + 0.5;
          const cz = ty + 0.5;
          const y = sampler.sampleSurfaceHeight(cx, cz);
          const rot = ((tx * 7 + ty * 13) & 3) * (Math.PI * 0.5);
          this.surfaceArchBatch.append(cobbleGeo, cx, y + 0.01, cz, rot);
        }
      }
    }
    for (let ty = 1; ty < cavern.height - 1; ty++) {
      for (let tx = 1; tx < cavern.width - 1; tx++) {
        const idx = ty * cavern.width + tx;
        if (
          cavern.solid[idx] === 0 &&
          (cavern.tileFlags[idx] & TILE_FLAG_PATH) !== 0 &&
          cavern.buildingAt[idx] === 0
        ) {
          const cx = tx + 0.5;
          const cz = ty + 0.5;
          const y = sampler.sampleCavernFloor(cx, cz);
          this.cavernArchBatch.append(cobbleGeo, cx, y + 0.01, cz, 0);
        }
      }
    }

    // 3. Sculpted Cliff Cave Mouth Archways at every CavePortal!
    for (let i = 0; i < snapshot.portals.length; i++) {
      const portal = snapshot.portals[i];
      const cx = portal.surfaceTx + 0.5;
      const cz = portal.surfaceTy + 0.5;
      const y = sampler.sampleSurfaceHeight(cx, cz);
      // Local portal opening faces +Z; align +Z to (cos(facingAngle), sin(facingAngle))
      // Since local +Z rotates to (sin(rotY), cos(rotY)), rotY = atan2(cos(a), sin(a)) = PI/2 - a
      const rotY = Math.PI * 0.5 - portal.facingAngle;
      const portalGeo = portal.discovered ? this.portalDiscoveredGeo! : this.portalHiddenGeo!;
      this.surfaceArchBatch.append(portalGeo, cx, y - 0.14, cz, rotY);

      // Inside Cavern: matching lit exit stone arch marking the way back to Surface!
      const cavX = portal.cavernTx + 0.5;
      const cavZ = portal.cavernTy + 0.5;
      const cavY = sampler.sampleCavernFloor(cavX, cavZ);
      this.cavernArchBatch.append(this.portalDiscoveredGeo!, cavX, cavY - 0.08, cavZ, rotY, 0.88, 0.88, 0.88);
    }

    // 4. All 9 Shrines (8 Surface + Deepheart Sanctum on Layer 1) + Vertical HDR Light Pillars
    for (const shrine of snapshot.shrines.values()) {
      // Skip sunken_lighthouse_cape ruin base once Grand Harbor Lighthouse is constructed over it
      if (shrine.shrineId === 'sunken_lighthouse_cape' && hasBuiltLighthouse) {
        continue;
      }
      const cx = shrine.tx + 0.5;
      const cz = shrine.ty + 0.5;
      const y = sampler.sampleHeight(cx, cz, shrine.layer);
      const batch = shrine.layer === 1 ? this.cavernArchBatch : this.surfaceArchBatch;
      const geo = this.assetKit.getShrineGeometry(shrine.shrineId, shrine.cleansed);
      batch.append(geo, cx, y - 0.04, cz);

      this.shrinePillars.push({
        x: cx,
        y: y + 0.5,
        z: cz,
        cleansed: shrine.cleansed,
        discovered: shrine.discovered,
        layer: shrine.layer,
        phase: shrine.id * 1.37,
      });
    }

    // 5. Active WildlifeOffering Ground Items (mini glowing pumpkin, berry basket, or cinder apple!)
    for (let i = 0; i < snapshot.wildlifeOfferings.length; i++) {
      const off = snapshot.wildlifeOfferings[i];
      if (off.remainingCharges <= 0) continue;
      const ox = off.tx + 0.5;
      const oz = off.ty + 0.5;
      const oy = sampler.sampleSurfaceHeight(ox, oz);
      const offGeo = this.assetKit.getOfferingGeometry(off.resourceId);
      const chargeScale = 0.78 + Math.min(3, off.remainingCharges) * 0.08;
      const rotY = ((off.id * 13 + off.tx * 7) % 12) * (Math.PI / 6);
      this.surfaceArchBatch.append(offGeo, ox, oy - 0.01, oz, rotY, chargeScale, chargeScale, chargeScale);
    }

    this.surfaceArchBatch.commit();
    this.cavernArchBatch.commit();
  }

  private rebuildStaticCrops(snapshot: WorldSnapshot): void {
    if (!this.ctx || !this.surfaceCropBatch || !this.cavernCropBatch) return;

    this.surfaceCropBatch.reset();
    this.cavernCropBatch.reset();
    const sampler = this.ctx.heightSampler;

    for (const crop of snapshot.crops.values()) {
      const def = this.content.crops.tryGet(crop.cropId);
      const growthDays = def ? def.growthDays : 2;
      const stage = crop.growth >= growthDays ? 2 : crop.growth >= 0.5 ? 1 : 0;
      const cx = crop.tx + 0.5;
      const cz = crop.ty + 0.5;
      const y = sampler.sampleHeight(cx, cz, crop.layer);
      const rotY = ((crop.tx * 19 + crop.ty * 31) % 8) * (Math.PI * 0.25);
      const geo = this.assetKit.getCropGeometry(crop.cropId, stage);
      const batch = crop.layer === 1 ? this.cavernCropBatch : this.surfaceCropBatch;

      // Watered crops look lush and slightly deeper/richer; harvest-ready crops emit a gentle invite gleam!
      const tint = crop.wateredToday ? 0.94 : 1.0;
      const readyGlow = stage >= 2 ? 0.2 : 0;
      batch.append(geo, cx, y - 0.01, cz, rotY, 1, 1, 1, tint, crop.wateredToday ? 1.02 : 1.0, crop.wateredToday ? 1.04 : 1.0, readyGlow);
    }

    this.surfaceCropBatch.commit();
    this.cavernCropBatch.commit();
  }

  private updateAnimatedProps(snapshot: WorldSnapshot, dtSeconds: number): void {
    const time = this.ctx ? this.ctx.uniforms.uTime.value : 0;

    // 1. Spinning Lumber Mill Saw-Wheels
    if (this.sawWheelMesh) {
      const count = Math.min(this.sawAnchors.length, 32);
      this.sawWheelMesh.count = count;
      this.sawWheelMesh.visible = count > 0;
      if (count > 0) {
        this.sawAngle += dtSeconds * 3.8;
        for (let i = 0; i < count; i++) {
          const a = this.sawAnchors[i];
          DUMMY.position.set(a.x, a.y, a.z);
          DUMMY.rotation.set(this.sawAngle + i * 0.7, 0, 0);
          DUMMY.scale.setScalar(1);
          DUMMY.updateMatrix();
          this.sawWheelMesh.setMatrixAt(i, DUMMY.matrix);
        }
        this.sawWheelMesh.instanceMatrix.needsUpdate = true;
      }
    }

    // 2. Spinning Weathervane Windmill 4-Blade Rotors (speed scales with live weather.windSpeed!)
    if (this.windmillMesh) {
      const count = Math.min(this.windmillAnchors.length, 32);
      this.windmillMesh.count = count;
      this.windmillMesh.visible = count > 0;
      if (count > 0) {
        const windSpeed = snapshot.weather.windSpeed;
        this.windmillAngle += dtSeconds * (0.95 + windSpeed * 6.8);
        for (let i = 0; i < count; i++) {
          const a = this.windmillAnchors[i];
          DUMMY.position.set(a.x, a.y, a.z);
          DUMMY.rotation.set(0, 0, -(this.windmillAngle + a.phase));
          DUMMY.scale.setScalar(1);
          DUMMY.updateMatrix();
          this.windmillMesh.setMatrixAt(i, DUMMY.matrix);
        }
        this.windmillMesh.instanceMatrix.needsUpdate = true;
      }
    }

    // 3. Swinging Salt-Bell Ward Clappers
    if (this.bellMesh) {
      const count = Math.min(this.bellAnchors.length, 32);
      this.bellMesh.count = count;
      this.bellMesh.visible = count > 0;
      if (count > 0) {
        const windSwing = 0.08 + snapshot.weather.windSpeed * 0.22;
        for (let i = 0; i < count; i++) {
          const a = this.bellAnchors[i];
          a.ringEnergy = Math.max(0, a.ringEnergy - dtSeconds * 1.15);
          const swing =
            Math.sin(time * (2.6 + a.ringEnergy * 6.0) + i * 1.4) *
            (windSwing + a.ringEnergy * 0.65);
          DUMMY.position.set(a.x, a.y, a.z);
          DUMMY.rotation.set(swing, 0, 0);
          DUMMY.scale.setScalar(1);
          DUMMY.updateMatrix();
          this.bellMesh.setMatrixAt(i, DUMMY.matrix);
        }
        this.bellMesh.instanceMatrix.needsUpdate = true;
      }
    }

    // 3b. Physically Swaying Autumn Wind Chimes (sway driven proportionally by live uWindSpeed + uWindDir!)
    if (this.chimeMesh && this.ctx) {
      const count = Math.min(this.chimeAnchors.length, 32);
      this.chimeMesh.count = count;
      this.chimeMesh.visible = count > 0;
      if (count > 0) {
        const uWindSpeed = Math.max(0, this.ctx.uniforms.uWindSpeed.value);
        const uWindDir = this.ctx.uniforms.uWindDir.value;
        const motionScale = this.ctx.uniforms.uReducedMotion.value > 0.5 ? 0.3 : 1.0;
        const dirLen = Math.hypot(uWindDir.x, uWindDir.y) || 1;
        const wdx = uWindDir.x / dirLen;
        const wdz = uWindDir.y / dirLen;
        for (let i = 0; i < count; i++) {
          const a = this.chimeAnchors[i];
          a.chimeEnergy = Math.max(0, a.chimeEnergy - dtSeconds * 1.4);
          // Mean downwind lean + lively pentatonic flutter scaling with uWindSpeed
          const lean = (0.06 + uWindSpeed * 0.42) * motionScale;
          const flutter =
            Math.sin(time * (3.2 + uWindSpeed * 5.8) + a.phase) *
            (0.05 + uWindSpeed * 0.28 + a.chimeEnergy * 0.34) *
            motionScale;
          const crossFlutter =
            Math.cos(time * (2.6 + uWindSpeed * 4.2) + a.phase * 1.3) *
            (0.03 + uWindSpeed * 0.16 + a.chimeEnergy * 0.22) *
            motionScale;
          // Downward-hanging (-Y) tube tips tilt +X on +rotZ and +Z on -rotX
          const rotZ = (wdx * (lean + flutter) - wdz * crossFlutter);
          const rotX = -(wdz * (lean + flutter) + wdx * crossFlutter);
          DUMMY.position.set(a.x, a.y, a.z);
          DUMMY.rotation.set(rotX, 0, rotZ);
          DUMMY.scale.setScalar(1);
          DUMMY.updateMatrix();
          this.chimeMesh.setMatrixAt(i, DUMMY.matrix);
        }
        this.chimeMesh.instanceMatrix.needsUpdate = true;
      }
    }

    // 4. Soft Volumetric Shrine Light Pillars (suppressed cleanly during Title Screen Showcase!)
    if (this.surfacePillarMesh && this.cavernPillarMesh && this.ctx) {
      const surfUserData = this.ctx.surfaceGroup.userData as { titleShowcase?: boolean };
      const camUserData = this.ctx.camera.userData as { titleShowcaseActive?: boolean };
      const isTitleShowcase =
        typeof surfUserData.titleShowcase === 'boolean'
          ? surfUserData.titleShowcase
          : camUserData.titleShowcaseActive === true || (snapshot.tick === 0 && snapshot.day === 1);
      let sCount = 0;
      let cCount = 0;
      for (let i = 0; i < this.shrinePillars.length; i++) {
        const p = this.shrinePillars[i];
        const pulse = 0.86 + Math.sin(time * 2.0 + p.phase) * 0.14;
        const widthScale = p.cleansed ? 1.05 * pulse : 0.82 * pulse;
        const heightScale = p.layer === 1 ? 0.36 : p.cleansed ? 1.0 : 0.86;

        DUMMY.position.set(p.x, p.y - 0.15, p.z);
        DUMMY.rotation.set(0, time * 0.25 + p.phase, 0);
        DUMMY.scale.set(widthScale, heightScale, widthScale);
        DUMMY.updateMatrix();

        if (p.layer === 1) {
          if (cCount < 4) {
            this.cavernPillarMesh.setMatrixAt(cCount, DUMMY.matrix);
            SCRATCH_COLOR.setRGB(p.cleansed ? 0.55 : 0.95, p.cleansed ? 1.75 : 0.65, p.cleansed ? 1.65 : 1.85);
            this.cavernPillarMesh.setColorAt(cCount, SCRATCH_COLOR);
            cCount++;
          }
        } else if (!isTitleShowcase && sCount < 12) {
          this.surfacePillarMesh.setMatrixAt(sCount, DUMMY.matrix);
          if (p.cleansed) {
            SCRATCH_COLOR.setRGB(1.85 * pulse, 1.38 * pulse, 0.52 * pulse);
          } else if (p.discovered) {
            SCRATCH_COLOR.setRGB(0.75 * pulse, 1.6 * pulse, 1.55 * pulse);
          } else {
            SCRATCH_COLOR.setRGB(1.15 * pulse, 0.68 * pulse, 1.72 * pulse);
          }
          this.surfacePillarMesh.setColorAt(sCount, SCRATCH_COLOR);
          sCount++;
        }
      }
      this.surfacePillarMesh.count = sCount;
      this.surfacePillarMesh.visible = sCount > 0;
      if (sCount > 0) {
        this.surfacePillarMesh.instanceMatrix.needsUpdate = true;
        if (this.surfacePillarMesh.instanceColor) this.surfacePillarMesh.instanceColor.needsUpdate = true;
      }
      this.cavernPillarMesh.count = cCount;
      this.cavernPillarMesh.visible = cCount > 0;
      if (cCount > 0) {
        this.cavernPillarMesh.instanceMatrix.needsUpdate = true;
        if (this.cavernPillarMesh.instanceColor) this.cavernPillarMesh.instanceColor.needsUpdate = true;
      }
    }

    // 5. Rotating Grand Harbor Lighthouse Beam Cone
    if (this.lighthouseBeamMesh) {
      if (snapshot.lighthouseLit && this.lighthousePos) {
        this.lighthouseAngle += dtSeconds * 0.52;
        this.lighthouseBeamMesh.visible = true;
        this.lighthouseBeamMesh.position.set(
          this.lighthousePos[0],
          this.lighthousePos[1],
          this.lighthousePos[2],
        );
        this.lighthouseBeamMesh.rotation.set(0.14, this.lighthouseAngle, 0);
      } else {
        this.lighthouseBeamMesh.visible = false;
      }
    }
  }

  private updateOverlays(snapshot: WorldSnapshot, overlay: RenderOverlayState): void {
    if (!this.ctx || !this.ghostMesh || !this.ghostMat || !this.ringMesh || !this.ringMat) return;
    const sampler = this.ctx.heightSampler;
    const time = this.ctx.uniforms.uTime.value;

    // 1. Translucent 3D Build-Ghost Preview (exact parity with evaluateBuildGhostFootprint!)
    if (overlay.mode === 'build' && overlay.selectedBuildId && overlay.hoveredTile) {
      const def = this.content.buildings.tryGet(overlay.selectedBuildId);
      if (def) {
        if (this.ghostDefId !== overlay.selectedBuildId) {
          this.ghostMesh.geometry = this.assetKit.getBuildingGeometry(overlay.selectedBuildId, 1);
          this.ghostDefId = overlay.selectedBuildId;
        }
        const tx = overlay.hoveredTile.tx;
        const ty = overlay.hoveredTile.ty;
        const evalRes = evaluateBuildGhostFootprint(
          snapshot,
          this.content,
          overlay.selectedBuildId,
          tx,
          ty,
          overlay.activeLayer,
        );
        const cx = tx + evalRes.width * 0.5;
        const cz = ty + evalRes.height * 0.5;
        const y = sampler.sampleHeight(cx, cz, overlay.activeLayer);

        this.ghostMesh.visible = true;
        this.ghostMesh.position.set(cx, y + 0.04 + Math.sin(time * 4.0) * 0.03, cz);
        const okabe = overlay.colorVisionMode === 'okabe-ito';
        const validHex = okabe ? 0x56b4e9 : 0x76f7df;
        const validEm = okabe ? 0x2a88c8 : 0x3ad1b8;
        const invalidHex = okabe ? 0xd55e00 : 0xff6b6b;
        const invalidEm = okabe ? 0xa84300 : 0xc93b3b;
        this.ghostMat.color.setHex(evalRes.valid ? validHex : invalidHex);
        this.ghostMat.emissive.setHex(evalRes.valid ? validEm : invalidEm);

        // Soft glowing base pedestal ring framing the 3D ghost cleanly (terrain-conforming wide range rings handled by WorldOverlaySystem!)
        const padR = Math.max(evalRes.width, evalRes.height) * 0.68;
        this.ringMesh.visible = true;
        this.ringMesh.position.set(cx, y + 0.14, cz);
        this.ringMesh.scale.set(padR, 1, padR);
        this.ringMat.color.setHex(evalRes.valid ? validHex : invalidHex);
        this.ringMat.opacity = 0.55 + Math.sin(time * 3.8) * 0.14;
        return;
      }
    } else {
      this.ghostMesh.visible = false;
    }

    // 2. Selected Building / Villager / Pet crisp glowing ground halo ring
    if (overlay.selectedEntityId !== null) {
      const selBld: BuildingEntity | undefined = snapshot.buildings.get(overlay.selectedEntityId);
      if (selBld && selBld.layer === overlay.activeLayer) {
        const cx = selBld.tx + selBld.width * 0.5;
        const cz = selBld.ty + selBld.height * 0.5;
        const y = sampler.sampleHeight(cx, cz, selBld.layer);
        const r = Math.max(selBld.width, selBld.height) * 0.72;
        this.ringMesh.visible = true;
        this.ringMesh.position.set(cx, y + 0.14, cz);
        this.ringMesh.scale.set(r, 1, r);
        this.ringMat.color.setHex(0xffd166);
        this.ringMat.opacity = 0.58 + Math.sin(time * 3.2) * 0.12;
        return;
      }
      const selVil = snapshot.villagers.get(overlay.selectedEntityId);
      if (selVil && selVil.layer === overlay.activeLayer && !selVil.indoors) {
        const y = sampler.sampleHeight(selVil.x, selVil.y, selVil.layer);
        this.ringMesh.visible = true;
        this.ringMesh.position.set(selVil.x, y + 0.14, selVil.y);
        this.ringMesh.scale.set(0.65, 1, 0.65);
        this.ringMat.color.setHex(0x76f7df);
        this.ringMat.opacity = 0.65;
        return;
      }
    }

    this.ringMesh.visible = false;
  }

  syncWorldStatic(snapshot: WorldSnapshot): void {
    this.lastArchSignature = '';
    this.lastCropSignature = '';
    this.rebuildStaticArchitecture(snapshot);
    this.rebuildStaticCrops(snapshot);
    this.lastArchSignature = this.computeArchSignature(snapshot);
    this.lastCropSignature = this.computeCropSignature(snapshot);
    this.lastOverrideVersion = this.assetKit.version;
  }

  update(snapshot: WorldSnapshot, overlay: RenderOverlayState, dtSeconds: number): void {
    const overrideChanged = this.assetKit.version !== this.lastOverrideVersion;
    const archSig = this.computeArchSignature(snapshot);
    if (overrideChanged || archSig !== this.lastArchSignature) {
      this.rebuildStaticArchitecture(snapshot);
      this.lastArchSignature = archSig;
    }

    const cropSig = this.computeCropSignature(snapshot);
    if (overrideChanged || cropSig !== this.lastCropSignature) {
      this.rebuildStaticCrops(snapshot);
      this.lastCropSignature = cropSig;
    }
    this.lastOverrideVersion = this.assetKit.version;

    this.updateAnimatedProps(snapshot, dtSeconds);
    this.updateOverlays(snapshot, overlay);
  }

  dispose(): void {
    const removeObj = (o: THREE.Object3D | null): void => {
      o?.parent?.remove(o);
    };
    removeObj(this.surfaceArchBatch?.mesh ?? null);
    removeObj(this.cavernArchBatch?.mesh ?? null);
    removeObj(this.surfaceCropBatch?.mesh ?? null);
    removeObj(this.cavernCropBatch?.mesh ?? null);
    removeObj(this.sawWheelMesh);
    removeObj(this.windmillMesh);
    removeObj(this.bellMesh);
    removeObj(this.chimeMesh);
    removeObj(this.surfacePillarMesh);
    removeObj(this.cavernPillarMesh);
    removeObj(this.lighthouseBeamMesh);
    removeObj(this.ghostMesh);
    removeObj(this.ringMesh);

    this.surfaceArchBatch?.dispose();
    this.cavernArchBatch?.dispose();
    this.surfaceCropBatch?.dispose();
    this.cavernCropBatch?.dispose();

    this.sawWheelMesh?.dispose();
    this.windmillMesh?.dispose();
    this.bellMesh?.dispose();
    this.chimeMesh?.dispose();
    this.surfacePillarMesh?.dispose();
    this.cavernPillarMesh?.dispose();

    this.portalDiscoveredGeo?.dispose();
    this.portalHiddenGeo?.dispose();
    this.wallConnL1Geo?.dispose();
    this.wallConnL2Geo?.dispose();
    this.lensHaloGeo?.dispose();
    this.sawWheelGeo?.dispose();
    this.windmillGeo?.dispose();
    this.bellGeo?.dispose();
    this.chimeGeo?.dispose();
    this.pillarGeo?.dispose();
    this.lighthouseBeamGeo?.dispose();
    this.ringGeo?.dispose();

    for (const g of this.ruinGeoCache.values()) g.dispose();
    for (const g of this.scaffoldGeoCache.values()) g.dispose();
    this.ruinGeoCache.clear();
    this.scaffoldGeoCache.clear();

    this.surfaceArchMat?.dispose();
    this.cavernArchMat?.dispose();
    this.surfaceCropMat?.dispose();
    this.cavernCropMat?.dispose();
    this.pillarMat?.dispose();
    this.lighthouseBeamMat?.dispose();
    this.ghostMat?.dispose();
    this.ringMat?.dispose();

    this.ctx = null;
  }
}

export type CropStage = 0 | 1 | 2;
export type CropIdLookup = CropId;
