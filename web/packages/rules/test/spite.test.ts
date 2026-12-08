// Ported from tests/Tactics.Rules.Tests/SpiteTests.cs
import { describe, expect, it } from 'vitest';
import { attackFigure } from '../src/commands';
import { SPITE_WOUNDS } from '../src/constants';
import { blades, shields } from '../src/dice';
import type { GameEvent } from '../src/events';
import { type GameState, cardOf } from '../src/gameState';
import { ABILITY_IDS, cardHas, withAbility } from '../src/unitCard';
import { allOrders, doCmd, endUntilActive, three } from './helpers/driver';
import { P, cards, flat, only, place, twoPlayer } from './helpers/testGames';

// 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers. Kesh is given Spite for these tests.
function ready(seed: bigint, unit0 = 'warden_halveth'): GameState {
  let s = twoPlayer(seed, flat(14, 10));
  [s] = allOrders(s, three(unit0), three('kesh_brokenchain'));
  [s] = endUntilActive(s, P(0));
  return { ...s, cards: new Map(s.cards).set('kesh_brokenchain', withAbility(s.cards.get('kesh_brokenchain')!, ABILITY_IDS.Spite)) };
}

const ofType = <T extends GameEvent['type']>(events: readonly GameEvent[], type: T): Extract<GameEvent, { type: T }>[] =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);

describe('SpiteTests', () => {
  it('RealCard_BrannocTheUnbowed_HasSpite', () => {
    const card = cards().get('brannoc_unbowed')!;
    expect(cardHas(card, ABILITY_IDS.Spite)).toBe(true);
    expect(card.faction).toBe('Unfettered');
  });

  it('Melee_MoreBlocksThanHits_WoundsTheAttacker', () => {
    let struck = 0, spared = 0;
    for (let seed = 1n; seed <= 60n; seed++) {
      let s = place(place(only(ready(seed), 1, 6), 1, 4, 5), 6, 5, 5);
      let events: GameEvent[];
      [s, events] = doCmd(s, attackFigure(P(0), 1, 6));
      const attacks = ofType(events, 'AttackResolved');
      expect(attacks).toHaveLength(1);
      const attack = attacks[0]!;
      const spites = ofType(events, 'SpiteStruck');
      expect(spites.length).toBeLessThanOrEqual(1);
      const spite = spites[0] ?? null;
      if (shields(attack.defenseFaces) > blades(attack.attackFaces)) {
        expect(spite).toEqual({ type: 'SpiteStruck', defenderId: 6, attackerId: 1, wounds: SPITE_WOUNDS });
        expect(s.figures.get(1)!.wounds).toBe(SPITE_WOUNDS);
        struck++;
      } else {
        expect(spite).toBeNull();
        expect(s.figures.get(1)!.wounds).toBe(0);
        spared++;
      }
    }
    expect(struck > 0 && spared > 0, `struck ${struck}, spared ${spared}`).toBe(true);
  });

  it('Ranged_NeverProvokesSpite', () => {
    for (let seed = 1n; seed <= 30n; seed++) {
      let s = place(place(only(ready(seed, 'chainspeaker_orra'), 2, 6), 2, 2, 5), 6, 5, 5);
      let events: GameEvent[];
      [s, events] = doCmd(s, attackFigure(P(0), 2, 6));
      expect(ofType(events, 'SpiteStruck')).toHaveLength(0);
    }
  });

  it('Spite_CanDestroyTheAttacker_AndEndTheGame', () => {
    for (let seed = 1n; seed <= 60n; seed++) {
      let s = place(place(only(ready(seed), 1, 6), 1, 4, 5), 6, 5, 5);
      const f1 = s.figures.get(1)!;
      s = { ...s, figures: new Map(s.figures).set(1, { ...f1, wounds: cardOf(s, f1).life - 1 }) };
      let events: GameEvent[];
      [s, events] = doCmd(s, attackFigure(P(0), 1, 6));
      if (ofType(events, 'SpiteStruck').length === 0) continue;
      expect(events).toContainEqual({ type: 'FigureDestroyed', figureId: 1 });
      expect(s.phase).toBe('GameOver');
      return;
    }
    expect.fail('no seed in 1..60 gave Kesh more blocks than hits');
  });

  it('WithoutSpite_NothingHappens', () => {
    for (let seed = 1n; seed <= 30n; seed++) {
      let s = twoPlayer(seed, flat(14, 10));
      [s] = allOrders(s, three('warden_halveth'), three('kesh_brokenchain'));
      [s] = endUntilActive(s, P(0));
      s = place(place(only(s, 1, 6), 1, 4, 5), 6, 5, 5);
      const [, events] = doCmd(s, attackFigure(P(0), 1, 6));
      expect(ofType(events, 'SpiteStruck')).toHaveLength(0);
    }
  });
});
