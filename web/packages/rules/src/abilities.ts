// Ported from src/Tactics.Rules/Abilities.cs. STUB: only the signatures the turn flow and LegalCommands call; Task 9 ports the file.
import type { Figure, GameState } from './gameState';
import type { UnitCard } from './unitCard';

/** TODO(Task 9): Mend pairs (healer, patient) at the end of a turn; no pairs until ported. */
export function mends(_s: GameState): readonly { readonly healer: Figure; readonly patient: Figure }[] {
  return [];
}

/** TODO(Task 9): `c.Has(Leap)`; false until ported. */
export function hasLeap(_c: UnitCard): boolean {
  return false;
}

/** TODO(Task 9): whether the attacker may still shoot the target; false (no attacks) until ported. */
export function mayAttack(_s: GameState, _attacker: Figure, _target: Figure): boolean {
  return false;
}
