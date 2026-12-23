import { CABIN_TILES, COLS, FOREST_GATES, GameState, ROWS, Tile } from './types.ts';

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

const CABIN_CENTER_X = 4.5;
const CABIN_CENTER_Y = 5.0;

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

export function computeFlowField(
  state: GameState,
  extraBlockedCol?: number,
  extraBlockedRow?: number,
): FlowField {
  const dist: number[][] = [];
  const visited: boolean[][] = [];

  for (let r = 0; r < ROWS; r++) {
    dist.push(new Array<number>(COLS).fill(Infinity));
    visited.push(new Array<boolean>(COLS).fill(false));
  }

  const queue: Array<{ col: number; row: number; d: number }> = [];

  for (const cabinTile of CABIN_TILES) {
    dist[cabinTile.row][cabinTile.col] = 0;
    queue.push({ col: cabinTile.col, row: cabinTile.row, d: 0 });
  }

  while (queue.length > 0) {
    // 9x11 = 99 tiles max: linear min-extract is fast, tiny, and deterministic
    let bestIdx = 0;
    for (let i = 1; i < queue.length; i++) {
      if (queue[i].d < queue[bestIdx].d) {
        bestIdx = i;
      }
    }
    const current = queue[bestIdx];
    queue[bestIdx] = queue[queue.length - 1];
    queue.pop();

    if (visited[current.row][current.col]) {
      continue;
    }
    visited[current.row][current.col] = true;

    for (const [dc, dr] of CARDINAL_DIRS) {
      const nc = current.col + dc;
      const nr = current.row + dr;
      if (nc < 0 || nc >= COLS || nr < 0 || nr >= ROWS) {
        continue;
      }
      if (visited[nr][nc]) {
        continue;
      }

      const neighborTile = state.tiles[nr][nc];
      const cost = getTileTraversalCost(neighborTile, extraBlockedCol, extraBlockedRow);
      if (!Number.isFinite(cost)) {
        continue;
      }

      const candidateDist = current.d + cost;
      if (candidateDist < dist[nr][nc]) {
        dist[nr][nc] = candidateDist;
        queue.push({ col: nc, row: nr, d: candidateDist });
      }
    }
  }

  return { cols: COLS, rows: ROWS, dist };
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
    const tieBreak = Math.hypot(nc + 0.5 - CABIN_CENTER_X, nr + 0.5 - CABIN_CENTER_Y);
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
    targetX = CABIN_CENTER_X;
    targetY = CABIN_CENTER_Y;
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

export function getNextMoveVector(field: FlowField, x: number, y: number): { dx: number; dy: number } {
  const step = getNextMoveStep(field, x, y);
  return { dx: step.dx, dy: step.dy };
}
