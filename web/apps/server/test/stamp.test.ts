// version.json's content stamp: the same on Windows and Linux, and changed by any change to what the rules, protocol and data say.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { PROTOCOL_VERSION } from '@shackle/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { REPO_ROOT, buildStamp, sameStamp } from '../src/host/stamp';

const roots: string[] = [];
const makeRoot = (files: Record<string, string>): string => {
  const root = mkdtempSync(join(tmpdir(), 'stamp-'));
  roots.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
};
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

const SRC = ['src'];
const FILES = { 'src/a.ts': 'one\ntwo\n', 'src/sub/b.json': '{\n  "x": 1\n}\n' };

describe('buildStamp', () => {
  it('hashes the sources whatever their line endings', () => {
    const lf = buildStamp(makeRoot(FILES), SRC);
    const crlf = buildStamp(makeRoot(Object.fromEntries(Object.entries(FILES).map(([p, t]) => [p, t.replace(/\n/g, '\r\n')]))), SRC);
    expect(crlf).toEqual(lf);
    expect(lf.protocol).toBe(PROTOCOL_VERSION);
    expect(lf.content).toMatch(/^[0-9a-f]{16}$/);
  });

  it('a changed, added or renamed file changes the hash', () => {
    const base = buildStamp(makeRoot(FILES), SRC).content;
    const changed = buildStamp(makeRoot({ ...FILES, 'src/a.ts': 'one\nTWO\n' }), SRC).content;
    const added = buildStamp(makeRoot({ ...FILES, 'src/c.ts': '' }), SRC).content;
    const { 'src/a.ts': a, ...rest } = FILES;
    const renamed = buildStamp(makeRoot({ ...rest, 'src/z.ts': a }), SRC).content;
    expect(new Set([base, changed, added, renamed]).size).toBe(4);
  });

  it('a missing source folder is an error that names it', () => {
    expect(() => buildStamp(makeRoot(FILES), ['nope'])).toThrow(/nope/);
  });

  it("this repository's stamp", () => {
    const s = buildStamp(REPO_ROOT);
    expect(s.protocol).toBe(PROTOCOL_VERSION);
    expect(s.content).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe('sameStamp', () => {
  it('wants the same protocol and content, and nothing else counts', () => {
    const s = { protocol: 2, content: 'abcdef0123456789' };
    expect(sameStamp(s, { protocol: 2, content: 'abcdef0123456789' })).toBe(true);
    for (const o of [null, 'x', {}, { protocol: '2', content: s.content }, { protocol: 3, content: s.content }, { protocol: 2, content: '0000000000000000' }])
      expect(sameStamp(s, o)).toBe(false);
  });
});
