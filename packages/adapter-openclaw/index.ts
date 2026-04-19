// OpenClaw third-party plugin entry. This file exists at the package root
// because OpenClaw's discovery scanner looks for an `index.ts` adjacent to
// `openclaw.plugin.json` when loading installed extensions. The actual
// implementation lives under `./src/` for conventional source-layout clarity.
export { default } from './src/index';
