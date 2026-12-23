import {
  getStructureStats,
  MOONBLOOM_SLOW_RADIUS,
  STRUCTURE_DEFS,
} from '../game/config.ts';
import { canBuildAt, getWarmthTier, isCabinTile } from '../game/simulation.ts';
import {
  COLS,
  GameEvent,
  GameState,
  Monster,
  ROWS,
  StructureInstance,
  StructureType,
} from '../game/types.ts';
import { LightLayer } from './lighting.ts';
import { clamp, computeTimeMood, lerp, PALETTE, rgba, TimeMood } from './palette.ts';
import {
  drawCabin,
  drawCabinHpBar,
  drawCat,
  drawCrop,
  drawEmberDrop,
  drawFenceHpBar,
  drawForestNightEyes,
  drawForestTree,
  drawGateArch,
  drawGateWarningOverlay,
  drawGroundTile,
  drawHeart,
  drawMonster,
  drawMonsterHpBar,
  drawMonsterNightGlint,
  drawObstacle,
  drawProjectile,
  drawStructure,
  getCabinChimneyWorldPos,
  roundedRectPath,
  TrailPoint,
} from './sprites.ts';

export interface RenderOverlayState {
  mode: 'tend' | 'build';
  selectedBuild: StructureType;
  inspectedTile: { col: number; row: number } | null;
  hoveredTile: { col: number; row: number } | null;
}

type ParticleShape = 'dot' | 'chip' | 'drop' | 'star' | 'heart' | 'smoke';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  shape: ParticleShape;
  rot: number;
  vRot: number;
  bright: boolean;
}

interface ShockwaveRing {
  x: number;
  y: number;
  startR: number;
  endR: number;
  color: string;
  life: number;
  maxLife: number;
  lineWidth: number;
  dashed: boolean;
}

interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  scale: number;
}

interface AutumnLeaf {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  vRot: number;
  swayPhase: number;
  color: string;
  life: number;
  maxLife: number;
}

interface Firefly {
  x: number;
  y: number;
  vx: number;
  vy: number;
  phase: number;
  color: string;
  life: number;
  maxLife: number;
}

interface SortableDrawItem {
  sortY: number;
  draw: () => void;
}

const MAX_PARTICLES = 240;
const MAX_RINGS = 28;
const MAX_FLOATING_TEXT = 28;
const MAX_LEAVES = 16;
const MAX_FIREFLIES = 22;
const MAX_TRAIL_POINTS = 7;

export class GameRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly lightLayer: LightLayer;

  private cssWidth = 360;
  private cssHeight = 440;
  private dpr = 1;
  private tileSize = 40;
  private originX = 0;
  private originY = 0;

  private particles: Particle[] = [];
  private rings: ShockwaveRing[] = [];
  private floatingTexts: FloatingText[] = [];
  private leaves: AutumnLeaf[] = [];
  private fireflies: Firefly[] = [];

  private projectileTrails = new Map<number, TrailPoint[]>();
  private activeCannons = new Map<number, { x: number; y: number; splashRadius: number }>();

  private smokeTimer = 0;
  private leafTimer = 0;
  private fireflyTimer = 0;
  private zoomiesTrailTimer = 0;
  private lastCatX = 3.55;
  private lastCatY = 5.95;

  private shakeTime = 0;
  private shakeDuration = 0;
  private shakeIntensity = 0;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.lightLayer = new LightLayer();

    const rect = canvas.getBoundingClientRect();
    const initialW = rect.width > 0 ? rect.width : canvas.width || 360;
    const initialH = rect.height > 0 ? rect.height : canvas.height || 440;
    const initialDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    this.resize(initialW, initialH, initialDpr);
  }

  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    if (this.disposed) return;

    this.cssWidth = Math.max(1, cssWidth);
    this.cssHeight = Math.max(1, cssHeight);
    this.dpr = clamp(dpr || 1, 1, 3);

    const pixelW = Math.max(1, Math.round(this.cssWidth * this.dpr));
    const pixelH = Math.max(1, Math.round(this.cssHeight * this.dpr));
    if (this.canvas.width !== pixelW || this.canvas.height !== pixelH) {
      this.canvas.width = pixelW;
      this.canvas.height = pixelH;
    }

    this.tileSize = Math.max(1, Math.min(this.cssWidth / COLS, this.cssHeight / ROWS));
    this.originX = (this.cssWidth - this.tileSize * COLS) * 0.5;
    this.originY = (this.cssHeight - this.tileSize * ROWS) * 0.5;

    this.lightLayer.resize(this.cssWidth, this.cssHeight, this.dpr);
  }

  screenToWorld(
    offsetX: number,
    offsetY: number,
  ): { x: number; y: number; col: number; row: number } | null {
    if (this.tileSize <= 0) return null;
    const x = (offsetX - this.originX) / this.tileSize;
    const y = (offsetY - this.originY) / this.tileSize;
    if (x < 0 || x >= COLS || y < 0 || y >= ROWS) {
      return null;
    }
    return {
      x,
      y,
      col: Math.floor(x),
      row: Math.floor(y),
    };
  }

  consumeEvents(events: readonly GameEvent[]): void {
    if (this.disposed || events.length === 0) return;

    for (const ev of events) {
      const wx = ev.x ?? 4.5;
      const wy = ev.y ?? 5.0;
      const col = ev.color ?? PALETTE.hearthGold;

      switch (ev.kind) {
        case 'chop':
          this.spawnBurst(wx, wy, 9, {
            speedMin: 0.7,
            speedMax: 2.1,
            gravity: 3.4,
            size: 0.08,
            colors: [PALETTE.timberLight, PALETTE.timberBase, '#d9b382'],
            life: 0.55,
            shape: 'chip',
            bright: false,
          });
          if (ev.text) this.spawnFloatingText(wx, wy - 0.25, ev.text, col, 1.0);
          break;

        case 'mine':
          this.spawnBurst(wx, wy, 10, {
            speedMin: 0.8,
            speedMax: 2.2,
            gravity: 3.6,
            size: 0.075,
            colors: [PALETTE.stoneLight, PALETTE.stoneBase, PALETTE.hearthGold],
            life: 0.52,
            shape: 'chip',
            bright: false,
          });
          this.spawnBurst(wx, wy, 4, {
            speedMin: 0.6,
            speedMax: 1.8,
            gravity: 0.8,
            size: 0.065,
            colors: [PALETTE.hearthGold, PALETTE.hearthCore],
            life: 0.35,
            shape: 'star',
            bright: true,
          });
          if (ev.text) this.spawnFloatingText(wx, wy - 0.25, ev.text, col, 1.0);
          break;

        case 'clear_bramble':
          this.spawnBurst(wx, wy, 10, {
            speedMin: 0.7,
            speedMax: 2.0,
            gravity: 2.6,
            size: 0.08,
            colors: [PALETTE.brambleViolet, PALETTE.brambleVine, PALETTE.autumnRed],
            life: 0.55,
            shape: 'chip',
            bright: false,
          });
          if (ev.text) this.spawnFloatingText(wx, wy - 0.25, ev.text, col, 1.0);
          break;

        case 'till':
          this.spawnBurst(wx, wy, 8, {
            speedMin: 0.6,
            speedMax: 1.7,
            gravity: 3.8,
            size: 0.08,
            colors: [PALETTE.soilHighlight, PALETTE.soilBase, PALETTE.soilFurrow],
            life: 0.45,
            shape: 'chip',
            bright: false,
          });
          break;

        case 'plant':
          this.spawnBurst(wx, wy, 7, {
            speedMin: 0.4,
            speedMax: 1.2,
            gravity: -0.9,
            size: 0.07,
            colors: ['#88d498', PALETTE.hearthGold, '#c5f5a8'],
            life: 0.55,
            shape: 'star',
            bright: true,
          });
          break;

        case 'water':
          this.spawnBurst(wx, wy, 10, {
            speedMin: 0.7,
            speedMax: 1.8,
            gravity: 3.2,
            size: 0.07,
            colors: [PALETTE.waterBlue, '#b5e2ff', '#4da6e8'],
            life: 0.5,
            shape: 'drop',
            bright: true,
          });
          this.spawnRing(wx, wy, 0.1, 0.48, PALETTE.waterBlue, 0.34, 0.04, false);
          break;

        case 'harvest':
          this.spawnBurst(wx, wy, 16, {
            speedMin: 0.8,
            speedMax: 2.4,
            gravity: -0.4,
            size: 0.09,
            colors: [PALETTE.hearthCore, PALETTE.hearthGold, PALETTE.pumpkinBright],
            life: 0.75,
            shape: 'star',
            bright: true,
          });
          this.spawnRing(wx, wy, 0.14, 0.85, PALETTE.hearthGold, 0.42, 0.06, false);
          if (ev.text) this.spawnFloatingText(wx, wy - 0.32, ev.text, col, 1.12);
          break;

        case 'build':
          this.spawnBurst(wx, wy, 12, {
            speedMin: 0.6,
            speedMax: 1.8,
            gravity: 1.8,
            size: 0.09,
            colors: [PALETTE.hearthGold, PALETTE.timberLight, PALETTE.stoneLight],
            life: 0.52,
            shape: 'dot',
            bright: true,
          });
          this.spawnRing(wx, wy, 0.15, 0.75, PALETTE.hearthGold, 0.38, 0.055, false);
          if (ev.text) this.spawnFloatingText(wx, wy - 0.35, ev.text, col, 0.96);
          break;

        case 'upgrade':
          this.spawnBurst(wx, wy, 16, {
            speedMin: 0.8,
            speedMax: 2.3,
            gravity: -0.8,
            size: 0.095,
            colors: [PALETTE.hearthCore, PALETTE.hearthGold, PALETTE.spectralMint],
            life: 0.7,
            shape: 'star',
            bright: true,
          });
          this.spawnRing(wx, wy, 0.15, 0.95, PALETTE.hearthCore, 0.45, 0.07, false);
          if (ev.text) this.spawnFloatingText(wx, wy - 0.38, ev.text, col, 1.12);
          break;

        case 'salvage':
          this.spawnBurst(wx, wy, 10, {
            speedMin: 0.7,
            speedMax: 1.9,
            gravity: 3.1,
            size: 0.08,
            colors: [PALETTE.timberLight, PALETTE.stoneBase, PALETTE.hearthWarm],
            life: 0.55,
            shape: 'chip',
            bright: false,
          });
          if (ev.text) this.spawnFloatingText(wx, wy - 0.25, ev.text, col, 0.92);
          break;

        case 'stoke':
          this.spawnBurst(wx, wy - 0.3, 18, {
            speedMin: 0.9,
            speedMax: 2.6,
            gravity: -1.4,
            size: 0.095,
            colors: [PALETTE.hearthCore, PALETTE.hearthGold, PALETTE.pumpkinBright],
            life: 0.8,
            shape: 'star',
            bright: true,
          });
          this.spawnRing(wx, wy, 0.35, 1.85, PALETTE.hearthWarm, 0.55, 0.075, false);
          if (ev.text) this.spawnFloatingText(wx, wy - 0.85, ev.text, col, 1.12);
          break;

        case 'repair':
          this.spawnBurst(wx, wy - 0.2, 14, {
            speedMin: 0.7,
            speedMax: 2.0,
            gravity: -0.6,
            size: 0.09,
            colors: ['#88d498', PALETTE.hearthGold, PALETTE.white],
            life: 0.7,
            shape: 'star',
            bright: true,
          });
          this.spawnRing(wx, wy, 0.3, 1.5, '#88d498', 0.48, 0.06, false);
          if (ev.text) this.spawnFloatingText(wx, wy - 0.8, ev.text, col, 1.08);
          break;

        case 'cabin_upgrade':
          this.spawnBurst(wx, wy - 0.2, 28, {
            speedMin: 1.0,
            speedMax: 3.2,
            gravity: -0.5,
            size: 0.11,
            colors: [PALETTE.hearthCore, PALETTE.hearthGold, PALETTE.pumpkinBright, PALETTE.moonLavender],
            life: 0.95,
            shape: 'star',
            bright: true,
          });
          this.spawnRing(wx, wy, 0.4, 2.5, PALETTE.hearthGold, 0.65, 0.09, false);
          if (ev.text) this.spawnFloatingText(wx, wy - 1.0, ev.text, col, 1.24);
          break;

        case 'brew':
          this.spawnBurst(wx, wy - 0.25, 16, {
            speedMin: 0.6,
            speedMax: 2.0,
            gravity: -1.3,
            size: 0.095,
            colors: [PALETTE.moonLavender, PALETTE.spectralMint, PALETTE.hearthGold],
            life: 0.82,
            shape: 'dot',
            bright: true,
          });
          this.spawnRing(wx, wy, 0.3, 1.65, PALETTE.moonLavender, 0.52, 0.065, true);
          if (ev.text) this.spawnFloatingText(wx, wy - 0.85, ev.text, col, 1.1);
          break;

        case 'pet_cat':
          for (let i = 0; i < 5; i++) {
            this.pushParticle({
              x: wx + (Math.random() - 0.5) * 0.36,
              y: wy - 0.25,
              vx: (Math.random() - 0.5) * 0.65,
              vy: -0.95 - Math.random() * 0.75,
              gravity: -0.2,
              size: 0.095 + Math.random() * 0.04,
              color: i % 2 === 0 ? PALETTE.catHeartPink : '#ffc2d6',
              alpha: 1,
              life: 0.9 + Math.random() * 0.25,
              maxLife: 1.15,
              shape: 'heart',
              rot: 0,
              vRot: 0,
              bright: true,
            });
          }
          if (ev.text) this.spawnFloatingText(wx, wy - 0.48, ev.text, PALETTE.catHeartPink, 1.0);
          break;

        case 'tower_fire': {
          const tx = ev.targetX ?? wx;
          const ty = ev.targetY ?? wy - 1;
          const ang = Math.atan2(ty - wy, tx - wx);
          for (let i = 0; i < 4; i++) {
            const spread = ang + (Math.random() - 0.5) * 0.6;
            const spd = 0.8 + Math.random() * 1.1;
            this.pushParticle({
              x: wx + Math.cos(ang) * 0.2,
              y: wy + Math.sin(ang) * 0.2,
              vx: Math.cos(spread) * spd,
              vy: Math.sin(spread) * spd,
              gravity: 0,
              size: 0.06,
              color: col,
              alpha: 0.95,
              life: 0.24,
              maxLife: 0.24,
              shape: 'dot',
              rot: 0,
              vRot: 0,
              bright: true,
            });
          }
          break;
        }

        case 'bell_ring': {
          const rad = ev.value ?? 2.1;
          this.spawnRing(wx, wy, 0.25, rad, PALETTE.hearthGold, 0.45, 0.09, false);
          this.spawnRing(wx, wy, 0.15, rad * 0.78, PALETTE.wardSilver, 0.36, 0.06, true);
          this.spawnBurst(wx, wy, 10, {
            speedMin: 1.2,
            speedMax: 2.6,
            gravity: 0,
            size: 0.08,
            colors: [PALETTE.hearthCore, PALETTE.wardSilver, PALETTE.hearthGold],
            life: 0.42,
            shape: 'star',
            bright: true,
          });
          break;
        }

        case 'snare_pulse': {
          const rad = ev.value ?? 2.2;
          this.spawnRing(wx, wy, 0.25, rad, '#7fd18b', 0.42, 0.08, true);
          this.spawnBurst(wx, wy, 10, {
            speedMin: 1.0,
            speedMax: 2.2,
            gravity: 0.4,
            size: 0.075,
            colors: ['#7fd18b', PALETTE.brambleViolet, '#c084fc'],
            life: 0.42,
            shape: 'chip',
            bright: true,
          });
          break;
        }

        case 'spark_cast':
          this.spawnBurst(wx, wy, 8, {
            speedMin: 0.7,
            speedMax: 2.0,
            gravity: 0,
            size: 0.085,
            colors: [PALETTE.hearthCore, PALETTE.hearthGold],
            life: 0.35,
            shape: 'star',
            bright: true,
          });
          this.spawnRing(wx, wy, 0.1, 0.55, PALETTE.hearthGold, 0.26, 0.055, false);
          break;

        case 'monster_hit':
          this.spawnBurst(wx, wy, 6, {
            speedMin: 0.7,
            speedMax: 2.1,
            gravity: 1.4,
            size: 0.068,
            colors: [col, PALETTE.white],
            life: 0.32,
            shape: 'dot',
            bright: true,
          });
          if (ev.value !== undefined && ev.value > 0) {
            this.spawnFloatingText(
              wx + (Math.random() - 0.5) * 0.22,
              wy - 0.22,
              `-${ev.value}`,
              col,
              0.84,
            );
          }
          break;

        case 'monster_die': {
          const isBoss = ev.monsterType === 'stag_boss';
          const dieColors =
            ev.monsterType === 'wisp'
              ? [PALETTE.spectralMint, PALETTE.white, PALETTE.wispTeal]
              : ev.monsterType === 'mimic'
                ? [PALETTE.pumpkinBright, PALETTE.stoneLight, PALETTE.hearthGold]
                : ev.monsterType === 'bat'
                  ? ['#9d6be8', PALETTE.emberRed, '#4a2e6b']
                  : isBoss
                    ? [PALETTE.moonLavender, PALETTE.spectralMint, PALETTE.hearthGold, PALETTE.white]
                    : [PALETTE.hearthGold, '#8a68c7', PALETTE.pumpkinBright];

          this.spawnBurst(wx, wy, isBoss ? 34 : 14, {
            speedMin: 0.8,
            speedMax: isBoss ? 3.8 : 2.4,
            gravity: 0.5,
            size: isBoss ? 0.115 : 0.085,
            colors: dieColors,
            life: isBoss ? 0.95 : 0.55,
            shape: 'star',
            bright: true,
          });
          this.spawnRing(
            wx,
            wy,
            0.15,
            isBoss ? 2.4 : 0.75,
            isBoss ? PALETTE.moonLavender : PALETTE.hearthGold,
            isBoss ? 0.65 : 0.35,
            isBoss ? 0.1 : 0.06,
            false,
          );
          if (isBoss) {
            this.triggerShake(0.32, 0.45);
          }
          break;
        }

        case 'fence_hit':
          this.spawnBurst(wx, wy, 7, {
            speedMin: 0.7,
            speedMax: 2.0,
            gravity: 3.4,
            size: 0.07,
            colors: [PALETTE.timberLight, PALETTE.ironHighlight, PALETTE.hearthGold],
            life: 0.42,
            shape: 'chip',
            bright: false,
          });
          break;

        case 'cabin_hit':
          this.triggerShake(0.24, 0.28);
          this.spawnBurst(wx, wy, 12, {
            speedMin: 0.9,
            speedMax: 2.5,
            gravity: 2.2,
            size: 0.085,
            colors: [PALETTE.emberRed, PALETTE.pumpkinBright, PALETTE.timberLight],
            life: 0.48,
            shape: 'dot',
            bright: true,
          });
          this.spawnRing(wx, wy, 0.15, 0.95, PALETTE.emberRed, 0.36, 0.075, false);
          if (ev.value !== undefined && ev.value > 0) {
            this.spawnFloatingText(wx, wy - 0.3, `-${ev.value}`, PALETTE.emberRed, 1.05);
          }
          break;

        case 'drop_collect':
          this.spawnBurst(wx, wy, 9, {
            speedMin: 0.6,
            speedMax: 1.8,
            gravity: -0.9,
            size: 0.075,
            colors: [PALETTE.hearthCore, PALETTE.hearthGold, PALETTE.hearthWarm],
            life: 0.5,
            shape: 'star',
            bright: true,
          });
          if (ev.text) this.spawnFloatingText(wx, wy - 0.25, ev.text, PALETTE.hearthGold, 0.96);
          break;

        case 'night_start':
          this.spawnRing(4.5, 5.0, 0.6, 3.6, '#9b8aff', 0.85, 0.08, true);
          break;

        case 'dawn':
          this.spawnBurst(4.5, 5.0, 22, {
            speedMin: 1.0,
            speedMax: 3.2,
            gravity: -0.6,
            size: 0.1,
            colors: [PALETTE.hearthCore, PALETTE.hearthGold, PALETTE.catHeartPink],
            life: 0.95,
            shape: 'star',
            bright: true,
          });
          break;

        case 'boss_spawn': {
          const isStag = ev.monsterType === 'stag_boss';
          if (isStag) {
            this.triggerShake(0.36, 0.52);
          }
          this.spawnRing(
            wx,
            wy,
            0.2,
            isStag ? 2.4 : 1.05,
            isStag ? PALETTE.moonLavender : PALETTE.spectralMint,
            isStag ? 0.72 : 0.45,
            isStag ? 0.1 : 0.06,
            true,
          );
          this.spawnBurst(wx, wy, isStag ? 22 : 10, {
            speedMin: 0.8,
            speedMax: isStag ? 3.1 : 2.0,
            gravity: -0.4,
            size: 0.09,
            colors: [PALETTE.moonLavender, PALETTE.spectralMint, PALETTE.white],
            life: isStag ? 0.85 : 0.52,
            shape: 'star',
            bright: true,
          });
          if (isStag && ev.text) {
            this.spawnFloatingText(4.5, 2.2, ev.text, PALETTE.moonLavender, 1.18);
          }
          break;
        }

        case 'toast':
          if (ev.text) {
            this.spawnFloatingText(wx, wy - 0.32, ev.text, col, 0.92);
          }
          break;
      }
    }
  }

  render(
    state: GameState,
    overlay: RenderOverlayState,
    dtSeconds: number,
    nowMs: number,
  ): void {
    if (this.disposed || !this.ctx) return;

    const dt = clamp(dtSeconds, 0, 0.1);
    const timeSec = nowMs * 0.001;
    const mood = computeTimeMood(state);

    this.updateDynamicEffects(state, mood, dt);

    const ctx = this.ctx;
    const s = this.tileSize;

    // Subtle damped screen shake (visual only — screenToWorld remains rock-solid)
    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeTime > 0 && this.shakeDuration > 0) {
      const ratio = this.shakeTime / this.shakeDuration;
      const amp = this.shakeIntensity * s * ratio * ratio;
      shakeX = Math.sin(timeSec * 58) * amp;
      shakeY = Math.cos(timeSec * 67) * amp * 0.85;
    }

    const ox = this.originX + shakeX;
    const oy = this.originY + shakeY;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // -------------------------------------------------------------------------
    // PASS 0: Cozy Twilight Framed Backdrop (fills full canvas seamlessly)
    // -------------------------------------------------------------------------
    this.drawBackdrop(ctx, mood, ox, oy, s);

    // -------------------------------------------------------------------------
    // PASS 1: Ground Tiles (9x11 Clearing, Porch Path, Tilled Soil, Forest Floor)
    // -------------------------------------------------------------------------
    for (let row = 0; row < ROWS; row++) {
      for (let col = 0; col < COLS; col++) {
        drawGroundTile(ctx, state.tiles[row][col], ox + col * s, oy + row * s, s, timeSec, mood);
      }
    }

    // Subtle ground shockwaves under entities
    this.drawShockwaves(ctx, ox, oy, s, false);

    // -------------------------------------------------------------------------
    // PASS 2: Y-Sorted World Entities (Pines, Gates, Obstacles, Crops, Structures, Cabin, Cat, Drops, Ground Monsters)
    // -------------------------------------------------------------------------
    const drawList: SortableDrawItem[] = [];

    // Cabin centerpiece spanning cols 3..5, rows 4..5
    drawList.push({
      sortY: 5.72,
      draw: () => drawCabin(ctx, state, ox, oy, s, timeSec),
    });

    // Bramble the Black Cat
    drawList.push({
      sortY: state.cat.y + 0.12,
      draw: () =>
        drawCat(
          ctx,
          state.cat,
          state.buffs.catZoomies,
          state.phase === 'night',
          ox,
          oy,
          s,
          timeSec,
        ),
    });

    // Tiles: forest pines, gates, obstacles, crops, structures
    for (let row = 0; row < ROWS; row++) {
      for (let col = 0; col < COLS; col++) {
        const tile = state.tiles[row][col];
        const tx = ox + col * s;
        const ty = oy + row * s;

        if (tile.kind === 'forest') {
          drawList.push({
            sortY: row + 0.82,
            draw: () => drawForestTree(ctx, tile, tx, ty, s, timeSec, mood),
          });
        } else if (tile.kind === 'gate') {
          drawList.push({
            sortY: row + 0.65,
            draw: () => drawGateArch(ctx, tile, tx, ty, s, timeSec, mood),
          });
        }

        if (tile.obstacle) {
          const obs = tile.obstacle;
          drawList.push({
            sortY: row + 0.62,
            draw: () => drawObstacle(ctx, obs, tx, ty, s, col, row, timeSec),
          });
        }

        if (tile.crop) {
          const crop = tile.crop;
          drawList.push({
            sortY: row + 0.58,
            draw: () => drawCrop(ctx, crop, tx, ty, s, col, row, timeSec, mood),
          });
        }

        if (tile.structure) {
          const structure = tile.structure;
          const fenceMask = structure.type === 'fence' ? this.computeFenceMask(state, col, row) : 0;
          drawList.push({
            sortY: row + 0.64,
            draw: () => drawStructure(ctx, structure, tx, ty, s, timeSec, fenceMask, false),
          });
        }
      }
    }

    // Ember Drops
    for (const drop of state.drops) {
      drawList.push({
        sortY: drop.y + 0.1,
        draw: () => drawEmberDrop(ctx, drop, ox, oy, s, timeSec),
      });
    }

    // Ground Monsters
    const flyingMonsters: Monster[] = [];
    for (const m of state.monsters) {
      if (m.hp <= 0) continue;
      if (m.flying) {
        flyingMonsters.push(m);
      } else {
        drawList.push({
          sortY: m.y + 0.16,
          draw: () => drawMonster(ctx, m, ox, oy, s, timeSec),
        });
      }
    }

    drawList.sort((a, b) => a.sortY - b.sortY);
    for (const item of drawList) {
      item.draw();
    }

    // Non-emissive world particles (chimney smoke, wood chips, dirt clods, autumn leaves)
    this.drawParticles(ctx, ox, oy, s, false);
    this.drawAutumnLeaves(ctx, ox, oy, s, timeSec);

    // -------------------------------------------------------------------------
    // PASS 3: Flying Monsters (Dusk Bats & Lantern Wisps swoop above fences)
    // -------------------------------------------------------------------------
    if (flyingMonsters.length > 1) {
      flyingMonsters.sort((a, b) => a.y - b.y);
    }
    for (const fm of flyingMonsters) {
      drawMonster(ctx, fm, ox, oy, s, timeSec);
    }

    // -------------------------------------------------------------------------
    // PASS 4: Projectiles & Luminous Comet Trails
    // -------------------------------------------------------------------------
    for (const proj of state.projectiles) {
      const trail = this.projectileTrails.get(proj.id) ?? [];
      drawProjectile(ctx, proj, trail, ox, oy, s, timeSec);
    }

    // -------------------------------------------------------------------------
    // PASS 5: Offscreen Darkness / Lightmap Veil + Warm Atmospheric Bloom Halos
    // -------------------------------------------------------------------------
    this.lightLayer.render(
      ctx,
      state,
      {
        cssWidth: this.cssWidth,
        cssHeight: this.cssHeight,
        originX: this.originX,
        originY: this.originY,
        tileSize: s,
        shakeX,
        shakeY,
      },
      mood,
      timeSec,
    );

    // -------------------------------------------------------------------------
    // PASS 6: Post-Lighting Luminous Atmosphere, Overlays, HP Bars & Floating Text
    // -------------------------------------------------------------------------
    // Cute blinking eyes in the deep pine perimeter & pulsing warning gate runes
    if (mood.nightFactor > 0.45 || mood.gateWarning > 0.04) {
      for (let row = 0; row < ROWS; row++) {
        for (let col = 0; col < COLS; col++) {
          const tile = state.tiles[row][col];
          if (tile.kind === 'forest') {
            drawForestNightEyes(ctx, tile, ox + col * s, oy + row * s, s, timeSec, mood);
          } else if (tile.kind === 'gate') {
            drawGateWarningOverlay(ctx, tile, ox + col * s, oy + row * s, s, timeSec, mood);
          }
        }
      }
    }

    // Eerie glowing monster eyes peeking through the dark night woods
    for (const m of state.monsters) {
      if (m.hp <= 0) continue;
      drawMonsterNightGlint(ctx, m, ox, oy, s, mood.nightFactor);
    }

    // Glowing fireflies, bright bursts, cat hearts & bright shockwaves
    this.drawFireflies(ctx, ox, oy, s, timeSec);
    this.drawShockwaves(ctx, ox, oy, s, true);
    this.drawParticles(ctx, ox, oy, s, true);

    // Build mode valid highlights, ghost preview, range circles & inspected brackets
    this.drawInteractiveOverlays(ctx, state, overlay, ox, oy, s, timeSec);

    // Crisp HP bars (always razor-sharp even in deep Night)
    drawCabinHpBar(ctx, state, ox, oy, s);
    for (let row = 1; row < ROWS - 1; row++) {
      for (let col = 1; col < COLS - 1; col++) {
        const structure = state.tiles[row][col].structure;
        if (structure && structure.type === 'fence' && structure.hp < structure.maxHp) {
          drawFenceHpBar(ctx, structure, ox + col * s, oy + row * s, s);
        }
      }
    }
    for (const m of state.monsters) {
      if (m.hp <= 0) continue;
      drawMonsterHpBar(ctx, m, ox, oy, s);
    }

    // Crisp floating feedback text (+4 Wood, +10E, 2x!, damage numbers)
    this.drawFloatingTexts(ctx, ox, oy, s);

    ctx.restore();
  }

  dispose(): void {
    this.disposed = true;
    this.particles = [];
    this.rings = [];
    this.floatingTexts = [];
    this.leaves = [];
    this.fireflies = [];
    this.projectileTrails.clear();
    this.activeCannons.clear();
    this.lightLayer.dispose();
  }

  // ===========================================================================
  // INTERNAL UPDATES (Ambient Pools, Trails, Cannon Explosions, Screen Shake)
  // ===========================================================================

  private updateDynamicEffects(state: GameState, mood: TimeMood, dt: number): void {
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
    }

    // 1. Track projectile trails & detect Jack-o'-Cannon splash impacts!
    const currentIds = new Set<number>();
    const nextCannons = new Map<number, { x: number; y: number; splashRadius: number }>();

    for (const p of state.projectiles) {
      currentIds.add(p.id);
      let trail = this.projectileTrails.get(p.id);
      if (!trail) {
        trail = [];
        this.projectileTrails.set(p.id, trail);
      }
      trail.push({ x: p.x, y: p.y });
      if (trail.length > MAX_TRAIL_POINTS) {
        trail.shift();
      }
      if (p.kind === 'cannon') {
        nextCannons.set(p.id, { x: p.targetX, y: p.targetY, splashRadius: p.splashRadius });
      }
    }

    // Spawn fiery pumpkin explosion where any finished cannon mortar detonated
    if (state.phase === 'night') {
      for (const [id, info] of this.activeCannons) {
        if (!currentIds.has(id)) {
          this.spawnCannonExplosion(info.x, info.y, info.splashRadius || 1.15);
        }
      }
    }
    this.activeCannons = nextCannons;

    for (const id of this.projectileTrails.keys()) {
      if (!currentIds.has(id)) {
        this.projectileTrails.delete(id);
      }
    }

    // 2. Bramble Zoomies golden trail when zipping around during Night!
    const catMoved = Math.hypot(state.cat.x - this.lastCatX, state.cat.y - this.lastCatY);
    this.lastCatX = state.cat.x;
    this.lastCatY = state.cat.y;
    if (state.buffs.catZoomies && state.phase === 'night' && catMoved > 0.01) {
      this.zoomiesTrailTimer -= dt;
      if (this.zoomiesTrailTimer <= 0) {
        this.zoomiesTrailTimer = 0.045;
        this.pushParticle({
          x: state.cat.x + (Math.random() - 0.5) * 0.14,
          y: state.cat.y + (Math.random() - 0.5) * 0.12,
          vx: (Math.random() - 0.5) * 0.4,
          vy: -0.35 - Math.random() * 0.35,
          gravity: 0,
          size: 0.075 + Math.random() * 0.03,
          color: Math.random() > 0.35 ? PALETTE.zoomiesGold : PALETTE.moonLavender,
          alpha: 0.95,
          life: 0.42,
          maxLife: 0.42,
          shape: 'star',
          rot: Math.random() * Math.PI,
          vRot: 4,
          bright: true,
        });
      }
    }

    // 3. Curling Cabin Chimney Smoke Puffs
    const warmthTier = getWarmthTier(state.cabin.warmth);
    const smokeInterval = warmthTier === 'toasty' ? 0.34 : warmthTier === 'cozy' ? 0.52 : 0.95;
    this.smokeTimer -= dt;
    if (this.smokeTimer <= 0) {
      this.smokeTimer = smokeInterval * (0.85 + Math.random() * 0.3);
      const chim = getCabinChimneyWorldPos(state.cabin.level);
      this.pushParticle({
        x: chim.x + (Math.random() - 0.5) * 0.08,
        y: chim.y - 0.04,
        vx: 0.16 + Math.random() * 0.14,
        vy: -0.45 - Math.random() * 0.22,
        gravity: -0.05,
        size: 0.11 + Math.random() * 0.05,
        color: warmthTier === 'toasty' ? '#ded4e8' : PALETTE.chimneySmoke,
        alpha: warmthTier === 'chilly' ? 0.34 : 0.52,
        life: 1.9 + Math.random() * 0.7,
        maxLife: 2.6,
        shape: 'smoke',
        rot: 0,
        vRot: 0,
        bright: false,
      });
    }

    // 4. Drifting Autumn Leaves during Day & early Dusk
    if (mood.nightFactor < 0.45) {
      this.leafTimer -= dt;
      if (this.leafTimer <= 0 && this.leaves.length < MAX_LEAVES) {
        this.leafTimer = 0.55 + Math.random() * 0.7;
        const leafColors = [PALETTE.autumnOrange, PALETTE.autumnGold, PALETTE.autumnRed];
        const maxLife = 4.5 + Math.random() * 3.0;
        this.leaves.push({
          x: Math.random() * COLS,
          y: -0.35 + Math.random() * 3.5,
          vx: 0.28 + Math.random() * 0.32,
          vy: 0.42 + Math.random() * 0.28,
          size: 0.075 + Math.random() * 0.045,
          rot: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 3.2,
          swayPhase: Math.random() * Math.PI * 2,
          color: leafColors[Math.floor(Math.random() * leafColors.length)],
          life: maxLife,
          maxLife,
        });
      }
    }

    // 5. Glowing Fireflies at Dusk & Night
    if (mood.duskFactor > 0.22 || mood.nightFactor > 0) {
      this.fireflyTimer -= dt;
      const targetCount = Math.round(lerp(6, MAX_FIREFLIES, Math.max(mood.duskFactor, mood.nightFactor)));
      if (this.fireflyTimer <= 0 && this.fireflies.length < targetCount) {
        this.fireflyTimer = 0.28 + Math.random() * 0.35;
        const maxLife = 3.2 + Math.random() * 3.0;
        this.fireflies.push({
          x: 0.6 + Math.random() * (COLS - 1.2),
          y: 0.6 + Math.random() * (ROWS - 1.2),
          vx: (Math.random() - 0.5) * 0.45,
          vy: (Math.random() - 0.5) * 0.45,
          phase: Math.random() * Math.PI * 2,
          color: Math.random() > 0.28 ? PALETTE.hearthGold : PALETTE.spectralMint,
          life: maxLife,
          maxLife,
        });
      }
    }

    // 6. Step Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vRot * dt;
      if (p.shape === 'smoke') {
        p.size += dt * 0.11;
        p.vx *= 0.99;
      }
    }

    // 7. Step Shockwave Rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.rings.splice(i, 1);
      }
    }

    // 8. Step Floating Text
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life -= dt;
      if (ft.life <= 0) {
        this.floatingTexts.splice(i, 1);
        continue;
      }
      ft.y += ft.vy * dt;
      ft.vy *= 0.95;
    }

    // 9. Step Autumn Leaves
    for (let i = this.leaves.length - 1; i >= 0; i--) {
      const lf = this.leaves[i];
      lf.life -= dt;
      if (lf.life <= 0 || lf.x > COLS + 0.6 || lf.y > ROWS + 0.6) {
        this.leaves.splice(i, 1);
        continue;
      }
      lf.x += (lf.vx + Math.sin(lf.life * 2.8 + lf.swayPhase) * 0.3) * dt;
      lf.y += lf.vy * dt;
      lf.rot += lf.vRot * dt;
    }

    // 10. Step Fireflies
    for (let i = this.fireflies.length - 1; i >= 0; i--) {
      const ff = this.fireflies[i];
      ff.life -= dt;
      if (ff.life <= 0) {
        this.fireflies.splice(i, 1);
        continue;
      }
      ff.vx += (Math.random() - 0.5) * 0.9 * dt;
      ff.vy += (Math.random() - 0.5) * 0.9 * dt;
      ff.vx = clamp(ff.vx, -0.55, 0.55);
      ff.vy = clamp(ff.vy, -0.55, 0.55);
      ff.x = clamp(ff.x + ff.vx * dt, 0.3, COLS - 0.3);
      ff.y = clamp(ff.y + ff.vy * dt, 0.3, ROWS - 0.3);
    }
  }

  // ===========================================================================
  // SPAWN HELPERS
  // ===========================================================================

  private triggerShake(intensity: number, duration: number): void {
    if (intensity >= this.shakeIntensity || this.shakeTime <= 0) {
      this.shakeIntensity = intensity;
      this.shakeDuration = duration;
      this.shakeTime = duration;
    }
  }

  private pushParticle(p: Particle): void {
    if (this.particles.length >= MAX_PARTICLES) {
      this.particles.shift();
    }
    this.particles.push(p);
  }

  private spawnBurst(
    x: number,
    y: number,
    count: number,
    opts: {
      speedMin: number;
      speedMax: number;
      gravity: number;
      size: number;
      colors: readonly string[];
      life: number;
      shape: ParticleShape;
      bright: boolean;
    },
  ): void {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = lerp(opts.speedMin, opts.speedMax, Math.random());
      const maxLife = opts.life * (0.75 + Math.random() * 0.45);
      this.pushParticle({
        x: x + (Math.random() - 0.5) * 0.14,
        y: y + (Math.random() - 0.5) * 0.14,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - (opts.gravity > 1 ? 0.85 : 0),
        gravity: opts.gravity,
        size: opts.size * (0.75 + Math.random() * 0.5),
        color: opts.colors[i % opts.colors.length],
        alpha: 1,
        life: maxLife,
        maxLife,
        shape: opts.shape,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 9,
        bright: opts.bright,
      });
    }
  }

  private spawnRing(
    x: number,
    y: number,
    startR: number,
    endR: number,
    color: string,
    maxLife: number,
    lineWidth: number,
    dashed: boolean,
  ): void {
    if (this.rings.length >= MAX_RINGS) {
      this.rings.shift();
    }
    this.rings.push({ x, y, startR, endR, color, life: maxLife, maxLife, lineWidth, dashed });
  }

  private spawnFloatingText(
    x: number,
    y: number,
    text: string,
    color: string,
    scale = 1,
  ): void {
    if (this.floatingTexts.length >= MAX_FLOATING_TEXT) {
      this.floatingTexts.shift();
    }
    this.floatingTexts.push({
      x: clamp(x, 0.9, COLS - 0.9),
      y: clamp(y, 0.7, ROWS - 0.5),
      vy: -0.95,
      text,
      color,
      life: 1.15,
      maxLife: 1.15,
      scale,
    });
  }

  private spawnCannonExplosion(x: number, y: number, splashRadius: number): void {
    this.spawnRing(x, y, 0.15, splashRadius, PALETTE.pumpkinBright, 0.36, 0.085, false);
    this.spawnBurst(x, y, 16, {
      speedMin: 1.0,
      speedMax: 3.1,
      gravity: 1.2,
      size: 0.095,
      colors: [PALETTE.hearthCore, PALETTE.hearthGold, PALETTE.pumpkinBright, PALETTE.emberRed],
      life: 0.48,
      shape: 'star',
      bright: true,
    });
    this.spawnBurst(x, y, 6, {
      speedMin: 0.4,
      speedMax: 1.2,
      gravity: -0.4,
      size: 0.14,
      colors: ['#54475e', '#756782'],
      life: 0.52,
      shape: 'smoke',
      bright: false,
    });
  }

  // ===========================================================================
  // DRAWING HELPERS
  // ===========================================================================

  private computeFenceMask(state: GameState, col: number, row: number): number {
    let mask = 0;
    if (row > 0 && state.tiles[row - 1][col].structure?.type === 'fence') mask |= 1;
    if (col < COLS - 1 && state.tiles[row][col + 1].structure?.type === 'fence') mask |= 2;
    if (row < ROWS - 1 && state.tiles[row + 1][col].structure?.type === 'fence') mask |= 4;
    if (col > 0 && state.tiles[row][col - 1].structure?.type === 'fence') mask |= 8;
    return mask;
  }

  private drawBackdrop(
    ctx: CanvasRenderingContext2D,
    mood: TimeMood,
    ox: number,
    oy: number,
    s: number,
  ): void {
    const grad = ctx.createLinearGradient(0, 0, 0, this.cssHeight);
    grad.addColorStop(0, mood.backdropTop);
    grad.addColorStop(1, mood.backdropBottom);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);

    // Soft outer pine silhouettes framing desktop wide viewports
    const boardW = COLS * s;
    const boardH = ROWS * s;
    if (this.cssWidth > boardW + 8 || this.cssHeight > boardH + 8) {
      ctx.save();
      ctx.fillStyle = rgba(PALETTE.pineShadow, 0.55);
      const count = Math.ceil(this.cssWidth / 46) + 1;
      for (let i = 0; i < count; i++) {
        const px = i * 46;
        const h = 42 + ((i * 29) % 34);
        ctx.beginPath();
        ctx.moveTo(px - 28, this.cssHeight);
        ctx.lineTo(px, this.cssHeight - h);
        ctx.lineTo(px + 28, this.cssHeight);
        ctx.closePath();
        ctx.fill();
      }

      // Cozy framed border shadow around the 9x11 forest clearing
      roundedRectPath(ctx, ox - 4, oy - 4, boardW + 8, boardH + 8, 10);
      ctx.strokeStyle = rgba(PALETTE.hearthGold, 0.16);
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawParticles(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    s: number,
    brightPass: boolean,
  ): void {
    ctx.save();
    for (const p of this.particles) {
      if (p.bright !== brightPass) continue;
      const t = clamp(p.life / p.maxLife, 0, 1);
      const alpha = p.alpha * (p.shape === 'smoke' ? Math.sin(t * Math.PI) : t);
      if (alpha <= 0.01) continue;

      const px = ox + p.x * s;
      const py = oy + p.y * s;
      const sz = Math.max(1.2, p.size * s);

      ctx.save();
      ctx.globalAlpha = alpha;
      if (p.shape === 'heart') {
        drawHeart(ctx, px, py, sz * 1.4, p.color);
      } else if (p.shape === 'star') {
        ctx.fillStyle = p.color;
        ctx.translate(px, py);
        ctx.rotate(p.rot);
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const ang = (i * Math.PI) / 4;
          const rad = i % 2 === 0 ? sz : sz * 0.38;
          const sx = Math.cos(ang) * rad;
          const sy = Math.sin(ang) * rad;
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.closePath();
        ctx.fill();
      } else if (p.shape === 'chip') {
        ctx.fillStyle = p.color;
        ctx.translate(px, py);
        ctx.rotate(p.rot);
        ctx.fillRect(-sz * 0.65, -sz * 0.4, sz * 1.3, sz * 0.8);
      } else if (p.shape === 'drop') {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.ellipse(px, py, sz * 0.55, sz * 0.85, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.shape === 'smoke') {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(px, py, sz, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(px, py, sz * 0.72, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  private drawShockwaves(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    s: number,
    brightPass: boolean,
  ): void {
    ctx.save();
    for (const r of this.rings) {
      const t = 1 - clamp(r.life / r.maxLife, 0, 1);
      const easeOut = 1 - (1 - t) * (1 - t);
      const rad = lerp(r.startR, r.endR, easeOut) * s;
      const alpha = (1 - t) * (brightPass ? 0.72 : 0.32);

      ctx.strokeStyle = rgba(r.color, alpha);
      ctx.lineWidth = Math.max(1.2, r.lineWidth * s * (1 - t * 0.55));
      if (r.dashed) {
        ctx.setLineDash([s * 0.14, s * 0.1]);
      } else {
        ctx.setLineDash([]);
      }
      ctx.beginPath();
      ctx.arc(ox + r.x * s, oy + r.y * s, Math.max(2, rad), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();
  }

  private drawAutumnLeaves(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    s: number,
    timeSec: number,
  ): void {
    if (this.leaves.length === 0) return;
    ctx.save();
    for (const lf of this.leaves) {
      const t = clamp(lf.life / lf.maxLife, 0, 1);
      const fade = Math.min(1, t * 4, (1 - t) * 5);
      const px = ox + lf.x * s;
      const py = oy + lf.y * s;
      const sz = lf.size * s;

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(lf.rot + Math.sin(timeSec * 3 + lf.swayPhase) * 0.35);
      ctx.globalAlpha = fade * 0.78;
      ctx.fillStyle = lf.color;
      ctx.beginPath();
      ctx.ellipse(0, 0, sz, sz * 0.52, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  private drawFireflies(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    s: number,
    timeSec: number,
  ): void {
    if (this.fireflies.length === 0) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const ff of this.fireflies) {
      const t = clamp(ff.life / ff.maxLife, 0, 1);
      const fade = Math.min(1, t * 4, (1 - t) * 4);
      const pulse = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(timeSec * 4.4 + ff.phase));
      const px = ox + ff.x * s;
      const py = oy + ff.y * s;
      const r = s * 0.17 * pulse;

      const grad = ctx.createRadialGradient(px, py, 0, px, py, r);
      grad.addColorStop(0, rgba(ff.color, 0.85 * fade * pulse));
      grad.addColorStop(0.4, rgba(ff.color, 0.3 * fade * pulse));
      grad.addColorStop(1, rgba(ff.color, 0));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = rgba(PALETTE.white, 0.9 * fade * pulse);
      ctx.beginPath();
      ctx.arc(px, py, Math.max(1.2, s * 0.032), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawInteractiveOverlays(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    overlay: RenderOverlayState,
    ox: number,
    oy: number,
    s: number,
    timeSec: number,
  ): void {
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * 4.2);

    // 1. Build Mode valid tile highlights + hovered ghost & range circle preview
    if (overlay.mode === 'build') {
      ctx.save();
      const pad = s * 0.06;
      const dashLen = Math.max(3, s * 0.13);
      ctx.setLineDash([dashLen, dashLen * 0.7]);
      ctx.lineWidth = Math.max(1.3, s * 0.038);

      for (let row = 1; row < ROWS - 1; row++) {
        for (let col = 1; col < COLS - 1; col++) {
          if (canBuildAt(state, col, row, overlay.selectedBuild).ok) {
            const tx = ox + col * s;
            const ty = oy + row * s;
            roundedRectPath(ctx, tx + pad, ty + pad, s - pad * 2, s - pad * 2, s * 0.12);
            ctx.fillStyle = rgba(PALETTE.validGold, 0.09 + pulse * 0.05);
            ctx.fill();
            ctx.strokeStyle = rgba(PALETTE.validGold, 0.42 + pulse * 0.25);
            ctx.stroke();
          }
        }
      }
      ctx.setLineDash([]);

      // Hovered tile preview during Build Mode
      if (overlay.hoveredTile) {
        const { col, row } = overlay.hoveredTile;
        const tx = ox + col * s;
        const ty = oy + row * s;
        const cx = tx + s * 0.5;
        const cy = ty + s * 0.5;
        const valid = canBuildAt(state, col, row, overlay.selectedBuild).ok;

        if (valid) {
          // Range / Aura preview circle
          const stats = getStructureStats(overlay.selectedBuild, 1);
          const def = STRUCTURE_DEFS[overlay.selectedBuild];
          const primaryRange = stats.range > 0 ? stats.range : stats.auraRadius;
          if (primaryRange > 0) {
            this.drawRangeCircle(ctx, cx, cy, primaryRange * s, def.lightColor !== '#000000' ? def.lightColor : PALETTE.hearthGold);
          }
          if (stats.lightRadius > 0 && stats.range <= 0) {
            this.drawRangeCircle(ctx, cx, cy, stats.lightRadius * s, PALETTE.candleAmber, true);
          }

          // Semi-transparent structure placement ghost
          const ghost: StructureInstance = {
            id: 0,
            type: overlay.selectedBuild,
            level: 1,
            hp: stats.maxHp,
            maxHp: stats.maxHp,
            cooldown: 0,
            lastAngle: 0,
            pulseTimer: 0,
          };
          const fenceMask =
            overlay.selectedBuild === 'fence' ? this.computeFenceMask(state, col, row) : 0;
          drawStructure(ctx, ghost, tx, ty, s, timeSec, fenceMask, true);

          this.drawSelectionBrackets(ctx, tx, ty, s, PALETTE.hearthCore, 0.92);
        } else if (col > 0 && col < COLS - 1 && row > 0 && row < ROWS - 1) {
          roundedRectPath(ctx, tx + pad, ty + pad, s - pad * 2, s - pad * 2, s * 0.12);
          ctx.fillStyle = rgba(PALETTE.invalidCoral, 0.18);
          ctx.fill();
          ctx.strokeStyle = rgba(PALETTE.invalidCoral, 0.72);
          ctx.lineWidth = Math.max(1.5, s * 0.045);
          ctx.stroke();

          // Subtle invalid X mark
          ctx.beginPath();
          ctx.moveTo(cx - s * 0.16, cy - s * 0.16);
          ctx.lineTo(cx + s * 0.16, cy + s * 0.16);
          ctx.moveTo(cx + s * 0.16, cy - s * 0.16);
          ctx.lineTo(cx - s * 0.16, cy + s * 0.16);
          ctx.stroke();
        }
      }
      ctx.restore();
    } else if (overlay.hoveredTile && state.phase === 'day') {
      // Subtle responsive hover brackets in Tend mode during Day
      const { col, row } = overlay.hoveredTile;
      const tile = state.tiles[row]?.[col];
      if (tile && isCabinTile(col, row)) {
        this.drawSelectionBracketsRect(ctx, ox + 3 * s, oy + 4 * s, 3 * s, 2 * s, s, PALETTE.hearthCore, 0.52);
      } else if (tile && tile.kind === 'clearing') {
        this.drawSelectionBrackets(ctx, ox + col * s, oy + row * s, s, PALETTE.hearthCore, 0.48);
      }
    }

    // 2. Inspected Tile Brackets & Range Circle Preview
    if (overlay.inspectedTile) {
      const { col, row } = overlay.inspectedTile;
      const tile = state.tiles[row]?.[col];
      if (tile) {
        if (isCabinTile(col, row)) {
          this.drawSelectionBracketsRect(ctx, ox + 3 * s, oy + 4 * s, 3 * s, 2 * s, s, PALETTE.hearthGold, 0.92);
        } else {
          const tx = ox + col * s;
          const ty = oy + row * s;
          const cx = tx + s * 0.5;
          const cy = ty + s * 0.5;

          if (tile.structure) {
            const stats = getStructureStats(tile.structure.type, tile.structure.level);
            const def = STRUCTURE_DEFS[tile.structure.type];
            const primaryRange = stats.range > 0 ? stats.range : stats.auraRadius;
            const accent = def.lightColor !== '#000000' ? def.lightColor : PALETTE.hearthGold;
            if (primaryRange > 0) {
              this.drawRangeCircle(ctx, cx, cy, primaryRange * s, accent);
            }
            if (stats.lightRadius > 0 && tile.structure.type === 'torch') {
              this.drawRangeCircle(ctx, cx, cy, stats.lightRadius * s, PALETTE.candleAmber, true);
            }
          } else if (
            tile.crop &&
            tile.crop.type === 'moonbloom' &&
            tile.crop.growth >= tile.crop.maxGrowth
          ) {
            this.drawRangeCircle(ctx, cx, cy, MOONBLOOM_SLOW_RADIUS * s, PALETTE.moonBlue);
          }

          this.drawSelectionBrackets(ctx, tx, ty, s, PALETTE.hearthGold, 0.95);
        }
      }
    }
  }

  private drawRangeCircle(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    radiusPx: number,
    color: string,
    subtle = false,
  ): void {
    ctx.save();
    ctx.fillStyle = rgba(color, subtle ? 0.04 : 0.1);
    ctx.beginPath();
    ctx.arc(cx, cy, radiusPx, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = rgba(color, subtle ? 0.36 : 0.72);
    ctx.lineWidth = subtle ? 1.2 : 1.8;
    ctx.setLineDash(subtle ? [5, 6] : [7, 5]);
    ctx.beginPath();
    ctx.arc(cx, cy, radiusPx, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  private drawSelectionBrackets(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    s: number,
    color: string,
    alpha: number,
  ): void {
    this.drawSelectionBracketsRect(ctx, x, y, s, s, s, color, alpha);
  }

  private drawSelectionBracketsRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    s: number,
    color: string,
    alpha: number,
  ): void {
    const pad = s * 0.04;
    const len = s * 0.24;
    const left = x + pad;
    const right = x + w - pad;
    const top = y + pad;
    const bottom = y + h - pad;

    ctx.save();
    ctx.strokeStyle = rgba(color, alpha);
    ctx.lineWidth = Math.max(2, s * 0.06);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.beginPath();
    // Top-left
    ctx.moveTo(left, top + len);
    ctx.lineTo(left, top);
    ctx.lineTo(left + len, top);
    // Top-right
    ctx.moveTo(right - len, top);
    ctx.lineTo(right, top);
    ctx.lineTo(right, top + len);
    // Bottom-right
    ctx.moveTo(right, bottom - len);
    ctx.lineTo(right, bottom);
    ctx.lineTo(right - len, bottom);
    // Bottom-left
    ctx.moveTo(left + len, bottom);
    ctx.lineTo(left, bottom);
    ctx.lineTo(left, bottom - len);
    ctx.stroke();
    ctx.restore();
  }

  private drawFloatingTexts(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    s: number,
  ): void {
    if (this.floatingTexts.length === 0) return;

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const ft of this.floatingTexts) {
      const t = clamp(ft.life / ft.maxLife, 0, 1);
      const alpha = t < 0.25 ? t / 0.25 : 1;
      const pop = t > 0.84 ? 1 + (1 - (1 - t) / 0.16) * 0.16 : 1;
      const fontSize = Math.max(11, Math.round(s * 0.31 * ft.scale * pop));

      const px = ox + ft.x * s;
      const py = oy + ft.y * s;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `800 ${fontSize}px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      ctx.lineWidth = Math.max(2.5, fontSize * 0.22);
      ctx.lineJoin = 'round';
      ctx.strokeStyle = rgba(PALETTE.shadow, 0.9);
      ctx.strokeText(ft.text, px, py);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, px, py);
      ctx.restore();
    }

    ctx.restore();
  }
}
