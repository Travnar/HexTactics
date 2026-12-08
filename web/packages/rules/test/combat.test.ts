// Ported from tests/Tactics.Rules.Tests/CombatTests.cs
import { describe, expect, it } from 'vitest';
import { attackDice, canAttack, defenseDice, wounds } from '../src/combat';
import type { GameState } from '../src/gameState';
import { fromOffsetOddR } from '../src/hex';
import { hasLineOfSight } from '../src/lineOfSight';
import { faceToward, flat, only, place, twoPlayer } from './helpers/testGames';

// 1 Halveth (melee, atk3 def4 climb1), 2 Orra (range5 atk2 def2), 6 Kesh (melee atk4 def2 climb2), 8 Skirmisher (range4 atk2 def1)
const H = fromOffsetOddR;

const game = (heights?: (c: number, r: number) => number): GameState => twoPlayer(1n, flat(14, 10, 2, heights));
const fig = (s: GameState, id: number) => s.figures.get(id)!;

describe('CombatTests', () => {
  it('Melee_RequiresAdjacency', () => {
    let s = place(place(only(game(), 1, 6), 1, 4, 5), 6, 6, 5);
    expect(canAttack(s, fig(s, 1), fig(s, 6))).toBe(false);
    s = place(s, 6, 5, 5);
    expect(canAttack(s, fig(s, 1), fig(s, 6))).toBe(true);
  });

  it('CannotAttackTeammate', () => {
    const s = place(place(place(only(game(), 1, 2, 6), 1, 4, 5), 2, 5, 5), 6, 13, 0);
    expect(canAttack(s, fig(s, 1), fig(s, 2))).toBe(false);
  });

  it('Melee_HeightGapTooLarge_Blocked', () => {
    // Halveth climb 1: may hit a gap of 2, not 3
    let s = place(place(only(game((c, r) => (c === 5 && r === 5 ? 3 : 0)), 1, 6), 1, 4, 5), 6, 5, 5);
    expect(canAttack(s, fig(s, 1), fig(s, 6))).toBe(false);
    s = place(place(only(game((c, r) => (c === 5 && r === 5 ? 2 : 0)), 1, 6), 1, 4, 5), 6, 5, 5);
    expect(canAttack(s, fig(s, 1), fig(s, 6))).toBe(true);
  });

  it('Ranged_OutOfRange_Blocked', () => {
    let s = place(place(only(game(), 2, 6), 2, 1, 5), 6, 7, 5);
    expect(canAttack(s, fig(s, 2), fig(s, 6))).toBe(false); // distance 6 > range 5
    s = place(s, 6, 6, 5);
    expect(canAttack(s, fig(s, 2), fig(s, 6))).toBe(true);
  });

  it('Ranged_BlockedByTallColumn', () => {
    const s = place(place(only(game((c, r) => (c === 4 && r === 5 ? 2 : 0)), 2, 6), 2, 2, 5), 6, 6, 5);
    expect(hasLineOfSight(s, H(2, 5), H(6, 5))).toBe(false);
    expect(canAttack(s, fig(s, 2), fig(s, 6))).toBe(false);
  });

  it('Ranged_NotBlockedByLowerColumn', () => {
    // attacker stands at height 2, wall of height 2 in between: not taller than both, so visible
    const s = place(place(only(game((c, r) => ((c === 2 && r === 5) || (c === 4 && r === 5) ? 2 : 0)), 2, 6), 2, 2, 5), 6, 6, 5);
    expect(hasLineOfSight(s, H(2, 5), H(6, 5))).toBe(true);
    expect(canAttack(s, fig(s, 2), fig(s, 6))).toBe(true);
  });

  it('Ranged_BlockedByFigureInBetween', () => {
    const s = place(place(place(only(game(), 2, 6, 7), 2, 2, 5), 6, 6, 5), 7, 4, 5);
    expect(canAttack(s, fig(s, 2), fig(s, 6))).toBe(false);
  });

  it('HigherAttacker_GetsPlusOneAttack', () => {
    const s = faceToward(faceToward(place(place(only(game((c, r) => (c === 4 && r === 5 ? 1 : 0)), 1, 6), 1, 4, 5), 6, 5, 5), 1, H(5, 5)), 6, H(4, 5));
    expect(attackDice(s, fig(s, 1), fig(s, 6))).toBe(3 + 1);
    expect(defenseDice(s, fig(s, 1), fig(s, 6))).toBe(2);
  });

  it('HigherDefender_GetsPlusOneDefense', () => {
    const s = place(place(only(game((c, r) => (c === 5 && r === 5 ? 1 : 0)), 1, 6), 1, 4, 5), 6, 5, 5);
    expect(attackDice(s, fig(s, 6), fig(s, 1))).toBe(4 + 1); // Kesh is higher
    expect(defenseDice(s, fig(s, 6), fig(s, 1))).toBe(4); // Halveth is lower: no bonus
    expect(defenseDice(s, fig(s, 1), fig(s, 6))).toBe(2 + 1);
  });

  it('Wounds_NeverNegative', () => {
    expect(wounds(1, 3)).toBe(0);
    expect(wounds(3, 1)).toBe(2);
  });
});
