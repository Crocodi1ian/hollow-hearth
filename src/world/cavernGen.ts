import type { ContentRegistries } from '../content/registry.ts';
import type { SeededRng } from '../core/prng.ts';
import type { CavernBiomeId, ObstacleKind } from '../core/types.ts';
import { isFreshwaterTerrainId, isWalkableTerrainId } from './autotile.ts';
import { OpenSimplex2S } from './noise.ts';
import {
  allocateCavernGrid,
  CAVERN_BIOME_INDEX_TO_ID,
  DIRTY_CAVERN,
  MOVE_COST_IMPASSABLE,
  MOVE_COST_NORMAL,
  MOVE_COST_SHALLOW_FORD,
  TerrainId,
  type CavePortal,
  type CavernGrid,
  type GeneratedObstaclePlacement,
  type GeneratedShrinePlacement,
  type WorldGrid,
} from './types.ts';

export const CAVERN_SOLID_ROCK = 0;
export const CAVERN_CRYSTAL_GROTTO = 1;
export const CAVERN_MYCELIUM_HOLLOW = 2;
export const CAVERN_THERMAL_SPRING = 3;
export const CAVERN_BAT_ROOST = 4;
export const CAVERN_DEEPHEART_SANCTUM = 5;

const PORTAL_NAMES: readonly string[] = [
  'Amethyst Rift Mouth',
  'Glowcap Archway',
  'Obsidian Hollow Gate',
  'Steaming Basalt Vent',
  'Moonbat Cavern Arch',
];

const CARDINAL_DX = [0, 1, 0, -1] as const;
const CARDINAL_DY = [-1, 0, 1, 0] as const;

interface CavernChamber {
  readonly id: number;
  readonly cx: number;
  readonly cy: number;
  readonly rx: number;
  readonly ry: number;
  biomeIndex: number;
  readonly isPortalRoom: boolean;
}

export interface CavernGenerationResult {
  readonly cavern: CavernGrid;
  readonly portals: CavePortal[];
  readonly cavernShrine: GeneratedShrinePlacement;
  readonly cavernObstacles: GeneratedObstaclePlacement[];
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Digital-topology simple-point check on the cavern 8-ring so subterranean obstacles never create chokepoints. */
function canPlaceCavernObstacleSafely(
  cavern: CavernGrid,
  blocked: Uint8Array,
  tx: number,
  ty: number,
): boolean {
  const { width, height, solid, moveCost } = cavern;
  const ringOffsets: readonly [number, number][] = [
    [0, -1],
    [1, -1],
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
    [-1, 0],
    [-1, -1],
  ];

  let walkableCardinals = 0;
  let transitions = 0;
  let prevOpen = false;
  let firstOpen = false;

  for (let i = 0; i < 8; i++) {
    const nx = tx + ringOffsets[i][0];
    const ny = ty + ringOffsets[i][1];
    let open = false;
    if (nx >= 0 && ny >= 0 && nx < width && ny < height) {
      const nIdx = ny * width + nx;
      open = solid[nIdx] === 0 && moveCost[nIdx] < MOVE_COST_IMPASSABLE && blocked[nIdx] === 0;
    }
    if ((i & 1) === 0 && open) walkableCardinals++;
    if (i === 0) {
      firstOpen = open;
    } else if (open !== prevOpen) {
      transitions++;
    }
    prevOpen = open;
  }
  if (firstOpen !== prevOpen) transitions++;

  return walkableCardinals >= 2 && transitions <= 2;
}

/**
 * Pass 5 Stacked Subterranean Cavern Generator:
 * - Places 3–5 sculpted `CavePortal` entrances into hills & mountain cliffs (`elevation >= 3.0m`)
 *   with guaranteed walkable `surfaceExitTx/Ty` and downhill `facingAngle`.
 * - Carves 6–10 vaulted chambers connected via Prim's MST + 2 loop tunnels smoothed with 3× 4-5 CA.
 * - Assigns all 5 subterranean zones (`crystal_grotto`, `mycelium_hollow`, `thermal_spring`,
 *   `bat_roost`, and 1 `deepheart_sanctum` beneath the Obsidian Mountains).
 * - Populates thermal pools (`cavern.waterDepth`), initial static crystal `lightField`,
 *   `deepheart_sanctum` shrine (`layer: 1`), and subterranean obstacles (`layer: 1`).
 */
export function generateCaverns(
  grid: WorldGrid,
  cabinCenterX: number,
  cabinCenterY: number,
  content: ContentRegistries,
  rng: SeededRng,
): CavernGenerationResult {
  const { width, height, elevation, slope, terrainId, coastalDist } = grid;
  const size = width * height;
  const cavern = allocateCavernGrid(width, height);
  const cavernNoise = new OpenSimplex2S(rng);

  const portalTarget = width <= 64 ? 3 : width >= 128 ? 5 : 4;
  const chamberTarget = width <= 64 ? 6 : width <= 80 ? 8 : width <= 96 ? 9 : 10;
  const margin = 8;

  // ═══════════════════════════════════════════════════════════════════════════
  // 5A. Select 3–5 Sculpted Surface Cave Mouths into Hills / Mountain Cliffs
  // ═══════════════════════════════════════════════════════════════════════════
  interface PortalCandidate {
    tx: number;
    ty: number;
    exitTx: number;
    exitTy: number;
    score: number;
    distCabin: number;
  }

  const portalCandidates: PortalCandidate[] = [];
  for (let y = margin; y < height - margin; y++) {
    const rowOff = y * width;
    for (let x = margin; x < width - margin; x++) {
      const idx = rowOff + x;
      const h = elevation[idx];
      if (h < 3.0) continue;
      if (coastalDist[idx] < 4) continue;
      const t = terrainId[idx];
      if (t <= TerrainId.SHALLOW_WATER || isFreshwaterTerrainId(t)) continue;

      const distCabin = Math.hypot(x + 0.5 - cabinCenterX, y + 0.5 - cabinCenterY);
      if (distCabin < 10.5) continue;

      // Find the best downhill dry-land cardinal exit landing tile right outside the archway
      let bestEx = -1;
      let bestEy = -1;
      let bestExitScore = -Infinity;

      for (let d = 0; d < 4; d++) {
        const ex = x + CARDINAL_DX[d];
        const ey = y + CARDINAL_DY[d];
        if (ex < margin - 1 || ex >= width - margin + 1 || ey < margin - 1 || ey >= height - margin + 1) {
          continue;
        }
        const eIdx = ey * width + ex;
        const et = terrainId[eIdx];
        if (et <= TerrainId.SHALLOW_WATER || isFreshwaterTerrainId(et)) continue;
        const eh = elevation[eIdx];
        if (eh < 0.45) continue;

        const drop = h - eh;
        const exScore = drop * 2.2 - slope[eIdx] * 2.5 + (isWalkableTerrainId(et) ? 2.0 : 0);
        if (exScore > bestExitScore) {
          bestExitScore = exScore;
          bestEx = ex;
          bestEy = ey;
        }
      }

      if (bestEx < 0) continue;

      // Prefer authentic hillside & mountain-flank faces (3.0..7.8m) rather than isolated 12m spire needles
      const sVal = slope[idx];
      const cliffBonus = sVal >= 0.35 && sVal <= 1.15 ? 3.5 : sVal >= 0.2 ? 1.5 : 0;
      const elevBonus = h <= 7.8 ? clamp((h - 3.0) * 0.55, 0, 2.8) : -((h - 7.8) * 1.4);
      const score = cliffBonus + elevBonus + bestExitScore + rng.range(0, 1.5);
      portalCandidates.push({ tx: x, ty: y, exitTx: bestEx, exitTy: bestEy, score, distCabin });
    }
  }

  portalCandidates.sort((a, b) => b.score - a.score);

  const selectedPortals: PortalCandidate[] = [];

  // Pick Portal #1 at an inviting mid-range discovery distance (r = 11..23) from Cabin if available
  let starterPortal: PortalCandidate | null = null;
  for (let i = 0; i < portalCandidates.length; i++) {
    const c = portalCandidates[i];
    if (c.distCabin >= 11.0 && c.distCabin <= 23.5) {
      starterPortal = c;
      break;
    }
  }
  if (starterPortal) {
    selectedPortals.push(starterPortal);
  }

  const minPortalSpacing = Math.max(11, Math.floor(width * 0.17));
  for (const spacing of [minPortalSpacing, Math.floor(minPortalSpacing * 0.65), 7]) {
    const minSq = spacing * spacing;
    for (let i = 0; i < portalCandidates.length && selectedPortals.length < portalTarget; i++) {
      const c = portalCandidates[i];
      let farEnough = true;
      for (let p = 0; p < selectedPortals.length; p++) {
        const dx = c.tx - selectedPortals[p].tx;
        const dy = c.ty - selectedPortals[p].ty;
        if (dx * dx + dy * dy < minSq) {
          farEnough = false;
          break;
        }
      }
      if (farEnough) {
        selectedPortals.push(c);
      }
    }
    if (selectedPortals.length >= portalTarget) break;
  }

  // Ultra-safe fallback: sculpt hillside portal sites if fewer than 3 high-elevation spots existed
  let fallbackAngle = rng.range(0, Math.PI * 2);
  while (selectedPortals.length < 3) {
    const rad = Math.min(width * 0.28, 16 + selectedPortals.length * 4);
    const tx = clamp(Math.round(cabinCenterX + Math.cos(fallbackAngle) * rad), margin, width - margin - 1);
    const ty = clamp(Math.round(cabinCenterY + Math.sin(fallbackAngle) * rad), margin, height - margin - 1);
    const idx = ty * width + tx;
    elevation[idx] = Math.max(elevation[idx], 3.5);
    const ex = clamp(tx + (tx > cabinCenterX ? -1 : 1), margin - 1, width - margin);
    const ey = ty;
    selectedPortals.push({ tx, ty, exitTx: ex, exitTy: ey, score: 1, distCabin: rad });
    fallbackAngle += (Math.PI * 2) / 3;
  }

  // Ensure every portal's landing exit tile is dry walkable terrain & stamp surface cavePortalAt
  const portals: CavePortal[] = [];
  for (let i = 0; i < selectedPortals.length; i++) {
    const sp = selectedPortals[i];
    const portalId = i + 1;
    const sIdx = sp.ty * width + sp.tx;
    const eIdx = sp.exitTy * width + sp.exitTx;

    // Guarantee portal rock face is >= 3.0m and exit tile is gentle walkable dry ground
    if (elevation[sIdx] < 3.0) elevation[sIdx] = 3.2;
    if (!isWalkableTerrainId(terrainId[eIdx])) {
      terrainId[eIdx] = TerrainId.BASALT_CRAG;
    }
    // Smooth exit elevation gently near portal threshold so archway looks grounded and walkable
    const exitTargetH = clamp(elevation[eIdx], 0.8, elevation[sIdx] - 0.15);
    elevation[eIdx] = exitTargetH;
    grid.moveCost[eIdx] = MOVE_COST_NORMAL;
    grid.cavePortalAt[sIdx] = portalId;
    cavern.portalAt[sIdx] = portalId;

    const facingAngle = Math.atan2(sp.exitTy - sp.ty, sp.exitTx - sp.tx);
    portals.push({
      id: portalId,
      name: PORTAL_NAMES[i % PORTAL_NAMES.length],
      surfaceTx: sp.tx,
      surfaceTy: sp.ty,
      surfaceExitTx: sp.exitTx,
      surfaceExitTy: sp.exitTy,
      cavernTx: sp.tx,
      cavernTy: sp.ty,
      facingAngle,
      cavernBiome: 'crystal_grotto',
      discovered: false,
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 5B. Place 6–10 Vaulted Subterranean Chambers (incl. Deepheart under Mountains)
  // ═══════════════════════════════════════════════════════════════════════════
  const chambers: CavernChamber[] = [];

  // Chamber 0: Deepheart Crystal Sanctum deep beneath the Obsidian Mountains!
  let deepX = clamp(Math.floor(width * 0.5), margin + 2, width - margin - 3);
  let deepY = clamp(Math.floor(height * 0.5), margin + 2, height - margin - 3);
  let bestDeepScore = -Infinity;

  for (let y = margin + 1; y < height - margin - 1; y++) {
    const rowOff = y * width;
    for (let x = margin + 1; x < width - margin - 1; x++) {
      const idx = rowOff + x;
      if (coastalDist[idx] < 4) continue;
      const h = elevation[idx];
      if (h < 4.5) continue;

      let minPortalDist = Infinity;
      for (let p = 0; p < portals.length; p++) {
        const d = Math.hypot(x - portals[p].cavernTx, y - portals[p].cavernTy);
        if (d < minPortalDist) minPortalDist = d;
      }
      if (minPortalDist < 6.5) continue;

      const score = h * 2.5 + Math.min(minPortalDist, 18) * 0.6 + Math.min(coastalDist[idx], 10) * 0.4;
      if (score > bestDeepScore) {
        bestDeepScore = score;
        deepX = x;
        deepY = y;
      }
    }
  }

  // Fallback if mountain peak was very close to portals
  if (bestDeepScore === -Infinity) {
    let bestH = -Infinity;
    for (let y = margin + 1; y < height - margin - 1; y++) {
      for (let x = margin + 1; x < width - margin - 1; x++) {
        const idx = y * width + x;
        if (coastalDist[idx] < 3) continue;
        if (elevation[idx] > bestH && grid.cavePortalAt[idx] === 0) {
          bestH = elevation[idx];
          deepX = x;
          deepY = y;
        }
      }
    }
  }

  chambers.push({
    id: 0,
    cx: deepX,
    cy: deepY,
    rx: 4.5,
    ry: 4.5,
    biomeIndex: CAVERN_DEEPHEART_SANCTUM,
    isPortalRoom: false,
  });

  // Add a welcoming entry alcove chamber for each CavePortal
  for (let p = 0; p < portals.length; p++) {
    const portal = portals[p];
    chambers.push({
      id: chambers.length,
      cx: portal.cavernTx,
      cy: portal.cavernTy,
      rx: rng.range(3.0, 3.8),
      ry: rng.range(3.0, 3.8),
      biomeIndex: CAVERN_CRYSTAL_GROTTO,
      isPortalRoom: true,
    });
  }

  // Place additional interior chambers to reach chamberTarget (6..10 total)
  const minChamberSpacing = Math.max(8, Math.floor(width * 0.12));
  for (let attempt = 0; attempt < 260 && chambers.length < chamberTarget; attempt++) {
    const cx = rng.int(margin + 1, width - margin - 2);
    const cy = rng.int(margin + 1, height - margin - 2);
    const idx = cy * width + cx;
    if (coastalDist[idx] < 3 || elevation[idx] < 0.6) continue;

    let tooClose = false;
    const minDist = attempt < 150 ? minChamberSpacing : 6.5;
    for (let c = 0; c < chambers.length; c++) {
      const d = Math.hypot(cx - chambers[c].cx, cy - chambers[c].cy);
      if (d < minDist) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    chambers.push({
      id: chambers.length,
      cx,
      cy,
      rx: rng.range(3.4, 5.0),
      ry: rng.range(3.2, 4.8),
      biomeIndex: CAVERN_CRYSTAL_GROTTO,
      isPortalRoom: false,
    });
  }

  // Assign all 5 cavern zones with 100% presence guarantee!
  // Chamber 0 is always deepheart_sanctum (index 5).
  // Remaining chambers cover all 4 other zones (1..4) first, then weighted picks.
  const requiredZones = [
    CAVERN_CRYSTAL_GROTTO,
    CAVERN_MYCELIUM_HOLLOW,
    CAVERN_THERMAL_SPRING,
    CAVERN_BAT_ROOST,
  ];
  rng.shuffle(requiredZones);

  const extraPool = [
    CAVERN_CRYSTAL_GROTTO,
    CAVERN_MYCELIUM_HOLLOW,
    CAVERN_THERMAL_SPRING,
    CAVERN_BAT_ROOST,
    CAVERN_CRYSTAL_GROTTO,
    CAVERN_MYCELIUM_HOLLOW,
  ];

  for (let i = 1; i < chambers.length; i++) {
    if (i - 1 < requiredZones.length) {
      chambers[i].biomeIndex = requiredZones[i - 1];
    } else {
      chambers[i].biomeIndex = rng.pick(extraPool);
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 5C. Prim's MST + 2 Loop Tunnels + 3 Passes of 4-5 Cellular Automata
  // ═══════════════════════════════════════════════════════════════════════════
  const nCh = chambers.length;
  const inTree = new Uint8Array(nCh);
  const edgeUsed = new Uint8Array(nCh * nCh);
  const tunnelEdges: Array<[number, number]> = [];

  inTree[0] = 1;
  for (let step = 1; step < nCh; step++) {
    let bestU = -1;
    let bestV = -1;
    let bestD = Infinity;

    for (let u = 0; u < nCh; u++) {
      if (inTree[u] === 0) continue;
      for (let v = 0; v < nCh; v++) {
        if (inTree[v] !== 0) continue;
        const d = Math.hypot(chambers[u].cx - chambers[v].cx, chambers[u].cy - chambers[v].cy);
        if (d < bestD) {
          bestD = d;
          bestU = u;
          bestV = v;
        }
      }
    }

    if (bestU >= 0 && bestV >= 0) {
      inTree[bestV] = 1;
      edgeUsed[bestU * nCh + bestV] = 1;
      edgeUsed[bestV * nCh + bestU] = 1;
      tunnelEdges.push([bestU, bestV]);
    }
  }

  // Add 2 extra shortest non-MST loop tunnels so players explore satisfying circular loops
  const loopCandidates: Array<{ u: number; v: number; dist: number }> = [];
  for (let u = 0; u < nCh; u++) {
    for (let v = u + 1; v < nCh; v++) {
      if (edgeUsed[u * nCh + v] !== 0) continue;
      const dist = Math.hypot(chambers[u].cx - chambers[v].cx, chambers[u].cy - chambers[v].cy);
      loopCandidates.push({ u, v, dist });
    }
  }
  loopCandidates.sort((a, b) => a.dist - b.dist);
  const loopCount = Math.min(2, loopCandidates.length);
  for (let i = 0; i < loopCount; i++) {
    tunnelEdges.push([loopCandidates[i].u, loopCandidates[i].v]);
  }

  // Carve chambers & tunnels while marking a protected skeleton so CA never severs connectivity
  const protectedOpen = new Uint8Array(size);
  const solid = cavern.solid;
  solid.fill(1);

  const carveDisk = (cx: number, cy: number, rx: number, ry: number, protectRadius: number): void => {
    const rMax = Math.ceil(Math.max(rx, ry)) + 1;
    const minY = Math.max(margin - 1, Math.floor(cy) - rMax);
    const maxY = Math.min(height - margin, Math.ceil(cy) + rMax);
    const minX = Math.max(margin - 1, Math.floor(cx) - rMax);
    const maxX = Math.min(width - margin, Math.ceil(cx) + rMax);

    for (let y = minY; y <= maxY; y++) {
      const rowOff = y * width;
      const dy = (y - cy) / ry;
      for (let x = minX; x <= maxX; x++) {
        const dx = (x - cx) / rx;
        const wobble = cavernNoise.noise2D(x * 0.22, y * 0.22) * 0.22;
        const dNorm = Math.sqrt(dx * dx + dy * dy) + wobble;
        if (dNorm <= 1.0) {
          const idx = rowOff + x;
          solid[idx] = 0;
          if (Math.hypot(x - cx, y - cy) <= protectRadius) {
            protectedOpen[idx] = 1;
          }
        }
      }
    }
  };

  for (let i = 0; i < nCh; i++) {
    const ch = chambers[i];
    carveDisk(ch.cx, ch.cy, ch.rx, ch.ry, ch.isPortalRoom || i === 0 ? 2.2 : 1.6);
  }

  const carveTunnel = (x0: number, y0: number, x1: number, y1: number): void => {
    const dist = Math.max(1, Math.hypot(x1 - x0, y1 - y0));
    const steps = Math.ceil(dist * 2.2);
    const perpX = -(y1 - y0) / dist;
    const perpY = (x1 - x0) / dist;
    const bendAmp = Math.min(2.6, dist * 0.14) * rng.range(-1, 1);

    let prevX = Math.round(x0);
    let prevY = Math.round(y0);

    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const bend = Math.sin(t * Math.PI) * bendAmp;
      const fx = x0 + (x1 - x0) * t + perpX * bend;
      const fy = y0 + (y1 - y0) * t + perpY * bend;
      const tx = clamp(Math.round(fx), margin - 1, width - margin);
      const ty = clamp(Math.round(fy), margin - 1, height - margin);

      // Ensure 4-connected orthogonal step between consecutive centerline tiles (no diagonal leaks!)
      if (tx !== prevX && ty !== prevY) {
        const bridgeIdx = prevY * width + tx;
        solid[bridgeIdx] = 0;
        protectedOpen[bridgeIdx] = 1;
      }

      for (let oy = -1; oy <= 1; oy++) {
        const ny = ty + oy;
        if (ny < margin - 1 || ny > height - margin) continue;
        for (let ox = -1; ox <= 1; ox++) {
          const nx = tx + ox;
          if (nx < margin - 1 || nx > width - margin) continue;
          const idx = ny * width + nx;
          if (Math.abs(ox) + Math.abs(oy) <= 1) {
            solid[idx] = 0;
            if (ox === 0 && oy === 0) {
              protectedOpen[idx] = 1;
            }
          } else if (rng.chance(0.55)) {
            solid[idx] = 0;
          }
        }
      }

      prevX = tx;
      prevY = ty;
    }
  };

  for (let e = 0; e < tunnelEdges.length; e++) {
    const a = chambers[tunnelEdges[e][0]];
    const b = chambers[tunnelEdges[e][1]];
    carveTunnel(a.cx, a.cy, b.cx, b.cy);
  }

  // 3 Passes of 4-5 Cellular Automata smoothing for organic vaulted cave walls
  const nextSolid = new Uint8Array(size);
  for (let pass = 0; pass < 3; pass++) {
    nextSolid.set(solid);
    for (let y = margin - 1; y <= height - margin; y++) {
      const rowOff = y * width;
      for (let x = margin - 1; x <= width - margin; x++) {
        const idx = rowOff + x;
        if (protectedOpen[idx] !== 0) {
          nextSolid[idx] = 0;
          continue;
        }
        let wallNeighbors = 0;
        for (let oy = -1; oy <= 1; oy++) {
          const nRow = (y + oy) * width;
          for (let ox = -1; ox <= 1; ox++) {
            if (ox === 0 && oy === 0) continue;
            if (solid[nRow + x + ox] !== 0) wallNeighbors++;
          }
        }
        if (solid[idx] !== 0) {
          nextSolid[idx] = wallNeighbors >= 4 ? 1 : 0;
        } else {
          nextSolid[idx] = wallNeighbors >= 5 ? 1 : 0;
        }
      }
    }
    solid.set(nextSolid);
  }

  // Guarantee 100% single-component cavern connectivity via BFS from Deepheart Sanctum
  const visited = new Uint8Array(size);
  const queue = new Int32Array(size);
  const rootIdx = chambers[0].cy * width + chambers[0].cx;
  solid[rootIdx] = 0;
  let qHead = 0;
  let qTail = 0;
  visited[rootIdx] = 1;
  queue[qTail++] = rootIdx;

  while (qHead < qTail) {
    const curr = queue[qHead++];
    const cx = curr % width;
    const cy = (curr / width) | 0;
    if (cx > 0 && visited[curr - 1] === 0 && solid[curr - 1] === 0) {
      visited[curr - 1] = 1;
      queue[qTail++] = curr - 1;
    }
    if (cx + 1 < width && visited[curr + 1] === 0 && solid[curr + 1] === 0) {
      visited[curr + 1] = 1;
      queue[qTail++] = curr + 1;
    }
    if (cy > 0 && visited[curr - width] === 0 && solid[curr - width] === 0) {
      visited[curr - width] = 1;
      queue[qTail++] = curr - width;
    }
    if (cy + 1 < height && visited[curr + width] === 0 && solid[curr + width] === 0) {
      visited[curr + width] = 1;
      queue[qTail++] = curr + width;
    }
  }

  // Seal any stray disconnected rock bubbles back to solid rock
  for (let i = 0; i < size; i++) {
    if (solid[i] === 0 && visited[i] === 0) {
      solid[i] = 1;
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 5D. Distance-to-Wall Vaults, 5 Cavern Biomes, Floor/Ceiling, Pools & Light
  // ═══════════════════════════════════════════════════════════════════════════
  const wallDist = new Uint8Array(size);
  wallDist.fill(255);
  qHead = 0;
  qTail = 0;
  for (let i = 0; i < size; i++) {
    if (solid[i] !== 0) {
      wallDist[i] = 0;
      queue[qTail++] = i;
    }
  }
  while (qHead < qTail) {
    const curr = queue[qHead++];
    const nd = wallDist[curr] + 1;
    if (nd >= 16) continue;
    const cx = curr % width;
    const cy = (curr / width) | 0;
    if (cx > 0 && wallDist[curr - 1] > nd) {
      wallDist[curr - 1] = nd;
      queue[qTail++] = curr - 1;
    }
    if (cx + 1 < width && wallDist[curr + 1] > nd) {
      wallDist[curr + 1] = nd;
      queue[qTail++] = curr + 1;
    }
    if (cy > 0 && wallDist[curr - width] > nd) {
      wallDist[curr - width] = nd;
      queue[qTail++] = curr - width;
    }
    if (cy + 1 < height && wallDist[curr + width] > nd) {
      wallDist[curr + width] = nd;
      queue[qTail++] = curr + width;
    }
  }

  // Cache CavernBiomeDefs by index
  const cDefsByIdx = new Array(6);
  for (const def of content.cavernBiomes.all()) {
    cDefsByIdx[def.index] = def;
  }

  const deepChamber = chambers[0];
  const deepRadius = Math.max(deepChamber.rx, deepChamber.ry) + 1.5;

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const idx = rowOff + x;
      if (solid[idx] !== 0) {
        cavern.biomeIndex[idx] = CAVERN_SOLID_ROCK;
        cavern.floorY[idx] = -6.0;
        cavern.ceilingY[idx] = 2.6;
        cavern.waterDepth[idx] = 0;
        cavern.lightField[idx] = 0;
        cavern.moveCost[idx] = MOVE_COST_IMPASSABLE;
        continue;
      }

      // Assign cavern zone by nearest chamber (keeping deepheart_sanctum localized to its sanctum vault)
      let assignedBiome = CAVERN_CRYSTAL_GROTTO;
      const dDeep = Math.hypot(x - deepChamber.cx, y - deepChamber.cy);
      if (dDeep <= deepRadius) {
        assignedBiome = CAVERN_DEEPHEART_SANCTUM;
      } else {
        let bestDist = Infinity;
        for (let c = 1; c < nCh; c++) {
          const ch = chambers[c];
          const d =
            Math.hypot(x - ch.cx, y - ch.cy) + cavernNoise.noise2D(x * 0.14 + c * 5, y * 0.14) * 1.6;
          if (d < bestDist) {
            bestDist = d;
            assignedBiome = ch.biomeIndex;
          }
        }
      }

      cavern.biomeIndex[idx] = assignedBiome;
      const cDef = cDefsByIdx[assignedBiome];

      // Continuous underground floorY (-8.0m .. -4.0m): deeper in Deepheart, gently higher near portals
      let nearestPortalDist = 20;
      for (let p = 0; p < portals.length; p++) {
        const dp = Math.hypot(x - portals[p].cavernTx, y - portals[p].cavernTy);
        if (dp < nearestPortalDist) nearestPortalDist = dp;
      }
      const portalLift = clamp(1 - nearestPortalDist / 12, 0, 1) * 1.4;
      const deepDip = assignedBiome === CAVERN_DEEPHEART_SANCTUM ? -1.1 : 0;
      const floorNoise = cavernNoise.fbm2D(x * 0.09, y * 0.09, 2, 2.0, 0.5) * 0.55;
      cavern.floorY[idx] = clamp(-6.0 + portalLift + deepDip + floorNoise, -8.0, -4.0);

      // Vault dome height above floor (+2.6m .. +6.0m), peaking at chamber centers
      const wdNorm = clamp((wallDist[idx] - 1) / 3.5, 0, 1);
      const minCeil = Math.max(2.6, cDef ? cDef.ceilingHeightMin : 2.8);
      const maxCeil = Math.min(6.0, cDef ? cDef.ceilingHeightMax : 5.2);
      const ceilNoise = cavernNoise.noise2D(x * 0.16 - 9.2, y * 0.16 + 4.1) * 0.25;
      cavern.ceilingY[idx] = clamp(minCeil + (maxCeil - minCeil) * wdNorm + ceilNoise, 2.6, 6.0);

      // Thermal spring shallow steaming pools in interior of thermal_spring chambers (keeping walkway rim dry!)
      if (assignedBiome === CAVERN_THERMAL_SPRING && wallDist[idx] >= 2 && cavern.portalAt[idx] === 0) {
        const poolNoise = cavernNoise.fbm01(x * 0.22 + 3.7, y * 0.22 - 7.1, 2, 2.0, 0.5);
        if (poolNoise > 0.36) {
          const depth = clamp(0.18 + (poolNoise - 0.36) * 0.55, 0.18, 0.42);
          cavern.waterDepth[idx] = depth;
          cavern.floorY[idx] = clamp(cavern.floorY[idx] - depth * 0.6, -8.0, -4.0);
          // Steaming mineral pools are gently wadeable so thermal spring shelters stay 100% traversable
          cavern.moveCost[idx] = MOVE_COST_SHALLOW_FORD;
        } else {
          cavern.waterDepth[idx] = 0;
          cavern.moveCost[idx] = MOVE_COST_NORMAL;
        }
      } else {
        cavern.waterDepth[idx] = 0;
        cavern.moveCost[idx] = MOVE_COST_NORMAL;
      }

      cavern.lightField[idx] = cDef ? cDef.baseLight : 0.35;
    }
  }

  // Update each portal's cavernBiome metadata to match its entry room biome
  for (let p = 0; p < portals.length; p++) {
    const portal = portals[p];
    const pIdx = portal.cavernTy * width + portal.cavernTx;
    const bIdx = cavern.biomeIndex[pIdx];
    const biomeId: CavernBiomeId =
      bIdx >= 1 && bIdx < CAVERN_BIOME_INDEX_TO_ID.length
        ? CAVERN_BIOME_INDEX_TO_ID[bIdx]
        : 'crystal_grotto';
    (portal as { cavernBiome: CavernBiomeId }).cavernBiome = biomeId;

    // Soft daylight/portal bounce glow around cave entrance
    for (let oy = -4; oy <= 4; oy++) {
      const ny = portal.cavernTy + oy;
      if (ny < 0 || ny >= height) continue;
      for (let ox = -4; ox <= 4; ox++) {
        const nx = portal.cavernTx + ox;
        if (nx < 0 || nx >= width) continue;
        const nIdx = ny * width + nx;
        if (solid[nIdx] !== 0) continue;
        const d = Math.hypot(ox, oy);
        if (d <= 4.0) {
          cavern.lightField[nIdx] = Math.min(2.0, cavern.lightField[nIdx] + (1 - d / 4.2) * 0.65);
        }
      }
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 5E. Deepheart Crystal Sanctum Shrine & Subterranean Obstacles (layer: 1)
  // ═══════════════════════════════════════════════════════════════════════════
  const cavernShrine: GeneratedShrinePlacement = {
    shrineId: 'deepheart_sanctum',
    tx: deepChamber.cx,
    ty: deepChamber.cy,
    biomeId: 'obsidian_crags',
    layer: 1,
  };

  // Reserve 3x3 aprons around portals and Deepheart Sanctum
  const reserved = new Uint8Array(size);
  const reserveApron = (cx: number, cy: number, r: number): void => {
    for (let oy = -r; oy <= r; oy++) {
      const ny = cy + oy;
      if (ny < 0 || ny >= height) continue;
      for (let ox = -r; ox <= r; ox++) {
        const nx = cx + ox;
        if (nx < 0 || nx >= width) continue;
        reserved[ny * width + nx] = 1;
      }
    }
  };
  reserveApron(deepChamber.cx, deepChamber.cy, 2);
  for (let p = 0; p < portals.length; p++) {
    reserveApron(portals[p].cavernTx, portals[p].cavernTy, 2);
  }

  // Collect open dry cavern tiles for subterranean obstacle placement
  const cavernCandidates: number[] = [];
  for (let i = 0; i < size; i++) {
    if (solid[i] !== 0 || reserved[i] !== 0 || cavern.waterDepth[i] > 0) continue;
    cavernCandidates.push(i);
  }
  rng.shuffle(cavernCandidates);

  const obstacleBlocked = new Uint8Array(size);
  const cavernObstacles: GeneratedObstaclePlacement[] = [];
  const targetObstacles = Math.max(18, Math.min(56, Math.floor(cavernCandidates.length * 0.095)));

  const stampCrystalGlow = (tx: number, ty: number, strength: number, radius: number): void => {
    const r = Math.ceil(radius);
    for (let oy = -r; oy <= r; oy++) {
      const ny = ty + oy;
      if (ny < 0 || ny >= height) continue;
      for (let ox = -r; ox <= r; ox++) {
        const nx = tx + ox;
        if (nx < 0 || nx >= width) continue;
        const nIdx = ny * width + nx;
        if (solid[nIdx] !== 0) continue;
        const d = Math.hypot(ox, oy);
        if (d <= radius) {
          cavern.lightField[nIdx] = Math.min(
            2.0,
            cavern.lightField[nIdx] + (1 - d / (radius + 0.25)) * strength,
          );
        }
      }
    }
  };

  for (let i = 0; i < cavernCandidates.length && cavernObstacles.length < targetObstacles; i++) {
    const idx = cavernCandidates[i];
    const tx = idx % width;
    const ty = (idx / width) | 0;
    const bIdx = cavern.biomeIndex[idx];
    const cDef = cDefsByIdx[bIdx];
    if (!cDef || cDef.nativeObstacles.length === 0) continue;

    // Keep slight spacing between cavern obstacles
    let neighborBlocked = false;
    for (let oy = -1; oy <= 1 && !neighborBlocked; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        if (ox === 0 && oy === 0) continue;
        const nx = tx + ox;
        const ny = ty + oy;
        if (nx >= 0 && ny >= 0 && nx < width && ny < height && obstacleBlocked[ny * width + nx] !== 0) {
          neighborBlocked = true;
          break;
        }
      }
    }
    if (neighborBlocked) continue;
    if (!canPlaceCavernObstacleSafely(cavern, obstacleBlocked, tx, ty)) continue;

    const kind = rng.pick(cDef.nativeObstacles) as ObstacleKind;
    obstacleBlocked[idx] = 1;
    cavernObstacles.push({
      tx,
      ty,
      kind,
      hp: content.obstacles[kind].maxHp,
      layer: 1,
    });

    if (kind === 'witchstone_vein') {
      stampCrystalGlow(tx, ty, 0.55, 3.6);
    } else if (kind === 'glowcap_cluster') {
      stampCrystalGlow(tx, ty, 0.45, 3.2);
    }
  }

  // Deepheart Sanctum prism central illumination
  stampCrystalGlow(deepChamber.cx, deepChamber.cy, 0.9, 5.5);

  cavern.chunkDirty.fill(DIRTY_CAVERN);
  cavern.cavernVersion = 1;

  return {
    cavern,
    portals,
    cavernShrine,
    cavernObstacles,
  };
}
