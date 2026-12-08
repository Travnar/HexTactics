// Ported from src/Tactics.Rules/MapValidator.cs. Checks that a map is playable; works for any number of start zones.
import type { Board, Tile } from './board';
import { tileAt } from './board';
import { DIRECTIONS, hexAdd, hexKey, toOffsetOddR, type Hex } from './hex';

export const MAX_SIZE = 24;
export const MIN_ZONES = 2;
export const MIN_ZONE_HEXES = 4;

function isStartable(t: Tile): boolean {
  return t.feature === 'None' && t.terrain !== 'Water' && t.terrain !== 'Lava';
}

function isOpen(board: Board, h: Hex): boolean {
  const t = tileAt(board, h);
  return t !== undefined && t.feature === 'None';
}

/** All feature-free tiles reachable from the zone's feature-free tiles, ignoring height and terrain. */
function floodOpen(board: Board, seeds: readonly Hex[]): Set<string> {
  const seen = new Set<string>();
  const queue: Hex[] = [];
  for (const s of seeds)
    if (isOpen(board, s) && !seen.has(hexKey(s))) {
      seen.add(hexKey(s));
      queue.push(s);
    }
  for (let i = 0; i < queue.length; i++) {
    const h = queue[i]!;
    for (const d of DIRECTIONS) {
      const n = hexAdd(h, d);
      if (isOpen(board, n) && !seen.has(hexKey(n))) {
        seen.add(hexKey(n));
        queue.push(n);
      }
    }
  }
  return seen;
}

/** Every problem with the map, in a fixed order; empty when the map is playable. */
export function mapProblems(board: Board): string[] {
  const problems: string[] = [];
  const zones = board.startZones;
  const onMap = (h: Hex) => board.tiles.has(hexKey(h));

  if (board.tiles.size > 0) {
    let minCol = Infinity;
    let maxCol = -Infinity;
    let minRow = Infinity;
    let maxRow = -Infinity;
    for (const t of board.tiles.values()) {
      const [col, row] = toOffsetOddR(t.hex);
      minCol = Math.min(minCol, col);
      maxCol = Math.max(maxCol, col);
      minRow = Math.min(minRow, row);
      maxRow = Math.max(maxRow, row);
    }
    const width = maxCol - minCol + 1;
    const height = maxRow - minRow + 1;
    if (width > MAX_SIZE || height > MAX_SIZE) problems.push(`Map is larger than ${MAX_SIZE}×${MAX_SIZE}.`);
  }

  if (zones.length < MIN_ZONES) problems.push(`Map needs at least ${MIN_ZONES} start zones.`);

  for (let i = 0; i < zones.length; i++) {
    const count = new Set(zones[i]!.map(hexKey)).size;
    if (count < MIN_ZONE_HEXES)
      problems.push(`Start zone ${i + 1} has only ${count} hexes; it needs at least ${MIN_ZONE_HEXES}.`);
  }

  for (let i = 0; i < zones.length; i++)
    if (zones[i]!.some((h) => !onMap(h))) problems.push(`Start zone ${i + 1} includes a hex that isn't on the map.`);

  for (let i = 0; i < zones.length; i++)
    for (let j = i + 1; j < zones.length; j++) {
      const inJ = new Set(zones[j]!.map(hexKey));
      if (zones[i]!.some((h) => inJ.has(hexKey(h)))) problems.push(`Start zones ${i + 1} and ${j + 1} overlap.`);
    }

  for (let i = 0; i < zones.length; i++)
    if (
      zones[i]!.some((h) => {
        const t = tileAt(board, h);
        return t !== undefined && !isStartable(t);
      })
    )
      problems.push(`Start zone ${i + 1} includes water, lava or a tree, boulder or mountain peak.`);

  const tiles = [...board.tiles.values()];
  if (tiles.some((t) => t.shrine !== 'None' && !isStartable(t)))
    problems.push('A shrine stands on water, lava or a tree, boulder or mountain peak; it must be on open ground.');

  if (tiles.some((t) => t.coffer && !isStartable(t)))
    problems.push('A coffer stands on water, lava or a tree, boulder or mountain peak; it must be on open ground.');

  if (tiles.some((t) => t.coffer && zones.some((z) => z.some((h) => h.q === t.hex.q && h.r === t.hex.r))))
    problems.push('A coffer stands in a start zone; figures would start on it unopened.');

  // Connection: every zone with an open (feature-free) hex must share an open region with the
  // first such zone. Zones with no open hex are skipped; their tile problem is already reported.
  let seed = -1;
  for (let i = 0; i < zones.length && seed < 0; i++) if (zones[i]!.some((h) => isOpen(board, h))) seed = i;
  if (seed >= 0) {
    const reached = floodOpen(board, zones[seed]!);
    for (let j = seed + 1; j < zones.length; j++)
      if (zones[j]!.some((h) => isOpen(board, h)) && !zones[j]!.some((h) => reached.has(hexKey(h))))
        problems.push(`Start zones ${seed + 1} and ${j + 1} aren't connected.`);
  }

  return problems;
}
