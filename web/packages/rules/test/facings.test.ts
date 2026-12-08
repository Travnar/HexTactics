// Ported from tests/Tactics.Rules.Tests/FacingTests.cs (the pure helpers were ported in Task 3; the state-based ones here).
import { describe, expect, it } from 'vitest';
import { clockwise, counterClockwise, directionOf, inFront, isBehind, opposite, sees, seesHex, toward } from '../src/facings';
import { figure, type GameState } from '../src/gameState';
import { DIRECTIONS, hex, hexAdd, hexSub } from '../src/hex';
import { flat, only, place, twoPlayer } from './helpers/testGames';

const O = hex(0, 0);
const D = (i: number) => DIRECTIONS[i]!;

describe('FacingTests', () => {
  it('InFront_TheFacedNeighborAndTheTwoBesideIt', () => {
    expect(inFront(O, 0, D(0))).toBe(true);
    expect(inFront(O, 0, D(1))).toBe(true);
    expect(inFront(O, 0, D(5))).toBe(true);
    expect(inFront(O, 0, D(2))).toBe(false);
    expect(inFront(O, 0, D(3))).toBe(false);
    expect(inFront(O, 0, D(4))).toBe(false);
  });

  it('InFront_AHexExactlyOnTheDividingLine_CountsAsInFront', () => {
    expect(inFront(O, 0, hex(1, -2))).toBe(true);
    expect(inFront(O, 0, hex(-1, 2))).toBe(true);
    expect(inFront(O, 0, hex(-1, -1))).toBe(false);
  });

  it('InFront_HoldsForEveryFacing', () => {
    const eye = hex(3, -2);
    for (let f = 0; f < 6; f++) {
      expect(inFront(eye, f, hexAdd(eye, D(f)))).toBe(true);
      expect(inFront(eye, f, hexAdd(eye, D(opposite(f))))).toBe(false);
      expect(inFront(eye, f, hexAdd(eye, D(clockwise(f))))).toBe(true);
      expect(inFront(eye, f, hexAdd(eye, D(counterClockwise(f))))).toBe(true);
    }
  });

  it('Toward_PicksTheNearestDirection', () => {
    expect(toward(O, hex(5, -1))).toBe(0);
    expect(toward(O, hex(0, 4))).toBe(5);
    expect(toward(O, hex(-3, 0))).toBe(3);
    expect(toward(hex(2, 2), hex(2, 2))).toBe(0);
  });

  it('DirectionOf_ReturnsTheNeighborIndex_OrNull', () => {
    for (let i = 0; i < 6; i++) expect(directionOf(O, D(i))).toBe(i);
    expect(directionOf(O, hex(2, 0))).toBeNull();
    expect(directionOf(O, O)).toBeNull();
  });

  it('Figures_FaceEastUnlessToldOtherwise', () => {
    expect(figure(1, '0:x', O, 0).facing).toBe(0);
    expect(hexSub(hex(0, 1), hex(1, 0))).toEqual(hex(-1, 1));
  });

  // ---------- seeing ----------

  const board2 = (facing1 = 0): GameState => {
    const s = only(twoPlayer(1n, flat(14, 10)), 1, 6);
    return { ...s, figures: new Map(s.figures).set(1, { ...s.figures.get(1)!, hex: hex(5, 4), facing: facing1 }) };
  };
  const fg = (s: GameState, id: number) => s.figures.get(id)!;
  const setFig = (s: GameState, id: number, patch: object): GameState =>
    ({ ...s, figures: new Map(s.figures).set(id, { ...fg(s, id), ...patch }) });

  it('Sees_AFigure_InFront_NotBehind', () => {
    let s = place(board2(), 6, hex(7, 4));
    expect(sees(s, fg(s, 1), fg(s, 6))).toBe(true);
    s = place(s, 6, hex(3, 4));
    expect(sees(s, fg(s, 1), fg(s, 6))).toBe(false);
  });

  it('Sees_ALargeTarget_IfEitherHexIsInFront', () => {
    // Figure 6 stretches across the dividing line: its head behind, its tail in front.
    const s = setFig(board2(), 6, { hex: hex(5, 3), tail: hex(6, 3), facing: 3 });
    expect(inFront(hex(5, 4), 0, hex(5, 3))).toBe(false);
    expect(inFront(hex(5, 4), 0, hex(6, 3))).toBe(true);
    expect(sees(s, fg(s, 1), fg(s, 6))).toBe(true);
  });

  it('ALargeViewer_SeesFromItsHead_NotItsTail', () => {
    // Figure 1 is large, head at (5,4) facing east, tail at (4,4). An enemy beside the tail only, behind the head.
    let s = setFig(board2(), 1, { tail: hex(4, 4) });
    s = place(s, 6, hex(3, 4));
    expect(sees(s, fg(s, 1), fg(s, 6))).toBe(false);
    expect(seesHex(s, fg(s, 1), hex(3, 5))).toBe(false);
  });

  it('IsBehind_IsTheDefendersView', () => {
    // 1 faces east; 6 stands behind it (west) facing east too, so 6 sees 1 and 1 doesn't see 6.
    let s = place(board2(), 6, hex(4, 4));
    s = setFig(s, 6, { facing: 0 });
    expect(isBehind(s, fg(s, 6), fg(s, 1))).toBe(true);
    expect(isBehind(s, fg(s, 1), fg(s, 6))).toBe(false);
  });

  it('[web] a Watchful figure sees every hex, even behind it', () => {
    let s = board2();
    const unit = s.units.get(s.figures.get(1)!.unitId)!;
    const card = s.cards.get(unit.cardId)!;
    s = { ...s, cards: new Map(s.cards).set(card.id, { ...card, abilities: [{ id: 'watchful', name: 'Watchful', text: '', settings: { values: new Map() } }] }) };
    expect(seesHex(s, fg(s, 1), hex(1, 4))).toBe(true);
  });
});
