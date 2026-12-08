// Ported from src/Tactics.Rules/Coffers.cs: only `Deal` and `ShrineOf` so far (needed by setup). Task 7 adds the opening rules.
import type { Board, CofferFace, Shrine } from './board';
import { type Hex, hexKey } from './hex';
import { nextInt, rng } from './rng';

/** The faces a game deals from, in turn, after shuffling: every kind at least once on a board with six or more. */
const BAG: readonly CofferFace[] = ['Ember', 'Iron', 'Wind', 'Salve', 'Salve', 'Snare'];

/**
 * Deals every coffer on the board a face, keyed by `hexKey`. It draws from its own stream derived from `seed`, so a map's
 * coffers never change the game's dice. Faces come from shuffled copies of the bag, one after another. The hexes are
 * taken in (r, q) order; the returned map is inserted in that order.
 */
export function dealCoffers(board: Board, seed: bigint): ReadonlyMap<string, CofferFace> {
  const hexes: Hex[] = [...board.tiles.values()].filter((t) => t.coffer).map((t) => t.hex)
    .sort((a, b) => a.r - b.r || a.q - b.q);
  let r = rng(seed ^ 0xc0ffe5c0ffe5n);
  const faces: CofferFace[] = [];
  while (faces.length < hexes.length) {
    const bag = [...BAG];
    for (let i = bag.length - 1; i > 0; i--) {
      let j: number;
      [j, r] = nextInt(r, i + 1);
      [bag[i], bag[j]] = [bag[j]!, bag[i]!];
    }
    faces.push(...bag);
  }
  return new Map(hexes.map((h, i) => [hexKey(h), faces[i]!] as const));
}

/** The shrine a coffer's stone becomes, or 'None' for a salve, a snare or an unknown face. */
export function shrineOf(face: CofferFace): Shrine {
  switch (face) {
    case 'Ember': return 'Ember';
    case 'Iron': return 'Iron';
    case 'Wind': return 'Wind';
    default: return 'None';
  }
}
