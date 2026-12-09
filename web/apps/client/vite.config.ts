/// <reference types="vitest/config" />
import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [preact()],
  // The site's subfolder when hosted under one (GitHub Pages serves this repo at /HexTactics/); '/' locally.
  base: process.env.BASE_PATH ?? '/',
  // data.ts imports the game data from the repo's data/ folder (three levels up) with ?raw.
  // `/ws` goes to the Stage 4 server (`npm run server`, port 8787), so the dev page talks to it on its own host.
  server: { fs: { allow: ['..', '../../..'] }, proxy: { '/ws': { target: 'ws://localhost:8787', ws: true } } },
  worker: { format: 'es' },
  build: { target: 'es2022' },
  test: { name: 'client', environment: 'node', include: ['test/**/*.test.{ts,tsx}'] },
});
