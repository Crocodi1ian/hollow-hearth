import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CAPTION_DEDUP_MS,
  CAPTION_MAX_PER_WINDOW,
  CAPTION_WINDOW_MS,
  compassToSoundBearing,
  computeCompassBearing,
  computeSoundBearingFromPan,
  SoundCaptionBridge,
  SoundEngine,
  type CompassBearing,
  type SpatialSoundCaptionEvent,
} from '../src/audio/index.ts';
import { DEFAULT_CONTENT } from '../src/content/index.ts';
import { SimulationEventBus, type SimEvent } from '../src/core/events.ts';
import { TERRAFORM_TOOL_IDS, type BuildingId } from '../src/core/types.ts';
import type { SoundCaptionEvent } from '../src/platform/types.ts';
import { buildWorldSnapshot, createRev4Engine, type WorldSnapshot } from '../src/sim/index.ts';

const AUDIO_SOURCES = import.meta.glob<string>('../src/audio/**/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
});

interface ParamValueCall {
  readonly value: number;
  readonly time: number;
}

class MockAudioParam {
  public value = 0;
  public readonly setValueCalls: ParamValueCall[] = [];
  public readonly setTargetCalls: Array<{ target: number; startTime: number; timeConstant: number }> = [];

  public setValueAtTime(v: number, t: number): this {
    this.value = v;
    this.setValueCalls.push({ value: v, time: t });
    return this;
  }

  public linearRampToValueAtTime(v: number, _t: number): this {
    this.value = v;
    return this;
  }

  public exponentialRampToValueAtTime(v: number, _t: number): this {
    this.value = v;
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
  public disconnected = false;
  constructor(kind: string) {
    this.kind = kind;
  }
  public connect(dest: MockAudioNode): MockAudioNode {
    return dest;
  }
  public disconnect(): void {
    this.disconnected = true;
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

interface MockOscillator extends MockAudioNode {
  type: OscillatorType;
  frequency: MockAudioParam;
  startedAt: number | null;
  startCalls: number;
  stopped: boolean;
  start(when?: number): void;
  stop(when?: number): void;
}

interface MockScheduledSource extends MockAudioNode {
  buffer: MockAudioBuffer | null;
  loop: boolean;
  startedAt: number | null;
  startCalls: number;
  stopped: boolean;
  start(when?: number, offset?: number): void;
  stop(when?: number): void;
}

class MockAudioContext {
  public static lastInstance: MockAudioContext | null = null;

  public state: AudioContextState = 'running';
  public currentTime = 1.0;
  public sampleRate = 44100;
  public readonly destination = new MockAudioNode('destination');
  public readonly oscillators: MockOscillator[] = [];
  public readonly bufferSources: MockScheduledSource[] = [];
  public readonly filters: Array<MockAudioNode & { type: BiquadFilterType; frequency: MockAudioParam; Q: MockAudioParam }> = [];
  public resumeCalls = 0;
  public closeCalls = 0;

  constructor() {
    MockAudioContext.lastInstance = this;
  }

  public createDynamicsCompressor() {
    return Object.assign(new MockAudioNode('compressor'), {
      threshold: new MockAudioParam(),
      knee: new MockAudioParam(),
      ratio: new MockAudioParam(),
      attack: new MockAudioParam(),
      release: new MockAudioParam(),
    });
  }

  public createGain() {
    return Object.assign(new MockAudioNode('gain'), {
      gain: new MockAudioParam(),
    });
  }

  public createBiquadFilter() {
    const node = Object.assign(new MockAudioNode('filter'), {
      type: 'lowpass' as BiquadFilterType,
      frequency: new MockAudioParam(),
      Q: new MockAudioParam(),
    });
    this.filters.push(node);
    return node;
  }

  public createDelay() {
    return Object.assign(new MockAudioNode('delay'), {
      delayTime: new MockAudioParam(),
    });
  }

  public createStereoPanner() {
    return Object.assign(new MockAudioNode('panner'), {
      pan: new MockAudioParam(),
    });
  }

  public createChannelMerger() {
    return new MockAudioNode('merger');
  }

  public createConvolver() {
    return Object.assign(new MockAudioNode('convolver'), {
      buffer: null as MockAudioBuffer | null,
      normalize: true,
    });
  }

  public createBuffer(channels: number, length: number, sampleRate: number): MockAudioBuffer {
    return new MockAudioBuffer(channels, length, sampleRate);
  }

  public createOscillator(): MockOscillator {
    const node: MockOscillator = Object.assign(new MockAudioNode('oscillator'), {
      type: 'sine' as OscillatorType,
      frequency: new MockAudioParam(),
      startedAt: null as number | null,
      startCalls: 0,
      stopped: false,
      start(when = 0) {
        node.startedAt = when;
        node.startCalls += 1;
      },
      stop() {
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
      stopped: false,
      start(when = 0) {
        node.startedAt = when;
        node.startCalls += 1;
      },
      stop() {
        node.stopped = true;
      },
    });
    this.bufferSources.push(node);
    return node;
  }

  public resume(): Promise<void> {
    this.resumeCalls += 1;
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
      seed: 'AUDIO-V5-TEST',
      mapSize: size,
      difficulty: 'standard_hearth',
      peacefulMode: false,
      startPreset: 'quick_hamlet',
    },
    DEFAULT_CONTENT,
  );
  return buildWorldSnapshot(sim.getState(), DEFAULT_CONTENT);
}

describe('Hollow Hearth Rev 5.0 Systemic Audio & WCAG Visual Sound Captions', () => {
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

  it('enforces zero Math.random(), zero localStorage, zero as any, and zero @ts- across all src/audio modules including captions.ts', () => {
    const entries = Object.entries(AUDIO_SOURCES);
    expect(entries.length).toBeGreaterThanOrEqual(7);
    expect(entries.some(([p]) => p.endsWith('captions.ts'))).toBe(true);

    for (const [relPath, src] of entries) {
      expect(src, `${relPath} must not call Math.random`).not.toMatch(/\bMath\.random\b/);
      expect(src, `${relPath} must not access localStorage`).not.toMatch(/\blocalStorage\b/);
      expect(src, `${relPath} must not use as any`).not.toMatch(/\bas\s+any\b/);
      expect(src, `${relPath} must not use @ts- directives`).not.toMatch(/@ts-/);
    }
  });

  it('synthesizes pentatonic brass wind chimes whose cluster count, pitch register, and rate respond organically to live windSpeed', () => {
    (globalThis as Record<string, unknown>).AudioContext = MockAudioContext;

    const engine = new SoundEngine();
    engine.unlock();
    const ctx = MockAudioContext.lastInstance!;

    // 1. Gentle breeze (windSpeed = 0.2 -> 1 brass tube = 3 oscillators: fundamental + 2.756x partial + glint)
    const beforeCalm = ctx.oscillators.length;
    engine.consumeEvents(
      [
        {
          seq: 1,
          type: 'chemistry:windChime',
          payload: { wx: 34, wy: 32, windSpeed: 0.2, pitchIdx: 0 },
        },
      ],
      32,
      10,
      32,
    );
    const calmOscs = ctx.oscillators.slice(beforeCalm);
    expect(calmOscs.length).toBe(3);
    const calmBaseFreq = calmOscs[0].frequency.setValueCalls[0].value;
    const calmPartialFreq = calmOscs[1].frequency.setValueCalls[0].value;
    // Cylindrical brass 2nd partial ratio (~2.756x)
    expect(calmPartialFreq / calmBaseFreq).toBeCloseTo(2.756, 2);

    // 2. Brisk gust / gale (windSpeed = 0.92 -> 3-tube cluster = 9 oscillators, shifted higher in pitch!)
    ctx.currentTime += 0.5;
    const beforeGale = ctx.oscillators.length;
    engine.consumeEvents(
      [
        {
          seq: 2,
          type: 'chemistry:windChime',
          payload: { wx: 34, wy: 32, windSpeed: 0.92, pitchIdx: 0 },
        },
      ],
      32,
      10,
      32,
    );
    const galeOscs = ctx.oscillators.slice(beforeGale);
    expect(galeOscs.length).toBe(9);
    const galeBaseFreq = galeOscs[0].frequency.setValueCalls[0].value;
    expect(galeBaseFreq).toBeGreaterThan(calmBaseFreq);

    // Inter-note spacing inside gale cluster is tight & staggered
    const t0 = galeOscs[0].startedAt!;
    const t1 = galeOscs[3].startedAt!;
    const t2 = galeOscs[6].startedAt!;
    expect(t1 - t0).toBeGreaterThan(0.04);
    expect(t1 - t0).toBeLessThan(0.11);
    expect(t2 - t1).toBeCloseTo(t1 - t0, 4);

    engine.dispose();
  });

  it('synthesizes every Rev 5.0 procedural SFX cue (ice, fire ignite/extinguish, wild fox yip, crow trinket, wish chime, terraform brushes, 5 new props)', () => {
    (globalThis as Record<string, unknown>).AudioContext = MockAudioContext;

    const engine = new SoundEngine();
    engine.unlock();
    const ctx = MockAudioContext.lastInstance!;

    // 1. Frozen ice freeze & melt
    const beforeIce = ctx.oscillators.length;
    engine.consumeEvents(
      [
        { seq: 10, type: 'chemistry:iceChanged', payload: { tx: 30, ty: 28, frozen: true } },
        { seq: 11, type: 'chemistry:iceChanged', payload: { tx: 30, ty: 29, frozen: false } },
      ],
      32,
      10,
      32,
    );
    expect(ctx.oscillators.length).toBeGreaterThan(beforeIce + 3);

    // 2. Brushfire ignition whoosh & bucket water splash extinguish
    ctx.currentTime += 0.6;
    const beforeFireSources = ctx.bufferSources.length;
    engine.consumeEvents(
      [
        { seq: 12, type: 'chemistry:fireIgnited', payload: { tx: 36, ty: 30, cause: 'lightning' } },
        {
          seq: 13,
          type: 'chemistry:fireExtinguished',
          payload: { tx: 36, ty: 30, by: 'villager', villagerId: 2 },
        },
      ],
      32,
      10,
      32,
    );
    expect(ctx.bufferSources.length).toBeGreaterThan(beforeFireSources + 4);

    // 3. Wild Fox yip (befriended + spooked), Shiny Crow Trinket Chime, Villager Wish Joyful Chime
    ctx.currentTime += 0.6;
    const beforeWildlife = ctx.oscillators.length;
    engine.consumeEvents(
      [
        {
          seq: 14,
          type: 'wildlife:befriended',
          payload: { wildlifeId: 'wild_fox', trust: 50, wx: 35, wy: 34 },
        },
        {
          seq: 15,
          type: 'wildlife:spooked',
          payload: { wildlifeId: 'wild_fox', wx: 35, wz: 34 },
        },
        {
          seq: 16,
          type: 'wildlife:trinketDropped',
          payload: { wildlifeId: 'island_crow', wx: 33, wy: 31, resourceId: 'witchstone', amount: 1 },
        },
        {
          seq: 17,
          type: 'villager:wishFulfilled',
          payload: { villagerId: 2, wishId: 'wish-1', title: 'Waterfall Bench', wx: 32, wy: 32 },
        },
      ],
      32,
      10,
      32,
    );
    expect(ctx.oscillators.length).toBeGreaterThan(beforeWildlife + 14);

    // 4. All 5 Soft Earthen Terraform Sculpt brushes
    for (const tool of TERRAFORM_TOOL_IDS) {
      ctx.currentTime += 0.3;
      const beforeTool = ctx.oscillators.length;
      engine.consumeEvents(
        [
          {
            seq: 20,
            type: 'sandbox:terraformed',
            payload: { tx: 32, ty: 32, tool, waterChanged: tool === 'sculpt_water' },
          },
        ],
        32,
        10,
        32,
      );
      expect(ctx.oscillators.length, `terraform tool ${tool} should synthesize oscillators`).toBeGreaterThan(
        beforeTool,
      );
    }

    // 5. All 5 new Rev 5.0 sandbox props placement SFX
    const newProps: readonly BuildingId[] = [
      'hearth_bonfire',
      'wind_chime_post',
      'autumn_birdhouse',
      'wishing_lantern_arch',
      'stone_stepping_ford',
    ];
    for (const defId of newProps) {
      ctx.currentTime += 0.3;
      const beforeProp = ctx.oscillators.length;
      engine.consumeEvents(
        [
          {
            seq: 30,
            type: 'building:placed',
            payload: { entityId: 99, defId, tx: 32, ty: 32, layer: 0 },
          },
        ],
        32,
        10,
        32,
      );
      expect(ctx.oscillators.length, `prop ${defId} placement should synthesize audio`).toBeGreaterThan(
        beforeProp,
      );
    }

    const tags = engine.getRecentCues().map((c) => c.tag);
    expect(tags).toContain('chemistry:iceFrozen');
    expect(tags).toContain('chemistry:iceMelted');
    expect(tags).toContain('chemistry:fireIgnited');
    expect(tags).toContain('chemistry:fireExtinguished');
    expect(tags).toContain('wildlife:befriended');
    expect(tags).toContain('wildlife:wild_fox');
    expect(tags).toContain('wildlife:trinketDropped');
    expect(tags).toContain('villager:wishFulfilled');
    expect(tags).toContain('sandbox:terraformed');

    engine.dispose();
  });

  it('layers warm acoustic hearth percussion & strum stem on Bonfire Music Night and drives bonfire/brushfire proximity beds', () => {
    (globalThis as Record<string, unknown>).AudioContext = MockAudioContext;

    const engine = new SoundEngine();
    engine.unlock();
    const ctx = MockAudioContext.lastInstance!;
    const baseSnap = createTestSnapshot(64);

    // Trigger Bonfire Music Night via 'event:started'
    engine.consumeEvents(
      [
        {
          seq: 40,
          type: 'event:started',
          payload: {
            eventId: 'bonfire_music_night',
            label: 'Spontaneous Bonfire Music Night',
            focusX: 32,
            focusY: 32,
          },
        },
      ],
      32,
      10,
      32,
    );

    const bonfireSnap: WorldSnapshot = {
      ...baseSnap,
      phase: 'dusk',
      activeEvent: {
        id: 'bonfire_music_night',
        label: 'Spontaneous Bonfire Music Night',
        description: 'Warm melodies rise around the hearth bonfire.',
        focusX: 32,
        focusY: 32,
        startedTick: 100,
        endsTick: 10000,
      },
    };

    const oscsBefore = ctx.oscillators.length;
    for (let i = 0; i < 12; i++) {
      ctx.currentTime += 0.2;
      engine.updateAmbience(bonfireSnap, 0.2, 32, 32);
    }

    const musicDiag = engine.getDiagnostics().music!;
    const ambientDiag = engine.getDiagnostics().ambient!;
    expect(musicDiag.bonfireStemActive).toBe(true);
    expect(musicDiag.bonfireStepsPlayed).toBeGreaterThanOrEqual(3);
    expect(ctx.oscillators.length).toBeGreaterThan(oscsBefore + 10);
    expect(ambientDiag.bonfireGain).toBeGreaterThan(0.03);

    // Active brushfire nearby elevates brushfireGain smoothly
    const fireIdx = 32 * 64 + 34;
    bonfireSnap.chemistry.fire[fireIdx] = 220;
    bonfireSnap.chemistry.activeFireIndices[0] = fireIdx;
    bonfireSnap.chemistry.activeFireCount = 1;
    ctx.currentTime += 0.2;
    engine.updateAmbience(bonfireSnap, 0.2, 34, 32);
    expect(engine.getDiagnostics().ambient!.brushfireGain).toBeGreaterThan(0.05);

    // Ending the event disengages the Bonfire Music Night stem cleanly
    const endedSnap: WorldSnapshot = { ...baseSnap, phase: 'night', activeEvent: null };
    engine.consumeEvents(
      [{ seq: 41, type: 'event:ended', payload: { eventId: 'bonfire_music_night' } }],
      32,
      10,
      32,
    );
    ctx.currentTime += 0.2;
    engine.updateAmbience(endedSnap, 0.2, 32, 32);
    expect(engine.getDiagnostics().music!.bonfireStemActive).toBe(false);

    engine.dispose();
  });

  it('maintains 0 premature .start() calls while suspended (including new Rev 5 fireBed loop) and stops cleanly on dispose()', async () => {
    let allowResume = false;
    class SuspendedMockAudioContext extends MockAudioContext {
      constructor() {
        super();
        this.state = 'suspended';
      }
      public override resume(): Promise<void> {
        this.resumeCalls += 1;
        if (!allowResume) return Promise.reject(new Error('Autoplay blocked'));
        this.state = 'running';
        return Promise.resolve();
      }
    }
    (globalThis as Record<string, unknown>).AudioContext = SuspendedMockAudioContext;

    const engine = new SoundEngine();
    engine.unlock();
    const ctx = MockAudioContext.lastInstance!;
    expect(ctx.state).toBe('suspended');
    expect(ctx.bufferSources.length).toBeGreaterThanOrEqual(9); // Includes Rev 5 fireBedSource!
    expect(ctx.bufferSources.every((s) => s.startCalls === 0)).toBe(true);
    expect(ctx.oscillators.every((o) => o.startCalls === 0)).toBe(true);

    allowResume = true;
    engine.unlock();
    await Promise.resolve();
    await Promise.resolve();

    expect(ctx.state).toBe('running');
    expect(ctx.bufferSources.every((s) => s.startCalls === 1)).toBe(true);
    expect(ctx.oscillators.every((o) => o.startCalls === 1)).toBe(true);

    engine.dispose();
    expect(ctx.bufferSources.every((s) => s.stopped && s.disconnected)).toBe(true);
    expect(ctx.oscillators.every((o) => o.stopped && o.disconnected)).toBe(true);
  });

  it('computes exact 8-way compass bearings (N/NE/E/SE/S/SW/W/NW/CENTER) and frozen SoundBearing mappings accurately', () => {
    const cx = 40;
    const cy = 40;

    const cases: Array<[number, number, CompassBearing, 'left' | 'center' | 'right']> = [
      [40, 30, 'N', 'center'],
      [48, 32, 'NE', 'right'],
      [50, 40, 'E', 'right'],
      [48, 48, 'SE', 'right'],
      [40, 50, 'S', 'center'],
      [32, 48, 'SW', 'left'],
      [30, 40, 'W', 'left'],
      [32, 32, 'NW', 'left'],
      [40.5, 40.5, 'CENTER', 'center'],
      [40, 40, 'CENTER', 'center'],
    ];

    for (const [wx, wy, expectedCompass, expectedSoundBearing] of cases) {
      const compass = computeCompassBearing(wx, wy, cx, cy);
      expect(compass, `point (${wx}, ${wy})`).toBe(expectedCompass);
      expect(compassToSoundBearing(compass, true)).toBe(expectedSoundBearing);
    }

    // Non-positional cues map cleanly to 'ambient'
    expect(compassToSoundBearing('NW', false)).toBe('ambient');
    expect(computeSoundBearingFromPan(null, true)).toBe('ambient');
    expect(computeSoundBearingFromPan(-0.5, false)).toBe('ambient');
    expect(computeSoundBearingFromPan(-0.3, true)).toBe('left');
    expect(computeSoundBearingFromPan(0.0, true)).toBe('center');
    expect(computeSoundBearingFromPan(0.3, true)).toBe('right');
    // NaN / non-finite coordinates degrade safely to CENTER
    expect(computeCompassBearing(Number.NaN, 40, cx, cy)).toBe('CENTER');
  });

  it('rate-limits captions strictly to <= 4 distinct cues per 1.5s window and deduplicates rapid repeats', () => {
    const bridge = new SoundCaptionBridge();
    const received: SoundCaptionEvent[] = [];
    const unsub = bridge.onCaption((ev) => received.push(ev));

    // A throwing listener must never break sibling accessibility listeners
    bridge.onCaption(() => {
      throw new Error('boom');
    });

    const t0 = 10_000;

    // 1. Rapid repeat deduplication: 5 identical wind chime hits at t0 -> strictly 1 emitted!
    for (let i = 0; i < 5; i++) {
      bridge.emit({
        cueTag: 'chemistry:windChime',
        category: 'town',
        text: 'Wind chimes singing',
        importance: 'ambient',
        positional: true,
        worldX: 45,
        worldY: 35,
        listenerX: 40,
        listenerY: 40,
        halfViewCols: 10,
        timestampMs: t0 + i * 100,
      });
    }
    expect(received.length).toBe(1);

    // 2. Burst of 6 additional distinct cues inside the same 1.5s window -> total capped strictly at 4!
    const distinctTags = [
      ['weather:thunder', 'weather', 'Thunder rumble'],
      ['chemistry:fireIgnited', 'threat', 'Brushfire crackling'],
      ['chemistry:iceFrozen', 'weather', 'Stream freezing over'],
      ['villager:wishFulfilled', 'town', 'Villager wish fulfilled!'],
      ['pet:bramble_cat:voice', 'pet', 'Bramble purrs'],
      ['wildlife:trinketDropped', 'wildlife', 'Crow drops shiny trinket'],
    ] as const;

    for (let i = 0; i < distinctTags.length; i++) {
      const [cueTag, category, text] = distinctTags[i];
      bridge.emit({
        cueTag,
        category,
        text,
        importance: 'notable',
        positional: true,
        worldX: 30,
        worldY: 30,
        listenerX: 40,
        listenerY: 40,
        halfViewCols: 10,
        timestampMs: t0 + 200 + i * 50,
      });
    }
    expect(received.length).toBe(CAPTION_MAX_PER_WINDOW);
    expect(received.length).toBeLessThanOrEqual(4);

    // 3. After CAPTION_WINDOW_MS (1500ms), new distinct cues pass cleanly, while same tag is still deduped until CAPTION_DEDUP_MS
    const afterWindow = t0 + CAPTION_WINDOW_MS + 50;
    const stillDeduped = bridge.emit({
      cueTag: 'chemistry:windChime',
      category: 'town',
      text: 'Wind chimes singing',
      importance: 'ambient',
      positional: true,
      worldX: 45,
      worldY: 35,
      listenerX: 40,
      listenerY: 40,
      timestampMs: afterWindow,
    });
    expect(stillDeduped).toBeNull();

    const freshAfterWindow = bridge.emit({
      cueTag: 'pet:bramble_cat:voice',
      category: 'pet',
      text: 'Bramble purrs',
      importance: 'ambient',
      positional: true,
      worldX: 40,
      worldY: 40,
      listenerX: 40,
      listenerY: 40,
      timestampMs: afterWindow,
    });
    expect(freshAfterWindow).not.toBeNull();
    expect(freshAfterWindow!.text).toBe('Bramble purrs');

    // 4. After CAPTION_DEDUP_MS, wind chimes can emit again
    const afterDedup = t0 + CAPTION_DEDUP_MS + 100;
    const chimeAgain = bridge.emit({
      cueTag: 'chemistry:windChime',
      category: 'town',
      text: 'Wind chimes singing',
      importance: 'ambient',
      positional: true,
      worldX: 48,
      worldY: 32,
      listenerX: 40,
      listenerY: 40,
      timestampMs: afterDedup,
    });
    expect(chimeAgain).not.toBeNull();
    expect(chimeAgain!.compass).toBe('NE');
    expect(chimeAgain!.bearing).toBe('right');

    // Unsubscribe cleanly stops further callbacks
    const countBeforeUnsub = received.length;
    unsub();
    bridge.emit({
      cueTag: 'cavern:drip',
      category: 'cavern',
      text: 'Cave drip echoing',
      importance: 'ambient',
      positional: true,
      worldX: 35,
      worldY: 40,
      listenerX: 40,
      listenerY: 40,
      timestampMs: afterDedup + 50,
    });
    expect(received.length).toBe(countBeforeUnsub);
    bridge.dispose();
  });

  it('A11Y-9 CRITICAL: emits full spatial visual sound captions even when muted, volume=0, suspended, or completely headless (no AudioContext)', () => {
    // Part A: Completely headless (NO AudioContext, never unlocked!)
    delete (globalThis as Record<string, unknown>).AudioContext;
    delete (globalThis as Record<string, unknown>).webkitAudioContext;

    const headlessEngine = new SoundEngine({
      musicMuted: true,
      sfxMuted: true,
      ambienceMuted: true,
      musicVolume: 0,
      sfxVolume: 0,
      ambienceVolume: 0,
    });
    headlessEngine.setMasterMuted(true);
    headlessEngine.setMasterVolume(0);

    const headlessCaptions: SpatialSoundCaptionEvent[] = [];
    headlessEngine.onCaption((ev) => headlessCaptions.push(ev as SpatialSoundCaptionEvent));

    const snap = createTestSnapshot(64);
    // Prime camera listener at (32, 32)
    headlessEngine.updateAmbience(snap, 0.1, 32, 32);

    // Emit batch 1: Thunder (NW), Brushfire (E), Wind Chimes (S), Sea-Fog Beasts (ambient)
    const batch1: SimEvent[] = [
      {
        seq: 1,
        type: 'weather:lightning',
        payload: { wx: 22, wz: 22, distanceFactor: 0.5, intensity: 1.0 },
      },
      {
        seq: 2,
        type: 'chemistry:fireIgnited',
        payload: { tx: 42, ty: 32, cause: 'lightning' },
      },
      {
        seq: 3,
        type: 'chemistry:windChime',
        payload: { wx: 32, wy: 40, windSpeed: 0.65, pitchIdx: 2 },
      },
      {
        seq: 4,
        type: 'phase:changed',
        payload: { phase: 'night', day: 2, moonModifier: 'none' },
      },
    ];
    headlessEngine.consumeEvents(batch1, 32, 10, 32);

    // Audio playback traces remain empty because ALL channels are muted!
    expect(headlessEngine.getRecentCues().length).toBe(0);

    // Yet all 4 spatial captions were delivered cleanly to deaf/muted players!
    expect(headlessCaptions.length).toBe(4);
    expect(headlessCaptions[0]).toMatchObject({
      category: 'weather',
      text: 'Thunder rumble',
      bearing: 'left',
      compass: 'NW',
      importance: 'urgent',
      worldX: 22,
      worldY: 22,
    });
    expect(headlessCaptions[1]).toMatchObject({
      category: 'threat',
      text: 'Brushfire crackling',
      bearing: 'right',
      compass: 'E',
      importance: 'urgent',
      worldX: 42.5,
      worldY: 32.5,
    });
    expect(headlessCaptions[2]).toMatchObject({
      category: 'town',
      text: 'Wind chimes singing',
      bearing: 'center',
      compass: 'S',
      importance: 'ambient',
      worldX: 32,
      worldY: 40,
    });
    expect(headlessCaptions[3]).toMatchObject({
      category: 'threat',
      text: 'Sea-Fog beasts approaching',
      bearing: 'ambient',
      importance: 'urgent',
    });

    // Advance 2.0s in headless muted mode -> batch 2 delivers Stream Freezing, Bramble purrs, Wish fulfilled
    for (let i = 0; i < 10; i++) {
      headlessEngine.updateAmbience(snap, 0.2, 32, 32);
    }

    const batch2: SimEvent[] = [
      { seq: 5, type: 'chemistry:iceChanged', payload: { tx: 24, ty: 38, frozen: true } },
      { seq: 6, type: 'pet:petted', payload: { petId: 'bramble_cat', firstToday: true, stars: 3, wx: 32.5, wy: 32.5 } },
      { seq: 7, type: 'villager:wishFulfilled', payload: { villagerId: 1, wishId: 'w1', title: 'Bench', wx: 40, wy: 24 } },
    ];
    headlessEngine.consumeEvents(batch2, 32, 10, 32);

    const texts = headlessCaptions.map((c) => c.text);
    expect(texts).toContain('Stream freezing over');
    expect(texts).toContain('Bramble purrs');
    expect(texts).toContain('Villager wish fulfilled!');

    const iceCaption = headlessCaptions.find((c) => c.text === 'Stream freezing over')!;
    expect(iceCaption.compass).toBe('SW');
    expect(iceCaption.bearing).toBe('left');
    const brambleCaption = headlessCaptions.find((c) => c.text === 'Bramble purrs')!;
    expect(brambleCaption.compass).toBe('CENTER');
    expect(brambleCaption.bearing).toBe('center');
    const wishCaption = headlessCaptions.find((c) => c.text === 'Villager wish fulfilled!')!;
    expect(wishCaption.compass).toBe('NE');
    expect(wishCaption.bearing).toBe('right');

    // Ambient muted/headless captions: Cave drip echoing (Layer 1) + Twilight owl hoot (Dusk/Night)
    const cavernSnap: WorldSnapshot = { ...snap, activeLayer: 1 };
    for (let i = 0; i < 20; i++) {
      headlessEngine.updateAmbience(cavernSnap, 0.2, 32, 32);
    }
    expect(headlessCaptions.some((c) => c.text === 'Cave drip echoing' && c.category === 'cavern')).toBe(true);

    const duskSnap: WorldSnapshot = { ...snap, activeLayer: 0, phase: 'dusk' };
    for (let i = 0; i < 80; i++) {
      headlessEngine.updateAmbience(duskSnap, 0.2, 32, 32);
    }
    expect(headlessCaptions.some((c) => c.text === 'Twilight owl hoot' && c.category === 'wildlife')).toBe(true);

    headlessEngine.dispose();

    // Part B: Unlocked Web Audio with all channels muted & volume = 0 still delivers captions!
    (globalThis as Record<string, unknown>).AudioContext = MockAudioContext;
    const mutedWebEngine = new SoundEngine({
      musicMuted: true,
      sfxMuted: true,
      ambienceMuted: true,
      musicVolume: 0,
      sfxVolume: 0,
      ambienceVolume: 0,
    });
    mutedWebEngine.unlock();
    const ctx = MockAudioContext.lastInstance!;
    const oscBeforeMutedEvent = ctx.oscillators.length;

    const webCaptions: SoundCaptionEvent[] = [];
    mutedWebEngine.onCaption((ev) => webCaptions.push(ev));

    const bus = new SimulationEventBus();
    mutedWebEngine.subscribeToEventBus(bus, () => ({ x: 32, halfViewCols: 10 }));
    bus.emit('chemistry:fireIgnited', { tx: 20, ty: 32, cause: 'gale_spark' });

    expect(ctx.oscillators.length).toBe(oscBeforeMutedEvent); // Zero Web Audio SFX played
    expect(webCaptions.length).toBe(1);
    expect(webCaptions[0].text).toBe('Brushfire crackling');
    expect(webCaptions[0].bearing).toBe('left');

    mutedWebEngine.dispose();
  });

  it('integrates live with Rev 5.0 SimulationEngine commands (terraform, bonfire music night, wind chime) for both audio synthesis and muted WCAG captions', () => {
    (globalThis as Record<string, unknown>).AudioContext = MockAudioContext;

    const sim = createRev4Engine(
      {
        seed: 'AUDIO-V5-LIVE-SIM',
        mapSize: 64,
        difficulty: 'standard_hearth',
        peacefulMode: false,
        startPreset: 'quick_hamlet',
      },
      DEFAULT_CONTENT,
    );

    const state = sim.getState();
    const cx = Math.floor(state.world.cabinAnchor.tx);
    const cy = Math.floor(state.world.cabinAnchor.ty);

    // Enable creative free-build so we can terraform and place Rev 5 props cleanly
    sim.dispatch({ type: 'SET_SANDBOX_RULES', patch: { creativeFreeBuild: true } });

    // Find a valid open tile near cabin to terraform
    let sculptTx = cx + 5;
    let sculptTy = cy + 5;
    for (let dy = -9; dy <= 9; dy++) {
      for (let dx = -9; dx <= 9; dx++) {
        if (Math.hypot(dx, dy) < 4) continue;
        const tx = cx + dx;
        const ty = cy + dy;
        const res = sim.dispatch({ type: 'TERRAFORM_TILE', tool: 'raise_hill', tx, ty });
        if (res.ok) {
          sculptTx = tx;
          sculptTy = ty;
          dy = 10;
          break;
        }
      }
    }

    // Trigger Bonfire Music Night through the live SimulationEngine debug command
    sim.dispatch({ type: 'SET_ACTIVE_EVENT_DEBUG', eventId: 'bonfire_music_night' });

    const liveEvents = sim.drainFrameEvents();
    expect(liveEvents.some((e) => e.type === 'sandbox:terraformed')).toBe(true);
    expect(liveEvents.some((e) => e.type === 'event:started')).toBe(true);

    // 1. Feed live events to an unlocked SoundEngine
    const liveAudio = new SoundEngine();
    liveAudio.unlock();
    const ctx = MockAudioContext.lastInstance!;
    liveAudio.consumeEvents(liveEvents, cx, 10, cy);

    const liveSnap = sim.getSnapshot();
    for (let i = 0; i < 6; i++) {
      ctx.currentTime += 0.2;
      liveAudio.updateAmbience(liveSnap, 0.2, cx, cy);
    }
    expect(liveAudio.getRecentCues().some((c) => c.tag === 'sandbox:terraformed')).toBe(true);
    expect(liveAudio.getDiagnostics().music!.bonfireStemActive).toBe(true);
    expect(liveAudio.getDiagnostics().music!.bonfireStepsPlayed).toBeGreaterThan(0);
    liveAudio.dispose();

    // 2. Feed identical live events to a muted headless SoundEngine -> captions still fire!
    delete (globalThis as Record<string, unknown>).AudioContext;
    const mutedCaptions: SpatialSoundCaptionEvent[] = [];
    const mutedAudio = new SoundEngine({
      musicMuted: true,
      sfxMuted: true,
      ambienceMuted: true,
      musicVolume: 0,
      sfxVolume: 0,
      ambienceVolume: 0,
    });
    mutedAudio.onCaption((ev) => mutedCaptions.push(ev as SpatialSoundCaptionEvent));
    mutedAudio.consumeEvents(liveEvents, cx, 10, cy);

    expect(mutedAudio.getRecentCues().length).toBe(0);
    expect(mutedCaptions.some((c) => c.text === 'Earth sculpted' && c.worldX === sculptTx + 0.5 && c.worldY === sculptTy + 0.5)).toBe(true);
    expect(mutedCaptions.some((c) => c.text === 'Bonfire music playing')).toBe(true);
    mutedAudio.dispose();
  });
});
