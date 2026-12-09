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

const MAX_DEPTH = 64;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// Note: `undefined` inside an array, Set or Map value becomes `null` (as in JSON); an undefined object field is dropped.
function toTree(v: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH) throw new WireError('Too deeply nested.');
  const d = depth + 1;
  if (typeof v === 'number' && !Number.isFinite(v)) throw new WireError('Cannot encode a non-finite number.');
  if (typeof v === 'bigint') return { $big: v.toString() };
  // A Map or Set adds two levels on the wire (the tag object and its array).
  if (v instanceof Map) return { $map: [...v].map(([k, x]) => [toTree(k, d + 2), toTree(x, d + 2)]) };
  if (v instanceof Set) return { $set: [...v].map((x) => toTree(x, d + 1)) };
  if (Array.isArray(v)) return v.map((x) => toTree(x, d));
  if (v !== null && typeof v === 'object') {
    const proto: unknown = Object.getPrototypeOf(v);
    if (proto !== Object.prototype && proto !== null) throw new WireError('Cannot encode a class instance.');
    const o: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) if (x !== undefined) o[k.startsWith('$') ? `$${k}` : k] = toTree(x, d);
    return o;
  }
  return v;
}

export function encode(value: unknown): string {
  return JSON.stringify(toTree(value));
}

function fromTree(v: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH) throw new WireError('Too deeply nested.');
  const d = depth + 1;
  if (Array.isArray(v)) return v.map((x) => fromTree(x, d));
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
    return new Set(o.$set.map((x) => fromTree(x, d + 1)));
  }
  if (keys.length === 1 && keys[0] === '$map') {
    const rows = o.$map;
    if (!Array.isArray(rows)) throw new WireError('Bad $map value.');
    return new Map(
      rows.map((r): [unknown, unknown] => {
        if (!Array.isArray(r) || r.length !== 2) throw new WireError('Bad $map entry.');
        return [fromTree(r[0], d + 2), fromTree(r[1], d + 2)];
      }),
    );
  }
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    if (FORBIDDEN_KEYS.has(k.replace(/^\$+/, ''))) throw new WireError(`Forbidden key ${k}.`);
    if (!k.startsWith('$$')) {
      if (k.startsWith('$')) throw new WireError(`Unknown tag ${k}.`);
      out[k] = fromTree(o[k], d);
    } else out[k.slice(1)] = fromTree(o[k], d);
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
