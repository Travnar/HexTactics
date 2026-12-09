// One match against the computer: its room, the AI runner that plays the computer seats (one per room, so a worker
// failure ends only this match), and the client's model of it. Opened when the draft starts the match (or, under one
// per match, at Begin draft); a rematch or Restart match restarts the same room; Main menu closes it all.
import { type Board, type UnitCard } from '@shackle/rules';
import { type MapId } from '../data';
import { type AiRunner } from '../room/aiRunner';
import { type LocalMatchSetup, type LocalRoomPacing, LocalRoom } from '../room/localRoom';
import { MatchModel } from './matchModel';

export type MatchSession = {
  readonly room: LocalRoom;
  readonly ai: AiRunner;
  readonly model: MatchModel;
  readonly board: Board;
  readonly mapId: MapId;
  readonly cards: ReadonlyMap<string, UnitCard>;
  /** Players in the match, you included. */
  readonly seats: number;
  /** Every seat is a computer (autoplay): watch only. */
  readonly spectator: boolean;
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
