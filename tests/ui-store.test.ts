import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '../src/content/index.ts';
import { createEmptyWallet } from '../src/sim/state.ts';
import {
  buildCostChips,
  canAffordCost,
  DEFAULT_SALVAGE_WINDOW_MS,
  formatBondTierBadge,
  formatHeartsBar,
  formatStarsBar,
  getBondTierForAffinity,
  getPetStars,
  getVillagerHearts,
  sanitizeSeedInput,
  UiStore,
} from '../src/ui/store.ts';
import { getDuskBellUiState } from '../src/ui/topBar.ts';

const UI_TS_SOURCES = import.meta.glob<string>('../src/ui/*.ts', {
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

describe('UiStore & Rev 3.0 UI Contracts', () => {
  it('tracks dirty-revision subscriptions and skips redundant notifications on no-op writes', () => {
    const store = new UiStore();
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

    // No-op writes should not bump revision or notify
    store.setMode('tend');
    store.selectSeed('cinder_pumpkin');
    store.setHoveredTile(null);
    expect(store.getRevision()).toBe(startRev);
    expect(notifyCount).toBe(0);

    // Real transitions bump revision monotonically
    store.setMode('build');
    store.setBuildCategory('defense_fog');
    store.selectBuild('hearth_beacon');
    store.setHoveredTile({ tx: 14, ty: 18 });
    store.setHoveredTile({ tx: 14, ty: 18 }); // duplicate tile is a no-op!

    expect(store.getRevision()).toBe(startRev + 4);
    expect(notifyCount).toBe(4);
    expect(seenRevisions).toEqual([2, 3, 4, 5]);

    const overlay = store.getOverlayState('desktop-rich', false);
    expect(overlay.mode).toBe('build');
    expect(overlay.selectedBuildId).toBe('hearth_beacon');
    expect(overlay.hoveredTile).toEqual({ tx: 14, ty: 18 });

    // Leaving build mode clears selectedBuildId
    store.setMode('tend');
    expect(store.getState().selectedBuildId).toBeNull();

    unsub1();
    unsub2();
    store.setPhotoMode(true);
    expect(notifyCount).toBe(5);
  });

  it('enforces drawer exclusivity, blocking-drawer semantics, and photo/modal mutual exclusion', () => {
    const store = new UiStore();
    // Title is visible by default -> blocking
    expect(store.isBlockingDrawerOpen()).toBe(true);

    store.setTitleVisible(false);
    expect(store.isBlockingDrawerOpen()).toBe(false);

    // Non-blocking desktop drawers
    store.openDrawer('town');
    expect(store.getState().activeDrawer).toBe('town');
    expect(store.isBlockingDrawerOpen()).toBe(false);

    store.openDrawer('pets');
    expect(store.getState().activeDrawer).toBe('pets');

    // Toggle same drawer closes it
    store.toggleDrawer('pets');
    expect(store.getState().activeDrawer).toBe('none');

    // Blocking drawers (settings / guide)
    store.openDrawer('settings');
    expect(store.isBlockingDrawerOpen()).toBe(true);

    // Enabling photo mode closes active drawers
    store.setPhotoMode(true);
    expect(store.getState().photoMode).toBe(true);
    expect(store.getState().activeDrawer).toBe('none');

    // Opening a drawer turns off photo mode
    store.openDrawer('cabin');
    expect(store.getState().photoMode).toBe(false);
    expect(store.getState().activeDrawer).toBe('cabin');

    // Opening New Island modal closes drawers & blocks input
    store.setNewIslandModalOpen(true);
    expect(store.getState().activeDrawer).toBe('none');
    expect(store.isBlockingDrawerOpen()).toBe(true);

    store.setNewIslandModalOpen(false);
    expect(store.isBlockingDrawerOpen()).toBe(false);
  });

  it('enforces 2-tap salvage confirmation guard with expiry and entity-switch reset', () => {
    const store = new UiStore({ showTitle: false, activeDrawer: 'inspector' });
    store.selectEntity(42, 'building');

    // Tap 1 arms confirmation without executing
    expect(store.requestSalvageConfirm(42, 1000)).toBe(false);
    expect(store.isSalvageArmed(42, 1000)).toBe(true);
    expect(store.getState().salvageConfirmUntilMs).toBe(1000 + DEFAULT_SALVAGE_WINDOW_MS);

    // Tap 2 within window confirms & clears state
    expect(store.requestSalvageConfirm(42, 2500)).toBe(true);
    expect(store.getState().salvageConfirmEntityId).toBeNull();

    // Expired confirmation re-arms instead of confirming
    expect(store.requestSalvageConfirm(42, 5000)).toBe(false);
    expect(store.requestSalvageConfirm(42, 5000 + DEFAULT_SALVAGE_WINDOW_MS + 10)).toBe(false);

    // Switching entity clears salvage arming
    store.selectEntity(99, 'building');
    expect(store.getState().salvageConfirmEntityId).toBeNull();

    // Closing drawer clears salvage arming
    expect(store.requestSalvageConfirm(99, 10000)).toBe(false);
    store.closeDrawers();
    expect(store.getState().salvageConfirmEntityId).toBeNull();
  });

  it('manages build category tabs, minimap modes, town sub-tabs, and New Island Setup config', () => {
    const store = new UiStore();

    store.setBuildCategory('workplaces');
    expect(store.getState().buildCategory).toBe('workplaces');
    store.selectBuild('lumber_mill');
    expect(store.getState().mode).toBe('build');
    expect(store.getState().selectedBuildId).toBe('lumber_mill');

    // Switching category resets selectedBuildId cleanly
    store.setBuildCategory('decor');
    expect(store.getState().selectedBuildId).toBeNull();

    // Minimap & Town sub-tab state
    store.setMinimapMode('biomes');
    expect(store.getState().minimapMode).toBe('biomes');
    store.toggleMinimap();
    expect(store.getState().minimapOpen).toBe(false);
    store.setTownSubTab('constellation');
    expect(store.getState().townSubTab).toBe('constellation');

    // New Island Setup draft (64/80/96, seed, difficulty, peaceful, Quick Hamlet)
    expect(store.getNewIslandDraft().mapSize).toBe(80);
    store.updateNewIslandDraft({
      mapSize: 96,
      seed: '  spooky cove #7! ',
      difficulty: 'spooky_challenge',
      peacefulMode: true,
      startPreset: 'quick_hamlet',
    });

    const opts = store.toNewGameOptions();
    expect(opts.mapSize).toBe(96);
    expect(opts.seed).toBe('SPOOKYCOVE7');
    expect(opts.difficulty).toBe('spooky_challenge');
    expect(opts.peacefulMode).toBe(true);
    expect(opts.startPreset).toBe('quick_hamlet');

    const rolled = store.randomizeNewIslandSeed(98765);
    expect(rolled).toMatch(/^[A-Z]+-[A-Z]+-\d{3}$/);
    expect(sanitizeSeedInput('   ')).toBe('AUTUMN-ISLE-300');
  });

  it('computes registry-driven cost chips, hearts, stars, and bond tiers from DEFAULT_CONTENT', () => {
    const wallet = createEmptyWallet();
    wallet.timber = 10;
    wallet.stone = 2;
    wallet.embers = 20;

    const beacon = DEFAULT_CONTENT.buildings.get('hearth_beacon');
    expect(canAffordCost(wallet, beacon.cost)).toBe(false); // needs 6 stone

    const chips = buildCostChips(beacon.cost, wallet, DEFAULT_CONTENT);
    expect(chips.length).toBe(3);
    const stoneChip = chips.find((c) => c.resourceId === 'stone');
    expect(stoneChip?.enough).toBe(false);
    expect(stoneChip?.icon).toBe(DEFAULT_CONTENT.resources.get('stone').icon);

    wallet.stone = 10;
    expect(canAffordCost(wallet, beacon.cost)).toBe(true);

    expect(getVillagerHearts(320)).toBe(3);
    expect(formatHeartsBar(3)).toBe('♥♥♥♡♡');
    expect(getPetStars(100)).toBe(1);
    expect(getPetStars(250)).toBe(2);
    expect(getPetStars(500)).toBe(5);
    expect(formatStarsBar(4)).toBe('★★★★☆');
    expect(getBondTierForAffinity(90)).toBe('hearthmate');
    expect(formatBondTierBadge('good_friend').label).toBe('Good Friend');
  });

  it('verifies modular CSS import integrity, all 5 Multi-OLED responsive profiles, and PWA Rev 3.0 entrypoints', async () => {
    const cssFiles = [
      'index.css',
      'tokens.css',
      'layout.css',
      'hud.css',
      'drawers.css',
      'overlays.css',
      'responsive.css',
    ];

    const cssByFile: Record<string, string> = {};
    for (const file of cssFiles) {
      const content = await readWorkspaceText(`src/ui/styles/${file}`);
      expect(content.trim().length, `CSS file ${file} must be non-empty`).toBeGreaterThan(40);
      cssByFile[file] = content;
    }

    // Verify strict cascade import manifest in index.css
    const manifest = cssByFile['index.css'];
    const importedNames = Array.from(manifest.matchAll(/@import\s+['"]\.\/([^'"]+)['"];/g)).map(
      (m) => m[1],
    );
    expect(importedNames).toEqual([
      'tokens.css',
      'layout.css',
      'hud.css',
      'drawers.css',
      'overlays.css',
      'responsive.css',
    ]);

    // Verify all 5 Multi-OLED device profile rules are present across CSS modules
    const allCss = Object.values(cssByFile).join('\n');
    expect(allCss).toContain('1920px'); // 32:9 centered safe zone
    expect(allCss).toContain('3400px'); // 4K TV overscan safe framing
    expect(allCss).toContain('--ui-scale: 1.6'); // 4K TV 160% auto scale
    expect(allCss).toContain('.is-gamepad-nav'); // 4K TV Gamepad spatial focus rings
    expect(allCss).toContain('.is-touch-input'); // Hybrid touchscreen laptop profile
    expect(allCss).toContain('100dvh'); // Mobile OLED portrait dynamic viewport
    expect(allCss).toContain('max-height: 559px'); // Compact phone landscape profile
    expect(allCss).toContain('env(safe-area-inset-top'); // 4-side safe-area insets

    // Verify index.html, public/sw.js & manifest.webmanifest Rev 3.0 updates
    const indexHtmlRaw = await readWorkspaceText('index.html');
    const swRaw = await readWorkspaceText('public/sw.js');
    const manifestRaw = await readWorkspaceText('public/manifest.webmanifest');
    expect(indexHtmlRaw).toContain('/src/app/main.ts');
    expect(swRaw).toContain("CACHE_NAME = 'hollow-hearth-v3'");
    expect(manifestRaw).toContain('Halloween island');

    // Verify HudShell imports ./styles/index.css and zero reverse imports into src/app/
    const hudShellSrc = UI_TS_SOURCES['../src/ui/hudShell.ts'];
    expect(hudShellSrc).toContain("import './styles/index.css'");
    const uiEntries = Object.entries(UI_TS_SOURCES);
    expect(uiEntries.length).toBe(14);
    for (const [path, src] of uiEntries) {
      expect(src, `${path} must not import from src/app/`).not.toMatch(/from\s+['"][^'"]*\/app\//);
    }

    // Regression assertions for #39 review fixes:
    // 1. Seed typing preserves input focus (mKey excludes draft.seed)
    const titleSrc = UI_TS_SOURCES['../src/ui/titleOverlay.ts'];
    expect(titleSrc).toContain('this.seedInputEl = seedInput');
    expect(titleSrc).not.toContain('`${draft.seed}|');

    // 2. Settings audio sliders & save textarea update in-place without mid-drag DOM teardown
    const settingsSrc = UI_TS_SOURCES['../src/ui/settingsPanel.ts'];
    expect(settingsSrc).toContain('syncAudioWidgets()');
    expect(settingsSrc).toContain('hasActiveProtectedInput()');

    // 3. Mobile portrait non-overlapping top/bottom HUD stacking & desktop open-drawer clearance
    expect(cssByFile['responsive.css']).toContain('padding-top: 58px');
    expect(cssByFile['responsive.css']).toContain('.hh-shell.has-open-drawer .hh-bottom-area');
    expect(cssByFile['responsive.css']).toContain('max(calc(56px + var(--safe-top)), 58px)');
    expect(cssByFile['responsive.css']).toContain('max(calc(178px + var(--safe-bottom)), 182px)');

    // 4. Photo Mode Gamepad focus directs to Exit Photo Mode cleanly
    expect(hudShellSrc).toContain('this.isPhotoModeActive()');
    expect(hudShellSrc).toContain('this.photoExitBtn.focus()');
  });

  it('enables Dusk Bell in Day and Dusk across both Standard and Peaceful modes (#39 regression)', () => {
    const baseOnboarding = {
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

    const dayStd = getDuskBellUiState({
      phase: 'day',
      peacefulMode: false,
      clockHour: 10,
      onboarding: baseOnboarding,
    });
    expect(dayStd.enabled).toBe(true);
    expect(dayStd.label).toContain('Dusk');
    expect(dayStd.pulsing).toBe(false);

    const dayPeaceful = getDuskBellUiState({
      phase: 'day',
      peacefulMode: true,
      clockHour: 10,
      onboarding: baseOnboarding,
    });
    expect(dayPeaceful.enabled).toBe(true);
    expect(dayPeaceful.label).toContain('End Day');

    const duskStd = getDuskBellUiState({
      phase: 'dusk',
      peacefulMode: false,
      clockHour: 18,
      onboarding: baseOnboarding,
    });
    expect(duskStd.enabled).toBe(true);
    expect(duskStd.label).toContain('Night Now');
    expect(duskStd.pulsing).toBe(true);

    const duskPeaceful = getDuskBellUiState({
      phase: 'dusk',
      peacefulMode: true,
      clockHour: 18,
      onboarding: baseOnboarding,
    });
    expect(duskPeaceful.enabled).toBe(true);
    expect(duskPeaceful.label).toContain('Dawn');

    const night = getDuskBellUiState({
      phase: 'night',
      peacefulMode: false,
      clockHour: 22,
      onboarding: baseOnboarding,
    });
    expect(night.enabled).toBe(false);
  });
});
