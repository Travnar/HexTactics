// Test helper (C# counterparts: CarryTests.Ready and Haul in tests/Tactics.Rules.Tests/CarryTests.cs, and PowerTests.Ready,
// Power, Exchange, Blink and Raise in tests/Tactics.Rules.Tests/PowerTests.cs; shared with FacingMoveTests and FacingCombatTests).
import { createGame } from '../../src/gameSetup';
import type { GameState } from '../../src/gameState';
import { ABILITY_IDS, type CardAbility, addAbility } from '../../src/unitCard';
import { allOrders, endUntilActive, three } from './driver';
import { P, armies, cards, flat, place, slots } from './testGames';

/** C# `CarryTests.Haul`. */
export const haul = (max = 2, cardIds = 'ashmark_skirmishers'): CardAbility => ({
  id: ABILITY_IDS.Carry, name: 'Haul', text: '', settings: { values: new Map([['maxFigures', String(max)], ['cards', cardIds]]) },
});

const placeAll = (s: GameState, spots: readonly (readonly [number, number, number])[]): GameState =>
  spots.reduce((acc, [id, c, r]) => place(acc, id, c, r), s);

/**
 * Kesh carries and is acting at (5,4), Skirmishers 8 at (4,4) and 9 at (6,4) beside him, 10 at (5,7) not beside him,
 * Vell at (5,3) beside him. The Ironbound stand far off.
 */
export function carryReady(heights?: (c: number, r: number) => number, seed = 1n, carry?: CardAbility): GameState {
  const cs = new Map(cards());
  cs.set('kesh_brokenchain', addAbility(cs.get('kesh_brokenchain')!, carry ?? haul()));
  let s = createGame(flat(14, 10, 2, heights), cs, armies(), slots('ironbound', 'unfettered'), seed);
  [s] = allOrders(s, three('warden_halveth'), three('kesh_brokenchain'));
  [s] = endUntilActive(s, P(1));
  return placeAll(s, [[1, 1, 8], [2, 2, 8], [3, 11, 1], [4, 12, 1], [5, 13, 1], [6, 5, 4], [7, 5, 3], [8, 4, 4], [9, 6, 4], [10, 5, 7]]);
}

/** C# `PowerTests.Power`. */
export const power = (id: string, name: string, ...settings: (readonly [string, string])[]): CardAbility =>
  ({ id, name, text: '', settings: { values: new Map(settings) } });

/** Halveth has the power and is acting at (5,4); Sentinels at (5,6),(6,6),(7,6); Kesh far off at (12,8). */
export function powerReady(p: CardAbility): GameState {
  const cs = new Map(cards());
  cs.set('warden_halveth', addAbility(cs.get('warden_halveth')!, p));
  let s = createGame(flat(14, 10), cs, armies(), slots('ironbound', 'unfettered'), 1n);
  [s] = allOrders(s, three('warden_halveth'), three('kesh_brokenchain'));
  [s] = endUntilActive(s, P(0));
  return placeAll(s, [[1, 5, 4], [2, 1, 1], [3, 5, 6], [4, 6, 6], [5, 7, 6], [6, 12, 8], [7, 13, 9], [8, 11, 9], [9, 10, 9], [10, 9, 9]]);
}

export const exchangePower = power(ABILITY_IDS.Exchange, 'Chain Exchange', ['range', '4']);
export const blinkPower = power(ABILITY_IDS.Blink, 'Slip the Chain', ['range', '3']);
export const raisePower = power(ABILITY_IDS.Raise, 'Rekindle');
