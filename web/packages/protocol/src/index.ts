// The messages between a match screen and the room that holds the real game state. Offline the room is the client's
// LocalRoom; in Stage 4 it is the server. The client only ever sees its own `viewFor` and the events.
import {
  type Command, type DraftSession, type GameEvent, type GameState, type PlayerId, activePlayer, isEliminated,
} from '@shackle/rules';

export const PROTOCOL_VERSION = 2;

export * from './wire';
export * from './roomCode';
export * from './online';
export * from './command';
export * from './names';
export * from './tunnelName';

/** What the room tells a client. Every message carries the id of the game it belongs to. */
export type ServerMessage =
  /** After every applied command, and once at the start (and on subscribing) with no events. */
  | { kind: 'match'; gameId: number; seat: PlayerId; view: GameState; events: readonly GameEvent[] }
  /** The rules refused the client's command; `error` is the rules' reason. Nothing changed. */
  | { kind: 'refused'; gameId: number; error: string }
  /**
   * The room or a computer seat failed (not the client's own command): for example the computer opponent hit an error.
   * The game can't go on until a restart.
   */
  | { kind: 'error'; gameId: number; message: string }
  /** The turn draft (one per match) so far; `seat` is the client's seat. */
  | { kind: 'draft'; gameId: number; seat: number; session: DraftSession | null }
  /** A computer seat is deciding, or (null) no longer is. */
  | { kind: 'thinking'; gameId: number; seat: PlayerId | null };

/** What a client tells the room. */
export type ClientMessage =
  | { kind: 'command'; gameId: number; command: Command }
  /** A turn-draft pick, or (null) a pass. */
  | { kind: 'draftPick'; gameId: number; cardId: string | null }
  /** The client finished showing the latest `match` message. Computer seats wait for it. */
  | { kind: 'playbackDone'; gameId: number };

export interface RoomConnection {
  send(m: ClientMessage): void;
  /** Subscribes; returns the unsubscribe function. */
  onMessage(handler: (m: ServerMessage) => void): () => void;
  close(): void;
}

/**
 * The seat the game waits on, or null at Game over. While orders are assigned it is the first player, in seat order,
 * who is still in the game and has no orders yet; during turns it is the active player. Works on a view as well as on
 * the full state (a view keeps which players have orders).
 */
export function seatToAct(s: GameState): PlayerId | null {
  if (s.phase === 'GameOver') return null;
  if (s.phase === 'AssignOrders')
    return s.players.map((p) => p.id).find((id) => !isEliminated(s, id) && !s.orders.has(id)) ?? null;
  return activePlayer(s);
}
