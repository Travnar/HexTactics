// Ported from src/Tactics.Rules/MapNames.cs.

export const MAX_SLUG_LENGTH = 48;
const SUFFIX = '-1';

const RESERVED: ReadonlySet<string> = new Set([
  'con',
  'prn',
  'aux',
  'nul',
  ...Array.from({ length: 9 }, (_, i) => `com${i + 1}`),
  ...Array.from({ length: 9 }, (_, i) => `lpt${i + 1}`),
]);

/** The first `max` characters, without a trailing '-'. */
function cap(slug: string, max: number): string {
  return slug.length <= max ? slug : slug.slice(0, max).replace(/-+$/, '');
}

/** Throws when the name has no letter or digit (a-z, 0-9) in it. */
export function slug(name: string | null | undefined, builtInIds: readonly string[]): string {
  let sb = '';
  let dash = false;
  const text = name ?? '';
  for (let i = 0; i < text.length; i++) {
    const lowered = text[i]!.toLowerCase();
    const c = lowered.length === 1 ? lowered : text[i]!;
    if ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9')) {
      if (dash && sb.length > 0) sb += '-';
      sb += c;
      dash = false;
    } else dash = true;
  }
  if (sb.length === 0) throw new Error('A map name needs at least one letter or digit.');

  let result = cap(sb, MAX_SLUG_LENGTH);
  if (RESERVED.has(result) || builtInIds.some((id) => id.toLowerCase() === result))
    result = cap(result, MAX_SLUG_LENGTH - SUFFIX.length) + SUFFIX;
  return result;
}
