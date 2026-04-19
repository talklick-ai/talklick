import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

/**
 * Dedicated vitest config for the live E2E suite. The root
 * `vitest.config.ts` excludes `*.real.test.ts` so `pnpm test` stays
 * CI-safe; this config flips that — runs only `e2e.real.test.ts`, with
 * the aliases that let the file resolve `@shared/*` and `@/*` if needed.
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
    include: ['packages/adapter-openclaw/src/e2e.real.test.ts'],
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
});
