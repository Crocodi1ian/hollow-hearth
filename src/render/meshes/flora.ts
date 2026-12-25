import * as THREE from 'three';
import type { ObstacleKind, RenderQualityPreset, WorldLayer } from '../../core/types.ts';
import type { QualityBudget, QualityTier } from '../../platform/types.ts';
import type { WorldSnapshot } from '../../sim/types.ts';
import {
  BIOME_INDEX_TO_ID,
  TILE_FLAG_PATH,
  TILE_FLAG_TILLED,
  TerrainId,
} from '../../world/types.ts';
import type { IWorldAssetKit, SceneContext3D } from '../types.ts';
import {
  GeometryBuilder,
  STORY_COLORS,
  createStorybookMaterial,
} from './geometryKit.ts';

function tileHash(x: number, y: number, salt: number): number {
  let h = (x * 374761393 + y * 668265263 + salt * 1442695041) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/**
 * Builds painterly low-poly 3D geometries for all 8 ObstacleKinds + multi-variant trees.
 */
export function buildObstacleGeometry(kind: ObstacleKind, variant = 0): THREE.BufferGeometry {
  const b = new GeometryBuilder();
  const v = Math.abs(Math.floor(variant));

  switch (kind) {
    case 'pine_tree': {
      const style = v % 3;
      if (style === 0) {
        // Variant 0: Tall 3-tier Whispering Pine
        b.addCylinder(0, 0.45, 0, 0.14, 0.24, 0.9, 6, STORY_COLORS.timberDark);
        b.addCone(0, 1.25, 0, 0.82, 1.18, 7, STORY_COLORS.pineDeep, {
          sway: 0.26,
          swayBase: 0.04,
          crestColor: STORY_COLORS.pineMid,
        });
        b.addCone(0, 1.98, 0, 0.66, 1.06, 7, STORY_COLORS.pineMid, {
          sway: 0.55,
          swayBase: 0.18,
          crestColor: STORY_COLORS.pineBright,
        });
        b.addCone(0, 2.66, 0, 0.46, 0.94, 7, STORY_COLORS.pineBright, {
          sway: 0.92,
          swayBase: 0.42,
        });
      } else if (style === 1) {
        // Variant 1: Windswept Crooked 4-tier Mountain Pine
        b.addCylinder(0, 0.42, 0, 0.13, 0.23, 0.88, 6, STORY_COLORS.timberMid, { rotZ: 0.07 });
        b.addCone(0.04, 1.06, 0, 0.78, 0.96, 7, STORY_COLORS.pineDeep, {
          sway: 0.24,
          rotZ: 0.05,
        });
        b.addCone(0.08, 1.66, 0.03, 0.64, 0.92, 7, STORY_COLORS.pineMid, {
          sway: 0.5,
          rotZ: 0.08,
        });
        b.addCone(0.11, 2.22, 0.04, 0.48, 0.84, 7, STORY_COLORS.pineMid, {
          sway: 0.76,
          rotZ: 0.06,
        });
        b.addCone(0.13, 2.74, 0.05, 0.32, 0.72, 6, STORY_COLORS.pineBright, {
          sway: 1.04,
          rotZ: 0.09,
        });
      } else {
        // Variant 2: Gnarled Graveyard Yew / Twisted Woodland Sentinel
        b.addCylinder(0, 0.54, 0, 0.15, 0.27, 1.12, 6, STORY_COLORS.timberDark, { rotZ: -0.09 });
        b.addBox(-0.26, 0.96, 0.08, 0.42, 0.12, 0.12, STORY_COLORS.timberDark, { rotZ: 0.45 });
        b.addSphere(0, 1.48, 0, 0.74, 0.52, 0.72, 7, 5, STORY_COLORS.yewDark, {
          sway: 0.48,
          crestColor: STORY_COLORS.yewMid,
        });
        b.addSphere(-0.42, 1.24, 0.14, 0.44, 0.34, 0.42, 6, 5, STORY_COLORS.yewMid, {
          sway: 0.58,
        });
        b.addSphere(0.32, 1.72, -0.1, 0.46, 0.38, 0.44, 6, 5, STORY_COLORS.yewMid, {
          sway: 0.74,
        });
      }
      break;
    }

    case 'autumn_maple': {
      const style = v % 2;
      if (style === 0) {
        // Lush Crimson/Amber Storybook Autumn Maple
        b.addCylinder(0, 0.56, 0, 0.15, 0.26, 1.16, 6, STORY_COLORS.timberMid);
        b.addCylinder(0.2, 1.02, 0.06, 0.08, 0.12, 0.58, 5, STORY_COLORS.timberMid, { rotZ: -0.45 });
        b.addCylinder(-0.18, 1.04, -0.08, 0.08, 0.11, 0.54, 5, STORY_COLORS.timberMid, { rotZ: 0.42 });
        b.addSphere(0, 1.76, 0, 0.86, 0.68, 0.84, 8, 6, STORY_COLORS.mapleOrange, {
          sway: 0.66,
          swayBase: 0.2,
          crestColor: STORY_COLORS.mapleGold,
        });
        b.addSphere(0.52, 1.54, 0.24, 0.54, 0.44, 0.52, 7, 5, STORY_COLORS.mapleCrimson, {
          sway: 0.72,
          crestColor: STORY_COLORS.mapleOrange,
        });
        b.addSphere(-0.48, 1.58, -0.22, 0.56, 0.46, 0.54, 7, 5, STORY_COLORS.mapleGold, {
          sway: 0.74,
        });
        b.addSphere(0.06, 2.28, -0.08, 0.52, 0.42, 0.5, 7, 5, STORY_COLORS.mapleGold, {
          sway: 0.94,
        });
      } else {
        // Cinder Apple Tree laden with scarlet orchard apples
        b.addCylinder(0, 0.5, 0, 0.14, 0.24, 1.02, 6, STORY_COLORS.timberDark);
        b.addSphere(0, 1.54, 0, 0.8, 0.62, 0.78, 8, 6, STORY_COLORS.mapleCrimson, {
          sway: 0.62,
          crestColor: STORY_COLORS.mapleOrange,
        });
        b.addSphere(-0.4, 1.4, 0.26, 0.48, 0.4, 0.48, 7, 5, STORY_COLORS.mapleOrange, {
          sway: 0.68,
        });
        const apples: readonly [number, number, number][] = [
          [0.54, 1.44, 0.34],
          [-0.48, 1.38, 0.42],
          [0.24, 1.88, 0.46],
          [-0.22, 1.62, -0.58],
          [0.48, 1.66, -0.34],
        ];
        for (const [ax, ay, az] of apples) {
          b.addSphere(ax, ay, az, 0.1, 0.1, 0.1, 5, 4, STORY_COLORS.appleScarlet, {
            emissive: 0.55,
            sway: 0.65,
          });
        }
      }
      break;
    }

    case 'stone_boulder': {
      b.addSphere(0, 0.34, 0, 0.52, 0.42, 0.46, 6, 4, STORY_COLORS.stoneMid, {
        rotY: 0.4,
        crestColor: STORY_COLORS.stoneLight,
      });
      b.addSphere(0.36, 0.22, 0.22, 0.3, 0.24, 0.28, 6, 4, STORY_COLORS.stoneDark, { rotY: 1.1 });
      b.addSphere(-0.32, 0.18, -0.18, 0.26, 0.22, 0.24, 5, 4, STORY_COLORS.stoneLight);
      b.addSphere(-0.04, 0.68, 0.04, 0.32, 0.11, 0.28, 6, 4, STORY_COLORS.mossBright);
      break;
    }

    case 'bramble_patch': {
      b.addSphere(0, 0.28, 0, 0.48, 0.32, 0.46, 7, 5, STORY_COLORS.brambleDark, { sway: 0.22 });
      b.addSphere(0.24, 0.22, 0.18, 0.32, 0.24, 0.3, 6, 4, STORY_COLORS.brambleVine, { sway: 0.28 });
      b.addSphere(-0.22, 0.24, -0.16, 0.3, 0.24, 0.32, 6, 4, STORY_COLORS.brambleVine, { sway: 0.28 });
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.5;
        b.addBlade(Math.cos(a) * 0.24, 0.14, Math.sin(a) * 0.24, 0.09, 0.44, 0.22, a, STORY_COLORS.brambleDark, STORY_COLORS.brambleVine, 0.42);
      }
      b.addSphere(0.14, 0.44, 0.2, 0.065, 0.065, 0.065, 5, 4, STORY_COLORS.pumpkinBright, { emissive: 0.75 });
      b.addSphere(-0.18, 0.38, 0.14, 0.06, 0.06, 0.06, 5, 4, STORY_COLORS.wispBerry, { emissive: 1.25 });
      break;
    }

    case 'witchstone_vein': {
      b.addSphere(0, 0.28, 0, 0.52, 0.34, 0.48, 6, 4, STORY_COLORS.basaltDark);
      b.addSphere(-0.28, 0.22, 0.2, 0.32, 0.24, 0.28, 5, 4, STORY_COLORS.basaltMid);
      b.addCrystal(0, 0.24, 0, 0.18, 0.88, STORY_COLORS.witchstoneGlow, {
        emissive: 2.6,
        rotZ: 0.14,
      });
      b.addCrystal(0.22, 0.18, 0.14, 0.13, 0.64, STORY_COLORS.crystalTeal, {
        emissive: 2.5,
        rotZ: -0.34,
        rotX: 0.18,
      });
      b.addCrystal(-0.22, 0.16, -0.14, 0.13, 0.58, STORY_COLORS.witchstoneGlow, {
        emissive: 2.4,
        rotZ: 0.36,
        rotX: -0.2,
      });
      b.addCrystal(0.04, 0.18, -0.24, 0.11, 0.52, STORY_COLORS.crystalTeal, {
        emissive: 2.3,
        rotX: -0.32,
      });
      break;
    }

    case 'driftwood_pile': {
      b.addCylinder(0, 0.14, 0, 0.13, 0.16, 0.96, 6, STORY_COLORS.timberDrift, {
        rotZ: Math.PI * 0.48,
        rotY: 0.32,
      });
      b.addCylinder(0.06, 0.26, 0.12, 0.1, 0.12, 0.78, 6, STORY_COLORS.timberLight, {
        rotZ: Math.PI * 0.42,
        rotY: -0.58,
      });
      b.addSphere(-0.28, 0.14, 0.22, 0.22, 0.16, 0.2, 5, 4, STORY_COLORS.stoneMid);
      b.addCrystal(0.24, 0.12, -0.18, 0.08, 0.28, STORY_COLORS.frostMint, {
        emissive: 1.4,
        rotZ: -0.22,
      });
      break;
    }

    case 'stalagmite': {
      b.addCone(0, 0.78, 0, 0.38, 1.56, 6, STORY_COLORS.basaltMid, {
        crestColor: STORY_COLORS.stoneLight,
      });
      b.addCone(0.28, 0.48, 0.2, 0.24, 0.96, 5, STORY_COLORS.basaltDark, { rotZ: -0.08 });
      b.addCone(-0.24, 0.38, -0.16, 0.2, 0.76, 5, STORY_COLORS.basaltMid, { rotZ: 0.1 });
      b.addCrystal(0.08, 0.58, 0.16, 0.07, 0.32, STORY_COLORS.crystalTeal, {
        emissive: 1.9,
        rotZ: -0.25,
      });
      break;
    }

    case 'glowcap_cluster': {
      const shrooms: readonly [number, number, number, number, number][] = [
        [0, 0, 1.15, 0.48, STORY_COLORS.glowcapTeal],
        [-0.36, 0.22, 0.78, 0.34, STORY_COLORS.glowcapAmber],
        [0.34, -0.18, 0.86, 0.38, STORY_COLORS.glowcapTeal],
        [0.12, 0.34, 0.56, 0.24, STORY_COLORS.glowcapTeal],
      ];
      for (const [mx, mz, mh, mr, capCol] of shrooms) {
        b.addCylinder(mx, mh * 0.44, mz, mr * 0.22, mr * 0.32, mh * 0.88, 6, STORY_COLORS.glowcapStem);
        b.addSphere(mx, mh * 0.88, mz, mr, mr * 0.46, mr, 8, 5, capCol, {
          emissive: 2.35,
        });
      }
      break;
    }
  }

  return b.build();
}

function buildUnderstoryFernGeometry(): THREE.BufferGeometry {
  const b = new GeometryBuilder();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + (i % 2) * 0.2;
    const h = 0.42 + (i % 3) * 0.1;
    b.addBlade(0, 0, 0, 0.16, h, 0.26, a, STORY_COLORS.pineDeep, STORY_COLORS.fernGreen, 0.65);
  }
  return b.build();
}

function buildWildflowerGeometry(): THREE.BufferGeometry {
  const b = new GeometryBuilder();
  const blooms: readonly [number, number, number, number][] = [
    [0, 0, 0.34, STORY_COLORS.festivalGold],
    [-0.14, 0.12, 0.28, STORY_COLORS.moonbloomViolet],
    [0.14, 0.1, 0.3, STORY_COLORS.pumpkinBright],
    [0.02, -0.14, 0.26, STORY_COLORS.wispBerry],
  ];
  for (let i = 0; i < blooms.length; i++) {
    const [bx, bz, bh, col] = blooms[i];
    b.addBlade(bx, 0, bz, 0.055, bh, 0.06, i * 1.4, STORY_COLORS.fernGreen, STORY_COLORS.mossBright, 0.45);
    b.addSphere(bx, bh + 0.03, bz, 0.075, 0.055, 0.075, 5, 4, col, {
      emissive: 0.9,
      sway: 0.55,
    });
  }
  return b.build();
}

function buildGrassTuftGeometry(): THREE.BufferGeometry {
  const b = new GeometryBuilder();
  b.addBlade(-0.07, 0, 0.03, 0.08, 0.36, 0.1, 0.2, STORY_COLORS.grassBase, STORY_COLORS.grassTip, 0.85);
  b.addBlade(0.06, 0, -0.04, 0.08, 0.42, 0.12, 2.2, STORY_COLORS.grassBase, STORY_COLORS.grassTip, 0.95);
  b.addBlade(0.02, 0, 0.07, 0.07, 0.3, 0.09, 4.1, STORY_COLORS.grassBase, STORY_COLORS.grassTip, 0.78);
  b.addBlade(-0.04, 0, -0.06, 0.07, 0.33, 0.11, 5.4, STORY_COLORS.grassBase, STORY_COLORS.grassTip, 0.82);
  return b.build();
}

interface ObstacleInstanceRef {
  readonly mesh: THREE.InstancedMesh;
  readonly index: number;
  readonly layer: WorldLayer;
  readonly basePos: [number, number, number];
  readonly yOffset: number;
  readonly baseScaleX: number;
  readonly baseScaleY: number;
  readonly baseScaleZ: number;
  readonly rotY: number;
  hitPulse: number;
  sproutProgress: number; // 1.0 = fully grown, < 1.0 = cozy 0.4s planted grove spring-sprout!
}

interface AmbientInstanceRef {
  readonly mesh: THREE.InstancedMesh;
  readonly index: number;
  readonly wx: number;
  readonly wz: number;
  readonly yOffset: number;
  readonly rotY: number;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  hidden: boolean;
}

const DUMMY_OBJ = new THREE.Object3D();
const SCRATCH_TINT = new THREE.Color();

function getGrassBudget(qualityTier: QualityTier, preset: RenderQualityPreset): number {
  if (preset === 'battery') return 1800;
  if (preset === 'balanced') return 4000;
  if (qualityTier === 'mobile-crisp') return 3600;
  return 9000;
}

/**
 * Dense multi-stratum GPU-instanced forests, understory, cavern geology, post-rain blooms,
 * live-terraforming re-grounding, planted grove spring-sprouts, and O(1) governor-scaled
 * wind-rippling ground cover grass & autumn leaf tufts!
 *
 * Surface draw calls: <= 12 (all InstancedMesh, zero per-tree draw calls!)
 * Cavern draw calls: <= 4 (only visible when cavernGroup is active!)
 */
export class FloraLayer {
  private ctx: SceneContext3D | null = null;
  private readonly assetKit: IWorldAssetKit;

  private surfaceFoliageMat: THREE.MeshStandardMaterial | null = null;
  private surfaceRigidMat: THREE.MeshStandardMaterial | null = null;
  private cavernRigidMat: THREE.MeshStandardMaterial | null = null;

  private grassGeo: THREE.BufferGeometry | null = null;
  private fernGeo: THREE.BufferGeometry | null = null;
  private wildflowerGeo: THREE.BufferGeometry | null = null;

  // Surface InstancedMeshes (12 max)
  private pineTallMesh: THREE.InstancedMesh | null = null;
  private pineCrookedMesh: THREE.InstancedMesh | null = null;
  private yewMesh: THREE.InstancedMesh | null = null;
  private mapleMesh: THREE.InstancedMesh | null = null;
  private appleTreeMesh: THREE.InstancedMesh | null = null;
  private boulderMesh: THREE.InstancedMesh | null = null;
  private brambleMesh: THREE.InstancedMesh | null = null;
  private fernMesh: THREE.InstancedMesh | null = null;
  private witchstoneSurfMesh: THREE.InstancedMesh | null = null;
  private driftwoodMesh: THREE.InstancedMesh | null = null;
  private wildflowerMesh: THREE.InstancedMesh | null = null;
  private grassMesh: THREE.InstancedMesh | null = null;

  // Cavern InstancedMeshes (4 max)
  private stalagmiteMesh: THREE.InstancedMesh | null = null;
  private glowcapCavernMesh: THREE.InstancedMesh | null = null;
  private witchstoneCavernMesh: THREE.InstancedMesh | null = null;
  private boulderCavernMesh: THREE.InstancedMesh | null = null;

  private readonly obstacleRefs = new Map<number, ObstacleInstanceRef>();
  private readonly tileAmbientRefs = new Map<number, AmbientInstanceRef[]>();
  private readonly animatedObstacles = new Set<number>();
  private gridWidth = 80;
  private lastObstacleCount = -1;
  private lastBloomCount = -1;
  private lastTerrainVersion = -1;
  private lastWaterVersion = -1;
  private baseWildflowerCount = 0;
  private baseCavernGlowcapCount = 0;
  private maxGrassCount = 0;
  private maxFernCount = 0;
  private foliageDensityScale = 1.0;
  private governorActive = false;

  private qualityTier: QualityTier = 'desktop-rich';
  private renderQuality: RenderQualityPreset = 'high';
  private lastSnapshot: WorldSnapshot | null = null;

  constructor(assetKit: IWorldAssetKit) {
    this.assetKit = assetKit;
  }

  init(ctx: SceneContext3D): void {
    this.ctx = ctx;
    this.qualityTier = ctx.qualityTier;
    this.renderQuality = ctx.renderQuality;

    this.surfaceFoliageMat = createStorybookMaterial(ctx.uniforms, {
      roughness: 0.86,
      metalness: 0.02,
      windStrength: 1.0,
      cacheKey: 'flora_foliage',
    });
    this.surfaceRigidMat = createStorybookMaterial(ctx.uniforms, {
      roughness: 0.84,
      metalness: 0.05,
      windStrength: 0.25,
      cacheKey: 'flora_rigid',
    });
    this.cavernRigidMat = createStorybookMaterial(ctx.uniforms, {
      roughness: 0.8,
      metalness: 0.08,
      windStrength: 0.0,
      isCavern: true,
      cacheKey: 'flora_cavern',
    });

    this.grassGeo = buildGrassTuftGeometry();
    this.fernGeo = buildUnderstoryFernGeometry();
    this.wildflowerGeo = buildWildflowerGeometry();
  }

  setQuality(qualityTier: QualityTier, renderQuality: RenderQualityPreset): void {
    const prevBudget = getGrassBudget(this.qualityTier, this.renderQuality);
    const nextBudget = getGrassBudget(qualityTier, renderQuality);
    this.qualityTier = qualityTier;
    this.renderQuality = renderQuality;
    const allowTreeShadows = renderQuality !== 'battery' && qualityTier !== 'mobile-crisp';
    const allowMinorShadows =
      allowTreeShadows && (renderQuality === 'ultra' || renderQuality === 'high');
    if (this.pineTallMesh) this.pineTallMesh.castShadow = allowTreeShadows;
    if (this.mapleMesh) this.mapleMesh.castShadow = allowTreeShadows;
    if (this.pineCrookedMesh) this.pineCrookedMesh.castShadow = allowMinorShadows;
    if (this.yewMesh) this.yewMesh.castShadow = allowMinorShadows;
    if (this.appleTreeMesh) this.appleTreeMesh.castShadow = allowMinorShadows;
    if (!this.governorActive && prevBudget !== nextBudget && this.lastSnapshot) {
      this.syncWorldStatic(this.lastSnapshot);
    }
  }

  /**
   * O(1) AdaptivePerfGovernor foliage budget scaling: updates `InstancedMesh.count` directly
   * with ZERO GPU buffer reallocation or geometry rebuilds!
   */
  applyQualityBudget(budget: QualityBudget): void {
    this.governorActive = true;
    this.foliageDensityScale = Math.max(0.1, Math.min(1.0, budget.foliageDensity));
    this.applyFoliageDensityO1();

    const allowTreeShadows = budget.rung >= 2;
    const allowMinorShadows = budget.rung >= 5;
    if (this.pineTallMesh) this.pineTallMesh.castShadow = allowTreeShadows;
    if (this.mapleMesh) this.mapleMesh.castShadow = allowTreeShadows;
    if (this.pineCrookedMesh) this.pineCrookedMesh.castShadow = allowMinorShadows;
    if (this.yewMesh) this.yewMesh.castShadow = allowMinorShadows;
    if (this.appleTreeMesh) this.appleTreeMesh.castShadow = allowMinorShadows;
  }

  private applyFoliageDensityO1(): void {
    if (this.grassMesh) {
      this.grassMesh.count = Math.min(
        this.maxGrassCount,
        Math.max(0, Math.floor(this.maxGrassCount * this.foliageDensityScale)),
      );
    }
    if (this.fernMesh) {
      this.fernMesh.count = Math.min(
        this.maxFernCount,
        Math.max(0, Math.floor(this.maxFernCount * Math.min(1.0, this.foliageDensityScale * 1.12))),
      );
    }
  }

  triggerObstacleHit(tx: number, ty: number, layer: WorldLayer): void {
    const snap = this.lastSnapshot;
    if (!snap) return;
    const obsId =
      layer === 1
        ? snap.cavern.obstacleAt[ty * snap.cavern.width + tx]
        : snap.grid.obstacleAt[ty * snap.grid.width + tx];
    if (obsId > 0) {
      const ref = this.obstacleRefs.get(obsId);
      if (ref) {
        ref.hitPulse = 1.0;
        this.animatedObstacles.add(obsId);
      }
    }
  }

  /**
   * Immediately clears any ambient decorative tree, fern, wildflower, or grass tuft
   * from a tile footprint whenever the player builds, tills, or lays cobblestone!
   */
  clearAmbientFootprint(tx: number, ty: number, w = 1, h = 1): void {
    const gw = this.gridWidth;
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        const key = (ty + dy) * gw + (tx + dx);
        const refs = this.tileAmbientRefs.get(key);
        if (!refs) continue;
        for (let i = 0; i < refs.length; i++) {
          const ref = refs[i];
          if (ref.hidden) continue;
          ref.hidden = true;
          DUMMY_OBJ.position.set(0, -100, 0);
          DUMMY_OBJ.scale.set(0, 0, 0);
          DUMMY_OBJ.updateMatrix();
          ref.mesh.setMatrixAt(ref.index, DUMMY_OBJ.matrix);
          ref.mesh.instanceMatrix.needsUpdate = true;
        }
        this.tileAmbientRefs.delete(key);
      }
    }
  }

  private clearMeshes(): void {
    const removeMesh = (m: THREE.InstancedMesh | null): void => {
      if (!m) return;
      m.parent?.remove(m);
      m.dispose();
    };
    removeMesh(this.pineTallMesh);
    removeMesh(this.pineCrookedMesh);
    removeMesh(this.yewMesh);
    removeMesh(this.mapleMesh);
    removeMesh(this.appleTreeMesh);
    removeMesh(this.boulderMesh);
    removeMesh(this.brambleMesh);
    removeMesh(this.fernMesh);
    removeMesh(this.witchstoneSurfMesh);
    removeMesh(this.driftwoodMesh);
    removeMesh(this.wildflowerMesh);
    removeMesh(this.grassMesh);
    removeMesh(this.stalagmiteMesh);
    removeMesh(this.glowcapCavernMesh);
    removeMesh(this.witchstoneCavernMesh);
    removeMesh(this.boulderCavernMesh);

    this.pineTallMesh = null;
    this.pineCrookedMesh = null;
    this.yewMesh = null;
    this.mapleMesh = null;
    this.appleTreeMesh = null;
    this.boulderMesh = null;
    this.brambleMesh = null;
    this.fernMesh = null;
    this.witchstoneSurfMesh = null;
    this.driftwoodMesh = null;
    this.wildflowerMesh = null;
    this.grassMesh = null;
    this.stalagmiteMesh = null;
    this.glowcapCavernMesh = null;
    this.witchstoneCavernMesh = null;
    this.boulderCavernMesh = null;
    this.obstacleRefs.clear();
    this.tileAmbientRefs.clear();
    this.animatedObstacles.clear();
  }

  syncWorldStatic(snapshot: WorldSnapshot): void {
    if (!this.ctx || !this.surfaceFoliageMat || !this.surfaceRigidMat || !this.cavernRigidMat) {
      return;
    }
    this.lastSnapshot = snapshot;
    this.clearMeshes();

    const { grid, cavern, obstacles } = snapshot;
    const { width, height } = grid;
    this.gridWidth = width;
    const sampler = this.ctx.heightSampler;

    interface PlacedInst {
      x: number;
      y: number;
      z: number;
      yOffset?: number;
      rotY: number;
      sx: number;
      sy: number;
      sz: number;
      tint: number;
      obsId?: number;
      layer?: WorldLayer;
      ambientTileIdx?: number;
    }

    const pineTall: PlacedInst[] = [];
    const pineCrooked: PlacedInst[] = [];
    const yews: PlacedInst[] = [];
    const maples: PlacedInst[] = [];
    const appleTrees: PlacedInst[] = [];
    const boulders: PlacedInst[] = [];
    const brambles: PlacedInst[] = [];
    const ferns: PlacedInst[] = [];
    const witchSurf: PlacedInst[] = [];
    const driftwoods: PlacedInst[] = [];
    const wildflowers: PlacedInst[] = [];
    const grassList: PlacedInst[] = [];

    const stalagmites: PlacedInst[] = [];
    const glowcapsCav: PlacedInst[] = [];
    const witchCav: PlacedInst[] = [];
    const bouldersCav: PlacedInst[] = [];

    // 1. Place all authoritative simulation obstacles (Surface + Cavern)
    for (const obs of obstacles.values()) {
      const wx = obs.tx + 0.5;
      const wz = obs.ty + 0.5;
      const h = sampler.sampleHeight(wx, wz, obs.layer);
      const r1 = tileHash(obs.tx, obs.ty, 11);
      const r2 = tileHash(obs.tx, obs.ty, 29);
      const rotY = r1 * Math.PI * 2;
      const scale = 0.88 + r2 * 0.34;
      const idx = obs.ty * width + obs.tx;
      const biome = BIOME_INDEX_TO_ID[grid.biomeIndex[idx]] ?? 'whispering_pine_woods';

      if (obs.layer === 1) {
        if (obs.kind === 'stalagmite') {
          stalagmites.push({ x: wx, y: h - 0.08, z: wz, yOffset: -0.08, rotY, sx: scale, sy: scale * (0.9 + r1 * 0.4), sz: scale, tint: 0xffffff, obsId: obs.id, layer: 1 });
        } else if (obs.kind === 'glowcap_cluster') {
          glowcapsCav.push({ x: wx, y: h - 0.04, z: wz, yOffset: -0.04, rotY, sx: scale, sy: scale, sz: scale, tint: 0xffffff, obsId: obs.id, layer: 1 });
        } else if (obs.kind === 'witchstone_vein') {
          witchCav.push({ x: wx, y: h - 0.05, z: wz, yOffset: -0.05, rotY, sx: scale, sy: scale, sz: scale, tint: 0xffffff, obsId: obs.id, layer: 1 });
        } else {
          bouldersCav.push({ x: wx, y: h - 0.06, z: wz, yOffset: -0.06, rotY, sx: scale, sy: scale * 0.85, sz: scale, tint: 0xb8b2d4, obsId: obs.id, layer: 1 });
        }
        continue;
      }

      switch (obs.kind) {
        case 'pine_tree': {
          if (biome === 'moonlit_graveyard') {
            yews.push({ x: wx, y: h - 0.08, z: wz, rotY, sx: scale, sy: scale * (0.95 + r1 * 0.3), sz: scale, tint: 0xb8b0d8, obsId: obs.id });
          } else if (r2 > 0.52) {
            const tint = biome === 'misty_saltmarsh' ? 0x8ec4b8 : 0xd8ebd8;
            pineCrooked.push({ x: wx, y: h - 0.08, z: wz, rotY, sx: scale, sy: scale * (0.96 + r1 * 0.35), sz: scale, tint, obsId: obs.id });
          } else {
            const tint = biome === 'misty_saltmarsh' ? 0x92c8ba : r1 > 0.5 ? 0xffffff : 0xd2e8d4;
            pineTall.push({ x: wx, y: h - 0.08, z: wz, rotY, sx: scale, sy: scale * (0.98 + r1 * 0.4), sz: scale, tint, obsId: obs.id });
          }
          break;
        }
        case 'autumn_maple': {
          if (biome === 'cinder_orchard' && r2 > 0.38) {
            appleTrees.push({ x: wx, y: h - 0.08, z: wz, rotY, sx: scale, sy: scale * (0.94 + r1 * 0.25), sz: scale, tint: 0xffffff, obsId: obs.id });
          } else {
            const tints = [0xffffff, 0xffd2a0, 0xffe68c, 0xf29c8a];
            const tint = tints[Math.floor(r1 * tints.length) % tints.length];
            maples.push({ x: wx, y: h - 0.08, z: wz, rotY, sx: scale, sy: scale * (0.92 + r2 * 0.3), sz: scale, tint, obsId: obs.id });
          }
          break;
        }
        case 'stone_boulder': {
          const tint = biome === 'obsidian_crags' ? 0x76708c : 0xffffff;
          boulders.push({ x: wx, y: h - 0.06, z: wz, rotY, sx: scale, sy: scale * (0.85 + r1 * 0.3), sz: scale, tint, obsId: obs.id });
          break;
        }
        case 'bramble_patch': {
          brambles.push({ x: wx, y: h - 0.04, z: wz, rotY, sx: scale, sy: scale, sz: scale, tint: 0xffffff, obsId: obs.id });
          break;
        }
        case 'witchstone_vein': {
          witchSurf.push({ x: wx, y: h - 0.06, z: wz, rotY, sx: scale * 1.05, sy: scale * 1.05, sz: scale * 1.05, tint: 0xffffff, obsId: obs.id });
          break;
        }
        case 'driftwood_pile': {
          driftwoods.push({ x: wx, y: h - 0.04, z: wz, rotY, sx: scale, sy: scale, sz: scale, tint: 0xffffff, obsId: obs.id });
          break;
        }
        case 'stalagmite': {
          boulders.push({ x: wx, y: h - 0.06, z: wz, rotY, sx: scale, sy: scale * 1.3, sz: scale, tint: 0x7d7894, obsId: obs.id });
          break;
        }
        case 'glowcap_cluster': {
          wildflowers.push({ x: wx, y: h - 0.02, z: wz, rotY, sx: scale * 1.3, sy: scale * 1.3, sz: scale * 1.3, tint: 0x80ffee, obsId: obs.id });
          break;
        }
      }
    }

    // 2. Populate dense organic multi-stratum forest groves, understory ferns, wildflowers & grass!
    const grassBudget = getGrassBudget(this.qualityTier, this.renderQuality);
    const grassCandidates: number[] = [];

    for (let ty = 2; ty < height - 2; ty++) {
      for (let tx = 2; tx < width - 2; tx++) {
        const idx = ty * width + tx;
        const elev = grid.elevation[idx];
        const terrain = grid.terrainId[idx];
        if (
          elev < 0.3 ||
          terrain === TerrainId.DEEP_OCEAN ||
          terrain === TerrainId.SHALLOW_WATER ||
          terrain === TerrainId.FRESHWATER_STREAM ||
          terrain === TerrainId.FRESHWATER_POND
        ) {
          continue;
        }

        const slope = grid.slope[idx];
        const flags = grid.tileFlags[idx];
        const occupied =
          grid.buildingAt[idx] !== 0 ||
          grid.obstacleAt[idx] !== 0 ||
          grid.cropAt[idx] !== 0 ||
          grid.shrineAt[idx] !== 0 ||
          grid.cavePortalAt[idx] !== 0;
        const isPathOrTilled = (flags & (TILE_FLAG_PATH | TILE_FLAG_TILLED)) !== 0;
        const biome = BIOME_INDEX_TO_ID[grid.biomeIndex[idx]] ?? 'whispering_pine_woods';

        const rA = tileHash(tx, ty, 101);
        const rB = tileHash(tx, ty, 211);
        const rC = tileHash(tx, ty, 307);

        // Dense layered forest groves driven by `grid.canopyDensity` (clear of cabin terrace & switchbacks!)
        const distCabin = Math.hypot(tx + 0.5 - snapshot.cabinCenterX, ty + 0.5 - snapshot.cabinCenterY);
        if (
          !occupied &&
          !isPathOrTilled &&
          terrain !== TerrainId.SWITCHBACK_RAMP &&
          distCabin > 6.2 &&
          slope < 0.54 &&
          grid.waterDepth[idx] < 0.05
        ) {
          const density = grid.canopyDensity[idx] / 255;
          const groveProb = density > 0.24 ? (density - 0.16) * 0.44 : 0;
          if (groveProb > 0 && rA < groveProb && biome !== 'haunted_shoals' && biome !== 'obsidian_crags') {
            const wx = tx + 0.2 + rB * 0.6;
            const wz = ty + 0.2 + rC * 0.6;
            const h = sampler.sampleSurfaceHeight(wx, wz);
            const s = 0.74 + rC * 0.48;
            const rot = rB * Math.PI * 2;
            if (biome === 'cinder_orchard') {
              if (rB > 0.42) {
                appleTrees.push({ x: wx, y: h - 0.08, z: wz, rotY: rot, sx: s, sy: s * 1.04, sz: s, tint: 0xffffff, ambientTileIdx: idx });
              } else {
                maples.push({ x: wx, y: h - 0.08, z: wz, rotY: rot, sx: s, sy: s * 1.06, sz: s, tint: 0xf4a088, ambientTileIdx: idx });
              }
            } else if (biome === 'pumpkin_patch_hollow') {
              const tints = [0xffffff, 0xffd09c, 0xffe485, 0xf29c8a];
              maples.push({ x: wx, y: h - 0.08, z: wz, rotY: rot, sx: s, sy: s * 1.08, sz: s, tint: tints[Math.floor(rA * 4) % 4], ambientTileIdx: idx });
            } else if (biome === 'moonlit_graveyard') {
              yews.push({ x: wx, y: h - 0.08, z: wz, rotY: rot, sx: s * 0.94, sy: s * 1.1, sz: s * 0.94, tint: 0xb2aad4, ambientTileIdx: idx });
            } else if (rB > 0.46) {
              const tint = biome === 'misty_saltmarsh' ? 0x8ec4b8 : rC > 0.5 ? 0xffffff : 0xd2e8d6;
              pineTall.push({ x: wx, y: h - 0.08, z: wz, rotY: rot, sx: s * 0.92, sy: s * (1.02 + rA * 0.42), sz: s * 0.92, tint, ambientTileIdx: idx });
            } else {
              pineCrooked.push({ x: wx, y: h - 0.08, z: wz, rotY: rot, sx: s * 0.9, sy: s * 1.06, sz: s * 0.9, tint: 0xd8ebd8, ambientTileIdx: idx });
            }
          }
        }

        // Lush understory ferns & marsh lantern-reeds (denser under groves and beside streams!)
        if (!occupied && !isPathOrTilled && slope < 0.48 && biome !== 'haunted_shoals' && biome !== 'obsidian_crags') {
          const fernChance = grid.wetness[idx] > 0.45 ? 0.22 : 0.14;
          if (rB < fernChance) {
            const wx = tx + 0.18 + rA * 0.64;
            const wz = ty + 0.18 + rC * 0.64;
            const h = sampler.sampleSurfaceHeight(wx, wz);
            const s = 0.65 + rA * 0.52;
            const fernTint = biome === 'misty_saltmarsh' ? 0x9de6d0 : biome === 'cinder_orchard' ? 0xd9a06a : 0xffffff;
            ferns.push({ x: wx, y: h - 0.02, z: wz, rotY: rC * Math.PI * 2, sx: s, sy: s, sz: s, tint: fernTint, ambientTileIdx: idx });
          }
        }

        // Ambient wildflower tufts in sunlit meadows & glades
        if (
          !occupied &&
          !isPathOrTilled &&
          slope < 0.36 &&
          rC < 0.05 &&
          (biome === 'whispering_pine_woods' || biome === 'pumpkin_patch_hollow' || biome === 'cinder_orchard' || biome === 'misty_saltmarsh')
        ) {
          const wx = tx + 0.25 + rA * 0.5;
          const wz = ty + 0.25 + rB * 0.5;
          const h = sampler.sampleSurfaceHeight(wx, wz);
          wildflowers.push({ x: wx, y: h, z: wz, rotY: rA * Math.PI * 2, sx: 0.9 + rB * 0.35, sy: 0.9 + rB * 0.35, sz: 0.9 + rB * 0.35, tint: 0xffffff, ambientTileIdx: idx });
        }

        // Scree talus rocks along Obsidian Mountain ridges & cliff bases
        if (!occupied && slope > 0.42 && slope < 0.9 && rA < 0.09 && (biome === 'obsidian_crags' || elev > 5.5)) {
          const wx = tx + 0.5;
          const wz = ty + 0.5;
          const h = sampler.sampleSurfaceHeight(wx, wz);
          const s = 0.52 + rB * 0.42;
          boulders.push({ x: wx, y: h - 0.14, z: wz, rotY: rC * Math.PI * 2, sx: s, sy: s * 0.78, sz: s, tint: 0x76708a, ambientTileIdx: idx });
        }

        // Grass-eligible tiles
        if (
          !occupied &&
          !isPathOrTilled &&
          slope < 0.48 &&
          grid.waterDepth[idx] < 0.04 &&
          biome !== 'obsidian_crags' &&
          biome !== 'haunted_shoals'
        ) {
          grassCandidates.push(idx);
        }
      }
    }

    // 3. Distribute 9,000 / 4,000 / 1,800 ground-cover grass & autumn leaf tufts!
    if (grassCandidates.length > 0 && grassBudget > 0) {
      const tuftsPerTile = Math.max(1, Math.ceil(grassBudget / grassCandidates.length));
      let placed = 0;
      for (let ci = 0; ci < grassCandidates.length && placed < grassBudget; ci++) {
        const pickIdx = grassCandidates[(ci * 7919) % grassCandidates.length];
        const tx = pickIdx % width;
        const ty = (pickIdx - tx) / width;
        const biome = BIOME_INDEX_TO_ID[grid.biomeIndex[pickIdx]] ?? 'whispering_pine_woods';

        for (let k = 0; k < tuftsPerTile && placed < grassBudget; k++) {
          const r1 = tileHash(tx, ty, 500 + k * 17);
          const r2 = tileHash(tx, ty, 700 + k * 31);
          const r3 = tileHash(tx, ty, 900 + k * 43);
          const wx = tx + 0.08 + r1 * 0.84;
          const wz = ty + 0.08 + r2 * 0.84;
          const h = sampler.sampleSurfaceHeight(wx, wz);
          const s = 0.72 + r3 * 0.65;

          let tint = 0xffffff;
          if (biome === 'pumpkin_patch_hollow') {
            tint = r3 > 0.72 ? 0xf29f46 : 0xc7b85e;
          } else if (biome === 'cinder_orchard') {
            tint = r3 > 0.65 ? 0xe86b3a : 0xb37452;
          } else if (biome === 'misty_saltmarsh') {
            tint = 0x7cb8a6;
          } else if (biome === 'moonlit_graveyard') {
            tint = 0x8f88b5;
          } else if (r3 > 0.86) {
            tint = 0xe88d3a;
          }

          grassList.push({
            x: wx,
            y: h - 0.02,
            z: wz,
            rotY: r3 * Math.PI * 2,
            sx: s,
            sy: s * (0.78 + r1 * 0.5),
            sz: s,
            tint,
            ambientTileIdx: pickIdx,
          });
          placed++;
        }
      }
    }

    // 4. Subterranean Cavern wall-border stalagmites & mycelium glowcaps
    for (let ty = 2; ty < cavern.height - 2; ty++) {
      for (let tx = 2; tx < cavern.width - 2; tx++) {
        const idx = ty * cavern.width + tx;
        if (cavern.solid[idx] !== 0) continue;
        if (
          cavern.buildingAt[idx] !== 0 ||
          cavern.obstacleAt[idx] !== 0 ||
          cavern.cropAt[idx] !== 0 ||
          cavern.shrineAt[idx] !== 0 ||
          cavern.portalAt[idx] !== 0
        ) {
          continue;
        }
        const nearWall =
          cavern.solid[idx - 1] === 1 ||
          cavern.solid[idx + 1] === 1 ||
          cavern.solid[idx - cavern.width] === 1 ||
          cavern.solid[idx + cavern.width] === 1;
        if (!nearWall) continue;
        const r = tileHash(tx, ty, 1301);
        const wx = tx + 0.5;
        const wz = ty + 0.5;
        const h = sampler.sampleCavernFloor(wx, wz);
        const cBiome = cavern.biomeIndex[idx];
        if (cBiome === 2 && r < 0.24) {
          glowcapsCav.push({ x: wx, y: h - 0.03, z: wz, rotY: r * 6.28, sx: 0.62, sy: 0.62, sz: 0.62, tint: 0xffffff });
        } else if (r < 0.16) {
          stalagmites.push({ x: wx, y: h - 0.08, z: wz, rotY: r * 6.28, sx: 0.65, sy: 0.72 + r * 0.4, sz: 0.65, tint: 0xffffff });
        }
      }
    }

    // Deterministically permute ferns so O(1) governor `fernMesh.count` thins evenly across the island!
    for (let i = ferns.length - 1; i > 0; i--) {
      const j = Math.floor(tileHash(i, ferns.length, 613) * (i + 1));
      const tmp = ferns[i];
      ferns[i] = ferns[j];
      ferns[j] = tmp;
    }

    this.baseWildflowerCount = wildflowers.length;
    this.baseCavernGlowcapCount = glowcapsCav.length;
    this.maxGrassCount = grassList.length;
    this.maxFernCount = ferns.length;

    const buildInstMesh = (
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      list: PlacedInst[],
      parent: THREE.Group,
      castShadow: boolean,
      extraHeadroom = 0,
      name = 'FloraInstanced',
    ): THREE.InstancedMesh | null => {
      const capacity = list.length + extraHeadroom;
      if (capacity <= 0) return null;
      const mesh = new THREE.InstancedMesh(geo, mat, capacity);
      mesh.name = name;
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      mesh.count = list.length;

      for (let i = 0; i < list.length; i++) {
        const it = list[i];
        DUMMY_OBJ.position.set(it.x, it.y, it.z);
        DUMMY_OBJ.rotation.set(0, it.rotY, 0);
        DUMMY_OBJ.scale.set(it.sx, it.sy, it.sz);
        DUMMY_OBJ.updateMatrix();
        mesh.setMatrixAt(i, DUMMY_OBJ.matrix);
        SCRATCH_TINT.setHex(it.tint);
        mesh.setColorAt(i, SCRATCH_TINT);

        if (it.obsId !== undefined) {
          const layer: WorldLayer = it.layer ?? 0;
          const groundY = sampler.sampleHeight(it.x, it.z, layer);
          this.obstacleRefs.set(it.obsId, {
            mesh,
            index: i,
            layer,
            basePos: [it.x, it.y, it.z],
            yOffset: it.yOffset ?? it.y - groundY,
            baseScaleX: it.sx,
            baseScaleY: it.sy,
            baseScaleZ: it.sz,
            rotY: it.rotY,
            hitPulse: 0,
            sproutProgress: 1.0,
          });
        } else if (it.ambientTileIdx !== undefined) {
          let arr = this.tileAmbientRefs.get(it.ambientTileIdx);
          if (!arr) {
            arr = [];
            this.tileAmbientRefs.set(it.ambientTileIdx, arr);
          }
          const groundY = sampler.sampleSurfaceHeight(it.x, it.z);
          arr.push({
            mesh,
            index: i,
            wx: it.x,
            wz: it.z,
            yOffset: it.y - groundY,
            rotY: it.rotY,
            sx: it.sx,
            sy: it.sy,
            sz: it.sz,
            hidden: false,
          });
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      parent.add(mesh);
      return mesh;
    };

    const { surfaceGroup, cavernGroup } = this.ctx;
    const allowTreeShadows =
      this.renderQuality !== 'battery' && this.qualityTier !== 'mobile-crisp';
    const allowMinorShadows =
      allowTreeShadows && (this.renderQuality === 'ultra' || this.renderQuality === 'high');

    // Allocate generous +64 headroom on tree InstancedMeshes so `plant_grove` sprouts in O(1) without GPU buffer rebuilds!
    this.pineTallMesh = buildInstMesh(
      this.assetKit.getObstacleGeometry('pine_tree', 0),
      this.surfaceFoliageMat,
      pineTall,
      surfaceGroup,
      allowTreeShadows,
      64,
      'Flora_PineTall',
    );
    this.pineCrookedMesh = buildInstMesh(
      this.assetKit.getObstacleGeometry('pine_tree', 1),
      this.surfaceFoliageMat,
      pineCrooked,
      surfaceGroup,
      allowMinorShadows,
      32,
      'Flora_PineCrooked',
    );
    this.yewMesh = buildInstMesh(
      this.assetKit.getObstacleGeometry('pine_tree', 2),
      this.surfaceFoliageMat,
      yews,
      surfaceGroup,
      allowMinorShadows,
      16,
      'Flora_GraveyardYew',
    );
    this.mapleMesh = buildInstMesh(
      this.assetKit.getObstacleGeometry('autumn_maple', 0),
      this.surfaceFoliageMat,
      maples,
      surfaceGroup,
      allowTreeShadows,
      64,
      'Flora_AutumnMaples',
    );
    this.appleTreeMesh = buildInstMesh(
      this.assetKit.getObstacleGeometry('autumn_maple', 1),
      this.surfaceFoliageMat,
      appleTrees,
      surfaceGroup,
      allowMinorShadows,
      32,
      'Flora_CinderApples',
    );
    this.boulderMesh = buildInstMesh(
      this.assetKit.getObstacleGeometry('stone_boulder', 0),
      this.surfaceRigidMat,
      boulders,
      surfaceGroup,
      false,
      0,
      'Flora_Boulders',
    );
    this.brambleMesh = buildInstMesh(
      this.assetKit.getObstacleGeometry('bramble_patch', 0),
      this.surfaceFoliageMat,
      brambles,
      surfaceGroup,
      false,
      0,
      'Flora_Brambles',
    );
    this.fernMesh = buildInstMesh(
      this.fernGeo!,
      this.surfaceFoliageMat,
      ferns,
      surfaceGroup,
      false,
      0,
      'Flora_UnderstoryFerns',
    );
    this.witchstoneSurfMesh = buildInstMesh(
      this.assetKit.getObstacleGeometry('witchstone_vein', 0),
      this.surfaceRigidMat,
      witchSurf,
      surfaceGroup,
      false,
      0,
      'Flora_WitchstoneSurface',
    );
    this.driftwoodMesh = buildInstMesh(
      this.assetKit.getObstacleGeometry('driftwood_pile', 0),
      this.surfaceRigidMat,
      driftwoods,
      surfaceGroup,
      false,
      0,
      'Flora_Driftwood',
    );
    this.wildflowerMesh = buildInstMesh(
      this.wildflowerGeo!,
      this.surfaceFoliageMat,
      wildflowers,
      surfaceGroup,
      false,
      128,
      'Flora_WildflowersAndBlooms',
    );
    this.grassMesh = buildInstMesh(
      this.grassGeo!,
      this.surfaceFoliageMat,
      grassList,
      surfaceGroup,
      false,
      0,
      'Flora_GroundCoverGrass',
    );

    // Cavern Geology & Giant Bioluminescent Mushrooms
    this.stalagmiteMesh = buildInstMesh(
      this.assetKit.getObstacleGeometry('stalagmite', 0),
      this.cavernRigidMat,
      stalagmites,
      cavernGroup,
      false,
      0,
      'Cavern_Stalagmites',
    );
    this.glowcapCavernMesh = buildInstMesh(
      this.assetKit.getObstacleGeometry('glowcap_cluster', 0),
      this.cavernRigidMat,
      glowcapsCav,
      cavernGroup,
      false,
      64,
      'Cavern_GlowcapClusters',
    );
    this.witchstoneCavernMesh = buildInstMesh(
      this.assetKit.getObstacleGeometry('witchstone_vein', 0),
      this.cavernRigidMat,
      witchCav,
      cavernGroup,
      false,
      0,
      'Cavern_WitchstoneVeins',
    );
    this.boulderCavernMesh = buildInstMesh(
      this.assetKit.getObstacleGeometry('stone_boulder', 0),
      this.cavernRigidMat,
      bouldersCav,
      cavernGroup,
      false,
      0,
      'Cavern_Boulders',
    );

    this.lastObstacleCount = obstacles.size;
    this.lastBloomCount = -1;
    this.lastTerrainVersion = grid.terrainVersion;
    this.lastWaterVersion = grid.waterVersion;
    this.applyFoliageDensityO1();
    this.syncDynamicBlooms(snapshot);
  }

  /**
   * Re-grounds all surface trees, rocks, ferns, grass tufts, and dynamic blooms whenever
   * live terraforming (`raise_hill`, `lower_basin`, `soften_terrace`, `sculpt_water`) bumps
   * `grid.terrainVersion` or `grid.waterVersion` — zero GPU buffer reallocation!
   */
  private regroundSurfaceFloraForTerraform(snapshot: WorldSnapshot): void {
    if (!this.ctx) return;
    const sampler = this.ctx.heightSampler;
    const { grid } = snapshot;
    const dirtyMeshes = new Set<THREE.InstancedMesh>();

    // 1. Re-ground all surface simulation obstacles
    for (const ref of this.obstacleRefs.values()) {
      if (ref.layer !== 0) continue;
      const newY = sampler.sampleSurfaceHeight(ref.basePos[0], ref.basePos[2]) + ref.yOffset;
      if (Math.abs(newY - ref.basePos[1]) > 0.002) {
        ref.basePos[1] = newY;
        const sprout = ref.sproutProgress < 1 ? Math.max(0.05, ref.sproutProgress) : 1;
        DUMMY_OBJ.position.set(ref.basePos[0], ref.basePos[1], ref.basePos[2]);
        DUMMY_OBJ.rotation.set(0, ref.rotY, 0);
        DUMMY_OBJ.scale.set(ref.baseScaleX * sprout, ref.baseScaleY * sprout, ref.baseScaleZ * sprout);
        DUMMY_OBJ.updateMatrix();
        ref.mesh.setMatrixAt(ref.index, DUMMY_OBJ.matrix);
        dirtyMeshes.add(ref.mesh);
      }
    }

    // 2. Re-ground all surface ambient trees, ferns, wildflowers & grass tufts (and hide flooded tiles!)
    for (const [tileIdx, refs] of this.tileAmbientRefs.entries()) {
      const terrain = grid.terrainId[tileIdx];
      const floodedOrBlocked =
        terrain === TerrainId.DEEP_OCEAN ||
        terrain === TerrainId.SHALLOW_WATER ||
        terrain === TerrainId.FRESHWATER_STREAM ||
        terrain === TerrainId.FRESHWATER_POND ||
        grid.waterDepth[tileIdx] > 0.05 ||
        grid.buildingAt[tileIdx] !== 0 ||
        grid.obstacleAt[tileIdx] !== 0 ||
        grid.cropAt[tileIdx] !== 0;

      for (let i = 0; i < refs.length; i++) {
        const ref = refs[i];
        if (ref.hidden) continue;
        if (floodedOrBlocked) {
          ref.hidden = true;
          DUMMY_OBJ.position.set(0, -100, 0);
          DUMMY_OBJ.scale.set(0, 0, 0);
          DUMMY_OBJ.updateMatrix();
          ref.mesh.setMatrixAt(ref.index, DUMMY_OBJ.matrix);
          dirtyMeshes.add(ref.mesh);
          continue;
        }
        const newY = sampler.sampleSurfaceHeight(ref.wx, ref.wz) + ref.yOffset;
        DUMMY_OBJ.position.set(ref.wx, newY, ref.wz);
        DUMMY_OBJ.rotation.set(0, ref.rotY, 0);
        DUMMY_OBJ.scale.set(ref.sx, ref.sy, ref.sz);
        DUMMY_OBJ.updateMatrix();
        ref.mesh.setMatrixAt(ref.index, DUMMY_OBJ.matrix);
        dirtyMeshes.add(ref.mesh);
      }
    }

    for (const m of dirtyMeshes) {
      m.instanceMatrix.needsUpdate = true;
    }

    // Re-ground dynamic wildflowers cleanly on next syncDynamicBlooms pass
    this.lastBloomCount = -1;
    this.syncDynamicBlooms(snapshot);
  }

  /**
   * Attempts O(1) insertion of a newly planted grove tree (`plant_grove`) into pre-allocated
   * InstancedMesh headroom with a cozy 0.4s spring-sprout animation! Returns false if full.
   */
  private tryAppendPlantedObstacle(
    snapshot: WorldSnapshot,
    obsId: number,
  ): boolean {
    if (!this.ctx) return false;
    const obs = snapshot.obstacles.get(obsId);
    if (!obs || obs.layer !== 0) return false;

    const sampler = this.ctx.heightSampler;
    const wx = obs.tx + 0.5;
    const wz = obs.ty + 0.5;
    const h = sampler.sampleSurfaceHeight(wx, wz);
    const r1 = tileHash(obs.tx, obs.ty, 11);
    const r2 = tileHash(obs.tx, obs.ty, 29);
    const rotY = r1 * Math.PI * 2;
    const scale = 0.9 + r2 * 0.3;

    let targetMesh: THREE.InstancedMesh | null = null;
    let tint = 0xffffff;
    if (obs.kind === 'pine_tree') {
      targetMesh = this.pineTallMesh;
      tint = r1 > 0.5 ? 0xffffff : 0xd2e8d4;
    } else if (obs.kind === 'autumn_maple') {
      targetMesh = this.mapleMesh;
      const tints = [0xffffff, 0xffd2a0, 0xffe68c, 0xf29c8a];
      tint = tints[Math.floor(r1 * tints.length) % tints.length];
    } else {
      return false;
    }

    if (!targetMesh || targetMesh.count >= targetMesh.instanceMatrix.count) {
      return false;
    }

    const slot = targetMesh.count;
    targetMesh.count = slot + 1;
    const yOffset = -0.08;
    const sy = scale * (0.94 + r2 * 0.28);

    DUMMY_OBJ.position.set(wx, h + yOffset, wz);
    DUMMY_OBJ.rotation.set(0, rotY, 0);
    DUMMY_OBJ.scale.set(0.05, 0.05, 0.05);
    DUMMY_OBJ.updateMatrix();
    targetMesh.setMatrixAt(slot, DUMMY_OBJ.matrix);
    SCRATCH_TINT.setHex(tint);
    targetMesh.setColorAt(slot, SCRATCH_TINT);
    targetMesh.instanceMatrix.needsUpdate = true;
    if (targetMesh.instanceColor) targetMesh.instanceColor.needsUpdate = true;

    this.obstacleRefs.set(obsId, {
      mesh: targetMesh,
      index: slot,
      layer: 0,
      basePos: [wx, h + yOffset, wz],
      yOffset,
      baseScaleX: scale,
      baseScaleY: sy,
      baseScaleZ: scale,
      rotY,
      hitPulse: 0,
      sproutProgress: 0.01,
    });
    this.animatedObstacles.add(obsId);
    this.clearAmbientFootprint(obs.tx, obs.ty, 1, 1);
    return true;
  }

  private syncDynamicBlooms(snapshot: WorldSnapshot): void {
    if (!this.ctx) return;
    if (snapshot.floraBlooms.length === this.lastBloomCount) return;
    this.lastBloomCount = snapshot.floraBlooms.length;

    const sampler = this.ctx.heightSampler;
    let wfIdx = this.baseWildflowerCount;
    let gcIdx = this.baseCavernGlowcapCount;

    for (let i = 0; i < snapshot.floraBlooms.length; i++) {
      const bloom = snapshot.floraBlooms[i];
      const wx = bloom.tx + 0.5;
      const wz = bloom.ty + 0.5;
      const r = tileHash(bloom.tx, bloom.ty, 777);
      if (bloom.layer === 0 && this.wildflowerMesh && wfIdx < this.wildflowerMesh.instanceMatrix.count) {
        const h = sampler.sampleSurfaceHeight(wx, wz);
        DUMMY_OBJ.position.set(wx, h, wz);
        DUMMY_OBJ.rotation.set(0, r * Math.PI * 2, 0);
        DUMMY_OBJ.scale.setScalar(1.05 + r * 0.35);
        DUMMY_OBJ.updateMatrix();
        this.wildflowerMesh.setMatrixAt(wfIdx, DUMMY_OBJ.matrix);
        SCRATCH_TINT.setHex(0xffffff);
        this.wildflowerMesh.setColorAt(wfIdx, SCRATCH_TINT);
        wfIdx++;
      } else if (bloom.layer === 1 && this.glowcapCavernMesh && gcIdx < this.glowcapCavernMesh.instanceMatrix.count) {
        const h = sampler.sampleCavernFloor(wx, wz);
        DUMMY_OBJ.position.set(wx, h - 0.03, wz);
        DUMMY_OBJ.rotation.set(0, r * Math.PI * 2, 0);
        DUMMY_OBJ.scale.setScalar(0.75 + r * 0.3);
        DUMMY_OBJ.updateMatrix();
        this.glowcapCavernMesh.setMatrixAt(gcIdx, DUMMY_OBJ.matrix);
        SCRATCH_TINT.setHex(0xffffff);
        this.glowcapCavernMesh.setColorAt(gcIdx, SCRATCH_TINT);
        gcIdx++;
      }
    }

    if (this.wildflowerMesh) {
      this.wildflowerMesh.count = wfIdx;
      this.wildflowerMesh.instanceMatrix.needsUpdate = true;
      if (this.wildflowerMesh.instanceColor) this.wildflowerMesh.instanceColor.needsUpdate = true;
    }
    if (this.glowcapCavernMesh) {
      this.glowcapCavernMesh.count = gcIdx;
      this.glowcapCavernMesh.instanceMatrix.needsUpdate = true;
      if (this.glowcapCavernMesh.instanceColor) this.glowcapCavernMesh.instanceColor.needsUpdate = true;
    }
  }

  update(snapshot: WorldSnapshot, dtSeconds: number): void {
    this.lastSnapshot = snapshot;

    // 1. Watch live terraforming (`grid.terrainVersion` & `grid.waterVersion`) to re-ground flora cleanly!
    const terrainChanged = snapshot.grid.terrainVersion !== this.lastTerrainVersion;
    const waterChanged = snapshot.grid.waterVersion !== this.lastWaterVersion;
    if (terrainChanged || waterChanged) {
      this.regroundSurfaceFloraForTerraform(snapshot);
      this.lastTerrainVersion = snapshot.grid.terrainVersion;
      this.lastWaterVersion = snapshot.grid.waterVersion;
    }

    // 2. Sync added (`plant_grove`) or removed (chopped/mined) simulation obstacles
    if (snapshot.obstacles.size !== this.lastObstacleCount) {
      let needsFullRebuild = false;
      for (const obsId of snapshot.obstacles.keys()) {
        if (!this.obstacleRefs.has(obsId)) {
          if (!this.tryAppendPlantedObstacle(snapshot, obsId)) {
            needsFullRebuild = true;
            break;
          }
        }
      }
      if (needsFullRebuild) {
        this.syncWorldStatic(snapshot);
      } else {
        for (const [obsId, ref] of this.obstacleRefs.entries()) {
          if (!snapshot.obstacles.has(obsId)) {
            DUMMY_OBJ.position.set(ref.basePos[0], -100, ref.basePos[2]);
            DUMMY_OBJ.scale.set(0, 0, 0);
            DUMMY_OBJ.updateMatrix();
            ref.mesh.setMatrixAt(ref.index, DUMMY_OBJ.matrix);
            ref.mesh.instanceMatrix.needsUpdate = true;
            this.obstacleRefs.delete(obsId);
            this.animatedObstacles.delete(obsId);
          }
        }
        this.lastObstacleCount = snapshot.obstacles.size;
      }
    }

    // 3. Step chop-wobble & 0.4s planted grove spring-scale sprout animations
    if (this.animatedObstacles.size > 0) {
      for (const obsId of this.animatedObstacles) {
        const ref = this.obstacleRefs.get(obsId);
        if (!ref) {
          this.animatedObstacles.delete(obsId);
          continue;
        }
        let stillActive = false;

        if (ref.sproutProgress < 1.0) {
          ref.sproutProgress = Math.min(1.0, ref.sproutProgress + dtSeconds / 0.4);
          if (ref.sproutProgress < 1.0) stillActive = true;
        }

        if (ref.hitPulse > 0.001) {
          ref.hitPulse = Math.max(0, ref.hitPulse - dtSeconds * 4.5);
          if (ref.hitPulse > 0.001) stillActive = true;
        }

        // Elastic cozy spring overshoot for freshly planted groves (`0.4s`)
        const sp = ref.sproutProgress;
        const sproutScale =
          sp >= 1.0
            ? 1.0
            : sp < 0.72
              ? (sp / 0.72) * 1.12
              : 1.12 - ((sp - 0.72) / 0.28) * 0.12;

        const wobble = Math.sin(ref.hitPulse * Math.PI * 5) * ref.hitPulse * 0.16;
        const pulseScale = 1 + ref.hitPulse * 0.08;
        const totalScale = sproutScale * pulseScale;

        DUMMY_OBJ.position.set(ref.basePos[0], ref.basePos[1], ref.basePos[2]);
        DUMMY_OBJ.rotation.set(wobble, ref.rotY, wobble * 0.8);
        DUMMY_OBJ.scale.set(
          ref.baseScaleX * totalScale,
          ref.baseScaleY * totalScale,
          ref.baseScaleZ * totalScale,
        );
        DUMMY_OBJ.updateMatrix();
        ref.mesh.setMatrixAt(ref.index, DUMMY_OBJ.matrix);
        ref.mesh.instanceMatrix.needsUpdate = true;

        if (!stillActive) {
          this.animatedObstacles.delete(obsId);
        }
      }
    }

    this.syncDynamicBlooms(snapshot);
  }

  dispose(): void {
    this.clearMeshes();
    this.surfaceFoliageMat?.dispose();
    this.surfaceRigidMat?.dispose();
    this.cavernRigidMat?.dispose();
    this.grassGeo?.dispose();
    this.fernGeo?.dispose();
    this.wildflowerGeo?.dispose();
    this.surfaceFoliageMat = null;
    this.surfaceRigidMat = null;
    this.cavernRigidMat = null;
    this.grassGeo = null;
    this.fernGeo = null;
    this.wildflowerGeo = null;
    this.ctx = null;
  }
}
