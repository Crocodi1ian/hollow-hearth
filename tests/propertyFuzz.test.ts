import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '../src/content/index.ts';
import {
  CROP_IDS,
  GROVE_PLANT_KINDS,
  RECIPE_IDS,
  RESOURCE_IDS,
  TERRAFORM_TOOL_IDS,
  WEATHER_IDS,
  WILDLIFE_OFFERING_RESOURCES,
  type BuildingId,
  type GrovePlantKind,
  type SandboxRules,
  type TerraformToolId,
  type WeatherId,
} from '../src/core/types.ts';
import { exportSaveCodeAsync, importSaveCodeAsync } from '../src/persistence/codec.ts';
import { SimulationEventBus } from '../src/core/events.ts';
import {
  computeStateChecksum,
  createFullSystemBundle,
  createRev5Engine,
  douseFire,
  igniteBrushfire,
  SimulationEngine,
  stepChemistry1Hz,
  stepChemistry2Hz,
} from '../src/sim/index.ts';
import { generateVillagerWish } from '../src/sim/systems/socialMemorySystem.ts';
import { scoreUtilityActionsForVillager } from '../src/sim/systems/utilityAiSystem.ts';
import { generateIslandV4 } from '../src/world/islandGen.ts';
import {
  TERRAFORM_MAX_ELEV,
  TERRAFORM_MIN_WATER_BED_ELEV,
  TERRAFORM_MOAT_BORDER,
} from '../src/world/terraform.ts';
import {
  ICE_FREEZE_THRESHOLD,
  ICE_MELT_THRESHOLD,
  MOVE_COST_IMPASSABLE,
  TerrainId,
  TILE_FLAG_FROZEN_ICE,
} from '../src/world/types.ts';
import { createWorldState } from '../src/world/worldState.ts';

const SANDBOX_BUILDINGS: readonly BuildingId[] = [
  'cozy_cottage',
  'hearth_beacon',
  'candle_turret',
  'hearth_bonfire',
  'wind_chime_post',
  'autumn_birdhouse',
  'wishing_lantern_arch',
  'stone_stepping_ford',
  'autumn_bench',
];

function assertNoNaNOrNegativeResources(engine: SimulationEngine): void {
  const st = engine.getState();
  for (const resId of RESOURCE_IDS) {
    const val = st.wallet[resId];
    expect(Number.isFinite(val)).toBe(true);
    expect(val).toBeGreaterThanOrEqual(0);
  }
  for (const cropId of CROP_IDS) {
    const count = st.seeds[cropId];
    expect(Number.isFinite(count)).toBe(true);
    expect(count).toBeGreaterThanOrEqual(0);
  }
  const cabin = st.buildings.get(st.cabinBuildingId);
  expect(cabin).toBeDefined();
  expect(Number.isFinite(cabin!.hp)).toBe(true);
  expect(cabin!.hp).toBeGreaterThanOrEqual(0);
  expect(Number.isFinite(st.cabinWarmth)).toBe(true);
  expect(st.cabinWarmth).toBeGreaterThanOrEqual(0);
  expect(st.cabinWarmth).toBeLessThanOrEqual(100);
}

function assertChemistryInvariants(engine: SimulationEngine): void {
  const { chemistry, world } = engine.getState();
  const size = world.grid.width * world.grid.height;

  let actualFires = 0;
  let actualFrozen = 0;
  for (let i = 0; i < size; i++) {
    const heat = chemistry.heat[i];
    const frost = chemistry.frost[i];
    const ash = chemistry.ash[i];
    const fert = chemistry.fertility[i];
    const aroma = chemistry.aroma[i];
    const light = chemistry.light[i];
    const sound = chemistry.sound[i];
    const ice = chemistry.ice[i];
    const fire = chemistry.fire[i];

    if (!Number.isFinite(heat) || heat < 0 || heat > 1.0001) {
      throw new Error(`Invalid chemistry.heat[${i}]=${heat}`);
    }
    if (!Number.isFinite(frost) || frost < 0 || frost > 1.0001) {
      throw new Error(`Invalid chemistry.frost[${i}]=${frost}`);
    }
    if (!Number.isFinite(ash) || ash < 0 || ash > 1.0001) {
      throw new Error(`Invalid chemistry.ash[${i}]=${ash}`);
    }
    if (!Number.isFinite(fert) || fert < 0 || fert > 1.5001) {
      throw new Error(`Invalid chemistry.fertility[${i}]=${fert}`);
    }
    if (!Number.isFinite(aroma) || aroma < 0 || aroma > 1.0001) {
      throw new Error(`Invalid chemistry.aroma[${i}]=${aroma}`);
    }
    if (!Number.isFinite(light) || light < 0 || light > 1.0001) {
      throw new Error(`Invalid chemistry.light[${i}]=${light}`);
    }
    if (!Number.isFinite(sound) || sound < 0 || sound > 1.0001) {
      throw new Error(`Invalid chemistry.sound[${i}]=${sound}`);
    }
    if (ice < 0 || ice > 255) {
      throw new Error(`Invalid chemistry.ice[${i}]=${ice}`);
    }
    if (fire < 0 || fire > 255) {
      throw new Error(`Invalid chemistry.fire[${i}]=${fire}`);
    }

    if (fire > 0) actualFires++;
    if ((chemistry.iceMask[i] & TILE_FLAG_FROZEN_ICE) !== 0) actualFrozen++;
  }

  expect(chemistry.activeFireCount).toBe(actualFires);
  expect(chemistry.frozenTileCount).toBe(actualFrozen);

  const seen = new Set<number>();
  for (let k = 0; k < chemistry.activeFireCount; k++) {
    const idx = chemistry.activeFireIndices[k];
    if (idx < 0 || idx >= size || chemistry.fire[idx] <= 0 || seen.has(idx)) {
      throw new Error(`Invalid activeFireIndices[${k}]=${idx} fire=${chemistry.fire[idx]}`);
    }
    seen.add(idx);
  }
}

describe('Rev 5.0 fast-check Property Fuzz Suite (Economy, Chemistry, Cozy Safety, Ice Unstranding, Utility AI, Terraform & HH5 Round-Trip)', () => {
  it('Property 1: 0 NaNs & 0 negative resources across chaotic randomized economy, crafting, building, terraform & sandbox streams', () => {
    const chaoticActionArb = fc.oneof(
      fc.record({
        kind: fc.constant('buy_seed' as const),
        cropId: fc.constantFrom(...CROP_IDS),
        count: fc.integer({ min: 1, max: 5 }),
      }),
      fc.record({
        kind: fc.constant('craft' as const),
        recipeId: fc.constantFrom(...RECIPE_IDS),
      }),
      fc.record({
        kind: fc.constant('place' as const),
        defId: fc.constantFrom(...SANDBOX_BUILDINGS),
        dx: fc.integer({ min: -12, max: 12 }),
        dy: fc.integer({ min: -12, max: 12 }),
      }),
      fc.record({
        kind: fc.constant('terraform' as const),
        tool: fc.constantFrom(...TERRAFORM_TOOL_IDS),
        dx: fc.integer({ min: -14, max: 14 }),
        dy: fc.integer({ min: -14, max: 14 }),
        groveKind: fc.constantFrom(...GROVE_PLANT_KINDS),
      }),
      fc.record({
        kind: fc.constant('offering' as const),
        resourceId: fc.constantFrom(...WILDLIFE_OFFERING_RESOURCES),
        dx: fc.integer({ min: -10, max: 10 }),
        dy: fc.integer({ min: -10, max: 10 }),
      }),
      fc.record({
        kind: fc.constant('tend' as const),
        dx: fc.integer({ min: -8, max: 8 }),
        dy: fc.integer({ min: -8, max: 8 }),
      }),
      fc.record({
        kind: fc.constant('rules' as const),
        creativeFreeBuild: fc.boolean(),
        wildfireSparks: fc.boolean(),
        timeFlow: fc.constantFrom('frozen_day' as const, 'relaxed' as const, 'standard' as const, 'brisk' as const),
      }),
      fc.record({
        kind: fc.constant('stoke' as const),
      }),
    );

    fc.assert(
      fc.property(
        fc.string({ minLength: 3, maxLength: 10 }).map((s) => `FUZZ-${s.replace(/[^A-Za-z0-9]/g, 'A') || 'X'}`),
        fc.array(chaoticActionArb, { minLength: 12, maxLength: 30 }),
        (seed, actions) => {
          const engine = createRev5Engine({
            seed,
            mapSize: 64,
            difficulty: 'standard_hearth',
            peacefulMode: false,
            startPreset: 'quick_hamlet',
          });
          const st = engine.getState();
          st.paused = false;
          st.wallet.timber += 60;
          st.wallet.stone += 60;
          st.wallet.embers += 120;
          st.wallet.cinder_pumpkin += 4;
          st.wallet.wisp_berry += 4;
          st.wallet.cinder_apple += 4;
          const cx = st.world.cabinAnchor.tx + 1;
          const cy = st.world.cabinAnchor.ty + 1;

          for (const act of actions) {
            switch (act.kind) {
              case 'buy_seed':
                engine.dispatch({ type: 'BUY_SEED', cropId: act.cropId, count: act.count });
                break;
              case 'craft':
                engine.dispatch({ type: 'CRAFT_RECIPE', recipeId: act.recipeId });
                break;
              case 'place':
                engine.dispatch({
                  type: 'PLACE_BUILDING',
                  defId: act.defId,
                  tx: cx + act.dx,
                  ty: cy + act.dy,
                });
                break;
              case 'terraform':
                engine.dispatch({
                  type: 'TERRAFORM_TILE',
                  tool: act.tool,
                  tx: cx + act.dx,
                  ty: cy + act.dy,
                  groveKind: act.groveKind,
                });
                break;
              case 'offering':
                engine.dispatch({
                  type: 'LEAVE_WILDLIFE_OFFERING',
                  tx: cx + act.dx,
                  ty: cy + act.dy,
                  resourceId: act.resourceId,
                });
                break;
              case 'tend':
                engine.dispatch({ type: 'TEND_TILE', tx: cx + act.dx, ty: cy + act.dy });
                break;
              case 'rules':
                engine.dispatch({
                  type: 'SET_SANDBOX_RULES',
                  patch: {
                    creativeFreeBuild: act.creativeFreeBuild,
                    wildfireSparks: act.wildfireSparks,
                    timeFlow: act.timeFlow,
                  },
                });
                break;
              case 'stoke':
                engine.dispatch({ type: 'STOKE_HEARTH' });
                break;
            }
            engine.stepFixed(3);
            assertNoNaNOrNegativeResources(engine);
          }
          assertChemistryInvariants(engine);
        },
      ),
      { numRuns: 10 },
    );
  });

  it('Property 2: ChemistryGrid bounds & activeFireIndices strict bijection under randomized weather, wind, ignitions & douses', () => {
    const baseEngine = createRev5Engine({
      seed: 'FUZZ-CHEM-WORLD',
      mapSize: 64,
      difficulty: 'standard_hearth',
      peacefulMode: false,
      startPreset: 'quick_hamlet',
    });
    const baseSeed = 'FUZZ-CHEM-WORLD';

    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            weather: fc.constantFrom<WeatherId>(...WEATHER_IDS),
            windAngle: fc.double({ min: 0, max: Math.PI * 2, noNaN: true }),
            windSpeed: fc.double({ min: 0, max: 1, noNaN: true }),
            ignites: fc.array(
              fc.record({
                tx: fc.integer({ min: 6, max: 57 }),
                ty: fc.integer({ min: 6, max: 57 }),
              }),
              { minLength: 1, maxLength: 5 },
            ),
            douseFirst: fc.boolean(),
            steps2Hz: fc.integer({ min: 2, max: 8 }),
          }),
          { minLength: 3, maxLength: 6 },
        ),
        (rounds) => {
          const engine = createRev5Engine({
            seed: baseSeed,
            mapSize: 64,
            difficulty: 'standard_hearth',
            peacefulMode: false,
            startPreset: 'quick_hamlet',
          });
          const { state, bus } = engine;
          state.paused = false;
          state.day = 3;
          expect(baseEngine.getState().world.grid.width).toBe(64);

          for (const round of rounds) {
            engine.dispatch({ type: 'SET_WEATHER_OVERRIDE', weatherId: round.weather });
            state.weather.windAngle = round.windAngle;
            state.weather.windSpeed = round.windSpeed;
            state.weather.windX = Math.cos(round.windAngle) * round.windSpeed;
            state.weather.windZ = Math.sin(round.windAngle) * round.windSpeed;

            for (const pt of round.ignites) {
              const idx = state.world.tileIndex(pt.tx, pt.ty);
              state.world.grid.wetness[idx] = 0.05;
              igniteBrushfire(state, bus, pt.tx, pt.ty, 'test');
            }
            assertChemistryInvariants(engine);

            for (let s = 0; s < round.steps2Hz; s++) {
              stepChemistry2Hz(state, DEFAULT_CONTENT, bus, engine.spatialHash, 0.5);
              if (s % 2 === 1) {
                stepChemistry1Hz(state, DEFAULT_CONTENT, bus, engine.spatialHash);
              }
            }
            assertChemistryInvariants(engine);

            if (round.douseFirst && state.chemistry.activeFireCount > 0) {
              const fireIdx = state.chemistry.activeFireIndices[0];
              const fx = fireIdx % state.world.grid.width;
              const fy = Math.floor(fireIdx / state.world.grid.width);
              douseFire(state, bus, fx, fy, 'player');
              assertChemistryInvariants(engine);
            }
          }
        },
      ),
      { numRuns: 10 },
    );
  });

  it('Property 3: Cozy Safety Contract — cabin_hearth, grand_lighthouse & shrines are 100% fireproof; intact homes safe under cozyFireSafeHomes=true and never deleted when false', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('COZY-SAFE-1', 'COZY-SAFE-2', 'COZY-SAFE-3', 'COZY-SAFE-4'),
        fc.boolean(),
        fc.constantFrom<'lightning' | 'gale_spark' | 'test'>('lightning', 'gale_spark', 'test'),
        (seed, safeHomes, cause) => {
          const engine = createRev5Engine({
            seed,
            mapSize: 64,
            difficulty: 'standard_hearth',
            peacefulMode: false,
            startPreset: 'quick_hamlet',
          });
          const { state, bus } = engine;
          state.day = 4;
          engine.dispatch({
            type: 'SET_SANDBOX_RULES',
            patch: { wildfireSparks: true, cozyFireSafeHomes: safeHomes },
          });

          // 1. Cabin Hearth is ALWAYS fireproof across its entire footprint
          const cabin = state.buildings.get(state.cabinBuildingId)!;
          for (let dy = 0; dy < cabin.height; dy++) {
            for (let dx = 0; dx < cabin.width; dx++) {
              const idx = state.world.tileIndex(cabin.tx + dx, cabin.ty + dy);
              state.world.grid.wetness[idx] = 0;
              expect(igniteBrushfire(state, bus, cabin.tx + dx, cabin.ty + dy, cause)).toBe(false);
              expect(state.chemistry.fire[idx]).toBe(0);
            }
          }

          // 2. All surface Shrines & Lighthouse are ALWAYS fireproof
          for (const sh of state.shrines.values()) {
            if (sh.layer !== 0) continue;
            const idx = state.world.tileIndex(sh.tx, sh.ty);
            state.world.grid.wetness[idx] = 0;
            expect(igniteBrushfire(state, bus, sh.tx, sh.ty, cause)).toBe(false);
            expect(state.chemistry.fire[idx]).toBe(0);
          }
          for (const b of state.buildings.values()) {
            if (b.defId === 'grand_lighthouse') {
              const idx = state.world.tileIndex(b.tx, b.ty);
              state.world.grid.wetness[idx] = 0;
              expect(igniteBrushfire(state, bus, b.tx, b.ty, cause)).toBe(false);
            }
          }

          // 3. Intact cottage safety contract
          const cottage = Array.from(state.buildings.values()).find(
            (b) => b.defId === 'cozy_cottage',
          )!;
          const cotIdx = state.world.tileIndex(cottage.tx, cottage.ty);
          state.world.grid.wetness[cotIdx] = 0;

          if (safeHomes) {
            expect(igniteBrushfire(state, bus, cottage.tx, cottage.ty, cause)).toBe(false);
            expect(cottage.ruined).toBe(false);
            expect(state.chemistry.fire[cotIdx]).toBe(0);
          } else {
            const ignited = igniteBrushfire(state, bus, cottage.tx, cottage.ty, cause);
            expect(ignited).toBe(true);
            cottage.hp = 2;
            stepChemistry2Hz(state, DEFAULT_CONTENT, bus, engine.spatialHash, 0.5);
            // Even when burned down, cottage turns into BatteredRuin and is NEVER deleted
            expect(state.buildings.has(cottage.id)).toBe(true);
            expect(cottage.hp).toBeGreaterThanOrEqual(0);
          }
        },
      ),
      { numRuns: 12 },
    );
  });

  it('Property 4: Zero-stranding safe shore nudge when frozen shallow streams thaw', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('ICE-NUDGE-A', 'ICE-NUDGE-B', 'ICE-NUDGE-C', 'ICE-NUDGE-D'),
        fc.integer({ min: 0, max: 20 }),
        (seed, pickOffset) => {
          const engine = createRev5Engine({
            seed,
            mapSize: 64,
            difficulty: 'standard_hearth',
            peacefulMode: false,
            startPreset: 'quick_hamlet',
          });
          const { state, bus } = engine;
          const grid = state.world.grid;
          const chem = state.chemistry;

          // Locate eligible shallow freshwater tiles adjacent to dry walkable land
          const shallowFresh: number[] = [];
          for (let ty = 6; ty < grid.height - 6; ty++) {
            for (let tx = 6; tx < grid.width - 6; tx++) {
              const idx = ty * grid.width + tx;
              const t = grid.terrainId[idx];
              if (
                (t === TerrainId.FRESHWATER_STREAM || t === TerrainId.FRESHWATER_POND) &&
                grid.waterDepth[idx] > 0.05 &&
                grid.waterDepth[idx] <= 0.85 &&
                grid.buildingAt[idx] === 0 &&
                chem.heat[idx] < 0.2
              ) {
                shallowFresh.push(idx);
              }
            }
          }
          expect(shallowFresh.length).toBeGreaterThan(0);

          const chosenIdx = shallowFresh[pickOffset % shallowFresh.length];
          const fx = chosenIdx % grid.width;
          const fy = Math.floor(chosenIdx / grid.width);

          // Force Moonlit Frost freeze until frozen ice bridge activates
          engine.dispatch({ type: 'SET_WEATHER_OVERRIDE', weatherId: 'moonlit_frost' });
          state.weather.temperatureC = -4;
          chem.frost[chosenIdx] = 0.95;
          chem.heat[chosenIdx] = 0;
          chem.ice[chosenIdx] = ICE_FREEZE_THRESHOLD - 5;
          stepChemistry2Hz(state, DEFAULT_CONTENT, bus, engine.spatialHash, 0.5);
          expect((chem.iceMask[chosenIdx] & TILE_FLAG_FROZEN_ICE) !== 0).toBe(true);

          // Place villager, pet & wildlife directly on the frozen stream tile
          const villager = state.villagers.values().next().value!;
          const pet = state.pets.get('bramble_cat')!;
          const wild = Array.from(state.wildlife.values()).find(
            (w) => w.kind === 'wild_fox' || w.kind === 'autumn_deer',
          )!;

          villager.layer = 0;
          villager.x = fx + 0.5;
          villager.y = fy + 0.5;
          pet.layer = 0;
          pet.x = fx + 0.4;
          pet.y = fy + 0.6;
          wild.layer = 0;
          wild.x = fx + 0.6;
          wild.y = fy + 0.4;

          // Step once so SpatialHashGrid indexes all entities on the ice tile
          engine.stepFixed(1);

          // Now warm weather melts ice below melt threshold!
          engine.dispatch({ type: 'SET_WEATHER_OVERRIDE', weatherId: 'golden_autumn' });
          state.weather.temperatureC = 18;
          chem.heat[chosenIdx] = 0.8;
          chem.ice[chosenIdx] = ICE_MELT_THRESHOLD + 5;

          for (let s = 0; s < 6; s++) {
            stepChemistry2Hz(state, DEFAULT_CONTENT, bus, engine.spatialHash, 0.5);
            if ((chem.iceMask[chosenIdx] & TILE_FLAG_FROZEN_ICE) === 0) break;
          }
          expect((chem.iceMask[chosenIdx] & TILE_FLAG_FROZEN_ICE) === 0).toBe(true);

          // Verify ZERO entities remain stranded on impassable unfrozen water!
          for (const ent of [villager, pet, wild]) {
            expect(Number.isFinite(ent.x) && Number.isFinite(ent.y)).toBe(true);
            const etx = Math.floor(ent.x);
            const ety = Math.floor(ent.y);
            expect(state.world.inBounds(etx, ety)).toBe(true);
            const eIdx = state.world.tileIndex(etx, ety);
            expect(grid.moveCost[eIdx]).toBeLessThan(MOVE_COST_IMPASSABLE);
            expect(state.world.isWalkableTerrain(etx, ety)).toBe(true);
          }
        },
      ),
      { numRuns: 12 },
    );
  });

  it('Property 5: Utility AI produces strictly finite scores, bounded 6 Needs [0..100], and non-empty VillagerWish.objectiveText', () => {
    const engine = createRev5Engine({
      seed: 'FUZZ-UTILITY-AI',
      mapSize: 64,
      difficulty: 'standard_hearth',
      peacefulMode: false,
      startPreset: 'quick_hamlet',
    });
    const st = engine.getState();
    st.paused = false;
    const villager = st.villagers.values().next().value!;

    fc.assert(
      fc.property(
        fc.record({
          warmth: fc.double({ min: 0, max: 100, noNaN: true }),
          nourishment: fc.double({ min: 0, max: 100, noNaN: true }),
          rest: fc.double({ min: 0, max: 100, noNaN: true }),
          belonging: fc.double({ min: 0, max: 100, noNaN: true }),
          craft: fc.double({ min: 0, max: 100, noNaN: true }),
          wonder: fc.double({ min: 0, max: 100, noNaN: true }),
          clockHour: fc.double({ min: 0, max: 23.9, noNaN: true }),
          weather: fc.constantFrom<WeatherId>(...WEATHER_IDS),
          spookedTimer: fc.double({ min: 0, max: 8, noNaN: true }),
        }),
        (sample) => {
          villager.needs.warmth = sample.warmth;
          villager.needs.nourishment = sample.nourishment;
          villager.needs.rest = sample.rest;
          villager.needs.belonging = sample.belonging;
          villager.needs.craft = sample.craft;
          villager.needs.wonder = sample.wonder;
          villager.spookedTimer = sample.spookedTimer;
          st.clockHour = sample.clockHour;
          engine.dispatch({ type: 'SET_WEATHER_OVERRIDE', weatherId: sample.weather });

          const scored = scoreUtilityActionsForVillager(
            st,
            DEFAULT_CONTENT,
            engine.spatialHash,
            villager,
          );
          const scoredEntries = Object.entries(scored);
          expect(scoredEntries.length).toBeGreaterThanOrEqual(10);
          for (const [, score] of scoredEntries) {
            expect(Number.isFinite(score)).toBe(true);
            expect(score).toBeGreaterThanOrEqual(0);
          }

          // Advance sim & confirm all 6 Needs remain strictly clamped to [0..100]
          engine.stepFixed(20);
          for (const v of st.villagers.values()) {
            for (const val of [
              v.needs.warmth,
              v.needs.nourishment,
              v.needs.rest,
              v.needs.belonging,
              v.needs.craft,
              v.needs.wonder,
            ]) {
              expect(Number.isFinite(val)).toBe(true);
              expect(val).toBeGreaterThanOrEqual(0);
              expect(val).toBeLessThanOrEqual(100);
            }
          }

          // Generate a fresh VillagerWish and assert explicit non-empty objectiveText
          const wish = generateVillagerWish(st, DEFAULT_CONTENT, villager);
          expect(wish.title.trim().length).toBeGreaterThan(2);
          expect(wish.objectiveText.trim().length).toBeGreaterThan(8);
          expect(wish.requiredCount).toBeGreaterThanOrEqual(1);
        },
      ),
      { numRuns: 20 },
    );
  });

  it('Property 6: Terraforming safety guardrails strictly protect outer ocean moat, cabin, shrines, cave portals & buildings', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('FUZZ-TERRA-1', 'FUZZ-TERRA-2', 'FUZZ-TERRA-3'),
        fc.array(
          fc.record({
            tool: fc.constantFrom<TerraformToolId>(...TERRAFORM_TOOL_IDS),
            tx: fc.integer({ min: 0, max: 63 }),
            ty: fc.integer({ min: 0, max: 63 }),
            groveKind: fc.constantFrom<GrovePlantKind>(...GROVE_PLANT_KINDS),
          }),
          { minLength: 20, maxLength: 45 },
        ),
        (seed, ops) => {
          const engine = createRev5Engine({
            seed,
            mapSize: 64,
            difficulty: 'standard_hearth',
            peacefulMode: true,
            startPreset: 'quick_hamlet',
          });
          const st = engine.getState();
          const grid = st.world.grid;
          engine.dispatch({ type: 'SET_SANDBOX_RULES', patch: { creativeFreeBuild: true } });

          // Snapshot protected landmark state before chaotic terraforming
          const moatBefore = new Map<number, { terrain: number; elev: number }>();
          for (let ty = 0; ty < grid.height; ty++) {
            for (let tx = 0; tx < grid.width; tx++) {
              if (
                tx < TERRAFORM_MOAT_BORDER ||
                ty < TERRAFORM_MOAT_BORDER ||
                tx >= grid.width - TERRAFORM_MOAT_BORDER ||
                ty >= grid.height - TERRAFORM_MOAT_BORDER
              ) {
                const idx = ty * grid.width + tx;
                moatBefore.set(idx, { terrain: grid.terrainId[idx], elev: grid.elevation[idx] });
              }
            }
          }

          const buildingFootprints = new Map<number, number>();
          for (const b of st.buildings.values()) {
            if (b.layer !== 0) continue;
            for (let dy = 0; dy < b.height; dy++) {
              for (let dx = 0; dx < b.width; dx++) {
                const idx = (b.ty + dy) * grid.width + (b.tx + dx);
                buildingFootprints.set(idx, b.id);
              }
            }
          }
          const shrineTiles = Array.from(st.shrines.values())
            .filter((s) => s.layer === 0)
            .map((s) => s.ty * grid.width + s.tx);
          const portalTiles = st.world.portals.map((p) => ({
            portalIdx: p.surfaceTy * grid.width + p.surfaceTx,
            exitIdx: p.surfaceExitTy * grid.width + p.surfaceExitTx,
          }));

          // Apply chaotic terraforming stream across the entire 64x64 grid (including moat, cabin, portals, shrines!)
          for (const op of ops) {
            const res = engine.dispatch({
              type: 'TERRAFORM_TILE',
              tool: op.tool,
              tx: op.tx,
              ty: op.ty,
              groveKind: op.groveKind,
            });
            // Direct hit on moat must always be rejected
            if (
              op.tx < TERRAFORM_MOAT_BORDER ||
              op.ty < TERRAFORM_MOAT_BORDER ||
              op.tx >= grid.width - TERRAFORM_MOAT_BORDER ||
              op.ty >= grid.height - TERRAFORM_MOAT_BORDER
            ) {
              expect(res.ok).toBe(false);
            }
          }

          // Verify 5-tile outer ocean moat is 100% intact
          for (const [idx, snap] of moatBefore.entries()) {
            expect(grid.terrainId[idx]).toBe(snap.terrain);
            expect(grid.elevation[idx]).toBe(snap.elev);
          }

          // Verify every building, cabin, shrine & cave portal/exit survived intact and unflooded
          expect(st.buildings.has(st.cabinBuildingId)).toBe(true);
          for (const [idx, bid] of buildingFootprints.entries()) {
            expect(grid.buildingAt[idx]).toBe(bid);
            expect(grid.terrainId[idx]).not.toBe(TerrainId.FRESHWATER_POND);
          }
          for (const sIdx of shrineTiles) {
            expect(grid.shrineAt[sIdx]).not.toBe(0);
            expect(grid.terrainId[sIdx]).not.toBe(TerrainId.FRESHWATER_POND);
          }
          for (const pt of portalTiles) {
            expect(grid.cavePortalAt[pt.portalIdx]).not.toBe(0);
            expect(grid.terrainId[pt.exitIdx]).not.toBe(TerrainId.FRESHWATER_POND);
            expect(grid.terrainId[pt.exitIdx]).not.toBe(TerrainId.DEEP_OCEAN);
          }

          // Verify finite elevation/slope bounds everywhere
          for (let i = 0; i < grid.elevation.length; i++) {
            expect(Number.isFinite(grid.elevation[i])).toBe(true);
            expect(Number.isFinite(grid.slope[i])).toBe(true);
            expect(grid.elevation[i]).toBeLessThanOrEqual(TERRAFORM_MAX_ELEV + 0.01);
            if (
              grid.terrainId[i] !== TerrainId.DEEP_OCEAN &&
              grid.terrainId[i] !== TerrainId.SHALLOW_WATER
            ) {
              expect(grid.elevation[i]).toBeGreaterThanOrEqual(TERRAFORM_MIN_WATER_BED_ELEV - 0.5);
            }
          }
        },
      ),
      { numRuns: 10 },
    );
  });

  it('Property 7: HH5. save round-trip isomorphism across randomized seeds, sandbox rules, terraforming & chemistry', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom('HH5-ISO-ALPHA', 'HH5-ISO-BETA', 'HH5-ISO-GAMMA', 'HH5-ISO-DELTA'),
        fc.record({
          creativeFreeBuild: fc.boolean(),
          wildfireSparks: fc.boolean(),
          cozyFireSafeHomes: fc.boolean(),
          weatherIntensity: fc.constantFrom<SandboxRules['weatherIntensity']>(
            'calm',
            'natural',
            'dramatic',
          ),
          timeFlow: fc.constantFrom<SandboxRules['timeFlow']>(
            'frozen_day',
            'relaxed',
            'standard',
            'brisk',
          ),
        }),
        fc.integer({ min: 30, max: 120 }),
        async (seed, rulesPatch, preTicks) => {
          const engineA = createRev5Engine({
            seed,
            mapSize: 64,
            difficulty: 'standard_hearth',
            peacefulMode: false,
            startPreset: 'quick_hamlet',
          });
          const stA = engineA.getState();
          stA.paused = false;
          engineA.dispatch({ type: 'SET_SANDBOX_RULES', patch: rulesPatch });

          // Mutate terrain & chemistry deterministically before export
          const cx = stA.world.cabinAnchor.tx + 1;
          const cy = stA.world.cabinAnchor.ty + 1;
          stA.wallet.stone += 50;
          stA.wallet.timber += 50;
          stA.wallet.embers += 50;
          engineA.dispatch({ type: 'TERRAFORM_TILE', tool: 'raise_hill', tx: cx + 7, ty: cy + 2 });
          engineA.dispatch({
            type: 'TERRAFORM_TILE',
            tool: 'sculpt_water',
            tx: cx - 7,
            ty: cy + 3,
          });
          engineA.stepFixed(preTicks);

          const code = await exportSaveCodeAsync(engineA.getState());
          expect(code.startsWith('HH5.')).toBe(true);

          const decoded = await importSaveCodeAsync(
            code,
            DEFAULT_CONTENT,
            generateIslandV4,
            createWorldState,
          );
          expect(decoded).not.toBeNull();
          expect(decoded!.state.saveVersion).toBe(5);
          expect(decoded!.state.sandboxRules.creativeFreeBuild).toBe(rulesPatch.creativeFreeBuild);
          expect(decoded!.state.sandboxRules.weatherIntensity).toBe(rulesPatch.weatherIntensity);
          expect(decoded!.state.sandboxRules.timeFlow).toBe(rulesPatch.timeFlow);

          const preChecksum = computeStateChecksum(stA);
          const hydratedChecksum = computeStateChecksum(decoded!.state);
          expect(hydratedChecksum, 'HH5. raw codec hydration checksum must match pre-export state').toBe(
            preChecksum,
          );

          // Verify terraformed elevation/water and villager minds survive round-trip identically
          const hillIdx = stA.world.tileIndex(cx + 7, cy + 2);
          const pondIdx = stA.world.tileIndex(cx - 7, cy + 3);
          expect(decoded!.state.world.grid.elevation[hillIdx]).toBeCloseTo(
            stA.world.grid.elevation[hillIdx],
            2,
          );
          expect(decoded!.state.world.grid.terrainId[pondIdx]).toBe(
            stA.world.grid.terrainId[pondIdx],
          );
          expect(decoded!.state.villagers.size).toBe(stA.villagers.size);
          for (const [vid, origV] of stA.villagers.entries()) {
            const decV = decoded!.state.villagers.get(vid)!;
            expect(decV).toBeDefined();
            expect(decV.needs).toEqual(origV.needs);
            expect(decV.activeWish?.objectiveText).toBe(origV.activeWish?.objectiveText);
          }

          // Double round-trip idempotence: encode -> decode -> encode -> decode === identical checksum
          const code2 = await exportSaveCodeAsync(decoded!.state);
          const decoded2 = await importSaveCodeAsync(
            code2,
            DEFAULT_CONTENT,
            generateIslandV4,
            createWorldState,
          );
          expect(decoded2).not.toBeNull();
          expect(computeStateChecksum(decoded2!.state)).toBe(preChecksum);

          // Restored engine advances cleanly with zero NaNs or chemistry invariant violations
          const engineB = new SimulationEngine(
            decoded!.state,
            DEFAULT_CONTENT,
            createFullSystemBundle(),
            new SimulationEventBus(),
          );
          engineB.stepFixed(120);
          assertNoNaNOrNegativeResources(engineB);
          assertChemistryInvariants(engineB);
        },
      ),
      { numRuns: 6 },
    );
  });
});
