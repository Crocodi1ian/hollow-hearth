import type { ContentRegistries } from '../../content/registry.ts';
import type { SimulationEventBus } from '../../core/events.ts';
import type {
  CommandResult,
  EnemyId,
  MoonModifier,
} from '../../core/types.ts';
import {
  DIRTY_FOG,
  MOVE_COST_IMPASSABLE,
  TerrainId,
  type FlowSample,
} from '../../world/types.ts';
import type {
  EnemyEntity,
  SimState,
  WaveForecast,
  WaveForecastSector,
  WaveSpawnEntry,
} from '../types.ts';
import { computeMoonModifierForDay } from './timeSystem.ts';

const SECTOR_DIRECTIONS: readonly WaveForecastSector['direction'][] = [
  'east',
  'southeast',
  'south',
  'southwest',
  'west',
  'northwest',
  'north',
  'northeast',
] as const;

const MIN_SPAWN_SEA_FOG = 0.45;
const MAX_SPAWN_WARD = 0.25;
const FLOW_INF_THRESHOLD = 0x3ffffff0;
const FLOW_CHECK_SCRATCH: FlowSample = { vx: 0, vy: 0, dist: 0 };

function isFlowFieldInitialized(state: SimState): boolean {
  const px = state.world.porchCoord.tx + 0.5;
  const py = state.world.porchCoord.ty + 0.5;
  state.world.sampleFlowInto(px, py, FLOW_CHECK_SCRATCH);
  if (FLOW_CHECK_SCRATCH.dist < FLOW_INF_THRESHOLD) return true;
  const cx = state.world.cabinAnchor.tx + 1.5;
  const cy = state.world.cabinAnchor.ty + 1.5;
  state.world.sampleFlowInto(cx, cy, FLOW_CHECK_SCRATCH);
  return FLOW_CHECK_SCRATCH.dist < FLOW_INF_THRESHOLD;
}

function isTileReachableByGround(state: SimState, tileIdx: number): boolean {
  const width = state.world.grid.width;
  const tx = tileIdx % width;
  const ty = Math.floor(tileIdx / width);
  state.world.sampleFlowInto(tx + 0.5, ty + 0.5, FLOW_CHECK_SCRATCH);
  return FLOW_CHECK_SCRATCH.dist < FLOW_INF_THRESHOLD;
}

export function getSectorIndexForTile(
  tx: number,
  ty: number,
  centerX: number,
  centerY: number,
): number {
  const angle = Math.atan2(ty - centerY, tx - centerX); // -PI..PI
  const normalized = (angle + Math.PI * 2 + Math.PI / 8) % (Math.PI * 2);
  return Math.floor(normalized / (Math.PI / 4)) & 7;
}

/**
 * Single unified Moon Modifier authority (eliminates Rev 3 day%6 vs day%7 divergence!).
 */
export function resolveEffectiveMoonModifier(
  state: SimState,
  forcedModifier?: MoonModifier,
): MoonModifier {
  if (forcedModifier) return forcedModifier;
  if (state.peacefulMode) return 'peaceful_autumn';
  if (state.buffs.festivalActiveTonight) return 'all_hallows';
  if (
    state.moonModifier !== 'none' &&
    state.moonModifier !== 'peaceful_autumn' &&
    state.moonModifier !== 'all_hallows'
  ) {
    return state.moonModifier;
  }
  return computeMoonModifierForDay(
    state.day,
    state.peacefulMode,
    state.buffs.festivalActiveTonight,
    state.reclamationTier,
  );
}

function collectCoastalAnchorsBySector(
  state: SimState,
): Array<Array<{ tx: number; ty: number; idx: number }>> {
  const buckets: Array<Array<{ tx: number; ty: number; idx: number }>> = Array.from(
    { length: 8 },
    () => [],
  );
  const grid = state.world.grid;
  const cx = state.world.cabinAnchor.tx + 1.5;
  const cy = state.world.cabinAnchor.ty + 1.5;
  const checkFlow = isFlowFieldInitialized(state);

  for (let ty = 0; ty < grid.height; ty++) {
    const rowOff = ty * grid.width;
    for (let tx = 0; tx < grid.width; tx++) {
      const idx = rowOff + tx;
      const coastalDist = grid.coastalDist[idx];
      const terrain = grid.terrainId[idx];
      const isWalkableCoast =
        terrain > TerrainId.SHALLOW_WATER &&
        terrain !== TerrainId.CLIFF_ROCK &&
        terrain !== TerrainId.FRESHWATER_POND &&
        (terrain !== TerrainId.FRESHWATER_STREAM || grid.waterDepth[idx] < 0.25);

      if (
        coastalDist >= 1 &&
        coastalDist <= 4 &&
        grid.moveCost[idx] < MOVE_COST_IMPASSABLE &&
        isWalkableCoast &&
        (!checkFlow || isTileReachableByGround(state, idx))
      ) {
        const sec = getSectorIndexForTile(tx, ty, cx, cy);
        buckets[sec].push({ tx, ty, idx });
      }
    }
  }

  return buckets;
}

/**
 * Ensures outer unwarded shoreline tiles carry active coastal sea-fog (>= 0.45)
 * if night starts immediately (e.g. Dusk Bell / Coastal Raid) before 4 Hz diffusion
 * has ramped up from ocean tiles. Bumps ONLY `seaFogVersion` (never `miasmaVersion`).
 */
function primeCoastalSeaFogSurge(state: SimState): void {
  const grid = state.world.grid;
  let updated = false;
  for (let ty = 0; ty < grid.height; ty++) {
    const rowOff = ty * grid.width;
    for (let tx = 0; tx < grid.width; tx++) {
      const idx = rowOff + tx;
      if (
        grid.coastalDist[idx] >= 1 &&
        grid.coastalDist[idx] <= 3 &&
        grid.moveCost[idx] < MOVE_COST_IMPASSABLE &&
        grid.wardStrength[idx] <= MAX_SPAWN_WARD &&
        grid.seaFogCurr[idx] < 0.55
      ) {
        grid.seaFogCurr[idx] = 0.6;
        state.world.markChunkDirty(tx, ty, DIRTY_FOG);
        updated = true;
      }
    }
  }
  if (updated) {
    grid.seaFogVersion++;
  }
}

/**
 * Generates the deterministic daytime WaveForecast showing incoming coastal sectors,
 * enemy archetype composition, and boss warning scaled by night number, reclaimedPct,
 * difficulty preset, and Moon modifier.
 */
export function buildWaveForecast(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  forcedModifier?: MoonModifier,
): WaveForecast {
  const nightNumber = Math.max(1, state.day);
  const modifier = resolveEffectiveMoonModifier(state, forcedModifier);
  const moonDef = content.moonModifiers[modifier];
  const diffDef = content.difficulties[state.difficulty];

  if (moonDef.enemyCountMult <= 0) {
    const peacefulForecast: WaveForecast = {
      nightNumber,
      moonModifier: modifier,
      totalEnemies: 0,
      hasBoss: false,
      sectors: [],
    };
    state.waveForecast = peacefulForecast;
    state.uiRevision++;
    bus.emit('wave:forecastReady', {
      nightNumber,
      moonModifier: modifier,
      sectorCount: 0,
      avgThreatX: state.world.cabinAnchor.tx + 1.5,
    });
    return peacefulForecast;
  }

  const anchors = collectCoastalAnchorsBySector(state);
  const availableSectors: number[] = [];
  for (let s = 0; s < 8; s++) {
    if (anchors[s].length > 0) availableSectors.push(s);
  }

  // Fallback to north sector if test world has no coastal ring
  if (availableSectors.length === 0) {
    availableSectors.push(6);
  }

  let targetSectorCount = 1;
  if (nightNumber >= 10 || modifier === 'blood_moon') {
    targetSectorCount = modifier === 'blood_moon' ? 4 : 3;
  } else if (nightNumber >= 6 || state.reclaimedPct >= 45) {
    targetSectorCount = modifier === 'sea_squall' ? 3 : 2;
  } else if (nightNumber >= 3) {
    targetSectorCount = 2;
  }
  targetSectorCount = Math.min(availableSectors.length, targetSectorCount);

  // Pick distinct sectors deterministically using rngSim
  const pool = [...availableSectors];
  state.rngSim.shuffle(pool);
  const chosenSectorIdxs = pool.slice(0, targetSectorCount).sort((a, b) => a - b);

  // Budget scales smoothly with night number, reclaimed %, difficulty, and Moon modifier
  const baseBudget =
    10 +
    nightNumber * 6 +
    Math.floor(state.reclaimedPct * 0.28) +
    (state.lighthouseLit ? 18 : 0);
  const totalBudget = Math.max(
    8,
    Math.round(baseBudget * diffDef.waveSizeMult * moonDef.enemyCountMult),
  );

  const hasBoss =
    modifier === 'blood_moon' || (nightNumber >= 10 && nightNumber % 10 === 0);

  const eligibleEnemies = content.enemies
    .all()
    .filter((def) => !def.isBoss && def.minNight <= nightNumber);

  const sectorCountMaps: Array<Partial<Record<EnemyId, number>>> = chosenSectorIdxs.map(
    () => ({}),
  );

  let remainingBudget = totalBudget;
  let totalEnemies = 0;

  // Reserve Brine Leviathan Herald boss in primary coastal sector on Blood Moon / 10th night
  if (hasBoss) {
    const bossDef = content.enemies.get('brine_herald');
    sectorCountMaps[0].brine_herald = 1;
    totalEnemies++;
    remainingBudget = Math.max(10, remainingBudget - Math.round(bossDef.waveCost * 0.5));
  }

  // Build weighted enemy selection table favoring recent unlocks and weather themes
  const weightedPool: EnemyId[] = [];
  for (const def of eligibleEnemies) {
    let weight = 2;
    if (def.id === 'fog_wisp' || def.id === 'cinder_imp') weight = 4;
    if (modifier === 'sea_squall' && (def.flying || def.id === 'fog_wisp')) weight += 3;
    if (modifier === 'blood_moon' && def.minNight >= 5) weight += 2;
    if (def.minNight >= Math.max(1, nightNumber - 3)) weight += 1;
    for (let w = 0; w < weight; w++) {
      weightedPool.push(def.id);
    }
  }

  let cursor = 0;
  let guard = 0;
  while (remainingBudget >= 2 && totalEnemies < 90 && guard < 200) {
    guard++;
    const pickedId = state.rngSim.pick(weightedPool);
    const def = content.enemies.get(pickedId);
    if (def.waveCost > remainingBudget) {
      // Fall back to cheapest fog_wisp to finish budget cleanly
      const wisp = content.enemies.get('fog_wisp');
      if (wisp.waveCost <= remainingBudget) {
        const sIdx = cursor % chosenSectorIdxs.length;
        sectorCountMaps[sIdx].fog_wisp = (sectorCountMaps[sIdx].fog_wisp ?? 0) + 1;
        remainingBudget -= wisp.waveCost;
        totalEnemies++;
        cursor++;
      } else {
        break;
      }
      continue;
    }

    const sIdx = cursor % chosenSectorIdxs.length;
    sectorCountMaps[sIdx][pickedId] = (sectorCountMaps[sIdx][pickedId] ?? 0) + 1;
    remainingBudget -= def.waveCost;
    totalEnemies++;
    cursor++;
  }

  // Ensure at least 3 enemies on any combat night
  while (totalEnemies < 3) {
    sectorCountMaps[0].fog_wisp = (sectorCountMaps[0].fog_wisp ?? 0) + 1;
    totalEnemies++;
  }

  const sectors: WaveForecastSector[] = [];
  let sumThreatX = 0;
  for (let i = 0; i < chosenSectorIdxs.length; i++) {
    const sectorIdx = chosenSectorIdxs[i];
    const candidates = anchors[sectorIdx];
    const anchor =
      candidates.length > 0
        ? candidates[Math.floor(candidates.length / 2)]
        : { tx: state.world.cabinAnchor.tx, ty: 5 };
    sumThreatX += anchor.tx + 0.5;
    sectors.push({
      sectorIdx,
      direction: SECTOR_DIRECTIONS[sectorIdx],
      coastalX: anchor.tx + 0.5,
      coastalY: anchor.ty + 0.5,
      counts: sectorCountMaps[i],
    });
  }

  const forecast: WaveForecast = {
    nightNumber,
    moonModifier: modifier,
    totalEnemies,
    hasBoss,
    sectors,
  };

  state.waveForecast = forecast;
  state.uiRevision++;

  bus.emit('wave:forecastReady', {
    nightNumber,
    moonModifier: modifier,
    sectorCount: sectors.length,
    avgThreatX: sectors.length > 0 ? sumThreatX / sectors.length : state.world.cabinAnchor.tx + 1.5,
  });

  return forecast;
}

function pickSpawnTileForSector(
  state: SimState,
  sectorIdx: number,
  validTiles: readonly number[],
): number {
  const grid = state.world.grid;
  const cx = state.world.cabinAnchor.tx + 1.5;
  const cy = state.world.cabinAnchor.ty + 1.5;

  const sectorMatches: number[] = [];
  for (let i = 0; i < validTiles.length; i++) {
    const idx = validTiles[i];
    const tx = idx % grid.width;
    const ty = Math.floor(idx / grid.width);
    if (getSectorIndexForTile(tx, ty, cx, cy) === sectorIdx) {
      sectorMatches.push(idx);
    }
  }

  if (sectorMatches.length > 0) {
    return state.rngSim.pick(sectorMatches);
  }
  return state.rngSim.pick(validTiles);
}

/**
 * Fallback when every coastal land tile has been heavily warded: surges sea-fog
 * along the outermost coastalDist === 1 beach edge so coastal waves never stall.
 */
function findOutermostCoastalFallbackTiles(state: SimState): number[] {
  const grid = state.world.grid;
  const fallback: number[] = [];
  for (let i = 0; i < grid.seaFogCurr.length; i++) {
    if (grid.coastalDist[i] === 1 && grid.moveCost[i] < MOVE_COST_IMPASSABLE) {
      grid.seaFogCurr[i] = Math.max(grid.seaFogCurr[i], 0.6);
      fallback.push(i);
    }
  }
  if (fallback.length > 0) {
    grid.seaFogVersion++;
  }
  return fallback;
}

/**
 * Starts tonight's coastal Sea-Fog wave by building WaveSpawnEntries strictly
 * on deep surface sea-fog tiles (seaFog >= 0.45) outside Safe Haven (wardStrength <= 0.25).
 * Enemies strictly spawn on layer = 0 (caverns remain safe sanctuaries).
 */
export function startNightWave(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  forcedModifier?: MoonModifier,
): void {
  if (forcedModifier) {
    state.moonModifier = forcedModifier;
  }

  const effectiveModifier = resolveEffectiveMoonModifier(state, forcedModifier);
  if (
    !state.waveForecast ||
    state.waveForecast.nightNumber !== state.day ||
    state.waveForecast.moonModifier !== effectiveModifier
  ) {
    state.moonModifier = effectiveModifier;
    buildWaveForecast(state, content, bus, forcedModifier);
  }

  const forecast = state.waveForecast;
  state.waveQueue = [];
  state.nightStats = {
    elapsed: 0,
    monstersDefeated: 0,
    embersCollected: 0,
    bossDefeated: false,
    totalWaveMonsters: 0,
  };

  if (!forecast || forecast.totalEnemies <= 0) {
    return;
  }

  const flowReady = isFlowFieldInitialized(state);
  const filterReachable = (tiles: number[]): number[] =>
    flowReady ? tiles.filter((idx) => isTileReachableByGround(state, idx)) : tiles;

  let validTiles = state.world.findCoastalSpawnTiles(
    MIN_SPAWN_SEA_FOG,
    MAX_SPAWN_WARD,
    512,
  );
  let reachableTiles = filterReachable(validTiles);
  if (reachableTiles.length === 0) {
    primeCoastalSeaFogSurge(state);
    validTiles = state.world.findCoastalSpawnTiles(
      MIN_SPAWN_SEA_FOG,
      MAX_SPAWN_WARD,
      512,
    );
    reachableTiles = filterReachable(validTiles);
  }

  if (reachableTiles.length === 0) {
    const fallback = findOutermostCoastalFallbackTiles(state);
    if (validTiles.length === 0) validTiles = fallback;
    reachableTiles = filterReachable(fallback);
  }

  if (validTiles.length === 0) {
    return;
  }
  const groundPool = reachableTiles.length > 0 ? reachableTiles : validTiles;

  const entries: WaveSpawnEntry[] = [];
  let indexInWave = 0;

  for (const sector of forecast.sectors) {
    const enemyEntries = Object.entries(sector.counts) as Array<[EnemyId, number]>;
    for (const [enemyDefId, count] of enemyEntries) {
      const def = content.enemies.get(enemyDefId);
      const tilePool = def.flying ? validTiles : groundPool;
      for (let i = 0; i < count; i++) {
        const isBoss = def.isBoss;
        const baseDelay = isBoss
          ? 6.0
          : 1.0 + Math.floor(indexInWave / Math.max(1, forecast.sectors.length)) * 1.35 + (i % 3) * 0.35;
        const spawnTileIdx = pickSpawnTileForSector(state, sector.sectorIdx, tilePool);
        entries.push({
          delay: baseDelay,
          enemyDefId,
          sectorIdx: sector.sectorIdx,
          spawnTileIdx,
        });
        indexInWave++;
      }
    }
  }

  // Deterministic ordering by delay then sector
  entries.sort((a, b) => a.delay - b.delay || a.sectorIdx - b.sectorIdx);

  state.waveQueue = entries;
  state.nightStats.totalWaveMonsters = entries.length;
  state.uiRevision++;
}

export function spawnEnemyEntity(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  enemyDefId: EnemyId,
  wx: number,
  wy: number,
): EnemyEntity {
  const def = content.enemies.get(enemyDefId);
  const diffDef = content.difficulties[state.difficulty];
  const moonDef = content.moonModifiers[state.moonModifier];

  const nightScale = 1 + Math.max(0, state.day - def.minNight) * 0.045;
  const hpMult = diffDef.enemyHpMult * Math.max(0.85, moonDef.enemyHpMult) * nightScale;
  const maxHp = Math.max(10, Math.round(def.baseHp * hpMult));
  const damage = Math.max(2, Math.round(def.damage * diffDef.enemyDamageMult));

  const id = state.nextEntityId++;
  const entity: EnemyEntity = {
    id,
    defId: def.id,
    layer: 0,
    x: wx,
    y: wy,
    prevX: wx,
    prevY: wy,
    facingX: wx <= state.world.cabinAnchor.tx + 1.5 ? 1 : -1,
    facingY: 0,
    hp: maxHp,
    maxHp,
    speed: def.speed,
    damage,
    flying: def.flying,
    stealthed: def.startsStealthed,
    shroudRadius: def.shroudRadius,
    attackCooldown: 0.4,
    slowTimer: 0,
    slowFactor: 0,
    stunTimer: 0,
    summonTimer: def.summonCooldown,
    hitFlash: 0,
  };

  state.enemies.set(id, entity);
  if (def.shroudRadius > 0) {
    state.wardFieldDirty = true;
  }
  if (def.isBoss) {
    state.uiRevision++;
    bus.emit('combat:bossSpawned', {
      enemyId: id,
      enemyDefId: def.id,
      wx,
      wy,
    });
  }

  return entity;
}

/**
 * Drains due entries from state.waveQueue and materializes them strictly on deep
 * Sea-Fog tiles (>= 0.45) outside Safe Haven (wardStrength <= 0.25) on layer = 0.
 */
export function stepWaveSpawning(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  dt: number,
): number {
  if (state.waveQueue.length === 0) return 0;

  const grid = state.world.grid;
  const flowReady = isFlowFieldInitialized(state);
  let spawnedCount = 0;
  let cachedValidTiles: number[] | null = null;
  let cachedReachableTiles: number[] | null = null;
  const remaining: WaveSpawnEntry[] = [];

  for (let i = 0; i < state.waveQueue.length; i++) {
    const entry = state.waveQueue[i];
    entry.delay -= dt;
    if (entry.delay > 0) {
      remaining.push(entry);
      continue;
    }

    const def = content.enemies.get(entry.enemyDefId);
    let tileIdx = entry.spawnTileIdx;
    const isTileStillValid =
      tileIdx >= 0 &&
      tileIdx < grid.seaFogCurr.length &&
      grid.moveCost[tileIdx] < MOVE_COST_IMPASSABLE &&
      grid.seaFogCurr[tileIdx] >= MIN_SPAWN_SEA_FOG &&
      grid.wardStrength[tileIdx] <= MAX_SPAWN_WARD &&
      (def.flying || !flowReady || isTileReachableByGround(state, tileIdx));

    if (!isTileStillValid) {
      if (cachedValidTiles === null) {
        cachedValidTiles = state.world.findCoastalSpawnTiles(
          MIN_SPAWN_SEA_FOG,
          MAX_SPAWN_WARD,
          512,
        );
        cachedReachableTiles = flowReady
          ? cachedValidTiles.filter((idx) => isTileReachableByGround(state, idx))
          : cachedValidTiles;

        if (cachedReachableTiles.length === 0) {
          primeCoastalSeaFogSurge(state);
          cachedValidTiles = state.world.findCoastalSpawnTiles(
            MIN_SPAWN_SEA_FOG,
            MAX_SPAWN_WARD,
            512,
          );
          cachedReachableTiles = flowReady
            ? cachedValidTiles.filter((idx) => isTileReachableByGround(state, idx))
            : cachedValidTiles;
        }
        if (cachedReachableTiles.length === 0) {
          const fallback = findOutermostCoastalFallbackTiles(state);
          if (cachedValidTiles.length === 0) cachedValidTiles = fallback;
          cachedReachableTiles = flowReady
            ? fallback.filter((idx) => isTileReachableByGround(state, idx))
            : fallback;
        }
      }
      const pool =
        !def.flying && cachedReachableTiles && cachedReachableTiles.length > 0
          ? cachedReachableTiles
          : cachedValidTiles;
      if (pool.length > 0) {
        tileIdx = pickSpawnTileForSector(state, entry.sectorIdx, pool);
      } else {
        continue;
      }
    }

    if (tileIdx >= 0 && tileIdx < grid.seaFogCurr.length) {
      const tx = tileIdx % grid.width;
      const ty = Math.floor(tileIdx / grid.width);
      const jitterX = state.rngSim.range(0.25, 0.75);
      const jitterY = state.rngSim.range(0.25, 0.75);
      spawnEnemyEntity(state, content, bus, entry.enemyDefId, tx + jitterX, ty + jitterY);
      spawnedCount++;
    }
  }

  state.waveQueue = remaining;
  return spawnedCount;
}

/**
 * Post-Reclamation Endgame command: triggers an optional Coastal Sea-Fog Raid
 * once the Grand Harbor Lighthouse is lit.
 */
export function triggerCoastalRaid(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  modifier?: MoonModifier,
): CommandResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  if (state.phase === 'night') {
    return { ok: false, reason: 'not_day' };
  }
  if (!state.lighthouseLit) {
    return { ok: false, reason: 'lighthouse_requirements_unmet' };
  }

  const raidModifier: MoonModifier =
    modifier && modifier !== 'peaceful_autumn' && modifier !== 'all_hallows'
      ? modifier
      : 'sea_squall';

  state.buffs.festivalActiveTonight = false;
  state.moonModifier = raidModifier;
  state.phase = 'night';
  state.clockHour = 19.5;
  state.phaseElapsed = 0;
  state.wardFieldDirty = true;
  state.flowFieldDirty = true;

  // Ensure outer beach ring has low ward & surging sea-fog so raiders emerge strictly from coastal sea-fog
  const grid = state.world.grid;
  for (let i = 0; i < grid.coastalDist.length; i++) {
    if (grid.coastalDist[i] >= 1 && grid.coastalDist[i] <= 3) {
      grid.wardStrength[i] = Math.min(grid.wardStrength[i], 0.15);
    }
  }
  primeCoastalSeaFogSurge(state);

  startNightWave(state, content, bus, raidModifier);
  state.uiRevision++;

  bus.emit('phase:changed', {
    phase: 'night',
    day: state.day,
    moonModifier: raidModifier,
  });

  return { ok: true, reason: 'ok' };
}
