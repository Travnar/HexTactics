// Ported from src/Tactics.Rules/Hex.cs. Axial hex coordinate for a pointy-top grid.
import { roundHalfEven, truncDiv } from './util';

export type Hex = { readonly q: number; readonly r: number };

export function hex(q: number, r: number): Hex {
  return { q, r };
}

export function hexKey(h: Hex): string {
  return `${h.q},${h.r}`;
}

/** The hex a `hexKey` names (the inverse of `hexKey`). */
export function hexFromKey(key: string): Hex {
  const [q, r] = key.split(',');
  return { q: Number(q), r: Number(r) };
}

export function hexEq(a: Hex, b: Hex): boolean {
  return a.q === b.q && a.r === b.r;
}

export function hexAdd(a: Hex, b: Hex): Hex {
  return hex(a.q + b.q, a.r + b.r);
}

export function hexSub(a: Hex, b: Hex): Hex {
  return hex(a.q - b.q, a.r - b.r);
}

/** Third cube coordinate (C# `S`). */
export function hexS(h: Hex): number {
  return 0 - h.q - h.r;
}

/** The six neighbor offsets, starting east and going counter-clockwise. */
export const DIRECTIONS: readonly Hex[] = [hex(1, 0), hex(1, -1), hex(0, -1), hex(-1, 0), hex(-1, 1), hex(0, 1)];

export function neighbors(h: Hex): Hex[] {
  return DIRECTIONS.map((d) => hexAdd(h, d));
}

export function distance(a: Hex, b: Hex): number {
  return truncDiv(Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(hexS(a) - hexS(b)), 2);
}

function cubeRound(fq: number, fr: number, fs: number): Hex {
  let q = roundHalfEven(fq);
  let r = roundHalfEven(fr);
  const s = roundHalfEven(fs);
  const dq = Math.abs(q - fq);
  const dr = Math.abs(r - fr);
  const ds = Math.abs(s - fs);
  if (dq > dr && dq > ds) q = -r - s;
  else if (dr > ds) r = -q - s;
  return hex(q | 0, r | 0);
}

/** Hexes on the straight line from a to b, inclusive of both ends. Ties break deterministically. */
export function lineTo(a: Hex, b: Hex): Hex[] {
  const n = distance(a, b);
  if (n === 0) return [a];
  const result: Hex[] = [];
  const aq = a.q + 1e-6;
  const ar = a.r + 2e-6;
  const as = hexS(a) - 3e-6;
  const bs = hexS(b);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    result.push(cubeRound(aq + (b.q - aq) * t, ar + (b.r - ar) * t, as + (bs - as) * t));
  }
  return result;
}

export function fromOffsetOddR(col: number, row: number): Hex {
  return hex(col - truncDiv(row - (row & 1), 2), row);
}

export function toOffsetOddR(h: Hex): [number, number] {
  return [h.q + truncDiv(h.r - (h.r & 1), 2), h.r];
}
