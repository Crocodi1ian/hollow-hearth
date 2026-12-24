import { describe, expect, it } from 'vitest';
import {
  createInitialState,
  getSalvageRefund,
  getStructureStats,
  getUpgradeCost,
  LANDMARK_DEFS,
} from '../src/game/config.ts';
import {
  brewRecipe,
  buildStructure,
  buySeed,
  canBuildAt,
  cycleTowerTargeting,
  dismissDawnSummary,
  getTile,
  isInBounds,
  performTileTap,
  petCat,
  repairCabin,
  resolveDawn,
  salvageStructure,
  stokeHearth,
  upgradeCabin,
  upgradeStructure,
} from '../src/game/simulation.ts';
import { CABIN_BOUNDS, STARTER_TORCH_COORD } from '../src/game/types.ts';

describe('building, upgrades, salvaging, Bramble Lucky Paw & cabin life-sim', () => {
  it('builds structures, prevents sealing forest gates or overwriting landmarks, and allows fences', () => {
    const state = createInitialState(201);
    state.resources = { wood: 200, stone: 200, embers: 200 };

    // Trying to block North gate exit (9, 1) with a Candle Turret is disallowed
    expect(canBuildAt(state, 9, 1, 'candle')).toEqual({ ok: false, reason: 'blocks_path' });
    expect(buildStructure(state, 9, 1, 'candle').ok).toBe(false);

    // Cannot build on top of a landmark tile
    const well = LANDMARK_DEFS.wishing_well;
    expect(canBuildAt(state, well.col, well.row, 'candle')).toEqual({
      ok: false,
      reason: 'landmark_present',
    });

    // Placing a Briar Fence at (9, 1) IS allowed (monsters can chew through fences)
    expect(canBuildAt(state, 9, 1, 'fence').ok).toBe(true);
    expect(buildStructure(state, 9, 1, 'fence').ok).toBe(true);
    expect(state.tiles[1][9].structure?.type).toBe('fence');

    // Salt-Bell is locked at Cabin Tier 1
    state.tiles[4][8].obstacle = null;
    expect(buildStructure(state, 8, 4, 'salt_bell').reason).toBe('cabin_level_required');

    // Unlock at Tier 2
    state.cabin.level = 2;
    expect(buildStructure(state, 8, 4, 'salt_bell').ok).toBe(true);
    expect(state.tiles[4][8].structure?.type).toBe('salt_bell');
  });

  it('upgrades structures Lv 1 -> 2 -> 3 with proper fence thorns & HP, cycles targeting, and salvages for 60%', () => {
    const state = createInitialState(202);
    state.resources = { wood: 100, stone: 100, embers: 100 };

    // Build Briar Fence at (9, 5)
    expect(buildStructure(state, 9, 5, 'fence').ok).toBe(true);
    expect(state.tiles[5][9].structure?.hp).toBe(75);
    expect(getStructureStats('fence', 1).thorns).toBe(0);

    // Non-projectile fence rejects cycleTowerTargeting
    expect(cycleTowerTargeting(state, 9, 5)).toEqual({ ok: false, reason: 'invalid_tile' });

    // Build Candle Turret at (8, 5) and cycle targeting closest -> strongest -> fastest -> closest
    expect(buildStructure(state, 8, 5, 'candle').ok).toBe(true);
    expect(state.tiles[5][8].structure?.targeting).toBe('closest');
    expect(cycleTowerTargeting(state, 8, 5).ok).toBe(true);
    expect(state.tiles[5][8].structure?.targeting).toBe('strongest');
    expect(cycleTowerTargeting(state, 8, 5).ok).toBe(true);
    expect(state.tiles[5][8].structure?.targeting).toBe('fastest');
    expect(cycleTowerTargeting(state, 8, 5).ok).toBe(true);
    expect(state.tiles[5][8].structure?.targeting).toBe('closest');

    // Upgrade fence to Lv 2 (Spiked Iron: 140 HP, 6 thorns)
    const upg1 = getUpgradeCost('fence', 1)!;
    const stoneBefore1 = state.resources.stone;
    expect(upgradeStructure(state, 9, 5).ok).toBe(true);
    expect(state.tiles[5][9].structure?.level).toBe(2);
    expect(state.tiles[5][9].structure?.maxHp).toBe(140);
    expect(getStructureStats('fence', 2).thorns).toBe(6);
    expect(state.resources.stone).toBe(stoneBefore1 - (upg1.stone ?? 0));

    // Upgrade to Lv 3 (220 HP, 12 thorns)
    expect(upgradeStructure(state, 9, 5).ok).toBe(true);
    expect(state.tiles[5][9].structure?.level).toBe(3);
    expect(state.tiles[5][9].structure?.maxHp).toBe(220);
    expect(getStructureStats('fence', 3).thorns).toBe(12);

    // Cannot upgrade past Lv 3
    expect(upgradeStructure(state, 9, 5)).toEqual({ ok: false, reason: 'max_level' });

    // Salvage Lv 3 fence refunds 60% of total invested cost
    const expectedRefund = getSalvageRefund('fence', 3);
    const beforeSalvage = { ...state.resources };
    expect(salvageStructure(state, 9, 5).ok).toBe(true);
    expect(state.tiles[5][9].structure).toBeNull();
    expect(state.resources.wood).toBe(beforeSalvage.wood + (expectedRefund.wood ?? 0));
    expect(state.resources.stone).toBe(beforeSalvage.stone + (expectedRefund.stone ?? 0));
    expect(state.resources.embers).toBe(beforeSalvage.embers + (expectedRefund.embers ?? 0));
  });

  it('stokes hearth with 3 Wood or falls back to 4 Embers when Wood < 3, and repairs cabin for 3 Wood', () => {
    const state = createInitialState(203);
    state.cabin.warmth = 40;
    state.resources.wood = 5;
    state.resources.embers = 20;

    expect(stokeHearth(state).ok).toBe(true);
    expect(state.resources.wood).toBe(2);
    expect(state.resources.embers).toBe(20);
    expect(state.cabin.warmth).toBe(70);

    expect(stokeHearth(state).ok).toBe(true);
    expect(state.resources.wood).toBe(2);
    expect(state.resources.embers).toBe(16);
    expect(state.cabin.warmth).toBe(100);

    expect(stokeHearth(state)).toEqual({ ok: false, reason: 'already_full_warmth' });

    state.cabin.hp = 50;
    state.resources.wood = 4;
    expect(repairCabin(state).ok).toBe(true);
    expect(state.resources.wood).toBe(1);
    expect(state.cabin.hp).toBe(85);
  });

  it('upgrades cabin across Tiers 1 -> 4 with Rev 2.0 HP and Energy (16/20/24/28) increases', () => {
    const state = createInitialState(204);
    state.resources = { wood: 300, stone: 300, embers: 500 };

    expect(state.maxEnergy).toBe(16);

    expect(upgradeCabin(state).ok).toBe(true);
    expect(state.cabin.level).toBe(2);
    expect(state.cabin.maxHp).toBe(160);
    expect(state.maxEnergy).toBe(20);

    expect(upgradeCabin(state).ok).toBe(true);
    expect(state.cabin.level).toBe(3);
    expect(state.cabin.maxHp).toBe(240);
    expect(state.maxEnergy).toBe(24);

    expect(upgradeCabin(state).ok).toBe(true);
    expect(state.cabin.level).toBe(4);
    expect(state.cabin.maxHp).toBe(340);
    expect(state.maxEnergy).toBe(28);

    expect(upgradeCabin(state)).toEqual({ ok: false, reason: 'max_level' });
  });

  it('brews Cider, Ghostberry Jam, and Warding Incense with exact effects', () => {
    const state = createInitialState(205);
    state.energy = 2;
    state.cabin.hp = 30;
    state.inventory = { pumpkins: 2, ghostberries: 2, boneturnips: 0, moonblooms: 1 };
    state.resources.wood = 10;

    expect(brewRecipe(state, 'cider').ok).toBe(true);
    expect(state.inventory.pumpkins).toBe(0);
    expect(state.energy).toBe(state.maxEnergy);
    expect(state.buffs.ciderBuff).toBe(true);

    expect(brewRecipe(state, 'jam').ok).toBe(true);
    expect(state.inventory.ghostberries).toBe(0);
    expect(state.cabin.hp).toBe(85);
    expect(state.buffs.catZoomies).toBe(true);

    expect(brewRecipe(state, 'incense').ok).toBe(true);
    expect(state.inventory.moonblooms).toBe(0);
    expect(state.resources.wood).toBe(6);
    expect(state.buffs.incenseBuff).toBe(true);
  });

  it('rewards petting Bramble once per day (+5E, +15W), grants Lucky Paw bonus seed at Cabin Tier 2+, and resets at Dawn', () => {
    const state = createInitialState(206);
    state.cabin.warmth = 60;
    const embers0 = state.resources.embers;
    const seedsTotal0 =
      state.seeds.pumpkin + state.seeds.wispberry + state.seeds.boneturnip + state.seeds.moonbloom;

    // Tier 1: +5E, +15W, no extra seed
    const first = petCat(state);
    expect(first).toEqual({ ok: true, reason: 'first_pet_bonus' });
    expect(state.resources.embers).toBe(embers0 + 5);
    expect(state.cabin.warmth).toBe(75);
    expect(state.cat.pettedToday).toBe(true);
    const seedsTotal1 =
      state.seeds.pumpkin + state.seeds.wispberry + state.seeds.boneturnip + state.seeds.moonbloom;
    expect(seedsTotal1).toBe(seedsTotal0);

    // Second pet same day gives purr without extra resources
    const second = petCat(state);
    expect(second).toEqual({ ok: true, reason: 'purr' });
    expect(state.resources.embers).toBe(embers0 + 5);

    // Dawn resets daily pet bonus; upgrade to Tier 2 -> Lucky Paw gifts +1 seed!
    resolveDawn(state, true);
    expect(state.cat.pettedToday).toBe(false);
    expect(petCat(state)).toEqual({ ok: false, reason: 'dawn_summary_active' });
    dismissDawnSummary(state);

    state.cabin.level = 2;
    const nextDayPet = petCat(state);
    expect(nextDayPet).toEqual({ ok: true, reason: 'first_pet_bonus' });
    const seedsTotal2 =
      state.seeds.pumpkin + state.seeds.wispberry + state.seeds.boneturnip + state.seeds.moonbloom;
    expect(seedsTotal2).toBe(seedsTotal1 + 1);
  });

  it('routes Day taps on cabin to open_cabin and on structures to inspect_structure', () => {
    const state = createInitialState(207);
    expect(performTileTap(state, CABIN_BOUNDS.minCol + 1, CABIN_BOUNDS.minRow)).toEqual({
      ok: true,
      reason: 'open_cabin',
    });
    expect(performTileTap(state, STARTER_TORCH_COORD.col, STARTER_TORCH_COORD.row)).toEqual({
      ok: true,
      reason: 'inspect_structure',
    });
  });

  it('prevents redundant double-tap brewing while allowing energy/HP top-ups', () => {
    const state = createInitialState(208);
    state.inventory = { pumpkins: 6, ghostberries: 6, boneturnips: 0, moonblooms: 3 };
    state.resources.wood = 20;

    expect(brewRecipe(state, 'incense').ok).toBe(true);
    expect(brewRecipe(state, 'incense')).toEqual({ ok: false, reason: 'already_active' });
    expect(state.inventory.moonblooms).toBe(2);

    state.energy = state.maxEnergy;
    expect(brewRecipe(state, 'cider').ok).toBe(true);
    expect(brewRecipe(state, 'cider')).toEqual({ ok: false, reason: 'already_active' });
    expect(state.inventory.pumpkins).toBe(4);
    state.energy = 3;
    expect(brewRecipe(state, 'cider').ok).toBe(true);
    expect(state.energy).toBe(state.maxEnergy);
    expect(state.inventory.pumpkins).toBe(2);

    state.cabin.hp = state.cabin.maxHp;
    expect(brewRecipe(state, 'jam').ok).toBe(true);
    expect(brewRecipe(state, 'jam')).toEqual({ ok: false, reason: 'already_active' });
    expect(state.inventory.ghostberries).toBe(4);
    state.cabin.hp = 40;
    expect(brewRecipe(state, 'jam').ok).toBe(true);
    expect(state.cabin.hp).toBe(95);
    expect(state.inventory.ghostberries).toBe(2);
  });

  it('rejects float coordinates in isInBounds/getTile and blocks economy/cabin actions during dawn_summary', () => {
    const state = createInitialState(209);
    expect(isInBounds(2.5, 3)).toBe(false);
    expect(isInBounds(2, 3.1)).toBe(false);
    expect(getTile(state, 2.5, 3)).toBeNull();
    expect(performTileTap(state, 2.5, 3)).toEqual({ ok: false, reason: 'out_of_bounds' });

    state.resources = { wood: 200, stone: 200, embers: 200 };
    state.inventory = { pumpkins: 4, ghostberries: 4, boneturnips: 0, moonblooms: 2 };
    state.cabin.hp = 50;
    state.cabin.warmth = 40;
    resolveDawn(state, true);
    expect(state.phase).toBe('dawn_summary');

    expect(buySeed(state, 'pumpkin')).toEqual({ ok: false, reason: 'dawn_summary_active' });
    expect(upgradeStructure(state, STARTER_TORCH_COORD.col, STARTER_TORCH_COORD.row)).toEqual({
      ok: false,
      reason: 'dawn_summary_active',
    });
    expect(salvageStructure(state, STARTER_TORCH_COORD.col, STARTER_TORCH_COORD.row)).toEqual({
      ok: false,
      reason: 'dawn_summary_active',
    });
    expect(stokeHearth(state)).toEqual({ ok: false, reason: 'dawn_summary_active' });
    expect(repairCabin(state)).toEqual({ ok: false, reason: 'dawn_summary_active' });
    expect(upgradeCabin(state)).toEqual({ ok: false, reason: 'dawn_summary_active' });
    expect(brewRecipe(state, 'cider')).toEqual({ ok: false, reason: 'dawn_summary_active' });
    expect(petCat(state)).toEqual({ ok: false, reason: 'dawn_summary_active' });
  });
});
