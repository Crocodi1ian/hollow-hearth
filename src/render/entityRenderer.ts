import type { ContentRegistries } from '../content/registry.ts';
import type { CameraViewport, RenderOverlayState } from '../platform/types.ts';
import type {
  BuildingEntity,
  CropEntity,
  DropEntity,
  EnemyEntity,
  ObstacleEntity,
  PetEntity,
  ProjectileEntity,
  ShrineEntity,
  VillagerEntity,
  WorldSnapshot,
} from '../sim/state.ts';
import { clamp, lerp, PALETTE, rgba, type TimeMood } from './palette.ts';
import {
  drawBuildingSprite,
  drawCropSprite,
  drawDropSprite,
  drawEnemySprite,
  drawObstacleSprite,
  drawPetSprite,
  drawProjectileSprite,
  drawShrineSprite,
  drawVillagerSprite,
} from './spriteAtlas.ts';

const KIND_CROP = 0;
const KIND_DROP = 1;
const KIND_OBSTACLE = 2;
const KIND_SHRINE = 3;
const KIND_BUILDING = 4;
const KIND_PET = 5;
const KIND_VILLAGER = 6;
const KIND_ENEMY = 7;
const KIND_PROJECTILE = 8;

interface DrawItem {
  kind: number;
  sortY: number;
  id: number;
  ref: unknown;
}

const INITIAL_POOL_CAPACITY = 512;

/**
 * Allocation-free Pass 3 Entity Renderer.
 * Reuses a pre-allocated pool of DrawItems and sorts them in-place (0 bytes GC/frame)
 * with frustum culling and fixed-timestep alpha interpolation for all moving entities.
 */
export class EntityRenderer {
  private readonly pool: DrawItem[] = [];
  private activeCount = 0;

  constructor() {
    for (let i = 0; i < INITIAL_POOL_CAPACITY; i++) {
      this.pool.push({ kind: 0, sortY: 0, id: 0, ref: null });
    }
  }

  private pushItem(kind: number, sortY: number, id: number, ref: unknown): void {
    if (this.activeCount >= this.pool.length) {
      this.pool.push({ kind, sortY, id, ref });
    } else {
      const slot = this.pool[this.activeCount];
      slot.kind = kind;
      slot.sortY = sortY;
      slot.id = id;
      slot.ref = ref;
    }
    this.activeCount++;
  }

  /** In-place iterative insertion-assisted quicksort — zero array/closure allocations! */
  private sortActiveInPlace(low: number, high: number): void {
    if (high - low <= 16) {
      for (let i = low + 1; i <= high; i++) {
        const key = this.pool[i];
        let j = i - 1;
        while (
          j >= low &&
          (this.pool[j].sortY > key.sortY ||
            (this.pool[j].sortY === key.sortY && this.pool[j].id > key.id))
        ) {
          this.pool[j + 1] = this.pool[j];
          j--;
        }
        this.pool[j + 1] = key;
      }
      return;
    }

    const mid = (low + high) >>> 1;
    const pivot = this.pool[mid];
    const pivotY = pivot.sortY;
    const pivotId = pivot.id;

    let i = low;
    let j = high;
    while (i <= j) {
      while (
        this.pool[i].sortY < pivotY ||
        (this.pool[i].sortY === pivotY && this.pool[i].id < pivotId)
      ) {
        i++;
      }
      while (
        this.pool[j].sortY > pivotY ||
        (this.pool[j].sortY === pivotY && this.pool[j].id > pivotId)
      ) {
        j--;
      }
      if (i <= j) {
        const tmp = this.pool[i];
        this.pool[i] = this.pool[j];
        this.pool[j] = tmp;
        i++;
        j--;
      }
    }

    if (low < j) this.sortActiveInPlace(low, j);
    if (i < high) this.sortActiveInPlace(i, high);
  }

  public renderEntities(
    ctx: CanvasRenderingContext2D,
    snapshot: WorldSnapshot,
    content: ContentRegistries,
    viewport: CameraViewport,
    originX: number,
    originY: number,
    alpha: number,
    mood: TimeMood,
    overlay: RenderOverlayState,
    timeSec: number,
  ): void {
    const a = clamp(alpha, 0, 1);
    const z = viewport.zoom;
    const minX = viewport.minCol - 3;
    const maxX = viewport.maxCol + 3;
    const minY = viewport.minRow - 3;
    const maxY = viewport.maxRow + 3;
    const grid = snapshot.grid;

    this.activeCount = 0;

    // Gather frustum-visible crops
    for (const crop of snapshot.crops.values()) {
      if (crop.tx < minX || crop.tx > maxX || crop.ty < minY || crop.ty > maxY) continue;
      this.pushItem(KIND_CROP, crop.ty + 0.35, crop.id, crop);
    }

    // Drops
    for (const drop of snapshot.drops.values()) {
      if (drop.x < minX || drop.x > maxX || drop.y < minY || drop.y > maxY) continue;
      this.pushItem(KIND_DROP, drop.y + 0.1, drop.id, drop);
    }

    // Obstacles
    for (const obs of snapshot.obstacles.values()) {
      if (obs.tx < minX || obs.tx > maxX || obs.ty < minY || obs.ty > maxY) continue;
      this.pushItem(KIND_OBSTACLE, obs.ty + 0.78, obs.id, obs);
    }

    // Shrines
    for (const sh of snapshot.shrines.values()) {
      if (sh.tx < minX || sh.tx > maxX || sh.ty < minY || sh.ty > maxY) continue;
      this.pushItem(KIND_SHRINE, sh.ty + 0.82, sh.id, sh);
    }

    // Buildings
    for (const b of snapshot.buildings.values()) {
      if (b.tx + b.width < minX || b.tx > maxX || b.ty + b.height < minY || b.ty > maxY) continue;
      const isFloorTrap = b.defId === 'bramble_snare';
      const sortY = isFloorTrap ? b.ty + 0.12 : b.ty + b.height - 0.12;
      this.pushItem(KIND_BUILDING, sortY, b.id, b);
    }

    // Adopted Pets
    for (const pet of snapshot.pets.values()) {
      if (!pet.adopted) continue;
      const iy = lerp(pet.prevY, pet.y, a);
      const ix = lerp(pet.prevX, pet.x, a);
      if (ix < minX || ix > maxX || iy < minY || iy > maxY) continue;
      this.pushItem(KIND_PET, iy, pet.id, pet);
    }

    // Outdoor Villagers
    for (const v of snapshot.villagers.values()) {
      if (v.indoors) continue;
      const iy = lerp(v.prevY, v.y, a);
      const ix = lerp(v.prevX, v.x, a);
      if (ix < minX || ix > maxX || iy < minY || iy > maxY) continue;
      this.pushItem(KIND_VILLAGER, iy, v.id, v);
    }

    // Enemies
    for (const e of snapshot.enemies.values()) {
      const iy = lerp(e.prevY, e.y, a);
      const ix = lerp(e.prevX, e.x, a);
      if (ix < minX || ix > maxX || iy < minY || iy > maxY) continue;
      this.pushItem(KIND_ENEMY, iy + (e.flying ? 0.35 : 0.02), e.id, e);
    }

    // Projectiles (drawn slightly above ground entities)
    for (const p of snapshot.projectiles.values()) {
      const iy = lerp(p.prevY, p.y, a);
      const ix = lerp(p.prevX, p.x, a);
      if (ix < minX || ix > maxX || iy < minY || iy > maxY) continue;
      this.pushItem(KIND_PROJECTILE, iy + 2.0, p.id, p);
    }

    if (this.activeCount > 1) {
      this.sortActiveInPlace(0, this.activeCount - 1);
    }

    const litStrength = clamp(0.25 + mood.duskFactor * 0.45 + mood.nightFactor * 0.45, 0, 1);

    for (let i = 0; i < this.activeCount; i++) {
      const item = this.pool[i];
      const isSelected = overlay.selectedEntityId !== null && item.id === overlay.selectedEntityId;

      switch (item.kind) {
        case KIND_CROP: {
          const crop = item.ref as CropEntity;
          drawCropSprite(ctx, crop, content, originX + crop.tx * z, originY + crop.ty * z, z, timeSec);
          break;
        }
        case KIND_DROP: {
          const drop = item.ref as DropEntity;
          drawDropSprite(ctx, drop, originX + drop.x * z, originY + drop.y * z, z, timeSec);
          break;
        }
        case KIND_OBSTACLE: {
          const obs = item.ref as ObstacleEntity;
          const idx = obs.ty * grid.width + obs.tx;
          drawObstacleSprite(
            ctx,
            obs,
            originX + obs.tx * z,
            originY + obs.ty * z,
            z,
            grid.biomeIndex[idx] ?? 1,
            grid.islandMiasma[idx] ?? 0,
            timeSec,
          );
          break;
        }
        case KIND_SHRINE: {
          const sh = item.ref as ShrineEntity;
          const sx = originX + sh.tx * z;
          const sy = originY + sh.ty * z;
          if (isSelected) {
            drawSelectionRing(ctx, sx + z * 0.5, sy + z * 0.68, z * 0.56, timeSec);
          }
          drawShrineSprite(ctx, sh, sx, sy, z, timeSec);
          break;
        }
        case KIND_BUILDING: {
          const b = item.ref as BuildingEntity;
          const sx = originX + b.tx * z;
          const sy = originY + b.ty * z;
          if (isSelected) {
            drawSelectionRing(
              ctx,
              sx + b.width * z * 0.5,
              sy + b.height * z * 0.65,
              Math.max(b.width, b.height) * z * 0.55,
              timeSec,
            );
          }
          const idx = b.ty * grid.width + b.tx;
          const wallMask = (grid.pathWallMask[idx] >>> 4) & 0x0f;
          drawBuildingSprite(ctx, b, sx, sy, z, wallMask, litStrength, timeSec);
          break;
        }
        case KIND_PET: {
          const pet = item.ref as PetEntity;
          const sx = originX + lerp(pet.prevX, pet.x, a) * z;
          const sy = originY + lerp(pet.prevY, pet.y, a) * z;
          if (isSelected) {
            drawSelectionRing(ctx, sx, sy + z * 0.1, z * 0.34, timeSec);
          }
          drawPetSprite(ctx, pet, sx, sy, z, timeSec);
          break;
        }
        case KIND_VILLAGER: {
          const v = item.ref as VillagerEntity;
          const sx = originX + lerp(v.prevX, v.x, a) * z;
          const sy = originY + lerp(v.prevY, v.y, a) * z;
          if (isSelected) {
            drawSelectionRing(ctx, sx, sy + z * 0.12, z * 0.38, timeSec);
          }
          drawVillagerSprite(ctx, v, content, sx, sy, z, timeSec);
          break;
        }
        case KIND_ENEMY: {
          const e = item.ref as EnemyEntity;
          const sx = originX + lerp(e.prevX, e.x, a) * z;
          const sy = originY + lerp(e.prevY, e.y, a) * z;
          drawEnemySprite(ctx, e, sx, sy, z, timeSec);
          break;
        }
        case KIND_PROJECTILE: {
          const p = item.ref as ProjectileEntity;
          const sx = originX + lerp(p.prevX, p.x, a) * z;
          const sy = originY + lerp(p.prevY, p.y, a) * z;
          const psx = originX + p.prevX * z;
          const psy = originY + p.prevY * z;
          drawProjectileSprite(ctx, p, sx, sy, psx, psy, z);
          break;
        }
      }

      // Clear reference to avoid retaining dead entity refs after frame
      item.ref = null;
    }
  }

  public getLastDrawCount(): number {
    return this.activeCount;
  }
}

function drawSelectionRing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  timeSec: number,
): void {
  const pulse = 0.72 + Math.sin(timeSec * 5.2) * 0.22;
  ctx.strokeStyle = rgba(PALETTE.hearthGold, pulse);
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, rx * 0.48, 0, 0, Math.PI * 2);
  ctx.stroke();
}
