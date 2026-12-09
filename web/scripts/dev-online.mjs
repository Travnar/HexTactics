// `npm run dev:online`: the room server (tsx watch, port 8787) and the client's Vite dev server (port 5173, which
// proxies /ws to 8787) together in one terminal. Ctrl+C, or either one stopping, stops both. On Windows each is ended
// with its whole process tree (tsx watch runs the server in a child process that would otherwise keep port 8787).
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const web = fileURLToPath(new URL('..', import.meta.url));
const client = fileURLToPath(new URL('../apps/client/', import.meta.url));
const node = process.execPath;
const bin = (path) => fileURLToPath(new URL(`../node_modules/${path}`, import.meta.url));

// Vite's `predev` step: the free models, fonts and UI art into public/assets.
const copied = spawnSync(node, ['scripts/copy-assets.mjs'], { cwd: client, stdio: 'inherit' });
if (copied.status !== 0) process.exit(copied.status ?? 1);

const children = [
  { name: 'server', proc: spawn(node, [bin('tsx/dist/cli.mjs'), 'watch', 'apps/server/src/main.ts'], { cwd: web, stdio: 'inherit' }) },
  { name: 'client', proc: spawn(node, [bin('vite/bin/vite.js')], { cwd: client, stdio: 'inherit' }) },
];

let stopping = false;
function stopAll(code) {
  if (stopping) return;
  stopping = true;
  for (const { proc } of children) {
    if (proc.exitCode !== null || proc.pid === undefined) continue;
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
    else proc.kill('SIGTERM');
  }
  process.exitCode = code;
}

for (const { name, proc } of children) {
  proc.on('exit', (code, signal) => {
    if (!stopping) console.log(`\n${name} stopped (${signal ?? `exit ${code}`}); stopping the other one too.`);
    stopAll(code === 0 ? 0 : 1);
  });
  proc.on('error', (e) => {
    console.error(`${name} couldn't start: ${e.message}`);
    stopAll(1);
  });
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => stopAll(0));

console.log(
  '\nPlay online locally: open the Local URL Vite prints below (normally http://localhost:5173); it proxies /ws to the\n' +
    'room server on port 8787. Port 8787 itself serves the last production build (npm run build), not this dev code.\n' +
    'Ctrl+C stops both.\n',
);
