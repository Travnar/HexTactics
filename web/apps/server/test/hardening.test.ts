import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { type Socket, connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { originAllowed } from '../src/limits';
import { createServer } from '../src/server';
import { type TestServer, startTestServer } from './helpers';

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
});
