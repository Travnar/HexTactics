// Who this browser is online: a random 128-bit token the server knows a returning player by (in a room), and the name
// the player last typed. Both live in localStorage; where it can't be reached (private browsing, tests) the token lives
// in memory for the page's life, so a reconnect still says the same one. The token is a secret: never log or show it.

/** The part of `Storage` identity uses (tests pass a map). */
export type IdentityStore = Pick<Storage, 'getItem' | 'setItem'>;

export const TOKEN_KEY = 'shackle.token';
export const NAME_KEY = 'shackle.name';
/** Names the server takes: 1 to 20 characters after trimming. */
export const MAX_NAME_LENGTH = 20;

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

/** This browser's token: the stored one, or a new one (stored) if there is none or it isn't 32 lower-case hex digits. */
export function getToken(store: IdentityStore | null = identityStore()): string {
  const stored = read(store, TOKEN_KEY);
  if (stored !== null && TOKEN.test(stored)) return stored;
  // No storage, or one that refuses to keep it: one token for the page's life.
  const token = newToken();
  if (write(store, TOKEN_KEY, token)) return token;
  memoryToken ??= token;
  return memoryToken;
}

/** The name last used (trimmed, 1 to 20 characters), or null. */
export function getName(store: IdentityStore | null = identityStore()): string | null {
  const name = read(store, NAME_KEY)?.trim() ?? '';
  return name.length >= 1 && name.length <= MAX_NAME_LENGTH ? name : null;
}

/** Keeps the name (trimmed) for next time. */
export function setName(name: string, store: IdentityStore | null = identityStore()): void {
  write(store, NAME_KEY, name.trim());
}
