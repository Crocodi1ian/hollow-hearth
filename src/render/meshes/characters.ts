import * as THREE from 'three';
import type { ContentRegistries } from '../../content/registry.ts';
import type { EnemyId, JobId, PetId, WildlifeId } from '../../core/types.ts';
import type { QualityBudget, RenderOverlayState } from '../../platform/types.ts';
import type { WorldSnapshot } from '../../sim/types.ts';
import type { SceneContext3D } from '../types.ts';
import {
  DynamicGeometryBatch,
  GeometryBuilder,
  STORY_COLORS,
  createStorybookMaterial,
  cssHexToLinearRgb,
  hexToLinearRgb,
} from './geometryKit.ts';

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Builds canonical static low-poly BufferGeometry for each of the 7 autonomous Wildlife guilds
 * (also served directly by `AssetRegistry3D.getWildlifeGeometry()`!).
 */
export function buildWildlifeGeometry(kind: WildlifeId): THREE.BufferGeometry {
  const b = new GeometryBuilder();

  switch (kind) {
    case 'autumn_deer': {
      // Graceful Hearthwood Stag/Doe silhouette
      b.addBox(0, 0.56, 0, 0.28, 0.28, 0.62, STORY_COLORS.deerCoat, { topScaleX: 0.9 });
      b.addBox(0, 0.44, 0, 0.22, 0.08, 0.48, STORY_COLORS.deerBelly);
      b.addCylinder(0, 0.78, 0.26, 0.08, 0.11, 0.34, 6, STORY_COLORS.deerCoat, { rotX: 0.24 });
      b.addBox(0, 0.96, 0.36, 0.15, 0.15, 0.26, STORY_COLORS.deerCoat);
      // Branching antlers
      for (const sx of [-1, 1]) {
        b.addCylinder(sx * 0.09, 1.14, 0.3, 0.02, 0.025, 0.28, 4, STORY_COLORS.antlerBone, {
          rotZ: -sx * 0.42,
        });
        b.addCylinder(sx * 0.17, 1.24, 0.34, 0.015, 0.02, 0.16, 4, STORY_COLORS.antlerBone, {
          rotZ: sx * 0.2,
          rotX: 0.35,
        });
      }
      // 4 slender legs + cream tail
      for (const lx of [-0.09, 0.09]) {
        for (const lz of [-0.22, 0.2]) {
          b.addCylinder(lx, 0.22, lz, 0.032, 0.026, 0.44, 5, STORY_COLORS.deerCoat);
        }
      }
      b.addSphere(0, 0.62, -0.34, 0.06, 0.07, 0.08, 5, 4, STORY_COLORS.deerBelly);
      break;
    }

    case 'island_crow': {
      b.addSphere(0, 0.16, 0, 0.12, 0.1, 0.22, 6, 5, STORY_COLORS.crowBlack);
      b.addSphere(0, 0.22, 0.18, 0.08, 0.08, 0.09, 6, 4, STORY_COLORS.crowBlack);
      b.addCone(0, 0.21, 0.29, 0.03, 0.11, 4, STORY_COLORS.brassDark, { rotX: Math.PI * 0.5 });
      b.addBox(-0.24, 0.18, 0, 0.32, 0.025, 0.15, STORY_COLORS.crowBlack, { rotZ: 0.18 });
      b.addBox(0.24, 0.18, 0, 0.32, 0.025, 0.15, STORY_COLORS.crowBlack, { rotZ: -0.18 });
      b.addBox(0, 0.16, -0.24, 0.1, 0.02, 0.14, STORY_COLORS.crowBlack);
      break;
    }

    case 'twilight_owl': {
      b.addSphere(0, 0.2, 0, 0.15, 0.14, 0.2, 7, 5, STORY_COLORS.owlCream);
      b.addSphere(0, 0.32, 0.12, 0.12, 0.11, 0.11, 7, 5, STORY_COLORS.owlCream);
      b.addSphere(-0.05, 0.33, 0.21, 0.03, 0.03, 0.025, 5, 4, STORY_COLORS.hearthAmber, { emissive: 2.0 });
      b.addSphere(0.05, 0.33, 0.21, 0.03, 0.03, 0.025, 5, 4, STORY_COLORS.hearthAmber, { emissive: 2.0 });
      b.addBox(-0.28, 0.22, 0, 0.38, 0.03, 0.18, STORY_COLORS.owlBrown, { rotZ: 0.12 });
      b.addBox(0.28, 0.22, 0, 0.38, 0.03, 0.18, STORY_COLORS.owlBrown, { rotZ: -0.12 });
      break;
    }

    case 'shore_crab': {
      b.addSphere(0, 0.1, 0, 0.18, 0.09, 0.14, 7, 5, STORY_COLORS.crabCoral);
      b.addSphere(-0.18, 0.14, 0.14, 0.07, 0.05, 0.08, 5, 4, STORY_COLORS.pumpkinBright);
      b.addSphere(0.18, 0.14, 0.14, 0.07, 0.05, 0.08, 5, 4, STORY_COLORS.pumpkinBright);
      for (const sx of [-1, 1]) {
        for (const lz of [-0.07, 0, 0.07]) {
          b.addBox(sx * 0.2, 0.05, lz, 0.14, 0.025, 0.025, STORY_COLORS.crabCoral, { rotZ: -sx * 0.35 });
        }
      }
      break;
    }

    case 'stream_fish': {
      b.addSphere(0, 0.08, 0, 0.07, 0.09, 0.24, 6, 5, STORY_COLORS.fishCopper, {
        crestColor: STORY_COLORS.fishSilver,
      });
      b.addCone(0, 0.08, -0.26, 0.09, 0.14, 4, STORY_COLORS.fishSilver, { rotX: -Math.PI * 0.5 });
      break;
    }

    case 'cavern_bat': {
      b.addSphere(0, 0.12, 0, 0.09, 0.09, 0.14, 6, 5, STORY_COLORS.batVelvet);
      b.addBox(-0.24, 0.14, 0, 0.34, 0.02, 0.16, STORY_COLORS.batVelvet, { rotZ: 0.25 });
      b.addBox(0.24, 0.14, 0, 0.34, 0.02, 0.16, STORY_COLORS.batVelvet, { rotZ: -0.25 });
      b.addSphere(-0.04, 0.15, 0.12, 0.022, 0.022, 0.022, 4, 3, STORY_COLORS.witchstoneGlow, {
        emissive: 2.3,
      });
      b.addSphere(0.04, 0.15, 0.12, 0.022, 0.022, 0.022, 4, 3, STORY_COLORS.witchstoneGlow, {
        emissive: 2.3,
      });
      break;
    }

    case 'wild_fox': {
      // Charming Rev 5.0 low-poly Autumn Red Fox: fluffy auburn body, cream chest, pointed ears & white-tipped brush tail!
      b.addSphere(0, 0.24, 0, 0.15, 0.13, 0.28, 7, 5, STORY_COLORS.foxAuburn);
      b.addSphere(0, 0.21, 0.14, 0.11, 0.095, 0.14, 6, 4, STORY_COLORS.foxCream);
      // Pointed head, cream cheeks & dark nose tip
      b.addSphere(0, 0.37, 0.23, 0.11, 0.1, 0.13, 7, 5, STORY_COLORS.foxAuburn);
      b.addCone(0, 0.35, 0.36, 0.048, 0.13, 5, STORY_COLORS.foxCream, { rotX: Math.PI * 0.5 });
      b.addSphere(0, 0.35, 0.43, 0.022, 0.02, 0.02, 4, 3, STORY_COLORS.foxDarkEar);
      // Pointed ears with dark tips + bright amber eyes
      b.addCone(-0.075, 0.5, 0.2, 0.046, 0.13, 4, STORY_COLORS.foxAuburn, { rotZ: 0.15 });
      b.addCone(0.075, 0.5, 0.2, 0.046, 0.13, 4, STORY_COLORS.foxAuburn, { rotZ: -0.15 });
      b.addCone(-0.082, 0.55, 0.2, 0.024, 0.055, 4, STORY_COLORS.foxDarkEar, { rotZ: 0.15 });
      b.addCone(0.082, 0.55, 0.2, 0.024, 0.055, 4, STORY_COLORS.foxDarkEar, { rotZ: -0.15 });
      b.addSphere(-0.045, 0.39, 0.32, 0.02, 0.02, 0.018, 4, 3, 0x1a1420);
      b.addSphere(0.045, 0.39, 0.32, 0.02, 0.02, 0.018, 4, 3, 0x1a1420);
      // 4 slender auburn legs with dark paws
      for (const lx of [-0.08, 0.08]) {
        for (const lz of [-0.15, 0.14]) {
          b.addCylinder(lx, 0.12, lz, 0.032, 0.026, 0.16, 5, STORY_COLORS.foxAuburn);
          b.addCylinder(lx, 0.03, lz, 0.026, 0.024, 0.06, 5, STORY_COLORS.foxDarkEar);
        }
      }
      // Fluffy auburn tail with unmistakable white-cream tip!
      b.addSphere(0, 0.26, -0.34, 0.095, 0.09, 0.22, 7, 5, STORY_COLORS.foxAuburn, { rotX: 0.15 });
      b.addSphere(0, 0.3, -0.52, 0.072, 0.07, 0.11, 6, 4, STORY_COLORS.foxCream);
      break;
    }
  }

  return b.build();
}

interface CharacterPartKit {
  // Villager articulated parts
  readonly villagerTorso: THREE.BufferGeometry;
  readonly villagerStormCloak: THREE.BufferGeometry;
  readonly villagerHead: THREE.BufferGeometry;
  readonly villagerHair: THREE.BufferGeometry;
  readonly villagerLimb: THREE.BufferGeometry;
  readonly jobHats: Record<JobId, THREE.BufferGeometry>;
  readonly jobTools: Record<JobId, THREE.BufferGeometry>;
  readonly waterBucketGeo: THREE.BufferGeometry;
  readonly bucketDropMarkerGeo: THREE.BufferGeometry;
  readonly friendlyHaloDotGeo: THREE.BufferGeometry;

  // Pet articulated parts
  readonly petCatBody: THREE.BufferGeometry;
  readonly petCatTail: THREE.BufferGeometry;
  readonly petRavenBody: THREE.BufferGeometry;
  readonly petWingRight: THREE.BufferGeometry;
  readonly petWingLeft: THREE.BufferGeometry;
  readonly petToadBody: THREE.BufferGeometry;
  readonly petPupBody: THREE.BufferGeometry;
  readonly petFoxBody: THREE.BufferGeometry;
  readonly petFoxTail: THREE.BufferGeometry;
  readonly petBatBody: THREE.BufferGeometry;
  readonly petBatWingRight: THREE.BufferGeometry;
  readonly petBatWingLeft: THREE.BufferGeometry;

  // Wildlife articulated parts
  readonly deerBody: THREE.BufferGeometry;
  readonly deerHeadStag: THREE.BufferGeometry;
  readonly deerHeadDoe: THREE.BufferGeometry;
  readonly deerLeg: THREE.BufferGeometry;
  readonly birdCrowBody: THREE.BufferGeometry;
  readonly birdCrowWingRight: THREE.BufferGeometry;
  readonly birdCrowWingLeft: THREE.BufferGeometry;
  readonly birdOwlBody: THREE.BufferGeometry;
  readonly birdOwlWingRight: THREE.BufferGeometry;
  readonly birdOwlWingLeft: THREE.BufferGeometry;
  readonly crabGeo: THREE.BufferGeometry;
  readonly fishGeo: THREE.BufferGeometry;
  readonly caveBatBody: THREE.BufferGeometry;
  readonly caveBatWingRight: THREE.BufferGeometry;
  readonly caveBatWingLeft: THREE.BufferGeometry;
  readonly wildFoxBody: THREE.BufferGeometry;
  readonly wildFoxLeg: THREE.BufferGeometry;
  readonly wildFoxTail: THREE.BufferGeometry;
  readonly wildFoxCurled: THREE.BufferGeometry;

  // 8 Distinct Enemies + Boss Crown + High-Contrast Shape Marker
  readonly enemyGeos: Record<EnemyId, THREE.BufferGeometry>;
  readonly bossCrownGeo: THREE.BufferGeometry;
  readonly threatDiamondGeo: THREE.BufferGeometry;
  readonly hpBarBgGeo: THREE.BufferGeometry;
  readonly hpBarFillGeo: THREE.BufferGeometry;

  // Projectiles & Collectible Drops
  readonly projOrbGeo: THREE.BufferGeometry;
  readonly projPumpkinGeo: THREE.BufferGeometry;
  readonly projBoltGeo: THREE.BufferGeometry;
  readonly dropEmberGeo: THREE.BufferGeometry;
  readonly dropTimberGeo: THREE.BufferGeometry;
  readonly dropStoneGeo: THREE.BufferGeometry;
  readonly dropWitchGeo: THREE.BufferGeometry;
}

function createPartKit(): CharacterPartKit {
  // --- Villager parts (neutral white-base where tinted dynamically!) ---
  const villagerTorso = new GeometryBuilder()
    .addCylinder(0, 0.44, 0, 0.14, 0.21, 0.46, 7, 0xffffff)
    .addBox(0, 0.24, 0, 0.36, 0.06, 0.32, STORY_COLORS.timberDark)
    .build();

  const villagerStormCloak = new GeometryBuilder()
    .addCylinder(0, 0.46, 0, 0.16, 0.27, 0.54, 8, STORY_COLORS.cloakStorm)
    .addCylinder(0, 0.22, 0, 0.27, 0.28, 0.06, 8, STORY_COLORS.cloakStormTrim)
    // Snug rain hood arching over head!
    .addSphere(0, 0.84, -0.02, 0.2, 0.21, 0.21, 7, 5, STORY_COLORS.cloakStorm)
    .addCone(0, 0.96, -0.14, 0.13, 0.22, 6, STORY_COLORS.cloakStorm, { rotX: -0.7 })
    .build();

  const villagerHead = new GeometryBuilder()
    .addSphere(0, 0, 0, 0.15, 0.16, 0.15, 7, 5, 0xffffff)
    .addSphere(-0.055, 0.02, 0.135, 0.022, 0.024, 0.02, 4, 3, 0x1a1524)
    .addSphere(0.055, 0.02, 0.135, 0.022, 0.024, 0.02, 4, 3, 0x1a1524)
    .build();

  const villagerHair = new GeometryBuilder()
    .addSphere(0, 0.04, -0.03, 0.16, 0.14, 0.16, 7, 5, 0xffffff)
    .build();

  const villagerLimb = new GeometryBuilder()
    .addCylinder(0, -0.13, 0, 0.052, 0.046, 0.26, 5, 0xffffff)
    .build();

  // 8 Distinct Job Hats
  const jobHats: Record<JobId, THREE.BufferGeometry> = {
    woodcutter: new GeometryBuilder()
      // Crimson plaid woodsman cap with ear flaps
      .addSphere(0, 0.09, 0, 0.17, 0.11, 0.17, 7, 5, STORY_COLORS.roofCrimson)
      .addBox(0, 0.06, 0.14, 0.18, 0.04, 0.1, STORY_COLORS.timberDark)
      .addBox(-0.15, 0.01, 0, 0.05, 0.11, 0.09, STORY_COLORS.roofCrimson)
      .addBox(0.15, 0.01, 0, 0.05, 0.11, 0.09, STORY_COLORS.roofCrimson)
      .build(),
    pumpkin_farmer: new GeometryBuilder()
      // Classic pointed autumn harvest witch / wide straw hat!
      .addCylinder(0, 0.09, 0, 0.29, 0.3, 0.035, 8, STORY_COLORS.burlapStraw)
      .addCone(0, 0.27, -0.02, 0.16, 0.34, 7, STORY_COLORS.roofPlumDark, { rotZ: 0.14 })
      .addCylinder(0, 0.12, 0, 0.165, 0.165, 0.045, 7, STORY_COLORS.pumpkinBright)
      .build(),
    stone_mason: new GeometryBuilder()
      // Rugged leather & iron quarry cap with brass headlamp!
      .addSphere(0, 0.09, 0, 0.18, 0.12, 0.18, 7, 5, STORY_COLORS.stoneMid)
      .addCylinder(0, 0.11, 0.16, 0.055, 0.055, 0.05, 6, STORY_COLORS.hearthCore, {
        rotX: Math.PI * 0.5,
        emissive: 2.2,
      })
      .build(),
    tinker_carpenter: new GeometryBuilder()
      // Leather tinker headband + dual brass clockwork goggles!
      .addCylinder(0, 0.08, 0, 0.165, 0.165, 0.06, 8, STORY_COLORS.timberMid)
      .addCylinder(-0.07, 0.1, 0.15, 0.055, 0.055, 0.05, 6, STORY_COLORS.brassGold, { rotX: Math.PI * 0.5 })
      .addCylinder(0.07, 0.1, 0.15, 0.055, 0.055, 0.05, 6, STORY_COLORS.brassGold, { rotX: Math.PI * 0.5 })
      .addSphere(-0.07, 0.1, 0.175, 0.036, 0.036, 0.02, 5, 4, STORY_COLORS.crystalTeal, { emissive: 1.5 })
      .addSphere(0.07, 0.1, 0.175, 0.036, 0.036, 0.02, 5, 4, STORY_COLORS.crystalTeal, { emissive: 1.5 })
      .build(),
    apothecary: new GeometryBuilder()
      // Pointed teal witchy apothecary hood + moon pin
      .addCone(0, 0.24, -0.02, 0.21, 0.36, 7, STORY_COLORS.roofTeal, { rotX: -0.18 })
      .addSphere(0, 0.14, 0.15, 0.04, 0.04, 0.04, 5, 4, STORY_COLORS.spectralMint, { emissive: 1.9 })
      .build(),
    lanternsmith: new GeometryBuilder()
      // Brass-banded artisan beret + glowing ember pin
      .addCylinder(0, 0.12, 0, 0.21, 0.15, 0.09, 8, STORY_COLORS.roofPlumMid)
      .addCylinder(0, 0.08, 0, 0.16, 0.16, 0.04, 8, STORY_COLORS.brassGold)
      .build(),
    night_watch: new GeometryBuilder()
      // Constable wide-brim tricorn / kettle helm with gold badge
      .addCylinder(0, 0.1, 0, 0.23, 0.24, 0.04, 8, STORY_COLORS.ironDark)
      .addSphere(0, 0.14, 0, 0.16, 0.12, 0.16, 7, 5, STORY_COLORS.ironMid)
      .addBox(0, 0.15, 0.15, 0.07, 0.08, 0.03, STORY_COLORS.brassGold)
      .build(),
    baker_innkeeper: new GeometryBuilder()
      // Crisp tall cream baker's toque hat!
      .addCylinder(0, 0.12, 0, 0.15, 0.15, 0.1, 8, STORY_COLORS.fabricCream)
      .addSphere(0, 0.22, 0, 0.18, 0.13, 0.18, 7, 5, STORY_COLORS.fabricCream)
      .build(),
  };

  // 8 Distinct Job Handheld Tools (attached cleanly to right hand)
  const jobTools: Record<JobId, THREE.BufferGeometry> = {
    woodcutter: new GeometryBuilder()
      .addCylinder(0, 0.14, 0.14, 0.025, 0.025, 0.48, 5, STORY_COLORS.timberMid, { rotX: 0.4 })
      .addBox(0, 0.32, 0.24, 0.04, 0.14, 0.16, STORY_COLORS.stoneLight, { rotX: 0.4 })
      .build(),
    pumpkin_farmer: new GeometryBuilder()
      .addCylinder(0, 0.16, 0.14, 0.022, 0.022, 0.56, 5, STORY_COLORS.timberLight, { rotX: 0.35 })
      .addBox(0, 0.38, 0.24, 0.18, 0.04, 0.08, STORY_COLORS.ironMid, { rotX: 0.35 })
      .build(),
    stone_mason: new GeometryBuilder()
      .addCylinder(0, 0.1, 0.14, 0.025, 0.025, 0.42, 5, STORY_COLORS.timberDark, { rotX: 0.5 })
      .addBox(0, 0.25, 0.26, 0.18, 0.1, 0.1, STORY_COLORS.stoneDark, { rotX: 0.5 })
      .build(),
    tinker_carpenter: new GeometryBuilder()
      .addBox(0, 0.12, 0.14, 0.04, 0.34, 0.05, STORY_COLORS.brassGold, { rotX: 0.5 })
      .addCylinder(0, 0.26, 0.22, 0.08, 0.08, 0.04, 6, STORY_COLORS.brassGold, { rotZ: Math.PI * 0.5 })
      .build(),
    apothecary: new GeometryBuilder()
      .addSphere(0, 0.04, 0.16, 0.08, 0.09, 0.08, 6, 5, STORY_COLORS.spectralMint, { emissive: 2.3 })
      .addCylinder(0, 0.13, 0.16, 0.03, 0.035, 0.07, 5, STORY_COLORS.timberLight)
      .build(),
    lanternsmith: new GeometryBuilder()
      .addCylinder(0, 0.02, 0.18, 0.07, 0.06, 0.14, 6, STORY_COLORS.hearthCore, { emissive: 2.7 })
      .addCone(0, 0.12, 0.18, 0.09, 0.07, 6, STORY_COLORS.brassGold)
      .build(),
    night_watch: new GeometryBuilder()
      // Tall Constable Halberd + patrol lantern!
      .addCylinder(0, 0.28, 0.12, 0.025, 0.028, 0.88, 5, STORY_COLORS.timberDark, { rotX: 0.15 })
      .addBox(0, 0.68, 0.18, 0.03, 0.22, 0.14, STORY_COLORS.stoneLight, { rotX: 0.15 })
      .addSphere(0, 0.52, 0.24, 0.065, 0.065, 0.065, 5, 4, STORY_COLORS.hearthCore, { emissive: 2.4 })
      .build(),
    baker_innkeeper: new GeometryBuilder()
      // Wooden bread peel carrying a golden pumpkin pie!
      .addBox(0, 0.04, 0.16, 0.2, 0.03, 0.26, STORY_COLORS.timberLight)
      .addCylinder(0, 0.08, 0.2, 0.09, 0.1, 0.05, 7, STORY_COLORS.pumpkinBright, { emissive: 0.45 })
      .build(),
  };

  // Distinct wooden water bucket held in hand during autonomous Villager Bucket Brigades!
  const waterBucketGeo = new GeometryBuilder()
    // Tapered oak stave bucket hanging from hand (0, 0, 0)
    .addCylinder(0, -0.15, 0.12, 0.115, 0.088, 0.2, 8, STORY_COLORS.timberWarm)
    // Twin dark-iron bucket hoops
    .addCylinder(0, -0.1, 0.12, 0.112, 0.108, 0.025, 8, STORY_COLORS.ironDark)
    .addCylinder(0, -0.2, 0.12, 0.096, 0.092, 0.025, 8, STORY_COLORS.ironDark)
    // Arched iron carry handle
    .addArch(0, -0.05, 0.12, 0.11, 0.02, 0.022, 6, STORY_COLORS.ironMid)
    // Gleaming brimming aqua water surface (slight emissive so players spot firefighters immediately!)
    .addCylinder(0, -0.058, 0.12, 0.098, 0.098, 0.024, 8, STORY_COLORS.waterBucketAqua, {
      emissive: 1.35,
    })
    .build();

  // Crisp shape-coded aqua droplet emblem over active Bucket Brigade villagers
  const bucketDropMarkerGeo = new GeometryBuilder()
    .addSphere(0, 0, 0, 0.065, 0.075, 0.065, 6, 5, STORY_COLORS.waterBucketAqua, { emissive: 2.1 })
    .addCone(0, 0.09, 0, 0.055, 0.1, 6, STORY_COLORS.waterBucketAqua, { emissive: 2.1 })
    .build();

  // High-contrast / CVD friendly circular ring accent (circle = friendly villager vs sharp diamond = threat)
  const friendlyHaloDotGeo = new GeometryBuilder()
    .addCylinder(0, 0.02, 0, 0.34, 0.36, 0.03, 12, 0xffffff, { emissive: 1.45, aoStrength: 0 })
    .build();

  // --- 6 Magical Companions ---
  const petCatBody = new GeometryBuilder()
    // Bramble the Black Cat w/ pointed ears & bright HDR gold eyes!
    .addSphere(0, 0.18, 0, 0.14, 0.13, 0.22, 7, 5, 0x1a1728)
    .addSphere(0, 0.3, 0.16, 0.11, 0.11, 0.11, 7, 5, 0x1a1728)
    .addCone(-0.07, 0.42, 0.16, 0.045, 0.1, 4, 0x1a1728)
    .addCone(0.07, 0.42, 0.16, 0.045, 0.1, 4, 0x1a1728)
    .addSphere(-0.045, 0.31, 0.25, 0.026, 0.026, 0.02, 5, 4, STORY_COLORS.hearthAmber, { emissive: 2.6 })
    .addSphere(0.045, 0.31, 0.25, 0.026, 0.026, 0.02, 5, 4, STORY_COLORS.hearthAmber, { emissive: 2.6 })
    // Cute orange witch ribbon collar!
    .addCylinder(0, 0.23, 0.13, 0.09, 0.1, 0.04, 6, STORY_COLORS.pumpkinBright)
    .addCylinder(-0.07, 0.07, 0.11, 0.03, 0.03, 0.14, 5, 0x1a1728)
    .addCylinder(0.07, 0.07, 0.11, 0.03, 0.03, 0.14, 5, 0x1a1728)
    .addCylinder(-0.07, 0.07, -0.12, 0.03, 0.03, 0.14, 5, 0x1a1728)
    .addCylinder(0.07, 0.07, -0.12, 0.03, 0.03, 0.14, 5, 0x1a1728)
    .build();

  const petCatTail = new GeometryBuilder()
    .addCylinder(0, 0.14, -0.04, 0.026, 0.032, 0.28, 5, 0x1a1728, { rotX: -0.35 })
    .build();

  const petRavenBody = new GeometryBuilder()
    .addSphere(0, 0.18, 0, 0.13, 0.11, 0.21, 7, 5, 0x222036)
    .addSphere(0, 0.27, 0.16, 0.09, 0.09, 0.09, 6, 4, 0x222036)
    .addCone(0, 0.26, 0.28, 0.035, 0.12, 4, STORY_COLORS.brassGold, { rotX: Math.PI * 0.5 })
    .addSphere(-0.045, 0.29, 0.22, 0.022, 0.022, 0.02, 4, 3, STORY_COLORS.hearthAmber, { emissive: 2.2 })
    .addSphere(0.045, 0.29, 0.22, 0.022, 0.022, 0.02, 4, 3, STORY_COLORS.hearthAmber, { emissive: 2.2 })
    .build();

  const petWingRight = new GeometryBuilder()
    .addBox(0.16, 0, 0, 0.32, 0.028, 0.16, 0xffffff)
    .build();
  const petWingLeft = new GeometryBuilder()
    .addBox(-0.16, 0, 0, 0.32, 0.028, 0.16, 0xffffff)
    .build();

  const petToadBody = new GeometryBuilder()
    // Pip the Moss-Backed Toad
    .addSphere(0, 0.14, 0, 0.18, 0.13, 0.2, 7, 5, 0x4e7a4f)
    .addSphere(0, 0.22, -0.02, 0.14, 0.06, 0.14, 6, 4, STORY_COLORS.mossBright)
    .addSphere(-0.08, 0.24, 0.12, 0.042, 0.042, 0.042, 5, 4, STORY_COLORS.spectralMint, { emissive: 2.1 })
    .addSphere(0.08, 0.24, 0.12, 0.042, 0.042, 0.042, 5, 4, STORY_COLORS.spectralMint, { emissive: 2.1 })
    .addBox(-0.14, 0.05, -0.08, 0.09, 0.06, 0.12, 0x3b633c)
    .addBox(0.14, 0.05, -0.08, 0.09, 0.06, 0.12, 0x3b633c)
    .build();

  const petPupBody = new GeometryBuilder()
    // Wisp the Spectral Hound Pup (luminous teal-mint!)
    .addSphere(0, 0.22, 0, 0.15, 0.14, 0.25, 7, 5, 0x8ef5e2, { emissive: 1.55 })
    .addSphere(0, 0.36, 0.18, 0.12, 0.12, 0.14, 7, 5, 0xb8fff0, { emissive: 1.75 })
    .addBox(-0.11, 0.33, 0.15, 0.045, 0.13, 0.08, 0x62d9c6, { rotZ: 0.28, emissive: 1.4 })
    .addBox(0.11, 0.33, 0.15, 0.045, 0.13, 0.08, 0x62d9c6, { rotZ: -0.28, emissive: 1.4 })
    .addSphere(-0.045, 0.38, 0.29, 0.025, 0.025, 0.02, 4, 3, STORY_COLORS.hearthCore, { emissive: 2.6 })
    .addSphere(0.045, 0.38, 0.29, 0.025, 0.025, 0.02, 4, 3, STORY_COLORS.hearthCore, { emissive: 2.6 })
    .build();

  const petFoxBody = new GeometryBuilder()
    // Ember the Autumn Pumpkin Fox
    .addSphere(0, 0.2, 0, 0.14, 0.13, 0.26, 7, 5, 0xe6601e)
    .addSphere(0, 0.33, 0.19, 0.11, 0.1, 0.14, 7, 5, 0xe6601e)
    .addCone(0, 0.31, 0.32, 0.05, 0.12, 5, 0xf5e5d0, { rotX: Math.PI * 0.5 })
    .addCone(-0.075, 0.45, 0.17, 0.045, 0.12, 4, 0xe6601e)
    .addCone(0.075, 0.45, 0.17, 0.045, 0.12, 4, 0xe6601e)
    .addSphere(-0.045, 0.35, 0.28, 0.024, 0.024, 0.02, 4, 3, STORY_COLORS.candleFlame, { emissive: 2.4 })
    .addSphere(0.045, 0.35, 0.28, 0.024, 0.024, 0.02, 4, 3, STORY_COLORS.candleFlame, { emissive: 2.4 })
    .build();

  const petFoxTail = new GeometryBuilder()
    .addSphere(0, 0.06, -0.16, 0.09, 0.09, 0.2, 6, 5, 0xe6601e)
    .addSphere(0, 0.09, -0.32, 0.075, 0.075, 0.09, 6, 4, STORY_COLORS.hearthCore, { emissive: 1.9 })
    .build();

  const petBatBody = new GeometryBuilder()
    // Pipistrelle the Velvet Moon Bat
    .addSphere(0, 0.14, 0, 0.11, 0.11, 0.15, 6, 5, 0x4c3a6e)
    .addCone(-0.065, 0.27, 0.06, 0.04, 0.11, 4, 0x4c3a6e)
    .addCone(0.065, 0.27, 0.06, 0.04, 0.11, 4, 0x4c3a6e)
    .addSphere(-0.04, 0.16, 0.13, 0.026, 0.026, 0.02, 4, 3, STORY_COLORS.moonbloomViolet, { emissive: 2.5 })
    .addSphere(0.04, 0.16, 0.13, 0.026, 0.026, 0.02, 4, 3, STORY_COLORS.moonbloomViolet, { emissive: 2.5 })
    .build();

  const petBatWingRight = new GeometryBuilder()
    .addBox(0.18, 0.02, 0, 0.36, 0.022, 0.18, 0x3b2a58)
    .addBox(0.24, 0.02, 0.08, 0.22, 0.024, 0.03, STORY_COLORS.moonbloomViolet, { emissive: 1.2 })
    .build();
  const petBatWingLeft = new GeometryBuilder()
    .addBox(-0.18, 0.02, 0, 0.36, 0.022, 0.18, 0x3b2a58)
    .addBox(-0.24, 0.02, 0.08, 0.22, 0.024, 0.03, STORY_COLORS.moonbloomViolet, { emissive: 1.2 })
    .build();

  // --- Articulated Wildlife Parts ---
  const deerBody = new GeometryBuilder()
    .addBox(0, 0.56, 0, 0.27, 0.27, 0.62, STORY_COLORS.deerCoat, { topScaleX: 0.9 })
    .addBox(0, 0.44, 0, 0.21, 0.08, 0.46, STORY_COLORS.deerBelly)
    .addSphere(0, 0.61, -0.34, 0.06, 0.07, 0.08, 5, 4, STORY_COLORS.deerBelly)
    .build();

  const deerHeadStag = new GeometryBuilder()
    .addCylinder(0, 0.16, 0.04, 0.075, 0.1, 0.32, 6, STORY_COLORS.deerCoat, { rotX: 0.25 })
    .addBox(0, 0.32, 0.14, 0.14, 0.14, 0.24, STORY_COLORS.deerCoat)
    .addCylinder(-0.09, 0.48, 0.09, 0.018, 0.024, 0.28, 4, STORY_COLORS.antlerBone, { rotZ: 0.42 })
    .addCylinder(0.09, 0.48, 0.09, 0.018, 0.024, 0.28, 4, STORY_COLORS.antlerBone, { rotZ: -0.42 })
    .addCylinder(-0.17, 0.58, 0.12, 0.014, 0.018, 0.16, 4, STORY_COLORS.antlerBone, { rotZ: -0.2, rotX: 0.3 })
    .addCylinder(0.17, 0.58, 0.12, 0.014, 0.018, 0.16, 4, STORY_COLORS.antlerBone, { rotZ: 0.2, rotX: 0.3 })
    .build();

  const deerHeadDoe = new GeometryBuilder()
    .addCylinder(0, 0.15, 0.04, 0.07, 0.095, 0.3, 6, STORY_COLORS.deerCoat, { rotX: 0.25 })
    .addBox(0, 0.3, 0.13, 0.13, 0.13, 0.22, STORY_COLORS.deerCoat)
    .addCone(-0.07, 0.39, 0.08, 0.035, 0.09, 4, STORY_COLORS.deerCoat, { rotZ: 0.3 })
    .addCone(0.07, 0.39, 0.08, 0.035, 0.09, 4, STORY_COLORS.deerCoat, { rotZ: -0.3 })
    .build();

  const deerLeg = new GeometryBuilder()
    .addCylinder(0, -0.22, 0, 0.034, 0.026, 0.44, 5, STORY_COLORS.deerCoat)
    .build();

  const birdCrowBody = new GeometryBuilder()
    .addSphere(0, 0.1, 0, 0.1, 0.09, 0.2, 6, 4, STORY_COLORS.crowBlack)
    .addSphere(0, 0.16, 0.16, 0.07, 0.07, 0.08, 5, 4, STORY_COLORS.crowBlack)
    .addCone(0, 0.15, 0.26, 0.025, 0.1, 4, STORY_COLORS.brassDark, { rotX: Math.PI * 0.5 })
    .build();

  const birdCrowWingRight = new GeometryBuilder()
    .addBox(0.16, 0, 0, 0.32, 0.022, 0.14, STORY_COLORS.crowBlack)
    .build();
  const birdCrowWingLeft = new GeometryBuilder()
    .addBox(-0.16, 0, 0, 0.32, 0.022, 0.14, STORY_COLORS.crowBlack)
    .build();

  const birdOwlBody = new GeometryBuilder()
    .addSphere(0, 0.12, 0, 0.13, 0.12, 0.18, 6, 4, STORY_COLORS.owlCream)
    .addSphere(0, 0.23, 0.1, 0.11, 0.1, 0.1, 6, 4, STORY_COLORS.owlCream)
    .addSphere(-0.045, 0.24, 0.19, 0.028, 0.028, 0.02, 4, 3, STORY_COLORS.hearthAmber, { emissive: 2.1 })
    .addSphere(0.045, 0.24, 0.19, 0.028, 0.028, 0.02, 4, 3, STORY_COLORS.hearthAmber, { emissive: 2.1 })
    .build();

  const birdOwlWingRight = new GeometryBuilder()
    .addBox(0.19, 0, 0, 0.38, 0.025, 0.17, STORY_COLORS.owlBrown)
    .build();
  const birdOwlWingLeft = new GeometryBuilder()
    .addBox(-0.19, 0, 0, 0.38, 0.025, 0.17, STORY_COLORS.owlBrown)
    .build();

  const crabGeo = buildWildlifeGeometry('shore_crab');
  const fishGeo = buildWildlifeGeometry('stream_fish');

  const caveBatBody = new GeometryBuilder()
    .addSphere(0, 0.08, 0, 0.08, 0.08, 0.12, 5, 4, STORY_COLORS.batVelvet)
    .addSphere(-0.035, 0.1, 0.1, 0.02, 0.02, 0.02, 4, 3, STORY_COLORS.witchstoneGlow, { emissive: 2.2 })
    .addSphere(0.035, 0.1, 0.1, 0.02, 0.02, 0.02, 4, 3, STORY_COLORS.witchstoneGlow, { emissive: 2.2 })
    .build();

  const caveBatWingRight = new GeometryBuilder()
    .addBox(0.16, 0, 0, 0.32, 0.018, 0.14, STORY_COLORS.batVelvet)
    .build();
  const caveBatWingLeft = new GeometryBuilder()
    .addBox(-0.16, 0, 0, 0.32, 0.018, 0.14, STORY_COLORS.batVelvet)
    .build();

  // --- Rev 5.0 Articulated Wild Fox (Trotting + Cozy Curled-by-Bonfire Sleeping Pose!) ---
  const wildFoxBody = new GeometryBuilder()
    .addSphere(0, 0.24, 0, 0.15, 0.13, 0.28, 7, 5, STORY_COLORS.foxAuburn)
    .addSphere(0, 0.21, 0.15, 0.11, 0.095, 0.14, 6, 4, STORY_COLORS.foxCream)
    // Pointed snout, cream cheeks & curious dark eyes
    .addSphere(0, 0.37, 0.23, 0.11, 0.1, 0.13, 7, 5, STORY_COLORS.foxAuburn)
    .addCone(0, 0.35, 0.36, 0.048, 0.13, 5, STORY_COLORS.foxCream, { rotX: Math.PI * 0.5 })
    .addSphere(0, 0.35, 0.43, 0.022, 0.02, 0.02, 4, 3, STORY_COLORS.foxDarkEar)
    // Pointed auburn ears with dark tips
    .addCone(-0.075, 0.5, 0.2, 0.046, 0.13, 4, STORY_COLORS.foxAuburn, { rotZ: 0.15 })
    .addCone(0.075, 0.5, 0.2, 0.046, 0.13, 4, STORY_COLORS.foxAuburn, { rotZ: -0.15 })
    .addCone(-0.082, 0.55, 0.2, 0.024, 0.055, 4, STORY_COLORS.foxDarkEar, { rotZ: 0.15 })
    .addCone(0.082, 0.55, 0.2, 0.024, 0.055, 4, STORY_COLORS.foxDarkEar, { rotZ: -0.15 })
    .addSphere(-0.045, 0.39, 0.32, 0.022, 0.022, 0.018, 4, 3, STORY_COLORS.hearthAmber, { emissive: 1.5 })
    .addSphere(0.045, 0.39, 0.32, 0.022, 0.022, 0.018, 4, 3, STORY_COLORS.hearthAmber, { emissive: 1.5 })
    .build();

  const wildFoxLeg = new GeometryBuilder()
    .addCylinder(0, -0.08, 0, 0.032, 0.026, 0.16, 5, STORY_COLORS.foxAuburn)
    .addCylinder(0, -0.18, 0, 0.026, 0.024, 0.06, 5, STORY_COLORS.foxDarkEar)
    .build();

  const wildFoxTail = new GeometryBuilder()
    .addSphere(0, 0.03, -0.14, 0.095, 0.09, 0.22, 7, 5, STORY_COLORS.foxAuburn)
    .addSphere(0, 0.06, -0.32, 0.072, 0.068, 0.11, 6, 4, STORY_COLORS.foxCream)
    .build();

  // Cozy curled-by-bonfire sleeping pose (snug auburn doughnut + tucked head + wrapped white-tipped tail!)
  const wildFoxCurled = new GeometryBuilder()
    // Snug rounded sleeping body cushion
    .addSphere(0, 0.12, -0.02, 0.24, 0.12, 0.22, 8, 6, STORY_COLORS.foxAuburn)
    .addSphere(-0.06, 0.14, -0.08, 0.18, 0.11, 0.15, 7, 5, STORY_COLORS.foxAuburn)
    // Tucked head resting peacefully onto front paws
    .addSphere(0.14, 0.14, 0.1, 0.105, 0.09, 0.115, 7, 5, STORY_COLORS.foxAuburn, { rotY: -0.6 })
    .addCone(0.06, 0.11, 0.2, 0.042, 0.11, 5, STORY_COLORS.foxCream, { rotX: Math.PI * 0.5, rotY: -0.85 })
    // Relaxed pointed ears peeking up
    .addCone(0.12, 0.24, 0.04, 0.042, 0.11, 4, STORY_COLORS.foxAuburn, { rotZ: 0.25 })
    .addCone(0.21, 0.23, 0.11, 0.042, 0.11, 4, STORY_COLORS.foxAuburn, { rotZ: -0.25 })
    .addCone(0.11, 0.28, 0.04, 0.022, 0.045, 4, STORY_COLORS.foxDarkEar, { rotZ: 0.25 })
    .addCone(0.22, 0.27, 0.11, 0.022, 0.045, 4, STORY_COLORS.foxDarkEar, { rotZ: -0.25 })
    // Fluffy auburn-and-white tail curled snugly across nose!
    .addSphere(-0.14, 0.11, 0.14, 0.11, 0.085, 0.16, 7, 5, STORY_COLORS.foxAuburn, { rotY: 0.72 })
    .addSphere(-0.03, 0.11, 0.22, 0.082, 0.075, 0.1, 6, 4, STORY_COLORS.foxCream)
    .build();

  // --- 8 Distinct Halloween Fog-Beasts (Crisp silhouettes with selective eye/core bloom!) ---
  const enemyGeos: Record<EnemyId, THREE.BufferGeometry> = {
    fog_wisp: new GeometryBuilder()
      // Haunting hooded sea-mist lantern spirit: dark twilight mantle contrasting glowing core & eyes!
      .addCone(0, 0.88, 0, 0.34, 0.78, 8, 0x162b42, { emissive: 0.22 })
      .addSphere(0, 0.82, -0.02, 0.25, 0.28, 0.24, 8, 6, 0x1c3a52, { emissive: 0.28 })
      // Wispy spectral trailing tendrils beneath dark hood
      .addCone(0, 0.32, 0, 0.22, 0.48, 7, 0x267580, { rotX: Math.PI, emissive: 0.55 })
      .addCone(-0.14, 0.42, -0.08, 0.1, 0.36, 5, 0x205d6b, { rotX: Math.PI, rotZ: 0.25, emissive: 0.45 })
      .addCone(0.14, 0.42, -0.08, 0.1, 0.36, 5, 0x205d6b, { rotX: Math.PI, rotZ: -0.25, emissive: 0.45 })
      // Crisp inner spectral orb + blazing lantern eyes (ONLY eyes & core cross bloom threshold!)
      .addSphere(0, 0.58, 0.12, 0.11, 0.12, 0.1, 6, 5, STORY_COLORS.crystalTeal, { emissive: 1.55 })
      .addSphere(-0.085, 0.84, 0.22, 0.048, 0.056, 0.035, 5, 4, STORY_COLORS.spectralMint, { emissive: 2.5 })
      .addSphere(0.085, 0.84, 0.22, 0.048, 0.056, 0.035, 5, 4, STORY_COLORS.spectralMint, { emissive: 2.5 })
      .build(),

    cinder_imp: new GeometryBuilder()
      // Hunched fiery shoreline imp with curled horns & glowing ember belly
      .addSphere(0, 0.42, 0, 0.24, 0.26, 0.22, 7, 5, 0xc93b24)
      .addSphere(0, 0.42, 0.14, 0.16, 0.16, 0.12, 6, 4, STORY_COLORS.hearthAmber, { emissive: 2.2 })
      .addSphere(0, 0.72, 0.06, 0.19, 0.18, 0.19, 7, 5, 0xe85d3f)
      .addCone(-0.14, 0.94, 0.06, 0.05, 0.22, 5, STORY_COLORS.ironDark, { rotZ: 0.45 })
      .addCone(0.14, 0.94, 0.06, 0.05, 0.22, 5, STORY_COLORS.ironDark, { rotZ: -0.45 })
      .addSphere(-0.07, 0.74, 0.23, 0.04, 0.04, 0.03, 4, 3, STORY_COLORS.candleFlame, { emissive: 2.8 })
      .addSphere(0.07, 0.74, 0.23, 0.04, 0.04, 0.03, 4, 3, STORY_COLORS.candleFlame, { emissive: 2.8 })
      .addCylinder(-0.1, 0.14, 0, 0.05, 0.04, 0.28, 5, 0x8f2918)
      .addCylinder(0.1, 0.14, 0, 0.05, 0.04, 0.28, 5, 0x8f2918)
      .build(),

    briar_stalker: new GeometryBuilder()
      // Fast thorny wolf-like fog-hound with glowing rose-crimson eyes & spiked spine!
      .addBox(0, 0.46, 0, 0.34, 0.32, 0.74, 0x4b2f61, { topScaleX: 0.85 })
      .addBox(0, 0.62, 0.42, 0.24, 0.22, 0.3, 0x5c3c75)
      .addCone(-0.1, 0.8, 0.36, 0.055, 0.16, 4, 0x3b244d)
      .addCone(0.1, 0.8, 0.36, 0.055, 0.16, 4, 0x3b244d)
      .addSphere(-0.07, 0.65, 0.56, 0.04, 0.035, 0.03, 4, 3, STORY_COLORS.bloodCrimson, { emissive: 2.9 })
      .addSphere(0.07, 0.65, 0.56, 0.04, 0.035, 0.03, 4, 3, STORY_COLORS.bloodCrimson, { emissive: 2.9 })
      // Dorsal thorns along back!
      .addCone(0, 0.74, 0.12, 0.06, 0.22, 4, STORY_COLORS.brambleVine, { rotX: -0.35 })
      .addCone(0, 0.72, -0.1, 0.06, 0.22, 4, STORY_COLORS.brambleVine, { rotX: -0.4 })
      .addCone(0, 0.66, -0.32, 0.05, 0.18, 4, STORY_COLORS.brambleVine, { rotX: -0.45 })
      .addCylinder(-0.13, 0.2, 0.24, 0.05, 0.04, 0.4, 5, 0x332042)
      .addCylinder(0.13, 0.2, 0.24, 0.05, 0.04, 0.4, 5, 0x332042)
      .addCylinder(-0.13, 0.2, -0.24, 0.05, 0.04, 0.4, 5, 0x332042)
      .addCylinder(0.13, 0.2, -0.24, 0.05, 0.04, 0.4, 5, 0x332042)
      .build(),

    bog_wraith: new GeometryBuilder()
      // Translucent hooded floating Bog Wraith with dark spectral mantle & vivid glowing eyes
      .addCone(0, 0.82, 0, 0.38, 1.15, 8, 0x1d525c, { emissive: 0.45 })
      .addSphere(0, 1.32, 0.02, 0.22, 0.24, 0.24, 7, 5, 0x2c224a, { emissive: 0.35 })
      .addSphere(-0.07, 1.32, 0.21, 0.045, 0.045, 0.03, 4, 3, STORY_COLORS.spectralMint, { emissive: 2.6 })
      .addSphere(0.07, 1.32, 0.21, 0.045, 0.045, 0.03, 4, 3, STORY_COLORS.spectralMint, { emissive: 2.6 })
      .build(),

    saltbone_raider: new GeometryBuilder()
      // Barnacled skeletal buccaneer carrying heavy drift-plank shield
      .addCylinder(0, 0.56, 0, 0.22, 0.18, 0.56, 7, 0x98b0b8)
      .addSphere(0, 1.0, 0, 0.22, 0.22, 0.22, 7, 5, STORY_COLORS.fabricCream)
      // Tricorn pirate hat
      .addCone(0, 1.24, 0, 0.32, 0.22, 3, STORY_COLORS.ironDark)
      .addSphere(-0.07, 1.01, 0.2, 0.04, 0.04, 0.03, 4, 3, STORY_COLORS.crystalTeal, { emissive: 2.7 })
      .addSphere(0.07, 1.01, 0.2, 0.04, 0.04, 0.03, 4, 3, STORY_COLORS.crystalTeal, { emissive: 2.7 })
      // Drift-plank shield & club
      .addBox(-0.34, 0.58, 0.14, 0.12, 0.62, 0.44, STORY_COLORS.timberDrift)
      .addCylinder(0.32, 0.56, 0.16, 0.06, 0.04, 0.56, 5, STORY_COLORS.timberDark, { rotX: 0.45 })
      .addCylinder(-0.11, 0.18, 0, 0.055, 0.045, 0.36, 5, 0x7b939c)
      .addCylinder(0.11, 0.18, 0, 0.055, 0.045, 0.36, 5, 0x7b939c)
      .build(),

    dread_lantern: new GeometryBuilder()
      // Floating gothic ghost-ship lantern cage housing pulsing crimson-violet chill flame!
      .addCone(0, 1.48, 0, 0.38, 0.36, 6, STORY_COLORS.ironDark)
      .addCylinder(0, 0.96, 0, 0.22, 0.2, 0.64, 6, STORY_COLORS.bloodCrimson, { emissive: 2.8 })
      .addCone(0, 0.52, 0, 0.32, 0.28, 6, STORY_COLORS.ironDark, { rotX: Math.PI })
      .addBox(-0.32, 0.98, 0, 0.06, 0.72, 0.06, STORY_COLORS.ironMid)
      .addBox(0.32, 0.98, 0, 0.06, 0.72, 0.06, STORY_COLORS.ironMid)
      .addBox(0, 0.98, -0.32, 0.06, 0.72, 0.06, STORY_COLORS.ironMid)
      .addBox(0, 0.98, 0.32, 0.06, 0.72, 0.06, STORY_COLORS.ironMid)
      .build(),

    hollow_shambler: new GeometryBuilder()
      // Hulking root-gourd juggernaut with blazing furnace chest & massive arms
      .addBox(0, 0.78, 0, 0.76, 0.86, 0.62, 0x4c4257, { topScaleX: 1.15 })
      .addSphere(0, 0.82, 0.28, 0.24, 0.26, 0.16, 7, 5, STORY_COLORS.pumpkinBright, { emissive: 2.6 })
      .addSphere(0, 1.38, 0.06, 0.28, 0.24, 0.26, 7, 5, 0x3b3345)
      .addSphere(-0.1, 1.4, 0.28, 0.055, 0.055, 0.04, 5, 4, STORY_COLORS.hearthAmber, { emissive: 2.8 })
      .addSphere(0.1, 1.4, 0.28, 0.055, 0.055, 0.04, 5, 4, STORY_COLORS.hearthAmber, { emissive: 2.8 })
      .addBox(-0.56, 0.68, 0.08, 0.26, 0.76, 0.26, 0x3b3345, { rotZ: 0.14 })
      .addBox(0.56, 0.68, 0.08, 0.26, 0.76, 0.26, 0x3b3345, { rotZ: -0.14 })
      .addBox(-0.22, 0.22, 0, 0.24, 0.44, 0.28, 0x352e3e)
      .addBox(0.22, 0.22, 0, 0.24, 0.44, 0.28, 0x352e3e)
      .build(),

    brine_herald: new GeometryBuilder()
      // TOWERING BLOOD MOON BOSS: Brine Leviathan Herald!
      .addCylinder(0, 0.96, 0, 0.56, 0.88, 1.68, 9, 0x164c54)
      .addSphere(0, 1.88, 0.06, 0.54, 0.48, 0.52, 9, 7, 0x1f6973)
      // Glowing rib furnace + crimson abyssal eyes
      .addCrystal(0, 0.88, 0.56, 0.22, 0.76, STORY_COLORS.bloodCrimson, { emissive: 2.9 })
      .addSphere(-0.2, 1.94, 0.5, 0.09, 0.08, 0.06, 5, 4, STORY_COLORS.bloodCrimson, { emissive: 3.1 })
      .addSphere(0.2, 1.94, 0.5, 0.09, 0.08, 0.06, 5, 4, STORY_COLORS.bloodCrimson, { emissive: 3.1 })
      // Sweeping sea-kelp tentacles & shoulder barnacle horns
      .addCone(-0.68, 1.56, 0, 0.2, 0.88, 6, 0x103840, { rotZ: 0.55 })
      .addCone(0.68, 1.56, 0, 0.2, 0.88, 6, 0x103840, { rotZ: -0.55 })
      .addCone(-0.84, 0.62, 0.24, 0.18, 0.92, 6, 0x1b5e66, { rotZ: 0.72, rotX: 0.3 })
      .addCone(0.84, 0.62, 0.24, 0.18, 0.92, 6, 0x1b5e66, { rotZ: -0.72, rotX: 0.3 })
      .build(),
  };

  // Rotating glowing crimson-teal sea-mist crown for Brine Leviathan Herald!
  const crownB = new GeometryBuilder();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    crownB.addCrystal(
      Math.cos(a) * 0.56,
      0,
      Math.sin(a) * 0.56,
      0.11,
      0.56,
      i % 2 === 0 ? STORY_COLORS.bloodCrimson : STORY_COLORS.crystalTeal,
      { emissive: 3.0, rotY: a, rotZ: -0.25 },
    );
  }
  const bossCrownGeo = crownB.build();

  // Sharp angular diamond threat chevron for crisp colorblind & high-contrast threat legibility
  const threatDiamondGeo = new GeometryBuilder()
    .addCone(0, 0.12, 0, 0.15, 0.24, 4, 0xffffff, { emissive: 2.3, aoStrength: 0 })
    .addCone(0, -0.12, 0, 0.15, 0.24, 4, 0xffffff, { rotX: Math.PI, emissive: 2.3, aoStrength: 0 })
    .build();

  // Enemy damaged health bar pips
  const hpBarBgGeo = new GeometryBuilder()
    .addBox(0, 0, 0, 0.82, 0.09, 0.05, 0x151120, { aoStrength: 0 })
    .build();
  const hpBarFillGeo = new GeometryBuilder()
    .addBox(0, 0, 0, 0.76, 0.065, 0.065, STORY_COLORS.bloodCrimson, { emissive: 2.2, aoStrength: 0 })
    .build();

  // Projectiles & Collectible Drops
  const projOrbGeo = new GeometryBuilder()
    .addSphere(0, 0, 0, 0.16, 0.16, 0.16, 7, 5, 0xffffff, { emissive: 2.9 })
    .build();
  const projPumpkinGeo = new GeometryBuilder()
    .addSphere(0, 0, 0, 0.24, 0.2, 0.24, 7, 5, STORY_COLORS.pumpkinBright, { emissive: 2.7 })
    .build();
  const projBoltGeo = new GeometryBuilder()
    .addCylinder(0, 0, 0, 0.07, 0.11, 0.48, 6, 0xffffff, { rotX: Math.PI * 0.5, emissive: 3.0 })
    .build();

  const dropEmberGeo = new GeometryBuilder()
    .addCrystal(0, -0.14, 0, 0.13, 0.34, STORY_COLORS.hearthAmber, { emissive: 2.6 })
    .build();
  const dropTimberGeo = new GeometryBuilder()
    .addCylinder(0, 0, 0, 0.09, 0.09, 0.34, 6, STORY_COLORS.timberLight, { rotZ: Math.PI * 0.5 })
    .build();
  const dropStoneGeo = new GeometryBuilder()
    .addSphere(0, 0, 0, 0.14, 0.11, 0.13, 5, 4, STORY_COLORS.stoneLight)
    .build();
  const dropWitchGeo = new GeometryBuilder()
    .addCrystal(0, -0.18, 0, 0.14, 0.42, STORY_COLORS.witchstoneGlow, { emissive: 2.9 })
    .build();

  return {
    villagerTorso,
    villagerStormCloak,
    villagerHead,
    villagerHair,
    villagerLimb,
    jobHats,
    jobTools,
    waterBucketGeo,
    bucketDropMarkerGeo,
    friendlyHaloDotGeo,
    petCatBody,
    petCatTail,
    petRavenBody,
    petWingRight,
    petWingLeft,
    petToadBody,
    petPupBody,
    petFoxBody,
    petFoxTail,
    petBatBody,
    petBatWingRight,
    petBatWingLeft,
    deerBody,
    deerHeadStag,
    deerHeadDoe,
    deerLeg,
    birdCrowBody,
    birdCrowWingRight,
    birdCrowWingLeft,
    birdOwlBody,
    birdOwlWingRight,
    birdOwlWingLeft,
    crabGeo,
    fishGeo,
    caveBatBody,
    caveBatWingRight,
    caveBatWingLeft,
    wildFoxBody,
    wildFoxLeg,
    wildFoxTail,
    wildFoxCurled,
    enemyGeos,
    bossCrownGeo,
    threatDiamondGeo,
    hpBarBgGeo,
    hpBarFillGeo,
    projOrbGeo,
    projPumpkinGeo,
    projBoltGeo,
    dropEmberGeo,
    dropTimberGeo,
    dropStoneGeo,
    dropWitchGeo,
  };
}

const SKIN_PALETTE = [STORY_COLORS.skinPeach, STORY_COLORS.skinWarm, STORY_COLORS.skinDeep] as const;
const PROCEDURAL_CLOAKS = [0xa84232, 0xd97a2b, 0x4e7a4f, 0x6b5b95, 0x2d6a62, 0xc9884f, 0x2d3b5c] as const;
const PROCEDURAL_HAIR = [0x5c4033, 0x362642, 0x9e532b, 0xd4cfe0, 0x1f2333, 0xd49a4a] as const;

const SCRATCH_RGB: [number, number, number] = [1, 1, 1];
const SCRATCH_HAIR: [number, number, number] = [1, 1, 1];
const SCRATCH_SKIN: [number, number, number] = [1, 1, 1];

/**
 * Renders ALL articulated 3D Villagers (incl. autonomous Bucket Brigade water buckets),
 * 6 Magical Companions, 7 Autonomous Wildlife Guilds (incl. Wild Fox trotting + curled-by-fire pose),
 * 8 Distinct Halloween Fog-Beasts (w/ high-contrast & CVD threat shape markers), Projectiles, and Drops!
 *
 * Uses zero-allocation DynamicGeometryBatch:
 * - Surface opaque articulated cast: 1 draw call (casts real directional shadows!)
 * - Surface ethereal ghosts & HDR projectiles: 1 draw call (translucent additive/alpha!)
 * - Cavern articulated cast (miners, pets, cave bats): 1 draw call!
 * Total: 2 DC on Surface, 1 DC in Cavern!
 */
export class CharactersLayer {
  private ctx: SceneContext3D | null = null;
  private readonly content: ContentRegistries;
  private parts: CharacterPartKit | null = null;

  private surfaceOpaqueMat: THREE.MeshStandardMaterial | null = null;
  private surfaceEtherealMat: THREE.MeshStandardMaterial | null = null;
  private cavernOpaqueMat: THREE.MeshStandardMaterial | null = null;

  private surfaceOpaqueBatch: DynamicGeometryBatch | null = null;
  private surfaceEtherealBatch: DynamicGeometryBatch | null = null;
  private cavernOpaqueBatch: DynamicGeometryBatch | null = null;

  constructor(content: ContentRegistries) {
    this.content = content;
  }

  init(ctx: SceneContext3D): void {
    this.ctx = ctx;
    this.parts = createPartKit();

    this.surfaceOpaqueMat = createStorybookMaterial(ctx.uniforms, {
      roughness: 0.78,
      metalness: 0.05,
      windStrength: 0.0,
      cacheKey: 'units_surface_opaque',
    });
    this.surfaceEtherealMat = createStorybookMaterial(ctx.uniforms, {
      roughness: 0.4,
      metalness: 0.0,
      windStrength: 0.0,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      cacheKey: 'units_surface_ethereal',
    });
    this.cavernOpaqueMat = createStorybookMaterial(ctx.uniforms, {
      roughness: 0.76,
      metalness: 0.06,
      windStrength: 0.0,
      isCavern: true,
      cacheKey: 'units_cavern_opaque',
    });

    const castShadows = ctx.renderQuality !== 'battery';

    this.surfaceOpaqueBatch = new DynamicGeometryBatch(34000, 62000, this.surfaceOpaqueMat, {
      castShadow: castShadows,
      receiveShadow: true,
      dynamicUsage: true,
      name: 'SurfaceArticulatedUnits',
    });
    this.surfaceEtherealBatch = new DynamicGeometryBatch(14000, 26000, this.surfaceEtherealMat, {
      castShadow: false,
      receiveShadow: false,
      dynamicUsage: true,
      name: 'SurfaceEtherealAndProjectiles',
    });
    this.cavernOpaqueBatch = new DynamicGeometryBatch(14000, 26000, this.cavernOpaqueMat, {
      castShadow: false,
      receiveShadow: true,
      dynamicUsage: true,
      name: 'CavernArticulatedUnits',
    });

    ctx.surfaceGroup.add(this.surfaceOpaqueBatch.mesh);
    ctx.surfaceGroup.add(this.surfaceEtherealBatch.mesh);
    ctx.cavernGroup.add(this.cavernOpaqueBatch.mesh);
  }

  setQuality(castShadows: boolean): void {
    if (this.surfaceOpaqueBatch) {
      this.surfaceOpaqueBatch.mesh.castShadow = castShadows;
    }
  }

  applyQualityBudget(budget: QualityBudget): void {
    if (this.surfaceOpaqueBatch) {
      this.surfaceOpaqueBatch.mesh.castShadow = budget.rung >= 1;
    }
  }

  update(snapshot: WorldSnapshot, alpha: number, overlay?: RenderOverlayState): void {
    if (
      !this.ctx ||
      !this.parts ||
      !this.surfaceOpaqueBatch ||
      !this.surfaceEtherealBatch ||
      !this.cavernOpaqueBatch
    ) {
      return;
    }

    const p = this.parts;
    const sampler = this.ctx.heightSampler;
    const time = this.ctx.uniforms.uTime.value;
    const a = Math.max(0, Math.min(1, alpha));
    const highContrast = overlay?.highContrast === true;
    const cvdMode = overlay?.colorVisionMode ?? 'standard';
    const isOkabeIto = cvdMode === 'okabe-ito';
    const showShapeMarkers = highContrast || cvdMode !== 'standard';
    const reducedMotion = overlay?.reducedMotion === true || this.ctx.uniforms.uReducedMotion.value > 0.5;

    this.surfaceOpaqueBatch.reset();
    this.surfaceEtherealBatch.reset();
    this.cavernOpaqueBatch.reset();

    // ------------------------------------------------------------------
    // 1. ARTICULATED 3D VILLAGERS (Job hats, tools, walk-bob, storm cloaks & Bucket Brigades!)
    // ------------------------------------------------------------------
    for (const v of snapshot.villagers.values()) {
      if (v.indoors) continue;
      const wx = lerp(v.prevX, v.x, a);
      const wz = lerp(v.prevY, v.y, a);
      const groundY = sampler.sampleHeight(wx, wz, v.layer);
      const batch = v.layer === 1 ? this.cavernOpaqueBatch : this.surfaceOpaqueBatch;

      const dx = v.x - v.prevX;
      const dz = v.y - v.prevY;
      const speed = Math.hypot(dx, dz);
      const moving = speed > 0.002;
      const yaw = moving ? Math.atan2(dx, dz) : v.facingX < 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
      const carryingBucket = v.carryingWaterBucket === true;
      const strideSpeed = carryingBucket ? 13.5 : 10.5;
      const stridePhase = time * strideSpeed + v.id * 1.7;
      const swing = moving ? Math.sin(stridePhase) * (carryingBucket ? 0.64 : 0.52) * (reducedMotion ? 0.5 : 1) : 0;
      const walkBob = moving
        ? Math.abs(Math.sin(stridePhase)) * (carryingBucket ? 0.075 : 0.06)
        : Math.sin(time * 2.2 + v.id) * 0.015;
      const baseY = groundY + walkBob;

      const tmpl = this.content.villagers.tryGet(v.archetypeId);
      if (tmpl) {
        cssHexToLinearRgb(tmpl.cloakColor, SCRATCH_RGB);
        cssHexToLinearRgb(tmpl.hairColor, SCRATCH_HAIR);
      } else {
        hexToLinearRgb(PROCEDURAL_CLOAKS[v.visualVariant % PROCEDURAL_CLOAKS.length], SCRATCH_RGB);
        hexToLinearRgb(PROCEDURAL_HAIR[v.visualVariant % PROCEDURAL_HAIR.length], SCRATCH_HAIR);
      }
      hexToLinearRgb(SKIN_PALETTE[v.visualVariant % SKIN_PALETTE.length], SCRATCH_SKIN);

      // High-contrast / CVD friendly circular ground ring (circle = friendly villager vs sharp diamond = threat!)
      if (showShapeMarkers) {
        const fr = isOkabeIto ? 0.34 : 0.42;
        const fg = isOkabeIto ? 0.71 : 0.94;
        const fb = isOkabeIto ? 0.91 : 0.84;
        batch.append(p.friendlyHaloDotGeo, wx, groundY + 0.03, wz, 0, 1, 1, 1, fr, fg, fb);
      }

      // Legs (articulated walk stride!)
      batch.appendArticulated(p.villagerLimb, wx, baseY, wz, yaw, -0.08, 0.26, 0, swing, 0, 1, 1, 1, 0.22, 0.19, 0.25);
      batch.appendArticulated(p.villagerLimb, wx, baseY, wz, yaw, 0.08, 0.26, 0, -swing, 0, 1, 1, 1, 0.22, 0.19, 0.25);

      // Torso OR Cozy Hooded Autumn Storm Cloak when `v.wearingCloak === true`!
      const hcEmissive = highContrast ? 0.24 : 0;
      if (v.wearingCloak) {
        batch.append(p.villagerStormCloak, wx, baseY, wz, yaw, 1, 1, 1, 1, 1, 1, hcEmissive);
      } else {
        batch.append(p.villagerTorso, wx, baseY, wz, yaw, 1, 1, 1, SCRATCH_RGB[0], SCRATCH_RGB[1], SCRATCH_RGB[2], hcEmissive);
      }

      // Articulated swinging arms (right arm holds water bucket forward when in a Bucket Brigade!)
      const rightArmPitch = carryingBucket ? -0.42 + swing * 0.25 : swing * 0.8;
      batch.appendArticulated(p.villagerLimb, wx, baseY, wz, yaw, -0.2, 0.58, 0, -swing * 0.8, 0.12, 0.85, 0.9, 0.85, SCRATCH_RGB[0], SCRATCH_RGB[1], SCRATCH_RGB[2]);
      batch.appendArticulated(p.villagerLimb, wx, baseY, wz, yaw, 0.2, 0.58, 0, rightArmPitch, -0.12, 0.85, 0.9, 0.85, SCRATCH_RGB[0], SCRATCH_RGB[1], SCRATCH_RGB[2]);

      // Head + Hair
      batch.appendArticulated(p.villagerHead, wx, baseY, wz, yaw, 0, 0.8, 0.02, 0, 0, 1, 1, 1, SCRATCH_SKIN[0], SCRATCH_SKIN[1], SCRATCH_SKIN[2]);
      if (!v.wearingCloak) {
        batch.appendArticulated(p.villagerHair, wx, baseY, wz, yaw, 0, 0.82, 0.02, 0, 0, 1, 1, 1, SCRATCH_HAIR[0], SCRATCH_HAIR[1], SCRATCH_HAIR[2]);
      }

      // Distinct Job Hat & Handheld Tool — OR Prominent Wooden Water Bucket for Bucket Brigades!
      const effectiveJob = v.jobId ?? v.preferredJob;
      if (effectiveJob && !v.wearingCloak) {
        batch.appendArticulated(p.jobHats[effectiveJob], wx, baseY, wz, yaw, 0, 0.83, 0.02, 0, 0);
      }
      if (carryingBucket) {
        const bucketSway = moving ? Math.sin(stridePhase) * 0.24 : Math.sin(time * 3.0 + v.id) * 0.05;
        batch.appendArticulated(p.waterBucketGeo, wx, baseY, wz, yaw, 0.23, 0.42, 0.12, bucketSway, 0);
        // Subtle gleaming water-droplet crest above sprinting firefighter so Bucket Brigades read cleanly at any zoom!
        const dropBob = reducedMotion ? 0 : Math.sin(time * 6.5 + v.id) * 0.04;
        batch.append(p.bucketDropMarkerGeo, wx, baseY + 1.24 + dropBob, wz, time * 1.8);
      } else if (effectiveJob) {
        batch.appendArticulated(p.jobTools[effectiveJob], wx, baseY, wz, yaw, 0.21, 0.42, 0.04, swing * 0.65, 0);
      }
    }

    // ------------------------------------------------------------------
    // 2. SIX MAGICAL COMPANIONS (Accurately grounded via sampleHeight — ZERO roof clipping!)
    // ------------------------------------------------------------------
    for (const pet of snapshot.pets.values()) {
      if (!pet.adopted) continue;
      const wx = lerp(pet.prevX, pet.x, a);
      const wz = lerp(pet.prevY, pet.y, a);
      const groundY = sampler.sampleHeight(wx, wz, pet.layer);
      const dx = pet.x - pet.prevX;
      const dz = pet.y - pet.prevY;
      const moving = Math.hypot(dx, dz) > 0.002;
      const yaw = moving ? Math.atan2(dx, dz) : pet.facingX < 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
      const batch = pet.layer === 1 ? this.cavernOpaqueBatch : this.surfaceOpaqueBatch;

      const petId: PetId = pet.petId;
      switch (petId) {
        case 'bramble_cat': {
          const napping = pet.behaviorState === 'nap';
          const hop = moving ? Math.abs(Math.sin(time * 11)) * 0.06 : 0;
          const sy = napping ? 0.68 : 1.0;
          batch.append(p.petCatBody, wx, groundY + hop, wz, yaw, 1, sy, 1);
          const tailWag = Math.sin(time * 4.2) * 0.45;
          batch.appendArticulated(p.petCatTail, wx, groundY + hop, wz, yaw, 0, 0.24 * sy, -0.2, 0, tailWag);
          break;
        }
        case 'poe_raven': {
          const flyH = moving ? 0.72 + Math.sin(time * 5.2) * 0.14 : 0.04;
          const flap = moving ? Math.sin(time * 14) * 0.68 : 0.2;
          batch.append(p.petRavenBody, wx, groundY + flyH, wz, yaw);
          batch.appendArticulated(p.petWingRight, wx, groundY + flyH, wz, yaw, 0.08, 0.2, 0, 0, flap, 1, 1, 1, 0.13, 0.12, 0.2);
          batch.appendArticulated(p.petWingLeft, wx, groundY + flyH, wz, yaw, -0.08, 0.2, 0, 0, -flap, 1, 1, 1, 0.13, 0.12, 0.2);
          break;
        }
        case 'pip_toad': {
          const hop = moving ? Math.abs(Math.sin(time * 8.5)) * 0.22 : Math.abs(Math.sin(time * 2.1)) * 0.04;
          batch.append(p.petToadBody, wx, groundY + hop, wz, yaw);
          break;
        }
        case 'wisp_pup': {
          const hover = 0.16 + Math.sin(time * 4.5) * 0.08;
          const ghostBatch = pet.layer === 1 ? this.cavernOpaqueBatch : this.surfaceEtherealBatch;
          ghostBatch.append(p.petPupBody, wx, groundY + hover, wz, yaw);
          ghostBatch.appendArticulated(
            p.petCatTail,
            wx,
            groundY + hover,
            wz,
            yaw,
            0,
            0.24,
            -0.22,
            0,
            Math.sin(time * 8) * 0.55,
            1,
            1,
            1,
            0.55,
            0.96,
            0.88,
            1.6,
          );
          break;
        }
        case 'ember_fox': {
          const trotting = moving ? Math.abs(Math.sin(time * 11)) * 0.07 : 0;
          batch.append(p.petFoxBody, wx, groundY + trotting, wz, yaw);
          batch.appendArticulated(p.petFoxTail, wx, groundY + trotting, wz, yaw, 0, 0.2, -0.22, 0.12, Math.sin(time * 4.5) * 0.35);
          break;
        }
        case 'pipistrelle_bat': {
          const hover = 0.92 + Math.sin(time * 6.5) * 0.18;
          const flap = Math.sin(time * 16.5) * 0.72;
          batch.append(p.petBatBody, wx, groundY + hover, wz, yaw);
          batch.appendArticulated(p.petBatWingRight, wx, groundY + hover, wz, yaw, 0.08, 0.16, 0, 0, flap);
          batch.appendArticulated(p.petBatWingLeft, wx, groundY + hover, wz, yaw, -0.08, 0.16, 0, 0, -flap);
          break;
        }
      }
    }

    // ------------------------------------------------------------------
    // 3. SEVEN AUTONOMOUS WILDLIFE GUILDS (incl. Rev 5.0 Wild Fox!)
    // ------------------------------------------------------------------
    for (const w of snapshot.wildlife.values()) {
      if (w.state === 'burrow') continue;
      const wx = lerp(w.prevX, w.x, a);
      const wz = lerp(w.prevY, w.y, a);
      const alt = lerp(w.prevZ, w.z, a);
      const groundY = sampler.sampleHeight(wx, wz, w.layer);
      const batch = w.layer === 1 ? this.cavernOpaqueBatch : this.surfaceOpaqueBatch;
      const yaw = Math.hypot(w.vx, w.vy) > 0.02 ? Math.atan2(w.vx, w.vy) : (w.id * 1.1) % (Math.PI * 2);

      switch (w.kind) {
        case 'autumn_deer': {
          const walking = w.state === 'roam' || w.state === 'shelter';
          const grazing = w.state === 'graze' || w.state === 'drink';
          const stride = walking ? Math.sin(time * 8.5 + w.id) * 0.42 : 0;
          const headPitch = grazing ? 0.85 + Math.sin(time * 3.0 + w.id) * 0.12 : 0.05;
          const isStag = w.id % 2 === 0;
          const scale = isStag ? 1.06 : 0.94;
          batch.append(p.deerBody, wx, groundY, wz, yaw, scale, scale, scale);
          batch.appendArticulated(
            isStag ? p.deerHeadStag : p.deerHeadDoe,
            wx,
            groundY,
            wz,
            yaw,
            0,
            0.66 * scale,
            0.24 * scale,
            headPitch,
            0,
            scale,
            scale,
            scale,
          );
          batch.appendArticulated(p.deerLeg, wx, groundY, wz, yaw, -0.09 * scale, 0.44 * scale, 0.2 * scale, stride, 0, scale, scale, scale);
          batch.appendArticulated(p.deerLeg, wx, groundY, wz, yaw, 0.09 * scale, 0.44 * scale, 0.2 * scale, -stride, 0, scale, scale, scale);
          batch.appendArticulated(p.deerLeg, wx, groundY, wz, yaw, -0.09 * scale, 0.44 * scale, -0.21 * scale, -stride, 0, scale, scale, scale);
          batch.appendArticulated(p.deerLeg, wx, groundY, wz, yaw, 0.09 * scale, 0.44 * scale, -0.21 * scale, stride, 0, scale, scale, scale);
          break;
        }
        case 'island_crow': {
          const flying = w.state === 'soar' || alt > 0.35;
          const flap = flying ? Math.sin(time * 13 + w.id * 2) * 0.65 : 0.55;
          batch.append(p.birdCrowBody, wx, groundY + alt, wz, yaw);
          batch.appendArticulated(p.birdCrowWingRight, wx, groundY + alt, wz, yaw, 0.07, 0.12, 0, 0, flap);
          batch.appendArticulated(p.birdCrowWingLeft, wx, groundY + alt, wz, yaw, -0.07, 0.12, 0, 0, -flap);
          break;
        }
        case 'twilight_owl': {
          const flying = w.state === 'soar' || alt > 0.35;
          const flap = flying ? Math.sin(time * 8.5 + w.id) * 0.55 : 0.45;
          batch.append(p.birdOwlBody, wx, groundY + alt, wz, yaw);
          batch.appendArticulated(p.birdOwlWingRight, wx, groundY + alt, wz, yaw, 0.09, 0.14, 0, 0, flap);
          batch.appendArticulated(p.birdOwlWingLeft, wx, groundY + alt, wz, yaw, -0.09, 0.14, 0, 0, -flap);
          break;
        }
        case 'shore_crab': {
          const scuttle = Math.sin(time * 15 + w.id) * 0.08;
          batch.appendArticulated(p.crabGeo, wx, groundY, wz, yaw + Math.PI * 0.5, 0, 0, 0, 0, scuttle);
          break;
        }
        case 'stream_fish': {
          if (alt < 0.02 && w.state !== 'leap') break;
          const vz = w.z - w.prevZ;
          const pitch = Math.max(-0.9, Math.min(0.9, -vz * 18));
          batch.appendArticulated(p.fishGeo, wx, groundY + alt, wz, yaw, 0, 0, 0, pitch, 0);
          break;
        }
        case 'cavern_bat': {
          const roosting = w.state === 'perch';
          const flap = roosting ? 0.6 : Math.sin(time * 18 + w.id * 1.9) * 0.78;
          const yPos = groundY + (roosting ? 2.4 : Math.max(0.8, alt));
          batch.append(p.caveBatBody, wx, yPos, wz, yaw);
          batch.appendArticulated(p.caveBatWingRight, wx, yPos, wz, yaw, 0.06, 0.1, 0, 0, flap);
          batch.appendArticulated(p.caveBatWingLeft, wx, yPos, wz, yaw, -0.06, 0.1, 0, 0, -flap);
          break;
        }
        case 'wild_fox': {
          // Cozy curled-by-bonfire sleeping pose vs lively trotting / foraging wild fox!
          if (w.state === 'curled' || w.curledByFire === true) {
            const breath = reducedMotion ? 1.0 : 1.0 + Math.sin(time * 2.2 + w.id) * 0.045;
            batch.append(p.wildFoxCurled, wx, groundY, wz, yaw, 1.04, breath, 1.04);
          } else {
            const movingFox = Math.hypot(w.vx, w.vy) > 0.04;
            const foraging = w.state === 'forage_offering';
            const trot = movingFox ? Math.sin(time * 12.5 + w.id * 1.3) * 0.55 : 0;
            const hop = movingFox ? Math.abs(Math.sin(time * 12.5 + w.id * 1.3)) * 0.055 : 0;
            const tailWag = Math.sin(time * (foraging ? 7.5 : 4.2) + w.id) * (foraging ? 0.42 : 0.26);
            batch.append(p.wildFoxBody, wx, groundY + hop, wz, yaw);
            batch.appendArticulated(p.wildFoxTail, wx, groundY + hop, wz, yaw, 0, 0.24, -0.24, 0.14, tailWag);
            batch.appendArticulated(p.wildFoxLeg, wx, groundY + hop, wz, yaw, -0.08, 0.21, 0.14, trot, 0);
            batch.appendArticulated(p.wildFoxLeg, wx, groundY + hop, wz, yaw, 0.08, 0.21, 0.14, -trot, 0);
            batch.appendArticulated(p.wildFoxLeg, wx, groundY + hop, wz, yaw, -0.08, 0.21, -0.15, -trot, 0);
            batch.appendArticulated(p.wildFoxLeg, wx, groundY + hop, wz, yaw, 0.08, 0.21, -0.15, trot, 0);
          }
          break;
        }
      }
    }

    // ------------------------------------------------------------------
    // 4. EIGHT DISTINCT HALLOWEEN FOG-BEASTS
    // ------------------------------------------------------------------
    for (const e of snapshot.enemies.values()) {
      const wx = lerp(e.prevX, e.x, a);
      const wz = lerp(e.prevY, e.y, a);
      const groundY = sampler.sampleHeight(wx, wz, e.layer);
      const yaw = Math.atan2(e.facingX, e.facingY || 0.001);
      const floatOff = e.flying
        ? 0.65 + Math.sin(time * 4.5 + e.id) * 0.18
        : e.defId === 'fog_wisp'
          ? 0.22 + Math.sin(time * 5.2 + e.id) * 0.12
          : Math.abs(Math.sin(time * 8.5 + e.id)) * 0.08;

      const isEthereal = e.defId === 'fog_wisp' || e.defId === 'bog_wraith' || e.stealthed;
      const batch =
        e.layer === 1
          ? this.cavernOpaqueBatch
          : isEthereal
            ? this.surfaceEtherealBatch
            : this.surfaceOpaqueBatch;

      const hitBoost = e.hitFlash > 0 ? 1.8 : 0;
      const stealthDim = e.stealthed ? 0.42 : 1.0;
      const slowR = e.slowTimer > 0 ? 0.72 : 1.0;
      const slowG = e.slowTimer > 0 ? 1.08 : 1.0;
      const slowB = e.slowTimer > 0 ? 1.25 : 1.0;

      batch.append(
        p.enemyGeos[e.defId],
        wx,
        groundY + floatOff,
        wz,
        yaw,
        1,
        1,
        1,
        stealthDim * slowR,
        stealthDim * slowG,
        stealthDim * slowB,
        hitBoost,
      );

      // Rotating glowing sea-mist crown on Brine Leviathan Herald Boss!
      if (e.defId === 'brine_herald') {
        batch.append(
          p.bossCrownGeo,
          wx,
          groundY + floatOff + 2.38,
          wz,
          time * 1.45,
          1,
          1,
          1,
          1,
          1,
          1,
          hitBoost,
        );
      }

      // Crisp 3D overhead HP bar for damaged enemies + high-contrast angular threat diamond crest!
      const barY =
        groundY +
        floatOff +
        (e.defId === 'brine_herald' ? 3.1 : e.defId === 'hollow_shambler' ? 1.9 : 1.5);
      if (e.hp < e.maxHp && e.hp > 0) {
        const hpRatio = Math.max(0.05, Math.min(1, e.hp / e.maxHp));
        this.surfaceOpaqueBatch.append(p.hpBarBgGeo, wx, barY, wz, 0);
        const hr = isOkabeIto ? 0.84 : 1.0;
        const hg = isOkabeIto ? 0.37 : 1.0;
        const hb = isOkabeIto ? 0.0 : 1.0;
        this.surfaceOpaqueBatch.append(
          p.hpBarFillGeo,
          wx - (1 - hpRatio) * 0.38,
          barY,
          wz + 0.02,
          0,
          hpRatio,
          1,
          1,
          hr,
          hg,
          hb,
        );
      }
      if (showShapeMarkers || e.defId === 'brine_herald') {
        const markerY = barY + (e.hp < e.maxHp ? 0.28 : 0.18);
        const markerScale = e.defId === 'brine_herald' ? 1.35 : highContrast ? 1.1 : 0.88;
        const tr = isOkabeIto ? 0.84 : 1.0;
        const tg = isOkabeIto ? 0.37 : 0.28;
        const tb = isOkabeIto ? 0.0 : 0.42;
        this.surfaceOpaqueBatch.append(
          p.threatDiamondGeo,
          wx,
          markerY,
          wz,
          reducedMotion ? 0 : time * 2.2,
          markerScale,
          markerScale,
          markerScale,
          tr,
          tg,
          tb,
        );
      }
    }

    // ------------------------------------------------------------------
    // 5. PROJECTILES (Glowing candle bolts, flaming pumpkins, Sparks!)
    // ------------------------------------------------------------------
    for (const proj of snapshot.projectiles.values()) {
      const wx = lerp(proj.prevX, proj.x, a);
      const wz = lerp(proj.prevY, proj.y, a);
      const groundY = sampler.sampleHeight(wx, wz, proj.layer);
      const yaw = Math.atan2(proj.targetX - proj.x, proj.targetY - proj.y);
      cssHexToLinearRgb(proj.color || '#ffb84d', SCRATCH_RGB);

      if (proj.kind === 'cannon') {
        this.surfaceOpaqueBatch.append(p.projPumpkinGeo, wx, groundY + 1.05, wz, time * 8);
      } else if (proj.kind === 'brine_boulder') {
        this.surfaceOpaqueBatch.append(p.dropStoneGeo, wx, groundY + 0.9, wz, time * 5, 1.8, 1.8, 1.8, 0.55, 0.85, 0.9);
      } else if (proj.kind === 'lantern' || proj.kind === 'spark') {
        this.surfaceEtherealBatch.append(
          p.projBoltGeo,
          wx,
          groundY + 0.95,
          wz,
          yaw,
          1.15,
          1.15,
          1.35,
          SCRATCH_RGB[0],
          SCRATCH_RGB[1],
          SCRATCH_RGB[2],
          0.5,
        );
      } else {
        this.surfaceEtherealBatch.append(
          p.projOrbGeo,
          wx,
          groundY + 0.95,
          wz,
          0,
          1,
          1,
          1,
          SCRATCH_RGB[0],
          SCRATCH_RGB[1],
          SCRATCH_RGB[2],
          0.4,
        );
      }
    }

    // ------------------------------------------------------------------
    // 6. FLOATING COLLECTIBLE DROPS (Embers, Timber, Stone, Witchstone)
    // ------------------------------------------------------------------
    for (const d of snapshot.drops.values()) {
      const groundY = sampler.sampleHeight(d.x, d.y, d.layer);
      const bob = 0.42 + Math.sin(time * 3.8 + d.id) * 0.1;
      const spin = time * 1.9 + d.id;
      const batch = d.layer === 1 ? this.cavernOpaqueBatch : this.surfaceOpaqueBatch;
      const geo =
        d.witchstone > 0
          ? p.dropWitchGeo
          : d.timber > 0
            ? p.dropTimberGeo
            : d.stone > 0
              ? p.dropStoneGeo
              : p.dropEmberGeo;
      batch.append(geo, d.x, groundY + bob, d.y, spin);
    }

    this.surfaceOpaqueBatch.commit();
    this.surfaceEtherealBatch.commit();
    this.cavernOpaqueBatch.commit();
  }

  dispose(): void {
    this.surfaceOpaqueBatch?.mesh.parent?.remove(this.surfaceOpaqueBatch.mesh);
    this.surfaceEtherealBatch?.mesh.parent?.remove(this.surfaceEtherealBatch.mesh);
    this.cavernOpaqueBatch?.mesh.parent?.remove(this.cavernOpaqueBatch.mesh);

    this.surfaceOpaqueBatch?.dispose();
    this.surfaceEtherealBatch?.dispose();
    this.cavernOpaqueBatch?.dispose();

    this.surfaceOpaqueMat?.dispose();
    this.surfaceEtherealMat?.dispose();
    this.cavernOpaqueMat?.dispose();

    if (this.parts) {
      const p = this.parts;
      p.villagerTorso.dispose();
      p.villagerStormCloak.dispose();
      p.villagerHead.dispose();
      p.villagerHair.dispose();
      p.villagerLimb.dispose();
      for (const g of Object.values(p.jobHats)) g.dispose();
      for (const g of Object.values(p.jobTools)) g.dispose();
      p.waterBucketGeo.dispose();
      p.bucketDropMarkerGeo.dispose();
      p.friendlyHaloDotGeo.dispose();
      p.petCatBody.dispose();
      p.petCatTail.dispose();
      p.petRavenBody.dispose();
      p.petWingRight.dispose();
      p.petWingLeft.dispose();
      p.petToadBody.dispose();
      p.petPupBody.dispose();
      p.petFoxBody.dispose();
      p.petFoxTail.dispose();
      p.petBatBody.dispose();
      p.petBatWingRight.dispose();
      p.petBatWingLeft.dispose();
      p.deerBody.dispose();
      p.deerHeadStag.dispose();
      p.deerHeadDoe.dispose();
      p.deerLeg.dispose();
      p.birdCrowBody.dispose();
      p.birdCrowWingRight.dispose();
      p.birdCrowWingLeft.dispose();
      p.birdOwlBody.dispose();
      p.birdOwlWingRight.dispose();
      p.birdOwlWingLeft.dispose();
      p.crabGeo.dispose();
      p.fishGeo.dispose();
      p.caveBatBody.dispose();
      p.caveBatWingRight.dispose();
      p.caveBatWingLeft.dispose();
      p.wildFoxBody.dispose();
      p.wildFoxLeg.dispose();
      p.wildFoxTail.dispose();
      p.wildFoxCurled.dispose();
      for (const g of Object.values(p.enemyGeos)) g.dispose();
      p.bossCrownGeo.dispose();
      p.threatDiamondGeo.dispose();
      p.hpBarBgGeo.dispose();
      p.hpBarFillGeo.dispose();
      p.projOrbGeo.dispose();
      p.projPumpkinGeo.dispose();
      p.projBoltGeo.dispose();
      p.dropEmberGeo.dispose();
      p.dropTimberGeo.dispose();
      p.dropStoneGeo.dispose();
      p.dropWitchGeo.dispose();
    }

    this.parts = null;
    this.ctx = null;
  }
}
