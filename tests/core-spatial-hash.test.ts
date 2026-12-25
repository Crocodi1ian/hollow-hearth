import { describe, expect, it } from 'vitest';
import {
  AGENT_FLAG_BEACON,
  AGENT_FLAG_BUILDING,
  AGENT_FLAG_ENEMY,
  AGENT_FLAG_OBSTACLE,
  AGENT_FLAG_PET,
  AGENT_FLAG_VILLAGER,
  AGENT_FLAG_WILDLIFE,
  SpatialHashGrid,
  TRAIT_AROMA_SOURCE,
  TRAIT_BIRD_HABITAT,
  TRAIT_FLAMMABLE,
  TRAIT_FOOD_OFFERING,
  TRAIT_LIGHT_SOURCE,
  TRAIT_SCENIC,
  TRAIT_SHELTER,
  TRAIT_WARMTH,
  TRAIT_WATER_SOURCE,
  TRAIT_WIND_CHIME,
} from '../src/core/spatialHash.ts';
import type { WorldLayer } from '../src/core/types.ts';

function cellHash(cx: number, cy: number, layerId: WorldLayer, mask: number): number {
  return (
    (Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663) ^ Math.imul(layerId + 1, 83492791)) & mask
  );
}

describe('SpatialHashGrid (Rev 4.0 P0 Collision Dedup & Multi-Layer Isolation)', () => {
  it('never returns duplicate EntityIds even when multiple cells within queryRadius collide to the same bucket', () => {
    const tableSize = 256; // Minimum power-of-two table size guarantees frequent birthday collisions
    const mask = tableSize - 1;
    const cellSize = 4;
    const hash = new SpatialHashGrid(1024, tableSize, cellSize);

    // Explicitly find a pair of distinct cells (c1, c2) inside [-12..12] x [-12..12] that hash to the SAME bucket
    const seenBuckets = new Map<number, { cx: number; cy: number }>();
    let pairA: { cx: number; cy: number } | null = null;
    let pairB: { cx: number; cy: number } | null = null;
    for (let cy = -12; cy <= 12 && !pairA; cy++) {
      for (let cx = -12; cx <= 12; cx++) {
        const h = cellHash(cx, cy, 0, mask);
        const prev = seenBuckets.get(h);
        if (prev) {
          pairA = prev;
          pairB = { cx, cy };
          break;
        }
        seenBuckets.set(h, { cx, cy });
      }
    }

    expect(pairA).not.toBeNull();
    expect(pairB).not.toBeNull();

    const ax = pairA!.cx * cellSize + 1.5;
    const ay = pairA!.cy * cellSize + 1.5;
    const bx = pairB!.cx * cellSize + 1.5;
    const by = pairB!.cy * cellSize + 1.5;

    hash.insert(101, ax, ay, AGENT_FLAG_ENEMY, 0);
    hash.insert(202, bx, by, AGENT_FLAG_ENEMY, 0);

    // Query centered at midpoint with radius covering both colliding cells
    const midX = (ax + bx) * 0.5;
    const midY = (ay + by) * 0.5;
    const radius = Math.hypot(bx - ax, by - ay) * 0.6 + cellSize;
    const out = new Int32Array(32);

    const count = hash.queryRadius(midX, midY, radius, AGENT_FLAG_ENEMY, out, 0);
    const hits = Array.from(out.subarray(0, count)).sort((a, b) => a - b);

    // Before P0 fix, both 101 and 202 were emitted TWICE because both cells visited the same bucket!
    expect(hits).toEqual([101, 202]);
    expect(new Set(hits).size).toBe(hits.length);
  });

  it('matches exact brute-force Euclidean results with zero duplicates across dense large-radius AoE sweeps', () => {
    const hash = new SpatialHashGrid(1024, 256, 4);
    const agents: Array<{ id: number; x: number; y: number; flags: number; layer: WorldLayer }> = [];

    for (let i = 1; i <= 320; i++) {
      const x = ((i * 37) % 96) + 0.25;
      const y = ((i * 53) % 96) + 0.75;
      const layer: WorldLayer = i % 2 === 0 ? 1 : 0;
      const flags = i % 5 === 0 ? AGENT_FLAG_ENEMY | AGENT_FLAG_WILDLIFE : AGENT_FLAG_ENEMY;
      agents.push({ id: i, x, y, flags, layer });
      hash.insert(i, x, y, flags, layer);
    }

    const out = new Int32Array(512);
    for (const layer of [0, 1] as const) {
      for (let q = 0; q < 12; q++) {
        const qx = 12 + q * 7;
        const qy = 18 + ((q * 11) % 60);
        const radius = 18; // Spans 10x10 = 100 cells into 256 buckets -> guaranteed heavy collisions

        const count = hash.queryRadius(qx, qy, radius, AGENT_FLAG_ENEMY, out, layer);
        const actual = Array.from(out.subarray(0, count));
        const uniqueActual = new Set(actual);

        // Zero duplicates!
        expect(uniqueActual.size).toBe(actual.length);

        // Exact parity with brute-force Euclidean check on matching layer
        const expected = agents
          .filter((a) => a.layer === layer && Math.hypot(a.x - qx, a.y - qy) <= radius)
          .map((a) => a.id)
          .sort((a, b) => a - b);

        expect(actual.sort((a, b) => a - b)).toEqual(expected);
      }
    }
  });

  it('strictly isolates Surface (layer 0) and Subterranean Cavern (layer 1) entities at identical coordinates', () => {
    const hash = new SpatialHashGrid(1024, 256, 4);

    // Place overlapping entities at the exact same (x, y) across layers
    hash.insert(1, 20.5, 20.5, AGENT_FLAG_VILLAGER, 0);
    hash.insert(2, 20.5, 20.5, AGENT_FLAG_VILLAGER, 1);
    hash.insert(3, 21.0, 20.5, AGENT_FLAG_BUILDING | AGENT_FLAG_BEACON, 0);
    hash.insert(4, 21.0, 20.5, AGENT_FLAG_BUILDING | AGENT_FLAG_BEACON, 1);
    hash.insert(5, 20.0, 21.0, AGENT_FLAG_WILDLIFE, 0);
    hash.insert(6, 20.0, 21.0, AGENT_FLAG_WILDLIFE, 1);

    const out = new Int32Array(16);

    const surfaceVillagers = hash.queryRadius(20.5, 20.5, 3, AGENT_FLAG_VILLAGER, out, 0);
    expect(Array.from(out.subarray(0, surfaceVillagers))).toEqual([1]);

    const cavernVillagers = hash.queryRadius(20.5, 20.5, 3, AGENT_FLAG_VILLAGER, out, 1);
    expect(Array.from(out.subarray(0, cavernVillagers))).toEqual([2]);

    const surfaceBeacons = hash.queryRadius(20.5, 20.5, 3, AGENT_FLAG_BUILDING | AGENT_FLAG_BEACON, out, 0);
    expect(Array.from(out.subarray(0, surfaceBeacons))).toEqual([3]);

    const cavernBeacons = hash.queryRadius(20.5, 20.5, 3, AGENT_FLAG_BUILDING | AGENT_FLAG_BEACON, out, 1);
    expect(Array.from(out.subarray(0, cavernBeacons))).toEqual([4]);

    const surfaceWildlife = hash.queryRadius(20.5, 20.5, 3, AGENT_FLAG_WILDLIFE, out, 0);
    expect(Array.from(out.subarray(0, surfaceWildlife))).toEqual([5]);

    const cavernWildlife = hash.queryRadius(20.5, 20.5, 3, AGENT_FLAG_WILDLIFE, out, 1);
    expect(Array.from(out.subarray(0, cavernWildlife))).toEqual([6]);

    // Default layer argument resolves to Surface (layer 0)
    const defaultLayer = hash.queryRadius(20.5, 20.5, 3, AGENT_FLAG_VILLAGER, out);
    expect(Array.from(out.subarray(0, defaultLayer))).toEqual([1]);
  });

  it('supports all Rev 4.0 agent flags, dynamic capacity growth past 1024, clear(), and edge-case bounds', () => {
    const hash = new SpatialHashGrid(1024, 2048, 4);
    const allFlags = [
      AGENT_FLAG_ENEMY,
      AGENT_FLAG_VILLAGER,
      AGENT_FLAG_PET,
      AGENT_FLAG_BEACON,
      AGENT_FLAG_BUILDING,
      AGENT_FLAG_OBSTACLE,
      AGENT_FLAG_WILDLIFE,
    ];

    for (let i = 1; i <= 1200; i++) {
      const flag = allFlags[i % allFlags.length];
      const layer: WorldLayer = i % 3 === 0 ? 1 : 0;
      hash.insert(i, (i % 60) * 1.2, Math.floor(i / 60) * 1.2, flag, layer);
    }

    expect(hash.count).toBe(1200);
    expect(hash.maxAgents).toBeGreaterThanOrEqual(2048);

    const out = new Int32Array(32);
    const obsHits = hash.queryRadius(6.0, 0, 5.0, AGENT_FLAG_OBSTACLE, out, 0);
    expect(obsHits).toBeGreaterThan(0);
    expect(new Set(out.subarray(0, obsHits)).size).toBe(obsHits);
    for (let i = 0; i < obsHits; i++) {
      expect(out[i] % allFlags.length).toBe(allFlags.indexOf(AGENT_FLAG_OBSTACLE));
    }

    // Negative radius and zero-length buffer return 0 cleanly
    expect(hash.queryRadius(6.0, 0, -1, AGENT_FLAG_OBSTACLE, out, 0)).toBe(0);
    expect(hash.queryRadius(6.0, 0, 5.0, AGENT_FLAG_OBSTACLE, new Int32Array(0), 0)).toBe(0);

    // Clear resets count and returns 0
    hash.clear();
    expect(hash.count).toBe(0);
    expect(hash.queryRadius(6.0, 0, 5.0, AGENT_FLAG_OBSTACLE, out, 0)).toBe(0);

    // Re-inserting after clear works cleanly with epoch deduplication
    hash.insert(999, 10, 10, AGENT_FLAG_BUILDING, 1);
    const afterClear = hash.queryRadius(10, 10, 2, AGENT_FLAG_BUILDING, out, 1);
    expect(Array.from(out.subarray(0, afterClear))).toEqual([999]);
  });

  it('indexes Rev 5.0 TraitMask bitflags with zero-alloc queryByTrait, collision dedup, layer isolation, and growth preservation', () => {
    const hash = new SpatialHashGrid(1024, 256, 4);

    // Insert mixed trait entities on Surface (0) and Cavern (1)
    hash.insert(
      10,
      20.5,
      20.5,
      AGENT_FLAG_BUILDING,
      0,
      TRAIT_WARMTH | TRAIT_LIGHT_SOURCE | TRAIT_AROMA_SOURCE | TRAIT_SCENIC,
    );
    hash.insert(11, 21.0, 20.5, AGENT_FLAG_BUILDING, 0, TRAIT_WIND_CHIME | TRAIT_SCENIC);
    hash.insert(12, 21.5, 20.5, AGENT_FLAG_OBSTACLE, 0, TRAIT_FLAMMABLE | TRAIT_BIRD_HABITAT);
    hash.insert(13, 22.0, 20.5, AGENT_FLAG_BUILDING, 0, TRAIT_SHELTER | TRAIT_WATER_SOURCE);
    hash.insert(14, 20.5, 21.0, AGENT_FLAG_OBSTACLE, 0, TRAIT_FOOD_OFFERING | TRAIT_AROMA_SOURCE);
    // Identical coordinates on Layer 1 must stay isolated from Layer 0
    hash.insert(15, 20.5, 20.5, AGENT_FLAG_BUILDING, 1, TRAIT_WARMTH | TRAIT_LIGHT_SOURCE);
    // Legacy insert without trailing traitMask defaults to 0
    hash.insert(16, 20.5, 20.5, AGENT_FLAG_VILLAGER, 0);

    const out = new Int32Array(32);

    // Multi-bit AND match (warmth + aroma -> bonfire/bakery 10 only)
    const warmAroma = hash.queryByTrait(20.5, 20.5, 4, TRAIT_WARMTH | TRAIT_AROMA_SOURCE, out, 0);
    expect(Array.from(out.subarray(0, warmAroma))).toEqual([10]);

    // Single-bit match across distinct agent flags (aroma -> 10 & 14)
    const allAroma = hash.queryByTrait(20.5, 20.5, 4, TRAIT_AROMA_SOURCE, out, 0);
    expect(Array.from(out.subarray(0, allAroma)).sort((a, b) => a - b)).toEqual([10, 14]);

    // Combined trait + optional agent flag filter (aroma + obstacle -> 14 only)
    const offeringOnly = hash.queryByTrait(
      20.5,
      20.5,
      4,
      TRAIT_AROMA_SOURCE,
      out,
      0,
      AGENT_FLAG_OBSTACLE,
    );
    expect(Array.from(out.subarray(0, offeringOnly))).toEqual([14]);

    // Layer 1 isolation (warmth on layer 1 -> 15 only)
    const cavernWarm = hash.queryByTrait(20.5, 20.5, 4, TRAIT_WARMTH, out, 1);
    expect(Array.from(out.subarray(0, cavernWarm))).toEqual([15]);

    // Grow past initial 1024 capacity and verify early + late traits survive reallocation intact
    for (let i = 100; i < 1250; i++) {
      const trait = i % 10 === 0 ? TRAIT_FLAMMABLE : TRAIT_SCENIC;
      hash.insert(i, (i % 50) * 1.5, Math.floor(i / 50) * 1.5, AGENT_FLAG_OBSTACLE, 0, trait);
    }
    expect(hash.maxAgents).toBeGreaterThanOrEqual(2048);

    const postGrowWarm = hash.queryByTrait(20.5, 20.5, 4, TRAIT_WARMTH | TRAIT_LIGHT_SOURCE, out, 0);
    expect(Array.from(out.subarray(0, postGrowWarm))).toEqual([10]);

    const largeOut = new Int32Array(256);
    const flammableSweep = hash.queryByTrait(25, 15, 22, TRAIT_FLAMMABLE, largeOut, 0);
    const ids = Array.from(largeOut.subarray(0, flammableSweep));
    expect(ids.length).toBeGreaterThan(5);
    expect(new Set(ids).size).toBe(ids.length); // Zero duplicates under heavy bucket collision
    for (const id of ids) {
      expect(id === 12 || id % 10 === 0).toBe(true);
    }
  });
});
