// The page's address and the online switch. A room link is `<site><BASE_URL>r/<CODE>` (BASE_URL is '/' locally and
// '/HexTactics/' on a subfolder site); the app reads it once at start and keeps it in step with the History API while
// in a room, never reloading the page. `VITE_ONLINE=0` builds a site without online play (GitHub Pages has no server).
import { isRoomCode, normalizeRoomCode } from '@shackle/protocol';

/** What the address asks for: nothing special, a room by its code, or a room link whose code can't be right. */
export type Route =
  | { readonly kind: 'none' }
  | { readonly kind: 'room'; readonly code: string }
  | { readonly kind: 'badRoom' };

/** The site's base path, always ending in '/'. */
export function basePath(base: string = import.meta.env.BASE_URL): string {
  return base.endsWith('/') ? base : `${base}/`;
}

/** Whether this build has online play: on unless `VITE_ONLINE` is '0'. */
export function onlineEnabled(flag: string | undefined = import.meta.env.VITE_ONLINE as string | undefined): boolean {
  return flag !== '0';
}

/** Reads `pathname` (under `base`) as a route: `r/<code>` (one trailing slash allowed) is a room. */
export function parseRoute(pathname: string, base?: string): Route {
  const b = basePath(base);
  if (!pathname.startsWith(b)) return { kind: 'none' };
  const m = /^r\/([^/]*)\/?$/.exec(pathname.slice(b.length));
  if (m === null) return { kind: 'none' };
  let raw: string;
  try {
    raw = decodeURIComponent(m[1]!);
  } catch {
    return { kind: 'badRoom' };
  }
  return isRoomCode(raw) ? { kind: 'room', code: normalizeRoomCode(raw) } : { kind: 'badRoom' };
}

/** The path of a room's page: `<base>r/<CODE>`. */
export function roomPath(code: string, base?: string): string {
  return `${basePath(base)}r/${normalizeRoomCode(code)}`;
}

/** The link to send friends: the page's origin, the base path and `r/<CODE>`. */
export function inviteLink(code: string, origin: string = location.origin, base?: string): string {
  return `${origin}${roomPath(code, base)}`;
}

/** Puts `path` in the address bar without loading a page (no new history entry when `replace`). */
export function showPath(path: string, replace = false): void {
  if (typeof history === 'undefined' || location.pathname === path) return;
  if (replace) history.replaceState(null, '', path);
  else history.pushState(null, '', path);
}
