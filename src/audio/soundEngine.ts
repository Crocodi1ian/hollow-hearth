import { GameEvent, GameEventKind, Phase, StructureType } from '../game/types.ts';

const AUDIO_PREFS_KEY = 'hollow_hearth_audio_v1';

interface StoredAudioPrefs {
  musicMuted: boolean;
  sfxMuted: boolean;
}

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

  // Gentle breeze ambience nodes
  private breezeSource: AudioBufferSourceNode | null = null;
  private breezeFilter: BiquadFilterNode | null = null;
  private breezeGain: GainNode | null = null;
  private breezeLfo: OscillatorNode | null = null;
  private breezeLfoGain: GainNode | null = null;

  private musicMuted = false;
  private sfxMuted = false;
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

  // Rate throttling & drop combo state
  private readonly lastPlayedAt = new Map<string, number>();
  private dropComboIndex = 0;
  private lastDropAt = -10;

  constructor() {
    const prefs = this.loadPrefs();
    this.musicMuted = prefs.musicMuted;
    this.sfxMuted = prefs.sfxMuted;
  }

  private loadPrefs(): StoredAudioPrefs {
    try {
      if (typeof localStorage === 'undefined') {
        return { musicMuted: false, sfxMuted: false };
      }
      const raw = localStorage.getItem(AUDIO_PREFS_KEY);
      if (!raw) return { musicMuted: false, sfxMuted: false };
      const parsed = JSON.parse(raw) as Partial<StoredAudioPrefs>;
      return {
        musicMuted: Boolean(parsed.musicMuted),
        sfxMuted: Boolean(parsed.sfxMuted),
      };
    } catch {
      return { musicMuted: false, sfxMuted: false };
    }
  }

  private savePrefs(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      const payload: StoredAudioPrefs = {
        musicMuted: this.musicMuted,
        sfxMuted: this.sfxMuted,
      };
      localStorage.setItem(AUDIO_PREFS_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota or private mode failures
    }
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
        musicGain.gain.value = this.musicMuted ? 0 : 0.62;
        musicGain.connect(musicFilter);
        this.musicGain = musicGain;

        const sfxGain = ctx.createGain();
        sfxGain.gain.value = this.sfxMuted ? 0 : 0.72;
        sfxGain.connect(compressor);
        this.sfxGain = sfxGain;

        this.noiseBuffer = this.createNoiseBuffer(ctx);
        this.initBreezeLayer(ctx);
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

  public setMusicMuted(muted: boolean): void {
    this.musicMuted = muted;
    this.savePrefs();
    if (this.ctx && this.musicGain) {
      const now = this.ctx.currentTime;
      this.musicGain.gain.cancelScheduledValues(now);
      this.musicGain.gain.setTargetAtTime(muted ? 0 : 0.62, now, 0.06);
    }
  }

  public setSfxMuted(muted: boolean): void {
    this.sfxMuted = muted;
    this.savePrefs();
    if (this.ctx && this.sfxGain) {
      const now = this.ctx.currentTime;
      this.sfxGain.gain.cancelScheduledValues(now);
      this.sfxGain.gain.setTargetAtTime(muted ? 0 : 0.72, now, 0.04);
    }
  }

  public isMusicMuted(): boolean {
    return this.musicMuted;
  }

  public isSfxMuted(): boolean {
    return this.sfxMuted;
  }

  public updateAmbience(phase: Phase, dtSeconds: number): void {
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
        const targetBreeze = phase === 'day' ? 0.045 : phase === 'night' ? 0.028 : 0.022;
        const targetFreq = phase === 'day' ? 480 : phase === 'night' ? 320 : 560;
        this.breezeGain.gain.setTargetAtTime(this.musicMuted ? 0.0001 : targetBreeze, now, 0.6);
        this.breezeFilter.frequency.setTargetAtTime(targetFreq, now, 0.8);
      }
      if (this.musicFilter) {
        const cutoff = phase === 'day' ? 3200 : phase === 'night' ? 3900 : 2800;
        this.musicFilter.frequency.setTargetAtTime(cutoff, now, 0.5);
      }
    }

    if (this.musicMuted || !this.musicGain) return;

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
      // Occasional soft fifth shimmer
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

    // Gentle distant autumn owl: "hoo... hoo-hoooo"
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
    if (this.disposed || this.sfxMuted || !this.ctx || !this.sfxGain) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (!this.allowThrottle('ui_click', now, 0.035)) return;

    this.playTone(520, 340, now, 0.045, 0.11, 'triangle');
    this.playTone(980, 740, now, 0.025, 0.04, 'sine');
  }

  public playEvents(events: readonly GameEvent[]): void {
    if (this.disposed || this.sfxMuted || !this.ctx || !this.sfxGain) return;
    if (this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    let playedThisBatch = 0;

    for (const ev of events) {
      if (ev.kind === 'toast') continue;
      if (playedThisBatch >= 10) break;

      const throttleKey = this.getThrottleKey(ev);
      const minGap = this.getThrottleGap(ev.kind);
      if (!this.allowThrottle(throttleKey, now, minGap)) continue;

      const offset = playedThisBatch * 0.004;
      this.triggerEventSfx(ev, now + offset);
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

  private triggerEventSfx(ev: GameEvent, t: number): void {
    switch (ev.kind) {
      case 'chop':
        this.playTone(230, 88, t, 0.08, 0.24, 'triangle');
        this.playNoiseBurst(t, 0.055, 950, 'bandpass', 0.14);
        if (ev.value === 1) {
          this.playTone(360, 260, t + 0.06, 0.07, 0.16, 'triangle');
          this.playTone(720, 960, t + 0.09, 0.11, 0.09, 'sine');
        }
        break;

      case 'mine':
        this.playTone(1520, 1340, t, 0.09, 0.13, 'sine');
        this.playTone(2260, 1980, t, 0.065, 0.08, 'triangle');
        this.playTone(165, 72, t, 0.07, 0.18, 'triangle');
        if (ev.value === 1) {
          this.playNoiseBurst(t + 0.05, 0.12, 520, 'lowpass', 0.14);
          this.playTone(1046, 1318, t + 0.08, 0.13, 0.09, 'sine');
        }
        break;

      case 'clear_bramble':
        this.playNoiseBurst(t, 0.11, 2200, 'bandpass', 0.14);
        this.playTone(620, 240, t + 0.015, 0.055, 0.13, 'triangle');
        this.playTone(880, 1174, t + 0.07, 0.1, 0.08, 'sine');
        break;

      case 'till':
        this.playTone(142, 62, t, 0.095, 0.22, 'sine');
        this.playNoiseBurst(t + 0.01, 0.09, 600, 'lowpass', 0.15);
        break;

      case 'plant':
        this.playTone(320, 610, t, 0.08, 0.16, 'sine');
        this.playTone(660, 780, t + 0.05, 0.06, 0.09, 'triangle');
        break;

      case 'water':
        this.playNoiseBurst(t, 0.13, 1900, 'bandpass', 0.11);
        this.playTone(540, 920, t + 0.015, 0.07, 0.13, 'sine');
        this.playTone(720, 1180, t + 0.075, 0.085, 0.11, 'sine');
        break;

      case 'harvest': {
        const doubled = Boolean(ev.text && ev.text.includes('2x'));
        this.playTone(698.46, 698.46, t, 0.16, 0.15, 'sine');
        this.playTone(880, 880, t + 0.055, 0.18, 0.15, 'sine');
        this.playTone(1046.5, 1046.5, t + 0.11, 0.24, 0.16, 'triangle');
        if (doubled) {
          this.playTone(1396.9, 1396.9, t + 0.165, 0.3, 0.16, 'sine');
        }
        break;
      }

      case 'build':
        this.playTone(180, 92, t, 0.09, 0.22, 'triangle');
        this.playTone(261.6, 261.6, t + 0.03, 0.14, 0.12, 'triangle');
        this.playTone(392, 392, t + 0.07, 0.16, 0.12, 'sine');
        this.playTone(523.25, 523.25, t + 0.11, 0.22, 0.14, 'sine');
        break;

      case 'upgrade': {
        const notes = [587.33, 739.99, 880, 1174.66];
        notes.forEach((f, idx) => {
          this.playTone(f, f, t + idx * 0.055, 0.22, 0.13, idx % 2 === 0 ? 'sine' : 'triangle');
        });
        break;
      }

      case 'salvage':
        this.playTone(460, 290, t, 0.09, 0.16, 'triangle');
        this.playTone(310, 210, t + 0.07, 0.1, 0.14, 'triangle');
        this.playTone(980, 1120, t + 0.12, 0.12, 0.08, 'sine');
        break;

      case 'stoke':
        this.playNoiseBurst(t, 0.34, 420, 'lowpass', 0.2);
        this.playNoiseBurst(t + 0.04, 0.18, 1200, 'bandpass', 0.1);
        this.playTone(293.66, 329.63, t + 0.03, 0.28, 0.13, 'sine');
        this.playTone(440, 440, t + 0.09, 0.32, 0.11, 'triangle');
        break;

      case 'repair':
        this.playTone(260, 140, t, 0.07, 0.2, 'triangle');
        this.playTone(280, 150, t + 0.09, 0.07, 0.2, 'triangle');
        this.playTone(523.25, 587.33, t + 0.16, 0.22, 0.12, 'sine');
        break;

      case 'cabin_upgrade': {
        const fanfare = [293.66, 369.99, 440, 554.37, 587.33, 880];
        fanfare.forEach((f, idx) => {
          this.playTone(f, f, t + idx * 0.075, 0.42, 0.14, idx < 3 ? 'triangle' : 'sine');
        });
        break;
      }

      case 'brew':
        this.playTone(270, 460, t, 0.075, 0.14, 'sine');
        this.playTone(340, 560, t + 0.085, 0.075, 0.14, 'sine');
        this.playTone(420, 720, t + 0.17, 0.085, 0.14, 'sine');
        this.playTone(880, 1046.5, t + 0.25, 0.28, 0.13, 'triangle');
        break;

      case 'pet_cat':
        this.playCatPurrAndChirp(t, (ev.value ?? 0) > 0);
        break;

      case 'tower_fire':
        this.playTowerFire(ev.structureType, t);
        break;

      case 'bell_ring':
        this.playTone(784, 782, t, 0.48, 0.15, 'sine');
        this.playTone(1568, 1564, t, 0.32, 0.07, 'sine');
        this.playTone(2180, 2140, t, 0.16, 0.045, 'triangle');
        break;

      case 'snare_pulse':
        this.playTone(210, 105, t, 0.14, 0.16, 'triangle');
        this.playNoiseBurst(t, 0.13, 1500, 'bandpass', 0.12);
        break;

      case 'spark_cast':
        this.playTone(740, 1480, t, 0.1, 0.14, 'sine');
        this.playTone(1108, 1760, t + 0.03, 0.11, 0.09, 'triangle');
        break;

      case 'monster_hit': {
        const airy = ev.monsterType === 'bat' || ev.monsterType === 'wisp';
        this.playTone(airy ? 360 : 230, airy ? 190 : 105, t, 0.055, 0.11, 'triangle');
        break;
      }

      case 'monster_die':
        if (ev.monsterType === 'stag_boss') {
          this.playTone(220, 110, t, 0.55, 0.22, 'triangle');
          const victory = [587.33, 739.99, 880, 1174.66, 1479.98];
          victory.forEach((f, idx) => {
            this.playTone(f, f, t + 0.12 + idx * 0.07, 0.45, 0.14, 'sine');
          });
        } else {
          this.playTone(460, 185, t, 0.12, 0.12, 'sine');
          this.playNoiseBurst(t + 0.02, 0.08, 1400, 'bandpass', 0.07);
          this.playTone(880, 1046, t + 0.05, 0.1, 0.07, 'sine');
        }
        break;

      case 'fence_hit':
        this.playTone(280, 130, t, 0.065, 0.15, 'triangle');
        this.playNoiseBurst(t, 0.04, 800, 'bandpass', 0.08);
        break;

      case 'cabin_hit':
        this.playTone(132, 54, t, 0.16, 0.24, 'triangle');
        this.playTone(196, 110, t + 0.02, 0.14, 0.12, 'sine');
        break;

      case 'drop_collect': {
        if (t - this.lastDropAt < 0.7) {
          this.dropComboIndex = Math.min(DROP_CHIME_NOTES.length - 1, this.dropComboIndex + 1);
        } else {
          this.dropComboIndex = 0;
        }
        this.lastDropAt = t;
        const freq = midiToFreq(DROP_CHIME_NOTES[this.dropComboIndex]);
        this.playTone(freq, freq * 1.02, t, 0.16, 0.13, 'sine');
        this.playTone(freq * 1.5, freq * 1.5, t + 0.03, 0.12, 0.05, 'sine');
        break;
      }

      case 'night_start':
        // Warm atmospheric dusk bell toll
        this.playTone(220, 219, t, 1.1, 0.2, 'sine');
        this.playTone(440, 439, t, 0.85, 0.11, 'sine');
        this.playTone(659.25, 657, t, 0.65, 0.07, 'triangle');
        this.playTone(830.6, 825, t, 0.35, 0.04, 'sine');
        break;

      case 'dawn': {
        const retry = Boolean(ev.text && ev.text.includes('Try'));
        const notes = retry
          ? [349.23, 415.3, 523.25, 659.25]
          : [349.23, 440, 523.25, 659.25, 783.99, 1046.5];
        notes.forEach((f, idx) => {
          this.playTone(f, f, t + idx * 0.075, 0.48, 0.13, idx % 2 === 0 ? 'sine' : 'triangle');
        });
        break;
      }

      case 'boss_spawn':
        if (ev.monsterType === 'stag_boss') {
          this.playBossHorn(t);
        } else {
          this.playTone(540, 920, t, 0.24, 0.11, 'sine');
          this.playTone(760, 1180, t + 0.06, 0.22, 0.07, 'triangle');
        }
        break;

      case 'toast':
        break;
    }
  }

  private playTowerFire(type: StructureType | undefined, t: number): void {
    if (type === 'pumpkin_cannon') {
      this.playTone(175, 56, t, 0.15, 0.22, 'sine');
      this.playNoiseBurst(t, 0.12, 460, 'lowpass', 0.14);
    } else if (type === 'lantern_spire') {
      this.playTone(860, 1340, t, 0.09, 0.11, 'sine');
      this.playTone(1290, 960, t + 0.03, 0.11, 0.07, 'triangle');
    } else {
      // Candle turret & default cozy flame dart
      this.playTone(580, 920, t, 0.06, 0.1, 'sine');
      this.playNoiseBurst(t, 0.035, 1600, 'bandpass', 0.04);
    }
  }

  private playCatPurrAndChirp(t: number, withBonus: boolean): void {
    if (!this.ctx || !this.sfxGain) return;
    const ctx = this.ctx;

    // Warm purr with 26Hz amplitude modulation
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
    purrGain.connect(this.sfxGain);

    purr.start(t);
    mod.start(t);
    purr.stop(t + 0.42);
    mod.stop(t + 0.42);

    // Cute rising "mrrp!" chirp
    this.playTone(430, 710, t + 0.02, 0.11, 0.12, 'sine');
    this.playTone(710, 590, t + 0.12, 0.07, 0.08, 'sine');

    if (withBonus) {
      this.playTone(880, 880, t + 0.16, 0.18, 0.1, 'sine');
      this.playTone(1174.66, 1174.66, t + 0.22, 0.22, 0.11, 'sine');
    }
  }

  private playBossHorn(t: number): void {
    if (!this.ctx || !this.sfxGain) return;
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
      env.connect(this.sfxGain);

      osc.start(t);
      osc.stop(t + 1.0);
    }

    // Eerie high antler shimmer
    this.playTone(880, 830.6, t + 0.15, 0.6, 0.07, 'sine');
  }

  private playTone(
    startFreq: number,
    endFreq: number,
    start: number,
    duration: number,
    volume: number,
    type: OscillatorType,
  ): void {
    if (!this.ctx || !this.sfxGain) return;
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
    env.connect(this.sfxGain);

    osc.start(start);
    osc.stop(start + duration + 0.025);
  }

  private playNoiseBurst(
    start: number,
    duration: number,
    freq: number,
    filterType: BiquadFilterType,
    volume: number,
  ): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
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
    env.connect(this.sfxGain);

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
    this.breezeSource?.disconnect();
    this.breezeFilter?.disconnect();
    this.breezeGain?.disconnect();
    this.breezeLfo?.disconnect();
    this.breezeLfoGain?.disconnect();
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
    this.musicGain = null;
    this.musicFilter = null;
    this.sfxGain = null;
    this.masterCompressor = null;
    this.noiseBuffer = null;
    this.ctx = null;
  }
}
