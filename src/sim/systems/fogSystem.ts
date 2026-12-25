import type { ContentRegistries } from '../../content/registry.ts';
import type { SimulationEventBus } from '../../core/events.ts';
import { TerrainId, type WardEmitter } from '../../world/types.ts';
import { getWarmthTier } from '../state.ts';
import type { SimState } from '../types.ts';
import { getPetStars } from './economySystem.ts';

/**
 * Single authoritative surface Shrine discovery radius (P1 fix eliminating 2.5 vs 4.5 split).
 */
export const SHRINE_DISCOVERY_BASE_RADIUS = 4.5;

const DREAD_SHROUD_RADIUS_PENALTY = 2;
const HIGHLAND_SEA_FOG_CHANNEL_ELEVATION_M = 4.0;

export function hasUnlockedVillagerPerk(state: SimState, archetypeId: string): boolean {
  for (const v of state.villagers.values()) {
    if (v.archetypeId === archetypeId && v.perkUnlocked) {
      return true;
    }
  }
  return false;
}

/**
 * Poe the Velvet Raven's scouting bonus (+6..+10 tiles by star tier, plus +3 tailwind during Leaf Gales).
 */
export function getPoeScoutBonus(state: SimState, content: ContentRegistries): number {
  const poe = state.pets.get('poe_raven');
  if (!poe || !poe.adopted) return 0;
  const def = content.pets.get('poe_raven');
  const stars = getPetStars(poe);
  const t = (stars - 1) / 4;
  const baseBonus = def.perkTier1Value + (def.perkTier5Value - def.perkTier1Value) * t;
  const tailwindBonus = state.weather.current === 'leaf_gale' ? 3 : 0;
  return baseBonus + tailwindBonus;
}

function hasTier2LanternWorkshop(state: SimState): boolean {
  for (const b of state.buildings.values()) {
    if (
      b.layer === 0 &&
      !b.ruined &&
      b.constructionProgress >= 1 &&
      b.defId === 'lantern_workshop' &&
      b.level >= 2
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Aggregates all active surface (`layer === 0`) positive ward emitters
 * (Cabin Hearth + Warmth bonus, Hearth Beacons, Lantern Spires, Crystal Lens +2 range,
 * Lanternsmith/Incense Overbright, Cleansed Surface Shrines, Grand Lighthouse)
 * minus active unstunned Dread Lantern / Brine Herald chill-shroud debuffs.
 */
export function collectWardEmitters(
  state: SimState,
  content: ContentRegistries,
): WardEmitter[] {
  const emitters: WardEmitter[] = [];
  const grid = state.world.grid;

  const globalOverbright =
    state.buffs.incenseNightsLeft > 0 || state.buffs.hearthOilNightsLeft > 0;
  const hasMarenPerk = hasUnlockedVillagerPerk(state, 'maren_wisp');
  const hasAstralGlassworks = hasTier2LanternWorkshop(state);
  const mistOrStormWeather =
    state.weather.current === 'coastal_mist' || state.weather.current === 'thunderstorm';

  // Collect active unstunned chill-shroud sources first so beacons within shroud range dim by -2 tiles
  const activeShrouds: Array<{ x: number; y: number; radius: number }> = [];
  for (const enemy of state.enemies.values()) {
    if (enemy.layer === 0 && enemy.shroudRadius > 0 && enemy.stunTimer <= 0) {
      activeShrouds.push({ x: enemy.x, y: enemy.y, radius: enemy.shroudRadius });
    }
  }

  const isPeacefulFrontier =
    state.peacefulMode || state.sandboxRules.frontierMode === 'cozy_peaceful';
  const isCoastalRaidNight =
    state.lighthouseLit &&
    (state.phase === 'dusk' || state.phase === 'night') &&
    (!isPeacefulFrontier || state.waveQueue.length > 0 || state.enemies.size > 0) &&
    !state.buffs.festivalActiveTonight &&
    state.moonModifier !== 'peaceful_autumn' &&
    state.moonModifier !== 'all_hallows';

  // 1. Surface Buildings (strictly layer === 0; Cavern Lanterns light CavernGrid.lightField)
  for (const b of state.buildings.values()) {
    if (b.layer !== 0 || b.ruined || b.constructionProgress < 1) continue;
    const def = content.buildings.get(b.defId);
    const bx = b.tx + b.width * 0.5;
    const by = b.ty + b.height * 0.5;

    if (b.defId === 'cabin_hearth') {
      const tierIdx = Math.min(content.cabinTiers.length - 1, Math.max(0, b.level - 1));
      const tier = content.cabinTiers[tierIdx];
      const warmthTier = getWarmthTier(state.cabinWarmth);
      const warmthRadiusBonus = warmthTier === 'toasty' ? 2 : warmthTier === 'cozy' ? 0 : -1;
      const overbrightBonus =
        b.overbright || state.buffs.hearthOilNightsLeft > 0 ? def.overbrightBonus : 0;
      const radius = Math.max(6, tier.fogPushRadius + warmthRadiusBonus + overbrightBonus);
      const power = warmthTier === 'toasty' ? 1.45 : warmthTier === 'cozy' ? 1.25 : 1.0;
      emitters.push({ x: bx, y: by, radius, power });
      continue;
    }

    if (b.defId === 'grand_lighthouse') {
      if (isCoastalRaidNight) {
        emitters.push({ x: bx, y: by, radius: 8, power: 1.35 });
      } else {
        const fullRadius = Math.max(grid.width, grid.height) * 1.5;
        emitters.push({ x: bx, y: by, radius: fullRadius, power: 2.0 });
      }
      continue;
    }

    if (def.fogPushRadius <= 0) continue;

    let radius = def.fogPushRadius;
    if (b.level > 1) {
      radius += b.defId === 'hearth_beacon' ? 3 : def.isFogAnchor ? 2 : 1;
    }
    if (b.defId === 'hearth_beacon' && hasMarenPerk) {
      radius += 1;
    }
    if (def.isFogAnchor && hasAstralGlassworks) {
      radius += 1;
    }

    const isOverbright = b.overbright || (def.isFogAnchor && globalOverbright);
    if (isOverbright) {
      radius += def.overbrightBonus;
    }

    // Cavern Crystal Lens permanently adds +2 fog/light range and pierces mist/storm dimming
    if (b.crystalLensInstalled) {
      radius += 2;
    } else if (mistOrStormWeather && def.isFogAnchor && !isOverbright) {
      radius = Math.max(3, radius - 1);
    }

    // Dread Lantern / Brine Herald chill-shroud dims nearby Beacons & Spires by -2 radius
    let shrouded = false;
    if (def.isFogAnchor && activeShrouds.length > 0) {
      for (let i = 0; i < activeShrouds.length; i++) {
        const sh = activeShrouds[i];
        const dx = bx - sh.x;
        const dy = by - sh.y;
        if (dx * dx + dy * dy <= sh.radius * sh.radius) {
          shrouded = true;
          break;
        }
      }
    }

    if (shrouded) {
      radius = Math.max(2, radius - DREAD_SHROUD_RADIUS_PENALTY);
    }

    const power = def.isFogAnchor
      ? shrouded
        ? 0.85
        : isOverbright || b.crystalLensInstalled
          ? 1.45
          : 1.25
      : 0.9;

    emitters.push({ x: bx, y: by, radius, power });
  }

  // 2. Cleansed Surface Shrines & Lit Grand Lighthouse Cape (layer === 0)
  for (const sh of state.shrines.values()) {
    if (sh.layer !== 0) continue;
    const def = content.shrines.get(sh.shrineId);
    if (def.isLighthouseCape && state.lighthouseLit) {
      if (!isCoastalRaidNight) {
        emitters.push({
          x: sh.tx + 0.5,
          y: sh.ty + 0.5,
          radius: Math.max(grid.width, grid.height) * 1.5,
          power: 2.0,
        });
      }
      continue;
    }
    if (!sh.cleansed) continue;
    emitters.push({
      x: sh.tx + 0.5,
      y: sh.ty + 0.5,
      radius: def.fogPushRadius,
      power: 1.35,
    });
  }

  // 3. Negative WardEmitters for active unstunned Dread Lanterns / Brine Heralds
  for (let i = 0; i < activeShrouds.length; i++) {
    const sh = activeShrouds[i];
    emitters.push({
      x: sh.x,
      y: sh.y,
      radius: sh.radius,
      power: -0.95,
    });
  }

  return emitters;
}

/**
 * Discovers surface shrines (`layer === 0`) whose silhouettes enter scouting range of reclaimed land
 * using the single authoritative `SHRINE_DISCOVERY_BASE_RADIUS` (4.5) + Poe's scouting bonus.
 */
export function discoverNearbyShrines(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
): number {
  const grid = state.world.grid;
  const poeBonus = getPoeScoutBonus(state, content);
  const scoutRange = SHRINE_DISCOVERY_BASE_RADIUS + poeBonus;
  const searchRadius = Math.ceil(scoutRange);
  const rSq = scoutRange * scoutRange;

  let discoveredCount = 0;

  for (const sh of state.shrines.values()) {
    if (sh.discovered || sh.layer !== 0) continue;

    let spotted = false;
    const minX = Math.max(0, sh.tx - searchRadius);
    const maxX = Math.min(grid.width - 1, sh.tx + searchRadius);
    const minY = Math.max(0, sh.ty - searchRadius);
    const maxY = Math.min(grid.height - 1, sh.ty + searchRadius);

    for (let y = minY; y <= maxY && !spotted; y++) {
      const dy = y - sh.ty;
      const dySq = dy * dy;
      const rowOffset = y * grid.width;
      for (let x = minX; x <= maxX; x++) {
        const dx = x - sh.tx;
        if (dx * dx + dySq > rSq) continue;
        const idx = rowOffset + x;
        if (
          grid.terrainId[idx] > TerrainId.SHALLOW_WATER &&
          grid.islandMiasma[idx] < 0.35
        ) {
          spotted = true;
          break;
        }
      }
    }

    if (spotted) {
      sh.discovered = true;
      discoveredCount++;
      state.lightsDirty = true;
      state.uiRevision++;
      bus.emit('shrine:discovered', {
        shrineId: sh.shrineId,
        tx: sh.tx,
        ty: sh.ty,
        layer: 0,
      });
    }
  }

  return discoveredCount;
}

function findPrimaryReclamationOrigin(
  state: SimState,
  content: ContentRegistries,
): { x: number; y: number } {
  let latestAnchorId = 0;
  let originX = state.world.cabinAnchor.tx + 1.5;
  let originY = state.world.cabinAnchor.ty + 1.5;

  for (const b of state.buildings.values()) {
    if (b.layer !== 0 || b.ruined || b.constructionProgress < 1) continue;
    const def = content.buildings.get(b.defId);
    if (def.isFogAnchor && b.id > latestAnchorId) {
      latestAnchorId = b.id;
      originX = b.tx + b.width * 0.5;
      originY = b.ty + b.height * 0.5;
    }
  }

  return { x: originX, y: originY };
}

/**
 * Channels coastal Sea-Fog smoothly around elevated ridges (`elevation >= 4.0m`) so mist curls
 * naturally through valleys, beaches, marshes, and stream beds. Never touches `world.cavern` (layer 1).
 */
function applyElevationSeaFogChanneling(state: SimState): void {
  const grid = state.world.grid;
  const { elevation, terrainId, seaFogCurr } = grid;
  const len = seaFogCurr.length;
  for (let i = 0; i < len; i++) {
    if (terrainId[i] <= TerrainId.SHALLOW_WATER) continue;
    const elev = elevation[i];
    if (elev >= HIGHLAND_SEA_FOG_CHANNEL_ELEVATION_M && seaFogCurr[i] > 0.01) {
      const cap = Math.max(0.08, 1 - (elev - HIGHLAND_SEA_FOG_CHANNEL_ELEVATION_M) * 0.16);
      if (seaFogCurr[i] > cap) {
        seaFogCurr[i] = seaFogCurr[i] * 0.72 + cap * 0.28;
      }
    }
  }
}

/**
 * Dual-layer fog orchestration step (strictly 4 Hz when `runDiffusionTick === true`):
 * - Layer A: Permanent Ancient Island Miasma erosion (bumps ONLY `miasmaVersion`)
 * - Layer B: Wind-advected & elevation-channeled Night Sea-Fog (bumps ONLY `seaFogVersion`)
 * - Strict Cavern Immunity: `layer = 1` (`world.cavern`) is never fogged by Sea-Fog.
 */
export function stepFog(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  dtFog: number,
  runDiffusionTick: boolean,
): void {
  if (!runDiffusionTick) {
    return;
  }

  const grid = state.world.grid;

  let hasActiveShroudEnemy = false;
  for (const enemy of state.enemies.values()) {
    if (enemy.layer === 0 && enemy.shroudRadius > 0) {
      hasActiveShroudEnemy = true;
      break;
    }
  }

  if (state.wardFieldDirty || hasActiveShroudEnemy) {
    const emitters = collectWardEmitters(state, content);
    const prevMiasmaVer = grid.miasmaVersion;
    state.world.stampWardField(emitters);
    // Ensure ward stamping doesn't spuriously inflate miasmaVersion if an implementation bumped it
    if (grid.miasmaVersion !== prevMiasmaVer) {
      grid.miasmaVersion = prevMiasmaVer;
    }
    state.wardFieldDirty = false;
  }

  // Layer A: Permanent Ancient Island Miasma erosion (strictly 4 Hz, miasmaVersion only)
  const prevMiasmaVer = grid.miasmaVersion;
  const { newlyCleared, reclaimedPct } = state.world.erodeIslandMiasma(dtFog);
  if (newlyCleared > 0 && grid.miasmaVersion === prevMiasmaVer) {
    grid.miasmaVersion++;
  }
  const prevPct = state.reclaimedPct;
  state.reclaimedPct = reclaimedPct;

  if (newlyCleared > 0) {
    const origin = findPrimaryReclamationOrigin(state, content);
    state.uiRevision++;
    bus.emit('fog:reclaimed', {
      newlyClearedTiles: newlyCleared,
      reclaimedPct,
      originX: origin.x,
      originY: origin.y,
    });
  } else if (Math.abs(reclaimedPct - prevPct) >= 0.05) {
    state.uiRevision++;
  }

  // Layer B: Wind-advected Night Rolling Sea-Fog diffusion (strictly 4 Hz, seaFogVersion only)
  const isDaytime = state.phase === 'day' || state.phase === 'dawn_summary';
  const hasActiveRaid = state.waveQueue.length > 0 || state.enemies.size > 0;
  const isPeacefulFrontier =
    state.peacefulMode || state.sandboxRules.frontierMode === 'cozy_peaceful';
  const peacefulOffshoreOnly =
    (isPeacefulFrontier && !hasActiveRaid) ||
    state.buffs.festivalActiveTonight ||
    state.moonModifier === 'peaceful_autumn' ||
    state.moonModifier === 'all_hallows';

  const moonDef = content.moonModifiers[state.moonModifier];
  const weatherDef = content.weathers.get(state.weather.current);
  const weatherFogScale =
    state.weather.current === 'coastal_mist'
      ? 1.18
      : state.weather.current === 'golden_autumn'
        ? 0.94
        : Math.min(1.15, Math.max(0.85, weatherDef.fogDensityMult * 0.85));

  let nightIntensity = 0;
  if (state.phase === 'dusk') {
    const progress = Math.max(
      0,
      Math.min(1, state.phaseElapsed / Math.max(1, state.duskDurationSeconds)),
    );
    const duskStart = state.weather.current === 'coastal_mist' ? 0.5 : 0.35;
    nightIntensity = peacefulOffshoreOnly
      ? 0.45
      : Math.min(1.0, (duskStart + (moonDef.fogIntensity * 0.78 - duskStart) * progress) * weatherFogScale);
  } else if (state.phase === 'night') {
    nightIntensity = peacefulOffshoreOnly
      ? 0.45
      : Math.min(1.0, Math.max(0.85, moonDef.fogIntensity) * weatherFogScale);
  }

  // Couple directly to WeatherSystem's live wind vector (windX / windZ)
  const windBoost =
    state.weather.current === 'leaf_gale' || state.moonModifier === 'sea_squall' ? 1.25 : 0.85;
  const windX = state.weather.windX * windBoost;
  const windZ = state.weather.windZ * windBoost;

  const prevSeaFogVer = grid.seaFogVersion;
  state.world.stepSeaFogDiffusion(
    dtFog,
    nightIntensity,
    windX,
    windZ,
    isDaytime,
    peacefulOffshoreOnly,
  );

  if (!isDaytime && !peacefulOffshoreOnly && nightIntensity > 0) {
    applyElevationSeaFogChanneling(state);
    if (grid.seaFogVersion === prevSeaFogVer) {
      grid.seaFogVersion++;
    }
  }
}
