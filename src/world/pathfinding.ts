import { isWalkableTerrainId } from './autotile.ts';
import type { EntityId, TileCoord } from '../core/types.ts';
import {
  MOVE_COST_BUILDING_BREACH,
  MOVE_COST_IMPASSABLE,
  MOVE_COST_PATH,
  MOVE_COST_WALL_BREACH,
  TILE_FLAG_PATH,
  type PathHandle,
  type WorldGrid,
} from './types.ts';

export const DEFAULT_ASTAR_BUDGET = 250;
export const DEFAULT_ASTAR_LRU_CAPACITY = 256;
const VILLAGER_SAFE_MIASMA_MAX = 0.45;
const SQRT2 = Math.SQRT2;
const OCTILE_DIAG = Math.SQRT2 - 1;

interface PendingPathJob {
  readonly key: string;
  readonly startIdx: number;
  readonly goalIdx: number;
  readonly startBuildingId: number;
  readonly goalBuildingId: number;
  readonly navVersion: number;
  readonly handle: PathHandle;
  readonly allowMiasma: boolean;
  readonly startInMiasma: boolean;
  initialized: boolean;
}

export interface AStarCacheStats {
  readonly hits: number;
  readonly misses: number;
  readonly dedupHits: number;
  readonly size: number;
  readonly pendingCount: number;
}

/**
 * Epoch-stamped Time-Sliced Binary-Heap A* pathfinder with 256-entry LRU cache
 * keyed by `(startIdx, goalIdx, navVersion)` and duplicate pending-request deduplication.
 * Enforces a hard per-tick node expansion cap (default <= 250 nodes/tick).
 */
export class TimeSlicedAStar {
  private readonly width: number;
  private readonly height: number;
  private readonly size: number;
  private readonly lruCapacity: number;

  // Epoch-stamped flat TypedArrays (O(1) reset between searches)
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

  // LRU cache keyed by `${navVersion}:${startIdx}:${goalIdx}`
  private readonly lru = new Map<string, TileCoord[]>();
  private lastNavVersion = -1;
  private cacheHits = 0;
  private cacheMisses = 0;
  private dedupHits = 0;

  constructor(width: number, height: number, lruCapacity = DEFAULT_ASTAR_LRU_CAPACITY) {
    this.width = width;
    this.height = height;
    this.size = width * height;
    this.lruCapacity = lruCapacity;

    this.gScore = new Float32Array(this.size);
    this.cameFrom = new Int32Array(this.size);
    this.seenEpoch = new Uint32Array(this.size);
    this.closedEpoch = new Uint32Array(this.size);

    const initialHeapCap = Math.max(512, this.size);
    this.heapNodes = new Int32Array(initialHeapCap);
    this.heapF = new Float32Array(initialHeapCap);
  }

  private makeKey(navVersion: number, startIdx: number, goalIdx: number): string {
    return `${navVersion}:${startIdx}:${goalIdx}`;
  }

  private syncNavVersion(navVersion: number): void {
    if (this.lastNavVersion !== navVersion) {
      this.lru.clear();
      this.lastNavVersion = navVersion;
    }
  }

  /**
   * Requests a path from `(startTx, startTy)` to `(goalTx, goalTy)`.
   * Returns immediately from the 256-entry LRU cache on hit, or returns the existing
   * pending `PathHandle` if an identical request is already queued/in-flight.
   */
  requestPath(
    grid: WorldGrid,
    startTx: number,
    startTy: number,
    goalTx: number,
    goalTy: number,
  ): PathHandle {
    const { width, height } = this;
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

    const startIdx = startTy * width + startTx;
    const goalIdx = goalTy * width + goalTx;

    if (startIdx === goalIdx) {
      return { id: this.nextHandleId++, status: 'ready', waypoints: [] };
    }

    if (!isWalkableTerrainId(grid.terrainId[goalIdx])) {
      return { id: this.nextHandleId++, status: 'failed', waypoints: [] };
    }

    this.syncNavVersion(grid.navVersion);
    const key = this.makeKey(grid.navVersion, startIdx, goalIdx);

    // 1. Check LRU cache
    const cached = this.lru.get(key);
    if (cached !== undefined) {
      this.cacheHits++;
      // Refresh recency
      this.lru.delete(key);
      this.lru.set(key, cached);
      return {
        id: this.nextHandleId++,
        status: 'ready',
        waypoints: cached.slice(),
      };
    }

    // 2. Guard against duplicate pending requests (Board #10 Amendment 5)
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
    const job: PendingPathJob = {
      key,
      startIdx,
      goalIdx,
      startBuildingId: grid.buildingAt[startIdx],
      goalBuildingId: grid.buildingAt[goalIdx],
      navVersion: grid.navVersion,
      handle,
      allowMiasma: grid.islandMiasma[goalIdx] >= VILLAGER_SAFE_MIASMA_MAX,
      startInMiasma: grid.islandMiasma[startIdx] >= VILLAGER_SAFE_MIASMA_MAX,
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
  stepBudget(grid: WorldGrid, maxNodes = DEFAULT_ASTAR_BUDGET): number {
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

      if (curr === job.goalIdx) {
        const path = this.reconstructPath(job.startIdx, job.goalIdx);
        job.handle.waypoints = path;
        job.handle.status = 'ready';
        this.pendingByKey.delete(job.key);

        if (job.navVersion === grid.navVersion) {
          this.putLru(job.key, path.slice());
        }
        this.activeJob = null;
        continue;
      }

      this.expandNeighbors(grid, job, curr);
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
    const { startIdx, goalIdx } = job;
    this.seenEpoch[startIdx] = this.searchEpoch;
    this.gScore[startIdx] = 0;
    this.cameFrom[startIdx] = -1;

    const h = this.octileHeuristic(startIdx, goalIdx);
    this.heapPush(startIdx, h);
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

  /**
   * Evaluates villager traversal cost for tile `idx`. Returns `< 0` if impassable.
   * Cobble paths and friendly briar_wall gates are preferred (cost = 1).
   * Villagers remain inside reclaimed safe territory (`islandMiasma < 0.45`) whenever possible.
   */
  private tileCostForVillager(
    grid: WorldGrid,
    job: PendingPathJob,
    idx: number,
  ): number {
    if (!isWalkableTerrainId(grid.terrainId[idx])) return -1;

    const rawCost = grid.moveCost[idx];
    const isGoal = idx === job.goalIdx;
    const bId = grid.buildingAt[idx];
    const isOwnBuildingFootprint =
      bId !== 0 && (bId === job.startBuildingId || bId === job.goalBuildingId);

    if (!isGoal) {
      if (rawCost >= MOVE_COST_IMPASSABLE) return -1;
      if (grid.obstacleAt[idx] !== 0) return -1;
      if (bId !== 0 && rawCost === MOVE_COST_BUILDING_BREACH && !isOwnBuildingFootprint) {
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

    if ((grid.tileFlags[idx] & TILE_FLAG_PATH) !== 0 || rawCost === MOVE_COST_PATH) {
      return 1 + miasmaPenalty;
    }
    if (rawCost === MOVE_COST_WALL_BREACH) {
      // Friendly briar_wall gates are freely usable by villagers
      return 1 + miasmaPenalty;
    }
    if ((isGoal || isOwnBuildingFootprint) && rawCost >= MOVE_COST_BUILDING_BREACH) {
      return 2 + miasmaPenalty;
    }
    return rawCost + miasmaPenalty;
  }

  private expandNeighbors(grid: WorldGrid, job: PendingPathJob, curr: number): void {
    const { width, height } = this;
    const cx = curr % width;
    const cy = (curr / width) | 0;
    const baseG = this.gScore[curr];

    const cW = cx > 0 ? this.tileCostForVillager(grid, job, curr - 1) : -1;
    const cE = cx + 1 < width ? this.tileCostForVillager(grid, job, curr + 1) : -1;
    const cN = cy > 0 ? this.tileCostForVillager(grid, job, curr - width) : -1;
    const cS = cy + 1 < height ? this.tileCostForVillager(grid, job, curr + width) : -1;

    if (cW > 0) this.relaxNeighbor(job, curr, curr - 1, baseG + cW);
    if (cE > 0) this.relaxNeighbor(job, curr, curr + 1, baseG + cE);
    if (cN > 0) this.relaxNeighbor(job, curr, curr - width, baseG + cN);
    if (cS > 0) this.relaxNeighbor(job, curr, curr + width, baseG + cS);

    // 4 diagonals with strict no-corner-cutting guard
    if (cN > 0 && cW > 0) {
      const nIdx = curr - width - 1;
      const c = this.tileCostForVillager(grid, job, nIdx);
      if (c > 0) this.relaxNeighbor(job, curr, nIdx, baseG + c * SQRT2);
    }
    if (cN > 0 && cE > 0) {
      const nIdx = curr - width + 1;
      const c = this.tileCostForVillager(grid, job, nIdx);
      if (c > 0) this.relaxNeighbor(job, curr, nIdx, baseG + c * SQRT2);
    }
    if (cS > 0 && cW > 0) {
      const nIdx = curr + width - 1;
      const c = this.tileCostForVillager(grid, job, nIdx);
      if (c > 0) this.relaxNeighbor(job, curr, nIdx, baseG + c * SQRT2);
    }
    if (cS > 0 && cE > 0) {
      const nIdx = curr + width + 1;
      const c = this.tileCostForVillager(grid, job, nIdx);
      if (c > 0) this.relaxNeighbor(job, curr, nIdx, baseG + c * SQRT2);
    }
  }

  private relaxNeighbor(
    job: PendingPathJob,
    curr: number,
    nIdx: number,
    tentativeG: number,
  ): void {
    const epoch = this.searchEpoch;
    if (this.closedEpoch[nIdx] === epoch) return;

    const alreadySeen = this.seenEpoch[nIdx] === epoch;
    if (alreadySeen && tentativeG >= this.gScore[nIdx]) return;

    this.seenEpoch[nIdx] = epoch;
    this.gScore[nIdx] = tentativeG;
    this.cameFrom[nIdx] = curr;

    const f = tentativeG + this.octileHeuristic(nIdx, job.goalIdx);
    this.heapPush(nIdx, f);
  }

  private reconstructPath(startIdx: number, goalIdx: number): TileCoord[] {
    const rev: TileCoord[] = [];
    const { width, cameFrom } = this;
    let cur = goalIdx;
    let guard = 0;

    while (cur !== startIdx && cur !== -1 && guard <= this.size) {
      rev.push({ tx: cur % width, ty: (cur / width) | 0 });
      cur = cameFrom[cur];
      guard++;
    }

    rev.reverse();
    return rev;
  }

  private putLru(key: string, waypoints: TileCoord[]): void {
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
