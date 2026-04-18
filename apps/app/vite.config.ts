import { resolve } from 'node:path';
import { cloudflare } from '@cloudflare/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/**
 * Single build: React SPA (`src/`) + Cloudflare Worker (`worker/`) produced
 * side-by-side. The `@cloudflare/vite-plugin` bundles the Worker using
 * `wrangler.toml`'s `main`; Vite compiles the client normally. `vite dev`
 * runs both together — requests route through Miniflare, the Worker falls
 * back to the SPA for unknown paths via the ASSETS binding.
 */
export default defineConfig({
  plugins: [cloudflare(), tailwindcss(), react()],
  resolve: {
    alias: {
      '@': resolve(__dirname, './src'),
      '@shared': resolve(__dirname, './shared'),
      '@db': resolve(__dirname, './worker/db'),
    },
  },
  server: {
    port: 5173,
  },
});
