import type { SimEvent } from '../core/events.ts';
import type { CameraViewport } from '../platform/types.ts';
import type { WorldSnapshot } from '../sim/state.ts';
import { TerrainId } from '../world/types.ts';
import { clamp, PALETTE, rgba, type TimeMood } from './palette.ts';

export const MAX_PARTICLES = 1024;
const MAX_RINGS = 32;
const MAX_BEAMS = 24;
const MAX_FLOAT_TEXTS = 40;

const PK_LEAF = 0;
const PK_FIREFLY = 1;
const PK_SMOKE = 2;
const PK_SPRAY = 3;
const PK_SPARK = 4;
const PK_HEART = 5;
const PK_MIST = 6;

const PARTICLE_COLORS: readonly string[] = [
  PALETTE.autumnOrange, // 0
  PALETTE.autumnGold, // 1
  PALETTE.autumnRed, // 2
  PALETTE.hearthGold, // 3
  PALETTE.hearthCore, // 4
  PALETTE.chimneySmoke, // 5
  PALETTE.seaSaltIce, // 6
  PALETTE.spectralMint, // 7
  PALETTE.catHeartPink, // 8
  PALETTE.moonLavender, // 9
  PALETTE.witchstonePurple, // 10
  PALETTE.waterBlue, // 11
];

interface RingEffect {
  active: boolean;
  x: number;
  y: number;
  age: number;
  maxAge: number;
  maxRadius: number;
  color: string;
}

interface BeamEffect {
  active: boolean;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  age: number;
  maxAge: number;
  color: string;
  width: number;
}

interface FloatingText {
  active: boolean;
  x: number;
  y: number;
  vy: number;
  age: number;
  maxAge: number;
  text: string;
  color: string;
}

/**
 * Pass 6 Particle & Event VFX Renderer:
 * - Zero-alloc 1,024-slot Float32Array particle ring buffer (strictly viewport-culled)
 * - Pre-allocated shockwave rings, beam arcs, and floating world text popups
 * - Consumes strongly typed SimEvent records (zero localized string parsing!)
 */
export class ParticleRenderer {
  private readonly pActive = new Uint8Array(MAX_PARTICLES);
  private readonly pKind = new Uint8Array(MAX_PARTICLES);
  private readonly pColor = new Uint8Array(MAX_PARTICLES);
  private readonly pX = new Float32Array(MAX_PARTICLES);
  private readonly pY = new Float32Array(MAX_PARTICLES);
  private readonly pVx = new Float32Array(MAX_PARTICLES);
  private readonly pVy = new Float32Array(MAX_PARTICLES);
  private readonly pAge = new Float32Array(MAX_PARTICLES);
  private readonly pMaxAge = new Float32Array(MAX_PARTICLES);
  private readonly pSize = new Float32Array(MAX_PARTICLES);
  private readonly pRot = new Float32Array(MAX_PARTICLES);
  private readonly pVrot = new Float32Array(MAX_PARTICLES);
  private writeCursor = 0;

  private readonly rings: RingEffect[] = [];
  private ringCursor = 0;

  private readonly beams: BeamEffect[] = [];
  private beamCursor = 0;

  private readonly texts: FloatingText[] = [];
  private textCursor = 0;

  private rngState = 0x9e3779b9;
  private ambientTimer = 0;
  private smokeTimer = 0;

  constructor() {
    for (let i = 0; i < MAX_RINGS; i++) {
      this.rings.push({ active: false, x: 0, y: 0, age: 0, maxAge: 1, maxRadius: 2, color: PALETTE.hearthGold });
    }
    for (let i = 0; i < MAX_BEAMS; i++) {
      this.beams.push({ active: false, x1: 0, y1: 0, x2: 0, y2: 0, age: 0, maxAge: 0.25, color: PALETTE.hearthGold, width: 2 });
    }
    for (let i = 0; i < MAX_FLOAT_TEXTS; i++) {
      this.texts.push({ active: false, x: 0, y: 0, vy: -0.9, age: 0, maxAge: 1.1, text: '', color: PALETTE.hearthGold });
    }
  }

  private nextRand(): number {
    // Fast xorshift32 purely for cosmetic visual particles (never touches simulation state)
    let x = this.rngState | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x;
    return (x >>> 0) / 4294967296;
  }

  public spawnParticle(
    kind: number,
    x: number,
    y: number,
    vx: number,
    vy: number,
    maxAge: number,
    size: number,
    colorIdx: number,
  ): void {
    const idx = this.writeCursor;
    this.writeCursor = (this.writeCursor + 1) & (MAX_PARTICLES - 1);

    this.pActive[idx] = 1;
    this.pKind[idx] = kind;
    this.pColor[idx] = colorIdx % PARTICLE_COLORS.length;
    this.pX[idx] = x;
    this.pY[idx] = y;
    this.pVx[idx] = vx;
    this.pVy[idx] = vy;
    this.pAge[idx] = 0;
    this.pMaxAge[idx] = Math.max(0.08, maxAge);
    this.pSize[idx] = size;
    this.pRot[idx] = this.nextRand() * Math.PI * 2;
    this.pVrot[idx] = (this.nextRand() - 0.5) * 4.5;
  }

  public spawnRing(x: number, y: number, maxRadius: number, maxAge: number, color: string): void {
    const r = this.rings[this.ringCursor];
    this.ringCursor = (this.ringCursor + 1) % MAX_RINGS;
    r.active = true;
    r.x = x;
    r.y = y;
    r.age = 0;
    r.maxAge = maxAge;
    r.maxRadius = maxRadius;
    r.color = color;
  }

  public spawnBeam(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    maxAge: number,
    color: string,
    width = 2.5,
  ): void {
    const b = this.beams[this.beamCursor];
    this.beamCursor = (this.beamCursor + 1) % MAX_BEAMS;
    b.active = true;
    b.x1 = x1;
    b.y1 = y1;
    b.x2 = x2;
    b.y2 = y2;
    b.age = 0;
    b.maxAge = maxAge;
    b.color = color;
    b.width = width;
  }

  public spawnFloatingText(x: number, y: number, text: string, color: string): void {
    const t = this.texts[this.textCursor];
    this.textCursor = (this.textCursor + 1) % MAX_FLOAT_TEXTS;
    t.active = true;
    t.x = x;
    t.y = y;
    t.vy = -0.85;
    t.age = 0;
    t.maxAge = 1.15;
    t.text = text;
    t.color = color;
  }

  private spawnBurst(
    x: number,
    y: number,
    count: number,
    kind: number,
    colorIdx: number,
    speed: number,
    maxAge = 0.65,
    size = 0.14,
  ): void {
    for (let i = 0; i < count; i++) {
      const a = this.nextRand() * Math.PI * 2;
      const spd = speed * (0.4 + this.nextRand() * 0.8);
      this.spawnParticle(
        kind,
        x,
        y,
        Math.cos(a) * spd,
        Math.sin(a) * spd - 0.35,
        maxAge * (0.75 + this.nextRand() * 0.5),
        size * (0.8 + this.nextRand() * 0.45),
        colorIdx,
      );
    }
  }

  public consumeEvents(events: readonly SimEvent[]): void {
    for (const ev of events) {
      switch (ev.type) {
        case 'crop:watered': {
          const p = ev.payload as { tx: number; ty: number };
          this.spawnBurst(p.tx + 0.5, p.ty + 0.5, 6, PK_SPRAY, 11, 1.3, 0.48, 0.1);
          break;
        }
        case 'crop:harvested': {
          const p = ev.payload as { tx: number; ty: number; doubled: boolean; embers: number };
          this.spawnBurst(p.tx + 0.5, p.ty + 0.45, p.doubled ? 14 : 7, PK_SPARK, p.doubled ? 3 : 0, 2.2, 0.72, 0.14);
          if (p.doubled) {
            this.spawnRing(p.tx + 0.5, p.ty + 0.5, 1.6, 0.55, PALETTE.hearthGold);
            this.spawnFloatingText(p.tx + 0.5, p.ty + 0.2, `2x +${p.embers}`, PALETTE.hearthGold);
          } else {
            this.spawnFloatingText(p.tx + 0.5, p.ty + 0.2, `+${p.embers}`, PALETTE.candleAmber);
          }
          break;
        }
        case 'obstacle:hit': {
          const p = ev.payload as { tx: number; ty: number; kind: string; cleared: boolean };
          const col = p.kind === 'witchstone_vein' ? 10 : p.kind === 'stone_boulder' ? 5 : 0;
          this.spawnBurst(p.tx + 0.5, p.ty + 0.5, p.cleared ? 10 : 4, PK_SPARK, col, 1.8, 0.55, 0.12);
          break;
        }
        case 'building:placed': {
          const p = ev.payload as { tx: number; ty: number };
          this.spawnBurst(p.tx + 0.5, p.ty + 0.5, 10, PK_SPARK, 3, 2.0, 0.65, 0.14);
          this.spawnRing(p.tx + 0.5, p.ty + 0.5, 1.8, 0.5, PALETTE.hearthGold);
          break;
        }
        case 'building:upgraded': {
          const p = ev.payload as { tx: number; ty: number };
          this.spawnBurst(p.tx + 0.5, p.ty + 0.5, 16, PK_SPARK, 4, 2.6, 0.85, 0.16);
          this.spawnRing(p.tx + 0.5, p.ty + 0.5, 2.4, 0.65, PALETTE.hearthCore);
          break;
        }
        case 'building:repaired': {
          const p = ev.payload as { tx: number; ty: number };
          this.spawnBurst(p.tx + 0.5, p.ty + 0.5, 8, PK_SPARK, 7, 1.6, 0.6, 0.12);
          break;
        }
        case 'building:damaged': {
          const p = ev.payload as { tx: number; ty: number; ruined: boolean };
          this.spawnBurst(p.tx + 0.5, p.ty + 0.5, p.ruined ? 14 : 5, PK_SMOKE, 5, 1.5, 0.75, 0.18);
          break;
        }
        case 'cabin:stoked': {
          const p = ev.payload as { tx: number; ty: number };
          this.spawnBurst(p.tx + 1.5, p.ty + 1.2, 14, PK_SPARK, 3, 2.4, 0.75, 0.15);
          this.spawnRing(p.tx + 1.5, p.ty + 1.5, 3.2, 0.65, PALETTE.hearthWarm);
          break;
        }
        case 'fog:reclaimed': {
          const p = ev.payload as { originX: number; originY: number; newlyClearedTiles: number };
          if (p.newlyClearedTiles > 0) {
            this.spawnRing(p.originX, p.originY, 4.5, 0.9, PALETTE.hearthGold);
            this.spawnBurst(p.originX, p.originY, 12, PK_FIREFLY, 3, 2.2, 1.0, 0.14);
          }
          break;
        }
        case 'shrine:cleansed': {
          const p = ev.payload as { tx: number; ty: number };
          this.spawnRing(p.tx + 0.5, p.ty + 0.5, 6.5, 1.1, PALETTE.spectralMint);
          this.spawnBurst(p.tx + 0.5, p.ty + 0.5, 22, PK_SPARK, 7, 3.4, 1.1, 0.16);
          this.spawnFloatingText(p.tx + 0.5, p.ty - 0.1, 'Shrine Cleansed!', PALETTE.spectralMint);
          break;
        }
        case 'lighthouse:lit': {
          const p = ev.payload as { tx: number; ty: number };
          this.spawnRing(p.tx + 1.5, p.ty + 1.5, 14, 1.8, PALETTE.hearthCore);
          this.spawnBurst(p.tx + 1.5, p.ty + 1.2, 42, PK_SPARK, 4, 4.8, 1.5, 0.2);
          break;
        }
        case 'pet:petted':
        case 'pet:adopted': {
          const p = ev.payload as { wx: number; wy: number };
          this.spawnBurst(p.wx, p.wy - 0.25, 6, PK_HEART, 8, 1.1, 0.95, 0.16);
          break;
        }
        case 'villager:chatted':
        case 'villager:gifted':
        case 'villager:socialized': {
          const p = ev.payload as { wx: number; wy: number };
          this.spawnBurst(p.wx, p.wy - 0.35, 5, PK_HEART, 8, 1.0, 0.9, 0.14);
          break;
        }
        case 'combat:saltBellPulse': {
          const p = ev.payload as { wx: number; wy: number; radius: number };
          this.spawnRing(p.wx, p.wy, p.radius, 0.6, PALETTE.seaSaltIce);
          this.spawnBurst(p.wx, p.wy, 10, PK_SPARK, 6, 2.5, 0.55, 0.12);
          break;
        }
        case 'combat:sparkCast': {
          const p = ev.payload as { wx: number; wy: number; targetX: number; targetY: number };
          this.spawnBeam(p.wx, p.wy, p.targetX, p.targetY, 0.24, PALETTE.hearthGold, 3);
          this.spawnBurst(p.targetX, p.targetY, 8, PK_SPARK, 3, 2.4, 0.45, 0.13);
          break;
        }
        case 'combat:towerFired': {
          const p = ev.payload as { defId: string; wx: number; wy: number; targetX: number; targetY: number };
          if (p.defId === 'lantern_spire') {
            this.spawnBeam(p.wx, p.wy - 0.45, p.targetX, p.targetY, 0.18, PALETTE.spectralMint, 2.4);
          }
          break;
        }
        case 'combat:projectileImpact': {
          const p = ev.payload as { wx: number; wy: number; splashRadius: number };
          if (p.splashRadius > 0.5) {
            this.spawnRing(p.wx, p.wy, p.splashRadius, 0.38, PALETTE.pumpkinBright);
          }
          this.spawnBurst(p.wx, p.wy, 7, PK_SPARK, 0, 2.1, 0.42, 0.12);
          break;
        }
        case 'combat:enemyDied': {
          const p = ev.payload as { wx: number; wy: number; isBoss: boolean };
          this.spawnBurst(p.wx, p.wy, p.isBoss ? 28 : 9, PK_MIST, p.isBoss ? 9 : 7, p.isBoss ? 3.5 : 1.7, 0.8, 0.18);
          if (p.isBoss) {
            this.spawnRing(p.wx, p.wy, 6.0, 0.9, PALETTE.hearthGold);
          }
          break;
        }
        case 'drop:collected': {
          const p = ev.payload as { wx: number; wy: number; embers: number; witchstone: number };
          this.spawnBurst(p.wx, p.wy, 6, PK_SPARK, p.witchstone > 0 ? 10 : 3, 1.6, 0.45, 0.11);
          if (p.embers > 0) {
            this.spawnFloatingText(p.wx, p.wy - 0.15, `+${p.embers}`, PALETTE.hearthGold);
          }
          break;
        }
      }
    }
  }

  public updateAndRender(
    ctx: CanvasRenderingContext2D,
    snapshot: WorldSnapshot,
    viewport: CameraViewport,
    originX: number,
    originY: number,
    mood: TimeMood,
    dtSeconds: number,
    reducedMotion: boolean,
  ): void {
    const dt = clamp(Number.isFinite(dtSeconds) ? dtSeconds : 0, 0, 0.1);
    const z = viewport.zoom;

    // 1. Spawn ambient leaves, fireflies, chimney smoke, and coastal sea-spray
    this.spawnAmbient(snapshot, viewport, mood, dt, reducedMotion);

    // 2. Update & render shockwave rings
    ctx.save();
    for (let i = 0; i < MAX_RINGS; i++) {
      const r = this.rings[i];
      if (!r.active) continue;
      r.age += dt;
      if (r.age >= r.maxAge) {
        r.active = false;
        continue;
      }
      const t = r.age / r.maxAge;
      const sx = originX + r.x * z;
      const sy = originY + r.y * z;
      const rad = r.maxRadius * (0.2 + t * 0.8) * z;
      if (sx + rad < 0 || sx - rad > viewport.cssWidth || sy + rad < 0 || sy - rad > viewport.cssHeight) {
        continue;
      }
      ctx.strokeStyle = rgba(r.color, (1 - t) * 0.78);
      ctx.lineWidth = Math.max(1.5, (1 - t) * 3.5);
      ctx.beginPath();
      ctx.arc(sx, sy, rad, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 3. Update & render laser/spark beam arcs
    for (let i = 0; i < MAX_BEAMS; i++) {
      const b = this.beams[i];
      if (!b.active) continue;
      b.age += dt;
      if (b.age >= b.maxAge) {
        b.active = false;
        continue;
      }
      const alpha = 1 - b.age / b.maxAge;
      ctx.strokeStyle = rgba(b.color, alpha * 0.9);
      ctx.lineWidth = b.width * alpha;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(originX + b.x1 * z, originY + b.y1 * z);
      ctx.lineTo(originX + b.x2 * z, originY + b.y2 * z);
      ctx.stroke();
    }

    // 4. Update & render 1,024-slot Float32Array particle pool (strictly viewport-culled)
    const minX = viewport.minCol - 2;
    const maxX = viewport.maxCol + 2;
    const minY = viewport.minRow - 2;
    const maxY = viewport.maxRow + 2;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (this.pActive[i] === 0) continue;
      const age = this.pAge[i] + dt;
      const maxAge = this.pMaxAge[i];
      if (age >= maxAge) {
        this.pActive[i] = 0;
        continue;
      }
      this.pAge[i] = age;

      const kind = this.pKind[i];
      if (kind === PK_LEAF) {
        this.pVx[i] += Math.sin(age * 3.2 + i) * 0.45 * dt;
      } else if (kind === PK_SMOKE) {
        this.pVx[i] += 0.14 * dt;
      } else if (kind === PK_SPARK || kind === PK_SPRAY) {
        this.pVy[i] += 2.6 * dt;
      }

      const wx = (this.pX[i] += this.pVx[i] * dt);
      const wy = (this.pY[i] += this.pVy[i] * dt);
      this.pRot[i] += this.pVrot[i] * dt;

      if (wx < minX || wx > maxX || wy < minY || wy > maxY) continue;

      const sx = originX + wx * z;
      const sy = originY + wy * z;
      const t = age / maxAge;
      const fade = t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85;
      const rad = Math.max(1.2, this.pSize[i] * z * (kind === PK_SMOKE ? 1 + t * 1.4 : 1));
      const color = PARTICLE_COLORS[this.pColor[i]];

      if (kind === PK_HEART) {
        ctx.fillStyle = rgba(color, fade * 0.92);
        ctx.beginPath();
        ctx.arc(sx - rad * 0.38, sy - rad * 0.15, rad * 0.44, 0, Math.PI * 2);
        ctx.arc(sx + rad * 0.38, sy - rad * 0.15, rad * 0.44, 0, Math.PI * 2);
        ctx.moveTo(sx - rad * 0.78, sy);
        ctx.lineTo(sx, sy + rad * 0.82);
        ctx.lineTo(sx + rad * 0.78, sy);
        ctx.fill();
      } else if (kind === PK_LEAF) {
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(this.pRot[i]);
        ctx.fillStyle = rgba(color, fade * 0.82);
        ctx.beginPath();
        ctx.ellipse(0, 0, rad * 1.25, rad * 0.62, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (kind === PK_FIREFLY) {
        const twinkle = 0.55 + Math.sin(age * 9 + i) * 0.45;
        ctx.fillStyle = rgba(color, fade * twinkle * 0.85);
        ctx.beginPath();
        ctx.arc(sx, sy, rad * 1.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = rgba(PALETTE.hearthCore, fade * twinkle);
        ctx.beginPath();
        ctx.arc(sx, sy, rad * 0.65, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = rgba(color, fade * (kind === PK_SMOKE || kind === PK_MIST ? 0.36 : 0.88));
        ctx.beginPath();
        ctx.arc(sx, sy, rad, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 5. Update & render crisp floating text popups
    ctx.font = `700 ${Math.max(11, Math.round(z * 0.24))}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    for (let i = 0; i < MAX_FLOAT_TEXTS; i++) {
      const ft = this.texts[i];
      if (!ft.active) continue;
      ft.age += dt;
      if (ft.age >= ft.maxAge) {
        ft.active = false;
        continue;
      }
      ft.y += ft.vy * dt;
      const alpha = 1 - ft.age / ft.maxAge;
      const sx = originX + ft.x * z;
      const sy = originY + ft.y * z;
      ctx.fillStyle = rgba('#090714', alpha * 0.75);
      ctx.fillText(ft.text, sx + 1, sy + 1);
      ctx.fillStyle = rgba(ft.color, alpha);
      ctx.fillText(ft.text, sx, sy);
    }

    ctx.restore();
  }

  private spawnAmbient(
    snapshot: WorldSnapshot,
    viewport: CameraViewport,
    mood: TimeMood,
    dt: number,
    reducedMotion: boolean,
  ): void {
    const rateScale = reducedMotion ? 0.25 : 1.0;

    // Gentle hearth chimney smoke rising from the Cabin!
    this.smokeTimer -= dt * rateScale;
    if (this.smokeTimer <= 0) {
      this.smokeTimer = 0.42;
      this.spawnParticle(
        PK_SMOKE,
        snapshot.cabinCenterX + 0.72,
        snapshot.cabinCenterY - 1.35,
        0.22 + this.nextRand() * 0.16,
        -0.72 - this.nextRand() * 0.24,
        2.3,
        0.13,
        5,
      );
    }

    this.ambientTimer -= dt * rateScale;
    if (this.ambientTimer > 0) return;
    this.ambientTimer = 0.16;

    const spanX = Math.max(2, viewport.maxCol - viewport.minCol);
    const spanY = Math.max(2, viewport.maxRow - viewport.minRow);
    const wx = viewport.minCol + this.nextRand() * spanX;
    const wy = viewport.minRow + this.nextRand() * spanY;
    const tx = clamp(Math.floor(wx), 0, snapshot.grid.width - 1);
    const ty = clamp(Math.floor(wy), 0, snapshot.grid.height - 1);
    const idx = ty * snapshot.grid.width + tx;
    const terrain = snapshot.grid.terrainId[idx];

    if (terrain === TerrainId.SHALLOW_WATER) {
      // Coastal sea-spray droplet
      this.spawnParticle(PK_SPRAY, wx, wy, (this.nextRand() - 0.5) * 0.5, -0.6, 0.9, 0.08, 6);
    } else if (terrain >= TerrainId.SHOALS_BEACH && snapshot.grid.islandMiasma[idx] < 0.45) {
      if (mood.nightFactor > 0.3 || mood.duskFactor > 0.45) {
        // Golden autumn twilight firefly
        this.spawnParticle(
          PK_FIREFLY,
          wx,
          wy,
          (this.nextRand() - 0.5) * 0.45,
          (this.nextRand() - 0.5) * 0.45,
          2.6,
          0.08,
          this.nextRand() > 0.3 ? 3 : 7,
        );
      } else {
        // Drifting autumn maple leaf
        const leafColor = Math.floor(this.nextRand() * 3);
        this.spawnParticle(
          PK_LEAF,
          wx,
          wy,
          0.45 + this.nextRand() * 0.4,
          0.35 + this.nextRand() * 0.25,
          3.4,
          0.1,
          leafColor,
        );
      }
    }
  }

  public getActiveParticleCount(): number {
    let n = 0;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (this.pActive[i] !== 0) n++;
    }
    return n;
  }

  public clear(): void {
    this.pActive.fill(0);
    for (const r of this.rings) r.active = false;
    for (const b of this.beams) b.active = false;
    for (const t of this.texts) t.active = false;
  }
}
