// Ported from src/Tactics.Rules/Abilities.cs. PARTIAL: the pure card checks Movement, Combat and the turn flow need are
// ported (`has(card, id)` and the attack count); every rule that does more is a stub marked TODO(Task 9). Task 9 ports the file.
import type { Activation, Figure, GameState } from './gameState';
import { cardOf } from './gameState';
import type { DieFace } from './dice';
import type { GameEvent } from './events';
import { ABILITY_IDS, type UnitCard, has } from './unitCard';

/** Undermine: higher ground gives a defender no extra die against this figure's attacks. */
export const ignoresHeightDefense = (attacker: UnitCard): boolean => has(attacker, ABILITY_IDS.Undermine);

/** TODO(Task 9): the attacker's own ability dice against this target (Volley); none until ported. */
export function attackBonuses(_s: GameState, _attacker: Figure, _target: Figure): readonly { readonly name: string; readonly dice: number }[] {
  return [];
}

/** TODO(Task 9): the defender's own ability dice against this attacker (Hold Fast, Shield Wall); none until ported. */
export function defenseBonuses(_s: GameState, _attacker: Figure, _defender: Figure): readonly { readonly name: string; readonly dice: number }[] {
  return [];
}

/** TODO(Task 9): Mend pairs (healer, patient) at the end of a turn; no pairs until ported. */
export function mends(_s: GameState): readonly { readonly healer: Figure; readonly patient: Figure }[] {
  return [];
}

/** TODO(Task 9): the Gaol Bell covering the defender; null (no bell) until ported. */
export function bellFor(_s: GameState, _defender: Figure): Figure | null {
  return null;
}

/** TODO(Task 9): Spite; false until ported. */
export function provokes(_s: GameState, _attacker: Figure, _defender: Figure, _attack: readonly DieFace[], _defense: readonly DieFace[]): boolean {
  return false;
}

export const ignoresDisengage = (c: UnitCard): boolean => has(c, ABILITY_IDS.SlipAway);

export const hasLeap = (c: UnitCard): boolean => has(c, ABILITY_IDS.Leap);

/** How many attacks the figure may make in one activation: two with Twin Quarrels (at different targets), else one. */
export const attacksPerActivation = (c: UnitCard): number => (has(c, ABILITY_IDS.TwinShot) ? 2 : 1);

/** Whether the figure has an attack left this activation. */
export const hasAttackLeft = (act: Activation, attacker: Figure, card: UnitCard): boolean =>
  !act.specials.has(attacker.id) && act.shots.filter((x) => x.attackerId === attacker.id).length < attacksPerActivation(card);

/** Whether the figure may attack this target now: it has an attack left and hasn't attacked this target yet. */
export function mayAttack(s: GameState, attacker: Figure, target: Figure): boolean {
  const act = s.current;
  return act !== null && hasAttackLeft(act, attacker, cardOf(s, attacker))
    && !act.shots.some((x) => x.attackerId === attacker.id && x.targetId === target.id);
}

/** Emberwalk: lava never burns the figure, whether it ends a move there or is pulled there. */
export const walksOnEmbers = (c: UnitCard): boolean => has(c, ABILITY_IDS.Emberwalk);

/**
 * Flying: the figure moves over height, water, figures and terrain pieces; every step costs 1 and it never falls.
 * It still can't end on a figure or a terrain piece, and only enemies beside where it takes off strike it.
 */
export const flies = (c: UnitCard): boolean => has(c, ABILITY_IDS.Flying);

/** TODO(Task 9): Drag Down's pull after a wounding attack; does nothing until ported. */
export function afterWoundingAttack(s: GameState, _attacker: Figure, _target: Figure, _events: GameEvent[]): GameState {
  return s;
}
