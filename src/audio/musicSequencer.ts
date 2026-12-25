import type { MoonModifier, Phase, WeatherId, WorldLayer } from '../core/types.ts';
import type { WorldSnapshot } from '../sim/types.ts';
import {
  clampNum,
  DeterministicAudioRng,
  midiToFreq,
  safeDisconnect,
  safeStop,
  setParamTarget,
} from './audioUtils.ts';

// Preserved Rev 2/3 musical identity: cozy autumn F-major / D-minor pentatonic kalimba phrases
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

// All Hallows' Festival warm golden lantern sky-chimes (pentatonic high bells)
const FESTIVAL_CHIME_NOTES: readonly number[] = [81, 84, 86, 89, 93, 86, 84, 81];

// Subterranean Cavern contemplative crystal harmonic tones (D-dorian/minor vault shimmer)
const CAVERN_CRYSTAL_PHRASE: readonly (number | null)[] = [
  62, null, 69, null, 76, null, 74, null, 69, null, 65, null, 69, null, null, null,
];

// Rev 5.0 Spontaneous Bonfire Music Night warm acoustic hearth chords (Dm7 -> Bbmaj7 -> C6 -> Fmaj7)
const BONFIRE_STRUM_CHORDS: readonly (readonly number[])[] = [
  [50, 57, 60, 65], // Dm7
  [46, 53, 57, 62], // Bbmaj7
  [48, 55, 57, 64], // C6
  [53, 57, 60, 64], // Fmaj7
];

export interface MusicSequencerDiagnostics {
  readonly currentPhase: Phase | null;
  readonly activeLayer: WorldLayer;
  readonly weatherId: WeatherId;
  readonly frostOvertoneLevel: number;
  readonly cavernDroneGain: number;
  readonly musicFilterCutoffHz: number;
  readonly stepsPlayed: number;
  readonly bonfireStemActive: boolean;
  readonly bonfireStepsPlayed: number;
}

/**
 * Rev 4.0 Procedural Cozy-Spooky Music Sequencer:
 * - Preserves Rev 3's warm Kalimba Day melody, 3/4 Night celesta/pizzicato waltz,
 *   Dawn Maj7 shimmer, Festival sky-lantern chimes, and stereo warmth cross-feedback delay.
 * - Adds subtle high Frost Celesta overtone shimmer during `moonlit_frost`.
 * - Adds a deep resonant Cavern Crystal Drone & sparse vault chimes when `activeLayer === 1`.
 */
export class MusicSequencer {
  private readonly ctx: AudioContext;
  private readonly musicGain: GainNode;
  private readonly musicFilter: BiquadFilterNode;
  private readonly rng = new DeterministicAudioRng(0x2a8f63c1);

  // Stereo warmth cross-feedback delay on music bus
  private delayLeft: DelayNode | null = null;
  private delayRight: DelayNode | null = null;
  private delayFeedbackL: GainNode | null = null;
  private delayFeedbackR: GainNode | null = null;
  private delayFilter: BiquadFilterNode | null = null;
  private delayWetGain: GainNode | null = null;
  private delayMerger: ChannelMergerNode | null = null;

  // Rev 4.0 Deep Resonant Cavern Crystal Drone (active when activeLayer === 1)
  private droneFundOsc: OscillatorNode | null = null;
  private droneFifthOsc: OscillatorNode | null = null;
  private dronePrismOsc: OscillatorNode | null = null;
  private dronePrismGain: GainNode | null = null;
  private droneFilter: BiquadFilterNode | null = null;
  private droneLfo: OscillatorNode | null = null;
  private droneLfoGain: GainNode | null = null;
  private droneGain: GainNode | null = null;

  private currentPhase: Phase | null = null;
  private activeLayer: WorldLayer = 0;
  private lastWeather: WeatherId = 'golden_autumn';
  private frostOvertoneLevel = 0;
  private targetDroneGain = 0.0001;
  private targetFilterCutoffHz = 3400;

  private stepTimer = 0;
  private dayStep = 0;
  private dayPhraseIndex = 0;
  private nightStep = 0;
  private nightPhraseIndex = 0;
  private dawnStep = 0;
  private cavernStep = 0;
  private festivalStep = 0;
  private stepsPlayed = 0;
  private bonfireStep = 0;
  private bonfireStepsPlayed = 0;
  private bonfireStemActive = false;
  private eventBonfireOverride: boolean | null = null;
  private lastSnapshotEventId: string | null = null;
  private loopsStarted = false;

  constructor(ctx: AudioContext, musicGain: GainNode, musicFilter: BiquadFilterNode) {
    this.ctx = ctx;
    this.musicGain = musicGain;
    this.musicFilter = musicFilter;
    this.initStereoWarmthDelay();
    this.initCavernCrystalDrone();
  }

  private initStereoWarmthDelay(): void {
    const ctx = this.ctx;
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

      this.musicGain.connect(damping);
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

      wetGain.connect(this.musicFilter);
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

  private initCavernCrystalDrone(): void {
    const ctx = this.ctx;
    try {
      // Warm resonant D2 fundamental + A2 fifth + delicate F#4 crystal prism harmonic
      const fund = ctx.createOscillator();
      fund.type = 'sine';
      fund.frequency.value = 73.42; // D2

      const fifth = ctx.createOscillator();
      fifth.type = 'triangle';
      fifth.frequency.value = 110.0; // A2

      const prism = ctx.createOscillator();
      prism.type = 'sine';
      prism.frequency.value = 369.99; // F#4 crystalline shimmer

      const prismGain = ctx.createGain();
      prismGain.gain.value = 0.14;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 420;
      filter.Q.value = 1.6;

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.085; // Slow cavern harmonic breathing

      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 140;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      const droneGain = ctx.createGain();
      droneGain.gain.value = 0.0001;

      fund.connect(filter);
      fifth.connect(filter);
      prism.connect(prismGain);
      prismGain.connect(filter);

      filter.connect(droneGain);
      droneGain.connect(this.musicGain);

      this.droneFundOsc = fund;
      this.droneFifthOsc = fifth;
      this.dronePrismOsc = prism;
      this.dronePrismGain = prismGain;
      this.droneFilter = filter;
      this.droneLfo = lfo;
      this.droneLfoGain = lfoGain;
      this.droneGain = droneGain;
    } catch {
      // Safe fallback
    }
  }

  /**
   * Starts continuous Cavern Crystal Drone oscillators once `AudioContext.state === 'running'`.
   * Strictly idempotent; prevents browser autoplay warnings prior to user gesture activation.
   */
  public startLoops(): void {
    if (this.loopsStarted) return;
    this.loopsStarted = true;
    const startOsc = (osc: OscillatorNode | null): void => {
      if (!osc) return;
      try {
        osc.start();
      } catch {
        // Ignore already started or closed context
      }
    };
    startOsc(this.droneFundOsc);
    startOsc(this.droneFifthOsc);
    startOsc(this.dronePrismOsc);
    startOsc(this.droneLfo);
  }

  /**
   * Explicitly engages or releases the Spontaneous Bonfire Music Night acoustic hearth
   * percussion & strum stem in response to `'event:started'` / `'event:ended'`.
   */
  public setBonfireMusicNightActive(active: boolean): void {
    this.eventBonfireOverride = active;
    if (active && this.activeLayer === 0) {
      this.bonfireStemActive = true;
    } else if (!active) {
      this.bonfireStemActive = false;
    }
  }

  /**
   * Advances procedural musical phrases, Frost Celesta shimmer, Bonfire Music Night acoustic stem,
   * and Cavern Crystal Drone smoothly.
   */
  public update(
    snapshot: WorldSnapshot,
    dt: number,
    now: number,
    musicEnabled: boolean,
  ): void {
    const phase = snapshot.phase;
    const layer: WorldLayer = snapshot.activeLayer === 1 ? 1 : 0;
    const weather = snapshot.weather;
    const weatherId: WeatherId = weather?.current ?? 'golden_autumn';
    const rawFrost = weather?.frostIntensity ?? 0;
    const snapEventId = snapshot.activeEvent?.id ?? null;

    if (snapEventId !== this.lastSnapshotEventId) {
      this.lastSnapshotEventId = snapEventId;
      this.eventBonfireOverride = null;
    }
    const bonfireNight =
      layer === 0 &&
      (snapEventId === 'bonfire_music_night' || this.eventBonfireOverride === true);
    this.bonfireStemActive = bonfireNight;

    this.lastWeather = weatherId;
    this.frostOvertoneLevel =
      weatherId === 'moonlit_frost'
        ? Math.max(0.75, clampNum(rawFrost, 0, 1))
        : clampNum(rawFrost, 0, 1);

    const phaseChanged = this.currentPhase !== phase;
    const layerChanged = this.activeLayer !== layer;

    if (phaseChanged) {
      this.currentPhase = phase;
      this.stepTimer = 0.35;
      if (phase === 'night') {
        this.nightStep = 0;
      } else if (phase === 'day' || phase === 'dusk') {
        this.dayStep = 0;
      } else {
        this.dawnStep = 0;
      }
    }

    if (layerChanged) {
      this.activeLayer = layer;
      if (layer === 1) {
        this.cavernStep = 0;
        this.stepTimer = Math.min(this.stepTimer, 0.45);
      }
    }

    // Update music low-pass filter cutoff for phase, frost brightness, bonfire warmth, and cavern warmth
    const baseCutoff =
      phase === 'day' ? 3250 : phase === 'night' ? 3900 : phase === 'dusk' ? 3050 : 2850;
    const frostLift = this.frostOvertoneLevel * 750;
    const bonfireLift = bonfireNight ? 260 : 0;
    const targetCutoff = layer === 1 ? 2450 : baseCutoff + frostLift + bonfireLift;
    if (phaseChanged || layerChanged || Math.abs(targetCutoff - this.targetFilterCutoffHz) > 40) {
      this.targetFilterCutoffHz = targetCutoff;
      setParamTarget(this.musicFilter.frequency, targetCutoff, now, 0.45);
    }

    // Smoothly engage/disengage deep resonant Cavern Crystal Drone when activeLayer === 1
    const desiredDrone = layer === 1 && musicEnabled ? 0.052 : 0.0001;
    if (Math.abs(desiredDrone - this.targetDroneGain) > 0.0005 || layerChanged) {
      this.targetDroneGain = desiredDrone;
      setParamTarget(this.droneGain?.gain, desiredDrone, now, 0.45);
    }

    if (!musicEnabled) return;

    this.stepTimer -= dt;
    if (this.stepTimer > 0) return;

    const scheduleTime = now + 0.02;
    this.stepsPlayed += 1;

    if (layer === 1) {
      this.playCavernCrystalStep(scheduleTime);
      this.stepTimer = 0.88;
      return;
    }

    if (bonfireNight) {
      this.playBonfireAcousticStemStep(scheduleTime);
    }

    if (phase === 'day' || phase === 'dusk') {
      this.playDayMusicStep(scheduleTime, snapshot.moonModifier);
      this.stepTimer = phase === 'dusk' ? 0.6 : 0.54;
    } else if (phase === 'night') {
      this.playNightWaltzStep(scheduleTime, snapshot.moonModifier);
      this.stepTimer = 0.34;
    } else {
      this.playDawnShimmerStep(scheduleTime);
      this.stepTimer = 1.05;
    }
  }

  private playDayMusicStep(time: number, moonModifier: MoonModifier): void {
    const phrase = DAY_MELODY_PHRASES[this.dayPhraseIndex % DAY_MELODY_PHRASES.length];
    const step = this.dayStep % phrase.length;
    const note = phrase[step];

    if (step % 4 === 0) {
      const barIdx = Math.floor(step / 4) % DAY_BASS_ROOTS.length;
      this.playKalimbaVoice(midiToFreq(DAY_BASS_ROOTS[barIdx]), time, 0.065, 0.95, true);
    }
    if (note !== null) {
      const freq = midiToFreq(note);
      this.playKalimbaVoice(freq, time, 0.075, 0.72, false);
      if (step === 0 || step === 8) {
        this.playKalimbaVoice(midiToFreq(note - 5), time + 0.03, 0.032, 0.65, false);
      }
      if (this.frostOvertoneLevel >= 0.35 && step % 2 === 0) {
        this.playFrostCelestaOvertone(freq, time + 0.015, this.frostOvertoneLevel * 0.032);
      }
    }

    if (moonModifier === 'all_hallows' && step % 4 === 2) {
      this.playFestivalChime(time + 0.04);
    }

    this.dayStep += 1;
    if (this.dayStep >= phrase.length) {
      this.dayStep = 0;
      this.dayPhraseIndex = (this.dayPhraseIndex + 1) % DAY_MELODY_PHRASES.length;
    }
  }

  private playNightWaltzStep(time: number, moonModifier: MoonModifier): void {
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
      const freq = midiToFreq(melMidi);
      this.playCelestaVoice(freq, time, 0.055, 0.62);
      if (this.frostOvertoneLevel >= 0.35) {
        this.playFrostCelestaOvertone(freq, time + 0.012, this.frostOvertoneLevel * 0.036);
      }
    }

    // All Hallows' Festival sky-lantern bell sparkle on bar peaks
    if (moonModifier === 'all_hallows' && beatInBar === 0 && bar % 2 === 0) {
      this.playFestivalChime(time + 0.025);
    }

    this.nightStep += 1;
    if (this.nightStep >= 12) {
      this.nightStep = 0;
      this.nightPhraseIndex = (this.nightPhraseIndex + 1) % NIGHT_WALTZ_MELODIES.length;
    }
  }

  private playDawnShimmerStep(time: number): void {
    const midi = DAWN_ARPEGGIO[this.dawnStep % DAWN_ARPEGGIO.length];
    const freq = midiToFreq(midi);
    this.playKalimbaVoice(freq, time, 0.05, 1.15, false);
    if (this.frostOvertoneLevel >= 0.35) {
      this.playFrostCelestaOvertone(freq, time + 0.03, this.frostOvertoneLevel * 0.028);
    }
    this.dawnStep += 1;
  }

  private playCavernCrystalStep(time: number): void {
    const step = this.cavernStep % CAVERN_CRYSTAL_PHRASE.length;
    const midi = CAVERN_CRYSTAL_PHRASE[step];
    if (midi !== null) {
      const freq = midiToFreq(midi);
      this.playCelestaVoice(freq, time, 0.042, 1.35);
      // Shimmering fifth glass harmonic echoing softly through the cavern vault
      if (step % 4 === 0) {
        this.playFrostCelestaOvertone(freq * 1.5, time + 0.045, 0.022);
      }
    }
    this.cavernStep += 1;
  }

  /**
   * Rev 5.0 Spontaneous Bonfire Music Night stem:
   * Layers gentle folk acoustic guitar/lute chord strums + warm hand-drum hearth pulse.
   */
  private playBonfireAcousticStemStep(time: number): void {
    const step = this.bonfireStep % 8;
    const chordIdx = Math.floor(this.bonfireStep / 4) % BONFIRE_STRUM_CHORDS.length;
    const chord = BONFIRE_STRUM_CHORDS[chordIdx];

    // Warm hand-drum / bodhrán pulse on beats 0 & 4, soft wooden rim tap on 2 & 6
    if (step === 0 || step === 4) {
      this.playHearthDrumPulse(time, true);
    } else if (step === 2 || step === 6) {
      this.playHearthDrumPulse(time, false);
    }

    // Plucked acoustic hearth chord strum on beats 0 & 3 (gentle syncopated folk sway)
    if (step === 0 || step === 3 || step === 6) {
      const downward = step !== 3;
      const amp = step === 0 ? 0.036 : 0.024;
      this.playAcousticHearthStrum(chord, time, amp, downward);
    }

    this.bonfireStep += 1;
    this.bonfireStepsPlayed += 1;
  }

  private playAcousticHearthStrum(
    chordMidi: readonly number[],
    time: number,
    volume: number,
    downward: boolean,
  ): void {
    const ctx = this.ctx;
    const count = chordMidi.length;
    for (let i = 0; i < count; i++) {
      const idx = downward ? i : count - 1 - i;
      const freq = midiToFreq(chordMidi[idx]);
      const start = time + i * 0.014;
      const dur = 0.52 + i * 0.04;

      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq * 1.004, start);
      osc.frequency.exponentialRampToValueAtTime(freq, start + 0.02);

      const bodyFilter = ctx.createBiquadFilter();
      bodyFilter.type = 'lowpass';
      bodyFilter.frequency.setValueAtTime(Math.min(2600, freq * 4.2), start);
      bodyFilter.frequency.exponentialRampToValueAtTime(Math.max(320, freq * 1.3), start + dur);
      bodyFilter.Q.value = 0.85;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, start);
      env.gain.linearRampToValueAtTime(volume, start + 0.008);
      env.gain.exponentialRampToValueAtTime(0.0001, start + dur);

      osc.connect(bodyFilter);
      bodyFilter.connect(env);
      env.connect(this.musicGain);

      osc.start(start);
      osc.stop(start + dur + 0.025);
    }
  }

  private playHearthDrumPulse(time: number, accent: boolean): void {
    const ctx = this.ctx;
    const dur = accent ? 0.16 : 0.075;
    const osc = ctx.createOscillator();
    osc.type = accent ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(accent ? 112 : 245, time);
    osc.frequency.exponentialRampToValueAtTime(accent ? 62 : 148, time + dur);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(accent ? 0.068 : 0.032, time + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(env);
    env.connect(this.musicGain);

    osc.start(time);
    osc.stop(time + dur + 0.02);
  }

  private playFestivalChime(time: number): void {
    const midi = FESTIVAL_CHIME_NOTES[this.festivalStep % FESTIVAL_CHIME_NOTES.length];
    this.festivalStep += 1;
    const freq = midiToFreq(midi);
    this.playCelestaVoice(freq, time, 0.038, 0.78);
  }

  private playFrostCelestaOvertone(baseFreq: number, time: number, volume: number): void {
    const ctx = this.ctx;
    const hiFreq = clampNum(baseFreq * 2.0, 260, 4200);
    const shimmerFreq = clampNum(baseFreq * 3.004, 390, 5600);
    const dur = 0.52 + this.rng.next() * 0.16;

    const hi = ctx.createOscillator();
    hi.type = 'sine';
    hi.frequency.setValueAtTime(hiFreq, time);

    const shimmer = ctx.createOscillator();
    shimmer.type = 'sine';
    shimmer.frequency.setValueAtTime(shimmerFreq, time);

    const shimmerGain = ctx.createGain();
    shimmerGain.gain.setValueAtTime(0.0001, time);
    shimmerGain.gain.linearRampToValueAtTime(volume * 0.36, time + 0.004);
    shimmerGain.gain.exponentialRampToValueAtTime(0.0001, time + dur * 0.48);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(volume, time + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    hi.connect(env);
    shimmer.connect(shimmerGain);
    shimmerGain.connect(this.musicGain);
    env.connect(this.musicGain);

    hi.start(time);
    shimmer.start(time);
    hi.stop(time + dur + 0.03);
    shimmer.stop(time + dur * 0.52 + 0.03);
  }

  private playKalimbaVoice(
    freq: number,
    time: number,
    volume: number,
    duration: number,
    warmBass: boolean,
  ): void {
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

  public getDiagnostics(): MusicSequencerDiagnostics {
    return {
      currentPhase: this.currentPhase,
      activeLayer: this.activeLayer,
      weatherId: this.lastWeather,
      frostOvertoneLevel: this.frostOvertoneLevel,
      cavernDroneGain: this.targetDroneGain,
      musicFilterCutoffHz: this.targetFilterCutoffHz,
      stepsPlayed: this.stepsPlayed,
      bonfireStemActive: this.bonfireStemActive,
      bonfireStepsPlayed: this.bonfireStepsPlayed,
    };
  }

  public dispose(): void {
    if (this.loopsStarted) {
      safeStop(this.droneFundOsc);
      safeStop(this.droneFifthOsc);
      safeStop(this.dronePrismOsc);
      safeStop(this.droneLfo);
      this.loopsStarted = false;
    }

    safeDisconnect(this.droneFundOsc);
    safeDisconnect(this.droneFifthOsc);
    safeDisconnect(this.dronePrismOsc);
    safeDisconnect(this.dronePrismGain);
    safeDisconnect(this.droneFilter);
    safeDisconnect(this.droneLfo);
    safeDisconnect(this.droneLfoGain);
    safeDisconnect(this.droneGain);

    safeDisconnect(this.delayLeft);
    safeDisconnect(this.delayRight);
    safeDisconnect(this.delayFeedbackL);
    safeDisconnect(this.delayFeedbackR);
    safeDisconnect(this.delayFilter);
    safeDisconnect(this.delayWetGain);
    safeDisconnect(this.delayMerger);

    this.droneFundOsc = null;
    this.droneFifthOsc = null;
    this.dronePrismOsc = null;
    this.dronePrismGain = null;
    this.droneFilter = null;
    this.droneLfo = null;
    this.droneLfoGain = null;
    this.droneGain = null;
    this.delayLeft = null;
    this.delayRight = null;
    this.delayFeedbackL = null;
    this.delayFeedbackR = null;
    this.delayFilter = null;
    this.delayWetGain = null;
    this.delayMerger = null;
  }
}
