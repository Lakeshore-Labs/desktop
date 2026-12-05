import { defineConfig } from '@playwright/test'

// The tests start their own server and never use one already on the port: it may be another checkout's.
export default defineConfig({
  testDir: import.meta.dirname,
  // The clock in the bar is written in the browser's locale and zone, so both are fixed for the screenshots.
  use: { baseURL: 'http://localhost:5395', viewport: { width: 1400, height: 860 }, locale: 'en-US', timezoneId: 'UTC' },
  // A screenshot differs when a pixel's color does by more than this; the default, 0.2, let a text color change pass.
  expect: { toHaveScreenshot: { threshold: 0.05 } },
  webServer: { command: 'vite --config e2e/vite.config.ts', url: 'http://localhost:5395', reuseExistingServer: false, cwd: `${import.meta.dirname}/..` },
})
