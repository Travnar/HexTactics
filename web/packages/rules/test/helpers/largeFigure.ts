// Test helper (C# counterpart: LargeFigureTests.Game and LargeFigureTests.Ready in tests/Tactics.Rules.Tests/LargeFigureTests.cs,
// shared with FacingMoveTests and TurnTests).
import type { Terrain } from '../../src/board';
import { createGame } from '../../src/gameSetup';
import type { GameState } from '../../src/gameState';
import { fromOffsetOddR as H } from '../../src/hex';
import { allOrders, endUntilActive, three } from './driver';
import { P, armies, cards, flat, place, slots, withTail } from './testGames';

type Heights = (c: number, r: number) => number;
type TerrainAt = (c: number, r: number) => Terrain;

/** The usual two-player game on a 14x10 flat board, with Warden Halveth made a large figure (size 2). */
export function largeGame(heights?: Heights, terrain?: TerrainAt): GameState {
  const cs = new Map(cards());
  cs.set('warden_halveth', { ...cs.get('warden_halveth')!, size: 2 });
  return createGame(flat(14, 10, 2, heights, terrain), cs, armies(), slots('ironbound', 'unfettered'), 1n);
}

/** Halveth acting, head at (5,4) and tail at (4,4); everyone else well away. */
export function largeReady(heights?: Heights, terrain?: TerrainAt): GameState {
  let s = largeGame(heights, terrain);
  [s] = allOrders(s, three('warden_halveth'), three('kesh_brokenchain'));
  [s] = endUntilActive(s, P(0));
  const spots: [number, number, number][] = [[2, 1, 1], [3, 11, 0], [4, 12, 0], [5, 13, 0], [6, 12, 8], [7, 13, 9], [8, 11, 9], [9, 10, 9], [10, 9, 9]];
  for (const [id, c, r] of spots) s = place(s, id, c, r);
  return withTail(s, 1, H(5, 4), H(4, 4));
}
