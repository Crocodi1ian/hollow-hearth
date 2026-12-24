import { describe, expect, it } from 'vitest';
import {
  CABIN_TIERS,
  createInitialState,
  LANDMARK_DEFS,
  STARTER_EMPTY_PLOT_COORD,
} from '../src/game/config.ts';
import { computeFlowField } from '../src/game/pathfinding.ts';
import {
  buildStructure,
  cycleTowerTargeting,
  performTileTap,
  petCat,
  resolveDawn,
  restoreLandmark,
  stepSimulation,
} from '../src/game/simulation.ts';
import {
  clearStorage,
  deserializeState,
  exportSaveCode,
  importSaveCode,
  LEGACY_SAVE_KEY,
  loadFromStorage,
  SAVE_CODE_PREFIX,
  SAVE_KEY,
  saveToStorage,
  serializeState,
  StorageLike,
} from '../src/game/storage.ts';
import {
  COLS,
  FOREST_GATES,
  ROWS,
  SAVE_VERSION,
  STARTER_TORCH_COORD,
  V1_COLS,
  V1_OFFSET_COL,
  V1_OFFSET_ROW,
  V1_ROWS,
} from '../src/game/types.ts';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
    removeItem(key: string) {
      map.delete(key);
    },
  };
}

function makeSyntheticV1Save(overrides: Partial<Record<string, unknown>> = {}): Record<string, unknown> {
  const cabinSet = new Set(['3,4', '4,4', '5,4', '3,5', '4,5', '5,5']);
  const gateSet = new Set(['4,0', '0,5', '8,5', '4,10']);
  const porchSet = new Set(['4,6', '4,7']);
  const tiles = [];

  for (let r = 0; r < V1_ROWS; r++) {
    const row = [];
    for (let c = 0; c < V1_COLS; c++) {
      const key = `${c},${r}`;
      const kind = cabinSet.has(key)
        ? 'cabin'
        : gateSet.has(key)
          ? 'gate'
          : c === 0 || c === V1_COLS - 1 || r === 0 || r === V1_ROWS - 1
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
    events: [],
    ...overrides,
  };
}

describe('save/load storage, schema validation & v1->v2 lossless migration', () => {
  it('round-trips a mutated v2 GameState cleanly including landmarks, targeting, onboarding, and clears events', () => {
    const state = createInitialState(501);
    state.resources = { wood: 80, stone: 80, embers: 80 };
    petCat(state);
    performTileTap(state, STARTER_EMPTY_PLOT_COORD.col, STARTER_EMPTY_PLOT_COORD.row); // plant
    performTileTap(state, STARTER_EMPTY_PLOT_COORD.col, STARTER_EMPTY_PLOT_COORD.row); // water
    buildStructure(state, 8, 5, 'candle');
    cycleTowerTargeting(state, 8, 5); // strongest
    restoreLandmark(state, LANDMARK_DEFS.wishing_well.col, LANDMARK_DEFS.wishing_well.row);
    expect(state.events.length).toBeGreaterThan(0);

    const serialized = serializeState(state);
    const loaded = deserializeState(serialized);

    expect(loaded).not.toBeNull();
    expect(loaded!.version).toBe(SAVE_VERSION);
    expect(loaded!.events).toEqual([]);
    expect(loaded!.resources).toEqual(state.resources);
    expect(loaded!.seeds).toEqual(state.seeds);
    expect(loaded!.cat.pettedToday).toBe(true);
    expect(loaded!.tiles[5][8].structure).toMatchObject({ type: 'candle', targeting: 'strongest' });
    expect(
      loaded!.tiles[LANDMARK_DEFS.wishing_well.row][LANDMARK_DEFS.wishing_well.col].landmark,
    ).toMatchObject({ type: 'wishing_well', restored: true });
    expect(loaded!.onboarding).toEqual(state.onboarding);
  });

  it('losslessly migrates v1 9x11 saves (Day, Night w/ entities, Dawn) into v2 19x15 at exact (+5, +2) offset', () => {
    // 1. Veteran Day save via LEGACY_SAVE_KEY fallback in loadFromStorage
    const mem = createMemoryStorage();
    const v1Day = makeSyntheticV1Save();
    mem.setItem(LEGACY_SAVE_KEY, JSON.stringify(v1Day));

    const migrated = loadFromStorage(mem);
    expect(migrated).not.toBeNull();
    expect(migrated!.version).toBe(2);
    expect(migrated!.tiles.length).toBe(ROWS);
    expect(migrated!.tiles[0].length).toBe(COLS);

    // Exact (+5, +2) preservation of v1 structures, crops, obstacles
    expect(migrated!.tiles[5 + V1_OFFSET_ROW][2 + V1_OFFSET_COL].structure).toMatchObject({
      type: 'torch',
      level: 2,
      targeting: 'closest',
    });
    expect(migrated!.tiles[3 + V1_OFFSET_ROW][3 + V1_OFFSET_COL].structure).toMatchObject({
      type: 'candle',
      level: 2,
      targeting: 'closest',
    });
    expect(migrated!.tiles[6 + V1_OFFSET_ROW][3 + V1_OFFSET_COL].crop).toMatchObject({
      type: 'wispberry',
      growth: 2,
    });
    expect(migrated!.tiles[2 + V1_OFFSET_ROW][6 + V1_OFFSET_COL].obstacle).toMatchObject({
      type: 'wood',
      hp: 2,
    });

    // Cat translated by (+5, +2)
    expect(migrated!.cat.x).toBeCloseTo(3.55 + V1_OFFSET_COL, 4);
    expect(migrated!.cat.y).toBeCloseTo(5.95 + V1_OFFSET_ROW, 4);

    // Energy upgraded to v2 Cabin Tier 2 max (20) while preserving delta
    expect(migrated!.maxEnergy).toBe(CABIN_TIERS[1].maxEnergy);
    expect(migrated!.energy).toBe(16); // 11 + (20 - 15)

    // Veteran save bypasses Day 1 onboarding automatically
    expect(migrated!.onboarding.active).toBe(false);
    expect(migrated!.onboarding.step).toBe('complete');

    // Outer landmarks exist dormant and all 4 new gates have open pathfinding!
    for (const def of Object.values(LANDMARK_DEFS)) {
      expect(migrated!.tiles[def.row][def.col].landmark).toMatchObject({
        type: def.type,
        restored: false,
      });
    }
    const field = computeFlowField(migrated!);
    for (const gate of FOREST_GATES) {
      expect(Number.isFinite(field.dist[gate.row][gate.col])).toBe(true);
    }

    // 2. Active Night v1 save shifts monsters, projectiles & drops by (+5, +2) and steps cleanly
    const v1Night = makeSyntheticV1Save({
      phase: 'night',
      day: 3,
      monsters: [
        {
          id: 70,
          type: 'imp',
          x: 4.5,
          y: 2.0,
          hp: 30,
          maxHp: 34,
          speed: 1.15,
          damage: 7,
          flying: false,
          attackCooldown: 0.2,
          slowTimer: 0,
          slowAmount: 0,
          stunTimer: 0,
          summonTimer: 0,
          hitFlash: 0,
          facingX: 0,
          facingY: 1,
        },
      ],
      projectiles: [
        {
          id: 71,
          kind: 'candle',
          x: 3.5,
          y: 3.5,
          targetX: 4.5,
          targetY: 2.0,
          targetId: 70,
          speed: 10.5,
          damage: 13,
          splashRadius: 0,
          homing: true,
          antiWispMultiplier: 1,
          color: '#ffb84d',
        },
      ],
      drops: [{ id: 72, x: 4.2, y: 2.8, embers: 4, wood: 0, stone: 0, age: 1.0 }],
    });
    const migratedNight = deserializeState(JSON.stringify(v1Night));
    expect(migratedNight).not.toBeNull();
    expect(migratedNight!.monsters[0].x).toBeCloseTo(4.5 + V1_OFFSET_COL, 4);
    expect(migratedNight!.monsters[0].y).toBeCloseTo(2.0 + V1_OFFSET_ROW, 4);
    expect(migratedNight!.projectiles[0].targetX).toBeCloseTo(4.5 + V1_OFFSET_COL, 4);
    expect(migratedNight!.drops[0].x).toBeCloseTo(4.2 + V1_OFFSET_COL, 4);
    expect(() => stepSimulation(migratedNight!, 0.05)).not.toThrow();

    // 3. Dawn summary v1 save migrates cleanly
    const v1Dawn = makeSyntheticV1Save({
      phase: 'dawn_summary',
      lastDawnSummary: {
        nightNumber: 3,
        survived: true,
        monstersDefeated: 12,
        embersEarned: 58,
        woodBonus: 3,
        stoneBonus: 1,
        emberLoss: 0,
        cropsMatured: 4,
        bossDefeated: false,
      },
    });
    const migratedDawn = deserializeState(JSON.stringify(v1Dawn));
    expect(migratedDawn).not.toBeNull();
    expect(migratedDawn!.phase).toBe('dawn_summary');
    expect(migratedDawn!.lastDawnSummary?.nightNumber).toBe(3);

    // 4. Fresh Day 1 v1 save keeps onboarding active (syncing already-built tower)
    const v1Day1 = makeSyntheticV1Save({ day: 1, totalNightsSurvived: 0 });
    const migratedDay1 = deserializeState(JSON.stringify(v1Day1));
    expect(migratedDay1!.onboarding.active).toBe(true);
    expect(migratedDay1!.onboarding.completedFlags.builtTower).toBe(true);
  });

  it('saves, loads, and clears both v2 & legacy v1 keys safely and handles throwing storage', () => {
    const mem = createMemoryStorage();
    const state = createInitialState(502);
    state.day = 4;
    state.trophyUnlocked = true;

    mem.setItem(LEGACY_SAVE_KEY, '{"version":1}');
    expect(saveToStorage(state, mem)).toBe(true);
    expect(mem.getItem(SAVE_KEY)).not.toBeNull();

    const loaded = loadFromStorage(mem);
    expect(loaded?.day).toBe(4);
    expect(loaded?.trophyUnlocked).toBe(true);

    clearStorage(mem);
    expect(mem.getItem(SAVE_KEY)).toBeNull();
    expect(mem.getItem(LEGACY_SAVE_KEY)).toBeNull();
    expect(loadFromStorage(mem)).toBeNull();

    const brokenStorage: StorageLike = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {
        throw new Error('SecurityError');
      },
    };
    expect(saveToStorage(state, brokenStorage)).toBe(false);
    expect(loadFromStorage(brokenStorage)).toBeNull();
    expect(() => clearStorage(brokenStorage)).not.toThrow();
  });

  it('rejects corrupt JSON, wrong version, truncated grid, invalid enums, and malformed v1/v2 payloads', () => {
    expect(deserializeState('{not-valid-json')).toBeNull();
    expect(deserializeState('null')).toBeNull();
    expect(deserializeState('42')).toBeNull();

    const state = createInitialState(503);
    const badVersion = JSON.parse(serializeState(state));
    badVersion.version = 999;
    expect(deserializeState(JSON.stringify(badVersion))).toBeNull();

    const badRows = JSON.parse(serializeState(state));
    badRows.tiles.pop();
    expect(deserializeState(JSON.stringify(badRows))).toBeNull();

    const badCols = JSON.parse(serializeState(state));
    badCols.tiles[0].pop();
    expect(deserializeState(JSON.stringify(badCols))).toBeNull();

    const badNumber = JSON.parse(serializeState(state));
    badNumber.resources.embers = null;
    expect(deserializeState(JSON.stringify(badNumber))).toBeNull();

    const negResource = JSON.parse(serializeState(state));
    negResource.resources.wood = -5;
    expect(deserializeState(JSON.stringify(negResource))).toBeNull();

    const badPhase = JSON.parse(serializeState(state));
    badPhase.phase = 'eclipse';
    expect(deserializeState(JSON.stringify(badPhase))).toBeNull();

    const badStruct = JSON.parse(serializeState(state));
    badStruct.tiles[STARTER_TORCH_COORD.row][STARTER_TORCH_COORD.col].structure.type =
      'laser_cannon';
    expect(deserializeState(JSON.stringify(badStruct))).toBeNull();

    const badBiome = JSON.parse(serializeState(state));
    badBiome.tiles[5][5].biome = 'volcano';
    expect(deserializeState(JSON.stringify(badBiome))).toBeNull();

    const badTargeting = JSON.parse(serializeState(state));
    badTargeting.tiles[STARTER_TORCH_COORD.row][STARTER_TORCH_COORD.col].structure.targeting =
      'random';
    expect(deserializeState(JSON.stringify(badTargeting))).toBeNull();

    // Corrupted v1 payload rejected cleanly
    const corruptV1 = makeSyntheticV1Save({ resources: { wood: -1, stone: 5, embers: 10 } });
    expect(deserializeState(JSON.stringify(corruptV1))).toBeNull();
  });

  it('strictly validates projectiles, drops, monsters, lastDawnSummary, integer fields, and positive max caps', () => {
    const baseState = createInitialState(504);

    const dawnState = createInitialState(505);
    resolveDawn(dawnState, true);
    expect(deserializeState(serializeState(dawnState))).not.toBeNull();

    const missingSummary = JSON.parse(serializeState(dawnState));
    missingSummary.lastDawnSummary = null;
    expect(deserializeState(JSON.stringify(missingSummary))).toBeNull();

    const badSummary = JSON.parse(serializeState(baseState));
    badSummary.lastDawnSummary = {
      nightNumber: 0,
      survived: true,
      monstersDefeated: 0,
      embersEarned: 0,
      woodBonus: 0,
      stoneBonus: 0,
      emberLoss: 0,
      cropsMatured: 0,
      bossDefeated: false,
    };
    expect(deserializeState(JSON.stringify(badSummary))).toBeNull();

    const badProj = JSON.parse(serializeState(baseState));
    badProj.projectiles = [
      {
        id: 1.5,
        kind: 'candle',
        x: 3,
        y: 3,
        targetX: 4,
        targetY: 4,
        targetId: null,
        speed: 0,
        damage: 10,
        splashRadius: 0,
        homing: true,
        antiWispMultiplier: 1,
        color: '#fff',
      },
    ];
    expect(deserializeState(JSON.stringify(badProj))).toBeNull();

    const badDrop = JSON.parse(serializeState(baseState));
    badDrop.drops = [{ id: 12, x: 4, y: 4, embers: -2, wood: 0, stone: 0, age: 0 }];
    expect(deserializeState(JSON.stringify(badDrop))).toBeNull();

    const badMonster = JSON.parse(serializeState(baseState));
    badMonster.monsters = [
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
    ];
    expect(deserializeState(JSON.stringify(badMonster))).toBeNull();

    const floatDay = JSON.parse(serializeState(baseState));
    floatDay.day = 1.5;
    expect(deserializeState(JSON.stringify(floatDay))).toBeNull();

    const zeroMaxHp = JSON.parse(serializeState(baseState));
    zeroMaxHp.cabin.maxHp = 0;
    expect(deserializeState(JSON.stringify(zeroMaxHp))).toBeNull();

    const zeroMaxEnergy = JSON.parse(serializeState(baseState));
    zeroMaxEnergy.maxEnergy = 0;
    expect(deserializeState(JSON.stringify(zeroMaxEnergy))).toBeNull();
  });

  it('exports and imports portable HH2 base64url save codes, auto-migrates v1 codes & raw JSON, and rejects corrupt codes safely', () => {
    const state = createInitialState(506);
    state.day = 5;
    state.resources = { wood: 44, stone: 28, embers: 91 };
    buildStructure(state, 8, 5, 'lantern_spire');
    cycleTowerTargeting(state, 8, 5); // strongest
    restoreLandmark(state, LANDMARK_DEFS.waystone.col, LANDMARK_DEFS.waystone.row);

    const code = exportSaveCode(state);
    expect(code.startsWith(SAVE_CODE_PREFIX)).toBe(true);
    // Strict base64url payload (no +, /, or = padding)
    expect(code.slice(SAVE_CODE_PREFIX.length)).toMatch(/^[A-Za-z0-9\-_]+$/);

    // Round-trip with surrounding & wrapped line-break whitespace
    const wrappedCode = `  \n${code.slice(0, 40)}\n  ${code.slice(40)}\r\n  `;
    const imported = importSaveCode(wrappedCode);
    expect(imported).not.toBeNull();
    expect(imported!.day).toBe(5);
    expect(imported!.resources).toEqual(state.resources);
    expect(imported!.tiles[5][8].structure).toMatchObject({
      type: 'lantern_spire',
      targeting: 'strongest',
    });
    expect(
      imported!.tiles[LANDMARK_DEFS.waystone.row][LANDMARK_DEFS.waystone.col].landmark?.restored,
    ).toBe(true);

    // Pasted raw v2 JSON fallback works cleanly
    const rawV2Imported = importSaveCode(`  ${serializeState(state)}  `);
    expect(rawV2Imported?.day).toBe(5);

    // Encoded v1 save code (HH2: and HH1:) and raw v1 JSON auto-migrate cleanly to v2!
    const v1Json = JSON.stringify(makeSyntheticV1Save());
    const v1Bytes = new TextEncoder().encode(v1Json);
    let v1Binary = '';
    for (let i = 0; i < v1Bytes.length; i++) {
      v1Binary += String.fromCharCode(v1Bytes[i]);
    }
    const v1Base64Url = btoa(v1Binary)
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');

    const migratedFromHH2 = importSaveCode(`${SAVE_CODE_PREFIX}${v1Base64Url}`);
    expect(migratedFromHH2).not.toBeNull();
    expect(migratedFromHH2!.version).toBe(SAVE_VERSION);
    expect(migratedFromHH2!.tiles[3 + V1_OFFSET_ROW][3 + V1_OFFSET_COL].structure?.type).toBe(
      'candle',
    );

    const migratedFromHH1 = importSaveCode(`HH1:${v1Base64Url}`);
    expect(migratedFromHH1?.version).toBe(SAVE_VERSION);

    const migratedFromRawV1 = importSaveCode(v1Json);
    expect(migratedFromRawV1?.version).toBe(SAVE_VERSION);

    // Corrupt / hostile inputs return null cleanly and never throw
    expect(importSaveCode('')).toBeNull();
    expect(importSaveCode('   ')).toBeNull();
    expect(importSaveCode('BAD:abc123')).toBeNull();
    expect(importSaveCode('HH2:!!!not-base64!!!')).toBeNull();
    expect(importSaveCode('HH2:a')).toBeNull(); // invalid len % 4 === 1
    expect(importSaveCode('HH2:__8')).toBeNull(); // invalid UTF-8 bytes 0xff 0xff
    expect(importSaveCode('HH2:aGVsbG8')).toBeNull(); // valid UTF-8 "hello", not JSON
    expect(importSaveCode('HH2:eyJ2ZXJzaW9uIjo5OTl9')).toBeNull(); // {"version":999}
    expect(importSaveCode('{corrupt-json')).toBeNull();
  });
});
