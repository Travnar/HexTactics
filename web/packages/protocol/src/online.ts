// The messages between a browser and the Stage 4 server: the room and lobby on top of the match messages.
import type { LobbyView } from '@shackle/lobby';
import type { MatchRules } from '@shackle/rules';
import type { ClientMessage, ServerMessage } from './index';

export type SeatRequest = { readonly id: number; readonly name: string; readonly seat: number };
export type RoomInfo = {
  readonly code: string;
  /** null while nobody is host (no seated human is connected). */
  readonly hostSeat: number | null;
  /** null: joined but not seated (asking for a seat back). */
  readonly yourSeat: number | null;
  /** lobby.viewFor(yourSeat ?? -1) */
  readonly lobby: LobbyView;
  readonly inMatch: boolean;
  readonly gameId: number | null;
  /** Match seats the computer is playing for a dropped player. */
  readonly away: readonly number[];
  /** Only filled for the host. */
  readonly requests: readonly SeatRequest[];
};
export type LobbyAction =
  | { kind: 'takeSeat'; seat: number } | { kind: 'setKind'; seat: number; seatKind: 'Open' | 'Computer' | 'Closed' }
  | { kind: 'setTeam'; seat: number; team: number } | { kind: 'setMap'; mapId: string }
  | { kind: 'setRules'; rules: MatchRules } | { kind: 'setArmiesShown'; shown: boolean }
  | { kind: 'setArmy'; cardIds: readonly string[] } | { kind: 'setReady'; ready: boolean }
  | { kind: 'startTurnDraft' } | { kind: 'kick'; seat: number } | { kind: 'newLink' }
  | { kind: 'answerRequest'; requestId: number; approve: boolean } | { kind: 'startMatch' };
export type OnlineClientMessage =
  /** token: the browser's own random id. */
  | { kind: 'hello'; protocol: number; name: string; token: string }
  | { kind: 'createRoom'; mapId: string } | { kind: 'joinRoom'; code: string } | { kind: 'leaveRoom' }
  | { kind: 'lobby'; action: LobbyAction } | { kind: 'requestSeat'; seat: number }
  | { kind: 'rematch' } | { kind: 'backToLobby' }
  | ClientMessage;
export type MatchSeat = { readonly seat: number; readonly name: string; readonly team: number; readonly computer: boolean };
export type OnlineServerMessage =
  | { kind: 'welcome' } | { kind: 'goodbye'; reason: string }
  | { kind: 'room'; room: RoomInfo } | { kind: 'lobbyRefused'; reason: string }
  | { kind: 'notice'; text: string }
  | { kind: 'matchStart'; gameId: number; mapId: string; seats: readonly MatchSeat[]; yourSeat: number | null }
  | ServerMessage;
