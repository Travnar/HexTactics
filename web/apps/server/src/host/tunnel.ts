// The host command's public address: a Cloudflare quick tunnel to the room server. cloudflared prints the tunnel's address in its output;
// this file reads it, keeps a tunnel running (a new one when it ends), waits until the address answers, and finds and starts cloudflared.
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { TUNNEL_NAME } from '@shackle/protocol';

const TUNNEL_URL = /https:\/\/([a-z0-9_-]+)\.trycloudflare\.com\b/i;

// cloudflared's address in a line of its output, or null. Never `api.trycloudflare.com` (where it asks for a tunnel), and never a name
// the client's host links would refuse, because the host command prints a link made from it.
export const tunnelUrlFrom = (line: string): string | null => {
  const name = TUNNEL_URL.exec(line)?.[1];
  if (name === undefined || name.toLowerCase() === 'api' || !TUNNEL_NAME.test(name)) return null;
  return `https://${name}.trycloudflare.com`;
};

export const tunnelName = (url: string): string => new URL(url).hostname.split('.')[0] ?? '';

export type TunnelChild = { onLine(cb: (line: string) => void): void; onExit(cb: () => void): void; kill(): void };

export const GIVE_UP =
  "cloudflared stopped 3 times in a row without starting a tunnel. Check this computer's internet connection, then run npm run host again.";
export const TUNNEL_LOST = 'The tunnel stopped. A new one is starting: keep this window open, and the new link prints here.';

export const MAX_RESTART_DELAY_MS = 60_000;

export type KeepTunnelOptions = {
  start: () => TunnelChild;
  onUrl: (url: string, restarts: number) => void;
  onGiveUp: (why: string) => void;
  /** Called once for a tunnel that gave an address and ended, as its replacement starts (never after `stop()`). */
  onLost?: () => void;
  urlTimeoutMs?: number;
  maxFailures?: number;
  restartDelayMs?: number;
  /** Runs `fn` after `ms`; the returned function cancels it. */
  after?: (ms: number, fn: () => void) => () => void;
};

// Starts a tunnel and tells `onUrl` its address (each tunnel's first one only), and starts another whenever it ends. Giving up happens only
// at start-up: `maxFailures` tunnels in a row that end (or are killed after `urlTimeoutMs`, or fail to start) without any address having
// been given. Once one has, a lost tunnel is replaced for as long as the host runs, so game night's rooms outlast an outage. `onLost` is
// how the host says so: it comes as the replacement starts, so a Ctrl+C (whose `stop()` cancels the restart) never prints it.
export const keepTunnel = (opts: KeepTunnelOptions): { stop(): void } => {
  const urlTimeoutMs = opts.urlTimeoutMs ?? 60_000;
  const maxFailures = opts.maxFailures ?? 3;
  const restartDelayMs = opts.restartDelayMs ?? 2_000;
  const after = opts.after ?? ((ms, fn) => { const t = setTimeout(fn, ms); return () => clearTimeout(t); });

  let finished = false; // stopped or given up
  let failures = 0; // in a row
  let withAddress = 0; // tunnels that have given an address
  let lostPending = false; // a tunnel with an address ended, and `onLost` has not been called for it
  let current: TunnelChild | null = null;
  let cancelTimer: (() => void) | null = null;

  const setTimer = (ms: number, fn: () => void): void => { cancelTimer?.(); cancelTimer = after(ms, fn); };
  const clearTimer = (): void => { cancelTimer?.(); cancelTimer = null; };

  // A tunnel that is over: after an address it only restarts; before any address, `maxFailures` failures in a row give up. The wait
  // before the next one doubles with each failure in a row, up to MAX_RESTART_DELAY_MS.
  const ended = (gaveAddress: boolean): void => {
    current = null;
    clearTimer();
    if (gaveAddress) lostPending = true;
    else failures++;
    if (withAddress === 0 && failures >= maxFailures) {
      finished = true;
      opts.onGiveUp(GIVE_UP);
      return;
    }
    setTimer(Math.min(restartDelayMs * 2 ** failures, MAX_RESTART_DELAY_MS), () => {
      if (finished) return;
      if (lostPending) {
        lostPending = false;
        opts.onLost?.();
      }
      launch();
    });
  };

  const launch = (): void => {
    let child: TunnelChild;
    try {
      child = opts.start();
    } catch {
      ended(false); // a start that throws is a tunnel that ended without an address
      return;
    }
    current = child;
    let gaveAddress = false;
    const mine = (): boolean => !finished && current === child;

    setTimer(urlTimeoutMs, () => { if (mine() && !gaveAddress) child.kill(); });
    child.onLine((line) => {
      if (!mine() || gaveAddress) return;
      const url = tunnelUrlFrom(line);
      if (url === null) return;
      gaveAddress = true;
      clearTimer();
      failures = 0;
      opts.onUrl(url, withAddress++);
    });
    child.onExit(() => { if (mine()) ended(gaveAddress); });
  };

  launch();
  return {
    stop() {
      if (finished) return;
      finished = true;
      clearTimer();
      current?.kill();
      current = null;
    },
  };
};

// True at the first answer under 500. A Cloudflare error (5xx) or a throw means "not yet" (cloudflared prints the address seconds before
// Cloudflare routes it); false at the timeout. Each try is cut off at the time left, so no request holds this past `timeoutMs`.
export const waitUntilReachable = async (
  url: string, fetchImpl: typeof fetch = fetch, timeoutMs = 60_000, intervalMs = 2_000,
): Promise<boolean> => {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const left = deadline - Date.now();
    if (left <= 0) return false;
    try {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(left) });
      void res.body?.cancel().catch(() => undefined);
      if (res.status < 500) return true;
    } catch {
      // not yet
    }
    const wait = Math.min(intervalMs, deadline - Date.now());
    if (wait <= 0) return false;
    await new Promise<void>((resolve) => setTimeout(resolve, wait));
  }
};

const runs = (cmd: string): boolean => spawnSync(cmd, ['--version'], { stdio: 'ignore', windowsHide: true }).status === 0;

// The first place cloudflared runs from: $CLOUDFLARED, the PATH, then (Windows) where winget puts it, which a terminal opened before the
// install doesn't have on its PATH yet, and the installer's folders.
export const findCloudflared = (
  env: NodeJS.ProcessEnv = process.env, canRun: (cmd: string) => boolean = runs, platform: string = process.platform,
): string | null => {
  const candidates: string[] = [];
  if (env.CLOUDFLARED) candidates.push(env.CLOUDFLARED);
  candidates.push('cloudflared');
  if (platform === 'win32') {
    if (env.LOCALAPPDATA) candidates.push(`${env.LOCALAPPDATA}\\Microsoft\\WinGet\\Links\\cloudflared.exe`);
    candidates.push(
      'C:\\Program Files (x86)\\cloudflared\\cloudflared.exe',
      'C:\\Program Files\\cloudflared\\cloudflared.exe',
    );
  }
  return candidates.find((c) => canRun(c)) ?? null;
};

// Runs cloudflared's quick tunnel to the local server. Not unit tested; checked against the real cloudflared.
export const spawnTunnel = (bin: string, port: number): TunnelChild => {
  const child = spawn(bin, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`], {
    windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const lineCallbacks: Array<(line: string) => void> = [];
  for (const stream of [child.stdout, child.stderr])
    createInterface({ input: stream }).on('line', (line) => { for (const cb of lineCallbacks) cb(line); });
  const exitCallbacks: Array<() => void> = [];
  let exited = false;
  const exit = (): void => {
    if (exited) return;
    exited = true;
    for (const cb of exitCallbacks) cb();
  };
  child.on('exit', exit);
  child.on('error', exit);
  return {
    onLine: (cb) => { lineCallbacks.push(cb); },
    onExit: (cb) => { exitCallbacks.push(cb); },
    kill: () => {
      if (exited || child.pid === undefined) return;
      try {
        if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
        else child.kill();
      } catch {
        // already gone
      }
    },
  };
};

export const INSTALL_HELP = [
  "cloudflared isn't installed. It makes game night's public link (free, no account).",
  'Install it once:  winget install --id Cloudflare.cloudflared',
  'then open a new terminal and run npm run host again.',
  'Other systems: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/',
].join('\n');
