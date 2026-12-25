import type { SimEvent } from '../core/events.ts';
import type {
  BuildingId,
  EmergentEventId,
  PetId,
  Phase,
  TerraformToolId,
  WeatherId,
  WildlifeId,
  WorldLayer,
} from '../core/types.ts';
import type {
  SoundBearing,
  SoundCaptionCategory,
  SoundCaptionEvent,
} from '../platform/types.ts';
import { clampNum } from './audioUtils.ts';

export const COMPASS_BEARINGS = [
  'N',
  'NE',
  'E',
  'SE',
  'S',
  'SW',
  'W',
  'NW',
  'CENTER',
] as const;
export type CompassBearing = (typeof COMPASS_BEARINGS)[number];

/** Sliding rate-limit window in milliseconds (`<= 4` distinct captions per `1.5s`). */
export const CAPTION_WINDOW_MS = 1500;
/** Maximum distinct caption events emitted within any `CAPTION_WINDOW_MS` window. */
export const CAPTION_MAX_PER_WINDOW = 4;
/** Deduplication cooldown in milliseconds for identical cue tags. */
export const CAPTION_DEDUP_MS = 2500;
/** Default listener deadzone radius (in world tiles) treated as `CENTER`. */
export const COMPASS_CENTER_RADIUS_TILES = 1.75;

const SECTOR_COMPASS_LOOKUP: readonly CompassBearing[] = [
  'E',
  'SE',
  'S',
  'SW',
  'W',
  'NW',
  'N',
  'NE',
] as const;

export interface SpatialSoundCaptionEvent extends SoundCaptionEvent {
  /** Exact 8-way compass bearing (`N`/`NE`/`E`/`SE`/`S`/`SW`/`W`/`NW`/`CENTER`) relative to camera listener. */
  readonly compass: CompassBearing;
  /** Internal semantic cue tag used for deduplication and telemetry. */
  readonly cueTag: string;
}

export interface CaptionCueSpec {
  readonly cueTag: string;
  readonly category: SoundCaptionCategory;
  readonly text: string;
  readonly importance: 'ambient' | 'notable' | 'urgent';
  readonly positional: boolean;
}

export interface WorldPoint2D {
  readonly x: number;
  readonly y: number;
}

/**
 * Computes the exact 8-way compass bearing (`N`/`NE`/`E`/`SE`/`S`/`SW`/`W`/`NW`/`CENTER`)
 * of a world cue `(worldX, worldY)` relative to camera listener `(listenerX, listenerY)`.
 *
 * Uses Hollow Hearth's canonical map axes (`+X = East`, `+Y = South`, `-Y = North`, `-X = West`),
 * matching `waveSystem.ts`'s 8-sector compass orientation identically.
 */
export function computeCompassBearing(
  worldX: number,
  worldY: number,
  listenerX: number,
  listenerY: number,
  centerRadius = COMPASS_CENTER_RADIUS_TILES,
): CompassBearing {
  if (
    !Number.isFinite(worldX) ||
    !Number.isFinite(worldY) ||
    !Number.isFinite(listenerX) ||
    !Number.isFinite(listenerY)
  ) {
    return 'CENTER';
  }
  const dx = worldX - listenerX;
  const dy = worldY - listenerY;
  const safeRadius = Number.isFinite(centerRadius) ? Math.max(0, centerRadius) : COMPASS_CENTER_RADIUS_TILES;
  if (Math.hypot(dx, dy) <= safeRadius) {
    return 'CENTER';
  }
  const angle = Math.atan2(dy, dx); // -PI..PI (0 = +X East, +PI/2 = +Y South, -PI/2 = -Y North)
  const normalized = (angle + Math.PI * 2 + Math.PI / 8) % (Math.PI * 2);
  const sectorIdx = Math.floor(normalized / (Math.PI / 4)) & 7;
  return SECTOR_COMPASS_LOOKUP[sectorIdx] ?? 'CENTER';
}

/**
 * Maps an 8-way compass bearing onto the frozen `SoundBearing` contract (`left | center | right | ambient`).
 */
export function compassToSoundBearing(
  compass: CompassBearing,
  positional = true,
): SoundBearing {
  if (!positional) return 'ambient';
  if (compass === 'W' || compass === 'NW' || compass === 'SW') return 'left';
  if (compass === 'E' || compass === 'NE' || compass === 'SE') return 'right';
  return 'center';
}

/**
 * Maps a stereo pan value (`-1..1`) onto the frozen `SoundBearing` contract (`left | center | right | ambient`).
 */
export function computeSoundBearingFromPan(
  pan: number | null,
  positional = true,
): SoundBearing {
  if (!positional || pan === null || !Number.isFinite(pan)) {
    return 'ambient';
  }
  const clamped = clampNum(pan, -1, 1);
  if (clamped <= -0.25) return 'left';
  if (clamped >= 0.25) return 'right';
  return 'center';
}

/**
 * Extracts world 2D coordinates `(x, y)` from any positional `SimEvent` payload.
 */
export function extractEventWorldCoords(
  ev: SimEvent,
  fallbackY?: number,
): WorldPoint2D | null {
  const p = ev.payload as Record<string, unknown>;
  if (ev.type === 'pet:alert' && typeof p.threatX === 'number' && typeof p.threatY === 'number') {
    return { x: p.threatX, y: p.threatY };
  }
  if (typeof p.wx === 'number' && typeof p.wy === 'number') {
    return { x: p.wx, y: p.wy };
  }
  if (typeof p.wx === 'number' && typeof p.wz === 'number') {
    return { x: p.wx, y: p.wz };
  }
  if (typeof p.tx === 'number' && typeof p.ty === 'number') {
    return { x: p.tx + 0.5, y: p.ty + 0.5 };
  }
  if (typeof p.surfaceTx === 'number' && typeof p.surfaceTy === 'number') {
    return { x: p.surfaceTx + 0.5, y: p.surfaceTy + 0.5 };
  }
  if (typeof p.focusX === 'number' && typeof p.focusY === 'number') {
    return { x: p.focusX, y: p.focusY };
  }
  if (typeof p.originX === 'number' && typeof p.originY === 'number') {
    return { x: p.originX, y: p.originY };
  }
  if (typeof p.avgThreatX === 'number') {
    return { x: p.avgThreatX, y: Number.isFinite(fallbackY) ? (fallbackY as number) : 0 };
  }
  return null;
}

function petCaptionText(petId: PetId, isAlert: boolean): string {
  switch (petId) {
    case 'bramble_cat':
      return isAlert ? 'Bramble hisses at threat' : 'Bramble purrs';
    case 'wisp_pup':
      return isAlert ? 'Wisp howls warning' : 'Wisp barks playfully';
    case 'poe_raven':
      return isAlert ? 'Poe warns of fog' : 'Poe caws softly';
    case 'pip_toad':
      return isAlert ? 'Pip croaks warning' : 'Pip croaks happily';
    case 'ember_fox':
      return isAlert ? 'Ember yips warning' : 'Ember yips cheerfully';
    case 'pipistrelle_bat':
      return isAlert ? 'Pipistrelle screeches warning' : 'Pipistrelle squeaks';
  }
}

function wildlifeSpookedCaption(wildlifeId: WildlifeId): CaptionCueSpec {
  switch (wildlifeId) {
    case 'twilight_owl':
      return {
        cueTag: 'wildlife:twilight_owl',
        category: 'wildlife',
        text: 'Twilight owl hoot',
        importance: 'ambient',
        positional: true,
      };
    case 'island_crow':
      return {
        cueTag: 'wildlife:island_crow',
        category: 'wildlife',
        text: 'Island crow caws',
        importance: 'ambient',
        positional: true,
      };
    case 'wild_fox':
      return {
        cueTag: 'wildlife:wild_fox',
        category: 'wildlife',
        text: 'Wild fox yips',
        importance: 'ambient',
        positional: true,
      };
    case 'stream_fish':
      return {
        cueTag: 'wildlife:stream_fish',
        category: 'wildlife',
        text: 'Stream fish splashes',
        importance: 'ambient',
        positional: true,
      };
    case 'autumn_deer':
      return {
        cueTag: 'wildlife:autumn_deer',
        category: 'wildlife',
        text: 'Deer bounds through brush',
        importance: 'ambient',
        positional: true,
      };
    case 'cavern_bat':
      return {
        cueTag: 'wildlife:cavern_bat',
        category: 'cavern',
        text: 'Cavern bats flutter',
        importance: 'ambient',
        positional: true,
      };
    case 'shore_crab':
      return {
        cueTag: 'wildlife:shore_crab',
        category: 'wildlife',
        text: 'Shore crab skitters',
        importance: 'ambient',
        positional: true,
      };
  }
}

function weatherChangedCaption(next: WeatherId): CaptionCueSpec {
  switch (next) {
    case 'thunderstorm':
      return {
        cueTag: 'weather:thunderstorm',
        category: 'weather',
        text: 'Thunderstorm rolling in',
        importance: 'notable',
        positional: false,
      };
    case 'moonlit_frost':
      return {
        cueTag: 'weather:moonlit_frost',
        category: 'weather',
        text: 'Moonlit frost settling',
        importance: 'notable',
        positional: false,
      };
    case 'coastal_mist':
      return {
        cueTag: 'weather:coastal_mist',
        category: 'weather',
        text: 'Coastal mist foghorn',
        importance: 'notable',
        positional: false,
      };
    case 'leaf_gale':
      return {
        cueTag: 'weather:leaf_gale',
        category: 'weather',
        text: 'Autumn gale howling',
        importance: 'ambient',
        positional: false,
      };
    case 'autumn_drizzle':
      return {
        cueTag: 'weather:autumn_drizzle',
        category: 'weather',
        text: 'Autumn rain pattering',
        importance: 'ambient',
        positional: false,
      };
    case 'golden_autumn':
      return {
        cueTag: 'weather:golden_autumn',
        category: 'weather',
        text: 'Autumn breeze calms',
        importance: 'ambient',
        positional: false,
      };
  }
}

function emergentEventCaption(eventId: EmergentEventId): CaptionCueSpec {
  switch (eventId) {
    case 'bonfire_music_night':
      return {
        cueTag: 'event:bonfire_music_night',
        category: 'town',
        text: 'Bonfire music playing',
        importance: 'notable',
        positional: true,
      };
    case 'storm_hearth_huddle':
      return {
        cueTag: 'event:storm_hearth_huddle',
        category: 'town',
        text: 'Storm hearth huddle',
        importance: 'notable',
        positional: true,
      };
    case 'dawn_mushroom_forage':
      return {
        cueTag: 'event:dawn_mushroom_forage',
        category: 'town',
        text: 'Foraging party chatter',
        importance: 'notable',
        positional: true,
      };
    case 'frozen_river_lantern_walk':
      return {
        cueTag: 'event:frozen_river_lantern_walk',
        category: 'town',
        text: 'Frozen river lantern bells',
        importance: 'notable',
        positional: true,
      };
    case 'firefly_migration':
      return {
        cueTag: 'event:firefly_migration',
        category: 'wildlife',
        text: 'Firefly migration chimes',
        importance: 'notable',
        positional: true,
      };
    case 'wandering_peddler':
      return {
        cueTag: 'event:wandering_peddler',
        category: 'town',
        text: 'Peddler skiff bell',
        importance: 'notable',
        positional: true,
      };
  }
}

/**
 * Maps a `SimEvent` to its concise WCAG 2.2 / XAG human-friendly caption specification.
 * Returns `null` for silent or low-signal events to keep the caption rail clean and legible.
 */
export function mapSimEventToCaptionSpec(ev: SimEvent): CaptionCueSpec | null {
  switch (ev.type) {
    case 'weather:lightning':
      return {
        cueTag: 'weather:thunder',
        category: 'weather',
        text: 'Thunder rumble',
        importance: 'urgent',
        positional: true,
      };

    case 'weather:changed': {
      const p = ev.payload as { next: WeatherId };
      return weatherChangedCaption(p.next);
    }

    case 'chemistry:fireIgnited':
      return {
        cueTag: 'chemistry:fireIgnited',
        category: 'threat',
        text: 'Brushfire crackling',
        importance: 'urgent',
        positional: true,
      };

    case 'chemistry:fireExtinguished': {
      const p = ev.payload as { by: string };
      if (p.by === 'burnout') return null;
      return {
        cueTag: 'chemistry:fireExtinguished',
        category: 'town',
        text: p.by === 'rain' ? 'Rain douses brushfire' : 'Water splash douses fire',
        importance: 'notable',
        positional: true,
      };
    }

    case 'chemistry:iceChanged': {
      const p = ev.payload as { frozen: boolean };
      return p.frozen
        ? {
            cueTag: 'chemistry:iceFrozen',
            category: 'weather',
            text: 'Stream freezing over',
            importance: 'notable',
            positional: true,
          }
        : {
            cueTag: 'chemistry:iceMelted',
            category: 'weather',
            text: 'Stream ice thawing',
            importance: 'ambient',
            positional: true,
          };
    }

    case 'chemistry:windChime':
      return {
        cueTag: 'chemistry:windChime',
        category: 'town',
        text: 'Wind chimes singing',
        importance: 'ambient',
        positional: true,
      };

    case 'chemistry:volunteerSprouted':
      return {
        cueTag: 'chemistry:volunteerSprouted',
        category: 'wildlife',
        text: 'Wild flora sprouting',
        importance: 'ambient',
        positional: true,
      };

    case 'sandbox:terraformed': {
      const p = ev.payload as { tool: TerraformToolId; waterChanged: boolean };
      if (p.tool === 'sculpt_water' || p.waterChanged) {
        return {
          cueTag: 'sandbox:sculpt_water',
          category: 'town',
          text: 'Water basin sculpted',
          importance: 'ambient',
          positional: true,
        };
      }
      if (p.tool === 'plant_grove') {
        return {
          cueTag: 'sandbox:plant_grove',
          category: 'wildlife',
          text: 'Grove saplings rustling',
          importance: 'ambient',
          positional: true,
        };
      }
      return {
        cueTag: 'sandbox:terraform',
        category: 'town',
        text: 'Earth sculpted',
        importance: 'ambient',
        positional: true,
      };
    }

    case 'event:started': {
      const p = ev.payload as { eventId: EmergentEventId };
      return emergentEventCaption(p.eventId);
    }

    case 'villager:wishFulfilled':
      return {
        cueTag: 'villager:wishFulfilled',
        category: 'town',
        text: 'Villager wish fulfilled!',
        importance: 'notable',
        positional: true,
      };

    case 'villager:favorCompleted':
      return {
        cueTag: 'villager:favorCompleted',
        category: 'town',
        text: 'Villager favor complete!',
        importance: 'notable',
        positional: true,
      };

    case 'villager:joined':
    case 'villager:visitorArrived':
      return {
        cueTag: 'villager:arrival',
        category: 'town',
        text: 'Ferry arrival chime',
        importance: 'notable',
        positional: true,
      };

    case 'villager:spooked':
      return {
        cueTag: 'villager:spooked',
        category: 'threat',
        text: 'Villager startled',
        importance: 'notable',
        positional: true,
      };

    case 'festival:lanternNight':
      return {
        cueTag: 'festival:lanternNight',
        category: 'town',
        text: 'Festival lantern chimes',
        importance: 'notable',
        positional: false,
      };

    case 'wildlife:befriended': {
      const p = ev.payload as { wildlifeId: WildlifeId };
      return {
        cueTag: `wildlife:befriended:${p.wildlifeId}`,
        category: 'wildlife',
        text: p.wildlifeId === 'wild_fox' ? 'Wild fox yips playfully' : 'Wildlife trusts you',
        importance: 'notable',
        positional: true,
      };
    }

    case 'wildlife:trinketDropped':
      return {
        cueTag: 'wildlife:trinketDropped',
        category: 'wildlife',
        text: 'Crow drops shiny trinket',
        importance: 'notable',
        positional: true,
      };

    case 'wildlife:spooked': {
      const p = ev.payload as { wildlifeId: WildlifeId };
      return wildlifeSpookedCaption(p.wildlifeId);
    }

    case 'pet:petted':
    case 'pet:adopted':
    case 'pet:alert': {
      const p = ev.payload as { petId: PetId };
      const isAlert = ev.type === 'pet:alert';
      return {
        cueTag: `pet:${p.petId}:${isAlert ? 'alert' : 'voice'}`,
        category: isAlert ? 'threat' : 'pet',
        text: petCaptionText(p.petId, isAlert),
        importance: isAlert ? 'urgent' : 'ambient',
        positional: true,
      };
    }

    case 'phase:changed': {
      const p = ev.payload as { phase: Phase };
      if (p.phase === 'night') {
        return {
          cueTag: 'phase:night',
          category: 'threat',
          text: 'Sea-Fog beasts approaching',
          importance: 'urgent',
          positional: false,
        };
      }
      if (p.phase === 'dusk') {
        return {
          cueTag: 'phase:dusk',
          category: 'town',
          text: 'Dusk bell tolls',
          importance: 'notable',
          positional: false,
        };
      }
      return null;
    }

    case 'wave:forecastReady':
      return {
        cueTag: 'wave:forecastReady',
        category: 'threat',
        text: 'Sea-Fog beasts approaching',
        importance: 'urgent',
        positional: true,
      };

    case 'combat:bossSpawned':
      return {
        cueTag: 'combat:bossSpawned',
        category: 'threat',
        text: 'Sea-Fog boss horn!',
        importance: 'urgent',
        positional: true,
      };

    case 'combat:enemyDied': {
      const p = ev.payload as { isBoss: boolean };
      if (!p.isBoss) return null;
      return {
        cueTag: 'combat:bossDied',
        category: 'threat',
        text: 'Sea-Fog boss banished!',
        importance: 'notable',
        positional: true,
      };
    }

    case 'building:damaged': {
      const p = ev.payload as { defId: BuildingId };
      if (p.defId !== 'cabin_hearth') return null;
      return {
        cueTag: 'cabin:hit',
        category: 'threat',
        text: 'Cabin Hearth under attack!',
        importance: 'urgent',
        positional: true,
      };
    }

    case 'combat:saltBellPulse':
      return {
        cueTag: 'combat:saltBellPulse',
        category: 'threat',
        text: 'Salt bell rings',
        importance: 'ambient',
        positional: true,
      };

    case 'dawn:resolved':
      return {
        cueTag: 'dawn:resolved',
        category: 'town',
        text: 'Dawn chorus rises',
        importance: 'notable',
        positional: false,
      };

    case 'shrine:cleansed':
      return {
        cueTag: 'shrine:cleansed',
        category: 'town',
        text: 'Shrine cleansed chord',
        importance: 'notable',
        positional: true,
      };

    case 'lighthouse:lit':
      return {
        cueTag: 'lighthouse:lit',
        category: 'town',
        text: 'Lighthouse horn blares',
        importance: 'urgent',
        positional: true,
      };

    case 'cavern:portalDiscovered':
      return {
        cueTag: 'cavern:portalDiscovered',
        category: 'cavern',
        text: 'Cavern entrance discovered',
        importance: 'notable',
        positional: true,
      };

    case 'cavern:layerChanged': {
      const p = ev.payload as { layer: WorldLayer };
      return {
        cueTag: `cavern:layer:${p.layer}`,
        category: 'cavern',
        text: p.layer === 1 ? 'Descending into caverns' : 'Emerging to surface',
        importance: 'notable',
        positional: true,
      };
    }

    default:
      return null;
  }
}

export interface EmitCaptionInput {
  readonly cueTag: string;
  readonly category: SoundCaptionCategory;
  readonly text: string;
  readonly importance: 'ambient' | 'notable' | 'urgent';
  readonly positional: boolean;
  readonly worldX?: number;
  readonly worldY?: number;
  readonly listenerX: number;
  readonly listenerY: number;
  readonly halfViewCols?: number;
  readonly panOverride?: number | null;
  readonly timestampMs: number;
}

/**
 * WCAG 2.2 / XAG Visual Sound Caption & Spatial Sound Radar bridge.
 *
 * Guarantees:
 * - Works 100% independently of audio mute, volume=0, or AudioContext unlock (`A11Y-9`).
 * - Strictly enforces `<= 4` distinct cues per `1.5s` sliding window and deduplicates rapid repeats.
 * - Computes both frozen `SoundBearing` (`left | center | right | ambient`) AND exact 8-way
 *   `CompassBearing` (`N | NE | E | SE | S | SW | W | NW | CENTER`) relative to camera listener.
 */
export class SoundCaptionBridge {
  private readonly listeners = new Set<(event: SoundCaptionEvent) => void>();
  private readonly lastTagTimestamps = new Map<string, number>();
  private readonly recentEmitTimestamps: number[] = [];
  private readonly recentCaptions: SpatialSoundCaptionEvent[] = [];
  private nextId = 1;

  public onCaption(cb: (event: SoundCaptionEvent) => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  public getListenerCount(): number {
    return this.listeners.size;
  }

  public getRecentCaptions(): readonly SpatialSoundCaptionEvent[] {
    return this.recentCaptions;
  }

  public clearRecentCaptions(): void {
    this.recentCaptions.length = 0;
  }

  /**
   * Resets deduplication & sliding window trackers (useful between sessions or tests).
   */
  public resetRateLimits(): void {
    this.lastTagTimestamps.clear();
    this.recentEmitTimestamps.length = 0;
  }

  /**
   * Evaluates rate limits & deduplication, builds a `SpatialSoundCaptionEvent`,
   * stores it in the recent ring buffer, and dispatches to all registered `onCaption` subscribers.
   */
  public emit(input: EmitCaptionInput): SpatialSoundCaptionEvent | null {
    const nowMs = Number.isFinite(input.timestampMs) ? Math.round(input.timestampMs) : 0;

    // 1. Deduplicate rapid repeats of the same semantic cue tag
    const prevTagMs = this.lastTagTimestamps.get(input.cueTag);
    if (prevTagMs !== undefined && nowMs - prevTagMs < CAPTION_DEDUP_MS) {
      return null;
    }

    // 2. Evict timestamps older than the 1.5s sliding window & enforce <= 4 distinct cues / 1.5s
    while (
      this.recentEmitTimestamps.length > 0 &&
      nowMs - this.recentEmitTimestamps[0] >= CAPTION_WINDOW_MS
    ) {
      this.recentEmitTimestamps.shift();
    }
    if (this.recentEmitTimestamps.length >= CAPTION_MAX_PER_WINDOW) {
      return null;
    }

    // 3. Compute exact 8-way compass bearing & frozen horizontal SoundBearing
    const hasCoords =
      input.positional &&
      typeof input.worldX === 'number' &&
      Number.isFinite(input.worldX) &&
      typeof input.worldY === 'number' &&
      Number.isFinite(input.worldY);

    let compass: CompassBearing = 'CENTER';
    let bearing: SoundBearing = 'ambient';

    if (hasCoords) {
      const wx = input.worldX as number;
      const wy = input.worldY as number;
      compass = computeCompassBearing(wx, wy, input.listenerX, input.listenerY);
      if (input.panOverride !== undefined && input.panOverride !== null) {
        bearing = computeSoundBearingFromPan(input.panOverride, true);
      } else if (
        typeof input.halfViewCols === 'number' &&
        Number.isFinite(input.halfViewCols) &&
        Number.isFinite(input.listenerX)
      ) {
        const span = Math.max(3, input.halfViewCols);
        const pan = clampNum((wx - input.listenerX) / span, -1, 1);
        bearing = computeSoundBearingFromPan(pan, true);
      } else {
        bearing = compassToSoundBearing(compass, true);
      }
    } else if (input.positional && input.panOverride !== undefined && input.panOverride !== null) {
      bearing = computeSoundBearingFromPan(input.panOverride, true);
      compass = bearing === 'left' ? 'W' : bearing === 'right' ? 'E' : 'CENTER';
    }

    const baseEvent = {
      id: this.nextId++,
      category: input.category,
      text: input.text,
      bearing,
      importance: input.importance,
      timestampMs: nowMs,
      compass,
      cueTag: input.cueTag,
    };

    const caption: SpatialSoundCaptionEvent = hasCoords
      ? { ...baseEvent, worldX: input.worldX, worldY: input.worldY }
      : baseEvent;

    this.lastTagTimestamps.set(input.cueTag, nowMs);
    this.recentEmitTimestamps.push(nowMs);

    if (this.recentCaptions.length >= 64) {
      this.recentCaptions.shift();
    }
    this.recentCaptions.push(caption);

    for (const listener of this.listeners) {
      try {
        listener(caption);
      } catch {
        // Isolate subscriber failures so one broken listener never breaks accessibility captions
      }
    }

    return caption;
  }

  /**
   * Translates a `SimEvent` directly into a rate-limited `SpatialSoundCaptionEvent`.
   */
  public emitFromSimEvent(
    ev: SimEvent,
    listenerX: number,
    listenerY: number,
    halfViewCols: number,
    timestampMs: number,
  ): SpatialSoundCaptionEvent | null {
    const spec = mapSimEventToCaptionSpec(ev);
    if (!spec) return null;

    const coords = spec.positional ? extractEventWorldCoords(ev, listenerY) : null;
    return this.emit({
      cueTag: spec.cueTag,
      category: spec.category,
      text: spec.text,
      importance: spec.importance,
      positional: spec.positional && coords !== null,
      worldX: coords?.x,
      worldY: coords?.y,
      listenerX,
      listenerY,
      halfViewCols,
      timestampMs,
    });
  }

  public dispose(): void {
    this.listeners.clear();
    this.lastTagTimestamps.clear();
    this.recentEmitTimestamps.length = 0;
  }
}
