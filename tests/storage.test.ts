import { describe, expect, it } from 'vitest';
import { createInitialState } from '../src/game/config.ts';
import { buildStructure, performTileTap, petCat } from '../src/game/simulation.ts';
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
});
