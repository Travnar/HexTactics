// The online client and RemoteRoom. Two kinds of test:
//  - against the real server (`createServer` from apps/server on port 0, with `ws` sockets standing in for the
//    browser's WebSocket): connecting, rooms, a match fed through RemoteRoom into a MatchModel, and a real drop and
//    rejoin;
//  - against a scripted fake socket with fake timers: the reconnect policy (goodbye, close codes, backoff), the gameId
//    filter, spectators, draft picks and acks, where the exact message order and timing must be controlled.
// Every server and socket a test opens is closed by the end of the test.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type ClientMessage, type OnlineClientMessage, type OnlineServerMessage, PROTOCOL_VERSION, type RoomInfo, type ServerMessage,
  decode, encode,
} from '@shackle/protocol';
import { type Command, type GameState, DEFAULT_MATCH_RULES, type DraftSession, viewFor } from '@shackle/rules';
import WebSocket from 'ws';
import { flat, twoPlayer } from '../../../packages/rules/test/helpers/testGames';
import { createServer, type RunningServer } from '../../server/src/server';
import { MatchModel } from '../src/match/matchModel';
import { type IdentityStore, NAME_KEY, TOKEN_KEY, getName, getToken, nameOk, setName } from '../src/online/identity';
import { BACKOFF_MS, OnlineClient, type SocketCtor, type SocketLike, defaultServerUrl } from '../src/online/onlineClient';
import { LOBBY_DRAFT_ID, RemoteRoom } from '../src/online/remoteRoom';
import { InlineAiRunner } from '../src/room/aiRunner';
import { LocalRoom } from '../src/room/localRoom';
import { loadGameData, mapById } from '../src/data';

const ARMY = ['warden_halveth', 'chainspeaker_orra'];

function memoryStore(init: Record<string, string> = {}): IdentityStore & { data: Map<string, string> } {
  const data = new Map(Object.entries(init));
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

/** Polls `done` (real time) until it holds. */
async function until(done: () => boolean, what: string, ms = 10_000): Promise<void> {
  const end = Date.now() + ms;
  while (!done()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}

// ---------- identity ----------

describe('identity', () => {
  it('makes a 32 hex token, keeps it, and replaces a malformed one', () => {
    const store = memoryStore();
    const t = getToken(store);
    expect(t).toMatch(/^[0-9a-f]{32}$/);
    expect(store.data.get(TOKEN_KEY)).toBe(t);
    expect(getToken(store)).toBe(t);
    for (const bad of ['ABCDEF0123456789abcdef0123456789', 'abc', '', `${t}0`]) {
      store.data.set(TOKEN_KEY, bad);
      const again = getToken(store);
      expect(again).toMatch(/^[0-9a-f]{32}$/);
      expect(again).not.toBe(bad);
    }
  });

  it('tolerates no storage, or one that throws, with one token for the page', () => {
    const a = getToken(null);
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(getToken(null)).toBe(a);
    const throwing: IdentityStore = {
      getItem: () => { throw new Error('denied'); },
      setItem: () => { throw new Error('denied'); },
    };
    expect(getToken(throwing)).toBe(a);
    expect(getName(throwing)).toBeNull();
    expect(() => setName('Ana', throwing)).not.toThrow();
    // A working storage still gets its own token.
    expect(getToken(memoryStore())).not.toBe(a);
  });

  it('keeps the name, trimmed, and only a valid one', () => {
    const store = memoryStore();
    expect(getName(store)).toBeNull();
    setName('  Ana ', store);
    expect(store.data.get(NAME_KEY)).toBe('Ana');
    expect(getName(store)).toBe('Ana');
    store.data.set(NAME_KEY, 'x'.repeat(21));
    expect(getName(store)).toBeNull();
    // The rule is the protocol's (its own tests hold the full list): a hidden character is refused here too.
    store.data.set(NAME_KEY, 'Ana\u200f');
    expect(getName(store)).toBeNull();
    expect(nameOk('A\u200bna')).toBe(false);
    expect(nameOk(' Zoë ')).toBe(true);
  });
});

describe('defaultServerUrl', () => {
  it('uses ws or wss and the page host, at /ws', () => {
    expect(defaultServerUrl({ protocol: 'http:', host: 'localhost:5173' })).toBe('ws://localhost:5173/ws');
    expect(defaultServerUrl({ protocol: 'https:', host: 'example.org' })).toBe('wss://example.org/ws');
  });
});

// ---------- against the real server ----------

/** `ws` sockets as the browser's WebSocket; each one made is kept so a test can cut it off. */
function trackedSockets(): { Impl: SocketCtor; made: WebSocket[] } {
  const made: WebSocket[] = [];
  class Tracked extends WebSocket {
    constructor(url: string) {
      super(url);
      made.push(this);
    }
  }
  return { Impl: Tracked as unknown as SocketCtor, made };
}

describe('OnlineClient against the server', () => {
  let server: RunningServer;
  let url: string;
  const clients: OnlineClient[] = [];
  const sockets: WebSocket[][] = [];

  beforeEach(async () => {
    server = await createServer({ port: 0, staticDir: null, sweepIntervalMs: 0, heartbeatMs: 0, helloTimeoutMs: 0, match: { minThinkMs: 0 } });
    url = `ws://127.0.0.1:${server.port}/ws`;
  });

  afterEach(async () => {
    for (const c of clients.splice(0)) c.close();
    for (const s of sockets.splice(0).flat()) s.terminate();
    await server.close();
  });

  function client(store = memoryStore(), backoffMs: readonly number[] = [20]): OnlineClient {
    const t = trackedSockets();
    sockets.push(t.made);
    const c = new OnlineClient(url, { WebSocketImpl: t.Impl, storage: store, backoffMs });
    (c as unknown as { made: WebSocket[] }).made = t.made;
    clients.push(c);
    return c;
  }
  const madeOf = (c: OnlineClient): WebSocket[] => (c as unknown as { made: WebSocket[] }).made;

  /** A room on ridge with the host in seat 0 and a computer in seat 1 (every other seat closed), ready to start. */
  async function soloRoom(c: OnlineClient): Promise<RoomInfo> {
    await c.connect('Ana');
    const room = await c.createRoom('ridge');
    c.act({ kind: 'setKind', seat: 1, seatKind: 'Computer' });
    for (let i = 2; i < 8; i++) c.act({ kind: 'setKind', seat: i, seatKind: 'Closed' });
    c.act({ kind: 'setArmy', cardIds: ARMY });
    c.act({ kind: 'setReady', ready: true });
    await until(() => c.room?.lobby.lobby.seats[0]?.ready === true && c.room.lobby.lobby.seats[2]?.kind === 'Closed', 'the lobby set up');
    return room;
  }

  /** Plays every batch the model queues at once, as the match screen's playback would when it finishes. */
  function autoPlayback(model: MatchModel): () => void {
    return model.subscribe(() => queueMicrotask(() => { while (model.queue.length > 0) model.playbackFinished(); }));
  }

  it('connects, creates a room and receives its code', async () => {
    const c = client();
    const changes: string[] = [];
    c.subscribe(() => changes.push(c.status));
    expect(c.status).toBe('idle');
    await c.connect('Ana');
    expect(c.status).toBe('open');
    const room = await c.createRoom('ridge');
    expect(room.code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
    expect(c.room).toBe(room);
    expect(room.yourSeat).toBe(0);
    expect(room.hostSeat).toBe(0);
    expect(c.isHost).toBe(true);
    expect(changes).toContain('open');

    // A second browser joins by code (any case), and a wrong code is refused.
    const d = client();
    await d.connect('Ben');
    await expect(d.joinRoom('zzzzzz')).rejects.toThrow('No room has that code.');
    expect(d.lastRefusal).toBe('No room has that code.');
    const joined = await d.joinRoom(room.code.toLowerCase());
    expect(joined.code).toBe(room.code);
    expect(joined.yourSeat).toBe(1);
    expect(d.isHost).toBe(false);
    await until(() => c.room?.lobby.lobby.seats[1]?.name === 'Ben', 'the host to see Ben');

    // A lobby action a guest may not take is refused to it.
    d.act({ kind: 'setMap', mapId: 'emberfrost' });
    await until(() => d.lastRefusal !== null && d.lastRefusal !== 'No room has that code.', 'the refusal');
    expect(d.lastRefusal).toBe('Only the host can do that.');

    d.leaveRoom();
    expect(d.room).toBeNull();
    await until(() => c.room?.lobby.lobby.seats[1]?.name !== 'Ben', 'Ben to leave');
  });

  it('a bad name is a goodbye: connect rejects with its reason and nothing reconnects', async () => {
    const c = client();
    await expect(c.connect('   ')).rejects.toThrow('Enter a name of 1 to 20 characters, with no hidden characters.');
    await until(() => c.status === 'closed', 'closed');
    expect(c.closedReason).toBe('Enter a name of 1 to 20 characters, with no hidden characters.');
    await new Promise((r) => setTimeout(r, 80));
    expect(madeOf(c)).toHaveLength(1);
  });

  it('RemoteRoom feeds a MatchModel the same way LocalRoom does', async () => {
    const c = client();
    await soloRoom(c);
    const remote = new RemoteRoom(c);
    const model = new MatchModel(remote, remote.modelOptions());
    const stop = autoPlayback(model);
    c.act({ kind: 'startMatch' });
    await until(() => model.view !== null, 'the first view');
    expect(c.matchStart?.yourSeat).toBe(0);
    expect(model.gameId).toBe(c.room!.gameId);
    expect(model.seat).toBe(0);
    expect(remote.spectator).toBe(false);
    expect(model.view!.phase).toBe('AssignOrders');
    expect(model.canAct()).toBe(true);
    expect(model.orders?.player).toBe(0);
    // Its own view only: the computer's orders and army are its own business, but the units are there.
    expect([...model.view!.units.values()].some((u) => u.owner === 1)).toBe(true);

    // Orders from the model's own view; the computer answers once the views were played (acked), and turns begin.
    const units = [...model.view!.units.values()].filter((u) => u.owner === 0).map((u) => u.id);
    const command: Command = { type: 'AssignOrders', player: 0, unitIds: [units[0]!, units[0]!, units[1]!], feint: null };
    remote.send({ kind: 'command', gameId: model.gameId!, command });
    await until(() => model.view?.phase === 'Turns', 'turns to begin', 20_000);
    expect(model.error).toBeNull();
    expect(model.refusal).toBeNull();
    stop();
    model.dispose();
    remote.dispose();
  }, 30_000);

  it('a dropped socket reconnects and rejoins its seat with the same token', async () => {
    const store = memoryStore();
    const c = client(store);
    await soloRoom(c);
    const token = store.data.get(TOKEN_KEY)!;
    const remote = new RemoteRoom(c);
    const model = new MatchModel(remote, remote.modelOptions());
    const stop = autoPlayback(model);
    c.act({ kind: 'startMatch' });
    await until(() => model.view !== null, 'the first view');
    const gameId = model.gameId;
    const code = c.room!.code;

    // Cut the socket off as a lost network would (no close handshake: 1006).
    const statuses: string[] = [];
    c.subscribe(() => statuses.push(c.status));
    madeOf(c)[0]!.terminate();
    await until(() => statuses.includes('reconnecting'), 'reconnecting');
    await until(() => c.status === 'open' && c.room?.yourSeat === 0 && c.matchStart?.yourSeat === 0 && c.room.away.length === 0,
      'back in the seat');
    expect(madeOf(c)).toHaveLength(2);
    expect(c.room!.code).toBe(code);
    expect(c.room!.gameId).toBe(gameId);
    expect(store.data.get(TOKEN_KEY)).toBe(token);
    // The server knows this browser by the same token: the lobby seat is still Ana's, held by a live peer.
    const seat = c.room!.lobby.lobby.seats[0]!;
    expect(seat.name).toBe('Ana');
    await until(() => c.notices.some((n) => n === 'Ana is back.'), 'the notice');
    // The model got the snapshot of the same game and plays on.
    await until(() => model.queue.length === 0 && model.canAct(), 'the model ready to act again');
    expect(model.gameId).toBe(gameId);
    stop();
    model.dispose();
    remote.dispose();
  }, 30_000);

  it('a message over the size limit is a goodbye, not a reconnect', async () => {
    const c = client();
    await c.connect('Ana');
    await c.createRoom('ridge');
    // Over ws's own limit on the server (4 x 256 KiB): the server cuts the socket with close code 1009.
    c.act({ kind: 'setArmy', cardIds: ['x'.repeat(1_100_000)] });
    await until(() => c.status === 'closed', 'closed');
    expect(c.closedReason).toBe('Message too large.');
    await new Promise((r) => setTimeout(r, 80));
    expect(madeOf(c)).toHaveLength(1);
  });

  it('joining from a second tab says goodbye to the first, which does not take the seat back', async () => {
    const store = memoryStore();
    const a = client(store);
    await a.connect('Ana');
    const room = await a.createRoom('ridge');
    const b = client(store);
    await b.connect('Ana');
    await b.joinRoom(room.code);
    await until(() => a.status === 'closed', 'the first tab closed');
    expect(a.closedReason).toBe('You joined from somewhere else.');
    await new Promise((r) => setTimeout(r, 100));
    expect(madeOf(a)).toHaveLength(1);
    expect(b.status).toBe('open');
    expect(b.room?.yourSeat).toBe(0);
  });
});

// ---------- against a scripted socket ----------

class FakeSocket implements SocketLike {
  static made: FakeSocket[] = [];
  static last(): FakeSocket { return FakeSocket.made[FakeSocket.made.length - 1]!; }
  readyState = 0;
  readonly sent: OnlineClientMessage[] = [];
  closedWith: number | null = null;
  onopen: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: ((e: { code: number; reason?: string }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  constructor(readonly url: string) { FakeSocket.made.push(this); }
  send(data: string): void { this.sent.push(decode<OnlineClientMessage>(data)); }
  close(code = 1000): void {
    if (this.readyState >= 2) return;
    this.closedWith = code;
    this.drop(code);
  }
  open(): void { this.readyState = 1; this.onopen?.({}); }
  receive(m: OnlineServerMessage): void { this.onmessage?.({ data: encode(m) }); }
  receiveRaw(text: string): void { this.onmessage?.({ data: text }); }
  drop(code = 1006): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.onclose?.({ code, reason: '' });
  }
  kinds(): string[] { return this.sent.map((m) => m.kind); }
}

const fake = FakeSocket as unknown as SocketCtor;

function lobbyView(): RoomInfo['lobby'] {
  return { lobby: { seats: [], mapId: 'ridge', rules: DEFAULT_MATCH_RULES, armiesShown: false, turnDraft: null } } as unknown as RoomInfo['lobby'];
}

function roomInfo(over: Partial<RoomInfo> = {}): RoomInfo {
  return {
    code: 'ABCDEF', hostSeat: 0, yourSeat: 0, lobby: lobbyView(), inMatch: false, gameId: null, away: [], requests: [], ...over,
  };
}

const view = (phase: GameState['phase'] = 'AssignOrders'): GameState =>
  ({ phase, players: [{ id: 0 }, { id: 1 }], orders: new Map(), figures: new Map(), units: new Map(), current: null } as unknown as GameState);

function match(gameId: number, seat = 0, events: readonly unknown[] = []): ServerMessage {
  return { kind: 'match', gameId, seat, view: view(), events: events as never };
}

describe('OnlineClient reconnect policy (scripted socket)', () => {
  let store: ReturnType<typeof memoryStore>;
  beforeEach(() => {
    FakeSocket.made = [];
    store = memoryStore();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function welcomed(c: OnlineClient, name = 'Ana'): Promise<FakeSocket> {
    const p = c.connect(name);
    const s = FakeSocket.last();
    s.open();
    s.receive({ kind: 'welcome' });
    await p;
    return s;
  }

  it('says hello with the protocol, the name and the stored token', async () => {
    const c = new OnlineClient('ws://x/ws', { WebSocketImpl: fake, storage: store });
    const s = await welcomed(c);
    expect(s.url).toBe('ws://x/ws');
    expect(s.sent[0]).toEqual({ kind: 'hello', protocol: PROTOCOL_VERSION, name: 'Ana', token: getToken(store) });
    expect(c.name).toBe('Ana');
    c.close();
  });

  it('after an unexpected close it reconnects with backoff 1, 2, 4, 8, 8 s and rejoins the room by code', async () => {
    expect(BACKOFF_MS).toEqual([1000, 2000, 4000, 8000]);
    const c = new OnlineClient('ws://x/ws', { WebSocketImpl: fake, storage: store });
    const s = await welcomed(c);
    s.receive({ kind: 'room', room: roomInfo() });
    s.drop(1006);
    expect(c.status).toBe('reconnecting');
    expect(c.room?.code).toBe('ABCDEF'); // kept while reconnecting

    // Each attempt fails before it opens; the waits double up to 8 s and stay there.
    for (const wait of [1000, 2000, 4000, 8000, 8000]) {
      const before = FakeSocket.made.length;
      vi.advanceTimersByTime(wait - 1);
      expect(FakeSocket.made.length).toBe(before);
      vi.advanceTimersByTime(1);
      expect(FakeSocket.made.length).toBe(before + 1);
      FakeSocket.last().drop(1006);
      expect(c.status).toBe('reconnecting');
    }

    // The next one gets through: hello with the same token, then joinRoom with the code; the wait starts over.
    vi.advanceTimersByTime(8000);
    const back = FakeSocket.last();
    back.open();
    expect(back.sent[0]).toEqual({ kind: 'hello', protocol: PROTOCOL_VERSION, name: 'Ana', token: getToken(store) });
    back.receive({ kind: 'welcome' });
    expect(back.sent[1]).toEqual({ kind: 'joinRoom', code: 'ABCDEF' });
    back.receive({ kind: 'room', room: roomInfo() });
    expect(c.status).toBe('open');
    back.drop(1006);
    const before = FakeSocket.made.length;
    vi.advanceTimersByTime(1000);
    expect(FakeSocket.made.length).toBe(before + 1);
    c.close();
  });

  it('a drop without a close code, or a network error, reconnects too', async () => {
    const c = new OnlineClient('ws://x/ws', { WebSocketImpl: fake, storage: store });
    const s = await welcomed(c);
    s.onerror?.({});
    s.drop(1001); // the server going away (a restart)
    expect(c.status).toBe('reconnecting');
    vi.advanceTimersByTime(1000);
    expect(FakeSocket.made).toHaveLength(2);
    c.close();
    expect(c.status).toBe('closed');
  });

  for (const reason of [
    'You joined from somewhere else.', 'The host removed you from the lobby.', 'This page is out of date: reload it.',
    "That browser id isn't valid.", 'Too many wrong room codes.',
  ]) {
    it(`never reconnects after goodbye "${reason}"`, async () => {
      const c = new OnlineClient('ws://x/ws', { WebSocketImpl: fake, storage: store });
      const s = await welcomed(c);
      s.receive({ kind: 'room', room: roomInfo() });
      s.receive({ kind: 'goodbye', reason });
      s.drop(1000);
      expect(c.status).toBe('closed');
      expect(c.closedReason).toBe(reason);
      vi.advanceTimersByTime(60_000);
      expect(FakeSocket.made).toHaveLength(1);
    });
  }

  it('a goodbye in answer to hello rejects connect with its reason', async () => {
    const c = new OnlineClient('ws://x/ws', { WebSocketImpl: fake, storage: store });
    const p = c.connect('Ana');
    const s = FakeSocket.last();
    s.open();
    s.receive({ kind: 'goodbye', reason: 'This page is out of date: reload it.' });
    s.drop(1000);
    await expect(p).rejects.toThrow('This page is out of date: reload it.');
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.made).toHaveLength(1);
  });

  it('close code 1009 is a goodbye "Message too large."', async () => {
    const c = new OnlineClient('ws://x/ws', { WebSocketImpl: fake, storage: store });
    const s = await welcomed(c);
    s.drop(1009);
    expect(c.status).toBe('closed');
    expect(c.closedReason).toBe('Message too large.');
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.made).toHaveLength(1);
  });

  it('a message that cannot be decoded closes the socket and shows the error, without reconnecting', async () => {
    const c = new OnlineClient('ws://x/ws', { WebSocketImpl: fake, storage: store });
    const s = await welcomed(c);
    s.receiveRaw('{"kind":"room","room":{"$bogus":1}}');
    expect(c.status).toBe('closed');
    expect(s.closedWith).not.toBeNull();
    expect(c.closedReason).toMatch(/couldn't be read/);
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.made).toHaveLength(1);
  });

  it('a server it cannot reach at first rejects connect without retrying', async () => {
    const c = new OnlineClient('ws://x/ws', { WebSocketImpl: fake, storage: store });
    const p = c.connect('Ana');
    FakeSocket.last().drop(1006);
    await expect(p).rejects.toThrow("Couldn't reach the server.");
    expect(c.status).toBe('closed');
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.made).toHaveLength(1);
  });

  it('a rejoin the server refuses (the room is gone) leaves no room', async () => {
    const c = new OnlineClient('ws://x/ws', { WebSocketImpl: fake, storage: store });
    const s = await welcomed(c);
    s.receive({ kind: 'room', room: roomInfo({ inMatch: true, gameId: 4 }) });
    s.drop(1006);
    vi.advanceTimersByTime(1000);
    const back = FakeSocket.last();
    back.open();
    back.receive({ kind: 'welcome' });
    back.receive({ kind: 'lobbyRefused', reason: 'No room has that code.' });
    expect(c.room).toBeNull();
    expect(c.matchStart).toBeNull();
    expect(c.status).toBe('open');
    expect(c.lastRefusal).toBe('No room has that code.');
    c.close();
  });

  it('never logs the token', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((k) => vi.spyOn(console, k).mockImplementation(() => {}));
    const c = new OnlineClient('ws://x/ws', { WebSocketImpl: fake, storage: store });
    const s = await welcomed(c);
    s.receiveRaw('not json');
    const token = getToken(store);
    for (const spy of spies) {
      for (const call of spy.mock.calls) expect(JSON.stringify(call)).not.toContain(token);
      spy.mockRestore();
    }
  });
});

describe('OnlineClient carry-forward fixes (scripted socket)', () => {
  let store: ReturnType<typeof memoryStore>;
  beforeEach(() => {
    FakeSocket.made = [];
    store = memoryStore();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  async function welcomed(c: OnlineClient, name = 'Ana'): Promise<FakeSocket> {
    const p = c.connect(name);
    const s = FakeSocket.last();
    s.open();
    s.receive({ kind: 'welcome' });
    await p;
    return s;
  }

  it('a goodbye ends the client at once: closed, the socket closed, and nothing more sent, with no close event', async () => {
    const c = new OnlineClient('ws://x/ws', { WebSocketImpl: fake, storage: store });
    const s = await welcomed(c);
    s.receive({ kind: 'room', room: roomInfo() });
    // The socket stays half-dead: no close event ever comes.
    const close = vi.spyOn(s, 'close').mockImplementation(() => {});
    s.receive({ kind: 'goodbye', reason: 'The host removed you from the lobby.' });
    expect(c.status).toBe('closed');
    expect(c.closedReason).toBe('The host removed you from the lobby.');
    expect(close).toHaveBeenCalled();
    const before = s.sent.length;
    c.act({ kind: 'setReady', ready: true });
    c.sendGame({ kind: 'command', gameId: 0, command: {} as Command });
    expect(s.sent.length).toBe(before);
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.made).toHaveLength(1);
  });

  it('an ended client keeps no room or match, and a later connect starts clean', async () => {
    const c = new OnlineClient('ws://x/ws', { WebSocketImpl: fake, storage: store });
    const s = await welcomed(c);
    s.receive({ kind: 'room', room: roomInfo({ inMatch: true, gameId: 3 }) });
    s.receive({ kind: 'matchStart', gameId: 3, mapId: 'ridge', seats: [], yourSeat: 0 });
    s.receive({ kind: 'notice', text: 'Ben dropped out.' });
    s.receive({ kind: 'goodbye', reason: 'You joined from somewhere else.' });
    expect(c.room).toBeNull();
    expect(c.matchStart).toBeNull();
    expect(c.gameId).toBeNull();
    // close() after a room clears it too.
    const d = new OnlineClient('ws://x/ws', { WebSocketImpl: fake, storage: store });
    const t = await welcomed(d);
    t.receive({ kind: 'room', room: roomInfo() });
    d.close();
    expect(d.room).toBeNull();
    // Connecting again: no old room, notices, refusal or reason; no joinRoom of the old code.
    const again = await welcomed(c);
    expect(c.status).toBe('open');
    expect(c.room).toBeNull();
    expect(c.notices).toEqual([]);
    expect(c.closedReason).toBeNull();
    expect(again.kinds()).toEqual(['hello']);
  });

  it('reads the token once per connect: every reconnect hello says the same one', async () => {
    let reads = 0;
    let token = 'a'.repeat(32);
    const counting: IdentityStore = {
      getItem: (k) => { if (k === TOKEN_KEY) { reads++; return token; } return null; },
      setItem: () => {},
    };
    const c = new OnlineClient('ws://x/ws', { WebSocketImpl: fake, storage: counting });
    const s = await welcomed(c);
    expect(reads).toBe(1);
    s.receive({ kind: 'room', room: roomInfo() });
    token = 'b'.repeat(32); // another tab changed the stored token
    s.drop(1006);
    vi.advanceTimersByTime(1000);
    const back = FakeSocket.last();
    back.open();
    expect(back.sent[0]).toMatchObject({ kind: 'hello', token: 'a'.repeat(32) });
    expect(reads).toBe(1);
    c.close();
  });

  it("a stray message of another game never replaces the current game's catch-up", async () => {
    const c = new OnlineClient('ws://x/ws', { WebSocketImpl: fake, storage: store });
    const s = await welcomed(c);
    s.receive({ kind: 'room', room: roomInfo({ inMatch: true, gameId: 5 }) });
    s.receive({ kind: 'matchStart', gameId: 5, mapId: 'ridge', seats: [], yourSeat: 0 });
    s.receive(match(5));
    s.receive(match(9)); // stray
    s.receive({ kind: 'thinking', gameId: 9, seat: 1 } as ServerMessage);
    const caught = c.catchUp(5);
    expect(caught.map((m) => m.kind)).toEqual(['match']);
    expect(caught[0]!.gameId).toBe(5);
    expect(c.catchUp(9)).toEqual([]);
    // The stray's ack is never owed: the one catch-up ack covers only game 5's message.
    c.sendGame({ kind: 'playbackDone', gameId: 5 });
    c.sendGame({ kind: 'playbackDone', gameId: 9 });
    expect(s.sent.filter((m) => m.kind === 'playbackDone')).toEqual([{ kind: 'playbackDone', gameId: 5 }]);
    c.close();
  });
});

describe('RemoteRoom (scripted socket)', () => {
  let s: FakeSocket;
  let c: OnlineClient;
  beforeEach(async () => {
    FakeSocket.made = [];
    c = new OnlineClient('ws://x/ws', { WebSocketImpl: fake, storage: memoryStore() });
    const p = c.connect('Ana');
    s = FakeSocket.last();
    s.open();
    s.receive({ kind: 'welcome' });
    await p;
  });
  afterEach(() => c.close());

  const sentGame = (): ClientMessage[] =>
    s.sent.filter((m): m is ClientMessage => m.kind === 'command' || m.kind === 'draftPick' || m.kind === 'playbackDone');

  function inMatch(gameId: number, yourSeat: number | null): void {
    s.receive({ kind: 'room', room: roomInfo({ inMatch: true, gameId, yourSeat: yourSeat === null ? null : 0 }) });
    s.receive({ kind: 'matchStart', gameId, mapId: 'ridge', seats: [], yourSeat });
  }

  it('messages for another gameId never reach the match model', () => {
    inMatch(5, 0);
    const remote = new RemoteRoom(c);
    const seen: ServerMessage[] = [];
    remote.onMessage((m) => seen.push(m));
    const model = new MatchModel(remote, remote.modelOptions());
    s.receive(match(4));
    s.receive({ kind: 'thinking', gameId: 4, seat: 1 });
    s.receive({ kind: 'draft', gameId: 0, seat: 0, session: null });
    s.receive({ kind: 'refused', gameId: 3, error: 'old' });
    expect(seen).toEqual([]);
    expect(model.gameId).toBeNull();
    s.receive(match(5));
    expect(seen.map((m) => m.gameId)).toEqual([5]);
    expect(model.gameId).toBe(5);

    // A rematch: the room moves on to game 6, and game 5's late messages are dropped.
    inMatch(6, 0);
    s.receive(match(5));
    s.receive({ kind: 'error', gameId: 5, message: 'late' });
    s.receive(match(6));
    expect(seen.map((m) => m.gameId)).toEqual([5, 6]);
    expect(model.gameId).toBe(6);
    expect(model.error).toBeNull();

    // Back to the lobby: no match messages at all.
    s.receive({ kind: 'room', room: roomInfo() });
    s.receive(match(6));
    expect(seen.map((m) => m.gameId)).toEqual([5, 6]);

    // The lobby's turn draft (gameId 0) goes only to a room bound to it, and only while in the lobby.
    const bound = new RemoteRoom(c, LOBBY_DRAFT_ID);
    const drafts: ServerMessage[] = [];
    bound.onMessage((m) => drafts.push(m));
    s.receive({ kind: 'draft', gameId: 0, seat: 0, session: null });
    expect(drafts.map((m) => m.kind)).toEqual(['draft']);
    expect(seen.map((m) => m.gameId)).toEqual([5, 6]);
    inMatch(12, 0);
    s.receive({ kind: 'draft', gameId: 0, seat: 0, session: null });
    s.receive(match(12));
    expect(drafts.map((m) => m.kind)).toEqual(['draft']);
    expect(seen.map((m) => m.gameId)).toEqual([5, 6, 12]);
    model.dispose();
    remote.dispose();
    bound.dispose();
  });

  it('a spectator gets no seat: no controls, no perspective, and still acks every match message', () => {
    inMatch(7, null);
    const remote = new RemoteRoom(c);
    expect(remote.spectator).toBe(true);
    expect(remote.seat).toBeNull();
    const model = new MatchModel(remote, remote.modelOptions());
    s.receive(match(7, 0)); // an observer's view still says seat 0
    expect(model.seat).toBeNull();
    expect(model.canAct()).toBe(false);
    expect(model.orders).toBeNull();
    s.receive(match(7, 0, [{ type: 'RoundStarted', round: 1 }]));
    model.playbackFinished();
    expect(sentGame()).toEqual([{ kind: 'playbackDone', gameId: 7 }, { kind: 'playbackDone', gameId: 7 }]);

    // Seated later (an approved request): a fresh matchStart for the same game, then a snapshot.
    s.receive({ kind: 'room', room: roomInfo({ inMatch: true, gameId: 7, yourSeat: 1 }) });
    s.receive({ kind: 'matchStart', gameId: 7, mapId: 'ridge', seats: [], yourSeat: 1 });
    s.receive(match(7, 1));
    expect(remote.spectator).toBe(false);
    expect(model.seat).toBe(1);
    model.dispose();
    remote.dispose();
  });

  it('cannot act while its own seat is still away (the computer finishing the activation)', () => {
    s.receive({ kind: 'room', room: roomInfo({ inMatch: true, gameId: 8, away: [0] }) });
    s.receive({ kind: 'matchStart', gameId: 8, mapId: 'ridge', seats: [], yourSeat: 0 });
    const remote = new RemoteRoom(c);
    const model = new MatchModel(remote, remote.modelOptions());
    s.receive({ kind: 'match', gameId: 8, seat: 0, view: viewFor(twoPlayer(1n, flat(14, 10)), 0), events: [] });
    expect(model.view!.phase).toBe('AssignOrders');
    expect(remote.seatAway).toBe(true);
    expect(model.canAct()).toBe(false);
    s.receive({ kind: 'room', room: roomInfo({ inMatch: true, gameId: 8, away: [] }) });
    expect(remote.seatAway).toBe(false);
    expect(model.canAct()).toBe(true);
    model.dispose();
    remote.dispose();
  });

  it('a draft pick carries gameId 0, the draft message\'s', () => {
    s.receive({ kind: 'room', room: roomInfo() });
    const remote = new RemoteRoom(c, LOBBY_DRAFT_ID);
    const model = new MatchModel(remote, remote.modelOptions());
    const session = { seed: 0n, log: [] } as unknown as DraftSession;
    s.receive({ kind: 'draft', gameId: 0, seat: 0, session });
    expect(model.draft).toEqual(session);
    model.draftPick('warden_halveth');
    model.draftPick(null);
    expect(sentGame()).toEqual([
      { kind: 'draftPick', gameId: 0, cardId: 'warden_halveth' },
      { kind: 'draftPick', gameId: 0, cardId: null },
    ]);
    model.dispose();
    remote.dispose();
  });

  it('a late subscriber is caught up with the latest view, and its ack settles every message it skipped', () => {
    inMatch(9, 0);
    s.receive(match(9));
    s.receive(match(9, 0, [{ type: 'RoundStarted', round: 1 }]));
    s.receive({ kind: 'thinking', gameId: 9, seat: 1 });
    const remote = new RemoteRoom(c);
    const model = new MatchModel(remote, remote.modelOptions());
    expect(model.view).not.toBeNull();
    expect(model.queue).toEqual([]);
    expect(model.thinking).toBe(1);
    expect(sentGame()).toEqual([{ kind: 'playbackDone', gameId: 9 }, { kind: 'playbackDone', gameId: 9 }]);
    model.dispose();
    remote.dispose();
  });

  it('acks for messages from before a reconnect are not sent; the rejoin snapshot is acked', () => {
    vi.useFakeTimers();
    try {
      inMatch(10, 0);
      const remote = new RemoteRoom(c);
      const model = new MatchModel(remote, remote.modelOptions());
      s.receive(match(10));
      s.receive(match(10, 0, [{ type: 'RoundStarted', round: 1 }]));
      expect(sentGame()).toHaveLength(1); // the first, shown at once; the second waits for playback
      s.drop(1006);
      vi.advanceTimersByTime(1000);
      const old = s;
      s = FakeSocket.last();
      expect(s).not.toBe(old);
      s.open();
      s.receive({ kind: 'welcome' });
      inMatch(10, 0);
      s.receive(match(10)); // the snapshot
      model.playbackFinished(); // the batch from before the drop: its ack is not sent on the new socket
      expect(sentGame()).toEqual([{ kind: 'playbackDone', gameId: 10 }]);
      expect(model.queue).toEqual([]);
      model.dispose();
      remote.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('send forwards to the client; close leaves the room', () => {
    inMatch(11, 0);
    const remote = new RemoteRoom(c);
    const command = { type: 'EndActivation', player: 0 } as Command;
    remote.send({ kind: 'command', gameId: 11, command });
    expect(s.sent.at(-1)).toEqual({ kind: 'command', gameId: 11, command });
    remote.close();
    expect(s.sent.at(-1)).toEqual({ kind: 'leaveRoom' });
    expect(c.room).toBeNull();
  });

  it('hostSeat null: nobody is host', () => {
    s.receive({ kind: 'room', room: roomInfo({ hostSeat: null, yourSeat: null }) });
    expect(c.isHost).toBe(false);
    s.receive({ kind: 'room', room: roomInfo({ hostSeat: null, yourSeat: 0 }) });
    expect(c.isHost).toBe(false);
    s.receive({ kind: 'room', room: roomInfo({ hostSeat: 0, yourSeat: 0 }) });
    expect(c.isHost).toBe(true);
  });

  it('keeps notices and refusals for the screens', () => {
    s.receive({ kind: 'room', room: roomInfo() });
    s.receive({ kind: 'notice', text: 'Ben dropped out; the computer plays their seat.' });
    s.receive({ kind: 'lobbyRefused', reason: 'Not during a match.' });
    expect(c.notices).toEqual(['Ben dropped out; the computer plays their seat.']);
    expect(c.lastRefusal).toBe('Not during a match.');
    c.clearNotices();
    expect(c.notices).toEqual([]);
    c.requestSeat(1);
    expect(c.lastRefusal).toBeNull(); // a new request clears the last refusal
    expect(s.sent.at(-1)).toEqual({ kind: 'requestSeat', seat: 1 });
    c.rematch();
    c.backToLobby();
    expect(s.kinds().slice(-2)).toEqual(['rematch', 'backToLobby']);
  });
});

// ---------- LocalRoom's draft pick seed ----------

describe('LocalRoom turn-draft pick seed', () => {
  it('is seed * 100 + the picks so far, as on the server and in C#', async () => {
    const data = loadGameData();
    const inline = new InlineAiRunner();
    const seeds: { seed: bigint; n: number }[] = [];
    const runner = Object.assign(Object.create(inline) as InlineAiRunner, {
      draftPick: (g: number, session: DraftSession, seat: number, seed: bigint) => {
        seeds.push({ seed, n: session.log.length });
        return inline.draftPick(g, session, seat, seed);
      },
    });
    const room = new LocalRoom({
      board: mapById('ridge').board, cards: data.cards, humanArmy: null, opponents: 1,
      rules: { ...DEFAULT_MATCH_RULES, draftStyle: 'OnePerMatch' }, seed: 8n, mapId: 'ridge',
    }, runner, { minThinkMs: 0, draftPickMs: 0 });
    await new Promise<void>((resolve) => {
      const off = room.onMessage((m) => {
        if (m.kind === 'match') { off(); resolve(); }
      });
    });
    room.close();
    expect(seeds.length).toBeGreaterThan(2);
    for (const { seed, n } of seeds) expect(seed).toBe(8n * 100n + BigInt(n));
  });
});
