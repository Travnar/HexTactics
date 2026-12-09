// JSON that carries what the game state is made of: Map, Set and bigint.
//   Map -> {"$map":[[k,v],...]}   Set -> {"$set":[...]}   bigint -> {"$big":"123"}
// A plain-object key that starts with `$` is written with one more `$` in front ("$x" -> "$$x"), so it can never be
// mistaken for a tag. Pure: no Node or browser APIs.

export class WireError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WireError';
  }
}

function toTree(v: unknown): unknown {
  if (typeof v === 'bigint') return { $big: v.toString() };
  if (v instanceof Map) return { $map: [...v].map(([k, x]) => [toTree(k), toTree(x)]) };
  if (v instanceof Set) return { $set: [...v].map(toTree) };
  if (Array.isArray(v)) return v.map(toTree);
  if (v !== null && typeof v === 'object') {
    const o: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) if (x !== undefined) o[k.startsWith('$') ? `$${k}` : k] = toTree(x);
    return o;
  }
  return v;
}

export function encode(value: unknown): string {
  return JSON.stringify(toTree(value));
}

function fromTree(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(fromTree);
  if (v === null || typeof v !== 'object') return v;
  const o = v as Record<string, unknown>;
  const keys = Object.keys(o);
  if (keys.length === 1 && keys[0] === '$big') {
    const t = o.$big;
    if (typeof t !== 'string' || !/^-?\d+$/.test(t)) throw new WireError('Bad $big value.');
    return BigInt(t);
  }
  if (keys.length === 1 && keys[0] === '$set') {
    if (!Array.isArray(o.$set)) throw new WireError('Bad $set value.');
    return new Set(o.$set.map(fromTree));
  }
  if (keys.length === 1 && keys[0] === '$map') {
    const rows = o.$map;
    if (!Array.isArray(rows)) throw new WireError('Bad $map value.');
    return new Map(
      rows.map((r): [unknown, unknown] => {
        if (!Array.isArray(r) || r.length !== 2) throw new WireError('Bad $map entry.');
        return [fromTree(r[0]), fromTree(r[1])];
      }),
    );
  }
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    if (!k.startsWith('$$')) {
      if (k.startsWith('$')) throw new WireError(`Unknown tag ${k}.`);
      out[k] = fromTree(o[k]);
    } else out[k.slice(1)] = fromTree(o[k]);
  }
  return out;
}

/** The inverse of `encode`. Throws `WireError` on text that is not valid wire JSON. */
export function decode<T = unknown>(text: string): T {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new WireError('Not valid JSON.');
  }
  return fromTree(parsed) as T;
}
