import type { ContentRegistries } from '../../content/registry.ts';
import { PROCEDURAL_FIRST_NAMES, PROCEDURAL_LAST_NAMES } from '../../content/villagers.ts';
import type { SimulationEventBus } from '../../core/events.ts';
import {
  AGENT_FLAG_BUILDING,
  AGENT_FLAG_OBSTACLE,
  type SpatialHashGrid,
} from '../../core/spatialHash.ts';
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
  type WorldLayer,
} from '../../core/types.ts';
import {
  DIRTY_NAV,
  DIRTY_TERRAIN,
  MOVE_COST_IMPASSABLE,
  TILE_FLAG_FROZEN_ICE,
  TILE_FLAG_PATH,
  TILE_FLAG_TILLED,
  type CavePortal,
} from '../../world/types.ts';
import type { BuildingEntity, ObstacleEntity, PendingVisitor, SimState, VillagerEntity } from '../types.ts';
import {
  getBuildingBedCount,
  getBuildingJobSlots,
  getCavernLanternSpeedMultAt,
  isBuildingInTinkerRange,
  tryTinkerRepairBuilding,
} from './buildingSystem.ts';
import { recomputeCavernLightField } from './cavernSystem.ts';
import { craftRecipe, getMoodEfficiencyMultiplier } from './economySystem.ts';
import { clearObstacle, tendTile, waterCropTile } from './farmingSystem.ts';
import { markOnboardingFlag } from './onboardingSystem.ts';
import { hasGoodCompanyAura } from './relationshipSystem.ts';
import {
  createDefaultVillagerNeeds,
  mirrorNeedsToLegacyScalars,
  syncExternalLegacyScalarsToNeeds,
} from './socialMemorySystem.ts';
import {
  executeUtilityBucketDouse,
  wasVillagerDrivenByUtilityAi,
} from './utilityAiSystem.ts';

const BUILDING_RES_OFFSET = 1_000_000;
const CAVERN_TILE_RES_OFFSET = 2_000_000;
const COZINESS_VISITOR_MILESTONES: readonly number[] = [25, 60, 110, 180, 260, 360];

// Pre-allocated zero-GC scratch buffer for spatial obstacle/building queries
const VILLAGER_QUERY_BUF = new Int32Array(256);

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

function findNearestDiscoveredPortal(
  state: SimState,
  wx: number,
  wy: number,
  fromLayer: WorldLayer = 0,
): CavePortal | null {
  let best: CavePortal | null = null;
  let bestDistSq = Infinity;
  for (let i = 0; i < state.world.portals.length; i++) {
    const portal = state.world.portals[i];
    if (!portal.discovered) continue;
    const px = fromLayer === 1 ? portal.cavernTx + 0.5 : portal.surfaceExitTx + 0.5;
    const py = fromLayer === 1 ? portal.cavernTy + 0.5 : portal.surfaceExitTy + 0.5;
    const dSq = (px - wx) * (px - wx) + (py - wy) * (py - wy);
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = portal;
    }
  }
  return best;
}

function hasDiscoveredCavePortal(state: SimState): boolean {
  if (state.discoveredPortalsCount > 0) return true;
  for (let i = 0; i < state.world.portals.length; i++) {
    if (state.world.portals[i].discovered) return true;
  }
  return false;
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
    layer: 0,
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
    wearingCloak: false,
    shelteredInCave: false,
    warmth: 90,
    rest: 95,
    social: 80,
    mood: 'cozy',
    spookedTimer: 0,
    needs: createDefaultVillagerNeeds(),
    currentAction: workplace ? 'work_shift' : 'tinker_personal_project',
    actionLabel: workplace ? 'Heading to shift' : 'Settling into town',
    actionCommitUntilTick: 0,
    carryingWaterBucket: false,
    moodlets: [],
    memories: [],
    rumors: [],
    activeWish: null,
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
    layer: 0,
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
    wearingCloak: false,
    shelteredInCave: false,
    warmth: 90,
    rest: 95,
    social: 85,
    mood: 'cozy',
    spookedTimer: 0,
    needs: { ...createDefaultVillagerNeeds(), belonging: 85 },
    currentAction: workplace ? 'work_shift' : 'tinker_personal_project',
    actionLabel: workplace ? 'Heading to shift' : 'Exploring the island',
    actionCommitUntilTick: 0,
    carryingWaterBucket: false,
    moodlets: [],
    memories: [],
    rumors: [],
    activeWish: null,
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

function getHomeAnchor(state: SimState, v: VillagerEntity): { x: number; y: number; layer: WorldLayer } {
  if (v.homeId !== null) {
    const home = state.buildings.get(v.homeId);
    if (home && !home.ruined) {
      return { x: home.tx + home.width * 0.5, y: home.ty + home.height * 0.5, layer: home.layer };
    }
  }
  return { x: state.world.porchCoord.tx + 0.5, y: state.world.porchCoord.ty + 0.5, layer: 0 };
}

function getWorkAnchor(
  state: SimState,
  v: VillagerEntity,
): { x: number; y: number; layer: WorldLayer; building: BuildingEntity | null } {
  if (v.workplaceId !== null) {
    const wp = state.buildings.get(v.workplaceId);
    if (wp && !wp.ruined) {
      return {
        x: wp.tx + wp.width * 0.5,
        y: wp.ty + wp.height * 0.5,
        layer: wp.layer,
        building: wp,
      };
    }
  }
  return {
    x: state.world.porchCoord.tx + 0.5,
    y: state.world.porchCoord.ty + 0.5,
    layer: 0,
    building: null,
  };
}

function pickStormShelter(
  state: SimState,
  v: VillagerEntity,
): { x: number; y: number; layer: WorldLayer; isCave: boolean; portal?: CavePortal } {
  // Already underground: safely sheltered inside cavern!
  if (v.layer === 1) {
    return { x: v.x, y: v.y, layer: 1, isCave: true };
  }

  const home = getHomeAnchor(state, v);
  let bestX = home.x;
  let bestY = home.y;
  let bestLayer: WorldLayer = home.layer;
  let bestIsCave = false;
  let bestPortal: CavePortal | undefined;
  let bestDistSq = (home.x - v.x) ** 2 + (home.y - v.y) ** 2;

  // Cabin Porch shelter option
  const porchX = state.world.porchCoord.tx + 0.5;
  const porchY = state.world.porchCoord.ty + 0.5;
  const porchDistSq = (porchX - v.x) ** 2 + (porchY - v.y) ** 2;
  if (porchDistSq < bestDistSq) {
    bestDistSq = porchDistSq;
    bestX = porchX;
    bestY = porchY;
    bestLayer = 0;
  }

  // Hearth Bakery shelter option
  for (const b of state.buildings.values()) {
    if (b.ruined || b.layer !== 0 || b.defId !== 'hearth_bakery') continue;
    const bx = b.tx + b.width * 0.5;
    const by = b.ty + b.height * 0.5;
    const dSq = (bx - v.x) ** 2 + (by - v.y) ** 2;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestX = bx;
      bestY = by;
      bestLayer = 0;
    }
  }

  // Nearest discovered CavePortal emergency storm shelter!
  const portal = findNearestDiscoveredPortal(state, v.x, v.y, 0);
  if (portal) {
    const px = portal.surfaceExitTx + 0.5;
    const py = portal.surfaceExitTy + 0.5;
    const dSq = (px - v.x) ** 2 + (py - v.y) ** 2;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestX = portal.cavernTx + 0.5;
      bestY = portal.cavernTy + 0.5;
      bestLayer = 1;
      bestIsCave = true;
      bestPortal = portal;
    }
  }

  return { x: bestX, y: bestY, layer: bestLayer, isCave: bestIsCave, portal: bestPortal };
}

function navigateVillagerTo(
  state: SimState,
  v: VillagerEntity,
  targetX: number,
  targetY: number,
  targetLayer: WorldLayer = 0,
): void {
  const prevDist = Math.hypot(v.taskTargetX - targetX, v.taskTargetY - targetY);
  v.taskTargetX = targetX;
  v.taskTargetY = targetY;

  // Duplicate A* request guard (#10): never re-enqueue while a PathHandle is pending
  if (v.pendingPath && v.pendingPath.status === 'pending') return;
  if (prevDist < 0.75 && v.layer === targetLayer && v.activePath.length > v.pathIndex) return;

  const startTx = Math.max(0, Math.min(state.world.grid.width - 1, Math.floor(v.x)));
  const startTy = Math.max(0, Math.min(state.world.grid.height - 1, Math.floor(v.y)));
  const goalTx = Math.max(0, Math.min(state.world.grid.width - 1, Math.floor(targetX)));
  const goalTy = Math.max(0, Math.min(state.world.grid.height - 1, Math.floor(targetY)));

  if (startTx === goalTx && startTy === goalTy && v.layer === targetLayer) {
    v.activePath = [];
    v.pathIndex = 0;
    return;
  }

  const handle = state.world.requestPath(startTx, startTy, goalTx, goalTy, v.layer, targetLayer);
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

function findNearestObstacleSpatial(
  state: SimState,
  spatialHash: SpatialHashGrid | undefined,
  anchorX: number,
  anchorY: number,
  radius: number,
  layer: WorldLayer,
  predicate: (obs: ObstacleEntity) => boolean,
  onInspect?: (obs: ObstacleEntity, distSq: number) => void,
): ObstacleEntity | null {
  let bestObs: ObstacleEntity | null = null;
  let bestDistSq = radius * radius;
  const grid = state.world.grid;

  const evaluate = (obs: ObstacleEntity): void => {
    if (obs.layer !== layer) return;
    if (!predicate(obs)) return;
    if (layer === 0) {
      const idx = state.world.tileIndex(obs.tx, obs.ty);
      if (grid.islandMiasma[idx] >= 0.35) return;
    }
    const dSq = (obs.tx + 0.5 - anchorX) ** 2 + (obs.ty + 0.5 - anchorY) ** 2;
    if (onInspect) onInspect(obs, dSq);
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestObs = obs;
    }
  };

  if (spatialHash && spatialHash.count > 0) {
    const n = spatialHash.queryRadius(
      anchorX,
      anchorY,
      radius,
      AGENT_FLAG_OBSTACLE,
      VILLAGER_QUERY_BUF,
      layer,
    );
    if (n > 0) {
      for (let i = 0; i < n; i++) {
        const obs = state.obstacles.get(VILLAGER_QUERY_BUF[i]);
        if (obs) evaluate(obs);
      }
      return bestObs;
    }
    // Check whether obstacles are indexed at all (zero obstacles in radius is normal when cleared!)
    return null;
  }

  for (const obs of state.obstacles.values()) {
    evaluate(obs);
  }
  return bestObs;
}

function runWoodcutterAI(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  v: VillagerEntity,
  anchorX: number,
  anchorY: number,
  workplace: BuildingEntity | null,
  spatialHash?: SpatialHashGrid,
): void {
  let nearbyTreeCount = 0;
  const isWoodKind = (kind: ObstacleKind): boolean =>
    kind === 'pine_tree' ||
    kind === 'autumn_maple' ||
    kind === 'bramble_patch' ||
    kind === 'driftwood_pile';

  const bestObs = findNearestObstacleSpatial(
    state,
    spatialHash,
    anchorX,
    anchorY,
    18,
    0,
    (obs) => isWoodKind(obs.kind),
    (obs, dSq) => {
      if (dSq <= 196 && (obs.kind === 'pine_tree' || obs.kind === 'autumn_maple')) {
        nearbyTreeCount++;
      }
    },
  );

  if (bestObs) {
    const key = state.world.tileIndex(bestObs.tx, bestObs.ty);
    if (reserveSingleTarget(state, v, key)) {
      v.taskKind = 'work';
      const tx = bestObs.tx + 0.5;
      const ty = bestObs.ty + 0.5;
      if (v.layer === 0 && Math.hypot(v.x - tx, v.y - ty) <= 1.8) {
        if (v.taskTimer <= 0) {
          clearObstacle(state, content, bus, bestObs.tx, bestObs.ty, 0);
          v.taskTimer = 1.6;
        }
      } else {
        navigateVillagerTo(state, v, tx, ty, 0);
      }
      return;
    }
  }

  // Auto-replant pine sapling near Lumber Mill if nearby woods run sparse
  if (workplace && nearbyTreeCount < 3 && v.taskTimer <= 0 && v.layer === 0) {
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
        grid.waterDepth[rIdx] > 0 ||
        grid.cavePortalAt[rIdx] !== 0 ||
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
        layer: 0,
        hp: treeDef.maxHp,
        maxHp: treeDef.maxHp,
      });
      grid.obstacleAt[rIdx] = id;
      state.world.updateMoveCostOnLayer(rx, ry, 0, MOVE_COST_IMPASSABLE);
      state.world.markChunkDirty(rx, ry, DIRTY_TERRAIN | DIRTY_NAV);
      state.flowFieldDirty = true;
      v.taskTimer = 8.0;
      break;
    }
  }

  v.taskKind = 'work';
  navigateVillagerTo(state, v, anchorX, anchorY, 0);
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

  // Priority 1: Harvest ripe surface crop or water dry crop in 7-tile zone around Farmstead (or Cabin)
  for (const crop of state.crops.values()) {
    if (crop.layer !== 0) continue;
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
    if (v.layer === 0 && Math.hypot(v.x - tx, v.y - ty) <= 1.8) {
      if (v.taskTimer <= 0) {
        if (ripe) {
          tendTile(state, content, bus, crop.tx, crop.ty, undefined, 0);
        } else {
          waterCropTile(state, bus, crop.tx, crop.ty, { byVillager: v.id }, 0);
        }
        v.taskTimer = 1.4;
      }
    } else {
      navigateVillagerTo(state, v, tx, ty, 0);
    }
    return;
  }

  // Priority 2: Plant surface seeds into empty tilled plots inside zone
  const grid = state.world.grid;
  const pickSurfaceSeed = (elev: number): (typeof CROP_IDS)[number] | null => {
    const selDef = content.crops.tryGet(state.selectedSeed);
    if (
      selDef &&
      selDef.layer === 0 &&
      state.seeds[state.selectedSeed] > 0 &&
      (selDef.minElevation === undefined || elev >= selDef.minElevation)
    ) {
      return state.selectedSeed;
    }
    for (const cId of CROP_IDS) {
      if (state.seeds[cId] <= 0) continue;
      const cDef = content.crops.get(cId);
      if (cDef.layer !== 0) continue;
      if (cDef.minElevation !== undefined && elev < cDef.minElevation) continue;
      return cId;
    }
    return null;
  };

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
      const seedToPlant = pickSurfaceSeed(grid.elevation[idx]);
      if (!seedToPlant) continue;
      if (!reserveSingleTarget(state, v, idx)) continue;
      v.taskKind = 'work';
      if (v.layer === 0 && Math.hypot(v.x - (tx + 0.5), v.y - (ty + 0.5)) <= 1.8) {
        if (v.taskTimer <= 0) {
          tendTile(state, content, bus, tx, ty, seedToPlant, 0);
          v.taskTimer = 1.4;
        }
      } else {
        navigateVillagerTo(state, v, tx + 0.5, ty + 0.5, 0);
      }
      return;
    }
  }

  v.taskKind = 'work';
  navigateVillagerTo(state, v, anchorX, anchorY, 0);
}

function runStoneMasonAI(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  v: VillagerEntity,
  anchorX: number,
  anchorY: number,
  spatialHash?: SpatialHashGrid,
): void {
  // Priority 1: Surface stone boulders & witchstone veins (spatial O(1) query!)
  const surfaceObs = findNearestObstacleSpatial(
    state,
    spatialHash,
    anchorX,
    anchorY,
    20,
    0,
    (obs) => obs.kind === 'stone_boulder' || obs.kind === 'witchstone_vein',
  );

  if (surfaceObs) {
    const key = state.world.tileIndex(surfaceObs.tx, surfaceObs.ty);
    if (reserveSingleTarget(state, v, key)) {
      v.taskKind = 'work';
      const tx = surfaceObs.tx + 0.5;
      const ty = surfaceObs.ty + 0.5;
      if (v.layer === 0 && Math.hypot(v.x - tx, v.y - ty) <= 1.8) {
        if (v.taskTimer <= 0) {
          clearObstacle(state, content, bus, surfaceObs.tx, surfaceObs.ty, 0);
          v.taskTimer = 1.8;
        }
      } else {
        navigateVillagerTo(state, v, tx, ty, 0);
      }
      return;
    }
  }

  // Priority 2: Subterranean Commuting! Mine Witchstone veins & stalagmites through discovered CavePortals!
  if (hasDiscoveredCavePortal(state)) {
    const portal = findNearestDiscoveredPortal(state, v.x, v.y, v.layer);
    const searchX = v.layer === 1 ? v.x : portal ? portal.cavernTx + 0.5 : anchorX;
    const searchY = v.layer === 1 ? v.y : portal ? portal.cavernTy + 0.5 : anchorY;

    const caveVein =
      findNearestObstacleSpatial(
        state,
        spatialHash,
        searchX,
        searchY,
        24,
        1,
        (obs) => obs.kind === 'witchstone_vein',
      ) ??
      findNearestObstacleSpatial(
        state,
        spatialHash,
        searchX,
        searchY,
        24,
        1,
        (obs) => obs.kind === 'stalagmite' || obs.kind === 'stone_boulder',
      );

    if (caveVein) {
      const key = CAVERN_TILE_RES_OFFSET + state.world.tileIndex(caveVein.tx, caveVein.ty);
      if (reserveSingleTarget(state, v, key)) {
        v.taskKind = 'work';
        const tx = caveVein.tx + 0.5;
        const ty = caveVein.ty + 0.5;
        if (v.layer === 1 && Math.hypot(v.x - tx, v.y - ty) <= 1.8) {
          if (v.taskTimer <= 0) {
            clearObstacle(state, content, bus, caveVein.tx, caveVein.ty, 1);
            const speedMult = getCavernLanternSpeedMultAt(state, v.x, v.y);
            v.taskTimer = 1.8 / speedMult;
          }
        } else {
          navigateVillagerTo(state, v, tx, ty, 1);
        }
        return;
      }
    }
  }

  // Wall reinforcement aura: spatial query for nearby briar_walls instead of full map scan
  if (spatialHash && spatialHash.count > 0) {
    const n = spatialHash.queryRadius(
      anchorX,
      anchorY,
      12,
      AGENT_FLAG_BUILDING,
      VILLAGER_QUERY_BUF,
      0,
    );
    for (let i = 0; i < n; i++) {
      const b = state.buildings.get(VILLAGER_QUERY_BUF[i]);
      if (!b || b.ruined || b.defId !== 'briar_wall') continue;
      if (b.hp < b.maxHp) {
        b.hp = Math.min(b.maxHp, b.hp + 4);
      }
    }
  } else {
    for (const b of state.buildings.values()) {
      if (b.ruined || b.layer !== 0 || b.defId !== 'briar_wall') continue;
      const dSq = (b.tx + 0.5 - anchorX) ** 2 + (b.ty + 0.5 - anchorY) ** 2;
      if (dSq <= 144 && b.hp < b.maxHp) {
        b.hp = Math.min(b.maxHp, b.hp + 4);
      }
    }
  }

  v.taskKind = 'work';
  navigateVillagerTo(state, v, anchorX, anchorY, 0);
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

  // Zero-alloc top-3 nearest repair/build candidate selection (avoids array alloc & sort at 6 Hz!)
  let best1: BuildingEntity | null = null;
  let best1Build = false;
  let best1DistSq = Infinity;
  let best2: BuildingEntity | null = null;
  let best2Build = false;
  let best2DistSq = Infinity;
  let best3: BuildingEntity | null = null;
  let best3Build = false;
  let best3DistSq = Infinity;

  const inspectBuilding = (b: BuildingEntity): void => {
    if (b.defId === 'cabin_hearth') return;
    if (b.layer === 1 && !hasDiscoveredCavePortal(state)) return;
    const needsBuild = !b.ruined && b.constructionProgress < 1;
    const needsRepair = b.ruined || b.hp < b.maxHp;
    if (!needsBuild && !needsRepair) return;
    if (b.layer === 0 && !isBuildingInTinkerRange(b, islandWide, sheds)) return;
    const bx = b.tx + b.width * 0.5;
    const by = b.ty + b.height * 0.5;
    const distSq = (bx - v.x) ** 2 + (by - v.y) ** 2 + (b.layer !== v.layer ? 400 : 0);

    if (distSq < best1DistSq) {
      best3 = best2;
      best3Build = best2Build;
      best3DistSq = best2DistSq;
      best2 = best1;
      best2Build = best1Build;
      best2DistSq = best1DistSq;
      best1 = b;
      best1Build = needsBuild;
      best1DistSq = distSq;
    } else if (distSq < best2DistSq) {
      best3 = best2;
      best3Build = best2Build;
      best3DistSq = best2DistSq;
      best2 = b;
      best2Build = needsBuild;
      best2DistSq = distSq;
    } else if (distSq < best3DistSq) {
      best3 = b;
      best3Build = needsBuild;
      best3DistSq = distSq;
    }
  };

  // Always scan state.buildings directly (zero-alloc top-3 scalars) because ruined buildings are excluded from spatialHash
  for (const b of state.buildings.values()) {
    inspectBuilding(b);
  }

  const tryPick = (b: BuildingEntity | null, needsBuild: boolean): boolean => {
    if (!b) return false;
    const key = BUILDING_RES_OFFSET + b.id;
    if (!reserveSingleTarget(state, v, key)) return false;

    v.taskKind = 'repair';
    const tx = b.tx + b.width * 0.5;
    const ty = b.ty + b.height * 0.5;
    if (v.layer === b.layer && Math.hypot(v.x - tx, v.y - ty) <= 2.2) {
      if (v.taskTimer <= 0) {
        if (needsBuild) {
          b.constructionProgress = Math.min(1, b.constructionProgress + 0.35);
          if (b.constructionProgress >= 1) {
            const def = content.buildings.get(b.defId);
            state.cozinessDirty = true;
            if (b.layer === 1 && b.defId === 'cavern_lantern') {
              recomputeCavernLightField(state, content);
              state.lightsDirty = true;
            } else if (def.fogPushRadius > 0 || def.isFogAnchor) {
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
      navigateVillagerTo(state, v, tx, ty, b.layer);
    }
    return true;
  };

  if (tryPick(best1, best1Build)) return;
  if (tryPick(best2, best2Build)) return;
  if (tryPick(best3, best3Build)) return;

  v.taskKind = 'work';
  navigateVillagerTo(state, v, anchorX, anchorY, 0);
}

function runApothecaryAI(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  v: VillagerEntity,
  anchorX: number,
  anchorY: number,
  anchorLayer: WorldLayer,
  spatialHash?: SpatialHashGrid,
): void {
  // Priority 1: Cure any Spooked villager
  for (const other of state.villagers.values()) {
    if (other.id === v.id || other.spookedTimer <= 0) continue;
    v.taskKind = 'work';
    if (v.layer === other.layer && Math.hypot(v.x - other.x, v.y - other.y) <= 2.4) {
      other.spookedTimer = 0;
      if (other.mood === 'spooked') other.mood = 'cozy';
      v.speechTopic = 'cider';
      v.speechTimer = 3.0;
      v.taskTimer = 2.5;
    } else {
      navigateVillagerTo(state, v, other.x, other.y, other.layer);
    }
    return;
  }

  // Priority 2: Subterranean Commuting! Tend Glowcap Beds / harvest Glowcap Shrooms / forage Glowcap clusters!
  if (hasDiscoveredCavePortal(state)) {
    // 2a. Harvest ripe subterranean glowcap crops
    for (const crop of state.crops.values()) {
      if (crop.layer !== 1) continue;
      const def = content.crops.get(crop.cropId);
      const ripe = crop.growth >= def.growthDays && crop.perennialCooldown <= 0;
      if (!ripe) continue;
      const key = CAVERN_TILE_RES_OFFSET + state.world.tileIndex(crop.tx, crop.ty);
      if (!reserveSingleTarget(state, v, key)) continue;
      v.taskKind = 'work';
      const tx = crop.tx + 0.5;
      const ty = crop.ty + 0.5;
      if (v.layer === 1 && Math.hypot(v.x - tx, v.y - ty) <= 1.8) {
        if (v.taskTimer <= 0) {
          tendTile(state, content, bus, crop.tx, crop.ty, 'glowcap_mushroom', 1);
          const speedMult = getCavernLanternSpeedMultAt(state, v.x, v.y);
          v.taskTimer = 1.4 / speedMult;
        }
      } else {
        navigateVillagerTo(state, v, tx, ty, 1);
      }
      return;
    }

    // 2b. Plant glowcap_mushroom spores on empty Glowcap Bed tiles if seeds are stocked
    if (state.seeds.glowcap_mushroom > 0) {
      for (const b of state.buildings.values()) {
        if (b.ruined || b.layer !== 1 || b.defId !== 'glowcap_bed' || b.constructionProgress < 1) {
          continue;
        }
        for (let dy = 0; dy < b.height; dy++) {
          for (let dx = 0; dx < b.width; dx++) {
            const ptx = b.tx + dx;
            const pty = b.ty + dy;
            const idx = state.world.tileIndex(ptx, pty);
            if (state.world.cavern.cropAt[idx] !== 0) continue;
            const key = CAVERN_TILE_RES_OFFSET + idx;
            if (!reserveSingleTarget(state, v, key)) continue;
            v.taskKind = 'work';
            if (v.layer === 1 && Math.hypot(v.x - (ptx + 0.5), v.y - (pty + 0.5)) <= 1.8) {
              if (v.taskTimer <= 0) {
                tendTile(state, content, bus, ptx, pty, 'glowcap_mushroom', 1);
                const speedMult = getCavernLanternSpeedMultAt(state, v.x, v.y);
                v.taskTimer = 1.4 / speedMult;
              }
            } else {
              navigateVillagerTo(state, v, ptx + 0.5, pty + 0.5, 1);
            }
            return;
          }
        }
      }
    }

    // 2c. Forage wild subterranean Glowcap clusters
    const portal = findNearestDiscoveredPortal(state, v.x, v.y, v.layer);
    const searchX = v.layer === 1 ? v.x : portal ? portal.cavernTx + 0.5 : anchorX;
    const searchY = v.layer === 1 ? v.y : portal ? portal.cavernTy + 0.5 : anchorY;
    const glowCluster = findNearestObstacleSpatial(
      state,
      spatialHash,
      searchX,
      searchY,
      24,
      1,
      (obs) => obs.kind === 'glowcap_cluster',
    );
    if (glowCluster) {
      const key = CAVERN_TILE_RES_OFFSET + state.world.tileIndex(glowCluster.tx, glowCluster.ty);
      if (reserveSingleTarget(state, v, key)) {
        v.taskKind = 'work';
        const tx = glowCluster.tx + 0.5;
        const ty = glowCluster.ty + 0.5;
        if (v.layer === 1 && Math.hypot(v.x - tx, v.y - ty) <= 1.8) {
          if (v.taskTimer <= 0) {
            clearObstacle(state, content, bus, glowCluster.tx, glowCluster.ty, 1);
            const speedMult = getCavernLanternSpeedMultAt(state, v.x, v.y);
            v.taskTimer = 1.5 / speedMult;
          }
        } else {
          navigateVillagerTo(state, v, tx, ty, 1);
        }
        return;
      }
    }
  }

  // Priority 3: Auto-brew Hearth Oil, Warding Incense, or Frostward Tea when surplus ingredients exist
  v.taskKind = 'work';
  if (v.layer === anchorLayer && Math.hypot(v.x - anchorX, v.y - anchorY) <= 2.2 && v.taskTimer <= 0) {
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
    } else if (
      state.wallet.frostward_tea < 2 &&
      state.wallet.frostleaf_mint >= 2 &&
      state.wallet.cinder_apple >= 2
    ) {
      craftRecipe(state, content, bus, 'frostward_tea');
      v.taskTimer = 18.0;
    }
  } else {
    navigateVillagerTo(state, v, anchorX, anchorY, anchorLayer);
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
  // Priority 1: Fuel un-overbright Surface Hearth Beacons & Lantern Spires (+2 fog push)
  let bestBeacon: BuildingEntity | null = null;
  let bestDistSq = Infinity;
  const allowCavern = hasDiscoveredCavePortal(state);

  for (const b of state.buildings.values()) {
    if (b.ruined || b.overbright) continue;
    if (b.layer === 1) {
      if (!allowCavern || b.defId !== 'cavern_lantern') continue;
      const dSq = (b.tx + 0.5 - v.x) ** 2 + (b.ty + 0.5 - v.y) ** 2 + (v.layer === 1 ? 0 : 120);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestBeacon = b;
      }
      continue;
    }
    const def = content.buildings.get(b.defId);
    if (!def.isFogAnchor || def.overbrightBonus <= 0 || b.defId === 'cabin_hearth') continue;
    const dSq = (b.tx + 0.5 - v.x) ** 2 + (b.ty + 0.5 - v.y) ** 2 + (v.layer === 0 ? 0 : 120);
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
      if (v.layer === bestBeacon.layer && Math.hypot(v.x - tx, v.y - ty) <= 2.0) {
        if (v.taskTimer <= 0) {
          bestBeacon.overbright = true;
          if (bestBeacon.layer === 1) {
            recomputeCavernLightField(state, content);
          } else {
            state.wardFieldDirty = true;
          }
          state.lightsDirty = true;
          state.uiRevision++;
          v.taskTimer = 4.0;
        }
      } else {
        navigateVillagerTo(state, v, tx, ty, bestBeacon.layer);
      }
      return;
    }
  }

  v.taskKind = 'work';
  navigateVillagerTo(state, v, anchorX, anchorY, 0);
}

function runNightWatchAI(
  state: SimState,
  content: ContentRegistries,
  _bus: SimulationEventBus,
  v: VillagerEntity,
  anchorX: number,
  anchorY: number,
): void {
  // Prefer manning outer surface defense towers (combat != null) or outer Hearth Beacons
  const cabin = state.buildings.get(state.cabinBuildingId);
  const cx = cabin ? cabin.tx + 1.5 : state.world.cabinAnchor.tx + 1.5;
  const cy = cabin ? cabin.ty + 1.5 : state.world.cabinAnchor.ty + 1.5;

  // Zero-alloc top-4 scored candidate tracking (supports up to 4 concurrent Watch constables cleanly)
  let top1: BuildingEntity | null = null;
  let score1 = -Infinity;
  let top2: BuildingEntity | null = null;
  let score2 = -Infinity;
  let top3: BuildingEntity | null = null;
  let score3 = -Infinity;
  let top4: BuildingEntity | null = null;
  let score4 = -Infinity;

  for (const b of state.buildings.values()) {
    if (b.ruined || b.layer !== 0 || b.defId === 'cabin_hearth') continue;
    const def = content.buildings.get(b.defId);
    if (def.combat === null && !def.isFogAnchor) continue;
    const distFromCabin = Math.hypot(b.tx + 0.5 - cx, b.ty + 0.5 - cy);
    const score = (def.combat !== null ? 30 : 10) + distFromCabin;

    if (score > score1) {
      top4 = top3; score4 = score3;
      top3 = top2; score3 = score2;
      top2 = top1; score2 = score1;
      top1 = b; score1 = score;
    } else if (score > score2) {
      top4 = top3; score4 = score3;
      top3 = top2; score3 = score2;
      top2 = b; score2 = score;
    } else if (score > score3) {
      top4 = top3; score4 = score3;
      top3 = b; score3 = score;
    } else if (score > score4) {
      top4 = b; score4 = score;
    }
  }

  v.taskKind = 'patrol';
  const tryPost = (post: BuildingEntity | null): boolean => {
    if (!post) return false;
    if (reserveSingleTarget(state, v, BUILDING_RES_OFFSET + post.id)) {
      navigateVillagerTo(state, v, post.tx + 0.5, post.ty + 0.5, 0);
      return true;
    }
    return false;
  };

  if (tryPost(top1) || tryPost(top2) || tryPost(top3) || tryPost(top4)) return;
  navigateVillagerTo(state, v, anchorX, anchorY, 0);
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
  navigateVillagerTo(state, v, anchorX, anchorY, 0);
  if (v.layer === 0 && Math.hypot(v.x - anchorX, v.y - anchorY) <= 2.5 && v.taskTimer <= 0) {
    for (const other of state.villagers.values()) {
      if (other.id === v.id || other.indoors || other.layer !== 0) continue;
      if ((other.x - v.x) ** 2 + (other.y - v.y) ** 2 <= 36) {
        const on = syncExternalLegacyScalarsToNeeds(other);
        on.warmth = Math.min(100, on.warmth + 4);
        on.belonging = Math.min(100, on.belonging + 4);
        on.nourishment = Math.min(100, on.nourishment + 4);
        mirrorNeedsToLegacyScalars(other);
      }
    }
    v.taskTimer = 5.0;
  }
}

function pickSocialSpot(
  state: SimState,
  v: VillagerEntity,
): { x: number; y: number; layer: WorldLayer } {
  // Prefer Hearth Bakery on Lantern Nights, then Autumn Benches, else Cabin porch
  if (state.isLanternNight || state.buffs.festivalActiveTonight) {
    for (const b of state.buildings.values()) {
      if (!b.ruined && b.layer === 0 && b.defId === 'hearth_bakery') {
        return { x: b.tx + b.width * 0.5, y: b.ty + b.height + 0.5, layer: 0 };
      }
    }
  }
  let nearestBench: BuildingEntity | null = null;
  let bestDist = Infinity;
  for (const b of state.buildings.values()) {
    if (b.ruined || b.defId !== 'autumn_bench' || b.layer !== v.layer) continue;
    const d = (b.tx + 0.5 - v.x) ** 2 + (b.ty + 0.5 - v.y) ** 2;
    if (d < bestDist) {
      bestDist = d;
      nearestBench = b;
    }
  }
  if (nearestBench) {
    return { x: nearestBench.tx + 0.5, y: nearestBench.ty + 0.5, layer: nearestBench.layer };
  }
  for (const b of state.buildings.values()) {
    if (!b.ruined && b.layer === 0 && b.defId === 'hearth_bakery') {
      return { x: b.tx + b.width * 0.5, y: b.ty + b.height + 0.5, layer: 0 };
    }
  }
  return { x: state.world.porchCoord.tx + 0.5, y: state.world.porchCoord.ty + 0.5, layer: 0 };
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
  if (
    v.taskKind === 'retreat' ||
    v.scheduleBlock === 'dusk_ritual' ||
    v.currentAction === 'douse_brushfire'
  ) {
    speed *= 1.35;
  }
  if (hasGoodCompanyAura(state, v)) speed *= 1.15;

  const emberFox = state.pets.get('ember_fox');
  if (emberFox && emberFox.adopted && emberFox.layer === v.layer) {
    const dSq = (emberFox.x - v.x) ** 2 + (emberFox.y - v.y) ** 2;
    if (dSq <= 16) speed *= 1.1;
  }

  for (const t of v.traits) {
    const tDef = content.traits.tryGet(t);
    if (tDef) speed *= 1 + tDef.speedBonus;
  }

  const curTx = Math.max(0, Math.min(state.world.grid.width - 1, Math.floor(v.x)));
  const curTy = Math.max(0, Math.min(state.world.grid.height - 1, Math.floor(v.y)));
  const curIdx = state.world.tileIndex(curTx, curTy);
  const pathFlags =
    v.layer === 1 ? state.world.cavern.tileFlags[curIdx] : state.world.grid.tileFlags[curIdx];
  if ((pathFlags & TILE_FLAG_PATH) !== 0) {
    speed *= 1.3;
  }
  const chem = state.chemistry ?? state.world.chemistry;
  if (
    v.layer === 0 &&
    v.currentAction === 'stroll_frozen_river' &&
    (chem.iceMask[curIdx] & TILE_FLAG_FROZEN_ICE) !== 0
  ) {
    speed *= 1.15;
  }
  if (v.layer === 1) {
    speed *= getCavernLanternSpeedMultAt(state, v.x, v.y);
  }

  let goalX = v.taskTargetX;
  let goalY = v.taskTargetY;
  if (v.pathIndex < v.activePath.length) {
    const wp = v.activePath[v.pathIndex];
    // Seamless bidirectional CavePortal layer transition
    if (wp.layer !== undefined && wp.layer !== v.layer) {
      v.layer = wp.layer;
      v.x = wp.tx + 0.5;
      v.y = wp.ty + 0.5;
      v.prevX = v.x;
      v.prevY = v.y;
      v.pathIndex++;
      return;
    }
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
  const nextTx = Math.floor(nx);
  const nextTy = Math.floor(ny);

  // Layer-aware walkability guard (allows Timber Footbridges, Stepping Fords & Frozen Ice Bridges!)
  const nextInBounds = state.world.inBounds(nextTx, nextTy);
  const nextFrozenIce =
    v.layer === 0 &&
    nextInBounds &&
    (chem.iceMask[state.world.tileIndex(nextTx, nextTy)] & TILE_FLAG_FROZEN_ICE) !== 0;
  const walkable =
    v.layer === 1
      ? state.world.isWalkableOnLayer(nextTx, nextTy, 1)
      : state.world.isWalkableTerrain(nextTx, nextTy) ||
        nextFrozenIce ||
        (nextInBounds &&
          state.world.grid.moveCost[state.world.tileIndex(nextTx, nextTy)] < MOVE_COST_IMPASSABLE);
  if (!walkable) {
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
  spatialHash?: SpatialHashGrid,
): void {
  if (state.paused || state.phase === 'dawn_summary' || dt <= 0) return;

  const weather = state.weather.current;
  const isThunderstorm = weather === 'thunderstorm';
  const isRainOrStorm =
    weather === 'autumn_drizzle' ||
    isThunderstorm ||
    state.weather.rainIntensity >= 0.3;

  for (const v of state.villagers.values()) {
    stepVillagerMovement(state, content, v, dt);

    // Keep rain/storm cloak synced immediately
    v.wearingCloak = isRainOrStorm && !v.indoors && v.layer === 0;

    // Rev 5.0 Utility AI integration: when driven by stepUtilityAi, honor its scored action
    // while reusing full 8-job AIs, cave/storm shelter, and 60 Hz Bucket Brigade execution.
    const utilityDriven = wasVillagerDrivenByUtilityAi(state, v);
    const home = getHomeAnchor(state, v);
    const isWatch = v.jobId === 'night_watch';

    if (utilityDriven) {
      if (v.currentAction === 'douse_brushfire') {
        executeUtilityBucketDouse(state, content, bus, spatialHash, v);
        continue;
      }

      if (v.currentAction === 'retreat_spooked' || v.currentAction === 'shelter_from_storm') {
        v.taskKind = v.currentAction === 'retreat_spooked' ? 'retreat' : 'shelter';
        if (v.currentAction === 'shelter_from_storm' && v.spookedTimer <= 0) {
          const shelter = pickStormShelter(state, v);
          if (shelter.isCave) {
            if (v.layer === 1) {
              v.shelteredInCave = true;
              v.indoors = false;
              v.activePath = [];
              v.pendingPath = null;
            } else if (
              shelter.portal &&
              Math.hypot(
                v.x - (shelter.portal.surfaceExitTx + 0.5),
                v.y - (shelter.portal.surfaceExitTy + 0.5),
              ) <= 1.8
            ) {
              v.layer = 1;
              v.x = shelter.portal.cavernTx + 0.5;
              v.y = shelter.portal.cavernTy + 0.5;
              v.prevX = v.x;
              v.prevY = v.y;
              v.shelteredInCave = true;
              v.indoors = false;
              v.activePath = [];
              v.pendingPath = null;
            } else if (staggerSlot < 0 || v.id % 10 === staggerSlot) {
              navigateVillagerTo(state, v, shelter.x, shelter.y, 1);
            }
            continue;
          }
          if (v.layer === 0 && Math.hypot(v.x - shelter.x, v.y - shelter.y) <= 1.6) {
            v.indoors = true;
            v.shelteredInCave = false;
            v.activePath = [];
            v.pendingPath = null;
          } else if (staggerSlot < 0 || v.id % 10 === staggerSlot) {
            navigateVillagerTo(state, v, shelter.x, shelter.y, 0);
          }
          continue;
        }

        if (v.layer === home.layer && Math.hypot(v.x - home.x, v.y - home.y) <= 1.6) {
          v.indoors = true;
          v.shelteredInCave = false;
          v.activePath = [];
          v.pendingPath = null;
        } else if (staggerSlot < 0 || v.id % 10 === staggerSlot) {
          navigateVillagerTo(state, v, home.x, home.y, home.layer);
        }
        continue;
      }

      // Non-work Utility AI choices (warming by bonfire, cider aroma, skating, admiring scenery, events, etc.)
      if (v.currentAction !== 'work_shift' && v.currentAction !== 'patrol_watch') {
        continue;
      }

      if (v.indoors) v.indoors = false;
      if (v.shelteredInCave) v.shelteredInCave = false;
      if (staggerSlot >= 0 && v.id % 10 !== staggerSlot) continue;

      const work = getWorkAnchor(state, v);
      if (v.currentAction === 'patrol_watch') {
        runNightWatchAI(state, content, bus, v, work.x, work.y);
        continue;
      }
      if (v.jobId === null) {
        v.taskKind = 'idle';
        navigateVillagerTo(state, v, home.x, home.y, home.layer);
        continue;
      }
      switch (v.jobId) {
        case 'woodcutter':
          runWoodcutterAI(state, content, bus, v, work.x, work.y, work.building, spatialHash);
          break;
        case 'pumpkin_farmer':
          runPumpkinFarmerAI(state, content, bus, v, work.x, work.y);
          break;
        case 'stone_mason':
          runStoneMasonAI(state, content, bus, v, work.x, work.y, spatialHash);
          break;
        case 'tinker_carpenter':
          runTinkerAI(state, content, bus, v, work.x, work.y);
          break;
        case 'apothecary':
          runApothecaryAI(state, content, bus, v, work.x, work.y, work.layer, spatialHash);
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
      continue;
    }

    // Standalone legacy Rev 4 schedule-guided execution (when stepVillagers runs without stepUtilityAi)
    const stormShelter = isThunderstorm && !isWatch;
    const mustShelter =
      (v.spookedTimer > 0 && !isWatch) ||
      stormShelter ||
      v.scheduleBlock === 'night_shelter' ||
      v.scheduleBlock === 'watch_sleep' ||
      (v.scheduleBlock === 'dusk_ritual' &&
        !isWatch &&
        v.jobId !== 'tinker_carpenter' &&
        !state.isLanternNight &&
        !state.buffs.festivalActiveTonight);

    if (mustShelter) {
      const targetKind = v.spookedTimer > 0 ? 'retreat' : 'shelter';
      v.taskKind = targetKind;

      if (stormShelter && v.spookedTimer <= 0 && v.scheduleBlock !== 'night_shelter') {
        const shelter = pickStormShelter(state, v);
        if (shelter.isCave) {
          if (v.layer === 1) {
            v.shelteredInCave = true;
            v.indoors = false;
            v.activePath = [];
            v.pendingPath = null;
          } else if (
            shelter.portal &&
            Math.hypot(
              v.x - (shelter.portal.surfaceExitTx + 0.5),
              v.y - (shelter.portal.surfaceExitTy + 0.5),
            ) <= 1.8
          ) {
            v.layer = 1;
            v.x = shelter.portal.cavernTx + 0.5;
            v.y = shelter.portal.cavernTy + 0.5;
            v.prevX = v.x;
            v.prevY = v.y;
            v.shelteredInCave = true;
            v.indoors = false;
            v.activePath = [];
            v.pendingPath = null;
          } else if (staggerSlot < 0 || v.id % 10 === staggerSlot) {
            navigateVillagerTo(state, v, shelter.x, shelter.y, 1);
          }
          continue;
        }

        if (v.layer === 0 && Math.hypot(v.x - shelter.x, v.y - shelter.y) <= 1.6) {
          v.indoors = true;
          v.shelteredInCave = false;
          v.activePath = [];
          v.pendingPath = null;
        } else if (staggerSlot < 0 || v.id % 10 === staggerSlot) {
          navigateVillagerTo(state, v, shelter.x, shelter.y, 0);
        }
        continue;
      }

      if (v.layer === home.layer && Math.hypot(v.x - home.x, v.y - home.y) <= 1.6) {
        v.indoors = true;
        v.shelteredInCave = false;
        v.activePath = [];
        v.pendingPath = null;
      } else if (staggerSlot < 0 || v.id % 10 === staggerSlot) {
        navigateVillagerTo(state, v, home.x, home.y, home.layer);
      }
      continue;
    }

    // Wake / step back outside after shelter or storm ends
    if (v.indoors) {
      v.indoors = false;
    }
    if (v.shelteredInCave) {
      v.shelteredInCave = false;
    }

    // Staggered 6 Hz AI decision tick
    if (staggerSlot >= 0 && v.id % 10 !== staggerSlot) continue;

    if (
      v.scheduleBlock === 'midday_social' ||
      ((state.isLanternNight || state.buffs.festivalActiveTonight) &&
        v.scheduleBlock === 'dusk_ritual' &&
        !isWatch)
    ) {
      v.taskKind = 'socialize';
      const spot = pickSocialSpot(state, v);
      navigateVillagerTo(state, v, spot.x, spot.y, spot.layer);
      continue;
    }

    if (v.scheduleBlock === 'dawn_wake' || v.jobId === null) {
      v.taskKind = 'idle';
      navigateVillagerTo(state, v, home.x, home.y, home.layer);
      continue;
    }

    const work = getWorkAnchor(state, v);
    switch (v.jobId) {
      case 'woodcutter':
        runWoodcutterAI(state, content, bus, v, work.x, work.y, work.building, spatialHash);
        break;
      case 'pumpkin_farmer':
        runPumpkinFarmerAI(state, content, bus, v, work.x, work.y);
        break;
      case 'stone_mason':
        runStoneMasonAI(state, content, bus, v, work.x, work.y, spatialHash);
        break;
      case 'tinker_carpenter':
        runTinkerAI(state, content, bus, v, work.x, work.y);
        break;
      case 'apothecary':
        runApothecaryAI(state, content, bus, v, work.x, work.y, work.layer, spatialHash);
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
    v.shelteredInCave = false;
    v.wearingCloak = false;
    v.carryingWaterBucket = false;
    v.actionCommitUntilTick = 0;
    if (v.layer === 1) {
      const home = getHomeAnchor(state, v);
      v.layer = 0;
      v.x = home.x;
      v.y = home.y;
      v.prevX = v.x;
      v.prevY = v.y;
    }
    v.spookedTimer = 0;
    v.activePath = [];
    v.pathIndex = 0;
    v.pendingPath = null;
    state.world.releaseAllReservationsFor(v.id);
    v.reservedKey = null;
    if (v.mood === 'spooked') {
      v.mood = 'content';
    }
    const n = syncExternalLegacyScalarsToNeeds(v);
    n.nourishment = Math.min(100, n.nourishment + 15);
    mirrorNeedsToLegacyScalars(v);
  }
}
