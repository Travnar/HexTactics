// The online room: a RoomConnection over the OnlineClient, so the match screen and MatchModel work as with LocalRoom.
// It runs no rules: the server holds the game, and this only passes messages through. It delivers only the messages of
// the game the room is on, so a late message of an old game (before a rematch, or back to the lobby) never reaches
// the model.
import { type ClientMessage, type RoomConnection, type ServerMessage } from '@shackle/protocol';
import { type PlayerId } from '@shackle/rules';
import { type MatchModelOptions } from '../match/matchModel';
import { type OnlineClient } from './onlineClient';

/** The game id of the lobby's turn draft (its `draft` messages and picks). */
export const LOBBY_DRAFT_ID = 0;

type Handler = (m: ServerMessage) => void;

/**
 * `new RemoteRoom(client)` follows the room's current match: after a rematch it delivers the new game's messages (the
 * model starts the new game, as with LocalRoom's restart), and nothing in the lobby. `new RemoteRoom(client,
 * LOBBY_DRAFT_ID)` is the lobby's turn draft, and delivers only while the room is in the lobby.
 *
 * Feed a MatchModel with `new MatchModel(remote, remote.modelOptions())`: its seat then comes from `matchStart`
 * (`yourSeat`; null watches, whatever seat the observer's `match` message says), and it can't act while its own seat is
 * away (the computer finishing that activation after a rejoin).
 */
export class RemoteRoom implements RoomConnection {
  private readonly client: OnlineClient;
  private readonly fixed: number | null;
  private readonly offs = new Set<() => void>();

  constructor(client: OnlineClient, gameId?: number) {
    this.client = client;
    this.fixed = gameId ?? null;
  }

  /** The game whose messages this delivers now, or null (none). */
  get gameId(): number | null {
    const current = this.client.gameId;
    if (current === null) return null;
    if (this.fixed !== null) return current === this.fixed ? current : null;
    return current === LOBBY_DRAFT_ID ? null : current;
  }

  /** The match seat this browser plays, or null: watching (or no match). */
  get seat(): PlayerId | null {
    const start = this.client.matchStart;
    const id = this.gameId;
    if (start === null || id === null || start.gameId !== id) return null;
    return start.yourSeat;
  }

  /** In a match without a seat: watch only, from no seat's side. */
  get spectator(): boolean {
    return this.client.matchStart !== null && this.gameId !== null && this.seat === null;
  }

  /** The computer is still playing this browser's seat (it came back during that seat's activation). */
  get seatAway(): boolean {
    const seat = this.seat;
    const room = this.client.room;
    return seat !== null && room !== null && room.away.includes(seat);
  }

  /** Options for the MatchModel this room feeds. */
  modelOptions(): MatchModelOptions {
    return { seat: () => this.seat, mayAct: () => !this.seatAway };
  }

  // ---------- RoomConnection ----------

  send(m: ClientMessage): void {
    this.client.sendGame(m);
  }

  onMessage(handler: Handler): () => void {
    // Catch up first: a late subscriber gets the latest draft, view and thinking.
    const id = this.gameId;
    if (id !== null) for (const m of this.client.catchUp(id)) handler(m);
    const off = this.client.onGame((m) => {
      if (m.gameId === this.gameId) handler(m);
    });
    this.offs.add(off);
    return () => {
      off();
      this.offs.delete(off);
    };
  }

  /** Leaves the room (the match screen's Main menu), and stops delivering. */
  close(): void {
    this.dispose();
    this.client.leaveRoom();
  }

  /** Stops delivering, and stays in the room. */
  dispose(): void {
    for (const off of [...this.offs]) off();
    this.offs.clear();
  }
}
