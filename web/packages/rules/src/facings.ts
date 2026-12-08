// Ported from src/Tactics.Rules/Facings.cs. A facing is an index into DIRECTIONS (0 is east, then counter-clockwise).
// Deferred to Task 6 (need Figure/GameState): seesHex, sees, isBehind.
import { DIRECTIONS, hexEq, hexSub, type Hex } from './hex';

/** Dot product of two axial offsets on a pointy-top grid, scaled by 4 to stay integer. */
function dot(a: Hex, b: Hex): number {
  return 3 * (2 * a.q + a.r) * (2 * b.q + b.r) + 9 * a.r * b.r;
}

export function inFront(eye: Hex, facing: number, h: Hex): boolean {
  return dot(DIRECTIONS[facing]!, hexSub(h, eye)) >= 0;
}

/** The direction pointing most nearly from `from` to `to`; ties, and from == to, go to the lowest index. */
export function toward(from: Hex, to: Hex): number {
  const v = hexSub(to, from);
  let best = 0;
  let bestDot = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < 6; i++) {
    const d = dot(DIRECTIONS[i]!, v);
    if (d > bestDot) {
      best = i;
      bestDot = d;
    }
  }
  return best;
}

/** The direction from `from` to `to` when they are neighbors, else null. */
export function directionOf(from: Hex, to: Hex): number | null {
  const v = hexSub(to, from);
  for (let i = 0; i < 6; i++) if (hexEq(DIRECTIONS[i]!, v)) return i;
  return null;
}

export function clockwise(facing: number): number {
  return (facing + 5) % 6;
}
export function counterClockwise(facing: number): number {
  return (facing + 1) % 6;
}
export function opposite(facing: number): number {
  return (facing + 3) % 6;
}
