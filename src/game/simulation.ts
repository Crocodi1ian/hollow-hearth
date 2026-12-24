import {
  BERRY_THICKET_EMBERS,
  BERRY_THICKET_SEED_CHANCE,
  BOSS_SUMMON_INTERVAL,
  BREW_DEFS,
  CABIN_T3_DAMAGE_BONUS,
  CABIN_T4_WARD_DAMAGE,
  CABIN_T4_WARD_INTERVAL,
  CABIN_T4_WARD_RANGE,
  CABIN_TIERS,
  CAT_BASE_DROP_SEARCH,
  CAT_PET_EMBERS,
  CAT_PET_WARMTH,
  CAT_ZOOMIES_COOLDOWN,
  CAT_ZOOMIES_DAMAGE,
  CAT_ZOOMIES_DROP_SEARCH,
  CAT_ZOOMIES_SWIPE_RANGE,
  createDefaultOnboardingState,
  CROP_DEFS,
  DAWN_WARMTH_DECAY,
  DROP_COLLECT_RADIUS,
  FERTILE_GLADE_BONUS_EMBERS,
  FERTILE_GLADE_DOUBLE_CHANCE,
  getNightModifier,
  getSalvageRefund,
  getStructureStats,
  getUpgradeCost,
  getWaveForNight,
  HOLLOW_STUMP_DAWN_STONE,
  HOLLOW_STUMP_DAWN_WOOD,
  HOLLOW_STUMP_WARMTH_DECAY_REDUCTION,
  isReservedTrailTile,
  LANDMARK_DEFS,
  MONSTER_DEFS,
  MOONBLOOM_LIGHT_RADIUS,
  MOONBLOOM_SLOW_AMOUNT,
  MOONBLOOM_SLOW_RADIUS,
  nextRand,
  OBSTACLE_DEFS,
  RECOMMENDED_NORTH_BUILD_COORDS,
  REPAIR_HP_GAIN,
  REPAIR_WOOD_COST,
  SPARK_COOLDOWN,
  SPARK_DAMAGE,
  SPARK_SPEED,
  STARTER_EMPTY_PLOT_COORD,
  STARTER_LOG_COORD,
  STARTER_RIPE_PUMPKIN_COORD,
  STOKE_EMBER_FALLBACK_COST,
  STOKE_WARMTH_GAIN,
  STOKE_WOOD_COST,
  STRUCTURE_DEFS,
  TOASTY_SPARK_DAMAGE,
  TOASTY_SPARK_SPLASH_RADIUS,
  TORCH_AURA_RADIUS,
  WAYSTONE_EMBER_DROP_BONUS,
  WAYSTONE_RANGE_BONUS,
  WAYSTONE_RANGE_RADIUS,
  WISHING_WELL_ENERGY_GAIN,
  WISHING_WELL_WATER_COUNT,
} from './config.ts';
import {
  getCachedFlowField,
  getNextMoveStep,
  invalidateFlowFieldCache,
  traceFlowPath,
  wouldBlockAnyGate,
} from './pathfinding.ts';
import {
  ActionReason,
  ActionResult,
  BrewType,
  CABIN_BOUNDS,
  COLS,
  CropType,
  DawnSummary,
  FOREST_GATES,
  GameEvent,
  GameState,
  GateDirection,
  GridCoord,
  LandmarkType,
  LightSource,
  Monster,
  MonsterType,
  NightModifier,
  ObstacleType,
  OnboardingStep,
  ProjectileKind,
  ResourceCost,
  ROWS,
  StructureInstance,
  StructureType,
  Tile,
  TowerTargeting,
  WarmthTier,
} from './types.ts';

const MAX_PENDING_EVENTS = 300;
const SEED_FALLBACK_ORDER: readonly CropType[] = ['pumpkin', 'wispberry', 'boneturnip', 'moonbloom'];
const TARGETING_CYCLE: readonly TowerTargeting[] = ['closest', 'strongest', 'fastest'];

export interface OnboardingMeta {
  step: OnboardingStep;
  stepNumber: number;
  totalDay1Steps: number;
  title: string;
  detail: string;
  targetCoord: GridCoord | null;
  targetCat: boolean;
  focusControl: 'build_btn' | 'dusk_bell' | 'cabin_btn' | null;
  recommendedBuildCoords: readonly GridCoord[];
  showNorthLaneHint: boolean;
}

export interface WaveGatePreview {
  gateIndex: number;
  direction: GateDirection;
  label: string;
  counts: Partial<Record<MonsterType, number>>;
  total: number;
  hasFlying: boolean;
  hasBoss: boolean;
}

export interface WavePreview {
  nightNumber: number;
  modifier: NightModifier;
  totalMonsters: number;
  gates: readonly WaveGatePreview[];
  countsByType: Partial<Record<MonsterType, number>>;
  hasFlying: boolean;
  hasBoss: boolean;
  tip: string;
}

export interface LanePathPreview {
  gateIndex: number;
  direction: GateDirection;
  points: readonly { x: number; y: number }[];
}

export type TileHintAction =
  | 'harvest'
  | 'water'
  | 'plant'
  | 'till'
  | 'chop'
  | 'mine'
  | 'clear_bramble'
  | 'open_cabin'
  | 'inspect_structure'
  | 'restore_landmark'
  | 'use_landmark'
  | 'inspect_landmark'
  | 'pet_cat'
  | 'build'
  | 'spark'
  | 'none';

export interface TileActionHint {
  action: TileHintAction;
  label: string;
  sublabel?: string;
  energyCost: number;
  cost?: ResourceCost;
  affordable: boolean;
  reason?: ActionReason;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function isInBounds(col: number, row: number): boolean {
  return (
    Number.isInteger(col) &&
    Number.isInteger(row) &&
    col >= 0 &&
    col < COLS &&
    row >= 0 &&
    row < ROWS
  );
}

export function isCabinTile(col: number, row: number): boolean {
  return (
    col >= CABIN_BOUNDS.minCol &&
    col < CABIN_BOUNDS.maxCol &&
    row >= CABIN_BOUNDS.minRow &&
    row < CABIN_BOUNDS.maxRow
  );
}

export function getTile(state: GameState, col: number, row: number): Tile | null {
  if (!isInBounds(col, row)) {
    return null;
  }
  return state.tiles[row][col];
}

export function getWarmthTier(warmth: number): WarmthTier {
  if (warmth >= 70) return 'toasty';
  if (warmth >= 35) return 'cozy';
  return 'chilly';
}

export function canAfford(state: GameState, cost: ResourceCost): boolean {
  if ((cost.wood ?? 0) > state.resources.wood) return false;
  if ((cost.stone ?? 0) > state.resources.stone) return false;
  if ((cost.embers ?? 0) > state.resources.embers) return false;
  if ((cost.pumpkins ?? 0) > state.inventory.pumpkins) return false;
  if ((cost.ghostberries ?? 0) > state.inventory.ghostberries) return false;
  if ((cost.moonblooms ?? 0) > state.inventory.moonblooms) return false;
  return true;
}

function spendCost(state: GameState, cost: ResourceCost): void {
  if (cost.wood) state.resources.wood = Math.max(0, state.resources.wood - cost.wood);
  if (cost.stone) state.resources.stone = Math.max(0, state.resources.stone - cost.stone);
  if (cost.embers) state.resources.embers = Math.max(0, state.resources.embers - cost.embers);
  if (cost.pumpkins) state.inventory.pumpkins = Math.max(0, state.inventory.pumpkins - cost.pumpkins);
  if (cost.ghostberries) {
    state.inventory.ghostberries = Math.max(0, state.inventory.ghostberries - cost.ghostberries);
  }
  if (cost.moonblooms) {
    state.inventory.moonblooms = Math.max(0, state.inventory.moonblooms - cost.moonblooms);
  }
}

function emitEvent(state: GameState, event: Omit<GameEvent, 'id'>): void {
  state.events.push({ id: state.nextEntityId++, ...event });
  if (state.events.length > MAX_PENDING_EVENTS) {
    state.events.splice(0, state.events.length - MAX_PENDING_EVENTS);
  }
}

export function drainEvents(state: GameState): GameEvent[] {
  if (state.events.length === 0) return [];
  const drained = state.events.slice();
  state.events.length = 0;
  return drained;
}

export function isLandmarkRestored(state: GameState, type: LandmarkType): boolean {
  const def = LANDMARK_DEFS[type];
  const tile = getTile(state, def.col, def.row);
  return tile?.landmark?.type === type && tile.landmark.restored === true;
}

function getWaystoneRangeMultiplier(state: GameState, col: number, row: number): number {
  if (!isLandmarkRestored(state, 'waystone')) return 1.0;
  const def = LANDMARK_DEFS.waystone;
  const dist = Math.hypot(col - def.col, row - def.row);
  return dist <= WAYSTONE_RANGE_RADIUS ? 1 + WAYSTONE_RANGE_BONUS : 1.0;
}

function recomputeOnboardingStep(state: GameState): void {
  const ob = state.onboarding;
  if (!ob.active || ob.dismissed) {
    ob.active = false;
    ob.step = 'complete';
    return;
  }

  const prevStep = ob.step;
  const f = ob.completedFlags;
  let nextStep: OnboardingStep = 'complete';

  if (state.day === 1) {
    if (state.phase === 'day') {
      if (!f.harvested) {
        nextStep = 'harvest_crop';
      } else if (!f.planted || !f.watered) {
        nextStep = 'plant_and_water';
      } else if (!f.clearedObstacle) {
        nextStep = 'clear_obstacle';
      } else if (!f.pettedCat) {
        nextStep = 'pet_cat';
      } else if (!f.builtTower) {
        nextStep = 'build_tower';
      } else {
        nextStep = 'start_night';
      }
    } else if (state.phase === 'night') {
      nextStep = f.castSpark ? 'day2_expand' : 'cast_spark';
    } else {
      // dawn_summary at end of Night 1
      nextStep = f.day2Explored ? 'complete' : 'day2_expand';
    }
  } else if (
    state.day === 2 &&
    (state.phase === 'day' || state.phase === 'dawn_summary') &&
    !f.day2Explored
  ) {
    nextStep = 'day2_expand';
  } else {
    nextStep = 'complete';
  }

  ob.step = nextStep;
  if (nextStep === 'complete') {
    ob.active = false;
  }

  if (nextStep !== prevStep) {
    emitEvent(state, {
      kind: 'onboarding_step',
      x: CABIN_BOUNDS.centerX,
      y: CABIN_BOUNDS.centerY,
      color: '#ffe57f',
    });
  }
}

function findNearestTileMatching(
  state: GameState,
  predicate: (tile: Tile) => boolean,
  preferred?: GridCoord,
): GridCoord | null {
  if (preferred) {
    const prefTile = getTile(state, preferred.col, preferred.row);
    if (prefTile && predicate(prefTile)) {
      return { col: prefTile.col, row: prefTile.row };
    }
  }
  let best: GridCoord | null = null;
  let bestDist = Infinity;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const tile = state.tiles[r][c];
      if (!predicate(tile)) continue;
      const d = Math.hypot(c + 0.5 - CABIN_BOUNDS.centerX, r + 0.5 - CABIN_BOUNDS.centerY);
      if (d < bestDist) {
        bestDist = d;
        best = { col: c, row: r };
      }
    }
  }
  return best;
}

export function getOnboardingMeta(state: GameState): OnboardingMeta | null {
  const ob = state.onboarding;
  if (!ob.active || ob.dismissed || ob.step === 'complete') {
    return null;
  }
  if (state.phase === 'dawn_summary') {
    return null;
  }

  switch (ob.step) {
    case 'harvest_crop': {
      const target = findNearestTileMatching(
        state,
        (t) => t.crop !== null && t.crop.growth >= t.crop.maxGrowth,
        STARTER_RIPE_PUMPKIN_COORD,
      );
      return {
        step: 'harvest_crop',
        stepNumber: 1,
        totalDay1Steps: 6,
        title: '1/6 · Harvest the ripe Pumpkin',
        detail: 'Click or tap the glowing ripe pumpkin for +10✨ and +1🎃 (0⚡ Energy!).',
        targetCoord: target,
        targetCat: false,
        focusControl: null,
        recommendedBuildCoords: [],
        showNorthLaneHint: false,
      };
    }

    case 'plant_and_water': {
      const needsWater = ob.completedFlags.planted && !ob.completedFlags.watered;
      const target = needsWater
        ? findNearestTileMatching(
            state,
            (t) => t.crop !== null && t.crop.growth < t.crop.maxGrowth && !t.crop.watered,
            STARTER_EMPTY_PLOT_COORD,
          )
        : findNearestTileMatching(
            state,
            (t) => t.kind === 'clearing' && t.tilled && t.crop === null && t.structure === null && t.obstacle === null,
            STARTER_EMPTY_PLOT_COORD,
          );
      return {
        step: 'plant_and_water',
        stepNumber: 2,
        totalDay1Steps: 6,
        title: needsWater ? '2/6 · Water your newly planted seed (0⚡)' : '2/6 · Plant & water a seed (0⚡)',
        detail: needsWater
          ? 'Tap the dry sprout once to water it — watered crops mature overnight!'
          : 'Tap an empty tilled garden plot to plant, then tap again to water for free.',
        targetCoord: target,
        targetCat: false,
        focusControl: null,
        recommendedBuildCoords: [],
        showNorthLaneHint: false,
      };
    }

    case 'clear_obstacle': {
      const target = findNearestTileMatching(
        state,
        (t) => t.obstacle !== null,
        STARTER_LOG_COORD,
      );
      return {
        step: 'clear_obstacle',
        stepNumber: 3,
        totalDay1Steps: 6,
        title: '3/6 · Chop the Fallen Log (+4🪵)',
        detail: 'Tap the log twice (1⚡ Energy per chop) to gather Wood for defenses.',
        targetCoord: target,
        targetCat: false,
        focusControl: null,
        recommendedBuildCoords: [],
        showNorthLaneHint: false,
      };
    }

    case 'pet_cat':
      return {
        step: 'pet_cat',
        stepNumber: 4,
        totalDay1Steps: 6,
        title: '4/6 · Pet Bramble on the porch',
        detail: 'Say hello to Bramble once each day for +5✨ Embers and +15🔥 Warmth.',
        targetCoord: null,
        targetCat: true,
        focusControl: null,
        recommendedBuildCoords: [],
        showNorthLaneHint: false,
      };

    case 'build_tower': {
      const openRecommended = RECOMMENDED_NORTH_BUILD_COORDS.filter((coord) => {
        const t = getTile(state, coord.col, coord.row);
        return t !== null && t.kind === 'clearing' && !t.obstacle && !t.crop && !t.structure && !t.landmark;
      });
      const target = openRecommended[0] ?? RECOMMENDED_NORTH_BUILD_COORDS[0];
      return {
        step: 'build_tower',
        stepNumber: 5,
        totalDay1Steps: 6,
        title: '5/6 · Build a Candle Turret by North Trail',
        detail: 'Switch to Build [B] and place a Candle Turret beside tonight’s glowing North Trail.',
        targetCoord: target,
        targetCat: false,
        focusControl: 'build_btn',
        recommendedBuildCoords: openRecommended.length > 0 ? openRecommended : RECOMMENDED_NORTH_BUILD_COORDS,
        showNorthLaneHint: true,
      };
    }

    case 'start_night':
      return {
        step: 'start_night',
        stepNumber: 6,
        totalDay1Steps: 6,
        title: '6/6 · Ring the Dusk Bell when ready!',
        detail: 'Tonight 5 Imps arrive from the North Trail. Press Start Night [N] whenever you are ready.',
        targetCoord: null,
        targetCat: false,
        focusControl: 'dusk_bell',
        recommendedBuildCoords: [],
        showNorthLaneHint: true,
      };

    case 'cast_spark': {
      if (state.phase !== 'night') return null;
      let targetCoord: GridCoord | null = null;
      let bestDist = Infinity;
      for (const m of state.monsters) {
        if (m.hp <= 0) continue;
        const d = Math.hypot(m.x - CABIN_BOUNDS.centerX, m.y - CABIN_BOUNDS.centerY);
        if (d < bestDist) {
          bestDist = d;
          targetCoord = { col: clamp(Math.floor(m.x), 0, COLS - 1), row: clamp(Math.floor(m.y), 0, ROWS - 1) };
        }
      }
      return {
        step: 'cast_spark',
        stepNumber: 0,
        totalDay1Steps: 6,
        title: 'Night · Click/Tap an Imp for Hearth Spark!',
        detail: 'Fling golden Hearth Sparks from your lantern to help your turret defend the cabin.',
        targetCoord,
        targetCat: false,
        focusControl: null,
        recommendedBuildCoords: [],
        showNorthLaneHint: false,
      };
    }

    case 'day2_expand': {
      if (state.phase !== 'day') return null;
      const nearestLandmark = findNearestTileMatching(
        state,
        (t) => t.landmark !== null && !t.landmark.restored,
      );
      return {
        step: 'day2_expand',
        stepNumber: 0,
        totalDay1Steps: 6,
        title: 'Day 2 · Visit Cabin Kitchen or restore a Landmark',
        detail: 'Open your Cabin [C] to brew Cider & upgrade, or pan outward to restore a woodland landmark!',
        targetCoord: nearestLandmark,
        targetCat: false,
        focusControl: 'cabin_btn',
        recommendedBuildCoords: [],
        showNorthLaneHint: false,
      };
    }

    default:
      return null;
  }
}

export function skipOnboarding(state: GameState): ActionResult {
  state.onboarding.active = false;
  state.onboarding.dismissed = true;
  state.onboarding.step = 'complete';
  return { ok: true };
}

export function restartOnboarding(state: GameState): ActionResult {
  if (state.day <= 1 && state.phase === 'day') {
    state.onboarding = createDefaultOnboardingState(false);
    // Re-check if starter ripe pumpkin is already gone so we don't stall on step 1
    const hasRipe = findNearestTileMatching(
      state,
      (t) => t.crop !== null && t.crop.growth >= t.crop.maxGrowth,
    );
    if (!hasRipe) {
      state.onboarding.completedFlags.harvested = true;
    }
    if (state.cat.pettedToday) {
      state.onboarding.completedFlags.pettedCat = true;
    }
    recomputeOnboardingStep(state);
  } else {
    state.onboarding = createDefaultOnboardingState(false);
    state.onboarding.completedFlags.harvested = true;
    state.onboarding.completedFlags.planted = true;
    state.onboarding.completedFlags.watered = true;
    state.onboarding.completedFlags.clearedObstacle = true;
    state.onboarding.completedFlags.pettedCat = true;
    state.onboarding.completedFlags.builtTower = true;
    state.onboarding.completedFlags.startedNight = true;
    state.onboarding.completedFlags.castSpark = true;
    state.onboarding.completedFlags.day2Explored = false;
    state.onboarding.active = true;
    state.onboarding.dismissed = false;
    state.onboarding.step = 'day2_expand';
  }
  return { ok: true };
}

export function notifyCabinOpened(state: GameState): void {
  if (state.onboarding.active && state.day >= 2) {
    state.onboarding.completedFlags.day2Explored = true;
    recomputeOnboardingStep(state);
  }
}

export function getUpcomingWavePreview(state: GameState): WavePreview {
  const nightNumber = state.day;
  const wave = getWaveForNight(nightNumber);
  const modifier = getNightModifier(nightNumber);

  const perGate = new Map<
    number,
    {
      counts: Partial<Record<MonsterType, number>>;
      total: number;
      hasFlying: boolean;
      hasBoss: boolean;
    }
  >();
  const countsByType: Partial<Record<MonsterType, number>> = {};
  let hasFlying = false;
  let hasBoss = false;

  for (const entry of wave) {
    const gateIdx = entry.gateIndex % FOREST_GATES.length;
    let bucket = perGate.get(gateIdx);
    if (!bucket) {
      bucket = { counts: {}, total: 0, hasFlying: false, hasBoss: false };
      perGate.set(gateIdx, bucket);
    }
    bucket.counts[entry.type] = (bucket.counts[entry.type] ?? 0) + 1;
    bucket.total += 1;
    if (MONSTER_DEFS[entry.type].flying) {
      bucket.hasFlying = true;
      hasFlying = true;
    }
    if (entry.type === 'stag_boss') {
      bucket.hasBoss = true;
      hasBoss = true;
    }
    countsByType[entry.type] = (countsByType[entry.type] ?? 0) + 1;
  }

  const gates: WaveGatePreview[] = [];
  for (const gate of FOREST_GATES) {
    const bucket = perGate.get(gate.index);
    if (!bucket || bucket.total === 0) continue;
    gates.push({
      gateIndex: gate.index,
      direction: gate.direction,
      label: gate.label,
      counts: bucket.counts,
      total: bucket.total,
      hasFlying: bucket.hasFlying,
      hasBoss: bucket.hasBoss,
    });
  }

  let tip = 'Fortify the active trails and keep the hearth Toasty for +15% tower haste!';
  if (hasBoss) {
    tip =
      modifier === 'blood_moon'
        ? 'Blood Moon! The Hollow Stag returns with fierce Hounds — focus Lantern Spires & Sparks!'
        : 'The Hollow Stag awakens on the North Trail! Focus Lantern Spires & Hearth Sparks (1.5× dmg).';
  } else if (modifier === 'harvest_moon') {
    tip = 'Harvest Moon! Swift Bats & Wisps ahead, but monsters drop +50% Embers!';
  } else if (nightNumber === 1) {
    tip = 'Hollow Imps march down the North Trail — build a Candle Turret nearby!';
  } else if (countsByType.hound) {
    tip = 'Bramble Hounds chew fences for 2× damage — upgrade barricades to Spiked Iron!';
  } else if (countsByType.wisp) {
    tip = 'Lantern Wisps resist normal fire — counter them with Lantern Spires & Hearth Sparks!';
  } else if (countsByType.mimic) {
    tip = 'Pumpkin Mimics are armored brutes that drop Stone — slow them with Bramble Snares!';
  } else if (hasFlying) {
    tip = 'Dusk Bats swoop right over fences — cover North & East approaches with towers!';
  }

  return {
    nightNumber,
    modifier,
    totalMonsters: wave.length,
    gates,
    countsByType,
    hasFlying,
    hasBoss,
    tip,
  };
}

export function getPreviewLanePaths(state: GameState): LanePathPreview[] {
  const preview = getUpcomingWavePreview(state);
  const field = getCachedFlowField(state);
  const paths: LanePathPreview[] = [];

  for (const gatePreview of preview.gates) {
    const gate = FOREST_GATES[gatePreview.gateIndex];
    if (!gate) continue;
    const points = traceFlowPath(field, gate.col, gate.row);
    paths.push({
      gateIndex: gate.index,
      direction: gate.direction,
      points,
    });
  }
  return paths;
}

function getScarecrowHarvestBonus(state: GameState, col: number, row: number): number {
  let best = 0;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const s = state.tiles[r][c].structure;
      if (s && s.type === 'scarecrow') {
        const stats = getStructureStats('scarecrow', s.level);
        const dist = Math.hypot(c - col, r - row);
        if (dist <= stats.auraRadius) {
          best = Math.max(best, stats.doubleHarvestBonus);
        }
      }
    }
  }
  return best;
}

function hasMonsterOnTile(state: GameState, col: number, row: number): boolean {
  const cx = col + 0.5;
  const cy = row + 0.5;
  for (const m of state.monsters) {
    if (m.hp <= 0) continue;
    if (
      (Math.floor(m.x) === col && Math.floor(m.y) === row) ||
      Math.hypot(m.x - cx, m.y - cy) < 0.65
    ) {
      return true;
    }
  }
  return false;
}

export function canBuildAt(
  state: GameState,
  col: number,
  row: number,
  type: StructureType,
): ActionResult {
  const tile = getTile(state, col, row);
  if (!tile) {
    return { ok: false, reason: 'out_of_bounds' };
  }
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  const def = STRUCTURE_DEFS[type];
  if (state.cabin.level < def.unlockCabinLevel) {
    return { ok: false, reason: 'cabin_level_required' };
  }
  if (tile.kind !== 'clearing') {
    return { ok: false, reason: 'invalid_tile' };
  }
  if (tile.landmark !== null) {
    return { ok: false, reason: 'landmark_present' };
  }
  if (tile.obstacle !== null) {
    return { ok: false, reason: 'obstacle_present' };
  }
  if (tile.crop !== null) {
    return { ok: false, reason: 'crop_present' };
  }
  if (tile.structure !== null) {
    return { ok: false, reason: 'occupied' };
  }
  if (hasMonsterOnTile(state, col, row)) {
    return { ok: false, reason: 'monster_present' };
  }
  if (type !== 'fence' && wouldBlockAnyGate(state, col, row)) {
    return { ok: false, reason: 'blocks_path' };
  }
  return { ok: true };
}

export function restoreLandmark(state: GameState, col: number, row: number): ActionResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  const tile = getTile(state, col, row);
  if (!tile) {
    return { ok: false, reason: 'out_of_bounds' };
  }
  if (!tile.landmark) {
    return { ok: false, reason: 'no_landmark' };
  }
  if (tile.landmark.restored) {
    return { ok: false, reason: 'landmark_already_restored' };
  }
  const def = LANDMARK_DEFS[tile.landmark.type];
  if (!canAfford(state, def.cost)) {
    return { ok: false, reason: 'insufficient_resources' };
  }

  spendCost(state, def.cost);
  tile.landmark.restored = true;
  tile.landmark.usedToday = false;
  tile.landmark.pulseTimer = 0.65;

  emitEvent(state, {
    kind: 'landmark_restore',
    x: col + 0.5,
    y: row + 0.5,
    landmarkType: tile.landmark.type,
    text: `${def.name} Restored!`,
    color: def.lightColor,
  });

  if (state.onboarding.active && state.day >= 2) {
    state.onboarding.completedFlags.day2Explored = true;
    recomputeOnboardingStep(state);
  }

  return { ok: true, reason: 'landmark_restored' };
}

export function useLandmark(state: GameState, col: number, row: number): ActionResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  const tile = getTile(state, col, row);
  if (!tile) {
    return { ok: false, reason: 'out_of_bounds' };
  }
  if (!tile.landmark) {
    return { ok: false, reason: 'no_landmark' };
  }
  if (!tile.landmark.restored) {
    return { ok: false, reason: 'landmark_not_restored' };
  }
  const def = LANDMARK_DEFS[tile.landmark.type];
  if (!def.interactiveDaily) {
    return { ok: false, reason: 'landmark_passive' };
  }
  if (tile.landmark.usedToday) {
    return { ok: false, reason: 'landmark_already_used' };
  }

  tile.landmark.usedToday = true;
  tile.landmark.pulseTimer = 0.55;

  if (tile.landmark.type === 'wishing_well') {
    const beforeEnergy = state.energy;
    state.energy = Math.min(state.maxEnergy, state.energy + WISHING_WELL_ENERGY_GAIN);
    const energyGained = state.energy - beforeEnergy;

    // Collect unwatered growing crops sorted by proximity to Cabin
    const dryCropTiles: Array<{ tile: Tile; dist: number }> = [];
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const t = state.tiles[r][c];
        if (t.crop && t.crop.growth < t.crop.maxGrowth && !t.crop.watered) {
          dryCropTiles.push({
            tile: t,
            dist: Math.hypot(c + 0.5 - CABIN_BOUNDS.centerX, r + 0.5 - CABIN_BOUNDS.centerY),
          });
        }
      }
    }
    dryCropTiles.sort((a, b) => a.dist - b.dist);
    const wateredCount = Math.min(WISHING_WELL_WATER_COUNT, dryCropTiles.length);
    for (let i = 0; i < wateredCount; i++) {
      const target = dryCropTiles[i].tile;
      if (target.crop) {
        target.crop.watered = true;
        target.crop.wateredBonus = true;
        emitEvent(state, {
          kind: 'water',
          x: target.col + 0.5,
          y: target.row + 0.5,
          color: '#6ec6ff',
        });
      }
    }

    const parts: string[] = [];
    if (energyGained > 0) parts.push(`+${energyGained}⚡`);
    if (wateredCount > 0) parts.push(`Watered ${wateredCount}`);
    if (parts.length === 0) parts.push('Moonlit Blessing!');

    emitEvent(state, {
      kind: 'landmark_use',
      x: col + 0.5,
      y: row + 0.5,
      landmarkType: 'wishing_well',
      text: parts.join(' '),
      color: def.lightColor,
      value: energyGained,
    });
    return { ok: true, reason: 'landmark_used' };
  }

  if (tile.landmark.type === 'berry_thicket') {
    state.inventory.ghostberries += 1;
    state.resources.embers += BERRY_THICKET_EMBERS;

    let bonusSeedName: string | null = null;
    if (nextRand(state) < BERRY_THICKET_SEED_CHANCE) {
      const unlocked: CropType[] =
        state.cabin.level >= 2
          ? ['pumpkin', 'wispberry', 'boneturnip', 'moonbloom']
          : ['pumpkin', 'wispberry', 'boneturnip'];
      const picked = unlocked[Math.floor(nextRand(state) * unlocked.length)];
      state.seeds[picked] += 1;
      bonusSeedName = CROP_DEFS[picked].name;
    }

    const label = bonusSeedName
      ? `+1🫐 +${BERRY_THICKET_EMBERS}✨ +1 Seed`
      : `+1🫐 +${BERRY_THICKET_EMBERS}✨`;

    emitEvent(state, {
      kind: 'landmark_use',
      x: col + 0.5,
      y: row + 0.5,
      landmarkType: 'berry_thicket',
      text: label,
      color: def.lightColor,
      value: BERRY_THICKET_EMBERS,
    });
    return { ok: true, reason: 'landmark_used' };
  }

  return { ok: false, reason: 'landmark_passive' };
}

export function performTileTap(state: GameState, col: number, row: number): ActionResult {
  const tile = getTile(state, col, row);
  if (!tile) {
    return { ok: false, reason: 'out_of_bounds' };
  }
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  if (state.phase === 'night') {
    return triggerHearthSpark(state, col + 0.5, row + 0.5);
  }

  if (tile.kind === 'cabin') {
    return { ok: true, reason: 'open_cabin' };
  }
  if (tile.kind !== 'clearing') {
    return { ok: false, reason: 'not_interactive' };
  }
  if (tile.landmark !== null) {
    const def = LANDMARK_DEFS[tile.landmark.type];
    if (tile.landmark.restored && def.interactiveDaily && !tile.landmark.usedToday) {
      return useLandmark(state, col, row);
    }
    return { ok: true, reason: 'inspect_landmark' };
  }
  if (tile.structure !== null) {
    return { ok: true, reason: 'inspect_structure' };
  }

  const wx = col + 0.5;
  const wy = row + 0.5;

  // 1. Obstacle clearing (1 energy per tap)
  if (tile.obstacle !== null) {
    if (state.energy < 1) {
      return { ok: false, reason: 'no_energy' };
    }
    state.energy -= 1;
    const obs = tile.obstacle;
    obs.hp -= 1;
    const obsDef = OBSTACLE_DEFS[obs.type];
    const eventKind =
      obs.type === 'wood' ? 'chop' : obs.type === 'stone' ? 'mine' : 'clear_bramble';

    if (obs.hp <= 0) {
      state.resources.wood += obsDef.woodYield;
      state.resources.stone += obsDef.stoneYield;
      state.resources.embers += obsDef.emberYield;
      state.seeds.pumpkin += obsDef.pumpkinSeedYield;
      tile.obstacle = null;
      invalidateFlowFieldCache(state);

      const parts: string[] = [];
      if (obsDef.woodYield > 0) parts.push(`+${obsDef.woodYield}🪵`);
      if (obsDef.stoneYield > 0) parts.push(`+${obsDef.stoneYield}🪨`);
      if (obsDef.emberYield > 0) parts.push(`+${obsDef.emberYield}✨`);
      if (obsDef.pumpkinSeedYield > 0) parts.push('+1 Seed');

      emitEvent(state, {
        kind: eventKind,
        x: wx,
        y: wy,
        text: parts.join(' '),
        color: '#ffd166',
        value: 1,
      });

      if (state.onboarding.active) {
        state.onboarding.completedFlags.clearedObstacle = true;
        recomputeOnboardingStep(state);
      }

      return { ok: true, reason: 'obstacle_cleared' };
    }

    emitEvent(state, {
      kind: eventKind,
      x: wx,
      y: wy,
      color: '#e0b07b',
      value: 0,
    });
    return { ok: true, reason: 'obstacle_damaged' };
  }

  // 2. Crop interactions (0 energy: harvest ripe -> water dry)
  if (tile.crop !== null) {
    const crop = tile.crop;
    if (crop.growth >= crop.maxGrowth) {
      const def = CROP_DEFS[crop.type];
      let doubleChance = getWarmthTier(state.cabin.warmth) === 'toasty' ? 0.2 : 0;
      doubleChance += getScarecrowHarvestBonus(state, col, row);
      const isFertile = tile.biome === 'fertile_glade';
      if (isFertile) {
        doubleChance += FERTILE_GLADE_DOUBLE_CHANCE;
      }
      const multiplier = nextRand(state) < Math.min(0.95, doubleChance) ? 2 : 1;

      const baseEmbers =
        def.harvestEmbers +
        (crop.type === 'boneturnip' && crop.wateredBonus ? def.wateredBonusEmbers : 0) +
        (isFertile ? FERTILE_GLADE_BONUS_EMBERS : 0);
      const embersGain = baseEmbers * multiplier;
      const stoneGain = def.harvestStone * multiplier;
      const itemGain = multiplier;

      state.inventory[def.inventoryKey] += itemGain;
      state.resources.embers += embersGain;
      state.resources.stone += stoneGain;

      let bonusSeed = 0;
      if (def.seedDropChance > 0 && nextRand(state) < def.seedDropChance) {
        state.seeds[crop.type] += 1;
        bonusSeed = 1;
      }

      if (def.regrows) {
        crop.growth = 1;
        crop.watered = false;
        crop.wateredBonus = false;
      } else {
        tile.crop = null;
      }

      const labelParts = [`+${embersGain}✨`];
      if (stoneGain > 0) labelParts.push(`+${stoneGain}🪨`);
      if (bonusSeed > 0) labelParts.push('+1 Seed');
      if (multiplier === 2) labelParts.unshift('2×!');

      emitEvent(state, {
        kind: 'harvest',
        x: wx,
        y: wy,
        text: labelParts.join(' '),
        color: multiplier === 2 ? '#ffe57f' : '#ffad4d',
        value: embersGain,
      });

      if (state.onboarding.active) {
        state.onboarding.completedFlags.harvested = true;
        recomputeOnboardingStep(state);
      }

      return { ok: true, reason: 'harvested' };
    }

    if (!crop.watered) {
      crop.watered = true;
      crop.wateredBonus = true;
      emitEvent(state, {
        kind: 'water',
        x: wx,
        y: wy,
        color: '#6ec6ff',
      });

      if (state.onboarding.active) {
        state.onboarding.completedFlags.watered = true;
        recomputeOnboardingStep(state);
      }

      return { ok: true, reason: 'watered' };
    }

    return { ok: false, reason: 'already_watered' };
  }

  // 3. Till grass (1 energy)
  if (!tile.tilled) {
    if (state.energy < 1) {
      return { ok: false, reason: 'no_energy' };
    }
    state.energy -= 1;
    tile.tilled = true;
    emitEvent(state, {
      kind: 'till',
      x: wx,
      y: wy,
      color: '#a67b5b',
    });
    return { ok: true, reason: 'tilled' };
  }

  // 4. Plant selected seed on empty tilled plot (0 energy)
  const seedType = state.selectedSeed;
  if (state.seeds[seedType] <= 0) {
    return { ok: false, reason: 'no_seeds' };
  }

  state.seeds[seedType] -= 1;
  tile.crop = {
    type: seedType,
    growth: 0,
    maxGrowth: CROP_DEFS[seedType].maxGrowth,
    watered: false,
    wateredBonus: false,
  };

  // Auto-switch away from 0-stock seed to another owned seed
  if (state.seeds[seedType] <= 0) {
    for (const fallback of SEED_FALLBACK_ORDER) {
      if (fallback !== seedType && state.seeds[fallback] > 0) {
        state.selectedSeed = fallback;
        break;
      }
    }
  }

  emitEvent(state, {
    kind: 'plant',
    x: wx,
    y: wy,
    color: '#88d498',
  });

  if (state.onboarding.active) {
    state.onboarding.completedFlags.planted = true;
    recomputeOnboardingStep(state);
  }

  return { ok: true, reason: 'planted' };
}

export function getTileActionHint(
  state: GameState,
  col: number,
  row: number,
  mode: 'tend' | 'build',
  selectedBuild: StructureType,
): TileActionHint {
  const tile = getTile(state, col, row);
  if (!tile || state.phase === 'dawn_summary') {
    return { action: 'none', label: '', energyCost: 0, affordable: false };
  }

  if (mode === 'build') {
    const def = STRUCTURE_DEFS[selectedBuild];
    const check = canBuildAt(state, col, row, selectedBuild);
    const affordable = canAfford(state, def.cost);
    if (!check.ok) {
      return {
        action: 'build',
        label: `Place ${def.name}`,
        sublabel:
          check.reason === 'blocks_path'
            ? 'Blocks forest trail — use Briar Fence'
            : check.reason === 'cabin_level_required'
              ? `Requires Cabin Tier ${def.unlockCabinLevel}`
              : check.reason === 'obstacle_present'
                ? 'Clear obstacle first'
                : check.reason === 'crop_present'
                  ? 'Harvest crop first'
                  : check.reason === 'landmark_present'
                    ? 'Occupied by woodland landmark'
                    : check.reason === 'occupied'
                      ? 'Tile already occupied'
                      : check.reason === 'monster_present'
                        ? 'Monster on tile'
                        : 'Cannot build here',
        energyCost: 0,
        cost: def.cost,
        affordable: false,
        reason: check.reason,
      };
    }
    return {
      action: 'build',
      label: `Build ${def.name}`,
      sublabel: affordable ? def.description : 'Not enough resources',
      energyCost: 0,
      cost: def.cost,
      affordable,
      reason: affordable ? undefined : 'insufficient_resources',
    };
  }

  if (state.phase === 'night') {
    const cx = col + 0.5;
    const cy = row + 0.5;
    const hasNearMonster = state.monsters.some(
      (m) => m.hp > 0 && Math.hypot(m.x - cx, m.y - cy) <= 2.5,
    );
    if (hasNearMonster) {
      const toasty = getWarmthTier(state.cabin.warmth) === 'toasty';
      return {
        action: 'spark',
        label: toasty ? 'Empowered Hearth Spark (18 Dmg Splash)' : 'Fling Hearth Spark (14 Dmg)',
        sublabel: state.sparkCooldown > 0 ? 'Recharging...' : 'Click to strike',
        energyCost: 0,
        affordable: state.sparkCooldown <= 0,
        reason: state.sparkCooldown > 0 ? 'cooldown' : undefined,
      };
    }
    if (tile.kind === 'cabin') {
      return { action: 'open_cabin', label: 'Cabin Hearth', sublabel: 'Stoke, repair, or brew', energyCost: 0, affordable: true };
    }
    if (tile.structure) {
      return {
        action: 'inspect_structure',
        label: `${STRUCTURE_DEFS[tile.structure.type].name} (Lv ${tile.structure.level})`,
        sublabel: 'Click to inspect or upgrade',
        energyCost: 0,
        affordable: true,
      };
    }
    return { action: 'none', label: '', energyCost: 0, affordable: false };
  }

  // Daytime Tend hints
  if (tile.kind === 'cabin') {
    return {
      action: 'open_cabin',
      label: 'Open Cabin Hearth',
      sublabel: 'Stoke fire, brew treats & upgrade',
      energyCost: 0,
      affordable: true,
    };
  }

  if (tile.kind !== 'clearing') {
    return { action: 'none', label: '', energyCost: 0, affordable: false };
  }

  if (tile.landmark) {
    const def = LANDMARK_DEFS[tile.landmark.type];
    if (!tile.landmark.restored) {
      const affordable = canAfford(state, def.cost);
      return {
        action: 'restore_landmark',
        label: `Restore ${def.name}`,
        sublabel: def.shortBenefit,
        energyCost: 0,
        cost: def.cost,
        affordable,
        reason: affordable ? undefined : 'insufficient_resources',
      };
    }
    if (def.interactiveDaily && !tile.landmark.usedToday) {
      return {
        action: 'use_landmark',
        label:
          tile.landmark.type === 'wishing_well'
            ? `Draw Water (${def.shortBenefit})`
            : `Forage ${def.name}`,
        sublabel: 'Free daily blessing (0⚡)',
        energyCost: 0,
        affordable: true,
      };
    }
    return {
      action: 'inspect_landmark',
      label: def.name,
      sublabel: def.interactiveDaily ? 'Already used today — resets at Dawn' : def.shortBenefit,
      energyCost: 0,
      affordable: true,
    };
  }

  if (tile.structure) {
    return {
      action: 'inspect_structure',
      label: `${STRUCTURE_DEFS[tile.structure.type].name} (Lv ${tile.structure.level})`,
      sublabel: 'Click to upgrade, retarget, or salvage',
      energyCost: 0,
      affordable: true,
    };
  }

  if (tile.obstacle) {
    const obsDef = OBSTACLE_DEFS[tile.obstacle.type];
    const action: TileHintAction =
      tile.obstacle.type === 'wood'
        ? 'chop'
        : tile.obstacle.type === 'stone'
          ? 'mine'
          : 'clear_bramble';
    const verb =
      tile.obstacle.type === 'wood'
        ? 'Chop'
        : tile.obstacle.type === 'stone'
          ? 'Mine'
          : 'Clear';
    const yields: string[] = [];
    if (obsDef.woodYield > 0) yields.push(`+${obsDef.woodYield}🪵`);
    if (obsDef.stoneYield > 0) yields.push(`+${obsDef.stoneYield}🪨`);
    if (obsDef.emberYield > 0) yields.push(`+${obsDef.emberYield}✨`);
    if (obsDef.pumpkinSeedYield > 0) yields.push('+1 Seed');
    return {
      action,
      label: `${verb} ${obsDef.name}`,
      sublabel: `${tile.obstacle.hp}/${tile.obstacle.maxHp} hits · ${yields.join(' ')}`,
      energyCost: 1,
      affordable: state.energy >= 1,
      reason: state.energy >= 1 ? undefined : 'no_energy',
    };
  }

  if (tile.crop) {
    const def = CROP_DEFS[tile.crop.type];
    if (tile.crop.growth >= tile.crop.maxGrowth) {
      const fertileBonus = tile.biome === 'fertile_glade' ? ' · Fertile +2✨ & +25% 2×' : '';
      return {
        action: 'harvest',
        label: `Harvest ${def.name}`,
        sublabel: `+${def.harvestEmbers + (tile.biome === 'fertile_glade' ? FERTILE_GLADE_BONUS_EMBERS : 0)}✨${def.harvestStone > 0 ? ` +${def.harvestStone}🪨` : ''}${fertileBonus}`,
        energyCost: 0,
        affordable: true,
      };
    }
    if (!tile.crop.watered) {
      return {
        action: 'water',
        label: `Water ${def.name}`,
        sublabel: '0⚡ · Matures overnight',
        energyCost: 0,
        affordable: true,
      };
    }
    return {
      action: 'none',
      label: `${def.name} (Watered)`,
      sublabel: `Stage ${tile.crop.growth}/${tile.crop.maxGrowth} · Grows at Dawn`,
      energyCost: 0,
      affordable: false,
      reason: 'already_watered',
    };
  }

  if (!tile.tilled) {
    const fertileSub =
      tile.biome === 'fertile_glade'
        ? 'Fertile Glade (+2✨ & +25% 2× harvest!)'
        : 'Prepare soil for crops';
    return {
      action: 'till',
      label: 'Till Soil',
      sublabel: fertileSub,
      energyCost: 1,
      affordable: state.energy >= 1,
      reason: state.energy >= 1 ? undefined : 'no_energy',
    };
  }

  const seedDef = CROP_DEFS[state.selectedSeed];
  const hasSeed = state.seeds[state.selectedSeed] > 0;
  return {
    action: 'plant',
    label: `Plant ${seedDef.name}`,
    sublabel: hasSeed
      ? `0⚡ · ${state.seeds[state.selectedSeed]} in pouch`
      : `Out of ${seedDef.name} seeds (Buy ${seedDef.seedCost}✨ below)`,
    energyCost: 0,
    affordable: hasSeed,
    reason: hasSeed ? undefined : 'no_seeds',
  };
}

export function buySeed(state: GameState, crop: CropType): ActionResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  const def = CROP_DEFS[crop];
  if (state.cabin.level < def.unlockCabinLevel) {
    return { ok: false, reason: 'cabin_level_required' };
  }
  if (state.resources.embers < def.seedCost) {
    return { ok: false, reason: 'insufficient_resources' };
  }
  state.resources.embers -= def.seedCost;
  state.seeds[crop] += 1;
  return { ok: true };
}

export function buildStructure(
  state: GameState,
  col: number,
  row: number,
  type: StructureType,
): ActionResult {
  const check = canBuildAt(state, col, row, type);
  if (!check.ok) {
    return check;
  }

  const def = STRUCTURE_DEFS[type];
  if (!canAfford(state, def.cost)) {
    return { ok: false, reason: 'insufficient_resources' };
  }

  spendCost(state, def.cost);
  const tile = state.tiles[row][col];
  tile.tilled = false;

  const stats = getStructureStats(type, 1);
  tile.structure = {
    id: state.nextEntityId++,
    type,
    level: 1,
    hp: stats.maxHp,
    maxHp: stats.maxHp,
    cooldown: 0,
    lastAngle: 0,
    pulseTimer: 0.25,
    targeting: 'closest',
  };
  invalidateFlowFieldCache(state);

  emitEvent(state, {
    kind: 'build',
    x: col + 0.5,
    y: row + 0.5,
    structureType: type,
    text: def.name,
    color: '#ffd166',
  });

  if (state.onboarding.active && def.category === 'tower') {
    state.onboarding.completedFlags.builtTower = true;
    recomputeOnboardingStep(state);
  }

  return { ok: true };
}

export function upgradeStructure(state: GameState, col: number, row: number): ActionResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  const tile = getTile(state, col, row);
  if (!tile || !tile.structure) {
    return { ok: false, reason: 'no_structure' };
  }
  const structure = tile.structure;
  const cost = getUpgradeCost(structure.type, structure.level);
  if (!cost) {
    return { ok: false, reason: 'max_level' };
  }
  if (!canAfford(state, cost)) {
    return { ok: false, reason: 'insufficient_resources' };
  }

  spendCost(state, cost);
  structure.level += 1;
  const newStats = getStructureStats(structure.type, structure.level);
  const hpGain = newStats.maxHp - structure.maxHp;
  structure.maxHp = newStats.maxHp;
  structure.hp = Math.min(structure.maxHp, structure.hp + hpGain + Math.round(newStats.maxHp * 0.25));
  structure.pulseTimer = 0.35;

  emitEvent(state, {
    kind: 'upgrade',
    x: col + 0.5,
    y: row + 0.5,
    structureType: structure.type,
    text: `Lv ${structure.level}!`,
    color: '#ffe57f',
    value: structure.level,
  });
  return { ok: true };
}

export function cycleTowerTargeting(state: GameState, col: number, row: number): ActionResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  const tile = getTile(state, col, row);
  if (!tile || !tile.structure) {
    return { ok: false, reason: 'no_structure' };
  }
  const s = tile.structure;
  if (s.type !== 'candle' && s.type !== 'pumpkin_cannon' && s.type !== 'lantern_spire') {
    return { ok: false, reason: 'invalid_tile' };
  }
  const idx = TARGETING_CYCLE.indexOf(s.targeting);
  s.targeting = TARGETING_CYCLE[(idx + 1) % TARGETING_CYCLE.length];
  return { ok: true };
}

export function salvageStructure(state: GameState, col: number, row: number): ActionResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  const tile = getTile(state, col, row);
  if (!tile || !tile.structure) {
    return { ok: false, reason: 'no_structure' };
  }
  const structure = tile.structure;
  const refund = getSalvageRefund(structure.type, structure.level);

  state.resources.wood += refund.wood ?? 0;
  state.resources.stone += refund.stone ?? 0;
  state.resources.embers += refund.embers ?? 0;
  state.inventory.pumpkins += refund.pumpkins ?? 0;

  tile.structure = null;
  invalidateFlowFieldCache(state);

  emitEvent(state, {
    kind: 'salvage',
    x: col + 0.5,
    y: row + 0.5,
    structureType: structure.type,
    text: 'Salvaged',
    color: '#d9a066',
  });
  return { ok: true };
}

export function stokeHearth(state: GameState): ActionResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  if (state.cabin.warmth >= state.cabin.maxWarmth) {
    return { ok: false, reason: 'already_full_warmth' };
  }

  if (state.resources.wood >= STOKE_WOOD_COST) {
    state.resources.wood -= STOKE_WOOD_COST;
  } else if (state.resources.embers >= STOKE_EMBER_FALLBACK_COST) {
    state.resources.embers -= STOKE_EMBER_FALLBACK_COST;
  } else {
    return { ok: false, reason: 'insufficient_resources' };
  }

  state.cabin.warmth = Math.min(state.cabin.maxWarmth, state.cabin.warmth + STOKE_WARMTH_GAIN);
  emitEvent(state, {
    kind: 'stoke',
    x: CABIN_BOUNDS.centerX,
    y: CABIN_BOUNDS.centerY,
    text: `+${STOKE_WARMTH_GAIN}🔥`,
    color: '#ff9e42',
    value: STOKE_WARMTH_GAIN,
  });
  return { ok: true };
}

export function repairCabin(state: GameState): ActionResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  if (state.cabin.hp >= state.cabin.maxHp) {
    return { ok: false, reason: 'already_full_hp' };
  }
  if (state.resources.wood < REPAIR_WOOD_COST) {
    return { ok: false, reason: 'insufficient_resources' };
  }

  state.resources.wood -= REPAIR_WOOD_COST;
  const before = state.cabin.hp;
  state.cabin.hp = Math.min(state.cabin.maxHp, state.cabin.hp + REPAIR_HP_GAIN);
  const healed = state.cabin.hp - before;

  emitEvent(state, {
    kind: 'repair',
    x: CABIN_BOUNDS.centerX,
    y: CABIN_BOUNDS.centerY,
    text: `+${healed} HP`,
    color: '#88d498',
    value: healed,
  });
  return { ok: true };
}

export function upgradeCabin(state: GameState): ActionResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  if (state.cabin.level >= CABIN_TIERS.length) {
    return { ok: false, reason: 'max_level' };
  }
  const nextTier = CABIN_TIERS[state.cabin.level];
  if (!nextTier.cost || !canAfford(state, nextTier.cost)) {
    return { ok: false, reason: 'insufficient_resources' };
  }

  spendCost(state, nextTier.cost);
  const hpDelta = nextTier.maxHp - state.cabin.maxHp;
  const energyDelta = nextTier.maxEnergy - state.maxEnergy;

  state.cabin.level = nextTier.level;
  state.cabin.maxHp = nextTier.maxHp;
  state.cabin.hp = Math.min(state.cabin.maxHp, state.cabin.hp + hpDelta + 20);
  state.maxEnergy = nextTier.maxEnergy;
  state.energy = Math.min(state.maxEnergy, state.energy + energyDelta);

  emitEvent(state, {
    kind: 'cabin_upgrade',
    x: CABIN_BOUNDS.centerX,
    y: CABIN_BOUNDS.centerY,
    text: nextTier.name,
    color: '#ffe57f',
    value: nextTier.level,
  });

  if (state.onboarding.active && state.day >= 2) {
    state.onboarding.completedFlags.day2Explored = true;
    recomputeOnboardingStep(state);
  }

  return { ok: true };
}

export function brewRecipe(state: GameState, brew: BrewType): ActionResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  if (brew === 'incense' && state.buffs.incenseBuff) {
    return { ok: false, reason: 'already_active' };
  }
  if (brew === 'cider' && state.buffs.ciderBuff && state.energy >= state.maxEnergy) {
    return { ok: false, reason: 'already_active' };
  }
  if (brew === 'jam' && state.buffs.catZoomies && state.cabin.hp >= state.cabin.maxHp) {
    return { ok: false, reason: 'already_active' };
  }
  const def = BREW_DEFS[brew];
  if (!canAfford(state, def.cost)) {
    return { ok: false, reason: 'insufficient_resources' };
  }
  spendCost(state, def.cost);

  if (brew === 'cider') {
    state.energy = state.maxEnergy;
    state.buffs.ciderBuff = true;
  } else if (brew === 'jam') {
    state.cabin.hp = Math.min(state.cabin.maxHp, state.cabin.hp + 55);
    state.buffs.catZoomies = true;
  } else if (brew === 'incense') {
    state.buffs.incenseBuff = true;
  }

  emitEvent(state, {
    kind: 'brew',
    x: CABIN_BOUNDS.centerX,
    y: CABIN_BOUNDS.centerY,
    text: def.name,
    color: '#d9a7ff',
  });

  if (state.onboarding.active && state.day >= 2) {
    state.onboarding.completedFlags.day2Explored = true;
    recomputeOnboardingStep(state);
  }

  return { ok: true };
}

export function petCat(state: GameState): ActionResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  state.cat.moodTimer = 3.0;
  if (!state.cat.pettedToday) {
    state.cat.pettedToday = true;
    state.resources.embers += CAT_PET_EMBERS;
    state.cabin.warmth = Math.min(state.cabin.maxWarmth, state.cabin.warmth + CAT_PET_WARMTH);

    // Bramble Lucky Paw: at Cabin Tier 2+, gift 1 bonus seed (50% pumpkin, 30% wispberry, 20% boneturnip)
    let luckySeedLabel = '';
    if (state.cabin.level >= 2) {
      const roll = nextRand(state);
      const gift: CropType = roll < 0.5 ? 'pumpkin' : roll < 0.8 ? 'wispberry' : 'boneturnip';
      state.seeds[gift] += 1;
      luckySeedLabel = ' +1 Seed';
    }

    emitEvent(state, {
      kind: 'pet_cat',
      x: state.cat.x,
      y: state.cat.y,
      text: `+${CAT_PET_EMBERS}✨ +${CAT_PET_WARMTH}🔥${luckySeedLabel}`,
      color: '#ff9ebb',
      value: CAT_PET_EMBERS,
    });

    if (state.onboarding.active) {
      state.onboarding.completedFlags.pettedCat = true;
      recomputeOnboardingStep(state);
    }

    return { ok: true, reason: 'first_pet_bonus' };
  }

  emitEvent(state, {
    kind: 'pet_cat',
    x: state.cat.x,
    y: state.cat.y,
    text: 'Purrr~',
    color: '#ff9ebb',
    value: 0,
  });

  if (state.onboarding.active) {
    state.onboarding.completedFlags.pettedCat = true;
    recomputeOnboardingStep(state);
  }

  return { ok: true, reason: 'purr' };
}

export function startNight(state: GameState): ActionResult {
  if (state.phase !== 'day') {
    return { ok: false, reason: 'not_day' };
  }

  state.phase = 'night';
  state.dayTimeLeft = 0;
  state.nightPaused = false;
  state.nightModifier = getNightModifier(state.day);
  state.monsters = [];
  state.projectiles = [];
  state.drops = [];
  state.sparkCooldown = 0;
  state.cabin.wardCooldown = 0.8;

  const wave = getWaveForNight(state.day);
  state.waveQueue = wave.map((entry) => ({ ...entry }));
  state.nightStats = {
    elapsed: 0,
    monstersDefeated: 0,
    embersCollected: 0,
    bossDefeated: false,
    totalWaveMonsters: wave.length,
  };

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const s = state.tiles[r][c].structure;
      if (s) {
        s.cooldown = 0;
      }
    }
  }

  if (state.onboarding.active) {
    state.onboarding.completedFlags.startedNight = true;
    if (state.day >= 2) {
      state.onboarding.completedFlags.day2Explored = true;
    }
    recomputeOnboardingStep(state);
  }

  const label =
    state.nightModifier === 'harvest_moon'
      ? `Night ${state.day} · Harvest Moon`
      : state.nightModifier === 'blood_moon'
        ? `Night ${state.day} · Blood Moon`
        : `Night ${state.day}`;

  emitEvent(state, {
    kind: 'night_start',
    x: CABIN_BOUNDS.centerX,
    y: CABIN_BOUNDS.centerY,
    text: label,
    color: state.nightModifier === 'blood_moon' ? '#ff6b6b' : '#9b8aff',
    value: state.day,
  });
  return { ok: true };
}

export function collectDropsNear(
  state: GameState,
  worldX: number,
  worldY: number,
  radius = DROP_COLLECT_RADIUS,
): number {
  let collected = 0;
  const remaining = [];
  for (const drop of state.drops) {
    if (Math.hypot(drop.x - worldX, drop.y - worldY) <= radius) {
      state.resources.embers += drop.embers;
      state.resources.wood += drop.wood;
      state.resources.stone += drop.stone;
      state.nightStats.embersCollected += drop.embers;
      collected += 1;
      const parts: string[] = [];
      if (drop.embers > 0) parts.push(`+${drop.embers}✨`);
      if (drop.wood > 0) parts.push(`+${drop.wood}🪵`);
      if (drop.stone > 0) parts.push(`+${drop.stone}🪨`);
      emitEvent(state, {
        kind: 'drop_collect',
        x: drop.x,
        y: drop.y,
        text: parts.join(' '),
        color: '#ffd166',
        value: drop.embers,
      });
    } else {
      remaining.push(drop);
    }
  }
  state.drops = remaining;
  return collected;
}

export function triggerHearthSpark(
  state: GameState,
  worldX: number,
  worldY: number,
): ActionResult {
  const collected = collectDropsNear(state, worldX, worldY, DROP_COLLECT_RADIUS);

  if (state.phase !== 'night') {
    return {
      ok: collected > 0,
      reason: collected > 0 ? 'collected_drops' : 'not_night',
    };
  }
  if (state.sparkCooldown > 0) {
    return {
      ok: collected > 0,
      reason: collected > 0 ? 'collected_drops' : 'cooldown',
    };
  }

  let bestMonster: Monster | null = null;
  let bestDist = 2.5;
  for (const m of state.monsters) {
    if (m.hp <= 0) continue;
    const d = Math.hypot(m.x - worldX, m.y - worldY);
    if (d <= bestDist) {
      bestDist = d;
      bestMonster = m;
    }
  }

  if (!bestMonster) {
    return {
      ok: collected > 0,
      reason: collected > 0 ? 'collected_drops' : 'no_target',
    };
  }

  const isToasty = getWarmthTier(state.cabin.warmth) === 'toasty';
  const damage = isToasty ? TOASTY_SPARK_DAMAGE : SPARK_DAMAGE;
  const splashRadius = isToasty ? TOASTY_SPARK_SPLASH_RADIUS : 0;
  const sparkColor = isToasty ? '#ffe57f' : '#ffcf5c';
  const originX = CABIN_BOUNDS.centerX;
  const originY = CABIN_BOUNDS.centerY + 0.2;

  state.sparkCooldown = SPARK_COOLDOWN;
  state.projectiles.push({
    id: state.nextEntityId++,
    kind: 'spark',
    x: originX,
    y: originY,
    targetX: bestMonster.x,
    targetY: bestMonster.y,
    targetId: bestMonster.id,
    speed: SPARK_SPEED,
    damage,
    splashRadius,
    homing: true,
    antiWispMultiplier: 1.5,
    color: sparkColor,
  });

  emitEvent(state, {
    kind: 'spark_cast',
    x: originX,
    y: originY,
    targetX: bestMonster.x,
    targetY: bestMonster.y,
    color: sparkColor,
    value: isToasty ? 2 : 1,
  });

  if (state.onboarding.active) {
    state.onboarding.completedFlags.castSpark = true;
    recomputeOnboardingStep(state);
  }

  return { ok: true, reason: 'spark_fired' };
}

function createMonster(
  state: GameState,
  type: MonsterType,
  x: number,
  y: number,
): Monster {
  const def = MONSTER_DEFS[type];
  let hpScale = state.day > 7 ? 1 + (state.day - 7) * 0.14 : 1;
  if (state.nightModifier === 'blood_moon' && type === 'hound') {
    hpScale *= 1.2;
  }
  const maxHp = Math.round(def.maxHp * hpScale);

  let speed = def.speed;
  if (state.nightModifier === 'harvest_moon' && (type === 'bat' || type === 'wisp')) {
    speed = Number((speed * 1.12).toFixed(3));
  }

  return {
    id: state.nextEntityId++,
    type,
    x,
    y,
    hp: maxHp,
    maxHp,
    speed,
    damage: def.damage,
    flying: def.flying,
    attackCooldown: 0.2,
    slowTimer: 0,
    slowAmount: 0,
    stunTimer: 0,
    summonTimer: type === 'stag_boss' ? BOSS_SUMMON_INTERVAL : 0,
    hitFlash: 0,
    facingX: 0,
    facingY: 1,
  };
}

function applyMonsterDamage(
  state: GameState,
  monster: Monster,
  rawDamage: number,
  isLanternOrSpark: boolean,
): void {
  if (monster.hp <= 0) return;

  const def = MONSTER_DEFS[monster.type];
  const mult = isLanternOrSpark ? def.lanternWeakness : 1 - def.nonLanternResist;
  const finalDmg = Math.max(1, Math.round(rawDamage * mult));

  monster.hp -= finalDmg;
  monster.hitFlash = 0.16;

  emitEvent(state, {
    kind: 'monster_hit',
    x: monster.x,
    y: monster.y,
    monsterType: monster.type,
    value: finalDmg,
    color: isLanternOrSpark ? '#76f7df' : '#ffad4d',
  });

  if (monster.hp <= 0) {
    state.nightStats.monstersDefeated += 1;
    state.totalMonstersDefeated += 1;
    if (monster.type === 'stag_boss') {
      state.nightStats.bossDefeated = true;
    }

    let emberDrop = def.emberDrop;
    let stoneDrop = def.stoneDrop;
    if (isLandmarkRestored(state, 'waystone')) {
      emberDrop = Math.ceil(emberDrop * (1 + WAYSTONE_EMBER_DROP_BONUS));
    }
    if (state.nightModifier === 'harvest_moon') {
      emberDrop = Math.round(emberDrop * 1.5);
    } else if (state.nightModifier === 'blood_moon') {
      emberDrop = Math.ceil(emberDrop * 1.25);
      if (stoneDrop > 0) stoneDrop = Math.ceil(stoneDrop * 1.25);
    }

    state.drops.push({
      id: state.nextEntityId++,
      x: monster.x,
      y: monster.y,
      embers: emberDrop,
      wood: def.woodDrop,
      stone: stoneDrop,
      age: 0,
    });

    emitEvent(state, {
      kind: 'monster_die',
      x: monster.x,
      y: monster.y,
      monsterType: monster.type,
      value: emberDrop,
      color: '#ffd166',
    });
  }
}

function isKnockbackPointSafe(state: GameState, x: number, y: number, flying: boolean): boolean {
  if (x < 0.45 || x > COLS - 0.45 || y < 0.45 || y > ROWS - 0.45) {
    return false;
  }
  const col = Math.floor(x);
  const row = Math.floor(y);
  const tile = getTile(state, col, row);
  if (!tile) return false;
  if (tile.kind === 'cabin') return false;
  if (flying) return true;
  if (tile.kind === 'forest') return false;
  if (tile.landmark !== null) return false;
  if (tile.structure !== null) return false;
  return true;
}

function nudgeOutsideCabin(x: number, y: number): { x: number; y: number } {
  if (
    x < CABIN_BOUNDS.minCol ||
    x > CABIN_BOUNDS.maxCol ||
    y < CABIN_BOUNDS.minRow ||
    y > CABIN_BOUNDS.maxRow
  ) {
    return { x, y };
  }
  const margin = 0.15;
  const dLeft = x - CABIN_BOUNDS.minCol;
  const dRight = CABIN_BOUNDS.maxCol - x;
  const dTop = y - CABIN_BOUNDS.minRow;
  const dBottom = CABIN_BOUNDS.maxRow - y;
  const minD = Math.min(dLeft, dRight, dTop, dBottom);

  if (minD === dTop) return { x, y: clamp(CABIN_BOUNDS.minRow - margin, 0.6, ROWS - 0.6) };
  if (minD === dBottom) return { x, y: clamp(CABIN_BOUNDS.maxRow + margin, 0.6, ROWS - 0.6) };
  if (minD === dLeft) return { x: clamp(CABIN_BOUNDS.minCol - margin, 0.6, COLS - 0.6), y };
  return { x: clamp(CABIN_BOUNDS.maxCol + margin, 0.6, COLS - 0.6), y };
}

function applyKnockback(state: GameState, monster: Monster, distance: number): void {
  let dx = monster.x - CABIN_BOUNDS.centerX;
  let dy = monster.y - CABIN_BOUNDS.centerY;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) {
    dx = 0;
    dy = -1;
  } else {
    dx /= len;
    dy /= len;
  }

  const steps = 4;
  const stepDist = distance / steps;
  for (let i = 0; i < steps; i++) {
    const nx = monster.x + dx * stepDist;
    const ny = monster.y + dy * stepDist;
    if (isKnockbackPointSafe(state, nx, ny, monster.flying)) {
      monster.x = nx;
      monster.y = ny;
    } else {
      break;
    }
  }
}

function getBestTorchHasteNear(
  torches: Array<{ col: number; row: number; haste: number }>,
  col: number,
  row: number,
): number {
  let best = 0;
  for (const t of torches) {
    if (Math.hypot(t.col - col, t.row - row) <= TORCH_AURA_RADIUS) {
      best = Math.max(best, t.haste);
    }
  }
  return best;
}

function findProjectileTarget(state: GameState, targetId: number | null): Monster | null {
  if (targetId === null) return null;
  for (const m of state.monsters) {
    if (m.id === targetId && m.hp > 0) return m;
  }
  return null;
}

function spawnTowerProjectile(
  state: GameState,
  kind: ProjectileKind,
  fromX: number,
  fromY: number,
  target: Monster,
  damage: number,
  splashRadius: number,
): void {
  const isCannon = kind === 'cannon';
  const speed = kind === 'candle' ? 11.5 : isCannon ? 7.2 : kind === 'lantern' ? 10.0 : 12.0;
  const color =
    kind === 'candle'
      ? '#ffb84d'
      : isCannon
        ? '#ff6a2b'
        : kind === 'lantern'
          ? '#7ef9e0'
          : '#ffe57f';

  state.projectiles.push({
    id: state.nextEntityId++,
    kind,
    x: fromX,
    y: fromY,
    targetX: target.x,
    targetY: target.y,
    targetId: isCannon ? null : target.id,
    speed,
    damage,
    splashRadius,
    homing: !isCannon,
    antiWispMultiplier: kind === 'lantern' || kind === 'cabin_ward' || kind === 'spark' ? 1.5 : 1.0,
    color,
  });
}

function scoreMonsterForTower(
  s: StructureInstance,
  m: Monster,
): number {
  const distToCabin = Math.hypot(m.x - CABIN_BOUNDS.centerX, m.y - CABIN_BOUNDS.centerY);
  const lanternBonus =
    s.type === 'lantern_spire' && (m.type === 'wisp' || m.type === 'stag_boss') ? -3.0 : 0;

  if (s.targeting === 'strongest') {
    // Lower score wins: invert HP with slight lantern/cabin tie-break
    const wispBossBonus =
      s.type === 'lantern_spire' && (m.type === 'wisp' || m.type === 'stag_boss') ? -150 : 0;
    return -m.hp + wispBossBonus + distToCabin * 0.01;
  }
  if (s.targeting === 'fastest') {
    return -m.speed * 100 + lanternBonus * 10 + distToCabin * 0.1;
  }
  return distToCabin + lanternBonus;
}

function stepNightSubstep(state: GameState, dt: number): void {
  state.nightStats.elapsed += dt;
  state.sparkCooldown = Math.max(0, state.sparkCooldown - dt);
  state.cat.moodTimer = Math.max(0, state.cat.moodTimer - dt);
  state.cat.attackCooldown = Math.max(0, state.cat.attackCooldown - dt);

  // Decay structure & landmark timers, and gather auras
  const torches: Array<{ col: number; row: number; haste: number }> = [];
  const matureMoonblooms: Array<{ x: number; y: number }> = [];

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const tile = state.tiles[r][c];
      if (tile.structure) {
        tile.structure.cooldown = Math.max(0, tile.structure.cooldown - dt);
        tile.structure.pulseTimer = Math.max(0, tile.structure.pulseTimer - dt);
        if (tile.structure.type === 'torch') {
          torches.push({
            col: c,
            row: r,
            haste: getStructureStats('torch', tile.structure.level).auraHaste,
          });
        }
      }
      if (tile.landmark && tile.landmark.pulseTimer > 0) {
        tile.landmark.pulseTimer = Math.max(0, tile.landmark.pulseTimer - dt);
      }
      if (
        tile.crop &&
        tile.crop.type === 'moonbloom' &&
        tile.crop.growth >= tile.crop.maxGrowth
      ) {
        matureMoonblooms.push({ x: c + 0.5, y: r + 0.5 });
      }
    }
  }

  // 1. Spawn scheduled wave entries
  if (state.waveQueue.length > 0) {
    const remainingQueue = [];
    for (const entry of state.waveQueue) {
      if (entry.delay <= state.nightStats.elapsed) {
        const gate = FOREST_GATES[entry.gateIndex % FOREST_GATES.length];
        const jitterX = (nextRand(state) - 0.5) * 0.16;
        const jitterY = (nextRand(state) - 0.5) * 0.16;
        const sx = clamp(gate.col + 0.5 + jitterX, 0.35, COLS - 0.35);
        const sy = clamp(gate.row + 0.5 + jitterY, 0.35, ROWS - 0.35);
        const monster = createMonster(state, entry.type, sx, sy);
        state.monsters.push(monster);
        if (entry.type === 'stag_boss') {
          emitEvent(state, {
            kind: 'boss_spawn',
            x: sx,
            y: sy,
            monsterType: 'stag_boss',
            text: 'The Hollow Stag awakens!',
            color: '#d9a7ff',
          });
        }
      } else {
        remainingQueue.push(entry);
      }
    }
    state.waveQueue = remainingQueue;
  }

  // 2. Get cached flow field for ground pathfinding (O(1) hit when grid unchanged)
  const flowField = getCachedFlowField(state);

  // 3. Update monsters (movement, boss summons, attacks on fences & cabin)
  const newlySummoned: Monster[] = [];

  for (const m of state.monsters) {
    if (m.hp <= 0) continue;

    m.hitFlash = Math.max(0, m.hitFlash - dt);
    m.attackCooldown = Math.max(0, m.attackCooldown - dt);
    if (m.slowTimer > 0) {
      m.slowTimer = Math.max(0, m.slowTimer - dt);
      if (m.slowTimer === 0) m.slowAmount = 0;
    }

    if (m.stunTimer > 0) {
      m.stunTimer = Math.max(0, m.stunTimer - dt);
      continue;
    }

    // Hollow Stag summons a Wisp every 8s
    if (m.type === 'stag_boss') {
      m.summonTimer -= dt;
      if (m.summonTimer <= 0) {
        m.summonTimer = BOSS_SUMMON_INTERVAL;
        const angle = nextRand(state) * Math.PI * 2;
        const rawWx = clamp(m.x + Math.cos(angle) * 0.65, 0.6, COLS - 0.6);
        const rawWy = clamp(m.y + Math.sin(angle) * 0.65, 0.6, ROWS - 0.6);
        const safePos = nudgeOutsideCabin(rawWx, rawWy);
        newlySummoned.push(createMonster(state, 'wisp', safePos.x, safePos.y));
        state.nightStats.totalWaveMonsters += 1;
        emitEvent(state, {
          kind: 'boss_spawn',
          x: safePos.x,
          y: safePos.y,
          monsterType: 'wisp',
          text: 'Stag summons a Wisp!',
          color: '#76f7df',
        });
      }
    }

    // Nearest point on Cabin footprint
    const cx = clamp(m.x, CABIN_BOUNDS.minCol, CABIN_BOUNDS.maxCol);
    const cy = clamp(m.y, CABIN_BOUNDS.minRow, CABIN_BOUNDS.maxRow);
    const distToCabin = Math.hypot(m.x - cx, m.y - cy);

    if (distToCabin <= 0.38) {
      if (m.attackCooldown <= 0) {
        state.cabin.hp = Math.max(0, state.cabin.hp - m.damage);
        m.attackCooldown = MONSTER_DEFS[m.type].attackInterval;
        emitEvent(state, {
          kind: 'cabin_hit',
          x: cx,
          y: cy,
          monsterType: m.type,
          value: m.damage,
          color: '#ff5e5b',
        });
        if (state.cabin.hp <= 0) {
          resolveDawn(state, false);
          return;
        }
      }
      continue;
    }

    // Effective movement speed with slow auras
    let speedMult = 1.0;
    if (m.slowTimer > 0) {
      speedMult *= 1 - m.slowAmount;
    }
    if (state.buffs.incenseBuff) {
      speedMult *= 0.8;
    }
    for (const bloom of matureMoonblooms) {
      if (Math.hypot(m.x - bloom.x, m.y - bloom.y) <= MOONBLOOM_SLOW_RADIUS) {
        speedMult *= 1 - MOONBLOOM_SLOW_AMOUNT;
        break;
      }
    }
    speedMult = Math.max(0.25, speedMult);
    const moveDist = m.speed * speedMult * dt;

    if (m.flying) {
      const vx = cx - m.x;
      const vy = cy - m.y;
      const len = Math.hypot(vx, vy);
      if (len > 1e-5) {
        const dx = vx / len;
        const dy = vy / len;
        m.x = clamp(m.x + dx * moveDist, 0.25, COLS - 0.25);
        m.y = clamp(m.y + dy * moveDist, 0.25, ROWS - 0.25);
        m.facingX = dx;
        m.facingY = dy;
      }
      continue;
    }

    // Ground monster flow-field steering & fence combat
    const step = getNextMoveStep(flowField, m.x, m.y);
    const targetTile = getTile(state, step.targetCol, step.targetRow);
    const currentTile = getTile(state, Math.floor(m.x), Math.floor(m.y));

    let blockingFenceTile: Tile | null = null;
    if (
      targetTile?.structure?.type === 'fence' &&
      Math.hypot(m.x - (targetTile.col + 0.5), m.y - (targetTile.row + 0.5)) <= 0.88
    ) {
      blockingFenceTile = targetTile;
    } else if (currentTile?.structure?.type === 'fence') {
      blockingFenceTile = currentTile;
    }

    if (blockingFenceTile && blockingFenceTile.structure) {
      const fence: StructureInstance = blockingFenceTile.structure;
      if (m.attackCooldown <= 0) {
        const fenceDmg = Math.round(m.damage * MONSTER_DEFS[m.type].fenceMultiplier);
        fence.hp = Math.max(0, fence.hp - fenceDmg);
        fence.pulseTimer = 0.25;
        m.attackCooldown = MONSTER_DEFS[m.type].attackInterval;

        emitEvent(state, {
          kind: 'fence_hit',
          x: blockingFenceTile.col + 0.5,
          y: blockingFenceTile.row + 0.5,
          monsterType: m.type,
          value: fenceDmg,
          color: '#d9a066',
        });

        const fenceStats = getStructureStats('fence', fence.level);
        if (fenceStats.thorns > 0) {
          applyMonsterDamage(state, m, fenceStats.thorns, false);
        }

        if (fence.hp <= 0) {
          blockingFenceTile.structure = null;
          invalidateFlowFieldCache(state);
        }
      }
      continue;
    }

    m.x = clamp(m.x + step.dx * moveDist, 0.25, COLS - 0.25);
    m.y = clamp(m.y + step.dy * moveDist, 0.25, ROWS - 0.25);
    m.facingX = step.dx;
    m.facingY = step.dy;
  }

  if (newlySummoned.length > 0) {
    state.monsters.push(...newlySummoned);
  }

  // 4. Tower firing & specials
  const warmthTier = getWarmthTier(state.cabin.warmth);
  const warmthHaste = warmthTier === 'toasty' ? 0.15 : warmthTier === 'chilly' ? -0.1 : 0;
  const ciderHaste = state.buffs.ciderBuff ? 0.25 : 0;
  const globalDmgMult = state.cabin.level >= 3 ? 1 + CABIN_T3_DAMAGE_BONUS : 1.0;

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const s = state.tiles[r][c].structure;
      if (!s || s.cooldown > 0) continue;
      const def = STRUCTURE_DEFS[s.type];
      if (def.category !== 'tower') continue;

      const stats = getStructureStats(s.type, s.level);
      const tx = c + 0.5;
      const ty = r + 0.5;
      const effectiveRange = stats.range * getWaystoneRangeMultiplier(state, c, r);
      const torchHaste = getBestTorchHasteNear(torches, c, r);
      const fireRateMult = Math.max(0.5, 1 + warmthHaste + ciderHaste + torchHaste);
      const effectiveCooldown = 1 / (stats.fireRate * fireRateMult);
      const effectiveDamage = stats.damage * globalDmgMult;

      if (s.type === 'bramble_snare') {
        const targets = state.monsters.filter(
          (m) => m.hp > 0 && Math.hypot(m.x - tx, m.y - ty) <= effectiveRange,
        );
        if (targets.length === 0) continue;
        for (const m of targets) {
          applyMonsterDamage(state, m, effectiveDamage, false);
          if (m.hp > 0) {
            m.slowAmount = Math.max(m.slowAmount, stats.slowAmount);
            m.slowTimer = Math.max(m.slowTimer, stats.slowDuration);
          }
        }
        s.cooldown = effectiveCooldown;
        s.pulseTimer = 0.35;
        emitEvent(state, {
          kind: 'snare_pulse',
          x: tx,
          y: ty,
          structureType: 'bramble_snare',
          value: effectiveRange,
          color: '#7fd18b',
        });
      } else if (s.type === 'salt_bell') {
        const targets = state.monsters.filter(
          (m) => m.hp > 0 && Math.hypot(m.x - tx, m.y - ty) <= effectiveRange,
        );
        if (targets.length === 0) continue;
        for (const m of targets) {
          applyMonsterDamage(state, m, effectiveDamage, false);
          if (m.hp > 0) {
            const ccMult = m.type === 'stag_boss' ? 0.5 : 1.0;
            m.stunTimer = Math.max(m.stunTimer, stats.stunDuration * ccMult);
            applyKnockback(state, m, stats.knockback * ccMult);
          }
        }
        s.cooldown = effectiveCooldown;
        s.pulseTimer = 0.4;
        emitEvent(state, {
          kind: 'bell_ring',
          x: tx,
          y: ty,
          structureType: 'salt_bell',
          value: effectiveRange,
          color: '#e3e8ff',
        });
      } else {
        // Projectile towers: candle, pumpkin_cannon, lantern_spire
        let bestTarget: Monster | null = null;
        let bestScore = Infinity;

        for (const m of state.monsters) {
          if (m.hp <= 0) continue;
          const distFromTower = Math.hypot(m.x - tx, m.y - ty);
          if (distFromTower > effectiveRange) continue;

          const score = scoreMonsterForTower(s, m);
          if (score < bestScore) {
            bestScore = score;
            bestTarget = m;
          }
        }

        if (!bestTarget) continue;

        s.lastAngle = Math.atan2(bestTarget.y - ty, bestTarget.x - tx);
        const projKind: ProjectileKind =
          s.type === 'candle'
            ? 'candle'
            : s.type === 'pumpkin_cannon'
              ? 'cannon'
              : 'lantern';

        spawnTowerProjectile(
          state,
          projKind,
          tx,
          ty,
          bestTarget,
          effectiveDamage,
          stats.splashRadius,
        );

        s.cooldown = effectiveCooldown;
        s.pulseTimer = 0.22;
        emitEvent(state, {
          kind: 'tower_fire',
          x: tx,
          y: ty,
          targetX: bestTarget.x,
          targetY: bestTarget.y,
          structureType: s.type,
          color: def.lightColor,
        });
      }
    }
  }

  // 5. Cabin Tier 4 auto-ward golden spark
  if (state.cabin.level >= 4) {
    state.cabin.wardCooldown = Math.max(0, state.cabin.wardCooldown - dt);
    if (state.cabin.wardCooldown <= 0) {
      let bestTarget: Monster | null = null;
      let bestDist = CABIN_T4_WARD_RANGE;
      for (const m of state.monsters) {
        if (m.hp <= 0) continue;
        const d = Math.hypot(m.x - CABIN_BOUNDS.centerX, m.y - CABIN_BOUNDS.centerY);
        if (d <= bestDist) {
          bestDist = d;
          bestTarget = m;
        }
      }
      if (bestTarget) {
        state.cabin.wardCooldown = CABIN_T4_WARD_INTERVAL;
        const wardX = CABIN_BOUNDS.centerX;
        const wardY = CABIN_BOUNDS.centerY - 0.2;
        spawnTowerProjectile(
          state,
          'cabin_ward',
          wardX,
          wardY,
          bestTarget,
          CABIN_T4_WARD_DAMAGE,
          0,
        );
        emitEvent(state, {
          kind: 'spark_cast',
          x: wardX,
          y: wardY,
          targetX: bestTarget.x,
          targetY: bestTarget.y,
          color: '#ffe57f',
        });
      }
    }
  }

  // 6. Bramble the Black Cat: scoops drops & swipes monsters with catZoomies
  updateCatNightBehavior(state, dt);

  // 7. Update projectiles & impacts
  const activeProjectiles = [];
  for (const p of state.projectiles) {
    if (p.homing && p.targetId !== null) {
      const tracked = findProjectileTarget(state, p.targetId);
      if (tracked) {
        p.targetX = tracked.x;
        p.targetY = tracked.y;
      }
    }

    const vx = p.targetX - p.x;
    const vy = p.targetY - p.y;
    const dist = Math.hypot(vx, vy);
    const step = p.speed * dt;

    if (dist <= step + 0.14) {
      const isLanternOrSpark = p.antiWispMultiplier > 1.0;
      if (p.splashRadius > 0) {
        const directTarget = p.targetId !== null ? findProjectileTarget(state, p.targetId) : null;
        let hitDirect = false;
        for (const m of state.monsters) {
          if (m.hp <= 0) continue;
          if (Math.hypot(m.x - p.targetX, m.y - p.targetY) <= p.splashRadius) {
            applyMonsterDamage(state, m, p.damage, isLanternOrSpark);
            if (directTarget && m.id === directTarget.id) {
              hitDirect = true;
            }
          }
        }
        if (directTarget && !hitDirect && directTarget.hp > 0) {
          applyMonsterDamage(state, directTarget, p.damage, isLanternOrSpark);
        }
      } else {
        let hit = findProjectileTarget(state, p.targetId);
        if (!hit) {
          let closestDist = 0.7;
          for (const m of state.monsters) {
            if (m.hp <= 0) continue;
            const md = Math.hypot(m.x - p.targetX, m.y - p.targetY);
            if (md <= closestDist) {
              closestDist = md;
              hit = m;
            }
          }
        }
        if (hit) {
          applyMonsterDamage(state, hit, p.damage, isLanternOrSpark);
        }
      }
    } else {
      p.x += (vx / dist) * step;
      p.y += (vy / dist) * step;
      activeProjectiles.push(p);
    }
  }
  state.projectiles = activeProjectiles;

  // 8. Prune defeated monsters & age drops
  state.monsters = state.monsters.filter((m) => m.hp > 0);
  for (const drop of state.drops) {
    drop.age += dt;
  }

  // 9. Victory / Defeat checks
  if (state.cabin.hp <= 0) {
    resolveDawn(state, false);
    return;
  }
  if (state.waveQueue.length === 0 && state.monsters.length === 0) {
    resolveDawn(state, true);
  }
}

function moveCatToward(state: GameState, tx: number, ty: number, speed: number, dt: number): void {
  const vx = tx - state.cat.x;
  const vy = ty - state.cat.y;
  const dist = Math.hypot(vx, vy);
  if (dist < 1e-4) return;
  const step = Math.min(dist, speed * dt);
  state.cat.x += (vx / dist) * step;
  state.cat.y += (vy / dist) * step;
  if (Math.abs(vx) > 0.01) {
    state.cat.facingX = vx > 0 ? 1 : -1;
  }
}

function updateCatNightBehavior(state: GameState, dt: number): void {
  const zoomies = state.buffs.catZoomies;
  const catSpeed = zoomies ? 5.2 : 2.6;
  const dropSearchRange = zoomies ? CAT_ZOOMIES_DROP_SEARCH : CAT_BASE_DROP_SEARCH;

  // Always auto-scoop drops right next to Bramble
  collectDropsNear(state, state.cat.x, state.cat.y, 0.9);

  // Seek nearest Ember drop within search range
  let nearestDrop = null;
  let bestDropDist = dropSearchRange;
  for (const drop of state.drops) {
    const distFromCabin = Math.hypot(
      drop.x - CABIN_BOUNDS.centerX,
      drop.y - CABIN_BOUNDS.centerY,
    );
    if (distFromCabin > dropSearchRange) continue;
    const d = Math.hypot(drop.x - state.cat.x, drop.y - state.cat.y);
    if (d < bestDropDist) {
      bestDropDist = d;
      nearestDrop = drop;
    }
  }

  if (nearestDrop) {
    moveCatToward(state, nearestDrop.x, nearestDrop.y, catSpeed, dt);
    collectDropsNear(state, state.cat.x, state.cat.y, 0.9);
    return;
  }

  // With Ghostberry Jam zoomies, Bramble swipes nearby monsters!
  if (zoomies) {
    let target: Monster | null = null;
    let bestDist = CAT_ZOOMIES_SWIPE_RANGE;
    for (const m of state.monsters) {
      if (m.hp <= 0) continue;
      const distFromCabin = Math.hypot(
        m.x - CABIN_BOUNDS.centerX,
        m.y - CABIN_BOUNDS.centerY,
      );
      if (distFromCabin > CAT_ZOOMIES_SWIPE_RANGE) continue;
      const d = Math.hypot(m.x - state.cat.x, m.y - state.cat.y);
      if (d < bestDist) {
        bestDist = d;
        target = m;
      }
    }

    if (target) {
      moveCatToward(state, target.x, target.y, catSpeed, dt);
      if (
        Math.hypot(target.x - state.cat.x, target.y - state.cat.y) <= 0.9 &&
        state.cat.attackCooldown <= 0
      ) {
        state.cat.attackCooldown = CAT_ZOOMIES_COOLDOWN;
        applyMonsterDamage(state, target, CAT_ZOOMIES_DAMAGE, false);
      }
      return;
    }
  }

  // Trot back to the porch
  moveCatToward(state, state.cat.homeX, state.cat.homeY, 2.2, dt);
}

export function stepSimulation(state: GameState, dtSeconds: number): void {
  if (!Number.isFinite(dtSeconds) || dtSeconds <= 0 || state.phase === 'dawn_summary') {
    return;
  }
  const rawDt = clamp(dtSeconds, 0, 0.25);

  if (state.phase === 'day') {
    state.cat.moodTimer = Math.max(0, state.cat.moodTimer - rawDt);
    moveCatToward(state, state.cat.homeX, state.cat.homeY, 2.2, rawDt);

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const tile = state.tiles[r][c];
        if (tile.structure && tile.structure.pulseTimer > 0) {
          tile.structure.pulseTimer = Math.max(0, tile.structure.pulseTimer - rawDt);
        }
        if (tile.landmark && tile.landmark.pulseTimer > 0) {
          tile.landmark.pulseTimer = Math.max(0, tile.landmark.pulseTimer - rawDt);
        }
      }
    }

    const onboardingPausesClock =
      state.onboarding.active && !state.onboarding.dismissed && state.day === 1;

    if (!state.dayPaused && !onboardingPausesClock) {
      state.dayTimeLeft = Math.max(0, state.dayTimeLeft - rawDt);
      if (state.dayTimeLeft <= 0) {
        startNight(state);
      }
    }
    return;
  }

  if (state.nightPaused) {
    return;
  }

  // Night phase: run 1 or 2 deterministic substeps matching nightSpeed
  const substeps = state.nightSpeed === 2 ? 2 : 1;
  for (let i = 0; i < substeps; i++) {
    if (state.phase !== 'night') break;
    stepNightSubstep(state, rawDt);
  }
}

function countTotalSeedsAndCrops(state: GameState): number {
  let total =
    state.seeds.pumpkin +
    state.seeds.wispberry +
    state.seeds.boneturnip +
    state.seeds.moonbloom;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (state.tiles[r][c].crop !== null) {
        total += 1;
      }
    }
  }
  return total;
}

export function resolveDawn(state: GameState, survived: boolean): DawnSummary {
  const nightNumber = state.day;

  // Auto-collect all remaining drops on victory
  if (survived) {
    for (const drop of state.drops) {
      state.resources.embers += drop.embers;
      state.resources.wood += drop.wood;
      state.resources.stone += drop.stone;
      state.nightStats.embersCollected += drop.embers;
    }
  }

  state.monsters = [];
  state.projectiles = [];
  state.drops = [];
  state.waveQueue = [];
  state.nightPaused = false;
  state.nightModifier = 'none';

  // Identify Scarecrows for Dawn auto-watering & reset daily landmark uses
  const scarecrows: Array<{ col: number; row: number; radius: number }> = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const tile = state.tiles[r][c];
      if (tile.structure && tile.structure.type === 'scarecrow') {
        scarecrows.push({
          col: c,
          row: r,
          radius: getStructureStats('scarecrow', tile.structure.level).auraRadius,
        });
      }
      if (tile.landmark) {
        tile.landmark.usedToday = false;
      }
    }
  }

  // Advance crops overnight
  let cropsMatured = 0;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const crop = state.tiles[r][c].crop;
      if (!crop) continue;

      const wasMature = crop.growth >= crop.maxGrowth;
      const gain = crop.watered ? 2 : 1;
      crop.growth = Math.min(crop.maxGrowth, crop.growth + gain);
      if (!wasMature && crop.growth >= crop.maxGrowth) {
        cropsMatured += 1;
      }

      const coveredByScarecrow = scarecrows.some(
        (sc) => Math.hypot(sc.col - c, sc.row - r) <= sc.radius,
      );
      if (coveredByScarecrow) {
        crop.watered = true;
        crop.wateredBonus = true;
      } else {
        crop.watered = false;
      }
    }
  }

  // Reset daily flags & night buffs
  const stumpRestored = isLandmarkRestored(state, 'hollow_stump');
  const warmthDecay = stumpRestored
    ? Math.max(0, DAWN_WARMTH_DECAY - HOLLOW_STUMP_WARMTH_DECAY_REDUCTION)
    : DAWN_WARMTH_DECAY;

  state.cat.pettedToday = false;
  state.cat.x = state.cat.homeX;
  state.cat.y = state.cat.homeY;
  state.buffs.ciderBuff = false;
  state.buffs.catZoomies = false;
  state.buffs.incenseBuff = false;
  state.energy = state.maxEnergy;
  state.cabin.warmth = Math.max(0, state.cabin.warmth - warmthDecay);

  let summary: DawnSummary;

  if (survived) {
    const emberBonus = 5 + nightNumber * 2;
    const woodBonus =
      4 + Math.floor(nightNumber / 2) + (stumpRestored ? HOLLOW_STUMP_DAWN_WOOD : 0);
    const stoneBonus =
      1 + Math.floor(nightNumber / 3) + (stumpRestored ? HOLLOW_STUMP_DAWN_STONE : 0);

    state.resources.embers += emberBonus;
    state.resources.wood += woodBonus;
    state.resources.stone += stoneBonus;

    // Cozy 25% repair on surviving fences
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const s = state.tiles[r][c].structure;
        if (s && s.type === 'fence' && s.hp < s.maxHp) {
          s.hp = Math.min(s.maxHp, s.hp + Math.ceil(s.maxHp * 0.25));
        }
      }
    }

    state.totalNightsSurvived += 1;
    if (state.nightStats.bossDefeated && nightNumber >= 7) {
      state.trophyUnlocked = true;
    }
    state.day += 1;

    summary = {
      nightNumber,
      survived: true,
      monstersDefeated: state.nightStats.monstersDefeated,
      embersEarned: state.nightStats.embersCollected + emberBonus,
      woodBonus,
      stoneBonus,
      emberLoss: 0,
      cropsMatured,
      bossDefeated: state.nightStats.bossDefeated,
    };
  } else {
    // Forgiving defeat recovery: retry same night, keep farm & buildings!
    state.cabin.hp = Math.ceil(state.cabin.maxHp * 0.5);
    const emberLoss = Math.min(15, Math.floor(state.resources.embers * 0.2));
    state.resources.embers = Math.max(0, state.resources.embers - emberLoss);

    // Zero-resource safety net
    if (state.resources.wood < 6) {
      state.resources.wood = 6;
    }
    if (countTotalSeedsAndCrops(state) === 0 && state.resources.embers < 5) {
      state.seeds.pumpkin += 1;
    }

    summary = {
      nightNumber,
      survived: false,
      monstersDefeated: state.nightStats.monstersDefeated,
      embersEarned: state.nightStats.embersCollected,
      woodBonus: 0,
      stoneBonus: 0,
      emberLoss,
      cropsMatured,
      bossDefeated: false,
    };
  }

  state.phase = 'dawn_summary';
  state.lastDawnSummary = summary;
  recomputeOnboardingStep(state);

  emitEvent(state, {
    kind: 'dawn',
    x: CABIN_BOUNDS.centerX,
    y: CABIN_BOUNDS.centerY,
    text: survived ? `Dawn of Day ${state.day}` : `Dawn — Try Night ${nightNumber} Again`,
    color: survived ? '#ffd166' : '#ff9671',
    value: state.day,
  });

  return summary;
}

export function dismissDawnSummary(state: GameState): ActionResult {
  if (state.phase !== 'dawn_summary') {
    return { ok: false, reason: 'not_dawn_summary' };
  }

  state.phase = 'day';
  state.dayTimeLeft = state.dayDuration;
  recomputeOnboardingStep(state);

  // Ensure player never gets completely seedless/broke
  if (countTotalSeedsAndCrops(state) === 0 && state.resources.embers < 5) {
    state.seeds.pumpkin += 1;
  }

  // Regrow 1-3 wild obstacles on empty non-trail meadow/deep_woods tiles if fewer than 12 remain
  let obstacleCount = 0;
  const regrowthCandidates: Tile[] = [];

  for (let r = 1; r < ROWS - 1; r++) {
    for (let c = 1; c < COLS - 1; c++) {
      const tile = state.tiles[r][c];
      if (tile.obstacle !== null) {
        obstacleCount += 1;
        continue;
      }
      if (
        (tile.biome === 'deep_woods' || tile.biome === 'meadow') &&
        tile.kind === 'clearing' &&
        !tile.tilled &&
        tile.crop === null &&
        tile.structure === null &&
        tile.landmark === null &&
        !isReservedTrailTile(c, r)
      ) {
        regrowthCandidates.push(tile);
      }
    }
  }

  if (obstacleCount < 12 && regrowthCandidates.length > 0) {
    for (let i = regrowthCandidates.length - 1; i > 0; i--) {
      const j = Math.floor(nextRand(state) * (i + 1));
      const tmp = regrowthCandidates[i];
      regrowthCandidates[i] = regrowthCandidates[j];
      regrowthCandidates[j] = tmp;
    }

    const toRegrow = Math.min(3, 12 - obstacleCount, regrowthCandidates.length);
    const pool: ObstacleType[] = ['wood', 'wood', 'stone', 'bramble'];
    for (let i = 0; i < toRegrow; i++) {
      const obsType = pool[Math.floor(nextRand(state) * pool.length)];
      const obsDef = OBSTACLE_DEFS[obsType];
      regrowthCandidates[i].obstacle = {
        type: obsType,
        hp: obsDef.maxHp,
        maxHp: obsDef.maxHp,
      };
    }
    if (toRegrow > 0) {
      invalidateFlowFieldCache(state);
    }
  }

  return { ok: true };
}

export function getLightSources(state: GameState): LightSource[] {
  const lights: LightSource[] = [];

  // Cabin hearth light scales with Warmth tier
  const tier = getWarmthTier(state.cabin.warmth);
  const cabinRadius = tier === 'toasty' ? 5.2 : tier === 'cozy' ? 4.0 : 2.8;
  lights.push({
    x: CABIN_BOUNDS.centerX,
    y: CABIN_BOUNDS.centerY - 0.1,
    radius: cabinRadius,
    color: '#ff9e42',
    flicker: 0.06,
    sourceKind: 'cabin',
  });

  // Structures, Restored Landmarks & Mature Moonblooms
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const tile = state.tiles[r][c];
      if (tile.structure) {
        const stats = getStructureStats(tile.structure.type, tile.structure.level);
        if (stats.lightRadius > 0) {
          lights.push({
            x: c + 0.5,
            y: r + 0.5,
            radius: stats.lightRadius,
            color: STRUCTURE_DEFS[tile.structure.type].lightColor,
            flicker:
              tile.structure.type === 'torch' || tile.structure.type === 'candle' ? 0.08 : 0.04,
            sourceKind: 'structure',
          });
        }
      }
      if (tile.landmark && tile.landmark.restored) {
        const lDef = LANDMARK_DEFS[tile.landmark.type];
        lights.push({
          x: c + 0.5,
          y: r + 0.5,
          radius: lDef.lightRadius,
          color: lDef.lightColor,
          flicker: 0.05,
          sourceKind: 'landmark',
        });
      }
      if (
        tile.crop &&
        tile.crop.type === 'moonbloom' &&
        tile.crop.growth >= tile.crop.maxGrowth
      ) {
        lights.push({
          x: c + 0.5,
          y: r + 0.5,
          radius: MOONBLOOM_LIGHT_RADIUS,
          color: '#8ec5ff',
          flicker: 0.03,
          sourceKind: 'crop',
        });
      }
    }
  }

  // Active Projectiles
  for (const p of state.projectiles) {
    lights.push({
      x: p.x,
      y: p.y,
      radius: 1.2,
      color: p.color,
      flicker: 0.04,
      sourceKind: 'projectile',
    });
  }

  return lights;
}
