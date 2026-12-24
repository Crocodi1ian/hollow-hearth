import type { BuildingEntity, ShrineEntity } from '../../sim/state.ts';
import { PALETTE, rgba } from '../palette.ts';
import {
  drawFlame,
  drawGlowingWindow,
  drawMiniHpBar,
  drawSoftShadow,
  drawSparkleStar,
  roundRectPath,
} from './primitives.ts';

/**
 * Draws all 24 Rev 3.0 buildings (T1/T2 + Cabin T1-T4 + Grand Lighthouse + BatteredRuin + Construction).
 */
export function drawBuildingSprite(
  ctx: CanvasRenderingContext2D,
  building: BuildingEntity,
  screenX: number,
  screenY: number,
  tilePx: number,
  wallMask: number,
  litStrength: number,
  timeSec: number,
): void {
  const w = building.width * tilePx;
  const h = building.height * tilePx;
  const cx = screenX + w * 0.5;
  const cy = screenY + h * 0.5;

  // BatteredRuin zero-punishment state (preserves silhouette footprint + amber repair badge)
  if (building.ruined) {
    drawBatteredRuin(ctx, screenX, screenY, w, h, tilePx, timeSec);
    return;
  }

  // Active construction scaffolding visual
  const underConstruction = building.constructionProgress < 0.99;
  if (underConstruction) {
    ctx.save();
    ctx.globalAlpha = 0.52 + building.constructionProgress * 0.45;
  }

  switch (building.defId) {
    case 'cabin_hearth':
      drawCabinHearth(ctx, screenX, screenY, w, h, tilePx, building.level, litStrength, timeSec);
      break;
    case 'grand_lighthouse':
      drawGrandLighthouse(ctx, screenX, screenY, w, h, tilePx, litStrength, timeSec);
      break;
    case 'cozy_cottage':
      drawCozyCottage(ctx, screenX, screenY, w, h, tilePx, building.level, litStrength);
      break;
    case 'autumn_townhouse':
      drawAutumnTownhouse(ctx, screenX, screenY, w, h, tilePx, building.level, litStrength);
      break;
    case 'pet_nook':
      drawPetNook(ctx, screenX, screenY, tilePx, building.level, litStrength);
      break;
    case 'lumber_mill':
      drawWorkplaceBuilding(ctx, screenX, screenY, w, h, tilePx, '#8c5838', PALETTE.roofDark, 'logs', building.level, litStrength);
      break;
    case 'farmstead_shed':
      drawWorkplaceBuilding(ctx, screenX, screenY, w, h, tilePx, '#9c4534', PALETTE.roofCrimson, 'pumpkins', building.level, litStrength);
      break;
    case 'masons_yard':
      drawWorkplaceBuilding(ctx, screenX, screenY, w, h, tilePx, PALETTE.stoneDark, PALETTE.ironDark, 'stone', building.level, litStrength);
      break;
    case 'tinkers_shed':
      drawWorkplaceBuilding(ctx, screenX, screenY, w, h, tilePx, '#7a5934', PALETTE.roofTeal, 'gear', building.level, litStrength, timeSec);
      break;
    case 'apothecary_hut':
      drawApothecaryHut(ctx, screenX, screenY, w, h, tilePx, building.level, litStrength, timeSec);
      break;
    case 'lantern_workshop':
      drawLanternWorkshop(ctx, screenX, screenY, w, h, tilePx, building.level, litStrength, timeSec);
      break;
    case 'hearth_bakery':
      drawHearthBakery(ctx, screenX, screenY, w, h, tilePx, building.level, litStrength, timeSec);
      break;
    case 'watchpost':
      drawWatchpost(ctx, screenX, screenY, w, h, tilePx, building.level, litStrength);
      break;
    case 'hearth_beacon':
      drawHearthBeacon(ctx, cx, cy, tilePx, building.level, building.overbright, timeSec);
      break;
    case 'lantern_spire':
      drawLanternSpire(ctx, cx, cy, tilePx, building.level, building.overbright, timeSec);
      break;
    case 'candle_turret':
      drawCandleTurret(ctx, cx, cy, tilePx, building.level, building.lastAngle, timeSec);
      break;
    case 'jack_o_cannon':
      drawJackOCannon(ctx, cx, cy, tilePx, building.level, building.lastAngle, timeSec);
      break;
    case 'bramble_snare':
      drawBrambleSnare(ctx, cx, cy, tilePx, building.level, building.pulseTimer, timeSec);
      break;
    case 'salt_bell_ward':
      drawSaltBellWard(ctx, cx, cy, tilePx, building.level, building.pulseTimer, timeSec);
      break;
    case 'briar_wall':
      drawBriarWall(ctx, screenX, screenY, tilePx, building.level, wallMask);
      break;
    case 'pumpkin_lamp':
      drawPumpkinLamp(ctx, cx, cy, tilePx, building.level, timeSec);
      break;
    case 'autumn_bench':
      drawAutumnBench(ctx, cx, cy, tilePx);
      break;
    case 'festival_banner':
      drawFestivalBanner(ctx, screenX, screenY, tilePx, timeSec);
      break;
    case 'cobble_path':
      // Only reached when rendering build-ghost preview
      ctx.fillStyle = rgba(PALETTE.cobbleLight, 0.7);
      roundRectPath(ctx, screenX + tilePx * 0.14, screenY + tilePx * 0.14, tilePx * 0.72, tilePx * 0.72, tilePx * 0.16);
      ctx.fill();
      break;
  }

  if (underConstruction) {
    ctx.restore();
    // Scaffolding cross-bars + progress bar
    ctx.strokeStyle = rgba(PALETTE.timberLight, 0.8);
    ctx.lineWidth = Math.max(1.5, tilePx * 0.05);
    ctx.strokeRect(screenX + w * 0.12, screenY + h * 0.15, w * 0.76, h * 0.7);
    drawMiniHpBar(ctx, cx, screenY + h * 0.06, Math.min(w * 0.78, tilePx * 1.4), building.constructionProgress, PALETTE.hearthGold);
  } else if (building.hp < building.maxHp && building.maxHp > 0) {
    const ratio = building.hp / building.maxHp;
    drawMiniHpBar(
      ctx,
      cx,
      screenY + tilePx * 0.04,
      Math.min(w * 0.78, tilePx * 1.6),
      ratio,
      ratio > 0.45 ? PALETTE.validGold : PALETTE.invalidCoral,
    );
  }

  // Overbright golden halo indicator
  if (building.overbright && !underConstruction) {
    const pulse = 0.5 + Math.sin(timeSec * 4.5 + building.id) * 0.25;
    ctx.strokeStyle = rgba(PALETTE.hearthGold, pulse * 0.7);
    ctx.lineWidth = Math.max(1.5, tilePx * 0.05);
    ctx.beginPath();
    ctx.arc(cx, cy, tilePx * 0.46, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function drawBatteredRuin(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  tilePx: number,
  timeSec: number,
): void {
  const cx = x + w * 0.5;
  const cy = y + h * 0.56;
  drawSoftShadow(ctx, cx, y + h * 0.8, w * 0.44, h * 0.2, 0.34);

  // Tumbled mossy foundation stones & splintered beams
  ctx.fillStyle = PALETTE.ruinAsh;
  roundRectPath(ctx, x + w * 0.12, y + h * 0.36, w * 0.76, h * 0.48, tilePx * 0.1);
  ctx.fill();

  ctx.fillStyle = PALETTE.stoneDark;
  ctx.fillRect(x + w * 0.18, y + h * 0.46, w * 0.24, h * 0.26);
  ctx.fillRect(x + w * 0.54, y + h * 0.42, w * 0.26, h * 0.3);

  ctx.strokeStyle = PALETTE.timberDark;
  ctx.lineWidth = Math.max(2, tilePx * 0.09);
  ctx.beginPath();
  ctx.moveTo(x + w * 0.2, y + h * 0.74);
  ctx.lineTo(x + w * 0.76, y + h * 0.42);
  ctx.stroke();

  // Gentle amber repair pulse badge (reminding player Tinkers repair at Dawn!)
  const pulse = 0.55 + Math.sin(timeSec * 4) * 0.3;
  ctx.fillStyle = rgba(PALETTE.hearthGold, pulse);
  ctx.beginPath();
  ctx.arc(cx, cy - h * 0.28, tilePx * 0.16, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#1d1626';
  ctx.fillRect(cx - tilePx * 0.03, cy - h * 0.28 - tilePx * 0.08, tilePx * 0.06, tilePx * 0.16);
  ctx.fillRect(cx - tilePx * 0.08, cy - h * 0.28 - tilePx * 0.03, tilePx * 0.16, tilePx * 0.06);
}

function drawCabinHearth(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  tilePx: number,
  level: number,
  litStrength: number,
  timeSec: number,
): void {
  const cx = x + w * 0.5;
  drawSoftShadow(ctx, cx, y + h * 0.88, w * 0.48, h * 0.18, 0.44);

  // Wooden front porch apron
  ctx.fillStyle = PALETTE.porchWood;
  roundRectPath(ctx, x + w * 0.16, y + h * 0.7, w * 0.68, h * 0.22, tilePx * 0.08);
  ctx.fill();
  ctx.fillStyle = PALETTE.porchShadow;
  ctx.fillRect(x + w * 0.18, y + h * 0.86, w * 0.64, h * 0.05);

  // Stone chimney rising on the right
  const chimX = x + w * 0.7;
  const chimY = y - h * (0.04 + level * 0.03);
  ctx.fillStyle = PALETTE.stoneDark;
  ctx.fillRect(chimX, chimY, w * 0.14, h * 0.52);
  ctx.fillStyle = PALETTE.stoneLight;
  ctx.fillRect(chimX - w * 0.02, chimY, w * 0.18, h * 0.07);

  // Main timber walls (grow richer & taller from T1 Shanty -> T4 Hearth Sanctuary)
  const wallY = y + h * 0.34;
  const wallH = h * 0.42;
  ctx.fillStyle = level >= 3 ? '#7f4f32' : PALETTE.timberBase;
  roundRectPath(ctx, x + w * 0.12, wallY, w * 0.76, wallH, tilePx * 0.07);
  ctx.fill();

  // Horizontal log seams
  ctx.strokeStyle = rgba(PALETTE.timberDark, 0.45);
  ctx.lineWidth = Math.max(1, tilePx * 0.03);
  for (let i = 1; i <= 3; i++) {
    ctx.beginPath();
    ctx.moveTo(x + w * 0.14, wallY + (wallH * i) / 4);
    ctx.lineTo(x + w * 0.86, wallY + (wallH * i) / 4);
    ctx.stroke();
  }

  // Steep crooked storybook Halloween roof
  const roofPeakY = y - h * (0.05 + (level - 1) * 0.045);
  ctx.fillStyle = level >= 4 ? '#4c2c59' : level >= 2 ? PALETTE.roofMid : PALETTE.roofDark;
  ctx.beginPath();
  ctx.moveTo(x + w * 0.04, wallY + h * 0.07);
  ctx.lineTo(cx - w * 0.03, roofPeakY);
  ctx.lineTo(x + w * 0.96, wallY + h * 0.07);
  ctx.closePath();
  ctx.fill();

  // Roof ridge trim & glowing brass spire on T3/T4
  ctx.strokeStyle = level >= 3 ? PALETTE.brassGold : PALETTE.roofLight;
  ctx.lineWidth = Math.max(2, tilePx * 0.07);
  ctx.beginPath();
  ctx.moveTo(x + w * 0.05, wallY + h * 0.07);
  ctx.lineTo(cx - w * 0.03, roofPeakY);
  ctx.lineTo(x + w * 0.95, wallY + h * 0.07);
  ctx.stroke();

  // Warm arched front door
  ctx.fillStyle = PALETTE.timberDark;
  roundRectPath(ctx, cx - w * 0.09, wallY + wallH * 0.34, w * 0.18, wallH * 0.66, w * 0.08);
  ctx.fill();
  ctx.fillStyle = PALETTE.hearthGold;
  ctx.beginPath();
  ctx.arc(cx + w * 0.04, wallY + wallH * 0.68, tilePx * 0.05, 0, Math.PI * 2);
  ctx.fill();

  // Glowing cottage windows flanking door
  drawGlowingWindow(ctx, x + w * 0.19, wallY + wallH * 0.25, w * 0.17, wallH * 0.45, PALETTE.hearthGold, Math.max(0.6, litStrength));
  drawGlowingWindow(ctx, x + w * 0.64, wallY + wallH * 0.25, w * 0.17, wallH * 0.45, PALETTE.hearthGold, Math.max(0.6, litStrength));

  // Attic dormer window on T2+
  if (level >= 2) {
    drawGlowingWindow(ctx, cx - w * 0.08, roofPeakY + h * 0.18, w * 0.16, h * 0.16, PALETTE.hearthCore, Math.max(0.7, litStrength));
  }

  // Porch pumpkins & hearth lantern
  drawFlame(ctx, x + w * 0.23, y + h * 0.78, tilePx * 0.12, timeSec, 0.3);
  if (level >= 2) {
    drawFlame(ctx, x + w * 0.77, y + h * 0.78, tilePx * 0.12, timeSec, 2.1);
  }
}

function drawGrandLighthouse(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  tilePx: number,
  litStrength: number,
  timeSec: number,
): void {
  const cx = x + w * 0.5;
  const baseY = y + h * 0.88;
  drawSoftShadow(ctx, cx, baseY, w * 0.46, h * 0.18, 0.45);

  // Stone quay foundation
  ctx.fillStyle = PALETTE.stoneDark;
  ctx.beginPath();
  ctx.ellipse(cx, baseY - h * 0.06, w * 0.4, h * 0.18, 0, 0, Math.PI * 2);
  ctx.fill();

  // Tapered white-and-crimson striped masonry tower
  const topY = y - h * 0.55;
  ctx.fillStyle = '#e8dfd1';
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.24, baseY - h * 0.06);
  ctx.lineTo(cx - w * 0.14, topY + h * 0.22);
  ctx.lineTo(cx + w * 0.14, topY + h * 0.22);
  ctx.lineTo(cx + w * 0.24, baseY - h * 0.06);
  ctx.closePath();
  ctx.fill();

  // Autumn crimson band
  ctx.fillStyle = '#a83c34';
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.2, baseY - h * 0.34);
  ctx.lineTo(cx - w * 0.17, baseY - h * 0.62);
  ctx.lineTo(cx + w * 0.17, baseY - h * 0.62);
  ctx.lineTo(cx + w * 0.2, baseY - h * 0.34);
  ctx.closePath();
  ctx.fill();

  // Gallery balcony & glass Fresnel lantern room
  ctx.fillStyle = PALETTE.ironDark;
  ctx.fillRect(cx - w * 0.19, topY + h * 0.2, w * 0.38, h * 0.07);

  const glow = 0.8 + Math.sin(timeSec * 5) * 0.2;
  ctx.fillStyle = rgba(PALETTE.hearthCore, Math.max(glow, litStrength));
  roundRectPath(ctx, cx - w * 0.13, topY + h * 0.03, w * 0.26, h * 0.18, tilePx * 0.06);
  ctx.fill();

  // Brass dome cupola
  ctx.fillStyle = PALETTE.brassGold;
  ctx.beginPath();
  ctx.arc(cx, topY + h * 0.04, w * 0.15, Math.PI, 0);
  ctx.fill();
  drawSparkleStar(ctx, cx, topY + h * 0.11, tilePx * 0.42, PALETTE.hearthCore, 0.9);
}

function drawCozyCottage(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  tilePx: number,
  level: number,
  litStrength: number,
): void {
  const cx = x + w * 0.5;
  drawSoftShadow(ctx, cx, y + h * 0.86, w * 0.44, h * 0.18, 0.38);

  ctx.fillStyle = PALETTE.stoneDark;
  ctx.fillRect(x + w * 0.68, y + h * 0.02, w * 0.14, h * 0.35);

  ctx.fillStyle = level >= 2 ? '#8f6142' : PALETTE.timberBase;
  roundRectPath(ctx, x + w * 0.14, y + h * 0.38, w * 0.72, h * 0.46, tilePx * 0.08);
  ctx.fill();

  ctx.fillStyle = level >= 2 ? PALETTE.roofCrimson : PALETTE.roofMid;
  ctx.beginPath();
  ctx.moveTo(x + w * 0.06, y + h * 0.44);
  ctx.lineTo(cx, y + h * 0.04);
  ctx.lineTo(x + w * 0.94, y + h * 0.44);
  ctx.closePath();
  ctx.fill();

  drawGlowingWindow(ctx, x + w * 0.22, y + h * 0.48, w * 0.22, h * 0.22, PALETTE.candleAmber, Math.max(0.45, litStrength));
  ctx.fillStyle = PALETTE.timberDark;
  roundRectPath(ctx, x + w * 0.54, y + h * 0.52, w * 0.2, h * 0.32, tilePx * 0.08);
  ctx.fill();
}

function drawAutumnTownhouse(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  tilePx: number,
  level: number,
  litStrength: number,
): void {
  const cx = x + w * 0.5;
  drawSoftShadow(ctx, cx, y + h * 0.9, w * 0.46, h * 0.14, 0.4);

  // Two-story timber frame body
  ctx.fillStyle = '#c4a684';
  roundRectPath(ctx, x + w * 0.12, y + h * 0.22, w * 0.76, h * 0.68, tilePx * 0.08);
  ctx.fill();

  // Half-timber crossbeams
  ctx.strokeStyle = PALETTE.timberDark;
  ctx.lineWidth = Math.max(1.5, tilePx * 0.06);
  ctx.strokeRect(x + w * 0.12, y + h * 0.22, w * 0.76, h * 0.68);
  ctx.beginPath();
  ctx.moveTo(x + w * 0.12, y + h * 0.54);
  ctx.lineTo(x + w * 0.88, y + h * 0.54);
  ctx.stroke();

  // Twin autumn gables
  ctx.fillStyle = level >= 2 ? '#592e54' : PALETTE.roofDark;
  ctx.beginPath();
  ctx.moveTo(x + w * 0.04, y + h * 0.28);
  ctx.lineTo(cx, y - h * 0.02);
  ctx.lineTo(x + w * 0.96, y + h * 0.28);
  ctx.closePath();
  ctx.fill();

  drawGlowingWindow(ctx, x + w * 0.2, y + h * 0.3, w * 0.22, h * 0.16, PALETTE.hearthGold, Math.max(0.5, litStrength));
  drawGlowingWindow(ctx, x + w * 0.58, y + h * 0.3, w * 0.22, h * 0.16, PALETTE.hearthGold, Math.max(0.5, litStrength));
  drawGlowingWindow(ctx, x + w * 0.2, y + h * 0.62, w * 0.22, h * 0.18, PALETTE.candleAmber, Math.max(0.5, litStrength));
  ctx.fillStyle = PALETTE.timberDark;
  roundRectPath(ctx, x + w * 0.56, y + h * 0.62, w * 0.22, h * 0.28, tilePx * 0.08);
  ctx.fill();
}

function drawPetNook(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  tilePx: number,
  level: number,
  litStrength: number,
): void {
  const cx = x + tilePx * 0.5;
  drawSoftShadow(ctx, cx, y + tilePx * 0.84, tilePx * 0.36, tilePx * 0.16, 0.34);

  ctx.fillStyle = PALETTE.timberLight;
  roundRectPath(ctx, x + tilePx * 0.18, y + tilePx * 0.38, tilePx * 0.64, tilePx * 0.44, tilePx * 0.08);
  ctx.fill();

  // Quilted cushion opening
  ctx.fillStyle = '#241a2e';
  ctx.beginPath();
  ctx.arc(cx, y + tilePx * 0.64, tilePx * 0.18, Math.PI, 0);
  ctx.lineTo(cx + tilePx * 0.18, y + tilePx * 0.82);
  ctx.lineTo(cx - tilePx * 0.18, y + tilePx * 0.82);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = PALETTE.catHeartPink;
  ctx.beginPath();
  ctx.ellipse(cx, y + tilePx * 0.78, tilePx * 0.17, tilePx * 0.07, 0, 0, Math.PI * 2);
  ctx.fill();

  // Pitched shingle awning
  ctx.fillStyle = level >= 2 ? PALETTE.pumpkinMid : PALETTE.roofTeal;
  ctx.beginPath();
  ctx.moveTo(x + tilePx * 0.1, y + tilePx * 0.44);
  ctx.lineTo(cx, y + tilePx * 0.14);
  ctx.lineTo(x + tilePx * 0.9, y + tilePx * 0.44);
  ctx.closePath();
  ctx.fill();

  if (litStrength > 0.2) {
    ctx.fillStyle = PALETTE.hearthGold;
    ctx.beginPath();
    ctx.arc(cx, y + tilePx * 0.29, tilePx * 0.06, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawWorkplaceBuilding(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  tilePx: number,
  wallColor: string,
  roofColor: string,
  prop: 'logs' | 'pumpkins' | 'stone' | 'gear',
  level: number,
  litStrength: number,
  timeSec = 0,
): void {
  const cx = x + w * 0.5;
  drawSoftShadow(ctx, cx, y + h * 0.86, w * 0.46, h * 0.18, 0.38);

  ctx.fillStyle = wallColor;
  roundRectPath(ctx, x + w * 0.1, y + h * 0.36, w * 0.8, h * 0.48, tilePx * 0.08);
  ctx.fill();

  ctx.fillStyle = roofColor;
  ctx.beginPath();
  ctx.moveTo(x + w * 0.05, y + h * 0.42);
  ctx.lineTo(x + w * 0.2, y + h * 0.12);
  ctx.lineTo(x + w * 0.8, y + h * 0.12);
  ctx.lineTo(x + w * 0.95, y + h * 0.42);
  ctx.closePath();
  ctx.fill();

  if (level >= 2) {
    ctx.strokeStyle = PALETTE.brassGold;
    ctx.lineWidth = Math.max(1.5, tilePx * 0.05);
    ctx.stroke();
  }

  drawGlowingWindow(ctx, x + w * 0.18, y + h * 0.46, w * 0.22, h * 0.22, PALETTE.candleAmber, Math.max(0.4, litStrength), false);

  // Distinctive workplace prop silhouette on the right apron
  if (prop === 'logs') {
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = PALETTE.timberLight;
      ctx.beginPath();
      ctx.arc(x + w * (0.58 + i * 0.1), y + h * 0.74, tilePx * 0.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#c49664';
      ctx.beginPath();
      ctx.arc(x + w * (0.58 + i * 0.1), y + h * 0.74, tilePx * 0.07, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (prop === 'pumpkins') {
    for (const pxOff of [0.58, 0.74]) {
      ctx.fillStyle = PALETTE.pumpkinBright;
      ctx.beginPath();
      ctx.ellipse(x + w * pxOff, y + h * 0.74, tilePx * 0.15, tilePx * 0.12, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (prop === 'stone') {
    ctx.fillStyle = PALETTE.stoneLight;
    ctx.fillRect(x + w * 0.52, y + h * 0.62, w * 0.18, h * 0.18);
    ctx.fillStyle = PALETTE.stoneBase;
    ctx.fillRect(x + w * 0.66, y + h * 0.56, w * 0.18, h * 0.24);
  } else if (prop === 'gear') {
    ctx.save();
    ctx.translate(cx + w * 0.2, y + h * 0.26);
    ctx.rotate(timeSec * 1.4);
    ctx.strokeStyle = PALETTE.brassGold;
    ctx.lineWidth = Math.max(2, tilePx * 0.07);
    ctx.beginPath();
    ctx.arc(0, 0, tilePx * 0.17, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * tilePx * 0.14, Math.sin(a) * tilePx * 0.14);
      ctx.lineTo(Math.cos(a) * tilePx * 0.25, Math.sin(a) * tilePx * 0.25);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawApothecaryHut(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  tilePx: number,
  level: number,
  litStrength: number,
  timeSec: number,
): void {
  const cx = x + w * 0.5;
  drawSoftShadow(ctx, cx, y + h * 0.86, w * 0.44, h * 0.18, 0.38);

  ctx.fillStyle = '#4e415e';
  roundRectPath(ctx, x + w * 0.16, y + h * 0.42, w * 0.68, h * 0.42, tilePx * 0.1);
  ctx.fill();

  // Tall crooked witch-hat conical roof!
  ctx.fillStyle = level >= 2 ? '#452666' : '#322047';
  ctx.beginPath();
  ctx.moveTo(x + w * 0.04, y + h * 0.46);
  ctx.quadraticCurveTo(cx - w * 0.06, y + h * 0.08, cx + w * 0.08, y - h * 0.12);
  ctx.quadraticCurveTo(cx + w * 0.2, y + h * 0.18, x + w * 0.96, y + h * 0.46);
  ctx.closePath();
  ctx.fill();

  drawGlowingWindow(ctx, x + w * 0.24, y + h * 0.5, w * 0.22, h * 0.22, PALETTE.spectralMint, Math.max(0.55, litStrength));

  // Bubbling glowing cauldron outside
  const caulX = x + w * 0.72;
  const caulY = y + h * 0.74;
  ctx.fillStyle = PALETTE.ironDark;
  ctx.beginPath();
  ctx.arc(caulX, caulY, tilePx * 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = PALETTE.spectralMint;
  ctx.beginPath();
  ctx.ellipse(caulX, caulY - tilePx * 0.1, tilePx * 0.15, tilePx * 0.06, 0, 0, Math.PI * 2);
  ctx.fill();
  const bubY = caulY - tilePx * (0.2 + ((timeSec * 0.6) % 0.24));
  ctx.fillStyle = rgba(PALETTE.spectralMint, 0.75);
  ctx.beginPath();
  ctx.arc(caulX + Math.sin(timeSec * 4) * tilePx * 0.05, bubY, tilePx * 0.05, 0, Math.PI * 2);
  ctx.fill();
}

function drawLanternWorkshop(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  tilePx: number,
  level: number,
  litStrength: number,
  timeSec: number,
): void {
  const cx = x + w * 0.5;
  drawSoftShadow(ctx, cx, y + h * 0.86, w * 0.45, h * 0.18, 0.38);

  ctx.fillStyle = '#5c464f';
  roundRectPath(ctx, x + w * 0.12, y + h * 0.36, w * 0.76, h * 0.48, tilePx * 0.08);
  ctx.fill();

  ctx.fillStyle = level >= 2 ? '#295761' : PALETTE.roofTeal;
  ctx.beginPath();
  ctx.moveTo(x + w * 0.04, y + h * 0.42);
  ctx.lineTo(cx, y + h * 0.06);
  ctx.lineTo(x + w * 0.96, y + h * 0.42);
  ctx.closePath();
  ctx.fill();

  drawGlowingWindow(ctx, x + w * 0.22, y + h * 0.48, w * 0.56, h * 0.24, PALETTE.hearthGold, Math.max(0.65, litStrength), false);

  // String of swaying glowing lanterns under the eave
  for (let i = 0; i < 3; i++) {
    const lx = x + w * (0.24 + i * 0.26);
    const ly = y + h * 0.44 + Math.sin(timeSec * 3 + i) * tilePx * 0.025;
    ctx.fillStyle = i === 1 ? PALETTE.spectralMint : PALETTE.hearthGold;
    ctx.beginPath();
    ctx.arc(lx, ly, tilePx * 0.09, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawHearthBakery(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  tilePx: number,
  level: number,
  litStrength: number,
  timeSec: number,
): void {
  const cx = x + w * 0.5;
  drawSoftShadow(ctx, cx, y + h * 0.88, w * 0.48, h * 0.16, 0.4);

  // Warm stone bread oven dome on left
  ctx.fillStyle = PALETTE.stoneBase;
  ctx.beginPath();
  ctx.arc(x + w * 0.18, y + h * 0.62, tilePx * 0.45, Math.PI, 0);
  ctx.lineTo(x + w * 0.33, y + h * 0.84);
  ctx.lineTo(x + w * 0.04, y + h * 0.84);
  ctx.closePath();
  ctx.fill();
  drawFlame(ctx, x + w * 0.18, y + h * 0.8, tilePx * 0.13, timeSec, 1.2);

  // Main timber tavern hall
  ctx.fillStyle = '#8f5938';
  roundRectPath(ctx, x + w * 0.22, y + h * 0.34, w * 0.7, h * 0.5, tilePx * 0.08);
  ctx.fill();

  // Warm autumn roof + striped awning
  ctx.fillStyle = level >= 2 ? '#782e2e' : '#5e2c33';
  ctx.beginPath();
  ctx.moveTo(x + w * 0.16, y + h * 0.38);
  ctx.lineTo(x + w * 0.32, y + h * 0.08);
  ctx.lineTo(x + w * 0.84, y + h * 0.08);
  ctx.lineTo(x + w * 0.96, y + h * 0.38);
  ctx.closePath();
  ctx.fill();

  drawGlowingWindow(ctx, x + w * 0.3, y + h * 0.48, w * 0.22, h * 0.24, PALETTE.hearthGold, Math.max(0.65, litStrength));
  drawGlowingWindow(ctx, x + w * 0.62, y + h * 0.48, w * 0.22, h * 0.24, PALETTE.hearthGold, Math.max(0.65, litStrength));
}

function drawWatchpost(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  tilePx: number,
  level: number,
  litStrength: number,
): void {
  const cx = x + w * 0.5;
  drawSoftShadow(ctx, cx, y + h * 0.86, w * 0.44, h * 0.18, 0.38);

  // Stone crenellated guard tower base
  ctx.fillStyle = PALETTE.stoneDark;
  roundRectPath(ctx, x + w * 0.18, y + h * 0.22, w * 0.64, h * 0.62, tilePx * 0.08);
  ctx.fill();

  ctx.fillStyle = level >= 2 ? '#36507d' : '#2a3d61';
  ctx.beginPath();
  ctx.moveTo(x + w * 0.1, y + h * 0.28);
  ctx.lineTo(cx, y - h * 0.04);
  ctx.lineTo(x + w * 0.9, y + h * 0.28);
  ctx.closePath();
  ctx.fill();

  // Shield crest
  ctx.fillStyle = PALETTE.brassGold;
  ctx.beginPath();
  ctx.moveTo(cx, y + h * 0.42);
  ctx.lineTo(cx + w * 0.14, y + h * 0.48);
  ctx.lineTo(cx + w * 0.11, y + h * 0.66);
  ctx.lineTo(cx, y + h * 0.73);
  ctx.lineTo(cx - w * 0.11, y + h * 0.66);
  ctx.lineTo(cx - w * 0.14, y + h * 0.48);
  ctx.closePath();
  ctx.fill();

  drawGlowingWindow(ctx, cx - w * 0.1, y + h * 0.26, w * 0.2, h * 0.12, PALETTE.hearthGold, Math.max(0.55, litStrength), false);
}

function drawHearthBeacon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  tilePx: number,
  level: number,
  overbright: boolean,
  timeSec: number,
): void {
  drawSoftShadow(ctx, cx, cy + tilePx * 0.3, tilePx * 0.34, tilePx * 0.15, 0.36);

  // Carved stone & iron brazier pedestal
  ctx.fillStyle = PALETTE.stoneDark;
  ctx.beginPath();
  ctx.moveTo(cx - tilePx * 0.26, cy + tilePx * 0.28);
  ctx.lineTo(cx - tilePx * 0.18, cy - tilePx * 0.04);
  ctx.lineTo(cx + tilePx * 0.18, cy - tilePx * 0.04);
  ctx.lineTo(cx + tilePx * 0.26, cy + tilePx * 0.28);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = level >= 2 ? PALETTE.brassDark : PALETTE.ironDark;
  ctx.beginPath();
  ctx.ellipse(cx, cy - tilePx * 0.04, tilePx * 0.28, tilePx * 0.12, 0, 0, Math.PI * 2);
  ctx.fill();

  const flameSize = tilePx * (overbright ? 0.27 : level >= 2 ? 0.23 : 0.19);
  drawFlame(
    ctx,
    cx,
    cy - tilePx * 0.02,
    flameSize,
    timeSec,
    cx * 0.1,
    overbright ? PALETTE.hearthGold : PALETTE.pumpkinBright,
    PALETTE.hearthCore,
  );
}

function drawLanternSpire(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  tilePx: number,
  level: number,
  overbright: boolean,
  timeSec: number,
): void {
  drawSoftShadow(ctx, cx, cy + tilePx * 0.3, tilePx * 0.3, tilePx * 0.14, 0.38);

  // Tall gothic stone-and-brass obelisk
  ctx.fillStyle = PALETTE.stoneDark;
  ctx.beginPath();
  ctx.moveTo(cx - tilePx * 0.22, cy + tilePx * 0.28);
  ctx.lineTo(cx - tilePx * 0.1, cy - tilePx * 0.42);
  ctx.lineTo(cx + tilePx * 0.1, cy - tilePx * 0.42);
  ctx.lineTo(cx + tilePx * 0.22, cy + tilePx * 0.28);
  ctx.closePath();
  ctx.fill();

  // Floating radiant lantern crystal
  const bob = Math.sin(timeSec * 3.5 + cx) * tilePx * 0.04;
  const crystalY = cy - tilePx * 0.52 + bob;
  const glowColor = overbright ? PALETTE.hearthCore : level >= 2 ? PALETTE.spectralMint : PALETTE.hearthGold;
  ctx.fillStyle = rgba(glowColor, 0.3);
  ctx.beginPath();
  ctx.arc(cx, crystalY, tilePx * 0.26, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = glowColor;
  ctx.beginPath();
  ctx.moveTo(cx, crystalY - tilePx * 0.18);
  ctx.lineTo(cx + tilePx * 0.12, crystalY);
  ctx.lineTo(cx, crystalY + tilePx * 0.18);
  ctx.lineTo(cx - tilePx * 0.12, crystalY);
  ctx.closePath();
  ctx.fill();
}

function drawCandleTurret(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  tilePx: number,
  level: number,
  angle: number,
  timeSec: number,
): void {
  drawSoftShadow(ctx, cx, cy + tilePx * 0.28, tilePx * 0.32, tilePx * 0.14, 0.34);

  // Octagonal timber & brass base
  ctx.fillStyle = PALETTE.timberBase;
  ctx.beginPath();
  ctx.arc(cx, cy + tilePx * 0.04, tilePx * 0.28, 0, Math.PI * 2);
  ctx.fill();

  // Directional wax-caster nozzle
  ctx.save();
  ctx.translate(cx, cy - tilePx * 0.02);
  ctx.rotate(angle);
  ctx.fillStyle = level >= 2 ? PALETTE.brassGold : PALETTE.ironHighlight;
  ctx.fillRect(0, -tilePx * 0.07, tilePx * 0.32, tilePx * 0.14);
  ctx.restore();

  // Cozy tall beeswax candle center
  ctx.fillStyle = '#f5ebd6';
  roundRectPath(ctx, cx - tilePx * 0.12, cy - tilePx * 0.28, tilePx * 0.24, tilePx * 0.34, tilePx * 0.05);
  ctx.fill();
  drawFlame(ctx, cx, cy - tilePx * 0.28, tilePx * (level >= 2 ? 0.15 : 0.12), timeSec, cx * 0.2);
}

function drawJackOCannon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  tilePx: number,
  level: number,
  angle: number,
  timeSec: number,
): void {
  drawSoftShadow(ctx, cx, cy + tilePx * 0.3, tilePx * 0.36, tilePx * 0.16, 0.38);

  // Heavy carriage wheel base
  ctx.fillStyle = PALETTE.timberDark;
  roundRectPath(ctx, cx - tilePx * 0.32, cy - tilePx * 0.04, tilePx * 0.64, tilePx * 0.32, tilePx * 0.08);
  ctx.fill();

  // Rotating iron mortar barrel
  ctx.save();
  ctx.translate(cx, cy - tilePx * 0.04);
  ctx.rotate(angle);
  ctx.fillStyle = level >= 2 ? '#3e3952' : PALETTE.ironDark;
  roundRectPath(ctx, -tilePx * 0.14, -tilePx * 0.14, tilePx * 0.5, tilePx * 0.28, tilePx * 0.08);
  ctx.fill();
  ctx.fillStyle = PALETTE.pumpkinBright;
  ctx.beginPath();
  ctx.arc(tilePx * 0.34, 0, tilePx * 0.07, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Grinning pumpkin crest on top
  ctx.fillStyle = PALETTE.pumpkinMid;
  ctx.beginPath();
  ctx.arc(cx, cy - tilePx * 0.08, tilePx * 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = PALETTE.hearthGold;
  ctx.beginPath();
  ctx.arc(cx - tilePx * 0.07, cy - tilePx * 0.1, tilePx * 0.035, 0, Math.PI * 2);
  ctx.arc(cx + tilePx * 0.07, cy - tilePx * 0.1, tilePx * 0.035, 0, Math.PI * 2);
  ctx.fill();
  drawSparkleStar(ctx, cx, cy - tilePx * 0.3, tilePx * 0.09, PALETTE.hearthGold, 0.6 + Math.sin(timeSec * 9) * 0.3);
}

function drawBrambleSnare(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  tilePx: number,
  level: number,
  pulseTimer: number,
  timeSec: number,
): void {
  const pulse = pulseTimer > 0 ? 1.15 : 1 + Math.sin(timeSec * 2.4 + cx) * 0.04;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(pulse, pulse);

  ctx.strokeStyle = level >= 2 ? '#6e3a7d' : PALETTE.brambleVine;
  ctx.lineWidth = Math.max(2, tilePx * 0.07);
  ctx.beginPath();
  ctx.arc(0, 0, tilePx * 0.3, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = PALETTE.brambleViolet;
  ctx.lineWidth = Math.max(1.5, tilePx * 0.05);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * tilePx * 0.12, Math.sin(a) * tilePx * 0.12);
    ctx.lineTo(Math.cos(a + 0.3) * tilePx * 0.34, Math.sin(a + 0.3) * tilePx * 0.34);
    ctx.stroke();
  }
  ctx.restore();
}

function drawSaltBellWard(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  tilePx: number,
  level: number,
  pulseTimer: number,
  timeSec: number,
): void {
  drawSoftShadow(ctx, cx, cy + tilePx * 0.3, tilePx * 0.32, tilePx * 0.14, 0.34);

  // Arched driftwood gallows frame
  ctx.strokeStyle = PALETTE.timberLight;
  ctx.lineWidth = Math.max(2.5, tilePx * 0.09);
  ctx.beginPath();
  ctx.moveTo(cx - tilePx * 0.24, cy + tilePx * 0.28);
  ctx.lineTo(cx - tilePx * 0.24, cy - tilePx * 0.24);
  ctx.quadraticCurveTo(cx, cy - tilePx * 0.42, cx + tilePx * 0.24, cy - tilePx * 0.24);
  ctx.lineTo(cx + tilePx * 0.24, cy + tilePx * 0.28);
  ctx.stroke();

  // Swinging silver sea-salt bell
  const swing = pulseTimer > 0 ? Math.sin(timeSec * 22) * 0.35 : Math.sin(timeSec * 2 + cx) * 0.06;
  ctx.save();
  ctx.translate(cx, cy - tilePx * 0.26);
  ctx.rotate(swing);
  ctx.fillStyle = level >= 2 ? PALETTE.spectralMint : PALETTE.seaSaltIce;
  ctx.beginPath();
  ctx.moveTo(-tilePx * 0.08, 0);
  ctx.lineTo(tilePx * 0.08, 0);
  ctx.lineTo(tilePx * 0.16, tilePx * 0.28);
  ctx.lineTo(-tilePx * 0.16, tilePx * 0.28);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawBriarWall(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  tilePx: number,
  level: number,
  wallMask: number,
): void {
  const cx = x + tilePx * 0.5;
  const cy = y + tilePx * 0.54;
  const railColor = level >= 2 ? PALETTE.ironHighlight : PALETTE.timberLight;
  const postColor = level >= 2 ? PALETTE.ironDark : PALETTE.timberDark;

  ctx.strokeStyle = railColor;
  ctx.lineWidth = Math.max(2.5, tilePx * 0.16);
  ctx.lineCap = 'round';
  // High nibble of pathWallMask (already shifted to 0..15): N=1, E=2, S=4, W=8
  if (wallMask & 1) {
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx, y);
    ctx.stroke();
  }
  if (wallMask & 2) {
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(x + tilePx, cy);
    ctx.stroke();
  }
  if (wallMask & 4) {
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx, y + tilePx);
    ctx.stroke();
  }
  if (wallMask & 8) {
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(x, cy);
    ctx.stroke();
  }

  // Center fence post & finial
  drawSoftShadow(ctx, cx, cy + tilePx * 0.16, tilePx * 0.22, tilePx * 0.1, 0.3);
  ctx.fillStyle = postColor;
  roundRectPath(ctx, cx - tilePx * 0.14, cy - tilePx * 0.24, tilePx * 0.28, tilePx * 0.42, tilePx * 0.06);
  ctx.fill();

  if (level >= 2) {
    ctx.fillStyle = PALETTE.brassGold;
    ctx.beginPath();
    ctx.arc(cx, cy - tilePx * 0.26, tilePx * 0.075, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawPumpkinLamp(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  tilePx: number,
  level: number,
  timeSec: number,
): void {
  drawSoftShadow(ctx, cx, cy + tilePx * 0.28, tilePx * 0.2, tilePx * 0.09, 0.3);
  ctx.strokeStyle = PALETTE.ironDark;
  ctx.lineWidth = Math.max(2, tilePx * 0.07);
  ctx.beginPath();
  ctx.moveTo(cx - tilePx * 0.08, cy + tilePx * 0.26);
  ctx.lineTo(cx - tilePx * 0.08, cy - tilePx * 0.26);
  ctx.quadraticCurveTo(cx - tilePx * 0.08, cy - tilePx * 0.38, cx + tilePx * 0.1, cy - tilePx * 0.28);
  ctx.stroke();

  const sway = Math.sin(timeSec * 3.2 + cx) * tilePx * 0.02;
  ctx.fillStyle = level >= 2 ? PALETTE.hearthGold : PALETTE.pumpkinBright;
  ctx.beginPath();
  ctx.arc(cx + tilePx * 0.1 + sway, cy - tilePx * 0.16, tilePx * 0.14, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = PALETTE.hearthCore;
  ctx.beginPath();
  ctx.arc(cx + tilePx * 0.1 + sway, cy - tilePx * 0.16, tilePx * 0.06, 0, Math.PI * 2);
  ctx.fill();
}

function drawAutumnBench(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  tilePx: number,
): void {
  drawSoftShadow(ctx, cx, cy + tilePx * 0.2, tilePx * 0.36, tilePx * 0.12, 0.3);
  ctx.fillStyle = PALETTE.timberDark;
  ctx.fillRect(cx - tilePx * 0.28, cy + tilePx * 0.06, tilePx * 0.08, tilePx * 0.16);
  ctx.fillRect(cx + tilePx * 0.2, cy + tilePx * 0.06, tilePx * 0.08, tilePx * 0.16);

  ctx.fillStyle = PALETTE.timberLight;
  roundRectPath(ctx, cx - tilePx * 0.34, cy - tilePx * 0.04, tilePx * 0.68, tilePx * 0.14, tilePx * 0.04);
  ctx.fill();
  ctx.fillStyle = PALETTE.timberBase;
  roundRectPath(ctx, cx - tilePx * 0.32, cy - tilePx * 0.2, tilePx * 0.64, tilePx * 0.12, tilePx * 0.04);
  ctx.fill();
}

function drawFestivalBanner(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  tilePx: number,
  timeSec: number,
): void {
  const wave = Math.sin(timeSec * 4 + x * 0.1) * tilePx * 0.04;
  ctx.fillStyle = PALETTE.timberDark;
  ctx.fillRect(x + tilePx * 0.14, y + tilePx * 0.18, tilePx * 0.08, tilePx * 0.66);
  ctx.fillRect(x + tilePx * 0.78, y + tilePx * 0.18, tilePx * 0.08, tilePx * 0.66);

  const flags = [PALETTE.pumpkinBright, PALETTE.hearthGold, PALETTE.brambleViolet];
  for (let i = 0; i < 3; i++) {
    const fx = x + tilePx * (0.24 + i * 0.18);
    ctx.fillStyle = flags[i];
    ctx.beginPath();
    ctx.moveTo(fx, y + tilePx * 0.24);
    ctx.lineTo(fx + tilePx * 0.16, y + tilePx * 0.24);
    ctx.lineTo(fx + tilePx * 0.08 + wave, y + tilePx * 0.44);
    ctx.closePath();
    ctx.fill();
  }
}

/**
 * Draws all 8 Island Shrines & Coastal Landmarks (veiled Miasma form vs cleansed radiant form).
 */
export function drawShrineSprite(
  ctx: CanvasRenderingContext2D,
  shrine: ShrineEntity,
  screenX: number,
  screenY: number,
  tilePx: number,
  timeSec: number,
): void {
  const cx = screenX + tilePx * 0.5;
  const cy = screenY + tilePx * 0.52;
  const pulse = 0.65 + Math.sin(timeSec * 3.2 + shrine.tx) * 0.3;
  const glowColor = shrine.cleansed ? PALETTE.spectralMint : PALETTE.moonLavender;

  drawSoftShadow(ctx, cx, screenY + tilePx * 0.84, tilePx * 0.48, tilePx * 0.2, 0.4);

  // Enchanted base plinth ring
  ctx.strokeStyle = rgba(glowColor, shrine.cleansed ? 0.72 : 0.4);
  ctx.lineWidth = Math.max(2, tilePx * 0.06);
  ctx.beginPath();
  ctx.ellipse(cx, screenY + tilePx * 0.72, tilePx * 0.46, tilePx * 0.22, 0, 0, Math.PI * 2);
  ctx.stroke();

  switch (shrine.shrineId) {
    case 'hollow_hearth_stump': {
      ctx.fillStyle = shrine.cleansed ? PALETTE.timberBase : '#352f3d';
      ctx.beginPath();
      ctx.moveTo(cx - tilePx * 0.42, screenY + tilePx * 0.76);
      ctx.lineTo(cx - tilePx * 0.28, screenY + tilePx * 0.14);
      ctx.lineTo(cx + tilePx * 0.28, screenY + tilePx * 0.14);
      ctx.lineTo(cx + tilePx * 0.42, screenY + tilePx * 0.76);
      ctx.closePath();
      ctx.fill();
      if (shrine.cleansed) {
        drawFlame(ctx, cx, screenY + tilePx * 0.56, tilePx * 0.2, timeSec, 0.5);
      } else {
        ctx.fillStyle = rgba(PALETTE.moonLavender, pulse * 0.6);
        ctx.beginPath();
        ctx.arc(cx, cy, tilePx * 0.14, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'sun_gourd_shrine': {
      ctx.strokeStyle = PALETTE.timberLight;
      ctx.lineWidth = Math.max(2.5, tilePx * 0.09);
      ctx.beginPath();
      ctx.moveTo(cx, screenY + tilePx * 0.78);
      ctx.lineTo(cx, screenY + tilePx * 0.06);
      ctx.moveTo(cx - tilePx * 0.34, screenY + tilePx * 0.32);
      ctx.lineTo(cx + tilePx * 0.34, screenY + tilePx * 0.32);
      ctx.stroke();

      ctx.fillStyle = shrine.cleansed ? PALETTE.hearthGold : '#6e5c5c';
      ctx.beginPath();
      ctx.arc(cx, screenY + tilePx * 0.18, tilePx * 0.2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'forgotten_wishing_well': {
      ctx.fillStyle = shrine.cleansed ? PALETTE.stoneLight : '#3b424d';
      ctx.beginPath();
      ctx.ellipse(cx, screenY + tilePx * 0.66, tilePx * 0.36, tilePx * 0.18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = shrine.cleansed ? PALETTE.wispTeal : '#253540';
      ctx.beginPath();
      ctx.ellipse(cx, screenY + tilePx * 0.6, tilePx * 0.24, tilePx * 0.1, 0, 0, Math.PI * 2);
      ctx.fill();
      // Well gable roof
      ctx.fillStyle = shrine.cleansed ? PALETTE.roofTeal : '#252936';
      ctx.beginPath();
      ctx.moveTo(cx - tilePx * 0.4, screenY + tilePx * 0.28);
      ctx.lineTo(cx, screenY - tilePx * 0.04);
      ctx.lineTo(cx + tilePx * 0.4, screenY + tilePx * 0.28);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case 'ancient_runed_waystone': {
      ctx.fillStyle = shrine.cleansed ? '#5c5875' : '#2d2b3b';
      ctx.beginPath();
      ctx.moveTo(cx - tilePx * 0.22, screenY + tilePx * 0.78);
      ctx.lineTo(cx - tilePx * 0.14, screenY - tilePx * 0.08);
      ctx.lineTo(cx, screenY - tilePx * 0.22);
      ctx.lineTo(cx + tilePx * 0.14, screenY - tilePx * 0.08);
      ctx.lineTo(cx + tilePx * 0.22, screenY + tilePx * 0.78);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = rgba(PALETTE.moonLavender, pulse);
      ctx.lineWidth = Math.max(2, tilePx * 0.06);
      ctx.beginPath();
      ctx.moveTo(cx, screenY + tilePx * 0.02);
      ctx.lineTo(cx, screenY + tilePx * 0.56);
      ctx.stroke();
      break;
    }

    case 'cinder_press_arbor': {
      ctx.strokeStyle = shrine.cleansed ? '#8c3d32' : '#3d3038';
      ctx.lineWidth = Math.max(3, tilePx * 0.11);
      ctx.beginPath();
      ctx.arc(cx, screenY + tilePx * 0.44, tilePx * 0.36, Math.PI, 0);
      ctx.stroke();
      ctx.fillStyle = shrine.cleansed ? '#e85d3f' : '#57424a';
      ctx.beginPath();
      ctx.arc(cx, screenY + tilePx * 0.64, tilePx * 0.18, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'witchstone_bell_tower': {
      ctx.fillStyle = '#2c2738';
      ctx.fillRect(cx - tilePx * 0.22, screenY + tilePx * 0.02, tilePx * 0.44, tilePx * 0.74);
      ctx.fillStyle = shrine.cleansed ? PALETTE.witchstonePurple : '#54466b';
      ctx.beginPath();
      ctx.arc(cx, screenY + tilePx * 0.3, tilePx * 0.16, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'old_ferry_pier': {
      ctx.fillStyle = PALETTE.pierWood;
      roundRectPath(ctx, screenX + tilePx * 0.06, screenY + tilePx * 0.38, tilePx * 0.88, tilePx * 0.38, tilePx * 0.06);
      ctx.fill();
      // Mooring lantern post + cozy autumn ferry skiff when cleansed
      ctx.fillStyle = PALETTE.timberDark;
      ctx.fillRect(cx - tilePx * 0.32, screenY + tilePx * 0.04, tilePx * 0.08, tilePx * 0.42);
      if (shrine.cleansed) {
        drawFlame(ctx, cx - tilePx * 0.28, screenY + tilePx * 0.08, tilePx * 0.12, timeSec, 2.2);
        const bob = Math.sin(timeSec * 2.4) * tilePx * 0.04;
        ctx.fillStyle = '#a85a3a';
        ctx.beginPath();
        ctx.arc(cx + tilePx * 0.16, screenY + tilePx * 0.56 + bob, tilePx * 0.24, 0, Math.PI);
        ctx.fill();
      }
      break;
    }

    case 'sunken_lighthouse_cape': {
      ctx.fillStyle = PALETTE.stoneDark;
      ctx.beginPath();
      ctx.arc(cx, screenY + tilePx * 0.62, tilePx * 0.42, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = rgba(PALETTE.hearthGold, pulse);
      ctx.lineWidth = Math.max(2, tilePx * 0.07);
      ctx.beginPath();
      ctx.arc(cx, screenY + tilePx * 0.62, tilePx * 0.28, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
  }

  // Daily blessing ready sparkle star!
  if (shrine.cleansed && !shrine.usedToday) {
    drawSparkleStar(ctx, cx, screenY - tilePx * 0.12, tilePx * 0.18, PALETTE.hearthGold, pulse);
  }
}
