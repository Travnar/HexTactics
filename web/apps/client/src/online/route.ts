// The page's address and the online switch. A room link is `<site><BASE_URL>r/<CODE>` (BASE_URL is '/' locally and
// '/HexTactics/' on a subfolder site); the app reads it at start and on the browser's Back and Forward, and keeps it in
// step with the History API while in a room, never reloading the page. On GitHub Pages a room link is served by
// 404.html (a copy of index.html) with the address unchanged, so the same parsing applies. `VITE_ONLINE=0` builds a site
// without online play; `VITE_ONLINE=host` (the GitHub Pages build, since Pages has no server) builds one that plays online only
// through a host named in the link (`?host=`).
import { TUNNEL_NAME, isRoomCode, normalizeRoomCode } from '@shackle/protocol';
import { defaultServerUrl } from './onlineClient';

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

/** The build's online play: none, the page's own server, or only a host named in the link (the GitHub Pages build). */
export type OnlineMode = 'off' | 'same' | 'hostOnly';

/** `VITE_ONLINE`: '0' is off, 'host' is host-only, anything else is the page's own server. */
export function onlineMode(flag: string | undefined = import.meta.env.VITE_ONLINE as string | undefined): OnlineMode {
  return flag === '0' ? 'off' : flag === 'host' ? 'hostOnly' : 'same';
}

/** The host a link names (`?host=`): nothing, a server to connect to, or a value that can't be right. */
export type HostLink =
  | { readonly kind: 'none' }
  | { readonly kind: 'host'; readonly name: string; readonly url: string }
  | { readonly kind: 'bad' };

const LOCAL_HOST = /^(?:localhost|127\.0\.0\.1):(\d{1,5})$/;

/**
 * Reads `?host=` (the first one; chat apps add other parameters, change the case and leave spaces): a quick-tunnel name,
 * or `localhost:<port>` / `127.0.0.1:<port>` on a page that is itself on this computer. Anything else is bad.
 */
export function hostLink(search: string, pageHostname: string): HostLink {
  const raw = new URLSearchParams(search).get('host');
  if (raw === null) return { kind: 'none' };
  const name = raw.trim().toLowerCase();
  if (TUNNEL_NAME.test(name)) return { kind: 'host', name, url: `wss://${name}.trycloudflare.com/ws` };
  const local = LOCAL_HOST.exec(name);
  if (local !== null && (pageHostname === 'localhost' || pageHostname === '127.0.0.1')) {
    const port = Number(local[1]);
    if (port >= 1 && port <= 65535) return { kind: 'host', name, url: `ws://${name}/ws` };
  }
  return { kind: 'bad' };
}

/** Where online play connects (or why it can't). `host` is the link's host name, kept in invite links. */
export type OnlineServer =
  | { readonly kind: 'off' }
  | { readonly kind: 'needHost' }
  | { readonly kind: 'badHost' }
  | { readonly kind: 'server'; readonly url: string; readonly host: string | null };

export function onlineServer(mode: OnlineMode, link: HostLink, loc: { readonly protocol: string; readonly host: string }): OnlineServer {
  if (mode === 'off') return { kind: 'off' };
  if (link.kind === 'bad') return { kind: 'badHost' };
  if (link.kind === 'host') return { kind: 'server', url: link.url, host: link.name };
  if (mode === 'hostOnly') return { kind: 'needHost' };
  return { kind: 'server', url: defaultServerUrl(loc), host: null };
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

/** The link to send friends: the page's origin, the base path and `r/<CODE>`, then `?host=` when there is a host. */
export function inviteLink(code: string, origin: string = location.origin, base?: string, host: string | null = null): string {
  return `${origin}${roomPath(code, base)}${host === null ? '' : `?host=${host}`}`;
}

/**
 * Puts `path` in the address bar without loading a page (no new history entry when `replace`). The query string stays
 * (a dev build's `?token=` lives there).
 */
export function showPath(path: string, replace = false): void {
  if (typeof history === 'undefined' || location.pathname === path) return;
  const url = `${path}${location.search}`;
  if (replace) history.replaceState(null, '', url);
  else history.pushState(null, '', url);
}

/** What online play does when Back or Forward lands on an address. */
export type PopAction =
  | { readonly kind: 'stay' }
  | { readonly kind: 'exit' }
  | { readonly kind: 'join'; readonly code: string }
  | { readonly kind: 'badLink' };

/**
 * Back or Forward while online, given the room this page is in (its code, or null): the site's base (or any address that
 * isn't a room's) leaves online play; a room's address opens that room unless this page is already in it; a room link
 * that can't be right says so.
 */
export function popAction(route: Route, inRoom: string | null): PopAction {
  switch (route.kind) {
    case 'none':
      return { kind: 'exit' };
    case 'badRoom':
      return { kind: 'badLink' };
    case 'room':
      return route.code === inRoom ? { kind: 'stay' } : { kind: 'join', code: route.code };
  }
}
