// The content stamp written into every build as version.json. The host command compares the deployed page's stamp with
// this checkout's, to know whether a page loaded from elsewhere runs the same rules, protocol and data as this server.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROTOCOL_VERSION } from '@shackle/protocol';

export type BuildStamp = { readonly protocol: number; readonly content: string };

export const STAMP_FILE = 'version.json';

// What a host's server and a page loaded from elsewhere must agree on. A later slice that adds web-only game data adds its folder here.
export const STAMP_SOURCES: readonly string[] = [
  'web/packages/rules/src', 'web/packages/protocol/src', 'web/packages/lobby/src', 'data',
];

export const REPO_ROOT: string = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..');

// Every regular file under a folder, as paths relative to repoRoot written with '/'.
const filesUnder = (repoRoot: string, folder: string): string[] => {
  const out: string[] = [];
  const walk = (rel: string): void => {
    for (const entry of readdirSync(join(repoRoot, rel), { withFileTypes: true })) {
      const path = `${rel}/${entry.name}`;
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile()) out.push(path);
    }
  };
  if (!statSync(join(repoRoot, folder), { throwIfNoEntry: false })?.isDirectory())
    throw new Error(`Stamp source folder not found: ${folder} (under ${repoRoot})`);
  walk(folder.replace(/\\/g, '/').replace(/\/+$/, ''));
  return out;
};

// Paths sort by plain code unit, never by locale, and line endings count as \n, so Windows (CRLF) and Linux agree.
export const buildStamp = (repoRoot: string, sources: readonly string[] = STAMP_SOURCES): BuildStamp => {
  const paths = sources.flatMap((s) => filesUnder(repoRoot, s)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const hash = createHash('sha256');
  for (const path of paths) {
    const text = readFileSync(join(repoRoot, path), 'utf8').replace(/\r\n/g, '\n');
    hash.update(`${path}\0${text}\0`);
  }
  return { protocol: PROTOCOL_VERSION, content: hash.digest('hex').slice(0, 16) };
};

export const sameStamp = (local: BuildStamp, other: unknown): boolean => {
  if (typeof other !== 'object' || other === null) return false;
  const o = other as { protocol?: unknown; content?: unknown };
  return o.protocol === local.protocol && o.content === local.content;
};
