// Ported from tests/Tactics.Rules.Tests/ShrineTests.cs
import { describe, expect, it } from 'vitest';
import type { Board, PlayerId } from '../src/board';
import { loadBoard } from '../src/boardLoader';
import { boardToJson } from '../src/boardWriter';
import { attackDice, attackModifiers, defenseModifiers } from '../src/combat';
import { moveFigure } from '../src/commands';
import { SHRINE_BONUS } from '../src/constants';
import { FormatException } from '../src/errors';
import type { GameEvent } from '../src/events';
import { createGame } from '../src/gameSetup';
import { type GameState, type PlayerSlot, cardOf, livingFigures } from '../src/gameState';
import { distance, fromOffsetOddR, hexFromKey, hexKey } from '../src/hex';
import { mapProblems } from '../src/mapValidator';
import { movePoints, reachable } from '../src/movement';
import { shrineHolder, shrinesHeld } from '../src/shrines';
import { allOrders, doCmd, endUntilActive, three } from './helpers/driver';
import { P, armies, cards, faceToward, flat, only, place, twoPlayer } from './helpers/testGames';

// 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers
const H = fromOffsetOddR;

const W = 14, Rows = 10;
type At = (c: number, r: number) => string;

/** A flat 14x10 map through loadBoard, with shrine letters and terrain letters per hex. */
function map(shrines: At, terrain?: At, features?: At): Board {
  const grid = (at: At): string[] => Array.from({ length: Rows }, (_, r) => Array.from({ length: W }, (_, c) => at(c, r)).join(''));
  const zone = (row: number): number[][] => Array.from({ length: W }, (_, c) => [c, row]);
  return loadBoard(JSON.stringify({
    name: 'Shrine test',
    heights: grid(() => '0'),
    terrain: grid((c, r) => terrain?.(c, r) ?? 'G'),
    features: grid((c, r) => features?.(c, r) ?? '.'),
    shrines: grid(shrines),
    startZones: [zone(0), zone(Rows - 1)],
  }));
}

const one = (letter: string, col: number, row: number): At => (c, r) => (c === col && r === row ? letter : '.');

function activeTurn(board: Board, p: PlayerId, unit0: string, unit1: string, seed = 1n): GameState {
  let s = twoPlayer(seed, board);
  [s] = allOrders(s, three(unit0), three(unit1));
  [s] = endUntilActive(s, p);
  return s;
}

const fig = (s: GameState, id: number) => s.figures.get(id)!;
const byQR = (b: Board) => [...b.tiles.values()].sort((x, y) => x.hex.q - y.hex.q || x.hex.r - y.hex.r);

describe('ShrineTests', () => {
  // ---------- map data ----------

  it('Loader_ReadsShrines', () => {
    const board = map((c, r) => (c === 3 && r === 4 ? 'E' : c === 5 && r === 5 ? 'I' : c === 7 && r === 6 ? 'W' : '.'));
    expect(board.tiles.get(hexKey(H(3, 4)))!.shrine).toBe('Ember');
    expect(board.tiles.get(hexKey(H(5, 5)))!.shrine).toBe('Iron');
    expect(board.tiles.get(hexKey(H(7, 6)))!.shrine).toBe('Wind');
    expect([...board.tiles.values()].filter((t) => t.shrine !== 'None')).toHaveLength(3);
  });

  it('Loader_BadShrineLetter_Throws', () => {
    let e: unknown = null;
    try {
      map(one('X', 2, 2));
    } catch (x) {
      e = x;
    }
    expect(e).toBeInstanceOf(FormatException);
    expect((e as Error).message.toLowerCase()).toContain('shrine');
  });

  it('Writer_RoundTripsShrines', () => {
    const board = map((c, r) => (c === 3 && r === 4 ? 'E' : c === 7 && r === 6 ? 'W' : '.'));
    const again = loadBoard(boardToJson(board));
    expect(byQR(again)).toEqual(byQR(board));
  });

  it('Writer_NoShrines_NoShrineKey', () => {
    const board = map(() => '.');
    expect(boardToJson(board)).not.toContain('shrines');
  });

  it.each([
    ['W', '.'],
    ['L', '.'],
    ['G', 'T'],
  ])('Validator_ShrineMustStandOnOpenGround(%s, %s)', (terrain, feature) => {
    const board = map(one('E', 5, 5), (c, r) => (c === 5 && r === 5 ? terrain : 'G'), (c, r) => (c === 5 && r === 5 ? feature : '.'));
    expect(mapProblems(board).some((p) => p.toLowerCase().includes('shrine'))).toBe(true);
  });

  it('Validator_ShrineOnGround_NoProblem', () => {
    expect(mapProblems(map(one('E', 5, 5)))).toHaveLength(0);
  });

  // ---------- holding ----------

  it('Holder_IsTheTeamStandingOnIt', () => {
    const s = place(place(only(twoPlayer(1n, map(one('E', 5, 5))), 1, 6), 1, 5, 5), 6, 9, 9);
    expect(shrineHolder(s, H(5, 5))).toBe(0);
    expect(shrinesHeld(s, P(0), 'Ember')).toBe(1);
    expect(shrinesHeld(s, P(1), 'Ember')).toBe(0);
    expect(shrinesHeld(s, P(0), 'Iron')).toBe(0);
    const empty = place(s, 1, 4, 4);
    expect(shrineHolder(empty, H(5, 5))).toBeNull();
    expect(shrinesHeld(empty, P(0), 'Ember')).toBe(0);
  });

  it('Held_CountsEveryShrineOfTheKind', () => {
    const s = place(place(place(only(twoPlayer(1n, map((c, r) => (r === 5 && (c === 5 || c === 7) ? 'E' : '.'))), 3, 4, 6), 3, 5, 5), 4, 7, 5), 6, 9, 9);
    expect(shrinesHeld(s, P(0), 'Ember')).toBe(2);
  });

  it('Held_TeammateHoldsForTheWholeTeam', () => {
    // three players, seats 0 and 2 on one team; seat 2's figure holds the shrine
    let board = flat(W, Rows, 3);
    const tiles = new Map(board.tiles);
    tiles.set(hexKey(H(5, 5)), { ...tiles.get(hexKey(H(5, 5)))!, shrine: 'Iron' });
    board = { name: 'Team test', tiles, startZones: board.startZones };
    const slots: PlayerSlot[] = [
      { id: P(0), team: 0, armyId: 'ironbound', startZone: 0 },
      { id: P(1), team: 1, armyId: 'unfettered', startZone: 1 },
      { id: P(2), team: 0, armyId: 'ironbound', startZone: 2 },
    ];
    let s = createGame(board, cards(), armies(), slots, 1n);
    const seat2 = livingFigures(s, P(2))[0]!;
    s = place(s, seat2.id, H(5, 5));
    expect(shrinesHeld(s, P(0), 'Iron')).toBe(1);
    expect(shrinesHeld(s, P(2), 'Iron')).toBe(1);
    expect(shrinesHeld(s, P(1), 'Iron')).toBe(0);
  });

  // ---------- effects ----------

  it('Ember_AddsAnAttackDieForTheHoldingTeam', () => {
    // Sentinel 3 holds the Ember shrine; Halveth attacks Kesh far from it and still gets the die
    let s = place(place(place(only(twoPlayer(1n, map(one('E', 2, 2))), 1, 3, 6), 3, 2, 2), 1, 8, 5), 6, 9, 5);
    s = faceToward(faceToward(s, 1, H(9, 5)), 6, H(8, 5));
    const mods = attackModifiers(s, fig(s, 1), fig(s, 6));
    const shrines = mods.filter((m) => m.kind === 'Shrine');
    expect(shrines).toHaveLength(1);
    expect(shrines[0]!.dice).toBe(SHRINE_BONUS);
    expect(shrines[0]!.shrine).toBe('Ember');
    expect(attackDice(s, fig(s, 1), fig(s, 6))).toBe(cardOf(s, fig(s, 1)).attack + SHRINE_BONUS);
    // Kesh's attack back gets nothing from a shrine his side doesn't hold
    expect(attackModifiers(s, fig(s, 6), fig(s, 1)).some((m) => m.kind === 'Shrine')).toBe(false);
    // and Ember doesn't touch defense
    expect(defenseModifiers(s, fig(s, 6), fig(s, 1)).some((m) => m.kind === 'Shrine')).toBe(false);
  });

  it('Iron_AddsADefenseDieForTheHoldingTeam', () => {
    const s = place(place(place(only(twoPlayer(1n, map(one('I', 2, 2))), 1, 3, 6), 3, 2, 2), 1, 8, 5), 6, 9, 5);
    const shrines = defenseModifiers(s, fig(s, 6), fig(s, 1)).filter((m) => m.kind === 'Shrine');
    expect(shrines).toHaveLength(1);
    expect(shrines[0]!.shrine).toBe('Iron');
    expect(attackModifiers(s, fig(s, 1), fig(s, 6)).some((m) => m.kind === 'Shrine')).toBe(false);
  });

  it('Wind_AddsMovePointsForTheHoldingTeam', () => {
    const plain = place(place(place(only(twoPlayer(1n, map(() => '.')), 1, 3, 6), 3, 2, 2), 1, 6, 5), 6, 13, 9);
    const wind = place(place(place(only(twoPlayer(1n, map(one('W', 2, 2))), 1, 3, 6), 3, 2, 2), 1, 6, 5), 6, 13, 9);
    const move = cardOf(plain, fig(plain, 1)).move;
    expect(movePoints(plain, fig(plain, 1))).toBe(move);
    expect(movePoints(wind, fig(wind, 1))).toBe(move + SHRINE_BONUS);
    const farthest = (g: GameState): number =>
      Math.max(...[...reachable(g, 1, false).keys()].map((k) => distance(hexFromKey(k), fig(g, 1).hex)));
    expect(farthest(plain)).toBe(move);
    expect(farthest(wind)).toBe(move + SHRINE_BONUS);
  });

  it('EndingAMoveOnAShrine_ClaimsIt', () => {
    let s = place(place(only(activeTurn(map(one('E', 4, 5)), P(0), 'warden_halveth', 'kesh_brokenchain'), 1, 6), 1, 2, 5), 6, 13, 0);
    let events: GameEvent[];
    [s, events] = doCmd(s, moveFigure(P(0), 1, H(4, 5), false));
    expect(events[events.length - 1]).toEqual({ type: 'ShrineClaimed', figureId: 1, at: H(4, 5), shrine: 'Ember' });
    expect(shrinesHeld(s, P(0), 'Ember')).toBe(1);
  });

  it('PassingOverAShrine_DoesNotClaimIt', () => {
    let s = place(place(only(activeTurn(map((c) => (c === 3 ? 'E' : '.')), P(0), 'warden_halveth', 'kesh_brokenchain'), 1, 6), 1, 2, 5), 6, 13, 0);
    let events: GameEvent[];
    [s, events] = doCmd(s, moveFigure(P(0), 1, H(4, 5), false));
    expect(events.filter((e) => e.type === 'ShrineClaimed')).toHaveLength(0);
    expect(shrinesHeld(s, P(0), 'Ember')).toBe(0);
  });
});
