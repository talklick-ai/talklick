import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

/**
 * Dedicated vitest config for the live E2E suite. The root
 * `vitest.config.ts` excludes `*.real.test.ts` so `pnpm test` stays
 * CI-safe; this config flips that — runs only `e2e.real.test.ts`.
 *
 * Invoked by `scripts/openclaw-e2e.sh` with `TALKLICK_E2E=1`.
 */
export default defineConfig({
  resolve: {
    alias: {
      '@': resolve(__dirname, '../../src'),
      '@shared': resolve(__dirname, '../../shared'),
    },
  },
  test: {
    environment: 'node',
    include: ['packages/openclaw/src/e2e.real.test.ts'],
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
});
