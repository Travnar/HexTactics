// What a public address needs of the room server: who may open a socket.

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
