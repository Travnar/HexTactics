// One room: its code, its lobby and the browsers in it. Every lobby change goes through the lobby package; after each
// one, every member gets its own `room` message, built from `lobby.viewFor` for its seat.
import * as lobby from '@shackle/lobby';
import type { LobbyAction, OnlineServerMessage, RoomInfo } from '@shackle/protocol';
import { findMap, loadGameData } from './data';

export const NOT_HOST = 'Only the host can do that.';
export const KICKED = 'The host removed you from the lobby.';
export const BLOCKED = "You can't join this room.";
export const NOT_A_PLAYER = 'Only a player can be removed.';
export const KICK_IN_MATCH = 'Not during a match.';
export const NO_START_YET = "A match can't be started yet.";
const NO_SEAT = 'No such seat.';
const NO_MAP = 'No map has that id.';
const NOT_UNDERSTOOD = "That message wasn't understood.";
const NOT_IN_LOBBY = "You aren't in the lobby.";

/**
 * One connected browser in a room. `id` is per connection and is the lobby's `peer`. `token` is the browser's own
 * random id: it identifies a returning player and is never sent to anyone.
 */
export type Member = {
  readonly id: number;
  readonly name: string;
  readonly token: string;
  send(m: OnlineServerMessage): void;
  /** Says goodbye with this reason and closes the connection. */
  goodbye(reason: string): void;
};

/** A random 64-bit seed (for the turn draft). */
function randomSeed(): bigint {
  return crypto.getRandomValues(new BigUint64Array(1))[0] as bigint;
}

export class Room {
  /** The browsers connected to the room, in the order they came in. */
  readonly members: Member[] = [];
  /** When the room last had nobody connected (null while someone is). */
  private emptySince: number | null = null;
  /** The browser ids (tokens) the host removed: they can't join this room again, whatever it is called. */
  private readonly blocked = new Set<string>();
  /** The member who is the host: the creator, then whoever the host's leaving hands it to. */
  private hostId: number | null = null;
  private current: lobby.Lobby;
  private link: string;

  /** `renew` gives the room a fresh code (the registry knows the codes in use); null means the room can't. */
  constructor(
    code: string,
    initial: lobby.Lobby,
    private readonly now: () => number,
    private readonly renew: ((room: Room) => string) | null = null,
  ) {
    this.current = initial;
    this.link = code;
  }

  /** The room's code (it changes with a new link). */
  get code(): string {
    return this.link;
  }

  /** Called by the registry when it re-keys the room. */
  setCode(code: string): void {
    this.link = code;
  }

  /** The lobby, read only: every change goes through `apply`, which broadcasts it. */
  get lobby(): lobby.Lobby {
    return this.current;
  }

  /** Whether the browser with this token was removed from the room. */
  isBlocked(token: string): boolean {
    return this.blocked.has(token);
  }

  /** Whether a match is being played. Rooms enter matches from Task 5 on. */
  get inMatch(): boolean {
    return false;
  }

  /**
   * The host's lobby seat. The host stays host until they leave or drop out; then it is the lowest-indexed seat held by
   * a connected human (0 if there is none, which only happens while the room is about to go).
   */
  get hostSeat(): number {
    const host = this.hostId === null ? null : lobby.seatOf(this.current, this.hostId);
    return host ?? this.lowestConnectedSeat()?.index ?? 0;
  }

  /** Whether `m` is the host. */
  isHost(m: Member): boolean {
    return this.hostId === m.id;
  }

  /** The creator joins as the lobby's seat-0 host. */
  seatHost(m: Member): void {
    const seat0 = this.current.seats[0] as lobby.Seat;
    this.current = lobby.replace(this.current, { ...seat0, peer: m.id });
    this.hostId = m.id;
    this.attach(m);
    this.broadcast();
  }

  /** A browser joins the lobby: null and a broadcast, or the lobby's reason (and nothing changes). */
  join(m: Member): string | null {
    const [next, why] = lobby.join(this.current, m.name, m.id);
    if (why !== null) return why;
    this.current = next;
    this.attach(m);
    this.electHost();
    this.broadcast();
    return null;
  }

  /** A member leaves (by message, or its socket closed in the lobby): its seat opens again. */
  leave(m: Member): void {
    if (!this.members.includes(m)) return;
    this.detach(m);
    this.current = lobby.leave(this.current, m.id)[0];
    this.broadcast();
  }

  /** A member's connection is gone but the room keeps its seat (mid-match, Task 7). */
  detach(m: Member): void {
    const i = this.members.indexOf(m);
    if (i >= 0) this.members.splice(i, 1);
    if (this.members.length === 0) this.emptySince ??= this.now();
    this.electHost();
  }

  /** Whether any human still holds a lobby seat; a room without one is deleted. */
  get hasHumans(): boolean {
    return this.current.seats.some((s) => s.kind === 'Human');
  }

  /** Whether the room has had nobody connected for at least `ms`. */
  idleFor(ms: number): boolean {
    return this.members.length === 0 && this.emptySince !== null && this.now() - this.emptySince >= ms;
  }

  /**
   * The one way the lobby changes: `change` gets the current lobby. On success the new lobby is kept and every member
   * gets its own `room` message (null); otherwise nothing changes and the lobby's reason comes back.
   */
  apply(change: (l: lobby.Lobby) => lobby.LobbyResult): string | null {
    const [next, why] = change(this.current);
    if (why !== null) return why;
    this.current = next;
    this.broadcast();
    return null;
  }

  /**
   * One lobby action from `m`: null (and a broadcast) or the reason it was refused. Who may do what is decided here;
   * what each action is allowed to do is the lobby's call.
   */
  act(m: Member, action: LobbyAction): string | null {
    const seat = lobby.seatOf(this.current, m.id);
    const cards = loadGameData().cards;
    switch (action.kind) {
      case 'takeSeat':
        return this.apply((l) => lobby.takeSeat(l, m.id, action.seat));
      case 'setArmy':
        return seat === null ? NOT_IN_LOBBY : this.apply((l) => lobby.setArmy(l, seat, action.cardIds, cards));
      case 'setReady':
        return seat === null ? NOT_IN_LOBBY : this.apply((l) => lobby.setReady(l, seat, action.ready, cards));
    }
    if (!this.isHost(m)) return NOT_HOST;
    switch (action.kind) {
      case 'setKind':
        return this.apply((l) => lobby.setKind(l, action.seat, action.seatKind, this.hostSeat));
      case 'setTeam':
        return this.apply((l) => lobby.setTeam(l, action.seat, action.team));
      case 'setMap': {
        const map = findMap(action.mapId);
        return map === undefined ? NO_MAP : this.apply((l) => lobby.setMap(l, map.id, map.name, map.json));
      }
      case 'setRules':
        return this.apply((l) => lobby.setRules(l, action.rules));
      case 'setArmiesShown':
        return this.apply((l) => lobby.setArmiesShown(l, action.shown));
      case 'startTurnDraft':
        return this.apply((l) => lobby.startTurnDraft(l, cards, randomSeed()));
      case 'kick':
        return this.kick(action.seat);
      case 'newLink':
        return this.newLink();
      case 'startMatch':
        // Task 5 starts the match; until then only the lobby's own reasons can be given.
        return lobby.whyNotStart(this.current, cards) ?? NO_START_YET;
      default:
        return NOT_UNDERSTOOD;
    }
  }

  /** The host removes the player in `seat`: the seat opens, the browser is told why and can't come back. */
  private kick(seat: number): string | null {
    const s = this.current.seats[seat];
    if (s === undefined) return NO_SEAT;
    if (seat === this.hostSeat) return "That's the host's seat.";
    if (this.inMatch) return KICK_IN_MATCH;
    if (s.kind !== 'Human') return NOT_A_PLAYER;
    const target = this.members.find((x) => x.id === s.peer);
    if (target !== undefined) {
      this.blocked.add(target.token);
      this.detach(target);
    }
    this.current = lobby.leave(this.current, s.peer as number)[0];
    this.broadcast();
    target?.goodbye(KICKED);
    return null;
  }

  /** A fresh code for the room; the old one stops working. Members stay and are told the new code. */
  private newLink(): string | null {
    if (this.renew === null) return NOT_UNDERSTOOD;
    this.link = this.renew(this);
    this.broadcast();
    return null;
  }

  /** What `m` is told about the room. */
  infoFor(m: Member): RoomInfo {
    const yourSeat = lobby.seatOf(this.current, m.id);
    return {
      code: this.code,
      hostSeat: this.hostSeat,
      yourSeat,
      lobby: lobby.viewFor(this.current, yourSeat ?? -1),
      inMatch: this.inMatch,
      gameId: null,
      away: [],
      requests: [],
    };
  }

  /** Every member gets its own `room` message. */
  broadcast(): void {
    for (const m of this.members) m.send({ kind: 'room', room: this.infoFor(m) });
  }

  private lowestConnectedSeat(): lobby.Seat | undefined {
    const ids = new Set(this.members.map((m) => m.id));
    return this.current.seats.find((s) => s.kind === 'Human' && s.peer !== null && ids.has(s.peer));
  }

  /** Keeps the host a connected seated member: when it isn't, the lowest seat held by a connected human is. */
  private electHost(): void {
    const host = this.hostId === null ? undefined : this.members.find((x) => x.id === this.hostId);
    if (host !== undefined && lobby.seatOf(this.current, host.id) !== null) return;
    this.hostId = this.lowestConnectedSeat()?.peer ?? null;
  }

  private attach(m: Member): void {
    this.members.push(m);
    this.emptySince = null;
  }
}
