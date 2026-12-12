import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 60000,
  use: {
    baseURL: 'http://127.0.0.1:5174',
    viewport: { width: 1440, height: 1000 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: {
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        '--autoplay-policy=no-user-gesture-required',
      ],
    },
  },
  webServer: [
    {
      command: 'npx tsx tests/support/e2e-server.ts',
      url: 'http://127.0.0.1:3002/api/health',
      reuseExistingServer: !process.env.CI,
      timeout: 30000,
    },
    {
      command: 'npx vite --config apps/web/vite.config.ts --port 5174 --bypass-lock',
      url: 'http://127.0.0.1:5174',
      env: { API_PROXY: 'http://127.0.0.1:3002' },
      reuseExistingServer: !process.env.CI,
      timeout: 30000,
    },
  ],
});
