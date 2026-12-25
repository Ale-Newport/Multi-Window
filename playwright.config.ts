import { defineConfig } from '@playwright/test';

const PORT = 4173;
const mac = process.platform === 'darwin' && !process.env.SOFTWARE_GL;
const only = (...names: string[]) => names.map((n) => `**/${n}.spec.ts`);

/** Full browsers, whose windows have real positions on a virtual 1600 × 1000 screen. */
const desktop = (channel: string) => ({
  name: channel,
  use: {
    browserName: 'chromium' as const,
    channel,
    viewport: null,
    launchOptions: { args: ['--screen-info={1600x1000}', '--enable-gpu', mac ? '--use-angle=metal' : '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] },
  },
});

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  workers: process.env.CI ? 1 : 4,
  retries: process.env.CI ? 2 : 0,
  timeout: process.env.CI ? 180_000 : 30_000,
  expect: { timeout: process.env.CI ? 20_000 : 8000 },
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: `http://localhost:${PORT}/Multi-Window/`, trace: 'retain-on-failure' },
  // The production build, under the same sub-path as on GitHub Pages.
  webServer: {
    command: `npx vite build --logLevel warn && npx vite preview --base /Multi-Window/ --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/Multi-Window/`,
    reuseExistingServer: !process.env.CI,
  },
  projects: [
    desktop('chromium'),
    // Installed browsers, on request: BRANDED=1 npm run test:e2e -- --project=chrome
    ...(process.env.BRANDED ? [desktop('chrome'), desktop('msedge')] : []),
    { name: 'firefox', testMatch: only('start', 'solo', 'together'), use: { browserName: 'firefox' } },
    { name: 'webkit', testMatch: only('start', 'solo', 'together'), use: { browserName: 'webkit' } },
  ],
});
