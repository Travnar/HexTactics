// Ported from src/Tactics.Net/Lobby.cs. The lobby before (and between) online matches: the map, the seats, who sits
// where, teams, armies and who is ready. It is plain readonly data (so it survives the wire codec unchanged); each C#
// method is a function taking the lobby first. A change returns the new lobby and null, or the old lobby and why the
// change isn't allowed. Start zones go to seats in seat order, skipping closed seats. Pure: no Node or browser APIs.
import {
  type DraftSeat,
  type DraftSession,
  type MatchRules,
  type UnitCard,
  DEFAULT_MATCH_RULES,
  MAX_PLAYERS,
  draftDone,
  draftPass,
  draftPick,
  loadBoard,
  picksOf,
  startDraft,
  validateDraft,
  validateMatchRules,
  whyCannotStartDraft,
} from '@shackle/rules';

/** What sits in a lobby seat. */
export type SeatKind = 'Open' | 'Human' | 'Computer' | 'Closed';

/**
 * One seat of the lobby. `peer` is the connection of the human sitting there. `away`: during a match, the human dropped
 * out or left, and the computer plays the seat until they rejoin.
 */
export type Seat = {
  readonly index: number;
  readonly kind: SeatKind;
  readonly name: string | null;
  readonly peer: number | null;
  readonly team: number;
  readonly army: readonly string[];
  readonly ready: boolean;
  readonly away: boolean;
};

export type Lobby = {
  readonly mapId: string;
  readonly mapName: string;
  readonly boardJson: string;
  /** The size of each start zone of the map. */
  readonly zoneSizes: readonly number[];
  readonly armiesShown: boolean;
  readonly seats: readonly Seat[];
  /** The match's rules, which the host sets. */
  readonly rules: MatchRules;
  /**
   * Under one per match, the turn draft: null until the host starts it, then running, then done (every seat's army is
   * set from its picks). Changing the rules, the map or the seats cancels it, and every army with it.
   */
  readonly turnDraft: DraftSession | null;
};

/** A lobby as one player sees it (see `viewFor`): never mistaken for the host's own. */
export type LobbyView = { readonly lobby: Lobby };

/** A lobby change: the new lobby and null, or the old lobby and why the change isn't allowed. */
export type LobbyResult = readonly [Lobby, string | null];

type Cards = ReadonlyMap<string, UnitCard>;

/** The peer of the host in the C# lobby (Protocol.HostPeer). */
export const HOST_PEER = 1;

const DRAFT_FIRST = 'Draft the armies first.';

const zonesOf = (boardJson: string): number[] => loadBoard(boardJson).startZones.map((z) => z.length);

const isOccupied = (s: Seat): boolean => s.kind === 'Human' || s.kind === 'Computer';

export const startZones = (l: Lobby): number => l.zoneSizes.length;

export function create(hostName: string, mapId: string, mapName: string, boardJson: string): Lobby {
  const seats: Seat[] = [];
  for (let i = 0; i < MAX_PLAYERS; i++)
    seats.push({
      index: i,
      kind: i === 0 ? 'Human' : i === 1 ? 'Open' : 'Closed',
      name: i === 0 ? hostName.trim() : null,
      peer: i === 0 ? HOST_PEER : null,
      team: i,
      army: [],
      ready: false,
      away: false,
    });
  return { mapId, mapName, boardJson, zoneSizes: zonesOf(boardJson), armiesShown: false, seats, rules: DEFAULT_MATCH_RULES, turnDraft: null };
}

/** The seat `peer` sits in, or null. */
export const seatOf = (l: Lobby, peer: number): number | null => l.seats.find((s) => s.peer === peer)?.index ?? null;

/** The start zone of a seat: its place among the seats that aren't closed; null for a closed seat. */
export function zoneOf(l: Lobby, seat: number): number | null {
  const s = l.seats[seat];
  if (s === undefined || s.kind === 'Closed') return null;
  return l.seats.slice(0, seat).filter((x) => x.kind !== 'Closed').length;
}

const ok = (l: Lobby): LobbyResult => [l, null];
const refuse = (l: Lobby, why: string): LobbyResult => [l, why];
const NO_SEAT = 'No such seat.';

/** The seat with `s` put in its place. */
export const replace = (l: Lobby, s: Seat): Lobby => ({ ...l, seats: l.seats.map((x) => (x.index === s.index ? s : x)) });

const mapSeats = (l: Lobby, f: (s: Seat) => Seat): Lobby => ({ ...l, seats: l.seats.map(f) });

const clearReady = (l: Lobby): Lobby => mapSeats(l, (s) => ({ ...s, ready: false }));

const emptied = (s: Seat): Seat => ({ ...s, kind: 'Open', name: null, peer: null, army: [], ready: false, away: false });

/** Ends the turn draft, running or done: every army clears and the draft goes back to not started. */
export const cancelTurnDraft = (l: Lobby): Lobby => ({ ...mapSeats(l, (s) => ({ ...s, army: [], ready: false })), turnDraft: null });

const cancelled = (l: Lobby): Lobby => (l.turnDraft === null ? l : cancelTurnDraft(l));

export function join(l: Lobby, name: string, peer: number): LobbyResult {
  return seatAt(l, name, peer, l.seats.find((s) => s.kind === 'Open'), 'The lobby is full.');
}

/**
 * [web] Someone in the room without a seat (they came in to watch a match) sits down in the open seat they chose: the
 * same checks and outcome as `join`, in that seat rather than the first open one.
 */
export function seatNewcomer(l: Lobby, peer: number, name: string, seat: number): LobbyResult {
  if (seatOf(l, peer) !== null) return refuse(l, 'You already have a seat.');
  const target = l.seats[seat];
  return seatAt(l, name, peer, target?.kind === 'Open' ? target : undefined, 'That seat is taken.');
}

/** A newcomer called `name` sits in `open` (undefined: there is no such seat, and `none` says why). */
function seatAt(l: Lobby, name: string, peer: number, open: Seat | undefined, none: string): LobbyResult {
  name = name.trim();
  if (name.length === 0) return refuse(l, 'Enter a name first.');
  const lower = name.toLowerCase(); // approximates the C# OrdinalIgnoreCase
  if (l.seats.some((s) => s.kind === 'Human' && s.name !== null && s.name.toLowerCase() === lower))
    return refuse(l, `Someone in the lobby is already called ${name}.`);
  if (open === undefined) return refuse(l, none);
  return ok(cancelled(replace(l, { ...open, kind: 'Human', name, peer, army: [], ready: false, away: false })));
}

/** A player leaves the lobby: their seat opens again (and a turn draft is cancelled). */
export function leave(l: Lobby, peer: number): LobbyResult {
  const i = seatOf(l, peer);
  return i === null ? ok(l) : ok(cancelled(replace(l, emptied(l.seats[i] as Seat))));
}

/** A player moves to another open seat, keeping their army but not their Ready. */
export function takeSeat(l: Lobby, peer: number, seat: number): LobbyResult {
  const from = seatOf(l, peer);
  if (from === null) return refuse(l, "You aren't in the lobby.");
  const target = l.seats[seat];
  if (target === undefined || target.kind !== 'Open') return refuse(l, 'That seat is taken.');
  const me = l.seats[from] as Seat;
  const moved = replace(replace(l, emptied(me)), { ...target, kind: 'Human', name: me.name, peer, army: me.army, ready: false });
  return ok(cancelled(clearReady(moved)));
}

export function setMap(l: Lobby, mapId: string, mapName: string, boardJson: string): LobbyResult {
  return ok(cancelled(clearReady({ ...l, mapId, mapName, boardJson, zoneSizes: zonesOf(boardJson) })));
}

export const setArmiesShown = (l: Lobby, shown: boolean): LobbyResult => ok(clearReady({ ...l, armiesShown: shown }));

/**
 * The host opens, closes or gives a seat to the computer. Seats shift start zones, so every Ready clears. `hostSeat` is
 * the seat that can't be changed (the host's, seat 0 unless the server says otherwise).
 */
export function setKind(l: Lobby, seat: number, kind: SeatKind, hostSeat = 0): LobbyResult {
  if (seat === hostSeat) return refuse(l, "That's the host's seat.");
  if (kind === 'Human') return refuse(l, 'A player takes a seat by joining.');
  const s = l.seats[seat];
  if (s === undefined) return refuse(l, NO_SEAT);
  if (s.kind === 'Human') return refuse(l, `${s.name} sits there.`);
  const changed: Seat =
    kind === 'Computer'
      ? { ...s, kind, name: 'Computer', peer: null, army: s.kind === 'Computer' ? s.army : [], ready: false }
      : { ...emptied(s), kind };
  return ok(cancelled(clearReady(replace(l, changed))));
}

export function setTeam(l: Lobby, seat: number, team: number): LobbyResult {
  if (team < 0 || team >= MAX_PLAYERS) return refuse(l, 'Teams are 1 to 8.');
  const s = l.seats[seat];
  return s === undefined ? refuse(l, NO_SEAT) : ok(replace(l, { ...s, team }));
}

/**
 * The host changes the match's rules. Every Ready clears; armies stay, though one that no longer fits can't be readied
 * until it's fixed. Switching to one per match clears every army, since those are drafted in turns.
 */
export function setRules(l: Lobby, rules: MatchRules): LobbyResult {
  const bad = validateMatchRules(rules);
  if (bad !== null) return refuse(l, bad);
  let next: Lobby = { ...l, rules };
  if (rules.draftStyle === 'OnePerMatch' && l.rules.draftStyle !== 'OnePerMatch') next = mapSeats(next, (s) => ({ ...s, army: [] }));
  return ok(cancelled(clearReady(next)));
}

/**
 * The host starts the turn draft (one per match, every seat settled): seats in seat order, each with its start zone's
 * size. Every army clears.
 */
export function startTurnDraft(l: Lobby, cards: Cards, seed: bigint): LobbyResult {
  if (l.rules.draftStyle !== 'OnePerMatch') return refuse(l, "The draft style isn't one per match.");
  if (l.turnDraft !== null && !draftDone(l.turnDraft)) return refuse(l, 'The draft is already running.');
  if (l.seats.some((s) => s.kind === 'Open')) return refuse(l, 'Fill or close the open seats.');
  const seats: DraftSeat[] = [];
  for (const s of l.seats.filter(isOccupied)) {
    const zone = zoneOf(l, s.index);
    if (zone === null || zone >= startZones(l)) return refuse(l, `${l.mapName} has only ${startZones(l)} start zones.`);
    seats.push({ seat: s.index, zoneSize: l.zoneSizes[zone] as number });
  }
  const why = whyCannotStartDraft(cards, l.rules, seats);
  if (why !== null) return refuse(l, why);
  const cleared = mapSeats(l, (s) => ({ ...s, army: [], ready: false }));
  return ok({ ...cleared, turnDraft: startDraft(cards, l.rules, seats, seed) });
}

function afterDraft(l: Lobby, r: { readonly session: DraftSession; readonly error: string | null }, cards: Cards): LobbyResult {
  if (r.error !== null) return refuse(l, r.error);
  const next: Lobby = { ...l, turnDraft: r.session };
  if (!draftDone(r.session)) return ok(next);
  const order = [...cards.keys()]; // card-list order, the order figures deploy in
  const byOrder = (a: string, b: string): number => order.indexOf(a) - order.indexOf(b);
  return ok(mapSeats(next, (s) => (isOccupied(s) ? { ...s, army: [...picksOf(r.session, s.index)].sort(byOrder), ready: false } : s)));
}

/** A seat picks a card on its turn. When the draft ends, every seat's army is set from its picks. */
export function turnDraftPick(l: Lobby, seat: number, cardId: string, cards: Cards): LobbyResult {
  const d = l.turnDraft;
  return d === null || draftDone(d) ? refuse(l, 'No draft is running.') : afterDraft(l, draftPick(d, seat, cardId), cards);
}

/** A seat is done drafting. */
export function turnDraftPass(l: Lobby, seat: number, cards: Cards): LobbyResult {
  const d = l.turnDraft;
  return d === null || draftDone(d) ? refuse(l, 'No draft is running.') : afterDraft(l, draftPass(d, seat), cards);
}

/** A seat's army, checked as the draft screen checks it against the seat's start zone. */
function armyProblem(l: Lobby, seat: number, ids: readonly string[], cards: Cards): string | null {
  const zone = zoneOf(l, seat);
  if (zone === null) return 'That seat is closed.';
  if (zone >= startZones(l)) return `${l.mapName} has only ${startZones(l)} start zones.`;
  return validateDraft(cards, ids, l.rules.armyPoints, l.zoneSizes[zone] as number, l.rules.draftStyle);
}

/** A seat's army, checked against the seat's start zone. Clears its Ready. */
export function setArmy(l: Lobby, seat: number, ids: readonly string[], cards: Cards): LobbyResult {
  if (l.rules.draftStyle === 'OnePerMatch') return refuse(l, 'Under one per match, armies are drafted in turns.');
  const s = l.seats[seat];
  if (s === undefined) return refuse(l, NO_SEAT);
  const reason = armyProblem(l, seat, ids, cards);
  if (reason !== null) return refuse(l, reason);
  return ok(replace(l, { ...s, army: [...ids], ready: false }));
}

/** Readying needs an army that fits the current rules (they may have changed since it was drafted). */
export function setReady(l: Lobby, seat: number, ready: boolean, cards: Cards): LobbyResult {
  const s = l.seats[seat];
  if (s === undefined) return refuse(l, NO_SEAT);
  if (!ready) return ok(replace(l, { ...s, ready: false }));
  if (l.rules.draftStyle === 'OnePerMatch' && !(l.turnDraft !== null && draftDone(l.turnDraft))) return refuse(l, DRAFT_FIRST);
  if (s.army.length === 0) return refuse(l, 'Draft an army first.');
  const reason = armyProblem(l, seat, s.army, cards);
  if (reason !== null) return refuse(l, reason);
  return ok(replace(l, { ...s, ready: true }));
}

/**
 * Why the match can't start yet, or null if it can. Given the cards, it also checks every army against the current
 * rules, for computer seats, which never ready.
 */
export function whyNotStart(l: Lobby, cards?: Cards): string | null {
  if (l.seats.some((s) => s.kind === 'Open')) return 'Fill or close the open seats.';
  const occupied = l.seats.filter(isOccupied);
  if (occupied.length > startZones(l)) return `${l.mapName} has only ${startZones(l)} start zones.`;
  if (new Set(occupied.map((s) => s.team)).size < 2) return 'At least two teams are needed.';
  if (l.rules.draftStyle === 'OnePerMatch' && !(l.turnDraft !== null && draftDone(l.turnDraft))) return DRAFT_FIRST;
  const waiting = occupied.find((s) => s.kind === 'Human' && !s.ready);
  if (waiting !== undefined) return `${waiting.name} isn't ready.`;
  if (cards !== undefined)
    for (const s of occupied) {
      const why = s.army.length === 0 ? 'Draft an army first.' : armyProblem(l, s.index, s.army, cards);
      if (why !== null) return `${s.name}: ${why}`;
    }
  return null;
}

/** The lobby as `seat` may see it: other seats' armies are blank unless armies are shown. */
export function viewFor(l: Lobby, seat: number): LobbyView {
  // Unlike C#, where lockstep clients needed the turn draft's seed, a view never carries it: the server holds the draft.
  const base: Lobby = l.turnDraft === null ? l : { ...l, turnDraft: { ...l.turnDraft, seed: 0n } };
  return { lobby: l.armiesShown || l.rules.draftStyle === 'OnePerMatch' ? base : mapSeats(base, (s) => (s.index === seat ? s : { ...s, army: [] })) };
}
