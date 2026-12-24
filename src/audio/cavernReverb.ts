import type { WorldLayer } from '../core/types.ts';
import type { WorldSnapshot } from '../sim/types.ts';
import { CAVERN_BIOME_INDEX_TO_ID } from '../world/types.ts';
import {
  clampNum,
  DeterministicAudioRng,
  safeDisconnect,
  safeStop,
  setParamTarget,
} from './audioUtils.ts';

export const SURFACE_OCCLUSION_HZ = 18000;
export const CAVERN_OCCLUSION_HZ = 180;
export const SURFACE_REVERB_WET = 0.0001;
export const CAVERN_REVERB_WET = 0.36;
export const SURFACE_REVERB_DRY = 1.0;
export const CAVERN_REVERB_DRY = 0.86;
export const CAVERN_IR_DURATION_SEC = 1.85;
export const CAVERN_IR_SEED = 0xc4febabe;

const EARLY_TAP_DELAYS_MS: readonly number[] = [18, 31, 47, 68, 92];
const EARLY_TAP_GAINS: readonly number[] = [0.46, 0.36, 0.28, 0.21, 0.16];

/**
 * Procedurally synthesizes a deterministic stereo vaulted-cavern impulse response AudioBuffer.
 * Zero external `.wav` files, strictly deterministic seeded PRNG.
 */
export function createSyntheticCavernImpulseResponse(
  ctx: AudioContext,
  durationSec = CAVERN_IR_DURATION_SEC,
  seed = CAVERN_IR_SEED,
): AudioBuffer {
  const sampleRate = Math.max(8000, Math.min(96000, ctx.sampleRate || 44100));
  const clampedDur = clampNum(durationSec, 0.25, 4.0);
  const length = Math.max(1, Math.floor(sampleRate * clampedDur));
  const buffer = ctx.createBuffer(2, length, sampleRate);

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    const rng = new DeterministicAudioRng(ch === 0 ? seed : seed ^ 0x9e3779b9);

    // 1. Diffuse stone tail with exponential decay and 1-pole high-frequency absorption
    let lpState = 0;
    let peak = 0.0001;
    for (let i = 0; i < length; i++) {
      const tSec = i / sampleRate;
      const tNorm = i / length;
      const envelope = Math.pow(1 - tNorm, 1.85) * Math.exp(-tSec * 2.75);
      const raw = rng.nextSigned();
      // Dampened stone absorption (softer highs as decay tail progresses)
      const damp = 0.24 + 0.34 * (1 - tNorm);
      lpState = lpState * (1 - damp) + raw * damp;
      const sample = lpState * envelope;
      data[i] = sample;
      const absVal = Math.abs(sample);
      if (absVal > peak) peak = absVal;
    }

    // 2. Discrete vaulted stone early reflections with subtle stereo decorrelation
    for (let k = 0; k < EARLY_TAP_DELAYS_MS.length; k++) {
      const spreadMs = ch === 0 ? 0 : (k % 2 === 0 ? 2.4 : -1.9);
      const tapIdx = Math.floor(((EARLY_TAP_DELAYS_MS[k] + spreadMs) / 1000) * sampleRate);
      if (tapIdx >= 0 && tapIdx < length) {
        const sign = (k + ch) % 2 === 0 ? 1 : -1;
        const tapVal = EARLY_TAP_GAINS[k] * sign * peak * 2.2;
        data[tapIdx] += tapVal;
        if (tapIdx + 1 < length) data[tapIdx + 1] += tapVal * 0.45;
        if (tapIdx + 2 < length) data[tapIdx + 2] += tapVal * 0.2;
      }
    }

    // 3. Normalize safely to <= 0.82 so wet reverb bus never clips
    let finalPeak = 0.0001;
    for (let i = 0; i < length; i++) {
      const a = Math.abs(data[i]);
      if (a > finalPeak) finalPeak = a;
    }
    const normScale = 0.82 / finalPeak;
    for (let i = 0; i < length; i++) {
      data[i] = clampNum(data[i] * normScale, -1, 1);
    }
  }

  return buffer;
}

export interface CavernAcousticDiagnostics {
  readonly activeLayer: WorldLayer;
  readonly occlusionCutoffHz: number;
  readonly surfaceOcclusionGain: number;
  readonly reverbWetGain: number;
  readonly reverbDryGain: number;
  readonly musicReverbSendGain: number;
  readonly hasConvolver: boolean;
  readonly irSampleLength: number;
  readonly dripsScheduled: number;
}

/**
 * Rev 4.0 Subterranean Cavern Acoustic Bus:
 * - Surface-storm `180 Hz` low-pass occlusion filter smoothly engaging on `activeLayer === 1`
 * - Procedural deterministic `ConvolverNode` reverb (zero `.wav` files, deterministic PRNG)
 * - Parallel wet/dry reverb mix for SFX & Music when underground
 * - Echoing subterranean water-drip generator & gentle crystal-vault stone air bed
 */
export class CavernAcousticBus {
  private readonly ctx: AudioContext;
  private readonly rng = new DeterministicAudioRng(0x7c3a19d5);

  // Surface outdoor occlusion chain: surfaceInput -> surfaceOcclusionFilter -> surfaceOcclusionGain -> ambienceBus
  private readonly surfaceInputGain: GainNode;
  private readonly surfaceOcclusionFilter: BiquadFilterNode;
  private readonly surfaceOcclusionGain: GainNode;

  // Parallel Wet/Dry Reverb chain for SFX & Music
  private readonly reverbDryGain: GainNode;
  private readonly reverbSendGain: GainNode;
  private readonly musicReverbSendGain: GainNode;
  private readonly convolver: ConvolverNode | null;
  private readonly fallbackDelay: DelayNode | null;
  private readonly fallbackFeedback: GainNode | null;
  private readonly reverbToneFilter: BiquadFilterNode;
  private readonly reverbWetGain: GainNode;
  private readonly irBuffer: AudioBuffer | null;

  // Subterranean ambient stone air & subtle crystal resonance bed
  private readonly ambienceDest: AudioNode;
  private cavernAirSource: AudioBufferSourceNode | null = null;
  private cavernAirFilter: BiquadFilterNode | null = null;
  private cavernAirGain: GainNode | null = null;

  private crystalHumOsc: OscillatorNode | null = null;
  private crystalHumFilter: BiquadFilterNode | null = null;
  private crystalHumGain: GainNode | null = null;

  private activeLayer: WorldLayer = 0;
  private targetOcclusionHz = SURFACE_OCCLUSION_HZ;
  private targetSurfaceGain = 1.0;
  private targetWetGain = SURFACE_REVERB_WET;
  private targetDryGain = SURFACE_REVERB_DRY;
  private targetMusicSendGain = 0.0001;

  private dripTimer = 1.6;
  private dripsScheduled = 0;
  private loopsStarted = false;

  constructor(
    ctx: AudioContext,
    masterDest: AudioNode,
    ambienceDest: AudioNode,
    pinkNoiseBuffer: AudioBuffer | null,
  ) {
    this.ctx = ctx;
    this.ambienceDest = ambienceDest;

    // 1. Surface storm occlusion bus (open 18 kHz on Surface, muffled 180 Hz in Cavern)
    this.surfaceInputGain = ctx.createGain();
    this.surfaceInputGain.gain.value = 1.0;

    this.surfaceOcclusionFilter = ctx.createBiquadFilter();
    this.surfaceOcclusionFilter.type = 'lowpass';
    this.surfaceOcclusionFilter.frequency.value = SURFACE_OCCLUSION_HZ;
    this.surfaceOcclusionFilter.Q.value = 0.7;

    this.surfaceOcclusionGain = ctx.createGain();
    this.surfaceOcclusionGain.gain.value = 1.0;

    this.surfaceInputGain.connect(this.surfaceOcclusionFilter);
    this.surfaceOcclusionFilter.connect(this.surfaceOcclusionGain);
    this.surfaceOcclusionGain.connect(ambienceDest);

    // 2. Parallel Dry + Procedural Convolver Wet Bus
    this.reverbDryGain = ctx.createGain();
    this.reverbDryGain.gain.value = SURFACE_REVERB_DRY;
    this.reverbDryGain.connect(masterDest);

    this.reverbSendGain = ctx.createGain();
    this.reverbSendGain.gain.value = 1.0;

    this.musicReverbSendGain = ctx.createGain();
    this.musicReverbSendGain.gain.value = 0.0001;
    this.musicReverbSendGain.connect(this.reverbSendGain);

    this.reverbToneFilter = ctx.createBiquadFilter();
    this.reverbToneFilter.type = 'lowpass';
    this.reverbToneFilter.frequency.value = 2600;
    this.reverbToneFilter.Q.value = 0.6;

    this.reverbWetGain = ctx.createGain();
    this.reverbWetGain.gain.value = SURFACE_REVERB_WET;
    this.reverbToneFilter.connect(this.reverbWetGain);
    this.reverbWetGain.connect(masterDest);

    // Build deterministic synthetic impulse-response ConvolverNode (fallback gracefully if absent in minimal mocks)
    if (typeof ctx.createConvolver === 'function') {
      const convolver = ctx.createConvolver();
      const ir = createSyntheticCavernImpulseResponse(ctx);
      convolver.normalize = true;
      convolver.buffer = ir;
      this.reverbSendGain.connect(convolver);
      convolver.connect(this.reverbToneFilter);
      this.convolver = convolver;
      this.irBuffer = ir;
      this.fallbackDelay = null;
      this.fallbackFeedback = null;
    } else {
      this.convolver = null;
      this.irBuffer = null;
      let delay: DelayNode | null = null;
      let fb: GainNode | null = null;
      try {
        delay = ctx.createDelay(0.5);
        delay.delayTime.value = 0.14;
        fb = ctx.createGain();
        fb.gain.value = 0.34;
        this.reverbSendGain.connect(delay);
        delay.connect(fb);
        fb.connect(delay);
        delay.connect(this.reverbToneFilter);
      } catch {
        this.reverbSendGain.connect(this.reverbToneFilter);
      }
      this.fallbackDelay = delay;
      this.fallbackFeedback = fb;
    }

    // 3. Subterranean air hush & Witchstone resonance beds
    this.initCavernBeds(pinkNoiseBuffer);
  }

  private initCavernBeds(pinkNoiseBuffer: AudioBuffer | null): void {
    if (pinkNoiseBuffer) {
      try {
        const src = this.ctx.createBufferSource();
        src.buffer = pinkNoiseBuffer;
        src.loop = true;

        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = 145;
        filter.Q.value = 1.4;

        const gain = this.ctx.createGain();
        gain.gain.value = 0.0001;

        src.connect(filter);
        filter.connect(gain);
        gain.connect(this.ambienceDest);

        this.cavernAirSource = src;
        this.cavernAirFilter = filter;
        this.cavernAirGain = gain;
      } catch {
        // Optional bed
      }
    }

    try {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = 220.0; // Warm A3 subterranean crystal overtone

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 260;
      filter.Q.value = 2.0;

      const gain = this.ctx.createGain();
      gain.gain.value = 0.0001;

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.ambienceDest);

      this.crystalHumOsc = osc;
      this.crystalHumFilter = filter;
      this.crystalHumGain = gain;
    } catch {
      // Optional bed
    }
  }

  /**
   * Starts continuous subterranean air/crystal beds once AudioContext is strictly `'running'`.
   * Idempotent; prevents browser autoplay warnings on suspended/non-gesture contexts.
   */
  public startLoops(): void {
    if (this.loopsStarted) return;
    this.loopsStarted = true;
    try {
      this.cavernAirSource?.start(0, 0.27);
    } catch {
      // Ignore already started or closed context
    }
    try {
      this.crystalHumOsc?.start();
    } catch {
      // Ignore already started or closed context
    }
  }

  public getSurfaceOcclusionInput(): AudioNode {
    return this.surfaceInputGain;
  }

  public getSfxDryInput(): AudioNode {
    return this.reverbDryGain;
  }

  public getSfxReverbSendInput(): AudioNode {
    return this.reverbSendGain;
  }

  public getMusicReverbSendInput(): AudioNode {
    return this.musicReverbSendGain;
  }

  /**
   * Smoothly transitions acoustic occlusion & cavern reverb mix between Surface (0) and Cavern (1).
   */
  public setLayer(layer: WorldLayer, now: number): void {
    const nextLayer: WorldLayer = layer === 1 ? 1 : 0;
    this.activeLayer = nextLayer;

    if (nextLayer === 1) {
      this.targetOcclusionHz = CAVERN_OCCLUSION_HZ;
      this.targetSurfaceGain = 0.56;
      this.targetWetGain = CAVERN_REVERB_WET;
      this.targetDryGain = CAVERN_REVERB_DRY;
      this.targetMusicSendGain = 0.22;
      setParamTarget(this.surfaceOcclusionFilter.frequency, CAVERN_OCCLUSION_HZ, now, 0.24);
      setParamTarget(this.surfaceOcclusionFilter.Q, 1.1, now, 0.24);
      setParamTarget(this.surfaceOcclusionGain.gain, this.targetSurfaceGain, now, 0.26);
      setParamTarget(this.reverbWetGain.gain, this.targetWetGain, now, 0.22);
      setParamTarget(this.reverbDryGain.gain, this.targetDryGain, now, 0.22);
      setParamTarget(this.musicReverbSendGain.gain, this.targetMusicSendGain, now, 0.28);
    } else {
      this.targetOcclusionHz = SURFACE_OCCLUSION_HZ;
      this.targetSurfaceGain = 1.0;
      this.targetWetGain = SURFACE_REVERB_WET;
      this.targetDryGain = SURFACE_REVERB_DRY;
      this.targetMusicSendGain = 0.0001;
      setParamTarget(this.surfaceOcclusionFilter.frequency, SURFACE_OCCLUSION_HZ, now, 0.26);
      setParamTarget(this.surfaceOcclusionFilter.Q, 0.7, now, 0.26);
      setParamTarget(this.surfaceOcclusionGain.gain, this.targetSurfaceGain, now, 0.24);
      setParamTarget(this.reverbWetGain.gain, this.targetWetGain, now, 0.25);
      setParamTarget(this.reverbDryGain.gain, this.targetDryGain, now, 0.25);
      setParamTarget(this.musicReverbSendGain.gain, this.targetMusicSendGain, now, 0.25);
    }
  }

  /**
   * Updates cavern acoustic parameters, subterranean stone air, crystal hum, and echoing cave water drips.
   */
  public update(
    snapshot: WorldSnapshot,
    dt: number,
    now: number,
    cameraX: number,
    cameraY: number,
    ambienceEnabled: boolean,
    ambienceVolume: number,
    onDrip?: (pan: number) => void,
  ): void {
    const desiredLayer: WorldLayer = snapshot.activeLayer === 1 ? 1 : 0;
    if (desiredLayer !== this.activeLayer) {
      this.setLayer(desiredLayer, now);
    }

    // Sample subterranean biome & water seepage around camera when underground
    let nearWater = false;
    let inCrystalZone = false;
    const cavern = snapshot.cavern;
    if (desiredLayer === 1 && cavern && cavern.width > 0 && cavern.height > 0) {
      const tx = clampNum(Math.floor(cameraX), 0, cavern.width - 1);
      const ty = clampNum(Math.floor(cameraY), 0, cavern.height - 1);
      const idx = ty * cavern.width + tx;
      const biomeId = CAVERN_BIOME_INDEX_TO_ID[cavern.biomeIndex[idx] ?? 0];
      nearWater = (cavern.waterDepth[idx] ?? 0) > 0.04 || biomeId === 'thermal_spring';
      inCrystalZone = biomeId === 'crystal_grotto' || biomeId === 'deepheart_sanctum';
    }

    if (this.cavernAirGain) {
      const targetAir = desiredLayer === 1 && ambienceEnabled ? 0.042 : 0.0001;
      setParamTarget(this.cavernAirGain.gain, targetAir, now, 0.35);
    }
    if (this.crystalHumGain) {
      const targetCrystal =
        desiredLayer === 1 && ambienceEnabled ? (inCrystalZone ? 0.019 : 0.007) : 0.0001;
      setParamTarget(this.crystalHumGain.gain, targetCrystal, now, 0.55);
    }

    // Echoing subterranean water-drip generator when inside caverns
    if (desiredLayer === 1 && ambienceEnabled && ambienceVolume > 0.01) {
      this.dripTimer -= dt;
      if (this.dripTimer <= 0) {
        const rainSeep = snapshot.weather ? clampNum(snapshot.weather.rainIntensity, 0, 1) : 0;
        const speedBoost = (nearWater ? 0.65 : 1.0) * (1 - rainSeep * 0.42);
        this.dripTimer = this.rng.range(1.4, 3.8) * Math.max(0.45, speedBoost);

        const pan = this.rng.range(-0.68, 0.68);
        this.scheduleCaveDrip(now + 0.02, pan, ambienceVolume);
        onDrip?.(pan);
      }
    }
  }

  /**
   * Synthesizes a single liquid subterranean water droplet echoed through the cavern convolver.
   */
  public scheduleCaveDrip(time: number, pan: number, ambienceScale = 0.75): void {
    const ctx = this.ctx;
    const baseFreq = this.rng.range(980, 1820);
    const dur = this.rng.range(0.036, 0.062);
    const vol = this.rng.range(0.032, 0.065) * clampNum(ambienceScale, 0.1, 1);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseFreq, time);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.42, time + dur);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(vol, time + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    let outNode: AudioNode = env;
    if (typeof ctx.createStereoPanner === 'function') {
      try {
        const panner = ctx.createStereoPanner();
        panner.pan.value = clampNum(pan, -0.8, 0.8);
        env.connect(panner);
        outNode = panner;
      } catch {
        outNode = env;
      }
    }

    osc.connect(env);
    // Dry droplet goes through ambience bus; wet echo feeds the cavern convolver scaled by ambienceVolume
    outNode.connect(this.ambienceDest);
    outNode.connect(this.reverbSendGain);

    osc.start(time);
    osc.stop(time + dur + 0.02);
    this.dripsScheduled += 1;
  }

  public getDiagnostics(): CavernAcousticDiagnostics {
    return {
      activeLayer: this.activeLayer,
      occlusionCutoffHz: this.targetOcclusionHz,
      surfaceOcclusionGain: this.targetSurfaceGain,
      reverbWetGain: this.targetWetGain,
      reverbDryGain: this.targetDryGain,
      musicReverbSendGain: this.targetMusicSendGain,
      hasConvolver: this.convolver !== null,
      irSampleLength: this.irBuffer?.length ?? 0,
      dripsScheduled: this.dripsScheduled,
    };
  }

  public getOcclusionFilterNode(): BiquadFilterNode {
    return this.surfaceOcclusionFilter;
  }

  public getReverbWetGainNode(): GainNode {
    return this.reverbWetGain;
  }

  public getReverbDryGainNode(): GainNode {
    return this.reverbDryGain;
  }

  public getImpulseResponseBuffer(): AudioBuffer | null {
    return this.irBuffer;
  }

  public dispose(): void {
    if (this.loopsStarted) {
      safeStop(this.cavernAirSource);
      safeStop(this.crystalHumOsc);
      this.loopsStarted = false;
    }

    safeDisconnect(this.cavernAirSource);
    safeDisconnect(this.cavernAirFilter);
    safeDisconnect(this.cavernAirGain);
    safeDisconnect(this.crystalHumOsc);
    safeDisconnect(this.crystalHumFilter);
    safeDisconnect(this.crystalHumGain);

    safeDisconnect(this.surfaceInputGain);
    safeDisconnect(this.surfaceOcclusionFilter);
    safeDisconnect(this.surfaceOcclusionGain);

    safeDisconnect(this.reverbDryGain);
    safeDisconnect(this.musicReverbSendGain);
    safeDisconnect(this.reverbSendGain);
    safeDisconnect(this.convolver);
    safeDisconnect(this.fallbackDelay);
    safeDisconnect(this.fallbackFeedback);
    safeDisconnect(this.reverbToneFilter);
    safeDisconnect(this.reverbWetGain);

    this.cavernAirSource = null;
    this.cavernAirFilter = null;
    this.cavernAirGain = null;
    this.crystalHumOsc = null;
    this.crystalHumFilter = null;
    this.crystalHumGain = null;
  }
}
