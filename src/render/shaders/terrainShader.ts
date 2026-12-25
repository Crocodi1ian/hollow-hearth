import * as THREE from 'three';
import { BIOME_DEFS } from '../../content/biomes.ts';
import type { LightingUniforms } from '../types.ts';
import { GLSL_NOISE_HELPERS } from './noise.glsl.ts';

export interface TerrainMaterialBundle {
  readonly material: THREE.MeshStandardMaterial;
  readonly uTileTex: { value: THREE.DataTexture };
  readonly uElevTex: { value: THREE.DataTexture };
}

function buildBiomeColorTableGlsl(): string {
  const linearGround: string[] = [];
  const linearAlt: string[] = [];
  const c = new THREE.Color();

  for (let i = 0; i < 8; i++) {
    const def = BIOME_DEFS[i] ?? BIOME_DEFS[1];
    // Lift dark Rev 3 flat hexes gently for true 3D directional lighting + AgX vibrancy
    c.set(def.paletteReclaimed.ground);
    if (i > 0) {
      c.offsetHSL(0, 0.06, 0.05);
    }
    linearGround.push(`vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`);

    c.set(def.paletteReclaimed.groundAlt);
    if (i > 0) {
      c.offsetHSL(0, 0.05, 0.04);
    }
    linearAlt.push(`vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`);
  }

  return /* glsl */ `
vec3 hhBiomeBase(int idx, float patchNoise) {
  vec3 g = ${linearGround[1]};
  vec3 a = ${linearAlt[1]};
  if (idx == 0) { g = ${linearGround[0]}; a = ${linearAlt[0]}; }
  else if (idx == 1) { g = ${linearGround[1]}; a = ${linearAlt[1]}; }
  else if (idx == 2) { g = ${linearGround[2]}; a = ${linearAlt[2]}; }
  else if (idx == 3) { g = ${linearGround[3]}; a = ${linearAlt[3]}; }
  else if (idx == 4) { g = ${linearGround[4]}; a = ${linearAlt[4]}; }
  else if (idx == 5) { g = ${linearGround[5]}; a = ${linearAlt[5]}; }
  else if (idx == 6) { g = ${linearGround[6]}; a = ${linearAlt[6]}; }
  else if (idx == 7) { g = ${linearGround[7]}; a = ${linearAlt[7]}; }
  return mix(a, g, patchNoise);
}
`;
}

/**
 * Stylized 3D Storybook Terrain Material (`MeshStandardMaterial` + `onBeforeCompile`).
 *
 * Preserves full Three.js `PCFSoftShadowMap`, `DirectionalLight`, `HemisphereLight`, and
 * pooled `PointLight` PBR shading while adding:
 * - Seamless 4-corner noise-perturbed biome splatting (zero 90° blocky tile seams!)
 * - Triplanar-style horizontal basalt/slate cliff stratification (`slope > 0.45`)
 * - Crisp tilled/watered farm furrows, cobblestone paths, switchback trails & timber piers
 * - Rain wetness darkening + flat-terrain reflective rain puddles w/ animated raindrop rings
 * - Moonlit Frost crystalline highland rim (melted near warm hearths)
 * - Translucent cool-twilight Miasma desaturation (NEVER opaque black/purple void!)
 * - 200+ dynamic lantern/hearth ground bounce via `uLightmapTex`
 * - Smooth top-down cutaway slice during Surface <-> Cavern transition
 */
export function createTerrainMaterial(
  uniforms: LightingUniforms,
  tileTex: THREE.DataTexture,
  elevTex: THREE.DataTexture,
): TerrainMaterialBundle {
  const uTileTex = { value: tileTex };
  const uElevTex = { value: elevTex };
  const biomeTableGlsl = buildBiomeColorTableGlsl();

  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.04,
    side: THREE.FrontSide,
  });

  material.customProgramCacheKey = () => 'hh_terrain_v5_0';

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uRainIntensity = uniforms.uRainIntensity;
    shader.uniforms.uFrostIntensity = uniforms.uFrostIntensity;
    shader.uniforms.uLightningFlash = uniforms.uLightningFlash;
    shader.uniforms.uReduceFlashes = uniforms.uReduceFlashes;
    shader.uniforms.uReducedMotion = uniforms.uReducedMotion;
    shader.uniforms.uNightFactor = uniforms.uNightFactor;
    shader.uniforms.uTideHeight = uniforms.uTideHeight;
    shader.uniforms.uWorldSize = uniforms.uWorldSize;
    shader.uniforms.uFieldTex = uniforms.uFieldTex;
    shader.uniforms.uLightmapTex = uniforms.uLightmapTex;
    shader.uniforms.uChemTex = uniforms.uChemTex;
    shader.uniforms.uCavernBlend = uniforms.uCavernBlend;
    shader.uniforms.uTileTex = uTileTex;
    shader.uniforms.uElevTex = uElevTex;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
#include <common>
varying vec3 vHhWorldPos;
varying vec3 vHhWorldNormal;
`,
      )
      .replace(
        '#include <project_vertex>',
        /* glsl */ `
#include <project_vertex>
vec4 hhWorldPos4 = modelMatrix * vec4(transformed, 1.0);
vHhWorldPos = hhWorldPos4.xyz;
vHhWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
#include <common>
uniform float uTime;
uniform float uRainIntensity;
uniform float uFrostIntensity;
uniform float uLightningFlash;
uniform float uReduceFlashes;
uniform float uReducedMotion;
uniform float uNightFactor;
uniform float uTideHeight;
uniform vec2 uWorldSize;
uniform sampler2D uFieldTex;
uniform sampler2D uLightmapTex;
uniform sampler2D uChemTex;
uniform float uCavernBlend;
uniform sampler2D uTileTex;
uniform sampler2D uElevTex;

varying vec3 vHhWorldPos;
varying vec3 vHhWorldNormal;

${GLSL_NOISE_HELPERS}
${biomeTableGlsl}
`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
#include <color_fragment>

// Animated top-down cutaway wipe during Surface <-> Cavern transition
if (uCavernBlend > 0.015) {
  float cutHeight = mix(19.0, -4.5, uCavernBlend);
  if (vHhWorldPos.y > cutHeight) {
    discard;
  }
}

vec2 wp = vHhWorldPos.xz;
vec2 worldUV = clamp(wp / max(uWorldSize, vec2(1.0)), vec2(0.001), vec2(0.999));

// Exact tile metadata for crisp paths, tilled plots, piers & stream beds
vec2 exactCell = clamp(floor(wp), vec2(0.0), uWorldSize - vec2(1.0));
vec4 exactTile = texture2D(uTileTex, (exactCell + 0.5) / uWorldSize);
int exactTerrain = int(exactTile.g * 255.0 + 0.5);
int tileFlags = int(exactTile.b * 255.0 + 0.5);
vec2 tileLocal = fract(wp);

// 4-corner noise-perturbed biome splatting (eliminates Rev 3 90° biome stairs!)
vec2 warp = vec2(
  hhValueNoise(wp * 0.68 + vec2(3.1, 7.4)) - 0.5,
  hhValueNoise(wp * 0.68 + vec2(19.7, 11.3)) - 0.5
) * 0.86;
vec2 splatPos = wp - 0.5 + warp;
vec2 c0 = floor(splatPos);
vec2 cf = fract(splatPos);
vec2 cw = cf * cf * (3.0 - 2.0 * cf);

vec2 uv00 = clamp((c0 + vec2(0.5, 0.5)) / uWorldSize, vec2(0.001), vec2(0.999));
vec2 uv10 = clamp((c0 + vec2(1.5, 0.5)) / uWorldSize, vec2(0.001), vec2(0.999));
vec2 uv01 = clamp((c0 + vec2(0.5, 1.5)) / uWorldSize, vec2(0.001), vec2(0.999));
vec2 uv11 = clamp((c0 + vec2(1.5, 1.5)) / uWorldSize, vec2(0.001), vec2(0.999));

int b00 = int(texture2D(uTileTex, uv00).r * 255.0 + 0.5);
int b10 = int(texture2D(uTileTex, uv10).r * 255.0 + 0.5);
int b01 = int(texture2D(uTileTex, uv01).r * 255.0 + 0.5);
int b11 = int(texture2D(uTileTex, uv11).r * 255.0 + 0.5);

float patchN = hhFbm3(wp * 0.42);
float microGrass = hhValueNoise(wp * 2.8);
vec3 col00 = hhBiomeBase(b00, patchN);
vec3 col10 = hhBiomeBase(b10, patchN);
vec3 col01 = hhBiomeBase(b01, patchN);
vec3 col11 = hhBiomeBase(b11, patchN);

vec3 hhAlbedo = mix(mix(col00, col10, cw.x), mix(col01, col11, cw.x), cw.y);
// Soft painterly ground texture variation (warm tufts / autumn leaf dappling)
hhAlbedo *= mix(0.88, 1.12, microGrass);

// Coastal beach sand & wet tidal band near sea level
float sandBand = 1.0 - smoothstep(0.18, 1.05, vHhWorldPos.y - (patchN - 0.5) * 0.35);
vec3 drySand = vec3(0.24, 0.21, 0.16);
vec3 wetSand = vec3(0.11, 0.10, 0.085);
float wetShore = 1.0 - smoothstep(uTideHeight - 0.1, uTideHeight + 0.42, vHhWorldPos.y);
vec3 shoreCol = mix(drySand, wetSand, wetShore);
hhAlbedo = mix(hhAlbedo, shoreCol, sandBand * 0.85);

// Organic smooth freshwater stream & pond pebble bed (eliminates blocky tile steps!)
float smoothWaterDepth = texture2D(uElevTex, worldUV).b * 2.5;
float streamBedMask = smoothstep(0.03, 0.24, smoothWaterDepth + (patchN - 0.5) * 0.09);
if (streamBedMask > 0.01) {
  float pebbles = hhValueNoise(wp * 4.5);
  vec3 bedCol = mix(vec3(0.052, 0.074, 0.088), vec3(0.115, 0.145, 0.148), pebbles);
  hhAlbedo = mix(hhAlbedo, bedCol, streamBedMask * 0.84);
}

// Switchback hillside trail gravel
if (exactTerrain == 12) {
  float gravel = hhValueNoise(wp * 5.2);
  vec3 trailCol = mix(vec3(0.16, 0.125, 0.095), vec3(0.24, 0.19, 0.14), gravel);
  hhAlbedo = mix(hhAlbedo, trailCol, 0.65);
}

// Slope-driven horizontal basalt/slate cliff stratification (slope = |grad h| > 0.45)
vec3 wn = normalize(vHhWorldNormal);
float hhGrad = length(wn.xz) / max(0.06, wn.y);
float cliffMask = smoothstep(0.36, 0.72, hhGrad);
if (exactTerrain == 9) {
  cliffMask = max(cliffMask, 0.72);
}
if (cliffMask > 0.01) {
  float strataWobble = hhValueNoise(wp * 0.48) * 2.4;
  float band = sin(vHhWorldPos.y * 5.2 + strataWobble) * 0.5 + 0.5;
  float fineRock = hhValueNoise(vec2(vHhWorldPos.y * 3.6, (wp.x + wp.y) * 0.75));
  vec3 basaltDark = vec3(0.048, 0.044, 0.068);
  vec3 slateMid = vec3(0.115, 0.108, 0.142);
  vec3 cliffLip = vec3(0.165, 0.158, 0.185);
  vec3 cliffCol = mix(basaltDark, slateMid, band * 0.72 + fineRock * 0.28);
  // Subtle mossy ridge on upper bevel & glowing violet hint on high Obsidian Crags
  float highCrag = smoothstep(6.2, 10.5, vHhWorldPos.y);
  cliffCol = mix(cliffCol, cliffLip, smoothstep(0.55, 0.85, fineRock) * 0.35);
  cliffCol += vec3(0.055, 0.018, 0.095) * highCrag * smoothstep(0.76, 0.94, band);
  hhAlbedo = mix(hhAlbedo, cliffCol, cliffMask);
}

// Tile flags: Cobble Path (1), Tilled Soil (2), Watered (4), Fertile Loam (32), Path T2 (64), Pier (128)
bool hasPath = mod(floor(float(tileFlags) / 1.0), 2.0) >= 0.5;
bool hasTilled = mod(floor(float(tileFlags) / 2.0), 2.0) >= 0.5;
bool hasWatered = mod(floor(float(tileFlags) / 4.0), 2.0) >= 0.5;
bool hasFertile = mod(floor(float(tileFlags) / 32.0), 2.0) >= 0.5;
bool hasPathT2 = mod(floor(float(tileFlags) / 64.0), 2.0) >= 0.5;
bool hasPier = mod(floor(float(tileFlags) / 128.0), 2.0) >= 0.5;

float hhCustomRoughness = 0.88;

if (hasTilled) {
  vec2 dEdge = abs(tileLocal - 0.5);
  float padMask = 1.0 - smoothstep(0.39, 0.48, max(dEdge.x, dEdge.y));
  float furrow = sin(tileLocal.y * 25.1327) * 0.5 + 0.5;
  vec3 drySoil = mix(vec3(0.065, 0.036, 0.022), vec3(0.135, 0.075, 0.044), furrow);
  vec3 wetSoil = mix(vec3(0.026, 0.015, 0.010), vec3(0.062, 0.038, 0.024), furrow);
  vec3 soilCol = hasWatered ? wetSoil : drySoil;
  if (hasFertile) {
    soilCol += vec3(0.045, 0.032, 0.008) * furrow;
  }
  hhAlbedo = mix(hhAlbedo, soilCol, padMask * 0.94);
  if (hasWatered && padMask > 0.5) {
    hhCustomRoughness = 0.34;
  }
}

if (hasPath) {
  vec2 stoneUv = tileLocal * 3.0;
  vec2 stoneCell = floor(stoneUv);
  vec2 stoneFrac = fract(stoneUv) - 0.5;
  float jitter = hhHash21(exactCell * 3.0 + stoneCell);
  float stoneDist = length(stoneFrac + (vec2(jitter, fract(jitter * 7.3)) - 0.5) * 0.24);
  float paver = 1.0 - smoothstep(0.30, 0.42, stoneDist);
  vec3 grout = vec3(0.055, 0.052, 0.065);
  vec3 stoneTint = hasPathT2 ? vec3(0.24, 0.23, 0.27) : vec3(0.18, 0.17, 0.21);
  vec3 cobbleCol = mix(grout, stoneTint * mix(0.84, 1.14, jitter), paver);
  float pathEdge = 1.0 - smoothstep(0.41, 0.49, max(abs(tileLocal.x - 0.5), abs(tileLocal.y - 0.5)));
  hhAlbedo = mix(hhAlbedo, cobbleCol, pathEdge * 0.9);
  hhCustomRoughness = mix(hhCustomRoughness, 0.72, pathEdge * paver);
}

if (hasPier) {
  float plank = sin(tileLocal.x * 31.4159) * 0.5 + 0.5;
  vec3 woodCol = mix(vec3(0.085, 0.052, 0.032), vec3(0.165, 0.108, 0.065), plank);
  hhAlbedo = mix(hhAlbedo, woodCol, 0.92);
  hhCustomRoughness = 0.74;
}

// Dynamic GPU Field Texture (R=wetness, G=islandMiasma, B=seaFog, A=ward)
// and Chemistry Texture (R=ash, G=ice/frost, B=fire/heat, A=fertility/aroma)
vec4 hhField = texture2D(uFieldTex, worldUV);
vec4 hhLight = texture2D(uLightmapTex, worldUV);
vec4 hhChem = texture2D(uChemTex, worldUV);
float hhAsh = clamp(hhChem.r, 0.0, 1.0);
float hhChemIce = clamp(hhChem.g, 0.0, 1.0);
float hhFireHeat = clamp(hhChem.b, 0.0, 1.0);
float hhFertAroma = clamp(hhChem.a, 0.0, 1.0);

float hhWetness = clamp(hhField.r, 0.0, 1.0) * (1.0 - hhFireHeat * 0.62);
float hhMiasma = clamp(hhField.g, 0.0, 1.0);
float hhSeaFog = clamp(hhField.b, 0.0, 1.0);

// Warm Ash-Enriched Soil (charcoal-rich fertile loam flecked with subtle ember-gold)
if (hhAsh > 0.02) {
  float ashGrain = hhValueNoise(wp * 5.8);
  float emberSpeck = smoothstep(0.78, 0.96, hhValueNoise(wp * 11.2));
  vec3 ashLoam = mix(vec3(0.044, 0.036, 0.038), vec3(0.105, 0.082, 0.072), ashGrain);
  ashLoam += vec3(0.24, 0.13, 0.045) * emberSpeck * (0.45 + 0.55 * hhAsh);
  hhAlbedo = mix(hhAlbedo, ashLoam, clamp(hhAsh * 0.82, 0.0, 0.82));
  hhCustomRoughness = mix(hhCustomRoughness, 0.92, hhAsh * 0.55);
} else if (hhFertAroma > 0.15) {
  // Subtle warm lush meadow lift on alluvial / pollinated fertile blooms
  hhAlbedo *= mix(vec3(1.0), vec3(1.08, 1.06, 0.94), clamp((hhFertAroma - 0.15) * 0.55, 0.0, 0.35));
}

// Rain wetness darkening & flat-terrain puddles
float hhFlat = 1.0 - smoothstep(0.08, 0.28, hhGrad);
float hhPuddleNoise = hhFbm3(wp * 0.34 + vec2(4.7, 9.2));
float hhPuddle = smoothstep(0.46, 0.65, hhPuddleNoise) * hhFlat * smoothstep(0.22, 0.72, hhWetness) * step(0.42, vHhWorldPos.y);
hhAlbedo *= mix(1.0, 0.70, hhWetness * 0.82);
hhAlbedo = mix(hhAlbedo, hhAlbedo * 0.62 + vec3(0.025, 0.035, 0.052), hhPuddle * 0.75);
hhCustomRoughness = mix(hhCustomRoughness, 0.38, hhWetness * 0.72);
hhCustomRoughness = mix(hhCustomRoughness, 0.11, hhPuddle);

// Moonlit Frost & Chemistry Ice/Rime crystal crust (melted cleanly around bonfires, fires & hearths!)
if (uFrostIntensity > 0.01 || hhChemIce > 0.04) {
  float elevFrost = smoothstep(2.6, 8.2, vHhWorldPos.y);
  float crestFrost = smoothstep(0.55, 0.92, wn.y) * 0.55 + elevFrost * 0.75;
  float warmthMelt = clamp(hhLight.a * 1.45 + hhFireHeat * 1.45, 0.0, 0.96);
  float weatherFrost = crestFrost * uFrostIntensity;
  float chemFrost = smoothstep(0.08, 0.62, hhChemIce) * 0.92;
  float frostMask = clamp(max(weatherFrost, chemFrost) * (1.0 - warmthMelt), 0.0, 0.86);
  float sparkle = smoothstep(0.72, 0.95, hhValueNoise(wp * 7.5));
  vec3 frostCol = vec3(0.56, 0.74, 0.92) + vec3(0.30, 0.36, 0.44) * sparkle;
  hhAlbedo = mix(hhAlbedo, frostCol, frostMask);
  hhCustomRoughness = mix(hhCustomRoughness, 0.24, frostMask * 0.75);
}

// Deep cool moonlit night grade on unlit ground so warm amber hearth pools glow dramatically!
if (uNightFactor > 0.02) {
  float warmLitMask = clamp(hhLight.a * 1.85, 0.0, 1.0);
  vec3 moonlitTint = hhAlbedo * vec3(0.34, 0.44, 0.76);
  hhAlbedo = mix(hhAlbedo, moonlitTint, uNightFactor * (1.0 - warmLitMask * 0.88));
}

// Translucent Miasma desaturation (cool moonlit twilight indigo — NEVER opaque solid purple void!)
if (hhMiasma > 0.02) {
  float luma = dot(hhAlbedo, vec3(0.299, 0.587, 0.114));
  vec3 desat = mix(hhAlbedo, vec3(luma), 0.56);
  vec3 miasmaSlate = desat * vec3(0.64, 0.68, 0.90) + vec3(0.012, 0.014, 0.036);
  hhAlbedo = mix(hhAlbedo, miasmaSlate, hhMiasma * 0.72);
}

// Bioluminescent Spectral Sea-Fog coastal teal sheen on lowlands
float hhLowlandMask = 1.0 - smoothstep(2.4, 5.2, vHhWorldPos.y);
if (hhSeaFog > 0.04) {
  hhAlbedo = mix(hhAlbedo, hhAlbedo * 0.65 + vec3(0.02, 0.24, 0.25), hhSeaFog * hhLowlandMask * 0.68);
}

diffuseColor.rgb *= hhAlbedo;
`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `
#include <roughnessmap_fragment>
roughnessFactor = hhCustomRoughness;
`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `
#include <emissivemap_fragment>
// 200+ O(1) warm/teal lantern & shrine lightmap ground bounce + puddle reflections
float hhMotionAmp = mix(1.0, 0.22, uReducedMotion);
float hhFlicker = 1.0 + 0.03 * hhMotionAmp * sin(uTime * 7.2 + wp.x * 0.65 + wp.y * 0.85);
float hhLightBoost = mix(0.26, 1.48, uNightFactor) * hhFlicker;
vec3 hhLightRgb = hhLight.rgb * 1.95 * hhLightBoost;
// Keep diffuse-albedo modulation strong & flat lift tight so grass stays richly textured, never pale beige!
totalEmissiveRadiance += hhAlbedo * hhLightRgb * 1.25 + hhLightRgb * (0.055 + hhPuddle * 0.38);

// Subtle fire / bonfire ground heat glow from uChemTex.b (softened under reducedMotion/reduceFlashes)
if (hhFireHeat > 0.04) {
  float firePulse = 0.88 + 0.12 * hhMotionAmp * (1.0 - uReduceFlashes * 0.75) * sin(uTime * 9.5 + wp.x * 1.9 - wp.y * 1.4);
  float heatHalo = smoothstep(0.05, 0.72, hhFireHeat);
  float blazeCore = smoothstep(0.66, 0.96, hhFireHeat);
  vec3 emberGlow = mix(vec3(0.45, 0.16, 0.025), vec3(1.15, 0.42, 0.07), blazeCore);
  totalEmissiveRadiance += emberGlow * (heatHalo * 0.34 + blazeCore * 0.58) * firePulse;
}

// Warm glowing ash embers immediately after a brushfire extinguishes
if (hhAsh > 0.45) {
  float hotAsh = smoothstep(0.45, 0.95, hhAsh) * smoothstep(0.76, 0.96, hhValueNoise(wp * 9.8));
  totalEmissiveRadiance += vec3(0.42, 0.16, 0.035) * hotAsh * 0.45;
}

// Eerie bioluminescent sea-teal coastal ground glow under creeping Sea-Fog
if (hhSeaFog > 0.05) {
  totalEmissiveRadiance += vec3(0.03, 0.22, 0.22) * hhSeaFog * hhLowlandMask * (0.30 + 0.70 * uNightFactor);
}

// Animated raindrop ripple glint in flat rain puddles
if (hhPuddle > 0.08 && uRainIntensity > 0.05) {
  vec2 dropCell = floor(wp * 2.4);
  vec2 dropFrac = fract(wp * 2.4) - 0.5;
  float phase = fract(uTime * mix(1.65, 0.45, uReducedMotion) + hhHash21(dropCell));
  float ring = abs(length(dropFrac) - phase * 0.44);
  float ripple = (1.0 - smoothstep(0.0, 0.045, ring)) * (1.0 - phase) * hhPuddle * uRainIntensity;
  totalEmissiveRadiance += vec3(0.32, 0.42, 0.56) * ripple * 0.45;
}

// Thunderstorm directional sky flash (suppressed strictly when uReduceFlashes == 1!)
float hhSafeFlash = uLightningFlash * (1.0 - uReduceFlashes);
if (hhSafeFlash > 0.01) {
  totalEmissiveRadiance += hhAlbedo * vec3(0.65, 0.78, 1.0) * hhSafeFlash * 0.45;
}
`,
      );
  };

  return { material, uTileTex, uElevTex };
}
