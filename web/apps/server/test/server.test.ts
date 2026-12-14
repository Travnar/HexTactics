import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as lobby from '@shackle/lobby';
import { ROOM_CODE_ALPHABET, isRoomCode } from '@shackle/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { loadGameData } from '../src/data';
import { ROOM_IDLE_MS } from '../src/rooms';
import type { Member } from '../src/room';
import { type TestClient, type TestServer, startTestServer } from './helpers';

let server: TestServer | null = null;
const start = async (opts: Parameters<typeof startTestServer>[0] = {}): Promise<TestServer> => (server = await startTestServer(opts));
afterEach(async () => {
  await server?.close();
  server = null;
});

const NOT_UNDERSTOOD = "That message wasn't understood.";

/** The host creates a room on ridge; returns the host and the room code. */
async function hostRoom(s: TestServer, name = 'Ana'): Promise<{ host: TestClient; code: string }> {
  const host = await s.connect(name);
  host.send({ kind: 'createRoom', mapId: 'ridge' });
  const { room } = await host.next('room');
  return { host, code: room.code };
}

describe('server', () => {
  it('serves index.html for /r/<code> and the built files', async () => {
    const root = mkdtempSync(join(tmpdir(), 'shackle-static-'));
    const dir = join(root, 'public');
    try {
      mkdirSync(dir);
      writeFileSync(join(root, 'secret.txt'), 'secret');
      writeFileSync(join(dir, 'index.html'), '<!doctype html><title>Shackle</title>');
      mkdirSync(join(dir, 'assets'));
      writeFileSync(join(dir, 'assets', 'a.js'), 'console.log(1);');
      const s = await start({ staticDir: dir });
      const base = `http://127.0.0.1:${s.port}`;

      for (const path of ['/', '/r/ABCDEF', '/r/abc/def', '/lobby']) {
        const r = await fetch(base + path);
        expect(r.status, path).toBe(200);
        expect(r.headers.get('content-type'), path).toMatch(/^text\/html/);
        expect(r.headers.get('cache-control'), path).toBe('no-cache');
        expect(await r.text(), path).toContain('<title>Shackle</title>');
      }
      const js = await fetch(`${base}/assets/a.js`);
      expect(js.status).toBe(200);
      expect(js.headers.get('content-type')).toMatch(/^text\/javascript/);
      expect(await js.text()).toBe('console.log(1);');

      expect((await fetch(`${base}/assets/missing.js`)).status).toBe(404);
      expect((await fetch(`${base}/%2e%2e/%2e%2e/package.json`)).status).toBe(404);
      expect((await fetch(`${base}/..%2fsecret.txt`)).status).toBe(404);
      expect((await fetch(`${base}/assets/..%2f..%2fsecret.txt`)).status).toBe(404);
      expect((await fetch(`${base}/..%5csecret.txt`)).status).toBe(404);
      const other = await fetch(`${base}/assets/a.unknownext`);
      expect(other.status).toBe(404);
      expect((await fetch(`${base}/assets/%E0%A4%A.js`)).status).toBe(404);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('refuses a different protocol version (VersionMismatch_IsRefused)', async () => {
    const s = await start();
    const c = await s.open();
    c.send({ kind: 'hello', protocol: 1, name: 'Ana', token: '0123456789abcdef0123456789abcdef' });
    expect(await c.next('goodbye')).toEqual({ kind: 'goodbye', reason: 'This page is out of date: reload it.' });
    await c.closed;
  });

  it('wants hello first, a name of 1 to 20 characters and a valid browser id', async () => {
    const s = await start();
    const token = '0123456789abcdef0123456789abcdef';
    const cases: [unknown, string][] = [
      [{ kind: 'createRoom', mapId: 'ridge' }, 'Say hello first.'],
      ['not json', 'Say hello first.'],
      [{ kind: 'hello', protocol: 2, name: '   ', token }, 'Enter a name of 1 to 20 characters, with no hidden characters.'],
      [{ kind: 'hello', protocol: 2, name: 'x'.repeat(21), token }, 'Enter a name of 1 to 20 characters, with no hidden characters.'],
      [{ kind: 'hello', protocol: 2, name: 7, token }, 'Enter a name of 1 to 20 characters, with no hidden characters.'],
      [{ kind: 'hello', protocol: 2, name: 'Ana', token: 'ABCDEF' }, "That browser id isn't valid."],
      [{ kind: 'hello', protocol: 2, name: 'Ana', token: token.toUpperCase() }, "That browser id isn't valid."],
    ];
    for (const [m, reason] of cases) {
      const c = await s.open();
      if (typeof m === 'string') c.sendRaw(m);
      else c.send(m as Record<string, unknown>);
      expect(await c.next('goodbye'), JSON.stringify(m)).toEqual({ kind: 'goodbye', reason });
      await c.closed;
    }
    const ok = await s.open();
    ok.send({ kind: 'hello', protocol: 2, name: `  ${'x'.repeat(20)} `, token });
    await ok.next('welcome');
  });

  it('create gives a 6-letter code and seats the host', async () => {
    const s = await start();
    const host = await s.connect('Ana');
    host.send({ kind: 'createRoom', mapId: 'ridge' });
    const { room } = await host.next('room');
    expect(room.code).toHaveLength(6);
    expect(isRoomCode(room.code)).toBe(true);
    expect([...room.code].every((ch) => ROOM_CODE_ALPHABET.includes(ch))).toBe(true);
    expect(room.hostSeat).toBe(0);
    expect(room.yourSeat).toBe(0);
    expect(room.inMatch).toBe(false);
    expect(room.gameId).toBeNull();
    expect(room.away).toEqual([]);
    expect(room.requests).toEqual([]);
    const seats = room.lobby.lobby.seats;
    expect(seats[0]).toMatchObject({ kind: 'Human', name: 'Ana' });
    expect(seats[1]).toMatchObject({ kind: 'Open' });
    expect(room.lobby.lobby.mapId).toBe('ridge');
    expect(room.lobby.lobby.mapName).toBe(loadGameData().maps.find((m) => m.id === 'ridge')!.name);
    expect(s.registry.find(room.code)?.members.map((m) => m.name)).toEqual(['Ana']);
  });

  it('codes are fresh: an injected random that repeats a used code gets a different one', async () => {
    // The first two codes would be the same ("AAAAAA"); the second room must not reuse it.
    const draws = [...Array(12).fill(0), ...Array(6).fill(0.99)];
    const s = await start({ random: () => draws.shift() ?? 0.5 });
    const a = await hostRoom(s, 'Ana');
    const b = await hostRoom(s, 'Ben');
    expect(a.code).toBe('AAAAAA');
    expect(b.code).toBe('999999');
  });

  it('an unknown map is refused when creating a room', async () => {
    const s = await start();
    const host = await s.connect('Ana');
    host.send({ kind: 'createRoom', mapId: 'nowhere' });
    expect((await host.next('lobbyRefused')).reason).toBe('No map has that id.');
    expect(host.isOpen()).toBe(true);
  });

  it('a second browser joins by code, in either case, and both see two seats', async () => {
    const s = await start();
    const { host, code } = await hostRoom(s);
    const ben = await s.connect('Ben');
    ben.send({ kind: 'joinRoom', code: `  ${code.toLowerCase()} ` });
    const benRoom = (await ben.next('room')).room;
    const hostRoomNow = (await host.next('room')).room;
    for (const r of [benRoom, hostRoomNow]) {
      expect(r.code).toBe(code);
      expect(r.hostSeat).toBe(0);
      expect(r.lobby.lobby.seats.slice(0, 2).map((x) => [x.kind, x.name])).toEqual([
        ['Human', 'Ana'],
        ['Human', 'Ben'],
      ]);
    }
    expect(benRoom.yourSeat).toBe(1);
    expect(hostRoomNow.yourSeat).toBe(0);

    // Upper case works too: a third browser on a room with no open seat gets the lobby's own reason.
    const cy = await s.connect('Cy');
    cy.send({ kind: 'joinRoom', code });
    expect((await cy.next('lobbyRefused')).reason).toBe('The lobby is full.');
    // A taken name is the lobby's reason too.
    const room = s.registry.find(code)!;
    room.apply((l) => lobby.setKind(l, 2, 'Open', 0));
    const ana2 = await s.connect('ana');
    ana2.send({ kind: 'joinRoom', code });
    expect((await ana2.next('lobbyRefused')).reason).toBe('Someone in the lobby is already called ana.');
    // No token ever reaches a browser.
    const everything = [host, ben, cy, ana2].map((c) => JSON.stringify(c.all())).join();
    for (const c of [host, ben, cy, ana2]) expect(everything).not.toContain(c.token);
  });

  it('an unknown code is refused', async () => {
    const s = await start();
    await hostRoom(s);
    const ben = await s.connect('Ben');
    ben.send({ kind: 'joinRoom', code: 'ZZZZZZ' });
    expect(await ben.next('lobbyRefused')).toEqual({ kind: 'lobbyRefused', reason: 'No room has that code.' });
    ben.send({ kind: 'joinRoom', code: 'not a code' });
    expect(await ben.next('lobbyRefused')).toEqual({ kind: 'lobbyRefused', reason: 'No room has that code.' });
    expect(ben.isOpen()).toBe(true);
  });

  it('the sixth wrong code in a minute closes the connection', async () => {
    const s = await start();
    const { host, code } = await hostRoom(s);
    const ben = await s.connect('Ben');
    const wrong = async (): Promise<void> => {
      ben.send({ kind: 'joinRoom', code: 'ZZZZZZ' });
      expect((await ben.next('lobbyRefused')).reason).toBe('No room has that code.');
    };
    // Five wrong codes, then a minute passes: the window starts over.
    for (let i = 0; i < 5; i++) await wrong();
    s.clock.advance(60_001);
    for (let i = 0; i < 4; i++) await wrong();
    s.clock.advance(30_000);
    await wrong(); // five in the last minute
    s.clock.advance(29_000);
    ben.send({ kind: 'joinRoom', code: 'ZZZZZZ' });
    expect(await ben.next('goodbye')).toEqual({ kind: 'goodbye', reason: 'Too many wrong room codes.' });
    await ben.closed;
    // The room and its host are untouched.
    expect(host.isOpen()).toBe(true);
    expect(s.registry.find(code)?.members).toHaveLength(1);
  });

  it('malformed messages are refused without closing the room', async () => {
    const s = await start();
    const { host, code } = await hostRoom(s);
    const ben = await s.connect('Ben');
    ben.send({ kind: 'joinRoom', code });
    await ben.next('room');
    await host.next('room');
    const room = s.registry.find(code)!;
    const before = room.lobby;
    const bad: (string | Record<string, unknown>)[] = [
      '{not json',
      '[1,2',
      '"just a string"',
      'null',
      { kind: 'nope' },
      { kind: 'joinRoom' },
      { kind: 'joinRoom', code: 42 },
      { kind: 'createRoom', mapId: 'ridge' }, // already in a room
      { kind: 'hello', protocol: 2, name: 'Ana', token: '0123456789abcdef0123456789abcdef' }, // already said hello
      '{"kind":"nope","x":{"$big":"12z"}}',
      '{"kind":"joinRoom","code":{"$what":1}}',
      { kind: 'lobby' },
    ];
    for (const m of bad) {
      if (typeof m === 'string') host.sendRaw(m);
      else host.send(m);
      expect(await host.next('lobbyRefused'), JSON.stringify(m)).toEqual({ kind: 'lobbyRefused', reason: NOT_UNDERSTOOD });
      expect(room.lobby).toBe(before);
      expect(host.isOpen()).toBe(true);
      expect(ben.isOpen()).toBe(true);
    }
    expect(s.registry.find(code)).toBe(room);
    expect(room.members.map((m) => m.name)).toEqual(['Ana', 'Ben']);
    // Neither got a room broadcast out of it.
    expect(ben.all().filter((m) => m.kind === 'room')).toHaveLength(1);
    // A browser outside any room can't leave one.
    const cy = await s.connect('Cy');
    cy.send({ kind: 'leaveRoom' });
    expect((await cy.next('lobbyRefused')).reason).toBe(NOT_UNDERSTOOD);
  });

  it('an oversized message closes only that connection', async () => {
    const s = await start();
    const { host, code } = await hostRoom(s);
    const ben = await s.connect('Ben');
    ben.send({ kind: 'joinRoom', code });
    await ben.next('room');
    await host.next('room');
    ben.sendRaw(JSON.stringify({ kind: 'joinRoom', code: 'x'.repeat(300 * 1024) }));
    expect(await ben.next('goodbye')).toEqual({ kind: 'goodbye', reason: 'Message too large.' });
    await ben.closed;
    // Ben's seat opened again; the host stays.
    const { room } = await host.next('room');
    expect(room.lobby.lobby.seats[1]).toMatchObject({ kind: 'Open', name: null });
    expect(host.isOpen()).toBe(true);
    expect(s.registry.find(code)?.members.map((m) => m.name)).toEqual(['Ana']);
    // A frame just under the limit is only "not understood".
    host.sendRaw(JSON.stringify({ kind: 'nope', pad: 'x'.repeat(200 * 1024) }));
    expect((await host.next('lobbyRefused')).reason).toBe(NOT_UNDERSTOOD);
  });

  it('the room is deleted when its last human leaves, and after 30 idle minutes', async () => {
    const s = await start();
    const { host, code } = await hostRoom(s);
    const ben = await s.connect('Ben');
    ben.send({ kind: 'joinRoom', code });
    await ben.next('room');
    await host.next('room');

    // Leaving by message: the other member sees the seat open.
    ben.send({ kind: 'leaveRoom' });
    const { room } = await host.next('room');
    expect(room.lobby.lobby.seats[1]).toMatchObject({ kind: 'Open' });
    expect(ben.isOpen()).toBe(true);
    expect(s.registry.find(code)).toBeDefined();

    // The last human goes (by closing the socket): the room is gone and its code is unknown.
    host.close();
    await host.closed;
    await until(() => s.registry.find(code) === undefined);
    ben.send({ kind: 'joinRoom', code });
    expect((await ben.next('lobbyRefused')).reason).toBe('No room has that code.');

    // A room with nobody connected (a seat whose browser dropped out) goes after ROOM_IDLE_MS.
    expect(ROOM_IDLE_MS).toBe(30 * 60_000);
    const ghost: Member = { id: 999, name: 'Ghost', token: 'f'.repeat(32), send: () => {}, goodbye: () => {} };
    const idle = s.registry.create(ghost, 'ridge');
    for (let i = 1; i < 8; i++) idle.act(ghost, { kind: 'setKind', seat: i, seatKind: i === 1 ? 'Computer' : 'Closed' });
    idle.act(ghost, { kind: 'setArmy', cardIds: ['warden_halveth', 'chainspeaker_orra'] });
    idle.act(ghost, { kind: 'setReady', ready: true });
    expect(idle.act(ghost, { kind: 'startMatch' })).toBeNull();
    idle.leave(ghost); // mid-match its seat is kept (away), so the room stays with nobody connected
    s.clock.advance(ROOM_IDLE_MS - 1);
    s.registry.sweep();
    expect(s.registry.find(idle.code)).toBe(idle);
    s.clock.advance(1);
    s.registry.sweep();
    expect(s.registry.find(idle.code)).toBeUndefined();

    // A room with someone connected is never swept.
    const busy = await hostRoom(s, 'Dee');
    s.clock.advance(ROOM_IDLE_MS * 3);
    s.registry.sweep();
    expect(s.registry.find(busy.code)).toBeDefined();
  });

  it('Lobby_ReachesClients_WithTheirOwnView', async () => {
    const s = await start();
    const { host, code } = await hostRoom(s);
    const ben = await s.connect('Ben');
    ben.send({ kind: 'joinRoom', code });
    await ben.next('room');
    await host.next('room');

    const { cards } = loadGameData();
    const room = s.registry.find(code)!;
    const army = ['warden_halveth', 'chainspeaker_orra'];
    expect(room.apply((l) => lobby.setArmy(l, 0, army, cards))).toBeNull();
    expect(room.apply((l) => lobby.setArmy(l, 1, army, cards))).toBeNull();
    expect(room.apply((l) => lobby.setReady(l, 1, true, cards))).toBeNull();
    // A refused change is returned and broadcasts nothing.
    expect(room.apply((l) => lobby.setReady(l, 8, true, cards))).toBe('No such seat.');
    for (const c of [host, ben]) for (let i = 0; i < 3; i++) await c.next('room');
    await new Promise((r) => setTimeout(r, 50));
    const rooms = (c: TestClient) => c.all().flatMap((m) => (m.kind === 'room' ? [m.room] : []));
    expect(rooms(host)).toHaveLength(5); // create, Ben joins, three changes
    expect(rooms(ben)).toHaveLength(4);
    const h = rooms(host).at(-1)!;
    const b = rooms(ben).at(-1)!;
    expect(h.yourSeat).toBe(0);
    expect(b.yourSeat).toBe(1);
    expect(b.lobby.lobby.seats[1]?.ready).toBe(true);
    expect(b.lobby.lobby.seats[1]?.army).toEqual(army);
    expect(b.lobby.lobby.seats[0]?.army).toEqual([]); // armies hidden by default
    expect(h.lobby.lobby.seats[0]?.army).toEqual(army);
    expect(h.lobby.lobby.seats[1]?.army).toEqual([]);
    expect(b.lobby).toEqual(lobby.viewFor(room.lobby, 1));
    expect(h.lobby).toEqual(lobby.viewFor(room.lobby, 0));
  });
});

async function until(f: () => boolean, timeoutMs = 2000): Promise<void> {
  const end = Date.now() + timeoutMs;
  while (!f()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 5));
  }
}
