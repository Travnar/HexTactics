// The whole-branch review's fixes: a member without a seat sitting down in the lobby, a bug in a timer path or a
// connection's error path never taking the process down, the send-buffer cap, and control or bidi characters in names.
import { EventEmitter } from 'node:events';
import { PROTOCOL_VERSION, decode, encode } from '@shackle/protocol';
import { draftOptions, draftTurn } from '@shackle/rules';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Connection, MAX_BUFFERED_BYTES } from '../src/connection';
import { createServer } from '../src/server';
import { AI_MIN_THINK_MS, MatchHost } from '../src/matchHost';
import { RoomRegistry } from '../src/rooms';
import { TurnDraft } from '../src/turnDraft';
import {
  ARMY, type TestServer, type TestServerOptions, act, last, of, room, settle, startMatch, startTestServer, table,
} from './helpers';

let server: TestServer | null = null;
const start = async (opts: TestServerOptions = {}): Promise<TestServer> => (server = await startTestServer(opts));
afterEach(async () => {
  vi.restoreAllMocks();
  await server?.close();
  server = null;
});

const BAD_NAME = 'Enter a name of 1 to 20 characters, with no hidden characters.';
const TOKEN = '0123456789abcdef0123456789abcdef';

describe('a member without a seat sits down in the lobby', () => {
  it('a watcher who joined mid-match takes an open seat after Back to lobby and can ready up', async () => {
    const s = await start({ manualTimers: true });
    const t = await table(s, { guests: 0, computers: 1 });
    await startMatch(t);
    await settle();
    const bea = await s.connect('Bea');
    bea.send({ kind: 'joinRoom', code: t.code });
    await bea.next('match');
    t.host.send({ kind: 'backToLobby' });
    await settle();
    expect(room(bea)).toMatchObject({ yourSeat: null, inMatch: false, hostSeat: 0 });

    await act(t.host, { kind: 'setKind', seat: 2, seatKind: 'Open' });
    await act(bea, { kind: 'takeSeat', seat: 2 });
    expect(of(bea, 'lobbyRefused')).toEqual([]);
    expect(room(bea).yourSeat).toBe(2);
    expect(room(t.host).lobby.lobby.seats[2]).toMatchObject({ kind: 'Human', name: 'Bea' });
    await act(bea, { kind: 'setArmy', cardIds: ARMY });
    await act(bea, { kind: 'setReady', ready: true });
    expect(of(bea, 'lobbyRefused')).toEqual([]);
    expect(room(t.host).lobby.lobby.seats[2]).toMatchObject({ ready: true });
  });

  it('with only seatless members left, the first to sit down becomes host', async () => {
    const s = await start({ manualTimers: true });
    const t = await table(s, { guests: 0, computers: 1 });
    await startMatch(t);
    await settle();
    const bea = await s.connect('Bea');
    bea.send({ kind: 'joinRoom', code: t.code });
    await bea.next('match');
    t.host.send({ kind: 'backToLobby' });
    await settle();
    t.host.send({ kind: 'leaveRoom' });
    await settle();
    expect(room(bea)).toMatchObject({ yourSeat: null, hostSeat: null });
    expect(s.registry.find(t.code)).toBeDefined();

    await act(bea, { kind: 'takeSeat', seat: 0 });
    expect(room(bea)).toMatchObject({ yourSeat: 0, hostSeat: 0 });
    await act(bea, { kind: 'setKind', seat: 2, seatKind: 'Open' }); // host-only
    expect(of(bea, 'lobbyRefused')).toEqual([]);
    expect(room(bea).lobby.lobby.seats[2]!.kind).toBe('Open');
  });

  it('a seatless member is refused a taken seat, and a seated one still moves', async () => {
    const s = await start({ manualTimers: true });
    const t = await table(s, { guests: 1, computers: 0, ready: false });
    await act(t.host, { kind: 'setKind', seat: 2, seatKind: 'Open' });
    await act(t.guests[0]!, { kind: 'takeSeat', seat: 2 });
    expect(room(t.guests[0]!).yourSeat).toBe(2);
    const r = s.registry.find(t.code)!;
    const watcher = { id: 990, name: 'Cy', token: 'c'.repeat(32), send: () => {}, goodbye: () => {} };
    r.members.push(watcher);
    expect(r.act(watcher, { kind: 'takeSeat', seat: 0 })).toBe('That seat is taken.');
    expect(r.act(watcher, { kind: 'takeSeat', seat: 1 })).toBeNull();
    expect(r.lobby.seats[1]).toMatchObject({ kind: 'Human', name: 'Cy', peer: 990 });
  });
});

describe('a bug in a timer path', () => {
  it("a match timer that throws stops that match with an error; the process and the room carry on", async () => {
    const s = await start({ manualTimers: true });
    const t = await table(s, { guests: 0, computers: 1 });
    const [first] = await startMatch(t);
    const gameId = first!.gameId;
    await settle();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(MatchHost.prototype as unknown as { step(): void }, 'step').mockImplementation(() => {
      throw new Error('timer bug');
    });
    t.host.send({ kind: 'playbackDone', gameId });
    await settle();
    expect(() => s.clock.advance(AI_MIN_THINK_MS * 2)).not.toThrow();
    await settle();
    const error = last(of(t.host, 'error'));
    expect(error).toMatchObject({ kind: 'error', gameId });
    expect(error.message).toContain('timer bug');
    expect(last(of(t.host, 'thinking'))).toMatchObject({ seat: null });
    expect(JSON.stringify(log.mock.calls)).not.toContain(t.host.token);
    // The match stops asking the computer; the room and its connection are still there.
    const errors = of(t.host, 'error').length;
    s.clock.advance(AI_MIN_THINK_MS * 50);
    await settle();
    expect(of(t.host, 'error')).toHaveLength(errors);
    expect(t.host.isOpen()).toBe(true);
    t.host.send({ kind: 'backToLobby' });
    await settle();
    expect(room(t.host).inMatch).toBe(false);
  });

  it('a turn-draft timer that throws cancels the draft with an error', async () => {
    const s = await start({ manualTimers: true, draftPickMs: 100 });
    const t = await table(s, {
      guests: 0, computers: 1, ready: false, rules: { rounds: 12, armyPoints: 300, draftStyle: 'OnePerMatch' },
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(TurnDraft.prototype as unknown as { step(): void }, 'step').mockImplementation(() => {
      throw new Error('draft bug');
    });
    await act(t.host, { kind: 'startTurnDraft' });
    expect(room(t.host).lobby.lobby.turnDraft).not.toBeNull();
    // Whoever goes first, the computer's turn comes: the host picks on its own turn, then the computer's timer runs.
    for (let i = 0; i < 4 && of(t.host, 'error').length === 0; i++) {
      const d = last(of(t.host, 'draft')).session!;
      if (draftTurn(d) === 0) t.host.send({ kind: 'draftPick', gameId: 0, cardId: draftOptions(d, 0)[0] ?? null });
      await settle();
      expect(() => s.clock.advance(1000)).not.toThrow();
      await settle();
    }
    expect(last(of(t.host, 'error'))).toMatchObject({ gameId: 0 });
    expect(last(of(t.host, 'error')).message).toContain('draft bug');
    expect(room(t.host).lobby.lobby.turnDraft).toBeNull();
    expect(t.host.isOpen()).toBe(true);
  });
});

describe('the room sweep', () => {
  it('a sweep that throws is logged by its message and the process goes on', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const sweep = vi.spyOn(RoomRegistry.prototype, 'sweep').mockImplementation(() => { throw new Error('sweep bug'); });
    const escaped: unknown[] = [];
    const onUncaught = (e: unknown): void => { escaped.push(e); };
    process.on('uncaughtException', onUncaught);
    const running = await createServer({ port: 0, staticDir: null, sweepIntervalMs: 5, heartbeatMs: 0 });
    try {
      await new Promise((r) => setTimeout(r, 60));
    } finally {
      process.off('uncaughtException', onUncaught);
      await running.close();
    }
    expect(sweep).toHaveBeenCalled();
    expect(escaped).toEqual([]);
    expect(log).toHaveBeenCalledWith('server error in the room sweep:', 'sweep bug');
  });
});

describe('a turn draft whose error handling fails', () => {
  it('stops the draft when fail() itself throws, so no computer pick stays planned', async () => {
    const s = await start({ manualTimers: true, draftPickMs: 100 });
    const t = await table(s, {
      guests: 0, computers: 1, ready: false, rules: { rounds: 12, armyPoints: 300, draftStyle: 'OnePerMatch' },
    });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(TurnDraft.prototype as unknown as { step(): void }, 'step').mockImplementation(() => { throw new Error('draft bug'); });
    vi.spyOn(TurnDraft.prototype as unknown as { fail(): void }, 'fail').mockImplementation(() => { throw new Error('fail bug'); });
    await act(t.host, { kind: 'startTurnDraft' });
    for (let i = 0; i < 4 && log.mock.calls.length < 2; i++) {
      const d = last(of(t.host, 'draft')).session!;
      if (draftTurn(d) === 0) t.host.send({ kind: 'draftPick', gameId: 0, cardId: draftOptions(d, 0)[0] ?? null });
      await settle();
      expect(() => s.clock.advance(1000)).not.toThrow();
      await settle();
    }
    expect(log.mock.calls.map((c) => c.join(' '))).toEqual([
      'server error in a turn-draft timer: draft bug',
      'server error cancelling a turn draft: fail bug',
    ]);
    // stop() ran: the computer is no longer shown as thinking.
    expect(last(of(t.host, 'thinking')).seat).toBeNull();
    expect(t.host.isOpen()).toBe(true);
  });
});

describe("a connection's error path", () => {
  it('a second throw while saying goodbye is caught: the socket is cut off and the server runs on', async () => {
    const s = await start();
    const t = await table(s, { guests: 1, computers: 0, ready: false });
    const r = s.registry.find(t.code)!;
    const ben = t.guests[0]!;
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(r, 'act').mockImplementation(() => { throw new Error('boom'); });
    const leave = vi.spyOn(r, 'leave').mockImplementationOnce(() => { throw new Error('boom again'); });
    ben.send({ kind: 'lobby', action: { kind: 'setReady', ready: true } });
    await ben.closed;
    expect(leave).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain(ben.token);
    await settle();
    expect(t.host.isOpen()).toBe(true);
    const dee = await s.connect('Dee');
    dee.send({ kind: 'createRoom', mapId: 'ridge' });
    expect((await dee.next('room')).room.yourSeat).toBe(0);
  });
});

/** A `ws` socket that records what is sent; `terminate` closes it as the real one does. */
class FakeSocket extends EventEmitter {
  readonly OPEN = 1;
  readyState = 1;
  bufferedAmount = 0;
  readonly sent: string[] = [];
  terminated = 0;
  send(data: string): void { this.sent.push(data); }
  close(): void { this.readyState = 2; queueMicrotask(() => this.emit('close')); }
  terminate(): void {
    this.terminated++;
    this.readyState = 2;
    queueMicrotask(() => { this.readyState = 3; this.emit('close'); });
  }
  frame(m: unknown): void { this.emit('message', Buffer.from(encode(m)), false); }
  kinds(): string[] { return this.sent.map((x) => decode<{ kind: string }>(x).kind); }
}

function connection(): { ws: FakeSocket; conn: Connection } {
  const ws = new FakeSocket();
  let id = 0;
  const conn = new Connection(ws as never, { registry: {} as RoomRegistry, now: () => 0, nextId: () => ++id, helloTimeoutMs: 0 });
  return { ws, conn };
}

describe('the send-buffer cap', () => {
  it('a socket whose buffer is past the cap is cut off instead of sent more', async () => {
    expect(MAX_BUFFERED_BYTES).toBe(4 * 1024 * 1024);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { ws } = connection();
    ws.frame({ kind: 'hello', protocol: PROTOCOL_VERSION, name: 'Ana', token: TOKEN });
    expect(ws.kinds()).toEqual(['welcome']);
    ws.bufferedAmount = MAX_BUFFERED_BYTES; // at the cap: still sent
    ws.frame({ kind: 'nonsense' });
    expect(ws.kinds()).toEqual(['welcome', 'lobbyRefused']);
    ws.bufferedAmount = MAX_BUFFERED_BYTES + 1;
    ws.frame({ kind: 'nonsense' });
    ws.frame({ kind: 'nonsense' });
    expect(ws.kinds()).toEqual(['welcome', 'lobbyRefused']);
    expect(ws.terminated).toBe(1);
    await new Promise((r) => setTimeout(r, 0));
    expect(ws.readyState).toBe(3);
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0]![0])).not.toContain(TOKEN);
  });
});

describe('names', () => {
  it('a name with control or bidi characters is refused at hello', () => {
    // The rule itself is in the protocol package's tests; here, that the server uses it.
    const bad = ['A\u0000na', 'Ana\u202e', 'A\u2066na', 'Ana\u200f', 'A\u200bna', 'A\nna'];
    for (const name of bad) {
      const { ws } = connection();
      ws.frame({ kind: 'hello', protocol: PROTOCOL_VERSION, name, token: TOKEN });
      expect(ws.sent.map((x) => decode<unknown>(x)), JSON.stringify(name)).toEqual([{ kind: 'goodbye', reason: BAD_NAME }]);
    }
    for (const name of ['Ana', 'Zoë', 'Ana María', '李', 'عمر']) {
      const { ws } = connection();
      ws.frame({ kind: 'hello', protocol: PROTOCOL_VERSION, name, token: TOKEN });
      expect(ws.kinds(), name).toEqual(['welcome']);
    }
  });
});
