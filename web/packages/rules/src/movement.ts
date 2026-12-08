// Ported from src/Tactics.Rules/Movement.cs. STUB: only the signatures LegalCommands calls; Task 8 ports the file.
import type { Figure, GameState } from './gameState';
import type { Hex } from './hex';

/** TODO(Task 8): the hexes a figure can reach (by hexKey) and the path to each; none until ported. */
export function reachable(_s: GameState, _figureId: number, _useLeap: boolean, _facing: number | null = null): ReadonlyMap<string, readonly Hex[]> {
  return new Map();
}

/** TODO(Task 8): the facings a figure may take on landing at `destination`; none until ported. */
export function landingFacings(_s: GameState, _f: Figure, _destination: Hex): readonly number[] {
  return [];
}
