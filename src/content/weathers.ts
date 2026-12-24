import { s, type SchemaValidator } from '../core/schema.ts';
import { WEATHER_IDS, type WeatherId } from '../core/types.ts';

export interface WeatherDef {
  readonly id: WeatherId;
  readonly label: string;
  readonly shortLabel: string;
  readonly iconName: string;
  readonly pressureRange: readonly [number, number];
  readonly humidityRange: readonly [number, number];
  readonly windRange: readonly [number, number];
  readonly tempRangeC: readonly [number, number];
  readonly rainIntensity: number;
  readonly frostIntensity: number;
  readonly cloudCover: number;
  readonly fogDensityMult: number;
  readonly autoWatersCrops: boolean;
  readonly triggersShelter: boolean;
  readonly warmthDecayMult: number;
  readonly moraleDelta: number;
  readonly windmillEmberMult: number;
  readonly lightningEnabled: boolean;
  readonly minDay: number;
  readonly hudTintColor: string;
  readonly description: string;
}

export const WEATHER_DEF_SCHEMA: SchemaValidator<WeatherDef> = s.object({
  id: s.oneOf(WEATHER_IDS),
  label: s.string({ minLength: 1 }),
  shortLabel: s.string({ minLength: 1 }),
  iconName: s.string({ minLength: 1 }),
  pressureRange: s.tuple2(s.number({ min: 960, max: 1050 }), s.number({ min: 960, max: 1050 })),
  humidityRange: s.tuple2(s.number({ min: 0, max: 1 }), s.number({ min: 0, max: 1 })),
  windRange: s.tuple2(s.number({ min: 0, max: 1 }), s.number({ min: 0, max: 1 })),
  tempRangeC: s.tuple2(s.number({ min: -10, max: 35 }), s.number({ min: -10, max: 35 })),
  rainIntensity: s.number({ min: 0, max: 1 }),
  frostIntensity: s.number({ min: 0, max: 1 }),
  cloudCover: s.number({ min: 0, max: 1 }),
  fogDensityMult: s.number({ min: 0.2, max: 3 }),
  autoWatersCrops: s.boolean(),
  triggersShelter: s.boolean(),
  warmthDecayMult: s.number({ min: 0.5, max: 2 }),
  moraleDelta: s.int({ min: -15, max: 15 }),
  windmillEmberMult: s.number({ min: 0.5, max: 4 }),
  lightningEnabled: s.boolean(),
  minDay: s.int({ min: 1, max: 20 }),
  hudTintColor: s.string({ minLength: 4 }),
  description: s.string({ minLength: 1 }),
});

export const WEATHER_DEFS: readonly WeatherDef[] = [
  {
    id: 'golden_autumn',
    label: 'Crisp Golden Autumn',
    shortLabel: 'Golden',
    iconName: 'sun',
    pressureRange: [1018, 1028],
    humidityRange: [0.22, 0.45],
    windRange: [0.15, 0.35],
    tempRangeC: [11, 18],
    rainIntensity: 0,
    frostIntensity: 0,
    cloudCover: 0.15,
    fogDensityMult: 0.85,
    autoWatersCrops: false,
    triggersShelter: false,
    warmthDecayMult: 0.95,
    moraleDelta: 5,
    windmillEmberMult: 1.0,
    lightningEnabled: false,
    minDay: 1,
    hudTintColor: '#f6b756',
    description: 'Crisp sunlit autumn skies with gentle drifting maple leaves and peak villager cheer.',
  },
  {
    id: 'leaf_gale',
    label: 'Gusty Leaf Gales',
    shortLabel: 'Gale',
    iconName: 'wind',
    pressureRange: [1002, 1012],
    humidityRange: [0.4, 0.6],
    windRange: [0.7, 1.0],
    tempRangeC: [8, 14],
    rainIntensity: 0,
    frostIntensity: 0,
    cloudCover: 0.52,
    fogDensityMult: 1.15,
    autoWatersCrops: false,
    triggersShelter: false,
    warmthDecayMult: 1.1,
    moraleDelta: 0,
    windmillEmberMult: 2.0,
    lightningEnabled: false,
    minDay: 2,
    hudTintColor: '#ff9e42',
    description: 'Swirling amber gusts bend pines, double Windmill Embers, and drive Night Sea-Fog faster downwind.',
  },
  {
    id: 'coastal_mist',
    label: 'Rolling Coastal Mist',
    shortLabel: 'Mist',
    iconName: 'cloud-fog',
    pressureRange: [1010, 1018],
    humidityRange: [0.78, 0.95],
    windRange: [0.05, 0.25],
    tempRangeC: [6, 11],
    rainIntensity: 0,
    frostIntensity: 0,
    cloudCover: 0.68,
    fogDensityMult: 1.65,
    autoWatersCrops: false,
    triggersShelter: false,
    warmthDecayMult: 1.05,
    moraleDelta: 0,
    windmillEmberMult: 0.8,
    lightningEnabled: false,
    minDay: 2,
    hudTintColor: '#54e5d1',
    description: 'Low-altitude mist pools in valleys and marshes, hydrating coastal soil and summoning early Dusk Sea-Fog.',
  },
  {
    id: 'autumn_drizzle',
    label: 'Gentle Autumn Drizzle',
    shortLabel: 'Drizzle',
    iconName: 'cloud-drizzle',
    pressureRange: [998, 1008],
    humidityRange: [0.75, 0.92],
    windRange: [0.25, 0.5],
    tempRangeC: [7, 12],
    rainIntensity: 0.48,
    frostIntensity: 0,
    cloudCover: 0.8,
    fogDensityMult: 1.2,
    autoWatersCrops: true,
    triggersShelter: false,
    warmthDecayMult: 1.08,
    moraleDelta: 2,
    windmillEmberMult: 1.1,
    lightningEnabled: false,
    minDay: 2,
    hudTintColor: '#6ea8dc',
    description: 'Cozy rain patter automatically waters all outdoor crops and sprouts post-rain wildflowers & mushrooms.',
  },
  {
    id: 'thunderstorm',
    label: 'Autumn Thunderstorm',
    shortLabel: 'Storm',
    iconName: 'cloud-lightning',
    pressureRange: [985, 997],
    humidityRange: [0.9, 1.0],
    windRange: [0.75, 1.0],
    tempRangeC: [6, 11],
    rainIntensity: 1.0,
    frostIntensity: 0,
    cloudCover: 0.98,
    fogDensityMult: 1.45,
    autoWatersCrops: true,
    triggersShelter: true,
    warmthDecayMult: 1.25,
    moraleDelta: -4,
    windmillEmberMult: 1.6,
    lightningEnabled: true,
    minDay: 3,
    hudTintColor: '#7b93db',
    description: 'Heavy rain and lightning flashes drive villagers to shelter indoors or inside nearby Caves; Cabin warmth drains faster.',
  },
  {
    id: 'moonlit_frost',
    label: 'Moonlit Frost',
    shortLabel: 'Frost',
    iconName: 'snowflake',
    pressureRange: [1022, 1030],
    humidityRange: [0.18, 0.4],
    windRange: [0.05, 0.2],
    tempRangeC: [-2, 3],
    rainIntensity: 0,
    frostIntensity: 0.9,
    cloudCover: 0.12,
    fogDensityMult: 0.7,
    autoWatersCrops: false,
    triggersShelter: false,
    warmthDecayMult: 1.2,
    moraleDelta: 2,
    windmillEmberMult: 0.75,
    lightningEnabled: false,
    minDay: 3,
    hudTintColor: '#a8e6ff',
    description: 'Silver-blue frost rims highland peaks and shingled roofs; Frostleaf Mint thrives while unwarded highland crops slow.',
  },
];
