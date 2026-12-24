import { MOVE_COST_IMPASSABLE } from './types.ts';

export const FLOW_INF = 0x3fffffff;
const BUCKET_COUNT = 32;
const BUCKET_MASK = BUCKET_COUNT - 1;
const INV_SQRT2 = Math.SQRT1_2;

export interface FlowGoal {
  readonly idx: number;
  readonly seedCost: number;
}

export interface FlowSample {
  readonly vx: number;
  readonly vy: number;
  readonly dist: number;
}

/**
 * Dial's 32-bucket O(V + E) multi-goal Dijkstra Flow Field using zero-allocation
 * doubly-linked intrusive buckets. Supports finite wall (18) and building (24) breach costs
 * so enclosed cozy towns never soft-lock enemy waves.
 */
export class FlowField {
  readonly width: number;
  readonly height: number;
  readonly integration: Int32Array;
  readonly flowX: Float32Array;
  readonly flowY: Float32Array;

  // Intrusive doubly-linked bucket lists (zero heap alloc, zero stale duplicates)
  private readonly bucketHead: Int32Array;
  private readonly prevNode: Int32Array;
  private readonly nextNode: Int32Array;
  private readonly nodeBucket: Int8Array;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    const size = width * height;
    this.integration = new Int32Array(size);
    this.flowX = new Float32Array(size);
    this.flowY = new Float32Array(size);
    this.bucketHead = new Int32Array(BUCKET_COUNT);
    this.prevNode = new Int32Array(size);
    this.nextNode = new Int32Array(size);
    this.nodeBucket = new Int8Array(size);

    this.integration.fill(FLOW_INF);
    this.bucketHead.fill(-1);
    this.nodeBucket.fill(-1);
  }

  /**
   * Rebuilds the integration distance field and normalized steering vectors from `goals`.
   * Edge costs are read from `moveCost` (1=path, 2=grass, 3=rough/snare, 4=bog, 18=wall, 24=building, 255=impassable).
   */
  rebuild(moveCost: Uint8Array, goals: readonly FlowGoal[]): void {
    const {
      width,
      height,
      integration,
      flowX,
      flowY,
      bucketHead,
      prevNode,
      nextNode,
      nodeBucket,
    } = this;
    const size = width * height;

    integration.fill(FLOW_INF);
    bucketHead.fill(-1);
    nodeBucket.fill(-1);

    if (goals.length === 0) {
      flowX.fill(0);
      flowY.fill(0);
      return;
    }

    let minSeed = FLOW_INF;
    let maxSeed = 0;
    for (let i = 0; i < goals.length; i++) {
      const g = goals[i];
      if (g.idx < 0 || g.idx >= size) continue;
      const sc = g.seedCost < 0 ? 0 : g.seedCost | 0;
      if (sc < minSeed) minSeed = sc;
      if (sc > maxSeed) maxSeed = sc;
    }

    if (minSeed === FLOW_INF) {
      flowX.fill(0);
      flowY.fill(0);
      return;
    }

    let activeCount = 0;
    let deferredGoals: FlowGoal[] | null = null;
    const immediateCap = minSeed + BUCKET_COUNT;

    for (let i = 0; i < goals.length; i++) {
      const g = goals[i];
      const idx = g.idx;
      if (idx < 0 || idx >= size) continue;
      const sc = g.seedCost < 0 ? 0 : g.seedCost | 0;

      if (sc >= immediateCap) {
        if (!deferredGoals) deferredGoals = [];
        deferredGoals.push({ idx, seedCost: sc });
        continue;
      }

      if (sc < integration[idx]) {
        const oldB = nodeBucket[idx];
        if (oldB !== -1) {
          const p = prevNode[idx];
          const n = nextNode[idx];
          if (p !== -1) nextNode[p] = n;
          else bucketHead[oldB] = n;
          if (n !== -1) prevNode[n] = p;
          activeCount--;
        }
        integration[idx] = sc;
        const b = sc & BUCKET_MASK;
        const head = bucketHead[b];
        prevNode[idx] = -1;
        nextNode[idx] = head;
        if (head !== -1) prevNode[head] = idx;
        bucketHead[b] = idx;
        nodeBucket[idx] = b;
        activeCount++;
      }
    }

    let deferredNextIdx = 0;
    if (deferredGoals && deferredGoals.length > 1) {
      deferredGoals.sort((a, b) => a.seedCost - b.seedCost);
    }

    let dist = minSeed;
    while (activeCount > 0 || (deferredGoals !== null && deferredNextIdx < deferredGoals.length)) {
      // Inject any deferred high-seedCost goals now within Dial's 32-bucket ring
      if (deferredGoals !== null) {
        const horizon = dist + BUCKET_COUNT;
        while (deferredNextIdx < deferredGoals.length && deferredGoals[deferredNextIdx].seedCost < horizon) {
          const g = deferredGoals[deferredNextIdx++];
          const idx = g.idx;
          const sc = g.seedCost;
          if (sc < integration[idx]) {
            const oldB = nodeBucket[idx];
            if (oldB !== -1) {
              const p = prevNode[idx];
              const n = nextNode[idx];
              if (p !== -1) nextNode[p] = n;
              else bucketHead[oldB] = n;
              if (n !== -1) prevNode[n] = p;
              activeCount--;
            }
            integration[idx] = sc;
            const b = sc & BUCKET_MASK;
            const head = bucketHead[b];
            prevNode[idx] = -1;
            nextNode[idx] = head;
            if (head !== -1) prevNode[head] = idx;
            bucketHead[b] = idx;
            nodeBucket[idx] = b;
            activeCount++;
          }
        }
      }

      const b = dist & BUCKET_MASK;
      let curr = bucketHead[b];
      if (curr === -1) {
        dist++;
        continue;
      }
      bucketHead[b] = -1;

      while (curr !== -1) {
        const nextInList = nextNode[curr];
        nodeBucket[curr] = -1;
        activeCount--;

        const currDist = integration[curr];
        const cx = curr % width;
        const cy = (curr / width) | 0;

        // West
        if (cx > 0) {
          const nIdx = curr - 1;
          const rawCost = moveCost[nIdx];
          if (rawCost < MOVE_COST_IMPASSABLE) {
            const cost = rawCost === 0 ? 1 : rawCost > 31 ? 31 : rawCost;
            const nd = currDist + cost;
            if (nd < integration[nIdx]) {
              const oldB = nodeBucket[nIdx];
              if (oldB !== -1) {
                const p = prevNode[nIdx];
                const n = nextNode[nIdx];
                if (p !== -1) nextNode[p] = n;
                else bucketHead[oldB] = n;
                if (n !== -1) prevNode[n] = p;
                activeCount--;
              }
              integration[nIdx] = nd;
              const nb = nd & BUCKET_MASK;
              const head = bucketHead[nb];
              prevNode[nIdx] = -1;
              nextNode[nIdx] = head;
              if (head !== -1) prevNode[head] = nIdx;
              bucketHead[nb] = nIdx;
              nodeBucket[nIdx] = nb;
              activeCount++;
            }
          }
        }

        // East
        if (cx + 1 < width) {
          const nIdx = curr + 1;
          const rawCost = moveCost[nIdx];
          if (rawCost < MOVE_COST_IMPASSABLE) {
            const cost = rawCost === 0 ? 1 : rawCost > 31 ? 31 : rawCost;
            const nd = currDist + cost;
            if (nd < integration[nIdx]) {
              const oldB = nodeBucket[nIdx];
              if (oldB !== -1) {
                const p = prevNode[nIdx];
                const n = nextNode[nIdx];
                if (p !== -1) nextNode[p] = n;
                else bucketHead[oldB] = n;
                if (n !== -1) prevNode[n] = p;
                activeCount--;
              }
              integration[nIdx] = nd;
              const nb = nd & BUCKET_MASK;
              const head = bucketHead[nb];
              prevNode[nIdx] = -1;
              nextNode[nIdx] = head;
              if (head !== -1) prevNode[head] = nIdx;
              bucketHead[nb] = nIdx;
              nodeBucket[nIdx] = nb;
              activeCount++;
            }
          }
        }

        // North
        if (cy > 0) {
          const nIdx = curr - width;
          const rawCost = moveCost[nIdx];
          if (rawCost < MOVE_COST_IMPASSABLE) {
            const cost = rawCost === 0 ? 1 : rawCost > 31 ? 31 : rawCost;
            const nd = currDist + cost;
            if (nd < integration[nIdx]) {
              const oldB = nodeBucket[nIdx];
              if (oldB !== -1) {
                const p = prevNode[nIdx];
                const n = nextNode[nIdx];
                if (p !== -1) nextNode[p] = n;
                else bucketHead[oldB] = n;
                if (n !== -1) prevNode[n] = p;
                activeCount--;
              }
              integration[nIdx] = nd;
              const nb = nd & BUCKET_MASK;
              const head = bucketHead[nb];
              prevNode[nIdx] = -1;
              nextNode[nIdx] = head;
              if (head !== -1) prevNode[head] = nIdx;
              bucketHead[nb] = nIdx;
              nodeBucket[nIdx] = nb;
              activeCount++;
            }
          }
        }

        // South
        if (cy + 1 < height) {
          const nIdx = curr + width;
          const rawCost = moveCost[nIdx];
          if (rawCost < MOVE_COST_IMPASSABLE) {
            const cost = rawCost === 0 ? 1 : rawCost > 31 ? 31 : rawCost;
            const nd = currDist + cost;
            if (nd < integration[nIdx]) {
              const oldB = nodeBucket[nIdx];
              if (oldB !== -1) {
                const p = prevNode[nIdx];
                const n = nextNode[nIdx];
                if (p !== -1) nextNode[p] = n;
                else bucketHead[oldB] = n;
                if (n !== -1) prevNode[n] = p;
                activeCount--;
              }
              integration[nIdx] = nd;
              const nb = nd & BUCKET_MASK;
              const head = bucketHead[nb];
              prevNode[nIdx] = -1;
              nextNode[nIdx] = head;
              if (head !== -1) prevNode[head] = nIdx;
              bucketHead[nb] = nIdx;
              nodeBucket[nIdx] = nb;
              activeCount++;
            }
          }
        }

        curr = nextInList;
      }

      dist++;
    }

    this.computeVectors(moveCost);
  }

  private computeVectors(moveCost: Uint8Array): void {
    const { width, height, integration, flowX, flowY } = this;

    for (let y = 0; y < height; y++) {
      const rowOff = y * width;
      const hasN = y > 0;
      const hasS = y + 1 < height;

      for (let x = 0; x < width; x++) {
        const idx = rowOff + x;
        const curD = integration[idx];
        if (curD >= FLOW_INF) {
          flowX[idx] = 0;
          flowY[idx] = 0;
          continue;
        }

        let bestD = curD;
        let vx = 0;
        let vy = 0;

        const hasW = x > 0;
        const hasE = x + 1 < width;

        const dW = hasW ? integration[idx - 1] : FLOW_INF;
        const dE = hasE ? integration[idx + 1] : FLOW_INF;
        const dN = hasN ? integration[idx - width] : FLOW_INF;
        const dS = hasS ? integration[idx + width] : FLOW_INF;

        if (dW < bestD) {
          bestD = dW;
          vx = -1;
          vy = 0;
        }
        if (dE < bestD) {
          bestD = dE;
          vx = 1;
          vy = 0;
        }
        if (dN < bestD) {
          bestD = dN;
          vx = 0;
          vy = -1;
        }
        if (dS < bestD) {
          bestD = dS;
          vx = 0;
          vy = 1;
        }

        // Diagonal steering only when both orthogonal corner neighbors are low-cost passable
        const openW = hasW && dW < FLOW_INF && moveCost[idx - 1] <= 4;
        const openE = hasE && dE < FLOW_INF && moveCost[idx + 1] <= 4;
        const openN = hasN && dN < FLOW_INF && moveCost[idx - width] <= 4;
        const openS = hasS && dS < FLOW_INF && moveCost[idx + width] <= 4;

        if (openN && openW) {
          const d = integration[idx - width - 1];
          if (d < bestD) {
            bestD = d;
            vx = -INV_SQRT2;
            vy = -INV_SQRT2;
          }
        }
        if (openN && openE) {
          const d = integration[idx - width + 1];
          if (d < bestD) {
            bestD = d;
            vx = INV_SQRT2;
            vy = -INV_SQRT2;
          }
        }
        if (openS && openW) {
          const d = integration[idx + width - 1];
          if (d < bestD) {
            bestD = d;
            vx = -INV_SQRT2;
            vy = INV_SQRT2;
          }
        }
        if (openS && openE) {
          const d = integration[idx + width + 1];
          if (d < bestD) {
            bestD = d;
            vx = INV_SQRT2;
            vy = INV_SQRT2;
          }
        }

        flowX[idx] = vx;
        flowY[idx] = vy;
      }
    }
  }

  /**
   * Bilinearly samples the steering vector and integration distance at world coordinate (wx, wy).
   * Skips impassable corner tiles so water/cliff zero vectors never distort shoreline steering.
   */
  sample(wx: number, wy: number): FlowSample {
    const { width, height, integration, flowX, flowY } = this;
    const fx = wx - 0.5;
    const fy = wy - 0.5;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const u = fx - x0;
    const v = fy - y0;

    let sumX = 0;
    let sumY = 0;
    let sumD = 0;
    let wTotal = 0;

    const corners: readonly [number, number, number][] = [
      [x0, y0, (1 - u) * (1 - v)],
      [x0 + 1, y0, u * (1 - v)],
      [x0, y0 + 1, (1 - u) * v],
      [x0 + 1, y0 + 1, u * v],
    ];

    for (let i = 0; i < 4; i++) {
      const cx = corners[i][0];
      const cy = corners[i][1];
      const w = corners[i][2];
      if (w <= 0 || cx < 0 || cy < 0 || cx >= width || cy >= height) continue;
      const idx = cy * width + cx;
      const d = integration[idx];
      if (d >= FLOW_INF) continue;
      sumX += flowX[idx] * w;
      sumY += flowY[idx] * w;
      sumD += d * w;
      wTotal += w;
    }

    if (wTotal <= 1e-6) {
      const tx = Math.max(0, Math.min(width - 1, Math.floor(wx)));
      const ty = Math.max(0, Math.min(height - 1, Math.floor(wy)));
      const idx = ty * width + tx;
      const d = integration[idx];
      if (d >= FLOW_INF) {
        return { vx: 0, vy: 0, dist: FLOW_INF };
      }
      return { vx: flowX[idx], vy: flowY[idx], dist: d };
    }

    const avgX = sumX / wTotal;
    const avgY = sumY / wTotal;
    const avgD = sumD / wTotal;
    const mag = Math.hypot(avgX, avgY);

    if (mag < 1e-5) {
      return { vx: 0, vy: 0, dist: avgD };
    }
    return { vx: avgX / mag, vy: avgY / mag, dist: avgD };
  }
}
