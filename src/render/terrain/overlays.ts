import * as THREE from 'three';
import type { ContentRegistries } from '../../content/registry.ts';
import type { BuildingId, WorldLayer } from '../../core/types.ts';
import type { ProjectedScreenPoint, RenderOverlayState } from '../../platform/types.ts';
import type { WorldSnapshot } from '../../sim/types.ts';
import {
  TerrainId,
  TILE_FLAG_PATH,
  TILE_FLAG_PATH_TIER2,
  type WorldGrid,
} from '../../world/types.ts';
import type { DioramaCamera3D } from '../camera.ts';
import { clamp, type TerrainHeightSamplerImpl } from '../heightSampler.ts';

const MAX_BUILD_SLOPE = 0.44;
const BEACON_DAISY_CHAIN_TILES = 3.5;
const EDGE_INDICATOR_HIT_RADIUS_PX = 28;
const RING_SEGMENTS = 64;
const MAX_FORECAST_ARROWS = 8;

export interface BuildGhostEvaluation {
  readonly valid: boolean;
  readonly reason:
    | 'ok'
    | 'out_of_bounds'
    | 'invalid_terrain'
    | 'occupied'
    | 'in_fog'
    | 'wrong_layer'
    | 'requires_water';
  readonly fogRadius: number;
  readonly combatRange: number;
  readonly width: number;
  readonly height: number;
}

interface EdgeIndicatorRecord {
  sx: number;
  sy: number;
  wx: number;
  wy: number;
}

/**
 * Pure O(1) Rev 4.0 layer-aware build footprint validator.
 * Strictly reads SoA TypedArrays on `WorldGrid` / `CavernGrid` — ZERO Dijkstra, FlowField, or A* calls!
 */
export function evaluateBuildGhostFootprint(
  snapshot: WorldSnapshot,
  content: ContentRegistries,
  defId: BuildingId,
  tx: number,
  ty: number,
  layer: WorldLayer = snapshot.activeLayer,
): BuildGhostEvaluation {
  const def = content.buildings.get(defId);
  const [bw, bh] = def.size;
  const grid = snapshot.grid;
  const cavern = snapshot.cavern;
  const fogRadius = def.fogPushRadius;
  const combatRange = def.combat ? def.combat.range : 0;

  if (!def.allowBothLayers && def.layer !== layer) {
    return {
      valid: false,
      reason: 'wrong_layer',
      fogRadius,
      combatRange,
      width: bw,
      height: bh,
    };
  }

  if (tx < 0 || ty < 0 || tx + bw > grid.width || ty + bh > grid.height) {
    return {
      valid: false,
      reason: 'out_of_bounds',
      fogRadius,
      combatRange,
      width: bw,
      height: bh,
    };
  }

  for (let dy = 0; dy < bh; dy++) {
    for (let dx = 0; dx < bw; dx++) {
      const cx = tx + dx;
      const cy = ty + dy;
      const idx = cy * grid.width + cx;

      if (layer === 1) {
        if (cavern.solid[idx] !== 0 || cavern.waterDepth[idx] >= 0.25) {
          return {
            valid: false,
            reason: 'invalid_terrain',
            fogRadius,
            combatRange,
            width: bw,
            height: bh,
          };
        }
        if (
          cavern.buildingAt[idx] !== 0 ||
          cavern.obstacleAt[idx] !== 0 ||
          cavern.shrineAt[idx] !== 0 ||
          cavern.cropAt[idx] !== 0 ||
          cavern.portalAt[idx] !== 0 ||
          (def.isPathFlag && (cavern.tileFlags[idx] & TILE_FLAG_PATH) !== 0)
        ) {
          return {
            valid: false,
            reason: 'occupied',
            fogRadius,
            combatRange,
            width: bw,
            height: bh,
          };
        }
        continue;
      }

      // Layer 0 (Surface Island)
      const terrain = grid.terrainId[idx];
      const isFreshwater =
        terrain === TerrainId.FRESHWATER_STREAM ||
        terrain === TerrainId.FRESHWATER_POND ||
        grid.waterDepth[idx] > 0.05;

      if (def.requiresWater) {
        if (!isFreshwater) {
          return {
            valid: false,
            reason: 'requires_water',
            fogRadius,
            combatRange,
            width: bw,
            height: bh,
          };
        }
      } else {
        if (terrain < TerrainId.SHOALS_BEACH || terrain === TerrainId.CLIFF_ROCK || isFreshwater) {
          return {
            valid: false,
            reason: 'invalid_terrain',
            fogRadius,
            combatRange,
            width: bw,
            height: bh,
          };
        }
        if (
          !def.isPathFlag &&
          !def.isBridge &&
          terrain !== TerrainId.SWITCHBACK_RAMP &&
          grid.slope[idx] > MAX_BUILD_SLOPE
        ) {
          return {
            valid: false,
            reason: 'invalid_terrain',
            fogRadius,
            combatRange,
            width: bw,
            height: bh,
          };
        }
      }

      if (
        grid.buildingAt[idx] !== 0 ||
        grid.obstacleAt[idx] !== 0 ||
        grid.shrineAt[idx] !== 0 ||
        grid.cropAt[idx] !== 0 ||
        grid.cavePortalAt[idx] !== 0 ||
        (def.isPathFlag && (grid.tileFlags[idx] & (TILE_FLAG_PATH | TILE_FLAG_PATH_TIER2)) !== 0)
      ) {
        return {
          valid: false,
          reason: 'occupied',
          fogRadius,
          combatRange,
          width: bw,
          height: bh,
        };
      }

      const inMiasma = grid.islandMiasma[idx] >= 0.35;
      if (inMiasma) {
        if (!def.isFogAnchor || !isWithinReclaimedChainO1(grid, cx, cy, BEACON_DAISY_CHAIN_TILES)) {
          return {
            valid: false,
            reason: 'in_fog',
            fogRadius,
            combatRange,
            width: bw,
            height: bh,
          };
        }
      }
    }
  }

  return { valid: true, reason: 'ok', fogRadius, combatRange, width: bw, height: bh };
}

function isWithinReclaimedChainO1(
  grid: WorldGrid,
  tx: number,
  ty: number,
  maxDist: number,
): boolean {
  const r = Math.ceil(maxDist);
  const maxSq = maxDist * maxDist;
  const minX = Math.max(0, tx - r);
  const maxX = Math.min(grid.width - 1, tx + r);
  const minY = Math.max(0, ty - r);
  const maxY = Math.min(grid.height - 1, ty + r);

  for (let y = minY; y <= maxY; y++) {
    const rowOff = y * grid.width;
    const dy = y - ty;
    for (let x = minX; x <= maxX; x++) {
      const dx = x - tx;
      if (dx * dx + dy * dy <= maxSq && grid.islandMiasma[rowOff + x] < 0.35) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Terrain-Conforming 3D Interactive World Overlays (hover ring, selection ring,
 * build footprint pad, Safe Haven fog-push & tower combat range rings, wave forecast
 * coastal chevrons, onboarding pointer, and HUD-safe off-screen threat hit-testing).
 */
export class WorldOverlaySystem {
  private readonly heightSampler: TerrainHeightSamplerImpl;
  private readonly content: ContentRegistries;

  private readonly hoverRing: THREE.LineLoop;
  private readonly selectedRing: THREE.LineLoop;
  private readonly buildPadMesh: THREE.Mesh;
  private readonly buildPadMat: THREE.MeshBasicMaterial;
  private readonly fogRangeRing: THREE.LineLoop;
  private readonly fogRangeMat: THREE.LineBasicMaterial;
  private readonly combatRangeRing: THREE.LineLoop;
  private readonly onboardingMesh: THREE.Mesh;
  private readonly forecastArrows: THREE.Mesh[] = [];
  private readonly forecastMat: THREE.MeshBasicMaterial;

  private readonly edgeIndicators: EdgeIndicatorRecord[] = [];
  private readonly projScratch: ProjectedScreenPoint = { sx: 0, sy: 0, visible: false };

  constructor(
    overlayGroup: THREE.Group,
    heightSampler: TerrainHeightSamplerImpl,
    content: ContentRegistries,
  ) {
    this.heightSampler = heightSampler;
    this.content = content;

    // 1. Hover tile ring (16 perimeter verts conforming smoothly to slopes)
    this.hoverRing = this.createSquareRing(0xfff6d1, 0.72);
    this.hoverRing.visible = false;
    overlayGroup.add(this.hoverRing);

    // 2. Selected tile ring
    this.selectedRing = this.createSquareRing(0xffd166, 0.95);
    this.selectedRing.visible = false;
    overlayGroup.add(this.selectedRing);

    // 3. Build placement footprint pad
    const padGeom = new THREE.PlaneGeometry(1, 1, 2, 2);
    padGeom.rotateX(-Math.PI / 2);
    this.buildPadMat = new THREE.MeshBasicMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.buildPadMesh = new THREE.Mesh(padGeom, this.buildPadMat);
    this.buildPadMesh.visible = false;
    this.buildPadMesh.renderOrder = 10;
    overlayGroup.add(this.buildPadMesh);

    // 4. Safe Haven fog-push preview ring
    this.fogRangeMat = new THREE.LineBasicMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
    });
    this.fogRangeRing = this.createCircleRing(this.fogRangeMat);
    this.fogRangeRing.visible = false;
    this.fogRangeRing.renderOrder = 11;
    overlayGroup.add(this.fogRangeRing);

    // 5. Tower combat range preview ring
    const combatMat = new THREE.LineBasicMaterial({
      color: 0x76f7df,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
    });
    this.combatRangeRing = this.createCircleRing(combatMat);
    this.combatRangeRing.visible = false;
    this.combatRangeRing.renderOrder = 11;
    overlayGroup.add(this.combatRangeRing);

    // 6. Onboarding bobbing golden pointer diamond
    const ptrGeom = new THREE.OctahedronGeometry(0.32, 0);
    const ptrMat = new THREE.MeshBasicMaterial({
      color: 0xffd86b,
      transparent: true,
      opacity: 0.92,
    });
    this.onboardingMesh = new THREE.Mesh(ptrGeom, ptrMat);
    this.onboardingMesh.visible = false;
    overlayGroup.add(this.onboardingMesh);

    // 7. Pooled coastal Wave Forecast directional chevrons
    const arrowShape = new THREE.Shape();
    arrowShape.moveTo(0, 0.75);
    arrowShape.lineTo(-0.48, -0.45);
    arrowShape.lineTo(0, -0.18);
    arrowShape.lineTo(0.48, -0.45);
    arrowShape.closePath();
    const arrowGeom = new THREE.ShapeGeometry(arrowShape);
    arrowGeom.rotateX(-Math.PI / 2);

    this.forecastMat = new THREE.MeshBasicMaterial({
      color: 0x76f7df,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    for (let i = 0; i < MAX_FORECAST_ARROWS; i++) {
      const m = new THREE.Mesh(arrowGeom, this.forecastMat);
      m.visible = false;
      m.renderOrder = 12;
      overlayGroup.add(m);
      this.forecastArrows.push(m);
    }
  }

  private createSquareRing(hex: number, opacity: number): THREE.LineLoop {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(16 * 3), 3));
    const mat = new THREE.LineBasicMaterial({
      color: hex,
      transparent: true,
      opacity,
      depthWrite: false,
    });
    const loop = new THREE.LineLoop(geom, mat);
    loop.renderOrder = 10;
    return loop;
  }

  private createCircleRing(mat: THREE.LineBasicMaterial): THREE.LineLoop {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(RING_SEGMENTS * 3), 3),
    );
    return new THREE.LineLoop(geom, mat);
  }

  private drapeSquareLoop(
    loop: THREE.LineLoop,
    x0: number,
    z0: number,
    w: number,
    h: number,
    layer: WorldLayer,
    yOffset: number,
  ): void {
    const pos = loop.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const pad = 0.05;
    const minX = x0 + pad;
    const maxX = x0 + w - pad;
    const minZ = z0 + pad;
    const maxZ = z0 + h - pad;

    // 16 evenly spaced perimeter vertices (4 subdivisions per side) hugging terrain slopes cleanly
    let idx = 0;
    for (let s = 0; s < 4; s++) {
      const t = s / 4;
      const px = minX + (maxX - minX) * t;
      const pz = minZ;
      arr[idx++] = px;
      arr[idx++] = this.sampleOverlayY(px, pz, layer) + yOffset;
      arr[idx++] = pz;
    }
    for (let s = 0; s < 4; s++) {
      const t = s / 4;
      const px = maxX;
      const pz = minZ + (maxZ - minZ) * t;
      arr[idx++] = px;
      arr[idx++] = this.sampleOverlayY(px, pz, layer) + yOffset;
      arr[idx++] = pz;
    }
    for (let s = 0; s < 4; s++) {
      const t = s / 4;
      const px = maxX - (maxX - minX) * t;
      const pz = maxZ;
      arr[idx++] = px;
      arr[idx++] = this.sampleOverlayY(px, pz, layer) + yOffset;
      arr[idx++] = pz;
    }
    for (let s = 0; s < 4; s++) {
      const t = s / 4;
      const px = minX;
      const pz = maxZ - (maxZ - minZ) * t;
      arr[idx++] = px;
      arr[idx++] = this.sampleOverlayY(px, pz, layer) + yOffset;
      arr[idx++] = pz;
    }
    pos.needsUpdate = true;
    loop.geometry.computeBoundingSphere();
  }

  private drapeCircleLoop(
    loop: THREE.LineLoop,
    cx: number,
    cz: number,
    radius: number,
    layer: WorldLayer,
    yOffset: number,
  ): void {
    const pos = loop.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    for (let i = 0; i < RING_SEGMENTS; i++) {
      const a = (i / RING_SEGMENTS) * Math.PI * 2;
      const px = cx + Math.cos(a) * radius;
      const pz = cz + Math.sin(a) * radius;
      const py = this.sampleOverlayY(px, pz, layer) + yOffset;
      arr[i * 3] = px;
      arr[i * 3 + 1] = py;
      arr[i * 3 + 2] = pz;
    }
    pos.needsUpdate = true;
    loop.geometry.computeBoundingSphere();
  }

  private drapePadMesh(
    x0: number,
    z0: number,
    w: number,
    h: number,
    layer: WorldLayer,
    yOffset: number,
  ): void {
    const pos = this.buildPadMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    // PlaneGeometry(1, 1, 2, 2) rotated -PI/2 has 3x3 vertices in local [-0.5..0.5]
    let ptr = 0;
    for (let iz = 0; iz <= 2; iz++) {
      const pz = z0 + (iz / 2) * h;
      for (let ix = 0; ix <= 2; ix++) {
        const px = x0 + (ix / 2) * w;
        arr[ptr++] = px;
        arr[ptr++] = this.sampleOverlayY(px, pz, layer) + yOffset;
        arr[ptr++] = pz;
      }
    }
    pos.needsUpdate = true;
    this.buildPadMesh.geometry.computeBoundingSphere();
  }

  private sampleOverlayY(wx: number, wz: number, layer: WorldLayer): number {
    if (layer === 1) {
      return this.heightSampler.sampleCavernFloor(wx, wz);
    }
    return Math.max(
      this.heightSampler.getTideHeight(),
      this.heightSampler.sampleSurfaceHeight(wx, wz),
    );
  }

  public update(
    snapshot: WorldSnapshot,
    overlay: RenderOverlayState,
    camera: DioramaCamera3D,
    timeSec: number,
    cssWidth: number,
    cssHeight: number,
  ): void {
    const layer = overlay.activeLayer;

    // 1. Selected tile ring
    if (overlay.selectedTile) {
      const { tx, ty } = overlay.selectedTile;
      this.selectedRing.visible = true;
      this.drapeSquareLoop(this.selectedRing, tx, ty, 1, 1, layer, 0.11);
    } else {
      this.selectedRing.visible = false;
    }

    // 2. Hovered tile ring OR Build Placement footprint + Fog-Push/Combat range rings
    if (overlay.hoveredTile) {
      const { tx, ty } = overlay.hoveredTile;
      if (overlay.mode === 'build' && overlay.selectedBuildId) {
        const evalRes = evaluateBuildGhostFootprint(
          snapshot,
          this.content,
          overlay.selectedBuildId,
          tx,
          ty,
          layer,
        );
        const tintHex = evalRes.valid ? 0xffd166 : 0xff6b6b;

        this.hoverRing.visible = true;
        (this.hoverRing.material as THREE.LineBasicMaterial).color.setHex(tintHex);
        this.drapeSquareLoop(this.hoverRing, tx, ty, evalRes.width, evalRes.height, layer, 0.12);

        this.buildPadMesh.visible = true;
        this.buildPadMat.color.setHex(tintHex);
        this.drapePadMesh(tx, ty, evalRes.width, evalRes.height, layer, 0.08);

        const cx = tx + evalRes.width * 0.5;
        const cz = ty + evalRes.height * 0.5;

        if (evalRes.fogRadius > 0) {
          this.fogRangeRing.visible = true;
          this.fogRangeMat.color.setHex(tintHex);
          this.drapeCircleLoop(this.fogRangeRing, cx, cz, evalRes.fogRadius, layer, 0.14);
        } else {
          this.fogRangeRing.visible = false;
        }

        if (evalRes.combatRange > 0) {
          this.combatRangeRing.visible = true;
          this.drapeCircleLoop(this.combatRangeRing, cx, cz, evalRes.combatRange, layer, 0.15);
        } else {
          this.combatRangeRing.visible = false;
        }
      } else {
        this.hoverRing.visible = true;
        (this.hoverRing.material as THREE.LineBasicMaterial).color.setHex(0xfff6d1);
        this.drapeSquareLoop(this.hoverRing, tx, ty, 1, 1, layer, 0.09);
        this.buildPadMesh.visible = false;
        this.fogRangeRing.visible = false;
        this.combatRangeRing.visible = false;
      }
    } else {
      this.hoverRing.visible = false;
      this.buildPadMesh.visible = false;
      this.fogRangeRing.visible = false;
      this.combatRangeRing.visible = false;
    }

    // 3. Onboarding world pointer beacon
    const ptr = snapshot.onboardingPointer;
    if (ptr && (ptr.layer ?? 0) === layer) {
      const bob = overlay.reducedMotion ? 0 : Math.sin(timeSec * 4.5) * 0.25;
      const baseY = this.sampleOverlayY(ptr.wx, ptr.wy, layer);
      this.onboardingMesh.visible = true;
      this.onboardingMesh.position.set(ptr.wx, baseY + 2.3 + bob, ptr.wy);
      this.onboardingMesh.rotation.y = overlay.reducedMotion ? 0 : timeSec * 1.8;
    } else {
      this.onboardingMesh.visible = false;
    }

    // 4. Coastal Wave Forecast 3D directional chevrons (surface only)
    const showForecast =
      layer === 0 &&
      snapshot.waveForecast !== null &&
      snapshot.waveForecast.sectors.length > 0 &&
      (overlay.showWaveForecast || snapshot.phase === 'dusk');

    if (showForecast && snapshot.waveForecast) {
      const mod = snapshot.waveForecast.moonModifier;
      this.forecastMat.color.setHex(
        mod === 'blood_moon' ? 0xff4f6d : mod === 'harvest_moon' ? 0xffbf5e : 0x76f7df,
      );
      this.forecastMat.opacity = overlay.reducedMotion
        ? 0.8
        : 0.62 + Math.sin(timeSec * 4.2) * 0.24;

      const sectors = snapshot.waveForecast.sectors;
      for (let i = 0; i < MAX_FORECAST_ARROWS; i++) {
        const arrow = this.forecastArrows[i];
        if (i < sectors.length) {
          const sec = sectors[i];
          const sx = sec.coastalX + 0.5;
          const sz = sec.coastalY + 0.5;
          const dx = snapshot.cabinCenterX - sx;
          const dz = snapshot.cabinCenterY - sz;
          const len = Math.max(0.01, Math.hypot(dx, dz));
          const bob = overlay.reducedMotion ? 0 : Math.sin(timeSec * 4.6 + i) * 0.28;
          const ax = sx + (dx / len) * bob;
          const az = sz + (dz / len) * bob;
          const ay = this.sampleOverlayY(ax, az, 0) + 0.55;

          arrow.visible = true;
          arrow.position.set(ax, ay, az);
          arrow.rotation.y = Math.atan2(dx, dz);
        } else {
          arrow.visible = false;
        }
      }
    } else {
      for (let i = 0; i < MAX_FORECAST_ARROWS; i++) {
        this.forecastArrows[i].visible = false;
      }
    }

    // 5. Compute HUD-safe off-screen edge indicators for `hitTestEdgeIndicator`
    this.updateEdgeIndicators(snapshot, overlay, camera, cssWidth, cssHeight);
  }

  private updateEdgeIndicators(
    snapshot: WorldSnapshot,
    overlay: RenderOverlayState,
    camera: DioramaCamera3D,
    cssWidth: number,
    cssHeight: number,
  ): void {
    this.edgeIndicators.length = 0;
    const padX = 48;
    const padTop = 104;
    const padBottom = 112;
    const cx = cssWidth * 0.5;
    const cy = cssHeight * 0.5;

    const recordIfOffscreen = (wx: number, wy: number, layer: WorldLayer): void => {
      const wz = this.sampleOverlayY(wx, wy, layer) + 1.0;
      camera.projectWorldToScreen(wx, wy, wz, this.projScratch);
      if (
        this.projScratch.visible &&
        this.projScratch.sx >= padX &&
        this.projScratch.sx <= cssWidth - padX &&
        this.projScratch.sy >= padTop &&
        this.projScratch.sy <= cssHeight - padBottom
      ) {
        return;
      }
      const dx = this.projScratch.sx - cx;
      const dy = this.projScratch.sy - cy;
      const halfW = Math.max(20, cx - padX);
      const halfH = Math.max(20, Math.min(cy - padTop, cssHeight - padBottom - cy));
      const t = Math.min(
        Math.abs(dx) > 0.001 ? halfW / Math.abs(dx) : Infinity,
        Math.abs(dy) > 0.001 ? halfH / Math.abs(dy) : Infinity,
      );
      const ix = clamp(cx + dx * t, padX, cssWidth - padX);
      const iy = clamp(cy + dy * t, padTop, cssHeight - padBottom);
      for (let i = 0; i < this.edgeIndicators.length; i++) {
        if (Math.hypot(this.edgeIndicators[i].sx - ix, this.edgeIndicators[i].sy - iy) < 34) {
          return;
        }
      }
      this.edgeIndicators.push({ sx: ix, sy: iy, wx, wy });
    };

    if (snapshot.onboardingPointer) {
      recordIfOffscreen(
        snapshot.onboardingPointer.wx,
        snapshot.onboardingPointer.wy,
        snapshot.onboardingPointer.layer ?? 0,
      );
    }

    if (snapshot.enemies.size > 0 && overlay.activeLayer === 0) {
      for (const e of snapshot.enemies.values()) {
        if (this.edgeIndicators.length >= 6) break;
        recordIfOffscreen(e.x, e.y, e.layer);
      }
    } else if (
      snapshot.waveForecast &&
      overlay.activeLayer === 0 &&
      (overlay.showWaveForecast || snapshot.phase === 'dusk')
    ) {
      for (const sec of snapshot.waveForecast.sectors) {
        if (this.edgeIndicators.length >= 4) break;
        recordIfOffscreen(sec.coastalX + 0.5, sec.coastalY + 0.5, 0);
      }
    }
  }

  public hitTestEdgeIndicator(sx: number, sy: number): { wx: number; wy: number } | null {
    let best: EdgeIndicatorRecord | null = null;
    let bestDist = EDGE_INDICATOR_HIT_RADIUS_PX;
    for (let i = 0; i < this.edgeIndicators.length; i++) {
      const ind = this.edgeIndicators[i];
      const dist = Math.hypot(ind.sx - sx, ind.sy - sy);
      if (dist <= bestDist) {
        bestDist = dist;
        best = ind;
      }
    }
    return best ? { wx: best.wx, wy: best.wy } : null;
  }

  public dispose(): void {
    this.hoverRing.geometry.dispose();
    (this.hoverRing.material as THREE.Material).dispose();
    this.selectedRing.geometry.dispose();
    (this.selectedRing.material as THREE.Material).dispose();
    this.buildPadMesh.geometry.dispose();
    this.buildPadMat.dispose();
    this.fogRangeRing.geometry.dispose();
    this.fogRangeMat.dispose();
    this.combatRangeRing.geometry.dispose();
    (this.combatRangeRing.material as THREE.Material).dispose();
    this.onboardingMesh.geometry.dispose();
    (this.onboardingMesh.material as THREE.Material).dispose();
    if (this.forecastArrows.length > 0) {
      this.forecastArrows[0].geometry.dispose();
    }
    this.forecastMat.dispose();
  }
}
