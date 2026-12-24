/**
 * Modular Procedural Sprite Atlas Facade (Rev 3.0).
 * Delegates cleanly to specialized sprite modules under src/render/sprites/* so
 * all 8 biomes' flora/obstacles, 6 crops, 24 buildings (+ BatteredRuin & Cabin T1-T4),
 * 8 shrines, villagers, 6 pets, 8 Halloween enemies, projectiles, and drops stay crisp & modular.
 */
export { drawBuildingSprite, drawShrineSprite } from './sprites/buildings.ts';
export { drawPetSprite, drawVillagerSprite } from './sprites/characters.ts';
export { drawDropSprite, drawEnemySprite, drawProjectileSprite } from './sprites/enemies.ts';
export { drawCropSprite, drawObstacleSprite } from './sprites/flora.ts';
export {
  drawFlame,
  drawGlowingWindow,
  drawMiniHpBar,
  drawSoftShadow,
  drawSparkleStar,
  hash2D,
  roundRectPath,
} from './sprites/primitives.ts';
