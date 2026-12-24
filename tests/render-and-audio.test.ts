import { afterEach, describe, expect, it, vi } from 'vitest';
import { SoundEngine } from '../src/audio/soundEngine.ts';
import { DEFAULT_CONTENT } from '../src/content/index.ts';
import { SimulationEventBus, type SimEvent } from '../src/core/events.ts';
import {
  BIOME_IDS,
  BUILDING_IDS,
  CROP_IDS,
  ENEMY_IDS,
  JOB_IDS,
  OBSTACLE_KINDS,
  PET_IDS,
  SHRINE_IDS,
  type ProjectileKind,
} from '../src/core/types.ts';
import type {
  AudioPrefs,
  IPlatformAdapter,
  RenderOverlayState,
  UserPrefs,
  ViewportProfile,
} from '../src/platform/types.ts';
import { Camera2D } from '../src/render/camera.ts';
import {
  CHUNK_LRU_CAP_DESKTOP,
  CHUNK_LRU_CAP_MOBILE,
  ChunkTerrainCache,
  MAX_CHUNK_REBUILDS_PER_FRAME,
  type ChunkSurfaceFactory,
  type OffscreenCtx2D,
  type OffscreenSurface,
} from '../src/render/chunkCache.ts';
import { MinimapRenderer } from '../src/render/minimapRenderer.ts';
import {
  BIOME_PALETTES,
  computeTimeMood,
  getMoodBucketKey,
  getTerrainColors,
} from '../src/render/palette.ts';
import { MAX_PARTICLES, ParticleRenderer } from '../src/render/particleRenderer.ts';
import { GameRenderer } from '../src/render/renderer.ts';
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
} from '../src/render/spriteAtlas.ts';
import { evaluateBuildGhostFootprint } from '../src/render/worldRenderer.ts';
import {
  buildWorldSnapshot,
  createFlatTestWorld,
  createInitialSimState,
  type WorldSnapshot,
} from '../src/sim/state.ts';
import {
  DIRTY_TERRAIN,
  TerrainId,
  TILE_FLAG_PATH,
  TILE_FLAG_TILLED,
} from '../src/world/types.ts';

const RENDER_SOURCES = import.meta.glob<string>('../src/render/**/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
});

function createMock2DContext(): CanvasRenderingContext2D {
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
    putImageData: noop,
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
    getContext: () => ctx,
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

function createTestSnapshot(size: 64 | 80 | 96 = 80): WorldSnapshot {
  const world = createFlatTestWorld(size, size, 'RENDER-TEST');
  const state = createInitialSimState(world, DEFAULT_CONTENT, {
    seed: 'RENDER-TEST',
    mapSize: size,
    difficulty: 'standard_hearth',
    peacefulMode: false,
    startPreset: 'quick_hamlet',
  });
  return buildWorldSnapshot(state, DEFAULT_CONTENT);
}

describe('Rev 3.0 Palette, 8 Biomes & TimeMood Buckets', () => {
  it('provides reclaimed and desaturated-miasma palettes for all 8 biomes and quantizes mood buckets', () => {
    expect(Object.keys(BIOME_PALETTES).length).toBe(8);
    for (const biomeId of BIOME_IDS) {
      const entry = BIOME_PALETTES[biomeId];
      expect(entry.reclaimedGround).toMatch(/^#[0-9a-f]{6}$/i);
      expect(entry.foggedGround).toMatch(/^#[0-9a-f]{6}$/i);
      expect(entry.reclaimedGround).not.toBe(entry.foggedGround);
    }

    const dayMood = computeTimeMood({
      phase: 'day',
      clockHour: 11.0,
      moonModifier: 'none',
      warmthTier: 'toasty',
    });
    const duskMood = computeTimeMood({
      phase: 'dusk',
      clockHour: 18.5,
      moonModifier: 'none',
      warmthTier: 'cozy',
    });
    const bloodNightMood = computeTimeMood({
      phase: 'night',
      clockHour: 22.0,
      moonModifier: 'blood_moon',
      warmthTier: 'chilly',
    });
    const harvestNightMood = computeTimeMood({
      phase: 'night',
      clockHour: 22.0,
      moonModifier: 'harvest_moon',
      warmthTier: 'toasty',
    });
    const dawnMood = computeTimeMood({
      phase: 'dawn_summary',
      clockHour: 6.0,
      moonModifier: 'none',
      warmthTier: 'cozy',
    });

    expect(dayMood.nightFactor).toBe(0);
    expect(duskMood.duskFactor).toBeGreaterThan(0.4);
    expect(bloodNightMood.darknessAlpha).toBeGreaterThan(harvestNightMood.darknessAlpha);
    expect(dawnMood.darknessAlpha).toBeLessThan(0.15);

    // Mood bucket quantization prevents per-frame chunk cache thrashing
    expect(getMoodBucketKey(dayMood)).toBe('day:0');
    expect(getMoodBucketKey(bloodNightMood)).toBe('night:blood_moon');
    expect(getMoodBucketKey(harvestNightMood)).toBe('night:harvest_moon');

    // Reclaimed vs fogged tile ground colors differ cleanly
    const warmPine = getTerrainColors(TerrainId.PINE_MOSS, 1, dayMood, 0);
    const foggedPine = getTerrainColors(TerrainId.PINE_MOSS, 1, dayMood, 1);
    expect(warmPine.base).not.toBe(foggedPine.base);
  });
});

describe('Rev 3.0 Dynamic-Island Camera2D', () => {
  it('supports 64/80/96/128 bounds, minZoom=14 floor, cursor-anchored zoom, fling, focus, and follow', () => {
    const cam = new Camera2D(80, 80, 40, 40);
    cam.resize(1280, 800, false);

    // minZoom = 14 floor enforced across zoom-outs
    expect(cam.getMinZoom()).toBe(14);
    cam.zoomAtScreenPoint(0.01, 640, 400);
    expect(cam.getViewport().zoom).toBe(14);

    // World bounds scale cleanly across 64 / 96 / 128
    for (const size of [64, 80, 96, 128]) {
      cam.setWorldBounds(size, size, size / 2, size / 2);
      const vp = cam.getViewport();
      expect(vp.minCol).toBeGreaterThanOrEqual(0);
      expect(vp.maxCol).toBeLessThan(size);
      expect(vp.minRow).toBeGreaterThanOrEqual(0);
      expect(vp.maxRow).toBeLessThan(size);
    }

    // Exact screenToWorld <-> worldToScreen round-trip & cursor-anchored zoom
    cam.setWorldBounds(96, 96, 48, 48);
    cam.setCenterImmediate(48, 48);
    const before = cam.screenToWorld(900, 260);
    const back = cam.worldToScreen(before.wx, before.wy);
    expect(back.sx).toBeCloseTo(900, 3);
    expect(back.sy).toBeCloseTo(260, 3);

    cam.zoomAtScreenPoint(1.5, 900, 260);
    const after = cam.screenToWorld(900, 260);
    expect(after.wx).toBeCloseTo(before.wx, 2);
    expect(after.wy).toBeCloseTo(before.wy, 2);

    // Damped focus moves smoothly toward target
    cam.focusOn(60, 62);
    for (let i = 0; i < 60; i++) cam.update(1 / 60);
    expect(cam.getViewport().x).toBeCloseTo(60, 1);
    expect(cam.getViewport().y).toBeCloseTo(62, 1);

    // Inertial fling drifts and decays within bounds
    const preFlingX = cam.getViewport().x;
    cam.fling(-800, 0);
    for (let i = 0; i < 40; i++) cam.update(1 / 60);
    expect(cam.getViewport().x).toBeGreaterThan(preFlingX);

    // Entity follow tracks target until user pans manually
    cam.follow(42, 'villager');
    expect(cam.getFollowTarget()).toEqual({ entityId: 42, kind: 'villager' });
    for (let i = 0; i < 60; i++) cam.update(1 / 60, { x: 30, y: 32 });
    expect(cam.getViewport().x).toBeCloseTo(30, 1);
    expect(cam.getViewport().y).toBeCloseTo(32, 1);

    cam.panByScreenDelta(20, 0);
    expect(cam.getFollowTarget()).toBeNull();
  });
});

describe('Rev 3.0 ChunkTerrainCache LRU Eviction & Max-2-Rebuild Budget', () => {
  it('enforces 768^2/1024^2 resolution, <=2 rebuilds/frame, and LRU eviction cap (24 mobile / 36 desktop)', () => {
    const surfaceFactory: ChunkSurfaceFactory = (w, h) => ({
      canvas: { width: w, height: h } as unknown as OffscreenSurface,
      ctx: createMock2DContext() as unknown as OffscreenCtx2D,
    });

    const world128 = createFlatTestWorld(128, 128, 'CHUNK-LRU-TEST');
    const grid = world128.grid;
    // Mark a few paths & tilled tiles to exercise auto-tile baking
    grid.tileFlags[64 * 128 + 64] |= TILE_FLAG_PATH;
    grid.tileFlags[64 * 128 + 65] |= TILE_FLAG_TILLED;

    const mood = computeTimeMood({
      phase: 'day',
      clockHour: 10,
      moonModifier: 'none',
      warmthTier: 'cozy',
    });

    // Desktop-rich: 1024^2 chunks, LRU cap 36
    const desktopCache = new ChunkTerrainCache('desktop-rich', surfaceFactory);
    expect(desktopCache.getChunkPixelSize()).toBe(1024);
    expect(desktopCache.getMaxResident()).toBe(CHUNK_LRU_CAP_DESKTOP);

    // Mobile-crisp: 768^2 chunks, LRU cap 24
    const mobileCache = new ChunkTerrainCache('mobile-crisp', surfaceFactory);
    expect(mobileCache.getChunkPixelSize()).toBe(768);
    expect(mobileCache.getMaxResident()).toBe(CHUNK_LRU_CAP_MOBILE);

    const cam = new Camera2D(128, 128, 64, 64);
    cam.resize(1280, 800, true);
    cam.zoomAtScreenPoint(0.25, 640, 400); // Wide view exposing many chunks

    // Sweep camera across all 64 chunks (8x8) over many frames
    for (let step = 0; step < 50; step++) {
      const tx = 12 + ((step * 17) % 104);
      const ty = 12 + ((Math.floor(step / 5) * 19) % 104);
      cam.setCenterImmediate(tx, ty);
      const vp = cam.getViewport();

      mobileCache.prepareVisibleChunks(grid, vp, mood);
      expect(mobileCache.getLastFrameRebuiltCount()).toBeLessThanOrEqual(MAX_CHUNK_REBUILDS_PER_FRAME);
      expect(mobileCache.getResidentCount()).toBeLessThanOrEqual(CHUNK_LRU_CAP_MOBILE);

      desktopCache.prepareVisibleChunks(grid, vp, mood);
      expect(desktopCache.getLastFrameRebuiltCount()).toBeLessThanOrEqual(MAX_CHUNK_REBUILDS_PER_FRAME);
      expect(desktopCache.getResidentCount()).toBeLessThanOrEqual(CHUNK_LRU_CAP_DESKTOP);
    }

    // Dirty flag clearing verified
    const centerChunkIdx = 4 * grid.chunksX + 4;
    grid.chunkDirty[centerChunkIdx] |= DIRTY_TERRAIN;
    cam.setCenterImmediate(68, 68);
    mobileCache.prepareVisibleChunks(grid, cam.getViewport(), mood);
    expect((grid.chunkDirty[centerChunkIdx] & DIRTY_TERRAIN) === 0).toBe(true);
  });

  it('re-bakes all visible (>2) and off-screen cached chunks across frames after a multi-chunk Miasma fogVersion change', () => {
    const surfaceFactory: ChunkSurfaceFactory = (w, h) => ({
      canvas: { width: w, height: h } as unknown as OffscreenSurface,
      ctx: createMock2DContext() as unknown as OffscreenCtx2D,
    });

    const world64 = createFlatTestWorld(64, 64, 'MIASMA-REBAKE-TEST');
    const grid = world64.grid;
    const mood = computeTimeMood({
      phase: 'day',
      clockHour: 10,
      moonModifier: 'none',
      warmthTier: 'cozy',
    });

    const cache = new ChunkTerrainCache('desktop-rich', surfaceFactory);
    const cam = new Camera2D(64, 64, 32, 32);
    cam.resize(1280, 800, false);

    // Pre-bake an off-screen corner chunk (cx=0, cy=0), then pan to center (covering 4+ chunks)
    cam.setCenterImmediate(8, 8);
    for (let i = 0; i < 4; i++) cache.prepareVisibleChunks(grid, cam.getViewport(), mood);

    // Zoom out slightly at center so at least 6 chunks are visible simultaneously, bake them all
    cam.setCenterImmediate(32, 32);
    cam.zoomAtScreenPoint(0.5, 640, 400);
    for (let i = 0; i < 10; i++) cache.prepareVisibleChunks(grid, cam.getViewport(), mood);
    expect(cache.getLastFrameRebuiltCount()).toBe(0);

    const beforeRebuilds = cache.getTotalRebuilds();

    // Clear Miasma across ALL 16 chunks (e.g. Grand Lighthouse) without touching DIRTY_TERRAIN
    grid.islandMiasma.fill(0);
    grid.chunkDirty.fill(0);
    grid.fogVersion += 1;

    // Frame 1 hits the 2-rebuild cap; subsequent frames must keep baking chunks 3+ until all visible chunks update!
    cache.prepareVisibleChunks(grid, cam.getViewport(), mood);
    expect(cache.getLastFrameRebuiltCount()).toBe(MAX_CHUNK_REBUILDS_PER_FRAME);

    let frame2AndBeyond = 0;
    for (let i = 0; i < 10; i++) {
      cache.prepareVisibleChunks(grid, cam.getViewport(), mood);
      frame2AndBeyond += cache.getLastFrameRebuiltCount();
    }
    expect(frame2AndBeyond).toBeGreaterThanOrEqual(4);
    expect(cache.getTotalRebuilds() - beforeRebuilds).toBeGreaterThanOrEqual(6);

    // Now pan back to the off-screen chunk (0,0) — it must ALSO detect stale lastCheckedFogVersion and re-bake!
    const prePanBackRebuilds = cache.getTotalRebuilds();
    cam.setCenterImmediate(8, 8);
    cam.zoomAtScreenPoint(2.0, 640, 400);
    cache.prepareVisibleChunks(grid, cam.getViewport(), mood);
    expect(cache.getTotalRebuilds()).toBeGreaterThan(prePanBackRebuilds);
  });
});

describe('Rev 3.0 Build-Ghost Zero-Pathfinding Invariant & Renderer Pipeline', () => {
  it('validates build ghosts strictly via O(1) grid reads with ZERO Dijkstra/FlowField/A* imports or calls', () => {
    // Static architecture guard: zero flowField/pathfinding imports in src/render/*
    for (const [path, src] of Object.entries(RENDER_SOURCES)) {
      expect(src, `${path} must not import flowField or pathfinding`).not.toMatch(
        /from\s+['"][^'"]*(flowField|pathfinding)/,
      );
      expect(src, `${path} must not call rebuildFlowField`).not.toMatch(/\brebuildFlowField\b/);
    }

    const world = createFlatTestWorld(64, 64, 'GHOST-TEST');
    // Spy on pathfinding methods on IWorldState to prove build ghost never touches them
    const spyRebuild = vi.spyOn(world, 'rebuildFlowField');
    const spyRequestPath = vi.spyOn(world, 'requestPath');

    const state = createInitialSimState(world, DEFAULT_CONTENT, {
      seed: 'GHOST-TEST',
      mapSize: 64,
      difficulty: 'standard_hearth',
      peacefulMode: false,
      startPreset: 'lone_cabin',
    });
    const snapshot = buildWorldSnapshot(state, DEFAULT_CONTENT);

    // Deep ocean tile is invalid terrain
    const oceanRes = evaluateBuildGhostFootprint(snapshot, DEFAULT_CONTENT, 'candle_turret', 1, 1);
    expect(oceanRes.valid).toBe(false);
    expect(oceanRes.reason).toBe('invalid_terrain');

    // Open reclaimed tile near cabin is valid
    const openTx = world.porchCoord.tx + 2;
    const openTy = world.porchCoord.ty + 1;
    const okRes = evaluateBuildGhostFootprint(snapshot, DEFAULT_CONTENT, 'candle_turret', openTx, openTy);
    expect(okRes.valid).toBe(true);
    expect(okRes.combatRange).toBeGreaterThan(0);

    // cobble_path ghost rejects tiles occupied by planted crops (matching buildingSystem.placeBuilding)
    const starterCrop = Array.from(snapshot.crops.values())[0];
    expect(starterCrop).toBeDefined();
    const pathOnCrop = evaluateBuildGhostFootprint(
      snapshot,
      DEFAULT_CONTENT,
      'cobble_path',
      starterCrop.tx,
      starterCrop.ty,
    );
    expect(pathOnCrop.valid).toBe(false);
    expect(pathOnCrop.reason).toBe('occupied');
    const pathOnOpen = evaluateBuildGhostFootprint(snapshot, DEFAULT_CONTENT, 'cobble_path', openTx, openTy);
    expect(pathOnOpen.valid).toBe(true);

    // Hearth Beacon can daisy-chain into Miasma within 3.5 tiles of reclaimed edge, while Candle Turret cannot
    const edgeTx = Math.floor(snapshot.cabinCenterX) + 12;
    const edgeTy = Math.floor(snapshot.cabinCenterY);
    const beaconDaisy = evaluateBuildGhostFootprint(snapshot, DEFAULT_CONTENT, 'hearth_beacon', edgeTx, edgeTy);
    const turretFog = evaluateBuildGhostFootprint(snapshot, DEFAULT_CONTENT, 'candle_turret', edgeTx, edgeTy);
    expect(beaconDaisy.valid).toBe(true);
    expect(beaconDaisy.fogRadius).toBeGreaterThan(0);
    expect(turretFog.valid).toBe(false);
    expect(turretFog.reason).toBe('in_fog');

    expect(spyRebuild).not.toHaveBeenCalled();
    expect(spyRequestPath).not.toHaveBeenCalled();
  });

  it('executes GameRenderer 6-pass render, buffer caps, edge indicator hit-test, MinimapRenderer, and 1024-slot Particles cleanly', () => {
    const canvas = createMockCanvas(1280, 800);
    const renderer = new GameRenderer(canvas, DEFAULT_CONTENT);
    const snapshot = createTestSnapshot(80);

    // Oversized 6000x4000 request gets clamped under <= 5120px edge & <= 8.5M pixels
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
    renderer.resize(oversizedProfile, 'desktop-rich');
    expect(Math.max(canvas.width, canvas.height)).toBeLessThanOrEqual(5120);
    expect(canvas.width * canvas.height).toBeLessThanOrEqual(8_500_000);

    renderer.setWorldBounds(80, 80, snapshot.cabinCenterX, snapshot.cabinCenterY);

    // Inject an off-screen enemy due East to test edge indicator creation & hitTestEdgeIndicator
    const offscreenEnemies = new Map(snapshot.enemies);
    offscreenEnemies.set(9999, {
      id: 9999,
      defId: 'brine_herald',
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
      reducedMotion: false,
    };

    renderer.render(snapWithBoss, 0.5, overlay, 1 / 60);
    // Boss is due East (x=75, y=cabinCenterY), so indicator sits on right screen edge (x = 3840 - 42, y = 1080)
    const hit = renderer.hitTestEdgeIndicator(3840 - 42, 1080);
    expect(hit).not.toBeNull();
    expect(hit?.wx).toBe(75);
    expect(hit?.wy).toBe(snapshot.cabinCenterY);
    expect(renderer.hitTestEdgeIndicator(100, 100)).toBeNull();

    const stats = renderer.getPerfStats();
    expect(stats.fps).toBeGreaterThan(0);

    // Minimap 4 modes + screenToWorld
    const miniCanvas = createMockCanvas(200, 200);
    const minimap = new MinimapRenderer(miniCanvas, DEFAULT_CONTENT);
    for (const mode of ['fog', 'biomes', 'town', 'waves'] as const) {
      minimap.setMode(mode);
      minimap.render(snapWithBoss, renderer.getCamera().getViewport());
    }
    const worldCoord = minimap.screenToWorld(100, 100, snapWithBoss);
    expect(worldCoord).not.toBeNull();
    expect(worldCoord?.wx).toBeCloseTo(40, 1);
    expect(worldCoord?.wy).toBeCloseTo(40, 1);

    // 1,024-slot particle ring buffer never overflows when spawning > 1,024 particles
    const particles = new ParticleRenderer();
    for (let i = 0; i < 2000; i++) {
      particles.spawnParticle(0, 40, 40, 1, 1, 2, 0.1, 0);
    }
    expect(particles.getActiveParticleCount()).toBe(MAX_PARTICLES);

    renderer.dispose();
  });

  it('renders every procedural sprite variant (24 buildings, 8 shrines, 6 crops, 6 obstacles, 8 jobs, 6 pets, 8 enemies, projectiles, drops) without error', () => {
    const ctx = createMock2DContext();
    expect(() => {
      for (const defId of BUILDING_IDS) {
        const def = DEFAULT_CONTENT.buildings.get(defId);
        for (const ruined of [false, true]) {
          drawBuildingSprite(
            ctx,
            {
              id: 1,
              defId,
              tx: 10,
              ty: 10,
              width: def.size[0],
              height: def.size[1],
              level: def.maxLevel,
              hp: def.maxHp * 0.6,
              maxHp: def.maxHp,
              ruined,
              constructionProgress: ruined ? 1 : 0.85,
              overbright: def.isFogAnchor,
              cooldown: 0,
              lastAngle: 0.7,
              pulseTimer: 0.2,
              targeting: 'closest',
              assignedVillagerIds: [],
            },
            100,
            100,
            56,
            0x0f,
            0.8,
            1.5,
          );
        }
      }

      for (const shrineId of SHRINE_IDS) {
        for (const cleansed of [false, true]) {
          drawShrineSprite(
            ctx,
            {
              id: 2,
              shrineId,
              biomeId: DEFAULT_CONTENT.shrines.get(shrineId).biomeId,
              tx: 12,
              ty: 12,
              discovered: true,
              cleansed,
              usedToday: false,
              pulseTimer: 0.3,
            },
            140,
            140,
            56,
            2.0,
          );
        }
      }

      for (const cropId of CROP_IDS) {
        const def = DEFAULT_CONTENT.crops.get(cropId);
        for (const growth of [0, def.growthDays * 0.5, def.growthDays]) {
          drawCropSprite(
            ctx,
            {
              id: 3,
              cropId,
              tx: 14,
              ty: 14,
              growth,
              wateredToday: true,
              wateredBonus: true,
              perennialCooldown: 0,
            },
            DEFAULT_CONTENT,
            160,
            160,
            56,
            1.2,
          );
        }
      }

      for (const kind of OBSTACLE_KINDS) {
        drawObstacleSprite(ctx, { id: 4, kind, tx: 15, ty: 15, hp: 1, maxHp: 3 }, 180, 180, 56, 2, 0.2, 1.0);
      }

      for (const jobId of JOB_IDS) {
        drawVillagerSprite(
          ctx,
          {
            id: 5,
            archetypeId: 'barnaby_oak',
            name: 'Barnaby',
            title: 'Woodsman',
            visualVariant: 0,
            traits: ['sturdy', 'warmhearted'],
            preferredJob: jobId,
            favoriteGift: 'pumpkin_cider',
            x: 10,
            y: 10,
            prevX: 9.9,
            prevY: 10,
            facingX: 1,
            homeId: null,
            jobId,
            workplaceId: null,
            scheduleBlock: 'morning_shift',
            taskKind: 'work',
            taskTargetX: 10,
            taskTargetY: 10,
            taskTimer: 0,
            activePath: [],
            pathIndex: 0,
            pendingPath: null,
            reservedKey: null,
            indoors: false,
            warmth: 85,
            rest: 90,
            social: 80,
            mood: jobId === 'night_watch' ? 'spooked' : 'radiant',
            spookedTimer: jobId === 'night_watch' ? 2 : 0,
            playerFriendship: 200,
            chattedToday: false,
            giftedToday: false,
            perkUnlocked: false,
            bonds: {},
            activeFavor: null,
            speechTopic: 'bond_up',
            speechTimer: 2,
          },
          DEFAULT_CONTENT,
          200,
          200,
          56,
          1.5,
        );
      }

      for (const petId of PET_IDS) {
        drawPetSprite(
          ctx,
          {
            id: 6,
            petId,
            adopted: true,
            x: 10,
            y: 10,
            prevX: 10,
            prevY: 10,
            homeX: 10,
            homeY: 10,
            facingX: 1,
            affection: 300,
            pettedToday: true,
            treatedToday: false,
            behaviorState: 'alert',
            behaviorTimer: 1,
            perkCooldown: 0,
          },
          220,
          220,
          56,
          1.5,
        );
      }

      for (const defId of ENEMY_IDS) {
        const def = DEFAULT_CONTENT.enemies.get(defId);
        drawEnemySprite(
          ctx,
          {
            id: 7,
            defId,
            x: 10,
            y: 10,
            prevX: 10,
            prevY: 10,
            facingX: -1,
            facingY: 0,
            hp: def.baseHp * 0.5,
            maxHp: def.baseHp,
            speed: def.speed,
            damage: def.damage,
            flying: def.flying,
            stealthed: def.startsStealthed,
            shroudRadius: def.shroudRadius,
            attackCooldown: 0,
            slowTimer: 1,
            slowFactor: 0.3,
            stunTimer: 0.5,
            summonTimer: 0,
            hitFlash: 0.1,
          },
          240,
          240,
          56,
          1.5,
        );
      }

      const projKinds: readonly ProjectileKind[] = [
        'candle',
        'cannon',
        'lantern',
        'spark',
        'cabin_ward',
        'brine_boulder',
      ];
      for (const kind of projKinds) {
        drawProjectileSprite(
          ctx,
          {
            id: 8,
            kind,
            x: 10,
            y: 10,
            prevX: 9.5,
            prevY: 9.5,
            targetX: 12,
            targetY: 12,
            targetId: null,
            speed: 8,
            damage: 14,
            splashRadius: 1,
            homing: false,
            antiFogMultiplier: 1,
            color: '#ffd166',
          },
          260,
          260,
          250,
          250,
          56,
        );
      }

      drawDropSprite(ctx, { id: 9, x: 10, y: 10, embers: 10, timber: 0, stone: 0, witchstone: 0, age: 1 }, 280, 280, 56, 1.5);
      drawDropSprite(ctx, { id: 10, x: 10, y: 10, embers: 0, timber: 0, stone: 0, witchstone: 2, age: 1 }, 300, 280, 56, 1.5);
    }).not.toThrow();
  });
});

describe('Rev 3.0 SoundEngine Typed Events & Headless Safety', () => {
  const originalAudioCtx = (globalThis as Record<string, unknown>).AudioContext;

  afterEach(() => {
    if (originalAudioCtx === undefined) {
      delete (globalThis as Record<string, unknown>).AudioContext;
    } else {
      (globalThis as Record<string, unknown>).AudioContext = originalAudioCtx;
    }
  });

  it('degrades safely with zero throws in headless Node without Web Audio and persists prefs via IPlatformAdapter', () => {
    delete (globalThis as Record<string, unknown>).AudioContext;

    let storedPrefs: UserPrefs = {
      qualityTier: 'desktop-rich',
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

    const snapshot = createTestSnapshot(64);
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

  it('fixes Rev 2.0 2x & Try string bugs using typed SimEvent payloads and synthesizes all 6 Pet voices & Lighthouse fanfare', () => {
    const oscStarts: number[] = [];

    class FakeAudioParam {
      value = 0;
      setValueAtTime(v: number) {
        this.value = v;
        oscStarts.push(v);
      }
      linearRampToValueAtTime() {}
      exponentialRampToValueAtTime() {}
      setTargetAtTime() {}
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
      createOscillator() {
        return Object.assign(new FakeNode(), {
          type: 'sine',
          frequency: new FakeAudioParam(),
          start() {},
          stop() {},
        });
      }
      createBuffer(_ch: number, len: number) {
        return { getChannelData: () => new Float32Array(len) };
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

    // 1. Verify typed crop:harvested doubled:false vs doubled:true (4th harmonic chime 1396.91 Hz!)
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

    // Advance fake clock past 25ms throttle gap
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
    expect(sound.getRecentCues().at(-1)?.pan).toBeGreaterThan(0); // Spatial pan to the right!

    // 2. Verify typed dawn:resolved survived:false (4-note minor recovery incl. 415.3Hz) vs survived:true (6-note Maj7 incl. 1046.5Hz)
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
    expect(oscStarts.some((f) => Math.abs(f - 415.3) < 1)).toBe(true);
    expect(oscStarts.some((f) => Math.abs(f - 1046.5) < 1)).toBe(false);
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
    expect(oscStarts.some((f) => Math.abs(f - 1046.5) < 1)).toBe(true);
    expect(sound.getRecentCues().at(-1)?.tag).toBe('dawn:survived');

    // 3. Verify all 6 distinct Pet voices, Fog shimmer, Shrine harp, Lighthouse fanfare & ambience tick
    ((sound as unknown as { ctx: { currentTime: number } }).ctx).currentTime = 5.0;
    const petEvents: SimEvent[] = PET_IDS.map((petId, idx) => ({
      seq: 100 + idx,
      type: 'pet:petted',
      payload: { petId, firstToday: true, stars: 3, wx: 30 + idx, wy: 32 },
    }));
    sound.consumeEvents(
      [
        ...petEvents,
        { seq: 200, type: 'fog:reclaimed', payload: { newlyClearedTiles: 18, reclaimedPct: 24, originX: 35, originY: 32 } },
        { seq: 201, type: 'shrine:cleansed', payload: { shrineId: 'hollow_hearth_stump', tx: 22, ty: 24 } },
        { seq: 202, type: 'lighthouse:lit', payload: { tx: 60, ty: 40 } },
        { seq: 203, type: 'phase:changed', payload: { phase: 'night', day: 3, moonModifier: 'sea_squall' } },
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

    // Ambience loop runs across day, dusk, and night phases without error
    const snapshot = createTestSnapshot(64);
    sound.updateAmbience(snapshot, 0.6, 32, 32);
    sound.updateAmbience({ ...snapshot, phase: 'night', moonModifier: 'sea_squall' }, 0.4, 6, 32);
    sound.setPrefs({ musicVolume: 0.5 });
    expect(savedLog.length).toBe(1);
    expect(savedLog[0].musicVolume).toBe(0.5);

    sound.dispose();
  });
});
