// The host command's Pages decision: where the deployed build lives, whether it is this checkout's build, and what to say if not.
import { describe, expect, it } from 'vitest';
import {
  NO_PAGES, PAGES_DIFFERENT, PAGES_UNREADABLE, chooseMode, fetchDeployedStamp, pagesLink, pagesUrlFromRemote, restartLines, roomLink, RESTARTED_LOCAL, RESTARTED_PAGES, RESTARTED_PAGES_NO_MATCH,
} from '../src/host/pages';

const PAGES = 'https://travnar.github.io/HexTactics/';

describe('pagesUrlFromRemote', () => {
  it('finds the Pages address of a github.com remote', () => {
    for (const r of ['https://github.com/Travnar/HexTactics.git', 'https://github.com/Travnar/HexTactics',
      'git@github.com:Travnar/HexTactics.git', 'ssh://git@github.com/Travnar/HexTactics.git\n'])
      expect(pagesUrlFromRemote(r), r).toBe(PAGES);
    expect(pagesUrlFromRemote('https://github.com/Travnar/travnar.github.io.git')).toBe('https://travnar.github.io/');
    expect(pagesUrlFromRemote('https://gitlab.com/x/y.git')).toBeNull();
    expect(pagesUrlFromRemote('')).toBeNull();
  });

  it('accepts a trailing slash, user info, a differently cased host and surrounding whitespace', () => {
    for (const r of ['https://github.com/Travnar/HexTactics/', 'https://user:token@github.com/Travnar/HexTactics.git',
      'HTTPS://GitHub.com/Travnar/HexTactics.git', '  git@GitHub.com:Travnar/HexTactics  \r\n'])
      expect(pagesUrlFromRemote(r), r).toBe(PAGES);
  });

  it('serves a <owner>.github.io repository at the root whatever its case', () => {
    expect(pagesUrlFromRemote('git@github.com:Travnar/Travnar.GitHub.io.git')).toBe('https://travnar.github.io/');
  });

  it('gives null for anything that is not an owner and a repository on github.com', () => {
    for (const r of ['https://github.com/Travnar', 'https://github.com/', 'git@github.com:Travnar',
      'https://github.com/a/b/c', 'https://notgithub.com/a/b.git', 'https://github.com.evil.com/a/b.git',
      'C:\\Code\\HexTactics', 'not a url'])
      expect(pagesUrlFromRemote(r), r).toBeNull();
  });
});

describe('pagesLink', () => {
  it('is the Pages address with the tunnel as ?host=', () => {
    expect(pagesLink(PAGES, 'calm-river-1234')).toBe('https://travnar.github.io/HexTactics/?host=calm-river-1234');
  });
});

describe('fetchDeployedStamp', () => {
  const urlPattern = /^https:\/\/travnar\.github\.io\/HexTactics\/version\.json\?t=\d+$/;
  const answer = (body: string, status = 200): typeof fetch =>
    (async (input: Parameters<typeof fetch>[0]) => {
      expect(String(input)).toMatch(urlPattern);
      return new Response(body, { status });
    }) as typeof fetch;

  it('reads the deployed version.json past any cache', async () => {
    const stamp = { protocol: 2, content: 'abcdef0123456789' };
    expect(await fetchDeployedStamp(PAGES, answer(JSON.stringify(stamp)))).toEqual(stamp);
  });

  it('is null for a 404, an HTML body, a throw, and an answer that never comes', async () => {
    expect(await fetchDeployedStamp(PAGES, answer('<!doctype html><title>404</title>', 404))).toBeNull();
    expect(await fetchDeployedStamp(PAGES, answer('<!doctype html><title>Hello</title>'))).toBeNull();
    expect(await fetchDeployedStamp(PAGES, (async () => { throw new Error('offline'); }) as typeof fetch)).toBeNull();
    const never = ((_input: Parameters<typeof fetch>[0], init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
    })) as typeof fetch;
    expect(await fetchDeployedStamp(PAGES, never, 20)).toBeNull();
  });

  it('is null when the body stalls after the headers', async () => {
    const stalled = ((_input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) { init?.signal?.addEventListener('abort', () => controller.error(init.signal?.reason)); },
      });
      return Promise.resolve(new Response(body, { status: 200 }));
    }) as typeof fetch;
    expect(await fetchDeployedStamp(PAGES, stalled, 20)).toBeNull();
  });
});

describe('chooseMode', () => {
  it("plays from Pages only when its version is this computer's", () => {
    const local = { protocol: 2, content: 'abcdef0123456789' };
    expect(chooseMode(PAGES, local, { ...local })).toEqual({ kind: 'pages', pagesUrl: PAGES });
    expect(chooseMode(null, local, local)).toEqual({ kind: 'local', why: NO_PAGES });
    expect(chooseMode(PAGES, local, null)).toEqual({ kind: 'local', why: PAGES_UNREADABLE });
    expect(chooseMode(PAGES, local, { protocol: 2, content: '0000000000000000' })).toEqual({ kind: 'local', why: PAGES_DIFFERENT });
    expect(chooseMode(PAGES, local, { hello: 1 })).toEqual({ kind: 'local', why: PAGES_DIFFERENT });
  });
});

describe('roomLink', () => {
  it('is the room page under the base, carrying the host only when there is one', () => {
    expect(roomLink('https://travnar.github.io/HexTactics/', 'ABC123', 'calm-river-1234'))
      .toBe('https://travnar.github.io/HexTactics/r/ABC123?host=calm-river-1234');
    expect(roomLink('https://calm-river-1234.trycloudflare.com/', 'ABC123', null))
      .toBe('https://calm-river-1234.trycloudflare.com/r/ABC123');
  });
});

describe('restartLines', () => {
  const pages = { kind: 'pages', pagesUrl: PAGES } as const;
  const local = { kind: 'local', why: 'because' } as const;
  const tunnel = 'https://calm-river-1234.trycloudflare.com';

  it('in pages mode lists the room link of each match, with the new host', () => {
    expect(restartLines(pages, tunnel, 'calm-river-1234', ['ABC123', 'XYZ789'])).toEqual([
      RESTARTED_PAGES,
      `  ${PAGES}r/ABC123?host=calm-river-1234`,
      `  ${PAGES}r/XYZ789?host=calm-river-1234`,
    ]);
  });

  it('in pages mode with no match gives the plain link', () => {
    expect(restartLines(pages, tunnel, 'calm-river-1234', [])).toEqual([RESTARTED_PAGES_NO_MATCH, `  ${PAGES}?host=calm-river-1234`]);
  });

  it("in local mode gives only the plain link: a new address is a new origin, so no seat can come back", () => {
    expect(restartLines(local, tunnel, 'calm-river-1234', ['ABC123'])).toEqual([RESTARTED_LOCAL, `  ${tunnel}/`]);
  });
});
