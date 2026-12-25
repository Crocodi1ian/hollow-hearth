import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { LightingUniforms } from '../types.ts';

/**
 * Storybook OLED-ready Low-Poly Color Palette for Hollow Hearth Rev 4.0.
 * Tuned for Linear PBR + AgX Tone Mapping + selective Kawase Bloom (threshold 0.92).
 */
export const STORY_COLORS = {
  // Timbers & Carpentry
  timberWarm: 0x875637,
  timberMid: 0x6b4128,
  timberDark: 0x452719,
  timberLight: 0xa6714b,
  timberCedar: 0x913b2d,
  timberDrift: 0x7c7063,
  plasterCream: 0xd9cbb6,
  plasterWarm: 0xcab69b,

  // Shingles & Roofs
  roofPlumDark: 0x322645,
  roofPlumMid: 0x483862,
  roofPlumLight: 0x5f4b7e,
  roofMoss: 0x456b46,
  roofCrimson: 0x7e2e36,
  roofTeal: 0x2b5059,
  roofAmber: 0x9b5526,
  glassGreenhouse: 0x9fd9e3,

  // Stone, Basalt & Masonry
  stoneLight: 0x9e97a8,
  stoneMid: 0x746d7e,
  stoneDark: 0x494454,
  basaltDark: 0x2a2736,
  basaltMid: 0x3f3a4f,
  cobbleLight: 0x8a8494,
  cobbleDark: 0x534e5e,
  ruinAsh: 0x46414f,

  // Metals
  ironDark: 0x282736,
  ironMid: 0x4b4a61,
  brassGold: 0xe3b64b,
  brassDark: 0x9b7223,
  copperWarm: 0xc86b3a,

  // Foliage & Flora
  pineDeep: 0x1d3b38,
  pineMid: 0x295247,
  pineBright: 0x3b6e58,
  yewDark: 0x2b2940,
  yewMid: 0x433b59,
  mapleCrimson: 0xc83d2e,
  mapleOrange: 0xe26e26,
  mapleGold: 0xeba934,
  appleScarlet: 0xd93829,
  fernGreen: 0x446e42,
  mossBright: 0x5b854b,
  reedSage: 0x4e7a5a,
  brambleDark: 0x3a2a47,
  brambleVine: 0x486e46,
  grassBase: 0x4a633d,
  grassTip: 0x768f4d,
  soilDry: 0x573a29,
  soilWet: 0x342117,

  // Crops & Flowers
  pumpkinBright: 0xff842b,
  pumpkinDeep: 0xc94f18,
  wispBerry: 0x4be0be,
  turnipCream: 0xe8dec8,
  turnipLeaf: 0x55874c,
  moonbloomViolet: 0xc9a3ff,
  lavenderBlue: 0x8cc2ff,
  glowcapTeal: 0x52ebd6,
  glowcapStem: 0xc2e8de,
  glowcapAmber: 0xf4bd56,
  frostMint: 0x9de6ff,

  // HDR Emissive Accents (multiply by aEmissive 1.5..3.0 to bloom cleanly > 0.92)
  hearthCore: 0xffe9b0,
  hearthAmber: 0xffb347,
  candleFlame: 0xffd166,
  witchstoneGlow: 0xc066ff,
  witchstoneDeep: 0x7332b8,
  crystalTeal: 0x54f0db,
  spectralMint: 0x78ffe6,
  bloodCrimson: 0xff4567,
  lightningIce: 0xdbf0ff,
  festivalGold: 0xffcf70,
  heartPink: 0xff91b5,

  // Character & Wildlife Tones
  skinPeach: 0xe8bea0,
  skinWarm: 0xd49c78,
  skinDeep: 0x9c684b,
  cloakStorm: 0x3a4a5e,
  cloakStormTrim: 0xd98a3b,
  burlapStraw: 0xd9b36c,
  fabricCream: 0xe8dfd0,
  deerCoat: 0xa66940,
  deerBelly: 0xebd9c0,
  antlerBone: 0xccb89c,
  crowBlack: 0x222334,
  owlCream: 0xdcd0be,
  owlBrown: 0x785c48,
  crabCoral: 0xd95f38,
  fishSilver: 0x9ce3de,
  fishCopper: 0xd99b4e,
  batVelvet: 0x3d2c56,

  // Rev 5.0 Systemic Sandbox Props, Wild Fox & Bucket Brigade Accents
  foxAuburn: 0xd95b26,
  foxCream: 0xf7efe3,
  foxDarkEar: 0x3b2218,
  waterBucketAqua: 0x52c8e8,
  lanternPaperWarm: 0xffd27a,
  mossStone: 0x587a4e,
  emberOrange: 0xff6a1a,
  fireCoreGold: 0xfff0a8,
  songbirdBlue: 0x3a527a,
} as const;

export interface PartOptions {
  rotX?: number;
  rotY?: number;
  rotZ?: number;
  topScaleX?: number;
  topScaleZ?: number;
  emissive?: number;
  sway?: number;
  swayBase?: number;
  aoStrength?: number;
  crestColor?: number;
  creviceColor?: number;
}

const SCRATCH_COLOR = new THREE.Color();
const SCRATCH_CREST = new THREE.Color();
const SCRATCH_CREVICE = new THREE.Color();
const CREVICE_PLUM = new THREE.Color(0x281e3a);
const WARM_CREST = new THREE.Color(0xfff0d4);

/** Convert sRGB hex integer to linear RGB tuple in-place without allocating. */
export function hexToLinearRgb(hex: number, out: [number, number, number]): void {
  SCRATCH_COLOR.setHex(hex);
  out[0] = SCRATCH_COLOR.r;
  out[1] = SCRATCH_COLOR.g;
  out[2] = SCRATCH_COLOR.b;
}

/** Parse CSS hex string (e.g. '#a84232') into linear RGB tuple without allocating. */
export function cssHexToLinearRgb(css: string, out: [number, number, number]): void {
  SCRATCH_COLOR.set(css);
  out[0] = SCRATCH_COLOR.r;
  out[1] = SCRATCH_COLOR.g;
  out[2] = SCRATCH_COLOR.b;
}

/**
 * Modular procedural low-poly geometry builder.
 * Emits indexed BufferGeometry with standardized attributes:
 * - `position` (vec3)
 * - `normal` (vec3)
 * - `color` (vec3, linear RGB with warm-crest / cool-plum-crevice painterly baked AO!)
 * - `aEmissive` (float, 0 = matte storybook, 1.4..3.0 = selective HDR bloom core)
 * - `aSway` (float, 0 = rigid, 0.1..1.2 = GPU wind sway bend factor)
 */
export class GeometryBuilder {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly colors: number[] = [];
  private readonly emissives: number[] = [];
  private readonly sways: number[] = [];
  private readonly indices: number[] = [];

  private vertexCount = 0;

  private pushVertex(
    px: number,
    py: number,
    pz: number,
    nx: number,
    ny: number,
    nz: number,
    r: number,
    g: number,
    b: number,
    emissive: number,
    sway: number,
  ): number {
    const idx = this.vertexCount++;
    this.positions.push(px, py, pz);
    this.normals.push(nx, ny, nz);
    this.colors.push(r, g, b);
    this.emissives.push(emissive);
    this.sways.push(sway);
    return idx;
  }

  private pushTri(a: number, b: number, c: number): void {
    this.indices.push(a, b, c);
  }

  private computeShadedColor(
    baseHex: number,
    localNormY: number,
    normalY: number,
    emissive: number,
    aoStrength: number,
    crestHex?: number,
    creviceHex?: number,
  ): [number, number, number] {
    SCRATCH_COLOR.setHex(baseHex);
    if (emissive > 0.05) {
      return [SCRATCH_COLOR.r, SCRATCH_COLOR.g, SCRATCH_COLOR.b];
    }
    const y01 = Math.max(0, Math.min(1, localNormY));
    const nUp = Math.max(0, Math.min(1, normalY * 0.5 + 0.5));
    const creviceMix = (1 - y01) * 0.55 * aoStrength + (1 - nUp) * 0.25 * aoStrength;
    const crestMix = y01 * nUp * 0.22 * aoStrength;

    if (creviceHex !== undefined) {
      SCRATCH_CREVICE.setHex(creviceHex);
    } else {
      SCRATCH_CREVICE.copy(CREVICE_PLUM);
    }
    if (crestHex !== undefined) {
      SCRATCH_CREST.setHex(crestHex);
    } else {
      SCRATCH_CREST.copy(WARM_CREST);
    }

    const r =
      SCRATCH_COLOR.r * (1 - creviceMix) +
      SCRATCH_CREVICE.r * creviceMix * 0.65 +
      (SCRATCH_CREST.r - SCRATCH_COLOR.r) * crestMix;
    const g =
      SCRATCH_COLOR.g * (1 - creviceMix) +
      SCRATCH_CREVICE.g * creviceMix * 0.65 +
      (SCRATCH_CREST.g - SCRATCH_COLOR.g) * crestMix;
    const b =
      SCRATCH_COLOR.b * (1 - creviceMix) +
      SCRATCH_CREVICE.b * creviceMix * 0.72 +
      (SCRATCH_CREST.b - SCRATCH_COLOR.b) * crestMix;

    return [Math.max(0, r), Math.max(0, g), Math.max(0, b)];
  }

  private transformPoint(
    lx: number,
    ly: number,
    lz: number,
    cx: number,
    cy: number,
    cz: number,
    rx: number,
    ry: number,
    rz: number,
  ): [number, number, number] {
    let x = lx;
    let y = ly;
    let z = lz;
    if (rz !== 0) {
      const c = Math.cos(rz);
      const s = Math.sin(rz);
      const nx = x * c - y * s;
      const ny = x * s + y * c;
      x = nx;
      y = ny;
    }
    if (rx !== 0) {
      const c = Math.cos(rx);
      const s = Math.sin(rx);
      const ny = y * c - z * s;
      const nz = y * s + z * c;
      y = ny;
      z = nz;
    }
    if (ry !== 0) {
      const c = Math.cos(ry);
      const s = Math.sin(ry);
      const nx = x * c + z * s;
      const nz = -x * s + z * c;
      x = nx;
      z = nz;
    }
    return [x + cx, y + cy, z + cz];
  }

  private transformNormal(
    lx: number,
    ly: number,
    lz: number,
    rx: number,
    ry: number,
    rz: number,
  ): [number, number, number] {
    const [x, y, z] = this.transformPoint(lx, ly, lz, 0, 0, 0, rx, ry, rz);
    const len = Math.hypot(x, y, z) || 1;
    return [x / len, y / len, z / len];
  }

  /**
   * Add a faceted (optionally tapered/trapezoidal) box centered at (cx, cy, cz).
   */
  addBox(
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    colorHex: number,
    opts: PartOptions = {},
  ): this {
    const rx = opts.rotX ?? 0;
    const ry = opts.rotY ?? 0;
    const rz = opts.rotZ ?? 0;
    const tsx = opts.topScaleX ?? 1;
    const tsz = opts.topScaleZ ?? 1;
    const emissive = opts.emissive ?? 0;
    const swayTop = opts.sway ?? 0;
    const swayBot = opts.swayBase ?? swayTop * 0.25;
    const ao = opts.aoStrength ?? 0.65;

    const hx = sx * 0.5;
    const hy = sy * 0.5;
    const hz = sz * 0.5;
    const thx = hx * tsx;
    const thz = hz * tsz;

    // 8 local corners
    const corners: readonly [number, number, number, number][] = [
      [-hx, -hy, -hz, 0], // 0
      [hx, -hy, -hz, 0], // 1
      [hx, -hy, hz, 0], // 2
      [-hx, -hy, hz, 0], // 3
      [-thx, hy, -thz, 1], // 4
      [thx, hy, -thz, 1], // 5
      [thx, hy, thz, 1], // 6
      [-thx, hy, thz, 1], // 7
    ];

    // 6 faces with outward CCW vertex ordering
    const faces: readonly [number, number, number, number][] = [
      [3, 2, 6, 7], // +Z front
      [1, 0, 4, 5], // -Z back
      [2, 1, 5, 6], // +X right
      [0, 3, 7, 4], // -X left
      [7, 6, 5, 4], // +Y top
      [0, 1, 2, 3], // -Y bottom
    ];

    for (let f = 0; f < faces.length; f++) {
      const [i0, i1, i2, i3] = faces[f];
      const p0 = corners[i0];
      const p1 = corners[i1];
      const p2 = corners[i2];
      const p3 = corners[i3];

      const e1x = p1[0] - p0[0];
      const e1y = p1[1] - p0[1];
      const e1z = p1[2] - p0[2];
      const e2x = p2[0] - p0[0];
      const e2y = p2[1] - p0[1];
      const e2z = p2[2] - p0[2];
      const fnx = e1y * e2z - e1z * e2y;
      const fny = e1z * e2x - e1x * e2z;
      const fnz = e1x * e2y - e1y * e2x;
      const [nx, ny, nz] = this.transformNormal(fnx, fny, fnz, rx, ry, rz);

      const verts = [p0, p1, p2, p3];
      const baseV = this.vertexCount;
      for (let v = 0; v < 4; v++) {
        const pt = verts[v];
        const [wx, wy, wz] = this.transformPoint(pt[0], pt[1], pt[2], cx, cy, cz, rx, ry, rz);
        const y01 = pt[3];
        const [r, g, b] = this.computeShadedColor(
          colorHex,
          y01,
          ny,
          emissive,
          ao,
          opts.crestColor,
          opts.creviceColor,
        );
        const sw = swayBot + (swayTop - swayBot) * y01;
        this.pushVertex(wx, wy, wz, nx, ny, nz, r, g, b, emissive, sw);
      }
      this.pushTri(baseV, baseV + 1, baseV + 2);
      this.pushTri(baseV, baseV + 2, baseV + 3);
    }
    return this;
  }

  /**
   * Add a clean beveled low-poly rounded box backed by Three.js built-in `RoundedBoxGeometry`.
   * Ideal for sculpted river stepping stones, mossy hearth rings, timber frames & offering dishes.
   */
  addRoundedBox(
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    radius: number,
    colorHex: number,
    opts: PartOptions = {},
    segs = 2,
  ): this {
    const rx = opts.rotX ?? 0;
    const ry = opts.rotY ?? 0;
    const rz = opts.rotZ ?? 0;
    const emissive = opts.emissive ?? 0;
    const swayTop = opts.sway ?? 0;
    const swayBot = opts.swayBase ?? swayTop * 0.25;
    const ao = opts.aoStrength ?? 0.65;

    const safeRadius = Math.max(0.002, Math.min(radius, Math.min(sx, sy, sz) * 0.44));
    const safeSegs = Math.max(1, Math.min(4, Math.floor(segs)));
    const rbGeo = new RoundedBoxGeometry(sx, sy, sz, safeSegs, safeRadius);
    const pos = rbGeo.getAttribute('position');
    const norm = rbGeo.getAttribute('normal');
    const idx = rbGeo.getIndex();
    const invSy = 1 / Math.max(sy, 0.001);
    const baseV = this.vertexCount;

    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const ly = pos.getY(i);
      const lz = pos.getZ(i);
      const [wx, wy, wz] = this.transformPoint(lx, ly, lz, cx, cy, cz, rx, ry, rz);
      const [nx, ny, nz] = this.transformNormal(norm.getX(i), norm.getY(i), norm.getZ(i), rx, ry, rz);
      const y01 = Math.max(0, Math.min(1, ly * invSy + 0.5));
      const [r, g, b] = this.computeShadedColor(
        colorHex,
        y01,
        ny,
        emissive,
        ao,
        opts.crestColor,
        opts.creviceColor,
      );
      const sw = swayBot + (swayTop - swayBot) * y01;
      this.pushVertex(wx, wy, wz, nx, ny, nz, r, g, b, emissive, sw);
    }

    if (idx) {
      for (let i = 0; i < idx.count; i++) {
        this.indices.push(baseV + idx.getX(i));
      }
    } else {
      for (let i = 0; i < pos.count; i++) {
        this.indices.push(baseV + i);
      }
    }

    rbGeo.dispose();
    return this;
  }

  /**
   * Add a pitched storybook gable roof (triangular prism) whose base sits at cy - height/2
   * and ridge runs along Z (or rotate via rotY).
   */
  addGableRoof(
    cx: number,
    cy: number,
    cz: number,
    width: number,
    height: number,
    depth: number,
    colorHex: number,
    opts: PartOptions = {},
  ): this {
    const rx = opts.rotX ?? 0;
    const ry = opts.rotY ?? 0;
    const rz = opts.rotZ ?? 0;
    const emissive = opts.emissive ?? 0;
    const sway = opts.sway ?? 0;
    const ao = opts.aoStrength ?? 0.7;

    const hw = width * 0.5;
    const hh = height * 0.5;
    const hd = depth * 0.5;

    // 6 prism vertices: left-eave, right-eave, ridge for front (+Z) and back (-Z)
    const fl: [number, number, number, number] = [-hw, -hh, hd, 0];
    const fr: [number, number, number, number] = [hw, -hh, hd, 0];
    const ft: [number, number, number, number] = [0, hh, hd, 1];
    const bl: [number, number, number, number] = [-hw, -hh, -hd, 0];
    const br: [number, number, number, number] = [hw, -hh, -hd, 0];
    const bt: [number, number, number, number] = [0, hh, -hd, 1];

    const addQuad = (
      a: [number, number, number, number],
      b: [number, number, number, number],
      c: [number, number, number, number],
      d: [number, number, number, number],
    ): void => {
      const e1x = b[0] - a[0];
      const e1y = b[1] - a[1];
      const e1z = b[2] - a[2];
      const e2x = c[0] - a[0];
      const e2y = c[1] - a[1];
      const e2z = c[2] - a[2];
      const [nx, ny, nz] = this.transformNormal(
        e1y * e2z - e1z * e2y,
        e1z * e2x - e1x * e2z,
        e1x * e2y - e1y * e2x,
        rx,
        ry,
        rz,
      );
      const pts = [a, b, c, d];
      const v0 = this.vertexCount;
      for (let i = 0; i < 4; i++) {
        const pt = pts[i];
        const [wx, wy, wz] = this.transformPoint(pt[0], pt[1], pt[2], cx, cy, cz, rx, ry, rz);
        const [r, g, bCol] = this.computeShadedColor(
          colorHex,
          pt[3],
          ny,
          emissive,
          ao,
          opts.crestColor,
          opts.creviceColor,
        );
        this.pushVertex(wx, wy, wz, nx, ny, nz, r, g, bCol, emissive, sway * pt[3]);
      }
      this.pushTri(v0, v0 + 1, v0 + 2);
      this.pushTri(v0, v0 + 2, v0 + 3);
    };

    const addTriFace = (
      a: [number, number, number, number],
      b: [number, number, number, number],
      c: [number, number, number, number],
    ): void => {
      const e1x = b[0] - a[0];
      const e1y = b[1] - a[1];
      const e1z = b[2] - a[2];
      const e2x = c[0] - a[0];
      const e2y = c[1] - a[1];
      const e2z = c[2] - a[2];
      const [nx, ny, nz] = this.transformNormal(
        e1y * e2z - e1z * e2y,
        e1z * e2x - e1x * e2z,
        e1x * e2y - e1y * e2x,
        rx,
        ry,
        rz,
      );
      const pts = [a, b, c];
      const v0 = this.vertexCount;
      for (let i = 0; i < 3; i++) {
        const pt = pts[i];
        const [wx, wy, wz] = this.transformPoint(pt[0], pt[1], pt[2], cx, cy, cz, rx, ry, rz);
        const [r, g, bCol] = this.computeShadedColor(
          colorHex,
          pt[3],
          ny,
          emissive,
          ao,
          opts.crestColor,
          opts.creviceColor,
        );
        this.pushVertex(wx, wy, wz, nx, ny, nz, r, g, bCol, emissive, sway * pt[3]);
      }
      this.pushTri(v0, v0 + 1, v0 + 2);
    };

    // Right slope (+X)
    addQuad(fr, br, bt, ft);
    // Left slope (-X)
    addQuad(bl, fl, ft, bt);
    // Front gable triangle (+Z)
    addTriFace(fl, fr, ft);
    // Back gable triangle (-Z)
    addTriFace(br, bl, bt);
    // Underside soffit (-Y)
    addQuad(bl, br, fr, fl);

    return this;
  }

  /**
   * Add a faceted low-poly cylinder / frustum centered at (cx, cy, cz).
   */
  addCylinder(
    cx: number,
    cy: number,
    cz: number,
    rTop: number,
    rBottom: number,
    height: number,
    segs: number,
    colorHex: number,
    opts: PartOptions = {},
  ): this {
    const rx = opts.rotX ?? 0;
    const ry = opts.rotY ?? 0;
    const rz = opts.rotZ ?? 0;
    const emissive = opts.emissive ?? 0;
    const swayTop = opts.sway ?? 0;
    const swayBot = opts.swayBase ?? 0;
    const ao = opts.aoStrength ?? 0.65;
    const hh = height * 0.5;
    const slopeY = (rBottom - rTop) / Math.max(height, 0.001);

    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const am = (a0 + a1) * 0.5;
      const c0 = Math.cos(a0);
      const s0 = Math.sin(a0);
      const c1 = Math.cos(a1);
      const s1 = Math.sin(a1);

      const [nx, ny, nz] = this.transformNormal(Math.cos(am), slopeY, Math.sin(am), rx, ry, rz);

      const b0 = this.transformPoint(c0 * rBottom, -hh, s0 * rBottom, cx, cy, cz, rx, ry, rz);
      const b1 = this.transformPoint(c1 * rBottom, -hh, s1 * rBottom, cx, cy, cz, rx, ry, rz);
      const t1 = this.transformPoint(c1 * rTop, hh, s1 * rTop, cx, cy, cz, rx, ry, rz);
      const t0 = this.transformPoint(c0 * rTop, hh, s0 * rTop, cx, cy, cz, rx, ry, rz);

      const [rb, gb, bb] = this.computeShadedColor(
        colorHex,
        0,
        ny,
        emissive,
        ao,
        opts.crestColor,
        opts.creviceColor,
      );
      const [rt, gt, bt] = this.computeShadedColor(
        colorHex,
        1,
        ny,
        emissive,
        ao,
        opts.crestColor,
        opts.creviceColor,
      );

      const v0 = this.pushVertex(b0[0], b0[1], b0[2], nx, ny, nz, rb, gb, bb, emissive, swayBot);
      const v1 = this.pushVertex(b1[0], b1[1], b1[2], nx, ny, nz, rb, gb, bb, emissive, swayBot);
      const v2 = this.pushVertex(t1[0], t1[1], t1[2], nx, ny, nz, rt, gt, bt, emissive, swayTop);
      const v3 = this.pushVertex(t0[0], t0[1], t0[2], nx, ny, nz, rt, gt, bt, emissive, swayTop);

      // Outward winding (counter-clockwise looking from outside)
      this.pushTri(v0, v3, v2);
      this.pushTri(v0, v2, v1);
    }

    // Top cap
    if (rTop > 0.002) {
      const [tnx, tny, tnz] = this.transformNormal(0, 1, 0, rx, ry, rz);
      const [tr, tg, tb] = this.computeShadedColor(
        colorHex,
        1,
        tny,
        emissive,
        ao,
        opts.crestColor,
        opts.creviceColor,
      );
      const center = this.transformPoint(0, hh, 0, cx, cy, cz, rx, ry, rz);
      const vc = this.pushVertex(
        center[0],
        center[1],
        center[2],
        tnx,
        tny,
        tnz,
        tr,
        tg,
        tb,
        emissive,
        swayTop,
      );
      const ringStart = this.vertexCount;
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const pt = this.transformPoint(
          Math.cos(a) * rTop,
          hh,
          Math.sin(a) * rTop,
          cx,
          cy,
          cz,
          rx,
          ry,
          rz,
        );
        this.pushVertex(pt[0], pt[1], pt[2], tnx, tny, tnz, tr, tg, tb, emissive, swayTop);
      }
      for (let i = 0; i < segs; i++) {
        const next = (i + 1) % segs;
        this.pushTri(vc, ringStart + next, ringStart + i);
      }
    }

    // Bottom cap
    if (rBottom > 0.002) {
      const [bnx, bny, bnz] = this.transformNormal(0, -1, 0, rx, ry, rz);
      const [br, bg, bb] = this.computeShadedColor(
        colorHex,
        0,
        bny,
        emissive,
        ao,
        opts.crestColor,
        opts.creviceColor,
      );
      const center = this.transformPoint(0, -hh, 0, cx, cy, cz, rx, ry, rz);
      const vc = this.pushVertex(
        center[0],
        center[1],
        center[2],
        bnx,
        bny,
        bnz,
        br,
        bg,
        bb,
        emissive,
        swayBot,
      );
      const ringStart = this.vertexCount;
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const pt = this.transformPoint(
          Math.cos(a) * rBottom,
          -hh,
          Math.sin(a) * rBottom,
          cx,
          cy,
          cz,
          rx,
          ry,
          rz,
        );
        this.pushVertex(pt[0], pt[1], pt[2], bnx, bny, bnz, br, bg, bb, emissive, swayBot);
      }
      for (let i = 0; i < segs; i++) {
        const next = (i + 1) % segs;
        this.pushTri(vc, ringStart + i, ringStart + next);
      }
    }

    return this;
  }

  /**
   * Add a pointed low-poly cone (for pine tiers, wizard roofs, witch hats, stalagmites).
   */
  addCone(
    cx: number,
    cy: number,
    cz: number,
    radius: number,
    height: number,
    segs: number,
    colorHex: number,
    opts: PartOptions = {},
  ): this {
    return this.addCylinder(cx, cy, cz, 0.001, radius, height, segs, colorHex, opts);
  }

  /**
   * Add a stylized ellipsoid/sphere (pumpkins, maple canopies, bushes, heads, stones, glowcaps).
   */
  addSphere(
    cx: number,
    cy: number,
    cz: number,
    rxRadius: number,
    ryRadius: number,
    rzRadius: number,
    segs: number,
    rings: number,
    colorHex: number,
    opts: PartOptions = {},
  ): this {
    const rotX = opts.rotX ?? 0;
    const rotY = opts.rotY ?? 0;
    const rotZ = opts.rotZ ?? 0;
    const emissive = opts.emissive ?? 0;
    const swayTop = opts.sway ?? 0;
    const swayBot = opts.swayBase ?? swayTop * 0.35;
    const ao = opts.aoStrength ?? 0.65;

    const ringStride = segs + 1;
    const baseVertex = this.vertexCount;

    for (let r = 0; r <= rings; r++) {
      const v = r / rings;
      const phi = v * Math.PI;
      const sinP = Math.sin(phi);
      const cosP = Math.cos(phi);
      const y01 = 1 - v;
      const sw = swayBot + (swayTop - swayBot) * y01;

      for (let s = 0; s <= segs; s++) {
        const u = s / segs;
        const theta = u * Math.PI * 2;
        const lx = sinP * Math.cos(theta) * rxRadius;
        const ly = cosP * ryRadius;
        const lz = sinP * Math.sin(theta) * rzRadius;

        const [wx, wy, wz] = this.transformPoint(lx, ly, lz, cx, cy, cz, rotX, rotY, rotZ);
        const [nx, ny, nz] = this.transformNormal(
          sinP * Math.cos(theta) / Math.max(rxRadius, 0.01),
          cosP / Math.max(ryRadius, 0.01),
          sinP * Math.sin(theta) / Math.max(rzRadius, 0.01),
          rotX,
          rotY,
          rotZ,
        );
        const [cr, cg, cb] = this.computeShadedColor(
          colorHex,
          y01,
          ny,
          emissive,
          ao,
          opts.crestColor,
          opts.creviceColor,
        );
        this.pushVertex(wx, wy, wz, nx, ny, nz, cr, cg, cb, emissive, sw);
      }
    }

    for (let r = 0; r < rings; r++) {
      for (let s = 0; s < segs; s++) {
        const a = baseVertex + r * ringStride + s;
        const b = a + ringStride;
        const c = b + 1;
        const d = a + 1;
        if (r !== 0) {
          this.pushTri(a, d, b);
        }
        if (r !== rings - 1) {
          this.pushTri(d, c, b);
        }
      }
    }

    return this;
  }

  /**
   * Add a faceted glowing crystal shard (Witchstone veins, cavern crystals, Deepheart prism).
   */
  addCrystal(
    cx: number,
    cy: number,
    cz: number,
    radius: number,
    height: number,
    colorHex: number,
    opts: PartOptions = {},
  ): this {
    const bodyH = height * 0.68;
    const tipH = height * 0.32;
    const rx = opts.rotX ?? 0;
    const ry = opts.rotY ?? 0;
    const rz = opts.rotZ ?? 0;
    const bodyCenter = this.transformPoint(0, bodyH * 0.5, 0, cx, cy, cz, rx, ry, rz);
    const tipCenter = this.transformPoint(0, bodyH + tipH * 0.5, 0, cx, cy, cz, rx, ry, rz);

    this.addCylinder(
      bodyCenter[0],
      bodyCenter[1],
      bodyCenter[2],
      radius * 0.85,
      radius,
      bodyH,
      5,
      colorHex,
      opts,
    );
    this.addCone(
      tipCenter[0],
      tipCenter[1],
      tipCenter[2],
      radius * 0.85,
      tipH,
      5,
      colorHex,
      opts,
    );
    return this;
  }

  /**
   * Add a segmented arch spanning the X axis (used for Cave Mouths, Bridges, Salt-Bells, Wells).
   */
  addArch(
    cx: number,
    cy: number,
    cz: number,
    radius: number,
    tubeThickness: number,
    depth: number,
    segs: number,
    colorHex: number,
    opts: PartOptions = {},
  ): this {
    const ry = opts.rotY ?? 0;
    const segAngle = Math.PI / segs;
    const segLen = 2 * radius * Math.sin(segAngle * 0.5) + tubeThickness * 0.35;
    for (let i = 0; i < segs; i++) {
      const a = (i + 0.5) * segAngle;
      const lx = Math.cos(a) * radius;
      const ly = Math.sin(a) * radius;
      const [wx, wy, wz] = this.transformPoint(lx, ly, 0, cx, cy, cz, 0, ry, 0);
      this.addBox(wx, wy, wz, segLen, tubeThickness, depth, colorHex, {
        ...opts,
        rotY: ry,
        rotZ: a - Math.PI * 0.5,
      });
    }
    return this;
  }

  /**
   * Add a slightly curved tapered blade (grass tufts, fern fronds, marsh reeds, flower petals).
   */
  addBlade(
    cx: number,
    cy: number,
    cz: number,
    width: number,
    height: number,
    bend: number,
    rotY: number,
    baseColorHex: number,
    tipColorHex: number,
    sway: number,
    emissive = 0,
  ): this {
    const hw = width * 0.5;
    const c = Math.cos(rotY);
    const s = Math.sin(rotY);

    const toWorld = (lx: number, ly: number, lz: number): [number, number, number] => [
      cx + lx * c + lz * s,
      cy + ly,
      cz - lx * s + lz * c,
    ];

    const p0 = toWorld(-hw, 0, 0);
    const p1 = toWorld(hw, 0, 0);
    const p2 = toWorld(-hw * 0.55, height * 0.55, bend * 0.35);
    const p3 = toWorld(hw * 0.55, height * 0.55, bend * 0.35);
    const p4 = toWorld(0, height, bend);

    const nx = s * 0.4;
    const ny = 0.85;
    const nz = c * 0.4;
    const nLen = Math.hypot(nx, ny, nz) || 1;
    const fnx = nx / nLen;
    const fny = ny / nLen;
    const fnz = nz / nLen;

    const baseRgb: [number, number, number] = [0, 0, 0];
    const tipRgb: [number, number, number] = [0, 0, 0];
    hexToLinearRgb(baseColorHex, baseRgb);
    hexToLinearRgb(tipColorHex, tipRgb);
    const midR = (baseRgb[0] + tipRgb[0]) * 0.5;
    const midG = (baseRgb[1] + tipRgb[1]) * 0.5;
    const midB = (baseRgb[2] + tipRgb[2]) * 0.5;

    const v0 = this.pushVertex(p0[0], p0[1], p0[2], fnx, fny, fnz, baseRgb[0], baseRgb[1], baseRgb[2], emissive, 0);
    const v1 = this.pushVertex(p1[0], p1[1], p1[2], fnx, fny, fnz, baseRgb[0], baseRgb[1], baseRgb[2], emissive, 0);
    const v2 = this.pushVertex(p2[0], p2[1], p2[2], fnx, fny, fnz, midR, midG, midB, emissive, sway * 0.45);
    const v3 = this.pushVertex(p3[0], p3[1], p3[2], fnx, fny, fnz, midR, midG, midB, emissive, sway * 0.45);
    const v4 = this.pushVertex(p4[0], p4[1], p4[2], fnx, fny, fnz, tipRgb[0], tipRgb[1], tipRgb[2], emissive, sway);

    // Double-sided blade for crisp visibility from every orbital yaw
    this.pushTri(v0, v1, v3);
    this.pushTri(v0, v3, v2);
    this.pushTri(v2, v3, v4);
    this.pushTri(v0, v3, v1);
    this.pushTri(v0, v2, v3);
    this.pushTri(v2, v4, v3);
    return this;
  }

  /**
   * Append an existing standardized BufferGeometry into this builder with offset/scale/rotY.
   */
  appendGeometry(
    geo: THREE.BufferGeometry,
    tx = 0,
    ty = 0,
    tz = 0,
    rotY = 0,
    sx = 1,
    sy = 1,
    sz = 1,
  ): this {
    const pos = geo.getAttribute('position');
    const norm = geo.getAttribute('normal');
    const col = geo.getAttribute('color');
    const em = geo.getAttribute('aEmissive');
    const sw = geo.getAttribute('aSway');
    const idx = geo.getIndex();
    if (!pos || !norm) return this;

    const cosY = Math.cos(rotY);
    const sinY = Math.sin(rotY);
    const baseV = this.vertexCount;
    const count = pos.count;

    for (let i = 0; i < count; i++) {
      const lx = pos.getX(i) * sx;
      const ly = pos.getY(i) * sy;
      const lz = pos.getZ(i) * sz;
      const wx = lx * cosY + lz * sinY + tx;
      const wy = ly + ty;
      const wz = -lx * sinY + lz * cosY + tz;

      const lnx = norm.getX(i);
      const lny = norm.getY(i);
      const lnz = norm.getZ(i);
      const wnx = lnx * cosY + lnz * sinY;
      const wnz = -lnx * sinY + lnz * cosY;

      const r = col ? col.getX(i) : 0.7;
      const g = col ? col.getY(i) : 0.7;
      const b = col ? col.getZ(i) : 0.7;
      const e = em ? em.getX(i) : 0;
      const s = sw ? sw.getX(i) : 0;
      this.pushVertex(wx, wy, wz, wnx, lny, wnz, r, g, b, e, s);
    }

    if (idx) {
      for (let i = 0; i < idx.count; i++) {
        this.indices.push(baseV + idx.getX(i));
      }
    } else {
      for (let i = 0; i < count; i++) {
        this.indices.push(baseV + i);
      }
    }

    return this;
  }

  build(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geo.setAttribute('aEmissive', new THREE.Float32BufferAttribute(this.emissives, 1));
    geo.setAttribute('aSway', new THREE.Float32BufferAttribute(this.sways, 1));
    geo.setIndex(this.indices);
    geo.computeBoundingSphere();
    return geo;
  }
}

/**
 * Ensures any arbitrary BufferGeometry (e.g. from an external Blender `.glb` override)
 * matches our exact standardized shader attribute schema (`position`, `normal`, `color`, `aEmissive`, `aSway`, indexed).
 */
export function normalizeToStorybookGeometry(
  source: THREE.BufferGeometry,
  fallbackColorHex: number = STORY_COLORS.timberWarm,
  emissive = 0,
  swayHeightScale = 0,
): THREE.BufferGeometry {
  const geo = source.clone();
  if (!geo.getAttribute('normal')) {
    geo.computeVertexNormals();
  }
  const pos = geo.getAttribute('position');
  const count = pos.count;

  if (!geo.getAttribute('color')) {
    const rgb: [number, number, number] = [0, 0, 0];
    hexToLinearRgb(fallbackColorHex, rgb);
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = rgb[0];
      colors[i * 3 + 1] = rgb[1];
      colors[i * 3 + 2] = rgb[2];
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }

  if (!geo.getAttribute('aEmissive')) {
    const em = new Float32Array(count);
    if (emissive !== 0) em.fill(emissive);
    geo.setAttribute('aEmissive', new THREE.BufferAttribute(em, 1));
  }

  if (!geo.getAttribute('aSway')) {
    const sw = new Float32Array(count);
    if (swayHeightScale > 0) {
      for (let i = 0; i < count; i++) {
        sw[i] = Math.max(0, pos.getY(i) * swayHeightScale);
      }
    }
    geo.setAttribute('aSway', new THREE.BufferAttribute(sw, 1));
  }

  if (!geo.getIndex()) {
    const indices = new Uint32Array(count);
    for (let i = 0; i < count; i++) indices[i] = i;
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
  }

  // Strip unused UV/tangent attributes so every geometry shares a lean layout
  for (const attrName of Object.keys(geo.attributes)) {
    if (
      attrName !== 'position' &&
      attrName !== 'normal' &&
      attrName !== 'color' &&
      attrName !== 'aEmissive' &&
      attrName !== 'aSway'
    ) {
      geo.deleteAttribute(attrName);
    }
  }

  geo.computeBoundingSphere();
  return geo;
}

/**
 * Cached view of a standardized procedural BufferGeometry for ultra-fast zero-alloc batching.
 */
export interface GeometryView {
  readonly pos: Float32Array;
  readonly norm: Float32Array;
  readonly col: Float32Array;
  readonly em: Float32Array;
  readonly sway: Float32Array;
  readonly idx: Uint16Array | Uint32Array;
  readonly vertCount: number;
  readonly indexCount: number;
}

const VIEW_CACHE = new WeakMap<THREE.BufferGeometry, GeometryView>();

export function getGeometryView(geo: THREE.BufferGeometry): GeometryView {
  const existing = VIEW_CACHE.get(geo);
  if (existing) return existing;

  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
  const normAttr = geo.getAttribute('normal') as THREE.BufferAttribute;
  const colAttr = geo.getAttribute('color') as THREE.BufferAttribute;
  const emAttr = geo.getAttribute('aEmissive') as THREE.BufferAttribute;
  const swAttr = geo.getAttribute('aSway') as THREE.BufferAttribute;
  const idxAttr = geo.getIndex();

  const vertCount = posAttr.count;
  const idxArr: Uint16Array | Uint32Array = idxAttr
    ? (idxAttr.array as Uint16Array | Uint32Array)
    : (() => {
        const arr = new Uint32Array(vertCount);
        for (let i = 0; i < vertCount; i++) arr[i] = i;
        return arr;
      })();

  const view: GeometryView = {
    pos: posAttr.array as Float32Array,
    norm: normAttr.array as Float32Array,
    col: colAttr.array as Float32Array,
    em: emAttr.array as Float32Array,
    sway: swAttr.array as Float32Array,
    idx: idxArr,
    vertCount,
    indexCount: idxArr.length,
  };
  VIEW_CACHE.set(geo, view);
  return view;
}

/**
 * Zero-allocation pre-allocated dynamic merged mesh batch.
 * Renders dozens of distinct architectural silhouettes or hundreds of articulated
 * moving units in a SINGLE guaranteed WebGL2 draw call (zero WEBGL_multi_draw risk!).
 */
export class DynamicGeometryBatch {
  public readonly geometry: THREE.BufferGeometry;
  public readonly mesh: THREE.Mesh;

  private readonly maxVerts: number;
  private readonly maxIndices: number;
  private readonly posArr: Float32Array;
  private readonly normArr: Float32Array;
  private readonly colArr: Float32Array;
  private readonly emArr: Float32Array;
  private readonly swayArr: Float32Array;
  private readonly idxArr: Uint32Array;

  private readonly posAttr: THREE.BufferAttribute;
  private readonly normAttr: THREE.BufferAttribute;
  private readonly colAttr: THREE.BufferAttribute;
  private readonly emAttr: THREE.BufferAttribute;
  private readonly swayAttr: THREE.BufferAttribute;
  private readonly idxAttr: THREE.BufferAttribute;

  private vertCount = 0;
  private indexCount = 0;

  constructor(
    maxVerts: number,
    maxIndices: number,
    material: THREE.Material,
    options: { castShadow?: boolean; receiveShadow?: boolean; dynamicUsage?: boolean; name?: string } = {},
  ) {
    this.maxVerts = maxVerts;
    this.maxIndices = maxIndices;

    this.posArr = new Float32Array(maxVerts * 3);
    this.normArr = new Float32Array(maxVerts * 3);
    this.colArr = new Float32Array(maxVerts * 3);
    this.emArr = new Float32Array(maxVerts);
    this.swayArr = new Float32Array(maxVerts);
    this.idxArr = new Uint32Array(maxIndices);

    const usage = options.dynamicUsage ? THREE.DynamicDrawUsage : THREE.StaticDrawUsage;

    this.posAttr = new THREE.BufferAttribute(this.posArr, 3);
    this.normAttr = new THREE.BufferAttribute(this.normArr, 3);
    this.colAttr = new THREE.BufferAttribute(this.colArr, 3);
    this.emAttr = new THREE.BufferAttribute(this.emArr, 1);
    this.swayAttr = new THREE.BufferAttribute(this.swayArr, 1);
    this.idxAttr = new THREE.BufferAttribute(this.idxArr, 1);

    this.posAttr.setUsage(usage);
    this.normAttr.setUsage(usage);
    this.colAttr.setUsage(usage);
    this.emAttr.setUsage(usage);
    this.swayAttr.setUsage(usage);
    this.idxAttr.setUsage(usage);

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', this.posAttr);
    this.geometry.setAttribute('normal', this.normAttr);
    this.geometry.setAttribute('color', this.colAttr);
    this.geometry.setAttribute('aEmissive', this.emAttr);
    this.geometry.setAttribute('aSway', this.swayAttr);
    this.geometry.setIndex(this.idxAttr);
    this.geometry.setDrawRange(0, 0);

    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.name = options.name ?? 'DynamicGeometryBatch';
    this.mesh.castShadow = options.castShadow ?? false;
    this.mesh.receiveShadow = options.receiveShadow ?? true;
    this.mesh.frustumCulled = false;
  }

  reset(): void {
    this.vertCount = 0;
    this.indexCount = 0;
  }

  get currentVertexCount(): number {
    return this.vertCount;
  }

  get currentIndexCount(): number {
    return this.indexCount;
  }

  /** Fast Y-rotated & scaled geometry append with optional linear tint and emissive boost. */
  append(
    geo: THREE.BufferGeometry,
    tx: number,
    ty: number,
    tz: number,
    rotY = 0,
    sx = 1,
    sy = 1,
    sz = 1,
    tintR = 1,
    tintG = 1,
    tintB = 1,
    emissiveAdd = 0,
  ): void {
    const view = getGeometryView(geo);
    const vCount = view.vertCount;
    const iCount = view.indexCount;
    if (this.vertCount + vCount > this.maxVerts || this.indexCount + iCount > this.maxIndices) {
      return;
    }

    const baseV = this.vertCount;
    const cosY = rotY === 0 ? 1 : Math.cos(rotY);
    const sinY = rotY === 0 ? 0 : Math.sin(rotY);

    const srcPos = view.pos;
    const srcNorm = view.norm;
    const srcCol = view.col;
    const srcEm = view.em;
    const srcSw = view.sway;

    const dstPos = this.posArr;
    const dstNorm = this.normArr;
    const dstCol = this.colArr;
    const dstEm = this.emArr;
    const dstSw = this.swayArr;

    for (let i = 0; i < vCount; i++) {
      const i3 = i * 3;
      const o = baseV + i;
      const o3 = o * 3;

      const lx = srcPos[i3] * sx;
      const ly = srcPos[i3 + 1] * sy;
      const lz = srcPos[i3 + 2] * sz;

      dstPos[o3] = lx * cosY + lz * sinY + tx;
      dstPos[o3 + 1] = ly + ty;
      dstPos[o3 + 2] = -lx * sinY + lz * cosY + tz;

      const lnx = srcNorm[i3];
      const lny = srcNorm[i3 + 1];
      const lnz = srcNorm[i3 + 2];
      dstNorm[o3] = lnx * cosY + lnz * sinY;
      dstNorm[o3 + 1] = lny;
      dstNorm[o3 + 2] = -lnx * sinY + lnz * cosY;

      dstCol[o3] = srcCol[i3] * tintR;
      dstCol[o3 + 1] = srcCol[i3 + 1] * tintG;
      dstCol[o3 + 2] = srcCol[i3 + 2] * tintB;

      dstEm[o] = srcEm[i] + emissiveAdd;
      dstSw[o] = srcSw[i];
    }

    const srcIdx = view.idx;
    const dstIdx = this.idxArr;
    const baseI = this.indexCount;
    for (let i = 0; i < iCount; i++) {
      dstIdx[baseI + i] = baseV + srcIdx[i];
    }

    this.vertCount += vCount;
    this.indexCount += iCount;
  }

  /**
   * Articulated local-part append: rotates part locally by (rx, ryLocal, rz), offsets by (ox, oy, oz)
   * inside parent frame, then rotates by parent `parentYaw` and translates to (px, py, pz).
   * Zero allocations — drives swinging legs/arms, flapping wings, wagging tails, and grazing heads!
   */
  appendArticulated(
    geo: THREE.BufferGeometry,
    px: number,
    py: number,
    pz: number,
    parentYaw: number,
    ox: number,
    oy: number,
    oz: number,
    rx: number,
    rz: number,
    sx = 1,
    sy = 1,
    sz = 1,
    tintR = 1,
    tintG = 1,
    tintB = 1,
    emissiveAdd = 0,
  ): void {
    const view = getGeometryView(geo);
    const vCount = view.vertCount;
    const iCount = view.indexCount;
    if (this.vertCount + vCount > this.maxVerts || this.indexCount + iCount > this.maxIndices) {
      return;
    }

    const baseV = this.vertCount;
    const cosP = Math.cos(parentYaw);
    const sinP = Math.sin(parentYaw);
    const hasRx = rx !== 0;
    const hasRz = rz !== 0;
    const cosX = hasRx ? Math.cos(rx) : 1;
    const sinX = hasRx ? Math.sin(rx) : 0;
    const cosZ = hasRz ? Math.cos(rz) : 1;
    const sinZ = hasRz ? Math.sin(rz) : 0;

    const srcPos = view.pos;
    const srcNorm = view.norm;
    const srcCol = view.col;
    const srcEm = view.em;
    const srcSw = view.sway;

    const dstPos = this.posArr;
    const dstNorm = this.normArr;
    const dstCol = this.colArr;
    const dstEm = this.emArr;
    const dstSw = this.swayArr;

    for (let i = 0; i < vCount; i++) {
      const i3 = i * 3;
      const o = baseV + i;
      const o3 = o * 3;

      let x = srcPos[i3] * sx;
      let y = srcPos[i3 + 1] * sy;
      let z = srcPos[i3 + 2] * sz;

      let nx = srcNorm[i3];
      let ny = srcNorm[i3 + 1];
      let nz = srcNorm[i3 + 2];

      if (hasRz) {
        const tx2 = x * cosZ - y * sinZ;
        const ty2 = x * sinZ + y * cosZ;
        x = tx2;
        y = ty2;
        const tnx = nx * cosZ - ny * sinZ;
        const tny = nx * sinZ + ny * cosZ;
        nx = tnx;
        ny = tny;
      }
      if (hasRx) {
        const ty2 = y * cosX - z * sinX;
        const tz2 = y * sinX + z * cosX;
        y = ty2;
        z = tz2;
        const tny = ny * cosX - nz * sinX;
        const tnz = ny * sinX + nz * cosX;
        ny = tny;
        nz = tnz;
      }

      x += ox;
      y += oy;
      z += oz;

      dstPos[o3] = x * cosP + z * sinP + px;
      dstPos[o3 + 1] = y + py;
      dstPos[o3 + 2] = -x * sinP + z * cosP + pz;

      dstNorm[o3] = nx * cosP + nz * sinP;
      dstNorm[o3 + 1] = ny;
      dstNorm[o3 + 2] = -nx * sinP + nz * cosP;

      dstCol[o3] = srcCol[i3] * tintR;
      dstCol[o3 + 1] = srcCol[i3 + 1] * tintG;
      dstCol[o3 + 2] = srcCol[i3 + 2] * tintB;

      dstEm[o] = srcEm[i] + emissiveAdd;
      dstSw[o] = srcSw[i];
    }

    const srcIdx = view.idx;
    const dstIdx = this.idxArr;
    const baseI = this.indexCount;
    for (let i = 0; i < iCount; i++) {
      dstIdx[baseI + i] = baseV + srcIdx[i];
    }

    this.vertCount += vCount;
    this.indexCount += iCount;
  }

  commit(): void {
    this.geometry.setDrawRange(0, this.indexCount);
    this.mesh.visible = this.indexCount > 0;
    if (this.indexCount === 0) return;

    const v3 = this.vertCount * 3;
    this.posAttr.clearUpdateRanges();
    this.posAttr.addUpdateRange(0, v3);
    this.posAttr.needsUpdate = true;

    this.normAttr.clearUpdateRanges();
    this.normAttr.addUpdateRange(0, v3);
    this.normAttr.needsUpdate = true;

    this.colAttr.clearUpdateRanges();
    this.colAttr.addUpdateRange(0, v3);
    this.colAttr.needsUpdate = true;

    this.emAttr.clearUpdateRanges();
    this.emAttr.addUpdateRange(0, this.vertCount);
    this.emAttr.needsUpdate = true;

    this.swayAttr.clearUpdateRanges();
    this.swayAttr.addUpdateRange(0, this.vertCount);
    this.swayAttr.needsUpdate = true;

    this.idxAttr.clearUpdateRanges();
    this.idxAttr.addUpdateRange(0, this.indexCount);
    this.idxAttr.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
  }
}

export interface StorybookMaterialOptions {
  roughness?: number;
  metalness?: number;
  windStrength?: number;
  transparent?: boolean;
  opacity?: number;
  side?: THREE.Side;
  depthWrite?: boolean;
  isCavern?: boolean;
  cacheKey: string;
}

/**
 * Shared painterly storybook MeshStandardMaterial patched cleanly via `onBeforeCompile`.
 * Reads `@render-world`'s live `LightingUniforms` for:
 * - Rolling GPU wind sway waves (`uTime`, `uWindDir`, `uWindSpeed`, `aSway`)
 * - Rain wetness darkening & wet shingle specular sheen (`uRainIntensity`)
 * - Moonlit Frost sparkling rim (`uFrostIntensity`)
 * - Cool twilight Miasma desaturation (`uFieldTex.g`)
 * - O(1) 200+ island lantern & cavern crystal bounce illumination (`uLightmapTex`)
 * - Selective HDR emissive bloom cores (`aEmissive`, blooming cleanly above threshold 0.92!)
 * - Thunderstorm lightning rim flash (`uLightningFlash`)
 */
export function createStorybookMaterial(
  uniforms: LightingUniforms,
  opts: StorybookMaterialOptions,
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: opts.roughness ?? 0.84,
    metalness: opts.metalness ?? 0.04,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1.0,
    side: opts.side ?? THREE.FrontSide,
    depthWrite: opts.depthWrite ?? !(opts.transparent ?? false),
  });

  const windStrength = opts.windStrength ?? 1.0;
  const isCavernFlag = opts.isCavern ? 1.0 : 0.0;

  mat.customProgramCacheKey = () => `hh5_storybook_${opts.cacheKey}`;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uWindDir = uniforms.uWindDir;
    shader.uniforms.uWindSpeed = uniforms.uWindSpeed;
    shader.uniforms.uRainIntensity = uniforms.uRainIntensity;
    shader.uniforms.uFrostIntensity = uniforms.uFrostIntensity;
    shader.uniforms.uLightningFlash = uniforms.uLightningFlash;
    shader.uniforms.uReduceFlashes = uniforms.uReduceFlashes;
    shader.uniforms.uReducedMotion = uniforms.uReducedMotion;
    shader.uniforms.uNightFactor = uniforms.uNightFactor;
    shader.uniforms.uCavernBlend = uniforms.uCavernBlend;
    shader.uniforms.uWorldSize = uniforms.uWorldSize;
    shader.uniforms.uFieldTex = uniforms.uFieldTex;
    shader.uniforms.uLightmapTex = uniforms.uLightmapTex;
    shader.uniforms.uChemTex = uniforms.uChemTex;
    shader.uniforms.uWindScale = { value: windStrength };
    shader.uniforms.uIsCavernMat = { value: isCavernFlag };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aEmissive;
        attribute float aSway;
        uniform float uTime;
        uniform vec2 uWindDir;
        uniform float uWindSpeed;
        uniform float uReducedMotion;
        uniform float uWindScale;
        uniform float uIsCavernMat;
        varying float vEmissive;
        varying vec3 vStoryWorldPos;
        varying vec3 vStoryWorldNormal;
        `,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vEmissive = aEmissive;
        vec4 storyAnchorWorld = vec4(transformed, 1.0);
        vec3 storyObjNormal = objectNormal;
        #ifdef USE_INSTANCING
          storyAnchorWorld = instanceMatrix * storyAnchorWorld;
          storyObjNormal = mat3(instanceMatrix) * storyObjNormal;
        #endif
        storyAnchorWorld = modelMatrix * storyAnchorWorld;
        vStoryWorldNormal = normalize(mat3(modelMatrix) * storyObjNormal);

        if (aSway > 0.001 && uWindScale > 0.001 && uIsCavernMat < 0.5) {
          float motionDamp = mix(1.0, 0.28, clamp(uReducedMotion, 0.0, 1.0));
          float wSpd = max(0.08, uWindSpeed);
          vec2 wDir = length(uWindDir) > 0.001 ? normalize(uWindDir) : vec2(0.8, 0.6);
          float gustPhase = dot(storyAnchorWorld.xz, wDir) * 0.24 - uTime * (1.6 + wSpd * 3.4) * mix(1.0, 0.45, clamp(uReducedMotion, 0.0, 1.0));
          float gustWave = sin(gustPhase) * 0.55 + sin(gustPhase * 2.13 + storyAnchorWorld.x * 0.41) * 0.28 + 0.32;
          float flutter = sin(uTime * (4.2 + wSpd * 4.5) + storyAnchorWorld.x * 1.7 + storyAnchorWorld.z * 1.3) * 0.14;
          float swayMag = aSway * uWindScale * motionDamp * (0.12 + wSpd * 0.58) * (gustWave + flutter);
          vec2 worldDisp = wDir * swayMag;
          #ifdef USE_INSTANCING
            vec3 ax = instanceMatrix[0].xyz;
            vec3 az = instanceMatrix[2].xyz;
            float invX2 = 1.0 / max(dot(ax, ax), 0.0001);
            float invZ2 = 1.0 / max(dot(az, az), 0.0001);
            transformed.x += (ax.x * worldDisp.x + ax.z * worldDisp.y) * invX2;
            transformed.z += (az.x * worldDisp.x + az.z * worldDisp.y) * invZ2;
          #else
            transformed.x += worldDisp.x;
            transformed.z += worldDisp.y;
          #endif
          transformed.y -= min(0.18, swayMag * swayMag * 0.22);
          storyAnchorWorld.xz += worldDisp;
        }
        vStoryWorldPos = storyAnchorWorld.xyz;
        `,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uRainIntensity;
        uniform float uFrostIntensity;
        uniform float uLightningFlash;
        uniform float uReduceFlashes;
        uniform float uNightFactor;
        uniform float uCavernBlend;
        uniform vec2 uWorldSize;
        uniform sampler2D uFieldTex;
        uniform sampler2D uLightmapTex;
        uniform sampler2D uChemTex;
        uniform float uIsCavernMat;
        varying float vEmissive;
        varying vec3 vStoryWorldPos;
        varying vec3 vStoryWorldNormal;
        `,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec2 storyFieldUv = clamp(vStoryWorldPos.xz / max(uWorldSize, vec2(1.0)), 0.0, 1.0);
        vec4 storyField = texture2D(uFieldTex, storyFieldUv);
        vec3 storyLightmap = texture2D(uLightmapTex, storyFieldUv).rgb;
        vec4 storyChem = texture2D(uChemTex, storyFieldUv);
        float surfaceMask = 1.0 - max(uCavernBlend, uIsCavernMat);
        float upFace = smoothstep(0.20, 0.88, vStoryWorldNormal.y);

        if (vEmissive < 0.05) {
          float wetAmt = max(uRainIntensity * 0.85, storyField.r * 0.65) * surfaceMask;
          diffuseColor.rgb *= mix(1.0, 0.74, wetAmt * (0.45 + 0.55 * upFace));

          float miasmaAmt = storyField.g * surfaceMask;
          float luma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
          vec3 shroudedCol = vec3(luma * 0.62, luma * 0.66, luma * 0.94);
          diffuseColor.rgb = mix(diffuseColor.rgb, shroudedCol, miasmaAmt * 0.52);

          float localFrost = max(uFrostIntensity, storyChem.g * 0.72);
          float frostAmt = localFrost * surfaceMask * upFace * clamp(0.45 + vStoryWorldPos.y * 0.07, 0.45, 1.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.74, 0.87, 0.99), frostAmt * 0.46);
        }
        `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float wetRoughMask = uRainIntensity * (1.0 - max(uCavernBlend, uIsCavernMat)) * smoothstep(0.18, 0.85, vStoryWorldNormal.y);
        roughnessFactor = mix(roughnessFactor, 0.22, wetRoughMask * 0.85);
        `,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float glowTimeBoost = mix(0.68, 1.48, max(uNightFactor, max(uCavernBlend, uIsCavernMat)));
        totalEmissiveRadiance += storyLightmap * diffuseColor.rgb * mix(0.38, 1.12, max(uNightFactor, max(uCavernBlend, uIsCavernMat)));
        // Subtle warm ground-bounce glow on props/flora near active fires & bonfires (uChemTex.b)
        totalEmissiveRadiance += vec3(0.42, 0.20, 0.05) * storyChem.b * (1.0 - max(uCavernBlend, uIsCavernMat)) * (1.0 - upFace * 0.45) * 0.35;
        if (vEmissive > 0.01) {
          totalEmissiveRadiance += diffuseColor.rgb * vEmissive * glowTimeBoost;
        }
        float flashGuard = 1.0 - clamp(uReduceFlashes, 0.0, 1.0);
        totalEmissiveRadiance += vec3(0.55, 0.72, 0.98) * uLightningFlash * flashGuard * (1.0 - max(uCavernBlend, uIsCavernMat)) * smoothstep(0.25, 0.92, vStoryWorldNormal.y) * 0.34;
        `,
      );
  };

  return mat;
}
