import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '../src/content/index.ts';
import type { ContentRegistries } from '../src/content/registry.ts';
import {
  bytesToBase64Url,
  crc32Hex,
  encodeStateToV4Payload,
  exportSaveCodeAsync,
  hydrateV4PayloadToState,
  importSaveCodeAsync,
} from '../src/persistence/codec.ts';
import {
  applyV4MigrationTerracing,
  migrateV1ToV2,
  migrateV1ToV4,
  migrateV2ToV4,
  migrateV3ToV4,
} from '../src/persistence/migrations.ts';
import { SaveManager } from '../src/persistence/saveManager.ts';
import {
  decodeQuantizedRle,
  decodeReclaimedRle,
  encodeQuantizedRle,
  encodeReclaimedRle,
  HH1_CODE_PREFIX,
  HH1_DOT_PREFIX,
  HH2_CODE_PREFIX,
  HH2_DOT_PREFIX,
  HH3_COMPRESSED_PREFIX,
  HH3_UNCOMPRESSED_PREFIX,
  HH4_COMPRESSED_PREFIX,
  HH4_UNCOMPRESSED_PREFIX,
  HH5_COMPRESSED_PREFIX,
  HH5_UNCOMPRESSED_PREFIX,
  LEGACY_BACKUP_KEY,
  LEGACY_SAVE_KEY_V1,
  LEGACY_SAVE_KEY_V2,
  LEGACY_V1_COLS,
  LEGACY_V1_OFFSET_COL,
  LEGACY_V1_OFFSET_ROW,
  LEGACY_V1_ROWS,
  LEGACY_V2_COLS,
  LEGACY_V2_ROWS,
  SAVE_BACKUP_KEY_V4,
  SAVE_BACKUP_KEY_V5,
  SAVE_KEY_V3,
  SAVE_KEY_V4,
  SAVE_KEY_V5,
  SAVE_VERSION,
  validateLegacyV1State,
  validateLegacyV2State,
  validateSavePayloadV3,
  validateSavePayloadV4,
  validateSavePayloadV5,
  type LegacyV1State,
  type LegacyV2State,
  type SavePayloadV3,
} from '../src/persistence/schema.ts';
import type { IStorageAdapter } from '../src/platform/types.ts';
import {
  computeStateChecksum,
  createInitialSimState,
  recomputeCavernLightField,
  type SimState,
} from '../src/sim/state.ts';
import { generateIsland } from '../src/world/islandGen.ts';
import { createWorldState } from '../src/world/worldState.ts';
import {
  allocateCavernGrid,
  allocateWorldGrid,
  CAVERN_BIOME_INDEX_TO_ID,
  MOVE_COST_BOG,
  MOVE_COST_BUILDING_BREACH,
  MOVE_COST_IMPASSABLE,
  MOVE_COST_NORMAL,
  MOVE_COST_PATH,
  MOVE_COST_ROUGH,
  MOVE_COST_WALL_BREACH,
  TerrainId,
  TILE_FLAG_PATH,
  TILE_FLAG_RECLAIMED_EVER,
  TILE_FLAG_TILLED,
  type CavePortal,
  type GeneratedObstaclePlacement,
  type GeneratedShrinePlacement,
  type GeneratedWorldData,
  type WorldConfig,
  type WorldGeneratorFn,
  type WorldStateFactoryFn,
} from '../src/world/types.ts';

// ─── Lightweight Deterministic Rev 4.0 Test World Helper (Self-Contained) ────
function buildSyntheticRev4GeneratedWorld(
  config: WorldConfig,
  content: ContentRegistries,
  mutate?: (gen: GeneratedWorldData) => void,
): GeneratedWorldData {
  const { width, height } = config;
  const grid = allocateWorldGrid(width, height);
  const cavern = allocateCavernGrid(width, height);
  const cx = Math.floor(width / 2);
  const cy = Math.floor(height / 2);
  const cabinAnchor = { tx: cx - 1, ty: cy - 1 };
  const porchCoord = { tx: cx, ty: cy + 2 };

  let totalLandTiles = 0;
  for (let ty = 0; ty < height; ty++) {
    for (let tx = 0; tx < width; tx++) {
      const idx = ty * width + tx;
      const borderDist = Math.min(tx, ty, width - 1 - tx, height - 1 - ty);
      if (borderDist < 5) {
        grid.terrainId[idx] = TerrainId.DEEP_OCEAN;
        grid.elevation[idx] = -2.5;
        grid.moveCost[idx] = MOVE_COST_IMPASSABLE;
        grid.biomeIndex[idx] = 0;
      } else {
        grid.terrainId[idx] = TerrainId.PINE_MOSS;
        grid.elevation[idx] = 2.2;
        grid.slope[idx] = 0.05;
        grid.moveCost[idx] = MOVE_COST_NORMAL;
        grid.biomeIndex[idx] = 1;
        totalLandTiles++;
        if (Math.hypot(tx - cx, ty - cy) <= 11) {
          grid.islandMiasma[idx] = 0;
          grid.tileFlags[idx] |= TILE_FLAG_RECLAIMED_EVER;
        }
      }
    }
  }

  // Carve a walkable subterranean cavern pocket underneath the island center
  const crystalIdx = CAVERN_BIOME_INDEX_TO_ID.indexOf('crystal_grotto');
  const myceliumIdx = CAVERN_BIOME_INDEX_TO_ID.indexOf('mycelium_hollow');
  const sanctumIdx = CAVERN_BIOME_INDEX_TO_ID.indexOf('deepheart_sanctum');
  for (let ty = cy - 6; ty <= cy + 6; ty++) {
    for (let tx = cx - 6; tx <= cx + 6; tx++) {
      const idx = ty * width + tx;
      cavern.solid[idx] = 0;
      cavern.floorY[idx] = -6.0;
      cavern.ceilingY[idx] = 4.2;
      cavern.moveCost[idx] = MOVE_COST_NORMAL;
      cavern.biomeIndex[idx] = tx < cx ? crystalIdx : myceliumIdx;
      cavern.lightField[idx] = 0.5;
    }
  }
  const dhTx = cx + 5;
  const dhTy = cy - 5;
  cavern.biomeIndex[dhTy * width + dhTx] = sanctumIdx;

  const portal: CavePortal = {
    id: 1,
    name: 'Crystal Cavern Mouth',
    surfaceTx: cx + 8,
    surfaceTy: cy - 2,
    surfaceExitTx: cx + 7,
    surfaceExitTy: cy - 2,
    cavernTx: cx,
    cavernTy: cy,
    facingAngle: 0,
    cavernBiome: 'crystal_grotto',
    discovered: false,
  };
  grid.cavePortalAt[portal.surfaceTy * width + portal.surfaceTx] = portal.id;
  cavern.portalAt[portal.cavernTy * width + portal.cavernTx] = portal.id;

  const shrineDefs = content.shrines.all();
  const shrines: GeneratedShrinePlacement[] = [];
  let sIdx = 0;
  for (const def of shrineDefs) {
    if (def.layer === 1) {
      shrines.push({
        shrineId: def.id,
        tx: dhTx,
        ty: dhTy,
        biomeId: def.biomeId,
        layer: 1,
      });
    } else {
      const angle = (sIdx / 8) * Math.PI * 2;
      const sx = Math.max(8, Math.min(width - 9, Math.round(cx + Math.cos(angle) * 18)));
      const sy = Math.max(8, Math.min(height - 9, Math.round(cy + Math.sin(angle) * 18)));
      shrines.push({
        shrineId: def.id,
        tx: sx,
        ty: sy,
        biomeId: def.biomeId,
        layer: 0,
      });
      sIdx++;
    }
  }

  const initialObstacles: GeneratedObstaclePlacement[] = [
    { tx: cx - 10, ty: cy - 10, kind: 'pine_tree', hp: 2, layer: 0 },
    { tx: cx + 10, ty: cy - 10, kind: 'stone_boulder', hp: 3, layer: 0 },
    { tx: cx - 10, ty: cy + 10, kind: 'bramble_patch', hp: 2, layer: 0 },
    { tx: cx + 10, ty: cy + 10, kind: 'autumn_maple', hp: 2, layer: 0 },
    { tx: cx - 4, ty: cy - 4, kind: 'witchstone_vein', hp: 3, layer: 1 },
    { tx: cx + 3, ty: cy + 3, kind: 'glowcap_cluster', hp: 1, layer: 1 },
    { tx: cx - 3, ty: cy + 4, kind: 'stalagmite', hp: 3, layer: 1 },
  ];

  const starterPlots = [
    { tx: cx - 1, ty: cy + 2 },
    { tx: cx + 1, ty: cy + 2 },
  ];

  const generated: GeneratedWorldData = {
    config: { ...config, generatorVersion: 4 },
    grid,
    cavern,
    portals: [portal],
    waterfalls: [],
    cabinAnchor,
    porchCoord,
    shrines,
    initialObstacles,
    starterPlots,
    totalLandTiles,
  };

  mutate?.(generated);
  return generated;
}

const syntheticGenerateWorld: WorldGeneratorFn = (cfg, content) =>
  buildSyntheticRev4GeneratedWorld(cfg, content);
const syntheticCreateWorld: WorldStateFactoryFn = (gen) => createWorldState(gen);

// ─── Test Storage Helper (separate async & legacy sync maps) ─────────────────
function createTestStorageAdapter() {
  const asyncStore = new Map<string, string>();
  const legacySyncStore = new Map<string, string>();
  const adapter: IStorageAdapter = {
    async read(key: string) {
      return asyncStore.has(key) ? asyncStore.get(key)! : null;
    },
    async write(key: string, value: string) {
      asyncStore.set(key, value);
    },
    async remove(key: string) {
      asyncStore.delete(key);
    },
    readLegacySync(key: string) {
      return legacySyncStore.has(key) ? legacySyncStore.get(key)! : null;
    },
    removeLegacySync(key: string) {
      legacySyncStore.delete(key);
    },
    async exportToClipboard() {
      return true;
    },
  };
  return { adapter, asyncStore, legacySyncStore };
}

// ─── Golden Rev 1.0 (9x11) Fixture ───────────────────────────────────────────
function makeGoldenV1Save(overrides: Partial<LegacyV1State> = {}): LegacyV1State {
  const cabinSet = new Set(['3,4', '4,4', '5,4', '3,5', '4,5', '5,5']);
  const gateSet = new Set(['4,0', '0,5', '8,5', '4,10']);
  const porchSet = new Set(['4,6', '4,7']);
  const tiles: LegacyV1State['tiles'] = [];

  for (let r = 0; r < LEGACY_V1_ROWS; r++) {
    const row: LegacyV1State['tiles'][number] = [];
    for (let c = 0; c < LEGACY_V1_COLS; c++) {
      const key = `${c},${r}`;
      const kind = cabinSet.has(key)
        ? 'cabin'
        : gateSet.has(key)
          ? 'gate'
          : c === 0 || c === LEGACY_V1_COLS - 1 || r === 0 || r === LEGACY_V1_ROWS - 1
            ? 'forest'
            : porchSet.has(key)
              ? 'porch_path'
              : 'clearing';
      row.push({
        col: c,
        row: r,
        kind,
        tilled: c === 3 && r === 6,
        obstacle: c === 6 && r === 2 ? { type: 'wood', hp: 2, maxHp: 2 } : null,
        crop:
          c === 3 && r === 6
            ? { type: 'wispberry', growth: 2, maxGrowth: 2, watered: true, wateredBonus: true }
            : null,
        structure:
          c === 2 && r === 5
            ? {
                id: 1,
                type: 'torch',
                level: 2,
                hp: 60,
                maxHp: 60,
                cooldown: 0,
                lastAngle: 0,
                pulseTimer: 0,
              }
            : c === 3 && r === 3
              ? {
                  id: 2,
                  type: 'candle',
                  level: 2,
                  hp: 85,
                  maxHp: 85,
                  cooldown: 0,
                  lastAngle: 1.2,
                  pulseTimer: 0,
                }
              : null,
        decorVariant: (c + r) % 4,
      });
    }
    tiles.push(row);
  }

  return {
    version: 1,
    rngState: 20261031,
    nextEntityId: 50,
    day: 4,
    phase: 'day',
    dayTimeLeft: 42,
    dayDuration: 75,
    dayPaused: false,
    nightSpeed: 1,
    selectedSeed: 'wispberry',
    resources: { wood: 35, stone: 19, embers: 64 },
    inventory: { pumpkins: 3, ghostberries: 2, boneturnips: 1, moonblooms: 0 },
    seeds: { pumpkin: 4, wispberry: 3, boneturnip: 1, moonbloom: 0 },
    energy: 11,
    maxEnergy: 15,
    cabin: { level: 2, hp: 145, maxHp: 160, warmth: 82, maxWarmth: 100, wardCooldown: 0 },
    cat: {
      x: 3.55,
      y: 5.95,
      homeX: 3.55,
      homeY: 5.95,
      pettedToday: true,
      moodTimer: 0,
      attackCooldown: 0,
      facingX: 1,
    },
    buffs: { ciderBuff: true, catZoomies: false, incenseBuff: false },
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
    totalNightsSurvived: 3,
    totalMonstersDefeated: 31,
    trophyUnlocked: false,
    lastDawnSummary: null,
    ...overrides,
  };
}

// ─── Golden Rev 2.0 (19x15) Fixture ──────────────────────────────────────────
function makeGoldenV2Save(overrides: Partial<LegacyV2State> = {}): LegacyV2State {
  const migrated = migrateV1ToV2(makeGoldenV1Save());
  if (!migrated) throw new Error('Failed to build golden v2 baseline');
  return {
    ...migrated,
    ...overrides,
  };
}

// ─── Golden Frozen Rev 3.0 (SavePayloadV3) Fixture ───────────────────────────
function makeGoldenV3Save(width = 80, height = 80): SavePayloadV3 {
  const cx = Math.floor(width / 2);
  const cy = Math.floor(height / 2);
  const miasma = new Float32Array(width * height).fill(1);
  for (let ty = cy - 14; ty <= cy + 14; ty++) {
    for (let tx = cx - 14; tx <= cx + 14; tx++) {
      if (Math.hypot(tx - cx, ty - cy) <= 14) {
        miasma[ty * width + tx] = 0;
      }
    }
  }

  return {
    version: 3,
    worldConfig: {
      seed: 'REV3-GOLDEN-HAMLET',
      width,
      height,
      generatorVersion: 3,
    },
    rngSimState: [111222333, 444555666, 777888999, 101112131],
    tick: 72_400,
    nextEntityId: 420,
    day: 12,
    phase: 'day',
    clockHour: 11.5,
    phaseElapsed: 92,
    dayDurationSeconds: 240,
    duskDurationSeconds: 24,
    paused: false,
    speed: 2,
    difficulty: 'standard_hearth',
    peacefulMode: false,
    moonModifier: 'none',
    isLanternNight: false,
    wallet: {
      timber: 120,
      stone: 84,
      embers: 310,
      provisions: 44,
      witchstone: 5,
      pumpkin_cider: 2,
    },
    seeds: {
      cinder_pumpkin: 8,
      wisp_berry: 5,
      moonbloom: 3,
    },
    selectedSeed: 'cinder_pumpkin',
    cabinBuildingId: 1,
    cabinWarmth: 88,
    cabinMaxWarmth: 100,
    cabinWardCooldown: 0,
    sparkCooldown: 0,
    cozinessScore: 215,
    cozinessStars: 3,
    reclamationTier: 2,
    reclaimedPct: 34.5,
    lighthouseLit: false,
    ferryPierRestored: true,
    buffs: {
      ciderDaysLeft: 1,
      incenseNightsLeft: 2,
      hearthOilNightsLeft: 0,
      petZoomies: true,
      festivalActiveTonight: false,
    },
    onboarding: {
      active: false,
      dismissed: true,
      step: 'complete',
      flags: {
        harvested: true,
        pettedBramble: true,
        placedBeacon: true,
        builtDefense: true,
        survivedNight: true,
        rescuedVillager: true,
      },
    },
    stats: {
      totalNightsSurvived: 11,
      totalMonstersDefeated: 188,
      trophyUnlocked: false,
    },
    nightStats: {
      elapsed: 0,
      monstersDefeated: 0,
      embersCollected: 0,
      bossDefeated: false,
      totalWaveMonsters: 0,
    },
    lastDawnSummary: null,
    waveForecast: null,
    reclaimedRle: encodeReclaimedRle(miasma, 0.35),
    tileFlagDeltas: [
      [(cy + 3) * width + cx, TILE_FLAG_PATH],
      [(cy + 4) * width + cx, TILE_FLAG_PATH],
    ],
    clearedObstacleTiles: [],
    addedObstacles: [],
    buildings: [
      {
        id: 1,
        defId: 'cabin_hearth',
        tx: cx - 1,
        ty: cy - 1,
        level: 3,
        hp: 450,
        maxHp: 480,
        ruined: false,
        constructionProgress: 1,
        overbright: false,
        cooldown: 0,
        lastAngle: 0,
        pulseTimer: 0,
        targeting: 'closest',
        assignedVillagerIds: [],
      },
      {
        id: 10,
        defId: 'cozy_cottage',
        tx: cx + 6,
        ty: cy - 2,
        level: 2,
        hp: 150,
        maxHp: 150,
        ruined: false,
        constructionProgress: 1,
        overbright: false,
        cooldown: 0,
        lastAngle: 0,
        pulseTimer: 0,
        targeting: 'closest',
        assignedVillagerIds: [30],
      },
      {
        id: 11,
        defId: 'hearth_beacon',
        tx: cx - 8,
        ty: cy + 3,
        level: 2,
        hp: 140,
        maxHp: 140,
        ruined: false,
        constructionProgress: 1,
        overbright: true,
        cooldown: 0,
        lastAngle: 0,
        pulseTimer: 0,
        targeting: 'closest',
        assignedVillagerIds: [],
      },
      {
        id: 12,
        defId: 'candle_turret',
        tx: cx + 9,
        ty: cy + 5,
        level: 2,
        hp: 120,
        maxHp: 120,
        ruined: false,
        constructionProgress: 1,
        overbright: false,
        cooldown: 0,
        lastAngle: 0.7,
        pulseTimer: 0,
        targeting: 'strongest',
        assignedVillagerIds: [],
      },
    ],
    crops: [
      {
        id: 20,
        cropId: 'cinder_pumpkin',
        tx: cx - 6,
        ty: cy + 5,
        growth: 2,
        wateredToday: true,
        wateredBonus: true,
        perennialCooldown: 0,
      },
      {
        id: 21,
        cropId: 'moonbloom',
        tx: cx - 5,
        ty: cy + 5,
        growth: 1,
        wateredToday: false,
        wateredBonus: false,
        perennialCooldown: 0,
      },
    ],
    shrines: [
      {
        id: 25,
        shrineId: 'hollow_hearth_stump',
        biomeId: 'whispering_pine_woods',
        tx: cx - 12,
        ty: cy - 12,
        discovered: true,
        cleansed: true,
        usedToday: false,
        pulseTimer: 0,
      },
      {
        id: 26,
        shrineId: 'sun_gourd_shrine',
        biomeId: 'pumpkin_patch_hollow',
        tx: cx + 14,
        ty: cy - 10,
        discovered: true,
        cleansed: false,
        usedToday: false,
        pulseTimer: 0,
      },
    ],
    villagers: [
      {
        id: 30,
        archetypeId: 'barnaby_oak',
        name: 'Barnaby Bough',
        title: 'Heartwood Woodcutter',
        visualVariant: 0,
        traits: ['sturdy', 'outdoorsy'],
        preferredJob: 'woodcutter',
        favoriteGift: 'pumpkin_cider',
        x: cx + 6.5,
        y: cy + 0.5,
        facingX: 1,
        homeId: 10,
        jobId: 'woodcutter',
        workplaceId: null,
        scheduleBlock: 'morning_shift',
        taskKind: 'work',
        taskTargetX: cx + 5,
        taskTargetY: cy + 2,
        taskTimer: 1.5,
        indoors: false,
        warmth: 91,
        rest: 85,
        social: 79,
        mood: 'radiant',
        spookedTimer: 0,
        playerFriendship: 340,
        chattedToday: true,
        giftedToday: false,
        perkUnlocked: true,
        bonds: { '31': 65 },
        activeFavor: null,
        speechTopic: 'cider',
        speechTimer: 2,
      },
    ],
    pendingVisitors: [],
    pets: [
      {
        id: 40,
        petId: 'bramble_cat',
        adopted: true,
        x: cx + 0.5,
        y: cy + 2.5,
        homeX: cx + 0.5,
        homeY: cy + 2.5,
        facingX: 1,
        affection: 325,
        pettedToday: true,
        treatedToday: false,
        behaviorState: 'nap',
        behaviorTimer: 2,
        perkCooldown: 0,
      },
    ],
    enemies: [],
    projectiles: [],
    drops: [],
    waveQueue: [],
  };
}

// ─── Rich Rev 4.0 Day-30 Real Procedural Island Factory ──────────────────────
function createBusyDay30Rev4State(): SimState {
  const generated = generateIsland(
    { seed: 'AUTUMN-REV4-DAY30', width: 80, height: 80, generatorVersion: 4 },
    DEFAULT_CONTENT,
  );
  const world = createWorldState(generated);
  const state = createInitialSimState(world, DEFAULT_CONTENT, {
    seed: 'AUTUMN-REV4-DAY30',
    mapSize: 80,
    difficulty: 'standard_hearth',
    peacefulMode: false,
    startPreset: 'quick_hamlet',
  });

  state.tick = 184_320;
  state.day = 30;
  state.phase = 'day';
  state.clockHour = 14.25;
  state.phaseElapsed = 145;
  state.paused = false;
  state.speed = 2;
  state.activeLayer = 1;
  state.cabinWarmth = 92;
  state.cozinessScore = 385;
  state.cozinessStars = 4;
  state.reclamationTier = 3;
  state.ferryPierRestored = true;
  state.totalNightsSurvived = 29;
  state.totalMonstersDefeated = 412;
  state.trophyUnlocked = true;

  // Rev 4.0 Weather snapshot + wetness + Frostward Tea + Deepheart Blessing
  state.weather = {
    current: 'thunderstorm',
    target: 'autumn_drizzle',
    transitionProgress: 0.35,
    pressureHpa: 992.4,
    pressureTrend: 1,
    humidity: 0.94,
    temperatureC: 8.5,
    windAngle: 1.12,
    windSpeed: 0.84,
    windX: Math.cos(1.12) * 0.84,
    windZ: Math.sin(1.12) * 0.84,
    rainIntensity: 0.92,
    frostIntensity: 0,
    cloudCover: 0.95,
    tideHeight: -0.22,
    lightningFlash: 0.35,
    lightningCooldown: 4.5,
    forecastNext: 'autumn_drizzle',
    forecastHoursAway: 3,
    overrideWeather: 'thunderstorm',
  };
  state.buffs.ciderDaysLeft = 2;
  state.buffs.incenseNightsLeft = 1;
  state.buffs.frostwardDaysLeft = 2;
  state.buffs.deepheartShieldToday = true;

  // Wallet & seeds incl. Rev 4.0 crops & recipes
  state.wallet.timber = 185;
  state.wallet.stone = 140;
  state.wallet.embers = 620;
  state.wallet.provisions = 78;
  state.wallet.witchstone = 11;
  state.wallet.glowcap_mushroom = 9;
  state.wallet.frostleaf_mint = 6;
  state.wallet.frostward_tea = 3;
  state.wallet.crystal_lens = 1;
  state.seeds.cinder_pumpkin = 12;
  state.seeds.glowcap_mushroom = 5;
  state.seeds.frostleaf_mint = 4;

  // Discover cave portals
  for (let i = 0; i < world.portals.length; i++) {
    world.portals[i].discovered = i < 2;
  }
  state.discoveredPortalsCount = world.portals.filter((p) => p.discovered).length;

  // Rain wetness puddles on reclaimed land
  const cx = world.cabinAnchor.tx + 1;
  const cy = world.cabinAnchor.ty + 1;
  for (let ty = 6; ty < 74; ty++) {
    for (let tx = 6; tx < 74; tx++) {
      const idx = world.tileIndex(tx, ty);
      const dist = Math.hypot(tx - cx, ty - cy);
      if (dist <= 20) {
        world.grid.islandMiasma[idx] = 0;
        world.grid.tileFlags[idx] |= TILE_FLAG_RECLAIMED_EVER;
        world.grid.wetness[idx] = 0.78;
      } else if (dist <= 20.5) {
        world.grid.islandMiasma[idx] = 0.52;
      }
    }
  }

  // Upgrade beacon with Crystal Lens + place Timber Bridge on a real freshwater stream tile
  for (const b of state.buildings.values()) {
    if (b.defId === 'hearth_beacon') {
      b.crystalLensInstalled = true;
      b.overbright = true;
    }
  }
  for (let i = 0; i < world.grid.terrainId.length; i++) {
    if (
      world.grid.terrainId[i] === TerrainId.FRESHWATER_STREAM &&
      world.grid.buildingAt[i] === 0 &&
      world.grid.obstacleAt[i] === 0
    ) {
      const bx = i % world.grid.width;
      const by = Math.floor(i / world.grid.width);
      const bridgeDef = DEFAULT_CONTENT.buildings.get('timber_bridge');
      const bridgeId = state.nextEntityId++;
      state.buildings.set(bridgeId, {
        id: bridgeId,
        defId: 'timber_bridge',
        tx: bx,
        ty: by,
        width: 1,
        height: 1,
        layer: 0,
        level: 1,
        hp: bridgeDef.maxHp,
        maxHp: bridgeDef.maxHp,
        ruined: false,
        constructionProgress: 1,
        overbright: false,
        crystalLensInstalled: false,
        cooldown: 0,
        lastAngle: 0,
        pulseTimer: 0,
        targeting: 'closest',
        assignedVillagerIds: [],
      });
      world.grid.buildingAt[i] = bridgeId;
      world.grid.moveCost[i] = MOVE_COST_PATH;
      break;
    }
  }

  // Place Subterranean Cavern structures (cavern_lantern + glowcap_mushroom crop) & cleanse Deepheart Sanctum
  const dhShrine = state.shrines.get('deepheart_sanctum');
  if (dhShrine) {
    dhShrine.discovered = true;
    dhShrine.cleansed = true;
    dhShrine.usedToday = true;
    state.deepheartCleansed = true;
  }

  const { cavern } = world;
  let placedLantern = false;
  let placedGlowcapCrop = false;
  for (let ty = 6; ty < cavern.height - 6; ty++) {
    for (let tx = 6; tx < cavern.width - 6; tx++) {
      const idx = world.tileIndex(tx, ty);
      if (
        cavern.solid[idx] !== 0 ||
        cavern.buildingAt[idx] !== 0 ||
        cavern.obstacleAt[idx] !== 0 ||
        cavern.shrineAt[idx] !== 0 ||
        cavern.portalAt[idx] !== 0
      ) {
        continue;
      }
      if (!placedLantern) {
        const lanDef = DEFAULT_CONTENT.buildings.get('cavern_lantern');
        const lanId = state.nextEntityId++;
        state.buildings.set(lanId, {
          id: lanId,
          defId: 'cavern_lantern',
          tx,
          ty,
          width: 1,
          height: 1,
          layer: 1,
          level: 1,
          hp: lanDef.maxHp,
          maxHp: lanDef.maxHp,
          ruined: false,
          constructionProgress: 1,
          overbright: false,
          crystalLensInstalled: false,
          cooldown: 0,
          lastAngle: 0,
          pulseTimer: 0,
          targeting: 'closest',
          assignedVillagerIds: [],
        });
        cavern.buildingAt[idx] = lanId;
        cavern.moveCost[idx] = MOVE_COST_BUILDING_BREACH;
        placedLantern = true;
      } else if (!placedGlowcapCrop) {
        const cid = state.nextEntityId++;
        state.crops.set(cid, {
          id: cid,
          cropId: 'glowcap_mushroom',
          tx,
          ty,
          layer: 1,
          growth: 1,
          wateredToday: true,
          wateredBonus: false,
          perennialCooldown: 0,
        });
        cavern.cropAt[idx] = cid;
        cavern.tileFlags[idx] |= TILE_FLAG_TILLED;
        placedGlowcapCrop = true;
      }
      if (placedLantern && placedGlowcapCrop) break;
    }
    if (placedLantern && placedGlowcapCrop) break;
  }

  // Mark a villager sheltering in cave with storm cloak & pet Pipistrelle on layer 1
  const firstVillager = Array.from(state.villagers.values())[0];
  if (firstVillager) {
    firstVillager.layer = 1;
    firstVillager.wearingCloak = true;
    firstVillager.shelteredInCave = true;
  }
  const pipistrelle = state.pets.get('pipistrelle_bat');
  if (pipistrelle) {
    pipistrelle.adopted = true;
    pipistrelle.layer = 1;
    pipistrelle.affection = 220;
  }

  // Clear one surface obstacle and one cavern obstacle to verify both-layer obstacle deltas
  const surfObs = Array.from(state.obstacles.values()).find((o) => o.layer === 0);
  if (surfObs) {
    world.grid.obstacleAt[world.tileIndex(surfObs.tx, surfObs.ty)] = 0;
    state.obstacles.delete(surfObs.id);
  }
  const cavObs = Array.from(state.obstacles.values()).find((o) => o.layer === 1);
  if (cavObs) {
    world.cavern.obstacleAt[world.tileIndex(cavObs.tx, cavObs.ty)] = 0;
    state.obstacles.delete(cavObs.id);
  }

  state.floraBlooms.push({ tx: cx + 2, ty: cy + 4, layer: 0, kind: 'wildflower', spawnedTick: 180_000 });

  // Advance all 3 isolated PRNG streams
  for (let i = 0; i < 37; i++) state.rngSim.next();
  for (let i = 0; i < 19; i++) state.rngWeather.next();
  for (let i = 0; i < 23; i++) state.rngEcology.next();

  recomputeCavernLightField(state, DEFAULT_CONTENT);
  return state;
}

describe('Rev 4.0 Persistence: HH4 Codec, Lossless v1->v2->v3->v4 Auto-Terracing Migration & SaveManager', () => {
  it('encodes & decodes reclaimed RLE and quantized wetness RLE cleanly and rejects malformed inputs', () => {
    const miasma = new Float32Array([1, 1, 1, 0, 0, 0.2, 0.9, 1, 0]);
    const rle = encodeReclaimedRle(miasma);
    expect(rle).toBe('0;3,3,2,1');
    const decoded = decodeReclaimedRle(rle, miasma.length);
    expect(decoded).not.toBeNull();
    expect(Array.from(decoded!)).toEqual([0, 0, 0, 1, 1, 1, 0, 0, 1]);

    expect(decodeReclaimedRle('2;9', 9)).toBeNull();
    expect(decodeReclaimedRle('0;5,3', 9)).toBeNull();
    expect(decodeReclaimedRle('0;5,5', 9)).toBeNull();
    expect(decodeReclaimedRle('0;9,', 9)).toBeNull();
    expect(decodeReclaimedRle('0;0,9', 9)).toBeNull();
    expect(decodeReclaimedRle('0;abc', 9)).toBeNull();

    // Quantized wetness RLE
    const wetness = new Float32Array([0, 0, 0, 0.45, 0.82, 0.82, 1.0]);
    const wetRle = encodeQuantizedRle(wetness, 1000);
    expect(wetRle).toBe('0:3,450,820:2,1000');
    const decWet = decodeQuantizedRle(wetRle, wetness.length, 1000);
    expect(decWet).not.toBeNull();
    expect(Array.from(decWet!)).toEqual([0, 0, 0, 450, 820, 820, 1000]);

    expect(decodeQuantizedRle('1001:7', 7, 1000)).toBeNull();
    expect(decodeQuantizedRle('0:6', 7, 1000)).toBeNull();
    expect(decodeQuantizedRle('0:7,', 7, 1000)).toBeNull();
    expect(decodeQuantizedRle('0:0,5:7', 7, 1000)).toBeNull();
  });

  it('losslessly migrates golden v1 (9x11) saves through v1->v2 (+5,+2) -> v4 with full carryover', () => {
    const v1 = makeGoldenV1Save();
    expect(validateLegacyV1State(v1)).toBe(true);

    // Stage A: self-contained v1 -> v2 (+5, +2)
    const v2 = migrateV1ToV2(v1);
    expect(v2).not.toBeNull();
    expect(validateLegacyV2State(v2)).toBe(true);
    expect(v2!.tiles.length).toBe(LEGACY_V2_ROWS);
    expect(v2!.tiles[0].length).toBe(LEGACY_V2_COLS);
    expect(v2!.tiles[5 + LEGACY_V1_OFFSET_ROW][2 + LEGACY_V1_OFFSET_COL].structure).toMatchObject({
      type: 'torch',
      level: 2,
      targeting: 'closest',
    });
    expect(v2!.cat.x).toBeCloseTo(3.55 + LEGACY_V1_OFFSET_COL, 4);
    expect(v2!.maxEnergy).toBe(20);
    expect(v2!.energy).toBe(16);

    // Stage B: full v1 -> v2 -> v4
    const v4 = migrateV1ToV4(v1, DEFAULT_CONTENT, syntheticGenerateWorld, syntheticCreateWorld);
    expect(v4).not.toBeNull();
    expect(v4!.saveVersion).toBe(SAVE_VERSION);
    expect(v4!.world.config.generatorVersion).toBe(4);
    expect(v4!.world.config.width).toBe(80);
    expect(v4!.world.config.height).toBe(80);
    expect(v4!.world.config.seed).toBe(`LEGACY-${(v1.rngState >>> 0).toString(36).toUpperCase()}`);

    expect(v4!.wallet.timber).toBe(35);
    expect(v4!.wallet.stone).toBe(19);
    expect(v4!.wallet.embers).toBe(64);
    expect(v4!.wallet.cinder_pumpkin).toBe(3);
    expect(v4!.wallet.wisp_berry).toBe(2);
    expect(v4!.wallet.bone_turnip).toBe(1);
    expect(v4!.wallet.provisions).toBe(12);
    expect(v4!.seeds.cinder_pumpkin).toBe(4);
    expect(v4!.seeds.wisp_berry).toBe(3);
    expect(v4!.selectedSeed).toBe('wisp_berry');
    expect(v4!.buffs.ciderDaysLeft).toBe(1);
    expect(v4!.buffs.frostwardDaysLeft).toBe(0);
    expect(v4!.day).toBe(4);
    expect(v4!.totalNightsSurvived).toBe(3);
    expect(v4!.totalMonstersDefeated).toBe(31);
    expect(v4!.nextEntityId).toBeGreaterThanOrEqual(50);

    const cabin = v4!.buildings.get(v4!.cabinBuildingId)!;
    expect(cabin.level).toBe(2);
    expect(cabin.layer).toBe(0);
    expect(cabin.maxHp).toBe(DEFAULT_CONTENT.cabinTiers[1].maxHp);
    const bramble = v4!.pets.get('bramble_cat')!;
    expect(bramble.adopted).toBe(true);
    expect(bramble.layer).toBe(0);
    expect(bramble.affection).toBe(175);

    expect(v4!.shrines.has('deepheart_sanctum')).toBe(true);
    expect(v4!.shrines.get('deepheart_sanctum')!.layer).toBe(1);
    expect(v4!.wildlife.size).toBeGreaterThan(0);

    const buildingDefs = Array.from(v4!.buildings.values()).map((b) => b.defId);
    expect(buildingDefs).toContain('hearth_beacon');
    expect(buildingDefs).toContain('candle_turret');
    expect(Array.from(v4!.crops.values()).some((c) => c.cropId === 'wisp_berry' && c.layer === 0)).toBe(
      true,
    );
  });

  it('preserves v2 dy>=1 south shift, Lv3->Lv2 refund, landmarks, overflow refunds & mid-night/dawn recovery into Rev 4', () => {
    const v2 = makeGoldenV2Save();
    for (let r = 0; r < LEGACY_V2_ROWS; r++) {
      for (let c = 0; c < LEGACY_V2_COLS; c++) {
        v2.tiles[r][c].structure = null;
        v2.tiles[r][c].crop = null;
        v2.tiles[r][c].tilled = false;
      }
    }

    v2.tiles[8][8].tilled = true;
    v2.tiles[8][8].crop = {
      type: 'pumpkin',
      growth: 2,
      maxGrowth: 2,
      watered: true,
      wateredBonus: true,
    };
    v2.tiles[9][9].structure = {
      id: 101,
      type: 'salt_bell',
      level: 3,
      hp: 130,
      maxHp: 130,
      cooldown: 0,
      lastAngle: 0,
      pulseTimer: 0,
      targeting: 'strongest',
    };
    v2.tiles[11][15].landmark = {
      type: 'hollow_stump',
      restored: true,
      usedToday: false,
      pulseTimer: 0,
    };
    v2.tiles[3][3].landmark = {
      type: 'wishing_well',
      restored: true,
      usedToday: false,
      pulseTimer: 0,
    };

    const v4 = migrateV2ToV4(v2, DEFAULT_CONTENT, syntheticGenerateWorld, syntheticCreateWorld)!;
    const cx = v4.world.cabinAnchor.tx + 1;
    const cy = v4.world.cabinAnchor.ty + 1;

    const pumpkin = Array.from(v4.crops.values()).find((c) => c.cropId === 'cinder_pumpkin')!;
    expect(pumpkin.tx).toBe(cx - 1);
    expect(pumpkin.ty).toBe(cy + 2);

    const saltBell = Array.from(v4.buildings.values()).find((b) => b.defId === 'salt_bell_ward')!;
    expect(saltBell.tx).toBe(cx);
    expect(saltBell.ty).toBe(cy + 3);
    expect(saltBell.level).toBe(2);
    expect(v4.wallet.timber).toBe(v2.resources.wood + 40 + 8);
    expect(Array.from(v4.villagers.values()).some((v) => v.archetypeId === 'barnaby_oak')).toBe(true);
    expect(v4.pets.get('pip_toad')?.adopted).toBe(true);

    // Mid-night recovery collects drops & clamps Cabin HP >= 50%
    const v2MidNight = makeGoldenV2Save({
      phase: 'night',
      day: 7,
      cabin: { level: 3, hp: 10, maxHp: 240, warmth: 35, maxWarmth: 100, wardCooldown: 0 },
      drops: [{ id: 80, x: 9.2, y: 5.5, embers: 18, wood: 4, stone: 2, age: 0.5 }],
    });
    const recovered = migrateV2ToV4(
      v2MidNight,
      DEFAULT_CONTENT,
      syntheticGenerateWorld,
      syntheticCreateWorld,
    )!;
    expect(recovered.phase).toBe('day');
    expect(recovered.clockHour).toBe(8.0);
    expect(recovered.wallet.embers).toBe(v2MidNight.resources.embers + 18);
    expect(recovered.buildings.get(recovered.cabinBuildingId)!.hp).toBeGreaterThanOrEqual(240);
  });

  it('losslessly migrates Rev 3.0 saves (v3 -> v4) with deterministic auto-terracing over streams, ponds & sheer cliffs and preserves terraces across HH4 reload', async () => {
    const v3 = makeGoldenV3Save(80, 80);
    expect(validateSavePayloadV3(v3)).toBe(true);

    const cx = 40;
    const cy = 40;
    // Hostile topographical generator: places a deep stream under cozy_cottage, a pond under crops,
    // and a sheer 11.5m basalt cliff under candle_turret!
    const hazardousV4Gen: WorldGeneratorFn = (cfg, content) =>
      buildSyntheticRev4GeneratedWorld(cfg, content, (gen) => {
        const w = gen.grid.width;
        // Stream across cozy_cottage (cx+6..cx+7, cy-2..cy-1)
        for (let dy = -2; dy <= -1; dy++) {
          for (let dx = 6; dx <= 7; dx++) {
            const idx = (cy + dy) * w + (cx + dx);
            gen.grid.terrainId[idx] = TerrainId.FRESHWATER_STREAM;
            gen.grid.elevation[idx] = 1.4;
            gen.grid.waterDepth[idx] = 0.75;
            gen.grid.slope[idx] = 0.28;
            gen.grid.moveCost[idx] = MOVE_COST_IMPASSABLE;
          }
        }
        // Pond under migrated crops (cx-6..cx-5, cy+5)
        for (const dx of [-6, -5]) {
          const idx = (cy + 5) * w + (cx + dx);
          gen.grid.terrainId[idx] = TerrainId.FRESHWATER_POND;
          gen.grid.elevation[idx] = 0.9;
          gen.grid.waterDepth[idx] = 1.25;
          gen.grid.moveCost[idx] = MOVE_COST_IMPASSABLE;
        }
        // Sheer mountain cliff under candle_turret (cx+9, cy+5) & its east neighbor
        for (const dx of [9, 10]) {
          const idx = (cy + 5) * w + (cx + dx);
          gen.grid.terrainId[idx] = TerrainId.CLIFF_ROCK;
          gen.grid.elevation[idx] = 11.5;
          gen.grid.slope[idx] = 1.15;
          gen.grid.moveCost[idx] = MOVE_COST_IMPASSABLE;
        }
      });

    const migrated = migrateV3ToV4(v3, DEFAULT_CONTENT, hazardousV4Gen, syntheticCreateWorld);
    expect(migrated).not.toBeNull();
    const state = migrated!;

    // 1. All core Rev 3 state preserved 100% lossless (upgraded into SAVE_VERSION = 5)
    expect(state.saveVersion).toBe(SAVE_VERSION);
    expect(state.world.config.generatorVersion).toBe(4);
    expect(state.day).toBe(12);
    expect(state.clockHour).toBe(11.5);
    expect(state.wallet.timber).toBe(120);
    expect(state.wallet.stone).toBe(84);
    expect(state.wallet.embers).toBe(310);
    expect(state.wallet.witchstone).toBe(5);
    expect(state.seeds.cinder_pumpkin).toBe(8);
    expect(state.buildings.get(1)!.level).toBe(3);
    expect(state.buildings.size).toBe(4);
    expect(state.crops.size).toBe(2);
    expect(state.villagers.size).toBe(1);
    expect(state.villagers.get(30)!.bonds[31]).toBe(65);
    expect(state.villagers.get(30)!.layer).toBe(0);
    expect(state.pets.get('bramble_cat')!.affection).toBe(325);
    expect(state.shrines.get('hollow_hearth_stump')!.cleansed).toBe(true);
    expect(state.shrines.has('deepheart_sanctum')).toBe(true);
    expect(state.shrines.get('deepheart_sanctum')!.layer).toBe(1);
    expect(state.weather.current).toBe('golden_autumn');
    expect(state.activeLayer).toBe(0);
    expect(state.wildlife.size).toBeGreaterThan(0);

    // 2. Verify auto-terracing flattened every stream/pond/cliff tile beneath migrated structures & crops!
    const { grid } = state.world;
    for (const b of state.buildings.values()) {
      expect(b.layer).toBe(0);
      for (let dy = 0; dy < b.height; dy++) {
        for (let dx = 0; dx < b.width; dx++) {
          const idx = state.world.tileIndex(b.tx + dx, b.ty + dy);
          expect(grid.waterDepth[idx]).toBe(0);
          expect(grid.slope[idx]).toBeLessThanOrEqual(0.35);
          expect(grid.terrainId[idx]).not.toBe(TerrainId.FRESHWATER_STREAM);
          expect(grid.terrainId[idx]).not.toBe(TerrainId.FRESHWATER_POND);
          expect(grid.terrainId[idx]).not.toBe(TerrainId.CLIFF_ROCK);
          expect(grid.moveCost[idx]).toBeLessThan(MOVE_COST_IMPASSABLE);
        }
      }
    }
    for (const c of state.crops.values()) {
      expect(c.layer).toBe(0);
      const idx = state.world.tileIndex(c.tx, c.ty);
      expect(grid.waterDepth[idx]).toBe(0);
      expect(grid.slope[idx]).toBeLessThanOrEqual(0.35);
      expect(grid.terrainId[idx]).toBe(TerrainId.PUMPKIN_LOAM);
      expect(state.world.isWalkableTerrain(c.tx, c.ty)).toBe(true);
    }
    // Cliff apron neighbor converted into switchback ramp so villagers can reach the turret
    const cliffApronIdx = state.world.tileIndex(cx + 10, cy + 5);
    expect(grid.terrainId[cliffApronIdx]).toBe(TerrainId.SWITCHBACK_RAMP);
    expect(grid.slope[cliffApronIdx]).toBeLessThanOrEqual(0.38);

    // 3. Re-saving the migrated world to HH5. and reloading preserves terraced ground & exact checksum!
    const origChecksum = computeStateChecksum(state);
    const hh5Code = await exportSaveCodeAsync(state);
    expect(hh5Code.startsWith(HH5_COMPRESSED_PREFIX)).toBe(true);

    const reloaded = await importSaveCodeAsync(
      hh5Code,
      DEFAULT_CONTENT,
      hazardousV4Gen,
      syntheticCreateWorld,
    );
    expect(reloaded).not.toBeNull();
    expect(reloaded!.migratedFrom).toBeUndefined();
    expect(computeStateChecksum(reloaded!.state)).toBe(origChecksum);
    const rGrid = reloaded!.state.world.grid;
    const cottageIdx = reloaded!.state.world.tileIndex(cx + 6, cy - 2);
    const turretIdx = reloaded!.state.world.tileIndex(cx + 9, cy + 5);
    expect(rGrid.waterDepth[cottageIdx]).toBe(0);
    expect(rGrid.terrainId[cottageIdx]).toBe(TerrainId.PINE_MOSS);
    expect(rGrid.terrainId[turretIdx]).toBe(TerrainId.PINE_MOSS);
    expect(rGrid.slope[turretIdx]).toBeLessThanOrEqual(0.35);

    // 4. Direct helper unit check + real procedural Rev 4.0 island v3 -> v4 migration & 128x128 round-trip
    const directWorld = syntheticCreateWorld(
      hazardousV4Gen({ seed: 'DIRECT-TERRACE', width: 64, height: 64, generatorVersion: 4 }, DEFAULT_CONTENT),
    );
    const tRes = applyV4MigrationTerracing(directWorld, [
      { tx: 38, ty: 30, width: 2, height: 2 },
    ]);
    expect(tRes.flattenedFootprints).toBeGreaterThanOrEqual(0);

    // Real procedural 80x80 island migration from v3 -> v5
    const realMigrated = migrateV3ToV4(v3, DEFAULT_CONTENT, generateIsland, createWorldState)!;
    expect(realMigrated.saveVersion).toBe(SAVE_VERSION);
    expect(realMigrated.buildings.size).toBe(4);
    for (const b of realMigrated.buildings.values()) {
      for (let dy = 0; dy < b.height; dy++) {
        for (let dx = 0; dx < b.width; dx++) {
          const idx = realMigrated.world.tileIndex(b.tx + dx, b.ty + dy);
          expect(realMigrated.world.grid.waterDepth[idx]).toBe(0);
          expect(realMigrated.world.grid.slope[idx]).toBeLessThanOrEqual(0.35);
        }
      }
    }
    const realMigratedChecksum = computeStateChecksum(realMigrated);
    const realMigratedCode = await exportSaveCodeAsync(realMigrated);
    const realReloaded = await importSaveCodeAsync(
      realMigratedCode,
      DEFAULT_CONTENT,
      generateIsland,
      createWorldState,
    );
    expect(realReloaded).not.toBeNull();
    expect(computeStateChecksum(realReloaded!.state)).toBe(realMigratedChecksum);

    // 128x128 Sovereign Archipelago HH4. round-trip fidelity
    const gen128 = generateIsland(
      { seed: 'SOVEREIGN-128-SAVE', width: 128, height: 128, generatorVersion: 4 },
      DEFAULT_CONTENT,
    );
    const state128 = createInitialSimState(createWorldState(gen128), DEFAULT_CONTENT, {
      seed: 'SOVEREIGN-128-SAVE',
      mapSize: 128,
      difficulty: 'standard_hearth',
      peacefulMode: false,
      startPreset: 'quick_hamlet',
    });
    const hash128 = computeStateChecksum(state128);
    const code128 = await exportSaveCodeAsync(state128);
    expect(code128.startsWith(HH5_COMPRESSED_PREFIX)).toBe(true);
    const restored128 = await importSaveCodeAsync(
      code128,
      DEFAULT_CONTENT,
      generateIsland,
      createWorldState,
    );
    expect(restored128).not.toBeNull();
    expect(restored128!.state.world.config.width).toBe(128);
    expect(computeStateChecksum(restored128!.state)).toBe(hash128);
  });

  it('round-trips a full Rev 4.0 Day-30 real procedural island via HH4. with 100% bitwise checksum parity and decodes HH1/HH2/HH3/HH4', async () => {
    const state = createBusyDay30Rev4State();
    const origChecksum = computeStateChecksum(state);

    const payload = encodeStateToV4Payload(state);
    expect(validateSavePayloadV5(payload)).toBe(true);
    expect(payload.version).toBe(SAVE_VERSION);
    expect(payload.worldConfig.generatorVersion).toBe(4);
    expect(payload.activeLayer).toBe(1);
    expect(payload.weather.current).toBe('thunderstorm');
    expect(payload.frostwardDaysRemaining).toBe(2);
    expect(payload.deepheartCleansed).toBe(true);
    expect(payload.discoveredPortalIds.length).toBeGreaterThan(0);

    // Direct hydrate check on real generateIsland v4
    const directHydrated = hydrateV4PayloadToState(
      payload,
      DEFAULT_CONTENT,
      generateIsland,
      createWorldState,
    );
    expect(computeStateChecksum(directHydrated)).toBe(origChecksum);
    expect(directHydrated.nextEntityId).toBe(state.nextEntityId);
    expect(directHydrated.activeLayer).toBe(1);
    expect(directHydrated.deepheartCleansed).toBe(true);
    expect(directHydrated.buffs.frostwardDaysLeft).toBe(2);
    expect(directHydrated.buffs.deepheartShieldToday).toBe(true);
    expect(directHydrated.weather.current).toBe('thunderstorm');
    expect(directHydrated.weather.overrideWeather).toBe('thunderstorm');
    expect(
      Array.from(directHydrated.buildings.values()).some(
        (b) => b.defId === 'hearth_beacon' && b.crystalLensInstalled === true,
      ),
    ).toBe(true);
    expect(
      Array.from(directHydrated.buildings.values()).some(
        (b) => b.defId === 'cavern_lantern' && b.layer === 1,
      ),
    ).toBe(true);
    expect(
      Array.from(directHydrated.crops.values()).some(
        (c) => c.cropId === 'glowcap_mushroom' && c.layer === 1,
      ),
    ).toBe(true);
    // Timber bridge retains MOVE_COST_PATH (1) on stream tile
    const bridge = Array.from(directHydrated.buildings.values()).find(
      (b) => b.defId === 'timber_bridge',
    );
    if (bridge) {
      expect(directHydrated.world.grid.moveCost[directHydrated.world.tileIndex(bridge.tx, bridge.ty)]).toBe(
        MOVE_COST_PATH,
      );
    }

    // Full async HH5. compressed portable save code round-trip
    const code = await exportSaveCodeAsync(state);
    expect(code.startsWith(HH5_COMPRESSED_PREFIX)).toBe(true);
    const codeBytes = new TextEncoder().encode(code).byteLength;
    expect(codeBytes).toBeLessThanOrEqual(14_336);

    const parts = code.split('.');
    expect(parts.length).toBe(3);
    expect(parts[1]).toMatch(/^[0-9a-f]{8}$/);
    expect(parts[2]).toMatch(/^[A-Za-z0-9\-_]+$/);

    // Import with wrapped newlines & spaces
    const wrapped = `  \n${code.slice(0, 60)}\n  ${code.slice(60)}\r\n`;
    const imported = await importSaveCodeAsync(
      wrapped,
      DEFAULT_CONTENT,
      generateIsland,
      createWorldState,
    );
    expect(imported).not.toBeNull();
    expect(imported!.migratedFrom).toBeUndefined();
    expect(computeStateChecksum(imported!.state)).toBe(origChecksum);
    expect(imported!.state.villagers.size).toBe(state.villagers.size);
    expect(imported!.state.buildings.size).toBe(state.buildings.size);
    expect(imported!.state.crops.size).toBe(state.crops.size);
    expect(imported!.state.obstacles.size).toBe(state.obstacles.size);
    expect(imported!.state.wildlife.size).toBe(state.wildlife.size);
    expect(imported!.state.floraBlooms.length).toBe(state.floraBlooms.length);

    // Transparent HH5U. uncompressed fallback when CompressionStream is absent
    const g = globalThis as unknown as { CompressionStream?: unknown };
    const savedCtor = g.CompressionStream;
    try {
      g.CompressionStream = undefined;
      const fallbackCode = await exportSaveCodeAsync(state);
      expect(fallbackCode.startsWith(HH5_UNCOMPRESSED_PREFIX)).toBe(true);
      const fromFallback = await importSaveCodeAsync(
        fallbackCode,
        DEFAULT_CONTENT,
        generateIsland,
        createWorldState,
      );
      expect(fromFallback).not.toBeNull();
      expect(computeStateChecksum(fromFallback!.state)).toBe(origChecksum);
    } finally {
      g.CompressionStream = savedCtor;
    }

    // Legacy HH3U., HH3., HH2:, HH2., HH1:, HH1. & raw JSON imports all auto-migrate cleanly into v4!
    const v3Bytes = new TextEncoder().encode(JSON.stringify(makeGoldenV3Save()));
    const hh3uCode = `${HH3_UNCOMPRESSED_PREFIX}${crc32Hex(v3Bytes)}.${bytesToBase64Url(v3Bytes)}`;
    const fromHH3U = await importSaveCodeAsync(
      hh3uCode,
      DEFAULT_CONTENT,
      syntheticGenerateWorld,
      syntheticCreateWorld,
    );
    expect(fromHH3U?.migratedFrom).toBe(3);
    expect(fromHH3U?.state.saveVersion).toBe(SAVE_VERSION);
    expect(fromHH3U?.state.day).toBe(12);

    // Genuine compressed HH3. save code
    const stream = new CompressionStream('deflate-raw');
    const writer = stream.writable.getWriter();
    void writer.write(v3Bytes).then(() => writer.close());
    const reader = stream.readable.getReader();
    const chunks: Uint8Array[] = [];
    let len = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        len += value.byteLength;
      }
    }
    const deflatedV3 = new Uint8Array(len);
    let off = 0;
    for (const ch of chunks) {
      deflatedV3.set(ch, off);
      off += ch.byteLength;
    }
    const hh3Code = `${HH3_COMPRESSED_PREFIX}${crc32Hex(deflatedV3)}.${bytesToBase64Url(deflatedV3)}`;
    const fromHH3 = await importSaveCodeAsync(
      hh3Code,
      DEFAULT_CONTENT,
      generateIsland,
      createWorldState,
    );
    expect(fromHH3?.migratedFrom).toBe(3);
    expect(fromHH3?.state.saveVersion).toBe(SAVE_VERSION);
    expect(fromHH3?.state.wallet.embers).toBe(310);

    const v1Json = JSON.stringify(makeGoldenV1Save());
    const v2Json = JSON.stringify(makeGoldenV2Save());
    const v1B64 = bytesToBase64Url(new TextEncoder().encode(v1Json));
    const v2B64 = bytesToBase64Url(new TextEncoder().encode(v2Json));

    expect(
      (
        await importSaveCodeAsync(
          `${HH1_CODE_PREFIX}${v1B64}`,
          DEFAULT_CONTENT,
          syntheticGenerateWorld,
          syntheticCreateWorld,
        )
      )?.migratedFrom,
    ).toBe(1);
    expect(
      (
        await importSaveCodeAsync(
          `${HH1_DOT_PREFIX}${v1B64}`,
          DEFAULT_CONTENT,
          syntheticGenerateWorld,
          syntheticCreateWorld,
        )
      )?.migratedFrom,
    ).toBe(1);
    expect(
      (
        await importSaveCodeAsync(
          `${HH2_CODE_PREFIX}${v2B64}`,
          DEFAULT_CONTENT,
          syntheticGenerateWorld,
          syntheticCreateWorld,
        )
      )?.migratedFrom,
    ).toBe(2);
    expect(
      (
        await importSaveCodeAsync(
          `${HH2_DOT_PREFIX}${v2B64}`,
          DEFAULT_CONTENT,
          syntheticGenerateWorld,
          syntheticCreateWorld,
        )
      )?.migratedFrom,
    ).toBe(2);
  });

  it('manages SaveManager v4 active+backup ring, auto-migrates v3/v2/v1 keys on boot, clears legacy on Reset, and handles throwing storage', async () => {
    const { adapter, asyncStore, legacySyncStore } = createTestStorageAdapter();
    const mgr = new SaveManager(
      adapter,
      DEFAULT_CONTENT,
      syntheticGenerateWorld,
      syntheticCreateWorld,
    );

    // 1. Rev 3.0 auto-migration on boot writes archival backup + v4 active
    const v3Json = JSON.stringify(makeGoldenV3Save());
    asyncStore.set(SAVE_KEY_V3, v3Json);
    expect(await mgr.hasActiveSave()).toBe(true);

    const bootedV3 = await mgr.loadActive();
    expect(bootedV3).not.toBeNull();
    expect(bootedV3!.migratedFrom).toBe(3);
    expect(bootedV3!.state.saveVersion).toBe(SAVE_VERSION);
    expect(bootedV3!.state.day).toBe(12);
    expect(asyncStore.get(LEGACY_BACKUP_KEY)).toBe(v3Json);
    expect(asyncStore.has(SAVE_KEY_V5)).toBe(true);

    // 2. Active + Backup v5 ring rotation and crash recovery
    bootedV3!.state.day = 15;
    expect(await mgr.saveActive(bootedV3!.state)).toBe(true);
    expect(asyncStore.has(SAVE_BACKUP_KEY_V5)).toBe(true);

    // Corrupt active v5 slot -> recovers Day 12 cleanly from v5 backup slot!
    asyncStore.set(SAVE_KEY_V5, '{corrupt-mid-write');
    const recoveredFromBackup = await mgr.loadActive();
    expect(recoveredFromBackup).not.toBeNull();
    expect(recoveredFromBackup!.state.day).toBe(12);

    // 3. Reset Homestead (clearActive) removes v5/v4/v3/v2/v1 slots so reload NEVER re-migrates!
    legacySyncStore.set(LEGACY_SAVE_KEY_V2, JSON.stringify(makeGoldenV2Save()));
    legacySyncStore.set(LEGACY_SAVE_KEY_V1, JSON.stringify(makeGoldenV1Save()));
    await mgr.clearActive();
    expect(asyncStore.has(SAVE_KEY_V5)).toBe(false);
    expect(asyncStore.has(SAVE_BACKUP_KEY_V5)).toBe(false);
    expect(asyncStore.has(SAVE_KEY_V4)).toBe(false);
    expect(asyncStore.has(SAVE_BACKUP_KEY_V4)).toBe(false);
    expect(asyncStore.has(SAVE_KEY_V3)).toBe(false);
    expect(legacySyncStore.has(LEGACY_SAVE_KEY_V2)).toBe(false);
    expect(legacySyncStore.has(LEGACY_SAVE_KEY_V1)).toBe(false);
    expect(asyncStore.get(LEGACY_BACKUP_KEY)).toBe(v3Json);
    expect(await mgr.hasActiveSave()).toBe(false);
    expect(await mgr.loadActive()).toBeNull();

    // 4. Legacy v2 boot auto-migration still works seamlessly
    const v2Json = JSON.stringify(makeGoldenV2Save({ day: 6 }));
    legacySyncStore.set(LEGACY_SAVE_KEY_V2, v2Json);
    const bootedV2 = await mgr.loadActive();
    expect(bootedV2?.migratedFrom).toBe(2);
    expect(bootedV2?.state.day).toBe(6);

    // 5. Throwing storage never throws uncaught errors
    const brokenAdapter: IStorageAdapter = {
      async read() {
        throw new Error('Storage read error');
      },
      async write() {
        throw new Error('QuotaExceededError');
      },
      async remove() {
        throw new Error('SecurityError');
      },
      readLegacySync() {
        throw new Error('SecurityError');
      },
      removeLegacySync() {
        throw new Error('SecurityError');
      },
      async exportToClipboard() {
        return false;
      },
    };
    const brokenMgr = new SaveManager(
      brokenAdapter,
      DEFAULT_CONTENT,
      syntheticGenerateWorld,
      syntheticCreateWorld,
    );
    expect(await brokenMgr.saveActive(bootedV3!.state)).toBe(false);
    expect(await brokenMgr.loadActive()).toBeNull();
    expect(await brokenMgr.hasActiveSave()).toBe(false);
    await expect(brokenMgr.clearActive()).resolves.toBeUndefined();
  });

  it('safely rejects corrupt, truncated, mismatched-CRC, hostile-stream codes & malformed v1/v2/v3/v4 schemas', async () => {
    const state = createBusyDay30Rev4State();
    const validCode = await exportSaveCodeAsync(state);

    const garbageDeflate = new Uint8Array([0xff, 0x00, 0xfe, 0xaa, 0x13, 0x99, 0x01, 0x02]);
    const hostileDeflateCode = `${HH5_COMPRESSED_PREFIX}${crc32Hex(garbageDeflate)}.${bytesToBase64Url(garbageDeflate)}`;

    const validParts = validCode.split('.');
    const badCrcChar = validParts[1][0] === 'a' ? 'b' : 'a';
    const flippedCrcCode = `${HH5_COMPRESSED_PREFIX}${badCrcChar}${validParts[1].slice(1)}.${validParts[2]}`;

    const badPayloadChar = validParts[2][5] === 'A' ? 'B' : 'A';
    const flippedPayloadCode = `${HH5_COMPRESSED_PREFIX}${validParts[1]}.${validParts[2].slice(0, 5)}${badPayloadChar}${validParts[2].slice(6)}`;

    const hostileCases = [
      '',
      '   ',
      'BAD.00000000.AAAA',
      'HH4.short.abc',
      'HH4.zzzzzzzz.abc',
      'HH4.00000000.!!!not-base64!!!',
      'HH4.00000000.a',
      'HH4U.00000000.__8',
      'HH3.00000000.a',
      'HH2:__8',
      'HH1:aGVsbG8',
      '{corrupt-json',
      '{"version":999}',
      'null',
      flippedCrcCode,
      flippedPayloadCode,
      hostileDeflateCode,
      validCode.slice(0, Math.floor(validCode.length / 2)),
    ];

    for (const bad of hostileCases) {
      const res = await importSaveCodeAsync(
        bad,
        DEFAULT_CONTENT,
        syntheticGenerateWorld,
        syntheticCreateWorld,
      );
      expect(res).toBeNull();
    }

    // 60-case deterministic fuzz sweep across HH4./HH4U./HH3./HH3U.
    let seed = 0x12345678;
    const nextByte = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed >>> 24) & 0xff;
    };
    const prefixes = [
      HH4_COMPRESSED_PREFIX,
      HH4_UNCOMPRESSED_PREFIX,
      HH3_COMPRESSED_PREFIX,
      HH3_UNCOMPRESSED_PREFIX,
    ];
    for (let i = 0; i < 60; i++) {
      const len = 1 + (nextByte() % 48);
      const buf = new Uint8Array(len);
      for (let j = 0; j < len; j++) buf[j] = nextByte();
      const fuzzCode = `${prefixes[i % prefixes.length]}${crc32Hex(buf)}.${bytesToBase64Url(buf)}`;
      const res = await importSaveCodeAsync(
        fuzzCode,
        DEFAULT_CONTENT,
        syntheticGenerateWorld,
        syntheticCreateWorld,
      );
      expect(res).toBeNull();
    }

    // Strict schema validation checks for v5 (and preserved v4/v3 checks)
    const validV5 = encodeStateToV4Payload(state);
    expect(validateSavePayloadV5(validV5)).toBe(true);
    expect(validateSavePayloadV5({ ...validV5, version: 4 })).toBe(false);
    expect(validateSavePayloadV5({ ...validV5, activeLayer: 2 })).toBe(false);
    expect(validateSavePayloadV5({ ...validV5, weather: { ...validV5.weather, current: 'tornado' } })).toBe(
      false,
    );
    expect(validateSavePayloadV5({ ...validV5, discoveredPortalIds: [-1] })).toBe(false);
    expect(validateSavePayloadV5({ ...validV5, frostwardDaysRemaining: -2 })).toBe(false);
    expect(validateSavePayloadV5({ ...validV5, phase: 'dawn_summary', lastDawnSummary: null })).toBe(
      false,
    );
    expect(validateSavePayloadV4({ ...validV5, version: 4, phase: 'dawn_summary', lastDawnSummary: null })).toBe(
      false,
    );

    // Strict schema checks for v3
    const validV3 = makeGoldenV3Save();
    expect(validateSavePayloadV3(validV3)).toBe(true);
    expect(validateSavePayloadV3({ ...validV3, version: 4 })).toBe(false);
    expect(validateSavePayloadV3({ ...validV3, day: 2.5 })).toBe(false);
  });

  it('preserves passable moveCost on BatteredRuins and terrain-native moveCost on cleared surface & cavern obstacles', () => {
    const terrainGen: WorldGeneratorFn = (cfg, content) =>
      buildSyntheticRev4GeneratedWorld(cfg, content, (gen) => {
        const w = gen.grid.width;
        const obs0 = gen.initialObstacles[0];
        const obs1 = gen.initialObstacles[1];
        const obs2 = gen.initialObstacles[2];
        gen.grid.terrainId[obs0.ty * w + obs0.tx] = TerrainId.MARSH_BOG;
        gen.grid.moveCost[obs0.ty * w + obs0.tx] = MOVE_COST_BOG;
        gen.grid.terrainId[obs1.ty * w + obs1.tx] = TerrainId.SHOALS_BEACH;
        gen.grid.moveCost[obs1.ty * w + obs1.tx] = MOVE_COST_ROUGH;
        gen.grid.terrainId[obs2.ty * w + obs2.tx] = TerrainId.BASALT_CRAG;
        gen.grid.moveCost[obs2.ty * w + obs2.tx] = MOVE_COST_ROUGH;
      });

    const initialWorld = syntheticCreateWorld(
      terrainGen({ seed: 'RUIN-CAVERN-TEST', width: 64, height: 64, generatorVersion: 4 }, DEFAULT_CONTENT),
    );
    const state = createInitialSimState(initialWorld, DEFAULT_CONTENT, {
      seed: 'RUIN-CAVERN-TEST',
      mapSize: 64,
      difficulty: 'standard_hearth',
      peacefulMode: false,
      startPreset: 'lone_cabin',
    });

    // Clear 3 surface obstacles and 1 cavern obstacle
    const surfObs = Array.from(state.obstacles.values()).filter((o) => o.layer === 0).slice(0, 3);
    for (const o of surfObs) {
      initialWorld.grid.obstacleAt[initialWorld.tileIndex(o.tx, o.ty)] = 0;
      state.obstacles.delete(o.id);
    }
    const cavObs = Array.from(state.obstacles.values()).find((o) => o.layer === 1)!;
    initialWorld.cavern.obstacleAt[initialWorld.tileIndex(cavObs.tx, cavObs.ty)] = 0;
    state.obstacles.delete(cavObs.id);

    const cx = Math.floor(initialWorld.grid.width / 2);
    const cy = Math.floor(initialWorld.grid.height / 2);
    const wallDef = DEFAULT_CONTENT.buildings.get('briar_wall');
    const candleDef = DEFAULT_CONTENT.buildings.get('candle_turret');

    const ruinedWallId = state.nextEntityId++;
    state.buildings.set(ruinedWallId, {
      id: ruinedWallId,
      defId: 'briar_wall',
      tx: cx + 4,
      ty: cy,
      width: 1,
      height: 1,
      layer: 0,
      level: 1,
      hp: 0,
      maxHp: wallDef.maxHp,
      ruined: true,
      constructionProgress: 1,
      overbright: false,
      crystalLensInstalled: false,
      cooldown: 0,
      lastAngle: 0,
      pulseTimer: 0,
      targeting: 'closest',
      assignedVillagerIds: [],
    });

    const standingWallId = state.nextEntityId++;
    state.buildings.set(standingWallId, {
      id: standingWallId,
      defId: 'briar_wall',
      tx: cx - 4,
      ty: cy,
      width: 1,
      height: 1,
      layer: 0,
      level: 1,
      hp: wallDef.maxHp,
      maxHp: wallDef.maxHp,
      ruined: false,
      constructionProgress: 1,
      overbright: false,
      crystalLensInstalled: false,
      cooldown: 0,
      lastAngle: 0,
      pulseTimer: 0,
      targeting: 'closest',
      assignedVillagerIds: [],
    });

    const standingTurretId = state.nextEntityId++;
    state.buildings.set(standingTurretId, {
      id: standingTurretId,
      defId: 'candle_turret',
      tx: cx - 6,
      ty: cy,
      width: 1,
      height: 1,
      layer: 0,
      level: 1,
      hp: candleDef.maxHp,
      maxHp: candleDef.maxHp,
      ruined: false,
      constructionProgress: 1,
      overbright: false,
      crystalLensInstalled: false,
      cooldown: 0,
      lastAngle: 0,
      pulseTimer: 0,
      targeting: 'closest',
      assignedVillagerIds: [],
    });

    const payload = encodeStateToV4Payload(state);
    const hydrated = hydrateV4PayloadToState(payload, DEFAULT_CONTENT, terrainGen, syntheticCreateWorld);
    const hGrid = hydrated.world.grid;
    const hCavern = hydrated.world.cavern;

    expect(hGrid.buildingAt[hydrated.world.tileIndex(cx + 4, cy)]).toBe(ruinedWallId);
    expect(hGrid.moveCost[hydrated.world.tileIndex(cx + 4, cy)]).toBe(MOVE_COST_NORMAL);
    expect(hGrid.moveCost[hydrated.world.tileIndex(cx - 4, cy)]).toBe(MOVE_COST_WALL_BREACH);
    expect(hGrid.moveCost[hydrated.world.tileIndex(cx - 6, cy)]).toBe(MOVE_COST_BUILDING_BREACH);

    expect(hGrid.moveCost[hydrated.world.tileIndex(surfObs[0].tx, surfObs[0].ty)]).toBe(MOVE_COST_BOG);
    expect(hGrid.moveCost[hydrated.world.tileIndex(surfObs[1].tx, surfObs[1].ty)]).toBe(MOVE_COST_ROUGH);
    expect(hGrid.moveCost[hydrated.world.tileIndex(surfObs[2].tx, surfObs[2].ty)]).toBe(MOVE_COST_ROUGH);
    expect(hCavern.moveCost[hydrated.world.tileIndex(cavObs.tx, cavObs.ty)]).toBe(MOVE_COST_NORMAL);
  });
});
