import type { SimEvent, SimEventType } from '../core/events.ts';
import type { BuildingId, ObstacleKind, PetId, Phase } from '../core/types.ts';
import type { AudioPrefs, IPlatformAdapter, ISoundEngine } from '../platform/types.ts';
import type { WorldSnapshot } from '../sim/state.ts';

const DEFAULT_AUDIO_PREFS: AudioPrefs = {
  musicMuted: false,
  sfxMuted: false,
  ambienceMuted: false,
  musicVolume: 0.72,
  sfxVolume: 0.8,
  ambienceVolume: 0.75,
};

const MUSIC_GAIN_SCALE = 0.85;
const SFX_GAIN_SCALE = 0.9;
const AMBIENCE_GAIN_SCALE = 0.85;
const PAN_BUCKET_POSITIONS: readonly number[] = [-0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75];

// Preserved Rev 2.0 musical identity: cozy autumn F-major / D-minor pentatonic kalimba phrases
const DAY_MELODY_PHRASES: readonly (readonly (number | null)[])[] = [
  [69, null, 72, 74, 77, null, 74, 72, 69, null, 67, 65, 69, null, null, null],
  [74, null, 72, 69, 67, null, 69, 72, 74, 77, 79, null, 77, 74, null, null],
  [72, 74, 77, null, 81, null, 79, 77, 74, null, 72, 69, 67, null, null, null],
];
const DAY_BASS_ROOTS: readonly number[] = [50, 46, 48, 53]; // D3, Bb2, C3, F3

// Playful spooky-cute 3/4 D-harmonic-minor celesta & pizzicato waltz (12 steps = 4 bars of 3/4)
const NIGHT_WALTZ_BASS: readonly (number | null)[] = [
  50, null, null,
  46, null, null,
  43, null, null,
  45, null, null,
];
const NIGHT_WALTZ_CHORDS: readonly (readonly number[])[] = [
  [62, 65, 69], // Dm
  [62, 65, 70], // Bb
  [62, 67, 70], // Gm
  [61, 64, 69], // A
];
const NIGHT_WALTZ_MELODIES: readonly (readonly (number | null)[])[] = [
  [74, null, 77, 81, 82, 81, 79, null, 77, 76, 73, null],
  [81, null, 79, 77, null, 74, 79, 77, 76, 73, 76, 74],
];

// Gentle dawn major-7th arpeggio notes
const DAWN_ARPEGGIO: readonly number[] = [65, 69, 72, 76, 79, 76, 72, 69];

// Ascending ember drop pickup pentatonic chimes
const DROP_CHIME_NOTES: readonly number[] = [81, 84, 86, 88, 91, 93, 96];

function clampNum(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function getAudioContextCtor(): (new () => AudioContext) | null {
  const g = globalThis as unknown as {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
    window?: {
      AudioContext?: new () => AudioContext;
      webkitAudioContext?: new () => AudioContext;
    };
  };
  return g.AudioContext ?? g.webkitAudioContext ?? g.window?.AudioContext ?? g.window?.webkitAudioContext ?? null;
}

function isPlatformAdapter(arg: AudioPrefs | IPlatformAdapter | undefined): arg is IPlatformAdapter {
  return Boolean(arg && typeof arg === 'object' && 'loadPrefs' in arg && 'savePrefs' in arg);
}

export interface AudioCueTrace {
  readonly tag: string;
  readonly pan: number;
  readonly detail?: string;
}

/**
 * Procedural Spatial Web Audio Engine for Hollow Hearth Rev 3.0 implementing ISoundEngine verbatim.
 * - Preserves Rev 2.0 musical soul: Kalimba Day, 3/4 Night waltz, Dawn Maj7 shimmer,
 *   DynamicsCompressor, stereo warmth delay, 7 stereo pan buckets, breeze & hearth beds.
 * - Fixes Rev 2.0's '2x' and 'Try' string-parsing bugs using strongly typed SimEvent payloads.
 * - Adds Ocean surf bed, Sea-Fog dusk horn/drone, Lantern Bell, Fog shimmer, Shrine harp,
 *   Villager chatter & bond chimes, 6 distinct Pet voices, and Grand Lighthouse fanfare.
 * - Persists prefs strictly via injected callback or IPlatformAdapter (zero direct localStorage).
 * - Safe zero-throw degradation in headless/Node/no-WebAudio environments.
 */
export class SoundEngine implements ISoundEngine {
  private ctx: AudioContext | null = null;
  private masterCompressor: DynamicsCompressorNode | null = null;
  private musicGain: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;
  private sfxGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  // Pre-allocated stereo panning buckets for zero-GC spatial SFX
  private panBuckets: AudioNode[] = [];

  // Stereo warmth delay send on music bus
  private delayLeft: DelayNode | null = null;
  private delayRight: DelayNode | null = null;
  private delayFeedbackL: GainNode | null = null;
  private delayFeedbackR: GainNode | null = null;
  private delayFilter: BiquadFilterNode | null = null;
  private delayWetGain: GainNode | null = null;
  private delayMerger: ChannelMergerNode | null = null;

  // Breeze ambience layer
  private breezeSource: AudioBufferSourceNode | null = null;
  private breezeFilter: BiquadFilterNode | null = null;
  private breezeGain: GainNode | null = null;
  private breezeLfo: OscillatorNode | null = null;
  private breezeLfoGain: GainNode | null = null;

  // Hearth fireplace warmth bed
  private hearthSource: AudioBufferSourceNode | null = null;
  private hearthFilter: BiquadFilterNode | null = null;
  private hearthGain: GainNode | null = null;

  // Rev 3.0: Coastal ocean surf noise bed
  private oceanSource: AudioBufferSourceNode | null = null;
  private oceanFilter: BiquadFilterNode | null = null;
  private oceanGain: GainNode | null = null;
  private oceanLfo: OscillatorNode | null = null;
  private oceanLfoGain: GainNode | null = null;

  // Rev 3.0: Sea-Fog eerie dusk/night ambient drone
  private fogDroneOsc: OscillatorNode | null = null;
  private fogDroneFilter: BiquadFilterNode | null = null;
  private fogDroneGain: GainNode | null = null;

  private prefs: AudioPrefs;
  private readonly onPrefsChanged: ((prefs: AudioPrefs) => void) | null;
  private disposed = false;

  // Sequencer state
  private currentPhase: Phase | null = null;
  private stepTimer = 0;
  private dayStep = 0;
  private dayPhraseIndex = 0;
  private nightStep = 0;
  private nightPhraseIndex = 0;
  private dawnStep = 0;
  private owlTimer = 9.0;
  private crackleTimer = 0.45;
  private noiseCursor = 0.13;

  // Rate throttling & drop combo state
  private readonly lastPlayedAt = new Map<string, number>();
  private dropComboIndex = 0;
  private lastDropAt = -10;
  private syntheticClock = 0;

  // Lightweight ring buffer of recent cue tags for diagnostics & unit testing
  private readonly recentCues: AudioCueTrace[] = [];

  constructor();
  constructor(platform: IPlatformAdapter);
  constructor(initialPrefs: AudioPrefs, onPrefsChanged?: (prefs: AudioPrefs) => void);
  constructor(
    initialPrefsOrPlatform?: AudioPrefs | IPlatformAdapter,
    onPrefsChanged?: (prefs: AudioPrefs) => void,
  ) {
    if (isPlatformAdapter(initialPrefsOrPlatform)) {
      const platform = initialPrefsOrPlatform;
      this.prefs = this.sanitizePrefs(platform.loadPrefs().audio);
      this.onPrefsChanged = (nextAudio) => {
        try {
          const full = platform.loadPrefs();
          platform.savePrefs({ ...full, audio: { ...nextAudio } });
        } catch {
          // Safe fallback if host storage rejects write
        }
      };
    } else if (initialPrefsOrPlatform) {
      this.prefs = this.sanitizePrefs(initialPrefsOrPlatform);
      this.onPrefsChanged = onPrefsChanged ?? null;
    } else {
      this.prefs = { ...DEFAULT_AUDIO_PREFS };
      this.onPrefsChanged = onPrefsChanged ?? null;
    }
  }

  private sanitizePrefs(raw: Partial<AudioPrefs>): AudioPrefs {
    return {
      musicMuted: Boolean(raw.musicMuted),
      sfxMuted: Boolean(raw.sfxMuted),
      ambienceMuted: Boolean(raw.ambienceMuted),
      musicVolume:
        typeof raw.musicVolume === 'number' && Number.isFinite(raw.musicVolume)
          ? clampNum(raw.musicVolume, 0, 1)
          : DEFAULT_AUDIO_PREFS.musicVolume,
      sfxVolume:
        typeof raw.sfxVolume === 'number' && Number.isFinite(raw.sfxVolume)
          ? clampNum(raw.sfxVolume, 0, 1)
          : DEFAULT_AUDIO_PREFS.sfxVolume,
      ambienceVolume:
        typeof raw.ambienceVolume === 'number' && Number.isFinite(raw.ambienceVolume)
          ? clampNum(raw.ambienceVolume, 0, 1)
          : DEFAULT_AUDIO_PREFS.ambienceVolume,
    };
  }

  public getPrefs(): AudioPrefs {
    return { ...this.prefs };
  }

  public setPrefs(partial: Partial<AudioPrefs>): void {
    const next: AudioPrefs = {
      musicMuted: partial.musicMuted ?? this.prefs.musicMuted,
      sfxMuted: partial.sfxMuted ?? this.prefs.sfxMuted,
      ambienceMuted: partial.ambienceMuted ?? this.prefs.ambienceMuted,
      musicVolume:
        partial.musicVolume !== undefined && Number.isFinite(partial.musicVolume)
          ? clampNum(partial.musicVolume, 0, 1)
          : this.prefs.musicVolume,
      sfxVolume:
        partial.sfxVolume !== undefined && Number.isFinite(partial.sfxVolume)
          ? clampNum(partial.sfxVolume, 0, 1)
          : this.prefs.sfxVolume,
      ambienceVolume:
        partial.ambienceVolume !== undefined && Number.isFinite(partial.ambienceVolume)
          ? clampNum(partial.ambienceVolume, 0, 1)
          : this.prefs.ambienceVolume,
    };

    if (partial.musicVolume !== undefined && partial.musicVolume > 0 && partial.musicMuted === undefined) {
      next.musicMuted = false;
    }
    if (partial.sfxVolume !== undefined && partial.sfxVolume > 0 && partial.sfxMuted === undefined) {
      next.sfxMuted = false;
    }
    if (
      partial.ambienceVolume !== undefined &&
      partial.ambienceVolume > 0 &&
      partial.ambienceMuted === undefined
    ) {
      next.ambienceMuted = false;
    }

    this.prefs = next;
    this.syncGains();
    try {
      this.onPrefsChanged?.({ ...this.prefs });
    } catch {
      // Ignore persistence callback exceptions
    }
  }

  public getRecentCues(): readonly AudioCueTrace[] {
    return this.recentCues;
  }

  public clearRecentCues(): void {
    this.recentCues.length = 0;
  }

  private recordCue(tag: string, pan: number, detail?: string): void {
    if (this.recentCues.length >= 64) {
      this.recentCues.shift();
    }
    this.recentCues.push({ tag, pan, detail });
  }

  private effectiveMusicGain(): number {
    return this.prefs.musicMuted ? 0 : this.prefs.musicVolume * MUSIC_GAIN_SCALE;
  }

  private effectiveSfxGain(): number {
    return this.prefs.sfxMuted ? 0 : this.prefs.sfxVolume * SFX_GAIN_SCALE;
  }

  private effectiveAmbienceGain(): number {
    return this.prefs.ambienceMuted ? 0 : this.prefs.ambienceVolume * AMBIENCE_GAIN_SCALE;
  }

  public unlock(): void {
    if (this.disposed) return;
    try {
      if (!this.ctx) {
        const Ctor = getAudioContextCtor();
        if (!Ctor) return;
        const ctx = new Ctor();
        this.ctx = ctx;

        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -14;
        compressor.knee.value = 18;
        compressor.ratio.value = 4;
        compressor.attack.value = 0.005;
        compressor.release.value = 0.14;
        compressor.connect(ctx.destination);
        this.masterCompressor = compressor;

        const musicFilter = ctx.createBiquadFilter();
        musicFilter.type = 'lowpass';
        musicFilter.frequency.value = 3400;
        musicFilter.Q.value = 0.6;
        musicFilter.connect(compressor);
        this.musicFilter = musicFilter;

        const musicGain = ctx.createGain();
        musicGain.gain.value = this.effectiveMusicGain();
        musicGain.connect(musicFilter);
        this.musicGain = musicGain;

        const ambienceGain = ctx.createGain();
        ambienceGain.gain.value = this.effectiveAmbienceGain();
        ambienceGain.connect(compressor);
        this.ambienceGain = ambienceGain;

        const sfxGain = ctx.createGain();
        sfxGain.gain.value = this.effectiveSfxGain();
        sfxGain.connect(compressor);
        this.sfxGain = sfxGain;

        this.initStereoPanBuckets(ctx, sfxGain);
        this.initMusicWarmthDelay(ctx, musicGain, musicFilter);
        this.noiseBuffer = this.createNoiseBuffer(ctx);
        this.initBreezeLayer(ctx);
        this.initHearthBed(ctx);
        this.initOceanSurfBed(ctx);
        this.initSeaFogDrone(ctx);
      }

      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {
          // Ignore gesture-gate rejections prior to user interaction
        });
      }
    } catch {
      // Safe headless/restricted browser degradation
    }
  }

  private initStereoPanBuckets(ctx: AudioContext, sfxGain: GainNode): void {
    this.panBuckets = [];
    const hasPanner = typeof ctx.createStereoPanner === 'function';
    for (const pos of PAN_BUCKET_POSITIONS) {
      if (hasPanner) {
        try {
          const panner = ctx.createStereoPanner();
          panner.pan.value = pos;
          panner.connect(sfxGain);
          this.panBuckets.push(panner);
          continue;
        } catch {
          // Fallback to sfxGain
        }
      }
      this.panBuckets.push(sfxGain);
    }
  }

  private getSfxDestination(pan = 0): AudioNode | null {
    if (!this.sfxGain) return null;
    if (this.panBuckets.length === 0 || Math.abs(pan) < 0.04) {
      return this.sfxGain;
    }
    const clamped = clampNum(pan, -0.75, 0.75);
    const norm = (clamped + 0.75) / 1.5;
    const idx = Math.max(
      0,
      Math.min(this.panBuckets.length - 1, Math.round(norm * (this.panBuckets.length - 1))),
    );
    return this.panBuckets[idx] ?? this.sfxGain;
  }

  private initMusicWarmthDelay(
    ctx: AudioContext,
    musicGain: GainNode,
    musicFilter: BiquadFilterNode,
  ): void {
    try {
      const delayL = ctx.createDelay(0.5);
      delayL.delayTime.value = 0.18;

      const delayR = ctx.createDelay(0.5);
      delayR.delayTime.value = 0.26;

      const fbL = ctx.createGain();
      fbL.gain.value = 0.24;

      const fbR = ctx.createGain();
      fbR.gain.value = 0.22;

      const damping = ctx.createBiquadFilter();
      damping.type = 'lowpass';
      damping.frequency.value = 1850;
      damping.Q.value = 0.5;

      const wetGain = ctx.createGain();
      wetGain.gain.value = 0.16;

      musicGain.connect(damping);
      damping.connect(delayL);
      damping.connect(delayR);

      delayL.connect(fbL);
      fbL.connect(delayR);
      delayR.connect(fbR);
      fbR.connect(delayL);

      if (typeof ctx.createChannelMerger === 'function') {
        const merger = ctx.createChannelMerger(2);
        delayL.connect(merger, 0, 0);
        delayR.connect(merger, 0, 1);
        merger.connect(wetGain);
        this.delayMerger = merger;
      } else {
        delayL.connect(wetGain);
        delayR.connect(wetGain);
      }

      wetGain.connect(musicFilter);
      this.delayLeft = delayL;
      this.delayRight = delayR;
      this.delayFeedbackL = fbL;
      this.delayFeedbackR = fbR;
      this.delayFilter = damping;
      this.delayWetGain = wetGain;
    } catch {
      // Optional stereo warmth send
    }
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * 2));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let seed = 0x12345678;
    for (let i = 0; i < length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
      const white = ((seed >>> 0) / 4294967296) * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.18) * 1.4));
    }
    return buffer;
  }

  private initBreezeLayer(ctx: AudioContext): void {
    if (!this.noiseBuffer || !this.ambienceGain) return;
    try {
      const source = ctx.createBufferSource();
      source.buffer = this.noiseBuffer;
      source.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 440;
      filter.Q.value = 1.15;

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.085;

      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 130;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      const gain = ctx.createGain();
      gain.gain.value = 0.0001;

      source.connect(filter);
      filter.connect(gain);
      gain.connect(this.ambienceGain);

      source.start();
      lfo.start();

      this.breezeSource = source;
      this.breezeFilter = filter;
      this.breezeGain = gain;
      this.breezeLfo = lfo;
      this.breezeLfoGain = lfoGain;
    } catch {
      // Ignore
    }
  }

  private initHearthBed(ctx: AudioContext): void {
    if (!this.noiseBuffer || !this.ambienceGain) return;
    try {
      const source = ctx.createBufferSource();
      source.buffer = this.noiseBuffer;
      source.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 230;
      filter.Q.value = 0.7;

      const gain = ctx.createGain();
      gain.gain.value = 0.0001;

      source.connect(filter);
      filter.connect(gain);
      gain.connect(this.ambienceGain);

      source.start(0, 0.5);

      this.hearthSource = source;
      this.hearthFilter = filter;
      this.hearthGain = gain;
    } catch {
      // Ignore
    }
  }

  private initOceanSurfBed(ctx: AudioContext): void {
    if (!this.noiseBuffer || !this.ambienceGain) return;
    try {
      const source = ctx.createBufferSource();
      source.buffer = this.noiseBuffer;
      source.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 380;
      filter.Q.value = 0.85;

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.14; // Slow rolling surf wave swell

      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 180;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      const gain = ctx.createGain();
      gain.gain.value = 0.0001;

      source.connect(filter);
      filter.connect(gain);
      gain.connect(this.ambienceGain);

      source.start(0, 1.1);
      lfo.start();

      this.oceanSource = source;
      this.oceanFilter = filter;
      this.oceanGain = gain;
      this.oceanLfo = lfo;
      this.oceanLfoGain = lfoGain;
    } catch {
      // Ignore
    }
  }

  private initSeaFogDrone(ctx: AudioContext): void {
    if (!this.ambienceGain) return;
    try {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = 73.42; // Low D2 misty sea-fog hum

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 190;
      filter.Q.value = 1.2;

      const gain = ctx.createGain();
      gain.gain.value = 0.0001;

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.ambienceGain);
      osc.start();

      this.fogDroneOsc = osc;
      this.fogDroneFilter = filter;
      this.fogDroneGain = gain;
    } catch {
      // Ignore
    }
  }

  private syncGains(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.musicGain) {
      this.musicGain.gain.cancelScheduledValues(now);
      this.musicGain.gain.setTargetAtTime(this.effectiveMusicGain(), now, 0.05);
    }
    if (this.sfxGain) {
      this.sfxGain.gain.cancelScheduledValues(now);
      this.sfxGain.gain.setTargetAtTime(this.effectiveSfxGain(), now, 0.04);
    }
    if (this.ambienceGain) {
      this.ambienceGain.gain.cancelScheduledValues(now);
      this.ambienceGain.gain.setTargetAtTime(this.effectiveAmbienceGain(), now, 0.06);
    }
  }

  public updateAmbience(
    snapshot: WorldSnapshot,
    dtSeconds: number,
    cameraX: number,
    cameraY: number,
  ): void {
    if (this.disposed) return;
    const dt = clampNum(Number.isFinite(dtSeconds) ? dtSeconds : 0, 0, 0.25);
    this.syntheticClock += dt;

    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const phase = snapshot.phase;

    if (this.currentPhase !== phase) {
      this.currentPhase = phase;
      this.stepTimer = 0.35;
      if (phase === 'night') {
        this.nightStep = 0;
        this.owlTimer = 7.5 + this.nextJitter() * 5.0;
      } else if (phase === 'day' || phase === 'dusk') {
        this.dayStep = 0;
      } else {
        this.dawnStep = 0;
      }

      if (this.breezeGain && this.breezeFilter) {
        const targetBreeze = phase === 'day' ? 0.045 : phase === 'dusk' ? 0.036 : phase === 'night' ? 0.028 : 0.024;
        const targetFreq = phase === 'day' ? 480 : phase === 'night' ? 320 : 540;
        this.breezeGain.gain.setTargetAtTime(this.prefs.ambienceMuted ? 0.0001 : targetBreeze, now, 0.6);
        this.breezeFilter.frequency.setTargetAtTime(targetFreq, now, 0.8);
      }
      if (this.musicFilter) {
        const cutoff = phase === 'day' ? 3250 : phase === 'night' ? 3900 : phase === 'dusk' ? 3050 : 2850;
        this.musicFilter.frequency.setTargetAtTime(cutoff, now, 0.5);
      }
    }

    // 1. Hearth fireplace warmth bed modulated by Cabin warmth & camera proximity
    const distToCabin = Math.hypot(cameraX - snapshot.cabinCenterX, cameraY - snapshot.cabinCenterY);
    const warmthNorm = clampNum(snapshot.cabinWarmth / 100, 0.12, 1);
    const hearthProx = clampNum(1 - distToCabin / 14, 0.06, 1);
    const hearthPresence = warmthNorm * hearthProx;

    if (this.hearthGain && this.hearthFilter) {
      const bedLevel = this.prefs.ambienceMuted
        ? 0.0001
        : 0.006 + hearthPresence * (phase === 'night' ? 0.045 : 0.034);
      this.hearthGain.gain.setTargetAtTime(bedLevel, now, 0.35);
      this.hearthFilter.frequency.setTargetAtTime(170 + warmthNorm * 130, now, 0.4);
    }

    // 2. Ocean surf proximity bed (sampled via grid.coastalDist at camera!)
    const grid = snapshot.grid;
    const camTx = clampNum(Math.floor(cameraX), 0, grid.width - 1);
    const camTy = clampNum(Math.floor(cameraY), 0, grid.height - 1);
    const camIdx = camTy * grid.width + camTx;
    const coastalDist = grid.coastalDist[camIdx] ?? 12;
    const oceanProx = clampNum(1 - coastalDist / 14, 0.05, 1);
    const squallBoost = snapshot.moonModifier === 'sea_squall' ? 1.45 : 1.0;

    if (this.oceanGain && this.oceanFilter) {
      const surfLevel = this.prefs.ambienceMuted ? 0.0001 : 0.008 + oceanProx * 0.052 * squallBoost;
      this.oceanGain.gain.setTargetAtTime(surfLevel, now, 0.45);
      this.oceanFilter.frequency.setTargetAtTime(260 + oceanProx * 260, now, 0.5);
    }

    // 3. Sea-Fog eerie dusk/night drone
    const localSeaFog = grid.seaFogCurr[camIdx] ?? 0;
    const quietNight =
      snapshot.moonModifier === 'peaceful_autumn' || snapshot.moonModifier === 'all_hallows';
    if (this.fogDroneGain) {
      const fogDroneLevel =
        this.prefs.ambienceMuted || quietNight || (phase !== 'dusk' && phase !== 'night')
          ? 0.0001
          : 0.006 + Math.max(localSeaFog, phase === 'night' ? 0.35 : 0.15) * 0.028;
      this.fogDroneGain.gain.setTargetAtTime(fogDroneLevel, now, 0.65);
    }

    // 4. Organic hearth crackle pops when near warm cabin
    if (!this.prefs.ambienceMuted && this.prefs.ambienceVolume > 0.01) {
      this.crackleTimer -= dt;
      if (this.crackleTimer <= 0) {
        this.crackleTimer =
          snapshot.cabinWarmth >= 70
            ? 0.24 + this.nextJitter() * 0.48
            : 0.55 + this.nextJitter() * 0.85;
        if (hearthPresence > 0.2) {
          this.playHearthCracklePop(now + 0.01, hearthPresence);
        }
      }
    }

    // 5. Adaptive music sequencer (Kalimba Day / 3/4 Night Waltz / Dawn Arpeggio)
    if (this.prefs.musicMuted || this.prefs.musicVolume <= 0.01 || !this.musicGain) return;

    this.stepTimer -= dt;
    if (this.stepTimer <= 0) {
      if (phase === 'day' || phase === 'dusk') {
        this.playDayMusicStep(now + 0.02);
        this.stepTimer = phase === 'dusk' ? 0.6 : 0.54;
      } else if (phase === 'night') {
        this.playNightWaltzStep(now + 0.02);
        this.stepTimer = 0.34;
      } else {
        this.playDawnShimmerStep(now + 0.02);
        this.stepTimer = 1.05;
      }
    }

    if (phase === 'night') {
      this.owlTimer -= dt;
      if (this.owlTimer <= 0) {
        this.playOwlHoot(now + 0.05);
        this.owlTimer = 12 + this.nextJitter() * 9;
      }
    }
  }

  public playUiClick(): void {
    if (this.disposed || this.prefs.sfxMuted || this.prefs.sfxVolume <= 0.005) return;
    const now = this.ctx ? this.ctx.currentTime : this.syntheticClock;
    if (!this.allowThrottle('ui_click', now, 0.035)) return;
    this.recordCue('ui_click', 0);

    if (!this.ctx || !this.sfxGain || this.ctx.state !== 'running') return;
    this.playTone(520, 340, now, 0.045, 0.11, 'triangle', 0);
    this.playTone(980, 740, now, 0.025, 0.04, 'sine', 0);
  }

  public playHoverTick(): void {
    if (this.disposed || this.prefs.sfxMuted || this.prefs.sfxVolume <= 0.005) return;
    const now = this.ctx ? this.ctx.currentTime : this.syntheticClock;
    if (!this.allowThrottle('ui_hover', now, 0.065)) return;
    this.recordCue('ui_hover', 0);

    if (!this.ctx || !this.sfxGain || this.ctx.state !== 'running') return;
    this.playTone(760, 520, now, 0.018, 0.032, 'triangle', 0);
  }

  /**
   * Consumes strongly typed SimEvent batches with spatial stereo panning and rate throttling.
   * Zero localized UI string parsing — fixes Rev 2.0's '2x' and 'Try' bugs permanently!
   */
  public consumeEvents(
    events: readonly SimEvent[],
    listenerX: number,
    halfViewCols: number,
  ): void {
    if (this.disposed || this.prefs.sfxMuted || this.prefs.sfxVolume <= 0.005) return;

    const now = this.ctx ? this.ctx.currentTime : this.syntheticClock;
    const span = Math.max(3, Number.isFinite(halfViewCols) ? halfViewCols : 8);
    let playedThisBatch = 0;

    for (const ev of events) {
      if (ev.type === 'notice:feedback') continue;
      if (playedThisBatch >= 12) break;

      const throttleKey = this.getThrottleKey(ev);
      const minGap = this.getThrottleGap(ev.type);
      if (!this.allowThrottle(throttleKey, now, minGap)) continue;

      const eventX = this.extractEventWorldX(ev);
      const pan =
        eventX !== null && Number.isFinite(listenerX)
          ? clampNum((eventX - listenerX) / span, -0.75, 0.75)
          : 0;

      const offset = playedThisBatch * 0.004;
      this.dispatchEventCue(ev, now + offset, pan);
      playedThisBatch += 1;
    }
  }

  private extractEventWorldX(ev: SimEvent): number | null {
    const p = ev.payload as Record<string, unknown>;
    if (typeof p.wx === 'number') return p.wx;
    if (typeof p.tx === 'number') return p.tx + 0.5;
    if (typeof p.originX === 'number') return p.originX;
    if (typeof p.avgThreatX === 'number') return p.avgThreatX;
    return null;
  }

  private getThrottleKey(ev: SimEvent): string {
    if (ev.type === 'combat:towerFired') {
      const p = ev.payload as { defId: BuildingId };
      return `tower_fire:${p.defId}`;
    }
    if (ev.type === 'pet:petted') {
      const p = ev.payload as { petId: PetId };
      return `pet:${p.petId}`;
    }
    return ev.type;
  }

  private getThrottleGap(type: SimEventType): number {
    switch (type) {
      case 'combat:towerFired':
        return 0.055;
      case 'combat:enemyHit':
        return 0.05;
      case 'combat:enemyDied':
        return 0.065;
      case 'building:damaged':
        return 0.09;
      case 'drop:collected':
        return 0.048;
      case 'combat:snarePulse':
      case 'combat:saltBellPulse':
      case 'combat:sparkCast':
        return 0.075;
      case 'fog:reclaimed':
        return 0.45;
      case 'villager:socialized':
        return 0.35;
      case 'onboarding:advanced':
        return 0.2;
      default:
        return 0.025;
    }
  }

  private allowThrottle(key: string, now: number, minGap: number): boolean {
    const prev = this.lastPlayedAt.get(key) ?? -10;
    if (now - prev < minGap) return false;
    this.lastPlayedAt.set(key, now);
    return true;
  }

  private dispatchEventCue(ev: SimEvent, t: number, pan: number): void {
    const canPlayWebAudio = Boolean(this.ctx && this.sfxGain && this.ctx.state === 'running');

    switch (ev.type) {
      case 'tile:changed': {
        const p = ev.payload as { reason: 'till' | 'water' | 'path' | 'obstacle' | 'building' };
        if (p.reason === 'till') {
          this.recordCue('tile:till', pan);
          if (canPlayWebAudio) {
            this.playTone(142, 62, t, 0.095, 0.22, 'sine', pan);
            this.playNoiseBurst(t + 0.01, 0.09, 600, 'lowpass', 0.15, pan);
          }
        } else if (p.reason === 'path') {
          this.recordCue('tile:path', pan);
          if (canPlayWebAudio) {
            this.playTone(340, 220, t, 0.055, 0.15, 'triangle', pan);
            this.playNoiseBurst(t, 0.045, 1100, 'bandpass', 0.09, pan);
          }
        }
        break;
      }

      case 'obstacle:hit': {
        const p = ev.payload as { kind: ObstacleKind; cleared: boolean };
        this.recordCue(`obstacle:${p.kind}`, pan, p.cleared ? 'cleared' : 'hit');
        if (!canPlayWebAudio) break;
        if (p.kind === 'stone_boulder' || p.kind === 'witchstone_vein') {
          this.playTone(1520, 1340, t, 0.09, 0.13, 'sine', pan);
          this.playTone(p.kind === 'witchstone_vein' ? 2480 : 2100, 1850, t, 0.08, 0.09, 'triangle', pan);
          this.playTone(165, 72, t, 0.07, 0.18, 'triangle', pan);
          if (p.cleared) {
            this.playNoiseBurst(t + 0.05, 0.12, 520, 'lowpass', 0.14, pan);
            this.playTone(1046, 1318, t + 0.08, 0.14, 0.1, 'sine', pan);
          }
        } else if (p.kind === 'bramble_patch') {
          this.playNoiseBurst(t, 0.11, 2200, 'bandpass', 0.14, pan);
          this.playTone(620, 240, t + 0.015, 0.055, 0.13, 'triangle', pan);
          if (p.cleared) this.playTone(880, 1174, t + 0.07, 0.1, 0.08, 'sine', pan);
        } else {
          // pine_tree, autumn_maple, driftwood_pile
          this.playTone(230, 88, t, 0.08, 0.24, 'triangle', pan);
          this.playNoiseBurst(t, 0.055, 950, 'bandpass', 0.14, pan);
          if (p.cleared) {
            this.playTone(360, 260, t + 0.06, 0.07, 0.16, 'triangle', pan);
            this.playTone(720, 960, t + 0.09, 0.11, 0.09, 'sine', pan);
          }
        }
        break;
      }

      case 'crop:planted':
        this.recordCue('crop:planted', pan);
        if (canPlayWebAudio) {
          this.playTone(320, 610, t, 0.08, 0.16, 'sine', pan);
          this.playTone(660, 780, t + 0.05, 0.06, 0.09, 'triangle', pan);
        }
        break;

      case 'crop:watered':
        this.recordCue('crop:watered', pan);
        if (canPlayWebAudio) {
          this.playNoiseBurst(t, 0.13, 1900, 'bandpass', 0.11, pan);
          this.playTone(540, 920, t + 0.015, 0.07, 0.13, 'sine', pan);
          this.playTone(720, 1180, t + 0.075, 0.085, 0.11, 'sine', pan);
        }
        break;

      // REV 3.0 FIX: Strictly uses typed payload.doubled (eliminates Rev 2.0 '2x' string bug!)
      case 'crop:harvested': {
        const p = ev.payload as { doubled: boolean };
        this.recordCue(p.doubled ? 'crop:harvested:doubled' : 'crop:harvested', pan);
        if (!canPlayWebAudio) break;
        this.playTone(698.46, 698.46, t, 0.16, 0.15, 'sine', pan);
        this.playTone(880, 880, t + 0.055, 0.18, 0.15, 'sine', pan);
        this.playTone(1046.5, 1046.5, t + 0.11, 0.24, 0.16, 'triangle', pan);
        if (p.doubled) {
          // Crisp 4th harmonic celebratory bonus chime!
          this.playTone(1396.91, 1396.91, t + 0.165, 0.32, 0.17, 'sine', pan);
        }
        break;
      }

      case 'building:placed':
        this.recordCue('building:placed', pan);
        if (canPlayWebAudio) {
          this.playTone(180, 92, t, 0.09, 0.22, 'triangle', pan);
          this.playTone(261.6, 261.6, t + 0.03, 0.14, 0.12, 'triangle', pan);
          this.playTone(392, 392, t + 0.07, 0.16, 0.12, 'sine', pan);
          this.playTone(523.25, 523.25, t + 0.11, 0.22, 0.14, 'sine', pan);
        }
        break;

      case 'building:upgraded':
        this.recordCue('building:upgraded', pan);
        if (canPlayWebAudio) {
          const notes = [587.33, 739.99, 880, 1174.66];
          notes.forEach((f, idx) => {
            this.playTone(f, f, t + idx * 0.055, 0.22, 0.13, idx % 2 === 0 ? 'sine' : 'triangle', pan);
          });
        }
        break;

      case 'building:damaged': {
        const p = ev.payload as { defId: BuildingId; ruined: boolean };
        this.recordCue(p.defId === 'cabin_hearth' ? 'cabin:hit' : 'building:damaged', pan);
        if (!canPlayWebAudio) break;
        if (p.defId === 'cabin_hearth') {
          this.playTone(132, 54, t, 0.16, 0.24, 'triangle', pan);
          this.playTone(196, 110, t + 0.02, 0.14, 0.12, 'sine', pan);
        } else {
          this.playTone(280, 130, t, 0.075, 0.15, 'triangle', pan);
          this.playNoiseBurst(t, p.ruined ? 0.16 : 0.05, 760, 'bandpass', p.ruined ? 0.14 : 0.08, pan);
        }
        break;
      }

      case 'building:repaired':
        this.recordCue('building:repaired', pan);
        if (canPlayWebAudio) {
          this.playTone(260, 140, t, 0.07, 0.2, 'triangle', pan);
          this.playTone(280, 150, t + 0.09, 0.07, 0.2, 'triangle', pan);
          this.playTone(523.25, 587.33, t + 0.16, 0.22, 0.12, 'sine', pan);
        }
        break;

      case 'building:salvaged':
        this.recordCue('building:salvaged', pan);
        if (canPlayWebAudio) {
          this.playTone(460, 290, t, 0.09, 0.16, 'triangle', pan);
          this.playTone(310, 210, t + 0.07, 0.1, 0.14, 'triangle', pan);
          this.playTone(980, 1120, t + 0.12, 0.12, 0.08, 'sine', pan);
        }
        break;

      case 'cabin:stoked':
        this.recordCue('cabin:stoked', pan);
        if (canPlayWebAudio) {
          this.playNoiseBurst(t, 0.34, 420, 'lowpass', 0.2, pan);
          this.playNoiseBurst(t + 0.04, 0.18, 1200, 'bandpass', 0.1, pan);
          this.playTone(293.66, 329.63, t + 0.03, 0.28, 0.13, 'sine', pan);
          this.playTone(440, 440, t + 0.09, 0.32, 0.11, 'triangle', pan);
        }
        break;

      case 'cabin:upgraded':
        this.recordCue('cabin:upgraded', pan);
        if (canPlayWebAudio) {
          const fanfare = [293.66, 369.99, 440, 554.37, 587.33, 880];
          fanfare.forEach((f, idx) => {
            this.playTone(f, f, t + idx * 0.075, 0.42, 0.14, idx < 3 ? 'triangle' : 'sine', pan);
          });
        }
        break;

      case 'recipe:crafted':
        this.recordCue('recipe:crafted', pan);
        if (canPlayWebAudio) {
          this.playTone(270, 460, t, 0.075, 0.14, 'sine', pan);
          this.playTone(340, 560, t + 0.085, 0.075, 0.14, 'sine', pan);
          this.playTone(420, 720, t + 0.17, 0.085, 0.14, 'sine', pan);
          this.playTone(880, 1046.5, t + 0.25, 0.28, 0.13, 'triangle', pan);
        }
        break;

      case 'fog:reclaimed':
        this.recordCue('fog:reclaimed', pan);
        if (canPlayWebAudio) {
          // Sparkling golden fog pushback shimmer
          this.playTone(880, 1046.5, t, 0.2, 0.09, 'sine', pan);
          this.playTone(1174.66, 1318.51, t + 0.06, 0.24, 0.08, 'sine', pan);
          this.playTone(1567.98, 1760, t + 0.12, 0.28, 0.07, 'triangle', pan);
        }
        break;

      case 'shrine:discovered':
        this.recordCue('shrine:discovered', pan);
        if (canPlayWebAudio) {
          this.playTone(587.33, 587.33, t, 0.35, 0.09, 'sine', pan);
          this.playTone(880, 880, t + 0.12, 0.45, 0.09, 'triangle', pan);
        }
        break;

      case 'shrine:cleansed':
        this.recordCue('shrine:cleansed', pan);
        if (canPlayWebAudio) {
          // Enchanted woodland harp & bell restoration fanfare
          const chord = [293.66, 369.99, 440, 554.37, 659.25, 880, 1174.66];
          chord.forEach((f, idx) => {
            this.playTone(
              f,
              f * 1.003,
              t + idx * 0.06,
              0.55,
              idx === chord.length - 1 ? 0.15 : 0.12,
              idx < 2 ? 'triangle' : 'sine',
              pan,
            );
          });
          this.playNoiseBurst(t + 0.1, 0.24, 2400, 'bandpass', 0.06, pan);
        }
        break;

      case 'shrine:blessing':
        this.recordCue('shrine:blessing', pan);
        if (canPlayWebAudio) {
          this.playTone(587.33, 880, t, 0.12, 0.13, 'sine', pan);
          this.playTone(880, 1174.66, t + 0.06, 0.18, 0.13, 'sine', pan);
          this.playTone(1318.5, 1318.5, t + 0.13, 0.26, 0.11, 'triangle', pan);
        }
        break;

      case 'lighthouse:lit':
        this.recordCue('lighthouse:lit', 0);
        if (canPlayWebAudio) {
          // Grand Harbor Lighthouse sunrise brass & harp fanfare!
          this.scheduleFogHorn(t, 0, 146.83, 1.15);
          const sunrise = [293.66, 369.99, 440, 587.33, 739.99, 880, 1174.66, 1479.98];
          sunrise.forEach((f, idx) => {
            this.playTone(f, f * 1.004, t + 0.14 + idx * 0.08, 0.85, 0.14, idx < 4 ? 'triangle' : 'sine', 0);
          });
        }
        break;

      case 'tier:advanced':
      case 'festival:lanternNight':
        this.recordCue(ev.type, 0);
        if (canPlayWebAudio) {
          const notes = [440, 554.37, 659.25, 880, 1108.73];
          notes.forEach((f, idx) => {
            this.playTone(f, f, t + idx * 0.07, 0.44, 0.12, 'sine', (idx - 2) * 0.2);
          });
        }
        break;

      case 'villager:joined':
      case 'villager:visitorArrived':
        this.recordCue(ev.type, pan);
        if (canPlayWebAudio) {
          // Cozy harbor ferry bell welcome
          this.playTone(659.25, 659.25, t, 0.3, 0.12, 'sine', pan);
          this.playTone(987.77, 987.77, t + 0.1, 0.42, 0.12, 'triangle', pan);
        }
        break;

      case 'villager:chatted':
      case 'villager:gifted':
      case 'villager:socialized': {
        const p = ev.payload as { heartUp?: boolean; favorite?: boolean; newTier?: string };
        const warmChime = Boolean(p.heartUp || p.favorite || p.newTier);
        this.recordCue(ev.type, pan, warmChime ? 'heart_up' : 'chatter');
        if (!canPlayWebAudio) break;
        // Friendly storybook chatter woodwind blips
        this.playTone(460, 580, t, 0.055, 0.09, 'sine', pan);
        this.playTone(540, 680, t + 0.065, 0.065, 0.09, 'triangle', pan);
        if (warmChime) {
          this.playTone(880, 880, t + 0.12, 0.22, 0.12, 'sine', pan);
          this.playTone(1174.66, 1174.66, t + 0.18, 0.28, 0.12, 'sine', pan);
        }
        break;
      }

      case 'villager:spooked':
        this.recordCue('villager:spooked', pan);
        if (canPlayWebAudio) {
          this.playTone(580, 390, t, 0.1, 0.11, 'triangle', pan);
          this.playTone(420, 310, t + 0.07, 0.12, 0.09, 'sine', pan);
        }
        break;

      case 'villager:favorCompleted':
        this.recordCue('villager:favorCompleted', pan);
        if (canPlayWebAudio) {
          [587.33, 739.99, 880, 1174.66].forEach((f, idx) => {
            this.playTone(f, f, t + idx * 0.06, 0.28, 0.12, 'sine', pan);
          });
        }
        break;

      case 'pet:petted':
      case 'pet:adopted':
      case 'pet:alert': {
        const p = ev.payload as { petId: PetId; firstToday?: boolean };
        const isAlert = ev.type === 'pet:alert';
        this.recordCue(`pet:${p.petId}`, pan, ev.type);
        if (!canPlayWebAudio) break;
        this.playPetVoice(p.petId, t, pan, Boolean(p.firstToday || ev.type === 'pet:adopted'), isAlert);
        break;
      }

      case 'combat:towerFired': {
        const p = ev.payload as { defId: BuildingId };
        this.recordCue(`tower:${p.defId}`, pan);
        if (!canPlayWebAudio) break;
        this.playTowerFire(p.defId, t, pan);
        break;
      }

      case 'combat:saltBellPulse':
        this.recordCue('combat:saltBellPulse', pan);
        if (canPlayWebAudio) {
          this.playTone(784, 782, t, 0.52, 0.16, 'sine', pan);
          this.playTone(1568, 1564, t, 0.34, 0.075, 'sine', pan);
          this.playTone(2180, 2140, t, 0.18, 0.045, 'triangle', pan);
        }
        break;

      case 'combat:snarePulse':
        this.recordCue('combat:snarePulse', pan);
        if (canPlayWebAudio) {
          this.playTone(210, 105, t, 0.14, 0.16, 'triangle', pan);
          this.playNoiseBurst(t, 0.13, 1500, 'bandpass', 0.12, pan);
        }
        break;

      case 'combat:sparkCast':
        this.recordCue('combat:sparkCast', pan);
        if (canPlayWebAudio) {
          this.playTone(740, 1480, t, 0.1, 0.14, 'sine', pan);
          this.playTone(1108, 1760, t + 0.03, 0.11, 0.09, 'triangle', pan);
        }
        break;

      case 'combat:enemyHit': {
        const p = ev.payload as { enemyDefId: string; crit: boolean };
        this.recordCue('combat:enemyHit', pan);
        if (!canPlayWebAudio) break;
        const airy = p.enemyDefId === 'fog_wisp' || p.enemyDefId === 'bog_wraith' || p.enemyDefId === 'dread_lantern';
        this.playTone(airy ? 360 : 230, airy ? 190 : 105, t, 0.055, p.crit ? 0.14 : 0.1, 'triangle', pan);
        break;
      }

      case 'combat:enemyDied': {
        const p = ev.payload as { isBoss: boolean };
        this.recordCue(p.isBoss ? 'combat:bossDied' : 'combat:enemyDied', pan);
        if (!canPlayWebAudio) break;
        if (p.isBoss) {
          this.playTone(220, 110, t, 0.55, 0.22, 'triangle', pan);
          const victory = [587.33, 739.99, 880, 1174.66, 1479.98];
          victory.forEach((f, idx) => {
            this.playTone(f, f, t + 0.12 + idx * 0.07, 0.45, 0.14, 'sine', pan * 0.5);
          });
        } else {
          this.playTone(460, 185, t, 0.12, 0.12, 'sine', pan);
          this.playNoiseBurst(t + 0.02, 0.08, 1400, 'bandpass', 0.07, pan);
          this.playTone(880, 1046, t + 0.05, 0.1, 0.07, 'sine', pan);
        }
        break;
      }

      case 'combat:bossSpawned':
        this.recordCue('combat:bossSpawned', pan);
        if (canPlayWebAudio) {
          this.playBossHorn(t, pan);
        }
        break;

      case 'drop:collected': {
        const p = ev.payload as { witchstone: number };
        this.recordCue('drop:collected', pan, p.witchstone > 0 ? 'witchstone' : 'embers');
        if (!canPlayWebAudio) break;
        if (t - this.lastDropAt < 0.7) {
          this.dropComboIndex = Math.min(DROP_CHIME_NOTES.length - 1, this.dropComboIndex + 1);
        } else {
          this.dropComboIndex = 0;
        }
        this.lastDropAt = t;
        const freq = midiToFreq(DROP_CHIME_NOTES[this.dropComboIndex]);
        this.playTone(freq, freq * 1.02, t, 0.16, 0.13, 'sine', pan);
        this.playTone(freq * 1.5, freq * 1.5, t + 0.03, 0.12, 0.055, 'sine', pan);
        if (p.witchstone > 0) {
          this.playTone(freq * 2, freq * 2.02, t + 0.06, 0.25, 0.09, 'triangle', pan);
        }
        break;
      }

      case 'phase:changed': {
        const p = ev.payload as { phase: Phase };
        this.recordCue(`phase:${p.phase}`, 0);
        if (!canPlayWebAudio) break;
        if (p.phase === 'dusk') {
          // Lantern Bell sunset wind-chime triad
          this.playTone(698.46, 696, t, 0.42, 0.09, 'sine', -0.2);
          this.playTone(880, 878, t + 0.14, 0.46, 0.09, 'sine', 0.2);
          this.playTone(1046.5, 1044, t + 0.28, 0.56, 0.095, 'triangle', 0);
        } else if (p.phase === 'night') {
          // Deep Lantern Bell toll + Sea-Fog coastal horn
          this.playTone(220, 219, t, 1.1, 0.2, 'sine', 0);
          this.playTone(440, 439, t, 0.85, 0.11, 'sine', 0);
          this.playTone(659.25, 657, t, 0.65, 0.07, 'triangle', 0);
          this.scheduleFogHorn(t + 0.28, pan, 146.83, 0.64);
        }
        break;
      }

      // REV 3.0 FIX: Strictly uses typed payload.survived (eliminates Rev 2.0 'Try' string bug!)
      case 'dawn:resolved': {
        const p = ev.payload as { survived: boolean };
        this.recordCue(p.survived ? 'dawn:survived' : 'dawn:recovery', 0);
        if (!canPlayWebAudio) break;
        const notes = p.survived
          ? [349.23, 440, 523.25, 659.25, 783.99, 1046.5] // Triumphant Fmaj7 sunrise arpeggio
          : [349.23, 415.3, 523.25, 659.25]; // Gentle warm minor recovery cadence
        notes.forEach((f, idx) => {
          this.playTone(f, f, t + idx * 0.075, 0.48, 0.13, idx % 2 === 0 ? 'sine' : 'triangle', 0);
        });
        break;
      }

      case 'onboarding:advanced':
        this.recordCue('onboarding:advanced', 0);
        if (canPlayWebAudio) {
          this.playTone(659.25, 659.25, t, 0.16, 0.1, 'sine', 0);
          this.playTone(880, 880, t + 0.075, 0.26, 0.11, 'triangle', 0);
        }
        break;
    }
  }

  private playPetVoice(
    petId: PetId,
    t: number,
    pan: number,
    withBonus: boolean,
    isAlert: boolean,
  ): void {
    switch (petId) {
      case 'bramble_cat':
        this.playCatPurrAndChirp(t, withBonus, pan);
        break;

      case 'wisp_pup':
        // Spectral playful bark/yip with airy shimmer
        this.playTone(isAlert ? 640 : 480, isAlert ? 920 : 680, t, 0.08, 0.13, 'triangle', pan);
        this.playTone(isAlert ? 720 : 520, isAlert ? 1040 : 740, t + 0.11, 0.09, 0.13, 'triangle', pan);
        this.playTone(1318.5, 1567.98, t + 0.08, 0.22, 0.06, 'sine', pan);
        break;

      case 'poe_raven':
        // Woody double raven caw
        this.playTone(410, 290, t, 0.11, 0.13, 'sawtooth', pan);
        this.playNoiseBurst(t, 0.09, 1300, 'bandpass', 0.08, pan);
        this.playTone(390, 260, t + 0.14, 0.11, 0.11, 'sawtooth', pan);
        break;

      case 'pip_toad':
        // Warm resonant marsh toad ribbit
        this.playTone(165, 310, t, 0.09, 0.16, 'triangle', pan);
        this.playTone(195, 360, t + 0.12, 0.11, 0.15, 'sine', pan);
        break;

      case 'ember_fox':
        // Bright chirpy fox yip + cozy spark crackle
        this.playTone(620, 1080, t, 0.09, 0.12, 'sine', pan);
        this.playTone(880, 620, t + 0.09, 0.08, 0.09, 'triangle', pan);
        this.playNoiseBurst(t + 0.04, 0.06, 2200, 'bandpass', 0.05, pan);
        break;

      case 'pipistrelle_bat':
        // Twinkling high velvet moon-bat squeak triad
        this.playTone(1480, 1980, t, 0.045, 0.08, 'sine', pan);
        this.playTone(1760, 2340, t + 0.055, 0.045, 0.08, 'sine', pan);
        this.playTone(1975, 1660, t + 0.11, 0.07, 0.07, 'sine', pan);
        break;
    }

    if (withBonus && petId !== 'bramble_cat') {
      this.playTone(880, 880, t + 0.18, 0.16, 0.09, 'sine', pan);
      this.playTone(1174.66, 1174.66, t + 0.24, 0.2, 0.1, 'sine', pan);
    }
  }

  private playTowerFire(defId: BuildingId, t: number, pan: number): void {
    if (defId === 'jack_o_cannon') {
      this.playTone(175, 56, t, 0.15, 0.22, 'sine', pan);
      this.playNoiseBurst(t, 0.12, 460, 'lowpass', 0.14, pan);
    } else if (defId === 'lantern_spire') {
      this.playTone(860, 1340, t, 0.09, 0.11, 'sine', pan);
      this.playTone(1290, 960, t + 0.03, 0.11, 0.07, 'triangle', pan);
    } else {
      this.playTone(580, 920, t, 0.06, 0.1, 'sine', pan);
      this.playNoiseBurst(t, 0.035, 1600, 'bandpass', 0.04, pan);
    }
  }

  private playCatPurrAndChirp(t: number, withBonus: boolean, pan: number): void {
    if (!this.ctx) return;
    const dest = this.getSfxDestination(pan);
    if (!dest) return;
    const ctx = this.ctx;

    const purr = ctx.createOscillator();
    purr.type = 'triangle';
    purr.frequency.setValueAtTime(118, t);

    const mod = ctx.createOscillator();
    mod.type = 'sine';
    mod.frequency.setValueAtTime(26, t);

    const modDepth = ctx.createGain();
    modDepth.gain.value = 0.045;

    const purrGain = ctx.createGain();
    purrGain.gain.setValueAtTime(0.0001, t);
    purrGain.gain.linearRampToValueAtTime(0.09, t + 0.06);
    purrGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);

    const purrFilter = ctx.createBiquadFilter();
    purrFilter.type = 'lowpass';
    purrFilter.frequency.value = 340;

    mod.connect(modDepth);
    modDepth.connect(purrGain.gain);
    purr.connect(purrFilter);
    purrFilter.connect(purrGain);
    purrGain.connect(dest);

    purr.start(t);
    mod.start(t);
    purr.stop(t + 0.42);
    mod.stop(t + 0.42);

    this.playTone(430, 710, t + 0.02, 0.11, 0.12, 'sine', pan);
    this.playTone(710, 590, t + 0.12, 0.07, 0.08, 'sine', pan);

    if (withBonus) {
      this.playTone(880, 880, t + 0.16, 0.18, 0.1, 'sine', pan);
      this.playTone(1174.66, 1174.66, t + 0.22, 0.22, 0.11, 'sine', pan);
    }
  }

  private scheduleFogHorn(t: number, pan: number, baseFreq = 146.83, dur = 0.64): void {
    if (!this.ctx) return;
    const dest = this.getSfxDestination(pan);
    if (!dest) return;
    const ctx = this.ctx;
    const freqs = [baseFreq, baseFreq * 1.5];

    for (const freq of freqs) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.linearRampToValueAtTime(freq * 0.985, t + dur * 0.92);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(340, t);
      filter.frequency.linearRampToValueAtTime(640, t + dur * 0.28);
      filter.frequency.exponentialRampToValueAtTime(240, t + dur * 0.92);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(0.072, t + dur * 0.16);
      env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

      osc.connect(filter);
      filter.connect(env);
      env.connect(dest);

      osc.start(t);
      osc.stop(t + dur + 0.04);
    }
  }

  private playBossHorn(t: number, pan: number): void {
    if (!this.ctx) return;
    const dest = this.getSfxDestination(pan);
    if (!dest) return;
    const ctx = this.ctx;
    const freqs = [73.42, 110, 146.83];

    for (const freq of freqs) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.linearRampToValueAtTime(freq * 0.97, t + 0.95);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(220, t);
      filter.frequency.linearRampToValueAtTime(620, t + 0.32);
      filter.frequency.exponentialRampToValueAtTime(180, t + 0.95);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(0.095, t + 0.16);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.96);

      osc.connect(filter);
      filter.connect(env);
      env.connect(dest);

      osc.start(t);
      osc.stop(t + 1.0);
    }

    this.playTone(880, 830.6, t + 0.15, 0.6, 0.07, 'sine', pan);
  }

  private playHearthCracklePop(time: number, presence: number): void {
    if (!this.ctx || !this.ambienceGain || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1750 + this.nextJitter() * 1900;
    filter.Q.value = 2.6;

    const dur = 0.014 + this.nextJitter() * 0.022;
    const vol = (0.018 + this.nextJitter() * 0.024) * presence;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(vol, time + 0.0025);
    env.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.ambienceGain);

    src.start(time, this.nextJitter() * 1.4);
    src.stop(time + dur + 0.01);
  }

  private playDayMusicStep(time: number): void {
    const phrase = DAY_MELODY_PHRASES[this.dayPhraseIndex % DAY_MELODY_PHRASES.length];
    const step = this.dayStep % phrase.length;
    const note = phrase[step];

    if (step % 4 === 0) {
      const barIdx = Math.floor(step / 4) % DAY_BASS_ROOTS.length;
      this.playKalimbaVoice(midiToFreq(DAY_BASS_ROOTS[barIdx]), time, 0.065, 0.95, true);
    }
    if (note !== null) {
      this.playKalimbaVoice(midiToFreq(note), time, 0.075, 0.72, false);
      if (step === 0 || step === 8) {
        this.playKalimbaVoice(midiToFreq(note - 5), time + 0.03, 0.032, 0.65, false);
      }
    }

    this.dayStep += 1;
    if (this.dayStep >= phrase.length) {
      this.dayStep = 0;
      this.dayPhraseIndex = (this.dayPhraseIndex + 1) % DAY_MELODY_PHRASES.length;
    }
  }

  private playNightWaltzStep(time: number): void {
    const step = this.nightStep % 12;
    const bar = Math.floor(step / 3);
    const beatInBar = step % 3;

    const bassMidi = NIGHT_WALTZ_BASS[step];
    if (bassMidi !== null) {
      this.playPizzicatoVoice(midiToFreq(bassMidi), time, 0.085, 0.34);
    }

    if (beatInBar === 1 || beatInBar === 2) {
      const chord = NIGHT_WALTZ_CHORDS[bar % NIGHT_WALTZ_CHORDS.length];
      const amp = beatInBar === 1 ? 0.026 : 0.02;
      for (let i = 0; i < chord.length; i++) {
        this.playPizzicatoVoice(midiToFreq(chord[i]), time + i * 0.008, amp, 0.22);
      }
    }

    const melody = NIGHT_WALTZ_MELODIES[this.nightPhraseIndex % NIGHT_WALTZ_MELODIES.length];
    const melMidi = melody[step];
    if (melMidi !== null) {
      this.playCelestaVoice(midiToFreq(melMidi), time, 0.055, 0.62);
    }

    this.nightStep += 1;
    if (this.nightStep >= 12) {
      this.nightStep = 0;
      this.nightPhraseIndex = (this.nightPhraseIndex + 1) % NIGHT_WALTZ_MELODIES.length;
    }
  }

  private playDawnShimmerStep(time: number): void {
    const midi = DAWN_ARPEGGIO[this.dawnStep % DAWN_ARPEGGIO.length];
    this.playKalimbaVoice(midiToFreq(midi), time, 0.05, 1.15, false);
    this.dawnStep += 1;
  }

  private playKalimbaVoice(
    freq: number,
    time: number,
    volume: number,
    duration: number,
    warmBass: boolean,
  ): void {
    if (!this.ctx || !this.musicGain) return;
    const ctx = this.ctx;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, time);

    const overtone = ctx.createOscillator();
    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(freq * 2, time);

    const overtoneGain = ctx.createGain();
    overtoneGain.gain.setValueAtTime(0.0001, time);
    overtoneGain.gain.linearRampToValueAtTime(warmBass ? 0.14 : 0.22, time + 0.008);
    overtoneGain.gain.exponentialRampToValueAtTime(0.0001, time + duration * 0.45);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(volume, time + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    osc.connect(env);
    overtone.connect(overtoneGain);
    overtoneGain.connect(env);
    env.connect(this.musicGain);

    osc.start(time);
    overtone.start(time);
    osc.stop(time + duration + 0.03);
    overtone.stop(time + duration * 0.5 + 0.03);
  }

  private playPizzicatoVoice(freq: number, time: number, volume: number, duration: number): void {
    if (!this.ctx || !this.musicGain) return;
    const ctx = this.ctx;

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq * 1.006, time);
    osc.frequency.exponentialRampToValueAtTime(freq, time + 0.025);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(2400, freq * 5), time);
    filter.frequency.exponentialRampToValueAtTime(Math.max(220, freq * 1.4), time + duration);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(volume, time + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    osc.connect(filter);
    filter.connect(env);
    env.connect(this.musicGain);

    osc.start(time);
    osc.stop(time + duration + 0.02);
  }

  private playCelestaVoice(freq: number, time: number, volume: number, duration: number): void {
    if (!this.ctx || !this.musicGain) return;
    const ctx = this.ctx;

    const fund = ctx.createOscillator();
    fund.type = 'sine';
    fund.frequency.setValueAtTime(freq, time);

    const bell = ctx.createOscillator();
    bell.type = 'sine';
    bell.frequency.setValueAtTime(freq * 2.003, time);

    const bellGain = ctx.createGain();
    bellGain.gain.setValueAtTime(0.0001, time);
    bellGain.gain.linearRampToValueAtTime(volume * 0.35, time + 0.005);
    bellGain.gain.exponentialRampToValueAtTime(0.0001, time + duration * 0.35);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(volume, time + 0.007);
    env.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    fund.connect(env);
    bell.connect(bellGain);
    bellGain.connect(this.musicGain);
    env.connect(this.musicGain);

    fund.start(time);
    bell.start(time);
    fund.stop(time + duration + 0.03);
    bell.stop(time + duration * 0.4 + 0.03);
  }

  private playOwlHoot(time: number): void {
    if (!this.ctx || !this.musicGain || this.prefs.musicMuted) return;
    this.scheduleOwlNote(time, 470, 420, 0.28, 0.038);
    this.scheduleOwlNote(time + 0.44, 448, 435, 0.14, 0.032);
    this.scheduleOwlNote(time + 0.62, 462, 385, 0.48, 0.042);
  }

  private scheduleOwlNote(
    start: number,
    startFreq: number,
    endFreq: number,
    duration: number,
    volume: number,
  ): void {
    if (!this.ctx || !this.musicGain) return;
    const ctx = this.ctx;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startFreq, start);
    osc.frequency.exponentialRampToValueAtTime(endFreq, start + duration);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 950;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(volume, start + duration * 0.25);
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    osc.connect(filter);
    filter.connect(env);
    env.connect(this.musicGain);

    osc.start(start);
    osc.stop(start + duration + 0.03);
  }

  private playTone(
    startFreq: number,
    endFreq: number,
    start: number,
    duration: number,
    volume: number,
    type: OscillatorType,
    pan = 0,
  ): void {
    if (!this.ctx) return;
    const dest = this.getSfxDestination(pan);
    if (!dest) return;
    const ctx = this.ctx;

    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, startFreq), start);
    if (Math.abs(endFreq - startFreq) > 0.5) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + duration);
    }

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(volume, start + Math.min(0.008, duration * 0.25));
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    osc.connect(env);
    env.connect(dest);

    osc.start(start);
    osc.stop(start + duration + 0.025);
  }

  private playNoiseBurst(
    start: number,
    duration: number,
    freq: number,
    filterType: BiquadFilterType,
    volume: number,
    pan = 0,
  ): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const dest = this.getSfxDestination(pan);
    if (!dest) return;
    const ctx = this.ctx;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, start);
    filter.Q.value = filterType === 'bandpass' ? 1.4 : 0.7;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(volume, start + Math.min(0.01, duration * 0.25));
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    src.connect(filter);
    filter.connect(env);
    env.connect(dest);

    src.start(start, this.nextJitter() * 0.8);
    src.stop(start + duration + 0.02);
  }

  private nextJitter(): number {
    this.noiseCursor = (this.noiseCursor * 1.61803398875 + 0.27182818) % 1;
    return this.noiseCursor;
  }

  public dispose(): void {
    this.disposed = true;
    const stopSafe = (node: { stop: () => void } | null): void => {
      try {
        node?.stop();
      } catch {
        // Ignore already stopped
      }
    };
    stopSafe(this.breezeSource);
    stopSafe(this.breezeLfo);
    stopSafe(this.hearthSource);
    stopSafe(this.oceanSource);
    stopSafe(this.oceanLfo);
    stopSafe(this.fogDroneOsc);

    this.breezeSource?.disconnect();
    this.breezeFilter?.disconnect();
    this.breezeGain?.disconnect();
    this.breezeLfo?.disconnect();
    this.breezeLfoGain?.disconnect();
    this.hearthSource?.disconnect();
    this.hearthFilter?.disconnect();
    this.hearthGain?.disconnect();
    this.oceanSource?.disconnect();
    this.oceanFilter?.disconnect();
    this.oceanGain?.disconnect();
    this.oceanLfo?.disconnect();
    this.oceanLfoGain?.disconnect();
    this.fogDroneOsc?.disconnect();
    this.fogDroneFilter?.disconnect();
    this.fogDroneGain?.disconnect();
    this.delayLeft?.disconnect();
    this.delayRight?.disconnect();
    this.delayFeedbackL?.disconnect();
    this.delayFeedbackR?.disconnect();
    this.delayFilter?.disconnect();
    this.delayWetGain?.disconnect();
    this.delayMerger?.disconnect();

    for (const node of this.panBuckets) {
      if (node !== this.sfxGain) {
        try {
          node.disconnect();
        } catch {
          // Ignore
        }
      }
    }
    this.panBuckets = [];
    this.musicGain?.disconnect();
    this.musicFilter?.disconnect();
    this.ambienceGain?.disconnect();
    this.sfxGain?.disconnect();
    this.masterCompressor?.disconnect();

    if (this.ctx) {
      void this.ctx.close().catch(() => {
        // Ignore close errors
      });
    }

    this.breezeSource = null;
    this.breezeFilter = null;
    this.breezeGain = null;
    this.breezeLfo = null;
    this.breezeLfoGain = null;
    this.hearthSource = null;
    this.hearthFilter = null;
    this.hearthGain = null;
    this.oceanSource = null;
    this.oceanFilter = null;
    this.oceanGain = null;
    this.oceanLfo = null;
    this.oceanLfoGain = null;
    this.fogDroneOsc = null;
    this.fogDroneFilter = null;
    this.fogDroneGain = null;
    this.delayLeft = null;
    this.delayRight = null;
    this.delayFeedbackL = null;
    this.delayFeedbackR = null;
    this.delayFilter = null;
    this.delayWetGain = null;
    this.delayMerger = null;
    this.musicGain = null;
    this.musicFilter = null;
    this.ambienceGain = null;
    this.sfxGain = null;
    this.masterCompressor = null;
    this.noiseBuffer = null;
    this.ctx = null;
  }
}
