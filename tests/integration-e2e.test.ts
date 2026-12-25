import { describe, expect, it } from 'vitest';
import { createRev5Engine, createRev5EngineFromState } from '../src/app/bootstrap.ts';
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
import { generateIslandV4 } from '../src/world/islandGen.ts';
import { TerrainId } from '../src/world/types.ts';
import { createWorldState } from '../src/world/worldState.ts';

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
  engine: ReturnType<typeof createRev5Engine>,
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
              grid.slope[idx] > 0.42 ||
              grid.waterDepth[idx] > 0.05 ||
              grid.buildingAt[idx] !== 0 ||
              grid.obstacleAt[idx] !== 0 ||
              grid.shrineAt[idx] !== 0 ||
              grid.cropAt[idx] !== 0 ||
              grid.cavePortalAt[idx] !== 0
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

function runNightUntilDawn(engine: ReturnType<typeof createRev5Engine>, maxTicks = 7200): void {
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

describe('Rev 5.0 Full-Stack E2E Integration (Systemic Sandbox + Chemistry + Utility AI + Caverns + HH5 Persistence)', () => {
  it('boots procedural Rev 5.0 islands across 64/80/96/128 + quick_hamlet with ChemistryGrid, wild_fox, caverns & unified getPetStars', () => {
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

    const sizes: readonly MapSizePreset[] = [64, 80, 96, 128];
    for (const mapSize of sizes) {
      const engine = createRev5Engine({
        seed: `E2E-V5-${mapSize}`,
        mapSize,
        difficulty: 'standard_hearth',
        peacefulMode: false,
        startPreset: 'lone_cabin',
      });
      const st = engine.getState();
      expect(st.saveVersion).toBe(5);
      expect(st.world.grid.width).toBe(mapSize);
      expect(st.world.grid.height).toBe(mapSize);
      expect(st.chemistry.width).toBe(mapSize);
      expect(st.chemistry.height).toBe(mapSize);
      expect(st.sandboxRules.cozyFireSafeHomes).toBe(true);
      expect(st.shrines.size).toBe(9); // 8 surface + subterranean deepheart_sanctum
      expect(st.world.portals.length).toBeGreaterThanOrEqual(3);
      expect(st.wildlife.size).toBeGreaterThan(20);
      expect(Array.from(st.wildlife.values()).some((w) => w.kind === 'wild_fox')).toBe(true);
      expect(st.weather.current).toBe('golden_autumn'); // Day 1 clear guarantee
      expect(st.pets.get('bramble_cat')?.adopted).toBe(true);
      expect(st.pets.get('bramble_cat')?.affection).toBe(100);
      expect(st.crops.size).toBe(1);
      expect(st.waveForecast).not.toBeNull();
      expect(st.cachedStaticLights.length).toBeGreaterThan(0);

      // Verify Poe scout bonus matches unified 1★..5★ scale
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

    // Quick Start Hamlet preset boots with starter cottage, lumber mill, beacon, and 2 villagers w/ Utility AI + Wishes
    const hamlet = createRev5Engine({
      seed: 'QUICK-HAMLET-V5',
      mapSize: 80,
      difficulty: 'cozy_breeze',
      peacefulMode: false,
      startPreset: 'quick_hamlet',
    });
    const hs = hamlet.getState();
    expect(hs.villagers.size).toBe(2);
    expect(hs.buildings.size).toBeGreaterThanOrEqual(4);
    hamlet.stepFixed(180);
    expect(hs.reclaimedPct).toBeGreaterThan(8);
    for (const v of hs.villagers.values()) {
      expect(v.needs.warmth).toBeGreaterThanOrEqual(0);
      expect(v.needs.warmth).toBeLessThanOrEqual(100);
      if (v.activeWish) {
        expect(v.activeWish.objectiveText.trim().length).toBeGreaterThan(8);
      }
    }
  });

  it('plays Day 1 -> Sculpt/Bonfire/Chime Sandbox -> Cave Portal Dive -> Dusk -> Night 1 -> Dawn Summary -> Day 2', () => {
    const engine = createRev5Engine({
      seed: 'DAY1-DELIGHT-V5',
      mapSize: 80,
      difficulty: 'cozy_breeze',
      peacefulMode: false,
      startPreset: 'lone_cabin',
    });
    const st = engine.getState();

    // 1. Harvest starter ripe Cinder Pumpkin + pet Bramble
    const ripeCrop = st.crops.values().next().value!;
    const embersBefore = st.wallet.embers;
    expect(engine.dispatch({ type: 'TEND_TILE', tx: ripeCrop.tx, ty: ripeCrop.ty }).ok).toBe(true);
    expect(st.wallet.embers).toBeGreaterThan(embersBefore);

    expect(engine.dispatch({ type: 'PET_COMPANION', petId: 'bramble_cat' }).ok).toBe(true);
    expect(st.pets.get('bramble_cat')?.pettedToday).toBe(true);

    // 2. Discover a Cave Portal, dive to Subterranean Cavern (layer 1), and return to Surface (layer 0)
    const portal = st.world.portals[0];
    expect(engine.dispatch({ type: 'DISCOVER_CAVE_PORTAL', portalId: portal.id }).ok).toBe(true);
    expect(engine.dispatch({ type: 'SET_ACTIVE_LAYER', layer: 1, portalId: portal.id }).ok).toBe(
      true,
    );
    expect(st.activeLayer).toBe(1);
    expect(engine.dispatch({ type: 'SET_ACTIVE_LAYER', layer: 0, portalId: portal.id }).ok).toBe(
      true,
    );
    expect(st.activeLayer).toBe(0);

    // 3. Place Rev 5.0 Hearth Bonfire, Wind Chime Post, Candle Turret & Hearth Beacon + Terraform Raise Knoll
    st.wallet.timber += 60;
    st.wallet.stone += 40;
    st.wallet.embers += 80;

    const bonfirePos = findBuildableTileNearCabin(engine, 2, 2, 10, true);
    expect(bonfirePos).not.toBeNull();
    expect(
      engine.dispatch({
        type: 'PLACE_BUILDING',
        defId: 'hearth_bonfire',
        tx: bonfirePos!.tx,
        ty: bonfirePos!.ty,
      }).ok,
    ).toBe(true);

    const chimePos = findBuildableTileNearCabin(engine, 1, 1, 10, true);
    expect(chimePos).not.toBeNull();
    expect(
      engine.dispatch({
        type: 'PLACE_BUILDING',
        defId: 'wind_chime_post',
        tx: chimePos!.tx,
        ty: chimePos!.ty,
      }).ok,
    ).toBe(true);

    const sculptPos = findBuildableTileNearCabin(engine, 1, 1, 12, true);
    expect(sculptPos).not.toBeNull();
    const terrainVerBefore = st.world.grid.terrainVersion;
    expect(
      engine.dispatch({
        type: 'TERRAFORM_TILE',
        tool: 'raise_hill',
        tx: sculptPos!.tx,
        ty: sculptPos!.ty,
      }).ok,
    ).toBe(true);
    expect(st.world.grid.terrainVersion).toBeGreaterThan(terrainVerBefore);

    const turretPos = findBuildableTileNearCabin(engine, 1, 1, 11, true);
    expect(turretPos).not.toBeNull();
    expect(
      engine.dispatch({
        type: 'PLACE_BUILDING',
        defId: 'candle_turret',
        tx: turretPos!.tx,
        ty: turretPos!.ty,
      }).ok,
    ).toBe(true);

    const beaconPos = findBuildableTileNearCabin(engine, 1, 1, 11, true);
    expect(beaconPos).not.toBeNull();
    expect(
      engine.dispatch({
        type: 'PLACE_BUILDING',
        defId: 'hearth_beacon',
        tx: beaconPos!.tx,
        ty: beaconPos!.ty,
      }).ok,
    ).toBe(true);

    // 4. Ring Dusk Bell twice -> Dusk -> Night 1
    expect(engine.dispatch({ type: 'RING_DUSK_BELL' }).ok).toBe(true);
    expect(st.phase).toBe('dusk');
    engine.stepFixed(60);
    expect(engine.dispatch({ type: 'RING_DUSK_BELL' }).ok).toBe(true);
    expect(st.phase).toBe('night');

    // 5. Fight Night 1 until Dawn Summary
    runNightUntilDawn(engine, 7200);
    expect(st.phase).toBe('dawn_summary');
    expect(st.lastDawnSummary).not.toBeNull();
    expect(st.lastDawnSummary!.nightNumber).toBe(1);

    // 6. Dismiss Dawn Summary -> cleanly advances to Day 2
    expect(engine.dispatch({ type: 'DISMISS_DAWN_SUMMARY' }).ok).toBe(true);
    expect(st.phase).toBe('day');
    expect(st.day).toBe(2);
    expect(st.lastDawnSummary).toBeNull();
    expect(st.waveForecast?.nightNumber).toBe(2);
  });

  it('supports lossless v1/v2 -> v5 auto-migration + HH5. round-trip bitwise deterministic replay parity', async () => {
    const storage = createMemoryStorage();
    const saveManager = new SaveManager(
      storage,
      DEFAULT_CONTENT,
      generateIslandV4,
      createWorldState,
    );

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

    const migrated = await saveManager.loadActive();
    expect(migrated).not.toBeNull();
    expect(migrated!.migratedFrom).toBe(2);
    expect(migrated!.state.saveVersion).toBe(5);
    expect(migrated!.state.day).toBe(7);
    expect(migrated!.state.wallet.timber).toBeGreaterThanOrEqual(45);
    expect(migrated!.state.pets.get('bramble_cat')?.affection).toBe(250);

    const engineA = createRev5EngineFromState(migrated!.state, DEFAULT_CONTENT);
    engineA.stepFixed(120);

    const hh5Code = await exportSaveCodeAsync(engineA.getState());
    expect(hh5Code.startsWith('HH5.')).toBe(true);

    const restored = await importSaveCodeAsync(
      hh5Code,
      DEFAULT_CONTENT,
      generateIslandV4,
      createWorldState,
    );
    expect(restored).not.toBeNull();
    expect(restored!.state.saveVersion).toBe(5);

    const engineB = createRev5EngineFromState(restored!.state, DEFAULT_CONTENT);
    expect(engineB.getChecksum()).toBe(engineA.getChecksum());

    engineA.stepFixed(300);
    engineB.stepFixed(300);
    expect(engineB.getChecksum()).toBe(engineA.getChecksum());

    await saveManager.clearActive();
    expect(await saveManager.hasActiveSave()).toBe(false);
    expect(await saveManager.loadActive()).toBeNull();
  });

  it('completes Shrine cleansing + Deepheart Sanctum -> Grand Harbor Lighthouse victory -> Peaceful Voluntary Coastal Raid', () => {
    const engine = createRev5Engine({
      seed: 'LIGHTHOUSE-VICTORY-V5',
      mapSize: 80,
      difficulty: 'standard_hearth',
      peacefulMode: true,
      startPreset: 'quick_hamlet',
    });
    const st = engine.getState();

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
      const idx = st.world.tileIndex(sh.tx, sh.ty);
      st.world.grid.islandMiasma[idx] = 0;
      sh.discovered = true;
      const res = engine.dispatch({ type: 'CLEANSE_SHRINE', shrineId: shId });
      expect(res.ok).toBe(true);
      expect(sh.cleansed).toBe(true);
    }

    // Optional Subterranean Deepheart Sanctum cleansing
    const deepheart = st.shrines.get('deepheart_sanctum')!;
    deepheart.discovered = true;
    expect(engine.dispatch({ type: 'CLEANSE_SHRINE', shrineId: 'deepheart_sanctum' }).ok).toBe(
      true,
    );
    expect(st.deepheartCleansed).toBe(true);

    expect(st.villagers.size).toBeGreaterThan(villagersBefore);
    st.wallet.bone_turnip = 5;
    st.wallet.salt_lavender = 5;
    expect(engine.dispatch({ type: 'ADOPT_PET', petId: 'wisp_pup' }).ok).toBe(true);
    expect(engine.dispatch({ type: 'ADOPT_PET', petId: 'pip_toad' }).ok).toBe(true);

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

    const raidRes = engine.dispatch({ type: 'TRIGGER_COASTAL_RAID', modifier: 'sea_squall' });
    expect(raidRes.ok).toBe(true);
    expect(st.phase).toBe('night');
    expect(st.waveQueue.length + st.enemies.size).toBeGreaterThan(0);

    engine.stepFixed(60);
    expect(st.phase).toBe('night');

    runNightUntilDawn(engine, 9000);
    expect(st.phase).toBe('dawn_summary');
  });
});
