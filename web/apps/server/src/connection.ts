// One browser's WebSocket: hello, the size limit, the room-code rate limit, and dispatch of its messages.
import { type OnlineServerMessage, PROTOCOL_VERSION, decode, encode, parseCommand } from '@shackle/protocol';
import type { WebSocket } from 'ws';
import { parseAction } from './actions';
import { findMap } from './data';
import { BLOCKED, IN_MATCH, type Member, type Room } from './room';
import type { RoomRegistry } from './rooms';

/** Frames over this are refused, and the connection closes. */
export const MAX_MESSAGE_BYTES = 256 * 1024;
/** At most this many failed room lookups per `CODE_WINDOW_MS`; the next one closes the connection. */
export const MAX_WRONG_CODES = 5;
export const CODE_WINDOW_MS = 60_000;
export const MAX_NAME_LENGTH = 20;
/** A socket that hasn't said hello this long after it opened is closed. */
export const HELLO_TIMEOUT_MS = 10_000;
/**
 * A socket with more than this waiting to go out (a browser that stopped reading) is cut off rather than sent more, so
 * one stuck browser can't make the server hold its messages without end.
 */
export const MAX_BUFFERED_BYTES = 4 * 1024 * 1024;

export const SAY_HELLO = 'Say hello first.';
export const OUT_OF_DATE = 'This page is out of date: reload it.';
export const BAD_NAME = 'Enter a name of 1 to 20 characters.';
export const BAD_TOKEN = "That browser id isn't valid.";
export const TOO_LARGE = 'Message too large.';
export const TOO_MANY_CODES = 'Too many wrong room codes.';
export const NOT_UNDERSTOOD = "That message wasn't understood.";
export const NO_ROOM = 'No room has that code.';
export const NO_MAP = 'No map has that id.';
export { IN_MATCH };
export const INTERNAL_ERROR = 'Something went wrong on the server.';

const TOKEN = /^[0-9a-f]{32}$/;
/** Control characters (C0, DEL, C1) and the bidi overrides and isolates, which could disguise a name. */
const UNSAFE_IN_NAME = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/;

/** A name as the server accepts it: trimmed, 1 to MAX_NAME_LENGTH characters, no control or bidi characters; or null. */
export function validName(raw: unknown): string | null {
  const name = typeof raw === 'string' ? raw.trim() : '';
  return name.length < 1 || name.length > MAX_NAME_LENGTH || UNSAFE_IN_NAME.test(name) ? null : name;
}

type Msg = Record<string, unknown> & { kind: string };

export type ConnectionContext = {
  readonly registry: RoomRegistry;
  readonly now: () => number;
  readonly nextId: () => number;
  /** How long the socket may go without saying hello (HELLO_TIMEOUT_MS by default); 0: no limit. */
  readonly helloTimeoutMs?: number;
  /** A one-shot timer (`setTimeout` by default); returns its cancel function. */
  readonly after?: (ms: number, fn: () => void) => () => void;
};

export class Connection {
  private member: Member | null = null;
  private room: Room | null = null;
  private wrongCodes: number[] = [];
  private closed = false;
  private cancelHello: (() => void) | null = null;
  /** Cut off for a full send buffer: nothing more is sent, and its `close` event does the rest. */
  private cutOff = false;

  constructor(
    private readonly ws: WebSocket,
    private readonly ctx: ConnectionContext,
  ) {
    ws.on('message', (data, isBinary) => this.safely(() => this.onFrame(data as Buffer | ArrayBuffer | Buffer[], isBinary)));
    ws.on('close', () => this.safely(() => this.onClose()));
    ws.on('error', () => this.safely(() => this.onClose()));
    const ms = ctx.helloTimeoutMs ?? HELLO_TIMEOUT_MS;
    const after = ctx.after ?? ((t, fn) => {
      const timer = setTimeout(fn, t);
      return () => clearTimeout(timer);
    });
    if (ms > 0) this.cancelHello = after(ms, () => {
      this.cancelHello = null;
      if (this.member === null && !this.closed) this.safely(() => this.goodbye(SAY_HELLO));
    });
  }

  private send(m: OnlineServerMessage): void {
    if (this.closed || this.cutOff || this.ws.readyState !== this.ws.OPEN) return;
    if (this.ws.bufferedAmount > MAX_BUFFERED_BYTES) {
      // The normal close path: `terminate` fires `close`, and `onClose` leaves the room then (not in the middle of
      // whatever room broadcast this send is part of).
      this.cutOff = true;
      console.error('server: a socket stopped reading; cutting it off');
      this.ws.terminate();
      return;
    }
    this.ws.send(encode(m));
  }

  /**
   * Runs `fn`; a throw is logged (its message only: never a message's contents, which could carry a token) and the
   * socket is cut off, so a bug in an error or close path (or anywhere outside `dispatch`'s own catch) can't take the
   * process down.
   */
  private safely(fn: () => void): void {
    try {
      fn();
    } catch (e) {
      console.error('server error on a connection:', e instanceof Error ? e.message : 'unknown error');
      this.closed = true;
      this.ws.terminate();
    }
  }

  private goodbye(reason: string): void {
    this.send({ kind: 'goodbye', reason });
    this.onClose();
    this.ws.close(1000);
  }

  private refuse(reason: string): void {
    this.send({ kind: 'lobbyRefused', reason });
  }

  private onFrame(data: Buffer | ArrayBuffer | Buffer[], isBinary: boolean): void {
    if (this.closed) return;
    const bytes = Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as ArrayBuffer);
    if (bytes.length > MAX_MESSAGE_BYTES) return this.goodbye(TOO_LARGE);
    const m = isBinary ? null : parse(bytes.toString('utf8'));
    if (this.member === null) return this.onHello(m);
    if (m === null) return this.refuse(NOT_UNDERSTOOD);
    try {
      this.dispatch(m);
    } catch (e) {
      // A bug must not take the process down. Log what went wrong (never a message, which could carry a token).
      console.error('server error while handling a message:', e instanceof Error ? e.message : 'unknown error');
      this.safely(() => this.goodbye(INTERNAL_ERROR));
    }
  }

  private dispatch(m: Msg): void {
    switch (m.kind) {
      case 'createRoom':
        return this.onCreateRoom(m);
      case 'joinRoom':
        return this.onJoinRoom(m);
      case 'leaveRoom':
        return this.onLeaveRoom();
      case 'lobby':
        return this.onLobby(m);
      case 'requestSeat':
        return this.onRequestSeat(m);
      case 'command':
        return this.onCommand(m);
      case 'draftPick':
        return this.onDraftPick(m);
      case 'playbackDone':
        if (this.room === null || !isGameId(m.gameId)) return this.refuse(NOT_UNDERSTOOD);
        return this.room.playbackDone(this.member as Member, m.gameId);
      case 'rematch':
        return this.onMatchControl((room, member) => room.rematch(member));
      case 'backToLobby':
        return this.onMatchControl((room, member) => room.backToLobby(member));
      default:
        return this.refuse(NOT_UNDERSTOOD);
    }
  }

  private onHello(m: Msg | null): void {
    if (m === null || m.kind !== 'hello') return this.goodbye(SAY_HELLO);
    if (m.protocol !== PROTOCOL_VERSION) return this.goodbye(OUT_OF_DATE);
    const name = validName(m.name);
    if (name === null) return this.goodbye(BAD_NAME);
    if (typeof m.token !== 'string' || !TOKEN.test(m.token)) return this.goodbye(BAD_TOKEN);
    this.clearHelloTimer();
    this.member = { id: this.ctx.nextId(), name, token: m.token, send: (msg) => this.send(msg), goodbye: (why) => this.goodbye(why) };
    this.send({ kind: 'welcome' });
  }

  private onCreateRoom(m: Msg): void {
    if (this.room !== null || typeof m.mapId !== 'string') return this.refuse(NOT_UNDERSTOOD);
    if (findMap(m.mapId) === undefined) return this.refuse(NO_MAP);
    this.room = this.ctx.registry.create(this.member as Member, m.mapId);
  }

  private onJoinRoom(m: Msg): void {
    if (this.room !== null || typeof m.code !== 'string') return this.refuse(NOT_UNDERSTOOD);
    const room = this.ctx.registry.find(m.code);
    if (room === undefined) {
      const now = this.ctx.now();
      this.wrongCodes = this.wrongCodes.filter((t) => now - t < CODE_WINDOW_MS);
      if (this.wrongCodes.length >= MAX_WRONG_CODES) return this.goodbye(TOO_MANY_CODES);
      this.wrongCodes.push(now);
      return this.refuse(NO_ROOM);
    }
    if (room.isBlocked((this.member as Member).token)) return this.refuse(BLOCKED);
    // The same browser again (another tab, or back before its old socket was found dead): it takes its seat over.
    if (room.takeOver(this.member as Member)) {
      this.room = room;
      return;
    }
    // During a match: back into the seat its token holds, or in without a seat (or refused).
    const why = room.inMatch ? room.joinMatch(this.member as Member) : room.join(this.member as Member);
    if (why !== null) return this.refuse(why);
    this.room = room;
  }

  private onLobby(m: Msg): void {
    const action = parseAction(m.action);
    if (this.room === null || action === null) return this.refuse(NOT_UNDERSTOOD);
    const why = this.room.act(this.member as Member, action);
    if (why !== null) this.refuse(why);
  }

  /** A member without a seat asks for an away match seat (the host answers). */
  private onRequestSeat(m: Msg): void {
    if (this.room === null || !isGameId(m.seat)) return this.refuse(NOT_UNDERSTOOD);
    const why = this.room.requestSeat(this.member as Member, m.seat);
    if (why !== null) this.refuse(why);
  }

  /**
   * A command: only its shape is checked here (a game id, and exactly a rules command's shape: `parseCommand`), so
   * nothing malformed ever reaches `apply`. The room checks the game and seat, and the rules the rest.
   */
  private onCommand(m: Msg): void {
    const c = parseCommand(m.command);
    if (this.room === null || !isGameId(m.gameId) || c === null) return this.refuse(NOT_UNDERSTOOD);
    this.room.command(this.member as Member, m.gameId, c);
  }

  /** A turn-draft pick (a card id) or pass (null), for the sender's own seat. */
  private onDraftPick(m: Msg): void {
    const { cardId } = m;
    if (this.room === null || !isGameId(m.gameId) || (cardId !== null && typeof cardId !== 'string')) return this.refuse(NOT_UNDERSTOOD);
    const why = this.room.draftPick(this.member as Member, m.gameId, cardId);
    if (why !== null) this.refuse(why);
  }

  /** Rematch or back to the lobby: the host's, during a match. */
  private onMatchControl(control: (room: Room, member: Member) => string | null): void {
    if (this.room === null) return this.refuse(NOT_UNDERSTOOD);
    const why = control(this.room, this.member as Member);
    if (why !== null) this.refuse(why);
  }

  private onLeaveRoom(): void {
    if (this.room === null) return this.refuse(NOT_UNDERSTOOD);
    this.leaveRoom();
  }

  private leaveRoom(): void {
    const room = this.room;
    if (room === null || this.member === null) return;
    this.room = null;
    room.leave(this.member);
    if (!room.hasHumans) this.ctx.registry.delete(room);
  }

  private onClose(): void {
    if (this.closed) return;
    this.closed = true;
    this.clearHelloTimer();
    this.leaveRoom();
  }

  private clearHelloTimer(): void {
    this.cancelHello?.();
    this.cancelHello = null;
  }
}

/** A whole number: a game id, or a seat. */
const isGameId = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

/** The decoded message if it is an object with a string `kind`, else null. Never throws. */
function parse(text: string): Msg | null {
  try {
    const v = decode<unknown>(text);
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
    const kind = (v as Record<string, unknown>).kind;
    return typeof kind === 'string' ? (v as Msg) : null;
  } catch {
    return null;
  }
}
