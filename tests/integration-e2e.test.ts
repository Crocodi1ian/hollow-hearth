import { describe, expect, it } from 'vitest';
import { createRev3Engine, createRev3EngineFromState } from '../src/app/bootstrap.ts';
import { DEFAULT_CONTENT } from '../src/content/index.ts';
import type { MapSizePreset, ShrineId } from '../src/core/types.ts';
import { exportSaveCodeAsync, importSaveCodeAsync } from '../src/persistence/codec.ts';
import { migrateV1ToV2 } from '../src/persistence/migrations.ts';
import { SaveManager } from '../src/persistence/saveManager.ts';
import {
  LEGACY_SAVE_KEY_V1,
  LEGACY_SAVE_KEY_V2,
  LEGACY_V1_COLS,
  LEGACY_V1_ROWS,
  type LegacyV1State,
} from '../src/persistence/schema.ts';
import type { IStorageAdapter } from '../src/platform/types.ts';
import { getPetStars as getSimPetStars } from '../src/sim/systems/economySystem.ts';
import { getPoeScoutBonus } from '../src/sim/systems/fogSystem.ts';
import { getPetStars as getUiPetStars } from '../src/ui/store.ts';
import { generateIsland } from '../src/world/islandGen.ts';
import { createWorldState } from '../src/world/worldState.ts';
import { TerrainId } from '../src/world/types.ts';

function createMemoryStorage(): IStorageAdapter & {
  readonly asyncMap: Map<string, string>;
  readonly syncMap: Map<string, string>;
} {
  const asyncMap = new Map<string, string>();
  const syncMap = new Map<string, string>();
  return {
    asyncMap,
    syncMap,
    async read(key) {
      return asyncMap.get(key) ?? null;
    },
    async write(key, value) {
      asyncMap.set(key, value);
    },
    async remove(key) {
      asyncMap.delete(key);
    },
    readLegacySync(key) {
      return syncMap.get(key) ?? null;
    },
    removeLegacySync(key) {
      syncMap.delete(key);
    },
    async exportToClipboard() {
      return true;
    },
  };
}

function findBuildableTileNearCabin(
  engine: ReturnType<typeof createRev3Engine>,
  w: number,
  h: number,
  maxRadius = 11,
  requireReclaimed = true,
): { tx: number; ty: number } | null {
  const st = engine.getState();
  const grid = st.world.grid;
  const cx = st.world.cabinAnchor.tx + 1;
  const cy = st.world.cabinAnchor.ty + 1;

  for (let r = 3; r <= maxRadius; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const tx = cx + dx;
        const ty = cy + dy;
        let ok = true;
        for (let oy = 0; oy < h && ok; oy++) {
          for (let ox = 0; ox < w && ok; ox++) {
            const px = tx + ox;
            const py = ty + oy;
            if (!st.world.inBounds(px, py) || !st.world.isWalkableTerrain(px, py)) {
              ok = false;
              break;
            }
            const idx = st.world.tileIndex(px, py);
            if (
              grid.buildingAt[idx] !== 0 ||
              grid.obstacleAt[idx] !== 0 ||
              grid.shrineAt[idx] !== 0 ||
              grid.cropAt[idx] !== 0
            ) {
              ok = false;
              break;
            }
            if (requireReclaimed && grid.islandMiasma[idx] >= 0.35) {
              ok = false;
              break;
            }
          }
        }
        if (ok) return { tx, ty };
      }
    }
  }
  return null;
}

function runNightUntilDawn(engine: ReturnType<typeof createRev3Engine>, maxTicks = 7200): void {
  const st = engine.getState();
  for (let t = 0; t < maxTicks && st.phase !== 'dawn_summary'; t++) {
    if (st.phase === 'night' && st.enemies.size > 0 && st.sparkCooldown <= 0) {
      const target = st.enemies.values().next().value;
      if (target) {
        engine.dispatch({ type: 'CAST_HEARTH_SPARK', wx: target.x, wy: target.y });
      }
    }
    engine.stepTick();
  }
}

describe('Wave 3 Full-Stack E2E Integration (World + Sim + Persistence + Contracts)', () => {
  it('boots procedural islands across 64x64, 80x80, 96x96 + quick_hamlet and unifies getPetStars', () => {
    // Unified getPetStars check across sim & UI (100..500 -> 1★..5★)
    for (const [affection, expected] of [
      [0, 1],
      [99, 1],
      [100, 1],
      [199, 1],
      [200, 2],
      [300, 3],
      [400, 4],
      [500, 5],
    ] as const) {
      expect(getSimPetStars({ affection })).toBe(expected);
      expect(getUiPetStars(affection)).toBe(expected);
    }

    const sizes: readonly MapSizePreset[] = [64, 80, 96];
    for (const mapSize of sizes) {
      const engine = createRev3Engine({
        seed: `E2E-SIZE-${mapSize}`,
        mapSize,
        difficulty: 'standard_hearth',
        peacefulMode: false,
        startPreset: 'lone_cabin',
      });
      const st = engine.getState();
      expect(st.world.grid.width).toBe(mapSize);
      expect(st.world.grid.height).toBe(mapSize);
      expect(st.shrines.size).toBe(8);
      expect(st.pets.get('bramble_cat')?.adopted).toBe(true);
      expect(st.pets.get('bramble_cat')?.affection).toBe(100);
      expect(st.crops.size).toBe(1); // Minute-1 ripe Cinder Pumpkin
      expect(st.waveForecast).not.toBeNull();
      expect(st.cachedStaticLights.length).toBeGreaterThan(0);

      // Verify Poe scout bonus matches unified 1★..5★ scale (tier1 at 100, tier5 at 500)
      const poe = st.pets.get('poe_raven')!;
      poe.adopted = true;
      poe.affection = 100;
      expect(getPoeScoutBonus(st, DEFAULT_CONTENT)).toBe(
        DEFAULT_CONTENT.pets.get('poe_raven').perkTier1Value,
      );
      poe.affection = 500;
      expect(getPoeScoutBonus(st, DEFAULT_CONTENT)).toBe(
        DEFAULT_CONTENT.pets.get('poe_raven').perkTier5Value,
      );
    }

    // Quick Start Hamlet preset boots with starter cottage, lumber mill, beacon, and 2 villagers
    const hamlet = createRev3Engine({
      seed: 'QUICK-HAMLET-E2E',
      mapSize: 80,
      difficulty: 'cozy_breeze',
      peacefulMode: false,
      startPreset: 'quick_hamlet',
    });
    const hs = hamlet.getState();
    expect(hs.villagers.size).toBe(2);
    expect(hs.buildings.size).toBeGreaterThanOrEqual(4); // cabin + cottage + mill + beacon
    hamlet.stepFixed(180);
    expect(hs.reclaimedPct).toBeGreaterThan(10);
  });

  it('plays a complete Day 1 -> Dusk -> Night 1 combat -> Dawn Summary -> Day 2 cycle on a real 80x80 island', () => {
    const engine = createRev3Engine({
      seed: 'DAY1-DELIGHT-80',
      mapSize: 80,
      difficulty: 'cozy_breeze',
      peacefulMode: false,
      startPreset: 'lone_cabin',
    });
    const st = engine.getState();

    // 1. Harvest starter ripe Cinder Pumpkin + replant + pet Bramble
    const ripeCrop = st.crops.values().next().value!;
    const embersBefore = st.wallet.embers;
    const harvestRes = engine.dispatch({ type: 'TEND_TILE', tx: ripeCrop.tx, ty: ripeCrop.ty });
    expect(harvestRes.ok).toBe(true);
    expect(st.wallet.embers).toBeGreaterThan(embersBefore);

    const petRes = engine.dispatch({ type: 'PET_COMPANION', petId: 'bramble_cat' });
    expect(petRes.ok).toBe(true);
    expect(st.pets.get('bramble_cat')?.pettedToday).toBe(true);

    // 2. Place a Candle Turret & a Hearth Beacon inside Safe Haven
    const turretPos = findBuildableTileNearCabin(engine, 1, 1, 9, true);
    expect(turretPos).not.toBeNull();
    st.wallet.timber += 30;
    st.wallet.stone += 20;
    st.wallet.embers += 40;
    expect(
      engine.dispatch({
        type: 'PLACE_BUILDING',
        defId: 'candle_turret',
        tx: turretPos!.tx,
        ty: turretPos!.ty,
      }).ok,
    ).toBe(true);

    const beaconPos = findBuildableTileNearCabin(engine, 1, 1, 10, true);
    expect(beaconPos).not.toBeNull();
    expect(
      engine.dispatch({
        type: 'PLACE_BUILDING',
        defId: 'hearth_beacon',
        tx: beaconPos!.tx,
        ty: beaconPos!.ty,
      }).ok,
    ).toBe(true);

    // 3. Ring Dusk Bell twice -> Dusk -> Night 1
    expect(engine.dispatch({ type: 'RING_DUSK_BELL' }).ok).toBe(true);
    expect(st.phase).toBe('dusk');
    engine.stepFixed(60);
    expect(engine.dispatch({ type: 'RING_DUSK_BELL' }).ok).toBe(true);
    expect(st.phase).toBe('night');

    // 4. Fight Night 1 until Dawn Summary
    runNightUntilDawn(engine, 7200);
    expect(st.phase).toBe('dawn_summary');
    expect(st.lastDawnSummary).not.toBeNull();
    expect(st.lastDawnSummary!.nightNumber).toBe(1);
    expect(st.day).toBe(1);

    // 5. Dismiss Dawn Summary -> cleanly advances to Day 2
    expect(engine.dispatch({ type: 'DISMISS_DAWN_SUMMARY' }).ok).toBe(true);
    expect(st.phase).toBe('day');
    expect(st.day).toBe(2);
    expect(st.lastDawnSummary).toBeNull();
    expect(st.waveForecast?.nightNumber).toBe(2);
  });

  it('supports lossless v1/v2 auto-migration + HH3. round-trip deterministic replay parity', async () => {
    const storage = createMemoryStorage();
    const saveManager = new SaveManager(
      storage,
      DEFAULT_CONTENT,
      generateIsland,
      createWorldState,
    );

    // Seed a real Rev 1.0 (9x11) homestead and migrate it to Rev 2.0 (19x15) to test full v1->v2->v3 auto-migration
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
                    lastAngle: 0,
                    pulseTimer: 0,
                  }
                : null,
          decorVariant: (c + r) % 4,
        });
      }
      tiles.push(row);
    }

    const legacyV1: LegacyV1State = {
      version: 1,
      rngState: 20261031,
      nextEntityId: 50,
      day: 7,
      phase: 'day',
      dayTimeLeft: 42,
      dayDuration: 75,
      dayPaused: false,
      nightSpeed: 1,
      selectedSeed: 'wispberry',
      resources: { wood: 45, stone: 32, embers: 120 },
      inventory: { pumpkins: 3, ghostberries: 2, boneturnips: 1, moonblooms: 0 },
      seeds: { pumpkin: 5, wispberry: 3, boneturnip: 1, moonbloom: 2 },
      energy: 11,
      maxEnergy: 15,
      cabin: { level: 3, hp: 220, maxHp: 220, warmth: 84, maxWarmth: 100, wardCooldown: 0 },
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
      totalNightsSurvived: 6,
      totalMonstersDefeated: 42,
      trophyUnlocked: false,
      lastDawnSummary: null,
    };

    const legacyV2 = migrateV1ToV2(legacyV1);
    expect(legacyV2).not.toBeNull();
    storage.syncMap.set(LEGACY_SAVE_KEY_V2, JSON.stringify(legacyV2));
    storage.syncMap.set(LEGACY_SAVE_KEY_V1, JSON.stringify(legacyV1));

    // 1. Load & auto-migrate v2 -> v3 via SaveManager on a real procedural island
    const migrated = await saveManager.loadActive();
    expect(migrated).not.toBeNull();
    expect(migrated!.migratedFrom).toBe(2);
    expect(migrated!.state.day).toBe(7);
    expect(migrated!.state.totalNightsSurvived).toBe(6);
    expect(migrated!.state.wallet.timber).toBeGreaterThanOrEqual(45);
    expect(migrated!.state.wallet.embers).toBeGreaterThanOrEqual(120);
    expect(migrated!.state.pets.get('bramble_cat')?.adopted).toBe(true);
    expect(migrated!.state.pets.get('bramble_cat')?.affection).toBe(250); // 100 + 6*25

    // 2. Step migrated world, export compressed HH3. code, re-import, and prove bitwise replay parity!
    const engineA = createRev3EngineFromState(migrated!.state, DEFAULT_CONTENT);
    engineA.stepFixed(120);

    const hh3Code = await exportSaveCodeAsync(engineA.getState());
    expect(hh3Code.startsWith('HH3.')).toBe(true);

    const restored = await importSaveCodeAsync(
      hh3Code,
      DEFAULT_CONTENT,
      generateIsland,
      createWorldState,
    );
    expect(restored).not.toBeNull();

    const engineB = createRev3EngineFromState(restored!.state, DEFAULT_CONTENT);
    expect(engineB.getChecksum()).toBe(engineA.getChecksum());

    engineA.stepFixed(300);
    engineB.stepFixed(300);
    expect(engineB.getChecksum()).toBe(engineA.getChecksum());

    // 3. Reset Homestead removes active, backup, AND legacy v1/v2 keys
    await saveManager.clearActive();
    expect(await saveManager.hasActiveSave()).toBe(false);
    expect(await saveManager.loadActive()).toBeNull();
  });

  it('completes Shrine cleansing -> Grand Harbor Lighthouse victory -> Peaceful Voluntary Coastal Raid', () => {
    const engine = createRev3Engine({
      seed: 'LIGHTHOUSE-VICTORY-80',
      mapSize: 80,
      difficulty: 'standard_hearth',
      peacefulMode: true,
      startPreset: 'quick_hamlet',
    });
    const st = engine.getState();

    // Grant resources & clear miasma around all 6 Biome Shrines + Old Ferry Pier to test cleansing & rescue
    st.wallet.timber = 500;
    st.wallet.stone = 500;
    st.wallet.embers = 1500;
    st.wallet.witchstone = 40;
    st.wallet.sea_salt = 40;
    st.wallet.spectral_dust = 40;
    st.wallet.pumpkin_cider = 20;
    st.wallet.cinder_pumpkin = 30;
    st.wallet.cinder_apple = 30;
    st.wallet.moonbloom = 30;

    // Build extra housing so rescued villagers all have cozy beds
    for (let i = 0; i < 3; i++) {
      const pos = findBuildableTileNearCabin(engine, 2, 2, 12, true);
      if (pos) {
        engine.dispatch({ type: 'PLACE_BUILDING', defId: 'cozy_cottage', tx: pos.tx, ty: pos.ty });
      }
    }

    const biomeShrines: readonly ShrineId[] = [
      'hollow_hearth_stump',
      'sun_gourd_shrine',
      'forgotten_wishing_well',
      'ancient_runed_waystone',
      'cinder_press_arbor',
      'witchstone_bell_tower',
    ];

    const villagersBefore = st.villagers.size;
    for (const shId of biomeShrines) {
      const sh = st.shrines.get(shId)!;
      // Clear local miasma around shrine tile to simulate beacon expansion reaching it
      const idx = st.world.tileIndex(sh.tx, sh.ty);
      st.world.grid.islandMiasma[idx] = 0;
      sh.discovered = true;
      const res = engine.dispatch({ type: 'CLEANSE_SHRINE', shrineId: shId });
      expect(res.ok).toBe(true);
      expect(sh.cleansed).toBe(true);
    }

    // Rescued villagers joined & Shrine-unlocked pets can now be adopted via ADOPT_PET!
    expect(st.villagers.size).toBeGreaterThan(villagersBefore);
    st.wallet.bone_turnip = 5;
    st.wallet.salt_lavender = 5;
    expect(engine.dispatch({ type: 'ADOPT_PET', petId: 'wisp_pup' }).ok).toBe(true);
    expect(engine.dispatch({ type: 'ADOPT_PET', petId: 'pip_toad' }).ok).toBe(true);
    expect(st.pets.get('wisp_pup')?.adopted).toBe(true);
    expect(st.pets.get('pip_toad')?.adopted).toBe(true);

    // Push reclaimed land >= 90% and light the Grand Harbor Lighthouse!
    const grid = st.world.grid;
    for (let i = 0; i < grid.islandMiasma.length; i++) {
      if (grid.terrainId[i] >= TerrainId.SHOALS_BEACH) {
        grid.islandMiasma[i] = 0;
      }
    }
    engine.stepFixed(60);
    expect(st.reclaimedPct).toBeGreaterThanOrEqual(90);

    const lightRes = engine.dispatch({ type: 'LIGHT_GRAND_LIGHTHOUSE' });
    expect(lightRes.ok).toBe(true);
    expect(st.lighthouseLit).toBe(true);
    expect(st.reclaimedPct).toBe(100);
    expect(
      Array.from(st.buildings.values()).some((b) => b.defId === 'grand_lighthouse'),
    ).toBe(true);

    // Even in Peaceful Mode, voluntary Coastal Sea-Fog Raid launches cleanly and runs combat (never aborts on Tick 1!)
    const raidRes = engine.dispatch({ type: 'TRIGGER_COASTAL_RAID', modifier: 'sea_squall' });
    expect(raidRes.ok).toBe(true);
    expect(st.phase).toBe('night');
    expect(st.waveQueue.length + st.enemies.size).toBeGreaterThan(0);

    engine.stepFixed(60);
    expect(st.phase).toBe('night'); // Must NOT abort on tick 1 in Peaceful Mode!

    runNightUntilDawn(engine, 9000);
    expect(st.phase).toBe('dawn_summary');
  });
});
