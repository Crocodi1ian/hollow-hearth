import { describe, expect, it } from 'vitest';
import { createInitialState } from '../src/game/config.ts';
import { buildStructure, performTileTap, petCat, resolveDawn } from '../src/game/simulation.ts';
import {
  clearStorage,
  deserializeState,
  loadFromStorage,
  SAVE_KEY,
  saveToStorage,
  serializeState,
  StorageLike,
} from '../src/game/storage.ts';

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

describe('save/load storage & schema validation', () => {
  it('round-trips a mutated GameState cleanly and clears transient events', () => {
    const state = createInitialState(501);
    petCat(state);
    performTileTap(state, 2, 6); // plant pumpkin
    performTileTap(state, 2, 6); // water
    buildStructure(state, 4, 3, 'fence');
    expect(state.events.length).toBeGreaterThan(0);

    const serialized = serializeState(state);
    const loaded = deserializeState(serialized);

    expect(loaded).not.toBeNull();
    expect(loaded!.events).toEqual([]);
    expect(loaded!.resources).toEqual(state.resources);
    expect(loaded!.seeds).toEqual(state.seeds);
    expect(loaded!.cat.pettedToday).toBe(true);
    expect(loaded!.tiles[3][4].structure?.type).toBe('fence');
    expect(loaded!.tiles[6][2].crop?.type).toBe('pumpkin');
  });

  it('saves, loads, and clears via StorageLike and handles throwing storage safely', () => {
    const mem = createMemoryStorage();
    const state = createInitialState(502);
    state.day = 4;
    state.trophyUnlocked = true;

    expect(saveToStorage(state, mem)).toBe(true);
    expect(mem.getItem(SAVE_KEY)).not.toBeNull();

    const loaded = loadFromStorage(mem);
    expect(loaded?.day).toBe(4);
    expect(loaded?.trophyUnlocked).toBe(true);

    clearStorage(mem);
    expect(loadFromStorage(mem)).toBeNull();

    // Throwing storage never crashes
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

  it('rejects corrupt JSON, wrong version, truncated grid, invalid enums, and non-finite or negative numbers', () => {
    // Malformed JSON
    expect(deserializeState('{not-valid-json')).toBeNull();
    expect(deserializeState('null')).toBeNull();
    expect(deserializeState('42')).toBeNull();

    // Wrong version
    const state = createInitialState(503);
    const badVersion = JSON.parse(serializeState(state));
    badVersion.version = 999;
    expect(deserializeState(JSON.stringify(badVersion))).toBeNull();

    // Truncated grid rows
    const badRows = JSON.parse(serializeState(state));
    badRows.tiles.pop();
    expect(deserializeState(JSON.stringify(badRows))).toBeNull();

    // Truncated grid cols
    const badCols = JSON.parse(serializeState(state));
    badCols.tiles[0].pop();
    expect(deserializeState(JSON.stringify(badCols))).toBeNull();

    // Non-finite number (JSON serializes NaN/Infinity as null)
    const badNumber = JSON.parse(serializeState(state));
    badNumber.resources.embers = null;
    expect(deserializeState(JSON.stringify(badNumber))).toBeNull();

    // Negative resource
    const negResource = JSON.parse(serializeState(state));
    negResource.resources.wood = -5;
    expect(deserializeState(JSON.stringify(negResource))).toBeNull();

    // Invalid phase
    const badPhase = JSON.parse(serializeState(state));
    badPhase.phase = 'eclipse';
    expect(deserializeState(JSON.stringify(badPhase))).toBeNull();

    // Invalid structure type inside tile
    const badStruct = JSON.parse(serializeState(state));
    badStruct.tiles[5][2].structure.type = 'laser_cannon';
    expect(deserializeState(JSON.stringify(badStruct))).toBeNull();
  });

  it('strictly validates projectiles, drops, monsters, lastDawnSummary, integer fields, and positive max caps', () => {
    const baseState = createInitialState(504);

    // Valid dawn_summary state round-trips cleanly
    const dawnState = createInitialState(505);
    resolveDawn(dawnState, true);
    expect(deserializeState(serializeState(dawnState))).not.toBeNull();

    // Missing lastDawnSummary when phase === 'dawn_summary' -> reject
    const missingSummary = JSON.parse(serializeState(dawnState));
    missingSummary.lastDawnSummary = null;
    expect(deserializeState(JSON.stringify(missingSummary))).toBeNull();

    // Malformed lastDawnSummary even in day phase -> reject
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

    // Malformed projectile (speed <= 0, invalid kind, non-integer id)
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

    const badProjKind = JSON.parse(serializeState(baseState));
    badProjKind.projectiles = [
      {
        id: 10,
        kind: 'plasma',
        x: 3,
        y: 3,
        targetX: 4,
        targetY: 4,
        targetId: null,
        speed: 8,
        damage: 10,
        splashRadius: 0,
        homing: true,
        antiWispMultiplier: 1,
        color: '#fff',
      },
    ];
    expect(deserializeState(JSON.stringify(badProjKind))).toBeNull();

    // Malformed drop (negative embers / non-integer id)
    const badDrop = JSON.parse(serializeState(baseState));
    badDrop.drops = [{ id: 12, x: 4, y: 4, embers: -2, wood: 0, stone: 0, age: 0 }];
    expect(deserializeState(JSON.stringify(badDrop))).toBeNull();

    // Malformed monster (missing speed/flying/timers or speed <= 0)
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

    // Non-integer day / cabin.level / structure.level / gateIndex
    const floatDay = JSON.parse(serializeState(baseState));
    floatDay.day = 1.5;
    expect(deserializeState(JSON.stringify(floatDay))).toBeNull();

    const floatCabinLv = JSON.parse(serializeState(baseState));
    floatCabinLv.cabin.level = 2.5;
    expect(deserializeState(JSON.stringify(floatCabinLv))).toBeNull();

    const floatStructLv = JSON.parse(serializeState(baseState));
    floatStructLv.tiles[5][2].structure.level = 1.5;
    expect(deserializeState(JSON.stringify(floatStructLv))).toBeNull();

    const floatGateIdx = JSON.parse(serializeState(baseState));
    floatGateIdx.waveQueue = [{ delay: 1, type: 'imp', gateIndex: 0.5 }];
    expect(deserializeState(JSON.stringify(floatGateIdx))).toBeNull();

    // Zero maxHp / maxWarmth / maxEnergy / maxGrowth / structure.maxHp / obstacle.maxHp
    const zeroMaxHp = JSON.parse(serializeState(baseState));
    zeroMaxHp.cabin.maxHp = 0;
    expect(deserializeState(JSON.stringify(zeroMaxHp))).toBeNull();

    const zeroMaxWarmth = JSON.parse(serializeState(baseState));
    zeroMaxWarmth.cabin.maxWarmth = 0;
    expect(deserializeState(JSON.stringify(zeroMaxWarmth))).toBeNull();

    const zeroMaxEnergy = JSON.parse(serializeState(baseState));
    zeroMaxEnergy.maxEnergy = 0;
    expect(deserializeState(JSON.stringify(zeroMaxEnergy))).toBeNull();

    const zeroMaxGrowth = JSON.parse(serializeState(baseState));
    zeroMaxGrowth.tiles[6][3].crop.maxGrowth = 0;
    expect(deserializeState(JSON.stringify(zeroMaxGrowth))).toBeNull();

    const zeroStructMaxHp = JSON.parse(serializeState(baseState));
    zeroStructMaxHp.tiles[5][2].structure.maxHp = 0;
    expect(deserializeState(JSON.stringify(zeroStructMaxHp))).toBeNull();
  });
});
