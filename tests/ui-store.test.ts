import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '../src/content/index.ts';
import { DEFAULT_ACCESSIBILITY_PREFS, type UserPrefs, type ViewportMetrics } from '../src/platform/types.ts';
import { createEmptyWallet } from '../src/sim/state.ts';
import {
  buildCostChips,
  canAffordCost,
  DEFAULT_SALVAGE_WINDOW_MS,
  formatBondTierBadge,
  getBondTierForAffinity,
  getDuskBellUiState,
  getPetStars,
  getVillagerHearts,
  sanitizeSeedInput,
  UiSignalStore,
  UiStore,
} from '../src/ui/store.ts';

const UI_SOURCES = import.meta.glob<string>('../src/ui/**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
});

async function readWorkspaceText(relPath: string): Promise<string> {
  const fsId = 'node:fs';
  const pathId = 'node:path';
  const urlId = 'node:url';
  const fs = (await import(/* @vite-ignore */ fsId)) as {
    readFileSync(p: string, enc: string): string;
  };
  const path = (await import(/* @vite-ignore */ pathId)) as {
    dirname(p: string): string;
    resolve(...parts: string[]): string;
  };
  const url = (await import(/* @vite-ignore */ urlId)) as {
    fileURLToPath(u: string): string;
  };
  const rootDir = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..');
  return fs.readFileSync(path.resolve(rootDir, relPath), 'utf8');
}

function makeMetrics(inlineSize: number, blockSize: number, pointerCoarse = false): ViewportMetrics {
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

function makePrefs(uiScalePct = 100): UserPrefs {
  return {
    performanceMode: 'auto',
    a11y: { ...DEFAULT_ACCESSIBILITY_PREFS, uiScalePct },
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

describe('UiSignalStore & Rev 5.0 Zero-Tier Fluid Adaptive UI Contracts', () => {
  it('isolates hoveredTile from revision notifications while tracking structural & Rev 5 terraform/offering changes cleanly', () => {
    const store = new UiSignalStore();
    expect(UiStore).toBe(UiSignalStore);

    const seenRevisions: number[] = [];
    let notifyCount = 0;

    const unsub1 = store.subscribe(() => {
      notifyCount++;
    });
    const unsub2 = store.subscribeRevision((_st, rev) => {
      seenRevisions.push(rev);
    });

    const startRev = store.getRevision();
    expect(startRev).toBe(1);

    // No-op writes & isolated hover updates do NOT bump structural revision or notify
    store.setMode('tend');
    store.selectSeed('cinder_pumpkin');
    store.setHoveredTile({ tx: 14, ty: 18 });
    store.setHoveredTile({ tx: 15, ty: 19 });
    expect(store.getRevision()).toBe(startRev);
    expect(notifyCount).toBe(0);
    expect(store.getState().hoveredTile).toEqual({ tx: 15, ty: 19 });

    // Real structural transitions bump revision monotonically
    store.setMode('build');
    store.setBuildCategory('defense_fog');
    store.selectBuild('hearth_beacon');
    store.setActiveLayer(1);
    store.selectTerraformTool('sculpt_water');
    store.selectGroveKind('pine_tree');
    store.setReticleTile({ tx: 22, ty: 24 }, true);

    expect(store.getRevision()).toBe(startRev + 7);
    expect(notifyCount).toBe(7);
    expect(seenRevisions).toEqual([2, 3, 4, 5, 6, 7, 8]);

    const overlay = store.getOverlayState('desktop-rich', false, 'ultra');
    expect(overlay.mode).toBe('terraform');
    expect(overlay.selectedTerraformTool).toBe('sculpt_water');
    expect(overlay.selectedGroveKind).toBe('pine_tree');
    expect(overlay.reticleTile).toEqual({ tx: 22, ty: 24 });
    expect(overlay.activeLayer).toBe(1);
    expect(overlay.hoveredTile).toEqual({ tx: 15, ty: 19 });

    // Leaving terraform mode clears selectedTerraformTool
    store.setMode('tend');
    expect(store.getState().selectedBuildId).toBeNull();
    expect(store.getState().selectedTerraformTool).toBeNull();

    unsub1();
    unsub2();
    store.dispose();
  });

  it('enforces mutual Drawer/Popover exclusion (MORPH-2), non-destructive Minimap restore (MORPH-5), and 2-tap salvage', () => {
    const store = new UiSignalStore();
    expect(store.isBlockingDrawerOpen()).toBe(true);

    store.setTitleVisible(false);
    store.setViewportAndPrefs(makeMetrics(1440, 900), makePrefs(100));
    expect(store.isBlockingDrawerOpen()).toBe(false);
    expect(store.minimapVisibleSignal.value).toBe(true);

    // Opening Barometer -> then opening Town Drawer closes Barometer cleanly (MORPH-2)
    store.setBarometerOpen(true);
    expect(store.barometerOpenSignal.value).toBe(true);
    store.openDrawer('town');
    expect(store.barometerOpenSignal.value).toBe(false);
    expect(store.pantryOpenSignal.value).toBe(false);
    expect(store.getState().activeDrawer).toBe('town');
    expect(store.minimapVisibleSignal.value).toBe(false);

    // Opening Pantry while Town Drawer is open closes Town Drawer cleanly (MORPH-2)
    store.setPantryOpen(true);
    expect(store.pantryOpenSignal.value).toBe(true);
    expect(store.getState().activeDrawer).toBe('none');
    store.setPantryOpen(false);

    // MORPH-5: Desktop (1440x900) -> Mobile (412x915) -> Desktop (1440x900) ALWAYS restores Minimap!
    expect(store.userMinimapPrefSignal.value).toBe(true);
    expect(store.minimapVisibleSignal.value).toBe(true);
    store.setViewportAndPrefs(makeMetrics(412, 915, true), makePrefs(100));
    expect(store.minimapFitsViewportSignal.value).toBe(false);
    expect(store.minimapVisibleSignal.value).toBe(false);
    expect(store.userMinimapPrefSignal.value).toBe(true); // NEVER wiped!

    store.setViewportAndPrefs(makeMetrics(1440, 900, false), makePrefs(100));
    expect(store.minimapFitsViewportSignal.value).toBe(true);
    expect(store.minimapVisibleSignal.value).toBe(true); // Automatically restored!

    // Blocking drawer semantics & 2-tap salvage guard
    store.openDrawer('settings');
    expect(store.isBlockingDrawerOpen()).toBe(true);
    store.closeDrawers();
    expect(store.minimapVisibleSignal.value).toBe(true);

    store.selectEntity(42, 'building');
    expect(store.requestSalvageConfirm(42, 1000)).toBe(false);
    expect(store.isSalvageArmed(42, 1000)).toBe(true);
    expect(store.getState().salvageConfirmUntilMs).toBe(1000 + DEFAULT_SALVAGE_WINDOW_MS);
    expect(store.requestSalvageConfirm(42, 2000)).toBe(true);
    expect(store.getState().salvageConfirmEntityId).toBeNull();
    store.dispose();
  });

  it('tracks Sound Captions cleanly with dedup & 3-pill stack cap even when muted', () => {
    const store = new UiSignalStore();
    store.pushSoundCaption(
      {
        id: 1,
        category: 'weather',
        text: 'Thunder rumble',
        bearing: 'left',
        importance: 'notable',
        timestampMs: 1000,
      },
      'NW',
    );
    // Duplicate within dedup window is suppressed
    store.pushSoundCaption(
      {
        id: 2,
        category: 'weather',
        text: 'Thunder rumble',
        bearing: 'left',
        importance: 'notable',
        timestampMs: 1200,
      },
      'NW',
    );
    expect(store.soundCaptionsSignal.value).toHaveLength(1);
    expect(store.soundCaptionsSignal.value[0].compassDir).toBe('NW');

    // Push 3 more distinct captions -> active stack stays strictly capped at 3
    for (let i = 3; i <= 5; i++) {
      store.pushSoundCaption({
        id: i,
        category: 'town',
        text: `Chime cue ${i}`,
        bearing: 'right',
        importance: 'notable',
        timestampMs: 2000 + i * 100,
      });
    }
    expect(store.soundCaptionsSignal.value).toHaveLength(3);
    expect(store.captionHistorySignal.value.length).toBeGreaterThanOrEqual(4);
    store.dispose();
  });

  it('supports 64/80/96/128 map sizes, creativeFreeBuild draft, Cabin 3-tab state, cost chips, hearts & stars', () => {
    const store = new UiSignalStore();
    store.setCabinSubTab('shrines');
    expect(store.getState().cabinSubTab).toBe('shrines');

    store.updateNewIslandDraft({
      mapSize: 128,
      seed: '  obsidian ridge #9! ',
      difficulty: 'spooky_challenge',
      peacefulMode: true,
      startPreset: 'quick_hamlet',
      creativeFreeBuild: true,
    });
    const opts = store.toNewGameOptions();
    expect(opts.mapSize).toBe(128);
    expect(opts.seed).toBe('OBSIDIANRIDGE9');
    expect(opts.sandboxRules?.creativeFreeBuild).toBe(true);
    expect(opts.sandboxRules?.frontierMode).toBe('cozy_peaceful');
    expect(sanitizeSeedInput('   ')).toBe('AUTUMN-ISLE-404');

    const wallet = createEmptyWallet();
    wallet.timber = 10;
    wallet.stone = 2;
    wallet.embers = 20;
    const beacon = DEFAULT_CONTENT.buildings.get('hearth_beacon');
    expect(canAffordCost(wallet, beacon.cost)).toBe(false);
    const chips = buildCostChips(beacon.cost, wallet, DEFAULT_CONTENT);
    expect(chips.find((c) => c.resourceId === 'stone')?.enough).toBe(false);

    expect(getVillagerHearts(320)).toBe(3);
    expect(getPetStars(100)).toBe(1);
    expect(getPetStars(500)).toBe(5);
    expect(getBondTierForAffinity(90)).toBe('hearthmate');
    expect(formatBondTierBadge('good_friend').label).toBe('Good Friend');
    store.dispose();
  });

  it('verifies Rev 5.0 Zero-Tier Fluid + Foldable CSS, self-hosted fonts, workbox PWA, zero replaceChildren & DAG hygiene', async () => {
    const cssFiles = ['index.css', 'tokens.css', 'layout.css', 'components.css', 'responsive.css'];
    const cssByFile: Record<string, string> = {};
    for (const file of cssFiles) {
      const content = await readWorkspaceText(`src/ui/styles/${file}`);
      expect(content.trim().length, `CSS file ${file} must be non-empty`).toBeGreaterThan(40);
      cssByFile[file] = content;
    }

    const allCss = Object.values(cssByFile).join('\n');
    expect(allCss).toContain('@layer reset, tokens, layout, components, responsive');
    expect(allCss).toContain('container: shell / size');
    expect(allCss).toContain('container: topbar / inline-size');
    expect(allCss).toContain('100dvw');
    expect(allCss).toContain('100dvh');
    expect(allCss).toContain('env(safe-area-inset-top');
    expect(allCss).toContain('--user-ui-scale');
    expect(allCss).toContain('--bar-height');
    expect(allCss).toContain('--dock-height');
    expect(allCss).toContain('horizontal-viewport-segments: 2');
    expect(allCss).toContain('vertical-viewport-segments: 2');
    expect(allCss).toContain("data-font='hyperlegible'");
    expect(allCss).toContain("data-cvd='okabe-ito'");
    expect(allCss).toContain("data-contrast='high'");
    expect(allCss).toContain('--min-hit-target: 44px');
    expect(allCss).toContain('tabular-nums');

    // Hardcoded 6-tier CSS classes & broken negative left-shift hack must be COMPLETELY GONE!
    expect(allCss).not.toContain('.tier-mobile-portrait');
    expect(allCss).not.toContain('.tier-mobile-compact-landscape');
    expect(allCss).not.toContain('.tier-desktop-standard');
    expect(allCss).not.toContain('.tier-ultrawide-32-9');
    expect(allCss).not.toContain('.tier-tv-4k-10ft');
    expect(allCss).not.toContain('calc(50% - min(180px, 16vw))');

    // Verify self-hosted offline fonts in main.ts and workbox-window in pwa.ts
    const mainTs = await readWorkspaceText('src/app/main.ts');
    expect(mainTs).toContain("@fontsource/fraunces/600.css");
    expect(mainTs).toContain("@fontsource/fraunces/700.css");
    expect(mainTs).toContain("@fontsource-variable/plus-jakarta-sans");
    expect(mainTs).toContain("@fontsource-variable/atkinson-hyperlegible-next");

    const pwaTs = await readWorkspaceText('src/app/pwa.ts');
    expect(pwaTs).toContain('workbox-window');
    expect(pwaTs).toContain('import.meta.env.BASE_URL');
    expect(pwaTs).toContain('messageSkipWaiting');

    const ctrlTs = await readWorkspaceText('src/app/GameController.ts');
    expect(ctrlTs).toContain("cmd.type === 'DISMISS_DAWN_SUMMARY'");
    expect(ctrlTs).toContain('flushSaveNow()');
    expect(ctrlTs).toContain('getViewportMetrics');
    expect(ctrlTs).toContain('getGovernorTelemetry');
    expect(ctrlTs).toContain('setSandboxRules');
    expect(ctrlTs).toContain('triggerEvent');
    expect(ctrlTs).toContain('igniteTestFire');
    expect(ctrlTs).toContain('setUiScalePct');
    expect(ctrlTs).toContain('setA11yPrefs');
    expect(ctrlTs).toContain('getCaptions');
    expect(ctrlTs).toContain('getSnapshotSummary');

    // Verify strict zero replaceChildren() and zero reverse imports into src/app/
    const entries = Object.entries(UI_SOURCES);
    expect(entries.length).toBeGreaterThanOrEqual(16);
    for (const [relPath, src] of entries) {
      expect(src, `${relPath} must not use replaceChildren()`).not.toContain('replaceChildren(');
      expect(src, `${relPath} must not import from src/app/`).not.toMatch(
        /from\s+['"][^'"]*\/app\//,
      );
    }

    const indexHtmlRaw = await readWorkspaceText('index.html');
    expect(indexHtmlRaw).toContain('/src/app/main.ts');
    expect(indexHtmlRaw).toContain('viewport-fit=cover');
  });

  it('computes clean Dusk Bell states across Day, Dusk, Night, Standard, and Peaceful modes', () => {
    const ob = {
      active: false,
      dismissed: true,
      step: 'complete' as const,
      flags: {
        harvested: true,
        pettedBramble: true,
        placedBeacon: true,
        builtDefense: true,
        survivedNight: true,
        rescuedVillager: true,
      },
    };

    expect(
      getDuskBellUiState({ phase: 'day', peacefulMode: false, clockHour: 10, onboarding: ob }),
    ).toMatchObject({ enabled: true, label: 'Dusk', pulsing: false });
    expect(
      getDuskBellUiState({ phase: 'day', peacefulMode: true, clockHour: 10, onboarding: ob }),
    ).toMatchObject({ enabled: true, label: 'End Day' });
    expect(
      getDuskBellUiState({ phase: 'dusk', peacefulMode: false, clockHour: 18, onboarding: ob }),
    ).toMatchObject({ enabled: true, label: 'Night Now', pulsing: true });
    expect(
      getDuskBellUiState({ phase: 'dusk', peacefulMode: true, clockHour: 18, onboarding: ob }),
    ).toMatchObject({ enabled: true, label: 'Dawn' });
    expect(
      getDuskBellUiState({ phase: 'night', peacefulMode: false, clockHour: 22, onboarding: ob }),
    ).toMatchObject({ enabled: false });
  });
});
