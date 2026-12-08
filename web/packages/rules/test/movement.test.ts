// Ported from tests/Tactics.Rules.Tests/MovementTests.cs
import { describe, expect, it } from 'vitest';
import type { Board, Terrain } from '../src/board';
import { strikersForStep } from '../src/disengage';
import type { GameState } from '../src/gameState';
import { DIRECTIONS, distance, fromOffsetOddR, hex, hexAdd, hexEq, hexFromKey, hexKey, neighbors, type Hex } from '../src/hex';
import { canStep, reachable, stepCost } from '../src/movement';
import { faceToward, flat, only, place, twoPlayer } from './helpers/testGames';

// Figure ids in twoPlayer: 1 Halveth(move4,climb1), 2 Orra, 3-5 Sentinels, 6 Kesh(move5,climb2), 7 Vell(move6), 8-10 Skirmishers
const game = (heights?: (c: number, r: number) => number, terrain?: (c: number, r: number) => Terrain): GameState =>
  twoPlayer(1n, flat(12, 10, 2, heights, terrain));

const H = fromOffsetOddR;
const at = (reach: ReadonlyMap<string, readonly Hex[]>, h: Hex): readonly Hex[] | undefined => reach.get(hexKey(h));

describe('MovementTests', () => {
  it('StepCost_IsOnePlusGain', () => {
    expect(stepCost(0, 0)).toBe(1);
    expect(stepCost(0, 1)).toBe(2);
    expect(stepCost(1, 3)).toBe(3);
    expect(stepCost(4, 0)).toBe(1);
  });

  it('StepUp_CostsOnePlusGain', () => {
    // a single height-1 hex east of Halveth
    const s = place(place(only(game((c, r) => (c === 5 && r === 5 ? 1 : 0)), 1, 6), 1, 4, 5), 6, 11, 0);
    const reach = reachable(s, 1, false);
    expect(at(reach, H(5, 5))).toEqual([H(5, 5)]); // cost 2, reachable
    expect(reach.has(hexKey(H(0, 5)))).toBe(true); // 4 flat steps west
    expect(reach.has(hexKey(H(8, 5)))).toBe(false); // straight east costs 5 through the bump
    expect(reach.has(hexKey(H(7, 5)))).toBe(true); // up (2) + down (1)... = 2+1+1 = 4
  });

  it('StepUp_BeyondClimb_Blocked', () => {
    const s = place(place(only(game((c, r) => (c === 5 && r === 5 ? 2 : 0)), 1, 6), 1, 4, 5), 6, 11, 0);
    expect(canStep(s, s.figures.get(1)!, H(4, 5), H(5, 5), false)).toBe(false);
    expect(canStep(s, s.figures.get(1)!, H(4, 5), H(5, 5), true)).toBe(true);
    expect(reachable(s, 1, false).has(hexKey(H(5, 5)))).toBe(false);
  });

  it('StepDown_CostsOne', () => {
    // Halveth on a height-4 hex; can drop to 0 for cost 1
    const s = place(place(only(game((c, r) => (c === 4 && r === 5 ? 4 : 0)), 1, 6), 1, 4, 5), 6, 11, 0);
    expect(reachable(s, 1, false).has(hexKey(H(8, 5)))).toBe(true);
  });

  it('EnemyHex_Blocks', () => {
    const s = place(place(only(game(), 1, 6), 1, 4, 5), 6, 5, 5);
    const reach = reachable(s, 1, false);
    expect(reach.has(hexKey(H(5, 5)))).toBe(false);
    for (const path of reach.values()) expect(path.some((h) => hexEq(h, H(5, 5)))).toBe(false);
  });

  it('FriendlyHex_PassableNotEndable', () => {
    const s = place(place(place(only(game(), 1, 2, 6), 1, 4, 5), 2, 5, 5), 6, 11, 0);
    const reach = reachable(s, 1, false);
    expect(reach.has(hexKey(H(5, 5)))).toBe(false);
    expect(at(reach, H(6, 5))).toEqual([H(5, 5), H(6, 5)]);
  });

  it('Water_EndsMovement', () => {
    const s = place(place(only(game(undefined, (c, r) => (c === 5 && r === 5 ? 'Water' : 'Ground')), 1, 6), 1, 4, 5), 6, 11, 0);
    const reach = reachable(s, 1, false);
    expect(reach.has(hexKey(H(5, 5)))).toBe(true);
    for (const p of reach.values()) {
      const i = p.findIndex((h) => hexEq(h, H(5, 5)));
      expect(i < 0 || i === p.length - 1).toBe(true);
    }
  });

  it('Holes_CannotBeEntered', () => {
    const board = flat(12, 10);
    const tiles = new Map([...board.tiles].filter(([k]) => k !== hexKey(H(5, 5))));
    const holed: Board = { name: 'Holed', tiles, startZones: board.startZones };
    const s = place(place(only(twoPlayer(1n, holed), 1, 6), 1, 4, 5), 6, 11, 0);
    expect(reachable(s, 1, false).has(hexKey(H(5, 5)))).toBe(false);
  });

  it('Reachable_RespectsMovePoints', () => {
    const s = place(place(only(game(), 1, 6), 1, 5, 5), 6, 11, 0);
    const reach = reachable(s, 1, false);
    for (const k of reach.keys()) {
      const d = distance(hexFromKey(k), H(5, 5));
      expect(d).toBeGreaterThanOrEqual(1);
      expect(d).toBeLessThanOrEqual(4);
    }
    expect(reach.has(hexKey(H(5, 5)))).toBe(false);
    // on open flat ground every hex within 4 is reachable (minus off-board)
    const expected = [...s.board.tiles.values()].filter((t) => !hexEq(t.hex, H(5, 5)) && distance(t.hex, H(5, 5)) <= 4).length;
    expect(reach.size).toBe(expected);
  });

  it('Reachable_IsDeterministic', () => {
    const s = place(place(only(game((c, r) => (c * 7 + r * 3) % 3), 1, 6), 1, 5, 5), 6, 11, 0);
    const a = reachable(s, 1, false);
    const b = reachable(s, 1, false);
    const sorted = (m: ReadonlyMap<string, readonly Hex[]>) => [...m.keys()].map(hexFromKey).sort((x, y) => x.q - y.q || x.r - y.r);
    expect(sorted(a)).toEqual(sorted(b));
    for (const k of a.keys()) expect(a.get(k)).toEqual(b.get(k));
  });

  it('Strikers_OnlyWhenLeavingAdjacency', () => {
    const s = faceToward(place(place(only(game(), 1, 6), 1, 4, 5), 6, 5, 5), 6, H(4, 5));
    const mover = s.figures.get(1)!;
    const enemy = H(5, 5);
    const from = H(4, 5);
    for (const to of neighbors(from).filter((h) => s.board.tiles.has(hexKey(h)) && !hexEq(h, enemy))) {
      const strikers = strikersForStep(s, mover, from, to);
      if (distance(to, enemy) === 1) expect(strikers).toEqual([]);
      else expect(strikers).toEqual([6]);
    }
  });

  it('Strikers_MultipleEnemies_Ascending', () => {
    const from = H(4, 5);
    let s = place(place(place(only(game(), 1, 6, 7), 1, from), 7, hexAdd(from, DIRECTIONS[0]!)), 6, hexAdd(from, DIRECTIONS[1]!));
    s = faceToward(faceToward(s, 6, from), 7, from);
    const away = hexAdd(from, DIRECTIONS[3]!);
    expect(strikersForStep(s, s.figures.get(1)!, from, away)).toEqual([6, 7]);
  });

  it('Strikers_IgnoreTeammates', () => {
    const s = place(place(place(only(game(), 1, 2, 6), 1, 4, 5), 2, 5, 5), 6, 11, 0);
    const away = neighbors(H(4, 5)).find((h) => distance(h, H(5, 5)) > 1)!;
    expect(strikersForStep(s, s.figures.get(1)!, H(4, 5), away)).toEqual([]);
  });

  it('Reachable_PrefersPathWithFewerDisengageStrikes', () => {
    // Two equally short routes from B to B+(1,1): via B+(0,1) (passes an enemy, which strikes as we leave it)
    // or via B+(1,0) (no enemy). The safe one must be chosen even though it is not first by (Q, R).
    const b = H(5, 5);
    const s = place(place(only(game(), 3, 6), 3, b), 6, hexAdd(b, hex(-1, 2)));
    const path = at(reachable(s, 3, false), hexAdd(b, hex(1, 1)));
    expect(path).toEqual([hexAdd(b, hex(1, 0)), hexAdd(b, hex(1, 1))]);
  });
});
