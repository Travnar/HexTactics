// Ported from src/Tactics.Rules/SpecialAttacks.cs. STUB: only the signatures LegalCommands and DoAttack call; Task 10 ports the file.
import type { Figure, GameState } from './gameState';
import type { GameEvent } from './events';
import type { Hex } from './hex';
import type { CardAbility, UnitCard } from './unitCard';

/** TODO(Task 10): a card's special attack abilities; none until ported. */
export function specialAttacksOf(_card: UnitCard): readonly CardAbility[] {
  return [];
}

/** TODO(Task 10): whether the figure may still use a special attack; false until ported. */
export function mayUseSpecial(_s: GameState, _f: Figure): boolean {
  return false;
}

/** TODO(Task 10): the hexes a special attack can target; none until ported. */
export function specialTargets(_s: GameState, _f: Figure, _a: CardAbility): readonly Hex[] {
  return [];
}

/** TODO(Task 10): the Omen Ward reaction; until ported it never turns wounds aside. */
export function ward(s: GameState, _target: Figure, wounds: number, _events: GameEvent[]): readonly [GameState, number] {
  return [s, wounds];
}
