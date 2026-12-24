import {
  MOVE_COST_IMPASSABLE,
  MOVE_COST_SHALLOW_FORD,
  type FlowSample,
} from './types.ts';

export type { FlowSample };

export const FLOW_INF = 0x3fffffff;
const BUCKET_COUNT = 32;
const BUCKET_MASK = BUCKET_COUNT - 1;
const INV_SQRT2 = Math.SQRT1_2;

// 256-byte LUT turning moveCost -> Dial's step cost (0 = impassable, 1..31 = valid weight)
const STEP_COST_LUT = new Uint8Array(256);
STEP_COST_LUT[0] = 1;
for (let i = 1; i <= 31; i++) STEP_COST_LUT[i] = i;
for (let i = 32; i < MOVE_COST_IMPASSABLE; i++) STEP_COST_LUT[i] = 31;
STEP_COST_LUT[MOVE_COST_IMPASSABLE] = 0;

export interface FlowGoal {
  readonly idx: number;
  readonly seedCost: number;
}

/**
 * Dial's 32-bucket O(V + E) multi-goal Dijkstra Flow Field using cache-sequential
 * pre-allocated flat Int32Array bucket stacks (zero GC, sub-0.5ms rebuild at 96x96).
 * Supports finite wall (18) and building (24) breach costs so enclosed cozy towns never
 * soft-lock enemy waves.
 */
export class FlowField {
  readonly width: number;
  readonly height: number;
  readonly integration: Int32Array;
  readonly flowX: Float32Array;
  readonly flowY: Float32Array;

  // Cache-sequential pre-allocated bucket stacks (zero heap alloc during steady-state rebuilds)
  private readonly buckets: Int32Array[];
  private readonly bucketLen: Int32Array;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    const size = width * height;
    this.integration = new Int32Array(size);
    this.flowX = new Float32Array(size);
    this.flowY = new Float32Array(size);

    const initialBucketCap = Math.max(512, Math.ceil((width + height) * 4));
    this.buckets = new Array<Int32Array>(BUCKET_COUNT);
    for (let b = 0; b < BUCKET_COUNT; b++) {
      this.buckets[b] = new Int32Array(initialBucketCap);
    }
    this.bucketLen = new Int32Array(BUCKET_COUNT);
    this.integration.fill(FLOW_INF);
  }

  private pushBucket(b: number, idx: number): void {
    const len = this.bucketLen[b];
    let arr = this.buckets[b];
    if (len >= arr.length) {
      const next = new Int32Array(arr.length * 2);
      next.set(arr);
      this.buckets[b] = next;
      arr = next;
    }
    arr[len] = idx;
    this.bucketLen[b] = len + 1;
  }

  /**
   * Rebuilds the integration distance field and normalized steering vectors from `goals`.
   * Edge costs are read from `moveCost` (1=path, 2=grass, 3=rough/snare, 4=bog, 5=ford, 18=wall, 24=building, 255=impassable).
   */
  rebuild(moveCost: Uint8Array, goals: readonly FlowGoal[]): void {
    const { width, height, integration, buckets, bucketLen } = this;
    const size = width * height;

    integration.fill(FLOW_INF);
    bucketLen.fill(0);

    if (goals.length === 0) {
      this.flowX.fill(0);
      this.flowY.fill(0);
      return;
    }

    let minSeed = FLOW_INF;
    for (let i = 0; i < goals.length; i++) {
      const g = goals[i];
      if (g.idx < 0 || g.idx >= size) continue;
      const sc = g.seedCost < 0 ? 0 : g.seedCost | 0;
      if (sc < minSeed) minSeed = sc;
    }

    if (minSeed === FLOW_INF) {
      this.flowX.fill(0);
      this.flowY.fill(0);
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
        integration[idx] = sc;
        this.pushBucket(sc & BUCKET_MASK, idx);
        activeCount++;
      }
    }

    let deferredNextIdx = 0;
    if (deferredGoals && deferredGoals.length > 1) {
      deferredGoals.sort((a, b) => a.seedCost - b.seedCost);
    }

    const wMinus1 = width - 1;
    const hMinus1 = height - 1;
    const costLut = STEP_COST_LUT;
    let minActiveX = width;
    let maxActiveX = -1;
    let minActiveY = height;
    let maxActiveY = -1;
    let dist = minSeed;

    while (activeCount > 0 || (deferredGoals !== null && deferredNextIdx < deferredGoals.length)) {
      if (deferredGoals !== null) {
        const horizon = dist + BUCKET_COUNT;
        while (deferredNextIdx < deferredGoals.length && deferredGoals[deferredNextIdx].seedCost < horizon) {
          const g = deferredGoals[deferredNextIdx++];
          const idx = g.idx;
          const sc = g.seedCost;
          if (sc < integration[idx]) {
            integration[idx] = sc;
            this.pushBucket(sc & BUCKET_MASK, idx);
            activeCount++;
          }
        }
      }

      const b = dist & BUCKET_MASK;
      const len = bucketLen[b];
      if (len === 0) {
        dist++;
        continue;
      }
      bucketLen[b] = 0;
      activeCount -= len;
      const bucket = buckets[b];

      for (let k = 0; k < len; k++) {
        const curr = bucket[k];
        if (integration[curr] !== dist) continue;

        const cy = (curr / width) | 0;
        const cx = curr - cy * width;
        if (cx < minActiveX) minActiveX = cx;
        if (cx > maxActiveX) maxActiveX = cx;
        if (cy < minActiveY) minActiveY = cy;
        if (cy > maxActiveY) maxActiveY = cy;

        // Interior fast path (99% of island tiles have no border adjacency)
        if (cx > 0 && cx < wMinus1 && cy > 0 && cy < hMinus1) {
          // West
          let nIdx = curr - 1;
          let cost = costLut[moveCost[nIdx]];
          if (cost !== 0) {
            const nd = dist + cost;
            if (nd < integration[nIdx]) {
              integration[nIdx] = nd;
              const nb = nd & BUCKET_MASK;
              const nLen = bucketLen[nb];
              const nArr = buckets[nb];
              if (nLen < nArr.length) {
                nArr[nLen] = nIdx;
                bucketLen[nb] = nLen + 1;
              } else {
                this.pushBucket(nb, nIdx);
              }
              activeCount++;
            }
          }
          // East
          nIdx = curr + 1;
          cost = costLut[moveCost[nIdx]];
          if (cost !== 0) {
            const nd = dist + cost;
            if (nd < integration[nIdx]) {
              integration[nIdx] = nd;
              const nb = nd & BUCKET_MASK;
              const nLen = bucketLen[nb];
              const nArr = buckets[nb];
              if (nLen < nArr.length) {
                nArr[nLen] = nIdx;
                bucketLen[nb] = nLen + 1;
              } else {
                this.pushBucket(nb, nIdx);
              }
              activeCount++;
            }
          }
          // North
          nIdx = curr - width;
          cost = costLut[moveCost[nIdx]];
          if (cost !== 0) {
            const nd = dist + cost;
            if (nd < integration[nIdx]) {
              integration[nIdx] = nd;
              const nb = nd & BUCKET_MASK;
              const nLen = bucketLen[nb];
              const nArr = buckets[nb];
              if (nLen < nArr.length) {
                nArr[nLen] = nIdx;
                bucketLen[nb] = nLen + 1;
              } else {
                this.pushBucket(nb, nIdx);
              }
              activeCount++;
            }
          }
          // South
          nIdx = curr + width;
          cost = costLut[moveCost[nIdx]];
          if (cost !== 0) {
            const nd = dist + cost;
            if (nd < integration[nIdx]) {
              integration[nIdx] = nd;
              const nb = nd & BUCKET_MASK;
              const nLen = bucketLen[nb];
              const nArr = buckets[nb];
              if (nLen < nArr.length) {
                nArr[nLen] = nIdx;
                bucketLen[nb] = nLen + 1;
              } else {
                this.pushBucket(nb, nIdx);
              }
              activeCount++;
            }
          }
          continue;
        }

        // Map edge fallback
        if (cx > 0) {
          const nIdx = curr - 1;
          const cost = costLut[moveCost[nIdx]];
          if (cost !== 0) {
            const nd = dist + cost;
            if (nd < integration[nIdx]) {
              integration[nIdx] = nd;
              this.pushBucket(nd & BUCKET_MASK, nIdx);
              activeCount++;
            }
          }
        }
        if (cx < wMinus1) {
          const nIdx = curr + 1;
          const cost = costLut[moveCost[nIdx]];
          if (cost !== 0) {
            const nd = dist + cost;
            if (nd < integration[nIdx]) {
              integration[nIdx] = nd;
              this.pushBucket(nd & BUCKET_MASK, nIdx);
              activeCount++;
            }
          }
        }
        if (cy > 0) {
          const nIdx = curr - width;
          const cost = costLut[moveCost[nIdx]];
          if (cost !== 0) {
            const nd = dist + cost;
            if (nd < integration[nIdx]) {
              integration[nIdx] = nd;
              this.pushBucket(nd & BUCKET_MASK, nIdx);
              activeCount++;
            }
          }
        }
        if (cy < hMinus1) {
          const nIdx = curr + width;
          const cost = costLut[moveCost[nIdx]];
          if (cost !== 0) {
            const nd = dist + cost;
            if (nd < integration[nIdx]) {
              integration[nIdx] = nd;
              this.pushBucket(nd & BUCKET_MASK, nIdx);
              activeCount++;
            }
          }
        }
      }

      dist++;
    }

    this.computeVectors(moveCost, minActiveX, maxActiveX, minActiveY, maxActiveY);
  }

  private computeVectors(
    moveCost: Uint8Array,
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
  ): void {
    const { width, height, integration, flowX, flowY } = this;
    flowX.fill(0);
    flowY.fill(0);
    if (maxX < minX || maxY < minY) return;

    const wMinus1 = width - 1;
    const hMinus1 = height - 1;

    // Fast branch-free interior bounding box when active land sits inside the ocean moat
    const intMinX = minX > 0 ? minX : 1;
    const intMaxX = maxX < wMinus1 ? maxX : wMinus1 - 1;
    const intMinY = minY > 0 ? minY : 1;
    const intMaxY = maxY < hMinus1 ? maxY : hMinus1 - 1;

    for (let y = intMinY; y <= intMaxY; y++) {
      const rowOff = y * width;
      for (let x = intMinX; x <= intMaxX; x++) {
        const idx = rowOff + x;
        const curD = integration[idx];
        if (curD >= FLOW_INF) continue;

        let bestD = curD;
        let vx = 0;
        let vy = 0;

        const idxW = idx - 1;
        const idxE = idx + 1;
        const idxN = idx - width;
        const idxS = idx + width;

        const dW = integration[idxW];
        const dE = integration[idxE];
        const dN = integration[idxN];
        const dS = integration[idxS];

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
        const openN = dN < FLOW_INF && moveCost[idxN] <= MOVE_COST_SHALLOW_FORD;
        const openS = dS < FLOW_INF && moveCost[idxS] <= MOVE_COST_SHALLOW_FORD;
        if (openN || openS) {
          const openW = dW < FLOW_INF && moveCost[idxW] <= MOVE_COST_SHALLOW_FORD;
          const openE = dE < FLOW_INF && moveCost[idxE] <= MOVE_COST_SHALLOW_FORD;

          if (openN) {
            if (openW) {
              const d = integration[idxN - 1];
              if (d < bestD) {
                bestD = d;
                vx = -INV_SQRT2;
                vy = -INV_SQRT2;
              }
            }
            if (openE) {
              const d = integration[idxN + 1];
              if (d < bestD) {
                bestD = d;
                vx = INV_SQRT2;
                vy = -INV_SQRT2;
              }
            }
          }
          if (openS) {
            if (openW) {
              const d = integration[idxS - 1];
              if (d < bestD) {
                bestD = d;
                vx = -INV_SQRT2;
                vy = INV_SQRT2;
              }
            }
            if (openE) {
              const d = integration[idxS + 1];
              if (d < bestD) {
                bestD = d;
                vx = INV_SQRT2;
                vy = INV_SQRT2;
              }
            }
          }
        }

        flowX[idx] = vx;
        flowY[idx] = vy;
      }
    }

    // Handle outer 1-tile map border only if reachable tiles ever touched the map edge
    if (minX === 0 || maxX === wMinus1 || minY === 0 || maxY === hMinus1) {
      for (let y = minY; y <= maxY; y++) {
        const isEdgeY = y === 0 || y === hMinus1;
        const rowOff = y * width;
        for (let x = minX; x <= maxX; x++) {
          if (!isEdgeY && x > 0 && x < wMinus1) continue;
          const idx = rowOff + x;
          const curD = integration[idx];
          if (curD >= FLOW_INF) continue;

          let bestD = curD;
          let vx = 0;
          let vy = 0;
          const dW = x > 0 ? integration[idx - 1] : FLOW_INF;
          const dE = x < wMinus1 ? integration[idx + 1] : FLOW_INF;
          const dN = y > 0 ? integration[idx - width] : FLOW_INF;
          const dS = y < hMinus1 ? integration[idx + width] : FLOW_INF;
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
          flowX[idx] = vx;
          flowY[idx] = vy;
        }
      }
    }
  }

  /**
   * Zero-allocation bilinear flow sample writing directly into caller's scratch `out` struct.
   * Skips impassable corner tiles so ocean/cliff zero vectors never distort shoreline steering.
   */
  sampleInto(wx: number, wy: number, out: FlowSample): void {
    const { width, height, integration, flowX, flowY } = this;
    const fx = wx - 0.5;
    const fy = wy - 0.5;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const x1 = x0 + 1;
    const y1 = y0 + 1;
    const u = fx - x0;
    const v = fy - y0;
    const omU = 1 - u;
    const omV = 1 - v;

    let sumX = 0;
    let sumY = 0;
    let sumD = 0;
    let wTotal = 0;

    // Corner (x0, y0)
    if (x0 >= 0 && x0 < width && y0 >= 0 && y0 < height) {
      const w = omU * omV;
      if (w > 0) {
        const idx = y0 * width + x0;
        const d = integration[idx];
        if (d < FLOW_INF) {
          sumX += flowX[idx] * w;
          sumY += flowY[idx] * w;
          sumD += d * w;
          wTotal += w;
        }
      }
    }

    // Corner (x1, y0)
    if (x1 >= 0 && x1 < width && y0 >= 0 && y0 < height) {
      const w = u * omV;
      if (w > 0) {
        const idx = y0 * width + x1;
        const d = integration[idx];
        if (d < FLOW_INF) {
          sumX += flowX[idx] * w;
          sumY += flowY[idx] * w;
          sumD += d * w;
          wTotal += w;
        }
      }
    }

    // Corner (x0, y1)
    if (x0 >= 0 && x0 < width && y1 >= 0 && y1 < height) {
      const w = omU * v;
      if (w > 0) {
        const idx = y1 * width + x0;
        const d = integration[idx];
        if (d < FLOW_INF) {
          sumX += flowX[idx] * w;
          sumY += flowY[idx] * w;
          sumD += d * w;
          wTotal += w;
        }
      }
    }

    // Corner (x1, y1)
    if (x1 >= 0 && x1 < width && y1 >= 0 && y1 < height) {
      const w = u * v;
      if (w > 0) {
        const idx = y1 * width + x1;
        const d = integration[idx];
        if (d < FLOW_INF) {
          sumX += flowX[idx] * w;
          sumY += flowY[idx] * w;
          sumD += d * w;
          wTotal += w;
        }
      }
    }

    if (wTotal <= 1e-6) {
      const tx = wx < 0 ? 0 : wx >= width ? width - 1 : Math.floor(wx);
      const ty = wy < 0 ? 0 : wy >= height ? height - 1 : Math.floor(wy);
      const idx = ty * width + tx;
      const d = integration[idx];
      if (d >= FLOW_INF) {
        out.vx = 0;
        out.vy = 0;
        out.dist = FLOW_INF;
        return;
      }
      out.vx = flowX[idx];
      out.vy = flowY[idx];
      out.dist = d;
      return;
    }

    const invW = 1 / wTotal;
    const avgX = sumX * invW;
    const avgY = sumY * invW;
    const avgD = sumD * invW;
    const magSq = avgX * avgX + avgY * avgY;

    if (magSq < 1e-10) {
      out.vx = 0;
      out.vy = 0;
      out.dist = avgD;
      return;
    }

    const invMag = 1 / Math.sqrt(magSq);
    out.vx = avgX * invMag;
    out.vy = avgY * invMag;
    out.dist = avgD;
  }

  /**
   * Compatibility wrapper returning a new `FlowSample`.
   * Prefer `sampleInto(wx, wy, out)` in 60 Hz simulation loops to avoid heap allocations.
   */
  sample(wx: number, wy: number): FlowSample {
    const out: FlowSample = { vx: 0, vy: 0, dist: FLOW_INF };
    this.sampleInto(wx, wy, out);
    return out;
  }
}
