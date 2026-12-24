import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '../src/content/index.ts';
import { SimulationEventBus } from '../src/core/events.ts';
import { AGENT_FLAG_ENEMY, AGENT_FLAG_VILLAGER, SpatialHashGrid } from '../src/core/spatialHash.ts';
import {
  createFlatTestWorld,
  createInitialSimState,
  type SimState,
} from '../src/sim/state.ts';
import { placeBuilding } from '../src/sim/systems/buildingSystem.ts';
import { creditResources, getPetScaledValue, getPetStars } from '../src/sim/systems/economySystem.ts';
import { tendTile } from '../src/sim/systems/farmingSystem.ts';
import {
  adoptPet,
  petCompanion,
  runDawnPetPerks,
  stepPets,
  treatCompanion,
} from '../src/sim/systems/petSystem.ts';
import { cleanseShrine } from '../src/sim/systems/progressionSystem.ts';
import {
  adjustVillagerBond,
  chatVillager,
  completeFavor,
  getBondTier,
  giftVillager,
  hasGoodCompanyAura,
  stepRelationships1Hz,
} from '../src/sim/systems/relationshipSystem.ts';
import { stepSchedules } from '../src/sim/systems/scheduleSystem.ts';
import { dismissDawnSummary, resolveDawn } from '../src/sim/systems/timeSystem.ts';
import {
  assignVillagerHome,
  assignVillagerJob,
  spawnVillagerFromArchetype,
  stepVillagers,
  tryEnqueueFerryVisitor,
  welcomeVisitor,
} from '../src/sim/systems/villagerSystem.ts';

function makeTown(startPreset: 'lone_cabin' | 'quick_hamlet' = 'lone_cabin'): {
  state: SimState;
  bus: SimulationEventBus;
  hash: SpatialHashGrid;
} {
  const world = createFlatTestWorld(64, 64, 'VILLAGER-PET-TEST');
  const state = createInitialSimState(world, DEFAULT_CONTENT, {
    seed: 'VILLAGER-PET-TEST',
    mapSize: 64,
    difficulty: 'standard_hearth',
    peacefulMode: false,
    startPreset,
  });
  state.paused = false;
  return { state, bus: new SimulationEventBus(), hash: new SpatialHashGrid() };
}

describe('Wave 2 Villagers, Jobs, Schedules, Relationships & Pets', () => {
  it('safely runs Quick Hamlet Pippa (workplaceId === null per #13) and executes all 8 job AIs cleanly', () => {
    const { state, bus } = makeTown('quick_hamlet');
    const cx = Math.floor(state.world.grid.width / 2);
    const cy = Math.floor(state.world.grid.height / 2);

    // Quick Hamlet spawns Barnaby (woodcutter) & Pippa (pumpkin_farmer with workplaceId === null!)
    const pippa = Array.from(state.villagers.values()).find((v) => v.archetypeId === 'pippa_gourd')!;
    expect(pippa.jobId).toBe('pumpkin_farmer');
    expect(pippa.workplaceId).toBeNull();

    // Stepping Pippa around starter plots harvests the ripe Cinder Pumpkin without throwing
    pippa.x = state.world.starterPlots[0].tx + 0.5;
    pippa.y = state.world.starterPlots[0].ty + 0.5;
    pippa.scheduleBlock = 'morning_shift';
    stepVillagers(state, DEFAULT_CONTENT, bus, 0.2, -1);
    expect(state.crops.size).toBe(0); // Pippa harvested the ripe starter crop!

    // Unlock Tier 2 & build workplaces for remaining jobs to verify all 8 job AIs
    state.reclamationTier = 3;
    creditResources(state.wallet, {
      timber: 500,
      stone: 500,
      embers: 1000,
      witchstone: 50,
      wisp_berry: 10,
    });

    const masonYard = placeBuilding(state, DEFAULT_CONTENT, bus, 'masons_yard', cx - 8, cy + 1).entityId!;
    const tinkerShed = placeBuilding(state, DEFAULT_CONTENT, bus, 'tinkers_shed', cx - 3, cy + 5).entityId!;
    const apothHut = placeBuilding(state, DEFAULT_CONTENT, bus, 'apothecary_hut', cx + 1, cy + 5).entityId!;
    const lanternShop = placeBuilding(state, DEFAULT_CONTENT, bus, 'lantern_workshop', cx + 4, cy + 6).entityId!;
    const watchpost = placeBuilding(state, DEFAULT_CONTENT, bus, 'watchpost', cx - 3, cy - 6).entityId!;
    const bakery = placeBuilding(state, DEFAULT_CONTENT, bus, 'hearth_bakery', cx + 4, cy - 6).entityId!;
    const tower1 = placeBuilding(state, DEFAULT_CONTENT, bus, 'candle_turret', cx + 7, cy - 2).entityId!;
    const tower2 = placeBuilding(state, DEFAULT_CONTENT, bus, 'candle_turret', cx - 7, cy - 2).entityId!;
    const beacon = Array.from(state.buildings.values()).find((b) => b.defId === 'hearth_beacon')!;
    beacon.overbright = false;

    const petra = spawnVillagerFromArchetype(state, DEFAULT_CONTENT, bus, 'petra_slate', 'shrine', cx - 5, cy + 4)!;
    const gideon = spawnVillagerFromArchetype(state, DEFAULT_CONTENT, bus, 'gideon_cog', 'ferry', cx - 2, cy + 5)!;
    const vesper = spawnVillagerFromArchetype(state, DEFAULT_CONTENT, bus, 'vesper_thorn', 'shrine', cx + 1, cy + 5)!;
    const maren = spawnVillagerFromArchetype(state, DEFAULT_CONTENT, bus, 'maren_wisp', 'shrine', beacon.tx + 0.5, beacon.ty + 0.5)!;
    const corvus = spawnVillagerFromArchetype(state, DEFAULT_CONTENT, bus, 'corvus_watch', 'ferry', cx - 5, cy - 4)!;
    const fiona = spawnVillagerFromArchetype(state, DEFAULT_CONTENT, bus, 'fiona_tide', 'shrine', cx - 4, cy - 4)!;
    const bram = spawnVillagerFromArchetype(state, DEFAULT_CONTENT, bus, 'bram_hearth', 'shrine', cx + 5, cy - 4)!;

    expect(assignVillagerJob(state, DEFAULT_CONTENT, bus, petra.id, 'stone_mason', masonYard).ok).toBe(true);
    expect(assignVillagerJob(state, DEFAULT_CONTENT, bus, gideon.id, 'tinker_carpenter', tinkerShed).ok).toBe(true);
    expect(assignVillagerJob(state, DEFAULT_CONTENT, bus, vesper.id, 'apothecary', apothHut).ok).toBe(true);
    expect(assignVillagerJob(state, DEFAULT_CONTENT, bus, maren.id, 'lanternsmith', lanternShop).ok).toBe(true);
    expect(assignVillagerJob(state, DEFAULT_CONTENT, bus, corvus.id, 'night_watch', watchpost).ok).toBe(true);
    expect(assignVillagerJob(state, DEFAULT_CONTENT, bus, fiona.id, 'night_watch', watchpost).ok).toBe(true);
    expect(assignVillagerJob(state, DEFAULT_CONTENT, bus, bram.id, 'baker_innkeeper', bakery).ok).toBe(true);

    // Job slot overflow rejection (Watchpost T1 has 2 slots)
    expect(assignVillagerJob(state, DEFAULT_CONTENT, bus, pippa.id, 'night_watch', watchpost).reason).toBe('no_workplace_slot');

    // Lanternsmith fuels Hearth Beacon to Overbright
    maren.scheduleBlock = 'morning_shift';
    stepVillagers(state, DEFAULT_CONTENT, bus, 0.2, -1);
    expect(beacon.overbright).toBe(true);

    // Apothecary cures Spooked neighbor AND brews Hearth Oil when ingredients exist
    bram.spookedTimer = 25;
    bram.mood = 'spooked';
    vesper.x = bram.x;
    vesper.y = bram.y;
    vesper.scheduleBlock = 'morning_shift';
    stepVillagers(state, DEFAULT_CONTENT, bus, 0.2, -1);
    expect(bram.spookedTimer).toBe(0);

    // Move Vesper back to Apothecary Hut to auto-brew Hearth Oil
    vesper.x = cx + 2;
    vesper.y = cy + 6;
    vesper.taskTimer = 0;
    const oilBefore = state.wallet.hearth_oil;
    stepVillagers(state, DEFAULT_CONTENT, bus, 0.2, -1);
    expect(state.wallet.hearth_oil).toBeGreaterThan(oilBefore);

    // Two Night Watch constables reserve distinct towers without hogging all reservations
    corvus.scheduleBlock = 'night_patrol';
    fiona.scheduleBlock = 'night_patrol';
    corvus.reservedKey = null;
    fiona.reservedKey = null;
    stepVillagers(state, DEFAULT_CONTENT, bus, 0.2, -1);
    expect(corvus.reservedKey).not.toBeNull();
    expect(fiona.reservedKey).not.toBeNull();
    expect(corvus.reservedKey).not.toBe(fiona.reservedKey);
    expect(state.buildings.has(tower1) && state.buildings.has(tower2)).toBe(true);

    // Zero-death Spooked civilian retreats indoors cleanly
    pippa.spookedTimer = 30;
    pippa.mood = 'spooked';
    const home = state.buildings.get(pippa.homeId!)!;
    pippa.x = home.tx + 1;
    pippa.y = home.ty + 1;
    stepVillagers(state, DEFAULT_CONTENT, bus, 0.2, -1);
    expect(pippa.indoors).toBe(true);
    expect(state.villagers.has(pippa.id)).toBe(true); // Never deleted!

    // Woodcutter chops nearby pine tree & Stone Mason quarries nearby boulder
    const barnaby = Array.from(state.villagers.values()).find((v) => v.archetypeId === 'barnaby_oak')!;
    const pineObs = Array.from(state.obstacles.values()).find((o) => o.kind === 'pine_tree')!;
    barnaby.x = pineObs.tx + 0.5;
    barnaby.y = pineObs.ty + 0.5;
    barnaby.scheduleBlock = 'morning_shift';
    barnaby.taskTimer = 0;
    const pineHpBefore = pineObs.hp;
    stepVillagers(state, DEFAULT_CONTENT, bus, 0.2, -1);
    expect(pineObs.hp).toBeLessThan(pineHpBefore);

    const stoneObs = Array.from(state.obstacles.values()).find((o) => o.kind === 'stone_boulder')!;
    petra.x = stoneObs.tx + 0.5;
    petra.y = stoneObs.ty + 0.5;
    petra.scheduleBlock = 'morning_shift';
    petra.taskTimer = 0;
    const stoneHpBefore = stoneObs.hp;
    stepVillagers(state, DEFAULT_CONTENT, bus, 0.2, -1);
    expect(stoneObs.hp).toBeLessThan(stoneHpBefore);

    // Baker boosts nearby villagers' warmth & social at Hearth Bakery
    bram.x = cx + 5.5;
    bram.y = cy - 5;
    bram.scheduleBlock = 'morning_shift';
    bram.taskTimer = 0;
    maren.x = bram.x + 1;
    maren.y = bram.y;
    maren.warmth = 70;
    maren.social = 70;
    stepVillagers(state, DEFAULT_CONTENT, bus, 0.2, -1);
    expect(maren.warmth).toBeGreaterThan(70);
    expect(maren.social).toBeGreaterThan(70);

    // Pending A* path dedup guard (#10) & pause-while-pending / water-walk guard:
    let requestCalls = 0;
    const origRequestPath = state.world.requestPath.bind(state.world);
    state.world.requestPath = (sx, sy, gx, gy) => {
      requestCalls++;
      return origRequestPath(sx, sy, gx, gy);
    };
    gideon.pendingPath = { id: 9999, status: 'pending', waypoints: [] };
    gideon.activePath = [];
    gideon.pathIndex = 0;
    gideon.x = cx - 8;
    gideon.y = cy - 8;
    gideon.taskTargetX = 1.5; // Ocean tile on outer border!
    gideon.taskTargetY = 1.5;
    gideon.scheduleBlock = 'morning_shift';
    stepVillagers(state, DEFAULT_CONTENT, bus, 0.2, gideon.id % 10);
    expect(requestCalls).toBe(0);
    expect(gideon.x).toBe(cx - 8); // Paused while awaiting pending A* path

    // Even with no pendingPath, direct movement NEVER steps onto unwalkable ocean tiles
    gideon.pendingPath = null;
    gideon.x = 5.1; // Right next to borderDist === 4 SHALLOW_WATER at x=4
    gideon.y = cy + 0.5;
    gideon.taskTargetX = 1.0;
    gideon.taskTargetY = cy + 0.5;
    stepVillagers(state, DEFAULT_CONTENT, bus, 0.5, -1);
    expect(state.world.isWalkableTerrain(Math.floor(gideon.x), Math.floor(gideon.y))).toBe(true);

    // Tinker manual build completion marks cozinessDirty, wardFieldDirty, and lightsDirty
    const bellRes = placeBuilding(state, DEFAULT_CONTENT, bus, 'salt_bell_ward', cx - 1, cy + 5);
    expect(bellRes.ok).toBe(true);
    const bell = state.buildings.get(bellRes.entityId!)!;
    bell.constructionProgress = 0.85;
    gideon.x = bell.tx + 0.5;
    gideon.y = bell.ty + 0.5;
    gideon.taskTimer = 0;
    gideon.reservedKey = null;
    state.cozinessDirty = false;
    state.wardFieldDirty = false;
    state.lightsDirty = false;
    stepVillagers(state, DEFAULT_CONTENT, bus, 0.1, -1);
    expect(bell.constructionProgress).toBe(1);
    expect(state.cozinessDirty).toBe(true);
    expect(state.wardFieldDirty).toBe(true);
    expect(state.lightsDirty).toBe(true);
  });

  it('queues Ferry newcomers at Dawn and welcomes them in 1 click when beds & Coziness allow', () => {
    const { state, bus } = makeTown();
    const cx = Math.floor(state.world.grid.width / 2);
    const cy = Math.floor(state.world.grid.height / 2);
    creditResources(state.wallet, { timber: 100, stone: 100, embers: 100 });
    state.reclamationTier = 2;
    state.ferryPierRestored = true;
    state.cozinessScore = 80;

    // Without beds, no newcomer queues
    expect(tryEnqueueFerryVisitor(state, DEFAULT_CONTENT, bus, false)).toBeNull();

    // Build a Crooked Cottage (2 beds) -> visitor queues and 1-click welcomeVisitor succeeds!
    const cotId = placeBuilding(state, DEFAULT_CONTENT, bus, 'cozy_cottage', cx + 4, cy).entityId!;
    const visitor = tryEnqueueFerryVisitor(state, DEFAULT_CONTENT, bus, false);
    expect(visitor).not.toBeNull();
    expect(state.pendingVisitors.length).toBe(1);

    const welcomeRes = welcomeVisitor(state, DEFAULT_CONTENT, bus, visitor!.id);
    expect(welcomeRes.ok).toBe(true);
    expect(state.pendingVisitors.length).toBe(0);
    expect(state.villagers.size).toBe(1);
    const joined = state.villagers.get(welcomeRes.entityId!)!;
    expect(joined.homeId).toBe(cotId);

    // Reassign home null & back cleanly
    expect(assignVillagerHome(state, DEFAULT_CONTENT, bus, joined.id, null).ok).toBe(true);
    expect(joined.homeId).toBeNull();
    expect(assignVillagerHome(state, DEFAULT_CONTENT, bus, joined.id, cotId).ok).toBe(true);
    expect(joined.homeId).toBe(cotId);
  });

  it('runs 6-block circadian schedules, Night Watch daytime sleep, 5 Mood tiers, and every-4th-day Lantern Nights', () => {
    const { state, bus } = makeTown();
    const cx = Math.floor(state.world.grid.width / 2);
    const cy = Math.floor(state.world.grid.height / 2);
    state.reclamationTier = 2;
    creditResources(state.wallet, { timber: 200, stone: 200, embers: 200 });

    const watchpost = placeBuilding(state, DEFAULT_CONTENT, bus, 'watchpost', cx - 3, cy - 6).entityId!;
    placeBuilding(state, DEFAULT_CONTENT, bus, 'hearth_bakery', cx + 4, cy - 6);
    const barnaby = spawnVillagerFromArchetype(state, DEFAULT_CONTENT, bus, 'barnaby_oak', 'shrine', cx, cy + 3)!;
    const corvus = spawnVillagerFromArchetype(state, DEFAULT_CONTENT, bus, 'corvus_watch', 'ferry', cx + 1, cy + 3)!;
    assignVillagerJob(state, DEFAULT_CONTENT, bus, corvus.id, 'night_watch', watchpost);

    // 09:00 AM: civilian on morning_shift, Night Watch on watch_sleep (07:00-13:00)!
    state.clockHour = 9.0;
    state.phase = 'day';
    stepSchedules(state, DEFAULT_CONTENT, bus);
    expect(barnaby.scheduleBlock).toBe('morning_shift');
    expect(corvus.scheduleBlock).toBe('watch_sleep');

    // 12:30 PM: civilian on midday_social
    state.clockHour = 12.5;
    stepSchedules(state, DEFAULT_CONTENT, bus);
    expect(barnaby.scheduleBlock).toBe('midday_social');

    // Night phase: civilian night_shelter, Night Watch night_patrol
    state.phase = 'night';
    state.clockHour = 21.0;
    stepSchedules(state, DEFAULT_CONTENT, bus);
    expect(barnaby.scheduleBlock).toBe('night_shelter');
    expect(corvus.scheduleBlock).toBe('night_patrol');

    // Mood tiers: Radiant, Tired, Spooked
    state.phase = 'day';
    state.clockHour = 10.0;
    barnaby.warmth = 95;
    barnaby.rest = 95;
    barnaby.social = 95;
    barnaby.spookedTimer = 0;
    stepSchedules(state, DEFAULT_CONTENT, bus);
    expect(barnaby.mood).toBe('radiant');

    barnaby.warmth = 30;
    barnaby.rest = 25;
    barnaby.social = 25;
    stepSchedules(state, DEFAULT_CONTENT, bus);
    expect(barnaby.mood).toBe('tired');

    barnaby.spookedTimer = 20;
    stepSchedules(state, DEFAULT_CONTENT, bus);
    expect(barnaby.mood).toBe('spooked');

    // Every-4th-day Lantern Night at Hearth Bakery/Tavern
    let festivalEvents = 0;
    bus.on('festival:lanternNight', () => {
      festivalEvents++;
    });
    state.day = 4;
    state.phase = 'dusk';
    state.clockHour = 17.5;
    state.isLanternNight = false;
    stepSchedules(state, DEFAULT_CONTENT, bus);
    expect(state.isLanternNight).toBe(true);
    expect(festivalEvents).toBe(1);
    expect(barnaby.spookedTimer).toBe(0); // Lantern Night cheers everyone up!
  });

  it('tracks Player 5-Heart bonds, Cozy Favors, 3-Heart Perks, 5-Heart Hearthkin immunity, and Villager<->Villager horizontal bonds & Good Company aura', () => {
    const { state, bus, hash } = makeTown();
    const cx = Math.floor(state.world.grid.width / 2);
    const cy = Math.floor(state.world.grid.height / 2);

    const barnaby = spawnVillagerFromArchetype(state, DEFAULT_CONTENT, bus, 'barnaby_oak', 'shrine', cx + 1, cy + 2)!;
    const pippa = spawnVillagerFromArchetype(state, DEFAULT_CONTENT, bus, 'pippa_gourd', 'shrine', cx + 2, cy + 2)!;

    // Chat cures Spooked, adds +8 friendship, generates Cozy Favor, blocks duplicate chat today
    barnaby.spookedTimer = 15;
    const chatRes = chatVillager(state, DEFAULT_CONTENT, bus, barnaby.id);
    expect(chatRes.ok).toBe(true);
    expect(barnaby.spookedTimer).toBe(0);
    expect(barnaby.playerFriendship).toBe(108);
    expect(barnaby.activeFavor).not.toBeNull();
    expect(chatVillager(state, DEFAULT_CONTENT, bus, barnaby.id).reason).toBe('already_done_today');

    // Complete Cozy Favor -> +30 friendship & Ember reward
    barnaby.activeFavor!.progress = barnaby.activeFavor!.requiredCount;
    const embersBefore = state.wallet.embers;
    expect(completeFavor(state, DEFAULT_CONTENT, bus, barnaby.id).ok).toBe(true);
    expect(barnaby.activeFavor).toBeNull();
    expect(state.wallet.embers).toBeGreaterThan(embersBefore);
    expect(barnaby.playerFriendship).toBe(138);

    // Favorite gift (+25) unlocks 3-Heart Town Perk at >= 300 pts
    barnaby.playerFriendship = 280;
    state.wallet.pumpkin_cider = 2;
    const giftRes = giftVillager(state, DEFAULT_CONTENT, bus, barnaby.id, 'pumpkin_cider');
    expect(giftRes.ok).toBe(true);
    expect(barnaby.playerFriendship).toBe(305);
    expect(barnaby.perkUnlocked).toBe(true); // Barnaby Seasoned Timber (-10% Timber) unlocked!

    // Verify 5-Heart Hearthkin grants permanent Spooked immunity
    barnaby.playerFriendship = 500;
    barnaby.spookedTimer = 30;
    stepSchedules(state, DEFAULT_CONTENT, bus);
    expect(barnaby.spookedTimer).toBe(0);

    // Villager <-> Villager horizontal bonds, speech bubbles, Good Company aura, and friend cheering
    const socialEvents: Array<{ bondDelta: number; topic: string }> = [];
    bus.on('villager:socialized', (ev) => socialEvents.push(ev));

    barnaby.speechTimer = 0;
    pippa.speechTimer = 0;
    barnaby.scheduleBlock = 'midday_social';
    pippa.scheduleBlock = 'midday_social';
    hash.clear();
    hash.insert(barnaby.id, barnaby.x, barnaby.y, AGENT_FLAG_VILLAGER);
    hash.insert(pippa.id, pippa.x, pippa.y, AGENT_FLAG_VILLAGER);

    stepRelationships1Hz(state, DEFAULT_CONTENT, bus, hash);
    expect(socialEvents.length).toBe(1);
    expect(barnaby.bonds[pippa.id]).toBeGreaterThan(0);
    expect(barnaby.bonds[pippa.id]).toBe(pippa.bonds[barnaby.id]);

    // Advance bond to Good Friend (55+) -> Good Company aura active!
    const { newTier } = adjustVillagerBond(barnaby, pippa, 60);
    expect(getBondTier(barnaby.bonds[pippa.id])).toBe('good_friend');
    expect(newTier).toBe('good_friend');
    expect(hasGoodCompanyAura(state, barnaby)).toBe(true);

    // Friend cheers Spooked neighbor
    pippa.spookedTimer = 14;
    stepRelationships1Hz(state, DEFAULT_CONTENT, bus, hash);
    expect(pippa.spookedTimer).toBe(0);
  });

  it('supports Bramble + all 5 adoptable island pets, Pet & Treat 1★-5★, Pet Nook auto-care, and all 6 distinct pet perks', () => {
    const { state, bus, hash } = makeTown();
    const cx = Math.floor(state.world.grid.width / 2);
    const cy = Math.floor(state.world.grid.height / 2);
    state.reclamationTier = 3;
    creditResources(state.wallet, {
      timber: 500,
      stone: 500,
      embers: 1000,
      witchstone: 50,
      cinder_pumpkin: 5,
      bone_turnip: 5,
    });

    // Bramble starts adopted at 1★; Pet & Favorite Treat raise affection & grant zoomies
    const bramble = state.pets.get('bramble_cat')!;
    expect(bramble.adopted).toBe(true);
    expect(getPetStars(bramble)).toBe(1);
    expect(petCompanion(state, DEFAULT_CONTENT, bus, 'bramble_cat').ok).toBe(true);
    expect(treatCompanion(state, DEFAULT_CONTENT, bus, 'bramble_cat', 'cinder_pumpkin').ok).toBe(true);
    expect(state.buffs.petZoomies).toBe(true);
    expect(bramble.affection).toBe(180);

    // Locked pets fail cleanly until their Shrine / Lantern Spire is unlocked
    expect(adoptPet(state, DEFAULT_CONTENT, bus, 'wisp_pup').reason).toBe('shrine_locked');
    expect(adoptPet(state, DEFAULT_CONTENT, bus, 'poe_raven').reason).toBe('tier_locked');

    // Cleanse all 4 pet shrines + build Lantern Spire -> adopt all 5 remaining pets
    const petShrines = [
      'ancient_runed_waystone',
      'forgotten_wishing_well',
      'cinder_press_arbor',
      'witchstone_bell_tower',
    ] as const;
    for (const shId of petShrines) {
      const sh = state.shrines.get(shId)!;
      state.world.grid.islandMiasma[state.world.tileIndex(sh.tx, sh.ty)] = 0;
      expect(cleanseShrine(state, DEFAULT_CONTENT, bus, shId).ok).toBe(true);
    }
    expect(placeBuilding(state, DEFAULT_CONTENT, bus, 'lantern_spire', cx + 6, cy).ok).toBe(true);

    for (const petId of ['wisp_pup', 'poe_raven', 'pip_toad', 'ember_fox', 'pipistrelle_bat'] as const) {
      expect(adoptPet(state, DEFAULT_CONTENT, bus, petId).ok).toBe(true);
      expect(state.pets.get(petId)!.adopted).toBe(true);
    }

    // 1. Wisp Spectral Bark slows nearby stealthed enemy, strips stealth, and emits directional 'pet:alert'
    const alerts: Array<{ petId: string; threatX: number; threatY: number }> = [];
    bus.on('pet:alert', (ev) => alerts.push(ev));

    const wisp = state.pets.get('wisp_pup')!;
    wisp.perkCooldown = 0;
    state.phase = 'night';
    state.enemies.set(500, {
      id: 500,
      defId: 'bog_wraith',
      x: wisp.x + 2,
      y: wisp.y,
      prevX: wisp.x + 2,
      prevY: wisp.y,
      facingX: -1,
      facingY: 0,
      hp: 50,
      maxHp: 50,
      speed: 1.4,
      damage: 10,
      flying: true,
      stealthed: true,
      shroudRadius: 0,
      attackCooldown: 0,
      slowTimer: 0,
      slowFactor: 0,
      stunTimer: 0,
      summonTimer: 0,
      hitFlash: 0,
    });
    hash.clear();
    hash.insert(500, wisp.x + 2, wisp.y, AGENT_FLAG_ENEMY);
    stepPets(state, DEFAULT_CONTENT, bus, hash, 0.05);
    const wraith = state.enemies.get(500)!;
    expect(wraith.stealthed).toBe(false);
    expect(wraith.slowTimer).toBeGreaterThan(0);
    expect(alerts.some((a) => a.petId === 'wisp_pup')).toBe(true);

    // 2. Pipistrelle Bat scaled night tower range value (8%..15%) & Night Watch spook immunity
    expect(getPetScaledValue(state, DEFAULT_CONTENT, 'pipistrelle_bat')).toBeCloseTo(8, 2);
    state.pets.get('pipistrelle_bat')!.affection = 500;
    expect(getPetScaledValue(state, DEFAULT_CONTENT, 'pipistrelle_bat')).toBeCloseTo(15, 2);

    // 3. Pet Nook T1 auto-care + Dawn perks (Bramble seeds, Poe embers, Pip waters crops, Ember apples/timber)
    state.phase = 'day';
    state.enemies.clear();
    expect(placeBuilding(state, DEFAULT_CONTENT, bus, 'pet_nook', cx + 3, cy + 3).ok).toBe(true);

    // Plant a dry crop for Pip the Toad to water at Dawn
    const plot2 = state.world.starterPlots[1];
    expect(tendTile(state, DEFAULT_CONTENT, bus, plot2.tx, plot2.ty, 'cinder_pumpkin').ok).toBe(true);
    const dryCrop = state.crops.get(state.world.grid.cropAt[state.world.tileIndex(plot2.tx, plot2.ty)])!;
    expect(dryCrop.wateredToday).toBe(false);

    const totalSeedsBefore = Object.values(state.seeds).reduce((a, b) => a + b, 0);
    const embersBefore = state.wallet.embers;
    const applesBefore = state.wallet.cinder_apple;
    const wispAffBefore = wisp.affection;

    runDawnPetPerks(state, DEFAULT_CONTENT, bus);
    const totalSeedsAfter = Object.values(state.seeds).reduce((a, b) => a + b, 0);
    expect(totalSeedsAfter).toBeGreaterThan(totalSeedsBefore); // Bramble gifted seed!
    expect(state.wallet.embers).toBeGreaterThan(embersBefore); // Poe dropped shiny Embers!
    expect(state.wallet.cinder_apple).toBeGreaterThan(applesBefore); // Ember foraged apples!
    expect(dryCrop.wateredToday).toBe(true); // Pip watered dry crop!
    expect(wisp.affection).toBeGreaterThan(wispAffBefore); // Pet Nook auto-cared!

    // Verify full Dawn -> Dismiss cycle integrates cleanly with pets & villagers
    resolveDawn(state, DEFAULT_CONTENT, bus, true);
    expect(dismissDawnSummary(state, DEFAULT_CONTENT, bus).ok).toBe(true);
  });
});
