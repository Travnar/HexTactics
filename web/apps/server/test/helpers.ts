// A real server on port 0 and `ws` clients that speak the wire codec. Every server and client a test opens is closed
// by `TestServer.close()`, so vitest exits cleanly.
import { randomBytes } from 'node:crypto';
import { GreedyAgent } from '@shackle/ai';
import {
  type OnlineClientMessage, type OnlineServerMessage, PROTOCOL_VERSION, decode, encode, seatToAct,
} from '@shackle/protocol';
import { type PlayerId, isEliminated } from '@shackle/rules';
import WebSocket from 'ws';
import type { Timers } from '../src/matchHost';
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
  /** Calls `handler` with every message received from now on; returns the unsubscribe function. */
  onMessage(handler: (m: OnlineServerMessage) => void): () => void;
  /** Resolves when the socket has closed. */
  readonly closed: Promise<void>;
  readonly isOpen: () => boolean;
  close(): void;
};

export type TestServer = {
  readonly port: number;
  readonly url: string;
  readonly registry: RoomRegistry;
  /**
   * The server's clock: starts at 1,000,000 and only moves with `advance`. With `manualTimers` the match's timers run on
   * it too: `advance` runs every timer that falls due (in order, including ones set meanwhile).
   */
  readonly clock: { now(): number; advance(ms: number): void };
  /** A socket that has said nothing yet. */
  open(): Promise<TestClient>;
  /** A socket that said hello as `name` (with `token`, or a fresh random one) and got `welcome`. */
  connect(name: string, token?: string): Promise<TestClient>;
  close(): Promise<void>;
};

export const randomToken = (): string => randomBytes(16).toString('hex');

export type TestServerOptions = {
  readonly staticDir?: string | null;
  readonly random?: () => number;
  /** The match's timers run on the test clock (see `clock`) instead of real time. */
  readonly manualTimers?: boolean;
  /** The computer's least think time (AI_MIN_THINK_MS by default); 0 makes a whole match quick. */
  readonly minThinkMs?: number;
  /** The pause before a computer's turn-draft pick (DRAFT_PICK_MS by default). */
  readonly draftPickMs?: number;
};

export async function startTestServer(opts: TestServerOptions = {}): Promise<TestServer> {
  let t = 1_000_000;
  let seq = 0;
  const due: { at: number; seq: number; fn: () => void }[] = [];
  const advance = (ms: number): void => {
    const target = t + ms;
    for (;;) {
      const next = due.filter((x) => x.at <= target).sort((a, b) => a.at - b.at || a.seq - b.seq)[0];
      if (next === undefined) break;
      due.splice(due.indexOf(next), 1);
      t = Math.max(t, next.at);
      next.fn();
    }
    t = target;
  };
  const clock = { now: () => t, advance };
  const timers: Timers = {
    now: clock.now,
    after: (ms, fn) => {
      const entry = { at: t + Math.max(0, ms), seq: seq++, fn };
      due.push(entry);
      return () => {
        const i = due.indexOf(entry);
        if (i >= 0) due.splice(i, 1);
      };
    },
  };
  const server = await createServer({
    port: 0,
    staticDir: opts.staticDir ?? null,
    now: clock.now,
    sweepIntervalMs: 0,
    ...(opts.random === undefined ? {} : { random: opts.random }),
    match: {
      ...(opts.manualTimers === true ? { timers } : {}),
      ...(opts.minThinkMs === undefined ? {} : { minThinkMs: opts.minThinkMs }),
      ...(opts.draftPickMs === undefined ? {} : { draftPickMs: opts.draftPickMs }),
    },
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
  const handlers = new Set<(m: OnlineServerMessage) => void>();
  ws.on('message', (data) => {
    const m = decode<OnlineServerMessage>(data.toString());
    received.push(m);
    for (const h of [...handlers]) h(m);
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
    onMessage: (h) => {
      handlers.add(h);
      return () => void handlers.delete(h);
    },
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

/**
 * Headless players: each client answers its own seat with a `GreedyAgent` decided from its own `view`, and sends
 * `playbackDone` for every `match` message. Call it before the match starts. Resolves once every client has been sent
 * a Game over view; rejects on an `error` message or after `timeoutMs`.
 */
export function playToEnd(clients: readonly TestClient[], timeoutMs = 60_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = new Set<TestClient>();
    const stops: (() => void)[] = [];
    const finish = (e?: Error): void => {
      clearTimeout(timer);
      for (const stop of stops) stop();
      if (e === undefined) resolve();
      else reject(e);
    };
    const timer = setTimeout(() => finish(new Error(`no Game over within ${timeoutMs} ms`)), timeoutMs);
    for (const c of clients) {
      let seat: PlayerId | null = null;
      let agent: GreedyAgent | null = null;
      stops.push(c.onMessage((m) => {
        if (m.kind === 'matchStart') {
          seat = m.yourSeat;
          agent = new GreedyAgent(BigInt(m.gameId) * 10n + BigInt(seat ?? 0));
          done.delete(c);
          return;
        }
        if (m.kind === 'error') return finish(new Error(`error message: ${m.message}`));
        if (m.kind !== 'match') return;
        c.send({ kind: 'playbackDone', gameId: m.gameId });
        const v = m.view;
        if (v.phase === 'GameOver') {
          done.add(c);
          if (clients.every((x) => done.has(x))) finish();
          return;
        }
        if (seat === null || agent === null) return;
        const mine = v.phase === 'AssignOrders'
          ? !isEliminated(v, seat) && !v.orders.has(seat)
          : seatToAct(v) === seat;
        if (mine) c.send({ kind: 'command', gameId: m.gameId, command: agent.decide(v, seat) });
      }));
    }
  });
}
