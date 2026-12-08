// Ported from src/Tactics.Rules/GameState.cs (Figure, Unit, PlayerSlot, Phase, Activation, GameState and their members).
// The C# members become free functions taking the state (or figure) first. Every iteration over figures goes through
// `sortedById`, which matches the enumeration order of C#'s ImmutableDictionary<int, Figure> (see PORT-NOTES.md).
import { type Board, type CofferFace, type PlayerId, type TeamId, tileAt } from './board';
import { ORDERS_PER_ROUND } from './constants';
import { type Hex, distance, hexEq, hexKey } from './hex';
import type { MatchRules } from './matchRules';
import type { Rng } from './rng';
import type { UnitCard } from './unitCard';
import { sortedById } from './util';

/**
 * A figure on the board. A large figure (a card of size 2) also stands on `tail`, a hex beside `hex` (its head): its
 * footprint is both. `facing` is an index into DIRECTIONS; a large figure's tail is always the hex directly behind its head.
 */
export type Figure = {
  readonly id: number;
  readonly unitId: string;
  readonly hex: Hex;
  readonly wounds: number;
  /** The second hex of a large figure; null for a figure on one hex. */
  readonly tail: Hex | null;
  readonly facing: number;
};

/** C# `new Figure(id, unitId, hex, wounds) { Tail, Facing }`. */
export function figure(id: number, unitId: string, hex: Hex, wounds: number, tail: Hex | null = null, facing = 0): Figure {
  return { id, unitId, hex, wounds, tail, facing };
}

export const isLarge = (f: Figure): boolean => f.tail !== null;

/** Every hex the figure stands on: its head, then its tail if it has one. */
export const footprint = (f: Figure): readonly Hex[] => (f.tail !== null ? [f.hex, f.tail] : [f.hex]);

export const standsOn = (f: Figure, h: Hex): boolean => hexEq(h, f.hex) || (f.tail !== null && hexEq(h, f.tail));

/** Hexes from the nearer of the figure's hexes to `h` (C# `Figure.DistanceTo(Hex)`). */
export const figureDistanceToHex = (f: Figure, h: Hex): number =>
  f.tail !== null ? Math.min(distance(f.hex, h), distance(f.tail, h)) : distance(f.hex, h);

/** Hexes between the nearest pair of the two figures' hexes (C# `Figure.DistanceTo(Figure)`). */
export const figureDistance = (f: Figure, other: Figure): number =>
  other.tail !== null
    ? Math.min(figureDistanceToHex(f, other.hex), figureDistanceToHex(f, other.tail))
    : figureDistanceToHex(f, other.hex);

/** A unit instance: one card owned by one player, with 1 or more figures. `id` is "{seat}:{cardId}". */
export type Unit = { readonly id: string; readonly cardId: string; readonly owner: PlayerId; readonly figureIds: readonly number[] };

export type PlayerSlot = { readonly id: PlayerId; readonly team: TeamId; readonly armyId: string; readonly startZone: number };

export type Phase = 'AssignOrders' | 'Turns' | 'GameOver';

export type Shot = { readonly attackerId: number; readonly targetId: number };

/**
 * The unit acting now. `attacked` holds every figure that has attacked at least once; `shots` lists every attack in
 * order, as (attacker, target), for figures that may attack more than once.
 */
export type Activation = {
  readonly unitId: string;
  readonly moved: ReadonlySet<number>;
  readonly attacked: ReadonlySet<number>;
  readonly attackedTargets: ReadonlySet<number>;
  readonly shots: readonly Shot[];
  readonly specials: ReadonlySet<number>;
};

/** C# `Activation.Start`. */
export function startActivation(unitId: string): Activation {
  return { unitId, moved: new Set(), attacked: new Set(), attackedTargets: new Set(), shots: [], specials: new Set() };
}

/**
 * The whole game, immutable (never mutate; copy maps and arrays). Destroyed figures are removed from `figures`.
 * `coffers` is keyed by `hexKey`. `orders`, `revealedCount` and `feints` are keyed by player id.
 */
export type GameState = {
  readonly board: Board;
  readonly cards: ReadonlyMap<string, UnitCard>;
  readonly units: ReadonlyMap<string, Unit>;
  readonly figures: ReadonlyMap<number, Figure>;
  readonly round: number;
  readonly phase: Phase;
  readonly orders: ReadonlyMap<PlayerId, readonly string[]>;
  readonly revealedCount: ReadonlyMap<PlayerId, number>;
  readonly players: readonly PlayerSlot[];
  readonly turnOrder: readonly PlayerId[];
  readonly turnIndex: number;
  readonly current: Activation | null;
  readonly rng: Rng;
  readonly winningTeam: TeamId | null;
  readonly isDraw: boolean;
  /** The rules this match is played under: its round limit, army points and draft style. */
  readonly rules: MatchRules;
  /** Each player's Feint marker this round, if they placed one. */
  readonly feints: ReadonlyMap<PlayerId, string>;
  /** The sealed coffers not yet opened, by `hexKey`, and what each holds. */
  readonly coffers: ReadonlyMap<string, CofferFace>;
};

export const playerCount = (s: GameState): number => s.players.length;

/** Turns this round: every player in `turnOrder` takes one turn per Order marker. */
export const turnsPerRound = (s: GameState): number => s.turnOrder.length * ORDERS_PER_ROUND;

export const activePlayer = (s: GameState): PlayerId => s.turnOrder[s.turnIndex % s.turnOrder.length]!;

export const activeOrderIndex = (s: GameState): number => Math.trunc(s.turnIndex / s.turnOrder.length);

export const playerSlot = (s: GameState, p: PlayerId): PlayerSlot => s.players[p]!;

export const teamOf = (s: GameState, p: PlayerId): TeamId => playerSlot(s, p).team;

export const areEnemies = (s: GameState, a: PlayerId, b: PlayerId): boolean => teamOf(s, a) !== teamOf(s, b);

export const heightAt = (s: GameState, h: Hex): number => tileAt(s.board, h)?.height ?? 0;

/** The lowest-id figure standing on the hex (C# `FirstOrDefault` over the id-ordered dictionary), or null. */
export function figureAt(s: GameState, h: Hex): Figure | null {
  return figureIndex(s.figures).get(hexKey(h)) ?? null;
}

const indexCache = new WeakMap<ReadonlyMap<number, Figure>, ReadonlyMap<string, Figure>>();

/** hexKey to figure over head and tail hexes. Built in ascending id order without overwriting, so the lowest id wins. */
function figureIndex(figures: ReadonlyMap<number, Figure>): ReadonlyMap<string, Figure> {
  let idx = indexCache.get(figures);
  if (idx === undefined) {
    const m = new Map<string, Figure>();
    for (const f of sortedById(figures)) {
      for (const h of f.tail !== null ? [f.hex, f.tail] : [f.hex]) {
        const k = hexKey(h);
        if (!m.has(k)) m.set(k, f);
      }
    }
    idx = m;
    indexCache.set(figures, idx);
  }
  return idx;
}

/** A figure's height: the higher of its hexes for a large figure. */
export const heightOf = (s: GameState, f: Figure): number =>
  f.tail !== null ? Math.max(heightAt(s, f.hex), heightAt(s, f.tail)) : heightAt(s, f.hex);

export const cardOf = (s: GameState, f: Figure): UnitCard => s.cards.get(s.units.get(f.unitId)!.cardId)!;

export const ownerOf = (s: GameState, f: Figure): PlayerId => s.units.get(f.unitId)!.owner;

/** A player's living figures, in ascending id order. */
export const livingFigures = (s: GameState, p: PlayerId): Figure[] =>
  sortedById(s.figures).filter((f) => s.units.get(f.unitId)!.owner === p);

/** A unit's living figures, in the unit's own figure order. */
export const livingFiguresOfUnit = (s: GameState, u: Unit): Figure[] =>
  u.figureIds.filter((id) => s.figures.has(id)).map((id) => s.figures.get(id)!);

export const isEliminated = (s: GameState, p: PlayerId): boolean => livingFigures(s, p).length === 0;

export const remainingLife = (s: GameState, p: PlayerId): number =>
  livingFigures(s, p).reduce((sum, f) => sum + cardOf(s, f).life - f.wounds, 0);

export const remainingLifeOfTeam = (s: GameState, t: TeamId): number =>
  s.players.filter((x) => x.team === t).reduce((sum, x) => sum + remainingLife(s, x.id), 0);

/** The distinct teams that still have a living figure, in player order. */
export const teamsStanding = (s: GameState): TeamId[] => [
  ...new Set(s.players.filter((x) => !isEliminated(s, x.id)).map((x) => x.team)),
];
