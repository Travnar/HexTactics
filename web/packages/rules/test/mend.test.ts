// Ported from tests/Tactics.Rules.Tests/MendTests.cs
import { describe, expect, it } from 'vitest';
import { attackFigure, endActivation, moveFigure } from '../src/commands';
import type { GameEvent } from '../src/events';
import { createGame } from '../src/gameSetup';
import { type GameState, type PlayerSlot, cardOf, livingFigures } from '../src/gameState';
import { fromOffsetOddR } from '../src/hex';
import { ABILITY_IDS, cardHas, withAbility } from '../src/unitCard';
import { allOrders, doCmd, endUntilActive, three } from './helpers/driver';
import { P, armies, cards, faceToward, flat, place, twoPlayer } from './helpers/testGames';

// 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers. Orra is given Mend for these tests.
const withMend = (s: GameState): GameState => ({
  ...s,
  cards: new Map(s.cards).set('chainspeaker_orra', withAbility(s.cards.get('chainspeaker_orra')!, ABILITY_IDS.Mend)),
});

function ready(seed = 1n): GameState {
  let s = twoPlayer(seed, flat(14, 10));
  [s] = allOrders(s, three('chainspeaker_orra'), three('kesh_brokenchain'));
  [s] = endUntilActive(s, P(0));
  return withMend(s);
}

const hurt = (s: GameState, figureId: number, wounds: number): GameState =>
  ({ ...s, figures: new Map(s.figures).set(figureId, { ...s.figures.get(figureId)!, wounds }) });

const ofType = <T extends GameEvent['type']>(events: readonly GameEvent[], type: T): Extract<GameEvent, { type: T }>[] =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);

const woundsOf = (s: GameState, id: number): number => s.figures.get(id)!.wounds;

describe('MendTests', () => {
  it('RealCard_SisterCorve_Mends', () => {
    const card = cards().get('sister_corve')!;
    expect(cardHas(card, ABILITY_IDS.Mend)).toBe(true);
    expect(card.kind).toBe('Hero');
    expect(card.faction).toBe('Ironbound');
  });

  it('EndingTheTurnWithoutAttacking_HealsTheMostWoundedFriendBeside', () => {
    let s = hurt(hurt(place(place(place(ready(), 2, 4, 5), 1, 5, 5), 3, 3, 5), 1, 2), 3, 1);
    const life = cardOf(s, s.figures.get(1)!).life;
    let events: GameEvent[];
    [s, events] = doCmd(s, endActivation(P(0)));
    expect(events).toContainEqual({ type: 'FigureMended', healerId: 2, figureId: 1, healed: 1, remainingLife: life - 1 });
    expect(woundsOf(s, 1)).toBe(1);
    expect(woundsOf(s, 3)).toBe(1); // one friend only
    const mended = ofType(events, 'FigureMended');
    expect(mended).toHaveLength(1);
    expect(events.indexOf(mended[0]!)).toBeLessThan(events.findIndex((e) => e.type === 'TurnStarted' || e.type === 'RoundEnded'));
  });

  it('Moving_StillMends', () => {
    let s = hurt(place(place(ready(), 2, 3, 5), 1, 5, 5), 1, 1);
    [s] = doCmd(s, moveFigure(P(0), 2, fromOffsetOddR(4, 5)));
    [s] = doCmd(s, endActivation(P(0)));
    expect(woundsOf(s, 1)).toBe(0);
  });

  it('AfterAttacking_NoMend', () => {
    let s = faceToward(place(hurt(place(place(ready(), 2, 4, 5), 1, 5, 5), 1, 1), 6, 4, 1), 2, fromOffsetOddR(4, 1));
    [s] = doCmd(s, attackFigure(P(0), 2, 6));
    if (s.phase === 'GameOver') return;
    let events: GameEvent[];
    [s, events] = doCmd(s, endActivation(P(0)));
    expect(ofType(events, 'FigureMended')).toHaveLength(0);
    expect(woundsOf(s, 1)).toBe(1);
  });

  it('NeverHealsAnEnemy_ItselfOrAFriendFarAway', () => {
    let s = hurt(place(hurt(place(hurt(place(ready(), 2, 4, 5), 2, 1), 6, 5, 5), 6, 2), 1, 7, 5), 1, 2);
    let events: GameEvent[];
    [s, events] = doCmd(s, endActivation(P(0)));
    expect(ofType(events, 'FigureMended')).toHaveLength(0);
    expect([woundsOf(s, 2), woundsOf(s, 6), woundsOf(s, 1)]).toEqual([1, 2, 2]);
  });

  it('Ties_GoToTheLowestFigureNumber', () => {
    const s = hurt(hurt(place(place(place(ready(), 2, 4, 5), 4, 5, 5), 3, 3, 5), 3, 1), 4, 1);
    const [, events] = doCmd(s, endActivation(P(0)));
    const mended = ofType(events, 'FigureMended');
    expect(mended).toHaveLength(1);
    expect(mended[0]!.figureId).toBe(3);
  });

  it('NoWoundedFriend_NoEvent', () => {
    const s = place(place(ready(), 2, 4, 5), 1, 5, 5);
    expect(ofType(doCmd(s, endActivation(P(0)))[1], 'FigureMended')).toHaveLength(0);
  });

  it('HealsATeammatesFigure', () => {
    // Seats 0 and 2 share a team in a three-player game; seat 2's figure stands beside Orra.
    const slots: PlayerSlot[] = [
      { id: P(0), team: 0, armyId: 'ironbound', startZone: 0 },
      { id: P(1), team: 1, armyId: 'unfettered', startZone: 1 },
      { id: P(2), team: 0, armyId: 'unfettered', startZone: 2 },
    ];
    let s = createGame(flat(14, 10, 3), cards(), armies(), slots, 1n);
    [s] = allOrders(s, three('chainspeaker_orra'), three('kesh_brokenchain'), three('kesh_brokenchain'));
    [s] = endUntilActive(s, P(0));
    s = withMend(s);
    const ally = livingFigures(s, P(2))[0]!;
    s = hurt(place(place(s, 2, 4, 5), ally.id, 5, 5), ally.id, 1);
    const [, events] = doCmd(s, endActivation(P(0)));
    expect(events.some((e) => e.type === 'FigureMended' && e.figureId === ally.id)).toBe(true);
  });
});
