// Ported from tests/Tactics.Rules.Tests/PowerTests.cs (Ready, Power, Exchange, Blink and Raise live in helpers/specials.ts).
// Board-changing powers, used like a special attack (in place of every attack this activation): Exchange swaps places with
// a friend, Blink steps to an empty hex, Raise brings back a fallen figure of a friendly common squad.
import { describe, expect, it } from 'vitest';
import { checkAbility } from '../src/abilityRegistry';
import { boardWith, tileAt } from '../src/board';
import { useSpecialAttack } from '../src/commands';
import { LAVA_WOUNDS } from '../src/constants';
import { FormatException } from '../src/errors';
import type { GameEvent } from '../src/events';
import { createGame } from '../src/gameSetup';
import { type GameState, figure } from '../src/gameState';
import { type Hex, distance, fromOffsetOddR, hexEq, hexKey } from '../src/hex';
import { legalCommandsForTurn } from '../src/legalCommands';
import { raiseFrom, specialTargets } from '../src/specialAttacks';
import { ABILITY_IDS as A, type Army, addAbility, isSpecial } from '../src/unitCard';
import { U, doCmd, reject } from './helpers/driver';
import { blinkPower as Blink, exchangePower as Exchange, power, powerReady as ready, raisePower as Raise } from './helpers/specials';
import { P, armies, cards, flat, place, slots } from './helpers/testGames';

// 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers
const H = fromOffsetOddR;

const ofType = <T extends GameEvent['type']>(events: GameEvent[], type: T) =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);

const withTile = (s: GameState, h: Hex, change: object): GameState => ({ ...s, board: boardWith(s.board, { ...tileAt(s.board, h)!, ...change }) });

const without = (s: GameState, ...ids: number[]): GameState => {
  const figures = new Map(s.figures);
  for (const id of ids) figures.delete(id);
  return { ...s, figures };
};

const contains = (hexes: readonly Hex[], h: Hex): boolean => hexes.some((x) => hexEq(x, h));

describe('PowerTests', () => {
  it('Registry_KnowsThePowers', () => {
    checkAbility('x', Exchange);
    checkAbility('x', Blink);
    checkAbility('x', Raise);
    expect(() => checkAbility('x', power(A.Exchange, 'No range'))).toThrow(FormatException);
    expect(isSpecial(Exchange) && isSpecial(Blink) && isSpecial(Raise)).toBe(true);
  });

  // ---------- Exchange ----------

  it('Exchange_TargetsFriendsInRange_NotEnemiesOrItself', () => {
    const s = ready(Exchange);
    const targets = specialTargets(s, s.figures.get(1)!, Exchange);
    expect(targets).toEqual([H(5, 6), H(6, 6), H(7, 6)].sort((a, b) => a.q - b.q || a.r - b.r));
    expect(contains(targets, H(1, 1))).toBe(false); // Orra is too far
  });

  it('Exchange_SwapsThePair_AndUsesUpTheAttack', () => {
    let s = ready(Exchange);
    let events: GameEvent[];
    [s, events] = doCmd(s, useSpecialAttack(P(0), 1, A.Exchange, H(6, 6)));
    expect(s.figures.get(1)!.hex).toEqual(H(6, 6));
    expect(s.figures.get(4)!.hex).toEqual(H(5, 4));
    const swaps = ofType(events, 'FiguresSwapped');
    expect(swaps).toHaveLength(1);
    expect([swaps[0]!.figureId, swaps[0]!.otherId]).toEqual([1, 4]);
    expect(s.current!.attacked.has(1)).toBe(true);
    expect(legalCommandsForTurn(s).some((c) => c.type === 'AttackFigure' && c.attackerId === 1)).toBe(false);
  });

  it('Exchange_OntoAShrine_ClaimsIt', () => {
    let s = withTile(ready(Exchange), H(5, 6), { shrine: 'Ember' });
    let events: GameEvent[];
    [s, events] = doCmd(s, useSpecialAttack(P(0), 1, A.Exchange, H(5, 6)));
    expect(ofType(events, 'ShrineClaimed').some((c) => c.figureId === 1)).toBe(true);
  });

  // ---------- Blink ----------

  it('Blink_TargetsEmptyHexesInRange_WithoutAFigureOrPiece', () => {
    const s = withTile(ready(Blink), H(3, 4), { feature: 'Tree' });
    const targets = specialTargets(s, s.figures.get(1)!, Blink);
    expect(contains(targets, H(8, 4))).toBe(true);
    expect(contains(targets, H(9, 4))).toBe(false); // 4 away
    expect(contains(targets, H(5, 6))).toBe(false); // a Sentinel stands there
    expect(contains(targets, H(3, 4))).toBe(false); // a tree
    expect(contains(targets, H(5, 4))).toBe(false); // where it stands
  });

  it('Blink_StepsThere_WithNoDisengageStrike', () => {
    let s = place(ready(Blink), 6, 6, 4); // Kesh beside Halveth
    let events: GameEvent[];
    [s, events] = doCmd(s, useSpecialAttack(P(0), 1, A.Blink, H(5, 1)));
    expect(s.figures.get(1)!.hex).toEqual(H(5, 1));
    expect(ofType(events, 'DisengageStruck')).toHaveLength(0);
    expect(ofType(events, 'FigureBlinked')).toHaveLength(1);
  });

  it('Blink_OntoLava_Burns', () => {
    let s = withTile(ready(Blink), H(7, 4), { terrain: 'Lava' });
    [s] = doCmd(s, useSpecialAttack(P(0), 1, A.Blink, H(7, 4)));
    expect(s.figures.get(1)!.wounds).toBe(LAVA_WOUNDS);
  });

  it('Blink_OntoACoffer_OpensIt', () => {
    let s = withTile(ready(Blink), H(7, 4), { coffer: true });
    s = { ...s, coffers: new Map(s.coffers).set(hexKey(H(7, 4)), 'Wind') };
    let events: GameEvent[];
    [s, events] = doCmd(s, useSpecialAttack(P(0), 1, A.Blink, H(7, 4)));
    expect(ofType(events, 'CofferOpened')).toHaveLength(1);
    expect(tileAt(s.board, H(7, 4))!.shrine).toBe('Wind');
  });

  // ---------- Raise ----------

  it('Raise_HasNoTarget_WhileNoFriendlySquadHasFallen', () => {
    const s = ready(Raise);
    expect(specialTargets(s, s.figures.get(1)!, Raise)).toHaveLength(0);
    expect(raiseFrom(s, s.figures.get(1)!)).toBeNull();
  });

  it('Raise_BringsBackAFallenSquadFigure_AtFullLife_BesideTheRaiser', () => {
    let s = without(ready(Raise), 4); // a Sentinel has fallen
    const targets = specialTargets(s, s.figures.get(1)!, Raise);
    for (const h of targets) expect(distance(h, H(5, 4))).toBe(1);
    expect(raiseFrom(s, s.figures.get(1)!)).toBe(U(0, 'gaol_sentinels'));
    let events: GameEvent[];
    [s, events] = doCmd(s, useSpecialAttack(P(0), 1, A.Raise, H(6, 4)));
    const raised = ofType(events, 'FigureRaised');
    expect(raised).toHaveLength(1);
    expect([raised[0]!.figureId, raised[0]!.unitId, raised[0]!.at]).toEqual([4, U(0, 'gaol_sentinels'), H(6, 4)]);
    expect(s.figures.get(4)).toEqual(figure(4, U(0, 'gaol_sentinels'), H(6, 4), 0));
  });

  it('Raise_NeverRaisesAHero_OrAnEnemy', () => {
    const s = without(ready(Raise), 2, 8); // Orra (a hero) and an enemy Skirmisher fall
    expect(raiseFrom(s, s.figures.get(1)!)).toBeNull();
  });

  it('Raise_TakesFromTheSquadWithTheMostFallen', () => {
    const cs = new Map(cards());
    cs.set('warden_halveth', addAbility(cs.get('warden_halveth')!, Raise));
    const as = new Map<string, Army>(armies());
    as.set('two', { id: 'two', name: 'Two squads', cardIds: ['warden_halveth', 'gaol_sentinels', 'linkward_guard'] });
    let s = createGame(flat(14, 10), cs, as, slots('two', 'unfettered'), 1n);
    const guards = s.units.get(U(0, 'linkward_guard'))!.figureIds;
    const sentinels = s.units.get(U(0, 'gaol_sentinels'))!.figureIds;
    s = without(s, guards[0]!, guards[2]!, sentinels[1]!);
    expect(raiseFrom(s, s.figures.get(1)!)).toBe(U(0, 'linkward_guard'));
  });

  it('Powers_AreRejectedAtAnUnlitTarget', () => {
    const s = ready(Blink);
    reject(s, useSpecialAttack(P(0), 1, A.Blink, H(12, 8)));
    reject(s, useSpecialAttack(P(0), 1, A.Blink, H(5, 6)));
  });
});
