import { describe, expect, it } from 'vitest';
import { hex, hexEq, hexKey } from '../src/hex';
import { nextInt, nextU64, rng } from '../src/rng';
import { roundHalfEven, truncDiv } from '../src/util';

describe('numbers', () => {
  it('[web] rng seed 0 first value', () => {
    expect(nextU64(rng(0n))[0]).toBe(0xe220a8397b1dcdafn);
  });

  it('[web] nextInt matches C#', () => {
    // Printed by `dotnet run --project tools/Replays -c Release -- --print-rng`.
    const expected = [1, 1, 0, 0, 4, 0, 1, 2, 1, 2];
    let r = rng(42n);
    const got: number[] = [];
    for (let i = 0; i < 10; i++) {
      const [v, next] = nextInt(r, 6);
      got.push(v);
      r = next;
    }
    expect(got).toEqual(expected);
  });

  it('[web] roundHalfEven', () => {
    expect(roundHalfEven(0.5)).toBe(0);
    expect(roundHalfEven(1.5)).toBe(2);
    expect(roundHalfEven(2.5)).toBe(2);
    expect(roundHalfEven(-0.5)).toBe(-0);
    expect(roundHalfEven(-1.5)).toBe(-2);
    expect(roundHalfEven(1.4)).toBe(1);
    expect(roundHalfEven(1.6)).toBe(2);
  });

  it('[web] truncDiv', () => {
    expect(truncDiv(-3, 2)).toBe(-1);
    expect(truncDiv(3, 2)).toBe(1);
  });

  it('[web] hexEq by value', () => {
    expect(hexEq(hex(1, 2), hex(1, 2))).toBe(true);
    expect(new Map([[hexKey(hex(1, 2)), 'x']]).get(hexKey(hex(1, 2)))).toBe('x');
  });
});
