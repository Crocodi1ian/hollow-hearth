import type { ContentRegistries } from '../../content/registry.ts';
import type { SimulationEventBus } from '../../core/events.ts';
import {
  AGENT_FLAG_BUILDING,
  AGENT_FLAG_VILLAGER,
  AGENT_FLAG_WILDLIFE,
  type SpatialHashGrid,
} from '../../core/spatialHash.ts';
import {
  TRAIT_WIND_CHIME,
  type BiomeId,
  type BuildingId,
  type CommandResult,
  type CropId,
  type EntityId,
  type MoodletId,
} from '../../core/types.ts';
import {
  BIOME_INDEX_TO_ID,
  CAVERN_BIOME_INDEX_TO_ID,
  TerrainId,
  TILE_FLAG_FROZEN_ICE,
} from '../../world/types.ts';
import type {
  CozyFavor,
  MemoryEntry,
  MoodletInstance,
  RumorEntry,
  SimState,
  VillagerEntity,
  VillagerNeeds,
  VillagerWish,
} from '../types.ts';

export const MAX_ACTIVE_MOODLETS = 8;
export const MAX_EPISODIC_MEMORIES = 12;
export const MAX_VILLAGER_RUMORS = 6;
export const MAX_RUMOR_HOPS = 4;
export const MAX_DISCOVERED_RUMORS = 24;
const TICKS_PER_SECOND = 60;

// Pre-allocated zero-GC scratch buffers for 1 Hz spatial social & scenery checks
const SOCIAL_QUERY_BUF = new Int32Array(64);
const WILDLIFE_QUERY_BUF = new Int32Array(32);

// Tracks last mirrored legacy scalar values so external systems (petSystem, economySystem,
// timeSystem, or legacy tests) mutating v.warmth/v.rest/v.social stay 100% in sync with v.needs.
const LAST_MIRRORED_SCALARS = new WeakMap<
  VillagerEntity,
  { warmth: number; rest: number; social: number }
>();

function clampNeed(val: number): number {
  if (!Number.isFinite(val)) return 50;
  return val < 0 ? 0 : val > 100 ? 100 : val;
}

export function createDefaultVillagerNeeds(): VillagerNeeds {
  return {
    warmth: 90,
    nourishment: 88,
    rest: 95,
    belonging: 80,
    craft: 78,
    wonder: 76,
  };
}

/**
 * Ensures `v.needs` is initialized and absorbs any external mutation made directly to
 * legacy `v.warmth` / `v.rest` / `v.social` scalars by other modules or tests.
 */
export function syncExternalLegacyScalarsToNeeds(v: VillagerEntity): VillagerNeeds {
  if (!v.needs) {
    v.needs = {
      warmth: clampNeed(v.warmth),
      nourishment: 88,
      rest: clampNeed(v.rest),
      belonging: clampNeed(v.social),
      craft: 78,
      wonder: 76,
    };
    LAST_MIRRORED_SCALARS.set(v, {
      warmth: v.needs.warmth,
      rest: v.needs.rest,
      social: v.needs.belonging,
    });
    return v.needs;
  }

  const prev = LAST_MIRRORED_SCALARS.get(v);
  if (!prev) {
    // First observation: trust legacy scalars if they were explicitly customized away from defaults
    if (Math.abs(v.warmth - v.needs.warmth) > 0.01) v.needs.warmth = clampNeed(v.warmth);
    if (Math.abs(v.rest - v.needs.rest) > 0.01) v.needs.rest = clampNeed(v.rest);
    if (Math.abs(v.social - v.needs.belonging) > 0.01) v.needs.belonging = clampNeed(v.social);
    LAST_MIRRORED_SCALARS.set(v, {
      warmth: v.needs.warmth,
      rest: v.needs.rest,
      social: v.needs.belonging,
    });
    return v.needs;
  }

  // Only pull from legacy scalar when an external caller modified it since our last mirror
  if (Math.abs(v.warmth - prev.warmth) > 0.001) {
    v.needs.warmth = clampNeed(v.warmth);
  }
  if (Math.abs(v.rest - prev.rest) > 0.001) {
    v.needs.rest = clampNeed(v.rest);
  }
  if (Math.abs(v.social - prev.social) > 0.001) {
    v.needs.belonging = clampNeed(v.social);
  }

  return v.needs;
}

/**
 * Mirrors canonical `v.needs` back onto legacy `v.warmth`, `v.rest`, and `v.social`
 * for full backward compatibility with Rev 3/4 systems, UI, and tests.
 */
export function mirrorNeedsToLegacyScalars(v: VillagerEntity): void {
  const n = v.needs;
  n.warmth = clampNeed(n.warmth);
  n.nourishment = clampNeed(n.nourishment);
  n.rest = clampNeed(n.rest);
  n.belonging = clampNeed(n.belonging);
  n.craft = clampNeed(n.craft);
  n.wonder = clampNeed(n.wonder);

  v.warmth = n.warmth;
  v.rest = n.rest;
  v.social = n.belonging;

  const prev = LAST_MIRRORED_SCALARS.get(v);
  if (prev) {
    prev.warmth = v.warmth;
    prev.rest = v.rest;
    prev.social = v.social;
  } else {
    LAST_MIRRORED_SCALARS.set(v, {
      warmth: v.warmth,
      rest: v.rest,
      social: v.social,
    });
  }
}

export function ensureVillagerSocialArrays(v: VillagerEntity): void {
  if (!v.moodlets) v.moodlets = [];
  if (!v.memories) v.memories = [];
  if (!v.rumors) v.rumors = [];
  if (v.activeWish === undefined) v.activeWish = null;
}

export function computeMoodletDeltaSum(v: Pick<VillagerEntity, 'moodlets'>): number {
  if (!v.moodlets || v.moodlets.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < v.moodlets.length; i++) {
    sum += v.moodlets[i].delta;
  }
  return sum;
}

export function hasMoodlet(v: Pick<VillagerEntity, 'moodlets'>, moodletId: MoodletId): boolean {
  if (!v.moodlets) return false;
  for (let i = 0; i < v.moodlets.length; i++) {
    if (v.moodlets[i].id === moodletId) return true;
  }
  return false;
}

export function removeMoodlet(
  state: SimState,
  villager: VillagerEntity,
  moodletId: MoodletId,
): boolean {
  ensureVillagerSocialArrays(villager);
  const idx = villager.moodlets.findIndex((m) => m.id === moodletId);
  if (idx < 0) return false;
  villager.moodlets.splice(idx, 1);
  state.cozinessDirty = true;
  state.uiRevision++;
  return true;
}

/**
 * Applies or refreshes one of the 16 Storybook Moodlets on a villager.
 * Refreshing an active moodlet extends its expiry without duplicating or spamming events.
 */
export function grantMoodlet(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  villager: VillagerEntity,
  moodletId: MoodletId,
  sourceTag?: string,
): void {
  ensureVillagerSocialArrays(villager);
  const def = content.moodlets.tryGet(moodletId);
  if (!def) return;

  const expiresTick = state.tick + def.durationSeconds * TICKS_PER_SECOND;
  for (let i = 0; i < villager.moodlets.length; i++) {
    const existing = villager.moodlets[i];
    if (existing.id === moodletId) {
      existing.expiresTick = Math.max(existing.expiresTick, expiresTick);
      return;
    }
  }

  const instance: MoodletInstance = {
    id: def.id,
    label: def.label,
    delta: def.delta,
    expiresTick,
    ...(sourceTag !== undefined ? { sourceTag } : {}),
  };

  if (villager.moodlets.length >= MAX_ACTIVE_MOODLETS) {
    // Evict soonest-expiring slot (preferring smaller impact on ties)
    let evictIdx = 0;
    for (let i = 1; i < villager.moodlets.length; i++) {
      const a = villager.moodlets[i];
      const b = villager.moodlets[evictIdx];
      if (
        a.expiresTick < b.expiresTick ||
        (a.expiresTick === b.expiresTick && Math.abs(a.delta) < Math.abs(b.delta))
      ) {
        evictIdx = i;
      }
    }
    villager.moodlets.splice(evictIdx, 1);
  }

  villager.moodlets.push(instance);
  state.cozinessDirty = true;
  state.uiRevision++;

  bus.emit('villager:moodletGained', {
    villagerId: villager.id,
    moodletId: def.id,
    label: def.label,
    delta: def.delta,
  });
}

/**
 * Records an episodic memory in a villager's 12-slot ring buffer, deduplicating same-day
 * repeats of the same memory kind + partner so diverse moments stay preserved.
 */
export function recordVillagerMemory(
  state: SimState,
  villager: VillagerEntity,
  entry: MemoryEntry,
): void {
  ensureVillagerSocialArrays(villager);
  for (let i = villager.memories.length - 1; i >= 0; i--) {
    const existing = villager.memories[i];
    if (
      existing.kind === entry.kind &&
      existing.day === entry.day &&
      existing.partnerId === entry.partnerId &&
      existing.tx === entry.tx &&
      existing.ty === entry.ty
    ) {
      return;
    }
  }

  villager.memories.push(entry);
  while (villager.memories.length > MAX_EPISODIC_MEMORIES) {
    villager.memories.shift();
  }
  state.uiRevision++;
}

export function hasPositiveMemoryWith(
  villager: Pick<VillagerEntity, 'memories'>,
  partnerId: EntityId,
): boolean {
  if (!villager.memories) return false;
  for (let i = 0; i < villager.memories.length; i++) {
    const m = villager.memories[i];
    if (m.partnerId === partnerId && m.valence > 0) return true;
  }
  return false;
}

function compassDirectionFromCenter(state: SimState, tx: number, ty: number): string {
  const cx = state.world.cabinAnchor.tx + 1.5;
  const cy = state.world.cabinAnchor.ty + 1.5;
  const dx = tx - cx;
  const dy = ty - cy;
  if (Math.hypot(dx, dy) < 5) return 'central';
  const angle = Math.atan2(dy, dx); // -PI..PI, +Y is South
  const deg = ((angle * 180) / Math.PI + 360) % 360;
  if (deg >= 337.5 || deg < 22.5) return 'eastern';
  if (deg < 67.5) return 'southeastern';
  if (deg < 112.5) return 'southern';
  if (deg < 157.5) return 'southwestern';
  if (deg < 202.5) return 'western';
  if (deg < 247.5) return 'northwestern';
  if (deg < 292.5) return 'northern';
  return 'northeastern';
}

function addRumorToVillager(
  state: SimState,
  villager: VillagerEntity,
  rumor: RumorEntry,
): boolean {
  ensureVillagerSocialArrays(villager);
  for (let i = 0; i < villager.rumors.length; i++) {
    if (villager.rumors[i].id === rumor.id) return false;
  }
  if (villager.rumors.length >= MAX_VILLAGER_RUMORS) {
    // Evict oldest / already-shared rumor first
    let evictIdx = 0;
    for (let i = 1; i < villager.rumors.length; i++) {
      const a = villager.rumors[i];
      const b = villager.rumors[evictIdx];
      if ((a.sharedWithPlayer && !b.sharedWithPlayer) || a.expiresDay < b.expiresDay) {
        evictIdx = i;
      }
    }
    villager.rumors.splice(evictIdx, 1);
  }
  villager.rumors.push(rumor);
  state.uiRevision++;
  return true;
}

/**
 * Lets a villager organically notice nearby undiscovered Cave Mouths, Glowcap hollows,
 * scenic waterfalls, wild fox dens, ash blooms, or shrines and store a RumorEntry.
 */
export function discoverOrganicRumorForVillager(
  state: SimState,
  content: ContentRegistries,
  v: VillagerEntity,
): RumorEntry | null {
  ensureVillagerSocialArrays(v);
  const expiresDay = state.day + 4;

  // 1. Undiscovered hillside Cave Mouths
  for (let i = 0; i < state.world.portals.length; i++) {
    const p = state.world.portals[i];
    if (p.discovered) continue;
    const dist = Math.hypot(p.surfaceTx + 0.5 - v.x, p.surfaceTy + 0.5 - v.y);
    const noticeRadius = v.traits.includes('curious') || v.traits.includes('witchy') ? 22 : 16;
    if (v.layer === 0 && dist <= noticeRadius) {
      const dir = compassDirectionFromCenter(state, p.surfaceTx, p.surfaceTy);
      const rumor: RumorEntry = {
        id: `rumor_portal_${p.id}`,
        kind: 'undiscovered_portal',
        text: `${v.name} spotted whispers of an untouched Cave Mouth (${p.name}) along the ${dir} ridge!`,
        tx: p.surfaceTx,
        ty: p.surfaceTy,
        layer: 0,
        originVillagerId: v.id,
        hops: 0,
        expiresDay,
        sharedWithPlayer: false,
      };
      if (addRumorToVillager(state, v, rumor)) {
        recordVillagerMemory(state, v, {
          kind: 'discovered_spot',
          summary: `Spotted the hidden entrance to ${p.name}`,
          tx: p.surfaceTx,
          ty: p.surfaceTy,
          layer: 0,
          day: state.day,
          valence: 10,
        });
        return rumor;
      }
    }
  }

  // 2. Scenic Waterfalls
  if (v.layer === 0) {
    for (let i = 0; i < state.world.waterfalls.length; i++) {
      const wf = state.world.waterfalls[i];
      if (Math.hypot(wf.tx + 0.5 - v.x, wf.ty + 0.5 - v.y) <= 14) {
        const dir = compassDirectionFromCenter(state, wf.tx, wf.ty);
        const rumor: RumorEntry = {
          id: `rumor_waterfall_${wf.tx}_${wf.ty}`,
          kind: 'scenic_waterfall',
          text: `${v.name} heard a roaring autumn waterfall shimmering in the ${dir} hills.`,
          tx: wf.tx,
          ty: wf.ty,
          layer: 0,
          originVillagerId: v.id,
          hops: 0,
          expiresDay,
          sharedWithPlayer: false,
        };
        if (addRumorToVillager(state, v, rumor)) return rumor;
      }
    }
  }

  // 3. Glowcap Hollows (subterranean clusters or deep caves)
  if (v.layer === 1 || state.discoveredPortalsCount > 0) {
    for (const obs of state.obstacles.values()) {
      if (obs.layer !== 1 || obs.kind !== 'glowcap_cluster') continue;
      const dist =
        v.layer === 1
          ? Math.hypot(obs.tx + 0.5 - v.x, obs.ty + 0.5 - v.y)
          : state.world.portals.some(
                (p) =>
                  p.discovered &&
                  Math.hypot(p.surfaceExitTx + 0.5 - v.x, p.surfaceExitTy + 0.5 - v.y) <= 8,
              )
            ? 8
            : Infinity;
      if (dist <= 14) {
        const dir = compassDirectionFromCenter(state, obs.tx, obs.ty);
        const rumor: RumorEntry = {
          id: `rumor_glowcap_${obs.tx}_${obs.ty}`,
          kind: 'glowcap_hollow',
          text: `${v.name} saw a luminous Glowcap Shroom hollow glowing beneath the ${dir} cavern vaults!`,
          tx: obs.tx,
          ty: obs.ty,
          layer: 1,
          originVillagerId: v.id,
          hops: 0,
          expiresDay,
          sharedWithPlayer: false,
        };
        if (addRumorToVillager(state, v, rumor)) return rumor;
      }
    }
  }

  // 4. Wild Fox Den sighting
  if (v.layer === 0) {
    for (const wl of state.wildlife.values()) {
      if (wl.kind !== 'wild_fox' || wl.layer !== 0) continue;
      if (Math.hypot(wl.x - v.x, wl.y - v.y) <= 12) {
        const fx = Math.floor(wl.homeX);
        const fy = Math.floor(wl.homeY);
        const dir = compassDirectionFromCenter(state, fx, fy);
        const rumor: RumorEntry = {
          id: `rumor_fox_${wl.herdId}`,
          kind: 'fox_den',
          text: `${v.name} glimpsed an Autumn Red Fox nesting near the ${dir} woods!`,
          tx: fx,
          ty: fy,
          layer: 0,
          originVillagerId: v.id,
          hops: 0,
          expiresDay,
          sharedWithPlayer: false,
        };
        if (addRumorToVillager(state, v, rumor)) return rumor;
      }
    }
  }

  // 5. Ash-Enriched Soil Bloom
  if (v.layer === 0) {
    const chem = state.chemistry ?? state.world.chemistry;
    const vtx = Math.max(0, Math.min(chem.width - 1, Math.floor(v.x)));
    const vty = Math.max(0, Math.min(chem.height - 1, Math.floor(v.y)));
    const r = 6;
    for (let dy = -r; dy <= r; dy += 2) {
      for (let dx = -r; dx <= r; dx += 2) {
        const nx = vtx + dx;
        const ny = vty + dy;
        if (!state.world.inBounds(nx, ny)) continue;
        const idx = state.world.tileIndex(nx, ny);
        if (chem.ash[idx] >= 0.35) {
          const dir = compassDirectionFromCenter(state, nx, ny);
          const rumor: RumorEntry = {
            id: `rumor_ash_${Math.floor(nx / 4)}_${Math.floor(ny / 4)}`,
            kind: 'ash_bloom',
            text: `${v.name} noticed rich ash-enriched soil blooming with ember wildflowers to the ${dir}!`,
            tx: nx,
            ty: ny,
            layer: 0,
            originVillagerId: v.id,
            hops: 0,
            expiresDay,
            sharedWithPlayer: false,
          };
          if (addRumorToVillager(state, v, rumor)) return rumor;
        }
      }
    }
  }

  // 6. Uncleansed Shrine whisper
  for (const sh of state.shrines.values()) {
    if (sh.cleansed || sh.layer !== v.layer) continue;
    if (Math.hypot(sh.tx + 0.5 - v.x, sh.ty + 0.5 - v.y) <= 18) {
      const def = content.shrines.tryGet(sh.shrineId);
      const dir = compassDirectionFromCenter(state, sh.tx, sh.ty);
      const rumor: RumorEntry = {
        id: `rumor_shrine_${sh.shrineId}`,
        kind: 'shrine_whisper',
        text: `${v.name} heard warm lantern chimes drifting from ${def?.label ?? sh.shrineId} to the ${dir}.`,
        tx: sh.tx,
        ty: sh.ty,
        layer: sh.layer,
        originVillagerId: v.id,
        hops: 0,
        expiresDay,
        sharedWithPlayer: false,
      };
      if (addRumorToVillager(state, v, rumor)) return rumor;
    }
  }

  return null;
}

/**
 * Propagates up to 1 unknown rumor between two socializing villagers along the social graph.
 */
export function propagateRumorsBetweenVillagers(
  state: SimState,
  bus: SimulationEventBus,
  a: VillagerEntity,
  b: VillagerEntity,
): boolean {
  ensureVillagerSocialArrays(a);
  ensureVillagerSocialArrays(b);

  const tryPass = (from: VillagerEntity, to: VillagerEntity): boolean => {
    for (let i = from.rumors.length - 1; i >= 0; i--) {
      const r = from.rumors[i];
      if (r.hops >= MAX_RUMOR_HOPS || r.expiresDay < state.day) continue;
      if (to.rumors.some((existing) => existing.id === r.id)) continue;

      const relayed: RumorEntry = {
        id: r.id,
        kind: r.kind,
        text: r.text,
        tx: r.tx,
        ty: r.ty,
        layer: r.layer,
        originVillagerId: r.originVillagerId,
        hops: r.hops + 1,
        expiresDay: r.expiresDay,
        sharedWithPlayer: false,
      };
      if (addRumorToVillager(state, to, relayed)) {
        bus.emit('villager:rumorShared', {
          fromId: from.id,
          toId: to.id,
          rumorId: relayed.id,
          kind: relayed.kind,
          tx: relayed.tx,
          ty: relayed.ty,
          layer: relayed.layer,
        });
        return true;
      }
    }
    return false;
  };

  const passedAB = tryPass(a, b);
  const passedBA = tryPass(b, a);
  return passedAB || passedBA;
}

/**
 * Teaches a rumor stored on a villager to the player (`state.discoveredRumors` -> Minimap pin),
 * emitting `'villager:rumorShared'` and `'notice:feedback'`.
 */
export function learnRumorFromVillager(
  state: SimState,
  bus: SimulationEventBus,
  villagerId: EntityId,
  rumorId?: string,
): CommandResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  const v = state.villagers.get(villagerId);
  if (!v) {
    return { ok: false, reason: 'not_found' };
  }
  ensureVillagerSocialArrays(v);
  if (v.rumors.length === 0) {
    return { ok: false, reason: 'no_rumor_available' };
  }

  let picked: RumorEntry | undefined;
  if (rumorId !== undefined) {
    picked = v.rumors.find((r) => r.id === rumorId);
  } else {
    for (let i = v.rumors.length - 1; i >= 0; i--) {
      if (!v.rumors[i].sharedWithPlayer) {
        picked = v.rumors[i];
        break;
      }
    }
    picked ??= v.rumors[v.rumors.length - 1];
  }

  if (!picked) {
    return { ok: false, reason: 'no_rumor_available' };
  }

  picked.sharedWithPlayer = true;
  if (!state.discoveredRumors) {
    state.discoveredRumors = [];
  }
  const existingIdx = state.discoveredRumors.findIndex((r) => r.id === picked.id);
  const copy: RumorEntry = { ...picked, sharedWithPlayer: true };
  if (existingIdx >= 0) {
    state.discoveredRumors[existingIdx] = copy;
  } else {
    state.discoveredRumors.push(copy);
    while (state.discoveredRumors.length > MAX_DISCOVERED_RUMORS) {
      state.discoveredRumors.shift();
    }
  }

  state.uiRevision++;
  bus.emit('villager:rumorShared', {
    fromId: v.id,
    toId: 0,
    rumorId: picked.id,
    kind: picked.kind,
    tx: picked.tx,
    ty: picked.ty,
    layer: picked.layer,
  });
  bus.emit('notice:feedback', {
    code: 'rumor_learned',
    severity: 'good',
    param: picked.text,
  });
  return { ok: true, reason: 'ok', entityId: v.id };
}

/**
 * Syncs a Rev 5 `VillagerWish` into the legacy `CozyFavor` shape so all existing
 * UI/sim callers remain 100% compatible while Rev 5 UI reads `activeWish.objectiveText`.
 */
export function syncFavorFromWish(wish: VillagerWish): CozyFavor {
  const favorKind: CozyFavor['kind'] =
    wish.kind === 'gift_item'
      ? 'gift_item'
      : wish.kind === 'harvest_crop'
        ? 'harvest_crop'
        : 'place_building';

  return {
    id: wish.id,
    kind: favorKind,
    targetId: wish.targetId,
    requiredCount: wish.requiredCount,
    progress: wish.progress,
    rewardEmbers: wish.rewardEmbers,
    rewardFriendship: wish.rewardFriendship,
  };
}

function findReclaimedTileInBiome(
  state: SimState,
  biomeId: BiomeId,
): { tx: number; ty: number } | null {
  const grid = state.world.grid;
  for (let ty = 4; ty < grid.height - 4; ty += 2) {
    for (let tx = 4; tx < grid.width - 4; tx += 2) {
      const idx = state.world.tileIndex(tx, ty);
      if (grid.islandMiasma[idx] >= 0.35) continue;
      if (BIOME_INDEX_TO_ID[grid.biomeIndex[idx]] === biomeId && state.world.isWalkableTerrain(tx, ty)) {
        return { tx, ty };
      }
    }
  }
  return null;
}

function hasFreshwaterWithin(
  state: SimState,
  cx: number,
  cy: number,
  radius: number,
): boolean {
  const grid = state.world.grid;
  const r = Math.ceil(radius);
  const rSq = radius * radius;
  const minX = Math.max(0, Math.floor(cx) - r);
  const maxX = Math.min(grid.width - 1, Math.ceil(cx) + r);
  const minY = Math.max(0, Math.floor(cy) - r);
  const maxY = Math.min(grid.height - 1, Math.ceil(cy) + r);
  for (let ty = minY; ty <= maxY; ty++) {
    for (let tx = minX; tx <= maxX; tx++) {
      if ((tx - cx) ** 2 + (ty - cy) ** 2 > rSq) continue;
      const idx = state.world.tileIndex(tx, ty);
      const t = grid.terrainId[idx];
      if (
        t === TerrainId.FRESHWATER_POND ||
        t === TerrainId.FRESHWATER_STREAM ||
        grid.waterDepth[idx] > 0.05
      ) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Generates a meaningful, world-grounded Rev 5.0 Villager Wish that ALWAYS carries
 * explicit human-readable `title` and `objectiveText` (permanently fixing QA BUG-2).
 */
export function generateVillagerWish(
  state: SimState,
  content: ContentRegistries,
  villager: VillagerEntity,
): VillagerWish {
  const candidates: VillagerWish[] = [];
  const suffix = `${villager.id}_${state.day}_${state.tick}`;

  // 1. Landmark-grounded wish (Waterfall Overlook Bench or Cave Portal Lantern)
  if (state.world.waterfalls.length > 0) {
    const wf = state.world.waterfalls[villager.id % state.world.waterfalls.length];
    const benchUnlocked = content.buildings.get('autumn_bench').unlockTier <= state.reclamationTier;
    const propId: BuildingId = benchUnlocked ? 'autumn_bench' : 'wind_chime_post';
    const propLabel = content.buildings.get(propId).label;
    candidates.push({
      id: `wish_landmark_${suffix}`,
      kind: 'place_near_landmark',
      title: 'Waterfall Overlook',
      objectiveText: `Place 1 ${propLabel} within 6 tiles of the roaring waterfall`,
      targetId: propId,
      targetTx: wf.tx,
      targetTy: wf.ty,
      targetRadius: 6,
      requiredCount: 1,
      progress: 0,
      rewardEmbers: 26,
      rewardFriendship: 30,
    });
  } else {
    const discPortal = state.world.portals.find((p) => p.discovered);
    if (discPortal) {
      candidates.push({
        id: `wish_portal_${suffix}`,
        kind: 'place_near_landmark',
        title: 'Lanterns by the Cavern',
        objectiveText: `Place 1 Jack-o'-Lantern Post within 6 tiles of ${discPortal.name}`,
        targetId: 'pumpkin_lamp',
        targetTx: discPortal.surfaceExitTx,
        targetTy: discPortal.surfaceExitTy,
        targetRadius: 6,
        requiredCount: 1,
        progress: 0,
        rewardEmbers: 24,
        rewardFriendship: 30,
      });
    }
  }

  // 2. Biome-grounded Wind Chime / Birdhouse wish
  const preferredBiomes: readonly BiomeId[] = [
    'cinder_orchard',
    'pumpkin_patch_hollow',
    'whispering_pine_woods',
    'misty_saltmarsh',
  ];
  for (const bId of preferredBiomes) {
    const spot = findReclaimedTileInBiome(state, bId);
    if (!spot) continue;
    const bDef = content.biomes.get(bId);
    const propId: BuildingId =
      bId === 'cinder_orchard' || bId === 'whispering_pine_woods'
        ? 'wind_chime_post'
        : 'autumn_birdhouse';
    const propLabel = content.buildings.get(propId).label;
    candidates.push({
      id: `wish_biome_${bId}_${suffix}`,
      kind: 'place_in_biome',
      title: propId === 'wind_chime_post' ? 'Breezy Orchard Chimes' : 'Songbird Sanctuary',
      objectiveText: `Build 1 ${propLabel} in ${bDef.label}`,
      targetId: propId,
      targetTx: spot.tx,
      targetTy: spot.ty,
      targetRadius: 10,
      requiredCount: 1,
      progress: 0,
      rewardEmbers: 24,
      rewardFriendship: 30,
    });
    break;
  }

  // 3. Sandbox Terraforming wish near the villager's cottage/cabin
  const homeBld = villager.homeId !== null ? state.buildings.get(villager.homeId) : undefined;
  const anchorTx = homeBld && !homeBld.ruined ? homeBld.tx : state.world.porchCoord.tx;
  const anchorTy = homeBld && !homeBld.ruined ? homeBld.ty : state.world.porchCoord.ty;
  const homePlaceLabel = homeBld && !homeBld.ruined ? `${villager.name}'s cottage` : 'the Cabin glade';
  if (!hasFreshwaterWithin(state, anchorTx, anchorTy, 7)) {
    candidates.push({
      id: `wish_pond_${suffix}`,
      kind: 'terraform_landscape',
      title: 'Cozy Glade Pond',
      objectiveText: `Sculpt a pond or stream within 7 tiles of ${homePlaceLabel}`,
      targetId: 'sculpt_water',
      targetTx: anchorTx,
      targetTy: anchorTy,
      targetRadius: 7,
      requiredCount: 1,
      progress: 0,
      rewardEmbers: 28,
      rewardFriendship: 30,
    });
  } else {
    candidates.push({
      id: `wish_grove_${suffix}`,
      kind: 'terraform_landscape',
      title: 'Living Autumn Grove',
      objectiveText: `Plant a living grove within 7 tiles of ${homePlaceLabel}`,
      targetId: 'plant_grove',
      targetTx: anchorTx,
      targetTy: anchorTy,
      targetRadius: 7,
      requiredCount: 1,
      progress: 0,
      rewardEmbers: 24,
      rewardFriendship: 30,
    });
  }

  // 4. Cozy town prop wish (Hearth Bonfire, Wind Chimes, Birdhouse, Wishing Lantern Arch)
  const propOptions: BuildingId[] = ['hearth_bonfire', 'wind_chime_post', 'autumn_birdhouse'];
  if (state.reclamationTier >= 1) {
    propOptions.push('wishing_lantern_arch', 'autumn_bench');
  }
  const chosenProp = state.rngSim.pick(propOptions);
  const chosenPropDef = content.buildings.get(chosenProp);
  candidates.push({
    id: `wish_build_${chosenProp}_${suffix}`,
    kind: 'place_building',
    title: chosenProp === 'hearth_bonfire' ? 'Twilight Bonfire Ring' : `${chosenPropDef.shortLabel} for Town`,
    objectiveText: `Build 1 ${chosenPropDef.label} in town`,
    targetId: chosenProp,
    requiredCount: 1,
    progress: 0,
    rewardEmbers: 22,
    rewardFriendship: 30,
  });

  // 5. Personal favorite gift wish
  const favDef = content.resources.tryGet(villager.favoriteGift);
  if (favDef) {
    candidates.push({
      id: `wish_gift_${villager.favoriteGift}_${suffix}`,
      kind: 'gift_item',
      title: `Craving ${favDef.shortLabel}`,
      objectiveText: `Gift ${villager.name} 1 ${favDef.label}`,
      targetId: villager.favoriteGift,
      requiredCount: 1,
      progress: 0,
      rewardEmbers: 22,
      rewardFriendship: 30,
    });
  }

  // 6. Harvest crop wish
  const harvestCrops: CropId[] =
    state.discoveredPortalsCount > 0
      ? ['cinder_pumpkin', 'wisp_berry', 'glowcap_mushroom']
      : ['cinder_pumpkin', 'wisp_berry', 'bone_turnip'];
  const cropId = state.rngSim.pick(harvestCrops);
  const cropDef = content.crops.get(cropId);
  candidates.push({
    id: `wish_harvest_${cropId}_${suffix}`,
    kind: 'harvest_crop',
    title: `Fresh ${cropDef.label}s`,
    objectiveText: `Harvest 2 ${cropDef.label}s from the garden`,
    targetId: cropId,
    requiredCount: 2,
    progress: 0,
    rewardEmbers: 20,
    rewardFriendship: 30,
  });

  return state.rngSim.pick(candidates);
}

/**
 * Evaluates spatial, biome, terraforming, and prop completion for all active Villager Wishes
 * and keeps legacy `activeFavor` progress synchronized cleanly.
 */
export function checkVillagerWishes(
  state: SimState,
  _content: ContentRegistries,
  bus: SimulationEventBus,
): void {
  if (state.phase === 'dawn_summary') return;

  for (const v of state.villagers.values()) {
    const wish = v.activeWish;
    if (!wish) continue;

    // Sync any progress incremented externally through legacy activeFavor
    if (v.activeFavor && v.activeFavor.id === wish.id && v.activeFavor.progress > wish.progress) {
      wish.progress = Math.min(wish.requiredCount, v.activeFavor.progress);
    }

    const wasDone = wish.progress >= wish.requiredCount;
    if (!wasDone) {
      if (wish.kind === 'place_near_landmark' && wish.targetTx !== undefined && wish.targetTy !== undefined) {
        const rad = wish.targetRadius ?? 6;
        const rSq = rad * rad;
        for (const b of state.buildings.values()) {
          if (b.ruined || b.defId !== wish.targetId) continue;
          const bx = b.tx + b.width * 0.5;
          const by = b.ty + b.height * 0.5;
          if ((bx - wish.targetTx) ** 2 + (by - wish.targetTy) ** 2 <= rSq) {
            wish.progress = wish.requiredCount;
            break;
          }
        }
      } else if (wish.kind === 'place_in_biome' && wish.targetTx !== undefined && wish.targetTy !== undefined) {
        const targetIdx = state.world.inBounds(wish.targetTx, wish.targetTy)
          ? state.world.tileIndex(wish.targetTx, wish.targetTy)
          : -1;
        const targetBiomeIdx = targetIdx >= 0 ? state.world.grid.biomeIndex[targetIdx] : -1;
        for (const b of state.buildings.values()) {
          if (b.ruined || b.layer !== 0 || b.defId !== wish.targetId) continue;
          const bIdx = state.world.tileIndex(b.tx, b.ty);
          if (
            (targetBiomeIdx >= 0 && state.world.grid.biomeIndex[bIdx] === targetBiomeIdx) ||
            Math.hypot(b.tx - wish.targetTx, b.ty - wish.targetTy) <= (wish.targetRadius ?? 10)
          ) {
            wish.progress = wish.requiredCount;
            break;
          }
        }
      } else if (wish.kind === 'terraform_landscape' && wish.targetTx !== undefined && wish.targetTy !== undefined) {
        const rad = wish.targetRadius ?? 7;
        if (wish.targetId === 'sculpt_water') {
          if (hasFreshwaterWithin(state, wish.targetTx, wish.targetTy, rad)) {
            wish.progress = wish.requiredCount;
          }
        } else if (wish.targetId === 'plant_grove') {
          const rSq = rad * rad;
          for (const bloom of state.floraBlooms) {
            if (bloom.layer === 0 && (bloom.tx - wish.targetTx) ** 2 + (bloom.ty - wish.targetTy) ** 2 <= rSq) {
              wish.progress = wish.requiredCount;
              break;
            }
          }
          if (wish.progress < wish.requiredCount) {
            for (const obs of state.obstacles.values()) {
              if (
                obs.layer === 0 &&
                (obs.kind === 'autumn_maple' || obs.kind === 'pine_tree') &&
                (obs.tx - wish.targetTx) ** 2 + (obs.ty - wish.targetTy) ** 2 <= rSq
              ) {
                wish.progress = wish.requiredCount;
                break;
              }
            }
          }
        }
      } else if (wish.kind === 'place_building') {
        let count = 0;
        for (const b of state.buildings.values()) {
          if (!b.ruined && b.defId === wish.targetId) count++;
        }
        if (count >= wish.requiredCount) {
          wish.progress = wish.requiredCount;
        }
      }
    }

    if (v.activeFavor && v.activeFavor.id === wish.id) {
      v.activeFavor.progress = wish.progress;
    }

    if (!wasDone && wish.progress >= wish.requiredCount) {
      state.uiRevision++;
      bus.emit('notice:feedback', {
        code: 'wish_fulfilled',
        severity: 'good',
        param: `${v.name}: ${wish.title}`,
      });
    }
  }
}

function isNearFloraBloom(state: SimState, wx: number, wy: number, radius: number): boolean {
  const rSq = radius * radius;
  for (let i = 0; i < state.floraBlooms.length; i++) {
    const fl = state.floraBlooms[i];
    if (fl.layer !== 0) continue;
    const dx = fl.tx + 0.5 - wx;
    const dy = fl.ty + 0.5 - wy;
    if (dx * dx + dy * dy <= rSq) return true;
  }
  return false;
}

function isOnOrNearFrozenIce(state: SimState, tx: number, ty: number): boolean {
  const chem = state.chemistry ?? state.world.chemistry;
  if (chem.frozenTileCount <= 0) return false;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const nx = tx + dx;
      const ny = ty + dy;
      if (!state.world.inBounds(nx, ny)) continue;
      if ((chem.iceMask[state.world.tileIndex(nx, ny)] & TILE_FLAG_FROZEN_ICE) !== 0) {
        return true;
      }
    }
  }
  return false;
}

function hasNearbyWindChime(
  state: SimState,
  spatialHash: SpatialHashGrid,
  wx: number,
  wy: number,
): boolean {
  if (spatialHash.count > 0) {
    const n = spatialHash.queryByTrait(
      wx,
      wy,
      7.5,
      TRAIT_WIND_CHIME,
      SOCIAL_QUERY_BUF,
      0,
      AGENT_FLAG_BUILDING,
    );
    if (n > 0) return true;
  }
  for (const b of state.buildings.values()) {
    if (b.ruined || b.layer !== 0 || b.defId !== 'wind_chime_post') continue;
    const dx = b.tx + 0.5 - wx;
    const dy = b.ty + 0.5 - wy;
    if (dx * dx + dy * dy <= 56.25) return true;
  }
  return false;
}

/**
 * 1 Hz Rev 5.0 Social Memory, 16-Moodlet Evaluator, Rumor Discovery & Propagation, and Wish Check.
 */
export function stepSocialMemory1Hz(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  spatialHash: SpatialHashGrid,
): void {
  if (state.phase === 'dawn_summary') return;

  const grid = state.world.grid;
  const chem = state.chemistry ?? state.world.chemistry;
  const weather = state.weather.current;
  const activeEvent = state.activeEvent;

  for (const v of state.villagers.values()) {
    ensureVillagerSocialArrays(v);
    syncExternalLegacyScalarsToNeeds(v);

    // 1. Prune expired moodlets & rumors
    let moodletPruned = false;
    for (let i = v.moodlets.length - 1; i >= 0; i--) {
      if (v.moodlets[i].expiresTick <= state.tick) {
        v.moodlets.splice(i, 1);
        moodletPruned = true;
      }
    }
    if (moodletPruned) {
      state.cozinessDirty = true;
      state.uiRevision++;
    }
    for (let i = v.rumors.length - 1; i >= 0; i--) {
      if (v.rumors[i].expiresDay < state.day) {
        v.rumors.splice(i, 1);
      }
    }

    const tx = Math.max(0, Math.min(grid.width - 1, Math.floor(v.x)));
    const ty = Math.max(0, Math.min(grid.height - 1, Math.floor(v.y)));
    const idx = state.world.tileIndex(tx, ty);

    // 2. Live World -> 16 Storybook Moodlets evaluation
    if (v.spookedTimer > 0) {
      grantMoodlet(state, content, bus, v, 'spooked_by_mist', 'fog');
    } else {
      removeMoodlet(state, v, 'spooked_by_mist');
    }

    if (v.layer === 1) {
      // Subterranean moodlets
      removeMoodlet(state, v, 'damp_cloak');
      const cBiome = CAVERN_BIOME_INDEX_TO_ID[state.world.cavern.biomeIndex[idx]];
      if (cBiome === 'thermal_spring') {
        grantMoodlet(state, content, bus, v, 'warm_cavern_spring', 'thermal_spring');
        removeMoodlet(state, v, 'chilly_draft');
      }
    } else {
      const heat = chem.heat[idx];
      const aroma = chem.aroma[idx];
      const sound = chem.sound[idx];
      const frost = chem.frost[idx];
      const ash = chem.ash[idx];
      const wetness = grid.wetness[idx];

      // Warmth & Hearthside (instantly dries Damp Cloak & warms Chilly Draft!)
      const warmNearHearth =
        heat >= 0.32 ||
        (v.currentAction === 'warm_by_hearth' && heat >= 0.15) ||
        (v.indoors && state.cabinWarmth >= 65);
      if (warmNearHearth) {
        grantMoodlet(state, content, bus, v, 'toasty_hearthside', 'hearth');
        removeMoodlet(state, v, 'damp_cloak');
        removeMoodlet(state, v, 'chilly_draft');
      }

      // Damp Cloak outdoors in heavy rain / soaked ground
      if (
        !v.indoors &&
        !v.shelteredInCave &&
        heat < 0.25 &&
        (wetness > 0.75 || state.weather.rainIntensity >= 0.65)
      ) {
        grantMoodlet(state, content, bus, v, 'damp_cloak', 'rain');
      } else if (v.indoors || v.shelteredInCave || heat >= 0.25) {
        removeMoodlet(state, v, 'damp_cloak');
      }

      // Chilly Draft in cold frost without heat or Frostward Tea
      if (
        !v.indoors &&
        !v.shelteredInCave &&
        heat < 0.25 &&
        state.buffs.frostwardDaysLeft <= 0 &&
        v.needs.warmth < 35 &&
        (weather === 'moonlit_frost' || frost >= 0.35)
      ) {
        grantMoodlet(state, content, bus, v, 'chilly_draft', 'frost');
      } else if (v.needs.warmth >= 55 || state.buffs.frostwardDaysLeft > 0) {
        removeMoodlet(state, v, 'chilly_draft');
      }

      // Downwind Fresh Cider Aroma (Bakery / Bonfire / Offerings)
      if (aroma >= 0.25 || (v.currentAction === 'eat_cider_meal' && aroma >= 0.1)) {
        grantMoodlet(state, content, bus, v, 'fresh_cider_aroma', 'aroma');
      }

      // Singing Wind Chimes (also gently soothes spooked villagers!)
      if (hasNearbyWindChime(state, spatialHash, v.x, v.y) && (sound >= 0.15 || state.weather.windSpeed >= 0.12)) {
        grantMoodlet(state, content, bus, v, 'singing_wind_chimes', 'wind_chime');
        if (v.spookedTimer > 0) {
          v.spookedTimer = Math.max(0, v.spookedTimer - 5);
          if (v.spookedTimer === 0) removeMoodlet(state, v, 'spooked_by_mist');
        }
      }

      // Skated the Frozen Brook
      if (
        !v.indoors &&
        isOnOrNearFrozenIce(state, tx, ty) &&
        (v.currentAction === 'stroll_frozen_river' ||
          (chem.iceMask[idx] & TILE_FLAG_FROZEN_ICE) !== 0)
      ) {
        grantMoodlet(state, content, bus, v, 'skated_frozen_brook', 'ice');
      }

      // Wildflower / Ash-Bloom Stroll
      if (!v.indoors && (ash >= 0.25 || isNearFloraBloom(state, v.x, v.y, 4.5))) {
        grantMoodlet(state, content, bus, v, 'alluvial_bloom_stroll', 'bloom');
      }

      // Watched Deer at Waterfall & Befriended a Wild Fox
      if (!v.indoors) {
        let sawWaterfall = false;
        for (let i = 0; i < state.world.waterfalls.length; i++) {
          const wf = state.world.waterfalls[i];
          if ((wf.tx + 0.5 - v.x) ** 2 + (wf.ty + 0.5 - v.y) ** 2 <= 42) {
            sawWaterfall = true;
            break;
          }
        }
        if (sawWaterfall) {
          grantMoodlet(state, content, bus, v, 'watched_deer_waterfall', 'waterfall');
        }

        const inspectWildlife = (wlId: EntityId): void => {
          const wl = state.wildlife.get(wlId);
          if (!wl || wl.layer !== 0) return;
          const dSq = (wl.x - v.x) ** 2 + (wl.y - v.y) ** 2;
          if (dSq > 36) return;
          if (wl.kind === 'autumn_deer') {
            grantMoodlet(state, content, bus, v, 'watched_deer_waterfall', 'deer');
          } else if (
            wl.kind === 'wild_fox' &&
            (wl.tameLevel >= 1 || wl.curledByFire || (state.wildlifeTrust?.wild_fox ?? 0) >= 40)
          ) {
            grantMoodlet(state, content, bus, v, 'befriended_wild_fox', 'fox');
          }
        };

        if (spatialHash.count > 0) {
          const wn = spatialHash.queryRadius(v.x, v.y, 6, AGENT_FLAG_WILDLIFE, WILDLIFE_QUERY_BUF, 0);
          for (let i = 0; i < wn; i++) inspectWildlife(WILDLIFE_QUERY_BUF[i]);
        } else {
          for (const wl of state.wildlife.values()) inspectWildlife(wl.id);
        }
      }
    }

    // Active Spontaneous Event moodlets
    if (activeEvent) {
      const evDef = content.emergentEvents.tryGet(activeEvent.id);
      const nearFocus =
        v.layer === 0 && (v.x - activeEvent.focusX) ** 2 + (v.y - activeEvent.focusY) ** 2 <= 121;
      if (activeEvent.id === 'bonfire_music_night' && !v.indoors && nearFocus) {
        grantMoodlet(state, content, bus, v, 'bonfire_melody', activeEvent.id);
        recordVillagerMemory(state, v, {
          kind: 'shared_bonfire',
          summary: 'Sang autumn melodies around the Hearth Bonfire',
          tx: Math.floor(activeEvent.focusX),
          ty: Math.floor(activeEvent.focusY),
          layer: 0,
          day: state.day,
          valence: 12,
        });
      } else if (
        activeEvent.id === 'storm_hearth_huddle' &&
        (v.indoors || v.shelteredInCave || nearFocus)
      ) {
        grantMoodlet(state, content, bus, v, 'braved_storm_together', activeEvent.id);
      } else if (evDef?.moodletId && !v.indoors && nearFocus) {
        grantMoodlet(state, content, bus, v, evDef.moodletId, activeEvent.id);
      }
    }

    // Braved the Storm Together (even outside the event when sheltering alongside a neighbor)
    if (weather === 'thunderstorm' && (v.indoors || v.shelteredInCave)) {
      for (const other of state.villagers.values()) {
        if (other.id === v.id) continue;
        const together =
          (v.shelteredInCave && other.shelteredInCave) ||
          (v.indoors && other.indoors && v.homeId === other.homeId);
        if (together) {
          grantMoodlet(state, content, bus, v, 'braved_storm_together', 'storm_shelter');
          recordVillagerMemory(state, v, {
            kind: 'storm_huddle',
            partnerId: other.id,
            summary: `Braved an autumn thunderstorm with ${other.name}`,
            tx,
            ty,
            layer: v.layer,
            day: state.day,
            valence: 10,
          });
          break;
        }
      }
    }

    // 3. Organic Rumor Discovery (lightweight staggered check per villager)
    if ((state.tick / 60 + v.id) % 3 === 0 || v.rumors.length === 0) {
      discoverOrganicRumorForVillager(state, content, v);
    }
  }

  // 4. Rumor propagation between nearby socializing or sheltered villagers
  if (state.villagers.size >= 2) {
    const rumorChance = activeEvent?.id === 'storm_hearth_huddle' ? 0.6 : 0.25;
    for (const a of state.villagers.values()) {
      if (a.rumors.length === 0) continue;

      if (a.indoors || a.shelteredInCave) {
        for (const b of state.villagers.values()) {
          if (b.id <= a.id) continue;
          const sameShelter =
            (a.shelteredInCave && b.shelteredInCave) ||
            (a.indoors && b.indoors && a.homeId === b.homeId);
          if (sameShelter && state.rngSim.chance(rumorChance)) {
            propagateRumorsBetweenVillagers(state, bus, a, b);
          }
        }
        continue;
      }

      if (spatialHash.count > 0) {
        const n = spatialHash.queryRadius(a.x, a.y, 4.5, AGENT_FLAG_VILLAGER, SOCIAL_QUERY_BUF, a.layer);
        for (let i = 0; i < n; i++) {
          const b = state.villagers.get(SOCIAL_QUERY_BUF[i]);
          if (b && b.id > a.id && !b.indoors && state.rngSim.chance(rumorChance)) {
            propagateRumorsBetweenVillagers(state, bus, a, b);
          }
        }
      } else {
        for (const b of state.villagers.values()) {
          if (b.id <= a.id || b.indoors || b.layer !== a.layer) continue;
          if ((b.x - a.x) ** 2 + (b.y - a.y) ** 2 <= 20.25 && state.rngSim.chance(rumorChance)) {
            propagateRumorsBetweenVillagers(state, bus, a, b);
          }
        }
      }
    }
  }

  // 5. Evaluate live world-aware Villager Wishes
  checkVillagerWishes(state, content, bus);
}

/** Alias exported for smooth Wave 2/3 interop. */
export const stepSocialMemory = stepSocialMemory1Hz;
