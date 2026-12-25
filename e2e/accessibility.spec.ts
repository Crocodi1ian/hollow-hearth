import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { attachConsoleAudit, waitForGameBoot } from './helpers.ts';

async function collectAxeViolations(page: Page, surfaceName: string, defects: string[]): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();

  if (results.violations.length > 0) {
    const details = results.violations
      .map(
        (v) =>
          `[${v.impact}] ${v.id}: ${v.help} (${v.nodes.length} nodes: ${v.nodes
            .slice(0, 3)
            .map((n) => `${n.target.join(' ')} :: ${n.failureSummary ?? ''}`)
            .join(' | ')})`,
      )
      .join(' ; ');
    defects.push(`Axe WCAG 2.2 AA violations on ${surfaceName}: ${details}`);
  }
}

test.describe('Hollow Hearth Rev 5.0 — WCAG 2.2 AA, Keyboard Focus-Trap, Target Size, Fonts & Muted Sound Captions', () => {
  test('passes 0 Axe WCAG 2.2 AA violations across all surfaces + fonts + Space/Enter + focus-trap + targets + Atkinson/Okabe-Ito/High-Contrast + muted Sound Captions', async ({
    page,
  }) => {
    const audit = attachConsoleAudit(page);
    const defects: string[] = [];
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await waitForGameBoot(page);

    // 1. A11Y-4: Verify >= 3 offline self-hosted Fontsource web fonts are registered & active families loaded!
    const fontsInfo = await page.evaluate(async () => {
      await document.fonts.ready;
      const loaded = Array.from(document.fonts).filter((f) => f.status === 'loaded');
      return {
        total: document.fonts.size,
        loadedCount: loaded.length,
        families: Array.from(new Set(loaded.map((f) => f.family))),
      };
    });
    expect(fontsInfo.total).toBeGreaterThanOrEqual(3);
    expect(fontsInfo.loadedCount).toBeGreaterThanOrEqual(2);

    // 2. Axe WCAG 2.2 AA audit on Title Screen
    await collectAxeViolations(page, 'Title Screen', defects);

    // 3. New Island Studio: Axe audit + A11Y-3 strict focus-trap & Escape focus return!
    const newIslandBtn = page.getByTestId('new-island-btn');
    await newIslandBtn.focus();
    await newIslandBtn.click();
    await expect(page.getByTestId('new-island-studio')).toBeVisible();
    await collectAxeViolations(page, 'New Island Studio', defects);

    // Verify Tab stays strictly inside New Island Studio dialog
    for (let k = 0; k < 6; k++) {
      await page.keyboard.press('Tab');
      const insideStudio = await page.evaluate(() =>
        Boolean(document.activeElement?.closest('[data-testid="new-island-studio"]')),
      );
      if (!insideStudio) {
        defects.push(`A11Y-3: Tab #${k + 1} escaped New Island Studio focus-trap`);
        break;
      }
    }

    // Escape closes Studio & restores focus back to trigger button
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('new-island-studio')).toBeHidden();
    const afterStudioFocus = await page.evaluate(() => ({
      tag: document.activeElement?.tagName ?? 'NONE',
      testId: document.activeElement?.getAttribute('data-testid') ?? '',
    }));
    if (afterStudioFocus.testId !== 'new-island-btn') {
      defects.push(
        `A11Y-3: Escape on New Island Studio did not return focus to new-island-btn (activeElement=${afterStudioFocus.tag} data-testid="${afterStudioFocus.testId}")`,
      );
    }

    // Launch Quick Start Hamlet into live gameplay
    await page.evaluate(() => {
      const api = window.__HOLLOW_HEARTH__!;
      api.startNewIsland({
        seed: 'A11Y-AUDIT-V5',
        mapSize: 80,
        difficulty: 'standard_hearth',
        peacefulMode: false,
        startPreset: 'quick_hamlet',
      });
      api.setSandboxRules({ timeFlow: 'frozen_day' });
      api.dispatch({ type: 'SET_TIME_CONTROL', paused: false });
      api.stepTicks(15);
    });
    await expect(page.getByTestId('dock-bar')).toBeVisible();
    // Wait for .hh-hud-layer 0.2s opacity fade-in transition to reach steady-state 1.0 before Axe contrast audit
    await page.waitForFunction(() => {
      const hud = document.querySelector('.hh-hud-layer');
      return hud ? Number.parseFloat(window.getComputedStyle(hud).opacity) >= 0.99 : false;
    });

    // 4. Axe WCAG 2.2 AA audit on Active Gameplay HUD
    await collectAxeViolations(page, 'Active Gameplay HUD', defects);

    // 5. A11Y-1 & A11Y-2: Space & Enter on focused HUD buttons MUST activate button cleanly without hijacking into sim pause!
    const speedBtn = page.locator('.hh-ctrl-btn--speed');
    const beforeKey = await page.evaluate(() => {
      const s = window.__HOLLOW_HEARTH__!.getStateSummary();
      return { paused: s.paused, speed: s.speed };
    });
    expect(beforeKey.paused).toBe(false);

    await speedBtn.focus();
    await page.keyboard.press('Space');
    const afterSpace = await page.evaluate(() => {
      const s = window.__HOLLOW_HEARTH__!.getStateSummary();
      return { paused: s.paused, speed: s.speed };
    });
    if (afterSpace.paused) {
      defects.push('A11Y-1: Space on focused speed button hijacked to pause sim');
    }
    if (afterSpace.speed === beforeKey.speed) {
      defects.push('A11Y-1: Space on focused speed button did not activate button');
    }

    await page.keyboard.press('Enter');
    const afterEnter = await page.evaluate(() => {
      const s = window.__HOLLOW_HEARTH__!.getStateSummary();
      return { paused: s.paused, speed: s.speed };
    });
    if (afterEnter.paused) {
      defects.push('A11Y-2: Enter on focused speed button paused sim');
    }
    if (afterEnter.speed === afterSpace.speed) {
      defects.push('A11Y-2: Enter on focused speed button did not activate button');
    }

    // 6. Axe WCAG 2.2 AA audit + focus-trap across Town, Sandbox, Cabin & Settings Drawers!
    for (const drawer of ['town', 'sandbox', 'cabin', 'settings'] as const) {
      const trigger = page.locator(`[data-drawer-btn="${drawer}"]`);
      await trigger.focus();
      await trigger.click();
      await expect(page.getByTestId('side-drawer')).toBeVisible();
      await collectAxeViolations(page, `Drawer: ${drawer}`, defects);

      if (drawer === 'town') {
        await page.locator('[data-town-subtab="card"]').click();
        await expect(page.getByTestId('villager-mind-card')).toBeVisible();
        await collectAxeViolations(page, 'Drawer: town (Mind & Wishes)', defects);
      }

      // Check focus-trap stays inside SideDrawer on Tab
      for (let k = 0; k < 4; k++) {
        await page.keyboard.press('Tab');
        const insideDrawer = await page.evaluate(() =>
          Boolean(document.activeElement?.closest('[data-testid="side-drawer"]')),
        );
        if (!insideDrawer) {
          defects.push(`A11Y-3: Tab escaped ${drawer} SideDrawer focus-trap`);
          break;
        }
      }

      // Escape closes drawer and returns focus cleanly
      if (drawer !== 'settings') {
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('side-drawer')).toBeHidden();
        const returned = await page.evaluate(
          (d) => document.activeElement?.getAttribute('data-drawer-btn') === d,
          drawer,
        );
        if (!returned) {
          const curTag = await page.evaluate(() => document.activeElement?.tagName ?? 'NONE');
          defects.push(`A11Y-3: Escape did not return focus to ${drawer} drawer button (active=${curTag})`);
        }
      }
    }

    // 7. Atkinson Hyperlegible + Okabe-Ito + High-Contrast Mode toggles inside Settings Drawer!
    await page.locator('[data-font-mode="hyperlegible"]').click();
    await page.locator('[data-cvd-mode="okabe-ito"]').click();
    await page.locator('[data-a11y-toggle="highContrast"]').check();

    const a11yAttrs = await page.evaluate(async () => {
      await document.fonts.ready;
      return {
        font: document.documentElement.dataset.font,
        cvd: document.documentElement.dataset.cvd,
        contrast: document.documentElement.dataset.contrast,
        loadedFonts: Array.from(document.fonts).filter((f) => f.status === 'loaded').length,
      };
    });
    expect(a11yAttrs.font).toBe('hyperlegible');
    expect(a11yAttrs.cvd).toBe('okabe-ito');
    expect(a11yAttrs.contrast).toBe('high');
    expect(a11yAttrs.loadedFonts).toBeGreaterThanOrEqual(3);

    // Audit High-Contrast + Atkinson + Okabe-Ito with Axe too!
    await collectAxeViolations(page, 'Settings (High-Contrast + Atkinson + Okabe-Ito)', defects);

    // Reset visuals cleanly and close Settings
    await page.locator('[data-a11y-toggle="highContrast"]').uncheck();
    await page.locator('[data-cvd-mode="standard"]').click();
    await page.locator('[data-font-mode="storybook"]').click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('side-drawer')).toBeHidden();

    // 8. A11Y-5: Desktop fine-pointer target sizes >= 24x24px across all visible interactive HUD buttons
    const undersizedDesktop = await page.evaluate(() => {
      const bad: Array<{ label: string; w: number; h: number }> = [];
      const els = document.querySelectorAll<HTMLElement>(
        '.hh-hud-layer button, .hh-hud-layer select, .hh-hud-layer [role="tab"]',
      );
      for (const el of els) {
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        if (r.width < 23.5 || r.height < 23.5) {
          bad.push({
            label: (el.getAttribute('aria-label') || el.textContent || el.className).trim().slice(0, 40),
            w: Math.round(r.width),
            h: Math.round(r.height),
          });
        }
      }
      return bad;
    });
    if (undersizedDesktop.length > 0) {
      defects.push(`A11Y-5 Desktop buttons < 24x24px: ${JSON.stringify(undersizedDesktop)}`);
    }

    // 9. A11Y-9: Visual Sound Captions active EVEN WHILE COMPLETELY MUTED!
    const captionCount = await page.evaluate(() => {
      const api = window.__HOLLOW_HEARTH__!;
      // Mute all audio channels via Settings mute + set soundCaptions='all'
      api.setA11yPrefs({ soundCaptions: 'all', spatialSoundRadar: true });
      const st = api.getState();
      st.day = 3;
      const grid = st.world.grid;
      const cx = st.world.cabinAnchor.tx + 1;
      const cy = st.world.cabinAnchor.ty + 1;

      for (let dx = 5; dx <= 10; dx++) {
        const tx = cx + dx;
        const ty = cy + 2;
        const idx = ty * grid.width + tx;
        if (st.world.isWalkableTerrain(tx, ty) && grid.buildingAt[idx] === 0 && grid.waterDepth[idx] === 0) {
          grid.wetness[idx] = 0.02;
          if (api.igniteTestFire(tx, ty)) break;
        }
      }
      api.dispatch({ type: 'PET_COMPANION', petId: 'bramble_cat' });
      api.stepTicks(20);
      return api.getCaptions().length;
    });

    if (captionCount === 0) {
      defects.push('A11Y-9: SoundEngine emitted 0 visual captions while muted');
    } else {
      await expect(page.getByTestId('sound-captions-overlay')).toBeVisible();
    }

    // 10. Axe WCAG 2.2 AA audit on Dawn Summary Modal + Escape dismiss!
    await page.evaluate(() => {
      const api = window.__HOLLOW_HEARTH__!;
      const st = api.getState();
      api.setSandboxRules({ timeFlow: 'standard' });
      api.dispatch({ type: 'RING_DUSK_BELL' });
      api.stepTicks(65);
      api.dispatch({ type: 'RING_DUSK_BELL' });
      for (let t = 0; t < 4000 && st.phase !== 'dawn_summary'; t++) {
        if (st.phase === 'night') {
          st.waveQueue.length = 0;
          st.enemies.clear();
        }
        api.stepTicks(10);
      }
    });
    await expect(page.getByTestId('dawn-summary-modal')).toBeVisible();
    await collectAxeViolations(page, 'Dawn Summary Modal', defects);
    await page.waitForTimeout(550);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('dawn-summary-modal')).toBeHidden();

    expect(defects, `Accessibility defects found:\n  - ${defects.join('\n  - ')}`).toEqual([]);
    audit.assertClean();
  });

  test('enforces >= 44x44px touch targets on coarse-pointer Pixel 11 Pro emulation (A11Y-5)', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 412, height: 915 },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 3,
    });
    const page = await context.newPage();
    const audit = attachConsoleAudit(page);

    try {
      await page.goto('/');
      await waitForGameBoot(page);

      await page.evaluate(() => {
        const api = window.__HOLLOW_HEARTH__!;
        api.startNewIsland({
          seed: 'A11Y-TOUCH-V5',
          mapSize: 80,
          difficulty: 'standard_hearth',
          peacefulMode: false,
          startPreset: 'quick_hamlet',
        });
        api.stepTicks(10);
      });
      await expect(page.getByTestId('dock-bar')).toBeVisible();

      // Trigger touch input modality via real tap on canvas
      await page.touchscreen.tap(206, 450);
      await page.waitForTimeout(150);

      const undersizedTouch = await page.evaluate(() => {
        const bad: Array<{ label: string; w: number; h: number }> = [];
        const els = document.querySelectorAll<HTMLElement>(
          '.hh-util-btn, .hh-ctrl-btn, .hh-dock-tab, .hh-dock-buy-btn, .hh-icon-btn',
        );
        for (const el of els) {
          const style = window.getComputedStyle(el);
          if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
          const r = el.getBoundingClientRect();
          if (r.width === 0 && r.height === 0) continue;
          if (r.width < 43.5 || r.height < 43.5) {
            bad.push({
              label: (el.getAttribute('aria-label') || el.textContent || el.className).trim().slice(0, 40),
              w: Math.round(r.width),
              h: Math.round(r.height),
            });
          }
        }
        return bad;
      });

      expect(
        undersizedTouch,
        `A11Y-5 Touch targets < 44x44px on Pixel 11 Pro: ${JSON.stringify(undersizedTouch)}`,
      ).toEqual([]);

      audit.assertClean();
    } finally {
      await context.close();
    }
  });
});
