// Ported from tests/Tactics.Rules.Tests/PreviewTests.cs
import { describe, expect, it } from 'vitest';
import type { PlayerId } from '../src/board';
import { attackDice, attackModifiers, defenseDice, defenseModifiers } from '../src/combat';
import { attackFigure, moveFigure } from '../src/commands';
import { diceModifier } from '../src/diceModifier';
import { type GameState, areEnemies, ownerOf } from '../src/gameState';
import { fromOffsetOddR, hexFromKey } from '../src/hex';
import { preview, reachable } from '../src/movement';
import { allOrders, doCmd, endUntilActive, three } from './helpers/driver';
import { P, faceToward, flat, only, place, twoPlayer } from './helpers/testGames';

// 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers
const H = fromOffsetOddR;

const game = (heights?: (c: number, r: number) => number, seed = 1n): GameState => twoPlayer(seed, flat(14, 10, 2, heights));

function activeTurn(s: GameState, p: PlayerId, unit0: string, unit1: string): GameState {
  [s] = allOrders(s, three(unit0), three(unit1));
  [s] = endUntilActive(s, p);
  return s;
}

const sum = (mods: readonly { dice: number }[]): number => mods.reduce((a, m) => a + m.dice, 0);

describe('PreviewTests', () => {
  it('AttackModifiers_FlatGround_BaseOnly', () => {
    const s = faceToward(faceToward(place(place(only(game(), 1, 6), 1, 4, 5), 6, 5, 5), 1, H(5, 5)), 6, H(4, 5));
    expect(attackModifiers(s, s.figures.get(1)!, s.figures.get(6)!)).toEqual([diceModifier('Base', 3)]);
    expect(defenseModifiers(s, s.figures.get(1)!, s.figures.get(6)!)).toEqual([diceModifier('Base', 2)]);
  });

  it('AttackModifiers_HigherGround_Listed', () => {
    const s = faceToward(faceToward(place(place(only(game((c, r) => (c === 4 && r === 5 ? 1 : 0)), 1, 6), 1, 4, 5), 6, 5, 5), 1, H(5, 5)), 6, H(4, 5));
    expect(attackModifiers(s, s.figures.get(1)!, s.figures.get(6)!)).toEqual([diceModifier('Base', 3), diceModifier('HigherGround', 1)]);
  });

  it('DefenseModifiers_HoldFast_NamedAfterCard', () => {
    const s = place(place(place(only(game((c, r) => (c === 5 && r === 5 ? 2 : c === 6 && r === 5 ? 1 : 0)), 1, 6, 7), 1, 5, 5), 6, 6, 5), 7, 13, 0);
    expect(defenseModifiers(s, s.figures.get(6)!, s.figures.get(1)!)).toEqual([
      diceModifier('Base', 4),
      diceModifier('HigherGround', 1),
      diceModifier('Ability', 1, 'Hold Fast'),
    ]);
  });

  it('AttackModifiers_Volley_AfterSquadmateAttacked', () => {
    let s = place(place(place(only(activeTurn(game(), P(1), 'warden_halveth', 'ashmark_skirmishers'), 1, 8, 9), 1, 5, 5), 8, 8, 5), 9, 8, 6);
    s = faceToward(faceToward(faceToward(s, 8, H(5, 5)), 9, H(5, 5)), 1, H(8, 5));
    [s] = doCmd(s, attackFigure(P(1), 8, 1));
    if (!s.figures.has(1)) return; // killed outright: nothing to check
    expect(attackModifiers(s, s.figures.get(9)!, s.figures.get(1)!).at(-1)).toEqual(diceModifier('Ability', 1, 'Volley'));
  });

  it('Dice_AreSumsOfModifiers', () => {
    for (let seed = 1n; seed <= 5n; seed++) {
      const s = twoPlayer(seed);
      for (const a of s.figures.values())
        for (const d of s.figures.values()) {
          if (!areEnemies(s, ownerOf(s, a), ownerOf(s, d))) continue;
          expect(attackDice(s, a, d)).toBe(sum(attackModifiers(s, a, d)));
          expect(defenseDice(s, a, d)).toBe(sum(defenseModifiers(s, a, d)));
        }
    }
  });

  // ---------- move preview ----------

  const leapBoard = (): GameState => {
    let s = activeTurn(game((c, r) => (c >= 6 && r === 5 ? 4 : 0)), P(1), 'warden_halveth', 'kesh_brokenchain');
    s = place(place(place(place(place(place(s, 6, 5, 5), 1, 13, 0), 2, 13, 1), 3, 12, 0), 4, 12, 1), 5, 11, 0);
    return s;
  };

  it('Preview_Unreachable_IsNull', () => {
    const s = place(only(game(), 1), 1, 4, 5);
    expect(preview(s, 1, H(10, 5), false)).toBeNull();
  });

  it('Preview_MatchesReachablePath', () => {
    const s = leapBoard();
    for (const useLeap of [true, false])
      for (const [k, path] of reachable(s, 6, useLeap)) {
        const hex = hexFromKey(k);
        const p = preview(s, 6, hex, useLeap);
        expect(p).not.toBeNull();
        expect(p!.path).toEqual(path);
        expect(p!.destination).toEqual(hex);
        expect(p!.useLeap).toBe(useLeap);
        expect(p!.figureId).toBe(6);
      }
  });

  it('Preview_CostCountsClimb', () => {
    const s = place(only(game((c, r) => (r === 5 && (c === 5 || c === 6) ? 1 : 0)), 1), 1, 4, 5);
    const p = preview(s, 1, H(6, 5), false);
    expect(p).not.toBeNull();
    expect(p!.path).toEqual([H(5, 5), H(6, 5)]);
    expect(p!.cost).toBe(3);
  });

  it('Preview_LeapOnly_CostIgnoresOneClimb', () => {
    const s = leapBoard();
    expect(preview(s, 6, H(6, 5), false)).toBeNull();
    const p = preview(s, 6, H(6, 5), true);
    expect(p).not.toBeNull();
    expect(p!.path).toEqual([H(6, 5)]);
    expect(p!.cost).toBe(1);
  });

  it('Preview_Strikers_InRollOrder', () => {
    const s = place(place(place(only(game(), 1, 3, 6), 6, 5, 5), 1, 4, 5), 3, 5, 4);
    const p = preview(s, 6, H(8, 5), false);
    expect(p).not.toBeNull();
    expect(p!.strikers).toEqual([1, 3]);
  });

  it('Preview_SlipAway_NoStrikers', () => {
    const s = place(place(place(only(game(), 1, 3, 7), 7, 5, 5), 1, 4, 5), 3, 5, 4);
    const p = preview(s, 7, H(8, 5), false);
    expect(p).not.toBeNull();
    expect(p!.strikers).toEqual([]);
  });

  it('Preview_StrikerCount_MatchesAppliedMove', () => {
    for (let seed = 1n; seed <= 10n; seed++) {
      let s = place(place(only(activeTurn(game(undefined, seed), P(1), 'warden_halveth', 'kesh_brokenchain'), 1, 6), 6, 5, 5), 1, 4, 5);
      const p = preview(s, 6, H(8, 5), false);
      expect(p).not.toBeNull();
      let events;
      [s, events] = doCmd(s, moveFigure(P(1), 6, H(8, 5)));
      expect(events.filter((e) => e.type === 'DisengageStruck')).toHaveLength(p!.strikers.length);
      expect(p!.strikers).toHaveLength(1);
    }
  });
});
