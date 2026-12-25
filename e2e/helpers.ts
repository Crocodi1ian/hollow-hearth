import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';

export interface ConsoleAudit {
  readonly consoleErrors: string[];
  readonly pageErrors: string[];
  readonly webglErrors: string[];
  readonly autoplayWarnings: string[];
  assertClean(): void;
}

export function attachConsoleAudit(page: Page): ConsoleAudit {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const webglErrors: string[] = [];
  const autoplayWarnings: string[] = [];

  page.on('console', (msg) => {
    const text = msg.text();
    const type = msg.type();
    if (/AudioContext was not allowed to start|autoplay|user gesture/i.test(text)) {
      autoplayWarnings.push(`[${type}] ${text}`);
    }
    if (/WebGL|GL_INVALID|CONTEXT_LOST|shader/i.test(text) && (type === 'error' || type === 'warning')) {
      webglErrors.push(`[${type}] ${text}`);
    }
    if (type === 'error') {
      consoleErrors.push(text);
    }
  });

  page.on('pageerror', (err) => {
    pageErrors.push(err.message || String(err));
  });

  return {
    consoleErrors,
    pageErrors,
    webglErrors,
    autoplayWarnings,
    assertClean() {
      if (
        consoleErrors.length > 0 ||
        pageErrors.length > 0 ||
        webglErrors.length > 0 ||
        autoplayWarnings.length > 0
      ) {
        throw new Error(
          `Runtime errors detected:\n` +
            `  consoleErrors (${consoleErrors.length}): ${JSON.stringify(consoleErrors)}\n` +
            `  pageErrors (${pageErrors.length}): ${JSON.stringify(pageErrors)}\n` +
            `  webglErrors (${webglErrors.length}): ${JSON.stringify(webglErrors)}\n` +
            `  autoplayWarnings (${autoplayWarnings.length}): ${JSON.stringify(autoplayWarnings)}`,
        );
      }
    },
  };
}

export async function waitForGameBoot(page: Page): Promise<void> {
  await page.waitForFunction(() => Boolean((window as { __HOLLOW_HEARTH__?: unknown }).__HOLLOW_HEARTH__), {
    timeout: 20_000,
  });
  await page.waitForFunction(
    () => {
      const api = (window as { __HOLLOW_HEARTH__?: { getPerfStats(): { drawCalls: number } } })
        .__HOLLOW_HEARTH__;
      if (!api) return false;
      const perf = api.getPerfStats();
      return typeof perf.drawCalls === 'number' && perf.drawCalls > 0;
    },
    { timeout: 20_000 },
  );
  // Let 2 animation frames settle for crisp WebGL presentation
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
}

export async function saveVerificationScreenshot(page: Page, fileName: string): Promise<string | null> {
  const dir = process.env.HH_SCREENSHOT_DIR;
  if (!dir) return null;
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, fileName);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await page.screenshot({ path: target, fullPage: false });
  return target;
}
