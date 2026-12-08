// Ported from src/Tactics.Rules/Carrying.cs. STUB: only the signatures the move rules call; Task 10 ports the file.
import type { CarriedFigure } from './commands';
import type { GameEvent } from './events';
import type { Figure, GameState } from './gameState';
import type { Hex } from './hex';

/**
 * Why a move's carried list is not allowed, or null when it is (an empty or missing list always is).
 * TODO(Task 10): until ported, any non-empty list is refused with 'not ported yet'.
 */
export function carryProblem(_s: GameState, _carrier: Figure, _destination: Hex, carriedList: readonly CarriedFigure[] | null): string | null {
  if (carriedList === null || carriedList.length === 0) return null;
  return 'not ported yet';
}

/** TODO(Task 10): sets carried figures down after the carrier's path; does nothing until ported. */
export function setDown(s: GameState, _carrierId: number, _carriedList: readonly CarriedFigure[] | null, _events: GameEvent[]): GameState {
  return s;
}
