import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { type Socket, connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PROTOCOL_VERSION } from '@shackle/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { NO_ROOM, SERVER_FULL, TOO_MANY_CODES, TOO_MANY_CONNECTIONS, TOO_MANY_ROOMS } from '../src/connection';
import { clientAddress, originAllowed } from '../src/limits';
import { createServer } from '../src/server';
import { type TestClient, type TestServer, randomToken, settle, startTestServer } from './helpers';

/** Opens a socket and resolves 'open', or the HTTP status of a refused upgrade. Leaves nothing open behind. */
function tryOpen(url: string, headers: Record<string, string>): Promise<'open' | number> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers });
    ws.once('open', () => {
      ws.once('close', () => resolve('open'));
      ws.close();
    });
    ws.once('unexpected-response', (req, res) => {
      res.resume();
      req.destroy();
      resolve(res.statusCode ?? 0);
    });
    ws.once('error', (e) => {
      // A refusal that ends the socket without a status; `unexpected-response` handles the rest.
      if (ws.readyState !== WebSocket.CLOSED && ws.readyState !== WebSocket.CLOSING) reject(e);
    });
  });
}

function post(port: number): Promise<{ status: number; nosniff: string | undefined }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, method: 'POST', path: '/', agent: false }, (res) => {
      res.resume();
      res.once('end', () => resolve({ status: res.statusCode ?? 0, nosniff: res.headers['x-content-type-options'] as string | undefined }));
    });
    req.once('error', reject);
    req.end();
  });
}

async function get(port: number, path: string): Promise<{ status: number; nosniff: string | undefined }> {
  const r = await fetch(`http://127.0.0.1:${port}${path}`, { headers: { Connection: 'close' } });
  await r.arrayBuffer();
  return { status: r.status, nosniff: r.headers.get('x-content-type-options') ?? undefined };
}

/** A raw upgrade from another site; resolves with the client socket once the 403 has been read. */
function refusedUpgrade(port: number): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const sock = connect(port, '127.0.0.1', () => {
      sock.write(
        `GET /ws HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nOrigin: https://evil.example\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n` +
        'Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n',
      );
    });
    sock.once('error', reject);
    sock.once('data', (d) => {
      expect(d.toString()).toContain('403');
      sock.removeListener('error', reject);
      sock.on('error', () => {});
      resolve(sock);
    });
  });
}

describe('server hardening', () => {
  let s: TestServer | undefined;
  let dir: string | undefined;
  const start = async (o: Parameters<typeof startTestServer>[0] = {}): Promise<TestServer> => (s = await startTestServer(o));
  afterEach(async () => {
    await s?.close();
    s = undefined;
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });

  it('every answer says nosniff', async () => {
    dir = mkdtempSync(join(tmpdir(), 'shackle-nosniff-'));
    writeFileSync(join(dir, 'index.html'), '<p>hi</p>');
    const t = await start({ staticDir: dir });
    expect(await get(t.port, '/')).toEqual({ status: 200, nosniff: 'nosniff' });
    expect(await get(t.port, '/missing.js')).toEqual({ status: 404, nosniff: 'nosniff' });
    expect(await post(t.port)).toEqual({ status: 405, nosniff: 'nosniff' });
  });

  it("refuses another site's socket; its own pages, allowed pages and non-browsers get in", async () => {
    const t = await start({ allowedOrigins: ['https://travnar.github.io'] });
    expect(await tryOpen(t.url, { Origin: 'https://evil.example' })).toBe(403);
    expect(await tryOpen(t.url, { Origin: 'null' })).toBe(403);
    expect(await tryOpen(t.url, { Origin: `http://127.0.0.1:${t.port}` })).toBe('open'); // the request's own host
    expect(await tryOpen(t.url, { Origin: 'https://travnar.github.io' })).toBe('open');
    expect(await tryOpen(t.url, {})).toBe('open'); // no Origin: not a browser
  });

  it('originAllowed compares whole origins', () => {
    expect(originAllowed('https://travnar.github.io', 'x', ['https://travnar.github.io/HexTactics/'])).toBe(true);
    expect(originAllowed('https://travnar.github.io.evil.example', 'x', ['https://travnar.github.io'])).toBe(false);
    expect(originAllowed('http://travnar.github.io', 'x', ['https://travnar.github.io'])).toBe(false);
    expect(originAllowed('https://calm-river-1234.trycloudflare.com', 'calm-river-1234.trycloudflare.com', [])).toBe(true);
    expect(originAllowed('https://a.trycloudflare.com', 'b.trycloudflare.com', [])).toBe(false);
  });

  it('originAllowed: no Origin passes; junk entries and a missing host never match or throw', () => {
    expect(originAllowed(undefined, undefined, [])).toBe(true);
    expect(originAllowed('https://a.example', 'a.example', ['not a url', ''])).toBe(true);
    expect(originAllowed('https://a.example', undefined, ['not a url', ''])).toBe(false);
    expect(originAllowed('https://a.example', undefined, ['not a url', 'https://a.example'])).toBe(true);
    expect(originAllowed('https://A.example', 'a.EXAMPLE', [])).toBe(true);
  });

  it('a client that resets right after the 403 does not take the server down', async () => {
    const t = await start();
    const sock = await refusedUpgrade(t.port);
    sock.resetAndDestroy();
    await new Promise((ok) => setTimeout(ok, 100));
    expect(await tryOpen(t.url, {})).toBe('open');
  });

  it('a client that keeps its side open after the 403 does not stop close()', async () => {
    const t = await start();
    const sock = await refusedUpgrade(t.port);
    const closed = await Promise.race([
      t.close().then(() => true),
      new Promise<boolean>((ok) => setTimeout(() => ok(false), 1500)),
    ]);
    s = undefined;
    sock.destroy();
    expect(closed).toBe(true);
  });

  it('listens only on the address it is given', async () => {
    const r = await createServer({ port: 0, staticDir: null, host: '127.0.0.1', sweepIntervalMs: 0, heartbeatMs: 0 });
    expect(r.address).toBe('127.0.0.1');
    await r.close();
  });

  describe('per-address limits', () => {
    const cf = (ip: string): Record<string, string> => ({ 'CF-Connecting-IP': ip });

    it('five friends on one network all get in (the default limits)', async () => {
      const t = await start({ behindTunnel: true });
      const ana = await t.connect('Ana', undefined, cf('203.0.113.5'));
      ana.send({ kind: 'createRoom', mapId: 'ridge' });
      const code = (await ana.next('room')).room.code;
      for (let i = 1; i <= 4; i++) ana.send({ kind: 'lobby', action: { kind: 'setKind', seat: i, seatKind: 'Open' } });
      await settle();
      for (const name of ['Ben', 'Cal', 'Dee', 'Eve']) {
        const g = await t.connect(name, undefined, cf('203.0.113.5'));
        g.send({ kind: 'joinRoom', code });
        await g.next('room');
      }
    });

    it('behind the tunnel, sockets are counted per CF-Connecting-IP', async () => {
      const t = await start({ behindTunnel: true, limits: { socketsPerAddress: 2 } });
      await t.connect('Ana', undefined, cf('203.0.113.5'));
      await t.connect('Ben', undefined, cf('203.0.113.5'));
      expect(await (await t.open(cf('203.0.113.5'))).next('goodbye')).toEqual({ kind: 'goodbye', reason: TOO_MANY_CONNECTIONS });
      await t.connect('Cal', undefined, cf('198.51.100.7')); // another address gets in
    });

    it('a closed socket gives its place back, and a refused one takes nothing from the others', async () => {
      const t = await start({ limits: { socketsPerAddress: 1 } });
      const ana = await t.connect('Ana');
      const refused = await t.open();
      await refused.next('goodbye');
      await refused.closed; // its close must not give Ana's place away
      expect((await (await t.open()).next('goodbye')).reason).toBe(TOO_MANY_CONNECTIONS);
      ana.close();
      await ana.closed;
      await vi.waitFor(async () => {
        const c = await t.open();
        c.send({ kind: 'hello', protocol: PROTOCOL_VERSION, name: 'Ben', token: randomToken() });
        await c.next('welcome', 500);
      });
    });

    it("a refused socket's bad frames can't crash the server", async () => {
      const escaped: unknown[] = [];
      const onUncaught = (e: unknown): void => { escaped.push(e); };
      process.on('uncaughtException', onUncaught);
      try {
        const t = await start({ limits: { socketsPerAddress: 1 } });
        await t.connect('Ana');
        // A raw client: the handshake, then (in the same write) a masked frame announcing 2 MiB, over the frame limit.
        const sock = connect(t.port, '127.0.0.1');
        sock.on('error', () => {});
        sock.write(
          Buffer.concat([
            Buffer.from(
              `GET /ws HTTP/1.1\r\nHost: 127.0.0.1:${t.port}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n` +
              'Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n',
            ),
            Buffer.from([0x82, 0xff, 0, 0, 0, 0, 0, 0x20, 0, 0, 1, 2, 3, 4]),
          ]),
        );
        await new Promise((ok) => setTimeout(ok, 300));
        sock.destroy();
        expect(escaped).toEqual([]);
        expect((await (await t.open()).next('goodbye')).reason).toBe(TOO_MANY_CONNECTIONS); // still up
      } finally {
        process.off('uncaughtException', onUncaught);
      }
    });

    it('CF-Connecting-IP counts for nothing unless behind the tunnel, and only as one address', async () => {
      const t = await start({ limits: { socketsPerAddress: 1 } });
      await t.connect('Ana', undefined, cf('203.0.113.5'));
      expect((await (await t.open(cf('198.51.100.7'))).next('goodbye')).reason).toBe(TOO_MANY_CONNECTIONS);
      const req = (h: string) => ({ headers: { 'cf-connecting-ip': h }, socket: { remoteAddress: '127.0.0.1' } }) as never;
      expect(clientAddress(req('2001:db8::1'), true)).toBe('2001:db8::1');
      expect(clientAddress(req('1.2.3.4, 5.6.7.8'), true)).toBe('127.0.0.1');
      expect(clientAddress(req('2001:db8::1'), false)).toBe('127.0.0.1');
    });

    it('wrong room codes count per address, across sockets, and never block a right one', async () => {
      const t = await start({ behindTunnel: true });
      const ana = await t.connect('Ana', undefined, cf('203.0.113.5'));
      ana.send({ kind: 'createRoom', mapId: 'ridge' });
      const code = (await ana.next('room')).room.code;
      const ben = await t.connect('Ben', undefined, cf('198.51.100.7'));
      for (let i = 0; i < 5; i++) {
        ben.send({ kind: 'joinRoom', code: 'ZZZZ' });
        expect((await ben.next('lobbyRefused')).reason).toBe(NO_ROOM);
      }
      ben.close();
      await ben.closed;
      const ben2 = await t.connect('Ben', undefined, cf('198.51.100.7'));
      ben2.send({ kind: 'joinRoom', code: 'ZZZZ' });
      expect((await ben2.next('goodbye')).reason).toBe(TOO_MANY_CODES);
      const cal = await t.connect('Cal', undefined, cf('192.0.2.9'));
      cal.send({ kind: 'joinRoom', code: 'ZZZZ' });
      expect((await cal.next('lobbyRefused')).reason).toBe(NO_ROOM);
      const dee = await t.connect('Dee', undefined, cf('198.51.100.7'));
      dee.send({ kind: 'joinRoom', code });
      await dee.next('room');
    });

    it('caps the rooms one address has open, and the rooms in all', async () => {
      const t = await start({ behindTunnel: true, limits: { roomsPerAddress: 1, rooms: 2 } });
      const create = async (name: string, ip: string): Promise<{ c: TestClient; got: Promise<string> }> => {
        const c = await t.connect(name, undefined, cf(ip));
        c.send({ kind: 'createRoom', mapId: 'ridge' });
        const got = Promise.race([c.next('room').then(() => 'room'), c.next('lobbyRefused').then((m) => m.reason)]);
        return { c, got };
      };
      const ana = await create('Ana', '203.0.113.5');
      expect(await ana.got).toBe('room');
      expect(await (await create('Ben', '203.0.113.5')).got).toBe(TOO_MANY_ROOMS);
      ana.c.send({ kind: 'leaveRoom' });
      await vi.waitFor(() => expect(t.registry.size).toBe(0));
      expect(await (await create('Ben', '203.0.113.5')).got).toBe('room');
      expect(await (await create('Cal', '198.51.100.7')).got).toBe('room');
      expect(await (await create('Dee', '192.0.2.9')).got).toBe(SERVER_FULL);
    });
  });
});
