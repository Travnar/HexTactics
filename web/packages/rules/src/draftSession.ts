// Ported from src/Tactics.Rules/DraftSession.cs. The turn draft for "one per match": seats take turns picking one card
// each, and a card picked is gone for everyone. The pick order is a seeded shuffle of the seats, run back and forth
// (1, 2 ... N, N ... 2, 1, 1, 2 ...), skipping seats that have passed. A seat with nothing it can still take passes
// automatically. The draft ends when every seat has passed. Pure and deterministic. Sessions are never mutated.
import { draftCost, draftFigures } from './draft';
import { ArgumentException } from './errors';
import { type MatchRules, validateMatchRules } from './matchRules';
import { nextInt, rng } from './rng';
import { type UnitCard, cardHexes } from './unitCard';

/** A seat in a turn draft and how many start-zone hexes it has. */
export type DraftSeat = { readonly seat: number; readonly zoneSize: number };

/** One turn of a turn draft: a seat took `cardId`, or passed (null), by choice or automatically. */
export type DraftAction = { readonly seat: number; readonly cardId: string | null };

/** The commands a seat can send during the draft (the Tactics.Net messages DraftPick and DraftPass). */
export type DraftPick = { readonly type: 'DraftPick'; readonly seat: number; readonly cardId: string };
export type DraftPass = { readonly type: 'DraftPass'; readonly seat: number };
export type DraftCommand = DraftPick | DraftPass;

export type DraftSession = {
  /** The card pool the draft picks from. */
  readonly cards: ReadonlyMap<string, UnitCard>;
  readonly rules: MatchRules;
  readonly seed: bigint;
  readonly seats: readonly DraftSeat[];
  /** The shuffled seat order the back-and-forth sequence runs over (seat numbers). */
  readonly order: readonly number[];
  readonly log: readonly DraftAction[];
  /** Every card picked so far, and the seat that took it. */
  readonly taken: ReadonlyMap<string, number>;
  readonly picks: ReadonlyMap<number, readonly string[]>;
  readonly passed: ReadonlySet<number>;
  /** Position in the back-and-forth sequence of the seat whose turn it is. */
  readonly position: number;
};

export type DraftResult = { readonly session: DraftSession; readonly error: string | null };

export const draftDone = (s: DraftSession): boolean => s.passed.size === s.seats.length;

function seatAt(s: DraftSession, position: number): number {
  const n = s.order.length;
  const round = Math.floor(position / n);
  const i = position % n;
  return s.order[round % 2 === 0 ? i : n - 1 - i] as number;
}

/** The seat whose pick it is, or null when the draft is over. */
export const draftTurn = (s: DraftSession): number | null => (draftDone(s) ? null : seatAt(s, s.position));

export const picksOf = (s: DraftSession, seat: number): readonly string[] => s.picks.get(seat) ?? [];

export const hasPassed = (s: DraftSession, seat: number): boolean => s.passed.has(seat);

export const pointsLeft = (s: DraftSession, seat: number): number => s.rules.armyPoints - draftCost(s.cards, picksOf(s, seat));

function zoneOf(s: DraftSession, seat: number): number {
  const found = s.seats.find((x) => x.seat === seat);
  if (found === undefined) throw new RangeError('Sequence contains no matching element');
  return found.zoneSize;
}

export const zoneLeft = (s: DraftSession, seat: number): number => zoneOf(s, seat) - draftFigures(s.cards, picksOf(s, seat));

/** The cards still in no army that fit the seat's points and start zone, in card-id order. */
export function draftOptions(s: DraftSession, seat: number): string[] {
  const points = pointsLeft(s, seat);
  const zone = zoneLeft(s, seat);
  return [...s.cards.values()]
    .filter((c) => !s.taken.has(c.id) && c.points <= points && cardHexes(c) <= zone)
    .map((c) => c.id)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Why a turn draft can't start with these seats, or null if it can. */
export function whyCannotStartDraft(
  cards: ReadonlyMap<string, UnitCard>,
  rules: MatchRules,
  seats: readonly DraftSeat[],
): string | null {
  const bad = validateMatchRules(rules);
  if (bad !== null) return bad;
  if (seats.length < 2) return 'A turn draft needs at least two players.';
  if (new Set(seats.map((x) => x.seat)).size !== seats.length) return 'Each seat can draft only once.';
  for (const seat of seats)
    if (![...cards.values()].some((c) => c.points <= rules.armyPoints && cardHexes(c) <= seat.zoneSize))
      return `No card fits ${rules.armyPoints} points and a start zone of ${seat.zoneSize}.`;
  return null;
}

const withState = (s: DraftSession, p: Partial<DraftSession>): DraftSession => ({ ...s, ...p });

function passNow(s: DraftSession, seat: number): DraftSession {
  return withState(s, { log: [...s.log, { seat, cardId: null }], passed: new Set(s.passed).add(seat) });
}

/** Moves the turn to the next seat in the sequence that hasn't passed. */
function advance(s: DraftSession): DraftSession {
  if (draftDone(s)) return s;
  let p = s.position + 1;
  while (s.passed.has(seatAt(s, p))) p++;
  return withState(s, { position: p });
}

/** While the seat whose turn it is has nothing it can take, it passes. */
function autoPass(start: DraftSession): DraftSession {
  let s = start;
  while (!draftDone(s) && draftOptions(s, draftTurn(s) as number).length === 0) s = advance(passNow(s, draftTurn(s) as number));
  return s;
}

/** Starts a draft: the seat order is a seeded shuffle. Throws `ArgumentException` if it can't start. */
export function startDraft(
  cards: ReadonlyMap<string, UnitCard>,
  rules: MatchRules,
  seats: readonly DraftSeat[],
  seed: bigint,
): DraftSession {
  const why = whyCannotStartDraft(cards, rules, seats);
  if (why !== null) throw new ArgumentException(why);
  const order = seats.map((x) => x.seat);
  let r = rng(seed);
  for (let i = order.length - 1; i > 0; i--) {
    const [j, next] = nextInt(r, i + 1);
    r = next;
    const t = order[i] as number;
    order[i] = order[j] as number;
    order[j] = t;
  }
  return autoPass({
    cards, rules, seed, seats: [...seats], order, log: [], taken: new Map(), picks: new Map(), passed: new Set(), position: 0,
  });
}

export function draftPick(s: DraftSession, seat: number, cardId: string): DraftResult {
  if (draftDone(s)) return { session: s, error: 'The draft is over.' };
  if (draftTurn(s) !== seat) return { session: s, error: "It isn't your pick." };
  const card = s.cards.get(cardId);
  if (card === undefined) return { session: s, error: 'Unknown card.' };
  if (s.taken.has(cardId)) return { session: s, error: `${card.name} is already taken.` };
  if (card.points > pointsLeft(s, seat) || cardHexes(card) > zoneLeft(s, seat))
    return { session: s, error: `${card.name} doesn't fit your points or start zone.` };
  const next = withState(s, {
    log: [...s.log, { seat, cardId }],
    picks: new Map(s.picks).set(seat, [...picksOf(s, seat), cardId]),
    taken: new Map(s.taken).set(cardId, seat),
  });
  return { session: autoPass(advance(next)), error: null };
}

export function draftPass(s: DraftSession, seat: number): DraftResult {
  if (draftDone(s)) return { session: s, error: 'The draft is over.' };
  if (draftTurn(s) !== seat) return { session: s, error: "It isn't your pick." };
  if (picksOf(s, seat).length === 0) return { session: s, error: 'Pick at least one unit before you pass.' };
  return { session: autoPass(advance(passNow(s, seat))), error: null };
}

/** Applies a pick or pass command. A refused command returns the same session and the reason. */
export function draftApply(s: DraftSession, cmd: DraftCommand): DraftResult {
  return cmd.type === 'DraftPick' ? draftPick(s, cmd.seat, cmd.cardId) : draftPass(s, cmd.seat);
}

/** A draft rebuilt from its start and its log (automatic passes included); throws if the log doesn't replay. */
export function replayDraft(
  cards: ReadonlyMap<string, UnitCard>,
  rules: MatchRules,
  seats: readonly DraftSeat[],
  seed: bigint,
  log: Iterable<DraftAction>,
): DraftSession {
  let s = startDraft(cards, rules, seats, seed);
  for (const a of log) {
    const { session: next, error } = a.cardId === null ? draftPass(s, a.seat) : draftPick(s, a.seat, a.cardId);
    if (error !== null && !(a.cardId === null && hasPassed(s, a.seat))) throw new ArgumentException(`The draft log doesn't replay: ${error}`);
    if (error === null) s = next;
  }
  return s;
}
