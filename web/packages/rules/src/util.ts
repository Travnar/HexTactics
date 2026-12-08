// Port helper for C# numeric semantics. C# sources: Hex.CubeRound (Math.Round), integer division in EditableMap/GameSetup.

/** C# Math.Round(double): halves round to the nearest even integer (JS Math.round rounds halves up). */
export function roundHalfEven(x: number): number {
  const f = Math.floor(x);
  const d = x - f;
  let r: number;
  if (d < 0.5) r = f;
  else if (d > 0.5) r = f + 1;
  else r = f % 2 === 0 ? f : f + 1;
  return r === 0 && (x < 0 || Object.is(x, -0)) ? -0 : r;
}

/** C# int `/`: truncates toward zero. Never returns -0. */
export function truncDiv(a: number, b: number): number {
  return Math.trunc(a / b) + 0;
}

/**
 * The values of a figure map in ascending numeric id order. C# `ImmutableDictionary<int, T>` enumerates int keys in that
 * order, and code such as `FigureAt` and `LivingFigures` depends on it, so every iteration over figures goes through here
 * (a JS `Map` enumerates in insertion order instead). Memoised per map object; the result is frozen, so copy before sorting or splicing.
 */
const sortedCache = new WeakMap<ReadonlyMap<number, unknown>, readonly unknown[]>();

export function sortedById<T>(m: ReadonlyMap<number, T>): readonly T[] {
  let r = sortedCache.get(m) as readonly T[] | undefined;
  if (r === undefined) {
    r = Object.freeze([...m.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]));
    sortedCache.set(m, r);
  }
  return r;
}
