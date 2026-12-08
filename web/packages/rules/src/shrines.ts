// Ported from src/Tactics.Rules/Shrines.cs. STUB: only the signatures Movement, Combat and the move rules call; Task 9
// ports the file.
import type { PlayerId, Shrine } from './board';
import type { GameEvent } from './events';
import type { GameState } from './gameState';

/** TODO(Task 9): the shrine's dice or move points for the player's team; 0 until ported. */
export function shrineBonus(_s: GameState, _player: PlayerId, _kind: Shrine): number {
  return 0;
}

/** TODO(Task 9): after a figure arrives on a hex by a move or a pull, claims any shrine under it; does nothing until ported. */
export function claimIfOnShrine(s: GameState, _figureId: number, _events: GameEvent[]): GameState {
  return s;
}
