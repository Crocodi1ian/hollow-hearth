import { PROCEDURAL_FIRST_NAMES, PROCEDURAL_LAST_NAMES } from '../../content/villagers.ts';
import type { ContentRegistries } from '../../content/registry.ts';
import type { SimulationEventBus } from '../../core/events.ts';
import {
  CROP_IDS,
  JOB_IDS,
  TRAIT_IDS,
  type CommandResult,
  type EntityId,
  type JobId,
  type ObstacleKind,
  type TraitId,
  type VillagerArchetypeId,
} from '../../core/types.ts';
import {
  DIRTY_NAV,
  DIRTY_TERRAIN,
  MOVE_COST_IMPASSABLE,
  TILE_FLAG_PATH,
  TILE_FLAG_TILLED,
} from '../../world/types.ts';
import type { BuildingEntity, PendingVisitor, SimState, VillagerEntity } from '../state.ts';
import {
  getBuildingBedCount,
  getBuildingJobSlots,
  isBuildingInTinkerRange,
  tryTinkerRepairBuilding,
} from './buildingSystem.ts';
import { craftRecipe, getMoodEfficiencyMultiplier } from './economySystem.ts';
import { clearObstacle, tendTile, waterCropTile } from './farmingSystem.ts';
import { markOnboardingFlag } from './onboardingSystem.ts';
import { hasGoodCompanyAura } from './relationshipSystem.ts';

const BUILDING_RES_OFFSET = 1_000_000;
const COZINESS_VISITOR_MILESTONES: readonly number[] = [25, 60, 110, 180, 260, 360];

export function countTownBeds(state: SimState, content: ContentRegistries): number {
  let beds = 0;
  for (const b of state.buildings.values()) {
    beds += getBuildingBedCount(b, content);
  }
  return beds;
}

export function findAvailableHome(
  state: SimState,
  content: ContentRegistries,
  villager?: VillagerEntity,
): BuildingEntity | null {
  for (const b of state.buildings.values()) {
    const cap = getBuildingBedCount(b, content);
    if (cap <= 0) continue;
    if (b.assignedVillagerIds.length < cap) return b;
    // Hearthmate shared upgraded cottage perk (+1 shared bed)
    if (villager && b.level >= 2 && b.assignedVillagerIds.length === cap) {
      for (const resId of b.assignedVillagerIds) {
        if ((villager.bonds[resId] ?? 0) >= 85) {
          return b;
        }
      }
    }
  }
  return null;
}

export function findAvailableWorkplace(
  state: SimState,
  content: ContentRegistries,
  jobId: JobId,
): BuildingEntity | null {
  for (const b of state.buildings.values()) {
    if (b.ruined) continue;
    const def = content.buildings.get(b.defId);
    if (def.jobId !== jobId) continue;
    const cap = getBuildingJobSlots(b, content);
    if (b.assignedVillagerIds.length < cap) {
      return b;
    }
  }
  return null;
}

function detachFromBuilding(
  state: SimState,
  buildingId: EntityId | null,
  villagerId: EntityId,
): void {
  if (buildingId === null) return;
  const b = state.buildings.get(buildingId);
  if (!b) return;
  const idx = b.assignedVillagerIds.indexOf(villagerId);
  if (idx >= 0) {
    b.assignedVillagerIds.splice(idx, 1);
  }
}

export function spawnVillagerFromArchetype(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  archetypeId: VillagerArchetypeId,
  source: 'shrine' | 'ferry' | 'starter',
  wx: number,
  wy: number,
): VillagerEntity | null {
  for (const existing of state.villagers.values()) {
    if (existing.archetypeId === archetypeId) {
      return existing;
    }
  }

  const tmpl = content.villagers.tryGet(archetypeId);
  if (!tmpl) return null;

  const id = state.nextEntityId++;
  const home = findAvailableHome(state, content);
  const workplace = findAvailableWorkplace(state, content, tmpl.preferredJob);

  const villager: VillagerEntity = {
    id,
    archetypeId: tmpl.id,
    name: tmpl.name,
    title: tmpl.title,
    visualVariant: state.villagers.size % 12,
    traits: tmpl.traits,
    preferredJob: tmpl.preferredJob,
    favoriteGift: tmpl.favoriteGift,
    x: wx,
    y: wy,
    prevX: wx,
    prevY: wy,
    facingX: 1,
    homeId: home ? home.id : null,
    jobId: workplace ? tmpl.preferredJob : null,
    workplaceId: workplace ? workplace.id : null,
    scheduleBlock: 'morning_shift',
    taskKind: 'idle',
    taskTargetX: wx,
    taskTargetY: wy,
    taskTimer: 0,
    activePath: [],
    pathIndex: 0,
    pendingPath: null,
    reservedKey: null,
    indoors: false,
    warmth: 90,
    rest: 95,
    social: 80,
    mood: 'cozy',
    spookedTimer: 0,
    playerFriendship: 100,
    chattedToday: false,
    giftedToday: false,
    perkUnlocked: false,
    bonds: {},
    activeFavor: null,
    speechTopic: 'bond_up',
    speechTimer: 3.5,
  };

  state.villagers.set(id, villager);
  if (home) home.assignedVillagerIds.push(id);
  if (workplace) workplace.assignedVillagerIds.push(id);

  state.cozinessDirty = true;
  state.uiRevision++;
  markOnboardingFlag(state, bus, 'rescuedVillager');

  bus.emit('villager:joined', {
    villagerId: id,
    archetypeId: tmpl.id,
    name: tmpl.name,
    source,
    wx,
    wy,
  });
  return villager;
}

export function tryEnqueueFerryVisitor(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  forceBonus = false,
): PendingVisitor | null {
  if (state.pendingVisitors.length >= 2) return null;

  const tierDef =
    content.reclamationTiers[Math.min(content.reclamationTiers.length - 1, state.reclamationTier)];
  const totalOccupiedOrQueued = state.villagers.size + state.pendingVisitors.length;
  if (totalOccupiedOrQueued >= tierDef.popCap) return null;

  const beds = countTownBeds(state, content);
  if (!forceBonus && beds <= totalOccupiedOrQueued) return null;

  const trailEligible = state.reclamationTier >= 1 && state.villagers.size < 3;
  if (!forceBonus && !state.ferryPierRestored && !trailEligible) return null;

  const knownArchetypes = new Set<string>();
  for (const v of state.villagers.values()) knownArchetypes.add(v.archetypeId);
  for (const pv of state.pendingVisitors) knownArchetypes.add(pv.archetypeId);

  let visitor: PendingVisitor | null = null;
  for (const tmpl of content.villagers.all()) {
    if (tmpl.arrivalShrineId !== null) continue;
    if (knownArchetypes.has(tmpl.id)) continue;
    if (!forceBonus && state.cozinessScore < tmpl.arrivalCozinessMin) continue;
    visitor = {
      id: state.nextEntityId++,
      archetypeId: tmpl.id,
      name: tmpl.name,
      title: tmpl.title,
      traits: tmpl.traits,
      preferredJob: tmpl.preferredJob,
      favoriteGift: tmpl.favoriteGift,
      arrivalDay: state.day,
    };
    break;
  }

  // Deterministic procedural newcomer fallback up to pop cap 18
  if (!visitor) {
    const milestoneIdx = Math.min(
      COZINESS_VISITOR_MILESTONES.length - 1,
      Math.max(0, totalOccupiedOrQueued - 2),
    );
    const neededCoziness = COZINESS_VISITOR_MILESTONES[milestoneIdx];
    if (!forceBonus && state.cozinessScore < neededCoziness) return null;

    const firstName = state.rngSim.pick(PROCEDURAL_FIRST_NAMES);
    const lastName = state.rngSim.pick(PROCEDURAL_LAST_NAMES);
    const job = state.rngSim.pick(JOB_IDS);
    const jobDef = content.jobs.get(job);
    const t1: TraitId = state.rngSim.pick(jobDef.preferredTraits);
    let t2: TraitId = state.rngSim.pick(TRAIT_IDS);
    if (t2 === t1) t2 = 'warmhearted';
    const favGifts = [
      'cinder_pumpkin',
      'wisp_berry',
      'bone_turnip',
      'cinder_apple',
      'pumpkin_cider',
      'ghostberry_jam',
    ] as const;

    const id = state.nextEntityId++;
    visitor = {
      id,
      archetypeId: `proc_${id}`,
      name: `${firstName} ${lastName}`,
      title: `Island ${jobDef.label}`,
      traits: [t1, t2],
      preferredJob: job,
      favoriteGift: state.rngSim.pick(favGifts),
      arrivalDay: state.day,
    };
  }

  state.pendingVisitors.push(visitor);
  state.uiRevision++;

  const pier = state.shrines.get('old_ferry_pier');
  const wx = state.ferryPierRestored && pier ? pier.tx + 0.5 : state.world.porchCoord.tx + 0.5;
  const wy = state.ferryPierRestored && pier ? pier.ty + 0.5 : state.world.porchCoord.ty + 0.5;

  bus.emit('villager:visitorArrived', {
    visitorId: visitor.id,
    name: visitor.name,
    preferredJob: visitor.preferredJob,
    wx,
    wy,
  });
  bus.emit('notice:feedback', {
    code: 'ferry_arrived',
    severity: 'good',
    param: visitor.name,
  });
  return visitor;
}

export function welcomeVisitor(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  visitorId: EntityId,
): CommandResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  const idx = state.pendingVisitors.findIndex((pv) => pv.id === visitorId);
  if (idx < 0) {
    return { ok: false, reason: 'not_found' };
  }

  const tierDef =
    content.reclamationTiers[Math.min(content.reclamationTiers.length - 1, state.reclamationTier)];
  if (state.villagers.size >= tierDef.popCap) {
    return { ok: false, reason: 'no_beds' };
  }

  const home = findAvailableHome(state, content);
  if (!home) {
    return { ok: false, reason: 'no_beds' };
  }

  const pv = state.pendingVisitors[idx];
  state.pendingVisitors.splice(idx, 1);

  const workplace = findAvailableWorkplace(state, content, pv.preferredJob);
  const pier = state.shrines.get('old_ferry_pier');
  const spawnX =
    state.ferryPierRestored && pier && state.world.grid.islandMiasma[state.world.tileIndex(pier.tx, pier.ty)] < 0.35
      ? pier.tx + 0.5
      : state.world.porchCoord.tx + 0.5;
  const spawnY =
    state.ferryPierRestored && pier && state.world.grid.islandMiasma[state.world.tileIndex(pier.tx, pier.ty)] < 0.35
      ? pier.ty + 0.5
      : state.world.porchCoord.ty + 0.5;

  const villager: VillagerEntity = {
    id: pv.id,
    archetypeId: pv.archetypeId,
    name: pv.name,
    title: pv.title,
    visualVariant: state.villagers.size % 12,
    traits: pv.traits,
    preferredJob: pv.preferredJob,
    favoriteGift: pv.favoriteGift,
    x: spawnX,
    y: spawnY,
    prevX: spawnX,
    prevY: spawnY,
    facingX: 1,
    homeId: home.id,
    jobId: workplace ? pv.preferredJob : null,
    workplaceId: workplace ? workplace.id : null,
    scheduleBlock: 'morning_shift',
    taskKind: 'idle',
    taskTargetX: spawnX,
    taskTargetY: spawnY,
    taskTimer: 0,
    activePath: [],
    pathIndex: 0,
    pendingPath: null,
    reservedKey: null,
    indoors: false,
    warmth: 90,
    rest: 95,
    social: 85,
    mood: 'cozy',
    spookedTimer: 0,
    playerFriendship: 100,
    chattedToday: false,
    giftedToday: false,
    perkUnlocked: false,
    bonds: {},
    activeFavor: null,
    speechTopic: 'bond_up',
    speechTimer: 4.0,
  };

  state.villagers.set(villager.id, villager);
  home.assignedVillagerIds.push(villager.id);
  if (workplace) workplace.assignedVillagerIds.push(villager.id);

  state.cozinessDirty = true;
  state.uiRevision++;
  markOnboardingFlag(state, bus, 'rescuedVillager');

  bus.emit('villager:joined', {
    villagerId: villager.id,
    archetypeId: villager.archetypeId,
    name: villager.name,
    source: 'ferry',
    wx: spawnX,
    wy: spawnY,
  });
  return { ok: true, reason: 'ok', entityId: villager.id };
}

export function assignVillagerJob(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  villagerId: EntityId,
  jobId: JobId | null,
  workplaceId?: EntityId,
): CommandResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  const v = state.villagers.get(villagerId);
  if (!v) {
    return { ok: false, reason: 'not_found' };
  }

  if (jobId === null) {
    detachFromBuilding(state, v.workplaceId, v.id);
    state.world.releaseAllReservationsFor(v.id);
    v.reservedKey = null;
    v.jobId = null;
    v.workplaceId = null;
    v.taskKind = 'idle';
    v.activePath = [];
    v.pendingPath = null;
    state.uiRevision++;
    bus.emit('villager:assigned', { villagerId: v.id, jobId: null, homeId: v.homeId });
    return { ok: true, reason: 'ok', entityId: v.id };
  }

  if (!content.jobs.has(jobId)) {
    return { ok: false, reason: 'not_found' };
  }

  let targetWp: BuildingEntity | null = null;
  if (workplaceId !== undefined) {
    const wp = state.buildings.get(workplaceId);
    if (!wp || wp.ruined) return { ok: false, reason: 'not_found' };
    const wpDef = content.buildings.get(wp.defId);
    if (wpDef.jobId !== jobId) return { ok: false, reason: 'no_workplace_slot' };
    const alreadyHere = wp.assignedVillagerIds.includes(v.id);
    const cap = getBuildingJobSlots(wp, content);
    if (!alreadyHere && wp.assignedVillagerIds.length >= cap) {
      return { ok: false, reason: 'no_workplace_slot' };
    }
    targetWp = wp;
  } else {
    // Prefer staying in current workplace if it already matches jobId
    if (v.workplaceId !== null) {
      const cur = state.buildings.get(v.workplaceId);
      if (cur && !cur.ruined && content.buildings.get(cur.defId).jobId === jobId) {
        targetWp = cur;
      }
    }
    targetWp ??= findAvailableWorkplace(state, content, jobId);
    if (!targetWp) {
      return { ok: false, reason: 'no_workplace_slot' };
    }
  }

  if (v.workplaceId !== targetWp.id) {
    detachFromBuilding(state, v.workplaceId, v.id);
    if (!targetWp.assignedVillagerIds.includes(v.id)) {
      targetWp.assignedVillagerIds.push(v.id);
    }
  }

  state.world.releaseAllReservationsFor(v.id);
  v.reservedKey = null;
  v.jobId = jobId;
  v.workplaceId = targetWp.id;
  v.taskKind = 'commute';
  v.activePath = [];
  v.pendingPath = null;
  v.taskTargetX = targetWp.tx + targetWp.width * 0.5;
  v.taskTargetY = targetWp.ty + targetWp.height * 0.5;

  if (jobId === v.preferredJob) {
    v.speechTopic = 'work';
    v.speechTimer = 3.0;
  }

  state.uiRevision++;
  bus.emit('villager:assigned', {
    villagerId: v.id,
    jobId: v.jobId,
    homeId: v.homeId,
  });
  return { ok: true, reason: 'ok', entityId: v.id };
}

export function assignVillagerHome(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  villagerId: EntityId,
  homeId: EntityId | null,
): CommandResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  const v = state.villagers.get(villagerId);
  if (!v) {
    return { ok: false, reason: 'not_found' };
  }

  if (homeId === null) {
    detachFromBuilding(state, v.homeId, v.id);
    v.homeId = null;
    state.cozinessDirty = true;
    state.uiRevision++;
    bus.emit('villager:assigned', { villagerId: v.id, jobId: v.jobId, homeId: null });
    return { ok: true, reason: 'ok', entityId: v.id };
  }

  const home = state.buildings.get(homeId);
  if (!home || home.ruined) {
    return { ok: false, reason: 'not_found' };
  }
  const cap = getBuildingBedCount(home, content);
  if (cap <= 0) {
    return { ok: false, reason: 'no_beds' };
  }

  const alreadyResident = home.assignedVillagerIds.includes(v.id);
  if (!alreadyResident && home.assignedVillagerIds.length >= cap) {
    let hasHearthmateSlot = false;
    if (home.level >= 2 && home.assignedVillagerIds.length === cap) {
      for (const resId of home.assignedVillagerIds) {
        if ((v.bonds[resId] ?? 0) >= 85) {
          hasHearthmateSlot = true;
          break;
        }
      }
    }
    if (!hasHearthmateSlot) {
      return { ok: false, reason: 'no_beds' };
    }
  }

  if (v.homeId !== home.id) {
    detachFromBuilding(state, v.homeId, v.id);
    if (!home.assignedVillagerIds.includes(v.id)) {
      home.assignedVillagerIds.push(v.id);
    }
    v.homeId = home.id;
  }

  state.cozinessDirty = true;
  state.uiRevision++;
  bus.emit('villager:assigned', {
    villagerId: v.id,
    jobId: v.jobId,
    homeId: v.homeId,
  });
  return { ok: true, reason: 'ok', entityId: v.id };
}

function getHomeAnchor(state: SimState, v: VillagerEntity): { x: number; y: number } {
  if (v.homeId !== null) {
    const home = state.buildings.get(v.homeId);
    if (home && !home.ruined) {
      return { x: home.tx + home.width * 0.5, y: home.ty + home.height * 0.5 };
    }
  }
  return { x: state.world.porchCoord.tx + 0.5, y: state.world.porchCoord.ty + 0.5 };
}

function getWorkAnchor(state: SimState, v: VillagerEntity): { x: number; y: number; building: BuildingEntity | null } {
  if (v.workplaceId !== null) {
    const wp = state.buildings.get(v.workplaceId);
    if (wp && !wp.ruined) {
      return { x: wp.tx + wp.width * 0.5, y: wp.ty + wp.height * 0.5, building: wp };
    }
  }
  return {
    x: state.world.porchCoord.tx + 0.5,
    y: state.world.porchCoord.ty + 0.5,
    building: null,
  };
}

function navigateVillagerTo(state: SimState, v: VillagerEntity, targetX: number, targetY: number): void {
  const prevDist = Math.hypot(v.taskTargetX - targetX, v.taskTargetY - targetY);
  v.taskTargetX = targetX;
  v.taskTargetY = targetY;

  // Duplicate A* request guard (#10): never re-enqueue while a PathHandle is pending
  if (v.pendingPath && v.pendingPath.status === 'pending') return;
  if (prevDist < 0.75 && v.activePath.length > v.pathIndex) return;

  const startTx = Math.max(0, Math.min(state.world.grid.width - 1, Math.floor(v.x)));
  const startTy = Math.max(0, Math.min(state.world.grid.height - 1, Math.floor(v.y)));
  const goalTx = Math.max(0, Math.min(state.world.grid.width - 1, Math.floor(targetX)));
  const goalTy = Math.max(0, Math.min(state.world.grid.height - 1, Math.floor(targetY)));

  if (startTx === goalTx && startTy === goalTy) {
    v.activePath = [];
    v.pathIndex = 0;
    return;
  }

  const handle = state.world.requestPath(startTx, startTy, goalTx, goalTy);
  if (handle.status === 'ready') {
    v.activePath = handle.waypoints;
    v.pathIndex = 0;
    v.pendingPath = null;
  } else if (handle.status === 'pending') {
    v.pendingPath = handle;
  } else {
    v.pendingPath = null;
  }
}

function reserveSingleTarget(state: SimState, v: VillagerEntity, key: number): boolean {
  if (v.reservedKey === key) {
    return state.world.reserveTarget(key, v.id, 180);
  }
  if (v.reservedKey !== null) {
    state.world.releaseReservation(v.reservedKey, v.id);
    v.reservedKey = null;
  }
  if (state.world.reserveTarget(key, v.id, 180)) {
    v.reservedKey = key;
    return true;
  }
  return false;
}

function runWoodcutterAI(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  v: VillagerEntity,
  anchorX: number,
  anchorY: number,
  workplace: BuildingEntity | null,
): void {
  const validKinds: readonly ObstacleKind[] = [
    'pine_tree',
    'autumn_maple',
    'bramble_patch',
    'driftwood_pile',
  ];

  let bestObs = null;
  let bestDistSq = 18 * 18;
  let nearbyTreeCount = 0;

  for (const obs of state.obstacles.values()) {
    if (!validKinds.includes(obs.kind)) continue;
    const idx = state.world.tileIndex(obs.tx, obs.ty);
    if (state.world.grid.islandMiasma[idx] >= 0.35) continue;
    const dSq = (obs.tx + 0.5 - anchorX) ** 2 + (obs.ty + 0.5 - anchorY) ** 2;
    if (dSq <= 14 * 14 && (obs.kind === 'pine_tree' || obs.kind === 'autumn_maple')) {
      nearbyTreeCount++;
    }
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestObs = obs;
    }
  }

  if (bestObs) {
    const key = state.world.tileIndex(bestObs.tx, bestObs.ty);
    if (reserveSingleTarget(state, v, key)) {
      v.taskKind = 'work';
      const tx = bestObs.tx + 0.5;
      const ty = bestObs.ty + 0.5;
      if (Math.hypot(v.x - tx, v.y - ty) <= 1.8) {
        if (v.taskTimer <= 0) {
          clearObstacle(state, content, bus, bestObs.tx, bestObs.ty);
          v.taskTimer = 1.6;
        }
      } else {
        navigateVillagerTo(state, v, tx, ty);
      }
      return;
    }
  }

  // Auto-replant pine sapling near Lumber Mill if nearby woods run sparse
  if (workplace && nearbyTreeCount < 3 && v.taskTimer <= 0) {
    const grid = state.world.grid;
    for (let attempt = 0; attempt < 8; attempt++) {
      const rx = Math.floor(anchorX + state.rngSim.range(-7, 7));
      const ry = Math.floor(anchorY + state.rngSim.range(-7, 7));
      if (!state.world.inBounds(rx, ry) || !state.world.isWalkableTerrain(rx, ry)) continue;
      const rIdx = state.world.tileIndex(rx, ry);
      if (
        grid.islandMiasma[rIdx] >= 0.35 ||
        grid.buildingAt[rIdx] !== 0 ||
        grid.obstacleAt[rIdx] !== 0 ||
        grid.cropAt[rIdx] !== 0 ||
        grid.shrineAt[rIdx] !== 0 ||
        (grid.tileFlags[rIdx] & (TILE_FLAG_PATH | TILE_FLAG_TILLED)) !== 0
      ) {
        continue;
      }
      const id = state.nextEntityId++;
      const treeDef = content.obstacles.pine_tree;
      state.obstacles.set(id, {
        id,
        kind: 'pine_tree',
        tx: rx,
        ty: ry,
        hp: treeDef.maxHp,
        maxHp: treeDef.maxHp,
      });
      grid.obstacleAt[rIdx] = id;
      state.world.updateMoveCostAt(rx, ry, MOVE_COST_IMPASSABLE);
      state.world.markChunkDirty(rx, ry, DIRTY_TERRAIN | DIRTY_NAV);
      state.flowFieldDirty = true;
      v.taskTimer = 8.0;
      break;
    }
  }

  v.taskKind = 'work';
  navigateVillagerTo(state, v, anchorX, anchorY);
}

function runPumpkinFarmerAI(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  v: VillagerEntity,
  anchorX: number,
  anchorY: number,
): void {
  const maxRadius = 7;

  // Priority 1: Harvest ripe crop in 7x7 / 7-tile zone around Farmstead (or Cabin if workplaceId===null)
  for (const crop of state.crops.values()) {
    const dx = crop.tx + 0.5 - anchorX;
    const dy = crop.ty + 0.5 - anchorY;
    if (Math.abs(dx) > maxRadius || Math.abs(dy) > maxRadius) continue;
    const def = content.crops.get(crop.cropId);
    const ripe = crop.growth >= def.growthDays && crop.perennialCooldown <= 0;
    if (!ripe && crop.wateredToday) continue;

    const key = state.world.tileIndex(crop.tx, crop.ty);
    if (!reserveSingleTarget(state, v, key)) continue;

    v.taskKind = 'work';
    const tx = crop.tx + 0.5;
    const ty = crop.ty + 0.5;
    if (Math.hypot(v.x - tx, v.y - ty) <= 1.8) {
      if (v.taskTimer <= 0) {
        if (ripe) {
          tendTile(state, content, bus, crop.tx, crop.ty);
        } else {
          waterCropTile(state, bus, crop.tx, crop.ty, { byVillager: v.id });
        }
        v.taskTimer = 1.4;
      }
    } else {
      navigateVillagerTo(state, v, tx, ty);
    }
    return;
  }

  // Priority 2: Plant seeds into empty tilled plots inside zone
  let seedToPlant = state.seeds[state.selectedSeed] > 0 ? state.selectedSeed : null;
  if (!seedToPlant) {
    for (const cId of CROP_IDS) {
      if (state.seeds[cId] > 0) {
        seedToPlant = cId;
        break;
      }
    }
  }

  if (seedToPlant) {
    const grid = state.world.grid;
    const minX = Math.max(0, Math.floor(anchorX - 3));
    const maxX = Math.min(grid.width - 1, Math.ceil(anchorX + 3));
    const minY = Math.max(0, Math.floor(anchorY - 3));
    const maxY = Math.min(grid.height - 1, Math.ceil(anchorY + 3));

    for (let ty = minY; ty <= maxY; ty++) {
      for (let tx = minX; tx <= maxX; tx++) {
        const idx = state.world.tileIndex(tx, ty);
        if (
          (grid.tileFlags[idx] & TILE_FLAG_TILLED) === 0 ||
          grid.cropAt[idx] !== 0 ||
          grid.buildingAt[idx] !== 0 ||
          grid.obstacleAt[idx] !== 0 ||
          grid.islandMiasma[idx] >= 0.35
        ) {
          continue;
        }
        if (!reserveSingleTarget(state, v, idx)) continue;
        v.taskKind = 'work';
        if (Math.hypot(v.x - (tx + 0.5), v.y - (ty + 0.5)) <= 1.8) {
          if (v.taskTimer <= 0) {
            tendTile(state, content, bus, tx, ty, seedToPlant);
            v.taskTimer = 1.4;
          }
        } else {
          navigateVillagerTo(state, v, tx + 0.5, ty + 0.5);
        }
        return;
      }
    }
  }

  v.taskKind = 'work';
  navigateVillagerTo(state, v, anchorX, anchorY);
}

function runStoneMasonAI(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  v: VillagerEntity,
  anchorX: number,
  anchorY: number,
): void {
  let bestObs = null;
  let bestDistSq = 20 * 20;

  for (const obs of state.obstacles.values()) {
    if (obs.kind !== 'stone_boulder' && obs.kind !== 'witchstone_vein') continue;
    const idx = state.world.tileIndex(obs.tx, obs.ty);
    if (state.world.grid.islandMiasma[idx] >= 0.35) continue;
    const dSq = (obs.tx + 0.5 - anchorX) ** 2 + (obs.ty + 0.5 - anchorY) ** 2;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestObs = obs;
    }
  }

  if (bestObs) {
    const key = state.world.tileIndex(bestObs.tx, bestObs.ty);
    if (reserveSingleTarget(state, v, key)) {
      v.taskKind = 'work';
      const tx = bestObs.tx + 0.5;
      const ty = bestObs.ty + 0.5;
      if (Math.hypot(v.x - tx, v.y - ty) <= 1.8) {
        if (v.taskTimer <= 0) {
          clearObstacle(state, content, bus, bestObs.tx, bestObs.ty);
          v.taskTimer = 1.8;
        }
      } else {
        navigateVillagerTo(state, v, tx, ty);
      }
      return;
    }
  }

  // Wall reinforcement aura: reinforce nearby briar_walls slightly
  for (const b of state.buildings.values()) {
    if (b.ruined || b.defId !== 'briar_wall') continue;
    const dSq = (b.tx + 0.5 - anchorX) ** 2 + (b.ty + 0.5 - anchorY) ** 2;
    if (dSq <= 144 && b.hp < b.maxHp) {
      b.hp = Math.min(b.maxHp, b.hp + 4);
    }
  }

  v.taskKind = 'work';
  navigateVillagerTo(state, v, anchorX, anchorY);
}

function runTinkerAI(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  v: VillagerEntity,
  anchorX: number,
  anchorY: number,
): void {
  let islandWide = false;
  const sheds: Array<{ x: number; y: number }> = [];
  for (const b of state.buildings.values()) {
    if (!b.ruined && b.defId === 'tinkers_shed') {
      sheds.push({ x: b.tx + b.width * 0.5, y: b.ty + b.height * 0.5 });
      if (b.level >= 2) islandWide = true;
    }
  }

  // Priority 1: Nearest incomplete construction or damaged/ruined structure in range
  const candidates: Array<{ building: BuildingEntity; needsBuild: boolean; distSq: number }> = [];
  for (const b of state.buildings.values()) {
    if (b.defId === 'cabin_hearth') continue;
    const needsBuild = !b.ruined && b.constructionProgress < 1;
    const needsRepair = b.ruined || b.hp < b.maxHp;
    if (!needsBuild && !needsRepair) continue;
    if (!isBuildingInTinkerRange(b, islandWide, sheds)) continue;
    const bx = b.tx + b.width * 0.5;
    const by = b.ty + b.height * 0.5;
    candidates.push({
      building: b,
      needsBuild,
      distSq: (bx - v.x) ** 2 + (by - v.y) ** 2,
    });
  }
  candidates.sort((a, b) => a.distSq - b.distSq);

  for (let i = 0; i < candidates.length; i++) {
    const { building: b, needsBuild } = candidates[i];
    const key = BUILDING_RES_OFFSET + b.id;
    if (!reserveSingleTarget(state, v, key)) continue;

    v.taskKind = 'repair';
    const tx = b.tx + b.width * 0.5;
    const ty = b.ty + b.height * 0.5;
    if (Math.hypot(v.x - tx, v.y - ty) <= 2.2) {
      if (v.taskTimer <= 0) {
        if (needsBuild) {
          b.constructionProgress = Math.min(1, b.constructionProgress + 0.35);
          if (b.constructionProgress >= 1) {
            const def = content.buildings.get(b.defId);
            state.cozinessDirty = true;
            if (def.fogPushRadius > 0 || def.isFogAnchor) {
              state.wardFieldDirty = true;
              state.lightsDirty = true;
            }
            state.uiRevision++;
          }
        } else {
          tryTinkerRepairBuilding(state, content, bus, b);
        }
        v.taskTimer = 1.5;
      }
    } else {
      navigateVillagerTo(state, v, tx, ty);
    }
    return;
  }

  v.taskKind = 'work';
  navigateVillagerTo(state, v, anchorX, anchorY);
}

function runApothecaryAI(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  v: VillagerEntity,
  anchorX: number,
  anchorY: number,
): void {
  // Priority 1: Cure any Spooked villager
  for (const other of state.villagers.values()) {
    if (other.id === v.id || other.spookedTimer <= 0) continue;
    v.taskKind = 'work';
    if (Math.hypot(v.x - other.x, v.y - other.y) <= 2.4) {
      other.spookedTimer = 0;
      if (other.mood === 'spooked') other.mood = 'cozy';
      v.speechTopic = 'cider';
      v.speechTimer = 3.0;
      v.taskTimer = 2.5;
    } else {
      navigateVillagerTo(state, v, other.x, other.y);
    }
    return;
  }

  // Priority 2: Auto-brew Hearth Oil or Warding Incense when surplus ingredients exist
  v.taskKind = 'work';
  if (Math.hypot(v.x - anchorX, v.y - anchorY) <= 2.2 && v.taskTimer <= 0) {
    if (
      state.wallet.hearth_oil < 2 &&
      state.wallet.timber >= 9 &&
      state.wallet.wisp_berry >= 3
    ) {
      craftRecipe(state, content, bus, 'hearth_oil');
      v.taskTimer = 18.0;
    } else if (
      state.wallet.warding_incense < 2 &&
      state.wallet.moonbloom >= 3 &&
      state.wallet.salt_lavender >= 3
    ) {
      craftRecipe(state, content, bus, 'warding_incense');
      v.taskTimer = 18.0;
    }
  } else {
    navigateVillagerTo(state, v, anchorX, anchorY);
  }
}

function runLanternsmithAI(
  state: SimState,
  content: ContentRegistries,
  _bus: SimulationEventBus,
  v: VillagerEntity,
  anchorX: number,
  anchorY: number,
): void {
  // Fuel un-overbright Hearth Beacons & Lantern Spires to Overbright (+2 fog push)
  let bestBeacon: BuildingEntity | null = null;
  let bestDistSq = Infinity;
  for (const b of state.buildings.values()) {
    if (b.ruined || b.overbright) continue;
    const def = content.buildings.get(b.defId);
    if (!def.isFogAnchor || def.overbrightBonus <= 0 || b.defId === 'cabin_hearth') continue;
    const dSq = (b.tx + 0.5 - v.x) ** 2 + (b.ty + 0.5 - v.y) ** 2;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestBeacon = b;
    }
  }

  if (bestBeacon) {
    const key = BUILDING_RES_OFFSET + bestBeacon.id;
    if (reserveSingleTarget(state, v, key)) {
      v.taskKind = 'work';
      const tx = bestBeacon.tx + 0.5;
      const ty = bestBeacon.ty + 0.5;
      if (Math.hypot(v.x - tx, v.y - ty) <= 2.0) {
        if (v.taskTimer <= 0) {
          bestBeacon.overbright = true;
          state.wardFieldDirty = true;
          state.lightsDirty = true;
          state.uiRevision++;
          v.taskTimer = 4.0;
        }
      } else {
        navigateVillagerTo(state, v, tx, ty);
      }
      return;
    }
  }

  v.taskKind = 'work';
  navigateVillagerTo(state, v, anchorX, anchorY);
}

function runNightWatchAI(
  state: SimState,
  content: ContentRegistries,
  _bus: SimulationEventBus,
  v: VillagerEntity,
  anchorX: number,
  anchorY: number,
): void {
  // Prefer manning nearest defense tower (combat != null) or outer Hearth Beacon
  const cabin = state.buildings.get(state.cabinBuildingId);
  const cx = cabin ? cabin.tx + 1.5 : state.world.cabinAnchor.tx + 1.5;
  const cy = cabin ? cabin.ty + 1.5 : state.world.cabinAnchor.ty + 1.5;

  const candidates: Array<{ building: BuildingEntity; score: number }> = [];
  for (const b of state.buildings.values()) {
    if (b.ruined || b.defId === 'cabin_hearth') continue;
    const def = content.buildings.get(b.defId);
    if (def.combat === null && !def.isFogAnchor) continue;
    const distFromCabin = Math.hypot(b.tx + 0.5 - cx, b.ty + 0.5 - cy);
    const score = (def.combat !== null ? 30 : 10) + distFromCabin;
    candidates.push({ building: b, score });
  }
  candidates.sort((a, b) => b.score - a.score);

  v.taskKind = 'patrol';
  for (let i = 0; i < candidates.length; i++) {
    const post = candidates[i].building;
    if (reserveSingleTarget(state, v, BUILDING_RES_OFFSET + post.id)) {
      navigateVillagerTo(state, v, post.tx + 0.5, post.ty + 0.5);
      return;
    }
  }

  navigateVillagerTo(state, v, anchorX, anchorY);
}

function runBakerAI(
  state: SimState,
  _content: ContentRegistries,
  _bus: SimulationEventBus,
  v: VillagerEntity,
  anchorX: number,
  anchorY: number,
): void {
  v.taskKind = state.isLanternNight ? 'socialize' : 'work';
  navigateVillagerTo(state, v, anchorX, anchorY);
  if (Math.hypot(v.x - anchorX, v.y - anchorY) <= 2.5 && v.taskTimer <= 0) {
    for (const other of state.villagers.values()) {
      if (other.id === v.id || other.indoors) continue;
      if ((other.x - v.x) ** 2 + (other.y - v.y) ** 2 <= 36) {
        other.warmth = Math.min(100, other.warmth + 4);
        other.social = Math.min(100, other.social + 4);
      }
    }
    v.taskTimer = 5.0;
  }
}

function pickSocialSpot(state: SimState, v: VillagerEntity): { x: number; y: number } {
  // Prefer Hearth Bakery on Lantern Nights, then Autumn Benches, else Cabin porch
  if (state.isLanternNight || state.buffs.festivalActiveTonight) {
    for (const b of state.buildings.values()) {
      if (!b.ruined && b.defId === 'hearth_bakery') {
        return { x: b.tx + b.width * 0.5, y: b.ty + b.height + 0.5 };
      }
    }
  }
  let nearestBench: BuildingEntity | null = null;
  let bestDist = Infinity;
  for (const b of state.buildings.values()) {
    if (b.ruined || b.defId !== 'autumn_bench') continue;
    const d = (b.tx + 0.5 - v.x) ** 2 + (b.ty + 0.5 - v.y) ** 2;
    if (d < bestDist) {
      bestDist = d;
      nearestBench = b;
    }
  }
  if (nearestBench) {
    return { x: nearestBench.tx + 0.5, y: nearestBench.ty + 0.5 };
  }
  for (const b of state.buildings.values()) {
    if (!b.ruined && b.defId === 'hearth_bakery') {
      return { x: b.tx + b.width * 0.5, y: b.ty + b.height + 0.5 };
    }
  }
  return { x: state.world.porchCoord.tx + 0.5, y: state.world.porchCoord.ty + 0.5 };
}

function stepVillagerMovement(
  state: SimState,
  content: ContentRegistries,
  v: VillagerEntity,
  dt: number,
): void {
  v.prevX = v.x;
  v.prevY = v.y;
  v.taskTimer = Math.max(0, v.taskTimer - dt);

  // Check pending TimeSlicedAStar handle
  if (v.pendingPath) {
    if (v.pendingPath.status === 'ready') {
      v.activePath = v.pendingPath.waypoints;
      v.pathIndex = 0;
      v.pendingPath = null;
    } else if (v.pendingPath.status === 'failed') {
      v.pendingPath = null;
    }
  }

  if (v.indoors) return;

  // Pause movement while waiting for a fresh TimeSlicedAStar path with no active waypoints
  if (v.pendingPath !== null && v.pendingPath.status === 'pending' && v.pathIndex >= v.activePath.length) {
    return;
  }

  let speed = 2.4 * getMoodEfficiencyMultiplier(v.mood);
  if (v.jobId !== null && v.jobId === v.preferredJob) speed *= 1.2;
  if (v.taskKind === 'retreat' || v.scheduleBlock === 'dusk_ritual') speed *= 1.35;
  if (hasGoodCompanyAura(state, v)) speed *= 1.15;

  const emberFox = state.pets.get('ember_fox');
  if (emberFox && emberFox.adopted) {
    const dSq = (emberFox.x - v.x) ** 2 + (emberFox.y - v.y) ** 2;
    if (dSq <= 16) speed *= 1.1;
  }

  for (const t of v.traits) {
    const tDef = content.traits.tryGet(t);
    if (tDef) speed *= 1 + tDef.speedBonus;
  }

  const curTx = Math.max(0, Math.min(state.world.grid.width - 1, Math.floor(v.x)));
  const curTy = Math.max(0, Math.min(state.world.grid.height - 1, Math.floor(v.y)));
  if ((state.world.grid.tileFlags[state.world.tileIndex(curTx, curTy)] & TILE_FLAG_PATH) !== 0) {
    speed *= 1.3;
  }

  let goalX = v.taskTargetX;
  let goalY = v.taskTargetY;
  if (v.pathIndex < v.activePath.length) {
    const wp = v.activePath[v.pathIndex];
    goalX = wp.tx + 0.5;
    goalY = wp.ty + 0.5;
  }

  const dx = goalX - v.x;
  const dy = goalY - v.y;
  const dist = Math.hypot(dx, dy);

  if (dist <= 0.15) {
    if (v.pathIndex < v.activePath.length) {
      v.pathIndex++;
    }
    return;
  }

  const step = Math.min(dist, speed * dt);
  const nx = v.x + (dx / dist) * step;
  const ny = v.y + (dy / dist) * step;
  if (!state.world.isWalkableTerrain(Math.floor(nx), Math.floor(ny))) {
    v.activePath = [];
    v.pathIndex = 0;
    return;
  }
  v.x = nx;
  v.y = ny;
  if (Math.abs(dx) > 0.02) {
    v.facingX = dx > 0 ? 1 : -1;
  }
}

export function stepVillagers(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  dt: number,
  staggerSlot: number,
): void {
  if (state.paused || state.phase === 'dawn_summary' || dt <= 0) return;

  for (const v of state.villagers.values()) {
    stepVillagerMovement(state, content, v, dt);

    // Zero-death Spooked retreat & Night Shelter checks
    const home = getHomeAnchor(state, v);
    const mustShelter =
      (v.spookedTimer > 0 && v.jobId !== 'night_watch') ||
      v.scheduleBlock === 'night_shelter' ||
      v.scheduleBlock === 'watch_sleep' ||
      (v.scheduleBlock === 'dusk_ritual' &&
        v.jobId !== 'night_watch' &&
        v.jobId !== 'tinker_carpenter' &&
        !state.isLanternNight &&
        !state.buffs.festivalActiveTonight);

    if (mustShelter) {
      const targetKind = v.spookedTimer > 0 ? 'retreat' : 'shelter';
      v.taskKind = targetKind;
      if (Math.hypot(v.x - home.x, v.y - home.y) <= 1.6) {
        v.indoors = true;
        v.activePath = [];
        v.pendingPath = null;
      } else if (staggerSlot < 0 || v.id % 10 === staggerSlot) {
        navigateVillagerTo(state, v, home.x, home.y);
      }
      continue;
    }

    // Wake / step back outside
    if (v.indoors) {
      v.indoors = false;
    }

    // Staggered 6 Hz AI decision tick
    if (staggerSlot >= 0 && v.id % 10 !== staggerSlot) continue;

    if (
      v.scheduleBlock === 'midday_social' ||
      ((state.isLanternNight || state.buffs.festivalActiveTonight) &&
        v.scheduleBlock === 'dusk_ritual' &&
        v.jobId !== 'night_watch')
    ) {
      v.taskKind = 'socialize';
      const spot = pickSocialSpot(state, v);
      navigateVillagerTo(state, v, spot.x, spot.y);
      continue;
    }

    if (v.scheduleBlock === 'dawn_wake' || v.jobId === null) {
      v.taskKind = 'idle';
      navigateVillagerTo(state, v, home.x, home.y);
      continue;
    }

    const work = getWorkAnchor(state, v);
    switch (v.jobId) {
      case 'woodcutter':
        runWoodcutterAI(state, content, bus, v, work.x, work.y, work.building);
        break;
      case 'pumpkin_farmer':
        runPumpkinFarmerAI(state, content, bus, v, work.x, work.y);
        break;
      case 'stone_mason':
        runStoneMasonAI(state, content, bus, v, work.x, work.y);
        break;
      case 'tinker_carpenter':
        runTinkerAI(state, content, bus, v, work.x, work.y);
        break;
      case 'apothecary':
        runApothecaryAI(state, content, bus, v, work.x, work.y);
        break;
      case 'lanternsmith':
        runLanternsmithAI(state, content, bus, v, work.x, work.y);
        break;
      case 'night_watch':
        runNightWatchAI(state, content, bus, v, work.x, work.y);
        break;
      case 'baker_innkeeper':
        runBakerAI(state, content, bus, v, work.x, work.y);
        break;
    }
  }
}

export function resetVillagersForDawn(state: SimState): void {
  for (const v of state.villagers.values()) {
    v.indoors = false;
    v.spookedTimer = 0;
    v.activePath = [];
    v.pathIndex = 0;
    v.pendingPath = null;
    state.world.releaseAllReservationsFor(v.id);
    v.reservedKey = null;
    if (v.mood === 'spooked') {
      v.mood = 'content';
    }
  }
}
