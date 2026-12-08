// Tests for src/sort.ts, the port of .NET's List<T>.Sort introsort (no C# test class to port).
import { describe, expect, it } from 'vitest';
import { csharpListSort } from '../src/sort';

type Item = { id: string; score: number };
const descending = (a: Item, b: Item): number => (b.score < a.score ? -1 : b.score > a.score ? 1 : 0);

describe('[web] csharpListSort', () => {
  it('reorders equal keys in its 3-element sorting network, as .NET does', () => {
    const items = [{ id: 'b', score: 3 }, { id: 'c', score: 3 }, { id: 'a', score: 5 }];
    csharpListSort(items, descending);
    // SwapIfGreater(0,2) moves b to the back, past its equal c; a stable sort would give a, b, c.
    expect(items.map((x) => x.id)).toEqual(['a', 'c', 'b']);
  });

  it('keeps equal keys in order from 4 to 16 elements (insertion sort)', () => {
    const items = [3, 1, 3, 2, 1, 3].map((score, i) => ({ id: String(i), score }));
    csharpListSort(items, descending);
    expect(items.map((x) => x.id)).toEqual(['0', '2', '5', '3', '1', '4']);
  });

  // The expected orders below are what .NET 8 `List<(string, double)>.Sort((a, b) => b.Score.CompareTo(a.Score))` printed
  // for the same inputs (checked with dotnet 8.0.426), so the partitioning and tie order match exactly.
  it('matches .NET on longer lists (introsort partitions)', () => {
    const items = Array.from({ length: 40 }, (_, i) => ({ id: String(i), score: (i * 7919) % 23 }));
    csharpListSort(items, descending);
    expect(items.map((x) => x.id).join(',')).toBe(
      '36,13,3,26,39,16,29,6,19,9,32,22,12,35,25,2,15,38,5,28,18,31,8,21,11,34,1,24,14,37,4,27,17,30,7,20,33,10,23,0');
  });

  it('matches .NET on a long list with many ties', () => {
    const items = Array.from({ length: 100 }, (_, i) => ({ id: String(i), score: (i * 31) % 5 }));
    csharpListSort(items, descending);
    expect(items.map((x) => x.id).join(',')).toBe(
      '49,94,89,84,79,74,69,64,59,54,44,39,34,29,24,19,99,9,14,4,58,98,48,8,43,63,68,38,73,53,33,78,83,13,28,18,3,93,88,23,'
      + '97,57,92,62,7,82,67,87,72,77,2,52,17,27,47,32,12,22,42,37,31,81,26,51,36,71,91,6,11,21,66,41,1,61,96,16,46,56,86,76,'
      + '20,90,95,25,15,50,30,80,35,75,5,70,40,65,10,60,45,55,85,0');
  });
});
