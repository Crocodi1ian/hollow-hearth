import type { ContentRegistries } from '../../content/registry.ts';
import type { SimulationEventBus } from '../../core/events.ts';
import { TerrainId, type WardEmitter } from '../../world/types.ts';
import { getWarmthTier, type SimState } from '../state.ts';

const BASE_SHRINE_SCOUT_MARGIN = 2.5;
const DREAD_SHROUD_RADIUS_PENALTY = 2;

export function hasUnlockedVillagerPerk(state: SimState, archetypeId: string): boolean {
  for (const v of state.villagers.values()) {
    if (v.archetypeId === archetypeId && v.perkUnlocked) {
      return true;
    }
  }
  return false;
}

export function getPoeScoutBonus(state: SimState, content: ContentRegistries): number {
  const poe = state.pets.get('poe_raven');
  if (!poe || !poe.adopted) return 0;
  const def = content.pets.get('poe_raven');
  const stars = Math.max(1, Math.min(5, Math.floor(poe.affection / 100) + 1));
  const t = (stars - 1) / 4;
  return def.perkTier1Value + (def.perkTier5Value - def.perkTier1Value) * t;
}

function hasTier2LanternWorkshop(state: SimState): boolean {
  for (const b of state.buildings.values()) {
    if (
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
 * Aggregates all active positive ward emitters (Cabin Hearth + Warmth bonus,
 * Hearth Beacons, Lantern Spires, Lanternsmith/Incense Overbright +2 radius,
 * Cleansed Shrines, Grand Lighthouse) minus active unstunned Dread Lantern /
 * Brine Herald chill-shroud debuffs.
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

  // Collect active unstunned chill-shroud sources first so beacons within shroud range dim by -2 tiles
  const activeShrouds: Array<{ x: number; y: number; radius: number }> = [];
  for (const enemy of state.enemies.values()) {
    if (enemy.shroudRadius > 0 && enemy.stunTimer <= 0) {
      activeShrouds.push({ x: enemy.x, y: enemy.y, radius: enemy.shroudRadius });
    }
  }

  const isCoastalRaidNight =
    state.lighthouseLit &&
    (state.phase === 'dusk' || state.phase === 'night') &&
    (!state.peacefulMode || state.waveQueue.length > 0 || state.enemies.size > 0) &&
    !state.buffs.festivalActiveTonight &&
    state.moonModifier !== 'peaceful_autumn' &&
    state.moonModifier !== 'all_hallows';

  // 1. Buildings (Cabin Hearth, Beacons, Lantern Spires, Homes, Lamps, Grand Lighthouse)
  for (const b of state.buildings.values()) {
    if (b.ruined || b.constructionProgress < 1) continue;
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
        // During voluntary post-reclamation Coastal Raids, keep inner harbor brightly lit
        // while allowing Sea-Fog tendrils onto outer beaches so coastal raiders can emerge
        const interiorRadius = Math.max(12, Math.min(grid.width, grid.height) * 0.32);
        emitters.push({ x: bx, y: by, radius: interiorRadius, power: 1.5 });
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
        : isOverbright
          ? 1.45
          : 1.25
      : 0.9;

    emitters.push({ x: bx, y: by, radius, power });
  }

  // 2. Cleansed Shrines & Lit Grand Lighthouse Cape
  for (const sh of state.shrines.values()) {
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
 * Discovers shrines whose silhouettes enter scouting range of reclaimed land
 * (extended by Poe the Velvet Raven's +6..+10 tile scouting perk).
 */
export function discoverNearbyShrines(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
): number {
  const grid = state.world.grid;
  const poeBonus = getPoeScoutBonus(state, content);
  const scoutRange = BASE_SHRINE_SCOUT_MARGIN + poeBonus;
  const searchRadius = Math.ceil(scoutRange);
  const rSq = scoutRange * scoutRange;

  let discoveredCount = 0;

  for (const sh of state.shrines.values()) {
    if (sh.discovered) continue;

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
      });
    }
  }

  return discoveredCount;
}

function findPrimaryReclamationOrigin(
  state: SimState,
  content: ContentRegistries,
): { x: number; y: number } {
  // Prefer most recently placed active fog anchor for crisp VFX/audio origin
  let latestAnchorId = 0;
  let originX = state.world.cabinAnchor.tx + 1.5;
  let originY = state.world.cabinAnchor.ty + 1.5;

  for (const b of state.buildings.values()) {
    if (b.ruined || b.constructionProgress < 1) continue;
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
 * Dual-layer fog orchestration step.
 * Per #10 Amendment 5, BOTH erodeIslandMiasma and stepSeaFogDiffusion execute
 * strictly at 4 Hz (when runDiffusionTick === true).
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

  let hasActiveShroudEnemy = false;
  for (const enemy of state.enemies.values()) {
    if (enemy.shroudRadius > 0) {
      hasActiveShroudEnemy = true;
      break;
    }
  }

  if (state.wardFieldDirty || hasActiveShroudEnemy) {
    const emitters = collectWardEmitters(state, content);
    state.world.stampWardField(emitters);
    state.wardFieldDirty = false;
  }

  // Layer A: Permanent Ancient Island Miasma erosion (strictly 4 Hz)
  const { newlyCleared, reclaimedPct } = state.world.erodeIslandMiasma(dtFog);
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

  // Layer B: Nighttime Rolling Sea-Fog diffusion (strictly 4 Hz)
  const isDaytime = state.phase === 'day' || state.phase === 'dawn_summary';
  const hasActiveRaid = state.waveQueue.length > 0 || state.enemies.size > 0;
  const peacefulOffshoreOnly =
    (state.peacefulMode && !hasActiveRaid) ||
    state.buffs.festivalActiveTonight ||
    state.moonModifier === 'peaceful_autumn' ||
    state.moonModifier === 'all_hallows';

  const moonDef = content.moonModifiers[state.moonModifier];
  let nightIntensity = 0;

  if (state.phase === 'dusk') {
    const progress = Math.max(
      0,
      Math.min(1, state.phaseElapsed / Math.max(1, state.duskDurationSeconds)),
    );
    nightIntensity = peacefulOffshoreOnly
      ? 0.45
      : 0.35 + (moonDef.fogIntensity * 0.75 - 0.35) * progress;
  } else if (state.phase === 'night') {
    nightIntensity = peacefulOffshoreOnly
      ? 0.45
      : Math.max(0.85, moonDef.fogIntensity);
  }

  const windScale = state.moonModifier === 'sea_squall' ? 0.65 : 0.25;
  const windAngle = state.tick * 0.0015;
  const windX = Math.cos(windAngle) * windScale;
  const windY = Math.sin(windAngle) * windScale;

  state.world.stepSeaFogDiffusion(
    dtFog,
    nightIntensity,
    windX,
    windY,
    isDaytime,
    peacefulOffshoreOnly,
  );

  // Shrine silhouette scouting discovery (+ Poe Raven bonus)
  discoverNearbyShrines(state, content, bus);
}
