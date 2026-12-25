import * as THREE from 'three';
import type { SimEvent } from '../../core/events.ts';
import type { RenderQualityPreset, TerraformToolId, WorldLayer } from '../../core/types.ts';
import type { QualityBudget, QualityTier } from '../../platform/types.ts';
import type { WorldSnapshot } from '../../sim/types.ts';
import { TerrainId } from '../../world/types.ts';
import type { SceneContext3D } from '../types.ts';
import { GeometryBuilder, STORY_COLORS } from '../meshes/geometryKit.ts';

function detHash(seed: number): number {
  let h = (seed * 374761393 + 668265263) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

interface BurstParticle {
  active: boolean;
  layer: WorldLayer;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  age: number;
  life: number;
  size: number;
  r: number;
  g: number;
  b: number;
}

interface SmokePuff {
  active: boolean;
  layer: WorldLayer;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  startSize: number;
  endSize: number;
  r: number;
  g: number;
  b: number;
}

interface RippleRing {
  active: boolean;
  layer: WorldLayer;
  x: number;
  y: number;
  z: number;
  age: number;
  life: number;
  startR: number;
  endR: number;
  r: number;
  g: number;
  b: number;
}

interface ChimneyAnchor {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rate: number;
}

interface WorldPropAnchor {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

interface MistAnchor {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly layer: WorldLayer;
  readonly isThermal: boolean;
}

const DUMMY = new THREE.Object3D();
const SCRATCH_COLOR = new THREE.Color();
const SCRATCH_CAM_DIR = new THREE.Vector3();

const MAX_RAIN_STREAKS = 1400;
const MAX_LEAVES = 280;
const MAX_FIREFLIES = 240;
const MAX_CAVERN_SPORES = 140;
const MAX_SMOKE_PUFFS = 220;
const MAX_BURST_PARTICLES = 360;
const MAX_RIPPLES = 48;
const MAX_SKY_LANTERNS = 56;
const MAX_FIRE_TONGUES = 192; // Up to 64 active brushfire tiles x 3 stylized flame tongues
const MAX_LIGHTNING_VERTS = 160;

/**
 * Stylized low-poly tapered flame tongue geometry (base at y = 0, pointed tip at y = 1.0)
 * for zero-GC instanced brushfire flames!
 */
function buildFlameTongueGeometry(): THREE.BufferGeometry {
  const b = new GeometryBuilder();
  // Crossed tapered flame cones/blades so flames look full from every 360-degree camera orbit
  b.addCone(0, 0.5, 0, 0.24, 1.0, 5, STORY_COLORS.fireCoreGold);
  b.addBlade(0, 0, 0, 0.42, 0.96, 0.08, 0.0, STORY_COLORS.hearthAmber, STORY_COLORS.fireCoreGold, 0);
  b.addBlade(0, 0, 0, 0.42, 0.96, 0.08, Math.PI * 0.5, STORY_COLORS.emberOrange, STORY_COLORS.hearthAmber, 0);
  return b.build();
}

/**
 * GPU Weather, Systemic Chemistry & Emergent Event Particle VFX Layer (`src/render/vfx/weatherVfx.ts`):
 * - Slanted GPU Rain Streaks (`InstancedBufferGeometry`, 0 CPU per-particle updates, scales by `rainIntensity` + `windDir`)
 * - Drifting & Swirling GPU Autumn Maple Leaves (`InstancedBufferGeometry`, surges in `leaf_gale`)
 * - Active Brushfire Stylized Flame Tongues (`InstancedMesh` driven directly by `snapshot.chemistry.activeFireIndices`,
 *   respecting `uReduceFlashes` & `uReducedMotion`!) + Rising Sparks + Curling Ash Motes!
 * - Wishing Sky Lanterns ascending warmly from `wishing_lantern_arch` at Dusk and during
 *   `bonfire_music_night`, `frozen_river_lantern_walk`, and All Hallows' Festival!
 * - Pulsing HDR Fireflies & Lantern Moths (`THREE.Points` boosting during `firefly_migration` + pollination sparkles)
 *   + Cavern Spores + Bonfire Music Motes!
 * - Rising Cabin/Bakery/Cottage/Bonfire Smoke + Waterfall Base Spray Mist + Cavern Thermal Steam
 * - Jagged 3D HDR Lightning Bolts (automatically flash-guarded under `uReduceFlashes`!)
 * - Celebratory Event Sparkles (`villager:wishFulfilled`, `wildlife:trinketDropped`, `wildlife:befriended`,
 *   `sandbox:terraformed`, `chemistry:windChime`, `chemistry:iceChanged`, `chemistry:fireExtinguished`)
 * - O(1) `applyQualityBudget(budget)` scaling without GPU buffer reallocation!
 *
 * Peak active draw calls: <= 9 Surface (4 typical daytime), <= 3 Cavern!
 */
export class WeatherAndEventVfx {
  private ctx: SceneContext3D | null = null;
  private qualityTier: QualityTier = 'desktop-rich';
  private renderQuality: RenderQualityPreset = 'high';
  private governorParticleScale: number | null = null;
  private vfxPrngSeed = 1337;

  // GPU Rain Streaks
  private rainGeo: THREE.InstancedBufferGeometry | null = null;
  private rainMat: THREE.ShaderMaterial | null = null;
  private rainMesh: THREE.Mesh | null = null;
  private readonly rainAnchor = new THREE.Vector3();

  // GPU Swirling Autumn Maple Leaves
  private leafGeo: THREE.InstancedBufferGeometry | null = null;
  private leafMat: THREE.ShaderMaterial | null = null;
  private leafMesh: THREE.Mesh | null = null;

  // GPU Pulsing HDR Fireflies (Surface) & Bioluminescent Spores (Cavern)
  private fireflyGeo: THREE.BufferGeometry | null = null;
  private fireflyMat: THREE.ShaderMaterial | null = null;
  private fireflyPoints: THREE.Points | null = null;

  private sporeGeo: THREE.BufferGeometry | null = null;
  private sporeMat: THREE.ShaderMaterial | null = null;
  private sporePoints: THREE.Points | null = null;

  // Pooled Chimney Smoke / Waterfall Spray / Thermal Steam (soft billowed puff sprites!)
  private smokeGeo: THREE.InstancedBufferGeometry | null = null;
  private smokeMat: THREE.ShaderMaterial | null = null;
  private smokeMesh: THREE.Mesh | null = null;
  private smokePosSizeArr: Float32Array | null = null;
  private smokeColorAlphaArr: Float32Array | null = null;
  private readonly smokePool: SmokePuff[] = [];
  private smokeCursor = 0;
  private smokeEmitAccum = 0;

  // Jagged 3D HDR Lightning Bolt Ribbon
  private lightningGeo: THREE.BufferGeometry | null = null;
  private lightningPosArr: Float32Array | null = null;
  private lightningMat: THREE.MeshBasicMaterial | null = null;
  private lightningMesh: THREE.Mesh | null = null;
  private lightningLife = 0;
  private lightningMaxLife = 0.28;

  // All Hallows' & Wishing Arch Floating Sky Lanterns
  private skyLanternGeo: THREE.BufferGeometry | null = null;
  private skyLanternMat: THREE.MeshBasicMaterial | null = null;
  private skyLanternMesh: THREE.InstancedMesh | null = null;

  // Instanced Stylized Brushfire Flames (driven by snapshot.chemistry.activeFireIndices!)
  private fireGeo: THREE.BufferGeometry | null = null;
  private fireMat: THREE.ShaderMaterial | null = null;
  private fireMesh: THREE.InstancedMesh | null = null;
  private fireEmitAccum = 0;
  private ambientMoteAccum = 0;

  // Pooled Gameplay Event Burst Sparks
  private burstGeo: THREE.BufferGeometry | null = null;
  private burstMat: THREE.MeshBasicMaterial | null = null;
  private burstMesh: THREE.InstancedMesh | null = null;
  private readonly burstPool: BurstParticle[] = [];
  private burstCursor = 0;

  // Pooled Expanding Ground / Water Ripple Rings
  private rippleGeo: THREE.BufferGeometry | null = null;
  private rippleMat: THREE.MeshBasicMaterial | null = null;
  private rippleMesh: THREE.InstancedMesh | null = null;
  private readonly ripplePool: RippleRing[] = [];
  private rippleCursor = 0;
  private rainRippleAccum = 0;

  // Cached world emitter anchors
  private chimneys: ChimneyAnchor[] = [];
  private bonfireAnchors: WorldPropAnchor[] = [];
  private archAnchors: WorldPropAnchor[] = [];
  private birdhouseAnchors: WorldPropAnchor[] = [];
  private mistAnchors: MistAnchor[] = [];
  private waterTiles: Array<[number, number, number]> = [];
  private lastBuildingCount = -1;
  private lastTerrainVersion = -1;
  private lastWaterVersion = -1;

  private nextRand(): number {
    this.vfxPrngSeed = (this.vfxPrngSeed * 1664525 + 1013904223) >>> 0;
    return this.vfxPrngSeed / 4294967296;
  }

  init(ctx: SceneContext3D): void {
    this.ctx = ctx;
    this.qualityTier = ctx.qualityTier;
    this.renderQuality = ctx.renderQuality;

    this.initRain(ctx);
    this.initLeaves(ctx);
    this.initFirefliesAndSpores(ctx);
    this.initSmokePool(ctx);
    this.initBrushfireFlames(ctx);
    this.initLightning(ctx);
    this.initSkyLanterns(ctx);
    this.initBurstPool(ctx);
    this.initRipplePool(ctx);
  }

  private initBrushfireFlames(ctx: SceneContext3D): void {
    this.fireGeo = buildFlameTongueGeometry();
    this.fireMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
      uniforms: {
        uTime: ctx.uniforms.uTime,
        uWindDir: ctx.uniforms.uWindDir,
        uWindSpeed: ctx.uniforms.uWindSpeed,
        uReduceFlashes: ctx.uniforms.uReduceFlashes,
        uReducedMotion: ctx.uniforms.uReducedMotion,
      },
      vertexShader: `
        uniform float uTime;
        uniform vec2 uWindDir;
        uniform float uWindSpeed;
        uniform float uReduceFlashes;
        uniform float uReducedMotion;
        varying float vHeight;
        varying vec3 vColorInst;
        varying float vFlicker;

        void main() {
          vHeight = clamp(position.y, 0.0, 1.0);
          #ifdef USE_INSTANCING_COLOR
            vColorInst = instanceColor;
          #else
            vColorInst = vec3(1.0, 0.72, 0.25);
          #endif

          vec4 instOrigin = vec4(0.0, 0.0, 0.0, 1.0);
          #ifdef USE_INSTANCING
            instOrigin = instanceMatrix * instOrigin;
          #endif
          float seed = instOrigin.x * 2.13 + instOrigin.z * 3.71;

          float motionScale = mix(1.0, 0.3, clamp(uReducedMotion, 0.0, 1.0));
          float flashGuard = clamp(uReduceFlashes, 0.0, 1.0);

          // Organic flicker speed slows and calms cleanly under uReduceFlashes & uReducedMotion!
          float freq = mix(9.5, 2.2, max(flashGuard, clamp(uReducedMotion, 0.0, 1.0)));
          float wave = sin(uTime * freq + seed) * 0.5 + sin(uTime * (freq * 1.63) + seed * 1.9) * 0.5;
          vFlicker = mix(0.82 + 0.24 * wave, 0.94 + 0.06 * wave, flashGuard);

          vec3 localPos = position;
          float h2 = vHeight * vHeight;
          localPos.y *= mix(0.86 + 0.22 * wave, 0.96 + 0.04 * wave, max(flashGuard, clamp(uReducedMotion, 0.0, 1.0)));
          localPos.xz *= 1.0 + sin(uTime * freq * 0.7 + seed + vHeight * 4.0) * 0.14 * h2 * motionScale;

          vec4 worldPos = vec4(localPos, 1.0);
          #ifdef USE_INSTANCING
            worldPos = instanceMatrix * worldPos;
          #endif
          worldPos = modelMatrix * worldPos;

          // Downwind flame lean matching live WindDir & WindSpeed!
          vec2 wDir = length(uWindDir) > 0.001 ? normalize(uWindDir) : vec2(0.8, 0.6);
          float lean = (0.14 + uWindSpeed * 0.68) * h2 * motionScale;
          worldPos.xz += wDir * lean;
          worldPos.x += sin(uTime * 6.5 * motionScale + seed + vHeight * 5.0) * 0.08 * h2 * motionScale;

          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        varying float vHeight;
        varying vec3 vColorInst;
        varying float vFlicker;

        void main() {
          // Hot golden-white base transitioning to glowing amber-orange tips
          vec3 coreCol = vec3(2.9, 2.35, 1.05);
          vec3 midCol = vec3(2.5, 1.15, 0.25);
          vec3 tipCol = vec3(1.9, 0.42, 0.08);
          vec3 grad = vHeight < 0.45
            ? mix(coreCol, midCol, vHeight / 0.45)
            : mix(midCol, tipCol, (vHeight - 0.45) / 0.55);
          float alpha = smoothstep(0.0, 0.12, vHeight) * pow(max(0.0001, 1.0 - vHeight), 1.35) * 0.92;
          if (alpha < 0.02) discard;
          gl_FragColor = vec4(grad * vColorInst * vFlicker, alpha);
        }
      `,
    });

    this.fireMesh = new THREE.InstancedMesh(this.fireGeo, this.fireMat, MAX_FIRE_TONGUES);
    this.fireMesh.name = 'VFX_BrushfireFlames';
    this.fireMesh.count = 0;
    this.fireMesh.visible = false;
    this.fireMesh.frustumCulled = false;
    ctx.surfaceGroup.add(this.fireMesh);
  }

  private initRain(ctx: SceneContext3D): void {
    const baseQuad = new THREE.PlaneGeometry(0.032, 0.92);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = baseQuad.index;
    geo.attributes.position = baseQuad.attributes.position;
    geo.attributes.uv = baseQuad.attributes.uv;

    const seeds = new Float32Array(MAX_RAIN_STREAKS * 4);
    for (let i = 0; i < MAX_RAIN_STREAKS; i++) {
      seeds[i * 4] = detHash(i * 13 + 1);
      seeds[i * 4 + 1] = detHash(i * 13 + 2);
      seeds[i * 4 + 2] = detHash(i * 13 + 3);
      seeds[i * 4 + 3] = 0.78 + detHash(i * 13 + 4) * 0.48;
    }
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
    geo.instanceCount = 0;
    baseQuad.dispose();

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: ctx.uniforms.uTime,
        uWindDir: ctx.uniforms.uWindDir,
        uWindSpeed: ctx.uniforms.uWindSpeed,
        uRainIntensity: ctx.uniforms.uRainIntensity,
        uLightningFlash: ctx.uniforms.uLightningFlash,
        uReduceFlashes: ctx.uniforms.uReduceFlashes,
        uNightFactor: ctx.uniforms.uNightFactor,
        uAnchor: { value: this.rainAnchor },
      },
      vertexShader: `
        attribute vec4 aSeed;
        uniform float uTime;
        uniform vec2 uWindDir;
        uniform float uWindSpeed;
        uniform vec3 uAnchor;
        varying vec2 vUv;
        varying float vAlpha;

        void main() {
          vUv = uv;
          float volW = 42.0;
          float volH = 22.0;
          float fallSpeed = (17.0 + uWindSpeed * 8.0) * aSeed.w;
          vec2 wDir = length(uWindDir) > 0.001 ? normalize(uWindDir) : vec2(0.7, 0.7);
          float lean = 0.14 + uWindSpeed * 0.48;

          float yCycle = fract(aSeed.y - (uTime * fallSpeed) / volH);
          float py = uAnchor.y - 2.0 + yCycle * volH;
          float px = uAnchor.x + (fract(aSeed.x + (uTime * wDir.x * uWindSpeed * 6.0) / volW) - 0.5) * volW;
          float pz = uAnchor.z + (fract(aSeed.z + (uTime * wDir.y * uWindSpeed * 6.0) / volW) - 0.5) * volW;

          vec3 center = vec3(px, py, pz);
          vec3 streakDir = normalize(vec3(-wDir.x * lean, 1.0, -wDir.y * lean));
          vec3 toCam = normalize(cameraPosition - center);
          vec3 side = normalize(cross(streakDir, toCam));

          vec3 worldPos = center + side * position.x + streakDir * (position.y * (0.85 + uWindSpeed * 0.5));
          vAlpha = smoothstep(0.0, 0.12, yCycle) * (1.0 - smoothstep(0.82, 1.0, yCycle));
          gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uRainIntensity;
        uniform float uLightningFlash;
        uniform float uReduceFlashes;
        uniform float uNightFactor;
        varying vec2 vUv;
        varying float vAlpha;

        void main() {
          float edgeX = 1.0 - abs(vUv.x - 0.5) * 2.0;
          float edgeY = sin(vUv.y * 3.14159);
          float alpha = edgeX * edgeY * vAlpha * clamp(uRainIntensity * 0.62, 0.0, 0.55);
          if (alpha < 0.01) discard;
          vec3 baseCol = mix(vec3(0.68, 0.80, 0.94), vec3(0.45, 0.62, 0.88), uNightFactor);
          baseCol += vec3(0.6, 0.75, 1.0) * uLightningFlash * (1.0 - clamp(uReduceFlashes, 0.0, 1.0));
          gl_FragColor = vec4(baseCol, alpha);
        }
      `,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'VFX_RainStreaks';
    mesh.frustumCulled = false;
    mesh.visible = false;
    ctx.vfxGroup.add(mesh);

    this.rainGeo = geo;
    this.rainMat = mat;
    this.rainMesh = mesh;
  }

  private initLeaves(ctx: SceneContext3D): void {
    // Textured-in-shader UV quad sculpted into a crisp pointed Autumn Maple / Oak leaf silhouette!
    const base = new THREE.PlaneGeometry(0.24, 0.24);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.attributes.position = base.attributes.position;
    geo.attributes.uv = base.attributes.uv;

    const seeds = new Float32Array(MAX_LEAVES * 4);
    const colors = new Float32Array(MAX_LEAVES * 3);
    const leafPalette = [STORY_COLORS.mapleCrimson, STORY_COLORS.mapleOrange, STORY_COLORS.mapleGold, 0xd44b28];
    for (let i = 0; i < MAX_LEAVES; i++) {
      seeds[i * 4] = detHash(i * 19 + 5);
      seeds[i * 4 + 1] = detHash(i * 19 + 6);
      seeds[i * 4 + 2] = detHash(i * 19 + 7);
      seeds[i * 4 + 3] = 0.72 + detHash(i * 19 + 8) * 0.58;
      SCRATCH_COLOR.setHex(leafPalette[i % leafPalette.length]);
      colors[i * 3] = SCRATCH_COLOR.r;
      colors[i * 3 + 1] = SCRATCH_COLOR.g;
      colors[i * 3 + 2] = SCRATCH_COLOR.b;
    }
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
    geo.setAttribute('aColor', new THREE.InstancedBufferAttribute(colors, 3));
    geo.instanceCount = 0;
    base.dispose();

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: ctx.uniforms.uTime,
        uWindDir: ctx.uniforms.uWindDir,
        uWindSpeed: ctx.uniforms.uWindSpeed,
        uReducedMotion: ctx.uniforms.uReducedMotion,
        uNightFactor: ctx.uniforms.uNightFactor,
        uAnchor: { value: this.rainAnchor },
      },
      vertexShader: `
        attribute vec4 aSeed;
        attribute vec3 aColor;
        uniform float uTime;
        uniform vec2 uWindDir;
        uniform float uWindSpeed;
        uniform float uReducedMotion;
        uniform vec3 uAnchor;
        varying vec2 vUv;
        varying vec3 vColor;
        varying float vAlpha;

        void main() {
          vUv = uv;
          vColor = aColor;
          float volW = 38.0;
          float volH = 8.2;
          float motionScale = mix(1.0, 0.35, clamp(uReducedMotion, 0.0, 1.0));
          float tEff = uTime * motionScale;
          vec2 wDir = length(uWindDir) > 0.001 ? normalize(uWindDir) : vec2(0.8, 0.6);
          float driftSpd = 1.0 + uWindSpeed * 6.8;

          float yCycle = fract(aSeed.y - (tEff * (0.55 + uWindSpeed * 0.7) * aSeed.w) / volH);
          float swirl = sin(tEff * (2.1 + uWindSpeed * 2.8) + aSeed.x * 24.0) * (0.4 + uWindSpeed * 0.85) * motionScale;
          float px = uAnchor.x + (fract(aSeed.x + (tEff * wDir.x * driftSpd) / volW) - 0.5) * volW + swirl * -wDir.y;
          float pz = uAnchor.z + (fract(aSeed.z + (tEff * wDir.y * driftSpd) / volW) - 0.5) * volW + swirl * wDir.x;
          float py = uAnchor.y + 0.35 + yCycle * volH + sin(tEff * 2.8 + aSeed.z * 18.0) * 0.28 * motionScale;

          vec3 center = vec3(px, py, pz);
          // Strict camera near-plane safety fade so leaves NEVER clip huge across the lens!
          float camDist = length(cameraPosition - center);
          float nearSafe = smoothstep(5.5, 11.5, camDist);

          float spin = tEff * (2.8 + uWindSpeed * 5.2) * aSeed.w + aSeed.x * 6.28;
          float tilt = tEff * 2.3 + aSeed.z * 6.28;
          float cs = cos(spin), ss = sin(spin);
          float ct = cos(tilt), st = sin(tilt);
          vec3 p = position * (0.72 + aSeed.w * 0.44) * nearSafe;
          vec3 r1 = vec3(p.x * cs - p.y * ss, p.x * ss + p.y * cs, p.z);
          vec3 r2 = vec3(r1.x, r1.y * ct - r1.z * st, r1.y * st + r1.z * ct);

          vAlpha = smoothstep(0.0, 0.15, yCycle) * (1.0 - smoothstep(0.84, 1.0, yCycle)) * nearSafe;
          gl_Position = projectionMatrix * viewMatrix * vec4(center + r2, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uNightFactor;
        varying vec2 vUv;
        varying vec3 vColor;
        varying float vAlpha;

        void main() {
          // Procedural pointed 3-lobe Autumn Maple leaf SDF (zero rectangular quads!)
          vec2 p = vUv * 2.0 - 1.0;
          float y = p.y;
          float ax = abs(p.x);

          // Main pointed blade + twin side maple lobes + slender lower stem
          float mainWidth = max(0.0, (1.0 - abs(y - 0.12) * 1.15) * (0.58 + 0.24 * sin(clamp((y + 0.35) * 4.5, 0.0, 3.14159))));
          float dyLobe = (y + 0.08) * 3.8;
          float sideLobe = exp(-(dyLobe * dyLobe)) * 0.38;
          float leafHalfW = mainWidth + sideLobe;
          float inBody = step(ax, leafHalfW) * step(-0.55, y) * step(y, 0.94);
          float inStem = step(ax, 0.055) * step(-0.92, y) * step(y, -0.45);
          float mask = max(inBody, inStem);
          if (mask < 0.5 || vAlpha < 0.02) discard;

          // Subtle leaf midrib & warm edge highlight
          float vein = (1.0 - smoothstep(0.0, 0.07, ax)) * 0.14;
          vec3 col = (vColor * (0.88 + 0.22 * vUv.y) - vein) * mix(1.05, 0.42, uNightFactor);
          gl_FragColor = vec4(col, vAlpha * 0.94);
        }
      `,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'VFX_AutumnLeaves';
    mesh.frustumCulled = false;
    ctx.vfxGroup.add(mesh);

    this.leafGeo = geo;
    this.leafMat = mat;
    this.leafMesh = mesh;
  }

  private initFirefliesAndSpores(ctx: SceneContext3D): void {
    // Surface HDR Fireflies & Lantern Moths
    const ffGeo = new THREE.BufferGeometry();
    ffGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_FIREFLIES * 3), 3));
    ffGeo.setAttribute('aPhase', new THREE.BufferAttribute(new Float32Array(MAX_FIREFLIES * 3), 3));
    ffGeo.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(MAX_FIREFLIES * 3), 3));

    const ffMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      uniforms: {
        uTime: ctx.uniforms.uTime,
        uNightFactor: ctx.uniforms.uNightFactor,
        uRainIntensity: ctx.uniforms.uRainIntensity,
        uFireflyBoost: { value: 0 },
      },
      vertexShader: `
        attribute vec3 aPhase;
        attribute vec3 aColor;
        uniform float uTime;
        uniform float uNightFactor;
        uniform float uRainIntensity;
        uniform float uFireflyBoost;
        varying vec3 vColor;
        varying float vGlow;

        void main() {
          vColor = aColor;
          float t = uTime * (0.75 + aPhase.z * 0.65) + aPhase.x * 6.283;
          vec3 offset = vec3(
            sin(t * 1.1 + aPhase.y * 6.28) * 0.65,
            sin(t * 1.7 + aPhase.x * 11.0) * 0.35 + 0.45,
            cos(t * 0.9 + aPhase.y * 9.0) * 0.65
          );
          vec4 mvPos = modelViewMatrix * vec4(position + offset, 1.0);
          float pulseWave = max(0.0001, 0.5 + 0.5 * sin(uTime * (2.6 + aPhase.z * 2.2) + aPhase.x * 19.0));
          float pulse = 0.35 + 0.65 * (pulseWave * pulseWave);
          float duskVis = max(smoothstep(0.16, 0.68, uNightFactor), uFireflyBoost) * (1.0 - smoothstep(0.28, 0.78, uRainIntensity));
          vGlow = pulse * duskVis;
          gl_PointSize = clamp((135.0 * (0.75 + aPhase.z * 0.5)) / max(-mvPos.z, 1.0), 2.0, 14.0) * step(0.01, vGlow);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        varying float vGlow;

        void main() {
          float d = length(gl_PointCoord - vec2(0.5));
          float soft = 1.0 - smoothstep(0.04, 0.5, d);
          if (soft * vGlow < 0.01) discard;
          // Linear HDR values > 1.8 bloom cleanly under Kawase Bloom (threshold 0.92)!
          gl_FragColor = vec4(vColor * (2.2 * vGlow), soft * vGlow);
        }
      `,
    });

    this.fireflyPoints = new THREE.Points(ffGeo, ffMat);
    this.fireflyPoints.name = 'VFX_FirefliesAndMoths';
    this.fireflyPoints.frustumCulled = false;
    ctx.surfaceGroup.add(this.fireflyPoints);
    this.fireflyGeo = ffGeo;
    this.fireflyMat = ffMat;

    // Cavern Bioluminescent Spores (always gently glowing inside cavernGroup!)
    const spGeo = new THREE.BufferGeometry();
    spGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_CAVERN_SPORES * 3), 3));
    spGeo.setAttribute('aPhase', new THREE.BufferAttribute(new Float32Array(MAX_CAVERN_SPORES * 3), 3));
    spGeo.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(MAX_CAVERN_SPORES * 3), 3));

    const spMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      uniforms: {
        uTime: ctx.uniforms.uTime,
      },
      vertexShader: `
        attribute vec3 aPhase;
        attribute vec3 aColor;
        uniform float uTime;
        varying vec3 vColor;
        varying float vGlow;

        void main() {
          vColor = aColor;
          float t = uTime * (0.45 + aPhase.z * 0.4) + aPhase.x * 6.283;
          vec3 offset = vec3(
            sin(t * 0.9 + aPhase.y * 6.28) * 0.5,
            fract(aPhase.y + uTime * 0.08 * (0.6 + aPhase.z)) * 2.4,
            cos(t * 0.8 + aPhase.x * 6.28) * 0.5
          );
          vec4 mvPos = modelViewMatrix * vec4(position + offset, 1.0);
          vGlow = 0.45 + 0.55 * sin(uTime * 1.9 + aPhase.x * 17.0);
          gl_PointSize = clamp(120.0 / max(-mvPos.z, 1.0), 2.5, 13.0);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        varying float vGlow;

        void main() {
          float d = length(gl_PointCoord - vec2(0.5));
          float soft = 1.0 - smoothstep(0.05, 0.5, d);
          if (soft < 0.01) discard;
          gl_FragColor = vec4(vColor * (2.0 * vGlow), soft * vGlow * 0.88);
        }
      `,
    });

    this.sporePoints = new THREE.Points(spGeo, spMat);
    this.sporePoints.name = 'VFX_CavernSpores';
    this.sporePoints.frustumCulled = false;
    ctx.cavernGroup.add(this.sporePoints);
    this.sporeGeo = spGeo;
    this.sporeMat = spMat;
  }

  private initSmokePool(ctx: SceneContext3D): void {
    // Soft camera-facing billowed smoke & waterfall mist puff sprites (zero chunky faceted rocks!)
    const baseQuad = new THREE.PlaneGeometry(1.0, 1.0);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = baseQuad.index;
    geo.attributes.position = baseQuad.attributes.position;
    geo.attributes.uv = baseQuad.attributes.uv;
    baseQuad.dispose();

    this.smokePosSizeArr = new Float32Array(MAX_SMOKE_PUFFS * 4);
    this.smokeColorAlphaArr = new Float32Array(MAX_SMOKE_PUFFS * 4);
    const posSizeAttr = new THREE.InstancedBufferAttribute(this.smokePosSizeArr, 4);
    const colAlphaAttr = new THREE.InstancedBufferAttribute(this.smokeColorAlphaArr, 4);
    posSizeAttr.setUsage(THREE.DynamicDrawUsage);
    colAlphaAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aPosSize', posSizeAttr);
    geo.setAttribute('aColorAlpha', colAlphaAttr);
    geo.instanceCount = 0;

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: ctx.uniforms.uTime,
        uNightFactor: ctx.uniforms.uNightFactor,
      },
      vertexShader: `
        attribute vec4 aPosSize;
        attribute vec4 aColorAlpha;
        varying vec2 vUv;
        varying vec4 vColorAlpha;
        varying float vSeed;

        void main() {
          vUv = uv;
          vColorAlpha = aColorAlpha;
          vSeed = aPosSize.x * 1.7 + aPosSize.z * 2.3;

          vec3 center = aPosSize.xyz;
          float camDist = length(cameraPosition - center);
          float nearFade = smoothstep(3.5, 8.5, camDist);
          vColorAlpha.a *= nearFade;

          // Billboarding right/up vectors from view matrix
          vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          float size = aPosSize.w * nearFade;
          vec3 worldPos = center + (camRight * position.x + camUp * position.y) * size;
          gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uNightFactor;
        varying vec2 vUv;
        varying vec4 vColorAlpha;
        varying float vSeed;

        void main() {
          vec2 p = vUv - vec2(0.5);
          float ang = atan(p.y, p.x + 0.0001);
          // Organic gentle cloud billow wobble so puffs curl like cozy storybook steam!
          float billow = 0.045 * sin(ang * 3.0 + vSeed) + 0.025 * cos(ang * 5.0 - vSeed * 1.3);
          float r = length(p) + billow;
          float soft = exp(-r * r * 11.5) * (1.0 - smoothstep(0.12, 0.48, r));
          float alpha = soft * vColorAlpha.a;
          if (alpha < 0.008) discard;
          // Warm crest lighting on top half of puff, cool plum mist shadow underneath
          vec3 puffCol = vColorAlpha.rgb * mix(0.84, 1.06, vUv.y) * mix(1.0, 0.56, uNightFactor);
          gl_FragColor = vec4(puffCol, alpha);
        }
      `,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'VFX_SmokeAndSprayMist';
    mesh.frustumCulled = false;
    mesh.visible = false;
    ctx.vfxGroup.add(mesh);

    this.smokeGeo = geo;
    this.smokeMat = mat;
    this.smokeMesh = mesh;

    for (let i = 0; i < MAX_SMOKE_PUFFS; i++) {
      this.smokePool.push({
        active: false,
        layer: 0,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 1,
        startSize: 0.4,
        endSize: 1.2,
        r: 0.8,
        g: 0.8,
        b: 0.86,
      });
    }
  }

  private initLightning(ctx: SceneContext3D): void {
    this.lightningPosArr = new Float32Array(MAX_LIGHTNING_VERTS * 3);
    const geo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(this.lightningPosArr, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', posAttr);
    geo.setDrawRange(0, 0);

    this.lightningMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(3.6, 4.3, 5.5),
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.lightningMesh = new THREE.Mesh(geo, this.lightningMat);
    this.lightningMesh.name = 'VFX_LightningBolt3D';
    this.lightningMesh.visible = false;
    this.lightningMesh.frustumCulled = false;
    ctx.vfxGroup.add(this.lightningMesh);
    this.lightningGeo = geo;
  }

  private initSkyLanterns(ctx: SceneContext3D): void {
    this.skyLanternGeo = new GeometryBuilder()
      .addCylinder(0, 0, 0, 0.19, 0.14, 0.34, 6, STORY_COLORS.hearthAmber)
      .addCylinder(0, -0.18, 0, 0.12, 0.12, 0.04, 6, STORY_COLORS.hearthCore)
      .build();
    this.skyLanternMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.4, 1.65, 0.62),
      transparent: true,
      opacity: 0.92,
      toneMapped: false,
    });
    this.skyLanternMesh = new THREE.InstancedMesh(this.skyLanternGeo, this.skyLanternMat, MAX_SKY_LANTERNS);
    this.skyLanternMesh.name = 'VFX_AllHallowsSkyLanterns';
    this.skyLanternMesh.count = 0;
    this.skyLanternMesh.visible = false;
    this.skyLanternMesh.frustumCulled = false;
    ctx.surfaceGroup.add(this.skyLanternMesh);
  }

  private initBurstPool(ctx: SceneContext3D): void {
    this.burstGeo = new THREE.OctahedronGeometry(0.11, 0);
    this.burstMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.burstMesh = new THREE.InstancedMesh(this.burstGeo, this.burstMat, MAX_BURST_PARTICLES);
    this.burstMesh.name = 'VFX_EventBurstSparks';
    this.burstMesh.count = 0;
    this.burstMesh.frustumCulled = false;
    ctx.vfxGroup.add(this.burstMesh);

    for (let i = 0; i < MAX_BURST_PARTICLES; i++) {
      this.burstPool.push({
        active: false,
        layer: 0,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        gravity: 4.5,
        age: 0,
        life: 0.6,
        size: 1,
        r: 2,
        g: 1.6,
        b: 0.6,
      });
    }
  }

  private initRipplePool(ctx: SceneContext3D): void {
    this.rippleGeo = new THREE.RingGeometry(0.82, 1.0, 28);
    this.rippleGeo.rotateX(-Math.PI * 0.5);
    this.rippleMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.rippleMesh = new THREE.InstancedMesh(this.rippleGeo, this.rippleMat, MAX_RIPPLES);
    this.rippleMesh.name = 'VFX_RippleRings';
    this.rippleMesh.count = 0;
    this.rippleMesh.frustumCulled = false;
    ctx.vfxGroup.add(this.rippleMesh);

    for (let i = 0; i < MAX_RIPPLES; i++) {
      this.ripplePool.push({
        active: false,
        layer: 0,
        x: 0,
        y: 0,
        z: 0,
        age: 0,
        life: 0.7,
        startR: 0.2,
        endR: 1.5,
        r: 1.5,
        g: 1.3,
        b: 0.8,
      });
    }
  }

  setQuality(qualityTier: QualityTier, renderQuality: RenderQualityPreset): void {
    this.qualityTier = qualityTier;
    this.renderQuality = renderQuality;
  }

  /**
   * O(1) AdaptivePerfGovernor particle budget scaling with zero GPU buffer reallocation!
   */
  applyQualityBudget(budget: QualityBudget): void {
    this.governorParticleScale = Math.max(0.15, Math.min(1.0, budget.particleBudget));
  }

  private spawnBurst(
    x: number,
    y: number,
    z: number,
    layer: WorldLayer,
    count: number,
    r: number,
    g: number,
    b: number,
    speed = 2.4,
    upBias = 2.6,
    gravity = 4.6,
    size = 1.0,
    life = 0.65,
  ): void {
    for (let i = 0; i < count; i++) {
      const slot = this.burstPool[this.burstCursor];
      this.burstCursor = (this.burstCursor + 1) % MAX_BURST_PARTICLES;
      const a = this.nextRand() * Math.PI * 2;
      const spd = (0.35 + this.nextRand() * 0.85) * speed;
      slot.active = true;
      slot.layer = layer;
      slot.x = x + (this.nextRand() - 0.5) * 0.28;
      slot.y = y + this.nextRand() * 0.24;
      slot.z = z + (this.nextRand() - 0.5) * 0.28;
      slot.vx = Math.cos(a) * spd;
      slot.vy = upBias * (0.55 + this.nextRand() * 0.85);
      slot.vz = Math.sin(a) * spd;
      slot.gravity = gravity;
      slot.age = 0;
      slot.life = life * (0.75 + this.nextRand() * 0.45);
      slot.size = size * (0.7 + this.nextRand() * 0.6);
      slot.r = r;
      slot.g = g;
      slot.b = b;
    }
  }

  private spawnRipple(
    x: number,
    y: number,
    z: number,
    layer: WorldLayer,
    startR: number,
    endR: number,
    r: number,
    g: number,
    b: number,
    life = 0.65,
  ): void {
    const slot = this.ripplePool[this.rippleCursor];
    this.rippleCursor = (this.rippleCursor + 1) % MAX_RIPPLES;
    slot.active = true;
    slot.layer = layer;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.age = 0;
    slot.life = life;
    slot.startR = startR;
    slot.endR = endR;
    slot.r = r;
    slot.g = g;
    slot.b = b;
  }

  private spawnSmokePuff(
    x: number,
    y: number,
    z: number,
    layer: WorldLayer,
    vx: number,
    vy: number,
    vz: number,
    startSize: number,
    endSize: number,
    life: number,
    r: number,
    g: number,
    b: number,
  ): void {
    const slot = this.smokePool[this.smokeCursor];
    this.smokeCursor = (this.smokeCursor + 1) % MAX_SMOKE_PUFFS;
    slot.active = true;
    slot.layer = layer;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.age = 0;
    slot.life = life;
    slot.startSize = startSize;
    slot.endSize = endSize;
    slot.r = r;
    slot.g = g;
    slot.b = b;
  }

  private triggerLightningBolt(wx: number, groundY: number, wz: number): void {
    if (!this.ctx || !this.lightningGeo || !this.lightningPosArr || !this.lightningMesh) return;
    // WCAG 2.3.1 photosensitivity guard: suppress harsh flashing lightning bolt under uReduceFlashes!
    if (this.ctx.uniforms.uReduceFlashes.value > 0.5) {
      this.lightningLife = 0;
      this.lightningMesh.visible = false;
      this.spawnRipple(wx, groundY + 0.14, wz, 0, 0.35, 3.0, 1.1, 1.5, 2.2, 0.65);
      return;
    }
    const arr = this.lightningPosArr;
    let vIdx = 0;

    const addRibbon = (
      x0: number,
      y0: number,
      z0: number,
      x1: number,
      y1: number,
      z1: number,
      halfW: number,
    ): void => {
      if (vIdx + 12 > MAX_LIGHTNING_VERTS) return;
      // Crossed X & Z vertical ribbon quads so the jagged bolt reads cleanly from EVERY orbital camera angle!
      const quads: readonly [number, number][] = [
        [halfW, 0],
        [0, halfW],
      ];
      for (let q = 0; q < 2; q++) {
        const ox = quads[q][0];
        const oz = quads[q][1];
        const pts: readonly [number, number, number][] = [
          [x0 - ox, y0, z0 - oz],
          [x0 + ox, y0, z0 + oz],
          [x1 + ox, y1, z1 + oz],
          [x0 - ox, y0, z0 - oz],
          [x1 + ox, y1, z1 + oz],
          [x1 - ox, y1, z1 - oz],
        ];
        for (let k = 0; k < 6; k++) {
          arr[vIdx * 3] = pts[k][0];
          arr[vIdx * 3 + 1] = pts[k][1];
          arr[vIdx * 3 + 2] = pts[k][2];
          vIdx++;
        }
      }
    };

    const segs = 9;
    const topY = groundY + 28.0;
    let px = wx + (this.nextRand() - 0.5) * 4.5;
    let py = topY;
    let pz = wz + (this.nextRand() - 0.5) * 4.5;

    for (let i = 1; i <= segs; i++) {
      const t = i / segs;
      const jitter = (1 - t) * 2.2;
      const nx = i === segs ? wx : wx + (px - wx) * 0.55 + (this.nextRand() - 0.5) * jitter;
      const ny = topY + (groundY - topY) * t;
      const nz = i === segs ? wz : wz + (pz - wz) * 0.55 + (this.nextRand() - 0.5) * jitter;
      addRibbon(px, py, pz, nx, ny, nz, 0.24 * (1.2 - t * 0.5));

      // Add dramatic forked lightning branch mid-strike
      if (i === 3 || i === 5) {
        const bx = nx + (this.nextRand() - 0.5) * 5.2;
        const by = ny - 3.6 - this.nextRand() * 2.4;
        const bz = nz + (this.nextRand() - 0.5) * 5.2;
        addRibbon(nx, ny, nz, bx, by, bz, 0.11);
      }

      px = nx;
      py = ny;
      pz = nz;
    }

    const posAttr = this.lightningGeo.getAttribute('position') as THREE.BufferAttribute;
    posAttr.clearUpdateRanges();
    posAttr.addUpdateRange(0, vIdx * 3);
    posAttr.needsUpdate = true;
    this.lightningGeo.setDrawRange(0, vIdx);
    this.lightningMesh.visible = true;
    this.lightningMaxLife = 0.28;
    this.lightningLife = 0.28;

    // Bright impact sparks + shockwave ripple at strike point!
    this.spawnBurst(wx, groundY + 0.3, wz, 0, 14, 2.4, 3.0, 4.2, 4.2, 4.5, 6.0, 1.3, 0.55);
    this.spawnRipple(wx, groundY + 0.14, wz, 0, 0.3, 3.8, 2.0, 2.8, 4.0, 0.5);
  }

  private refreshChimneys(snapshot: WorldSnapshot): void {
    if (!this.ctx) return;
    this.chimneys = [];
    this.bonfireAnchors = [];
    this.archAnchors = [];
    this.birdhouseAnchors = [];
    const sampler = this.ctx.heightSampler;
    for (const b of snapshot.buildings.values()) {
      if (b.layer !== 0 || b.ruined || b.constructionProgress < 0.99) continue;
      const cx = b.tx + b.width * 0.5;
      const cz = b.ty + b.height * 0.5;
      const y = sampler.sampleSurfaceHeight(cx, cz);
      if (b.defId === 'cabin_hearth') {
        this.chimneys.push({ x: cx + 0.84, y: y + 3.16, z: cz - 0.58, rate: 1.35 });
      } else if (b.defId === 'hearth_bakery') {
        this.chimneys.push({ x: cx + 0.92, y: y + 2.75, z: cz - 0.45, rate: 1.15 });
      } else if (b.defId === 'cozy_cottage') {
        this.chimneys.push({ x: cx - 0.46, y: y + 2.25, z: cz - 0.42, rate: 0.7 });
      } else if (b.defId === 'autumn_townhouse') {
        this.chimneys.push({ x: cx - 0.55, y: y + 3.05, z: cz - 0.85, rate: 0.7 });
      } else if (b.defId === 'hearth_bonfire') {
        this.bonfireAnchors.push({ x: cx, y: y + 0.85, z: cz });
      } else if (b.defId === 'wishing_lantern_arch') {
        this.archAnchors.push({ x: cx, y: y + 2.0, z: cz });
      } else if (b.defId === 'autumn_birdhouse') {
        this.birdhouseAnchors.push({ x: cx, y: y + 1.5, z: cz });
      }
    }
    this.lastBuildingCount = snapshot.buildings.size;
  }

  private rebuildFireflyPositions(snapshot: WorldSnapshot): void {
    if (!this.ctx || !this.fireflyGeo) return;
    const sampler = this.ctx.heightSampler;
    const { grid } = snapshot;

    const ffPos = (this.fireflyGeo.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
    const ffPhase = (this.fireflyGeo.getAttribute('aPhase') as THREE.BufferAttribute).array as Float32Array;
    const ffCol = (this.fireflyGeo.getAttribute('aColor') as THREE.BufferAttribute).array as Float32Array;

    const anchors: Array<[number, number, number, number]> = [];
    anchors.push([
      snapshot.cabinCenterX,
      sampler.sampleSurfaceHeight(snapshot.cabinCenterX, snapshot.cabinCenterY),
      snapshot.cabinCenterY,
      0,
    ]);
    for (const s of snapshot.shrines.values()) {
      if (s.layer === 0) {
        anchors.push([s.tx + 0.5, sampler.sampleSurfaceHeight(s.tx + 0.5, s.ty + 0.5), s.ty + 0.5, 1]);
      }
    }
    for (let i = 0; i < this.birdhouseAnchors.length; i++) {
      const bh = this.birdhouseAnchors[i];
      anchors.push([bh.x, bh.y, bh.z, 2]);
    }
    for (let i = 0; i < this.archAnchors.length; i++) {
      const ar = this.archAnchors[i];
      anchors.push([ar.x, ar.y, ar.z, 0]);
    }
    for (let i = 0; i < this.bonfireAnchors.length; i++) {
      const bf = this.bonfireAnchors[i];
      anchors.push([bf.x, bf.y, bf.z, 0]);
    }
    for (let i = 0; i < this.waterTiles.length; i += Math.max(1, Math.floor(this.waterTiles.length / 28))) {
      const wt = this.waterTiles[i];
      anchors.push([wt[0], wt[1], wt[2], 2]);
    }

    for (let i = 0; i < MAX_FIREFLIES; i++) {
      const anchor =
        anchors[i % Math.max(1, anchors.length)] ?? [snapshot.cabinCenterX, 2.2, snapshot.cabinCenterY, 0];
      const r1 = detHash(i * 31 + 1);
      const r2 = detHash(i * 31 + 2);
      const r3 = detHash(i * 31 + 3);
      const radius = 0.8 + r1 * 5.8;
      const angle = r2 * Math.PI * 2;
      const fx = Math.max(3, Math.min(grid.width - 3, anchor[0] + Math.cos(angle) * radius));
      const fz = Math.max(3, Math.min(grid.height - 3, anchor[2] + Math.sin(angle) * radius));
      const fy = sampler.sampleSurfaceHeight(fx, fz) + 0.55 + r3 * 1.4;

      ffPos[i * 3] = fx;
      ffPos[i * 3 + 1] = fy;
      ffPos[i * 3 + 2] = fz;
      ffPhase[i * 3] = r1;
      ffPhase[i * 3 + 1] = r2;
      ffPhase[i * 3 + 2] = r3;

      // Warm amber-gold fireflies near cabin/shrines/bonfires, mint-teal lantern moths near ponds/birdhouses
      if (anchor[3] === 2 || r3 > 0.65) {
        ffCol[i * 3] = 0.45;
        ffCol[i * 3 + 1] = 1.0;
        ffCol[i * 3 + 2] = 0.88;
      } else {
        ffCol[i * 3] = 1.0;
        ffCol[i * 3 + 1] = 0.82;
        ffCol[i * 3 + 2] = 0.36;
      }
    }

    (this.fireflyGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.fireflyGeo.getAttribute('aPhase') as THREE.BufferAttribute).needsUpdate = true;
    (this.fireflyGeo.getAttribute('aColor') as THREE.BufferAttribute).needsUpdate = true;
  }

  private refreshSurfaceWaterTiles(snapshot: WorldSnapshot): void {
    if (!this.ctx) return;
    const sampler = this.ctx.heightSampler;
    const { grid } = snapshot;
    this.waterTiles = [];
    for (let ty = 2; ty < grid.height - 2; ty++) {
      for (let tx = 2; tx < grid.width - 2; tx++) {
        const idx = ty * grid.width + tx;
        if (
          grid.waterDepth[idx] > 0.08 &&
          (grid.terrainId[idx] === TerrainId.FRESHWATER_STREAM ||
            grid.terrainId[idx] === TerrainId.FRESHWATER_POND)
        ) {
          this.waterTiles.push([tx + 0.5, sampler.sampleSurfaceHeight(tx + 0.5, ty + 0.5), ty + 0.5]);
        }
      }
    }
  }

  syncWorldStatic(snapshot: WorldSnapshot): void {
    if (!this.ctx) return;
    const sampler = this.ctx.heightSampler;
    const { grid, cavern, waterfalls } = snapshot;

    // 1. Waterfall spray & cavern thermal spring mist anchors
    this.mistAnchors = [];
    for (let i = 0; i < waterfalls.length; i++) {
      const wf = waterfalls[i];
      this.mistAnchors.push({
        x: wf.tx + 0.5 + wf.dirX * 0.35,
        y: wf.bottomY + 0.25,
        z: wf.ty + 0.5 + wf.dirY * 0.35,
        layer: 0,
        isThermal: false,
      });
    }

    // Collect freshwater tiles for fireflies & rain puddle ripples
    this.refreshSurfaceWaterTiles(snapshot);

    // Collect cavern thermal spring & mycelium hollow tiles for spores & steam
    const cavernSporeTiles: Array<[number, number, number, number]> = [];
    for (let ty = 2; ty < cavern.height - 2; ty++) {
      for (let tx = 2; tx < cavern.width - 2; tx++) {
        const idx = ty * cavern.width + tx;
        if (cavern.solid[idx] !== 0) continue;
        const cb = cavern.biomeIndex[idx];
        const y = sampler.sampleCavernFloor(tx + 0.5, ty + 0.5);
        if (cb === 3 && cavern.waterDepth[idx] > 0.05 && (tx + ty) % 3 === 0) {
          this.mistAnchors.push({ x: tx + 0.5, y: y + 0.2, z: ty + 0.5, layer: 1, isThermal: true });
        }
        if (cb === 1 || cb === 2 || cb === 3 || cb === 5) {
          cavernSporeTiles.push([tx + 0.5, y, ty + 0.5, cb]);
        }
      }
    }

    this.refreshChimneys(snapshot);

    // 2. Populate Surface Fireflies around ponds, shrines, birdhouses, arches & Cabin clearing!
    this.rebuildFireflyPositions(snapshot);

    // 3. Populate Cavern Bioluminescent Spores
    if (this.sporeGeo && cavernSporeTiles.length > 0) {
      const spPos = (this.sporeGeo.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
      const spPhase = (this.sporeGeo.getAttribute('aPhase') as THREE.BufferAttribute).array as Float32Array;
      const spCol = (this.sporeGeo.getAttribute('aColor') as THREE.BufferAttribute).array as Float32Array;

      for (let i = 0; i < MAX_CAVERN_SPORES; i++) {
        const tile = cavernSporeTiles[(i * 19) % cavernSporeTiles.length];
        const r1 = detHash(i * 41 + 3);
        const r2 = detHash(i * 41 + 7);
        const r3 = detHash(i * 41 + 11);
        spPos[i * 3] = tile[0] + (r1 - 0.5) * 1.4;
        spPos[i * 3 + 1] = tile[1] + 0.35;
        spPos[i * 3 + 2] = tile[2] + (r2 - 0.5) * 1.4;
        spPhase[i * 3] = r1;
        spPhase[i * 3 + 1] = r2;
        spPhase[i * 3 + 2] = r3;
        if (tile[3] === 1 || tile[3] === 5) {
          // Witchstone violet-cyan spores
          spCol[i * 3] = 0.78;
          spCol[i * 3 + 1] = 0.42;
          spCol[i * 3 + 2] = 1.0;
        } else {
          // Glowcap teal-mint spores
          spCol[i * 3] = 0.32;
          spCol[i * 3 + 1] = 0.96;
          spCol[i * 3 + 2] = 0.86;
        }
      }
      (this.sporeGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (this.sporeGeo.getAttribute('aPhase') as THREE.BufferAttribute).needsUpdate = true;
      (this.sporeGeo.getAttribute('aColor') as THREE.BufferAttribute).needsUpdate = true;
    }

    this.lastTerrainVersion = grid.terrainVersion;
    this.lastWaterVersion = grid.waterVersion;
  }

  consumeEvents(events: readonly SimEvent[], snapshot: WorldSnapshot): void {
    if (!this.ctx) return;
    const sampler = this.ctx.heightSampler;

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      switch (ev.type) {
        case 'weather:lightning': {
          const p = ev.payload as { wx: number; wz: number };
          const y = sampler.sampleSurfaceHeight(p.wx, p.wz);
          this.triggerLightningBolt(p.wx, y, p.wz);
          break;
        }
        case 'crop:harvested': {
          const p = ev.payload as { tx: number; ty: number; doubled: boolean; layer?: WorldLayer };
          const layer: WorldLayer = p.layer ?? 0;
          const x = p.tx + 0.5;
          const z = p.ty + 0.5;
          const y = sampler.sampleHeight(x, z, layer);
          this.spawnBurst(x, y + 0.35, z, layer, p.doubled ? 14 : 9, 2.3, 1.75, 0.55, 2.2, 3.1, 4.2, 1.0, 0.7);
          if (p.doubled) {
            this.spawnRipple(x, y + 0.14, z, layer, 0.2, 1.35, 1.2, 2.4, 1.9, 0.55);
          }
          break;
        }
        case 'crop:watered': {
          const p = ev.payload as { tx: number; ty: number; byRain?: boolean };
          if (!p.byRain) {
            const x = p.tx + 0.5;
            const z = p.ty + 0.5;
            const y = sampler.sampleSurfaceHeight(x, z);
            this.spawnBurst(x, y + 0.25, z, 0, 6, 0.65, 1.55, 2.4, 1.6, 2.2, 5.2, 0.75, 0.45);
          }
          break;
        }
        case 'obstacle:hit': {
          const p = ev.payload as { tx: number; ty: number; kind: string; cleared: boolean; layer?: WorldLayer };
          const layer: WorldLayer = p.layer ?? 0;
          const x = p.tx + 0.5;
          const z = p.ty + 0.5;
          const y = sampler.sampleHeight(x, z, layer);
          const count = p.cleared ? 12 : 6;
          if (p.kind === 'witchstone_vein') {
            this.spawnBurst(x, y + 0.45, z, layer, count, 1.9, 0.85, 2.6, 2.4, 2.8, 4.8, 1.0, 0.6);
          } else if (p.kind === 'glowcap_cluster') {
            this.spawnBurst(x, y + 0.45, z, layer, count, 0.55, 2.3, 2.0, 1.8, 2.4, 2.2, 0.9, 0.75);
          } else if (p.kind === 'stone_boulder' || p.kind === 'stalagmite') {
            this.spawnBurst(x, y + 0.4, z, layer, count, 1.3, 1.25, 1.45, 2.2, 2.5, 5.6, 0.9, 0.5);
          } else {
            this.spawnBurst(x, y + 0.55, z, layer, count, 1.7, 1.1, 0.48, 2.1, 2.4, 4.5, 0.95, 0.55);
          }
          break;
        }
        case 'building:placed':
        case 'building:upgraded':
        case 'building:repaired': {
          const p = ev.payload as { tx: number; ty: number; layer?: WorldLayer };
          const layer: WorldLayer = p.layer ?? 0;
          const x = p.tx + 0.5;
          const z = p.ty + 0.5;
          const y = sampler.sampleHeight(x, z, layer);
          this.spawnBurst(x, y + 0.5, z, layer, 12, 2.3, 1.85, 0.75, 2.6, 3.0, 3.8, 1.1, 0.7);
          this.spawnRipple(x, y + 0.14, z, layer, 0.3, 1.9, 2.2, 1.75, 0.65, 0.65);
          break;
        }
        case 'shrine:cleansed':
        case 'lighthouse:lit': {
          const p = ev.payload as { tx: number; ty: number; layer?: WorldLayer };
          const layer: WorldLayer = p.layer ?? 0;
          const x = p.tx + 0.5;
          const z = p.ty + 0.5;
          const y = sampler.sampleHeight(x, z, layer);
          this.spawnBurst(x, y + 0.8, z, layer, 26, 2.5, 2.0, 0.85, 3.4, 5.8, 2.6, 1.35, 1.1);
          this.spawnRipple(x, y + 0.16, z, layer, 0.4, 5.4, 2.4, 2.1, 0.95, 1.0);
          break;
        }
        case 'pet:petted':
        case 'villager:chatted':
        case 'villager:gifted': {
          const p = ev.payload as { wx: number; wy: number };
          const y = sampler.sampleHeight(p.wx, p.wy, snapshot.activeLayer);
          this.spawnBurst(p.wx, y + 0.95, p.wy, snapshot.activeLayer, 8, 2.4, 1.0, 1.55, 1.2, 2.3, 1.2, 0.85, 0.75);
          break;
        }
        case 'combat:sparkCast': {
          // Crisp player-click Hearth Spark ripple burst!
          const p = ev.payload as { wx: number; wy: number; targetX: number; targetY: number };
          const y = sampler.sampleSurfaceHeight(p.targetX, p.targetY);
          this.spawnBurst(p.targetX, y + 0.55, p.targetY, 0, 14, 2.7, 1.85, 0.55, 3.0, 3.2, 4.0, 1.15, 0.55);
          this.spawnRipple(p.targetX, y + 0.15, p.targetY, 0, 0.25, 2.4, 2.7, 1.85, 0.65, 0.52);
          break;
        }
        case 'combat:saltBellPulse': {
          const p = ev.payload as { wx: number; wy: number; radius: number };
          const y = sampler.sampleSurfaceHeight(p.wx, p.wy);
          this.spawnRipple(p.wx, y + 0.2, p.wy, 0, 0.4, Math.max(2.2, p.radius), 0.75, 2.4, 2.3, 0.65);
          this.spawnBurst(p.wx, y + 1.1, p.wy, 0, 10, 0.85, 2.3, 2.3, 2.8, 2.2, 2.5, 0.9, 0.55);
          break;
        }
        case 'combat:snarePulse': {
          const p = ev.payload as { wx: number; wy: number };
          const y = sampler.sampleSurfaceHeight(p.wx, p.wy);
          this.spawnRipple(p.wx, y + 0.14, p.wy, 0, 0.2, 1.5, 1.6, 0.85, 2.3, 0.48);
          break;
        }
        case 'combat:projectileImpact': {
          const p = ev.payload as { wx: number; wy: number; splashRadius: number };
          const y = sampler.sampleSurfaceHeight(p.wx, p.wy);
          const count = p.splashRadius > 0.5 ? 14 : 7;
          this.spawnBurst(p.wx, y + 0.55, p.wy, 0, count, 2.6, 1.45, 0.45, 2.8, 2.8, 4.6, 1.0, 0.48);
          if (p.splashRadius > 0.5) {
            this.spawnRipple(p.wx, y + 0.15, p.wy, 0, 0.25, p.splashRadius, 2.6, 1.3, 0.4, 0.45);
          }
          break;
        }
        case 'combat:enemyDied': {
          const p = ev.payload as { wx: number; wy: number; isBoss: boolean };
          const y = sampler.sampleSurfaceHeight(p.wx, p.wy);
          const count = p.isBoss ? 32 : 12;
          this.spawnBurst(p.wx, y + 0.7, p.wy, 0, count, 0.75, 2.35, 2.15, p.isBoss ? 4.4 : 2.6, p.isBoss ? 5.2 : 2.8, 3.2, p.isBoss ? 1.5 : 1.0, p.isBoss ? 1.05 : 0.62);
          this.spawnRipple(p.wx, y + 0.15, p.wy, 0, 0.25, p.isBoss ? 4.8 : 1.6, 0.8, 2.3, 2.1, p.isBoss ? 0.9 : 0.48);
          break;
        }
        case 'drop:collected': {
          const p = ev.payload as { wx: number; wy: number };
          const y = sampler.sampleHeight(p.wx, p.wy, snapshot.activeLayer);
          this.spawnBurst(p.wx, y + 0.45, p.wy, snapshot.activeLayer, 6, 2.5, 1.95, 0.65, 1.4, 2.8, 1.6, 0.8, 0.5);
          break;
        }
        // ── Rev 5.0 Systemic Chemistry, Sandbox & Emergent Event VFX ──
        case 'chemistry:fireIgnited': {
          const p = ev.payload as { tx: number; ty: number };
          const x = p.tx + 0.5;
          const z = p.ty + 0.5;
          const y = sampler.sampleSurfaceHeight(x, z);
          const reduceFlashes = this.ctx.uniforms.uReduceFlashes.value > 0.5;
          this.spawnBurst(x, y + 0.35, z, 0, reduceFlashes ? 6 : 12, 2.6, 1.35, 0.3, 2.1, 3.2, -0.8, 0.95, 0.72);
          if (!reduceFlashes) {
            this.spawnRipple(x, y + 0.14, z, 0, 0.2, 1.65, 2.5, 1.2, 0.25, 0.55);
          }
          break;
        }
        case 'chemistry:fireExtinguished': {
          const p = ev.payload as {
            tx: number;
            ty: number;
            by: 'rain' | 'stream' | 'pip' | 'villager' | 'player' | 'burnout';
          };
          const x = p.tx + 0.5;
          const z = p.ty + 0.5;
          const y = sampler.sampleSurfaceHeight(x, z);
          if (p.by !== 'burnout') {
            // Crisp bucket/Pip/rain water splash + cozy rising steam puffs!
            this.spawnBurst(x, y + 0.35, z, 0, 12, 0.72, 1.95, 2.6, 2.5, 2.9, 5.2, 0.85, 0.55);
            this.spawnRipple(x, y + 0.14, z, 0, 0.25, 1.85, 0.7, 2.1, 2.5, 0.55);
            for (let s = 0; s < 3; s++) {
              this.spawnSmokePuff(
                x + (this.nextRand() - 0.5) * 0.4,
                y + 0.35,
                z + (this.nextRand() - 0.5) * 0.4,
                0,
                (this.nextRand() - 0.5) * 0.4,
                1.1 + this.nextRand() * 0.4,
                (this.nextRand() - 0.5) * 0.4,
                0.45,
                1.55,
                1.7 + this.nextRand() * 0.5,
                0.84,
                0.92,
                0.96,
              );
            }
          } else {
            // Gentle curling ash puffs on natural burnout
            this.spawnSmokePuff(x, y + 0.3, z, 0, 0.1, 0.8, 0.1, 0.4, 1.35, 2.0, 0.52, 0.46, 0.5);
          }
          break;
        }
        case 'chemistry:iceChanged': {
          const p = ev.payload as { tx: number; ty: number; frozen: boolean };
          const x = p.tx + 0.5;
          const z = p.ty + 0.5;
          const y = sampler.sampleSurfaceHeight(x, z);
          if (p.frozen) {
            this.spawnBurst(x, y + 0.18, z, 0, 8, 1.1, 2.1, 2.8, 1.5, 2.0, 2.8, 0.75, 0.62);
            this.spawnRipple(x, y + 0.14, z, 0, 0.2, 1.15, 1.0, 2.0, 2.7, 0.52);
          } else {
            this.spawnRipple(x, y + 0.12, z, 0, 0.15, 0.95, 0.7, 1.5, 2.2, 0.5);
          }
          break;
        }
        case 'chemistry:volunteerSprouted': {
          const p = ev.payload as { tx: number; ty: number; layer: WorldLayer };
          const x = p.tx + 0.5;
          const z = p.ty + 0.5;
          const y = sampler.sampleHeight(x, z, p.layer);
          this.spawnBurst(x, y + 0.25, z, p.layer, 8, 1.2, 2.35, 1.0, 1.5, 2.4, 2.6, 0.82, 0.65);
          break;
        }
        case 'chemistry:windChime': {
          const p = ev.payload as { wx: number; wy: number };
          const y = sampler.sampleSurfaceHeight(p.wx, p.wy);
          this.spawnBurst(p.wx, y + 1.4, p.wy, 0, 5, 2.5, 2.05, 0.85, 1.3, 1.4, -0.35, 0.65, 0.85);
          break;
        }
        case 'sandbox:terraformed': {
          const p = ev.payload as { tx: number; ty: number; tool: TerraformToolId; waterChanged: boolean };
          const x = p.tx + 0.5;
          const z = p.ty + 0.5;
          const y = sampler.sampleSurfaceHeight(x, z);
          if (p.tool === 'sculpt_water' || p.waterChanged) {
            this.spawnBurst(x, y + 0.25, z, 0, 14, 0.65, 1.9, 2.5, 2.4, 2.7, 4.8, 0.9, 0.58);
            this.spawnRipple(x, y + 0.15, z, 0, 0.3, 2.2, 0.7, 2.0, 2.6, 0.65);
          } else if (p.tool === 'plant_grove') {
            this.spawnBurst(x, y + 0.45, z, 0, 14, 1.9, 1.55, 0.45, 2.2, 3.1, 2.6, 0.95, 0.75);
            this.spawnRipple(x, y + 0.14, z, 0, 0.25, 1.65, 1.1, 2.2, 1.0, 0.58);
          } else {
            this.spawnBurst(x, y + 0.25, z, 0, 10, 1.6, 1.2, 0.75, 2.1, 2.4, 5.2, 0.85, 0.5);
            this.spawnRipple(x, y + 0.14, z, 0, 0.3, 2.1, 1.8, 1.45, 0.85, 0.52);
          }
          break;
        }
        case 'villager:wishFulfilled': {
          // Radiant celebratory wishing starburst + rising warm sparkles!
          const p = ev.payload as { wx: number; wy: number };
          const y = sampler.sampleHeight(p.wx, p.wy, snapshot.activeLayer);
          this.spawnBurst(p.wx, y + 1.0, p.wy, snapshot.activeLayer, 20, 2.7, 2.05, 0.75, 2.8, 4.4, 1.4, 1.15, 0.95);
          this.spawnBurst(p.wx, y + 1.1, p.wy, snapshot.activeLayer, 10, 2.5, 1.1, 1.65, 2.0, 3.6, 0.9, 0.95, 0.9);
          this.spawnRipple(p.wx, y + 0.16, p.wy, snapshot.activeLayer, 0.35, 3.4, 2.6, 2.0, 0.85, 0.85);
          break;
        }
        case 'wildlife:trinketDropped': {
          // Gleaming violet-gold crow trinket twinkle burst!
          const p = ev.payload as { wx: number; wy: number };
          const y = sampler.sampleSurfaceHeight(p.wx, p.wy);
          this.spawnBurst(p.wx, y + 0.65, p.wy, 0, 14, 2.2, 1.35, 2.75, 2.2, 3.4, 2.4, 0.95, 0.8);
          this.spawnBurst(p.wx, y + 0.7, p.wy, 0, 8, 2.6, 2.1, 0.75, 1.8, 3.1, 2.0, 0.85, 0.75);
          this.spawnRipple(p.wx, y + 0.15, p.wy, 0, 0.2, 2.0, 2.1, 1.4, 2.7, 0.65);
          break;
        }
        case 'wildlife:befriended': {
          const p = ev.payload as { wx: number; wy: number };
          const y = sampler.sampleSurfaceHeight(p.wx, p.wy);
          this.spawnBurst(p.wx, y + 0.7, p.wy, 0, 12, 2.6, 1.15, 1.55, 1.7, 2.8, 1.2, 0.9, 0.8);
          break;
        }
        case 'event:started': {
          const p = ev.payload as { focusX: number; focusY: number };
          const y = sampler.sampleSurfaceHeight(p.focusX, p.focusY);
          this.spawnBurst(p.focusX, y + 0.9, p.focusY, 0, 22, 2.6, 2.0, 0.75, 3.2, 4.5, 1.8, 1.2, 1.0);
          this.spawnRipple(p.focusX, y + 0.16, p.focusY, 0, 0.4, 4.6, 2.5, 1.95, 0.8, 0.9);
          break;
        }
        default:
          break;
      }
    }
  }

  update(snapshot: WorldSnapshot, dtSeconds: number): void {
    if (!this.ctx) return;
    const dt = Math.min(0.05, Math.max(0.001, dtSeconds));
    const time = this.ctx.uniforms.uTime.value;
    const activeLayer = snapshot.activeLayer;
    const cavernBlend = this.ctx.uniforms.uCavernBlend.value;
    const onSurface = cavernBlend < 0.72 && activeLayer === 0;

    const buildingChanged = snapshot.buildings.size !== this.lastBuildingCount;
    const terrainChanged = snapshot.grid.terrainVersion !== this.lastTerrainVersion;
    const waterChanged = snapshot.grid.waterVersion !== this.lastWaterVersion;
    if (buildingChanged || terrainChanged || waterChanged) {
      if (waterChanged || terrainChanged) {
        this.refreshSurfaceWaterTiles(snapshot);
      }
      this.refreshChimneys(snapshot);
      this.rebuildFireflyPositions(snapshot);
      this.lastTerrainVersion = snapshot.grid.terrainVersion;
      this.lastWaterVersion = snapshot.grid.waterVersion;
    }

    // Center rain & leaf volumes smoothly on camera look-at ground intersection (works at ANY 360° orbital yaw!)
    const cam = this.ctx.camera;
    cam.getWorldDirection(SCRATCH_CAM_DIR);
    const lookT = SCRATCH_CAM_DIR.y < -0.08 ? Math.min(60, Math.max(8, (2.0 - cam.position.y) / SCRATCH_CAM_DIR.y)) : 22;
    const anchorX = Math.max(6, Math.min(snapshot.grid.width - 6, cam.position.x + SCRATCH_CAM_DIR.x * lookT));
    const anchorZ = Math.max(6, Math.min(snapshot.grid.height - 6, cam.position.z + SCRATCH_CAM_DIR.z * lookT));
    this.rainAnchor.set(
      anchorX,
      Math.max(0.5, this.ctx.heightSampler.sampleSurfaceHeight(anchorX, anchorZ)),
      anchorZ,
    );

    const fallbackDensity =
      this.renderQuality === 'battery'
        ? 0.35
        : this.renderQuality === 'balanced' || this.qualityTier === 'mobile-crisp'
          ? 0.62
          : 1.0;
    const densityScale = this.governorParticleScale ?? fallbackDensity;
    const reducedMotion = this.ctx.uniforms.uReducedMotion.value > 0.5;
    const activeEventId = snapshot.activeEvent?.id ?? null;

    // 1. Slanted GPU Rain Streaks
    if (this.rainMesh && this.rainGeo) {
      const rain = snapshot.weather.rainIntensity;
      const showRain = onSurface && rain > 0.025;
      this.rainMesh.visible = showRain;
      if (showRain) {
        this.rainGeo.instanceCount = Math.max(
          48,
          Math.floor(MAX_RAIN_STREAKS * densityScale * Math.min(1, rain * 1.15)),
        );
      }
    }

    // 2. Swirling GPU Autumn Maple Leaves
    if (this.leafMesh && this.leafGeo) {
      const wind = snapshot.weather.windSpeed;
      const rain = snapshot.weather.rainIntensity;
      const showLeaves = onSurface && rain < 0.75;
      this.leafMesh.visible = showLeaves;
      if (showLeaves) {
        const galeBoost = snapshot.weather.current === 'leaf_gale' ? 1.0 : 0.28 + wind * 0.65;
        this.leafGeo.instanceCount = Math.max(
          24,
          Math.floor(MAX_LEAVES * densityScale * galeBoost),
        );
      }
    }

    // 3. Fireflies & Cavern Spores visibility + O(1) Governor budget scaling
    if (this.fireflyPoints && this.fireflyGeo && this.fireflyMat) {
      const isFireflyEvent = activeEventId === 'firefly_migration';
      const fireflyBoost = isFireflyEvent ? 1.0 : this.birdhouseAnchors.length > 0 && snapshot.phase === 'dusk' ? 0.5 : 0.0;
      this.fireflyMat.uniforms.uFireflyBoost.value = fireflyBoost;
      const ffActive =
        onSurface &&
        (this.ctx.uniforms.uNightFactor.value > 0.14 || fireflyBoost > 0.1) &&
        snapshot.weather.rainIntensity < 0.78;
      this.fireflyPoints.visible = ffActive;
      if (ffActive) {
        const ffCap = isFireflyEvent ? MAX_FIREFLIES : Math.floor(MAX_FIREFLIES * 0.85);
        this.fireflyGeo.setDrawRange(0, Math.max(16, Math.floor(ffCap * densityScale)));
      }
    }
    if (this.sporePoints && this.sporeGeo) {
      this.sporeGeo.setDrawRange(0, Math.max(24, Math.floor(MAX_CAVERN_SPORES * densityScale)));
    }

    // 3b. Active Brushfire Stylized Flame Tongues + Rising Sparks + Ash Motes (Zero-GC!)
    const chem = snapshot.chemistry;
    const activeFires = onSurface ? Math.min(chem.activeFireCount, 64) : 0;
    if (this.fireMesh) {
      if (activeFires <= 0) {
        this.fireMesh.count = 0;
        this.fireMesh.visible = false;
      } else {
        const tonguesPerFire = densityScale < 0.5 ? 2 : 3;
        const chemW = chem.width;
        const sampler = this.ctx.heightSampler;
        let fCount = 0;
        for (let i = 0; i < activeFires && fCount + tonguesPerFire <= MAX_FIRE_TONGUES; i++) {
          const tileIdx = chem.activeFireIndices[i];
          if (tileIdx < 0 || tileIdx >= chem.fire.length) continue;
          const intensity = chem.fire[tileIdx] / 255;
          if (intensity <= 0.01) continue;
          const tx = tileIdx % chemW;
          const ty = (tileIdx - tx) / chemW;
          const baseX = tx + 0.5;
          const baseZ = ty + 0.5;
          const baseY = sampler.sampleSurfaceHeight(baseX, baseZ);
          const heightScale = 0.55 + intensity * 1.05;

          for (let k = 0; k < tonguesPerFire; k++) {
            const h1 = detHash(tileIdx * 7 + k * 13 + 1);
            const h2 = detHash(tileIdx * 7 + k * 13 + 2);
            const h3 = detHash(tileIdx * 7 + k * 13 + 3);
            const ox = k === 0 ? 0 : (h1 - 0.5) * 0.52;
            const oz = k === 0 ? 0 : (h2 - 0.5) * 0.52;
            const sXz = (k === 0 ? 1.05 : 0.72 + h3 * 0.35) * (0.75 + intensity * 0.35);
            const sY = heightScale * (k === 0 ? 1.15 : 0.78 + h3 * 0.42);
            DUMMY.position.set(baseX + ox, baseY - 0.02, baseZ + oz);
            DUMMY.rotation.set(0, h1 * Math.PI * 2, 0);
            DUMMY.scale.set(sXz, sY, sXz);
            DUMMY.updateMatrix();
            this.fireMesh.setMatrixAt(fCount, DUMMY.matrix);
            SCRATCH_COLOR.setRGB(1.0, 0.72 + h3 * 0.25, 0.35 + h2 * 0.2);
            this.fireMesh.setColorAt(fCount, SCRATCH_COLOR);
            fCount++;
          }
        }
        this.fireMesh.count = fCount;
        this.fireMesh.visible = fCount > 0;
        if (fCount > 0) {
          this.fireMesh.instanceMatrix.needsUpdate = true;
          if (this.fireMesh.instanceColor) this.fireMesh.instanceColor.needsUpdate = true;
        }

        // Emit rising glowing ember sparks + curling charcoal ash motes from active brushfires!
        this.fireEmitAccum += dt;
        const fireEmitInterval = reducedMotion ? 0.28 : 0.14;
        if (this.fireEmitAccum >= fireEmitInterval) {
          this.fireEmitAccum = 0;
          const windX = snapshot.weather.windX * (0.5 + snapshot.weather.windSpeed * 2.6);
          const windZ = snapshot.weather.windZ * (0.5 + snapshot.weather.windSpeed * 2.6);
          const stepStride = Math.max(1, Math.ceil(activeFires / Math.max(2, Math.floor(8 * densityScale))));
          for (let i = 0; i < activeFires; i += stepStride) {
            const tileIdx = chem.activeFireIndices[i];
            if (tileIdx < 0 || tileIdx >= chem.fire.length || chem.fire[tileIdx] === 0) continue;
            const tx = tileIdx % chemW;
            const ty = (tileIdx - tx) / chemW;
            const fx = tx + 0.5;
            const fz = ty + 0.5;
            const fy = sampler.sampleSurfaceHeight(fx, fz);
            // Rising golden-orange ember sparks (buoyant negative gravity!)
            this.spawnBurst(fx, fy + 0.55, fz, 0, 2, 2.7, 1.45, 0.35, 0.85, 2.4, -1.1, 0.58, 0.95);
            // Curling warm charcoal-ash smoke mote
            if (this.nextRand() < 0.65 * densityScale) {
              this.spawnSmokePuff(
                fx + (this.nextRand() - 0.5) * 0.35,
                fy + 0.75,
                fz + (this.nextRand() - 0.5) * 0.35,
                0,
                windX + (this.nextRand() - 0.5) * 0.3,
                1.3 + this.nextRand() * 0.45,
                windZ + (this.nextRand() - 0.5) * 0.3,
                0.42,
                1.65,
                2.2 + this.nextRand() * 0.8,
                0.42,
                0.34,
                0.38,
              );
            }
          }
        }
      }
    }

    // 3c. Ambient Bonfire Sparks, Bonfire Music Night Motes & Firefly Pollination Sparkles!
    this.ambientMoteAccum += dt;
    if (onSurface && this.ambientMoteAccum >= (reducedMotion ? 0.36 : 0.2)) {
      this.ambientMoteAccum = 0;
      const windX = snapshot.weather.windX * (0.35 + snapshot.weather.windSpeed * 1.8);
      const windZ = snapshot.weather.windZ * (0.35 + snapshot.weather.windSpeed * 1.8);

      // Lit Hearth Bonfire cozy rising embers + gentle smoke
      for (let i = 0; i < this.bonfireAnchors.length; i++) {
        const bf = this.bonfireAnchors[i];
        if (this.nextRand() < 0.68 * densityScale) {
          this.spawnBurst(bf.x, bf.y, bf.z, 0, 2, 2.7, 1.75, 0.45, 0.55, 1.9, -0.75, 0.5, 1.05);
        }
        if (this.nextRand() < 0.32 * densityScale) {
          this.spawnSmokePuff(
            bf.x + (this.nextRand() - 0.5) * 0.22,
            bf.y + 0.35,
            bf.z + (this.nextRand() - 0.5) * 0.22,
            0,
            windX,
            1.15,
            windZ,
            0.38,
            1.5,
            2.4,
            0.88,
            0.82,
            0.86,
          );
        }
        // Extra warm musical gold-rose sparkles during Spontaneous Bonfire Music Night!
        if (activeEventId === 'bonfire_music_night' && this.nextRand() < 0.85 * densityScale) {
          const isGold = this.nextRand() > 0.4;
          this.spawnBurst(
            bf.x + (this.nextRand() - 0.5) * 1.8,
            bf.y + 0.35,
            bf.z + (this.nextRand() - 0.5) * 1.8,
            0,
            2,
            isGold ? 2.6 : 2.3,
            isGold ? 2.0 : 1.05,
            isGold ? 0.65 : 1.95,
            0.65,
            1.8,
            -0.55,
            0.62,
            1.15,
          );
        }
      }

      // Bonfire Music Night event focus fallback sparkles
      if (activeEventId === 'bonfire_music_night' && snapshot.activeEvent && this.bonfireAnchors.length === 0) {
        const ev = snapshot.activeEvent;
        const ey = this.ctx.heightSampler.sampleSurfaceHeight(ev.focusX, ev.focusY);
        this.spawnBurst(ev.focusX, ey + 0.9, ev.focusY, 0, 2, 2.6, 1.9, 0.7, 1.0, 2.0, -0.6, 0.65, 1.1);
      }

      // Firefly Pollination Sparkles over pollinated outdoor crops!
      if (snapshot.crops.size > 0 && (activeEventId === 'firefly_migration' || this.birdhouseAnchors.length > 0)) {
        let emitted = 0;
        const maxCropSparkles = activeEventId === 'firefly_migration' ? 3 : 1;
        for (const crop of snapshot.crops.values()) {
          if (crop.layer !== 0) continue;
          if (this.nextRand() < (activeEventId === 'firefly_migration' ? 0.14 : 0.04) * densityScale) {
            const cx = crop.tx + 0.5;
            const cz = crop.ty + 0.5;
            const cy = this.ctx.heightSampler.sampleSurfaceHeight(cx, cz);
            this.spawnBurst(cx, cy + 0.45, cz, 0, 2, 1.4, 2.55, 1.55, 0.45, 1.25, -0.35, 0.52, 0.95);
            emitted++;
            if (emitted >= maxCropSparkles) break;
          }
        }
      }
    }

    // 4. Emit & step Chimney Curl-Smoke, Waterfall Base Spray Mist & Cavern Thermal Steam
    this.smokeEmitAccum += dt;
    if (this.smokeEmitAccum >= 0.14) {
      this.smokeEmitAccum = 0;
      const windX = snapshot.weather.windX * (0.4 + snapshot.weather.windSpeed * 2.2);
      const windZ = snapshot.weather.windZ * (0.4 + snapshot.weather.windSpeed * 2.2);

      if (onSurface) {
        for (let i = 0; i < this.chimneys.length; i++) {
          const ch = this.chimneys[i];
          if (this.nextRand() < ch.rate * 0.42 * densityScale) {
            this.spawnSmokePuff(
              ch.x + (this.nextRand() - 0.5) * 0.14,
              ch.y,
              ch.z + (this.nextRand() - 0.5) * 0.14,
              0,
              windX + (this.nextRand() - 0.5) * 0.22,
              1.05 + this.nextRand() * 0.42,
              windZ + (this.nextRand() - 0.5) * 0.22,
              0.44,
              1.72,
              2.8 + this.nextRand() * 0.9,
              0.9,
              0.86,
              0.92,
            );
          }
        }
      }
      for (let i = 0; i < this.mistAnchors.length; i++) {
        const m = this.mistAnchors[i];
        if (m.layer !== activeLayer) continue;
        if (this.nextRand() < 0.55 * densityScale) {
          this.spawnSmokePuff(
            m.x + (this.nextRand() - 0.5) * 0.6,
            m.y,
            m.z + (this.nextRand() - 0.5) * 0.6,
            m.layer,
            (this.nextRand() - 0.5) * 0.45,
            m.isThermal ? 0.85 : 0.55,
            (this.nextRand() - 0.5) * 0.45,
            0.48,
            1.65,
            1.9 + this.nextRand() * 0.8,
            m.isThermal ? 0.52 : 0.78,
            m.isThermal ? 0.94 : 0.92,
            m.isThermal ? 0.92 : 0.98,
          );
        }
      }
    }

    if (this.smokeMesh && this.smokeGeo && this.smokePosSizeArr && this.smokeColorAlphaArr) {
      let sCount = 0;
      const ps = this.smokePosSizeArr;
      const ca = this.smokeColorAlphaArr;
      for (let i = 0; i < MAX_SMOKE_PUFFS; i++) {
        const puff = this.smokePool[i];
        if (!puff.active) continue;
        puff.age += dt;
        if (puff.age >= puff.life) {
          puff.active = false;
          continue;
        }
        puff.x += puff.vx * dt;
        puff.y += puff.vy * dt;
        puff.z += puff.vz * dt;
        if (puff.layer !== activeLayer) continue;

        const t = puff.age / puff.life;
        // Gently expands upward while dissolving smoothly into the autumn breeze!
        const size = puff.startSize + (puff.endSize - puff.startSize) * Math.pow(t, 0.72);
        const fade = Math.sin(Math.min(1, t * 3.8) * Math.PI * 0.5) * Math.pow(1 - t, 1.45);
        const o4 = sCount * 4;
        ps[o4] = puff.x;
        ps[o4 + 1] = puff.y;
        ps[o4 + 2] = puff.z;
        ps[o4 + 3] = Math.max(0.05, size);

        ca[o4] = puff.r;
        ca[o4 + 1] = puff.g;
        ca[o4 + 2] = puff.b;
        ca[o4 + 3] = fade * 0.34;
        sCount++;
      }
      this.smokeGeo.instanceCount = sCount;
      this.smokeMesh.visible = sCount > 0;
      if (sCount > 0) {
        const psAttr = this.smokeGeo.getAttribute('aPosSize') as THREE.InstancedBufferAttribute;
        const caAttr = this.smokeGeo.getAttribute('aColorAlpha') as THREE.InstancedBufferAttribute;
        psAttr.clearUpdateRanges();
        psAttr.addUpdateRange(0, sCount * 4);
        psAttr.needsUpdate = true;
        caAttr.clearUpdateRanges();
        caAttr.addUpdateRange(0, sCount * 4);
        caAttr.needsUpdate = true;
      }
    }

    // 5. Decay Jagged 3D Lightning Bolt
    if (this.lightningMesh && this.lightningMat && this.lightningLife > 0) {
      this.lightningLife = Math.max(0, this.lightningLife - dt);
      const ratio = this.lightningLife / Math.max(0.01, this.lightningMaxLife);
      const flicker = ratio > 0.45 && ratio < 0.62 ? 0.35 : 1.0;
      this.lightningMat.opacity = Math.min(1, ratio * 1.5) * flicker;
      this.lightningMesh.visible = this.lightningLife > 0.005 && onSurface;
    }

    // 6. Wishing Sky Lanterns (floating gently upward from `wishing_lantern_arch` at Dusk,
    //    `bonfire_music_night`, `frozen_river_lantern_walk`, and All Hallows' Festival!)
    if (this.skyLanternMesh) {
      const isEventLanterns =
        activeEventId === 'bonfire_music_night' || activeEventId === 'frozen_river_lantern_walk';
      const isFestivalLanterns =
        snapshot.moonModifier === 'all_hallows' ||
        (snapshot.phase === 'night' && snapshot.day % 4 === 0);
      const isArchDuskLanterns =
        this.archAnchors.length > 0 && (snapshot.phase === 'dusk' || snapshot.phase === 'night');
      const showLanterns = onSurface && (isEventLanterns || isFestivalLanterns || isArchDuskLanterns);
      this.skyLanternMesh.visible = showLanterns;
      if (showLanterns) {
        const baseCount =
          isFestivalLanterns || isEventLanterns
            ? MAX_SKY_LANTERNS
            : Math.min(MAX_SKY_LANTERNS, this.archAnchors.length * 10);
        const count = Math.max(4, Math.floor(baseCount * densityScale));
        this.skyLanternMesh.count = count;
        const speedScale = reducedMotion ? 0.35 : 1.0;
        const focusX = snapshot.activeEvent ? snapshot.activeEvent.focusX : snapshot.cabinCenterX;
        const focusZ = snapshot.activeEvent ? snapshot.activeEvent.focusY : snapshot.cabinCenterY;
        const focusH = this.ctx.heightSampler.sampleSurfaceHeight(focusX, focusZ);
        const wDriftX = snapshot.weather.windX * (0.6 + snapshot.weather.windSpeed * 2.2);
        const wDriftZ = snapshot.weather.windZ * (0.6 + snapshot.weather.windSpeed * 2.2);

        for (let i = 0; i < count; i++) {
          const r1 = detHash(i * 53 + 1);
          const r2 = detHash(i * 53 + 2);
          const r3 = detHash(i * 53 + 3);
          const rise = ((time * speedScale * (0.042 + r3 * 0.028) + r1) % 1.0);

          let ox = focusX;
          let oz = focusZ;
          let oy = focusH;
          let spread = 2.5 + r3 * 14.5;

          // Release wishing lanterns directly upward from `wishing_lantern_arch` gates!
          if (this.archAnchors.length > 0 && (!isFestivalLanterns || i % 2 === 0)) {
            const arch = this.archAnchors[i % this.archAnchors.length];
            ox = arch.x;
            oz = arch.z;
            oy = arch.y;
            spread = 0.45 + r3 * 2.2;
          } else if (activeEventId === 'bonfire_music_night' && this.bonfireAnchors.length > 0) {
            const bf = this.bonfireAnchors[i % this.bonfireAnchors.length];
            ox = bf.x;
            oz = bf.z;
            oy = bf.y;
            spread = 1.4 + r3 * 6.5;
          }

          const ang = r2 * Math.PI * 2 + time * 0.05 * speedScale;
          const swayX = Math.sin(time * 0.8 * speedScale + i) * (reducedMotion ? 0.14 : 0.42);
          const swayZ = Math.cos(time * 0.7 * speedScale + i) * (reducedMotion ? 0.14 : 0.42);
          const lx = ox + Math.cos(ang) * spread + swayX + wDriftX * rise * 3.5;
          const lz = oz + Math.sin(ang) * spread + swayZ + wDriftZ * rise * 3.5;
          const ly = oy + 0.6 + rise * 16.5;

          DUMMY.position.set(lx, ly, lz);
          DUMMY.rotation.set(
            Math.sin(time * speedScale + i) * (reducedMotion ? 0.02 : 0.08),
            time * 0.35 * speedScale + i,
            0,
          );
          const fade = Math.min(1, rise * 5) * Math.min(1, (1 - rise) * 4);
          DUMMY.scale.setScalar(0.85 * fade);
          DUMMY.updateMatrix();
          this.skyLanternMesh.setMatrixAt(i, DUMMY.matrix);
        }
        this.skyLanternMesh.instanceMatrix.needsUpdate = true;
      }
    }

    // 7. Ambient Raindrop Ripples on Streams & Ponds during Drizzle / Thunderstorm
    if (onSurface && snapshot.weather.rainIntensity > 0.25 && this.waterTiles.length > 0) {
      this.rainRippleAccum += dt * snapshot.weather.rainIntensity * 12 * densityScale;
      while (this.rainRippleAccum >= 1) {
        this.rainRippleAccum -= 1;
        const wt = this.waterTiles[Math.floor(this.nextRand() * this.waterTiles.length)];
        this.spawnRipple(
          wt[0] + (this.nextRand() - 0.5) * 0.65,
          wt[1] + 0.08,
          wt[2] + (this.nextRand() - 0.5) * 0.65,
          0,
          0.08,
          0.62,
          0.72,
          0.92,
          1.15,
          0.55,
        );
      }
    }

    // 8. Step Burst Sparks Pool
    if (this.burstMesh) {
      let bCount = 0;
      for (let i = 0; i < MAX_BURST_PARTICLES; i++) {
        const pt = this.burstPool[i];
        if (!pt.active) continue;
        pt.age += dt;
        if (pt.age >= pt.life) {
          pt.active = false;
          continue;
        }
        pt.vy -= pt.gravity * dt;
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.z += pt.vz * dt;
        if (pt.layer !== activeLayer) continue;

        const t = pt.age / pt.life;
        const sc = pt.size * (1 - t);
        DUMMY.position.set(pt.x, pt.y, pt.z);
        DUMMY.rotation.set(pt.age * 5, pt.age * 7, 0);
        DUMMY.scale.setScalar(Math.max(0.01, sc));
        DUMMY.updateMatrix();
        this.burstMesh.setMatrixAt(bCount, DUMMY.matrix);
        SCRATCH_COLOR.setRGB(pt.r * (1 - t * 0.4), pt.g * (1 - t * 0.4), pt.b * (1 - t * 0.4));
        this.burstMesh.setColorAt(bCount, SCRATCH_COLOR);
        bCount++;
      }
      this.burstMesh.count = bCount;
      this.burstMesh.visible = bCount > 0;
      if (bCount > 0) {
        this.burstMesh.instanceMatrix.needsUpdate = true;
        if (this.burstMesh.instanceColor) this.burstMesh.instanceColor.needsUpdate = true;
      }
    }

    // 9. Step Expanding Ground / Water Ripple Rings Pool
    if (this.rippleMesh) {
      let rCount = 0;
      for (let i = 0; i < MAX_RIPPLES; i++) {
        const rp = this.ripplePool[i];
        if (!rp.active) continue;
        rp.age += dt;
        if (rp.age >= rp.life) {
          rp.active = false;
          continue;
        }
        if (rp.layer !== activeLayer) continue;
        const t = rp.age / rp.life;
        const ease = 1 - (1 - t) * (1 - t);
        const rad = rp.startR + (rp.endR - rp.startR) * ease;
        const fade = 1 - t;
        DUMMY.position.set(rp.x, rp.y, rp.z);
        DUMMY.rotation.set(0, 0, 0);
        DUMMY.scale.set(rad, 1, rad);
        DUMMY.updateMatrix();
        this.rippleMesh.setMatrixAt(rCount, DUMMY.matrix);
        SCRATCH_COLOR.setRGB(rp.r * fade, rp.g * fade, rp.b * fade);
        this.rippleMesh.setColorAt(rCount, SCRATCH_COLOR);
        rCount++;
      }
      this.rippleMesh.count = rCount;
      this.rippleMesh.visible = rCount > 0;
      if (rCount > 0) {
        this.rippleMesh.instanceMatrix.needsUpdate = true;
        if (this.rippleMesh.instanceColor) this.rippleMesh.instanceColor.needsUpdate = true;
      }
    }
  }

  dispose(): void {
    const rm = (o: THREE.Object3D | null): void => {
      o?.parent?.remove(o);
    };
    rm(this.rainMesh);
    rm(this.leafMesh);
    rm(this.fireflyPoints);
    rm(this.sporePoints);
    rm(this.smokeMesh);
    rm(this.fireMesh);
    rm(this.lightningMesh);
    rm(this.skyLanternMesh);
    rm(this.burstMesh);
    rm(this.rippleMesh);

    this.rainGeo?.dispose();
    this.rainMat?.dispose();
    this.leafGeo?.dispose();
    this.leafMat?.dispose();
    this.fireflyGeo?.dispose();
    this.fireflyMat?.dispose();
    this.sporeGeo?.dispose();
    this.sporeMat?.dispose();
    this.smokeGeo?.dispose();
    this.smokeMat?.dispose();
    this.fireMesh?.dispose();
    this.fireGeo?.dispose();
    this.fireMat?.dispose();
    this.lightningGeo?.dispose();
    this.lightningMat?.dispose();
    this.skyLanternMesh?.dispose();
    this.skyLanternGeo?.dispose();
    this.skyLanternMat?.dispose();
    this.burstMesh?.dispose();
    this.burstGeo?.dispose();
    this.burstMat?.dispose();
    this.rippleMesh?.dispose();
    this.rippleGeo?.dispose();
    this.rippleMat?.dispose();

    this.ctx = null;
  }
}
