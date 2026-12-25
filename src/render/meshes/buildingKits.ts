import * as THREE from 'three';
import type {
  BuildingId,
  CropId,
  ShrineId,
  WildlifeOfferingResourceId,
} from '../../core/types.ts';
import { GeometryBuilder, STORY_COLORS } from './geometryKit.ts';

/**
 * Helper to add a warm glowing mullioned window panel onto a wall face.
 */
function addGlowingWindow(
  b: GeometryBuilder,
  cx: number,
  cy: number,
  cz: number,
  w: number,
  h: number,
  rotY: number,
  glowColor: number = STORY_COLORS.hearthAmber,
  emissive = 2.1,
): void {
  // Dark timber frame
  b.addBox(cx, cy, cz, w + 0.08, h + 0.08, 0.06, STORY_COLORS.timberDark, { rotY });
  // Glowing glass pane slightly proud of frame
  const sinY = Math.sin(rotY);
  const cosY = Math.cos(rotY);
  b.addBox(cx + sinY * 0.025, cy, cz + cosY * 0.025, w, h, 0.04, glowColor, {
    rotY,
    emissive,
  });
  // Mullion cross
  b.addBox(cx + sinY * 0.045, cy, cz + cosY * 0.045, 0.03, h, 0.025, STORY_COLORS.timberDark, {
    rotY,
  });
  b.addBox(cx + sinY * 0.045, cy, cz + cosY * 0.045, w, 0.03, 0.025, STORY_COLORS.timberDark, {
    rotY,
  });
}

/**
 * Helper to add a hanging or mounted glowing storybook lantern.
 */
function addLantern(
  b: GeometryBuilder,
  cx: number,
  cy: number,
  cz: number,
  scale = 1,
  coreColor: number = STORY_COLORS.hearthCore,
  emissive = 2.4,
): void {
  b.addCone(cx, cy + 0.14 * scale, cz, 0.11 * scale, 0.09 * scale, 6, STORY_COLORS.ironDark);
  b.addCylinder(
    cx,
    cy + 0.03 * scale,
    cz,
    0.075 * scale,
    0.065 * scale,
    0.15 * scale,
    6,
    coreColor,
    { emissive },
  );
  b.addCylinder(
    cx,
    cy - 0.06 * scale,
    cz,
    0.08 * scale,
    0.06 * scale,
    0.04 * scale,
    6,
    STORY_COLORS.ironDark,
  );
}

/**
 * Builds unmistakable storybook 3D BufferGeometry for ALL 33 BuildingIds across upgrade levels.
 * Base rests at y = 0, centered horizontally around (0, 0).
 */
export function buildBuildingGeometry(defId: BuildingId, level = 1): THREE.BufferGeometry {
  const b = new GeometryBuilder();
  const lvl = Math.max(1, Math.min(4, Math.floor(level)));

  switch (defId) {
    case 'cabin_hearth': {
      // 3x3 Hero Crooked Cabin Hearth (visibly expands across Tiers 1 -> 4!)
      // Stone foundation plinth
      b.addBox(0, 0.16, -0.05, 2.38, 0.32, 2.08, STORY_COLORS.stoneMid, {
        topScaleX: 0.96,
        topScaleZ: 0.96,
      });
      // Main crooked timber cabin body (tall enough so front windows shine clearly!)
      b.addBox(0, 0.92, -0.15, 2.16, 1.24, 1.66, STORY_COLORS.timberWarm, {
        topScaleX: 1.04,
        topScaleZ: 1.03,
      });
      // Dark vertical timber corner beams & horizontal sill trim
      for (const sx of [-1.05, 1.05]) {
        for (const sz of [-0.95, 0.65]) {
          b.addBox(sx, 0.92, sz, 0.14, 1.26, 0.14, STORY_COLORS.timberDark);
        }
      }
      b.addBox(0, 1.52, 0.68, 2.24, 0.09, 0.08, STORY_COLORS.timberDark);
      // Steeply pitched storybook plum shingle roof + warm timber ridge beam (no stray roof patches!)
      b.addGableRoof(0, 2.12, -0.15, 2.6, 1.24, 2.06, STORY_COLORS.roofPlumMid, {
        crestColor: STORY_COLORS.roofPlumLight,
      });
      b.addBox(0, 2.74, -0.15, 0.14, 0.12, 2.12, STORY_COLORS.timberDark);
      // Warm glowing attic gable window peeking beneath the front eaves!
      addGlowingWindow(b, 0, 1.88, 0.89, 0.34, 0.32, 0, STORY_COLORS.hearthCore, 2.35);
      // Stone chimney rising above right roof slope (smoke emitter anchor!)
      b.addBox(0.84, 1.76, -0.58, 0.44, 2.48, 0.44, STORY_COLORS.stoneLight, {
        topScaleX: 0.88,
        topScaleZ: 0.88,
      });
      b.addBox(0.84, 3.04, -0.58, 0.52, 0.12, 0.52, STORY_COLORS.stoneDark);
      // Wide wooden front veranda deck (+Z) with cozy central entryway portico hood
      // (Leaves BOTH left & right front mullioned windows 100% open & glowing toward the camera!)
      b.addBox(0, 0.18, 1.04, 2.22, 0.2, 0.74, STORY_COLORS.timberLight);
      b.addBox(-0.48, 0.72, 1.26, 0.1, 0.96, 0.1, STORY_COLORS.timberDark);
      b.addBox(0.48, 0.72, 1.26, 0.1, 0.96, 0.1, STORY_COLORS.timberDark);
      b.addGableRoof(0, 1.38, 1.0, 1.18, 0.42, 0.76, STORY_COLORS.roofPlumDark, {
        crestColor: STORY_COLORS.roofPlumLight,
      });
      // Front oak door + wide unobstructed glowing amber mullioned windows (front & sides!)
      b.addBox(0, 0.68, 0.7, 0.46, 0.78, 0.08, STORY_COLORS.timberDark);
      b.addSphere(0.14, 0.66, 0.76, 0.04, 0.04, 0.04, 5, 4, STORY_COLORS.brassGold);
      addGlowingWindow(b, -0.74, 0.92, 0.7, 0.42, 0.44, 0, STORY_COLORS.hearthAmber, 2.35);
      addGlowingWindow(b, 0.74, 0.92, 0.7, 0.42, 0.44, 0, STORY_COLORS.hearthAmber, 2.35);
      addGlowingWindow(b, -1.1, 0.94, -0.15, 0.44, 0.42, -Math.PI * 0.5, STORY_COLORS.hearthAmber, 2.1);
      addGlowingWindow(b, 1.1, 0.94, -0.15, 0.44, 0.42, Math.PI * 0.5, STORY_COLORS.hearthAmber, 2.1);
      // Hanging portico lantern + Bramble's cozy orange porch cushion
      addLantern(b, 0.36, 1.04, 1.24, 1.0, STORY_COLORS.hearthCore, 2.6);
      b.addCylinder(-0.74, 0.31, 1.08, 0.22, 0.24, 0.08, 7, STORY_COLORS.pumpkinBright);

      if (lvl >= 2) {
        // T2: Charming 3D roof dormer gable + veranda balustrade + second lantern
        b.addBox(-0.62, 2.02, 0.32, 0.58, 0.5, 0.54, STORY_COLORS.plasterCream);
        b.addGableRoof(-0.62, 2.42, 0.34, 0.74, 0.36, 0.66, STORY_COLORS.roofPlumLight);
        addGlowingWindow(b, -0.62, 2.02, 0.6, 0.28, 0.26, 0, STORY_COLORS.hearthCore, 2.4);
        b.addBox(-0.78, 0.48, 1.32, 0.56, 0.08, 0.06, STORY_COLORS.timberLight);
        b.addBox(0.78, 0.48, 1.32, 0.56, 0.08, 0.06, STORY_COLORS.timberLight);
        addLantern(b, -0.36, 1.04, 1.24, 1.0, STORY_COLORS.hearthCore, 2.6);
      }

      if (lvl >= 3) {
        // T3: Stone Wizard Turret on left corner + glowing lancet window + copper chimney cap
        b.addCylinder(-1.14, 1.18, -0.65, 0.46, 0.52, 2.36, 8, STORY_COLORS.stoneLight);
        b.addCone(-1.14, 2.86, -0.65, 0.64, 1.1, 8, STORY_COLORS.roofPlumDark, {
          crestColor: STORY_COLORS.roofPlumLight,
        });
        b.addBox(-1.14, 1.78, -0.18, 0.2, 0.42, 0.06, STORY_COLORS.hearthAmber, { emissive: 2.3 });
        b.addCone(0.84, 3.22, -0.58, 0.32, 0.28, 6, STORY_COLORS.copperWarm);
      }

      if (lvl >= 4) {
        // T4: Grand Hearth Sanctuary — right gable wing, golden crest finial & glowing lantern bollards
        b.addBox(1.2, 0.88, 0.25, 0.66, 1.14, 1.1, STORY_COLORS.plasterWarm);
        b.addGableRoof(1.2, 1.82, 0.25, 0.84, 0.78, 1.26, STORY_COLORS.roofCrimson, {
          rotY: Math.PI * 0.5,
        });
        addGlowingWindow(b, 1.54, 0.92, 0.25, 0.34, 0.36, Math.PI * 0.5, STORY_COLORS.hearthCore, 2.6);
        b.addCylinder(0, 2.9, -0.15, 0.04, 0.06, 0.45, 6, STORY_COLORS.brassGold);
        b.addSphere(0, 3.2, -0.15, 0.16, 0.16, 0.16, 8, 6, STORY_COLORS.hearthCore, {
          emissive: 2.9,
        });
        for (const bx of [-1.22, 1.22]) {
          b.addCylinder(bx, 0.32, 1.34, 0.08, 0.1, 0.64, 6, STORY_COLORS.stoneDark);
          addLantern(b, bx, 0.7, 1.34, 0.9, STORY_COLORS.hearthCore, 2.6);
        }
      }
      break;
    }

    case 'lumber_mill': {
      // 2x2 Unmistakable Open-Sided Timber Saw Canopy + Stacked Cut Pine Logs + Chopping Stump!
      // (Spinning saw-wheel attaches cleanly via InstancedMesh on +X side hub!)
      // Raised timber deck platform
      b.addBox(0, 0.12, 0, 1.82, 0.24, 1.76, STORY_COLORS.timberDark);
      // 4 stout corner support posts (open-sided so players see the saw bench!)
      for (const px of [-0.74, 0.52]) {
        for (const pz of [-0.68, 0.62]) {
          b.addBox(px, 0.74, pz, 0.13, 1.12, 0.13, STORY_COLORS.timberMid);
        }
      }
      // Pitched open timber roof canopy
      b.addGableRoof(-0.1, 1.56, -0.02, 1.72, 0.72, 1.66, STORY_COLORS.roofAmber, {
        crestColor: STORY_COLORS.timberLight,
      });
      // Saw bench & horizontal cut log on the carriage
      b.addBox(-0.12, 0.44, -0.04, 0.95, 0.38, 0.42, STORY_COLORS.timberMid);
      b.addCylinder(-0.12, 0.72, -0.04, 0.15, 0.15, 1.05, 7, STORY_COLORS.timberWarm, {
        rotZ: Math.PI * 0.5,
      });
      // Bright freshly sawn log end-grain circles!
      b.addCylinder(-0.65, 0.72, -0.04, 0.12, 0.12, 0.03, 7, STORY_COLORS.burlapStraw, {
        rotZ: Math.PI * 0.5,
      });
      // Axle housing box on right side (+X) for the spinning saw-wheel
      b.addBox(0.68, 0.56, 0.0, 0.24, 0.44, 0.36, STORY_COLORS.ironDark);
      // Stacked pyramid of cut pine logs in front-left!
      const logCoords: readonly [number, number][] = [
        [-0.58, 0.34],
        [-0.3, 0.34],
        [-0.02, 0.34],
        [-0.44, 0.54],
        [-0.16, 0.54],
        [-0.3, 0.73],
      ];
      for (const [lx, ly] of logCoords) {
        b.addCylinder(lx, ly, 0.64, 0.11, 0.11, 0.56, 6, STORY_COLORS.timberMid, {
          rotX: Math.PI * 0.5,
        });
        b.addCylinder(lx, ly, 0.93, 0.09, 0.09, 0.02, 6, STORY_COLORS.burlapStraw, {
          rotX: Math.PI * 0.5,
        });
      }
      // Chopping stump + axe on front-right
      b.addCylinder(0.56, 0.36, 0.68, 0.17, 0.21, 0.28, 7, STORY_COLORS.timberLight);
      b.addBox(0.58, 0.62, 0.68, 0.05, 0.34, 0.05, STORY_COLORS.timberDark, { rotZ: -0.35 });
      b.addBox(0.54, 0.54, 0.68, 0.16, 0.1, 0.04, STORY_COLORS.stoneLight, { rotZ: -0.35 });
      addLantern(b, -0.74, 1.05, 0.68, 0.85, STORY_COLORS.hearthAmber, 2.2);

      if (lvl >= 2) {
        // T2: Timber storage loft dormer + second warm lantern + brass saw guard
        b.addBox(-0.1, 1.62, -0.02, 0.72, 0.4, 0.72, STORY_COLORS.timberLight);
        b.addGableRoof(-0.1, 1.96, -0.02, 0.86, 0.32, 0.84, STORY_COLORS.roofPlumMid);
        addLantern(b, 0.54, 1.05, 0.68, 0.9, STORY_COLORS.hearthCore, 2.4);
      }
      break;
    }

    case 'farmstead_shed': {
      // 2x2 Red-Cedar Storybook Barn + Hanging Gourd Garlands (+ Glowing Glass Greenhouse at T2!)
      b.addBox(0, 0.1, 0, 1.82, 0.2, 1.76, STORY_COLORS.stoneDark);
      b.addBox(-0.15, 0.68, -0.08, 1.38, 1.0, 1.34, STORY_COLORS.timberCedar, {
        topScaleX: 1.03,
      });
      b.addGableRoof(-0.15, 1.56, -0.08, 1.66, 0.86, 1.56, STORY_COLORS.roofPlumDark, {
        crestColor: STORY_COLORS.roofPlumMid,
      });
      // Cream cross-braced barn doors
      b.addBox(-0.15, 0.58, 0.6, 0.68, 0.74, 0.06, STORY_COLORS.timberDark);
      b.addBox(-0.15, 0.58, 0.63, 0.62, 0.08, 0.04, STORY_COLORS.plasterCream, { rotZ: 0.62 });
      b.addBox(-0.15, 0.58, 0.63, 0.62, 0.08, 0.04, STORY_COLORS.plasterCream, { rotZ: -0.62 });
      // Warm glowing hayloft window
      addGlowingWindow(b, -0.15, 1.36, 0.62, 0.32, 0.28, 0, STORY_COLORS.hearthAmber, 2.1);
      // Hanging gourd garlands + pumpkin crates out front
      for (const gx of [-0.55, -0.15, 0.25]) {
        b.addSphere(gx, 1.12, 0.68, 0.08, 0.07, 0.08, 6, 5, STORY_COLORS.pumpkinBright, {
          emissive: 0.4,
        });
      }
      b.addBox(0.62, 0.32, 0.58, 0.38, 0.24, 0.34, STORY_COLORS.timberLight);
      b.addSphere(0.56, 0.5, 0.56, 0.13, 0.1, 0.13, 7, 5, STORY_COLORS.pumpkinBright);
      b.addSphere(0.72, 0.48, 0.62, 0.11, 0.09, 0.11, 7, 5, STORY_COLORS.pumpkinDeep);

      if (lvl >= 2) {
        // T2: Glowing Glass Conservatory Greenhouse Wing!
        b.addBox(0.7, 0.45, -0.15, 0.62, 0.68, 1.18, STORY_COLORS.glassGreenhouse, {
          emissive: 1.45,
        });
        b.addGableRoof(0.7, 0.98, -0.15, 0.68, 0.42, 1.22, STORY_COLORS.glassGreenhouse, {
          emissive: 1.55,
        });
        b.addBox(0.7, 0.2, -0.15, 0.66, 0.2, 1.24, STORY_COLORS.stoneMid);
      }
      break;
    }

    case 'cozy_cottage': {
      // 2x2 Crooked Timber & Plaster Cottage
      b.addBox(0, 0.1, 0, 1.66, 0.2, 1.56, STORY_COLORS.stoneMid);
      b.addBox(0, 0.65, 0, 1.42, 0.92, 1.28, STORY_COLORS.plasterWarm, {
        topScaleX: 1.07,
        topScaleZ: 1.05,
      });
      // Timber framing strips
      for (const tx of [-0.68, 0.68]) {
        b.addBox(tx, 0.65, 0.63, 0.1, 0.94, 0.08, STORY_COLORS.timberDark);
        b.addBox(tx, 0.65, -0.63, 0.1, 0.94, 0.08, STORY_COLORS.timberDark);
      }
      b.addGableRoof(0, 1.56, 0, 1.78, 0.96, 1.58, STORY_COLORS.roofPlumMid, {
        crestColor: STORY_COLORS.roofPlumLight,
      });
      // Quirky leaning stone chimney
      b.addBox(-0.46, 1.45, -0.42, 0.28, 1.55, 0.28, STORY_COLORS.stoneLight, { rotZ: 0.06 });
      // Door & warm glowing windows
      b.addBox(0.24, 0.52, 0.66, 0.34, 0.62, 0.06, STORY_COLORS.timberDark);
      addGlowingWindow(b, -0.34, 0.68, 0.66, 0.34, 0.34, 0, STORY_COLORS.hearthAmber, 2.1);
      addGlowingWindow(b, 0.72, 0.68, 0, 0.34, 0.32, Math.PI * 0.5, STORY_COLORS.hearthAmber, 1.9);
      addLantern(b, 0.54, 0.76, 0.74, 0.85, STORY_COLORS.hearthCore, 2.4);

      if (lvl >= 2) {
        b.addBox(-0.74, 0.6, 0.06, 0.36, 0.74, 0.72, STORY_COLORS.plasterCream);
        b.addGableRoof(-0.76, 1.14, 0.06, 0.48, 0.38, 0.82, STORY_COLORS.roofMoss, {
          rotY: Math.PI * 0.5,
        });
        addGlowingWindow(b, -0.93, 0.64, 0.06, 0.3, 0.28, -Math.PI * 0.5, STORY_COLORS.hearthCore, 2.3);
      }
      break;
    }

    case 'autumn_townhouse': {
      // 2x3 Tall Multi-Gable Storybook Residence
      b.addBox(0, 0.12, 0, 1.78, 0.24, 2.68, STORY_COLORS.stoneDark);
      // Stone lower story
      b.addBox(0, 0.64, 0, 1.58, 0.84, 2.44, STORY_COLORS.stoneMid);
      // Overhanging half-timber upper story
      b.addBox(0, 1.48, 0, 1.72, 0.86, 2.54, STORY_COLORS.plasterCream, {
        topScaleX: 1.04,
      });
      // Main long pitched roof + crossed front gable
      b.addGableRoof(0, 2.36, 0, 1.98, 0.96, 2.74, STORY_COLORS.roofCrimson, {
        crestColor: STORY_COLORS.roofAmber,
      });
      b.addGableRoof(0.18, 2.24, 0.45, 1.15, 0.82, 1.76, STORY_COLORS.roofPlumMid, {
        rotY: Math.PI * 0.5,
      });
      // Twin chimneys
      b.addBox(-0.55, 2.25, -0.85, 0.28, 1.5, 0.28, STORY_COLORS.stoneLight);
      b.addBox(-0.55, 2.25, 0.85, 0.28, 1.4, 0.28, STORY_COLORS.stoneLight);
      // Warm windows across both stories
      for (const wz of [-0.72, 0.0, 0.72]) {
        addGlowingWindow(b, 0.88, 1.48, wz, 0.32, 0.36, Math.PI * 0.5, STORY_COLORS.hearthAmber, 2.1);
        addGlowingWindow(b, -0.88, 1.48, wz, 0.32, 0.36, -Math.PI * 0.5, STORY_COLORS.hearthAmber, 2.0);
      }
      addGlowingWindow(b, 0, 1.48, 1.29, 0.44, 0.38, 0, STORY_COLORS.hearthCore, 2.3);
      b.addBox(0, 0.58, 1.24, 0.42, 0.72, 0.08, STORY_COLORS.timberDark);
      addLantern(b, 0.42, 0.82, 1.34, 0.9, STORY_COLORS.hearthCore, 2.5);
      if (lvl >= 2) {
        b.addCylinder(0, 2.98, 0, 0.04, 0.08, 0.52, 6, STORY_COLORS.brassGold);
        b.addSphere(0, 3.28, 0, 0.11, 0.11, 0.11, 6, 5, STORY_COLORS.hearthCore, { emissive: 2.5 });
      }
      break;
    }

    case 'pet_nook': {
      // 1x1 Cozy Miniature Companion Pavilion with Glowing Cushion Bed
      b.addCylinder(0, 0.08, 0, 0.46, 0.48, 0.16, 8, STORY_COLORS.timberLight);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
        b.addCylinder(Math.cos(a) * 0.34, 0.4, Math.sin(a) * 0.34, 0.04, 0.045, 0.56, 5, STORY_COLORS.timberDark);
      }
      b.addCone(0, 0.9, 0, 0.54, 0.48, 8, STORY_COLORS.roofMoss, {
        crestColor: STORY_COLORS.roofPlumLight,
      });
      // Cozy plush cushion inside + tiny glowing fairy orb
      b.addCylinder(0, 0.21, 0, 0.26, 0.28, 0.1, 8, STORY_COLORS.pumpkinBright);
      b.addSphere(0, 0.64, 0.26, 0.07, 0.07, 0.07, 6, 5, STORY_COLORS.hearthCore, { emissive: 2.4 });
      if (lvl >= 2) {
        b.addSphere(0, 1.2, 0, 0.09, 0.09, 0.09, 6, 5, STORY_COLORS.brassGold, { emissive: 1.8 });
      }
      break;
    }

    case 'masons_yard': {
      // 2x2 Stone Quarry Workshop + Wooden A-Frame Hoist Crane + Dressed Granite Slabs
      b.addBox(0, 0.1, 0, 1.84, 0.2, 1.78, STORY_COLORS.stoneDark);
      // Stone workshop back house
      b.addBox(-0.34, 0.64, -0.34, 1.02, 0.9, 0.96, STORY_COLORS.stoneMid);
      b.addGableRoof(-0.34, 1.38, -0.34, 1.24, 0.62, 1.16, STORY_COLORS.roofPlumDark);
      addGlowingWindow(b, -0.34, 0.68, 0.16, 0.3, 0.28, 0, STORY_COLORS.hearthAmber, 1.9);
      // Tall wooden A-frame hoist crane on right (+X)
      b.addBox(0.56, 0.85, -0.22, 0.11, 1.5, 0.11, STORY_COLORS.timberDark, { rotZ: -0.14 });
      b.addBox(0.56, 0.85, 0.44, 0.11, 1.5, 0.11, STORY_COLORS.timberDark, { rotZ: -0.14 });
      b.addBox(0.46, 1.56, 0.11, 0.14, 0.14, 0.92, STORY_COLORS.timberWarm);
      // Suspended cut granite block
      b.addCylinder(0.46, 1.15, 0.11, 0.02, 0.02, 0.68, 4, STORY_COLORS.ironMid);
      b.addBox(0.46, 0.72, 0.11, 0.38, 0.32, 0.36, STORY_COLORS.stoneLight);
      // Stacked stone blocks in front-left
      b.addBox(-0.48, 0.32, 0.56, 0.48, 0.24, 0.36, STORY_COLORS.stoneLight);
      b.addBox(-0.42, 0.54, 0.56, 0.34, 0.2, 0.28, STORY_COLORS.stoneMid);
      if (lvl >= 2) {
        // Glowing Witchstone refining crystal on workbench!
        b.addCrystal(0.1, 0.24, 0.62, 0.11, 0.42, STORY_COLORS.witchstoneGlow, {
          emissive: 2.6,
          rotZ: 0.15,
        });
      }
      break;
    }

    case 'tinkers_shed': {
      // 2x2 Clockwork Carpenter Shed with Oversized Brass Gear & Glowing Forge Bench
      b.addBox(0, 0.1, 0, 1.78, 0.2, 1.72, STORY_COLORS.stoneDark);
      b.addBox(0, 0.68, -0.12, 1.46, 0.98, 1.24, STORY_COLORS.timberWarm);
      b.addGableRoof(0, 1.54, -0.12, 1.74, 0.78, 1.52, STORY_COLORS.roofTeal, {
        crestColor: STORY_COLORS.brassDark,
      });
      // Brass rooftop cupola vent
      b.addCylinder(0.42, 1.85, -0.22, 0.16, 0.18, 0.54, 7, STORY_COLORS.copperWarm);
      b.addCone(0.42, 2.22, -0.22, 0.24, 0.22, 7, STORY_COLORS.brassGold);
      // Iconic oversized brass cogwheel mounted on front gable!
      b.addCylinder(0, 1.38, 0.54, 0.28, 0.28, 0.08, 8, STORY_COLORS.brassGold, {
        rotX: Math.PI * 0.5,
      });
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        b.addBox(Math.cos(a) * 0.31, 1.38 + Math.sin(a) * 0.31, 0.54, 0.08, 0.08, 0.09, STORY_COLORS.brassGold, {
          rotZ: a,
        });
      }
      // Open workbench & glowing brass coals out front
      b.addBox(-0.34, 0.42, 0.68, 0.62, 0.38, 0.32, STORY_COLORS.timberLight);
      b.addBox(0.42, 0.42, 0.68, 0.44, 0.36, 0.34, STORY_COLORS.stoneDark);
      b.addSphere(0.42, 0.62, 0.68, 0.15, 0.09, 0.13, 6, 5, STORY_COLORS.hearthAmber, {
        emissive: 2.3,
      });
      addGlowingWindow(b, -0.32, 0.76, 0.51, 0.34, 0.32, 0, STORY_COLORS.candleFlame, 2.0);
      if (lvl >= 2) {
        addLantern(b, 0.68, 0.92, 0.56, 0.95, STORY_COLORS.hearthCore, 2.5);
      }
      break;
    }

    case 'apothecary_hut': {
      // 2x2 Conical Witch-Hat Tower Hut + Bubbling Glowing Teal Cauldron
      b.addCylinder(0, 0.1, 0, 0.88, 0.92, 0.2, 8, STORY_COLORS.stoneDark);
      b.addCylinder(0, 0.72, -0.06, 0.72, 0.66, 1.08, 8, STORY_COLORS.plasterCream);
      // Steep crooked witch-hat conical roof!
      b.addCone(0, 1.88, -0.06, 1.06, 1.32, 8, STORY_COLORS.roofPlumDark, {
        crestColor: STORY_COLORS.witchstoneDeep,
        rotZ: 0.08,
      });
      // Glowing emerald-teal potion window
      addGlowingWindow(b, 0, 0.76, 0.62, 0.36, 0.38, 0, STORY_COLORS.crystalTeal, 2.2);
      // Bubbling iron cauldron on stone hearth pad out front
      b.addCylinder(0.56, 0.36, 0.56, 0.24, 0.2, 0.32, 8, STORY_COLORS.ironDark);
      b.addCylinder(0.56, 0.51, 0.56, 0.2, 0.2, 0.04, 8, STORY_COLORS.spectralMint, {
        emissive: 2.5,
      });
      b.addSphere(0.52, 0.62, 0.54, 0.06, 0.06, 0.06, 5, 4, STORY_COLORS.spectralMint, {
        emissive: 2.3,
      });
      // Herb drying rack
      b.addBox(-0.62, 0.52, 0.52, 0.32, 0.52, 0.18, STORY_COLORS.timberMid);
      b.addCone(-0.62, 0.54, 0.58, 0.1, 0.22, 5, STORY_COLORS.fernGreen, { rotX: Math.PI });
      if (lvl >= 2) {
        b.addSphere(0.08, 2.56, -0.06, 0.13, 0.13, 0.13, 6, 5, STORY_COLORS.witchstoneGlow, {
          emissive: 2.6,
        });
      }
      break;
    }

    case 'lantern_workshop': {
      // 2x2 Ornate Brass & Glass Lanternsmith Workshop with Glowing Cupola
      b.addBox(0, 0.1, 0, 1.78, 0.2, 1.74, STORY_COLORS.stoneDark);
      b.addBox(0, 0.68, -0.08, 1.44, 0.98, 1.32, STORY_COLORS.timberDark);
      b.addGableRoof(0, 1.48, -0.08, 1.72, 0.72, 1.56, STORY_COLORS.roofTeal);
      // Glowing rooftop brass lantern cupola!
      b.addCylinder(0, 1.98, -0.08, 0.28, 0.3, 0.44, 6, STORY_COLORS.hearthCore, { emissive: 2.6 });
      b.addCone(0, 2.34, -0.08, 0.42, 0.34, 6, STORY_COLORS.brassGold);
      // Hanging sample lantern rack out front
      b.addBox(0, 1.02, 0.72, 1.36, 0.08, 0.08, STORY_COLORS.ironDark);
      b.addBox(-0.64, 0.56, 0.72, 0.08, 0.92, 0.08, STORY_COLORS.ironDark);
      b.addBox(0.64, 0.56, 0.72, 0.08, 0.92, 0.08, STORY_COLORS.ironDark);
      addLantern(b, -0.34, 0.82, 0.72, 0.95, STORY_COLORS.hearthAmber, 2.5);
      addLantern(b, 0.0, 0.8, 0.72, 1.05, STORY_COLORS.crystalTeal, 2.6);
      addLantern(b, 0.34, 0.82, 0.72, 0.95, STORY_COLORS.witchstoneGlow, 2.5);
      addGlowingWindow(b, -0.44, 0.68, 0.59, 0.34, 0.36, 0, STORY_COLORS.hearthAmber, 2.2);
      addGlowingWindow(b, 0.44, 0.68, 0.59, 0.34, 0.36, 0, STORY_COLORS.crystalTeal, 2.2);
      if (lvl >= 2) {
        b.addCrystal(0, 2.56, -0.08, 0.1, 0.32, STORY_COLORS.crystalTeal, { emissive: 2.8 });
      }
      break;
    }

    case 'hearth_bakery': {
      // 3x2 Wide Twin-Gable Timber Bakery & Tavern Inn + Glowing Brick Oven + Patio String Lights!
      b.addBox(0, 0.12, 0, 2.76, 0.24, 1.82, STORY_COLORS.stoneMid);
      // Left tavern hall + right bakery hall
      b.addBox(-0.56, 0.74, -0.1, 1.48, 1.06, 1.38, STORY_COLORS.plasterWarm);
      b.addBox(0.66, 0.68, -0.1, 1.08, 0.94, 1.32, STORY_COLORS.timberWarm);
      // Twin pitched gables
      b.addGableRoof(-0.56, 1.72, -0.1, 1.76, 0.96, 1.62, STORY_COLORS.roofCrimson, {
        crestColor: STORY_COLORS.roofAmber,
      });
      b.addGableRoof(0.66, 1.56, -0.1, 1.32, 0.82, 1.54, STORY_COLORS.roofPlumMid);
      // Giant brick dome bake-oven & smoking chimney on right!
      b.addSphere(1.16, 0.62, -0.22, 0.42, 0.4, 0.42, 8, 6, STORY_COLORS.timberCedar);
      b.addBox(1.18, 0.52, 0.16, 0.28, 0.26, 0.08, STORY_COLORS.hearthCore, { emissive: 2.7 });
      b.addBox(0.92, 1.65, -0.45, 0.36, 2.1, 0.36, STORY_COLORS.stoneLight);
      // Warm tavern windows & double door
      b.addBox(-0.56, 0.6, 0.61, 0.48, 0.76, 0.08, STORY_COLORS.timberDark);
      addGlowingWindow(b, -1.02, 0.78, 0.61, 0.34, 0.36, 0, STORY_COLORS.hearthAmber, 2.3);
      addGlowingWindow(b, -0.08, 0.78, 0.61, 0.34, 0.36, 0, STORY_COLORS.hearthAmber, 2.3);
      addGlowingWindow(b, 0.62, 0.76, 0.58, 0.42, 0.36, 0, STORY_COLORS.hearthCore, 2.3);
      // Patio string-light posts & outdoor cider table
      for (const px of [-1.22, 0.12, 1.18]) {
        b.addCylinder(px, 0.62, 0.84, 0.04, 0.05, 1.04, 5, STORY_COLORS.timberDark);
        addLantern(b, px, 1.14, 0.84, 0.82, STORY_COLORS.hearthCore, 2.5);
      }
      // String light garland glowing orbs
      for (let i = 0; i < 6; i++) {
        const lx = -1.02 + i * 0.4;
        const sag = Math.sin(((i + 0.5) / 6) * Math.PI) * 0.12;
        b.addSphere(lx, 1.12 - sag, 0.84, 0.06, 0.06, 0.06, 5, 4, STORY_COLORS.candleFlame, {
          emissive: 2.4,
        });
      }
      // Outdoor cider table + barrel
      b.addCylinder(-0.62, 0.42, 0.82, 0.26, 0.24, 0.06, 7, STORY_COLORS.timberLight);
      b.addCylinder(-0.62, 0.28, 0.82, 0.06, 0.08, 0.26, 5, STORY_COLORS.timberDark);
      b.addCylinder(0.44, 0.36, 0.8, 0.16, 0.18, 0.32, 7, STORY_COLORS.timberMid);
      if (lvl >= 2) {
        b.addBox(-0.56, 2.26, -0.1, 0.56, 0.32, 0.56, STORY_COLORS.brassGold);
        addLantern(b, -0.56, 2.52, -0.1, 1.1, STORY_COLORS.hearthCore, 2.8);
      }
      break;
    }

    case 'watchpost': {
      // 2x2 Constable Stone-and-Timber Watchtower with Balcony & Blue-Gold Patrol Beacon
      b.addBox(0, 0.14, 0, 1.66, 0.28, 1.66, STORY_COLORS.stoneDark);
      b.addBox(0, 0.92, 0, 1.18, 1.32, 1.18, STORY_COLORS.stoneMid, {
        topScaleX: 0.92,
        topScaleZ: 0.92,
      });
      // Timber lookout balcony + crenellations
      b.addBox(0, 1.68, 0, 1.48, 0.28, 1.48, STORY_COLORS.timberWarm);
      for (const sx of [-0.66, 0.66]) {
        for (const sz of [-0.66, 0.66]) {
          b.addBox(sx, 2.08, sz, 0.12, 0.68, 0.12, STORY_COLORS.timberDark);
        }
      }
      b.addCone(0, 2.74, 0, 1.12, 0.78, 4, STORY_COLORS.roofTeal, { rotY: Math.PI * 0.25 });
      // Bright constable patrol lantern suspended inside lookout
      addLantern(b, 0, 2.04, 0, 1.25, STORY_COLORS.hearthCore, 2.7);
      // Constable shield plaque on front wall
      b.addBox(0, 1.05, 0.61, 0.34, 0.42, 0.08, STORY_COLORS.roofTeal);
      b.addBox(0, 1.05, 0.65, 0.12, 0.26, 0.05, STORY_COLORS.brassGold);
      if (lvl >= 2) {
        b.addSphere(0, 3.2, 0, 0.14, 0.14, 0.14, 6, 5, STORY_COLORS.candleFlame, { emissive: 2.7 });
      }
      break;
    }

    case 'hearth_beacon': {
      // 1x1 Stepped Stone Pedestal + Wrought-Iron Brazier Overflowing with Blazing Hearth Fire
      b.addCylinder(0, 0.12, 0, 0.42, 0.48, 0.24, 6, STORY_COLORS.stoneDark);
      b.addCylinder(0, 0.58, 0, 0.22, 0.32, 0.72, 6, STORY_COLORS.stoneMid);
      // Wrought-iron brazier cup
      b.addCylinder(0, 1.02, 0, 0.34, 0.18, 0.24, 8, STORY_COLORS.ironDark);
      // Blazing HDR fire core + outer tongues
      b.addCone(0, 1.38, 0, 0.24, 0.56, 6, STORY_COLORS.hearthCore, {
        emissive: lvl >= 2 ? 3.0 : 2.6,
        sway: 0.12,
      });
      b.addCone(0.08, 1.28, 0.06, 0.16, 0.36, 5, STORY_COLORS.hearthAmber, {
        emissive: 2.4,
        sway: 0.16,
      });
      b.addCone(-0.08, 1.26, -0.05, 0.15, 0.34, 5, STORY_COLORS.pumpkinBright, {
        emissive: 2.2,
        sway: 0.16,
      });
      if (lvl >= 2) {
        // Ornate brass ward hoop around brazier
        b.addCylinder(0, 1.12, 0, 0.39, 0.39, 0.07, 8, STORY_COLORS.brassGold);
      }
      break;
    }

    case 'lantern_spire': {
      // 1x1 Tall Wrought-Iron & Basalt Gothic Prism Spire with Floating Witchstone Core
      b.addCylinder(0, 0.14, 0, 0.42, 0.48, 0.28, 6, STORY_COLORS.basaltMid);
      b.addCylinder(0, 0.96, 0, 0.18, 0.32, 1.4, 6, STORY_COLORS.basaltDark);
      // 4 gothic iron ribs curving up around prism
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        b.addBox(Math.cos(a) * 0.24, 1.98, Math.sin(a) * 0.24, 0.06, 0.72, 0.06, STORY_COLORS.ironDark);
      }
      // Blazing floating Witchstone / Sunbeam prism core
      b.addCrystal(0, 1.72, 0, 0.19, 0.58, STORY_COLORS.witchstoneGlow, {
        emissive: lvl >= 2 ? 3.0 : 2.7,
      });
      b.addCone(0, 2.6, 0, 0.34, 0.56, 6, STORY_COLORS.ironDark);
      b.addSphere(0, 2.94, 0, 0.09, 0.09, 0.09, 6, 5, STORY_COLORS.hearthCore, { emissive: 2.7 });
      break;
    }

    case 'candle_turret': {
      // 1x1 Turned Stone Pedestal + Brass Brazier Dish + 3 Chunky Wax Candles with HDR Flames
      b.addCylinder(0, 0.12, 0, 0.4, 0.46, 0.24, 7, STORY_COLORS.stoneDark);
      b.addCylinder(0, 0.52, 0, 0.24, 0.32, 0.58, 7, STORY_COLORS.stoneMid);
      b.addCylinder(0, 0.86, 0, 0.38, 0.24, 0.14, 8, STORY_COLORS.brassGold);
      // 3 chunky cream wax candles at varied heights
      const candles: readonly [number, number, number, number][] = [
        [0, 0, 0.44, 0.11],
        [-0.14, 0.1, 0.32, 0.085],
        [0.14, -0.09, 0.36, 0.09],
      ];
      for (const [cx, cz, ch, cr] of candles) {
        b.addCylinder(cx, 0.92 + ch * 0.5, cz, cr, cr * 1.08, ch, 6, STORY_COLORS.fabricCream);
        b.addCone(cx, 0.92 + ch + 0.11, cz, cr * 0.75, 0.24, 5, STORY_COLORS.candleFlame, {
          emissive: lvl >= 2 ? 2.9 : 2.5,
          sway: 0.1,
        });
      }
      break;
    }

    case 'jack_o_cannon': {
      // 1x1 Timber Mortar Carriage + Iron Wheels + Grinning Glowing Carved Jack-o'-Cannon!
      // Timber carriage base + wheels
      b.addBox(0, 0.24, 0, 0.58, 0.2, 0.74, STORY_COLORS.timberMid);
      b.addCylinder(-0.34, 0.22, 0.08, 0.2, 0.2, 0.08, 8, STORY_COLORS.ironDark, {
        rotZ: Math.PI * 0.5,
      });
      b.addCylinder(0.34, 0.22, 0.08, 0.2, 0.2, 0.08, 8, STORY_COLORS.ironDark, {
        rotZ: Math.PI * 0.5,
      });
      // Angled carved pumpkin mortar barrel with brass bands!
      b.addSphere(0, 0.64, -0.04, 0.34, 0.3, 0.34, 9, 7, STORY_COLORS.pumpkinBright);
      b.addCylinder(0, 0.84, 0.12, 0.22, 0.26, 0.44, 8, STORY_COLORS.ironDark, {
        rotX: 0.65,
      });
      b.addCylinder(0, 0.95, 0.2, 0.25, 0.25, 0.07, 8, STORY_COLORS.brassGold, {
        rotX: 0.65,
      });
      // Glowing molten pumpkin muzzle core!
      b.addSphere(0, 0.98, 0.22, 0.15, 0.15, 0.15, 6, 5, STORY_COLORS.hearthCore, {
        emissive: lvl >= 2 ? 3.0 : 2.5,
      });
      break;
    }

    case 'bramble_snare': {
      // 1x1 Low Walkable Thorny Briar Trap (y <= 0.34m so villagers step right across)
      b.addCylinder(0, 0.04, 0, 0.44, 0.46, 0.08, 8, STORY_COLORS.brambleDark);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        b.addBox(Math.cos(a) * 0.24, 0.12, Math.sin(a) * 0.24, 0.34, 0.07, 0.08, STORY_COLORS.brambleVine, {
          rotY: a + 0.5,
          rotZ: 0.28,
          sway: 0.12,
        });
        b.addCone(Math.cos(a) * 0.3, 0.22, Math.sin(a) * 0.3, 0.05, 0.16, 4, STORY_COLORS.witchstoneGlow, {
          emissive: lvl >= 2 ? 2.1 : 1.4,
        });
      }
      break;
    }

    case 'salt_bell_ward': {
      // 1x1 Arched Coastal Timber-and-Stone Belfry (center open for swinging bronze bell!)
      b.addBox(0, 0.12, 0, 0.88, 0.24, 0.88, STORY_COLORS.stoneMid);
      // Left & right belfry pillars
      b.addBox(-0.32, 0.86, 0, 0.14, 1.32, 0.24, STORY_COLORS.timberDark);
      b.addBox(0.32, 0.86, 0, 0.14, 1.32, 0.24, STORY_COLORS.timberDark);
      // Crossbeam & pitched coastal shingle belfry roof
      b.addBox(0, 1.52, 0, 0.88, 0.14, 0.34, STORY_COLORS.timberWarm);
      b.addGableRoof(0, 1.88, 0, 1.06, 0.58, 0.72, STORY_COLORS.roofTeal);
      // Glowing sea-salt crystal runes at pillar bases
      b.addCrystal(-0.32, 0.24, 0.18, 0.07, 0.24, STORY_COLORS.crystalTeal, { emissive: 2.2 });
      b.addCrystal(0.32, 0.24, 0.18, 0.07, 0.24, STORY_COLORS.crystalTeal, { emissive: 2.2 });
      if (lvl >= 2) {
        b.addSphere(0, 2.22, 0, 0.1, 0.1, 0.1, 6, 5, STORY_COLORS.spectralMint, { emissive: 2.6 });
      }
      break;
    }

    case 'briar_wall': {
      // 1x1 Sturdy Fence Post + Briar Hedge Base (auto-tiling rails appended dynamically via wallMask!)
      b.addBox(0, 0.16, 0, 0.44, 0.32, 0.44, STORY_COLORS.stoneMid);
      b.addBox(0, 0.54, 0, 0.22, 0.74, 0.22, lvl >= 2 ? STORY_COLORS.ironDark : STORY_COLORS.timberDark);
      b.addSphere(0, 0.96, 0, 0.12, 0.14, 0.12, 6, 5, lvl >= 2 ? STORY_COLORS.brassGold : STORY_COLORS.timberLight);
      b.addSphere(0.18, 0.22, 0.16, 0.16, 0.14, 0.15, 6, 5, STORY_COLORS.brambleVine);
      b.addSphere(-0.16, 0.2, -0.14, 0.14, 0.13, 0.14, 6, 5, STORY_COLORS.brambleDark);
      break;
    }

    case 'cobble_path': {
      // 1x1 Clustered Organic Cobblestone Flagstones
      const stones: readonly [number, number, number, number, number][] = [
        [-0.22, -0.18, 0.34, 0.28, STORY_COLORS.cobbleLight],
        [0.2, -0.2, 0.32, 0.26, STORY_COLORS.cobbleDark],
        [-0.2, 0.2, 0.3, 0.32, STORY_COLORS.cobbleDark],
        [0.2, 0.18, 0.36, 0.3, STORY_COLORS.cobbleLight],
        [0.0, 0.0, 0.24, 0.22, STORY_COLORS.stoneLight],
      ];
      for (const [sx, sz, w, d, col] of stones) {
        b.addBox(sx, 0.035, sz, w, 0.07, d, col, { topScaleX: 0.88, topScaleZ: 0.88 });
      }
      break;
    }

    case 'pumpkin_lamp': {
      // 1x1 Wrought-Iron Shepherd's-Hook Streetlamp + Glowing Carved Jack-o'-Lantern
      b.addCylinder(0, 0.08, 0, 0.2, 0.26, 0.16, 6, STORY_COLORS.stoneDark);
      b.addCylinder(0, 0.74, 0, 0.045, 0.06, 1.24, 6, STORY_COLORS.ironDark);
      // Curved shepherd's hook arm
      b.addBox(0.14, 1.34, 0, 0.34, 0.055, 0.055, STORY_COLORS.ironDark);
      b.addCylinder(0.28, 1.22, 0, 0.02, 0.02, 0.2, 4, STORY_COLORS.ironDark);
      // Glowing Jack-o'-Lantern bulb!
      b.addSphere(0.28, 1.04, 0, 0.16, 0.14, 0.16, 8, 6, STORY_COLORS.pumpkinBright, {
        emissive: lvl >= 2 ? 2.8 : 2.3,
      });
      b.addCone(0.28, 1.2, 0, 0.05, 0.09, 5, STORY_COLORS.fernGreen);
      break;
    }

    case 'autumn_bench': {
      // 1x1 Carved Timber Park Bench + Cozy Mini Pumpkin
      b.addBox(0, 0.28, 0, 0.78, 0.08, 0.34, STORY_COLORS.timberWarm);
      b.addBox(0, 0.52, -0.14, 0.78, 0.24, 0.07, STORY_COLORS.timberLight, { rotX: -0.15 });
      for (const lx of [-0.32, 0.32]) {
        b.addBox(lx, 0.14, 0, 0.08, 0.28, 0.32, STORY_COLORS.ironDark);
        b.addBox(lx, 0.36, 0, 0.06, 0.16, 0.34, STORY_COLORS.ironDark);
      }
      b.addSphere(0.24, 0.39, 0.02, 0.09, 0.075, 0.09, 6, 5, STORY_COLORS.pumpkinBright);
      break;
    }

    case 'festival_banner': {
      // 1x1 Tall Festive Pole + Wind-Fluttering Autumn Pennant + Warm Top Lantern
      b.addCylinder(0, 0.08, 0, 0.18, 0.22, 0.16, 6, STORY_COLORS.stoneMid);
      b.addCylinder(0, 0.96, 0, 0.045, 0.055, 1.72, 6, STORY_COLORS.timberDark);
      b.addBox(0.22, 1.62, 0, 0.46, 0.05, 0.05, STORY_COLORS.brassGold);
      // Fluttering crimson/gold pennant cloth with GPU wind sway!
      b.addBox(0.24, 1.24, 0, 0.36, 0.72, 0.03, STORY_COLORS.roofCrimson, {
        sway: 0.45,
        swayBase: 0.05,
        crestColor: STORY_COLORS.festivalGold,
      });
      b.addBox(0.24, 1.32, 0.02, 0.16, 0.16, 0.02, STORY_COLORS.festivalGold, {
        emissive: 1.5,
        sway: 0.32,
      });
      addLantern(b, 0, 1.9, 0, 0.9, STORY_COLORS.hearthCore, 2.4);
      break;
    }

    case 'grand_lighthouse': {
      // 3x3 Soaring Grand Harbor Lighthouse + Keeper's Cottage + Blazing Lantern Gallery!
      // Wide coastal stone foundation bastion
      b.addCylinder(0, 0.22, 0, 1.32, 1.44, 0.44, 10, STORY_COLORS.stoneDark);
      // Banded tapering lighthouse tower (whitewash cream + crimson bands!)
      b.addCylinder(0, 1.15, -0.1, 0.76, 0.92, 1.45, 10, STORY_COLORS.plasterCream);
      b.addCylinder(0, 2.38, -0.1, 0.64, 0.76, 1.02, 10, STORY_COLORS.roofCrimson);
      b.addCylinder(0, 3.42, -0.1, 0.54, 0.64, 1.08, 10, STORY_COLORS.plasterCream);
      b.addCylinder(0, 4.25, -0.1, 0.5, 0.54, 0.62, 10, STORY_COLORS.roofCrimson);
      // Iron gallery deck & railings
      b.addCylinder(0, 4.62, -0.1, 0.78, 0.64, 0.16, 10, STORY_COLORS.ironDark);
      // Blazing HDR Fresnel Lantern Room!
      b.addCylinder(0, 5.1, -0.1, 0.46, 0.46, 0.82, 10, STORY_COLORS.hearthCore, {
        emissive: 3.1,
      });
      // Copper dome & brass lightning spire
      b.addCone(0, 5.82, -0.1, 0.58, 0.64, 10, STORY_COLORS.roofTeal);
      b.addCylinder(0, 6.26, -0.1, 0.03, 0.05, 0.4, 6, STORY_COLORS.brassGold);
      b.addSphere(0, 6.5, -0.1, 0.12, 0.12, 0.12, 6, 5, STORY_COLORS.hearthCore, { emissive: 2.9 });
      // Cozy stone keeper's cottage nestled at tower base (+Z)
      b.addBox(0, 0.76, 0.82, 1.18, 0.78, 0.78, STORY_COLORS.plasterWarm);
      b.addGableRoof(0, 1.38, 0.82, 1.36, 0.54, 0.92, STORY_COLORS.roofPlumDark);
      addGlowingWindow(b, 0, 0.78, 1.22, 0.34, 0.3, 0, STORY_COLORS.hearthAmber, 2.3);
      break;
    }

    case 'timber_bridge': {
      // 1x1 NEW Rev 4 Arched Timber Footbridge spanning freshwater streams!
      // Stone bank abutments
      b.addBox(-0.46, 0.06, 0, 0.18, 0.28, 0.92, STORY_COLORS.stoneMid);
      b.addBox(0.46, 0.06, 0, 0.18, 0.28, 0.92, STORY_COLORS.stoneMid);
      // Arched plank deck (5 gently cambered timber planks!)
      for (let i = -2; i <= 2; i++) {
        const px = i * 0.2;
        const archY = 0.26 - i * i * 0.025;
        b.addBox(px, archY, 0, 0.18, 0.09, 0.88, i % 2 === 0 ? STORY_COLORS.timberWarm : STORY_COLORS.timberLight, {
          rotZ: -i * 0.11,
        });
      }
      // Side timber handrail posts & arched rails
      for (const rz of [-0.42, 0.42]) {
        for (const px of [-0.4, 0, 0.4]) {
          const baseY = px === 0 ? 0.26 : 0.16;
          b.addBox(px, baseY + 0.24, rz, 0.07, 0.48, 0.07, STORY_COLORS.timberDark);
        }
        b.addBox(0, 0.64, rz, 0.88, 0.06, 0.06, STORY_COLORS.timberLight);
      }
      // Tiny warm bridge lantern peg on one post
      b.addSphere(0, 0.78, 0.42, 0.07, 0.07, 0.07, 5, 4, STORY_COLORS.hearthAmber, {
        emissive: 2.2,
      });
      break;
    }

    case 'weathervane_windmill': {
      // 2x2 NEW Rev 4 Tapered Stone-and-Plaster Windmill Tower!
      // (Spinning 4-blade wooden sail rotor attaches cleanly on +Z rotor hub!)
      b.addCylinder(0, 0.14, 0, 0.86, 0.94, 0.28, 8, STORY_COLORS.stoneDark);
      // Tapered stone base + cream plaster upper mill shaft
      b.addCylinder(0, 0.72, 0, 0.68, 0.82, 0.92, 8, STORY_COLORS.stoneMid);
      b.addCylinder(0, 1.66, 0, 0.5, 0.68, 1.02, 8, STORY_COLORS.plasterCream);
      // Shingled cap dome + brass weathervane finial
      b.addCone(0, 2.48, 0, 0.66, 0.68, 8, STORY_COLORS.roofPlumMid, {
        crestColor: STORY_COLORS.roofPlumLight,
      });
      b.addCylinder(0, 2.94, 0, 0.03, 0.04, 0.34, 5, STORY_COLORS.brassGold);
      b.addBox(0.14, 3.06, 0, 0.36, 0.06, 0.03, STORY_COLORS.brassGold);
      // Rotor drive hub protruding toward +Z
      b.addCylinder(0, 2.02, 0.58, 0.12, 0.14, 0.28, 6, STORY_COLORS.timberDark, {
        rotX: Math.PI * 0.5,
      });
      // Mill door & warm glowing windows
      b.addBox(0, 0.56, 0.78, 0.38, 0.64, 0.08, STORY_COLORS.timberDark);
      addGlowingWindow(b, -0.66, 1.38, 0, 0.3, 0.32, -Math.PI * 0.5, STORY_COLORS.hearthAmber, 2.2);
      addGlowingWindow(b, 0.66, 1.38, 0, 0.3, 0.32, Math.PI * 0.5, STORY_COLORS.hearthAmber, 2.2);
      if (lvl >= 2) {
        addLantern(b, 0.44, 0.88, 0.82, 0.95, STORY_COLORS.hearthCore, 2.5);
      }
      break;
    }

    case 'cavern_lantern': {
      // 1x1 NEW Rev 4 Layer-1 Subterranean Crystal Sconce Pillar
      b.addCylinder(0, 0.12, 0, 0.36, 0.44, 0.24, 6, STORY_COLORS.basaltDark);
      b.addCylinder(0, 0.62, 0, 0.18, 0.28, 0.82, 6, STORY_COLORS.basaltMid);
      // Brass filigree cage framing radiant crystal core
      b.addCylinder(0, 1.06, 0, 0.28, 0.22, 0.1, 6, STORY_COLORS.brassGold);
      b.addCrystal(0, 1.1, 0, 0.18, 0.58, STORY_COLORS.crystalTeal, {
        emissive: lvl >= 2 ? 3.0 : 2.7,
      });
      b.addCrystal(0.12, 1.08, 0.08, 0.09, 0.34, STORY_COLORS.hearthCore, {
        emissive: 2.5,
        rotZ: -0.25,
      });
      b.addCrystal(-0.11, 1.08, -0.06, 0.09, 0.32, STORY_COLORS.witchstoneGlow, {
        emissive: 2.5,
        rotZ: 0.24,
      });
      break;
    }

    case 'glowcap_bed': {
      // 2x2 NEW Rev 4 Layer-1 Subterranean Terraced Mushroom Planter Bed!
      // Stone-rimmed planter walls + dark moist mycelium bed
      b.addBox(0, 0.18, 0, 1.8, 0.36, 1.8, STORY_COLORS.basaltMid);
      b.addBox(0, 0.34, 0, 1.56, 0.1, 1.56, STORY_COLORS.soilWet);
      // Corner timber lantern posts
      for (const sx of [-0.82, 0.82]) {
        for (const sz of [-0.82, 0.82]) {
          b.addBox(sx, 0.44, sz, 0.12, 0.52, 0.12, STORY_COLORS.timberDark);
        }
      }
      // Lush bioluminescent Glowcap Mushroom clusters thriving inside the bed!
      const shrooms: readonly [number, number, number, number, number][] = [
        [-0.36, -0.32, 0.58, 0.32, STORY_COLORS.glowcapTeal],
        [0.34, -0.22, 0.68, 0.36, STORY_COLORS.glowcapTeal],
        [-0.22, 0.34, 0.52, 0.28, STORY_COLORS.glowcapAmber],
        [0.32, 0.36, 0.44, 0.24, STORY_COLORS.glowcapTeal],
        [0.02, 0.02, 0.78, 0.4, lvl >= 2 ? STORY_COLORS.glowcapAmber : STORY_COLORS.glowcapTeal],
      ];
      for (const [mx, mz, mh, mr, capCol] of shrooms) {
        b.addCylinder(mx, 0.38 + mh * 0.4, mz, mr * 0.24, mr * 0.34, mh * 0.8, 6, STORY_COLORS.glowcapStem, {
          sway: 0.08,
        });
        b.addSphere(mx, 0.38 + mh * 0.82, mz, mr, mr * 0.55, mr, 8, 5, capCol, {
          emissive: 2.2,
          sway: 0.12,
        });
      }
      break;
    }

    // ── REV 5.0 LIVING-WORLD SANDBOX PROP KITS (5 -> 33 TOTAL STRUCTURES!) ──

    case 'hearth_bonfire': {
      // 2x2 Circular Mossy River-Stone Hearth Ring + Stacked Autumn Timber Logs + Blazing HDR Amber-Gold Fire Core!
      // Packed warm earth hearth pad
      b.addCylinder(0, 0.04, 0, 0.88, 0.94, 0.08, 12, STORY_COLORS.soilDry);
      // Glowing charcoal & ash bed (HDR > 1.6!)
      b.addCylinder(0, 0.08, 0, 0.56, 0.6, 0.08, 10, STORY_COLORS.emberOrange, {
        emissive: 1.75,
      });
      // Circular ring of 10 beveled mossy river stones
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const rx = Math.cos(a) * 0.68;
        const rz = Math.sin(a) * 0.68;
        const col = i % 3 === 0 ? STORY_COLORS.mossStone : i % 2 === 0 ? STORY_COLORS.stoneLight : STORY_COLORS.stoneMid;
        b.addRoundedBox(rx, 0.17, rz, 0.34, 0.24 + (i % 2) * 0.05, 0.28, 0.075, col, {
          rotY: -a + 0.15,
          crestColor: i % 3 === 0 ? STORY_COLORS.mossBright : STORY_COLORS.stoneLight,
        });
        if (i % 3 === 1) {
          b.addSphere(rx * 1.04, 0.29, rz * 1.04, 0.11, 0.055, 0.1, 6, 4, STORY_COLORS.mossBright);
        }
      }
      // 6 criss-crossed autumn timber logs stacked cleanly into a campfire pyramid
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.25;
        const lx = Math.cos(a) * 0.22;
        const lz = Math.sin(a) * 0.22;
        b.addCylinder(
          lx,
          0.32,
          lz,
          0.075,
          0.095,
          0.74,
          6,
          i % 2 === 0 ? STORY_COLORS.timberWarm : STORY_COLORS.timberMid,
          {
            rotY: -a,
            rotZ: 0.68,
          },
        );
      }
      // Blazing HDR Amber-Gold Fire Core (emissive 2.1..2.85 for crisp selective Kawase Bloom!)
      b.addCone(0, 0.68, 0, 0.3, 0.92, 7, STORY_COLORS.fireCoreGold, {
        emissive: 2.85,
        sway: 0.14,
      });
      b.addCone(0.11, 0.56, 0.08, 0.22, 0.66, 6, STORY_COLORS.hearthAmber, {
        emissive: 2.4,
        rotZ: -0.14,
        sway: 0.2,
      });
      b.addCone(-0.12, 0.54, -0.07, 0.2, 0.62, 6, STORY_COLORS.pumpkinBright, {
        emissive: 2.25,
        rotZ: 0.16,
        sway: 0.2,
      });
      b.addCone(0.04, 0.48, -0.13, 0.18, 0.54, 5, STORY_COLORS.emberOrange, {
        emissive: 2.0,
        rotX: -0.15,
        sway: 0.22,
      });
      // Cozy rustic fireside log benches tucked neatly around the perimeter
      b.addCylinder(0, 0.16, 0.94, 0.13, 0.14, 0.82, 7, STORY_COLORS.timberLight, {
        rotZ: Math.PI * 0.5,
      });
      b.addCylinder(-0.92, 0.15, 0.06, 0.12, 0.13, 0.72, 7, STORY_COLORS.timberWarm, {
        rotX: Math.PI * 0.5,
        rotY: 0.14,
      });
      break;
    }

    case 'wind_chime_post': {
      // 1x1 Curved Timber Post + Mossy Stone Base + Suspension Crown (animated swaying golden-brass chimes attach at (0.24, 1.54, 0)!)
      b.addRoundedBox(0, 0.1, 0, 0.44, 0.2, 0.44, 0.06, STORY_COLORS.stoneMid, {
        crestColor: STORY_COLORS.mossBright,
      });
      b.addSphere(-0.12, 0.2, 0.12, 0.12, 0.06, 0.11, 6, 4, STORY_COLORS.mossBright);
      // Gracefully curved timber shepherd's-crook post (built from gently bent segments)
      b.addCylinder(-0.12, 0.54, 0, 0.075, 0.095, 0.78, 7, STORY_COLORS.timberMid, {
        rotZ: -0.06,
      });
      b.addCylinder(-0.07, 1.18, 0, 0.065, 0.078, 0.62, 7, STORY_COLORS.timberWarm, {
        rotZ: -0.22,
      });
      b.addCylinder(0.08, 1.56, 0, 0.055, 0.065, 0.44, 7, STORY_COLORS.timberLight, {
        rotZ: -0.95,
      });
      // Brass collar bands & carved wooden chime crown at (0.24, 1.58, 0)
      b.addCylinder(-0.1, 0.88, 0, 0.088, 0.088, 0.07, 7, STORY_COLORS.brassGold);
      b.addCylinder(0.24, 1.58, 0, 0.14, 0.16, 0.06, 8, STORY_COLORS.timberDark);
      b.addSphere(0.24, 1.66, 0, 0.065, 0.065, 0.065, 6, 5, STORY_COLORS.hearthAmber, {
        emissive: 1.9,
      });
      // Decorative fluttering autumn leaf ribbons tied near the crook
      b.addBlade(-0.06, 1.38, 0.05, 0.08, 0.2, 0.08, 0.4, STORY_COLORS.mapleCrimson, STORY_COLORS.mapleGold, 0.48);
      b.addBlade(-0.08, 1.32, -0.05, 0.07, 0.18, 0.07, 2.3, STORY_COLORS.mapleOrange, STORY_COLORS.mapleGold, 0.46);
      break;
    }

    case 'autumn_birdhouse': {
      // 1x1 Carved Miniature Gabled Timber Birdhouse on Leafy Mossy Post + Perch + Perched Songbird/Crow Silhouette!
      b.addRoundedBox(0, 0.09, 0, 0.42, 0.18, 0.42, 0.06, STORY_COLORS.stoneMid, {
        crestColor: STORY_COLORS.mossStone,
      });
      // Leafy mossy timber post
      b.addCylinder(0, 0.64, 0, 0.07, 0.09, 1.06, 7, STORY_COLORS.timberMid);
      // Clinging moss tufts & colorful autumn ivy leaves climbing the post
      b.addSphere(-0.09, 0.34, 0.05, 0.1, 0.08, 0.09, 6, 4, STORY_COLORS.mossBright, { sway: 0.08 });
      b.addSphere(0.08, 0.62, -0.04, 0.09, 0.08, 0.09, 6, 4, STORY_COLORS.mossBright, { sway: 0.12 });
      b.addSphere(0.07, 0.88, 0.07, 0.095, 0.07, 0.09, 6, 4, STORY_COLORS.mapleOrange, { sway: 0.16 });
      b.addSphere(-0.08, 0.96, -0.05, 0.085, 0.07, 0.085, 6, 4, STORY_COLORS.mapleGold, { sway: 0.18 });
      // Support bracket & beveled miniature birdhouse body
      b.addRoundedBox(0, 1.16, 0, 0.46, 0.07, 0.46, 0.025, STORY_COLORS.timberDark);
      b.addRoundedBox(0, 1.4, 0, 0.38, 0.42, 0.4, 0.035, STORY_COLORS.timberWarm, {
        crestColor: STORY_COLORS.timberLight,
      });
      // Steep storybook plum-cedar gabled roof + ridge beam
      b.addGableRoof(0, 1.76, 0, 0.56, 0.34, 0.54, STORY_COLORS.roofCrimson, {
        crestColor: STORY_COLORS.roofAmber,
      });
      b.addBox(0, 1.93, 0, 0.055, 0.05, 0.56, STORY_COLORS.timberDark);
      // Carved cream entrance rim + cozy dark interior nest hole + tiny wooden perch peg!
      b.addCylinder(0, 1.44, 0.205, 0.085, 0.085, 0.03, 8, STORY_COLORS.plasterCream, {
        rotX: Math.PI * 0.5,
      });
      b.addCylinder(0, 1.44, 0.218, 0.06, 0.06, 0.02, 8, 0x16101e, {
        rotX: Math.PI * 0.5,
        aoStrength: 0,
      });
      b.addCylinder(0, 1.29, 0.28, 0.022, 0.024, 0.18, 5, STORY_COLORS.timberLight, {
        rotX: Math.PI * 0.5,
      });
      // Tiny glowing hearth charm tucked under front eaves
      b.addSphere(0, 1.62, 0.25, 0.04, 0.04, 0.04, 5, 4, STORY_COLORS.hearthCore, { emissive: 1.9 });
      // Charming perched songbird / miniature crow silhouette resting cleanly on roof ridge & perch!
      b.addSphere(0.11, 2.02, 0.1, 0.07, 0.065, 0.11, 6, 5, STORY_COLORS.songbirdBlue);
      b.addSphere(0.11, 2.08, 0.19, 0.052, 0.052, 0.055, 6, 4, STORY_COLORS.songbirdBlue);
      b.addCone(0.11, 2.08, 0.26, 0.02, 0.065, 4, STORY_COLORS.brassGold, { rotX: Math.PI * 0.5 });
      b.addBox(0.11, 2.02, -0.04, 0.05, 0.022, 0.11, STORY_COLORS.crowBlack, { rotX: 0.32 });
      break;
    }

    case 'wishing_lantern_arch': {
      // 2x1 Sculpted Arched Storybook Timber Gate with Twin Glowing Hanging Paper Lanterns!
      // Twin beveled stone foundation plinths (centered on left/right so middle path is clear!)
      for (const sx of [-0.78, 0.78]) {
        b.addRoundedBox(sx, 0.14, 0, 0.38, 0.28, 0.42, 0.055, STORY_COLORS.stoneMid, {
          crestColor: STORY_COLORS.stoneLight,
        });
        // Stout upright timber gate pillar + decorative stone/brass band
        b.addRoundedBox(sx, 1.0, 0, 0.19, 1.54, 0.2, 0.03, STORY_COLORS.timberMid);
        b.addBox(sx, 1.62, 0, 0.23, 0.08, 0.24, STORY_COLORS.brassGold);
        // Diagonal timber knee-brace supporting the arch
        b.addBox(sx * 0.78, 1.52, 0, 0.34, 0.09, 0.12, STORY_COLORS.timberDark, {
          rotZ: sx < 0 ? 0.68 : -0.68,
        });
      }
      // Graceful curved segmented timber arch spanning between pillars
      b.addArch(0, 1.24, 0, 0.78, 0.14, 0.2, 8, STORY_COLORS.timberWarm);
      // Upper carved storybook lintel & curved gate canopy roof
      b.addRoundedBox(0, 1.94, 0, 2.06, 0.13, 0.32, 0.03, STORY_COLORS.timberDark);
      b.addGableRoof(0, 2.18, 0, 0.56, 0.38, 2.18, STORY_COLORS.roofPlumMid, {
        rotY: Math.PI * 0.5,
        crestColor: STORY_COLORS.roofPlumLight,
      });
      // Ornate curled ridge beam & brass sky-lantern finials
      b.addRoundedBox(0, 2.38, 0, 2.24, 0.08, 0.1, 0.025, STORY_COLORS.brassGold);
      b.addSphere(-1.12, 2.44, 0, 0.075, 0.075, 0.075, 6, 5, STORY_COLORS.hearthCore, { emissive: 2.1 });
      b.addSphere(1.12, 2.44, 0, 0.075, 0.075, 0.075, 6, 5, STORY_COLORS.hearthCore, { emissive: 2.1 });
      // Twin glowing hanging paper lanterns emitting soft golden HDR light (with gentle breeze sway!)
      for (const lx of [-0.54, 0.54]) {
        b.addCylinder(lx, 1.78, 0, 0.016, 0.016, 0.24, 4, STORY_COLORS.ironDark, { sway: 0.06 });
        b.addCylinder(lx, 1.65, 0, 0.09, 0.11, 0.04, 8, STORY_COLORS.timberDark, { sway: 0.1 });
        b.addSphere(lx, 1.5, 0, 0.16, 0.19, 0.16, 8, 6, STORY_COLORS.lanternPaperWarm, {
          emissive: 2.45,
          sway: 0.15,
        });
        b.addCylinder(lx, 1.33, 0, 0.1, 0.08, 0.04, 8, STORY_COLORS.timberDark, { sway: 0.16 });
        b.addCone(lx, 1.24, 0, 0.04, 0.14, 5, STORY_COLORS.roofCrimson, {
          rotX: Math.PI,
          sway: 0.24,
        });
      }
      break;
    }

    case 'stone_stepping_ford': {
      // 1x1 Rounded Mossy River Stepping Stones set organically across shallow stream water!
      // Arranged along X (-0.38..+0.38) so perpendicular stream orientation matches `timber_bridge` cleanly.
      const stones: readonly [number, number, number, number, number, number, number, number][] = [
        // [cx, cy, cz, sx, sy, sz, rotY, colorHex]
        [-0.36, 0.07, -0.1, 0.3, 0.18, 0.28, 0.24, STORY_COLORS.stoneMid],
        [-0.12, 0.09, 0.14, 0.32, 0.2, 0.3, -0.32, STORY_COLORS.stoneLight],
        [0.14, 0.09, -0.12, 0.34, 0.2, 0.28, 0.18, STORY_COLORS.mossStone],
        [0.37, 0.07, 0.09, 0.29, 0.18, 0.27, -0.22, STORY_COLORS.stoneMid],
        [0.01, 0.06, -0.34, 0.22, 0.15, 0.2, 0.45, STORY_COLORS.stoneDark],
      ];
      for (const [cx, cy, cz, sx, sy, sz, rotY, col] of stones) {
        b.addRoundedBox(cx, cy, cz, sx, sy, sz, 0.065, col, {
          rotY,
          crestColor: STORY_COLORS.stoneLight,
        });
      }
      // Subtle mossy caps & smooth river pebbles nestled between stepping stones
      b.addSphere(-0.34, 0.16, -0.16, 0.09, 0.035, 0.08, 6, 4, STORY_COLORS.mossBright);
      b.addSphere(0.16, 0.19, -0.17, 0.11, 0.04, 0.09, 6, 4, STORY_COLORS.mossBright);
      b.addSphere(-0.14, 0.19, 0.2, 0.08, 0.035, 0.075, 6, 4, STORY_COLORS.mossBright);
      b.addSphere(0.32, 0.15, 0.15, 0.07, 0.03, 0.065, 5, 4, STORY_COLORS.mossStone);
      b.addSphere(-0.24, 0.05, 0.3, 0.09, 0.055, 0.08, 5, 4, STORY_COLORS.cobbleDark);
      b.addSphere(0.26, 0.05, -0.28, 0.08, 0.05, 0.075, 5, 4, STORY_COLORS.cobbleLight);
      break;
    }
  }

  return b.build();
}

/**
 * Animated hanging golden-brass chime tubes & wooden maple-leaf wind catcher for `wind_chime_post`.
 * Pivot sits at (0, 0, 0); tubes hang downward (-Y) so X/Z rotation sways organically with live wind!
 */
export function buildWindChimeClusterGeometry(): THREE.BufferGeometry {
  const b = new GeometryBuilder();
  // Brass suspension hub & center striker cord
  b.addCylinder(0, -0.03, 0, 0.12, 0.12, 0.03, 8, STORY_COLORS.brassDark);
  // 5 graduated pentatonic golden-brass chime tubes arranged around ring
  const tubeLengths = [0.26, 0.32, 0.38, 0.34, 0.29] as const;
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const tx = Math.cos(a) * 0.095;
    const tz = Math.sin(a) * 0.095;
    const len = tubeLengths[i];
    b.addCylinder(tx, -0.05 - len * 0.5, tz, 0.022, 0.022, len, 6, STORY_COLORS.brassGold, {
      crestColor: STORY_COLORS.hearthCore,
    });
  }
  // Wooden striker disk + glowing crimson-gold maple wind-catcher sail underneath
  b.addCylinder(0, -0.26, 0, 0.052, 0.052, 0.025, 7, STORY_COLORS.timberWarm);
  b.addCylinder(0, -0.39, 0, 0.01, 0.01, 0.28, 4, STORY_COLORS.timberDark);
  b.addRoundedBox(0, -0.56, 0, 0.12, 0.15, 0.025, 0.01, STORY_COLORS.mapleOrange, {
    crestColor: STORY_COLORS.mapleGold,
    emissive: 0.45,
  });
  return b.build();
}

/**
 * Stylized low-poly ground offering props for active `WildlifeOffering` items
 * (mini glowing pumpkin, berry basket, or cinder apple resting cleanly on the ground at `offering.tx, offering.ty`).
 */
export function buildWildlifeOfferingGeometry(
  resourceId: WildlifeOfferingResourceId,
): THREE.BufferGeometry {
  const b = new GeometryBuilder();

  switch (resourceId) {
    case 'cinder_pumpkin': {
      // Mossy wooden offering saucer + mini glowing ribbed Cinder Pumpkin!
      b.addCylinder(0, 0.035, 0, 0.26, 0.28, 0.07, 8, STORY_COLORS.timberMid);
      b.addSphere(0, 0.18, 0, 0.2, 0.15, 0.2, 8, 6, STORY_COLORS.pumpkinBright, {
        emissive: 1.65,
      });
      b.addCone(0, 0.35, 0, 0.04, 0.1, 5, STORY_COLORS.fernGreen);
      b.addBlade(0.12, 0.07, 0.08, 0.08, 0.14, 0.06, 0.6, STORY_COLORS.fernGreen, STORY_COLORS.mapleGold, 0.12);
      break;
    }

    case 'wisp_berry': {
      // Woven wicker berry basket brimming with glowing turquoise-mint Wisp Berries!
      b.addCylinder(0, 0.12, 0, 0.23, 0.17, 0.22, 8, STORY_COLORS.burlapStraw);
      b.addCylinder(0, 0.23, 0, 0.24, 0.23, 0.04, 8, STORY_COLORS.timberWarm);
      b.addArch(0, 0.22, 0, 0.21, 0.032, 0.035, 6, STORY_COLORS.timberWarm);
      const berries: readonly [number, number, number][] = [
        [0, 0.26, 0],
        [-0.09, 0.24, 0.07],
        [0.09, 0.25, 0.06],
        [-0.06, 0.24, -0.09],
        [0.08, 0.24, -0.07],
        [0, 0.31, 0.02],
      ];
      for (const [bx, by, bz] of berries) {
        b.addSphere(bx, by, bz, 0.058, 0.058, 0.058, 6, 4, STORY_COLORS.wispBerry, {
          emissive: 2.0,
        });
      }
      break;
    }

    case 'cinder_apple': {
      // Beveled oak offering tray holding 3 gleaming scarlet Cinder Apples + autumn leaf garnish!
      b.addRoundedBox(0, 0.04, 0, 0.44, 0.08, 0.38, 0.025, STORY_COLORS.timberLight);
      const apples: readonly [number, number, number][] = [
        [-0.09, 0.16, 0.05],
        [0.1, 0.16, 0.04],
        [0, 0.17, -0.09],
      ];
      for (const [ax, ay, az] of apples) {
        b.addSphere(ax, ay, az, 0.095, 0.088, 0.095, 7, 5, STORY_COLORS.appleScarlet, {
          emissive: 1.5,
        });
        b.addCylinder(ax, ay + 0.095, az, 0.012, 0.014, 0.05, 4, STORY_COLORS.timberDark);
      }
      b.addBlade(0.14, 0.08, -0.08, 0.08, 0.14, 0.05, 2.2, STORY_COLORS.mapleOrange, STORY_COLORS.mapleGold, 0.1);
      break;
    }
  }

  return b.build();
}

/**
 * Auto-tiling connector rail segment for `briar_wall` (placed for each set N/E/S/W wallMask bit).
 */
export function buildWallConnectorGeometry(level = 1): THREE.BufferGeometry {
  const b = new GeometryBuilder();
  // Spans from center (0,0,0) to +Z (+0.52) so caller rotates by 0, PI/2, PI, -PI/2
  const railColor = level >= 2 ? STORY_COLORS.ironMid : STORY_COLORS.timberWarm;
  b.addBox(0, 0.18, 0.26, 0.24, 0.24, 0.52, STORY_COLORS.brambleVine);
  b.addBox(0, 0.44, 0.26, 0.1, 0.09, 0.54, railColor);
  b.addBox(0, 0.72, 0.26, 0.1, 0.09, 0.54, railColor);
  if (level >= 2) {
    b.addCone(0, 0.88, 0.26, 0.05, 0.18, 4, STORY_COLORS.brassGold);
  }
  return b.build();
}

/**
 * Cozy BatteredRuin state geometry (zero-death charred timbers + mossy stone rubble).
 */
export function buildBatteredRuinGeometry(width: number, height: number): THREE.BufferGeometry {
  const b = new GeometryBuilder();
  const sx = Math.max(0.85, width * 0.82);
  const sz = Math.max(0.85, height * 0.82);
  b.addBox(0, 0.12, 0, sx, 0.24, sz, STORY_COLORS.ruinAsh, { topScaleX: 0.9, topScaleZ: 0.9 });
  b.addBox(-sx * 0.24, 0.32, -sz * 0.18, sx * 0.36, 0.34, sz * 0.32, STORY_COLORS.stoneDark, {
    rotY: 0.22,
  });
  b.addBox(sx * 0.22, 0.28, sz * 0.16, sx * 0.32, 0.26, sz * 0.28, STORY_COLORS.stoneMid, {
    rotY: -0.35,
  });
  // Angled fallen roof timber beams
  b.addBox(-0.08, 0.42, 0.04, sx * 0.74, 0.1, 0.12, STORY_COLORS.timberDark, {
    rotZ: 0.28,
    rotY: 0.3,
  });
  b.addBox(0.14, 0.36, -0.1, sx * 0.56, 0.09, 0.1, STORY_COLORS.timberMid, {
    rotZ: -0.34,
    rotY: -0.45,
  });
  return b.build();
}

/**
 * Construction scaffolding frame shown while `constructionProgress < 1`.
 */
export function buildScaffoldingGeometry(width: number, height: number): THREE.BufferGeometry {
  const b = new GeometryBuilder();
  const hx = Math.max(0.4, width * 0.44);
  const hz = Math.max(0.4, height * 0.44);
  b.addBox(0, 0.08, 0, hx * 2.05, 0.16, hz * 2.05, STORY_COLORS.stoneMid);
  for (const sx of [-hx, hx]) {
    for (const sz of [-hz, hz]) {
      b.addBox(sx, 0.62, sz, 0.08, 1.18, 0.08, STORY_COLORS.timberLight);
    }
  }
  b.addBox(0, 0.66, hz, hx * 2.04, 0.08, 0.18, STORY_COLORS.timberWarm);
  b.addBox(0, 0.66, -hz, hx * 2.04, 0.08, 0.18, STORY_COLORS.timberWarm);
  b.addBox(0, 1.12, 0, hx * 2.0, 0.07, hz * 1.9, STORY_COLORS.burlapStraw);
  return b.build();
}

/**
 * Sculpted Basalt-and-Timber Cliff Cave Mouth Archway (oriented along `portal.facingAngle`).
 * Front opening faces `+Z`; caller rotates by `portal.facingAngle`!
 */
export function buildCavePortalArchwayGeometry(discovered: boolean): THREE.BufferGeometry {
  const b = new GeometryBuilder();
  // Heavy basalt cliff portal pillars & rock crown arch
  b.addBox(-0.88, 0.78, -0.1, 0.54, 1.56, 0.96, STORY_COLORS.basaltDark, { topScaleX: 0.88 });
  b.addBox(0.88, 0.78, -0.1, 0.54, 1.56, 0.96, STORY_COLORS.basaltDark, { topScaleX: 0.88 });
  b.addArch(0, 1.05, -0.05, 0.92, 0.44, 0.98, 7, STORY_COLORS.basaltMid);
  // Extra craggy shoulder boulders blending archway into mountainside
  b.addSphere(-1.18, 0.52, -0.25, 0.44, 0.52, 0.56, 6, 5, STORY_COLORS.basaltDark);
  b.addSphere(1.18, 0.48, -0.25, 0.46, 0.48, 0.54, 6, 5, STORY_COLORS.basaltMid);
  b.addSphere(0, 2.05, -0.22, 0.92, 0.34, 0.58, 7, 5, STORY_COLORS.stoneDark);
  // Stout timber mine-brace archway frame inside the basalt mouth
  b.addBox(-0.62, 0.72, 0.34, 0.14, 1.42, 0.16, STORY_COLORS.timberMid);
  b.addBox(0.62, 0.72, 0.34, 0.14, 1.42, 0.16, STORY_COLORS.timberMid);
  b.addBox(0, 1.46, 0.34, 1.46, 0.18, 0.2, STORY_COLORS.timberWarm);
  // Deep shadowed tunnel interior recess backing
  b.addBox(0, 0.72, -0.34, 1.18, 1.4, 0.24, 0x070812, { aoStrength: 0 });
  // Glowing teal-violet crystal bounce seams & hanging mine lantern!
  const glowStrength = discovered ? 2.6 : 1.7;
  b.addCrystal(-0.56, 0.16, 0.52, 0.12, 0.46, STORY_COLORS.crystalTeal, {
    emissive: glowStrength,
    rotZ: 0.22,
  });
  b.addCrystal(0.58, 0.16, 0.48, 0.11, 0.38, STORY_COLORS.witchstoneGlow, {
    emissive: glowStrength,
    rotZ: -0.24,
  });
  b.addCrystal(0.0, 1.38, -0.18, 0.1, 0.34, STORY_COLORS.crystalTeal, {
    emissive: glowStrength * 0.85,
    rotX: Math.PI,
  });
  addLantern(
    b,
    0.58,
    1.16,
    0.46,
    0.95,
    discovered ? STORY_COLORS.hearthCore : STORY_COLORS.crystalTeal,
    glowStrength,
  );
  return b.build();
}

/**
 * Builds distinct carved 3D monuments for ALL 9 Shrines (8 surface + deepheart_sanctum on Layer 1).
 */
export function buildShrineGeometry(shrineId: ShrineId, cleansed = true): THREE.BufferGeometry {
  const b = new GeometryBuilder();
  const glow = cleansed ? 2.6 : 1.3;
  const runeCol = cleansed ? STORY_COLORS.hearthCore : STORY_COLORS.witchstoneGlow;

  switch (shrineId) {
    case 'hollow_hearth_stump': {
      // Giant Ancient Hollowed Tree Stump with Glowing Amber-Sap Heartwood
      b.addCylinder(0, 0.52, 0, 0.62, 0.88, 1.04, 9, STORY_COLORS.timberDark);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        b.addBox(Math.cos(a) * 0.82, 0.18, Math.sin(a) * 0.82, 0.46, 0.28, 0.24, STORY_COLORS.timberMid, {
          rotY: -a,
          rotZ: 0.28,
        });
      }
      b.addCylinder(0, 1.05, 0, 0.48, 0.48, 0.08, 8, cleansed ? STORY_COLORS.hearthAmber : STORY_COLORS.witchstoneDeep, {
        emissive: glow,
      });
      b.addSphere(0, 1.24, 0, 0.22, 0.26, 0.22, 7, 5, runeCol, { emissive: glow });
      break;
    }

    case 'sun_gourd_shrine': {
      // Golden Harvest Scarecrow Pedestal Crowned with Radiant Sun-Gourd
      b.addCylinder(0, 0.16, 0, 0.72, 0.84, 0.32, 8, STORY_COLORS.stoneMid);
      b.addCylinder(0, 0.86, 0, 0.1, 0.14, 1.24, 6, STORY_COLORS.timberDark);
      b.addBox(0, 1.18, 0, 1.12, 0.1, 0.1, STORY_COLORS.timberWarm);
      // Giant carved Sun-Gourd head
      b.addSphere(0, 1.56, 0, 0.34, 0.28, 0.34, 9, 7, STORY_COLORS.pumpkinBright, {
        emissive: cleansed ? 2.4 : 1.1,
      });
      b.addCone(0, 1.98, 0, 0.44, 0.42, 7, STORY_COLORS.roofPlumDark, { rotZ: 0.12 });
      // Wheat sheaves around pedestal
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.4;
        b.addCylinder(Math.cos(a) * 0.48, 0.56, Math.sin(a) * 0.48, 0.14, 0.18, 0.52, 6, STORY_COLORS.burlapStraw);
      }
      break;
    }

    case 'forgotten_wishing_well': {
      // Mossy Peat-Stone Wishing Well + Shingled Canopy + Glowing Teal Water
      b.addCylinder(0, 0.38, 0, 0.68, 0.74, 0.76, 9, STORY_COLORS.stoneMid);
      b.addCylinder(0, 0.74, 0, 0.52, 0.52, 0.06, 8, STORY_COLORS.crystalTeal, {
        emissive: glow,
      });
      b.addBox(-0.56, 1.18, 0, 0.12, 0.96, 0.12, STORY_COLORS.timberDark);
      b.addBox(0.56, 1.18, 0, 0.12, 0.96, 0.12, STORY_COLORS.timberDark);
      b.addGableRoof(0, 1.88, 0, 1.48, 0.62, 1.06, STORY_COLORS.roofMoss);
      break;
    }

    case 'ancient_runed_waystone': {
      // Tall Carved Graveyard Obelisk Ringed by Standing Cairn Stones & Violet Runes
      b.addCylinder(0, 0.16, 0, 0.84, 0.94, 0.32, 8, STORY_COLORS.stoneDark);
      b.addBox(0, 1.24, 0, 0.56, 1.96, 0.46, STORY_COLORS.stoneMid, {
        topScaleX: 0.65,
        topScaleZ: 0.65,
      });
      b.addCone(0, 2.42, 0, 0.3, 0.44, 4, STORY_COLORS.stoneLight, { rotY: Math.PI * 0.25 });
      // Glowing vertical rune inlay
      b.addBox(0, 1.24, 0.22, 0.12, 1.18, 0.06, STORY_COLORS.moonbloomViolet, { emissive: glow });
      b.addBox(0, 1.24, -0.22, 0.12, 1.18, 0.06, STORY_COLORS.moonbloomViolet, { emissive: glow });
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
        b.addBox(Math.cos(a) * 0.78, 0.56, Math.sin(a) * 0.78, 0.2, 0.72, 0.18, STORY_COLORS.stoneDark, {
          rotY: a,
        });
      }
      break;
    }

    case 'cinder_press_arbor': {
      // Timber Orchard Cider Press Arbor + Crimson Apple Baskets
      b.addBox(0, 0.12, 0, 1.56, 0.24, 1.44, STORY_COLORS.stoneMid);
      for (const sx of [-0.62, 0.62]) {
        b.addBox(sx, 0.84, -0.48, 0.14, 1.32, 0.14, STORY_COLORS.timberMid);
        b.addBox(sx, 0.84, 0.48, 0.14, 1.32, 0.14, STORY_COLORS.timberMid);
      }
      b.addGableRoof(0, 1.72, 0, 1.68, 0.56, 1.36, STORY_COLORS.roofCrimson);
      // Central timber cider screw-press tub
      b.addCylinder(0, 0.56, 0, 0.34, 0.32, 0.64, 8, STORY_COLORS.timberLight);
      b.addCylinder(0, 1.06, 0, 0.06, 0.06, 0.68, 6, STORY_COLORS.brassGold);
      b.addSphere(0, 0.86, 0, 0.22, 0.14, 0.22, 7, 5, STORY_COLORS.appleScarlet, {
        emissive: cleansed ? 1.8 : 0.8,
      });
      break;
    }

    case 'witchstone_bell_tower': {
      // Highland Obsidian Basalt Belfry Arch + Giant Suspended Bronze/Witchstone Bell
      b.addBox(0, 0.18, 0, 1.48, 0.36, 1.32, STORY_COLORS.basaltDark);
      b.addBox(-0.48, 1.18, 0, 0.32, 1.78, 0.44, STORY_COLORS.basaltMid);
      b.addBox(0.48, 1.18, 0, 0.32, 1.78, 0.44, STORY_COLORS.basaltMid);
      b.addArch(0, 1.88, 0, 0.58, 0.32, 0.54, 6, STORY_COLORS.basaltMid);
      b.addGableRoof(0, 2.52, 0, 1.48, 0.64, 0.96, STORY_COLORS.roofPlumDark);
      // Suspended grand bell with glowing Witchstone band
      b.addCone(0, 1.48, 0, 0.32, 0.54, 8, STORY_COLORS.brassGold);
      b.addCylinder(0, 1.36, 0, 0.28, 0.3, 0.1, 8, STORY_COLORS.witchstoneGlow, { emissive: glow });
      break;
    }

    case 'old_ferry_pier': {
      // Weathered Timber Harbor Pier + Ferry Bell Arch + Glowing Harbor Beacon
      b.addBox(0, 0.24, 0, 1.68, 0.16, 1.54, STORY_COLORS.timberDrift);
      for (const sx of [-0.72, 0.72]) {
        for (const sz of [-0.64, 0.64]) {
          b.addCylinder(sx, 0.24, sz, 0.1, 0.11, 0.92, 6, STORY_COLORS.timberDark);
        }
      }
      b.addBox(-0.52, 1.0, -0.32, 0.12, 1.36, 0.12, STORY_COLORS.timberWarm);
      b.addBox(0.52, 1.0, -0.32, 0.12, 1.36, 0.12, STORY_COLORS.timberWarm);
      b.addBox(0, 1.66, -0.32, 1.24, 0.14, 0.18, STORY_COLORS.timberWarm);
      b.addCone(0, 1.36, -0.32, 0.18, 0.3, 7, STORY_COLORS.brassGold);
      addLantern(b, 0.68, 1.12, 0.58, 1.15, STORY_COLORS.hearthCore, glow);
      break;
    }

    case 'sunken_lighthouse_cape': {
      // Ancient Circular Stone Foundation Ring + Coastal Harbor Brazier
      b.addCylinder(0, 0.2, 0, 1.28, 1.4, 0.4, 10, STORY_COLORS.stoneDark);
      b.addCylinder(0, 0.46, 0, 0.96, 1.04, 0.24, 10, STORY_COLORS.stoneMid);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        b.addBox(Math.cos(a) * 1.08, 0.72, Math.sin(a) * 1.08, 0.24, 0.54, 0.24, STORY_COLORS.stoneLight, {
          rotY: a,
        });
      }
      b.addCylinder(0, 0.88, 0, 0.32, 0.22, 0.48, 8, STORY_COLORS.ironDark);
      b.addSphere(0, 1.28, 0, 0.28, 0.34, 0.28, 7, 5, STORY_COLORS.hearthCore, {
        emissive: glow,
      });
      break;
    }

    case 'deepheart_sanctum': {
      // LAYER 1 SUBTERRANEAN SHRINE: Carved Basalt Dais + Towering Crystalline Prism Monolith!
      b.addCylinder(0, 0.18, 0, 1.18, 1.34, 0.36, 8, STORY_COLORS.basaltDark);
      b.addCylinder(0, 0.44, 0, 0.84, 0.96, 0.22, 8, STORY_COLORS.basaltMid);
      // Glowing rune ring inlaid in floor dais
      b.addCylinder(0, 0.56, 0, 0.72, 0.72, 0.04, 8, STORY_COLORS.crystalTeal, {
        emissive: glow * 0.9,
      });
      // Towering central crystalline prism monolith + orbiting satellite shards!
      b.addCrystal(0, 0.74, 0, 0.34, 1.92, cleansed ? STORY_COLORS.crystalTeal : STORY_COLORS.witchstoneGlow, {
        emissive: cleansed ? 2.9 : 1.9,
      });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        b.addCrystal(
          Math.cos(a) * 0.86,
          0.34,
          Math.sin(a) * 0.86,
          0.14,
          0.74,
          i % 2 === 0 ? STORY_COLORS.witchstoneGlow : STORY_COLORS.crystalTeal,
          {
            emissive: glow * 0.95,
            rotY: a,
            rotZ: 0.22,
          },
        );
      }
      break;
    }
  }

  return b.build();
}

/**
 * Builds stylized 3D crops across 3 distinct growth stages (0 = sprout, 1 = growing, 2 = mature/harvestable).
 * Includes wind-sway (`aSway`) and selective HDR harvest glow (`aEmissive`) at stage 2!
 */
export function buildCropGeometry(cropId: CropId, stage: number): THREE.BufferGeometry {
  const b = new GeometryBuilder();
  const s = Math.max(0, Math.min(2, Math.floor(stage)));

  // Raised dark loamy furrow soil mound at base
  b.addBox(0, 0.045, 0, 0.78, 0.09, 0.78, STORY_COLORS.soilDry, {
    topScaleX: 0.88,
    topScaleZ: 0.88,
  });

  if (s === 0) {
    // Stage 0: Fresh tender sprouts
    const leafCol =
      cropId === 'glowcap_mushroom'
        ? STORY_COLORS.glowcapTeal
        : cropId === 'frostleaf_mint'
          ? STORY_COLORS.frostMint
          : STORY_COLORS.mossBright;
    const em = cropId === 'glowcap_mushroom' ? 1.5 : 0;
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.3;
      b.addBlade(Math.cos(a) * 0.14, 0.08, Math.sin(a) * 0.14, 0.09, 0.22, 0.07, a, STORY_COLORS.fernGreen, leafCol, 0.22, em);
    }
    return b.build();
  }

  const mature = s >= 2;
  const scale = mature ? 1.0 : 0.66;

  switch (cropId) {
    case 'cinder_pumpkin': {
      // Leafy vines + plump ribbed orange Cinder Pumpkin (gleams warmly when ripe!)
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.4;
        b.addBlade(0, 0.08, 0, 0.16, 0.28 * scale, 0.18 * scale, a, STORY_COLORS.fernGreen, STORY_COLORS.mossBright, 0.24);
      }
      b.addSphere(0, 0.09 + 0.18 * scale, 0, 0.28 * scale, 0.21 * scale, 0.28 * scale, 8, 6, STORY_COLORS.pumpkinBright, {
        emissive: mature ? 1.25 : 0,
      });
      b.addCone(0, 0.09 + 0.42 * scale, 0, 0.05 * scale, 0.12 * scale, 5, STORY_COLORS.fernGreen);
      break;
    }

    case 'wisp_berry': {
      // Lush bush studded with glowing teal Wisp Berries
      b.addSphere(0, 0.26 * scale + 0.06, 0, 0.3 * scale, 0.24 * scale, 0.3 * scale, 7, 5, STORY_COLORS.pineBright, {
        sway: 0.16,
      });
      if (mature) {
        const pts: readonly [number, number, number][] = [
          [-0.16, 0.36, 0.16],
          [0.16, 0.34, 0.14],
          [0, 0.44, -0.14],
          [-0.12, 0.26, -0.16],
          [0.18, 0.28, -0.06],
        ];
        for (const [bx, by, bz] of pts) {
          b.addSphere(bx, by, bz, 0.065, 0.065, 0.065, 5, 4, STORY_COLORS.wispBerry, {
            emissive: 1.9,
          });
        }
      }
      break;
    }

    case 'bone_turnip': {
      // Pale ivory bulb peeking from loam + crisp leafy greens
      b.addSphere(0, 0.14 * scale + 0.05, 0, 0.2 * scale, 0.18 * scale, 0.2 * scale, 7, 5, STORY_COLORS.turnipCream, {
        emissive: mature ? 0.35 : 0,
      });
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        b.addBlade(0, 0.22 * scale + 0.06, 0, 0.11, 0.34 * scale, 0.14, a, STORY_COLORS.fernGreen, STORY_COLORS.turnipLeaf, 0.28);
      }
      break;
    }

    case 'moonbloom': {
      // Graceful tall nocturnal flower with glowing silver-violet chalice petals
      b.addCylinder(0, 0.26 * scale + 0.06, 0, 0.035, 0.045, 0.46 * scale, 5, STORY_COLORS.fernGreen, {
        sway: 0.24,
      });
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        b.addBlade(0, 0.44 * scale + 0.06, 0, 0.12 * scale, 0.22 * scale, 0.15 * scale, a, STORY_COLORS.witchstoneDeep, STORY_COLORS.moonbloomViolet, 0.32, mature ? 2.1 : 0.7);
      }
      if (mature) {
        b.addSphere(0, 0.54, 0, 0.09, 0.09, 0.09, 6, 5, STORY_COLORS.hearthCore, { emissive: 2.3 });
      }
      break;
    }

    case 'cinder_apple': {
      // Miniature perennial orchard sapling laden with glowing scarlet Cinder Apples!
      b.addCylinder(0, 0.28 * scale + 0.05, 0, 0.06 * scale, 0.09 * scale, 0.46 * scale, 6, STORY_COLORS.timberMid);
      b.addSphere(0, 0.62 * scale + 0.06, 0, 0.34 * scale, 0.3 * scale, 0.34 * scale, 7, 5, STORY_COLORS.mapleOrange, {
        sway: 0.22,
        crestColor: STORY_COLORS.mapleGold,
      });
      if (mature) {
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2 + 0.5;
          b.addSphere(Math.cos(a) * 0.26, 0.62, Math.sin(a) * 0.26, 0.075, 0.075, 0.075, 5, 4, STORY_COLORS.appleScarlet, {
            emissive: 1.4,
          });
        }
      }
      break;
    }

    case 'salt_lavender': {
      // Fragrant swaying coastal stalks with luminous sea-blue flower spikes
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const ox = Math.cos(a) * 0.16;
        const oz = Math.sin(a) * 0.16;
        b.addBlade(ox, 0.08, oz, 0.08, 0.48 * scale, 0.12, a, STORY_COLORS.reedSage, STORY_COLORS.lavenderBlue, 0.34, mature ? 1.5 : 0.3);
      }
      break;
    }

    case 'glowcap_mushroom': {
      // Bioluminescent turquoise-amber subterranean Glowcap Shrooms!
      const caps: readonly [number, number, number, number][] = [
        [0, 0, 0.48 * scale, 0.24 * scale],
        [-0.18, 0.14, 0.32 * scale, 0.15 * scale],
        [0.16, -0.12, 0.36 * scale, 0.17 * scale],
      ];
      for (const [mx, mz, mh, mr] of caps) {
        b.addCylinder(mx, 0.08 + mh * 0.45, mz, mr * 0.26, mr * 0.36, mh * 0.9, 6, STORY_COLORS.glowcapStem, {
          sway: 0.08,
        });
        b.addSphere(mx, 0.08 + mh * 0.88, mz, mr, mr * 0.52, mr, 7, 5, STORY_COLORS.glowcapTeal, {
          emissive: mature ? 2.4 : 1.3,
          sway: 0.1,
        });
      }
      break;
    }

    case 'frostleaf_mint': {
      // Shimmering silver-cyan highland Frostleaf Mint rosettes!
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        b.addBlade(
          Math.cos(a) * 0.08,
          0.08,
          Math.sin(a) * 0.08,
          0.14 * scale,
          0.38 * scale,
          0.16 * scale,
          a,
          STORY_COLORS.reedSage,
          STORY_COLORS.frostMint,
          0.26,
          mature ? 1.8 : 0.6,
        );
      }
      if (mature) {
        b.addCrystal(0, 0.18, 0, 0.07, 0.24, STORY_COLORS.frostMint, { emissive: 2.1 });
      }
      break;
    }
  }

  return b.build();
}

/**
 * Animated prop geometries for spinning Lumber Mill saw-wheels, Windmill 4-blade rotors,
 * swinging Salt-Bell clappers, pulsing Shrine Light Pillars, and Lighthouse Beam Cone.
 */
export function buildSawWheelGeometry(): THREE.BufferGeometry {
  const b = new GeometryBuilder();
  // Spins around X axis (mounted on +X side of Lumber Mill!)
  b.addCylinder(0, 0, 0, 0.42, 0.42, 0.08, 10, STORY_COLORS.timberWarm, { rotZ: Math.PI * 0.5 });
  b.addCylinder(0, 0, 0, 0.14, 0.14, 0.14, 6, STORY_COLORS.ironDark, { rotZ: Math.PI * 0.5 });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    b.addBox(0, Math.cos(a) * 0.45, Math.sin(a) * 0.45, 0.12, 0.1, 0.08, STORY_COLORS.timberLight, {
      rotX: -a,
    });
  }
  return b.build();
}

export function buildWindmillBladesGeometry(): THREE.BufferGeometry {
  const b = new GeometryBuilder();
  // Spins around Z axis (mounted on +Z rotor hub of Weathervane Windmill!)
  b.addCylinder(0, 0, 0, 0.14, 0.14, 0.16, 6, STORY_COLORS.brassGold, { rotX: Math.PI * 0.5 });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    // Main wooden spar arm
    b.addBox(c * 0.62, s * 0.62, 0, 1.24, 0.07, 0.06, STORY_COLORS.timberDark, { rotZ: a });
    // Linen sail frame offset cleanly along trailing edge of spar
    const tx = -s * 0.14;
    const ty = c * 0.14;
    b.addBox(c * 0.72 + tx, s * 0.72 + ty, 0.02, 0.88, 0.24, 0.025, STORY_COLORS.fabricCream, {
      rotZ: a,
      crestColor: STORY_COLORS.hearthCore,
    });
  }
  return b.build();
}

export function buildSwingingBellGeometry(): THREE.BufferGeometry {
  const b = new GeometryBuilder();
  // Pivot sits at (0, 0, 0); bell hangs downward (-Y) so X-rotation swings naturally!
  b.addCylinder(0, -0.1, 0, 0.04, 0.04, 0.18, 5, STORY_COLORS.ironDark);
  b.addCone(0, -0.34, 0, 0.22, 0.36, 8, STORY_COLORS.brassGold);
  b.addCylinder(0, -0.5, 0, 0.22, 0.25, 0.08, 8, STORY_COLORS.brassGold);
  b.addSphere(0, -0.56, 0, 0.07, 0.07, 0.07, 5, 4, STORY_COLORS.crystalTeal, { emissive: 2.0 });
  return b.build();
}

/**
 * Tapered soft volumetric Shrine Light Pillar geometry (11.5m tall, smooth 16-seg normals
 * for Fresnel radial feathering & vertical misty fade above Miasma clouds!).
 */
export function buildShrinePillarGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.08, 0.38, 11.5, 16, 1, true);
  geo.translate(0, 5.75, 0);
  return geo;
}

/**
 * Sweeping translucent golden beam cone for the lit Grand Harbor Lighthouse!
 */
export function buildLighthouseBeamGeometry(): THREE.BufferGeometry {
  const geo = new THREE.ConeGeometry(2.8, 22, 12, 1, true);
  // Point cone horizontally along +Z with apex at origin
  geo.rotateX(-Math.PI * 0.5);
  geo.translate(0, 0, 11);
  const pos = geo.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const z01 = Math.max(0, Math.min(1, pos.getZ(i) / 22));
    const fade = Math.pow(1 - z01, 1.6);
    colors[i * 3] = fade;
    colors[i * 3 + 1] = fade * 0.88;
    colors[i * 3 + 2] = fade * 0.55;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}
