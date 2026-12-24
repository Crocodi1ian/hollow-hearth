import { GameEvent, GameEventKind, Phase, StructureType } from '../game/types.ts';

const AUDIO_PREFS_KEY_V2 = 'hollow_hearth_audio_v2';
const AUDIO_PREFS_KEY_V1 = 'hollow_hearth_audio_v1';

interface StoredAudioPrefsV2 {
  musicMuted: boolean;
  sfxMuted: boolean;
  musicVolume: number;
  sfxVolume: number;
}

const DEFAULT_MUSIC_VOL = 0.72;
const DEFAULT_SFX_VOL = 0.8;
const MUSIC_GAIN_SCALE = 0.85;
const SFX_GAIN_SCALE = 0.9;
const PAN_BUCKET_POSITIONS: readonly number[] = [-0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75];

// Cozy autumn F-major / D-minor pentatonic kalimba phrases (MIDI notes, null = rest)
const DAY_MELODY_PHRASES: readonly (readonly (number | null)[])[] = [
  [69, null, 72, 74, 77, null, 74, 72, 69, null, 67, 65, 69, null, null, null],
  [74, null, 72, 69, 67, null, 69, 72, 74, 77, 79, null, 77, 74, null, null],
  [72, 74, 77, null, 81, null, 79, 77, 74, null, 72, 69, 67, null, null, null],
];
const DAY_BASS_ROOTS: readonly number[] = [50, 46, 48, 53]; // D3, Bb2, C3, F3

// Playful spooky-cute 3/4 D-harmonic-minor celesta & pizzicato waltz (12 steps = 4 bars of 3/4)
const NIGHT_WALTZ_BASS: readonly (number | null)[] = [
  50, null, null, // Bar 1: Dm
  46, null, null, // Bar 2: Bb
  43, null, null, // Bar 3: Gm
  45, null, null, // Bar 4: A7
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
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterCompressor: DynamicsCompressorNode | null = null;
  private musicGain: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;
  private sfxGain: GainNode | null = null;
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

  // Gentle breeze ambience nodes
  private breezeSource: AudioBufferSourceNode | null = null;
  private breezeFilter: BiquadFilterNode | null = null;
  private breezeGain: GainNode | null = null;
  private breezeLfo: OscillatorNode | null = null;
  private breezeLfoGain: GainNode | null = null;

  // Cozy fireplace hearth warmth hum bed
  private hearthSource: AudioBufferSourceNode | null = null;
  private hearthFilter: BiquadFilterNode | null = null;
  private hearthGain: GainNode | null = null;

  private musicMuted = false;
  private sfxMuted = false;
  private musicVolume = DEFAULT_MUSIC_VOL;
  private sfxVolume = DEFAULT_SFX_VOL;
  private disposed = false;

  // Ambience sequencer state
  private currentPhase: Phase | null = null;
  private stepTimer = 0;
  private dayStep = 0;
  private dayPhraseIndex = 0;
  private nightStep = 0;
  private nightPhraseIndex = 0;
  private dawnStep = 0;
  private owlTimer = 9.0;
  private crackleTimer = 0.45;

  // Rate throttling & drop combo state
  private readonly lastPlayedAt = new Map<string, number>();
  private dropComboIndex = 0;
  private lastDropAt = -10;

  constructor() {
    const prefs = this.loadPrefs();
    this.musicMuted = prefs.musicMuted;
    this.sfxMuted = prefs.sfxMuted;
    this.musicVolume = prefs.musicVolume;
    this.sfxVolume = prefs.sfxVolume;
  }

  private loadPrefs(): StoredAudioPrefsV2 {
    try {
      if (typeof localStorage === 'undefined') {
        return {
          musicMuted: false,
          sfxMuted: false,
          musicVolume: DEFAULT_MUSIC_VOL,
          sfxVolume: DEFAULT_SFX_VOL,
        };
      }
      const rawV2 = localStorage.getItem(AUDIO_PREFS_KEY_V2);
      if (rawV2) {
        const parsed = JSON.parse(rawV2) as Partial<StoredAudioPrefsV2>;
        return {
          musicMuted: Boolean(parsed.musicMuted),
          sfxMuted: Boolean(parsed.sfxMuted),
          musicVolume:
            typeof parsed.musicVolume === 'number' && Number.isFinite(parsed.musicVolume)
              ? clampNum(parsed.musicVolume, 0, 1)
              : DEFAULT_MUSIC_VOL,
          sfxVolume:
            typeof parsed.sfxVolume === 'number' && Number.isFinite(parsed.sfxVolume)
              ? clampNum(parsed.sfxVolume, 0, 1)
              : DEFAULT_SFX_VOL,
        };
      }
      const rawV1 = localStorage.getItem(AUDIO_PREFS_KEY_V1);
      if (rawV1) {
        const parsed = JSON.parse(rawV1) as Partial<StoredAudioPrefsV2>;
        return {
          musicMuted: Boolean(parsed.musicMuted),
          sfxMuted: Boolean(parsed.sfxMuted),
          musicVolume: DEFAULT_MUSIC_VOL,
          sfxVolume: DEFAULT_SFX_VOL,
        };
      }
    } catch {
      // Ignore storage errors
    }
    return {
      musicMuted: false,
      sfxMuted: false,
      musicVolume: DEFAULT_MUSIC_VOL,
      sfxVolume: DEFAULT_SFX_VOL,
    };
  }

  private savePrefs(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      const payload: StoredAudioPrefsV2 = {
        musicMuted: this.musicMuted,
        sfxMuted: this.sfxMuted,
        musicVolume: this.musicVolume,
        sfxVolume: this.sfxVolume,
      };
      localStorage.setItem(AUDIO_PREFS_KEY_V2, JSON.stringify(payload));
    } catch {
      // Ignore storage quota or private mode failures
    }
  }

  private effectiveMusicGain(): number {
    return this.musicMuted ? 0 : this.musicVolume * MUSIC_GAIN_SCALE;
  }

  private effectiveSfxGain(): number {
    return this.sfxMuted ? 0 : this.sfxVolume * SFX_GAIN_SCALE;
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

        const sfxGain = ctx.createGain();
        sfxGain.gain.value = this.effectiveSfxGain();
        sfxGain.connect(compressor);
        this.sfxGain = sfxGain;

        this.initStereoPanBuckets(ctx, sfxGain);
        this.initMusicWarmthDelay(ctx, musicGain, musicFilter);
        this.noiseBuffer = this.createNoiseBuffer(ctx);
        this.initBreezeLayer(ctx);
        this.initHearthBed(ctx);
      }

      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {
          // Ignore resume rejections prior to gesture
        });
      }
    } catch {
      // Gracefully ignore browsers where Web Audio is unavailable or blocked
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
          // Fall back to direct sfxGain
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
    const idx = Math.max(0, Math.min(this.panBuckets.length - 1, Math.round(norm * (this.panBuckets.length - 1))));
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
      // Gracefully skip delay warmth send if browser lacks nodes
    }
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * 2));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // Warm gently-pinkened noise
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.18) * 1.4));
    }
    return buffer;
  }

  private initBreezeLayer(ctx: AudioContext): void {
    if (!this.noiseBuffer || !this.musicGain) return;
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
      gain.connect(this.musicGain);

      source.start();
      lfo.start();

      this.breezeSource = source;
      this.breezeFilter = filter;
      this.breezeGain = gain;
      this.breezeLfo = lfo;
      this.breezeLfoGain = lfoGain;
    } catch {
      // Ignore if breeze setup fails
    }
  }

  private initHearthBed(ctx: AudioContext): void {
    if (!this.noiseBuffer || !this.musicGain) return;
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
      gain.connect(this.musicGain);

      source.start(0, 0.5);

      this.hearthSource = source;
      this.hearthFilter = filter;
      this.hearthGain = gain;
    } catch {
      // Ignore if hearth bed setup fails
    }
  }

  public setMusicMuted(muted: boolean): void {
    this.musicMuted = muted;
    this.savePrefs();
    this.syncMusicGain();
  }

  public setSfxMuted(muted: boolean): void {
    this.sfxMuted = muted;
    this.savePrefs();
    this.syncSfxGain();
  }

  public setMusicVolume(v: number): void {
    this.musicVolume = clampNum(Number.isFinite(v) ? v : DEFAULT_MUSIC_VOL, 0, 1);
    if (this.musicVolume > 0 && this.musicMuted) {
      this.musicMuted = false;
    }
    this.savePrefs();
    this.syncMusicGain();
  }

  public getMusicVolume(): number {
    return this.musicVolume;
  }

  public setSfxVolume(v: number): void {
    this.sfxVolume = clampNum(Number.isFinite(v) ? v : DEFAULT_SFX_VOL, 0, 1);
    if (this.sfxVolume > 0 && this.sfxMuted) {
      this.sfxMuted = false;
    }
    this.savePrefs();
    this.syncSfxGain();
  }

  public getSfxVolume(): number {
    return this.sfxVolume;
  }

  public isMusicMuted(): boolean {
    return this.musicMuted;
  }

  public isSfxMuted(): boolean {
    return this.sfxMuted;
  }

  private syncMusicGain(): void {
    if (this.ctx && this.musicGain) {
      const now = this.ctx.currentTime;
      this.musicGain.gain.cancelScheduledValues(now);
      this.musicGain.gain.setTargetAtTime(this.effectiveMusicGain(), now, 0.05);
    }
  }

  private syncSfxGain(): void {
    if (this.ctx && this.sfxGain) {
      const now = this.ctx.currentTime;
      this.sfxGain.gain.cancelScheduledValues(now);
      this.sfxGain.gain.setTargetAtTime(this.effectiveSfxGain(), now, 0.04);
    }
  }

  public updateAmbience(
    phase: Phase,
    dtSeconds: number,
    warmth = 75,
    cameraDistToCabin = 0,
  ): void {
    if (this.disposed || !this.ctx || this.ctx.state !== 'running') return;

    const dt = Math.max(0, Math.min(0.25, dtSeconds));
    const now = this.ctx.currentTime;

    if (this.currentPhase !== phase) {
      this.currentPhase = phase;
      this.stepTimer = 0.35;
      if (phase === 'night') {
        this.nightStep = 0;
        this.owlTimer = 7.5 + Math.random() * 5.0;
      } else if (phase === 'day') {
        this.dayStep = 0;
      } else {
        this.dawnStep = 0;
      }

      if (this.breezeGain && this.breezeFilter) {
        const targetBreeze = phase === 'day' ? 0.042 : phase === 'night' ? 0.026 : 0.022;
        const targetFreq = phase === 'day' ? 480 : phase === 'night' ? 320 : 560;
        this.breezeGain.gain.setTargetAtTime(this.musicMuted ? 0.0001 : targetBreeze, now, 0.6);
        this.breezeFilter.frequency.setTargetAtTime(targetFreq, now, 0.8);
      }
      if (this.musicFilter) {
        const cutoff = phase === 'day' ? 3250 : phase === 'night' ? 3900 : 2850;
        this.musicFilter.frequency.setTargetAtTime(cutoff, now, 0.5);
      }
    }

    // Cozy fireplace warmth bed modulated by Cabin warmth & camera proximity
    const warmthNorm = clampNum(warmth / 100, 0.12, 1);
    const proximity = clampNum(1 - cameraDistToCabin / 11, 0.08, 1);
    const hearthPresence = warmthNorm * proximity;

    if (this.hearthGain && this.hearthFilter) {
      const bedLevel =
        this.musicMuted || this.musicVolume <= 0.01
          ? 0.0001
          : 0.006 + hearthPresence * (phase === 'night' ? 0.042 : 0.032);
      this.hearthGain.gain.setTargetAtTime(bedLevel, now, 0.35);
      this.hearthFilter.frequency.setTargetAtTime(170 + warmthNorm * 130, now, 0.4);
    }

    if (this.musicMuted || this.musicVolume <= 0.01 || !this.musicGain) return;

    // Gentle organic fireplace ember crackle bursts when camera is near warm cabin
    this.crackleTimer -= dt;
    if (this.crackleTimer <= 0) {
      const interval = warmth >= 70 ? 0.24 + Math.random() * 0.48 : 0.55 + Math.random() * 0.85;
      this.crackleTimer = interval;
      if (hearthPresence > 0.2) {
        this.playHearthCracklePop(now + 0.01, hearthPresence);
      }
    }

    this.stepTimer -= dt;
    if (this.stepTimer <= 0) {
      if (phase === 'day') {
        this.playDayMusicStep(now + 0.02);
        this.stepTimer = 0.54;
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
        this.owlTimer = 12 + Math.random() * 9;
      }
    }
  }

  private playHearthCracklePop(time: number, presence: number): void {
    if (!this.ctx || !this.musicGain || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1750 + Math.random() * 1900;
    filter.Q.value = 2.6;

    const dur = 0.014 + Math.random() * 0.022;
    const vol = (0.018 + Math.random() * 0.024) * presence;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(vol, time + 0.0025);
    env.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.musicGain);

    src.start(time, Math.random() * 1.4);
    src.stop(time + dur + 0.01);
  }

  private playDayMusicStep(time: number): void {
    const phrase = DAY_MELODY_PHRASES[this.dayPhraseIndex % DAY_MELODY_PHRASES.length];
    const step = this.dayStep % phrase.length;
    const note = phrase[step];

    // Gentle acoustic bass pluck every 4 steps
    if (step % 4 === 0) {
      const barIdx = Math.floor(step / 4) % DAY_BASS_ROOTS.length;
      const bassFreq = midiToFreq(DAY_BASS_ROOTS[barIdx]);
      this.playKalimbaVoice(bassFreq, time, 0.065, 0.95, true);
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

    // Beat 1: Pizzicato bass root
    const bassMidi = NIGHT_WALTZ_BASS[step];
    if (bassMidi !== null) {
      this.playPizzicatoVoice(midiToFreq(bassMidi), time, 0.085, 0.34);
    }

    // Beats 2 & 3: Soft waltz accompaniment chord (oom-pah-pah)
    if (beatInBar === 1 || beatInBar === 2) {
      const chord = NIGHT_WALTZ_CHORDS[bar % NIGHT_WALTZ_CHORDS.length];
      const amp = beatInBar === 1 ? 0.026 : 0.02;
      for (let i = 0; i < chord.length; i++) {
        this.playPizzicatoVoice(midiToFreq(chord[i]), time + i * 0.008, amp, 0.22);
      }
    }

    // Playful minor celesta melody on top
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
    if (!this.ctx || !this.musicGain || this.musicMuted) return;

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

  public playUiClick(): void {
    if (this.disposed || this.sfxMuted || this.sfxVolume <= 0.005 || !this.ctx || !this.sfxGain) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (!this.allowThrottle('ui_click', now, 0.035)) return;

    this.playTone(520, 340, now, 0.045, 0.11, 'triangle', 0);
    this.playTone(980, 740, now, 0.025, 0.04, 'sine', 0);
  }

  public playHoverTick(): void {
    if (this.disposed || this.sfxMuted || this.sfxVolume <= 0.005 || !this.ctx || !this.sfxGain) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (!this.allowThrottle('ui_hover', now, 0.065)) return;

    this.playTone(760, 520, now, 0.018, 0.032, 'triangle', 0);
  }

  public playDuskWarning(): void {
    if (this.disposed || this.sfxMuted || this.sfxVolume <= 0.005 || !this.ctx || !this.sfxGain) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (!this.allowThrottle('dusk_warn', now, 3.0)) return;

    // Gentle wooden wind-chime triad announcing sunset
    this.playTone(698.46, 696, now, 0.42, 0.085, 'sine', -0.2);
    this.playTone(880, 878, now + 0.14, 0.46, 0.085, 'sine', 0.2);
    this.playTone(1046.5, 1044, now + 0.28, 0.56, 0.09, 'triangle', 0);
  }

  public playWaveGateHorn(pan = 0): void {
    if (this.disposed || this.sfxMuted || this.sfxVolume <= 0.005 || !this.ctx || !this.sfxGain) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (!this.allowThrottle('gate_horn', now, 1.5)) return;

    this.scheduleGateHorn(now, pan);
  }

  public playEvents(
    events: readonly GameEvent[],
    listenerX?: number,
    halfViewCols?: number,
  ): void {
    if (this.disposed || this.sfxMuted || this.sfxVolume <= 0.005 || !this.ctx || !this.sfxGain) return;
    if (this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    const span = Math.max(3, halfViewCols ?? 6.5);
    let playedThisBatch = 0;

    for (const ev of events) {
      if (ev.kind === 'toast') continue;
      if (playedThisBatch >= 10) break;

      const throttleKey = this.getThrottleKey(ev);
      const minGap = this.getThrottleGap(ev.kind);
      if (!this.allowThrottle(throttleKey, now, minGap)) continue;

      const pan =
        ev.x !== undefined && listenerX !== undefined
          ? clampNum((ev.x - listenerX) / span, -0.75, 0.75)
          : 0;

      const offset = playedThisBatch * 0.004;
      this.triggerEventSfx(ev, now + offset, pan);
      playedThisBatch += 1;
    }
  }

  private getThrottleKey(ev: GameEvent): string {
    if (ev.kind === 'tower_fire' && ev.structureType) {
      return `tower_fire:${ev.structureType}`;
    }
    return ev.kind;
  }

  private getThrottleGap(kind: GameEventKind): number {
    switch (kind) {
      case 'tower_fire':
        return 0.055;
      case 'monster_hit':
        return 0.05;
      case 'monster_die':
        return 0.065;
      case 'fence_hit':
        return 0.09;
      case 'cabin_hit':
        return 0.14;
      case 'drop_collect':
        return 0.048;
      case 'snare_pulse':
      case 'bell_ring':
      case 'spark_cast':
        return 0.075;
      case 'onboarding_step':
        return 0.2;
      default:
        return 0.03;
    }
  }

  private allowThrottle(key: string, now: number, minGap: number): boolean {
    const prev = this.lastPlayedAt.get(key) ?? -10;
    if (now - prev < minGap) return false;
    this.lastPlayedAt.set(key, now);
    return true;
  }

  private triggerEventSfx(ev: GameEvent, t: number, pan: number): void {
    switch (ev.kind) {
      case 'chop':
        this.playTone(230, 88, t, 0.08, 0.24, 'triangle', pan);
        this.playNoiseBurst(t, 0.055, 950, 'bandpass', 0.14, pan);
        if (ev.value === 1) {
          this.playTone(360, 260, t + 0.06, 0.07, 0.16, 'triangle', pan);
          this.playTone(720, 960, t + 0.09, 0.11, 0.09, 'sine', pan);
        }
        break;

      case 'mine':
        this.playTone(1520, 1340, t, 0.09, 0.13, 'sine', pan);
        this.playTone(2260, 1980, t, 0.065, 0.08, 'triangle', pan);
        this.playTone(165, 72, t, 0.07, 0.18, 'triangle', pan);
        if (ev.value === 1) {
          this.playNoiseBurst(t + 0.05, 0.12, 520, 'lowpass', 0.14, pan);
          this.playTone(1046, 1318, t + 0.08, 0.13, 0.09, 'sine', pan);
        }
        break;

      case 'clear_bramble':
        this.playNoiseBurst(t, 0.11, 2200, 'bandpass', 0.14, pan);
        this.playTone(620, 240, t + 0.015, 0.055, 0.13, 'triangle', pan);
        this.playTone(880, 1174, t + 0.07, 0.1, 0.08, 'sine', pan);
        break;

      case 'till':
        this.playTone(142, 62, t, 0.095, 0.22, 'sine', pan);
        this.playNoiseBurst(t + 0.01, 0.09, 600, 'lowpass', 0.15, pan);
        break;

      case 'plant':
        this.playTone(320, 610, t, 0.08, 0.16, 'sine', pan);
        this.playTone(660, 780, t + 0.05, 0.06, 0.09, 'triangle', pan);
        break;

      case 'water':
        this.playNoiseBurst(t, 0.13, 1900, 'bandpass', 0.11, pan);
        this.playTone(540, 920, t + 0.015, 0.07, 0.13, 'sine', pan);
        this.playTone(720, 1180, t + 0.075, 0.085, 0.11, 'sine', pan);
        break;

      case 'harvest': {
        const doubled = Boolean(ev.text && ev.text.includes('2x'));
        this.playTone(698.46, 698.46, t, 0.16, 0.15, 'sine', pan);
        this.playTone(880, 880, t + 0.055, 0.18, 0.15, 'sine', pan);
        this.playTone(1046.5, 1046.5, t + 0.11, 0.24, 0.16, 'triangle', pan);
        if (doubled) {
          this.playTone(1396.9, 1396.9, t + 0.165, 0.3, 0.16, 'sine', pan);
        }
        break;
      }

      case 'build':
        this.playTone(180, 92, t, 0.09, 0.22, 'triangle', pan);
        this.playTone(261.6, 261.6, t + 0.03, 0.14, 0.12, 'triangle', pan);
        this.playTone(392, 392, t + 0.07, 0.16, 0.12, 'sine', pan);
        this.playTone(523.25, 523.25, t + 0.11, 0.22, 0.14, 'sine', pan);
        break;

      case 'upgrade': {
        const notes = [587.33, 739.99, 880, 1174.66];
        notes.forEach((f, idx) => {
          this.playTone(f, f, t + idx * 0.055, 0.22, 0.13, idx % 2 === 0 ? 'sine' : 'triangle', pan);
        });
        break;
      }

      case 'salvage':
        this.playTone(460, 290, t, 0.09, 0.16, 'triangle', pan);
        this.playTone(310, 210, t + 0.07, 0.1, 0.14, 'triangle', pan);
        this.playTone(980, 1120, t + 0.12, 0.12, 0.08, 'sine', pan);
        break;

      case 'stoke':
        this.playNoiseBurst(t, 0.34, 420, 'lowpass', 0.2, pan);
        this.playNoiseBurst(t + 0.04, 0.18, 1200, 'bandpass', 0.1, pan);
        this.playTone(293.66, 329.63, t + 0.03, 0.28, 0.13, 'sine', pan);
        this.playTone(440, 440, t + 0.09, 0.32, 0.11, 'triangle', pan);
        break;

      case 'repair':
        this.playTone(260, 140, t, 0.07, 0.2, 'triangle', pan);
        this.playTone(280, 150, t + 0.09, 0.07, 0.2, 'triangle', pan);
        this.playTone(523.25, 587.33, t + 0.16, 0.22, 0.12, 'sine', pan);
        break;

      case 'cabin_upgrade': {
        const fanfare = [293.66, 369.99, 440, 554.37, 587.33, 880];
        fanfare.forEach((f, idx) => {
          this.playTone(f, f, t + idx * 0.075, 0.42, 0.14, idx < 3 ? 'triangle' : 'sine', pan);
        });
        break;
      }

      case 'brew':
        this.playTone(270, 460, t, 0.075, 0.14, 'sine', pan);
        this.playTone(340, 560, t + 0.085, 0.075, 0.14, 'sine', pan);
        this.playTone(420, 720, t + 0.17, 0.085, 0.14, 'sine', pan);
        this.playTone(880, 1046.5, t + 0.25, 0.28, 0.13, 'triangle', pan);
        break;

      case 'pet_cat':
        this.playCatPurrAndChirp(t, (ev.value ?? 0) > 0, pan);
        break;

      case 'landmark_restore': {
        // Enchanted woodland harp & bell restoration fanfare
        const chord = [293.66, 369.99, 440, 554.37, 659.25, 880];
        chord.forEach((f, idx) => {
          this.playTone(
            f,
            f * 1.003,
            t + idx * 0.065,
            0.52,
            idx === chord.length - 1 ? 0.15 : 0.12,
            idx < 2 ? 'triangle' : 'sine',
            pan,
          );
        });
        this.playNoiseBurst(t + 0.1, 0.24, 2400, 'bandpass', 0.06, pan);
        break;
      }

      case 'landmark_use':
        // Mystical daily blessing sparkle
        this.playTone(587.33, 880, t, 0.12, 0.13, 'sine', pan);
        this.playTone(880, 1174.66, t + 0.06, 0.18, 0.13, 'sine', pan);
        this.playTone(1318.5, 1318.5, t + 0.13, 0.26, 0.11, 'triangle', pan);
        break;

      case 'onboarding_step':
        // Encouraging soft two-note marimba ding
        this.playTone(659.25, 659.25, t, 0.16, 0.1, 'sine', 0);
        this.playTone(880, 880, t + 0.075, 0.26, 0.11, 'triangle', 0);
        break;

      case 'tower_fire':
        this.playTowerFire(ev.structureType, t, pan);
        break;

      case 'bell_ring':
        this.playTone(784, 782, t, 0.48, 0.15, 'sine', pan);
        this.playTone(1568, 1564, t, 0.32, 0.07, 'sine', pan);
        this.playTone(2180, 2140, t, 0.16, 0.045, 'triangle', pan);
        break;

      case 'snare_pulse':
        this.playTone(210, 105, t, 0.14, 0.16, 'triangle', pan);
        this.playNoiseBurst(t, 0.13, 1500, 'bandpass', 0.12, pan);
        break;

      case 'spark_cast':
        this.playTone(740, 1480, t, 0.1, 0.14, 'sine', pan);
        this.playTone(1108, 1760, t + 0.03, 0.11, 0.09, 'triangle', pan);
        break;

      case 'monster_hit': {
        const airy = ev.monsterType === 'bat' || ev.monsterType === 'wisp';
        this.playTone(airy ? 360 : 230, airy ? 190 : 105, t, 0.055, 0.11, 'triangle', pan);
        break;
      }

      case 'monster_die':
        if (ev.monsterType === 'stag_boss') {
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

      case 'fence_hit':
        this.playTone(280, 130, t, 0.065, 0.15, 'triangle', pan);
        this.playNoiseBurst(t, 0.04, 800, 'bandpass', 0.08, pan);
        break;

      case 'cabin_hit':
        this.playTone(132, 54, t, 0.16, 0.24, 'triangle', pan);
        this.playTone(196, 110, t + 0.02, 0.14, 0.12, 'sine', pan);
        break;

      case 'drop_collect': {
        if (t - this.lastDropAt < 0.7) {
          this.dropComboIndex = Math.min(DROP_CHIME_NOTES.length - 1, this.dropComboIndex + 1);
        } else {
          this.dropComboIndex = 0;
        }
        this.lastDropAt = t;
        const freq = midiToFreq(DROP_CHIME_NOTES[this.dropComboIndex]);
        this.playTone(freq, freq * 1.02, t, 0.16, 0.13, 'sine', pan);
        this.playTone(freq * 1.5, freq * 1.5, t + 0.03, 0.12, 0.05, 'sine', pan);
        break;
      }

      case 'night_start':
        // Warm atmospheric dusk bell toll + subtle directional wave-gate horn
        this.playTone(220, 219, t, 1.1, 0.2, 'sine', 0);
        this.playTone(440, 439, t, 0.85, 0.11, 'sine', 0);
        this.playTone(659.25, 657, t, 0.65, 0.07, 'triangle', 0);
        this.playTone(830.6, 825, t, 0.35, 0.04, 'sine', 0);
        this.scheduleGateHorn(t + 0.28, pan);
        break;

      case 'dawn': {
        const retry = Boolean(ev.text && ev.text.includes('Try'));
        const notes = retry
          ? [349.23, 415.3, 523.25, 659.25]
          : [349.23, 440, 523.25, 659.25, 783.99, 1046.5];
        notes.forEach((f, idx) => {
          this.playTone(f, f, t + idx * 0.075, 0.48, 0.13, idx % 2 === 0 ? 'sine' : 'triangle', 0);
        });
        break;
      }

      case 'boss_spawn':
        if (ev.monsterType === 'stag_boss') {
          this.playBossHorn(t, pan);
        } else {
          this.playTone(540, 920, t, 0.24, 0.11, 'sine', pan);
          this.playTone(760, 1180, t + 0.06, 0.22, 0.07, 'triangle', pan);
        }
        break;

      case 'toast':
        break;
    }
  }

  private playTowerFire(type: StructureType | undefined, t: number, pan: number): void {
    if (type === 'pumpkin_cannon') {
      this.playTone(175, 56, t, 0.15, 0.22, 'sine', pan);
      this.playNoiseBurst(t, 0.12, 460, 'lowpass', 0.14, pan);
    } else if (type === 'lantern_spire') {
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

  private scheduleGateHorn(t: number, pan: number): void {
    if (!this.ctx) return;
    const dest = this.getSfxDestination(pan);
    if (!dest) return;
    const ctx = this.ctx;
    const freqs = [146.83, 220];

    for (const freq of freqs) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.linearRampToValueAtTime(freq * 0.985, t + 0.58);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(340, t);
      filter.frequency.linearRampToValueAtTime(640, t + 0.18);
      filter.frequency.exponentialRampToValueAtTime(240, t + 0.58);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(0.068, t + 0.1);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);

      osc.connect(filter);
      filter.connect(env);
      env.connect(dest);

      osc.start(t);
      osc.stop(t + 0.64);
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

    src.start(start, Math.random() * 0.8);
    src.stop(start + duration + 0.02);
  }

  public dispose(): void {
    this.disposed = true;
    try {
      this.breezeSource?.stop();
    } catch {
      // Ignore already stopped
    }
    try {
      this.breezeLfo?.stop();
    } catch {
      // Ignore already stopped
    }
    try {
      this.hearthSource?.stop();
    } catch {
      // Ignore already stopped
    }

    this.breezeSource?.disconnect();
    this.breezeFilter?.disconnect();
    this.breezeGain?.disconnect();
    this.breezeLfo?.disconnect();
    this.breezeLfoGain?.disconnect();
    this.hearthSource?.disconnect();
    this.hearthFilter?.disconnect();
    this.hearthGain?.disconnect();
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
    this.delayLeft = null;
    this.delayRight = null;
    this.delayFeedbackL = null;
    this.delayFeedbackR = null;
    this.delayFilter = null;
    this.delayWetGain = null;
    this.delayMerger = null;
    this.musicGain = null;
    this.musicFilter = null;
    this.sfxGain = null;
    this.masterCompressor = null;
    this.noiseBuffer = null;
    this.ctx = null;
  }
}
