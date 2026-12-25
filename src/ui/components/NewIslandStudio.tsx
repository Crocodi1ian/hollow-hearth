import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ContentRegistries } from '../../content/registry.ts';
import type { MapSizePreset, StartPreset } from '../../core/types.ts';
import { generateIslandV4 } from '../../world/islandGen.ts';
import { BIOME_INDEX_TO_ID, TerrainId } from '../../world/types.ts';
import { useHud } from '../context.ts';
import { useFocusTrap } from '../hooks/useFocusTrap.ts';
import {
  CavernArchIcon,
  Compass,
  Home,
  Mountain,
  RefreshCw,
  Sparkles,
  Users,
  X,
} from '../icons/GameIcons.tsx';
import { sanitizeSeedInput } from '../store.ts';

const MAP_SIZE_CARDS: readonly {
  readonly size: MapSizePreset;
  readonly title: string;
  readonly sub: string;
}[] = [
  { size: 64, title: '64×64 Cozy Cove', sub: 'Snug & brisk' },
  { size: 80, title: '80×80 Standard Isle', sub: 'Balanced (Default)' },
  { size: 96, title: '96×96 Grand Isle', sub: 'Expansive valleys' },
  { size: 128, title: '128×128 Sovereign', sub: 'Epic archipelago' },
];

const START_PRESETS: readonly {
  readonly preset: StartPreset;
  readonly title: string;
  readonly sub: string;
}[] = [
  {
    preset: 'lone_cabin',
    title: 'Day 1 Lone Cabin',
    sub: 'Guided clearing with Cabin Hearth, Bramble & starter pumpkin.',
  },
  {
    preset: 'quick_hamlet',
    title: 'Quick Start Hamlet',
    sub: 'Skip Day-1 intro: begins with Cottage, Mill, Beacon, Barnaby & Pippa.',
  },
];

interface PreviewMetrics {
  readonly genMs: number;
  readonly peakElevationM: number;
  readonly portalsCount: number;
  readonly waterfallsCount: number;
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = Number.parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function renderTopographicPreview(
  canvas: HTMLCanvasElement,
  seed: string,
  mapSize: MapSizePreset,
  content: ContentRegistries,
): PreviewMetrics {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const world = generateIslandV4(
    { seed: sanitizeSeedInput(seed), width: mapSize, height: mapSize, generatorVersion: 5 },
    content,
  );
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  const ctx = canvas.getContext('2d');
  let peakElev = 0;

  const { grid, cabinAnchor, portals, waterfalls } = world;
  const w = grid.width;
  const h = grid.height;
  for (let i = 0; i < grid.elevation.length; i++) {
    if (grid.elevation[i] > peakElev) peakElev = grid.elevation[i];
  }

  if (ctx) {
    const outW = canvas.width;
    const outH = canvas.height;
    const img = ctx.createImageData(outW, outH);
    const data = img.data;

    const biomeColors: [number, number, number][] = BIOME_INDEX_TO_ID.map((id) =>
      parseHexRgb(content.biomes.get(id).paletteReclaimed.ground),
    );

    for (let py = 0; py < outH; py++) {
      const ty = Math.min(h - 1, Math.floor((py / outH) * h));
      for (let px = 0; px < outW; px++) {
        const tx = Math.min(w - 1, Math.floor((px / outW) * w));
        const idx = ty * w + tx;
        const elev = grid.elevation[idx];
        const terrain = grid.terrainId[idx];
        const depth = grid.waterDepth[idx];
        const outIdx = (py * outW + px) * 4;

        let r: number;
        let g: number;
        let b: number;

        if (terrain === TerrainId.DEEP_OCEAN) {
          r = 16;
          g = 24;
          b = 44;
        } else if (terrain === TerrainId.SHALLOW_WATER) {
          r = 28;
          g = 62;
          b = 88;
        } else if (
          terrain === TerrainId.FRESHWATER_STREAM ||
          terrain === TerrainId.FRESHWATER_POND ||
          depth > 0.08
        ) {
          r = 74;
          g = 178;
          b = 204;
        } else {
          const base = biomeColors[grid.biomeIndex[idx]] ?? [70, 82, 62];
          const leftE = tx > 0 ? grid.elevation[idx - 1] : elev;
          const upE = ty > 0 ? grid.elevation[idx - w] : elev;
          const shade = Math.max(
            0.68,
            Math.min(1.36, 1 + (elev - leftE) * 0.22 + (elev - upE) * 0.18),
          );
          const elevLift = Math.max(0, elev) * 4.5;
          const isCliff = terrain === TerrainId.CLIFF_ROCK || grid.slope[idx] > 0.55;
          r = Math.min(255, Math.round((isCliff ? 92 : base[0]) * shade + elevLift));
          g = Math.min(255, Math.round((isCliff ? 86 : base[1]) * shade + elevLift));
          b = Math.min(255, Math.round((isCliff ? 106 : base[2]) * shade + elevLift));

          if (Math.abs((elev % 2.5) - 1.25) < 0.08 && elev > 1.2) {
            r = Math.round(r * 0.86);
            g = Math.round(g * 0.86);
            b = Math.round(b * 0.86);
          }
        }

        data[outIdx] = r;
        data[outIdx + 1] = g;
        data[outIdx + 2] = b;
        data[outIdx + 3] = 255;
      }
    }

    ctx.putImageData(img, 0, 0);

    for (const p of portals) {
      const cx = ((p.surfaceTx + 0.5) / w) * outW;
      const cy = ((p.surfaceTy + 0.5) / h) * outH;
      ctx.fillStyle = '#54e5d1';
      ctx.strokeStyle = '#0e0b1a';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 4.5);
      ctx.lineTo(cx + 4.5, cy);
      ctx.lineTo(cx, cy + 4.5);
      ctx.lineTo(cx - 4.5, cy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    for (const wf of waterfalls) {
      const wx = ((wf.tx + 0.5) / w) * outW;
      const wy = ((wf.ty + 0.5) / h) * outH;
      ctx.fillStyle = '#d9fbff';
      ctx.beginPath();
      ctx.arc(wx, wy, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }

    const hx = ((cabinAnchor.tx + 1.5) / w) * outW;
    const hy = ((cabinAnchor.ty + 1.5) / h) * outH;
    ctx.fillStyle = '#ffd166';
    ctx.strokeStyle = '#1a1118';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(hx, hy, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  return {
    genMs: Math.max(1, Math.round(t1 - t0)),
    peakElevationM: Number(peakElev.toFixed(1)),
    portalsCount: portals.length,
    waterfallsCount: waterfalls.length,
  };
}

/**
 * New Island Studio Modal with Live <50ms Procedural Topographic Preview Canvas,
 * Creative Free-Build toggle, and WCAG 2.2 `focus-trap` (`A11Y-3` fixed!).
 */
export function NewIslandStudio(): JSX.Element | null {
  const { content, store, callbacks } = useHud();
  const open = store.newIslandModalOpenSignal.value;
  const draft = store.newIslandDraftSignal.value;
  const modalRef = useRef<HTMLDivElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const [metrics, setMetrics] = useState<PreviewMetrics>({
    genMs: 18,
    peakElevationM: 12.4,
    portalsCount: 4,
    waterfallsCount: 2,
  });

  useFocusTrap({
    active: open,
    containerRef: modalRef,
    onDeactivate: () => store.setNewIslandModalOpen(false),
    allowOutsideClick: true,
    escapeDeactivates: true,
    returnFocusOnDeactivate: true,
    returnFocusSelector: '[data-testid="new-island-btn"]',
  });

  useEffect(() => {
    if (!open) return;
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const timer = setTimeout(() => {
      const m = renderTopographicPreview(canvas, draft.seed, draft.mapSize, content);
      setMetrics(m);
    }, 16);
    return () => clearTimeout(timer);
  }, [open, draft.seed, draft.mapSize, content]);

  if (!open) return null;

  return (
    <div
      ref={modalRef}
      tabIndex={-1}
      class="hh-modal-backdrop hh-interactive"
      role="dialog"
      aria-modal="true"
      aria-label="New Island Studio"
      data-testid="new-island-studio"
      data-focus-scope="new-island"
      onPointerDown={(ev) => {
        if (ev.target === ev.currentTarget) {
          callbacks.onUiClick();
          store.setNewIslandModalOpen(false);
        }
      }}
    >
      <div class="hh-studio-card hh-pod">
        <header class="hh-studio-head">
          <div class="hh-inline-icon">
            <Compass size={20} color="#f6b756" />
            <h2>New Island Studio</h2>
          </div>
          <button
            type="button"
            class="hh-icon-btn"
            aria-label="Close New Island Studio"
            onClick={() => {
              callbacks.onUiClick();
              store.setNewIslandModalOpen(false);
            }}
          >
            <X size={18} />
          </button>
        </header>

        <div class="hh-studio-grid">
          <div class="hh-studio-preview-col">
            <div class="hh-topo-frame">
              <canvas
                ref={previewCanvasRef}
                width={256}
                height={256}
                class="hh-topo-canvas"
                role="img"
                aria-label={`Procedural topographic preview for seed ${sanitizeSeedInput(draft.seed)}, ${draft.mapSize} by ${draft.mapSize} island`}
                data-testid="topo-preview-canvas"
              />
              <div class="hh-topo-legend">
                <span class="hh-topo-dot hh-topo-dot--cabin">Cabin</span>
                <span class="hh-topo-dot hh-topo-dot--cave">Caves ({metrics.portalsCount})</span>
                <span class="hh-topo-dot hh-topo-dot--water">Falls ({metrics.waterfallsCount})</span>
              </div>
            </div>

            <div class="hh-topo-stats">
              <div class="hh-topo-stat">
                <Mountain size={14} color="#f6b756" />
                <span>Peak</span>
                <strong class="hh-num">{metrics.peakElevationM}m</strong>
              </div>
              <div class="hh-topo-stat">
                <CavernArchIcon size={14} />
                <span>Caves</span>
                <strong class="hh-num">{metrics.portalsCount}</strong>
              </div>
              <div class="hh-topo-stat">
                <Sparkles size={14} color="#6be7d5" />
                <span>Gen</span>
                <strong class="hh-num">{metrics.genMs}ms</strong>
              </div>
            </div>
          </div>

          <div class="hh-studio-form-col">
            <div class="hh-studio-field">
              <label class="hh-section-label" for="island-seed-input">
                Island Seed
              </label>
              <div class="hh-seed-row">
                <input
                  id="island-seed-input"
                  type="text"
                  maxLength={28}
                  class="hh-input"
                  value={draft.seed}
                  onInput={(ev) =>
                    store.updateNewIslandDraft({
                      seed: (ev.currentTarget as HTMLInputElement).value,
                    })
                  }
                />
                <button
                  type="button"
                  class="hh-btn hh-btn--secondary hh-btn--sm"
                  data-testid="roll-seed-btn"
                  onClick={() => {
                    callbacks.onUiClick();
                    store.randomizeNewIslandSeed();
                  }}
                >
                  <RefreshCw size={15} />
                  Roll Seed
                </button>
              </div>
            </div>

            <div class="hh-studio-field">
              <div class="hh-section-label">Island Scale</div>
              <div class="hh-size-grid">
                {MAP_SIZE_CARDS.map((card) => (
                  <button
                    key={card.size}
                    type="button"
                    data-map-size={card.size}
                    class={draft.mapSize === card.size ? 'hh-choice-card is-active' : 'hh-choice-card'}
                    onClick={() => {
                      callbacks.onUiClick();
                      store.updateNewIslandDraft({ mapSize: card.size });
                    }}
                  >
                    <strong>{card.title}</strong>
                    <span>{card.sub}</span>
                  </button>
                ))}
              </div>
            </div>

            <div class="hh-studio-field">
              <div class="hh-section-label">Opening Homestead</div>
              <div class="hh-preset-grid">
                {START_PRESETS.map((p) => (
                  <button
                    key={p.preset}
                    type="button"
                    class={draft.startPreset === p.preset ? 'hh-choice-card is-active' : 'hh-choice-card'}
                    onClick={() => {
                      callbacks.onUiClick();
                      store.updateNewIslandDraft({ startPreset: p.preset });
                    }}
                  >
                    <div class="hh-inline-icon">
                      {p.preset === 'lone_cabin' ? <Home size={14} /> : <Users size={14} />}
                      <strong>{p.title}</strong>
                    </div>
                    <span>{p.sub}</span>
                  </button>
                ))}
              </div>
            </div>

            <div class="hh-studio-field">
              <div class="hh-section-label">Challenge &amp; Sandbox</div>
              <div class="hh-segmented">
                {Object.values(content.difficulties).map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    class={draft.difficulty === d.id ? 'hh-seg-btn is-active' : 'hh-seg-btn'}
                    onClick={() => {
                      callbacks.onUiClick();
                      store.updateNewIslandDraft({ difficulty: d.id });
                    }}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
              <label class="hh-toggle-row hh-toggle-row--compact">
                <span>Peaceful Eternal Autumn (No coastal raids)</span>
                <input
                  type="checkbox"
                  checked={draft.peacefulMode}
                  onChange={(ev) => {
                    callbacks.onUiClick();
                    store.updateNewIslandDraft({
                      peacefulMode: (ev.currentTarget as HTMLInputElement).checked,
                    });
                  }}
                />
              </label>
              <label class="hh-toggle-row hh-toggle-row--compact">
                <span>Creative Free-Build (Zero costs, all 33 props &amp; sculpt tools)</span>
                <input
                  type="checkbox"
                  checked={Boolean(draft.creativeFreeBuild)}
                  onChange={(ev) => {
                    callbacks.onUiClick();
                    store.updateNewIslandDraft({
                      creativeFreeBuild: (ev.currentTarget as HTMLInputElement).checked,
                    });
                  }}
                />
              </label>
            </div>
          </div>
        </div>

        <footer class="hh-studio-foot">
          <button
            type="button"
            class="hh-btn hh-btn--secondary hh-btn--md"
            onClick={() => {
              callbacks.onUiClick();
              store.setNewIslandModalOpen(false);
            }}
          >
            Back
          </button>
          <button
            type="button"
            class="hh-btn hh-btn--primary hh-btn--md"
            data-testid="launch-island-btn"
            onClick={() => {
              callbacks.onUiClick();
              callbacks.onNewIsland(store.toNewGameOptions());
            }}
          >
            <Sparkles size={16} />
            Set Sail to {sanitizeSeedInput(draft.seed)}
          </button>
        </footer>
      </div>
    </div>
  );
}
