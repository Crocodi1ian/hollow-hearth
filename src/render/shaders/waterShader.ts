import * as THREE from 'three';
import type { LightingUniforms } from '../types.ts';
import { GLSL_NOISE_HELPERS } from './noise.glsl.ts';

export interface OceanMaterialUniforms {
  readonly uDeepColor: { value: THREE.Color };
  readonly uShallowColor: { value: THREE.Color };
  readonly uFoamColor: { value: THREE.Color };
  readonly uElevTex: { value: THREE.DataTexture };
}

/**
 * Animated Tidal Ocean Shader (`tideHeight ±0.35m` + wind swells, indigo -> turquoise
 * depth absorption, animated shoreline foam ribbons, rain ripples & sun/moon/lantern glint).
 */
export function createOceanMaterial(
  uniforms: LightingUniforms,
  elevTex: THREE.DataTexture,
): { material: THREE.ShaderMaterial; extra: OceanMaterialUniforms } {
  const extra: OceanMaterialUniforms = {
    uDeepColor: { value: new THREE.Color('#0c172c') },
    uShallowColor: { value: new THREE.Color('#1f5d70') },
    uFoamColor: { value: new THREE.Color('#a4d4e0') },
    uElevTex: { value: elevTex },
  };

  const material = new THREE.ShaderMaterial({
    transparent: false,
    depthWrite: true,
    uniforms: {
      uTime: uniforms.uTime,
      uWindDir: uniforms.uWindDir,
      uWindSpeed: uniforms.uWindSpeed,
      uRainIntensity: uniforms.uRainIntensity,
      uLightningFlash: uniforms.uLightningFlash,
      uReduceFlashes: uniforms.uReduceFlashes,
      uReducedMotion: uniforms.uReducedMotion,
      uNightFactor: uniforms.uNightFactor,
      uTideHeight: uniforms.uTideHeight,
      uWorldSize: uniforms.uWorldSize,
      uLightmapTex: uniforms.uLightmapTex,
      uFogColor: uniforms.uFogColor,
      uSunDir: uniforms.uSunDir,
      uSunColor: uniforms.uSunColor,
      uCavernBlend: uniforms.uCavernBlend,
      uDeepColor: extra.uDeepColor,
      uShallowColor: extra.uShallowColor,
      uFoamColor: extra.uFoamColor,
      uElevTex: extra.uElevTex,
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform vec2 uWindDir;
      uniform float uWindSpeed;
      uniform float uReducedMotion;
      uniform float uTideHeight;
      uniform vec2 uWorldSize;
      uniform sampler2D uElevTex;

      varying vec3 vWorldPos;
      varying float vSeabedElev;
      varying float vWaveCrest;

      void main() {
        vec4 wp4 = modelMatrix * vec4(position, 1.0);
        vec2 uv = wp4.xz / max(uWorldSize, vec2(1.0));
        bool inWorld = uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0;
        float elevEnc = inWorld ? texture2D(uElevTex, clamp(uv, vec2(0.002), vec2(0.998))).r : 0.02;
        float seabed = elevEnc * 20.0 - 4.0;
        vSeabedElev = seabed;

        // Damp wave amplitude near shallow beaches so shoreline foam hugs gently without clipping sand
        float depthMask = smoothstep(0.15, 2.2, uTideHeight - seabed);
        vec2 windD = length(uWindDir) > 0.01 ? normalize(uWindDir) : vec2(0.7, 0.7);
        float motionScale = mix(1.0, 0.28, uReducedMotion);
        float swellAmp = (0.055 + uWindSpeed * 0.13) * depthMask * mix(1.0, 0.45, uReducedMotion);

        float phase1 = dot(wp4.xz, windD) * 0.55 - uTime * (1.35 + uWindSpeed * 1.4) * motionScale;
        float phase2 = dot(wp4.xz, vec2(-windD.y, windD.x)) * 0.42 + uTime * 1.05 * motionScale;
        float w1 = sin(phase1);
        float w2 = cos(phase2) * 0.55;
        float wave = (w1 + w2) * swellAmp;

        wp4.y = uTideHeight + wave;
        vWorldPos = wp4.xyz;
        vWaveCrest = clamp((w1 + w2) * 0.5 + 0.5, 0.0, 1.0);

        gl_Position = projectionMatrix * viewMatrix * wp4;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec2 uWindDir;
      uniform float uWindSpeed;
      uniform float uRainIntensity;
      uniform float uLightningFlash;
      uniform float uReduceFlashes;
      uniform float uReducedMotion;
      uniform float uNightFactor;
      uniform float uTideHeight;
      uniform vec2 uWorldSize;
      uniform sampler2D uLightmapTex;
      uniform vec3 uFogColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uCavernBlend;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uFoamColor;
      uniform sampler2D uElevTex;

      varying vec3 vWorldPos;
      varying float vSeabedElev;
      varying float vWaveCrest;

      ${GLSL_NOISE_HELPERS}

      void main() {
        if (uCavernBlend > 0.80) discard;

        vec2 wp = vWorldPos.xz;
        vec2 worldUV = wp / max(uWorldSize, vec2(1.0));
        bool inWorld = worldUV.x >= 0.0 && worldUV.x <= 1.0 && worldUV.y >= 0.0 && worldUV.y <= 1.0;

        float seabed = inWorld
          ? (texture2D(uElevTex, clamp(worldUV, vec2(0.002), vec2(0.998))).r * 20.0 - 4.0)
          : -3.5;
        float depth = max(0.0, vWorldPos.y - seabed);

        // Depth-based abyssal indigo -> coastal turquoise absorption
        float shallowT = exp(-depth * 0.95);
        vec3 baseCol = mix(uDeepColor, uShallowColor, shallowT);

        // Animated water normal perturbation for stylized sparkle & wind chop
        vec2 windD = length(uWindDir) > 0.01 ? normalize(uWindDir) : vec2(0.7, 0.7);
        vec2 flow1 = wp * 0.42 - windD * uTime * (0.45 + uWindSpeed * 0.6);
        vec2 flow2 = wp * 0.78 + vec2(-windD.y, windD.x) * uTime * 0.35;
        float n1 = hhValueNoise(flow1);
        float n2 = hhValueNoise(flow2);
        vec3 normal = normalize(vec3((n1 - 0.5) * 0.24, 1.0, (n2 - 0.5) * 0.24));

        // View Fresnel + Sun/Moon specular glint
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(dot(viewDir, normal), 0.0), 3.2);
        vec3 lightDir = normalize(uSunDir);
        vec3 halfVec = normalize(lightDir + viewDir);
        float specTight = pow(max(dot(normal, halfVec), 0.0), 64.0);
        float specBroad = pow(max(dot(normal, halfVec), 0.0), 14.0);

        vec3 col = baseCol;
        col = mix(col, uFogColor * 1.15 + uSunColor * 0.22, fresnel * 0.48);
        col += uSunColor * (specTight * 0.95 + specBroad * 0.18) * (1.0 - uRainIntensity * 0.45);

        // Animated shoreline surf foam ribbons & gale whitecaps
        float shoreWave = sin(depth * 14.0 - uTime * 2.6 + n1 * 4.0) * 0.5 + 0.5;
        float shoreFoam = (1.0 - smoothstep(0.04, 0.58, depth)) * smoothstep(0.32, 0.76, shoreWave);
        float lipFoam = 1.0 - smoothstep(0.0, 0.14, depth);
        float galeCap = smoothstep(0.78, 0.96, vWaveCrest * n2) * smoothstep(0.45, 0.95, uWindSpeed) * 0.45;
        float foam = clamp(max(max(shoreFoam * 0.85, lipFoam), galeCap), 0.0, 1.0);
        col = mix(col, uFoamColor, foam * 0.82);

        // Raindrop ripple glints on calm coastal waters
        if (uRainIntensity > 0.05) {
          vec2 cell = floor(wp * 1.8);
          vec2 fr = fract(wp * 1.8) - 0.5;
          float ph = fract(uTime * 1.7 + hhHash21(cell));
          float ring = (1.0 - smoothstep(0.0, 0.05, abs(length(fr) - ph * 0.42))) * (1.0 - ph);
          col += uFoamColor * ring * uRainIntensity * 0.28;
        }

        // Warm harbor lantern reflection from GPU lightmap
        if (inWorld) {
          vec4 lm = texture2D(uLightmapTex, clamp(worldUV, vec2(0.002), vec2(0.998)));
          col += lm.rgb * (0.45 + 0.95 * uNightFactor) * (0.55 + fresnel * 0.85);
        }

        // Lightning glint (suppressed when uReduceFlashes == 1)
        float safeFlash = uLightningFlash * (1.0 - uReduceFlashes);
        col += vec3(0.55, 0.72, 0.95) * safeFlash * (0.3 + fresnel * 0.5);

        // Seamless distant horizon atmospheric blend so ocean skirt vanishes smoothly into sky
        float distCam = length(cameraPosition - vWorldPos);
        float horizonFog = smoothstep(52.0, 175.0, distCam);
        col = mix(col, uFogColor, clamp(horizonFog, 0.0, 0.96));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  return { material, extra };
}

/**
 * Flowing Freshwater Stream & Meadow Pond Shader (`waterDepth > 0`).
 * Uses noise-perturbed smooth depth feathering so shorelines curve organically with ZERO blocky tile steps,
 * plus glittering Frozen Stream Ice Bridges driven by `uChemTex.g` and warm fire/hearth reflections via `uChemTex.b`!
 */
export function createFreshwaterMaterial(uniforms: LightingUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: uniforms.uTime,
      uRainIntensity: uniforms.uRainIntensity,
      uFrostIntensity: uniforms.uFrostIntensity,
      uReducedMotion: uniforms.uReducedMotion,
      uNightFactor: uniforms.uNightFactor,
      uWorldSize: uniforms.uWorldSize,
      uLightmapTex: uniforms.uLightmapTex,
      uChemTex: uniforms.uChemTex,
      uSunDir: uniforms.uSunDir,
      uSunColor: uniforms.uSunColor,
      uFogColor: uniforms.uFogColor,
      uCavernBlend: uniforms.uCavernBlend,
    },
    vertexShader: /* glsl */ `
      attribute vec2 aFlowDir;
      attribute float aWaterDepth;

      varying vec3 vWorldPos;
      varying vec2 vFlowDir;
      varying float vDepth;

      void main() {
        vec4 wp4 = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp4.xyz;
        vFlowDir = aFlowDir;
        vDepth = aWaterDepth;
        gl_Position = projectionMatrix * viewMatrix * wp4;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uRainIntensity;
      uniform float uFrostIntensity;
      uniform float uReducedMotion;
      uniform float uNightFactor;
      uniform vec2 uWorldSize;
      uniform sampler2D uLightmapTex;
      uniform sampler2D uChemTex;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uFogColor;
      uniform float uCavernBlend;

      varying vec3 vWorldPos;
      varying vec2 vFlowDir;
      varying float vDepth;

      ${GLSL_NOISE_HELPERS}

      void main() {
        if (uCavernBlend > 0.015 && vWorldPos.y > mix(19.0, -4.5, uCavernBlend)) discard;

        vec2 wp = vWorldPos.xz;
        // Organic noise-feathered shoreline contour (eliminates straight grid-aligned stream steps!)
        float bankWarp = (hhFbm3(wp * 1.45) - 0.5) * 0.14;
        float effDepth = vDepth + bankWarp;
        float shoreFeather = smoothstep(0.035, 0.22, effDepth);
        if (shoreFeather < 0.02) discard;

        vec2 worldUV = clamp(wp / max(uWorldSize, vec2(1.0)), vec2(0.001), vec2(0.999));
        vec4 chem = texture2D(uChemTex, worldUV);
        float chemIce = clamp(chem.g, 0.0, 1.0);
        float chemHeat = clamp(chem.b, 0.0, 1.0);

        // Frozen Stream Ice Bridge crust masks (uChemTex.g >= 0.62 -> solid walkable ice bridge!)
        float slushMask = smoothstep(0.24, 0.56, chemIce) * (1.0 - chemHeat * 0.65);
        float solidIceMask = smoothstep(0.54, 0.72, chemIce) * (1.0 - chemHeat * 0.45);

        float motionScale = mix(1.0, 0.25, uReducedMotion) * mix(1.0, 0.04, solidIceMask);
        vec2 flow = length(vFlowDir) > 0.01 ? normalize(vFlowDir) : vec2(0.0, 1.0);
        vec2 uv1 = wp * 1.35 - flow * uTime * 1.45 * motionScale;
        vec2 uv2 = wp * 2.30 - flow * uTime * 2.15 * motionScale + vec2(3.7, 1.9);

        float r1 = hhValueNoise(uv1);
        float r2 = hhValueNoise(uv2);
        float streak = smoothstep(0.60, 0.90, (r1 + r2) * 0.5) * (1.0 - solidIceMask * 0.85);

        vec3 shallowStream = mix(vec3(0.14, 0.44, 0.54), vec3(0.04, 0.14, 0.24), uNightFactor);
        vec3 deepPond = mix(vec3(0.08, 0.26, 0.38), vec3(0.02, 0.08, 0.17), uNightFactor);
        vec3 col = mix(shallowStream, deepPond, clamp(effDepth * 0.72, 0.0, 1.0));

        // Soft organic bank foam ribbon & flowing current sparkles
        float bankFoam = smoothstep(0.04, 0.14, effDepth) * (1.0 - smoothstep(0.14, 0.32, effDepth)) * 0.52;
        vec3 foamTint = mix(vec3(0.84, 0.94, 0.98), vec3(0.32, 0.52, 0.68), uNightFactor);
        col = mix(col, foamTint, clamp(streak * 0.46 + bankFoam, 0.0, 0.85));

        // Crisp sun/moon sparkle + lantern bounce
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        vec3 n = normalize(vec3((r1 - 0.5) * 0.25, 1.0, (r2 - 0.5) * 0.25));
        float spec = pow(max(dot(n, normalize(normalize(uSunDir) + viewDir)), 0.0), 40.0);
        col += uSunColor * spec * 0.72;

        // Glittering Frozen Stream Ice Bridge visualization (crystalline facets + pale blue-white crust)
        if (slushMask > 0.02) {
          float iceFacet = hhValueNoise(wp * 5.2);
          float iceVeins = smoothstep(0.58, 0.82, hhFbm3(wp * 2.4 + vec2(2.3, 6.1)));
          float crystalGlint = pow(smoothstep(0.70, 0.96, hhValueNoise(wp * 9.6 + viewDir.xz * 1.4)), 2.0);
          vec3 iceDay = mix(vec3(0.58, 0.84, 0.96), vec3(0.92, 0.98, 1.05), iceFacet * 0.48 + iceVeins * 0.52);
          vec3 iceNight = mix(vec3(0.24, 0.46, 0.68), vec3(0.62, 0.82, 0.98), iceFacet * 0.45 + iceVeins * 0.55);
          vec3 iceCol = mix(iceDay, iceNight, uNightFactor * 0.72);
          // Crisp crystalline shore frost rim & specular glitter
          float iceRim = smoothstep(0.04, 0.18, effDepth) * (1.0 - smoothstep(0.22, 0.46, effDepth));
          iceCol += vec3(0.45, 0.72, 0.96) * (crystalGlint * 0.95 + iceRim * 0.35);
          col = mix(col, iceCol, clamp(slushMask * 0.48 + solidIceMask * 0.50, 0.0, 0.95));
        }

        // Rain ripples on unfrozen streams & meadow ponds
        if (uRainIntensity > 0.05 && solidIceMask < 0.75) {
          vec2 cell = floor(wp * 2.6);
          vec2 fr = fract(wp * 2.6) - 0.5;
          float ph = fract(uTime * mix(1.9, 0.55, uReducedMotion) + hhHash21(cell));
          float ring = (1.0 - smoothstep(0.0, 0.055, abs(length(fr) - ph * 0.44))) * (1.0 - ph);
          col += foamTint * ring * uRainIntensity * 0.55 * (1.0 - solidIceMask);
        }

        vec4 lm = texture2D(uLightmapTex, worldUV);
        col += lm.rgb * (0.35 + 0.85 * uNightFactor);
        // Warm bonfire / brushfire shoreline reflection shimmer
        if (chemHeat > 0.08) {
          col += vec3(0.85, 0.36, 0.08) * smoothstep(0.08, 0.85, chemHeat) * 0.28;
        }

        float baseAlpha = (0.64 + effDepth * 0.22 + streak * 0.14);
        float alpha = clamp(mix(baseAlpha, 0.95, solidIceMask) * shoreFeather, 0.0, 0.96);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Arched Foaming Waterfall Ribbon Shader (`WaterfallAnchor`s with `Δh >= 1.2m`).
 */
export function createWaterfallMaterial(uniforms: LightingUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: uniforms.uTime,
      uReducedMotion: uniforms.uReducedMotion,
      uNightFactor: uniforms.uNightFactor,
      uSunColor: uniforms.uSunColor,
      uCavernBlend: uniforms.uCavernBlend,
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;

      void main() {
        vUv = uv;
        vec4 wp4 = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp4.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp4;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uReducedMotion;
      uniform float uNightFactor;
      uniform vec3 uSunColor;
      uniform float uCavernBlend;

      varying vec2 vUv;
      varying vec3 vWorldPos;

      ${GLSL_NOISE_HELPERS}

      void main() {
        if (uCavernBlend > 0.015 && vWorldPos.y > mix(19.0, -4.5, uCavernBlend)) discard;

        // Rapid downward frothy cascade streaks (calmed cleanly under reducedMotion)
        float wfSpeed = mix(1.0, 0.3, uReducedMotion);
        float s1 = hhValueNoise(vec2(vUv.x * 8.0, vUv.y * 5.0 - uTime * 3.4 * wfSpeed));
        float s2 = hhValueNoise(vec2(vUv.x * 14.0 + 3.1, vUv.y * 8.0 - uTime * 5.1 * wfSpeed));
        float streaks = smoothstep(0.32, 0.84, s1 * 0.6 + s2 * 0.4);

        // Bright foaming crest at top lip and misty plunge pool at bottom
        float lipFoam = 1.0 - smoothstep(0.0, 0.18, vUv.y);
        float plungeFoam = smoothstep(0.76, 1.0, vUv.y);
        float edgeFade = smoothstep(0.0, 0.15, vUv.x) * (1.0 - smoothstep(0.85, 1.0, vUv.x));

        vec3 waterCol = mix(vec3(0.30, 0.68, 0.78), vec3(0.08, 0.22, 0.36), uNightFactor);
        vec3 foamCol = mix(vec3(0.95, 0.99, 1.02), vec3(0.42, 0.62, 0.80), uNightFactor);
        vec3 col = mix(waterCol, foamCol, clamp(streaks * 0.85 + lipFoam * 0.75 + plungeFoam * 0.9, 0.0, 1.0));
        col += uSunColor * 0.16 * streaks;

        float alpha = clamp((0.58 + streaks * 0.32 + plungeFoam * 0.25) * edgeFade, 0.0, 0.92);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Steaming Bioluminescent Subterranean Thermal Spring Water Shader (`layer = 1`).
 * Smoothly feathers into sunken curved rock bowls with glowing mineral rim foam (ZERO square tile edges!).
 */
export function createThermalPoolMaterial(
  uniforms: LightingUniforms,
  cavernMetaTex: THREE.DataTexture,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: uniforms.uTime,
      uWorldSize: uniforms.uWorldSize,
      uLightmapTex: uniforms.uLightmapTex,
      uCavernMetaTex: { value: cavernMetaTex },
    },
    vertexShader: /* glsl */ `
      attribute float aPoolDepth;
      varying vec3 vWorldPos;
      varying float vPoolDepth;

      void main() {
        vec4 wp4 = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp4.xyz;
        vPoolDepth = aPoolDepth;
        gl_Position = projectionMatrix * viewMatrix * wp4;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec2 uWorldSize;
      uniform sampler2D uLightmapTex;
      uniform sampler2D uCavernMetaTex;

      varying vec3 vWorldPos;
      varying float vPoolDepth;

      ${GLSL_NOISE_HELPERS}

      void main() {
        vec2 wp = vWorldPos.xz;
        vec2 worldUV = clamp(wp / max(uWorldSize, vec2(1.0)), vec2(0.002), vec2(0.998));

        // Organic noise-perturbed rounded thermal spring shoreline
        float rimNoise = (hhFbm3(wp * 1.8) - 0.5) * 0.12;
        float depth = max(vPoolDepth, texture2D(uCavernMetaTex, worldUV).r) + rimNoise;
        float mask = smoothstep(0.06, 0.26, depth);
        if (mask < 0.02) discard;

        float caust1 = hhValueNoise(wp * 2.0 + vec2(uTime * 0.32, -uTime * 0.22));
        float caust2 = hhValueNoise(wp * 3.2 - vec2(uTime * 0.26, uTime * 0.38));
        float shimmer = smoothstep(0.38, 0.84, (caust1 + caust2) * 0.5);

        // Glowing turquoise mineral rim foam where pool meets curved basalt basin
        float mineralRim = smoothstep(0.06, 0.18, depth) * (1.0 - smoothstep(0.20, 0.42, depth));

        vec3 deepTeal = vec3(0.06, 0.36, 0.44);
        vec3 brightCyan = vec3(0.30, 0.96, 0.90);
        vec3 rimFoam = vec3(0.55, 1.05, 0.98);

        vec3 col = mix(deepTeal, brightCyan, shimmer * 0.72);
        col = mix(col, rimFoam, mineralRim * 0.75);
        col += texture2D(uLightmapTex, worldUV).rgb * 0.35;

        float alpha = clamp((0.68 + shimmer * 0.18 + mineralRim * 0.14) * mask, 0.0, 0.92);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}
