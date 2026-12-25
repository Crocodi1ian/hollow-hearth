import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CAVERN_OCCLUSION_HZ,
  CAVERN_REVERB_DRY,
  CAVERN_REVERB_WET,
  computeThunderDelaySeconds,
  createSoundEngine,
  createSyntheticCavernImpulseResponse,
  DEFAULT_AUDIO_PREFS,
  SoundEngine,
  SURFACE_OCCLUSION_HZ,
  SURFACE_REVERB_DRY,
  SURFACE_REVERB_WET,
} from '../src/audio/index.ts';
import { DEFAULT_CONTENT } from '../src/content/index.ts';
import { SimulationEventBus, type SimEvent } from '../src/core/events.ts';
import { PET_IDS, WILDLIFE_IDS } from '../src/core/types.ts';
import {
  DEFAULT_ACCESSIBILITY_PREFS,
  type AudioPrefs,
  type IPlatformAdapter,
  type UserPrefs,
  type ViewportMetrics,
  type ViewportProfile,
} from '../src/platform/types.ts';
import {
  buildWorldSnapshot,
  createRev4Engine,
  type WorldSnapshot,
} from '../src/sim/index.ts';
import { TerrainId } from '../src/world/types.ts';

const AUDIO_SOURCES = import.meta.glob<string>('../src/audio/**/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
});

interface ParamTargetCall {
  readonly target: number;
  readonly startTime: number;
  readonly timeConstant: number;
}

interface ParamValueCall {
  readonly value: number;
  readonly time: number;
}

class MockAudioParam {
  public value = 0;
  public readonly setValueCalls: ParamValueCall[] = [];
  public readonly setTargetCalls: ParamTargetCall[] = [];
  public readonly linearRampCalls: ParamValueCall[] = [];
  public readonly expRampCalls: ParamValueCall[] = [];

  public setValueAtTime(v: number, t: number): this {
    this.value = v;
    this.setValueCalls.push({ value: v, time: t });
    return this;
  }

  public linearRampToValueAtTime(v: number, t: number): this {
    this.value = v;
    this.linearRampCalls.push({ value: v, time: t });
    return this;
  }

  public exponentialRampToValueAtTime(v: number, t: number): this {
    this.value = v;
    this.expRampCalls.push({ value: v, time: t });
    return this;
  }

  public setTargetAtTime(target: number, startTime: number, timeConstant: number): this {
    this.value = target;
    this.setTargetCalls.push({ target, startTime, timeConstant });
    return this;
  }

  public cancelScheduledValues(_time: number): this {
    return this;
  }
}

class MockAudioNode {
  public readonly kind: string;
  public readonly connections: MockAudioNode[] = [];
  public disconnected = false;

  constructor(kind: string) {
    this.kind = kind;
  }

  public connect(dest: MockAudioNode): MockAudioNode {
    this.connections.push(dest);
    return dest;
  }

  public disconnect(): void {
    this.disconnected = true;
    this.connections.length = 0;
  }
}

class MockAudioBuffer {
  public readonly numberOfChannels: number;
  public readonly length: number;
  public readonly sampleRate: number;
  private readonly channels: Float32Array[];

  constructor(numberOfChannels: number, length: number, sampleRate: number) {
    this.numberOfChannels = numberOfChannels;
    this.length = length;
    this.sampleRate = sampleRate;
    this.channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }

  public getChannelData(channel: number): Float32Array {
    return this.channels[channel] ?? this.channels[0];
  }
}

interface MockScheduledSource extends MockAudioNode {
  buffer: MockAudioBuffer | null;
  loop: boolean;
  startedAt: number | null;
  startCalls: number;
  stoppedAt: number | null;
  stopped: boolean;
  start(when?: number, offset?: number): void;
  stop(when?: number): void;
}

interface MockOscillator extends MockAudioNode {
  type: OscillatorType;
  frequency: MockAudioParam;
  startedAt: number | null;
  startCalls: number;
  stoppedAt: number | null;
  stopped: boolean;
  start(when?: number): void;
  stop(when?: number): void;
}

interface MockStereoPanner extends MockAudioNode {
  pan: MockAudioParam;
}

interface MockConvolver extends MockAudioNode {
  buffer: MockAudioBuffer | null;
  normalize: boolean;
}

interface MockFilter extends MockAudioNode {
  type: BiquadFilterType;
  frequency: MockAudioParam;
  Q: MockAudioParam;
}

interface MockGain extends MockAudioNode {
  gain: MockAudioParam;
}

class MockAudioContext {
  public static lastInstance: MockAudioContext | null = null;

  public state: AudioContextState = 'running';
  public currentTime = 1.0;
  public sampleRate = 44100;
  public readonly destination = new MockAudioNode('destination');

  public readonly compressors: MockAudioNode[] = [];
  public readonly gains: MockGain[] = [];
  public readonly filters: MockFilter[] = [];
  public readonly delays: MockAudioNode[] = [];
  public readonly panners: MockStereoPanner[] = [];
  public readonly convolvers: MockConvolver[] = [];
  public readonly oscillators: MockOscillator[] = [];
  public readonly bufferSources: MockScheduledSource[] = [];
  public readonly buffers: MockAudioBuffer[] = [];

  public resumeCalls = 0;
  public closeCalls = 0;
  public rejectResume = false;

  constructor() {
    MockAudioContext.lastInstance = this;
  }

  public createDynamicsCompressor(): MockAudioNode {
    const node = Object.assign(new MockAudioNode('compressor'), {
      threshold: new MockAudioParam(),
      knee: new MockAudioParam(),
      ratio: new MockAudioParam(),
      attack: new MockAudioParam(),
      release: new MockAudioParam(),
    });
    this.compressors.push(node);
    return node;
  }

  public createGain(): MockGain {
    const node = Object.assign(new MockAudioNode('gain'), {
      gain: new MockAudioParam(),
    });
    this.gains.push(node);
    return node;
  }

  public createBiquadFilter(): MockFilter {
    const node = Object.assign(new MockAudioNode('filter'), {
      type: 'lowpass' as BiquadFilterType,
      frequency: new MockAudioParam(),
      Q: new MockAudioParam(),
    });
    this.filters.push(node);
    return node;
  }

  public createDelay(): MockAudioNode {
    const node = Object.assign(new MockAudioNode('delay'), {
      delayTime: new MockAudioParam(),
    });
    this.delays.push(node);
    return node;
  }

  public createStereoPanner(): MockStereoPanner {
    const node = Object.assign(new MockAudioNode('panner'), {
      pan: new MockAudioParam(),
    });
    this.panners.push(node);
    return node;
  }

  public createChannelMerger(): MockAudioNode {
    return new MockAudioNode('merger');
  }

  public createConvolver(): MockConvolver {
    const node = Object.assign(new MockAudioNode('convolver'), {
      buffer: null as MockAudioBuffer | null,
      normalize: true,
    });
    this.convolvers.push(node);
    return node;
  }

  public createBuffer(channels: number, length: number, sampleRate: number): MockAudioBuffer {
    const buf = new MockAudioBuffer(channels, length, sampleRate);
    this.buffers.push(buf);
    return buf;
  }

  public createOscillator(): MockOscillator {
    const node: MockOscillator = Object.assign(new MockAudioNode('oscillator'), {
      type: 'sine' as OscillatorType,
      frequency: new MockAudioParam(),
      startedAt: null as number | null,
      startCalls: 0,
      stoppedAt: null as number | null,
      stopped: false,
      start(when = 0) {
        node.startedAt = when;
        node.startCalls += 1;
      },
      stop(when?: number) {
        node.stoppedAt = when ?? null;
        node.stopped = true;
      },
    });
    this.oscillators.push(node);
    return node;
  }

  public createBufferSource(): MockScheduledSource {
    const node: MockScheduledSource = Object.assign(new MockAudioNode('bufferSource'), {
      buffer: null as MockAudioBuffer | null,
      loop: false,
      startedAt: null as number | null,
      startCalls: 0,
      stoppedAt: null as number | null,
      stopped: false,
      start(when = 0) {
        node.startedAt = when;
        node.startCalls += 1;
      },
      stop(when?: number) {
        node.stoppedAt = when ?? null;
        node.stopped = true;
      },
    });
    this.bufferSources.push(node);
    return node;
  }

  public resume(): Promise<void> {
    this.resumeCalls += 1;
    if (this.rejectResume) {
      return Promise.reject(new Error('Autoplay policy blocked'));
    }
    this.state = 'running';
    return Promise.resolve();
  }

  public close(): Promise<void> {
    this.closeCalls += 1;
    this.state = 'closed';
    return Promise.resolve();
  }
}

function createTestSnapshot(size: 64 | 80 = 64): WorldSnapshot {
  const sim = createRev4Engine(
    {
      seed: 'AUDIO-V4-TEST',
      mapSize: size,
      difficulty: 'standard_hearth',
      peacefulMode: false,
      startPreset: 'quick_hamlet',
    },
    DEFAULT_CONTENT,
  );
  return buildWorldSnapshot(sim.getState(), DEFAULT_CONTENT);
}

function createMockPlatform(initialAudio: AudioPrefs = DEFAULT_AUDIO_PREFS): {
  platform: IPlatformAdapter;
  getStored: () => UserPrefs;
} {
  let storedPrefs: UserPrefs = {
    performanceMode: 'auto',
    a11y: { ...DEFAULT_ACCESSIBILITY_PREFS },
    qualityTier: 'desktop-rich',
    renderQuality: 'high',
    uiScalePref: 'auto',
    trackpadMode: 'auto',
    reducedMotion: false,
    hudOpacity: 'full',
    audio: { ...initialAudio },
  };

  const mockMetrics: ViewportMetrics = {
    inlineSize: 1280,
    blockSize: 800,
    aspectRatio: 1.6,
    rawDpr: 1,
    safeArea: { top: 0, right: 0, bottom: 0, left: 0 },
    segments: [{ left: 0, top: 0, width: 1280, height: 800 }],
    foldPosture: 'flat',
    hingeRect: null,
    pointerCoarse: false,
    anyPointerCoarse: false,
    canHover: true,
    activeInput: 'mouse',
    prefersReducedMotion: false,
    prefersHighContrast: false,
  };

  const platform: IPlatformAdapter = {
    kind: 'web-pwa',
    storage: {
      read: async () => null,
      write: async () => {},
      remove: async () => {},
      readLegacySync: () => null,
      removeLegacySync: () => {},
      exportToClipboard: async () => true,
    },
    haptics: { impact: () => {} },
    loadPrefs: () => storedPrefs,
    savePrefs: (p) => {
      storedPrefs = p;
    },
    getViewportMetrics: () => mockMetrics,
    onViewportMetricsChange: () => () => {},
    getViewportProfile: () => ({}) as ViewportProfile,
    onViewportChange: () => () => {},
    requestWakeLock: async () => {},
  };

  return { platform, getStored: () => storedPrefs };
}

describe('Hollow Hearth Rev 4.0 Modular Web Audio Engine', () => {
  const originalAudioCtx = (globalThis as Record<string, unknown>).AudioContext;
  const originalWebkitAudioCtx = (globalThis as Record<string, unknown>).webkitAudioContext;

  afterEach(() => {
    MockAudioContext.lastInstance = null;
    if (originalAudioCtx === undefined) {
      delete (globalThis as Record<string, unknown>).AudioContext;
    } else {
      (globalThis as Record<string, unknown>).AudioContext = originalAudioCtx;
    }
    if (originalWebkitAudioCtx === undefined) {
      delete (globalThis as Record<string, unknown>).webkitAudioContext;
    } else {
      (globalThis as Record<string, unknown>).webkitAudioContext = originalWebkitAudioCtx;
    }
    vi.restoreAllMocks();
  });

  it('enforces zero Math.random() and zero direct localStorage across all src/audio modules', () => {
    const entries = Object.entries(AUDIO_SOURCES);
    expect(entries.length).toBeGreaterThanOrEqual(6);
    for (const [relPath, src] of entries) {
      expect(src, `${relPath} must not call Math.random`).not.toMatch(/\bMath\.random\b/);
      expect(src, `${relPath} must not access localStorage directly`).not.toMatch(/\blocalStorage\b/);
    }
  });

  it('degrades cleanly as a zero-throw no-op in headless environments without AudioContext', () => {
    delete (globalThis as Record<string, unknown>).AudioContext;
    delete (globalThis as Record<string, unknown>).webkitAudioContext;

    const { platform, getStored } = createMockPlatform({
      ...DEFAULT_AUDIO_PREFS,
      musicVolume: 0.6,
    });
    const engine = createSoundEngine(platform);
    const snapshot = createTestSnapshot(64);
    const bus = new SimulationEventBus();
    const unsub = engine.subscribeToEventBus(bus, () => ({ x: 32, halfViewCols: 10 }));

    expect(() => {
      engine.unlock();
      engine.setPrefs({ sfxVolume: 0.92, ambienceVolume: 0.85 });
      engine.setMasterVolume(0.8);
      engine.setMasterMuted(false);
      engine.playUiClick();
      engine.playHoverTick();
      engine.update(snapshot, 0.016, 32, 32);
      engine.updateAmbience(snapshot, 0.016, 32, 32);
      bus.emit('weather:lightning', { wx: 42, wz: 32, distanceFactor: 0.5, intensity: 1.0 });
      bus.emit('cavern:portalDiscovered', {
        portalId: 1,
        surfaceTx: 24,
        surfaceTy: 20,
        cavernBiome: 'crystal_grotto',
      });
      bus.emit('cavern:layerChanged', { layer: 1, portalId: 1, focusX: 24, focusY: 20 });
      engine.consumeEvents(
        [
          {
            seq: 1,
            type: 'building:placed',
            payload: { entityId: 10, defId: 'timber_bridge', tx: 30, ty: 30, layer: 0 },
          },
          {
            seq: 2,
            type: 'recipe:crafted',
            payload: { recipeId: 'frostward_tea', count: 1, wx: 32, wy: 32 },
          },
        ],
        32,
        10,
      );
      unsub();
      engine.dispose();
      // Post-dispose calls remain silent no-ops
      engine.unlock();
      engine.update(snapshot, 0.016, 32, 32);
      engine.playUiClick();
    }).not.toThrow();

    expect(getStored().audio.sfxVolume).toBe(0.92);
    expect(getStored().audio.ambienceVolume).toBe(0.85);
    expect(engine.getDiagnostics().unlocked).toBe(false);
    expect(engine.getDiagnostics().disposed).toBe(true);
    const tags = engine.getRecentCues().map((c) => c.tag);
    expect(tags).toContain('weather:thunder');
    expect(tags).toContain('cavern:portalDiscovered');
    expect(tags).toContain('cavern:dive');
    expect(tags).toContain('building:placed');
    expect(tags).toContain('recipe:crafted');
  });

  it('initializes Master/Music/SFX/Ambience buses, Convolver reverb, and handles autoplay unlock & volume/mute controls', () => {
    (globalThis as Record<string, unknown>).AudioContext = MockAudioContext;

    const savedLog: AudioPrefs[] = [];
    const engine = new SoundEngine(
      {
        musicMuted: false,
        sfxMuted: false,
        ambienceMuted: false,
        musicVolume: 0.7,
        sfxVolume: 0.8,
        ambienceVolume: 0.75,
      },
      (next) => savedLog.push(next),
    );

    engine.unlock();
    const ctx = MockAudioContext.lastInstance!;
    expect(ctx).not.toBeNull();
    expect(ctx.compressors.length).toBe(1);
    expect(ctx.convolvers.length).toBe(1);
    expect(ctx.convolvers[0].buffer).not.toBeNull();
    expect(ctx.convolvers[0].buffer!.numberOfChannels).toBe(2);
    expect(ctx.panners.length).toBe(7); // 7 stereo pan buckets for zero-GC spatial SFX

    // Autoplay unlock safely resumes suspended context
    ctx.state = 'suspended';
    engine.unlock();
    expect(ctx.resumeCalls).toBe(1);
    expect(ctx.state).toBe('running');

    // Volume & mute changes smoothly schedule setTargetAtTime and persist prefs
    engine.setPrefs({ musicMuted: true, sfxVolume: 0.5, ambienceVolume: 0.4 });
    expect(savedLog.length).toBe(1);
    expect(engine.getPrefs().musicMuted).toBe(true);
    expect(engine.getPrefs().sfxVolume).toBe(0.5);

    // Setting positive volume unmutes that channel when mute flag is omitted
    engine.setPrefs({ musicVolume: 0.65 });
    expect(engine.getPrefs().musicMuted).toBe(false);
    expect(engine.getPrefs().musicVolume).toBe(0.65);

    // Master mute / volume controls
    engine.setMasterMuted(true);
    expect(engine.isMasterMuted()).toBe(true);
    engine.setMasterVolume(0.75);
    expect(engine.isMasterMuted()).toBe(false);
    expect(engine.getMasterVolume()).toBe(0.75);

    engine.dispose();
  });

  it('scales twin-bandpass wind, multi-band rain, and stream/waterfall water-flow beds smoothly with weather & camera proximity', () => {
    (globalThis as Record<string, unknown>).AudioContext = MockAudioContext;

    const engine = new SoundEngine();
    engine.unlock();
    const ctx = MockAudioContext.lastInstance!;
    const baseSnap = createTestSnapshot(64);

    // 1. Calm Golden Autumn (low wind, zero rain)
    const calmSnap: WorldSnapshot = {
      ...baseSnap,
      weather: {
        ...baseSnap.weather,
        current: 'golden_autumn',
        target: 'golden_autumn',
        windSpeed: 0.15,
        rainIntensity: 0,
        frostIntensity: 0,
      },
      waterfalls: [],
    };
    engine.update(calmSnap, 0.05, 32, 32);
    const calmLevels = engine.getDiagnostics().ambient!;

    expect(calmLevels.windLowGain).toBeGreaterThan(0.01);
    expect(calmLevels.rainDrizzleGain).toBeCloseTo(0.0001, 4);
    expect(calmLevels.rainPatterGain).toBeCloseTo(0.0001, 4);
    expect(calmLevels.rainStormGain).toBeCloseTo(0.0001, 4);

    // 2. Gusty Leaf Gale over high Obsidian mountain ridge
    baseSnap.grid.elevation[10 * 64 + 10] = 12.0;
    const galeSnap: WorldSnapshot = {
      ...baseSnap,
      weather: {
        ...baseSnap.weather,
        current: 'leaf_gale',
        target: 'leaf_gale',
        windSpeed: 0.92,
        rainIntensity: 0,
      },
    };
    ctx.currentTime += 0.2;
    engine.update(galeSnap, 0.05, 10, 10);
    const galeLevels = engine.getDiagnostics().ambient!;

    expect(galeLevels.windLowGain).toBeGreaterThan(calmLevels.windLowGain * 3);
    expect(galeLevels.windHighGain).toBeGreaterThan(calmLevels.windHighGain * 4);

    // 3. Gentle Autumn Drizzle (drizzle sheen + foliage patter active, heavy storm downpour still off/minimal)
    const drizzleSnap: WorldSnapshot = {
      ...baseSnap,
      weather: {
        ...baseSnap.weather,
        current: 'autumn_drizzle',
        target: 'autumn_drizzle',
        windSpeed: 0.35,
        rainIntensity: 0.42,
      },
    };
    ctx.currentTime += 0.2;
    engine.update(drizzleSnap, 0.05, 32, 32);
    const drizzleLevels = engine.getDiagnostics().ambient!;

    expect(drizzleLevels.rainDrizzleGain).toBeGreaterThan(0.02);
    expect(drizzleLevels.rainPatterGain).toBeGreaterThan(0.02);
    expect(drizzleLevels.rainStormGain).toBeLessThan(0.015);

    // 4. Dramatic Thunderstorm (all 3 rain bands surging, heavy storm downpour engaged)
    const stormSnap: WorldSnapshot = {
      ...baseSnap,
      weather: {
        ...baseSnap.weather,
        current: 'thunderstorm',
        target: 'thunderstorm',
        windSpeed: 0.9,
        rainIntensity: 1.0,
      },
    };
    ctx.currentTime += 0.2;
    engine.update(stormSnap, 0.05, 32, 32);
    const stormLevels = engine.getDiagnostics().ambient!;

    expect(stormLevels.rainDrizzleGain).toBeGreaterThan(drizzleLevels.rainDrizzleGain);
    expect(stormLevels.rainPatterGain).toBeGreaterThan(drizzleLevels.rainPatterGain);
    expect(stormLevels.rainStormGain).toBeGreaterThan(0.09);

    // 5. Stream & Waterfall camera proximity shimmer
    const wfSnap: WorldSnapshot = {
      ...calmSnap,
      waterfalls: [{ tx: 40, ty: 40, topY: 6.0, bottomY: 3.2, dirX: 0, dirY: 1 }],
    };
    wfSnap.grid.terrainId[40 * 64 + 40] = TerrainId.FRESHWATER_STREAM;
    wfSnap.grid.waterDepth[40 * 64 + 40] = 0.6;

    // Far from stream/waterfall
    engine.update(wfSnap, 0.05, 8, 8);
    const farWater = engine.getDiagnostics().ambient!;

    // Right beside waterfall & stream
    ctx.currentTime += 0.2;
    engine.update(wfSnap, 0.05, 40.5, 40.5);
    const nearWater = engine.getDiagnostics().ambient!;

    expect(nearWater.waterfallGain).toBeGreaterThan(farWater.waterfallGain + 0.06);
    expect(nearWater.streamFlowGain).toBeGreaterThan(farWater.streamFlowGain + 0.03);

    engine.dispose();
  });

  it('schedules distance-delayed stereo Thunder accurately on weather:lightning and respects ambience vs sfx mute', () => {
    (globalThis as Record<string, unknown>).AudioContext = MockAudioContext;

    expect(computeThunderDelaySeconds(0.01)).toBeCloseTo(0.08 * 1.4, 5);
    expect(computeThunderDelaySeconds(0.5)).toBeCloseTo(0.7, 5);
    expect(computeThunderDelaySeconds(2.2)).toBeCloseTo(1.5 * 1.4, 5);

    const engine = new SoundEngine();
    engine.unlock();
    const ctx = MockAudioContext.lastInstance!;
    ctx.currentTime = 5.0;

    // Lightning strike far to the right of camera (listenerX = 32, bolt wx = 44, span = 12 => pan = +0.85)
    const beforeSources = ctx.bufferSources.length;
    const beforeOscs = ctx.oscillators.length;
    const beforePanners = ctx.panners.length;

    engine.consumeEvents(
      [
        {
          seq: 10,
          type: 'weather:lightning',
          payload: { wx: 44, wz: 32, distanceFactor: 0.6, intensity: 1.0 },
        },
      ],
      32,
      12,
    );

    const expectedDelay = 0.6 * 1.4; // 0.84s
    const expectedAt = 5.0 + expectedDelay;

    const thunderCue = engine.getRecentCues().find((c) => c.tag === 'weather:thunder');
    expect(thunderCue).toBeDefined();
    expect(thunderCue!.scheduledDelaySec).toBeCloseTo(expectedDelay, 4);
    expect(thunderCue!.pan).toBeGreaterThan(0.7);

    // Verify new Web Audio nodes were scheduled strictly at currentTime + delaySeconds
    const newSources = ctx.bufferSources.slice(beforeSources);
    const newOscs = ctx.oscillators.slice(beforeOscs);
    const newPanners = ctx.panners.slice(beforePanners);
    expect(newSources.length).toBeGreaterThanOrEqual(2); // Crack + rolling brown rumble
    expect(newOscs.length).toBeGreaterThanOrEqual(1); // Sub-bass boom impact
    expect(newPanners.length).toBe(1);
    expect(newPanners[0].pan.value).toBeCloseTo(thunderCue!.pan, 4);
    for (const src of newSources) {
      expect(src.startedAt).toBeCloseTo(expectedAt, 4);
    }
    expect(newOscs[0].startedAt).toBeCloseTo(expectedAt, 4);

    // Muting SFX still allows ambient Thunder to play!
    ctx.currentTime = 8.0;
    engine.setPrefs({ sfxMuted: true, ambienceMuted: false });
    engine.clearRecentCues();
    engine.consumeEvents(
      [
        {
          seq: 11,
          type: 'weather:lightning',
          payload: { wx: 20, wz: 32, distanceFactor: 0.25, intensity: 0.9 },
        },
      ],
      32,
      12,
    );
    const leftThunder = engine.getRecentCues().find((c) => c.tag === 'weather:thunder');
    expect(leftThunder).toBeDefined();
    expect(leftThunder!.pan).toBeLessThan(-0.7);
    expect(leftThunder!.scheduledDelaySec).toBeCloseTo(0.25 * 1.4, 4);

    // Muting Ambience silences Thunder completely
    ctx.currentTime = 11.0;
    engine.setPrefs({ ambienceMuted: true });
    engine.clearRecentCues();
    engine.consumeEvents(
      [
        {
          seq: 12,
          type: 'weather:lightning',
          payload: { wx: 32, wz: 32, distanceFactor: 0.5, intensity: 1.0 },
        },
      ],
      32,
      12,
    );
    expect(engine.getRecentCues().find((c) => c.tag === 'weather:thunder')).toBeUndefined();

    engine.dispose();
  });

  it('synthesizes a deterministic seeded cavern IR (zero Math.random), sweeps 180 Hz occlusion & wet/dry reverb on Layer 0 <-> 1, drips & cavern drone', () => {
    (globalThis as Record<string, unknown>).AudioContext = MockAudioContext;

    // Prove zero Math.random() inside IR synthesis by poisoning Math.random temporarily
    const spyRand = vi.spyOn(Math, 'random').mockImplementation(() => {
      throw new Error('Math.random must never be called in procedural audio!');
    });

    const tempCtx = new MockAudioContext() as unknown as AudioContext;
    const irA = createSyntheticCavernImpulseResponse(tempCtx, 1.5, 0xc4febabe);
    const irB = createSyntheticCavernImpulseResponse(tempCtx, 1.5, 0xc4febabe);
    expect(irA.numberOfChannels).toBe(2);
    expect(irA.length).toBe(irB.length);
    expect(Array.from(irA.getChannelData(0).subarray(0, 256))).toEqual(
      Array.from(irB.getChannelData(0).subarray(0, 256)),
    );
    expect(Array.from(irA.getChannelData(1).subarray(0, 256))).toEqual(
      Array.from(irB.getChannelData(1).subarray(0, 256)),
    );
    // Stereo decorrelation between L and R channels + decaying energy envelope
    expect(irA.getChannelData(0)[1000]).not.toBe(irA.getChannelData(1)[1000]);
    const earlyEnergy = irA
      .getChannelData(0)
      .subarray(0, 4410)
      .reduce((s, v) => s + v * v, 0);
    const tailEnergy = irA
      .getChannelData(0)
      .subarray(irA.length - 4410)
      .reduce((s, v) => s + v * v, 0);
    expect(earlyEnergy).toBeGreaterThan(tailEnergy * 10);

    const engine = new SoundEngine();
    engine.unlock();
    const ctx = MockAudioContext.lastInstance!;
    const cavernBus = engine.getCavernBus()!;
    const occFilter = cavernBus.getOcclusionFilterNode() as unknown as MockFilter;
    const wetGain = cavernBus.getReverbWetGainNode() as unknown as MockGain;
    const dryGain = cavernBus.getReverbDryGainNode() as unknown as MockGain;

    // Initial surface state (Layer 0)
    expect(engine.getDiagnostics().cavern!.activeLayer).toBe(0);
    expect(engine.getDiagnostics().cavern!.occlusionCutoffHz).toBe(SURFACE_OCCLUSION_HZ);
    expect(engine.getDiagnostics().cavern!.reverbWetGain).toBe(SURFACE_REVERB_WET);
    expect(engine.getDiagnostics().cavern!.reverbDryGain).toBe(SURFACE_REVERB_DRY);

    // Dive into Cavern (Layer 1) via event
    ctx.currentTime = 2.5;
    engine.consumeEvents(
      [
        {
          seq: 20,
          type: 'cavern:layerChanged',
          payload: { layer: 1, portalId: 1, focusX: 25, focusY: 25 },
        },
      ],
      25,
      10,
    );

    expect(engine.getDiagnostics().cavern!.activeLayer).toBe(1);
    expect(engine.getDiagnostics().cavern!.occlusionCutoffHz).toBe(CAVERN_OCCLUSION_HZ);
    expect(engine.getDiagnostics().cavern!.reverbWetGain).toBe(CAVERN_REVERB_WET);
    expect(engine.getDiagnostics().cavern!.reverbDryGain).toBe(CAVERN_REVERB_DRY);
    expect(occFilter.frequency.setTargetCalls.at(-1)?.target).toBe(180);
    expect(wetGain.gain.setTargetCalls.at(-1)?.target).toBeCloseTo(CAVERN_REVERB_WET, 4);
    expect(dryGain.gain.setTargetCalls.at(-1)?.target).toBeCloseTo(CAVERN_REVERB_DRY, 4);

    // Step simulation inside Layer 1 — Cavern Crystal Drone engages & echoing cave drips fire!
    const snapSurface = createTestSnapshot(64);
    const snapCavern: WorldSnapshot = {
      ...snapSurface,
      activeLayer: 1,
      weather: {
        ...snapSurface.weather,
        current: 'thunderstorm',
        rainIntensity: 0.95,
      },
    };
    for (let i = 0; i < 30; i++) {
      ctx.currentTime += 0.2;
      engine.update(snapCavern, 0.2, 25, 25);
    }

    expect(engine.getDiagnostics().music!.cavernDroneGain).toBeGreaterThan(0.04);
    expect(engine.getDiagnostics().cavern!.dripsScheduled).toBeGreaterThan(0);
    expect(engine.getRecentCues().some((c) => c.tag === 'cavern:drip')).toBe(true);

    // Emerge back to Surface (Layer 0) — occlusion opens to 18 kHz, reverb wet drops, drone fades!
    ctx.currentTime += 0.5;
    engine.consumeEvents(
      [
        {
          seq: 21,
          type: 'cavern:layerChanged',
          payload: { layer: 0, portalId: 1, focusX: 32, focusY: 32 },
        },
      ],
      32,
      10,
    );
    engine.update(snapSurface, 0.1, 32, 32);

    expect(engine.getDiagnostics().cavern!.activeLayer).toBe(0);
    expect(engine.getDiagnostics().cavern!.occlusionCutoffHz).toBe(SURFACE_OCCLUSION_HZ);
    expect(occFilter.frequency.setTargetCalls.at(-1)?.target).toBe(SURFACE_OCCLUSION_HZ);
    expect(wetGain.gain.setTargetCalls.at(-1)?.target).toBeCloseTo(SURFACE_REVERB_WET, 4);
    expect(dryGain.gain.setTargetCalls.at(-1)?.target).toBeCloseTo(SURFACE_REVERB_DRY, 4);
    expect(engine.getDiagnostics().music!.cavernDroneGain).toBeCloseTo(0.0001, 4);

    // Verify Moonlit Frost activates Frost Celesta Overtone in MusicSequencer
    const snapFrost: WorldSnapshot = {
      ...snapSurface,
      phase: 'night',
      moonModifier: 'all_hallows',
      weather: {
        ...snapSurface.weather,
        current: 'moonlit_frost',
        frostIntensity: 0.9,
      },
    };
    const oscBeforeFrost = ctx.oscillators.length;
    for (let i = 0; i < 8; i++) {
      ctx.currentTime += 0.2;
      engine.update(snapFrost, 0.2, 32, 32);
    }
    expect(engine.getDiagnostics().music!.frostOvertoneLevel).toBeGreaterThanOrEqual(0.75);
    // High crystalline shimmer overtones (> 1200 Hz) synthesized during Moonlit Frost
    const frostOscs = ctx.oscillators.slice(oscBeforeFrost);
    expect(frostOscs.some((o) => o.frequency.value > 1200)).toBe(true);

    spyRand.mockRestore();
    engine.dispose();
  });

  it('triggers all 6 pet voices, every Rev 4 event cue, skips rain crop:watered spam, and cleans up fully on dispose()', () => {
    (globalThis as Record<string, unknown>).AudioContext = MockAudioContext;

    const engine = new SoundEngine();
    engine.unlock();
    const ctx = MockAudioContext.lastInstance!;
    const bus = new SimulationEventBus();
    engine.subscribeToEventBus(bus, () => ({ x: 32, halfViewCols: 10 }));

    // 1. All 6 distinct Pet voices
    const petEvents: SimEvent[] = PET_IDS.map((petId, idx) => ({
      seq: 1 + idx,
      type: 'pet:petted',
      payload: { petId, firstToday: true, stars: 3, wx: 28 + idx * 2, wy: 32 },
    }));
    engine.consumeEvents(petEvents, 32, 10);

    // 2. New Rev 4 gameplay, cavern, weather, recipe, building & wildlife cues
    ctx.currentTime = 3.0;
    const rev4Events: SimEvent[] = [
      {
        seq: 30,
        type: 'cavern:portalDiscovered',
        payload: { portalId: 1, surfaceTx: 26, surfaceTy: 22, cavernBiome: 'crystal_grotto' },
      },
      {
        seq: 31,
        type: 'cavern:layerChanged',
        payload: { layer: 1, portalId: 1, focusX: 26, focusY: 22 },
      },
      {
        seq: 32,
        type: 'obstacle:hit',
        payload: { tx: 28, ty: 24, kind: 'witchstone_vein', cleared: true, layer: 1 },
      },
      {
        seq: 33,
        type: 'building:placed',
        payload: { entityId: 40, defId: 'timber_bridge', tx: 34, ty: 32, layer: 0 },
      },
      {
        seq: 34,
        type: 'recipe:crafted',
        payload: { recipeId: 'frostward_tea', count: 1, wx: 32, wy: 32 },
      },
      {
        seq: 35,
        type: 'drop:collected',
        payload: { wx: 33, wy: 32, embers: 5, timber: 0, stone: 0, witchstone: 2 },
      },
      {
        seq: 36,
        type: 'weather:changed',
        payload: { prev: 'golden_autumn', next: 'thunderstorm', windSpeed: 0.85, rainIntensity: 1.0 },
      },
      // Rain auto-watering should NOT spam watering-can SFX!
      {
        seq: 37,
        type: 'crop:watered',
        payload: { tx: 32, ty: 32, byRain: true },
      },
    ];
    engine.consumeEvents(rev4Events, 32, 10);

    // 3. All 6 wildlife guilds spooked (owl hoot, crow caw, fish splash, deer, crab, bat)
    ctx.currentTime = 5.0;
    const wildlifeEvents: SimEvent[] = WILDLIFE_IDS.map((wildlifeId, idx) => ({
      seq: 50 + idx,
      type: 'wildlife:spooked',
      payload: { wildlifeId, wx: 30 + idx, wz: 32 },
    }));
    engine.consumeEvents(wildlifeEvents, 32, 10);

    // 4. Direct live EventBus emission works via subscribeToEventBus
    ctx.currentTime = 7.0;
    bus.emit('flora:bloomed', { tx: 30, ty: 30, layer: 1, kind: 'glowcap' });

    const cues = engine.getRecentCues();
    const tags = cues.map((c) => c.tag);

    for (const petId of PET_IDS) {
      expect(tags).toContain(`pet:${petId}`);
    }
    for (const wId of WILDLIFE_IDS) {
      expect(tags).toContain(`wildlife:${wId}`);
    }
    expect(tags).toContain('cavern:portalDiscovered');
    expect(tags).toContain('cavern:dive');
    expect(tags).toContain('obstacle:witchstone_vein');
    expect(cues.some((c) => c.tag === 'building:placed' && c.detail === 'timber_bridge')).toBe(true);
    expect(cues.some((c) => c.tag === 'recipe:crafted' && c.detail === 'frostward_tea')).toBe(true);
    expect(cues.some((c) => c.tag === 'drop:collected' && c.detail === 'witchstone')).toBe(true);
    expect(cues.some((c) => c.tag === 'weather:changed' && c.detail === 'thunderstorm')).toBe(true);
    expect(tags).toContain('flora:glowcap');
    // Rain auto-watering did NOT trigger watering-can SFX
    expect(tags).not.toContain('crop:watered');

    // 5. Full dispose() stops all looped sources & drones, disconnects buses, unsubscribes bus, closes ctx
    const loopedSources = ctx.bufferSources.filter((s) => s.loop);
    expect(loopedSources.length).toBeGreaterThanOrEqual(8); // wind(2) + rain(3) + ocean + stream + waterfall + hearth + cavernAir

    engine.dispose();
    expect(ctx.closeCalls).toBe(1);
    expect(ctx.state).toBe('closed');
    expect(ctx.compressors[0].disconnected).toBe(true);
    expect(ctx.convolvers[0].disconnected).toBe(true);
    for (const src of loopedSources) {
      expect(src.stopped).toBe(true);
      expect(src.disconnected).toBe(true);
    }

    // EventBus listener was unsubscribed cleanly during dispose()
    engine.clearRecentCues();
    bus.emit('cavern:portalDiscovered', {
      portalId: 2,
      surfaceTx: 12,
      surfaceTy: 12,
      cavernBiome: 'bat_roost',
    });
    expect(engine.getRecentCues().length).toBe(0);
  });

  it('preserves Rev 3 typed harvest/dawn frequency invariants, handles blocked autoplay & minimal AudioContext, and integrates live with SimulationEngine', () => {
    // 1. Minimal AudioContext without createConvolver / createStereoPanner / createChannelMerger
    class MinimalAudioContext extends MockAudioContext {
      public override createConvolver = undefined as unknown as MockAudioContext['createConvolver'];
      public override createStereoPanner = undefined as unknown as MockAudioContext['createStereoPanner'];
      public override createChannelMerger = undefined as unknown as MockAudioContext['createChannelMerger'];
    }
    (globalThis as Record<string, unknown>).AudioContext = MinimalAudioContext;

    const engine = new SoundEngine();
    engine.unlock();
    const ctx = MockAudioContext.lastInstance!;
    expect(engine.getDiagnostics().cavern!.hasConvolver).toBe(false);

    // Blocked autoplay promise rejection is swallowed safely
    ctx.state = 'suspended';
    ctx.rejectResume = true;
    expect(() => engine.unlock()).not.toThrow();
    ctx.rejectResume = false;
    ctx.state = 'running';

    // 2. Preserved Rev 3 typed crop:harvested (doubled -> 1396.91 Hz) & dawn:resolved (recovery 415.3 Hz vs survived 1046.5 Hz)
    const oscStartFreqs = (): number[] =>
      ctx.oscillators.flatMap((o) => o.frequency.setValueCalls.map((c) => c.value));

    const prevOscCount = ctx.oscillators.length;
    engine.consumeEvents(
      [
        {
          seq: 100,
          type: 'crop:harvested',
          payload: { tx: 32, ty: 32, cropId: 'cinder_pumpkin', doubled: false, embers: 8, provisions: 2 },
        },
      ],
      32,
      10,
    );
    const singleHarvestFreqs = ctx.oscillators
      .slice(prevOscCount)
      .flatMap((o) => o.frequency.setValueCalls.map((c) => c.value));
    expect(singleHarvestFreqs.some((f) => Math.abs(f - 1396.91) < 1)).toBe(false);

    ctx.currentTime += 1.0;
    const beforeDoubled = ctx.oscillators.length;
    engine.consumeEvents(
      [
        {
          seq: 101,
          type: 'crop:harvested',
          payload: { tx: 32, ty: 32, cropId: 'cinder_pumpkin', doubled: true, embers: 16, provisions: 4 },
        },
      ],
      32,
      10,
    );
    const doubledFreqs = ctx.oscillators
      .slice(beforeDoubled)
      .flatMap((o) => o.frequency.setValueCalls.map((c) => c.value));
    expect(doubledFreqs.some((f) => Math.abs(f - 1396.91) < 1)).toBe(true);

    ctx.currentTime += 1.0;
    const beforeRecovery = ctx.oscillators.length;
    engine.consumeEvents(
      [
        {
          seq: 102,
          type: 'dawn:resolved',
          payload: { nightNumber: 1, survived: false, repairedCount: 1, cropsMatured: 1, bossDefeated: false },
        },
      ],
      32,
      10,
    );
    const recoveryFreqs = ctx.oscillators
      .slice(beforeRecovery)
      .flatMap((o) => o.frequency.setValueCalls.map((c) => c.value));
    expect(recoveryFreqs.some((f) => Math.abs(f - 415.3) < 1)).toBe(true);
    expect(recoveryFreqs.some((f) => Math.abs(f - 1046.5) < 1)).toBe(false);

    ctx.currentTime += 1.0;
    const beforeSurvived = ctx.oscillators.length;
    engine.consumeEvents(
      [
        {
          seq: 103,
          type: 'dawn:resolved',
          payload: { nightNumber: 2, survived: true, repairedCount: 0, cropsMatured: 3, bossDefeated: true },
        },
      ],
      32,
      10,
    );
    const survivedFreqs = ctx.oscillators
      .slice(beforeSurvived)
      .flatMap((o) => o.frequency.setValueCalls.map((c) => c.value));
    expect(survivedFreqs.some((f) => Math.abs(f - 1046.5) < 1)).toBe(true);
    expect(oscStartFreqs().length).toBeGreaterThan(0);

    // 3. Live SimulationEngine integration: thunderstorm + portal discovery + layer dive + ambient ticks
    const sim = createRev4Engine(
      {
        seed: 'AUDIO-LIVE-SIM',
        mapSize: 64,
        difficulty: 'standard_hearth',
        peacefulMode: false,
        startPreset: 'quick_hamlet',
      },
      DEFAULT_CONTENT,
    );
    const firstPortal = sim.getState().world.portals[0];
    expect(firstPortal).toBeDefined();

    sim.dispatch({ type: 'SET_WEATHER_OVERRIDE', weatherId: 'thunderstorm' });
    sim.dispatch({ type: 'DISCOVER_CAVE_PORTAL', portalId: firstPortal.id });
    sim.dispatch({ type: 'SET_ACTIVE_LAYER', layer: 1, portalId: firstPortal.id });

    ctx.currentTime += 1.0;
    engine.consumeEvents(sim.drainFrameEvents(), 32, 10);
    const liveSnap = sim.getSnapshot();
    engine.updateAmbience(liveSnap, 0.1, firstPortal.cavernTx + 0.5, firstPortal.cavernTy + 0.5);

    expect(engine.getDiagnostics().cavern!.activeLayer).toBe(1);
    expect(engine.getDiagnostics().cavern!.occlusionCutoffHz).toBe(CAVERN_OCCLUSION_HZ);
    expect(engine.getDiagnostics().ambient!.rainStormGain).toBeGreaterThan(0.08);
    expect(engine.getDiagnostics().music!.cavernDroneGain).toBeGreaterThan(0.04);

    // Coastal surf scales up near ocean shore compared to inland center
    const surfaceSnap: WorldSnapshot = { ...liveSnap, activeLayer: 0 };
    ctx.currentTime += 0.5;
    engine.updateAmbience(surfaceSnap, 0.1, 32, 32);
    const inlandSurf = engine.getDiagnostics().ambient!.oceanSurfGain;
    ctx.currentTime += 0.5;
    engine.updateAmbience(surfaceSnap, 0.1, 2, 2);
    const coastSurf = engine.getDiagnostics().ambient!.oceanSurfGain;
    expect(coastSurf).toBeGreaterThan(inlandSurf);

    engine.dispose();
  });

  it('AU-1 autoplay hygiene: never starts looping bed nodes while suspended and skips AudioContext creation without userActivation', async () => {
    // 1. Suspended AudioContext (e.g. Safari/autoplay gate) must NOT start ANY looping node until resume() resolves to 'running'
    let allowResume = false;
    class SuspendedMockAudioContext extends MockAudioContext {
      constructor() {
        super();
        this.state = 'suspended';
      }
      public override resume(): Promise<void> {
        this.resumeCalls += 1;
        if (!allowResume) {
          return Promise.reject(new Error('Autoplay blocked'));
        }
        this.state = 'running';
        return Promise.resolve();
      }
    }
    (globalThis as Record<string, unknown>).AudioContext = SuspendedMockAudioContext;

    const engine = new SoundEngine();
    engine.unlock();
    const ctx = MockAudioContext.lastInstance!;
    expect(ctx.state).toBe('suspended');
    expect(engine.getDiagnostics().loopsStarted).toBe(false);

    // Every single looping BufferSource & Oscillator must have 0 start calls while suspended!
    expect(ctx.bufferSources.length).toBeGreaterThanOrEqual(8);
    expect(ctx.oscillators.length).toBeGreaterThanOrEqual(8);
    expect(ctx.bufferSources.every((s) => s.startCalls === 0)).toBe(true);
    expect(ctx.oscillators.every((o) => o.startCalls === 0)).toBe(true);

    // Once user gesture allows resume() to resolve to 'running', all loops start cleanly ONCE
    allowResume = true;
    engine.unlock();
    await Promise.resolve();
    await Promise.resolve();

    expect(ctx.state).toBe('running');
    expect(engine.getDiagnostics().loopsStarted).toBe(true);
    expect(ctx.bufferSources.every((s) => s.startCalls === 1)).toBe(true);
    expect(ctx.oscillators.every((o) => o.startCalls === 1)).toBe(true);

    // Repeated unlock() calls are strictly idempotent (never double-start any node)
    engine.unlock();
    expect(ctx.bufferSources.every((s) => s.startCalls === 1)).toBe(true);
    expect(ctx.oscillators.every((o) => o.startCalls === 1)).toBe(true);
    engine.dispose();

    // 2. When navigator.userActivation is present and inactive (programmatic non-gesture click),
    // SoundEngine.unlock() avoids instantiating AudioContext completely (zero Chrome autoplay logs).
    const origNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    const mockUa = { isActive: false, hasBeenActive: false };
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { userActivation: mockUa },
    });

    try {
      MockAudioContext.lastInstance = null;
      (globalThis as Record<string, unknown>).AudioContext = MockAudioContext;

      const guarded = new SoundEngine();
      guarded.unlock();
      expect(MockAudioContext.lastInstance).toBeNull();
      expect(guarded.getDiagnostics().unlocked).toBe(false);

      // Once a real user gesture sets userActivation, unlock() initializes and starts cleanly
      mockUa.isActive = true;
      mockUa.hasBeenActive = true;
      guarded.unlock();
      expect(MockAudioContext.lastInstance).not.toBeNull();
      expect(guarded.getDiagnostics().unlocked).toBe(true);
      expect(guarded.getDiagnostics().loopsStarted).toBe(true);
      guarded.dispose();
    } finally {
      if (origNav) {
        Object.defineProperty(globalThis, 'navigator', origNav);
      } else {
        delete (globalThis as Record<string, unknown>).navigator;
      }
    }
  });
});
