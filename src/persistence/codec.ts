import { DEFAULT_CONTENT } from '../content/index.ts';
import type { ContentRegistries } from '../content/registry.ts';
import { SeededRng } from '../core/prng.ts';
import {
  CROP_IDS,
  DEFAULT_SANDBOX_RULES,
  RESOURCE_IDS,
  WILDLIFE_IDS,
  type CropId,
  type EntityId,
  type PetId,
  type ResourceId,
  type ShrineId,
  type WildlifeId,
} from '../core/types.ts';
import {
  createEmptySeeds,
  createEmptyWallet,
  rebuildStaticLightCache,
  recomputeCavernLightField,
} from '../sim/state.ts';
import type {
  BuildingEntity,
  CropEntity,
  DropEntity,
  EnemyEntity,
  ObstacleEntity,
  PetEntity,
  ProjectileEntity,
  ShrineEntity,
  SimState,
  VillagerEntity,
  WildlifeEntity,
} from '../sim/types.ts';
import { generateIsland } from '../world/islandGen.ts';
import { initializeBaselineChemistry } from '../world/worldState.ts';
import {
  allocateChemistryGrid,
  DIRTY_CAVERN,
  DIRTY_FOG,
  DIRTY_NAV,
  DIRTY_TERRAIN,
  ICE_FREEZE_THRESHOLD,
  MOVE_COST_BOG,
  MOVE_COST_BUILDING_BREACH,
  MOVE_COST_IMPASSABLE,
  MOVE_COST_NORMAL,
  MOVE_COST_PATH,
  MOVE_COST_ROUGH,
  MOVE_COST_SHALLOW_FORD,
  MOVE_COST_WALL_BREACH,
  TerrainId,
  TILE_FLAG_FROZEN_ICE,
  TILE_FLAG_PATH,
  TILE_FLAG_PATH_TIER2,
  TILE_FLAG_PIER,
  TILE_FLAG_RECLAIMED_EVER,
  TILE_FLAG_TILLED,
  TILE_FLAG_WATERED,
  TILE_FLAG_WATERED_BONUS,
  type ChemistryGrid,
  type WorldConfig,
  type WorldGeneratorFn,
  type WorldGrid,
  type WorldStateFactoryFn,
} from '../world/types.ts';
import {
  createDefaultVillagerNeeds,
  createEmptyWildlifeTrust,
  ensureWorldChemistry,
  inferActionFromTaskKind,
  migrateV1ToV5,
  migrateV2ToV5,
  migrateV3ToV5,
  migrateV4ToV5,
  normalizeStaleDawnSummary,
} from './migrations.ts';
import {
  decodeByteRle,
  decodeQuantizedRle,
  decodeReclaimedRle,
  encodeByteRle,
  encodeQuantizedRle,
  encodeReclaimedRle,
  HH1_CODE_PREFIX,
  HH1_DOT_PREFIX,
  HH2_CODE_PREFIX,
  HH2_DOT_PREFIX,
  HH3_COMPRESSED_PREFIX,
  HH3_UNCOMPRESSED_PREFIX,
  HH4_COMPRESSED_PREFIX,
  HH4_UNCOMPRESSED_PREFIX,
  HH5_COMPRESSED_PREFIX,
  HH5_UNCOMPRESSED_PREFIX,
  SAVE_VERSION,
  validateLegacyV1State,
  validateLegacyV2State,
  validateSavePayloadV3,
  validateSavePayloadV4,
  validateSavePayloadV5,
  type AddedObstacleRecord,
  type PartialFogRecord,
  type SavePayloadV5,
  type SerializedChemistryV5,
  type TerraformDeltaRecord,
  type TileDeltaRecord,
} from './schema.ts';
import {
  applySurfaceTerrainOverrides,
  applyTerraformDeltas,
  applyV4MigrationTerracing,
  collectTerraformDeltasAgainstBaseline,
  getRecordedTerraformDeltas,
  type TerracingFootprint,
} from './terracing.ts';

const DYNAMIC_TILE_FLAG_MASK =
  TILE_FLAG_PATH |
  TILE_FLAG_TILLED |
  TILE_FLAG_WATERED |
  TILE_FLAG_WATERED_BONUS |
  TILE_FLAG_PATH_TIER2 |
  TILE_FLAG_PIER;

const MAX_DECOMPRESSED_BYTES = 16 * 1024 * 1024;
const SPARSE_FERTILITY_DELTA_LIMIT = 512;

export type MigratedSourceVersion = 1 | 2 | 3 | 4;

export interface EncodeBaselineOptions {
  readonly generateWorld?: WorldGeneratorFn;
  readonly content?: ContentRegistries;
}

function terrainNativeMoveCost(terrain: number, waterDepth = 0): number {
  switch (terrain) {
    case TerrainId.MARSH_BOG:
      return MOVE_COST_BOG;
    case TerrainId.SHOALS_BEACH:
    case TerrainId.BASALT_CRAG:
      return MOVE_COST_ROUGH;
    case TerrainId.FRESHWATER_STREAM:
      return waterDepth < 0.25 ? MOVE_COST_SHALLOW_FORD : MOVE_COST_IMPASSABLE;
    case TerrainId.FRESHWATER_POND:
    case TerrainId.DEEP_OCEAN:
    case TerrainId.SHALLOW_WATER:
    case TerrainId.CLIFF_ROCK:
      return MOVE_COST_IMPASSABLE;
    default:
      return MOVE_COST_NORMAL;
  }
}

function isLandTerrain(terrain: number): boolean {
  return terrain !== TerrainId.DEEP_OCEAN && terrain !== TerrainId.SHALLOW_WATER;
}

// ─── Tiny 2-Entry Deterministic Baseline Cache for Fast Terraform Diffing ────
interface CachedBaselineEntry {
  readonly key: string;
  readonly genFn: WorldGeneratorFn;
  readonly grid: WorldGrid;
  readonly cabinTx: number;
  readonly cabinTy: number;
}

const baselineCache: CachedBaselineEntry[] = [];

function getCachedBaselineGrid(
  config: WorldConfig,
  genFn: WorldGeneratorFn,
  content: ContentRegistries,
): CachedBaselineEntry {
  const key = `${config.seed}|${config.width}|${config.height}|${config.generatorVersion}`;
  for (let i = 0; i < baselineCache.length; i++) {
    const entry = baselineCache[i];
    if (entry.key === key && entry.genFn === genFn) {
      return entry;
    }
  }
  const gen = genFn(config, content);
  const entry: CachedBaselineEntry = {
    key,
    genFn,
    grid: gen.grid,
    cabinTx: gen.cabinAnchor.tx,
    cabinTy: gen.cabinAnchor.ty,
  };
  baselineCache.unshift(entry);
  if (baselineCache.length > 2) baselineCache.pop();
  return entry;
}

function looksLikeSameGeneratorBaseline(
  liveGrid: WorldGrid,
  liveCabinTx: number,
  liveCabinTy: number,
  base: CachedBaselineEntry,
): boolean {
  if (liveGrid.width !== base.grid.width || liveGrid.height !== base.grid.height) return false;
  if (liveCabinTx !== base.cabinTx || liveCabinTy !== base.cabinTy) return false;
  // Compare 4 uneditable outer-moat corner samples to verify same generator family
  const w = liveGrid.width;
  const h = liveGrid.height;
  const probes = [0, w - 1, (h - 1) * w, h * w - 1, 2 * w + 2, (h - 3) * w + (w - 3)];
  for (const idx of probes) {
    if (
      Math.abs(liveGrid.elevation[idx] - base.grid.elevation[idx]) > 0.02 ||
      liveGrid.terrainId[idx] !== base.grid.terrainId[idx]
    ) {
      return false;
    }
  }
  return true;
}

// ─── Zero-Dependency Base64url Codec ─────────────────────────────────────────
const BASE64URL_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const BASE64URL_DECODE_TABLE = (() => {
  const table = new Int16Array(128);
  table.fill(-1);
  for (let i = 0; i < BASE64URL_ALPHABET.length; i++) {
    table[BASE64URL_ALPHABET.charCodeAt(i)] = i;
  }
  return table;
})();

export function bytesToBase64Url(bytes: Uint8Array): string {
  const len = bytes.length;
  const parts: string[] = [];
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const hasB1 = i + 1 < len;
    const hasB2 = i + 2 < len;
    const b1 = hasB1 ? bytes[i + 1] : 0;
    const b2 = hasB2 ? bytes[i + 2] : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;

    parts.push(BASE64URL_ALPHABET[(triple >>> 18) & 63]);
    parts.push(BASE64URL_ALPHABET[(triple >>> 12) & 63]);
    if (hasB1) parts.push(BASE64URL_ALPHABET[(triple >>> 6) & 63]);
    if (hasB2) parts.push(BASE64URL_ALPHABET[triple & 63]);
  }
  return parts.join('');
}

export function base64UrlToBytes(encoded: string): Uint8Array | null {
  const clean = encoded.replace(/\s+/g, '').replace(/=+$/, '');
  const len = clean.length;
  if (len === 0 || len % 4 === 1) return null;

  const outLen = Math.floor((len * 3) / 4);
  const out = new Uint8Array(outLen);
  let outIdx = 0;

  for (let i = 0; i < len; i += 4) {
    const c0 = clean.charCodeAt(i);
    const c1 = clean.charCodeAt(i + 1);
    const hasC2 = i + 2 < len;
    const hasC3 = i + 3 < len;
    const c2 = hasC2 ? clean.charCodeAt(i + 2) : 0;
    const c3 = hasC3 ? clean.charCodeAt(i + 3) : 0;

    if (c0 >= 128 || c1 >= 128 || c2 >= 128 || c3 >= 128) return null;
    const v0 = BASE64URL_DECODE_TABLE[c0];
    const v1 = BASE64URL_DECODE_TABLE[c1];
    const v2 = hasC2 ? BASE64URL_DECODE_TABLE[c2] : 0;
    const v3 = hasC3 ? BASE64URL_DECODE_TABLE[c3] : 0;

    if (v0 < 0 || v1 < 0 || (hasC2 && v2 < 0) || (hasC3 && v3 < 0)) return null;

    const triple = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
    out[outIdx++] = (triple >>> 16) & 0xff;
    if (hasC2 && outIdx < outLen) out[outIdx++] = (triple >>> 8) & 0xff;
    if (hasC3 && outIdx < outLen) out[outIdx++] = triple & 0xff;
  }

  return out;
}

// ─── IEEE 802.3 CRC32 Integrity Checksum ─────────────────────────────────────
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function crc32Hex(bytes: Uint8Array): string {
  return crc32(bytes).toString(16).padStart(8, '0');
}

// ─── Stream Compression Helpers (Full Stream-Error Guard) ────────────────────
type CompressionCtor = new (format: string) => TransformStream<Uint8Array, Uint8Array>;

function getCompressionStreamCtor(): CompressionCtor | null {
  const g = globalThis as unknown as { CompressionStream?: CompressionCtor };
  return typeof g.CompressionStream === 'function' ? g.CompressionStream : null;
}

function getDecompressionStreamCtor(): CompressionCtor | null {
  const g = globalThis as unknown as { DecompressionStream?: CompressionCtor };
  return typeof g.DecompressionStream === 'function' ? g.DecompressionStream : null;
}

async function runStreamTransformSafe(
  stream: TransformStream<Uint8Array, Uint8Array>,
  input: Uint8Array,
  maxBytes: number,
): Promise<Uint8Array | null> {
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();

  const writePromise: Promise<unknown> = (async () => {
    await writer.write(input);
    await writer.close();
    return undefined;
  })().catch((err: unknown) => err);

  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => undefined);
          await writer.abort().catch(() => undefined);
          await writePromise;
          return null;
        }
        chunks.push(value);
      }
    }
    const writeErr = await writePromise;
    if (writeErr !== undefined) return null;
  } catch {
    await reader.cancel().catch(() => undefined);
    await writer.abort().catch(() => undefined);
    await writePromise;
    return null;
  }

  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function compressDeflateRawSafe(input: Uint8Array): Promise<Uint8Array | null> {
  const Ctor = getCompressionStreamCtor();
  if (!Ctor) return null;
  try {
    const stream = new Ctor('deflate-raw');
    return await runStreamTransformSafe(stream, input, MAX_DECOMPRESSED_BYTES);
  } catch {
    return null;
  }
}

async function decompressDeflateRawSafe(input: Uint8Array): Promise<Uint8Array | null> {
  const Ctor = getDecompressionStreamCtor();
  if (!Ctor) return null;
  try {
    const stream = new Ctor('deflate-raw');
    return await runStreamTransformSafe(stream, input, MAX_DECOMPRESSED_BYTES);
  } catch {
    return null;
  }
}

// ─── Compact Chemistry RLE & Baseline-Delta Serializer & Hydrator ────────────
function hasNonZeroFloat(arr: Float32Array): boolean {
  for (let i = 0; i < arr.length; i++) {
    if (arr[i] > 0.0005) return true;
  }
  return false;
}

function differsFromBaselineFloat(live: Float32Array, base: Float32Array, maxVal = 1000): boolean {
  const len = Math.min(live.length, base.length);
  for (let i = 0; i < len; i++) {
    const qLive = Math.max(0, Math.min(maxVal, Math.round(live[i] * 1000)));
    const qBase = Math.max(0, Math.min(maxVal, Math.round(base[i] * 1000)));
    if (qLive !== qBase) return true;
  }
  return false;
}

function hasNonZeroByte(arr: Uint8Array): boolean {
  for (let i = 0; i < arr.length; i++) {
    if (arr[i] !== 0) return true;
  }
  return false;
}

function encodeChemistryV5(
  chem: ChemistryGrid,
  world: SimState['world'],
): SerializedChemistryV5 | undefined {
  const out: SerializedChemistryV5 = {};
  let anyField = false;

  const baseChem = allocateChemistryGrid(world.grid.width, world.grid.height);
  initializeBaselineChemistry(world.grid, baseChem, world.cabinAnchor, world.waterfalls);

  if (hasNonZeroFloat(chem.ash)) {
    out.ashRle = encodeQuantizedRle(chem.ash, 1000);
    anyField = true;
  }

  // Diff fertility against deterministic topography/alluvial baseline -> compact sparse deltas or RLE!
  const fertDeltas: PartialFogRecord[] = [];
  let useFullFertilityRle = false;
  const tileCount = world.grid.width * world.grid.height;
  for (let i = 0; i < tileCount; i++) {
    const qLive = Math.max(0, Math.min(1500, Math.round(chem.fertility[i] * 1000)));
    const qBase = Math.max(0, Math.min(1500, Math.round(baseChem.fertility[i] * 1000)));
    if (qLive !== qBase) {
      if (fertDeltas.length < SPARSE_FERTILITY_DELTA_LIMIT) {
        fertDeltas.push([i, qLive]);
      } else {
        useFullFertilityRle = true;
        break;
      }
    }
  }
  if (useFullFertilityRle) {
    out.fertilityRle = encodeQuantizedRle(chem.fertility, 1500);
    anyField = true;
  } else if (fertDeltas.length > 0) {
    out.fertilityDeltas = fertDeltas;
    anyField = true;
  }

  if (hasNonZeroByte(chem.ice)) {
    out.iceRle = encodeByteRle(chem.ice);
    anyField = true;
  }
  if (hasNonZeroByte(chem.iceMask)) {
    out.iceMaskRle = encodeByteRle(chem.iceMask);
    anyField = true;
  }
  if (hasNonZeroByte(chem.fire)) {
    out.fireRle = encodeByteRle(chem.fire);
    anyField = true;
  }
  if (differsFromBaselineFloat(chem.heat, baseChem.heat, 1000)) {
    out.heatRle = encodeQuantizedRle(chem.heat, 1000);
    anyField = true;
  }
  if (hasNonZeroFloat(chem.frost)) {
    out.frostRle = encodeQuantizedRle(chem.frost, 1000);
    anyField = true;
  }
  if (hasNonZeroFloat(chem.aroma)) {
    out.aromaRle = encodeQuantizedRle(chem.aroma, 1000);
    anyField = true;
  }
  if (differsFromBaselineFloat(chem.sound, baseChem.sound, 1000)) {
    out.soundRle = encodeQuantizedRle(chem.sound, 1000);
    anyField = true;
  }

  return anyField ? out : undefined;
}

function hydrateChemistryV5(
  chem: ChemistryGrid,
  world: SimState['world'],
  serialized: SerializedChemistryV5 | undefined,
): void {
  const { grid } = world;
  const tileCount = grid.width * grid.height;

  // Start from exact deterministic baseline chemistry (post-terraform terrain, cabin heat, waterfall sound)
  initializeBaselineChemistry(grid, chem, world.cabinAnchor, world.waterfalls);

  if (!serialized) {
    chem.chemistryVersion++;
    return;
  }

  if (serialized.ashRle !== undefined) {
    const dec = decodeQuantizedRle(serialized.ashRle, tileCount, 1000);
    if (dec) {
      for (let i = 0; i < tileCount; i++) chem.ash[i] = dec[i] / 1000;
    }
  }
  if (serialized.fertilityRle !== undefined) {
    const dec = decodeQuantizedRle(serialized.fertilityRle, tileCount, 1500);
    if (dec) {
      for (let i = 0; i < tileCount; i++) chem.fertility[i] = dec[i] / 1000;
    }
  }
  if (serialized.fertilityDeltas !== undefined) {
    for (const [idx, val1000] of serialized.fertilityDeltas) {
      if (idx >= 0 && idx < tileCount) chem.fertility[idx] = val1000 / 1000;
    }
  }
  if (serialized.iceRle !== undefined) {
    const dec = decodeByteRle(serialized.iceRle, tileCount);
    if (dec) chem.ice.set(dec);
  }
  if (serialized.iceMaskRle !== undefined) {
    const dec = decodeByteRle(serialized.iceMaskRle, tileCount);
    if (dec) chem.iceMask.set(dec);
  } else {
    for (let i = 0; i < tileCount; i++) {
      if (chem.ice[i] >= ICE_FREEZE_THRESHOLD) {
        chem.iceMask[i] = TILE_FLAG_FROZEN_ICE;
      }
    }
  }
  if (serialized.fireRle !== undefined) {
    const dec = decodeByteRle(serialized.fireRle, tileCount);
    if (dec) chem.fire.set(dec);
  }
  if (serialized.heatRle !== undefined) {
    const dec = decodeQuantizedRle(serialized.heatRle, tileCount, 1000);
    if (dec) {
      for (let i = 0; i < tileCount; i++) chem.heat[i] = dec[i] / 1000;
    }
  }
  if (serialized.frostRle !== undefined) {
    const dec = decodeQuantizedRle(serialized.frostRle, tileCount, 1000);
    if (dec) {
      for (let i = 0; i < tileCount; i++) chem.frost[i] = dec[i] / 1000;
    }
  }
  if (serialized.aromaRle !== undefined) {
    const dec = decodeQuantizedRle(serialized.aromaRle, tileCount, 1000);
    if (dec) {
      for (let i = 0; i < tileCount; i++) chem.aroma[i] = dec[i] / 1000;
    }
  }
  if (serialized.soundRle !== undefined) {
    const dec = decodeQuantizedRle(serialized.soundRle, tileCount, 1000);
    if (dec) {
      for (let i = 0; i < tileCount; i++) chem.sound[i] = dec[i] / 1000;
    }
  }

  // Rebuild sparse activeFireIndices & frozenTileCount + walkable frozen ice moveCost
  let fireCount = 0;
  let frozenCount = 0;
  for (let i = 0; i < tileCount; i++) {
    if (chem.fire[i] > 0) {
      if (fireCount < chem.activeFireIndices.length) {
        chem.activeFireIndices[fireCount] = i;
      }
      fireCount++;
    }
    if ((chem.iceMask[i] & TILE_FLAG_FROZEN_ICE) !== 0) {
      frozenCount++;
      if (grid.buildingAt[i] === 0 && grid.obstacleAt[i] === 0) {
        grid.moveCost[i] = MOVE_COST_NORMAL;
      }
    }
  }
  chem.activeFireCount = Math.min(fireCount, chem.activeFireIndices.length);
  chem.frozenTileCount = frozenCount;
  chem.chemistryVersion++;
}

// ─── Rev 5.0 Seed + Multi-Layer + Chemistry + Terraform Sparse Delta Encoder ─
export function encodeStateToV5Payload(
  state: SimState,
  baselineOpts?: EncodeBaselineOptions,
): SavePayloadV5 {
  const { world } = state;
  const { grid, cavern, config } = world;
  const chemistry = state.chemistry ?? ensureWorldChemistry(world);
  const tileCount = grid.width * grid.height;

  // BUG-1: Normalize stale `dawn_summary` cleanly in the serialized payload without mutating live UI state!
  const normalizeDawn = state.phase === 'dawn_summary';
  const serializedDay = normalizeDawn
    ? Math.max(state.day + 1, (state.lastDawnSummary?.nightNumber ?? state.day) + 1)
    : state.day;
  const serializedPhase = normalizeDawn ? 'day' : state.phase;
  const serializedClockHour = normalizeDawn ? 6.0 : state.clockHour;
  const serializedPhaseElapsed = normalizeDawn ? 0 : state.phaseElapsed;
  const serializedIsLanternNight = normalizeDawn ? false : state.isLanternNight;
  const serializedLastDawnSummary = normalizeDawn
    ? null
    : state.phase === 'day'
      ? null
      : state.lastDawnSummary
        ? { ...state.lastDawnSummary }
        : null;
  const serializedNightStats = normalizeDawn
    ? {
        elapsed: 0,
        monstersDefeated: 0,
        embersCollected: 0,
        bossDefeated: false,
        totalWaveMonsters: 0,
      }
    : { ...state.nightStats };

  const sparseWallet: Partial<Record<ResourceId, number>> = {};
  for (const id of RESOURCE_IDS) {
    if (state.wallet[id] !== 0) sparseWallet[id] = state.wallet[id];
  }
  const sparseSeeds: Partial<Record<CropId, number>> = {};
  for (const id of CROP_IDS) {
    if (state.seeds[id] !== 0) sparseSeeds[id] = state.seeds[id];
  }

  const reclaimedRle = encodeReclaimedRle(grid.islandMiasma, 0.35);
  const partialMiasma: PartialFogRecord[] = [];
  const seaFogDeltas: PartialFogRecord[] = [];
  const tileFlagDeltas: TileDeltaRecord[] = [];
  const cavernTileFlagDeltas: TileDeltaRecord[] = [];
  let hasAnyWetness = false;

  for (let i = 0; i < tileCount; i++) {
    const m = grid.islandMiasma[i];
    if (m > 0.0005 && m < 0.9995) {
      partialMiasma.push([i, Math.round(m * 1000)]);
    }
    if (!normalizeDawn) {
      const sf = grid.seaFogCurr[i];
      if (sf > 0.0005) {
        seaFogDeltas.push([i, Math.round(sf * 1000)]);
      }
    }
    if (!hasAnyWetness && grid.wetness[i] > 0.0005) {
      hasAnyWetness = true;
    }
    const dynFlags = grid.tileFlags[i] & DYNAMIC_TILE_FLAG_MASK;
    if (dynFlags !== 0) {
      tileFlagDeltas.push([i, dynFlags]);
    }
    const cavDynFlags = cavern.tileFlags[i] & DYNAMIC_TILE_FLAG_MASK;
    if (cavDynFlags !== 0) {
      cavernTileFlagDeltas.push([i, cavDynFlags]);
    }
  }

  const initSurfaceObs = new Map<number, { kind: ObstacleEntity['kind']; hp: number }>();
  const initCavernObs = new Map<number, { kind: ObstacleEntity['kind']; hp: number }>();
  for (const initObs of world.initialObstacles) {
    if (!world.inBounds(initObs.tx, initObs.ty)) continue;
    const idx = world.tileIndex(initObs.tx, initObs.ty);
    if ((initObs.layer ?? 0) === 1) {
      initCavernObs.set(idx, { kind: initObs.kind, hp: initObs.hp });
    } else {
      initSurfaceObs.set(idx, { kind: initObs.kind, hp: initObs.hp });
    }
  }

  const curSurfaceObs = new Map<number, ObstacleEntity>();
  const curCavernObs = new Map<number, ObstacleEntity>();
  for (const obs of state.obstacles.values()) {
    if (!world.inBounds(obs.tx, obs.ty)) continue;
    const idx = world.tileIndex(obs.tx, obs.ty);
    if (obs.layer === 1) curCavernObs.set(idx, obs);
    else curSurfaceObs.set(idx, obs);
  }

  const computeObstacleDelta = (
    initMap: Map<number, { kind: ObstacleEntity['kind']; hp: number }>,
    curMap: Map<number, ObstacleEntity>,
  ): { cleared: number[]; added: AddedObstacleRecord[] } => {
    const cleared: number[] = [];
    const added: AddedObstacleRecord[] = [];
    for (const [idx, initObs] of initMap.entries()) {
      const cur = curMap.get(idx);
      if (!cur) {
        cleared.push(idx);
      } else if (cur.kind !== initObs.kind || cur.hp !== initObs.hp) {
        cleared.push(idx);
        added.push([cur.tx, cur.ty, cur.kind, cur.hp]);
      }
    }
    for (const [idx, cur] of curMap.entries()) {
      if (!initMap.has(idx)) {
        added.push([cur.tx, cur.ty, cur.kind, cur.hp]);
      }
    }
    return { cleared, added };
  };

  const surfaceObsDelta = computeObstacleDelta(initSurfaceObs, curSurfaceObs);
  const cavernObsDelta = computeObstacleDelta(initCavernObs, curCavernObs);

  const discoveredPortalIds: number[] = [];
  for (const portal of world.portals) {
    if (portal.discovered) discoveredPortalIds.push(portal.id);
  }

  // Extract sparse live terraforming deltas cleanly
  let terraformDeltas: TerraformDeltaRecord[] = getRecordedTerraformDeltas(grid);
  if (grid.terrainVersion > 1 || grid.waterVersion > 1) {
    if (baselineOpts?.generateWorld && baselineOpts?.content) {
      const base = getCachedBaselineGrid(config, baselineOpts.generateWorld, baselineOpts.content);
      terraformDeltas = collectTerraformDeltasAgainstBaseline(grid, base.grid);
    } else {
      const base = getCachedBaselineGrid(config, generateIsland, DEFAULT_CONTENT);
      if (
        looksLikeSameGeneratorBaseline(
          grid,
          world.cabinAnchor.tx,
          world.cabinAnchor.ty,
          base,
        )
      ) {
        terraformDeltas = collectTerraformDeltasAgainstBaseline(grid, base.grid);
      }
    }
  }

  const rngSimState = state.rngSim.getState();
  const rngWeatherState = state.rngWeather.getState();
  const rngEcologyState = state.rngEcology.getState();
  const deepheartCleansed =
    state.deepheartCleansed || Boolean(state.shrines.get('deepheart_sanctum')?.cleansed);

  const sandboxRules = state.sandboxRules
    ? { ...state.sandboxRules }
    : {
        ...DEFAULT_SANDBOX_RULES,
        frontierMode: state.peacefulMode ? ('cozy_peaceful' as const) : ('mist_frontier' as const),
      };

  const sparseWildlifeTrust: Partial<Record<WildlifeId, number>> = {};
  const trustSource = state.wildlifeTrust ?? createEmptyWildlifeTrust();
  for (const wid of WILDLIFE_IDS) {
    const val = trustSource[wid] ?? 0;
    if (val > 0) sparseWildlifeTrust[wid] = Math.min(100, Math.max(0, val));
  }

  const activeEvent = state.activeEvent
    ? {
        ...state.activeEvent,
        ...(state.activeEvent.peddlerOffers
          ? { peddlerOffers: state.activeEvent.peddlerOffers.map((o) => ({ ...o })) }
          : {}),
      }
    : null;

  const payload: SavePayloadV5 = {
    version: SAVE_VERSION,
    worldConfig: {
      seed: config.seed,
      width: config.width,
      height: config.height,
      generatorVersion: config.generatorVersion === 5 ? 5 : 4,
    },
    rngSimState: [rngSimState[0], rngSimState[1], rngSimState[2], rngSimState[3]],
    rngWeatherState: [
      rngWeatherState[0],
      rngWeatherState[1],
      rngWeatherState[2],
      rngWeatherState[3],
    ],
    rngEcologyState: [
      rngEcologyState[0],
      rngEcologyState[1],
      rngEcologyState[2],
      rngEcologyState[3],
    ],
    tick: state.tick,
    nextEntityId: state.nextEntityId,
    day: serializedDay,
    phase: serializedPhase,
    clockHour: serializedClockHour,
    phaseElapsed: serializedPhaseElapsed,
    dayDurationSeconds: state.dayDurationSeconds,
    duskDurationSeconds: state.duskDurationSeconds,
    paused: state.paused,
    speed: state.speed,
    difficulty: state.difficulty,
    peacefulMode: state.peacefulMode,
    moonModifier:
      normalizeDawn && !state.peacefulMode && sandboxRules.frontierMode !== 'cozy_peaceful'
        ? 'none'
        : state.moonModifier,
    isLanternNight: serializedIsLanternNight,

    sandboxRules,
    activeLayer: state.activeLayer,
    weather: { ...state.weather },
    frostwardDaysRemaining: state.buffs.frostwardDaysLeft,
    discoveredPortalIds,
    deepheartCleansed,

    wildlifeTrust: sparseWildlifeTrust,
    wildlifeOfferings: (state.wildlifeOfferings ?? []).map((off) => ({ ...off })),
    discoveredRumors: (state.discoveredRumors ?? []).map((r) => ({ ...r })),
    activeEvent,
    lastEventEndDay: state.lastEventEndDay ?? 0,

    wallet: sparseWallet,
    seeds: sparseSeeds,
    selectedSeed: state.selectedSeed,
    cabinBuildingId: state.cabinBuildingId,
    cabinWarmth: state.cabinWarmth,
    cabinMaxWarmth: state.cabinMaxWarmth,
    cabinWardCooldown: state.cabinWardCooldown,
    sparkCooldown: state.sparkCooldown,
    cozinessScore: state.cozinessScore,
    cozinessStars: state.cozinessStars,
    reclamationTier: state.reclamationTier,
    reclaimedPct: state.reclaimedPct,
    lighthouseLit: state.lighthouseLit,
    ferryPierRestored: state.ferryPierRestored,
    buffs: { ...state.buffs },
    onboarding: {
      active: state.onboarding.active,
      dismissed: state.onboarding.dismissed,
      step: state.onboarding.step,
      flags: { ...state.onboarding.flags },
    },
    stats: {
      totalNightsSurvived: state.totalNightsSurvived,
      totalMonstersDefeated: state.totalMonstersDefeated,
      trophyUnlocked: state.trophyUnlocked,
    },
    nightStats: serializedNightStats,
    lastDawnSummary: serializedLastDawnSummary,
    waveForecast: state.waveForecast
      ? {
          ...state.waveForecast,
          sectors: state.waveForecast.sectors.map((sec) => ({
            ...sec,
            counts: { ...sec.counts },
          })),
        }
      : null,

    reclaimedRle,
    tileFlagDeltas,
    clearedObstacleTiles: surfaceObsDelta.cleared,
    addedObstacles: surfaceObsDelta.added,
    cavernDelta: {
      tileFlagDeltas: cavernTileFlagDeltas,
      clearedObstacleTiles: cavernObsDelta.cleared,
      addedObstacles: cavernObsDelta.added,
    },

    buildings: Array.from(state.buildings.values()).map((b) => {
      const rec = {
        id: b.id,
        defId: b.defId,
        tx: b.tx,
        ty: b.ty,
        layer: b.layer,
        level: b.level,
        hp: b.hp,
        maxHp: b.maxHp,
        ruined: b.ruined,
        constructionProgress: b.constructionProgress,
        overbright: b.overbright,
        cooldown: b.cooldown,
        lastAngle: b.lastAngle,
        pulseTimer: b.pulseTimer,
        targeting: b.targeting,
        assignedVillagerIds: [...b.assignedVillagerIds],
      };
      return b.crystalLensInstalled ? { ...rec, crystalLensInstalled: true } : rec;
    }),
    crops: Array.from(state.crops.values()).map((c) => ({
      id: c.id,
      cropId: c.cropId,
      tx: c.tx,
      ty: c.ty,
      layer: c.layer,
      growth: c.growth,
      wateredToday: c.wateredToday,
      wateredBonus: c.wateredBonus,
      perennialCooldown: c.perennialCooldown,
    })),
    shrines: Array.from(state.shrines.values()).map((sh) => ({
      id: sh.id,
      shrineId: sh.shrineId,
      biomeId: sh.biomeId,
      tx: sh.tx,
      ty: sh.ty,
      layer: sh.layer,
      discovered: sh.discovered,
      cleansed: sh.cleansed,
      usedToday: sh.usedToday,
      pulseTimer: sh.pulseTimer,
    })),
    villagers: Array.from(state.villagers.values()).map((v) => {
      const bondsOut: Record<string, number> = {};
      for (const [k, val] of Object.entries(v.bonds)) {
        bondsOut[k] = val;
      }
      const needs = v.needs ? { ...v.needs } : createDefaultVillagerNeeds(v.warmth, v.rest, v.social);
      const inferred = inferActionFromTaskKind(v.taskKind);
      return {
        id: v.id,
        archetypeId: v.archetypeId,
        name: v.name,
        title: v.title,
        visualVariant: v.visualVariant,
        traits: [v.traits[0], v.traits[1]],
        preferredJob: v.preferredJob,
        favoriteGift: v.favoriteGift,
        layer: v.layer,
        x: v.x,
        y: v.y,
        facingX: v.facingX,
        homeId: v.homeId,
        jobId: v.jobId,
        workplaceId: v.workplaceId,
        scheduleBlock: v.scheduleBlock,
        taskKind: v.taskKind,
        taskTargetX: v.taskTargetX,
        taskTargetY: v.taskTargetY,
        taskTimer: v.taskTimer,
        indoors: v.indoors,
        wearingCloak: v.wearingCloak,
        shelteredInCave: v.shelteredInCave,
        warmth: v.warmth,
        rest: v.rest,
        social: v.social,
        mood: v.mood,
        spookedTimer: v.spookedTimer,
        needs,
        currentAction: v.currentAction ?? inferred.action,
        actionLabel: v.actionLabel ?? inferred.label,
        actionCommitUntilTick: v.actionCommitUntilTick ?? state.tick,
        carryingWaterBucket: Boolean(v.carryingWaterBucket),
        moodlets: (v.moodlets ?? []).map((m) => ({ ...m })),
        memories: (v.memories ?? []).map((mem) => ({ ...mem })),
        rumors: (v.rumors ?? []).map((rum) => ({ ...rum })),
        activeWish: v.activeWish ? { ...v.activeWish } : null,
        playerFriendship: v.playerFriendship,
        chattedToday: v.chattedToday,
        giftedToday: v.giftedToday,
        perkUnlocked: v.perkUnlocked,
        bonds: bondsOut,
        activeFavor: v.activeFavor ? { ...v.activeFavor } : null,
        speechTopic: v.speechTopic,
        speechTimer: v.speechTimer,
      };
    }),
    pendingVisitors: state.pendingVisitors.map((pv) => ({
      ...pv,
      traits: [pv.traits[0], pv.traits[1]] as const,
    })),
    pets: Array.from(state.pets.values()).map((p) => ({
      id: p.id,
      petId: p.petId,
      adopted: p.adopted,
      layer: p.layer,
      x: p.x,
      y: p.y,
      homeX: p.homeX,
      homeY: p.homeY,
      facingX: p.facingX,
      affection: p.affection,
      pettedToday: p.pettedToday,
      treatedToday: p.treatedToday,
      behaviorState: p.behaviorState,
      behaviorTimer: p.behaviorTimer,
      perkCooldown: p.perkCooldown,
    })),
    wildlife: Array.from(state.wildlife.values()).map((wl) => {
      const rec = {
        id: wl.id,
        kind: wl.kind,
        herdId: wl.herdId,
        layer: wl.layer,
        x: wl.x,
        y: wl.y,
        z: wl.z,
        vx: wl.vx,
        vy: wl.vy,
        state: wl.state,
        stateTimer: Math.max(0, wl.stateTimer),
        homeX: wl.homeX,
        homeY: wl.homeY,
        tameLevel: Math.max(0, Math.min(3, wl.tameLevel ?? 0)),
      };
      return {
        ...rec,
        ...(wl.curledByFire ? { curledByFire: true } : {}),
        ...(wl.targetOfferingId !== undefined && wl.targetOfferingId !== null
          ? { targetOfferingId: wl.targetOfferingId }
          : {}),
      };
    }),
    floraBlooms: state.floraBlooms.map((fb) => ({ ...fb })),
    enemies: normalizeDawn
      ? []
      : Array.from(state.enemies.values()).map((e) => ({
          id: e.id,
          defId: e.defId,
          layer: e.layer,
          x: e.x,
          y: e.y,
          facingX: e.facingX,
          facingY: e.facingY,
          hp: e.hp,
          maxHp: e.maxHp,
          speed: e.speed,
          damage: e.damage,
          flying: e.flying,
          stealthed: e.stealthed,
          shroudRadius: e.shroudRadius,
          attackCooldown: e.attackCooldown,
          slowTimer: e.slowTimer,
          slowFactor: e.slowFactor,
          stunTimer: e.stunTimer,
          summonTimer: e.summonTimer,
          hitFlash: e.hitFlash,
        })),
    projectiles: normalizeDawn
      ? []
      : Array.from(state.projectiles.values()).map((pr) => ({
          id: pr.id,
          kind: pr.kind,
          layer: pr.layer,
          x: pr.x,
          y: pr.y,
          targetX: pr.targetX,
          targetY: pr.targetY,
          targetId: pr.targetId,
          speed: pr.speed,
          damage: pr.damage,
          splashRadius: pr.splashRadius,
          homing: pr.homing,
          antiFogMultiplier: pr.antiFogMultiplier,
          color: pr.color,
        })),
    drops: Array.from(state.drops.values()).map((d) => ({
      id: d.id,
      layer: d.layer,
      x: d.x,
      y: d.y,
      embers: d.embers,
      timber: d.timber,
      stone: d.stone,
      witchstone: d.witchstone,
      age: d.age,
    })),
    waveQueue: normalizeDawn ? [] : state.waveQueue.map((w) => ({ ...w })),
  };

  if (partialMiasma.length > 0) payload.partialMiasma = partialMiasma;
  if (seaFogDeltas.length > 0) payload.seaFogDeltas = seaFogDeltas;
  if (hasAnyWetness) payload.wetnessRle = encodeQuantizedRle(grid.wetness, 1000);

  const encodedChem = encodeChemistryV5(chemistry, world);
  if (encodedChem) payload.chemistry = encodedChem;

  if (terraformDeltas.length > 0) {
    payload.terraformDeltas = terraformDeltas;
  }

  return payload;
}

/** Backward-compatible aliases for Rev 5 encoding. */
export const encodeStateToV4Payload = encodeStateToV5Payload;
export const encodeStateToV3Payload = encodeStateToV5Payload;

// ─── Rev 5.0 Seed + Multi-Layer + Chemistry + Terraform Hydrator ─────────────
export function hydrateV5PayloadToState(
  payload: SavePayloadV5,
  content: ContentRegistries,
  generateWorld: WorldGeneratorFn,
  createWorld: WorldStateFactoryFn,
): SimState {
  const generated = generateWorld(payload.worldConfig, content);
  const world = createWorld(generated);
  const chemistry = ensureWorldChemistry(world);
  const { grid, cavern } = world;
  const tileCount = grid.width * grid.height;

  // 0. Replay sparse terraforming & migration terrain overrides BEFORE occupancy/moveCost overlays
  if (payload.surfaceTerrainOverrides && payload.surfaceTerrainOverrides.length > 0) {
    applySurfaceTerrainOverrides(world, payload.surfaceTerrainOverrides);
  }
  if (payload.terraformDeltas && payload.terraformDeltas.length > 0) {
    applyTerraformDeltas(world, payload.terraformDeltas);
  }

  // Reset occupancy tables on BOTH layers before applying persisted entities & deltas
  grid.buildingAt.fill(0);
  grid.obstacleAt.fill(0);
  grid.cropAt.fill(0);
  grid.shrineAt.fill(0);
  grid.seaFogCurr.fill(0);
  grid.seaFogNext.fill(0);

  cavern.buildingAt.fill(0);
  cavern.obstacleAt.fill(0);
  cavern.cropAt.fill(0);
  cavern.shrineAt.fill(0);

  // 1. Apply reclaimed RLE bitset + exact partial miasma, seaFog & wetness deltas
  const reclaimedBits = decodeReclaimedRle(payload.reclaimedRle, tileCount);
  if (reclaimedBits) {
    for (let i = 0; i < tileCount; i++) {
      if (reclaimedBits[i] === 1) {
        grid.islandMiasma[i] = 0;
        grid.tileFlags[i] |= TILE_FLAG_RECLAIMED_EVER;
      } else {
        grid.islandMiasma[i] = 1;
        grid.tileFlags[i] &= ~TILE_FLAG_RECLAIMED_EVER;
      }
      grid.tileFlags[i] &= ~DYNAMIC_TILE_FLAG_MASK;
      cavern.tileFlags[i] &= ~DYNAMIC_TILE_FLAG_MASK;
    }
  }

  if (payload.partialMiasma) {
    for (const [idx, val1000] of payload.partialMiasma) {
      if (idx >= 0 && idx < tileCount) grid.islandMiasma[idx] = val1000 / 1000;
    }
  }

  if (payload.seaFogDeltas) {
    for (const [idx, val1000] of payload.seaFogDeltas) {
      if (idx >= 0 && idx < tileCount) grid.seaFogCurr[idx] = val1000 / 1000;
    }
  }

  if (payload.wetnessRle !== undefined) {
    const decodedWet = decodeQuantizedRle(payload.wetnessRle, tileCount, 1000);
    if (decodedWet) {
      for (let i = 0; i < tileCount; i++) grid.wetness[i] = decodedWet[i] / 1000;
    }
  } else if (payload.wetnessDeltas) {
    grid.wetness.fill(0);
    for (const [idx, val1000] of payload.wetnessDeltas) {
      if (idx >= 0 && idx < tileCount) grid.wetness[idx] = val1000 / 1000;
    }
  }

  let reclaimedLand = 0;
  for (let i = 0; i < tileCount; i++) {
    if (isLandTerrain(grid.terrainId[i]) && grid.islandMiasma[i] < 0.35) {
      reclaimedLand++;
    }
  }
  world.reclaimedLandTiles = reclaimedLand;

  // 2. Restore discovered CavePortal IDs
  const discoveredPortals = new Set<number>(payload.discoveredPortalIds);
  let discoveredPortalsCount = 0;
  for (const portal of world.portals) {
    portal.discovered = discoveredPortals.has(portal.id);
    if (portal.discovered) discoveredPortalsCount++;
  }

  // 3. Apply sparse dynamic tile flags on Surface & Cavern
  const pathCoords: Array<{ tx: number; ty: number }> = [];
  for (const [idx, flags] of payload.tileFlagDeltas) {
    if (idx < 0 || idx >= tileCount) continue;
    const masked = flags & DYNAMIC_TILE_FLAG_MASK;
    grid.tileFlags[idx] |= masked;
    if ((masked & TILE_FLAG_PATH) !== 0) {
      grid.moveCost[idx] = MOVE_COST_PATH;
      pathCoords.push({ tx: idx % grid.width, ty: Math.floor(idx / grid.width) });
    }
  }
  for (const pt of pathCoords) {
    world.recomputePathWallMaskAround(pt.tx, pt.ty);
  }

  for (const [idx, flags] of payload.cavernDelta.tileFlagDeltas) {
    if (idx < 0 || idx >= tileCount) continue;
    const masked = flags & DYNAMIC_TILE_FLAG_MASK;
    cavern.tileFlags[idx] |= masked;
    if ((masked & TILE_FLAG_PATH) !== 0 && cavern.solid[idx] === 0) {
      cavern.moveCost[idx] = MOVE_COST_PATH;
    }
  }

  // 4. Reconstruct wallet & seeds from sparse maps
  const wallet = createEmptyWallet();
  for (const id of RESOURCE_IDS) {
    const v = payload.wallet[id];
    if (typeof v === 'number') wallet[id] = v;
  }
  const seeds = createEmptySeeds();
  for (const id of CROP_IDS) {
    const v = payload.seeds[id];
    if (typeof v === 'number') seeds[id] = v;
  }

  // 5. Hydrate Buildings across Layer 0 (Surface) & Layer 1 (Cavern)
  const buildings = new Map<EntityId, BuildingEntity>();
  const safetyTerraceFootprints: TerracingFootprint[] = [];

  for (const sb of payload.buildings) {
    const def = content.buildings.get(sb.defId);
    const entity: BuildingEntity = {
      id: sb.id,
      defId: sb.defId,
      tx: sb.tx,
      ty: sb.ty,
      width: def.size[0],
      height: def.size[1],
      layer: sb.layer,
      level: sb.level,
      hp: sb.hp,
      maxHp: sb.maxHp,
      ruined: sb.ruined,
      constructionProgress: sb.constructionProgress,
      overbright: sb.overbright,
      crystalLensInstalled: Boolean(sb.crystalLensInstalled),
      cooldown: sb.cooldown,
      lastAngle: sb.lastAngle,
      pulseTimer: sb.pulseTimer,
      targeting: sb.targeting,
      assignedVillagerIds: [...sb.assignedVillagerIds],
    };
    buildings.set(entity.id, entity);

    if (entity.layer === 0 && !def.requiresWater && !def.isBridge) {
      safetyTerraceFootprints.push({
        tx: entity.tx,
        ty: entity.ty,
        width: entity.width,
        height: entity.height,
      });
    }

    const tileMoveCost =
      def.isPathFlag || def.isBridge
        ? MOVE_COST_PATH
        : def.walkableTrap
          ? MOVE_COST_ROUGH
          : def.isWall
            ? MOVE_COST_WALL_BREACH
            : MOVE_COST_BUILDING_BREACH;

    for (let dy = 0; dy < entity.height; dy++) {
      for (let dx = 0; dx < entity.width; dx++) {
        const px = entity.tx + dx;
        const py = entity.ty + dy;
        if (!world.inBounds(px, py)) continue;
        const idx = world.tileIndex(px, py);
        if (entity.layer === 1) {
          if (!def.isPathFlag) cavern.buildingAt[idx] = entity.id;
          if (!entity.ruined && cavern.solid[idx] === 0) cavern.moveCost[idx] = tileMoveCost;
        } else {
          if (!def.isPathFlag) grid.buildingAt[idx] = entity.id;
          if (!entity.ruined) {
            grid.moveCost[idx] = tileMoveCost;
            if (def.isWall) world.recomputePathWallMaskAround(px, py);
          }
        }
      }
    }
  }

  // 6. Hydrate Shrines across Surface & Cavern
  const shrines = new Map<ShrineId, ShrineEntity>();
  for (const sh of payload.shrines) {
    const entity: ShrineEntity = { ...sh };
    shrines.set(entity.shrineId, entity);
    if (world.inBounds(entity.tx, entity.ty)) {
      const idx = world.tileIndex(entity.tx, entity.ty);
      if (entity.layer === 1) cavern.shrineAt[idx] = entity.id;
      else grid.shrineAt[idx] = entity.id;
    }
  }

  // 7. Hydrate Crops across Surface & Cavern
  const crops = new Map<EntityId, CropEntity>();
  for (const c of payload.crops) {
    const entity: CropEntity = { ...c };
    crops.set(entity.id, entity);
    if (world.inBounds(entity.tx, entity.ty)) {
      const idx = world.tileIndex(entity.tx, entity.ty);
      if (entity.layer === 1) cavern.cropAt[idx] = entity.id;
      else {
        grid.cropAt[idx] = entity.id;
        safetyTerraceFootprints.push({ tx: entity.tx, ty: entity.ty, width: 1, height: 1, isCrop: true });
      }
    }
  }

  if (
    !payload.surfaceTerrainOverrides &&
    !payload.terraformDeltas &&
    safetyTerraceFootprints.length > 0
  ) {
    applyV4MigrationTerracing(world, safetyTerraceFootprints);
  }

  // 8. Reconstruct Surface & Cavern Obstacles into unused positive IDs (never inflates nextEntityId!)
  const usedIds = new Set<number>();
  for (const b of payload.buildings) usedIds.add(b.id);
  for (const c of payload.crops) usedIds.add(c.id);
  for (const sh of payload.shrines) usedIds.add(sh.id);
  for (const v of payload.villagers) usedIds.add(v.id);
  for (const pv of payload.pendingVisitors) usedIds.add(pv.id);
  for (const p of payload.pets) usedIds.add(p.id);
  for (const wl of payload.wildlife) usedIds.add(wl.id);
  for (const off of payload.wildlifeOfferings) usedIds.add(off.id);
  for (const e of payload.enemies) usedIds.add(e.id);
  for (const pr of payload.projectiles) usedIds.add(pr.id);
  for (const d of payload.drops) usedIds.add(d.id);

  let nextFreeObsId = 1;
  let maxUsedObsId = 0;
  const allocObstacleId = (): EntityId => {
    while (usedIds.has(nextFreeObsId)) nextFreeObsId++;
    const id = nextFreeObsId++;
    usedIds.add(id);
    if (id > maxUsedObsId) maxUsedObsId = id;
    return id;
  };

  const clearedSurfaceSet = new Set<number>(payload.clearedObstacleTiles);
  const clearedCavernSet = new Set<number>(payload.cavernDelta.clearedObstacleTiles);
  const obstacles = new Map<EntityId, ObstacleEntity>();

  for (const initObs of world.initialObstacles) {
    if (!world.inBounds(initObs.tx, initObs.ty)) continue;
    const layer = initObs.layer ?? 0;
    const idx = world.tileIndex(initObs.tx, initObs.ty);
    if (layer === 1) {
      if (clearedCavernSet.has(idx)) continue;
      if (cavern.buildingAt[idx] !== 0 || cavern.shrineAt[idx] !== 0 || cavern.cropAt[idx] !== 0) {
        continue;
      }
      const id = allocObstacleId();
      const def = content.obstacles[initObs.kind];
      obstacles.set(id, {
        id,
        kind: initObs.kind,
        tx: initObs.tx,
        ty: initObs.ty,
        layer: 1,
        hp: initObs.hp,
        maxHp: def.maxHp,
      });
      cavern.obstacleAt[idx] = id;
      cavern.moveCost[idx] = MOVE_COST_IMPASSABLE;
    } else {
      if (clearedSurfaceSet.has(idx)) continue;
      if (grid.buildingAt[idx] !== 0 || grid.shrineAt[idx] !== 0 || grid.cropAt[idx] !== 0) {
        continue;
      }
      const id = allocObstacleId();
      const def = content.obstacles[initObs.kind];
      obstacles.set(id, {
        id,
        kind: initObs.kind,
        tx: initObs.tx,
        ty: initObs.ty,
        layer: 0,
        hp: initObs.hp,
        maxHp: def.maxHp,
      });
      grid.obstacleAt[idx] = id;
      grid.moveCost[idx] = MOVE_COST_IMPASSABLE;
    }
  }

  for (const [tx, ty, kind, hp] of payload.addedObstacles) {
    if (!world.inBounds(tx, ty)) continue;
    const idx = world.tileIndex(tx, ty);
    if (grid.buildingAt[idx] !== 0 || grid.shrineAt[idx] !== 0) continue;
    const prevObs = grid.obstacleAt[idx];
    if (prevObs !== 0) obstacles.delete(prevObs);
    const id = allocObstacleId();
    const def = content.obstacles[kind];
    obstacles.set(id, { id, kind, tx, ty, layer: 0, hp, maxHp: def.maxHp });
    grid.obstacleAt[idx] = id;
    grid.moveCost[idx] = MOVE_COST_IMPASSABLE;
  }

  for (const [tx, ty, kind, hp] of payload.cavernDelta.addedObstacles) {
    if (!world.inBounds(tx, ty)) continue;
    const idx = world.tileIndex(tx, ty);
    if (cavern.buildingAt[idx] !== 0 || cavern.shrineAt[idx] !== 0) continue;
    const prevObs = cavern.obstacleAt[idx];
    if (prevObs !== 0) obstacles.delete(prevObs);
    const id = allocObstacleId();
    const def = content.obstacles[kind];
    obstacles.set(id, { id, kind, tx, ty, layer: 1, hp, maxHp: def.maxHp });
    cavern.obstacleAt[idx] = id;
    cavern.moveCost[idx] = MOVE_COST_IMPASSABLE;
  }

  for (const idx of clearedSurfaceSet) {
    if (
      idx >= 0 &&
      idx < tileCount &&
      grid.buildingAt[idx] === 0 &&
      grid.obstacleAt[idx] === 0 &&
      (grid.tileFlags[idx] & TILE_FLAG_PATH) === 0
    ) {
      const t = grid.terrainId[idx];
      if (isLandTerrain(t) && t !== TerrainId.CLIFF_ROCK) {
        grid.moveCost[idx] = terrainNativeMoveCost(t, grid.waterDepth[idx]);
      }
    }
  }
  for (const idx of clearedCavernSet) {
    if (
      idx >= 0 &&
      idx < tileCount &&
      cavern.solid[idx] === 0 &&
      cavern.buildingAt[idx] === 0 &&
      cavern.obstacleAt[idx] === 0 &&
      (cavern.tileFlags[idx] & TILE_FLAG_PATH) === 0
    ) {
      cavern.moveCost[idx] = MOVE_COST_NORMAL;
    }
  }

  // 8b. Hydrate Rev 5.0 ChemistryGrid (applying frozen ice bridge walkability after obstacle/building pass!)
  hydrateChemistryV5(chemistry, world, payload.chemistry);

  // 9. Hydrate Villagers (with Rev 5.0 needs, moodlets, memories, rumors, wishes), Pets, Wildlife, Enemies, Projectiles, Drops
  const villagers = new Map<EntityId, VillagerEntity>();
  for (const sv of payload.villagers) {
    const bonds: Record<EntityId, number> = {};
    for (const [k, val] of Object.entries(sv.bonds)) {
      const numKey = Number(k);
      if (Number.isInteger(numKey) && numKey >= 1) bonds[numKey] = val;
    }
    villagers.set(sv.id, {
      id: sv.id,
      archetypeId: sv.archetypeId,
      name: sv.name,
      title: sv.title,
      visualVariant: sv.visualVariant,
      traits: [sv.traits[0], sv.traits[1]],
      preferredJob: sv.preferredJob,
      favoriteGift: sv.favoriteGift,
      layer: sv.layer,
      x: sv.x,
      y: sv.y,
      prevX: sv.x,
      prevY: sv.y,
      facingX: sv.facingX,
      homeId: sv.homeId,
      jobId: sv.jobId,
      workplaceId: sv.workplaceId,
      scheduleBlock: sv.scheduleBlock,
      taskKind: sv.taskKind,
      taskTargetX: sv.taskTargetX,
      taskTargetY: sv.taskTargetY,
      taskTimer: sv.taskTimer,
      activePath: [],
      pathIndex: 0,
      pendingPath: null,
      reservedKey: null,
      indoors: sv.indoors,
      wearingCloak: sv.wearingCloak,
      shelteredInCave: sv.shelteredInCave,
      warmth: sv.warmth,
      rest: sv.rest,
      social: sv.social,
      mood: sv.mood,
      spookedTimer: sv.spookedTimer,
      needs: { ...sv.needs },
      currentAction: sv.currentAction,
      actionLabel: sv.actionLabel,
      actionCommitUntilTick: sv.actionCommitUntilTick,
      carryingWaterBucket: sv.carryingWaterBucket,
      moodlets: sv.moodlets.map((m) => ({ ...m })),
      memories: sv.memories.map((mem) => ({ ...mem })),
      rumors: sv.rumors.map((rum) => ({ ...rum })),
      activeWish: sv.activeWish ? { ...sv.activeWish } : null,
      playerFriendship: sv.playerFriendship,
      chattedToday: sv.chattedToday,
      giftedToday: sv.giftedToday,
      perkUnlocked: sv.perkUnlocked,
      bonds,
      activeFavor: sv.activeFavor ? { ...sv.activeFavor } : null,
      speechTopic: sv.speechTopic,
      speechTimer: sv.speechTimer,
    });
  }

  const pets = new Map<PetId, PetEntity>();
  for (const sp of payload.pets) {
    pets.set(sp.petId, {
      id: sp.id,
      petId: sp.petId,
      adopted: sp.adopted,
      layer: sp.layer,
      x: sp.x,
      y: sp.y,
      prevX: sp.x,
      prevY: sp.y,
      homeX: sp.homeX,
      homeY: sp.homeY,
      facingX: sp.facingX,
      affection: sp.affection,
      pettedToday: sp.pettedToday,
      treatedToday: sp.treatedToday,
      behaviorState: sp.behaviorState,
      behaviorTimer: sp.behaviorTimer,
      perkCooldown: sp.perkCooldown,
    });
  }

  const wildlife = new Map<EntityId, WildlifeEntity>();
  for (const wl of payload.wildlife) {
    wildlife.set(wl.id, {
      ...wl,
      stateTimer: Math.max(0, wl.stateTimer),
      prevX: wl.x,
      prevY: wl.y,
      prevZ: wl.z,
      tameLevel: wl.tameLevel,
    });
  }

  const enemies = new Map<EntityId, EnemyEntity>();
  for (const se of payload.enemies) {
    enemies.set(se.id, { ...se, prevX: se.x, prevY: se.y });
  }

  const projectiles = new Map<EntityId, ProjectileEntity>();
  for (const spr of payload.projectiles) {
    projectiles.set(spr.id, { ...spr, prevX: spr.x, prevY: spr.y });
  }

  const drops = new Map<EntityId, DropEntity>();
  for (const sd of payload.drops) {
    drops.set(sd.id, { ...sd });
  }

  const wildlifeTrust = createEmptyWildlifeTrust();
  for (const wid of WILDLIFE_IDS) {
    const val = payload.wildlifeTrust[wid];
    if (typeof val === 'number') wildlifeTrust[wid] = val;
  }

  const activeEvent = payload.activeEvent
    ? {
        ...payload.activeEvent,
        ...(payload.activeEvent.peddlerOffers
          ? { peddlerOffers: payload.activeEvent.peddlerOffers.map((o) => ({ ...o })) }
          : {}),
      }
    : null;

  grid.chunkDirty.fill(DIRTY_TERRAIN | DIRTY_FOG | DIRTY_NAV);
  cavern.chunkDirty.fill(DIRTY_CAVERN);
  grid.navVersion++;
  grid.miasmaVersion++;
  grid.seaFogVersion++;
  cavern.cavernVersion++;

  const frostwardDaysLeft = Math.max(payload.buffs.frostwardDaysLeft, payload.frostwardDaysRemaining);
  const deepheartCleansed =
    payload.deepheartCleansed || Boolean(shrines.get('deepheart_sanctum')?.cleansed);

  const state: SimState = {
    saveVersion: SAVE_VERSION,
    tick: payload.tick,
    nextEntityId: Math.max(payload.nextEntityId, maxUsedObsId + 1),
    world,
    chemistry,
    rngSim: new SeededRng(payload.rngSimState),
    rngWeather: new SeededRng(payload.rngWeatherState),
    rngEcology: new SeededRng(payload.rngEcologyState),
    day: payload.day,
    phase: payload.phase,
    clockHour: payload.clockHour,
    phaseElapsed: payload.phaseElapsed,
    dayDurationSeconds: payload.dayDurationSeconds,
    duskDurationSeconds: payload.duskDurationSeconds,
    paused: payload.paused,
    speed: payload.speed,
    difficulty: payload.difficulty,
    peacefulMode: payload.peacefulMode,
    moonModifier: payload.moonModifier,
    isLanternNight: payload.isLanternNight,
    sandboxRules: { ...payload.sandboxRules },
    activeLayer: payload.activeLayer,
    weather: { ...payload.weather },
    discoveredPortalsCount,
    deepheartCleansed,
    activeEvent,
    lastEventEndDay: payload.lastEventEndDay,
    wildlifeTrust,
    wildlifeOfferings: payload.wildlifeOfferings.map((off) => ({ ...off })),
    discoveredRumors: payload.discoveredRumors.map((r) => ({ ...r })),
    wallet,
    seeds,
    selectedSeed: payload.selectedSeed,
    cabinBuildingId: payload.cabinBuildingId,
    cabinWarmth: payload.cabinWarmth,
    cabinMaxWarmth: payload.cabinMaxWarmth,
    cabinWardCooldown: payload.cabinWardCooldown,
    sparkCooldown: payload.sparkCooldown,
    cozinessScore: payload.cozinessScore,
    cozinessStars: payload.cozinessStars,
    reclamationTier: payload.reclamationTier,
    reclaimedPct: payload.reclaimedPct,
    lighthouseLit: payload.lighthouseLit,
    ferryPierRestored: payload.ferryPierRestored,
    buildings,
    crops,
    obstacles,
    shrines,
    villagers,
    pendingVisitors: payload.pendingVisitors.map((pv) => ({
      ...pv,
      traits: [pv.traits[0], pv.traits[1]] as const,
    })),
    pets,
    wildlife,
    floraBlooms: payload.floraBlooms.map((fb) => ({ ...fb })),
    enemies,
    projectiles,
    drops,
    waveForecast: payload.waveForecast
      ? {
          ...payload.waveForecast,
          sectors: payload.waveForecast.sectors.map((sec) => ({
            ...sec,
            counts: { ...sec.counts },
          })),
        }
      : null,
    waveQueue: payload.waveQueue.map((w) => ({ ...w })),
    nightStats: { ...payload.nightStats },
    buffs: {
      ...payload.buffs,
      frostwardDaysLeft,
    },
    onboarding: {
      active: payload.onboarding.active,
      dismissed: payload.onboarding.dismissed,
      step: payload.onboarding.step,
      flags: { ...payload.onboarding.flags },
    },
    totalNightsSurvived: payload.stats.totalNightsSurvived,
    totalMonstersDefeated: payload.stats.totalMonstersDefeated,
    trophyUnlocked: payload.stats.trophyUnlocked,
    lastDawnSummary: payload.lastDawnSummary ? { ...payload.lastDawnSummary } : null,
    wardFieldDirty: true,
    flowFieldDirty: true,
    cozinessDirty: true,
    lightsDirty: true,
    cachedStaticLights: [],
    cachedOnboardingPointer: null,
    uiRevision: 1,
  };

  normalizeStaleDawnSummary(state);

  recomputeCavernLightField(state, content);
  if (payload.cavernDelta.lightDeltas) {
    for (const [idx, val1000] of payload.cavernDelta.lightDeltas) {
      if (idx >= 0 && idx < tileCount) cavern.lightField[idx] = val1000 / 1000;
    }
  }
  rebuildStaticLightCache(state, content);
  return state;
}

/** Backward-compatible aliases for Rev 5 hydration. */
export const hydrateV4PayloadToState = hydrateV5PayloadToState;
export const hydrateV3PayloadToState = hydrateV5PayloadToState;

// ─── JSON Dispatch Helper (v5 / v4 / v3 / v2 / v1) ───────────────────────────
export function parseAnySaveJson(
  rawJson: string,
  content: ContentRegistries,
  generateWorld: WorldGeneratorFn,
  createWorld: WorldStateFactoryFn,
): { state: SimState; migratedFrom?: MigratedSourceVersion } | null {
  try {
    const parsed: unknown = JSON.parse(rawJson);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    const version = (parsed as Record<string, unknown>).version;

    if (version === SAVE_VERSION) {
      if (!validateSavePayloadV5(parsed)) return null;
      return {
        state: hydrateV5PayloadToState(parsed, content, generateWorld, createWorld),
      };
    }

    if (version === 4) {
      if (!validateSavePayloadV4(parsed)) return null;
      const migrated = migrateV4ToV5(parsed, content, generateWorld, createWorld);
      return migrated ? { state: migrated, migratedFrom: 4 } : null;
    }

    if (version === 3) {
      if (!validateSavePayloadV3(parsed)) return null;
      const migrated = migrateV3ToV5(parsed, content, generateWorld, createWorld);
      return migrated ? { state: migrated, migratedFrom: 3 } : null;
    }

    if (version === 2) {
      if (!validateLegacyV2State(parsed)) return null;
      const migrated = migrateV2ToV5(parsed, content, generateWorld, createWorld);
      return migrated ? { state: migrated, migratedFrom: 2 } : null;
    }

    if (version === 1) {
      if (!validateLegacyV1State(parsed)) return null;
      const migrated = migrateV1ToV5(parsed, content, generateWorld, createWorld);
      return migrated ? { state: migrated, migratedFrom: 1 } : null;
    }

    return null;
  } catch {
    return null;
  }
}

// ─── Portable Save Codes: HH5. / HH5U. / HH4. / HH3. / HH2: / HH1: / JSON ───
export async function exportSaveCodeAsync(
  state: SimState,
  baselineOpts?: EncodeBaselineOptions,
): Promise<string> {
  const payload = encodeStateToV5Payload(state, baselineOpts);
  const json = JSON.stringify(payload);
  const utf8Bytes = new TextEncoder().encode(json);

  const compressed = await compressDeflateRawSafe(utf8Bytes);
  if (compressed && compressed.length > 0) {
    return `${HH5_COMPRESSED_PREFIX}${crc32Hex(compressed)}.${bytesToBase64Url(compressed)}`;
  }

  return `${HH5_UNCOMPRESSED_PREFIX}${crc32Hex(utf8Bytes)}.${bytesToBase64Url(utf8Bytes)}`;
}

async function decodeCrcEnvelope(
  rest: string,
  compressed: boolean,
): Promise<string | null> {
  const dotIdx = rest.indexOf('.');
  if (dotIdx !== 8 || rest.indexOf('.', dotIdx + 1) !== -1) return null;
  const expectedCrc = rest.slice(0, 8).toLowerCase();
  if (!/^[0-9a-f]{8}$/.test(expectedCrc)) return null;
  const encodedPayload = rest.slice(9);
  const rawBytes = base64UrlToBytes(encodedPayload);
  if (!rawBytes || rawBytes.length === 0) return null;
  if (crc32Hex(rawBytes) !== expectedCrc) return null;

  const utf8Bytes = compressed ? await decompressDeflateRawSafe(rawBytes) : rawBytes;
  if (!utf8Bytes) return null;

  return new TextDecoder('utf-8', { fatal: true }).decode(utf8Bytes);
}

export async function importSaveCodeAsync(
  rawCode: string,
  content: ContentRegistries,
  generateWorld: WorldGeneratorFn,
  createWorld: WorldStateFactoryFn,
): Promise<{ state: SimState; migratedFrom?: MigratedSourceVersion } | null> {
  try {
    if (typeof rawCode !== 'string') return null;
    const trimmed = rawCode.trim();
    if (trimmed.length === 0) return null;

    // 1. Raw JSON fallback (v1, v2, v3, v4, or v5)
    if (trimmed.startsWith('{')) {
      return parseAnySaveJson(trimmed, content, generateWorld, createWorld);
    }

    const compact = trimmed.replace(/\s+/g, '');

    // 2. Rev 5.0 compressed (HH5.) and uncompressed (HH5U.)
    if (compact.startsWith(HH5_COMPRESSED_PREFIX)) {
      const json = await decodeCrcEnvelope(compact.slice(HH5_COMPRESSED_PREFIX.length), true);
      return json ? parseAnySaveJson(json, content, generateWorld, createWorld) : null;
    }
    if (compact.startsWith(HH5_UNCOMPRESSED_PREFIX)) {
      const json = await decodeCrcEnvelope(compact.slice(HH5_UNCOMPRESSED_PREFIX.length), false);
      return json ? parseAnySaveJson(json, content, generateWorld, createWorld) : null;
    }

    // 3. Legacy Rev 4.0 compressed (HH4.) and uncompressed (HH4U.)
    if (compact.startsWith(HH4_COMPRESSED_PREFIX)) {
      const json = await decodeCrcEnvelope(compact.slice(HH4_COMPRESSED_PREFIX.length), true);
      return json ? parseAnySaveJson(json, content, generateWorld, createWorld) : null;
    }
    if (compact.startsWith(HH4_UNCOMPRESSED_PREFIX)) {
      const json = await decodeCrcEnvelope(compact.slice(HH4_UNCOMPRESSED_PREFIX.length), false);
      return json ? parseAnySaveJson(json, content, generateWorld, createWorld) : null;
    }

    // 4. Legacy Rev 3.0 compressed (HH3.) and uncompressed (HH3U.)
    if (compact.startsWith(HH3_COMPRESSED_PREFIX)) {
      const json = await decodeCrcEnvelope(compact.slice(HH3_COMPRESSED_PREFIX.length), true);
      return json ? parseAnySaveJson(json, content, generateWorld, createWorld) : null;
    }
    if (compact.startsWith(HH3_UNCOMPRESSED_PREFIX)) {
      const json = await decodeCrcEnvelope(compact.slice(HH3_UNCOMPRESSED_PREFIX.length), false);
      return json ? parseAnySaveJson(json, content, generateWorld, createWorld) : null;
    }

    // 5. Legacy Rev 2.0 (HH2: / HH2.) and Rev 1.0 (HH1: / HH1.) portable codes
    if (
      compact.startsWith(HH2_CODE_PREFIX) ||
      compact.startsWith(HH1_CODE_PREFIX) ||
      compact.startsWith(HH2_DOT_PREFIX) ||
      compact.startsWith(HH1_DOT_PREFIX)
    ) {
      const payloadPart = compact.slice(4);
      if (payloadPart.indexOf('.') === 8) {
        const jsonFromEnv = await decodeCrcEnvelope(payloadPart, false);
        if (jsonFromEnv) {
          return parseAnySaveJson(jsonFromEnv, content, generateWorld, createWorld);
        }
      }
      const utf8Bytes = base64UrlToBytes(payloadPart);
      if (!utf8Bytes || utf8Bytes.length === 0) return null;

      const json = new TextDecoder('utf-8', { fatal: true }).decode(utf8Bytes);
      return parseAnySaveJson(json, content, generateWorld, createWorld);
    }

    return null;
  } catch {
    return null;
  }
}
