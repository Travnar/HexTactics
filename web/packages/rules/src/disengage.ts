// Ported from src/Tactics.Rules/Movement.cs: the `Disengage` class (who strikes a figure as it leaves them).
import { seesHex } from './facings';
import { type Figure, type GameState, areEnemies, figureDistanceToHex, footprint, ownerOf } from './gameState';
import type { Hex } from './hex';
import { sortedById } from './util';

/** A head hex and an optional tail, as a footprint (C# `Movement.Footprint`). */
export const footprintAt = (head: Hex, tail: Hex | null): readonly Hex[] => (tail !== null ? [head, tail] : [head]);

/**
 * A flying figure's strikers: enemies beside where it takes off that it doesn't land beside, ascending. Nothing it
 * flies past on the way strikes it. A large flier takes off from both its hexes and lands on `destination` and
 * `landingTail`.
 */
export function takeOffStrikers(s: GameState, mover: Figure, destination: Hex, landingTail: Hex | null = null): number[] {
  return disengageStrikers(s, mover, footprint(mover), footprintAt(destination, landingTail));
}

/** Ids of enemy figures adjacent to `from` but not to `to`, ascending. */
export function strikersForStep(s: GameState, mover: Figure, from: Hex, to: Hex): number[] {
  return disengageStrikers(s, mover, [from], [to]);
}

/**
 * Ids of enemy figures beside some hex of `from` (where the mover stood) that they see, and beside none of `to` (where
 * it stands after the step), ascending. A large enemy counts from either of its hexes. (C# `Disengage.Strikers`.)
 */
export function disengageStrikers(s: GameState, mover: Figure, from: readonly Hex[], to: readonly Hex[]): number[] {
  const owner = ownerOf(s, mover);
  return sortedById(s.figures)
    .filter((e) => e.id !== mover.id && areEnemies(s, ownerOf(s, e), owner))
    .filter((e) => from.some((h) => figureDistanceToHex(e, h) === 1 && seesHex(s, e, h)) && to.every((h) => figureDistanceToHex(e, h) !== 1))
    .map((e) => e.id);
}
