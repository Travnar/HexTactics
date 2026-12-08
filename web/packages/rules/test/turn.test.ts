// Ported from tests/Tactics.Rules.Tests/TurnTests.cs (LargeFigureTests.Ready is helpers/largeFigure.ts).
import { describe, expect, it } from 'vitest';
import { checkAbility } from '../src/abilityRegistry';
import { attackModifiers, canAttack } from '../src/combat';
import { attackFigure, moveFigure, turnFigure, type TurnFigure } from '../src/commands';
import type { GameEvent } from '../src/events';
import { isBehind } from '../src/facings';
import { apply } from '../src/gameRules';
import { createGame } from '../src/gameSetup';
import type { GameState } from '../src/gameState';
import { fromOffsetOddR, hexEq } from '../src/hex';
import { legalCommandsForTurn } from '../src/legalCommands';
import { preview, tailFor } from '../src/movement';
import { ABILITY_IDS, settingsOf, withAbility } from '../src/unitCard';
import { allOrders, doCmd, endUntilActive, reject, three } from './helpers/driver';
import { largeReady } from './helpers/largeFigure';
import { P, armies, cards, face, faceToward, flat, place, slots } from './helpers/testGames';

// 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers
const H = fromOffsetOddR;

/** Halveth acting at (5,4) facing east; everyone else far away. Kesh gets `keshAbility` if given. */
function active(keshAbility: string | null = null): GameState {
  const cs = new Map(cards());
  if (keshAbility !== null) cs.set('kesh_brokenchain', withAbility(cs.get('kesh_brokenchain')!, keshAbility));
  let s = createGame(flat(14, 10), cs, armies(), slots('ironbound', 'unfettered'), 1n);
  [s] = allOrders(s, three('warden_halveth'), three('kesh_brokenchain'));
  [s] = endUntilActive(s, P(0));
  const spots: [number, number, number][] = [[1, 5, 4], [2, 1, 1], [3, 11, 0], [4, 12, 0], [5, 13, 0], [6, 12, 8], [7, 13, 9], [8, 11, 9], [9, 10, 9], [10, 9, 9]];
  for (const [id, c, r] of spots) s = place(s, id, c, r);
  return face(s, 1, 0);
}

const fig = (s: GameState, id: number) => s.figures.get(id)!;

describe('TurnTests', () => {
  it('Turn_SetsTheFacing_AndUsesUpTheMove', () => {
    let s = active();
    let events: GameEvent[];
    [s, events] = doCmd(s, turnFigure(P(0), 1, 3));
    expect(fig(s, 1).facing).toBe(3);
    expect(events).toEqual([{ type: 'FigureTurned', figureId: 1, facing: 3, tail: null }]);
    reject(s, moveFigure(P(0), 1, H(7, 4)));
    reject(s, turnFigure(P(0), 1, 4));
  });

  it('Turn_ThenAttack_IsAllowed', () => {
    let s = place(active(), 6, 4, 4); // Kesh right behind Halveth
    reject(s, attackFigure(P(0), 1, 6));
    [s] = doCmd(s, turnFigure(P(0), 1, 3));
    [s] = doCmd(s, attackFigure(P(0), 1, 6));
  });

  it('Turn_AfterTheUnitAttacked_IsRejected', () => {
    let s = place(active(), 6, 6, 4);
    [s] = doCmd(s, attackFigure(P(0), 1, 6));
    reject(s, turnFigure(P(0), 1, 3));
  });

  it('Turn_ToTheSameFacing_IsRejected', () => {
    reject(active(), turnFigure(P(0), 1, 0));
    reject(active(), turnFigure(P(0), 1, 6));
    reject(active(), turnFigure(P(0), 1, -1));
  });

  it('Turn_OfAFigureThatMoved_IsRejected', () => {
    let s = active();
    [s] = doCmd(s, moveFigure(P(0), 1, H(7, 4)));
    reject(s, turnFigure(P(0), 1, 3));
  });

  it('Turn_OfAFigureOutsideTheActingUnit_IsRejected', () => {
    const s = active();
    reject(s, turnFigure(P(0), 2, 3));
    reject(s, turnFigure(P(1), 6, 3));
  });

  it('Legal_ListsEachTurn_UntilTheFigureMoves', () => {
    let s = active();
    const turns = legalCommandsForTurn(s).filter((c): c is TurnFigure => c.type === 'TurnFigure');
    expect(turns.map((t) => t.facing)).toEqual([1, 2, 3, 4, 5]);
    for (const t of turns) expect(apply(s, t).ok).toBe(true);
    [s] = doCmd(s, turnFigure(P(0), 1, 2));
    expect(legalCommandsForTurn(s).filter((c) => c.type === 'TurnFigure')).toEqual([]);
  });

  it('LargeTurn_PivotsRoundItsHead_AndNeedsALevelFreeTail', () => {
    let s = largeReady();
    let events: GameEvent[];
    [s, events] = doCmd(s, turnFigure(P(0), 1, 1));
    expect([fig(s, 1).hex, fig(s, 1).facing, fig(s, 1).tail]).toEqual([H(5, 4), 1, tailFor(H(5, 4), 1)]);
    expect(events).toContainEqual({ type: 'FigureTurned', figureId: 1, facing: 1, tail: tailFor(H(5, 4), 1) });

    s = place(largeReady(), 2, tailFor(H(5, 4), 2));
    reject(s, turnFigure(P(0), 1, 2));

    const risen = tailFor(H(5, 4), 3);
    s = largeReady((c, r) => (hexEq(H(c, r), risen) ? 1 : 0));
    reject(s, turnFigure(P(0), 1, 3));
  });

  it('LargeTurn_DrawsDisengage_FromEnemiesOnlyTheOldTailStoodBeside', () => {
    // Head (5,4), tail (4,4); Kesh at (3,4) beside the tail only, looking at it. Turning to 1 swings the tail to (4,5).
    let s = faceToward(place(largeReady(), 6, 3, 4), 6, H(4, 4));
    expect(tailFor(H(5, 4), 1)).toEqual(H(4, 5));
    let events: GameEvent[];
    [s, events] = doCmd(s, turnFigure(P(0), 1, 1));
    expect(events.some((e) => e.type === 'DisengageStruck' && e.strikerId === 6)).toBe(true);
  });

  // ---------- Watchful ----------

  it('Watchful_IsNeverAttackedFromBehind_AndStrikesAllRound', () => {
    // Kesh, watchful, stands east of Halveth looking further east, its back to Halveth.
    const s = face(place(active(ABILITY_IDS.Watchful), 6, 6, 4), 6, 0);
    expect(isBehind(s, fig(s, 1), fig(s, 6))).toBe(false);
    expect(attackModifiers(s, fig(s, 1), fig(s, 6)).some((m) => m.kind === 'Behind')).toBe(false);
    expect(preview(s, 1, H(2, 4), false)!.strikers).toEqual([6]);

    // Without Watchful the same Kesh is struck from behind and never strikes.
    const plain = face(place(active(), 6, 6, 4), 6, 0);
    expect(isBehind(plain, fig(plain, 1), fig(plain, 6))).toBe(true);
    expect(preview(plain, 1, H(2, 4), false)!.strikers).toEqual([]);
  });

  it('Watchful_AttacksBehindItself', () => {
    const s = face(place(active(ABILITY_IDS.Watchful), 6, 6, 4), 6, 0);
    expect(canAttack(s, fig(s, 6), fig(s, 1))).toBe(true);
    expect(canAttack(face(place(active(), 6, 6, 4), 6, 0), fig(s, 6), fig(s, 1))).toBe(false);
  });

  it('Watchful_NeedsNoSettings', () => {
    checkAbility('x', { id: ABILITY_IDS.Watchful, name: 'Eyes', text: '', settings: settingsOf() });
  });
});
