import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '../src/content/index.ts';
import { DEFAULT_SANDBOX_RULES } from '../src/core/types.ts';
import {
  bytesToBase64Url,
  crc32Hex,
  encodeStateToV5Payload,
  exportSaveCodeAsync,
  hydrateV5PayloadToState,
  importSaveCodeAsync,
} from '../src/persistence/codec.ts';
import {
  createDefaultVillagerNeeds,
  createEmptyWildlifeTrust,
  ensureWorldChemistry,
  migrateV1ToV2,
  migrateV1ToV5,
  migrateV2ToV5,
  migrateV3ToV5,
  migrateV4ToV5,
  normalizeStaleDawnSummary,
} from '../src/persistence/migrations.ts';
import { SaveManager } from '../src/persistence/saveManager.ts';
import {
  decodeByteRle,
  decodeQuantizedRle,
  encodeByteRle,
  encodeQuantizedRle,
  encodeReclaimedRle,
  HH1_CODE_PREFIX,
  HH2_CODE_PREFIX,
  HH3_UNCOMPRESSED_PREFIX,
  HH4_COMPRESSED_PREFIX,
  HH4_UNCOMPRESSED_PREFIX,
  HH5_COMPRESSED_PREFIX,
  HH5_UNCOMPRESSED_PREFIX,
  LEGACY_BACKUP_KEY,
  LEGACY_SAVE_KEY_V1,
  LEGACY_SAVE_KEY_V2,
  LEGACY_V1_COLS,
  LEGACY_V1_ROWS,
  SAVE_BACKUP_KEY_V4,
  SAVE_BACKUP_KEY_V5,
  SAVE_KEY_V3,
  SAVE_KEY_V4,
  SAVE_KEY_V5,
  SAVE_VERSION,
  validateSavePayloadV4,
  validateSavePayloadV5,
  type LegacyV1State,
  type SavePayloadV3,
  type SavePayloadV4,
} from '../src/persistence/schema.ts';
import { recordTerraformDelta } from '../src/persistence/terracing.ts';
import type { IStorageAdapter } from '../src/platform/types.ts';
import {
  computeStateChecksum,
  createInitialSimState,
  recomputeCavernLightField,
  type SimState,
} from '../src/sim/state.ts';
import { generateIsland } from '../src/world/islandGen.ts';
import {
  ICE_FREEZE_THRESHOLD,
  MOVE_COST_IMPASSABLE,
  MOVE_COST_NORMAL,
  TerrainId,
  TILE_FLAG_FROZEN_ICE,
  TILE_FLAG_PATH,
} from '../src/world/types.ts';
import { createWorldState } from '../src/world/worldState.ts';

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

function makeGoldenV1Fixture(): LegacyV1State {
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
        obstacle: null,
        crop:
          c === 3 && r === 6
            ? { type: 'pumpkin', growth: 2, maxGrowth: 2, watered: true, wateredBonus: true }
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
            : null,
        decorVariant: (c + r) % 4,
      });
    }
    tiles.push(row);
  }
  return {
    version: 1,
    rngState: 77889911,
    nextEntityId: 40,
    day: 5,
    phase: 'day',
    dayTimeLeft: 50,
    dayDuration: 75,
    dayPaused: false,
    nightSpeed: 1,
    selectedSeed: 'pumpkin',
    resources: { wood: 42, stone: 28, embers: 95 },
    inventory: { pumpkins: 4, ghostberries: 2, boneturnips: 1, moonblooms: 1 },
    seeds: { pumpkin: 5, wispberry: 2, boneturnip: 1, moonbloom: 1 },
    energy: 14,
    maxEnergy: 16,
    cabin: { level: 2, hp: 150, maxHp: 160, warmth: 86, maxWarmth: 100, wardCooldown: 0 },
    cat: {
      x: 3.5,
      y: 6.0,
      homeX: 3.5,
      homeY: 6.0,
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
    totalNightsSurvived: 4,
    totalMonstersDefeated: 48,
    trophyUnlocked: false,
    lastDawnSummary: null,
  };
}

function makeGoldenV3Fixture(): SavePayloadV3 {
  const width = 80;
  const height = 80;
  const cx = 40;
  const cy = 40;
  const miasma = new Float32Array(width * height).fill(1);
  for (let ty = cy - 12; ty <= cy + 12; ty++) {
    for (let tx = cx - 12; tx <= cx + 12; tx++) {
      if (Math.hypot(tx - cx, ty - cy) <= 12) miasma[ty * width + tx] = 0;
    }
  }
  return {
    version: 3,
    worldConfig: { seed: 'V3-TO-V5-SEED', width, height, generatorVersion: 3 },
    rngSimState: [11, 22, 33, 44],
    tick: 50_000,
    nextEntityId: 120,
    day: 8,
    phase: 'day',
    clockHour: 10.5,
    phaseElapsed: 60,
    dayDurationSeconds: 240,
    duskDurationSeconds: 24,
    paused: false,
    speed: 1,
    difficulty: 'standard_hearth',
    peacefulMode: false,
    moonModifier: 'none',
    isLanternNight: false,
    wallet: { timber: 90, stone: 60, embers: 220, provisions: 30 },
    seeds: { cinder_pumpkin: 6, wisp_berry: 3 },
    selectedSeed: 'cinder_pumpkin',
    cabinBuildingId: 1,
    cabinWarmth: 88,
    cabinMaxWarmth: 100,
    cabinWardCooldown: 0,
    sparkCooldown: 0,
    cozinessScore: 140,
    cozinessStars: 2,
    reclamationTier: 2,
    reclaimedPct: 26,
    lighthouseLit: false,
    ferryPierRestored: false,
    buffs: {
      ciderDaysLeft: 1,
      incenseNightsLeft: 0,
      hearthOilNightsLeft: 0,
      petZoomies: false,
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
    stats: { totalNightsSurvived: 7, totalMonstersDefeated: 112, trophyUnlocked: false },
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
    tileFlagDeltas: [[(cy + 3) * width + cx, TILE_FLAG_PATH]],
    clearedObstacleTiles: [],
    addedObstacles: [],
    buildings: [
      {
        id: 1,
        defId: 'cabin_hearth',
        tx: cx - 1,
        ty: cy - 1,
        level: 2,
        hp: 340,
        maxHp: 350,
        ruined: false,
        constructionProgress: 1,
        overbright: false,
        cooldown: 0,
        lastAngle: 0,
        pulseTimer: 0,
        targeting: 'closest',
        assignedVillagerIds: [],
      },
    ],
    crops: [],
    shrines: [],
    villagers: [],
    pendingVisitors: [],
    pets: [],
    enemies: [],
    projectiles: [],
    drops: [],
    waveQueue: [],
  };
}

function makeGoldenV4Fixture(overrides: Partial<SavePayloadV4> = {}): SavePayloadV4 {
  const width = 80;
  const height = 80;
  const gen = generateIsland(
    { seed: 'V4-GOLDEN-TO-V5', width, height, generatorVersion: 4 },
    DEFAULT_CONTENT,
  );
  const cx = gen.cabinAnchor.tx + 1;
  const cy = gen.cabinAnchor.ty + 1;
  const miasma = new Float32Array(gen.grid.islandMiasma);
  for (let ty = cy - 14; ty <= cy + 14; ty++) {
    for (let tx = cx - 14; tx <= cx + 14; tx++) {
      if (Math.hypot(tx - cx, ty - cy) <= 14) miasma[ty * width + tx] = 0;
    }
  }
  const wet = new Float32Array(width * height);
  wet[cy * width + cx] = 0.65;

  return {
    version: 4,
    worldConfig: { seed: 'V4-GOLDEN-TO-V5', width, height, generatorVersion: 4 },
    rngSimState: [101, 202, 303, 404],
    rngWeatherState: [505, 606, 707, 808],
    rngEcologyState: [909, 1010, 1111, 1212],
    tick: 98_500,
    nextEntityId: 350,
    day: 14,
    phase: 'day',
    clockHour: 13.5,
    phaseElapsed: 120,
    dayDurationSeconds: 240,
    duskDurationSeconds: 24,
    paused: false,
    speed: 2,
    difficulty: 'standard_hearth',
    peacefulMode: true,
    moonModifier: 'peaceful_autumn',
    isLanternNight: false,
    activeLayer: 1,
    weather: {
      current: 'moonlit_frost',
      target: 'golden_autumn',
      transitionProgress: 0.4,
      pressureHpa: 1022,
      pressureTrend: 1,
      humidity: 0.55,
      temperatureC: 0.4,
      windAngle: 0.8,
      windSpeed: 0.42,
      windX: Math.cos(0.8) * 0.42,
      windZ: Math.sin(0.8) * 0.42,
      rainIntensity: 0,
      frostIntensity: 0.88,
      cloudCover: 0.25,
      tideHeight: 0.12,
      lightningFlash: 0,
      lightningCooldown: 12,
      forecastNext: 'golden_autumn',
      forecastHoursAway: 4,
      overrideWeather: null,
    },
    frostwardDaysRemaining: 2,
    discoveredPortalIds: [1],
    deepheartCleansed: true,
    wallet: {
      timber: 160,
      stone: 110,
      embers: 480,
      provisions: 52,
      witchstone: 8,
      frostward_tea: 2,
    },
    seeds: { cinder_pumpkin: 10, glowcap_mushroom: 4 },
    selectedSeed: 'cinder_pumpkin',
    cabinBuildingId: 1,
    cabinWarmth: 94,
    cabinMaxWarmth: 100,
    cabinWardCooldown: 0,
    sparkCooldown: 0,
    cozinessScore: 280,
    cozinessStars: 4,
    reclamationTier: 3,
    reclaimedPct: 48.2,
    lighthouseLit: false,
    ferryPierRestored: true,
    buffs: {
      ciderDaysLeft: 2,
      incenseNightsLeft: 1,
      hearthOilNightsLeft: 0,
      frostwardDaysLeft: 2,
      deepheartShieldToday: true,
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
    stats: { totalNightsSurvived: 13, totalMonstersDefeated: 215, trophyUnlocked: true },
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
    wetnessRle: encodeQuantizedRle(wet, 1000),
    tileFlagDeltas: [],
    clearedObstacleTiles: [],
    addedObstacles: [],
    cavernDelta: {
      tileFlagDeltas: [],
      clearedObstacleTiles: [],
      addedObstacles: [],
    },
    buildings: [
      {
        id: 1,
        defId: 'cabin_hearth',
        tx: gen.cabinAnchor.tx,
        ty: gen.cabinAnchor.ty,
        layer: 0,
        level: 3,
        hp: 470,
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
        id: 2,
        defId: 'hearth_beacon',
        tx: cx + 5,
        ty: cy,
        layer: 0,
        level: 2,
        hp: 140,
        maxHp: 140,
        ruined: false,
        constructionProgress: 1,
        overbright: true,
        crystalLensInstalled: true,
        cooldown: 0,
        lastAngle: 0,
        pulseTimer: 0,
        targeting: 'closest',
        assignedVillagerIds: [],
      },
    ],
    crops: [],
    shrines: [
      {
        id: 15,
        shrineId: 'deepheart_sanctum',
        biomeId: 'obsidian_crags',
        tx: cx,
        ty: cy,
        layer: 1,
        discovered: true,
        cleansed: true,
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
        layer: 0,
        x: cx + 1.5,
        y: cy + 2.5,
        facingX: 1,
        homeId: null,
        jobId: 'woodcutter',
        workplaceId: null,
        scheduleBlock: 'morning_shift',
        taskKind: 'work',
        taskTargetX: cx + 3,
        taskTargetY: cy + 2,
        taskTimer: 1.5,
        indoors: false,
        wearingCloak: true,
        shelteredInCave: false,
        warmth: 84,
        rest: 78,
        social: 91,
        mood: 'radiant',
        spookedTimer: 0,
        playerFriendship: 320,
        chattedToday: true,
        giftedToday: false,
        perkUnlocked: true,
        bonds: { '31': 72 },
        activeFavor: {
          id: 'favor-cider-1',
          kind: 'gift_item',
          targetId: 'pumpkin_cider',
          requiredCount: 1,
          progress: 0,
          rewardEmbers: 22,
          rewardFriendship: 30,
        },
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
        layer: 0,
        x: cx + 0.5,
        y: cy + 2.5,
        homeX: cx + 0.5,
        homeY: cy + 2.5,
        facingX: 1,
        affection: 340,
        pettedToday: true,
        treatedToday: false,
        behaviorState: 'nap',
        behaviorTimer: 2,
        perkCooldown: 0,
      },
    ],
    wildlife: [
      {
        id: 60,
        kind: 'autumn_deer',
        herdId: 1,
        layer: 0,
        x: cx - 5,
        y: cy - 3,
        z: 0,
        vx: 0.1,
        vy: 0,
        state: 'graze',
        stateTimer: 4.2,
        homeX: cx - 5,
        homeY: cy - 3,
      },
    ],
    floraBlooms: [{ tx: cx + 1, ty: cy + 3, layer: 0, kind: 'wildflower', spawnedTick: 91_000 }],
    enemies: [],
    projectiles: [],
    drops: [],
    waveQueue: [],
    ...overrides,
  };
}

function createRichRev5State(): {
  state: SimState;
  hillTile: { tx: number; ty: number; idx: number };
  pondTile: { tx: number; ty: number; idx: number };
  groveTile: { tx: number; ty: number; idx: number };
  ashTileIdx: number;
  fireTileIdx: number;
  iceTileIdx: number;
  hysteresisIceIdx: number;
  foxId: number;
} {
  const gen = generateIsland(
    { seed: 'HOLLOW-HEARTH-REV5-SANDBOX', width: 80, height: 80, generatorVersion: 4 },
    DEFAULT_CONTENT,
  );
  const world = createWorldState(gen);
  const chemistry = ensureWorldChemistry(world);
  const state = createInitialSimState(world, DEFAULT_CONTENT, {
    seed: 'HOLLOW-HEARTH-REV5-SANDBOX',
    mapSize: 80,
    difficulty: 'standard_hearth',
    peacefulMode: false,
    startPreset: 'quick_hamlet',
  });

  // Populate all Rev 5.0 state fields explicitly
  const mutable = state as {
    saveVersion: 5;
    chemistry: typeof chemistry;
  };
  mutable.saveVersion = 5;
  mutable.chemistry = chemistry;

  state.tick = 142_800;
  state.day = 18;
  state.phase = 'day';
  state.clockHour = 15.25;
  state.phaseElapsed = 160;
  state.paused = false;
  state.speed = 2;
  state.sandboxRules = {
    creativeFreeBuild: true,
    weatherIntensity: 'dramatic',
    wildlifeAbundance: 'abundant',
    wildfireSparks: true,
    cozyFireSafeHomes: true,
    frontierMode: 'mist_frontier',
    timeFlow: 'relaxed',
  };

  // Sculpt 3 distinct terraform spots: raised hill, carved freshwater pond, planted crimson grove
  const cx = world.cabinAnchor.tx + 1;
  const cy = world.cabinAnchor.ty + 1;
  const hillTx = cx + 9;
  const hillTy = cy - 6;
  const hillIdx = world.tileIndex(hillTx, hillTy);
  world.grid.elevation[hillIdx] = 6.75;
  world.grid.slope[hillIdx] = 0.24;
  world.grid.terrainId[hillIdx] = TerrainId.ORCHARD_FLOOR;
  recordTerraformDelta(world.grid, hillIdx);

  const pondTx = cx - 8;
  const pondTy = cy + 6;
  const pondIdx = world.tileIndex(pondTx, pondTy);
  world.grid.elevation[pondIdx] = 1.15;
  world.grid.slope[pondIdx] = 0.08;
  world.grid.terrainId[pondIdx] = TerrainId.FRESHWATER_POND;
  world.grid.waterDepth[pondIdx] = 0.45;
  world.grid.moveCost[pondIdx] = MOVE_COST_IMPASSABLE;
  recordTerraformDelta(world.grid, pondIdx);

  const groveTx = cx + 7;
  const groveTy = cy + 7;
  const groveIdx = world.tileIndex(groveTx, groveTy);
  world.grid.canopyDensity[groveIdx] = 215;
  world.grid.terrainId[groveIdx] = TerrainId.PUMPKIN_LOAM;
  recordTerraformDelta(world.grid, groveIdx);

  world.grid.terrainVersion += 2;
  world.grid.waterVersion += 1;

  // Populate ChemistryGrid: ash, high fertility, active fire, frozen ice + hysteresis frozen ice
  const ashTileIdx = world.tileIndex(cx + 3, cy + 4);
  chemistry.ash[ashTileIdx] = 0.85;
  chemistry.fertility[ashTileIdx] = 1.42;
  chemistry.heat[ashTileIdx] = 0.6;
  chemistry.aroma[ashTileIdx] = 0.72;
  chemistry.sound[ashTileIdx] = 0.55;

  const fireTileIdx = world.tileIndex(cx - 5, cy - 5);
  chemistry.fire[fireTileIdx] = 195;
  chemistry.heat[fireTileIdx] = 0.95;
  chemistry.activeFireIndices[0] = fireTileIdx;
  chemistry.activeFireCount = 1;

  const iceTileIdx = world.tileIndex(cx - 6, cy + 5);
  chemistry.frost[iceTileIdx] = 0.82;
  chemistry.ice[iceTileIdx] = 210;
  chemistry.iceMask[iceTileIdx] = TILE_FLAG_FROZEN_ICE;
  world.grid.moveCost[iceTileIdx] = MOVE_COST_NORMAL;

  // Hysteresis test: ice = 120 (< 160 freeze threshold, > 70 melt threshold) STILL frozen!
  const hysteresisIceIdx = world.tileIndex(cx - 7, cy + 5);
  chemistry.frost[hysteresisIceIdx] = 0.4;
  chemistry.ice[hysteresisIceIdx] = 120;
  chemistry.iceMask[hysteresisIceIdx] = TILE_FLAG_FROZEN_ICE;
  world.grid.moveCost[hysteresisIceIdx] = MOVE_COST_NORMAL;
  chemistry.frozenTileCount = 2;

  // Wildlife trust (all 7 guilds including wild_fox), offerings, and a fire-curled wild_fox
  state.wildlifeTrust = {
    ...createEmptyWildlifeTrust(),
    wild_fox: 68,
    island_crow: 45,
    autumn_deer: 52,
  };
  const offeringId = state.nextEntityId++;
  state.wildlifeOfferings = [
    {
      id: offeringId,
      resourceId: 'wisp_berry',
      tx: cx + 2,
      ty: cy + 5,
      spawnedTick: 141_200,
      remainingCharges: 3,
    },
  ];
  const foxId = state.nextEntityId++;
  state.wildlife.set(foxId, {
    id: foxId,
    kind: 'wild_fox',
    herdId: 9,
    layer: 0,
    x: cx + 2.2,
    y: cy + 4.8,
    z: 0,
    prevX: cx + 2.2,
    prevY: cy + 4.8,
    prevZ: 0,
    vx: 0,
    vy: 0,
    state: 'curled',
    stateTimer: 18.5,
    homeX: cx + 2,
    homeY: cy + 5,
    tameLevel: 2,
    curledByFire: true,
    targetOfferingId: offeringId,
  });

  // Rich villager mind: 6 needs, utility action, moodlets, memories, rumors & explicit VillagerWish
  const villager = Array.from(state.villagers.values())[0]!;
  villager.needs = {
    ...createDefaultVillagerNeeds(),
    warmth: 96,
    nourishment: 88,
    rest: 74,
    belonging: 92,
    craft: 81,
    wonder: 95,
  };
  villager.currentAction = 'douse_brushfire';
  villager.actionLabel = 'Rushing water to the pine glade!';
  villager.actionCommitUntilTick = 143_100;
  villager.carryingWaterBucket = true;
  villager.moodlets = [
    {
      id: 'bucket_brigade_hero',
      label: 'Bucket Brigade Hero',
      delta: 14,
      expiresTick: 164_000,
      sourceTag: 'brushfire',
    },
    {
      id: 'fresh_cider_aroma',
      label: 'Fresh Cider Aroma',
      delta: 9,
      expiresTick: 152_000,
    },
  ];
  villager.memories = [
    {
      kind: 'fought_fire',
      partnerId: Array.from(state.villagers.values())[1]?.id,
      summary: 'Doused a lightning brushfire together!',
      tx: cx - 5,
      ty: cy - 5,
      layer: 0,
      day: 18,
      valence: 14,
    },
  ];
  const sharedRumor = {
    id: 'rumor-portal-nw-18',
    kind: 'undiscovered_portal' as const,
    text: 'Whispers of an untouched hillside Cave Mouth to the Northwest!',
    tx: cx - 12,
    ty: cy - 11,
    layer: 0 as const,
    originVillagerId: villager.id,
    hops: 2,
    expiresDay: 22,
    sharedWithPlayer: true,
  };
  villager.rumors = [sharedRumor];
  state.discoveredRumors = [sharedRumor];
  villager.activeWish = {
    id: 'wish-bonfire-square',
    kind: 'place_near_landmark',
    title: 'Waterfall Bench',
    objectiveText: 'Place 1 Carved Bench within 6 tiles of the Whispering Waterfall',
    targetId: 'autumn_bench',
    targetTx: cx + 6,
    targetTy: cy - 4,
    targetRadius: 6,
    requiredCount: 1,
    progress: 0,
    rewardEmbers: 30,
    rewardFriendship: 50,
  };

  // Active emergent event: Wandering Island Peddler with rotating offers!
  state.activeEvent = {
    id: 'wandering_peddler',
    label: 'Wandering Island Peddler',
    description: 'A lantern-lit skiff has anchored along the shore with autumn curiosities!',
    focusX: cx + 10,
    focusY: cy + 12,
    startedTick: 140_000,
    endsTick: 154_400,
    peddlerOffers: [
      {
        giveResource: 'cinder_pumpkin',
        giveAmount: 3,
        receiveResource: 'witchstone',
        receiveAmount: 1,
        purchased: false,
      },
      {
        giveResource: 'timber',
        giveAmount: 15,
        receiveResource: 'frostward_tea',
        receiveAmount: 1,
        purchased: true,
      },
    ],
  };
  state.lastEventEndDay = 15;

  // Ensure every other villager & wildlife entity has Rev 5.0 defaults
  for (const v of state.villagers.values()) {
    if (!v.needs) v.needs = createDefaultVillagerNeeds(v.warmth, v.rest, v.social);
    if (!v.currentAction) {
      v.currentAction = 'tinker_personal_project';
      v.actionLabel = 'Enjoying the autumn breeze';
    }
    if (typeof v.actionCommitUntilTick !== 'number') v.actionCommitUntilTick = state.tick;
    if (typeof v.carryingWaterBucket !== 'boolean') v.carryingWaterBucket = false;
    if (!Array.isArray(v.moodlets)) v.moodlets = [];
    if (!Array.isArray(v.memories)) v.memories = [];
    if (!Array.isArray(v.rumors)) v.rumors = [];
    if (v.activeWish === undefined) v.activeWish = null;
  }
  for (const wl of state.wildlife.values()) {
    if (typeof wl.tameLevel !== 'number') wl.tameLevel = 0;
  }

  for (let i = 0; i < 19; i++) state.rngSim.next();
  for (let i = 0; i < 11; i++) state.rngWeather.next();
  for (let i = 0; i < 13; i++) state.rngEcology.next();

  recomputeCavernLightField(state, DEFAULT_CONTENT);
  return {
    state,
    hillTile: { tx: hillTx, ty: hillTy, idx: hillIdx },
    pondTile: { tx: pondTx, ty: pondTy, idx: pondIdx },
    groveTile: { tx: groveTx, ty: groveTy, idx: groveIdx },
    ashTileIdx,
    fireTileIdx,
    iceTileIdx,
    hysteresisIceIdx,
    foxId,
  };
}

describe('Rev 5.0 Persistence: HH5 Codec, Chemistry/Terraform Deltas, v1->v2->v3->v4->v5 & BUG-1 Dawn Normalization', () => {
  it('encodes & decodes byte RLE (0..255) and high-range fertility RLE (0..1500) cleanly and rejects malformed strings', () => {
    const bytes = new Uint8Array([0, 0, 0, 180, 210, 210, 255, 0]);
    const rle = encodeByteRle(bytes);
    expect(rle).toBe('0:3,180,210:2,255,0');
    const dec = decodeByteRle(rle, bytes.length);
    expect(dec).not.toBeNull();
    expect(Array.from(dec!)).toEqual(Array.from(bytes));

    expect(decodeByteRle('256:8', 8)).toBeNull();
    expect(decodeByteRle('0:7', 8)).toBeNull();
    expect(decodeByteRle('0:8,', 8)).toBeNull();

    const fertility = new Float32Array([0.75, 0.75, 1.42, 1.5, 0.5]);
    const fertRle = encodeQuantizedRle(fertility, 1500);
    expect(fertRle).toBe('750:2,1420,1500,500');
    const decFert = decodeQuantizedRle(fertRle, fertility.length, 1500);
    expect(decFert).not.toBeNull();
    expect(Array.from(decFert!)).toEqual([750, 750, 1420, 1500, 500]);
  });

  it('round-trips a full Rev 5.0 sandbox island via HH5. & HH5U. preserving terraformDeltas, chemistry RLE, villager minds, wildlife trust, Peddler event & bitwise checksum parity', async () => {
    const fixture = createRichRev5State();
    const {
      state,
      hillTile,
      pondTile,
      groveTile,
      ashTileIdx,
      fireTileIdx,
      iceTileIdx,
      hysteresisIceIdx,
      foxId,
    } = fixture;
    const origChecksum = computeStateChecksum(state);

    const payload = encodeStateToV5Payload(state, {
      generateWorld: generateIsland,
      content: DEFAULT_CONTENT,
    });
    expect(validateSavePayloadV5(payload)).toBe(true);
    expect(payload.version).toBe(SAVE_VERSION);
    expect(payload.sandboxRules).toEqual(state.sandboxRules);
    expect(payload.chemistry?.ashRle).toBeDefined();
    expect(payload.chemistry?.fertilityDeltas ?? payload.chemistry?.fertilityRle).toBeDefined();
    expect(payload.chemistry?.iceRle).toBeDefined();
    expect(payload.chemistry?.iceMaskRle).toBeDefined();
    expect(payload.chemistry?.fireRle).toBeDefined();
    expect(payload.terraformDeltas).toBeDefined();
    expect(payload.terraformDeltas!.length).toBeGreaterThanOrEqual(3);

    // Direct hydration
    const hydrated = hydrateV5PayloadToState(
      payload,
      DEFAULT_CONTENT,
      generateIsland,
      createWorldState,
    );
    expect(computeStateChecksum(hydrated)).toBe(origChecksum);

    // Portable HH5. compressed code round-trip (also testing standalone exportSaveCodeAsync fallback diff!)
    const code = await exportSaveCodeAsync(state);
    expect(code.startsWith(HH5_COMPRESSED_PREFIX)).toBe(true);

    const imported = await importSaveCodeAsync(
      code,
      DEFAULT_CONTENT,
      generateIsland,
      createWorldState,
    );
    expect(imported).not.toBeNull();
    expect(imported!.migratedFrom).toBeUndefined();
    const restored = imported!.state;

    // 1. Bitwise state checksum parity
    expect(computeStateChecksum(restored)).toBe(origChecksum);
    expect(restored.saveVersion).toBe(5);

    // 2. Sandbox rules
    expect(restored.sandboxRules).toEqual(state.sandboxRules);

    // 3. Sparse terraformDeltas accurately reapplied onto fresh procedural island!
    expect(restored.world.grid.elevation[hillTile.idx]).toBeCloseTo(6.75, 2);
    expect(restored.world.grid.slope[hillTile.idx]).toBeCloseTo(0.24, 3);
    expect(restored.world.grid.terrainId[hillTile.idx]).toBe(TerrainId.ORCHARD_FLOOR);

    expect(restored.world.grid.terrainId[pondTile.idx]).toBe(TerrainId.FRESHWATER_POND);
    expect(restored.world.grid.waterDepth[pondTile.idx]).toBeCloseTo(0.45, 2);
    expect(restored.world.grid.moveCost[pondTile.idx]).toBe(MOVE_COST_IMPASSABLE);
    expect(restored.world.grid.waterVersion).toBeGreaterThan(1);

    expect(restored.world.grid.canopyDensity[groveTile.idx]).toBe(215);
    expect(restored.world.grid.terrainId[groveTile.idx]).toBe(TerrainId.PUMPKIN_LOAM);

    // 4. Compact RLE chemistry: ash, fertility, activeFireIndices, frozen ice + hysteresis walkability!
    expect(restored.chemistry.ash[ashTileIdx]).toBeCloseTo(0.85, 3);
    expect(restored.chemistry.fertility[ashTileIdx]).toBeCloseTo(1.42, 3);
    expect(restored.chemistry.heat[ashTileIdx]).toBeCloseTo(0.6, 3);
    expect(restored.chemistry.aroma[ashTileIdx]).toBeCloseTo(0.72, 3);
    expect(restored.chemistry.sound[ashTileIdx]).toBeCloseTo(0.55, 3);

    expect(restored.chemistry.fire[fireTileIdx]).toBe(195);
    expect(restored.chemistry.activeFireCount).toBe(1);
    expect(restored.chemistry.activeFireIndices[0]).toBe(fireTileIdx);

    expect(restored.chemistry.ice[iceTileIdx]).toBe(210);
    expect(restored.chemistry.iceMask[iceTileIdx]).toBe(TILE_FLAG_FROZEN_ICE);
    expect(restored.world.grid.moveCost[iceTileIdx]).toBe(MOVE_COST_NORMAL);
    expect(restored.chemistry.ice[hysteresisIceIdx]).toBe(120);
    expect(restored.chemistry.ice[hysteresisIceIdx]).toBeLessThan(ICE_FREEZE_THRESHOLD);
    expect(restored.chemistry.iceMask[hysteresisIceIdx]).toBe(TILE_FLAG_FROZEN_ICE);
    expect(restored.world.grid.moveCost[hysteresisIceIdx]).toBe(MOVE_COST_NORMAL);
    expect(restored.chemistry.frozenTileCount).toBe(2);

    // 5. Wildlife trust, offerings & curled wild_fox
    expect(restored.wildlifeTrust.wild_fox).toBe(68);
    expect(restored.wildlifeTrust.island_crow).toBe(45);
    expect(restored.wildlifeTrust.autumn_deer).toBe(52);
    expect(restored.wildlifeOfferings).toHaveLength(1);
    expect(restored.wildlifeOfferings[0].resourceId).toBe('wisp_berry');
    const restoredFox = restored.wildlife.get(foxId)!;
    expect(restoredFox).toBeDefined();
    expect(restoredFox.kind).toBe('wild_fox');
    expect(restoredFox.state).toBe('curled');
    expect(restoredFox.tameLevel).toBe(2);
    expect(restoredFox.curledByFire).toBe(true);
    expect(restoredFox.targetOfferingId).toBe(restored.wildlifeOfferings[0].id);

    // 6. Villager needs, moodlets, memories, rumors, activeWish & discoveredRumors
    const restoredVillager = Array.from(restored.villagers.values())[0]!;
    expect(restoredVillager.needs).toEqual({
      warmth: 96,
      nourishment: 88,
      rest: 74,
      belonging: 92,
      craft: 81,
      wonder: 95,
    });
    expect(restoredVillager.currentAction).toBe('douse_brushfire');
    expect(restoredVillager.carryingWaterBucket).toBe(true);
    expect(restoredVillager.moodlets).toHaveLength(2);
    expect(restoredVillager.moodlets[0].id).toBe('bucket_brigade_hero');
    expect(restoredVillager.memories).toHaveLength(1);
    expect(restoredVillager.memories[0].kind).toBe('fought_fire');
    expect(restoredVillager.rumors).toHaveLength(1);
    expect(restored.discoveredRumors).toHaveLength(1);
    expect(restored.discoveredRumors[0].kind).toBe('undiscovered_portal');
    expect(restoredVillager.activeWish?.objectiveText).toContain('Carved Bench');
    expect(restoredVillager.activeWish?.targetRadius).toBe(6);

    // 7. Active Emergent Event (Wandering Peddler offers preserved!)
    expect(restored.activeEvent?.id).toBe('wandering_peddler');
    expect(restored.activeEvent?.peddlerOffers).toHaveLength(2);
    expect(restored.activeEvent?.peddlerOffers?.[0].purchased).toBe(false);
    expect(restored.activeEvent?.peddlerOffers?.[1].purchased).toBe(true);
    expect(restored.lastEventEndDay).toBe(15);

    // 8. Re-saving restored state preserves terraformDeltas & checksum idempotently!
    const secondCode = await exportSaveCodeAsync(restored);
    const secondImported = await importSaveCodeAsync(
      secondCode,
      DEFAULT_CONTENT,
      generateIsland,
      createWorldState,
    );
    expect(secondImported).not.toBeNull();
    expect(computeStateChecksum(secondImported!.state)).toBe(origChecksum);
    expect(secondImported!.state.world.grid.elevation[hillTile.idx]).toBeCloseTo(6.75, 2);
    expect(secondImported!.state.world.grid.terrainId[pondTile.idx]).toBe(TerrainId.FRESHWATER_POND);

    // 9. HH5U. uncompressed fallback round-trip
    const g = globalThis as unknown as { CompressionStream?: unknown };
    const savedCtor = g.CompressionStream;
    try {
      g.CompressionStream = undefined;
      const uncompressed = await exportSaveCodeAsync(state);
      expect(uncompressed.startsWith(HH5_UNCOMPRESSED_PREFIX)).toBe(true);
      const fromUncompressed = await importSaveCodeAsync(
        uncompressed,
        DEFAULT_CONTENT,
        generateIsland,
        createWorldState,
      );
      expect(fromUncompressed).not.toBeNull();
      expect(computeStateChecksum(fromUncompressed!.state)).toBe(origChecksum);
    } finally {
      g.CompressionStream = savedCtor;
    }
  });

  it('preserves full lossless v1 -> v2 -> v3 -> v4 -> v5 migration chain & decodes HH1..HH5 seamlessly', async () => {
    // 1. Frozen v4 -> v5 migration (direct + HH4U. + HH4. compressed!)
    const v4 = makeGoldenV4Fixture();
    expect(validateSavePayloadV4(v4)).toBe(true);

    const fromV4Direct = migrateV4ToV5(v4, DEFAULT_CONTENT, generateIsland, createWorldState);
    expect(fromV4Direct).not.toBeNull();
    expect(fromV4Direct!.saveVersion).toBe(5);
    expect(fromV4Direct!.day).toBe(14);
    expect(fromV4Direct!.activeLayer).toBe(1);
    expect(fromV4Direct!.weather.current).toBe('moonlit_frost');
    expect(fromV4Direct!.deepheartCleansed).toBe(true);
    expect(fromV4Direct!.sandboxRules.frontierMode).toBe('cozy_peaceful');
    expect(fromV4Direct!.wildlifeTrust.wild_fox).toBe(0);
    expect(fromV4Direct!.chemistry.fertility.length).toBe(80 * 80);

    // Migrated v4 villager's legacy activeFavor becomes a legible VillagerWish (BUG-2!)
    const migratedBarnaby = fromV4Direct!.villagers.get(30)!;
    expect(migratedBarnaby.needs.warmth).toBe(84);
    expect(migratedBarnaby.needs.belonging).toBe(91);
    expect(migratedBarnaby.bonds[31]).toBe(72);
    expect(migratedBarnaby.activeWish).not.toBeNull();
    expect(migratedBarnaby.activeWish!.objectiveText).toContain('Pumpkin Spice Cider');
    expect(fromV4Direct!.buildings.get(2)!.crystalLensInstalled).toBe(true);

    // HH4U. and HH4. compressed portable codes decode & migrate with migratedFrom = 4
    const v4Bytes = new TextEncoder().encode(JSON.stringify(v4));
    const hh4u = `${HH4_UNCOMPRESSED_PREFIX}${crc32Hex(v4Bytes)}.${bytesToBase64Url(v4Bytes)}`;
    const resHH4U = await importSaveCodeAsync(hh4u, DEFAULT_CONTENT, generateIsland, createWorldState);
    expect(resHH4U?.migratedFrom).toBe(4);
    expect(resHH4U?.state.saveVersion).toBe(5);
    expect(resHH4U?.state.wallet.embers).toBe(480);

    const stream = new CompressionStream('deflate-raw');
    const writer = stream.writable.getWriter();
    void writer.write(v4Bytes).then(() => writer.close());
    const reader = stream.readable.getReader();
    const chunks: Uint8Array[] = [];
    let totalLen = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        totalLen += value.byteLength;
      }
    }
    const deflatedV4 = new Uint8Array(totalLen);
    let offset = 0;
    for (const ch of chunks) {
      deflatedV4.set(ch, offset);
      offset += ch.byteLength;
    }
    const hh4 = `${HH4_COMPRESSED_PREFIX}${crc32Hex(deflatedV4)}.${bytesToBase64Url(deflatedV4)}`;
    const resHH4 = await importSaveCodeAsync(hh4, DEFAULT_CONTENT, generateIsland, createWorldState);
    expect(resHH4?.migratedFrom).toBe(4);
    expect(resHH4?.state.saveVersion).toBe(5);

    // 2. v3 -> v5 (direct + HH3U.)
    const v3 = makeGoldenV3Fixture();
    const fromV3 = migrateV3ToV5(v3, DEFAULT_CONTENT, generateIsland, createWorldState);
    expect(fromV3?.saveVersion).toBe(5);
    expect(fromV3?.day).toBe(8);
    expect(fromV3?.wallet.embers).toBe(220);

    const v3Bytes = new TextEncoder().encode(JSON.stringify(v3));
    const hh3u = `${HH3_UNCOMPRESSED_PREFIX}${crc32Hex(v3Bytes)}.${bytesToBase64Url(v3Bytes)}`;
    const resHH3U = await importSaveCodeAsync(hh3u, DEFAULT_CONTENT, generateIsland, createWorldState);
    expect(resHH3U?.migratedFrom).toBe(3);
    expect(resHH3U?.state.saveVersion).toBe(5);

    // 3. v1 -> v2 -> v5 (direct + HH1: + HH2:)
    const v1 = makeGoldenV1Fixture();
    const v2 = migrateV1ToV2(v1)!;
    expect(v2).not.toBeNull();
    const fromV2 = migrateV2ToV5(v2, DEFAULT_CONTENT, generateIsland, createWorldState)!;
    expect(fromV2.saveVersion).toBe(5);
    expect(fromV2.wallet.embers).toBe(95);

    const fromV1 = migrateV1ToV5(v1, DEFAULT_CONTENT, generateIsland, createWorldState)!;
    expect(fromV1.saveVersion).toBe(5);
    expect(fromV1.day).toBe(5);
    expect(fromV1.sandboxRules).toEqual(DEFAULT_SANDBOX_RULES);

    const hh1 = `${HH1_CODE_PREFIX}${bytesToBase64Url(new TextEncoder().encode(JSON.stringify(v1)))}`;
    const hh2 = `${HH2_CODE_PREFIX}${bytesToBase64Url(new TextEncoder().encode(JSON.stringify(v2)))}`;
    expect(
      (await importSaveCodeAsync(hh1, DEFAULT_CONTENT, generateIsland, createWorldState))?.migratedFrom,
    ).toBe(1);
    expect(
      (await importSaveCodeAsync(hh2, DEFAULT_CONTENT, generateIsland, createWorldState))?.migratedFrom,
    ).toBe(2);
  });

  it('normalizes stale dawn_summary saves cleanly on encode, hydrate & migration without trapping reloads (BUG-1)', async () => {
    const { state } = createRichRev5State();
    state.day = 3;
    state.phase = 'dawn_summary';
    state.clockHour = 6.0;
    state.lastDawnSummary = {
      nightNumber: 3,
      survived: true,
      monstersDefeated: 14,
      embersEarned: 62,
      timberBonus: 18,
      stoneBonus: 9,
      cropsMatured: 3,
      buildingsRepaired: 1,
      cozinessDelta: 8,
      reclaimedPct: 32,
      bossDefeated: false,
    };
    state.world.grid.seaFogCurr[100] = 0.7;

    // 1. Saving while in live `dawn_summary` does NOT mutate live UI state, yet persists clean Day 4 morning!
    const { adapter } = createTestStorageAdapter();
    const saveMgr = new SaveManager(adapter, DEFAULT_CONTENT, generateIsland, createWorldState);
    expect(await saveMgr.saveActive(state)).toBe(true);
    expect(state.phase).toBe('dawn_summary');
    expect(state.day).toBe(3);

    const loaded = await saveMgr.loadActive();
    expect(loaded).not.toBeNull();
    expect(loaded!.state.phase).toBe('day');
    expect(loaded!.state.day).toBe(4);
    expect(loaded!.state.clockHour).toBe(6.0);
    expect(loaded!.state.lastDawnSummary).toBeNull();
    expect(loaded!.state.enemies.size).toBe(0);
    expect(loaded!.state.world.grid.seaFogCurr[100]).toBe(0);

    // 2. Loading a legacy Rev 4.0 save trapped in `dawn_summary` normalizes to Day N+1 morning!
    const staleV4 = makeGoldenV4Fixture({
      day: 1,
      phase: 'dawn_summary',
      clockHour: 6.0,
      lastDawnSummary: {
        nightNumber: 1,
        survived: true,
        monstersDefeated: 8,
        embersEarned: 43,
        timberBonus: 13,
        stoneBonus: 5,
        cropsMatured: 1,
        buildingsRepaired: 0,
        cozinessDelta: 4,
        reclaimedPct: 20,
        bossDefeated: false,
      },
    });
    const migratedFromStaleV4 = migrateV4ToV5(
      staleV4,
      DEFAULT_CONTENT,
      generateIsland,
      createWorldState,
    )!;
    expect(migratedFromStaleV4.phase).toBe('day');
    expect(migratedFromStaleV4.day).toBe(2);
    expect(migratedFromStaleV4.clockHour).toBe(6.0);
    expect(migratedFromStaleV4.lastDawnSummary).toBeNull();

    // 3. Direct helper normalizeStaleDawnSummary handles raw stale v5 payloads too!
    const rawStaleV5 = encodeStateToV5Payload(migratedFromStaleV4);
    rawStaleV5.day = 7;
    rawStaleV5.phase = 'dawn_summary';
    rawStaleV5.lastDawnSummary = {
      nightNumber: 7,
      survived: true,
      monstersDefeated: 20,
      embersEarned: 90,
      timberBonus: 20,
      stoneBonus: 12,
      cropsMatured: 4,
      buildingsRepaired: 2,
      cozinessDelta: 6,
      reclaimedPct: 50,
      bossDefeated: false,
    };
    expect(validateSavePayloadV5(rawStaleV5)).toBe(true);
    const hydratedStaleV5 = hydrateV5PayloadToState(
      rawStaleV5,
      DEFAULT_CONTENT,
      generateIsland,
      createWorldState,
    );
    expect(hydratedStaleV5.phase).toBe('day');
    expect(hydratedStaleV5.day).toBe(8);
    expect(hydratedStaleV5.lastDawnSummary).toBeNull();
    expect(normalizeStaleDawnSummary(hydratedStaleV5)).toBe(false);
  });

  it('manages SaveManager v5 ring (SAVE_KEY_V5/BACKUP), auto-migrates SAVE_KEY_V4 on boot & clears all v1..v5 slots on Reset', async () => {
    const { adapter, asyncStore, legacySyncStore } = createTestStorageAdapter();
    const mgr = new SaveManager(adapter, DEFAULT_CONTENT, generateIsland, createWorldState);

    // Boot auto-migration from SAVE_KEY_V4 -> persists SAVE_KEY_V5 + archival LEGACY_BACKUP_KEY
    const v4Json = JSON.stringify(makeGoldenV4Fixture());
    asyncStore.set(SAVE_KEY_V4, v4Json);
    expect(await mgr.hasActiveSave()).toBe(true);

    const booted = await mgr.loadActive();
    expect(booted?.migratedFrom).toBe(4);
    expect(booted?.state.saveVersion).toBe(5);
    expect(booted?.state.day).toBe(14);
    expect(asyncStore.has(SAVE_KEY_V5)).toBe(true);
    expect(asyncStore.get(LEGACY_BACKUP_KEY)).toBe(v4Json);

    // Rotate backup ring & test crash recovery on corrupt active v5 slot
    booted!.state.day = 19;
    expect(await mgr.saveActive(booted!.state)).toBe(true);
    expect(asyncStore.has(SAVE_BACKUP_KEY_V5)).toBe(true);

    asyncStore.set(SAVE_KEY_V5, '{truncated-crash');
    const recovered = await mgr.loadActive();
    expect(recovered).not.toBeNull();
    expect(recovered!.state.day).toBe(14);

    // Reset Homestead removes v5/v4/v3/v2/v1 without touching archival LEGACY_BACKUP_KEY
    asyncStore.set(SAVE_BACKUP_KEY_V4, v4Json);
    asyncStore.set(SAVE_KEY_V3, JSON.stringify(makeGoldenV3Fixture()));
    legacySyncStore.set(LEGACY_SAVE_KEY_V2, JSON.stringify(migrateV1ToV2(makeGoldenV1Fixture())));
    legacySyncStore.set(LEGACY_SAVE_KEY_V1, JSON.stringify(makeGoldenV1Fixture()));

    await mgr.clearActive();
    expect(asyncStore.has(SAVE_KEY_V5)).toBe(false);
    expect(asyncStore.has(SAVE_BACKUP_KEY_V5)).toBe(false);
    expect(asyncStore.has(SAVE_KEY_V4)).toBe(false);
    expect(asyncStore.has(SAVE_BACKUP_KEY_V4)).toBe(false);
    expect(asyncStore.has(SAVE_KEY_V3)).toBe(false);
    expect(legacySyncStore.has(LEGACY_SAVE_KEY_V2)).toBe(false);
    expect(legacySyncStore.has(LEGACY_SAVE_KEY_V1)).toBe(false);
    expect(asyncStore.get(LEGACY_BACKUP_KEY)).toBe(v4Json);
    expect(await mgr.hasActiveSave()).toBe(false);
    expect(await mgr.loadActive()).toBeNull();
  });

  it('strictly rejects malformed Rev 5.0 fields (sandboxRules, chemistry RLE, terraformDeltas, wishes, Peddler offers)', () => {
    const { state } = createRichRev5State();
    const valid = encodeStateToV5Payload(state, {
      generateWorld: generateIsland,
      content: DEFAULT_CONTENT,
    });
    expect(validateSavePayloadV5(valid)).toBe(true);
    expect(
      validateSavePayloadV5({
        ...valid,
        sandboxRules: { ...valid.sandboxRules, timeFlow: 'warp_speed' },
      }),
    ).toBe(false);
    expect(
      validateSavePayloadV5({
        ...valid,
        chemistry: { ...valid.chemistry, fireRle: '300:6400' },
      }),
    ).toBe(false);
    expect(
      validateSavePayloadV5({
        ...valid,
        terraformDeltas: [[999999, 1, 100, 100, 0, 0]],
      }),
    ).toBe(false);
    expect(
      validateSavePayloadV5({
        ...valid,
        wildlifeTrust: { wild_fox: 150 },
      }),
    ).toBe(false);
    expect(
      validateSavePayloadV5({
        ...valid,
        activeEvent: {
          ...valid.activeEvent!,
          peddlerOffers: [
            {
              giveResource: 'bogus_item',
              giveAmount: 1,
              receiveResource: 'embers',
              receiveAmount: 5,
              purchased: false,
            },
          ],
        },
      }),
    ).toBe(false);
  });

  it('automatically captures & restores live WorldState.applyTerraformBrush sculpts via SaveManager HH5. round-trip without manual recording', async () => {
    const gen = generateIsland(
      { seed: 'LIVE-TERRAFORM-ROUNDTRIP-5', width: 80, height: 80, generatorVersion: 4 },
      DEFAULT_CONTENT,
    );
    const world = createWorldState(gen);
    const state = createInitialSimState(world, DEFAULT_CONTENT, {
      seed: 'LIVE-TERRAFORM-ROUNDTRIP-5',
      mapSize: 80,
      difficulty: 'standard_hearth',
      peacefulMode: false,
      startPreset: 'quick_hamlet',
    });

    // Find a valid sculptable inland tile well away from cabin/shrines/portals
    const cx = world.cabinAnchor.tx + 1;
    const cy = world.cabinAnchor.ty + 1;
    let hillTarget: { tx: number; ty: number } | null = null;
    let pondTarget: { tx: number; ty: number } | null = null;
    for (let ty = 12; ty < 68; ty++) {
      for (let tx = 12; tx < 68; tx++) {
        if (Math.hypot(tx - cx, ty - cy) < 10) continue;
        const idx = world.tileIndex(tx, ty);
        if (
          world.grid.terrainId[idx] === TerrainId.PINE_MOSS &&
          world.grid.buildingAt[idx] === 0 &&
          world.grid.shrineAt[idx] === 0 &&
          world.grid.cavePortalAt[idx] === 0
        ) {
          if (!hillTarget) {
            const res = world.applyTerraformBrush?.('raise_hill', tx, ty);
            if (res?.ok && res.changedTiles > 0) {
              hillTarget = { tx, ty };
            }
          } else if (!pondTarget && Math.hypot(tx - hillTarget.tx, ty - hillTarget.ty) >= 8) {
            const res = world.applyTerraformBrush?.('sculpt_water', tx, ty);
            if (res?.ok && res.waterChanged) {
              pondTarget = { tx, ty };
              break;
            }
          }
        }
      }
      if (hillTarget && pondTarget) break;
    }

    expect(hillTarget).not.toBeNull();
    expect(pondTarget).not.toBeNull();

    const hillIdx = world.tileIndex(hillTarget!.tx, hillTarget!.ty);
    const pondIdx = world.tileIndex(pondTarget!.tx, pondTarget!.ty);
    const expectedHillElev = world.grid.elevation[hillIdx];
    const expectedPondTerrain = world.grid.terrainId[pondIdx];
    const expectedPondDepth = world.grid.waterDepth[pondIdx];
    expect(expectedPondDepth).toBeGreaterThan(0);

    const { adapter } = createTestStorageAdapter();
    const saveMgr = new SaveManager(adapter, DEFAULT_CONTENT, generateIsland, createWorldState);
    const code = await saveMgr.exportCode(state);
    expect(code.startsWith(HH5_COMPRESSED_PREFIX)).toBe(true);

    const restored = await saveMgr.importCode(code);
    expect(restored).not.toBeNull();
    expect(restored!.state.world.grid.elevation[hillIdx]).toBeCloseTo(expectedHillElev, 2);
    expect(restored!.state.world.grid.terrainId[pondIdx]).toBe(expectedPondTerrain);
    expect(restored!.state.world.grid.waterDepth[pondIdx]).toBeCloseTo(expectedPondDepth, 2);
    expect(computeStateChecksum(restored!.state)).toBe(computeStateChecksum(state));
  });
});
