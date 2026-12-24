import type { DropEntity, EnemyEntity, ProjectileEntity } from '../../sim/state.ts';
import { PALETTE, rgba } from '../palette.ts';
import { drawMiniHpBar, drawSoftShadow, drawSparkleStar } from './primitives.ts';

/**
 * Draws all 8 Halloween Sea-Fog enemies with readable silhouettes, stealth translucency,
 * Chill Shroud auras, hit-flashes, slow/stun indicators, and clean HP bars.
 */
export function drawEnemySprite(
  ctx: CanvasRenderingContext2D,
  enemy: EnemyEntity,
  screenX: number,
  screenY: number,
  tilePx: number,
  timeSec: number,
): void {
  const isBoss = enemy.defId === 'brine_herald';
  const dir = enemy.facingX < 0 ? -1 : 1;
  const hover = enemy.flying ? Math.sin(timeSec * 5 + enemy.id) * tilePx * 0.07 - tilePx * 0.16 : 0;
  const stride = enemy.flying ? 0 : Math.abs(Math.sin(timeSec * 10 + enemy.id)) * tilePx * 0.05;

  // Chill Shroud pulsing aura ring (Dread Lantern & Brine Herald)
  if (enemy.shroudRadius > 0) {
    const auraR = Math.min(tilePx * 2.2, enemy.shroudRadius * tilePx * 0.45);
    ctx.strokeStyle = rgba('#7e3ff2', 0.35 + Math.sin(timeSec * 4) * 0.15);
    ctx.lineWidth = Math.max(1.5, tilePx * 0.045);
    ctx.beginPath();
    ctx.arc(screenX, screenY, auraR, 0, Math.PI * 2);
    ctx.stroke();
  }

  drawSoftShadow(
    ctx,
    screenX,
    screenY + tilePx * (isBoss ? 0.36 : 0.2),
    tilePx * (isBoss ? 0.56 : 0.25),
    tilePx * (isBoss ? 0.24 : 0.11),
    enemy.stealthed ? 0.18 : 0.38,
  );

  ctx.save();
  ctx.translate(screenX, screenY + hover - stride);
  if (enemy.stealthed) {
    ctx.globalAlpha = 0.42;
  }

  const flash = enemy.hitFlash > 0;
  const slowed = enemy.slowTimer > 0;

  switch (enemy.defId) {
    case 'fog_wisp': {
      ctx.fillStyle = flash ? PALETTE.white : slowed ? PALETTE.frostViolet : '#46c7ba';
      ctx.beginPath();
      ctx.arc(0, -tilePx * 0.08, tilePx * 0.2, Math.PI, 0);
      ctx.quadraticCurveTo(tilePx * 0.2, tilePx * 0.16, 0, tilePx * 0.22);
      ctx.quadraticCurveTo(-tilePx * 0.2, tilePx * 0.16, -tilePx * 0.2, -tilePx * 0.08);
      ctx.fill();
      ctx.fillStyle = '#eafffb';
      ctx.beginPath();
      ctx.arc(-tilePx * 0.06, -tilePx * 0.08, tilePx * 0.04, 0, Math.PI * 2);
      ctx.arc(tilePx * 0.06, -tilePx * 0.08, tilePx * 0.04, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'cinder_imp': {
      ctx.fillStyle = flash ? PALETTE.white : '#d94832';
      ctx.beginPath();
      ctx.ellipse(0, 0, tilePx * 0.2, tilePx * 0.18, 0, 0, Math.PI * 2);
      ctx.fill();
      // Pointy imp horns
      ctx.beginPath();
      ctx.moveTo(-tilePx * 0.14, -tilePx * 0.1);
      ctx.lineTo(-tilePx * 0.22, -tilePx * 0.28);
      ctx.lineTo(-tilePx * 0.04, -tilePx * 0.16);
      ctx.moveTo(tilePx * 0.14, -tilePx * 0.1);
      ctx.lineTo(tilePx * 0.22, -tilePx * 0.28);
      ctx.lineTo(tilePx * 0.04, -tilePx * 0.16);
      ctx.fill();
      ctx.fillStyle = PALETTE.hearthGold;
      ctx.beginPath();
      ctx.arc(-tilePx * 0.06, -tilePx * 0.04, tilePx * 0.036, 0, Math.PI * 2);
      ctx.arc(tilePx * 0.06, -tilePx * 0.04, tilePx * 0.036, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'briar_stalker': {
      ctx.save();
      ctx.scale(dir, 1);
      ctx.fillStyle = flash ? PALETTE.white : '#4f3363';
      ctx.beginPath();
      ctx.ellipse(0, tilePx * 0.02, tilePx * 0.28, tilePx * 0.15, 0, 0, Math.PI * 2);
      ctx.fill();
      // Thorny ridge spines
      ctx.fillStyle = '#2d4a34';
      for (const ox of [-0.14, 0, 0.12]) {
        ctx.beginPath();
        ctx.moveTo(ox * tilePx - tilePx * 0.05, -tilePx * 0.08);
        ctx.lineTo(ox * tilePx, -tilePx * 0.24);
        ctx.lineTo(ox * tilePx + tilePx * 0.05, -tilePx * 0.08);
        ctx.fill();
      }
      ctx.fillStyle = '#ff7b8a';
      ctx.beginPath();
      ctx.arc(tilePx * 0.18, -tilePx * 0.03, tilePx * 0.04, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      break;
    }

    case 'bog_wraith': {
      ctx.fillStyle = flash ? PALETTE.white : '#275c63';
      ctx.beginPath();
      ctx.moveTo(-tilePx * 0.24, tilePx * 0.18);
      ctx.quadraticCurveTo(-tilePx * 0.22, -tilePx * 0.24, 0, -tilePx * 0.3);
      ctx.quadraticCurveTo(tilePx * 0.22, -tilePx * 0.24, tilePx * 0.24, tilePx * 0.18);
      ctx.lineTo(tilePx * 0.08, tilePx * 0.1);
      ctx.lineTo(0, tilePx * 0.22);
      ctx.lineTo(-tilePx * 0.08, tilePx * 0.1);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = PALETTE.moonLavender;
      ctx.beginPath();
      ctx.arc(-tilePx * 0.06, -tilePx * 0.1, tilePx * 0.038, 0, Math.PI * 2);
      ctx.arc(tilePx * 0.06, -tilePx * 0.1, tilePx * 0.038, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'saltbone_raider': {
      ctx.fillStyle = flash ? PALETTE.white : '#9db4bd';
      ctx.beginPath();
      ctx.ellipse(0, -tilePx * 0.02, tilePx * 0.24, tilePx * 0.26, 0, 0, Math.PI * 2);
      ctx.fill();
      // Tricorn pirate hat silhouette
      ctx.fillStyle = '#252938';
      ctx.beginPath();
      ctx.moveTo(-tilePx * 0.3, -tilePx * 0.18);
      ctx.lineTo(0, -tilePx * 0.38);
      ctx.lineTo(tilePx * 0.3, -tilePx * 0.18);
      ctx.closePath();
      ctx.fill();
      // Heavy driftwood battering plank
      ctx.fillStyle = '#5c4b3b';
      ctx.fillRect(dir * tilePx * 0.12, -tilePx * 0.12, dir * tilePx * 0.24, tilePx * 0.12);
      ctx.fillStyle = PALETTE.spectralMint;
      ctx.beginPath();
      ctx.arc(-tilePx * 0.07, -tilePx * 0.08, tilePx * 0.04, 0, Math.PI * 2);
      ctx.arc(tilePx * 0.07, -tilePx * 0.08, tilePx * 0.04, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'dread_lantern': {
      // Gothic iron ghost-ship lantern cage
      ctx.fillStyle = flash ? PALETTE.white : '#231b33';
      ctx.fillRect(-tilePx * 0.18, -tilePx * 0.24, tilePx * 0.36, tilePx * 0.42);
      ctx.fillStyle = '#7e3ff2';
      ctx.beginPath();
      ctx.arc(0, -tilePx * 0.04, tilePx * 0.13, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = PALETTE.bloodMoonCrimson;
      ctx.beginPath();
      ctx.arc(0, -tilePx * 0.04, tilePx * 0.07, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'hollow_shambler': {
      // Massive gourd-root juggernaut
      ctx.fillStyle = flash ? PALETTE.white : '#4a4157';
      ctx.beginPath();
      ctx.ellipse(0, -tilePx * 0.06, tilePx * 0.36, tilePx * 0.34, 0, 0, Math.PI * 2);
      ctx.fill();
      // Glowing carved pumpkin chest core
      ctx.fillStyle = PALETTE.pumpkinBright;
      ctx.beginPath();
      ctx.arc(0, -tilePx * 0.02, tilePx * 0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = PALETTE.hearthGold;
      ctx.beginPath();
      ctx.arc(-tilePx * 0.09, -tilePx * 0.2, tilePx * 0.045, 0, Math.PI * 2);
      ctx.arc(tilePx * 0.09, -tilePx * 0.2, tilePx * 0.045, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'brine_herald': {
      // Colossal Sea-Fog Leviathan Boss!
      const sway = Math.sin(timeSec * 3) * tilePx * 0.08;
      // Writhing abyssal tentacles
      ctx.strokeStyle = '#154752';
      ctx.lineWidth = Math.max(3, tilePx * 0.11);
      ctx.lineCap = 'round';
      for (const txOff of [-0.42, -0.2, 0.2, 0.42]) {
        ctx.beginPath();
        ctx.moveTo(txOff * tilePx * 0.6, tilePx * 0.12);
        ctx.quadraticCurveTo(
          txOff * tilePx + sway,
          tilePx * 0.34,
          txOff * tilePx * 1.2 - sway,
          tilePx * 0.48,
        );
        ctx.stroke();
      }

      // Towering brine mantle body
      ctx.fillStyle = flash ? PALETTE.white : '#1b5e66';
      ctx.beginPath();
      ctx.ellipse(0, -tilePx * 0.12, tilePx * 0.48, tilePx * 0.44, 0, 0, Math.PI * 2);
      ctx.fill();

      // Driftwood antler crown
      ctx.strokeStyle = '#8fa8ad';
      ctx.lineWidth = Math.max(2.5, tilePx * 0.08);
      ctx.beginPath();
      ctx.moveTo(-tilePx * 0.22, -tilePx * 0.44);
      ctx.lineTo(-tilePx * 0.4, -tilePx * 0.72);
      ctx.moveTo(tilePx * 0.22, -tilePx * 0.44);
      ctx.lineTo(tilePx * 0.4, -tilePx * 0.72);
      ctx.stroke();

      // Glowing Blood Moon eyes
      ctx.fillStyle = PALETTE.bloodMoonCrimson;
      ctx.beginPath();
      ctx.arc(-tilePx * 0.16, -tilePx * 0.2, tilePx * 0.075, 0, Math.PI * 2);
      ctx.arc(tilePx * 0.16, -tilePx * 0.2, tilePx * 0.075, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }

  // Stunned orbiting star
  if (enemy.stunTimer > 0) {
    drawSparkleStar(
      ctx,
      Math.cos(timeSec * 8) * tilePx * 0.2,
      -tilePx * 0.38,
      tilePx * 0.1,
      PALETTE.hearthGold,
      0.95,
    );
  }

  ctx.restore();

  if (enemy.hp < enemy.maxHp && enemy.maxHp > 0) {
    drawMiniHpBar(
      ctx,
      screenX,
      screenY - tilePx * (isBoss ? 0.85 : 0.44),
      tilePx * (isBoss ? 1.25 : 0.6),
      enemy.hp / enemy.maxHp,
      isBoss ? PALETTE.bloodMoonCrimson : PALETTE.invalidCoral,
    );
  }
}

export function drawProjectileSprite(
  ctx: CanvasRenderingContext2D,
  proj: ProjectileEntity,
  screenX: number,
  screenY: number,
  prevScreenX: number,
  prevScreenY: number,
  tilePx: number,
): void {
  // Glowing motion trail
  ctx.strokeStyle = rgba(proj.color, 0.48);
  ctx.lineWidth = Math.max(2, tilePx * (proj.kind === 'cannon' || proj.kind === 'brine_boulder' ? 0.16 : 0.09));
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(prevScreenX, prevScreenY);
  ctx.lineTo(screenX, screenY);
  ctx.stroke();

  const rad =
    proj.kind === 'cannon' || proj.kind === 'brine_boulder'
      ? tilePx * 0.15
      : proj.kind === 'lantern'
        ? tilePx * 0.13
        : tilePx * 0.1;

  ctx.fillStyle = rgba(proj.color, 0.32);
  ctx.beginPath();
  ctx.arc(screenX, screenY, rad * 1.9, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = proj.color;
  ctx.beginPath();
  ctx.arc(screenX, screenY, rad, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = PALETTE.hearthCore;
  ctx.beginPath();
  ctx.arc(screenX, screenY, rad * 0.48, 0, Math.PI * 2);
  ctx.fill();
}

export function drawDropSprite(
  ctx: CanvasRenderingContext2D,
  drop: DropEntity,
  screenX: number,
  screenY: number,
  tilePx: number,
  timeSec: number,
): void {
  const bob = Math.sin(timeSec * 5.2 + drop.id) * tilePx * 0.06;
  drawSoftShadow(ctx, screenX, screenY + tilePx * 0.12, tilePx * 0.16, tilePx * 0.07, 0.28);

  if (drop.witchstone > 0) {
    // Luminous purple Witchstone crystal drop
    ctx.fillStyle = rgba(PALETTE.witchstonePurple, 0.32);
    ctx.beginPath();
    ctx.arc(screenX, screenY - tilePx * 0.05 + bob, tilePx * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.witchstonePurple;
    ctx.beginPath();
    ctx.moveTo(screenX, screenY - tilePx * 0.22 + bob);
    ctx.lineTo(screenX + tilePx * 0.12, screenY - tilePx * 0.04 + bob);
    ctx.lineTo(screenX, screenY + tilePx * 0.12 + bob);
    ctx.lineTo(screenX - tilePx * 0.12, screenY - tilePx * 0.04 + bob);
    ctx.closePath();
    ctx.fill();
    return;
  }

  if (drop.embers > 0) {
    ctx.fillStyle = rgba(PALETTE.hearthGold, 0.32);
    ctx.beginPath();
    ctx.arc(screenX, screenY - tilePx * 0.04 + bob, tilePx * 0.2, 0, Math.PI * 2);
    ctx.fill();
    drawSparkleStar(ctx, screenX, screenY - tilePx * 0.04 + bob, tilePx * 0.15, PALETTE.hearthGold, 0.95);
    return;
  }

  // Timber or stone parcel
  ctx.fillStyle = drop.stone > 0 ? PALETTE.stoneLight : PALETTE.timberLight;
  ctx.beginPath();
  ctx.arc(screenX, screenY - tilePx * 0.03 + bob, tilePx * 0.11, 0, Math.PI * 2);
  ctx.fill();
}
