import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '../src/content/index.ts';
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

describe('UiSignalStore & Rev 4.0 UI Architecture Contracts', () => {
  it('isolates hoveredTile from revision notifications while tracking structural changes cleanly', () => {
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

    expect(store.getRevision()).toBe(startRev + 4);
    expect(notifyCount).toBe(4);
    expect(seenRevisions).toEqual([2, 3, 4, 5]);

    const overlay = store.getOverlayState('desktop-rich', false, 'ultra');
    expect(overlay.mode).toBe('build');
    expect(overlay.activeLayer).toBe(1);
    expect(overlay.renderQuality).toBe('ultra');
    expect(overlay.hoveredTile).toEqual({ tx: 15, ty: 19 });

    // Leaving build mode clears selectedBuildId
    store.setMode('tend');
    expect(store.getState().selectedBuildId).toBeNull();

    unsub1();
    unsub2();
    store.dispose();
  });

  it('enforces drawer exclusivity, auto-hiding Minimap, blocking-drawer semantics, and 2-tap salvage', () => {
    const store = new UiSignalStore();
    expect(store.isBlockingDrawerOpen()).toBe(true);

    store.setTitleVisible(false);
    expect(store.isBlockingDrawerOpen()).toBe(false);
    expect(store.minimapVisibleSignal.value).toBe(true);

    // Opening ANY drawer auto-hides the Minimap (0 px overlap!)
    store.openDrawer('town');
    expect(store.getState().activeDrawer).toBe('town');
    expect(store.minimapVisibleSignal.value).toBe(false);
    expect(store.isBlockingDrawerOpen()).toBe(false);

    store.openDrawer('settings');
    expect(store.isBlockingDrawerOpen()).toBe(true);

    store.closeDrawers();
    expect(store.minimapVisibleSignal.value).toBe(true);

    // 2-tap salvage confirmation guard
    store.selectEntity(42, 'building');
    expect(store.requestSalvageConfirm(42, 1000)).toBe(false);
    expect(store.isSalvageArmed(42, 1000)).toBe(true);
    expect(store.getState().salvageConfirmUntilMs).toBe(1000 + DEFAULT_SALVAGE_WINDOW_MS);
    expect(store.requestSalvageConfirm(42, 2000)).toBe(true);
    expect(store.getState().salvageConfirmEntityId).toBeNull();
    store.dispose();
  });

  it('supports 64/80/96/128 map sizes, Cabin 3-tab state, registry cost chips, hearts & stars', () => {
    const store = new UiSignalStore();
    store.setCabinSubTab('shrines');
    expect(store.getState().cabinSubTab).toBe('shrines');

    store.updateNewIslandDraft({
      mapSize: 128,
      seed: '  obsidian ridge #9! ',
      difficulty: 'spooky_challenge',
      peacefulMode: true,
      startPreset: 'quick_hamlet',
    });
    const opts = store.toNewGameOptions();
    expect(opts.mapSize).toBe(128);
    expect(opts.seed).toBe('OBSIDIANRIDGE9');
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

  it('verifies Rev 4.0 layered CSS (@layer/@container/6 OLED profiles), zero replaceChildren, and DAG hygiene', async () => {
    const cssFiles = ['index.css', 'tokens.css', 'layout.css', 'components.css', 'responsive.css'];
    const cssByFile: Record<string, string> = {};
    for (const file of cssFiles) {
      const content = await readWorkspaceText(`src/ui/styles/${file}`);
      expect(content.trim().length, `CSS file ${file} must be non-empty`).toBeGreaterThan(40);
      cssByFile[file] = content;
    }

    const allCss = Object.values(cssByFile).join('\n');
    expect(allCss).toContain('@layer reset, tokens, layout, components, responsive');
    expect(allCss).toContain('@container');
    expect(allCss).toContain('--weather-tint');
    expect(allCss).toContain('tabular-nums');
    expect(allCss).toContain('1920px');
    expect(allCss).toContain('3400px');
    expect(allCss).toContain('--ui-scale: 1.6');
    expect(allCss).toContain('.is-gamepad-nav');
    expect(allCss).toContain('.is-touch-input');
    expect(allCss).toContain('100dvh');
    expect(allCss).toContain('max-height: 559px');
    expect(allCss).toContain('min-height: 44px');

    // Verify strict zero replaceChildren() and zero reverse imports into src/app/
    const entries = Object.entries(UI_SOURCES);
    expect(entries.length).toBeGreaterThanOrEqual(12);
    for (const [relPath, src] of entries) {
      expect(src, `${relPath} must not use replaceChildren()`).not.toContain('replaceChildren(');
      expect(src, `${relPath} must not import from src/app/`).not.toMatch(
        /from\s+['"][^'"]*\/app\//,
      );
    }

    const indexHtmlRaw = await readWorkspaceText('index.html');
    const swRaw = await readWorkspaceText('public/sw.js');
    expect(indexHtmlRaw).toContain('/src/app/main.ts');
    expect(indexHtmlRaw).toContain('mobile-web-app-capable');
    expect(swRaw).toContain("CACHE_PREFIX = 'hollow-hearth-v4'");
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
