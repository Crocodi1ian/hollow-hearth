import { getWarmthTier } from '../game/simulation.ts';
import { GameState } from '../game/types.ts';

export interface RGB {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export const PALETTE = {
  // Backdrop & Deep Woods
  skyDayTop: '#242042',
  skyDayBottom: '#1c2a33',
  skyDuskTop: '#2b1838',
  skyDuskBottom: '#1c1830',
  skyNightTop: '#0a0a1c',
  skyNightBottom: '#111428',

  forestFloorDay: '#1b2b29',
  forestFloorDusk: '#171d2a',
  forestFloorNight: '#101522',

  pineShadow: '#0d1421',
  pineDark: '#162733',
  pineMid: '#213c47',
  pineLight: '#31575d',
  pineHighlight: '#477275',
  autumnOrange: '#d96b27',
  autumnGold: '#eab03c',
  autumnRed: '#b43e3a',

  // Clearing Grass & Moss
  grassDay: '#325140',
  grassDayAlt: '#2c493a',
  grassDayLight: '#42664d',
  grassDusk: '#273a3b',
  grassDuskAlt: '#223336',
  grassNight: '#1b2933',
  grassNightAlt: '#17232d',
  cloverLight: '#5a8258',

  // Porch Path & Stone
  pathDirt: '#5b4639',
  pathDirtEdge: '#47362d',
  stoneBase: '#7c7682',
  stoneLight: '#a69fb0',
  stoneDark: '#4e4957',
  stoneMoss: '#4f734e',

  // Farm Soil
  soilBase: '#523627',
  soilFurrow: '#382218',
  soilHighlight: '#6b4936',
  soilBorder: '#2f1d14',
  soilWetBase: '#33221a',
  soilWetFurrow: '#201410',
  soilWetSheen: '#587894',

  // Hearth, Warmth & Pumpkin Fire
  hearthCore: '#fff6d1',
  hearthGold: '#ffd166',
  candleAmber: '#ffb84d',
  hearthWarm: '#ff9e42',
  pumpkinBright: '#ff8533',
  pumpkinMid: '#e6601e',
  pumpkinDeep: '#a63a14',
  emberRed: '#ff5e5b',

  // Cozy-Spooky Magic
  spectralMint: '#76f7df',
  wispTeal: '#46c7ba',
  moonLavender: '#c9a7ff',
  moonBlue: '#8ec5ff',
  wardSilver: '#e3e8ff',
  brambleViolet: '#7c4c8a',
  brambleVine: '#4e7a4f',
  catHeartPink: '#ff9ebb',
  zoomiesGold: '#ffe57f',

  // Cabin & Architecture
  timberBase: '#70472c',
  timberLight: '#8e5e3d',
  timberDark: '#472a19',
  porchWood: '#825739',
  porchShadow: '#3f2518',
  roofDark: '#2e2640',
  roofMid: '#413559',
  roofLight: '#584a75',
  roofMoss: '#4a6e4c',
  ironDark: '#262534',
  ironHighlight: '#55546d',
  brassGold: '#e6ba53',
  brassDark: '#9e7525',
  chimneySmoke: '#c4bed6',

  // Darkness / Lightmap Veils
  veilDay: '#1e1938',
  veilDusk: '#2a1638',
  veilNight: '#09091c',
  veilDawn: '#301d3b',

  // UI / Overlay Accents
  validGold: '#ffd166',
  invalidCoral: '#ff6b6b',
  waterBlue: '#6ec6ff',
  frostViolet: '#a78bfa',
  white: '#ffffff',
  shadow: '#080714',
} as const;

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

const rgbCache = new Map<string, RGB>();

export function hexToRgb(hex: string): RGB {
  const cached = rgbCache.get(hex);
  if (cached) return cached;

  const trimmed = hex.trim();
  let r = 255;
  let g = 255;
  let b = 255;

  const rgbMatch = /^rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)/i.exec(trimmed);
  if (rgbMatch) {
    r = Math.round(Number(rgbMatch[1]));
    g = Math.round(Number(rgbMatch[2]));
    b = Math.round(Number(rgbMatch[3]));
  } else {
    const clean = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
    if (clean.length === 3) {
      r = parseInt(clean[0] + clean[0], 16);
      g = parseInt(clean[1] + clean[1], 16);
      b = parseInt(clean[2] + clean[2], 16);
    } else if (clean.length >= 6) {
      r = parseInt(clean.slice(0, 2), 16);
      g = parseInt(clean.slice(2, 4), 16);
      b = parseInt(clean.slice(4, 6), 16);
    }
  }

  const result: RGB = {
    r: Number.isFinite(r) ? clamp(r, 0, 255) : 255,
    g: Number.isFinite(g) ? clamp(g, 0, 255) : 255,
    b: Number.isFinite(b) ? clamp(b, 0, 255) : 255,
  };
  rgbCache.set(hex, result);
  return result;
}

export function rgbToCss(rgb: RGB, alpha = 1): string {
  const r = Math.round(clamp(rgb.r, 0, 255));
  const g = Math.round(clamp(rgb.g, 0, 255));
  const b = Math.round(clamp(rgb.b, 0, 255));
  if (alpha >= 0.999) {
    return `rgb(${r}, ${g}, ${b})`;
  }
  return `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1).toFixed(3)})`;
}

export function rgba(hex: string, alpha: number): string {
  return rgbToCss(hexToRgb(hex), alpha);
}

export function lerpHex(hexA: string, hexB: string, t: number, alpha = 1): string {
  const c = clamp(t, 0, 1);
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const r = Math.round(clamp(lerp(a.r, b.r, c), 0, 255));
  const g = Math.round(clamp(lerp(a.g, b.g, c), 0, 255));
  const bl = Math.round(clamp(lerp(a.b, b.b, c), 0, 255));
  if (alpha >= 0.999) {
    return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${bl.toString(16).padStart(2, '0')}`;
  }
  return rgbToCss({ r, g, b: bl }, alpha);
}

export interface TimeMood {
  readonly duskFactor: number;
  readonly nightFactor: number;
  readonly darknessAlpha: number;
  readonly veilColor: string;
  readonly grassColor: string;
  readonly grassAltColor: string;
  readonly forestFloorColor: string;
  readonly backdropTop: string;
  readonly backdropBottom: string;
  readonly gateWarning: number;
  readonly bloomStrength: number;
}

export function computeTimeMood(state: GameState): TimeMood {
  if (state.phase === 'night') {
    const warmthTier = getWarmthTier(state.cabin.warmth);
    const darknessAlpha = warmthTier === 'toasty' ? 0.66 : 0.74;
    return {
      duskFactor: 1,
      nightFactor: 1,
      darknessAlpha,
      veilColor: PALETTE.veilNight,
      grassColor: PALETTE.grassNight,
      grassAltColor: PALETTE.grassNightAlt,
      forestFloorColor: PALETTE.forestFloorNight,
      backdropTop: PALETTE.skyNightTop,
      backdropBottom: PALETTE.skyNightBottom,
      gateWarning: 1,
      bloomStrength: 1.0,
    };
  }

  if (state.phase === 'dawn_summary') {
    return {
      duskFactor: 0.14,
      nightFactor: 0,
      darknessAlpha: 0.09,
      veilColor: PALETTE.veilDawn,
      grassColor: lerpHex(PALETTE.grassDay, PALETTE.grassDusk, 0.15),
      grassAltColor: lerpHex(PALETTE.grassDayAlt, PALETTE.grassDuskAlt, 0.15),
      forestFloorColor: lerpHex(PALETTE.forestFloorDay, PALETTE.forestFloorDusk, 0.15),
      backdropTop: lerpHex(PALETTE.skyDayTop, PALETTE.skyDuskTop, 0.2),
      backdropBottom: lerpHex(PALETTE.skyDayBottom, PALETTE.skyDuskBottom, 0.15),
      gateWarning: 0,
      bloomStrength: 0.35,
    };
  }

  // Day & Dusk ramp (last 18 seconds smoothly transition from Day -> Dusk)
  const rawDusk = state.dayTimeLeft > 18 ? 0 : clamp((18 - state.dayTimeLeft) / 18, 0, 1);
  const dusk = smoothstep(rawDusk);

  return {
    duskFactor: dusk,
    nightFactor: 0,
    darknessAlpha: lerp(0.06, 0.48, dusk),
    veilColor: lerpHex(PALETTE.veilDay, PALETTE.veilDusk, dusk),
    grassColor: lerpHex(PALETTE.grassDay, PALETTE.grassDusk, dusk),
    grassAltColor: lerpHex(PALETTE.grassDayAlt, PALETTE.grassDuskAlt, dusk),
    forestFloorColor: lerpHex(PALETTE.forestFloorDay, PALETTE.forestFloorDusk, dusk),
    backdropTop: lerpHex(PALETTE.skyDayTop, PALETTE.skyDuskTop, dusk),
    backdropBottom: lerpHex(PALETTE.skyDayBottom, PALETTE.skyDuskBottom, dusk),
    gateWarning: clamp((dusk - 0.32) / 0.68, 0, 1),
    bloomStrength: lerp(0.22, 0.78, dusk),
  };
}
