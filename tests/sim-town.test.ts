import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '../src/content/index.ts';
import { SimulationEventBus } from '../src/core/events.ts';
import {
  createFlatTestWorld,
  createInitialSimState,
  type SimState,
} from '../src/sim/state.ts';
import {
  placeBuilding,
  repairBuilding,
  salvageBuilding,
  setTowerTargeting,
  stepBuildingAutoRepair,
  upgradeBuilding,
} from '../src/sim/systems/buildingSystem.ts';
import {
  canAfford,
  craftRecipe,
  creditResources,
  recomputeCoziness,
  spendResources,
  stepEconomy1Hz,
  stokeHearth,
  upgradeCabin,
  useCraftedItem,
} from '../src/sim/systems/economySystem.ts';
import {
  buySeed,
  clearObstacle,
  stepFarmingDaily,
  tendTile,
} from '../src/sim/systems/farmingSystem.ts';
import {
  computeOnboardingPointer,
  restartOnboarding,
  skipOnboarding,
  stepOnboarding,
} from '../src/sim/systems/onboardingSystem.ts';
import { petCompanion } from '../src/sim/systems/petSystem.ts';
import {
  cleanseShrine,
  lightGrandLighthouse,
  stepProgression1Hz,
  useShrineBlessing,
} from '../src/sim/systems/progressionSystem.ts';
import {
  computeMoonModifierForDay,
  createTownSystems,
  dismissDawnSummary,
  onDayStart,
  resolveDawn,
  ringDuskBell,
  stepTime,
} from '../src/sim/systems/timeSystem.ts';
import { assignVillagerJob, spawnVillagerFromArchetype } from '../src/sim/systems/villagerSystem.ts';
import {
  DIRTY_FOG,
  DIRTY_TERRAIN,
  MOVE_COST_NORMAL,
  MOVE_COST_PATH,
  MOVE_COST_ROUGH,
  MOVE_COST_WALL_BREACH,
  TILE_FLAG_PATH,
  TILE_FLAG_TILLED,
} from '../src/world/types.ts';

function makeTestContext(options?: {
  seed?: string;
  peacefulMode?: boolean;
  startPreset?: 'lone_cabin' | 'quick_hamlet';
}): { state: SimState; bus: SimulationEventBus } {
  const world = createFlatTestWorld(64, 64, options?.seed ?? 'TOWN-TEST');
  const state = createInitialSimState(world, DEFAULT_CONTENT, {
    seed: options?.seed ?? 'TOWN-TEST',
    mapSize: 64,
    difficulty: 'standard_hearth',
    peacefulMode: options?.peacefulMode ?? false,
    startPreset: options?.startPreset ?? 'lone_cabin',
  });
  state.paused = false;
  const bus = new SimulationEventBus();
  return { state, bus };
}

describe('Wave 2 Cozy Town Systems (Time, Farming, Building, Economy, Onboarding, Progression)', () => {
  it('exports the complete Worker B SimSystemBundle slice via createTownSystems()', () => {
    const bundle = createTownSystems();
    expect(Object.keys(bundle).length).toBe(41);
    expect(typeof bundle.stepTime).toBe('function');
    expect(typeof bundle.resolveDawn).toBe('function');
    expect(typeof bundle.lightGrandLighthouse).toBe('function');
  });

  it('drives 24h clock transitions, Lantern Bell, Peaceful mode skip, Moon calendar, and Dawn recovery', () => {
    const { state, bus } = makeTestContext();
    state.clockHour = 6.0;

    // Day advances smoothly toward 17:30 Dusk
    expect(stepTime(state, DEFAULT_CONTENT, bus, 120)).toBe('none');
    expect(state.clockHour).toBeGreaterThan(11);
    expect(stepTime(state, DEFAULT_CONTENT, bus, 130)).toBe('to_dusk');
    expect(state.clockHour).toBe(17.5);

    // Dusk Bell transitions Day -> Dusk cleanly
    state.phase = 'day';
    state.clockHour = 9.0;
    const bellRes = ringDuskBell(state, DEFAULT_CONTENT, bus);
    expect(bellRes.ok).toBe(true);
    expect(state.phase).toBe('dusk');
    expect(state.clockHour).toBe(17.5);

    // Standard Dusk transitions -> 'to_night'
    expect(stepTime(state, DEFAULT_CONTENT, bus, state.duskDurationSeconds + 1)).toBe('to_night');

    // Peaceful Mode skips standard Dusk straight to 'to_dawn' (and second Dusk Bell leaves orchestration to SimulationEngine)
    state.peacefulMode = true;
    state.phase = 'dusk';
    state.clockHour = 17.5;
    state.phaseElapsed = 0;
    expect(ringDuskBell(state, DEFAULT_CONTENT, bus).ok).toBe(true);
    expect(state.phase).toBe('dusk'); // Does not bypass SimulationEngine with direct resolveDawn
    expect(stepTime(state, DEFAULT_CONTENT, bus, 0.05)).toBe('to_dawn');

    // Voluntary Coastal Raid in Peaceful Mode MUST NOT abort while waveQueue or enemies are active,
    // and stepTime MUST NOT mutate nightStats.elapsed (owned by combatSystem)
    state.phase = 'night';
    state.clockHour = 19.5;
    state.phaseElapsed = 0;
    state.nightStats.elapsed = 0;
    state.waveQueue.push({ delay: 2, enemyDefId: 'fog_wisp', sectorIdx: 0, spawnTileIdx: 10 });
    expect(stepTime(state, DEFAULT_CONTENT, bus, 0.5)).toBe('none');
    expect(state.nightStats.elapsed).toBe(0);
    state.waveQueue.length = 0;
    expect(stepTime(state, DEFAULT_CONTENT, bus, 0.6)).toBe('to_dawn');

    // Moon Modifier calendar across standard, Harvest Moon, Sea-Squall, Blood Moon, Festival, Peaceful
    expect(computeMoonModifierForDay(1, false, false, 0)).toBe('none');
    expect(computeMoonModifierForDay(5, false, false, 1)).toBe('harvest_moon');
    expect(computeMoonModifierForDay(9, false, false, 2)).toBe('sea_squall');
    expect(computeMoonModifierForDay(10, false, false, 2)).toBe('blood_moon');
    expect(computeMoonModifierForDay(3, false, true, 1)).toBe('all_hallows');
    expect(computeMoonModifierForDay(10, true, false, 3)).toBe('peaceful_autumn');

    // Zero-punishment Snuffed Hearth recovery ("A Chilly Morning") + Sea-Fog clearance + drop rescue
    // Also verify resolveDawn emits 'dawn:resolved' WITHOUT duplicate 'phase:changed' (owned by SimulationEngine)
    state.peacefulMode = false;
    const cabin = state.buildings.get(state.cabinBuildingId)!;
    cabin.hp = 0;
    cabin.ruined = true;
    state.cabinWarmth = 5;
    state.world.grid.seaFogCurr.fill(0.8);
    state.drops.set(999, {
      id: 999,
      x: 32,
      y: 32,
      embers: 14,
      timber: 3,
      stone: 2,
      witchstone: 1,
      age: 1,
    });
    const embersBefore = state.wallet.embers;
    let phaseChangedCount = 0;
    const unsubPhase = bus.on('phase:changed', () => {
      phaseChangedCount++;
    });
    const summary = resolveDawn(state, DEFAULT_CONTENT, bus, false);
    unsubPhase();
    expect(phaseChangedCount).toBe(0);
    expect(summary.survived).toBe(false);
    expect(state.phase).toBe('dawn_summary');
    expect(cabin.ruined).toBe(false);
    expect(cabin.hp).toBeGreaterThanOrEqual(Math.ceil(cabin.maxHp * 0.5));
    expect(state.cabinWarmth).toBeGreaterThanOrEqual(30);
    expect(state.world.grid.seaFogCurr[0]).toBe(0);
    expect(state.wallet.embers).toBeGreaterThanOrEqual(embersBefore + 14);
    expect(state.wallet.witchstone).toBeGreaterThanOrEqual(1);

    // Dismissing Dawn Summary advances day cleanly and runs onDayStart
    const dismissRes = dismissDawnSummary(state, DEFAULT_CONTENT, bus);
    expect(dismissRes.ok).toBe(true);
    expect(state.day).toBe(2);
    expect(state.phase).toBe('day');
    expect(state.lastDawnSummary).toBeNull();
    onDayStart(state, DEFAULT_CONTENT, bus);
    expect(state.day).toBe(2); // Idempotent
  });

  it('supports 0-energy farming across all 6 crops, Pumpkin Hollow +25% growth, Cinder Apple perennial regrowth, and typed doubled harvest', () => {
    const { state, bus } = makeTestContext();
    const cx = Math.floor(state.world.grid.width / 2);
    const cy = Math.floor(state.world.grid.height / 2);

    const harvestedEvents: Array<{ cropId: string; doubled: boolean; embers: number }> = [];
    bus.on('crop:harvested', (ev) => harvestedEvents.push(ev));

    // Starter plot 0 has a ripe watered Cinder Pumpkin -> immediate 2x harvest!
    const starterPlot = state.world.starterPlots[0];
    const hRes = tendTile(state, DEFAULT_CONTENT, bus, starterPlot.tx, starterPlot.ty);
    expect(hRes.ok).toBe(true);
    expect(harvestedEvents.length).toBe(1);
    expect(harvestedEvents[0].cropId).toBe('cinder_pumpkin');
    expect(harvestedEvents[0].doubled).toBe(true);
    expect(harvestedEvents[0].embers).toBe(16);

    // Buy seeds for all remaining crops and verify till -> plant -> water -> grow -> harvest
    state.wallet.embers = 500;
    expect(buySeed(state, DEFAULT_CONTENT, bus, 'moonbloom', 2).ok).toBe(true);
    expect(buySeed(state, DEFAULT_CONTENT, bus, 'cinder_apple', 1).ok).toBe(true);
    expect(buySeed(state, DEFAULT_CONTENT, bus, 'salt_lavender', 1).ok).toBe(true);

    // Mark tile (cx + 2, cy + 3) as Pumpkin Patch Hollow (biomeIndex = 2) for +25% growth speed
    const hollowTx = cx + 2;
    const hollowTy = cy + 3;
    const pineTx = cx + 3;
    const pineTy = cy + 3;
    state.world.grid.biomeIndex[state.world.tileIndex(hollowTx, hollowTy)] = 2;

    expect(tendTile(state, DEFAULT_CONTENT, bus, hollowTx, hollowTy).ok).toBe(true); // till
    expect(tendTile(state, DEFAULT_CONTENT, bus, hollowTx, hollowTy, 'moonbloom').ok).toBe(true); // plant
    expect(tendTile(state, DEFAULT_CONTENT, bus, hollowTx, hollowTy).ok).toBe(true); // water

    expect(tendTile(state, DEFAULT_CONTENT, bus, pineTx, pineTy).ok).toBe(true); // till
    expect(tendTile(state, DEFAULT_CONTENT, bus, pineTx, pineTy, 'moonbloom').ok).toBe(true); // plant

    // Plant perennial Cinder Apple & coastal Salt Lavender
    const appleTx = cx + 4;
    const appleTy = cy + 3;
    const lavTx = cx + 5;
    const lavTy = cy + 3;
    expect(tendTile(state, DEFAULT_CONTENT, bus, appleTx, appleTy).ok).toBe(true);
    expect(tendTile(state, DEFAULT_CONTENT, bus, appleTx, appleTy, 'cinder_apple').ok).toBe(true);
    expect(tendTile(state, DEFAULT_CONTENT, bus, lavTx, lavTy).ok).toBe(true);
    expect(tendTile(state, DEFAULT_CONTENT, bus, lavTx, lavTy, 'salt_lavender').ok).toBe(true);

    // Day 1 overnight growth
    stepFarmingDaily(state, DEFAULT_CONTENT, bus);
    const hollowCrop = state.crops.get(state.world.grid.cropAt[state.world.tileIndex(hollowTx, hollowTy)])!;
    const pineCrop = state.crops.get(state.world.grid.cropAt[state.world.tileIndex(pineTx, pineTy)])!;
    expect(hollowCrop.growth).toBeCloseTo(1.25, 4);
    expect(pineCrop.growth).toBeCloseTo(1.0, 4);

    // Water hollow Moonbloom again on Day 2 to preserve wateredBonus!
    expect(tendTile(state, DEFAULT_CONTENT, bus, hollowTx, hollowTy).ok).toBe(true);

    // Day 2 overnight growth: Cinder Apple & Salt Lavender mature!
    const maturedDay2 = stepFarmingDaily(state, DEFAULT_CONTENT, bus);
    expect(maturedDay2).toBeGreaterThanOrEqual(2);

    // Water hollow Moonbloom on Day 3 before final overnight maturation
    expect(tendTile(state, DEFAULT_CONTENT, bus, hollowTx, hollowTy).ok).toBe(true);

    // Harvest Salt Lavender -> yields sea_salt specialty bonus
    expect(tendTile(state, DEFAULT_CONTENT, bus, lavTx, lavTy).ok).toBe(true);
    expect(state.wallet.sea_salt).toBeGreaterThanOrEqual(1);

    // Harvest perennial Cinder Apple -> stays rooted & regrows in 2 days!
    const appleId = state.world.grid.cropAt[state.world.tileIndex(appleTx, appleTy)];
    expect(tendTile(state, DEFAULT_CONTENT, bus, appleTx, appleTy).ok).toBe(true);
    expect(state.crops.has(appleId)).toBe(true);
    expect(state.crops.get(appleId)!.perennialCooldown).toBe(2);

    stepFarmingDaily(state, DEFAULT_CONTENT, bus);
    stepFarmingDaily(state, DEFAULT_CONTENT, bus);
    expect(state.crops.get(appleId)!.growth).toBeGreaterThanOrEqual(2);
    expect(state.crops.get(appleId)!.perennialCooldown).toBe(0);
    expect(tendTile(state, DEFAULT_CONTENT, bus, appleTx, appleTy).ok).toBe(true);
    expect(state.wallet.cinder_apple).toBeGreaterThanOrEqual(2);

    // Harvest watered Moonbloom -> doubled + spectral_dust bonus!
    expect(tendTile(state, DEFAULT_CONTENT, bus, hollowTx, hollowTy).ok).toBe(true);
    expect(state.wallet.spectral_dust).toBeGreaterThanOrEqual(2);

    // Clearing obstacles restores moveCost & drops materials
    const obs = Array.from(state.obstacles.values())[0];
    const obsIdx = state.world.tileIndex(obs.tx, obs.ty);
    const hp = obs.hp;
    for (let i = 0; i < hp; i++) {
      expect(clearObstacle(state, DEFAULT_CONTENT, bus, obs.tx, obs.ty).ok).toBe(true);
    }
    expect(state.world.grid.obstacleAt[obsIdx]).toBe(0);
    expect(state.world.grid.moveCost[obsIdx]).toBe(MOVE_COST_NORMAL);
  });

  it('enforces Safe Haven + 3.5-tile Beacon daisy-chain, cobble_path flag, walkable bramble_snare, Tinker 2x build & discounted auto-repair, upgrades, and 75% salvage', () => {
    const { state, bus } = makeTestContext();
    const cx = Math.floor(state.world.grid.width / 2);
    const cy = Math.floor(state.world.grid.height / 2);
    state.reclamationTier = 2;
    state.wallet.timber = 300;
    state.wallet.stone = 300;
    state.wallet.embers = 500;
    state.wallet.witchstone = 20;

    // 1. Reject normal building in fog, allow Hearth Beacon within 3.5 tiles of Safe Haven edge, reject far fog
    expect(placeBuilding(state, DEFAULT_CONTENT, bus, 'candle_turret', cx + 13, cy + 2).reason).toBe('in_fog');
    expect(placeBuilding(state, DEFAULT_CONTENT, bus, 'hearth_beacon', cx + 19, cy + 2).reason).toBe('too_far_from_haven');
    state.lightsDirty = false;
    state.wardFieldDirty = false;
    const beaconRes = placeBuilding(state, DEFAULT_CONTENT, bus, 'hearth_beacon', cx + 13, cy + 2);
    expect(beaconRes.ok).toBe(true);
    expect(state.lightsDirty).toBe(true);
    expect(state.wardFieldDirty).toBe(true);

    // 2. cobble_path writes TILE_FLAG_PATH + moveCost=1 WITHOUT occupying buildingAt[]
    const pathTx = cx + 3;
    const pathTy = cy + 2;
    const pathIdx = state.world.tileIndex(pathTx, pathTy);
    const bCountBefore = state.buildings.size;
    expect(placeBuilding(state, DEFAULT_CONTENT, bus, 'cobble_path', pathTx, pathTy).ok).toBe(true);
    expect((state.world.grid.tileFlags[pathIdx] & TILE_FLAG_PATH) !== 0).toBe(true);
    expect(state.world.grid.moveCost[pathIdx]).toBe(MOVE_COST_PATH);
    expect(state.world.grid.buildingAt[pathIdx]).toBe(0);
    expect(state.buildings.size).toBe(bCountBefore);

    // 3. bramble_snare stays walkable with moveCost=3 (NOT 24!)
    const snareTx = cx + 4;
    const snareTy = cy + 2;
    const snareIdx = state.world.tileIndex(snareTx, snareTy);
    const snareRes = placeBuilding(state, DEFAULT_CONTENT, bus, 'bramble_snare', snareTx, snareTy);
    expect(snareRes.ok).toBe(true);
    expect(state.world.grid.moveCost[snareIdx]).toBe(MOVE_COST_ROUGH);
    expect(state.world.grid.buildingAt[snareIdx]).toBe(snareRes.entityId);

    // 4. Construction progress + Tinker 2x acceleration (clear of starter pine at cx+5, cy-3)
    const shedRes = placeBuilding(state, DEFAULT_CONTENT, bus, 'tinkers_shed', cx + 6, cy - 3);
    expect(shedRes.ok).toBe(true);
    const shed = state.buildings.get(shedRes.entityId!)!;
    expect(shed.constructionProgress).toBeLessThan(1);
    const p0 = shed.constructionProgress;
    stepBuildingAutoRepair(state, DEFAULT_CONTENT, bus, 1.0);
    const gainNoTinker = shed.constructionProgress - p0;

    const gideon = spawnVillagerFromArchetype(state, DEFAULT_CONTENT, bus, 'gideon_cog', 'ferry', cx + 5, cy - 2)!;
    expect(assignVillagerJob(state, DEFAULT_CONTENT, bus, gideon.id, 'tinker_carpenter', shed.id).ok).toBe(true);
    const p1 = shed.constructionProgress;
    stepBuildingAutoRepair(state, DEFAULT_CONTENT, bus, 1.0);
    const gainWithTinker = shed.constructionProgress - p1;
    expect(gainWithTinker).toBeCloseTo(gainNoTinker * 2, 3);

    // 5. Dawn Tinker auto-repair of BatteredRuin at 50% cost, further -25% with Gideon 3-Heart perk
    const turretRes = placeBuilding(state, DEFAULT_CONTENT, bus, 'candle_turret', cx + 3, cy - 2);
    expect(turretRes.ok).toBe(true);
    const turret = state.buildings.get(turretRes.entityId!)!;
    turret.hp = 0;
    turret.ruined = true;

    const timberBeforeBase = state.wallet.timber;
    const stoneBeforeBase = state.wallet.stone;
    const dawn1 = resolveDawn(state, DEFAULT_CONTENT, bus, true);
    expect(dawn1.buildingsRepaired).toBe(1);
    expect(turret.ruined).toBe(false);
    expect(turret.hp).toBe(turret.maxHp);
    const spentBaseTimber = timberBeforeBase - state.wallet.timber;
    const spentBaseStone = stoneBeforeBase - state.wallet.stone;
    expect(spentBaseTimber).toBe(3); // 50% of 6
    expect(spentBaseStone).toBe(2); // 50% of 4

    // Unlock Gideon's 3-Heart perk (swift_mending: -25% material cost) and ruin a Cottage (12 timber, 4 stone)
    dismissDawnSummary(state, DEFAULT_CONTENT, bus);
    gideon.playerFriendship = 320;
    gideon.perkUnlocked = true;
    const cotRes = placeBuilding(state, DEFAULT_CONTENT, bus, 'cozy_cottage', cx - 5, cy + 1);
    expect(cotRes.ok).toBe(true);
    const cottage = state.buildings.get(cotRes.entityId!)!;
    cottage.hp = 0;
    cottage.ruined = true;

    const timberBeforeGideon = state.wallet.timber;
    const dawn2 = resolveDawn(state, DEFAULT_CONTENT, bus, true);
    expect(dawn2.buildingsRepaired).toBe(1);
    expect(cottage.ruined).toBe(false);
    // 12 * 0.5 * 0.75 = 4.5 -> 5 timber (vs 6 without Gideon)
    expect(timberBeforeGideon - state.wallet.timber).toBe(5);
    dismissDawnSummary(state, DEFAULT_CONTENT, bus);

    // Manual player repair is FREE
    turret.hp = 10;
    turret.ruined = true;
    const timberBeforeManual = state.wallet.timber;
    expect(repairBuilding(state, DEFAULT_CONTENT, bus, turret.id).ok).toBe(true);
    expect(turret.ruined).toBe(false);
    expect(turret.hp).toBe(turret.maxHp);
    expect(state.wallet.timber).toBe(timberBeforeManual);

    // Targeting mode, T1->T2 upgrade, and 75% salvage (plus civic salvage rejection)
    expect(setTowerTargeting(state, bus, turret.id, 'fogborn').ok).toBe(true);
    expect(turret.targeting).toBe('fogborn');

    expect(upgradeBuilding(state, DEFAULT_CONTENT, bus, turret.id).ok).toBe(true);
    expect(turret.level).toBe(2);
    expect(upgradeBuilding(state, DEFAULT_CONTENT, bus, turret.id).reason).toBe('max_level');

    expect(salvageBuilding(state, DEFAULT_CONTENT, bus, state.cabinBuildingId).reason).toBe('cannot_salvage_civic');
    const timberBeforeSalvage = state.wallet.timber;
    expect(salvageBuilding(state, DEFAULT_CONTENT, bus, turret.id).ok).toBe(true);
    expect(state.buildings.has(turret.id)).toBe(false);
    // 75% of base 6 (4) + 75% of upgrade 10 (7) = +11 timber
    expect(state.wallet.timber - timberBeforeSalvage).toBe(11);

    // Salvaging a workplace clears BOTH workplaceId AND jobId (no phantom worker outputs)
    expect(gideon.workplaceId).toBe(shed.id);
    expect(gideon.jobId).toBe('tinker_carpenter');
    expect(salvageBuilding(state, DEFAULT_CONTENT, bus, shed.id).ok).toBe(true);
    expect(gideon.workplaceId).toBeNull();
    expect(gideon.jobId).toBeNull();

    // Upgrading a ruined wall restores intact wall moveCost & marks flowFieldDirty
    const wallRes = placeBuilding(state, DEFAULT_CONTENT, bus, 'briar_wall', cx + 3, cy - 2);
    expect(wallRes.ok).toBe(true);
    const wall = state.buildings.get(wallRes.entityId!)!;
    wall.ruined = true;
    wall.hp = 0;
    state.world.updateMoveCostAt(wall.tx, wall.ty, MOVE_COST_NORMAL);
    state.flowFieldDirty = false;
    expect(upgradeBuilding(state, DEFAULT_CONTENT, bus, wall.id).ok).toBe(true);
    expect(wall.ruined).toBe(false);
    expect(state.world.grid.moveCost[state.world.tileIndex(wall.tx, wall.ty)]).toBe(MOVE_COST_WALL_BREACH);
    expect(state.flowFieldDirty).toBe(true);
  });

  it('handles wallet operations, Cabin T1->T4 upgrades, Hearth stoking, all 6 crafted recipes, and 0-5★ Town Coziness', () => {
    const { state, bus } = makeTestContext();
    const cx = Math.floor(state.world.grid.width / 2);
    const cy = Math.floor(state.world.grid.height / 2);

    // Wallet helpers
    creditResources(state.wallet, { timber: 500, stone: 500, embers: 1000, witchstone: 50 });
    expect(canAfford(state.wallet, { timber: 100, witchstone: 10 })).toBe(true);
    expect(spendResources(state.wallet, { timber: 10 })).toBe(true);

    // Stoke Hearth
    state.cabinWarmth = 40;
    expect(stokeHearth(state, DEFAULT_CONTENT, bus).ok).toBe(true);
    expect(state.cabinWarmth).toBe(65);
    stepEconomy1Hz(state, DEFAULT_CONTENT, bus);

    // Upgrade Cabin T1 -> T2 -> T3 -> T4 -> max_level
    for (let targetLvl = 2; targetLvl <= 4; targetLvl++) {
      expect(upgradeCabin(state, DEFAULT_CONTENT, bus).ok).toBe(true);
      expect(state.buildings.get(state.cabinBuildingId)!.level).toBe(targetLvl);
    }
    expect(upgradeCabin(state, DEFAULT_CONTENT, bus).reason).toBe('max_level');

    // Craft & consume all 6 recipes (placed clear of starter obstacles at +/-5, -3/+4)
    state.reclamationTier = 3;
    expect(placeBuilding(state, DEFAULT_CONTENT, bus, 'apothecary_hut', cx - 8, cy - 1).ok).toBe(true);
    expect(placeBuilding(state, DEFAULT_CONTENT, bus, 'lantern_workshop', cx + 4, cy - 6).ok).toBe(true);
    expect(placeBuilding(state, DEFAULT_CONTENT, bus, 'hearth_bakery', cx - 4, cy + 5).ok).toBe(true);
    const beaconRes = placeBuilding(state, DEFAULT_CONTENT, bus, 'hearth_beacon', cx + 6, cy);
    expect(beaconRes.ok).toBe(true);

    creditResources(state.wallet, {
      cinder_pumpkin: 10,
      wisp_berry: 10,
      bone_turnip: 10,
      moonbloom: 10,
      cinder_apple: 10,
      salt_lavender: 10,
    });

    const recipes = [
      'pumpkin_cider',
      'ghostberry_jam',
      'warding_incense',
      'hearth_oil',
      'ward_crystal',
      'harvest_feast',
    ] as const;
    for (const r of recipes) {
      expect(craftRecipe(state, DEFAULT_CONTENT, bus, r).ok).toBe(true);
      expect(state.wallet[r]).toBeGreaterThanOrEqual(1);
    }

    // Consume buffs
    expect(useCraftedItem(state, DEFAULT_CONTENT, bus, 'pumpkin_cider').ok).toBe(true);
    expect(state.buffs.ciderDaysLeft).toBeGreaterThanOrEqual(1);

    expect(useCraftedItem(state, DEFAULT_CONTENT, bus, 'warding_incense').ok).toBe(true);
    expect(state.buffs.incenseNightsLeft).toBeGreaterThanOrEqual(1);
    expect(state.buildings.get(beaconRes.entityId!)!.overbright).toBe(true);

    expect(useCraftedItem(state, DEFAULT_CONTENT, bus, 'hearth_oil').ok).toBe(true);
    expect(state.buffs.hearthOilNightsLeft).toBeGreaterThanOrEqual(2);

    expect(useCraftedItem(state, DEFAULT_CONTENT, bus, 'harvest_feast').ok).toBe(true);
    expect(state.buffs.festivalActiveTonight).toBe(true);
    expect(state.moonModifier).toBe('all_hallows');

    // Festive Square (4 banners near Bakery at cx-4, cy+5) boosts Town Coziness
    const baseCoziness = recomputeCoziness(state, DEFAULT_CONTENT);
    expect(state.cozinessScore).toBeGreaterThan(80);
    expect(typeof baseCoziness).toBe('number');
    for (let i = 0; i < 4; i++) {
      expect(placeBuilding(state, DEFAULT_CONTENT, bus, 'festival_banner', cx - 4 + i, cy + 7).ok).toBe(true);
    }
    const delta = recomputeCoziness(state, DEFAULT_CONTENT);
    expect(delta).toBeGreaterThanOrEqual(4 * 6 + 15);
    expect(state.cozinessStars).toBeGreaterThanOrEqual(2);
  });

  it('tracks out-of-order 6-step onboarding FSM, pointer coordinates, Skip, and Quick Hamlet', () => {
    const { state, bus } = makeTestContext();
    expect(state.onboarding.step).toBe('harvest_crop');

    const ptr1 = computeOnboardingPointer(state, DEFAULT_CONTENT);
    expect(ptr1?.labelKey).toBe('harvest_crop');

    // Pet Bramble OUT OF ORDER (before harvesting)
    expect(petCompanion(state, DEFAULT_CONTENT, bus, 'bramble_cat').ok).toBe(true);
    expect(state.onboarding.flags.pettedBramble).toBe(true);
    expect(state.onboarding.step).toBe('harvest_crop'); // Still awaits step 1

    // Now harvest starter pumpkin -> automatically skips step 2 straight to place_beacon!
    const plot = state.world.starterPlots[0];
    expect(tendTile(state, DEFAULT_CONTENT, bus, plot.tx, plot.ty).ok).toBe(true);
    expect(state.onboarding.step).toBe('place_beacon');
    expect(computeOnboardingPointer(state, DEFAULT_CONTENT)?.labelKey).toBe('place_beacon');

    // 1-click Skip & Restart
    expect(skipOnboarding(state, bus).ok).toBe(true);
    expect(state.onboarding.active).toBe(false);
    expect(state.onboarding.step).toBe('complete');
    expect(computeOnboardingPointer(state, DEFAULT_CONTENT)).toBeNull();

    expect(restartOnboarding(state, bus).ok).toBe(true);
    expect(state.onboarding.step).toBe('harvest_crop');
    stepOnboarding(state, bus);
    expect(state.onboarding.active).toBe(true);

    // Quick Start Hamlet starts with onboarding complete
    const hamlet = makeTestContext({ startPreset: 'quick_hamlet' }).state;
    expect(hamlet.onboarding.active).toBe(false);
    expect(hamlet.onboarding.step).toBe('complete');
  });

  it('progresses Reclamation Tiers 0-5, cleanses all 6 Shrines + Ferry Pier, grants daily blessings, and lights Grand Lighthouse WITHOUT double-charging (#13)', () => {
    const { state, bus } = makeTestContext();
    creditResources(state.wallet, { timber: 500, stone: 500, embers: 1000, witchstone: 50 });

    const sixShrines = [
      'hollow_hearth_stump',
      'sun_gourd_shrine',
      'forgotten_wishing_well',
      'ancient_runed_waystone',
      'cinder_press_arbor',
      'witchstone_bell_tower',
    ] as const;

    // Cannot light Grand Lighthouse before shrines & cape are reclaimed
    expect(lightGrandLighthouse(state, DEFAULT_CONTENT, bus).reason).toBe('lighthouse_requirements_unmet');

    // Make all shrines reachable from Safe Haven and cleanse each one (verifying DIRTY_TERRAIN | DIRTY_FOG)
    state.world.grid.chunkDirty.fill(0);
    for (const shId of sixShrines) {
      const sh = state.shrines.get(shId)!;
      state.world.grid.islandMiasma[state.world.tileIndex(sh.tx, sh.ty)] = 0;
      const res = cleanseShrine(state, DEFAULT_CONTENT, bus, shId);
      expect(res.ok).toBe(true);
      expect(sh.cleansed).toBe(true);
      const chIdx = Math.floor(sh.ty / 16) * state.world.grid.chunksX + Math.floor(sh.tx / 16);
      expect((state.world.grid.chunkDirty[chIdx] & (DIRTY_TERRAIN | DIRTY_FOG))).toBe(DIRTY_TERRAIN | DIRTY_FOG);
    }
    expect(state.villagers.size).toBe(6); // Rescued all 6 signature shrine islanders!

    // Daily Shrine Blessing works once/day and blocks repeat
    const timberBefore = state.wallet.timber;
    expect(useShrineBlessing(state, DEFAULT_CONTENT, bus, 'hollow_hearth_stump').ok).toBe(true);
    expect(state.wallet.timber).toBe(timberBefore + 8);
    expect(useShrineBlessing(state, DEFAULT_CONTENT, bus, 'hollow_hearth_stump').reason).toBe('already_done_today');

    // Old Ferry Pier activation restores ferry & rescues Fiona
    const pier = state.shrines.get('old_ferry_pier')!;
    state.world.grid.islandMiasma[state.world.tileIndex(pier.tx, pier.ty)] = 0;
    expect(cleanseShrine(state, DEFAULT_CONTENT, bus, 'old_ferry_pier').ok).toBe(true);
    expect(state.ferryPierRestored).toBe(true);
    expect(state.villagers.size).toBe(7);

    // Grand Harbor Lighthouse Cape: verify NO double-charge whether invoked via cleanseShrine or lightGrandLighthouse (#13)
    const cape = state.shrines.get('sunken_lighthouse_cape')!;
    // Also verify fogged cape tile rejects lighting
    state.world.grid.islandMiasma[state.world.tileIndex(cape.tx, cape.ty)] = 1;
    expect(lightGrandLighthouse(state, DEFAULT_CONTENT, bus).reason).toBe('lighthouse_requirements_unmet');

    state.world.grid.islandMiasma[state.world.tileIndex(cape.tx, cape.ty)] = 0;
    // Set exact wallet = single grand_lighthouse cost (80 timber, 80 stone, 200 embers, 12 witchstone)
    state.wallet.timber = 80;
    state.wallet.stone = 80;
    state.wallet.embers = 200;
    state.wallet.witchstone = 12;

    // Cleansing sunken_lighthouse_cape delegates cleanly to lightGrandLighthouse and charges ONCE
    state.world.grid.chunkDirty.fill(0);
    const lhRes = cleanseShrine(state, DEFAULT_CONTENT, bus, 'sunken_lighthouse_cape');
    expect(lhRes.ok).toBe(true);
    expect(state.lighthouseLit).toBe(true);
    expect(cape.cleansed).toBe(true);
    for (let i = 0; i < state.world.grid.chunkDirty.length; i++) {
      expect(state.world.grid.chunkDirty[i] & (DIRTY_TERRAIN | DIRTY_FOG)).toBe(DIRTY_TERRAIN | DIRTY_FOG);
    }
    expect(state.wallet.timber).toBe(0);
    expect(state.wallet.stone).toBe(0);
    expect(state.wallet.embers).toBe(0);
    expect(state.wallet.witchstone).toBe(0);
    expect(state.reclaimedPct).toBe(100);
    expect(state.reclamationTier).toBe(5);
    expect(state.trophyUnlocked).toBe(true);

    // Calling lightGrandLighthouse afterwards does NOT charge again
    expect(lightGrandLighthouse(state, DEFAULT_CONTENT, bus).reason).toBe('already_done_today');
    stepProgression1Hz(state, DEFAULT_CONTENT, bus);
    expect(state.reclamationTier).toBe(5);

    // Verify tilled plots check still clean
    expect((state.world.grid.tileFlags[state.world.tileIndex(state.world.starterPlots[0].tx, state.world.starterPlots[0].ty)] & TILE_FLAG_TILLED) !== 0).toBe(true);
  });
});
