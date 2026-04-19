import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

/**
 * Single Vitest suite covering both the Worker (worker/) and the SPA
 * (src/). Per-file environment is selected via `// @vitest-environment`
 * pragmas — worker tests run under `node`, React component tests under
 * `happy-dom`.
 */
export default defineConfig({
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
      '@shared': resolve(__dirname, 'shared'),
    },
  },
  test: {
    environment: 'node',
    include: [
      'worker/**/*.test.ts',
      'src/**/*.test.{ts,tsx}',
      'shared/**/*.test.ts',
      'packages/*/src/**/*.test.ts',
    ],
    // `*.real.test.ts` hits a real live stack (OpenClaw Gateway + dev
    // worker + real model) and is gated by `TALKLICK_E2E=1` in the test
    // body itself. Keep it out of the default `pnpm test` entry.
    // `gateway.live.test.ts` stays in-scope — it uses a mock `ws` server
    // and is CI-safe.
    exclude: ['node_modules/**', 'dist/**', 'packages/*/src/**/*.real.test.ts'],
  },
});
