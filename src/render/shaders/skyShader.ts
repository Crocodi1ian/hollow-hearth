import * as THREE from 'three';
import type { LightingUniforms } from '../types.ts';
import { GLSL_NOISE_HELPERS } from './noise.glsl.ts';

export interface SkyExtraUniforms {
  readonly uSkyZenith: { value: THREE.Color };
  readonly uSkyHorizon: { value: THREE.Color };
  readonly uSkyLower: { value: THREE.Color };
  readonly uCelestialColor: { value: THREE.Color };
  readonly uCloudCover: { value: number };
}

/**
 * Procedural Storybook Sky Dome Shader:
 * - Dawn / Crisp Autumn Day / Golden Dusk / Moonlit Night / Moon Modifiers / Thunderstorm / Cavern
 * - Glowing Sun / Harvest / Blood / Festival Moon disc along `uSunDir`
 * - Twinkling starfield + northern emerald-violet Aurora during Moonlit Frost
 * - Wind-swept cloud veil reacting to `uCloudCover` & `uLightningFlash`
 */
export function createSkyDomeMaterial(
  uniforms: LightingUniforms,
): { material: THREE.ShaderMaterial; extra: SkyExtraUniforms } {
  const extra: SkyExtraUniforms = {
    uSkyZenith: { value: new THREE.Color('#27395c') },
    uSkyHorizon: { value: new THREE.Color('#6b7b9e') },
    uSkyLower: { value: new THREE.Color('#1a2338') },
    uCelestialColor: { value: new THREE.Color('#ffe4b5') },
    uCloudCover: { value: 0.2 },
  };

  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: uniforms.uTime,
      uWindDir: uniforms.uWindDir,
      uWindSpeed: uniforms.uWindSpeed,
      uFrostIntensity: uniforms.uFrostIntensity,
      uLightningFlash: uniforms.uLightningFlash,
      uReduceFlashes: uniforms.uReduceFlashes,
      uReducedMotion: uniforms.uReducedMotion,
      uNightFactor: uniforms.uNightFactor,
      uSunDir: uniforms.uSunDir,
      uCavernBlend: uniforms.uCavernBlend,
      uSkyZenith: extra.uSkyZenith,
      uSkyHorizon: extra.uSkyHorizon,
      uSkyLower: extra.uSkyLower,
      uCelestialColor: extra.uCelestialColor,
      uCloudCover: extra.uCloudCover,
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 wp4 = modelMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * viewMatrix * wp4;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec2 uWindDir;
      uniform float uWindSpeed;
      uniform float uFrostIntensity;
      uniform float uLightningFlash;
      uniform float uReduceFlashes;
      uniform float uReducedMotion;
      uniform float uNightFactor;
      uniform vec3 uSunDir;
      uniform float uCavernBlend;
      uniform vec3 uSkyZenith;
      uniform vec3 uSkyHorizon;
      uniform vec3 uSkyLower;
      uniform vec3 uCelestialColor;
      uniform float uCloudCover;

      varying vec3 vDir;

      ${GLSL_NOISE_HELPERS}

      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;

        // Vertical sky dome gradient
        vec3 col = h >= 0.0
          ? mix(uSkyHorizon, uSkyZenith, pow(clamp(h, 0.0, 1.0), 0.58))
          : mix(uSkyHorizon, uSkyLower, smoothstep(0.0, 0.35, -h));

        // Stylized Sun / Moon disc & warm atmospheric halo
        vec3 sunD = normalize(uSunDir);
        float sunCos = max(dot(d, sunD), 0.0);
        float halo = pow(sunCos, 8.0) * 0.32 + pow(sunCos, 64.0) * 0.55;
        float disc = smoothstep(0.9965, 0.9988, sunCos);
        col += uCelestialColor * (halo + disc * 1.45) * (1.0 - uCloudCover * 0.62);

        float motionScale = mix(1.0, 0.2, uReducedMotion);
        float safeFlash = uLightningFlash * (1.0 - uReduceFlashes);

        // Twinkling night starfield (above horizon, dimmed by cloud cover)
        if (h > 0.04 && uNightFactor > 0.12) {
          vec2 skyUv = d.xz / (h + 0.25) * 42.0;
          vec2 cell = floor(skyUv);
          vec2 f = fract(skyUv) - 0.5;
          float rnd = hhHash21(cell);
          if (rnd > 0.965) {
            float star = 1.0 - smoothstep(0.0, 0.22, length(f));
            float twinkle = 0.72 + 0.28 * motionScale * sin(uTime * (2.5 + rnd * 4.0) + rnd * 40.0);
            col += vec3(0.85, 0.92, 1.05) * star * twinkle * uNightFactor * (1.0 - uCloudCover * 0.85) * smoothstep(0.04, 0.28, h);
          }
        }

        // Faint emerald-violet northern Aurora Borealis during Moonlit Frost
        if (uFrostIntensity > 0.08 && h > 0.05 && d.z < 0.25) {
          vec2 aurUv = vec2(d.x * 3.2 + uTime * 0.05 * motionScale, h * 4.5);
          float ribbon = sin(aurUv.x * 3.5 + hhFbm3(aurUv * 1.6) * 4.0) * 0.5 + 0.5;
          float band = smoothstep(0.06, 0.24, h) * (1.0 - smoothstep(0.32, 0.62, h));
          float northMask = smoothstep(-0.25, 0.45, -d.z);
          vec3 aurCol = mix(vec3(0.18, 0.92, 0.72), vec3(0.62, 0.36, 0.98), hhValueNoise(aurUv * 2.0));
          col += aurCol * pow(ribbon, 2.2) * band * northMask * uFrostIntensity * 0.42;
        }

        // Wind-driven stylized autumn cloud veil (softened under reducedMotion)
        if (h > 0.02 && uCloudCover > 0.05) {
          vec2 windD = length(uWindDir) > 0.01 ? normalize(uWindDir) : vec2(0.7, 0.4);
          vec2 cloudUv = d.xz / (h + 0.28) * 1.6 - windD * uTime * (0.04 + uWindSpeed * 0.08) * motionScale;
          float c = hhFbm3(cloudUv);
          float mask = smoothstep(0.76 - uCloudCover * 0.52, 0.92 - uCloudCover * 0.35, c);
          vec3 cloudLit = mix(uSkyHorizon * 1.25, uSkyZenith * 0.72, uNightFactor * 0.65);
          cloudLit += vec3(0.75, 0.86, 1.0) * safeFlash * 0.9;
          col = mix(col, cloudLit, mask * uCloudCover * smoothstep(0.02, 0.22, h) * 0.72);
        }

        // Thunderstorm sky illumination flash (suppressed strictly when uReduceFlashes == 1)
        col += vec3(0.68, 0.80, 1.0) * safeFlash * 0.65;

        // Smooth transition to deep subterranean cavern atmosphere
        vec3 cavernSky = vec3(0.027, 0.039, 0.078);
        col = mix(col, cavernSky, clamp(uCavernBlend, 0.0, 1.0));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  return { material, extra };
}
