import { describe, expect, it } from 'vitest';
import { GAME_TITLE } from '../src/gameInfo';
import { DIRECTIONS, distance, fromOffsetOddR, hex, hexKey, lineTo, neighbors, toOffsetOddR } from '../src/hex';

describe('HexTests', () => {
  it('Distance_IsCubeDistance', () => {
    expect(distance(hex(0, 0), hex(2, -1))).toBe(2);
    expect(distance(hex(0, 0), hex(-3, 3))).toBe(3);
    expect(distance(hex(4, -2), hex(4, -2))).toBe(0);
  });

  it('Neighbors_AreSixAtDistanceOne', () => {
    const h = hex(2, 3);
    const n = neighbors(h);
    expect(n.length).toBe(6);
    expect(new Set(n.map(hexKey)).size).toBe(6);
    for (const x of n) expect(distance(h, x)).toBe(1);
    expect(DIRECTIONS[0]).toEqual(hex(1, 0));
  });

  it('Line_IsInclusiveAndContiguous', () => {
    const line = lineTo(hex(0, 0), hex(3, -1));
    expect(line.length).toBe(4);
    expect(line[0]).toEqual(hex(0, 0));
    expect(line[line.length - 1]).toEqual(hex(3, -1));
    for (let i = 1; i < line.length; i++) expect(distance(line[i - 1]!, line[i]!)).toBe(1);
  });

  it('Line_IsDeterministic_OnTies', () => {
    const a = lineTo(hex(0, 0), hex(2, -1));
    const b = lineTo(hex(0, 0), hex(2, -1));
    expect(a).toEqual(b);
    expect(a).toEqual([hex(0, 0), hex(1, 0), hex(2, -1)]);
  });

  it('Line_SameHex_IsSingle', () => {
    expect(lineTo(hex(1, 1), hex(1, 1))).toEqual([hex(1, 1)]);
  });

  it('OddR_RoundTrips', () => {
    for (let col = 0; col < 16; col++)
      for (let row = 0; row < 12; row++) {
        expect(toOffsetOddR(fromOffsetOddR(col, row))).toEqual([col, row]);
      }
  });

  it('OddR_OddRowsShiftRight', () => {
    expect(fromOffsetOddR(0, 1)).toEqual(hex(0, 1));
    expect(fromOffsetOddR(0, 2)).toEqual(hex(-1, 2));
  });

  it('GameInfo_HasWorkingTitle', () => {
    expect(GAME_TITLE).toBe('Champions of Shackle');
  });
});

describe('[web] odd-r offset with negative rows', () => {
  it('[web] OddR_RoundTrips_NegativeRows', () => {
    for (let row = -4; row <= -1; row++)
      for (let col = -2; col <= 2; col++) {
        expect(toOffsetOddR(fromOffsetOddR(col, row))).toEqual([col, row]);
      }
  });

  it('[web] OddR_NegativeOddRow_UsesTruncation', () => {
    // C#: q = col - (row - (row & 1)) / 2 with truncating division. For (0,-1): -1 & 1 = 1, (-1 - 1) / 2 = -1, q = 1.
    expect(fromOffsetOddR(0, -1)).toEqual(hex(1, -1));
    // (0,-3): (-3 - 1) / 2 = -2, q = 2
    expect(fromOffsetOddR(0, -3)).toEqual(hex(2, -3));
  });
});
