// Starts the server: PORT (default 8787, where the client's Vite dev proxy sends /ws) and STATIC_DIR (default the
// built client, apps/client/dist).
import { fileURLToPath } from 'node:url';
import { createServer } from './server';

const port = Number(process.env.PORT ?? 8787);
const staticDir = process.env.STATIC_DIR ?? fileURLToPath(new URL('../../client/dist/', import.meta.url));

const server = await createServer({ port, staticDir });
console.log(`Shackle server on http://localhost:${server.port} (files from ${staticDir})`);

const stop = (): void => void server.close().then(() => process.exit(0));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
