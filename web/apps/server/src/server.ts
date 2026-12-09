// The one Node process: http for the built client (and the /r/<code> links), WebSockets at /ws, the rooms in memory.
import { createReadStream, statSync } from 'node:fs';
import { type IncomingMessage, type ServerResponse, createServer as createHttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, resolve, sep } from 'node:path';
import { WebSocketServer } from 'ws';
import { Connection, MAX_MESSAGE_BYTES } from './connection';
import { loadGameData } from './data';
import { DEFAULT_MATCH_ENV, type MatchEnv, type Timers } from './matchHost';
import { RoomRegistry, cryptoRandom } from './rooms';

export { RoomRegistry } from './rooms';
export { Room, type Member } from './room';

export type ServerOptions = {
  readonly port: number;
  /** The built client; null serves no files (every GET is 404). */
  readonly staticDir: string | null;
  readonly now?: () => number;
  /** A uniform random in [0, 1) for room codes; `crypto.getRandomValues` by default. */
  readonly random?: () => number;
  /** How often `registry.sweep()` runs (default a minute); 0 runs no timer, and tests sweep themselves. */
  readonly sweepIntervalMs?: number;
  /**
   * The matches' and turn drafts' clock and timers (real time by default) and pace (AI_MIN_THINK_MS, CATCH_UP_MAX_MS,
   * DRAFT_PICK_MS by default), so tests needn't wait.
   */
  readonly match?: {
    readonly timers?: Timers; readonly minThinkMs?: number; readonly catchUpMaxMs?: number; readonly draftPickMs?: number;
  };
};

export type RunningServer = { readonly port: number; close(): Promise<void>; readonly registry: RoomRegistry };

export const SWEEP_INTERVAL_MS = 60_000;

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.ogg': 'audio/ogg',
  '.ttf': 'font/ttf',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
};

export async function createServer(opts: ServerOptions): Promise<RunningServer> {
  loadGameData(); // a missing or corrupt data file fails here, at startup, not inside a message handler
  const now = opts.now ?? Date.now;
  const m = opts.match ?? {};
  const env: MatchEnv = {
    timers: m.timers ?? DEFAULT_MATCH_ENV.timers,
    pacing: {
      minThinkMs: m.minThinkMs ?? DEFAULT_MATCH_ENV.pacing.minThinkMs,
      catchUpMaxMs: m.catchUpMaxMs ?? DEFAULT_MATCH_ENV.pacing.catchUpMaxMs,
      draftPickMs: m.draftPickMs ?? DEFAULT_MATCH_ENV.pacing.draftPickMs,
    },
  };
  const registry = new RoomRegistry(now, opts.random ?? cryptoRandom, env);
  const staticDir = opts.staticDir === null ? null : resolve(opts.staticDir);

  const http = createHttpServer((req, res) => serveStatic(staticDir, req, res));
  // Frames a little over the limit still arrive, so the connection can say goodbye; far larger ones are cut off by ws.
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4 * MAX_MESSAGE_BYTES });
  let ids = 0;
  const ctx = { registry, now, nextId: () => ++ids };
  wss.on('connection', (ws) => new Connection(ws, ctx));
  http.on('upgrade', (req, socket, head) => {
    if (new URL(req.url ?? '/', 'http://x').pathname !== '/ws') return void socket.destroy();
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  const interval = opts.sweepIntervalMs ?? SWEEP_INTERVAL_MS;
  const timer = interval > 0 ? setInterval(() => registry.sweep(), interval) : null;
  timer?.unref();

  await new Promise<void>((ok, fail) => {
    http.once('error', fail);
    http.listen(opts.port, () => ok());
  });
  const port = (http.address() as AddressInfo).port;

  const close = async (): Promise<void> => {
    if (timer !== null) clearInterval(timer);
    registry.closeAll();
    for (const ws of wss.clients) ws.terminate();
    await new Promise<void>((ok) => wss.close(() => ok()));
    http.closeAllConnections();
    await new Promise<void>((ok) => http.close(() => ok()));
  };
  return { port, close, registry };
}

function serveStatic(dir: string | null, req: IncomingMessage, res: ServerResponse): void {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  if (dir === null) return notFound(res);
  let path: string;
  try {
    path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
  } catch {
    return notFound(res);
  }
  if (path.includes('\0')) return notFound(res);
  const index = resolve(dir, 'index.html');
  const file = resolve(dir, `.${path}`);
  if (file !== dir && !file.startsWith(dir + sep)) return notFound(res);

  const fallback = path.startsWith('/r/') || extname(path) === '';
  if (isFile(file)) return sendFile(req, res, file);
  if (fallback && isFile(index)) return sendFile(req, res, index);
  notFound(res);
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function sendFile(req: IncomingMessage, res: ServerResponse, file: string): void {
  const ext = extname(file).toLowerCase();
  const headers: Record<string, string> = { 'Content-Type': CONTENT_TYPES[ext] ?? 'application/octet-stream' };
  if (ext === '.html') headers['Cache-Control'] = 'no-cache';
  res.writeHead(200, headers);
  if (req.method === 'HEAD') return void res.end();
  createReadStream(file)
    .on('error', () => res.destroy())
    .pipe(res);
}

function notFound(res: ServerResponse): void {
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
}
