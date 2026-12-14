// The host command's quick tunnel: reading its address from cloudflared's output, keeping one running, waiting until it answers.
import { describe, expect, it } from 'vitest';
import {
  GIVE_UP, MAX_RESTART_DELAY_MS, findCloudflared, keepTunnel, tunnelName, tunnelUrlFrom, waitUntilReachable, type TunnelChild,
} from '../src/host/tunnel';

const BANNER = [
  '2026-12-14T19:00:00Z INF Requesting new quick Tunnel on trycloudflare.com...',
  '2026-12-14T19:00:01Z INF |  Your quick Tunnel has been created! Visit it at (it may take some time to be reachable):  |',
  '2026-12-14T19:00:01Z INF |  https://calm-river-1234.trycloudflare.com                                                 |',
];

class FakeChild implements TunnelChild {
  killed = 0;
  private lines: Array<(line: string) => void> = [];
  private exits: Array<() => void> = [];
  onLine(cb: (line: string) => void): void { this.lines.push(cb); }
  onExit(cb: () => void): void { this.exits.push(cb); }
  kill(): void { this.killed++; }
  say(line: string): void { for (const cb of this.lines) cb(line); }
  end(): void { for (const cb of this.exits) cb(); }
}

// Manual timers: `after` records them, `fire` runs the earliest pending one, cancelling removes it.
const manualTimers = () => {
  const pending: Array<{ ms: number; fn: () => void }> = [];
  return {
    pending,
    after: (ms: number, fn: () => void) => {
      const t = { ms, fn };
      pending.push(t);
      return () => { const i = pending.indexOf(t); if (i >= 0) pending.splice(i, 1); };
    },
    fire: () => { const t = pending.shift(); if (t) t.fn(); },
  };
};

const rig = (extra: { urlTimeoutMs?: number; maxFailures?: number; restartDelayMs?: number } = {}) => {
  const children: FakeChild[] = [];
  const urls: Array<[string, number]> = [];
  const giveUps: string[] = [];
  const lost: number[] = [];
  const timers = manualTimers();
  const keeper = keepTunnel({
    start: () => { const c = new FakeChild(); children.push(c); return c; },
    onUrl: (url, restarts) => urls.push([url, restarts]),
    onGiveUp: (why) => giveUps.push(why),
    onLost: () => lost.push(children.length),
    restartDelayMs: 50,
    after: timers.after,
    ...extra,
  });
  return { children, urls, giveUps, lost, timers, keeper };
};

describe('tunnelUrlFrom', () => {
  it("finds the address in cloudflared's banner, never the api it asks", () => {
    expect(BANNER.map(tunnelUrlFrom)).toEqual([null, null, 'https://calm-river-1234.trycloudflare.com']);
    expect(tunnelUrlFrom('ERR failed to request quick Tunnel: Post "https://api.trycloudflare.com/tunnel": dial tcp')).toBeNull();
    expect(tunnelName('https://calm-river-1234.trycloudflare.com')).toBe('calm-river-1234');
    expect(tunnelUrlFrom('INF |  https://calm_river.trycloudflare.com  |')).toBeNull();
  });
});

describe('keepTunnel', () => {
  it('says once that a lost tunnel is being replaced, when the replacement starts', () => {
    const { children, lost, timers } = rig();
    children[0]!.say(BANNER[2]!);
    children[0]!.end();
    expect(lost).toEqual([]);
    timers.fire(); // the restart wait ends
    expect(lost).toEqual([1]); // said just before the second start
    expect(children).toHaveLength(2);
    children[1]!.end(); // the replacement ends without an address
    timers.fire();
    expect(children).toHaveLength(3);
    expect(lost).toHaveLength(1);
  });

  it('a stop during the restart wait, or a tunnel with no address, says nothing', () => {
    const stopped = rig();
    stopped.children[0]!.say(BANNER[2]!);
    stopped.children[0]!.end();
    stopped.keeper.stop();
    stopped.timers.fire();
    expect(stopped.lost).toEqual([]);
    expect(stopped.children).toHaveLength(1);

    const never = rig();
    never.children[0]!.end();
    never.timers.fire();
    never.children[1]!.end();
    never.timers.fire();
    expect(never.children).toHaveLength(3);
    expect(never.lost).toEqual([]);
  });

  it('tells each address: the first, then a new one when the tunnel ends', () => {
    const { children, urls, timers } = rig();
    expect(children).toHaveLength(1);
    children[0]!.say(BANNER[2]!);
    children[0]!.say('INF |  https://other-name.trycloudflare.com  |');
    expect(urls).toEqual([['https://calm-river-1234.trycloudflare.com', 0]]);
    children[0]!.end();
    expect(children).toHaveLength(1);
    timers.fire(); // the restart delay
    expect(children).toHaveLength(2);
    children[1]!.say('INF |  https://new-name-5678.trycloudflare.com  |');
    expect(urls).toEqual([['https://calm-river-1234.trycloudflare.com', 0], ['https://new-name-5678.trycloudflare.com', 1]]);
  });

  it('gives up when three tunnels in a row end without an address', () => {
    const { children, giveUps, timers } = rig();
    for (let i = 0; i < 3; i++) {
      expect(giveUps).toEqual([]);
      children[i]!.end();
      if (i < 2) timers.fire();
    }
    expect(giveUps).toEqual([GIVE_UP]);
    expect(GIVE_UP).toBe(
      "cloudflared stopped 3 times in a row without starting a tunnel. Check this computer's internet connection, then run npm run host again.",
    );
    expect(timers.pending).toHaveLength(0);
    expect(children).toHaveLength(3);
  });

  it('a lost tunnel never gives up: after an address, failures only slow the restarts', () => {
    const { children, giveUps, timers } = rig();
    children[0]!.say(BANNER[2]!);
    children[0]!.end();
    for (let i = 1; i <= 6; i++) { timers.fire(); children[i]!.end(); }
    expect(giveUps).toEqual([]);
    expect(timers.pending).toHaveLength(1);
    timers.fire();
    expect(children).toHaveLength(8);
  });

  it('waits twice as long after each failure in a row, up to a cap, and an address starts over', () => {
    const { children, timers } = rig({ restartDelayMs: 2000 });
    children[0]!.say(BANNER[2]!);
    const waits: number[] = [];
    for (let i = 0; i <= 6; i++) {
      children[i]!.end();
      waits.push(timers.pending[0]!.ms);
      timers.fire();
    }
    expect(waits).toEqual([2000, 4000, 8000, 16000, 32000, 60000, 60000]);
    expect(MAX_RESTART_DELAY_MS).toBe(60_000);
    children[7]!.say(BANNER[2]!);
    children[7]!.end();
    expect(timers.pending[0]!.ms).toBe(2000);
  });

  it('a start that throws counts as a failure, and the next start comes after the doubled wait', () => {
    const children: FakeChild[] = [];
    const giveUps: string[] = [];
    const timers = manualTimers();
    let calls = 0;
    keepTunnel({
      start: () => { calls++; if (calls === 2) throw new Error('spawn UNKNOWN'); const c = new FakeChild(); children.push(c); return c; },
      onUrl: () => undefined,
      onGiveUp: (why) => giveUps.push(why),
      restartDelayMs: 50,
      after: timers.after,
    });
    children[0]!.say(BANNER[2]!);
    children[0]!.end();
    expect(timers.pending.map((t) => t.ms)).toEqual([50]);
    expect(() => timers.fire()).not.toThrow();
    expect(timers.pending.map((t) => t.ms)).toEqual([100]);
    timers.fire();
    expect(calls).toBe(3);
    expect(giveUps).toEqual([]);
  });

  it('a tunnel that gave an address resets the run of failures', () => {
    const { children, giveUps, timers } = rig();
    children[0]!.end(); timers.fire();
    children[1]!.end(); timers.fire();
    children[2]!.say(BANNER[2]!);
    children[2]!.end(); timers.fire();
    children[3]!.end(); timers.fire();
    children[4]!.end();
    expect(giveUps).toEqual([]);
    expect(children).toHaveLength(5);
  });

  it('stops a tunnel that gives no address in time, and counts it as a failure', () => {
    const { children, timers, giveUps } = rig({ urlTimeoutMs: 1000, maxFailures: 1 });
    expect(timers.pending.map((t) => t.ms)).toEqual([1000]);
    timers.fire();
    expect(children[0]!.killed).toBe(1);
    children[0]!.end();
    expect(giveUps).toEqual([GIVE_UP]);
  });

  it('stop ends the tunnel and starts no other', () => {
    const { children, keeper, timers, urls } = rig();
    children[0]!.end(); // a restart is pending
    expect(timers.pending).toHaveLength(1);
    keeper.stop();
    expect(timers.pending).toHaveLength(0);
    children[0]!.end();
    expect(children).toHaveLength(1);

    const second = rig();
    second.keeper.stop();
    expect(second.children[0]!.killed).toBe(1);
    second.children[0]!.say(BANNER[2]!);
    second.children[0]!.end();
    expect(second.timers.pending).toHaveLength(0);
    expect(second.children).toHaveLength(1);
    expect(second.urls).toEqual([]);
    expect(urls).toEqual([]);
  });
});

describe('waitUntilReachable', () => {
  const answer = (status: number) => ({ status, body: { cancel: async () => undefined } }) as unknown as Response;

  it('waits for the address to answer: a Cloudflare error or no answer is not yet', async () => {
    const steps: Array<() => Response> = [() => { throw new Error('dns'); }, () => answer(530), () => answer(404)];
    let calls = 0;
    const fetchImpl = (async () => steps[calls++]!()) as unknown as typeof fetch;
    expect(await waitUntilReachable('https://x.trycloudflare.com', fetchImpl, 1000, 1)).toBe(true);
    expect(calls).toBe(3);

    expect(await waitUntilReachable('https://x.trycloudflare.com', (async () => answer(530)) as unknown as typeof fetch, 30, 5)).toBe(false);

    const hang = ((_url: string, init?: RequestInit) => new Promise<Response>((_, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
    })) as unknown as typeof fetch;
    const started = Date.now();
    expect(await waitUntilReachable('https://x.trycloudflare.com', hang, 30, 5)).toBe(false);
    expect(Date.now() - started).toBeLessThan(1000);
  });
});

describe('findCloudflared', () => {
  it('finds cloudflared where it is', () => {
    expect(findCloudflared({ CLOUDFLARED: 'D:/tools/cf.exe' }, (c) => c === 'D:/tools/cf.exe', 'linux')).toBe('D:/tools/cf.exe');
    expect(findCloudflared({}, (c) => c === 'cloudflared', 'linux')).toBe('cloudflared');
    const win = 'C:\\Program Files (x86)\\cloudflared\\cloudflared.exe';
    expect(findCloudflared({}, (c) => c === win, 'win32')).toBe(win);
    expect(findCloudflared({}, (c) => c === win, 'linux')).toBeNull();
    expect(findCloudflared({}, () => false, 'win32')).toBeNull();
    const links = 'C:\\Users\\x\\AppData\\Local\\Microsoft\\WinGet\\Links\\cloudflared.exe';
    expect(findCloudflared({ LOCALAPPDATA: 'C:\\Users\\x\\AppData\\Local' }, (c) => c === links, 'win32')).toBe(links);
    expect(findCloudflared({ LOCALAPPDATA: 'C:\\Users\\x\\AppData\\Local' }, (c) => c === links, 'linux')).toBeNull();
  });
});
