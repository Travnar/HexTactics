// A build check, run by `npm run build` (so by `npm start` and the Pages workflow too): the client's production bundle
// (apps/client/dist) must not read `?token=` from the address. That override exists only for dev builds (identity.ts,
// under `import.meta.env.DEV`), so two tabs can be two players.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../apps/client/dist/assets/', import.meta.url));
const reads = /\.get\(\s*[`"']token[`"']\s*\)/;

// Positive control: the pattern must catch the ways a bundler writes the dev build's read (checked against a real
// NODE_ENV=development build too: it fails there).
const samples = ['new URLSearchParams(e).get("token")', 'new URLSearchParams(e).get(`token`)', "p.get('token')", 'x.get( "token" )'];
const missed = samples.filter((t) => !reads.test(t));
if (missed.length > 0 || reads.test('get("tokens")') || reads.test('this.token=vt(this.storage)')) {
  console.error(`check-no-dev-token's pattern is broken (it misses: ${missed.join(', ') || 'nothing'}, or matches a non-read).`);
  process.exit(1);
}
const files = readdirSync(dir).filter((f) => f.endsWith('.js'));
const bad = files.filter((f) => reads.test(readFileSync(dir + f, 'utf8')));
if (files.length === 0) {
  console.error('No built client in apps/client/dist: run `npm run build` first.');
  process.exit(1);
}
if (bad.length > 0) {
  console.error(`The production bundle reads ?token= (dev only): ${bad.join(', ')}`);
  process.exit(1);
}
console.log(`OK: none of ${files.length} built scripts reads ?token=.`);
