import type { ContentRegistries } from '../../content/registry.ts';
import type { SimulationEventBus } from '../../core/events.ts';
import {
  AGENT_FLAG_BEACON,
  AGENT_FLAG_BUILDING,
  AGENT_FLAG_ENEMY,
  AGENT_FLAG_VILLAGER,
  type SpatialHashGrid,
} from '../../core/spatialHash.ts';
import type {
  CommandResult,
  EnemyId,
  EntityId,
  ProjectileKind,
} from '../../core/types.ts';
import {
  DIRTY_FOG,
  MOVE_COST_IMPASSABLE,
  MOVE_COST_NORMAL,
  TerrainId,
  type FlowSample,
} from '../../world/types.ts';
import { getWarmthTier } from '../state.ts';
import type {
  BuildingEntity,
  EnemyEntity,
  ProjectileEntity,
  SimState,
} from '../types.ts';
import { getPetStars } from './economySystem.ts';
import { spawnEnemyEntity, stepWaveSpawning } from './waveSystem.ts';

// Pre-allocated zero-GC spatial query & flow-field scratch buffers
const ENEMY_QUERY_BUF = new Int32Array(256);
const SPLASH_QUERY_BUF = new Int32Array(128);
const SEP_QUERY_BUF = new Int32Array(64);
const WATCH_QUERY_BUF = new Int32Array(32);
const VILLAGER_QUERY_BUF = new Int32Array(32);
const BUILDING_QUERY_BUF = new Int32Array(128);
const BEACON_QUERY_BUF = new Int32Array(64);
const FLOW_SCRATCH: FlowSample = { vx: 0, vy: 0, dist: 0 };

const FOGBORN_ENEMY_IDS: ReadonlySet<EnemyId> = new Set<EnemyId>([
  'fog_wisp',
  'bog_wraith',
  'dread_lantern',
  'brine_herald',
]);

const PROJECTILE_COLORS: Readonly<Record<ProjectileKind, string>> = {
  candle: '#ffd166',
  cannon: '#ff7a2f',
  lantern: '#76f7df',
  spark: '#ffae42',
  cabin_ward: '#ffe680',
  brine_boulder: '#5c7c89',
};

const MAX_ACTIVE_ENEMIES = 160;
const NIGHT_WATCH_MANNING_RADIUS = 3.2;
const NIGHT_WATCH_LANTERN_RADIUS = 3.5;
const BOSS_FOG_TRAIL_CADENCE_TICKS = 15; // Strict 4 Hz (never 60 Hz!)

function hasUnlockedArchetypePerk(state: SimState, archetypeId: string): boolean {
  for (const v of state.villagers.values()) {
    if (v.archetypeId === archetypeId && v.perkUnlocked) {
      return true;
    }
  }
  return false;
}

function getPipistrelleRangeMult(state: SimState, content: ContentRegistries): number {
  if (state.phase !== 'night') return 1.0;
  const bat = state.pets.get('pipistrelle_bat');
  if (!bat || !bat.adopted) return 1.0;
  const def = content.pets.get('pipistrelle_bat');
  const stars = getPetStars(bat);
  const pct = def.perkTier1Value + (def.perkTier5Value - def.perkTier1Value) * ((stars - 1) / 4);
  return 1 + pct / 100;
}

function getWispSlowFactor(state: SimState, content: ContentRegistries): number {
  const wisp = state.pets.get('wisp_pup');
  if (!wisp || !wisp.adopted) return 0;
  const def = content.pets.get('wisp_pup');
  const stars = getPetStars(wisp);
  const pct = def.perkTier1Value + (def.perkTier5Value - def.perkTier1Value) * ((stars - 1) / 4);
  return pct / 100;
}

function isWaystoneCleansed(state: SimState): boolean {
  return state.shrines.get('ancient_runed_waystone')?.cleansed === true;
}

function isEnemyInBoundsWalkable(
  state: SimState,
  content: ContentRegistries,
  wx: number,
  wy: number,
  flying: boolean,
): boolean {
  const tx = Math.floor(wx);
  const ty = Math.floor(wy);
  if (!state.world.inBounds(tx, ty)) return false;
  if (flying) return true;
  const idx = state.world.tileIndex(tx, ty);
  const grid = state.world.grid;
  const terrain = grid.terrainId[idx];
  if (
    terrain === TerrainId.DEEP_OCEAN ||
    terrain === TerrainId.SHALLOW_WATER ||
    terrain === TerrainId.CLIFF_ROCK ||
    terrain === TerrainId.FRESHWATER_POND
  ) {
    return false;
  }

  // Timber Footbridge allows ground enemies & villagers to cross deep streams cleanly
  const bId = grid.buildingAt[idx];
  if (bId !== 0) {
    const b = state.buildings.get(bId);
    if (b && !b.ruined) {
      const bDef = content.buildings.get(b.defId);
      if (bDef.isBridge) return true;
      if (!bDef.walkableTrap) return false;
    }
  }

  if (terrain === TerrainId.FRESHWATER_STREAM && grid.waterDepth[idx] >= 0.25) {
    return false;
  }
  if (grid.obstacleAt[idx] !== 0 || grid.moveCost[idx] >= MOVE_COST_IMPASSABLE) {
    return false;
  }
  return true;
}

function distToBuildingEdge(wx: number, wy: number, b: BuildingEntity): number {
  const minX = b.tx;
  const maxX = b.tx + b.width;
  const minY = b.ty;
  const maxY = b.ty + b.height;
  const clampedX = Math.max(minX, Math.min(maxX, wx));
  const clampedY = Math.max(minY, Math.min(maxY, wy));
  return Math.hypot(wx - clampedX, wy - clampedY);
}

function spawnProjectile(
  state: SimState,
  kind: ProjectileKind,
  x: number,
  y: number,
  targetX: number,
  targetY: number,
  targetId: EntityId | null,
  speed: number,
  damage: number,
  splashRadius: number,
  homing: boolean,
  antiFogMultiplier: number,
): ProjectileEntity {
  const id = state.nextEntityId++;
  const proj: ProjectileEntity = {
    id,
    kind,
    layer: 0,
    x,
    y,
    prevX: x,
    prevY: y,
    targetX,
    targetY,
    targetId,
    speed,
    damage,
    splashRadius,
    homing,
    antiFogMultiplier,
    color: PROJECTILE_COLORS[kind],
  };
  state.projectiles.set(id, proj);
  return proj;
}

function applyDamageToEnemy(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  enemy: EnemyEntity,
  rawDamage: number,
  antiFogMultiplier: number,
  stripsStealth: boolean,
): boolean {
  if (!state.enemies.has(enemy.id) || enemy.hp <= 0) return false;

  const isFogborn = FOGBORN_ENEMY_IDS.has(enemy.defId);
  const mult = isFogborn ? antiFogMultiplier : 1.0;
  const finalDamage = Math.max(1, Math.round(rawDamage * mult));

  if (stripsStealth && enemy.stealthed) {
    enemy.stealthed = false;
  }

  enemy.hp = Math.max(0, enemy.hp - finalDamage);
  enemy.hitFlash = 0.16;

  bus.emit('combat:enemyHit', {
    enemyId: enemy.id,
    enemyDefId: enemy.defId,
    wx: enemy.x,
    wy: enemy.y,
    damage: finalDamage,
    crit: mult > 1.05,
  });

  if (enemy.hp <= 0) {
    killEnemy(state, content, bus, enemy);
    return true;
  }
  return false;
}

function killEnemy(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  enemy: EnemyEntity,
): void {
  if (!state.enemies.delete(enemy.id)) return;

  const def = content.enemies.get(enemy.defId);
  state.nightStats.monstersDefeated++;
  state.totalMonstersDefeated++;

  if (def.isBoss) {
    state.nightStats.bossDefeated = true;
  }
  if (enemy.shroudRadius > 0) {
    state.wardFieldDirty = true;
  }

  const moonMult = content.moonModifiers[state.moonModifier].emberRewardMult;
  const shrineMult = isWaystoneCleansed(state) ? 1.15 : 1.0;
  const embers = Math.max(1, Math.round(def.emberDrop * moonMult * shrineMult));
  const witchstone = def.witchstoneDrop;

  const dropId = state.nextEntityId++;
  state.drops.set(dropId, {
    id: dropId,
    layer: 0,
    x: enemy.x,
    y: enemy.y,
    embers,
    timber: 0,
    stone: 0,
    witchstone,
    age: 0,
  });

  state.uiRevision++;
  bus.emit('combat:enemyDied', {
    enemyId: enemy.id,
    enemyDefId: enemy.defId,
    wx: enemy.x,
    wy: enemy.y,
    isBoss: def.isBoss,
    embers,
  });
}

/**
 * Applies damage to a player building.
 * Zero-Punishment Cozy Contract: destroyed non-Cabin buildings ALWAYS transition
 * into BatteredRuin (`ruined: true`, preserving `defId` & `level`) instead of deleting!
 */
export function damageBuilding(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  building: BuildingEntity,
  rawDamage: number,
): void {
  if (building.ruined || building.hp <= 0) return;

  building.hp = Math.max(0, building.hp - Math.max(1, Math.round(rawDamage)));
  const isCabin = building.id === state.cabinBuildingId;

  if (building.hp <= 0 && !isCabin) {
    building.ruined = true;
    building.overbright = false;
    const def = content.buildings.get(building.defId);
    // Ruined structures stop obstructing flow-field while keeping buildingAt[] for in-place repair
    if (!def.isPathFlag) {
      for (let dy = 0; dy < building.height; dy++) {
        for (let dx = 0; dx < building.width; dx++) {
          const px = building.tx + dx;
          const py = building.ty + dy;
          if (state.world.inBounds(px, py)) {
            state.world.updateMoveCostOnLayer(px, py, building.layer, MOVE_COST_NORMAL);
          }
        }
      }
    }
    state.wardFieldDirty = true;
    state.flowFieldDirty = true;
    state.cozinessDirty = true;
    state.lightsDirty = true;
  }

  state.uiRevision++;
  bus.emit('building:damaged', {
    entityId: building.id,
    defId: building.defId,
    tx: building.tx,
    ty: building.ty,
    hp: building.hp,
    maxHp: building.maxHp,
    ruined: building.ruined,
  });
}

function checkNightWatchManning(
  state: SimState,
  spatialHash: SpatialHashGrid,
  bx: number,
  by: number,
): boolean {
  const count = spatialHash.queryRadius(
    bx,
    by,
    NIGHT_WATCH_MANNING_RADIUS,
    AGENT_FLAG_VILLAGER,
    WATCH_QUERY_BUF,
    0,
  );
  for (let i = 0; i < count; i++) {
    const v = state.villagers.get(WATCH_QUERY_BUF[i]);
    if (v && v.layer === 0 && v.jobId === 'night_watch' && !v.indoors && v.spookedTimer <= 0) {
      return true;
    }
  }
  return false;
}

function getNearbyBeaconDamageMult(
  state: SimState,
  content: ContentRegistries,
  spatialHash: SpatialHashGrid,
  bx: number,
  by: number,
): number {
  let mult = 1.0;

  if (spatialHash.count > 0) {
    const count = spatialHash.queryRadius(bx, by, 6.5, AGENT_FLAG_BEACON, BEACON_QUERY_BUF, 0);
    for (let i = 0; i < count; i++) {
      const b = state.buildings.get(BEACON_QUERY_BUF[i]);
      if (!b || b.ruined || b.layer !== 0 || b.constructionProgress < 1) continue;
      if (b.defId === 'cabin_hearth') continue;
      const dx = b.tx + b.width * 0.5 - bx;
      const dy = b.ty + b.height * 0.5 - by;
      if (dx * dx + dy * dy <= 36) {
        if (b.overbright || b.crystalLensInstalled || state.buffs.incenseNightsLeft > 0) {
          mult = Math.max(mult, 1.15);
        } else if (b.defId === 'hearth_beacon' && b.level > 1) {
          mult = Math.max(mult, 1.1);
        }
      }
    }
    return mult;
  }

  for (const b of state.buildings.values()) {
    if (b.ruined || b.layer !== 0 || b.constructionProgress < 1) continue;
    const def = content.buildings.get(b.defId);
    if (!def.isFogAnchor || b.defId === 'cabin_hearth') continue;
    const dx = b.tx + b.width * 0.5 - bx;
    const dy = b.ty + b.height * 0.5 - by;
    if (dx * dx + dy * dy <= 36) {
      if (b.overbright || b.crystalLensInstalled || state.buffs.incenseNightsLeft > 0) {
        mult = Math.max(mult, 1.15);
      } else if (b.defId === 'hearth_beacon' && b.level > 1) {
        mult = Math.max(mult, 1.1);
      }
    }
  }
  return mult;
}

function selectTowerTarget(
  state: SimState,
  content: ContentRegistries,
  building: BuildingEntity,
  bx: number,
  by: number,
  candidateCount: number,
  antiAir: boolean,
  stripsShroud: boolean,
  excludeId: EntityId = 0,
): EnemyEntity | null {
  let best: EnemyEntity | null = null;
  let bestScore = -Infinity;

  for (let i = 0; i < candidateCount; i++) {
    const eId = ENEMY_QUERY_BUF[i];
    if (eId === excludeId) continue;
    const e = state.enemies.get(eId);
    if (!e || e.hp <= 0 || e.layer !== 0) continue;
    if (e.flying && !antiAir) continue;
    if (e.stealthed && !stripsShroud) continue;

    const dx = e.x - bx;
    const dy = e.y - by;
    const distSq = dx * dx + dy * dy;
    let score = 0;

    switch (building.targeting) {
      case 'closest':
        score = -distSq;
        break;
      case 'strongest':
        score = e.hp * 1000 - distSq;
        break;
      case 'fastest':
        score = e.speed * 1000 - distSq;
        break;
      case 'fogborn': {
        const def = content.enemies.get(e.defId);
        const priority =
          (e.shroudRadius > 0 ? 4 : 0) +
          (e.stealthed ? 3 : 0) +
          (def.isBoss ? 3 : 0) +
          (FOGBORN_ENEMY_IDS.has(e.defId) ? 2 : 0);
        score = priority * 10000 + e.hp - distSq;
        break;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      best = e;
    }
  }

  return best;
}

function stepNightWatchAndPetAuras(
  state: SimState,
  content: ContentRegistries,
  spatialHash: SpatialHashGrid,
): void {
  // Night Watch storm-lantern sweep slows nearby enemies & T2 Watchpost reveals stealth
  for (const v of state.villagers.values()) {
    if (v.jobId !== 'night_watch' || v.indoors || v.layer !== 0 || v.spookedTimer > 0) continue;
    const wp = v.workplaceId ? state.buildings.get(v.workplaceId) : null;
    const revealsStealth = wp !== null && wp !== undefined && !wp.ruined && wp.level >= 2;

    const hitCount = spatialHash.queryRadius(
      v.x,
      v.y,
      NIGHT_WATCH_LANTERN_RADIUS,
      AGENT_FLAG_ENEMY,
      ENEMY_QUERY_BUF,
      0,
    );
    for (let i = 0; i < hitCount; i++) {
      const e = state.enemies.get(ENEMY_QUERY_BUF[i]);
      if (!e) continue;
      e.slowFactor = Math.max(e.slowFactor, 0.25);
      e.slowTimer = Math.max(e.slowTimer, 0.75);
      if (revealsStealth && e.stealthed) {
        e.stealthed = false;
      }
    }
  }

  // Wisp the Ghost Pup spectral aura slows nearby enemies & exposes stealthed Bog Wraiths
  const wisp = state.pets.get('wisp_pup');
  if (wisp && wisp.adopted && wisp.layer === 0) {
    const slowFactor = getWispSlowFactor(state, content);
    const hitCount = spatialHash.queryRadius(
      wisp.x,
      wisp.y,
      5.0,
      AGENT_FLAG_ENEMY,
      ENEMY_QUERY_BUF,
      0,
    );
    for (let i = 0; i < hitCount; i++) {
      const e = state.enemies.get(ENEMY_QUERY_BUF[i]);
      if (!e) continue;
      e.slowFactor = Math.max(e.slowFactor, slowFactor);
      e.slowTimer = Math.max(e.slowTimer, 0.75);
      if (e.stealthed) {
        e.stealthed = false;
      }
    }
  }
}

function stepTowersAndTraps(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  spatialHash: SpatialHashGrid,
  dt: number,
): void {
  const isToasty = getWarmthTier(state.cabinWarmth) === 'toasty';
  const baseWarmthRateMult = isToasty ? 1.15 : 1.0;
  const pipistrelleRangeMult = getPipistrelleRangeMult(state, content);
  const hasCorvusPerk = hasUnlockedArchetypePerk(state, 'corvus_watch');
  const hasTobyPerk = hasUnlockedArchetypePerk(state, 'toby_wick');

  for (const b of state.buildings.values()) {
    if (b.pulseTimer > 0) {
      b.pulseTimer = Math.max(0, b.pulseTimer - dt);
    }
    if (b.cooldown > 0) {
      b.cooldown = Math.max(0, b.cooldown - dt);
    }

    if (b.ruined || b.layer !== 0 || b.constructionProgress < 1) continue;

    const bx = b.tx + b.width * 0.5;
    const by = b.ty + b.height * 0.5;

    // Cabin Hearth auto-defense Ward bolt
    if (b.defId === 'cabin_hearth') {
      if (state.cabinWardCooldown <= 0 && state.enemies.size > 0) {
        const tierIdx = Math.min(content.cabinTiers.length - 1, Math.max(0, b.level - 1));
        const tier = content.cabinTiers[tierIdx];
        const wardRange = 5.5 + (b.level - 1) * 0.5 + (b.crystalLensInstalled ? 1.5 : 0);
        const count = spatialHash.queryRadius(
          bx,
          by,
          wardRange,
          AGENT_FLAG_ENEMY,
          ENEMY_QUERY_BUF,
          0,
        );
        const target = selectTowerTarget(state, content, b, bx, by, count, true, true);
        if (target) {
          const wardDamage = Math.round(tier.wardDamage * (isToasty ? 1.2 : 1.0));
          spawnProjectile(
            state,
            'cabin_ward',
            bx,
            by,
            target.x,
            target.y,
            target.id,
            12.5,
            wardDamage,
            0,
            true,
            1.2,
          );
          state.cabinWardCooldown = Math.max(1.15, 2.2 - (b.level - 1) * 0.25);
          b.lastAngle = Math.atan2(target.y - by, target.x - bx);
          b.pulseTimer = 0.45;
          bus.emit('combat:towerFired', {
            buildingId: b.id,
            defId: b.defId,
            wx: bx,
            wy: by,
            targetX: target.x,
            targetY: target.y,
          });
        }
      }
      continue;
    }

    const def = content.buildings.get(b.defId);
    const combat = def.combat;
    if (!combat || b.cooldown > 0) continue;
    if (state.enemies.size === 0 && b.defId !== 'salt_bell_ward') continue;

    const manned =
      !def.walkableTrap && checkNightWatchManning(state, spatialHash, bx, by);
    let fireRateMult = baseWarmthRateMult * (manned ? 1.35 : 1.0);
    if (b.defId === 'candle_turret' && hasTobyPerk) {
      fireRateMult *= 1.12;
    }

    const levelRangeBonus =
      b.level > 1
        ? b.defId === 'lantern_spire'
          ? 0.8
          : b.defId === 'candle_turret'
            ? 0.6
            : 0.4
        : 0;
    const lensRangeBonus = b.crystalLensInstalled ? 1.5 : 0;
    const corvusRangeMult = manned && hasCorvusPerk ? 1.15 : 1.0;
    const effectiveRange =
      (combat.range + levelRangeBonus + lensRangeBonus) * pipistrelleRangeMult * corvusRangeMult;
    const beaconDmgMult = getNearbyBeaconDamageMult(state, content, spatialHash, bx, by);
    const effectiveDamage =
      combat.damage * (b.level > 1 ? 1.35 : 1.0) * beaconDmgMult;
    const effectiveCooldown = combat.cooldown / fireRateMult;

    const count =
      state.enemies.size > 0
        ? spatialHash.queryRadius(bx, by, effectiveRange, AGENT_FLAG_ENEMY, ENEMY_QUERY_BUF, 0)
        : 0;
    if (count === 0 && b.defId !== 'salt_bell_ward') continue;

    // 1. Walkable Bramble Snare trap
    if (b.defId === 'bramble_snare') {
      let triggered = false;
      const slowFactor = b.level > 1 ? 0.6 : combat.slowFactor;
      const slowDuration = combat.slowDuration;
      for (let i = 0; i < count; i++) {
        const e = state.enemies.get(ENEMY_QUERY_BUF[i]);
        if (!e || e.flying || e.hp <= 0) continue;
        triggered = true;
        e.slowFactor = Math.max(e.slowFactor, slowFactor);
        e.slowTimer = Math.max(e.slowTimer, slowDuration);
        if (b.level > 1 && e.speed >= 1.5) {
          e.stunTimer = Math.max(e.stunTimer, 0.55);
        }
        const stalkerMult = e.defId === 'briar_stalker' ? 1.4 : 1.0;
        applyDamageToEnemy(state, content, bus, e, effectiveDamage * stalkerMult, 1.0, false);
      }
      if (triggered) {
        b.cooldown = effectiveCooldown;
        b.pulseTimer = 0.4;
        bus.emit('combat:snarePulse', { wx: bx, wy: by });
      }
      continue;
    }

    // 2. Salt-Bell Ward: sonic knockback + Sea-Fog tendril pushback + stealth/shroud strip
    if (b.defId === 'salt_bell_ward') {
      let hitAny = false;
      let strippedShroud = false;
      const stunDuration = b.level > 1 ? 3.2 : 2.2;
      const knockbackDist = b.level > 1 ? 1.75 : 1.35;

      for (let i = 0; i < count; i++) {
        const e = state.enemies.get(ENEMY_QUERY_BUF[i]);
        if (!e || e.hp <= 0) continue;
        hitAny = true;

        // Strip stealth & stun chill-shroud
        if (e.stealthed) e.stealthed = false;
        e.stunTimer = Math.max(e.stunTimer, stunDuration);
        e.slowFactor = Math.max(e.slowFactor, combat.slowFactor);
        e.slowTimer = Math.max(e.slowTimer, combat.slowDuration);
        if (e.shroudRadius > 0) {
          strippedShroud = true;
        }

        // Sonic knockback away from bell (stepped fallback avoids clipping inside solid walls/buildings)
        const dx = e.x - bx;
        const dy = e.y - by;
        const dist = Math.hypot(dx, dy);
        const nx = dist > 0.01 ? dx / dist : 1;
        const ny = dist > 0.01 ? dy / dist : 0;
        const knockSteps = [1.0, 0.7, 0.4];
        for (let k = 0; k < knockSteps.length; k++) {
          const pushedX = e.x + nx * knockbackDist * knockSteps[k];
          const pushedY = e.y + ny * knockbackDist * knockSteps[k];
          if (isEnemyInBoundsWalkable(state, content, pushedX, pushedY, e.flying)) {
            e.x = pushedX;
            e.y = pushedY;
            break;
          }
        }

        applyDamageToEnemy(state, content, bus, e, effectiveDamage, 1.25, true);
      }

      let fogRepelled = false;
      if (hitAny || state.phase === 'night') {
        // Push creeping Sea-Fog tendrils back around the Salt-Bell
        const fogPushRadius = effectiveRange + 1.5;
        const fogR = Math.ceil(fogPushRadius);
        const fogRSq = fogPushRadius * fogPushRadius;
        const grid = state.world.grid;
        const minX = Math.max(0, Math.floor(bx) - fogR);
        const maxX = Math.min(grid.width - 1, Math.ceil(bx) + fogR);
        const minY = Math.max(0, Math.floor(by) - fogR);
        const maxY = Math.min(grid.height - 1, Math.ceil(by) + fogR);
        let hasDeepTendril = hitAny;
        if (!hasDeepTendril) {
          for (let ty = minY; ty <= maxY && !hasDeepTendril; ty++) {
            for (let tx = minX; tx <= maxX; tx++) {
              const ddx = tx + 0.5 - bx;
              const ddy = ty + 0.5 - by;
              if (ddx * ddx + ddy * ddy <= fogRSq && grid.seaFogCurr[ty * grid.width + tx] >= 0.35) {
                hasDeepTendril = true;
                break;
              }
            }
          }
        }
        if (hasDeepTendril) {
          for (let ty = minY; ty <= maxY; ty++) {
            for (let tx = minX; tx <= maxX; tx++) {
              const ddx = tx + 0.5 - bx;
              const ddy = ty + 0.5 - by;
              if (ddx * ddx + ddy * ddy <= fogRSq) {
                const idx = ty * grid.width + tx;
                if (grid.seaFogCurr[idx] > 0) {
                  grid.seaFogCurr[idx] = Math.max(0, grid.seaFogCurr[idx] - 0.55);
                  state.world.markChunkDirty(tx, ty, DIRTY_FOG);
                  fogRepelled = true;
                }
              }
            }
          }
          if (fogRepelled) {
            grid.seaFogVersion++;
          }
        }
      }

      if (hitAny || fogRepelled) {
        // T2 Resonant Carillon heals nearby damaged fences via O(1) spatial query
        if (b.level > 1) {
          const nearWalls = spatialHash.queryRadius(
            bx,
            by,
            4.0,
            AGENT_FLAG_BUILDING,
            BUILDING_QUERY_BUF,
            0,
          );
          for (let i = 0; i < nearWalls; i++) {
            const ally = state.buildings.get(BUILDING_QUERY_BUF[i]);
            if (!ally || ally.ruined || ally.hp >= ally.maxHp || ally.defId !== 'briar_wall') {
              continue;
            }
            const ddx = ally.tx + 0.5 - bx;
            const ddy = ally.ty + 0.5 - by;
            if (ddx * ddx + ddy * ddy <= 12.25) {
              ally.hp = Math.min(ally.maxHp, ally.hp + 12);
            }
          }
        }

        if (strippedShroud) {
          state.wardFieldDirty = true;
        }
        b.cooldown = effectiveCooldown;
        b.pulseTimer = 0.65;
        bus.emit('combat:saltBellPulse', { wx: bx, wy: by, radius: effectiveRange });
      }
      continue;
    }

    // 3. Projectile Towers: candle_turret, jack_o_cannon, lantern_spire
    const target = selectTowerTarget(
      state,
      content,
      b,
      bx,
      by,
      count,
      combat.antiAir,
      combat.stripsShroud,
    );
    if (!target) continue;

    b.lastAngle = Math.atan2(target.y - by, target.x - bx);
    b.cooldown = effectiveCooldown;
    b.pulseTimer = 0.25;

    if (combat.projectileKind === 'lantern') {
      if (target.stealthed) target.stealthed = false;
      spawnProjectile(
        state,
        'lantern',
        bx,
        by,
        target.x,
        target.y,
        target.id,
        15.0,
        effectiveDamage,
        0,
        true,
        1.4,
      );
      // T2 Solar Spire chains beam to a second target in range
      if (b.level > 1) {
        const second = selectTowerTarget(
          state,
          content,
          b,
          bx,
          by,
          count,
          combat.antiAir,
          combat.stripsShroud,
          target.id,
        );
        if (second) {
          if (second.stealthed) second.stealthed = false;
          spawnProjectile(
            state,
            'lantern',
            bx,
            by,
            second.x,
            second.y,
            second.id,
            15.0,
            Math.round(effectiveDamage * 0.75),
            0,
            true,
            1.4,
          );
        }
      }
    } else if (combat.projectileKind === 'cannon') {
      spawnProjectile(
        state,
        'cannon',
        bx,
        by,
        target.x,
        target.y,
        target.id,
        7.5,
        effectiveDamage,
        combat.splashRadius + (b.level > 1 ? 0.35 : 0),
        false,
        1.0,
      );
    } else if (combat.projectileKind === 'candle') {
      spawnProjectile(
        state,
        'candle',
        bx,
        by,
        target.x,
        target.y,
        target.id,
        11.5,
        effectiveDamage,
        0,
        true,
        1.0,
      );
      // T2 Candelabra Turret fires secondary bolt at a second target if present
      if (b.level > 1) {
        const second = selectTowerTarget(
          state,
          content,
          b,
          bx,
          by,
          count,
          combat.antiAir,
          combat.stripsShroud,
          target.id,
        );
        if (second) {
          spawnProjectile(
            state,
            'candle',
            bx,
            by,
            second.x,
            second.y,
            second.id,
            11.5,
            Math.round(effectiveDamage * 0.7),
            0,
            true,
            1.0,
          );
        }
      }
    }

    bus.emit('combat:towerFired', {
      buildingId: b.id,
      defId: b.defId,
      wx: bx,
      wy: by,
      targetX: target.x,
      targetY: target.y,
    });
  }
}

function stepProjectiles(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  spatialHash: SpatialHashGrid,
  dt: number,
): void {
  if (state.projectiles.size === 0) return;

  const toDelete: EntityId[] = [];

  for (const p of state.projectiles.values()) {
    p.prevX = p.x;
    p.prevY = p.y;

    if (p.kind !== 'brine_boulder' && p.homing && p.targetId !== null) {
      const target = state.enemies.get(p.targetId);
      if (target && target.hp > 0) {
        p.targetX = target.x;
        p.targetY = target.y;
      }
    }

    const dx = p.targetX - p.x;
    const dy = p.targetY - p.y;
    const dist = Math.hypot(dx, dy);
    const step = p.speed * dt;

    if (dist <= step + 0.35) {
      p.x = p.targetX;
      p.y = p.targetY;
      toDelete.push(p.id);

      bus.emit('combat:projectileImpact', {
        kind: p.kind,
        wx: p.x,
        wy: p.y,
        splashRadius: p.splashRadius,
      });

      if (p.kind === 'brine_boulder') {
        const targetBuilding = p.targetId !== null ? state.buildings.get(p.targetId) : undefined;
        if (targetBuilding && !targetBuilding.ruined) {
          damageBuilding(state, content, bus, targetBuilding, p.damage);
        }
        continue;
      }

      const stripsStealth = p.kind === 'lantern' || p.kind === 'spark';
      if (p.splashRadius > 0) {
        const hitCount = spatialHash.queryRadius(
          p.x,
          p.y,
          p.splashRadius,
          AGENT_FLAG_ENEMY,
          SPLASH_QUERY_BUF,
          0,
        );
        for (let i = 0; i < hitCount; i++) {
          const e = state.enemies.get(SPLASH_QUERY_BUF[i]);
          if (!e) continue;
          if (p.kind === 'cannon' && e.flying) continue;
          applyDamageToEnemy(state, content, bus, e, p.damage, p.antiFogMultiplier, stripsStealth);
        }
      } else {
        let hitEnemy = p.targetId !== null ? state.enemies.get(p.targetId) : undefined;
        if (!hitEnemy) {
          const nearCount = spatialHash.queryRadius(
            p.x,
            p.y,
            0.9,
            AGENT_FLAG_ENEMY,
            SPLASH_QUERY_BUF,
            0,
          );
          if (nearCount > 0) {
            hitEnemy = state.enemies.get(SPLASH_QUERY_BUF[0]);
          }
        }
        if (hitEnemy) {
          applyDamageToEnemy(
            state,
            content,
            bus,
            hitEnemy,
            p.damage,
            p.antiFogMultiplier,
            stripsStealth,
          );
        }
      }
    } else if (dist > 0.0001) {
      p.x += (dx / dist) * step;
      p.y += (dy / dist) * step;
    }
  }

  for (let i = 0; i < toDelete.length; i++) {
    state.projectiles.delete(toDelete[i]);
  }
}

/**
 * O(1) spatial-hash local building lookup eliminating 60 Hz O(E x B) full building scans!
 * Pads query radius by +2.5 tiles to account for up-to-3x3 building centers vs edges.
 */
function findNearestAttackableBuildingSpatial(
  state: SimState,
  content: ContentRegistries,
  spatialHash: SpatialHashGrid,
  wx: number,
  wy: number,
  maxRange: number,
  preferPriority: 'any' | 'beacon' | 'fence_or_beacon',
  flyerPriorityOnly = false,
): BuildingEntity | null {
  let best: BuildingEntity | null = null;
  let bestScore = Infinity;

  const evaluate = (b: BuildingEntity): void => {
    if (b.ruined || b.layer !== 0) return;
    const def = content.buildings.get(b.defId);
    if (def.isPathFlag || def.walkableTrap || def.isBridge) return;

    if (
      flyerPriorityOnly &&
      b.defId !== 'cabin_hearth' &&
      b.defId !== 'hearth_beacon' &&
      b.defId !== 'lantern_spire' &&
      def.combat === null
    ) {
      return;
    }

    const dist = distToBuildingEdge(wx, wy, b);
    if (dist > maxRange) return;

    let bias = 0;
    if (preferPriority === 'beacon' && (b.defId === 'hearth_beacon' || b.defId === 'lantern_spire')) {
      bias = -6;
    } else if (
      preferPriority === 'fence_or_beacon' &&
      (def.isWall || b.defId === 'hearth_beacon')
    ) {
      bias = -2.5;
    }
    const score = dist + bias;
    if (score < bestScore) {
      bestScore = score;
      best = b;
    }
  };

  if (spatialHash.count > 0) {
    const count = spatialHash.queryRadius(
      wx,
      wy,
      maxRange + 2.5,
      AGENT_FLAG_BUILDING,
      BUILDING_QUERY_BUF,
      0,
    );
    for (let i = 0; i < count; i++) {
      const b = state.buildings.get(BUILDING_QUERY_BUF[i]);
      if (b) evaluate(b);
    }
    return best;
  }

  for (const b of state.buildings.values()) {
    evaluate(b);
  }
  return best;
}

function findFlyerSteeringTarget(
  flyerTargets: readonly BuildingEntity[],
  wx: number,
  wy: number,
): BuildingEntity | null {
  let best: BuildingEntity | null = null;
  let bestScore = Infinity;

  for (let i = 0; i < flyerTargets.length; i++) {
    const b = flyerTargets[i];
    if (b.ruined) continue;
    const dist = distToBuildingEdge(wx, wy, b);
    const bias =
      b.defId === 'hearth_beacon' || b.defId === 'lantern_spire' ? -6 : 0;
    const score = dist + bias;
    if (score < bestScore) {
      bestScore = score;
      best = b;
    }
  }
  return best;
}

function spookNearbyVillagers(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  spatialHash: SpatialHashGrid,
  enemy: EnemyEntity,
): void {
  const count = spatialHash.queryRadius(
    enemy.x,
    enemy.y,
    2.6,
    AGENT_FLAG_VILLAGER,
    VILLAGER_QUERY_BUF,
    0,
  );
  if (count === 0) return;

  const pipistrelle = state.pets.get('pipistrelle_bat');
  const cabinX = state.world.cabinAnchor.tx + 1.5;
  const cabinY = state.world.cabinAnchor.ty + 1.5;

  for (let i = 0; i < count; i++) {
    const v = state.villagers.get(VILLAGER_QUERY_BUF[i]);
    if (!v || v.layer !== 0 || v.indoors || v.spookedTimer > 0) continue;

    // 5-Heart Hearthkin immunity
    if (v.playerFriendship >= 500) continue;

    // Pipistrelle steadies nearby Night Watch nerves
    if (v.jobId === 'night_watch' && pipistrelle && pipistrelle.adopted) {
      const pdx = v.x - pipistrelle.x;
      const pdy = v.y - pipistrelle.y;
      if (pdx * pdx + pdy * pdy <= 36) continue;
    }

    const dx = v.x - enemy.x;
    const dy = v.y - enemy.y;
    const dist = Math.hypot(dx, dy);

    // Night Watch stands firm unless directly overwhelmed at point-blank range
    if (v.jobId === 'night_watch') {
      if (dist > 1.0) continue;
      let spookResist = 0;
      for (const tId of v.traits) {
        spookResist += content.traits.get(tId).spookResist;
      }
      if (state.rngSim.chance(Math.min(0.85, spookResist))) continue;
    }

    // Zero-Death Cozy Contract: villagers NEVER die — they become spooked and retreat safely indoors
    v.mood = 'spooked';
    v.spookedTimer = 45;
    v.taskKind = 'retreat';
    v.activePath = [];
    v.pathIndex = 0;
    v.pendingPath = null;

    const home = v.homeId !== null ? state.buildings.get(v.homeId) : undefined;
    if (home && !home.ruined) {
      v.taskTargetX = home.tx + home.width * 0.5;
      v.taskTargetY = home.ty + home.height * 0.5;
    } else {
      v.taskTargetX = cabinX;
      v.taskTargetY = cabinY;
    }

    state.uiRevision++;
    bus.emit('villager:spooked', {
      villagerId: v.id,
      wx: v.x,
      wy: v.y,
    });
  }
}

/**
 * Throttled strictly to 4 Hz (called only when state.tick % 15 === 0).
 * Bumps ONLY `grid.seaFogVersion` (never `miasmaVersion`!).
 */
function depositBossSeaFogTrail(state: SimState, wx: number, wy: number): void {
  const grid = state.world.grid;
  const cx = Math.floor(wx);
  const cy = Math.floor(wy);
  const offsets: ReadonlyArray<readonly [number, number]> = [
    [0, 0],
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  let changed = false;
  for (let i = 0; i < offsets.length; i++) {
    const tx = cx + offsets[i][0];
    const ty = cy + offsets[i][1];
    if (!state.world.inBounds(tx, ty)) continue;
    const idx = ty * grid.width + tx;
    const prev = grid.seaFogCurr[idx];
    const next = Math.min(1, Math.max(prev, 0.35) + (i === 0 ? 0.35 : 0.15));
    if (next > prev + 0.005) {
      grid.seaFogCurr[idx] = next;
      state.world.markChunkDirty(tx, ty, DIRTY_FOG);
      changed = true;
    }
  }
  if (changed) {
    grid.seaFogVersion++;
  }
}

function stepEnemies(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  spatialHash: SpatialHashGrid,
  dt: number,
): void {
  if (state.enemies.size === 0) return;

  const cabin = state.buildings.get(state.cabinBuildingId);
  const cabinX = cabin ? cabin.tx + cabin.width * 0.5 : state.world.cabinAnchor.tx + 1.5;
  const cabinY = cabin ? cabin.ty + cabin.height * 0.5 : state.world.cabinAnchor.ty + 1.5;

  const incenseSlowMult = state.buffs.incenseNightsLeft > 0 ? 0.85 : 1.0;
  const hasFionaPerk = hasUnlockedArchetypePerk(state, 'fiona_tide');
  const grid = state.world.grid;
  const runBossFogTrailTick = state.tick % BOSS_FOG_TRAIL_CADENCE_TICKS === 0;

  // Snapshot IDs so summoning Fog Wisps or thorn-death does not disturb iteration
  const enemyIds = Array.from(state.enemies.keys());

  // Build flyer priority target list ONCE per tick (only if any flyer exists) instead of O(E x B)!
  let hasAnyFlyer = false;
  for (let i = 0; i < enemyIds.length; i++) {
    if (state.enemies.get(enemyIds[i])?.flying) {
      hasAnyFlyer = true;
      break;
    }
  }
  let flyerTargets: BuildingEntity[] | null = null;
  if (hasAnyFlyer) {
    flyerTargets = [];
    for (const b of state.buildings.values()) {
      if (b.ruined || b.layer !== 0) continue;
      const bDef = content.buildings.get(b.defId);
      if (
        b.defId === 'cabin_hearth' ||
        b.defId === 'hearth_beacon' ||
        b.defId === 'lantern_spire' ||
        (bDef.combat !== null && !bDef.walkableTrap)
      ) {
        flyerTargets.push(b);
      }
    }
  }

  const pendingSummons: Array<{
    defId: EnemyId;
    wx: number;
    wy: number;
    fallbackX: number;
    fallbackY: number;
  }> = [];

  for (let idx = 0; idx < enemyIds.length; idx++) {
    const e = state.enemies.get(enemyIds[idx]);
    if (!e || e.hp <= 0) continue;

    e.prevX = e.x;
    e.prevY = e.y;

    if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);
    if (e.attackCooldown > 0) e.attackCooldown = Math.max(0, e.attackCooldown - dt);
    if (e.slowTimer > 0) {
      e.slowTimer = Math.max(0, e.slowTimer - dt);
      if (e.slowTimer <= 0) e.slowFactor = 0;
    }

    const wasStunned = e.stunTimer > 0;
    if (e.stunTimer > 0) {
      e.stunTimer = Math.max(0, e.stunTimer - dt);
      if (wasStunned && e.stunTimer <= 0 && e.shroudRadius > 0) {
        state.wardFieldDirty = true;
      }
      continue;
    }

    const def = content.enemies.get(e.defId);

    // Boss trailing live Sea-Fog (strictly 4 Hz!) & periodic Fog Wisp summoning
    if (def.isBoss) {
      if (runBossFogTrailTick) {
        depositBossSeaFogTrail(state, e.x, e.y);
      }
      if (def.summonsDefId && def.summonCooldown > 0) {
        e.summonTimer -= dt;
        if (e.summonTimer <= 0) {
          e.summonTimer = def.summonCooldown;
          if (state.enemies.size + pendingSummons.length < MAX_ACTIVE_ENEMIES) {
            pendingSummons.push(
              {
                defId: def.summonsDefId,
                wx: e.x + 0.8,
                wy: e.y + 0.3,
                fallbackX: e.x,
                fallbackY: e.y,
              },
              {
                defId: def.summonsDefId,
                wx: e.x - 0.8,
                wy: e.y - 0.3,
                fallbackX: e.x,
                fallbackY: e.y,
              },
            );
          }
        }
      }
    }

    // Spook nearby exposed surface villagers (zero-death safe retreat)
    spookNearbyVillagers(state, content, bus, spatialHash, e);

    // O(1) spatial lookup for melee or ranged attackable building in reach
    const attackReach = Math.max(1.15, def.rangedAttackRange);
    const preferPriority: 'any' | 'beacon' | 'fence_or_beacon' =
      e.defId === 'dread_lantern'
        ? 'beacon'
        : e.defId === 'cinder_imp'
          ? 'fence_or_beacon'
          : 'any';
    const attackTarget = findNearestAttackableBuildingSpatial(
      state,
      content,
      spatialHash,
      e.x,
      e.y,
      attackReach,
      preferPriority,
      e.flying,
    );

    if (attackTarget) {
      const targetCx = attackTarget.tx + attackTarget.width * 0.5;
      const targetCy = attackTarget.ty + attackTarget.height * 0.5;
      const distEdge = distToBuildingEdge(e.x, e.y, attackTarget);
      e.facingX = targetCx >= e.x ? 1 : -1;
      e.facingY = targetCy >= e.y ? 1 : -1;

      if (e.attackCooldown <= 0) {
        e.attackCooldown = def.attackCooldown;
        if (e.stealthed) e.stealthed = false;

        const bDef = content.buildings.get(attackTarget.defId);
        const dmg = Math.round(e.damage * (bDef.isWall ? def.wallDamageMult : 1.0));

        if (def.rangedAttackRange > 0 && distEdge > 1.2) {
          spawnProjectile(
            state,
            'brine_boulder',
            e.x,
            e.y,
            targetCx,
            targetCy,
            attackTarget.id,
            6.5,
            dmg,
            0,
            false,
            1.0,
          );
        } else {
          damageBuilding(state, content, bus, attackTarget, dmg);
          // T2 Spiked Wrought-Iron Wall reflects thorn damage
          if (bDef.isWall && attackTarget.level > 1 && !attackTarget.ruined) {
            const thornDmg = Math.max(4, Math.round(e.damage * 0.35));
            applyDamageToEnemy(state, content, bus, e, thornDmg, 1.0, false);
          }
        }
      }
      continue;
    }

    // Steering: Zero-alloc Flow-Field for ground enemies, direct beacon/tower/cabin steering for flyers
    let steerX = 0;
    let steerY = 0;
    let mistPhase = false;

    if (e.flying) {
      const flyTarget =
        (flyerTargets ? findFlyerSteeringTarget(flyerTargets, e.x, e.y) : null) ?? cabin;
      const tx = flyTarget ? flyTarget.tx + flyTarget.width * 0.5 : cabinX;
      const ty = flyTarget ? flyTarget.ty + flyTarget.height * 0.5 : cabinY;
      const dx = tx - e.x;
      const dy = ty - e.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.05) {
        steerX = dx / dist;
        steerY = dy / dist;
      }
    } else {
      state.world.sampleFlowInto(e.x, e.y, FLOW_SCRATCH);
      steerX = FLOW_SCRATCH.vx;
      steerY = FLOW_SCRATCH.vy;
      // Belt-and-suspenders: if a ground enemy is ever stranded on an unreachable coastal pocket
      // (FLOW_INF), let it drift through sea-mist back onto flow-connected land so night never stalls!
      if (FLOW_SCRATCH.dist >= 0x3ffffff0) {
        mistPhase = true;
      }

      // Cinder Imp eagerly detours toward nearby fence or beacon via O(1) spatial query
      if (e.defId === 'cinder_imp') {
        const nearby = findNearestAttackableBuildingSpatial(
          state,
          content,
          spatialHash,
          e.x,
          e.y,
          3.8,
          'fence_or_beacon',
        );
        if (nearby) {
          const dx = nearby.tx + nearby.width * 0.5 - e.x;
          const dy = nearby.ty + nearby.height * 0.5 - e.y;
          const d = Math.hypot(dx, dy);
          if (d > 0.05) {
            steerX = steerX * 0.35 + (dx / d) * 0.65;
            steerY = steerY * 0.35 + (dy / d) * 0.65;
          }
        }
      }

      if (Math.abs(steerX) + Math.abs(steerY) < 0.01) {
        const dx = cabinX - e.x;
        const dy = cabinY - e.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 0.05) {
          steerX = dx / dist;
          steerY = dy / dist;
        }
      }
    }

    // Reynolds separation (zero-alloc via SpatialHashGrid)
    let sepX = 0;
    let sepY = 0;
    const nearCount = spatialHash.queryRadius(
      e.x,
      e.y,
      0.85,
      AGENT_FLAG_ENEMY,
      SEP_QUERY_BUF,
      0,
    );
    for (let i = 0; i < nearCount; i++) {
      const otherId = SEP_QUERY_BUF[i];
      if (otherId === e.id) continue;
      const other = state.enemies.get(otherId);
      if (!other) continue;
      const dx = e.x - other.x;
      const dy = e.y - other.y;
      const dSq = dx * dx + dy * dy;
      if (dSq > 0.0001 && dSq < 0.7225) {
        const d = Math.sqrt(dSq);
        const push = (0.85 - d) / 0.85;
        sepX += (dx / d) * push;
        sepY += (dy / d) * push;
      }
    }

    const vx = steerX + sepX * 0.8;
    const vy = steerY + sepY * 0.8;
    const vLen = Math.hypot(vx, vy);

    if (vLen > 0.001) {
      const txTile = Math.floor(e.x);
      const tyTile = Math.floor(e.y);
      let shoalsMult = 1.0;
      if (hasFionaPerk && state.world.inBounds(txTile, tyTile)) {
        if (grid.terrainId[tyTile * grid.width + txTile] === TerrainId.SHOALS_BEACH) {
          shoalsMult = 0.9;
        }
      }

      const effSpeed = e.speed * (1 - e.slowFactor) * incenseSlowMult * shoalsMult * (mistPhase ? 0.65 : 1.0);
      const stepDist = effSpeed * dt;
      const nx = e.x + (vx / vLen) * stepDist;
      const ny = e.y + (vy / vLen) * stepDist;
      const bypassBlocks = e.flying || mistPhase;

      if (isEnemyInBoundsWalkable(state, content, nx, ny, bypassBlocks)) {
        e.x = nx;
        e.y = ny;
      } else if (isEnemyInBoundsWalkable(state, content, nx, e.y, bypassBlocks)) {
        e.x = nx;
      } else if (isEnemyInBoundsWalkable(state, content, e.x, ny, bypassBlocks)) {
        e.y = ny;
      }

      e.facingX = vx >= 0 ? 1 : -1;
      e.facingY = vy >= 0 ? 1 : -1;

      if (e.shroudRadius > 0) {
        state.wardFieldDirty = true;
      }
    }
  }

  // Materialize boss summons safely onto walkable surface land (never ocean/cliff/buildings)
  for (let i = 0; i < pendingSummons.length; i++) {
    const s = pendingSummons[i];
    const summonDef = content.enemies.get(s.defId);
    const candidates: ReadonlyArray<readonly [number, number]> = [
      [s.wx, s.wy],
      [s.fallbackX + 0.8, s.fallbackY],
      [s.fallbackX - 0.8, s.fallbackY],
      [s.fallbackX, s.fallbackY + 0.8],
      [s.fallbackX, s.fallbackY - 0.8],
      [s.fallbackX, s.fallbackY],
    ];
    let spawnX = s.fallbackX;
    let spawnY = s.fallbackY;
    for (let c = 0; c < candidates.length; c++) {
      const cx = candidates[c][0];
      const cy = candidates[c][1];
      if (isEnemyInBoundsWalkable(state, content, cx, cy, summonDef.flying)) {
        spawnX = cx;
        spawnY = cy;
        break;
      }
    }
    spawnEnemyEntity(state, content, bus, s.defId, spawnX, spawnY);
  }
}

function stepDrops(state: SimState, bus: SimulationEventBus, dt: number): void {
  if (state.drops.size === 0) return;

  const cabinX = state.world.cabinAnchor.tx + 1.5;
  const cabinY = state.world.cabinAnchor.ty + 1.5;
  const collectedIds: EntityId[] = [];
  let sumEmbers = 0;
  let sumTimber = 0;
  let sumStone = 0;
  let sumWitchstone = 0;
  let lastX = cabinX;
  let lastY = cabinY;

  for (const drop of state.drops.values()) {
    drop.age += dt;

    // Magnetic pull toward Cabin or adopted surface pets
    let magnetX = cabinX;
    let magnetY = cabinY;
    let bestDist = Math.hypot(cabinX - drop.x, cabinY - drop.y);

    for (const pet of state.pets.values()) {
      if (!pet.adopted || pet.layer !== drop.layer) continue;
      const d = Math.hypot(pet.x - drop.x, pet.y - drop.y);
      if (d < bestDist) {
        bestDist = d;
        magnetX = pet.x;
        magnetY = pet.y;
      }
    }

    if (bestDist <= 4.5 && bestDist > 0.05) {
      const pull = Math.min(bestDist, 5.5 * dt);
      drop.x += ((magnetX - drop.x) / bestDist) * pull;
      drop.y += ((magnetY - drop.y) / bestDist) * pull;
      bestDist -= pull;
    }

    if (bestDist <= 0.75 || drop.age >= 15) {
      collectedIds.push(drop.id);
      sumEmbers += drop.embers;
      sumTimber += drop.timber;
      sumStone += drop.stone;
      sumWitchstone += drop.witchstone;
      lastX = drop.x;
      lastY = drop.y;
    }
  }

  if (collectedIds.length > 0) {
    for (let i = 0; i < collectedIds.length; i++) {
      state.drops.delete(collectedIds[i]);
    }
    state.wallet.embers += sumEmbers;
    state.wallet.timber += sumTimber;
    state.wallet.stone += sumStone;
    state.wallet.witchstone += sumWitchstone;
    state.nightStats.embersCollected += sumEmbers;
    state.uiRevision++;

    bus.emit('drop:collected', {
      wx: lastX,
      wy: lastY,
      embers: sumEmbers,
      timber: sumTimber,
      stone: sumStone,
      witchstone: sumWitchstone,
    });
  }
}

/**
 * 60 Hz combat, projectile, enemy steering, tower targeting, and drop magnetism step.
 * Enemies and combat remain strictly on layer = 0 (subterranean caverns stay safe sanctuaries).
 */
export function stepCombat(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  spatialHash: SpatialHashGrid,
  dt: number,
): void {
  if (state.sparkCooldown > 0) {
    state.sparkCooldown = Math.max(0, state.sparkCooldown - dt);
  }
  if (state.cabinWardCooldown > 0) {
    state.cabinWardCooldown = Math.max(0, state.cabinWardCooldown - dt);
  }

  if (state.phase === 'night') {
    state.nightStats.elapsed += dt;
    stepWaveSpawning(state, content, bus, dt);
  }

  if (state.enemies.size > 0 || state.projectiles.size > 0 || state.phase === 'night') {
    stepNightWatchAndPetAuras(state, content, spatialHash);
    stepTowersAndTraps(state, content, bus, spatialHash, dt);
    stepProjectiles(state, content, bus, spatialHash, dt);
    stepEnemies(state, content, bus, spatialHash, dt);
  } else {
    // Still decay tower cooldowns/pulse timers smoothly outside night
    for (const b of state.buildings.values()) {
      if (b.pulseTimer > 0) b.pulseTimer = Math.max(0, b.pulseTimer - dt);
      if (b.cooldown > 0) b.cooldown = Math.max(0, b.cooldown - dt);
    }
  }

  stepDrops(state, bus, dt);
}

/**
 * Player interactive Hearth Spark cast: hurls a blazing warm ward bolt from
 * the Cabin Hearth toward the clicked/tapped world coordinate (with tactile snap-assist).
 */
export function castHearthSpark(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  wx: number,
  wy: number,
): CommandResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  if (state.phase === 'day' && state.enemies.size === 0) {
    return { ok: false, reason: 'not_night' };
  }
  if (state.sparkCooldown > 0) {
    return { ok: false, reason: 'cooldown' };
  }

  const cabin = state.buildings.get(state.cabinBuildingId);
  const originX = cabin ? cabin.tx + cabin.width * 0.5 : state.world.cabinAnchor.tx + 1.5;
  const originY = cabin ? cabin.ty + cabin.height * 0.5 : state.world.cabinAnchor.ty + 1.5;
  const cabinLevel = cabin?.level ?? 1;
  const tierIdx = Math.min(content.cabinTiers.length - 1, Math.max(0, cabinLevel - 1));
  const tier = content.cabinTiers[tierIdx];
  const isToasty = getWarmthTier(state.cabinWarmth) === 'toasty';

  // Tactile snap-assist onto nearest enemy within 4.5 tiles of click/tap
  let targetX = wx;
  let targetY = wy;
  let targetId: EntityId | null = null;
  let bestDistSq = 4.5 * 4.5;

  for (const e of state.enemies.values()) {
    const dx = e.x - wx;
    const dy = e.y - wy;
    const dSq = dx * dx + dy * dy;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      targetX = e.x;
      targetY = e.y;
      targetId = e.id;
    }
  }

  const damage = Math.round((tier.wardDamage + 6) * (isToasty ? 1.2 : 1.0));
  const proj = spawnProjectile(
    state,
    'spark',
    originX,
    originY,
    targetX,
    targetY,
    targetId,
    16.0,
    damage,
    1.4,
    targetId !== null,
    1.25,
  );

  state.sparkCooldown = Math.max(0.55, 1.1 - (cabinLevel - 1) * 0.15);
  state.uiRevision++;

  bus.emit('combat:sparkCast', {
    wx: originX,
    wy: originY,
    targetX,
    targetY,
  });

  return { ok: true, reason: 'ok', entityId: proj.id };
}

/**
 * Collects all DropEntity loot (embers, timber, stone, witchstone) within `radius`
 * of `(wx, wy)` directly into the player wallet.
 */
export function collectDropsNear(
  state: SimState,
  bus: SimulationEventBus,
  wx: number,
  wy: number,
  radius: number,
): CommandResult {
  const rSq = Math.max(0.5, radius) * Math.max(0.5, radius);
  let embers = 0;
  let timber = 0;
  let stone = 0;
  let witchstone = 0;
  const collected: EntityId[] = [];

  for (const drop of state.drops.values()) {
    const dx = drop.x - wx;
    const dy = drop.y - wy;
    if (dx * dx + dy * dy <= rSq) {
      collected.push(drop.id);
      embers += drop.embers;
      timber += drop.timber;
      stone += drop.stone;
      witchstone += drop.witchstone;
    }
  }

  if (collected.length === 0) {
    return { ok: false, reason: 'not_found' };
  }

  for (let i = 0; i < collected.length; i++) {
    state.drops.delete(collected[i]);
  }

  state.wallet.embers += embers;
  state.wallet.timber += timber;
  state.wallet.stone += stone;
  state.wallet.witchstone += witchstone;
  state.nightStats.embersCollected += embers;
  state.uiRevision++;

  bus.emit('drop:collected', {
    wx,
    wy,
    embers,
    timber,
    stone,
    witchstone,
  });
  return { ok: true, reason: 'ok' };
}
