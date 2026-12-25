import type { EntityId, WorldLayer } from '../core/types.ts';
import {
  isFreshwaterTerrainId,
  isTileFrozenIce,
  isTraversableCavernTile,
  isTraversableSurfaceTile,
} from './autotile.ts';
import {
  MOVE_COST_BUILDING_BREACH,
  MOVE_COST_IMPASSABLE,
  MOVE_COST_NORMAL,
  MOVE_COST_PATH,
  MOVE_COST_WALL_BREACH,
  TILE_FLAG_PATH,
  type CavePortal,
  type CavernGrid,
  type ChemistryGrid,
  type PathHandle,
  type PathWaypoint,
  type WorldGrid,
} from './types.ts';

export const DEFAULT_ASTAR_BUDGET = 250;
export const DEFAULT_ASTAR_LRU_CAPACITY = 256;
const VILLAGER_SAFE_MIASMA_MAX = 0.45;
const PORTAL_TRAVERSAL_COST = 2;
const SQRT2 = Math.SQRT2;
const OCTILE_DIAG = Math.SQRT2 - 1;

interface ActivePortalEdge {
  readonly portalId: number;
  readonly surfaceIdx: number;
  readonly surfaceExitIdx: number;
  readonly cavernIdx: number;
}

interface PendingPathJob {
  readonly key: string;
  readonly startNode: number;
  readonly goalNode: number;
  readonly startLayer: WorldLayer;
  readonly goalLayer: WorldLayer;
  readonly explicitLayers: boolean;
  readonly startBuildingId: number;
  readonly goalBuildingId: number;
  readonly navVersion: number;
  readonly cavernVersion: number;
  readonly handle: PathHandle;
  readonly allowMiasma: boolean;
  readonly startInMiasma: boolean;
  readonly activePortals: readonly ActivePortalEdge[];
  readonly chemistry?: ChemistryGrid;
  initialized: boolean;
}

export interface AStarCacheStats {
  readonly hits: number;
  readonly misses: number;
  readonly dedupHits: number;
  readonly size: number;
  readonly pendingCount: number;
}

export interface LayeredPathRequestOptions {
  /** Override to permit routing through undiscovered portals (e.g. exploration/debug). */
  readonly allowUndiscoveredPortals?: boolean;
  /** Restrict cross-layer transitions to a specific portal id when specified. */
  readonly preferredPortalId?: number;
}

/**
 * Epoch-stamped Portal-Aware Layered Time-Sliced Binary-Heap A* pathfinder with 256-entry LRU cache
 * and duplicate pending-request deduplication.
 * Supports seamless Surface (`layer 0`) <-> Subterranean Cavern (`layer 1`) routing across
 * bidirectional discovered `CavePortal` edges with an admissible portal-guided heuristic.
 */
export class TimeSlicedAStar {
  private readonly width: number;
  private readonly height: number;
  private readonly size: number;
  private readonly totalNodes: number;
  private readonly lruCapacity: number;

  // Epoch-stamped flat TypedArrays across both layers [0 .. 2*size) for O(1) reset
  private readonly gScore: Float32Array;
  private readonly cameFrom: Int32Array;
  private readonly seenEpoch: Uint32Array;
  private readonly closedEpoch: Uint32Array;
  private searchEpoch = 0;

  // Flat pre-allocated binary min-heap
  private heapNodes: Int32Array;
  private heapF: Float32Array;
  private heapSize = 0;

  // Queue & deduplication state
  private nextHandleId = 1;
  private activeJob: PendingPathJob | null = null;
  private readonly queue: PendingPathJob[] = [];
  private readonly pendingByKey = new Map<string, PendingPathJob>();

  // LRU cache keyed by `${navVersion}:${cavernVersion}:${portalMask}:${startLayer}:${goalLayer}:${explicit}:${startIdx}:${goalIdx}`
  private readonly lru = new Map<string, PathWaypoint[]>();
  private lastNavVersion = -1;
  private lastCavernVersion = -1;
  private cacheHits = 0;
  private cacheMisses = 0;
  private dedupHits = 0;

  constructor(width: number, height: number, lruCapacity = DEFAULT_ASTAR_LRU_CAPACITY) {
    this.width = width;
    this.height = height;
    this.size = width * height;
    this.totalNodes = this.size * 2;
    this.lruCapacity = lruCapacity;

    this.gScore = new Float32Array(this.totalNodes);
    this.cameFrom = new Int32Array(this.totalNodes);
    this.seenEpoch = new Uint32Array(this.totalNodes);
    this.closedEpoch = new Uint32Array(this.totalNodes);

    const initialHeapCap = Math.max(512, this.size);
    this.heapNodes = new Int32Array(initialHeapCap);
    this.heapF = new Float32Array(initialHeapCap);
  }

  private syncVersions(navVersion: number, cavernVersion: number): void {
    if (this.lastNavVersion !== navVersion || this.lastCavernVersion !== cavernVersion) {
      this.lru.clear();
      this.lastNavVersion = navVersion;
      this.lastCavernVersion = cavernVersion;
    }
  }

  private collectActivePortals(
    portals: readonly CavePortal[] | undefined,
    options?: LayeredPathRequestOptions,
  ): { edges: ActivePortalEdge[]; mask: number } {
    if (!portals || portals.length === 0) return { edges: [], mask: 0 };
    const allowAll = options?.allowUndiscoveredPortals === true;
    const preferredId = options?.preferredPortalId;

    const edges: ActivePortalEdge[] = [];
    let mask = 0;
    for (let i = 0; i < portals.length; i++) {
      const p = portals[i];
      if (preferredId !== undefined && p.id !== preferredId) continue;
      if (!allowAll && !p.discovered && preferredId === undefined) continue;
      edges.push({
        portalId: p.id,
        surfaceIdx: p.surfaceTy * this.width + p.surfaceTx,
        surfaceExitIdx: p.surfaceExitTy * this.width + p.surfaceExitTx,
        cavernIdx: p.cavernTy * this.width + p.cavernTx,
      });
      if (p.id > 0 && p.id <= 30) {
        mask |= 1 << (p.id - 1);
      }
    }
    return { edges, mask };
  }

  /**
   * Requests a path from `(startTx, startTy, startLayer)` to `(goalTx, goalTy, goalLayer)`.
   * Omit `startLayer` and `goalLayer` for surface-only paths; pass `0` or `1` for layered / cross-layer routing.
   */
  requestPath(
    grid: WorldGrid,
    startTx: number,
    startTy: number,
    goalTx: number,
    goalTy: number,
    startLayer?: WorldLayer,
    goalLayer?: WorldLayer,
    cavern?: CavernGrid,
    portals?: readonly CavePortal[],
    options?: LayeredPathRequestOptions,
    chemistry?: ChemistryGrid,
  ): PathHandle {
    const { width, height, size } = this;
    if (
      startTx < 0 ||
      startTy < 0 ||
      startTx >= width ||
      startTy >= height ||
      goalTx < 0 ||
      goalTy < 0 ||
      goalTx >= width ||
      goalTy >= height
    ) {
      return { id: this.nextHandleId++, status: 'failed', waypoints: [] };
    }

    const explicitLayers = startLayer !== undefined || goalLayer !== undefined;
    const sLayer: WorldLayer = startLayer ?? 0;
    const gLayer: WorldLayer = goalLayer ?? 0;

    if ((sLayer === 1 || gLayer === 1) && !cavern) {
      return { id: this.nextHandleId++, status: 'failed', waypoints: [] };
    }

    const startIdx = startTy * width + startTx;
    const goalIdx = goalTy * width + goalTx;
    const startNode = sLayer * size + startIdx;
    const goalNode = gLayer * size + goalIdx;

    if (startNode === goalNode) {
      return { id: this.nextHandleId++, status: 'ready', waypoints: [] };
    }

    if (gLayer === 0) {
      if (!isTraversableSurfaceTile(grid, goalIdx, chemistry)) {
        return { id: this.nextHandleId++, status: 'failed', waypoints: [] };
      }
    } else if (!cavern || !isTraversableCavernTile(cavern, goalIdx)) {
      return { id: this.nextHandleId++, status: 'failed', waypoints: [] };
    }

    let activePortals: ActivePortalEdge[] = [];
    let portalMask = 0;
    if (sLayer !== gLayer) {
      const collected = this.collectActivePortals(portals, options);
      activePortals = collected.edges;
      portalMask = collected.mask;
      if (activePortals.length === 0) {
        return { id: this.nextHandleId++, status: 'failed', waypoints: [] };
      }
    }

    const cavernVersion = cavern ? cavern.cavernVersion : 0;
    this.syncVersions(grid.navVersion, cavernVersion);
    const key = `${grid.navVersion}:${cavernVersion}:${portalMask}:${sLayer}:${gLayer}:${explicitLayers ? 1 : 0}:${startIdx}:${goalIdx}`;

    // 1. Check LRU cache
    const cached = this.lru.get(key);
    if (cached !== undefined) {
      this.cacheHits++;
      this.lru.delete(key);
      this.lru.set(key, cached);
      return {
        id: this.nextHandleId++,
        status: 'ready',
        waypoints: cached.slice(),
      };
    }

    // 2. Guard against duplicate pending requests
    const existing = this.pendingByKey.get(key);
    if (existing !== undefined) {
      this.dedupHits++;
      return existing.handle;
    }

    this.cacheMisses++;
    const handle: PathHandle = {
      id: this.nextHandleId++,
      status: 'pending',
      waypoints: [],
    };

    const startBuildingId = sLayer === 0 ? grid.buildingAt[startIdx] : cavern!.buildingAt[startIdx];
    const goalBuildingId = gLayer === 0 ? grid.buildingAt[goalIdx] : cavern!.buildingAt[goalIdx];

    let allowMiasma = gLayer === 0 && grid.islandMiasma[goalIdx] >= VILLAGER_SAFE_MIASMA_MAX;
    const startInMiasma = sLayer === 0 && grid.islandMiasma[startIdx] >= VILLAGER_SAFE_MIASMA_MAX;

    // For cross-layer paths, allow crossing miasma (with standard penalty) if every discovered portal sits in shrouded ground
    if (sLayer !== gLayer && !allowMiasma) {
      let anyClearPortal = false;
      for (let i = 0; i < activePortals.length; i++) {
        if (grid.islandMiasma[activePortals[i].surfaceExitIdx] < VILLAGER_SAFE_MIASMA_MAX) {
          anyClearPortal = true;
          break;
        }
      }
      if (!anyClearPortal) {
        allowMiasma = true;
      }
    }

    const job: PendingPathJob = {
      key,
      startNode,
      goalNode,
      startLayer: sLayer,
      goalLayer: gLayer,
      explicitLayers,
      startBuildingId,
      goalBuildingId,
      navVersion: grid.navVersion,
      cavernVersion,
      handle,
      allowMiasma,
      startInMiasma,
      activePortals,
      chemistry,
      initialized: false,
    };

    this.pendingByKey.set(key, job);
    this.queue.push(job);
    return handle;
  }

  /**
   * Advances pending A* searches by at most `maxNodes` node expansions.
   * Returns the exact number of nodes expanded during this slice.
   */
  stepBudget(
    grid: WorldGrid,
    maxNodes = DEFAULT_ASTAR_BUDGET,
    cavern?: CavernGrid,
    chemistry?: ChemistryGrid,
  ): number {
    if (maxNodes <= 0) return 0;
    let expanded = 0;

    while (expanded < maxNodes) {
      if (this.activeJob === null) {
        if (this.queue.length === 0) break;
        this.activeJob = this.queue.shift()!;
      }

      const job = this.activeJob;
      if (!job.initialized) {
        this.initJob(job);
      }

      if (this.heapSize === 0) {
        job.handle.status = 'failed';
        job.handle.waypoints = [];
        this.pendingByKey.delete(job.key);
        this.activeJob = null;
        continue;
      }

      const curr = this.heapPop();
      if (this.closedEpoch[curr] === this.searchEpoch) {
        continue;
      }

      this.closedEpoch[curr] = this.searchEpoch;
      expanded++;

      if (curr === job.goalNode) {
        const path = this.reconstructPath(job);
        job.handle.waypoints = path;
        job.handle.status = 'ready';
        this.pendingByKey.delete(job.key);

        const curCavernV = cavern ? cavern.cavernVersion : 0;
        if (job.navVersion === grid.navVersion && job.cavernVersion === curCavernV) {
          this.putLru(job.key, path.slice());
        }
        this.activeJob = null;
        continue;
      }

      this.expandNeighbors(grid, cavern, job, curr, chemistry ?? job.chemistry);
    }

    return expanded;
  }

  private initJob(job: PendingPathJob): void {
    this.searchEpoch++;
    if (this.searchEpoch >= 0xffffffff) {
      this.seenEpoch.fill(0);
      this.closedEpoch.fill(0);
      this.searchEpoch = 1;
    }

    this.heapSize = 0;
    const { startNode } = job;
    this.seenEpoch[startNode] = this.searchEpoch;
    this.gScore[startNode] = 0;
    this.cameFrom[startNode] = -1;

    const h = this.nodeHeuristic(startNode, job);
    this.heapPush(startNode, h);
    job.initialized = true;
  }

  private octileHeuristic(aIdx: number, bIdx: number): number {
    const ax = aIdx % this.width;
    const ay = (aIdx / this.width) | 0;
    const bx = bIdx % this.width;
    const by = (bIdx / this.width) | 0;
    const dx = ax > bx ? ax - bx : bx - ax;
    const dy = ay > by ? ay - by : by - ay;
    const minD = dx < dy ? dx : dy;
    const maxD = dx > dy ? dx : dy;
    return maxD + OCTILE_DIAG * minD;
  }

  /** Admissible portal-aware heuristic across Surface (layer 0) and Cavern (layer 1). */
  private nodeHeuristic(nodeId: number, job: PendingPathJob): number {
    const nodeLayer: WorldLayer = nodeId >= this.size ? 1 : 0;
    const nodeTile = nodeLayer === 1 ? nodeId - this.size : nodeId;
    const goalTile = job.goalLayer === 1 ? job.goalNode - this.size : job.goalNode;

    if (nodeLayer === job.goalLayer) {
      return this.octileHeuristic(nodeTile, goalTile);
    }

    // Cross-layer: shortest admissible distance via any active discovered portal
    let best = Infinity;
    const portals = job.activePortals;
    for (let i = 0; i < portals.length; i++) {
      const p = portals[i];
      const d =
        nodeLayer === 0
          ? this.octileHeuristic(nodeTile, p.surfaceExitIdx) +
            PORTAL_TRAVERSAL_COST +
            this.octileHeuristic(p.cavernIdx, goalTile)
          : this.octileHeuristic(nodeTile, p.cavernIdx) +
            PORTAL_TRAVERSAL_COST +
            this.octileHeuristic(p.surfaceExitIdx, goalTile);
      if (d < best) best = d;
    }
    return best === Infinity ? this.octileHeuristic(nodeTile, goalTile) + PORTAL_TRAVERSAL_COST : best;
  }

  private surfaceTileCostForVillager(
    grid: WorldGrid,
    job: PendingPathJob,
    idx: number,
    chemistry?: ChemistryGrid,
  ): number {
    if (!isTraversableSurfaceTile(grid, idx, chemistry)) return -1;

    const frozenIce =
      isFreshwaterTerrainId(grid.terrainId[idx]) && isTileFrozenIce(chemistry, idx);
    const rawCost = grid.moveCost[idx];
    const effectiveCost =
      frozenIce && rawCost >= MOVE_COST_IMPASSABLE ? MOVE_COST_NORMAL : rawCost;
    const isGoal = job.goalLayer === 0 && idx === job.goalNode;
    const bId = grid.buildingAt[idx];
    const isOwnBuildingFootprint =
      bId !== 0 &&
      ((job.startLayer === 0 && bId === job.startBuildingId) ||
        (job.goalLayer === 0 && bId === job.goalBuildingId));

    if (!isGoal) {
      if (effectiveCost >= MOVE_COST_IMPASSABLE) return -1;
      if (grid.obstacleAt[idx] !== 0) return -1;
      if (bId !== 0 && effectiveCost === MOVE_COST_BUILDING_BREACH && !isOwnBuildingFootprint) {
        return -1;
      }
    }

    const miasma = grid.islandMiasma[idx];
    let miasmaPenalty = 0;
    if (miasma >= VILLAGER_SAFE_MIASMA_MAX) {
      if (job.allowMiasma) {
        miasmaPenalty = 8;
      } else if (job.startInMiasma) {
        miasmaPenalty = 14;
      } else {
        return -1;
      }
    }

    if ((grid.tileFlags[idx] & TILE_FLAG_PATH) !== 0 || effectiveCost === MOVE_COST_PATH) {
      return 1 + miasmaPenalty;
    }
    if (effectiveCost === MOVE_COST_WALL_BREACH) {
      return 1 + miasmaPenalty;
    }
    if ((isGoal || isOwnBuildingFootprint) && effectiveCost >= MOVE_COST_BUILDING_BREACH) {
      return 2 + miasmaPenalty;
    }
    return effectiveCost + miasmaPenalty;
  }

  private cavernTileCostForVillager(
    cavern: CavernGrid,
    job: PendingPathJob,
    idx: number,
  ): number {
    if (!isTraversableCavernTile(cavern, idx)) return -1;

    const rawCost = cavern.moveCost[idx];
    const isGoal = job.goalLayer === 1 && this.size + idx === job.goalNode;
    const bId = cavern.buildingAt[idx];
    const isOwnBuildingFootprint =
      bId !== 0 &&
      ((job.startLayer === 1 && bId === job.startBuildingId) ||
        (job.goalLayer === 1 && bId === job.goalBuildingId));

    if (!isGoal) {
      if (rawCost >= MOVE_COST_IMPASSABLE) return -1;
      if (cavern.obstacleAt[idx] !== 0) return -1;
      if (bId !== 0 && rawCost === MOVE_COST_BUILDING_BREACH && !isOwnBuildingFootprint) {
        return -1;
      }
    }

    if ((cavern.tileFlags[idx] & TILE_FLAG_PATH) !== 0 || rawCost === MOVE_COST_PATH) {
      return 1;
    }
    if ((isGoal || isOwnBuildingFootprint) && rawCost >= MOVE_COST_BUILDING_BREACH) {
      return 2;
    }
    return rawCost;
  }

  private expandNeighbors(
    grid: WorldGrid,
    cavern: CavernGrid | undefined,
    job: PendingPathJob,
    curr: number,
    chemistry?: ChemistryGrid,
  ): void {
    const { width, height, size } = this;
    const layer: WorldLayer = curr >= size ? 1 : 0;
    const tileIdx = layer === 1 ? curr - size : curr;
    const layerOffset = layer * size;
    const cx = tileIdx % width;
    const cy = (tileIdx / width) | 0;
    const baseG = this.gScore[curr];

    const tileCost = (idx: number): number =>
      layer === 0
        ? this.surfaceTileCostForVillager(grid, job, idx, chemistry)
        : cavern
          ? this.cavernTileCostForVillager(cavern, job, idx)
          : -1;

    const cW = cx > 0 ? tileCost(tileIdx - 1) : -1;
    const cE = cx + 1 < width ? tileCost(tileIdx + 1) : -1;
    const cN = cy > 0 ? tileCost(tileIdx - width) : -1;
    const cS = cy + 1 < height ? tileCost(tileIdx + width) : -1;

    if (cW > 0) this.relaxNeighbor(job, curr, layerOffset + tileIdx - 1, baseG + cW);
    if (cE > 0) this.relaxNeighbor(job, curr, layerOffset + tileIdx + 1, baseG + cE);
    if (cN > 0) this.relaxNeighbor(job, curr, layerOffset + tileIdx - width, baseG + cN);
    if (cS > 0) this.relaxNeighbor(job, curr, layerOffset + tileIdx + width, baseG + cS);

    // 4 diagonals with strict no-corner-cutting guard
    if (cN > 0 && cW > 0) {
      const nTile = tileIdx - width - 1;
      const c = tileCost(nTile);
      if (c > 0) this.relaxNeighbor(job, curr, layerOffset + nTile, baseG + c * SQRT2);
    }
    if (cN > 0 && cE > 0) {
      const nTile = tileIdx - width + 1;
      const c = tileCost(nTile);
      if (c > 0) this.relaxNeighbor(job, curr, layerOffset + nTile, baseG + c * SQRT2);
    }
    if (cS > 0 && cW > 0) {
      const nTile = tileIdx + width - 1;
      const c = tileCost(nTile);
      if (c > 0) this.relaxNeighbor(job, curr, layerOffset + nTile, baseG + c * SQRT2);
    }
    if (cS > 0 && cE > 0) {
      const nTile = tileIdx + width + 1;
      const c = tileCost(nTile);
      if (c > 0) this.relaxNeighbor(job, curr, layerOffset + nTile, baseG + c * SQRT2);
    }

    // Bidirectional CavePortal edges (layer 0 <-> layer 1) for cross-layer requests
    if (job.activePortals.length > 0 && cavern) {
      const portals = job.activePortals;
      for (let i = 0; i < portals.length; i++) {
        const p = portals[i];
        if (layer === 0 && (tileIdx === p.surfaceExitIdx || tileIdx === p.surfaceIdx)) {
          if (isTraversableCavernTile(cavern, p.cavernIdx)) {
            this.relaxNeighbor(job, curr, size + p.cavernIdx, baseG + PORTAL_TRAVERSAL_COST);
          }
        } else if (layer === 1 && tileIdx === p.cavernIdx) {
          if (isTraversableSurfaceTile(grid, p.surfaceExitIdx, chemistry)) {
            this.relaxNeighbor(job, curr, p.surfaceExitIdx, baseG + PORTAL_TRAVERSAL_COST);
          }
        }
      }
    }
  }

  private relaxNeighbor(
    job: PendingPathJob,
    curr: number,
    nNode: number,
    tentativeG: number,
  ): void {
    const epoch = this.searchEpoch;
    if (this.closedEpoch[nNode] === epoch) return;

    const alreadySeen = this.seenEpoch[nNode] === epoch;
    if (alreadySeen && tentativeG >= this.gScore[nNode]) return;

    this.seenEpoch[nNode] = epoch;
    this.gScore[nNode] = tentativeG;
    this.cameFrom[nNode] = curr;

    const f = tentativeG + this.nodeHeuristic(nNode, job);
    this.heapPush(nNode, f);
  }

  private reconstructPath(job: PendingPathJob): PathWaypoint[] {
    const rev: PathWaypoint[] = [];
    const { width, size, cameFrom } = this;
    const includeLayer = job.explicitLayers || job.startLayer !== job.goalLayer;
    let cur = job.goalNode;
    let guard = 0;

    while (cur !== job.startNode && cur !== -1 && guard <= this.totalNodes) {
      const layer: WorldLayer = cur >= size ? 1 : 0;
      const tileIdx = layer === 1 ? cur - size : cur;
      const tx = tileIdx % width;
      const ty = (tileIdx / width) | 0;
      if (includeLayer || layer === 1) {
        rev.push({ tx, ty, layer });
      } else {
        rev.push({ tx, ty });
      }
      cur = cameFrom[cur];
      guard++;
    }

    rev.reverse();
    return rev;
  }

  private putLru(key: string, waypoints: PathWaypoint[]): void {
    if (this.lru.has(key)) {
      this.lru.delete(key);
    } else if (this.lru.size >= this.lruCapacity) {
      const oldestKey = this.lru.keys().next().value;
      if (oldestKey !== undefined) {
        this.lru.delete(oldestKey);
      }
    }
    this.lru.set(key, waypoints);
  }

  private ensureHeapCapacity(needed: number): void {
    if (needed <= this.heapNodes.length) return;
    const nextCap = Math.max(needed, this.heapNodes.length * 2);
    const nextNodes = new Int32Array(nextCap);
    const nextF = new Float32Array(nextCap);
    nextNodes.set(this.heapNodes);
    nextF.set(this.heapF);
    this.heapNodes = nextNodes;
    this.heapF = nextF;
  }

  private heapPush(node: number, f: number): void {
    let i = this.heapSize++;
    this.ensureHeapCapacity(this.heapSize);
    const nodes = this.heapNodes;
    const fArr = this.heapF;

    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (fArr[parent] <= f) break;
      nodes[i] = nodes[parent];
      fArr[i] = fArr[parent];
      i = parent;
    }
    nodes[i] = node;
    fArr[i] = f;
  }

  private heapPop(): number {
    const nodes = this.heapNodes;
    const fArr = this.heapF;
    const top = nodes[0];
    const lastIdx = --this.heapSize;

    if (lastIdx > 0) {
      const lastNode = nodes[lastIdx];
      const lastF = fArr[lastIdx];
      let i = 0;
      const half = lastIdx >> 1;

      while (i < half) {
        let child = (i << 1) + 1;
        const right = child + 1;
        if (right < lastIdx && fArr[right] < fArr[child]) {
          child = right;
        }
        if (lastF <= fArr[child]) break;
        nodes[i] = nodes[child];
        fArr[i] = fArr[child];
        i = child;
      }
      nodes[i] = lastNode;
      fArr[i] = lastF;
    }

    return top;
  }

  getCacheStats(): AStarCacheStats {
    return {
      hits: this.cacheHits,
      misses: this.cacheMisses,
      dedupHits: this.dedupHits,
      size: this.lru.size,
      pendingCount: this.pendingByKey.size,
    };
  }

  clearCache(): void {
    this.lru.clear();
  }
}

interface ReservationEntry {
  ownerId: EntityId;
  expiresAt: number;
}

/**
 * RimWorld-style atomic target reservation table with deterministic tick-based TTL expiry.
 * Prevents multiple villagers from marching to chop the same tree, harvest the same crop,
 * or repair the same ruin simultaneously.
 */
export class ReservationManager {
  private readonly entries = new Map<number, ReservationEntry>();
  private currentTick = 0;

  reserve(targetKey: number, ownerId: EntityId, ttlTicks: number): boolean {
    if (ttlTicks <= 0) return false;
    const existing = this.entries.get(targetKey);
    if (existing && existing.ownerId !== ownerId && existing.expiresAt > this.currentTick) {
      return false;
    }
    this.entries.set(targetKey, {
      ownerId,
      expiresAt: this.currentTick + ttlTicks,
    });
    return true;
  }

  release(targetKey: number, ownerId: EntityId): void {
    const existing = this.entries.get(targetKey);
    if (existing && existing.ownerId === ownerId) {
      this.entries.delete(targetKey);
    }
  }

  releaseAllFor(ownerId: EntityId): void {
    for (const [key, entry] of this.entries.entries()) {
      if (entry.ownerId === ownerId) {
        this.entries.delete(key);
      }
    }
  }

  isReservedBy(targetKey: number, ownerId: EntityId): boolean {
    const existing = this.entries.get(targetKey);
    return existing !== undefined && existing.ownerId === ownerId && existing.expiresAt > this.currentTick;
  }

  getOwner(targetKey: number): EntityId | null {
    const existing = this.entries.get(targetKey);
    if (!existing || existing.expiresAt <= this.currentTick) return null;
    return existing.ownerId;
  }

  tick(): void {
    this.currentTick++;
    for (const [key, entry] of this.entries.entries()) {
      if (entry.expiresAt <= this.currentTick) {
        this.entries.delete(key);
      }
    }
  }

  getActiveCount(): number {
    return this.entries.size;
  }
}
