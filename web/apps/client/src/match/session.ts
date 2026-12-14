// A match the match screen plays. Against the computer: its room, the AI runner that plays the computer seats (one per
// room, so a worker failure ends only this match), and the client's model of it. Opened when the draft starts the match
// (or, under one per match, at Begin draft); a rematch or Restart match restarts the same room; Main menu closes it all.
// Online (`openOnlineSession`): a RemoteRoom over the OnlineClient feeds the model; the server holds the game, so there
// is no AI here, and the match never waits for this browser: paused or in a hidden tab, moves show without animation.
import { zoneOf } from '@shackle/lobby';
import { type Board, type PlayerId, type UnitCard } from '@shackle/rules';
import { type MapId, MAP_IDS, mapById } from '../data';
import { type OnlineClient } from '../online/onlineClient';
import { RemoteRoom } from '../online/remoteRoom';
import { type AiRunner } from '../room/aiRunner';
import { type LocalMatchSetup, type LocalRoomPacing, LocalRoom } from '../room/localRoom';
import { type SeatNames } from '../ui/names';
import { MatchModel } from './matchModel';

/** What the match screen needs of a match, offline or online. */
export type ScreenSession = {
  /** Pausing and the game speed (offline they hold the computer's moves; online the server keeps its own pace). */
  readonly room: { setPaused(paused: boolean): void; setPacing(pacing: LocalRoomPacing): void };
  readonly model: MatchModel;
  readonly board: Board;
  readonly mapId: MapId;
  readonly cards: ReadonlyMap<string, UnitCard>;
  /** Players in the match, you included. */
  readonly seats: number;
  /** Watch only: every seat is a computer (autoplay), or online without a seat. */
  readonly spectator: boolean;
  /** Players' own names (online). */
  readonly names?: SeatNames;
  /**
   * Online: the match goes on without this browser, and the server's computer seats wait for its playback acks. So
   * paused or in a hidden tab, playback must not hold: every batch finishes at once (and is acked).
   */
  readonly live?: boolean;
};

export type MatchSession = ScreenSession & {
  readonly room: LocalRoom;
  readonly ai: AiRunner;
};

export function openSession(setup: LocalMatchSetup & { readonly mapId: MapId }, ai: AiRunner, pacing: LocalRoomPacing): MatchSession {
  const room = new LocalRoom(setup, ai, pacing);
  const spectator = setup.humanArmy === null;
  const model = new MatchModel(room, { spectator });
  return { room, ai, model, board: setup.board, mapId: setup.mapId, cards: setup.cards, seats: setup.opponents + 1, spectator };
}

/** Ends the match: the model stops listening, the room stops, the AI worker goes. */
export function closeSession(s: MatchSession): void {
  s.model.dispose();
  s.room.close();
  s.ai.dispose();
}

/** An online match: one model for the room's matches, rematches included. */
export type OnlineSession = ScreenSession & {
  readonly remote: RemoteRoom;
  readonly client: OnlineClient;
};

const NO_PACING = { setPaused(): void {}, setPacing(): void {} };

/**
 * The names the match shows for each seat: the lobby seat's name (it follows an approved seat request), else the one in
 * `matchStart`; seats that share a name get their number; a seat the computer is playing for a dropped player says so.
 */
export function onlineSeatNames(client: OnlineClient): SeatNames {
  return (p: PlayerId) => {
    const start = client.matchStart;
    const room = client.room;
    const own = (seat: PlayerId): string | undefined => {
      let name = start?.seats.find((s) => s.seat === seat)?.name;
      if (room !== null) {
        const l = room.lobby.lobby;
        const ls = l.seats.find((s) => (s.kind === 'Human' || s.kind === 'Computer') && zoneOf(l, s.index) === seat);
        if (ls?.name) name = ls.name;
      }
      return name || undefined;
    };
    let name = own(p);
    if (name === undefined) return undefined;
    if ((start?.seats ?? []).some((s) => s.seat !== p && own(s.seat) === name)) name = `${name} ${p + 1}`;
    return room?.away.includes(p) ? `${name} (computer)` : name;
  };
}

/** The online match the client's room is in (call once `matchStart` has come). */
export function openOnlineSession(client: OnlineClient, cards: ReadonlyMap<string, UnitCard>): OnlineSession {
  const start = client.matchStart;
  if (start === null) throw new Error('No match has started.');
  const mapId = (MAP_IDS as readonly string[]).includes(start.mapId) ? (start.mapId as MapId) : MAP_IDS[0];
  const remote = new RemoteRoom(client);
  const model = new MatchModel(remote, remote.modelOptions());
  return {
    room: NO_PACING, model, remote, client, board: mapById(mapId).board, mapId, cards,
    seats: Math.max(2, start.seats.length), spectator: remote.spectator, names: onlineSeatNames(client), live: true,
  };
}

/** Ends the online match screen: stays in the room (back to the lobby), or leaves it too. */
export function closeOnlineSession(s: OnlineSession, leaveRoom: boolean): void {
  s.model.dispose();
  if (leaveRoom) s.remote.close();
  else s.remote.dispose();
}
