// Ported from src/Tactics.Rules/Facings.cs. A facing is an index into DIRECTIONS (0 is east, then counter-clockwise).
import type { Figure, GameState } from './gameState';
import { cardOf, footprint } from './gameState';
import { DIRECTIONS, hexEq, hexSub, type Hex } from './hex';
import { ABILITY_IDS, has } from './unitCard';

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

/**
 * Whether `viewer` sees the hex: it lies in the front half from the viewer's head (a large figure looks from its head;
 * its tail is its back). A Watchful figure sees every hex.
 */
export function seesHex(s: GameState, viewer: Figure, h: Hex): boolean {
  return inFront(viewer.hex, viewer.facing, h) || has(cardOf(s, viewer), ABILITY_IDS.Watchful);
}

/** Whether `viewer` sees `target`: either of the target's hexes is in its front half. */
export function sees(s: GameState, viewer: Figure, target: Figure): boolean {
  return footprint(target).some((h) => seesHex(s, viewer, h));
}

/** An attack comes from behind when the defender doesn't see the attacker. */
export function isBehind(s: GameState, attacker: Figure, defender: Figure): boolean {
  return !sees(s, defender, attacker);
}
