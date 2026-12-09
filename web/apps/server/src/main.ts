// Starts the server: PORT (default 8787, where the client's Vite dev proxy sends /ws) and STATIC_DIR (default the
// built client, apps/client/dist, when it has been built; otherwise only /ws is served, as under `npm run dev:online`).
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from './server';

const port = Number(process.env.PORT ?? 8787);
const built = fileURLToPath(new URL('../../client/dist/', import.meta.url));
const staticDir = process.env.STATIC_DIR ?? (existsSync(built) ? built : null);

const server = await createServer({ port, staticDir });
console.log(staticDir === null
  ? `Shackle server on port ${server.port} (rooms only at /ws: no built client to serve)`
  : `Shackle server: open http://localhost:${server.port} (files from ${staticDir})`);

const stop = (): void => void server.close().then(() => process.exit(0));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
