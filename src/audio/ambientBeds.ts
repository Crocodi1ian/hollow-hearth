import type { WorldSnapshot } from '../sim/types.ts';
import { TerrainId } from '../world/types.ts';
import {
  clampNum,
  DeterministicAudioRng,
  safeDisconnect,
  safeStop,
  setParamTarget,
} from './audioUtils.ts';

export interface ThunderScheduleResult {
  readonly delaySeconds: number;
  readonly pan: number;
  readonly scheduledAt: number;
  readonly intensity: number;
}

export interface AmbientBedLevels {
  readonly windLowGain: number;
  readonly windHighGain: number;
  readonly rainDrizzleGain: number;
  readonly rainPatterGain: number;
  readonly rainStormGain: number;
  readonly oceanSurfGain: number;
  readonly streamFlowGain: number;
  readonly waterfallGain: number;
  readonly hearthGain: number;
  readonly bonfireGain: number;
  readonly brushfireGain: number;
  readonly fogDroneGain: number;
  readonly lastThunder: ThunderScheduleResult | null;
}

export interface AmbientOneShotCallbacks {
  readonly onOwlHoot?: (time: number, pan: number) => void;
  readonly onCrowCaw?: (time: number, pan: number) => void;
  readonly onFishSplash?: (time: number, pan: number) => void;
  readonly onBonfireCrackle?: (worldX: number, worldY: number) => void;
}

/**
 * Computes deterministic acoustic thunder delay from normalized bolt distance factor.
 * Formula: `clamp(distanceFactor, 0.08, 1.5) * 1.4` seconds.
 */
export function computeThunderDelaySeconds(distanceFactor: number): number {
  const safeDist = Number.isFinite(distanceFactor) ? distanceFactor : 0.5;
  return clampNum(safeDist, 0.08, 1.5) * 1.4;
}

/**
 * Rev 4.0 Procedural Zero-Sample Continuous Weather & Biome Soundscapes:
 * - Twin-bandpass wind bed (`220 Hz` timber + `680 Hz` pine whip) driven by `weather.windSpeed` + ridge elevation
 * - Multi-band rain bed (`1.8 kHz` drizzle sheen + `700 Hz` foliage/shingle patter + `280 Hz` storm downpour)
 * - Distance-delayed stereo Thunder synthesizer (bolt crack + FM sub-impact + rolling low-passed brown noise tail)
 * - Coastal surf + freshwater stream & waterfall proximity shimmer
 * - Cozy Cabin Hearth fireplace warmth bed + crackles + Sea-Fog eerie dusk/night drone
 */
export class AmbientBeds {
  private readonly ctx: AudioContext;
  private readonly surfaceDest: AudioNode;
  private readonly hearthDest: AudioNode;
  private readonly pinkNoise: AudioBuffer;
  private readonly whiteNoise: AudioBuffer;
  private readonly brownNoise: AudioBuffer;
  private readonly rng = new DeterministicAudioRng(0x3b71a429);

  // Twin-bandpass wind bed (220 Hz timber + 680 Hz pine whip)
  private windLowSource: AudioBufferSourceNode | null = null;
  private windLowFilter: BiquadFilterNode | null = null;
  private windLowGain: GainNode | null = null;
  private windLowLfo: OscillatorNode | null = null;
  private windLowLfoGain: GainNode | null = null;

  private windHighSource: AudioBufferSourceNode | null = null;
  private windHighFilter: BiquadFilterNode | null = null;
  private windHighGain: GainNode | null = null;
  private windHighLfo: OscillatorNode | null = null;
  private windHighLfoGain: GainNode | null = null;

  // Multi-band rain bed (1.8 kHz drizzle + 700 Hz foliage/shingle + 280 Hz downpour)
  private rainDrizzleSource: AudioBufferSourceNode | null = null;
  private rainDrizzleFilter: BiquadFilterNode | null = null;
  private rainDrizzleGain: GainNode | null = null;

  private rainPatterSource: AudioBufferSourceNode | null = null;
  private rainPatterFilter: BiquadFilterNode | null = null;
  private rainPatterGain: GainNode | null = null;

  private rainStormSource: AudioBufferSourceNode | null = null;
  private rainStormFilter: BiquadFilterNode | null = null;
  private rainStormGain: GainNode | null = null;

  // Coastal surf bed
  private oceanSource: AudioBufferSourceNode | null = null;
  private oceanFilter: BiquadFilterNode | null = null;
  private oceanGain: GainNode | null = null;
  private oceanLfo: OscillatorNode | null = null;
  private oceanLfoGain: GainNode | null = null;

  // Freshwater stream & waterfall proximity beds
  private streamSource: AudioBufferSourceNode | null = null;
  private streamFilter: BiquadFilterNode | null = null;
  private streamGain: GainNode | null = null;
  private streamLfo: OscillatorNode | null = null;
  private streamLfoGain: GainNode | null = null;

  private waterfallSource: AudioBufferSourceNode | null = null;
  private waterfallFilter: BiquadFilterNode | null = null;
  private waterfallGain: GainNode | null = null;

  // Cozy Cabin Hearth warmth bed
  private hearthSource: AudioBufferSourceNode | null = null;
  private hearthFilter: BiquadFilterNode | null = null;
  private hearthGain: GainNode | null = null;

  // Rev 5.0 Outdoor Bonfire & Brushfire proximity crackle bed
  private fireBedSource: AudioBufferSourceNode | null = null;
  private fireBedFilter: BiquadFilterNode | null = null;
  private fireBedGain: GainNode | null = null;

  // Sea-Fog eerie dusk/night drone
  private fogDroneOsc: OscillatorNode | null = null;
  private fogDroneFilter: BiquadFilterNode | null = null;
  private fogDroneGain: GainNode | null = null;

  // Ambient organic one-shot timers
  private crackleTimer = 0.45;
  private bonfireCaptionTimer = 4.5;
  private dropletTimer = 0.65;
  private shutterTimer = 4.2;
  private owlTimer = 8.5;
  private crowTimer = 14.0;
  private fishSplashTimer = 5.5;
  private loopsStarted = false;

  // Tracked target levels for diagnostics & deterministic tests
  private levels: AmbientBedLevels = {
    windLowGain: 0.0001,
    windHighGain: 0.0001,
    rainDrizzleGain: 0.0001,
    rainPatterGain: 0.0001,
    rainStormGain: 0.0001,
    oceanSurfGain: 0.0001,
    streamFlowGain: 0.0001,
    waterfallGain: 0.0001,
    hearthGain: 0.0001,
    bonfireGain: 0.0001,
    brushfireGain: 0.0001,
    fogDroneGain: 0.0001,
    lastThunder: null,
  };

  constructor(
    ctx: AudioContext,
    surfaceDest: AudioNode,
    hearthDest: AudioNode,
    pinkNoise: AudioBuffer,
    whiteNoise: AudioBuffer,
    brownNoise: AudioBuffer,
  ) {
    this.ctx = ctx;
    this.surfaceDest = surfaceDest;
    this.hearthDest = hearthDest;
    this.pinkNoise = pinkNoise;
    this.whiteNoise = whiteNoise;
    this.brownNoise = brownNoise;

    this.initWindBeds();
    this.initRainBeds();
    this.initOceanSurfBed();
    this.initWaterFlowBeds();
    this.initHearthBed();
    this.initFireBed();
    this.initSeaFogDrone();
  }

  private initWindBeds(): void {
    // Low timber wind howl (220 Hz bandpass)
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = this.pinkNoise;
      src.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 220;
      filter.Q.value = 1.6;

      const lfo = this.ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.085;

      const lfoGain = this.ctx.createGain();
      lfoGain.gain.value = 55;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      const gain = this.ctx.createGain();
      gain.gain.value = 0.0001;

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.surfaceDest);

      this.windLowSource = src;
      this.windLowFilter = filter;
      this.windLowGain = gain;
      this.windLowLfo = lfo;
      this.windLowLfoGain = lfoGain;
    } catch {
      // Safe fallback
    }

    // High pine-needle whip wind (680 Hz bandpass)
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = this.pinkNoise;
      src.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 680;
      filter.Q.value = 1.9;

      const lfo = this.ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.19;

      const lfoGain = this.ctx.createGain();
      lfoGain.gain.value = 140;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      const gain = this.ctx.createGain();
      gain.gain.value = 0.0001;

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.surfaceDest);

      this.windHighSource = src;
      this.windHighFilter = filter;
      this.windHighGain = gain;
      this.windHighLfo = lfo;
      this.windHighLfoGain = lfoGain;
    } catch {
      // Safe fallback
    }
  }

  private initRainBeds(): void {
    // Band 1: High-pass 1.8 kHz silky drizzle sheen
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = this.whiteNoise;
      src.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.value = 1800;
      filter.Q.value = 0.7;

      const gain = this.ctx.createGain();
      gain.gain.value = 0.0001;

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.surfaceDest);

      this.rainDrizzleSource = src;
      this.rainDrizzleFilter = filter;
      this.rainDrizzleGain = gain;
    } catch {
      // Safe fallback
    }

    // Band 2: Band-pass 700 Hz foliage & roof shingle patter
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = this.pinkNoise;
      src.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 700;
      filter.Q.value = 1.05;

      const gain = this.ctx.createGain();
      gain.gain.value = 0.0001;

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.surfaceDest);

      this.rainPatterSource = src;
      this.rainPatterFilter = filter;
      this.rainPatterGain = gain;
    } catch {
      // Safe fallback
    }

    // Band 3: Low-pass 280 Hz deep storm downpour body
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = this.brownNoise;
      src.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 280;
      filter.Q.value = 0.8;

      const gain = this.ctx.createGain();
      gain.gain.value = 0.0001;

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.surfaceDest);

      this.rainStormSource = src;
      this.rainStormFilter = filter;
      this.rainStormGain = gain;
    } catch {
      // Safe fallback
    }
  }

  private initOceanSurfBed(): void {
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = this.pinkNoise;
      src.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 380;
      filter.Q.value = 0.85;

      const lfo = this.ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.14; // Rolling coastal surf swell

      const lfoGain = this.ctx.createGain();
      lfoGain.gain.value = 180;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      const gain = this.ctx.createGain();
      gain.gain.value = 0.0001;

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.surfaceDest);

      this.oceanSource = src;
      this.oceanFilter = filter;
      this.oceanGain = gain;
      this.oceanLfo = lfo;
      this.oceanLfoGain = lfoGain;
    } catch {
      // Safe fallback
    }
  }

  private initWaterFlowBeds(): void {
    // Babbling freshwater stream bed
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = this.pinkNoise;
      src.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1150;
      filter.Q.value = 1.35;

      const lfo = this.ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.42;

      const lfoGain = this.ctx.createGain();
      lfoGain.gain.value = 240;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      const gain = this.ctx.createGain();
      gain.gain.value = 0.0001;

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.surfaceDest);

      this.streamSource = src;
      this.streamFilter = filter;
      this.streamGain = gain;
      this.streamLfo = lfo;
      this.streamLfoGain = lfoGain;
    } catch {
      // Safe fallback
    }

    // Waterfall cascading mist & rush bed
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = this.whiteNoise;
      src.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 580;
      filter.Q.value = 0.72;

      const gain = this.ctx.createGain();
      gain.gain.value = 0.0001;

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.surfaceDest);

      this.waterfallSource = src;
      this.waterfallFilter = filter;
      this.waterfallGain = gain;
    } catch {
      // Safe fallback
    }
  }

  private initHearthBed(): void {
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = this.pinkNoise;
      src.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 230;
      filter.Q.value = 0.7;

      const gain = this.ctx.createGain();
      gain.gain.value = 0.0001;

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.hearthDest);

      this.hearthSource = src;
      this.hearthFilter = filter;
      this.hearthGain = gain;
    } catch {
      // Safe fallback
    }
  }

  private initFireBed(): void {
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = this.pinkNoise;
      src.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 460;
      filter.Q.value = 1.1;

      const gain = this.ctx.createGain();
      gain.gain.value = 0.0001;

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.surfaceDest);

      this.fireBedSource = src;
      this.fireBedFilter = filter;
      this.fireBedGain = gain;
    } catch {
      // Safe fallback
    }
  }

  private initSeaFogDrone(): void {
    try {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = 73.42; // Low D2 misty coastal hum

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 190;
      filter.Q.value = 1.2;

      const gain = this.ctx.createGain();
      gain.gain.value = 0.0001;

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.surfaceDest);

      this.fogDroneOsc = osc;
      this.fogDroneFilter = filter;
      this.fogDroneGain = gain;
    } catch {
      // Safe fallback
    }
  }

  /**
   * Starts all continuous looping weather, water, hearth, and fog bed nodes once
   * `AudioContext.state === 'running'`. Strictly idempotent so non-gesture calls emit zero
   * browser autoplay warnings.
   */
  public startLoops(): void {
    if (this.loopsStarted) return;
    this.loopsStarted = true;

    const startSource = (src: AudioBufferSourceNode | null, offset: number): void => {
      if (!src) return;
      try {
        src.start(0, offset);
      } catch {
        // Ignore already started or closed context
      }
    };
    const startOsc = (osc: OscillatorNode | null): void => {
      if (!osc) return;
      try {
        osc.start();
      } catch {
        // Ignore already started or closed context
      }
    };

    startSource(this.windLowSource, 0.0);
    startOsc(this.windLowLfo);
    startSource(this.windHighSource, 0.73);
    startOsc(this.windHighLfo);

    startSource(this.rainDrizzleSource, 0.11);
    startSource(this.rainPatterSource, 1.29);
    startSource(this.rainStormSource, 0.42);

    startSource(this.oceanSource, 1.1);
    startOsc(this.oceanLfo);

    startSource(this.streamSource, 0.31);
    startOsc(this.streamLfo);
    startSource(this.waterfallSource, 0.91);

    startSource(this.hearthSource, 0.5);
    startSource(this.fireBedSource, 0.87);
    startOsc(this.fogDroneOsc);
  }

  /**
   * Smoothly modulates all weather, terrain, hydrology, and hearth soundscapes via `setTargetAtTime`.
   */
  public update(
    snapshot: WorldSnapshot,
    dt: number,
    now: number,
    cameraX: number,
    cameraY: number,
    ambienceEnabled: boolean,
    callbacks: AmbientOneShotCallbacks = {},
  ): void {
    const grid = snapshot.grid;
    const camTx = clampNum(Math.floor(cameraX), 0, Math.max(0, grid.width - 1));
    const camTy = clampNum(Math.floor(cameraY), 0, Math.max(0, grid.height - 1));
    const camIdx = camTy * grid.width + camTx;

    const phase = snapshot.phase;
    const onSurface = (snapshot.activeLayer ?? 0) === 0;
    const weather = snapshot.weather;
    const windSpeed = clampNum(weather?.windSpeed ?? 0.22, 0, 1);
    const rainIntensity = clampNum(weather?.rainIntensity ?? 0, 0, 1);
    const frostIntensity = clampNum(weather?.frostIntensity ?? 0, 0, 1);
    const weatherId = weather?.current ?? 'golden_autumn';

    // 1. Twin-bandpass wind bed modulated by weather.windSpeed + mountain ridge elevation
    const elev = grid.elevation?.[camIdx] ?? 1.5;
    const ridgeBoost = clampNum((elev - 4.0) * 0.035, 0, 0.28);
    const effectiveWind = clampNum(windSpeed + ridgeBoost, 0, 1.25);

    const windLowTarget = ambienceEnabled ? 0.007 + effectiveWind * 0.082 : 0.0001;
    const windHighTarget = ambienceEnabled
      ? 0.003 + Math.pow(effectiveWind, 1.3) * 0.062
      : 0.0001;

    setParamTarget(this.windLowGain?.gain, windLowTarget, now, 0.45);
    setParamTarget(this.windLowFilter?.frequency, 220 + effectiveWind * 58, now, 0.55);
    setParamTarget(this.windLowLfoGain?.gain, 32 + effectiveWind * 65, now, 0.6);

    setParamTarget(this.windHighGain?.gain, windHighTarget, now, 0.42);
    setParamTarget(this.windHighFilter?.frequency, 680 + effectiveWind * 210, now, 0.55);
    setParamTarget(this.windHighLfoGain?.gain, 75 + effectiveWind * 145, now, 0.6);

    // 2. Multi-band rain bed (1.8 kHz drizzle + 700 Hz foliage/shingle + 280 Hz storm downpour)
    const rainDrizzleTarget =
      ambienceEnabled && rainIntensity > 0.01
        ? 0.004 + Math.pow(rainIntensity, 0.72) * 0.048
        : 0.0001;
    const rainPatterTarget =
      ambienceEnabled && rainIntensity > 0.01
        ? 0.003 + rainIntensity * 0.066
        : 0.0001;
    const rainStormTarget =
      ambienceEnabled && rainIntensity > 0.35
        ? Math.pow((rainIntensity - 0.35) / 0.65, 1.25) * 0.115
        : 0.0001;

    setParamTarget(this.rainDrizzleGain?.gain, rainDrizzleTarget, now, 0.4);
    setParamTarget(this.rainPatterGain?.gain, rainPatterTarget, now, 0.4);
    setParamTarget(this.rainPatterFilter?.frequency, 660 + rainIntensity * 140, now, 0.5);
    setParamTarget(this.rainStormGain?.gain, rainStormTarget, now, 0.48);

    // 3. Coastal ocean surf bed (coastalDist + wind chop + sea_squall boost)
    const coastalDist = grid.coastalDist?.[camIdx] ?? 12;
    const oceanProx = clampNum(1 - coastalDist / 14, 0.04, 1);
    const squallBoost =
      snapshot.moonModifier === 'sea_squall' || weatherId === 'thunderstorm' ? 1.4 : 1.0;
    const surfLevel = ambienceEnabled
      ? (0.006 + oceanProx * (0.044 + windSpeed * 0.022)) * squallBoost
      : 0.0001;
    setParamTarget(this.oceanGain?.gain, surfLevel, now, 0.45);
    setParamTarget(this.oceanFilter?.frequency, 250 + oceanProx * 260 + windSpeed * 90, now, 0.5);

    // 4. Freshwater stream & waterfall proximity shimmer (zero-alloc spatial scan)
    const { streamProx, waterfallProx } = this.sampleWaterFlowProximity(snapshot, cameraX, cameraY);
    const streamTarget =
      ambienceEnabled && streamProx > 0.01 ? 0.003 + streamProx * 0.05 : 0.0001;
    const waterfallTarget =
      ambienceEnabled && waterfallProx > 0.01 ? 0.005 + waterfallProx * 0.088 : 0.0001;

    setParamTarget(this.streamGain?.gain, streamTarget, now, 0.38);
    setParamTarget(this.streamFilter?.frequency, 1020 + streamProx * 380, now, 0.45);
    setParamTarget(this.waterfallGain?.gain, waterfallTarget, now, 0.38);
    setParamTarget(this.waterfallFilter?.frequency, 520 + waterfallProx * 280, now, 0.45);

    // 5. Cabin Hearth fireplace bed + Rev 5.0 Outdoor Bonfire & Brushfire proximity crackle bed
    const distToCabin = Math.hypot(cameraX - snapshot.cabinCenterX, cameraY - snapshot.cabinCenterY);
    const warmthNorm = clampNum(snapshot.cabinWarmth / 100, 0.12, 1);
    const hearthProx = clampNum(1 - distToCabin / 14, 0.05, 1);
    const { bonfireProx, bonfireX, bonfireY, brushfireProx } = this.sampleFireProximity(
      snapshot,
      cameraX,
      cameraY,
    );
    const bonfireNightBoost = snapshot.activeEvent?.id === 'bonfire_music_night' ? 1.35 : 1.0;
    const hearthPresence = onSurface
      ? Math.max(warmthNorm * hearthProx, bonfireProx * 0.95 * bonfireNightBoost)
      : 0;
    const cozyWeatherBoost =
      rainIntensity > 0.25 || frostIntensity > 0.35 || weatherId === 'thunderstorm' ? 1.24 : 1.0;
    const hearthLevel =
      ambienceEnabled && onSurface
        ? (0.006 + hearthPresence * (phase === 'night' ? 0.045 : 0.034)) * cozyWeatherBoost
        : 0.0001;
    setParamTarget(this.hearthGain?.gain, hearthLevel, now, 0.35);
    setParamTarget(this.hearthFilter?.frequency, 170 + warmthNorm * 130, now, 0.4);

    const bonfireTarget =
      ambienceEnabled && onSurface && bonfireProx > 0.02
        ? (0.004 + bonfireProx * 0.05) * bonfireNightBoost
        : 0.0001;
    const brushfireTarget =
      ambienceEnabled && onSurface && brushfireProx > 0.02
        ? 0.008 + brushfireProx * 0.072
        : 0.0001;
    const fireBedTarget = Math.max(bonfireTarget, brushfireTarget);
    setParamTarget(this.fireBedGain?.gain, fireBedTarget, now, 0.32);
    setParamTarget(
      this.fireBedFilter?.frequency,
      brushfireProx > bonfireProx ? 620 + brushfireProx * 280 : 380 + bonfireProx * 140,
      now,
      0.38,
    );

    // 6. Sea-Fog & Coastal Mist low drone
    const localSeaFog = grid.seaFogCurr?.[camIdx] ?? 0;
    const quietNight =
      snapshot.moonModifier === 'peaceful_autumn' || snapshot.moonModifier === 'all_hallows';
    const mistWeather = weatherId === 'coastal_mist';
    const fogDroneLevel =
      !ambienceEnabled || (!mistWeather && (quietNight || (phase !== 'dusk' && phase !== 'night')))
        ? 0.0001
        : 0.005 +
          Math.max(localSeaFog, mistWeather ? 0.45 : phase === 'night' ? 0.35 : 0.15) * 0.028;
    setParamTarget(this.fogDroneGain?.gain, fogDroneLevel, now, 0.65);

    this.levels = {
      windLowGain: windLowTarget,
      windHighGain: windHighTarget,
      rainDrizzleGain: rainDrizzleTarget,
      rainPatterGain: rainPatterTarget,
      rainStormGain: rainStormTarget,
      oceanSurfGain: surfLevel,
      streamFlowGain: streamTarget,
      waterfallGain: waterfallTarget,
      hearthGain: hearthLevel,
      bonfireGain: bonfireTarget,
      brushfireGain: brushfireTarget,
      fogDroneGain: fogDroneLevel,
      lastThunder: this.levels.lastThunder,
    };

    // 7. Organic ambient one-shots (surface only)
    if (!ambienceEnabled || !onSurface) return;

    // Cabin hearth, bonfire & active brushfire crackle pops
    this.crackleTimer -= dt;
    if (this.crackleTimer <= 0) {
      const intenseFire = brushfireProx > 0.2 || bonfireProx > 0.35;
      this.crackleTimer =
        intenseFire || snapshot.cabinWarmth >= 70
          ? this.rng.range(0.22, 0.65)
          : this.rng.range(0.55, 1.35);
      const cracklePresence = Math.max(hearthPresence * cozyWeatherBoost, brushfireProx * 1.15);
      if (cracklePresence > 0.2) {
        this.playHearthCracklePop(now + 0.01, cracklePresence);
      }
    }

    // Periodic bonfire crackle caption callback when camera is beside a lit bonfire
    if (bonfireProx > 0.25 && bonfireX !== null && bonfireY !== null) {
      this.bonfireCaptionTimer -= dt;
      if (this.bonfireCaptionTimer <= 0) {
        this.bonfireCaptionTimer = this.rng.range(5.5, 9.5);
        callbacks.onBonfireCrackle?.(bonfireX, bonfireY);
      }
    }

    // Stochastic rain droplet plinks during drizzle / thunderstorm
    if (rainIntensity >= 0.22) {
      this.dropletTimer -= dt;
      if (this.dropletTimer <= 0) {
        this.dropletTimer = this.rng.range(0.28, 0.95) * (1.25 - rainIntensity * 0.65);
        this.playRainDropletChime(now + 0.015, rainIntensity);
      }
    }

    // Wind-chime / wooden banner shutter rustle during Leaf Gales
    if (windSpeed >= 0.66) {
      this.shutterTimer -= dt;
      if (this.shutterTimer <= 0) {
        this.shutterTimer = this.rng.range(3.6, 8.2);
        this.playWindChimeFlutter(now + 0.02, windSpeed);
      }
    }

    // Dusk / Night / Coastal Mist Twilight Owls
    if (phase === 'dusk' || phase === 'night' || mistWeather) {
      this.owlTimer -= dt;
      if (this.owlTimer <= 0) {
        this.owlTimer = this.rng.range(11.5, 21.0);
        callbacks.onOwlHoot?.(now + 0.04, this.rng.range(-0.65, 0.65));
      }
    }

    // Daytime / Leaf Gale distant Island Crow caws
    if ((phase === 'day' || phase === 'dusk') && rainIntensity < 0.65) {
      this.crowTimer -= dt;
      if (this.crowTimer <= 0) {
        this.crowTimer = this.rng.range(14.0, 26.0);
        callbacks.onCrowCaw?.(now + 0.04, this.rng.range(-0.7, 0.7));
      }
    }

    // Leaping Stream Fish splashes near freshwater streams/ponds (2x more frequent in Drizzle & Dawn/Dusk)
    if (streamProx > 0.18 || waterfallProx > 0.25) {
      const fishRateMult =
        rainIntensity >= 0.25 || phase === 'dusk' || phase === 'dawn_summary' ? 1.85 : 1.0;
      this.fishSplashTimer -= dt * fishRateMult;
      if (this.fishSplashTimer <= 0) {
        this.fishSplashTimer = this.rng.range(4.8, 10.5);
        callbacks.onFishSplash?.(now + 0.02, this.rng.range(-0.55, 0.55));
      }
    }
  }

  /**
   * Schedules a distance-delayed stereo Thunder synthesis event triggered by `'weather:lightning'`.
   * Delay follows `clamp(distanceFactor, 0.08, 1.5) * 1.4s`.
   * Routed through `surfaceDest` so thunder overhead sounds cozily muffled at `180 Hz` inside caverns!
   */
  public triggerLightningThunder(
    now: number,
    distanceFactor: number,
    intensity: number,
    pan: number,
  ): ThunderScheduleResult {
    const delaySeconds = computeThunderDelaySeconds(distanceFactor);
    const scheduledAt = now + delaySeconds;
    const clampedPan = clampNum(pan, -0.85, 0.85);
    const safeIntensity = clampNum(Number.isFinite(intensity) ? intensity : 1.0, 0.2, 1.5);
    const proximity = clampNum(1.12 - clampNum(distanceFactor, 0, 1.5) * 0.58, 0.22, 1.05);

    const ctx = this.ctx;
    let outDest: AudioNode = this.surfaceDest;
    if (typeof ctx.createStereoPanner === 'function') {
      try {
        const panner = ctx.createStereoPanner();
        panner.pan.value = clampedPan;
        panner.connect(this.surfaceDest);
        outDest = panner;
      } catch {
        outDest = this.surfaceDest;
      }
    }

    // 1. Crisp close/mid-range bolt crack (high-pass white noise snap + FM sub-bass drop)
    const crackDur = 0.08 + proximity * 0.05;
    const crackSrc = ctx.createBufferSource();
    crackSrc.buffer = this.whiteNoise;
    const crackFilter = ctx.createBiquadFilter();
    crackFilter.type = 'bandpass';
    crackFilter.frequency.setValueAtTime(1150 + proximity * 900, scheduledAt);
    crackFilter.Q.value = 0.9;

    const crackEnv = ctx.createGain();
    crackEnv.gain.setValueAtTime(0.0001, scheduledAt);
    crackEnv.gain.linearRampToValueAtTime(0.24 * proximity * safeIntensity, scheduledAt + 0.008);
    crackEnv.gain.exponentialRampToValueAtTime(0.0001, scheduledAt + crackDur);

    crackSrc.connect(crackFilter);
    crackFilter.connect(crackEnv);
    crackEnv.connect(outDest);
    crackSrc.start(scheduledAt, this.rng.range(0, 1.2));
    crackSrc.stop(scheduledAt + crackDur + 0.03);

    // Sub-bass FM impact boom (108 Hz -> 42 Hz)
    const boomOsc = ctx.createOscillator();
    boomOsc.type = 'sine';
    boomOsc.frequency.setValueAtTime(98 + proximity * 24, scheduledAt);
    boomOsc.frequency.exponentialRampToValueAtTime(38, scheduledAt + 0.34);

    const boomEnv = ctx.createGain();
    boomEnv.gain.setValueAtTime(0.0001, scheduledAt);
    boomEnv.gain.linearRampToValueAtTime(0.28 * proximity * safeIntensity, scheduledAt + 0.025);
    boomEnv.gain.exponentialRampToValueAtTime(0.0001, scheduledAt + 0.55);

    boomOsc.connect(boomEnv);
    boomEnv.connect(outDest);
    boomOsc.start(scheduledAt);
    boomOsc.stop(scheduledAt + 0.58);

    // 2. Rolling low-passed brown-noise sub-rumble tail with secondary valley echo swell
    const tailDur = 2.4 + clampNum(distanceFactor, 0.08, 1.5) * 0.9;
    const rumbleSrc = ctx.createBufferSource();
    rumbleSrc.buffer = this.brownNoise;
    rumbleSrc.loop = true;

    const rumbleFilter = ctx.createBiquadFilter();
    rumbleFilter.type = 'lowpass';
    rumbleFilter.frequency.setValueAtTime(280 + proximity * 140, scheduledAt);
    rumbleFilter.frequency.exponentialRampToValueAtTime(88, scheduledAt + tailDur);
    rumbleFilter.Q.value = 1.05;

    const peakVol = 0.32 * Math.max(0.45, proximity) * safeIntensity;
    const rumbleEnv = ctx.createGain();
    rumbleEnv.gain.setValueAtTime(0.0001, scheduledAt);
    rumbleEnv.gain.linearRampToValueAtTime(peakVol, scheduledAt + 0.09);
    rumbleEnv.gain.linearRampToValueAtTime(peakVol * 0.42, scheduledAt + 0.48);
    rumbleEnv.gain.linearRampToValueAtTime(peakVol * 0.66, scheduledAt + 0.78);
    rumbleEnv.gain.exponentialRampToValueAtTime(0.0001, scheduledAt + tailDur);

    rumbleSrc.connect(rumbleFilter);
    rumbleFilter.connect(rumbleEnv);
    rumbleEnv.connect(outDest);

    rumbleSrc.start(scheduledAt, this.rng.range(0, 1.4));
    rumbleSrc.stop(scheduledAt + tailDur + 0.05);

    const result: ThunderScheduleResult = {
      delaySeconds,
      pan: clampedPan,
      scheduledAt,
      intensity: safeIntensity,
    };
    this.levels = { ...this.levels, lastThunder: result };
    return result;
  }

  private sampleFireProximity(
    snapshot: WorldSnapshot,
    cameraX: number,
    cameraY: number,
  ): {
    bonfireProx: number;
    bonfireX: number | null;
    bonfireY: number | null;
    brushfireProx: number;
  } {
    let bonfireProx = 0;
    let bonfireX: number | null = null;
    let bonfireY: number | null = null;

    if (snapshot.activeEvent?.id === 'bonfire_music_night') {
      const fx = snapshot.activeEvent.focusX;
      const fy = snapshot.activeEvent.focusY;
      const d = Math.hypot(cameraX - fx, cameraY - fy);
      bonfireProx = clampNum(1 - d / 18, 0.25, 1);
      bonfireX = fx;
      bonfireY = fy;
    }

    if (snapshot.buildings) {
      for (const b of snapshot.buildings.values()) {
        if (b.defId !== 'hearth_bonfire' || b.ruined || b.layer !== 0) continue;
        const bx = b.tx + b.width * 0.5;
        const by = b.ty + b.height * 0.5;
        const d = Math.hypot(cameraX - bx, cameraY - by);
        const prox = clampNum(1 - d / 14, 0, 1);
        if (prox > bonfireProx) {
          bonfireProx = prox;
          bonfireX = bx;
          bonfireY = by;
        }
      }
    }

    let brushfireProx = 0;
    const chem = snapshot.chemistry;
    if (chem && chem.activeFireCount > 0 && chem.width > 0) {
      const count = Math.min(chem.activeFireCount, chem.activeFireIndices.length);
      for (let i = 0; i < count; i++) {
        const idx = chem.activeFireIndices[i];
        const intensity = (chem.fire[idx] ?? 0) / 255;
        if (intensity <= 0.02) continue;
        const fx = (idx % chem.width) + 0.5;
        const fy = Math.floor(idx / chem.width) + 0.5;
        const d = Math.hypot(cameraX - fx, cameraY - fy);
        const prox = clampNum(1 - d / 14, 0, 1) * intensity;
        if (prox > brushfireProx) brushfireProx = prox;
      }
    }

    return { bonfireProx, bonfireX, bonfireY, brushfireProx };
  }

  private sampleWaterFlowProximity(
    snapshot: WorldSnapshot,
    cameraX: number,
    cameraY: number,
  ): { streamProx: number; waterfallProx: number } {
    let waterfallProx = 0;
    const waterfalls = snapshot.waterfalls;
    if (waterfalls && waterfalls.length > 0) {
      let minDist = 999;
      for (let i = 0; i < waterfalls.length; i++) {
        const wf = waterfalls[i];
        const d = Math.hypot(cameraX - (wf.tx + 0.5), cameraY - (wf.ty + 0.5));
        if (d < minDist) minDist = d;
      }
      waterfallProx = clampNum(1 - minDist / 16, 0, 1);
    }

    let streamProx = 0;
    const grid = snapshot.grid;
    const waterDepth = grid.waterDepth;
    const terrainId = grid.terrainId;
    if (waterDepth && terrainId && grid.width > 0 && grid.height > 0) {
      const cx = Math.floor(cameraX);
      const cy = Math.floor(cameraY);
      const radius = 5;
      const minX = Math.max(0, cx - radius);
      const maxX = Math.min(grid.width - 1, cx + radius);
      const minY = Math.max(0, cy - radius);
      const maxY = Math.min(grid.height - 1, cy + radius);

      let bestProx = 0;
      for (let ty = minY; ty <= maxY; ty++) {
        const rowOff = ty * grid.width;
        for (let tx = minX; tx <= maxX; tx++) {
          const idx = rowOff + tx;
          const t = terrainId[idx];
          const depth = waterDepth[idx] ?? 0;
          if (t === TerrainId.FRESHWATER_STREAM || t === TerrainId.FRESHWATER_POND || depth > 0.06) {
            const dist = Math.hypot(cameraX - (tx + 0.5), cameraY - (ty + 0.5));
            const flowWeight = t === TerrainId.FRESHWATER_STREAM ? 1.0 : 0.72;
            const p = clampNum(1 - dist / 9.5, 0, 1) * flowWeight;
            if (p > bestProx) bestProx = p;
          }
        }
      }
      streamProx = bestProx;
    }

    return { streamProx, waterfallProx };
  }

  private playHearthCracklePop(time: number, presence: number): void {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.pinkNoise;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1750 + this.rng.next() * 1900;
    filter.Q.value = 2.6;

    const dur = 0.014 + this.rng.next() * 0.022;
    const vol = (0.018 + this.rng.next() * 0.024) * clampNum(presence, 0.1, 1.3);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(vol, time + 0.0025);
    env.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.hearthDest);

    src.start(time, this.rng.next() * 1.4);
    src.stop(time + dur + 0.01);
  }

  private playRainDropletChime(time: number, rainIntensity: number): void {
    const ctx = this.ctx;
    const freq = this.rng.range(1350, 2700);
    const dur = this.rng.range(0.022, 0.04);
    const vol = this.rng.range(0.008, 0.018) * clampNum(rainIntensity, 0.2, 1);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, time);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.24, time + dur);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(vol, time + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(env);
    env.connect(this.surfaceDest);
    osc.start(time);
    osc.stop(time + dur + 0.015);
  }

  private playWindChimeFlutter(time: number, windSpeed: number): void {
    const ctx = this.ctx;
    const chimeNotes = [1174.66, 1318.51, 1567.98, 1760.0]; // D6, E6, G6, A6 warm pentatonic chime
    const count = windSpeed > 0.85 ? 3 : 2;
    for (let i = 0; i < count; i++) {
      const start = time + i * this.rng.range(0.08, 0.17);
      const freq = chimeNotes[Math.floor(this.rng.next() * chimeNotes.length)];
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, start);
      env.gain.linearRampToValueAtTime(0.014 * windSpeed, start + 0.006);
      env.gain.exponentialRampToValueAtTime(0.0001, start + 0.42);

      osc.connect(env);
      env.connect(this.surfaceDest);
      osc.start(start);
      osc.stop(start + 0.45);
    }
  }

  public getLevels(): AmbientBedLevels {
    return this.levels;
  }

  public dispose(): void {
    if (this.loopsStarted) {
      safeStop(this.windLowSource);
      safeStop(this.windLowLfo);
      safeStop(this.windHighSource);
      safeStop(this.windHighLfo);
      safeStop(this.rainDrizzleSource);
      safeStop(this.rainPatterSource);
      safeStop(this.rainStormSource);
      safeStop(this.oceanSource);
      safeStop(this.oceanLfo);
      safeStop(this.streamSource);
      safeStop(this.streamLfo);
      safeStop(this.waterfallSource);
      safeStop(this.hearthSource);
      safeStop(this.fireBedSource);
      safeStop(this.fogDroneOsc);
      this.loopsStarted = false;
    }

    safeDisconnect(this.windLowSource);
    safeDisconnect(this.windLowFilter);
    safeDisconnect(this.windLowGain);
    safeDisconnect(this.windLowLfo);
    safeDisconnect(this.windLowLfoGain);

    safeDisconnect(this.windHighSource);
    safeDisconnect(this.windHighFilter);
    safeDisconnect(this.windHighGain);
    safeDisconnect(this.windHighLfo);
    safeDisconnect(this.windHighLfoGain);

    safeDisconnect(this.rainDrizzleSource);
    safeDisconnect(this.rainDrizzleFilter);
    safeDisconnect(this.rainDrizzleGain);

    safeDisconnect(this.rainPatterSource);
    safeDisconnect(this.rainPatterFilter);
    safeDisconnect(this.rainPatterGain);

    safeDisconnect(this.rainStormSource);
    safeDisconnect(this.rainStormFilter);
    safeDisconnect(this.rainStormGain);

    safeDisconnect(this.oceanSource);
    safeDisconnect(this.oceanFilter);
    safeDisconnect(this.oceanGain);
    safeDisconnect(this.oceanLfo);
    safeDisconnect(this.oceanLfoGain);

    safeDisconnect(this.streamSource);
    safeDisconnect(this.streamFilter);
    safeDisconnect(this.streamGain);
    safeDisconnect(this.streamLfo);
    safeDisconnect(this.streamLfoGain);

    safeDisconnect(this.waterfallSource);
    safeDisconnect(this.waterfallFilter);
    safeDisconnect(this.waterfallGain);

    safeDisconnect(this.hearthSource);
    safeDisconnect(this.hearthFilter);
    safeDisconnect(this.hearthGain);

    safeDisconnect(this.fireBedSource);
    safeDisconnect(this.fireBedFilter);
    safeDisconnect(this.fireBedGain);

    safeDisconnect(this.fogDroneOsc);
    safeDisconnect(this.fogDroneFilter);
    safeDisconnect(this.fogDroneGain);

    this.windLowSource = null;
    this.windLowFilter = null;
    this.windLowGain = null;
    this.windLowLfo = null;
    this.windLowLfoGain = null;
    this.windHighSource = null;
    this.windHighFilter = null;
    this.windHighGain = null;
    this.windHighLfo = null;
    this.windHighLfoGain = null;
    this.rainDrizzleSource = null;
    this.rainDrizzleFilter = null;
    this.rainDrizzleGain = null;
    this.rainPatterSource = null;
    this.rainPatterFilter = null;
    this.rainPatterGain = null;
    this.rainStormSource = null;
    this.rainStormFilter = null;
    this.rainStormGain = null;
    this.oceanSource = null;
    this.oceanFilter = null;
    this.oceanGain = null;
    this.oceanLfo = null;
    this.oceanLfoGain = null;
    this.streamSource = null;
    this.streamFilter = null;
    this.streamGain = null;
    this.streamLfo = null;
    this.streamLfoGain = null;
    this.waterfallSource = null;
    this.waterfallFilter = null;
    this.waterfallGain = null;
    this.hearthSource = null;
    this.hearthFilter = null;
    this.hearthGain = null;
    this.fireBedSource = null;
    this.fireBedFilter = null;
    this.fireBedGain = null;
    this.fogDroneOsc = null;
    this.fogDroneFilter = null;
    this.fogDroneGain = null;
  }
}
