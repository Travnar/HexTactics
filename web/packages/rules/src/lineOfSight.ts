// Ported from src/Tactics.Rules/LineOfSight.cs.
import { tileAt } from './board';
import { type Figure, type GameState, figureAt, footprint, heightAt } from './gameState';
import { type Hex, lineTo } from './hex';

/**
 * True if nothing blocks the straight line between the two hexes. An intermediate hex blocks if it holds a figure or a
 * feature (tree, boulder, mountain peak), or its column is taller than both endpoints. Holes never block.
 * (C# `LineOfSight.Has(s, from, to)`.)
 */
export function hasLineOfSight(s: GameState, from: Hex, to: Hex): boolean {
  return clear(s, from, to, -1, -1);
}

/**
 * Whether two figures can see each other: some hex of one has a clear line to some hex of the other. Neither figure
 * blocks its own line, so a large figure's tail never hides its head. (C# `LineOfSight.Between`.)
 */
export function sightBetween(s: GameState, a: Figure, b: Figure): boolean {
  return footprint(a).some((ha) => footprint(b).some((hb) => clear(s, ha, hb, a.id, b.id)));
}

/** The line from one hex of `a` to one of `b`, ignoring both figures. */
function clear(s: GameState, from: Hex, to: Hex, a: number, b: number): boolean {
  const eye = Math.max(heightAt(s, from), heightAt(s, to));
  const line = lineTo(from, to);
  for (let i = 1; i < line.length - 1; i++) {
    const h = line[i]!;
    const blocker = figureAt(s, h);
    if (blocker !== null && blocker.id !== a && blocker.id !== b) return false;
    const t = tileAt(s.board, h);
    if (t !== undefined && (t.feature !== 'None' || t.height > eye)) return false;
  }
  return true;
}
