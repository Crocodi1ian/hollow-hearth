import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '../src/content/index.ts';
import {
  TRAIT_AROMA_SOURCE,
  TRAIT_BIRD_HABITAT,
  TRAIT_FLAMMABLE,
  TRAIT_FOOD_OFFERING,
  TRAIT_WARMTH,
  TRAIT_WIND_CHIME,
} from '../src/core/spatialHash.ts';
import {
  createRev5Engine,
  douseFire,
  igniteBrushfire,
  stepChemistry1Hz,
  stepChemistry2Hz,
  stepWildlife10Hz,
  type SimulationEngine,
  type VillagerEntity,
} from '../src/sim/index.ts';
import { stepFarmingDaily } from '../src/sim/systems/farmingSystem.ts';
import { stepPets } from '../src/sim/systems/petSystem.ts';
import { isThunderstormAllowed, stepWeather2Hz } from '../src/sim/systems/weatherSystem.ts';
import {
  ICE_FREEZE_THRESHOLD,
  ICE_MELT_THRESHOLD,
  MOVE_COST_IMPASSABLE,
  MOVE_COST_NORMAL,
  TerrainId,
  TILE_FLAG_FROZEN_ICE,
  TILE_FLAG_TILLED,
} from '../src/world/types.ts';

function makeRev5Engine(seed = 'REV5-CHEM-TEST', mapSize: 64 | 80 = 64): SimulationEngine {
  const engine = createRev5Engine({
    seed,
    mapSize,
    difficulty: 'standard_hearth',
    peacefulMode: false,
    startPreset: 'quick_hamlet',
  });
  engine.state.paused = false;
  engine.state.day = 3;
  // Generous test pantry for exercising sandbox/building/offerings smoothly
  engine.state.wallet.timber = 200;
  engine.state.wallet.stone = 200;
  engine.state.wallet.embers = 300;
  engine.state.wallet.cinder_pumpkin = 10;
  engine.state.wallet.wisp_berry = 10;
  engine.state.wallet.cinder_apple = 10;
  engine.state.seeds.cinder_pumpkin = 10;
  engine.state.seeds.cinder_apple = 10;
  return engine;
}

/** Finds a clear, reclaimed, dry, flat buildable tile near the Cabin plateau. */
function findClearDryTile(
  engine: SimulationEngine,
  minDist = 5,
  maxDist = 14,
  footprintW = 1,
  footprintH = 1,
): { tx: number; ty: number } {
  const { state } = engine;
  const grid = state.world.grid;
  const cx = state.world.cabinAnchor.tx + 1;
  const cy = state.world.cabinAnchor.ty + 1;

  for (let r = minDist; r <= maxDist; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.hypot(dx, dy) < minDist || Math.hypot(dx, dy) > r) continue;
        const tx = cx + dx;
        const ty = cy + dy;
        let ok = true;
        for (let fy = 0; fy < footprintH && ok; fy++) {
          for (let fx = 0; fx < footprintW; fx++) {
            const px = tx + fx;
            const py = ty + fy;
            if (px < 7 || py < 7 || px >= grid.width - 7 || py >= grid.height - 7) {
              ok = false;
              break;
            }
            const idx = py * grid.width + px;
            if (
              !state.world.isWalkableTerrain(px, py) ||
              grid.waterDepth[idx] > 0.02 ||
              grid.terrainId[idx] === TerrainId.FRESHWATER_STREAM ||
              grid.terrainId[idx] === TerrainId.FRESHWATER_POND ||
              grid.slope[idx] > 0.35 ||
              grid.buildingAt[idx] !== 0 ||
              grid.obstacleAt[idx] !== 0 ||
              grid.cropAt[idx] !== 0 ||
              grid.shrineAt[idx] !== 0 ||
              grid.cavePortalAt[idx] !== 0 ||
              grid.islandMiasma[idx] >= 0.35
            ) {
              ok = false;
              break;
            }
            // Keep clear of freshwater so fire tests don't auto-douse on adjacent stream
            for (let oy = -1; oy <= 1 && ok; oy++) {
              for (let ox = -1; ox <= 1; ox++) {
                const nIdx = (py + oy) * grid.width + (px + ox);
                if (grid.waterDepth[nIdx] > 0.02) {
                  ok = false;
                  break;
                }
              }
            }
          }
        }
        if (ok) return { tx, ty };
      }
    }
  }
  throw new Error('Failed to locate clear dry tile in test world');
}

describe('Rev 5.0 Systemic Chemistry, Sandbox Agency & Wildlife Ecology', () => {
  it('simulates wildfires, downwind spread along windX/Z, organic rain/Pip/player extinguishing, Cozy home immunity, and Ash +40% crop growth', () => {
    const engine = makeRev5Engine('WILDFIRE-ASH-TEST');
    const { state, bus } = engine;
    const grid = state.world.grid;
    const chem = state.chemistry;

    const spot = findClearDryTile(engine, 6, 13);
    const idx = state.world.tileIndex(spot.tx, spot.ty);

    // 1. Wildfire sparks sandbox gate blocks natural lightning ignition when false
    grid.wetness[idx] = 0.05;
    engine.dispatch({ type: 'SET_SANDBOX_RULES', patch: { wildfireSparks: false } });
    expect(igniteBrushfire(state, bus, spot.tx, spot.ty, 'lightning')).toBe(false);
    expect(chem.activeFireCount).toBe(0);

    // Re-enable sparks: natural lightning ignites dry brush & emits chemistry:fireIgnited
    engine.dispatch({ type: 'SET_SANDBOX_RULES', patch: { wildfireSparks: true } });
    const ignitedEvents: Array<{ tx: number; ty: number }> = [];
    bus.on('chemistry:fireIgnited', (ev) => ignitedEvents.push({ tx: ev.tx, ty: ev.ty }));

    expect(igniteBrushfire(state, bus, spot.tx, spot.ty, 'lightning')).toBe(true);
    expect(chem.fire[idx]).toBeGreaterThan(0);
    expect(chem.activeFireCount).toBe(1);
    expect(ignitedEvents.length).toBe(1);

    // 2. Anisotropic downwind spread along strong Eastward wind (+X)
    state.weather.windAngle = 0;
    state.weather.windSpeed = 0.95;
    state.weather.windX = 0.95;
    state.weather.windZ = 0;
    state.weather.rainIntensity = 0;
    // Dry out surrounding meadow patch for spread observation
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 5; dx++) {
        const nx = spot.tx + dx;
        const ny = spot.ty + dy;
        if (state.world.inBounds(nx, ny)) {
          grid.wetness[ny * grid.width + nx] = 0.02;
        }
      }
    }
    for (let s = 0; s < 30; s++) {
      // Keep origin stoked briefly so downwind spread manifests clearly
      if (s < 12 && chem.fire[idx] > 0) chem.fire[idx] = 200;
      stepChemistry2Hz(state, DEFAULT_CONTENT, bus, engine.spatialHash, 0.5);
    }
    expect(ignitedEvents.length).toBeGreaterThan(1);
    const avgSpreadDx =
      ignitedEvents.slice(1).reduce((acc, e) => acc + (e.tx - spot.tx), 0) /
      Math.max(1, ignitedEvents.length - 1);
    expect(avgSpreadDx).toBeGreaterThanOrEqual(0);

    // 3. Player DOUSE_FIRE extinguishes flames & deposits Ash-Enriched Soil (+40% fertility)
    const extinguishedEvents: Array<{ by: string }> = [];
    bus.on('chemistry:fireExtinguished', (ev) => extinguishedEvents.push({ by: ev.by }));

    const douseRes = engine.dispatch({ type: 'DOUSE_FIRE', tx: spot.tx, ty: spot.ty });
    expect(douseRes.ok).toBe(true);
    expect(chem.fire[idx]).toBe(0);
    expect(chem.ash[idx]).toBeCloseTo(1.0, 2);
    expect(chem.fertility[idx]).toBeGreaterThanOrEqual(1.1);
    expect(extinguishedEvents.some((e) => e.by === 'player')).toBe(true);

    // 4. Rain extinguishing: ignite another dry spot and turn on Autumn Drizzle
    const spot2 = findClearDryTile(engine, 7, 15);
    const idx2 = state.world.tileIndex(spot2.tx, spot2.ty);
    grid.wetness[idx2] = 0.05;
    expect(igniteBrushfire(state, bus, spot2.tx, spot2.ty, 'test')).toBe(true);
    engine.dispatch({ type: 'SET_WEATHER_OVERRIDE', weatherId: 'autumn_drizzle' });
    for (let s = 0; s < 16; s++) {
      stepChemistry2Hz(state, DEFAULT_CONTENT, bus, engine.spatialHash, 0.5);
    }
    expect(chem.fire[idx2]).toBe(0);
    expect(chem.ash[idx2]).toBeGreaterThan(0.8);
    expect(extinguishedEvents.some((e) => e.by === 'rain')).toBe(true);
    engine.dispatch({ type: 'SET_WEATHER_OVERRIDE', weatherId: 'golden_autumn' });

    // 5. Pip the Toad autonomously bounds over & extinguishes nearby brushfire!
    const pip = state.pets.get('pip_toad')!;
    pip.adopted = true;
    pip.layer = 0;
    pip.x = spot2.tx + 2.0;
    pip.y = spot2.ty + 0.5;
    pip.perkCooldown = 0;
    grid.wetness[idx2] = 0.05;
    expect(igniteBrushfire(state, bus, spot2.tx, spot2.ty, 'test')).toBe(true);
    for (let t = 0; t < 120; t++) {
      stepPets(state, DEFAULT_CONTENT, bus, engine.spatialHash, 1 / 60);
      if (chem.fire[idx2] === 0) break;
    }
    expect(chem.fire[idx2]).toBe(0);
    expect(extinguishedEvents.some((e) => e.by === 'pip')).toBe(true);

    // 6. Cozy Safety: Cabin Hearth & Shrines are 100% fireproof; cozyFireSafeHomes protects cottages;
    // when off, cottage becomes BatteredRuin (NEVER deleted!)
    const cabin = state.buildings.get(state.cabinBuildingId)!;
    expect(igniteBrushfire(state, bus, cabin.tx, cabin.ty, 'test')).toBe(false);

    const cottage = Array.from(state.buildings.values()).find((b) => b.defId === 'cozy_cottage')!;
    expect(state.sandboxRules.cozyFireSafeHomes).toBe(true);
    expect(igniteBrushfire(state, bus, cottage.tx, cottage.ty, 'test')).toBe(false);

    engine.dispatch({ type: 'SET_SANDBOX_RULES', patch: { cozyFireSafeHomes: false } });
    const cotIdx = state.world.tileIndex(cottage.tx, cottage.ty);
    grid.wetness[cotIdx] = 0.02;
    expect(igniteBrushfire(state, bus, cottage.tx, cottage.ty, 'test')).toBe(true);
    cottage.hp = 4;
    stepChemistry2Hz(state, DEFAULT_CONTENT, bus, engine.spatialHash, 0.5);
    expect(cottage.ruined).toBe(true);
    expect(state.buildings.has(cottage.id)).toBe(true); // NEVER deleted!
    douseFire(state, bus, cottage.tx, cottage.ty, 'player');

    // 7. Ash-Enriched Soil grants +40% crop growth speed over identical baseline loam!
    const plotAsh = findClearDryTile(engine, 6, 14);
    const plotCtrl = { tx: plotAsh.tx + 1, ty: plotAsh.ty };
    const ashIdx = state.world.tileIndex(plotAsh.tx, plotAsh.ty);
    const ctrlIdx = state.world.tileIndex(plotCtrl.tx, plotCtrl.ty);
    grid.islandMiasma[ctrlIdx] = 0;
    grid.buildingAt[ctrlIdx] = 0;
    grid.obstacleAt[ctrlIdx] = 0;
    grid.cropAt[ctrlIdx] = 0;
    grid.biomeIndex[ctrlIdx] = grid.biomeIndex[ashIdx];
    grid.elevation[ctrlIdx] = grid.elevation[ashIdx];

    // Till & plant identical Cinder Pumpkins on both plots
    state.world.setTileFlag(plotAsh.tx, plotAsh.ty, TILE_FLAG_TILLED, true);
    state.world.setTileFlag(plotCtrl.tx, plotCtrl.ty, TILE_FLAG_TILLED, true);
    const p1 = engine.dispatch({ type: 'TEND_TILE', tx: plotAsh.tx, ty: plotAsh.ty, seedId: 'cinder_pumpkin' });
    const p2 = engine.dispatch({ type: 'TEND_TILE', tx: plotCtrl.tx, ty: plotCtrl.ty, seedId: 'cinder_pumpkin' });
    expect(p1.ok).toBe(true);
    expect(p2.ok).toBe(true);

    chem.ash[ashIdx] = 1.0;
    chem.fertility[ashIdx] = 1.15;
    chem.ash[ctrlIdx] = 0;
    chem.fertility[ctrlIdx] = 0.75;

    stepFarmingDaily(state, DEFAULT_CONTENT, bus);
    const cropAsh = state.crops.get(p1.entityId!)!;
    const cropCtrl = state.crops.get(p2.entityId!)!;
    expect(cropAsh.growth).toBeCloseTo(cropCtrl.growth * 1.4, 2);
  });

  it('freezes shallow streams into walkable Ice Bridges during Moonlit Frost and safely nudges standing entities to dry shore on melt', () => {
    const engine = makeRev5Engine('ICE-BRIDGE-NUDGE');
    const { state, bus } = engine;
    const grid = state.world.grid;
    const chem = state.chemistry;

    // Sculpt a clear shallow pond in a flat meadow so we have a guaranteed freshwater tile surrounded by dry land
    const pondSpot = findClearDryTile(engine, 7, 13);
    const sculptRes = engine.dispatch({
      type: 'TERRAFORM_TILE',
      tool: 'sculpt_water',
      tx: pondSpot.tx,
      ty: pondSpot.ty,
    });
    expect(sculptRes.ok).toBe(true);

    const pIdx = state.world.tileIndex(pondSpot.tx, pondSpot.ty);
    expect(grid.waterDepth[pIdx]).toBeGreaterThan(0);
    expect(grid.waterDepth[pIdx]).toBeLessThanOrEqual(0.85);
    expect(grid.moveCost[pIdx]).toBe(MOVE_COST_IMPASSABLE);
    expect(state.world.isWalkableOnLayer(pondSpot.tx, pondSpot.ty, 0)).toBe(false);

    // Trigger Moonlit Frost -> stream/pond accumulates ice and locks TILE_FLAG_FROZEN_ICE
    const iceEvents: Array<{ tx: number; ty: number; frozen: boolean }> = [];
    bus.on('chemistry:iceChanged', (ev) => iceEvents.push(ev));

    engine.dispatch({ type: 'SET_WEATHER_OVERRIDE', weatherId: 'moonlit_frost' });
    // Ensure temperature at pond is chilly
    grid.temperature[pIdx] = -1.0;
    for (let s = 0; s < 30; s++) {
      stepWeather2Hz(state, DEFAULT_CONTENT, bus, 0.5);
      grid.temperature[pIdx] = -1.0;
      stepChemistry2Hz(state, DEFAULT_CONTENT, bus, engine.spatialHash, 0.5);
      if ((chem.iceMask[pIdx] & TILE_FLAG_FROZEN_ICE) !== 0) break;
    }

    expect(chem.ice[pIdx]).toBeGreaterThanOrEqual(ICE_FREEZE_THRESHOLD);
    expect((chem.iceMask[pIdx] & TILE_FLAG_FROZEN_ICE) !== 0).toBe(true);
    expect(grid.moveCost[pIdx]).toBe(MOVE_COST_NORMAL);
    expect(state.world.isWalkableOnLayer(pondSpot.tx, pondSpot.ty, 0)).toBe(true);
    expect(chem.frozenTileCount).toBeGreaterThanOrEqual(1);
    expect(iceEvents.some((e) => e.tx === pondSpot.tx && e.ty === pondSpot.ty && e.frozen)).toBe(true);

    // Place a Villager, an Adopted Pet, and an Autumn Deer right on top of the frozen ice tile
    const villager: VillagerEntity = Array.from(state.villagers.values())[0]!;
    villager.layer = 0;
    villager.indoors = false;
    villager.x = pondSpot.tx + 0.5;
    villager.y = pondSpot.ty + 0.5;

    const bramble = state.pets.get('bramble_cat')!;
    bramble.adopted = true;
    bramble.layer = 0;
    bramble.x = pondSpot.tx + 0.5;
    bramble.y = pondSpot.ty + 0.5;

    const deer = Array.from(state.wildlife.values()).find((w) => w.kind === 'autumn_deer')!;
    deer.layer = 0;
    deer.x = pondSpot.tx + 0.5;
    deer.y = pondSpot.ty + 0.5;

    // Warm Dawn melts the ice -> clears flag, restores impassable water cost, AND nudges all 3 entities to dry walkable shore!
    engine.dispatch({ type: 'SET_WEATHER_OVERRIDE', weatherId: 'golden_autumn' });
    for (let s = 0; s < 30; s++) {
      stepWeather2Hz(state, DEFAULT_CONTENT, bus, 0.5);
      stepChemistry2Hz(state, DEFAULT_CONTENT, bus, engine.spatialHash, 0.5);
      if ((chem.iceMask[pIdx] & TILE_FLAG_FROZEN_ICE) === 0) break;
    }

    expect(chem.ice[pIdx]).toBeLessThanOrEqual(ICE_MELT_THRESHOLD);
    expect((chem.iceMask[pIdx] & TILE_FLAG_FROZEN_ICE) === 0).toBe(true);
    expect(grid.moveCost[pIdx]).toBe(MOVE_COST_IMPASSABLE);
    expect(iceEvents.some((e) => e.tx === pondSpot.tx && e.ty === pondSpot.ty && !e.frozen)).toBe(true);

    // Verify ZERO stranding for villager, pet, and deer!
    for (const ent of [villager, bramble, deer]) {
      const etx = Math.floor(ent.x);
      const ety = Math.floor(ent.y);
      const eIdx = state.world.tileIndex(etx, ety);
      expect(etx === pondSpot.tx && ety === pondSpot.ty).toBe(false);
      expect(grid.waterDepth[eIdx]).toBeLessThanOrEqual(0.05);
      expect(state.world.isWalkableTerrain(etx, ety)).toBe(true);
    }
  });

  it('advects downwind Bakery/Bonfire aroma 10+ tiles, enriches alluvial valleys in rain, chimes Wind Chimes with windSpeed, and sprouts windborne volunteer flora', () => {
    const engine = makeRev5Engine('AROMA-ALLUVIAL-SPORES');
    const { state, bus } = engine;
    const grid = state.world.grid;
    const chem = state.chemistry;

    // 1. Place Hearth Bonfire & Wind Chime Post
    const bfSpot = findClearDryTile(engine, 6, 12, 2, 2);
    expect(
      engine.dispatch({ type: 'PLACE_BUILDING', defId: 'hearth_bonfire', tx: bfSpot.tx, ty: bfSpot.ty })
        .ok,
    ).toBe(true);

    const chimeSpot = findClearDryTile(engine, 6, 12, 1, 1);
    expect(
      engine.dispatch({
        type: 'PLACE_BUILDING',
        defId: 'wind_chime_post',
        tx: chimeSpot.tx,
        ty: chimeSpot.ty,
      }).ok,
    ).toBe(true);

    // Strong eastward wind -> aroma advects 10+ tiles East (+X) and wind chimes sing!
    const chimeEvents: Array<{ windSpeed: number }> = [];
    bus.on('chemistry:windChime', (ev) => chimeEvents.push({ windSpeed: ev.windSpeed }));

    state.weather.windAngle = 0;
    state.weather.windSpeed = 0.85;
    state.weather.windX = 0.85;
    state.weather.windZ = 0;

    for (let s = 0; s < 32; s++) {
      state.tick += 30;
      stepChemistry2Hz(state, DEFAULT_CONTENT, bus, engine.spatialHash, 0.5);
    }

    const downwindX = Math.min(grid.width - 2, bfSpot.tx + 11);
    const downwindIdx = state.world.tileIndex(downwindX, bfSpot.ty + 1);
    const upwindX = Math.max(1, bfSpot.tx - 6);
    const upwindIdx = state.world.tileIndex(upwindX, bfSpot.ty + 1);
    expect(chem.aroma[downwindIdx]).toBeGreaterThan(0.18);
    expect(chem.aroma[downwindIdx]).toBeGreaterThan(chem.aroma[upwindIdx] * 3);
    expect(chem.sound[state.world.tileIndex(chimeSpot.tx, chimeSpot.ty)]).toBeGreaterThan(0.8);
    expect(chimeEvents.length).toBeGreaterThanOrEqual(1);

    // 2. Alluvial rain wash enriches valley floor (flowAccum >= 18, slope < 0.28)
    const valleySpot = findClearDryTile(engine, 7, 14);
    const vIdx = state.world.tileIndex(valleySpot.tx, valleySpot.ty);
    grid.terrainId[vIdx] = TerrainId.PUMPKIN_LOAM;
    grid.flowAccum[vIdx] = 40;
    grid.slope[vIdx] = 0.12;
    chem.fertility[vIdx] = 0.9;
    state.weather.rainIntensity = 0.8;
    for (let i = 0; i < 60; i++) {
      stepChemistry1Hz(state, DEFAULT_CONTENT, bus, engine.spatialHash);
    }
    expect(chem.fertility[vIdx]).toBeGreaterThan(0.95);

    // 3. Windborne volunteer flora sprouts downwind from ripe Cinder Pumpkin during Leaf Gale
    const sproutEvents: Array<{ kind: string; layer: number }> = [];
    bus.on('chemistry:volunteerSprouted', (ev) => sproutEvents.push({ kind: ev.kind, layer: ev.layer }));

    const parentSpot = findClearDryTile(engine, 5, 11);
    state.world.setTileFlag(parentSpot.tx, parentSpot.ty, TILE_FLAG_TILLED, true);
    const plantRes = engine.dispatch({
      type: 'TEND_TILE',
      tx: parentSpot.tx,
      ty: parentSpot.ty,
      seedId: 'cinder_pumpkin',
    });
    expect(plantRes.ok).toBe(true);
    const parentCrop = state.crops.get(plantRes.entityId!)!;
    parentCrop.growth = DEFAULT_CONTENT.crops.get('cinder_pumpkin').growthDays;

    // Make downwind corridor reclaimed, fertile, and damp so volunteer sprouts reliably
    for (let dx = 4; dx <= 10; dx++) {
      const lx = parentSpot.tx + dx;
      const ly = parentSpot.ty;
      if (state.world.inBounds(lx, ly)) {
        const lIdx = state.world.tileIndex(lx, ly);
        grid.islandMiasma[lIdx] = 0;
        grid.wetness[lIdx] = 0.5;
        chem.fertility[lIdx] = 1.0;
      }
    }
    state.weather.windSpeed = 0.9;
    state.weather.windX = 0.9;
    state.weather.windZ = 0;
    for (let i = 0; i < 60 && sproutEvents.length === 0; i++) {
      stepChemistry1Hz(state, DEFAULT_CONTENT, bus, engine.spatialHash);
    }
    expect(sproutEvents.length).toBeGreaterThanOrEqual(1);
  });

  it('supports all 5 terraform brushes with guardrails, all 5 new props (incl. Stone Stepping Ford on water), and creativeFreeBuild + SandboxRules', () => {
    const engine = makeRev5Engine('SANDBOX-PROPS-TERRAFORM');
    const { state, bus } = engine;
    const grid = state.world.grid;

    // 1. Terraforming safety guardrails reject outer moat & Cabin Hearth
    const moatRes = engine.dispatch({ type: 'TERRAFORM_TILE', tool: 'raise_hill', tx: 2, ty: 2 });
    expect(moatRes.ok).toBe(false);
    expect(moatRes.reason).toBe('out_of_bounds');

    const cabinRes = engine.dispatch({
      type: 'TERRAFORM_TILE',
      tool: 'lower_basin',
      tx: state.world.cabinAnchor.tx,
      ty: state.world.cabinAnchor.ty,
    });
    expect(cabinRes.ok).toBe(false);
    expect(cabinRes.reason).toBe('protected_landmark');

    // 2. All 5 terraform brushes succeed cleanly on open land and emit sandbox:terraformed + bump versions
    const terraformEvents: string[] = [];
    bus.on('sandbox:terraformed', (ev) => terraformEvents.push(ev.tool));

    const hillSpot = findClearDryTile(engine, 7, 13);
    const hIdx = state.world.tileIndex(hillSpot.tx, hillSpot.ty);
    const elevBefore = grid.elevation[hIdx];
    const terrVerBefore = grid.terrainVersion;

    expect(
      engine.dispatch({ type: 'TERRAFORM_TILE', tool: 'raise_hill', tx: hillSpot.tx, ty: hillSpot.ty }).ok,
    ).toBe(true);
    expect(grid.elevation[hIdx]).toBeGreaterThan(elevBefore);
    expect(grid.terrainVersion).toBeGreaterThan(terrVerBefore);

    expect(
      engine.dispatch({ type: 'TERRAFORM_TILE', tool: 'lower_basin', tx: hillSpot.tx, ty: hillSpot.ty }).ok,
    ).toBe(true);
    expect(
      engine.dispatch({ type: 'TERRAFORM_TILE', tool: 'soften_terrace', tx: hillSpot.tx, ty: hillSpot.ty }).ok,
    ).toBe(true);

    const waterVerBefore = grid.waterVersion;
    const pondSpot = findClearDryTile(engine, 7, 14);
    expect(
      engine.dispatch({ type: 'TERRAFORM_TILE', tool: 'sculpt_water', tx: pondSpot.tx, ty: pondSpot.ty }).ok,
    ).toBe(true);
    expect(grid.waterVersion).toBeGreaterThan(waterVerBefore);

    const groveSpot = findClearDryTile(engine, 6, 13);
    expect(
      engine.dispatch({
        type: 'TERRAFORM_TILE',
        tool: 'plant_grove',
        tx: groveSpot.tx,
        ty: groveSpot.ty,
        groveKind: 'autumn_maple',
      }).ok,
    ).toBe(true);
    expect(grid.obstacleAt[state.world.tileIndex(groveSpot.tx, groveSpot.ty)]).not.toBe(0);
    expect(terraformEvents).toEqual([
      'raise_hill',
      'lower_basin',
      'soften_terrace',
      'sculpt_water',
      'plant_grove',
    ]);

    // 3. Place Stone Stepping Ford right on the newly sculpted shallow pond water!
    const fordRes = engine.dispatch({
      type: 'PLACE_BUILDING',
      defId: 'stone_stepping_ford',
      tx: pondSpot.tx,
      ty: pondSpot.ty,
    });
    expect(fordRes.ok).toBe(true);
    expect(grid.moveCost[state.world.tileIndex(pondSpot.tx, pondSpot.ty)]).toBe(1);

    // 4. SandboxRules: creativeFreeBuild enables zero-cost tier-unlocked instant placement & free seeds
    state.wallet.timber = 0;
    state.wallet.stone = 0;
    state.wallet.embers = 0;
    state.reclamationTier = 0;
    engine.dispatch({
      type: 'SET_SANDBOX_RULES',
      patch: {
        creativeFreeBuild: true,
        frontierMode: 'cozy_peaceful',
        weatherIntensity: 'calm',
        timeFlow: 'frozen_day',
      },
    });
    expect(state.peacefulMode).toBe(true);
    expect(isThunderstormAllowed(state)).toBe(false);

    // Frozen day clock stays still during daytime ticks
    const hourBefore = state.clockHour;
    engine.stepFixed(60);
    expect(state.clockHour).toBe(hourBefore);

    // Place tier-1 wishing_lantern_arch + autumn_birdhouse + hearth_bonfire + wind_chime_post at 0 cost, instant build!
    const archSpot = findClearDryTile(engine, 6, 13, 2, 1);
    const archRes = engine.dispatch({
      type: 'PLACE_BUILDING',
      defId: 'wishing_lantern_arch',
      tx: archSpot.tx,
      ty: archSpot.ty,
    });
    expect(archRes.ok).toBe(true);
    expect(state.buildings.get(archRes.entityId!)!.constructionProgress).toBe(1);

    const bhSpot = findClearDryTile(engine, 6, 13, 1, 1);
    expect(
      engine.dispatch({ type: 'PLACE_BUILDING', defId: 'autumn_birdhouse', tx: bhSpot.tx, ty: bhSpot.ty })
        .ok,
    ).toBe(true);
    expect(state.wildlifeTrust.island_crow).toBeGreaterThanOrEqual(6);

    const freeSeedRes = engine.dispatch({ type: 'BUY_SEED', cropId: 'moonbloom', count: 3 });
    expect(freeSeedRes.ok).toBe(true);
    expect(state.seeds.moonbloom).toBe(3);

    // 5. Verify Firefly Pollination bonus (+25%) near Autumn Birdhouse
    const cropSpot = { tx: bhSpot.tx + 1, ty: bhSpot.ty };
    const cIdx = state.world.tileIndex(cropSpot.tx, cropSpot.ty);
    grid.islandMiasma[cIdx] = 0;
    grid.buildingAt[cIdx] = 0;
    grid.obstacleAt[cIdx] = 0;
    grid.cropAt[cIdx] = 0;
    state.world.setTileFlag(cropSpot.tx, cropSpot.ty, TILE_FLAG_TILLED, true);
    const pollPlant = engine.dispatch({
      type: 'TEND_TILE',
      tx: cropSpot.tx,
      ty: cropSpot.ty,
      seedId: 'cinder_pumpkin',
    });
    expect(pollPlant.ok).toBe(true);
    const pollCrop = state.crops.get(pollPlant.entityId!)!;
    stepFarmingDaily(state, DEFAULT_CONTENT, bus);
    expect(pollCrop.growth).toBeGreaterThan(1.2);
  });

  it('simulates wild_fox bonfire curling, wildlife offerings & taming, crow trinket drops, deer fertility, TraitMask queries, and bitwise deterministic replay', () => {
    const engine = makeRev5Engine('FOX-TAMING-REPLAY');
    const { state, bus } = engine;

    // 1. 7th wildlife guild wild_fox is populated at Tick 0
    const foxes = Array.from(state.wildlife.values()).filter((w) => w.kind === 'wild_fox');
    expect(foxes.length).toBeGreaterThanOrEqual(4);

    // 2. Place Hearth Bonfire, Autumn Birdhouse, Wind Chime Post & Wildlife Offering -> verify TraitMask queries!
    const bfSpot = findClearDryTile(engine, 6, 12, 2, 2);
    expect(
      engine.dispatch({ type: 'PLACE_BUILDING', defId: 'hearth_bonfire', tx: bfSpot.tx, ty: bfSpot.ty }).ok,
    ).toBe(true);
    const chimeSpot = findClearDryTile(engine, 6, 12, 1, 1);
    expect(
      engine.dispatch({ type: 'PLACE_BUILDING', defId: 'wind_chime_post', tx: chimeSpot.tx, ty: chimeSpot.ty })
        .ok,
    ).toBe(true);
    const bhSpot = findClearDryTile(engine, 6, 12, 1, 1);
    expect(
      engine.dispatch({ type: 'PLACE_BUILDING', defId: 'autumn_birdhouse', tx: bhSpot.tx, ty: bhSpot.ty }).ok,
    ).toBe(true);
    const offerSpot = findClearDryTile(engine, 6, 12, 1, 1);
    const offerRes = engine.dispatch({
      type: 'LEAVE_WILDLIFE_OFFERING',
      tx: offerSpot.tx,
      ty: offerSpot.ty,
      resourceId: 'wisp_berry',
    });
    expect(offerRes.ok).toBe(true);

    engine.stepFixed(1);
    const out = new Int32Array(64);
    expect(
      engine.spatialHash.queryByTrait(bfSpot.tx + 1, bfSpot.ty + 1, 3, TRAIT_WARMTH | TRAIT_AROMA_SOURCE, out, 0),
    ).toBeGreaterThanOrEqual(1);
    expect(
      engine.spatialHash.queryByTrait(chimeSpot.tx + 0.5, chimeSpot.ty + 0.5, 3, TRAIT_WIND_CHIME, out, 0),
    ).toBeGreaterThanOrEqual(1);
    expect(
      engine.spatialHash.queryByTrait(bhSpot.tx + 0.5, bhSpot.ty + 0.5, 3, TRAIT_BIRD_HABITAT, out, 0),
    ).toBeGreaterThanOrEqual(1);
    expect(
      engine.spatialHash.queryByTrait(offerSpot.tx + 0.5, offerSpot.ty + 0.5, 3, TRAIT_FOOD_OFFERING, out, 0),
    ).toBeGreaterThanOrEqual(1);
    expect(
      engine.spatialHash.queryByTrait(32, 32, 30, TRAIT_FLAMMABLE, out, 0),
    ).toBeGreaterThanOrEqual(1);

    // 3. Wild fox forages the offering -> raises wild_fox trust + emits wildlife:befriended -> curls beside Bonfire at Dusk!
    const befriended: Array<{ wildlifeId: string; trust: number }> = [];
    bus.on('wildlife:befriended', (ev) => befriended.push({ wildlifeId: ev.wildlifeId, trust: ev.trust }));

    const fox = foxes[0]!;
    fox.x = offerSpot.tx + 1.8;
    fox.y = offerSpot.ty + 0.5;
    fox.stateTimer = 0;

    for (let i = 0; i < 60; i++) {
      stepWildlife10Hz(state, DEFAULT_CONTENT, bus, 0.1, -1);
      if (state.wildlifeTrust.wild_fox >= 15) break;
    }
    expect(state.wildlifeTrust.wild_fox).toBeGreaterThanOrEqual(15);
    expect(fox.tameLevel).toBeGreaterThanOrEqual(1);
    expect(befriended.some((b) => b.wildlifeId === 'wild_fox')).toBe(true);

    // At Dusk with trust >= 40, fox trots beside Hearth Bonfire and curls warmly!
    state.wildlifeTrust.wild_fox = 45;
    state.wildlifeOfferings.length = 0;
    state.clockHour = 18.2;
    fox.x = bfSpot.tx + 2.8;
    fox.y = bfSpot.ty + 1.0;
    for (let i = 0; i < 40; i++) {
      stepWildlife10Hz(state, DEFAULT_CONTENT, bus, 0.1, -1);
      if (fox.state === 'curled') break;
    }
    expect(fox.state).toBe('curled');
    expect(fox.curledByFire).toBe(true);

    // 4. Befriended Island Crows drop Witchstone / Ember trinkets near Autumn Birdhouse!
    const trinkets: Array<{ resourceId: string; amount: number }> = [];
    bus.on('wildlife:trinketDropped', (ev) =>
      trinkets.push({ resourceId: ev.resourceId, amount: ev.amount }),
    );
    state.wildlifeTrust.island_crow = 60;
    state.clockHour = 11.0;
    const crow = Array.from(state.wildlife.values()).find((w) => w.kind === 'island_crow')!;
    crow.x = bhSpot.tx + 0.5;
    crow.y = bhSpot.ty + 0.5;
    crow.state = 'perch';
    for (let i = 0; i < 180 && trinkets.length === 0; i++) {
      stepWildlife10Hz(state, DEFAULT_CONTENT, bus, 0.1, -1);
    }
    expect(trinkets.length).toBeGreaterThanOrEqual(1);

    // 5. Befriended Autumn Deer enriches loam/orchard fertility!
    const deer = Array.from(state.wildlife.values()).find((w) => w.kind === 'autumn_deer')!;
    const fertileSpot = findClearDryTile(engine, 7, 14);
    const fIdx = state.world.tileIndex(fertileSpot.tx, fertileSpot.ty);
    state.world.grid.terrainId[fIdx] = TerrainId.ORCHARD_FLOOR;
    state.chemistry.fertility[fIdx] = 0.8;
    state.wildlifeTrust.autumn_deer = 45;
    deer.tameLevel = 1;
    deer.state = 'graze';
    deer.x = fertileSpot.tx + 0.5;
    deer.y = fertileSpot.ty + 0.5;
    stepWildlife10Hz(state, DEFAULT_CONTENT, bus, 0.1, -1);
    expect(state.chemistry.fertility[fIdx]).toBeGreaterThan(0.9);

    // 6. Bitwise deterministic replay across identical Rev 5.0 sessions + < 1.5 ms/tick parallel-CI perf budget
    const runSession = (): { hash: number; msPerTick: number } => {
      const eng = makeRev5Engine('REV5-DETERMINISTIC-REPLAY', 80);
      const tSpot = findClearDryTile(eng, 7, 13, 2, 2);
      eng.enqueueCommand({ type: 'PLACE_BUILDING', defId: 'hearth_bonfire', tx: tSpot.tx, ty: tSpot.ty }, 5);
      eng.enqueueCommand({ type: 'TERRAFORM_TILE', tool: 'sculpt_water', tx: tSpot.tx + 4, ty: tSpot.ty }, 15);
      eng.enqueueCommand({ type: 'SET_WEATHER_OVERRIDE', weatherId: 'moonlit_frost' }, 30);
      eng.enqueueCommand(
        { type: 'LEAVE_WILDLIFE_OFFERING', tx: tSpot.tx + 2, ty: tSpot.ty + 2, resourceId: 'wisp_berry' },
        45,
      );
      eng.enqueueCommand({ type: 'SET_SANDBOX_RULES', patch: { weatherIntensity: 'dramatic' } }, 60);

      const t0 = performance.now();
      eng.stepFixed(600);
      const msPerTick = (performance.now() - t0) / 600;
      return { hash: eng.getChecksum(), msPerTick };
    };

    const runA = runSession();
    const runB = runSession();
    expect(runA.hash).toBe(runB.hash);
    console.info(
      `[chemistry-sandbox] 600-tick 80x80 replay: runA=${runA.msPerTick.toFixed(4)} ms/tick, runB=${runB.msPerTick.toFixed(4)} ms/tick`,
    );
    expect(
      runA.msPerTick,
      `600-tick replay exceeded parallel-CI budget: ${runA.msPerTick.toFixed(4)} ms/tick`,
    ).toBeLessThan(1.5);
  });
});
