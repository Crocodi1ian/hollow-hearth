import type { SeededRng } from '../core/prng.ts';

const MOAT_PROTECT = 5;
const MIN_ELEV = -3.5;
const MAX_ELEV = 16.0;

/**
 * Computes continuous central-difference slope magnitude `|grad h|` across the heightfield.
 * Output values: `0.0` = flat plateau, `~0.35` = buildable hill, `> 0.58` = impassable cliff.
 */
export function computeSlopeField(
  elevation: Float32Array,
  slope: Float32Array,
  width: number,
  height: number,
): void {
  const wM1 = width - 1;
  const hM1 = height - 1;

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    const rowUp = (y > 0 ? y - 1 : 0) * width;
    const rowDn = (y < hM1 ? y + 1 : hM1) * width;
    const dyScale = y > 0 && y < hM1 ? 0.5 : 1.0;

    for (let x = 0; x < width; x++) {
      const xL = x > 0 ? x - 1 : 0;
      const xR = x < wM1 ? x + 1 : wM1;
      const dxScale = x > 0 && x < wM1 ? 0.5 : 1.0;

      const gx = (elevation[rowOff + xR] - elevation[rowOff + xL]) * dxScale;
      const gy = (elevation[rowDn + x] - elevation[rowUp + x]) * dyScale;
      slope[rowOff + x] = Math.sqrt(gx * gx + gy * gy);
    }
  }
}

/**
 * Symmetric talus-angle thermal erosion (default 6 iterations).
 * Softens jagged noise spikes into natural scree aprons while preserving crisp mountain spines
 * and leaving the outer 5-tile abyssal ocean moat completely untouched.
 */
export function runThermalErosion(
  elevation: Float32Array,
  width: number,
  height: number,
  iterations = 6,
  talus = 0.72,
  rate = 0.3,
): void {
  const size = width * height;
  const delta = new Float32Array(size);
  const minX = MOAT_PROTECT;
  const maxX = width - MOAT_PROTECT - 1;
  const minY = MOAT_PROTECT;
  const maxY = height - MOAT_PROTECT - 1;
  const diagTalus = talus * Math.SQRT2;

  for (let iter = 0; iter < iterations; iter++) {
    delta.fill(0);

    for (let y = minY; y <= maxY; y++) {
      const rowOff = y * width;
      for (let x = minX; x <= maxX; x++) {
        const idx = rowOff + x;
        const h = elevation[idx];
        // Leave submerged ocean floor stable
        if (h <= 0.1) continue;

        let dTotal = 0;
        let maxExcess = 0;

        // 4 cardinal neighbors
        const eW = h - elevation[idx - 1] - talus;
        const eE = h - elevation[idx + 1] - talus;
        const eN = h - elevation[idx - width] - talus;
        const eS = h - elevation[idx + width] - talus;

        // 4 diagonal neighbors
        const eNW = h - elevation[idx - width - 1] - diagTalus;
        const eNE = h - elevation[idx - width + 1] - diagTalus;
        const eSW = h - elevation[idx + width - 1] - diagTalus;
        const eSE = h - elevation[idx + width + 1] - diagTalus;

        if (eW > 0) {
          dTotal += eW;
          if (eW > maxExcess) maxExcess = eW;
        }
        if (eE > 0) {
          dTotal += eE;
          if (eE > maxExcess) maxExcess = eE;
        }
        if (eN > 0) {
          dTotal += eN;
          if (eN > maxExcess) maxExcess = eN;
        }
        if (eS > 0) {
          dTotal += eS;
          if (eS > maxExcess) maxExcess = eS;
        }
        if (eNW > 0) {
          dTotal += eNW;
          if (eNW > maxExcess) maxExcess = eNW;
        }
        if (eNE > 0) {
          dTotal += eNE;
          if (eNE > maxExcess) maxExcess = eNE;
        }
        if (eSW > 0) {
          dTotal += eSW;
          if (eSW > maxExcess) maxExcess = eSW;
        }
        if (eSE > 0) {
          dTotal += eSE;
          if (eSE > maxExcess) maxExcess = eSE;
        }

        if (dTotal <= 1e-6) continue;

        const move = rate * maxExcess;
        const invTotal = move / dTotal;
        delta[idx] -= move;

        if (eW > 0) delta[idx - 1] += eW * invTotal;
        if (eE > 0) delta[idx + 1] += eE * invTotal;
        if (eN > 0) delta[idx - width] += eN * invTotal;
        if (eS > 0) delta[idx + width] += eS * invTotal;
        if (eNW > 0) delta[idx - width - 1] += eNW * invTotal;
        if (eNE > 0) delta[idx - width + 1] += eNE * invTotal;
        if (eSW > 0) delta[idx + width - 1] += eSW * invTotal;
        if (eSE > 0) delta[idx + width + 1] += eSE * invTotal;
      }
    }

    for (let y = minY; y <= maxY; y++) {
      const rowOff = y * width;
      for (let x = minX; x <= maxX; x++) {
        const idx = rowOff + x;
        const next = elevation[idx] + delta[idx];
        elevation[idx] = next < MIN_ELEV ? MIN_ELEV : next > MAX_ELEV ? MAX_ELEV : next;
      }
    }
  }
}

/**
 * Deterministic particle/droplet hydraulic erosion carving mountain gullies, valleys,
 * and fertile alluvial sediment basins (`sedimentDeposit`).
 * Zero heap allocations per droplet for sub-8ms execution on 80x80 maps.
 */
export function runHydraulicErosion(
  elevation: Float32Array,
  sedimentDeposit: Float32Array,
  width: number,
  height: number,
  dropletCount: number,
  rng: SeededRng,
): void {
  const minCoord = MOAT_PROTECT + 1;
  const maxX = width - MOAT_PROTECT - 2;
  const maxY = height - MOAT_PROTECT - 2;
  const spanX = Math.max(1, maxX - minCoord);
  const spanY = Math.max(1, maxY - minCoord);

  const inertia = 0.16;
  const sedimentCapacityFactor = 3.2;
  const minSedimentCapacity = 0.015;
  const erodeSpeed = 0.24;
  const depositSpeed = 0.28;
  const evaporateSpeed = 0.03;
  const gravity = 4.0;
  const maxLifetime = 26;

  for (let d = 0; d < dropletCount; d++) {
    let posX = minCoord + rng.next() * spanX;
    let posY = minCoord + rng.next() * spanY;

    const startIdx = Math.floor(posY) * width + Math.floor(posX);
    if (elevation[startIdx] < 0.45) continue;

    let dirX = 0;
    let dirY = 0;
    let speed = 1.0;
    let water = 1.0;
    let sediment = 0.0;

    for (let step = 0; step < maxLifetime; step++) {
      const nodeX = Math.floor(posX);
      const nodeY = Math.floor(posY);
      if (nodeX < minCoord || nodeX >= maxX || nodeY < minCoord || nodeY >= maxY) break;

      const u = posX - nodeX;
      const v = posY - nodeY;
      const idx00 = nodeY * width + nodeX;
      const idx10 = idx00 + 1;
      const idx01 = idx00 + width;
      const idx11 = idx01 + 1;

      const h00 = elevation[idx00];
      const h10 = elevation[idx10];
      const h01 = elevation[idx01];
      const h11 = elevation[idx11];

      // Bilinear height & gradient
      const omU = 1 - u;
      const omV = 1 - v;
      const gradX = (h10 - h00) * omV + (h11 - h01) * v;
      const gradY = (h01 - h00) * omU + (h11 - h10) * u;
      const heightOld = (h00 * omU + h10 * u) * omV + (h01 * omU + h11 * u) * v;

      if (heightOld <= 0.05) break;

      dirX = dirX * inertia - gradX * (1 - inertia);
      dirY = dirY * inertia - gradY * (1 - inertia);
      const lenSq = dirX * dirX + dirY * dirY;
      if (lenSq < 1e-8) {
        const ang = rng.next() * Math.PI * 2;
        dirX = Math.cos(ang);
        dirY = Math.sin(ang);
      } else {
        const invLen = 1 / Math.sqrt(lenSq);
        dirX *= invLen;
        dirY *= invLen;
      }

      const nextX = posX + dirX;
      const nextY = posY + dirY;
      const nNodeX = Math.floor(nextX);
      const nNodeY = Math.floor(nextY);
      if (nNodeX < minCoord || nNodeX >= maxX || nNodeY < minCoord || nNodeY >= maxY) break;

      const nu = nextX - nNodeX;
      const nv = nextY - nNodeY;
      const nIdx00 = nNodeY * width + nNodeX;
      const nOmU = 1 - nu;
      const nOmV = 1 - nv;
      const heightNew =
        (elevation[nIdx00] * nOmU + elevation[nIdx00 + 1] * nu) * nOmV +
        (elevation[nIdx00 + width] * nOmU + elevation[nIdx00 + width + 1] * nu) * nv;

      const deltaH = heightNew - heightOld;
      const capacity = Math.max(-deltaH * speed * water * sedimentCapacityFactor, minSedimentCapacity);

      if (sediment > capacity || deltaH > 0) {
        const amountToDeposit =
          deltaH > 0 ? Math.min(deltaH, sediment) : (sediment - capacity) * depositSpeed;
        sediment -= amountToDeposit;

        const w00 = omU * omV;
        const w10 = u * omV;
        const w01 = omU * v;
        const w11 = u * v;
        elevation[idx00] = Math.min(MAX_ELEV, elevation[idx00] + amountToDeposit * w00);
        elevation[idx10] = Math.min(MAX_ELEV, elevation[idx10] + amountToDeposit * w10);
        elevation[idx01] = Math.min(MAX_ELEV, elevation[idx01] + amountToDeposit * w01);
        elevation[idx11] = Math.min(MAX_ELEV, elevation[idx11] + amountToDeposit * w11);

        sedimentDeposit[idx00] += amountToDeposit * w00;
        sedimentDeposit[idx10] += amountToDeposit * w10;
        sedimentDeposit[idx01] += amountToDeposit * w01;
        sedimentDeposit[idx11] += amountToDeposit * w11;
      } else {
        const amountToErode = Math.min((capacity - sediment) * erodeSpeed, -deltaH);
        const w00 = omU * omV;
        const w10 = u * omV;
        const w01 = omU * v;
        const w11 = u * v;

        // Distribute erosion smoothly across the 4 cell corners + mild 4-neighbor apron to prevent pinholes
        const coreAmt = amountToErode * 0.76;
        const apronAmt = amountToErode * 0.06;
        elevation[idx00] = Math.max(MIN_ELEV, elevation[idx00] - coreAmt * w00);
        elevation[idx10] = Math.max(MIN_ELEV, elevation[idx10] - coreAmt * w10);
        elevation[idx01] = Math.max(MIN_ELEV, elevation[idx01] - coreAmt * w01);
        elevation[idx11] = Math.max(MIN_ELEV, elevation[idx11] - coreAmt * w11);

        elevation[idx00 - 1] = Math.max(MIN_ELEV, elevation[idx00 - 1] - apronAmt);
        elevation[idx10 + 1] = Math.max(MIN_ELEV, elevation[idx10 + 1] - apronAmt);
        elevation[idx00 - width] = Math.max(MIN_ELEV, elevation[idx00 - width] - apronAmt);
        elevation[idx01 + width] = Math.max(MIN_ELEV, elevation[idx01 + width] - apronAmt);

        sediment += amountToErode;
      }

      const nextSpeedSq = speed * speed - deltaH * gravity;
      speed = nextSpeedSq > 0.01 ? Math.sqrt(nextSpeedSq) : 0.1;
      water *= 1 - evaporateSpeed;
      posX = nextX;
      posY = nextY;

      if (water < 0.02) break;
    }
  }
}
