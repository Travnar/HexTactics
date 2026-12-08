// Ported from src/Tactics.Rules/Movement.cs (the `Movement` class and `MovePreview`). Its `Disengage` class is in
// disengage.ts. The searches mirror the C# loops exactly (see PORT-NOTES.md, "Movement search order"): the paths they
// return feed `defaultFacing` and the FigureMoved/FigureTurned events, so any difference would break replay parity.
import { flies, ignoresDisengage, walksOnEmbers } from './abilities';
import { tileAt } from './board';
import { MAX_FALL_DICE, SAFE_DROP } from './constants';
import { disengageStrikers, footprintAt, strikersForStep, takeOffStrikers } from './disengage';
import { directionOf, toward } from './facings';
import { type Figure, type GameState, areEnemies, cardOf, figureAt, heightAt, isLarge, ownerOf } from './gameState';
import { DIRECTIONS, type Hex, distance, hexAdd, hexEq, hexKey, hexSub } from './hex';
import { shrineBonus } from './shrines';

/**
 * The outcome of a move before it is committed (see `preview`). `endsOnLava` means the figure takes LAVA_WOUNDS on
 * arrival, if it survives any disengage strikes. `fallDice` is the total fall dice rolled for hard landings along the path.
 */
export type MovePreview = {
  readonly figureId: number;
  readonly destination: Hex;
  readonly useLeap: boolean;
  readonly path: readonly Hex[];
  readonly cost: number;
  readonly strikers: readonly number[];
  readonly endsOnLava: boolean;
  readonly fallDice: number;
};

/** The figure's move points this turn: its card's Move plus one per Wind shrine its team holds. */
export const movePoints = (s: GameState, f: Figure): number => cardOf(s, f).move + shrineBonus(s, ownerOf(s, f), 'Wind');

export const stepCost = (fromHeight: number, toHeight: number): number => 1 + Math.max(0, toHeight - fromHeight);

/** Fall dice for one step: one per level dropped beyond SAFE_DROP, at most MAX_FALL_DICE; 0 for a gentle drop or a climb. */
export const fallDice = (fromHeight: number, toHeight: number): number =>
  Math.min(Math.max(fromHeight - toHeight - SAFE_DROP, 0), MAX_FALL_DICE);

/** Whether the hex is lava: a figure that ends a move there, or is pulled there, is wounded. */
export const isLava = (s: GameState, h: Hex): boolean => tileAt(s.board, h)?.terrain === 'Lava';

/** Whether the figure would be burned for ending on (or being pulled onto) the hex: lava, unless it has Emberwalk. */
export const burns = (s: GameState, f: Figure, h: Hex): boolean => isLava(s, h) && !walksOnEmbers(cardOf(s, f));

/**
 * Whether a figure may take one step (ignoring move points). A leap step ignores the Climb limit.
 * A hex holding a feature can never be entered.
 */
export function canStep(s: GameState, f: Figure, from: Hex, to: Hex, leapStep: boolean): boolean {
  if (distance(from, to) !== 1) return false;
  const tile = tileAt(s.board, to);
  if (tile === undefined) return false;
  if (tile.feature !== 'None') return false; // trees, boulders and mountain peaks fill their hex
  const occupant = figureAt(s, to);
  if (occupant !== null && occupant.id !== f.id && areEnemies(s, ownerOf(s, occupant), ownerOf(s, f))) return false;
  const gain = tile.height - heightAt(s, from);
  return leapStep || gain <= cardOf(s, f).climb;
}

/** A search label (C# `record struct Node(Hex, LeapUsed, Cost)`); `key` stands in for its value equality. */
type Node = { readonly hex: Hex; readonly leapUsed: boolean; readonly cost: number; readonly key: string };
const node = (hex: Hex, leapUsed: boolean, cost: number): Node => ({ hex, leapUsed, cost, key: `${hex.q},${hex.r},${leapUsed ? 1 : 0},${cost}` });

/**
 * Every hex the figure can end its move on, keyed by `hexKey`, mapped to the best path there (excluding the start hex).
 * "Best" means fewest risk dice (disengage strikes plus fall dice), then fewest move points, then no Leap, with ties
 * broken by lower (Q, R). With `useLeap`, at most one step on the path may ignore climb cost and the Climb limit.
 * The map is in the order C#'s dictionary enumerates (first appearance in the search).
 */
export function reachable(s: GameState, figureId: number, useLeap: boolean, facing: number | null = null): ReadonlyMap<string, readonly Hex[]> {
  const f = s.figures.get(figureId)!;
  if (isLarge(f)) return reachableLarge(s, f, facing);
  const card = cardOf(s, f);
  const budget = movePoints(s, f);
  const countStrikes = !ignoresDisengage(card);
  const fly = flies(card);

  // Labels are (hex, leap used, move points spent); each keeps the fewest strikes found and its predecessor.
  // Steps always cost at least 1, so processing labels in order of points spent is exact. `strikes` is a Map, whose
  // insertion order matches the enumeration order of the C# Dictionary (which never has a key removed).
  const start = node(f.hex, false, 0);
  const strikes = new Map<string, { node: Node; strikes: number }>([[start.key, { node: start, strikes: 0 }]]);
  const prev = new Map<string, Node>();
  const byCost: Node[][] = [];
  for (let i = 0; i <= budget; i++) byCost.push([]);
  byCost[0]!.push(start);

  const relax = (next: Node, from: Node, stepStrikes: number): void => {
    if (next.cost > budget) return;
    const total = strikes.get(from.key)!.strikes + stepStrikes;
    const old = strikes.get(next.key);
    if (old !== undefined) {
      if (old.strikes <= total) return;
    } else byCost[next.cost]!.push(next);
    strikes.set(next.key, { node: next, strikes: total });
    prev.set(next.key, from);
  };

  for (let c = 0; c <= budget; c++) {
    // C# OrderBy(Q).ThenBy(R).ThenBy(LeapUsed): a stable sort, false before true.
    const layer = [...byCost[c]!].sort((a, b) => a.hex.q - b.hex.q || a.hex.r - b.hex.r || Number(a.leapUsed) - Number(b.leapUsed));
    for (const n of layer) {
      // Entering water ends movement, unless flying.
      if (n.key !== start.key && !fly && tileAt(s.board, n.hex)!.terrain === 'Water') continue;
      const fromH = heightAt(s, n.hex);
      for (const dir of DIRECTIONS) {
        const to = hexAdd(n.hex, dir);
        const tile = tileAt(s.board, to);
        if (tile === undefined) continue;
        if (fly) {
          // flight: every step costs 1 over anything; take-off strikes depend only on the destination
          relax(node(to, false, c + 1), n, 0);
          continue;
        }
        const stepStrikes = (countStrikes ? strikersForStep(s, f, n.hex, to).length : 0) + fallDice(fromH, tile.height);
        if (canStep(s, f, n.hex, to, false)) relax(node(to, n.leapUsed, c + stepCost(fromH, tile.height)), n, stepStrikes);
        if (useLeap && !n.leapUsed && canStep(s, f, n.hex, to, true)) relax(node(to, true, c + 1), n, stepStrikes);
      }
    }
  }

  const best = new Map<string, { node: Node; strikes: number }>();
  for (const entry of strikes.values()) {
    const n = entry.node;
    if (hexEq(n.hex, f.hex)) continue;
    const occupant = figureAt(s, n.hex);
    if (occupant !== null && occupant.id !== f.id) continue; // can pass, not end
    if (fly && tileAt(s.board, n.hex)!.feature !== 'None') continue; // flew over it, can't land on it
    const k = hexKey(n.hex);
    const b = best.get(k);
    if (b === undefined || better(n, entry.strikes, b.node, b.strikes)) best.set(k, entry);
  }

  const result = new Map<string, readonly Hex[]>();
  for (const [k, { node: end }] of best) {
    const path: Hex[] = [];
    for (let n = end; n.key !== start.key; n = prev.get(n.key)!) path.push(n.hex);
    path.reverse();
    result.set(k, path);
  }
  return result;
}

function better(a: Node, aStrikes: number, b: Node, bStrikes: number): boolean {
  if (aStrikes !== bStrikes) return aStrikes < bStrikes;
  if (a.cost !== b.cost) return a.cost < b.cost;
  return !a.leapUsed && b.leapUsed;
}

/** A large figure's search label (C# `record struct Snake(Head, Tail, Cost)`). */
type Snake = { readonly head: Hex; readonly tail: Hex; readonly cost: number; readonly key: string };
const snake = (head: Hex, tail: Hex, cost: number): Snake =>
  ({ head, tail, cost, key: `${head.q},${head.r},${tail.q},${tail.r},${cost}` });

/**
 * `reachable` for a large figure, which moves like a snake: each step takes its head to a hex beside it (never back
 * onto its tail) and its tail onto the hex the head left. The head's step pays the climb and the Climb limit; both hexes
 * it ends on must be free of other figures and the same height. Keys are where the head ends; the tail ends on the
 * path's second-to-last hex (see `tailAfter`), and it then pivots on its head to its facing. It never leaps. One that
 * flies takes every step for 1 move point over anything (height, water, figures, terrain pieces), never falls, and may
 * not land with its head on a terrain piece; only enemies beside the hexes it takes off from, and beside neither hex it
 * lands on, strike it. With a landing `facing`, each destination's route counts the strikes its landing pivot to that
 * facing draws too, and on a tie prefers a route that needs no pivot.
 */
function reachableLarge(s: GameState, f: Figure, facing: number | null): ReadonlyMap<string, readonly Hex[]> {
  const budget = movePoints(s, f);
  const countStrikes = !ignoresDisengage(cardOf(s, f));
  const fly = flies(cardOf(s, f));
  const start = snake(f.hex, f.tail!, 0);
  const strikes = new Map<string, { node: Snake; strikes: number }>([[start.key, { node: start, strikes: 0 }]]);
  const prev = new Map<string, Snake>();
  const byCost: Snake[][] = [];
  for (let i = 0; i <= budget; i++) byCost.push([]);
  byCost[0]!.push(start);
  for (let c = 0; c <= budget; c++) {
    const layer = [...byCost[c]!].sort((a, b) =>
      a.head.q - b.head.q || a.head.r - b.head.r || a.tail.q - b.tail.q || a.tail.r - b.tail.r);
    for (const n of layer) {
      if (n.key !== start.key && !fly && tileAt(s.board, n.head)!.terrain === 'Water') continue; // water ends the move
      const fromH = heightAt(s, n.head);
      for (const dir of DIRECTIONS) {
        const to = hexAdd(n.head, dir);
        const tile = tileAt(s.board, to);
        if (hexEq(to, n.tail) || tile === undefined) continue;
        if (!fly && !canStep(s, f, n.head, to, false)) continue;
        const next = snake(to, n.head, c + (fly ? 1 : stepCost(fromH, tile.height)));
        if (next.cost > budget) continue;
        // A flier's strikes depend only on where it lands, and are counted there.
        const step = fly ? 0
          : (countStrikes ? disengageStrikers(s, f, [n.head, n.tail], [to, n.head]).length : 0) + fallDice(fromH, tile.height);
        const total = strikes.get(n.key)!.strikes + step;
        const old = strikes.get(next.key);
        if (old !== undefined) {
          if (old.strikes <= total) continue;
        } else byCost[next.cost]!.push(next);
        strikes.set(next.key, { node: next, strikes: total });
        prev.set(next.key, n);
      }
    }
  }

  const free = (h: Hex): boolean => {
    const o = figureAt(s, h);
    return o === null || o.id === f.id;
  };
  const landable = new Map<string, boolean>();
  const best = new Map<string, { node: Snake; strikes: number; pivots: boolean }>();
  for (const { node: n, strikes: walk } of strikes.values()) {
    if (hexEq(n.head, f.hex) || !free(n.head)) continue;
    if (fly && tileAt(s.board, n.head)!.feature !== 'None') continue; // flew over it, can't land on it
    const headKey = hexKey(n.head);
    let ok = landable.get(headKey);
    if (ok === undefined) landable.set(headKey, (ok = landingFacings(s, f, n.head).length > 0));
    if (!ok) continue;
    let count = walk;
    let pivots = false;
    if (fly) {
      // A flier lands facing its way, so only its take-off and landing hexes matter.
      const landTail = tailFor(n.head, facing ?? defaultFacingFrom(s, f, n.tail, n.head));
      count = countStrikes ? takeOffStrikers(s, f, n.head, landTail).length : 0;
    } else if (facing !== null) {
      const endTail = tailFor(n.head, facing);
      if (!hexEq(endTail, n.tail)) {
        pivots = true;
        if (countStrikes) count += disengageStrikers(s, f, [n.head, n.tail], [n.head, endTail]).length;
      }
    }
    // Fewest strikes, then no pivot, then cheapest; equal candidates keep the first in a fixed (Q, R) order.
    const b = best.get(headKey);
    if (b === undefined || count < b.strikes || (count === b.strikes && compareTuple(
      [Number(pivots), n.cost, n.tail.q, n.tail.r], [Number(b.pivots), b.node.cost, b.node.tail.q, b.node.tail.r]) < 0))
      best.set(headKey, { node: n, strikes: count, pivots });
  }
  const result = new Map<string, readonly Hex[]>();
  for (const [k, { node: end }] of best) {
    const path: Hex[] = [];
    for (let n = end; n.key !== start.key; n = prev.get(n.key)!) path.push(n.head);
    path.reverse();
    result.set(k, path);
  }
  return result;
}

/** C# ValueTuple.CompareTo over ints (bools as 0/1, false first). */
function compareTuple(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! < b[i]! ? -1 : 1;
  return 0;
}

/** The hex directly behind `head` facing `facing`: where a large figure's tail goes. */
export const tailFor = (head: Hex, facing: number): Hex => hexSub(head, DIRECTIONS[facing]!);

/**
 * The facings the figure may land with at `destination`, ascending: all six for a figure on one hex; for a large figure,
 * those whose tail hex is on the board, holds no terrain piece or other figure, and is the same height as the head.
 */
export function landingFacings(s: GameState, f: Figure, destination: Hex): readonly number[] {
  if (!isLarge(f)) return [0, 1, 2, 3, 4, 5];
  const result: number[] = [];
  for (let i = 0; i < 6; i++) {
    const t = tailFor(destination, i);
    const tile = tileAt(s.board, t);
    if (tile === undefined || tile.feature !== 'None') continue;
    const o = figureAt(s, t);
    if ((o === null || o.id === f.id) && isLevel(s, destination, t)) result.push(i);
  }
  return result;
}

/**
 * The facing a move along `path` lands with when none is chosen: the way of its last step (or, for a leap or flight
 * that ends on a hex that isn't beside the last one, the way toward it). A large figure that can't land that way takes
 * the nearest facing it can, clockwise first.
 */
export const defaultFacing = (s: GameState, f: Figure, path: readonly Hex[]): number =>
  defaultFacingFrom(s, f, path.length >= 2 ? path[path.length - 2]! : f.hex, path[path.length - 1]!);

/** `defaultFacing` for a move whose last step goes from `from` to `dest`. */
function defaultFacingFrom(s: GameState, f: Figure, from: Hex, dest: Hex): number {
  const facing = directionOf(from, dest) ?? toward(from, dest);
  if (!isLarge(f)) return facing;
  const ok = landingFacings(s, f, dest);
  if (ok.includes(facing) || ok.length === 0) return facing;
  for (let k = 1; k <= 3; k++) {
    if (ok.includes((facing + 6 - k) % 6)) return (facing + 6 - k) % 6;
    if (ok.includes((facing + k) % 6)) return (facing + k) % 6;
  }
  return facing;
}

/** Where a large figure's tail ends after walking `path` with its default facing; null for a one-hex figure. */
export const tailAfter = (s: GameState, f: Figure, path: readonly Hex[]): Hex | null =>
  isLarge(f) ? tailFor(path[path.length - 1]!, defaultFacing(s, f, path)) : null;

/** Where a large figure's tail ends after moving along `path` and turning to `facing` (or its default); null for a one-hex figure. */
export const landedTail = (s: GameState, f: Figure, path: readonly Hex[], facing: number | null): Hex | null =>
  isLarge(f) ? tailFor(path[path.length - 1]!, facing ?? defaultFacing(s, f, path)) : null;

/** The hex a large figure's tail stands on after walking `path`, before it pivots to its facing. */
export const walkedTail = (f: Figure, path: readonly Hex[]): Hex => (path.length >= 2 ? path[path.length - 2]! : f.hex);

/**
 * A large figure only stands where its two hexes are the same height: it may straddle a rise while it moves, but it
 * never stops (or starts the game) half on one level and half on another.
 */
export const isLevel = (s: GameState, head: Hex, tail: Hex): boolean => heightAt(s, head) === heightAt(s, tail);

/**
 * What moving the figure to `destination` would do, without doing it: the path the rules walk, its move cost, and the
 * disengage strikers in roll order (one entry per strike). Null if the hex can't be reached.
 */
export function preview(s: GameState, figureId: number, destination: Hex, useLeap: boolean, facing: number | null = null): MovePreview | null {
  const path = reachable(s, figureId, useLeap, facing).get(hexKey(destination));
  if (path === undefined) return null;
  const f = s.figures.get(figureId)!;
  if (facing !== null && !landingFacings(s, f, destination).includes(facing)) return null;
  const card = cardOf(s, f);
  if (flies(card)) {
    const flownTail = landedTail(s, f, path, facing);
    return {
      figureId, destination, useLeap: false, path, cost: path.length,
      strikers: ignoresDisengage(card) ? [] : takeOffStrikers(s, f, destination, flownTail),
      endsOnLava: burns(s, f, destination) || (flownTail !== null && burns(s, f, flownTail)),
      fallDice: 0,
    };
  }
  const ignores = ignoresDisengage(card);
  let cost = 0, steepest = 0, falls = 0;
  const strikers: number[] = [];
  let at = f.hex;
  let tail = f.tail;
  for (const step of path) {
    const sc = stepCost(heightAt(s, at), heightAt(s, step));
    cost += sc;
    steepest = Math.max(steepest, sc - 1);
    if (!ignores) strikers.push(...disengageStrikers(s, f, footprintAt(at, tail), footprintAt(step, tail === null ? null : at)));
    falls += fallDice(heightAt(s, at), heightAt(s, step));
    if (tail !== null) tail = at;
    at = step;
  }
  if (useLeap) cost -= steepest; // the one leap step ignores climb cost; it is always the steepest
  const endTail = isLarge(f) ? tailFor(destination, facing ?? defaultFacing(s, f, path)) : null;
  if (endTail !== null && tail !== null && !hexEq(endTail, tail) && !ignores)
    strikers.push(...disengageStrikers(s, f, footprintAt(destination, tail), footprintAt(destination, endTail)));
  const lava = burns(s, f, destination) || (endTail !== null && burns(s, f, endTail));
  return { figureId, destination, useLeap, path, cost, strikers, endsOnLava: lava, fallDice: falls };
}
