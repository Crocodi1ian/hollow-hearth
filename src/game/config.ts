import {
  BrewType,
  CABIN_TILES,
  COLS,
  CropType,
  FOREST_GATES,
  GameState,
  Inventory,
  MonsterType,
  ObstacleType,
  ResourceCost,
  ROWS,
  SAVE_VERSION,
  StructureType,
  Tile,
  TileKind,
  WaveSpawnEntry,
} from './types.ts';

export const DAY_DURATION_SECONDS = 75;
export const SPARK_COOLDOWN = 0.65;
export const SPARK_DAMAGE = 14;
export const STOKE_WOOD_COST = 3;
export const STOKE_EMBER_FALLBACK_COST = 4;
export const STOKE_WARMTH_GAIN = 30;
export const DAWN_WARMTH_DECAY = 18;
export const REPAIR_WOOD_COST = 3;
export const REPAIR_HP_GAIN = 35;
export const CAT_PET_EMBERS = 5;
export const CAT_PET_WARMTH = 15;
export const TORCH_AURA_RADIUS = 1.55;
export const MOONBLOOM_SLOW_RADIUS = 1.6;
export const MOONBLOOM_SLOW_AMOUNT = 0.2;
export const MOONBLOOM_LIGHT_RADIUS = 2.0;
export const CABIN_T3_DAMAGE_BONUS = 0.1;
export const CABIN_T4_WARD_INTERVAL = 2.5;
export const CABIN_T4_WARD_DAMAGE = 20;
export const CABIN_T4_WARD_RANGE = 4.6;
export const CAT_ZOOMIES_DAMAGE = 12;
export const CAT_ZOOMIES_COOLDOWN = 0.85;
export const SALVAGE_REFUND_RATE = 0.6;
export const BOSS_SUMMON_INTERVAL = 8.0;

export interface CropDef {
  type: CropType;
  name: string;
  seedCost: number;
  maxGrowth: number;
  regrows: boolean;
  unlockCabinLevel: number;
  harvestEmbers: number;
  harvestStone: number;
  wateredBonusEmbers: number;
  seedDropChance: number;
  inventoryKey: keyof Inventory;
  description: string;
}

export const CROP_DEFS: Record<CropType, CropDef> = {
  pumpkin: {
    type: 'pumpkin',
    name: 'Cinder Pumpkin',
    seedCost: 5,
    maxGrowth: 2,
    regrows: false,
    unlockCabinLevel: 1,
    harvestEmbers: 10,
    harvestStone: 0,
    wateredBonusEmbers: 0,
    seedDropChance: 0.4,
    inventoryKey: 'pumpkins',
    description: 'Warm autumn staple. Yields 1 Pumpkin, 10 Embers, and 40% chance of a spare seed.',
  },
  wispberry: {
    type: 'wispberry',
    name: 'Wisp Berry',
    seedCost: 10,
    maxGrowth: 2,
    regrows: true,
    unlockCabinLevel: 1,
    harvestEmbers: 8,
    harvestStone: 0,
    wateredBonusEmbers: 0,
    seedDropChance: 0,
    inventoryKey: 'ghostberries',
    description: 'Glowing bush that regrows after harvest. Yields 1 Ghostberry and 8 Embers.',
  },
  boneturnip: {
    type: 'boneturnip',
    name: 'Bone Turnip',
    seedCost: 14,
    maxGrowth: 2,
    regrows: false,
    unlockCabinLevel: 1,
    harvestEmbers: 22,
    harvestStone: 2,
    wateredBonusEmbers: 4,
    seedDropChance: 0,
    inventoryKey: 'boneturnips',
    description: 'Hardy root rich in embers and stone (+4 Embers if watered).',
  },
  moonbloom: {
    type: 'moonbloom',
    name: 'Moonbloom',
    seedCost: 18,
    maxGrowth: 2,
    regrows: true,
    unlockCabinLevel: 2,
    harvestEmbers: 16,
    harvestStone: 0,
    wateredBonusEmbers: 0,
    seedDropChance: 0,
    inventoryKey: 'moonblooms',
    description: 'Regrowing lunar flower. Mature blooms glow and slow nearby monsters by 20%.',
  },
};

export interface StructureLevelStats {
  damage: number;
  range: number;
  fireRate: number;
  splashRadius: number;
  slowAmount: number;
  slowDuration: number;
  stunDuration: number;
  knockback: number;
  lightRadius: number;
  maxHp: number;
  thorns: number;
  auraHaste: number;
  auraRadius: number;
  doubleHarvestBonus: number;
}

export interface StructureDef {
  type: StructureType;
  name: string;
  category: 'tower' | 'defense' | 'utility';
  cost: ResourceCost;
  unlockCabinLevel: number;
  maxLevel: number;
  lightColor: string;
  description: string;
  levels: readonly [StructureLevelStats, StructureLevelStats, StructureLevelStats];
}

function makeStats(partial: Partial<StructureLevelStats>): StructureLevelStats {
  return {
    damage: 0,
    range: 0,
    fireRate: 0,
    splashRadius: 0,
    slowAmount: 0,
    slowDuration: 0,
    stunDuration: 0,
    knockback: 0,
    lightRadius: 0,
    maxHp: 60,
    thorns: 0,
    auraHaste: 0,
    auraRadius: 0,
    doubleHarvestBonus: 0,
    ...partial,
  };
}

export const STRUCTURE_DEFS: Record<StructureType, StructureDef> = {
  candle: {
    type: 'candle',
    name: 'Candle Turret',
    category: 'tower',
    cost: { wood: 8, stone: 2, embers: 10 },
    unlockCabinLevel: 1,
    maxLevel: 3,
    lightColor: '#ffb84d',
    description: 'Rapid wax-flame bolts that light the surrounding path.',
    levels: [
      makeStats({ damage: 9, range: 2.8, fireRate: 1.8, lightRadius: 2.2, maxHp: 60 }),
      makeStats({ damage: 13, range: 3.05, fireRate: 2.0, lightRadius: 2.5, maxHp: 85 }),
      makeStats({ damage: 18, range: 3.3, fireRate: 2.25, lightRadius: 2.8, maxHp: 110 }),
    ],
  },
  pumpkin_cannon: {
    type: 'pumpkin_cannon',
    name: "Jack-o'-Cannon",
    category: 'tower',
    cost: { wood: 10, stone: 4, embers: 12 },
    unlockCabinLevel: 1,
    maxLevel: 3,
    lightColor: '#ff7b2e',
    description: 'Lobs blazing pumpkin mortars with fiery splash damage.',
    levels: [
      makeStats({ damage: 18, range: 3.1, fireRate: 0.72, splashRadius: 1.15, lightRadius: 2.6, maxHp: 65 }),
      makeStats({ damage: 26, range: 3.35, fireRate: 0.82, splashRadius: 1.35, lightRadius: 2.9, maxHp: 90 }),
      makeStats({ damage: 36, range: 3.6, fireRate: 0.92, splashRadius: 1.55, lightRadius: 3.2, maxHp: 120 }),
    ],
  },
  bramble_snare: {
    type: 'bramble_snare',
    name: 'Bramble Snare',
    category: 'tower',
    cost: { wood: 10, stone: 4, embers: 14 },
    unlockCabinLevel: 1,
    maxLevel: 3,
    lightColor: '#7fd18b',
    description: 'Pulses tangled thorns that damage and slow all nearby monsters.',
    levels: [
      makeStats({ damage: 6, range: 2.2, fireRate: 0.8, slowAmount: 0.4, slowDuration: 2.2, maxHp: 65 }),
      makeStats({ damage: 9, range: 2.45, fireRate: 0.9, slowAmount: 0.48, slowDuration: 2.6, maxHp: 90 }),
      makeStats({ damage: 13, range: 2.7, fireRate: 1.0, slowAmount: 0.55, slowDuration: 3.0, maxHp: 120 }),
    ],
  },
  lantern_spire: {
    type: 'lantern_spire',
    name: 'Lantern Spire',
    category: 'tower',
    cost: { wood: 10, stone: 6, embers: 18 },
    unlockCabinLevel: 1,
    maxLevel: 3,
    lightColor: '#76f7df',
    description: 'Long-range spectral homing bolts. Deals 1.5x damage to Wisps and Bosses.',
    levels: [
      makeStats({ damage: 22, range: 3.5, fireRate: 0.95, lightRadius: 3.2, maxHp: 70 }),
      makeStats({ damage: 32, range: 3.8, fireRate: 1.08, lightRadius: 3.6, maxHp: 95 }),
      makeStats({ damage: 44, range: 4.1, fireRate: 1.22, lightRadius: 4.0, maxHp: 125 }),
    ],
  },
  salt_bell: {
    type: 'salt_bell',
    name: 'Salt-Bell Ward',
    category: 'tower',
    cost: { wood: 12, stone: 8, embers: 22 },
    unlockCabinLevel: 2,
    maxLevel: 3,
    lightColor: '#e3e8ff',
    description: 'Rings a warding chime that damages, knocks back, and stuns nearby monsters.',
    levels: [
      makeStats({ damage: 14, range: 2.1, fireRate: 0.45, knockback: 0.7, stunDuration: 0.9, lightRadius: 1.8, maxHp: 75 }),
      makeStats({ damage: 21, range: 2.35, fireRate: 0.52, knockback: 0.85, stunDuration: 1.1, lightRadius: 2.1, maxHp: 100 }),
      makeStats({ damage: 30, range: 2.6, fireRate: 0.6, knockback: 1.0, stunDuration: 1.3, lightRadius: 2.4, maxHp: 130 }),
    ],
  },
  fence: {
    type: 'fence',
    name: 'Briar Fence',
    category: 'defense',
    cost: { wood: 4 },
    unlockCabinLevel: 1,
    maxLevel: 3,
    lightColor: '#000000',
    description: 'Redirects ground monsters. Upgrades to Spiked Iron with thorns reflection.',
    levels: [
      makeStats({ maxHp: 75, thorns: 0 }),
      makeStats({ maxHp: 140, thorns: 6 }),
      makeStats({ maxHp: 220, thorns: 12 }),
    ],
  },
  torch: {
    type: 'torch',
    name: 'Hearth Torch',
    category: 'utility',
    cost: { wood: 5, embers: 4 },
    unlockCabinLevel: 1,
    maxLevel: 3,
    lightColor: '#ffb347',
    description: 'Pushes back the night dark and grants +15% attack speed to adjacent towers.',
    levels: [
      makeStats({ lightRadius: 2.8, auraHaste: 0.15, auraRadius: TORCH_AURA_RADIUS, maxHp: 45 }),
      makeStats({ lightRadius: 3.4, auraHaste: 0.22, auraRadius: TORCH_AURA_RADIUS, maxHp: 60 }),
      makeStats({ lightRadius: 4.0, auraHaste: 0.3, auraRadius: TORCH_AURA_RADIUS, maxHp: 75 }),
    ],
  },
  scarecrow: {
    type: 'scarecrow',
    name: 'Scarecrow',
    category: 'utility',
    cost: { wood: 10, embers: 8, pumpkins: 1 },
    unlockCabinLevel: 1,
    maxLevel: 3,
    lightColor: '#ffd166',
    description: 'Auto-waters nearby crops at Dawn and grants +45% double harvest chance.',
    levels: [
      makeStats({ auraRadius: 2.1, doubleHarvestBonus: 0.45, lightRadius: 1.2, maxHp: 55 }),
      makeStats({ auraRadius: 2.5, doubleHarvestBonus: 0.6, lightRadius: 1.5, maxHp: 75 }),
      makeStats({ auraRadius: 3.0, doubleHarvestBonus: 0.75, lightRadius: 1.8, maxHp: 95 }),
    ],
  },
};

export function getStructureStats(type: StructureType, level: number): StructureLevelStats {
  const def = STRUCTURE_DEFS[type];
  const idx = Math.max(0, Math.min(def.levels.length - 1, level - 1));
  return def.levels[idx];
}

export function getUpgradeCost(type: StructureType, currentLevel: number): ResourceCost | null {
  const def = STRUCTURE_DEFS[type];
  if (currentLevel < 1 || currentLevel >= def.maxLevel) {
    return null;
  }
  if (type === 'fence') {
    if (currentLevel === 1) {
      return { wood: 4, stone: 4, embers: 6 };
    }
    return { wood: 6, stone: 7, embers: 12 };
  }

  const base = def.cost;
  if (currentLevel === 1) {
    return {
      wood: Math.round((base.wood ?? 0) * 0.9),
      stone: Math.round((base.stone ?? 0) * 1.1) + 1,
      embers: Math.round((base.embers ?? 0) * 1.15) + 4,
    };
  }
  return {
    wood: Math.round((base.wood ?? 0) * 1.4),
    stone: Math.round((base.stone ?? 0) * 1.8) + 3,
    embers: Math.round((base.embers ?? 0) * 1.9) + 10,
  };
}

export function getTotalInvestedCost(type: StructureType, level: number): Required<Pick<ResourceCost, 'wood' | 'stone' | 'embers' | 'pumpkins'>> {
  const base = STRUCTURE_DEFS[type].cost;
  let wood = base.wood ?? 0;
  let stone = base.stone ?? 0;
  let embers = base.embers ?? 0;
  const pumpkins = base.pumpkins ?? 0;

  for (let lv = 1; lv < level; lv++) {
    const upg = getUpgradeCost(type, lv);
    if (upg) {
      wood += upg.wood ?? 0;
      stone += upg.stone ?? 0;
      embers += upg.embers ?? 0;
    }
  }
  return { wood, stone, embers, pumpkins };
}

export function getSalvageRefund(type: StructureType, level: number): ResourceCost {
  const invested = getTotalInvestedCost(type, level);
  const refund: ResourceCost = {};
  if (invested.wood > 0) refund.wood = Math.round(invested.wood * SALVAGE_REFUND_RATE);
  if (invested.stone > 0) refund.stone = Math.round(invested.stone * SALVAGE_REFUND_RATE);
  if (invested.embers > 0) refund.embers = Math.round(invested.embers * SALVAGE_REFUND_RATE);
  if (invested.pumpkins > 0) refund.pumpkins = Math.round(invested.pumpkins * SALVAGE_REFUND_RATE);
  return refund;
}

export interface ObstacleDef {
  type: ObstacleType;
  name: string;
  maxHp: number;
  woodYield: number;
  stoneYield: number;
  emberYield: number;
  pumpkinSeedYield: number;
}

export const OBSTACLE_DEFS: Record<ObstacleType, ObstacleDef> = {
  wood: {
    type: 'wood',
    name: 'Fallen Log',
    maxHp: 2,
    woodYield: 4,
    stoneYield: 0,
    emberYield: 0,
    pumpkinSeedYield: 0,
  },
  stone: {
    type: 'stone',
    name: 'Mossy Boulder',
    maxHp: 2,
    woodYield: 0,
    stoneYield: 3,
    emberYield: 1,
    pumpkinSeedYield: 0,
  },
  bramble: {
    type: 'bramble',
    name: 'Wild Bramble',
    maxHp: 1,
    woodYield: 2,
    stoneYield: 0,
    emberYield: 0,
    pumpkinSeedYield: 1,
  },
};

export interface MonsterDef {
  type: MonsterType;
  name: string;
  maxHp: number;
  speed: number;
  damage: number;
  attackInterval: number;
  flying: boolean;
  emberDrop: number;
  woodDrop: number;
  stoneDrop: number;
  fenceMultiplier: number;
  nonLanternResist: number;
  lanternWeakness: number;
  description: string;
}

export const MONSTER_DEFS: Record<MonsterType, MonsterDef> = {
  imp: {
    type: 'imp',
    name: 'Hollow Imp',
    maxHp: 34,
    speed: 1.15,
    damage: 7,
    attackInterval: 1.1,
    flying: false,
    emberDrop: 4,
    woodDrop: 0,
    stoneDrop: 0,
    fenceMultiplier: 1,
    nonLanternResist: 0,
    lanternWeakness: 1,
    description: 'Mischievous lantern-chasing sprite from the autumn pines.',
  },
  bat: {
    type: 'bat',
    name: 'Dusk Bat',
    maxHp: 24,
    speed: 1.65,
    damage: 6,
    attackInterval: 1.0,
    flying: true,
    emberDrop: 4,
    woodDrop: 0,
    stoneDrop: 0,
    fenceMultiplier: 1,
    nonLanternResist: 0,
    lanternWeakness: 1,
    description: 'Swift nocturnal flyer that swoops straight over fences.',
  },
  mimic: {
    type: 'mimic',
    name: 'Pumpkin Mimic',
    maxHp: 95,
    speed: 0.72,
    damage: 14,
    attackInterval: 1.5,
    flying: false,
    emberDrop: 8,
    woodDrop: 0,
    stoneDrop: 2,
    fenceMultiplier: 1,
    nonLanternResist: 0,
    lanternWeakness: 1,
    description: 'Heavy gourd brute with a rocky shell. Drops Stone on defeat.',
  },
  wisp: {
    type: 'wisp',
    name: 'Lantern Wisp',
    maxHp: 48,
    speed: 1.25,
    damage: 9,
    attackInterval: 1.15,
    flying: true,
    emberDrop: 6,
    woodDrop: 0,
    stoneDrop: 0,
    fenceMultiplier: 1,
    nonLanternResist: 0.25,
    lanternWeakness: 1.5,
    description: 'Spectral phantom resistant to ordinary fire, but 1.5x weak to Lantern Spires & Hearth Sparks.',
  },
  hound: {
    type: 'hound',
    name: 'Bramble Hound',
    maxHp: 58,
    speed: 1.48,
    damage: 10,
    attackInterval: 0.95,
    flying: false,
    emberDrop: 6,
    woodDrop: 1,
    stoneDrop: 0,
    fenceMultiplier: 2,
    nonLanternResist: 0,
    lanternWeakness: 1,
    description: 'Fast thorn-backed hound that deals 2x damage to fences.',
  },
  stag_boss: {
    type: 'stag_boss',
    name: 'The Hollow Stag',
    maxHp: 460,
    speed: 0.62,
    damage: 24,
    attackInterval: 1.6,
    flying: false,
    emberDrop: 40,
    woodDrop: 6,
    stoneDrop: 6,
    fenceMultiplier: 1.5,
    nonLanternResist: 0,
    lanternWeakness: 1.5,
    description: 'Ancient autumn forest spirit. Summons Lantern Wisps every 8s and takes 1.5x damage from Lantern Spires.',
  },
};

export interface CabinTierDef {
  level: number;
  name: string;
  maxHp: number;
  maxEnergy: number;
  cost: ResourceCost | null;
  perk: string;
}

export const CABIN_TIERS: readonly CabinTierDef[] = [
  {
    level: 1,
    name: 'Drafty Shanty',
    maxHp: 100,
    maxEnergy: 12,
    cost: null,
    perk: 'Cozy starter hearth against the autumn dark.',
  },
  {
    level: 2,
    name: 'Lantern Cottage',
    maxHp: 160,
    maxEnergy: 15,
    cost: { wood: 24, stone: 14, embers: 35 },
    perk: 'Unlocks Moonbloom seeds & Salt-Bell Ward.',
  },
  {
    level: 3,
    name: 'Witchwood Manor',
    maxHp: 240,
    maxEnergy: 18,
    cost: { wood: 40, stone: 26, embers: 75 },
    perk: '+10% global tower damage.',
  },
  {
    level: 4,
    name: 'Hearth Sanctuary',
    maxHp: 340,
    maxEnergy: 22,
    cost: { wood: 60, stone: 40, embers: 130 },
    perk: 'Cabin hearth auto-fires golden ward sparks every 2.5s at night.',
  },
];

export interface BrewDef {
  type: BrewType;
  name: string;
  cost: ResourceCost;
  description: string;
}

export const BREW_DEFS: Record<BrewType, BrewDef> = {
  cider: {
    type: 'cider',
    name: 'Pumpkin Spice Cider',
    cost: { pumpkins: 2 },
    description: 'Refills Energy to max & grants +25% tower fire rate for this/next night.',
  },
  jam: {
    type: 'jam',
    name: 'Ghostberry Jam',
    cost: { ghostberries: 2 },
    description: 'Heals Cabin +55 HP & gives Bramble Zoomies (scoops drops & swipes monsters for 12 dmg).',
  },
  incense: {
    type: 'incense',
    name: 'Warding Incense',
    cost: { moonblooms: 1, wood: 4 },
    description: 'Slows all monsters by 20% for this/next night.',
  },
};

export function nextRand(state: { rngState: number }): number {
  let t = (state.rngState + 0x6d2b79f5) | 0;
  state.rngState = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const RESERVED_CLEAR_TRAIL_KEYS = new Set<string>([
  '4,1', '4,2', '4,3', // North trail
  '1,5', '1,4', '2,4', // West trail around starter torch (2,5)
  '7,5', '6,5',        // East trail
  '4,9', '4,8',        // South trail leading to porch
]);

const STARTER_TILLED_KEYS = new Set<string>([
  '2,6', '3,6', '5,6', '6,6', '3,7', '5,7',
]);

const STARTER_PUMPKIN_KEYS = new Set<string>(['3,6', '5,6']);

const PORCH_PATH_KEYS = new Set<string>(['4,6', '4,7']);

const CABIN_KEY_SET = new Set<string>(CABIN_TILES.map((t) => `${t.col},${t.row}`));
const GATE_KEY_SET = new Set<string>(FOREST_GATES.map((t) => `${t.col},${t.row}`));

export function isReservedTrailTile(col: number, row: number): boolean {
  return RESERVED_CLEAR_TRAIL_KEYS.has(`${col},${row}`);
}

export function createInitialState(seed = 20261031): GameState {
  const rngHolder = { rngState: seed | 0 };
  let nextEntityId = 1;

  const tiles: Tile[][] = [];
  const obstacleCandidates: Array<{ col: number; row: number }> = [];

  for (let row = 0; row < ROWS; row++) {
    const rowTiles: Tile[] = [];
    for (let col = 0; col < COLS; col++) {
      const key = `${col},${row}`;
      let kind: TileKind = 'clearing';

      if (CABIN_KEY_SET.has(key)) {
        kind = 'cabin';
      } else if (GATE_KEY_SET.has(key)) {
        kind = 'gate';
      } else if (col === 0 || col === COLS - 1 || row === 0 || row === ROWS - 1) {
        kind = 'forest';
      } else if (PORCH_PATH_KEYS.has(key)) {
        kind = 'porch_path';
      }

      const tilled = STARTER_TILLED_KEYS.has(key);
      const crop = STARTER_PUMPKIN_KEYS.has(key)
        ? {
            type: 'pumpkin' as CropType,
            growth: 1,
            maxGrowth: CROP_DEFS.pumpkin.maxGrowth,
            watered: true,
            wateredBonus: true,
          }
        : null;

      let structure = null;
      if (col === 2 && row === 5) {
        const torchStats = getStructureStats('torch', 1);
        structure = {
          id: nextEntityId++,
          type: 'torch' as StructureType,
          level: 1,
          hp: torchStats.maxHp,
          maxHp: torchStats.maxHp,
          cooldown: 0,
          lastAngle: 0,
          pulseTimer: 0,
        };
      }

      const decorVariant = Math.floor(nextRand(rngHolder) * 4);
      rowTiles.push({
        col,
        row,
        kind,
        tilled,
        obstacle: null,
        crop,
        structure,
        decorVariant,
      });

      if (
        kind === 'clearing' &&
        !tilled &&
        !structure &&
        !RESERVED_CLEAR_TRAIL_KEYS.has(key)
      ) {
        obstacleCandidates.push({ col, row });
      }
    }
    tiles.push(rowTiles);
  }

  // Deterministic Fisher-Yates shuffle on candidate clearing tiles
  for (let i = obstacleCandidates.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand(rngHolder) * (i + 1));
    const tmp = obstacleCandidates[i];
    obstacleCandidates[i] = obstacleCandidates[j];
    obstacleCandidates[j] = tmp;
  }

  // Place exactly 18 obstacles: 8 wood, 5 stone, 5 bramble
  const obstaclePool: ObstacleType[] = [
    'wood', 'wood', 'wood', 'wood', 'wood', 'wood', 'wood', 'wood',
    'stone', 'stone', 'stone', 'stone', 'stone',
    'bramble', 'bramble', 'bramble', 'bramble', 'bramble',
  ];

  for (let i = 0; i < obstaclePool.length && i < obstacleCandidates.length; i++) {
    const { col, row } = obstacleCandidates[i];
    const obsType = obstaclePool[i];
    const obsDef = OBSTACLE_DEFS[obsType];
    tiles[row][col].obstacle = {
      type: obsType,
      hp: obsDef.maxHp,
      maxHp: obsDef.maxHp,
    };
  }

  const tier1 = CABIN_TIERS[0];

  return {
    version: SAVE_VERSION,
    rngState: rngHolder.rngState,
    nextEntityId,
    day: 1,
    phase: 'day',
    dayTimeLeft: DAY_DURATION_SECONDS,
    dayDuration: DAY_DURATION_SECONDS,
    dayPaused: false,
    nightSpeed: 1,
    selectedSeed: 'pumpkin',
    resources: {
      wood: 18,
      stone: 10,
      embers: 30,
    },
    inventory: {
      pumpkins: 0,
      ghostberries: 0,
      boneturnips: 0,
      moonblooms: 0,
    },
    seeds: {
      pumpkin: 5,
      wispberry: 2,
      boneturnip: 0,
      moonbloom: 0,
    },
    energy: tier1.maxEnergy,
    maxEnergy: tier1.maxEnergy,
    cabin: {
      level: 1,
      hp: tier1.maxHp,
      maxHp: tier1.maxHp,
      warmth: 75,
      maxWarmth: 100,
      wardCooldown: 0,
    },
    cat: {
      x: 3.55,
      y: 5.95,
      homeX: 3.55,
      homeY: 5.95,
      pettedToday: false,
      moodTimer: 0,
      attackCooldown: 0,
      facingX: 1,
    },
    buffs: {
      ciderBuff: false,
      catZoomies: false,
      incenseBuff: false,
    },
    tiles,
    monsters: [],
    projectiles: [],
    drops: [],
    waveQueue: [],
    nightStats: {
      elapsed: 0,
      monstersDefeated: 0,
      embersCollected: 0,
      bossDefeated: false,
      totalWaveMonsters: 0,
    },
    sparkCooldown: 0,
    totalNightsSurvived: 0,
    totalMonstersDefeated: 0,
    trophyUnlocked: false,
    lastDawnSummary: null,
    events: [],
  };
}

export function getWaveForNight(night: number): WaveSpawnEntry[] {
  const n = Math.max(1, Math.floor(night));

  if (n === 1) {
    return [
      { delay: 0.6, type: 'imp', gateIndex: 3 },
      { delay: 3.0, type: 'imp', gateIndex: 0 },
      { delay: 5.6, type: 'imp', gateIndex: 1 },
      { delay: 8.2, type: 'imp', gateIndex: 2 },
      { delay: 11.0, type: 'imp', gateIndex: 3 },
      { delay: 13.8, type: 'imp', gateIndex: 0 },
    ];
  }

  if (n === 2) {
    return [
      { delay: 0.5, type: 'imp', gateIndex: 0 },
      { delay: 2.2, type: 'imp', gateIndex: 3 },
      { delay: 4.0, type: 'bat', gateIndex: 1 },
      { delay: 6.0, type: 'imp', gateIndex: 2 },
      { delay: 7.8, type: 'bat', gateIndex: 0 },
      { delay: 10.0, type: 'imp', gateIndex: 1 },
      { delay: 12.2, type: 'bat', gateIndex: 2 },
      { delay: 14.5, type: 'imp', gateIndex: 3 },
      { delay: 16.5, type: 'bat', gateIndex: 3 },
      { delay: 18.8, type: 'imp', gateIndex: 0 },
    ];
  }

  if (n === 3) {
    return [
      { delay: 0.5, type: 'imp', gateIndex: 3 },
      { delay: 2.0, type: 'imp', gateIndex: 0 },
      { delay: 3.8, type: 'bat', gateIndex: 1 },
      { delay: 5.8, type: 'mimic', gateIndex: 0 },
      { delay: 7.6, type: 'imp', gateIndex: 2 },
      { delay: 9.6, type: 'bat', gateIndex: 3 },
      { delay: 11.8, type: 'imp', gateIndex: 1 },
      { delay: 13.6, type: 'bat', gateIndex: 0 },
      { delay: 15.8, type: 'mimic', gateIndex: 3 },
      { delay: 18.0, type: 'imp', gateIndex: 2 },
      { delay: 20.0, type: 'bat', gateIndex: 1 },
      { delay: 22.0, type: 'imp', gateIndex: 0 },
    ];
  }

  if (n === 4) {
    return [
      { delay: 0.5, type: 'imp', gateIndex: 0 },
      { delay: 2.0, type: 'wisp', gateIndex: 1 },
      { delay: 3.8, type: 'bat', gateIndex: 2 },
      { delay: 5.5, type: 'imp', gateIndex: 3 },
      { delay: 7.4, type: 'mimic', gateIndex: 1 },
      { delay: 9.2, type: 'wisp', gateIndex: 0 },
      { delay: 11.0, type: 'bat', gateIndex: 3 },
      { delay: 12.8, type: 'imp', gateIndex: 2 },
      { delay: 14.6, type: 'bat', gateIndex: 0 },
      { delay: 16.4, type: 'mimic', gateIndex: 2 },
      { delay: 18.2, type: 'wisp', gateIndex: 3 },
      { delay: 20.2, type: 'imp', gateIndex: 1 },
      { delay: 22.0, type: 'bat', gateIndex: 2 },
      { delay: 24.0, type: 'imp', gateIndex: 0 },
    ];
  }

  if (n === 5) {
    return [
      { delay: 0.5, type: 'hound', gateIndex: 0 },
      { delay: 2.0, type: 'imp', gateIndex: 3 },
      { delay: 3.6, type: 'wisp', gateIndex: 1 },
      { delay: 5.2, type: 'hound', gateIndex: 2 },
      { delay: 7.0, type: 'mimic', gateIndex: 3 },
      { delay: 8.8, type: 'imp', gateIndex: 1 },
      { delay: 10.6, type: 'wisp', gateIndex: 0 },
      { delay: 12.4, type: 'hound', gateIndex: 1 },
      { delay: 14.4, type: 'imp', gateIndex: 2 },
      { delay: 16.2, type: 'wisp', gateIndex: 2 },
      { delay: 18.0, type: 'mimic', gateIndex: 0 },
      { delay: 20.0, type: 'hound', gateIndex: 3 },
      { delay: 21.8, type: 'imp', gateIndex: 0 },
      { delay: 23.8, type: 'wisp', gateIndex: 3 },
      { delay: 25.8, type: 'imp', gateIndex: 1 },
    ];
  }

  if (n === 6) {
    return [
      { delay: 0.5, type: 'hound', gateIndex: 1 },
      { delay: 1.8, type: 'bat', gateIndex: 0 },
      { delay: 3.2, type: 'imp', gateIndex: 3 },
      { delay: 4.8, type: 'wisp', gateIndex: 2 },
      { delay: 6.4, type: 'mimic', gateIndex: 0 },
      { delay: 8.0, type: 'hound', gateIndex: 2 },
      { delay: 9.6, type: 'bat', gateIndex: 3 },
      { delay: 11.2, type: 'imp', gateIndex: 1 },
      { delay: 12.8, type: 'wisp', gateIndex: 0 },
      { delay: 14.4, type: 'mimic', gateIndex: 3 },
      { delay: 16.0, type: 'hound', gateIndex: 0 },
      { delay: 17.6, type: 'bat', gateIndex: 1 },
      { delay: 19.2, type: 'imp', gateIndex: 2 },
      { delay: 20.8, type: 'wisp', gateIndex: 3 },
      { delay: 22.4, type: 'bat', gateIndex: 2 },
      { delay: 24.0, type: 'mimic', gateIndex: 1 },
      { delay: 25.6, type: 'hound', gateIndex: 3 },
      { delay: 27.2, type: 'wisp', gateIndex: 1 },
      { delay: 28.8, type: 'imp', gateIndex: 0 },
      { delay: 30.4, type: 'bat', gateIndex: 0 },
      { delay: 32.0, type: 'imp', gateIndex: 2 },
      { delay: 33.6, type: 'imp', gateIndex: 3 },
    ];
  }

  if (n === 7) {
    return [
      { delay: 0.6, type: 'imp', gateIndex: 1 },
      { delay: 2.0, type: 'bat', gateIndex: 2 },
      { delay: 3.8, type: 'stag_boss', gateIndex: 0 },
      { delay: 6.0, type: 'wisp', gateIndex: 3 },
      { delay: 8.2, type: 'hound', gateIndex: 1 },
      { delay: 10.4, type: 'imp', gateIndex: 2 },
      { delay: 12.6, type: 'mimic', gateIndex: 3 },
      { delay: 14.8, type: 'bat', gateIndex: 0 },
      { delay: 17.0, type: 'wisp', gateIndex: 1 },
      { delay: 19.2, type: 'hound', gateIndex: 2 },
      { delay: 21.4, type: 'imp', gateIndex: 0 },
      { delay: 23.6, type: 'mimic', gateIndex: 1 },
      { delay: 25.8, type: 'bat', gateIndex: 3 },
      { delay: 28.0, type: 'wisp', gateIndex: 2 },
      { delay: 30.2, type: 'imp', gateIndex: 3 },
    ];
  }

  // Night 8+: smooth deterministic scaling, boss every 5th night after 7 (12, 17, 22...)
  const entries: WaveSpawnEntry[] = [];
  const totalCount = 16 + (n - 7) * 3;
  const isBossNight = n >= 7 && (n - 7) % 5 === 0;
  const pool: MonsterType[] = ['imp', 'bat', 'hound', 'wisp', 'mimic'];

  if (isBossNight) {
    entries.push({ delay: 3.5, type: 'stag_boss', gateIndex: 0 });
    if (n >= 17) {
      entries.push({ delay: 14.0, type: 'stag_boss', gateIndex: 3 });
    }
  }

  let delay = 0.6;
  const step = Math.max(0.95, 1.85 - (n - 7) * 0.06);
  for (let i = 0; i < totalCount; i++) {
    const type = pool[(i * 3 + n) % pool.length];
    const gateIndex = (i + n) % FOREST_GATES.length;
    entries.push({ delay: Number(delay.toFixed(2)), type, gateIndex });
    delay += step;
  }

  entries.sort((a, b) => a.delay - b.delay);
  return entries;
}
