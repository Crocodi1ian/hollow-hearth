import * as THREE from 'three';
import type { LightingUniforms } from '../types.ts';
import { GLSL_NOISE_HELPERS } from './noise.glsl.ts';

export interface CavernMaterialBundle {
  readonly material: THREE.MeshStandardMaterial;
  readonly uCavernColorTex: { value: THREE.DataTexture };
  readonly uCavernMetaTex: { value: THREE.DataTexture };
  readonly uCamTarget: { value: THREE.Vector3 };
}

/**
 * Organic Sculpted Cutaway Subterranean Cavern Material (`MeshStandardMaterial` + `onBeforeCompile`).
 *
 * Eliminates every RW-1 defect:
 * - Samples `LinearFilter` `uCavernColorTex` (smoothly pre-blurred biome floor RGB + lightField A)
 *   and `uCavernMetaTex` (`R = smoothWater`, `G = cobblePath`, `B = smoothLightField`, `A = smoothSolid`)
 *   -> ZERO razor-sharp vertical biome seams!
 * - Multi-octave horizontal triplanar basalt rock stratification (ZERO blurry polka-dot blobs!)
 * - Shaded dark slate-indigo cutaway plateau caps (`#151b2e`–`#232d48`) with a crisp carved bevel
 *   rim highlight along chamber lips (NEVER unshaded `#000000` black squares!)
 *
 * Custom vertex attribute `aCavernMask`:
 * - `x`: smooth cliff wall rise (`0.0` = cavern floor .. `0.1..0.88` = sculpted basalt cliff .. `1.0` = cutaway plateau cap)
 * - `y`: baked ambient occlusion (`0.55..1.0`, softly darkened along floor-wall cove creases)
 * - `z`: chamfered cutaway lip highlight mask (`0.0..1.0`, peaks cleanly along carved chamber rims)
 */
export function createCavernMaterial(
  uniforms: LightingUniforms,
  cavernColorTex: THREE.DataTexture,
  cavernMetaTex: THREE.DataTexture,
): CavernMaterialBundle {
  const uCavernColorTex = { value: cavernColorTex };
  const uCavernMetaTex = { value: cavernMetaTex };
  const uCamTarget = { value: new THREE.Vector3(40, -6, 40) };

  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.82,
    metalness: 0.08,
    side: THREE.FrontSide,
  });

  material.customProgramCacheKey = () => 'hh_cavern_v5_0';

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uReducedMotion = uniforms.uReducedMotion;
    shader.uniforms.uWorldSize = uniforms.uWorldSize;
    shader.uniforms.uLightmapTex = uniforms.uLightmapTex;
    shader.uniforms.uCavernColorTex = uCavernColorTex;
    shader.uniforms.uCavernMetaTex = uCavernMetaTex;
    shader.uniforms.uCamTarget = uCamTarget;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
#include <common>
uniform vec3 uCamTarget;
attribute vec3 aCavernMask;
varying vec3 vHhCavWorldPos;
varying vec3 vHhCavNormal;
varying vec3 vHhCavMask;
varying float vHhFgCut;
`,
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
#include <begin_vertex>
// BUG-6 Fix: Gently lower camera-side foreground cavern cutaway rim walls near the viewing
// frustum so cave chambers, lanterns, and villagers are NEVER occluded at any orbital yaw!
vec4 hhCavPreWorld = modelMatrix * vec4(transformed, 1.0);
vec2 hhToCamXZ = cameraPosition.xz - uCamTarget.xz;
float hhCamDistXZ = max(0.001, length(hhToCamXZ));
vec2 hhCamFwd = hhToCamXZ / hhCamDistXZ;
vec2 hhRelXZ = hhCavPreWorld.xz - uCamTarget.xz;
float hhFgDepth = dot(hhRelXZ, hhCamFwd);
float hhLateral = abs(dot(hhRelXZ, vec2(-hhCamFwd.y, hhCamFwd.x)));
float hhFgStart = smoothstep(-0.6, 3.8, hhFgDepth);
float hhCorridor = 1.0 - smoothstep(10.5, 22.0, hhLateral);
float hhNearLens = smoothstep(22.0, 8.5, length(cameraPosition.xz - hhCavPreWorld.xz));
float hhFgDrop = clamp(max(hhFgStart * hhCorridor, hhNearLens * 0.9), 0.0, 1.0);
float hhWallHeightMask = smoothstep(0.08, 0.92, aCavernMask.x);
transformed.y -= hhWallHeightMask * hhFgDrop * 2.02;
vHhFgCut = hhWallHeightMask * hhFgDrop;
`,
      )
      .replace(
        '#include <project_vertex>',
        /* glsl */ `
#include <project_vertex>
vec4 hhCavPos4 = modelMatrix * vec4(transformed, 1.0);
vHhCavWorldPos = hhCavPos4.xyz;
vHhCavNormal = normalize(mat3(modelMatrix) * objectNormal);
vHhCavMask = aCavernMask;
`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
#include <common>
uniform float uTime;
uniform float uReducedMotion;
uniform vec2 uWorldSize;
uniform sampler2D uLightmapTex;
uniform sampler2D uCavernColorTex;
uniform sampler2D uCavernMetaTex;

varying vec3 vHhCavWorldPos;
varying vec3 vHhCavNormal;
varying vec3 vHhCavMask;
varying float vHhFgCut;

${GLSL_NOISE_HELPERS}
`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
#include <color_fragment>

vec2 wp = vHhCavWorldPos.xz;
vec2 worldUV = clamp(wp / max(uWorldSize, vec2(1.0)), vec2(0.002), vec2(0.998));

// Smooth bilinear biome floor color & lightfield (ZERO vertical seams!)
vec4 cavColorSample = texture2D(uCavernColorTex, worldUV);
vec4 cavMeta = texture2D(uCavernMetaTex, worldUV);

vec3 smoothBiomeFloor = cavColorSample.rgb;
float smoothLightField = cavColorSample.a * 2.0;
float smoothWater = cavMeta.r;
float smoothPath = cavMeta.g;

float cliffRise = clamp(vHhCavMask.x, 0.0, 1.0);
float bakedAo = clamp(vHhCavMask.y, 0.4, 1.0);
float rimLip = clamp(vHhCavMask.z, 0.0, 1.0);

float rockMacro = hhFbm3(wp * 0.42);
float rockFine = hhFbm3(wp * 1.65 + vec2(7.3, 13.1));

// 1. Walkable sculpted cavern floor
vec3 floorAlbedo = smoothBiomeFloor * mix(0.84, 1.18, rockMacro * 0.65 + rockFine * 0.35);

// Underground stone cobble path (smoothly blended)
if (smoothPath > 0.08) {
  vec2 stoneUv = fract(wp) * 3.0;
  float paver = 1.0 - smoothstep(0.30, 0.44, length(fract(stoneUv) - 0.5));
  vec3 cobbleCol = mix(vec3(0.055, 0.062, 0.095), vec3(0.145, 0.165, 0.225), paver);
  floorAlbedo = mix(floorAlbedo, cobbleCol, smoothstep(0.15, 0.65, smoothPath) * 0.78);
}

// Damp glowing mineral terrace around sunken Thermal Spring basins
if (smoothWater > 0.02) {
  float rimBand = smoothstep(0.02, 0.24, smoothWater);
  vec3 mineralStone = mix(vec3(0.045, 0.135, 0.165), vec3(0.085, 0.245, 0.265), rockFine);
  floorAlbedo = mix(floorAlbedo, mineralStone, rimBand * 0.82);
}

// 2. Sculpted stratified basalt cavern walls (horizontal triplanar FBM bands — ZERO polka dots!)
float strataPos = vHhCavWorldPos.y * 2.9 + rockMacro * 1.45;
float strataBand = hhFbm3(vec2(strataPos, (wp.x - wp.y) * 0.32));
float strataCrevice = sin(strataPos * 3.2) * 0.5 + 0.5;
vec3 basaltDeep = vec3(0.036, 0.040, 0.072);
vec3 basaltMid = mix(vec3(0.078, 0.084, 0.138), smoothBiomeFloor * 0.92, 0.42);
vec3 basaltLedge = vec3(0.125, 0.136, 0.205);
vec3 wallAlbedo = mix(basaltDeep, basaltMid, strataBand * 0.72 + strataCrevice * 0.28);
wallAlbedo = mix(wallAlbedo, basaltLedge, smoothstep(0.62, 0.88, strataBand) * 0.45);

// 3. Shaded dark slate-indigo cutaway plateau cap (NEVER unshaded pitch-black #000000!)
vec3 capDark = vec3(0.022, 0.029, 0.058);
vec3 capSlate = vec3(0.042, 0.054, 0.098);
vec3 capAlbedo = mix(capDark, capSlate, rockMacro * 0.65 + rockFine * 0.35);
// Subtle architectural bevel rim highlight tracing every carved cavern chamber silhouette
vec3 rimTrimCol = vec3(0.115, 0.155, 0.255);
capAlbedo = mix(capAlbedo, rimTrimCol, clamp(rimLip * 0.75 + vHhFgCut * 0.28, 0.0, 0.92));

// Smooth blend: Floor (0..0.14) -> Basalt Wall (0.14..0.88) -> Cutaway Cap (0.88..1.0)
float wallMix = smoothstep(0.06, 0.26, cliffRise);
float capMix = smoothstep(0.84, 0.96, cliffRise);
vec3 cavAlbedo = mix(floorAlbedo, wallAlbedo, wallMix);
cavAlbedo = mix(cavAlbedo, capAlbedo, capMix);
cavAlbedo *= bakedAo;

// Roughness: matte chiseled stone with damp sheen in thermal basins & subtle crystal wall glint
float cavRough = mix(0.84, 0.78, wallMix);
cavRough = mix(cavRough, 0.88, capMix);
cavRough = mix(cavRough, 0.26, smoothstep(0.04, 0.28, smoothWater) * (1.0 - wallMix));

vec4 cavLm = texture2D(uLightmapTex, worldUV);
diffuseColor.rgb *= cavAlbedo;
`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `
#include <roughnessmap_fragment>
roughnessFactor = cavRough;
`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `
#include <emissivemap_fragment>
// Smooth atmospheric crystal/lantern bounce on floors & walls + legible slate rim on cutaway caps
float cavPulse = 1.0 + 0.03 * mix(1.0, 0.2, uReducedMotion) * sin(uTime * 2.6 + wp.x * 0.35 + wp.y * 0.4);
vec3 lmGlow = cavLm.rgb * 2.05 * cavPulse;
float chamberMask = 1.0 - capMix;

// Soft indirect chamber luminescence from lightField + crystal/lantern lightmap
vec3 ambientChamber = smoothBiomeFloor * clamp(smoothLightField, 0.0, 1.4) * 0.42;
vec3 chamberEmit = cavAlbedo * (lmGlow * 1.35) + lmGlow * 0.15 + ambientChamber;

// Subtle dark-slate ambient lift & crisp rim highlight on cutaway rock tops (zero pitch-black void!)
vec3 capEmit = vec3(0.014, 0.020, 0.040) + vec3(0.055, 0.082, 0.145) * rimLip;

totalEmissiveRadiance += mix(capEmit, chamberEmit, chamberMask);
`,
      );
  };

  return { material, uCavernColorTex, uCavernMetaTex, uCamTarget };
}
