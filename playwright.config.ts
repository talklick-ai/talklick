import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests. The workflow is:
 *
 *   1. `pnpm db:reset` rebuilds schema + platform seed + test fixtures
 *      (alice / bob / carol / dave / eve with password `password123`,
 *      a triangle of friendships, two pending friend requests, three
 *      owned agents, and a handful of realistic conversations).
 *   2. `global-setup.ts` pre-authenticates each test user by POSTing to
 *      Better Auth, storing one cookie state per user under `e2e/.auth/`.
 *   3. Each spec chooses its actor by extending the `test` fixture to
 *      load the corresponding `storageState`.
 *
 * Specs assume the fixtures exist. For a clean run:
 *
 *   pnpm db:reset && pnpm test:e2e
 *
 * Dev-only — refuses to run against production (see `global-setup`).
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: /.*\.spec\.ts/,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'e2e/.report' }]],
  outputDir: 'e2e/.artifacts',

  // `package.json` sets `"type": "module"`, so `require.resolve` doesn't
  // exist here. `fileURLToPath(import.meta.resolve(...))` is the ESM
  // equivalent Playwright accepts for `globalSetup`.
  globalSetup: fileURLToPath(import.meta.resolve('./e2e/global-setup.ts')),

  use: {
    baseURL: 'http://localhost:5173',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },

  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],

  webServer: {
    command: 'pnpm dev',
    url: 'http://localhost:5173',
    reuseExistingServer: true,
    timeout: 120_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
