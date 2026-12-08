// Ported from tests/Tactics.Rules.Tests/EmberwalkTests.cs
import { describe, expect, it } from 'vitest';
import type { Board } from '../src/board';
import { attackFigure, moveFigure } from '../src/commands';
import type { GameEvent } from '../src/events';
import type { GameState } from '../src/gameState';
import { fromOffsetOddR } from '../src/hex';
import { burns, preview } from '../src/movement';
import { ABILITY_IDS, cardHas, withAbility as cardWithAbility } from '../src/unitCard';
import { allOrders, doCmd, endUntilActive, three } from './helpers/driver';
import { P, cards, flat, only, place, twoPlayer } from './helpers/testGames';

// 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers.
const H = fromOffsetOddR;

const lavaAt = (col: number, row: number): Board => flat(14, 10, 2, undefined, (c, r) => (c === col && r === row ? 'Lava' : 'Ground'));

const withAbility = (s: GameState, cardId: string, ability: string): GameState =>
  ({ ...s, cards: new Map(s.cards).set(cardId, cardWithAbility(s.cards.get(cardId)!, ability)) });

function ready(board: Board, unit0: string, seed = 1n): GameState {
  let s = twoPlayer(seed, board);
  [s] = allOrders(s, three(unit0), three('kesh_brokenchain'));
  [s] = endUntilActive(s, P(0));
  return s;
}

const ofType = <T extends GameEvent['type']>(events: readonly GameEvent[], type: T): Extract<GameEvent, { type: T }>[] =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);

describe('EmberwalkTests', () => {
  it('RealCard_CinderbornRaiders_Emberwalk', () => {
    const card = cards().get('cinderborn_raiders')!;
    expect(cardHas(card, ABILITY_IDS.Emberwalk)).toBe(true);
    expect(card.kind).toBe('Squad');
    expect(card.faction).toBe('Unfettered');
  });

  it('EndingAMoveOnLava_DoesNotBurn', () => {
    let s = place(place(only(withAbility(ready(lavaAt(4, 5), 'warden_halveth'), 'warden_halveth', ABILITY_IDS.Emberwalk), 1, 6), 1, 2, 5), 6, 13, 0);
    let events: GameEvent[];
    [s, events] = doCmd(s, moveFigure(P(0), 1, H(4, 5), false));
    expect(ofType(events, 'TerrainWounded')).toHaveLength(0);
    expect(s.figures.get(1)!.wounds).toBe(0);
  });

  it('Preview_DoesNotWarnOfLava', () => {
    const s = place(place(only(withAbility(ready(lavaAt(4, 5), 'warden_halveth'), 'warden_halveth', ABILITY_IDS.Emberwalk), 1, 6), 1, 2, 5), 6, 13, 0);
    expect(preview(s, 1, H(4, 5), false)!.endsOnLava).toBe(false);
    expect(burns(s, s.figures.get(1)!, H(4, 5))).toBe(false);
  });

  it('PulledOntoLava_DoesNotBurn', () => {
    // Orra drags an emberwalking Kesh from (6,5) onto lava at (5,5)
    for (let seed = 1n; seed < 200n; seed++) {
      let s = place(place(only(withAbility(ready(lavaAt(5, 5), 'chainspeaker_orra', seed), 'kesh_brokenchain', ABILITY_IDS.Emberwalk), 2, 6), 2, 2, 5), 6, 6, 5);
      let events: GameEvent[];
      [s, events] = doCmd(s, attackFigure(P(0), 2, 6));
      if (ofType(events, 'FigurePulled').length === 0) continue;
      expect(s.figures.get(6)!.hex).toEqual(H(5, 5));
      expect(ofType(events, 'TerrainWounded')).toHaveLength(0);
      return;
    }
    expect.fail('no pull found');
  });

  it('OthersStillBurn', () => {
    let s = place(place(only(ready(lavaAt(4, 5), 'warden_halveth'), 1, 6), 1, 2, 5), 6, 13, 0);
    let events: GameEvent[];
    [s, events] = doCmd(s, moveFigure(P(0), 1, H(4, 5), false));
    expect(events).toContainEqual({ type: 'TerrainWounded', figureId: 1, terrain: 'Lava' });
    expect(burns(s, s.figures.get(1)!, H(4, 5))).toBe(true);
  });
});
