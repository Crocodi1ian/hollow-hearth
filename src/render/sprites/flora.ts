import type { ContentRegistries } from '../../content/registry.ts';
import type { CropEntity, ObstacleEntity } from '../../sim/state.ts';
import { getBiomePalette, lerpHex, PALETTE, rgba } from '../palette.ts';
import { drawMiniHpBar, drawSoftShadow, drawSparkleStar, hash2D, roundRectPath } from './primitives.ts';

/**
 * Draws all 6 island flora/obstacle kinds with biome-aware tinting and gentle wind sway.
 */
export function drawObstacleSprite(
  ctx: CanvasRenderingContext2D,
  obs: ObstacleEntity,
  screenX: number,
  screenY: number,
  tilePx: number,
  biomeIndex: number,
  miasma: number,
  timeSec: number,
): void {
  const cx = screenX + tilePx * 0.5;
  const baseY = screenY + tilePx * 0.78;
  const seed = hash2D(obs.tx, obs.ty, 7);
  const sway = Math.sin(timeSec * 1.8 + obs.tx * 0.7 + obs.ty * 0.5) * tilePx * 0.025;
  const bp = getBiomePalette(biomeIndex);
  const desat = Math.min(0.7, miasma * 0.65);

  switch (obs.kind) {
    case 'pine_tree': {
      drawSoftShadow(ctx, cx, baseY + tilePx * 0.04, tilePx * 0.36, tilePx * 0.16, 0.38);
      // Trunk
      ctx.fillStyle = lerpHex(PALETTE.timberDark, '#24232d', desat);
      ctx.fillRect(cx - tilePx * 0.09, baseY - tilePx * 0.24, tilePx * 0.18, tilePx * 0.28);

      // 3 layered evergreen tiers
      const dark = lerpHex(PALETTE.pineDark, '#191e29', desat);
      const mid = lerpHex(PALETTE.pineMid, '#242c38', desat);
      const light = lerpHex(PALETTE.pineLight, '#35404d', desat);
      const tiers: Array<[number, number, number, string]> = [
        [0.44, 0.42, 0.16, dark],
        [0.36, 0.4, 0.42, mid],
        [0.26, 0.36, 0.66, light],
      ];
      for (let i = 0; i < tiers.length; i++) {
        const [hw, h, yOff, fill] = tiers[i];
        const tierSway = sway * (i + 1) * 0.55;
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.moveTo(cx + tierSway, baseY - tilePx * (yOff + h));
        ctx.lineTo(cx - tilePx * hw, baseY - tilePx * yOff);
        ctx.quadraticCurveTo(cx, baseY - tilePx * (yOff - 0.06), cx + tilePx * hw, baseY - tilePx * yOff);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }

    case 'autumn_maple': {
      drawSoftShadow(ctx, cx, baseY + tilePx * 0.04, tilePx * 0.4, tilePx * 0.17, 0.36);
      // Crooked warm trunk
      ctx.strokeStyle = lerpHex(PALETTE.timberBase, '#2d2833', desat);
      ctx.lineWidth = Math.max(2.5, tilePx * 0.13);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx, baseY + tilePx * 0.02);
      ctx.quadraticCurveTo(cx - tilePx * 0.06, baseY - tilePx * 0.25, cx + sway * 0.4, baseY - tilePx * 0.52);
      ctx.stroke();

      // Lush autumn crimson/amber canopy puffs
      const primary =
        biomeIndex === 5
          ? lerpHex('#cf4134', '#3d2c36', desat)
          : lerpHex(seed > 0.5 ? PALETTE.autumnOrange : PALETTE.autumnRed, '#42333b', desat);
      const highlight = lerpHex(PALETTE.autumnGold, '#5a4d54', desat);
      const puffs: Array<[number, number, number, string]> = [
        [-0.2, -0.54, 0.23, primary],
        [0.2, -0.52, 0.22, primary],
        [0, -0.7, 0.26, primary],
        [-0.06, -0.75, 0.15, highlight],
        [0.14, -0.58, 0.12, highlight],
      ];
      for (const [ox, oy, rad, col] of puffs) {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(cx + ox * tilePx + sway, baseY + oy * tilePx, rad * tilePx, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'stone_boulder': {
      drawSoftShadow(ctx, cx, baseY + tilePx * 0.03, tilePx * 0.36, tilePx * 0.16, 0.35);
      const baseStone = lerpHex(PALETTE.stoneDark, '#272633', desat);
      const midStone = lerpHex(PALETTE.stoneBase, '#3d3c4a', desat);
      const topStone = lerpHex(PALETTE.stoneLight, '#575666', desat);

      ctx.fillStyle = baseStone;
      ctx.beginPath();
      ctx.moveTo(cx - tilePx * 0.34, baseY + tilePx * 0.02);
      ctx.lineTo(cx - tilePx * 0.3, baseY - tilePx * 0.24);
      ctx.lineTo(cx - tilePx * 0.06, baseY - tilePx * 0.38);
      ctx.lineTo(cx + tilePx * 0.24, baseY - tilePx * 0.28);
      ctx.lineTo(cx + tilePx * 0.34, baseY);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = midStone;
      ctx.beginPath();
      ctx.moveTo(cx - tilePx * 0.26, baseY - tilePx * 0.04);
      ctx.lineTo(cx - tilePx * 0.22, baseY - tilePx * 0.22);
      ctx.lineTo(cx - tilePx * 0.04, baseY - tilePx * 0.34);
      ctx.lineTo(cx + tilePx * 0.18, baseY - tilePx * 0.24);
      ctx.lineTo(cx + tilePx * 0.2, baseY - tilePx * 0.04);
      ctx.closePath();
      ctx.fill();

      // Highlight facet + moss cap
      ctx.fillStyle = topStone;
      ctx.beginPath();
      ctx.moveTo(cx - tilePx * 0.18, baseY - tilePx * 0.2);
      ctx.lineTo(cx - tilePx * 0.04, baseY - tilePx * 0.32);
      ctx.lineTo(cx + tilePx * 0.1, baseY - tilePx * 0.22);
      ctx.closePath();
      ctx.fill();

      if (biomeIndex !== 6) {
        ctx.fillStyle = rgba(lerpHex(PALETTE.stoneMoss, bp.foggedAccent, desat), 0.72);
        ctx.beginPath();
        ctx.ellipse(cx - tilePx * 0.08, baseY - tilePx * 0.25, tilePx * 0.14, tilePx * 0.06, -0.2, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'bramble_patch': {
      drawSoftShadow(ctx, cx, baseY + tilePx * 0.02, tilePx * 0.34, tilePx * 0.14, 0.3);
      const vineCol = lerpHex(PALETTE.brambleVine, '#26332c', desat);
      const thornCol = lerpHex(PALETTE.brambleViolet, '#3b2e47', desat);
      ctx.strokeStyle = vineCol;
      ctx.lineWidth = Math.max(2, tilePx * 0.08);
      ctx.lineCap = 'round';
      for (let i = 0; i < 4; i++) {
        const angle = (i / 4) * Math.PI * 2 + seed;
        ctx.beginPath();
        ctx.arc(
          cx + Math.cos(angle) * tilePx * 0.1,
          baseY - tilePx * 0.12 + Math.sin(angle) * tilePx * 0.06,
          tilePx * 0.18,
          angle,
          angle + Math.PI * 1.15,
        );
        ctx.stroke();
      }
      // Small purple/amber berries
      for (let i = 0; i < 5; i++) {
        const a = i * 1.3 + seed * 4;
        const bx = cx + Math.cos(a) * tilePx * 0.18;
        const by = baseY - tilePx * 0.14 + Math.sin(a) * tilePx * 0.1;
        ctx.fillStyle = i % 2 === 0 ? thornCol : PALETTE.pumpkinBright;
        ctx.beginPath();
        ctx.arc(bx, by, tilePx * 0.055, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'witchstone_vein': {
      drawSoftShadow(ctx, cx, baseY + tilePx * 0.04, tilePx * 0.35, tilePx * 0.16, 0.38);
      // Dark obsidian base rock
      ctx.fillStyle = '#252130';
      ctx.beginPath();
      ctx.ellipse(cx, baseY - tilePx * 0.08, tilePx * 0.3, tilePx * 0.18, 0, 0, Math.PI * 2);
      ctx.fill();

      // Glowing crystal shards
      const pulse = 0.72 + Math.sin(timeSec * 3.2 + obs.tx) * 0.25;
      const shards: Array<[number, number, number, number]> = [
        [-0.14, 0.1, 0.12, 0.34],
        [0, 0.05, 0.15, 0.48],
        [0.14, 0.12, 0.11, 0.3],
      ];
      for (const [ox, oy, w, h] of shards) {
        ctx.fillStyle = PALETTE.witchstoneDeep;
        ctx.beginPath();
        ctx.moveTo(cx + ox * tilePx, baseY - tilePx * (oy + h));
        ctx.lineTo(cx + (ox - w * 0.5) * tilePx, baseY - tilePx * oy);
        ctx.lineTo(cx + (ox + w * 0.5) * tilePx, baseY - tilePx * oy);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = rgba(PALETTE.witchstonePurple, pulse);
        ctx.beginPath();
        ctx.moveTo(cx + ox * tilePx, baseY - tilePx * (oy + h));
        ctx.lineTo(cx + ox * tilePx, baseY - tilePx * oy);
        ctx.lineTo(cx + (ox + w * 0.48) * tilePx, baseY - tilePx * oy);
        ctx.closePath();
        ctx.fill();
      }
      drawSparkleStar(ctx, cx, baseY - tilePx * 0.52, tilePx * 0.1, PALETTE.moonLavender, pulse * 0.85);
      break;
    }

    case 'driftwood_pile': {
      drawSoftShadow(ctx, cx, baseY + tilePx * 0.03, tilePx * 0.35, tilePx * 0.14, 0.3);
      ctx.save();
      ctx.translate(cx, baseY - tilePx * 0.08);
      const logs: Array<[number, number, number, string]> = [
        [-0.22, -0.02, -0.25, '#6e6358'],
        [0.12, 0.05, 0.2, '#85786b'],
        [-0.05, -0.1, 0.08, '#9c9082'],
      ];
      for (const [ox, oy, rot, col] of logs) {
        ctx.save();
        ctx.translate(ox * tilePx, oy * tilePx);
        ctx.rotate(rot);
        ctx.fillStyle = lerpHex(col, '#373b42', desat);
        roundRectPath(ctx, -tilePx * 0.22, -tilePx * 0.06, tilePx * 0.44, tilePx * 0.12, tilePx * 0.05);
        ctx.fill();
        ctx.restore();
      }
      // Sea-salt crust flecks
      ctx.fillStyle = rgba(PALETTE.seaSaltIce, 0.65);
      ctx.beginPath();
      ctx.arc(-tilePx * 0.08, -tilePx * 0.1, tilePx * 0.04, 0, Math.PI * 2);
      ctx.arc(tilePx * 0.1, -tilePx * 0.03, tilePx * 0.035, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      break;
    }
  }

  if (obs.hp < obs.maxHp && obs.maxHp > 0) {
    drawMiniHpBar(ctx, cx, screenY + tilePx * 0.08, tilePx * 0.58, obs.hp / obs.maxHp, PALETTE.hearthGold);
  }
}

/**
 * Draws all 6 Rev 3.0 crops across seedling, mid-growth, and ripe glowing stages.
 */
export function drawCropSprite(
  ctx: CanvasRenderingContext2D,
  crop: CropEntity,
  content: ContentRegistries,
  screenX: number,
  screenY: number,
  tilePx: number,
  timeSec: number,
): void {
  const def = content.crops.get(crop.cropId);
  const ratio = Math.max(0, Math.min(1, crop.growth / Math.max(1, def.growthDays)));
  const ripe = crop.growth >= def.growthDays && crop.perennialCooldown <= 0;
  const cx = screenX + tilePx * 0.5;
  const cy = screenY + tilePx * 0.56;
  const bob = ripe ? Math.sin(timeSec * 3.4 + crop.tx * 1.1 + crop.ty * 0.7) * tilePx * 0.025 : 0;

  // Seedling stage (all crops share adorable twin cotyledons)
  if (ratio < 0.35) {
    ctx.strokeStyle = '#538a4d';
    ctx.lineWidth = Math.max(1.5, tilePx * 0.05);
    ctx.beginPath();
    ctx.moveTo(cx, cy + tilePx * 0.1);
    ctx.lineTo(cx, cy - tilePx * 0.06);
    ctx.stroke();

    ctx.fillStyle = '#74b565';
    ctx.beginPath();
    ctx.ellipse(cx - tilePx * 0.08, cy - tilePx * 0.06, tilePx * 0.09, tilePx * 0.05, -0.4, 0, Math.PI * 2);
    ctx.ellipse(cx + tilePx * 0.08, cy - tilePx * 0.06, tilePx * 0.09, tilePx * 0.05, 0.4, 0, Math.PI * 2);
    ctx.fill();
    drawWaterDropIfWet(ctx, crop, screenX, screenY, tilePx);
    return;
  }

  // Leafy vine / foliage base
  const leafScale = 0.65 + ratio * 0.35;
  ctx.fillStyle = crop.cropId === 'salt_lavender' ? '#4a706b' : '#3d6e42';
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    ctx.beginPath();
    ctx.ellipse(
      cx + Math.cos(a) * tilePx * 0.16 * leafScale,
      cy + Math.sin(a) * tilePx * 0.1 * leafScale + tilePx * 0.06,
      tilePx * 0.14 * leafScale,
      tilePx * 0.08 * leafScale,
      a,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }

  const fruitScale = ripe ? 1 : 0.62;
  switch (crop.cropId) {
    case 'cinder_pumpkin': {
      const r = tilePx * 0.22 * fruitScale;
      drawSoftShadow(ctx, cx, cy + r * 0.72, r * 1.1, r * 0.48, 0.3);
      ctx.fillStyle = ripe ? PALETTE.pumpkinMid : '#b87630';
      ctx.beginPath();
      ctx.ellipse(cx - r * 0.45, cy + bob, r * 0.7, r * 0.85, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + r * 0.45, cy + bob, r * 0.7, r * 0.85, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = ripe ? PALETTE.pumpkinBright : '#cc8b3b';
      ctx.beginPath();
      ctx.ellipse(cx, cy + bob, r * 0.72, r * 0.92, 0, 0, Math.PI * 2);
      ctx.fill();
      // Curly stem
      ctx.strokeStyle = '#3d5c33';
      ctx.lineWidth = Math.max(1.5, tilePx * 0.055);
      ctx.beginPath();
      ctx.moveTo(cx, cy - r * 0.8 + bob);
      ctx.quadraticCurveTo(cx + r * 0.3, cy - r * 1.3 + bob, cx + r * 0.55, cy - r * 1.05 + bob);
      ctx.stroke();
      break;
    }

    case 'wisp_berry': {
      const berries: Array<[number, number]> = [
        [-0.14, -0.06],
        [0.14, -0.04],
        [0, -0.16],
        [-0.08, 0.08],
        [0.1, 0.08],
      ];
      for (const [ox, oy] of berries) {
        const r = tilePx * 0.085 * fruitScale;
        ctx.fillStyle = ripe ? PALETTE.wispTeal : '#2f7370';
        ctx.beginPath();
        ctx.arc(cx + ox * tilePx, cy + oy * tilePx + bob, r, 0, Math.PI * 2);
        ctx.fill();
        if (ripe) {
          ctx.fillStyle = PALETTE.spectralMint;
          ctx.beginPath();
          ctx.arc(cx + ox * tilePx - r * 0.28, cy + oy * tilePx - r * 0.28 + bob, r * 0.38, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }

    case 'bone_turnip': {
      const r = tilePx * 0.17 * fruitScale;
      ctx.fillStyle = ripe ? '#f2eadc' : '#cfc5b4';
      ctx.beginPath();
      ctx.ellipse(cx, cy + tilePx * 0.04 + bob, r, r * 0.85, 0, 0, Math.PI * 2);
      ctx.fill();
      // Leafy green plume
      ctx.fillStyle = '#5ea355';
      for (const dx of [-0.1, 0, 0.1]) {
        ctx.beginPath();
        ctx.ellipse(cx + dx * tilePx, cy - r * 0.9 + bob, tilePx * 0.06, tilePx * 0.13, dx * 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'moonbloom': {
      const r = tilePx * 0.18 * fruitScale;
      ctx.fillStyle = ripe ? PALETTE.moonLavender : '#6d5c91';
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + timeSec * 0.35;
        ctx.beginPath();
        ctx.ellipse(
          cx + Math.cos(a) * r * 0.65,
          cy - tilePx * 0.05 + Math.sin(a) * r * 0.65 + bob,
          r * 0.55,
          r * 0.32,
          a,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
      ctx.fillStyle = ripe ? PALETTE.hearthCore : '#a599bd';
      ctx.beginPath();
      ctx.arc(cx, cy - tilePx * 0.05 + bob, r * 0.42, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'cinder_apple': {
      // Miniature perennial orchard sapling
      ctx.fillStyle = PALETTE.timberBase;
      ctx.fillRect(cx - tilePx * 0.055, cy - tilePx * 0.08, tilePx * 0.11, tilePx * 0.26);
      ctx.fillStyle = '#73302d';
      ctx.beginPath();
      ctx.arc(cx, cy - tilePx * 0.18, tilePx * 0.24 * leafScale, 0, Math.PI * 2);
      ctx.fill();
      if (ripe) {
        const apples: Array<[number, number]> = [
          [-0.12, -0.18],
          [0.11, -0.14],
          [0, -0.28],
        ];
        for (const [ox, oy] of apples) {
          ctx.fillStyle = '#ff5a3c';
          ctx.beginPath();
          ctx.arc(cx + ox * tilePx, cy + oy * tilePx + bob, tilePx * 0.07, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }

    case 'salt_lavender': {
      for (const ox of [-0.12, 0, 0.12]) {
        ctx.strokeStyle = '#5c857d';
        ctx.lineWidth = Math.max(1.5, tilePx * 0.045);
        ctx.beginPath();
        ctx.moveTo(cx + ox * tilePx * 0.6, cy + tilePx * 0.1);
        ctx.lineTo(cx + ox * tilePx, cy - tilePx * 0.22 * fruitScale + bob);
        ctx.stroke();

        ctx.fillStyle = ripe ? '#9d8ce8' : '#6c6494';
        ctx.beginPath();
        ctx.ellipse(cx + ox * tilePx, cy - tilePx * 0.24 * fruitScale + bob, tilePx * 0.055, tilePx * 0.12 * fruitScale, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
  }

  // Ripe harvest sparkle beacon
  if (ripe) {
    const pulse = 0.55 + Math.sin(timeSec * 5 + crop.tx) * 0.35;
    drawSparkleStar(
      ctx,
      cx + tilePx * 0.22,
      cy - tilePx * 0.24 + bob,
      tilePx * 0.11,
      def.glowColor ?? PALETTE.hearthGold,
      pulse,
    );
  }

  drawWaterDropIfWet(ctx, crop, screenX, screenY, tilePx);
}

function drawWaterDropIfWet(
  ctx: CanvasRenderingContext2D,
  crop: CropEntity,
  screenX: number,
  screenY: number,
  tilePx: number,
): void {
  if (!crop.wateredToday) return;
  const dx = screenX + tilePx * 0.82;
  const dy = screenY + tilePx * 0.22;
  const r = tilePx * 0.065;
  ctx.fillStyle = rgba(PALETTE.waterBlue, 0.82);
  ctx.beginPath();
  ctx.moveTo(dx, dy - r * 1.4);
  ctx.quadraticCurveTo(dx + r * 1.1, dy, dx, dy + r);
  ctx.quadraticCurveTo(dx - r * 1.1, dy, dx, dy - r * 1.4);
  ctx.closePath();
  ctx.fill();
}
