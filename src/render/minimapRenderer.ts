import { BIOME_DEFS } from '../content/biomes.ts';
import { CAVERN_BIOME_DEFS } from '../content/caverns.ts';
import type { ContentRegistries } from '../content/registry.ts';
import type { IMinimapRenderer, MinimapMode } from '../platform/types.ts';
import type { WorldSnapshot } from '../sim/types.ts';
import {
  ICE_FREEZE_THRESHOLD,
  TerrainId,
  TILE_FLAG_PATH,
  TILE_FLAG_PATH_TIER2,
  TILE_FLAG_PIER,
  type CavernGrid,
  type ChemistryGrid,
  type WorldGrid,
} from '../world/types.ts';
import { clamp, clamp01, lerp, packRgba32, parseHexRgb, type RGB } from './heightSampler.ts';

type BufferCanvas = OffscreenCanvas | HTMLCanvasElement;
type BufferCtx2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

function createPixelSurface(
  w: number,
  h: number,
): { canvas: BufferCanvas; ctx: BufferCtx2D } | null {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    if (ctx) return { canvas, ctx };
  }
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (ctx) return { canvas, ctx };
  }
  return null;
}

const SURFACE_BIOME_RGB: readonly RGB[] = BIOME_DEFS.map((def) => {
  const rgb = parseHexRgb(def.paletteReclaimed.ground);
  // Lift slightly for crisp storybook readability on dark OLED minimap frame
  return {
    r: clamp(Math.round(rgb.r * 1.18 + 8), 0, 255),
    g: clamp(Math.round(rgb.g * 1.18 + 8), 0, 255),
    b: clamp(Math.round(rgb.b * 1.15 + 8), 0, 255),
  };
});

const SURFACE_ACCENT_RGB: readonly RGB[] = BIOME_DEFS.map((def) =>
  parseHexRgb(def.paletteReclaimed.accent),
);

const CAVERN_FLOOR_RGB: readonly RGB[] = CAVERN_BIOME_DEFS.map((def) =>
  parseHexRgb(def.floorColor),
);

const CAVERN_GLOW_RGB: readonly RGB[] = CAVERN_BIOME_DEFS.map((def) =>
  parseHexRgb(def.emissiveColor),
);

const COLOR_DEEP_OCEAN: RGB = { r: 12, g: 22, b: 42 };
const COLOR_SHALLOW_OCEAN: RGB = { r: 28, g: 68, b: 92 };
const COLOR_COAST_SAND: RGB = { r: 124, g: 112, b: 92 };
const COLOR_STREAM: RGB = { r: 58, g: 158, b: 184 };
const COLOR_POND: RGB = { r: 44, g: 132, b: 162 };
const COLOR_CLIFF: RGB = { r: 68, g: 64, b: 82 };
const COLOR_PATH: RGB = { r: 156, g: 146, b: 138 };
const COLOR_MIASMA: RGB = { r: 34, g: 27, b: 56 };
const COLOR_SEA_FOG: RGB = { r: 56, g: 192, b: 204 };
const COLOR_WARD_GOLD: RGB = { r: 246, g: 196, b: 92 };
const COLOR_CAVERN_ROCK: RGB = { r: 14, g: 15, b: 26 };
const COLOR_THERMAL: RGB = { r: 72, g: 228, b: 212 };
// Rev 5.0 6th Minimap 'chemistry' lens palette
const COLOR_CHEM_FIRE_CORE: RGB = { r: 255, g: 176, b: 56 };
const COLOR_CHEM_FIRE_EDGE: RGB = { r: 255, g: 76, b: 44 };
const COLOR_CHEM_ASH_VIOLET: RGB = { r: 210, g: 138, b: 236 };
const COLOR_CHEM_ASH_GOLD: RGB = { r: 244, g: 196, b: 108 };
const COLOR_CHEM_ICE_BRIDGE: RGB = { r: 112, g: 236, b: 255 };
const COLOR_CHEM_FROST: RGB = { r: 144, g: 198, b: 242 };
const COLOR_CHEM_AROMA: RGB = { r: 255, g: 212, b: 126 };
const COLOR_CHEM_HEAT: RGB = { r: 242, g: 148, b: 64 };

/**
 * Upgraded Rev 5.0 Topographic 6-Mode Island, Cavern & Chemistry Minimap Renderer (`IMinimapRenderer`).
 *
 * Modes:
 * - `'biomes'`: Directional hillshaded biomes + rivers + coastlines ALWAYS readable
 * - `'fog'`: Hillshaded topography clearly legible under translucent Miasma + vivid turquoise Sea-Fog + golden wards
 * - `'town'`: Color-coded structures, bridges, roads, villagers, pets & Cave Portals
 * - `'waves'`: High-contrast night threat radar showing creeping Sea-Fog, forecast sectors & active enemies
 * - `'caverns'`: Dedicated subterranean chamber view showing all 5 cavern zones, lightField, Portals & Deepheart Sanctum
 * - `'chemistry'`: Elemental sandbox lens showing active brushfires (amber-red), ash blooms (warm violet-gold),
 *                  frozen stream ice bridges (icy cyan), hearth heat halos, and downwind bakery/bonfire aromas!
 * Plus pulsing compass diamond markers for `discoveredRumors`!
 */
export class MinimapRenderer implements IMinimapRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly content: ContentRegistries;

  private mode: MinimapMode = 'biomes';

  private bufCanvas: BufferCanvas | null = null;
  private bufCtx: BufferCtx2D | null = null;
  private imgData: ImageData | null = null;
  private px32: Uint32Array | null = null;

  private cachedWidth = 0;
  private cachedHeight = 0;
  private cachedMiasmaVersion = -1;
  private cachedSeaFogVersion = -1;
  private cachedCavernVersion = -1;
  private cachedNavVersion = -1;
  private cachedTerrainVersion = -1;
  private cachedWaterVersion = -1;
  private cachedChemistryVersion = -1;
  private cachedMode: MinimapMode | null = null;

  constructor(canvas: HTMLCanvasElement, content: ContentRegistries) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.content = content;
  }

  public setMode(mode: MinimapMode): void {
    this.mode = mode;
  }

  public getMode(): MinimapMode {
    return this.mode;
  }

  private ensurePixelBuffer(width: number, height: number): boolean {
    if (this.bufCanvas && this.cachedWidth === width && this.cachedHeight === height) {
      return true;
    }
    const surface = createPixelSurface(width, height);
    if (!surface) return false;
    this.bufCanvas = surface.canvas;
    this.bufCtx = surface.ctx;
    this.imgData = surface.ctx.createImageData(width, height);
    this.px32 = new Uint32Array(this.imgData.data.buffer);
    this.cachedWidth = width;
    this.cachedHeight = height;
    this.cachedMiasmaVersion = -1;
    this.cachedSeaFogVersion = -1;
    this.cachedCavernVersion = -1;
    this.cachedNavVersion = -1;
    this.cachedTerrainVersion = -1;
    this.cachedWaterVersion = -1;
    this.cachedChemistryVersion = -1;
    this.cachedMode = null;
    return true;
  }

  private rebuildSurfaceBuffer(grid: WorldGrid, chemistry: ChemistryGrid): void {
    if (!this.bufCtx || !this.imgData || !this.px32) return;

    const w = grid.width;
    const h = grid.height;
    const px32 = this.px32;
    const elev = grid.elevation;
    const terrainArr = grid.terrainId;
    const biomeArr = grid.biomeIndex;
    const waterArr = grid.waterDepth;
    const flagsArr = grid.tileFlags;
    const miasmaArr = grid.islandMiasma;
    const seaFogArr = grid.seaFogCurr;
    const wardArr = grid.wardStrength;
    const chemAsh = chemistry.ash;
    const chemIce = chemistry.ice;
    const chemFrost = chemistry.frost;
    const chemFire = chemistry.fire;
    const chemHeat = chemistry.heat;
    const chemAroma = chemistry.aroma;
    const chemFert = chemistry.fertility;

    for (let ty = 0; ty < h; ty++) {
      const rowOff = ty * w;
      const yU = ty > 0 ? ty - 1 : 0;
      const yD = ty + 1 < h ? ty + 1 : h - 1;

      for (let tx = 0; tx < w; tx++) {
        const i = rowOff + tx;
        const terrain = terrainArr[i];
        const seaFog = seaFogArr[i];

        // 1. Deep & Shallow Ocean (always show coastline depth gradient!)
        if (terrain === TerrainId.DEEP_OCEAN || terrain === TerrainId.SHALLOW_WATER) {
          const depthT = clamp01((-elev[i]) / 3.2);
          let r = lerp(COLOR_SHALLOW_OCEAN.r, COLOR_DEEP_OCEAN.r, depthT);
          let g = lerp(COLOR_SHALLOW_OCEAN.g, COLOR_DEEP_OCEAN.g, depthT);
          let b = lerp(COLOR_SHALLOW_OCEAN.b, COLOR_DEEP_OCEAN.b, depthT);

          // Crisp shoreline surf highlight right next to land
          if (grid.coastalDist[i] === 0 && elev[i] > -0.45) {
            r = lerp(r, 118, 0.25);
            g = lerp(g, 168, 0.25);
            b = lerp(b, 188, 0.25);
          }

          if ((this.mode === 'waves' || this.mode === 'fog') && seaFog > 0.04) {
            const mixAmt = this.mode === 'waves' ? seaFog * 0.8 : seaFog * 0.58;
            r = lerp(r, COLOR_SEA_FOG.r, mixAmt);
            g = lerp(g, COLOR_SEA_FOG.g, mixAmt);
            b = lerp(b, COLOR_SEA_FOG.b, mixAmt);
          }

          px32[i] = packRgba32(r, g, b, 255);
          continue;
        }

        // 2. Directional NW Topographic Hillshading from continuous elevation!
        const xL = tx > 0 ? tx - 1 : 0;
        const xR = tx + 1 < w ? tx + 1 : w - 1;
        const dzdx = (elev[rowOff + xR] - elev[rowOff + xL]) * 0.5;
        const dzdy = (elev[yD * w + tx] - elev[yU * w + tx]) * 0.5;
        // Dot product of surface normal (-dzdx, -dzdy, 1) with NW sunlight (-0.62, -0.68, 0.40)
        const invLen = 1 / Math.hypot(dzdx, dzdy, 1.0);
        const ndl = (dzdx * 0.62 + dzdy * 0.68 + 0.4) * invLen;
        const hillShade = clamp(0.66 + ndl * 0.56, 0.54, 1.32);

        // Elevation contour lift (Obsidian Mountain peaks pop visibly!)
        const peakLift = clamp01((elev[i] - 5.5) / 10.0) * 0.22;

        const bIdx = clamp(biomeArr[i], 0, SURFACE_BIOME_RGB.length - 1);
        const base = SURFACE_BIOME_RGB[bIdx];
        const accent = SURFACE_ACCENT_RGB[bIdx];

        let r = base.r;
        let g = base.g;
        let b = base.b;

        if (this.mode === 'biomes') {
          r = lerp(r, accent.r, 0.24);
          g = lerp(g, accent.g, 0.24);
          b = lerp(b, accent.b, 0.24);
        }

        // Coastline beach, steep cliffs, freshwater rivers/ponds & paved roads
        if (terrain === TerrainId.FRESHWATER_STREAM || waterArr[i] > 0.08) {
          const waterCol = terrain === TerrainId.FRESHWATER_POND ? COLOR_POND : COLOR_STREAM;
          r = waterCol.r;
          g = waterCol.g;
          b = waterCol.b;
        } else if (terrain === TerrainId.CLIFF_ROCK || grid.slope[i] > 0.55) {
          r = lerp(r, COLOR_CLIFF.r, 0.72);
          g = lerp(g, COLOR_CLIFF.g, 0.72);
          b = lerp(b, COLOR_CLIFF.b, 0.72);
        } else if (terrain === TerrainId.SHOALS_BEACH) {
          r = lerp(r, COLOR_COAST_SAND.r, 0.55);
          g = lerp(g, COLOR_COAST_SAND.g, 0.55);
          b = lerp(b, COLOR_COAST_SAND.b, 0.55);
        }

        if ((flagsArr[i] & (TILE_FLAG_PATH | TILE_FLAG_PATH_TIER2 | TILE_FLAG_PIER)) !== 0) {
          r = lerp(r, COLOR_PATH.r, 0.68);
          g = lerp(g, COLOR_PATH.g, 0.68);
          b = lerp(b, COLOR_PATH.b, 0.68);
        }

        // Apply crisp topographic hillshading & highland peak highlight
        const shade = hillShade + peakLift;
        r = clamp(r * shade, 0, 255);
        g = clamp(g * shade, 0, 255);
        b = clamp(b * shade, 0, 255);

        // Mode-specific atmospheric overlay (ALWAYS preserving topographic legibility!)
        const miasma = miasmaArr[i];
        const ward = wardArr[i];

        if (this.mode === 'biomes') {
          // NEVER blank out biomes under Miasma! Only subtle cool moonlight dim (0.78x)
          if (miasma > 0.4) {
            const dim = lerp(1.0, 0.76, clamp01(miasma));
            r = r * dim;
            g = g * dim;
            b = clamp(b * dim + 10, 0, 255);
          }
        } else if (this.mode === 'fog') {
          // Translucent Miasma tint (<= 0.52 mix so mountains & rivers stay clearly visible!)
          if (miasma > 0.04) {
            const mMix = miasma * 0.50;
            r = lerp(r, COLOR_MIASMA.r, mMix);
            g = lerp(g, COLOR_MIASMA.g, mMix);
            b = lerp(b, COLOR_MIASMA.b, mMix);
          }
          if (ward > 0.25 && miasma < 0.35) {
            const wRim = clamp01((ward - 0.25) * 0.28);
            r = lerp(r, COLOR_WARD_GOLD.r, wRim);
            g = lerp(g, COLOR_WARD_GOLD.g, wRim);
            b = lerp(b, COLOR_WARD_GOLD.b, wRim);
          }
          if (seaFog > 0.04) {
            r = lerp(r, COLOR_SEA_FOG.r, seaFog * 0.74);
            g = lerp(g, COLOR_SEA_FOG.g, seaFog * 0.74);
            b = lerp(b, COLOR_SEA_FOG.b, seaFog * 0.74);
          }
        } else if (this.mode === 'town') {
          const mMix = miasma * 0.44;
          r = lerp(r * 0.88, COLOR_MIASMA.r, mMix);
          g = lerp(g * 0.88, COLOR_MIASMA.g, mMix);
          b = lerp(b * 0.88, COLOR_MIASMA.b, mMix);
        } else if (this.mode === 'chemistry') {
          // Muted high-contrast slate topography so elemental chemistry layers pop cleanly!
          const luma = r * 0.299 + g * 0.587 + b * 0.114;
          r = lerp(r * 0.42, luma * 0.46, 0.52);
          g = lerp(g * 0.44, luma * 0.48, 0.52);
          b = lerp(b * 0.52, luma * 0.58, 0.52);

          // 1. Downwind bakery/bonfire/offering aromas (soft golden-peach plume)
          const aroma = chemAroma[i];
          if (aroma > 0.06) {
            const aMix = clamp01(aroma * 0.72);
            r = lerp(r, COLOR_CHEM_AROMA.r, aMix);
            g = lerp(g, COLOR_CHEM_AROMA.g, aMix);
            b = lerp(b, COLOR_CHEM_AROMA.b, aMix);
          }

          // 2. Ash-Enriched Soil & High-Fertility Blooms (warm violet-gold)
          const ash = chemAsh[i];
          const fertBoost = clamp01((chemFert[i] - 0.95) / 0.55);
          if (ash > 0.04 || fertBoost > 0.15) {
            const strength = clamp01(Math.max(ash * 0.92, fertBoost * 0.55));
            const ashR = lerp(COLOR_CHEM_ASH_VIOLET.r, COLOR_CHEM_ASH_GOLD.r, clamp01(ash * 0.75 + 0.15));
            const ashG = lerp(COLOR_CHEM_ASH_VIOLET.g, COLOR_CHEM_ASH_GOLD.g, clamp01(ash * 0.75 + 0.15));
            const ashB = lerp(COLOR_CHEM_ASH_VIOLET.b, COLOR_CHEM_ASH_GOLD.b, clamp01(ash * 0.75 + 0.15));
            r = lerp(r, ashR, strength * 0.82);
            g = lerp(g, ashG, strength * 0.82);
            b = lerp(b, ashB, strength * 0.82);
          }

          // 3. Frozen Stream Ice Bridges & Frost (vivid icy cyan)
          const iceVal = chemIce[i];
          const frostVal = chemFrost[i];
          if (iceVal >= ICE_FREEZE_THRESHOLD) {
            const iceMix = clamp01(0.75 + ((iceVal - ICE_FREEZE_THRESHOLD) / 95) * 0.25);
            r = lerp(r, COLOR_CHEM_ICE_BRIDGE.r, iceMix);
            g = lerp(g, COLOR_CHEM_ICE_BRIDGE.g, iceMix);
            b = lerp(b, COLOR_CHEM_ICE_BRIDGE.b, iceMix);
          } else if (iceVal > 40 || frostVal > 0.25) {
            const fMix = clamp01(Math.max(iceVal / ICE_FREEZE_THRESHOLD * 0.65, frostVal * 0.55));
            r = lerp(r, COLOR_CHEM_FROST.r, fMix);
            g = lerp(g, COLOR_CHEM_FROST.g, fMix);
            b = lerp(b, COLOR_CHEM_FROST.b, fMix);
          }

          // 4. Warm Hearth/Bonfire Heat Halos
          const heatVal = chemHeat[i];
          if (heatVal > 0.12) {
            const hMix = clamp01(heatVal * 0.52);
            r = lerp(r, COLOR_CHEM_HEAT.r, hMix);
            g = lerp(g, COLOR_CHEM_HEAT.g, hMix);
            b = lerp(b, COLOR_CHEM_HEAT.b, hMix);
          }

          // 5. Active Brushfires (vivid amber-red highest priority!)
          const fireVal = chemFire[i];
          if (fireVal > 8) {
            const ft = clamp01(fireVal / 255);
            const fireR = lerp(COLOR_CHEM_FIRE_EDGE.r, COLOR_CHEM_FIRE_CORE.r, ft * 0.55);
            const fireG = lerp(COLOR_CHEM_FIRE_EDGE.g, COLOR_CHEM_FIRE_CORE.g, ft * 0.55);
            const fireB = lerp(COLOR_CHEM_FIRE_EDGE.b, COLOR_CHEM_FIRE_CORE.b, ft * 0.55);
            r = lerp(r, fireR, clamp01(0.75 + ft * 0.25));
            g = lerp(g, fireG, clamp01(0.75 + ft * 0.25));
            b = lerp(b, fireB, clamp01(0.75 + ft * 0.25));
          }
        } else {
          // 'waves' / threats radar mode
          r = lerp(r * 0.58, COLOR_SEA_FOG.r, seaFog * 0.88);
          g = lerp(g * 0.58, COLOR_SEA_FOG.g, seaFog * 0.88);
          b = lerp(b * 0.58, COLOR_SEA_FOG.b, seaFog * 0.88);
        }

        px32[i] = packRgba32(r, g, b, 255);
      }
    }

    this.bufCtx.putImageData(this.imgData, 0, 0);
  }

  private rebuildCavernBuffer(grid: WorldGrid, cavern: CavernGrid): void {
    if (!this.bufCtx || !this.imgData || !this.px32) return;

    const w = cavern.width;
    const h = cavern.height;
    const px32 = this.px32;

    for (let ty = 0; ty < h; ty++) {
      const rowOff = ty * w;
      for (let tx = 0; tx < w; tx++) {
        const i = rowOff + tx;
        if (cavern.solid[i] !== 0) {
          // Subtle ghosted island coastline silhouette behind solid bedrock for spatial orientation!
          const isOcean = grid.terrainId[i] <= TerrainId.SHALLOW_WATER;
          if (isOcean) {
            px32[i] = packRgba32(7, 10, 20, 255);
          } else {
            const elevHint = clamp01((grid.elevation[i] + 1) / 16) * 14;
            px32[i] = packRgba32(
              COLOR_CAVERN_ROCK.r + elevHint * 0.6,
              COLOR_CAVERN_ROCK.g + elevHint * 0.5,
              COLOR_CAVERN_ROCK.b + elevHint,
              255,
            );
          }
          continue;
        }

        const bIdx = clamp(cavern.biomeIndex[i], 0, CAVERN_FLOOR_RGB.length - 1);
        const floorCol = CAVERN_FLOOR_RGB[bIdx];
        const glowCol = CAVERN_GLOW_RGB[bIdx];
        const light = clamp01(0.38 + cavern.lightField[i] * 0.45);

        let r = lerp(floorCol.r * 1.4, glowCol.r, 0.36) * light;
        let g = lerp(floorCol.g * 1.4, glowCol.g, 0.36) * light;
        let b = lerp(floorCol.b * 1.4, glowCol.b, 0.36) * light;

        if (cavern.waterDepth[i] > 0.05) {
          r = lerp(r, COLOR_THERMAL.r, 0.72);
          g = lerp(g, COLOR_THERMAL.g, 0.72);
          b = lerp(b, COLOR_THERMAL.b, 0.72);
        }
        if ((cavern.tileFlags[i] & TILE_FLAG_PATH) !== 0) {
          r = lerp(r, 185, 0.42);
          g = lerp(g, 195, 0.42);
          b = lerp(b, 215, 0.42);
        }

        px32[i] = packRgba32(r, g, b, 255);
      }
    }

    this.bufCtx.putImageData(this.imgData, 0, 0);
  }

  public render(
    snapshot: WorldSnapshot,
    cameraViewport: { minCol: number; maxCol: number; minRow: number; maxRow: number },
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const grid = snapshot.grid;
    const cavern = snapshot.cavern;
    const cw = Math.max(1, this.canvas.width);
    const ch = Math.max(1, this.canvas.height);

    if (this.ensurePixelBuffer(grid.width, grid.height)) {
      const chemVersion = snapshot.chemistry?.chemistryVersion ?? snapshot.chemistryVersion;
      const needsRebuild =
        this.mode !== this.cachedMode ||
        (this.mode === 'caverns'
          ? snapshot.cavernVersion !== this.cachedCavernVersion
          : this.mode === 'chemistry'
            ? chemVersion !== this.cachedChemistryVersion ||
              grid.terrainVersion !== this.cachedTerrainVersion ||
              grid.waterVersion !== this.cachedWaterVersion
            : snapshot.miasmaVersion !== this.cachedMiasmaVersion ||
              snapshot.seaFogVersion !== this.cachedSeaFogVersion ||
              grid.navVersion !== this.cachedNavVersion ||
              grid.terrainVersion !== this.cachedTerrainVersion ||
              grid.waterVersion !== this.cachedWaterVersion);

      if (needsRebuild) {
        if (this.mode === 'caverns') {
          this.rebuildCavernBuffer(grid, cavern);
        } else {
          this.rebuildSurfaceBuffer(grid, snapshot.chemistry);
        }
        this.cachedMiasmaVersion = snapshot.miasmaVersion;
        this.cachedSeaFogVersion = snapshot.seaFogVersion;
        this.cachedCavernVersion = snapshot.cavernVersion;
        this.cachedNavVersion = grid.navVersion;
        this.cachedTerrainVersion = grid.terrainVersion;
        this.cachedWaterVersion = grid.waterVersion;
        this.cachedChemistryVersion = chemVersion;
        this.cachedMode = this.mode;
      }

      if (this.bufCanvas) {
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(this.bufCanvas, 0, 0, cw, ch);
      }
    } else {
      ctx.fillStyle = '#080c18';
      ctx.fillRect(0, 0, cw, ch);
    }

    const sx = cw / Math.max(1, grid.width);
    const sy = ch / Math.max(1, grid.height);
    const isCavernMode = this.mode === 'caverns';
    const targetLayer = isCavernMode ? 1 : 0;

    // 1. Buildings matching active minimap layer
    for (const b of snapshot.buildings.values()) {
      if (b.layer !== targetLayer) continue;
      const def = this.content.buildings.get(b.defId);
      if (b.defId === 'cabin_hearth') {
        ctx.fillStyle = '#fff3c4';
      } else if (b.ruined) {
        ctx.fillStyle = '#ff6b6b';
      } else if (b.defId === 'cavern_lantern') {
        ctx.fillStyle = '#54e5d1';
      } else if (b.defId === 'timber_bridge' || b.defId === 'stone_stepping_ford') {
        ctx.fillStyle = '#d49a6a';
      } else if (b.defId === 'hearth_bonfire') {
        ctx.fillStyle = '#ff9c38';
      } else if (def.isFogAnchor) {
        ctx.fillStyle = '#ffd166';
      } else if (this.mode === 'town') {
        ctx.fillStyle =
          def.category === 'homes'
            ? '#ffb84d'
            : def.category === 'workplaces'
              ? '#76f7df'
              : '#94c5ff';
      } else {
        ctx.fillStyle = 'rgba(255, 209, 102, 0.8)';
      }
      ctx.fillRect(
        b.tx * sx,
        b.ty * sy,
        Math.max(2.2, b.width * sx),
        Math.max(2.2, b.height * sy),
      );
    }

    // 2. Cave Portals (diamond markers on both Surface Biomes/Town/Fog AND Caverns modes!)
    for (let i = 0; i < snapshot.portals.length; i++) {
      const p = snapshot.portals[i];
      if (!isCavernMode && !p.discovered && this.mode !== 'biomes') continue;
      const px = ((isCavernMode ? p.cavernTx : p.surfaceTx) + 0.5) * sx;
      const py = ((isCavernMode ? p.cavernTy : p.surfaceTy) + 0.5) * sy;
      const r = Math.max(2.8, sx * 1.15);

      ctx.fillStyle = p.discovered ? '#54e5d1' : '#b85cff';
      ctx.strokeStyle = '#0c0d18';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px, py - r);
      ctx.lineTo(px + r, py);
      ctx.lineTo(px, py + r);
      ctx.lineTo(px - r, py);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // 3. Shrines (Surface 8 Shrines OR Deepheart Sanctum in Caverns mode!)
    for (const sh of snapshot.shrines.values()) {
      if (sh.layer !== targetLayer) continue;
      if (!isCavernMode && !sh.cleansed && !sh.discovered && this.mode !== 'biomes') continue;
      ctx.fillStyle = sh.cleansed ? '#76f7df' : isCavernMode ? '#d8a6ff' : '#c9a7ff';
      const x = (sh.tx + 0.5) * sx;
      const y = (sh.ty + 0.5) * sy;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(2.8, sx * 1.2), 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. Villagers & Pets on active layer
    if (this.mode === 'town' || this.mode === 'fog' || isCavernMode) {
      ctx.fillStyle = '#9be8ff';
      for (const v of snapshot.villagers.values()) {
        if (v.indoors || v.layer !== targetLayer) continue;
        ctx.fillRect(v.x * sx - 1.1, v.y * sy - 1.1, 2.4, 2.4);
      }
      ctx.fillStyle = '#ff9ebb';
      for (const p of snapshot.pets.values()) {
        if (!p.adopted || p.layer !== targetLayer) continue;
        ctx.fillRect(p.x * sx - 1.1, p.y * sy - 1.1, 2.4, 2.4);
      }
    }

    // 5. Active Brushfires highlight in 'chemistry' lens & Wave Forecast / Enemies on surface modes
    if (!isCavernMode) {
      if (this.mode === 'chemistry' && snapshot.chemistry.activeFireCount > 0) {
        const fireList = snapshot.chemistry.activeFireIndices;
        const count = Math.min(snapshot.chemistry.activeFireCount, fireList.length);
        ctx.fillStyle = '#ff542e';
        for (let i = 0; i < count; i++) {
          const idx = fireList[i];
          const fx = (idx % grid.width + 0.5) * sx;
          const fy = (Math.floor(idx / grid.width) + 0.5) * sy;
          ctx.beginPath();
          ctx.arc(fx, fy, Math.max(2.4, sx * 1.1), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (snapshot.waveForecast && (this.mode === 'waves' || snapshot.phase === 'dusk')) {
        ctx.fillStyle =
          snapshot.waveForecast.moonModifier === 'blood_moon' ? '#ff4f6d' : '#ffbf5e';
        for (const sec of snapshot.waveForecast.sectors) {
          ctx.beginPath();
          ctx.arc((sec.coastalX + 0.5) * sx, (sec.coastalY + 0.5) * sy, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (snapshot.enemies.size > 0) {
        ctx.fillStyle = '#ff4f6d';
        for (const e of snapshot.enemies.values()) {
          if (e.layer !== 0) continue;
          ctx.fillRect(e.x * sx - 1.3, e.y * sy - 1.3, 2.8, 2.8);
        }
      }
    }

    // 5b. Discovered Villager Rumor Pins (pulsing compass diamond markers!)
    const rumors = snapshot.discoveredRumors;
    if (rumors && rumors.length > 0) {
      const pulse = 0.5 + 0.5 * Math.sin(snapshot.tick * 0.14);
      for (let i = 0; i < rumors.length; i++) {
        const rumor = rumors[i];
        if (rumor.layer !== targetLayer) continue;
        const rxPin = (rumor.tx + 0.5) * sx;
        const ryPin = (rumor.ty + 0.5) * sy;
        const baseR = Math.max(3.2, sx * 1.35);
        const haloR = baseR + 1.8 + pulse * 2.2;

        let pinColor = '#ffd166';
        if (rumor.kind === 'undiscovered_portal' || rumor.kind === 'scenic_waterfall') {
          pinColor = '#76f7df';
        } else if (rumor.kind === 'glowcap_hollow') {
          pinColor = '#d49cff';
        } else if (rumor.kind === 'fox_den') {
          pinColor = '#ff9e5e';
        }

        // Pulsing compass halo ring
        ctx.strokeStyle = pinColor;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(rxPin, ryPin, haloR, 0, Math.PI * 2);
        ctx.stroke();

        // Crisp 4-point compass diamond pin
        ctx.fillStyle = pinColor;
        ctx.strokeStyle = '#0c0d18';
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(rxPin, ryPin - baseR);
        ctx.lineTo(rxPin + baseR * 0.72, ryPin);
        ctx.lineTo(rxPin, ryPin + baseR);
        ctx.lineTo(rxPin - baseR * 0.72, ryPin);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }

    // 6. Camera Viewport Frame
    const rx = cameraViewport.minCol * sx;
    const ry = cameraViewport.minRow * sy;
    const rw = Math.max(6, (cameraViewport.maxCol - cameraViewport.minCol + 1) * sx);
    const rh = Math.max(6, (cameraViewport.maxRow - cameraViewport.minRow + 1) * sy);
    ctx.strokeStyle = isCavernMode ? '#54e5d1' : '#ffd166';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1);
  }

  public screenToWorld(
    clientX: number,
    clientY: number,
    snapshot: WorldSnapshot,
  ): { wx: number; wy: number } | null {
    if (typeof this.canvas.getBoundingClientRect !== 'function') return null;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    const u = (clientX - rect.left) / rect.width;
    const v = (clientY - rect.top) / rect.height;
    if (u < 0 || u > 1 || v < 0 || v > 1) return null;

    return {
      wx: clamp(u * snapshot.grid.width, 0, snapshot.grid.width - 0.001),
      wy: clamp(v * snapshot.grid.height, 0, snapshot.grid.height - 0.001),
    };
  }
}
