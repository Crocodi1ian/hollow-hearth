import * as THREE from 'three';
import type { EntityId, WorldLayer } from '../core/types.ts';
import type {
  CameraViewport,
  ICamera3D,
  ProjectedScreenPoint,
  ViewportMetrics,
  ViewportProfile,
} from '../platform/types.ts';
import { clamp, clamp01, lerp, smoothstep, type TerrainHeightSamplerImpl } from './heightSampler.ts';

const FOV_DEG = 30;
const NEAR_PLANE = 0.5;
const FAR_PLANE = 260;

const MIN_DISTANCE = 12.0;
const MAX_DISTANCE = 58.0;
const MIN_PITCH_DEG = 28.0;
const MAX_PITCH_DEG = 54.0;
const DEG2RAD = Math.PI / 180;

const LAYER_TRANSITION_DURATION = 0.55;
const MAX_FLING_TILES_PER_SEC = 40;
const SOFT_MARGIN_TILES = 2.0;
const TITLE_ORBIT_SPEED_RAD = 0.085;

function normalizeAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function isCompactCameraViewport(cssWidth: number, cssHeight: number): boolean {
  return cssWidth < 900 || cssHeight < 560;
}

export function isCompactLandscapeViewport(cssWidth: number, cssHeight: number): boolean {
  return cssHeight < 560 && cssWidth >= 560;
}

/**
 * Stylized Telephoto 3D Storybook Diorama Camera (`FOV = 30°`) implementing `ICamera3D`.
 *
 * Features:
 * - Exponentially damped pan, fling, zoom (`12m..58m`) with auto-coupled pitch (`28°..54°`)
 * - Smooth orbital yaw (`orbitYawBy`, `resetOrbit`) with yaw-aligned screen dragging
 * - Smooth entity follow-cam (villager / pet)
 * - `0.55s` animated cutaway camera dive for `transitionToLayer` (instant when `reducedMotion`)
 * - Live Title Screen orbital showcase mode (`setTitleShowcaseMode`)
 * - Zero-allocation O(1) analytical heightfield ray-marching picker (`screenToWorld` / `pickWorldTile`)
 */
export class DioramaCamera3D implements ICamera3D {
  public readonly threeCamera: THREE.PerspectiveCamera;
  private readonly heightSampler: TerrainHeightSamplerImpl;

  private worldWidth = 80;
  private worldHeight = 80;
  private homeX = 40;
  private homeY = 40.35;

  // Ground target in headless coordinates (wx -> +X, wy -> +Z)
  private x = 40;
  private y = 40.35;
  private targetX = 40;
  private targetY = 40.35;

  // Smoothly tracked ground elevation in meters (+Y)
  private groundY = 2.2;

  // Spherical orbital rig
  private distance = 29;
  private targetDistance = 29;
  private defaultDistance = 29;
  private yaw = 0;
  private targetYaw = 0;
  private pitchRad = 40 * DEG2RAD;

  // Velocity & focus state
  private vx = 0;
  private vy = 0;
  private animatingFocus = false;
  private followState: { entityId: EntityId; kind: 'villager' | 'pet' } | null = null;

  // Surface <-> Cavern cutaway dive state
  private activeLayer: WorldLayer = 0;
  private layerBlend = 0; // 0 = Surface, 1 = Cavern
  private layerFromBlend = 0;
  private targetLayerBlend = 0;
  private layerAnimElapsed = LAYER_TRANSITION_DURATION;

  // Title Showcase Orbit & Accessibility state
  private titleShowcaseActive = false;
  private titleShowcaseTime = 0;
  private reducedMotion = false;
  private screenShakeEnabled = true;

  // Viewport & Foldable Tabletop View Offset
  private cssWidth = 1280;
  private cssHeight = 800;
  private initialized = false;
  private tabletopOffsetY = 0;

  // Micro camera shake
  private shakeX = 0;
  private shakeY = 0;
  private shakeZ = 0;

  // Zero-allocation scratch vectors for ray-marching & projection
  private readonly rayOrigin = new THREE.Vector3();
  private readonly rayDir = new THREE.Vector3();
  private readonly unprojVec = new THREE.Vector3();
  private readonly projVec = new THREE.Vector3();
  private readonly cornerScratch = { wx: 0, wy: 0 };

  constructor(
    heightSampler: TerrainHeightSamplerImpl,
    width = 80,
    height = 80,
    homeX = width * 0.5,
    homeY = height * 0.5,
  ) {
    this.heightSampler = heightSampler;
    this.threeCamera = new THREE.PerspectiveCamera(FOV_DEG, 16 / 10, NEAR_PLANE, FAR_PLANE);
    this.setWorldBounds(width, height, homeX, homeY);
    this.syncThreeCamera();
  }

  public getThreeCamera(): THREE.PerspectiveCamera {
    return this.threeCamera;
  }

  public setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
    if (reduced) {
      this.shakeX = 0;
      this.shakeY = 0;
      this.shakeZ = 0;
    }
  }

  public setScreenShakeEnabled(enabled: boolean): void {
    this.screenShakeEnabled = enabled;
    if (!enabled) {
      this.shakeX = 0;
      this.shakeY = 0;
      this.shakeZ = 0;
    }
  }

  public isScreenShakeEnabled(): boolean {
    return this.screenShakeEnabled && !this.reducedMotion;
  }

  public setTitleShowcaseMode(active: boolean): void {
    this.threeCamera.userData.titleShowcaseActive = active;
    if (this.titleShowcaseActive === active) return;
    this.titleShowcaseActive = active;
    if (active) {
      this.titleShowcaseTime = 0;
      this.followState = null;
      this.vx = 0;
      this.vy = 0;
      this.targetX = this.homeX;
      this.targetY = this.homeY;
      this.targetDistance = clamp(this.defaultDistance * 0.94, 21, 34);
      if (this.reducedMotion) {
        this.yaw = 0.42;
        this.targetYaw = 0.42;
      }
      this.syncThreeCamera();
    } else {
      this.targetYaw = 0;
      this.targetDistance = this.defaultDistance;
      this.targetX = this.homeX;
      this.targetY = this.homeY;
      this.animatingFocus = true;
    }
  }

  public isTitleShowcaseMode(): boolean {
    return this.titleShowcaseActive;
  }

  public getActiveLayer(): WorldLayer {
    return this.activeLayer;
  }

  public getLayerBlend(): number {
    return this.layerBlend;
  }

  public setShakeOffset(dx: number, dy: number, dz: number): void {
    if (!this.screenShakeEnabled || this.reducedMotion) {
      this.shakeX = 0;
      this.shakeY = 0;
      this.shakeZ = 0;
      return;
    }
    this.shakeX = dx;
    this.shakeY = dy;
    this.shakeZ = dz;
  }

  public getTargetWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    return out.set(this.x, this.groundY, this.y);
  }

  public setWorldBounds(width: number, height: number, homeX: number, homeY: number): void {
    this.worldWidth = Math.max(16, Math.round(width));
    this.worldHeight = Math.max(16, Math.round(height));
    this.homeX = clamp(homeX, SOFT_MARGIN_TILES, this.worldWidth - SOFT_MARGIN_TILES);
    this.homeY = clamp(homeY, SOFT_MARGIN_TILES, this.worldHeight - SOFT_MARGIN_TILES);

    this.x = this.homeX;
    this.y = this.homeY;
    this.targetX = this.homeX;
    this.targetY = this.homeY;
    this.vx = 0;
    this.vy = 0;
    this.animatingFocus = false;
    this.followState = null;
    this.groundY = this.computeDesiredGroundY(this.x, this.y);
    this.recomputeDefaultDistance();
    this.distance = this.defaultDistance;
    this.targetDistance = this.defaultDistance;
    this.syncThreeCamera();
  }

  public resize(metricsOrProfile: ViewportMetrics | ViewportProfile): void;
  public resize(cssWidth: number, cssHeight: number, isCompact?: boolean): void;
  public resize(
    widthOrMetrics: number | ViewportMetrics | ViewportProfile,
    cssHeightArg?: number,
    _isCompactArg?: boolean,
  ): void {
    let nextW = this.cssWidth;
    let nextH = this.cssHeight;
    let foldMetrics: ViewportMetrics | null = null;

    if (typeof widthOrMetrics === 'number') {
      nextW = widthOrMetrics;
      nextH = cssHeightArg ?? this.cssHeight;
    } else if ('inlineSize' in widthOrMetrics) {
      nextW = widthOrMetrics.inlineSize;
      nextH = widthOrMetrics.blockSize;
      foldMetrics = widthOrMetrics;
    } else {
      nextW = widthOrMetrics.cssWidth;
      nextH = widthOrMetrics.cssHeight;
      foldMetrics = widthOrMetrics.metrics ?? null;
    }

    this.cssWidth = Math.max(1, nextW);
    this.cssHeight = Math.max(1, nextH);

    this.threeCamera.aspect = this.cssWidth / this.cssHeight;

    if (foldMetrics) {
      this.applyFoldPostureInternal(foldMetrics);
    } else if (this.tabletopOffsetY !== 0) {
      // Keep tabletop view offset scaled cleanly until next metrics update or reset
      this.threeCamera.setViewOffset(
        this.cssWidth,
        this.cssHeight,
        0,
        this.tabletopOffsetY,
        this.cssWidth,
        this.cssHeight,
      );
    } else {
      this.threeCamera.updateProjectionMatrix();
    }

    const prevDefault = this.defaultDistance;
    this.recomputeDefaultDistance();

    if (!this.initialized) {
      this.initialized = true;
      this.distance = this.defaultDistance;
      this.targetDistance = this.defaultDistance;
    } else if (prevDefault > 0 && Math.abs(this.defaultDistance - prevDefault) > 0.01) {
      // Smooth continuous framing ratio across live aspect morphs (zero jarring zoom cliff snaps!)
      const ratio = clamp(this.targetDistance / prevDefault, 0.55, 1.85);
      this.targetDistance = clamp(this.defaultDistance * ratio, MIN_DISTANCE, MAX_DISTANCE);
      if (this.reducedMotion) {
        this.distance = this.targetDistance;
      }
    }

    this.syncThreeCamera();
  }

  /**
   * Applies foldable tabletop posture projection offset via `threeCamera.setViewOffset(...)`
   * so the focal 3D island diorama centers naturally inside the upper hinge pane!
   */
  public applyFoldPosture(metrics: ViewportMetrics): void {
    this.cssWidth = Math.max(1, metrics.inlineSize);
    this.cssHeight = Math.max(1, metrics.blockSize);
    this.threeCamera.aspect = this.cssWidth / this.cssHeight;
    this.applyFoldPostureInternal(metrics);
    this.syncThreeCamera();
  }

  private applyFoldPostureInternal(metrics: ViewportMetrics): void {
    const hinge = metrics.hingeRect;
    if (
      metrics.foldPosture === 'tabletop' &&
      hinge !== null &&
      Number.isFinite(hinge.top) &&
      hinge.top > 0
    ) {
      const upperPaneH = clamp(hinge.top, this.cssHeight * 0.25, this.cssHeight * 0.85);
      const upperCenterY = upperPaneH * 0.5;
      // Positive offsetY shifts the projected optical axis UP from cssHeight/2 to upperCenterY
      const offsetY = clamp(this.cssHeight * 0.5 - upperCenterY, 0, this.cssHeight * 0.35);
      this.tabletopOffsetY = offsetY;
      this.threeCamera.setViewOffset(
        this.cssWidth,
        this.cssHeight,
        0,
        offsetY,
        this.cssWidth,
        this.cssHeight,
      );
      return;
    }

    this.tabletopOffsetY = 0;
    this.threeCamera.clearViewOffset();
    this.threeCamera.updateProjectionMatrix();
  }

  public getDefaultDistance(): number {
    return this.defaultDistance;
  }

  private recomputeDefaultDistance(): void {
    // Pure continuous aspect-compensated framing (zero 900px / 560px tier cliffs!)
    const aspect = this.cssWidth / Math.max(1, this.cssHeight);
    const aspectComp = clamp(1.0 + Math.max(0, 1.35 - aspect) * 0.42, 1.0, 1.38);
    const wideEase = clamp(1.0 - Math.max(0, aspect - 1.85) * 0.035, 0.94, 1.0);
    this.defaultDistance = 29.0 * aspectComp * wideEase;
  }

  public orbitYawBy(deltaRad: number): void {
    if (!Number.isFinite(deltaRad)) return;
    this.titleShowcaseActive = false;
    this.targetYaw = normalizeAngle(this.targetYaw + deltaRad);
    if (this.reducedMotion) {
      this.yaw = this.targetYaw;
      this.syncThreeCamera();
    }
  }

  public resetOrbit(): void {
    this.targetYaw = 0;
    if (this.reducedMotion) {
      this.yaw = 0;
      this.syncThreeCamera();
    }
  }

  public getYaw(): number {
    return this.yaw;
  }

  public getPitch(): number {
    return this.pitchRad;
  }

  public getDistance(): number {
    return this.distance;
  }

  public transitionToLayer(layer: WorldLayer, portalPos?: { wx: number; wy: number }): void {
    const prevLayer = this.activeLayer;
    this.activeLayer = layer;
    this.targetLayerBlend = layer === 1 ? 1 : 0;

    if (portalPos) {
      const cx = clamp(portalPos.wx, SOFT_MARGIN_TILES, this.worldWidth - SOFT_MARGIN_TILES);
      const cy = clamp(portalPos.wy, SOFT_MARGIN_TILES, this.worldHeight - SOFT_MARGIN_TILES);
      this.targetX = cx;
      this.targetY = cy;
      this.vx = 0;
      this.vy = 0;
      this.animatingFocus = true;
      if (this.reducedMotion) {
        this.x = cx;
        this.y = cy;
      }
    }

    if (this.reducedMotion || prevLayer === layer) {
      this.layerBlend = this.targetLayerBlend;
      this.layerFromBlend = this.targetLayerBlend;
      this.layerAnimElapsed = LAYER_TRANSITION_DURATION;
      this.groundY = this.computeDesiredGroundY(this.x, this.y);
      this.syncThreeCamera();
      return;
    }

    this.layerFromBlend = this.layerBlend;
    this.layerAnimElapsed = 0;
  }

  public update(dtSeconds: number, followTarget?: { x: number; y: number } | null): void {
    this.threeCamera.userData.titleShowcaseActive = this.titleShowcaseActive;
    const dt = clamp(Number.isFinite(dtSeconds) ? dtSeconds : 0, 0, 0.08);
    if (dt <= 0) {
      this.syncThreeCamera();
      return;
    }

    // 1. Cutaway Surface <-> Cavern transition (0.55s cubic ease-in-out)
    if (this.layerAnimElapsed < LAYER_TRANSITION_DURATION) {
      this.layerAnimElapsed = Math.min(LAYER_TRANSITION_DURATION, this.layerAnimElapsed + dt);
      const t = this.layerAnimElapsed / LAYER_TRANSITION_DURATION;
      const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      this.layerBlend = lerp(this.layerFromBlend, this.targetLayerBlend, eased);
    } else {
      this.layerBlend = this.targetLayerBlend;
    }

    // 2. Title Showcase Orbit Mode
    if (this.titleShowcaseActive) {
      this.titleShowcaseTime += dt;
      const sway = this.reducedMotion ? 0 : Math.sin(this.titleShowcaseTime * 0.22) * 2.4;
      const swayZ = this.reducedMotion ? 0 : Math.cos(this.titleShowcaseTime * 0.17) * 1.8;
      this.targetX = clamp(this.homeX + sway, SOFT_MARGIN_TILES, this.worldWidth - SOFT_MARGIN_TILES);
      this.targetY = clamp(this.homeY + swayZ, SOFT_MARGIN_TILES, this.worldHeight - SOFT_MARGIN_TILES);

      if (!this.reducedMotion) {
        this.targetYaw = normalizeAngle(this.targetYaw + TITLE_ORBIT_SPEED_RAD * dt);
      }

      const alphaPos = 1 - Math.exp(-dt * 2.8);
      this.x += (this.targetX - this.x) * alphaPos;
      this.y += (this.targetY - this.y) * alphaPos;
      this.distance += (this.targetDistance - this.distance) * alphaPos;
      this.yaw = normalizeAngle(this.yaw + normalizeAngle(this.targetYaw - this.yaw) * (1 - Math.exp(-dt * 5.0)));

      const desiredY = this.computeDesiredGroundY(this.x, this.y);
      this.groundY += (desiredY - this.groundY) * (1 - Math.exp(-dt * 5.5));
      this.syncThreeCamera();
      return;
    }

    // 3. Smooth orbital yaw damping
    const yawDiff = normalizeAngle(this.targetYaw - this.yaw);
    if (Math.abs(yawDiff) > 0.0005) {
      this.yaw = normalizeAngle(this.yaw + yawDiff * (1 - Math.exp(-dt * 12)));
    } else {
      this.yaw = this.targetYaw;
    }

    // 4. Smooth zoom distance damping
    const distDiff = this.targetDistance - this.distance;
    if (Math.abs(distDiff) > 0.005) {
      this.distance += distDiff * (1 - Math.exp(-dt * 11));
    } else {
      this.distance = this.targetDistance;
    }

    // 5. Entity follow / Focus animation / Inertial fling
    if (this.followState && followTarget) {
      const fx = clamp(followTarget.x, SOFT_MARGIN_TILES, this.worldWidth - SOFT_MARGIN_TILES);
      const fy = clamp(followTarget.y, SOFT_MARGIN_TILES, this.worldHeight - SOFT_MARGIN_TILES);
      const alpha = 1 - Math.exp(-dt * 8.5);
      this.x += (fx - this.x) * alpha;
      this.y += (fy - this.y) * alpha;
      this.targetX = fx;
      this.targetY = fy;
    } else if (this.animatingFocus) {
      const alpha = 1 - Math.exp(-dt * 9.5);
      this.x += (this.targetX - this.x) * alpha;
      this.y += (this.targetY - this.y) * alpha;
      if (
        Math.abs(this.targetX - this.x) < 0.006 &&
        Math.abs(this.targetY - this.y) < 0.006 &&
        Math.abs(this.targetDistance - this.distance) < 0.04
      ) {
        this.x = this.targetX;
        this.y = this.targetY;
        this.distance = this.targetDistance;
        this.animatingFocus = false;
      }
    } else if (Math.abs(this.vx) > 0.02 || Math.abs(this.vy) > 0.02) {
      const nextX = clamp(this.x + this.vx * dt, SOFT_MARGIN_TILES, this.worldWidth - SOFT_MARGIN_TILES);
      const nextY = clamp(this.y + this.vy * dt, SOFT_MARGIN_TILES, this.worldHeight - SOFT_MARGIN_TILES);
      if (Math.abs(nextX - (this.x + this.vx * dt)) > 1e-4) this.vx = 0;
      if (Math.abs(nextY - (this.y + this.vy * dt)) > 1e-4) this.vy = 0;
      this.x = nextX;
      this.y = nextY;
      this.targetX = nextX;
      this.targetY = nextY;

      const decay = Math.exp(-dt * 7.5);
      this.vx *= decay;
      this.vy *= decay;
      if (Math.abs(this.vx) <= 0.02) this.vx = 0;
      if (Math.abs(this.vy) <= 0.02) this.vy = 0;
    }

    // 6. Smooth ground elevation tracking across hills, mountains, and cavern dives
    const desiredGroundY = this.computeDesiredGroundY(this.x, this.y);
    const elevAlpha = 1 - Math.exp(-dt * 7.5);
    this.groundY += (desiredGroundY - this.groundY) * elevAlpha;

    this.syncThreeCamera();
  }

  private computeDesiredGroundY(wx: number, wy: number): number {
    const surfY = Math.max(0.0, this.heightSampler.sampleSurfaceHeight(wx, wy));
    if (this.layerBlend <= 0.001) return surfY;
    const cavY = this.heightSampler.sampleCavernFloor(wx, wy);
    if (this.layerBlend >= 0.999) return cavY;
    return lerp(surfY, cavY, this.layerBlend);
  }

  private computeAutoPitchRad(dist: number): number {
    const t = clamp01((dist - MIN_DISTANCE) / (MAX_DISTANCE - MIN_DISTANCE));
    const deg = lerp(MIN_PITCH_DEG, MAX_PITCH_DEG, smoothstep(t));
    // Slightly steeper readability inside subterranean caverns so cutaway walls never block aisles
    const cavernBonusDeg = this.layerBlend * 5.0;
    return clamp(deg + cavernBonusDeg, MIN_PITCH_DEG, 58.0) * DEG2RAD;
  }

  private syncThreeCamera(): void {
    // Subtle dive arc zoom-in at midpoint of 0.55s Surface <-> Cavern transition
    const diveMid = Math.sin(this.layerBlend * Math.PI);
    const diveDistOffset = this.reducedMotion ? 0 : -diveMid * 4.2;
    const effDist = clamp(this.distance + diveDistOffset, MIN_DISTANCE * 0.85, MAX_DISTANCE);

    this.pitchRad = this.computeAutoPitchRad(effDist);

    const horiz = effDist * Math.cos(this.pitchRad);
    const vert = effDist * Math.sin(this.pitchRad);
    const sinYaw = Math.sin(this.yaw);
    const cosYaw = Math.cos(this.yaw);

    const lookX = this.x + this.shakeX;
    const lookY = this.groundY + this.shakeY;
    const lookZ = this.y + this.shakeZ;

    this.threeCamera.position.set(
      lookX + sinYaw * horiz,
      lookY + vert,
      lookZ + cosYaw * horiz,
    );
    this.threeCamera.up.set(0, 1, 0);
    this.threeCamera.lookAt(lookX, lookY, lookZ);
    this.threeCamera.updateMatrixWorld();
  }

  private getMetersPerCssPixel(): number {
    const halfVertRad = (FOV_DEG * 0.5) * DEG2RAD;
    const visibleHeightMeters = 2 * this.distance * Math.tan(halfVertRad);
    return visibleHeightMeters / Math.max(1, this.cssHeight);
  }

  public panByScreenDelta(dxPx: number, dyPx: number): void {
    this.titleShowcaseActive = false;
    this.animatingFocus = false;
    this.followState = null;
    this.vx = 0;
    this.vy = 0;

    const mpp = this.getMetersPerCssPixel();
    const sinPitch = Math.max(0.35, Math.sin(this.pitchRad));
    const rightStep = -dxPx * mpp;
    const downStep = (-dyPx * mpp) / sinPitch;

    const cosY = Math.cos(this.yaw);
    const sinY = Math.sin(this.yaw);
    const dWx = rightStep * cosY + downStep * sinY;
    const dWy = -rightStep * sinY + downStep * cosY;

    this.x = clamp(this.x + dWx, SOFT_MARGIN_TILES, this.worldWidth - SOFT_MARGIN_TILES);
    this.y = clamp(this.y + dWy, SOFT_MARGIN_TILES, this.worldHeight - SOFT_MARGIN_TILES);
    this.targetX = this.x;
    this.targetY = this.y;
    this.syncThreeCamera();
  }

  public panByWorldDelta(dxWorld: number, dyWorld: number): void {
    this.titleShowcaseActive = false;
    this.animatingFocus = false;
    this.followState = null;
    this.vx = 0;
    this.vy = 0;

    // Interpret WASD / arrow screen-aligned world deltas in camera yaw frame
    const cosY = Math.cos(this.yaw);
    const sinY = Math.sin(this.yaw);
    const rx = dxWorld * cosY + dyWorld * sinY;
    const ry = -dxWorld * sinY + dyWorld * cosY;

    this.x = clamp(this.x + rx, SOFT_MARGIN_TILES, this.worldWidth - SOFT_MARGIN_TILES);
    this.y = clamp(this.y + ry, SOFT_MARGIN_TILES, this.worldHeight - SOFT_MARGIN_TILES);
    this.targetX = this.x;
    this.targetY = this.y;
    this.syncThreeCamera();
  }

  public fling(vxPxPerSec: number, vyPxPerSec: number): void {
    this.titleShowcaseActive = false;
    this.animatingFocus = false;
    this.followState = null;

    const mpp = this.getMetersPerCssPixel();
    const sinPitch = Math.max(0.35, Math.sin(this.pitchRad));
    const rightVel = -vxPxPerSec * mpp;
    const downVel = (-vyPxPerSec * mpp) / sinPitch;

    const cosY = Math.cos(this.yaw);
    const sinY = Math.sin(this.yaw);
    const rawVx = rightVel * cosY + downVel * sinY;
    const rawVy = -rightVel * sinY + downVel * cosY;

    const speed = Math.hypot(rawVx, rawVy);
    if (speed > MAX_FLING_TILES_PER_SEC) {
      const s = MAX_FLING_TILES_PER_SEC / speed;
      this.vx = rawVx * s;
      this.vy = rawVy * s;
    } else {
      this.vx = rawVx;
      this.vy = rawVy;
    }
  }

  public zoomAtScreenPoint(factor: number, sx: number, sy: number): void {
    if (!Number.isFinite(factor) || factor <= 0) return;
    this.titleShowcaseActive = false;

    const prevDist = this.distance;
    const nextDist = clamp(prevDist / factor, MIN_DISTANCE, MAX_DISTANCE);
    if (Math.abs(nextDist - prevDist) < 1e-4) return;

    const anchorBefore = this.screenToWorld(sx, sy);

    this.animatingFocus = false;
    this.vx = 0;
    this.vy = 0;
    this.distance = nextDist;
    this.targetDistance = nextDist;
    this.syncThreeCamera();

    const anchorAfter = this.screenToWorld(sx, sy);
    const shiftX = anchorBefore.wx - anchorAfter.wx;
    const shiftY = anchorBefore.wy - anchorAfter.wy;
    // Clamp cursor-anchor shift to prevent horizon-grazing jumps
    const shiftLen = Math.hypot(shiftX, shiftY);
    const maxShift = 18;
    const scale = shiftLen > maxShift ? maxShift / shiftLen : 1;

    this.x = clamp(this.x + shiftX * scale, SOFT_MARGIN_TILES, this.worldWidth - SOFT_MARGIN_TILES);
    this.y = clamp(this.y + shiftY * scale, SOFT_MARGIN_TILES, this.worldHeight - SOFT_MARGIN_TILES);
    this.targetX = this.x;
    this.targetY = this.y;
    this.syncThreeCamera();
  }

  public zoomStep(sign: 1 | -1): void {
    this.titleShowcaseActive = false;
    const base = this.animatingFocus ? this.targetDistance : this.distance;
    const nextDist = clamp(sign > 0 ? base * 0.8 : base * 1.25, MIN_DISTANCE, MAX_DISTANCE);
    this.targetDistance = nextDist;
    this.targetX = this.animatingFocus ? this.targetX : this.x;
    this.targetY = this.animatingFocus ? this.targetY : this.y;
    this.animatingFocus = true;
    if (this.reducedMotion) {
      this.distance = nextDist;
      this.syncThreeCamera();
    }
  }

  public focusOn(wx: number, wy: number, distance?: number): void {
    this.titleShowcaseActive = false;
    this.targetX = clamp(wx, SOFT_MARGIN_TILES, this.worldWidth - SOFT_MARGIN_TILES);
    this.targetY = clamp(wy, SOFT_MARGIN_TILES, this.worldHeight - SOFT_MARGIN_TILES);
    if (distance !== undefined) {
      this.targetDistance = clamp(distance, MIN_DISTANCE, MAX_DISTANCE);
    }
    this.vx = 0;
    this.vy = 0;
    this.animatingFocus = true;
    if (this.reducedMotion) {
      this.x = this.targetX;
      this.y = this.targetY;
      this.distance = this.targetDistance;
      this.animatingFocus = false;
      this.groundY = this.computeDesiredGroundY(this.x, this.y);
      this.syncThreeCamera();
    }
  }

  public setCenterImmediate(wx: number, wy: number): void {
    this.titleShowcaseActive = false;
    this.animatingFocus = false;
    this.followState = null;
    this.vx = 0;
    this.vy = 0;
    this.x = clamp(wx, SOFT_MARGIN_TILES, this.worldWidth - SOFT_MARGIN_TILES);
    this.y = clamp(wy, SOFT_MARGIN_TILES, this.worldHeight - SOFT_MARGIN_TILES);
    this.targetX = this.x;
    this.targetY = this.y;
    this.groundY = this.computeDesiredGroundY(this.x, this.y);
    this.syncThreeCamera();
  }

  public resetToHome(): void {
    this.followState = null;
    this.resetOrbit();
    this.focusOn(this.homeX, this.homeY, this.defaultDistance);
  }

  public follow(entityId: EntityId | null, kind: 'villager' | 'pet' | null): void {
    if (entityId === null || entityId <= 0 || kind === null) {
      this.followState = null;
      return;
    }
    this.titleShowcaseActive = false;
    this.followState = { entityId, kind };
    this.vx = 0;
    this.vy = 0;
  }

  public getFollowTarget(): { entityId: EntityId; kind: 'villager' | 'pet' } | null {
    return this.followState ? { ...this.followState } : null;
  }

  /**
   * O(1) Analytical Heightfield Ray-Marching Picker (zero BVH overhead, zero allocations).
   */
  private pickWorldPointInto(
    sx: number,
    sy: number,
    layer: WorldLayer,
    out: { wx: number; wy: number },
  ): void {
    const ndcX = (sx / Math.max(1, this.cssWidth)) * 2 - 1;
    const ndcY = 1 - (sy / Math.max(1, this.cssHeight)) * 2;

    this.rayOrigin.copy(this.threeCamera.position);
    this.unprojVec.set(ndcX, ndcY, 0.5).unproject(this.threeCamera);
    this.rayDir.copy(this.unprojVec).sub(this.rayOrigin).normalize();

    const dy = this.rayDir.y;
    const fallbackPlaneY = layer === 1 ? -6.0 : Math.max(0, this.heightSampler.getTideHeight());

    if (dy >= -1e-4) {
      out.wx = this.x;
      out.wy = this.y;
      return;
    }

    if (!this.heightSampler.isBound()) {
      const tPlane = (this.groundY - this.rayOrigin.y) / dy;
      out.wx = this.rayOrigin.x + this.rayDir.x * tPlane;
      out.wy = this.rayOrigin.z + this.rayDir.z * tPlane;
      return;
    }

    const yMax = layer === 1 ? -2.0 : 17.5;
    const yMin = layer === 1 ? -9.5 : -3.5;
    const tEnter = Math.max(NEAR_PLANE, (yMax - this.rayOrigin.y) / dy);
    const tExit = Math.min(FAR_PLANE, (yMin - this.rayOrigin.y) / dy);

    if (tExit <= tEnter) {
      const tPlane = (fallbackPlaneY - this.rayOrigin.y) / dy;
      out.wx = this.rayOrigin.x + this.rayDir.x * tPlane;
      out.wy = this.rayOrigin.z + this.rayDir.z * tPlane;
      return;
    }

    const tideY = this.heightSampler.getTideHeight();
    const steps = 28;
    const stepT = (tExit - tEnter) / steps;
    let prevT = tEnter;

    for (let i = 0; i <= steps; i++) {
      const t = tEnter + i * stepT;
      const rx = this.rayOrigin.x + this.rayDir.x * t;
      const ry = this.rayOrigin.y + this.rayDir.y * t;
      const rz = this.rayOrigin.z + this.rayDir.z * t;

      const h =
        layer === 1
          ? this.heightSampler.sampleCavernFloor(rx, rz)
          : Math.max(tideY, this.heightSampler.sampleSurfaceHeight(rx, rz));

      if (ry <= h) {
        // 5-iteration binary refinement for sub-centimeter terrain intersection accuracy
        let lo = prevT;
        let hi = t;
        for (let b = 0; b < 5; b++) {
          const mid = (lo + hi) * 0.5;
          const mx = this.rayOrigin.x + this.rayDir.x * mid;
          const my = this.rayOrigin.y + this.rayDir.y * mid;
          const mz = this.rayOrigin.z + this.rayDir.z * mid;
          const mh =
            layer === 1
              ? this.heightSampler.sampleCavernFloor(mx, mz)
              : Math.max(tideY, this.heightSampler.sampleSurfaceHeight(mx, mz));
          if (my <= mh) hi = mid;
          else lo = mid;
        }
        const hitT = (lo + hi) * 0.5;
        out.wx = this.rayOrigin.x + this.rayDir.x * hitT;
        out.wy = this.rayOrigin.z + this.rayDir.z * hitT;
        return;
      }
      prevT = t;
    }

    const tFallback = (fallbackPlaneY - this.rayOrigin.y) / dy;
    out.wx = this.rayOrigin.x + this.rayDir.x * tFallback;
    out.wy = this.rayOrigin.z + this.rayDir.z * tFallback;
  }

  public screenToWorld(sx: number, sy: number): { wx: number; wy: number } {
    const out = { wx: this.x, wy: this.y };
    this.pickWorldPointInto(sx, sy, this.activeLayer, out);
    return out;
  }

  public pickWorldTile(
    sx: number,
    sy: number,
    layer?: WorldLayer,
  ): { wx: number; wy: number; tx: number; ty: number } | null {
    const useLayer = layer ?? this.activeLayer;
    const hit = { wx: 0, wy: 0 };
    this.pickWorldPointInto(sx, sy, useLayer, hit);
    const tx = Math.floor(hit.wx);
    const ty = Math.floor(hit.wy);
    if (tx < 0 || ty < 0 || tx >= this.worldWidth || ty >= this.worldHeight) {
      return null;
    }
    return { wx: hit.wx, wy: hit.wy, tx, ty };
  }

  public projectWorldToScreen(
    wx: number,
    wy: number,
    wz: number,
    out: ProjectedScreenPoint,
  ): void {
    // Shared 3D convention: headless (wx, wy) -> Three.js (+X, +Z); wz (elevation/altitude) -> +Y
    this.projVec.set(wx, wz, wy).project(this.threeCamera);
    const sx = (this.projVec.x * 0.5 + 0.5) * this.cssWidth;
    const sy = (-this.projVec.y * 0.5 + 0.5) * this.cssHeight;
    const inFront = this.projVec.z >= -1 && this.projVec.z <= 1;
    out.sx = sx;
    out.sy = sy;
    out.visible =
      inFront &&
      sx >= -64 &&
      sx <= this.cssWidth + 64 &&
      sy >= -64 &&
      sy <= this.cssHeight + 64;
  }

  public worldToScreen(wx: number, wy: number): { sx: number; sy: number } {
    const wz = this.heightSampler.isBound()
      ? this.heightSampler.sampleHeight(wx, wy, this.activeLayer)
      : this.groundY;
    const tmp: ProjectedScreenPoint = { sx: 0, sy: 0, visible: false };
    this.projectWorldToScreen(wx, wy, wz, tmp);
    return { sx: tmp.sx, sy: tmp.sy };
  }

  public getViewport(): CameraViewport {
    // Compute ground-plane projection of the 4 screen corners for accurate Minimap viewport framing
    let minWx = Infinity;
    let maxWx = -Infinity;
    let minWy = Infinity;
    let maxWy = -Infinity;

    const corners: readonly [number, number][] = [
      [0, 0],
      [this.cssWidth, 0],
      [this.cssWidth, this.cssHeight],
      [0, this.cssHeight],
    ];
    for (let i = 0; i < 4; i++) {
      this.pickWorldPointInto(corners[i][0], corners[i][1], this.activeLayer, this.cornerScratch);
      if (this.cornerScratch.wx < minWx) minWx = this.cornerScratch.wx;
      if (this.cornerScratch.wx > maxWx) maxWx = this.cornerScratch.wx;
      if (this.cornerScratch.wy < minWy) minWy = this.cornerScratch.wy;
      if (this.cornerScratch.wy > maxWy) maxWy = this.cornerScratch.wy;
    }

    const eqZoom = 1 / Math.max(1e-4, this.getMetersPerCssPixel());
    const minCol = clamp(Math.floor(minWx), 0, this.worldWidth - 1);
    const maxCol = clamp(Math.ceil(maxWx), 0, this.worldWidth - 1);
    const minRow = clamp(Math.floor(minWy), 0, this.worldHeight - 1);
    const maxRow = clamp(Math.ceil(maxWy), 0, this.worldHeight - 1);

    return {
      x: this.x,
      y: this.y,
      zoom: eqZoom,
      cssWidth: this.cssWidth,
      cssHeight: this.cssHeight,
      minCol,
      maxCol,
      minRow,
      maxRow,
    };
  }

  public getHalfVisibleCols(): number {
    const mpp = this.getMetersPerCssPixel();
    return Math.max(4, (this.cssWidth * 0.5) * mpp);
  }
}
