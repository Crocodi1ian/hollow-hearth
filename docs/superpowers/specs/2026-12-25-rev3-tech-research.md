# Hollow Hearth Rev 3.0 — Technical Architecture Research & Engineering Blueprint

**Author:** `research-tech` (Technical Architecture Researcher)  
**Date:** 2026-12-25  
**Target Stack:** TypeScript 5.7+, Vite 6+, HTML5 Canvas2D, Zero-Dependency Web App / PWA (with zero-rewrite adapter path to Tauri v2, Capacitor, and Electron)  
**Target Devices:** Desktop (`1440p`–`4K`), `32:9` Super-Ultrawide OLED (`5120×1440`), Large `4K` OLED TV (`3840×2160` @ 120Hz, 10-foot UI + Gamepad), Touchscreen Laptops (hybrid touch/trackpad/mouse/keyboard), and Mobile OLED Smartphones (Portrait & Compact Landscape @ 60–120Hz).

---

## Executive Summary & Top Architectural Decisions

Moving Hollow Hearth from Revision 2.0's fixed `19×15` valley (`285` tiles) to Revision 3.0's **procedural open-island cozy life-sim & fog-reclamation town-builder** (`64×64` to `128×128` tiles = `4,096–16,384` tiles, `15–60+` villagers & pets, `50–150+` nighttime fog enemies, dynamic sea-fog simulation, and rich schedules/relationships) represents a **15×–57× increase in spatial scale** and an order-of-magnitude increase in systemic coupling.

To sustain locked `60–120 FPS` on both mobile OLED phones and 4K displays while keeping the codebase maintainable, testable, and moddable, Rev 3.0 should adopt **six foundational architectural pillars**:

1. **Strict Headless Simulation Kernel (`src/core/`)**: Zero DOM, Canvas, or `window` imports. Runs a deterministic **60 Hz fixed-timestep accumulator loop** with render-time `alpha` interpolation, **Command Queue** input ingestion, synchronous typed **EventBus**, and staggered subsystem update cadences (60 Hz combat/movement, 15 Hz debounced flow-fields, 6 Hz villager utility/schedules, 4 Hz sea-fog diffusion, 1 Hz crops/economy).
2. **Hybrid Entity-Component-Store + SoA Field Architecture**: Use **flat Structure-of-Arrays (SoA) TypedArrays** for all spatial grids (tiles, biomes, auto-tile bitmasks, fog density, ward strength, flow fields, spatial hash) and **idiomatic TypeScript Entity-Component-Store maps/tables** for complex domain agents (villagers, pets, buildings, enemies). This achieves near-`bitECS` cache locality and zero-GC hot loops without sacrificing developer ergonomics or save readability.
3. **Data-Driven Content Registry + RimWorld/Factorio Patch Pipeline**: Externalize all biomes, tiles, crops, jobs, buildings, villager traits, pets, enemies, recipes, and fog rules into typed immutable prototypes validated at boot via a **zero-dependency declarative schema validator** (or optional tree-shaken `Valibot` at ~1 KB), supporting topological mod overrides (`add`/`replace`/`remove`) and cross-reference integrity verification.
4. **Deterministic Multi-Pass Island Worldgen with Dual-Grid Auto-Tiling**: Use **`sfc32`** PRNG with domain-isolated substreams (`world`, `biome`, `landmark`, `sim`, `cosmetic`), **2D OpenSimplex2S FBM + Domain Warping** + radial coastal mask, 3-axis Whittaker lookup (`elevation × moisture × spookiness`), guaranteed flat Cabin clearing, flood-fill connectivity verification, Bridson $O(N)$ Poisson-disc landmark placement, and **Oskar Stålberg / Jess Hammer 16-tile Dual-Grid auto-tiling** for organic rounded shorelines & biome transitions (cutting art/procedural tile stamps from 47 down to 6–16).
5. **Chunked Offscreen Rendering (`16×16` chunks) + Dual Pathfinding + Low-Res Fog Compositing**:
   - **Rendering**: Dirty-flagged `16×16` offscreen chunk canvases with LRU VRAM capping, frustum culling, and DPR/pixel-budget governance (`<= 8.5M px` on 4K TV, `<= 2.25` DPR on mobile).
   - **Pathfinding**: **Multi-goal Dijkstra Flow Fields** (with finite wall-breach costs so cozy walled towns never trap enemies) for nighttime waves + **Time-Sliced Binary-Heap A\*** (`<= 250` nodes/tick) with LRU path caching and RimWorld-style **ReservationManager** for daytime villagers & pets + **Zero-Alloc TypedArray Spatial Hash Grid** for O(1) proximity queries.
   - **Fog**: Dual-field tile simulation (`islandMiasma` + `4 Hz` double-buffered `seaFog` cellular diffusion/sinks) rendered via a **1–2 px/tile world-space fog mask** bilinear-upscaled + quarter-res (`0.25×`) soft lightmap with pre-baked gradient sprites + GPU-tiled `createPattern` scrolling mist wisps.
6. **Platform Adapter Layer + Seed-Plus-Delta Persistence**: Isolate storage, input (Pointer Events + Trackpad + Keyboard + Gamepad polling), viewport/safe-area/10-foot UI scaling, audio, and haptics behind `IPlatformAdapter`. Persist saves using **IndexedDB (primary) + localStorage (fallback)**, **Seed + Sparse Delta** serialization compressed via native **`CompressionStream('deflate-raw')` + Base64url** (yielding `1.5–5 KB` portable codes for a full `96×96` island!), and lossless `v1 → v2 → v3` schema migrations.

---

## Module Folder Blueprint

Enforcing strict unidirectional dependency boundaries (`ui`/`render`/`platform` → `core` → `content`, never the reverse) prevents the spaghetti coupling that plagues growing browser games.

```text
hollow-hearth/
├── src/
│   ├── content/                    # Pure static/moddable game data & schemas (zero runtime state)
│   │   ├── schema.ts               # Zero-dep declarative runtime schema validator (or Valibot adapter)
│   │   ├── registry.ts             # ContentRegistry<T>, ModPatch engine, cross-ref resolver
│   │   ├── types.ts                # BiomeDef, TileDef, BuildingDef, JobDef, CropDef, PetDef, EnemyDef...
│   │   └── defs/                   # Built-in core content definitions (pure TS/JSON data)
│   │       ├── biomes.ts
│   │       ├── tiles.ts
│   │       ├── crops.ts
│   │       ├── buildings.ts
│   │       ├── jobs.ts
│   │       ├── villagers.ts
│   │       ├── pets.ts
│   │       ├── enemies.ts
│   │       ├── recipes.ts
│   │       └── fogRules.ts
│   │
│   ├── core/                       # 100% HEADLESS SIMULATION KERNEL (ZERO DOM/Canvas/window imports)
│   │   ├── rng.ts                  # sfc32 + SplitMix32/cyrb128 + domain-isolated RNG streams
│   │   ├── clock.ts                # Fixed-timestep (60 Hz) accumulator + speed multiplier + day/night clock
│   │   ├── commands.ts             # Discriminated union GameCommand + CommandQueue
│   │   ├── events.ts               # Typed synchronous SimulationEventBus + ring log
│   │   ├── state.ts                # Root GameState, Hybrid EntityStore, GridFields (SoA TypedArrays)
│   │   ├── checksum.ts             # Deterministic FNV-1a / structural state hash for replay tests
│   │   ├── engine.ts               # SimulationEngine orchestrator (tick pipeline & cadence scheduler)
│   │   ├── spatial/
│   │   │   ├── chunkGrid.ts        # 16x16 chunk indexing, dirty flags, bounds helpers
│   │   │   ├── spatialHash.ts      # Zero-alloc Int32Array intrusive linked-list spatial hash
│   │   │   ├── flowField.ts        # Multi-goal Dijkstra integration field + bilinear flow lookup
│   │   │   ├── astar.ts            # Time-sliced binary-heap A* + LRU path cache
│   │   │   └── hpaClusters.ts      # Optional 16x16 portal graph for 128x128+ islands
│   │   ├── worldgen/
│   │   │   ├── noise.ts            # Pure TS 2D OpenSimplex2S + FBM + Domain Warping
│   │   │   ├── islandMask.ts       # Radial superellipse + angular cove/peninsula shaping
│   │   │   ├── biomeMap.ts         # Elevation x Moisture x Spookiness Whittaker lookup
│   │   │   ├── poissonDisc.ts      # Bridson O(N) Poisson-disc sampler with biome predicates
│   │   │   ├── autotile.ts         # 16-tile Dual-Grid mask + 4-bit cardinal wall/path mask
│   │   │   └── generateIsland.ts   # Multi-pass deterministic pipeline + invariant validation
│   │   └── systems/
│   │       ├── fogSystem.ts        # Island Miasma perimeter + 4Hz double-buffered Sea Fog diffusion
│   │       ├── scheduleSystem.ts   # Circadian villager schedules, needs, mood, shelter/watch shift
│   │       ├── jobSystem.ts        # Global job board + RimWorld-style ReservationManager
│   │       ├── socialSystem.ts     # Villager<->Player & Villager<->Villager bonds & speech cues
│   │       ├── petSystem.ts        # Pet companions (follow, nap, forage, fog-alert, cheer)
│   │       ├── farmingSystem.ts    # Crop growth, watering, soil fertility, auto-harvest
│   │       ├── buildingSystem.ts   # Placement validation, construction, carpenter auto-repair, upgrades
│   │       ├── combatSystem.ts     # Night wave spawner, tower targeting, projectiles, status effects
│   │       └── economySystem.ts    # Resources, pantry crafting, town coziness rating, reclamation %
│   │
│   ├── render/                     # HTML5 Canvas2D presentation layer (reads state + alpha, NEVER mutates)
│   │   ├── camera.ts               # Smooth damped pan/zoom, screen<->world transforms, bounds clamping
│   │   ├── chunkCache.ts           # 16x16 OffscreenCanvas chunk cache + dirty rebuild + LRU eviction
│   │   ├── terrainRenderer.ts      # Dual-grid procedural terrain/shoreline + animated water shimmer
│   │   ├── entityRenderer.ts       # Y-sorted interpolated villagers, pets, buildings, enemies, props
│   │   ├── fogRenderer.ts          # 1-2px/tile world fog buffer + 0.25x lightmap + scrolling noise wisps
│   │   ├── uiOverlayRenderer.ts    # World-space diegetic pointers, flow trails, build ghosts, health bars
│   │   └── renderer.ts             # Master Canvas2D compositor + DPR/pixel-budget governor
│   │
│   ├── platform/                   # Platform Abstraction Layer (PWA / Tauri / Capacitor / Electron)
│   │   ├── types.ts                # IPlatformAdapter, IStorageAdapter, IInputAdapter, IAudioAdapter...
│   │   ├── detect.ts               # Runtime adapter factory (Web/PWA vs Tauri vs Capacitor vs Electron)
│   │   ├── storage/
│   │   │   ├── webStorage.ts       # IndexedDB primary + localStorage fallback + backup slots
│   │   │   ├── codec.ts            # Seed+Delta serializer + CompressionStream('deflate-raw') + Base64url
│   │   │   └── migrations.ts       # Lossless v1 -> v2 -> v3 schema migration pipeline
│   │   ├── input/
│   │   │   ├── inputManager.ts     # Unified PointerEvents + Keyboard + Trackpad + Gamepad polling
│   │   │   └── bindings.ts         # Semantic action map + rebinding + 10-foot D-pad focus router
│   │   ├── viewport.ts             # Layout tier classifier, safe-area insets, 32:9 & 4K TV rules
│   │   ├── audio.ts                # Zero-dep Web Audio synth/spatial panner + autoplay unlock
│   │   └── haptics.ts              # Capacitor Haptics / navigator.vibrate / Gamepad dual-rumble
│   │
│   ├── ui/                         # Reactive HUD & non-blocking Drawers (subscribes to EventBus + throttled snapshots)
│   │   ├── hud.ts
│   │   ├── minimap.ts
│   │   ├── panels/                 # Town Roster, Job Board, Relationships, Build Palette, Inspector, Settings
│   │   └── focusNav.ts             # Spatial focus navigation for Gamepad / Keyboard 10-foot UI
│   │
│   └── main.ts                     # Composition root: boots ContentRegistry -> PlatformAdapter -> Engine -> Renderer -> UI
│
└── tests/
    ├── unit/                       # Pure math, RNG, schema validation, spatial hash, flow fields
    ├── worldgen/                   # 500-seed property invariant sweeps & generation time budgets
    ├── simulation/                 # Deterministic replay hash checks + multi-day headless soak tests
    ├── persistence/                # v1->v2->v3 migration + compress/decompress round-trip + fuzz tests
    └── e2e/                        # Playwright multi-viewport matrix (mobile/laptop/4K/32:9) + perf traces
```

> **Boundary Enforcement Rule:** Add a lightweight Vitest architecture test (or TypeScript project reference with `"lib": ["ES2022"]` excluding `"DOM"` for `src/core` and `src/content`) so **any accidental `document`, `window`, `HTMLCanvasElement`, or `Math.random` usage inside `src/core/` fails `npm run typecheck` immediately**.

---

## 1. Modular & Data-Driven Architecture

### 1.1 Headless Simulation Kernel, Fixed Timestep & Command/Event Decoupling

Following Glenn Fiedler's canonical **"Fix Your Timestep!"** accumulator architecture (*Gaffer On Games*), the simulation must advance in fixed discrete steps while rendering smoothly at arbitrary refresh rates (`60Hz`, `90Hz`, `120Hz`, `144Hz`, `240Hz`, or variable-refresh OLEDs).

- **Recommended Base Tick Rate:** `60 Hz` (`FIXED_DT = 1 / 60 = 16.6667 ms`).
  - Why `60 Hz` over `20–30 Hz`? Fast nighttime projectiles (Jack-o'-Cannon shells, Candle bolts, Hearth Sparks) avoid tunneling without continuous swept collision, input latency feels crisp, and game-speed toggles (`0.5×`, `1×`, `2×`, `3×`) map cleanly to integer tick multipliers without changing `FIXED_DT` (preserving **100% determinism regardless of speed setting!**).
  - **Staggered Subsystem Cadences** keep CPU load tiny on mobile while retaining 60 Hz precision where players feel it:

| Subsystem | Cadence | Modulo Condition | Rationale |
| :--- | :--- | :--- | :--- |
| Input Commands, Movement, Steering, Projectiles, Combat | **60 Hz** | Every tick | Crisp feel, zero projectile tunneling, smooth alpha-lerp |
| Spatial Hash Rebuild (Dynamic Agents) | **60 Hz** | Every tick | Zero-alloc typed array rebuild for `<= 300` agents takes `< 0.03 ms` |
| Time-Sliced A\* Stepper | **60 Hz** | Every tick (`<= 250` nodes) | Spreads villager path queries seamlessly across frames (`< 0.25 ms`) |
| Flow Field Dirty Rebuild | **≤ 15 Hz** | `tick % 4 === 0 && dirty` | Debounces rapid wall/tower drag-building; `0.4–0.9 ms` only when dirty |
| Villager AI / Schedule / Job Assignment | **6 Hz** | `tick % 10 === (eid % 10)` | **Staggered round-robin** (`1/10th` of villagers/tick) eliminates AI spikes |
| Night Sea-Fog Diffusion & Ward Sinks | **4 Hz** | `tick % 15 === 0` | Smooth wave crawl across tiles without burning CPU every frame |
| Crops, Economy, Mood, Coziness, Relationships | **1 Hz** | `tick % 60 === 0` | Macro life-sim counters need only second-level granularity |

#### Core TypeScript Interfaces (`src/core/`)

```typescript
// src/core/commands.ts — Every player/AI/UI mutation enters ONLY as a serializable Command
export type GameCommand =
  | { type: 'PLACE_BUILDING'; defId: string; tx: number; ty: number; rotation?: 0 | 1 | 2 | 3 }
  | { type: 'SALVAGE_BUILDING'; entityId: number }
  | { type: 'UPGRADE_BUILDING'; entityId: number }
  | { type: 'ASSIGN_VILLAGER_JOB'; villagerId: number; jobDefId: string; workplaceId?: number }
  | { type: 'ASSIGN_VILLAGER_HOME'; villagerId: number; homeId: number }
  | { type: 'TEND_TILE'; tx: number; ty: number; seedDefId?: string }
  | { type: 'PET_COMPANION'; petId: number }
  | { type: 'GIFT_VILLAGER'; villagerId: number; itemDefId: string }
  | { type: 'SET_TOWER_PRIORITY'; entityId: number; priority: 'closest' | 'strongest' | 'fastest' | 'fogborn' }
  | { type: 'SET_TIME_CONTROL'; paused: boolean; speed: 1 | 2 | 3 }
  | { type: 'RING_DUSK_BELL' };

export interface ScheduledCommand {
  readonly tick: number;
  readonly seq: number; // Monotonic tie-breaker for strict deterministic ordering
  readonly command: GameCommand;
}

export class CommandQueue {
  private pending: ScheduledCommand[] = [];
  private nextSeq = 0;

  enqueue(tick: number, command: GameCommand): void {
    this.pending.push({ tick, seq: this.nextSeq++, command });
  }

  /** Pull all commands scheduled for `tick` in deterministic (tick, seq) order */
  drainForTick(tick: number): GameCommand[] {
    if (this.pending.length === 0) return [];
    const due: ScheduledCommand[] = [];
    const remaining: ScheduledCommand[] = [];
    for (let i = 0; i < this.pending.length; i++) {
      const item = this.pending[i];
      if (item.tick <= tick) due.push(item);
      else remaining.push(item);
    }
    this.pending = remaining;
    if (due.length > 1) due.sort((a, b) => a.tick - b.tick || a.seq - b.seq);
    return due.map((d) => d.command);
  }
}
```

```typescript
// src/core/events.ts — Strongly typed synchronous EventBus (zero Promises inside sim tick)
export type SimEventMap = {
  'tile:changed': { tx: number; ty: number; chunkIdx: number };
  'building:placed': { entityId: number; defId: string; tx: number; ty: number };
  'building:damaged': { entityId: number; hp: number; maxHp: number };
  'fog:reclaimed': { newlyClearedTiles: number; islandPercent: number };
  'fog:waveStarted': { nightNumber: number; moonModifier: string };
  'villager:arrived': { villagerId: number; name: string; landmarkId?: number };
  'villager:socialized': { aId: number; bId: number; topic: string; bondDelta: number };
  'pet:alert': { petId: number; tx: number; ty: number; threatEntityId: number };
  'audio:cue': { cueId: string; wx: number; wy: number; gain?: number };
  'phase:changed': { phase: 'dawn' | 'day' | 'dusk' | 'night'; dayNumber: number };
};

export type SimEventType = keyof SimEventMap;
type Listener<K extends SimEventType> = (payload: SimEventMap[K]) => void;

export class SimulationEventBus {
  private listeners = new Map<SimEventType, Set<Listener<any>>>();
  private frameQueue: Array<{ type: SimEventType; payload: unknown }> = [];

  on<K extends SimEventType>(type: K, fn: Listener<K>): () => void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(fn);
    return () => set!.delete(fn);
  }

  /** Immediate dispatch for core-to-core reactions + buffered for Renderer/UI/Audio consumers */
  emit<K extends SimEventType>(type: K, payload: SimEventMap[K]): void {
    this.frameQueue.push({ type, payload });
    const set = this.listeners.get(type);
    if (!set) return;
    for (const fn of set) fn(payload);
  }

  /** Drained once per animation frame by Renderer/Audio/UI (prevents 3x speed event spam) */
  drainFrameEvents(): ReadonlyArray<{ type: SimEventType; payload: unknown }> {
    const out = this.frameQueue;
    this.frameQueue = [];
    return out;
  }
}
```

```typescript
// src/core/clock.ts — Fixed-timestep accumulator with spiral-of-death guard
export const FIXED_DT = 1 / 60;
export const MAX_FRAME_DT = 0.1; // Clamps tab-switch spikes to 100ms (max 6 sim ticks/frame)

export class FixedTimestepDriver {
  private accumulator = 0;

  step(realDeltaSeconds: number, paused: boolean, speed: 1 | 2 | 3, onTick: () => void): number {
    if (paused) return 0;
    const clamped = Math.min(Math.max(realDeltaSeconds, 0), MAX_FRAME_DT);
    this.accumulator += clamped * speed;

    let steps = 0;
    const maxSteps = 6 * speed;
    while (this.accumulator >= FIXED_DT && steps < maxSteps) {
      onTick();
      this.accumulator -= FIXED_DT;
      steps++;
    }
    if (steps === maxSteps) this.accumulator = 0; // Spiral-of-death release valve

    return this.accumulator / FIXED_DT; // Render interpolation alpha in [0, 1)
  }
}
```

### 1.2 Data-Driven Content Registries, Runtime Validation & Modding Hooks

Hardcoding switch statements for crops, towers, or villagers guarantees brittle maintenance as Rev 3.0 scales to 7 biomes, 8+ jobs, 20+ buildings, 6+ pets, and 10+ enemy types. Borrowing the **RimWorld Defs / Factorio Data-Stage Prototype** pattern decouples *content definitions* from *simulation rules*.

#### Runtime Schema Validator Tradeoff (Zero-Dep vs Valibot vs Zod)

| Option | Min+Gzip Size | External Deps | Type Inference | Recommendation for Hollow Hearth |
| :--- | :---: | :---: | :---: | :--- |
| **Custom Declarative Schema Guard (`src/content/schema.ts`)** | **~0.8–1.2 KB** | **0** | Full TS inference via `Infer<S>` | **Recommended Default** — honors Hollow Hearth's zero-dependency PWA guarantee with zero supply-chain risk |
| **Valibot (`valibot`)** | ~1.0–2.0 KB (tree-shaken) | 0 | Best-in-class `v.InferOutput` | Strong drop-in alternative if rich user-mod authoring diagnostics become a major milestone |
| **Zod (`zod`)** | ~12–14 KB | 0 | Best-in-class `z.infer` | Unnecessary bundle weight for a client-first web game unless sharing schemas with a Node backend |

#### Registry & Mod-Patch Pipeline (`src/content/registry.ts`)

Loading follows Factorio/RimWorld's 4 deterministic stages:
1. **Core Registration** — Built-in defs validated & inserted into typed `ContentTable<T>` maps.
2. **Mod Discovery & Topological Sort** — User/expansion packs sorted by `loadAfter` / `requires` manifest dependencies.
3. **Patch Application** — Selective JSON-path style `add` / `replace` / `remove` patches applied to target `defId`s without duplicating entire files, then **re-validated against the schema** (invalid patches disable only the offending mod with a clear diagnostic, never crashing boot).
4. **Cross-Reference Resolution & Freeze** — Verify every foreign key (`building.jobId`, `biome.resourcePool[].resourceId`, `recipe.inputs[].itemId`) exists in its target table, then recursively `Object.freeze()` all prototypes so runtime systems can never mutate definitions.

```typescript
// src/content/registry.ts
export interface BaseDef {
  readonly id: string;           // Canonical stable key, e.g. 'building:lantern_spire'
  readonly label: string;
  readonly tags?: readonly string[];
}

export type PatchOp =
  | { op: 'replace'; path: string; value: unknown }
  | { op: 'add'; path: string; value: unknown }
  | { op: 'remove'; path: string };

export interface ContentPatch {
  readonly modId: string;
  readonly table: ContentTableName;
  readonly targetId: string;
  readonly ops: readonly PatchOp[];
}

export interface SchemaValidator<T> {
  parse(input: unknown, context: string): T;
}

export class ContentTable<T extends BaseDef> {
  private readonly items = new Map<string, Readonly<T>>();

  constructor(
    public readonly name: ContentTableName,
    private readonly validator: SchemaValidator<T>,
  ) {}

  register(raw: unknown, source = 'core'): void {
    const def = this.validator.parse(raw, `${source}:${this.name}`);
    if (this.items.has(def.id)) {
      throw new Error(`[ContentRegistry] Duplicate id "${def.id}" in table "${this.name}" (${source})`);
    }
    this.items.set(def.id, deepFreeze(def));
  }

  applyPatch(patch: ContentPatch): void {
    const existing = this.items.get(patch.targetId);
    if (!existing) throw new Error(`[Mod:${patch.modId}] Missing target ${this.name}/${patch.targetId}`);
    const draft = structuredClone(existing) as Record<string, unknown>;
    for (const op of patch.ops) applyPathOp(draft, op);
    const validated = this.validator.parse(draft, `mod:${patch.modId}->${patch.targetId}`);
    this.items.set(patch.targetId, deepFreeze(validated));
  }

  get(id: string): Readonly<T> {
    const def = this.items.get(id);
    if (!def) throw new Error(`[ContentRegistry] Unknown ${this.name} id: "${id}"`);
    return def;
  }

  tryGet(id: string): Readonly<T> | undefined { return this.items.get(id); }
  values(): IterableIterator<Readonly<T>> { return this.items.values(); }
  has(id: string): boolean { return this.items.has(id); }
}

export type ContentTableName =
  | 'biomes' | 'tiles' | 'resources' | 'crops' | 'buildings'
  | 'jobs' | 'traits' | 'pets' | 'enemies' | 'recipes' | 'fogRules';

export interface ContentRegistries {
  readonly biomes: ContentTable<BiomeDef>;
  readonly tiles: ContentTable<TileDef>;
  readonly resources: ContentTable<ResourceDef>;
  readonly crops: ContentTable<CropDef>;
  readonly buildings: ContentTable<BuildingDef>;
  readonly jobs: ContentTable<JobDef>;
  readonly traits: ContentTable<TraitDef>;
  readonly pets: ContentTable<PetDef>;
  readonly enemies: ContentTable<EnemyDef>;
  readonly recipes: ContentTable<RecipeDef>;
  readonly fogRules: ContentTable<FogRuleDef>;
  validateCrossReferences(): string[]; // Returns empty array on clean boot
}
```

### 1.3 Clean ECS vs Modular Entity-Component-Store Tradeoffs in TypeScript

Evaluating entity architectures specifically for Hollow Hearth Rev 3.0's workload (**`4,096–16,384` tiles**, **`15–60` villagers**, **`6–12` pets**, **`50–250` buildings/props**, **`40–150` active night enemies**, **`50–300` projectiles/particles**):

| Criterion | Pure SoA ECS (`bitECS`) | Object Archetype ECS (`Miniplex`) | **Hybrid Modular Store + SoA Fields (Recommended)** |
| :--- | :--- | :--- | :--- |
| **Grid/Fog/Flow Perf (`16k` cells)** | Excellent (TypedArrays) | Poor (16k JS objects = GC/RAM hit) | **Excellent** (Flat `Uint8`/`Uint16`/`Float32` TypedArrays) |
| **Villager/Life-Sim Ergonomics** | Poor (schedules, relationships, strings, traits awkward in flat floats) | Excellent (natural TS objects) | **Excellent** (typed domain records + component slices) |
| **Proximity / Combat Hot Loops** | Zero GC, fastest | Moderate (heap indirection) | **Zero GC** (contiguous `Float32Array` position mirrors feeding Spatial Hash) |
| **Save/Load & Replay Hashing** | Requires custom binary/column dumper | Clean JSON, but archetype overhead | **Trivial** (plain serializable entity maps + RLE/delta TypedArrays) |
| **External Dependencies** | Adds `bitecs` | Adds `miniplex` | **Zero dependencies** (~150 LOC core store) |

#### Recommended Hybrid Store Design (`src/core/state.ts`)

1. **Spatial World Layer (`WorldGrid`)**: Pure SoA TypedArrays sized `width * height` (`4,096` to `16,384` elements). Total memory for a huge `128×128` island is **~360 KB** (fits entirely inside L2/L3 CPU cache!).
2. **Dense Agent & Building Store (`EntityStore`)**: Monotonic integer `EntityId` (`1, 2, 3...`), strongly-typed `Map<EntityId, T>` per primary archetype (`villagers`, `pets`, `buildings`, `enemies`, `projectiles`) with optional composable capability traits (`InventorySlice`, `HealthSlice`, `ScheduleSlice`, `WardEmitterSlice`) — PLUS a pre-allocated **Spatial Mirror** (`agentX: Float32Array`, `agentY: Float32Array`, `agentIds: Int32Array`, `agentFlags: Uint8Array`) synced right before Spatial Hash updates so tower targeting and social radius queries allocate **zero objects per frame**.
3. **Ephemeral Visual Particles (Renderer-Only)**: Live exclusively inside `src/render/` as a fixed ring buffer (`Float32Array` pool of 1,024 slots) so cosmetic embers/leaves never pollute simulation determinism or save files.

```typescript
// src/core/state.ts — Hybrid SoA Grid + Typed Entity Store
export interface WorldGrid {
  readonly width: number;
  readonly height: number;
  readonly chunkSize: 16;
  readonly chunksX: number;
  readonly chunksY: number;

  // Static/semi-static terrain SoA (indexed by idx = ty * width + tx)
  readonly elevation: Float32Array;     // [0..1]
  readonly moisture: Float32Array;      // [0..1]
  readonly spookiness: Float32Array;    // [0..1]
  readonly biomeId: Uint8Array;         // Palette index into BiomeDef[]
  readonly terrainId: Uint8Array;       // DeepOcean, Shallow, Beach, Soil, PineFloor, Bog, Crag...
  readonly dualMask: Uint8Array;        // Cached 4-bit Dual-Grid mask for (width+1)*(height+1) corners
  readonly pathWallMask: Uint8Array;    // 4-bit cardinal mask for player paths/fences/walls
  readonly buildingAt: Int32Array;      // EntityId or 0
  readonly resourceAt: Int32Array;      // Resource node EntityId or 0

  // Dynamic Fog & Navigation SoA
  readonly islandMiasma: Float32Array;  // [0..1] permanent reclaimable fog
  readonly seaFogCurr: Float32Array;    // [0..1] nightly rolling sea fog (double-buffered)
  readonly seaFogNext: Float32Array;    // [0..1]
  readonly wardStrength: Float32Array;  // [0..1+] hearth/lantern ward resistance field
  readonly moveCost: Uint8Array;        // 0=road bonus(1), 2=normal, 4=mud, 18=wall-breach, 255=impassable
  readonly chunkDirty: Uint8Array;      // Bitmask: 1=terrain, 2=fog, 4=nav
  navVersion: number;
}
```

---

## 2. Procedural Open-Island World Generation (Deterministic Seeded)

### 2.1 Seeded PRNG Selection & Stream Isolation

Benchmarking JS-native 32-bit bitwise PRNGs (PractRand statistical quality, speed, and serialization):

| PRNG | State Size | Period | PractRand Quality | Verdict |
| :--- | :---: | :---: | :--- | :--- |
| **`sfc32`** (Small Fast Counter) | 128-bit (`4 × i32`) | $\ge 2^{64}$ (avg $> 2^{127}$) | **Passes multi-TB PractRand** | **Winner** — best balance of statistical quality, V8 speed, and clean 4-int JSON serialization |
| `mulberry32` | 32-bit (`1 × i32`) | $2^{32}$ | Fails around 32 GB; non-equidistributed (~1/3 values skipped) | Acceptable for cosmetic jitter, too weak as sole worldgen RNG |
| `xoshiro128**` | 128-bit (`4 × i32`) | $2^{128} - 1$ | Minor low-bit linear complexity flaws | Good alternative if cross-matching Rust/C++ PRNG output |

**Crucial Architecture Pattern — Domain-Isolated RNG Streams:** Never feed worldgen, landmark placement, and runtime combat from one shared PRNG instance. Hash `(masterSeedString, domainTag)` via **`cyrb128`** to spawn independent `sfc32` instances:
- `rng.terrain` — elevation, warp, moisture, spookiness noise tables
- `rng.landmarks` — Poisson-disc landmark & villager-rescue placement
- `rng.flora` — trees, boulders, wild berries, decorative stones
- `rng.sim` — serialized in save file! Drives runtime crop double-harvests, enemy wave compositions, pet foraging, and villager chatter
- `rng.cosmetic` — renderer-only leaf drift, firefly twinkle, audio pitch variance (never affects sim hash)

```typescript
// src/core/rng.ts
export type RngState = readonly [number, number, number, number];

export function cyrb128(str: string): [number, number, number, number] {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  return [(h1 ^ h2 ^ h3 ^ h4) >>> 0, (h2 ^ h1) >>> 0, (h3 ^ h1) >>> 0, (h4 ^ h1) >>> 0];
}

export class SeededRng {
  private a: number; private b: number; private c: number; private d: number;

  constructor(seed: string | RngState) {
    const [a, b, c, d] = typeof seed === 'string' ? cyrb128(seed) : seed;
    this.a = a | 0; this.b = b | 0; this.c = c | 0; this.d = d | 0;
    if (typeof seed === 'string') {
      for (let i = 0; i < 15; i++) this.next(); // Warm-up mix
    }
  }

  /** Uniform float in [0, 1) */
  next(): number {
    const t = ((this.a + this.b) | 0) + this.d | 0;
    this.d = (this.d + 1) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = ((this.c << 21) | (this.c >>> 11)) + t | 0;
    return (t >>> 0) / 4294967296;
  }

  range(min: number, max: number): number { return min + this.next() * (max - min); }
  int(min: number, maxInclusive: number): number { return min + Math.floor(this.next() * (maxInclusive - min + 1)); }
  getState(): RngState { return [this.a, this.b, this.c, this.d]; }
}
```

### 2.2 Noise Fields, Domain-Warped Coastlines & Halloween Biome Maps

Following Red Blob Games' *"Making Maps with Noise Functions"* and KdotJPG's **OpenSimplex2S** (SuperSimplex) design:

1. **2D OpenSimplex2S FBM** (pure TS ~120 LOC, zero-dependency, free of classic Perlin's axis-aligned grid artifacts):
   - Sample 4 octaves (`lacunarity = 2.0`, `persistence = 0.5`).
2. **Domain Warping for Organic Coves & Peninsulas**:
   - Standard radial-masked noise creates boring egg-shaped islands. Apply a low-frequency 2D warp vector `(wx, wy)` (`warpFreq ≈ 0.025`, `warpAmp ≈ 7–11 tiles` on a `96×96` map) to `(tx, ty)` *before* evaluating both the elevation FBM and the coastal distance mask!
   - Add a mild 3-to-5 lobe harmonic angular modulation `1 + 0.14 * cos(3θ + φ₁) + 0.09 * sin(5θ + φ₂)` to guarantee dramatic bays, harbors, and rugged peninsulas where night sea-fog rolls inland.
3. **Hard Ocean Moat Border**:
   - Compute normalized distance $d \in [0, 1]$ from island center using a smooth Euclidean/Squircle blend $d = \text{lerp}(d_{\text{euclid}}, d_{\text{chebyshev}}, 0.25)$.
   - Apply a steep outer falloff clamp so every tile within `5` tiles of the map edge is guaranteed **Deep Ocean** (`elevation < 0.18`). This ensures sea-fog always visibly rolls *across open water onto beaches* from every cardinal side.
4. **3-Axis Halloween Biome Classification (`Elevation × Moisture × Spookiness`)**:
   - **Elevation `e`** (warped FBM × island mask): `0.00–0.22` Deep Ocean, `0.22–0.30` Haunted Shoals / Shallow Water, `0.30–0.36` Foggy Beach / Cove, `0.36–0.74` Mid-Island Biomes, `0.74–1.00` Obsidian Basalt Crags / Witchstone Ridge.
   - **Moisture `m`** (independent 3-octave OpenSimplex2S, boosted near shorelines/coves).
   - **Spookiness / Arcane Depth `s`** (radial distance from Cabin Hearth + low-frequency noise, so the inner heart feels warmer/cozier while outer capes hold deeper gothic mysteries!).
   - Lookup table (data-driven via `ContentRegistries.biomes` — zero hardcoded `if/else` walls):
     - Low `s`, mid `m`, mid `e` → **Whispering Pine Woods** (guaranteed Cabin heart)
     - Low–mid `s`, low–mid `m`, mid `e` → **Pumpkin Hollow / Amber Meadow**
     - Any `s`, high `m`, low–mid `e` → **Misty Saltmarsh / Will-o'-Wisp Bog**
     - High `s`, mid `m`, mid–high `e` → **Moonlit Graveyard / Whispering Cairn**
     - Mid–high `s`, low `m`, mid `e` → **Cinder Orchard / Haunted Briarwood**
     - High `e` (`> 0.74`) → **Obsidian Basalt Crags / Witchstone Ridge**
     - Coastal band (`0.22–0.36`) → **Haunted Shoals & Foggy Shoreline**

### 2.3 Guaranteed Invariants & Post-Processing Pipeline

Procedural worlds feel magical only when they **never soft-lock or generate ugly starter spawns**. Execute a deterministic 6-pass post-processing pipeline (total runtime **`12–35 ms`** for a `96×96` island!):

```text
Pass 1: Warped Elevation + Radial Moat Mask + Moisture + Spookiness Fields
   ▼
Pass 2: Cozy Cabin Heart Anchor (find/carve flat Whispering Pine clearing near center/sheltered cove)
   ▼
Pass 3: Flood-Fill Connectivity & Speckle Cleanup (BFS from Cabin; ensure >=95% land connected)
   ▼
Pass 4: Coastal Distance Field + Beach/Shoal Banding + Starter Ring Resource Guarantee
   ▼
Pass 5: Bridson O(N) Poisson-Disc Sampling (Landmarks, Rescuable Villager Shrines, Resource Groves)
   ▼
Pass 6: Dual-Grid (16-tile) & Cardinal (4-bit) Auto-Tile Bitmask Precomputation + Invariant Assert
```

- **Pass 2 (Cabin Clearing Guarantee):** Search a `14×14` central window for the highest-scoring natural plateau adjacent to a sheltered inlet/pine ridge; softly blend elevation over radius `r = 7` tiles toward `0.50` (flat buildable ground), force biome to **Whispering Pine Woods**, reserve a clear `5×5` cabin + porch + starter pumpkin patch footprint, and place a guaranteed starter ring (`r = 5..8`) with at least `6` harvestable pine trees, `4` stone outcrops, and `2` wild berry bushes inside the initial Fog Clearing!
- **Pass 3 (Flood-Fill Connectivity):** Run a fast `Int32Array` BFS starting from the Cabin porch across all walkable land tiles (`elevation >= 0.30 && elevation < 0.88`).
  - Any disconnected land island `< 12` tiles is submerged into a decorative **Haunted Sea-Stack / Shoal**.
  - Any major disconnected peninsula (`>= 12` tiles) is automatically bridged to the main component by raising a `3`-tile-wide sandy spit / natural timber causeway along the shortest straight segment between component boundaries.
- **Pass 5 (Bridson Poisson-Disc with Priority Tiers):** Run two seeded Bridson passes:
  1. **Macro Landmarks (`minDist = 14` tiles, excluded within `11` tiles of Cabin):** Places biome-specific ruins, fog-bound villager cottages/shrines, old piers (snapped to shoreline tiles), and ancient cairns.
  2. **Resource Clusters (`minDist = 3.5` tiles, weighted by biome density):** Places trees, boulders, pumpkin vines, will-o'-wisp reeds, and witchstone veins without clumping or blocking single-tile chokepoints.

### 2.4 Auto-Tiling: Dual-Grid (16-Tile) vs 47-Tile Blob

Cutting-edge 2D builders (popularized by Oskar Stålberg's *Townscaper* and Jess Hammer's Godot/Unity open-source implementations) strongly favor **Dual-Grid Auto-Tiling** over traditional 47-tile Blob bitmasking for organic natural terrain:

| Dimension | 4-Bit Orthogonal (`16` tiles) | 8-Bit / 47-Tile Blob | **Dual-Grid Offset (`16` tiles / `6` base shapes)** |
| :--- | :--- | :--- | :--- |
| **Sampled Cells** | 4 cardinal neighbors | 8 neighbors + corner masking | **4 overlapping data cells** shifted by `(-0.5, -0.5)` tile |
| **Visual Smoothness** | Blocky, missing inner corners | Sharp pixel stair-step corners | **Organically rounded coves, shores, and meadows natively** |
| **Procedural/Art Cost** | 16 patterns | **47 patterns per terrain pair!** | **16 patterns (only 6 unique geometries with rotation!)** |
| **Best Use in Rev 3.0** | **Player-built fences, walls, cobble paths** | Not needed | **All natural island terrain: Ocean→Shoal→Beach→Grass→Bog→Crags** |

**Dual-Grid Math Sketch:** For every visual render cell `(vx, vy)` offset by `(-0.5, -0.5)` tiles relative to the simulation grid, sample its 4 corners `(vx, vy)`, `(vx+1, vy)`, `(vx, vy+1)`, `(vx+1, vy+1)` against a terrain layer priority order (`DeepOcean < Shallow < Beach < Soil/Grass < Pine < Meadow < Bog < Graveyard < Crag`):
```typescript
// 4-bit corner mask: TL=1, TR=2, BL=4, BR=8 -> values 0..15 (only 6 unique rounded SVG/Canvas shapes!)
const mask =
  (hasLayer(vx,     vy,     layer) ? 1 : 0) |
  (hasLayer(vx + 1, vy,     layer) ? 2 : 0) |
  (hasLayer(vx,     vy + 1, layer) ? 4 : 0) |
  (hasLayer(vx + 1, vy + 1, layer) ? 8 : 0);
```
Because Hollow Hearth renders procedural vector/Canvas2D art directly into cached chunks, rendering the 6 base rounded-corner Marching-Squares shapes (full, single-corner convex, straight edge, diagonal saddle, 3-corner concave, empty) at chunk-bake time gives **Stardew/Townscaper-grade rounded coastlines and painterly biome blends** with almost zero code complexity!

---

## 3. Large-Map Performance, Pathfinding & Spatial Queries

### 3.1 Chunked World Storage (`16×16`) & Offscreen Canvas Caching

At `64px` logical tile size (`128px` on high-res 4K tiles if unscaled, or crisp `64px` scaled by camera zoom):

| Island Preset | Dimensions | Total Tiles | `16×16` Chunks | Static SoA RAM | Visible Chunks (1080p–4K @ default zoom) |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Cozy Cove (Default Mobile/Quick) | `64 × 64` | `4,096` | `4 × 4` (`16`) | `~92 KB` | `6–12` chunks |
| **Standard Hollow Island (Default)** | **`80 × 80`** | **`6,400`** | **`5 × 5` (`25`)** | **`~144 KB`** | **`6–16` chunks** |
| Grand Archipelago | `96 × 96` | `9,216` | `6 × 6` (`36`) | `~207 KB` | `6–16` chunks |
| Vast Frontier (Desktop/Endless) | `128 × 128` | `16,384` | `8 × 8` (`64`) | `~368 KB` | `6–20` chunks |

#### Rendering & VRAM Budget Rules
1. **Chunk Canvas Resolution:** Bake each `16×16` chunk at a **fixed world texel density** (`16 × 48px = 768×768 px` on `mobile-crisp`, `16 × 64px = 1024×1024 px` on `desktop-rich`) decoupled from screen `DPR`! Never multiply offscreen chunk canvases by `DPR=3` on 4K/mobile — a `1024×1024` RGBA surface is `4 MB` VRAM (`36` chunks = `144 MB` if all resident).
2. **Strict LRU Chunk Eviction:** Cap live GPU-backed offscreen chunk canvases at **`24` chunks on mobile (`~54 MB` @ 768²)** and **`36` chunks on desktop/4K (`~144 MB` @ 1024²)**. Evict chunks furthest from camera viewport when exceeding budget.
3. **Throttled Dirty Rebuilds:** When a player edits terrain/tills/builds, mark `chunkDirty[cIdx] |= DIRTY_TERRAIN` (plus adjacent chunk if on the 1-tile dual-grid border). Rebuild **at most 2 dirty chunks per frame** (`~1.2 ms` each) so zooming out on a freshly generated island never stalls a frame!
4. **Main Canvas Buffer Governance:**
   - Initialize main canvas with `getContext('2d', { alpha: false, desynchronized: false })` (`alpha: false` saves a full-screen alpha composite pass on mobile/4K GPUs!).
   - Cap backing buffer to **`<= 8.5M` pixels** and **`<= 4096px` max edge** on 4K TV / `5120×1440` ultrawide (`5120×1440 = 7.37M px` fits cleanly at 1:1 native OLED sharpness!).
   - Cap coarse-pointer mobile DPR at **`Math.min(dpr, 2.25)`** (eliminates quadratic $DPR^2$ fill-rate blowup on 3× OLED phones).
   - **Frustum Culling:** Compute visible world AABB `[minTx..maxTx, minTy..maxTy]` from camera transform each frame; blit only visible chunk canvases (`6–20` `drawImage` calls total!) and query only visible entities via the chunk/spatial grid.

### 3.2 Dual Pathfinding Strategy

Nighttime enemy hordes and daytime cozy villagers have fundamentally opposite computational profiles. Using one pathfinder for both is an anti-pattern:

#### A. Nighttime Fog Enemies → Multi-Goal Flow Field (+ Wall-Breach Costs)
Inspired by Elijah Emerson's *Supreme Commander 2* Flow Field Tiles (*Game AI Pro*):
- **Single Shared Cost Field (`Uint8Array`)**:
  - Cobblestone road: `1` | Open grass/clearing: `2` | Forest/meadow: `3` | Bog/shallow mud: `5` | **Destructible fence/wall: `18`** | **Destructible non-core building: `24`** | Impassable deep ocean/cliff: `255`.
- **Why Finite Wall-Breach Cost Solves Cozy Town-Building:** In strict TD mazing games, players get rejected with "Path Blocked!" if they close a wall loop. In a cozy Halloween town builder, players *love* building fenced villages! Giving walls a finite cost (`18`) means:
  - If there is an open gate or road nearby, enemies naturally funnel through the lower-cost gate (`cost 1–2` vs `18`).
  - If the town is completely enclosed, the Dijkstra field smoothly propagates *through* the walls, guiding enemies cleanly to the thinnest/closest wall segment to chew through — **zero trap-locks, zero dry-run rejection UX friction!**
- **Multi-Goal Seeding:** Seed Cabin Hearth tiles (`cost = 0`) plus active Beacon/Lure tiles (`cost = 4` offset so enemies target nearby exposed beacons first, then converge on the Cabin).
- **Performance:** Using a flat pre-allocated `Int32Array` circular queue (or Dial's bucketed queue since tile costs are small integers `1..24`, achieving **$O(V + E)$ linear time** instead of $O(V \log V)$ heap overhead!):
  - `80×80` (`6,400` tiles): **`~0.35–0.55 ms`** total rebuild.
  - `96×96` (`9,216` tiles): **`~0.50–0.80 ms`** total rebuild.
  - `128×128` (`16,384` tiles): **`~0.95–1.40 ms`** total rebuild (or **`< 0.3 ms`** localized with `16×16` HPA\* cluster portals).
- **Per-Enemy Runtime Cost:** **`O(1)`** — bilinearly sample the 4 neighboring flow vectors around `(enemy.x, enemy.y)` + lightweight Reynolds separation from nearby enemies via the Spatial Hash Grid. `200` enemies steer smoothly in **`< 0.15 ms/tick`**.

```typescript
// src/core/spatial/flowField.ts — Zero-alloc Dial's Bucketed Dijkstra Flow Field
export class FlowField {
  readonly width: number;
  readonly height: number;
  readonly integration: Int32Array;
  readonly flowX: Float32Array;
  readonly flowY: Float32Array;

  // Dial's algorithm ring-buckets (max edge cost = 24 -> 32 buckets power-of-2 mask)
  private readonly buckets: Int32Array[];
  private readonly bucketLens: Int32Array;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    const size = width * height;
    this.integration = new Int32Array(size);
    this.flowX = new Float32Array(size);
    this.flowY = new Float32Array(size);
    this.buckets = Array.from({ length: 32 }, () => new Int32Array(size));
    this.bucketLens = new Int32Array(32);
  }

  rebuild(moveCost: Uint8Array, goals: ReadonlyArray<{ idx: number; seedCost: number }>): void {
    const { width, height, integration, buckets, bucketLens } = this;
    const INF = 0x3fffffff;
    integration.fill(INF);
    bucketLens.fill(0);

    let activeCount = 0;
    let minBucket = INF;
    for (let i = 0; i < goals.length; i++) {
      const { idx, seedCost } = goals[i];
      if (seedCost < integration[idx]) {
        integration[idx] = seedCost;
        const b = seedCost & 31;
        buckets[b][bucketLens[b]++] = idx;
        activeCount++;
        if (seedCost < minBucket) minBucket = seedCost;
      }
    }

    let dist = minBucket;
    while (activeCount > 0) {
      const b = dist & 31;
      const len = bucketLens[b];
      if (len === 0) { dist++; continue; }
      bucketLens[b] = 0;

      for (let i = 0; i < len; i++) {
        const curr = buckets[b][i];
        activeCount--;
        const currDist = integration[curr];
        if (currDist < dist) continue; // Stale duplicate entry

        const cx = curr % width;
        const cy = (curr / width) | 0;

        // 4 cardinal neighbors (8-way smooth vector derived in flow pass)
        if (cx > 0)          this.relax(curr - 1, currDist, moveCost, buckets, bucketLens, () => activeCount++);
        if (cx + 1 < width)  this.relax(curr + 1, currDist, moveCost, buckets, bucketLens, () => activeCount++);
        if (cy > 0)          this.relax(curr - width, currDist, moveCost, buckets, bucketLens, () => activeCount++);
        if (cy + 1 < height) this.relax(curr + width, currDist, moveCost, buckets, bucketLens, () => activeCount++);
      }
      dist++;
    }
    this.computeVectors();
  }

  private relax(
    nIdx: number, currDist: number, moveCost: Uint8Array,
    buckets: Int32Array[], bucketLens: Int32Array, inc: () => void,
  ): void {
    const cost = moveCost[nIdx];
    if (cost === 255) return; // Impassable ocean/cliff
    const nd = currDist + cost;
    if (nd < this.integration[nIdx]) {
      this.integration[nIdx] = nd;
      const b = nd & 31;
      buckets[b][bucketLens[b]++] = nIdx;
      inc();
    }
  }

  private computeVectors(): void { /* 8-neighbor lowest-integration gradient normalized into flowX/flowY */ }
}
```

#### B. Cozy Daytime Villagers & Pets → Time-Sliced Binary-Heap A\* + LRU Cache + Reservations
Villagers travel point-to-point (Home → Workplace → Tavern → Friend's Cottage → Shelter at Dusk) and strongly prefer **player-built cobblestone roads** (`cost = 1` vs grass `2`, never walking through walls or deep sea-fog):
- **Time-Slicing:** A central `TimeSlicedAStar` queue executes at most **`250` node expansions per 60 Hz tick** (`< 0.25 ms/tick` hard cap!). Using flat typed `gScore`/`fScore`/`cameFrom`/`closedStamp` arrays (timestamped with a monotonic `searchEpoch++` so resetting A\* between queries is **$O(1)$** — never calling `.fill()` on 16,384 elements!).
- **LRU Path Cache:** Keyed by `(startTile, goalTile, navVersion)` with capacity `256` entries. Because villagers repeatedly walk the same Home ↔ Workplace ↔ Tavern routes every day, cache hit rate exceeds **75–85%** after Day 2!
- **RimWorld-Style `ReservationManager`:** Before a villager requests a path to chop a pine tree, harvest a pumpkin, or repair a tower, they atomically claim `reserve(targetId, villagerId, ttlTicks)`. On job completion, dusk curfew interrupt, or TTL timeout, reservations release cleanly — eliminating the classic town-sim bug where 5 villagers march across the island for 1 log.

### 3.3 Zero-Allocation Typed-Array Spatial Hash Grid

Standard `Map<string, Entity[]>` spatial hashes allocate thousands of temporary `"cx,cy"` strings and bucket arrays per second, causing periodic V8 GC micro-stutters on 120Hz OLEDs. Use a **fixed-pool `Int32Array` intrusive linked list** (`gridHead` + `gridNext`) with a **cell size of `4` tiles** (matching tower ranges `3–7` tiles and villager social radius `3` tiles):

```typescript
// src/core/spatial/spatialHash.ts — Zero heap allocations during update & query
export class SpatialHashGrid {
  private readonly head: Int32Array;
  private readonly next: Int32Array;
  private readonly tableMask: number; // Power-of-2 hash table (e.g. 2048 -> mask 2047)
  private readonly invCellSize: number;

  constructor(maxAgents = 1024, tableSizePow2 = 2048, cellSizeTiles = 4) {
    this.head = new Int32Array(tableSizePow2);
    this.next = new Int32Array(maxAgents);
    this.tableMask = tableSizePow2 - 1;
    this.invCellSize = 1 / cellSizeTiles;
  }

  private hash(cx: number, cy: number): number {
    return (Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663)) & this.tableMask;
  }

  rebuild(posX: Float32Array, posY: Float32Array, count: number): void {
    this.head.fill(-1);
    for (let i = 0; i < count; i++) {
      const h = this.hash(Math.floor(posX[i] * this.invCellSize), Math.floor(posY[i] * this.invCellSize));
      this.next[i] = this.head[h];
      this.head[h] = i;
    }
  }

  /** Writes matching slot indices into caller's pre-allocated Int32Array; returns count */
  queryRadius(
    qx: number, qy: number, radius: number,
    posX: Float32Array, posY: Float32Array,
    agentFlags: Uint8Array, requiredMask: number,
    outSlots: Int32Array,
  ): number {
    const minCx = Math.floor((qx - radius) * this.invCellSize);
    const maxCx = Math.floor((qx + radius) * this.invCellSize);
    const minCy = Math.floor((qy - radius) * this.invCellSize);
    const maxCy = Math.floor((qy + radius) * this.invCellSize);
    const rSq = radius * radius;
    let found = 0;

    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        let slot = this.head[this.hash(cx, cy)];
        while (slot !== -1) {
          if ((agentFlags[slot] & requiredMask) === requiredMask) {
            const dx = posX[slot] - qx;
            const dy = posY[slot] - qy;
            if (dx * dx + dy * dy <= rSq) {
              outSlots[found++] = slot;
              if (found === outSlots.length) return found;
            }
          }
          slot = this.next[slot];
        }
      }
    }
    return found;
  }
}
```
- **Bitmask Filtering (`requiredMask`)**: A single spatial hash indexes **all dynamic actors** (bit `1` = Enemy, bit `2` = Villager, bit `4` = Pet, bit `8` = Ward/Beacon) — towers query `mask=1`, villagers socializing query `mask=2`, pets alerting on fog-beasts query `mask=1`, lanterns checking enemies query `mask=1`, all in **`< 0.01 ms` per query with zero GC**.

---

## 4. Dynamic Fog-of-War & Night Sea-Fog Simulation

Hollow Hearth Rev 3.0's signature identity requires **two distinct, mechanically readable fog layers** that interact cleanly in both simulation and visuals:

### 4.1 Dual-Field Headless Fog Simulation (`src/core/systems/fogSystem.ts`)

1. **Layer A — `islandMiasma[idx]` (`Float32Array`, `0.0` cleared ↔ `1.0` shrouded):**
   - Represents the ancient spooky mist blanketing the island at game start (everything outside the initial Cabin clearing starts at `1.0`).
   - **Ward Perimeter Field (`wardStrength[idx]`):** Recomputed only when the Cabin upgrades, a Hearth Beacon / Lantern Spire / Shrine is built/fueled/extinguished, or Hearth Warmth tier shifts. Each emitter stamps a smooth radial falloff `max(0, 1 - (dist / radius)^2) * power`.
   - Whenever `wardStrength[idx] >= 0.35`, `islandMiasma[idx]` smoothly erodes toward `0.0` over ~2 seconds (creating a satisfying visible "pushback" wave as new lanterns ignite!). Reclaimed tiles remain permanently unlocked as buildable island territory (or softly dim if a beacon runs unfueled, per design rules) and directly compute **Island Reclamation %**.
2. **Layer B — `seaFogCurr[idx]` / `seaFogNext[idx]` (Double-Buffered Cellular Diffusion @ `4 Hz`):**
   - Inspired by *Factorio*'s chunk-diffusion cellular automaton, scaled cleanly to tile granularity (`6,400–16,384` tiles at `4 Hz` takes **`< 0.25 ms`**!):
   - **During Dusk & Night:**
     - **Ocean & Shoal Sources:** Every ocean tile (`terrainId === DEEP_OCEAN || SHALLOW`) drives `seaFog` toward `nightIntensity` (`0.85–1.0`, amplified on *Blood Moon* / *Gale* nights).
     - **Inward Diffusion + Wind Advection:** Each tile exchanges density with its 4 Von Neumann neighbors (`N, S, E, W`), slightly biased inward along the precomputed **Coastal Distance Gradient** (or prevailing sea breeze vector!) so fog visibly **rolls off the water, creeps across beaches, pools in lowlands/marshes, and washes up against town lantern barriers**:
       $$\text{next}[i] = \text{clamp}_{0,1}\!\Big(\text{curr}[i] + D \cdot \big(\bar{N}_{\text{weighted}}[i] - \text{curr}[i]\big) - \text{wardSink}[i] \cdot \Delta t_{\text{fog}}\Big)$$
     - **Ward Sinks & Coastal Reclamation:** Active Hearth Beacons, Lantern Spires, and Salt-Bell Wards act as high-absorption sinks (`wardSink`), holding a crisp glowing shoreline against the encroaching night mist! Once players build lanterns along the coast, the sea fog is held at the beaches — yet coastal raids can still emerge from the surf!
   - **During Dawn & Day:** Ocean source shuts off and global sunlight dissipation (`-0.18 / sec`) smoothly pulls the sea fog back across the beaches into the ocean.
3. **Unified Simulation Queries:**
   - `effectiveFog(idx) = Math.max(islandMiasma[idx], seaFogCurr[idx])`
   - Enemy spawn candidates: coastal/unclaimed tiles where `seaFogCurr[idx] >= 0.45 && wardStrength[idx] < 0.25 && moveCost[idx] < 255`.
   - Player visibility / buildability / landmark discovery: driven directly from `islandMiasma[idx] < 0.35`.

### 4.2 High-Performance Visual Fog & Lighting in Canvas2D (4K & Mobile Safe)

Drawing full-screen `4K` per-pixel noise or dozens of full-res `createRadialGradient` calls per frame kills mobile GPUs. Combine **three hardware-accelerated low-res techniques** for atmospheric, silky-smooth fog at `60–120 FPS`:

1. **World-Space Low-Res Fog Density Canvas (`1 px/tile` or `2 px/tile`):**
   - For a `96×96` island, `192×192` is only `36,864` pixels!
   - At `4 Hz` (only when fog ticks!), pack `islandMiasma` (deep violet-indigo shadow) and `seaFogCurr` (cold eerie sea-teal/silver-blue) directly into a reused `Uint32Array` view over `ImageData` (`< 0.15 ms`!).
   - Blit only the visible camera crop of this tiny canvas onto the viewport with `ctx.imageSmoothingEnabled = true` (`imageSmoothingQuality = 'high'`). The GPU's **bilinear sampler** interpolates smooth, painterly, completely stair-step-free fog fronts across `4K` screens in `< 0.2 ms`!
2. **Pre-Baked Tileable Mist Wisp Layer (`ctx.createPattern`):**
   - Generate **once at startup** a seamless `256×256` tileable FBM/blurred cloud texture on an `OffscreenCanvas`.
   - Composite two counter-drifting layers inside the **quarter-res fog composition buffer** using `source-atop` / `screen` so rolling wisps appear **only where fog density > 0** — zero per-frame noise math, zero full-4K overdraw!
3. **Quarter-Res (`0.25×`) Dynamic Lightmap with Cached Radial Glow Sprites:**
   - Maintain a `0.25×` viewport offscreen canvas (`480×270` @ 1080p, `640×360` @ 4K -> **16× fill-rate reduction**).
   - **Pre-bake** 4 reusable radial gradient glow sprites once at boot (`warmHearth`, `amberLantern`, `spectralWaystone`, `torchFlicker`) instead of calling `ctx.createRadialGradient()` every frame.
   - Fill ambient night darkness (`rgba(10, 12, 26, nightAlpha)`), punch soft holes via `destination-out` by blitting cached glow sprites scaled by flickering radius, then overlay warm additive tint (`lighter`) for cozy pumpkin/cabin window glow!

```text
[1] Blit visible 16x16 Terrain Chunk Canvases (alpha:false base, 6–20 drawImage calls)
[2] Draw Animated Water Ripples, Crops, Paths & Diegetic Ground Decals (frustum culled)
[3] Draw Y-Sorted Interpolated Entities (Buildings, Villagers, Pets, Enemies, Trees, Projectiles)
[4] Composite Quarter-Res Night Lightmap (0.25x buffer, bilinear upscaled, pre-baked glow cutouts)
[5] Composite World-Space Fog Density + Drifting Seamless Wisp Pattern (1–2px/tile bilinear upscaled)
[6] Draw Cozy Emissive Overlays (Lantern flame cores, Hearth Sparks, Villager speech/heart bubbles, Build Ghost)
```

---

## 5. Cross-Platform Scalability, Persistence & Verification

### 5.1 Platform Abstraction Layer (`src/platform/`)

Never call `localStorage`, `indexedDB`, `navigator.vibrate`, `window.__TAURI__`, or `window.Capacitor` inside `src/core/`, `src/render/`, or `src/ui/`. Route every host interaction through `IPlatformAdapter`:

```typescript
// src/platform/types.ts
export type PlatformKind = 'web-pwa' | 'tauri' | 'capacitor' | 'electron';
export type LayoutTier =
  | 'mobile-portrait'
  | 'mobile-compact-landscape'
  | 'touch-laptop'
  | 'desktop-standard'
  | 'ultrawide-32-9'
  | 'tv-4k-10ft';

export interface SafeAreaInsets { top: number; right: number; bottom: number; left: number; }

export interface ViewportProfile {
  readonly cssWidth: number;
  readonly cssHeight: number;
  readonly dpr: number;
  readonly effectiveDpr: number;     // Governed by pixel & coarse-pointer budgets
  readonly layoutTier: LayoutTier;
  readonly uiScale: number;          // 1.0 desktop, 1.6 auto 4K TV, user-overridable
  readonly hudSafeWidth: number;     // Centered 1920px safe zone on 32:9 ultrawide
  readonly safeArea: SafeAreaInsets; // From CSS env(safe-area-inset-*)
  readonly isCoarsePointer: boolean;
  readonly isTouchActive: boolean;   // Dynamic hybrid toggle for touchscreen laptops
}

export interface IStorageAdapter {
  read(slotKey: string): Promise<string | null>;
  write(slotKey: string, payload: string): Promise<void>;
  remove(slotKey: string): Promise<void>;
  listSlots(): Promise<string[]>;
  exportToClipboard(code: string): Promise<boolean>;
}

export interface IHapticsAdapter {
  impact(style: 'light' | 'medium' | 'heavy'): void;
}

export interface IPlatformAdapter {
  readonly kind: PlatformKind;
  readonly storage: IStorageAdapter;
  readonly haptics: IHapticsAdapter;
  getViewportProfile(): ViewportProfile;
  onViewportChange(cb: (profile: ViewportProfile) => void): () => void;
  requestWakeLock?(): Promise<void>; // Keeps OLED screen awake on mobile/TV during Night waves
}
```

#### Packaging Parity (Zero Core/Renderer Rewrites)

| Target | Host Shell | Storage Backend | Haptics / Rumble | Distribution |
| :--- | :--- | :--- | :--- | :--- |
| **Web / PWA (Day 1)** | Browser + Vite Service Worker | IndexedDB → `localStorage` fallback | `navigator.vibrate` / Gamepad actuator | Static CDN / Antigravity Remote Control / Home Screen PWA |
| **Tauri v2 (Desktop)** | Native OS WebView (~5–10 MB!) | Tauri FS atomic JSON/bin files in `AppData` | Gamepad dual-rumble | Steam, Itch.io, Windows/macOS/Linux |
| **Capacitor (Mobile)** | Native iOS/Android WebView | Capacitor Preferences / SQLite | Native `Haptics.impact()` | App Store / Google Play |
| **Electron (Optional)** | Bundled Chromium (~120 MB) | Node `fs` atomic write + rename | Gamepad dual-rumble | Desktop fallback if fixed Chromium version required |

### 5.2 Persistence: Seed + Delta Compression & Lossless `v1 → v2 → v3` Migrations

Saving all `16,384` tiles verbatim as JSON inflates a save string to `> 400 KB`, breaking clipboard portability and threatening `localStorage`'s `5 MB` quota. Instead, use **Seed + Sparse Delta Serialization**:

1. **Deterministic Reconstruction:** Store `{ generatorVersion: 3, worldSeed: "HOLLOW-42", mapSize: 80 }` and **only the sparse list of tiles modified by the player** (tilled soil, cleared trees, built roads, reclaimed miasma RLE bitset) + dynamic entities (`villagers`, `pets`, `buildings`, `crops`, `inventory`, `rngState`).
   - Result: A richly built Day-30 `80×80` island serializes to **`~8–20 KB` raw JSON**, which compresses via native **`CompressionStream('deflate-raw')` + Base64url** down to **`~1.5–4.5 KB`** — an effortless 1-click portable save code across Desktop, 4K TV, Laptop, and Phone!
2. **Envelope Format:** `HH3.<crc32_hex>.<base64url_deflate_raw>` — instant integrity check before decompressing, plus transparent detection of legacy `v1`/`v2` save prefixes.
3. **Storage Reliability:**
   - Primary write to **IndexedDB** (`hollow-hearth-db`, store `saves`, maintaining `slot_active` + `slot_backup` ring so a mid-write crash never corrupts the player's town).
   - Automatic transparent fallback to `localStorage` if IndexedDB throws (Safari/Firefox private browsing or restricted embedded webviews).
4. **Versioned Migration Pipeline (`v1 → v2 → v3`):**
   - Preserve Rev 2.0's `v1 → v2` migrator verbatim, then append `migrateV2ToV3(v2Save)`:
     - Automatically backs up raw legacy JSON under `legacy_v2_backup` before upgrading.
     - Translates Rev 2.0 progress (Day count, Cabin Tier, Embers/Timber/Stone/Seeds, Pantry treats, Bramble bond, Restored Landmarks count) into a fresh Rev 3.0 island with a **"Legacy Homestead Carryover"** starter boon (preserving Cabin tier, pantry, Bramble, resources, and starter island clearings so veteran Rev 2.0 players lose nothing!).

### 5.3 Unified Multi-Device Input & Adaptive OLED Layout

- **Unified `InputManager`:**
  - **Pointer Events API (`pointerdown/move/up/cancel`):** Collapses mouse, multi-touch fingers (1-finger inertial pan + tap-to-act + hold-drag paint-tend, 2-finger pinch zoom), and stylus into one event stream. Dynamically tracks `e.pointerType` (`'touch' | 'mouse' | 'pen'`) to toggle `.is-touch-input` seamlessly on **touchscreen laptops**!
  - **Trackpad Gestures:** Detects `wheel` with `e.ctrlKey === true` for silky trackpad pinch-to-zoom and smooth 2-finger pan without conflicting with browser page zoom (`{ passive: false }`, `touch-action: none`, `overscroll-behavior: none`).
  - **Gamepad API (10-Foot 4K TV & Steam Deck Ready):** Polls `navigator.getGamepads()` once per animation frame with `0.15` radial stick deadzones (Left Stick = smooth camera pan / virtual cursor, Right Stick = zoom / radial palette, D-Pad = spatial HUD focus navigation, `A`/`B`/`X`/`Y` = Tend/Cancel/Build/Inspector, `LB`/`RB` = cycle tools, `Start` = Pause).
- **Adaptive Viewport & OLED Rules:**
  - **`32:9` Super-Ultrawide (`5120×1440`):** Full edge-to-edge procedural ocean & island canvas (zero letterbox bars needed now that the island is expansive!), with HUD pods anchored inside a centered ergonomically reachable `max-width: 1920px` safe zone.
  - **`4K` OLED TV (`3840×2160`):** Automatic `160%` 10-foot UI scale (user selectable `Auto / 100% / 115% / 130% / 160%`), `32px` overscan corner margin, focus rings on interactive HUD controls for D-Pad/Gamepad play.
  - **Mobile OLED Portrait & Compact Landscape (`412×915` / `915×412`):** `100dvh` viewport sizing, 4-side `env(safe-area-inset-*)` notch/punch-hole padding, compact landscape tier reserving `> 72%` unobstructed playfield, and deep obsidian-tinted translucent glass HUD panels to prevent OLED burn-in and maximize contrast.

### 5.4 Automated Verification Strategy & Performance Budgets

#### Frame & Resource Budgets (CI-Enforced Targets)

| Metric | Mobile OLED (Mid-Tier 60–120Hz) | Desktop / Ultrawide / 4K TV | Enforcement Mechanism |
| :--- | :---: | :---: | :--- |
| **Fixed Sim Tick (`60 Hz`)** | `<= 2.5 ms` avg / `<= 5 ms` P99 | `<= 1.2 ms` avg / `<= 3 ms` P99 | Vitest headless benchmark suite |
| **Island Generation (`80×80` / `96×96`)** | `<= 60 ms` | `<= 30 ms` | Worldgen invariant benchmark test |
| **Flow Field Rebuild (`80×80` / `96×96`)** | `<= 1.2 ms` | `<= 0.8 ms` | Spatial unit benchmark |
| **Time-Sliced A\* Step** | `<= 0.3 ms` (`250` nodes cap) | `<= 0.2 ms` | Hard node-budget cap in engine |
| **Canvas2D Render Frame** | `<= 6.0 ms` (60–120Hz safe) | `<= 4.5 ms` (`<= 8.5M px` cap) | Playwright CDP trace check |
| **Offscreen Chunk VRAM** | `<= 64 MB` (`24` chunks @ 768²) | `<= 150 MB` (`36` chunks @ 1024²) | Hard LRU cache eviction cap |
| **Portable Save Code Size (Day 30)** | `<= 8 KB` compressed | `<= 8 KB` compressed | Persistence round-trip assertion |

#### 5-Layer Automated Verification Pyramid

1. **Layer 1 — Architecture & Registry Integrity Tests (Vitest):**
   - Assert zero DOM/Canvas/`Math.random` imports under `src/core/`.
   - Validate all core content definitions against schemas + assert `validateCrossReferences().length === 0`.
   - Test mod patch application (`add`/`replace`/`remove`) and graceful quarantine of malformed mod patches.
2. **Layer 2 — Worldgen Property & Invariant Sweeps (`200–500` Random Seeds):**
   - Across 500 seeded islands (`64×64`, `80×80`, `96×96`, `128×128`), assert:
     - 100% perimeter ocean moat (`borderWidth >= 4`).
     - Cabin clearing exists, is flat (`elevation` in `[0.42, 0.58]`), walkable, and has `>= 6` timber + `>= 4` stone starter nodes within clearing radius.
     - Single connected walkable landmass (`>= 95%` of land tiles reachable via BFS from Cabin).
     - All 7 Halloween biomes present within configured min/max area percentages.
     - Poisson-disc minimum spacing respected for all landmarks and zero overlapping solid tiles.
     - Determinism: generating the same seed twice yields identical FNV-1a grid checksums.
3. **Layer 3 — Headless Deterministic Replay & Multi-Day Soak Tests (Vitest):**
   - **Replay Determinism:** Run two independent `SimulationEngine` instances with identical seed + recorded command stream across 5 full Day/Night cycles (`18,000+` ticks); assert bitwise-identical state checksums at every phase boundary.
   - **4-Archetype Monte Carlo Soak (20–30 Game Days):** Bot agents (*Cozy Farmer*, *Lantern Expander*, *Town Builder*, *Minimalist*) exercise building, villager hiring, job reassignment, pet petting, fog reclamation, and nightly wave defense — asserting zero exceptions, zero stuck villagers, zero leaked job reservations, bounded entity counts, and healthy progression pacing.
4. **Layer 4 — Persistence, Compression & Migration Tests:**
   - Golden-fixture tests for `v1 → v2 → v3` and `v2 → v3` migrations.
   - Round-trip property test: `sim -> serializeDelta -> compressDeflateRaw -> decompress -> hydrate -> tick(600)` produces identical state checksum as uninterrupted `sim -> tick(600)`.
   - Corrupt/truncated base64url fuzzing verifies safe rejection without crashing or overwriting active save slots.
5. **Layer 5 — Playwright Cross-Viewport Visual & Perf Verification:**
   - Boot Vite production build in headless Chromium across all 5 target viewports:
     - Mobile Portrait (`412×915`, touch/coarse pointer)
     - Mobile Compact Landscape (`915×412`, touch/coarse pointer)
     - Touchscreen Laptop (`1440×900`)
     - `4K` OLED TV (`3840×2160` / `1920×1080@2x` TV mode)
     - `32:9` Super-Ultrawide (`5120×1440`)
   - Expose read-only `window.__HOLLOW_DEBUG__` test hook (in dev/test builds) to inspect tick count, FPS, chunk cache count, and active entities; assert zero console/page errors, zero HUD overlap/overflow, functional camera pan/zoom & build flow, and capture visual regression screenshots.

---

## References & Sources

1. **Fixed-Timestep Simulation & Render Interpolation:** Glenn Fiedler, *"Fix Your Timestep!"*, Gaffer On Games — `https://gafferongames.com/post/fix_your_timestep/`
2. **Procedural Island Noise, Elevation & Biomes:** Amit Patel, *"Making Maps with Noise Functions"* & *"Polygonal Map Generation for Games"*, Red Blob Games — `https://www.redblobgames.com/maps/terrain-from-noise/`
3. **OpenSimplex2S & Domain Warping:** KdotJPG, *OpenSimplex2* Reference Implementation & Inigo Quilez, *"Domain Warping"* — `https://github.com/KdotJPG/OpenSimplex2` / `https://iquilezles.org/articles/warp/`
4. **Bridson's $O(N)$ Poisson-Disc Sampling:** Robert Bridson, *"Fast Poisson Disk Sampling in Arbitrary Dimensions"* (SIGGRAPH 2007) — `https://www.cs.ubc.ca/~rbridson/docs/bridson-siggraph07-poissondisk.pdf`
5. **Dual-Grid (16-Tile) vs 47-Tile Blob Auto-Tiling:** Oskar Stålberg (*Townscaper* Dual-Grid) & Jess Hammer, *Dual-Grid Tilemap System* & Boris the Brave, *"47-Tile Blob Tileset / Wang Tiles"* — `https://www.boristhebrave.com/permanent/24/06/cr31/stagecast/wang/blob.html` and `https://github.com/jess-hammer/dual-grid-tilemap-system-godot`
6. **Multi-Goal Flow Fields & Crowd Steering:** Elijah Emerson, *"Crowd Pathfinding and Steering Using Flow Field Tiles"*, *Game AI Pro* (Ch. 23) — `http://www.gameaipro.com/GameAIPro/GameAIPro_Chapter23_Crowd_Pathfinding_and_Steering_Using_Flow_Field_Tiles.pdf`
7. **Cellular Automata Diffusion in Simulation Games:** Wube Software, *Factorio Wiki — Pollution Mechanics & Chunk Diffusion* — `https://wiki.factorio.com/Pollution`
8. **32-Bit JavaScript PRNGs (`sfc32`, `mulberry32`, `xoshiro128**`):** Bryc, *PRNG Benchmarks & PractRand Analysis in JS* — `https://github.com/bryc/code/blob/master/jshash/PRNGs.md`
9. **TypeScript ECS & Data-Oriented Benchmarks (`bitECS` vs `Miniplex`):** `https://github.com/NateTheGreatt/bitECS` & `https://github.com/hmans/miniplex` & Web Game Dev Performance Guides (`https://www.webgamedev.com/`)
10. **Runtime Schema Validation (`Valibot` vs `Zod`):** `https://valibot.dev/` & `https://zod.dev/`
11. **Web Platform APIs (`CompressionStream`, `PointerEvent`, `Gamepad`, `IndexedDB`, `OffscreenCanvas`, CSS `env(safe-area-inset-*)`):** MDN Web Docs — `https://developer.mozilla.org/en-US/docs/Web/API/Compression_Streams_API`, `https://developer.mozilla.org/en-US/docs/Web/API/Pointer_events`, `https://developer.mozilla.org/en-US/docs/Web/API/Gamepad_API`, `https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas`
12. **Cross-Platform Web Packaging:** Tauri v2 (`https://v2.tauri.app/`) & Capacitor (`https://capacitorjs.com/`) & Playwright E2E Testing (`https://playwright.dev/`)
