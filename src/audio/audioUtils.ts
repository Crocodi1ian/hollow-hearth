import type { AudioPrefs } from '../platform/types.ts';

export const DEFAULT_AUDIO_PREFS: AudioPrefs = {
  musicMuted: false,
  sfxMuted: false,
  ambienceMuted: false,
  musicVolume: 0.72,
  sfxVolume: 0.8,
  ambienceVolume: 0.75,
};

export interface AudioCueTrace {
  readonly tag: string;
  readonly pan: number;
  readonly detail?: string;
  readonly scheduledDelaySec?: number;
}

export function clampNum(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Lightweight deterministic xorshift32 PRNG for fully seeded procedural synthesis,
 * impulse responses, and organic acoustic timing jitter.
 */
export class DeterministicAudioRng {
  private state: number;

  constructor(seed: number) {
    this.state = (seed | 0) === 0 ? 0x6d2b79f5 : seed | 0;
  }

  /** Returns deterministic float in [0, 1). */
  public next(): number {
    let x = this.state | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.state = x | 0;
    return (x >>> 0) / 4294967296;
  }

  /** Returns deterministic float in [-1, 1). */
  public nextSigned(): number {
    return this.next() * 2 - 1;
  }

  /** Returns deterministic float in [min, max). */
  public range(min: number, max: number): number {
    return min + this.next() * (max - min);
  }
}

export function setParamTarget(
  param: AudioParam | undefined,
  target: number,
  now: number,
  timeConstant: number,
): void {
  if (!param) return;
  const safeVal = Number.isFinite(target) ? target : 0;
  if (typeof param.setTargetAtTime === 'function') {
    param.setTargetAtTime(safeVal, now, Math.max(0.005, timeConstant));
  } else {
    param.value = safeVal;
  }
}

export function safeStop(node: { stop: () => void } | null | undefined): void {
  if (!node) return;
  try {
    node.stop();
  } catch {
    // Ignore already stopped or unstarted nodes
  }
}

export function safeDisconnect(node: AudioNode | null | undefined): void {
  if (!node) return;
  try {
    node.disconnect();
  } catch {
    // Ignore disconnected nodes
  }
}

/**
 * Deterministic looped pink noise buffer (warm natural spectrum for wind, surf, hearth, foliage rain).
 */
export function createPinkNoiseBuffer(
  ctx: AudioContext,
  seconds = 2.0,
  seed = 0x12345678,
): AudioBuffer {
  const sampleRate = Math.max(8000, Math.min(96000, ctx.sampleRate || 44100));
  const length = Math.max(1, Math.floor(sampleRate * seconds));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let lcg = seed | 0;

  for (let i = 0; i < length; i++) {
    lcg = (Math.imul(lcg, 1664525) + 1013904223) | 0;
    const white = ((lcg >>> 0) / 4294967296) * 2 - 1;
    b0 = 0.997 * b0 + white * 0.029;
    b1 = 0.985 * b1 + white * 0.032;
    b2 = 0.95 * b2 + white * 0.048;
    data[i] = clampNum((b0 + b1 + b2 + white * 0.18) * 1.4, -1, 1);
  }
  return buffer;
}

/**
 * Deterministic looped white noise buffer (crisp high-frequency spectrum for drizzle sheen & lightning crack).
 */
export function createWhiteNoiseBuffer(
  ctx: AudioContext,
  seconds = 2.0,
  seed = 0x51a7beef,
): AudioBuffer {
  const sampleRate = Math.max(8000, Math.min(96000, ctx.sampleRate || 44100));
  const length = Math.max(1, Math.floor(sampleRate * seconds));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  const rng = new DeterministicAudioRng(seed);

  for (let i = 0; i < length; i++) {
    data[i] = rng.nextSigned();
  }
  return buffer;
}

/**
 * Deterministic looped brown/red noise buffer (deep low-frequency rumble for storm downpour & thunder tails).
 */
export function createBrownNoiseBuffer(
  ctx: AudioContext,
  seconds = 2.5,
  seed = 0x9e3779b9,
): AudioBuffer {
  const sampleRate = Math.max(8000, Math.min(96000, ctx.sampleRate || 44100));
  const length = Math.max(1, Math.floor(sampleRate * seconds));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  const rng = new DeterministicAudioRng(seed);

  let accum = 0;
  for (let i = 0; i < length; i++) {
    const white = rng.nextSigned();
    accum = (accum + 0.045 * white) * 0.975;
    data[i] = clampNum(accum * 3.6, -1, 1);
  }

  // Smooth loop seam over final 512 samples to prevent clicks when looping
  const fadeSamples = Math.min(512, Math.floor(length * 0.1));
  for (let i = 0; i < fadeSamples; i++) {
    const blend = i / fadeSamples;
    const tailIdx = length - fadeSamples + i;
    data[tailIdx] = data[tailIdx] * (1 - blend) + data[i] * blend;
  }

  return buffer;
}
