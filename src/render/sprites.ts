import { LanePathPreview } from '../game/simulation.ts';
import {
  CABIN_BOUNDS,
  CatState,
  COLS,
  CropInstance,
  EmberDrop,
  GameState,
  LandmarkInstance,
  Monster,
  ObstacleInstance,
  Phase,
  Projectile,
  ROWS,
  StructureInstance,
  Tile,
} from '../game/types.ts';
import {
  clamp,
  getBiomeGroundColors,
  lerp,
  lerpHex,
  PALETTE,
  rgba,
  TimeMood,
} from './palette.ts';

function hash2d(a: number, b: number): number {
  const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

export function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawGroundShadow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  alpha = 0.34,
): void {
  ctx.save();
  ctx.fillStyle = rgba(PALETTE.shadow, alpha);
  ctx.beginPath();
  ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  rot = 0,
): void {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const ang = rot + (i * Math.PI) / 4;
    const rad = i % 2 === 0 ? outerR : innerR;
    const px = cx + Math.cos(ang) * rad;
    const py = cy + Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawFivePointStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  rot = -Math.PI / 2,
): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const ang = rot + (i * Math.PI) / 5;
    const rad = i % 2 === 0 ? outerR : innerR;
    const px = cx + Math.cos(ang) * rad;
    const py = cy + Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawFlame(
  ctx: CanvasRenderingContext2D,
  cx: number,
  baseY: number,
  w: number,
  h: number,
  timeSec: number,
  seed: number,
  outerColor: string = PALETTE.pumpkinBright,
  coreColor: string = PALETTE.hearthCore,
): void {
  const sway = Math.sin(timeSec * 9.5 + seed) * w * 0.18;
  const stretch = 1 + Math.sin(timeSec * 14.2 + seed * 1.6) * 0.1;
  const fh = h * stretch;

  // Soft flame glow
  const glow = ctx.createRadialGradient(cx, baseY - fh * 0.45, 0, cx, baseY - fh * 0.45, fh * 1.15);
  glow.addColorStop(0, rgba(outerColor, 0.45));
  glow.addColorStop(1, rgba(outerColor, 0));
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, baseY - fh * 0.45, fh * 1.15, 0, Math.PI * 2);
  ctx.fill();

  // Outer teardrop
  ctx.fillStyle = outerColor;
  ctx.beginPath();
  ctx.moveTo(cx, baseY);
  ctx.bezierCurveTo(cx - w * 0.72, baseY - fh * 0.18, cx - w * 0.55, baseY - fh * 0.65, cx + sway, baseY - fh);
  ctx.bezierCurveTo(cx + w * 0.55, baseY - fh * 0.65, cx + w * 0.72, baseY - fh * 0.18, cx, baseY);
  ctx.closePath();
  ctx.fill();

  // Bright core
  ctx.fillStyle = coreColor;
  ctx.beginPath();
  ctx.moveTo(cx, baseY - fh * 0.12);
  ctx.bezierCurveTo(
    cx - w * 0.34,
    baseY - fh * 0.25,
    cx - w * 0.24,
    baseY - fh * 0.58,
    cx + sway * 0.6,
    baseY - fh * 0.72,
  );
  ctx.bezierCurveTo(
    cx + w * 0.24,
    baseY - fh * 0.58,
    cx + w * 0.34,
    baseY - fh * 0.25,
    cx,
    baseY - fh * 0.12,
  );
  ctx.closePath();
  ctx.fill();
}

function drawLevelPips(
  ctx: CanvasRenderingContext2D,
  cx: number,
  y: number,
  level: number,
  s: number,
): void {
  if (level <= 1) return;
  const count = Math.min(3, level);
  const gap = s * 0.14;
  const startX = cx - ((count - 1) * gap) * 0.5;
  const r = Math.max(2, s * 0.055);

  ctx.save();
  // Dark pill backing for crisp readability
  const pillW = count * gap + s * 0.14;
  const pillH = r * 2.5;
  roundedRectPath(ctx, cx - pillW * 0.5, y - pillH * 0.5, pillW, pillH, pillH * 0.5);
  ctx.fillStyle = rgba(PALETTE.shadow, 0.72);
  ctx.fill();

  for (let i = 0; i < count; i++) {
    const px = startX + i * gap;
    drawFivePointStar(ctx, px, y, r, r * 0.48);
    ctx.fillStyle = level >= 3 ? PALETTE.hearthCore : PALETTE.hearthGold;
    ctx.fill();
  }
  ctx.restore();
}

function drawMiniHpBar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  y: number,
  w: number,
  h: number,
  hp: number,
  maxHp: number,
  fillColor?: string,
): void {
  const ratio = clamp(hp / Math.max(1, maxHp), 0, 1);
  const left = cx - w * 0.5;
  ctx.save();
  roundedRectPath(ctx, left - 1, y - 1, w + 2, h + 2, h * 0.5 + 1);
  ctx.fillStyle = rgba(PALETTE.shadow, 0.82);
  ctx.fill();

  roundedRectPath(ctx, left, y, w, h, h * 0.5);
  ctx.fillStyle = rgba('#2a1d2e', 0.9);
  ctx.fill();

  if (ratio > 0) {
    const barColor =
      fillColor ?? (ratio > 0.55 ? '#6ee7a8' : ratio > 0.28 ? PALETTE.hearthGold : PALETTE.emberRed);
    roundedRectPath(ctx, left, y, Math.max(h, w * ratio), h, h * 0.5);
    ctx.fillStyle = barColor;
    ctx.fill();
  }
  ctx.restore();
}

// =============================================================================
// 1. GROUND TILES (Clearing, Porch Path, Tilled Soil, Gate Floor, Forest Floor)
// =============================================================================

export function drawGroundTile(
  ctx: CanvasRenderingContext2D,
  tile: Tile,
  x: number,
  y: number,
  s: number,
  timeSec: number,
  mood: TimeMood,
): void {
  const { col, row, kind, decorVariant } = tile;
  const h1 = hash2d(col * 3 + 1, row * 5 + 2);
  const h2 = hash2d(col * 7 + 4, row * 2 + 9);

  // Base tile fill with tiny overlap to eliminate hairline seams on fractional DPR
  if (kind === 'forest') {
    ctx.fillStyle = mood.forestFloorColor;
    ctx.fillRect(x - 0.5, y - 0.5, s + 1, s + 1);

    // Subtle fallen pine needles & autumn leaf flecks on dark forest floor
    ctx.fillStyle = rgba(PALETTE.autumnOrange, 0.22);
    ctx.beginPath();
    ctx.ellipse(x + s * (0.25 + h1 * 0.5), y + s * (0.35 + h2 * 0.45), s * 0.08, s * 0.04, h1 * 3, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  // Clearing / Porch / Gate / Cabin base grass
  const biomeColors = getBiomeGroundColors(tile.biome, mood);
  const isAlt = (col + row + decorVariant) % 2 === 0;
  ctx.fillStyle = isAlt ? biomeColors.base : biomeColors.alt;
  ctx.fillRect(x - 0.5, y - 0.5, s + 1, s + 1);

  // Subtle organic moss patch variation
  if (kind === 'clearing') {
    const patchAlpha = biomeColors.patchAlpha;
    ctx.fillStyle = decorVariant % 2 === 0 ? rgba(biomeColors.accent, patchAlpha) : rgba(PALETTE.pineDark, patchAlpha);
    ctx.beginPath();
    ctx.ellipse(
      x + s * (0.28 + h1 * 0.44),
      y + s * (0.3 + h2 * 0.42),
      s * (0.26 + h2 * 0.14),
      s * (0.18 + h1 * 0.1),
      h1 * Math.PI,
      0,
      Math.PI * 2,
    );
    ctx.fill();

    // Grass tufts & tiny autumn leaves when not tilled
    if (!tile.tilled && !tile.structure) {
      const tuftX = x + s * (0.2 + h1 * 0.6);
      const tuftY = y + s * (0.32 + h2 * 0.52);
      ctx.strokeStyle = rgba(PALETTE.cloverLight, 0.42 * (1 - mood.nightFactor * 0.35));
      ctx.lineWidth = Math.max(1, s * 0.032);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(tuftX, tuftY);
      ctx.lineTo(tuftX - s * 0.06, tuftY - s * 0.09);
      ctx.moveTo(tuftX, tuftY);
      ctx.lineTo(tuftX + s * 0.01, tuftY - s * 0.11);
      ctx.moveTo(tuftX, tuftY);
      ctx.lineTo(tuftX + s * 0.07, tuftY - s * 0.08);
      ctx.stroke();

      if (decorVariant === 3) {
        ctx.fillStyle = rgba(PALETTE.autumnGold, 0.48 * (1 - mood.nightFactor * 0.35));
        ctx.beginPath();
        ctx.ellipse(x + s * 0.72, y + s * 0.28, s * 0.065, s * 0.036, 0.6, 0, Math.PI * 2);
        ctx.fill();
      } else if (decorVariant === 1) {
        ctx.fillStyle = rgba(PALETTE.autumnOrange, 0.38 * (1 - mood.nightFactor * 0.35));
        ctx.beginPath();
        ctx.ellipse(x + s * 0.25, y + s * 0.76, s * 0.06, s * 0.032, -0.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Porch path: worn earthy lane with warm mossy stepping stones
  if (kind === 'porch_path') {
    const pad = s * 0.11;
    roundedRectPath(ctx, x + pad, y - 0.5, s - pad * 2, s + 1, s * 0.16);
    ctx.fillStyle = rgba(PALETTE.pathDirt, 0.78);
    ctx.fill();

    const stones = [
      { cx: 0.46, cy: 0.26, rx: 0.24, ry: 0.15, rot: -0.08 },
      { cx: 0.56, cy: 0.62, rx: 0.22, ry: 0.14, rot: 0.1 },
      { cx: 0.34, cy: 0.78, rx: 0.13, ry: 0.1, rot: -0.15 },
    ];
    for (const st of stones) {
      const sx = x + s * st.cx;
      const sy = y + s * st.cy;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(st.rot + (row % 2 === 0 ? 0.08 : -0.08));
      // Stone shadow
      ctx.fillStyle = rgba(PALETTE.stoneDark, 0.85);
      ctx.beginPath();
      ctx.ellipse(0, s * 0.025, s * st.rx, s * st.ry, 0, 0, Math.PI * 2);
      ctx.fill();
      // Stone body
      ctx.fillStyle = PALETTE.stoneBase;
      ctx.beginPath();
      ctx.ellipse(0, 0, s * st.rx, s * st.ry, 0, 0, Math.PI * 2);
      ctx.fill();
      // Stone warm highlight
      ctx.fillStyle = rgba(PALETTE.stoneLight, 0.52);
      ctx.beginPath();
      ctx.ellipse(-s * st.rx * 0.2, -s * st.ry * 0.22, s * st.rx * 0.55, s * st.ry * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    return;
  }

  // Gate dirt trail floor
  if (kind === 'gate') {
    ctx.fillStyle = mood.forestFloorColor;
    ctx.fillRect(x - 0.5, y - 0.5, s + 1, s + 1);

    const isHorizontalGate = col === 0 || col === COLS - 1;
    ctx.fillStyle = rgba(PALETTE.pathDirt, 0.86);
    if (isHorizontalGate) {
      roundedRectPath(ctx, x - 1, y + s * 0.18, s + 2, s * 0.64, s * 0.12);
    } else {
      roundedRectPath(ctx, x + s * 0.18, y - 1, s * 0.64, s + 2, s * 0.12);
    }
    ctx.fill();

    // Subtle stepping pebbles on the forest trail
    ctx.fillStyle = rgba(PALETTE.stoneBase, 0.45);
    ctx.beginPath();
    ctx.ellipse(x + s * 0.42, y + s * 0.44, s * 0.1, s * 0.07, 0.3, 0, Math.PI * 2);
    ctx.ellipse(x + s * 0.6, y + s * 0.62, s * 0.08, s * 0.06, -0.4, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  // Cabin gravel foundation apron
  if (kind === 'cabin') {
    ctx.fillStyle = rgba(PALETTE.pathDirtEdge, 0.55);
    ctx.fillRect(x - 0.5, y - 0.5, s + 1, s + 1);
    return;
  }

  // Tilled soil plot
  if (tile.tilled) {
    const watered = tile.crop?.watered ?? false;
    const pad = s * 0.08;
    const pw = s - pad * 2;
    const ph = s - pad * 2;

    // Outer recessed loam rim
    roundedRectPath(ctx, x + pad - 1, y + pad - 1, pw + 2, ph + 2, s * 0.16);
    ctx.fillStyle = PALETTE.soilBorder;
    ctx.fill();

    // Soil fill
    roundedRectPath(ctx, x + pad, y + pad, pw, ph, s * 0.14);
    ctx.fillStyle = watered ? PALETTE.soilWetBase : PALETTE.soilBase;
    ctx.fill();

    // Soft top highlight rim
    ctx.strokeStyle = watered ? rgba(PALETTE.soilWetSheen, 0.42) : rgba(PALETTE.soilHighlight, 0.45);
    ctx.lineWidth = Math.max(1, s * 0.03);
    ctx.stroke();

    // Four tilled soil furrows
    const furrowColor = watered ? PALETTE.soilWetFurrow : PALETTE.soilFurrow;
    const ridgeColor = watered ? rgba(PALETTE.soilWetSheen, 0.28) : rgba(PALETTE.soilHighlight, 0.36);
    for (let i = 0; i < 4; i++) {
      const fy = y + pad + ph * (0.2 + i * 0.2);
      ctx.strokeStyle = furrowColor;
      ctx.lineWidth = Math.max(1.2, s * 0.055);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x + pad + pw * 0.12, fy);
      ctx.quadraticCurveTo(x + s * 0.5, fy + s * 0.025, x + pad + pw * 0.88, fy);
      ctx.stroke();

      ctx.strokeStyle = ridgeColor;
      ctx.lineWidth = Math.max(0.8, s * 0.024);
      ctx.beginPath();
      ctx.moveTo(x + pad + pw * 0.16, fy - s * 0.032);
      ctx.quadraticCurveTo(x + s * 0.5, fy - s * 0.01, x + pad + pw * 0.84, fy - s * 0.032);
      ctx.stroke();
    }

    // Gentle moist sheen & twinkling dew sparkles on watered soil
    if (watered) {
      const shimmer = 0.5 + 0.5 * Math.sin(timeSec * 3.8 + col * 1.9 + row * 2.7);
      const sx = x + s * (0.26 + h1 * 0.48);
      const sy = y + s * (0.26 + h2 * 0.48);
      ctx.fillStyle = rgba(PALETTE.waterBlue, 0.35 + shimmer * 0.5);
      drawFourPointStar(ctx, sx, sy, s * (0.055 + shimmer * 0.03), s * 0.018, timeSec * 0.6);
      ctx.fill();
    }
  }
}

export function drawTileAnimatedOverlay(
  ctx: CanvasRenderingContext2D,
  tile: Tile,
  x: number,
  y: number,
  s: number,
  timeSec: number,
  mood: TimeMood,
  richWind: boolean,
): void {
  const { col, row } = tile;
  const h1 = hash2d(col * 3 + 1, row * 5 + 2);
  const h2 = hash2d(col * 7 + 4, row * 2 + 9);

  // Live dew sparkle on watered farm soil
  if (tile.tilled && tile.crop?.watered) {
    const shimmer = 0.5 + 0.5 * Math.sin(timeSec * 3.8 + col * 1.9 + row * 2.7);
    const sx = x + s * (0.24 + h1 * 0.52);
    const sy = y + s * (0.24 + h2 * 0.52);
    ctx.fillStyle = rgba(PALETTE.waterBlue, 0.35 + shimmer * 0.5);
    drawFourPointStar(ctx, sx, sy, s * (0.055 + shimmer * 0.03), s * 0.018, timeSec * 0.6);
    ctx.fill();
  }

  // Sunlit Fertile Glade gentle golden clover sparkle (visual signifier of +25% 2x / +2✨ perk!)
  if (tile.kind === 'clearing' && tile.biome === 'fertile_glade' && !tile.structure && !tile.obstacle) {
    const glint = 0.5 + 0.5 * Math.sin(timeSec * 2.3 + col * 2.1 + row * 1.7);
    if (glint > 0.35) {
      const a = ((glint - 0.35) / 0.65) * 0.52 * (1 - mood.nightFactor * 0.45);
      const gx = x + s * (0.2 + h2 * 0.6);
      const gy = y + s * (0.2 + h1 * 0.6);
      ctx.fillStyle = rgba(PALETTE.fertileSparkle, a);
      drawFourPointStar(ctx, gx, gy, s * 0.055, s * 0.018, timeSec * 0.4 + h1 * 3);
      ctx.fill();
    }
  }

  // Desktop-rich traveling autumn wind blades across untiled grass
  if (richWind && tile.kind === 'clearing' && !tile.tilled && !tile.structure && !tile.obstacle && !tile.landmark && (col + row) % 2 === 0) {
    const gust = Math.sin(timeSec * 1.65 - col * 0.48 - row * 0.28);
    const bend = gust * s * 0.065;
    const gx = x + s * (0.35 + h1 * 0.35);
    const gy = y + s * (0.45 + h2 * 0.32);
    const color = tile.biome === 'fertile_glade' ? PALETTE.fertileLoamGold : PALETTE.cloverLight;
    ctx.strokeStyle = rgba(color, 0.34 * (1 - mood.nightFactor * 0.4));
    ctx.lineWidth = Math.max(1, s * 0.026);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(gx, gy);
    ctx.quadraticCurveTo(gx + bend * 0.5, gy - s * 0.07, gx + bend, gy - s * 0.12);
    ctx.moveTo(gx + s * 0.05, gy + s * 0.01);
    ctx.quadraticCurveTo(gx + s * 0.05 + bend * 0.45, gy - s * 0.055, gx + s * 0.06 + bend * 0.85, gy - s * 0.1);
    ctx.stroke();
  }
}

// =============================================================================
// 2. WHISPERING PINE TREES & FOREST ENTRY GATES
// =============================================================================

export function drawForestTree(
  ctx: CanvasRenderingContext2D,
  tile: Tile,
  x: number,
  y: number,
  s: number,
  timeSec: number,
  mood: TimeMood,
): void {
  const { col, row, decorVariant } = tile;
  const h1 = hash2d(col * 11 + 3, row * 17 + 7);
  const h2 = hash2d(col * 5 + 13, row * 23 + 1);

  const cx = x + s * (0.5 + (h1 - 0.5) * 0.14);
  const baseY = y + s * (0.8 + (h2 - 0.5) * 0.08);
  const travelingWind =
    Math.sin(timeSec * 1.35 - col * 0.42 - row * 0.25) * 0.7 +
    Math.sin(timeSec * 2.4 + col * 1.1 + row * 1.5) * 0.3;
  const sway = travelingWind * s * 0.052;

  // Grounding shadow
  drawGroundShadow(ctx, cx, baseY + s * 0.03, s * 0.42, s * 0.17, 0.46);

  // Sturdy dark trunk
  ctx.fillStyle = PALETTE.timberDark;
  roundedRectPath(ctx, cx - s * 0.09, baseY - s * 0.24, s * 0.18, s * 0.28, s * 0.04);
  ctx.fill();

  // Three layered dark indigo-teal pine boughs
  const tiers = [
    { dy: 0.15, w: 0.52, h: 0.42, swayFactor: 0.3, color: PALETTE.pineDark, hi: PALETTE.pineMid },
    { dy: 0.42, w: 0.44, h: 0.4, swayFactor: 0.65, color: PALETTE.pineMid, hi: PALETTE.pineLight },
    { dy: 0.68, w: 0.33, h: 0.38, swayFactor: 1.0, color: PALETTE.pineLight, hi: PALETTE.pineHighlight },
  ];

  for (const tier of tiers) {
    const tipX = cx + sway * tier.swayFactor;
    const tipY = baseY - s * (tier.dy + tier.h);
    const botY = baseY - s * tier.dy;
    const halfW = s * tier.w;

    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.quadraticCurveTo(cx + halfW * 0.58 + sway * tier.swayFactor * 0.5, botY - s * tier.h * 0.35, cx + halfW, botY);
    ctx.quadraticCurveTo(cx + halfW * 0.38, botY + s * 0.09, cx, botY + s * 0.04);
    ctx.quadraticCurveTo(cx - halfW * 0.38, botY + s * 0.09, cx - halfW, botY);
    ctx.quadraticCurveTo(cx - halfW * 0.58 + sway * tier.swayFactor * 0.5, botY - s * tier.h * 0.35, tipX, tipY);
    ctx.closePath();
    ctx.fillStyle = tier.color;
    ctx.fill();

    // Subtle moonlight/twilight left-rim highlight
    ctx.beginPath();
    ctx.moveTo(tipX, tipY + s * 0.02);
    ctx.quadraticCurveTo(cx - halfW * 0.45, botY - s * tier.h * 0.32, cx - halfW * 0.85, botY - s * 0.03);
    ctx.quadraticCurveTo(cx - halfW * 0.25, botY - s * tier.h * 0.14, tipX, tipY + s * 0.02);
    ctx.closePath();
    ctx.fillStyle = rgba(tier.hi, 0.38);
    ctx.fill();
  }

  // Cozy autumn orange/gold leaf accents or tiny forest toadstool
  if (decorVariant === 0 || decorVariant === 2) {
    const leafColor = decorVariant === 0 ? PALETTE.autumnOrange : PALETTE.autumnGold;
    ctx.fillStyle = rgba(leafColor, 0.82 * (1 - mood.nightFactor * 0.35));
    ctx.beginPath();
    ctx.arc(cx + s * 0.22 + sway * 0.4, baseY - s * 0.36, s * 0.1, 0, Math.PI * 2);
    ctx.arc(cx - s * 0.19 + sway * 0.6, baseY - s * 0.62, s * 0.085, 0, Math.PI * 2);
    ctx.fill();
  } else if (decorVariant === 3) {
    // Tiny cute red-cap autumn toadstool near roots
    const mx = cx - s * 0.22;
    const my = baseY + s * 0.02;
    ctx.fillStyle = '#e7dcc8';
    ctx.fillRect(mx - s * 0.028, my - s * 0.07, s * 0.056, s * 0.075);
    ctx.fillStyle = PALETTE.autumnRed;
    ctx.beginPath();
    ctx.arc(mx, my - s * 0.07, s * 0.075, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#fff5e4';
    ctx.beginPath();
    ctx.arc(mx - s * 0.025, my - s * 0.1, s * 0.016, 0, Math.PI * 2);
    ctx.arc(mx + s * 0.022, my - s * 0.092, s * 0.014, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawCrescentMoon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  color: string,
): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cx, cy, r, Math.PI * 0.3, Math.PI * 1.7, false);
  ctx.arc(cx + r * 0.42, cy, r * 0.78, Math.PI * 1.52, Math.PI * 0.48, true);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function drawForestNightEyes(
  ctx: CanvasRenderingContext2D,
  tile: Tile,
  x: number,
  y: number,
  s: number,
  timeSec: number,
  mood: TimeMood,
): void {
  if (mood.nightFactor < 0.45) return;
  const { col, row } = tile;
  const h1 = hash2d(col * 11 + 3, row * 17 + 7);
  if (h1 <= 0.62) return;
  const h2 = hash2d(col * 5 + 13, row * 23 + 1);
  const cycle = (timeSec * 0.55 + h2 * 11) % 6.5;
  if (cycle >= 3.6) return;

  const cx = x + s * (0.5 + (h1 - 0.5) * 0.14);
  const baseY = y + s * (0.8 + (h2 - 0.5) * 0.08);
  const blink = cycle > 1.7 && cycle < 1.92 ? 0.15 : 1;
  const fade = cycle < 0.4 ? cycle / 0.4 : cycle > 3.1 ? (3.6 - cycle) / 0.5 : 1;
  const eyeY = baseY - s * 0.3;
  const eyeColor = h2 > 0.5 ? PALETTE.hearthGold : PALETTE.spectralMint;

  ctx.save();
  ctx.fillStyle = rgba(eyeColor, clamp(fade * mood.nightFactor * 0.88, 0, 1));
  ctx.beginPath();
  ctx.ellipse(cx - s * 0.075, eyeY, s * 0.036, s * 0.03 * blink, 0, 0, Math.PI * 2);
  ctx.ellipse(cx + s * 0.075, eyeY, s * 0.036, s * 0.03 * blink, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function drawGateWarningOverlay(
  ctx: CanvasRenderingContext2D,
  tile: Tile,
  x: number,
  y: number,
  s: number,
  timeSec: number,
  mood: TimeMood,
): void {
  if (mood.gateWarning <= 0.04) return;
  const { col, row } = tile;
  const isSideGate = col === 0 || col === COLS - 1;
  const posts = isSideGate
    ? [
        { px: x + s * 0.5, py: y + s * 0.18 },
        { px: x + s * 0.5, py: y + s * 0.84 },
      ]
    : [
        { px: x + s * 0.18, py: y + s * 0.56 },
        { px: x + s * 0.82, py: y + s * 0.56 },
      ];

  const pulse = 0.55 + 0.45 * Math.sin(timeSec * 4.5 + col + row);
  const glow = mood.gateWarning * pulse;
  const runeColor = mood.nightFactor > 0.5 ? PALETTE.emberRed : PALETTE.pumpkinBright;
  const ph = s * 0.36;

  ctx.save();
  for (const post of posts) {
    const ry = post.py - ph * 0.34;
    const g = ctx.createRadialGradient(post.px, ry, 0, post.px, ry, s * 0.22);
    g.addColorStop(0, rgba(runeColor, glow * 0.55));
    g.addColorStop(1, rgba(runeColor, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(post.px, ry, s * 0.22, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = rgba(runeColor, 0.35 + glow * 0.65);
    ctx.lineWidth = Math.max(1.2, s * 0.034);
    ctx.beginPath();
    ctx.moveTo(post.px, ry - s * 0.075);
    ctx.lineTo(post.px + s * 0.05, ry);
    ctx.lineTo(post.px, ry + s * 0.075);
    ctx.lineTo(post.px - s * 0.05, ry);
    ctx.closePath();
    ctx.stroke();
  }
  ctx.restore();
}

export function drawGateArch(
  ctx: CanvasRenderingContext2D,
  tile: Tile,
  x: number,
  y: number,
  s: number,
  timeSec: number,
  mood: TimeMood,
): void {
  const { col, row } = tile;
  const isSideGate = col === 0 || col === COLS - 1;
  const posts = isSideGate
    ? [
        { px: x + s * 0.5, py: y + s * 0.18 },
        { px: x + s * 0.5, py: y + s * 0.84 },
      ]
    : [
        { px: x + s * 0.18, py: y + s * 0.56 },
        { px: x + s * 0.82, py: y + s * 0.56 },
      ];

  const warnPulse = mood.gateWarning > 0 ? 0.55 + 0.45 * Math.sin(timeSec * 4.5 + col + row) : 0;
  const runeGlow = mood.gateWarning * warnPulse;
  const runeColor = mood.nightFactor > 0.5 ? PALETTE.emberRed : PALETTE.pumpkinBright;

  for (const post of posts) {
    drawGroundShadow(ctx, post.px, post.py + s * 0.08, s * 0.18, s * 0.09, 0.4);

    // Stone pillar base
    const pw = s * 0.24;
    const ph = s * 0.36;
    roundedRectPath(ctx, post.px - pw * 0.5, post.py - ph * 0.72, pw, ph, s * 0.05);
    ctx.fillStyle = PALETTE.stoneDark;
    ctx.fill();

    roundedRectPath(ctx, post.px - pw * 0.46, post.py - ph * 0.76, pw * 0.92, ph * 0.9, s * 0.05);
    ctx.fillStyle = PALETTE.stoneBase;
    ctx.fill();

    // Stone cap & moss accent
    roundedRectPath(ctx, post.px - pw * 0.58, post.py - ph * 0.84, pw * 1.16, ph * 0.24, s * 0.04);
    ctx.fillStyle = PALETTE.stoneLight;
    ctx.fill();

    ctx.fillStyle = PALETTE.stoneMoss;
    ctx.beginPath();
    ctx.arc(post.px - pw * 0.25, post.py - ph * 0.78, s * 0.055, 0, Math.PI * 2);
    ctx.arc(post.px + pw * 0.15, post.py - ph * 0.82, s * 0.042, 0, Math.PI * 2);
    ctx.fill();

    // Carved warning rune on stone face
    ctx.save();
    ctx.strokeStyle = runeGlow > 0.02 ? rgba(runeColor, 0.35 + runeGlow * 0.65) : rgba(PALETTE.stoneDark, 0.65);
    ctx.lineWidth = Math.max(1.2, s * 0.036);
    if (runeGlow > 0.02) {
      ctx.shadowColor = runeColor;
      ctx.shadowBlur = s * 0.22 * runeGlow;
    }
    const ry = post.py - ph * 0.34;
    ctx.beginPath();
    ctx.moveTo(post.px, ry - s * 0.075);
    ctx.lineTo(post.px + s * 0.05, ry);
    ctx.lineTo(post.px, ry + s * 0.075);
    ctx.lineTo(post.px - s * 0.05, ry);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  // Subtle glowing ground chevron pointing inward during Dusk/Night warning
  if (runeGlow > 0.05) {
    const cx = x + s * 0.5;
    const cy = y + s * 0.5;
    const ang =
      row === 0 ? Math.PI / 2 : row === ROWS - 1 ? -Math.PI / 2 : col === 0 ? 0 : Math.PI;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    ctx.strokeStyle = rgba(runeColor, runeGlow * 0.55);
    ctx.lineWidth = Math.max(1.5, s * 0.05);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-s * 0.1, -s * 0.14);
    ctx.lineTo(s * 0.08, 0);
    ctx.lineTo(-s * 0.1, s * 0.14);
    ctx.stroke();
    ctx.restore();
  }
}

// =============================================================================
// 3. OBSTACLES (Wood Log, Mossy Boulder, Wild Bramble)
// =============================================================================

export function drawObstacle(
  ctx: CanvasRenderingContext2D,
  obstacle: ObstacleInstance,
  x: number,
  y: number,
  s: number,
  col: number,
  row: number,
  timeSec: number,
): void {
  const cx = x + s * 0.5;
  const cy = y + s * 0.56;
  const damaged = obstacle.hp < obstacle.maxHp;

  if (obstacle.type === 'wood') {
    drawGroundShadow(ctx, cx, cy + s * 0.14, s * 0.38, s * 0.14, 0.36);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((hash2d(col, row) - 0.5) * 0.24);

    // Log cylinder body
    roundedRectPath(ctx, -s * 0.34, -s * 0.16, s * 0.66, s * 0.3, s * 0.12);
    ctx.fillStyle = PALETTE.timberDark;
    ctx.fill();

    roundedRectPath(ctx, -s * 0.34, -s * 0.16, s * 0.64, s * 0.22, s * 0.1);
    ctx.fillStyle = PALETTE.timberBase;
    ctx.fill();

    // Bark streaks
    ctx.strokeStyle = rgba(PALETTE.timberLight, 0.45);
    ctx.lineWidth = Math.max(1, s * 0.025);
    ctx.beginPath();
    ctx.moveTo(-s * 0.2, -s * 0.06);
    ctx.lineTo(s * 0.06, -s * 0.07);
    ctx.moveTo(-s * 0.12, s * 0.04);
    ctx.lineTo(s * 0.14, s * 0.03);
    ctx.stroke();

    // Cut wood-grain ring face on right end
    ctx.fillStyle = '#d4a373';
    ctx.beginPath();
    ctx.ellipse(s * 0.28, -s * 0.01, s * 0.09, s * 0.14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = PALETTE.timberBase;
    ctx.lineWidth = Math.max(1, s * 0.024);
    ctx.beginPath();
    ctx.ellipse(s * 0.28, -s * 0.01, s * 0.05, s * 0.08, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Moss patch on top
    ctx.fillStyle = PALETTE.stoneMoss;
    ctx.beginPath();
    ctx.ellipse(-s * 0.12, -s * 0.15, s * 0.13, s * 0.06, -0.1, 0, Math.PI * 2);
    ctx.fill();

    // Axe chop notch when damaged
    if (damaged) {
      ctx.fillStyle = '#e7c294';
      ctx.beginPath();
      ctx.moveTo(-s * 0.05, -s * 0.16);
      ctx.lineTo(s * 0.04, -s * 0.02);
      ctx.lineTo(s * 0.12, -s * 0.16);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = PALETTE.timberDark;
      ctx.lineWidth = Math.max(1, s * 0.025);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (obstacle.type === 'stone') {
    drawGroundShadow(ctx, cx, cy + s * 0.16, s * 0.36, s * 0.15, 0.38);

    // Faceted mossy boulder
    ctx.save();
    ctx.translate(cx, cy);
    ctx.beginPath();
    ctx.moveTo(-s * 0.33, s * 0.12);
    ctx.lineTo(-s * 0.3, -s * 0.12);
    ctx.lineTo(-s * 0.08, -s * 0.28);
    ctx.lineTo(s * 0.2, -s * 0.22);
    ctx.lineTo(s * 0.34, 0);
    ctx.lineTo(s * 0.26, s * 0.18);
    ctx.lineTo(-s * 0.16, s * 0.2);
    ctx.closePath();
    ctx.fillStyle = PALETTE.stoneBase;
    ctx.fill();

    // Dark lower bevel facet
    ctx.beginPath();
    ctx.moveTo(-s * 0.33, s * 0.12);
    ctx.lineTo(0, s * 0.02);
    ctx.lineTo(s * 0.34, 0);
    ctx.lineTo(s * 0.26, s * 0.18);
    ctx.lineTo(-s * 0.16, s * 0.2);
    ctx.closePath();
    ctx.fillStyle = PALETTE.stoneDark;
    ctx.fill();

    // Upper light bevel facet
    ctx.beginPath();
    ctx.moveTo(-s * 0.3, -s * 0.12);
    ctx.lineTo(-s * 0.08, -s * 0.28);
    ctx.lineTo(s * 0.2, -s * 0.22);
    ctx.lineTo(s * 0.04, -s * 0.04);
    ctx.closePath();
    ctx.fillStyle = rgba(PALETTE.stoneLight, 0.72);
    ctx.fill();

    // Moss cap
    ctx.fillStyle = PALETTE.stoneMoss;
    ctx.beginPath();
    ctx.ellipse(-s * 0.07, -s * 0.21, s * 0.14, s * 0.065, -0.18, 0, Math.PI * 2);
    ctx.fill();

    // Glowing amber mineral fleck
    const glint = 0.65 + 0.35 * Math.sin(timeSec * 3.2 + col * 2 + row);
    ctx.fillStyle = rgba(PALETTE.hearthGold, glint);
    drawFourPointStar(ctx, s * 0.12, -s * 0.04, s * 0.065, s * 0.025, 0.4);
    ctx.fill();

    // Cracks when damaged
    if (damaged) {
      ctx.strokeStyle = PALETTE.shadow;
      ctx.lineWidth = Math.max(1.2, s * 0.036);
      ctx.beginPath();
      ctx.moveTo(-s * 0.12, -s * 0.16);
      ctx.lineTo(-s * 0.02, -s * 0.02);
      ctx.lineTo(-s * 0.11, s * 0.1);
      ctx.moveTo(-s * 0.02, -s * 0.02);
      ctx.lineTo(s * 0.14, s * 0.06);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  // Bramble thicket
  drawGroundShadow(ctx, cx, cy + s * 0.15, s * 0.36, s * 0.15, 0.34);
  const sway = Math.sin(timeSec * 2.2 + col * 1.4 + row) * s * 0.02;

  ctx.save();
  ctx.translate(cx + sway, cy);

  // Tangled dark plum/green bush mass
  const puffs = [
    { px: -0.17, py: 0.04, r: 0.18, c: '#33243f' },
    { px: 0.16, py: 0.06, r: 0.17, c: '#2e3e37' },
    { px: 0, py: -0.09, r: 0.2, c: '#483057' },
    { px: -0.08, py: -0.01, r: 0.15, c: '#3c5942' },
  ];
  for (const p of puffs) {
    ctx.fillStyle = p.c;
    ctx.beginPath();
    ctx.arc(s * p.px, s * p.py, s * p.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Coiled thorny vines
  ctx.strokeStyle = PALETTE.brambleViolet;
  ctx.lineWidth = Math.max(1.4, s * 0.042);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0, -s * 0.02, s * 0.22, 0.3, Math.PI * 1.65);
  ctx.stroke();

  ctx.strokeStyle = PALETTE.brambleVine;
  ctx.lineWidth = Math.max(1.2, s * 0.032);
  ctx.beginPath();
  ctx.arc(s * 0.04, s * 0.03, s * 0.16, Math.PI * 0.9, Math.PI * 2.2);
  ctx.stroke();

  // Sharp thorns
  ctx.fillStyle = '#d4b2d8';
  const thorns = [
    [-0.22, -0.08],
    [0.2, -0.12],
    [0.18, 0.11],
    [-0.12, 0.14],
  ];
  for (const [tx, ty] of thorns) {
    ctx.beginPath();
    ctx.arc(s * tx, s * ty, s * 0.025, 0, Math.PI * 2);
    ctx.fill();
  }

  // Bright autumn berries
  const berries = [
    [-0.11, -0.06, PALETTE.autumnOrange],
    [0.09, -0.11, PALETTE.autumnRed],
    [0.04, 0.05, PALETTE.autumnGold],
    [-0.06, 0.09, PALETTE.autumnRed],
  ] as const;
  for (const [bx, by, colr] of berries) {
    ctx.fillStyle = colr;
    ctx.beginPath();
    ctx.arc(s * bx, s * by, s * 0.045, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// =============================================================================
// 4. CROPS (Pumpkin, Wispberry, Boneturnip, Moonbloom)
// =============================================================================

export function drawCrop(
  ctx: CanvasRenderingContext2D,
  crop: CropInstance,
  x: number,
  y: number,
  s: number,
  col: number,
  row: number,
  timeSec: number,
  mood: TimeMood,
): void {
  const cx = x + s * 0.5;
  const cy = y + s * 0.56;
  const phase = col * 1.3 + row * 2.1;
  const mature = crop.growth >= crop.maxGrowth;
  const windSway = Math.sin(timeSec * 1.65 - col * 0.48 - row * 0.28) * s * 0.022;
  const bob = mature ? Math.sin(timeSec * 3.4 + phase) * s * 0.032 : Math.sin(timeSec * 2.0 + phase) * s * 0.012;

  // Mature Moonbloom gentle lavender slow-aura shimmer at Dusk/Night
  if (mature && crop.type === 'moonbloom' && (mood.duskFactor > 0.25 || mood.nightFactor > 0)) {
    const shimmer = 0.5 + 0.5 * Math.sin(timeSec * 2.6 + phase);
    ctx.save();
    ctx.strokeStyle = rgba(PALETTE.moonBlue, 0.18 + shimmer * 0.14);
    ctx.lineWidth = Math.max(1, s * 0.03);
    ctx.setLineDash([s * 0.12, s * 0.12]);
    ctx.beginPath();
    ctx.arc(cx, y + s * 0.5, s * 1.58, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Pulsing golden ready-to-harvest ring!
  if (mature) {
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * 4.2 + phase);
    ctx.save();
    ctx.strokeStyle = rgba(PALETTE.hearthGold, 0.5 + pulse * 0.42);
    ctx.lineWidth = Math.max(1.5, s * 0.05);
    ctx.beginPath();
    ctx.ellipse(cx, cy + s * 0.08, s * (0.34 + pulse * 0.045), s * (0.18 + pulse * 0.025), 0, 0, Math.PI * 2);
    ctx.stroke();

    const aura = ctx.createRadialGradient(cx, cy, 0, cx, cy, s * 0.42);
    aura.addColorStop(0, rgba(PALETTE.hearthGold, 0.24 + pulse * 0.14));
    aura.addColorStop(1, rgba(PALETTE.hearthGold, 0));
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, cy, s * 0.42, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawGroundShadow(ctx, cx, cy + s * 0.12, s * (mature ? 0.28 : 0.18), s * 0.1, 0.3);

  ctx.save();
  ctx.translate(cx + windSway, cy + bob);

  if (crop.type === 'pumpkin') {
    if (crop.growth === 0) {
      // Tender sprout
      ctx.strokeStyle = '#5da35a';
      ctx.lineWidth = Math.max(1.5, s * 0.05);
      ctx.beginPath();
      ctx.moveTo(0, s * 0.08);
      ctx.quadraticCurveTo(0, -s * 0.04, -s * 0.02, -s * 0.1);
      ctx.stroke();

      ctx.fillStyle = '#75c46b';
      ctx.beginPath();
      ctx.ellipse(-s * 0.09, -s * 0.08, s * 0.09, s * 0.05, -0.5, 0, Math.PI * 2);
      ctx.ellipse(s * 0.08, -s * 0.09, s * 0.09, s * 0.05, 0.45, 0, Math.PI * 2);
      ctx.fill();
    } else if (crop.growth === 1) {
      // Mid-growth vine + green-orange baby gourd
      ctx.fillStyle = '#4e8a4f';
      ctx.beginPath();
      ctx.ellipse(-s * 0.16, s * 0.04, s * 0.13, s * 0.08, -0.3, 0, Math.PI * 2);
      ctx.ellipse(s * 0.16, s * 0.03, s * 0.13, s * 0.08, 0.35, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#c48332';
      ctx.beginPath();
      ctx.ellipse(0, -s * 0.02, s * 0.15, s * 0.12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#5c9653';
      ctx.fillRect(-s * 0.025, -s * 0.17, s * 0.05, s * 0.07);
    } else {
      // Plump ribbed glowing Cinder Pumpkin!
      ctx.fillStyle = '#427844';
      ctx.beginPath();
      ctx.ellipse(-s * 0.22, s * 0.08, s * 0.14, s * 0.08, -0.35, 0, Math.PI * 2);
      ctx.ellipse(s * 0.22, s * 0.08, s * 0.14, s * 0.08, 0.35, 0, Math.PI * 2);
      ctx.fill();

      // Side ribs
      ctx.fillStyle = PALETTE.pumpkinDeep;
      ctx.beginPath();
      ctx.ellipse(-s * 0.13, -s * 0.02, s * 0.14, s * 0.18, 0, 0, Math.PI * 2);
      ctx.ellipse(s * 0.13, -s * 0.02, s * 0.14, s * 0.18, 0, 0, Math.PI * 2);
      ctx.fill();

      // Mid ribs
      ctx.fillStyle = PALETTE.pumpkinMid;
      ctx.beginPath();
      ctx.ellipse(-s * 0.08, -s * 0.02, s * 0.12, s * 0.19, 0, 0, Math.PI * 2);
      ctx.ellipse(s * 0.08, -s * 0.02, s * 0.12, s * 0.19, 0, 0, Math.PI * 2);
      ctx.fill();

      // Glowing center rib
      ctx.fillStyle = PALETTE.pumpkinBright;
      ctx.beginPath();
      ctx.ellipse(0, -s * 0.02, s * 0.11, s * 0.2, 0, 0, Math.PI * 2);
      ctx.fill();

      // Warm highlight sheen
      ctx.fillStyle = rgba(PALETTE.hearthGold, 0.55);
      ctx.beginPath();
      ctx.ellipse(-s * 0.04, -s * 0.08, s * 0.045, s * 0.08, -0.15, 0, Math.PI * 2);
      ctx.fill();

      // Curly stem
      ctx.strokeStyle = '#5c462e';
      ctx.lineWidth = Math.max(2, s * 0.06);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.18);
      ctx.quadraticCurveTo(s * 0.02, -s * 0.29, s * 0.1, -s * 0.27);
      ctx.stroke();
    }
  } else if (crop.type === 'wispberry') {
    if (crop.growth === 0) {
      ctx.fillStyle = '#3a666b';
      ctx.beginPath();
      ctx.ellipse(-s * 0.08, -s * 0.04, s * 0.08, s * 0.055, -0.4, 0, Math.PI * 2);
      ctx.ellipse(s * 0.08, -s * 0.05, s * 0.08, s * 0.055, 0.4, 0, Math.PI * 2);
      ctx.fill();
    } else if (crop.growth === 1) {
      ctx.fillStyle = '#2d4f57';
      ctx.beginPath();
      ctx.arc(-s * 0.1, -s * 0.02, s * 0.13, 0, Math.PI * 2);
      ctx.arc(s * 0.1, -s * 0.01, s * 0.12, 0, Math.PI * 2);
      ctx.arc(0, -s * 0.11, s * 0.14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = rgba(PALETTE.spectralMint, 0.55);
      ctx.beginPath();
      ctx.arc(-s * 0.06, -s * 0.09, s * 0.035, 0, Math.PI * 2);
      ctx.arc(s * 0.08, -s * 0.04, s * 0.035, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Mature glowing Wisp Berry bush
      ctx.fillStyle = '#2c294a';
      ctx.beginPath();
      ctx.arc(-s * 0.14, 0, s * 0.16, 0, Math.PI * 2);
      ctx.arc(s * 0.14, 0, s * 0.16, 0, Math.PI * 2);
      ctx.arc(0, -s * 0.12, s * 0.19, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#3c4d63';
      ctx.beginPath();
      ctx.arc(-s * 0.06, -s * 0.1, s * 0.13, 0, Math.PI * 2);
      ctx.arc(s * 0.08, -s * 0.06, s * 0.12, 0, Math.PI * 2);
      ctx.fill();

      // Glowing ghostly berries
      const berries = [
        [-0.13, -0.02],
        [0.12, -0.04],
        [0, -0.17],
        [-0.03, 0.04],
        [0.07, -0.13],
      ];
      for (const [bx, by] of berries) {
        ctx.fillStyle = rgba(PALETTE.spectralMint, 0.32);
        ctx.beginPath();
        ctx.arc(s * bx, s * by, s * 0.085, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = PALETTE.spectralMint;
        ctx.beginPath();
        ctx.arc(s * bx, s * by, s * 0.048, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = PALETTE.white;
        ctx.beginPath();
        ctx.arc(s * bx - s * 0.015, s * by - s * 0.015, s * 0.016, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (crop.type === 'boneturnip') {
    if (crop.growth === 0) {
      ctx.fillStyle = '#8cc98a';
      ctx.beginPath();
      ctx.moveTo(0, s * 0.04);
      ctx.lineTo(-s * 0.1, -s * 0.13);
      ctx.lineTo(-s * 0.02, -s * 0.08);
      ctx.lineTo(0, -s * 0.16);
      ctx.lineTo(s * 0.04, -s * 0.08);
      ctx.lineTo(s * 0.1, -s * 0.12);
      ctx.closePath();
      ctx.fill();
    } else if (crop.growth === 1) {
      ctx.fillStyle = '#dfd9c7';
      ctx.beginPath();
      ctx.arc(0, s * 0.04, s * 0.11, Math.PI, 0);
      ctx.fill();

      ctx.fillStyle = '#5eb066';
      ctx.beginPath();
      ctx.ellipse(-s * 0.09, -s * 0.12, s * 0.06, s * 0.13, -0.4, 0, Math.PI * 2);
      ctx.ellipse(s * 0.09, -s * 0.12, s * 0.06, s * 0.13, 0.4, 0, Math.PI * 2);
      ctx.ellipse(0, -s * 0.15, s * 0.055, s * 0.14, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Chunky pearlescent ivory Bone Turnip bulging from loam
      ctx.fillStyle = '#4ea35c';
      ctx.beginPath();
      ctx.ellipse(-s * 0.13, -s * 0.2, s * 0.07, s * 0.15, -0.5, 0, Math.PI * 2);
      ctx.ellipse(s * 0.13, -s * 0.2, s * 0.07, s * 0.15, 0.5, 0, Math.PI * 2);
      ctx.ellipse(0, -s * 0.24, s * 0.065, s * 0.16, 0, 0, Math.PI * 2);
      ctx.fill();

      // Bulbous ivory root
      ctx.fillStyle = '#f2ebd9';
      ctx.beginPath();
      ctx.ellipse(0, -s * 0.01, s * 0.2, s * 0.18, 0, 0, Math.PI * 2);
      ctx.fill();

      // Lavender-violet root crown blush
      ctx.fillStyle = rgba(PALETTE.brambleViolet, 0.35);
      ctx.beginPath();
      ctx.ellipse(0, -s * 0.1, s * 0.16, s * 0.07, 0, 0, Math.PI * 2);
      ctx.fill();

      // Cute cozy skull-like dimples
      ctx.fillStyle = '#564761';
      ctx.beginPath();
      ctx.arc(-s * 0.06, 0, s * 0.032, 0, Math.PI * 2);
      ctx.arc(s * 0.06, 0, s * 0.032, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#8b7999';
      ctx.fillRect(-s * 0.025, s * 0.06, s * 0.05, s * 0.024);
    }
  } else {
    // Moonbloom
    if (crop.growth === 0) {
      ctx.strokeStyle = '#6f85a8';
      ctx.lineWidth = Math.max(1.5, s * 0.045);
      ctx.beginPath();
      ctx.moveTo(0, s * 0.08);
      ctx.quadraticCurveTo(-s * 0.04, -s * 0.05, s * 0.03, -s * 0.12);
      ctx.stroke();

      ctx.fillStyle = PALETTE.moonLavender;
      ctx.beginPath();
      ctx.ellipse(s * 0.03, -s * 0.14, s * 0.065, s * 0.085, 0.2, 0, Math.PI * 2);
      ctx.fill();
    } else if (crop.growth === 1) {
      ctx.strokeStyle = '#6f9ec4';
      ctx.lineWidth = Math.max(1.8, s * 0.05);
      ctx.beginPath();
      ctx.moveTo(0, s * 0.1);
      ctx.quadraticCurveTo(-s * 0.06, -s * 0.04, 0, -s * 0.18);
      ctx.stroke();

      ctx.fillStyle = '#527c8c';
      ctx.beginPath();
      ctx.ellipse(-s * 0.11, 0, s * 0.1, s * 0.05, -0.45, 0, Math.PI * 2);
      ctx.ellipse(s * 0.11, 0, s * 0.1, s * 0.05, 0.45, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = PALETTE.moonLavender;
      ctx.beginPath();
      ctx.ellipse(-s * 0.06, -s * 0.18, s * 0.075, s * 0.11, -0.3, 0, Math.PI * 2);
      ctx.ellipse(s * 0.06, -s * 0.18, s * 0.075, s * 0.11, 0.3, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Mature luminous crescent Moonbloom
      ctx.strokeStyle = '#6da6c7';
      ctx.lineWidth = Math.max(2, s * 0.055);
      ctx.beginPath();
      ctx.moveTo(0, s * 0.12);
      ctx.quadraticCurveTo(-s * 0.05, -s * 0.04, 0, -s * 0.14);
      ctx.stroke();

      ctx.fillStyle = '#497385';
      ctx.beginPath();
      ctx.ellipse(-s * 0.15, s * 0.04, s * 0.13, s * 0.06, -0.4, 0, Math.PI * 2);
      ctx.ellipse(s * 0.15, s * 0.04, s * 0.13, s * 0.06, 0.4, 0, Math.PI * 2);
      ctx.fill();

      // Radiant petals
      for (let i = 0; i < 6; i++) {
        const ang = (i * Math.PI) / 3 + Math.sin(timeSec * 1.5 + phase) * 0.08;
        ctx.save();
        ctx.translate(0, -s * 0.14);
        ctx.rotate(ang);
        ctx.fillStyle = i % 2 === 0 ? PALETTE.moonLavender : PALETTE.moonBlue;
        ctx.beginPath();
        ctx.ellipse(0, -s * 0.13, s * 0.068, s * 0.13, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Luminous golden-white lunar stamen
      ctx.fillStyle = PALETTE.hearthCore;
      ctx.beginPath();
      ctx.arc(0, -s * 0.14, s * 0.075, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();

  // Floating golden sparkle orbiting mature crops
  if (mature) {
    const orbit = timeSec * 2.5 + phase;
    const spX = cx + Math.cos(orbit) * s * 0.28;
    const spY = cy - s * 0.24 + Math.sin(orbit * 1.6) * s * 0.08;
    const twinkle = 0.65 + 0.35 * Math.sin(timeSec * 6.5 + phase);
    ctx.save();
    ctx.fillStyle = rgba(PALETTE.hearthCore, twinkle);
    drawFourPointStar(ctx, spX, spY, s * 0.085 * twinkle, s * 0.03, orbit * 0.4);
    ctx.fill();
    ctx.restore();
  }
}

// =============================================================================
// 5. THE COZY STORYBOOK CABIN (driven dynamically by CABIN_BOUNDS)
// =============================================================================

export function getCabinChimneyWorldPos(level: number): { x: number; y: number } {
  return {
    x: CABIN_BOUNDS.minCol + (level >= 3 ? 2.44 : 2.42),
    y: CABIN_BOUNDS.minRow - (level >= 3 ? 0.26 : 0.16),
  };
}

export function drawCabin(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  originX: number,
  originY: number,
  s: number,
  timeSec: number,
): void {
  const level = clamp(state.cabin.level, 1, 4);
  const warmthRatio = clamp(state.cabin.warmth / Math.max(1, state.cabin.maxWarmth), 0, 1);
  const flicker = 0.92 + 0.08 * Math.sin(timeSec * 7.2) + 0.04 * Math.sin(timeSec * 15.8);
  const glowPower = clamp(0.28 + warmthRatio * 0.72, 0.2, 1.0) * flicker;

  // Cabin spans CABIN_BOUNDS (3x2 tiles)
  const left = originX + CABIN_BOUNDS.minCol * s;
  const top = originY + CABIN_BOUNDS.minRow * s;
  const w = (CABIN_BOUNDS.maxCol - CABIN_BOUNDS.minCol) * s;
  const h = (CABIN_BOUNDS.maxRow - CABIN_BOUNDS.minRow) * s;
  const cx = left + w * 0.5;
  const bottom = top + h;

  ctx.save();

  // Tier 4 Radiant Golden Hearth Sanctuary Ground Aura
  if (level >= 4) {
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * 2.5);
    const auraR = s * (1.85 + pulse * 0.14);
    const aura = ctx.createRadialGradient(cx, top + h * 0.58, s * 0.6, cx, top + h * 0.58, auraR);
    aura.addColorStop(0, rgba(PALETTE.hearthGold, 0.22 * glowPower));
    aura.addColorStop(0.6, rgba(PALETTE.hearthWarm, 0.12 * glowPower));
    aura.addColorStop(1, rgba(PALETTE.hearthWarm, 0));
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, top + h * 0.58, auraR, 0, Math.PI * 2);
    ctx.fill();

    // Subtle sacred gold rune circle under Tier 4 sanctuary
    ctx.strokeStyle = rgba(PALETTE.hearthGold, (0.22 + pulse * 0.15) * glowPower);
    ctx.lineWidth = Math.max(1.2, s * 0.035);
    ctx.beginPath();
    ctx.ellipse(cx, bottom - s * 0.08, s * 1.56, s * 0.55, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Grounding contact shadow
  drawGroundShadow(ctx, cx, bottom + s * 0.03, w * 0.5, s * 0.28, 0.44);

  // Warm hearth light spill onto front porch & steps
  const spill = ctx.createRadialGradient(cx, bottom - s * 0.1, s * 0.1, cx, bottom + s * 0.1, s * 1.25);
  spill.addColorStop(0, rgba(PALETTE.candleAmber, 0.36 * glowPower));
  spill.addColorStop(1, rgba(PALETTE.hearthWarm, 0));
  ctx.fillStyle = spill;
  ctx.beginPath();
  ctx.ellipse(cx, bottom + s * 0.04, s * 1.2, s * 0.55, 0, 0, Math.PI * 2);
  ctx.fill();

  // Porch deck & wooden front steps
  const porchX = left + s * 0.24;
  const porchW = w - s * 0.48;
  const porchY = bottom - s * 0.34;
  roundedRectPath(ctx, porchX, porchY, porchW, s * 0.28, s * 0.05);
  ctx.fillStyle = PALETTE.porchShadow;
  ctx.fill();
  roundedRectPath(ctx, porchX, porchY - s * 0.04, porchW, s * 0.26, s * 0.05);
  ctx.fillStyle = PALETTE.porchWood;
  ctx.fill();

  // Porch plank seams
  ctx.strokeStyle = rgba(PALETTE.timberDark, 0.45);
  ctx.lineWidth = Math.max(1, s * 0.02);
  for (let i = 1; i <= 5; i++) {
    const px = porchX + (porchW * i) / 6;
    ctx.beginPath();
    ctx.moveTo(px, porchY - s * 0.04);
    ctx.lineTo(px, porchY + s * 0.22);
    ctx.stroke();
  }

  // Two cozy wooden front steps leading to porch path (4,6)
  roundedRectPath(ctx, cx - s * 0.42, bottom - s * 0.1, s * 0.84, s * 0.13, s * 0.03);
  ctx.fillStyle = PALETTE.timberLight;
  ctx.fill();
  roundedRectPath(ctx, cx - s * 0.38, bottom + s * 0.02, s * 0.76, s * 0.11, s * 0.03);
  ctx.fillStyle = PALETTE.timberBase;
  ctx.fill();

  // Main Cabin Walls
  const wallX = left + s * 0.28;
  const wallW = w - s * 0.56;
  const wallY = top + s * 0.74;
  const wallH = s * 0.96;

  // Stone foundation trim for Lv 3+
  roundedRectPath(ctx, wallX, wallY, wallW, wallH, s * 0.04);
  ctx.fillStyle = level >= 3 ? '#5e4033' : PALETTE.timberBase;
  ctx.fill();

  // Horizontal warm timber planks
  ctx.strokeStyle = rgba(PALETTE.timberDark, 0.52);
  ctx.lineWidth = Math.max(1, s * 0.024);
  for (let i = 1; i <= 4; i++) {
    const py = wallY + (wallH * i) / 5;
    ctx.beginPath();
    ctx.moveTo(wallX + s * 0.03, py);
    ctx.lineTo(wallX + wallW - s * 0.03, py);
    ctx.stroke();
  }

  // Vertical corner beams & Tier 4 Twin Stone Sanctuary Eaves/Buttresses
  if (level >= 4) {
    // Stone sanctuary pillars flanking walls
    for (const side of [-1, 1]) {
      const bx = side < 0 ? wallX - s * 0.06 : wallX + wallW - s * 0.14;
      roundedRectPath(ctx, bx, wallY - s * 0.04, s * 0.2, wallH + s * 0.06, s * 0.04);
      ctx.fillStyle = PALETTE.stoneBase;
      ctx.fill();
      ctx.fillStyle = PALETTE.stoneLight;
      ctx.fillRect(bx + s * 0.03, wallY, s * 0.06, wallH - s * 0.04);
      // Tiny golden lantern sconce on each buttress
      ctx.fillStyle = rgba(PALETTE.hearthGold, glowPower);
      ctx.beginPath();
      ctx.arc(bx + s * 0.1, wallY + wallH * 0.45, s * 0.055, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    ctx.fillStyle = PALETTE.timberDark;
    ctx.fillRect(wallX, wallY, s * 0.1, wallH);
    ctx.fillRect(wallX + wallW - s * 0.1, wallY, s * 0.1, wallH);
  }

  // Stone foundation masonry band at base (Lv 3+)
  if (level >= 3) {
    ctx.fillStyle = PALETTE.stoneDark;
    ctx.fillRect(wallX, wallY + wallH - s * 0.18, wallW, s * 0.18);
    ctx.fillStyle = PALETTE.stoneBase;
    for (let i = 0; i < 7; i++) {
      ctx.fillRect(wallX + s * 0.04 + i * (wallW / 7.2), wallY + wallH - s * 0.15, wallW / 8.6, s * 0.12);
    }
  }

  // Front Door (centered)
  const doorW = s * 0.44;
  const doorH = s * 0.66;
  const doorX = cx - doorW * 0.5;
  const doorY = wallY + wallH - doorH;

  // Door frame
  roundedRectPath(ctx, doorX - s * 0.04, doorY - s * 0.04, doorW + s * 0.08, doorH + s * 0.04, s * 0.12);
  ctx.fillStyle = PALETTE.timberDark;
  ctx.fill();

  // Arched cozy wooden door
  ctx.beginPath();
  ctx.moveTo(doorX, doorY + doorH);
  ctx.lineTo(doorX, doorY + doorW * 0.45);
  ctx.arc(cx, doorY + doorW * 0.45, doorW * 0.5, Math.PI, 0);
  ctx.lineTo(doorX + doorW, doorY + doorH);
  ctx.closePath();
  ctx.fillStyle = '#54301d';
  ctx.fill();

  // Warm keyhole / transoms glow peeking through door window
  const windowColor = lerpHex(PALETTE.pumpkinMid, PALETTE.hearthCore, warmthRatio * 0.85);
  ctx.fillStyle = rgba(windowColor, clamp(glowPower, 0.35, 1));
  ctx.beginPath();
  ctx.arc(cx, doorY + doorW * 0.44, s * 0.095, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = PALETTE.timberDark;
  ctx.lineWidth = Math.max(1, s * 0.025);
  ctx.stroke();

  // Brass doorknob
  ctx.fillStyle = PALETTE.brassGold;
  ctx.beginPath();
  ctx.arc(doorX + doorW * 0.78, doorY + doorH * 0.58, s * 0.036, 0, Math.PI * 2);
  ctx.fill();

  // Left & Right Glowing Paned Windows
  const drawPanedWindow = (wx: number, wy: number, ww: number, wh: number) => {
    // Warm outer halo
    const wg = ctx.createRadialGradient(wx + ww * 0.5, wy + wh * 0.5, 0, wx + ww * 0.5, wy + wh * 0.5, ww * 1.15);
    wg.addColorStop(0, rgba(PALETTE.candleAmber, 0.42 * glowPower));
    wg.addColorStop(1, rgba(PALETTE.candleAmber, 0));
    ctx.fillStyle = wg;
    ctx.beginPath();
    ctx.arc(wx + ww * 0.5, wy + wh * 0.5, ww * 1.15, 0, Math.PI * 2);
    ctx.fill();

    // Shutters
    ctx.fillStyle = level >= 3 ? '#3b2e52' : '#3a4f41';
    ctx.fillRect(wx - s * 0.09, wy, s * 0.08, wh);
    ctx.fillRect(wx + ww + s * 0.01, wy, s * 0.08, wh);

    // Frame
    roundedRectPath(ctx, wx - s * 0.025, wy - s * 0.025, ww + s * 0.05, wh + s * 0.05, s * 0.04);
    ctx.fillStyle = PALETTE.timberDark;
    ctx.fill();

    // Glowing glass
    roundedRectPath(ctx, wx, wy, ww, wh, s * 0.03);
    ctx.fillStyle = rgba(windowColor, clamp(0.32 + glowPower * 0.68, 0.32, 1));
    ctx.fill();

    // Inner hearth reflection
    ctx.fillStyle = rgba(PALETTE.hearthCore, 0.55 * glowPower);
    ctx.fillRect(wx + ww * 0.14, wy + wh * 0.14, ww * 0.28, wh * 0.28);

    // Mullion crossbars
    ctx.strokeStyle = PALETTE.timberDark;
    ctx.lineWidth = Math.max(1.2, s * 0.032);
    ctx.beginPath();
    ctx.moveTo(wx + ww * 0.5, wy);
    ctx.lineTo(wx + ww * 0.5, wy + wh);
    ctx.moveTo(wx, wy + wh * 0.5);
    ctx.lineTo(wx + ww, wy + wh * 0.5);
    ctx.stroke();

    // Window sill
    ctx.fillStyle = PALETTE.timberLight;
    ctx.fillRect(wx - s * 0.05, wy + wh, ww + s * 0.1, s * 0.055);
  };

  const winW = s * 0.44;
  const winH = s * 0.42;
  drawPanedWindow(wallX + s * 0.24, wallY + s * 0.26, winW, winH);
  drawPanedWindow(wallX + wallW - s * 0.24 - winW, wallY + s * 0.26, winW, winH);

  // Stone Chimney (right roof slope — sturdier at Lv 2+)
  const chimPos = getCabinChimneyWorldPos(level);
  const chimX = originX + chimPos.x * s;
  const chimTopY = originY + chimPos.y * s;
  const chimW = level >= 2 ? s * 0.34 : s * 0.28;
  const chimH = s * 0.78;

  roundedRectPath(ctx, chimX - chimW * 0.5, chimTopY, chimW, chimH, s * 0.03);
  ctx.fillStyle = PALETTE.stoneDark;
  ctx.fill();
  roundedRectPath(ctx, chimX - chimW * 0.44, chimTopY + s * 0.03, chimW * 0.88, chimH - s * 0.04, s * 0.03);
  ctx.fillStyle = PALETTE.stoneBase;
  ctx.fill();
  // Chimney stone bricks
  ctx.fillStyle = rgba(PALETTE.stoneLight, 0.5);
  ctx.fillRect(chimX - chimW * 0.38, chimTopY + s * 0.14, chimW * 0.34, s * 0.09);
  ctx.fillRect(chimX + chimW * 0.04, chimTopY + s * 0.27, chimW * 0.32, s * 0.09);
  // Chimney crown lip
  roundedRectPath(ctx, chimX - chimW * 0.62, chimTopY - s * 0.04, chimW * 1.24, s * 0.11, s * 0.03);
  ctx.fillStyle = level >= 2 ? PALETTE.stoneLight : PALETTE.stoneBase;
  ctx.fill();

  // Storybook Crooked Shingled Gable Roof
  const roofPeakY = level >= 3 ? top - s * 0.2 : top - s * 0.06;
  const roofEaveY = wallY + s * 0.1;
  const roofLeft = left + s * 0.08;
  const roofRight = left + w - s * 0.08;

  // Roof drop shadow on walls
  ctx.fillStyle = rgba(PALETTE.shadow, 0.42);
  ctx.fillRect(wallX, wallY, wallW, s * 0.14);

  // Main roof silhouette (slightly handmade crooked eaves!)
  ctx.beginPath();
  ctx.moveTo(roofLeft, roofEaveY + s * 0.04);
  ctx.quadraticCurveTo(cx - s * 0.75, top + s * 0.26, cx + s * 0.02, roofPeakY);
  ctx.quadraticCurveTo(cx + s * 0.78, top + s * 0.28, roofRight, roofEaveY + s * 0.02);
  ctx.lineTo(roofRight - s * 0.1, roofEaveY + s * 0.12);
  ctx.lineTo(roofLeft + s * 0.1, roofEaveY + s * 0.12);
  ctx.closePath();
  ctx.fillStyle = level >= 3 ? '#35264d' : PALETTE.roofMid;
  ctx.fill();

  // Layered roof shingles
  const shingleRows = 4;
  ctx.save();
  ctx.clip();
  for (let r = 0; r < shingleRows; r++) {
    const sy = lerp(roofPeakY + s * 0.2, roofEaveY, r / shingleRows);
    const colsCount = 9;
    const sw = (roofRight - roofLeft) / colsCount;
    for (let i = 0; i < colsCount; i++) {
      const sx = roofLeft + i * sw + (r % 2 === 0 ? 0 : sw * 0.45);
      const tileTint = (i + r) % 3 === 0 ? PALETTE.roofLight : PALETTE.roofDark;
      ctx.fillStyle = rgba(tileTint, 0.48);
      ctx.beginPath();
      ctx.arc(sx, sy, sw * 0.58, 0, Math.PI);
      ctx.fill();
    }
  }
  // Cozy patches of roof moss
  ctx.fillStyle = rgba(PALETTE.roofMoss, 0.7);
  ctx.beginPath();
  ctx.ellipse(left + s * 0.78, top + s * 0.56, s * 0.22, s * 0.08, -0.35, 0, Math.PI * 2);
  ctx.ellipse(left + s * 2.1, top + s * 0.64, s * 0.16, s * 0.06, 0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Gable eave fascia trim (golden ornate trim at Lv 4, violet gothic at Lv 3)
  ctx.strokeStyle = level >= 4 ? PALETTE.brassGold : level >= 3 ? '#7c649e' : PALETTE.timberLight;
  ctx.lineWidth = Math.max(2, s * 0.075);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(roofLeft, roofEaveY + s * 0.04);
  ctx.quadraticCurveTo(cx - s * 0.75, top + s * 0.26, cx + s * 0.02, roofPeakY);
  ctx.quadraticCurveTo(cx + s * 0.78, top + s * 0.28, roofRight, roofEaveY + s * 0.02);
  ctx.stroke();

  // Tier 3+: Ornate Bay Roof Dormer + Glowing Attic Window + Iron Crescent Weathervane + Dried Herb Bundles
  if (level >= 3) {
    const dormW = s * 0.76;
    const dormH = s * 0.52;
    const dormY = top + s * 0.24;

    // Dormer gable body
    ctx.fillStyle = PALETTE.timberDark;
    ctx.beginPath();
    ctx.moveTo(cx - dormW * 0.58, dormY + dormH * 0.42);
    ctx.lineTo(cx, dormY - s * 0.18);
    ctx.lineTo(cx + dormW * 0.58, dormY + dormH * 0.42);
    ctx.lineTo(cx + dormW * 0.45, dormY + dormH);
    ctx.lineTo(cx - dormW * 0.45, dormY + dormH);
    ctx.closePath();
    ctx.fill();

    // Dormer roof highlight
    ctx.strokeStyle = level >= 4 ? PALETTE.brassGold : '#8b73b0';
    ctx.lineWidth = Math.max(1.8, s * 0.055);
    ctx.beginPath();
    ctx.moveTo(cx - dormW * 0.62, dormY + dormH * 0.42);
    ctx.lineTo(cx, dormY - s * 0.2);
    ctx.lineTo(cx + dormW * 0.62, dormY + dormH * 0.42);
    ctx.stroke();

    if (level >= 4) {
      // Tier 4: Glowing Stained-Glass Pumpkin Rose Window!
      const rwR = s * 0.21;
      const rwY = dormY + dormH * 0.52;

      const rg = ctx.createRadialGradient(cx, rwY, 0, cx, rwY, rwR * 2.2);
      rg.addColorStop(0, rgba(PALETTE.hearthGold, 0.55 * glowPower));
      rg.addColorStop(1, rgba(PALETTE.pumpkinBright, 0));
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(cx, rwY, rwR * 2.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = PALETTE.brassGold;
      ctx.beginPath();
      ctx.arc(cx, rwY, rwR + s * 0.035, 0, Math.PI * 2);
      ctx.fill();

      // Stained glass radial segments (pumpkin amber & amethyst)
      for (let seg = 0; seg < 8; seg++) {
        const a0 = (seg * Math.PI) / 4;
        const a1 = ((seg + 1) * Math.PI) / 4;
        ctx.fillStyle = seg % 2 === 0 ? PALETTE.pumpkinBright : PALETTE.hearthGold;
        ctx.beginPath();
        ctx.moveTo(cx, rwY);
        ctx.arc(cx, rwY, rwR, a0, a1);
        ctx.closePath();
        ctx.fill();
      }
      // Mini pumpkin emblem in center of rose window
      ctx.fillStyle = PALETTE.hearthCore;
      ctx.beginPath();
      ctx.ellipse(cx, rwY, rwR * 0.46, rwR * 0.38, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = PALETTE.timberDark;
      ctx.lineWidth = Math.max(1, s * 0.022);
      ctx.stroke();
    } else {
      // Tier 3: Glowing arched attic window
      const aw = s * 0.28;
      const ah = s * 0.34;
      const ay = dormY + dormH * 0.36;
      ctx.beginPath();
      ctx.moveTo(cx - aw * 0.5, ay + ah);
      ctx.lineTo(cx - aw * 0.5, ay + aw * 0.5);
      ctx.arc(cx, ay + aw * 0.5, aw * 0.5, Math.PI, 0);
      ctx.lineTo(cx + aw * 0.5, ay + ah);
      ctx.closePath();
      ctx.fillStyle = rgba(windowColor, clamp(0.45 + glowPower * 0.55, 0.45, 1));
      ctx.fill();
      ctx.strokeStyle = PALETTE.timberDark;
      ctx.lineWidth = Math.max(1.2, s * 0.028);
      ctx.stroke();
    }

    // Iron Crescent Weathervane swaying gently at roof peak
    const vaneTilt = Math.sin(timeSec * 1.8) * 0.14;
    ctx.save();
    ctx.translate(cx + s * 0.02, roofPeakY);
    ctx.strokeStyle = level >= 4 ? PALETTE.brassGold : PALETTE.ironDark;
    ctx.lineWidth = Math.max(1.5, s * 0.04);
    ctx.beginPath();
    ctx.moveTo(0, s * 0.04);
    ctx.lineTo(0, -s * 0.3);
    ctx.stroke();

    ctx.translate(0, -s * 0.24);
    ctx.rotate(vaneTilt);
    ctx.beginPath();
    ctx.moveTo(-s * 0.18, 0);
    ctx.lineTo(s * 0.18, 0);
    ctx.stroke();

    // Crescent moon finial (true vector crescent so it never cuts out grass behind it!)
    drawCrescentMoon(ctx, s * 0.17, 0, s * 0.08, level >= 4 ? PALETTE.hearthGold : PALETTE.wardSilver);
    ctx.restore();

    // Dried lavender & autumn herb bundles hanging under eaves
    const herbSpots = [wallX + s * 0.16, wallX + wallW - s * 0.16];
    for (const hx of herbSpots) {
      const hy = roofEaveY + s * 0.12;
      const hSway = Math.sin(timeSec * 2.4 + hx) * s * 0.02;
      ctx.strokeStyle = '#6f855c';
      ctx.lineWidth = Math.max(1.2, s * 0.035);
      ctx.beginPath();
      ctx.moveTo(hx, hy);
      ctx.lineTo(hx + hSway, hy + s * 0.16);
      ctx.stroke();
      ctx.fillStyle = PALETTE.moonLavender;
      ctx.beginPath();
      ctx.arc(hx + hSway, hy + s * 0.16, s * 0.055, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Tier 2+: Hanging Porch String Lights + Smiling Porch Jack-o'-Lantern
  if (level >= 2) {
    const stringY = roofEaveY + s * 0.1;
    ctx.strokeStyle = PALETTE.ironDark;
    ctx.lineWidth = Math.max(1, s * 0.024);
    ctx.beginPath();
    ctx.moveTo(roofLeft + s * 0.16, stringY);
    ctx.quadraticCurveTo(cx - s * 0.65, stringY + s * 0.16, cx, stringY + s * 0.03);
    ctx.quadraticCurveTo(cx + s * 0.65, stringY + s * 0.16, roofRight - s * 0.16, stringY);
    ctx.stroke();

    const bulbs = 7;
    for (let i = 0; i < bulbs; i++) {
      const t = (i + 0.5) / bulbs;
      const bx = lerp(roofLeft + s * 0.22, roofRight - s * 0.22, t);
      const sag = Math.sin(t * Math.PI * 2) * s * 0.05;
      const by = stringY + s * 0.08 + Math.abs(sag);
      const bulbFlicker = 0.8 + 0.2 * Math.sin(timeSec * 5 + i * 1.4);
      const bColor = i % 2 === 0 ? PALETTE.hearthGold : PALETTE.pumpkinBright;

      ctx.fillStyle = rgba(bColor, 0.35 * glowPower * bulbFlicker);
      ctx.beginPath();
      ctx.arc(bx, by, s * 0.09, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = rgba(bColor, clamp(0.65 + glowPower * 0.35, 0.65, 1));
      ctx.beginPath();
      ctx.arc(bx, by, s * 0.042, 0, Math.PI * 2);
      ctx.fill();
    }

    // Lit Carved Jack-o'-Lantern sitting on right porch corner
    const jx = porchX + porchW - s * 0.26;
    const jy = porchY + s * 0.05;
    drawGroundShadow(ctx, jx, jy + s * 0.08, s * 0.14, s * 0.06, 0.35);
    ctx.fillStyle = PALETTE.pumpkinMid;
    ctx.beginPath();
    ctx.ellipse(jx, jy, s * 0.14, s * 0.115, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.pumpkinBright;
    ctx.beginPath();
    ctx.ellipse(jx, jy, s * 0.085, s * 0.11, 0, 0, Math.PI * 2);
    ctx.fill();
    // Stem
    ctx.fillStyle = '#4e6e3e';
    ctx.fillRect(jx - s * 0.02, jy - s * 0.15, s * 0.04, s * 0.05);
    // Glowing grin
    ctx.fillStyle = PALETTE.hearthCore;
    ctx.beginPath();
    ctx.arc(jx - s * 0.045, jy - s * 0.025, s * 0.022, 0, Math.PI * 2);
    ctx.arc(jx + s * 0.045, jy - s * 0.025, s * 0.022, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(jx, jy + s * 0.015, s * 0.055, 0.15, Math.PI - 0.15);
    ctx.fill();
  }

  // Gleaming Golden Harvest Trophy on the porch rail if unlocked!
  if (state.trophyUnlocked) {
    const tx = porchX + s * 0.24;
    const ty = porchY - s * 0.02;
    const shine = 0.7 + 0.3 * Math.sin(timeSec * 4.5);

    ctx.fillStyle = rgba(PALETTE.hearthGold, 0.38 * shine);
    ctx.beginPath();
    ctx.arc(tx, ty - s * 0.08, s * 0.2, 0, Math.PI * 2);
    ctx.fill();

    // Pedestal & chalice
    ctx.fillStyle = PALETTE.brassDark;
    ctx.fillRect(tx - s * 0.08, ty + s * 0.02, s * 0.16, s * 0.055);
    ctx.fillRect(tx - s * 0.028, ty - s * 0.04, s * 0.056, s * 0.07);

    // Golden pumpkin trophy cup
    ctx.fillStyle = PALETTE.hearthGold;
    ctx.beginPath();
    ctx.arc(tx, ty - s * 0.1, s * 0.095, 0, Math.PI * 2);
    ctx.fill();
    // Crown tips
    ctx.fillStyle = PALETTE.hearthCore;
    drawFourPointStar(ctx, tx - s * 0.05, ty - s * 0.17, s * 0.065 * shine, s * 0.022, timeSec);
    ctx.fill();
  }

  // Subtle Warding Incense lavender shimmer if buff active
  if (state.buffs.incenseBuff) {
    const ix = cx + s * 0.52;
    const iy = porchY;
    for (let i = 0; i < 3; i++) {
      const t = ((timeSec * 0.8 + i * 0.33) % 1);
      const wx = ix + Math.sin(t * 5 + i) * s * 0.08;
      const wy = iy - t * s * 0.45;
      ctx.fillStyle = rgba(PALETTE.moonLavender, (1 - t) * 0.55);
      ctx.beginPath();
      ctx.arc(wx, wy, s * (0.04 + t * 0.04), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

export function drawCabinHpBar(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  originX: number,
  originY: number,
  s: number,
): void {
  if (state.phase !== 'night' || state.cabin.hp >= state.cabin.maxHp) return;
  const cx = originX + CABIN_BOUNDS.centerX * s;
  const topY = originY + (CABIN_BOUNDS.minRow + 0.18) * s;
  drawMiniHpBar(ctx, cx, topY, s * 1.65, Math.max(5, s * 0.13), state.cabin.hp, state.cabin.maxHp);
}

export function drawFenceHpBar(
  ctx: CanvasRenderingContext2D,
  structure: StructureInstance,
  x: number,
  y: number,
  s: number,
): void {
  if (structure.type !== 'fence' || structure.hp >= structure.maxHp) return;
  drawMiniHpBar(ctx, x + s * 0.5, y + s * 0.06, s * 0.62, Math.max(3.5, s * 0.095), structure.hp, structure.maxHp);
}

// =============================================================================
// 6. BRAMBLE THE BLACK CAT
// =============================================================================

export function drawCat(
  ctx: CanvasRenderingContext2D,
  cat: CatState,
  zoomies: boolean,
  isNight: boolean,
  originX: number,
  originY: number,
  s: number,
  timeSec: number,
): void {
  const px = originX + cat.x * s;
  const py = originY + cat.y * s;
  const facing = cat.facingX >= 0 ? 1 : -1;
  const isMoving = Math.hypot(cat.x - cat.homeX, cat.y - cat.homeY) > 0.08;
  const trot = isMoving ? Math.abs(Math.sin(timeSec * (zoomies ? 18 : 11))) * s * 0.08 : 0;
  const breathe = Math.sin(timeSec * 3.2) * 0.04;
  const zoomActive = zoomies && isNight;

  ctx.save();

  // Electric golden zoomies speed aura during Night!
  if (zoomActive) {
    const zPulse = 0.5 + 0.5 * Math.sin(timeSec * 12);
    const zg = ctx.createRadialGradient(px, py - s * 0.1, 0, px, py - s * 0.1, s * 0.55);
    zg.addColorStop(0, rgba(PALETTE.zoomiesGold, 0.36 + zPulse * 0.2));
    zg.addColorStop(0.65, rgba(PALETTE.moonLavender, 0.18));
    zg.addColorStop(1, rgba(PALETTE.zoomiesGold, 0));
    ctx.fillStyle = zg;
    ctx.beginPath();
    ctx.arc(px, py - s * 0.1, s * 0.55, 0, Math.PI * 2);
    ctx.fill();

    // Electric zoomies ring
    ctx.strokeStyle = rgba(PALETTE.zoomiesGold, 0.65);
    ctx.lineWidth = Math.max(1.2, s * 0.038);
    ctx.beginPath();
    ctx.arc(px, py - s * 0.08, s * (0.3 + zPulse * 0.06), timeSec * 7, timeSec * 7 + Math.PI * 1.4);
    ctx.stroke();
  }

  // Happy floating rosy mood aura when recently petted
  if (cat.moodTimer > 0) {
    const moodAlpha = clamp(cat.moodTimer / 0.6, 0, 1);
    const mg = ctx.createRadialGradient(px, py - s * 0.12, 0, px, py - s * 0.12, s * 0.45);
    mg.addColorStop(0, rgba(PALETTE.catHeartPink, 0.32 * moodAlpha));
    mg.addColorStop(1, rgba(PALETTE.catHeartPink, 0));
    ctx.fillStyle = mg;
    ctx.beginPath();
    ctx.arc(px, py - s * 0.12, s * 0.45, 0, Math.PI * 2);
    ctx.fill();
  }

  drawGroundShadow(ctx, px, py + s * 0.12, s * 0.22, s * 0.09, 0.4);

  ctx.translate(px, py - trot);
  ctx.scale(facing * (1 + breathe), 1 - breathe);

  // Curled swishing fluffy black tail
  const tailWag = Math.sin(timeSec * (zoomActive ? 14 : 4.2)) * s * 0.1;
  ctx.strokeStyle = '#181426';
  ctx.lineWidth = Math.max(3, s * 0.095);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-s * 0.15, s * 0.03);
  ctx.bezierCurveTo(-s * 0.34, s * 0.02, -s * 0.36, -s * 0.22, -s * 0.22 + tailWag * 0.6, -s * 0.26 + tailWag * 0.25);
  ctx.stroke();

  // Moonlight rim on tail
  ctx.strokeStyle = rgba(PALETTE.moonLavender, 0.28);
  ctx.lineWidth = Math.max(1, s * 0.025);
  ctx.stroke();

  // Fluffy body
  ctx.fillStyle = '#191528';
  ctx.beginPath();
  ctx.ellipse(-s * 0.02, s * 0.01, s * 0.2, s * 0.15, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle moonlight highlight rim so Bramble reads cleanly at night
  ctx.strokeStyle = rgba(zoomActive ? PALETTE.zoomiesGold : '#6e6496', zoomActive ? 0.6 : 0.35);
  ctx.lineWidth = Math.max(1, s * 0.028);
  ctx.stroke();

  // Tiny paws
  ctx.fillStyle = '#252038';
  ctx.beginPath();
  ctx.ellipse(s * 0.09, s * 0.12, s * 0.055, s * 0.036, 0, 0, Math.PI * 2);
  ctx.ellipse(-s * 0.09, s * 0.12, s * 0.055, s * 0.036, 0, 0, Math.PI * 2);
  ctx.fill();

  // Cozy orange autumn neckerchief / collar bell!
  ctx.strokeStyle = PALETTE.pumpkinBright;
  ctx.lineWidth = Math.max(1.5, s * 0.048);
  ctx.beginPath();
  ctx.arc(s * 0.07, -s * 0.04, s * 0.1, 0.35, Math.PI * 0.85);
  ctx.stroke();
  ctx.fillStyle = PALETTE.hearthGold;
  ctx.beginPath();
  ctx.arc(s * 0.13, s * 0.02, s * 0.034, 0, Math.PI * 2);
  ctx.fill();

  // Round fluffy head
  const hx = s * 0.09;
  const hy = -s * 0.15;
  ctx.fillStyle = '#191528';
  ctx.beginPath();
  ctx.arc(hx, hy, s * 0.145, 0, Math.PI * 2);
  ctx.fill();

  // Pointy cat ears + dusky pink inner triangles
  const drawEar = (ex: number, tilt: number) => {
    ctx.beginPath();
    ctx.moveTo(hx + ex - s * 0.06, hy - s * 0.06);
    ctx.lineTo(hx + ex + tilt * s * 0.06, hy - s * 0.25);
    ctx.lineTo(hx + ex + s * 0.06, hy - s * 0.08);
    ctx.closePath();
    ctx.fillStyle = '#191528';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(hx + ex - s * 0.03, hy - s * 0.08);
    ctx.lineTo(hx + ex + tilt * s * 0.045, hy - s * 0.19);
    ctx.lineTo(hx + ex + s * 0.03, hy - s * 0.09);
    ctx.closePath();
    ctx.fillStyle = '#b56c86';
    ctx.fill();
  };
  drawEar(-s * 0.075, -0.5);
  drawEar(s * 0.065, 0.5);

  // Periodic adorable eye blink (every ~4.2s)
  const blinkCycle = timeSec % 4.2;
  const isBlinking = blinkCycle > 4.02;
  const isHappySquint = cat.moodTimer > 0 && !zoomActive;

  if (isBlinking || isHappySquint) {
    ctx.strokeStyle = PALETTE.hearthGold;
    ctx.lineWidth = Math.max(1.3, s * 0.034);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(hx - s * 0.03, hy - s * 0.01, s * 0.032, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(hx + s * 0.065, hy - s * 0.01, s * 0.032, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();
  } else {
    // Bright glowing amber eyes!
    ctx.fillStyle = zoomActive ? PALETTE.hearthCore : PALETTE.hearthGold;
    ctx.beginPath();
    ctx.ellipse(hx - s * 0.025, hy - s * 0.015, s * 0.036, s * 0.04, 0, 0, Math.PI * 2);
    ctx.ellipse(hx + s * 0.068, hy - s * 0.015, s * 0.036, s * 0.04, 0, 0, Math.PI * 2);
    ctx.fill();

    // Cute slit pupils
    ctx.fillStyle = '#150f1f';
    ctx.beginPath();
    ctx.ellipse(hx - s * 0.02, hy - s * 0.015, s * 0.013, s * 0.03, 0, 0, Math.PI * 2);
    ctx.ellipse(hx + s * 0.072, hy - s * 0.015, s * 0.013, s * 0.03, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Tiny pink nose
  ctx.fillStyle = PALETTE.catHeartPink;
  ctx.beginPath();
  ctx.arc(hx + s * 0.025, hy + s * 0.035, s * 0.02, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();

  // Floating bobbing heart above Bramble when petted!
  if (cat.moodTimer > 0) {
    const heartBob = Math.sin(timeSec * 5.2) * s * 0.05;
    const heartAlpha = clamp(cat.moodTimer / 0.5, 0, 1);
    drawHeart(ctx, px, py - s * 0.52 + heartBob, s * 0.13, rgba(PALETTE.catHeartPink, heartAlpha));
  }
}

export function drawHeart(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  color: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, size * 0.45);
  ctx.bezierCurveTo(-size * 0.9, -size * 0.15, -size * 0.6, -size * 0.95, 0, -size * 0.35);
  ctx.bezierCurveTo(size * 0.6, -size * 0.95, size * 0.9, -size * 0.15, 0, size * 0.45);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// =============================================================================
// 7. THE 8 STRUCTURES (Lv 1 / Lv 2 / Lv 3 Visual Evolution)
// =============================================================================

// Fence neighbor bitmask: 1=N, 2=E, 4=S, 8=W
export function drawStructure(
  ctx: CanvasRenderingContext2D,
  structure: StructureInstance,
  x: number,
  y: number,
  s: number,
  timeSec: number,
  fenceMask = 0,
  isGhost = false,
): void {
  const cx = x + s * 0.5;
  const cy = y + s * 0.54;
  const pulse = clamp(structure.pulseTimer / 0.35, 0, 1);
  const lv = clamp(structure.level, 1, 3);
  const seed = structure.id * 1.73 + x * 0.03 + y * 0.05;

  ctx.save();
  if (isGhost) {
    ctx.globalAlpha = 0.68;
  }

  switch (structure.type) {
    case 'candle': {
      drawGroundShadow(ctx, cx, cy + s * 0.18, s * 0.32, s * 0.13, 0.38);

      // Stone arcane pedestal saucer
      ctx.fillStyle = PALETTE.stoneDark;
      ctx.beginPath();
      ctx.ellipse(cx, cy + s * 0.14, s * 0.31, s * 0.15, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = lv >= 2 ? '#877f99' : PALETTE.stoneBase;
      ctx.beginPath();
      ctx.ellipse(cx, cy + s * 0.1, s * 0.27, s * 0.12, 0, 0, Math.PI * 2);
      ctx.fill();

      // Lv 2/3 glowing rune ring on pedestal
      if (lv >= 2) {
        ctx.strokeStyle = rgba(lv >= 3 ? PALETTE.hearthCore : PALETTE.hearthGold, 0.72);
        ctx.lineWidth = Math.max(1.2, s * 0.032);
        ctx.beginPath();
        ctx.ellipse(cx, cy + s * 0.1, s * 0.21, s * 0.09, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Ring of floating enchanted wax candles (Lv1: 3, Lv2: 4, Lv3: 5)
      const candleCount = lv + 2;
      const orbitR = s * (lv === 1 ? 0.17 : 0.21);
      const spin = timeSec * (lv >= 3 ? 1.15 : 0.65) + seed;
      const recoilLift = pulse * s * 0.06;

      // Sort candles back-to-front by their ellipse Y
      const candles: Array<{ px: number; py: number; h: number; idx: number }> = [];
      for (let i = 0; i < candleCount; i++) {
        const a = spin + (i * Math.PI * 2) / candleCount;
        const bob = Math.sin(timeSec * 3.4 + i * 1.6 + seed) * s * 0.04;
        candles.push({
          px: cx + Math.cos(a) * orbitR,
          py: cy - s * 0.05 + Math.sin(a) * orbitR * 0.46 + bob - recoilLift,
          h: s * (i % 2 === 0 ? 0.26 : 0.22) + (lv - 1) * s * 0.03,
          idx: i,
        });
      }
      candles.sort((a, b) => a.py - b.py);

      for (const c of candles) {
        const cw = s * 0.095;
        // Wax body
        roundedRectPath(ctx, c.px - cw * 0.5, c.py - c.h, cw, c.h, cw * 0.35);
        ctx.fillStyle = lv >= 3 ? '#fff3d6' : '#f2dfc0';
        ctx.fill();
        ctx.fillStyle = '#d9be94';
        ctx.fillRect(c.px, c.py - c.h, cw * 0.45, c.h);

        // Dancing warm flame
        drawFlame(
          ctx,
          c.px,
          c.py - c.h + s * 0.01,
          s * (0.09 + pulse * 0.03),
          s * (0.17 + pulse * 0.05),
          timeSec,
          seed + c.idx * 2.1,
          PALETTE.candleAmber,
          PALETTE.hearthCore,
        );
      }

      if (!isGhost) drawLevelPips(ctx, cx, y + s * 0.89, lv, s);
      break;
    }

    case 'pumpkin_cannon': {
      drawGroundShadow(ctx, cx, cy + s * 0.2, s * 0.36, s * 0.15, 0.4);

      // Iron-banded oak stump carriage
      ctx.fillStyle = PALETTE.timberDark;
      roundedRectPath(ctx, cx - s * 0.27, cy - s * 0.02, s * 0.54, s * 0.26, s * 0.08);
      ctx.fill();
      ctx.fillStyle = PALETTE.timberBase;
      roundedRectPath(ctx, cx - s * 0.24, cy - s * 0.04, s * 0.48, s * 0.22, s * 0.07);
      ctx.fill();

      // Iron carriage bands (gilded at Lv 3)
      ctx.fillStyle = lv >= 3 ? PALETTE.brassGold : PALETTE.ironDark;
      ctx.fillRect(cx - s * 0.26, cy + s * 0.05, s * 0.52, s * 0.065);

      // Rotating carved grinning Jack-o'-Cannon mortar
      const aimAngle = structure.lastAngle;
      const recoil = pulse * s * 0.085;
      const aimX = Math.cos(aimAngle);
      const aimY = Math.sin(aimAngle);

      ctx.save();
      ctx.translate(cx - aimX * recoil, cy - s * 0.1 - aimY * recoil * 0.5);
      // Subtle rotation lean toward target without upside-down distortion
      const tilt = clamp(aimX * 0.26, -0.28, 0.28);
      ctx.rotate(tilt);

      // Mortar muzzle snout pointing gently toward aimAngle
      ctx.save();
      ctx.rotate(aimAngle);
      roundedRectPath(ctx, s * 0.06, -s * 0.11, s * 0.26, s * 0.22, s * 0.05);
      ctx.fillStyle = lv >= 3 ? '#3b3347' : PALETTE.ironDark;
      ctx.fill();
      ctx.strokeStyle = lv >= 2 ? PALETTE.brassGold : PALETTE.ironHighlight;
      ctx.lineWidth = Math.max(1.2, s * 0.035);
      ctx.stroke();
      // Fiery muzzle ember glow
      ctx.fillStyle = rgba(PALETTE.pumpkinBright, 0.65 + pulse * 0.35);
      ctx.beginPath();
      ctx.arc(s * 0.3, 0, s * (0.075 + pulse * 0.04), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Carved pumpkin mortar body
      ctx.fillStyle = PALETTE.pumpkinDeep;
      ctx.beginPath();
      ctx.ellipse(-s * 0.12, 0, s * 0.16, s * 0.21, 0, 0, Math.PI * 2);
      ctx.ellipse(s * 0.12, 0, s * 0.16, s * 0.21, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = lv >= 3 ? '#ff7024' : PALETTE.pumpkinMid;
      ctx.beginPath();
      ctx.ellipse(0, 0, s * 0.17, s * 0.22, 0, 0, Math.PI * 2);
      ctx.fill();

      // Glowing carved menacing grin & eyes
      ctx.fillStyle = PALETTE.hearthCore;
      // Eyes
      ctx.beginPath();
      ctx.moveTo(-s * 0.12, -s * 0.03);
      ctx.lineTo(-s * 0.04, -s * 0.09);
      ctx.lineTo(-s * 0.02, -s * 0.02);
      ctx.closePath();
      ctx.moveTo(s * 0.12, -s * 0.03);
      ctx.lineTo(s * 0.04, -s * 0.09);
      ctx.lineTo(s * 0.02, -s * 0.02);
      ctx.closePath();
      ctx.fill();

      // Jagged smile
      ctx.beginPath();
      ctx.moveTo(-s * 0.11, s * 0.05);
      ctx.lineTo(-s * 0.05, s * 0.1);
      ctx.lineTo(0, s * 0.06);
      ctx.lineTo(s * 0.05, s * 0.1);
      ctx.lineTo(s * 0.11, s * 0.05);
      ctx.lineTo(s * 0.08, s * 0.13);
      ctx.lineTo(-s * 0.08, s * 0.13);
      ctx.closePath();
      ctx.fill();

      // Top stem / gilded Lv 3 crown spark
      if (lv >= 3) {
        drawFlame(ctx, 0, -s * 0.19, s * 0.11, s * 0.18, timeSec, seed, PALETTE.pumpkinBright, PALETTE.hearthCore);
      } else {
        ctx.strokeStyle = '#4c6e3b';
        ctx.lineWidth = Math.max(2, s * 0.06);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(0, -s * 0.2);
        ctx.lineTo(s * 0.04, -s * 0.29);
        ctx.stroke();
      }
      ctx.restore();

      if (!isGhost) drawLevelPips(ctx, cx, y + s * 0.89, lv, s);
      break;
    }

    case 'bramble_snare': {
      // Expanding thorn pulse ring when triggered!
      if (pulse > 0.02) {
        const ringT = 1 - pulse;
        const r = s * (0.4 + ringT * 1.85);
        ctx.strokeStyle = rgba('#82e09b', pulse * 0.8);
        ctx.lineWidth = Math.max(2, s * 0.08 * pulse);
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();

        // Spiky thorn ticks around the expanding ring
        for (let i = 0; i < 10; i++) {
          const ang = (i * Math.PI * 2) / 10 + ringT * 0.8;
          ctx.strokeStyle = rgba(PALETTE.brambleViolet, pulse * 0.85);
          ctx.lineWidth = Math.max(1.5, s * 0.045);
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(ang) * (r - s * 0.08), cy + Math.sin(ang) * (r - s * 0.08));
          ctx.lineTo(cx + Math.cos(ang) * (r + s * 0.12), cy + Math.sin(ang) * (r + s * 0.12));
          ctx.stroke();
        }
      }

      drawGroundShadow(ctx, cx, cy + s * 0.16, s * 0.34, s * 0.14, 0.36);

      // Thorny ground vine ring
      ctx.strokeStyle = PALETTE.brambleVine;
      ctx.lineWidth = Math.max(2, s * 0.065);
      ctx.beginPath();
      ctx.ellipse(cx, cy + s * 0.12, s * 0.34, s * 0.16, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Twisted purple-rose witchwood totem
      const sway = Math.sin(timeSec * 2.4 + seed) * s * 0.025;
      ctx.strokeStyle = '#3f284f';
      ctx.lineWidth = Math.max(3.5, s * 0.14);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx, cy + s * 0.14);
      ctx.bezierCurveTo(cx - s * 0.14, cy - s * 0.02, cx + s * 0.14, cy - s * 0.18, cx + sway, cy - s * 0.32);
      ctx.stroke();

      // Coiling emerald briar wrapped around totem
      ctx.strokeStyle = lv >= 3 ? '#7fd18b' : '#528c5c';
      ctx.lineWidth = Math.max(1.6, s * 0.048);
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.14, cy + s * 0.08);
      ctx.bezierCurveTo(cx + s * 0.18, cy + s * 0.02, cx - s * 0.16, cy - s * 0.14, cx + s * 0.12 + sway, cy - s * 0.22);
      ctx.stroke();

      // Glowing witch-rose blossom crown (extra blossoms at Lv 2/3)
      const roseGlow = 0.65 + 0.35 * Math.sin(timeSec * 3.8 + seed) + pulse * 0.35;
      const drawRose = (rx: number, ry: number, rad: number) => {
        ctx.fillStyle = rgba('#d46ca8', clamp(roseGlow * 0.45, 0, 0.6));
        ctx.beginPath();
        ctx.arc(rx, ry, rad * 1.7, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = lv >= 3 ? '#c084fc' : '#a84e82';
        ctx.beginPath();
        ctx.arc(rx, ry, rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#8ef5a7';
        ctx.beginPath();
        ctx.arc(rx, ry, rad * 0.42, 0, Math.PI * 2);
        ctx.fill();
      };

      drawRose(cx + sway, cy - s * 0.32, s * 0.11);
      if (lv >= 2) drawRose(cx - s * 0.18, cy + s * 0.06, s * 0.075);
      if (lv >= 3) drawRose(cx + s * 0.19, cy + s * 0.04, s * 0.08);

      if (!isGhost) drawLevelPips(ctx, cx, y + s * 0.89, lv, s);
      break;
    }

    case 'lantern_spire': {
      drawGroundShadow(ctx, cx, cy + s * 0.2, s * 0.26, s * 0.11, 0.4);

      // Victorian iron stone plinth
      ctx.fillStyle = PALETTE.stoneDark;
      roundedRectPath(ctx, cx - s * 0.16, cy + s * 0.08, s * 0.32, s * 0.16, s * 0.04);
      ctx.fill();

      // Crooked wrought-iron Victorian streetlamp post
      ctx.strokeStyle = PALETTE.ironDark;
      ctx.lineWidth = Math.max(2.6, s * 0.085);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.03, cy + s * 0.12);
      ctx.quadraticCurveTo(cx - s * 0.08, cy - s * 0.16, cx - s * 0.04, cy - s * 0.38);
      ctx.quadraticCurveTo(cx - s * 0.01, cy - s * 0.48, cx + s * 0.14, cy - s * 0.42);
      ctx.stroke();

      // Scrollwork highlight
      ctx.strokeStyle = PALETTE.ironHighlight;
      ctx.lineWidth = Math.max(1, s * 0.026);
      ctx.beginPath();
      ctx.arc(cx - s * 0.05, cy - s * 0.32, s * 0.08, Math.PI * 0.4, Math.PI * 1.8);
      ctx.stroke();

      // Swinging glass lantern housing glowing turquoise wisp!
      const swing = Math.sin(timeSec * 2.6 + seed) * 0.09 + pulse * 0.12;
      ctx.save();
      ctx.translate(cx + s * 0.13, cy - s * 0.4);
      ctx.rotate(swing);

      const lx = 0;
      const ly = s * 0.15;

      // Turquoise spectral halo
      const halo = ctx.createRadialGradient(lx, ly, 0, lx, ly, s * (0.34 + pulse * 0.14));
      halo.addColorStop(0, rgba(PALETTE.spectralMint, 0.55 + pulse * 0.3));
      halo.addColorStop(1, rgba(PALETTE.spectralMint, 0));
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(lx, ly, s * (0.34 + pulse * 0.14), 0, Math.PI * 2);
      ctx.fill();

      // Glass chamber
      roundedRectPath(ctx, -s * 0.11, s * 0.05, s * 0.22, s * 0.22, s * 0.05);
      ctx.fillStyle = rgba(PALETTE.wispTeal, 0.5);
      ctx.fill();
      ctx.strokeStyle = lv >= 3 ? PALETTE.brassGold : PALETTE.ironDark;
      ctx.lineWidth = Math.max(1.4, s * 0.036);
      ctx.stroke();

      // Bobbing turquoise wisp inside
      const wBob = Math.sin(timeSec * 5.4 + seed) * s * 0.025;
      ctx.fillStyle = PALETTE.spectralMint;
      ctx.beginPath();
      ctx.arc(0, ly + wBob, s * (0.068 + pulse * 0.025), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = PALETTE.white;
      ctx.beginPath();
      ctx.arc(0, ly + wBob - s * 0.015, s * 0.03, 0, Math.PI * 2);
      ctx.fill();

      // Lantern roof cap
      ctx.fillStyle = PALETTE.ironDark;
      ctx.beginPath();
      ctx.moveTo(-s * 0.15, s * 0.06);
      ctx.lineTo(0, -s * 0.03);
      ctx.lineTo(s * 0.15, s * 0.06);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Lv 2/3 glowing side crystal accent
      if (lv >= 2) {
        const cyOrb = cy - s * 0.12 + Math.sin(timeSec * 3.8 + seed) * s * 0.03;
        ctx.fillStyle = PALETTE.spectralMint;
        drawFourPointStar(ctx, cx - s * 0.2, cyOrb, s * 0.075, s * 0.03, 0);
        ctx.fill();
      }
      if (lv >= 3) {
        const cyOrb2 = cy - s * 0.26 + Math.cos(timeSec * 4.1 + seed) * s * 0.03;
        ctx.fillStyle = PALETTE.wardSilver;
        drawFourPointStar(ctx, cx - s * 0.16, cyOrb2, s * 0.07, s * 0.028, 0.4);
        ctx.fill();
      }

      if (!isGhost) drawLevelPips(ctx, cx, y + s * 0.89, lv, s);
      break;
    }

    case 'salt_bell': {
      // Salt ward ground circle
      ctx.strokeStyle = rgba(PALETTE.wardSilver, 0.48 + pulse * 0.35);
      ctx.lineWidth = Math.max(1.2, s * 0.035);
      ctx.setLineDash([s * 0.07, s * 0.06]);
      ctx.beginPath();
      ctx.ellipse(cx, cy + s * 0.15, s * 0.37, s * 0.16, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Concentric golden chime rings when ringing!
      if (pulse > 0.02) {
        const ringT = 1 - pulse;
        for (let i = 0; i < 2; i++) {
          const r = s * (0.35 + ringT * (1.75 - i * 0.45));
          ctx.strokeStyle = rgba(i === 0 ? PALETTE.hearthGold : PALETTE.wardSilver, pulse * 0.85);
          ctx.lineWidth = Math.max(1.8, s * 0.07 * pulse);
          ctx.beginPath();
          ctx.arc(cx, cy - s * 0.06, r, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      drawGroundShadow(ctx, cx, cy + s * 0.18, s * 0.32, s * 0.13, 0.36);

      // Timber gallows-arch frame
      ctx.strokeStyle = PALETTE.timberDark;
      ctx.lineWidth = Math.max(3, s * 0.1);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.25, cy + s * 0.18);
      ctx.lineTo(cx - s * 0.22, cy - s * 0.32);
      ctx.lineTo(cx + s * 0.22, cy - s * 0.32);
      ctx.lineTo(cx + s * 0.25, cy + s * 0.18);
      ctx.stroke();

      ctx.strokeStyle = lv >= 3 ? PALETTE.stoneLight : PALETTE.timberLight;
      ctx.lineWidth = Math.max(1.4, s * 0.04);
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.24, cy - s * 0.32);
      ctx.lineTo(cx + s * 0.24, cy - s * 0.32);
      ctx.stroke();

      // Gleaming brass moon-bell swinging energetically when pulseTimer > 0
      const swingAngle =
        pulse > 0.01 ? Math.sin(timeSec * 28) * 0.48 * pulse : Math.sin(timeSec * 1.9 + seed) * 0.06;
      ctx.save();
      ctx.translate(cx, cy - s * 0.3);
      ctx.rotate(swingAngle);

      // Bell silhouette
      ctx.fillStyle = lv >= 3 ? PALETTE.hearthCore : PALETTE.brassGold;
      ctx.beginPath();
      ctx.moveTo(-s * 0.08, s * 0.04);
      ctx.quadraticCurveTo(-s * 0.14, s * 0.18, -s * 0.18, s * 0.28);
      ctx.lineTo(s * 0.18, s * 0.28);
      ctx.quadraticCurveTo(s * 0.14, s * 0.18, s * 0.08, s * 0.04);
      ctx.closePath();
      ctx.fill();

      // Bell shadow rim & clapper
      ctx.fillStyle = PALETTE.brassDark;
      ctx.fillRect(-s * 0.18, s * 0.25, s * 0.36, s * 0.045);
      ctx.beginPath();
      ctx.arc(0, s * 0.31, s * 0.045, 0, Math.PI * 2);
      ctx.fill();

      // Moon crest engraved on bell
      drawCrescentMoon(ctx, 0, s * 0.15, s * 0.052, PALETTE.wardSilver);
      ctx.restore();

      if (!isGhost) drawLevelPips(ctx, cx, y + s * 0.89, lv, s);
      break;
    }

    case 'fence': {
      const hitShake = pulse > 0 ? Math.sin(timeSec * 45) * s * 0.045 * pulse : 0;
      const fx = cx + hitShake;
      const fy = cy;

      drawGroundShadow(ctx, fx, fy + s * 0.16, s * 0.38, s * 0.13, 0.36);

      const isIron = lv >= 2;
      const isRuned = lv >= 3;
      const postColor = isIron ? PALETTE.ironDark : PALETTE.timberBase;
      const railColor = isIron ? '#38364a' : PALETTE.timberLight;
      const edgeHighlight = isRuned ? PALETTE.moonLavender : isIron ? PALETTE.ironHighlight : '#a67653';

      // Horizontal connecting crossbars
      const leftExt = (fenceMask & 8) !== 0 ? -s * 0.5 : -s * 0.36;
      const rightExt = (fenceMask & 2) !== 0 ? s * 0.5 : s * 0.36;

      ctx.fillStyle = railColor;
      ctx.fillRect(fx + leftExt, fy - s * 0.09, rightExt - leftExt, s * 0.075);
      ctx.fillRect(fx + leftExt, fy + s * 0.05, rightExt - leftExt, s * 0.075);

      // Vertical neighbor rails if connected N or S
      if ((fenceMask & 1) !== 0) {
        ctx.fillRect(fx - s * 0.04, fy - s * 0.5, s * 0.08, s * 0.45);
      }
      if ((fenceMask & 4) !== 0) {
        ctx.fillRect(fx - s * 0.04, fy + s * 0.05, s * 0.08, s * 0.45);
      }

      // Three crooked autumn pickets / iron spikes
      const pickets = [
        { ox: -0.24, tilt: -0.06, h: 0.42 },
        { ox: 0, tilt: 0.02, h: 0.48 },
        { ox: 0.24, tilt: 0.06, h: 0.42 },
      ];
      for (const pk of pickets) {
        ctx.save();
        ctx.translate(fx + s * pk.ox, fy + s * 0.16);
        ctx.rotate(pk.tilt);

        const pw = isIron ? s * 0.1 : s * 0.13;
        const ph = s * pk.h;
        ctx.fillStyle = postColor;
        ctx.beginPath();
        ctx.moveTo(-pw * 0.5, 0);
        ctx.lineTo(-pw * 0.5, -ph * 0.78);
        ctx.lineTo(0, -ph);
        ctx.lineTo(pw * 0.5, -ph * 0.78);
        ctx.lineTo(pw * 0.5, 0);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = edgeHighlight;
        ctx.lineWidth = Math.max(1, s * 0.024);
        ctx.stroke();

        // Sharp silver iron spear tip at Lv 2+
        if (isIron) {
          ctx.fillStyle = isRuned ? PALETTE.hearthGold : PALETTE.wardSilver;
          ctx.beginPath();
          ctx.moveTo(-pw * 0.45, -ph * 0.78);
          ctx.lineTo(0, -ph * 1.12);
          ctx.lineTo(pw * 0.45, -ph * 0.78);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }

      // Lv 1: autumn briar vine wrapped along rails; Lv 3: glowing ward runes
      if (lv === 1) {
        ctx.strokeStyle = PALETTE.brambleVine;
        ctx.lineWidth = Math.max(1.3, s * 0.036);
        ctx.beginPath();
        ctx.moveTo(fx - s * 0.32, fy + s * 0.06);
        ctx.quadraticCurveTo(fx, fy - s * 0.12, fx + s * 0.32, fy + s * 0.04);
        ctx.stroke();
      } else if (isRuned) {
        const glow = 0.65 + 0.35 * Math.sin(timeSec * 4.5 + seed);
        ctx.fillStyle = rgba(PALETTE.hearthGold, glow);
        drawFourPointStar(ctx, fx, fy - s * 0.02, s * 0.075, s * 0.028, 0);
        ctx.fill();
      }

      if (!isGhost) drawLevelPips(ctx, cx, y + s * 0.89, lv, s);
      break;
    }

    case 'torch': {
      drawGroundShadow(ctx, cx, cy + s * 0.2, s * 0.22, s * 0.09, 0.38);

      // Carved wooden lantern post
      ctx.fillStyle = PALETTE.timberDark;
      roundedRectPath(ctx, cx - s * 0.07, cy - s * 0.18, s * 0.14, s * 0.4, s * 0.04);
      ctx.fill();
      ctx.fillStyle = PALETTE.timberBase;
      ctx.fillRect(cx - s * 0.04, cy - s * 0.16, s * 0.06, s * 0.36);

      // Brass collar at Lv 2+
      if (lv >= 2) {
        ctx.fillStyle = PALETTE.brassGold;
        ctx.fillRect(cx - s * 0.1, cy - s * 0.12, s * 0.2, s * 0.065);
      }

      // Lv 3 twin side candle spurs
      if (lv >= 3) {
        ctx.strokeStyle = PALETTE.ironDark;
        ctx.lineWidth = Math.max(1.5, s * 0.045);
        ctx.beginPath();
        ctx.moveTo(cx - s * 0.22, cy - s * 0.14);
        ctx.quadraticCurveTo(cx, cy - s * 0.04, cx + s * 0.22, cy - s * 0.14);
        ctx.stroke();
        drawFlame(ctx, cx - s * 0.22, cy - s * 0.15, s * 0.07, s * 0.14, timeSec, seed + 1);
        drawFlame(ctx, cx + s * 0.22, cy - s * 0.15, s * 0.07, s * 0.14, timeSec, seed + 2);
      }

      // Smiling mini jack-o'-lantern head perched atop the post!
      const jy = cy - s * 0.22;
      ctx.fillStyle = PALETTE.pumpkinMid;
      ctx.beginPath();
      ctx.ellipse(cx, jy, s * 0.15, s * 0.125, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = PALETTE.pumpkinBright;
      ctx.beginPath();
      ctx.ellipse(cx, jy, s * 0.09, s * 0.12, 0, 0, Math.PI * 2);
      ctx.fill();

      // Cute glowing eyes & grin
      ctx.fillStyle = PALETTE.hearthCore;
      ctx.beginPath();
      ctx.arc(cx - s * 0.045, jy - s * 0.02, s * 0.022, 0, Math.PI * 2);
      ctx.arc(cx + s * 0.045, jy - s * 0.02, s * 0.022, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx, jy + s * 0.015, s * 0.055, 0.15, Math.PI - 0.15);
      ctx.fill();

      // Lively dancing flame crowning the mini jack-o'-lantern
      drawFlame(
        ctx,
        cx,
        jy - s * 0.1,
        s * (0.11 + (lv - 1) * 0.02),
        s * (0.21 + (lv - 1) * 0.035),
        timeSec,
        seed,
        PALETTE.candleAmber,
        PALETTE.hearthCore,
      );

      if (!isGhost) drawLevelPips(ctx, cx, y + s * 0.89, lv, s);
      break;
    }

    case 'scarecrow': {
      drawGroundShadow(ctx, cx, cy + s * 0.22, s * 0.28, s * 0.11, 0.38);
      const sway = Math.sin(timeSec * 1.9 + seed) * 0.08;

      ctx.save();
      ctx.translate(cx, cy + s * 0.2);
      ctx.rotate(sway);

      // Wooden stake & horizontal crossbar arms
      ctx.strokeStyle = PALETTE.timberDark;
      ctx.lineWidth = Math.max(2.4, s * 0.08);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -s * 0.46);
      ctx.moveTo(-s * 0.34, -s * 0.3);
      ctx.lineTo(s * 0.34, -s * 0.3);
      ctx.stroke();

      // Straw cuff tufts poking out of sleeves
      ctx.strokeStyle = PALETTE.hearthGold;
      ctx.lineWidth = Math.max(1.2, s * 0.032);
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(side * s * 0.28, -s * 0.3);
        ctx.lineTo(side * s * 0.38, -s * 0.35);
        ctx.moveTo(side * s * 0.28, -s * 0.29);
        ctx.lineTo(side * s * 0.39, -s * 0.26);
        ctx.stroke();
      }

      // Cozy patchwork autumn tunic
      ctx.fillStyle = '#734232';
      ctx.beginPath();
      ctx.moveTo(-s * 0.26, -s * 0.34);
      ctx.lineTo(s * 0.26, -s * 0.34);
      ctx.lineTo(s * 0.22, -s * 0.24);
      ctx.lineTo(s * 0.13, -s * 0.24);
      ctx.lineTo(s * 0.17, -s * 0.05);
      ctx.lineTo(-s * 0.17, -s * 0.05);
      ctx.lineTo(-s * 0.13, -s * 0.24);
      ctx.lineTo(-s * 0.22, -s * 0.24);
      ctx.closePath();
      ctx.fill();

      // Cute fabric patch on tunic
      ctx.fillStyle = '#4e7a56';
      ctx.fillRect(-s * 0.1, -s * 0.22, s * 0.09, s * 0.09);
      ctx.fillStyle = PALETTE.autumnGold;
      ctx.fillRect(s * 0.02, -s * 0.16, s * 0.08, s * 0.07);

      // Lv 2+: mini glowing harvest lantern hanging from right arm
      if (lv >= 2) {
        const lx = s * 0.31;
        const ly = -s * 0.2;
        ctx.strokeStyle = PALETTE.ironDark;
        ctx.lineWidth = Math.max(1, s * 0.025);
        ctx.beginPath();
        ctx.moveTo(lx, -s * 0.3);
        ctx.lineTo(lx, ly - s * 0.04);
        ctx.stroke();
        ctx.fillStyle = PALETTE.hearthGold;
        ctx.beginPath();
        ctx.arc(lx, ly, s * 0.055, 0, Math.PI * 2);
        ctx.fill();
      }

      // Smiling pumpkin head
      const hy = -s * 0.46;
      ctx.fillStyle = PALETTE.pumpkinBright;
      ctx.beginPath();
      ctx.ellipse(0, hy, s * 0.15, s * 0.13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2d1a14';
      ctx.beginPath();
      ctx.arc(-s * 0.05, hy - s * 0.02, s * 0.022, 0, Math.PI * 2);
      ctx.arc(s * 0.05, hy - s * 0.02, s * 0.022, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#2d1a14';
      ctx.lineWidth = Math.max(1.2, s * 0.028);
      ctx.beginPath();
      ctx.arc(0, hy + s * 0.01, s * 0.055, 0.2, Math.PI - 0.2);
      ctx.stroke();

      // Floppy witch hat with gold buckle!
      ctx.fillStyle = '#382454';
      ctx.beginPath();
      ctx.ellipse(0, hy - s * 0.1, s * 0.24, s * 0.06, -0.06, 0, Math.PI * 2);
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(-s * 0.14, hy - s * 0.1);
      ctx.quadraticCurveTo(-s * 0.04, hy - s * 0.34, s * 0.12, hy - s * 0.37);
      ctx.quadraticCurveTo(s * 0.08, hy - s * 0.22, s * 0.13, hy - s * 0.1);
      ctx.closePath();
      ctx.fill();

      // Hat band & gold buckle
      ctx.fillStyle = PALETTE.autumnOrange;
      ctx.fillRect(-s * 0.11, hy - s * 0.14, s * 0.22, s * 0.042);
      ctx.fillStyle = PALETTE.hearthGold;
      ctx.fillRect(-s * 0.035, hy - s * 0.145, s * 0.07, s * 0.05);

      ctx.restore();

      // Lv 3 orbiting golden harvest motes
      if (lv >= 3) {
        const a = timeSec * 2.3 + seed;
        ctx.fillStyle = PALETTE.hearthCore;
        drawFourPointStar(ctx, cx + Math.cos(a) * s * 0.34, cy - s * 0.2 + Math.sin(a) * s * 0.1, s * 0.06, s * 0.02, a);
        ctx.fill();
      }

      if (!isGhost) drawLevelPips(ctx, cx, y + s * 0.89, lv, s);
      break;
    }
  }

  ctx.restore();
}

// =============================================================================
// 8. THE 6 ANIMATED HALLOWEEN MONSTERS
// =============================================================================

export function drawMonster(
  ctx: CanvasRenderingContext2D,
  monster: Monster,
  originX: number,
  originY: number,
  s: number,
  timeSec: number,
): void {
  const px = originX + monster.x * s;
  const py = originY + monster.y * s;
  const facing = monster.facingX < -0.05 ? -1 : 1;
  const phase = monster.id * 1.91;
  const slowed = monster.slowTimer > 0;
  const stunned = monster.stunTimer > 0;
  const hitFlash = monster.hitFlash > 0;

  ctx.save();

  switch (monster.type) {
    case 'imp': {
      const bounce = Math.abs(Math.sin(timeSec * 8.5 + phase));
      const sqX = 1 + (0.5 - bounce) * 0.16;
      const sqY = 1 - (0.5 - bounce) * 0.16;
      drawGroundShadow(ctx, px, py + s * 0.18, s * 0.23, s * 0.09, 0.4);

      ctx.translate(px, py - bounce * s * 0.11);
      ctx.scale(facing * sqX, sqY);

      // Round shadowy gremlin body
      ctx.fillStyle = hitFlash ? PALETTE.white : slowed ? '#4b4578' : '#251e38';
      ctx.beginPath();
      ctx.ellipse(0, 0, s * 0.22, s * 0.2, 0, 0, Math.PI * 2);
      ctx.fill();

      // Mischievous pointed ears
      ctx.beginPath();
      ctx.moveTo(-s * 0.16, -s * 0.08);
      ctx.lineTo(-s * 0.3, -s * 0.16);
      ctx.lineTo(-s * 0.14, 0);
      ctx.moveTo(s * 0.16, -s * 0.08);
      ctx.lineTo(s * 0.3, -s * 0.16);
      ctx.lineTo(s * 0.14, 0);
      ctx.fill();

      // Curved ivory horns
      ctx.strokeStyle = hitFlash ? PALETTE.white : '#e3d5ba';
      ctx.lineWidth = Math.max(2, s * 0.06);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-s * 0.08, -s * 0.15);
      ctx.quadraticCurveTo(-s * 0.16, -s * 0.3, -s * 0.08, -s * 0.32);
      ctx.moveTo(s * 0.08, -s * 0.15);
      ctx.quadraticCurveTo(s * 0.16, -s * 0.3, s * 0.08, -s * 0.32);
      ctx.stroke();

      // Bright mischievous yellow eyes & tiny grin
      if (!hitFlash) {
        ctx.fillStyle = '#ffe552';
        ctx.beginPath();
        ctx.ellipse(-s * 0.05, -s * 0.03, s * 0.045, s * 0.038, -0.2, 0, Math.PI * 2);
        ctx.ellipse(s * 0.08, -s * 0.03, s * 0.045, s * 0.038, 0.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#181024';
        ctx.beginPath();
        ctx.arc(-s * 0.04, -s * 0.03, s * 0.017, 0, Math.PI * 2);
        ctx.arc(s * 0.09, -s * 0.03, s * 0.017, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'bat': {
      const flap = Math.sin(timeSec * 16.5 + phase);
      const hover = Math.sin(timeSec * 5.2 + phase) * s * 0.07;
      // Ground shadow offset below flying Dusk Bat
      drawGroundShadow(ctx, px, py + s * 0.3, s * 0.18, s * 0.07, 0.28);

      ctx.translate(px, py - s * 0.14 + hover);
      ctx.scale(facing, 1);

      const bodyColor = hitFlash ? PALETTE.white : slowed ? '#7c6fb5' : '#4a2e6b';
      const wingColor = hitFlash ? PALETTE.white : slowed ? '#6556a3' : '#351f52';

      // Flapping scalloped wings
      const wingY = flap * s * 0.16;
      ctx.fillStyle = wingColor;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(side * s * 0.08, 0);
        ctx.quadraticCurveTo(side * s * 0.24, -s * 0.16 + wingY, side * s * 0.42, -s * 0.04 + wingY);
        ctx.quadraticCurveTo(side * s * 0.32, s * 0.06 + wingY * 0.6, side * s * 0.24, s * 0.12 + wingY * 0.3);
        ctx.quadraticCurveTo(side * s * 0.16, s * 0.06, side * s * 0.08, s * 0.08);
        ctx.closePath();
        ctx.fill();
      }

      // Fuzzy round violet body & ears
      ctx.fillStyle = bodyColor;
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.145, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-s * 0.11, -s * 0.08);
      ctx.lineTo(-s * 0.13, -s * 0.24);
      ctx.lineTo(-s * 0.02, -s * 0.12);
      ctx.moveTo(s * 0.11, -s * 0.08);
      ctx.lineTo(s * 0.13, -s * 0.24);
      ctx.lineTo(s * 0.02, -s * 0.12);
      ctx.fill();

      // Tiny glowing crimson eyes & white micro-fangs
      if (!hitFlash) {
        ctx.fillStyle = '#ff4d6d';
        ctx.beginPath();
        ctx.arc(-s * 0.04, -s * 0.02, s * 0.032, 0, Math.PI * 2);
        ctx.arc(s * 0.06, -s * 0.02, s * 0.032, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = PALETTE.white;
        ctx.beginPath();
        ctx.moveTo(-s * 0.02, s * 0.04);
        ctx.lineTo(-s * 0.005, s * 0.085);
        ctx.lineTo(s * 0.01, s * 0.04);
        ctx.moveTo(s * 0.035, s * 0.04);
        ctx.lineTo(s * 0.05, s * 0.085);
        ctx.lineTo(s * 0.065, s * 0.04);
        ctx.fill();
      }
      break;
    }

    case 'mimic': {
      const stomp = Math.abs(Math.sin(timeSec * 5.2 + phase));
      const sqX = 1 + (1 - stomp) * 0.12;
      const sqY = 1 - (1 - stomp) * 0.1;
      drawGroundShadow(ctx, px, py + s * 0.25, s * 0.36, s * 0.14, 0.45);

      ctx.translate(px, py - stomp * s * 0.07);
      ctx.scale(facing * sqX, sqY);

      // Heavy stomping rocky-root fists
      const fistSwing = Math.sin(timeSec * 5.2 + phase) * s * 0.08;
      ctx.fillStyle = hitFlash ? PALETTE.white : PALETTE.stoneDark;
      ctx.beginPath();
      ctx.arc(-s * 0.29, s * 0.08 + fistSwing, s * 0.11, 0, Math.PI * 2);
      ctx.arc(s * 0.29, s * 0.08 - fistSwing, s * 0.11, 0, Math.PI * 2);
      ctx.fill();

      // Chunky ribbed armored pumpkin golem body
      ctx.fillStyle = hitFlash ? PALETTE.white : slowed ? '#8c697a' : '#b84b18';
      ctx.beginPath();
      ctx.ellipse(-s * 0.14, -s * 0.02, s * 0.18, s * 0.26, 0, 0, Math.PI * 2);
      ctx.ellipse(s * 0.14, -s * 0.02, s * 0.18, s * 0.26, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = hitFlash ? PALETTE.white : slowed ? '#9b7fa3' : PALETTE.pumpkinMid;
      ctx.beginPath();
      ctx.ellipse(0, -s * 0.03, s * 0.21, s * 0.28, 0, 0, Math.PI * 2);
      ctx.fill();

      // Rocky shell shoulder plates
      ctx.fillStyle = hitFlash ? PALETTE.white : PALETTE.stoneBase;
      ctx.beginPath();
      ctx.ellipse(-s * 0.19, -s * 0.16, s * 0.12, s * 0.08, -0.4, 0, Math.PI * 2);
      ctx.ellipse(s * 0.19, -s * 0.16, s * 0.12, s * 0.08, 0.4, 0, Math.PI * 2);
      ctx.fill();

      // Thick gnarled stem
      ctx.fillStyle = hitFlash ? PALETTE.white : '#4a5c39';
      ctx.fillRect(-s * 0.055, -s * 0.36, s * 0.11, s * 0.1);

      // Glowing jagged jack-o'-lantern grin & eyes
      if (!hitFlash) {
        ctx.fillStyle = PALETTE.hearthCore;
        ctx.beginPath();
        ctx.moveTo(-s * 0.14, -s * 0.07);
        ctx.lineTo(-s * 0.04, -s * 0.13);
        ctx.lineTo(-s * 0.02, -s * 0.04);
        ctx.closePath();
        ctx.moveTo(s * 0.14, -s * 0.07);
        ctx.lineTo(s * 0.04, -s * 0.13);
        ctx.lineTo(s * 0.02, -s * 0.04);
        ctx.closePath();
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(-s * 0.17, s * 0.06);
        ctx.lineTo(-s * 0.09, s * 0.13);
        ctx.lineTo(0, s * 0.06);
        ctx.lineTo(s * 0.09, s * 0.13);
        ctx.lineTo(s * 0.17, s * 0.06);
        ctx.lineTo(s * 0.12, s * 0.18);
        ctx.lineTo(-s * 0.12, s * 0.18);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }

    case 'wisp': {
      const hover = Math.sin(timeSec * 4.4 + phase) * s * 0.09;
      const tailWave = Math.sin(timeSec * 6.5 + phase) * s * 0.05;
      drawGroundShadow(ctx, px, py + s * 0.28, s * 0.18, s * 0.07, 0.22);

      ctx.translate(px, py - s * 0.12 + hover);

      // Soft mint-cyan ghostly halo
      if (!hitFlash) {
        const wg = ctx.createRadialGradient(0, -s * 0.02, 0, 0, -s * 0.02, s * 0.38);
        wg.addColorStop(0, rgba(PALETTE.spectralMint, 0.42));
        wg.addColorStop(1, rgba(PALETTE.spectralMint, 0));
        ctx.fillStyle = wg;
        ctx.beginPath();
        ctx.arc(0, -s * 0.02, s * 0.38, 0, Math.PI * 2);
        ctx.fill();
      }

      // Translucent sheet-ghost body with undulating scalloped tail
      ctx.fillStyle = hitFlash
        ? PALETTE.white
        : slowed
          ? rgba('#b4a2ff', 0.85)
          : rgba('#c2fff2', 0.82);
      ctx.beginPath();
      ctx.arc(0, -s * 0.08, s * 0.2, Math.PI, 0);
      ctx.lineTo(s * 0.2 + tailWave * 0.4, s * 0.16);
      ctx.quadraticCurveTo(s * 0.11, s * 0.25 + tailWave * 0.5, s * 0.04, s * 0.15);
      ctx.quadraticCurveTo(-s * 0.02, s * 0.26 - tailWave * 0.5, -s * 0.09, s * 0.15);
      ctx.quadraticCurveTo(-s * 0.16, s * 0.24 + tailWave * 0.4, -s * 0.2 + tailWave * 0.4, s * 0.16);
      ctx.closePath();
      ctx.fill();

      // Inner mint glow core
      if (!hitFlash) {
        ctx.fillStyle = rgba(PALETTE.spectralMint, 0.55);
        ctx.beginPath();
        ctx.arc(0, -s * 0.06, s * 0.13, 0, Math.PI * 2);
        ctx.fill();

        // Hollow spectral eyes & cute 'o' ghost mouth
        ctx.fillStyle = '#153a40';
        ctx.beginPath();
        ctx.ellipse(-s * 0.06 + facing * s * 0.02, -s * 0.09, s * 0.032, s * 0.045, 0, 0, Math.PI * 2);
        ctx.ellipse(s * 0.06 + facing * s * 0.02, -s * 0.09, s * 0.032, s * 0.045, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(facing * s * 0.02, 0, s * 0.026, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'hound': {
      const bound = Math.sin(timeSec * 12 + phase);
      drawGroundShadow(ctx, px, py + s * 0.18, s * 0.34, s * 0.11, 0.4);

      ctx.translate(px, py - Math.abs(bound) * s * 0.08);
      ctx.scale(facing, 1);

      const fur = hitFlash ? PALETTE.white : slowed ? '#584a7d' : '#2a1d38';
      const thorn = hitFlash ? PALETTE.white : '#5c8f64';

      // Running legs
      ctx.strokeStyle = fur;
      ctx.lineWidth = Math.max(2.2, s * 0.065);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-s * 0.16, s * 0.05);
      ctx.lineTo(-s * 0.24 - bound * s * 0.07, s * 0.2);
      ctx.moveTo(s * 0.14, s * 0.05);
      ctx.lineTo(s * 0.22 + bound * s * 0.07, s * 0.2);
      ctx.stroke();

      // Bushy bramble tail
      ctx.strokeStyle = fur;
      ctx.lineWidth = Math.max(2.6, s * 0.08);
      ctx.beginPath();
      ctx.moveTo(-s * 0.22, -s * 0.02);
      ctx.quadraticCurveTo(-s * 0.36, -s * 0.14, -s * 0.32, -s * 0.22);
      ctx.stroke();

      // Sleek wolf torso
      ctx.fillStyle = fur;
      ctx.beginPath();
      ctx.ellipse(-s * 0.02, 0, s * 0.25, s * 0.13, -0.08, 0, Math.PI * 2);
      ctx.fill();

      // Thorny briar spine spikes along back
      ctx.fillStyle = thorn;
      for (let i = 0; i < 3; i++) {
        const bx = -s * 0.16 + i * s * 0.12;
        ctx.beginPath();
        ctx.moveTo(bx - s * 0.04, -s * 0.09);
        ctx.lineTo(bx - s * 0.01, -s * 0.21);
        ctx.lineTo(bx + s * 0.05, -s * 0.09);
        ctx.closePath();
        ctx.fill();
      }

      // Wolf head & pointed snout
      ctx.fillStyle = fur;
      ctx.beginPath();
      ctx.arc(s * 0.2, -s * 0.09, s * 0.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(s * 0.24, -s * 0.14);
      ctx.lineTo(s * 0.37, -s * 0.06);
      ctx.lineTo(s * 0.22, -s * 0.01);
      ctx.closePath();
      ctx.fill();

      // Pointed ears
      ctx.beginPath();
      ctx.moveTo(s * 0.13, -s * 0.16);
      ctx.lineTo(s * 0.11, -s * 0.3);
      ctx.lineTo(s * 0.2, -s * 0.18);
      ctx.fill();

      // Glowing teal predator eye
      if (!hitFlash) {
        ctx.fillStyle = PALETTE.spectralMint;
        ctx.beginPath();
        ctx.ellipse(s * 0.24, -s * 0.1, s * 0.034, s * 0.024, -0.25, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'stag_boss': {
      const stride = Math.sin(timeSec * 3.8 + phase);
      const bob = Math.abs(stride) * s * 0.08;
      const pulse = 0.5 + 0.5 * Math.sin(timeSec * 3.2);

      // Dramatic arcane boss aura beneath hooves
      const aura = ctx.createRadialGradient(px, py + s * 0.16, s * 0.1, px, py + s * 0.16, s * 0.95);
      aura.addColorStop(0, rgba(PALETTE.moonLavender, 0.32 + pulse * 0.14));
      aura.addColorStop(0.65, rgba(PALETTE.spectralMint, 0.14));
      aura.addColorStop(1, rgba(PALETTE.moonLavender, 0));
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.ellipse(px, py + s * 0.16, s * 0.92, s * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = rgba(PALETTE.moonLavender, 0.45 + pulse * 0.3);
      ctx.lineWidth = Math.max(1.5, s * 0.045);
      ctx.beginPath();
      ctx.ellipse(px, py + s * 0.18, s * 0.72, s * 0.28, 0, 0, Math.PI * 2);
      ctx.stroke();

      drawGroundShadow(ctx, px, py + s * 0.24, s * 0.54, s * 0.2, 0.52);

      ctx.translate(px, py - s * 0.12 - bob);

      // Flowing dark indigo-mist cloak & tall ethereal silhouette
      ctx.fillStyle = hitFlash ? PALETTE.white : slowed ? '#4b457d' : '#1b1433';
      ctx.beginPath();
      ctx.moveTo(-s * 0.38, s * 0.34);
      ctx.quadraticCurveTo(-s * 0.42, -s * 0.05, -s * 0.18, -s * 0.42);
      ctx.lineTo(s * 0.18, -s * 0.42);
      ctx.quadraticCurveTo(s * 0.42, -s * 0.05, s * 0.38, s * 0.34);
      ctx.quadraticCurveTo(s * 0.18, s * 0.42 + stride * s * 0.04, 0, s * 0.32);
      ctx.quadraticCurveTo(-s * 0.18, s * 0.42 - stride * s * 0.04, -s * 0.38, s * 0.34);
      ctx.closePath();
      ctx.fill();

      // Spectral cloak mantle trim
      ctx.strokeStyle = hitFlash ? PALETTE.white : rgba(PALETTE.moonLavender, 0.65);
      ctx.lineWidth = Math.max(1.8, s * 0.045);
      ctx.stroke();

      // Wide branching majestic antlers carrying glowing hanging lanterns!
      ctx.strokeStyle = hitFlash ? PALETTE.white : '#d6cab8';
      ctx.lineWidth = Math.max(2.6, s * 0.075);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      for (const side of [-1, 1]) {
        // Main sweeping beam
        ctx.beginPath();
        ctx.moveTo(side * s * 0.12, -s * 0.5);
        ctx.quadraticCurveTo(side * s * 0.44, -s * 0.64, side * s * 0.62, -s * 0.94);
        // Inner tine
        ctx.moveTo(side * s * 0.34, -s * 0.66);
        ctx.lineTo(side * s * 0.32, -s * 0.92);
        // Outer tine
        ctx.moveTo(side * s * 0.48, -s * 0.78);
        ctx.lineTo(side * s * 0.68, -s * 0.78);
        ctx.stroke();

        // Hanging swinging glowing antler lantern!
        const lanX = side * s * 0.56;
        const lanY = -s * 0.78;
        const swing = Math.sin(timeSec * 3.4 + side * 1.3) * s * 0.05;
        ctx.strokeStyle = PALETTE.ironDark;
        ctx.lineWidth = Math.max(1, s * 0.025);
        ctx.beginPath();
        ctx.moveTo(lanX, lanY);
        ctx.lineTo(lanX + swing, lanY + s * 0.15);
        ctx.stroke();

        const lanColor = side < 0 ? PALETTE.hearthGold : PALETTE.spectralMint;
        ctx.fillStyle = rgba(lanColor, 0.4);
        ctx.beginPath();
        ctx.arc(lanX + swing, lanY + s * 0.18, s * 0.16, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = lanColor;
        ctx.beginPath();
        ctx.arc(lanX + swing, lanY + s * 0.18, s * 0.072, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = PALETTE.white;
        ctx.beginPath();
        ctx.arc(lanX + swing, lanY + s * 0.17, s * 0.032, 0, Math.PI * 2);
        ctx.fill();

        // Restore antler stroke style for right side
        ctx.strokeStyle = hitFlash ? PALETTE.white : '#d6cab8';
        ctx.lineWidth = Math.max(2.6, s * 0.075);
      }

      // Ceremonial ivory stag skull mask
      ctx.fillStyle = hitFlash ? PALETTE.white : '#ebe3d5';
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.62);
      ctx.quadraticCurveTo(s * 0.22, -s * 0.54, s * 0.16, -s * 0.34);
      ctx.lineTo(s * 0.06, -s * 0.18);
      ctx.lineTo(-s * 0.06, -s * 0.18);
      ctx.lineTo(-s * 0.16, -s * 0.34);
      ctx.quadraticCurveTo(-s * 0.22, -s * 0.54, 0, -s * 0.62);
      ctx.closePath();
      ctx.fill();

      // Glowing hollow spectral eyes in stag mask
      if (!hitFlash) {
        ctx.fillStyle = PALETTE.spectralMint;
        ctx.beginPath();
        ctx.ellipse(-s * 0.075, -s * 0.42, s * 0.048, s * 0.034, 0.25, 0, Math.PI * 2);
        ctx.ellipse(s * 0.075, -s * 0.42, s * 0.048, s * 0.034, -0.25, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = PALETTE.white;
        ctx.beginPath();
        ctx.arc(-s * 0.075, -s * 0.42, s * 0.02, 0, Math.PI * 2);
        ctx.arc(s * 0.075, -s * 0.42, s * 0.02, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
  }

  ctx.restore();

  // Frosty-purple slow shimmer aura around slowed monsters
  if (slowed) {
    ctx.save();
    ctx.strokeStyle = rgba(PALETTE.frostViolet, 0.68);
    ctx.lineWidth = Math.max(1.3, s * 0.038);
    ctx.setLineDash([s * 0.08, s * 0.07]);
    const rad = monster.type === 'stag_boss' ? s * 0.58 : s * 0.3;
    ctx.beginPath();
    ctx.arc(px, py, rad, timeSec * 2.5, timeSec * 2.5 + Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Spinning golden dizzy stars when stunned!
  if (stunned) {
    const topOffset = monster.type === 'stag_boss' ? s * 0.96 : s * 0.4;
    ctx.save();
    for (let i = 0; i < 3; i++) {
      const a = timeSec * 6.5 + (i * Math.PI * 2) / 3;
      const sx = px + Math.cos(a) * s * 0.22;
      const sy = py - topOffset + Math.sin(a) * s * 0.075;
      drawFivePointStar(ctx, sx, sy, s * 0.075, s * 0.032, a);
      ctx.fillStyle = PALETTE.hearthGold;
      ctx.fill();
    }
    ctx.restore();
  }
}

  // Subtle luminous eyes overlay rendered after darkness pass so approaching monsters glint spookily in the night woods!
export function drawMonsterNightGlint(
  ctx: CanvasRenderingContext2D,
  monster: Monster,
  originX: number,
  originY: number,
  s: number,
  nightFactor: number,
): void {
  if (nightFactor < 0.35 || monster.hitFlash > 0) return;
  const px = originX + monster.x * s;
  const py = originY + monster.y * s;
  const facing = monster.facingX < -0.05 ? -1 : 1;
  const alpha = nightFactor * 0.68;

  ctx.save();
  if (monster.type === 'stag_boss') {
    ctx.fillStyle = rgba(PALETTE.spectralMint, alpha);
    ctx.beginPath();
    ctx.arc(px - s * 0.075, py - s * 0.56, s * 0.032, 0, Math.PI * 2);
    ctx.arc(px + s * 0.075, py - s * 0.56, s * 0.032, 0, Math.PI * 2);
    ctx.fill();
  } else if (monster.type === 'bat') {
    ctx.fillStyle = rgba('#ff5c7c', alpha);
    ctx.beginPath();
    ctx.arc(px + facing * -s * 0.04, py - s * 0.16, s * 0.024, 0, Math.PI * 2);
    ctx.arc(px + facing * s * 0.06, py - s * 0.16, s * 0.024, 0, Math.PI * 2);
    ctx.fill();
  } else if (monster.type === 'imp') {
    ctx.fillStyle = rgba('#ffe552', alpha * 0.88);
    ctx.beginPath();
    ctx.arc(px + facing * -s * 0.05, py - s * 0.05, s * 0.024, 0, Math.PI * 2);
    ctx.arc(px + facing * s * 0.08, py - s * 0.05, s * 0.024, 0, Math.PI * 2);
    ctx.fill();
  } else if (monster.type === 'hound') {
    ctx.fillStyle = rgba(PALETTE.spectralMint, alpha * 0.85);
    ctx.beginPath();
    ctx.arc(px + facing * s * 0.24, py - s * 0.1, s * 0.026, 0, Math.PI * 2);
    ctx.fill();
  } else if (monster.type === 'mimic') {
    ctx.fillStyle = rgba(PALETTE.hearthGold, alpha * 0.72);
    ctx.beginPath();
    ctx.arc(px - s * 0.07, py - s * 0.08, s * 0.028, 0, Math.PI * 2);
    ctx.arc(px + s * 0.07, py - s * 0.08, s * 0.028, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function drawMonsterHpBar(
  ctx: CanvasRenderingContext2D,
  monster: Monster,
  originX: number,
  originY: number,
  s: number,
): void {
  const isBoss = monster.type === 'stag_boss';
  if (!isBoss && monster.hp >= monster.maxHp) return;

  const px = originX + monster.x * s;
  const py = originY + monster.y * s;
  const barW = isBoss ? s * 1.35 : s * 0.64;
  const barH = isBoss ? Math.max(5.5, s * 0.14) : Math.max(3.5, s * 0.095);
  const offsetY = isBoss ? s * 1.12 : monster.type === 'mimic' ? s * 0.44 : s * 0.36;

  drawMiniHpBar(
    ctx,
    px,
    py - offsetY,
    barW,
    barH,
    monster.hp,
    monster.maxHp,
    isBoss ? PALETTE.moonLavender : undefined,
  );
}

// =============================================================================
// 9. PROJECTILES & EMBER DROPS
// =============================================================================

export interface TrailPoint {
  readonly x: number;
  readonly y: number;
}

export function drawProjectile(
  ctx: CanvasRenderingContext2D,
  proj: Projectile,
  trail: readonly TrailPoint[],
  originX: number,
  originY: number,
  s: number,
  timeSec: number,
): void {
  const px = originX + proj.x * s;
  const py = originY + proj.y * s;

  ctx.save();

  // Compute subtle parabolic arc height for Pumpkin Cannon mortars
  let arcLift = 0;
  if (proj.kind === 'cannon') {
    const remaining = Math.hypot(proj.targetX - proj.x, proj.targetY - proj.y);
    arcLift = Math.sin(clamp(remaining / 3.4, 0, 1) * Math.PI) * s * 0.45;
  }

  // Luminous comet trail
  if (trail.length >= 2) {
    for (let i = 1; i < trail.length; i++) {
      const t = i / trail.length;
      const p0 = trail[i - 1];
      const p1 = trail[i];
      ctx.strokeStyle = rgba(proj.color, t * 0.72);
      ctx.lineWidth = Math.max(1.5, s * (proj.kind === 'cannon' ? 0.16 : 0.11) * t);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(originX + p0.x * s, originY + p0.y * s - arcLift * t * 0.6);
      ctx.lineTo(originX + p1.x * s, originY + p1.y * s - arcLift * t);
      ctx.stroke();
    }
  }

  const dy = py - arcLift;

  if (proj.kind === 'cannon') {
    // Ground shadow under arcing pumpkin bomb
    drawGroundShadow(ctx, px, py + s * 0.05, s * 0.15, s * 0.07, 0.32);

    // Fiery halo
    const g = ctx.createRadialGradient(px, dy, 0, px, dy, s * 0.34);
    g.addColorStop(0, rgba(PALETTE.pumpkinBright, 0.75));
    g.addColorStop(1, rgba(PALETTE.pumpkinBright, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, dy, s * 0.34, 0, Math.PI * 2);
    ctx.fill();

    // Spinning fiery mini jack-o'-lantern bomb
    ctx.translate(px, dy);
    ctx.rotate(timeSec * 9 + proj.id);
    ctx.fillStyle = PALETTE.pumpkinBright;
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.hearthCore;
    ctx.beginPath();
    ctx.arc(-s * 0.045, -s * 0.025, s * 0.028, 0, Math.PI * 2);
    ctx.arc(s * 0.045, -s * 0.025, s * 0.028, 0, Math.PI * 2);
    ctx.fill();
  } else if (proj.kind === 'lantern') {
    // Spectral turquoise wisp orb
    const g = ctx.createRadialGradient(px, dy, 0, px, dy, s * 0.3);
    g.addColorStop(0, rgba(PALETTE.spectralMint, 0.85));
    g.addColorStop(1, rgba(PALETTE.spectralMint, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, dy, s * 0.3, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = PALETTE.spectralMint;
    ctx.beginPath();
    ctx.arc(px, dy, s * 0.11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.white;
    ctx.beginPath();
    ctx.arc(px, dy, s * 0.055, 0, Math.PI * 2);
    ctx.fill();
  } else if (proj.kind === 'spark' || proj.kind === 'cabin_ward') {
    // Radiant golden 4-point Hearth Spark star!
    const g = ctx.createRadialGradient(px, dy, 0, px, dy, s * 0.36);
    g.addColorStop(0, rgba(PALETTE.hearthGold, 0.85));
    g.addColorStop(1, rgba(PALETTE.hearthGold, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, dy, s * 0.36, 0, Math.PI * 2);
    ctx.fill();

    drawFourPointStar(ctx, px, dy, s * 0.18, s * 0.065, timeSec * 8 + proj.id);
    ctx.fillStyle = PALETTE.hearthCore;
    ctx.fill();
  } else {
    // Candle wax-flame bolt
    const ang = Math.atan2(proj.targetY - proj.y, proj.targetX - proj.x);
    ctx.translate(px, dy);
    ctx.rotate(ang);

    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, s * 0.24);
    g.addColorStop(0, rgba(PALETTE.candleAmber, 0.8));
    g.addColorStop(1, rgba(PALETTE.candleAmber, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.24, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = PALETTE.candleAmber;
    ctx.beginPath();
    ctx.ellipse(0, 0, s * 0.13, s * 0.075, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.hearthCore;
    ctx.beginPath();
    ctx.ellipse(s * 0.03, 0, s * 0.07, s * 0.04, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

export function drawEmberDrop(
  ctx: CanvasRenderingContext2D,
  drop: EmberDrop,
  originX: number,
  originY: number,
  s: number,
  timeSec: number,
): void {
  const px = originX + drop.x * s;
  const py = originY + drop.y * s;
  const bob = Math.sin(timeSec * 4.6 + drop.id * 1.7) * s * 0.06;
  const popScale = clamp(drop.age / 0.22, 0.35, 1);
  const pulse = 0.72 + 0.28 * Math.sin(timeSec * 6.2 + drop.id);

  ctx.save();
  drawGroundShadow(ctx, px, py + s * 0.14, s * 0.16 * popScale, s * 0.07 * popScale, 0.36);

  ctx.translate(px, py - s * 0.04 + bob);
  ctx.scale(popScale, popScale);

  // Sparkling amber halo
  const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, s * 0.32);
  halo.addColorStop(0, rgba(PALETTE.hearthGold, 0.55 * pulse));
  halo.addColorStop(1, rgba(PALETTE.hearthWarm, 0));
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, s * 0.32, 0, Math.PI * 2);
  ctx.fill();

  // Faceted glowing Ember Shard diamond
  const rx = s * 0.125;
  const ry = s * 0.175;
  ctx.beginPath();
  ctx.moveTo(0, -ry);
  ctx.lineTo(rx, 0);
  ctx.lineTo(0, ry);
  ctx.lineTo(-rx, 0);
  ctx.closePath();
  ctx.fillStyle = PALETTE.hearthWarm;
  ctx.fill();

  // Inner bright golden facet
  ctx.beginPath();
  ctx.moveTo(0, -ry * 0.78);
  ctx.lineTo(rx * 0.65, -ry * 0.05);
  ctx.lineTo(0, ry * 0.55);
  ctx.lineTo(-rx * 0.65, -ry * 0.05);
  ctx.closePath();
  ctx.fillStyle = PALETTE.hearthGold;
  ctx.fill();

  // Top white glint
  ctx.fillStyle = PALETTE.hearthCore;
  ctx.beginPath();
  ctx.moveTo(0, -ry * 0.65);
  ctx.lineTo(rx * 0.32, -ry * 0.15);
  ctx.lineTo(0, 0);
  ctx.lineTo(-rx * 0.32, -ry * 0.15);
  ctx.closePath();
  ctx.fill();

  // Orbiting mini twinkle
  const twA = timeSec * 3.5 + drop.id;
  ctx.fillStyle = rgba(PALETTE.hearthCore, pulse);
  drawFourPointStar(ctx, Math.cos(twA) * s * 0.19, Math.sin(twA) * s * 0.16, s * 0.06, s * 0.02, twA);
  ctx.fill();

  // Bonus stone/wood tiny loot pip beside big drops (Mimic, Hound, Boss)
  if (drop.stone > 0) {
    ctx.fillStyle = PALETTE.stoneLight;
    ctx.beginPath();
    ctx.arc(s * 0.17, s * 0.08, s * 0.055, 0, Math.PI * 2);
    ctx.fill();
  }
  if (drop.wood > 0) {
    ctx.fillStyle = PALETTE.timberLight;
    ctx.fillRect(-s * 0.21, s * 0.04, s * 0.1, s * 0.065);
  }

  ctx.restore();
}

// =============================================================================
// 11. DISCOVERABLE FOREST LANDMARKS (Dormant & Restored Bespoke Sprites)
// =============================================================================

export function drawLandmark(
  ctx: CanvasRenderingContext2D,
  landmark: LandmarkInstance,
  x: number,
  y: number,
  s: number,
  col: number,
  row: number,
  timeSec: number,
  mood: TimeMood,
  phase: Phase,
): void {
  const cx = x + s * 0.5;
  const baseY = y + s * 0.78;
  const seed = col * 2.9 + row * 4.3;
  const pulse = 0.5 + 0.5 * Math.sin(timeSec * 3.1 + seed);
  const restored = landmark.restored;

  ctx.save();
  drawGroundShadow(ctx, cx, baseY + s * 0.04, s * 0.42, s * 0.19, 0.42);

  // Subtle inviting shimmer ring beneath dormant landmarks so explorers spot them!
  if (!restored) {
    ctx.strokeStyle = rgba(PALETTE.hearthGold, (0.2 + pulse * 0.22) * (1 - mood.nightFactor * 0.3));
    ctx.lineWidth = Math.max(1.2, s * 0.032);
    ctx.setLineDash([s * 0.1, s * 0.09]);
    ctx.beginPath();
    ctx.ellipse(cx, baseY - s * 0.02, s * 0.42, s * 0.21, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  if (landmark.type === 'wishing_well') {
    // Soft glowing moonwater aura when restored
    if (restored) {
      const aura = ctx.createRadialGradient(cx, baseY - s * 0.24, 0, cx, baseY - s * 0.24, s * 0.62);
      aura.addColorStop(0, rgba(PALETTE.moonBlue, 0.34 + pulse * 0.16));
      aura.addColorStop(1, rgba(PALETTE.moonBlue, 0));
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cx, baseY - s * 0.24, s * 0.62, 0, Math.PI * 2);
      ctx.fill();
    }

    // Well masonry cylinder
    const rimW = s * 0.66;
    const rimH = s * 0.34;
    roundedRectPath(ctx, cx - rimW * 0.5, baseY - rimH, rimW, rimH, s * 0.12);
    ctx.fillStyle = restored ? PALETTE.stoneBase : PALETTE.stoneDark;
    ctx.fill();
    ctx.strokeStyle = PALETTE.stoneDark;
    ctx.lineWidth = Math.max(1, s * 0.025);
    ctx.stroke();

    // Stone masonry blocks
    ctx.fillStyle = restored ? PALETTE.stoneLight : '#605c69';
    ctx.fillRect(cx - rimW * 0.38, baseY - rimH * 0.72, rimW * 0.24, rimH * 0.22);
    ctx.fillRect(cx + rimW * 0.08, baseY - rimH * 0.52, rimW * 0.26, rimH * 0.22);

    // Inner water opening
    ctx.fillStyle = restored ? '#2a5f8c' : '#14111d';
    ctx.beginPath();
    ctx.ellipse(cx, baseY - rimH + s * 0.05, rimW * 0.38, s * 0.1, 0, 0, Math.PI * 2);
    ctx.fill();

    if (restored) {
      // Glowing rippling moonwater surface
      ctx.fillStyle = rgba(PALETTE.moonBlue, 0.78 + pulse * 0.2);
      ctx.beginPath();
      ctx.ellipse(cx, baseY - rimH + s * 0.05, rimW * 0.31, s * 0.078, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = rgba(PALETTE.white, 0.55);
      ctx.lineWidth = Math.max(1, s * 0.02);
      ctx.beginPath();
      ctx.ellipse(cx, baseY - rimH + s * 0.05, rimW * (0.12 + pulse * 0.13), s * (0.03 + pulse * 0.03), 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Wooden posts & shingled canopy
    const postH = s * 0.46;
    const tilt = restored ? 0 : 0.12;
    ctx.save();
    ctx.translate(cx, baseY - rimH + s * 0.02);
    ctx.rotate(tilt);

    ctx.fillStyle = restored ? PALETTE.timberBase : PALETTE.timberDark;
    ctx.fillRect(-rimW * 0.4, -postH, s * 0.075, postH);
    ctx.fillRect(rimW * 0.4 - s * 0.075, -postH, s * 0.075, postH);

    // Crossbeam & bucket rope
    ctx.fillStyle = PALETTE.timberLight;
    ctx.fillRect(-rimW * 0.42, -postH + s * 0.14, rimW * 0.84, s * 0.05);
    if (restored) {
      ctx.strokeStyle = '#d4b483';
      ctx.lineWidth = Math.max(1, s * 0.024);
      ctx.beginPath();
      ctx.moveTo(0, -postH + s * 0.16);
      ctx.lineTo(0, -s * 0.06);
      ctx.stroke();
      // Little wooden bucket
      roundedRectPath(ctx, -s * 0.07, -s * 0.09, s * 0.14, s * 0.11, s * 0.025);
      ctx.fillStyle = PALETTE.timberLight;
      ctx.fill();
    }

    // Canopy roof
    ctx.beginPath();
    ctx.moveTo(-rimW * 0.56, -postH + s * 0.04);
    ctx.lineTo(0, -postH - s * 0.24);
    ctx.lineTo(rimW * 0.56, -postH + s * 0.04);
    ctx.closePath();
    ctx.fillStyle = restored ? PALETTE.roofMid : PALETTE.roofDark;
    ctx.fill();
    ctx.strokeStyle = restored ? PALETTE.timberLight : PALETTE.stoneDark;
    ctx.lineWidth = Math.max(1.2, s * 0.032);
    ctx.stroke();

    // Moss tufts on roof
    ctx.fillStyle = PALETTE.stoneMoss;
    ctx.beginPath();
    ctx.ellipse(-s * 0.14, -postH - s * 0.06, s * 0.1, s * 0.045, -0.35, 0, Math.PI * 2);
    ctx.fill();

    // Tiny hanging lantern beneath roof peak when restored
    if (restored) {
      ctx.fillStyle = PALETTE.moonBlue;
      ctx.beginPath();
      ctx.arc(0, -postH + s * 0.09, s * 0.05, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = PALETTE.white;
      ctx.beginPath();
      ctx.arc(0, -postH + s * 0.09, s * 0.024, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (landmark.type === 'waystone') {
    // Ancient Runed Waystone (NE)
    if (restored) {
      const aura = ctx.createRadialGradient(cx, baseY - s * 0.36, 0, cx, baseY - s * 0.36, s * 0.72);
      aura.addColorStop(0, rgba(PALETTE.spectralMint, 0.36 + pulse * 0.18));
      aura.addColorStop(1, rgba(PALETTE.spectralMint, 0));
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cx, baseY - s * 0.36, s * 0.72, 0, Math.PI * 2);
      ctx.fill();
    }

    // Stone plinth
    roundedRectPath(ctx, cx - s * 0.34, baseY - s * 0.14, s * 0.68, s * 0.16, s * 0.05);
    ctx.fillStyle = PALETTE.stoneDark;
    ctx.fill();
    roundedRectPath(ctx, cx - s * 0.28, baseY - s * 0.2, s * 0.56, s * 0.1, s * 0.04);
    ctx.fillStyle = restored ? PALETTE.stoneLight : PALETTE.stoneBase;
    ctx.fill();

    // Monolith obelisk (leaning & cracked when dormant, upright & levitating crest when restored!)
    ctx.save();
    ctx.translate(cx, baseY - s * 0.18);
    if (!restored) ctx.rotate(-0.14);

    ctx.beginPath();
    ctx.moveTo(-s * 0.2, 0);
    ctx.lineTo(-s * 0.16, -s * 0.56);
    ctx.lineTo(0, -s * 0.72);
    ctx.lineTo(s * 0.16, -s * 0.56);
    ctx.lineTo(s * 0.2, 0);
    ctx.closePath();
    ctx.fillStyle = restored ? '#525b6e' : '#4a4554';
    ctx.fill();
    ctx.strokeStyle = restored ? PALETTE.stoneLight : PALETTE.stoneDark;
    ctx.lineWidth = Math.max(1.2, s * 0.03);
    ctx.stroke();

    // Carved central rune diamond + vertical channel
    const runeColor = restored ? PALETTE.spectralMint : '#6d6978';
    ctx.strokeStyle = restored ? rgba(runeColor, 0.7 + pulse * 0.3) : rgba(runeColor, 0.45);
    ctx.lineWidth = Math.max(1.4, s * 0.04);
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.54);
    ctx.lineTo(s * 0.08, -s * 0.38);
    ctx.lineTo(0, -s * 0.22);
    ctx.lineTo(-s * 0.08, -s * 0.38);
    ctx.closePath();
    ctx.moveTo(0, -s * 0.22);
    ctx.lineTo(0, -s * 0.08);
    ctx.stroke();

    if (restored) {
      // Levitating teal capstone crystal & orbiting rune ring
      const floatY = -s * 0.8 + Math.sin(timeSec * 3.4 + seed) * s * 0.045;
      ctx.fillStyle = PALETTE.spectralMint;
      ctx.beginPath();
      ctx.moveTo(0, floatY - s * 0.1);
      ctx.lineTo(s * 0.075, floatY);
      ctx.lineTo(0, floatY + s * 0.09);
      ctx.lineTo(-s * 0.075, floatY);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = rgba(PALETTE.spectralMint, 0.45 + pulse * 0.3);
      ctx.lineWidth = Math.max(1.2, s * 0.028);
      ctx.beginPath();
      ctx.ellipse(0, -s * 0.38, s * 0.34, s * 0.12, Math.sin(timeSec * 0.8) * 0.12, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  } else if (landmark.type === 'berry_thicket') {
    // Wild Berry Thicket (SW)
    const readyHarvest = restored && !landmark.usedToday;
    if (restored) {
      const aura = ctx.createRadialGradient(cx, baseY - s * 0.28, 0, cx, baseY - s * 0.28, s * 0.64);
      aura.addColorStop(0, rgba(PALETTE.moonLavender, (readyHarvest ? 0.38 : 0.2) + pulse * 0.14));
      aura.addColorStop(1, rgba(PALETTE.moonLavender, 0));
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cx, baseY - s * 0.28, s * 0.64, 0, Math.PI * 2);
      ctx.fill();
    }

    // Lush layered foliage dome
    const foliageDark = restored ? '#2a4d47' : '#2d2438';
    const foliageMid = restored ? '#3c6e60' : '#40314d';
    const foliageHi = restored ? '#578f76' : '#584466';

    const lobes = [
      { dx: -0.22, dy: -0.2, r: 0.24, c: foliageDark },
      { dx: 0.22, dy: -0.2, r: 0.24, c: foliageDark },
      { dx: 0, dy: -0.34, r: 0.28, c: foliageMid },
      { dx: -0.14, dy: -0.3, r: 0.22, c: foliageMid },
      { dx: 0.15, dy: -0.28, r: 0.21, c: foliageHi },
    ];
    for (const lb of lobes) {
      ctx.fillStyle = lb.c;
      ctx.beginPath();
      ctx.arc(cx + lb.dx * s, baseY + lb.dy * s, lb.r * s, 0, Math.PI * 2);
      ctx.fill();
    }

    // Briar thorns when dormant
    if (!restored) {
      ctx.strokeStyle = PALETTE.brambleViolet;
      ctx.lineWidth = Math.max(1.2, s * 0.032);
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.3, baseY - s * 0.14);
      ctx.quadraticCurveTo(cx, baseY - s * 0.44, cx + s * 0.3, baseY - s * 0.16);
      ctx.stroke();
    }

    // Glowing ghostberry clusters
    const berrySpots = [
      { dx: -0.18, dy: -0.26 },
      { dx: 0.02, dy: -0.42 },
      { dx: 0.19, dy: -0.26 },
      { dx: -0.06, dy: -0.18 },
      { dx: 0.11, dy: -0.36 },
    ];
    for (let i = 0; i < berrySpots.length; i++) {
      const b = berrySpots[i];
      const bx = cx + b.dx * s;
      const by = baseY + b.dy * s;
      if (!restored) {
        ctx.fillStyle = '#5c4170';
        ctx.beginPath();
        ctx.arc(bx, by, s * 0.045, 0, Math.PI * 2);
        ctx.fill();
      } else if (readyHarvest) {
        const bGlow = i % 2 === 0 ? PALETTE.moonLavender : PALETTE.spectralMint;
        ctx.fillStyle = rgba(bGlow, 0.35 + pulse * 0.25);
        ctx.beginPath();
        ctx.arc(bx, by, s * 0.11, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = bGlow;
        ctx.beginPath();
        ctx.arc(bx, by, s * 0.062, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = PALETTE.white;
        ctx.beginPath();
        ctx.arc(bx - s * 0.018, by - s * 0.018, s * 0.02, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Freshly picked regenerating buds
        ctx.fillStyle = rgba(PALETTE.moonLavender, 0.55);
        ctx.beginPath();
        ctx.arc(bx, by, s * 0.036, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else {
    // Hollow Hearth Stump (SE)
    if (restored) {
      const aura = ctx.createRadialGradient(cx, baseY - s * 0.24, 0, cx, baseY - s * 0.24, s * 0.68);
      aura.addColorStop(0, rgba(PALETTE.candleAmber, 0.38 + pulse * 0.18));
      aura.addColorStop(1, rgba(PALETTE.hearthWarm, 0));
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cx, baseY - s * 0.24, s * 0.68, 0, Math.PI * 2);
      ctx.fill();
    }

    // Wide ancient gnarled stump & buttress roots
    ctx.fillStyle = PALETTE.timberDark;
    ctx.beginPath();
    ctx.moveTo(cx - s * 0.38, baseY + s * 0.02);
    ctx.quadraticCurveTo(cx - s * 0.28, baseY - s * 0.22, cx - s * 0.25, baseY - s * 0.52);
    ctx.lineTo(cx + s * 0.25, baseY - s * 0.52);
    ctx.quadraticCurveTo(cx + s * 0.28, baseY - s * 0.22, cx + s * 0.38, baseY + s * 0.02);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = restored ? PALETTE.timberBase : '#523424';
    ctx.beginPath();
    ctx.moveTo(cx - s * 0.32, baseY);
    ctx.quadraticCurveTo(cx - s * 0.24, baseY - s * 0.22, cx - s * 0.22, baseY - s * 0.5);
    ctx.lineTo(cx + s * 0.22, baseY - s * 0.5);
    ctx.quadraticCurveTo(cx + s * 0.24, baseY - s * 0.22, cx + s * 0.32, baseY);
    ctx.closePath();
    ctx.fill();

    // Cut tree rings top crown
    ctx.fillStyle = restored ? PALETTE.timberLight : '#6e4c36';
    ctx.beginPath();
    ctx.ellipse(cx, baseY - s * 0.5, s * 0.23, s * 0.095, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = rgba(PALETTE.timberDark, 0.55);
    ctx.lineWidth = Math.max(1, s * 0.02);
    ctx.beginPath();
    ctx.ellipse(cx, baseY - s * 0.5, s * 0.14, s * 0.055, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Arched fairy hearth hollow in trunk
    const archW = s * 0.24;
    const archH = s * 0.3;
    ctx.beginPath();
    ctx.moveTo(cx - archW * 0.5, baseY - s * 0.04);
    ctx.lineTo(cx - archW * 0.5, baseY - archH * 0.65);
    ctx.arc(cx, baseY - archH * 0.65, archW * 0.5, Math.PI, 0);
    ctx.lineTo(cx + archW * 0.5, baseY - s * 0.04);
    ctx.closePath();
    ctx.fillStyle = restored ? PALETTE.pumpkinMid : '#160f1a';
    ctx.fill();

    if (restored) {
      drawFlame(
        ctx,
        cx,
        baseY - s * 0.06,
        s * 0.16,
        s * 0.22,
        timeSec,
        seed,
        PALETTE.pumpkinBright,
        PALETTE.hearthCore,
      );
    }

    // Cute autumn toadstools ringing roots
    const shrooms = [
      { dx: -0.28, dy: -0.02, r: 0.065 },
      { dx: 0.27, dy: 0.01, r: 0.055 },
    ];
    for (const sh of shrooms) {
      ctx.fillStyle = '#e7dcc8';
      ctx.fillRect(cx + sh.dx * s - s * 0.02, baseY + sh.dy * s - s * 0.05, s * 0.04, s * 0.06);
      ctx.fillStyle = restored ? PALETTE.autumnOrange : PALETTE.autumnRed;
      ctx.beginPath();
      ctx.arc(cx + sh.dx * s, baseY + sh.dy * s - s * 0.05, sh.r * s, Math.PI, 0);
      ctx.fill();
    }
  }

  // Daily-ready pulsing blessing star above interactive restored landmarks during Day
  const isInteractiveDaily =
    landmark.type === 'wishing_well' || landmark.type === 'berry_thicket';
  if (restored && isInteractiveDaily && !landmark.usedToday && phase === 'day') {
    const starY = y + s * 0.08 + Math.sin(timeSec * 4.2 + seed) * s * 0.055;
    const starColor = landmark.type === 'wishing_well' ? PALETTE.moonBlue : PALETTE.hearthGold;
    const starGlow = ctx.createRadialGradient(cx, starY, 0, cx, starY, s * 0.22);
    starGlow.addColorStop(0, rgba(starColor, 0.72));
    starGlow.addColorStop(1, rgba(starColor, 0));
    ctx.fillStyle = starGlow;
    ctx.beginPath();
    ctx.arc(cx, starY, s * 0.22, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = PALETTE.hearthCore;
    drawFourPointStar(ctx, cx, starY, s * (0.1 + pulse * 0.025), s * 0.036, timeSec * 1.4);
    ctx.fill();
  }

  ctx.restore();
}

// =============================================================================
// 12. WAVE-LANE TELEGRAPH MOTES & DIEGETIC ONBOARDING WORLD POINTERS
// =============================================================================

export function drawWaveLanePreviews(
  ctx: CanvasRenderingContext2D,
  lanes: readonly LanePathPreview[],
  originX: number,
  originY: number,
  s: number,
  timeSec: number,
  alpha = 1,
): void {
  if (lanes.length === 0 || alpha <= 0.01) return;

  ctx.save();
  for (const lane of lanes) {
    if (lane.points.length < 2) continue;

    // 1. Soft luminous dashed woodland path line
    ctx.beginPath();
    for (let i = 0; i < lane.points.length; i++) {
      const px = originX + lane.points[i].x * s;
      const py = originY + lane.points[i].y * s;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = rgba(PALETTE.pumpkinBright, 0.26 * alpha);
    ctx.lineWidth = Math.max(2.5, s * 0.09);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([s * 0.2, s * 0.22]);
    ctx.lineDashOffset = -timeSec * s * 1.55;
    ctx.stroke();
    ctx.setLineDash([]);

    // 2. Flowing directional lantern motes marching along the exact polyline toward Cabin
    let totalLen = 0;
    const segLens: number[] = [];
    for (let i = 0; i < lane.points.length - 1; i++) {
      const len = Math.hypot(
        lane.points[i + 1].x - lane.points[i].x,
        lane.points[i + 1].y - lane.points[i].y,
      );
      segLens.push(len);
      totalLen += len;
    }
    if (totalLen <= 0.05) continue;

    const spacing = 1.45;
    const speed = 1.75;
    const offset = (timeSec * speed + lane.gateIndex * 0.45) % spacing;

    for (let d = offset; d < totalLen; d += spacing) {
      let acc = 0;
      let mx = lane.points[0].x;
      let my = lane.points[0].y;
      let ang = 0;

      for (let i = 0; i < segLens.length; i++) {
        const segLen = segLens[i];
        if (acc + segLen >= d && segLen > 1e-4) {
          const t = (d - acc) / segLen;
          const p0 = lane.points[i];
          const p1 = lane.points[i + 1];
          mx = lerp(p0.x, p1.x, t);
          my = lerp(p0.y, p1.y, t);
          ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);
          break;
        }
        acc += segLen;
      }

      const sx = originX + mx * s;
      const sy = originY + my * s;
      const edgeFade = Math.min(1, d * 1.2, (totalLen - d) * 1.2);
      const moteAlpha = edgeFade * alpha;

      // Warm glowing chevron mote
      const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, s * 0.2);
      g.addColorStop(0, rgba(PALETTE.hearthGold, 0.55 * moteAlpha));
      g.addColorStop(1, rgba(PALETTE.pumpkinBright, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(sx, sy, s * 0.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(ang);
      ctx.strokeStyle = rgba(PALETTE.hearthCore, 0.88 * moteAlpha);
      ctx.lineWidth = Math.max(1.6, s * 0.044);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-s * 0.08, -s * 0.09);
      ctx.lineTo(s * 0.07, 0);
      ctx.lineTo(-s * 0.08, s * 0.09);
      ctx.stroke();
      ctx.restore();
    }
  }
  ctx.restore();
}

export function drawRecommendedBuildTile(
  ctx: CanvasRenderingContext2D,
  col: number,
  row: number,
  originX: number,
  originY: number,
  s: number,
  timeSec: number,
): void {
  const pulse = 0.5 + 0.5 * Math.sin(timeSec * 4.8 + col + row);
  const tx = originX + col * s;
  const ty = originY + row * s;
  const pad = s * 0.07;

  ctx.save();
  roundedRectPath(ctx, tx + pad, ty + pad, s - pad * 2, s - pad * 2, s * 0.14);
  ctx.fillStyle = rgba(PALETTE.spectralMint, 0.12 + pulse * 0.1);
  ctx.fill();
  ctx.strokeStyle = rgba(PALETTE.hearthGold, 0.65 + pulse * 0.35);
  ctx.lineWidth = Math.max(2, s * 0.055);
  ctx.stroke();

  ctx.fillStyle = rgba(PALETTE.hearthCore, 0.75 + pulse * 0.25);
  drawFourPointStar(ctx, tx + s * 0.5, ty + s * 0.5, s * (0.14 + pulse * 0.04), s * 0.05, timeSec * 1.4);
  ctx.fill();
  ctx.restore();
}

export function drawOnboardingPointer(
  ctx: CanvasRenderingContext2D,
  wx: number,
  wy: number,
  originX: number,
  originY: number,
  s: number,
  timeSec: number,
  color: string = PALETTE.hearthGold,
): void {
  const px = originX + wx * s;
  const py = originY + wy * s;
  const pulse = 0.5 + 0.5 * Math.sin(timeSec * 4.6);
  const bob = Math.sin(timeSec * 5.2) * s * 0.1;

  ctx.save();

  // Concentric pulsing ground target halo
  const haloR = s * (0.48 + pulse * 0.16);
  const grad = ctx.createRadialGradient(px, py, s * 0.1, px, py, haloR);
  grad.addColorStop(0, rgba(color, 0.05));
  grad.addColorStop(0.7, rgba(color, 0.28 + pulse * 0.16));
  grad.addColorStop(1, rgba(color, 0));
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(px, py, haloR, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = rgba(color, 0.7 + pulse * 0.3);
  ctx.lineWidth = Math.max(2, s * 0.055);
  ctx.beginPath();
  ctx.ellipse(px, py + s * 0.04, s * (0.42 + pulse * 0.08), s * (0.24 + pulse * 0.04), 0, 0, Math.PI * 2);
  ctx.stroke();

  // Bobbing golden lantern arrow pointer hovering cleanly above target
  const arrowTipY = py - s * 0.44 + bob;
  const arrowTopY = arrowTipY - s * 0.38;

  // Glow behind arrow
  const ag = ctx.createRadialGradient(px, arrowTipY - s * 0.16, 0, px, arrowTipY - s * 0.16, s * 0.36);
  ag.addColorStop(0, rgba(color, 0.55));
  ag.addColorStop(1, rgba(color, 0));
  ctx.fillStyle = ag;
  ctx.beginPath();
  ctx.arc(px, arrowTipY - s * 0.16, s * 0.36, 0, Math.PI * 2);
  ctx.fill();

  // Storybook arrow silhouette
  ctx.beginPath();
  ctx.moveTo(px, arrowTipY);
  ctx.lineTo(px + s * 0.22, arrowTipY - s * 0.22);
  ctx.lineTo(px + s * 0.09, arrowTipY - s * 0.22);
  ctx.lineTo(px + s * 0.09, arrowTopY);
  ctx.lineTo(px - s * 0.09, arrowTopY);
  ctx.lineTo(px - s * 0.09, arrowTipY - s * 0.22);
  ctx.lineTo(px - s * 0.22, arrowTipY - s * 0.22);
  ctx.closePath();

  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = PALETTE.shadow;
  ctx.lineWidth = Math.max(1.8, s * 0.048);
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Warm white glint star inside arrow head
  ctx.fillStyle = PALETTE.hearthCore;
  drawFourPointStar(ctx, px, arrowTipY - s * 0.2, s * 0.075, s * 0.028, timeSec * 2.2);
  ctx.fill();

  ctx.restore();
}
