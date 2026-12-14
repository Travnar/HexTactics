// `npm run host`: game night from this computer. Starts the room server on 127.0.0.1 and a Cloudflare quick tunnel to it, then prints
// (and opens) the link to send friends. Friends load the game from GitHub Pages when it has this checkout's build, and from this
// computer, through the tunnel, when it doesn't. Only glue: every decision is in stamp.ts, pages.ts and tunnel.ts.
//
// PORT (default 8787), PAGES_URL (default: from the git remote) and ALLOWED_ORIGINS (comma-separated page URLs whose sockets are
// taken, besides the Pages address) are read from the environment. `--no-open` prints the link without opening it.
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createServer, type RunningServer } from '../server';
import { chooseMode, fetchDeployedStamp, pagesLink, pagesUrlFromRemote, roomLink, type HostMode } from './pages';
import { REPO_ROOT, buildStamp } from './stamp';
import {
  GIVE_UP, INSTALL_HELP, findCloudflared, keepTunnel, spawnTunnel, tunnelName, waitUntilReachable,
} from './tunnel';

const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};

const bin = findCloudflared() ?? fail(INSTALL_HELP);

// The Pages address: PAGES_URL, else the git remote's. The remote can carry a token, so it is never printed.
const pagesUrlOverride = (text: string): string => {
  let url: URL | null = null;
  try {
    url = new URL(text);
  } catch {
    // not an address
  }
  if (url === null || (url.protocol !== 'http:' && url.protocol !== 'https:'))
    return fail('PAGES_URL must be a web address, such as https://<owner>.github.io/<repo>/.');
  return text.endsWith('/') ? text : `${text}/`;
};

const remoteUrl = (): string | null => {
  const run = spawnSync('git', ['remote', 'get-url', 'origin'], {
    cwd: REPO_ROOT, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
  });
  return run.status === 0 ? run.stdout : null;
};

const configured = (process.env.PAGES_URL ?? '').trim();
const remote = configured === '' ? remoteUrl() : null;
const pagesUrl = configured !== '' ? pagesUrlOverride(configured) : remote === null ? null : pagesUrlFromRemote(remote);

if (pagesUrl !== null) console.log('Checking the game on GitHub Pages…');
const mode: HostMode = chooseMode(pagesUrl, buildStamp(REPO_ROOT), pagesUrl === null ? null : await fetchDeployedStamp(pagesUrl));

if (mode.kind === 'local') {
  console.log(mode.why);
  // Pages-style settings in this shell would break the build, so they are cleared: this one is served from the tunnel's own address.
  const env: NodeJS.ProcessEnv = { ...process.env, BASE_PATH: '/' };
  delete env.VITE_ONLINE;
  const build = spawnSync('npm', ['run', 'build'], {
    cwd: fileURLToPath(new URL('../../../../', import.meta.url)), stdio: 'inherit', env, shell: process.platform === 'win32',
  });
  if (build.status !== 0) fail("The build failed, so game night can't start.");
}

const port = Number(process.env.PORT ?? 8787);
const extraOrigins = (process.env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter((s) => s !== '');

let server: RunningServer;
try {
  server = await createServer({
    port,
    host: '127.0.0.1',
    staticDir: mode.kind === 'local' ? fileURLToPath(new URL('../../../client/dist/', import.meta.url)) : null,
    allowedOrigins: mode.kind === 'pages' ? [mode.pagesUrl, ...extraOrigins] : extraOrigins,
    behindTunnel: true,
  });
} catch (err) {
  if ((err as NodeJS.ErrnoException).code === 'EADDRINUSE')
    fail(`Port ${port} is in use: is game night already running? Or set PORT to another port.`);
  throw err;
}

const openInBrowser = (link: string): void => {
  const [cmd, args]: [string, string[]] = process.platform === 'win32'
    ? ['rundll32', ['url.dll,FileProtocolHandler', link]]
    : process.platform === 'darwin' ? ['open', [link]] : ['xdg-open', [link]];
  try {
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => undefined); // the link is printed anyway
    child.unref();
  } catch {
    // the link is printed anyway
  }
};

const noOpen = process.argv.slice(2).includes('--no-open');
let newest = -1; // the highest `restarts` seen: an older address's banner is no longer true
let tunnel: { stop(): void } | null = null;
let closing = false;

const shutdown = (code: number): void => {
  if (closing) process.exit(code); // a second signal while closing
  closing = true;
  tunnel?.stop();
  void server.close().then(() => process.exit(code), () => process.exit(code));
};
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => shutdown(0));

const onUrl = async (url: string, restarts: number): Promise<void> => {
  newest = Math.max(newest, restarts);
  const link = mode.kind === 'pages' ? pagesLink(mode.pagesUrl, tunnelName(url)) : `${url}/`;
  const reachable = await waitUntilReachable(url);
  if (closing || restarts < newest) return;
  const slow = reachable ? [] : ['  It may take a minute to start working.'];

  if (restarts > 0) {
    const codes = server.registry.matchCodes();
    const rooms = codes.length === 0
      ? [link]
      : codes.map((code) => mode.kind === 'pages' ? roomLink(mode.pagesUrl, code, tunnelName(url)) : roomLink(`${url}/`, code, null));
    console.log([
      'The tunnel restarted, so the link changed. Send your friends the new room link: players in a match take their seats back when they open it. A lobby has to be made again.',
      ...rooms.map((r) => `  ${r}`),
      ...slow,
    ].join('\n'));
    return;
  }

  console.log([
    'Game night is ready.',
    `  ${link}`,
    ...(mode.kind === 'local' ? [`  Friends load the game from this computer: ${mode.why}`] : []),
    ...slow,
    `${noOpen ? 'Open it in your browser.' : 'Your browser opens it now.'} Choose Play online, create a room, and send your friends the room link from the lobby.`,
    'Keep this window open and this computer awake while you play. Ctrl+C ends game night.',
  ].join('\n'));
  if (!noOpen) openInBrowser(link);
};

console.log('Starting the public link…');
tunnel = keepTunnel({
  start: () => spawnTunnel(bin, server.port),
  onUrl: (url, restarts) => void onUrl(url, restarts),
  onGiveUp: () => {
    console.error(GIVE_UP);
    shutdown(1);
  },
});
if (closing) tunnel.stop(); // it gave up before this line
