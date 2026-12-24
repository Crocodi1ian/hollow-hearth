import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CAVERN_OCCLUSION_HZ,
  CAVERN_REVERB_WET,
  computeThunderDelaySeconds,
  SoundEngine,
  SURFACE_OCCLUSION_HZ,
  SURFACE_REVERB_WET,
} from '../src/audio/index.ts';
import { DEFAULT_CONTENT } from '../src/content/index.ts';
import { SimulationEventBus, type SimEvent } from '../src/core/events.ts';
import { PET_IDS } from '../src/core/types.ts';
import type {
  AudioPrefs,
  IPlatformAdapter,
  MinimapMode,
  ProjectedScreenPoint,
  RenderOverlayState,
  UserPrefs,
  ViewportProfile,
} from '../src/platform/types.ts';
import {
  DioramaCamera3D,
  evaluateBuildGhostFootprint,
  GameRenderer3D,
  MinimapRenderer,
  TerrainHeightSamplerImpl,
  WorldFieldTexture,
} from '../src/render/index.ts';
import {
  buildWorldSnapshot,
  createInitialSimState,
  type WorldSnapshot,
} from '../src/sim/index.ts';
import { TerrainId, TILE_FLAG_PATH, TILE_FLAG_PATH_TIER2 } from '../src/world/types.ts';
import { createProceduralWorld } from '../src/world/worldState.ts';

const RENDER_SOURCES = import.meta.glob<string>('../src/render/**/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
});

function createMock2DContext(capturedPixels?: { lastData: Uint8ClampedArray | null }): CanvasRenderingContext2D {
  const noop = () => {};
  const ctx = {
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineCap: 'butt',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'high',
    font: '12px sans-serif',
    textAlign: 'left',
    save: noop,
    restore: noop,
    translate: noop,
    rotate: noop,
    scale: noop,
    setTransform: noop,
    clearRect: noop,
    fillRect: noop,
    strokeRect: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    quadraticCurveTo: noop,
    arc: noop,
    ellipse: noop,
    fill: noop,
    stroke: noop,
    setLineDash: noop,
    fillText: noop,
    drawImage: noop,
    putImageData: (img: ImageData) => {
      if (capturedPixels) capturedPixels.lastData = new Uint8ClampedArray(img.data);
    },
    createPattern: () => ({} as CanvasPattern),
    createRadialGradient: () => ({ addColorStop: noop }),
    createImageData: (w: number, h: number) => ({
      width: w,
      height: h,
      data: new Uint8ClampedArray(w * h * 4),
    }),
  };
  return ctx as unknown as CanvasRenderingContext2D;
}

function createMockCanvas(width = 1280, height = 800): HTMLCanvasElement {
  const ctx = createMock2DContext();
  const canvas = {
    width,
    height,
    getContext: (type: string) => (type === '2d' ? ctx : null),
    addEventListener: () => {},
    removeEventListener: () => {},
    getBoundingClientRect: () => ({
      left: 0,
      top: 0,
      width,
      height,
      right: width,
      bottom: height,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }),
  };
  return canvas as unknown as HTMLCanvasElement;
}

function createRev4Snapshot(size: 64 | 80 | 96 | 128 = 80, seed = 'RENDER-V4-TEST') {
  const world = createProceduralWorld(
    { seed, width: size, height: size, generatorVersion: 4 },
    DEFAULT_CONTENT,
  );
  const state = createInitialSimState(world, DEFAULT_CONTENT, {
    seed,
    mapSize: size,
    difficulty: 'standard_hearth',
    peacefulMode: false,
    startPreset: 'quick_hamlet',
  });
  const snapshot = buildWorldSnapshot(state, DEFAULT_CONTENT);
  return { world, state, snapshot };
}

describe('Rev 4.0 Stylized 3D DioramaCamera3D & TerrainHeightSamplerImpl', () => {
  it('supports 64/80/96/128 bounds, telephoto zoom/pitch coupling, yaw orbit, Title Showcase Orbit, cutaway 0.55s dive, fling, follow, and O(1) ray-march picking', () => {
    const { snapshot } = createRev4Snapshot(80, 'CAM-3D-TEST');
    const sampler = new TerrainHeightSamplerImpl();
    sampler.bind(snapshot.grid, snapshot.cavern);
    sampler.setTideHeight(snapshot.weather.tideHeight);

    const cam = new DioramaCamera3D(sampler, 80, 80, snapshot.cabinCenterX, snapshot.cabinCenterY);
    cam.resize(1280, 800, false);

    // Telephoto diorama FOV = 30 deg
    expect(cam.getThreeCamera().fov).toBe(30);

    // Zoom distance bounds (12m..58m) & auto-coupled pitch (28°..54°)
    cam.zoomAtScreenPoint(0.01, 640, 400); // Zoom all the way out
    const farDist = cam.getDistance();
    const farPitch = cam.getPitch();
    expect(farDist).toBeCloseTo(58, 2);

    cam.zoomAtScreenPoint(100, 640, 400); // Zoom all the way in
    const nearDist = cam.getDistance();
    const nearPitch = cam.getPitch();
    expect(nearDist).toBeCloseTo(12, 2);
    expect(farPitch).toBeGreaterThan(nearPitch);

    // World bounds scale cleanly across 64 / 80 / 96 / 128
    for (const size of [64, 80, 96, 128] as const) {
      cam.setWorldBounds(size, size, size / 2, size / 2);
      const vp = cam.getViewport();
      expect(vp.minCol).toBeGreaterThanOrEqual(0);
      expect(vp.maxCol).toBeLessThan(size);
      expect(vp.minRow).toBeGreaterThanOrEqual(0);
      expect(vp.maxRow).toBeLessThan(size);
    }

    // Analytical O(1) heightfield ray-marching pickWorldTile <-> projectWorldToScreen round-trip
    cam.setWorldBounds(80, 80, snapshot.cabinCenterX, snapshot.cabinCenterY);
    cam.setCenterImmediate(snapshot.cabinCenterX, snapshot.cabinCenterY);
    const picked = cam.pickWorldTile(640, 400, 0);
    expect(picked).not.toBeNull();
    expect(picked!.wx).toBeCloseTo(snapshot.cabinCenterX, 1);
    expect(picked!.wy).toBeCloseTo(snapshot.cabinCenterY, 1);

    const groundWz = sampler.sampleSurfaceHeight(picked!.wx, picked!.wy);
    const projOut: ProjectedScreenPoint = { sx: 0, sy: 0, visible: false };
    cam.projectWorldToScreen(picked!.wx, picked!.wy, groundWz, projOut);
    expect(projOut.visible).toBe(true);
    expect(projOut.sx).toBeCloseTo(640, 0);
    expect(projOut.sy).toBeCloseTo(400, 0);

    // Smooth yaw orbit + resetOrbit
    cam.orbitYawBy(Math.PI / 4);
    for (let i = 0; i < 60; i++) cam.update(1 / 60);
    expect(cam.getYaw()).toBeCloseTo(Math.PI / 4, 2);
    cam.resetOrbit();
    for (let i = 0; i < 60; i++) cam.update(1 / 60);
    expect(cam.getYaw()).toBeCloseTo(0, 2);

    // Live Title Showcase Orbit mode rotates camera automatically
    cam.setTitleShowcaseMode(true);
    expect(cam.isTitleShowcaseMode()).toBe(true);
    const yawBefore = cam.getYaw();
    for (let i = 0; i < 30; i++) cam.update(1 / 60);
    expect(cam.getYaw()).not.toBeCloseTo(yawBefore, 3);
    cam.setTitleShowcaseMode(false);
    expect(cam.isTitleShowcaseMode()).toBe(false);

    // Damped focusOn
    cam.focusOn(52, 54);
    for (let i = 0; i < 90; i++) cam.update(1 / 60);
    expect(cam.getViewport().x).toBeCloseTo(52, 1);
    expect(cam.getViewport().y).toBeCloseTo(54, 1);

    // Inertial fling drifts smoothly within bounds
    const preFlingX = cam.getViewport().x;
    cam.fling(-600, 0);
    for (let i = 0; i < 40; i++) cam.update(1 / 60);
    expect(cam.getViewport().x).toBeGreaterThan(preFlingX);

    // Entity follow cancelled by manual pan
    cam.follow(42, 'villager');
    expect(cam.getFollowTarget()).toEqual({ entityId: 42, kind: 'villager' });
    for (let i = 0; i < 80; i++) cam.update(1 / 60, { x: 35, y: 37 });
    expect(cam.getViewport().x).toBeCloseTo(35, 1);
    expect(cam.getViewport().y).toBeCloseTo(37, 1);
    cam.panByScreenDelta(20, 0);
    expect(cam.getFollowTarget()).toBeNull();

    // 0.55s cubic cutaway Surface <-> Cavern camera dive (and instant jump under reducedMotion)
    const portal = snapshot.portals[0];
    cam.setReducedMotion(false);
    cam.transitionToLayer(1, { wx: portal.cavernTx + 0.5, wy: portal.cavernTy + 0.5 });
    expect(cam.getActiveLayer()).toBe(1);
    for (let i = 0; i < 16; i++) cam.update(1 / 60);
    expect(cam.getLayerBlend()).toBeGreaterThan(0.2);
    expect(cam.getLayerBlend()).toBeLessThan(0.85);
    for (let i = 0; i < 30; i++) cam.update(1 / 60);
    expect(cam.getLayerBlend()).toBe(1);

    cam.setReducedMotion(true);
    cam.transitionToLayer(0, { wx: portal.surfaceTx + 0.5, wy: portal.surfaceTy + 0.5 });
    expect(cam.getActiveLayer()).toBe(0);
    expect(cam.getLayerBlend()).toBe(0);
  });
});

describe('Rev 4.0 WorldFieldTexture Dirty-Gated Field & 200+ Lightmap DataTextures', () => {
  it('encodes wetness/miasma/seaFog/ward into 128x128 RGBA8 fieldTex with version gating and splats Surface & Cavern lights into lightmapTex', () => {
    const { state, snapshot } = createRev4Snapshot(80, 'FIELD-TEX-TEST');
    const fieldTex = new WorldFieldTexture();

    expect(fieldTex.fieldTex.image.width).toBe(128);
    expect(fieldTex.fieldTex.image.height).toBe(128);
    expect(fieldTex.lightmapTex.image.width).toBe(128);
    expect(fieldTex.lightmapTex.image.height).toBe(128);

    // First sync populates both fieldTex and Surface (layer 0) lightmapTex
    fieldTex.sync(snapshot, 0, 1.0, 0.2, false);
    const fieldBytes = fieldTex.fieldTex.image.data as Uint8Array;
    const lightBytes = fieldTex.lightmapTex.image.data as Uint8Array;

    // Verify RGBA channels carry live values (ocean wetness R=255, outer miasma G>0, cabin lightmap >0)
    expect(fieldBytes[0]).toBeGreaterThan(200); // Corner ocean tile is wet (R)
    let nonZeroSurfaceLightPixels = 0;
    for (let i = 0; i < lightBytes.length; i += 4) {
      if (lightBytes[i] > 0 || lightBytes[i + 1] > 0 || lightBytes[i + 2] > 0) {
        nonZeroSurfaceLightPixels++;
      }
    }
    expect(nonZeroSurfaceLightPixels).toBeGreaterThan(50);

    // Dirty-gating: unchanged versions & wetness bucket do NOT re-upload fieldTex
    const prevVersion = fieldTex.fieldTex.version;
    fieldTex.sync(snapshot, 0, 1.016, 0.016, false);
    expect(fieldTex.fieldTex.version).toBe(prevVersion);

    // Bumping seaFogVersion triggers fieldTex re-upload with new Sea-Fog B channel
    state.world.grid.seaFogCurr.fill(0.8);
    state.world.grid.seaFogVersion += 1;
    const updatedSnap = buildWorldSnapshot(state, DEFAULT_CONTENT);
    fieldTex.sync(updatedSnap, 0, 1.032, 0.016, false);
    expect(fieldTex.fieldTex.version).toBeGreaterThan(prevVersion);
    expect(fieldBytes[2]).toBeGreaterThan(180); // Sea-Fog channel B

    // Switching to Cavern Layer (1) immediately rebuilds lightmapTex from cavern.lightField + layer-1 crystals/portals
    const prevLightVer = fieldTex.lightmapTex.version;
    fieldTex.sync(updatedSnap, 1, 1.048, 0.016, false);
    expect(fieldTex.lightmapTex.version).toBeGreaterThan(prevLightVer);
    let nonZeroCavernLightPixels = 0;
    for (let i = 0; i < lightBytes.length; i += 4) {
      if (lightBytes[i] > 0 || lightBytes[i + 1] > 0 || lightBytes[i + 2] > 0) {
        nonZeroCavernLightPixels++;
      }
    }
    expect(nonZeroCavernLightPixels).toBeGreaterThan(20);

    expect(() => fieldTex.dispose()).not.toThrow();
  });
});

describe('Rev 4.0 Build-Ghost Zero-Pathfinding Invariant, GameRenderer3D & 5-Mode MinimapRenderer', () => {
  const originalOffscreenCanvas = (globalThis as Record<string, unknown>).OffscreenCanvas;

  afterEach(() => {
    if (originalOffscreenCanvas === undefined) {
      delete (globalThis as Record<string, unknown>).OffscreenCanvas;
    } else {
      (globalThis as Record<string, unknown>).OffscreenCanvas = originalOffscreenCanvas;
    }
    vi.restoreAllMocks();
  });

  it('enforces ZERO pathfinding/flowField/Math.random in src/render/* and validates Surface & Cavern footprints in O(1)', () => {
    const sourceEntries = Object.entries(RENDER_SOURCES);
    expect(sourceEntries.length).toBeGreaterThan(15);
    for (const [path, src] of sourceEntries) {
      expect(src, `${path} must not import flowField or pathfinding`).not.toMatch(
        /from\s+['"][^'"]*(flowField|pathfinding)/,
      );
      expect(src, `${path} must not call rebuildFlowField`).not.toMatch(/\brebuildFlowField\b/);
      expect(src, `${path} must not call Math.random`).not.toMatch(/\bMath\.random\b/);
    }

    const { world, snapshot } = createRev4Snapshot(64, 'GHOST-V4-TEST');
    const spyRebuild = vi.spyOn(world, 'rebuildFlowField');
    const spyRequestPath = vi.spyOn(world, 'requestPath');
    const grid = snapshot.grid;
    const cavern = snapshot.cavern;

    // 1. Deep ocean tile rejected on Layer 0
    const oceanRes = evaluateBuildGhostFootprint(snapshot, DEFAULT_CONTENT, 'candle_turret', 1, 1, 0);
    expect(oceanRes.valid).toBe(false);
    expect(oceanRes.reason).toBe('invalid_terrain');

    // 2. Find an open reclaimed flat buildable tile near cabin -> valid for candle_turret & cobble_path
    let openTile: { tx: number; ty: number } | null = null;
    const cx = Math.floor(snapshot.cabinCenterX);
    const cy = Math.floor(snapshot.cabinCenterY);
    for (let dy = -8; dy <= 8 && !openTile; dy++) {
      for (let dx = -8; dx <= 8 && !openTile; dx++) {
        const tx = cx + dx;
        const ty = cy + dy;
        const idx = ty * grid.width + tx;
        if (
          grid.terrainId[idx] >= TerrainId.SHOALS_BEACH &&
          grid.terrainId[idx] !== TerrainId.CLIFF_ROCK &&
          grid.terrainId[idx] !== TerrainId.FRESHWATER_STREAM &&
          grid.terrainId[idx] !== TerrainId.FRESHWATER_POND &&
          grid.waterDepth[idx] <= 0.05 &&
          grid.slope[idx] <= 0.44 &&
          grid.islandMiasma[idx] < 0.35 &&
          grid.buildingAt[idx] === 0 &&
          grid.obstacleAt[idx] === 0 &&
          grid.shrineAt[idx] === 0 &&
          grid.cropAt[idx] === 0 &&
          grid.cavePortalAt[idx] === 0 &&
          (grid.tileFlags[idx] & (TILE_FLAG_PATH | TILE_FLAG_PATH_TIER2)) === 0
        ) {
          openTile = { tx, ty };
        }
      }
    }
    expect(openTile).not.toBeNull();
    const okTurret = evaluateBuildGhostFootprint(
      snapshot,
      DEFAULT_CONTENT,
      'candle_turret',
      openTile!.tx,
      openTile!.ty,
      0,
    );
    expect(okTurret.valid).toBe(true);
    expect(okTurret.combatRange).toBeGreaterThan(0);

    // 3. cobble_path rejects planted starter crop tile ('occupied')
    const starterCrop = Array.from(snapshot.crops.values())[0];
    expect(starterCrop).toBeDefined();
    const pathOnCrop = evaluateBuildGhostFootprint(
      snapshot,
      DEFAULT_CONTENT,
      'cobble_path',
      starterCrop.tx,
      starterCrop.ty,
      0,
    );
    expect(pathOnCrop.valid).toBe(false);
    expect(pathOnCrop.reason).toBe('occupied');

    // 4. Hearth Beacon daisy-chains into Miasma within 3.5 tiles of reclaimed edge; Candle Turret rejected ('in_fog')
    let edgeFogTile: { tx: number; ty: number } | null = null;
    for (let ty = 6; ty < grid.height - 6 && !edgeFogTile; ty++) {
      for (let tx = 6; tx < grid.width - 6 && !edgeFogTile; tx++) {
        const idx = ty * grid.width + tx;
        if (
          grid.islandMiasma[idx] >= 0.35 &&
          grid.terrainId[idx] >= TerrainId.SHOALS_BEACH &&
          grid.terrainId[idx] !== TerrainId.CLIFF_ROCK &&
          grid.terrainId[idx] !== TerrainId.FRESHWATER_STREAM &&
          grid.terrainId[idx] !== TerrainId.FRESHWATER_POND &&
          grid.waterDepth[idx] <= 0.05 &&
          grid.slope[idx] <= 0.44 &&
          grid.buildingAt[idx] === 0 &&
          grid.obstacleAt[idx] === 0 &&
          grid.shrineAt[idx] === 0 &&
          grid.cropAt[idx] === 0 &&
          grid.cavePortalAt[idx] === 0
        ) {
          // Check neighbor 1 tile away is reclaimed
          const nearReclaimed =
            grid.islandMiasma[idx - 1] < 0.35 ||
            grid.islandMiasma[idx + 1] < 0.35 ||
            grid.islandMiasma[idx - grid.width] < 0.35 ||
            grid.islandMiasma[idx + grid.width] < 0.35;
          if (nearReclaimed) edgeFogTile = { tx, ty };
        }
      }
    }
    expect(edgeFogTile).not.toBeNull();
    const beaconDaisy = evaluateBuildGhostFootprint(
      snapshot,
      DEFAULT_CONTENT,
      'hearth_beacon',
      edgeFogTile!.tx,
      edgeFogTile!.ty,
      0,
    );
    const turretFog = evaluateBuildGhostFootprint(
      snapshot,
      DEFAULT_CONTENT,
      'candle_turret',
      edgeFogTile!.tx,
      edgeFogTile!.ty,
      0,
    );
    expect(beaconDaisy.valid).toBe(true);
    expect(beaconDaisy.fogRadius).toBeGreaterThan(0);
    expect(turretFog.valid).toBe(false);
    expect(turretFog.reason).toBe('in_fog');

    // 5. Timber Bridge enforces requires_water on Layer 0
    const bridgeOnLand = evaluateBuildGhostFootprint(
      snapshot,
      DEFAULT_CONTENT,
      'timber_bridge',
      openTile!.tx,
      openTile!.ty,
      0,
    );
    expect(bridgeOnLand.valid).toBe(false);
    expect(bridgeOnLand.reason).toBe('requires_water');

    // 6. Layer-1 Cavern validation: cavern_lantern rejected on Layer 0 ('wrong_layer'), accepted on carved Layer-1 floor
    expect(
      evaluateBuildGhostFootprint(snapshot, DEFAULT_CONTENT, 'cavern_lantern', openTile!.tx, openTile!.ty, 0)
        .reason,
    ).toBe('wrong_layer');

    let openCavernTile: { tx: number; ty: number } | null = null;
    let solidCavernTile: { tx: number; ty: number } | null = null;
    for (let ty = 4; ty < cavern.height - 4; ty++) {
      for (let tx = 4; tx < cavern.width - 4; tx++) {
        const idx = ty * cavern.width + tx;
        if (
          !openCavernTile &&
          cavern.solid[idx] === 0 &&
          cavern.waterDepth[idx] < 0.25 &&
          cavern.buildingAt[idx] === 0 &&
          cavern.obstacleAt[idx] === 0 &&
          cavern.shrineAt[idx] === 0 &&
          cavern.cropAt[idx] === 0 &&
          cavern.portalAt[idx] === 0
        ) {
          openCavernTile = { tx, ty };
        } else if (!solidCavernTile && cavern.solid[idx] !== 0) {
          solidCavernTile = { tx, ty };
        }
      }
    }
    expect(openCavernTile).not.toBeNull();
    expect(solidCavernTile).not.toBeNull();

    expect(
      evaluateBuildGhostFootprint(
        snapshot,
        DEFAULT_CONTENT,
        'cavern_lantern',
        openCavernTile!.tx,
        openCavernTile!.ty,
        1,
      ).valid,
    ).toBe(true);
    expect(
      evaluateBuildGhostFootprint(
        snapshot,
        DEFAULT_CONTENT,
        'cavern_lantern',
        solidCavernTile!.tx,
        solidCavernTile!.ty,
        1,
      ).reason,
    ).toBe('invalid_terrain');
    expect(
      evaluateBuildGhostFootprint(
        snapshot,
        DEFAULT_CONTENT,
        'candle_turret',
        openCavernTile!.tx,
        openCavernTile!.ty,
        1,
      ).reason,
    ).toBe('wrong_layer');

    expect(spyRebuild).not.toHaveBeenCalled();
    expect(spyRequestPath).not.toHaveBeenCalled();
  });

  it('runs GameRenderer3D headless lifecycle, backing buffer caps, edge indicator hit-test, and 5-mode topographic MinimapRenderer', () => {
    const canvas = createMockCanvas(1280, 800);
    const renderer = new GameRenderer3D(canvas, DEFAULT_CONTENT);
    const { snapshot } = createRev4Snapshot(80, 'RENDERER-3D-TEST');

    // Oversized 6000x4000 request gets clamped under <= 5120px edge & <= 8.5M desktop pixels
    const oversizedProfile: ViewportProfile = {
      cssWidth: 3840,
      cssHeight: 2160,
      dpr: 2,
      effectiveDpr: 2,
      canvasWidth: 6000,
      canvasHeight: 4000,
      layoutTier: 'tv-4k-10ft',
      isCompact: false,
      isCompactLandscape: false,
      uiScale: 1.6,
      hudSafeWidth: 3400,
      safeArea: { top: 0, right: 0, bottom: 0, left: 0 },
      isCoarsePointer: false,
      isTouchActive: false,
    };
    renderer.resize(oversizedProfile, 'desktop-rich', 'high');
    expect(Math.max(canvas.width, canvas.height)).toBeLessThanOrEqual(5120);
    expect(canvas.width * canvas.height).toBeLessThanOrEqual(8_500_000);

    renderer.setWorldBounds(80, 80, snapshot.cabinCenterX, snapshot.cabinCenterY);
    renderer.getCamera().setCenterImmediate(snapshot.cabinCenterX, snapshot.cabinCenterY);

    // Inject an off-screen Brine Herald boss due East to verify 3D edge indicator hit-test
    const offscreenEnemies = new Map(snapshot.enemies);
    offscreenEnemies.set(9999, {
      id: 9999,
      defId: 'brine_herald',
      layer: 0,
      x: 75,
      y: snapshot.cabinCenterY,
      prevX: 75,
      prevY: snapshot.cabinCenterY,
      facingX: -1,
      facingY: 0,
      hp: 540,
      maxHp: 540,
      speed: 0.68,
      damage: 34,
      flying: false,
      stealthed: false,
      shroudRadius: 5,
      attackCooldown: 0,
      slowTimer: 0,
      slowFactor: 0,
      stunTimer: 0,
      summonTimer: 0,
      hitFlash: 0,
    });
    const snapWithBoss: WorldSnapshot = { ...snapshot, phase: 'night', enemies: offscreenEnemies };

    const overlay: RenderOverlayState = {
      mode: 'build',
      selectedBuildId: 'hearth_beacon',
      selectedSeedId: 'cinder_pumpkin',
      hoveredTile: { tx: 42, ty: 42 },
      selectedTile: { tx: 40, ty: 40 },
      selectedEntityId: null,
      showWaveForecast: true,
      qualityTier: 'desktop-rich',
      renderQuality: 'high',
      activeLayer: 0,
      reducedMotion: false,
    };

    renderer.consumeEvents([
      {
        seq: 1,
        type: 'weather:lightning',
        payload: { wx: 45, wz: 35, distanceFactor: 0.5, intensity: 0.9 },
      },
    ]);
    renderer.render(snapWithBoss, 0.5, overlay, 1 / 60);

    // Project boss position to determine exact HUD-clamped edge indicator location
    const proj: ProjectedScreenPoint = { sx: 0, sy: 0, visible: false };
    const bossElev = Math.max(
      snapshot.weather.tideHeight,
      snapshot.grid.elevation[Math.floor(snapshot.cabinCenterY) * 80 + 75],
    );
    renderer.projectWorldToScreen(75, snapshot.cabinCenterY, bossElev + 1.0, proj);
    const cx = 3840 * 0.5;
    const cy = 2160 * 0.5;
    const dx = proj.sx - cx;
    const dy = proj.sy - cy;
    const halfW = cx - 48;
    const halfH = Math.min(cy - 104, 2160 - 112 - cy);
    const t = Math.min(halfW / Math.abs(dx), Math.abs(dy) > 0.001 ? halfH / Math.abs(dy) : Infinity);
    const expectedX = Math.max(48, Math.min(3840 - 48, cx + dx * t));
    const expectedY = Math.max(104, Math.min(2160 - 112, cy + dy * t));

    const hit = renderer.hitTestEdgeIndicator(expectedX, expectedY);
    expect(hit).not.toBeNull();
    expect(hit?.wx).toBe(75);
    expect(hit?.wy).toBe(snapshot.cabinCenterY);
    expect(renderer.hitTestEdgeIndicator(200, 200)).toBeNull();

    const stats = renderer.getPerfStats();
    expect(stats.fps).toBeGreaterThan(0);
    expect(stats.quality).toBe('high');

    // MinimapRenderer: all 5 Rev 4.0 modes ('biomes' | 'fog' | 'town' | 'waves' | 'caverns')
    // Provide a lightweight OffscreenCanvas stub so hillshaded topographic & cavern pixel buffers actually run!
    const pixelCapture: { lastData: Uint8ClampedArray | null } = { lastData: null };
    class FakeOffscreenCanvas {
      width: number;
      height: number;
      private readonly ctx = createMock2DContext(pixelCapture);
      constructor(w: number, h: number) {
        this.width = w;
        this.height = h;
      }
      getContext() {
        return this.ctx;
      }
    }
    (globalThis as Record<string, unknown>).OffscreenCanvas = FakeOffscreenCanvas;

    const miniCanvas = createMockCanvas(200, 200);
    const minimap = new MinimapRenderer(miniCanvas, DEFAULT_CONTENT);
    const modes: readonly MinimapMode[] = ['biomes', 'fog', 'town', 'waves', 'caverns'];
    let biomesUniqueColors = 0;
    let cavernUniqueColors = 0;

    for (const mode of modes) {
      minimap.setMode(mode);
      expect(minimap.getMode()).toBe(mode);
      minimap.render(snapWithBoss, renderer.getCamera().getViewport());

      if ((mode === 'biomes' || mode === 'caverns') && pixelCapture.lastData) {
        const unique = new Set<number>();
        const data = pixelCapture.lastData;
        for (let i = 0; i < data.length; i += 4) {
          unique.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
        }
        if (mode === 'biomes') biomesUniqueColors = unique.size;
        if (mode === 'caverns') cavernUniqueColors = unique.size;
      }
    }

    // Hillshaded topographic biomes mode stays richly legible even under Miasma (zero blank-purple regression!)
    expect(biomesUniqueColors).toBeGreaterThan(25);
    expect(cavernUniqueColors).toBeGreaterThan(8);

    const worldCoord = minimap.screenToWorld(100, 100, snapWithBoss);
    expect(worldCoord).not.toBeNull();
    expect(worldCoord?.wx).toBeCloseTo(40, 1);
    expect(worldCoord?.wy).toBeCloseTo(40, 1);

    renderer.dispose();
  });
});

describe('Rev 4.0 SoundEngine Typed Events, Weather & Cavern Acoustics, and Headless Safety', () => {
  const originalAudioCtx = (globalThis as Record<string, unknown>).AudioContext;

  afterEach(() => {
    if (originalAudioCtx === undefined) {
      delete (globalThis as Record<string, unknown>).AudioContext;
    } else {
      (globalThis as Record<string, unknown>).AudioContext = originalAudioCtx;
    }
  });

  it('degrades safely with zero throws in headless Node without Web Audio and persists Rev 4 UserPrefs via IPlatformAdapter', () => {
    delete (globalThis as Record<string, unknown>).AudioContext;

    let storedPrefs: UserPrefs = {
      qualityTier: 'desktop-rich',
      renderQuality: 'high',
      uiScalePref: 'auto',
      trackpadMode: 'auto',
      reducedMotion: false,
      hudOpacity: 'full',
      audio: {
        musicMuted: false,
        sfxMuted: false,
        ambienceMuted: false,
        musicVolume: 0.65,
        sfxVolume: 0.75,
        ambienceVolume: 0.7,
      },
    };

    const mockPlatform: IPlatformAdapter = {
      kind: 'web-pwa',
      storage: {
        read: async () => null,
        write: async () => {},
        remove: async () => {},
        readLegacySync: () => null,
        removeLegacySync: () => {},
        exportToClipboard: async () => true,
      },
      haptics: { impact: () => {} },
      loadPrefs: () => storedPrefs,
      savePrefs: (p) => {
        storedPrefs = p;
      },
      getViewportProfile: () => ({} as ViewportProfile),
      onViewportChange: () => () => {},
      requestWakeLock: async () => {},
    };

    const engine = new SoundEngine(mockPlatform);
    expect(engine.getPrefs().musicVolume).toBe(0.65);

    engine.unlock();
    engine.setPrefs({ sfxVolume: 0.9, ambienceMuted: true });
    expect(storedPrefs.audio.sfxVolume).toBe(0.9);
    expect(storedPrefs.audio.ambienceMuted).toBe(true);

    const { snapshot } = createRev4Snapshot(64, 'AUDIO-HEADLESS');
    expect(() => {
      engine.playUiClick();
      engine.playHoverTick();
      engine.updateAmbience(snapshot, 0.016, 32, 32);
      engine.consumeEvents(
        [
          {
            seq: 1,
            type: 'crop:harvested',
            payload: { tx: 32, ty: 32, cropId: 'cinder_pumpkin', doubled: true, embers: 16, provisions: 4 },
          },
          {
            seq: 2,
            type: 'dawn:resolved',
            payload: { nightNumber: 1, survived: false, repairedCount: 1, cropsMatured: 2, bossDefeated: false },
          },
        ],
        32,
        10,
      );
      engine.dispose();
    }).not.toThrow();
  });

  it('synthesizes typed SimEvents, 6 Pet voices, weather wind/rain/delayed thunder, and 180 Hz Cavern occlusion/reverb cleanly', () => {
    const oscStarts: number[] = [];

    class FakeAudioParam {
      value = 0;
      setValueAtTime(v: number) {
        this.value = v;
        oscStarts.push(v);
      }
      linearRampToValueAtTime() {}
      exponentialRampToValueAtTime() {}
      setTargetAtTime(v: number) {
        this.value = v;
      }
      cancelScheduledValues() {}
    }

    class FakeNode {
      connect() {}
      disconnect() {}
    }

    class FakeAudioContext {
      state = 'running';
      currentTime = 1.0;
      sampleRate = 44100;
      destination = new FakeNode();
      createDynamicsCompressor() {
        return Object.assign(new FakeNode(), {
          threshold: new FakeAudioParam(),
          knee: new FakeAudioParam(),
          ratio: new FakeAudioParam(),
          attack: new FakeAudioParam(),
          release: new FakeAudioParam(),
        });
      }
      createBiquadFilter() {
        return Object.assign(new FakeNode(), {
          type: 'lowpass',
          frequency: new FakeAudioParam(),
          Q: new FakeAudioParam(),
        });
      }
      createGain() {
        return Object.assign(new FakeNode(), { gain: new FakeAudioParam() });
      }
      createDelay() {
        return Object.assign(new FakeNode(), { delayTime: new FakeAudioParam() });
      }
      createStereoPanner() {
        return Object.assign(new FakeNode(), { pan: new FakeAudioParam() });
      }
      createChannelMerger() {
        return new FakeNode();
      }
      createConvolver() {
        return Object.assign(new FakeNode(), { buffer: null, normalize: true });
      }
      createOscillator() {
        return Object.assign(new FakeNode(), {
          type: 'sine',
          frequency: new FakeAudioParam(),
          start() {},
          stop() {},
        });
      }
      createBuffer(ch: number, len: number, sr = 44100) {
        const data = Array.from({ length: ch }, () => new Float32Array(len));
        return {
          numberOfChannels: ch,
          length: len,
          sampleRate: sr,
          getChannelData: (c: number) => data[c] ?? data[0],
        };
      }
      createBufferSource() {
        return Object.assign(new FakeNode(), {
          buffer: null,
          loop: false,
          start() {},
          stop() {},
        });
      }
      resume() {
        return Promise.resolve();
      }
      close() {
        return Promise.resolve();
      }
    }

    (globalThis as Record<string, unknown>).AudioContext = FakeAudioContext;

    const savedLog: AudioPrefs[] = [];
    const sound = new SoundEngine(
      {
        musicMuted: false,
        sfxMuted: false,
        ambienceMuted: false,
        musicVolume: 0.7,
        sfxVolume: 0.85,
        ambienceVolume: 0.75,
      },
      (next) => savedLog.push(next),
    );
    sound.unlock();

    // 1. Typed crop:harvested doubled:false vs doubled:true (4th harmonic 1396.91 Hz + spatial pan)
    const bus = new SimulationEventBus();
    oscStarts.length = 0;
    bus.emit('crop:harvested', {
      tx: 32,
      ty: 32,
      cropId: 'cinder_pumpkin',
      doubled: false,
      embers: 8,
      provisions: 2,
    });
    sound.consumeEvents(bus.drainFrameEvents(), 32, 10);
    expect(oscStarts.some((f) => Math.abs(f - 1396.91) < 1)).toBe(false);
    expect(sound.getRecentCues().at(-1)?.tag).toBe('crop:harvested');

    ((sound as unknown as { ctx: { currentTime: number } }).ctx).currentTime = 2.0;
    oscStarts.length = 0;
    bus.emit('crop:harvested', {
      tx: 36,
      ty: 32,
      cropId: 'cinder_pumpkin',
      doubled: true,
      embers: 16,
      provisions: 4,
    });
    sound.consumeEvents(bus.drainFrameEvents(), 32, 10);
    expect(oscStarts.some((f) => Math.abs(f - 1396.91) < 1)).toBe(true);
    expect(sound.getRecentCues().at(-1)?.tag).toBe('crop:harvested:doubled');
    expect(sound.getRecentCues().at(-1)?.pan).toBeGreaterThan(0);

    // 2. Typed dawn:resolved survived:false vs survived:true
    ((sound as unknown as { ctx: { currentTime: number } }).ctx).currentTime = 3.0;
    oscStarts.length = 0;
    bus.emit('dawn:resolved', {
      nightNumber: 2,
      survived: false,
      repairedCount: 2,
      cropsMatured: 1,
      bossDefeated: false,
    });
    sound.consumeEvents(bus.drainFrameEvents(), 32, 10);
    expect(sound.getRecentCues().at(-1)?.tag).toBe('dawn:recovery');

    ((sound as unknown as { ctx: { currentTime: number } }).ctx).currentTime = 4.0;
    oscStarts.length = 0;
    bus.emit('dawn:resolved', {
      nightNumber: 3,
      survived: true,
      repairedCount: 0,
      cropsMatured: 4,
      bossDefeated: true,
    });
    sound.consumeEvents(bus.drainFrameEvents(), 32, 10);
    expect(sound.getRecentCues().at(-1)?.tag).toBe('dawn:survived');

    // 3. All 6 Pet voices, Fog shimmer, Shrine harp, Lighthouse fanfare & Distance-delayed Thunder
    ((sound as unknown as { ctx: { currentTime: number } }).ctx).currentTime = 5.0;
    const petEvents: SimEvent[] = PET_IDS.map((petId, idx) => ({
      seq: 100 + idx,
      type: 'pet:petted',
      payload: { petId, firstToday: true, stars: 3, wx: 30 + idx, wy: 32 },
    }));
    sound.consumeEvents(
      [
        ...petEvents,
        {
          seq: 200,
          type: 'fog:reclaimed',
          payload: { newlyClearedTiles: 18, reclaimedPct: 24, originX: 35, originY: 32 },
        },
        { seq: 201, type: 'shrine:cleansed', payload: { shrineId: 'hollow_hearth_stump', tx: 22, ty: 24 } },
        { seq: 202, type: 'lighthouse:lit', payload: { tx: 60, ty: 40 } },
        { seq: 203, type: 'phase:changed', payload: { phase: 'night', day: 3, moonModifier: 'sea_squall' } },
        {
          seq: 204,
          type: 'weather:lightning',
          payload: { wx: 44, wz: 32, distanceFactor: 0.5, intensity: 1.0 },
        },
      ],
      32,
      10,
    );

    const cueTags = sound.getRecentCues().map((c) => c.tag);
    for (const petId of PET_IDS) {
      expect(cueTags).toContain(`pet:${petId}`);
    }
    expect(cueTags).toContain('fog:reclaimed');
    expect(cueTags).toContain('shrine:cleansed');
    expect(cueTags).toContain('lighthouse:lit');
    expect(cueTags).toContain('phase:night');
    const thunder = sound.getRecentCues().find((c) => c.tag === 'weather:thunder');
    expect(thunder?.scheduledDelaySec).toBeCloseTo(computeThunderDelaySeconds(0.5), 4);

    // 4. Weather ambience beds & Layer 0 <-> 1 Cavern 180 Hz occlusion + reverb sweep
    const { snapshot } = createRev4Snapshot(64, 'AUDIO-ACOUSTICS');
    sound.updateAmbience(snapshot, 0.2, 32, 32);
    const calmAmbient = sound.getDiagnostics().ambient!;
    expect(sound.getDiagnostics().cavern!.occlusionCutoffHz).toBe(SURFACE_OCCLUSION_HZ);
    expect(sound.getDiagnostics().cavern!.reverbWetGain).toBe(SURFACE_REVERB_WET);

    const stormSnap: WorldSnapshot = {
      ...snapshot,
      phase: 'night',
      moonModifier: 'sea_squall',
      weather: {
        ...snapshot.weather,
        current: 'thunderstorm',
        target: 'thunderstorm',
        windSpeed: 0.9,
        rainIntensity: 0.95,
      },
    };
    ((sound as unknown as { ctx: { currentTime: number } }).ctx).currentTime = 6.0;
    sound.updateAmbience(stormSnap, 0.2, 32, 32);
    const stormAmbient = sound.getDiagnostics().ambient!;
    expect(stormAmbient.rainStormGain).toBeGreaterThan(calmAmbient.rainStormGain + 0.05);
    expect(stormAmbient.windLowGain).toBeGreaterThan(calmAmbient.windLowGain);

    // Dive into Cavern -> occlusion drops to 180 Hz, Convolver reverb wet surges, cavern crystal drone rises
    ((sound as unknown as { ctx: { currentTime: number } }).ctx).currentTime = 7.0;
    sound.consumeEvents(
      [
        {
          seq: 210,
          type: 'cavern:layerChanged',
          payload: { layer: 1, portalId: 1, focusX: 28, focusY: 28 },
        },
      ],
      28,
      10,
    );
    expect(sound.getDiagnostics().cavern!.activeLayer).toBe(1);
    expect(sound.getDiagnostics().cavern!.occlusionCutoffHz).toBe(CAVERN_OCCLUSION_HZ);
    expect(sound.getDiagnostics().cavern!.reverbWetGain).toBe(CAVERN_REVERB_WET);

    const cavernSnap: WorldSnapshot = { ...stormSnap, activeLayer: 1 };
    for (let i = 0; i < 15; i++) {
      ((sound as unknown as { ctx: { currentTime: number } }).ctx).currentTime += 0.2;
      sound.updateAmbience(cavernSnap, 0.2, 28, 28);
    }
    expect(sound.getDiagnostics().music!.cavernDroneGain).toBeGreaterThan(0.03);

    sound.setPrefs({ musicVolume: 0.5 });
    expect(savedLog.length).toBe(1);
    expect(savedLog[0].musicVolume).toBe(0.5);

    sound.dispose();
  });
});
