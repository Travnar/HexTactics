// Ported from tests/Tactics.Rules.Tests/FacingCombatTests.cs
// Deferred to Task 10: FromBehind_DoesNotApplyToAreaAttacksOrOmenStrikes and SpecialAttacks_AimOnlyInFront (special attacks
// and powers; the OrraWith helper comes with them).
import { describe, expect, it } from 'vitest';
import { attackDice, attackModifiers, canAttack } from '../src/combat';
import { attackFigure, moveFigure } from '../src/commands';
import { BEHIND_BONUS_DICE } from '../src/constants';
import type { GameEvent } from '../src/events';
import { type GameState, figureDistanceToHex } from '../src/gameState';
import { DIRECTIONS, fromOffsetOddR, hex, hexAdd } from '../src/hex';
import { preview } from '../src/movement';
import { allOrders, doCmd, endUntilActive, reject, three } from './helpers/driver';
import { P, face, flat, only, place, twoPlayer } from './helpers/testGames';

// 1 Halveth (melee), 2 Orra (range 5), 3-5 Sentinels | 6 Kesh (melee), 7 Vell, 8-10 Skirmishers
const H = fromOffsetOddR;

/** Halveth acting at (5,4) facing east; everyone else far away. */
function active(): GameState {
  let s = twoPlayer(1n, flat(14, 10));
  [s] = allOrders(s, three('warden_halveth'), three('kesh_brokenchain'));
  [s] = endUntilActive(s, P(0));
  const spots: [number, number, number][] = [[1, 5, 4], [2, 1, 1], [3, 11, 0], [4, 12, 0], [5, 13, 0], [6, 12, 8], [7, 13, 9], [8, 11, 9], [9, 10, 9], [10, 9, 9]];
  for (const [id, c, r] of spots) s = place(s, id, c, r);
  return face(s, 1, 0);
}

const fig = (s: GameState, id: number) => s.figures.get(id)!;

describe('FacingCombatTests', () => {
  it('CantAttack_AnEnemyBehindIt', () => {
    let s = place(active(), 6, 6, 4);
    expect(canAttack(s, fig(s, 1), fig(s, 6))).toBe(true);
    s = face(s, 1, 3);
    expect(canAttack(s, fig(s, 1), fig(s, 6))).toBe(false);
    reject(s, attackFigure(P(0), 1, 6));
  });

  it('CanAttack_OnTheDividingLine', () => {
    let s = face(place(only(twoPlayer(1n, flat(14, 10)), 2, 6), 2, 5, 4), 2, 0);
    const orra = fig(s, 2).hex;
    s = place(s, 6, hexAdd(orra, hex(1, -2)));
    expect(canAttack(s, fig(s, 2), fig(s, 6))).toBe(true);
    s = place(s, 6, hexAdd(orra, hex(-1, -1)));
    expect(canAttack(s, fig(s, 2), fig(s, 6))).toBe(false);
  });

  it('RangedToo_OnlyInFront', () => {
    let s = place(face(place(only(twoPlayer(1n, flat(14, 10)), 2, 6), 2, 5, 4), 2, 0), 6, 8, 4);
    expect(canAttack(s, fig(s, 2), fig(s, 6))).toBe(true);
    s = place(s, 6, 2, 4);
    expect(canAttack(s, fig(s, 2), fig(s, 6))).toBe(false);
  });

  it('FromBehind_AddsOneAttackDie', () => {
    let s = face(place(active(), 6, 6, 4), 6, 0); // Kesh looks east, away from Halveth
    const mods = attackModifiers(s, fig(s, 1), fig(s, 6));
    const behinds = mods.filter((m) => m.kind === 'Behind');
    expect(behinds).toHaveLength(1);
    const behind = behinds[0]!;
    expect(behind.dice).toBe(BEHIND_BONUS_DICE);
    expect(BEHIND_BONUS_DICE).toBe(1);
    expect(mods.indexOf(behind)).toBe(1); // right after the base dice on level ground
    const fromBehind = attackDice(s, fig(s, 1), fig(s, 6));

    s = face(s, 6, 3); // Kesh turns to face Halveth
    expect(attackModifiers(s, fig(s, 1), fig(s, 6)).some((m) => m.kind === 'Behind')).toBe(false);
    expect(attackDice(s, fig(s, 1), fig(s, 6))).toBe(fromBehind - 1);
  });

  it('TheDefender_DoesNotTurn', () => {
    let s = face(place(active(), 6, 6, 4), 6, 0);
    [s] = doCmd(s, attackFigure(P(0), 1, 6));
    expect(fig(s, 1).facing).toBe(0);
    const kesh = s.figures.get(6);
    if (kesh !== undefined) expect(kesh.facing).toBe(0);
  });

  it('Disengage_OnlyFromEnemiesFacingTheMover', () => {
    // Kesh south-west of Halveth faces it; Vell east of it faces away. Halveth walks off north, beside neither.
    let s = active();
    const at = fig(s, 1).hex;
    s = face(place(face(place(s, 6, hexAdd(at, DIRECTIONS[4]!)), 6, 1), 7, hexAdd(at, DIRECTIONS[0]!)), 7, 0);
    const dest = H(5, 2);
    expect(figureDistanceToHex(fig(s, 6), dest) > 1 && figureDistanceToHex(fig(s, 7), dest) > 1).toBe(true);
    expect(preview(s, 1, dest, false)!.strikers).toEqual([6]);
    let events: GameEvent[];
    [s, events] = doCmd(s, moveFigure(P(0), 1, dest));
    const strikers = events.flatMap((e) => (e.type === 'DisengageStruck' ? [e.strikerId] : []));
    expect([...new Set(strikers)]).toEqual([6]);
  });
});
