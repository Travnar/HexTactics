// Who this browser is online: a random 128-bit token the server knows a returning player by (in a room), and the name
// the player last typed. Both live in localStorage; where it can't be reached (private browsing, tests) the token lives
// in memory for the page's life, so a reconnect still says the same one. The token is a secret: never log or show it.
// Dev builds only: `?token=<32 hex>` in the address stands in for the stored token (never stored), so two tabs of one
// browser can be two players. Production builds drop that code (`import.meta.env.DEV` is false there).

/** The part of `Storage` identity uses (tests pass a map). */
export type IdentityStore = Pick<Storage, 'getItem' | 'setItem'>;

export const TOKEN_KEY = 'shackle.token';
export const NAME_KEY = 'shackle.name';
/** Names the server takes: 1 to 20 characters after trimming, with no control or bidi characters. */
export const MAX_NAME_LENGTH = 20;
/** Control characters (C0, DEL, C1) and the bidi overrides and isolates: the server refuses a name with any. */
const UNSAFE_IN_NAME = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/;

/** Whether the server takes this name (see MAX_NAME_LENGTH). */
export function nameOk(raw: string): boolean {
  const name = raw.trim();
  return name.length >= 1 && name.length <= MAX_NAME_LENGTH && !UNSAFE_IN_NAME.test(name);
}

const TOKEN = /^[0-9a-f]{32}$/;

/** The token of a page with no storage. */
let memoryToken: string | null = null;

/** The browser's localStorage, or null where it can't be reached. */
export function identityStore(): IdentityStore | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** 32 lower-case hex digits from `crypto.getRandomValues`. */
export function newToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function read(store: IdentityStore | null, key: string): string | null {
  try {
    return store?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function write(store: IdentityStore | null, key: string, value: string): boolean {
  if (store === null) return false;
  try {
    store.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

/**
 * The `?token=` of a dev build's address, if it is 32 lower-case hex digits; null otherwise, and always null when `dev`
 * is false. Only `getToken` calls it, and only under `import.meta.env.DEV`.
 */
export function devTokenOverride(search: string, dev: boolean): string | null {
  if (!dev) return null;
  const token = new URLSearchParams(search).get('token');
  return token !== null && TOKEN.test(token) ? token : null;
}

/**
 * This browser's token: the stored one, or a new one (stored) if there is none or it isn't 32 lower-case hex digits. In a
 * dev build, a valid `?token=` in the address comes first and is never stored.
 */
export function getToken(store: IdentityStore | null = identityStore()): string {
  if (import.meta.env.DEV && typeof location !== 'undefined') {
    const override = devTokenOverride(location.search, true);
    if (override !== null) return override;
  }
  const stored = read(store, TOKEN_KEY);
  if (stored !== null && TOKEN.test(stored)) return stored;
  // No storage, or one that refuses to keep it: one token for the page's life.
  const token = newToken();
  if (write(store, TOKEN_KEY, token)) return token;
  memoryToken ??= token;
  return memoryToken;
}

/** The name last used (trimmed, one the server takes), or null. */
export function getName(store: IdentityStore | null = identityStore()): string | null {
  const name = read(store, NAME_KEY)?.trim() ?? '';
  return nameOk(name) ? name : null;
}

/** Keeps the name (trimmed) for next time. */
export function setName(name: string, store: IdentityStore | null = identityStore()): void {
  write(store, NAME_KEY, name.trim());
}
