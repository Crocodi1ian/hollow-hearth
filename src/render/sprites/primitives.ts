import { PALETTE, rgba } from '../palette.ts';

export function hash2D(a: number, b: number, salt = 0): number {
  let h = (a * 374761393 + b * 668265263 + salt * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export function drawSoftShadow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  alpha = 0.34,
): void {
  ctx.fillStyle = rgba(PALETTE.shadow, alpha);
  ctx.beginPath();
  ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
  ctx.fill();
}

export function drawGlowingWindow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  glowColor: string,
  litStrength: number,
  arched = true,
): void {
  ctx.save();
  ctx.fillStyle = PALETTE.timberDark;
  if (arched) {
    ctx.beginPath();
    ctx.arc(x + w * 0.5, y + w * 0.5, w * 0.5, Math.PI, 0);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.fillRect(x, y, w, h);
  }

  const inset = Math.max(1, w * 0.14);
  ctx.fillStyle = litStrength > 0.15 ? glowColor : '#282638';
  if (arched) {
    ctx.beginPath();
    ctx.arc(x + w * 0.5, y + w * 0.5, Math.max(1, w * 0.5 - inset), Math.PI, 0);
    ctx.lineTo(x + w - inset, y + h - inset);
    ctx.lineTo(x + inset, y + h - inset);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.fillRect(x + inset, y + inset, Math.max(1, w - inset * 2), Math.max(1, h - inset * 2));
  }

  // Mullion crossbars
  ctx.strokeStyle = PALETTE.timberDark;
  ctx.lineWidth = Math.max(1, w * 0.09);
  ctx.beginPath();
  ctx.moveTo(x + w * 0.5, y + inset);
  ctx.lineTo(x + w * 0.5, y + h - inset);
  ctx.moveTo(x + inset, y + h * 0.58);
  ctx.lineTo(x + w - inset, y + h * 0.58);
  ctx.stroke();
  ctx.restore();
}

export function drawFlame(
  ctx: CanvasRenderingContext2D,
  cx: number,
  baseY: number,
  radius: number,
  timeSec: number,
  phaseOffset = 0,
  outerColor: string = PALETTE.pumpkinBright,
  coreColor: string = PALETTE.hearthCore,
): void {
  const sway = Math.sin(timeSec * 8.5 + phaseOffset) * radius * 0.24;
  const stretch = 1 + Math.cos(timeSec * 11.2 + phaseOffset * 1.7) * 0.14;
  const h = radius * 2.15 * stretch;

  // Soft outer halo
  ctx.fillStyle = rgba(outerColor, 0.28);
  ctx.beginPath();
  ctx.arc(cx, baseY - radius * 0.5, radius * 1.55, 0, Math.PI * 2);
  ctx.fill();

  // Outer flame teardrop
  ctx.fillStyle = outerColor;
  ctx.beginPath();
  ctx.moveTo(cx - radius * 0.78, baseY);
  ctx.quadraticCurveTo(cx - radius * 0.9, baseY - h * 0.55, cx + sway, baseY - h);
  ctx.quadraticCurveTo(cx + radius * 0.9, baseY - h * 0.55, cx + radius * 0.78, baseY);
  ctx.closePath();
  ctx.fill();

  // Inner bright core
  ctx.fillStyle = coreColor;
  ctx.beginPath();
  ctx.moveTo(cx - radius * 0.4, baseY - radius * 0.08);
  ctx.quadraticCurveTo(cx - radius * 0.42, baseY - h * 0.4, cx + sway * 0.5, baseY - h * 0.65);
  ctx.quadraticCurveTo(cx + radius * 0.42, baseY - h * 0.4, cx + radius * 0.4, baseY - radius * 0.08);
  ctx.closePath();
  ctx.fill();
}

export function drawMiniHpBar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  y: number,
  w: number,
  ratio: number,
  fillColor: string,
): void {
  const clamped = Math.max(0, Math.min(1, ratio));
  const h = Math.max(3, Math.round(w * 0.13));
  const left = cx - w * 0.5;
  ctx.fillStyle = rgba('#07060f', 0.78);
  roundRectPath(ctx, left - 1, y - 1, w + 2, h + 2, h * 0.5);
  ctx.fill();
  ctx.fillStyle = fillColor;
  roundRectPath(ctx, left, y, w * clamped, h, h * 0.45);
  ctx.fill();
}

export function drawSparkleStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  color: string,
  alpha = 0.9,
): void {
  ctx.save();
  ctx.fillStyle = rgba(color, alpha);
  ctx.beginPath();
  ctx.moveTo(cx, cy - radius);
  ctx.quadraticCurveTo(cx + radius * 0.16, cy - radius * 0.16, cx + radius, cy);
  ctx.quadraticCurveTo(cx + radius * 0.16, cy + radius * 0.16, cx, cy + radius);
  ctx.quadraticCurveTo(cx - radius * 0.16, cy + radius * 0.16, cx - radius, cy);
  ctx.quadraticCurveTo(cx - radius * 0.16, cy - radius * 0.16, cx, cy - radius);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}
