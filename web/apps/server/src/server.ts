// The one Node process: http for the built client (and the /r/<code> links), WebSockets at /ws, the rooms in memory.
import { createReadStream, statSync } from 'node:fs';
import { type IncomingMessage, type ServerResponse, createServer as createHttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import { extname, resolve, sep } from 'node:path';
import { encode } from '@shackle/protocol';
import { type WebSocket, WebSocketServer } from 'ws';
import { CODE_WINDOW_MS, Connection, HELLO_TIMEOUT_MS, MAX_MESSAGE_BYTES, TOO_MANY_CONNECTIONS } from './connection';
import { loadGameData } from './data';
import { DEFAULT_LIMITS, type ServerLimits, Tally, WrongCodes, clientAddress, originAllowed } from './limits';
import { DEFAULT_MATCH_ENV, type MatchEnv, type Timers } from './matchHost';
import { RoomRegistry, cryptoRandom } from './rooms';

export { RoomRegistry } from './rooms';
export { Room, type Member } from './room';

export type ServerOptions = {
  readonly port: number;
  /** The built client; null serves no files (every GET is 404). */
  readonly staticDir: string | null;
  /** The address to listen on; every interface by default. */
  readonly host?: string;
  /** Web pages other than the server's own whose sockets are taken (full URLs; only their origins count). */
  readonly allowedOrigins?: readonly string[];
  /** Sits behind the tunnel: addresses come from `CF-Connecting-IP` (else from the socket, which is cloudflared's). */
  readonly behindTunnel?: boolean;
  /** Per-address and server-wide limits (DEFAULT_LIMITS for what isn't given). */
  readonly limits?: Partial<ServerLimits>;
  readonly now?: () => number;
  /** A uniform random in [0, 1) for room codes; `crypto.getRandomValues` by default. */
  readonly random?: () => number;
  /** How often `registry.sweep()` runs (default a minute); 0 runs no timer, and tests sweep themselves. */
  readonly sweepIntervalMs?: number;
  /**
   * How often every socket is pinged (HEARTBEAT_MS by default); one that hasn't answered the last ping by the next is
   * cut off, and drops out as if it had closed. 0: no heartbeat.
   */
  readonly heartbeatMs?: number;
  /** How long a socket may go without saying hello (HELLO_TIMEOUT_MS by default); 0: no limit. */
  readonly helloTimeoutMs?: number;
  /**
   * The matches' and turn drafts' clock and timers (real time by default) and pace (AI_MIN_THINK_MS, CATCH_UP_MAX_MS,
   * DRAFT_PICK_MS by default), so tests needn't wait.
   */
  readonly match?: {
    readonly timers?: Timers; readonly minThinkMs?: number; readonly catchUpMaxMs?: number; readonly draftPickMs?: number;
  };
};

export type RunningServer = {
  readonly port: number;
  /** The address it is bound to. */
  readonly address: string;
  close(): Promise<void>;
  readonly registry: RoomRegistry;
  /** One heartbeat tick now (what the `heartbeatMs` interval runs): cut off sockets silent since the last, ping the rest. */
  beat(): void;
};

export const SWEEP_INTERVAL_MS = 60_000;
/**
 * The ping interval. A half-open connection (a closed laptop, lost wifi) never fires `close`; it is cut off 15 to 30
 * seconds after it went silent, and its seat goes away like any drop.
 */
export const HEARTBEAT_MS = 15_000;
export { HELLO_TIMEOUT_MS };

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
  const allowedOrigins = opts.allowedOrigins ?? [];
  const staticDir = opts.staticDir === null ? null : resolve(opts.staticDir);

  const http = createHttpServer((req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    serveStatic(staticDir, req, res);
  });
  // Frames a little over the limit still arrive, so the connection can say goodbye; far larger ones are cut off by ws.
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4 * MAX_MESSAGE_BYTES });
  let ids = 0;
  const limits: ServerLimits = { ...DEFAULT_LIMITS, ...opts.limits };
  const behindTunnel = opts.behindTunnel === true;
  const sockets = new Tally(limits.socketsPerAddress);
  const ctx = {
    registry, now, nextId: () => ++ids, helloTimeoutMs: opts.helloTimeoutMs ?? HELLO_TIMEOUT_MS, after: env.timers.after,
    limits, wrongCodes: new WrongCodes(limits.wrongCodesPerAddress, CODE_WINDOW_MS),
  };
  const alive = new WeakMap<WebSocket, boolean>();
  wss.on('connection', (ws, req) => {
    alive.set(ws, true);
    ws.on('pong', () => alive.set(ws, true));
    const address = clientAddress(req, behindTunnel);
    // Only a counted socket gives its place back when it closes.
    if (!sockets.add(address)) {
      // No Connection will listen for this socket's errors (a bad or oversized frame), and an unhandled one would end the process.
      ws.on('error', () => ws.terminate());
      ws.send(encode({ kind: 'goodbye', reason: TOO_MANY_CONNECTIONS }));
      ws.close(1000);
      return;
    }
    ws.once('close', () => sockets.remove(address));
    new Connection(ws, ctx, address);
  });
  http.on('upgrade', (req, socket, head) => {
    if (new URL(req.url ?? '/', 'http://x').pathname !== '/ws') return void socket.destroy();
    if (!originAllowed(req.headers.origin, req.headers.host, allowedOrigins))
      return refuseUpgrade(socket);
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  const interval = opts.sweepIntervalMs ?? SWEEP_INTERVAL_MS;
  const sweep = (): void => {
    try {
      registry.sweep();
    } catch (e) {
      // A bug must not take the process down: this sweep is skipped, the next one runs.
      console.error('server error in the room sweep:', e instanceof Error ? e.message : 'unknown error');
    }
  };
  const timer = interval > 0 ? setInterval(sweep, interval) : null;
  timer?.unref();
  const beat = (): void => {
    for (const ws of wss.clients) {
      // `terminate` fires `close`, so the connection leaves (or drops out of a match) the usual way.
      if (alive.get(ws) === false) {
        ws.terminate();
        continue;
      }
      alive.set(ws, false);
      ws.ping();
    }
  };
  const beatMs = opts.heartbeatMs ?? HEARTBEAT_MS;
  const heartbeat = beatMs > 0 ? setInterval(beat, beatMs) : null;
  heartbeat?.unref();

  await new Promise<void>((ok, fail) => {
    http.once('error', fail);
    const done = (): void => ok();
    if (opts.host === undefined) http.listen(opts.port, done);
    else http.listen(opts.port, opts.host, done);
  });
  const bound = http.address() as AddressInfo;

  const close = async (): Promise<void> => {
    if (timer !== null) clearInterval(timer);
    if (heartbeat !== null) clearInterval(heartbeat);
    registry.closeAll();
    for (const ws of wss.clients) ws.terminate();
    await new Promise<void>((ok) => wss.close(() => ok()));
    http.closeAllConnections();
    await new Promise<void>((ok) => http.close(() => ok()));
  };
  return { port: bound.port, address: bound.address, close, registry, beat };
}

/**
 * Answers an upgrade with 403 and closes the socket, like ws's own refusals: a client that resets, or never reads
 * the answer to its end, must not crash the process (no 'error' listener) or leave the socket open.
 */
function refuseUpgrade(socket: Duplex): void {
  socket.on('error', () => socket.destroy());
  socket.once('finish', () => socket.destroy());
  socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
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
