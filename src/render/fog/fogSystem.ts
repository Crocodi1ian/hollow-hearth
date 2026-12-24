import * as THREE from 'three';
import type { WorldSnapshot } from '../../sim/types.ts';
import {
  createMiasmaCloudMaterial,
  createSeaFogMaterial,
  type FogExtraUniforms,
} from '../shaders/fogShader.ts';
import type { LightingUniforms } from '../types.ts';

/**
 * Dual-Layer Translucent Volumetric-Feel Fog System (`3` draw calls total):
 * - 2 parallax-drifting translucent Miasma cloud planes (`y = 4.2m` & `y = 8.2m`, max combined
 *   opacity `<= 0.54`, revealing Obsidian Mountain peaks, swaying pines & pulsing Shrine Pillars!)
 * - 1 eerie bioluminescent coastal Sea-Fog lowland mist sheet (`y = 1.55m`, `elev < 4.5m`)
 *   visibly recoiling from Safe Haven amber wards!
 */
export class VolumetricFogSystem {
  public readonly group = new THREE.Group();
  private readonly extra: FogExtraUniforms;

  private readonly miasmaLowerMat: THREE.ShaderMaterial;
  private readonly miasmaUpperMat: THREE.ShaderMaterial;
  private readonly seaFogMat: THREE.ShaderMaterial;

  private miasmaLowerMesh: THREE.Mesh | null = null;
  private miasmaUpperMesh: THREE.Mesh | null = null;
  private seaFogMesh: THREE.Mesh | null = null;

  private cachedWidth = 0;
  private cachedHeight = 0;
  private vramBytes = 0;

  private readonly targetMiasma = new THREE.Color('#231c3a');
  private readonly targetWisp = new THREE.Color('#5a4984');
  private readonly targetSeaFog = new THREE.Color('#22e2d4');

  constructor(uniforms: LightingUniforms, elevTex: THREE.DataTexture) {
    this.group.name = 'VolumetricFogGroup';

    this.extra = {
      uMiasmaColor: { value: new THREE.Color('#231c3a') },
      uMiasmaWispColor: { value: new THREE.Color('#5a4984') },
      uSeaFogColor: { value: new THREE.Color('#22e2d4') },
      uWeatherFogLift: { value: 0 },
      uElevTex: { value: elevTex },
    };

    this.miasmaLowerMat = createMiasmaCloudMaterial(uniforms, this.extra, 0);
    this.miasmaUpperMat = createMiasmaCloudMaterial(uniforms, this.extra, 1);
    this.seaFogMat = createSeaFogMaterial(uniforms, this.extra);
  }

  public syncWorldSize(width: number, height: number): void {
    if (width === this.cachedWidth && height === this.cachedHeight) return;
    this.cachedWidth = width;
    this.cachedHeight = height;
    this.disposeMeshes();

    const makePlane = (name: string, mat: THREE.ShaderMaterial, order: number): THREE.Mesh => {
      const geom = new THREE.PlaneGeometry(width, height, 24, 24);
      geom.rotateX(-Math.PI / 2);
      geom.translate(width * 0.5, 0, height * 0.5);
      const mesh = new THREE.Mesh(geom, mat);
      mesh.name = name;
      mesh.renderOrder = order;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return mesh;
    };

    // Render Coastal Sea-Fog ABOVE Miasma (renderOrder 9) so spectral sea-teal always reads crisply over purple mist!
    this.miasmaLowerMesh = makePlane('AncientMiasmaLowerMesh', this.miasmaLowerMat, 7);
    this.miasmaUpperMesh = makePlane('AncientMiasmaUpperMesh', this.miasmaUpperMat, 8);
    this.seaFogMesh = makePlane('CoastalSeaFogMesh', this.seaFogMat, 9);

    this.vramBytes = 3 * 25 * 25 * 32;
  }

  public update(snapshot: WorldSnapshot, dtSeconds: number, isBattery: boolean): void {
    this.syncWorldSize(snapshot.grid.width, snapshot.grid.height);

    // Battery saver skips upper Miasma layer to trim overdraw while preserving translucent mist look
    if (this.miasmaUpperMesh) {
      this.miasmaUpperMesh.visible = !isBattery && !snapshot.lighthouseLit;
    }
    if (this.miasmaLowerMesh) {
      this.miasmaLowerMesh.visible = !snapshot.lighthouseLit;
    }

    // Tint Miasma & Sea-Fog cleanly per Moon Modifier and Weather (keeping Sea-Fog unequivocally bioluminescent teal!)
    const mod = snapshot.moonModifier;
    if (snapshot.phase === 'night' && mod === 'blood_moon') {
      this.targetMiasma.set('#281028');
      this.targetWisp.set('#703250');
      this.targetSeaFog.set('#38d6c4');
    } else if (snapshot.phase === 'night' && mod === 'harvest_moon') {
      this.targetMiasma.set('#261c2c');
      this.targetWisp.set('#735856');
      this.targetSeaFog.set('#32dec8');
    } else if (snapshot.phase === 'night' && mod === 'all_hallows') {
      this.targetMiasma.set('#22193a');
      this.targetWisp.set('#705a9e');
      this.targetSeaFog.set('#2ee8dc');
    } else if (snapshot.weather.current === 'thunderstorm') {
      this.targetMiasma.set('#161e34');
      this.targetWisp.set('#405274');
      this.targetSeaFog.set('#20dcd4');
    } else {
      this.targetMiasma.set('#1e1834');
      this.targetWisp.set('#564680');
      this.targetSeaFog.set('#22e2d4');
    }

    const alpha = Math.min(1, dtSeconds * 3.0);
    this.extra.uMiasmaColor.value.lerp(this.targetMiasma, alpha);
    this.extra.uMiasmaWispColor.value.lerp(this.targetWisp, alpha);
    this.extra.uSeaFogColor.value.lerp(this.targetSeaFog, alpha);

    // Rolling Coastal Mist weather lifts low valley mist visibly
    const targetLift =
      snapshot.weather.current === 'coastal_mist'
        ? 0.85
        : snapshot.weather.target === 'coastal_mist'
          ? 0.85 * snapshot.weather.transitionProgress
          : snapshot.weather.current === 'autumn_drizzle'
            ? 0.22
            : 0.0;
    this.extra.uWeatherFogLift.value += (targetLift - this.extra.uWeatherFogLift.value) * alpha;
  }

  public getVramBytes(): number {
    return this.vramBytes;
  }

  private disposeMeshes(): void {
    for (const mesh of [this.miasmaLowerMesh, this.miasmaUpperMesh, this.seaFogMesh]) {
      if (mesh) {
        this.group.remove(mesh);
        mesh.geometry.dispose();
      }
    }
    this.miasmaLowerMesh = null;
    this.miasmaUpperMesh = null;
    this.seaFogMesh = null;
  }

  public dispose(): void {
    this.disposeMeshes();
    this.miasmaLowerMat.dispose();
    this.miasmaUpperMat.dispose();
    this.seaFogMat.dispose();
  }
}
