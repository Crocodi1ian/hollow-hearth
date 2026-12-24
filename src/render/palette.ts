import { getWarmthTier } from '../game/simulation.ts';
import { GameState, NightModifier, TileBiome } from '../game/types.ts';

export interface RGB {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export const PALETTE = {
  // Backdrop & Deep Woods (deep OLED true-black night contrast)
  skyDayTop: '#242042',
  skyDayBottom: '#1c2a33',
  skyDuskTop: '#271535',
  skyDuskBottom: '#171329',
  skyNightTop: '#070510',
  skyNightBottom: '#0b0c1c',
  skyHarvestNightTop: '#110b16',
  skyHarvestNightBottom: '#1a1118',
  skyBloodNightTop: '#13060f',
  skyBloodNightBottom: '#1b0915',

  forestFloorDay: '#1b2b29',
  forestFloorDusk: '#151b28',
  forestFloorNight: '#0b0f1b',
  forestFloorHarvestNight: '#14111a',
  forestFloorBloodNight: '#170c16',

  pineShadow: '#080a13',
  pineDark: '#162733',
  pineMid: '#213c47',
  pineLight: '#31575d',
  pineHighlight: '#477275',
  autumnOrange: '#d96b27',
  autumnGold: '#eab03c',
  autumnRed: '#b43e3a',

  // Clearing Grass & Moss (Homestead Core)
  grassDay: '#325140',
  grassDayAlt: '#2c493a',
  grassDayLight: '#42664d',
  grassDusk: '#273a3b',
  grassDuskAlt: '#223336',
  grassNight: '#1b2933',
  grassNightAlt: '#17232d',
  cloverLight: '#5a8258',

  // Micro-Biome Grass Tints
  meadowDay: '#2d4b40',
  meadowDayAlt: '#274339',
  meadowDusk: '#23363a',
  meadowNight: '#182632',

  fertileDay: '#3f623d',
  fertileDayAlt: '#385836',
  fertileDusk: '#324838',
  fertileNight: '#233431',
  fertileLoamGold: '#8da85a',
  fertileSparkle: '#f4dc84',

  deepWoodsDay: '#223b37',
  deepWoodsDayAlt: '#1d3431',
  deepWoodsDusk: '#1c2b33',
  deepWoodsNight: '#131f2b',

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

  // Cozy-Spooky Magic & Landmarks
  spectralMint: '#76f7df',
  wispTeal: '#46c7ba',
  moonLavender: '#c9a7ff',
  moonBlue: '#8ec5ff',
  wardSilver: '#e3e8ff',
  brambleViolet: '#7c4c8a',
  brambleVine: '#4e7a4f',
  catHeartPink: '#ff9ebb',
  zoomiesGold: '#ffe57f',
  harvestMoonAmber: '#ffbf5e',
  bloodMoonCrimson: '#ff4f6d',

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
  veilDusk: '#251334',
  veilNight: '#070614',
  veilHarvestNight: '#120b16',
  veilBloodNight: '#140610',
  veilDawn: '#2c1937',

  // Mist Ribbons
  mistDay: '#b8d0cb',
  mistDusk: '#8f7eb5',
  mistNight: '#5d739e',
  mistHarvest: '#c99762',
  mistBlood: '#a84b68',

  // UI / Overlay Accents
  validGold: '#ffd166',
  invalidCoral: '#ff6b6b',
  waterBlue: '#6ec6ff',
  frostViolet: '#a78bfa',
  white: '#ffffff',
  shadow: '#05040b',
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
  readonly nightModifier: NightModifier;
  readonly moonTintColor: string;
  readonly mistColor: string;
}

export interface BiomeGroundColors {
  readonly base: string;
  readonly alt: string;
  readonly accent: string;
  readonly patchAlpha: number;
}

export function getBiomeGroundColors(
  biome: TileBiome | undefined,
  mood: TimeMood,
): BiomeGroundColors {
  const effectiveBiome: TileBiome = biome ?? 'homestead';
  const dusk = mood.duskFactor;
  const night = mood.nightFactor;

  const tintNightModifier = (hex: string): string => {
    if (night <= 0.01 || mood.nightModifier === 'none') return hex;
    if (mood.nightModifier === 'harvest_moon') {
      return lerpHex(hex, '#3b2b20', 0.22 * night);
    }
    return lerpHex(hex, '#351828', 0.24 * night);
  };

  if (effectiveBiome === 'fertile_glade') {
    const dayToDusk = lerpHex(PALETTE.fertileDay, PALETTE.fertileDusk, dusk);
    const altDayToDusk = lerpHex(PALETTE.fertileDayAlt, PALETTE.fertileDusk, dusk);
    const base = tintNightModifier(lerpHex(dayToDusk, PALETTE.fertileNight, night));
    const alt = tintNightModifier(lerpHex(altDayToDusk, '#1d2d2a', night));
    return {
      base,
      alt,
      accent: PALETTE.fertileLoamGold,
      patchAlpha: 0.2 * (1 - night * 0.45),
    };
  }

  if (effectiveBiome === 'meadow') {
    const dayToDusk = lerpHex(PALETTE.meadowDay, PALETTE.meadowDusk, dusk);
    const altDayToDusk = lerpHex(PALETTE.meadowDayAlt, PALETTE.grassDuskAlt, dusk);
    const base = tintNightModifier(lerpHex(dayToDusk, PALETTE.meadowNight, night));
    const alt = tintNightModifier(lerpHex(altDayToDusk, '#14202b', night));
    return {
      base,
      alt,
      accent: PALETTE.cloverLight,
      patchAlpha: 0.14 * (1 - night * 0.45),
    };
  }

  if (effectiveBiome === 'deep_woods' || effectiveBiome === 'forest_edge') {
    const dayToDusk = lerpHex(PALETTE.deepWoodsDay, PALETTE.deepWoodsDusk, dusk);
    const altDayToDusk = lerpHex(PALETTE.deepWoodsDayAlt, PALETTE.forestFloorDusk, dusk);
    const base = tintNightModifier(lerpHex(dayToDusk, PALETTE.deepWoodsNight, night));
    const alt = tintNightModifier(lerpHex(altDayToDusk, '#101a25', night));
    return {
      base,
      alt,
      accent: PALETTE.pineLight,
      patchAlpha: 0.16 * (1 - night * 0.4),
    };
  }

  // Default: cozy homestead core
  return {
    base: tintNightModifier(mood.grassColor),
    alt: tintNightModifier(mood.grassAltColor),
    accent: PALETTE.grassDayLight,
    patchAlpha: 0.14 * (1 - night * 0.45),
  };
}

/**
 * Quantizes continuous time-of-day mood into 12 discrete buckets so static
 * offscreen terrain caches repaint smoothly without thrashing every frame.
 */
export function getMoodBucketKey(mood: TimeMood): string {
  if (mood.nightFactor >= 0.99) {
    return `night:${mood.nightModifier}`;
  }
  const bucket = Math.round(clamp(mood.duskFactor, 0, 1) * 10);
  return `day:${bucket}`;
}

export function computeTimeMood(state: GameState): TimeMood {
  const modifier: NightModifier = state.nightModifier ?? 'none';

  if (state.phase === 'night') {
    const warmthTier = getWarmthTier(state.cabin.warmth);
    const baseDark = warmthTier === 'toasty' ? 0.65 : 0.73;

    if (modifier === 'harvest_moon') {
      return {
        duskFactor: 1,
        nightFactor: 1,
        darknessAlpha: clamp(baseDark - 0.03, 0.62, 0.74),
        veilColor: PALETTE.veilHarvestNight,
        grassColor: lerpHex(PALETTE.grassNight, '#332722', 0.26),
        grassAltColor: lerpHex(PALETTE.grassNightAlt, '#2a201d', 0.26),
        forestFloorColor: PALETTE.forestFloorHarvestNight,
        backdropTop: PALETTE.skyHarvestNightTop,
        backdropBottom: PALETTE.skyHarvestNightBottom,
        gateWarning: 1,
        bloomStrength: 1.12,
        nightModifier: modifier,
        moonTintColor: PALETTE.harvestMoonAmber,
        mistColor: PALETTE.mistHarvest,
      };
    }

    if (modifier === 'blood_moon') {
      return {
        duskFactor: 1,
        nightFactor: 1,
        darknessAlpha: clamp(baseDark + 0.04, 0.66, 0.78),
        veilColor: PALETTE.veilBloodNight,
        grassColor: lerpHex(PALETTE.grassNight, '#301626', 0.3),
        grassAltColor: lerpHex(PALETTE.grassNightAlt, '#26121f', 0.3),
        forestFloorColor: PALETTE.forestFloorBloodNight,
        backdropTop: PALETTE.skyBloodNightTop,
        backdropBottom: PALETTE.skyBloodNightBottom,
        gateWarning: 1,
        bloomStrength: 1.06,
        nightModifier: modifier,
        moonTintColor: PALETTE.bloodMoonCrimson,
        mistColor: PALETTE.mistBlood,
      };
    }

    return {
      duskFactor: 1,
      nightFactor: 1,
      darknessAlpha: baseDark,
      veilColor: PALETTE.veilNight,
      grassColor: PALETTE.grassNight,
      grassAltColor: PALETTE.grassNightAlt,
      forestFloorColor: PALETTE.forestFloorNight,
      backdropTop: PALETTE.skyNightTop,
      backdropBottom: PALETTE.skyNightBottom,
      gateWarning: 1,
      bloomStrength: 1.0,
      nightModifier: 'none',
      moonTintColor: PALETTE.moonBlue,
      mistColor: PALETTE.mistNight,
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
      nightModifier: 'none',
      moonTintColor: PALETTE.hearthGold,
      mistColor: PALETTE.mistDay,
    };
  }

  // Day & Dusk ramp (last 20 seconds smoothly transition from Day -> Dusk)
  const rawDusk = state.dayTimeLeft > 20 ? 0 : clamp((20 - state.dayTimeLeft) / 20, 0, 1);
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
    gateWarning: clamp((dusk - 0.25) / 0.75, 0, 1),
    bloomStrength: lerp(0.22, 0.78, dusk),
    nightModifier: 'none',
    moonTintColor: lerpHex(PALETTE.hearthGold, PALETTE.moonLavender, dusk),
    mistColor: lerpHex(PALETTE.mistDay, PALETTE.mistDusk, dusk),
  };
}
