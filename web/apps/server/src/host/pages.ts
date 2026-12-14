// Where the game is deployed on GitHub Pages, and whether that build is this checkout's. The host command sends friends to Pages when
// it is, and serves the game from this computer, saying why, when it isn't.
import { STAMP_FILE, sameStamp, type BuildStamp } from './stamp';

// A github.com remote, in https, ssh:// or scp form. The captures are the owner and the repository, which hold only URL-safe characters.
// A remote can carry a token, so nothing in this file puts the remote itself in a message or a return value.
const NAME = '([\\w.-]+?)';
const URL_REMOTE = new RegExp(`^(?:https|ssh)://(?:[^@/\\s]*@)?github\\.com/${NAME}/${NAME}(?:\\.git)?/?$`, 'i');
const SCP_REMOTE = new RegExp(`^(?:[^@/\\s]+@)?github\\.com:${NAME}/${NAME}(?:\\.git)?/?$`, 'i');

export const pagesUrlFromRemote = (remote: string): string | null => {
  const text = remote.trim();
  const match = URL_REMOTE.exec(text) ?? SCP_REMOTE.exec(text);
  if (!match) return null;
  const [, owner, repo] = match as unknown as [string, string, string];
  const host = `${owner.toLowerCase()}.github.io`;
  return repo.toLowerCase() === host ? `https://${host}/` : `https://${host}/${repo}/`;
};

export const pagesLink = (pagesUrl: string, tunnelName: string): string => `${pagesUrl}?host=${tunnelName}`;

// A room's link under `base` (ending in `/`), naming the tunnel when the page is on Pages and the server isn't where the page came from.
export const roomLink = (base: string, code: string, host: string | null): string =>
  `${base}r/${code}${host === null ? '' : `?host=${host}`}`;

// The deployed build's stamp, or null for anything else: not deployed (404 or an HTML page), a network error, or no answer in time.
// The timeout covers reading the body too, because the same signal belongs to the request.
export const fetchDeployedStamp = async (
  pagesUrl: string, fetchImpl: typeof fetch = fetch, timeoutMs = 10_000,
): Promise<unknown> => {
  try {
    const response = await fetchImpl(`${pagesUrl}${STAMP_FILE}?t=${Date.now()}`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) return null;
    return JSON.parse(await response.text()) as unknown;
  } catch {
    return null;
  }
};

export type HostMode = { kind: 'pages'; pagesUrl: string } | { kind: 'local'; why: string };

export const NO_PAGES = 'This checkout has no GitHub Pages address, so friends load the game from this computer.';
export const PAGES_UNREADABLE =
  "Couldn't read the game's version from GitHub Pages (is it deployed?), so friends load the game from this computer.";
export const PAGES_DIFFERENT =
  'GitHub Pages has a different version of the game than this computer (push to main, and let the deploy finish, to update it), so friends load the game from this computer tonight.';

export const chooseMode = (pagesUrl: string | null, local: BuildStamp, deployed: unknown): HostMode => {
  if (pagesUrl === null) return { kind: 'local', why: NO_PAGES };
  if (deployed === null) return { kind: 'local', why: PAGES_UNREADABLE };
  if (!sameStamp(local, deployed)) return { kind: 'local', why: PAGES_DIFFERENT };
  return { kind: 'pages', pagesUrl };
};

export const RESTARTED_PAGES =
  'The tunnel restarted, so the link changed. Send your friends the new room link: players in a match take their seats back when they open it. A lobby has to be made again.';
export const RESTARTED_PAGES_NO_MATCH =
  'The tunnel restarted, so the link changed. Open the new link, create a room, set a seat to Open for each friend, and send them the room link from the lobby.';
export const RESTARTED_LOCAL =
  "The tunnel restarted, so the link changed. Because the game loads from this computer tonight, matches in progress can't be rejoined: open the new link, create a room, set a seat to Open for each friend, and send them the room link from the lobby.";

// What to print after the tunnel restarts. On Pages the page's origin stays, so a match's players find their seats again from the room's
// new link; with no match running there is no lobby to return to, so the plain link and the steps to start one. Served from the tunnel itself, the new address is a new origin (a new browser token), so nobody can: only the plain link.
export const restartLines = (mode: HostMode, tunnelUrl: string, name: string, codes: readonly string[]): string[] => {
  if (mode.kind === 'local') return [RESTARTED_LOCAL, `  ${tunnelUrl}/`];
  if (codes.length === 0) return [RESTARTED_PAGES_NO_MATCH, `  ${pagesLink(mode.pagesUrl, name)}`];
  return [RESTARTED_PAGES, ...codes.map((code) => `  ${roomLink(mode.pagesUrl, code, name)}`)];
};
