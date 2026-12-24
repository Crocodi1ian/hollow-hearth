import type { ContentRegistries } from '../../content/registry.ts';
import type { JobId, SpeechTopic, VillagerArchetypeId } from '../../core/types.ts';
import type { PetEntity, VillagerEntity } from '../../sim/state.ts';
import { PALETTE, rgba } from '../palette.ts';
import { drawSoftShadow, drawSparkleStar, roundRectPath } from './primitives.ts';

const PROCEDURAL_CLOAKS: readonly string[] = [
  '#8c4a3a',
  '#4f6e52',
  '#4c5b82',
  '#7c4c8a',
  '#a66c32',
  '#396e6b',
];

const PROCEDURAL_HAIR: readonly string[] = [
  '#3b2820',
  '#6e442c',
  '#23212e',
  '#9c6838',
  '#c4b9c9',
];

/**
 * Draws a charming cozy-spooky villager with cloak, hair, distinct job hat/tool,
 * mood blush/spooked icon, and overhead icon speech bubbles!
 */
export function drawVillagerSprite(
  ctx: CanvasRenderingContext2D,
  villager: VillagerEntity,
  content: ContentRegistries,
  screenX: number,
  screenY: number,
  tilePx: number,
  timeSec: number,
): void {
  const tmpl = content.villagers.tryGet(villager.archetypeId as VillagerArchetypeId);
  const cloakColor =
    tmpl?.cloakColor ?? PROCEDURAL_CLOAKS[Math.abs(villager.visualVariant) % PROCEDURAL_CLOAKS.length];
  const hairColor =
    tmpl?.hairColor ?? PROCEDURAL_HAIR[Math.abs(villager.visualVariant) % PROCEDURAL_HAIR.length];
  const jobDef = villager.jobId ? content.jobs.tryGet(villager.jobId) : undefined;

  const moving = Math.hypot(villager.x - villager.prevX, villager.y - villager.prevY) > 0.002;
  const bob = moving
    ? Math.abs(Math.sin(timeSec * 12 + villager.id)) * tilePx * 0.07
    : Math.sin(timeSec * 2.5 + villager.id) * tilePx * 0.02;
  const dir = villager.facingX < 0 ? -1 : 1;

  drawSoftShadow(ctx, screenX, screenY + tilePx * 0.18, tilePx * 0.22, tilePx * 0.1, 0.34);

  ctx.save();
  ctx.translate(screenX, screenY - bob);

  // Cozy bell-shaped autumn cloak body
  ctx.fillStyle = cloakColor;
  ctx.beginPath();
  ctx.moveTo(-tilePx * 0.19, tilePx * 0.16);
  ctx.quadraticCurveTo(-tilePx * 0.16, -tilePx * 0.12, 0, -tilePx * 0.16);
  ctx.quadraticCurveTo(tilePx * 0.16, -tilePx * 0.12, tilePx * 0.19, tilePx * 0.16);
  ctx.closePath();
  ctx.fill();

  // Warm scarf collar
  ctx.fillStyle = jobDef ? jobDef.hatColor : PALETTE.hearthGold;
  ctx.fillRect(-tilePx * 0.12, -tilePx * 0.13, tilePx * 0.24, tilePx * 0.06);

  // Round storybook head
  ctx.fillStyle = '#f2d3ba';
  ctx.beginPath();
  ctx.arc(0, -tilePx * 0.24, tilePx * 0.135, 0, Math.PI * 2);
  ctx.fill();

  // Hair cap
  ctx.fillStyle = hairColor;
  ctx.beginPath();
  ctx.arc(0, -tilePx * 0.27, tilePx * 0.135, Math.PI * 1.05, Math.PI * 1.95);
  ctx.fill();

  // Expressive eyes
  ctx.fillStyle = '#1b1626';
  ctx.beginPath();
  ctx.arc(dir * tilePx * 0.035 - tilePx * 0.03, -tilePx * 0.23, tilePx * 0.022, 0, Math.PI * 2);
  ctx.arc(dir * tilePx * 0.035 + tilePx * 0.04, -tilePx * 0.23, tilePx * 0.022, 0, Math.PI * 2);
  ctx.fill();

  // Distinct job hat & handheld prop!
  if (villager.jobId) {
    drawJobHatAndTool(ctx, villager.jobId, jobDef?.hatColor ?? PALETTE.hearthGold, dir, tilePx, timeSec);
  }

  ctx.restore();

  // Overhead Mood / Social Speech Bubble
  if (villager.mood === 'spooked' || villager.spookedTimer > 0) {
    drawSpeechBubble(ctx, screenX, screenY - tilePx * 0.68, tilePx, 'spooked', timeSec);
  } else if (villager.speechTopic && villager.speechTimer > 0) {
    drawSpeechBubble(ctx, screenX, screenY - tilePx * 0.68, tilePx, villager.speechTopic, timeSec);
  } else if (villager.mood === 'radiant') {
    drawSparkleStar(ctx, screenX + tilePx * 0.18, screenY - tilePx * 0.44, tilePx * 0.08, PALETTE.hearthGold, 0.8);
  }
}

function drawJobHatAndTool(
  ctx: CanvasRenderingContext2D,
  jobId: JobId,
  hatColor: string,
  dir: number,
  tilePx: number,
  timeSec: number,
): void {
  const hy = -tilePx * 0.34;
  switch (jobId) {
    case 'woodcutter':
      ctx.fillStyle = hatColor;
      ctx.beginPath();
      ctx.arc(0, hy, tilePx * 0.13, Math.PI, 0);
      ctx.fill();
      // Tiny axe
      ctx.strokeStyle = PALETTE.timberLight;
      ctx.lineWidth = Math.max(1.5, tilePx * 0.04);
      ctx.beginPath();
      ctx.moveTo(dir * tilePx * 0.16, tilePx * 0.04);
      ctx.lineTo(dir * tilePx * 0.24, -tilePx * 0.14);
      ctx.stroke();
      ctx.fillStyle = PALETTE.stoneLight;
      ctx.fillRect(dir * tilePx * 0.21, -tilePx * 0.17, dir * tilePx * 0.09, tilePx * 0.08);
      break;

    case 'pumpkin_farmer':
      // Wide straw harvest hat
      ctx.fillStyle = hatColor;
      ctx.beginPath();
      ctx.ellipse(0, hy + tilePx * 0.02, tilePx * 0.22, tilePx * 0.06, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, hy, tilePx * 0.11, Math.PI, 0);
      ctx.fill();
      break;

    case 'stone_mason':
      ctx.fillStyle = hatColor;
      roundRectPath(ctx, -tilePx * 0.15, hy - tilePx * 0.08, tilePx * 0.3, tilePx * 0.11, tilePx * 0.04);
      ctx.fill();
      break;

    case 'tinker_carpenter':
      // Brass goggles on forehead
      ctx.fillStyle = hatColor;
      ctx.beginPath();
      ctx.arc(-tilePx * 0.05, hy + tilePx * 0.03, tilePx * 0.045, 0, Math.PI * 2);
      ctx.arc(tilePx * 0.05, hy + tilePx * 0.03, tilePx * 0.045, 0, Math.PI * 2);
      ctx.fill();
      break;

    case 'apothecary':
      // Cute pointed witch hat
      ctx.fillStyle = hatColor;
      ctx.beginPath();
      ctx.ellipse(0, hy + tilePx * 0.02, tilePx * 0.22, tilePx * 0.05, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-tilePx * 0.12, hy + tilePx * 0.01);
      ctx.lineTo(dir * tilePx * 0.04, hy - tilePx * 0.24);
      ctx.lineTo(tilePx * 0.12, hy + tilePx * 0.01);
      ctx.closePath();
      ctx.fill();
      break;

    case 'lanternsmith':
      ctx.fillStyle = hatColor;
      ctx.beginPath();
      ctx.arc(0, hy, tilePx * 0.12, Math.PI, 0);
      ctx.fill();
      // Glowing hand lantern
      ctx.fillStyle = PALETTE.hearthGold;
      ctx.beginPath();
      ctx.arc(dir * tilePx * 0.22, -tilePx * 0.02 + Math.sin(timeSec * 5) * tilePx * 0.02, tilePx * 0.07, 0, Math.PI * 2);
      ctx.fill();
      break;

    case 'night_watch':
      // Constable cap + glowing patrol lantern
      ctx.fillStyle = hatColor;
      ctx.beginPath();
      ctx.arc(0, hy, tilePx * 0.14, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = PALETTE.brassGold;
      ctx.fillRect(-tilePx * 0.14, hy - tilePx * 0.02, tilePx * 0.28, tilePx * 0.04);
      ctx.fillStyle = PALETTE.hearthCore;
      ctx.beginPath();
      ctx.arc(dir * tilePx * 0.23, -tilePx * 0.05, tilePx * 0.075, 0, Math.PI * 2);
      ctx.fill();
      break;

    case 'baker_innkeeper':
      // Puffy white chef toque
      ctx.fillStyle = hatColor;
      ctx.beginPath();
      ctx.arc(-tilePx * 0.06, hy - tilePx * 0.07, tilePx * 0.09, 0, Math.PI * 2);
      ctx.arc(tilePx * 0.06, hy - tilePx * 0.07, tilePx * 0.09, 0, Math.PI * 2);
      ctx.arc(0, hy - tilePx * 0.12, tilePx * 0.09, 0, Math.PI * 2);
      ctx.fill();
      break;
  }
}

function drawSpeechBubble(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  tilePx: number,
  topic: SpeechTopic | 'spooked',
  timeSec: number,
): void {
  const floatY = cy + Math.sin(timeSec * 4.2 + cx) * tilePx * 0.03;
  const r = Math.max(6, tilePx * 0.17);

  ctx.save();
  ctx.fillStyle = topic === 'spooked' ? rgba('#3b1830', 0.92) : rgba('#1c182b', 0.88);
  ctx.strokeStyle = topic === 'bond_up' ? PALETTE.catHeartPink : topic === 'spooked' ? PALETTE.invalidCoral : PALETTE.hearthGold;
  ctx.lineWidth = Math.max(1.2, tilePx * 0.03);
  ctx.beginPath();
  ctx.arc(cx, floatY, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Iconic minimal vector symbol inside bubble
  if (topic === 'bond_up' || topic === 'pet') {
    ctx.fillStyle = PALETTE.catHeartPink;
    ctx.beginPath();
    ctx.arc(cx - r * 0.25, floatY - r * 0.1, r * 0.28, 0, Math.PI * 2);
    ctx.arc(cx + r * 0.25, floatY - r * 0.1, r * 0.28, 0, Math.PI * 2);
    ctx.moveTo(cx - r * 0.5, floatY);
    ctx.lineTo(cx, floatY + r * 0.52);
    ctx.lineTo(cx + r * 0.5, floatY);
    ctx.fill();
  } else if (topic === 'spooked') {
    ctx.fillStyle = PALETTE.invalidCoral;
    ctx.fillRect(cx - r * 0.14, floatY - r * 0.45, r * 0.28, r * 0.55);
    ctx.beginPath();
    ctx.arc(cx, floatY + r * 0.34, r * 0.14, 0, Math.PI * 2);
    ctx.fill();
  } else if (topic === 'gourd' || topic === 'cider') {
    ctx.fillStyle = PALETTE.pumpkinBright;
    ctx.beginPath();
    ctx.arc(cx, floatY + r * 0.06, r * 0.42, 0, Math.PI * 2);
    ctx.fill();
  } else if (topic === 'ghost') {
    ctx.fillStyle = PALETTE.spectralMint;
    ctx.beginPath();
    ctx.arc(cx, floatY, r * 0.38, Math.PI, 0);
    ctx.lineTo(cx + r * 0.38, floatY + r * 0.38);
    ctx.lineTo(cx - r * 0.38, floatY + r * 0.38);
    ctx.closePath();
    ctx.fill();
  } else if (topic === 'music') {
    ctx.fillStyle = PALETTE.hearthGold;
    ctx.beginPath();
    ctx.arc(cx - r * 0.12, floatY + r * 0.24, r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(cx + r * 0.04, floatY - r * 0.42, r * 0.14, r * 0.65);
  } else {
    ctx.fillStyle = PALETTE.hearthCore;
    ctx.beginPath();
    ctx.arc(cx - r * 0.28, floatY, r * 0.12, 0, Math.PI * 2);
    ctx.arc(cx, floatY, r * 0.12, 0, Math.PI * 2);
    ctx.arc(cx + r * 0.28, floatY, r * 0.12, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Draws all 6 adorable Halloween island companions with distinct animations & personality!
 */
export function drawPetSprite(
  ctx: CanvasRenderingContext2D,
  pet: PetEntity,
  screenX: number,
  screenY: number,
  tilePx: number,
  timeSec: number,
): void {
  const dir = pet.facingX < 0 ? -1 : 1;
  const hop =
    pet.behaviorState === 'nap'
      ? 0
      : Math.abs(Math.sin(timeSec * 8 + pet.id)) * tilePx * (pet.petId === 'pip_toad' ? 0.12 : 0.05);

  drawSoftShadow(ctx, screenX, screenY + tilePx * 0.14, tilePx * 0.19, tilePx * 0.09, 0.3);

  ctx.save();
  ctx.translate(screenX, screenY - hop);
  ctx.scale(dir, 1);

  switch (pet.petId) {
    case 'bramble_cat': {
      // Swishing curled tail
      ctx.strokeStyle = '#181524';
      ctx.lineWidth = Math.max(2, tilePx * 0.06);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-tilePx * 0.12, 0);
      ctx.quadraticCurveTo(
        -tilePx * 0.28,
        -tilePx * 0.12 + Math.sin(timeSec * 5) * tilePx * 0.06,
        -tilePx * 0.2,
        -tilePx * 0.24,
      );
      ctx.stroke();

      // Sleek black cat body & round head
      ctx.fillStyle = '#1a1726';
      ctx.beginPath();
      ctx.ellipse(0, tilePx * 0.03, tilePx * 0.16, tilePx * 0.11, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(tilePx * 0.1, -tilePx * 0.1, tilePx * 0.11, 0, Math.PI * 2);
      ctx.fill();

      // Pointed ears
      ctx.beginPath();
      ctx.moveTo(tilePx * 0.02, -tilePx * 0.16);
      ctx.lineTo(tilePx * 0.05, -tilePx * 0.28);
      ctx.lineTo(tilePx * 0.11, -tilePx * 0.18);
      ctx.moveTo(tilePx * 0.11, -tilePx * 0.18);
      ctx.lineTo(tilePx * 0.17, -tilePx * 0.28);
      ctx.lineTo(tilePx * 0.19, -tilePx * 0.15);
      ctx.fill();

      // Tiny pumpkin scarf & bright amber eyes!
      ctx.fillStyle = PALETTE.pumpkinBright;
      ctx.fillRect(tilePx * 0.02, -tilePx * 0.03, tilePx * 0.14, tilePx * 0.045);
      ctx.fillStyle = PALETTE.candleAmber;
      ctx.beginPath();
      ctx.arc(tilePx * 0.12, -tilePx * 0.11, tilePx * 0.026, 0, Math.PI * 2);
      ctx.arc(tilePx * 0.17, -tilePx * 0.11, tilePx * 0.026, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'wisp_pup': {
      // Translucent spectral hound pup with glowing mint aura
      const floatY = Math.sin(timeSec * 4.5) * tilePx * 0.04;
      ctx.translate(0, floatY);
      ctx.fillStyle = rgba(PALETTE.spectralMint, 0.25);
      ctx.beginPath();
      ctx.arc(0, -tilePx * 0.04, tilePx * 0.24, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = rgba('#b4faea', 0.88);
      ctx.beginPath();
      ctx.ellipse(0, tilePx * 0.02, tilePx * 0.17, tilePx * 0.11, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(tilePx * 0.11, -tilePx * 0.1, tilePx * 0.11, 0, Math.PI * 2);
      ctx.fill();
      // Floppy spectral ear
      ctx.fillStyle = PALETTE.wispTeal;
      ctx.beginPath();
      ctx.ellipse(tilePx * 0.04, -tilePx * 0.09, tilePx * 0.045, tilePx * 0.09, 0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#153038';
      ctx.beginPath();
      ctx.arc(tilePx * 0.15, -tilePx * 0.11, tilePx * 0.025, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'poe_raven': {
      const wingFlap = Math.sin(timeSec * 9 + pet.id) * tilePx * 0.07;
      ctx.fillStyle = '#242238';
      ctx.beginPath();
      ctx.ellipse(0, 0, tilePx * 0.15, tilePx * 0.1, -0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(tilePx * 0.1, -tilePx * 0.1, tilePx * 0.085, 0, Math.PI * 2);
      ctx.fill();
      // Wing shimmer
      ctx.fillStyle = '#3c3961';
      ctx.beginPath();
      ctx.ellipse(-tilePx * 0.02, -tilePx * 0.04 + wingFlap * 0.4, tilePx * 0.12, tilePx * 0.06, -0.3, 0, Math.PI * 2);
      ctx.fill();
      // Golden beak
      ctx.fillStyle = PALETTE.brassGold;
      ctx.beginPath();
      ctx.moveTo(tilePx * 0.17, -tilePx * 0.11);
      ctx.lineTo(tilePx * 0.27, -tilePx * 0.08);
      ctx.lineTo(tilePx * 0.17, -tilePx * 0.05);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case 'pip_toad': {
      // Plump moss-backed marsh toad
      ctx.fillStyle = '#4e7a4f';
      ctx.beginPath();
      ctx.ellipse(0, tilePx * 0.03, tilePx * 0.17, tilePx * 0.12, 0, 0, Math.PI * 2);
      ctx.fill();
      // Cute teal glowing mushroom cap on back!
      ctx.fillStyle = PALETTE.spectralMint;
      ctx.beginPath();
      ctx.arc(-tilePx * 0.03, -tilePx * 0.08, tilePx * 0.09, Math.PI, 0);
      ctx.fill();
      // Big golden eyes
      ctx.fillStyle = PALETTE.hearthGold;
      ctx.beginPath();
      ctx.arc(tilePx * 0.09, -tilePx * 0.08, tilePx * 0.045, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#182418';
      ctx.beginPath();
      ctx.arc(tilePx * 0.1, -tilePx * 0.08, tilePx * 0.022, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'ember_fox': {
      // Fluffy bushy tail with cream-gold tip
      ctx.fillStyle = PALETTE.pumpkinMid;
      ctx.beginPath();
      ctx.ellipse(-tilePx * 0.18, -tilePx * 0.02, tilePx * 0.15, tilePx * 0.08, -0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = PALETTE.hearthCore;
      ctx.beginPath();
      ctx.arc(-tilePx * 0.28, -tilePx * 0.07, tilePx * 0.06, 0, Math.PI * 2);
      ctx.fill();

      // Burnt orange fox body & pointed snout
      ctx.fillStyle = '#e6601e';
      ctx.beginPath();
      ctx.ellipse(0, tilePx * 0.02, tilePx * 0.16, tilePx * 0.1, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(tilePx * 0.11, -tilePx * 0.09, tilePx * 0.1, 0, Math.PI * 2);
      ctx.fill();
      // Pointy ears
      ctx.beginPath();
      ctx.moveTo(tilePx * 0.04, -tilePx * 0.16);
      ctx.lineTo(tilePx * 0.08, -tilePx * 0.29);
      ctx.lineTo(tilePx * 0.14, -tilePx * 0.16);
      ctx.fill();
      ctx.fillStyle = '#1f1410';
      ctx.beginPath();
      ctx.arc(tilePx * 0.16, -tilePx * 0.1, tilePx * 0.022, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'pipistrelle_bat': {
      // Hovering velvet moon bat
      const flutter = Math.sin(timeSec * 16 + pet.id) * tilePx * 0.1;
      ctx.translate(0, -tilePx * 0.18 + Math.sin(timeSec * 4) * tilePx * 0.05);
      ctx.fillStyle = '#57407d';
      // Scalloped wings
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(-tilePx * 0.18, -tilePx * 0.14 + flutter, -tilePx * 0.28, tilePx * 0.04 + flutter);
      ctx.lineTo(-tilePx * 0.1, tilePx * 0.06);
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(tilePx * 0.18, -tilePx * 0.14 + flutter, tilePx * 0.28, tilePx * 0.04 + flutter);
      ctx.lineTo(tilePx * 0.1, tilePx * 0.06);
      ctx.fill();

      ctx.fillStyle = '#3d2c5c';
      ctx.beginPath();
      ctx.arc(0, 0, tilePx * 0.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = PALETTE.moonLavender;
      ctx.beginPath();
      ctx.arc(-tilePx * 0.035, -tilePx * 0.01, tilePx * 0.024, 0, Math.PI * 2);
      ctx.arc(tilePx * 0.035, -tilePx * 0.01, tilePx * 0.024, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }

  ctx.restore();

  if (pet.behaviorState === 'alert') {
    drawSparkleStar(ctx, screenX, screenY - tilePx * 0.42, tilePx * 0.12, PALETTE.invalidCoral, 0.95);
  }
}
