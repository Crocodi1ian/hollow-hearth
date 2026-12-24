import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '../src/content/index.ts';
import type { ContentRegistries } from '../src/content/registry.ts';
import {
  bytesToBase64Url,
  crc32Hex,
  encodeStateToV3Payload,
  exportSaveCodeAsync,
  hydrateV3PayloadToState,
  importSaveCodeAsync,
} from '../src/persistence/codec.ts';
import { migrateV1ToV2, migrateV1ToV3, migrateV2ToV3 } from '../src/persistence/migrations.ts';
import { SaveManager } from '../src/persistence/saveManager.ts';
import {
  decodeReclaimedRle,
  encodeReclaimedRle,
  HH1_CODE_PREFIX,
  HH2_CODE_PREFIX,
  HH3_COMPRESSED_PREFIX,
  HH3_UNCOMPRESSED_PREFIX,
  LEGACY_BACKUP_KEY,
  LEGACY_SAVE_KEY_V1,
  LEGACY_SAVE_KEY_V2,
  LEGACY_V1_COLS,
  LEGACY_V1_OFFSET_COL,
  LEGACY_V1_OFFSET_ROW,
  LEGACY_V1_ROWS,
  LEGACY_V2_COLS,
  LEGACY_V2_ROWS,
  SAVE_BACKUP_KEY_V3,
  SAVE_KEY_V3,
  SAVE_VERSION,
  validateLegacyV1State,
  validateLegacyV2State,
  validateSavePayloadV3,
  type LegacyV1State,
  type LegacyV2State,
} from '../src/persistence/schema.ts';
import type { IStorageAdapter } from '../src/platform/types.ts';
import {
  computeStateChecksum,
  createFlatTestWorld,
  createInitialSimState,
  type SimState,
} from '../src/sim/state.ts';
import {
  MOVE_COST_BOG,
  MOVE_COST_BUILDING_BREACH,
  MOVE_COST_NORMAL,
  MOVE_COST_ROUGH,
  MOVE_COST_WALL_BREACH,
  TerrainId,
  TILE_FLAG_PATH,
  TILE_FLAG_RECLAIMED_EVER,
  TILE_FLAG_TILLED,
  TILE_FLAG_WATERED,
  type GeneratedWorldData,
  type IWorldState,
  type WorldConfig,
  type WorldGeneratorFn,
  type WorldStateFactoryFn,
} from '../src/world/types.ts';

// ─── Deterministic Flat Test World Generator Bridge ──────────────────────────
const worldByConfig = new WeakMap<GeneratedWorldData, IWorldState>();

const testGenerateWorld: WorldGeneratorFn = (
  config: WorldConfig,
  _content: ContentRegistries,
): GeneratedWorldData => {
  const world = createFlatTestWorld(config.width, config.height, config.seed);
  const generated: GeneratedWorldData = {
    config: world.config,
    grid: world.grid,
    cabinAnchor: world.cabinAnchor,
    porchCoord: world.porchCoord,
    shrines: world.initialShrines,
    initialObstacles: world.initialObstacles,
    starterPlots: world.starterPlots,
    totalLandTiles: world.totalLandTiles,
  };
  worldByConfig.set(generated, world);
  return generated;
};

const testCreateWorld: WorldStateFactoryFn = (generated: GeneratedWorldData): IWorldState => {
  const cached = worldByConfig.get(generated);
  if (cached) return cached;
  return createFlatTestWorld(
    generated.config.width,
    generated.config.height,
    generated.config.seed,
  );
};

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

// ─── Golden Rev 1.0 (9x11) Fixture ported verbatim from 331de74:tests/storage.test.ts ───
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

// ─── Rich Day-30 80x80 State Factory for Size & Checksum Tests ───────────────
function createBusyDay30State(): SimState {
  const world = createFlatTestWorld(80, 80, 'AUTUMN-DAY30-ISLE');
  const state = createInitialSimState(world, DEFAULT_CONTENT, {
    seed: 'AUTUMN-DAY30-ISLE',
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
  state.cabinWarmth = 92;
  state.cozinessScore = 340;
  state.cozinessStars = 4;
  state.reclamationTier = 3;
  state.ferryPierRestored = true;
  state.totalNightsSurvived = 29;
  state.totalMonstersDefeated = 412;
  state.trophyUnlocked = true;
  state.wallet.timber = 185;
  state.wallet.stone = 140;
  state.wallet.embers = 620;
  state.wallet.provisions = 78;
  state.wallet.witchstone = 11;
  state.wallet.pumpkin_cider = 4;
  state.seeds.cinder_pumpkin = 12;
  state.seeds.moonbloom = 6;
  state.seeds.cinder_apple = 4;
  state.buffs.ciderDaysLeft = 2;
  state.buffs.incenseNightsLeft = 1;

  // Reclaim a realistic 55% organic island area + a few mid-erosion edge tiles
  const cx = Math.floor(world.grid.width / 2);
  const cy = Math.floor(world.grid.height / 2);
  for (let ty = 6; ty < 74; ty++) {
    for (let tx = 6; tx < 74; tx++) {
      const idx = world.tileIndex(tx, ty);
      const dist = Math.hypot(tx - cx, ty - cy);
      if (dist <= 24) {
        world.grid.islandMiasma[idx] = 0;
        world.grid.tileFlags[idx] |= TILE_FLAG_RECLAIMED_EVER;
      } else if (dist <= 24.4) {
        world.grid.islandMiasma[idx] = 0.52;
      }
    }
  }
  state.reclaimedPct = 56.4;

  // Add 24 varied buildings across the reclaimed township
  const buildingSpecs: Array<{
    defId:
      | 'cozy_cottage'
      | 'hearth_beacon'
      | 'lantern_spire'
      | 'candle_turret'
      | 'jack_o_cannon'
      | 'bramble_snare'
      | 'salt_bell_ward'
      | 'briar_wall'
      | 'pumpkin_lamp'
      | 'autumn_bench';
    dx: number;
    dy: number;
    level: number;
  }> = [
    { defId: 'cozy_cottage', dx: -8, dy: -4, level: 2 },
    { defId: 'cozy_cottage', dx: 8, dy: -4, level: 2 },
    { defId: 'hearth_beacon', dx: -12, dy: 0, level: 2 },
    { defId: 'hearth_beacon', dx: 12, dy: 0, level: 2 },
    { defId: 'hearth_beacon', dx: 0, dy: -12, level: 2 },
    { defId: 'hearth_beacon', dx: 0, dy: 12, level: 2 },
    { defId: 'lantern_spire', dx: -15, dy: -6, level: 2 },
    { defId: 'lantern_spire', dx: 15, dy: 6, level: 2 },
    { defId: 'candle_turret', dx: -10, dy: -9, level: 2 },
    { defId: 'candle_turret', dx: 10, dy: -9, level: 2 },
    { defId: 'jack_o_cannon', dx: -10, dy: 9, level: 2 },
    { defId: 'jack_o_cannon', dx: 10, dy: 9, level: 2 },
    { defId: 'salt_bell_ward', dx: 0, dy: 15, level: 2 },
    { defId: 'bramble_snare', dx: -1, dy: 16, level: 2 },
    { defId: 'bramble_snare', dx: 1, dy: 16, level: 2 },
    { defId: 'briar_wall', dx: -3, dy: 14, level: 2 },
    { defId: 'briar_wall', dx: -2, dy: 14, level: 2 },
    { defId: 'briar_wall', dx: 2, dy: 14, level: 2 },
    { defId: 'briar_wall', dx: 3, dy: 14, level: 2 },
    { defId: 'pumpkin_lamp', dx: -4, dy: 4, level: 1 },
    { defId: 'pumpkin_lamp', dx: 4, dy: 4, level: 1 },
    { defId: 'autumn_bench', dx: -2, dy: 5, level: 1 },
    { defId: 'autumn_bench', dx: 2, dy: 5, level: 1 },
  ];

  for (const spec of buildingSpecs) {
    const def = DEFAULT_CONTENT.buildings.get(spec.defId);
    const id = state.nextEntityId++;
    const tx = cx + spec.dx;
    const ty = cy + spec.dy;
    state.buildings.set(id, {
      id,
      defId: spec.defId,
      tx,
      ty,
      width: def.size[0],
      height: def.size[1],
      level: spec.level,
      hp: def.maxHp,
      maxHp: def.maxHp,
      ruined: false,
      constructionProgress: 1,
      overbright: spec.defId === 'hearth_beacon',
      cooldown: 0,
      lastAngle: 0.5,
      pulseTimer: 0,
      targeting: spec.defId === 'lantern_spire' ? 'fogborn' : 'closest',
      assignedVillagerIds: [],
    });
    for (let y = 0; y < def.size[1]; y++) {
      for (let x = 0; x < def.size[0]; x++) {
        world.grid.buildingAt[world.tileIndex(tx + x, ty + y)] = id;
      }
    }
  }

  // Add 16 crops & 30 cobble path tiles
  for (let i = 0; i < 16; i++) {
    const tx = cx - 8 + (i % 8);
    const ty = cy + 6 + Math.floor(i / 8);
    const id = state.nextEntityId++;
    world.setTileFlag(tx, ty, TILE_FLAG_TILLED | TILE_FLAG_WATERED, true);
    state.crops.set(id, {
      id,
      cropId: i % 3 === 0 ? 'moonbloom' : i % 2 === 0 ? 'cinder_pumpkin' : 'wisp_berry',
      tx,
      ty,
      growth: 1 + (i % 2),
      wateredToday: true,
      wateredBonus: i % 2 === 0,
      perennialCooldown: 0,
    });
    world.grid.cropAt[world.tileIndex(tx, ty)] = id;
  }
  for (let d = -15; d <= 14; d++) {
    const tx = cx + d;
    const ty = cy + 3;
    if (world.grid.buildingAt[world.tileIndex(tx, ty)] === 0) {
      world.setTileFlag(tx, ty, TILE_FLAG_PATH, true);
    }
  }

  // Add 8 more villagers (total 10 villagers with bonds)
  const extraArchetypes = [
    'gideon_cog',
    'maren_wisp',
    'bram_hearth',
    'vesper_thorn',
    'corvus_watch',
    'petra_slate',
    'fiona_tide',
    'toby_wick',
  ] as const;
  for (let i = 0; i < extraArchetypes.length; i++) {
    const tmpl = DEFAULT_CONTENT.villagers.get(extraArchetypes[i]);
    const id = state.nextEntityId++;
    state.villagers.set(id, {
      id,
      archetypeId: tmpl.id,
      name: tmpl.name,
      title: tmpl.title,
      visualVariant: i + 2,
      traits: tmpl.traits,
      preferredJob: tmpl.preferredJob,
      favoriteGift: tmpl.favoriteGift,
      x: cx + (i - 4) * 1.5,
      y: cy + 3.5,
      prevX: cx + (i - 4) * 1.5,
      prevY: cy + 3.5,
      facingX: 1,
      homeId: null,
      jobId: tmpl.preferredJob,
      workplaceId: null,
      scheduleBlock: 'afternoon_shift',
      taskKind: 'work',
      taskTargetX: cx,
      taskTargetY: cy + 3,
      taskTimer: 1.5,
      activePath: [],
      pathIndex: 0,
      pendingPath: null,
      reservedKey: null,
      indoors: false,
      warmth: 88,
      rest: 82,
      social: 76,
      mood: 'cozy',
      spookedTimer: 0,
      playerFriendship: 260 + i * 20,
      chattedToday: i % 2 === 0,
      giftedToday: false,
      perkUnlocked: 260 + i * 20 >= 300,
      bonds: { [state.cabinBuildingId + 1]: 45 },
      activeFavor: null,
      speechTopic: 'cider',
      speechTimer: 2,
    });
  }

  // Clear one initial obstacle and plant a sapling
  const firstObs = Array.from(state.obstacles.values())[0];
  if (firstObs) {
    world.grid.obstacleAt[world.tileIndex(firstObs.tx, firstObs.ty)] = 0;
    state.obstacles.delete(firstObs.id);
  }
  const saplingId = state.nextEntityId++;
  state.obstacles.set(saplingId, {
    id: saplingId,
    kind: 'autumn_maple',
    tx: cx - 7,
    ty: cy - 7,
    hp: 2,
    maxHp: 2,
  });
  world.grid.obstacleAt[world.tileIndex(cx - 7, cy - 7)] = saplingId;

  // Advance rngSim so non-initial state is tested
  for (let i = 0; i < 37; i++) state.rngSim.next();

  return state;
}

describe('Rev 3.0 Persistence: Schema, HH3 Codec, Lossless v1->v2->v3 Migration & SaveManager', () => {
  it('encodes & decodes reclaimed RLE bitsets cleanly and rejects malformed RLE strings', () => {
    const miasma = new Float32Array([1, 1, 1, 0, 0, 0.2, 0.9, 1, 0]);
    const rle = encodeReclaimedRle(miasma);
    expect(rle).toBe('0;3,3,2,1');
    const decoded = decodeReclaimedRle(rle, miasma.length);
    expect(decoded).not.toBeNull();
    expect(Array.from(decoded!)).toEqual([0, 0, 0, 1, 1, 1, 0, 0, 1]);

    // Malformed RLE inputs rejected
    expect(decodeReclaimedRle('2;9', 9)).toBeNull();
    expect(decodeReclaimedRle('0;5,3', 9)).toBeNull(); // total 8 != 9
    expect(decodeReclaimedRle('0;5,5', 9)).toBeNull(); // total 10 != 9
    expect(decodeReclaimedRle('0;9,', 9)).toBeNull(); // trailing comma
    expect(decodeReclaimedRle('0;0,9', 9)).toBeNull(); // zero run
    expect(decodeReclaimedRle('0;abc', 9)).toBeNull();
  });

  it('losslessly migrates golden v1 (9x11) saves through v1->v2 (+5,+2) and v2->v3 with full carryover', () => {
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
    expect(v2!.tiles[3 + LEGACY_V1_OFFSET_ROW][3 + LEGACY_V1_OFFSET_COL].structure).toMatchObject({
      type: 'candle',
      level: 2,
      targeting: 'closest',
    });
    expect(v2!.tiles[6 + LEGACY_V1_OFFSET_ROW][3 + LEGACY_V1_OFFSET_COL].crop).toMatchObject({
      type: 'wispberry',
      growth: 2,
    });
    expect(v2!.cat.x).toBeCloseTo(3.55 + LEGACY_V1_OFFSET_COL, 4);
    expect(v2!.cat.y).toBeCloseTo(5.95 + LEGACY_V1_OFFSET_ROW, 4);
    expect(v2!.maxEnergy).toBe(20);
    expect(v2!.energy).toBe(16); // 11 + (20 - 15)
    expect(v2!.onboarding.active).toBe(false);
    expect(v2!.onboarding.step).toBe('complete');

    // Stage B: full v1 -> v2 -> v3
    const v3 = migrateV1ToV3(v1, DEFAULT_CONTENT, testGenerateWorld, testCreateWorld);
    expect(v3).not.toBeNull();
    expect(v3!.saveVersion).toBe(SAVE_VERSION);
    expect(v3!.world.config.width).toBe(80);
    expect(v3!.world.config.height).toBe(80);
    expect(v3!.world.config.seed).toBe(`LEGACY-${(v1.rngState >>> 0).toString(36).toUpperCase()}`);

    // Resources, pantry -> provisions, seeds, buffs, telemetry & nextEntityId preserved
    expect(v3!.wallet.timber).toBe(35);
    expect(v3!.wallet.stone).toBe(19);
    expect(v3!.wallet.embers).toBe(64);
    expect(v3!.wallet.cinder_pumpkin).toBe(3);
    expect(v3!.wallet.wisp_berry).toBe(2);
    expect(v3!.wallet.bone_turnip).toBe(1);
    expect(v3!.wallet.provisions).toBe(3 * 2 + 2 * 2 + 1 * 2); // 12 provisions
    expect(v3!.seeds.cinder_pumpkin).toBe(4);
    expect(v3!.seeds.wisp_berry).toBe(3);
    expect(v3!.seeds.bone_turnip).toBe(1);
    expect(v3!.selectedSeed).toBe('wisp_berry');
    expect(v3!.buffs.ciderDaysLeft).toBe(1);
    expect(v3!.day).toBe(4);
    expect(v3!.totalNightsSurvived).toBe(3);
    expect(v3!.totalMonstersDefeated).toBe(31);
    expect(v3!.trophyUnlocked).toBe(false);
    expect(v3!.nextEntityId).toBeGreaterThanOrEqual(50);

    // Cabin Lv 2 upgraded & Bramble affection = 100 + 3 * 25 = 175
    const cabin = v3!.buildings.get(v3!.cabinBuildingId)!;
    expect(cabin.level).toBe(2);
    expect(cabin.maxHp).toBe(DEFAULT_CONTENT.cabinTiers[1].maxHp);
    const bramble = v3!.pets.get('bramble_cat')!;
    expect(bramble.adopted).toBe(true);
    expect(bramble.pettedToday).toBe(true);
    expect(bramble.affection).toBe(175);

    // Torch -> hearth_beacon, Candle -> candle_turret, Wispberry -> wisp_berry
    const buildingDefs = Array.from(v3!.buildings.values()).map((b) => b.defId);
    expect(buildingDefs).toContain('hearth_beacon');
    expect(buildingDefs).toContain('candle_turret');
    expect(Array.from(v3!.crops.values()).some((c) => c.cropId === 'wisp_berry')).toBe(true);
  });

  it('shifts v2 dy >= 1 placements south by +1 tile for 3x2->3x3 Cabin porch alignment without collision', () => {
    const v2 = makeGoldenV2Save();
    // Clear existing structures/crops to isolate exact coordinate geometry
    for (let r = 0; r < LEGACY_V2_ROWS; r++) {
      for (let c = 0; c < LEGACY_V2_COLS; c++) {
        v2.tiles[r][c].structure = null;
        v2.tiles[r][c].crop = null;
        v2.tiles[r][c].tilled = false;
      }
    }

    // Starter crops directly south of v2 3x2 cabin (row 8 => dy = +1)
    v2.tiles[8][8].tilled = true;
    v2.tiles[8][8].crop = {
      type: 'pumpkin',
      growth: 2,
      maxGrowth: 2,
      watered: true,
      wateredBonus: true,
    };
    v2.tiles[8][10].tilled = true;
    v2.tiles[8][10].crop = {
      type: 'boneturnip',
      growth: 1,
      maxGrowth: 1,
      watered: false,
      wateredBonus: false,
    };
    // Structure directly south of v2 porch (row 9 => dy = +2)
    v2.tiles[9][9].structure = {
      id: 101,
      type: 'salt_bell',
      level: 3, // Also tests Lv3 -> Lv2 cap + refund!
      hp: 130,
      maxHp: 130,
      cooldown: 0,
      lastAngle: 0,
      pulseTimer: 0,
      targeting: 'strongest',
    };
    // Structure west of cabin (row 7 => dy = 0, should NOT shift!)
    v2.tiles[7][7].structure = {
      id: 102,
      type: 'torch',
      level: 1,
      hp: 45,
      maxHp: 45,
      cooldown: 0,
      lastAngle: 0,
      pulseTimer: 0,
      targeting: 'closest',
    };
    // Additional torches & scarecrow (first 2 torches -> hearth_beacon, 3rd -> pumpkin_lamp; scarecrow -> pumpkin_lamp + 10✨)
    v2.tiles[5][8].structure = {
      id: 103,
      type: 'torch',
      level: 1,
      hp: 45,
      maxHp: 45,
      cooldown: 0,
      lastAngle: 0,
      pulseTimer: 0,
      targeting: 'closest',
    };
    v2.tiles[5][10].structure = {
      id: 104,
      type: 'torch',
      level: 1,
      hp: 45,
      maxHp: 45,
      cooldown: 0,
      lastAngle: 0,
      pulseTimer: 0,
      targeting: 'closest',
    };
    v2.tiles[6][11].structure = {
      id: 105,
      type: 'scarecrow',
      level: 1,
      hp: 55,
      maxHp: 55,
      cooldown: 0,
      lastAngle: 0,
      pulseTimer: 0,
      targeting: 'closest',
    };

    // Restored landmarks -> Pioneer Boons + Barnaby + Pip
    v2.tiles[11][15].landmark = { type: 'hollow_stump', restored: true, usedToday: false, pulseTimer: 0 };
    v2.tiles[3][3].landmark = { type: 'wishing_well', restored: true, usedToday: false, pulseTimer: 0 };
    v2.trophyUnlocked = true;
    v2.buffs = { ciderBuff: true, incenseBuff: true, catZoomies: true };

    const v3 = migrateV2ToV3(v2, DEFAULT_CONTENT, testGenerateWorld, testCreateWorld)!;
    const cx = v3.world.cabinAnchor.tx + 1;
    const cy = v3.world.cabinAnchor.ty + 1;

    // 3x3 cabin occupies [cx-1..cx+1, cy-1..cy+1]; dy=+1 crops MUST land at cy+2 (NOT colliding with cy+1!)
    const pumpkin = Array.from(v3.crops.values()).find((c) => c.cropId === 'cinder_pumpkin')!;
    const turnip = Array.from(v3.crops.values()).find((c) => c.cropId === 'bone_turnip')!;
    expect(pumpkin.tx).toBe(cx - 1);
    expect(pumpkin.ty).toBe(cy + 2);
    expect(turnip.tx).toBe(cx + 1);
    expect(turnip.ty).toBe(cy + 2);

    // dy=+2 salt_bell shifts to cy+3 and caps level 3 -> 2 with +20✨ +8🪵 +8🪨 refund + Tier-2 1.45x maxHp!
    const saltBellDef = DEFAULT_CONTENT.buildings.get('salt_bell_ward');
    const expectedT2SaltHp = Math.round(saltBellDef.maxHp * 1.45);
    const saltBell = Array.from(v3.buildings.values()).find((b) => b.defId === 'salt_bell_ward')!;
    expect(saltBell.tx).toBe(cx);
    expect(saltBell.ty).toBe(cy + 3);
    expect(saltBell.level).toBe(2);
    expect(saltBell.maxHp).toBe(expectedT2SaltHp);
    expect(saltBell.hp).toBe(expectedT2SaltHp);
    expect(saltBell.targeting).toBe('strongest');

    // dy=-2 torches at (8,5) and (10,5) stay unshifted at (cx-1, cy-2) & (cx+1, cy-2) as first 2 hearth_beacons;
    // dy=0 3rd torch at (7,7) stays unshifted at (cx-2, cy) as pumpkin_lamp; scarecrow -> pumpkin_lamp + 10✨
    const beacons = Array.from(v3.buildings.values()).filter((b) => b.defId === 'hearth_beacon');
    const lamps = Array.from(v3.buildings.values()).filter((b) => b.defId === 'pumpkin_lamp');
    expect(beacons.length).toBe(2);
    expect(lamps.length).toBe(2); // 3rd torch + scarecrow
    expect(beacons.some((b) => b.tx === cx - 1 && b.ty === cy - 2)).toBe(true);
    expect(beacons.some((b) => b.tx === cx + 1 && b.ty === cy - 2)).toBe(true);
    expect(lamps.some((b) => b.tx === cx - 2 && b.ty === cy)).toBe(true);

    // Pioneer boons (2 landmarks * {20 timber, 15 stone, 35 embers, 1 witchstone}) + Lv3 refund (+8🪵, +8🪨, +20✨) + scarecrow (+10✨)
    expect(v3.wallet.timber).toBe(v2.resources.wood + 40 + 8);
    expect(v3.wallet.stone).toBe(v2.resources.stone + 30 + 8);
    expect(v3.wallet.embers).toBe(v2.resources.embers + 70 + 20 + 10);
    expect(v3.wallet.witchstone).toBe(2);

    // Hollow Stump rescues Barnaby; Wishing Well unlocks Pip Toad
    expect(Array.from(v3.villagers.values()).some((v) => v.archetypeId === 'barnaby_oak')).toBe(true);
    expect(v3.pets.get('pip_toad')?.adopted).toBe(true);
    expect(v3.trophyUnlocked).toBe(true);
    expect(v3.buffs).toMatchObject({
      ciderDaysLeft: 1,
      incenseNightsLeft: 1,
      petZoomies: true,
    });
  });

  it('refunds 100% build cost when migration placement overflows all tiles within spiral radius 6', () => {
    const v2 = makeGoldenV2Save();
    for (let r = 0; r < LEGACY_V2_ROWS; r++) {
      for (let c = 0; c < LEGACY_V2_COLS; c++) {
        v2.tiles[r][c].structure = null;
        v2.tiles[r][c].crop = null;
        v2.tiles[r][c].tilled = false;
      }
    }
    v2.tiles[5][8].structure = {
      id: 200,
      type: 'lantern_spire',
      level: 2,
      hp: 95,
      maxHp: 95,
      cooldown: 0,
      lastAngle: 0,
      pulseTimer: 0,
      targeting: 'strongest',
    };

    // Generator whose entire map around the cabin is ocean so spiral r<=6 cannot place
    const blockedGen: WorldGeneratorFn = (cfg, content) => {
      const gen = testGenerateWorld(cfg, content);
      gen.grid.terrainId.fill(TerrainId.DEEP_OCEAN);
      return gen;
    };

    const spireDef = DEFAULT_CONTENT.buildings.get('lantern_spire');
    const v3 = migrateV2ToV3(v2, DEFAULT_CONTENT, blockedGen, testCreateWorld)!;
    expect(Array.from(v3.buildings.values()).filter((b) => b.defId === 'lantern_spire').length).toBe(0);
    expect(v3.wallet.timber).toBe(
      v2.resources.wood + (spireDef.cost.timber ?? 0) + (spireDef.upgradeCost?.timber ?? 0),
    );
    expect(v3.wallet.stone).toBe(
      v2.resources.stone + (spireDef.cost.stone ?? 0) + (spireDef.upgradeCost?.stone ?? 0),
    );
    expect(v3.wallet.embers).toBe(
      v2.resources.embers + (spireDef.cost.embers ?? 0) + (spireDef.upgradeCost?.embers ?? 0),
    );
  });

  it('safely recovers mid-night & mid-defeat legacy saves to Dawn/Day with Cabin HP >= 50% and preserves dawn_summary', () => {
    const v2MidNight = makeGoldenV2Save({
      phase: 'night',
      day: 7,
      cabin: { level: 3, hp: 10, maxHp: 240, warmth: 35, maxWarmth: 100, wardCooldown: 0 },
      drops: [
        { id: 80, x: 9.2, y: 5.5, embers: 18, wood: 4, stone: 2, age: 0.5 },
        { id: 81, x: 10.1, y: 6.2, embers: 7, wood: 0, stone: 3, age: 1.0 },
      ],
      monsters: [
        {
          id: 90,
          type: 'imp',
          x: 9.5,
          y: 4.0,
          hp: 25,
          maxHp: 34,
          speed: 1.15,
          damage: 7,
          flying: false,
          attackCooldown: 0,
          slowTimer: 0,
          slowAmount: 0,
          stunTimer: 0,
          summonTimer: 0,
          hitFlash: 0,
          facingX: 0,
          facingY: 1,
        },
      ],
    });

    const recovered = migrateV2ToV3(v2MidNight, DEFAULT_CONTENT, testGenerateWorld, testCreateWorld)!;
    expect(recovered.phase).toBe('day');
    expect(recovered.clockHour).toBe(8.0);
    expect(recovered.enemies.size).toBe(0);
    expect(recovered.drops.size).toBe(0);
    expect(recovered.waveQueue.length).toBe(0);
    // Drops collected directly into wallet
    expect(recovered.wallet.embers).toBe(v2MidNight.resources.embers + 25);
    expect(recovered.wallet.timber).toBe(v2MidNight.resources.wood + 4);
    expect(recovered.wallet.stone).toBe(v2MidNight.resources.stone + 5);
    // Cabin HP clamped >= 50% of T3 maxHp (480 -> >= 240)
    const cabin = recovered.buildings.get(recovered.cabinBuildingId)!;
    expect(cabin.maxHp).toBe(480);
    expect(cabin.hp).toBeGreaterThanOrEqual(240);

    // Dawn summary legacy save preserves dawn_summary phase cleanly
    const v2Dawn = makeGoldenV2Save({
      phase: 'dawn_summary',
      lastDawnSummary: {
        nightNumber: 6,
        survived: true,
        monstersDefeated: 19,
        embersEarned: 72,
        woodBonus: 5,
        stoneBonus: 3,
        emberLoss: 0,
        cropsMatured: 4,
        bossDefeated: false,
      },
    });
    const migratedDawn = migrateV2ToV3(v2Dawn, DEFAULT_CONTENT, testGenerateWorld, testCreateWorld)!;
    expect(migratedDawn.phase).toBe('dawn_summary');
    expect(migratedDawn.lastDawnSummary).toMatchObject({
      nightNumber: 6,
      survived: true,
      monstersDefeated: 19,
      embersEarned: 72,
      timberBonus: 5,
      stoneBonus: 3,
      cropsMatured: 4,
    });
  });

  it('round-trips a busy Day-30 80x80 island via HH3. deflate-raw in <= 8 KB with bitwise checksum parity', async () => {
    const state = createBusyDay30State();
    const origChecksum = computeStateChecksum(state);

    const payload = encodeStateToV3Payload(state);
    expect(validateSavePayloadV3(payload)).toBe(true);

    // Direct hydrate check
    const directHydrated = hydrateV3PayloadToState(
      payload,
      DEFAULT_CONTENT,
      testGenerateWorld,
      testCreateWorld,
    );
    expect(computeStateChecksum(directHydrated)).toBe(origChecksum);
    expect(directHydrated.nextEntityId).toBe(state.nextEntityId);

    // Full async HH3. compressed portable save code round-trip
    const code = await exportSaveCodeAsync(state);
    expect(code.startsWith(HH3_COMPRESSED_PREFIX)).toBe(true);
    const codeBytes = new TextEncoder().encode(code).byteLength;
    expect(codeBytes).toBeLessThanOrEqual(8192);

    // Format: HH3.<8hex>.<base64url>
    const parts = code.split('.');
    expect(parts.length).toBe(3);
    expect(parts[1]).toMatch(/^[0-9a-f]{8}$/);
    expect(parts[2]).toMatch(/^[A-Za-z0-9\-_]+$/);

    // Import with wrapped newlines & spaces
    const wrapped = `  \n${code.slice(0, 60)}\n  ${code.slice(60)}\r\n`;
    const imported = await importSaveCodeAsync(
      wrapped,
      DEFAULT_CONTENT,
      testGenerateWorld,
      testCreateWorld,
    );
    expect(imported).not.toBeNull();
    expect(imported!.migratedFrom).toBeUndefined();
    expect(computeStateChecksum(imported!.state)).toBe(origChecksum);
    expect(imported!.state.villagers.size).toBe(state.villagers.size);
    expect(imported!.state.buildings.size).toBe(state.buildings.size);
    expect(imported!.state.crops.size).toBe(state.crops.size);
    expect(imported!.state.obstacles.size).toBe(state.obstacles.size);
    expect(imported!.state.nextEntityId).toBe(state.nextEntityId);

    // Transparent HH3U. uncompressed fallback when CompressionStream is absent
    const g = globalThis as unknown as { CompressionStream?: unknown };
    const savedCtor = g.CompressionStream;
    try {
      g.CompressionStream = undefined;
      const fallbackCode = await exportSaveCodeAsync(state);
      expect(fallbackCode.startsWith(HH3_UNCOMPRESSED_PREFIX)).toBe(true);
      const fromFallback = await importSaveCodeAsync(
        fallbackCode,
        DEFAULT_CONTENT,
        testGenerateWorld,
        testCreateWorld,
      );
      expect(fromFallback).not.toBeNull();
      expect(computeStateChecksum(fromFallback!.state)).toBe(origChecksum);
    } finally {
      g.CompressionStream = savedCtor;
    }

    // Legacy HH2:, HH1:, and raw JSON v1/v2/v3 imports
    const v1Json = JSON.stringify(makeGoldenV1Save());
    const v2Json = JSON.stringify(makeGoldenV2Save());
    const v1B64 = bytesToBase64Url(new TextEncoder().encode(v1Json));
    const v2B64 = bytesToBase64Url(new TextEncoder().encode(v2Json));

    const fromHH1 = await importSaveCodeAsync(
      `${HH1_CODE_PREFIX}${v1B64}`,
      DEFAULT_CONTENT,
      testGenerateWorld,
      testCreateWorld,
    );
    expect(fromHH1?.migratedFrom).toBe(1);

    const fromHH2 = await importSaveCodeAsync(
      `${HH2_CODE_PREFIX}${v2B64}`,
      DEFAULT_CONTENT,
      testGenerateWorld,
      testCreateWorld,
    );
    expect(fromHH2?.migratedFrom).toBe(2);

    const fromRawV1 = await importSaveCodeAsync(
      v1Json,
      DEFAULT_CONTENT,
      testGenerateWorld,
      testCreateWorld,
    );
    expect(fromRawV1?.migratedFrom).toBe(1);

    const fromRawV3 = await importSaveCodeAsync(
      JSON.stringify(payload),
      DEFAULT_CONTENT,
      testGenerateWorld,
      testCreateWorld,
    );
    expect(fromRawV3?.migratedFrom).toBeUndefined();
    expect(computeStateChecksum(fromRawV3!.state)).toBe(origChecksum);
  });

  it('manages SaveManager active+backup ring, auto-migrates legacy keys, clears legacy on Reset, and handles throwing storage', async () => {
    const { adapter, asyncStore, legacySyncStore } = createTestStorageAdapter();
    const mgr = new SaveManager(adapter, DEFAULT_CONTENT, testGenerateWorld, testCreateWorld);

    // 1. Legacy v2 auto-migration on boot writes archival backup + v3 active
    const v2Json = JSON.stringify(makeGoldenV2Save({ day: 6 }));
    legacySyncStore.set(LEGACY_SAVE_KEY_V2, v2Json);
    expect(await mgr.hasActiveSave()).toBe(true);

    const booted = await mgr.loadActive();
    expect(booted).not.toBeNull();
    expect(booted!.migratedFrom).toBe(2);
    expect(booted!.state.day).toBe(6);
    expect(asyncStore.get(LEGACY_BACKUP_KEY)).toBe(v2Json);
    expect(asyncStore.has(SAVE_KEY_V3)).toBe(true);

    // 2. Active + Backup ring rotation and crash recovery
    booted!.state.day = 9;
    expect(await mgr.saveActive(booted!.state)).toBe(true);
    expect(asyncStore.has(SAVE_BACKUP_KEY_V3)).toBe(true);

    // Corrupt active slot -> recovers Day 6 cleanly from slot_backup!
    asyncStore.set(SAVE_KEY_V3, '{corrupt-mid-write');
    const recoveredFromBackup = await mgr.loadActive();
    expect(recoveredFromBackup).not.toBeNull();
    expect(recoveredFromBackup!.state.day).toBe(6);

    // 3. Reset Homestead (clearActive) removes v3 active/backup AND legacy v2/v1 so reload NEVER re-migrates!
    legacySyncStore.set(LEGACY_SAVE_KEY_V1, JSON.stringify(makeGoldenV1Save()));
    await mgr.clearActive();
    expect(asyncStore.has(SAVE_KEY_V3)).toBe(false);
    expect(asyncStore.has(SAVE_BACKUP_KEY_V3)).toBe(false);
    expect(legacySyncStore.has(LEGACY_SAVE_KEY_V2)).toBe(false);
    expect(legacySyncStore.has(LEGACY_SAVE_KEY_V1)).toBe(false);
    // Archival legacy backup remains untouched
    expect(asyncStore.get(LEGACY_BACKUP_KEY)).toBe(v2Json);
    expect(await mgr.hasActiveSave()).toBe(false);
    expect(await mgr.loadActive()).toBeNull();

    // 4. Throwing storage never throws uncaught errors
    const brokenAdapter: IStorageAdapter = {
      async read() {
        throw new Error('IDB unavailable');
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
      testGenerateWorld,
      testCreateWorld,
    );
    expect(await brokenMgr.saveActive(booted!.state)).toBe(false);
    expect(await brokenMgr.loadActive()).toBeNull();
    expect(await brokenMgr.hasActiveSave()).toBe(false);
    await expect(brokenMgr.clearActive()).resolves.toBeUndefined();
  });

  it('safely rejects corrupt, truncated, mismatched-CRC, and hostile-stream save codes without throwing', async () => {
    const state = createBusyDay30State();
    const validCode = await exportSaveCodeAsync(state);

    // Craft hostile non-deflate bytes with a VALID CRC32 to specifically exercise DecompressionStream error safety!
    const garbageDeflate = new Uint8Array([0xff, 0x00, 0xfe, 0xaa, 0x13, 0x99, 0x01, 0x02]);
    const hostileDeflateCode = `${HH3_COMPRESSED_PREFIX}${crc32Hex(garbageDeflate)}.${bytesToBase64Url(garbageDeflate)}`;

    // Truncated deflate stream with recomputed valid CRC32
    const validParts = validCode.split('.');
    const truncatedBytes = new Uint8Array([0x78, 0x9c, 0xab, 0x56]); // partial stream
    const truncatedValidCrc = `${HH3_COMPRESSED_PREFIX}${crc32Hex(truncatedBytes)}.${bytesToBase64Url(truncatedBytes)}`;

    // Single bit flip in CRC
    const badCrcChar = validParts[1][0] === 'a' ? 'b' : 'a';
    const flippedCrcCode = `${HH3_COMPRESSED_PREFIX}${badCrcChar}${validParts[1].slice(1)}.${validParts[2]}`;

    // Single char flip in payload
    const badPayloadChar = validParts[2][5] === 'A' ? 'B' : 'A';
    const flippedPayloadCode = `${HH3_COMPRESSED_PREFIX}${validParts[1]}.${validParts[2].slice(0, 5)}${badPayloadChar}${validParts[2].slice(6)}`;

    const hostileCases = [
      '',
      '   ',
      'BAD.00000000.AAAA',
      'HH3.short.abc',
      'HH3.zzzzzzzz.abc',
      'HH3.00000000.!!!not-base64!!!',
      'HH3.00000000.a', // invalid len % 4 === 1
      'HH3U.00000000.__8', // invalid UTF-8
      'HH2:__8',
      'HH1:aGVsbG8',
      '{corrupt-json',
      '{"version":999}',
      'null',
      flippedCrcCode,
      flippedPayloadCode,
      hostileDeflateCode,
      truncatedValidCrc,
      validCode.slice(0, Math.floor(validCode.length / 2)),
    ];

    for (const bad of hostileCases) {
      const res = await importSaveCodeAsync(bad, DEFAULT_CONTENT, testGenerateWorld, testCreateWorld);
      expect(res).toBeNull();
    }

    // Deterministic 60-case fuzz sweep over truncated & mutated byte buffers with valid CRCs
    let seed = 0x12345678;
    const nextByte = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed >>> 24) & 0xff;
    };
    for (let i = 0; i < 60; i++) {
      const len = 1 + (nextByte() % 48);
      const buf = new Uint8Array(len);
      for (let j = 0; j < len; j++) buf[j] = nextByte();
      const prefix = i % 2 === 0 ? HH3_COMPRESSED_PREFIX : HH3_UNCOMPRESSED_PREFIX;
      const fuzzCode = `${prefix}${crc32Hex(buf)}.${bytesToBase64Url(buf)}`;
      const res = await importSaveCodeAsync(
        fuzzCode,
        DEFAULT_CONTENT,
        testGenerateWorld,
        testCreateWorld,
      );
      expect(res).toBeNull();
    }
  });

  it('strictly rejects malformed v1, v2, and v3 schemas (float day, negative counts, invalid enums, truncated grids, missing dawn summary)', () => {
    // 1. Legacy v1 corruptions
    const badV1Neg = makeGoldenV1Save({ resources: { wood: -1, stone: 5, embers: 10 } });
    expect(validateLegacyV1State(badV1Neg)).toBe(false);
    const badV1FloatDay = makeGoldenV1Save({ day: 1.5 });
    expect(validateLegacyV1State(badV1FloatDay)).toBe(false);
    const badV1ZeroMaxEnergy = makeGoldenV1Save({ maxEnergy: 0 });
    expect(validateLegacyV1State(badV1ZeroMaxEnergy)).toBe(false);
    const badV1MissingSummary = makeGoldenV1Save({ phase: 'dawn_summary', lastDawnSummary: null });
    expect(validateLegacyV1State(badV1MissingSummary)).toBe(false);

    // 2. Legacy v2 corruptions (mirroring 331de74 tests/storage.test.ts)
    const badV2Rows = makeGoldenV2Save();
    badV2Rows.tiles = badV2Rows.tiles.slice(0, -1);
    expect(validateLegacyV2State(badV2Rows)).toBe(false);

    const badV2ZeroMaxHp = makeGoldenV2Save();
    badV2ZeroMaxHp.cabin = { ...badV2ZeroMaxHp.cabin, maxHp: 0 };
    expect(validateLegacyV2State(badV2ZeroMaxHp)).toBe(false);

    const badV2Drop = makeGoldenV2Save({
      drops: [{ id: 12, x: 4, y: 4, embers: -2, wood: 0, stone: 0, age: 0 }],
    });
    expect(validateLegacyV2State(badV2Drop)).toBe(false);

    const badV2MonsterSpeed = makeGoldenV2Save({
      monsters: [
        {
          id: 20,
          type: 'imp',
          x: 4,
          y: 2,
          hp: 20,
          maxHp: 34,
          speed: 0,
          damage: 7,
          flying: false,
          attackCooldown: 0,
          slowTimer: 0,
          slowAmount: 0,
          stunTimer: 0,
          summonTimer: 0,
          hitFlash: 0,
          facingX: 0,
          facingY: 1,
        },
      ],
    });
    expect(validateLegacyV2State(badV2MonsterSpeed)).toBe(false);

    // 3. Rev 3.0 SavePayloadV3 corruptions
    const validV3 = encodeStateToV3Payload(createBusyDay30State());
    expect(validateSavePayloadV3(validV3)).toBe(true);
    expect(validateSavePayloadV3({ ...validV3, version: 99 })).toBe(false);
    expect(validateSavePayloadV3({ ...validV3, day: 2.5 })).toBe(false);
    expect(validateSavePayloadV3({ ...validV3, reclaimedRle: '0;123' })).toBe(false);
    expect(validateSavePayloadV3({ ...validV3, wallet: { ...validV3.wallet, timber: -5 } })).toBe(
      false,
    );
    expect(
      validateSavePayloadV3({ ...validV3, phase: 'dawn_summary', lastDawnSummary: null }),
    ).toBe(false);
  });

  it('preserves passable terrain moveCost on hydrated BatteredRuins, terrain-native moveCost on cleared bog/beach/crag obstacles, and Tier-2 v2->v3 maxHp scaling (#33)', () => {
    const makeTerrainWorldGen = (): WorldGeneratorFn => (cfg, content) => {
      const gen = testGenerateWorld(cfg, content);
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
      return gen;
    };

    const terrainGen = makeTerrainWorldGen();
    const initialWorld = testCreateWorld(
      terrainGen({ seed: 'BOG-RUIN-TEST', width: 64, height: 64, generatorVersion: 3 }, DEFAULT_CONTENT),
    );
    const state = createInitialSimState(initialWorld, DEFAULT_CONTENT, {
      seed: 'BOG-RUIN-TEST',
      mapSize: 64,
      difficulty: 'standard_hearth',
      peacefulMode: false,
      startPreset: 'lone_cabin',
    });

    const obsList = Array.from(state.obstacles.values());
    const clearedCoords = obsList.slice(0, 3).map((o) => ({ tx: o.tx, ty: o.ty, id: o.id }));
    for (const c of clearedCoords) {
      initialWorld.grid.obstacleAt[initialWorld.tileIndex(c.tx, c.ty)] = 0;
      state.obstacles.delete(c.id);
    }

    const cx = Math.floor(initialWorld.grid.width / 2);
    const cy = Math.floor(initialWorld.grid.height / 2);
    const wallDef = DEFAULT_CONTENT.buildings.get('briar_wall');
    const candleDef = DEFAULT_CONTENT.buildings.get('candle_turret');

    const ruinedWallId = state.nextEntityId++;
    const ruinedWallCoord = { tx: cx + 4, ty: cy };
    state.buildings.set(ruinedWallId, {
      id: ruinedWallId,
      defId: 'briar_wall',
      tx: ruinedWallCoord.tx,
      ty: ruinedWallCoord.ty,
      width: 1,
      height: 1,
      level: 1,
      hp: 0,
      maxHp: wallDef.maxHp,
      ruined: true,
      constructionProgress: 1,
      overbright: false,
      cooldown: 0,
      lastAngle: 0,
      pulseTimer: 0,
      targeting: 'closest',
      assignedVillagerIds: [],
    });

    const ruinedTurretId = state.nextEntityId++;
    const ruinedTurretCoord = { tx: cx + 6, ty: cy };
    state.buildings.set(ruinedTurretId, {
      id: ruinedTurretId,
      defId: 'candle_turret',
      tx: ruinedTurretCoord.tx,
      ty: ruinedTurretCoord.ty,
      width: 1,
      height: 1,
      level: 2,
      hp: 0,
      maxHp: Math.round(candleDef.maxHp * 1.45),
      ruined: true,
      constructionProgress: 1,
      overbright: false,
      cooldown: 0,
      lastAngle: 0,
      pulseTimer: 0,
      targeting: 'closest',
      assignedVillagerIds: [],
    });

    const standingWallId = state.nextEntityId++;
    const standingWallCoord = { tx: cx - 4, ty: cy };
    state.buildings.set(standingWallId, {
      id: standingWallId,
      defId: 'briar_wall',
      tx: standingWallCoord.tx,
      ty: standingWallCoord.ty,
      width: 1,
      height: 1,
      level: 1,
      hp: wallDef.maxHp,
      maxHp: wallDef.maxHp,
      ruined: false,
      constructionProgress: 1,
      overbright: false,
      cooldown: 0,
      lastAngle: 0,
      pulseTimer: 0,
      targeting: 'closest',
      assignedVillagerIds: [],
    });

    const standingTurretId = state.nextEntityId++;
    const standingTurretCoord = { tx: cx - 6, ty: cy };
    state.buildings.set(standingTurretId, {
      id: standingTurretId,
      defId: 'candle_turret',
      tx: standingTurretCoord.tx,
      ty: standingTurretCoord.ty,
      width: 1,
      height: 1,
      level: 1,
      hp: candleDef.maxHp,
      maxHp: candleDef.maxHp,
      ruined: false,
      constructionProgress: 1,
      overbright: false,
      cooldown: 0,
      lastAngle: 0,
      pulseTimer: 0,
      targeting: 'closest',
      assignedVillagerIds: [],
    });

    const payload = encodeStateToV3Payload(state);
    const hydrated = hydrateV3PayloadToState(payload, DEFAULT_CONTENT, terrainGen, testCreateWorld);
    const hGrid = hydrated.world.grid;

    // Ruined buildings keep buildingAt[] for in-place repair, while staying passable (terrain-native MOVE_COST_NORMAL)
    const rwIdx = hydrated.world.tileIndex(ruinedWallCoord.tx, ruinedWallCoord.ty);
    const rtIdx = hydrated.world.tileIndex(ruinedTurretCoord.tx, ruinedTurretCoord.ty);
    expect(hGrid.buildingAt[rwIdx]).toBe(ruinedWallId);
    expect(hGrid.moveCost[rwIdx]).toBe(MOVE_COST_NORMAL);
    expect(hGrid.buildingAt[rtIdx]).toBe(ruinedTurretId);
    expect(hGrid.moveCost[rtIdx]).toBe(MOVE_COST_NORMAL);

    // Standing buildings write MOVE_COST_WALL_BREACH (18) and MOVE_COST_BUILDING_BREACH (24)
    const swIdx = hydrated.world.tileIndex(standingWallCoord.tx, standingWallCoord.ty);
    const stIdx = hydrated.world.tileIndex(standingTurretCoord.tx, standingTurretCoord.ty);
    expect(hGrid.moveCost[swIdx]).toBe(MOVE_COST_WALL_BREACH);
    expect(hGrid.moveCost[stIdx]).toBe(MOVE_COST_BUILDING_BREACH);

    // Cleared obstacles restore terrain-native moveCost: MARSH_BOG=4, SHOALS_BEACH=3, BASALT_CRAG=3
    expect(hGrid.moveCost[hydrated.world.tileIndex(clearedCoords[0].tx, clearedCoords[0].ty)]).toBe(
      MOVE_COST_BOG,
    );
    expect(hGrid.moveCost[hydrated.world.tileIndex(clearedCoords[1].tx, clearedCoords[1].ty)]).toBe(
      MOVE_COST_ROUGH,
    );
    expect(hGrid.moveCost[hydrated.world.tileIndex(clearedCoords[2].tx, clearedCoords[2].ty)]).toBe(
      MOVE_COST_ROUGH,
    );

    // v2->v3 Tier-2 partial-HP building scales proportionally against Math.round(def.maxHp * 1.45)
    const v2Half = makeGoldenV2Save();
    v2Half.tiles[5][8].structure!.hp = 42.5;
    v2Half.tiles[5][8].structure!.maxHp = 85;
    const migratedHalf = migrateV2ToV3(v2Half, DEFAULT_CONTENT, testGenerateWorld, testCreateWorld)!;
    const migratedCandle = Array.from(migratedHalf.buildings.values()).find(
      (b) => b.defId === 'candle_turret',
    )!;
    const expectedT2CandleMaxHp = Math.round(candleDef.maxHp * 1.45);
    expect(migratedCandle.level).toBe(2);
    expect(migratedCandle.maxHp).toBe(expectedT2CandleMaxHp);
    expect(migratedCandle.hp).toBe(Math.round(0.5 * expectedT2CandleMaxHp));
  });
});
