import * as THREE from 'three';
import type { RenderQualityPreset, WorldLayer } from '../../core/types.ts';
import type { QualityBudget } from '../../platform/types.ts';
import type { LightEmitterSnapshot, WorldSnapshot } from '../../sim/types.ts';
import { clamp, clamp01, lerp, smoothstep, type TerrainHeightSamplerImpl } from '../heightSampler.ts';
import { createSkyDomeMaterial, type SkyExtraUniforms } from '../shaders/skyShader.ts';
import type { OceanMaterialUniforms } from '../shaders/waterShader.ts';
import type { LightingUniforms } from '../types.ts';

const MAX_POOLED_POINT_LIGHTS = 6;
const LIGHTNING_EVENT_DECAY_RATE = 8.5; // ~0.12s vivid crisp flash

interface ScoredLight {
  light: LightEmitterSnapshot;
  score: number;
}

/**
 * Full-Arc Atmospheric Sky, Dynamic Sun/Moon Shadows, Weather Lighting & Pooled Point-Light Rig.
 *
 * Implements Blueprint §6.2 lighting palette matrix:
 * - Dawn (peach-gold `#ffb87a`, low 18° long shadows)
 * - Crisp Autumn Day (warm sunlight `#ffe4b5`, 48° elevation)
 * - Golden Dusk (deep amber-tangerine `#ff7b3b`, sweeping dramatic shadows)
 * - Moonlit Night (silver-indigo `#7ea6e0`) + Harvest / Blood / Sea Squall / All Hallows' Moon grading
 * - Thunderstorm overcast + `0.12s` `#e3f0ff` directional lightning flash
 * - Subterranean Cavern cutaway shift (`#070a14` deep slate-indigo + overhead cyan-indigo fill)
 * - Texel-snapped `1 × DirectionalLight` shadow frustum + `1 × HemisphereLight` + `<= 6` pooled hero `PointLight`s
 */
export class SkyAndLightingSystem {
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly skyMesh: THREE.Mesh;
  public readonly sceneFog: THREE.FogExp2;

  private readonly skyMat: THREE.ShaderMaterial;
  private readonly skyExtra: SkyExtraUniforms;
  private readonly pointLights: THREE.PointLight[] = [];
  private readonly heightSampler: TerrainHeightSamplerImpl;

  private renderQuality: RenderQualityPreset = 'high';
  private activePointLightBudget = MAX_POOLED_POINT_LIGHTS;
  private shadowMapSize = 2048;
  private shadowFrustumHalf = 36;
  private eventLightningBoost = 0;

  // Scratch colors to avoid per-frame allocations
  private readonly colSun = new THREE.Color('#ffe4b5');
  private readonly colHemiSky = new THREE.Color('#8db4d8');
  private readonly colHemiGround = new THREE.Color('#443a2e');
  private readonly colFog = new THREE.Color('#2f3d56');
  private readonly colZenith = new THREE.Color('#27395c');
  private readonly colHorizon = new THREE.Color('#6b7b9e');
  private readonly colLower = new THREE.Color('#182236');
  private readonly colCelestial = new THREE.Color('#ffe4b5');
  private readonly colOceanDeep = new THREE.Color('#0c172c');
  private readonly colOceanShallow = new THREE.Color('#1f5d70');
  private readonly colOceanFoam = new THREE.Color('#a4d4e0');
  private readonly tmpColorA = new THREE.Color();
  private readonly topLightsScratch: ScoredLight[] = [];

  constructor(
    scene: THREE.Scene,
    uniforms: LightingUniforms,
    heightSampler: TerrainHeightSamplerImpl,
  ) {
    this.heightSampler = heightSampler;

    // 1. Procedural Sky Dome (1 draw call)
    const skyBundle = createSkyDomeMaterial(uniforms);
    this.skyMat = skyBundle.material;
    this.skyExtra = skyBundle.extra;
    const skyGeom = new THREE.SphereGeometry(215, 24, 16);
    this.skyMesh = new THREE.Mesh(skyGeom, this.skyMat);
    this.skyMesh.name = 'SkyDomeMesh';
    this.skyMesh.frustumCulled = false;
    scene.add(this.skyMesh);

    // 2. Exponential height-compatible scene haze
    this.sceneFog = new THREE.FogExp2('#2f3d56', 0.0055);
    scene.fog = this.sceneFog;
    scene.background = new THREE.Color('#182236');

    // 3. Single Shadow-Casting Directional Sun/Moon Light (physical r187 intensities)
    this.sunLight = new THREE.DirectionalLight('#ffe4b5', 2.95);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 140;
    this.sunLight.shadow.camera.left = -36;
    this.sunLight.shadow.camera.right = 36;
    this.sunLight.shadow.camera.top = 36;
    this.sunLight.shadow.camera.bottom = -36;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.06;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    // 4. Hemisphere Ambient Fill
    this.hemiLight = new THREE.HemisphereLight('#8db4d8', '#443a2e', 1.45);
    scene.add(this.hemiLight);

    // 5. Fixed pool of <= 6 hero PointLights (tight warm amber hearth falloff; zero runtime recompile!)
    for (let i = 0; i < MAX_POOLED_POINT_LIGHTS; i++) {
      const pl = new THREE.PointLight('#ff9c38', 0, 13, 2.0);
      pl.castShadow = false;
      pl.visible = false;
      scene.add(pl);
      this.pointLights.push(pl);
    }
  }

  public setQuality(renderQuality: RenderQualityPreset): void {
    if (this.renderQuality === renderQuality) return;
    this.renderQuality = renderQuality;

    let nextMapSize = 2048;
    let nextFrustum = 36;
    let nextPointBudget = 6;
    switch (renderQuality) {
      case 'ultra':
        nextMapSize = 2048;
        nextFrustum = 38;
        nextPointBudget = 6;
        break;
      case 'high':
        nextMapSize = 2048;
        nextFrustum = 34;
        nextPointBudget = 6;
        break;
      case 'balanced':
        nextMapSize = 1024;
        nextFrustum = 30;
        nextPointBudget = 4;
        break;
      case 'battery':
        nextMapSize = 512;
        nextFrustum = 26;
        nextPointBudget = 2;
        break;
    }

    this.applyShadowAndPointBudgets(nextMapSize, nextFrustum, nextPointBudget);
  }

  /**
   * Applies closed-loop `AdaptivePerfGovernor` lighting budgets cleanly without reallocating
   * the shadow map unless `shadowMapSize` crosses a rung boundary (`512 <-> 1024 <-> 2048`).
   */
  public applyQualityBudget(budget: QualityBudget): void {
    const nextFrustum =
      budget.shadowMapSize >= 2048 ? 36 : budget.shadowMapSize >= 1024 ? 31 : 26;
    const nextPointBudget = clamp(budget.pointLightBudget, 2, MAX_POOLED_POINT_LIGHTS);
    this.applyShadowAndPointBudgets(budget.shadowMapSize, nextFrustum, nextPointBudget);
  }

  private applyShadowAndPointBudgets(
    nextMapSize: number,
    nextFrustum: number,
    nextPointBudget: number,
  ): void {
    this.activePointLightBudget = nextPointBudget;
    this.shadowFrustumHalf = nextFrustum;

    if (nextMapSize !== this.shadowMapSize) {
      this.shadowMapSize = nextMapSize;
      this.sunLight.shadow.mapSize.set(nextMapSize, nextMapSize);
      if (this.sunLight.shadow.map) {
        this.sunLight.shadow.map.dispose();
        this.sunLight.shadow.map = null;
      }
    }

    const cam = this.sunLight.shadow.camera;
    cam.left = -nextFrustum;
    cam.right = nextFrustum;
    cam.top = nextFrustum;
    cam.bottom = -nextFrustum;
    cam.updateProjectionMatrix();
  }

  public triggerLightningFlash(intensity: number, suppressFlashes = false): void {
    if (suppressFlashes) {
      this.eventLightningBoost = 0;
      return;
    }
    this.eventLightningBoost = Math.max(this.eventLightningBoost, clamp(intensity, 0.5, 1.0));
  }

  public getShadowMapVramBytes(): number {
    // 32-bit depth texture estimate
    return this.shadowMapSize * this.shadowMapSize * 4;
  }

  public update(
    scene: THREE.Scene,
    snapshot: WorldSnapshot,
    uniforms: LightingUniforms,
    oceanExtra: OceanMaterialUniforms,
    cameraPos: THREE.Vector3,
    targetPos: THREE.Vector3,
    activeLayer: WorldLayer,
    layerBlend: number,
    timeSec: number,
    dtSeconds: number,
    reducedMotion: boolean,
  ): { bloomBoost: number } {
    // Keep Sky Dome centered cleanly around camera
    this.skyMesh.position.copy(cameraPos);

    // Decay transient thunderstorm lightning flash (~0.12s)
    if (this.eventLightningBoost > 0.005) {
      this.eventLightningBoost *= Math.exp(-dtSeconds * LIGHTNING_EVENT_DECAY_RATE);
    } else {
      this.eventLightningBoost = 0;
    }

    const w = snapshot.weather;
    const suppressFlashes = reducedMotion || uniforms.uReduceFlashes.value > 0.5;
    if (suppressFlashes) {
      this.eventLightningBoost = 0;
    }
    const lightningFlash = suppressFlashes
      ? 0
      : clamp01(Math.max(w.lightningFlash, this.eventLightningBoost));

    // Compute time-of-day factors: Dawn (06:00-08:00), Day (08:00-15:30), Dusk (15:30-19:30), Night
    const hour = snapshot.clockHour;
    let dawnFactor = 0;
    let duskFactor = 0;
    let nightFactor = 0;

    if (snapshot.phase === 'night') {
      nightFactor = 1;
      duskFactor = 1;
    } else if (snapshot.phase === 'dawn_summary') {
      dawnFactor = 0.85;
    } else if (snapshot.phase === 'dusk') {
      duskFactor = smoothstep(clamp01((hour - 16.0) / 3.2));
      nightFactor = smoothstep(clamp01((hour - 18.2) / 1.4)) * 0.72;
    } else {
      // Day phase
      if (hour < 8.2) {
        dawnFactor = 1.0 - smoothstep(clamp01((hour - 6.0) / 2.2));
      }
      if (hour > 15.2) {
        duskFactor = smoothstep(clamp01((hour - 15.2) / 2.6)) * 0.65;
      }
    }

    // 1. Celestial Sun / Moon arc direction
    let sunElevDeg = 48;
    let sunAzimDeg = -36;
    if (nightFactor >= 0.75) {
      sunElevDeg = 38;
      sunAzimDeg = 32;
    } else if (dawnFactor > 0.05) {
      sunElevDeg = lerp(48, 18, dawnFactor);
      sunAzimDeg = lerp(-36, -78, dawnFactor);
    } else if (duskFactor > 0.05) {
      sunElevDeg = lerp(48, 10, duskFactor);
      sunAzimDeg = lerp(-36, 72, duskFactor);
    }
    const elevRad = (sunElevDeg * Math.PI) / 180;
    const azimRad = (sunAzimDeg * Math.PI) / 180;
    uniforms.uSunDir.value
      .set(
        Math.cos(elevRad) * Math.sin(azimRad),
        Math.sin(elevRad),
        Math.cos(elevRad) * Math.cos(azimRad),
      )
      .normalize();

    // 2. Interpolate §6.2 Storybook Lighting Matrix
    // Base Crisp Autumn Day
    this.colSun.set('#ffe4b5');
    this.colHemiSky.set('#8db4d8');
    this.colHemiGround.set('#443a2e');
    this.colFog.set('#2f3d56');
    this.colZenith.set('#24385c');
    this.colHorizon.set('#7a8ca8');
    this.colLower.set('#1a2438');
    this.colCelestial.set('#ffe6b8');
    this.colOceanDeep.set('#0e1c33');
    this.colOceanShallow.set('#216578');
    this.colOceanFoam.set('#a8d8e6');
    let sunIntensity = 2.95;
    let hemiIntensity = 1.45;
    let fogDensity = 0.0044;
    let bloomBoost = 0.45;

    // Dawn blend
    if (dawnFactor > 0.01) {
      this.colSun.lerp(this.tmpColorA.set('#ffb87a'), dawnFactor);
      this.colHemiSky.lerp(this.tmpColorA.set('#7c86b8'), dawnFactor);
      this.colHemiGround.lerp(this.tmpColorA.set('#3a2d36'), dawnFactor);
      this.colFog.lerp(this.tmpColorA.set('#4a3b5c'), dawnFactor);
      this.colZenith.lerp(this.tmpColorA.set('#2b2448'), dawnFactor);
      this.colHorizon.lerp(this.tmpColorA.set('#c47d7a'), dawnFactor);
      this.colCelestial.lerp(this.tmpColorA.set('#ffc38a'), dawnFactor);
      sunIntensity = lerp(sunIntensity, 2.45, dawnFactor);
      hemiIntensity = lerp(hemiIntensity, 1.25, dawnFactor);
      bloomBoost = lerp(bloomBoost, 0.58, dawnFactor);
    }

    // Golden Dusk blend
    if (duskFactor > 0.01) {
      const d = duskFactor * (1.0 - nightFactor * 0.75);
      this.colSun.lerp(this.tmpColorA.set('#ff7b3b'), d);
      this.colHemiSky.lerp(this.tmpColorA.set('#5b3a6e'), d);
      this.colHemiGround.lerp(this.tmpColorA.set('#261b2e'), d);
      this.colFog.lerp(this.tmpColorA.set('#2e1b3d'), d);
      this.colZenith.lerp(this.tmpColorA.set('#1e1233'), d);
      this.colHorizon.lerp(this.tmpColorA.set('#ad5448'), d);
      this.colCelestial.lerp(this.tmpColorA.set('#ff8f45'), d);
      this.colOceanDeep.lerp(this.tmpColorA.set('#0c1024'), d);
      this.colOceanShallow.lerp(this.tmpColorA.set('#243852'), d);
      this.colOceanFoam.lerp(this.tmpColorA.set('#b89cb8'), d);
      sunIntensity = lerp(sunIntensity, 2.55, d);
      hemiIntensity = lerp(hemiIntensity, 1.05, d);
      fogDensity = lerp(fogDensity, 0.006, d);
      bloomBoost = lerp(bloomBoost, 0.76, d);
    }

    // Moonlit Night + Moon Modifiers (deep cool indigo-plum darkness so warm amber lanterns POP!)
    if (nightFactor > 0.01) {
      let nSun = '#5a82c9';
      let nSunInt = 0.48;
      let nSky = '#151d3b';
      let nGnd = '#070914';
      let nFog = '#060816';
      let nZenith = '#040610';
      let nHoriz = '#121a34';
      let nCel = '#b8d4ff';

      switch (snapshot.moonModifier) {
        case 'harvest_moon':
          nSun = '#f5a94c';
          nSunInt = 0.64;
          nSky = '#241830';
          nGnd = '#0e0a14';
          nFog = '#100a18';
          nHoriz = '#321e28';
          nCel = '#ffd27a';
          break;
        case 'blood_moon':
          nSun = '#e84565';
          nSunInt = 0.56;
          nSky = '#261020';
          nGnd = '#0e060c';
          nFog = '#120610';
          nHoriz = '#361020';
          nCel = '#ff5c78';
          break;
        case 'sea_squall':
          nSun = '#52b8cc';
          nSunInt = 0.52;
          nSky = '#0f2232';
          nGnd = '#060e16';
          nFog = '#06121c';
          nHoriz = '#122e3c';
          nCel = '#8de0f0';
          break;
        case 'all_hallows':
          nSun = '#f5c26b';
          nSunInt = 0.68;
          nSky = '#201638';
          nGnd = '#0d0918';
          nFog = '#0f0a1c';
          nHoriz = '#301d48';
          nCel = '#ffe4a8';
          break;
        case 'peaceful_autumn':
          nSun = '#8880cc';
          nSunInt = 0.60;
          nSky = '#1c1836';
          nGnd = '#0b0918';
          nFog = '#0b091b';
          nHoriz = '#251e40';
          nCel = '#d8ccff';
          break;
      }

      this.colSun.lerp(this.tmpColorA.set(nSun), nightFactor);
      this.colHemiSky.lerp(this.tmpColorA.set(nSky), nightFactor);
      this.colHemiGround.lerp(this.tmpColorA.set(nGnd), nightFactor);
      this.colFog.lerp(this.tmpColorA.set(nFog), nightFactor);
      this.colZenith.lerp(this.tmpColorA.set(nZenith), nightFactor);
      this.colHorizon.lerp(this.tmpColorA.set(nHoriz), nightFactor);
      this.colLower.lerp(this.tmpColorA.set('#04060e'), nightFactor);
      this.colCelestial.lerp(this.tmpColorA.set(nCel), nightFactor);
      this.colOceanDeep.lerp(this.tmpColorA.set('#050814'), nightFactor);
      this.colOceanShallow.lerp(this.tmpColorA.set('#0b1e32'), nightFactor);
      this.colOceanFoam.lerp(this.tmpColorA.set('#4c889e'), nightFactor);

      sunIntensity = lerp(sunIntensity, nSunInt, nightFactor);
      hemiIntensity = lerp(hemiIntensity, 0.34, nightFactor);
      fogDensity = lerp(fogDensity, 0.0086, nightFactor);
      bloomBoost = lerp(bloomBoost, 0.94, nightFactor);
    }

    // 3. Weather Grading (Drizzle / Thunderstorm / Coastal Mist / Moonlit Frost)
    const stormFactor = clamp01(w.rainIntensity * 0.65 + (w.current === 'thunderstorm' ? 0.45 : 0));
    if (stormFactor > 0.02) {
      this.colSun.lerp(this.tmpColorA.set('#597094'), stormFactor * 0.75);
      this.colHemiSky.lerp(this.tmpColorA.set('#242d42'), stormFactor * 0.7);
      this.colHemiGround.lerp(this.tmpColorA.set('#121520'), stormFactor * 0.7);
      this.colFog.lerp(this.tmpColorA.set('#151c2c'), stormFactor * 0.75);
      this.colZenith.lerp(this.tmpColorA.set('#101726'), stormFactor * 0.8);
      this.colHorizon.lerp(this.tmpColorA.set('#28344a'), stormFactor * 0.8);
      sunIntensity = lerp(sunIntensity, 0.88, stormFactor * 0.72);
      hemiIntensity = lerp(hemiIntensity, 0.92, stormFactor * 0.55);
      fogDensity = lerp(fogDensity, 0.0095, stormFactor * 0.65);
      bloomBoost = Math.max(bloomBoost, 0.88);
    }

    if (w.frostIntensity > 0.02) {
      const fr = w.frostIntensity * 0.55;
      this.colSun.lerp(this.tmpColorA.set('#b8dbff'), fr);
      this.colHemiSky.lerp(this.tmpColorA.set('#4c6b96'), fr * 0.6);
      this.colFog.lerp(this.tmpColorA.set('#192542'), fr * 0.5);
    }

    if (w.current === 'coastal_mist') {
      fogDensity = Math.max(fogDensity, 0.0092);
    }

    // Thunderstorm Lightning Directional Flash (`0.12s` `#e3f0ff` spike)
    if (lightningFlash > 0.01) {
      this.colSun.lerp(this.tmpColorA.set('#e3f0ff'), lightningFlash * 0.9);
      this.colHemiSky.lerp(this.tmpColorA.set('#9ec0eb'), lightningFlash * 0.7);
      sunIntensity += lightningFlash * 5.6;
      hemiIntensity += lightningFlash * 1.8;
    }

    // 4. Subterranean Cavern Atmosphere Blend (`layerBlend -> 1`)
    if (layerBlend > 0.005) {
      this.colSun.lerp(this.tmpColorA.set('#4c6b96'), layerBlend);
      this.colHemiSky.lerp(this.tmpColorA.set('#223354'), layerBlend);
      this.colHemiGround.lerp(this.tmpColorA.set('#121326'), layerBlend);
      this.colFog.lerp(this.tmpColorA.set('#080b18'), layerBlend);
      sunIntensity = lerp(sunIntensity, 0.68, layerBlend);
      hemiIntensity = lerp(hemiIntensity, 0.92, layerBlend);
      fogDensity = lerp(fogDensity, 0.0102, layerBlend);
      bloomBoost = lerp(bloomBoost, 0.92, layerBlend);
    }

    // Apply lights & fog
    this.sunLight.color.copy(this.colSun);
    this.sunLight.intensity = sunIntensity;
    this.hemiLight.color.copy(this.colHemiSky);
    this.hemiLight.groundColor.copy(this.colHemiGround);
    this.hemiLight.intensity = hemiIntensity;

    // Texel-snapped directional shadow camera following targetPos cleanly (zero shadow swimming!)
    const texelSize = (this.shadowFrustumHalf * 2) / this.shadowMapSize;
    const snapX = Math.round(targetPos.x / texelSize) * texelSize;
    const snapZ = Math.round(targetPos.z / texelSize) * texelSize;
    const snapY = Math.round(targetPos.y / texelSize) * texelSize;
    this.sunLight.target.position.set(snapX, snapY, snapZ);
    this.sunLight.position
      .copy(uniforms.uSunDir.value)
      .multiplyScalar(58)
      .add(this.sunLight.target.position);
    this.sunLight.target.updateMatrixWorld();

    this.sceneFog.color.copy(this.colFog);
    this.sceneFog.density = fogDensity;
    if (scene.background instanceof THREE.Color) {
      scene.background.copy(this.colFog);
    }

    // Update sky & ocean extra uniforms
    this.skyExtra.uSkyZenith.value.copy(this.colZenith);
    this.skyExtra.uSkyHorizon.value.copy(this.colHorizon);
    this.skyExtra.uSkyLower.value.copy(this.colLower);
    this.skyExtra.uCelestialColor.value.copy(this.colCelestial);
    this.skyExtra.uCloudCover.value = w.cloudCover;

    oceanExtra.uDeepColor.value.copy(this.colOceanDeep);
    oceanExtra.uShallowColor.value.copy(this.colOceanShallow);
    oceanExtra.uFoamColor.value.copy(this.colOceanFoam);

    // Update shared `LightingUniforms` consumed by all world + entity + VFX shaders
    uniforms.uTime.value = timeSec;
    uniforms.uWindDir.value.set(w.windX, w.windZ);
    if (uniforms.uWindDir.value.lengthSq() < 1e-4) {
      uniforms.uWindDir.value.set(Math.cos(w.windAngle), Math.sin(w.windAngle));
    } else {
      uniforms.uWindDir.value.normalize();
    }
    uniforms.uWindSpeed.value = w.windSpeed;
    uniforms.uRainIntensity.value = w.rainIntensity;
    uniforms.uFrostIntensity.value = w.frostIntensity;
    uniforms.uLightningFlash.value = lightningFlash;
    uniforms.uNightFactor.value = nightFactor;
    uniforms.uTideHeight.value = w.tideHeight;
    uniforms.uWorldSize.value.set(snapshot.grid.width, snapshot.grid.height);
    uniforms.uFogColor.value.copy(this.colFog);
    uniforms.uSunColor.value.copy(this.colSun);
    uniforms.uCavernBlend.value = layerBlend;

    // 5. Bind closest <= 6 pooled hero PointLights nearest camera target
    this.updatePooledPointLights(
      snapshot.lights,
      targetPos,
      activeLayer,
      nightFactor,
      layerBlend,
      timeSec,
      reducedMotion,
    );

    return { bloomBoost };
  }

  private updatePooledPointLights(
    lights: readonly LightEmitterSnapshot[],
    targetPos: THREE.Vector3,
    activeLayer: WorldLayer,
    nightFactor: number,
    layerBlend: number,
    timeSec: number,
    reducedMotion: boolean,
  ): void {
    const budget = this.activePointLightBudget;
    this.topLightsScratch.length = 0;

    for (let i = 0; i < lights.length; i++) {
      const l = lights[i];
      if (l.layer !== activeLayer) continue;

      const dx = l.x - targetPos.x;
      const dz = l.y - targetPos.z;
      const distSq = dx * dx + dz * dz;
      if (distSq > 46 * 46) continue;

      let weight = 1.0;
      if (l.kind === 'cabin' || l.kind === 'lighthouse') weight = 2.6;
      else if (l.kind === 'bonfire' || l.kind === 'fire') weight = 2.1;
      else if (l.kind === 'shrine' || l.kind === 'beacon' || l.kind === 'spire' || l.kind === 'lantern_arch') weight = 1.8;
      else if (l.kind === 'cavern_lantern' || l.kind === 'portal') weight = 2.0;

      const score = weight / (distSq + 8.0);
      if (this.topLightsScratch.length < budget) {
        this.topLightsScratch.push({ light: l, score });
      } else {
        // Replace lowest-scored light in tiny fixed pool (<= 6 elements)
        let minIdx = 0;
        for (let k = 1; k < this.topLightsScratch.length; k++) {
          if (this.topLightsScratch[k].score < this.topLightsScratch[minIdx].score) {
            minIdx = k;
          }
        }
        if (score > this.topLightsScratch[minIdx].score) {
          this.topLightsScratch[minIdx].light = l;
          this.topLightsScratch[minIdx].score = score;
        }
      }
    }

    const activeMult = Math.max(lerp(0.18, 1.35, nightFactor), layerBlend * 1.15);

    for (let i = 0; i < MAX_POOLED_POINT_LIGHTS; i++) {
      const pl = this.pointLights[i];
      if (i < this.topLightsScratch.length) {
        const l = this.topLightsScratch[i].light;
        const groundY = this.heightSampler.sampleHeight(l.x, l.y, activeLayer);
        const yHover = l.kind === 'cabin' ? 2.2 : l.kind === 'lighthouse' ? 4.5 : 1.65;
        const flicker =
          reducedMotion || l.flicker <= 0
            ? 1.0
            : 1.0 + Math.sin(timeSec * (5.6 + i * 0.9) + i * 2.3) * l.flicker * 0.14;

        pl.visible = true;
        pl.position.set(l.x, groundY + yHover, l.y);
        pl.color.set(l.color);
        const isWarmPool =
          l.kind === 'cabin' ||
          l.kind === 'beacon' ||
          l.kind === 'lamp' ||
          l.kind === 'cottage' ||
          l.kind === 'bonfire' ||
          l.kind === 'lantern_arch' ||
          l.kind === 'fire';
        if (activeLayer === 0 && isWarmPool) {
          // Rich saturated hearth-amber tint so nighttime pools feel warm & inviting
          pl.color.lerp(this.tmpColorA.set('#ff9933'), 0.35);
        }
        pl.distance = clamp(l.radius * 1.12, 5.5, 13.5);
        pl.intensity = (l.kind === 'cabin' ? 11.5 : 8.2) * activeMult * flicker;
      } else {
        pl.visible = false;
        pl.intensity = 0;
      }
    }
  }

  public dispose(): void {
    this.skyMesh.geometry.dispose();
    this.skyMat.dispose();
    if (this.sunLight.shadow.map) {
      this.sunLight.shadow.map.dispose();
    }
  }
}
