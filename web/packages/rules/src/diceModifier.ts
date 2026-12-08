// Ported from src/Tactics.Rules/DiceModifier.cs.

export type ModifierKind = 'Base' | 'HigherGround' | 'Ability' | 'Terrain' | 'Shrine' | 'Behind';

/** The C# `Shrine` enum (declared in Board.cs). Task 5 may re-export it from the board module. */
export type Shrine = 'None' | 'Ember' | 'Iron' | 'Wind';

/** One source of attack or defense dice (negative for a penalty). */
export type DiceModifier = {
  readonly kind: ModifierKind;
  readonly dice: number;
  readonly abilityName: string | null;
  readonly shrine: Shrine;
};

/** Mirrors the C# record constructor defaults (abilityName = null, shrine = None). */
export function diceModifier(
  kind: ModifierKind,
  dice: number,
  abilityName: string | null = null,
  shrine: Shrine = 'None',
): DiceModifier {
  return { kind, dice, abilityName, shrine };
}
