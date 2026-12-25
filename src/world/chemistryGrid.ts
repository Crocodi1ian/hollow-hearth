/**
 * Rev 5.0 Elemental & Ecological Chemistry Grid (Dense Zero-GC TypedArray SoA).
 *
 * Stored alongside `WorldGrid` (`width x height` tiles).
 * Note: `WorldGrid.tileFlags` is a full 8-bit `Uint8Array` (bits 0..7 occupied),
 * so walkable frozen-ice hysteresis state lives on `ChemistryGrid.iceMask` using
 * `TILE_FLAG_FROZEN_ICE` (`1 << 0`).
 */
export const TILE_FLAG_FROZEN_ICE = 1 << 0;
export const ICE_FREEZE_THRESHOLD = 160;
export const ICE_MELT_THRESHOLD = 70;
export const MAX_ACTIVE_FIRES = 64;

export interface ChemistryGrid {
  readonly width: number;
  readonly height: number;
  readonly heat: Float32Array; // 0..1 warmth field (hearths, bonfires, bakery, springs, fire)
  readonly frost: Float32Array; // 0..1 surface frost coverage
  readonly ice: Uint8Array; // 0..255 shallow freshwater ice thickness (>=160 walkable)
  readonly iceMask: Uint8Array; // 0 or TILE_FLAG_FROZEN_ICE (walkability hysteresis flag)
  readonly fire: Uint8Array; // 0..255 active brushfire intensity
  readonly ash: Float32Array; // 0..1 post-fire ash (+40% fertility)
  readonly fertility: Float32Array; // 0..1.5 soil fertility (loam + ash + alluvial + pollination)
  readonly aroma: Float32Array; // 0..1 downwind bakery/bonfire/offering aroma
  readonly light: Float32Array; // 0..1 cached light ecology density
  readonly sound: Float32Array; // 0..1 wind chimes / bonfire music / waterfalls / songbirds
  readonly activeFireIndices: Int32Array; // Sparse list of burning tile indices (O(1) when 0 fires)
  activeFireCount: number;
  frozenTileCount: number;
  chemistryVersion: number; // Bumped when visible fire/ash/ice/fertility/heat updates for GPU
}

export function allocateChemistryGrid(width: number, height: number): ChemistryGrid {
  const safeW = Math.max(1, Math.floor(width));
  const safeH = Math.max(1, Math.floor(height));
  const size = safeW * safeH;
  const fireListCap = Math.max(MAX_ACTIVE_FIRES, Math.min(256, size));

  const grid: ChemistryGrid = {
    width: safeW,
    height: safeH,
    heat: new Float32Array(size),
    frost: new Float32Array(size),
    ice: new Uint8Array(size),
    iceMask: new Uint8Array(size),
    fire: new Uint8Array(size),
    ash: new Float32Array(size),
    fertility: new Float32Array(size),
    aroma: new Float32Array(size),
    light: new Float32Array(size),
    sound: new Float32Array(size),
    activeFireIndices: new Int32Array(fireListCap),
    activeFireCount: 0,
    frozenTileCount: 0,
    chemistryVersion: 1,
  };

  grid.fertility.fill(0.75);
  return grid;
}
