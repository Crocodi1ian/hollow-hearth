import { CABIN_BOUNDS, CABIN_TILES, COLS, FOREST_GATES, GameState, ROWS, Tile } from './types.ts';

export interface FlowField {
  cols: number;
  rows: number;
  dist: number[][];
}

export interface MoveStep {
  dx: number;
  dy: number;
  targetCol: number;
  targetRow: number;
}

const CARDINAL_DIRS: readonly [number, number][] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

const TOTAL_CELLS = COLS * ROWS;

interface CachedFlowEntry {
  gridVersion: number;
  topologyHash: number;
  field: FlowField;
}

const flowFieldCache = new WeakMap<GameState, CachedFlowEntry>();

function getTileTraversalCost(
  tile: Tile,
  extraBlockedCol?: number,
  extraBlockedRow?: number,
): number {
  if (tile.col === extraBlockedCol && tile.row === extraBlockedRow) {
    return Infinity;
  }
  if (tile.kind === 'cabin') {
    return 0;
  }
  if (tile.kind === 'forest') {
    return Infinity;
  }
  if (tile.landmark !== null) {
    return Infinity;
  }
  if (tile.structure !== null) {
    if (tile.structure.type === 'fence') {
      return 7;
    }
    return Infinity;
  }
  if (tile.obstacle !== null) {
    return 3;
  }
  return 1;
}

function computeTopologyHash(state: GameState): number {
  let hash = 2166136261 >>> 0;
  const tiles = state.tiles;
  for (let r = 0; r < ROWS; r++) {
    const row = tiles[r];
    for (let c = 0; c < COLS; c++) {
      const t = row[c];
      let code = 1;
      if (t.kind === 'cabin') code = 0;
      else if (t.kind === 'forest' || t.landmark !== null) code = 4;
      else if (t.structure !== null) code = t.structure.type === 'fence' ? 3 : 4;
      else if (t.obstacle !== null) code = 2;
      hash ^= code;
      hash = Math.imul(hash, 16777619) >>> 0;
    }
  }
  return hash;
}

// Flat typed-array binary min-heap for deterministic, allocation-light Dijkstra
class MinHeap {
  private readonly nodes: Int32Array;
  private readonly dists: Float64Array;
  private size = 0;

  constructor(capacity: number) {
    this.nodes = new Int32Array(capacity);
    this.dists = new Float64Array(capacity);
  }

  get length(): number {
    return this.size;
  }

  push(node: number, dist: number): void {
    let i = this.size++;
    const nodes = this.nodes;
    const dists = this.dists;
    nodes[i] = node;
    dists[i] = dist;

    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (dists[parent] < dist || (dists[parent] === dist && nodes[parent] <= node)) {
        break;
      }
      nodes[i] = nodes[parent];
      dists[i] = dists[parent];
      i = parent;
    }
    nodes[i] = node;
    dists[i] = dist;
  }

  pop(): { node: number; dist: number } {
    const nodes = this.nodes;
    const dists = this.dists;
    const topNode = nodes[0];
    const topDist = dists[0];
    const lastIdx = --this.size;

    if (lastIdx > 0) {
      const moveNode = nodes[lastIdx];
      const moveDist = dists[lastIdx];
      let i = 0;
      const half = lastIdx >> 1;
      while (i < half) {
        let child = (i << 1) + 1;
        const right = child + 1;
        if (
          right < lastIdx &&
          (dists[right] < dists[child] ||
            (dists[right] === dists[child] && nodes[right] < nodes[child]))
        ) {
          child = right;
        }
        if (
          moveDist < dists[child] ||
          (moveDist === dists[child] && moveNode <= nodes[child])
        ) {
          break;
        }
        nodes[i] = nodes[child];
        dists[i] = dists[child];
        i = child;
      }
      nodes[i] = moveNode;
      dists[i] = moveDist;
    }

    return { node: topNode, dist: topDist };
  }
}

export function computeFlowField(
  state: GameState,
  extraBlockedCol?: number,
  extraBlockedRow?: number,
): FlowField {
  const flatDist = new Float64Array(TOTAL_CELLS);
  flatDist.fill(Infinity);
  const visited = new Uint8Array(TOTAL_CELLS);
  const heap = new MinHeap(TOTAL_CELLS * 4);

  for (const cabinTile of CABIN_TILES) {
    const idx = cabinTile.row * COLS + cabinTile.col;
    flatDist[idx] = 0;
    heap.push(idx, 0);
  }

  while (heap.length > 0) {
    const { node, dist: currentDist } = heap.pop();
    if (visited[node]) {
      continue;
    }
    visited[node] = 1;

    const col = node % COLS;
    const row = (node - col) / COLS;

    for (const [dc, dr] of CARDINAL_DIRS) {
      const nc = col + dc;
      const nr = row + dr;
      if (nc < 0 || nc >= COLS || nr < 0 || nr >= ROWS) {
        continue;
      }
      const nIdx = nr * COLS + nc;
      if (visited[nIdx]) {
        continue;
      }

      const neighborTile = state.tiles[nr][nc];
      const cost = getTileTraversalCost(neighborTile, extraBlockedCol, extraBlockedRow);
      if (!Number.isFinite(cost)) {
        continue;
      }

      const candidateDist = currentDist + cost;
      if (candidateDist < flatDist[nIdx]) {
        flatDist[nIdx] = candidateDist;
        heap.push(nIdx, candidateDist);
      }
    }
  }

  const dist: number[][] = new Array(ROWS);
  for (let r = 0; r < ROWS; r++) {
    const rowArr = new Array<number>(COLS);
    const offset = r * COLS;
    for (let c = 0; c < COLS; c++) {
      rowArr[c] = flatDist[offset + c];
    }
    dist[r] = rowArr;
  }

  return { cols: COLS, rows: ROWS, dist };
}

export function getCachedFlowField(state: GameState): FlowField {
  const cached = flowFieldCache.get(state);
  const topologyHash = computeTopologyHash(state);
  if (
    cached &&
    cached.gridVersion === state.gridVersion &&
    cached.topologyHash === topologyHash
  ) {
    return cached.field;
  }

  const field = computeFlowField(state);
  flowFieldCache.set(state, {
    gridVersion: state.gridVersion,
    topologyHash,
    field,
  });
  return field;
}

export function invalidateFlowFieldCache(state: GameState): void {
  state.gridVersion += 1;
  flowFieldCache.delete(state);
}

export function wouldBlockAnyGate(state: GameState, col: number, row: number): boolean {
  const field = computeFlowField(state, col, row);
  for (const gate of FOREST_GATES) {
    if (!Number.isFinite(field.dist[gate.row][gate.col])) {
      return true;
    }
  }
  return false;
}

export function getNextMoveStep(field: FlowField, x: number, y: number): MoveStep {
  const col = Math.max(0, Math.min(field.cols - 1, Math.floor(x)));
  const row = Math.max(0, Math.min(field.rows - 1, Math.floor(y)));

  if (field.dist[row][col] === 0) {
    return { dx: 0, dy: 0, targetCol: col, targetRow: row };
  }

  let bestCol = col;
  let bestRow = row;
  let bestDist = Infinity;
  let bestCabinTieBreak = Infinity;

  for (const [dc, dr] of CARDINAL_DIRS) {
    const nc = col + dc;
    const nr = row + dr;
    if (nc < 0 || nc >= field.cols || nr < 0 || nr >= field.rows) {
      continue;
    }
    const nd = field.dist[nr][nc];
    if (!Number.isFinite(nd)) {
      continue;
    }
    const tieBreak = Math.hypot(
      nc + 0.5 - CABIN_BOUNDS.centerX,
      nr + 0.5 - CABIN_BOUNDS.centerY,
    );
    if (nd < bestDist || (nd === bestDist && tieBreak < bestCabinTieBreak)) {
      bestDist = nd;
      bestCabinTieBreak = tieBreak;
      bestCol = nc;
      bestRow = nr;
    }
  }

  let targetX: number;
  let targetY: number;

  if (!Number.isFinite(bestDist)) {
    // Fallback toward cabin center so an isolated entity never freezes or outputs NaN
    targetX = CABIN_BOUNDS.centerX;
    targetY = CABIN_BOUNDS.centerY;
  } else {
    targetX = bestCol + 0.5;
    targetY = bestRow + 0.5;
  }

  const vx = targetX - x;
  const vy = targetY - y;
  const len = Math.hypot(vx, vy);

  if (len < 1e-6) {
    return { dx: 0, dy: 0, targetCol: bestCol, targetRow: bestRow };
  }

  return {
    dx: vx / len,
    dy: vy / len,
    targetCol: bestCol,
    targetRow: bestRow,
  };
}

export function getNextMoveVector(
  field: FlowField,
  x: number,
  y: number,
): { dx: number; dy: number } {
  const step = getNextMoveStep(field, x, y);
  return { dx: step.dx, dy: step.dy };
}

export function traceFlowPath(
  field: FlowField,
  startCol: number,
  startRow: number,
): Array<{ x: number; y: number }> {
  const points: Array<{ x: number; y: number }> = [];
  let col = Math.max(0, Math.min(field.cols - 1, startCol));
  let row = Math.max(0, Math.min(field.rows - 1, startRow));
  const seen = new Set<number>();

  for (let steps = 0; steps < TOTAL_CELLS; steps++) {
    const key = row * field.cols + col;
    if (seen.has(key)) break;
    seen.add(key);

    points.push({ x: col + 0.5, y: row + 0.5 });

    if (field.dist[row][col] === 0) {
      break;
    }

    const next = getNextMoveStep(field, col + 0.5, row + 0.5);
    if (next.targetCol === col && next.targetRow === row) {
      break;
    }
    col = next.targetCol;
    row = next.targetRow;
  }

  return points;
}
