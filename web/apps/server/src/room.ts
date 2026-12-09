// One room: its code, its lobby and the browsers in it. Every lobby change goes through the lobby package; after each
// one, every member gets its own `room` message, built from `lobby.viewFor` for its seat.
import * as lobby from '@shackle/lobby';
import type { OnlineServerMessage, RoomInfo } from '@shackle/protocol';

/**
 * One connected browser in a room. `id` is per connection and is the lobby's `peer`. `token` is the browser's own
 * random id: it identifies a returning player and is never sent to anyone.
 */
export type Member = {
  readonly id: number;
  readonly name: string;
  readonly token: string;
  send(m: OnlineServerMessage): void;
};

export class Room {
  /** The browsers connected to the room, in the order they came in. */
  readonly members: Member[] = [];
  /** When the room last had nobody connected (null while someone is). */
  private emptySince: number | null = null;

  constructor(
    readonly code: string,
    public lobby: lobby.Lobby,
    private readonly now: () => number,
  ) {}

  /** Whether a match is being played. Rooms enter matches from Task 5 on. */
  get inMatch(): boolean {
    return false;
  }

  /**
   * The host's lobby seat: the lowest-indexed seat held by a connected human (0 if there is none, which only happens
   * while the room is about to go).
   */
  get hostSeat(): number {
    const ids = new Set(this.members.map((m) => m.id));
    return this.lobby.seats.find((s) => s.kind === 'Human' && s.peer !== null && ids.has(s.peer))?.index ?? 0;
  }

  /** The creator joins as the lobby's seat-0 host. */
  seatHost(m: Member): void {
    const seat0 = this.lobby.seats[0] as lobby.Seat;
    this.lobby = lobby.replace(this.lobby, { ...seat0, peer: m.id });
    this.attach(m);
    this.broadcast();
  }

  /** A browser joins the lobby: null and a broadcast, or the lobby's reason (and nothing changes). */
  join(m: Member): string | null {
    const [next, why] = lobby.join(this.lobby, m.name, m.id);
    if (why !== null) return why;
    this.lobby = next;
    this.attach(m);
    this.broadcast();
    return null;
  }

  /** A member leaves (by message, or its socket closed in the lobby): its seat opens again. */
  leave(m: Member): void {
    if (!this.members.includes(m)) return;
    this.detach(m);
    this.lobby = lobby.leave(this.lobby, m.id)[0];
    this.broadcast();
  }

  /** A member's connection is gone but the room keeps its seat (mid-match, Task 7). */
  detach(m: Member): void {
    const i = this.members.indexOf(m);
    if (i >= 0) this.members.splice(i, 1);
    if (this.members.length === 0) this.emptySince ??= this.now();
  }

  /** Whether any human still holds a lobby seat; a room without one is deleted. */
  get hasHumans(): boolean {
    return this.lobby.seats.some((s) => s.kind === 'Human');
  }

  /** Whether the room has had nobody connected for at least `ms`. */
  idleFor(ms: number): boolean {
    return this.members.length === 0 && this.emptySince !== null && this.now() - this.emptySince >= ms;
  }

  /** Applies a lobby change: null and a broadcast, or the lobby's reason (and nothing changes). */
  apply([next, why]: lobby.LobbyResult): string | null {
    if (why !== null) return why;
    this.lobby = next;
    this.broadcast();
    return null;
  }

  /** What `m` is told about the room. */
  infoFor(m: Member): RoomInfo {
    const yourSeat = lobby.seatOf(this.lobby, m.id);
    return {
      code: this.code,
      hostSeat: this.hostSeat,
      yourSeat,
      lobby: lobby.viewFor(this.lobby, yourSeat ?? -1),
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

  private attach(m: Member): void {
    this.members.push(m);
    this.emptySince = null;
  }
}
