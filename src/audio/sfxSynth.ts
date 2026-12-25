import type { SimEvent } from '../core/events.ts';
import type {
  BuildingId,
  EmergentEventId,
  ObstacleKind,
  PetId,
  Phase,
  RecipeId,
  ResourceId,
  ShrineId,
  TerraformToolId,
  WeatherId,
  WildlifeId,
  WorldLayer,
} from '../core/types.ts';
import { clampNum, DeterministicAudioRng, midiToFreq, safeDisconnect } from './audioUtils.ts';

const PAN_BUCKET_POSITIONS: readonly number[] = [-0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75];

// Ascending ember drop pickup pentatonic chimes
const DROP_CHIME_NOTES: readonly number[] = [81, 84, 86, 88, 91, 93, 96];

// Rev 5.0 Pentatonic brass wind-chime frequencies (D5, E5, F#5, A5, B5, D6, E6, F#6)
const WIND_CHIME_FREQS: readonly number[] = [
  587.33, 659.25, 739.99, 880.0, 987.77, 1174.66, 1318.51, 1479.98,
];

export type CueRecorder = (tag: string, pan: number, detail?: string) => void;

/**
 * Rev 4.0 Procedural Spatial SFX & Voice Synthesizer:
 * - Zero-GC pre-allocated 7-bucket stereo panning
 * - Preserves 100% of Rev 3 gameplay, UI, building, harvest, combat SFX, and all 6 Pet voices
 *   (Bramble purr/meow, Poe caw, Pip croak, Wisp bark/howl, Ember yip, Pipistrelle squeak)
 * - Adds crisp Rev 4 living-world cues: cave portal discovery chord, layer dive/emerge whoosh,
 *   Witchstone crystal chime, bridge timber thud, Frostward tea pour, weather transition accent,
 *   and wildlife owl dusk hoot / crow caw / fish splash!
 */
export class SfxSynth {
  private readonly ctx: AudioContext;
  private readonly sfxGain: GainNode;
  private readonly pinkNoise: AudioBuffer;
  private readonly whiteNoise: AudioBuffer;
  private readonly rng = new DeterministicAudioRng(0x4f91e307);

  private panBuckets: AudioNode[] = [];
  private dropComboIndex = 0;
  private lastDropAt = -10;

  constructor(
    ctx: AudioContext,
    sfxGain: GainNode,
    pinkNoise: AudioBuffer,
    whiteNoise: AudioBuffer,
  ) {
    this.ctx = ctx;
    this.sfxGain = sfxGain;
    this.pinkNoise = pinkNoise;
    this.whiteNoise = whiteNoise;
    this.initStereoPanBuckets();
  }

  private initStereoPanBuckets(): void {
    this.panBuckets = [];
    const hasPanner = typeof this.ctx.createStereoPanner === 'function';
    for (const pos of PAN_BUCKET_POSITIONS) {
      if (hasPanner) {
        try {
          const panner = this.ctx.createStereoPanner();
          panner.pan.value = pos;
          panner.connect(this.sfxGain);
          this.panBuckets.push(panner);
          continue;
        } catch {
          // Fallback to center sfxGain
        }
      }
      this.panBuckets.push(this.sfxGain);
    }
  }

  private getDestination(pan = 0): AudioNode {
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

  public playUiClick(now: number): void {
    this.playTone(520, 340, now, 0.045, 0.11, 'triangle', 0);
    this.playTone(980, 740, now, 0.025, 0.04, 'sine', 0);
  }

  public playHoverTick(now: number): void {
    this.playTone(760, 520, now, 0.018, 0.032, 'triangle', 0);
  }

  /**
   * Dispatches typed SimEvents into spatial Web Audio cues (always recording trace tags via `recordCue`).
   */
  public dispatchEventCue(
    ev: SimEvent,
    t: number,
    pan: number,
    canPlayWebAudio: boolean,
    recordCue: CueRecorder,
  ): void {
    switch (ev.type) {
      case 'tile:changed': {
        const p = ev.payload as {
          reason: 'till' | 'water' | 'path' | 'obstacle' | 'building' | 'terraform';
        };
        if (p.reason === 'till') {
          recordCue('tile:till', pan);
          if (canPlayWebAudio) {
            this.playTone(142, 62, t, 0.095, 0.22, 'sine', pan);
            this.playNoiseBurst(t + 0.01, 0.09, 600, 'lowpass', 0.15, pan);
          }
        } else if (p.reason === 'path') {
          recordCue('tile:path', pan);
          if (canPlayWebAudio) {
            this.playTone(340, 220, t, 0.055, 0.15, 'triangle', pan);
            this.playNoiseBurst(t, 0.045, 1100, 'bandpass', 0.09, pan);
          }
        }
        break;
      }

      case 'obstacle:hit': {
        const p = ev.payload as { kind: ObstacleKind; cleared: boolean };
        recordCue(`obstacle:${p.kind}`, pan, p.cleared ? 'cleared' : 'hit');
        if (!canPlayWebAudio) break;
        if (p.kind === 'witchstone_vein') {
          this.playTone(165, 72, t, 0.07, 0.18, 'triangle', pan);
          this.playWitchstoneChime(t + 0.01, pan, p.cleared ? 1.0 : 0.65);
          if (p.cleared) {
            this.playNoiseBurst(t + 0.05, 0.12, 520, 'lowpass', 0.13, pan);
          }
        } else if (p.kind === 'stone_boulder' || p.kind === 'stalagmite') {
          this.playTone(p.kind === 'stalagmite' ? 1680 : 1520, 1340, t, 0.09, 0.13, 'sine', pan);
          this.playTone(2100, 1850, t, 0.08, 0.09, 'triangle', pan);
          this.playTone(165, 72, t, 0.07, 0.18, 'triangle', pan);
          if (p.cleared) {
            this.playNoiseBurst(t + 0.05, 0.12, 520, 'lowpass', 0.14, pan);
            this.playTone(1046, 1318, t + 0.08, 0.14, 0.1, 'sine', pan);
          }
        } else if (p.kind === 'glowcap_cluster') {
          // Soft resonant fungal bioluminescent pop
          this.playTone(340, 680, t, 0.075, 0.14, 'sine', pan);
          this.playTone(880, 1174.66, t + 0.03, 0.11, 0.09, 'triangle', pan);
          if (p.cleared) {
            this.playTone(1318.51, 1567.98, t + 0.08, 0.16, 0.1, 'sine', pan);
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
        recordCue('crop:planted', pan);
        if (canPlayWebAudio) {
          this.playTone(320, 610, t, 0.08, 0.16, 'sine', pan);
          this.playTone(660, 780, t + 0.05, 0.06, 0.09, 'triangle', pan);
        }
        break;

      case 'crop:watered': {
        const p = ev.payload as { byRain?: boolean };
        // Rain auto-waters outdoor fields continuously; skip per-tile splash spam when watered by rain
        if (p.byRain) break;
        recordCue('crop:watered', pan);
        if (canPlayWebAudio) {
          this.playNoiseBurst(t, 0.13, 1900, 'bandpass', 0.11, pan);
          this.playTone(540, 920, t + 0.015, 0.07, 0.13, 'sine', pan);
          this.playTone(720, 1180, t + 0.075, 0.085, 0.11, 'sine', pan);
        }
        break;
      }

      case 'crop:harvested': {
        const p = ev.payload as { doubled: boolean };
        recordCue(p.doubled ? 'crop:harvested:doubled' : 'crop:harvested', pan);
        if (!canPlayWebAudio) break;
        this.playTone(698.46, 698.46, t, 0.16, 0.15, 'sine', pan);
        this.playTone(880, 880, t + 0.055, 0.18, 0.15, 'sine', pan);
        this.playTone(1046.5, 1046.5, t + 0.11, 0.24, 0.16, 'triangle', pan);
        if (p.doubled) {
          // Crisp 4th harmonic celebratory bonus chime (preserved 1396.91 Hz invariant)
          this.playTone(1396.91, 1396.91, t + 0.165, 0.32, 0.17, 'sine', pan);
        }
        break;
      }

      case 'building:placed': {
        const p = ev.payload as { defId: BuildingId };
        recordCue('building:placed', pan, p.defId);
        if (!canPlayWebAudio) break;
        if (p.defId === 'timber_bridge') {
          this.playBridgeTimberThud(t, pan);
        } else if (p.defId === 'stone_stepping_ford') {
          // Flat mossy stone placement + brook splash
          this.playTone(190, 95, t, 0.11, 0.22, 'triangle', pan);
          this.playNoiseBurst(t + 0.03, 0.16, 1650, 'bandpass', 0.1, pan);
          this.playTone(520, 680, t + 0.06, 0.12, 0.085, 'sine', pan);
        } else {
          this.playTone(180, 92, t, 0.09, 0.22, 'triangle', pan);
          this.playTone(261.6, 261.6, t + 0.03, 0.14, 0.12, 'triangle', pan);
          this.playTone(392, 392, t + 0.07, 0.16, 0.12, 'sine', pan);
          this.playTone(523.25, 523.25, t + 0.11, 0.22, 0.14, 'sine', pan);
          if (p.defId === 'cavern_lantern') {
            this.playWitchstoneChime(t + 0.08, pan, 0.72);
          } else if (p.defId === 'weathervane_windmill') {
            this.playNoiseBurst(t + 0.06, 0.12, 1350, 'bandpass', 0.08, pan);
          } else if (p.defId === 'hearth_bonfire') {
            this.playNoiseBurst(t + 0.05, 0.24, 520, 'lowpass', 0.16, pan);
            this.playNoiseBurst(t + 0.09, 0.11, 2300, 'bandpass', 0.07, pan);
          } else if (p.defId === 'wind_chime_post') {
            this.playWindChime(t + 0.08, pan, 0.55, 2);
          } else if (p.defId === 'autumn_birdhouse') {
            this.playTone(1760, 2349.32, t + 0.1, 0.075, 0.065, 'sine', pan);
            this.playTone(2093, 1760, t + 0.19, 0.085, 0.055, 'sine', pan);
          } else if (p.defId === 'wishing_lantern_arch') {
            this.playTone(587.33, 880, t + 0.08, 0.2, 0.09, 'sine', pan);
            this.playTone(1174.66, 1318.51, t + 0.15, 0.26, 0.075, 'triangle', pan);
          }
        }
        break;
      }

      case 'building:upgraded':
        recordCue('building:upgraded', pan);
        if (canPlayWebAudio) {
          const notes = [587.33, 739.99, 880, 1174.66];
          notes.forEach((f, idx) => {
            this.playTone(
              f,
              f,
              t + idx * 0.055,
              0.22,
              0.13,
              idx % 2 === 0 ? 'sine' : 'triangle',
              pan,
            );
          });
        }
        break;

      case 'building:damaged': {
        const p = ev.payload as { defId: BuildingId; ruined: boolean };
        recordCue(p.defId === 'cabin_hearth' ? 'cabin:hit' : 'building:damaged', pan);
        if (!canPlayWebAudio) break;
        if (p.defId === 'cabin_hearth') {
          this.playTone(132, 54, t, 0.16, 0.24, 'triangle', pan);
          this.playTone(196, 110, t + 0.02, 0.14, 0.12, 'sine', pan);
        } else {
          this.playTone(280, 130, t, 0.075, 0.15, 'triangle', pan);
          this.playNoiseBurst(
            t,
            p.ruined ? 0.16 : 0.05,
            760,
            'bandpass',
            p.ruined ? 0.14 : 0.08,
            pan,
          );
        }
        break;
      }

      case 'building:repaired':
        recordCue('building:repaired', pan);
        if (canPlayWebAudio) {
          this.playTone(260, 140, t, 0.07, 0.2, 'triangle', pan);
          this.playTone(280, 150, t + 0.09, 0.07, 0.2, 'triangle', pan);
          this.playTone(523.25, 587.33, t + 0.16, 0.22, 0.12, 'sine', pan);
        }
        break;

      case 'building:salvaged':
        recordCue('building:salvaged', pan);
        if (canPlayWebAudio) {
          this.playTone(460, 290, t, 0.09, 0.16, 'triangle', pan);
          this.playTone(310, 210, t + 0.07, 0.1, 0.14, 'triangle', pan);
          this.playTone(980, 1120, t + 0.12, 0.12, 0.08, 'sine', pan);
        }
        break;

      case 'cabin:stoked':
        recordCue('cabin:stoked', pan);
        if (canPlayWebAudio) {
          this.playNoiseBurst(t, 0.34, 420, 'lowpass', 0.2, pan);
          this.playNoiseBurst(t + 0.04, 0.18, 1200, 'bandpass', 0.1, pan);
          this.playTone(293.66, 329.63, t + 0.03, 0.28, 0.13, 'sine', pan);
          this.playTone(440, 440, t + 0.09, 0.32, 0.11, 'triangle', pan);
        }
        break;

      case 'cabin:upgraded':
        recordCue('cabin:upgraded', pan);
        if (canPlayWebAudio) {
          const fanfare = [293.66, 369.99, 440, 554.37, 587.33, 880];
          fanfare.forEach((f, idx) => {
            this.playTone(f, f, t + idx * 0.075, 0.42, 0.14, idx < 3 ? 'triangle' : 'sine', pan);
          });
        }
        break;

      case 'recipe:crafted': {
        const p = ev.payload as { recipeId: RecipeId };
        recordCue('recipe:crafted', pan, p.recipeId);
        if (!canPlayWebAudio) break;
        if (p.recipeId === 'frostward_tea') {
          this.playFrostwardTeaPour(t, pan);
        } else if (p.recipeId === 'crystal_lens') {
          this.playWitchstoneChime(t, pan, 1.0);
          this.playTone(587.33, 880, t + 0.08, 0.24, 0.11, 'sine', pan);
        } else {
          this.playTone(270, 460, t, 0.075, 0.14, 'sine', pan);
          this.playTone(340, 560, t + 0.085, 0.075, 0.14, 'sine', pan);
          this.playTone(420, 720, t + 0.17, 0.085, 0.14, 'sine', pan);
          this.playTone(880, 1046.5, t + 0.25, 0.28, 0.13, 'triangle', pan);
        }
        break;
      }

      case 'fog:reclaimed':
        recordCue('fog:reclaimed', pan);
        if (canPlayWebAudio) {
          this.playTone(880, 1046.5, t, 0.2, 0.09, 'sine', pan);
          this.playTone(1174.66, 1318.51, t + 0.06, 0.24, 0.08, 'sine', pan);
          this.playTone(1567.98, 1760, t + 0.12, 0.28, 0.07, 'triangle', pan);
        }
        break;

      case 'shrine:discovered':
        recordCue('shrine:discovered', pan);
        if (canPlayWebAudio) {
          this.playTone(587.33, 587.33, t, 0.35, 0.09, 'sine', pan);
          this.playTone(880, 880, t + 0.12, 0.45, 0.09, 'triangle', pan);
        }
        break;

      case 'shrine:cleansed': {
        const p = ev.payload as { shrineId: ShrineId };
        recordCue('shrine:cleansed', pan, p.shrineId);
        if (canPlayWebAudio) {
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
          if (p.shrineId === 'deepheart_sanctum') {
            this.playWitchstoneChime(t + 0.28, pan, 1.0);
          }
        }
        break;
      }

      case 'shrine:blessing':
        recordCue('shrine:blessing', pan);
        if (canPlayWebAudio) {
          this.playTone(587.33, 880, t, 0.12, 0.13, 'sine', pan);
          this.playTone(880, 1174.66, t + 0.06, 0.18, 0.13, 'sine', pan);
          this.playTone(1318.5, 1318.5, t + 0.13, 0.26, 0.11, 'triangle', pan);
        }
        break;

      case 'lighthouse:lit':
        recordCue('lighthouse:lit', 0);
        if (canPlayWebAudio) {
          this.scheduleFogHorn(t, 0, 146.83, 1.15);
          const sunrise = [293.66, 369.99, 440, 587.33, 739.99, 880, 1174.66, 1479.98];
          sunrise.forEach((f, idx) => {
            this.playTone(
              f,
              f * 1.004,
              t + 0.14 + idx * 0.08,
              0.85,
              0.14,
              idx < 4 ? 'triangle' : 'sine',
              0,
            );
          });
        }
        break;

      case 'tier:advanced':
      case 'festival:lanternNight':
        recordCue(ev.type, 0);
        if (canPlayWebAudio) {
          const notes = [440, 554.37, 659.25, 880, 1108.73];
          notes.forEach((f, idx) => {
            this.playTone(f, f, t + idx * 0.07, 0.44, 0.12, 'sine', (idx - 2) * 0.2);
          });
        }
        break;

      case 'villager:joined':
      case 'villager:visitorArrived':
        recordCue(ev.type, pan);
        if (canPlayWebAudio) {
          this.playTone(659.25, 659.25, t, 0.3, 0.12, 'sine', pan);
          this.playTone(987.77, 987.77, t + 0.1, 0.42, 0.12, 'triangle', pan);
        }
        break;

      case 'villager:chatted':
      case 'villager:gifted':
      case 'villager:socialized': {
        const p = ev.payload as { heartUp?: boolean; favorite?: boolean; newTier?: string };
        const warmChime = Boolean(p.heartUp || p.favorite || p.newTier);
        recordCue(ev.type, pan, warmChime ? 'heart_up' : 'chatter');
        if (!canPlayWebAudio) break;
        this.playTone(460, 580, t, 0.055, 0.09, 'sine', pan);
        this.playTone(540, 680, t + 0.065, 0.065, 0.09, 'triangle', pan);
        if (warmChime) {
          this.playTone(880, 880, t + 0.12, 0.22, 0.12, 'sine', pan);
          this.playTone(1174.66, 1174.66, t + 0.18, 0.28, 0.12, 'sine', pan);
        }
        break;
      }

      case 'villager:spooked':
        recordCue('villager:spooked', pan);
        if (canPlayWebAudio) {
          this.playTone(580, 390, t, 0.1, 0.11, 'triangle', pan);
          this.playTone(420, 310, t + 0.07, 0.12, 0.09, 'sine', pan);
        }
        break;

      case 'villager:favorCompleted':
        recordCue('villager:favorCompleted', pan);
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
        recordCue(`pet:${p.petId}`, pan, ev.type);
        if (!canPlayWebAudio) break;
        this.playPetVoice(
          p.petId,
          t,
          pan,
          Boolean(p.firstToday || ev.type === 'pet:adopted'),
          isAlert,
        );
        break;
      }

      case 'combat:towerFired': {
        const p = ev.payload as { defId: BuildingId };
        recordCue(`tower:${p.defId}`, pan);
        if (!canPlayWebAudio) break;
        this.playTowerFire(p.defId, t, pan);
        break;
      }

      case 'combat:saltBellPulse':
        recordCue('combat:saltBellPulse', pan);
        if (canPlayWebAudio) {
          this.playTone(784, 782, t, 0.52, 0.16, 'sine', pan);
          this.playTone(1568, 1564, t, 0.34, 0.075, 'sine', pan);
          this.playTone(2180, 2140, t, 0.18, 0.045, 'triangle', pan);
        }
        break;

      case 'combat:snarePulse':
        recordCue('combat:snarePulse', pan);
        if (canPlayWebAudio) {
          this.playTone(210, 105, t, 0.14, 0.16, 'triangle', pan);
          this.playNoiseBurst(t, 0.13, 1500, 'bandpass', 0.12, pan);
        }
        break;

      case 'combat:sparkCast':
        recordCue('combat:sparkCast', pan);
        if (canPlayWebAudio) {
          this.playTone(740, 1480, t, 0.1, 0.14, 'sine', pan);
          this.playTone(1108, 1760, t + 0.03, 0.11, 0.09, 'triangle', pan);
        }
        break;

      case 'combat:enemyHit': {
        const p = ev.payload as { enemyDefId: string; crit: boolean };
        recordCue('combat:enemyHit', pan);
        if (!canPlayWebAudio) break;
        const airy =
          p.enemyDefId === 'fog_wisp' ||
          p.enemyDefId === 'bog_wraith' ||
          p.enemyDefId === 'dread_lantern';
        this.playTone(
          airy ? 360 : 230,
          airy ? 190 : 105,
          t,
          0.055,
          p.crit ? 0.14 : 0.1,
          'triangle',
          pan,
        );
        break;
      }

      case 'combat:enemyDied': {
        const p = ev.payload as { isBoss: boolean };
        recordCue(p.isBoss ? 'combat:bossDied' : 'combat:enemyDied', pan);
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
        recordCue('combat:bossSpawned', pan);
        if (canPlayWebAudio) {
          this.playBossHorn(t, pan);
        }
        break;

      case 'drop:collected': {
        const p = ev.payload as { witchstone: number };
        recordCue('drop:collected', pan, p.witchstone > 0 ? 'witchstone' : 'embers');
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
          this.playWitchstoneChime(t + 0.04, pan, 0.85);
        }
        break;
      }

      case 'phase:changed': {
        const p = ev.payload as { phase: Phase };
        recordCue(`phase:${p.phase}`, 0);
        if (!canPlayWebAudio) break;
        if (p.phase === 'dusk') {
          this.playTone(698.46, 696, t, 0.42, 0.09, 'sine', -0.2);
          this.playTone(880, 878, t + 0.14, 0.46, 0.09, 'sine', 0.2);
          this.playTone(1046.5, 1044, t + 0.28, 0.56, 0.095, 'triangle', 0);
        } else if (p.phase === 'night') {
          this.playTone(220, 219, t, 1.1, 0.2, 'sine', 0);
          this.playTone(440, 439, t, 0.85, 0.11, 'sine', 0);
          this.playTone(659.25, 657, t, 0.65, 0.07, 'triangle', 0);
          this.scheduleFogHorn(t + 0.28, pan, 146.83, 0.64);
        }
        break;
      }

      case 'dawn:resolved': {
        const p = ev.payload as { survived: boolean };
        recordCue(p.survived ? 'dawn:survived' : 'dawn:recovery', 0);
        if (!canPlayWebAudio) break;
        const notes = p.survived
          ? [349.23, 440, 523.25, 659.25, 783.99, 1046.5] // Preserved Fmaj7 sunrise incl. 1046.5 Hz
          : [349.23, 415.3, 523.25, 659.25]; // Preserved warm minor recovery incl. 415.3 Hz
        notes.forEach((f, idx) => {
          this.playTone(
            f,
            f,
            t + idx * 0.075,
            0.48,
            0.13,
            idx % 2 === 0 ? 'sine' : 'triangle',
            0,
          );
        });
        break;
      }

      // === Rev 4.0 Living World, Weather, Wildlife & Cavern Cues ===
      case 'cavern:portalDiscovered': {
        const p = ev.payload as { cavernBiome: string };
        recordCue('cavern:portalDiscovered', pan, p.cavernBiome);
        if (canPlayWebAudio) {
          this.playCavePortalDiscovered(t, pan);
        }
        break;
      }

      case 'cavern:layerChanged': {
        const p = ev.payload as { layer: WorldLayer };
        const diving = p.layer === 1;
        recordCue(diving ? 'cavern:dive' : 'cavern:emerge', 0, `layer:${p.layer}`);
        if (canPlayWebAudio) {
          this.playLayerDiveWhoosh(t, diving);
        }
        break;
      }

      case 'weather:changed': {
        const p = ev.payload as { next: WeatherId };
        recordCue('weather:changed', 0, p.next);
        if (canPlayWebAudio) {
          this.playWeatherChangedCue(p.next, t);
        }
        break;
      }

      case 'wildlife:spooked': {
        const p = ev.payload as { wildlifeId: WildlifeId };
        recordCue(`wildlife:${p.wildlifeId}`, pan, 'spooked');
        if (!canPlayWebAudio) break;
        this.playWildlifeCue(p.wildlifeId, t, pan);
        break;
      }

      case 'flora:bloomed': {
        const p = ev.payload as { kind: 'wildflower' | 'glowcap' };
        recordCue(`flora:${p.kind}`, pan);
        if (!canPlayWebAudio) break;
        if (p.kind === 'glowcap') {
          this.playTone(1046.5, 1318.51, t, 0.18, 0.055, 'sine', pan);
          this.playTone(1567.98, 1760, t + 0.045, 0.22, 0.042, 'sine', pan);
        } else {
          this.playTone(880, 1174.66, t, 0.14, 0.045, 'sine', pan);
        }
        break;
      }

      case 'onboarding:advanced':
        recordCue('onboarding:advanced', 0);
        if (canPlayWebAudio) {
          this.playTone(659.25, 659.25, t, 0.16, 0.1, 'sine', 0);
          this.playTone(880, 880, t + 0.075, 0.26, 0.11, 'triangle', 0);
        }
        break;

      // === Rev 5.0 Systemic Chemistry, Sandbox, Wildlife Taming, Wishes & Emergent Events ===
      case 'chemistry:windChime': {
        const p = ev.payload as { windSpeed: number; pitchIdx: number };
        const ws = clampNum(Number.isFinite(p.windSpeed) ? p.windSpeed : 0.35, 0.05, 1.2);
        recordCue('chemistry:windChime', pan, `wind:${ws.toFixed(2)}:p${p.pitchIdx}`);
        if (canPlayWebAudio) {
          this.playWindChime(t, pan, ws, p.pitchIdx);
        }
        break;
      }

      case 'chemistry:iceChanged': {
        const p = ev.payload as { frozen: boolean };
        recordCue(p.frozen ? 'chemistry:iceFrozen' : 'chemistry:iceMelted', pan);
        if (canPlayWebAudio) {
          this.playIceChanged(t, pan, p.frozen);
        }
        break;
      }

      case 'chemistry:fireIgnited': {
        const p = ev.payload as { cause: 'lightning' | 'gale_spark' | 'test' };
        recordCue('chemistry:fireIgnited', pan, p.cause);
        if (canPlayWebAudio) {
          this.playBrushfireWhoosh(t, pan, p.cause);
        }
        break;
      }

      case 'chemistry:fireExtinguished': {
        const p = ev.payload as {
          by: 'rain' | 'stream' | 'pip' | 'villager' | 'player' | 'burnout';
        };
        recordCue('chemistry:fireExtinguished', pan, p.by);
        if (canPlayWebAudio) {
          this.playFireExtinguished(t, pan, p.by);
        }
        break;
      }

      case 'chemistry:volunteerSprouted': {
        const p = ev.payload as { kind: string };
        recordCue('chemistry:volunteerSprouted', pan, p.kind);
        if (canPlayWebAudio) {
          this.playVolunteerSprout(t, pan);
        }
        break;
      }

      case 'sandbox:terraformed': {
        const p = ev.payload as { tool: TerraformToolId; waterChanged: boolean };
        recordCue('sandbox:terraformed', pan, p.tool);
        if (canPlayWebAudio) {
          this.playTerraformSculpt(t, pan, p.tool, p.waterChanged);
        }
        break;
      }

      case 'wildlife:befriended': {
        const p = ev.payload as { wildlifeId: WildlifeId; trust: number };
        recordCue('wildlife:befriended', pan, p.wildlifeId);
        if (canPlayWebAudio) {
          this.playWildlifeBefriended(p.wildlifeId, t, pan);
        }
        break;
      }

      case 'wildlife:trinketDropped': {
        const p = ev.payload as { wildlifeId: WildlifeId; resourceId: ResourceId };
        recordCue('wildlife:trinketDropped', pan, `${p.wildlifeId}:${p.resourceId}`);
        if (canPlayWebAudio) {
          this.playTrinketChime(t, pan, p.resourceId === 'witchstone');
        }
        break;
      }

      case 'villager:wishFulfilled': {
        const p = ev.payload as { wishId: string };
        recordCue('villager:wishFulfilled', pan, p.wishId);
        if (canPlayWebAudio) {
          this.playVillagerWishFulfilled(t, pan);
        }
        break;
      }

      case 'villager:rumorShared': {
        const p = ev.payload as { kind: string };
        recordCue('villager:rumorShared', pan, p.kind);
        if (canPlayWebAudio) {
          this.playTone(523.25, 659.25, t, 0.08, 0.065, 'sine', pan);
          this.playTone(783.99, 880.0, t + 0.06, 0.11, 0.055, 'triangle', pan);
        }
        break;
      }

      case 'event:started': {
        const p = ev.payload as { eventId: EmergentEventId };
        recordCue('event:started', pan, p.eventId);
        if (canPlayWebAudio) {
          this.playEmergentEventFanfare(p.eventId, t, pan);
        }
        break;
      }

      case 'event:ended': {
        const p = ev.payload as { eventId: EmergentEventId };
        recordCue('event:ended', 0, p.eventId);
        if (canPlayWebAudio && p.eventId === 'bonfire_music_night') {
          this.playTone(587.33, 587.33, t, 0.35, 0.07, 'sine', 0);
          this.playTone(440.0, 440.0, t + 0.12, 0.45, 0.06, 'triangle', 0);
        }
        break;
      }
    }
  }

  /**
   * Cave Portal Discovery Chord: resonant stone-vault fifth + shimmering Witchstone crystal arpeggio.
   */
  public playCavePortalDiscovered(t: number, pan: number): void {
    this.playNoiseBurst(t, 0.34, 340, 'bandpass', 0.1, pan);
    const chord = [146.83, 220.0, 369.99, 440.0, 587.33, 880.0]; // D3, A3, F#4, A4, D5, A5
    chord.forEach((f, idx) => {
      this.playTone(
        f,
        f * 1.003,
        t + idx * 0.07,
        0.65,
        idx < 2 ? 0.13 : 0.095,
        idx < 2 ? 'triangle' : 'sine',
        clampNum(pan + (idx - 2.5) * 0.08, -0.75, 0.75),
      );
    });
    this.playWitchstoneChime(t + 0.3, pan, 0.78);
  }

  /**
   * Layer Dive / Emerge Whoosh: sweeping filtered air glide for Surface <-> Cavern camera cutaway.
   */
  public playLayerDiveWhoosh(t: number, divingIntoCavern: boolean): void {
    const ctx = this.ctx;
    const dest = this.getDestination(0);
    const dur = divingIntoCavern ? 0.48 : 0.42;

    const src = ctx.createBufferSource();
    src.buffer = this.pinkNoise;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(divingIntoCavern ? 980 : 220, t);
    filter.frequency.exponentialRampToValueAtTime(divingIntoCavern ? 165 : 1320, t + dur);
    filter.Q.value = 1.65;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(0.18, t + dur * 0.32);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    src.connect(filter);
    filter.connect(env);
    env.connect(dest);
    src.start(t, this.rng.next() * 0.8);
    src.stop(t + dur + 0.04);

    if (divingIntoCavern) {
      // Deep stone cavern resonance descend + faint crystal glint
      this.playTone(240, 108, t + 0.03, 0.44, 0.15, 'sine', 0);
      this.playTone(739.99, 587.33, t + 0.16, 0.32, 0.055, 'sine', 0.18);
    } else {
      // Airy sunlit surface emergence fifth
      this.playTone(220, 329.63, t + 0.04, 0.34, 0.12, 'triangle', 0);
      this.playTone(440, 659.25, t + 0.11, 0.32, 0.08, 'sine', -0.15);
    }
  }

  /**
   * Witchstone Crystal Chime: pure inharmonic glass-prism bell partials with shimmering tail.
   */
  public playWitchstoneChime(t: number, pan: number, scale = 1.0): void {
    const s = clampNum(scale, 0.25, 1.2);
    this.playTone(1318.51, 1322.0, t, 0.34, 0.11 * s, 'sine', pan);
    this.playTone(1975.53, 1979.0, t + 0.025, 0.38, 0.085 * s, 'sine', pan);
    this.playTone(2637.02, 2631.0, t + 0.055, 0.42, 0.065 * s, 'triangle', pan);
    this.playTone(3520.0, 3508.0, t + 0.085, 0.3, 0.038 * s, 'sine', pan);
  }

  /**
   * Bridge Timber Thud: hollow oak plank thump + wood joinery knock + crisp freshwater splash.
   */
  public playBridgeTimberThud(t: number, pan: number): void {
    this.playTone(148, 66, t, 0.13, 0.26, 'triangle', pan);
    this.playTone(215, 128, t + 0.025, 0.09, 0.16, 'sine', pan);
    this.playNoiseBurst(t, 0.075, 780, 'bandpass', 0.14, pan);
    // Stream water splash beneath newly laid bridge timbers
    this.playNoiseBurst(t + 0.045, 0.18, 1750, 'bandpass', 0.11, pan);
    this.playTone(440, 587.33, t + 0.09, 0.16, 0.09, 'sine', pan);
  }

  /**
   * Frostward Tea Pour: rising liquid kettle pour sweep + ceramic teacup clink + cozy spiced chime.
   */
  public playFrostwardTeaPour(t: number, pan: number): void {
    const ctx = this.ctx;
    const dest = this.getDestination(pan);

    const src = ctx.createBufferSource();
    src.buffer = this.whiteNoise;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(620, t);
    filter.frequency.exponentialRampToValueAtTime(1680, t + 0.32);
    filter.Q.value = 3.2;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(0.11, t + 0.05);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);

    src.connect(filter);
    filter.connect(env);
    env.connect(dest);
    src.start(t, this.rng.next() * 0.9);
    src.stop(t + 0.38);

    // Ceramic teacup clink & bright frostleaf mint sparkle
    this.playTone(1760, 1752, t + 0.28, 0.19, 0.1, 'sine', pan);
    this.playTone(2637.02, 2628, t + 0.31, 0.24, 0.06, 'sine', pan);
    this.playTone(1174.66, 1318.51, t + 0.35, 0.26, 0.085, 'triangle', pan);
  }

  /**
   * Wildlife Dusk/Night Owl Hoot (3-note hollow woodwind call).
   */
  public playOwlHoot(t: number, pan = 0): void {
    this.scheduleOwlNote(t, 470, 420, 0.28, 0.055, pan);
    this.scheduleOwlNote(t + 0.44, 448, 435, 0.14, 0.048, pan);
    this.scheduleOwlNote(t + 0.62, 462, 385, 0.48, 0.06, pan);
  }

  /**
   * Wildlife Island Crow Caw (raspy woody double caw).
   */
  public playCrowCaw(t: number, pan = 0): void {
    this.playTone(435, 305, t, 0.115, 0.085, 'sawtooth', pan);
    this.playNoiseBurst(t, 0.095, 1180, 'bandpass', 0.065, pan);
    this.playTone(410, 275, t + 0.155, 0.125, 0.075, 'sawtooth', pan);
    this.playNoiseBurst(t + 0.155, 0.09, 1080, 'bandpass', 0.055, pan);
  }

  /**
   * Wildlife Leaping Stream Fish Splash (crisp liquid plop + water spray).
   */
  public playFishSplash(t: number, pan = 0): void {
    this.playTone(260, 740, t, 0.065, 0.095, 'sine', pan);
    this.playNoiseBurst(t + 0.015, 0.15, 1850, 'bandpass', 0.09, pan);
    this.playTone(540, 320, t + 0.075, 0.08, 0.06, 'sine', pan);
  }

  public playWildlifeCue(wildlifeId: WildlifeId, t: number, pan: number): void {
    switch (wildlifeId) {
      case 'twilight_owl':
        this.playOwlHoot(t, pan);
        break;
      case 'island_crow':
        this.playCrowCaw(t, pan);
        break;
      case 'stream_fish':
        this.playFishSplash(t, pan);
        break;
      case 'autumn_deer':
        // Gentle woodland leaf-brush rustle & soft hoof patter
        this.playNoiseBurst(t, 0.13, 1400, 'bandpass', 0.075, pan);
        this.playTone(170, 95, t + 0.02, 0.06, 0.07, 'triangle', pan);
        this.playTone(185, 105, t + 0.11, 0.055, 0.06, 'triangle', pan);
        break;
      case 'shore_crab':
        // Tiny sandy shell skitter click
        this.playTone(1420, 980, t, 0.028, 0.055, 'triangle', pan);
        this.playTone(1650, 1180, t + 0.04, 0.025, 0.048, 'triangle', pan);
        break;
      case 'cavern_bat':
        // High velvet bat chirp + rapid wing flutter
        this.playNoiseBurst(t, 0.08, 2200, 'bandpass', 0.06, pan);
        this.playTone(1680, 2320, t + 0.015, 0.04, 0.065, 'sine', pan);
        this.playTone(1960, 1520, t + 0.065, 0.05, 0.055, 'sine', pan);
        break;
      case 'wild_fox':
        this.playWildFoxYip(t, pan, false);
        break;
    }
  }

  /**
   * Rev 5.0 Pentatonic Brass Wind Chimes:
   * Resonant metallic harmonic tube clusters whose pitch register, shimmer, and strike rate
   * respond organically to live `weather.windSpeed`.
   */
  public playWindChime(t: number, pan: number, windSpeed: number, pitchIdx: number): void {
    const ws = clampNum(Number.isFinite(windSpeed) ? windSpeed : 0.35, 0.05, 1.2);
    const windShift = ws >= 0.72 ? 2 : ws >= 0.42 ? 1 : 0;
    const baseIdx =
      ((Math.abs(Math.floor(Number.isFinite(pitchIdx) ? pitchIdx : 0)) + windShift) %
        WIND_CHIME_FREQS.length);
    const clusterCount = ws >= 0.72 ? 3 : ws >= 0.36 ? 2 : 1;
    const spacing = clampNum(0.16 - ws * 0.095, 0.052, 0.16);
    const loudness = clampNum(0.055 + ws * 0.075, 0.045, 0.135);
    const decayDur = 0.56 + ws * 0.28;

    for (let i = 0; i < clusterCount; i++) {
      const noteIdx = (baseIdx + i * 2) % WIND_CHIME_FREQS.length;
      const baseFreq = WIND_CHIME_FREQS[noteIdx] * (1 + clampNum(ws - 0.5, -0.15, 0.3) * 0.035);
      const start = t + i * spacing;
      const notePan = clampNum(pan + (i - (clusterCount - 1) * 0.5) * 0.1, -0.75, 0.75);

      // Cylindrical brass tube fundamental
      this.playTone(baseFreq, baseFreq * 1.001, start, decayDur, loudness, 'sine', notePan);
      // Characteristic tubular brass 2nd partial (~2.756x)
      this.playTone(
        baseFreq * 2.756,
        baseFreq * 2.75,
        start,
        decayDur * 0.44,
        loudness * 0.34,
        'sine',
        notePan,
      );
      // Soft metallic striker glint
      this.playTone(
        Math.min(7200, baseFreq * 4.02),
        Math.min(7000, baseFreq * 3.98),
        start,
        0.075,
        loudness * 0.16,
        'triangle',
        notePan,
      );
    }
  }

  /**
   * Rev 5.0 Frozen Ice Chime / Crunch:
   * - `frozen = true`: Crystalline lattice frost ring + glassy freeze crackle
   * - `frozen = false`: Brittle ice fracture crunch + soft freshwater thaw plop
   */
  public playIceChanged(t: number, pan: number, frozen: boolean): void {
    if (frozen) {
      this.playNoiseBurst(t, 0.085, 3400, 'bandpass', 0.085, pan);
      this.playTone(1318.51, 1324.0, t, 0.28, 0.095, 'sine', pan);
      this.playTone(1760.0, 1766.0, t + 0.045, 0.34, 0.085, 'sine', pan);
      this.playTone(2637.02, 2630.0, t + 0.095, 0.38, 0.065, 'triangle', pan);
    } else {
      this.playNoiseBurst(t, 0.11, 1650, 'bandpass', 0.11, pan);
      this.playTone(1567.98, 987.77, t, 0.12, 0.09, 'triangle', pan);
      this.playTone(420.0, 680.0, t + 0.075, 0.1, 0.085, 'sine', pan);
    }
  }

  /**
   * Rev 5.0 Brushfire Ignition Whoosh:
   * Sweeping combustion intake whoosh + low flame body thump + high ember crackle snaps.
   */
  public playBrushfireWhoosh(t: number, pan: number, cause: string): void {
    const ctx = this.ctx;
    const dest = this.getDestination(pan);
    const dur = 0.34;

    const src = ctx.createBufferSource();
    src.buffer = this.pinkNoise;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(190, t);
    filter.frequency.exponentialRampToValueAtTime(920, t + 0.11);
    filter.frequency.exponentialRampToValueAtTime(260, t + dur);
    filter.Q.value = 1.25;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(0.22, t + 0.06);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    src.connect(filter);
    filter.connect(env);
    env.connect(dest);
    src.start(t, this.rng.next() * 0.7);
    src.stop(t + dur + 0.03);

    // Warm flame puff body + crisp ember crackle sparks
    this.playTone(145, 62, t, 0.16, 0.18, 'sine', pan);
    this.playNoiseBurst(t + 0.05, 0.045, 2600, 'highpass', 0.085, pan);
    this.playNoiseBurst(t + 0.13, 0.035, 3200, 'highpass', 0.065, pan);
    if (cause === 'lightning') {
      this.playNoiseBurst(t, 0.05, 4200, 'highpass', 0.11, pan);
    }
  }

  /**
   * Rev 5.0 Bucket Water Splash & Steam Sizzle (`chemistry:fireExtinguished`):
   * Rounded water bucket splash + hot-ember highpass steam hiss + subtle relief chord.
   */
  public playFireExtinguished(t: number, pan: number, by: string): void {
    if (by === 'burnout') {
      this.playNoiseBurst(t, 0.18, 1350, 'bandpass', 0.055, pan);
      return;
    }

    // Bucket splash body
    this.playNoiseBurst(t, 0.17, 1250, 'bandpass', 0.15, pan);
    this.playTone(340, 620, t + 0.01, 0.075, 0.12, 'sine', pan);
    this.playTone(580, 290, t + 0.08, 0.09, 0.095, 'sine', pan);
    // Hot ember steam sizzle tail
    this.playNoiseBurst(t + 0.045, 0.28, 2500, 'highpass', 0.115, pan);

    if (by === 'player' || by === 'villager' || by === 'pip') {
      this.playTone(587.33, 587.33, t + 0.12, 0.22, 0.085, 'sine', pan);
      this.playTone(880.0, 880.0, t + 0.17, 0.26, 0.08, 'triangle', pan);
    }
  }

  /**
   * Rev 5.0 Wild Autumn Red Fox Yip (playful double yip-chirp).
   */
  public playWildFoxYip(t: number, pan: number, friendly: boolean): void {
    if (friendly) {
      this.playTone(580, 1140, t, 0.085, 0.125, 'sine', pan);
      this.playTone(740, 1280, t + 0.105, 0.09, 0.12, 'triangle', pan);
      this.playTone(1240, 860, t + 0.19, 0.08, 0.085, 'sine', pan);
      this.playTone(1046.5, 1046.5, t + 0.25, 0.22, 0.085, 'sine', pan);
      this.playTone(1318.51, 1318.51, t + 0.31, 0.26, 0.085, 'triangle', pan);
    } else {
      this.playTone(640, 1080, t, 0.075, 0.105, 'sine', pan);
      this.playTone(980, 540, t + 0.075, 0.075, 0.08, 'triangle', pan);
      this.playNoiseBurst(t + 0.03, 0.09, 1500, 'bandpass', 0.06, pan);
    }
  }

  /**
   * Rev 5.0 Wildlife Befriended voice + cozy friendship shimmer.
   */
  public playWildlifeBefriended(wildlifeId: WildlifeId, t: number, pan: number): void {
    if (wildlifeId === 'wild_fox') {
      this.playWildFoxYip(t, pan, true);
      return;
    }
    this.playWildlifeCue(wildlifeId, t, pan);
    this.playTone(880.0, 880.0, t + 0.16, 0.22, 0.09, 'sine', pan);
    this.playTone(1174.66, 1174.66, t + 0.22, 0.26, 0.095, 'triangle', pan);
  }

  /**
   * Rev 5.0 Shiny Crow Trinket Chime (`wildlife:trinketDropped`):
   * Sparkling cascading metallic/jewel trinket drop chime (+ Witchstone prism shimmer).
   */
  public playTrinketChime(t: number, pan: number, isWitchstone: boolean): void {
    const notes = [1318.51, 1760.0, 2093.0, 2637.02];
    notes.forEach((f, idx) => {
      this.playTone(
        f,
        f * 1.004,
        t + idx * 0.045,
        0.24,
        0.095 - idx * 0.012,
        idx % 2 === 0 ? 'sine' : 'triangle',
        pan,
      );
    });
    if (isWitchstone) {
      this.playWitchstoneChime(t + 0.1, pan, 0.8);
    }
  }

  /**
   * Rev 5.0 Villager Wish Joyful Chime (`villager:wishFulfilled`):
   * Radiant celebratory storybook harp/celesta arpeggio in Dmaj9.
   */
  public playVillagerWishFulfilled(t: number, pan: number): void {
    this.playTone(293.66, 293.66, t, 0.55, 0.12, 'triangle', pan);
    const arpeggio = [587.33, 739.99, 880.0, 1108.73, 1174.66, 1479.98];
    arpeggio.forEach((f, idx) => {
      this.playTone(
        f,
        f * 1.003,
        t + idx * 0.058,
        0.44,
        idx === arpeggio.length - 1 ? 0.13 : 0.105,
        idx % 2 === 0 ? 'sine' : 'triangle',
        clampNum(pan + (idx - 2.5) * 0.08, -0.75, 0.75),
      );
    });
  }

  /**
   * Rev 5.0 Soft Earthen Terraform Sculpt (`sandbox:terraformed`):
   * Tactile *Tiny Glade*-style earthy thump/brush tailored per landscaping tool.
   */
  public playTerraformSculpt(
    t: number,
    pan: number,
    tool: TerraformToolId,
    waterChanged: boolean,
  ): void {
    if (tool === 'sculpt_water' || waterChanged) {
      this.playTone(155, 88, t, 0.11, 0.17, 'sine', pan);
      this.playNoiseBurst(t + 0.02, 0.2, 1150, 'bandpass', 0.12, pan);
      this.playTone(440, 660, t + 0.06, 0.09, 0.09, 'sine', pan);
      this.playTone(660, 880, t + 0.12, 0.11, 0.085, 'sine', pan);
      return;
    }

    switch (tool) {
      case 'raise_hill':
        this.playTone(95, 168, t, 0.13, 0.2, 'sine', pan);
        this.playNoiseBurst(t + 0.01, 0.14, 380, 'lowpass', 0.13, pan);
        break;
      case 'lower_basin':
        this.playTone(175, 82, t, 0.13, 0.19, 'sine', pan);
        this.playNoiseBurst(t + 0.01, 0.13, 490, 'bandpass', 0.12, pan);
        break;
      case 'soften_terrace':
        this.playTone(270, 195, t, 0.095, 0.14, 'triangle', pan);
        this.playNoiseBurst(t, 0.14, 620, 'bandpass', 0.1, pan);
        break;
      case 'plant_grove':
        this.playTone(145, 92, t, 0.08, 0.15, 'sine', pan);
        this.playNoiseBurst(t + 0.015, 0.16, 1520, 'bandpass', 0.1, pan);
        this.playTone(659.25, 880.0, t + 0.07, 0.15, 0.075, 'sine', pan);
        break;
    }
  }

  /**
   * Rev 5.0 Spontaneous Emergent Event opening flourish (including warm acoustic bonfire strum).
   */
  public playEmergentEventFanfare(eventId: EmergentEventId, t: number, pan: number): void {
    switch (eventId) {
      case 'bonfire_music_night': {
        // Warm acoustic guitar/hearth strum chord (D3, A3, D4, F#4, A4) + cozy wood crackle
        const strum = [146.83, 220.0, 293.66, 369.99, 440.0];
        strum.forEach((f, idx) => {
          this.playTone(f, f * 0.998, t + idx * 0.022, 0.62, 0.095, 'triangle', pan);
        });
        this.playNoiseBurst(t + 0.04, 0.14, 2100, 'bandpass', 0.06, pan);
        break;
      }
      case 'frozen_river_lantern_walk':
        [1046.5, 1318.51, 1567.98, 2093.0].forEach((f, idx) => {
          this.playTone(f, f, t + idx * 0.065, 0.42, 0.085, 'sine', pan);
        });
        break;
      case 'wandering_peddler':
        this.playTone(784.0, 782.0, t, 0.45, 0.11, 'sine', pan);
        this.playTone(1174.66, 1172.0, t + 0.14, 0.48, 0.095, 'triangle', pan);
        break;
      case 'firefly_migration':
        [880, 1174.66, 1318.51, 1760].forEach((f, idx) => {
          this.playTone(f, f * 1.01, t + idx * 0.055, 0.32, 0.075, 'sine', pan);
        });
        break;
      default:
        this.playTone(440.0, 440.0, t, 0.3, 0.1, 'triangle', pan);
        this.playTone(659.25, 659.25, t + 0.09, 0.38, 0.1, 'sine', pan);
        break;
    }
  }

  private playVolunteerSprout(t: number, pan: number): void {
    this.playTone(783.99, 1046.5, t, 0.15, 0.055, 'sine', pan);
    this.playTone(1174.66, 1318.51, t + 0.05, 0.18, 0.045, 'triangle', pan);
  }

  public playWeatherChangedCue(next: WeatherId, t: number): void {
    switch (next) {
      case 'thunderstorm':
        this.playTone(96, 52, t, 0.42, 0.12, 'sine', 0);
        this.playNoiseBurst(t + 0.02, 0.35, 320, 'lowpass', 0.09, 0);
        break;
      case 'moonlit_frost':
        this.playTone(1567.98, 1567.98, t, 0.32, 0.06, 'sine', -0.2);
        this.playTone(2093.0, 2093.0, t + 0.09, 0.38, 0.055, 'sine', 0.2);
        break;
      case 'coastal_mist':
        this.scheduleFogHorn(t, 0, 130.81, 0.52);
        break;
      case 'leaf_gale':
        this.playNoiseBurst(t, 0.36, 760, 'bandpass', 0.09, 0);
        break;
      case 'autumn_drizzle':
        this.playNoiseBurst(t, 0.25, 2000, 'highpass', 0.055, 0);
        break;
      case 'golden_autumn':
        this.playTone(587.33, 587.33, t, 0.24, 0.06, 'sine', 0);
        this.playTone(880, 880, t + 0.09, 0.3, 0.06, 'triangle', 0);
        break;
    }
  }

  /**
   * All 6 distinct Magical Companion voices (Bramble, Poe, Pip, Wisp, Ember, Pipistrelle).
   */
  public playPetVoice(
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
        // Spectral playful bark/howl with airy twilight shimmer
        this.playTone(isAlert ? 640 : 480, isAlert ? 920 : 680, t, 0.08, 0.13, 'triangle', pan);
        this.playTone(
          isAlert ? 720 : 520,
          isAlert ? 1040 : 820,
          t + 0.11,
          isAlert ? 0.24 : 0.16,
          0.13,
          'sine',
          pan,
        );
        // Ethereal mini-howl glide
        this.playTone(820, 620, t + 0.25, 0.18, 0.08, 'sine', pan);
        this.playTone(1318.5, 1567.98, t + 0.08, 0.22, 0.06, 'sine', pan);
        break;

      case 'poe_raven':
        // Woody double raven caw
        this.playTone(410, 290, t, 0.11, 0.13, 'sawtooth', pan);
        this.playNoiseBurst(t, 0.09, 1300, 'bandpass', 0.08, pan);
        this.playTone(390, 260, t + 0.14, 0.11, 0.11, 'sawtooth', pan);
        break;

      case 'pip_toad':
        // Warm resonant marsh toad croak/ribbit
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
    const ctx = this.ctx;
    const dest = this.getDestination(pan);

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
    const ctx = this.ctx;
    const dest = this.getDestination(pan);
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
    const ctx = this.ctx;
    const dest = this.getDestination(pan);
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

  private scheduleOwlNote(
    start: number,
    startFreq: number,
    endFreq: number,
    duration: number,
    volume: number,
    pan: number,
  ): void {
    const ctx = this.ctx;
    const dest = this.getDestination(pan);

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
    env.connect(dest);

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
    const ctx = this.ctx;
    const dest = this.getDestination(pan);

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
    const ctx = this.ctx;
    const dest = this.getDestination(pan);

    const src = ctx.createBufferSource();
    src.buffer = filterType === 'highpass' ? this.whiteNoise : this.pinkNoise;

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

    src.start(start, this.rng.next() * 0.8);
    src.stop(start + duration + 0.02);
  }

  public dispose(): void {
    for (const node of this.panBuckets) {
      if (node !== this.sfxGain) {
        safeDisconnect(node);
      }
    }
    this.panBuckets = [];
  }
}
