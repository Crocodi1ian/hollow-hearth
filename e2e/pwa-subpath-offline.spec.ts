import { execSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { attachConsoleAudit, waitForGameBoot } from './helpers.ts';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

function createSubpathStaticServer(distDir: string, mountPrefix = '/hollow-hearth'): Promise<{
  server: http.Server;
  port: number;
}> {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
      const pathname = decodeURIComponent(reqUrl.pathname);

      // Exact GitHub Pages behavior: /hollow-hearth -> 301 /hollow-hearth/
      if (pathname === mountPrefix) {
        res.writeHead(301, { Location: `${mountPrefix}/` });
        res.end();
        return;
      }

      if (!pathname.startsWith(`${mountPrefix}/`)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }

      let relPath = pathname.slice(mountPrefix.length + 1);
      if (!relPath || relPath.endsWith('/')) {
        relPath = `${relPath}index.html`;
      }

      const fullPath = path.resolve(distDir, relPath);
      if (!fullPath.startsWith(path.resolve(distDir))) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }

      if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
        // GitHub Pages 404.html SPA fallback
        const fallback = path.join(distDir, '404.html');
        if (fs.existsSync(fallback)) {
          res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
          fs.createReadStream(fallback).pipe(res);
          return;
        }
        res.writeHead(404);
        res.end('Not Found');
        return;
      }

      const ext = path.extname(fullPath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream',
        'Cache-Control': relPath === 'sw.js' ? 'no-cache' : 'public, max-age=3600',
      });
      fs.createReadStream(fullPath).pipe(res);
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as AddressInfo;
      resolve({ server, port: addr.port });
    });
  });
}

test.describe('Hollow Hearth Rev 5.0 — Pixel 11 Pro /hollow-hearth/ Subpath First-Visit Offline PWA', () => {
  test('installs Workbox SW on FIRST visit at /hollow-hearth/ and reloads 100% offline with 0 503s, valid manifest & dist/404.html', async ({
    browser,
  }) => {
    test.setTimeout(90_000);

    // 1. Build subpath production bundle into an isolated temp directory (avoids racing dist/ during parallel E2E!)
    const tmpOutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-pwa-subpath-'));
    let server: http.Server | null = null;

    try {
      execSync(`npx vite build --outDir "${tmpOutDir}"`, {
        cwd: process.cwd(),
        env: { ...process.env, VITE_BASE_PATH: '/hollow-hearth/' },
        stdio: 'pipe',
      });

      // Verify dist/404.html exists from root build AND ensure 404.html exists in subpath bundle
      expect(
        fs.existsSync(path.resolve(process.cwd(), 'dist', '404.html')),
        'dist/404.html must exist for GitHub Pages SPA fallback',
      ).toBe(true);
      const subpathIndex = path.join(tmpOutDir, 'index.html');
      const subpath404 = path.join(tmpOutDir, '404.html');
      expect(fs.existsSync(subpathIndex)).toBe(true);
      if (!fs.existsSync(subpath404)) {
        fs.copyFileSync(subpathIndex, subpath404);
      }
      expect(fs.existsSync(path.join(tmpOutDir, 'sw.js'))).toBe(true);
      expect(fs.existsSync(path.join(tmpOutDir, 'manifest.webmanifest'))).toBe(true);

      // 2. Spin up isolated Node HTTP server mounting tmpOutDir at /hollow-hearth/ with 301 redirect
      const started = await createSubpathStaticServer(tmpOutDir, '/hollow-hearth');
      server = started.server;
      const baseOrigin = `http://127.0.0.1:${started.port}`;

      // Verify 301 redirect from /hollow-hearth -> /hollow-hearth/
      const redirectRes = await fetch(`${baseOrigin}/hollow-hearth`, { redirect: 'manual' });
      expect(redirectRes.status).toBe(301);
      expect(redirectRes.headers.get('location')).toBe('/hollow-hearth/');

      // Verify manifest.webmanifest structure & icons (id, scope, start_url, separate any & maskable!)
      const manifestRes = await fetch(`${baseOrigin}/hollow-hearth/manifest.webmanifest`);
      expect(manifestRes.status).toBe(200);
      const manifest = (await manifestRes.json()) as {
        id: string;
        scope: string;
        start_url: string;
        display_override?: string[];
        icons: Array<{ src: string; sizes: string; purpose?: string }>;
      };
      expect(manifest.id).toBe('/hollow-hearth/');
      expect(manifest.scope).toBe('/hollow-hearth/');
      expect(manifest.start_url).toBe('/hollow-hearth/');

      const hasAnyIcon = manifest.icons.some((ic) => ic.purpose === 'any');
      const hasMaskableIcon = manifest.icons.some((ic) => ic.purpose === 'maskable');
      const hasCombinedAnyMaskable = manifest.icons.some((ic) => ic.purpose === 'any maskable');
      expect(hasAnyIcon, 'Manifest must declare separate purpose:"any" icons').toBe(true);
      expect(hasMaskableIcon, 'Manifest must declare separate purpose:"maskable" icons').toBe(true);
      expect(hasCombinedAnyMaskable, 'Manifest must NOT combine "any maskable" (PWA-3)').toBe(false);

      for (const ic of manifest.icons) {
        const iconUrl = new URL(ic.src, `${baseOrigin}/hollow-hearth/`).toString();
        const r = await fetch(iconUrl);
        expect(r.status, `Icon ${iconUrl} returned ${r.status}`).toBe(200);
      }

      // 3. Emulate Pixel 11 Pro (412x915, touch, dpr=3) on FIRST VISIT
      const context = await browser.newContext({
        viewport: { width: 412, height: 915 },
        hasTouch: true,
        isMobile: true,
        deviceScaleFactor: 3,
        serviceWorkers: 'allow',
      });
      const page = await context.newPage();
      const audit = attachConsoleAudit(page);

      try {
        await page.goto(`${baseOrigin}/hollow-hearth`, { waitUntil: 'networkidle' });
        expect(page.url()).toBe(`${baseOrigin}/hollow-hearth/`);
        await waitForGameBoot(page);

        // Wait for Workbox service worker to install & activate on FIRST VISIT!
        const swState = await page.evaluate(async () => {
          if (!('serviceWorker' in navigator)) return { supported: false, scope: '', state: '' };
          const reg = await navigator.serviceWorker.ready;
          return {
            supported: true,
            scope: reg.scope,
            state: reg.active?.state ?? '',
          };
        });
        expect(swState.supported).toBe(true);
        expect(swState.scope).toBe(`${baseOrigin}/hollow-hearth/`);
        expect(swState.state).toBe('activated');

        // 4. Switch browser context strictly OFFLINE and reload /hollow-hearth/ (FIRST-VISIT OFFLINE RELAUNCH!)
        const failedRequests: string[] = [];
        const status503s: string[] = [];
        page.on('requestfailed', (req) => {
          failedRequests.push(`${req.method()} ${req.url()} (${req.failure()?.errorText ?? 'failed'})`);
        });
        page.on('response', (res) => {
          if (res.status() === 503 || res.status() >= 400) {
            status503s.push(`${res.status()} ${res.url()}`);
          }
        });

        await context.setOffline(true);
        await page.reload({ waitUntil: 'domcontentloaded' });
        await waitForGameBoot(page);

        const offlineCheck = await page.evaluate(() => ({
          controlled: Boolean(navigator.serviceWorker.controller),
          hasGameApi: Boolean(window.__HOLLOW_HEARTH__),
          titleVisible: Boolean(document.querySelector('[data-testid="title-overlay"]')),
          drawCalls: window.__HOLLOW_HEARTH__?.getPerfStats().drawCalls ?? 0,
        }));

        const firstVisitOfflineOk =
          offlineCheck.controlled &&
          offlineCheck.hasGameApi &&
          offlineCheck.titleVisible &&
          offlineCheck.drawCalls > 0 &&
          status503s.length === 0 &&
          failedRequests.length === 0;

        expect(status503s, `Offline 4xx/503 responses: ${JSON.stringify(status503s)}`).toEqual([]);
        expect(failedRequests, `Offline failed requests: ${JSON.stringify(failedRequests)}`).toEqual([]);
        expect(offlineCheck.controlled).toBe(true);
        expect(offlineCheck.hasGameApi).toBe(true);
        expect(offlineCheck.drawCalls).toBeGreaterThan(0);
        expect(firstVisitOfflineOk).toBe(true);

        audit.assertClean();
      } finally {
        await context.close();
      }
    } finally {
      if (server) {
        await new Promise<void>((resolve) => server!.close(() => resolve()));
      }
      fs.rmSync(tmpOutDir, { recursive: true, force: true });
    }
  });
});
