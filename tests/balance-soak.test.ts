import { describe, expect, it } from 'vitest';
import { createRev3Engine } from '../src/app/bootstrap.ts';
import { DEFAULT_CONTENT } from '../src/content/index.ts';
import type { BuildingId } from '../src/core/types.ts';
import type { SimulationEngine } from '../src/sim/engine.ts';
import type { WorldState } from '../src/world/worldState.ts';
import { TILE_FLAG_TILLED } from '../src/world/types.ts';

type BotArchetype = 'cozy_farmer' | 'lantern_expander' | 'town_mayor' | 'minimalist';

interface SoakMetrics {
  readonly archetype: BotArchetype;
  readonly daysCompleted: number;
  readonly nightsSurvived: number;
  readonly finalEmbers: number;
  readonly day4EmbersEarned: number;
  readonly finalReclaimedPct: number;
  readonly finalTier: number;
  readonly shrinesCleansed: number;
  readonly finalVillagers: number;
  readonly finalBuildings: number;
  readonly finalCoziness: number;
  readonly avgTickMs: number;
  readonly totalTicks: number;
}

function findPlacement(
  engine: SimulationEngine,
  defId: BuildingId,
  preferOuterEdge: boolean,
  aimTarget?: { tx: number; ty: number } | null,
): { tx: number; ty: number } | null {
  const st = engine.getState();
  const def = DEFAULT_CONTENT.buildings.get(defId);
  const [bw, bh] = def.size;
  const grid = st.world.grid;
  const cx = st.world.cabinAnchor.tx + 1;
  const cy = st.world.cabinAnchor.ty + 1;

  let best: { tx: number; ty: number; score: number } | null = null;
  const searchRadius = preferOuterEdge ? 34 : 16;

  for (let ty = Math.max(5, cy - searchRadius); ty < Math.min(grid.height - 5 - bh, cy + searchRadius); ty += 2) {
    for (let tx = Math.max(5, cx - searchRadius); tx < Math.min(grid.width - 5 - bw, cx + searchRadius); tx += 2) {
      let valid = true;
      for (let dy = 0; dy < bh && valid; dy++) {
        for (let dx = 0; dx < bw && valid; dx++) {
          const px = tx + dx;
          const py = ty + dy;
          if (!st.world.isWalkableTerrain(px, py)) {
            valid = false;
            break;
          }
          const idx = st.world.tileIndex(px, py);
          if (
            grid.buildingAt[idx] !== 0 ||
            grid.obstacleAt[idx] !== 0 ||
            grid.shrineAt[idx] !== 0 ||
            grid.cropAt[idx] !== 0
          ) {
            valid = false;
            break;
          }
          const inMiasma = grid.islandMiasma[idx] >= 0.35;
          if (inMiasma) {
            if (!def.isFogAnchor || !st.world.isWithinSafeHavenChain(px, py, 3.4)) {
              valid = false;
              break;
            }
          }
        }
      }
      if (!valid) continue;

      const dist = Math.hypot(tx - cx, ty - cy);
      let score: number;
      if (aimTarget) {
        // Pull Fog Anchors steadily outward toward the nearest uncleansed Shrine!
        score = -Math.hypot(tx - aimTarget.tx, ty - aimTarget.ty) + dist * 0.25;
      } else {
        score = preferOuterEdge ? dist : -Math.abs(dist - 6.5);
      }
      if (!best || score > best.score) {
        best = { tx, ty, score };
      }
    }
  }
  return best ? { tx: best.tx, ty: best.ty } : null;
}

function pickNearestUncleansedShrine(engine: SimulationEngine): { tx: number; ty: number } | null {
  const st = engine.getState();
  const cx = st.world.cabinAnchor.tx + 1;
  const cy = st.world.cabinAnchor.ty + 1;
  let best: { tx: number; ty: number; dist: number } | null = null;
  for (const sh of st.shrines.values()) {
    if (sh.cleansed) continue;
    const def = DEFAULT_CONTENT.shrines.get(sh.shrineId);
    if (def.isLighthouseCape) continue;
    const dist = Math.hypot(sh.tx - cx, sh.ty - cy);
    if (!best || dist < best.dist) {
      best = { tx: sh.tx, ty: sh.ty, dist };
    }
  }
  return best ? { tx: best.tx, ty: best.ty } : null;
}

function clearNearbyObstacles(engine: SimulationEngine, maxSwings: number): void {
  const st = engine.getState();
  const grid = st.world.grid;
  const needStone = st.wallet.stone < 24;
  const candidates = Array.from(st.obstacles.values())
    .filter((obs) => grid.islandMiasma[st.world.tileIndex(obs.tx, obs.ty)] < 0.35)
    .sort((a, b) => {
      if (needStone) {
        const aStone = a.kind === 'stone_boulder' || a.kind === 'witchstone_vein' ? 0 : 1;
        const bStone = b.kind === 'stone_boulder' || b.kind === 'witchstone_vein' ? 0 : 1;
        if (aStone !== bStone) return aStone - bStone;
      }
      return 0;
    });
  let swings = 0;
  for (const obs of candidates) {
    if (swings >= maxSwings) break;
    const res = engine.dispatch({ type: 'CLEAR_OBSTACLE', tx: obs.tx, ty: obs.ty });
    if (res.ok) swings++;
  }
}

function tendFarmPlots(engine: SimulationEngine, targetPlotCount: number): void {
  const st = engine.getState();
  const grid = st.world.grid;

  // 1. Harvest/water all existing crops
  for (const crop of Array.from(st.crops.values())) {
    engine.dispatch({ type: 'TEND_TILE', tx: crop.tx, ty: crop.ty, seedId: 'cinder_pumpkin' });
  }

  // 2. Plant any tilled empty plots and till up to targetPlotCount
  const cx = st.world.cabinAnchor.tx + 1;
  const cy = st.world.cabinAnchor.ty + 1;
  for (let dy = -6; dy <= 6 && st.crops.size < targetPlotCount; dy++) {
    for (let dx = -6; dx <= 6 && st.crops.size < targetPlotCount; dx++) {
      const tx = cx + dx;
      const ty = cy + dy;
      if (!st.world.inBounds(tx, ty) || !st.world.isWalkableTerrain(tx, ty)) continue;
      const idx = st.world.tileIndex(tx, ty);
      if (
        grid.buildingAt[idx] !== 0 ||
        grid.obstacleAt[idx] !== 0 ||
        grid.shrineAt[idx] !== 0 ||
        grid.cropAt[idx] !== 0 ||
        grid.islandMiasma[idx] >= 0.35
      ) {
        continue;
      }

      if (st.seeds.cinder_pumpkin <= 0 && st.wallet.embers >= 6) {
        engine.dispatch({ type: 'BUY_SEED', cropId: 'cinder_pumpkin', count: 1 });
      }
      if (st.seeds.cinder_pumpkin <= 0) break;

      if ((grid.tileFlags[idx] & TILE_FLAG_TILLED) === 0) {
        engine.dispatch({ type: 'TEND_TILE', tx, ty });
      }
      engine.dispatch({ type: 'TEND_TILE', tx, ty, seedId: 'cinder_pumpkin' });
      engine.dispatch({ type: 'TEND_TILE', tx, ty, seedId: 'cinder_pumpkin' });
    }
  }
}

function assertInvariants(engine: SimulationEngine, prevVillagerCount: number): void {
  const st = engine.getState();
  // Zero NaNs or negative resources
  for (const [k, v] of Object.entries(st.wallet)) {
    expect(Number.isFinite(v), `Wallet ${k} finite`).toBe(true);
    expect(v, `Wallet ${k} non-negative`).toBeGreaterThanOrEqual(0);
  }
  expect(Number.isFinite(st.reclaimedPct)).toBe(true);
  expect(st.reclaimedPct).toBeGreaterThanOrEqual(0);
  expect(st.reclaimedPct).toBeLessThanOrEqual(100);
  expect(Number.isFinite(st.cabinWarmth)).toBe(true);
  expect(Number.isFinite(st.cozinessScore)).toBe(true);

  // Zero permanent villager deaths (cozy contract!)
  expect(st.villagers.size).toBeGreaterThanOrEqual(prevVillagerCount);

  for (const v of st.villagers.values()) {
    expect(Number.isFinite(v.x) && Number.isFinite(v.y)).toBe(true);
    expect(st.world.inBounds(Math.floor(v.x), Math.floor(v.y))).toBe(true);
  }
  for (const e of st.enemies.values()) {
    expect(Number.isFinite(e.x) && Number.isFinite(e.y) && Number.isFinite(e.hp)).toBe(true);
  }
}

function runArchetypeSoak(archetype: BotArchetype, days: number): SoakMetrics {
  const engine = createRev3Engine({
    seed: `SOAK-${archetype.toUpperCase()}-2026`,
    mapSize: 80,
    difficulty: 'standard_hearth',
    peacefulMode: false,
    startPreset: archetype === 'town_mayor' ? 'quick_hamlet' : 'lone_cabin',
  });
  const st = engine.getState();
  let totalTicks = 0;
  let totalStepMs = 0;
  let day4EmbersEarned = 0;
  let totalEmbersGained = 0;
  let prevEmbers = st.wallet.embers;
  let maxVillagers = st.villagers.size;

  const cx = st.world.cabinAnchor.tx + 1.5;
  const cy = st.world.cabinAnchor.ty + 1.5;

  const timedStep = (ticks: number): void => {
    const t0 = performance.now();
    for (let i = 0; i < ticks; i++) {
      engine.stepTick();
      if (st.phase === 'night' && st.enemies.size > 0 && st.sparkCooldown <= 0 && archetype !== 'minimalist') {
        // Target the closest threat to the Cabin Hearth (just like a real player!)
        let closest: { x: number; y: number; dSq: number } | null = null;
        for (const e of st.enemies.values()) {
          const dSq = (e.x - cx) * (e.x - cx) + (e.y - cy) * (e.y - cy);
          if (!closest || dSq < closest.dSq) {
            closest = { x: e.x, y: e.y, dSq };
          }
        }
        if (closest) {
          engine.dispatch({ type: 'CAST_HEARTH_SPARK', wx: closest.x, wy: closest.y });
        }
      }
    }
    totalStepMs += performance.now() - t0;
    totalTicks += ticks;
    engine.drainFrameEvents();
  };

  for (let d = 1; d <= days; d++) {
    // Daily archetype actions
    engine.dispatch({ type: 'PET_COMPANION', petId: 'bramble_cat' });
    if (st.cabinWarmth < 75 && st.wallet.timber >= 4) {
      engine.dispatch({ type: 'STOKE_HEARTH' });
    }

    // Active archetypes cleanse unlocked shrines first, then upgrade Cabin & repair/upgrade defenses
    if (archetype !== 'minimalist') {
      for (const sh of st.shrines.values()) {
        if (!sh.cleansed) {
          engine.dispatch({ type: 'CLEANSE_SHRINE', shrineId: sh.shrineId });
        } else if (!sh.usedToday) {
          engine.dispatch({ type: 'USE_SHRINE_BLESSING', shrineId: sh.shrineId });
        }
      }
      engine.dispatch({ type: 'UPGRADE_CABIN' });
      for (const b of st.buildings.values()) {
        if (b.ruined || b.hp < b.maxHp * 0.65) {
          engine.dispatch({ type: 'REPAIR_BUILDING', entityId: b.id });
        } else if (
          b.level === 1 &&
          (b.defId === 'candle_turret' || b.defId === 'jack_o_cannon' || b.defId === 'lantern_spire')
        ) {
          engine.dispatch({ type: 'UPGRADE_BUILDING', entityId: b.id });
        }
      }
    }

    if (archetype === 'cozy_farmer') {
      clearNearbyObstacles(engine, 8);
      tendFarmPlots(engine, 12);
      // Build balanced cozy defenses (turrets, cannons, snares) + steady beacons
      const defToPlace: BuildingId =
        d % 4 === 0 && st.reclamationTier >= 1
          ? 'jack_o_cannon'
          : d % 2 === 0
            ? 'candle_turret'
            : 'bramble_snare';
      const p = findPlacement(engine, defToPlace, false);
      if (p) engine.dispatch({ type: 'PLACE_BUILDING', defId: defToPlace, tx: p.tx, ty: p.ty });
      if (d % 3 === 0) {
        const b = findPlacement(engine, 'hearth_beacon', true);
        if (b) engine.dispatch({ type: 'PLACE_BUILDING', defId: 'hearth_beacon', tx: b.tx, ty: b.ty });
      }
    } else if (archetype === 'lantern_expander') {
      clearNearbyObstacles(engine, 20);
      tendFarmPlots(engine, 8);
      // Keep defenses solid (up to 4 turrets + 2 cannons) and staff rescued villagers at Mason/Lumber Mill
      const turretCount = Array.from(st.buildings.values()).filter(
        (b) => b.defId === 'candle_turret' || b.defId === 'jack_o_cannon',
      ).length;
      if (turretCount < Math.min(6, Math.ceil((d + 1) / 2))) {
        const defId: BuildingId = st.reclamationTier >= 1 && d % 3 === 0 ? 'jack_o_cannon' : 'candle_turret';
        const t = findPlacement(engine, defId, false);
        if (t) engine.dispatch({ type: 'PLACE_BUILDING', defId, tx: t.tx, ty: t.ty });
      }
      if (st.reclamationTier >= 1 && !Array.from(st.buildings.values()).some((b) => b.defId === 'masons_yard')) {
        const m = findPlacement(engine, 'masons_yard', false);
        if (m) engine.dispatch({ type: 'PLACE_BUILDING', defId: 'masons_yard', tx: m.tx, ty: m.ty });
      }
      for (const v of st.villagers.values()) {
        if (!v.jobId) {
          engine.dispatch({ type: 'ASSIGN_VILLAGER_JOB', villagerId: v.id, jobId: 'stone_mason' });
        }
      }
      const targetShrine = pickNearestUncleansedShrine(engine);
      const anchorDef: BuildingId =
        st.reclamationTier >= 2 && st.wallet.witchstone >= 2 && st.wallet.embers >= 30
          ? 'lantern_spire'
          : 'hearth_beacon';
      for (let k = 0; k < 2; k++) {
        const chosen: BuildingId = k === 0 ? anchorDef : 'hearth_beacon';
        const b = findPlacement(engine, chosen, true, targetShrine);
        if (b) engine.dispatch({ type: 'PLACE_BUILDING', defId: chosen, tx: b.tx, ty: b.ty });
      }
      for (const sh of st.shrines.values()) {
        if (!sh.cleansed) {
          engine.dispatch({ type: 'CLEANSE_SHRINE', shrineId: sh.shrineId });
        }
      }
    } else if (archetype === 'town_mayor') {
      clearNearbyObstacles(engine, 10);
      tendFarmPlots(engine, 8);
      // Welcome pending Ferry visitors, assign jobs/homes, chat daily
      for (const vis of [...st.pendingVisitors]) {
        engine.dispatch({ type: 'WELCOME_VISITOR', visitorId: vis.id });
      }
      // Build key township buildings + solid perimeter defenses in order
      const desiredOrder: readonly BuildingId[] = [
        'cozy_cottage',
        'farmstead_shed',
        'tinkers_shed',
        'masons_yard',
        'candle_turret',
        'jack_o_cannon',
        'lantern_spire',
        'hearth_beacon',
        'pumpkin_lamp',
      ];
      for (const defId of desiredOrder) {
        const count = Array.from(st.buildings.values()).filter((b) => b.defId === defId).length;
        const cap =
          defId === 'candle_turret'
            ? 5
            : defId === 'jack_o_cannon' || defId === 'hearth_beacon'
              ? 3
              : defId === 'cozy_cottage' || defId === 'lantern_spire'
                ? 2
                : 1;
        if (count < cap) {
          const p = findPlacement(engine, defId, defId === 'hearth_beacon' || defId === 'lantern_spire');
          if (p) {
            engine.dispatch({ type: 'PLACE_BUILDING', defId, tx: p.tx, ty: p.ty });
          }
        }
      }
      for (const v of st.villagers.values()) {
        engine.dispatch({ type: 'CHAT_VILLAGER', villagerId: v.id });
        if (!v.jobId) {
          engine.dispatch({ type: 'ASSIGN_VILLAGER_JOB', villagerId: v.id, jobId: v.preferredJob });
        }
      }
    } else {
      // Minimalist: harvest ripe crops & build 1 starter turret on Day 2, otherwise coast
      for (const crop of Array.from(st.crops.values())) {
        engine.dispatch({ type: 'TEND_TILE', tx: crop.tx, ty: crop.ty });
      }
      if (d === 2) {
        const p = findPlacement(engine, 'candle_turret', false);
        if (p) engine.dispatch({ type: 'PLACE_BUILDING', defId: 'candle_turret', tx: p.tx, ty: p.ty });
      }
    }

    // Track positive ember income
    if (st.wallet.embers > prevEmbers) {
      totalEmbersGained += st.wallet.embers - prevEmbers;
    }
    prevEmbers = st.wallet.embers;

    // Simulate 4 seconds of active daytime life-sim (villager pathing, schedules, 4Hz miasma erosion, 1Hz economy)
    timedStep(240);

    // Ring Dusk Bell -> Dusk -> Night -> fight until Dawn
    engine.dispatch({ type: 'RING_DUSK_BELL' });
    timedStep(60);
    engine.dispatch({ type: 'RING_DUSK_BELL' });

    let nightGuard = 0;
    while (st.phase !== 'dawn_summary' && nightGuard < 9000) {
      timedStep(30);
      nightGuard += 30;
    }
    expect(st.phase, `${archetype} day ${d} reached dawn_summary`).toBe('dawn_summary');

    if (st.wallet.embers > prevEmbers) {
      totalEmbersGained += st.wallet.embers - prevEmbers;
    }
    prevEmbers = st.wallet.embers;
    if (d === 4) {
      day4EmbersEarned = totalEmbersGained;
    }

    maxVillagers = Math.max(maxVillagers, st.villagers.size);
    assertInvariants(engine, maxVillagers);

    // Zero leaked villager reservations at Sunrise!
    const reservations = (st.world as WorldState).reservations;
    if (reservations) {
      expect(reservations.getActiveCount(), `${archetype} day ${d} zero leaked reservations at Dawn`).toBe(0);
    }

    // Advance cleanly to next morning
    expect(engine.dispatch({ type: 'DISMISS_DAWN_SUMMARY' }).ok).toBe(true);
  }

  let shrinesCleansed = 0;
  for (const sh of st.shrines.values()) {
    if (sh.cleansed) shrinesCleansed++;
  }

  return {
    archetype,
    daysCompleted: days,
    nightsSurvived: st.totalNightsSurvived,
    finalEmbers: st.wallet.embers,
    day4EmbersEarned,
    finalReclaimedPct: Number(st.reclaimedPct.toFixed(2)),
    finalTier: st.reclamationTier,
    shrinesCleansed,
    finalVillagers: st.villagers.size,
    finalBuildings: st.buildings.size,
    finalCoziness: Number(st.cozinessScore.toFixed(1)),
    avgTickMs: Number((totalStepMs / Math.max(1, totalTicks)).toFixed(4)),
    totalTicks,
  };
}

describe('Wave 3 4-Archetype Monte Carlo Balance & Performance Soak (20 Days)', () => {
  it('soaks Cozy Farmer, Lantern Expander, Town Mayor, and Minimalist cleanly within <= 2.5ms/tick', () => {
    const archetypes: readonly BotArchetype[] = [
      'cozy_farmer',
      'lantern_expander',
      'town_mayor',
      'minimalist',
    ];

    const results: SoakMetrics[] = [];
    for (const arch of archetypes) {
      const m = runArchetypeSoak(arch, 20);
      results.push(m);
      console.log(
        `[soak ${m.archetype}] days=${m.daysCompleted} survived=${m.nightsSurvived}/${m.daysCompleted} embers=${m.finalEmbers} day4Gain=${m.day4EmbersEarned} reclaimed=${m.finalReclaimedPct}% T${m.finalTier} shrines=${m.shrinesCleansed} villagers=${m.finalVillagers} builds=${m.finalBuildings} cozy=${m.finalCoziness} avgTick=${m.avgTickMs}ms (${m.totalTicks} ticks)`,
      );

      // Hard universal performance & health gates
      expect(m.daysCompleted).toBe(20);
      expect(m.avgTickMs).toBeLessThanOrEqual(2.5);
    }

    const farmer = results.find((r) => r.archetype === 'cozy_farmer')!;
    const expander = results.find((r) => r.archetype === 'lantern_expander')!;
    const mayor = results.find((r) => r.archetype === 'town_mayor')!;

    // Economy, combat survival, and progression assertions
    expect(farmer.day4EmbersEarned).toBeGreaterThan(0);
    expect(farmer.finalEmbers).toBeGreaterThan(20);
    expect(farmer.nightsSurvived).toBeGreaterThanOrEqual(16);
    expect(expander.nightsSurvived).toBeGreaterThanOrEqual(16);
    expect(expander.finalReclaimedPct).toBeGreaterThan(35);
    expect(expander.finalTier).toBeGreaterThanOrEqual(2);
    expect(expander.finalBuildings).toBeGreaterThan(4);
    expect(mayor.nightsSurvived).toBeGreaterThanOrEqual(16);
    expect(mayor.finalVillagers).toBeGreaterThanOrEqual(2);
    expect(mayor.finalCoziness).toBeGreaterThan(30);
  }, 60_000);
});
