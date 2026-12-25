import { expect, test } from '@playwright/test';
import { attachConsoleAudit, saveVerificationScreenshot, waitForGameBoot } from './helpers.ts';

test.describe('Hollow Hearth Rev 5.0 — Real Chrome WebGL2 End-to-End Gameplay Loop', () => {
  test('exercises Title -> Studio -> Sculpt & Sandbox Props -> Brushfire/Ash -> Frozen Ice Bridge -> Mind Card/Wishes/Rumors -> Peddler -> Dawn Escape/BUG-1 Reload -> HH5 Round-Trip', async ({
    page,
  }) => {
    const audit = attachConsoleAudit(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await waitForGameBoot(page);

    // 1. Verify live Title Screen & WebGL2 rendering
    await expect(page.getByTestId('title-overlay')).toBeVisible();
    const bootPerf = await page.evaluate(() => {
      const api = window.__HOLLOW_HEARTH__!;
      const canvas = document.querySelector<HTMLCanvasElement>('#hh-game-canvas');
      return {
        drawCalls: api.getPerfStats().drawCalls,
        canvasW: canvas?.width ?? 0,
        canvasH: canvas?.height ?? 0,
      };
    });
    expect(bootPerf.drawCalls).toBeGreaterThan(0);
    expect(bootPerf.canvasW).toBeGreaterThan(0);
    expect(bootPerf.canvasH).toBeGreaterThan(0);

    await saveVerificationScreenshot(page, '01-title-screen.png');

    // 2. Open New Island Studio, pick Quick Start Hamlet + deterministic seed, launch!
    await page.getByTestId('new-island-btn').click();
    await expect(page.getByTestId('new-island-studio')).toBeVisible();
    await expect(page.getByTestId('topo-preview-canvas')).toBeVisible();

    await page.locator('#island-seed-input').fill('E2E-REV5-LOOP');
    await page.locator('[data-map-size="80"]').click();
    await page.getByRole('button', { name: /Quick Start Hamlet/i }).click();
    await page.getByTestId('launch-island-btn').click();

    await expect(page.getByTestId('title-overlay')).toBeHidden();
    await expect(page.getByTestId('dock-bar')).toBeVisible();

    // Unpause (with frozen_day until Dawn Bell test) & stock generous pantry for sandbox showcase
    await page.evaluate(() => {
      const api = window.__HOLLOW_HEARTH__!;
      api.setSandboxRules({ timeFlow: 'frozen_day' });
      api.dispatch({ type: 'SET_TIME_CONTROL', paused: false });
      const st = api.getState();
      st.day = 3;
      st.wallet.timber += 120;
      st.wallet.stone += 120;
      st.wallet.embers += 240;
      st.wallet.cinder_pumpkin += 12;
      st.wallet.wisp_berry += 12;
      st.wallet.cinder_apple += 12;
      api.stepTicks(10);
    });

    // 3. Sculpt & Grove Terraforming + Place Hearth Bonfire & Wind Chime Post
    await page.locator('[data-dock-tab="terraform"]').click();
    await expect(page.getByTestId('sculpt-grove-cards')).toBeVisible();
    await expect(page.locator('[data-terraform-tool="raise_hill"]')).toBeVisible();
    await expect(page.locator('[data-terraform-tool="sculpt_water"]')).toBeVisible();
    await expect(page.locator('[data-terraform-tool="plant_grove"]')).toBeVisible();

    const sandboxResults = await page.evaluate(() => {
      const api = window.__HOLLOW_HEARTH__!;
      const st = api.getState();
      const grid = st.world.grid;
      const cx = st.world.cabinAnchor.tx + 1;
      const cy = st.world.cabinAnchor.ty + 1;

      const findClearSpot = (w: number, h: number, minR: number, maxR: number) => {
        for (let r = minR; r <= maxR; r++) {
          for (let dy = -r; dy <= r; dy++) {
            for (let dx = -r; dx <= r; dx++) {
              if (Math.hypot(dx, dy) < minR || Math.hypot(dx, dy) > r) continue;
              const tx = cx + dx;
              const ty = cy + dy;
              let ok = true;
              for (let fy = 0; fy < h && ok; fy++) {
                for (let fx = 0; fx < w; fx++) {
                  const px = tx + fx;
                  const py = ty + fy;
                  if (px < 7 || py < 7 || px >= grid.width - 7 || py >= grid.height - 7) {
                    ok = false;
                    break;
                  }
                  const idx = py * grid.width + px;
                  if (
                    !st.world.isWalkableTerrain(px, py) ||
                    grid.waterDepth[idx] > 0.02 ||
                    grid.slope[idx] > 0.35 ||
                    grid.buildingAt[idx] !== 0 ||
                    grid.obstacleAt[idx] !== 0 ||
                    grid.cropAt[idx] !== 0 ||
                    grid.shrineAt[idx] !== 0 ||
                    grid.cavePortalAt[idx] !== 0 ||
                    grid.islandMiasma[idx] >= 0.35
                  ) {
                    ok = false;
                    break;
                  }
                }
              }
              if (ok) return { tx, ty };
            }
          }
        }
        return null;
      };

      const tVerBefore = grid.terrainVersion;
      const wVerBefore = grid.waterVersion;
      const bCountBefore = st.buildings.size;

      const hillSpot = findClearSpot(1, 1, 5, 12);
      const raiseRes = hillSpot
        ? api.dispatch({ type: 'TERRAFORM_TILE', tool: 'raise_hill', tx: hillSpot.tx, ty: hillSpot.ty })
        : { ok: false, reason: 'none' };

      const pondSpot = findClearSpot(1, 1, 6, 13);
      const waterRes = pondSpot
        ? api.dispatch({ type: 'TERRAFORM_TILE', tool: 'sculpt_water', tx: pondSpot.tx, ty: pondSpot.ty })
        : { ok: false, reason: 'none' };

      const groveSpot = findClearSpot(1, 1, 5, 13);
      const groveRes = groveSpot
        ? api.dispatch({
            type: 'TERRAFORM_TILE',
            tool: 'plant_grove',
            tx: groveSpot.tx,
            ty: groveSpot.ty,
            groveKind: 'autumn_maple',
          })
        : { ok: false, reason: 'none' };

      const bonfireSpot = findClearSpot(2, 2, 4, 11);
      const bonfireRes = bonfireSpot
        ? api.dispatch({
            type: 'PLACE_BUILDING',
            defId: 'hearth_bonfire',
            tx: bonfireSpot.tx,
            ty: bonfireSpot.ty,
          })
        : { ok: false, reason: 'none' };

      const chimeSpot = findClearSpot(1, 1, 4, 11);
      const chimeRes = chimeSpot
        ? api.dispatch({
            type: 'PLACE_BUILDING',
            defId: 'wind_chime_post',
            tx: chimeSpot.tx,
            ty: chimeSpot.ty,
          })
        : { ok: false, reason: 'none' };

      api.stepTicks(35);
      if (bonfireSpot) {
        api.focusWorld(bonfireSpot.tx + 1, bonfireSpot.ty + 1, true);
      }

      return {
        raiseOk: raiseRes.ok,
        waterOk: waterRes.ok,
        groveOk: groveRes.ok,
        bonfireOk: bonfireRes.ok,
        chimeOk: chimeRes.ok,
        tVerDelta: grid.terrainVersion - tVerBefore,
        wVerDelta: grid.waterVersion - wVerBefore,
        bCountDelta: st.buildings.size - bCountBefore,
      };
    });

    expect(sandboxResults.raiseOk).toBe(true);
    expect(sandboxResults.waterOk).toBe(true);
    expect(sandboxResults.groveOk).toBe(true);
    expect(sandboxResults.bonfireOk).toBe(true);
    expect(sandboxResults.chimeOk).toBe(true);
    expect(sandboxResults.tVerDelta).toBeGreaterThan(0);
    expect(sandboxResults.wVerDelta).toBeGreaterThan(0);
    expect(sandboxResults.bCountDelta).toBe(2);

    // Inspect Decor tab shows Rev 5.0 sandbox props clearly
    await page.locator('[data-dock-tab="decor"]').click();
    await expect(page.locator('[data-build-id="hearth_bonfire"]')).toBeVisible();
    await expect(page.locator('[data-build-id="wind_chime_post"]')).toBeVisible();
    await expect(page.locator('[data-build-id="autumn_birdhouse"]')).toBeVisible();
    await expect(page.locator('[data-build-id="stone_stepping_ford"]')).toBeVisible();

    await saveVerificationScreenshot(page, '02-daytime-sandbox-bonfire-chimes-sculpt.png');

    // 4. Brushfire Ignition -> Alert Pill -> Bucket Brigade / Douse -> Ash-Enriched Soil
    const fireCheck = await page.evaluate(() => {
      const api = window.__HOLLOW_HEARTH__!;
      const st = api.getState();
      const grid = st.world.grid;
      const cx = st.world.cabinAnchor.tx + 1;
      const cy = st.world.cabinAnchor.ty + 1;
      api.setSandboxRules({ wildfireSparks: true, cozyFireSafeHomes: true });

      let fireSpot: { tx: number; ty: number; idx: number } | null = null;
      for (let r = 6; r <= 14 && !fireSpot; r++) {
        for (let dy = -r; dy <= r && !fireSpot; dy++) {
          for (let dx = -r; dx <= r && !fireSpot; dx++) {
            const tx = cx + dx;
            const ty = cy + dy;
            if (tx < 7 || ty < 7 || tx >= grid.width - 7 || ty >= grid.height - 7) continue;
            const idx = ty * grid.width + tx;
            if (
              st.world.isWalkableTerrain(tx, ty) &&
              grid.waterDepth[idx] === 0 &&
              grid.buildingAt[idx] === 0 &&
              grid.shrineAt[idx] === 0 &&
              grid.cavePortalAt[idx] === 0 &&
              grid.islandMiasma[idx] < 0.35
            ) {
              // Ensure no adjacent freshwater auto-douses on step 0
              let nearWater = false;
              for (let oy = -1; oy <= 1; oy++) {
                for (let ox = -1; ox <= 1; ox++) {
                  if (grid.waterDepth[(ty + oy) * grid.width + (tx + ox)] > 0.02) nearWater = true;
                }
              }
              if (!nearWater) {
                grid.wetness[idx] = 0.02;
                fireSpot = { tx, ty, idx };
              }
            }
          }
        }
      }
      if (!fireSpot) return { ignited: false, activeFires: 0, fireSpot: null };
      const ignited = api.igniteTestFire(fireSpot.tx, fireSpot.ty);
      return {
        ignited,
        activeFires: st.chemistry.activeFireCount,
        fireSpot,
      };
    });

    expect(fireCheck.ignited).toBe(true);
    expect(fireCheck.activeFires).toBeGreaterThanOrEqual(1);
    await expect(page.getByTestId('brushfire-alert-pill')).toBeVisible();

    // Douse fire -> assert Ash soil (+40% fertility)
    const ashCheck = await page.evaluate((spot) => {
      const api = window.__HOLLOW_HEARTH__!;
      const st = api.getState();
      const douseRes = api.dispatch({ type: 'DOUSE_FIRE', tx: spot.tx, ty: spot.ty });
      api.stepTicks(5);
      return {
        ok: douseRes.ok,
        fireAfter: st.chemistry.fire[spot.idx],
        ashAfter: st.chemistry.ash[spot.idx],
        fertAfter: st.chemistry.fertility[spot.idx],
      };
    }, fireCheck.fireSpot!);

    expect(ashCheck.ok).toBe(true);
    expect(ashCheck.fireAfter).toBe(0);
    expect(ashCheck.ashAfter).toBeGreaterThan(0.8);
    expect(ashCheck.fertAfter).toBeGreaterThanOrEqual(1.1);

    // 5. Moonlit Frost -> Walkable Frozen Ice Bridge + Night Chemistry Visual Showcase
    const iceCheck = await page.evaluate(() => {
      const api = window.__HOLLOW_HEARTH__!;
      const st = api.getState();
      const grid = st.world.grid;
      const chem = st.chemistry;

      api.setWeatherOverride('moonlit_frost');
      st.weather.temperatureC = -4;
      st.clockHour = 19.2;

      let frozenCandidates = 0;
      let focusTile: { tx: number; ty: number } | null = null;
      for (let ty = 6; ty < grid.height - 6; ty++) {
        for (let tx = 6; tx < grid.width - 6; tx++) {
          const idx = ty * grid.width + tx;
          if (grid.waterDepth[idx] > 0.05 && grid.waterDepth[idx] <= 0.85 && chem.heat[idx] < 0.2) {
            chem.frost[idx] = 0.95;
            chem.ice[idx] = 175;
            frozenCandidates++;
            if (!focusTile) focusTile = { tx, ty };
          }
        }
      }
      api.stepTicks(35);

      // Re-ignite a picturesque brushfire near cabin for the night chemistry screenshot
      const cx = st.world.cabinAnchor.tx + 1;
      const cy = st.world.cabinAnchor.ty + 1;
      for (let dx = 5; dx <= 10; dx++) {
        const tx = cx + dx;
        const ty = cy + 3;
        const idx = ty * grid.width + tx;
        if (st.world.isWalkableTerrain(tx, ty) && grid.buildingAt[idx] === 0 && grid.waterDepth[idx] === 0) {
          grid.wetness[idx] = 0.02;
          if (api.igniteTestFire(tx, ty)) {
            api.focusWorld(tx, ty, true);
            break;
          }
        }
      }
      api.stepTicks(5);
      return {
        frozenCandidates,
        frozenTileCount: st.chemistry.frozenTileCount,
        activeFireCount: st.chemistry.activeFireCount,
      };
    });

    expect(iceCheck.frozenCandidates).toBeGreaterThan(0);
    expect(iceCheck.frozenTileCount).toBeGreaterThan(0);

    // Switch Minimap to 6th 'chemistry' mode and capture Night / Ice / Fire Chemistry screenshot!
    const chemTab = page.locator('[data-minimap-mode="chemistry"]');
    if (await chemTab.isVisible()) {
      await chemTab.click();
    }
    await saveVerificationScreenshot(page, '04-night-ice-fire-chemistry.png');

    // Restore clear daytime weather & douse remaining test fire before UI drawer checks
    await page.evaluate(() => {
      const api = window.__HOLLOW_HEARTH__!;
      const st = api.getState();
      api.setWeatherOverride('golden_autumn');
      st.clockHour = 11.5;
      while (st.chemistry.activeFireCount > 0) {
        const idx = st.chemistry.activeFireIndices[0];
        api.dispatch({
          type: 'DOUSE_FIRE',
          tx: idx % st.world.grid.width,
          ty: Math.floor(idx / st.world.grid.width),
        });
      }
      api.stepTicks(30);
    });

    // 6. Villager Mind Card (6 Needs, Moodlets, Rumors, Explicit Wish objectiveText -> BUG-2!)
    await page.evaluate(() => {
      const api = window.__HOLLOW_HEARTH__!;
      const st = api.getState();
      const v = st.villagers.values().next().value;
      if (v) {
        // Chatting with Barnaby organically reveals his personal VillagerWish & shares rumors!
        api.dispatch({ type: 'CHAT_VILLAGER', villagerId: v.id });
        if (v.moodlets.length === 0) {
          v.moodlets.push({
            id: 'toasty_hearthside',
            label: 'Toasty Hearthside',
            delta: 12,
            expiresTick: st.tick + 6000,
          });
        }
        if (v.rumors.length === 0) {
          const portal = st.world.portals[0];
          v.rumors.push({
            id: 'rumor-e2e-cave',
            kind: 'undiscovered_portal',
            text: 'Heard whispers of an untouched hillside Cave Mouth nearby!',
            tx: portal?.surfaceTx ?? st.world.cabinAnchor.tx + 8,
            ty: portal?.surfaceTy ?? st.world.cabinAnchor.ty - 6,
            layer: 0,
            originVillagerId: v.id,
            hops: 1,
            expiresDay: st.day + 4,
            sharedWithPlayer: false,
          });
        }
        api.stepTicks(2);
      }
    });

    await page.locator('[data-drawer-btn="town"]').click();
    await expect(page.getByTestId('town-panel')).toBeVisible();
    await page.locator('[data-town-subtab="card"]').click();
    await expect(page.getByTestId('villager-mind-card')).toBeVisible();
    await expect(page.getByTestId('villager-six-needs')).toBeVisible();

    for (const needId of ['warmth', 'nourishment', 'rest', 'belonging', 'craft', 'wonder']) {
      await expect(page.locator(`[data-need-id="${needId}"]`)).toBeVisible();
    }
    await expect(page.getByTestId('villager-moodlets')).toContainText(/Toasty Hearthside|\+/i);

    const wishText = await page.getByTestId('villager-wish-objective').textContent();
    expect(wishText?.trim().length ?? 0).toBeGreaterThan(8);

    // Enable Sound Captions + trigger a caption so we can capture Mind + Captions too
    await page.evaluate(() => {
      const api = window.__HOLLOW_HEARTH__!;
      api.setA11yPrefs({ soundCaptions: 'all', spatialSoundRadar: true });
      api.dispatch({ type: 'SET_WEATHER_OVERRIDE', weatherId: 'leaf_gale' });
      const st = api.getState();
      st.weather.windSpeed = 0.9;
      api.stepTicks(35);
    });
    await saveVerificationScreenshot(page, '03-villager-mind-and-captions.png');

    // 7. Sandbox Panel Live Dials + Spontaneous Emergent Event (wandering_peddler trade!)
    await page.locator('[data-drawer-btn="sandbox"]').click();
    await expect(page.getByTestId('sandbox-panel')).toBeVisible();

    await page.locator('[data-sandbox-weather="dramatic"]').click();
    const afterDial = await page.evaluate(() => window.__HOLLOW_HEARTH__!.getState().sandboxRules.weatherIntensity);
    expect(afterDial).toBe('dramatic');

    // Trigger Wandering Peddler & execute a real trade
    const peddlerPrep = await page.evaluate(() => {
      const api = window.__HOLLOW_HEARTH__!;
      const res = api.triggerEvent('wandering_peddler');
      const st = api.getState();
      const offer = st.activeEvent?.peddlerOffers?.[0];
      if (offer) {
        st.wallet[offer.giveResource] = (st.wallet[offer.giveResource] ?? 0) + offer.giveAmount + 5;
      }
      api.stepTicks(2);
      return {
        ok: res.ok,
        eventId: st.activeEvent?.id ?? null,
        recvRes: offer?.receiveResource ?? null,
        recvBefore: offer ? (st.wallet[offer.receiveResource] ?? 0) : 0,
      };
    });
    expect(peddlerPrep.ok).toBe(true);
    expect(peddlerPrep.eventId).toBe('wandering_peddler');
    await expect(page.getByTestId('peddler-trades')).toBeVisible();

    await saveVerificationScreenshot(page, '03b-sandbox-peddler-and-captions.png');

    await page.locator('[data-peddler-offer="0"]').click();
    await expect(page.locator('[data-peddler-offer="0"]')).toContainText(/Traded/i);
    const peddlerAfter = await page.evaluate((recvRes) => {
      const st = window.__HOLLOW_HEARTH__!.getState();
      return {
        purchased: st.activeEvent?.peddlerOffers?.[0]?.purchased ?? false,
        recvAfter: recvRes ? (st.wallet[recvRes as keyof typeof st.wallet] ?? 0) : 0,
      };
    }, peddlerPrep.recvRes);
    expect(peddlerAfter.purchased).toBe(true);
    expect(peddlerAfter.recvAfter).toBeGreaterThan(peddlerPrep.recvBefore);

    await page.keyboard.press('Escape');
    await expect(page.getByTestId('side-drawer')).toBeHidden();

    // 8. DawnSummaryModal Escape Dismiss + Page Reload proving BUG-1 permanently fixed!
    const dayBeforeDawn = await page.evaluate(() => {
      const api = window.__HOLLOW_HEARTH__!;
      const st = api.getState();
      api.setSandboxRules({ frontierMode: 'mist_frontier', timeFlow: 'standard' });
      api.dispatch({ type: 'SET_WEATHER_OVERRIDE', weatherId: 'golden_autumn' });
      api.dispatch({ type: 'RING_DUSK_BELL' });
      api.stepTicks(65);
      api.dispatch({ type: 'RING_DUSK_BELL' });
      // Clear wave fast via Hearth Spark / direct battle step until dawn_summary
      for (let t = 0; t < 5000 && st.phase !== 'dawn_summary'; t++) {
        if (st.phase === 'night') {
          st.waveQueue.length = 0;
          st.enemies.clear();
        }
        api.stepTicks(10);
      }
      return { day: st.day, phase: st.phase, hasSummary: st.lastDawnSummary !== null };
    });

    expect(dayBeforeDawn.phase).toBe('dawn_summary');
    expect(dayBeforeDawn.hasSummary).toBe(true);
    await expect(page.getByTestId('dawn-summary-modal')).toBeVisible();

    // Wait past DAWN_DISMISS_GRACE_MS (450ms) and dismiss via Escape!
    await page.waitForTimeout(550);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('dawn-summary-modal')).toBeHidden();

    const postDismiss = await page.evaluate(() => window.__HOLLOW_HEARTH__!.getStateSummary());
    expect(postDismiss.phase).toBe('day');
    expect(postDismiss.day).toBe(dayBeforeDawn.day + 1);

    // Wait briefly for immediate save flush, reload browser completely, continue -> MUST NOT re-trap in dawn_summary (BUG-1!)
    await page.waitForTimeout(300);
    await page.reload();
    await waitForGameBoot(page);
    await page.getByTestId('continue-btn').click();
    await expect(page.getByTestId('title-overlay')).toBeHidden();

    const afterReload = await page.evaluate(() => window.__HOLLOW_HEARTH__!.getStateSummary());
    expect(afterReload.phase).toBe('day');
    expect(afterReload.day).toBe(postDismiss.day);
    await expect(page.getByTestId('dawn-summary-modal')).toBeHidden();

    // 9. HH5. Portable Save Export & Import Round-Trip
    const roundTrip = await page.evaluate(async () => {
      const api = window.__HOLLOW_HEARTH__!;
      const before = api.getStateSummary();
      const code = await api.exportSaveCode();
      api.startNewIsland({
        seed: 'TEMP-OTHER-SEED',
        mapSize: 64,
        difficulty: 'cozy_breeze',
        peacefulMode: true,
        startPreset: 'lone_cabin',
      });
      const duringOther = api.getStateSummary();
      const imported = await api.importSaveCode(code);
      const after = api.getStateSummary();
      return {
        startsWithHH5: code.startsWith('HH5.'),
        imported,
        beforeSeed: before.worldSeed,
        duringSeed: duringOther.worldSeed,
        afterSeed: after.worldSeed,
        beforeDay: before.day,
        afterDay: after.day,
      };
    });

    expect(roundTrip.startsWithHH5).toBe(true);
    expect(roundTrip.imported).toBe(true);
    expect(roundTrip.duringSeed).toBe('TEMP-OTHER-SEED');
    expect(roundTrip.afterSeed).toBe('E2E-REV5-LOOP');
    expect(roundTrip.afterDay).toBe(roundTrip.beforeDay);

    audit.assertClean();
  });
});
