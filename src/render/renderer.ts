import {
  getStructureStats,
  LANDMARK_DEFS,
  MOONBLOOM_SLOW_RADIUS,
  STRUCTURE_DEFS,
  TOASTY_SPARK_SPLASH_RADIUS,
  WAYSTONE_RANGE_BONUS,
  WAYSTONE_RANGE_RADIUS,
} from '../game/config.ts';
import {
  canBuildAt,
  getOnboardingMeta,
  getPreviewLanePaths,
  getUpcomingWavePreview,
  getWarmthTier,
  isCabinTile,
} from '../game/simulation.ts';
import {
  CABIN_BOUNDS,
  CAT_HOME,
  COLS,
  FOREST_GATES,
  GameEvent,
  GameState,
  Monster,
  ROWS,
  StructureInstance,
  StructureType,
} from '../game/types.ts';
import { Camera2D, isCompactLandscape, isCompactLayout } from './camera.ts';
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
  drawHeart,
  drawLandmark,
  drawMonster,
  drawMonsterHpBar,
  drawMonsterNightGlint,
  drawObstacle,
  drawOnboardingPointer,
  drawProjectile,
  drawRecommendedBuildTile,
  drawStructure,
  drawTileAnimatedOverlay,
  drawWaveLanePreviews,
  getCabinChimneyWorldPos,
  roundedRectPath,
  TrailPoint,
} from './sprites.ts';
import { TerrainCache } from './terrainCache.ts';

export interface RenderOverlayState {
  mode: 'tend' | 'build';
  selectedBuild: StructureType;
  inspectedTile: { col: number; row: number } | null;
  hoveredTile: { col: number; row: number } | null;
  showWavePreviewLanes: boolean;
  qualityTier: 'desktop-rich' | 'mobile-crisp';
}

export interface ThreatIndicatorHit {
  worldX: number;
  worldY: number;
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

interface TilePopAnim {
  age: number;
  duration: number;
  amp: number;
}

interface EmberArc {
  startX: number;
  startY: number;
  ctrlX: number;
  ctrlY: number;
  endX: number;
  endY: number;
  age: number;
  duration: number;
  color: string;
}

interface EdgeIndicator {
  sx: number;
  sy: number;
  angle: number;
  worldX: number;
  worldY: number;
  count: number;
  icon: string;
  isBoss: boolean;
  isGate: boolean;
  urgent: boolean;
  minDistCabin: number;
}

interface SortableDrawItem {
  sortY: number;
  draw: () => void;
}

const MAX_RINGS = 36;
const MAX_FLOATING_TEXT = 32;
const MAX_TRAIL_POINTS = 7;
const MAX_EMBER_ARCS = 24;
const MAX_BUFFER_AXIS = 4096;
const MAX_BUFFER_PIXELS = 8_500_000;
const ULTRAWIDE_SAFE_WIDTH = 1920;

function sanitizeFloatingText(raw: string): string {
  // Replace legacy "+10E" / "10E" ember suffixes with consistent ✨ icon
  return raw.replace(/(\+?\d+)E\b/g, '$1✨');
}

export class GameRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly camera: Camera2D;
  private readonly terrainCache: TerrainCache;
  private readonly lightLayer: LightLayer;

  private cssWidth = 1280;
  private cssHeight = 800;
  private dpr = 1;
  private dprX = 1;
  private dprY = 1;
  private qualityTier: 'desktop-rich' | 'mobile-crisp' = 'desktop-rich';

  private particles: Particle[] = [];
  private rings: ShockwaveRing[] = [];
  private floatingTexts: FloatingText[] = [];
  private leaves: AutumnLeaf[] = [];
  private fireflies: Firefly[] = [];
  private emberArcs: EmberArc[] = [];
  private edgeIndicators: EdgeIndicator[] = [];

  private tilePops = new Map<string, TilePopAnim>();
  private projectileTrails = new Map<number, TrailPoint[]>();
  private activeCannons = new Map<number, { x: number; y: number; splashRadius: number }>();
  private activeEmpoweredSparks = new Map<number, { x: number; y: number; splashRadius: number }>();

  private smokeTimer = 0;
  private leafTimer = 0;
  private fireflyTimer = 0;
  private zoomiesTrailTimer = 0;
  private lastCatX: number = CAT_HOME.x;
  private lastCatY: number = CAT_HOME.y;

  private shakeTime = 0;
  private shakeDuration = 0;
  private shakeIntensity = 0;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.camera = new Camera2D();
    this.terrainCache = new TerrainCache();
    this.lightLayer = new LightLayer();

    const rect = canvas.getBoundingClientRect();
    const initialW = rect.width > 0 ? rect.width : canvas.width || 1280;
    const initialH = rect.height > 0 ? rect.height : canvas.height || 800;
    const initialDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    this.resize(initialW, initialH, initialDpr, isCompactLayout(initialW, initialH));
  }

  resize(cssWidth: number, cssHeight: number, dpr: number, isMobile?: boolean): void {
    if (this.disposed) return;

    this.cssWidth = Math.max(1, cssWidth);
    this.cssHeight = Math.max(1, cssHeight);
    const compact = isMobile ?? isCompactLayout(this.cssWidth, this.cssHeight);
    const isCoarsePointer =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches;
    const baseMaxDpr = compact || isCoarsePointer ? 2.25 : 2.5;

    // Cap backing buffer axis <= 4096 & total pixels <= 8.5M so 32:9 (5120x1440)
    // and 4K OLED TV (3840x2160 @ DPR 2) stay locked 120Hz with 1:1 square tiles.
    const axisCap = Math.min(MAX_BUFFER_AXIS / this.cssWidth, MAX_BUFFER_AXIS / this.cssHeight);
    const pixelCap = Math.sqrt(MAX_BUFFER_PIXELS / Math.max(1, this.cssWidth * this.cssHeight));
    const effDpr = Math.max(0.5, Math.min(clamp(dpr || 1, 1, baseMaxDpr), axisCap, pixelCap));

    const pixelW = Math.max(1, Math.round(this.cssWidth * effDpr));
    const pixelH = Math.max(1, Math.round(this.cssHeight * effDpr));
    if (this.canvas.width !== pixelW || this.canvas.height !== pixelH) {
      this.canvas.width = pixelW;
      this.canvas.height = pixelH;
    }

    this.dprX = pixelW / this.cssWidth;
    this.dprY = pixelH / this.cssHeight;
    this.dpr = (this.dprX + this.dprY) * 0.5;

    this.camera.resize(this.cssWidth, this.cssHeight, compact);
    this.lightLayer.resize(this.cssWidth, this.cssHeight, this.dpr, this.qualityTier);
  }

  getCamera(): Camera2D {
    return this.camera;
  }

  invalidateTerrain(): void {
    this.terrainCache.invalidate();
  }

  worldToScreen(wx: number, wy: number): { x: number; y: number } {
    return this.camera.worldToScreen(wx, wy);
  }

  screenToWorld(
    offsetX: number,
    offsetY: number,
  ): { x: number; y: number; col: number; row: number } | null {
    return this.camera.screenToWorld(offsetX, offsetY);
  }

  hitTestEdgeIndicator(offsetX: number, offsetY: number): ThreatIndicatorHit | null {
    for (const ind of this.edgeIndicators) {
      if (Math.hypot(offsetX - ind.sx, offsetY - ind.sy) <= 28) {
        return { worldX: ind.worldX, worldY: ind.worldY };
      }
    }
    return null;
  }

  consumeEvents(events: readonly GameEvent[]): void {
    if (this.disposed || events.length === 0) return;

    for (const ev of events) {
      const wx = ev.x ?? CABIN_BOUNDS.centerX;
      const wy = ev.y ?? CABIN_BOUNDS.centerY;
      const col = ev.color ?? PALETTE.hearthGold;
      const tileCol = Math.floor(wx);
      const tileRow = Math.floor(wy);

      switch (ev.kind) {
        case 'chop':
          this.triggerTilePop(tileCol, tileRow, 0.2, 0.2);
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
          this.triggerTilePop(tileCol, tileRow, 0.18, 0.2);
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
          this.triggerTilePop(tileCol, tileRow, 0.18, 0.2);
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
          this.triggerTilePop(tileCol, tileRow, 0.24, 0.22);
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
          this.triggerTilePop(tileCol, tileRow, 0.2, 0.18);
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
          this.triggerTilePop(tileCol, tileRow, 0.24, 0.26);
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
          this.spawnEmberArc(wx, wy, PALETTE.hearthGold);
          if (ev.text) this.spawnFloatingText(wx, wy - 0.32, ev.text, col, 1.12);
          break;

        case 'build':
          this.triggerTilePop(tileCol, tileRow, 0.24, 0.26);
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
          this.triggerTilePop(tileCol, tileRow, 0.26, 0.28);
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

        case 'landmark_restore':
          this.triggerTilePop(tileCol, tileRow, 0.3, 0.3);
          this.spawnBurst(wx, wy - 0.15, 26, {
            speedMin: 0.9,
            speedMax: 2.9,
            gravity: -0.7,
            size: 0.105,
            colors: [PALETTE.spectralMint, PALETTE.hearthGold, PALETTE.moonLavender, PALETTE.hearthCore],
            life: 0.92,
            shape: 'star',
            bright: true,
          });
          this.spawnRing(wx, wy, 0.25, 2.2, PALETTE.spectralMint, 0.62, 0.085, false);
          this.spawnRing(wx, wy, 0.15, 1.55, PALETTE.hearthGold, 0.48, 0.06, true);
          if (ev.text) this.spawnFloatingText(wx, wy - 0.55, ev.text, col, 1.18);
          break;

        case 'landmark_use':
          this.triggerTilePop(tileCol, tileRow, 0.24, 0.24);
          this.spawnBurst(wx, wy - 0.1, 16, {
            speedMin: 0.7,
            speedMax: 2.2,
            gravity: -0.9,
            size: 0.09,
            colors: [PALETTE.moonBlue, PALETTE.moonLavender, PALETTE.hearthGold, PALETTE.hearthCore],
            life: 0.75,
            shape: 'star',
            bright: true,
          });
          this.spawnRing(wx, wy, 0.2, 1.4, PALETTE.moonBlue, 0.48, 0.065, false);
          this.spawnEmberArc(wx, wy, PALETTE.moonBlue);
          if (ev.text) this.spawnFloatingText(wx, wy - 0.45, ev.text, col, 1.1);
          break;

        case 'onboarding_step':
          this.spawnBurst(wx, wy - 0.2, 12, {
            speedMin: 0.6,
            speedMax: 1.9,
            gravity: -0.8,
            size: 0.085,
            colors: [PALETTE.hearthCore, PALETTE.hearthGold, PALETTE.spectralMint],
            life: 0.65,
            shape: 'star',
            bright: true,
          });
          this.spawnRing(wx, wy, 0.2, 1.15, PALETTE.hearthGold, 0.42, 0.06, false);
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
          const rad = ev.value ?? 2.4;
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
          const rad = ev.value ?? 2.5;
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
          this.spawnEmberArc(wx, wy, PALETTE.hearthGold);
          if (ev.text) this.spawnFloatingText(wx, wy - 0.25, ev.text, PALETTE.hearthGold, 0.96);
          break;

        case 'night_start':
          this.spawnRing(
            CABIN_BOUNDS.centerX,
            CABIN_BOUNDS.centerY,
            0.7,
            4.8,
            '#9b8aff',
            0.85,
            0.085,
            true,
          );
          break;

        case 'dawn':
          this.spawnBurst(CABIN_BOUNDS.centerX, CABIN_BOUNDS.centerY, 24, {
            speedMin: 1.0,
            speedMax: 3.4,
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
            isStag ? 2.6 : 1.05,
            isStag ? PALETTE.moonLavender : PALETTE.spectralMint,
            isStag ? 0.72 : 0.45,
            isStag ? 0.1 : 0.06,
            true,
          );
          this.spawnBurst(wx, wy, isStag ? 24 : 10, {
            speedMin: 0.8,
            speedMax: isStag ? 3.2 : 2.0,
            gravity: -0.4,
            size: 0.09,
            colors: [PALETTE.moonLavender, PALETTE.spectralMint, PALETTE.white],
            life: isStag ? 0.85 : 0.52,
            shape: 'star',
            bright: true,
          });
          if (isStag && ev.text) {
            this.spawnFloatingText(wx, Math.max(1.8, wy + 1.2), ev.text, PALETTE.moonLavender, 1.18);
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

    if (overlay.qualityTier !== this.qualityTier) {
      this.qualityTier = overlay.qualityTier;
      this.lightLayer.resize(this.cssWidth, this.cssHeight, this.dpr, this.qualityTier);
    }

    this.camera.update(dt);
    this.updateDynamicEffects(state, mood, dt);

    const ctx = this.ctx;
    const vp = this.camera.getViewport();
    const s = vp.zoom;
    const { originX, originY } = this.camera.getOrigin();

    // Subtle damped screen shake (visual only — screenToWorld remains exact)
    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeTime > 0 && this.shakeDuration > 0) {
      const ratio = this.shakeTime / this.shakeDuration;
      const amp = this.shakeIntensity * s * ratio * ratio;
      shakeX = Math.sin(timeSec * 58) * amp;
      shakeY = Math.cos(timeSec * 67) * amp * 0.85;
    }

    const ox = originX + shakeX;
    const oy = originY + shakeY;

    // Frustum culling bounds with 2-tile canopy margin
    const cMin = clamp(vp.minCol - 2, 0, COLS - 1);
    const cMax = clamp(vp.maxCol + 2, 0, COLS - 1);
    const rMin = clamp(vp.minRow - 2, 0, ROWS - 1);
    const rMax = clamp(vp.maxRow + 2, 0, ROWS - 1);
    const isRich = this.qualityTier === 'desktop-rich';

    ctx.save();
    ctx.setTransform(this.dprX, 0, 0, this.dprY, 0, 0);

    // -------------------------------------------------------------------------
    // PASS 0: Cozy Twilight Backdrop
    // -------------------------------------------------------------------------
    this.drawBackdrop(ctx, mood, ox, oy, s, timeSec);

    // -------------------------------------------------------------------------
    // PASS 1: Cached Offscreen Static Terrain + Frustum-Culled Live Shimmer
    // -------------------------------------------------------------------------
    this.terrainCache.ensureBuilt(state, mood, this.qualityTier, this.camera.getDefaultZoom());
    this.terrainCache.drawTo(ctx, ox, oy, s, this.cssWidth, this.cssHeight);

    for (let row = rMin; row <= rMax; row++) {
      const rowTiles = state.tiles[row];
      if (!rowTiles) continue;
      for (let col = cMin; col <= cMax; col++) {
        const tile = rowTiles[col];
        if (!tile) continue;
        drawTileAnimatedOverlay(ctx, tile, ox + col * s, oy + row * s, s, timeSec, mood, isRich);
      }
    }

    // Subtle ground shockwaves under entities
    this.drawShockwaves(ctx, ox, oy, s, false);

    // -------------------------------------------------------------------------
    // PASS 1.5: Glowing Wave-Lane Telegraph Motes (Thronefall-style preview)
    // -------------------------------------------------------------------------
    const onboardingMeta = getOnboardingMeta(state);
    if (state.phase === 'day') {
      const wantLanes =
        overlay.showWavePreviewLanes ||
        Boolean(onboardingMeta?.showNorthLaneHint) ||
        overlay.mode === 'build' ||
        mood.gateWarning > 0.18;

      if (wantLanes) {
        const lanes = getPreviewLanePaths(state);
        const laneAlpha =
          overlay.showWavePreviewLanes || onboardingMeta?.showNorthLaneHint
            ? 0.92
            : overlay.mode === 'build'
              ? 0.62
              : clamp(mood.gateWarning * 0.78, 0.2, 0.78);
        drawWaveLanePreviews(ctx, lanes, ox, oy, s, timeSec, laneAlpha);
      }
    }

    // -------------------------------------------------------------------------
    // PASS 2: Frustum-Culled Y-Sorted World Entities
    // -------------------------------------------------------------------------
    const drawList: SortableDrawItem[] = [];

    // Cabin centerpiece (frustum-culled against CABIN_BOUNDS ± 1 tile)
    if (
      CABIN_BOUNDS.maxCol >= cMin - 1 &&
      CABIN_BOUNDS.minCol <= cMax + 1 &&
      CABIN_BOUNDS.maxRow >= rMin - 1 &&
      CABIN_BOUNDS.minRow <= rMax + 1
    ) {
      drawList.push({
        sortY: CABIN_BOUNDS.maxRow - 0.28,
        draw: () => drawCabin(ctx, state, ox, oy, s, timeSec),
      });
    }

    // Bramble the Black Cat
    if (
      state.cat.x >= cMin - 1 &&
      state.cat.x <= cMax + 2 &&
      state.cat.y >= rMin - 1 &&
      state.cat.y <= rMax + 2
    ) {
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
    }

    // Tiles inside frustum: forest pines, gates, obstacles, crops, landmarks, structures
    for (let row = rMin; row <= rMax; row++) {
      const rowTiles = state.tiles[row];
      if (!rowTiles) continue;
      for (let col = cMin; col <= cMax; col++) {
        const tile = rowTiles[col];
        if (!tile) continue;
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
          const pop = this.getTilePopScale(col, row);
          drawList.push({
            sortY: row + 0.62,
            draw: () =>
              this.withTilePop(ctx, tx, ty, s, pop, () =>
                drawObstacle(ctx, obs, tx, ty, s, col, row, timeSec),
              ),
          });
        }

        if (tile.crop) {
          const crop = tile.crop;
          const pop = this.getTilePopScale(col, row);
          drawList.push({
            sortY: row + 0.58,
            draw: () =>
              this.withTilePop(ctx, tx, ty, s, pop, () =>
                drawCrop(ctx, crop, tx, ty, s, col, row, timeSec, mood),
              ),
          });
        }

        if (tile.landmark) {
          const landmark = tile.landmark;
          const pop = this.getTilePopScale(col, row);
          drawList.push({
            sortY: row + 0.68,
            draw: () =>
              this.withTilePop(ctx, tx, ty, s, pop, () =>
                drawLandmark(ctx, landmark, tx, ty, s, col, row, timeSec, mood, state.phase),
              ),
          });
        }

        if (tile.structure) {
          const structure = tile.structure;
          const fenceMask = structure.type === 'fence' ? this.computeFenceMask(state, col, row) : 0;
          const pop = this.getTilePopScale(col, row);
          drawList.push({
            sortY: row + 0.64,
            draw: () =>
              this.withTilePop(ctx, tx, ty, s, pop, () =>
                drawStructure(ctx, structure, tx, ty, s, timeSec, fenceMask, false),
              ),
          });
        }
      }
    }

    // Frustum-culled Ember Drops
    for (const drop of state.drops) {
      if (drop.x < cMin - 1 || drop.x > cMax + 2 || drop.y < rMin - 1 || drop.y > rMax + 2) {
        continue;
      }
      drawList.push({
        sortY: drop.y + 0.1,
        draw: () => drawEmberDrop(ctx, drop, ox, oy, s, timeSec),
      });
    }

    // Frustum-culled Ground & Flying Monsters
    const flyingMonsters: Monster[] = [];
    for (const m of state.monsters) {
      if (m.hp <= 0) continue;
      if (m.x < cMin - 1.5 || m.x > cMax + 2.5 || m.y < rMin - 1.5 || m.y > rMax + 2.5) {
        continue;
      }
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

    // Non-emissive world particles & drifting autumn leaves
    this.drawParticles(ctx, ox, oy, s, false);
    this.drawAutumnLeaves(ctx, ox, oy, s, timeSec);

    // -------------------------------------------------------------------------
    // PASS 3: Flying Monsters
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
      if (proj.x < cMin - 2 || proj.x > cMax + 3 || proj.y < rMin - 2 || proj.y > rMax + 3) {
        continue;
      }
      const trail = this.projectileTrails.get(proj.id) ?? [];
      drawProjectile(ctx, proj, trail, ox, oy, s, timeSec);
    }

    // -------------------------------------------------------------------------
    // PASS 5: Camera-Transformed, Frustum-Culled Lighting & Window Spills
    // -------------------------------------------------------------------------
    this.lightLayer.render(
      ctx,
      state,
      {
        cssWidth: this.cssWidth,
        cssHeight: this.cssHeight,
        originX,
        originY,
        zoom: s,
        shakeX,
        shakeY,
        qualityTier: this.qualityTier,
      },
      mood,
      timeSec,
    );

    // -------------------------------------------------------------------------
    // PASS 5.5: Desktop-Rich Drifting Forest Mist Ribbons
    // -------------------------------------------------------------------------
    if (isRich && (mood.duskFactor > 0.16 || mood.nightFactor > 0)) {
      this.drawForestMistRibbons(ctx, ox, oy, s, timeSec, mood);
    }

    // -------------------------------------------------------------------------
    // PASS 6: Post-Lighting Luminous Atmosphere, Overlays, Pointers & Edge Chevrons
    // -------------------------------------------------------------------------
    if (mood.nightFactor > 0.45 || mood.gateWarning > 0.04) {
      for (let row = rMin; row <= rMax; row++) {
        const rowTiles = state.tiles[row];
        if (!rowTiles) continue;
        for (let col = cMin; col <= cMax; col++) {
          const tile = rowTiles[col];
          if (!tile) continue;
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
      if (m.x < cMin - 1 || m.x > cMax + 2 || m.y < rMin - 1 || m.y > rMax + 2) continue;
      drawMonsterNightGlint(ctx, m, ox, oy, s, mood.nightFactor);
    }

    // Fireflies, bright shockwaves, magnetic ember arcs, bright particles
    this.drawFireflies(ctx, ox, oy, s, timeSec);
    this.drawShockwaves(ctx, ox, oy, s, true);
    this.drawEmberArcs(ctx, ox, oy, s);
    this.drawParticles(ctx, ox, oy, s, true);

    // Interactive overlays (Build highlights, ghost, ranges, inspected brackets)
    this.drawInteractiveOverlays(ctx, state, overlay, ox, oy, s, cMin, cMax, rMin, rMax, timeSec);

    // Diegetic Onboarding World Pointer & Recommended Build Tiles
    this.drawOnboardingWorldHints(ctx, state, onboardingMeta, ox, oy, s, timeSec);

    // Crisp HP bars
    drawCabinHpBar(ctx, state, ox, oy, s);
    for (let row = Math.max(1, rMin); row <= Math.min(ROWS - 2, rMax); row++) {
      for (let col = Math.max(1, cMin); col <= Math.min(COLS - 2, cMax); col++) {
        const structure = state.tiles[row]?.[col]?.structure;
        if (structure && structure.type === 'fence' && structure.hp < structure.maxHp) {
          drawFenceHpBar(ctx, structure, ox + col * s, oy + row * s, s);
        }
      }
    }
    for (const m of state.monsters) {
      if (m.hp <= 0) continue;
      if (m.x < cMin - 1 || m.x > cMax + 2 || m.y < rMin - 1 || m.y > rMax + 2) continue;
      drawMonsterHpBar(ctx, m, ox, oy, s);
    }

    // Crisp floating feedback text (+4🪵, +10✨, 2x!, damage numbers)
    this.drawFloatingTexts(ctx, ox, oy, s);

    // Clickable Off-Screen Threat & Active-Gate Edge Chevrons (screen-space)
    this.updateAndDrawEdgeIndicators(ctx, state, overlay, mood, timeSec);

    ctx.restore();
  }

  dispose(): void {
    this.disposed = true;
    this.particles = [];
    this.rings = [];
    this.floatingTexts = [];
    this.leaves = [];
    this.fireflies = [];
    this.emberArcs = [];
    this.edgeIndicators = [];
    this.tilePops.clear();
    this.projectileTrails.clear();
    this.activeCannons.clear();
    this.activeEmpoweredSparks.clear();
    this.terrainCache.dispose();
    this.lightLayer.dispose();
  }

  // ===========================================================================
  // INTERNAL UPDATES
  // ===========================================================================

  private getParticleCap(): number {
    return this.qualityTier === 'desktop-rich' ? 500 : 220;
  }

  private getFireflyCap(): number {
    return this.qualityTier === 'desktop-rich' ? 48 : 20;
  }

  private getLeafCap(): number {
    return this.qualityTier === 'desktop-rich' ? 32 : 14;
  }

  private triggerTilePop(col: number, row: number, amp = 0.22, duration = 0.22): void {
    if (col < 0 || col >= COLS || row < 0 || row >= ROWS) return;
    this.tilePops.set(`${col},${row}`, { age: 0, duration, amp });
  }

  private getTilePopScale(col: number, row: number): { sx: number; sy: number } | null {
    const pop = this.tilePops.get(`${col},${row}`);
    if (!pop) return null;
    const t = clamp(pop.age / pop.duration, 0, 1);
    const wave = Math.sin(t * Math.PI * 2.5) * Math.exp(-t * 4.2) * pop.amp;
    return {
      sx: 1 + wave,
      sy: 1 - wave * 0.85,
    };
  }

  private withTilePop(
    ctx: CanvasRenderingContext2D,
    tx: number,
    ty: number,
    s: number,
    pop: { sx: number; sy: number } | null,
    drawFn: () => void,
  ): void {
    if (!pop) {
      drawFn();
      return;
    }
    const cx = tx + s * 0.5;
    const anchorY = ty + s * 0.82;
    ctx.save();
    ctx.translate(cx, anchorY);
    ctx.scale(pop.sx, pop.sy);
    ctx.translate(-cx, -anchorY);
    drawFn();
    ctx.restore();
  }

  private updateDynamicEffects(state: GameState, mood: TimeMood, dt: number): void {
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
    }

    // 0. Step elastic tile pop springs
    for (const [key, pop] of this.tilePops) {
      pop.age += dt;
      if (pop.age >= pop.duration) {
        this.tilePops.delete(key);
      }
    }

    // 1. Track projectile trails, Jack-o'-Cannon blasts & Toasty Empowered Spark splashes!
    const currentIds = new Set<number>();
    const nextCannons = new Map<number, { x: number; y: number; splashRadius: number }>();
    const nextEmpSparks = new Map<number, { x: number; y: number; splashRadius: number }>();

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
      } else if (p.kind === 'spark' && p.splashRadius > 0) {
        nextEmpSparks.set(p.id, { x: p.x, y: p.y, splashRadius: p.splashRadius });
      }
    }

    if (state.phase === 'night') {
      for (const [id, info] of this.activeCannons) {
        if (!currentIds.has(id)) {
          this.spawnCannonExplosion(info.x, info.y, info.splashRadius || 1.2);
        }
      }
      for (const [id, info] of this.activeEmpoweredSparks) {
        if (!currentIds.has(id)) {
          this.spawnEmpoweredSparkSplash(info.x, info.y, info.splashRadius || TOASTY_SPARK_SPLASH_RADIUS);
        }
      }
    }
    this.activeCannons = nextCannons;
    this.activeEmpoweredSparks = nextEmpSparks;

    for (const id of this.projectileTrails.keys()) {
      if (!currentIds.has(id)) {
        this.projectileTrails.delete(id);
      }
    }

    // 2. Bramble Zoomies golden trail during Night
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

    // 3. Curling Cabin Chimney Smoke Puffs + rising hearth embers when Toasty
    const warmthTier = getWarmthTier(state.cabin.warmth);
    const smokeInterval = warmthTier === 'toasty' ? 0.32 : warmthTier === 'cozy' ? 0.5 : 0.92;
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

      if (warmthTier === 'toasty' && this.qualityTier === 'desktop-rich' && Math.random() < 0.45) {
        this.pushParticle({
          x: chim.x + (Math.random() - 0.5) * 0.1,
          y: chim.y - 0.06,
          vx: 0.18 + (Math.random() - 0.5) * 0.2,
          vy: -0.75 - Math.random() * 0.35,
          gravity: -0.08,
          size: 0.045,
          color: Math.random() > 0.4 ? PALETTE.hearthGold : PALETTE.pumpkinBright,
          alpha: 0.9,
          life: 1.1 + Math.random() * 0.4,
          maxLife: 1.5,
          shape: 'dot',
          rot: 0,
          vRot: 0,
          bright: true,
        });
      }
    }

    // 4. Drifting Autumn Leaves during Day & early Dusk (spanning the 19x15 valley)
    const leafCap = this.getLeafCap();
    if (mood.nightFactor < 0.45) {
      this.leafTimer -= dt;
      if (this.leafTimer <= 0 && this.leaves.length < leafCap) {
        this.leafTimer = this.qualityTier === 'desktop-rich' ? 0.32 + Math.random() * 0.45 : 0.6 + Math.random() * 0.7;
        const leafColors = [PALETTE.autumnOrange, PALETTE.autumnGold, PALETTE.autumnRed];
        const maxLife = 5.5 + Math.random() * 3.5;
        this.leaves.push({
          x: Math.random() * COLS,
          y: -0.4 + Math.random() * (ROWS * 0.45),
          vx: 0.3 + Math.random() * 0.34,
          vy: 0.44 + Math.random() * 0.28,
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
    const fireflyCap = this.getFireflyCap();
    if (mood.duskFactor > 0.2 || mood.nightFactor > 0) {
      this.fireflyTimer -= dt;
      const targetCount = Math.round(lerp(10, fireflyCap, Math.max(mood.duskFactor, mood.nightFactor)));
      if (this.fireflyTimer <= 0 && this.fireflies.length < targetCount) {
        this.fireflyTimer = this.qualityTier === 'desktop-rich' ? 0.16 + Math.random() * 0.22 : 0.3 + Math.random() * 0.35;
        const maxLife = 3.5 + Math.random() * 3.2;
        const color =
          mood.nightModifier === 'blood_moon' && Math.random() < 0.35
            ? PALETTE.bloodMoonCrimson
            : Math.random() > 0.28
              ? PALETTE.hearthGold
              : PALETTE.spectralMint;
        this.fireflies.push({
          x: 0.7 + Math.random() * (COLS - 1.4),
          y: 0.7 + Math.random() * (ROWS - 1.4),
          vx: (Math.random() - 0.5) * 0.48,
          vy: (Math.random() - 0.5) * 0.48,
          phase: Math.random() * Math.PI * 2,
          color,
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

    // 8. Step Magnetic Ember Collect Arcs
    for (let i = this.emberArcs.length - 1; i >= 0; i--) {
      const arc = this.emberArcs[i];
      arc.age += dt;
      if (arc.age >= arc.duration) {
        this.emberArcs.splice(i, 1);
      }
    }

    // 9. Step Floating Text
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

    // 10. Step Autumn Leaves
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

    // 11. Step Fireflies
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
    const cap = this.getParticleCap();
    while (this.particles.length >= cap) {
      this.particles.shift();
    }
    this.particles.push(p);
  }

  private spawnEmberArc(startX: number, startY: number, color: string): void {
    if (this.emberArcs.length >= MAX_EMBER_ARCS) {
      this.emberArcs.shift();
    }
    const endX = CABIN_BOUNDS.centerX;
    const endY = CABIN_BOUNDS.centerY - 0.3;
    const midX = (startX + endX) * 0.5 + (Math.random() - 0.5) * 1.4;
    const midY = Math.min(startY, endY) - 1.2 - Math.random() * 0.8;
    this.emberArcs.push({
      startX,
      startY,
      ctrlX: midX,
      ctrlY: midY,
      endX,
      endY,
      age: 0,
      duration: 0.44 + Math.random() * 0.14,
      color,
    });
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
      text: sanitizeFloatingText(text),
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

  private spawnEmpoweredSparkSplash(x: number, y: number, splashRadius: number): void {
    this.spawnRing(x, y, 0.14, splashRadius, PALETTE.hearthGold, 0.34, 0.085, false);
    this.spawnRing(x, y, 0.1, splashRadius * 0.72, PALETTE.hearthCore, 0.28, 0.055, true);
    this.spawnBurst(x, y, 14, {
      speedMin: 0.9,
      speedMax: 2.6,
      gravity: 0.2,
      size: 0.09,
      colors: [PALETTE.hearthCore, PALETTE.hearthGold, PALETTE.pumpkinBright],
      life: 0.42,
      shape: 'star',
      bright: true,
    });
  }

  // ===========================================================================
  // DRAWING HELPERS
  // ===========================================================================

  private getWaystoneRangeMultiplier(state: GameState, col: number, row: number): number {
    const def = LANDMARK_DEFS.waystone;
    const tile = state.tiles[def.row]?.[def.col];
    if (!tile?.landmark?.restored) return 1;
    return Math.hypot(col - def.col, row - def.row) <= WAYSTONE_RANGE_RADIUS
      ? 1 + WAYSTONE_RANGE_BONUS
      : 1;
  }

  private computeFenceMask(state: GameState, col: number, row: number): number {
    let mask = 0;
    if (row > 0 && state.tiles[row - 1]?.[col]?.structure?.type === 'fence') mask |= 1;
    if (col < COLS - 1 && state.tiles[row]?.[col + 1]?.structure?.type === 'fence') mask |= 2;
    if (row < ROWS - 1 && state.tiles[row + 1]?.[col]?.structure?.type === 'fence') mask |= 4;
    if (col > 0 && state.tiles[row]?.[col - 1]?.structure?.type === 'fence') mask |= 8;
    return mask;
  }

  private drawBackdrop(
    ctx: CanvasRenderingContext2D,
    mood: TimeMood,
    ox: number,
    oy: number,
    s: number,
    timeSec: number,
  ): void {
    const grad = ctx.createLinearGradient(0, 0, 0, this.cssHeight);
    grad.addColorStop(0, mood.backdropTop);
    grad.addColorStop(1, mood.backdropBottom);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);

    const boardW = COLS * s;
    const boardH = ROWS * s;
    if (ox > 4 || oy > 4 || ox + boardW < this.cssWidth - 4 || oy + boardH < this.cssHeight - 4) {
      ctx.save();

      // Delicate twinkling twilight/night stars in the outer OLED void wings (never duplicating world tiles)
      const starStrength = clamp(mood.duskFactor * 0.45 + mood.nightFactor * 0.55, 0, 1);
      if (starStrength > 0.12) {
        const starCount = Math.min(72, Math.max(18, Math.floor(this.cssWidth / 44)));
        for (let i = 0; i < starCount; i++) {
          const h1 = ((i * 73 + 19) % 997) / 997;
          const h2 = ((i * 191 + 53) % 991) / 991;
          const sx = h1 * this.cssWidth;
          const sy = h2 * this.cssHeight * 0.72;
          // Skip stars directly behind the single centered valley clearing
          if (sx >= ox - 6 && sx <= ox + boardW + 6 && sy >= oy - 6 && sy <= oy + boardH + 6) {
            continue;
          }
          const twinkle = 0.45 + 0.55 * Math.sin(timeSec * (1.8 + (i % 5) * 0.45) + i * 2.1);
          const starColor = i % 5 === 0 ? PALETTE.hearthGold : PALETTE.wardSilver;
          ctx.fillStyle = rgba(starColor, starStrength * twinkle * 0.55);
          const r = i % 4 === 0 ? 1.6 : 1.1;
          ctx.beginPath();
          ctx.arc(sx, sy, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.fillStyle = rgba(PALETTE.pineShadow, mood.nightFactor > 0.3 ? 0.72 : 0.52);
      const count = Math.ceil(this.cssWidth / 48) + 1;
      for (let i = 0; i < count; i++) {
        const px = i * 48;
        const h = 40 + ((i * 29) % 36);
        ctx.beginPath();
        ctx.moveTo(px - 30, this.cssHeight);
        ctx.lineTo(px, this.cssHeight - h);
        ctx.lineTo(px + 30, this.cssHeight);
        ctx.closePath();
        ctx.fill();
      }

      if (mood.nightFactor > 0.25) {
        // Deep OLED-black outer halo framing the single centered forest clearing
        const outerGrad = ctx.createRadialGradient(
          this.cssWidth * 0.5,
          this.cssHeight * 0.5,
          Math.min(boardW, boardH) * 0.32,
          this.cssWidth * 0.5,
          this.cssHeight * 0.5,
          Math.hypot(this.cssWidth, this.cssHeight) * 0.56,
        );
        outerGrad.addColorStop(0, 'rgba(7, 5, 16, 0)');
        outerGrad.addColorStop(1, rgba('#070510', 0.48 * mood.nightFactor));
        ctx.fillStyle = outerGrad;
        ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);
      }

      roundedRectPath(ctx, ox - 4, oy - 4, boardW + 8, boardH + 8, 12);
      ctx.strokeStyle = rgba(PALETTE.hearthGold, mood.nightFactor > 0.3 ? 0.18 : 0.14);
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawForestMistRibbons(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    s: number,
    timeSec: number,
    mood: TimeMood,
  ): void {
    const strength = clamp(mood.duskFactor * 0.55 + mood.nightFactor * 0.45, 0, 1);
    const baseAlpha = 0.085 * strength;
    if (baseAlpha <= 0.006) return;

    // Slow drifting mist ribbons hugging the deep-woods edges of the 19x15 valley
    const bands = [
      { y: 1.55, speed: 0.24, phase: 0.4, rx: 3.1, ry: 0.95 },
      { y: 2.35, speed: -0.18, phase: 2.1, rx: 2.6, ry: 0.85 },
      { y: ROWS - 2.35, speed: 0.21, phase: 1.2, rx: 3.2, ry: 0.95 },
      { y: ROWS - 1.45, speed: -0.25, phase: 3.7, rx: 2.8, ry: 0.9 },
    ];

    ctx.save();
    for (const band of bands) {
      const sy = oy + band.y * s;
      const ryPx = band.ry * s;
      if (sy + ryPx < 0 || sy - ryPx > this.cssHeight) continue;

      for (let i = 0; i < 4; i++) {
        const span = COLS + 5;
        const rawX = ((i * (span / 4) + timeSec * band.speed + band.phase * 2) % span + span) % span - 2.5;
        const sx = ox + rawX * s;
        const rxPx = band.rx * s;
        if (sx + rxPx < 0 || sx - rxPx > this.cssWidth) continue;

        ctx.save();
        ctx.translate(sx, sy + Math.sin(timeSec * 0.5 + i + band.phase) * s * 0.18);
        ctx.scale(1, band.ry / band.rx);
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rxPx);
        g.addColorStop(0, rgba(mood.mistColor, baseAlpha));
        g.addColorStop(0.55, rgba(mood.mistColor, baseAlpha * 0.45));
        g.addColorStop(1, rgba(mood.mistColor, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, rxPx, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.restore();
  }

  private drawEmberArcs(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    s: number,
  ): void {
    if (this.emberArcs.length === 0) return;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const arc of this.emberArcs) {
      const t = clamp(arc.age / arc.duration, 0, 1);
      const ease = t * t * (3 - 2 * t);
      const inv = 1 - ease;
      const wx = inv * inv * arc.startX + 2 * inv * ease * arc.ctrlX + ease * ease * arc.endX;
      const wy = inv * inv * arc.startY + 2 * inv * ease * arc.ctrlY + ease * ease * arc.endY;

      const tPrev = clamp(ease - 0.12, 0, 1);
      const invP = 1 - tPrev;
      const px0 = invP * invP * arc.startX + 2 * invP * tPrev * arc.ctrlX + tPrev * tPrev * arc.endX;
      const py0 = invP * invP * arc.startY + 2 * invP * tPrev * arc.ctrlY + tPrev * tPrev * arc.endY;

      const sx = ox + wx * s;
      const sy = oy + wy * s;
      const fade = t > 0.85 ? (1 - t) / 0.15 : 1;

      ctx.strokeStyle = rgba(arc.color, 0.55 * fade);
      ctx.lineWidth = Math.max(1.6, s * 0.055);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ox + px0 * s, oy + py0 * s);
      ctx.lineTo(sx, sy);
      ctx.stroke();

      const glowR = s * 0.18;
      const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, glowR);
      g.addColorStop(0, rgba(PALETTE.hearthCore, 0.9 * fade));
      g.addColorStop(0.45, rgba(arc.color, 0.45 * fade));
      g.addColorStop(1, rgba(arc.color, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(sx, sy, glowR, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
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
      const px = ox + p.x * s;
      const py = oy + p.y * s;
      if (px < -32 || px > this.cssWidth + 32 || py < -32 || py > this.cssHeight + 32) continue;

      const t = clamp(p.life / p.maxLife, 0, 1);
      const alpha = p.alpha * (p.shape === 'smoke' ? Math.sin(t * Math.PI) : t);
      if (alpha <= 0.01) continue;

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
      const sx = ox + r.x * s;
      const sy = oy + r.y * s;
      if (sx + rad < 0 || sx - rad > this.cssWidth || sy + rad < 0 || sy - rad > this.cssHeight) {
        continue;
      }

      const alpha = (1 - t) * (brightPass ? 0.72 : 0.32);
      ctx.strokeStyle = rgba(r.color, alpha);
      ctx.lineWidth = Math.max(1.2, r.lineWidth * s * (1 - t * 0.55));
      if (r.dashed) {
        ctx.setLineDash([s * 0.14, s * 0.1]);
      } else {
        ctx.setLineDash([]);
      }
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(2, rad), 0, Math.PI * 2);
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
      const px = ox + lf.x * s;
      const py = oy + lf.y * s;
      if (px < -24 || px > this.cssWidth + 24 || py < -24 || py > this.cssHeight + 24) continue;

      const t = clamp(lf.life / lf.maxLife, 0, 1);
      const fade = Math.min(1, t * 4, (1 - t) * 5);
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
      const px = ox + ff.x * s;
      const py = oy + ff.y * s;
      if (px < -24 || px > this.cssWidth + 24 || py < -24 || py > this.cssHeight + 24) continue;

      const t = clamp(ff.life / ff.maxLife, 0, 1);
      const fade = Math.min(1, t * 4, (1 - t) * 4);
      const pulse = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(timeSec * 4.4 + ff.phase));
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
    cMin: number,
    cMax: number,
    rMin: number,
    rMax: number,
    timeSec: number,
  ): void {
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * 4.2);
    const cabinW = (CABIN_BOUNDS.maxCol - CABIN_BOUNDS.minCol) * s;
    const cabinH = (CABIN_BOUNDS.maxRow - CABIN_BOUNDS.minRow) * s;

    // 1. Build Mode valid tile highlights (frustum-culled!) + hovered ghost & range preview
    if (overlay.mode === 'build') {
      ctx.save();
      const pad = s * 0.06;
      const dashLen = Math.max(3, s * 0.13);
      ctx.setLineDash([dashLen, dashLen * 0.7]);
      ctx.lineWidth = Math.max(1.3, s * 0.038);

      const startR = Math.max(1, rMin);
      const endR = Math.min(ROWS - 2, rMax);
      const startC = Math.max(1, cMin);
      const endC = Math.min(COLS - 2, cMax);

      for (let row = startR; row <= endR; row++) {
        for (let col = startC; col <= endC; col++) {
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

      // Hovered tile placement preview during Build Mode
      if (overlay.hoveredTile) {
        const { col, row } = overlay.hoveredTile;
        const tx = ox + col * s;
        const ty = oy + row * s;
        const cx = tx + s * 0.5;
        const cy = ty + s * 0.5;
        const valid = canBuildAt(state, col, row, overlay.selectedBuild).ok;

        if (valid) {
          const stats = getStructureStats(overlay.selectedBuild, 1);
          const def = STRUCTURE_DEFS[overlay.selectedBuild];
          const rangeMult = this.getWaystoneRangeMultiplier(state, col, row);
          const primaryRange = stats.range > 0 ? stats.range * rangeMult : stats.auraRadius;
          if (primaryRange > 0) {
            this.drawRangeCircle(
              ctx,
              cx,
              cy,
              primaryRange * s,
              def.lightColor !== '#000000' ? def.lightColor : PALETTE.hearthGold,
            );
          }
          if (stats.lightRadius > 0 && stats.range <= 0) {
            this.drawRangeCircle(ctx, cx, cy, stats.lightRadius * s, PALETTE.candleAmber, true);
          }

          const ghost: StructureInstance = {
            id: 0,
            type: overlay.selectedBuild,
            level: 1,
            hp: stats.maxHp,
            maxHp: stats.maxHp,
            cooldown: 0,
            lastAngle: 0,
            pulseTimer: 0,
            targeting: 'closest',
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
      const { col, row } = overlay.hoveredTile;
      const tile = state.tiles[row]?.[col];
      if (tile && isCabinTile(col, row)) {
        this.drawSelectionBracketsRect(
          ctx,
          ox + CABIN_BOUNDS.minCol * s,
          oy + CABIN_BOUNDS.minRow * s,
          cabinW,
          cabinH,
          s,
          PALETTE.hearthCore,
          0.52,
        );
      } else if (tile && tile.kind === 'clearing') {
        const bracketColor = tile.landmark
          ? tile.landmark.restored
            ? PALETTE.spectralMint
            : PALETTE.hearthGold
          : PALETTE.hearthCore;
        this.drawSelectionBrackets(ctx, ox + col * s, oy + row * s, s, bracketColor, 0.56);
      }
    }

    // 2. Inspected Tile Brackets & Range / Landmark Aura Circle
    if (overlay.inspectedTile) {
      const { col, row } = overlay.inspectedTile;
      const tile = state.tiles[row]?.[col];
      if (tile) {
        if (isCabinTile(col, row)) {
          this.drawSelectionBracketsRect(
            ctx,
            ox + CABIN_BOUNDS.minCol * s,
            oy + CABIN_BOUNDS.minRow * s,
            cabinW,
            cabinH,
            s,
            PALETTE.hearthGold,
            0.92,
          );
        } else {
          const tx = ox + col * s;
          const ty = oy + row * s;
          const cx = tx + s * 0.5;
          const cy = ty + s * 0.5;

          if (tile.structure) {
            const stats = getStructureStats(tile.structure.type, tile.structure.level);
            const def = STRUCTURE_DEFS[tile.structure.type];
            const rangeMult = this.getWaystoneRangeMultiplier(state, col, row);
            const primaryRange = stats.range > 0 ? stats.range * rangeMult : stats.auraRadius;
            const accent = def.lightColor !== '#000000' ? def.lightColor : PALETTE.hearthGold;
            if (primaryRange > 0) {
              this.drawRangeCircle(ctx, cx, cy, primaryRange * s, accent);
            }
            if (stats.lightRadius > 0 && tile.structure.type === 'torch') {
              this.drawRangeCircle(ctx, cx, cy, stats.lightRadius * s, PALETTE.candleAmber, true);
            }
          } else if (tile.landmark) {
            const lDef = LANDMARK_DEFS[tile.landmark.type];
            if (tile.landmark.type === 'waystone') {
              this.drawRangeCircle(ctx, cx, cy, WAYSTONE_RANGE_RADIUS * s, PALETTE.spectralMint);
            } else if (tile.landmark.restored && lDef.lightRadius > 0) {
              this.drawRangeCircle(ctx, cx, cy, lDef.lightRadius * s, lDef.lightColor, true);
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

  private drawOnboardingWorldHints(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    meta: ReturnType<typeof getOnboardingMeta>,
    ox: number,
    oy: number,
    s: number,
    timeSec: number,
  ): void {
    if (!meta || meta.step === 'complete') return;

    // Highlight recommended North Trail build spots during Step 5
    if (meta.recommendedBuildCoords.length > 0 && state.phase === 'day') {
      for (const rc of meta.recommendedBuildCoords) {
        const tile = state.tiles[rc.row]?.[rc.col];
        if (tile && !tile.structure && !tile.obstacle && !tile.crop) {
          drawRecommendedBuildTile(ctx, rc.col, rc.row, ox, oy, s, timeSec);
        }
      }
    }

    if (meta.targetCat) {
      drawOnboardingPointer(
        ctx,
        state.cat.x,
        state.cat.y - 0.1,
        ox,
        oy,
        s,
        timeSec,
        PALETTE.catHeartPink,
      );
      return;
    }

    if (meta.targetCoord) {
      drawOnboardingPointer(
        ctx,
        meta.targetCoord.col + 0.5,
        meta.targetCoord.row + 0.5,
        ox,
        oy,
        s,
        timeSec,
        PALETTE.hearthGold,
      );
      return;
    }

    if (meta.step === 'cast_spark' && state.phase === 'night') {
      let nearest: Monster | null = null;
      let bestDist = Infinity;
      for (const m of state.monsters) {
        if (m.hp <= 0) continue;
        const d = Math.hypot(m.x - CABIN_BOUNDS.centerX, m.y - CABIN_BOUNDS.centerY);
        if (d < bestDist) {
          bestDist = d;
          nearest = m;
        }
      }
      if (nearest) {
        drawOnboardingPointer(
          ctx,
          nearest.x,
          nearest.y - 0.14,
          ox,
          oy,
          s,
          timeSec,
          PALETTE.hearthGold,
        );
      }
    }
  }

  private updateAndDrawEdgeIndicators(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    overlay: RenderOverlayState,
    mood: TimeMood,
    timeSec: number,
  ): void {
    this.edgeIndicators = [];

    const compactLand = isCompactLandscape(this.cssWidth, this.cssHeight);
    const ultrawideInsetX =
      this.cssWidth > ULTRAWIDE_SAFE_WIDTH ? (this.cssWidth - ULTRAWIDE_SAFE_WIDTH) * 0.5 : 0;
    const padLeft = Math.round(ultrawideInsetX + (compactLand ? 44 : 36));
    const padRight = Math.round(ultrawideInsetX + (compactLand ? 44 : 36));
    const padTop = compactLand ? 58 : 82;
    const padBottom = compactLand ? 74 : 114;
    const minX = padLeft;
    const maxX = Math.max(minX + 10, this.cssWidth - padRight);
    const minY = padTop;
    const maxY = Math.max(minY + 10, this.cssHeight - padBottom);
    const centerX = this.cssWidth * 0.5;
    const centerY = this.cssHeight * 0.5;

    const projectToEdge = (wx: number, wy: number): { sx: number; sy: number; angle: number } | null => {
      const sp = this.camera.worldToScreen(wx, wy);
      const margin = 16;
      if (
        sp.x >= margin &&
        sp.x <= this.cssWidth - margin &&
        sp.y >= margin &&
        sp.y <= this.cssHeight - margin
      ) {
        return null; // Already visible on screen
      }

      const dx = sp.x - centerX;
      const dy = sp.y - centerY;
      const angle = Math.atan2(dy, dx);

      const tx = dx > 1e-4 ? (maxX - centerX) / dx : dx < -1e-4 ? (minX - centerX) / dx : Infinity;
      const ty = dy > 1e-4 ? (maxY - centerY) / dy : dy < -1e-4 ? (minY - centerY) / dy : Infinity;
      const t = Math.min(tx, ty);

      return {
        sx: clamp(centerX + dx * t, minX, maxX),
        sy: clamp(centerY + dy * t, minY, maxY),
        angle,
      };
    };

    if (state.phase === 'night') {
      for (const m of state.monsters) {
        if (m.hp <= 0) continue;
        const proj = projectToEdge(m.x, m.y);
        if (!proj) continue;

        const distCabin = Math.hypot(m.x - CABIN_BOUNDS.centerX, m.y - CABIN_BOUNDS.centerY);
        const isBoss = m.type === 'stag_boss';
        const icon =
          m.type === 'stag_boss'
            ? '🦌'
            : m.type === 'bat'
              ? '🦇'
              : m.type === 'wisp'
                ? '👻'
                : m.type === 'mimic'
                  ? '🎃'
                  : m.type === 'hound'
                    ? '🐺'
                    : '👺';

        // Cluster nearby edge indicators (except bosses which always show prominently)
        const existing = !isBoss
          ? this.edgeIndicators.find(
              (ind) => !ind.isBoss && Math.hypot(ind.sx - proj.sx, ind.sy - proj.sy) < 52,
            )
          : undefined;

        if (existing) {
          existing.count += 1;
          if (distCabin < existing.minDistCabin) {
            existing.minDistCabin = distCabin;
            existing.worldX = m.x;
            existing.worldY = m.y;
            existing.urgent = distCabin < 4.8;
          }
        } else {
          this.edgeIndicators.push({
            sx: proj.sx,
            sy: proj.sy,
            angle: proj.angle,
            worldX: m.x,
            worldY: m.y,
            count: 1,
            icon,
            isBoss,
            isGate: false,
            urgent: isBoss || distCabin < 4.8,
            minDistCabin: distCabin,
          });
        }
      }
    } else if (
      state.phase === 'day' &&
      (overlay.showWavePreviewLanes || mood.gateWarning > 0.25)
    ) {
      const preview = getUpcomingWavePreview(state);
      for (const gateInfo of preview.gates) {
        const gate = FOREST_GATES[gateInfo.gateIndex];
        if (!gate) continue;
        const wx = gate.col + 0.5;
        const wy = gate.row + 0.5;
        const proj = projectToEdge(wx, wy);
        if (!proj) continue;

        this.edgeIndicators.push({
          sx: proj.sx,
          sy: proj.sy,
          angle: proj.angle,
          worldX: wx,
          worldY: wy,
          count: gateInfo.total,
          icon: gateInfo.hasBoss ? '🦌' : '⚔',
          isBoss: gateInfo.hasBoss,
          isGate: true,
          urgent: gateInfo.hasBoss,
          minDistCabin: 8,
        });
      }
    }

    if (this.edgeIndicators.length === 0) return;

    const pulse = 0.5 + 0.5 * Math.sin(timeSec * 6.5);
    ctx.save();
    for (const ind of this.edgeIndicators) {
      const borderColor = ind.isBoss
        ? PALETTE.moonLavender
        : ind.urgent
          ? PALETTE.emberRed
          : PALETTE.hearthGold;
      const bgColor = ind.isBoss
        ? 'rgba(42, 20, 66, 0.92)'
        : ind.urgent
          ? 'rgba(66, 18, 28, 0.92)'
          : 'rgba(28, 21, 45, 0.9)';

      const pillW = ind.isBoss ? 58 : ind.count > 1 ? 52 : 40;
      const pillH = 28;
      const scale = ind.urgent ? 1 + pulse * 0.06 : 1;

      ctx.save();
      ctx.translate(ind.sx, ind.sy);
      ctx.scale(scale, scale);

      // Outward directional chevron tip
      ctx.save();
      ctx.rotate(ind.angle);
      const tipDist = pillW * 0.46 + 9;
      ctx.beginPath();
      ctx.moveTo(tipDist, 0);
      ctx.lineTo(tipDist - 9, -6);
      ctx.lineTo(tipDist - 9, 6);
      ctx.closePath();
      ctx.fillStyle = borderColor;
      ctx.fill();
      ctx.restore();

      // Badge body
      roundedRectPath(ctx, -pillW * 0.5, -pillH * 0.5, pillW, pillH, 14);
      ctx.fillStyle = bgColor;
      ctx.fill();
      ctx.strokeStyle = rgba(borderColor, 0.72 + pulse * 0.28);
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Crisp icon + count text
      ctx.fillStyle = PALETTE.white;
      ctx.font = '800 12px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label = ind.isBoss
        ? '🦌!'
        : ind.count > 1
          ? `${ind.icon}×${ind.count}`
          : ind.icon;
      ctx.fillText(label, 0, 0.5);

      ctx.restore();
    }
    ctx.restore();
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
    ctx.moveTo(left, top + len);
    ctx.lineTo(left, top);
    ctx.lineTo(left + len, top);

    ctx.moveTo(right - len, top);
    ctx.lineTo(right, top);
    ctx.lineTo(right, top + len);

    ctx.moveTo(right, bottom - len);
    ctx.lineTo(right, bottom);
    ctx.lineTo(right - len, bottom);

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
      const px = Math.round(ox + ft.x * s);
      const py = Math.round(oy + ft.y * s);
      if (px < -80 || px > this.cssWidth + 80 || py < -40 || py > this.cssHeight + 40) continue;

      const t = clamp(ft.life / ft.maxLife, 0, 1);
      const alpha = t < 0.25 ? t / 0.25 : 1;
      const pop = t > 0.84 ? 1 + (1 - (1 - t) / 0.16) * 0.16 : 1;
      const fontSize = Math.max(11, Math.round(s * 0.31 * ft.scale * pop));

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
