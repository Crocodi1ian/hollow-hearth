import { defineConfig, devices } from '@playwright/test';

const isCI = Boolean(process.env.CI);
const isWindows = process.platform === 'win32';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: {
    timeout: 10_000,
  },
  retries: isCI ? 1 : 0,
  workers: isCI ? 1 : 2,
  reporter: isCI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chrome-webgl-a11y',
      use: {
        ...devices['Desktop Chrome'],
        // Uses installed local Google Chrome on Windows; bundled Chromium in Linux/CI
        channel: !isCI && isWindows ? 'chrome' : undefined,
        headless: true,
        launchOptions: {
          args: isCI
            ? [
                '--use-gl=angle',
                '--use-angle=swiftshader',
                '--enable-unsafe-swiftshader',
                '--ignore-gpu-blocklist',
                '--disable-dev-shm-usage',
              ]
            : ['--ignore-gpu-blocklist'],
        },
      },
    },
  ],
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4173',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !isCI,
    timeout: 30_000,
  },
});
