// A real server on port 0 and `ws` clients that speak the wire codec. Every server and client a test opens is closed
// by `TestServer.close()`, so vitest exits cleanly.
import { randomBytes } from 'node:crypto';
import { type OnlineClientMessage, type OnlineServerMessage, PROTOCOL_VERSION, decode, encode } from '@shackle/protocol';
import WebSocket from 'ws';
import { type RoomRegistry, createServer } from '../src/server';

type Kind = OnlineServerMessage['kind'];
type Of<K extends Kind> = Extract<OnlineServerMessage, { kind: K }>;

export type TestClient = {
  readonly ws: WebSocket;
  /** The browser id it said hello with ('' if it hasn't). */
  token: string;
  send(m: OnlineClientMessage | Record<string, unknown>): void;
  /** Sends text as is (for malformed or oversized frames). */
  sendRaw(text: string): void;
  /** The first message of this kind not taken yet (waiting for it if needed). */
  next<K extends Kind>(kind: K, timeoutMs?: number): Promise<Of<K>>;
  /** Every message received so far, in order. */
  all(): readonly OnlineServerMessage[];
  /** Resolves when the socket has closed. */
  readonly closed: Promise<void>;
  readonly isOpen: () => boolean;
  close(): void;
};

export type TestServer = {
  readonly port: number;
  readonly url: string;
  readonly registry: RoomRegistry;
  /** The server's clock: starts at 1,000,000 and only moves with `advance`. */
  readonly clock: { now(): number; advance(ms: number): void };
  /** A socket that has said nothing yet. */
  open(): Promise<TestClient>;
  /** A socket that said hello as `name` (with `token`, or a fresh random one) and got `welcome`. */
  connect(name: string, token?: string): Promise<TestClient>;
  close(): Promise<void>;
};

export const randomToken = (): string => randomBytes(16).toString('hex');

export async function startTestServer(opts: { staticDir?: string | null; random?: () => number } = {}): Promise<TestServer> {
  let t = 1_000_000;
  const clock = { now: () => t, advance: (ms: number) => void (t += ms) };
  const server = await createServer({
    port: 0,
    staticDir: opts.staticDir ?? null,
    now: clock.now,
    sweepIntervalMs: 0,
    ...(opts.random === undefined ? {} : { random: opts.random }),
  });
  const url = `ws://127.0.0.1:${server.port}/ws`;
  const clients: TestClient[] = [];

  const open = async (): Promise<TestClient> => {
    const c = await openClient(url);
    clients.push(c);
    return c;
  };
  const connect = async (name: string, token: string = randomToken()): Promise<TestClient> => {
    const c = await open();
    c.token = token;
    c.send({ kind: 'hello', protocol: PROTOCOL_VERSION, name, token });
    await c.next('welcome');
    return c;
  };
  const close = async (): Promise<void> => {
    for (const c of clients) c.ws.terminate();
    await Promise.all(clients.map((c) => c.closed));
    await server.close();
  };
  return { port: server.port, url, registry: server.registry, clock, open, connect, close };
}

function openClient(url: string): Promise<TestClient> {
  const ws = new WebSocket(url);
  const received: OnlineServerMessage[] = [];
  const taken = new Set<number>();
  const waiters: (() => void)[] = [];
  ws.on('message', (data) => {
    received.push(decode<OnlineServerMessage>(data.toString()));
    for (const w of waiters.splice(0)) w();
  });
  const closed = new Promise<void>((resolve) => ws.once('close', () => {
    resolve();
    for (const w of waiters.splice(0)) w();
  }));
  const client: TestClient = {
    ws,
    token: '',
    send: (m) => ws.send(encode(m)),
    sendRaw: (text) => ws.send(text),
    all: () => received,
    closed,
    isOpen: () => ws.readyState === WebSocket.OPEN,
    close: () => ws.close(),
    next<K extends Kind>(kind: K, timeoutMs = 2000): Promise<Of<K>> {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`no '${kind}' message within ${timeoutMs} ms; got ${JSON.stringify(received.map((m) => m.kind))}`)), timeoutMs);
        const look = (): void => {
          const i = received.findIndex((m, j) => m.kind === kind && !taken.has(j));
          if (i >= 0) {
            taken.add(i);
            clearTimeout(timer);
            resolve(received[i] as Of<K>);
          } else if (ws.readyState === WebSocket.CLOSED) {
            clearTimeout(timer);
            reject(new Error(`socket closed before a '${kind}' message; got ${JSON.stringify(received.map((m) => m.kind))}`));
          } else waiters.push(look);
        };
        look();
      });
    },
  };
  return new Promise((resolve, reject) => {
    ws.once('open', () => resolve(client));
    ws.once('error', reject);
  });
}
