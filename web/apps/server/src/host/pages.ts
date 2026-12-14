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
  'GitHub Pages has a different version of the game than this computer (push to main to update it), so friends load the game from this computer tonight.';

export const chooseMode = (pagesUrl: string | null, local: BuildStamp, deployed: unknown): HostMode => {
  if (pagesUrl === null) return { kind: 'local', why: NO_PAGES };
  if (deployed === null) return { kind: 'local', why: PAGES_UNREADABLE };
  if (!sameStamp(local, deployed)) return { kind: 'local', why: PAGES_DIFFERENT };
  return { kind: 'pages', pagesUrl };
};
