import * as THREE from 'three';
import type { LightingUniforms } from '../types.ts';
import { GLSL_NOISE_HELPERS } from './noise.glsl.ts';

export interface FogExtraUniforms {
  readonly uMiasmaColor: { value: THREE.Color };
  readonly uMiasmaWispColor: { value: THREE.Color };
  readonly uSeaFogColor: { value: THREE.Color };
  readonly uWeatherFogLift: { value: number };
  readonly uElevTex: { value: THREE.DataTexture };
}

/**
 * Translucent Volumetric-Feel Ancient Miasma Cloud Layer (`layerIndex 0` @ `4.2m`, `1` @ `8.2m`).
 *
 * Strictly capped opacity (`<= 0.34` lower + `<= 0.24` upper -> combined `<= 0.54`, well below `0.56`)
 * so Obsidian Mountain peaks, swaying pine tops, coastal cliffs, and pulsing Shrine Light Pillars
 * poke visibly through the swirling twilight mist — permanently killing Rev 3's opaque purple void!
 */
export function createMiasmaCloudMaterial(
  uniforms: LightingUniforms,
  extra: FogExtraUniforms,
  layerIndex: 0 | 1,
): THREE.ShaderMaterial {
  const isUpper = layerIndex === 1;
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: uniforms.uTime,
      uWindDir: uniforms.uWindDir,
      uWindSpeed: uniforms.uWindSpeed,
      uLightningFlash: uniforms.uLightningFlash,
      uReduceFlashes: uniforms.uReduceFlashes,
      uReducedMotion: uniforms.uReducedMotion,
      uNightFactor: uniforms.uNightFactor,
      uWorldSize: uniforms.uWorldSize,
      uFieldTex: uniforms.uFieldTex,
      uLightmapTex: uniforms.uLightmapTex,
      uCavernBlend: uniforms.uCavernBlend,
      uMiasmaColor: extra.uMiasmaColor,
      uMiasmaWispColor: extra.uMiasmaWispColor,
      uElevTex: extra.uElevTex,
      uLayerHeight: { value: isUpper ? 8.2 : 4.2 },
      uMaxOpacity: { value: isUpper ? 0.24 : 0.34 },
      uDriftSpeed: { value: isUpper ? -0.34 : 0.48 },
      uNoiseScale: { value: isUpper ? 0.085 : 0.135 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uReducedMotion;
      uniform float uLayerHeight;

      varying vec3 vWorldPos;

      void main() {
        vec4 wp4 = modelMatrix * vec4(position, 1.0);
        // Gentle slow vertical billowing so mist sheets feel volumetric
        float mScale = mix(1.0, 0.22, uReducedMotion);
        float billow = sin(wp4.x * 0.14 + uTime * 0.35 * mScale) * cos(wp4.z * 0.13 - uTime * 0.28 * mScale) * 0.65 * mix(1.0, 0.4, uReducedMotion);
        wp4.y = uLayerHeight + billow;
        vWorldPos = wp4.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp4;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec2 uWindDir;
      uniform float uWindSpeed;
      uniform float uLightningFlash;
      uniform float uReduceFlashes;
      uniform float uReducedMotion;
      uniform float uNightFactor;
      uniform vec2 uWorldSize;
      uniform sampler2D uFieldTex;
      uniform sampler2D uLightmapTex;
      uniform float uCavernBlend;
      uniform vec3 uMiasmaColor;
      uniform vec3 uMiasmaWispColor;
      uniform sampler2D uElevTex;
      uniform float uLayerHeight;
      uniform float uMaxOpacity;
      uniform float uDriftSpeed;
      uniform float uNoiseScale;

      varying vec3 vWorldPos;

      ${GLSL_NOISE_HELPERS}

      void main() {
        if (uCavernBlend > 0.45) discard;

        vec2 wp = vWorldPos.xz;
        vec2 worldUV = wp / max(uWorldSize, vec2(1.0));
        if (worldUV.x < 0.0 || worldUV.x > 1.0 || worldUV.y < 0.0 || worldUV.y > 1.0) discard;

        vec4 field = texture2D(uFieldTex, worldUV);
        float miasma = field.g;
        if (miasma < 0.04) discard;

        // Let tall Obsidian Mountain peaks & high ridges poke cleanly above the cloud sheet!
        float terrainElev = texture2D(uElevTex, worldUV).r * 20.0 - 4.0;
        float peakPokeMask = 1.0 - smoothstep(uLayerHeight - 1.2, uLayerHeight + 2.4, terrainElev);
        if (peakPokeMask < 0.03) discard;

        // Parallax counter-drifting volumetric wispy clouds
        vec2 windD = length(uWindDir) > 0.01 ? normalize(uWindDir) : vec2(0.75, 0.45);
        vec2 drift = windD * uTime * uDriftSpeed * (0.65 + uWindSpeed * 0.9) * mix(1.0, 0.22, uReducedMotion);
        float c1 = hhFbm3(wp * uNoiseScale + drift);
        float c2 = hhFbm3(wp * (uNoiseScale * 1.75) - drift * 0.65 + vec2(11.3, 6.7));
        float cloud = smoothstep(0.22, 0.82, c1 * 0.65 + c2 * 0.35);

        // Soft warm backlit edge where Safe Haven lantern light meets the Miasma wall
        vec4 lm = texture2D(uLightmapTex, worldUV);
        float edgeGlow = clamp(field.a * 0.9 + lm.a * 0.75, 0.0, 1.0);
        vec3 col = mix(uMiasmaColor, uMiasmaWispColor, cloud);
        col += lm.rgb * (0.45 + 0.55 * uNightFactor) * 0.85;
        col += vec3(0.55, 0.72, 1.0) * uLightningFlash * (1.0 - uReduceFlashes) * (0.55 + cloud * 0.55);

        // Soft outer border feathering so mist never clips in a harsh square over the ocean
        float edgeFeather =
          smoothstep(0.0, 0.06, worldUV.x) *
          smoothstep(0.0, 0.06, 1.0 - worldUV.x) *
          smoothstep(0.0, 0.06, worldUV.y) *
          smoothstep(0.0, 0.06, 1.0 - worldUV.y);

        float alpha =
          miasma *
          (0.45 + cloud * 0.55) *
          uMaxOpacity *
          peakPokeMask *
          (1.0 - edgeGlow * 0.32) *
          edgeFeather *
          (1.0 - uCavernBlend * 2.2);

        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Distinct Bioluminescent Coastal Sea-Fog Layer (`y = 1.65m`).
 *
 * Hugs beaches, marshes, and river valleys (`elev < 4.5m`), visibly recoils where
 * glowing Safe Haven wards (`uFieldTex.a`) shine, and lifts subtly during `coastal_mist` weather!
 */
export function createSeaFogMaterial(
  uniforms: LightingUniforms,
  extra: FogExtraUniforms,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: uniforms.uTime,
      uWindDir: uniforms.uWindDir,
      uWindSpeed: uniforms.uWindSpeed,
      uLightningFlash: uniforms.uLightningFlash,
      uReduceFlashes: uniforms.uReduceFlashes,
      uReducedMotion: uniforms.uReducedMotion,
      uWorldSize: uniforms.uWorldSize,
      uFieldTex: uniforms.uFieldTex,
      uLightmapTex: uniforms.uLightmapTex,
      uCavernBlend: uniforms.uCavernBlend,
      uSeaFogColor: extra.uSeaFogColor,
      uWeatherFogLift: extra.uWeatherFogLift,
      uElevTex: extra.uElevTex,
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uReducedMotion;
      varying vec3 vWorldPos;

      void main() {
        vec4 wp4 = modelMatrix * vec4(position, 1.0);
        float mScale = mix(1.0, 0.25, uReducedMotion);
        float surge = sin(wp4.x * 0.22 + uTime * 0.85 * mScale) * cos(wp4.z * 0.2 + uTime * 0.65 * mScale) * 0.34 * mix(1.0, 0.4, uReducedMotion);
        wp4.y = 1.95 + surge;
        vWorldPos = wp4.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp4;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec2 uWindDir;
      uniform float uWindSpeed;
      uniform float uLightningFlash;
      uniform float uReduceFlashes;
      uniform float uReducedMotion;
      uniform vec2 uWorldSize;
      uniform sampler2D uFieldTex;
      uniform sampler2D uLightmapTex;
      uniform float uCavernBlend;
      uniform vec3 uSeaFogColor;
      uniform float uWeatherFogLift;
      uniform sampler2D uElevTex;

      varying vec3 vWorldPos;

      ${GLSL_NOISE_HELPERS}

      void main() {
        if (uCavernBlend > 0.45) discard;

        vec2 wp = vWorldPos.xz;
        vec2 worldUV = wp / max(uWorldSize, vec2(1.0));
        if (worldUV.x < 0.0 || worldUV.x > 1.0 || worldUV.y < 0.0 || worldUV.y > 1.0) discard;

        vec4 field = texture2D(uFieldTex, worldUV);
        float terrainElev = texture2D(uElevTex, worldUV).r * 20.0 - 4.0;
        // Coastal Sea-Fog channels strictly through lowlands (elev < 4.5m)
        float valleyMask = 1.0 - smoothstep(1.8, 4.6, terrainElev);
        if (valleyMask < 0.02) discard;

        float seaFog = max(field.b, uWeatherFogLift * valleyMask * 0.42);
        // Visibly recoils where glowing Safe Haven wards hold strong
        float wardRecoil = 1.0 - smoothstep(0.18, 0.68, field.a);
        seaFog *= (0.28 + 0.72 * wardRecoil);
        if (seaFog < 0.03) discard;

        vec2 windD = length(uWindDir) > 0.01 ? normalize(uWindDir) : vec2(0.8, 0.35);
        vec2 advect = windD * uTime * (0.55 + uWindSpeed * 1.25) * mix(1.0, 0.24, uReducedMotion);
        float w1 = hhFbm3(wp * 0.16 - advect);
        float w2 = hhValueNoise(wp * 0.34 - advect * 1.4 + vec2(7.1, 13.4));
        float tendrils = smoothstep(0.20, 0.85, w1 * 0.7 + w2 * 0.3);

        // Eerie bioluminescent spectral sea-teal highlight along curling crests (unmistakably distinct from purple Miasma!)
        vec3 col = mix(uSeaFogColor * 0.72, uSeaFogColor * 1.55 + vec3(0.05, 0.24, 0.22), tendrils);
        // Subtle luminous aqua-amber rim where coastal Sea-Fog recoils from Safe Haven wards
        float recoilRim = smoothstep(0.14, 0.45, field.a) * (1.0 - smoothstep(0.45, 0.75, field.a));
        vec4 lm = texture2D(uLightmapTex, worldUV);
        col += vec3(0.14, 0.48, 0.46) * recoilRim + lm.rgb * 0.42;
        col += vec3(0.55, 0.88, 1.0) * uLightningFlash * (1.0 - uReduceFlashes) * 0.45;

        float alpha = clamp(seaFog * (0.42 + tendrils * 0.58) * 0.60 * valleyMask * (1.0 - uCavernBlend * 2.2), 0.0, 0.58);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}
