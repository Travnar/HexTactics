// Ported from src/Tactics.Ai/FacingPlanner.cs.
// Which way the opponent faces when a figure lands (or turns in place): one pass over the facings the rules allow
// there, no lookahead.
import {
  type Figure,
  type GameState,
  type Hex,
  type PlayerId,
  burns,
  canAttack,
  cardOf,
  defaultFacing,
  figureDistanceToHex,
  isLarge,
  landingFacings,
  sees,
  tailFor,
} from '@shackle/rules';
import { attackScore, enemies, withFigureAt } from './evaluation';

/**
 * The facing for `f` standing on `destination`, among `landingFacings`: first those that see `attackTarget` (if any
 * do), then those that don't swing a large figure's tail onto lava, then the one that leaves the least threat behind it
 * (each enemy that could reach a hex beside it next turn, weighted by its attack dice). Ties go to the facing the move
 * would take anyway: its last step when `path` is given, else the figure's current facing; then the lowest index. Null
 * when no facing fits there. (C# `FacingPlanner.Best`.)
 */
export function bestFacing(
  s: GameState, f: Figure, destination: Hex, attackTarget: Figure | null, me: PlayerId, path: readonly Hex[] | null = null,
): number | null {
  const facings = landingFacings(s, f, destination);
  if (facings.length === 0) return null;
  let placed = facings.map((fc) => ({ facing: fc, figure: placedAt(f, destination, fc) }));
  if (attackTarget !== null && placed.some((p) => sees(s, p.figure, attackTarget)))
    placed = placed.filter((p) => sees(s, p.figure, attackTarget));
  const threats = enemies(s, me)
    .filter((e) => e.id !== f.id && figureDistanceToHex(e, destination) <= cardOf(s, e).move + 1);
  const preferred = path !== null && path.length > 0 ? defaultFacing(s, f, path) : f.facing;
  // C# OrderBy(lava tail).ThenBy(unseen threat).ThenBy(not preferred).ThenBy(facing): a stable sort on those keys.
  const keyed = placed.map((p) => ({
    facing: p.facing,
    lava: p.figure.tail !== null && burns(s, f, p.figure.tail) ? 1 : 0,
    threat: threats.filter((e) => !sees(s, p.figure, e)).reduce((sum, e) => sum + cardOf(s, e).attack, 0),
    notPreferred: p.facing === preferred ? 0 : 1,
  }));
  keyed.sort((a, b) => a.lava - b.lava || a.threat - b.threat || a.notPreferred - b.notPreferred || a.facing - b.facing);
  return keyed[0]!.facing;
}

/**
 * The enemy the figure would most like to attack after landing on `destination`, facing whichever way lets it: the
 * best `attackScore`, ties to the lower id. Null when none is in reach.
 */
export function plannedTarget(s: GameState, f: Figure, destination: Hex, me: PlayerId): Figure | null {
  let best: Figure | null = null;
  let bestScore = 0;
  for (const fc of landingFacings(s, f, destination)) {
    const moved = withFigureAt(s, f.id, destination, isLarge(f) ? tailFor(destination, fc) : null, fc);
    const mf = moved.figures.get(f.id)!;
    for (const e of enemies(moved, me)) { // already in ascending id order (C# OrderBy(e => e.Id))
      if (!canAttack(moved, mf, e)) continue;
      const score = attackScore(moved, mf, e);
      if (score > bestScore || best === null) {
        best = e;
        bestScore = score;
      }
    }
  }
  return best;
}

/** The facing the opponent would land with at `destination`: toward what it means to attack there, else away from the least threat. */
export const facingFor = (s: GameState, f: Figure, destination: Hex, me: PlayerId, path: readonly Hex[] | null = null): number | null =>
  bestFacing(s, f, destination, plannedTarget(s, f, destination, me), me, path);

/** The state with the figure standing on `at` facing `facing`, a large figure's tail behind it. */
export const withFacing = (s: GameState, f: Figure, at: Hex, facing: number): GameState =>
  withFigureAt(s, f.id, at, isLarge(f) ? tailFor(at, facing) : null, facing);

const placedAt = (f: Figure, at: Hex, facing: number): Figure =>
  ({ ...f, hex: at, facing, tail: isLarge(f) ? tailFor(at, facing) : null });
