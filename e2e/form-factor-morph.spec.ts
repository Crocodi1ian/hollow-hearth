import { expect, test } from '@playwright/test';
import { attachConsoleAudit, saveVerificationScreenshot, waitForGameBoot } from './helpers.ts';

interface MorphViewport {
  readonly label: string;
  readonly width: number;
  readonly height: number;
  readonly screenshot?: string;
}

const MORPH_SEQUENCE: readonly MorphViewport[] = [
  { label: 'Desktop 1440x900 (Start)', width: 1440, height: 900 },
  {
    label: 'Pixel 11 Pro Portrait 412x915',
    width: 412,
    height: 915,
    screenshot: '05-pixel11-portrait-412x915.png',
  },
  {
    label: 'Pixel 11 Pro Landscape 915x412',
    width: 915,
    height: 412,
    screenshot: '06-pixel11-landscape-915x412.png',
  },
  {
    label: 'Foldable Unfolded 884x1104',
    width: 884,
    height: 1104,
    screenshot: '08-foldable-884x1104.png',
  },
  {
    label: 'Tablet 1024x768',
    width: 1024,
    height: 768,
    screenshot: '07-tablet-1024x768.png',
  },
  { label: 'Compact Desktop 1100x768', width: 1100, height: 768 },
  { label: 'Square 900x900', width: 900, height: 900 },
  { label: 'Short Wide 960x560', width: 960, height: 560 },
  { label: 'Tall Split 640x820', width: 640, height: 820 },
  { label: 'Split Screen 960x540', width: 960, height: 540 },
  { label: 'Ultrawide 2560x1080', width: 2560, height: 1080 },
  { label: 'Desktop 1440x900 (Return)', width: 1440, height: 900 },
];

interface RectBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

function intersectionArea(a: RectBox, b: RectBox): number {
  const xOverlap = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  const yOverlap = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  return xOverlap * yOverlap;
}

test.describe('Hollow Hearth Rev 5.0 — Zero-Reload 12-Viewport Continuous Form-Factor Morphing', () => {
  test('morphs live through all 12 viewports with Drawer/Popover/Dock stress states, 0px overlaps, Minimap restore (MORPH-5) & live UI scaling (MORPH-4)', async ({
    page,
  }) => {
    const audit = attachConsoleAudit(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await waitForGameBoot(page);

    // Boot directly into a live Quick Start Hamlet island (zero reload from here on!)
    await page.evaluate(() => {
      const api = window.__HOLLOW_HEARTH__!;
      api.startNewIsland({
        seed: 'MORPH-CONTINUOUS-V5',
        mapSize: 80,
        difficulty: 'standard_hearth',
        peacefulMode: false,
        startPreset: 'quick_hamlet',
      });
      api.dispatch({ type: 'SET_TIME_CONTROL', paused: false });
      // Discover first portal & shrine so 3D world callouts are also stress-tested!
      const st = api.getState();
      if (st.world.portals[0]) {
        api.dispatch({ type: 'DISCOVER_CAVE_PORTAL', portalId: st.world.portals[0].id });
      }
      api.stepTicks(20);
    });

    await expect(page.getByTestId('dock-bar')).toBeVisible();
    await expect(page.locator('.hh-minimap-card')).toBeVisible();

    const sessionToken = await page.evaluate(() => {
      const token = `morph-live-${Date.now()}`;
      (window as unknown as { __MORPH_SESSION__?: string }).__MORPH_SESSION__ = token;
      return token;
    });

    const layoutDefects: string[] = [];

    for (let i = 0; i < MORPH_SEQUENCE.length; i++) {
      const vp = MORPH_SEQUENCE[i];
      await page.setViewportSize({ width: vp.width, height: vp.height });
      // Wait for ResizeObserver + CSS @container + rAF reflow
      await page.waitForTimeout(120);
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );

      // Verify zero-reload single live session persisted!
      const currentToken = await page.evaluate(
        () => (window as unknown as { __MORPH_SESSION__?: string }).__MORPH_SESSION__,
      );
      expect(currentToken, `Session reloaded during ${vp.label}`).toBe(sessionToken);

      // 1. Measure active HUD top-bar pods, dock, and 3D world callouts
      const baseMetrics = await page.evaluate(() => {
        const toBox = (el: Element | null): RectBox | null => {
          if (!el) return null;
          const style = window.getComputedStyle(el);
          if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
            return null;
          }
          const r = el.getBoundingClientRect();
          if (r.width <= 0.5 || r.height <= 0.5) return null;
          return {
            left: r.left,
            top: r.top,
            right: r.right,
            bottom: r.bottom,
            width: r.width,
            height: r.height,
          };
        };

        const unified = toBox(document.querySelector('.hh-unified-bar'));
        const resBar = toBox(document.querySelector('.hh-res-bar'));
        const utilRail = toBox(document.querySelector('.hh-util-rail'));
        const dock = toBox(document.querySelector('.hh-dock-wrap'));
        const callouts = Array.from(document.querySelectorAll('.hh-callout'))
          .map((el) => ({ label: el.textContent?.trim() ?? '', box: toBox(el) }))
          .filter((c): c is { label: string; box: RectBox } => c.box !== null);

        return {
          vpW: window.innerWidth,
          vpH: window.innerHeight,
          unified,
          resBar,
          utilRail,
          dock,
          callouts,
        };
      });

      if (!baseMetrics.unified) layoutDefects.push(`${vp.label}: unified bar missing`);
      if (!baseMetrics.resBar) layoutDefects.push(`${vp.label}: resource bar missing`);
      if (!baseMetrics.utilRail) layoutDefects.push(`${vp.label}: utility rail missing`);

      if (baseMetrics.unified && baseMetrics.resBar && baseMetrics.utilRail) {
        // Assert 0 px top-bar pod overlaps (MORPH-1)
        const pairs: Array<[string, RectBox, RectBox]> = [
          ['unified vs resBar', baseMetrics.unified, baseMetrics.resBar],
          ['unified vs utilRail', baseMetrics.unified, baseMetrics.utilRail],
          ['resBar vs utilRail', baseMetrics.resBar, baseMetrics.utilRail],
        ];
        for (const [name, a, b] of pairs) {
          const overlap = intersectionArea(a, b);
          if (overlap > 1) {
            layoutDefects.push(
              `${vp.label}: top-bar overlap (${name}) = ${Math.round(overlap)}px² ` +
                `[A: ${Math.round(a.left)}..${Math.round(a.right)}, B: ${Math.round(b.left)}..${Math.round(b.right)}]`,
            );
          }
        }

        // Assert top-bar pods & dock remain strictly inside viewport bounds
        for (const [name, box] of [
          ['unified', baseMetrics.unified],
          ['resBar', baseMetrics.resBar],
          ['utilRail', baseMetrics.utilRail],
        ] as const) {
          if (box.left < -1) layoutDefects.push(`${vp.label}: ${name} left clipped (${Math.round(box.left)}px)`);
          if (box.right > vp.width + 1) {
            layoutDefects.push(`${vp.label}: ${name} right clipped (${Math.round(box.right)}px > ${vp.width}px)`);
          }
        }
      }

      if (baseMetrics.dock) {
        if (baseMetrics.dock.left < -1) {
          layoutDefects.push(`${vp.label}: dock left clipped (${Math.round(baseMetrics.dock.left)}px)`);
        }
        if (baseMetrics.dock.right > vp.width + 1) {
          layoutDefects.push(`${vp.label}: dock right clipped (${Math.round(baseMetrics.dock.right)}px > ${vp.width}px)`);
        }
        if (baseMetrics.dock.bottom > vp.height + 1) {
          layoutDefects.push(`${vp.label}: dock bottom clipped (${Math.round(baseMetrics.dock.bottom)}px > ${vp.height}px)`);
        }
      }

      // Assert 0 off-screen clipped 3D world callouts (BUG-3)
      for (const c of baseMetrics.callouts) {
        if (c.box.left < -1) {
          layoutDefects.push(`${vp.label}: callout "${c.label}" left clipped (${Math.round(c.box.left)}px)`);
        }
        if (c.box.right > vp.width + 1) {
          layoutDefects.push(`${vp.label}: callout "${c.label}" right clipped (${Math.round(c.box.right)}px > ${vp.width}px)`);
        }
      }

      if (vp.screenshot) {
        await saveVerificationScreenshot(page, vp.screenshot);
      }

      // 2. Stress state on representative viewports: Popover -> Drawer mutual exclusion & Dock bounds (MORPH-2)
      if (vp.width === 915 || vp.width === 1024 || vp.width === 412 || vp.width === 884 || i === 0) {
        // Open Weather Barometer Popover
        await page.locator('.hh-weather-dial').click();
        const baro = page.locator('.hh-barometer-popover');
        await expect(baro).toBeVisible();
        const baroBox = await baro.boundingBox();
        if (!baroBox) {
          layoutDefects.push(`${vp.label}: barometer box missing`);
        } else {
          if (baroBox.x < -1) layoutDefects.push(`${vp.label}: barometer left clipped (${Math.round(baroBox.x)}px)`);
          if (baroBox.x + baroBox.width > vp.width + 2) {
            layoutDefects.push(
              `${vp.label}: barometer right clipped (${Math.round(baroBox.x + baroBox.width)}px > ${vp.width}px)`,
            );
          }
        }

        // Now open Town Drawer directly via QA hook / store -> Popover MUST auto-close (MORPH-2 mutual exclusion!)
        await page.evaluate(() => window.__HOLLOW_HEARTH__!.openDrawer('town'));
        await expect(page.getByTestId('side-drawer')).toBeVisible();
        await expect(baro).toBeHidden();

        // Check Dock & Drawer bounds while Drawer is open (zero negative left-shift clipping!)
        const stressCheck = await page.evaluate(() => {
          const toBox = (el: Element | null): RectBox | null => {
            if (!el) return null;
            const style = window.getComputedStyle(el);
            if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
              return null;
            }
            const r = el.getBoundingClientRect();
            if (r.width <= 0.5 || r.height <= 0.5) return null;
            return {
              left: r.left,
              top: r.top,
              right: r.right,
              bottom: r.bottom,
              width: r.width,
              height: r.height,
            };
          };
          return {
            drawer: toBox(document.querySelector('.hh-drawer')),
            dock: toBox(document.querySelector('.hh-dock-wrap')),
          };
        });
        if (!stressCheck.drawer) {
          layoutDefects.push(`${vp.label}: drawer missing when opened`);
        } else {
          if (stressCheck.drawer.left < -1) {
            layoutDefects.push(`${vp.label}: drawer left clipped (${Math.round(stressCheck.drawer.left)}px)`);
          }
          if (stressCheck.drawer.right > vp.width + 2) {
            layoutDefects.push(
              `${vp.label}: drawer right clipped (${Math.round(stressCheck.drawer.right)}px > ${vp.width}px)`,
            );
          }
        }
        if (stressCheck.dock) {
          if (stressCheck.dock.left < -1) {
            layoutDefects.push(
              `${vp.label}: dock shoved off left edge with drawer open (${Math.round(stressCheck.dock.left)}px)`,
            );
          }
          if (stressCheck.dock.right > vp.width + 2) {
            layoutDefects.push(
              `${vp.label}: dock clipped right with drawer open (${Math.round(stressCheck.dock.right)}px > ${vp.width}px)`,
            );
          }
        }

        // Close drawer cleanly before next morph
        await page.evaluate(() => window.__HOLLOW_HEARTH__!.closeDrawers());
        await expect(page.getByTestId('side-drawer')).toBeHidden();
      }
    }

    // 3. MORPH-5: After round-trip morph back to 1440x900, Minimap MUST be restored automatically!
    await expect(page.locator('.hh-minimap-card')).toBeVisible();

    // 4. MORPH-4: Measurable pixel scaling when changing uiScalePct 100 -> 140!
    const measureUiMetrics = () =>
      page.evaluate(() => {
        const bar = document.querySelector('.hh-unified-bar');
        const tab = document.querySelector('.hh-dock-tab');
        const barRect = bar?.getBoundingClientRect();
        const tabRect = tab?.getBoundingClientRect();
        const tabFont = tab ? Number.parseFloat(window.getComputedStyle(tab).fontSize) : 0;
        return {
          barHeight: barRect?.height ?? 0,
          tabHeight: tabRect?.height ?? 0,
          tabFont,
        };
      });

    const at100 = await measureUiMetrics();
    await page.evaluate(() => window.__HOLLOW_HEARTH__!.setUiScalePct(140));
    await page.waitForTimeout(120);
    const at140 = await measureUiMetrics();
    await page.evaluate(() => window.__HOLLOW_HEARTH__!.setUiScalePct(100));

    expect(
      at140.barHeight,
      `MORPH-4: top bar height must scale up from ${at100.barHeight}px at 100% -> 140%`,
    ).toBeGreaterThan(at100.barHeight * 1.15);
    expect(
      at140.tabFont,
      `MORPH-4: dock tab font-size must scale up from ${at100.tabFont}px at 100% -> 140%`,
    ).toBeGreaterThan(at100.tabFont * 1.15);

    expect(
      layoutDefects,
      `Form-factor morph layout defects across 12 viewports:\n  - ${layoutDefects.join('\n  - ')}`,
    ).toEqual([]);

    audit.assertClean();
  });
});
