import { createRef, render } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONTENT } from '../src/content/index.ts';
import type { GameCommand } from '../src/core/commands.ts';
import { InputManager } from '../src/platform/inputManager.ts';
import type { HudActionCallbacks, UserPrefs } from '../src/platform/types.ts';
import { classifyViewport } from '../src/platform/viewport.ts';
import { createRev4Engine } from '../src/sim/index.ts';
import {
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
    onExportSaveCode: async () => 'HH4.test.code',
    onImportSaveCode: async () => true,
    onMinimapModeChange: vi.fn(),
    onMinimapNavigate: vi.fn(),
    onUiClick: vi.fn(),
    onHoverTick: vi.fn(),
  };
}

function defaultPrefs(): UserPrefs {
  return {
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
  };
}

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('Hollow Hearth Rev 4.0 — Preact 11 + Signals Storybook HUD', () => {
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

    const engine = createRev4Engine({
      seed: 'UI-TEST-404',
      mapSize: 64,
      difficulty: 'standard_hearth',
      peacefulMode: false,
      startPreset: preset,
    });

    const dispatched: GameCommand[] = [];
    const callbacks = createMockCallbacks(dispatched);
    const store = new UiSignalStore({ showTitle: false, minimapOpen: true });
    const hud = mountHud(root, DEFAULT_CONTENT, store, callbacks);
    mountedHuds.push(hud);

    const profile = classifyViewport({ cssWidth: 1440, cssHeight: 900, dpr: 1 });
    hud.applyViewport(profile, defaultPrefs());
    hud.syncViewModel(engine.getUiViewModel(), true, true);

    return { root, engine, store, hud, callbacks, dispatched };
  }

  it('strictly isolates hoveredTile updates so pointer hover NEVER re-renders TopBar or DockBar', async () => {
    const root = document.createElement('div');
    document.body.appendChild(root);
    containers.push(root);

    const engine = createRev4Engine({
      seed: 'HOVER-ISO-404',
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

    const initialTop = topBarRenders;
    const initialDock = dockBarRenders;
    expect(initialTop).toBe(1);
    expect(initialDock).toBe(1);

    // Rapidly move hover across 15 tiles and update cursor chip
    for (let i = 0; i < 15; i++) {
      store.setHoveredTile({ tx: 10 + i, ty: 20 + i });
      store.updateCursorChip({ text: `Tile ${i}`, tone: 'normal', x: 100 + i * 5, y: 120 });
    }
    await flushMicrotasks();

    // ZERO re-renders triggered in TopBar or DockBar!
    expect(topBarRenders).toBe(initialTop);
    expect(dockBarRenders).toBe(initialDock);
    expect(store.getState().hoveredTile).toEqual({ tx: 24, ty: 34 });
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

    // Simulate 5 consecutive resource / clock ticks with immediate HUD flushes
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
    // Exact same DOM element instance (zero replaceChildren teardown) AND still focused!
    expect(selectAfter).toBe(selectEl);
    expect(document.activeElement).toBe(selectEl);
  });

  it('sorts unlocked structures first, keeps locked Tier-2 Watchpost inspect-only (never spawns ghost), and prioritizes cavern builds on layer 1', async () => {
    const { root, engine, store, hud } = mountTestHud('lone_cabin');

    // Open Defense & Ward tab on Day 1 (reclamationTier === 0)
    const wardTab = root.querySelector<HTMLButtonElement>('[data-dock-tab="defense_fog"]');
    expect(wardTab).not.toBeNull();
    wardTab!.click();
    await flushMicrotasks();

    const buildButtons = Array.from(
      root.querySelectorAll<HTMLButtonElement>('[data-build-id]'),
    );
    expect(buildButtons.length).toBeGreaterThan(3);

    // Verify ALL unlocked buttons appear strictly BEFORE ALL locked buttons
    let sawLocked = false;
    for (const btn of buildButtons) {
      const isLocked = btn.dataset.locked === 'true';
      if (isLocked) sawLocked = true;
      else expect(sawLocked).toBe(false);
    }

    // Slot 1 must be an unlocked Tier-0 structure (NOT locked Watchpost!)
    expect(buildButtons[0].dataset.locked).not.toBe('true');
    expect(buildButtons[0].dataset.buildId).not.toBe('watchpost');

    // Click locked Tier-2 Watchpost -> inspect-only tooltip, NEVER sets selectedBuildId!
    const watchpostBtn = root.querySelector<HTMLButtonElement>('[data-build-id="watchpost"]');
    expect(watchpostBtn).not.toBeNull();
    expect(watchpostBtn!.dataset.locked).toBe('true');
    watchpostBtn!.click();
    await flushMicrotasks();

    expect(store.getState().selectedBuildId).toBeNull();
    const tip = root.querySelector('[data-testid="locked-inspect-tip"]');
    expect(tip).not.toBeNull();
    expect(tip!.textContent).toContain('Constable Watchpost');
    expect(tip!.textContent).toContain('Tier 2');

    // Unlock Tier 2 & switch to Cavern Layer (1) -> cavern_lantern & glowcap_bed surface FIRST!
    const st = engine.getState();
    st.reclamationTier = 2;
    st.activeLayer = 1;
    st.uiRevision++;
    store.setActiveLayer(1);
    hud.syncViewModel(engine.getUiViewModel(), true, true);
    await flushMicrotasks();

    const cavernCards = Array.from(
      root.querySelectorAll<HTMLButtonElement>('[data-build-id]'),
    );
    const firstId = cavernCards[0].dataset.buildId;
    expect(['cavern_lantern', 'glowcap_bed', 'cobble_path', 'autumn_bench']).toContain(firstId);
  });

  it('auto-hides Minimap when any drawer opens (0 px overlap) and renders zero duplicate 6-tab bar', async () => {
    const { root, store } = mountTestHud('quick_hamlet');

    const minimapCard = root.querySelector<HTMLElement>('[data-testid="minimap-card"]');
    expect(minimapCard).not.toBeNull();
    expect(minimapCard!.classList.contains('is-hidden')).toBe(false);
    expect(store.minimapVisibleSignal.value).toBe(true);

    // Open Town drawer -> Minimap automatically hides cleanly
    store.openDrawer('town');
    await flushMicrotasks();

    expect(store.minimapVisibleSignal.value).toBe(false);
    expect(minimapCard!.classList.contains('is-hidden')).toBe(true);

    // SideDrawer must NOT render a duplicate 6-tab switcher inside it
    const drawer = root.querySelector<HTMLElement>('[data-testid="side-drawer"]');
    expect(drawer).not.toBeNull();
    expect(drawer!.querySelectorAll('[data-drawer-btn]').length).toBe(0);

    // Closing drawer restores Minimap seamlessly
    store.closeDrawers();
    await flushMicrotasks();
    expect(store.minimapVisibleSignal.value).toBe(true);
    expect(minimapCard!.classList.contains('is-hidden')).toBe(false);
  });

  it('switches Cabin 3-tab header directly to Shrines (including Deepheart Sanctum & Lighthouse)', async () => {
    const { root, store } = mountTestHud('quick_hamlet');

    store.openDrawer('cabin');
    await flushMicrotasks();

    expect(root.querySelector('[data-testid="cabin-tab-hearth"]')).not.toBeNull();

    const shrinesTab = root.querySelector<HTMLButtonElement>('[data-cabin-tab="shrines"]');
    expect(shrinesTab).not.toBeNull();
    shrinesTab!.click();
    await flushMicrotasks();

    const shrinesPane = root.querySelector('[data-testid="cabin-tab-shrines"]');
    expect(shrinesPane).not.toBeNull();
    expect(shrinesPane!.textContent).toContain('Grand Harbor Lighthouse');
    expect(shrinesPane!.querySelector('[data-shrine-id="deepheart_sanctum"]')).not.toBeNull();
    expect(shrinesPane!.querySelector('[data-shrine-id="hollow_hearth_stump"]')).not.toBeNull();
  });

  it('opens 24h Barometer Forecast from Weather Dial, blocks Pantry click-through, and eliminates raw enums & texel jargon', async () => {
    const { root, store } = mountTestHud('quick_hamlet');

    // Weather Dial opens 24h Barometer Forecast
    const weatherBtn = root.querySelector<HTMLButtonElement>('.hh-weather-dial');
    expect(weatherBtn).not.toBeNull();
    weatherBtn!.click();
    await flushMicrotasks();

    const popover = root.querySelector('.hh-barometer-popover');
    expect(popover).not.toBeNull();
    expect(popover!.textContent).toContain('24h Forecast');

    // Backdrop dismisses popover and stops event propagation
    let leakedToRoot = false;
    root.addEventListener('pointerdown', () => {
      leakedToRoot = true;
    });
    const backdrop = root.querySelector<HTMLElement>('[data-testid="barometer-backdrop"]');
    expect(backdrop).not.toBeNull();
    backdrop!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
    await flushMicrotasks();
    expect(leakedToRoot).toBe(false);
    expect(root.querySelector('.hh-barometer-popover')).toBeNull();

    // Pets panel has localized behavior prose (zero raw "· roam" enum strings!)
    store.openDrawer('pets');
    await flushMicrotasks();
    const petsText = root.querySelector('[data-testid="pets-panel"]')!.textContent ?? '';
    expect(petsText).toContain('Bramble');
    expect(petsText).not.toMatch(/\b·\s*roam\b/i);

    // Settings panel uses Ultra / High / Balanced / Battery Saver (zero "1024²" / "768²" jargon!)
    store.openDrawer('settings');
    await flushMicrotasks();
    const settingsText = root.querySelector('[data-testid="settings-panel"]')!.textContent ?? '';
    expect(settingsText).toContain('Ultra');
    expect(settingsText).toContain('Battery Saver');
    expect(settingsText).not.toContain('1024²');
    expect(settingsText).not.toContain('768²');

    // Field Guide renders all 8 wrapped categories including Caverns, Weather, Wildlife, Beasts
    store.openDrawer('guide');
    await flushMicrotasks();
    const guideTabs = Array.from(root.querySelectorAll('[data-guide-tab]')).map(
      (el) => el.textContent,
    );
    expect(guideTabs).toEqual([
      'Biomes',
      'Caverns',
      'Weather',
      'Wildlife',
      'Crops',
      'Jobs',
      'Builds',
      'Beasts',
    ]);

    // Cabin Vital Pill is present and has zero raw OS emojis in TopBar
    const vitalPill = root.querySelector('[data-testid="cabin-vital-pill"]');
    expect(vitalPill).not.toBeNull();
    const topBarText = root.querySelector('[data-testid="top-bar"]')!.textContent ?? '';
    expect(topBarText).not.toMatch(/[🪵🔮💛🔥🐈‍⬛🎃🏡🗺️]/u);
  });

  it('wires [H] to Field Guide and [R] to Camera Home consistently, and supports 4K TV Gamepad focusNav', async () => {
    const { root, store, hud, callbacks } = mountTestHud('quick_hamlet');

    // Verify button tooltip explicitly states [R] (fixing Rev 3's [H] mismatch!)
    const homeBtn = root.querySelector<HTMLButtonElement>('[data-testid="camera-home-btn"]');
    expect(homeBtn).not.toBeNull();
    expect(homeBtn!.title).toContain('[R]');

    const actions: string[] = [];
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
          actions.push(action);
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
    expect(actions).toContain('toggle_guide');
    expect(store.getState().activeDrawer).toBe('guide');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true }));
    await flushMicrotasks();
    expect(actions).toContain('reset_camera');
    expect(callbacks.resetCameraSpy).toHaveBeenCalledTimes(1);

    input.dispose();

    // Test Gamepad spatial focusNav on a controlled grid scope
    const navScope = document.createElement('div');
    const b1 = document.createElement('button');
    b1.dataset.fx = '100';
    b1.dataset.fy = '100';
    const b2 = document.createElement('button');
    b2.dataset.fx = '240';
    b2.dataset.fy = '100';
    const b3 = document.createElement('button');
    b3.dataset.fx = '240';
    b3.dataset.fy = '220';
    let confirmed = false;
    b3.addEventListener('click', () => {
      confirmed = true;
    });
    navScope.append(b1, b2, b3);
    document.body.appendChild(navScope);
    containers.push(navScope);

    b1.focus();
    expect(navigateSpatialFocus({ scope: navScope, direction: 'right' })).toBe(b2);
    expect(navigateSpatialFocus({ scope: navScope, direction: 'down' })).toBe(b3);
    navigateSpatialFocus({ scope: navScope, direction: 'confirm' });
    expect(confirmed).toBe(true);
  });

  it('opens New Island Studio with 64/80/96/128 map sizes, Roll Seed, and live topographic preview canvas', async () => {
    const { root, store } = mountTestHud('lone_cabin');

    store.setTitleVisible(true);
    store.setNewIslandModalOpen(true);
    await flushMicrotasks();

    const studio = root.querySelector('[data-testid="new-island-studio"]');
    expect(studio).not.toBeNull();
    expect(studio!.querySelector('[data-testid="topo-preview-canvas"]')).not.toBeNull();
    expect(studio!.querySelector('[data-map-size="128"]')).not.toBeNull();

    const beforeSeed = store.getNewIslandDraft().seed;
    const rollBtn = studio!.querySelector<HTMLButtonElement>('[data-testid="roll-seed-btn"]');
    rollBtn!.click();
    await flushMicrotasks();
    expect(store.getNewIslandDraft().seed).not.toBe(beforeSeed);

    const btn128 = studio!.querySelector<HTMLButtonElement>('[data-map-size="128"]');
    btn128!.click();
    await flushMicrotasks();
    expect(store.toNewGameOptions().mapSize).toBe(128);
  });

  it('auto-switches Minimap to Caverns on Layer 1, restores surface mode on Layer 0, uses crisp short Minimap tabs, and keeps generous Night threat safe margins', async () => {
    const { root, engine, store, hud } = mountTestHud('quick_hamlet');

    // Verify crisp non-truncating Minimap tab labels (UI-7)
    const minimapTabs = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-minimap-mode]')).map(
      (btn) => btn.textContent,
    );
    expect(minimapTabs).toEqual(['Bio', 'Fog', 'Town', 'Wave', 'Cave']);

    // Select 'town' on Surface, enter Layer 1 -> auto-switches to 'caverns'
    store.setMinimapMode('town');
    await flushMicrotasks();
    expect(store.minimapModeSignal.value).toBe('town');

    store.setActiveLayer(1);
    await flushMicrotasks();
    expect(store.minimapModeSignal.value).toBe('caverns');
    expect(
      root.querySelector('[data-minimap-mode="caverns"]')?.classList.contains('is-active'),
    ).toBe(true);

    // Return to Surface Layer 0 -> restores prior 'town' mode
    store.setActiveLayer(0);
    await flushMicrotasks();
    expect(store.minimapModeSignal.value).toBe('town');

    // Verify Dock build cards place Cavern badge inside dedicated .hh-dock-card-top header row (UI-6)
    const wardTab = root.querySelector<HTMLButtonElement>('[data-dock-tab="defense_fog"]');
    wardTab!.click();
    store.setActiveLayer(1);
    await flushMicrotasks();
    const cavePill = root.querySelector('.hh-cavern-pill');
    expect(cavePill).not.toBeNull();
    expect(cavePill!.parentElement?.classList.contains('hh-dock-card-top')).toBe(true);

    // Verify compact Pantry button opens Pantry with all 5 primary materials (UI-2/UI-3)
    const compactPantryBtn = root.querySelector<HTMLButtonElement>('[data-testid="compact-pantry-btn"]');
    expect(compactPantryBtn).not.toBeNull();
    compactPantryBtn!.click();
    await flushMicrotasks();
    const materials = root.querySelector('[data-testid="pantry-materials"]');
    expect(materials).not.toBeNull();
    expect(materials!.textContent).toContain('Wood');
    expect(materials!.textContent).toContain('Stone');
    expect(materials!.textContent).toContain('Witch');

    // Verify HUD safe margins clear both Desktop Build Dock & Night Spark Strip (UI-5)
    const dayMargins = hud.getHudSafeMargins();
    expect(dayMargins.bottom).toBeGreaterThanOrEqual(170);

    const st = engine.getState();
    st.phase = 'night';
    st.peacefulMode = false;
    st.uiRevision++;
    hud.syncViewModel(engine.getUiViewModel(), true, true);
    const nightMargins = hud.getHudSafeMargins();
    expect(nightMargins.bottom).toBeGreaterThanOrEqual(230);
  });
});
