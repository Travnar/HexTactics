// Ported from tests/Tactics.Rules.Tests/CofferTests.cs
// Sealed coffers: hidden hexes dealt a face at setup, broken open by the first figure to arrive.
import { describe, expect, it } from 'vitest';
import type { Board, CofferFace } from '../src/board';
import { loadBoard } from '../src/boardLoader';
import { boardToJson } from '../src/boardWriter';
import { moveFigure } from '../src/commands';
import { COFFER_SALVE, COFFER_SNARE } from '../src/constants';
import type { GameEvent } from '../src/events';
import type { GameState } from '../src/gameState';
import { fromOffsetOddR, hexKey } from '../src/hex';
import { mapProblems } from '../src/mapValidator';
import { viewFor } from '../src/playerView';
import { shrinesHeld } from '../src/shrines';
import { allOrders, doCmd, endUntilActive, three } from './helpers/driver';
import { P, cards, only, place, twoPlayer } from './helpers/testGames';

// 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers
const H = fromOffsetOddR;

const W = 14, Rows = 10;
type At = (c: number, r: number) => string;

function map(shrines: At, terrain?: At): Board {
  const grid = (at: At): string[] => Array.from({ length: Rows }, (_, r) => Array.from({ length: W }, (_, c) => at(c, r)).join(''));
  const zone = (row: number): number[][] => Array.from({ length: W }, (_, c) => [c, row]);
  return loadBoard(JSON.stringify({
    name: 'Coffer test',
    heights: grid(() => '0'),
    terrain: grid((c, r) => terrain?.(c, r) ?? 'G'),
    shrines: grid(shrines),
    startZones: [zone(0), zone(Rows - 1)],
  }));
}

const oneCoffer = (): Board => map((c, r) => (c === 5 && r === 4 ? 'C' : '.'));

/** Halveth acting, standing beside the coffer at (5,4), whose face is set to `face`. */
function ready(face: CofferFace, wounds = 0): GameState {
  let s = twoPlayer(1n, oneCoffer());
  [s] = allOrders(s, three('warden_halveth'), three('kesh_brokenchain'));
  [s] = endUntilActive(s, P(0));
  s = place(place(s, 1, 4, 4), 6, 10, 8);
  return {
    ...s,
    coffers: new Map(s.coffers).set(hexKey(H(5, 4)), face),
    figures: new Map(s.figures).set(1, { ...s.figures.get(1)!, wounds }),
  };
}

const ofType = <T extends GameEvent['type']>(events: readonly GameEvent[], type: T): Extract<GameEvent, { type: T }>[] =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);

const tileOf = (s: GameState, c: number, r: number) => s.board.tiles.get(hexKey(H(c, r)))!;

describe('CofferTests', () => {
  // ---------- map data ----------

  it('Loader_ReadsCoffers_AndWriterKeepsThem', () => {
    const board = oneCoffer();
    expect(board.tiles.get(hexKey(H(5, 4)))!.coffer).toBe(true);
    expect([...board.tiles.values()].filter((t) => t.coffer)).toHaveLength(1);
    const again = loadBoard(boardToJson(board));
    expect(again.tiles.get(hexKey(H(5, 4)))!.coffer).toBe(true);
  });

  it('Validator_WantsCoffersOnOpenGround_OutsideStartZones', () => {
    expect(mapProblems(oneCoffer())).toHaveLength(0);
    const onWater = map((c, r) => (c === 5 && r === 4 ? 'C' : '.'), (c, r) => (c === 5 && r === 4 ? 'W' : 'G'));
    expect(mapProblems(onWater).some((p) => p.toLowerCase().includes('coffer'))).toBe(true);
    const inZone = map((c, r) => (c === 5 && r === 0 ? 'C' : '.'));
    expect(mapProblems(inZone).some((p) => p.toLowerCase().includes('coffer'))).toBe(true);
  });

  // ---------- dealing ----------

  it('Setup_DealsEveryCofferAFace_FromTheSeed', () => {
    const board = map((_, r) => (r === 3 || r === 5 || r === 6 ? 'C' : '.'));
    const a = twoPlayer(7n, board);
    const b = twoPlayer(7n, board);
    expect(a.coffers.size).toBe([...board.tiles.values()].filter((t) => t.coffer).length);
    expect([...a.coffers.values()]).not.toContain('Unknown');
    const sorted = (s: GameState) => [...s.coffers].sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0));
    expect(sorted(a)).toEqual(sorted(b));
    // Every face turns up across a board this size.
    const allFaces: CofferFace[] = ['Unknown', 'Ember', 'Iron', 'Wind', 'Salve', 'Snare'];
    expect(new Set(a.coffers.values()).size).toBe(allFaces.length - 1);
  });

  it('Setup_DealingLeavesTheGameDiceAlone', () => {
    const plain = twoPlayer(3n, map(() => '.'));
    const withCoffers = twoPlayer(3n, map((_, r) => (r === 4 ? 'C' : '.')));
    expect(plain.rng).toEqual(withCoffers.rng);
  });

  it('View_HidesEveryFace', () => {
    const s = twoPlayer(1n, oneCoffer());
    const v = viewFor(s, P(0));
    expect(v.coffers.get(hexKey(H(5, 4)))).toBe('Unknown');
  });

  // ---------- opening ----------

  it('Arriving_OpensIt_AndAShrineFaceBecomesAShrineYouHold', () => {
    let s = ready('Iron');
    let events: GameEvent[];
    [s, events] = doCmd(s, moveFigure(P(0), 1, H(5, 4)));
    const opened = ofType(events, 'CofferOpened');
    expect(opened).toHaveLength(1);
    expect([opened[0]!.figureId, opened[0]!.at, opened[0]!.face]).toEqual([1, H(5, 4), 'Iron']);
    expect(s.coffers.has(hexKey(H(5, 4)))).toBe(false);
    expect(tileOf(s, 5, 4).coffer).toBe(false);
    expect(tileOf(s, 5, 4).shrine).toBe('Iron');
    expect(ofType(events, 'ShrineClaimed')).toHaveLength(1);
    expect(shrinesHeld(s, P(0), 'Iron')).toBe(1);
  });

  it('Salve_HealsUpToItsWounds_Once', () => {
    let s = ready('Salve', 3);
    let events: GameEvent[];
    [s, events] = doCmd(s, moveFigure(P(0), 1, H(5, 4)));
    const healed = ofType(events, 'FigureHealed');
    expect(healed).toHaveLength(1);
    expect(healed[0]!.healed).toBe(COFFER_SALVE);
    expect(s.figures.get(1)!.wounds).toBe(3 - COFFER_SALVE);
    expect(tileOf(s, 5, 4).shrine).toBe('None');
  });

  it('Salve_OnAnUnhurtFigure_IsSpentForNothing', () => {
    let s = ready('Salve');
    let events: GameEvent[];
    [s, events] = doCmd(s, moveFigure(P(0), 1, H(5, 4)));
    expect(ofType(events, 'CofferOpened')).toHaveLength(1);
    expect(ofType(events, 'FigureHealed')).toHaveLength(0);
    expect(s.coffers.has(hexKey(H(5, 4)))).toBe(false);
  });

  it('Snare_WoundsWithNoDefense', () => {
    let s = ready('Snare');
    let events: GameEvent[];
    [s, events] = doCmd(s, moveFigure(P(0), 1, H(5, 4)));
    expect(ofType(events, 'CofferOpened')).toHaveLength(1);
    expect(s.figures.get(1)!.wounds).toBe(COFFER_SNARE);
  });

  it('Snare_CanDestroyAndEndTheGame', () => {
    let s = ready('Snare', cards().get('warden_halveth')!.life - 1);
    s = only(s, 1, 6);
    // Kesh is the only enemy left; make Halveth the last of seat 0 too, so a fatal snare ends it.
    [s] = doCmd(s, moveFigure(P(0), 1, H(5, 4)));
    expect(s.figures.has(1)).toBe(false);
    expect(s.phase).toBe('GameOver');
  });

  it('PassingOver_DoesNotOpenIt', () => {
    let s = ready('Ember');
    let events: GameEvent[];
    [s, events] = doCmd(s, moveFigure(P(0), 1, H(6, 4)));
    expect(ofType(events, 'CofferOpened')).toHaveLength(0);
    expect(s.coffers.has(hexKey(H(5, 4)))).toBe(true);
  });

  it('AnOpenedCoffer_IsGoneForTheNextFigure', () => {
    let s = ready('Salve');
    [s] = doCmd(s, moveFigure(P(0), 1, H(5, 4)));
    expect(s.coffers.size).toBe(0);
    expect(viewFor(s, P(1)).coffers.size).toBe(0);
  });
});
