// The one rule for a player's name, shared by the server (which enforces it) and the client (which checks first).

export const MAX_NAME_LENGTH = 20;

/**
 * Control characters (C0, DEL, C1), the bidi controls (marks, embeddings, overrides, isolates, the Arabic letter
 * mark) and the invisible characters that could make two names look alike: zero-width space, word joiner, BOM.
 */
const UNSAFE_IN_NAME = /[\p{Cc}\p{Bidi_Control}\u200B\u2060\uFEFF]/u;

/** A name as the server accepts it: trimmed, 1 to MAX_NAME_LENGTH characters, nothing hidden; or null. */
export function validName(raw: unknown): string | null {
  const name = typeof raw === 'string' ? raw.trim() : '';
  return name.length < 1 || name.length > MAX_NAME_LENGTH || UNSAFE_IN_NAME.test(name) ? null : name;
}
