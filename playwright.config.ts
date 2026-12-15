import { defineConfig } from '@playwright/test';

// The tests work the app in a browser at a laptop's window size, with the in-memory
// stand-in for the Mac's files (src/lib/platform/browser.ts). On GitHub they run in
// WebKit, the engine closest to the one the Mac app uses; here, where only Chromium is
// installed, in Chromium. Tests of the project format run without a browser.
const browserName = process.env.CI ? 'webkit' : 'chromium';

export default defineConfig({
  testDir: 'tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:5199',
    browserName,
    viewport: { width: 1280, height: 760 },
    trace: 'off',
  },
  webServer: {
    command: 'npx vite --port 5199 --strictPort',
    url: 'http://localhost:5199',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
