// Ported from tests/Tactics.Ai.Tests/FacingPlannerTests.cs
// How the opponent prices a large figure's facing: lava under the tail, strikes drawn by a pivot, and orders.
import { describe, expect, it } from 'vitest';
import {
  DIRECTIONS,
  type GameState,
  type Hex,
  type Terrain,
  burns,
  canAttack,
  disengageStrikers,
  distance,
  fromOffsetOddR,
  hexAdd,
  hexEq,
  hexKey,
  tailFor,
} from '@shackle/rules';
import { allOrders, endUntilActive, three } from '../../rules/test/helpers/driver';
import { P, face, faceToward, flat, only, place, twoPlayer } from '../../rules/test/helpers/testGames';
import { bestFacing, offense, turnFor } from '../src/index';

const H = fromOffsetOddR;

/**
 * Halveth made large: head (5,5) facing east, tail (4,5). Its unit is acting; only Halveth and Kesh are left, Kesh at
 * `keshAt` facing the tail.
 */
function largeHalveth(keshAt: Hex, terrain?: (c: number, r: number) => Terrain, heights?: (c: number, r: number) => number): GameState {
  let s = twoPlayer(1n, flat(14, 10, 2, heights, terrain));
  [s] = allOrders(s, three('warden_halveth'), three('kesh_brokenchain'));
  [s] = endUntilActive(s, P(0));
  s = { ...s, cards: new Map(s.cards).set('warden_halveth', { ...s.cards.get('warden_halveth')!, size: 2 }) };
  s = faceToward(place(only(s, 1, 6), 6, keshAt), 6, H(4, 5));
  return { ...s, figures: new Map(s.figures).set(1, { ...s.figures.get(1)!, hex: H(5, 5), tail: H(4, 5), facing: 0 }) };
}

describe('FacingPlannerTests', () => {
  it('Best_DoesNotSwingTheTailOntoLava', () => {
    // Kesh three hexes west; the facings that see him (2, 3, 4) would all put the tail on lava.
    const head = H(5, 5);
    const lava = new Set([2, 3, 4].map((fc) => hexKey(tailFor(head, fc))));
    const s = largeHalveth(H(2, 5), (c, r) => (lava.has(hexKey(H(c, r))) ? 'Lava' : 'Ground'));
    const f = s.figures.get(1)!;
    const best = bestFacing(s, f, head, null, P(0));
    expect(best).not.toBeNull();
    expect(burns(s, f, tailFor(head, best!)), `facing ${best} puts the tail on lava`).toBe(false);
  });

  it('TurnFor_DoesNotPivotIntoAStrike_ToFaceAThreat', () => {
    // Kesh stands beside the tail only, behind the head, looking at the tail: any pivot that moves the tail away
    // draws his strike, and nothing can be attacked after turning.
    const s = largeHalveth(H(3, 5));
    const f = s.figures.get(1)!;
    const turn = turnFor(s, f, P(0));
    if (turn === null) return;
    const newTail = tailFor(f.hex, turn.facing);
    expect(disengageStrikers(s, f, [f.hex, f.tail!], [f.hex, newTail])).toHaveLength(0);
  });

  it('OrderPlanner_Offense_CountsAnAttackAfterTurning', () => {
    // Halveth (one hex) walled in by tall columns but for Kesh's hex, right behind it: it can only turn and strike.
    const halveth = H(5, 5);
    const kesh = hexAdd(halveth, DIRECTIONS[3]!);
    let s = twoPlayer(1n, flat(14, 10, 2, (c, r) => (distance(H(c, r), halveth) === 1 && !hexEq(H(c, r), kesh) ? 5 : 0)));
    s = face(place(place(only(s, 1, 6), 1, halveth), 6, kesh), 1, 0);
    expect(canAttack(s, s.figures.get(1)!, s.figures.get(6)!)).toBe(false);
    expect(offense(s, s.figures.get(1)!, P(0))).toBeGreaterThan(0);
  });
});
