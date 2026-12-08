// Ported from tests/Tactics.Rules.Tests/FlyingTests.cs
import { describe, expect, it } from 'vitest';
import { flies } from '../src/abilities';
import { type Board, boardWith, tileAt } from '../src/board';
import { moveFigure } from '../src/commands';
import type { DisengageStruck, GameEvent } from '../src/events';
import type { GameState } from '../src/gameState';
import { fromOffsetOddR, hexKey } from '../src/hex';
import { preview, reachable } from '../src/movement';
import { ABILITY_IDS, cardHas, withAbility } from '../src/unitCard';
import { allOrders, doCmd, endUntilActive, three } from './helpers/driver';
import { P, cards, flat, only, place, twoPlayer } from './helpers/testGames';

// 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers. Halveth is given Flying for these tests.
const H = fromOffsetOddR;

function withFlyingHalveth(s: GameState): GameState {
  const card = { ...withAbility(s.cards.get('warden_halveth')!, ABILITY_IDS.Flying), climb: 0 };
  return { ...s, cards: new Map(s.cards).set('warden_halveth', card) };
}

function ready(board: Board, seed = 1n): GameState {
  let s = twoPlayer(seed, board);
  [s] = allOrders(s, three('warden_halveth'), three('kesh_brokenchain'));
  [s] = endUntilActive(s, P(0));
  return withFlyingHalveth(s);
}

const ofType = <T extends GameEvent['type']>(events: GameEvent[], type: T) =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);

describe('FlyingTests', () => {
  it('RealCard_GallowsKite_Flies', () => {
    const card = cards().get('gallows_kite')!;
    expect(cardHas(card, ABILITY_IDS.Flying)).toBe(true);
    expect(flies(card)).toBe(true);
    expect(flies(cards().get('warden_halveth')!)).toBe(false);
  });

  it('Flying_EveryStepCostsOne_WhateverTheHeight', () => {
    // a wall of height-6 columns down column 4; a walker with Climb 0 can't get onto it at all
    const board = flat(14, 10, 2, (c) => (c === 4 ? 6 : 0));
    const s = place(place(only(ready(board), 1, 6), 1, 2, 5), 6, 13, 0);
    const p = preview(s, 1, H(4, 5), false)!;
    expect(p.cost).toBe(2);
    expect(p.fallDice).toBe(0);
    const down = preview(s, 1, H(6, 5), false)!; // over the wall and down 6 levels
    expect(down.cost).toBe(4);
    expect(down.fallDice).toBe(0);
  });

  it('Flying_NeverFalls', () => {
    const board = flat(14, 10, 2, (c, r) => (c === 2 && r === 5 ? 6 : 0));
    let s = place(place(only(ready(board), 1, 6), 1, 2, 5), 6, 13, 0);
    let events: GameEvent[];
    [s, events] = doCmd(s, moveFigure(P(0), 1, H(3, 5)));
    expect(ofType(events, 'FigureFell')).toHaveLength(0);
    expect(s.figures.get(1)!.wounds).toBe(0);
  });

  it('Flying_PassesOverFiguresAndPieces_ButCantLandOnThem', () => {
    // a line of enemies and trees across row 5's path; the flyer goes straight over
    const base = flat(14, 10);
    const board = boardWith(base, { ...tileAt(base, H(4, 5))!, feature: 'Tree' });
    const s = place(place(place(only(ready(board), 1, 6, 7), 1, 2, 5), 6, 3, 5), 7, 13, 0);
    const reach = reachable(s, 1, false);
    expect(reach.has(hexKey(H(5, 5)))).toBe(true);
    expect(reach.has(hexKey(H(4, 5)))).toBe(false); // the tree's hex
    expect(reach.has(hexKey(H(3, 5)))).toBe(false); // Kesh's hex
    expect(reach.get(hexKey(H(5, 5)))!.length).toBe(3);
  });

  it('Flying_WaterDoesNotEndTheMove', () => {
    const board = flat(14, 10, 2, undefined, (c) => (c === 4 ? 'Water' : 'Ground'));
    const s = place(place(only(ready(board), 1, 6), 1, 2, 5), 6, 13, 0);
    expect(reachable(s, 1, false).has(hexKey(H(6, 5)))).toBe(true);
  });

  it('Flying_StruckOnlyWhenLeavingWhereItStarted', () => {
    // Kesh stands next to the start; Vell stands beside the flight path further on
    const board = flat(14, 10);
    let s = place(place(place(only(ready(board), 1, 6, 7), 1, 2, 5), 6, 1, 5), 7, 5, 4);
    const p = preview(s, 1, H(6, 5), false)!;
    expect(p.strikers).toEqual([6]);
    let events: GameEvent[];
    [s, events] = doCmd(s, moveFigure(P(0), 1, H(6, 5)));
    const strikes: DisengageStruck[] = ofType(events, 'DisengageStruck');
    expect(strikes).toHaveLength(1);
    expect(strikes[0]!.strikerId).toBe(6);
  });

  it('Flying_EndingOnLava_StillBurns', () => {
    const board = flat(14, 10, 2, undefined, (c, r) => (c === 4 && r === 5 ? 'Lava' : 'Ground'));
    let s = place(place(only(ready(board), 1, 6), 1, 2, 5), 6, 13, 0);
    let events: GameEvent[];
    [s, events] = doCmd(s, moveFigure(P(0), 1, H(4, 5)));
    expect(events).toContainEqual({ type: 'TerrainWounded', figureId: 1, terrain: 'Lava' });
  });
});
