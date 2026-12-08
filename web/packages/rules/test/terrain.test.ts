// Ported from tests/Tactics.Rules.Tests/TerrainTests.cs
import { describe, expect, it } from 'vitest';
import { dragDownDestination } from '../src/abilities';
import type { Board, PlayerId } from '../src/board';
import { loadBoard } from '../src/boardLoader';
import { canAttack, defenseDice, defenseModifiers, attackModifiers } from '../src/combat';
import { attackFigure, endActivation, moveFigure } from '../src/commands';
import { LAVA_WOUNDS } from '../src/constants';
import { blades } from '../src/dice';
import { diceModifier } from '../src/diceModifier';
import type { GameEvent } from '../src/events';
import type { GameState } from '../src/gameState';
import { distance, fromOffsetOddR, hexEq, hexFromKey, hexKey, neighbors, toOffsetOddR, type Hex } from '../src/hex';
import { hasLineOfSight } from '../src/lineOfSight';
import { canStep, fallDice, preview, reachable } from '../src/movement';
import { allOrders, doCmd, endUntilActive, reject, three } from './helpers/driver';
import { P, faceToward, only, place, twoPlayer } from './helpers/testGames';

// 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers
const H = fromOffsetOddR;
const W = 14, Rows = 10;
type At<T> = (c: number, r: number) => T;

/**
 * A 14x10 map built through loadBoard: flat ground at height 0, with the given per-hex terrain letters, feature letters and
 * heights. Zones are the full top and bottom rows.
 */
function map(terrain?: At<string>, features?: At<string>, heights?: At<number>): Board {
  const grid = (at: At<string>): string[] =>
    Array.from({ length: Rows }, (_, r) => Array.from({ length: W }, (_, c) => at(c, r)).join(''));
  const zone = (row: number): number[][] => Array.from({ length: W }, (_, c) => [c, row]);
  return loadBoard(JSON.stringify({
    name: 'Terrain test',
    heights: grid((c, r) => String(heights?.(c, r) ?? 0)),
    terrain: grid((c, r) => terrain?.(c, r) ?? 'G'),
    features: grid((c, r) => features?.(c, r) ?? '.'),
    startZones: [zone(0), zone(Rows - 1)],
  }));
}

const at = (letter: string, ...hexes: [number, number][]): At<string> =>
  (c, r) => (hexes.some(([hc, hr]) => hc === c && hr === r) ? letter : 'TBM'.includes(letter) ? '.' : 'G');

const game = (board: Board, seed = 1n): GameState => twoPlayer(seed, board);

function activeTurn(s: GameState, p: PlayerId, unit0: string, unit1: string): GameState {
  [s] = allOrders(s, three(unit0), three(unit1));
  [s] = endUntilActive(s, p);
  return s;
}

const fig = (s: GameState, id: number) => s.figures.get(id)!;
const keys = (m: ReadonlyMap<string, unknown>): Hex[] => [...m.keys()].map(hexFromKey);
const ofType = <T extends GameEvent['type']>(events: readonly GameEvent[], type: T): Extract<GameEvent, { type: T }>[] =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);
const sum = (mods: readonly { dice: number }[]): number => mods.reduce((a, m) => a + m.dice, 0);

/** Halveth alone (vs. a far-off Kesh), standing on a column of `startHeight` in flat ground. */
const onColumn = (startHeight: number, seed = 1n, unit = 'warden_halveth', figure = 1): GameState =>
  place(place(only(activeTurn(game(map(undefined, undefined, (c, r) => (c === 2 && r === 5 ? startHeight : 0)), seed), P(0), unit, 'kesh_brokenchain'),
    figure, 6), figure, 2, 5), 6, 13, 0);

describe('TerrainTests', () => {
  // ---------- features block movement ----------

  it.each(['T', 'B', 'M'])('Feature_BlocksMovementThrough(%s)', (feature) => {
    // a wall of the feature down column 4: nothing past it can be reached
    const board = map(undefined, (c) => (c === 4 ? feature : '.'));
    const s = place(place(only(game(board), 1, 6), 1, 2, 5), 6, 13, 0);
    const f = fig(s, 1);
    expect(canStep(s, f, H(3, 5), H(4, 5), false)).toBe(false);
    expect(canStep(s, f, H(3, 5), H(4, 5), true)).toBe(false);
    const reach = reachable(s, 1, false);
    expect(reach.size).toBeGreaterThan(0);
    for (const h of keys(reach)) expect(toOffsetOddR(h)[0], `${hexKey(h)} is past the wall`).toBeLessThan(4);
    for (const path of reach.values()) expect(path.some((h) => board.tiles.get(hexKey(h))!.feature !== 'None')).toBe(false);

    // Leap ignores climbing, not features: Kesh can't leap the wall either
    const leaper = place(place(only(game(board), 1, 6), 6, 2, 5), 1, 13, 0);
    const leapReach = reachable(leaper, 6, true);
    expect(leapReach.size).toBeGreaterThan(0);
    for (const h of keys(leapReach)) expect(toOffsetOddR(h)[0], `${hexKey(h)} is past the wall`).toBeLessThan(4);

    // without the wall, the same hexes past column 4 are in reach
    const open = place(place(only(game(map()), 1, 6), 1, 2, 5), 6, 13, 0);
    expect(reachable(open, 1, false).has(hexKey(H(5, 5)))).toBe(true);
  });

  it('Feature_HexNotReachable', () => {
    for (const feature of ['T', 'B', 'M']) {
      const board = map(undefined, at(feature, [4, 5]));
      const s = place(place(only(game(board), 1, 6), 1, 2, 5), 6, 13, 0);
      expect(reachable(s, 1, false).has(hexKey(H(4, 5)))).toBe(false);
      expect(reachable(s, 1, false).has(hexKey(H(5, 5)))).toBe(true); // around it is fine
      expect(preview(s, 1, H(4, 5), false)).toBeNull();
      // a leaper can't go there either
      const k = place(place(only(game(board), 1, 6), 6, 2, 5), 1, 13, 0);
      expect(reachable(k, 6, true).has(hexKey(H(4, 5)))).toBe(false);
    }
  });

  // ---------- line of sight ----------

  it('Feature_BlocksLineOfSight', () => {
    for (const feature of ['T', 'B', 'M']) {
      const s = place(place(only(game(map(undefined, at(feature, [4, 5]))), 1, 8), 8, 2, 5), 1, 6, 5);
      expect(hasLineOfSight(s, H(2, 5), H(6, 5))).toBe(false);
      expect(canAttack(s, fig(s, 8), fig(s, 1))).toBe(false);
    }
    const open = place(place(only(game(map()), 1, 8), 8, 2, 5), 1, 6, 5);
    expect(hasLineOfSight(open, H(2, 5), H(6, 5))).toBe(true);
    expect(canAttack(open, fig(open, 8), fig(open, 1))).toBe(true);
  });

  it('Height6Column_BlocksLineOfSight', () => {
    // both endpoints stand at height 5; a height-6 column between them blocks, a height-5 one doesn't
    const heights = (c: number, r: number, middle: number): number =>
      r === 5 && (c === 2 || c === 6) ? 5 : r === 5 && c === 4 ? middle : 0;
    const s = place(place(only(game(map(undefined, undefined, (c, r) => heights(c, r, 6))), 1, 8), 8, 2, 5), 1, 6, 5);
    expect(hasLineOfSight(s, H(2, 5), H(6, 5))).toBe(false);
    expect(canAttack(s, fig(s, 8), fig(s, 1))).toBe(false);
    const lower = place(place(only(game(map(undefined, undefined, (c, r) => heights(c, r, 5))), 1, 8), 8, 2, 5), 1, 6, 5);
    expect(hasLineOfSight(lower, H(2, 5), H(6, 5))).toBe(true);
  });

  // ---------- ice ----------

  it('Ice_DefenderLosesOneDie', () => {
    const s = place(place(only(game(map(at('I', [5, 5]))), 1, 6), 1, 5, 5), 6, 6, 5);
    const mods = defenseModifiers(s, fig(s, 6), fig(s, 1));
    expect(mods).toEqual([diceModifier('Base', 4), diceModifier('Terrain', -1)]);
    expect(defenseDice(s, fig(s, 6), fig(s, 1))).toBe(3);
    expect(defenseDice(s, fig(s, 6), fig(s, 1))).toBe(sum(mods));
  });

  it('Ice_DefenseNeverBelowZero', () => {
    // a 1-defense skirmisher on ice, attacked by Halveth, rolls no defense dice
    const s = place(place(place(only(game(map(at('I', [5, 5]))), 1, 8, 9), 8, 5, 5), 1, 6, 5), 9, 13, 9);
    expect(sum(defenseModifiers(s, fig(s, 1), fig(s, 8)))).toBe(0);
    expect(defenseDice(s, fig(s, 1), fig(s, 8))).toBe(0);

    // a 0-defense card on ice sums to -1 but still rolls 0
    const zero: GameState = { ...s, cards: new Map(s.cards).set('ashmark_skirmishers', { ...s.cards.get('ashmark_skirmishers')!, defense: 0 }) };
    expect(sum(defenseModifiers(zero, fig(zero, 1), fig(zero, 8)))).toBe(-1);
    expect(defenseDice(zero, fig(zero, 1), fig(zero, 8))).toBe(0);

    // the attack resolves through the rules with an empty defense roll
    let g = activeTurn(game(map(at('I', [5, 5]))), P(0), 'warden_halveth', 'kesh_brokenchain');
    g = faceToward(faceToward(place(place(place(only(g, 1, 8, 9), 8, 5, 5), 1, 6, 5), 9, 13, 9), 1, H(5, 5)), 8, H(6, 5));
    let events: GameEvent[];
    [g, events] = doCmd(g, attackFigure(P(0), 1, 8));
    const resolved = ofType(events, 'AttackResolved');
    expect(resolved).toHaveLength(1);
    expect(resolved[0]!.defenseFaces).toEqual([]);
  });

  it('Ice_AttackerOnIce_NoEffect', () => {
    const ice = place(place(only(game(map(at('I', [6, 5]))), 1, 6), 1, 5, 5), 6, 6, 5);
    const ground = place(place(only(game(map()), 1, 6), 1, 5, 5), 6, 6, 5);
    expect(attackModifiers(ice, fig(ice, 6), fig(ice, 1))).toEqual(attackModifiers(ground, fig(ground, 6), fig(ground, 1)));
    expect(defenseModifiers(ice, fig(ice, 6), fig(ice, 1))).toEqual(defenseModifiers(ground, fig(ground, 6), fig(ground, 1)));
    expect(defenseModifiers(ice, fig(ice, 6), fig(ice, 1)).some((m) => m.kind === 'Terrain')).toBe(false);
  });

  // ---------- falling ----------

  it.each([
    [3, 1],
    [4, 2],
    [5, 3],
    [6, 3], // capped
  ])('Fall_PastSafeDrop_RollsOneDiePerExtraLevel(%i, %i)', (height, dice) => {
    expect(fallDice(height, 0)).toBe(dice);
    let s = onColumn(height);
    let events: GameEvent[];
    [s, events] = doCmd(s, moveFigure(P(0), 1, H(3, 5), false));
    const falls = ofType(events, 'FigureFell');
    expect(falls).toHaveLength(1);
    const fell = falls[0]!;
    expect(fell.figureId).toBe(1);
    expect(fell.at).toEqual(H(3, 5));
    expect(fell.levels).toBe(height);
    expect(fell.faces).toHaveLength(dice);
    expect(fell.wounds).toBe(blades(fell.faces));
    expect(fig(s, 1).wounds).toBe(fell.wounds);
    expect(fig(s, 1).hex).toEqual(H(3, 5));
    expect(events[0]!.type).toBe('FigureMoved'); // the figure reaches the hex before it lands hard
  });

  it.each([1, 2])('Fall_WithinSafeDrop_NoRoll(%i)', (height) => {
    expect(fallDice(height, 0)).toBe(0);
    let s = onColumn(height);
    let events: GameEvent[];
    [s, events] = doCmd(s, moveFigure(P(0), 1, H(3, 5), false));
    expect(ofType(events, 'FigureFell')).toEqual([]);
    expect(fig(s, 1).wounds).toBe(0);
  });

  it('Fall_GoingUp_NeverFalls', () => expect(fallDice(0, 6)).toBe(0));

  it('Fall_KillsFigure_MoveStopsThere', () => {
    let sawKill = false, sawSurvive = false;
    for (let seed = 1n; seed < 200n && !(sawKill && sawSurvive); seed++) {
      // a 1-life sentinel jumps off a height-6 column and keeps going to (5,5)
      let s = onColumn(6, seed, 'gaol_sentinels', 3);
      let events: GameEvent[];
      [s, events] = doCmd(s, moveFigure(P(0), 3, H(5, 5), false));
      const falls = ofType(events, 'FigureFell');
      expect(falls).toHaveLength(1);
      if (falls[0]!.wounds > 0) {
        sawKill = true;
        expect(s.figures.has(3)).toBe(false);
        expect(ofType(events, 'FigureMoved')).toHaveLength(1);
        expect(events.some((e) => e.type === 'FigureDestroyed')).toBe(true);
      } else {
        sawSurvive = true;
        expect(fig(s, 3).hex).toEqual(H(5, 5));
        expect(ofType(events, 'FigureMoved')).toHaveLength(2); // before and after the landing
      }
    }
    expect(sawKill && sawSurvive, 'expected seeds with both a deadly and a safe landing').toBe(true);
  });

  it('Fall_Preview_CountsFallDice', () => {
    const s = onColumn(6);
    expect(preview(s, 1, H(3, 5), false)!.fallDice).toBe(3);
    expect(preview(onColumn(2), 1, H(3, 5), false)!.fallDice).toBe(0);
  });

  it('Fall_PathPrefersTheGentlerDescent', () => {
    // From a height-4 column, any destination two steps away can be reached through a height-2 ledge
    // (two safe drops) instead of a straight jump (2 fall dice); the move takes the ledge.
    const start = H(2, 5);
    const dest = neighbors(start).flatMap(neighbors).find((h) => distance(h, start) === 2
      && neighbors(h).filter((n) => distance(n, start) === 1).length === 2)!;
    const ledge = neighbors(dest).filter((n) => distance(n, start) === 1).sort((a, b) => a.q - b.q || a.r - b.r).at(-1)!;
    const board = map(undefined, undefined, (c, r) => (hexEq(H(c, r), start) ? 4 : hexEq(H(c, r), ledge) ? 2 : 0));
    const s = place(place(only(activeTurn(game(board), P(0), 'warden_halveth', 'kesh_brokenchain'), 1, 6), 1, start), 6, 13, 0);
    const p = preview(s, 1, dest, false)!;
    expect(p.path).toEqual([ledge, dest]);
    expect(p.fallDice).toBe(0);
  });

  // ---------- lava ----------

  it('Lava_EndMoveOnLava_OneWound', () => {
    let s = place(place(only(activeTurn(game(map(at('L', [4, 5]))), P(0), 'warden_halveth', 'kesh_brokenchain'), 1, 6), 1, 2, 5), 6, 13, 0);
    let events: GameEvent[];
    [s, events] = doCmd(s, moveFigure(P(0), 1, H(4, 5), false));
    expect(events.map((e) => e.type)).toEqual(['FigureMoved', 'FigureTurned', 'TerrainWounded', 'FigureWounded']);
    expect(events[2]).toEqual({ type: 'TerrainWounded', figureId: 1, terrain: 'Lava' });
    expect(events[3]).toEqual({ type: 'FigureWounded', figureId: 1, wounds: LAVA_WOUNDS, remainingLife: 5 - LAVA_WOUNDS });
    expect(fig(s, 1).wounds).toBe(1);
    expect(fig(s, 1).hex).toEqual(H(4, 5));
  });

  it('Lava_PassThrough_NoWound', () => {
    // a lava river down column 3: the move to (4,5) has to cross it
    const board = map((c) => (c === 3 ? 'L' : 'G'));
    let s = place(place(only(activeTurn(game(board), P(0), 'warden_halveth', 'kesh_brokenchain'), 1, 6), 1, 2, 5), 6, 13, 0);
    let events: GameEvent[];
    [s, events] = doCmd(s, moveFigure(P(0), 1, H(4, 5), false));
    const moved = ofType(events, 'FigureMoved');
    expect(moved).toHaveLength(1);
    expect(moved[0]!.path.some((h) => board.tiles.get(hexKey(h))!.terrain === 'Lava')).toBe(true);
    expect(ofType(events, 'TerrainWounded')).toEqual([]);
    expect(ofType(events, 'FigureWounded')).toEqual([]);
    expect(fig(s, 1).wounds).toBe(0);
  });

  it('Lava_KillsLastFigure_EndsGame', () => {
    let s = place(place(only(activeTurn(game(map(at('L', [4, 5]))), P(0), 'gaol_sentinels', 'kesh_brokenchain'), 3, 6), 3, 2, 5), 6, 13, 0);
    let events: GameEvent[];
    [s, events] = doCmd(s, moveFigure(P(0), 3, H(4, 5), false));
    expect(events).toEqual([
      { type: 'FigureMoved', figureId: 3, path: ofType(events, 'FigureMoved')[0]!.path },
      { type: 'FigureTurned', figureId: 3, facing: ofType(events, 'FigureTurned')[0]!.facing, tail: null },
      { type: 'TerrainWounded', figureId: 3, terrain: 'Lava' },
      { type: 'FigureWounded', figureId: 3, wounds: 1, remainingLife: 0 },
      { type: 'FigureDestroyed', figureId: 3 },
      { type: 'PlayerEliminated', player: P(0) },
      { type: 'GameEnded', winningTeam: 1, isDraw: false },
    ]);
    expect(s.phase).toBe('GameOver');
    expect(s.winningTeam).toBe(1);
    expect(s.figures.has(3)).toBe(false);
    reject(s, endActivation(P(0)));
  });

  it('Lava_MoverKilledByStrike_NoLavaEvent', () => {
    let sawKill = false, sawSurvive = false;
    for (let seed = 1n; seed < 200n && !(sawKill && sawSurvive); seed++) {
      // a 1-life sentinel next to Kesh steps away onto lava: Kesh's disengage strike resolves first
      let s = activeTurn(game(map(at('L', [3, 5])), seed), P(0), 'gaol_sentinels', 'kesh_brokenchain');
      s = faceToward(place(place(place(only(s, 3, 4, 6), 3, 5, 5), 6, 6, 5), 4, 0, 0), 6, H(5, 5));
      let events: GameEvent[];
      [s, events] = doCmd(s, moveFigure(P(0), 3, H(3, 5), false));
      const strikes = ofType(events, 'DisengageStruck');
      expect(strikes).toHaveLength(1);
      if (strikes[0]!.wounds > 0) {
        sawKill = true;
        expect(s.figures.has(3)).toBe(false);
        expect(ofType(events, 'TerrainWounded')).toEqual([]);
        expect(ofType(events, 'FigureDestroyed')).toHaveLength(1);
        expect(events.at(-1)!.type).toBe('FigureDestroyed');
      } else {
        sawSurvive = true;
        expect(events.at(-3)).toEqual({ type: 'TerrainWounded', figureId: 3, terrain: 'Lava' });
        expect(events.at(-2)).toEqual({ type: 'FigureWounded', figureId: 3, wounds: 1, remainingLife: 0 });
        expect(events.at(-1)).toEqual({ type: 'FigureDestroyed', figureId: 3 });
      }
    }
    expect(sawKill && sawSurvive, 'expected seeds with both a killing and a missed strike').toBe(true);
  });

  it('Pull_OntoLava_WoundsOnce', () => {
    let sawLethal = false, sawSurvive = false;
    for (let seed = 1n; seed < 400n && !(sawLethal && sawSurvive); seed++) {
      // Orra pulls Kesh from (6,5) to (5,5), which is lava
      let s = place(place(place(only(activeTurn(game(map(at('L', [5, 5])), seed), P(0), 'chainspeaker_orra', 'kesh_brokenchain'),
        2, 6, 7), 2, 2, 5), 6, 6, 5), 7, 13, 9);
      const lethal = seed % 2n === 0n;
      if (lethal) s = { ...s, figures: new Map(s.figures).set(6, { ...fig(s, 6), wounds: 4 }) }; // 2 life left
      let events: GameEvent[];
      [s, events] = doCmd(s, attackFigure(P(0), 2, 6));
      const resolved = ofType(events, 'AttackResolved');
      expect(resolved).toHaveLength(1);
      if (resolved[0]!.wounds !== 1) continue;

      const pulledAt = events.findIndex((e) => e.type === 'FigurePulled');
      const tail = pulledAt < 0 ? [] : events.slice(pulledAt);
      expect(tail[0]).toEqual({ type: 'FigurePulled', figureId: 6, from: H(6, 5), to: H(5, 5) });
      expect(tail[1]).toEqual({ type: 'TerrainWounded', figureId: 6, terrain: 'Lava' });
      expect(ofType(events, 'TerrainWounded')).toHaveLength(1);
      if (lethal) {
        sawLethal = true;
        expect(tail).toEqual([tail[0], tail[1], { type: 'FigureWounded', figureId: 6, wounds: 1, remainingLife: 0 }, { type: 'FigureDestroyed', figureId: 6 }]);
        expect(ofType(events, 'FigureDestroyed')).toHaveLength(1);
        expect(s.figures.has(6)).toBe(false);
        expect(s.phase).not.toBe('GameOver'); // Vell still stands
      } else {
        sawSurvive = true;
        expect(tail).toEqual([tail[0], tail[1], { type: 'FigureWounded', figureId: 6, wounds: 1, remainingLife: 4 }]);
        expect(fig(s, 6).wounds).toBe(2);
        expect(fig(s, 6).hex).toEqual(H(5, 5));
      }
    }
    expect(sawLethal && sawSurvive, 'expected 1-wound attacks for both cases').toBe(true);
  });

  it('DragDown_SkipsFeatureHexes', () => {
    // Orra at (3,1), Kesh at (6,5): (5,5) and (6,4) are both one step closer; (5,5) wins the tie on open ground.
    // The line of sight runs through (6,4), not (5,5), so a tree on (5,5) doesn't stop the attack.
    const open = place(place(place(only(game(map()), 2, 6, 7), 2, 3, 1), 6, 6, 5), 7, 13, 9);
    expect(dragDownDestination(open, fig(open, 2), fig(open, 6))).toEqual(H(5, 5));

    const board = map(undefined, at('T', [5, 5]));
    const s = place(place(place(only(game(board), 2, 6, 7), 2, 3, 1), 6, 6, 5), 7, 13, 9);
    expect(canAttack(s, fig(s, 2), fig(s, 6))).toBe(true);
    expect(dragDownDestination(s, fig(s, 2), fig(s, 6))).toEqual(H(6, 4)); // the next open hex

    // with the other closer hex occupied as well, there is nowhere to pull to
    const blocked = place(s, 7, 6, 4);
    expect(dragDownDestination(blocked, fig(blocked, 2), fig(blocked, 6))).toBeNull();

    // a real wounding attack pulls Kesh to (6,4), never into the tree
    for (let seed = 1n; seed < 200n; seed++) {
      let g = place(place(place(only(activeTurn(game(board, seed), P(0), 'chainspeaker_orra', 'kesh_brokenchain'), 2, 6, 7), 2, 3, 1), 6, 6, 5), 7, 13, 9);
      let events: GameEvent[];
      [g, events] = doCmd(g, attackFigure(P(0), 2, 6));
      const resolved = ofType(events, 'AttackResolved');
      expect(resolved).toHaveLength(1);
      if (resolved[0]!.wounds === 0) continue;
      const pulls = ofType(events, 'FigurePulled');
      expect(pulls).toHaveLength(1);
      expect(pulls[0]).toEqual({ type: 'FigurePulled', figureId: 6, from: H(6, 5), to: H(6, 4) });
      expect(fig(g, 6).hex).toEqual(H(6, 4));
      for (const f of g.figures.values()) expect(board.tiles.get(hexKey(f.hex))!.feature).toBe('None');
      return;
    }
    expect.fail('no wounding attack found');
  });

  // ---------- move preview ----------

  it('Preview_EndsOnLava_Flag', () => {
    const s = place(place(only(game(map((c, r) => (r === 5 && (c === 4 || c === 3) ? 'L' : 'G'))), 1, 6), 1, 2, 5), 6, 13, 0);
    expect(preview(s, 1, H(4, 5), false)!.endsOnLava).toBe(true);
    expect(preview(s, 1, H(5, 5), false)!.endsOnLava).toBe(false);

    // with Leap too
    const k = place(place(only(game(map(at('L', [4, 5]))), 1, 6), 6, 2, 5), 1, 13, 0);
    expect(preview(k, 6, H(4, 5), true)!.endsOnLava).toBe(true);
    expect(preview(k, 6, H(5, 5), true)!.endsOnLava).toBe(false);
  });
});
