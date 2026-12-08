// Ported from tests/Tactics.Rules.Tests/AbilityTests.cs
import { describe, expect, it } from 'vitest';
import type { PlayerId } from '../src/board';
import { defenseBonus, dragDownDestination, hasLeap, ignoresDisengage } from '../src/abilities';
import { attackDice, defenseDice } from '../src/combat';
import { attackFigure, moveFigure } from '../src/commands';
import type { GameEvent } from '../src/events';
import { type GameState, heightAt } from '../src/gameState';
import { distance, fromOffsetOddR, hexKey, neighbors } from '../src/hex';
import { reachable } from '../src/movement';
import { allOrders, doCmd, endUntilActive, reject, three } from './helpers/driver';
import { P, cards, faceToward, flat, only, place, twoPlayer } from './helpers/testGames';

// 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers
const H = fromOffsetOddR;

const game = (heights?: (c: number, r: number) => number, seed = 1n): GameState => twoPlayer(seed, flat(14, 10, 2, heights));

function activeTurn(s: GameState, p: PlayerId, unit0: string, unit1: string): GameState {
  [s] = allOrders(s, three(unit0), three(unit1));
  [s] = endUntilActive(s, p);
  return s;
}

const fig = (s: GameState, id: number) => s.figures.get(id)!;
const ofType = <T extends GameEvent['type']>(events: readonly GameEvent[], type: T): Extract<GameEvent, { type: T }>[] =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);

describe('AbilityTests', () => {
  it('HoldFast_OnlyWhenHigherThanAllAdjacentEnemies', () => {
    let s = place(place(place(only(game((c, r) => (c === 5 && r === 5 ? 2 : c === 6 && r === 5 ? 1 : 0)), 1, 6, 7), 1, 5, 5), 6, 6, 5), 7, 13, 0);
    expect(defenseBonus(s, fig(s, 6), fig(s, 1))).toBe(1);
    // an adjacent enemy at equal height switches it off
    s = place(place(place(only(game((c, r) => ((c === 5 || c === 4) && r === 5 ? 2 : c === 6 && r === 5 ? 1 : 0)), 1, 6, 7), 1, 5, 5), 6, 6, 5), 7, 4, 5);
    expect(defenseBonus(s, fig(s, 6), fig(s, 1))).toBe(0);
    // no adjacent enemy (ranged attacker): no bonus
    s = place(place(only(game((c, r) => (c === 5 && r === 5 ? 2 : 0)), 1, 8), 1, 5, 5), 8, 9, 5);
    expect(defenseBonus(s, fig(s, 8), fig(s, 1))).toBe(0);
  });

  it('ShieldWall_NeedsAdjacentSquadmate', () => {
    let s = place(place(place(only(game(), 3, 4, 6), 3, 5, 5), 4, 9, 9), 6, 6, 5);
    expect(defenseBonus(s, fig(s, 6), fig(s, 3))).toBe(0);
    s = place(s, 4, 4, 5);
    expect(defenseBonus(s, fig(s, 6), fig(s, 3))).toBe(1);
  });

  it('Volley_SecondAttackOnSameTarget_GetsBonus', () => {
    let s = place(place(place(only(activeTurn(game(), P(1), 'warden_halveth', 'ashmark_skirmishers'), 1, 8, 9), 1, 5, 5), 8, 8, 5), 9, 8, 6);
    s = faceToward(faceToward(faceToward(s, 8, H(5, 5)), 9, H(5, 5)), 1, H(8, 5));
    expect(attackDice(s, fig(s, 9), fig(s, 1))).toBe(2);
    [s] = doCmd(s, attackFigure(P(1), 8, 1));
    if (!s.figures.has(1)) return; // killed outright: nothing to check
    expect(attackDice(s, fig(s, 9), fig(s, 1))).toBe(3);
  });

  it('Volley_DifferentTarget_NoBonus', () => {
    let s = place(place(place(place(only(activeTurn(game(), P(1), 'warden_halveth', 'ashmark_skirmishers'), 1, 2, 8, 9), 1, 5, 5), 2, 5, 7), 8, 8, 5), 9, 8, 6);
    s = faceToward(faceToward(faceToward(faceToward(s, 8, H(5, 5)), 9, H(5, 7)), 1, H(8, 5)), 2, H(8, 6));
    [s] = doCmd(s, attackFigure(P(1), 8, 1));
    expect(attackDice(s, fig(s, 9), fig(s, 2))).toBe(2);
  });

  it('SlipAway_NoDisengage', () => {
    for (let seed = 1n; seed < 20n; seed++) {
      let s = place(place(activeTurn(game(undefined, seed), P(1), 'warden_halveth', 'vell_thornwise'), 7, 5, 5), 1, 6, 5);
      let events: GameEvent[];
      [s, events] = doCmd(s, moveFigure(P(1), 7, H(2, 5)));
      expect(ofType(events, 'DisengageStruck')).toHaveLength(0);
    }
  });

  it('Leap_ClimbsBeyondLimitOnce', () => {
    let s = activeTurn(game((c, r) => (c >= 6 && r === 5 ? 4 : 0)), P(1), 'warden_halveth', 'kesh_brokenchain');
    s = place(place(place(place(place(place(s, 6, 5, 5), 1, 13, 0), 2, 13, 1), 3, 12, 0), 4, 12, 1), 5, 11, 0);
    expect(reachable(s, 6, false).has(hexKey(H(6, 5)))).toBe(false);
    expect(reachable(s, 6, true).has(hexKey(H(6, 5)))).toBe(true);
    reject(s, moveFigure(P(1), 6, H(6, 5)));
    [s] = doCmd(s, moveFigure(P(1), 6, H(6, 5), true));
    expect(fig(s, 6).hex).toEqual(H(6, 5));
  });

  it('Leap_NotTwice', () => {
    // two cliffs of +3 in a row: 0 -> 3 -> 6? heights max 4, so 0 -> 3 at c6, then 3 -> ... use 0 -> 3 and 0 -> 3 via a pit
    const h = (c: number, r: number): number => (r === 5 && c === 6 ? 3 : r === 5 && c === 7 ? 0 : r === 5 && c === 8 ? 3 : 0);
    const s = place(place(only(activeTurn(game(h), P(1), 'warden_halveth', 'kesh_brokenchain'), 6, 1), 6, 5, 5), 1, 13, 0);
    // walls around the corridor so the only way is through the cliffs: test only the corridor hexes
    const reach = reachable(s, 6, true);
    expect(reach.has(hexKey(H(6, 5)))).toBe(true);
    expect(reach.get(hexKey(H(6, 5)))!.length === 1).toBe(true);
    // Reaching c8 directly along the row needs a second leap (0 -> 3). Any found path must avoid two big climbs.
    const path = reach.get(hexKey(H(8, 5)));
    if (path !== undefined) {
      let bigClimbs = 0;
      let at = H(5, 5);
      for (const step of path) {
        if (heightAt(s, step) - heightAt(s, at) > 2) bigClimbs++;
        at = step;
      }
      expect(bigClimbs <= 1).toBe(true);
    }
  });

  it('Abilities_FlagsFromCards', () => {
    const c = cards();
    expect(hasLeap(c.get('kesh_brokenchain')!)).toBe(true);
    expect(hasLeap(c.get('vell_thornwise')!)).toBe(false);
    expect(ignoresDisengage(c.get('vell_thornwise')!)).toBe(true);
    expect(ignoresDisengage(c.get('kesh_brokenchain')!)).toBe(false);
  });

  it('DragDown_PullsTowardOrra', () => {
    for (let seed = 1n; seed < 200n; seed++) {
      let s = place(place(only(activeTurn(game(undefined, seed), P(0), 'chainspeaker_orra', 'kesh_brokenchain'), 2, 6), 2, 2, 5), 6, 6, 5);
      let events: GameEvent[];
      [s, events] = doCmd(s, attackFigure(P(0), 2, 6));
      const attacks = ofType(events, 'AttackResolved');
      expect(attacks).toHaveLength(1);
      if (attacks[0]!.wounds === 0) continue;
      const pulls = ofType(events, 'FigurePulled');
      expect(pulls).toHaveLength(1);
      expect(pulls[0]!.from).toEqual(H(6, 5));
      expect(pulls[0]!.to).toEqual(H(5, 5));
      expect(fig(s, 6).hex).toEqual(H(5, 5));
      return;
    }
    expect.fail('no wounding attack found');
  });

  it('DragDown_NoPullIfBlockedOrMelee', () => {
    let s = place(place(place(place(only(game(), 2, 6, 7, 8), 2, 2, 5), 6, 6, 5), 7, 13, 0), 8, 13, 9);
    expect(dragDownDestination(s, fig(s, 2), fig(s, 6))).toEqual(H(5, 5));
    // every hex closer to Orra is occupied: no pull
    const closer = neighbors(H(6, 5)).filter((n) => distance(n, H(2, 5)) < 4);
    expect(closer).toHaveLength(1);
    s = place(s, 7, closer[0]!);
    expect(dragDownDestination(s, fig(s, 2), fig(s, 6))).toBeNull();
    // adjacent target: nowhere closer to go
    s = place(place(only(game(), 2, 6), 2, 5, 5), 6, 6, 5);
    expect(dragDownDestination(s, fig(s, 2), fig(s, 6))).toBeNull();
  });

  it('DragDown_NotForNonOrraAttacks', () => {
    for (let seed = 1n; seed < 200n; seed++) {
      let s = place(place(only(activeTurn(game(undefined, seed), P(1), 'warden_halveth', 'ashmark_skirmishers'), 1, 8), 8, 2, 5), 1, 5, 5);
      let events: GameEvent[];
      [s, events] = doCmd(s, attackFigure(P(1), 8, 1));
      const attacks = ofType(events, 'AttackResolved');
      expect(attacks).toHaveLength(1);
      if (attacks[0]!.wounds === 0) continue;
      expect(ofType(events, 'FigurePulled')).toHaveLength(0);
      return;
    }
  });

  it('AbilityBonus_StacksWithHeight', () => {
    const s = place(place(place(only(game((c, r) => (c === 5 && r === 5 ? 1 : 0)), 3, 4, 6), 3, 5, 5), 4, 4, 5), 6, 6, 5);
    expect(defenseDice(s, fig(s, 6), fig(s, 3))).toBe(3 + 1 + 1);
  });
});
