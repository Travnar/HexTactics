// Ported from src/Tactics.Rules/Commands.cs. A player decision; apply with `apply` (gameRules.ts).
// Each C# record is a union member whose `type` is the record name; fields are the C# properties in camelCase.
// The small constructor functions below stand in for the C# constructors' default arguments (null, not undefined).
import type { PlayerId } from './board';
import type { Hex } from './hex';

/**
 * Order markers I, II and III, in that order, on the player's units. `feint`, if given, is the unit under a fourth marker
 * that is never revealed and does nothing: it only keeps opponents guessing.
 */
export type AssignOrders = { readonly type: 'AssignOrders'; readonly player: PlayerId; readonly unitIds: readonly string[]; readonly feint: string | null };

/** A figure carried along on a `MoveFigure`, and the hex beside the destination it is set down on. */
export type CarriedFigure = { readonly figureId: number; readonly setDown: Hex };

/**
 * A figure's move. A carrier may take figures with it. `facing` is the way it faces when it lands (free of charge);
 * null means the way of its last step.
 */
export type MoveFigure = {
  readonly type: 'MoveFigure';
  readonly player: PlayerId;
  readonly figureId: number;
  readonly destination: Hex;
  readonly useLeap: boolean;
  readonly carried: readonly CarriedFigure[] | null;
  readonly facing: number | null;
};

export type AttackFigure = { readonly type: 'AttackFigure'; readonly player: PlayerId; readonly attackerId: number; readonly targetId: number };

/** Uses a special attack ability (area_attack, omen_strike or a power) at a hex, in place of all the figure's attacks. */
export type UseSpecialAttack = {
  readonly type: 'UseSpecialAttack';
  readonly player: PlayerId;
  readonly figureId: number;
  readonly abilityId: string;
  readonly target: Hex;
};

/** Turns a figure of the acting unit in place to `facing`, in place of its move; it may still attack afterwards. */
export type TurnFigure = { readonly type: 'TurnFigure'; readonly player: PlayerId; readonly figureId: number; readonly facing: number };

export type EndActivation = { readonly type: 'EndActivation'; readonly player: PlayerId };

export type Command = AssignOrders | MoveFigure | AttackFigure | UseSpecialAttack | TurnFigure | EndActivation;

export const assignOrders = (player: PlayerId, unitIds: readonly string[], feint: string | null = null): AssignOrders =>
  ({ type: 'AssignOrders', player, unitIds, feint });

export const moveFigure = (
  player: PlayerId,
  figureId: number,
  destination: Hex,
  useLeap = false,
  carried: readonly CarriedFigure[] | null = null,
  facing: number | null = null,
): MoveFigure => ({ type: 'MoveFigure', player, figureId, destination, useLeap, carried, facing });

export const attackFigure = (player: PlayerId, attackerId: number, targetId: number): AttackFigure =>
  ({ type: 'AttackFigure', player, attackerId, targetId });

export const useSpecialAttack = (player: PlayerId, figureId: number, abilityId: string, target: Hex): UseSpecialAttack =>
  ({ type: 'UseSpecialAttack', player, figureId, abilityId, target });

export const turnFigure = (player: PlayerId, figureId: number, facing: number): TurnFigure =>
  ({ type: 'TurnFigure', player, figureId, facing });

export const endActivation = (player: PlayerId): EndActivation => ({ type: 'EndActivation', player });
