// Ported from the .NET 8 runtime's System.Collections.Generic.ArraySortHelper<T> (IntrospectiveSort with a
// Comparison<T>), which C# `List<T>.Sort(Comparison<T>)` uses in src/Tactics.Ai/OrderPlanner.cs.
// The sort is not stable: on equal keys it can order elements differently from JS Array.prototype.sort (for example
// its 3-element sorting network), and the opponent's order choice depends on that order, so it is reproduced exactly.

const INTROSORT_SIZE_THRESHOLD = 16;

/** Sorts `keys` in place exactly as C# `List<T>.Sort(comparison)` would. The depth limit is 2 * (Log2(length) + 1). */
export function csharpListSort<T>(keys: T[], comparer: (a: T, b: T) => number): void {
  if (keys.length > 1) introSort(keys, 0, keys.length, 2 * (31 - Math.clz32(keys.length) + 1), comparer);
}

// Each helper works on the span keys[lo .. lo + length).

function swapIfGreater<T>(keys: T[], comparer: (a: T, b: T) => number, i: number, j: number): void {
  if (comparer(keys[i]!, keys[j]!) > 0) swap(keys, i, j);
}

function swap<T>(keys: T[], i: number, j: number): void {
  const t = keys[i]!;
  keys[i] = keys[j]!;
  keys[j] = t;
}

function introSort<T>(keys: T[], lo: number, length: number, depthLimit: number, comparer: (a: T, b: T) => number): void {
  let partitionSize = length;
  while (partitionSize > 1) {
    if (partitionSize <= INTROSORT_SIZE_THRESHOLD) {
      if (partitionSize === 2) {
        swapIfGreater(keys, comparer, lo, lo + 1);
        return;
      }
      if (partitionSize === 3) {
        swapIfGreater(keys, comparer, lo, lo + 1);
        swapIfGreater(keys, comparer, lo, lo + 2);
        swapIfGreater(keys, comparer, lo + 1, lo + 2);
        return;
      }
      insertionSort(keys, lo, partitionSize, comparer);
      return;
    }
    if (depthLimit === 0) {
      heapSort(keys, lo, partitionSize, comparer);
      return;
    }
    depthLimit--;
    const p = pickPivotAndPartition(keys, lo, partitionSize, comparer);
    // C#: IntroSort(keys[(p+1)..partitionSize], depthLimit, comparer)
    introSort(keys, lo + p + 1, partitionSize - (p + 1), depthLimit, comparer);
    partitionSize = p;
  }
}

function pickPivotAndPartition<T>(keys: T[], lo: number, length: number, comparer: (a: T, b: T) => number): number {
  const hi = length - 1;
  const middle = hi >> 1;
  swapIfGreater(keys, comparer, lo, lo + middle);
  swapIfGreater(keys, comparer, lo, lo + hi);
  swapIfGreater(keys, comparer, lo + middle, lo + hi);
  const pivot = keys[lo + middle]!;
  swap(keys, lo + middle, lo + hi - 1);
  let left = 0;
  let right = hi - 1;
  while (left < right) {
    while (comparer(keys[lo + ++left]!, pivot) < 0);
    while (comparer(pivot, keys[lo + --right]!) < 0);
    if (left >= right) break;
    swap(keys, lo + left, lo + right);
  }
  if (left !== hi - 1) swap(keys, lo + left, lo + hi - 1);
  return left;
}

function heapSort<T>(keys: T[], lo: number, n: number, comparer: (a: T, b: T) => number): void {
  for (let i = n >> 1; i >= 1; i--) downHeap(keys, lo, i, n, comparer);
  for (let i = n; i > 1; i--) {
    swap(keys, lo, lo + i - 1);
    downHeap(keys, lo, 1, i - 1, comparer);
  }
}

function downHeap<T>(keys: T[], lo: number, i: number, n: number, comparer: (a: T, b: T) => number): void {
  const d = keys[lo + i - 1]!;
  while (i <= n >> 1) {
    let child = 2 * i;
    if (child < n && comparer(keys[lo + child - 1]!, keys[lo + child]!) < 0) child++;
    if (!(comparer(d, keys[lo + child - 1]!) < 0)) break;
    keys[lo + i - 1] = keys[lo + child - 1]!;
    i = child;
  }
  keys[lo + i - 1] = d;
}

function insertionSort<T>(keys: T[], lo: number, length: number, comparer: (a: T, b: T) => number): void {
  for (let i = 0; i < length - 1; i++) {
    const t = keys[lo + i + 1]!;
    let j = i;
    while (j >= 0 && comparer(t, keys[lo + j]!) < 0) {
      keys[lo + j + 1] = keys[lo + j]!;
      j--;
    }
    keys[lo + j + 1] = t;
  }
}
