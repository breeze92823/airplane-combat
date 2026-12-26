import { defineConfig } from 'vite'

// Tells the page it runs locally, the way Bloxity tells a hosted page (src/env.js reads it). Only
// the dev server injects it; builds never carry it.
const LOCAL_ENV = {
  env: 'local',
  apiUrl: 'http://localhost:4000',
  playUrl: 'http://localhost:2567',
  portalUrl: 'http://localhost:3000',
  staticUrl: 'https://static.bloxity.io',
}

// Relative asset paths so the zipped dist/ runs from any Bloxity host path.
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
  optimizeDeps: { esbuildOptions: { target: 'es2022' } },
  plugins: [
    {
      name: 'bloxity-local-env',
      apply: 'serve',
      transformIndexHtml: () => [{ tag: 'script', children: `window.BLOXITY_ENV = ${JSON.stringify(LOCAL_ENV)}`, injectTo: 'head-prepend' }],
    },
  ],
})
