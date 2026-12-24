import type { SimEvent, SimEventType, SimulationEventBus } from '../core/events.ts';
import type { BuildingId, PetId, WorldLayer } from '../core/types.ts';
import type { AudioPrefs, IPlatformAdapter, ISoundEngine } from '../platform/types.ts';
import type { WorldSnapshot } from '../sim/types.ts';
import {
  AmbientBeds,
  computeThunderDelaySeconds,
  type AmbientBedLevels,
} from './ambientBeds.ts';
import {
  clampNum,
  createBrownNoiseBuffer,
  createPinkNoiseBuffer,
  createWhiteNoiseBuffer,
  DEFAULT_AUDIO_PREFS,
  safeDisconnect,
  setParamTarget,
  type AudioCueTrace,
} from './audioUtils.ts';
import { CavernAcousticBus, type CavernAcousticDiagnostics } from './cavernReverb.ts';
import { MusicSequencer, type MusicSequencerDiagnostics } from './musicSequencer.ts';
import { SfxSynth } from './sfxSynth.ts';

export { DEFAULT_AUDIO_PREFS, type AudioCueTrace };

const MUSIC_GAIN_SCALE = 0.85;
const SFX_GAIN_SCALE = 0.9;
const AMBIENCE_GAIN_SCALE = 0.85;

function getAudioContextCtor(): (new () => AudioContext) | null {
  const g = globalThis as unknown as {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
    window?: {
      AudioContext?: new () => AudioContext;
      webkitAudioContext?: new () => AudioContext;
    };
  };
  return (
    g.AudioContext ??
    g.webkitAudioContext ??
    g.window?.AudioContext ??
    g.window?.webkitAudioContext ??
    null
  );
}

function hasUserGestureActivation(): boolean {
  const nav = (
    globalThis as unknown as {
      navigator?: {
        userActivation?: {
          readonly isActive?: boolean;
          readonly hasBeenActive?: boolean;
        };
      };
    }
  ).navigator;
  const ua = nav?.userActivation;
  if (!ua) return true; // Headless / Node / environments without UserActivation API
  return Boolean(ua.isActive || ua.hasBeenActive);
}

function isPlatformAdapter(
  arg: AudioPrefs | IPlatformAdapter | undefined,
): arg is IPlatformAdapter {
  return Boolean(arg && typeof arg === 'object' && 'loadPrefs' in arg && 'savePrefs' in arg);
}

export interface AudioDiagnostics {
  readonly unlocked: boolean;
  readonly running: boolean;
  readonly loopsStarted: boolean;
  readonly disposed: boolean;
  readonly masterVolume: number;
  readonly masterMuted: boolean;
  readonly prefs: AudioPrefs;
  readonly ambient: AmbientBedLevels | null;
  readonly cavern: CavernAcousticDiagnostics | null;
  readonly music: MusicSequencerDiagnostics | null;
}

/**
 * Procedural Spatial Web Audio Engine for Hollow Hearth Rev 4.0 implementing `ISoundEngine`.
 *
 * Modular bus topology:
 * - Master Bus (`masterGain -> masterCompressor -> ctx.destination`)
 * - Music Bus (`MusicSequencer -> musicGain -> musicFilter -> masterGain` + cavern reverb send)
 * - SFX Bus (`SfxSynth -> panBuckets -> sfxGain -> cavernBus dry/wet -> masterGain`)
 * - Ambience Bus (`AmbientBeds -> cavernBus 180 Hz occlusion -> ambienceGain -> masterGain` + cave drips)
 *
 * Zero external audio samples, strictly deterministic seeded PRNG, zero direct web storage access,
 * and 100% graceful no-op degradation in headless Node / no-AudioContext environments.
 */
export class SoundEngine implements ISoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterCompressor: DynamicsCompressorNode | null = null;
  private musicGain: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;
  private sfxGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;

  // Modular Rev 4.0 audio subsystems
  private cavernBus: CavernAcousticBus | null = null;
  private ambientBeds: AmbientBeds | null = null;
  private musicSequencer: MusicSequencer | null = null;
  private sfxSynth: SfxSynth | null = null;

  private prefs: AudioPrefs;
  private masterVolume = 1.0;
  private masterMuted = false;
  private readonly onPrefsChanged: ((prefs: AudioPrefs) => void) | null;
  private disposed = false;
  private loopsStarted = false;
  private readonly onCtxStateChange = (): void => {
    this.ensureLoopsStarted();
  };

  // Rate throttling & synthetic headless clock
  private readonly lastPlayedAt = new Map<string, number>();
  private syntheticClock = 0;

  // Event-bus direct subscriptions (auto-cleaned on dispose)
  private readonly busUnsubscribers: Array<() => void> = [];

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

    if (
      partial.musicVolume !== undefined &&
      partial.musicVolume > 0 &&
      partial.musicMuted === undefined
    ) {
      next.musicMuted = false;
    }
    if (
      partial.sfxVolume !== undefined &&
      partial.sfxVolume > 0 &&
      partial.sfxMuted === undefined
    ) {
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

  public getMasterVolume(): number {
    return this.masterVolume;
  }

  public setMasterVolume(volume: number): void {
    if (!Number.isFinite(volume)) return;
    this.masterVolume = clampNum(volume, 0, 1);
    if (this.masterVolume > 0 && this.masterMuted) {
      this.masterMuted = false;
    }
    this.syncGains();
  }

  public isMasterMuted(): boolean {
    return this.masterMuted;
  }

  public setMasterMuted(muted: boolean): void {
    this.masterMuted = Boolean(muted);
    this.syncGains();
  }

  public getRecentCues(): readonly AudioCueTrace[] {
    return this.recentCues;
  }

  public clearRecentCues(): void {
    this.recentCues.length = 0;
  }

  public getDiagnostics(): AudioDiagnostics {
    return {
      unlocked: this.ctx !== null,
      running: this.ctx?.state === 'running',
      loopsStarted: this.loopsStarted,
      disposed: this.disposed,
      masterVolume: this.masterVolume,
      masterMuted: this.masterMuted,
      prefs: { ...this.prefs },
      ambient: this.ambientBeds?.getLevels() ?? null,
      cavern: this.cavernBus?.getDiagnostics() ?? null,
      music: this.musicSequencer?.getDiagnostics() ?? null,
    };
  }

  /** Exposes CavernAcousticBus for targeted diagnostics and unit verification. */
  public getCavernBus(): CavernAcousticBus | null {
    return this.cavernBus;
  }

  /** Exposes AmbientBeds for targeted diagnostics and unit verification. */
  public getAmbientBeds(): AmbientBeds | null {
    return this.ambientBeds;
  }

  /** Exposes MusicSequencer for targeted diagnostics and unit verification. */
  public getMusicSequencer(): MusicSequencer | null {
    return this.musicSequencer;
  }

  private recordCue(
    tag: string,
    pan: number,
    detail?: string,
    scheduledDelaySec?: number,
  ): void {
    if (this.recentCues.length >= 64) {
      this.recentCues.shift();
    }
    const entry: AudioCueTrace =
      scheduledDelaySec !== undefined
        ? { tag, pan, detail, scheduledDelaySec }
        : detail !== undefined
          ? { tag, pan, detail }
          : { tag, pan };
    this.recentCues.push(entry);
  }

  private effectiveMasterGain(): number {
    return this.masterMuted ? 0 : this.masterVolume;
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

  private ensureLoopsStarted(): void {
    if (this.disposed || this.loopsStarted || !this.ctx || this.ctx.state !== 'running') {
      return;
    }
    this.loopsStarted = true;
    this.cavernBus?.startLoops();
    this.ambientBeds?.startLoops();
    this.musicSequencer?.startLoops();
  }

  /**
   * Lazily initializes all Web Audio buses and subsystems on first user gesture.
   * Strictly gates AudioContext creation and looping bed `.start()` calls behind user activation
   * and `ctx.state === 'running'` to emit ZERO browser autoplay warnings on non-gesture triggers.
   * Safe zero-throw no-op in headless Node or restricted browser environments.
   */
  public unlock(): void {
    if (this.disposed) return;
    try {
      if (!this.ctx) {
        if (!hasUserGestureActivation()) return;
        const Ctor = getAudioContextCtor();
        if (!Ctor) return;
        const ctx = new Ctor();
        this.ctx = ctx;

        // 1. Master dynamics compressor & master bus
        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -14;
        compressor.knee.value = 18;
        compressor.ratio.value = 4;
        compressor.attack.value = 0.005;
        compressor.release.value = 0.14;
        compressor.connect(ctx.destination);
        this.masterCompressor = compressor;

        const masterGain = ctx.createGain();
        masterGain.gain.value = this.effectiveMasterGain();
        masterGain.connect(compressor);
        this.masterGain = masterGain;

        // 2. Music bus
        const musicFilter = ctx.createBiquadFilter();
        musicFilter.type = 'lowpass';
        musicFilter.frequency.value = 3400;
        musicFilter.Q.value = 0.6;
        musicFilter.connect(masterGain);
        this.musicFilter = musicFilter;

        const musicGain = ctx.createGain();
        musicGain.gain.value = this.effectiveMusicGain();
        musicGain.connect(musicFilter);
        this.musicGain = musicGain;

        // 3. Ambience bus
        const ambienceGain = ctx.createGain();
        ambienceGain.gain.value = this.effectiveAmbienceGain();
        ambienceGain.connect(masterGain);
        this.ambienceGain = ambienceGain;

        // 4. SFX bus
        const sfxGain = ctx.createGain();
        sfxGain.gain.value = this.effectiveSfxGain();
        this.sfxGain = sfxGain;

        // 5. Shared deterministic procedural noise buffers (pink, white, brown)
        const pinkNoise = createPinkNoiseBuffer(ctx, 2.0, 0x12345678);
        const whiteNoise = createWhiteNoiseBuffer(ctx, 2.0, 0x51a7beef);
        const brownNoise = createBrownNoiseBuffer(ctx, 2.5, 0x9e3779b9);

        // 6. Cavern Acoustic Bus (180 Hz surface-storm occlusion + synthetic IR Convolver reverb + drips)
        const cavernBus = new CavernAcousticBus(ctx, masterGain, ambienceGain, pinkNoise);
        this.cavernBus = cavernBus;

        // Route SFX & Music through Cavern parallel dry/wet reverb network
        sfxGain.connect(cavernBus.getSfxDryInput());
        sfxGain.connect(cavernBus.getSfxReverbSendInput());
        musicFilter.connect(cavernBus.getMusicReverbSendInput());

        // 7. Continuous Weather, Water & Hearth Ambient Beds (routed through Cavern surface occlusion!)
        this.ambientBeds = new AmbientBeds(
          ctx,
          cavernBus.getSurfaceOcclusionInput(),
          ambienceGain,
          pinkNoise,
          whiteNoise,
          brownNoise,
        );

        // 8. Adaptive Music Sequencer (Day kalimba, 3/4 Night waltz, Dawn Maj7, Frost celesta, Cavern drone)
        this.musicSequencer = new MusicSequencer(ctx, musicGain, musicFilter);

        // 9. Spatial SFX & Companion Voice Synthesizer
        this.sfxSynth = new SfxSynth(ctx, sfxGain, pinkNoise, whiteNoise);

        if (typeof ctx.addEventListener === 'function') {
          ctx.addEventListener('statechange', this.onCtxStateChange);
        }
      }

      if (this.ctx.state === 'running') {
        this.ensureLoopsStarted();
      } else if (this.ctx.state === 'suspended' && hasUserGestureActivation()) {
        void this.ctx
          .resume()
          .then(() => {
            this.ensureLoopsStarted();
          })
          .catch(() => {
            // Ignore autoplay-policy rejections prior to user gesture
          });
      }
    } catch {
      // Safe headless/restricted browser degradation
    }
  }

  private syncGains(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.masterGain) {
      this.masterGain.gain.cancelScheduledValues(now);
      setParamTarget(this.masterGain.gain, this.effectiveMasterGain(), now, 0.04);
    }
    if (this.musicGain) {
      this.musicGain.gain.cancelScheduledValues(now);
      setParamTarget(this.musicGain.gain, this.effectiveMusicGain(), now, 0.05);
    }
    if (this.sfxGain) {
      this.sfxGain.gain.cancelScheduledValues(now);
      setParamTarget(this.sfxGain.gain, this.effectiveSfxGain(), now, 0.04);
    }
    if (this.ambienceGain) {
      this.ambienceGain.gain.cancelScheduledValues(now);
      setParamTarget(this.ambienceGain.gain, this.effectiveAmbienceGain(), now, 0.06);
    }
  }

  /**
   * Optional direct SimulationEventBus hookup (auto-unsubscribed on `dispose()`).
   * Use either `subscribeToEventBus(...)` OR frame-batched `consumeEvents(...)` — not both on the same bus.
   */
  public subscribeToEventBus(
    bus: SimulationEventBus,
    getListener?: () => { x: number; halfViewCols: number },
  ): () => void {
    const resolveListener = (): { x: number; halfViewCols: number } =>
      getListener ? getListener() : { x: 0, halfViewCols: 12 };

    const subscribedTypes: readonly SimEventType[] = [
      'weather:changed',
      'weather:lightning',
      'cavern:layerChanged',
      'cavern:portalDiscovered',
      'wildlife:spooked',
      'flora:bloomed',
      'phase:changed',
      'dawn:resolved',
    ];

    const localUnsubs: Array<() => void> = [];
    for (const type of subscribedTypes) {
      const unsub = bus.on(type, (payload) => {
        if (this.disposed) return;
        const { x, halfViewCols } = resolveListener();
        const syntheticEvent = { seq: 0, type, payload } as SimEvent;
        this.consumeEvents([syntheticEvent], x, halfViewCols);
      });
      localUnsubs.push(unsub);
      this.busUnsubscribers.push(unsub);
    }

    return () => {
      for (const unsub of localUnsubs) {
        unsub();
        const idx = this.busUnsubscribers.indexOf(unsub);
        if (idx >= 0) this.busUnsubscribers.splice(idx, 1);
      }
    };
  }

  /**
   * Convenience Rev 4.0 alias forwarding to `ISoundEngine.updateAmbience(...)`.
   */
  public update(
    snapshot: WorldSnapshot,
    dtSeconds: number,
    cameraX: number,
    cameraY: number,
  ): void {
    this.updateAmbience(snapshot, dtSeconds, cameraX, cameraY);
  }

  /**
   * Smoothly updates wind/rain/surf/stream/waterfall beds, cavern occlusion/reverb/drips,
   * hearth crackles, and the adaptive music sequencer.
   */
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
    this.ensureLoopsStarted();
    const now = this.ctx.currentTime;
    const ambienceEnabled = !this.prefs.ambienceMuted && this.prefs.ambienceVolume > 0.01;
    const musicEnabled = !this.prefs.musicMuted && this.prefs.musicVolume > 0.01;

    // 1. Update Cavern Acoustic Bus (180 Hz occlusion filter, wet/dry reverb, stone air & echoing cave drips)
    this.cavernBus?.update(
      snapshot,
      dt,
      now,
      cameraX,
      cameraY,
      ambienceEnabled,
      this.prefs.ambienceVolume,
      (dripPan) => {
        this.recordCue('cavern:drip', dripPan);
      },
    );

    // 2. Update Continuous Weather, Water & Hearth Soundscapes + Ambient Wildlife Calls
    this.ambientBeds?.update(snapshot, dt, now, cameraX, cameraY, ambienceEnabled, {
      onOwlHoot: (time, pan) => {
        if (!this.sfxSynth || !ambienceEnabled) return;
        this.recordCue('ambient:owl', pan);
        this.sfxSynth.playOwlHoot(time, pan);
      },
      onCrowCaw: (time, pan) => {
        if (!this.sfxSynth || !ambienceEnabled) return;
        this.recordCue('ambient:crow', pan);
        this.sfxSynth.playCrowCaw(time, pan);
      },
      onFishSplash: (time, pan) => {
        if (!this.sfxSynth || !ambienceEnabled) return;
        this.recordCue('ambient:fishSplash', pan);
        this.sfxSynth.playFishSplash(time, pan);
      },
    });

    // 3. Update Adaptive Procedural Music Sequencer (Kalimba Day, 3/4 Night Waltz, Frost Celesta, Cavern Drone)
    this.musicSequencer?.update(snapshot, dt, now, musicEnabled);
  }

  public playUiClick(): void {
    if (this.disposed || this.prefs.sfxMuted || this.prefs.sfxVolume <= 0.005) return;
    const now = this.ctx ? this.ctx.currentTime : this.syntheticClock;
    if (!this.allowThrottle('ui_click', now, 0.035)) return;
    this.recordCue('ui_click', 0);

    if (!this.ctx || !this.sfxSynth || this.ctx.state !== 'running') return;
    this.sfxSynth.playUiClick(now);
  }

  public playHoverTick(): void {
    if (this.disposed || this.prefs.sfxMuted || this.prefs.sfxVolume <= 0.005) return;
    const now = this.ctx ? this.ctx.currentTime : this.syntheticClock;
    if (!this.allowThrottle('ui_hover', now, 0.065)) return;
    this.recordCue('ui_hover', 0);

    if (!this.ctx || !this.sfxSynth || this.ctx.state !== 'running') return;
    this.sfxSynth.playHoverTick(now);
  }

  /**
   * Consumes strongly typed SimEvent batches with spatial stereo panning, rate throttling,
   * distance-delayed stereo Thunder, and instant Cavern layer acoustic transitions.
   */
  public consumeEvents(
    events: readonly SimEvent[],
    listenerX: number,
    halfViewCols: number,
  ): void {
    if (this.disposed) return;

    const now = this.ctx ? this.ctx.currentTime : this.syntheticClock;
    const span = Math.max(3, Number.isFinite(halfViewCols) ? halfViewCols : 8);
    const sfxAllowed = !this.prefs.sfxMuted && this.prefs.sfxVolume > 0.005;
    const ambienceAllowed = !this.prefs.ambienceMuted && this.prefs.ambienceVolume > 0.005;
    const ctxRunning = Boolean(this.ctx && this.ctx.state === 'running');

    let playedThisBatch = 0;

    for (const ev of events) {
      if (ev.type === 'notice:feedback') continue;

      const eventX = this.extractEventWorldX(ev);
      const pan =
        eventX !== null && Number.isFinite(listenerX)
          ? clampNum((eventX - listenerX) / span, -0.75, 0.75)
          : 0;

      // 1. Acoustic Layer Transition ALWAYS updates Cavern occlusion/reverb even when SFX is muted
      if (ev.type === 'cavern:layerChanged') {
        const p = ev.payload as { layer: WorldLayer };
        if (this.cavernBus) {
          this.cavernBus.setLayer(p.layer, now);
        }
        if (sfxAllowed && this.allowThrottle('cavern:layerChanged', now, 0.08)) {
          if (this.sfxSynth && ctxRunning) {
            this.sfxSynth.dispatchEventCue(ev, now, 0, true, (tag, pPan, detail) =>
              this.recordCue(tag, pPan, detail),
            );
          } else {
            this.recordCue(p.layer === 1 ? 'cavern:dive' : 'cavern:emerge', 0, `layer:${p.layer}`);
          }
        }
        continue;
      }

      // 2. Distance-Delayed Stereo Thunder belongs to the Ambience / Weather bus
      if (ev.type === 'weather:lightning') {
        if (!ambienceAllowed) continue;
        if (!this.allowThrottle('weather:lightning', now, 0.25)) continue;
        const p = ev.payload as { wx: number; wz: number; distanceFactor: number; intensity: number };
        const boltPan = Number.isFinite(listenerX)
          ? clampNum((p.wx - listenerX) / span, -0.85, 0.85)
          : 0;
        const delaySec = computeThunderDelaySeconds(p.distanceFactor);

        if (this.ambientBeds && ctxRunning) {
          const scheduled = this.ambientBeds.triggerLightningThunder(
            now,
            p.distanceFactor,
            p.intensity,
            boltPan,
          );
          this.recordCue('weather:thunder', scheduled.pan, 'lightning', scheduled.delaySeconds);
        } else {
          this.recordCue('weather:thunder', boltPan, 'lightning', delaySec);
        }
        continue;
      }

      // 3. Weather transition subtle accent (gated on ambience OR sfx active)
      if (ev.type === 'weather:changed') {
        if (!ambienceAllowed && !sfxAllowed) continue;
        if (!this.allowThrottle('weather:changed', now, 0.5)) continue;
        if (this.sfxSynth && ctxRunning) {
          this.sfxSynth.dispatchEventCue(ev, now, 0, true, (tag, pPan, detail) =>
            this.recordCue(tag, pPan, detail),
          );
        } else {
          const p = ev.payload as { next: string };
          this.recordCue('weather:changed', 0, p.next);
        }
        continue;
      }

      // 4. All gameplay, pet, wildlife, cavern-portal, and combat SFX
      if (!sfxAllowed) continue;
      if (playedThisBatch >= 12) break;

      const throttleKey = this.getThrottleKey(ev);
      const minGap = this.getThrottleGap(ev.type);
      if (!this.allowThrottle(throttleKey, now, minGap)) continue;

      const offset = playedThisBatch * 0.004;
      if (this.sfxSynth && ctxRunning) {
        this.sfxSynth.dispatchEventCue(ev, now + offset, pan, true, (tag, pPan, detail) =>
          this.recordCue(tag, pPan, detail),
        );
      } else {
        this.recordHeadlessEventCue(ev, pan);
      }
      playedThisBatch += 1;
    }
  }

  /**
   * Records cue trace tags cleanly in headless/suspended mode when `sfxSynth` is not running.
   */
  private recordHeadlessEventCue(ev: SimEvent, pan: number): void {
    switch (ev.type) {
      case 'tile:changed': {
        const p = ev.payload as { reason: string };
        if (p.reason === 'till' || p.reason === 'path') {
          this.recordCue(`tile:${p.reason}`, pan);
        }
        break;
      }
      case 'obstacle:hit': {
        const p = ev.payload as { kind: string; cleared: boolean };
        this.recordCue(`obstacle:${p.kind}`, pan, p.cleared ? 'cleared' : 'hit');
        break;
      }
      case 'crop:watered': {
        const p = ev.payload as { byRain?: boolean };
        if (!p.byRain) this.recordCue('crop:watered', pan);
        break;
      }
      case 'crop:harvested': {
        const p = ev.payload as { doubled: boolean };
        this.recordCue(p.doubled ? 'crop:harvested:doubled' : 'crop:harvested', pan);
        break;
      }
      case 'building:placed': {
        const p = ev.payload as { defId: BuildingId };
        this.recordCue('building:placed', pan, p.defId);
        break;
      }
      case 'building:damaged': {
        const p = ev.payload as { defId: BuildingId };
        this.recordCue(p.defId === 'cabin_hearth' ? 'cabin:hit' : 'building:damaged', pan);
        break;
      }
      case 'recipe:crafted': {
        const p = ev.payload as { recipeId: string };
        this.recordCue('recipe:crafted', pan, p.recipeId);
        break;
      }
      case 'shrine:cleansed': {
        const p = ev.payload as { shrineId: string };
        this.recordCue('shrine:cleansed', pan, p.shrineId);
        break;
      }
      case 'pet:petted':
      case 'pet:adopted':
      case 'pet:alert': {
        const p = ev.payload as { petId: PetId };
        this.recordCue(`pet:${p.petId}`, pan, ev.type);
        break;
      }
      case 'combat:towerFired': {
        const p = ev.payload as { defId: BuildingId };
        this.recordCue(`tower:${p.defId}`, pan);
        break;
      }
      case 'combat:enemyDied': {
        const p = ev.payload as { isBoss: boolean };
        this.recordCue(p.isBoss ? 'combat:bossDied' : 'combat:enemyDied', pan);
        break;
      }
      case 'drop:collected': {
        const p = ev.payload as { witchstone: number };
        this.recordCue('drop:collected', pan, p.witchstone > 0 ? 'witchstone' : 'embers');
        break;
      }
      case 'phase:changed': {
        const p = ev.payload as { phase: string };
        this.recordCue(`phase:${p.phase}`, 0);
        break;
      }
      case 'dawn:resolved': {
        const p = ev.payload as { survived: boolean };
        this.recordCue(p.survived ? 'dawn:survived' : 'dawn:recovery', 0);
        break;
      }
      case 'cavern:portalDiscovered': {
        const p = ev.payload as { cavernBiome: string };
        this.recordCue('cavern:portalDiscovered', pan, p.cavernBiome);
        break;
      }
      case 'wildlife:spooked': {
        const p = ev.payload as { wildlifeId: string };
        this.recordCue(`wildlife:${p.wildlifeId}`, pan, 'spooked');
        break;
      }
      case 'flora:bloomed': {
        const p = ev.payload as { kind: string };
        this.recordCue(`flora:${p.kind}`, pan);
        break;
      }
      default:
        this.recordCue(ev.type, pan);
        break;
    }
  }

  private extractEventWorldX(ev: SimEvent): number | null {
    const p = ev.payload as Record<string, unknown>;
    if (typeof p.wx === 'number') return p.wx;
    if (typeof p.tx === 'number') return p.tx + 0.5;
    if (typeof p.surfaceTx === 'number') return p.surfaceTx + 0.5;
    if (typeof p.focusX === 'number') return p.focusX;
    if (typeof p.originX === 'number') return p.originX;
    if (typeof p.avgThreatX === 'number') return p.avgThreatX;
    return null;
  }

  private getThrottleKey(ev: SimEvent): string {
    if (ev.type === 'combat:towerFired') {
      const p = ev.payload as { defId: BuildingId };
      return `tower_fire:${p.defId}`;
    }
    if (ev.type === 'pet:petted' || ev.type === 'pet:adopted' || ev.type === 'pet:alert') {
      const p = ev.payload as { petId: PetId };
      return `pet:${p.petId}`;
    }
    if (ev.type === 'wildlife:spooked') {
      const p = ev.payload as { wildlifeId: string };
      return `wildlife:${p.wildlifeId}`;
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
      case 'flora:bloomed':
        return 0.75;
      case 'wildlife:spooked':
        return 0.18;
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

  public dispose(): void {
    this.disposed = true;

    for (const unsub of this.busUnsubscribers) {
      try {
        unsub();
      } catch {
        // Ignore unsubscribe errors
      }
    }
    this.busUnsubscribers.length = 0;

    this.ambientBeds?.dispose();
    this.musicSequencer?.dispose();
    this.sfxSynth?.dispose();
    this.cavernBus?.dispose();

    safeDisconnect(this.musicGain);
    safeDisconnect(this.musicFilter);
    safeDisconnect(this.ambienceGain);
    safeDisconnect(this.sfxGain);
    safeDisconnect(this.masterGain);
    safeDisconnect(this.masterCompressor);

    if (this.ctx) {
      if (typeof this.ctx.removeEventListener === 'function') {
        this.ctx.removeEventListener('statechange', this.onCtxStateChange);
      }
      void this.ctx.close().catch(() => {
        // Ignore close errors
      });
    }
    this.loopsStarted = false;

    this.ambientBeds = null;
    this.musicSequencer = null;
    this.sfxSynth = null;
    this.cavernBus = null;
    this.musicGain = null;
    this.musicFilter = null;
    this.ambienceGain = null;
    this.sfxGain = null;
    this.masterGain = null;
    this.masterCompressor = null;
    this.ctx = null;
    this.lastPlayedAt.clear();
  }
}

export function createSoundEngine(): SoundEngine;
export function createSoundEngine(platform: IPlatformAdapter): SoundEngine;
export function createSoundEngine(
  initialPrefs: AudioPrefs,
  onPrefsChanged?: (prefs: AudioPrefs) => void,
): SoundEngine;
export function createSoundEngine(
  initialPrefsOrPlatform?: AudioPrefs | IPlatformAdapter,
  onPrefsChanged?: (prefs: AudioPrefs) => void,
): SoundEngine {
  if (isPlatformAdapter(initialPrefsOrPlatform)) {
    return new SoundEngine(initialPrefsOrPlatform);
  }
  if (initialPrefsOrPlatform) {
    return new SoundEngine(initialPrefsOrPlatform, onPrefsChanged);
  }
  return new SoundEngine();
}
