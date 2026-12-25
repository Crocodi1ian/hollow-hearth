import type { ContentRegistries } from '../../content/registry.ts';
import type { SimulationEventBus } from '../../core/events.ts';
import {
  WILDLIFE_OFFERING_RESOURCES,
  type CommandResult,
  type EntityId,
  type GrovePlantKind,
  type SandboxRules,
  type TerraformToolId,
  type WildlifeOfferingResourceId,
} from '../../core/types.ts';
import {
  DIRTY_NAV,
  DIRTY_TERRAIN,
  MOVE_COST_IMPASSABLE,
  MOVE_COST_NORMAL,
  MOVE_COST_SHALLOW_FORD,
  TerrainId,
  TILE_FLAG_PATH,
  type TerraformBrushResult,
} from '../../world/types.ts';
import type { SimState } from '../types.ts';
import { canAfford, spendResources } from './economySystem.ts';
import { chunkIndexForTile, getBaseTerrainMoveCost, isFreshwaterTile } from './farmingSystem.ts';

const OUTER_OCEAN_MOAT_MARGIN = 5;
const MAX_ACTIVE_WILDLIFE_OFFERINGS = 16;
const MAX_ELEVATION_METERS = 13.5;
const MIN_INLAND_ELEVATION_METERS = 0.3;

function isProtectedTile(state: SimState, tx: number, ty: number): boolean {
  const grid = state.world.grid;
  const idx = ty * grid.width + tx;
  if (
    grid.buildingAt[idx] !== 0 ||
    grid.shrineAt[idx] !== 0 ||
    grid.cavePortalAt[idx] !== 0
  ) {
    return true;
  }

  // Protect the Cabin Hearth porch & 1-tile perimeter around Cave Portal exits
  const porch = state.world.porchCoord;
  if (Math.abs(tx - porch.tx) <= 1 && Math.abs(ty - porch.ty) <= 1) {
    return true;
  }
  const cabin = state.world.cabinAnchor;
  if (tx >= cabin.tx - 1 && tx <= cabin.tx + 3 && ty >= cabin.ty - 1 && ty <= cabin.ty + 3) {
    return true;
  }
  for (let i = 0; i < state.world.portals.length; i++) {
    const p = state.world.portals[i];
    if (
      (Math.abs(tx - p.surfaceTx) <= 1 && Math.abs(ty - p.surfaceTy) <= 1) ||
      (Math.abs(tx - p.surfaceExitTx) <= 1 && Math.abs(ty - p.surfaceExitTy) <= 1)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Fallback incremental terrain sculpt when running against lightweight mock `IWorldState`
 * fixtures that do not implement `WorldState.applyTerraformBrush`.
 */
function applyFallbackTerraformBrush(
  state: SimState,
  tool: TerraformToolId,
  tx: number,
  ty: number,
): TerraformBrushResult {
  const grid = state.world.grid;
  const { width, height } = grid;
  const radius =
    tool === 'plant_grove'
      ? 1.0
      : tool === 'sculpt_water'
        ? 1.6
        : tool === 'soften_terrace'
          ? 1.8
          : 2.2;
  const rCeil = Math.ceil(radius);
  const rSq = radius * radius;

  let changedTiles = 0;
  let waterChanged = false;
  let minTx = tx;
  let maxTx = tx;
  let minTy = ty;
  let maxTy = ty;

  for (let y = Math.max(OUTER_OCEAN_MOAT_MARGIN, ty - rCeil); y <= Math.min(height - 1 - OUTER_OCEAN_MOAT_MARGIN, ty + rCeil); y++) {
    for (let x = Math.max(OUTER_OCEAN_MOAT_MARGIN, tx - rCeil); x <= Math.min(width - 1 - OUTER_OCEAN_MOAT_MARGIN, tx + rCeil); x++) {
      const dx = x - tx;
      const dy = y - ty;
      const dSq = dx * dx + dy * dy;
      if (dSq > rSq) continue;
      if (isProtectedTile(state, x, y)) continue;

      const idx = y * width + x;
      if (grid.terrainId[idx] <= TerrainId.SHALLOW_WATER) continue;

      const falloff = Math.exp(-dSq / Math.max(0.5, radius * radius * 0.45));
      if (tool === 'raise_hill') {
        grid.elevation[idx] = Math.min(MAX_ELEVATION_METERS, grid.elevation[idx] + 0.4 * falloff);
        changedTiles++;
      } else if (tool === 'lower_basin') {
        grid.elevation[idx] = Math.max(MIN_INLAND_ELEVATION_METERS, grid.elevation[idx] - 0.4 * falloff);
        changedTiles++;
      } else if (tool === 'soften_terrace') {
        let sum = 0;
        let cnt = 0;
        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            const nx = x + ox;
            const ny = y + oy;
            if (state.world.inBounds(nx, ny)) {
              sum += grid.elevation[ny * width + nx];
              cnt++;
            }
          }
        }
        if (cnt > 0) {
          grid.elevation[idx] = grid.elevation[idx] * (1 - 0.65 * falloff) + (sum / cnt) * (0.65 * falloff);
        }
        if (grid.terrainId[idx] === TerrainId.CLIFF_ROCK) {
          grid.terrainId[idx] = TerrainId.BASALT_CRAG;
        }
        grid.slope[idx] = Math.min(grid.slope[idx], 0.28);
        changedTiles++;
      } else if (tool === 'sculpt_water') {
        if (grid.cropAt[idx] !== 0 || grid.obstacleAt[idx] !== 0) continue;
        if (dSq <= 1.25) {
          grid.elevation[idx] = Math.max(MIN_INLAND_ELEVATION_METERS, grid.elevation[idx] - 0.35 * falloff);
          grid.terrainId[idx] = TerrainId.FRESHWATER_POND;
          grid.waterDepth[idx] = Math.max(grid.waterDepth[idx], 0.45);
          grid.moisture[idx] = 1.0;
          grid.wetness[idx] = 1.0;
          waterChanged = true;
          changedTiles++;
        }
      } else if (tool === 'plant_grove') {
        grid.canopyDensity[idx] = Math.min(255, grid.canopyDensity[idx] + Math.round(45 * falloff));
        changedTiles++;
      }

      if (x < minTx) minTx = x;
      if (x > maxTx) maxTx = x;
      if (y < minTy) minTy = y;
      if (y > maxTy) maxTy = y;
    }
  }

  if (changedTiles === 0) {
    return {
      ok: false,
      reason: 'invalid_terrain',
      changedTiles: 0,
      waterChanged: false,
      minTx: tx,
      maxTx: tx,
      minTy: ty,
      maxTy: ty,
    };
  }

  // Recompute local central-difference slopes & walkability in halo
  const sMinX = Math.max(1, minTx - 2);
  const sMaxX = Math.min(width - 2, maxTx + 2);
  const sMinY = Math.max(1, minTy - 2);
  const sMaxY = Math.min(height - 2, maxTy + 2);

  for (let y = sMinY; y <= sMaxY; y++) {
    for (let x = sMinX; x <= sMaxX; x++) {
      const idx = y * width + x;
      const dhx = (grid.elevation[idx + 1] - grid.elevation[idx - 1]) * 0.5;
      const dhy = (grid.elevation[idx + width] - grid.elevation[idx - width]) * 0.5;
      const slope = Math.hypot(dhx, dhy);
      grid.slope[idx] = tool === 'soften_terrace' ? Math.min(slope, 0.28) : slope;

      if (grid.buildingAt[idx] === 0 && grid.obstacleAt[idx] === 0) {
        const nextCost = getBaseTerrainMoveCost(
          grid.terrainId[idx],
          grid.tileFlags[idx],
          grid.waterDepth[idx],
        );
        state.world.updateMoveCostOnLayer(x, y, 0, nextCost);
      }
      state.world.markChunkDirty(x, y, DIRTY_TERRAIN | DIRTY_NAV);
    }
  }

  grid.terrainVersion++;
  if (waterChanged) {
    grid.waterVersion++;
  }

  return {
    ok: true,
    reason: 'ok',
    changedTiles,
    waterChanged,
    minTx,
    maxTx,
    minTy,
    maxTy,
  };
}

/**
 * Tactile zero-failure terraforming brush handler (`TERRAFORM_TILE`).
 * Supports `raise_hill`, `lower_basin`, `soften_terrace`, `sculpt_water`, and `plant_grove`
 * while preserving landmarks, outer ocean moat, and pathfinding invariants.
 */
export function terraformTile(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  tool: TerraformToolId,
  tx: number,
  ty: number,
  groveKind?: GrovePlantKind,
): CommandResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  if (state.activeLayer !== 0) {
    return { ok: false, reason: 'wrong_layer' };
  }
  if (!state.world.inBounds(tx, ty)) {
    return { ok: false, reason: 'out_of_bounds' };
  }

  const toolDef = content.terraformTools.tryGet(tool);
  if (!toolDef) {
    return { ok: false, reason: 'not_found' };
  }

  const grid = state.world.grid;
  const idx = ty * grid.width + tx;

  if (
    tx < OUTER_OCEAN_MOAT_MARGIN ||
    ty < OUTER_OCEAN_MOAT_MARGIN ||
    tx >= grid.width - OUTER_OCEAN_MOAT_MARGIN ||
    ty >= grid.height - OUTER_OCEAN_MOAT_MARGIN
  ) {
    return { ok: false, reason: 'out_of_bounds' };
  }

  if (!state.sandboxRules.creativeFreeBuild && grid.islandMiasma[idx] >= 0.35) {
    return { ok: false, reason: 'in_fog' };
  }

  if (isProtectedTile(state, tx, ty)) {
    return { ok: false, reason: 'protected_landmark' };
  }

  if (!state.sandboxRules.creativeFreeBuild && !canAfford(state.wallet, toolDef.cost)) {
    return { ok: false, reason: 'insufficient_resources' };
  }

  // `plant_grove` sprouts swaying pines, crimson maples, or wildflower meadows directly on dry soil
  if (tool === 'plant_grove') {
    const chosenGrove: GrovePlantKind = groveKind ?? 'autumn_maple';
    if (
      !state.world.isWalkableTerrain(tx, ty) ||
      isFreshwaterTile(state, idx) ||
      grid.waterDepth[idx] > 0.05
    ) {
      return { ok: false, reason: 'invalid_terrain' };
    }
    if (
      grid.buildingAt[idx] !== 0 ||
      grid.obstacleAt[idx] !== 0 ||
      grid.cropAt[idx] !== 0 ||
      grid.shrineAt[idx] !== 0 ||
      grid.cavePortalAt[idx] !== 0 ||
      (grid.tileFlags[idx] & TILE_FLAG_PATH) !== 0
    ) {
      return { ok: false, reason: 'occupied' };
    }

    if (!state.sandboxRules.creativeFreeBuild && !spendResources(state.wallet, toolDef.cost)) {
      return { ok: false, reason: 'insufficient_resources' };
    }

    if (typeof state.world.applyTerraformBrush === 'function') {
      state.world.applyTerraformBrush(tool, tx, ty, chosenGrove);
    }

    let spawnedEntityId: EntityId | undefined;
    if (chosenGrove === 'wildflower') {
      state.floraBlooms.push({
        tx,
        ty,
        layer: 0,
        kind: 'wildflower',
        spawnedTick: state.tick,
      });
      state.chemistry.fertility[idx] = Math.min(1.5, state.chemistry.fertility[idx] + 0.18);
      state.chemistry.chemistryVersion++;
      bus.emit('flora:bloomed', { tx, ty, layer: 0, kind: 'wildflower' });
    } else {
      const obsDef = content.obstacles[chosenGrove];
      const obsId = state.nextEntityId++;
      spawnedEntityId = obsId;
      state.obstacles.set(obsId, {
        id: obsId,
        kind: chosenGrove,
        tx,
        ty,
        layer: 0,
        hp: obsDef.maxHp,
        maxHp: obsDef.maxHp,
      });
      grid.obstacleAt[idx] = obsId;
      grid.canopyDensity[idx] = Math.min(255, grid.canopyDensity[idx] + 95);
      state.world.updateMoveCostOnLayer(tx, ty, 0, MOVE_COST_IMPASSABLE);
      state.world.markChunkDirty(tx, ty, DIRTY_TERRAIN | DIRTY_NAV);
      state.chemistry.fertility[idx] = Math.min(1.5, state.chemistry.fertility[idx] + 0.12);
      state.chemistry.chemistryVersion++;
    }

    // Ecological wildlife trust reward for planting groves
    state.wildlifeTrust.autumn_deer = Math.min(100, state.wildlifeTrust.autumn_deer + 2);
    state.wildlifeTrust.wild_fox = Math.min(100, state.wildlifeTrust.wild_fox + 2);

    state.flowFieldDirty = true;
    state.uiRevision++;

    bus.emit('sandbox:terraformed', { tx, ty, tool, waterChanged: false });
    bus.emit('tile:changed', {
      tx,
      ty,
      chunkIdx: chunkIndexForTile(state, tx, ty),
      reason: 'terraform',
      layer: 0,
    });
    return { ok: true, reason: 'ok', entityId: spawnedEntityId };
  }

  // Elevation & Hydrology brushes delegate to `world.applyTerraformBrush` (or fallback)
  const brushRes =
    typeof state.world.applyTerraformBrush === 'function'
      ? state.world.applyTerraformBrush(tool, tx, ty, groveKind)
      : applyFallbackTerraformBrush(state, tool, tx, ty);

  if (!brushRes.ok) {
    return { ok: false, reason: brushRes.reason };
  }

  if (!state.sandboxRules.creativeFreeBuild && !spendResources(state.wallet, toolDef.cost)) {
    return { ok: false, reason: 'insufficient_resources' };
  }

  // Sculpting ponds/streams hydrates surrounding soil & attracts fish + deer!
  if (tool === 'sculpt_water' && brushRes.waterChanged) {
    const r = 3;
    for (let y = Math.max(0, ty - r); y <= Math.min(grid.height - 1, ty + r); y++) {
      const rowOff = y * grid.width;
      for (let x = Math.max(0, tx - r); x <= Math.min(grid.width - 1, tx + r); x++) {
        if ((x - tx) * (x - tx) + (y - ty) * (y - ty) > r * r) continue;
        const nIdx = rowOff + x;
        if (grid.wetness[nIdx] < 0.65) grid.wetness[nIdx] = 0.65;
        if (grid.moisture[nIdx] < 0.85) grid.moisture[nIdx] = 0.85;
        state.chemistry.fertility[nIdx] = Math.min(1.4, state.chemistry.fertility[nIdx] + 0.08);
      }
    }
    state.chemistry.chemistryVersion++;
    state.wildlifeTrust.autumn_deer = Math.min(100, state.wildlifeTrust.autumn_deer + 4);
    state.wildlifeTrust.stream_fish = Math.min(100, state.wildlifeTrust.stream_fish + 6);

    // Opportunistically welcome a leaping trout into the freshly sculpted pond
    let fishCount = 0;
    for (const w of state.wildlife.values()) {
      if (w.kind === 'stream_fish') fishCount++;
    }
    if (fishCount < 24 && isFreshwaterTile(state, idx)) {
      const fishId = state.nextEntityId++;
      state.wildlife.set(fishId, {
        id: fishId,
        kind: 'stream_fish',
        herdId: 900 + fishId,
        layer: 0,
        x: tx + 0.5,
        y: ty + 0.5,
        z: 0,
        prevX: tx + 0.5,
        prevY: ty + 0.5,
        prevZ: 0,
        vx: 0,
        vy: 0,
        state: 'leap',
        stateTimer: 0.9,
        homeX: tx + 0.5,
        homeY: ty + 0.5,
        tameLevel: 1,
      });
    }
  }

  // Ensure moveCost stays consistent for any freshly carved stream/pond tiles
  if (tool === 'sculpt_water' && grid.waterDepth[idx] > 0 && grid.waterDepth[idx] < 0.25) {
    state.world.updateMoveCostOnLayer(tx, ty, 0, MOVE_COST_SHALLOW_FORD);
  } else if (tool === 'soften_terrace' && grid.buildingAt[idx] === 0 && grid.obstacleAt[idx] === 0 && !isFreshwaterTile(state, idx)) {
    state.world.updateMoveCostOnLayer(tx, ty, 0, MOVE_COST_NORMAL);
  }

  state.flowFieldDirty = true;
  state.lightsDirty = true;
  state.uiRevision++;

  bus.emit('sandbox:terraformed', {
    tx,
    ty,
    tool,
    waterChanged: brushRes.waterChanged,
  });
  bus.emit('tile:changed', {
    tx,
    ty,
    chunkIdx: chunkIndexForTile(state, tx, ty),
    reason: 'terraform',
    layer: 0,
  });

  return { ok: true, reason: 'ok' };
}

/**
 * Updates live mid-game Sandbox Rules (`SET_SANDBOX_RULES`), synchronizing `peacefulMode`
 * and emitting `'sandbox:rulesChanged'`.
 */
export function setSandboxRules(
  state: SimState,
  bus: SimulationEventBus,
  patch: Partial<SandboxRules>,
): CommandResult {
  const nextRules: SandboxRules = {
    ...state.sandboxRules,
    ...patch,
  };
  state.sandboxRules = nextRules;

  const isPeaceful = nextRules.frontierMode === 'cozy_peaceful';
  state.peacefulMode = isPeaceful;
  if (isPeaceful) {
    state.moonModifier = 'peaceful_autumn';
  } else if (state.moonModifier === 'peaceful_autumn') {
    state.moonModifier = 'none';
  }

  state.wardFieldDirty = true;
  state.uiRevision++;
  bus.emit('sandbox:rulesChanged', { rules: { ...nextRules } });
  return { ok: true, reason: 'ok' };
}

/**
 * Leaves a cozy food offering (`cinder_pumpkin`, `wisp_berry`, or `cinder_apple`) on dry
 * reclaimed ground to attract & befriend wild foxes, deer, and island crows.
 */
export function leaveWildlifeOffering(
  state: SimState,
  _content: ContentRegistries,
  _bus: SimulationEventBus,
  tx: number,
  ty: number,
  resourceId: WildlifeOfferingResourceId,
): CommandResult {
  if (state.phase === 'dawn_summary') {
    return { ok: false, reason: 'dawn_summary_active' };
  }
  if (state.activeLayer !== 0) {
    return { ok: false, reason: 'wrong_layer' };
  }
  if (!state.world.inBounds(tx, ty)) {
    return { ok: false, reason: 'out_of_bounds' };
  }
  if (!WILDLIFE_OFFERING_RESOURCES.includes(resourceId)) {
    return { ok: false, reason: 'not_found' };
  }

  const grid = state.world.grid;
  const idx = ty * grid.width + tx;
  if (!state.sandboxRules.creativeFreeBuild && grid.islandMiasma[idx] >= 0.35) {
    return { ok: false, reason: 'in_fog' };
  }
  if (
    !state.world.isWalkableTerrain(tx, ty) ||
    isFreshwaterTile(state, idx) ||
    grid.waterDepth[idx] > 0.05
  ) {
    return { ok: false, reason: 'invalid_terrain' };
  }
  if (
    grid.buildingAt[idx] !== 0 ||
    grid.obstacleAt[idx] !== 0 ||
    grid.shrineAt[idx] !== 0 ||
    grid.cavePortalAt[idx] !== 0
  ) {
    return { ok: false, reason: 'occupied' };
  }

  if (!state.sandboxRules.creativeFreeBuild) {
    if (state.wallet[resourceId] < 1) {
      return { ok: false, reason: 'insufficient_resources' };
    }
    state.wallet[resourceId] -= 1;
  }

  if (state.wildlifeOfferings.length >= MAX_ACTIVE_WILDLIFE_OFFERINGS) {
    state.wildlifeOfferings.shift();
  }

  const id = state.nextEntityId++;
  state.wildlifeOfferings.push({
    id,
    resourceId,
    tx,
    ty,
    spawnedTick: state.tick,
    remainingCharges: 3,
  });

  // Immediately stamp local aroma burst so nearby wildlife catches the scent
  const chem = state.chemistry;
  const r = 3;
  for (let y = Math.max(0, ty - r); y <= Math.min(grid.height - 1, ty + r); y++) {
    const rowOff = y * grid.width;
    for (let x = Math.max(0, tx - r); x <= Math.min(grid.width - 1, tx + r); x++) {
      const dSq = (x - tx) * (x - tx) + (y - ty) * (y - ty);
      if (dSq > r * r) continue;
      const strength = 1 - dSq / (r * r + 1);
      const nIdx = rowOff + x;
      if (strength > chem.aroma[nIdx]) {
        chem.aroma[nIdx] = strength;
      }
    }
  }
  chem.chemistryVersion++;
  state.uiRevision++;

  return { ok: true, reason: 'ok', entityId: id };
}
