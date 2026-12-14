// What a public address needs of the room server: who may open a socket, and how much one address may hold.
import type { IncomingMessage } from 'node:http';

/** The origin of a URL string, or null when it doesn't parse. */
function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/**
 * Whether a socket's Origin header may connect. No Origin (not a browser) is let in. A browser's Origin must parse
 * (`null` doesn't) and be this server's own host, or be the origin of an `allowed` entry; whole origins are compared,
 * so another site's name that merely starts with an allowed one is refused.
 */
export function originAllowed(origin: string | undefined, host: string | undefined, allowed: readonly string[]): boolean {
  if (origin === undefined) return true;
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  if (host !== undefined && parsed.host === host.toLowerCase()) return true;
  return allowed.some((a) => originOf(a) === parsed.origin);
}

export type ServerLimits = {
  readonly socketsPerAddress: number;
  readonly roomsPerAddress: number;
  readonly rooms: number;
  readonly wrongCodesPerAddress: number;
};

export const DEFAULT_LIMITS: ServerLimits = { socketsPerAddress: 16, roomsPerAddress: 4, rooms: 30, wrongCodesPerAddress: 5 };

const SINGLE_ADDRESS = /^[0-9a-f:.]{2,45}$/i;

/**
 * The address a request counts under. Behind the tunnel every socket comes from cloudflared on the loopback, and
 * Cloudflare's edge sets `CF-Connecting-IP` to the real client, so a single-address value of that header is used.
 * Otherwise (or for any other value) it is the socket's own remote address.
 */
export function clientAddress(req: Pick<IncomingMessage, 'headers' | 'socket'>, behindTunnel: boolean): string {
  if (behindTunnel) {
    const h = req.headers['cf-connecting-ip'];
    if (typeof h === 'string' && SINGLE_ADDRESS.test(h)) return h;
  }
  return req.socket.remoteAddress ?? 'unknown';
}

/** How many of something each key holds, up to a limit. */
export class Tally {
  private readonly counts = new Map<string, number>();

  constructor(private readonly limit: number) {}

  /** Counts one more for `key`; false (and nothing counted) when it is already at the limit. */
  add(key: string): boolean {
    const n = this.count(key);
    if (n >= this.limit) return false;
    this.counts.set(key, n + 1);
    return true;
  }

  remove(key: string): void {
    const n = this.count(key);
    if (n <= 1) this.counts.delete(key);
    else this.counts.set(key, n - 1);
  }

  count(key: string): number {
    return this.counts.get(key) ?? 0;
  }
}

/** Failed room lookups per address in a sliding window, shared by every socket of that address. */
export class WrongCodes {
  private readonly hits = new Map<string, number[]>();

  constructor(private readonly limit: number, private readonly windowMs: number) {}

  /** Records a wrong code from `address` at `now`; true (and nothing recorded) when it is over the limit for the window. */
  hit(address: string, now: number): boolean {
    for (const [a, times] of this.hits) {
      const recent = times.filter((t) => now - t < this.windowMs);
      if (recent.length === 0) this.hits.delete(a);
      else this.hits.set(a, recent);
    }
    const times = this.hits.get(address) ?? [];
    if (times.length >= this.limit) return true;
    times.push(now);
    this.hits.set(address, times);
    return false;
  }
}
