import type { EntityId, WorldLayer } from './types.ts';

export const AGENT_FLAG_ENEMY = 1 << 0;
export const AGENT_FLAG_VILLAGER = 1 << 1;
export const AGENT_FLAG_PET = 1 << 2;
export const AGENT_FLAG_BEACON = 1 << 3;
export const AGENT_FLAG_BUILDING = 1 << 4;
export const AGENT_FLAG_OBSTACLE = 1 << 5;
export const AGENT_FLAG_WILDLIFE = 1 << 6;

export class SpatialHashGrid {
  private readonly head: Int32Array;
  private readonly tableMask: number;
  private readonly invCellSize: number;

  private next: Int32Array;
  private posX: Float32Array;
  private posY: Float32Array;
  private entityIds: Int32Array;
  private flags: Uint8Array;
  private layers: Uint8Array;
  private seenEpoch: Uint32Array;
  private queryEpoch = 1;
  private capacity: number;
  private agentCount = 0;

  constructor(maxAgents = 1024, tableSizePow2 = 2048, cellSizeTiles = 4) {
    const safeCapacity = Math.max(1024, maxAgents);
    const safeTable = Math.max(256, 1 << Math.ceil(Math.log2(tableSizePow2)));
    this.capacity = safeCapacity;
    this.tableMask = safeTable - 1;
    this.invCellSize = 1 / Math.max(0.5, cellSizeTiles);

    this.head = new Int32Array(safeTable);
    this.head.fill(-1);
    this.next = new Int32Array(safeCapacity);
    this.posX = new Float32Array(safeCapacity);
    this.posY = new Float32Array(safeCapacity);
    this.entityIds = new Int32Array(safeCapacity);
    this.flags = new Uint8Array(safeCapacity);
    this.layers = new Uint8Array(safeCapacity);
    this.seenEpoch = new Uint32Array(safeCapacity);
  }

  get count(): number {
    return this.agentCount;
  }

  get maxAgents(): number {
    return this.capacity;
  }

  private hash(cx: number, cy: number, layerId: WorldLayer): number {
    return (
      (Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663) ^ Math.imul(layerId + 1, 83492791)) &
      this.tableMask
    );
  }

  private grow(): void {
    const nextCap = this.capacity * 2;
    const growI32 = (src: Int32Array): Int32Array => {
      const dst = new Int32Array(nextCap);
      dst.set(src);
      return dst;
    };
    const growU32 = (src: Uint32Array): Uint32Array => {
      const dst = new Uint32Array(nextCap);
      dst.set(src);
      return dst;
    };
    const growF32 = (src: Float32Array): Float32Array => {
      const dst = new Float32Array(nextCap);
      dst.set(src);
      return dst;
    };
    const growU8 = (src: Uint8Array): Uint8Array => {
      const dst = new Uint8Array(nextCap);
      dst.set(src);
      return dst;
    };
    this.next = growI32(this.next);
    this.posX = growF32(this.posX);
    this.posY = growF32(this.posY);
    this.entityIds = growI32(this.entityIds);
    this.flags = growU8(this.flags);
    this.layers = growU8(this.layers);
    this.seenEpoch = growU32(this.seenEpoch);
    this.capacity = nextCap;
  }

  clear(): void {
    this.head.fill(-1);
    this.agentCount = 0;
  }

  insert(
    entityId: EntityId,
    x: number,
    y: number,
    agentFlags: number,
    layerId: WorldLayer = 0,
  ): void {
    if (this.agentCount >= this.capacity) {
      this.grow();
    }
    const slot = this.agentCount++;
    this.entityIds[slot] = entityId;
    this.posX[slot] = x;
    this.posY[slot] = y;
    this.flags[slot] = agentFlags;
    this.layers[slot] = layerId;
    this.seenEpoch[slot] = 0;

    const h = this.hash(
      Math.floor(x * this.invCellSize),
      Math.floor(y * this.invCellSize),
      layerId,
    );
    this.next[slot] = this.head[h];
    this.head[h] = slot;
  }

  /**
   * Zero-alloc radius query writing unique matching EntityIds into caller's pre-allocated `outIds`.
   * Deduplicates hash-bucket collisions via pre-allocated `seenEpoch` stamps and isolates `layerId`.
   */
  queryRadius(
    qx: number,
    qy: number,
    radius: number,
    requiredMask: number,
    outIds: Int32Array,
    layerId: WorldLayer = 0,
  ): number {
    const maxOut = outIds.length;
    if (radius < 0 || maxOut <= 0 || this.agentCount === 0) return 0;

    let epoch = ++this.queryEpoch;
    if (epoch >= 0xffff_fffe) {
      this.seenEpoch.fill(0);
      this.queryEpoch = 1;
      epoch = 1;
    }

    const minCx = Math.floor((qx - radius) * this.invCellSize);
    const maxCx = Math.floor((qx + radius) * this.invCellSize);
    const minCy = Math.floor((qy - radius) * this.invCellSize);
    const maxCy = Math.floor((qy + radius) * this.invCellSize);
    const rSq = radius * radius;
    let found = 0;

    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        let slot = this.head[this.hash(cx, cy, layerId)];
        while (slot !== -1) {
          if (this.seenEpoch[slot] !== epoch) {
            this.seenEpoch[slot] = epoch;
            if (
              this.layers[slot] === layerId &&
              (this.flags[slot] & requiredMask) === requiredMask
            ) {
              const dx = this.posX[slot] - qx;
              const dy = this.posY[slot] - qy;
              if (dx * dx + dy * dy <= rSq) {
                outIds[found++] = this.entityIds[slot];
                if (found >= maxOut) return found;
              }
            }
          }
          slot = this.next[slot];
        }
      }
    }
    return found;
  }
}
