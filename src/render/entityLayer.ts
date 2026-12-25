import { DEFAULT_CONTENT, type ContentRegistries } from '../content/index.ts';
import type { SimEvent } from '../core/events.ts';
import type { BuildingId, RenderQualityPreset, TerraformToolId, WorldLayer } from '../core/types.ts';
import type { QualityBudget, QualityTier, RenderOverlayState } from '../platform/types.ts';
import type { WorldSnapshot } from '../sim/types.ts';
import { AssetRegistry3D } from './assetRegistry.ts';
import { BuildingsAndShrinesLayer } from './meshes/buildings.ts';
import { CharactersLayer } from './meshes/characters.ts';
import { FloraLayer } from './meshes/flora.ts';
import type { IEntityAndVfxLayer, SceneContext3D } from './types.ts';
import { WeatherAndEventVfx } from './vfx/weatherVfx.ts';

/**
 * Authoritative Rev 5.0 3D Assets, Sandbox Props, Flora, Characters & Chemistry/Weather VFX Orchestrator.
 * Implements frozen `IEntityAndVfxLayer` from `src/render/types.ts`.
 *
 * Connects seamlessly to `SceneContext3D` owned by `GameRenderer3D` (`render-governor-world`),
 * cleanly separating Surface (`layer 0`) vs Subterranean Cavern (`layer 1`) scene groups,
 * scaling grass & particle budgets in O(1) via `applyQualityBudget(budget)` without GPU buffer
 * reallocations, keeping active entity+flora+VFX draw calls comfortably <= 45 desktop / <= 30 mobile!
 */
export class EntityAndVfxLayer implements IEntityAndVfxLayer {
  public readonly assetKit: AssetRegistry3D;

  private readonly content: ContentRegistries;
  private readonly flora: FloraLayer;
  private readonly buildings: BuildingsAndShrinesLayer;
  private readonly characters: CharactersLayer;
  private readonly vfx: WeatherAndEventVfx;

  private initialized = false;

  constructor(content?: ContentRegistries) {
    const resolvedContent = content ?? DEFAULT_CONTENT;
    this.content = resolvedContent;
    this.assetKit = new AssetRegistry3D();
    this.flora = new FloraLayer(this.assetKit);
    this.buildings = new BuildingsAndShrinesLayer(this.assetKit, resolvedContent);
    this.characters = new CharactersLayer(resolvedContent);
    this.vfx = new WeatherAndEventVfx();
  }

  init(ctx: SceneContext3D): void {
    if (this.initialized) {
      this.dispose();
    }
    this.flora.init(ctx);
    this.buildings.init(ctx);
    this.characters.init(ctx);
    this.vfx.init(ctx);
    this.initialized = true;
  }

  setQuality(qualityTier: QualityTier, renderQuality: RenderQualityPreset): void {
    if (!this.initialized) return;
    this.flora.setQuality(qualityTier, renderQuality);
    this.buildings.setQuality(qualityTier, renderQuality);
    this.characters.setQuality(renderQuality !== 'battery');
    this.vfx.setQuality(qualityTier, renderQuality);
  }

  /**
   * Closed-loop AdaptivePerfGovernor quality scaling hook:
   * Dynamically adjusts grass/fern `InstancedMesh.count` (`foliageDensity`) and particle budgets
   * (`particleBudget`) in O(1) without reallocating GPU buffers!
   */
  applyQualityBudget(budget: QualityBudget): void {
    if (!this.initialized) return;
    this.flora.applyQualityBudget(budget);
    this.buildings.applyQualityBudget(budget);
    this.characters.applyQualityBudget(budget);
    this.vfx.applyQualityBudget(budget);
  }

  consumeEvents(events: readonly SimEvent[], snapshot: WorldSnapshot): void {
    if (!this.initialized || events.length === 0) return;

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.type === 'obstacle:hit') {
        const p = ev.payload as { tx: number; ty: number; layer?: WorldLayer };
        this.flora.triggerObstacleHit(p.tx, p.ty, p.layer ?? 0);
      } else if (ev.type === 'building:placed') {
        const p = ev.payload as { defId: BuildingId; tx: number; ty: number; layer?: WorldLayer };
        if ((p.layer ?? 0) === 0) {
          const def = this.content.buildings.tryGet(p.defId);
          const [w, h] = def ? def.size : [1, 1];
          this.flora.clearAmbientFootprint(p.tx, p.ty, w, h);
        }
      } else if (ev.type === 'crop:planted') {
        const p = ev.payload as { tx: number; ty: number; layer?: WorldLayer };
        if ((p.layer ?? 0) === 0) {
          this.flora.clearAmbientFootprint(p.tx, p.ty, 1, 1);
        }
      } else if (ev.type === 'combat:saltBellPulse') {
        const p = ev.payload as { wx: number; wy: number };
        this.buildings.triggerSaltBellPulse(p.wx, p.wy);
      } else if (ev.type === 'chemistry:windChime') {
        const p = ev.payload as { wx: number; wy: number };
        this.buildings.triggerWindChimePulse(p.wx, p.wy);
      } else if (ev.type === 'sandbox:terraformed') {
        const p = ev.payload as { tx: number; ty: number; tool: TerraformToolId; waterChanged: boolean };
        if (p.tool === 'sculpt_water' || p.waterChanged) {
          this.flora.clearAmbientFootprint(p.tx - 1, p.ty - 1, 3, 3);
        } else if (p.tool === 'plant_grove') {
          this.flora.clearAmbientFootprint(p.tx, p.ty, 1, 1);
        }
      } else if (ev.type === 'tile:changed') {
        const p = ev.payload as { tx: number; ty: number; reason: string; layer?: WorldLayer };
        if ((p.layer ?? 0) === 0 && (p.reason === 'till' || p.reason === 'path' || p.reason === 'building')) {
          this.flora.clearAmbientFootprint(p.tx, p.ty, 1, 1);
        }
        if (p.reason === 'path' || p.reason === 'building' || p.reason === 'terraform') {
          this.buildings.invalidateStatic();
        }
      }
    }

    this.vfx.consumeEvents(events, snapshot);
  }

  syncWorldStatic(snapshot: WorldSnapshot): void {
    if (!this.initialized) return;
    this.flora.syncWorldStatic(snapshot);
    this.buildings.syncWorldStatic(snapshot);
    this.vfx.syncWorldStatic(snapshot);
  }

  update(
    snapshot: WorldSnapshot,
    alpha: number,
    overlay: RenderOverlayState,
    dtSeconds: number,
  ): void {
    if (!this.initialized) return;
    this.flora.update(snapshot, dtSeconds);
    this.buildings.update(snapshot, overlay, dtSeconds);
    this.characters.update(snapshot, alpha, overlay);
    this.vfx.update(snapshot, dtSeconds);
  }

  dispose(): void {
    if (!this.initialized) return;
    this.flora.dispose();
    this.buildings.dispose();
    this.characters.dispose();
    this.vfx.dispose();
    this.assetKit.dispose();
    this.initialized = false;
  }
}

export function createEntityAndVfxLayer(content?: ContentRegistries): EntityAndVfxLayer {
  return new EntityAndVfxLayer(content);
}
