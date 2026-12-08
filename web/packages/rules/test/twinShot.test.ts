// Ported from tests/Tactics.Rules.Tests/TwinShotTests.cs
import { describe, expect, it } from 'vitest';
import { attacksPerActivation } from '../src/abilities';
import { attackFigure } from '../src/commands';
import type { GameEvent } from '../src/events';
import type { GameState } from '../src/gameState';
import { legalCommandsForTurn } from '../src/legalCommands';
import { ABILITY_IDS, cardHas, withAbility } from '../src/unitCard';
import { allOrders, doCmd, endUntilActive, reject, three } from './helpers/driver';
import { P, cards, flat, only, place, twoPlayer } from './helpers/testGames';

// 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers. Orra is given Twin Quarrels for these tests.
function ready(ability: string = ABILITY_IDS.TwinShot, withSkirmisher = false): GameState {
  let s = twoPlayer(1n, flat(14, 10));
  [s] = allOrders(s, three('chainspeaker_orra'), three('kesh_brokenchain'));
  [s] = endUntilActive(s, P(0));
  s = { ...s, cards: new Map(s.cards).set('chainspeaker_orra', withAbility(s.cards.get('chainspeaker_orra')!, ability)) };
  // Kesh and Vell both in range, with plenty of life so the first shot can't end the game
  s = withSkirmisher ? place(only(s, 2, 6, 7, 8), 8, 4, 2) : only(s, 2, 6, 7);
  return place(place(place(s, 2, 2, 5), 6, 5, 5), 7, 5, 3);
}

describe('TwinShotTests', () => {
  it('RealCard_Wrenna_TwinQuarrels', () => {
    const card = cards().get('wrenna_twin_quarrels')!;
    expect(cardHas(card, ABILITY_IDS.TwinShot)).toBe(true);
    expect(card.kind).toBe('Hero');
    expect(attacksPerActivation(card)).toBe(2);
  });

  it('AttacksPerActivation_TwoWithTwinQuarrels', () => {
    const orra = cards().get('chainspeaker_orra')!;
    expect(attacksPerActivation(orra)).toBe(1);
    expect(attacksPerActivation(withAbility(orra, ABILITY_IDS.TwinShot))).toBe(2);
  });

  it('AttacksTwice_AtTwoDifferentTargets', () => {
    let s = ready();
    [s] = doCmd(s, attackFigure(P(0), 2, 6));
    expect(legalCommandsForTurn(s)).toContainEqual(attackFigure(P(0), 2, 7));
    expect(legalCommandsForTurn(s)).not.toContainEqual(attackFigure(P(0), 2, 6));
    let events: GameEvent[];
    [s, events] = doCmd(s, attackFigure(P(0), 2, 7));
    expect(events.filter((e) => e.type === 'AttackResolved')).toHaveLength(1);
    expect(legalCommandsForTurn(s).some((c) => c.type === 'AttackFigure')).toBe(false);
  });

  it('SameTargetTwice_IsRejected', () => {
    let s = ready();
    [s] = doCmd(s, attackFigure(P(0), 2, 6));
    reject(s, attackFigure(P(0), 2, 6));
  });

  it('AThirdAttack_IsRejected', () => {
    let s = ready(ABILITY_IDS.TwinShot, true);
    [s] = doCmd(s, attackFigure(P(0), 2, 6));
    [s] = doCmd(s, attackFigure(P(0), 2, 7));
    reject(s, attackFigure(P(0), 2, 8));
  });

  it('WithoutTheAbility_OneAttackOnly', () => {
    let s = ready(ABILITY_IDS.DragDown);
    [s] = doCmd(s, attackFigure(P(0), 2, 6));
    reject(s, attackFigure(P(0), 2, 7));
  });

  it('AfterTheFirstShot_TheUnitCanNoLongerMove', () => {
    let s = ready();
    [s] = doCmd(s, attackFigure(P(0), 2, 6));
    expect(legalCommandsForTurn(s).some((c) => c.type === 'MoveFigure')).toBe(false);
  });
});
