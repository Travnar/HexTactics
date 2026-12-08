// Ported from src/Tactics.Ai/OrderPlanner.cs.
// Chooses which units get Order markers I, II and III, and where the Feint goes: on a unit with no real order when there
// is one, so the face-down markers suggest a unit that won't act, picked at random.
import {
  type AssignOrders,
  type Figure,
  type GameState,
  ORDERS_PER_ROUND,
  type PlayerId,
  type Rng,
  assignOrders,
  cardOf,
  hasLeap,
  hexFromKey,
  livingFiguresOfUnit,
  nextInt,
  reachable,
} from '@shackle/rules';
import { bestAttackFrom, threatAt } from './evaluation';
import { facingFor, withFacing } from './facingPlanner';
import { csharpListSort } from './sort';

export const EXPOSURE_WEIGHT = 0.5;
export const REPEAT_RATIO = 1.5;
export const JITTER = 0.1;

/** C# `StringComparer.Ordinal`: UTF-16 code unit order. */
const ordinal = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** C# `OrderPlanner.Plan`. */
export function planOrders(view: GameState, me: PlayerId, rng: Rng): readonly [AssignOrders, Rng] {
  const scored: { unitId: string; score: number }[] = [];
  const units = [...view.units.values()].filter((u) => u.owner === me).sort((a, b) => ordinal(a.id, b.id));
  for (const unit of units) {
    const figs = livingFiguresOfUnit(view, unit);
    if (figs.length === 0) continue;
    let off = 0;
    let exposure = 0;
    for (const f of figs) {
      off += offense(view, f, me);
      exposure += threatAt(view, f, me);
    }
    let j: number;
    [j, rng] = nextInt(rng, 1000);
    scored.push({ unitId: unit.id, score: off + EXPOSURE_WEIGHT * exposure + JITTER * j / 1000.0 });
  }
  // C# List.Sort is an unstable introsort; csharpListSort reproduces its order, ties included.
  csharpListSort(scored, (a, b) => (b.score < a.score ? -1 : b.score > a.score ? 1 : 0));
  let ids: string[] = [];
  if (scored.length === 1) for (let k = 0; k < ORDERS_PER_ROUND; k++) ids.push(scored[0]!.unitId);
  else if (scored[0]!.score >= REPEAT_RATIO * scored[1]!.score && scored[0]!.score > JITTER)
    ids.push(scored[0]!.unitId, scored[0]!.unitId, scored[1]!.unitId);
  else
    for (let k = 0; k < ORDERS_PER_ROUND; k++) ids.push(scored[k < scored.length ? k : 0]!.unitId);
  ids = ids.slice(0, ORDERS_PER_ROUND);
  const idle = scored.map((x) => x.unitId).filter((id) => !ids.includes(id)).sort(ordinal);
  const pool = idle.length > 0 ? idle : [...new Set(ids)].sort(ordinal);
  let pick: number;
  [pick, rng] = nextInt(rng, pool.length);
  return [assignOrders(me, ids, pool[pick]!), rng];
}

/**
 * The best attack the figure could make this activation: from where it stands (turning in place if that helps), or
 * from anywhere it can move, landing facing the way the opponent would.
 */
export function offense(view: GameState, f: Figure, me: PlayerId): number {
  let best = bestAttackFrom(view, f, me);
  const turn = facingFor(view, f, f.hex, me);
  if (turn !== null && turn !== f.facing) {
    const turned = withFacing(view, f, f.hex, turn);
    best = Math.max(best, bestAttackFrom(turned, turned.figures.get(f.id)!, me));
  }
  // Lava is ignored here: this only ranks units for Order markers; the activation planner prices lava when it picks a move.
  // The map's order doesn't matter: only the maximum is kept.
  for (const [key, path] of reachable(view, f.id, hasLeap(cardOf(view, f)))) {
    const dest = hexFromKey(key);
    const fc = facingFor(view, f, dest, me, path);
    if (fc === null) continue;
    const moved = withFacing(view, f, dest, fc);
    best = Math.max(best, bestAttackFrom(moved, moved.figures.get(f.id)!, me));
  }
  return best;
}
