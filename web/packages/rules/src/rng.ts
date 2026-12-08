// Ported from src/Tactics.Rules/Rng.cs. Immutable SplitMix64; every draw returns the next generator.

const MASK = 0xffffffffffffffffn;

export type Rng = { readonly state: bigint };

export function rng(seed: bigint): Rng {
  return { state: seed & MASK };
}

/** Raw SplitMix64 draw (C# private NextULong); exported for tests. */
export function nextU64(r: Rng): [bigint, Rng] {
  const s = (r.state + 0x9e3779b97f4a7c15n) & MASK;
  let z = s;
  z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK;
  z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK;
  return [(z ^ (z >> 31n)) & MASK, { state: s }];
}

/** Uniform integer in [0, maxExclusive), using rejection to avoid modulo bias. */
export function nextInt(r: Rng, maxExclusive: number): [number, Rng] {
  if (!(maxExclusive > 0)) throw new RangeError('maxExclusive');
  const bound = BigInt(maxExclusive);
  const limit = MASK - (MASK % bound);
  let cur = r;
  for (;;) {
    const [v, next] = nextU64(cur);
    cur = next;
    if (v < limit) return [Number(v % bound), cur];
  }
}
