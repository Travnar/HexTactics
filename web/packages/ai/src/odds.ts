// Ported from src/Tactics.Ai/Odds.cs.
// Exact combat odds for the Shackle die (each attack die hits on 3/6, each defense die blocks on 3/6).

const P = 0.5;
const cache = new Map<string, readonly number[]>();

/** Probability of each wound count 0..attackDice. Cached per `${a},${d}` (both clamped at 0); the result is frozen. */
export function woundDistribution(attackDice: number, defenseDice: number): readonly number[] {
  const a = Math.max(0, attackDice);
  const d = Math.max(0, defenseDice);
  const key = `${a},${d}`;
  let result = cache.get(key);
  if (result === undefined) {
    const pa = binomial(a);
    const pd = binomial(d);
    const r: number[] = new Array<number>(a + 1).fill(0);
    for (let x = 0; x <= a; x++)
      for (let y = 0; y <= d; y++)
        r[Math.max(0, x - y)]! += pa[x]! * pd[y]!;
    result = Object.freeze(r);
    cache.set(key, result);
  }
  return result;
}

export function expectedWounds(attackDice: number, defenseDice: number): number {
  const dist = woundDistribution(attackDice, defenseDice);
  let e = 0;
  for (let w = 1; w < dist.length; w++) e += w * dist[w]!;
  return e;
}

/** Chance the defense rolls more blocks than the attack rolls hits (what provokes Spite). */
export function moreBlocksThanHits(attackDice: number, defenseDice: number): number {
  const pa = binomial(Math.max(0, attackDice));
  const pd = binomial(Math.max(0, defenseDice));
  let p = 0;
  for (let x = 0; x < pa.length; x++)
    for (let y = x + 1; y < pd.length; y++)
      p += pa[x]! * pd[y]!;
  return p;
}

/** Expected wounds capped at the target's remaining life, plus the chance of a kill (C# `Odds.Against`). */
export function oddsAgainst(attackDice: number, defenseDice: number, remainingLife: number): { expected: number; kill: number } {
  const dist = woundDistribution(attackDice, defenseDice);
  let e = 0;
  let kill = 0;
  for (let w = 1; w < dist.length; w++) {
    e += Math.min(w, remainingLife) * dist[w]!;
    if (w >= remainingLife) kill += dist[w]!;
  }
  return { expected: e, kill };
}

function binomial(n: number): number[] {
  const r: number[] = new Array<number>(n + 1).fill(0);
  for (let k = 0; k <= n; k++) r[k] = choose(n, k) * Math.pow(P, k) * Math.pow(1 - P, n - k);
  return r;
}

function choose(n: number, k: number): number {
  let c = 1;
  for (let i = 1; i <= k; i++) c = (c * (n - k + i)) / i;
  return c;
}
