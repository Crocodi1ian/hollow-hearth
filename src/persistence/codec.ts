import type { ContentRegistries } from '../content/registry.ts';
import { SeededRng } from '../core/prng.ts';
import {
  CROP_IDS,
  RESOURCE_IDS,
  type CropId,
  type EntityId,
  type PetId,
  type ResourceId,
  type ShrineId,
} from '../core/types.ts';
import {
  createEmptySeeds,
  createEmptyWallet,
  rebuildStaticLightCache,
  type BuildingEntity,
  type CropEntity,
  type DropEntity,
  type EnemyEntity,
  type ObstacleEntity,
  type PetEntity,
  type ProjectileEntity,
  type ShrineEntity,
  type SimState,
  type VillagerEntity,
} from '../sim/state.ts';
import {
  DIRTY_FOG,
  DIRTY_NAV,
  DIRTY_TERRAIN,
  MOVE_COST_BOG,
  MOVE_COST_BUILDING_BREACH,
  MOVE_COST_IMPASSABLE,
  MOVE_COST_NORMAL,
  MOVE_COST_PATH,
  MOVE_COST_ROUGH,
  MOVE_COST_WALL_BREACH,
  TerrainId,
  TILE_FLAG_PATH,
  TILE_FLAG_PATH_TIER2,
  TILE_FLAG_PIER,
  TILE_FLAG_RECLAIMED_EVER,
  TILE_FLAG_TILLED,
  TILE_FLAG_WATERED,
  TILE_FLAG_WATERED_BONUS,
  type WorldGeneratorFn,
  type WorldStateFactoryFn,
} from '../world/types.ts';
import { migrateV1ToV3, migrateV2ToV3 } from './migrations.ts';
import {
  decodeReclaimedRle,
  encodeReclaimedRle,
  HH1_CODE_PREFIX,
  HH2_CODE_PREFIX,
  HH3_COMPRESSED_PREFIX,
  HH3_UNCOMPRESSED_PREFIX,
  SAVE_VERSION,
  validateLegacyV1State,
  validateLegacyV2State,
  validateSavePayloadV3,
  type AddedObstacleRecord,
  type PartialFogRecord,
  type SavePayloadV3,
  type TileDeltaRecord,
} from './schema.ts';

const DYNAMIC_TILE_FLAG_MASK =
  TILE_FLAG_PATH |
  TILE_FLAG_TILLED |
  TILE_FLAG_WATERED |
  TILE_FLAG_WATERED_BONUS |
  TILE_FLAG_PATH_TIER2 |
  TILE_FLAG_PIER;

const MAX_DECOMPRESSED_BYTES = 16 * 1024 * 1024;

function terrainNativeMoveCost(terrain: number): number {
  switch (terrain) {
    case TerrainId.MARSH_BOG:
      return MOVE_COST_BOG;
    case TerrainId.SHOALS_BEACH:
    case TerrainId.BASALT_CRAG:
      return MOVE_COST_ROUGH;
    case TerrainId.DEEP_OCEAN:
    case TerrainId.SHALLOW_WATER:
    case TerrainId.CLIFF_ROCK:
      return MOVE_COST_IMPASSABLE;
    default:
      return MOVE_COST_NORMAL;
  }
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

  // Attach error capture to write pipeline so hostile streams never emit unhandled rejections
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

// ─── Seed + Sparse Delta Extractor ───────────────────────────────────────────
export function encodeStateToV3Payload(state: SimState): SavePayloadV3 {
  const { world } = state;
  const { grid, config } = world;
  const tileCount = grid.width * grid.height;

  // Sparse non-zero wallet & seed records
  const sparseWallet: Partial<Record<ResourceId, number>> = {};
  for (const id of RESOURCE_IDS) {
    if (state.wallet[id] !== 0) sparseWallet[id] = state.wallet[id];
  }
  const sparseSeeds: Partial<Record<CropId, number>> = {};
  for (const id of CROP_IDS) {
    if (state.seeds[id] !== 0) sparseSeeds[id] = state.seeds[id];
  }

  // Reclaimed bitset RLE + sparse fractional miasma/seaFog deltas for exact checksum parity
  const reclaimedRle = encodeReclaimedRle(grid.islandMiasma, 0.35);
  const partialMiasma: PartialFogRecord[] = [];
  const seaFogDeltas: PartialFogRecord[] = [];
  const tileFlagDeltas: TileDeltaRecord[] = [];

  for (let i = 0; i < tileCount; i++) {
    const m = grid.islandMiasma[i];
    if (m > 0.0005 && m < 0.9995) {
      partialMiasma.push([i, Math.round(m * 1000)]);
    }
    const sf = grid.seaFogCurr[i];
    if (sf > 0.0005) {
      seaFogDeltas.push([i, Math.round(sf * 1000)]);
    }
    const dynFlags = grid.tileFlags[i] & DYNAMIC_TILE_FLAG_MASK;
    if (dynFlags !== 0) {
      tileFlagDeltas.push([i, dynFlags]);
    }
  }

  // Obstacle deltas relative to deterministic world.initialObstacles
  const initialObsByIdx = new Map<number, { kind: ObstacleEntity['kind']; hp: number }>();
  for (const initObs of world.initialObstacles) {
    if (world.inBounds(initObs.tx, initObs.ty)) {
      initialObsByIdx.set(world.tileIndex(initObs.tx, initObs.ty), {
        kind: initObs.kind,
        hp: initObs.hp,
      });
    }
  }

  const currentObsByIdx = new Map<number, ObstacleEntity>();
  for (const obs of state.obstacles.values()) {
    if (world.inBounds(obs.tx, obs.ty)) {
      currentObsByIdx.set(world.tileIndex(obs.tx, obs.ty), obs);
    }
  }

  const clearedObstacleTiles: number[] = [];
  const addedObstacles: AddedObstacleRecord[] = [];

  for (const [idx, initObs] of initialObsByIdx.entries()) {
    const cur = currentObsByIdx.get(idx);
    if (!cur) {
      clearedObstacleTiles.push(idx);
    } else if (cur.kind !== initObs.kind || cur.hp !== initObs.hp) {
      clearedObstacleTiles.push(idx);
      addedObstacles.push([cur.tx, cur.ty, cur.kind, cur.hp]);
    }
  }
  for (const [idx, cur] of currentObsByIdx.entries()) {
    if (!initialObsByIdx.has(idx)) {
      addedObstacles.push([cur.tx, cur.ty, cur.kind, cur.hp]);
    }
  }

  const rngState = state.rngSim.getState();

  const payload: SavePayloadV3 = {
    version: SAVE_VERSION,
    worldConfig: {
      seed: config.seed,
      width: config.width,
      height: config.height,
      generatorVersion: 3,
    },
    rngSimState: [rngState[0], rngState[1], rngState[2], rngState[3]],
    tick: state.tick,
    nextEntityId: state.nextEntityId,
    day: state.day,
    phase: state.phase,
    clockHour: state.clockHour,
    phaseElapsed: state.phaseElapsed,
    dayDurationSeconds: state.dayDurationSeconds,
    duskDurationSeconds: state.duskDurationSeconds,
    paused: state.paused,
    speed: state.speed,
    difficulty: state.difficulty,
    peacefulMode: state.peacefulMode,
    moonModifier: state.moonModifier,
    isLanternNight: state.isLanternNight,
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
    nightStats: { ...state.nightStats },
    lastDawnSummary: state.lastDawnSummary ? { ...state.lastDawnSummary } : null,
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
    clearedObstacleTiles,
    addedObstacles,
    buildings: Array.from(state.buildings.values()).map((b) => ({
      id: b.id,
      defId: b.defId,
      tx: b.tx,
      ty: b.ty,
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
    })),
    crops: Array.from(state.crops.values()).map((c) => ({
      id: c.id,
      cropId: c.cropId,
      tx: c.tx,
      ty: c.ty,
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
      return {
        id: v.id,
        archetypeId: v.archetypeId,
        name: v.name,
        title: v.title,
        visualVariant: v.visualVariant,
        traits: [v.traits[0], v.traits[1]],
        preferredJob: v.preferredJob,
        favoriteGift: v.favoriteGift,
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
        warmth: v.warmth,
        rest: v.rest,
        social: v.social,
        mood: v.mood,
        spookedTimer: v.spookedTimer,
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
    enemies: Array.from(state.enemies.values()).map((e) => ({
      id: e.id,
      defId: e.defId,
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
    projectiles: Array.from(state.projectiles.values()).map((pr) => ({
      id: pr.id,
      kind: pr.kind,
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
      x: d.x,
      y: d.y,
      embers: d.embers,
      timber: d.timber,
      stone: d.stone,
      witchstone: d.witchstone,
      age: d.age,
    })),
    waveQueue: state.waveQueue.map((w) => ({ ...w })),
  };

  if (partialMiasma.length > 0) payload.partialMiasma = partialMiasma;
  if (seaFogDeltas.length > 0) payload.seaFogDeltas = seaFogDeltas;

  return payload;
}

// ─── Seed + Sparse Delta Hydrator ────────────────────────────────────────────
export function hydrateV3PayloadToState(
  payload: SavePayloadV3,
  content: ContentRegistries,
  generateWorld: WorldGeneratorFn,
  createWorld: WorldStateFactoryFn,
): SimState {
  const generated = generateWorld(payload.worldConfig, content);
  const world = createWorld(generated);
  const { grid } = world;
  const tileCount = grid.width * grid.height;

  // Reset occupancy tables before applying persisted entities & deltas
  grid.buildingAt.fill(0);
  grid.obstacleAt.fill(0);
  grid.cropAt.fill(0);
  grid.shrineAt.fill(0);
  grid.seaFogCurr.fill(0);
  grid.seaFogNext.fill(0);

  // 1. Apply reclaimed RLE bitset + exact partial miasma & seaFog deltas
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
      // Clear dynamic flags before re-applying sparse tileFlagDeltas
      grid.tileFlags[i] &= ~DYNAMIC_TILE_FLAG_MASK;
    }
  }

  if (payload.partialMiasma) {
    for (const [idx, val1000] of payload.partialMiasma) {
      if (idx >= 0 && idx < tileCount) {
        grid.islandMiasma[idx] = val1000 / 1000;
      }
    }
  }

  if (payload.seaFogDeltas) {
    for (const [idx, val1000] of payload.seaFogDeltas) {
      if (idx >= 0 && idx < tileCount) {
        grid.seaFogCurr[idx] = val1000 / 1000;
      }
    }
  }

  let reclaimedLand = 0;
  for (let i = 0; i < tileCount; i++) {
    const t = grid.terrainId[i];
    const isLand = t >= TerrainId.SHOALS_BEACH && t <= TerrainId.CLIFF_ROCK;
    if (isLand && grid.islandMiasma[i] < 0.35) {
      reclaimedLand++;
    }
  }
  world.reclaimedLandTiles = reclaimedLand;

  // 2. Apply sparse dynamic tile flags (paths, tilled soil, watered, piers)
  const pathCoords: Array<{ tx: number; ty: number }> = [];
  for (const [idx, flags] of payload.tileFlagDeltas) {
    if (idx < 0 || idx >= tileCount) continue;
    const masked = flags & DYNAMIC_TILE_FLAG_MASK;
    grid.tileFlags[idx] |= masked;
    if ((masked & TILE_FLAG_PATH) !== 0) {
      const tx = idx % grid.width;
      const ty = Math.floor(idx / grid.width);
      grid.moveCost[idx] = MOVE_COST_PATH;
      pathCoords.push({ tx, ty });
    }
  }
  for (const pt of pathCoords) {
    world.recomputePathWallMaskAround(pt.tx, pt.ty);
  }

  // 3. Reconstruct wallet & seeds from sparse maps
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

  // 4. Hydrate Buildings
  const buildings = new Map<EntityId, BuildingEntity>();
  for (const sb of payload.buildings) {
    const def = content.buildings.get(sb.defId);
    const entity: BuildingEntity = {
      id: sb.id,
      defId: sb.defId,
      tx: sb.tx,
      ty: sb.ty,
      width: def.size[0],
      height: def.size[1],
      level: sb.level,
      hp: sb.hp,
      maxHp: sb.maxHp,
      ruined: sb.ruined,
      constructionProgress: sb.constructionProgress,
      overbright: sb.overbright,
      cooldown: sb.cooldown,
      lastAngle: sb.lastAngle,
      pulseTimer: sb.pulseTimer,
      targeting: sb.targeting,
      assignedVillagerIds: [...sb.assignedVillagerIds],
    };
    buildings.set(entity.id, entity);
    const tileMoveCost = def.isPathFlag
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
        if (world.inBounds(px, py)) {
          const idx = world.tileIndex(px, py);
          if (!def.isPathFlag) grid.buildingAt[idx] = entity.id;
          if (!entity.ruined) {
            grid.moveCost[idx] = tileMoveCost;
            if (def.isWall) world.recomputePathWallMaskAround(px, py);
          }
        }
      }
    }
  }

  // 5. Hydrate Shrines
  const shrines = new Map<ShrineId, ShrineEntity>();
  for (const sh of payload.shrines) {
    const entity: ShrineEntity = { ...sh };
    shrines.set(entity.shrineId, entity);
    if (world.inBounds(entity.tx, entity.ty)) {
      grid.shrineAt[world.tileIndex(entity.tx, entity.ty)] = entity.id;
    }
  }

  // 6. Hydrate Crops
  const crops = new Map<EntityId, CropEntity>();
  for (const c of payload.crops) {
    const entity: CropEntity = { ...c };
    crops.set(entity.id, entity);
    if (world.inBounds(entity.tx, entity.ty)) {
      grid.cropAt[world.tileIndex(entity.tx, entity.ty)] = entity.id;
    }
  }

  // 7. Reconstruct Obstacles from procedural baseline minus cleared + added
  // Allocate into unused positive IDs so repeated save/load cycles never inflate nextEntityId
  const usedIds = new Set<number>();
  for (const b of payload.buildings) usedIds.add(b.id);
  for (const c of payload.crops) usedIds.add(c.id);
  for (const sh of payload.shrines) usedIds.add(sh.id);
  for (const v of payload.villagers) usedIds.add(v.id);
  for (const pv of payload.pendingVisitors) usedIds.add(pv.id);
  for (const p of payload.pets) usedIds.add(p.id);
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

  const clearedSet = new Set<number>(payload.clearedObstacleTiles);
  const obstacles = new Map<EntityId, ObstacleEntity>();

  for (const initObs of world.initialObstacles) {
    if (!world.inBounds(initObs.tx, initObs.ty)) continue;
    const idx = world.tileIndex(initObs.tx, initObs.ty);
    if (clearedSet.has(idx)) continue;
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
      hp: initObs.hp,
      maxHp: def.maxHp,
    });
    grid.obstacleAt[idx] = id;
    grid.moveCost[idx] = MOVE_COST_IMPASSABLE;
  }

  for (const [tx, ty, kind, hp] of payload.addedObstacles) {
    if (!world.inBounds(tx, ty)) continue;
    const idx = world.tileIndex(tx, ty);
    if (grid.buildingAt[idx] !== 0 || grid.shrineAt[idx] !== 0) continue;
    const prevObs = grid.obstacleAt[idx];
    if (prevObs !== 0) obstacles.delete(prevObs);
    const id = allocObstacleId();
    const def = content.obstacles[kind];
    obstacles.set(id, {
      id,
      kind,
      tx,
      ty,
      hp,
      maxHp: def.maxHp,
    });
    grid.obstacleAt[idx] = id;
    grid.moveCost[idx] = MOVE_COST_IMPASSABLE;
  }

  // Restore terrain-native moveCost on cleared obstacle tiles without buildings/obstacles/paths
  for (const idx of clearedSet) {
    if (
      idx >= 0 &&
      idx < tileCount &&
      grid.buildingAt[idx] === 0 &&
      grid.obstacleAt[idx] === 0 &&
      (grid.tileFlags[idx] & TILE_FLAG_PATH) === 0
    ) {
      const t = grid.terrainId[idx];
      if (t >= TerrainId.SHOALS_BEACH && t <= TerrainId.BASALT_CRAG) {
        grid.moveCost[idx] = terrainNativeMoveCost(t);
      }
    }
  }

  // 8. Hydrate Villagers, Pets, Enemies, Projectiles, Drops
  const villagers = new Map<EntityId, VillagerEntity>();
  for (const sv of payload.villagers) {
    const bonds: Record<EntityId, number> = {};
    for (const [k, val] of Object.entries(sv.bonds)) {
      const numKey = Number(k);
      if (Number.isInteger(numKey) && numKey >= 1) {
        bonds[numKey] = val;
      }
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
      warmth: sv.warmth,
      rest: sv.rest,
      social: sv.social,
      mood: sv.mood,
      spookedTimer: sv.spookedTimer,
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

  const enemies = new Map<EntityId, EnemyEntity>();
  for (const se of payload.enemies) {
    enemies.set(se.id, {
      ...se,
      prevX: se.x,
      prevY: se.y,
    });
  }

  const projectiles = new Map<EntityId, ProjectileEntity>();
  for (const spr of payload.projectiles) {
    projectiles.set(spr.id, {
      ...spr,
      prevX: spr.x,
      prevY: spr.y,
    });
  }

  const drops = new Map<EntityId, DropEntity>();
  for (const sd of payload.drops) {
    drops.set(sd.id, { ...sd });
  }

  grid.chunkDirty.fill(DIRTY_TERRAIN | DIRTY_FOG | DIRTY_NAV);
  grid.navVersion++;
  grid.fogVersion++;

  const state: SimState = {
    saveVersion: SAVE_VERSION,
    tick: payload.tick,
    nextEntityId: Math.max(payload.nextEntityId, maxUsedObsId + 1),
    world,
    rngSim: new SeededRng(payload.rngSimState),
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
    buffs: { ...payload.buffs },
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

  rebuildStaticLightCache(state, content);
  return state;
}

// ─── JSON Dispatch Helper (v3 / v2 / v1) ─────────────────────────────────────
export function parseAnySaveJson(
  rawJson: string,
  content: ContentRegistries,
  generateWorld: WorldGeneratorFn,
  createWorld: WorldStateFactoryFn,
): { state: SimState; migratedFrom?: 1 | 2 } | null {
  try {
    const parsed: unknown = JSON.parse(rawJson);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    const version = (parsed as Record<string, unknown>).version;

    if (version === SAVE_VERSION) {
      if (!validateSavePayloadV3(parsed)) return null;
      return {
        state: hydrateV3PayloadToState(parsed, content, generateWorld, createWorld),
      };
    }

    if (version === 2) {
      if (!validateLegacyV2State(parsed)) return null;
      const migrated = migrateV2ToV3(parsed, content, generateWorld, createWorld);
      return migrated ? { state: migrated, migratedFrom: 2 } : null;
    }

    if (version === 1) {
      if (!validateLegacyV1State(parsed)) return null;
      const migrated = migrateV1ToV3(parsed, content, generateWorld, createWorld);
      return migrated ? { state: migrated, migratedFrom: 1 } : null;
    }

    return null;
  } catch {
    return null;
  }
}

// ─── Portable Save Codes: HH3. (deflate-raw) / HH3U. / HH2: / HH1: / JSON ───
export async function exportSaveCodeAsync(state: SimState): Promise<string> {
  const payload = encodeStateToV3Payload(state);
  const json = JSON.stringify(payload);
  const utf8Bytes = new TextEncoder().encode(json);

  const compressed = await compressDeflateRawSafe(utf8Bytes);
  if (compressed && compressed.length > 0) {
    return `${HH3_COMPRESSED_PREFIX}${crc32Hex(compressed)}.${bytesToBase64Url(compressed)}`;
  }

  return `${HH3_UNCOMPRESSED_PREFIX}${crc32Hex(utf8Bytes)}.${bytesToBase64Url(utf8Bytes)}`;
}

export async function importSaveCodeAsync(
  rawCode: string,
  content: ContentRegistries,
  generateWorld: WorldGeneratorFn,
  createWorld: WorldStateFactoryFn,
): Promise<{ state: SimState; migratedFrom?: 1 | 2 } | null> {
  try {
    if (typeof rawCode !== 'string') return null;
    const trimmed = rawCode.trim();
    if (trimmed.length === 0) return null;

    // 1. Raw JSON fallback (v1, v2, or v3)
    if (trimmed.startsWith('{')) {
      return parseAnySaveJson(trimmed, content, generateWorld, createWorld);
    }

    // Remove line-wrap whitespace inside portable codes
    const compact = trimmed.replace(/\s+/g, '');

    // 2. HH3.<crc32_8hex>.<base64url(deflate-raw(utf8))>
    if (compact.startsWith(HH3_COMPRESSED_PREFIX)) {
      const rest = compact.slice(HH3_COMPRESSED_PREFIX.length);
      const dotIdx = rest.indexOf('.');
      if (dotIdx !== 8 || rest.indexOf('.', dotIdx + 1) !== -1) return null;
      const expectedCrc = rest.slice(0, 8).toLowerCase();
      if (!/^[0-9a-f]{8}$/.test(expectedCrc)) return null;
      const encodedPayload = rest.slice(9);
      const compressedBytes = base64UrlToBytes(encodedPayload);
      if (!compressedBytes || compressedBytes.length === 0) return null;
      if (crc32Hex(compressedBytes) !== expectedCrc) return null;

      const decompressed = await decompressDeflateRawSafe(compressedBytes);
      if (!decompressed) return null;

      const json = new TextDecoder('utf-8', { fatal: true }).decode(decompressed);
      return parseAnySaveJson(json, content, generateWorld, createWorld);
    }

    // 3. HH3U.<crc32_8hex>.<base64url(utf8)> uncompressed fallback
    if (compact.startsWith(HH3_UNCOMPRESSED_PREFIX)) {
      const rest = compact.slice(HH3_UNCOMPRESSED_PREFIX.length);
      const dotIdx = rest.indexOf('.');
      if (dotIdx !== 8 || rest.indexOf('.', dotIdx + 1) !== -1) return null;
      const expectedCrc = rest.slice(0, 8).toLowerCase();
      if (!/^[0-9a-f]{8}$/.test(expectedCrc)) return null;
      const encodedPayload = rest.slice(9);
      const utf8Bytes = base64UrlToBytes(encodedPayload);
      if (!utf8Bytes || utf8Bytes.length === 0) return null;
      if (crc32Hex(utf8Bytes) !== expectedCrc) return null;

      const json = new TextDecoder('utf-8', { fatal: true }).decode(utf8Bytes);
      return parseAnySaveJson(json, content, generateWorld, createWorld);
    }

    // 4. Legacy Rev 2.0 (HH2:) and Rev 1.0 (HH1:) portable codes
    if (compact.startsWith(HH2_CODE_PREFIX) || compact.startsWith(HH1_CODE_PREFIX)) {
      const prefixLen = compact.startsWith(HH2_CODE_PREFIX)
        ? HH2_CODE_PREFIX.length
        : HH1_CODE_PREFIX.length;
      const payload = compact.slice(prefixLen);
      const utf8Bytes = base64UrlToBytes(payload);
      if (!utf8Bytes || utf8Bytes.length === 0) return null;

      const json = new TextDecoder('utf-8', { fatal: true }).decode(utf8Bytes);
      return parseAnySaveJson(json, content, generateWorld, createWorld);
    }

    return null;
  } catch {
    return null;
  }
}
