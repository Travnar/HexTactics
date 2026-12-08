// Ported from src/Tactics.Rules/Coffers.cs (`Deal` is `dealCoffers`, `ShrineOf` is `shrineOf`).
// Sealed coffers: hidden power-up hexes. Each coffer on the map is dealt a face at setup, which no player sees (viewFor).
// The first figure to arrive on one, by a move or a pull, breaks it open: a shrine stone turns the hex into that shrine
// for good, a salve heals the figure COFFER_SALVE wounds, and a snare deals it COFFER_SNARE with no defense roll.
// Passing over a coffer does nothing.
import { type Board, type CofferFace, type Shrine, boardWith } from './board';
import { COFFER_SALVE, COFFER_SNARE } from './constants';
import type { GameEvent } from './events';
import { type GameState, cardOf, footprint } from './gameState';
import { applyWounds } from './gameRules';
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

/** After a figure arrives on a hex by a move or a pull: if it is alive on an unopened coffer, it breaks it open. */
export function openIfOnCoffer(s: GameState, figureId: number, events: GameEvent[]): GameState {
  const mover = s.figures.get(figureId);
  if (mover === undefined) return s;
  for (const h of footprint(mover)) s = openAt(s, figureId, h, events); // a large figure can open two
  return s;
}

function openAt(s: GameState, figureId: number, hex: Hex, events: GameEvent[]): GameState {
  const f = s.figures.get(figureId);
  const face = s.coffers.get(hexKey(hex));
  if (s.phase === 'GameOver' || f === undefined || face === undefined) return s;
  const tile = s.board.tiles.get(hexKey(hex))!;
  const shrine = shrineOf(face);
  const coffers = new Map(s.coffers);
  coffers.delete(hexKey(hex));
  s = { ...s, coffers, board: boardWith(s.board, { ...tile, coffer: false, shrine }) };
  events.push({ type: 'CofferOpened', figureId, at: hex, face });
  switch (face) {
    case 'Salve': {
      if (f.wounds <= 0) return s;
      const healed = Math.min(COFFER_SALVE, f.wounds);
      const after = { ...f, wounds: f.wounds - healed };
      events.push({ type: 'FigureHealed', figureId, healed, remainingLife: cardOf(s, f).life - after.wounds });
      return { ...s, figures: new Map(s.figures).set(figureId, after) };
    }
    case 'Snare':
      return applyWounds(s, figureId, COFFER_SNARE, events);
    default:
      return s;
  }
}
