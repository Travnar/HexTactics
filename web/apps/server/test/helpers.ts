// A real server on port 0 and `ws` clients that speak the wire codec. Every server and client a test opens is closed
// by `TestServer.close()`, so vitest exits cleanly.
import { randomBytes } from 'node:crypto';
import { GreedyAgent } from '@shackle/ai';
import {
  type LobbyAction, type OnlineClientMessage, type OnlineServerMessage, PROTOCOL_VERSION, type RoomInfo, decode, encode, seatToAct,
} from '@shackle/protocol';
import { type Command, type MatchRules, type PlayerId, isEliminated } from '@shackle/rules';
import WebSocket from 'ws';
import type { ServerLimits } from '../src/limits';
import type { Timers } from '../src/matchHost';
import { type RoomRegistry, createServer } from '../src/server';

type Kind = OnlineServerMessage['kind'];
export type Of<K extends Kind> = Extract<OnlineServerMessage, { kind: K }>;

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
  /** Every frame received so far, as the text that came over the wire. */
  frames(): readonly string[];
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
  readonly clock: { now(): number; advance(ms: number): void; /** Timers set and not yet run or cancelled. */ pending(): number };
  /** A socket that has said nothing yet. */
  open(headers?: Record<string, string>): Promise<TestClient>;
  /** A socket that said hello as `name` (with `token`, or a fresh random one) and got `welcome`. */
  connect(name: string, token?: string, headers?: Record<string, string>): Promise<TestClient>;
  /** One server heartbeat tick, by hand. */
  beat(): void;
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
  /** The server's ping interval (0, no heartbeat, by default in tests). */
  readonly heartbeatMs?: number;
  /** How long a socket may go without saying hello (0, no limit, by default in tests). */
  readonly helloTimeoutMs?: number;
  /** The address to listen on (every interface by default). */
  readonly host?: string;
  /** Pages besides the server's own whose sockets are taken. */
  readonly allowedOrigins?: readonly string[];
  /** Addresses come from `CF-Connecting-IP`. */
  readonly behindTunnel?: boolean;
  /** Per-address and server-wide limits. */
  readonly limits?: Partial<ServerLimits>;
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
  const clock = { now: () => t, advance, pending: () => due.length };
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
    heartbeatMs: opts.heartbeatMs ?? 0,
    helloTimeoutMs: opts.helloTimeoutMs ?? 0,
    ...(opts.host === undefined ? {} : { host: opts.host }),
    ...(opts.allowedOrigins === undefined ? {} : { allowedOrigins: opts.allowedOrigins }),
    ...(opts.behindTunnel === undefined ? {} : { behindTunnel: opts.behindTunnel }),
    ...(opts.limits === undefined ? {} : { limits: opts.limits }),
    ...(opts.random === undefined ? {} : { random: opts.random }),
    match: {
      ...(opts.manualTimers === true ? { timers } : {}),
      ...(opts.minThinkMs === undefined ? {} : { minThinkMs: opts.minThinkMs }),
      ...(opts.draftPickMs === undefined ? {} : { draftPickMs: opts.draftPickMs }),
    },
  });
  const url = `ws://127.0.0.1:${server.port}/ws`;
  const clients: TestClient[] = [];

  const open = async (headers?: Record<string, string>): Promise<TestClient> => {
    const c = await openClient(url, headers);
    clients.push(c);
    return c;
  };
  const connect = async (name: string, token: string = randomToken(), headers?: Record<string, string>): Promise<TestClient> => {
    const c = await open(headers);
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
  return { port: server.port, url, registry: server.registry, clock, open, connect, beat: server.beat, close };
}

function openClient(url: string, headers?: Record<string, string>): Promise<TestClient> {
  const ws = new WebSocket(url, headers === undefined ? undefined : { headers });
  const received: OnlineServerMessage[] = [];
  const frames: string[] = [];
  const taken = new Set<number>();
  const waiters: (() => void)[] = [];
  const handlers = new Set<(m: OnlineServerMessage) => void>();
  ws.on('message', (data) => {
    const text = data.toString();
    frames.push(text);
    const m = decode<OnlineServerMessage>(text);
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
    frames: () => frames,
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
 * One headless player: it answers its own seat with a `GreedyAgent` decided from its own `view`, and sends
 * `playbackDone` for every `match` message. The seat comes from each `matchStart` (a rejoin's or a rematch's too).
 * `onGameOver` is called on each Game over view, `onError` on an `error` message. Returns the stop function.
 */
export function autoPlay(c: TestClient, on: { onGameOver?: () => void; onError?: (message: string) => void } = {}): () => void {
  let seat: PlayerId | null = null;
  let agent: GreedyAgent | null = null;
  return c.onMessage((m) => {
    if (m.kind === 'matchStart') {
      seat = m.yourSeat;
      agent = new GreedyAgent(BigInt(m.gameId) * 10n + BigInt(seat ?? 0));
      return;
    }
    if (m.kind === 'error') return on.onError?.(m.message);
    if (m.kind !== 'match') return;
    c.send({ kind: 'playbackDone', gameId: m.gameId });
    const v = m.view;
    if (v.phase === 'GameOver') return on.onGameOver?.();
    if (seat === null || agent === null) return;
    const mine = v.phase === 'AssignOrders'
      ? !isEliminated(v, seat) && !v.orders.has(seat)
      : seatToAct(v) === seat;
    if (mine) c.send({ kind: 'command', gameId: m.gameId, command: agent.decide(v, seat) });
  });
}

/**
 * Headless players (`autoPlay` for each client). Call it before the match starts. Resolves once every client has been
 * sent a Game over view; rejects on an `error` message or after `timeoutMs`.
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
      stops.push(c.onMessage((m) => { if (m.kind === 'matchStart') done.delete(c); }));
      stops.push(autoPlay(c, {
        onError: (message) => finish(new Error(`error message: ${message}`)),
        onGameOver: () => {
          done.add(c);
          if (clients.every((x) => done.has(x))) finish();
        },
      }));
    }
  });
}

// ---------- a table of players, for match tests ----------

/** Lets messages in flight arrive. */
export const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 60));
export const ARMY = ['warden_halveth', 'chainspeaker_orra'];
export const orders = (seat: number, ids: readonly string[] = ['warden_halveth', 'warden_halveth', 'chainspeaker_orra']): Command =>
  ({ type: 'AssignOrders', player: seat, unitIds: ids.map((id) => `${seat}:${id}`), feint: null });

export const of = <K extends OnlineServerMessage['kind']>(c: TestClient, kind: K): Of<K>[] =>
  c.all().filter((m): m is Of<K> => m.kind === kind);
export const last = <T>(xs: readonly T[]): T => xs[xs.length - 1] as T;
export const room = (c: TestClient): RoomInfo => last(of(c, 'room')).room;
export const matches = (c: TestClient, gameId: number): Of<'match'>[] => of(c, 'match').filter((m) => m.gameId === gameId);

export async function act(c: TestClient, action: LobbyAction): Promise<void> {
  c.send({ kind: 'lobby', action });
  await settle();
}

export type Table = { host: TestClient; guests: TestClient[]; humans: TestClient[]; code: string };

/**
 * A room on ridge: the host in seat 0, `guests` humans in seats 1.., then `computers` computer seats; every other seat
 * closed. Every human has an army and is ready, unless `ready` is false.
 */
export async function table(s: TestServer, o: { guests: number; computers: number; rules?: MatchRules; ready?: boolean }): Promise<Table> {
  const host = await s.connect('Ana');
  host.send({ kind: 'createRoom', mapId: 'ridge' });
  const code = (await host.next('room')).room.code;
  if (o.rules !== undefined) await act(host, { kind: 'setRules', rules: o.rules });
  for (let i = 1; i < 8; i++) {
    const seatKind = i <= o.guests ? 'Open' : i <= o.guests + o.computers ? 'Computer' : 'Closed';
    host.send({ kind: 'lobby', action: { kind: 'setKind', seat: i, seatKind } });
  }
  await settle();
  const guests: TestClient[] = [];
  for (let i = 0; i < o.guests; i++) {
    const g = await s.connect(['Ben', 'Cy', 'Di'][i] as string);
    g.send({ kind: 'joinRoom', code });
    await g.next('room');
    guests.push(g);
  }
  const humans = [host, ...guests];
  if (o.ready !== false)
    for (const h of humans) {
      h.send({ kind: 'lobby', action: { kind: 'setArmy', cardIds: ARMY } });
      h.send({ kind: 'lobby', action: { kind: 'setReady', ready: true } });
    }
  await settle();
  return { host, guests, humans, code };
}

/** The host starts the match; resolves with every human's `matchStart`. */
export async function startMatch(t: Table): Promise<Of<'matchStart'>[]> {
  t.host.send({ kind: 'lobby', action: { kind: 'startMatch' } });
  return Promise.all(t.humans.map((h) => h.next('matchStart')));
}

