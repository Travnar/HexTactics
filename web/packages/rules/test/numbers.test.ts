import { describe, expect, it } from 'vitest';
import { hex, hexEq, hexKey } from '../src/hex';
import { nextInt, nextU64, rng } from '../src/rng';
import { figureAt } from '../src/gameState';
import { roundHalfEven, sortedById, truncDiv } from '../src/util';
import { largeReady } from './helpers/largeFigure';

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

describe('[web] memoised lookups', () => {
  it('sortedById returns the same frozen array for the same map', () => {
    const m = new Map([[2, 'b'], [1, 'a']]);
    expect(sortedById(m)).toBe(sortedById(m));
    expect(Object.isFrozen(sortedById(m))).toBe(true);
    expect(sortedById(m)).toEqual(['a', 'b']);
  });

  it('figureAt finds a large figure by its tail', () => {
    const s = largeReady();
    const f = s.figures.get(1)!;
    expect(f.tail).not.toBeNull();
    expect(figureAt(s, f.tail!)?.id).toBe(1);
    expect(figureAt(s, f.hex)?.id).toBe(1);
  });
});
