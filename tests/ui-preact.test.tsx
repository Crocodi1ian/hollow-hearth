import { createRef, render } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONTENT } from '../src/content/index.ts';
import type { GameCommand } from '../src/core/commands.ts';
import { InputManager } from '../src/platform/inputManager.ts';
import {
  DEFAULT_ACCESSIBILITY_PREFS,
  type HudActionCallbacks,
  type UserPrefs,
  type ViewportMetrics,
} from '../src/platform/types.ts';
import { createRev5Engine } from '../src/sim/index.ts';
import {
  DAWN_DISMISS_GRACE_MS,
  DockBar,
  mountHud,
  navigateSpatialFocus,
  TopBar,
  UiSignalStore,
  type MountedHud,
} from '../src/ui/index.ts';
import { HudContext } from '../src/ui/context.ts';

function createMockCallbacks(dispatched: GameCommand[] = []): HudActionCallbacks & {
  readonly resetCameraSpy: ReturnType<typeof vi.fn>;
  readonly focusWorldSpy: ReturnType<typeof vi.fn>;
  readonly toggleLayerSpy: ReturnType<typeof vi.fn>;
  readonly updatePrefsSpy: ReturnType<typeof vi.fn>;
} {
  const resetCameraSpy = vi.fn();
  const focusWorldSpy = vi.fn();
  const toggleLayerSpy = vi.fn();
  const updatePrefsSpy = vi.fn();

  return {
    resetCameraSpy,
    focusWorldSpy,
    toggleLayerSpy,
    updatePrefsSpy,
    onDispatch: (cmd) => {
      dispatched.push(cmd);
    },
    onNewIsland: vi.fn(),
    onContinueSave: vi.fn(),
    onResetSave: vi.fn(),
    onFocusWorld: focusWorldSpy,
    onFollowEntity: vi.fn(),
    onZoomStep: vi.fn(),
    onOrbitStep: vi.fn(),
    onResetOrbit: vi.fn(),
    onResetCamera: resetCameraSpy,
    onToggleLayer: toggleLayerSpy,
    onUpdatePrefs: updatePrefsSpy,
    onExportSaveCode: async () => 'HH5.test.code',
    onImportSaveCode: async () => true,
    onMinimapModeChange: vi.fn(),
    onMinimapNavigate: vi.fn(),
    onUiClick: vi.fn(),
    onHoverTick: vi.fn(),
  };
}

function makeMetrics(
  inlineSize: number,
  blockSize: number,
  pointerCoarse = false,
): ViewportMetrics {
  return {
    inlineSize,
    blockSize,
    aspectRatio: inlineSize / Math.max(1, blockSize),
    rawDpr: pointerCoarse ? 2.625 : 1,
    safeArea: { top: 0, right: 0, bottom: 0, left: 0 },
    segments: [{ left: 0, top: 0, width: inlineSize, height: blockSize }],
    foldPosture: 'flat',
    hingeRect: null,
    pointerCoarse,
    anyPointerCoarse: pointerCoarse,
    canHover: !pointerCoarse,
    activeInput: pointerCoarse ? 'touch' : 'mouse',
    prefersReducedMotion: false,
    prefersHighContrast: false,
  };
}

function defaultPrefs(overrides?: Partial<UserPrefs>): UserPrefs {
  return {
    performanceMode: 'auto',
    a11y: { ...DEFAULT_ACCESSIBILITY_PREFS },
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
      musicVolume: 0.7,
      sfxVolume: 0.85,
      ambienceVolume: 0.65,
    },
    ...overrides,
  };
}

function flushMicrotasks(delayMs = 0): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, delayMs));
}

describe('Hollow Hearth Rev 5.0 — Fluid Adaptive, Accessibility, Sandbox & Emergent UI', () => {
  const mountedHuds: MountedHud[] = [];
  const containers: HTMLElement[] = [];

  afterEach(() => {
    while (mountedHuds.length > 0) {
      mountedHuds.pop()!.dispose();
    }
    while (containers.length > 0) {
      const c = containers.pop()!;
      render(null, c);
      c.remove();
    }
  });

  function mountTestHud(preset: 'lone_cabin' | 'quick_hamlet' = 'quick_hamlet') {
    const root = document.createElement('div');
    document.body.appendChild(root);
    containers.push(root);

    const engine = createRev5Engine({
      seed: 'UI-TEST-505',
      mapSize: 64,
      difficulty: 'standard_hearth',
      peacefulMode: false,
      startPreset: preset,
    });

    const dispatched: GameCommand[] = [];
    const callbacks = createMockCallbacks(dispatched);
    const store = new UiSignalStore({ showTitle: false, minimapOpen: true, userMinimapPref: true });
    const hud = mountHud(root, DEFAULT_CONTENT, store, callbacks);
    mountedHuds.push(hud);

    hud.applyViewport(makeMetrics(1440, 900), defaultPrefs());
    hud.syncViewModel(engine.getUiViewModel(), true, true);

    return { root, engine, store, hud, callbacks, dispatched };
  }

  it('strictly isolates hoveredTile updates so pointer hover NEVER re-renders TopBar or DockBar', async () => {
    const root = document.createElement('div');
    document.body.appendChild(root);
    containers.push(root);

    const engine = createRev5Engine({
      seed: 'HOVER-ISO-505',
      mapSize: 64,
      difficulty: 'standard_hearth',
      peacefulMode: false,
      startPreset: 'quick_hamlet',
    });
    const store = new UiSignalStore({ showTitle: false });
    store.syncFromViewModel(engine.getUiViewModel(), true, true);
    const callbacks = createMockCallbacks();
    const minimapRef = createRef<HTMLCanvasElement>();

    let topBarRenders = 0;
    let dockBarRenders = 0;

    function InstrumentedTopBar() {
      topBarRenders++;
      return <TopBar minimapCanvasRef={minimapRef} />;
    }
    function InstrumentedDockBar() {
      dockBarRenders++;
      return <DockBar />;
    }

    render(
      <HudContext.Provider value={{ content: DEFAULT_CONTENT, store, callbacks }}>
        <InstrumentedTopBar />
        <InstrumentedDockBar />
      </HudContext.Provider>,
      root,
    );

    expect(topBarRenders).toBe(1);
    expect(dockBarRenders).toBe(1);

    for (let i = 0; i < 15; i++) {
      store.setHoveredTile({ tx: 10 + i, ty: 20 + i });
      store.updateCursorChip({ text: `Tile ${i}`, tone: 'normal', x: 100 + i * 5, y: 120 });
    }
    await flushMicrotasks();

    expect(topBarRenders).toBe(1);
    expect(dockBarRenders).toBe(1);
    expect(store.getState().hoveredTile).toEqual({ tx: 24, ty: 34 });
  });

  it('drives working --user-ui-scale (85%..160%) on ALL screens (MORPH-4 / A11Y-4) & eliminates .tier-* classes', async () => {
    const { root, hud } = mountTestHud('quick_hamlet');
    const shell = root.querySelector<HTMLElement>('.hh-shell');
    expect(shell).not.toBeNull();

    // ZERO hardcoded device-tier classes!
    expect(shell!.className).not.toMatch(/tier-/);

    // Default 100%
    expect(document.documentElement.style.getPropertyValue('--user-ui-scale')).toBe('1');
    expect(shell!.style.getPropertyValue('--user-ui-scale')).toBe('1');

    // Scale to 140% on Desktop
    hud.applyViewport(
      makeMetrics(1440, 900),
      defaultPrefs({ a11y: { ...DEFAULT_ACCESSIBILITY_PREFS, uiScalePct: 140 } }),
    );
    await flushMicrotasks();
    expect(document.documentElement.style.getPropertyValue('--user-ui-scale')).toBe('1.4');
    expect(shell!.style.getPropertyValue('--user-ui-scale')).toBe('1.4');

    // Scale to 160% on Pixel 11 Pro Portrait (412x915) — works on mobile too!
    hud.applyViewport(
      makeMetrics(412, 915, true),
      defaultPrefs({ a11y: { ...DEFAULT_ACCESSIBILITY_PREFS, uiScalePct: 160 } }),
    );
    await flushMicrotasks();
    expect(document.documentElement.style.getPropertyValue('--user-ui-scale')).toBe('1.6');
    expect(shell!.style.getPropertyValue('--user-ui-scale')).toBe('1.6');
    expect(shell!.dataset.input).toBe('touch');
  });

  it('enforces mutual Drawer/Popover exclusion (MORPH-2) & restores Minimap after Desktop -> Mobile -> Desktop morph (MORPH-5)', async () => {
    const { root, store, hud } = mountTestHud('quick_hamlet');

    // Open Weather Barometer -> opening Town Drawer MUST close Barometer
    const weatherBtn = root.querySelector<HTMLButtonElement>('.hh-weather-dial');
    weatherBtn!.click();
    await flushMicrotasks();
    expect(root.querySelector('.hh-barometer-popover')).not.toBeNull();

    store.openDrawer('town');
    await flushMicrotasks();
    expect(root.querySelector('.hh-barometer-popover')).toBeNull();
    expect(root.querySelector('[data-testid="side-drawer"]')).not.toBeNull();

    // Close drawer -> Minimap visible at 1440x900
    store.closeDrawers();
    await flushMicrotasks();
    const minimapCard = root.querySelector<HTMLElement>('[data-testid="minimap-card"]');
    expect(minimapCard!.classList.contains('is-hidden')).toBe(false);

    // Morph to Pixel 11 Pro Portrait (412x915) -> Minimap auto-hides cleanly
    hud.applyViewport(makeMetrics(412, 915, true), defaultPrefs());
    await flushMicrotasks();
    expect(minimapCard!.classList.contains('is-hidden')).toBe(true);
    expect(store.userMinimapPrefSignal.value).toBe(true);

    // Morph back to Desktop (1440x900) -> Minimap AUTOMATICALLY restores!
    hud.applyViewport(makeMetrics(1440, 900, false), defaultPrefs());
    await flushMicrotasks();
    expect(minimapCard!.classList.contains('is-hidden')).toBe(false);
  });

  it('dismisses DawnSummaryModal with Escape (A11Y-3) & dispatches DISMISS_DAWN_SUMMARY', async () => {
    const { root, engine, hud, dispatched } = mountTestHud('quick_hamlet');

    const st = engine.getState();
    st.phase = 'dawn_summary';
    st.lastDawnSummary = {
      nightNumber: 1,
      survived: true,
      monstersDefeated: 6,
      embersEarned: 45,
      timberBonus: 12,
      stoneBonus: 8,
      cropsMatured: 2,
      buildingsRepaired: 0,
      cozinessDelta: 5,
      reclaimedPct: 24.5,
      bossDefeated: false,
    };
    st.uiRevision++;
    hud.syncViewModel(engine.getUiViewModel(), true, true);
    await flushMicrotasks();

    expect(root.querySelector('[data-testid="dawn-summary-modal"]')).not.toBeNull();

    // Wait past grace window so Escape dismisses cleanly
    await flushMicrotasks(DAWN_DISMISS_GRACE_MS + 40);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await flushMicrotasks();

    expect(dispatched.some((c) => c.type === 'DISMISS_DAWN_SUMMARY')).toBe(true);
  });

  it('renders Villager Mind Card with 6 Needs, actionLabel, Moodlets, Memories, Learn Rumor & explicit Wish objectiveText (BUG-2)', async () => {
    const { root, engine, store, hud, dispatched } = mountTestHud('quick_hamlet');
    const st = engine.getState();
    const villager = Array.from(st.villagers.values())[0];
    expect(villager).toBeDefined();

    villager.actionLabel = 'Warming hands beside the Bonfire';
    villager.moodlets = [
      { id: 'toasty_hearthside', label: 'Toasty Hearthside', delta: 12, expiresTick: st.tick + 6000 },
      { id: 'damp_cloak', label: 'Damp Cloak', delta: -5, expiresTick: st.tick + 3000 },
    ];
    villager.memories = [
      {
        kind: 'fought_fire',
        summary: 'Helped douse a pine glade brushfire!',
        tx: 32,
        ty: 32,
        layer: 0,
        day: 1,
        valence: 14,
      },
    ];
    villager.rumors = [
      {
        id: 'rumor-1',
        kind: 'undiscovered_portal',
        text: 'Whispers of an untouched crystal cave mouth to the Northwest.',
        tx: 18,
        ty: 20,
        layer: 0,
        originVillagerId: villager.id,
        hops: 1,
        expiresDay: 5,
        sharedWithPlayer: false,
      },
    ];
    villager.activeWish = {
      id: 'wish-1',
      kind: 'place_near_landmark',
      title: 'Waterfall Overlook Bench',
      objectiveText: 'Place 1 Carved Bench within 6 tiles of the Whispering Waterfall',
      targetId: 'autumn_bench',
      targetTx: 26,
      targetTy: 28,
      targetRadius: 6,
      requiredCount: 1,
      progress: 0,
      rewardEmbers: 30,
      rewardFriendship: 50,
    };
    st.uiRevision++;
    hud.syncViewModel(engine.getUiViewModel(), true, true);

    store.selectEntity(villager.id, 'villager');
    store.setTownSubTab('card');
    store.openDrawer('town');
    await flushMicrotasks();

    const mindCard = root.querySelector('[data-testid="villager-mind-card"]');
    expect(mindCard).not.toBeNull();

    // All 6 Needs meters rendered
    const needs = Array.from(mindCard!.querySelectorAll('[data-need-id]')).map(
      (el) => (el as HTMLElement).dataset.needId,
    );
    expect(needs).toEqual(['warmth', 'nourishment', 'rest', 'belonging', 'craft', 'wonder']);

    // Live Utility AI actionLabel
    expect(mindCard!.querySelector('[data-testid="villager-action-label"]')?.textContent).toContain(
      'Warming hands beside the Bonfire',
    );

    // Positive & Negative Moodlet chips
    const moodletsBox = mindCard!.querySelector('[data-testid="villager-moodlets"]');
    expect(moodletsBox!.textContent).toContain('Toasty Hearthside');
    expect(moodletsBox!.textContent).toContain('+12');
    expect(moodletsBox!.textContent).toContain('Damp Cloak');
    expect(moodletsBox!.textContent).toContain('-5');

    // Explicit Wish title + objectiveText (BUG-2 solved!)
    const wishObjective = mindCard!.querySelector('[data-testid="villager-wish-objective"]');
    expect(wishObjective).not.toBeNull();
    expect(wishObjective!.textContent).toContain(
      'Place 1 Carved Bench within 6 tiles of the Whispering Waterfall',
    );

    // Episodic Memory rendered
    expect(mindCard!.querySelector('[data-testid="villager-memories"]')?.textContent).toContain(
      'Helped douse a pine glade brushfire!',
    );

    // Learn Rumor button dispatches exact frozen command `LEARN_RUMOR`
    const rumorBtn = mindCard!.querySelector<HTMLButtonElement>('[data-testid="learn-rumor-btn"]');
    expect(rumorBtn).not.toBeNull();
    rumorBtn!.click();
    await flushMicrotasks();
    expect(dispatched.some((c) => c.type === 'LEARN_RUMOR' && c.villagerId === villager.id)).toBe(true);
  });

  it('renders SandboxPanel dials, Peddler trades (ACCEPT_PEDDLER_OFFER) & all 7 Wildlife Trust guilds incl. wild_fox', async () => {
    const { root, engine, store, hud, dispatched } = mountTestHud('quick_hamlet');
    const st = engine.getState();
    st.wallet.timber = 50;
    st.wildlifeTrust.wild_fox = 62;
    st.activeEvent = {
      id: 'wandering_peddler',
      label: 'Wandering Island Peddler',
      description: 'A lantern-lit skiff moors along the coast offering cozy trades.',
      focusX: 40,
      focusY: 40,
      startedTick: st.tick,
      endsTick: st.tick + 12000,
      peddlerOffers: [
        {
          giveResource: 'timber',
          giveAmount: 8,
          receiveResource: 'witchstone',
          receiveAmount: 2,
          purchased: false,
        },
      ],
    };
    st.uiRevision++;
    hud.syncViewModel(engine.getUiViewModel(), true, true);

    store.openDrawer('sandbox');
    await flushMicrotasks();

    const panel = root.querySelector('[data-testid="sandbox-panel"]');
    expect(panel).not.toBeNull();

    // Toggle Creative Free-Build -> dispatches exact `SET_SANDBOX_RULES`
    const creativeToggle = panel!.querySelector<HTMLInputElement>(
      '[data-sandbox-toggle="creativeFreeBuild"]',
    );
    expect(creativeToggle).not.toBeNull();
    creativeToggle!.checked = true;
    creativeToggle!.dispatchEvent(new Event('change', { bubbles: true }));
    await flushMicrotasks();
    expect(
      dispatched.some((c) => c.type === 'SET_SANDBOX_RULES' && c.patch.creativeFreeBuild === true),
    ).toBe(true);

    // Click Peddler Trade -> dispatches exact `ACCEPT_PEDDLER_OFFER` with `offerIndex: 0`
    const offerBtn = panel!.querySelector<HTMLButtonElement>('[data-peddler-offer="0"]');
    expect(offerBtn).not.toBeNull();
    offerBtn!.click();
    await flushMicrotasks();
    expect(
      dispatched.some((c) => c.type === 'ACCEPT_PEDDLER_OFFER' && c.offerIndex === 0),
    ).toBe(true);

    // All 7 wildlife guilds rendered including wild_fox!
    const guilds = Array.from(panel!.querySelectorAll('[data-wildlife-trust]')).map(
      (el) => (el as HTMLElement).dataset.wildlifeTrust,
    );
    expect(guilds).toHaveLength(7);
    expect(guilds).toContain('wild_fox');
    expect(panel!.querySelector('[data-wildlife-trust="wild_fox"]')?.textContent).toContain('62%');
  });

  it('exposes Sculpt & Grove dock tab (5 terraform brushes + Offering + Douse Fire) and all 5 Rev 5.0 Sandbox Props', async () => {
    const { root, engine, hud } = mountTestHud('quick_hamlet');

    // Open Sculpt & Grove tab
    const sculptTab = root.querySelector<HTMLButtonElement>('[data-dock-tab="terraform"]');
    expect(sculptTab).not.toBeNull();
    sculptTab!.click();
    await flushMicrotasks();

    const tools = Array.from(root.querySelectorAll('[data-terraform-tool]')).map(
      (el) => (el as HTMLElement).dataset.terraformTool,
    );
    expect(tools).toEqual([
      'raise_hill',
      'lower_basin',
      'soften_terrace',
      'sculpt_water',
      'plant_grove',
    ]);
    expect(root.querySelector('[data-sculpt-action="leave_offering"]')).not.toBeNull();
    expect(root.querySelector('[data-sculpt-action="douse_fire"]')).not.toBeNull();

    // Open Decor & Bridges tab at Tier 1 -> all 5 new Sandbox Props visible!
    const st = engine.getState();
    st.reclamationTier = 1;
    st.uiRevision++;
    hud.syncViewModel(engine.getUiViewModel(), true, true);

    const decorTab = root.querySelector<HTMLButtonElement>('[data-dock-tab="decor"]');
    decorTab!.click();
    await flushMicrotasks();

    const decorIds = Array.from(root.querySelectorAll('[data-build-id]')).map(
      (el) => (el as HTMLElement).dataset.buildId,
    );
    expect(decorIds).toContain('hearth_bonfire');
    expect(decorIds).toContain('wind_chime_post');
    expect(decorIds).toContain('autumn_birdhouse');
    expect(decorIds).toContain('wishing_lantern_arch');
    expect(decorIds).toContain('stone_stepping_ford');
  });

  it('renders SoundCaptionsOverlay (even when muted), PwaUpdateBanner, Settings A11y suite, 6-mode Minimap & labeled controls', async () => {
    const { root, store, hud, callbacks } = mountTestHud('quick_hamlet');

    // Mute all audio & enable Spatial Sound Radar
    hud.applyViewport(
      makeMetrics(1440, 900),
      defaultPrefs({
        a11y: {
          ...DEFAULT_ACCESSIBILITY_PREFS,
          soundCaptions: 'all',
          spatialSoundRadar: true,
          fontMode: 'hyperlegible',
          colorVisionMode: 'okabe-ito',
          highContrast: true,
        },
        audio: {
          musicMuted: true,
          sfxMuted: true,
          ambienceMuted: true,
          musicVolume: 0,
          sfxVolume: 0,
          ambienceVolume: 0,
        },
      }),
    );

    store.pushSoundCaption(
      {
        id: 77,
        category: 'weather',
        text: 'Thunder rumble',
        bearing: 'left',
        importance: 'notable',
        worldX: 12,
        worldY: 14,
        timestampMs: 5000,
      },
      'NW',
    );
    await flushMicrotasks();

    const captionsEl = root.querySelector('[data-testid="sound-captions-overlay"]');
    expect(captionsEl).not.toBeNull();
    expect(captionsEl!.textContent).toContain('NW');
    expect(captionsEl!.textContent).toContain('Thunder rumble');
    expect(root.querySelector('[data-testid="spatial-sound-radar"]')).not.toBeNull();

    // Font & CVD & High-Contrast attributes propagated to shell + html
    const shell = root.querySelector<HTMLElement>('.hh-shell');
    expect(shell!.dataset.font).toBe('hyperlegible');
    expect(shell!.dataset.cvd).toBe('okabe-ito');
    expect(shell!.dataset.contrast).toBe('high');

    // PWA Update Ready banner invokes save-before-reload handler
    const applySpy = vi.fn(async () => undefined);
    store.setPwaUpdateHandler(applySpy);
    store.setPwaUpdateReady(true);
    await flushMicrotasks();
    const pwaBanner = root.querySelector('[data-testid="pwa-update-banner"]');
    expect(pwaBanner).not.toBeNull();
    pwaBanner!.querySelector<HTMLButtonElement>('.hh-btn--primary')!.click();
    await flushMicrotasks();
    expect(applySpy).toHaveBeenCalledTimes(1);

    // 6-Mode Minimap includes 'Chem' (`chemistry`) + accessible labels on canvases!
    const minimapTabs = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-minimap-mode]')).map(
      (btn) => btn.textContent,
    );
    expect(minimapTabs).toEqual(['Bio', 'Fog', 'Town', 'Wave', 'Cave', 'Chem']);
    expect(hud.getGameCanvas().getAttribute('aria-label')).toContain('Hollow Hearth');
    expect(hud.getMinimapCanvas().getAttribute('aria-label')).toContain('Minimap');

    // SettingsPanel renders Performance Mode + Governor telemetry + A11y + labeled savecode textarea (A11Y-7)
    store.setGovernorTelemetry({
      mode: 'auto',
      rung: 5,
      detectedRefreshHz: 120,
      targetFrameMs: 8.33,
      p75WallMs: 8.2,
      p75JsMs: 3.1,
      effectiveDpr: 1.5,
      thermalBackoffMs: 0,
    });
    store.openDrawer('settings');
    await flushMicrotasks();
    const settingsEl = root.querySelector('[data-testid="settings-panel"]');
    expect(settingsEl).not.toBeNull();
    expect(settingsEl!.textContent).toContain('Auto (Governor)');
    expect(settingsEl!.textContent).toContain('Rung 5/7');
    expect(settingsEl!.textContent).toContain('Atkinson Hyperlegible');
    expect(settingsEl!.querySelector('label[for="hh-savecode-input"]')).not.toBeNull();
    expect(settingsEl!.querySelector('#hh-savecode-input')).not.toBeNull();

    // Clicking Okabe-Ito or Performance Mode calls onUpdatePrefs cleanly
    settingsEl!.querySelector<HTMLButtonElement>('[data-perf-mode="performance"]')!.click();
    expect(callbacks.updatePrefsSpy).toHaveBeenCalled();
  });

  it('activates focus-trap inside SideDrawer and restores focus to opener on Escape (A11Y-3) + gives HeartPips/StarPips role="img" (DEFECT-UI-2)', async () => {
    const { root } = mountTestHud('quick_hamlet');

    const townBtn = root.querySelector<HTMLButtonElement>('[data-drawer-btn="town"]');
    expect(townBtn).not.toBeNull();
    townBtn!.focus();
    expect(document.activeElement).toBe(townBtn);

    // Open Town Drawer -> focus moves inside the SideDrawer!
    townBtn!.click();
    await flushMicrotasks();
    const drawer = root.querySelector<HTMLElement>('[data-testid="side-drawer"]');
    expect(drawer).not.toBeNull();
    expect(drawer!.contains(document.activeElement)).toBe(true);

    // DEFECT-UI-2: Every HeartPips / StarPips span with aria-label MUST carry role="img"!
    const pips = Array.from(root.querySelectorAll<HTMLElement>('.hh-pips'));
    expect(pips.length).toBeGreaterThan(0);
    for (const pip of pips) {
      expect(pip.getAttribute('role')).toBe('img');
      expect(pip.getAttribute('aria-label')).toBeTruthy();
    }

    // Pressing Escape deactivates focus-trap, closes drawer, and restores focus to townBtn!
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await flushMicrotasks();
    expect(root.querySelector('[data-testid="side-drawer"]')).toBeNull();
    expect(document.activeElement).toBe(townBtn);

    // Repeat on Sandbox Drawer
    const sandboxBtn = root.querySelector<HTMLButtonElement>('[data-drawer-btn="sandbox"]');
    expect(sandboxBtn).not.toBeNull();
    sandboxBtn!.focus();
    sandboxBtn!.click();
    await flushMicrotasks();
    expect(root.querySelector('[data-testid="side-drawer"]')?.contains(document.activeElement)).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await flushMicrotasks();
    expect(root.querySelector('[data-testid="side-drawer"]')).toBeNull();
    expect(document.activeElement).toBe(sandboxBtn);
  });

  it('preserves open <select> job dropdown DOM node & focus in TownPanel across resource ticks', async () => {
    const { root, engine, store, hud } = mountTestHud('quick_hamlet');

    store.openDrawer('town');
    await flushMicrotasks();

    const villagers = engine.getUiViewModel().villagers;
    expect(villagers.length).toBeGreaterThanOrEqual(2);
    const targetVillager = villagers[0];

    const selectEl = root.querySelector<HTMLSelectElement>(
      `[data-testid="job-select-${targetVillager.id}"]`,
    );
    expect(selectEl).not.toBeNull();
    selectEl!.focus();
    expect(document.activeElement).toBe(selectEl);

    for (let i = 0; i < 5; i++) {
      const st = engine.getState();
      st.wallet.timber += 5;
      st.wallet.embers += 12;
      st.clockHour += 0.1;
      st.uiRevision++;
      hud.syncViewModel(engine.getUiViewModel(), true, true);
      await flushMicrotasks();
    }

    const selectAfter = root.querySelector<HTMLSelectElement>(
      `[data-testid="job-select-${targetVillager.id}"]`,
    );
    expect(selectAfter).toBe(selectEl);
    expect(document.activeElement).toBe(selectEl);
  });

  it('sorts unlocked structures first, keeps locked Tier-2 Watchpost inspect-only, and supports [H]/[R]/Gamepad focusNav', async () => {
    const { root, store, hud, callbacks } = mountTestHud('lone_cabin');

    const wardTab = root.querySelector<HTMLButtonElement>('[data-dock-tab="defense_fog"]');
    wardTab!.click();
    await flushMicrotasks();

    const buildButtons = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-build-id]'));
    let sawLocked = false;
    for (const btn of buildButtons) {
      if (btn.dataset.locked === 'true') sawLocked = true;
      else expect(sawLocked).toBe(false);
    }

    const watchpostBtn = root.querySelector<HTMLButtonElement>('[data-build-id="watchpost"]');
    watchpostBtn!.click();
    await flushMicrotasks();
    expect(store.getState().selectedBuildId).toBeNull();
    expect(root.querySelector('[data-testid="locked-inspect-tip"]')).not.toBeNull();

    // Verify [H] Guide, [R] Camera Home, and Gamepad spatial focusNav
    const input = new InputManager(
      hud.getStageElement(),
      {
        onTapWorld: vi.fn(),
        onDragTendWorld: vi.fn(),
        onHoverWorld: vi.fn(),
        onPanScreen: vi.fn(),
        onFlingScreen: vi.fn(),
        onZoomAtScreen: vi.fn(),
        onAction: (action) => {
          if (action === 'toggle_guide') store.toggleDrawer('guide');
          if (action === 'reset_camera') callbacks.onResetCamera();
        },
        onTouchActiveChange: vi.fn(),
        onFirstGestureUnlockAudio: vi.fn(),
      },
      { globalTarget: window },
    );

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', bubbles: true }));
    await flushMicrotasks();
    expect(store.getState().activeDrawer).toBe('guide');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true }));
    await flushMicrotasks();
    expect(callbacks.resetCameraSpy).toHaveBeenCalledTimes(1);
    input.dispose();

    // Close Guide drawer so its focus-trap releases before testing standalone spatial nav scope
    store.closeDrawers();
    await flushMicrotasks();

    const navScope = document.createElement('div');
    const b1 = document.createElement('button');
    b1.dataset.fx = '100';
    b1.dataset.fy = '100';
    const b2 = document.createElement('button');
    b2.dataset.fx = '240';
    b2.dataset.fy = '100';
    navScope.append(b1, b2);
    document.body.appendChild(navScope);
    containers.push(navScope);

    b1.focus();
    expect(navigateSpatialFocus({ scope: navScope, direction: 'right' })).toBe(b2);
  });

  it('clamps WorldCallouts by half-width to prevent left/right screen clipping (BUG-3) and traps focus inside NewIslandStudio (A11Y-3)', async () => {
    const { root, store } = mountTestHud('quick_hamlet');

    // Push extreme left-edge and right-edge 3D callouts
    store.setWorldCallouts([
      {
        id: 'shrine-edge-left',
        kind: 'shrine',
        label: 'Cleanse Hollow Hearth Stump',
        x: 4,
        y: 300,
        wx: 10,
        wy: 10,
        layer: 0,
        accent: 'amber',
      },
      {
        id: 'shrine-edge-right',
        kind: 'shrine',
        label: 'Cleanse Hollow Hearth Stump',
        x: 1436,
        y: 300,
        wx: 50,
        wy: 10,
        layer: 0,
        accent: 'amber',
      },
    ]);
    await flushMicrotasks();

    const leftBtn = root.querySelector<HTMLButtonElement>('[data-callout-id="shrine-edge-left"]');
    const rightBtn = root.querySelector<HTMLButtonElement>('[data-callout-id="shrine-edge-right"]');
    expect(leftBtn).not.toBeNull();
    expect(rightBtn).not.toBeNull();

    const parseTranslateX = (el: HTMLElement): number => {
      const m = el.style.transform.match(/translate3d\(([-\d.]+)px/);
      return m ? Number(m[1]) : NaN;
    };
    expect(parseTranslateX(leftBtn!)).toBeGreaterThanOrEqual(88);
    expect(parseTranslateX(rightBtn!)).toBeLessThanOrEqual(1440 - 88);

    // NewIslandStudio opened from TitleOverlay activates focus-trap & restores focus to new-island-btn on Escape (DEFECT-UI-3!)
    store.setTitleVisible(true);
    await flushMicrotasks();
    const newIslandBtn = root.querySelector<HTMLButtonElement>('[data-testid="new-island-btn"]');
    expect(newIslandBtn).not.toBeNull();
    newIslandBtn!.focus();
    newIslandBtn!.click();
    await flushMicrotasks();
    const studio = root.querySelector<HTMLElement>('[data-testid="new-island-studio"]');
    expect(studio).not.toBeNull();
    expect(studio!.contains(document.activeElement)).toBe(true);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await flushMicrotasks();
    expect(root.querySelector('[data-testid="new-island-studio"]')).toBeNull();
    expect(document.activeElement?.getAttribute('data-testid')).toBe('new-island-btn');
  });
});
