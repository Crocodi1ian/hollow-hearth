import { BIOME_DEFS } from '../content/biomes.ts';
import type { BiomeId, MoonModifier, Phase, WarmthTier } from '../core/types.ts';
import { BIOME_INDEX_TO_ID, TerrainId } from '../world/types.ts';

export interface RGB {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export interface BiomePaletteEntry {
  readonly id: BiomeId;
  readonly index: number;
  readonly reclaimedGround: string;
  readonly reclaimedGroundAlt: string;
  readonly reclaimedAccent: string;
  readonly reclaimedFoliage: string;
  readonly foggedGround: string;
  readonly foggedAccent: string;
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
  readonly oceanDeep: string;
  readonly oceanShallow: string;
  readonly foamColor: string;
  readonly gateWarning: number;
  readonly bloomStrength: number;
  readonly moonModifier: MoonModifier;
  readonly moonTintColor: string;
  readonly mistColor: string;
  readonly miasmaColor: string;
  readonly seaFogColor: string;
  readonly warmthGlowMult: number;
}

export interface MoodSnapshotInput {
  readonly phase: Phase;
  readonly clockHour: number;
  readonly moonModifier: MoonModifier;
  readonly warmthTier: WarmthTier;
  readonly lighthouseLit?: boolean;
}

export interface TerrainTileColors {
  readonly base: string;
  readonly alt: string;
  readonly accent: string;
  readonly foliage: string;
  readonly patchAlpha: number;
}

/**
 * OLED Storybook Palette for Hollow Hearth Rev 3.0.
 * Preserves Rev 2.0's deep OLED true-black night contrast and warm autumn hearth glow,
 * expanded for all 8 island biomes, dual-layer fog, coastal waters, and town life.
 */
export const PALETTE = {
  // Backdrop & Deep Ocean / Sky (deep OLED contrast)
  skyDayTop: '#1c2438',
  skyDayBottom: '#162534',
  skyDuskTop: '#271535',
  skyDuskBottom: '#171329',
  skyNightTop: '#060711',
  skyNightBottom: '#0a0d1c',
  skyHarvestNightTop: '#120b16',
  skyHarvestNightBottom: '#1b1219',
  skyBloodNightTop: '#14060f',
  skyBloodNightBottom: '#1d0a16',
  skySquallNightTop: '#070f1a',
  skySquallNightBottom: '#0c1a28',
  skyFestivalNightTop: '#181026',
  skyFestivalNightBottom: '#23162b',

  // Ocean & Shoreline
  oceanDeepDay: '#101829',
  oceanDeepDusk: '#0d1122',
  oceanDeepNight: '#050812',
  oceanShallowDay: '#1e3a54',
  oceanShallowDusk: '#192a42',
  oceanShallowNight: '#0c192b',
  oceanFoamDay: '#8fbcd4',
  oceanFoamDusk: '#7f8eb8',
  oceanFoamNight: '#4a7a8c',
  wetSandDay: '#3d3932',
  wetSandNight: '#1d2229',

  // Forest Floor & Clearing Foliage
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

  // Homestead Grass & Moss
  grassDay: '#3d4a35',
  grassDayAlt: '#34412e',
  grassDayLight: '#4f6444',
  grassDusk: '#2a3736',
  grassDuskAlt: '#243032',
  grassNight: '#19242d',
  grassNightAlt: '#151f28',
  cloverLight: '#688c58',

  // Cobblestone Path & Masonry
  pathDirt: '#5b4639',
  pathDirtEdge: '#47362d',
  cobbleLight: '#8c8694',
  cobbleMid: '#6e6878',
  cobbleDark: '#494452',
  cobbleGrout: '#35303d',
  pierWood: '#6b4c35',
  pierWoodDark: '#473122',

  stoneBase: '#7c7682',
  stoneLight: '#a69fb0',
  stoneDark: '#4e4957',
  stoneMoss: '#4f734e',

  // Farm Soil & Fertile Loam
  soilBase: '#523627',
  soilFurrow: '#382218',
  soilHighlight: '#6b4936',
  soilBorder: '#2f1d14',
  soilWetBase: '#33221a',
  soilWetFurrow: '#201410',
  soilWetSheen: '#587894',
  fertileLoamGold: '#b8964c',
  fertileSparkle: '#f4dc84',

  // Hearth, Warmth & Pumpkin Fire
  hearthCore: '#fff6d1',
  hearthGold: '#ffd166',
  candleAmber: '#ffb84d',
  hearthWarm: '#ff9e42',
  pumpkinBright: '#ff8533',
  pumpkinMid: '#e6601e',
  pumpkinDeep: '#a63a14',
  emberRed: '#ff5e5b',

  // Cozy-Spooky Magic, Witchstone & Shrines
  spectralMint: '#76f7df',
  wispTeal: '#46c7ba',
  seaSaltIce: '#8fdbe3',
  moonLavender: '#c9a7ff',
  moonBlue: '#8ec5ff',
  witchstonePurple: '#b85cff',
  witchstoneDeep: '#6a2ca8',
  wardSilver: '#e3e8ff',
  brambleViolet: '#7c4c8a',
  brambleVine: '#4e7a4f',
  catHeartPink: '#ff9ebb',
  zoomiesGold: '#ffe57f',
  harvestMoonAmber: '#ffbf5e',
  bloodMoonCrimson: '#ff4f6d',

  // Cabin & Township Architecture
  timberBase: '#70472c',
  timberLight: '#8e5e3d',
  timberDark: '#472a19',
  porchWood: '#825739',
  porchShadow: '#3f2518',
  roofDark: '#2e2640',
  roofMid: '#413559',
  roofLight: '#584a75',
  roofTeal: '#28454d',
  roofCrimson: '#692a31',
  roofMoss: '#4a6e4c',
  ironDark: '#262534',
  ironHighlight: '#55546d',
  brassGold: '#e6ba53',
  brassDark: '#9e7525',
  chimneySmoke: '#c4bed6',
  ruinAsh: '#3b3742',

  // Darkness / Lightmap Veils
  veilDay: '#1e1938',
  veilDusk: '#251334',
  veilNight: '#070614',
  veilHarvestNight: '#120b16',
  veilBloodNight: '#140610',
  veilSquallNight: '#060d18',
  veilFestivalNight: '#160d24',
  veilDawn: '#2c1937',

  // Dual-Layer Fog Colors
  miasmaBase: '#1b162b',
  miasmaWisp: '#5c4c7d',
  seaFogBase: '#1c4452',
  seaFogWisp: '#5eb8c4',
  seaFogBlood: '#592038',
  seaFogHarvest: '#6b4d2b',

  // Mist Ribbons
  mistDay: '#b8d0cb',
  mistDusk: '#8f7eb5',
  mistNight: '#5d739e',
  mistHarvest: '#c99762',
  mistBlood: '#a84b68',
  mistSquall: '#60a6b8',

  // UI / Overlay Accents
  validGold: '#ffd166',
  validMint: '#76f7df',
  invalidCoral: '#ff6b6b',
  waterBlue: '#6ec6ff',
  frostViolet: '#a78bfa',
  white: '#ffffff',
  shadow: '#05040b',
} as const;

/** Canonical 8-biome reclaimed & desaturated-miasma palettes derived from content registry. */
export const BIOME_PALETTES: Readonly<Record<BiomeId, BiomePaletteEntry>> = (() => {
  const map = {} as Record<BiomeId, BiomePaletteEntry>;
  for (const def of BIOME_DEFS) {
    map[def.id] = {
      id: def.id,
      index: def.index,
      reclaimedGround: def.paletteReclaimed.ground,
      reclaimedGroundAlt: def.paletteReclaimed.groundAlt,
      reclaimedAccent: def.paletteReclaimed.accent,
      reclaimedFoliage: def.paletteReclaimed.foliage,
      foggedGround: def.paletteFogged.ground,
      foggedAccent: def.paletteFogged.accent,
    };
  }
  return Object.freeze(map);
})();

const BIOME_PALETTE_BY_INDEX: readonly BiomePaletteEntry[] = BIOME_INDEX_TO_ID.map(
  (id) => BIOME_PALETTES[id],
);

export function getBiomePalette(biome: BiomeId | number): BiomePaletteEntry {
  if (typeof biome === 'number') {
    return BIOME_PALETTE_BY_INDEX[clamp(Math.floor(biome), 0, BIOME_PALETTE_BY_INDEX.length - 1)];
  }
  return BIOME_PALETTES[biome];
}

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

/** Packs RGBA (0..255) into a little-endian Uint32 pixel for ImageData buffers. */
export function packRgba32(r: number, g: number, b: number, a: number): number {
  return (
    ((clamp(Math.round(a), 0, 255) & 0xff) << 24) |
    ((clamp(Math.round(b), 0, 255) & 0xff) << 16) |
    ((clamp(Math.round(g), 0, 255) & 0xff) << 8) |
    (clamp(Math.round(r), 0, 255) & 0xff)
  ) >>> 0;
}

/**
 * Computes time-of-day and miasma-shifted ground colors for a tile's terrain & biome.
 * Reclaimed tiles radiate warm storybook autumn tones; shrouded tiles desaturate into cool slate.
 */
export function getTerrainColors(
  terrainId: number,
  biomeIndex: number,
  mood: TimeMood,
  miasmaDensity: number,
): TerrainTileColors {
  const bp = getBiomePalette(biomeIndex);
  const fogMix = clamp(miasmaDensity, 0, 1);
  const dusk = mood.duskFactor;
  const night = mood.nightFactor;

  if (terrainId === TerrainId.DEEP_OCEAN) {
    return {
      base: mood.oceanDeep,
      alt: lerpHex(mood.oceanDeep, mood.oceanShallow, 0.28),
      accent: mood.oceanShallow,
      foliage: mood.oceanShallow,
      patchAlpha: 0.16,
    };
  }

  if (terrainId === TerrainId.SHALLOW_WATER) {
    return {
      base: mood.oceanShallow,
      alt: lerpHex(mood.oceanShallow, mood.oceanDeep, 0.35),
      accent: mood.foamColor,
      foliage: mood.oceanDeep,
      patchAlpha: 0.22,
    };
  }

  let dayBase = bp.reclaimedGround;
  let dayAlt = bp.reclaimedGroundAlt;
  let accent = bp.reclaimedAccent;
  const foliage = bp.reclaimedFoliage;

  if (terrainId === TerrainId.CLIFF_ROCK) {
    dayBase = '#282530';
    dayAlt = '#1e1b26';
    accent = '#59516b';
  } else if (terrainId === TerrainId.SHOALS_BEACH && biomeIndex !== 7) {
    const shoals = BIOME_PALETTES.haunted_shoals;
    dayBase = shoals.reclaimedGround;
    dayAlt = shoals.reclaimedGroundAlt;
    accent = shoals.reclaimedAccent;
  }

  // Blend reclaimed warmth vs desaturated Miasma slate
  if (fogMix > 0.02) {
    dayBase = lerpHex(dayBase, bp.foggedGround, fogMix * 0.85);
    dayAlt = lerpHex(dayAlt, lerpHex(bp.foggedGround, '#12131a', 0.25), fogMix * 0.85);
    accent = lerpHex(accent, bp.foggedAccent, fogMix * 0.78);
  }

  // Apply dusk/night atmospheric grade
  const duskTarget = lerpHex(dayBase, '#202233', 0.32);
  const duskAltTarget = lerpHex(dayAlt, '#181a28', 0.35);
  let base = lerpHex(dayBase, duskTarget, dusk);
  let alt = lerpHex(dayAlt, duskAltTarget, dusk);

  if (night > 0.01) {
    let nightGrade = '#111624';
    if (mood.moonModifier === 'harvest_moon') nightGrade = '#291f1a';
    else if (mood.moonModifier === 'blood_moon') nightGrade = '#29101d';
    else if (mood.moonModifier === 'sea_squall') nightGrade = '#0c1c28';
    else if (mood.moonModifier === 'all_hallows') nightGrade = '#21152c';

    base = lerpHex(base, nightGrade, 0.42 * night);
    alt = lerpHex(alt, lerpHex(nightGrade, '#090a12', 0.3), 0.45 * night);
  }

  return {
    base,
    alt,
    accent,
    foliage,
    patchAlpha: lerp(0.18, 0.09, Math.max(night * 0.7, fogMix * 0.6)),
  };
}

/**
 * Quantizes continuous time-of-day mood into discrete buckets so offscreen
 * terrain chunk caches repaint smoothly without thrashing every frame.
 */
export function getMoodBucketKey(mood: TimeMood): string {
  if (mood.nightFactor >= 0.99) {
    return `night:${mood.moonModifier}`;
  }
  const bucket = Math.round(clamp(mood.duskFactor, 0, 1) * 10);
  return `day:${bucket}`;
}

/**
 * Pure presentation mood calculation from WorldSnapshot (zero sim-system imports).
 */
export function computeTimeMood(snapshot: MoodSnapshotInput): TimeMood {
  const modifier: MoonModifier = snapshot.moonModifier ?? 'none';
  const lighthouseBoost = snapshot.lighthouseLit ? 0.08 : 0;
  const warmthGlowMult =
    snapshot.warmthTier === 'toasty' ? 1.12 : snapshot.warmthTier === 'cozy' ? 1.0 : 0.88;

  if (snapshot.phase === 'night') {
    const baseDark =
      (snapshot.warmthTier === 'toasty' ? 0.63 : snapshot.warmthTier === 'cozy' ? 0.7 : 0.75) -
      lighthouseBoost;

    if (modifier === 'harvest_moon') {
      return {
        duskFactor: 1,
        nightFactor: 1,
        darknessAlpha: clamp(baseDark - 0.04, 0.54, 0.74),
        veilColor: PALETTE.veilHarvestNight,
        grassColor: lerpHex(PALETTE.grassNight, '#332722', 0.26),
        grassAltColor: lerpHex(PALETTE.grassNightAlt, '#2a201d', 0.26),
        forestFloorColor: PALETTE.forestFloorHarvestNight,
        backdropTop: PALETTE.skyHarvestNightTop,
        backdropBottom: PALETTE.skyHarvestNightBottom,
        oceanDeep: '#0a0a16',
        oceanShallow: '#1c2438',
        foamColor: '#c9a67a',
        gateWarning: 1,
        bloomStrength: 1.15,
        moonModifier: modifier,
        moonTintColor: PALETTE.harvestMoonAmber,
        mistColor: PALETTE.mistHarvest,
        miasmaColor: PALETTE.miasmaBase,
        seaFogColor: PALETTE.seaFogHarvest,
        warmthGlowMult,
      };
    }

    if (modifier === 'blood_moon') {
      return {
        duskFactor: 1,
        nightFactor: 1,
        darknessAlpha: clamp(baseDark + 0.04, 0.58, 0.78),
        veilColor: PALETTE.veilBloodNight,
        grassColor: lerpHex(PALETTE.grassNight, '#301626', 0.3),
        grassAltColor: lerpHex(PALETTE.grassNightAlt, '#26121f', 0.3),
        forestFloorColor: PALETTE.forestFloorBloodNight,
        backdropTop: PALETTE.skyBloodNightTop,
        backdropBottom: PALETTE.skyBloodNightBottom,
        oceanDeep: '#100612',
        oceanShallow: '#281226',
        foamColor: '#bf6b85',
        gateWarning: 1,
        bloomStrength: 1.08,
        moonModifier: modifier,
        moonTintColor: PALETTE.bloodMoonCrimson,
        mistColor: PALETTE.mistBlood,
        miasmaColor: '#1f1024',
        seaFogColor: PALETTE.seaFogBlood,
        warmthGlowMult,
      };
    }

    if (modifier === 'sea_squall') {
      return {
        duskFactor: 1,
        nightFactor: 1,
        darknessAlpha: clamp(baseDark + 0.02, 0.58, 0.76),
        veilColor: PALETTE.veilSquallNight,
        grassColor: lerpHex(PALETTE.grassNight, '#122933', 0.28),
        grassAltColor: lerpHex(PALETTE.grassNightAlt, '#0f2029', 0.28),
        forestFloorColor: '#091420',
        backdropTop: PALETTE.skySquallNightTop,
        backdropBottom: PALETTE.skySquallNightBottom,
        oceanDeep: '#06111c',
        oceanShallow: '#133245',
        foamColor: '#76c5d4',
        gateWarning: 1,
        bloomStrength: 1.05,
        moonModifier: modifier,
        moonTintColor: PALETTE.seaSaltIce,
        mistColor: PALETTE.mistSquall,
        miasmaColor: '#141a2b',
        seaFogColor: '#255c6e',
        warmthGlowMult,
      };
    }

    if (modifier === 'all_hallows') {
      return {
        duskFactor: 1,
        nightFactor: 1,
        darknessAlpha: clamp(baseDark - 0.12, 0.44, 0.62),
        veilColor: PALETTE.veilFestivalNight,
        grassColor: lerpHex(PALETTE.grassNight, '#33243b', 0.22),
        grassAltColor: lerpHex(PALETTE.grassNightAlt, '#281c30', 0.22),
        forestFloorColor: '#161124',
        backdropTop: PALETTE.skyFestivalNightTop,
        backdropBottom: PALETTE.skyFestivalNightBottom,
        oceanDeep: '#0d0c20',
        oceanShallow: '#242244',
        foamColor: '#ffd485',
        gateWarning: 0,
        bloomStrength: 1.25,
        moonModifier: modifier,
        moonTintColor: PALETTE.hearthGold,
        mistColor: PALETTE.mistHarvest,
        miasmaColor: PALETTE.miasmaBase,
        seaFogColor: '#3a345c',
        warmthGlowMult: warmthGlowMult * 1.15,
      };
    }

    if (modifier === 'peaceful_autumn') {
      return {
        duskFactor: 0.85,
        nightFactor: 1,
        darknessAlpha: clamp(baseDark - 0.14, 0.42, 0.58),
        veilColor: PALETTE.veilDusk,
        grassColor: lerpHex(PALETTE.grassDusk, PALETTE.grassNight, 0.55),
        grassAltColor: lerpHex(PALETTE.grassDuskAlt, PALETTE.grassNightAlt, 0.55),
        forestFloorColor: PALETTE.forestFloorDusk,
        backdropTop: PALETTE.skyDuskTop,
        backdropBottom: PALETTE.skyDuskBottom,
        oceanDeep: '#0a1020',
        oceanShallow: '#1b314a',
        foamColor: '#8db4cf',
        gateWarning: 0,
        bloomStrength: 1.05,
        moonModifier: modifier,
        moonTintColor: PALETTE.moonLavender,
        mistColor: PALETTE.mistDusk,
        miasmaColor: PALETTE.miasmaBase,
        seaFogColor: PALETTE.seaFogBase,
        warmthGlowMult,
      };
    }

    return {
      duskFactor: 1,
      nightFactor: 1,
      darknessAlpha: clamp(baseDark, 0.54, 0.76),
      veilColor: PALETTE.veilNight,
      grassColor: PALETTE.grassNight,
      grassAltColor: PALETTE.grassNightAlt,
      forestFloorColor: PALETTE.forestFloorNight,
      backdropTop: PALETTE.skyNightTop,
      backdropBottom: PALETTE.skyNightBottom,
      oceanDeep: PALETTE.oceanDeepNight,
      oceanShallow: PALETTE.oceanShallowNight,
      foamColor: PALETTE.oceanFoamNight,
      gateWarning: 1,
      bloomStrength: 1.0,
      moonModifier: 'none',
      moonTintColor: PALETTE.moonBlue,
      mistColor: PALETTE.mistNight,
      miasmaColor: PALETTE.miasmaBase,
      seaFogColor: PALETTE.seaFogBase,
      warmthGlowMult,
    };
  }

  if (snapshot.phase === 'dawn_summary') {
    return {
      duskFactor: 0.14,
      nightFactor: 0,
      darknessAlpha: 0.08,
      veilColor: PALETTE.veilDawn,
      grassColor: lerpHex(PALETTE.grassDay, PALETTE.grassDusk, 0.15),
      grassAltColor: lerpHex(PALETTE.grassDayAlt, PALETTE.grassDuskAlt, 0.15),
      forestFloorColor: lerpHex(PALETTE.forestFloorDay, PALETTE.forestFloorDusk, 0.15),
      backdropTop: lerpHex(PALETTE.skyDayTop, PALETTE.skyDuskTop, 0.2),
      backdropBottom: lerpHex(PALETTE.skyDayBottom, PALETTE.skyDuskBottom, 0.15),
      oceanDeep: lerpHex(PALETTE.oceanDeepDay, '#1b1a33', 0.2),
      oceanShallow: lerpHex(PALETTE.oceanShallowDay, '#3d3e5e', 0.2),
      foamColor: '#d9c6b8',
      gateWarning: 0,
      bloomStrength: 0.38,
      moonModifier: modifier,
      moonTintColor: PALETTE.hearthGold,
      mistColor: PALETTE.mistDay,
      miasmaColor: PALETTE.miasmaBase,
      seaFogColor: PALETTE.seaFogBase,
      warmthGlowMult,
    };
  }

  // Day (6:00 -> 17:30) and Dusk (17:30 -> 19:30) smooth atmospheric transition
  let rawDusk = 0;
  if (snapshot.phase === 'dusk') {
    rawDusk = 0.42 + clamp((snapshot.clockHour - 17.5) / 2.0, 0, 1) * 0.53;
  } else {
    // Late afternoon golden-to-dusk ramp starting at 15:00
    rawDusk = snapshot.clockHour <= 15.0 ? 0 : clamp((snapshot.clockHour - 15.0) / 2.5, 0, 1) * 0.42;
  }
  const dusk = smoothstep(clamp(rawDusk, 0, 1));

  return {
    duskFactor: dusk,
    nightFactor: 0,
    darknessAlpha: clamp(lerp(0.05, 0.5, dusk) - lighthouseBoost * 0.35, 0.03, 0.54),
    veilColor: lerpHex(PALETTE.veilDay, PALETTE.veilDusk, dusk),
    grassColor: lerpHex(PALETTE.grassDay, PALETTE.grassDusk, dusk),
    grassAltColor: lerpHex(PALETTE.grassDayAlt, PALETTE.grassDuskAlt, dusk),
    forestFloorColor: lerpHex(PALETTE.forestFloorDay, PALETTE.forestFloorDusk, dusk),
    backdropTop: lerpHex(PALETTE.skyDayTop, PALETTE.skyDuskTop, dusk),
    backdropBottom: lerpHex(PALETTE.skyDayBottom, PALETTE.skyDuskBottom, dusk),
    oceanDeep: lerpHex(PALETTE.oceanDeepDay, PALETTE.oceanDeepDusk, dusk),
    oceanShallow: lerpHex(PALETTE.oceanShallowDay, PALETTE.oceanShallowDusk, dusk),
    foamColor: lerpHex(PALETTE.oceanFoamDay, PALETTE.oceanFoamDusk, dusk),
    gateWarning: clamp((dusk - 0.35) / 0.65, 0, 1),
    bloomStrength: lerp(0.24, 0.82, dusk),
    moonModifier: modifier,
    moonTintColor: lerpHex(PALETTE.hearthGold, PALETTE.moonLavender, dusk),
    mistColor: lerpHex(PALETTE.mistDay, PALETTE.mistDusk, dusk),
    miasmaColor: PALETTE.miasmaBase,
    seaFogColor: PALETTE.seaFogBase,
    warmthGlowMult,
  };
}
