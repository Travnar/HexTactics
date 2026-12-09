// One browser's connection to the Stage 4 server: hello, the room and lobby state, the match messages for RemoteRoom,
// and reconnecting. The server holds every bit of game state; this only relays messages and keeps what the screens
// show (the room, notices, the last refusal). Every message goes through the protocol's wire codec.
//
// Reconnecting: a socket that closes unexpectedly (no goodbye: a network error, close code 1006, a server restart) is
// opened again after 1, 2, 4, then every 8 seconds; it says hello with the same token and, if it was in a room, joins
// it again by code, so a drop mid-match takes its seat back. A goodbye from the server (a kick, "You joined from
// somewhere else.", an out-of-date page, a bad name or token...) is final: never reconnect after one, or two tabs would
// take a seat from each other forever. Close code 1009 (the message was too big) counts as a goodbye.
import {
  type ClientMessage, type LobbyAction, type OnlineClientMessage, type OnlineServerMessage, PROTOCOL_VERSION, type RoomInfo,
  type ServerMessage, decode, encode, normalizeRoomCode,
} from '@shackle/protocol';
import { type IdentityStore, getToken, identityStore } from './identity';

/** The waits before each reconnect attempt; the last one repeats. */
export const BACKOFF_MS: readonly number[] = [1000, 2000, 4000, 8000];
/** Close code for a message too big for the other side. */
export const CLOSE_TOO_BIG = 1009;
export const TOO_LARGE = 'Message too large.';
export const UNREACHABLE = "Couldn't reach the server.";
export const NOT_CONNECTED = 'Not connected to the server.';
/** How many notices are kept (the oldest go first). */
export const MAX_NOTICES = 20;

/**
 * idle: never connected. connecting: the first socket is opening or saying hello. open: welcomed. reconnecting: the
 * socket dropped and a new one is on its way. closed: finished (a goodbye, `close()`, or the first connect failed).
 */
export type OnlineStatus = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed';

export type MatchStart = Extract<OnlineServerMessage, { kind: 'matchStart' }>;

/** What the client needs of a WebSocket (the browser's, or `ws` in tests). */
export interface SocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((e: unknown) => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: ((e: { code: number; reason?: string }) => void) | null;
  onerror: ((e: unknown) => void) | null;
}
export type SocketCtor = new (url: string) => SocketLike;

export type OnlineClientDeps = {
  /** The WebSocket class (the browser's by default). */
  readonly WebSocketImpl?: SocketCtor;
  /** Where the token lives (localStorage by default; null: none). */
  readonly storage?: IdentityStore | null;
  /** The reconnect waits (BACKOFF_MS by default); tests shorten them. */
  readonly backoffMs?: readonly number[];
};

/** The server's address for this page: the same host, at /ws (Vite proxies it in dev). */
export function defaultServerUrl(loc: { readonly protocol: string; readonly host: string } = location): string {
  return `${loc.protocol === 'https:' ? 'wss' : 'ws'}://${loc.host}/ws`;
}

const OPEN = 1;

type GameKind = ServerMessage['kind'];
const GAME_KINDS: ReadonlySet<string> = new Set<GameKind>(['match', 'refused', 'error', 'draft', 'thinking']);
type MatchMessage = Extract<ServerMessage, { kind: 'match' }>;

/** One `match` message's ack still to come: it is sent only on the socket the message came on (`epoch`). */
type Owed = { epoch: number; count: number };

type Pending = { resolve: (room: RoomInfo) => void; reject: (e: Error) => void };

export class OnlineClient {
  private readonly url: string;
  private readonly Impl: SocketCtor;
  private readonly storage: IdentityStore | null;
  private readonly backoff: readonly number[];

  private _status: OnlineStatus = 'idle';
  private _name: string | null = null;
  private _room: RoomInfo | null = null;
  private _lastRefusal: string | null = null;
  private _notices: readonly string[] = [];
  private _matchStart: MatchStart | null = null;
  private _closedReason: string | null = null;
  /** The token read once per `connect()`, so every reconnect's hello says the same one. */
  private token = '';

  private socket: SocketLike | null = null;
  /** Bumped for every socket; acks are only sent on the socket their message came on. */
  private epoch = 0;
  /** The server said goodbye on the current socket: when it closes, don't reconnect. */
  private saidGoodbye = false;
  /** The client was welcomed at least once (a later drop reconnects; a first connect that fails doesn't). */
  private welcomed = false;
  private attempt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  /** The room to join again after reconnecting. */
  private rejoinCode: string | null = null;
  /** A joinRoom sent after reconnecting is waiting for its answer. */
  private rejoining = false;

  private connecting: { resolve: () => void; reject: (e: Error) => void } | null = null;
  private pendingRoom: Pending | null = null;

  private readonly listeners = new Set<() => void>();
  private readonly gameListeners = new Set<(m: ServerMessage) => void>();
  /** Acks owed per game, oldest first. */
  private readonly owed = new Map<number, Owed[]>();
  /** The latest messages of the game they belong to, to catch up a RemoteRoom that subscribes late. */
  private cache: { gameId: number; match: MatchMessage | null; draft: ServerMessage | null; thinking: ServerMessage | null } | null = null;

  constructor(url: string = defaultServerUrl(), deps: OnlineClientDeps = {}) {
    this.url = url;
    this.Impl = deps.WebSocketImpl ?? (globalThis.WebSocket as unknown as SocketCtor);
    this.storage = deps.storage === undefined ? identityStore() : deps.storage;
    this.backoff = deps.backoffMs ?? BACKOFF_MS;
  }

  // ---------- state ----------

  get status(): OnlineStatus { return this._status; }
  /** The name this client said hello with. */
  get name(): string | null { return this._name; }
  /** The room as the server last described it; null outside a room. */
  get room(): RoomInfo | null { return this._room; }
  /** Why the server refused this client's last room or lobby request (`lobbyRefused`), until its next one. */
  get lastRefusal(): string | null { return this._lastRefusal; }
  /** The room's notices ("Ben dropped out; ..."), oldest first. */
  get notices(): readonly string[] { return this._notices; }
  /** The current match's start (`yourSeat` null: watching). Null outside a match. */
  get matchStart(): MatchStart | null { return this._matchStart; }
  /** Why the connection ended for good: the server's goodbye, or what went wrong. */
  get closedReason(): string | null { return this._closedReason; }
  /** Whether this client is the room's host (false while nobody is). */
  get isHost(): boolean {
    const r = this._room;
    return r !== null && r.hostSeat !== null && r.yourSeat !== null && r.hostSeat === r.yourSeat;
  }
  /** The game the room is on: the match's id, LOBBY_DRAFT_ID (0) in the lobby, null outside a room. */
  get gameId(): number | null {
    const r = this._room;
    if (r === null) return null;
    return r.inMatch ? r.gameId : 0;
  }

  /** Calls `fn` after every change of state. Returns the unsubscribe function. */
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  /** Every match message (`match`, `refused`, `error`, `draft`, `thinking`), unfiltered. RemoteRoom filters them. */
  onGame(fn: (m: ServerMessage) => void): () => void {
    this.gameListeners.add(fn);
    return () => { this.gameListeners.delete(fn); };
  }

  // ---------- actions ----------

  /** Opens the connection and says hello. Resolves on `welcome`; rejects with the goodbye's reason. */
  connect(name: string): Promise<void> {
    if (this._status === 'open') return Promise.resolve();
    if (this._status === 'connecting' || this._status === 'reconnecting')
      return Promise.reject(new Error('Already connecting.'));
    // A new connection starts clean: nothing of a room this client has left survives.
    this._name = name;
    this._closedReason = null;
    this._lastRefusal = null;
    this._notices = [];
    this.forgetRoom();
    this.welcomed = false;
    this.attempt = 0;
    this.token = getToken(this.storage);
    return new Promise<void>((resolve, reject) => {
      this.connecting = { resolve, reject };
      this.setStatus('connecting');
      this.open();
    });
  }

  /** Creates a room on `mapId` (this client is its host). Resolves with the room; rejects with the refusal. */
  createRoom(mapId: string): Promise<RoomInfo> {
    return this.request({ kind: 'createRoom', mapId });
  }

  /** Joins the room with this code (any case, spaces trimmed). Resolves with the room; rejects with the refusal. */
  joinRoom(code: string): Promise<RoomInfo> {
    return this.request({ kind: 'joinRoom', code: normalizeRoomCode(code) });
  }

  /** Leaves the room (mid-match the seat goes away and the computer plays it). */
  leaveRoom(): void {
    if (this._room === null && this.rejoinCode === null) return;
    this.post({ kind: 'leaveRoom' });
    this.forgetRoom();
    this.changed();
  }

  /** A lobby action (the host's, or a player's own seat's). A refusal shows in `lastRefusal`. */
  act(action: LobbyAction): void {
    this.ask({ kind: 'lobby', action });
  }

  /** Without a seat mid-match: asks the host for an away match seat. */
  requestSeat(seat: number): void {
    this.ask({ kind: 'requestSeat', seat });
  }

  /** The host: a new match with the same seats and armies. */
  rematch(): void {
    this.ask({ kind: 'rematch' });
  }

  /** The host: ends the match, back to the lobby. */
  backToLobby(): void {
    this.ask({ kind: 'backToLobby' });
  }

  clearNotices(): void {
    if (this._notices.length === 0) return;
    this._notices = [];
    this.changed();
  }

  /**
   * A match message from RemoteRoom. A `playbackDone` is sent only for a `match` message that came on this socket:
   * after a reconnect the server has forgotten the older ones, and their acks would count against the rejoin snapshot.
   */
  sendGame(m: ClientMessage): void {
    if (m.kind === 'playbackDone') {
      const list = this.owed.get(m.gameId);
      const head = list?.[0];
      if (head === undefined) return;
      list!.shift();
      if (head.epoch !== this.epoch) return;
      for (let i = 0; i < head.count; i++) this.post(m);
      return;
    }
    this.post(m);
  }

  /**
   * A RemoteRoom subscribing late is caught up with the latest draft, view and thinking of `gameId` (if any). The view
   * is delivered with no events; its one ack stands for every `match` message of this game not yet acked.
   */
  catchUp(gameId: number): ServerMessage[] {
    const c = this.cache;
    if (c === null || c.gameId !== gameId) return [];
    const out: ServerMessage[] = [];
    if (c.draft !== null) out.push(c.draft);
    if (c.match !== null) {
      const count = (this.owed.get(gameId) ?? []).filter((o) => o.epoch === this.epoch).reduce((n, o) => n + o.count, 0);
      this.owed.set(gameId, [{ epoch: this.epoch, count }]);
      out.push({ ...c.match, events: [] });
    }
    if (c.thinking !== null) out.push(c.thinking);
    return out;
  }

  /** Closes the connection for good (no reconnect). The server treats it as the player dropping out. */
  close(): void {
    this.cancelRetry();
    this.rejoinCode = null;
    const s = this.socket;
    this.socket = null;
    if (s !== null) {
      this.detach(s);
      try { s.close(1000); } catch { /* already closed */ }
    }
    this.failPending(new Error(this._closedReason ?? 'Closed.'));
    this.forgetRoom();
    if (this._status !== 'closed') this.setStatus('closed');
    else this.changed();
  }

  // ---------- the socket ----------

  private open(): void {
    this.epoch++;
    this.saidGoodbye = false;
    let s: SocketLike;
    try {
      s = new this.Impl(this.url);
    } catch {
      this.onSocketClosed(null, 1006);
      return;
    }
    this.socket = s;
    s.onopen = () => {
      if (this.socket !== s) return;
      this.rawSend(s, { kind: 'hello', protocol: PROTOCOL_VERSION, name: this._name ?? '', token: this.token });
    };
    s.onmessage = (e) => {
      if (this.socket !== s) return;
      this.onFrame(s, e.data);
    };
    s.onerror = () => { /* a close follows */ };
    s.onclose = (e) => {
      if (this.socket !== s) return;
      this.onSocketClosed(s, e.code);
    };
  }

  private detach(s: SocketLike): void {
    s.onopen = null;
    s.onmessage = null;
    s.onclose = null;
    s.onerror = null;
  }

  private onFrame(s: SocketLike, data: unknown): void {
    let m: OnlineServerMessage;
    try {
      if (typeof data !== 'string') throw new Error('not text');
      m = decode<OnlineServerMessage>(data);
      if (typeof m !== 'object' || m === null || typeof (m as { kind?: unknown }).kind !== 'string') throw new Error('no kind');
    } catch (e) {
      // A message this page can't read: stop here (reconnecting would read the same), and say why.
      this.end(`A message from the server couldn't be read (${e instanceof Error ? e.message : 'unknown error'}).`);
      this.socket = null;
      this.detach(s);
      try { s.close(1000); } catch { /* already closed */ }
      return;
    }
    this.receive(m);
  }

  private onSocketClosed(s: SocketLike | null, code: number): void {
    if (s !== null) this.detach(s);
    this.socket = null;
    if (this._status === 'closed') return;
    if (code === CLOSE_TOO_BIG && !this.saidGoodbye) {
      this.end(TOO_LARGE);
      return;
    }
    if (this.saidGoodbye) {
      this.end(this._closedReason ?? 'The server closed the connection.');
      return;
    }
    if (!this.welcomed) {
      // The first connect never got through: say so, and let the player try again.
      this.end(UNREACHABLE);
      return;
    }
    this.failPending(new Error(NOT_CONNECTED));
    this.setStatus('reconnecting');
    this.scheduleRetry();
  }

  private scheduleRetry(): void {
    this.cancelRetry();
    const wait = this.backoff[Math.min(this.attempt, this.backoff.length - 1)] ?? 0;
    this.attempt++;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this._status === 'reconnecting') this.open();
    }, wait);
  }

  private cancelRetry(): void {
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  /** The connection is over for good, with `reason`. */
  private end(reason: string): void {
    this.cancelRetry();
    this._closedReason = reason;
    this.failPending(new Error(reason));
    this.forgetRoom();
    this.setStatus('closed');
  }

  /** Out of any room: no room, match, acks or catch-up are kept, and there is nothing to rejoin. */
  private forgetRoom(): void {
    this.rejoinCode = null;
    this.rejoining = false;
    this._room = null;
    this._matchStart = null;
    this.owed.clear();
    this.cache = null;
  }

  private failPending(e: Error): void {
    const c = this.connecting;
    this.connecting = null;
    c?.reject(e);
    const p = this.pendingRoom;
    this.pendingRoom = null;
    p?.reject(e);
  }

  // ---------- messages ----------

  private receive(m: OnlineServerMessage): void {
    switch (m.kind) {
      case 'welcome': {
        this.welcomed = true;
        this.attempt = 0;
        this.setStatus('open', false);
        const c = this.connecting;
        this.connecting = null;
        if (this.rejoinCode !== null) {
          this.rejoining = true;
          this.post({ kind: 'joinRoom', code: this.rejoinCode });
        }
        this.changed();
        c?.resolve();
        return;
      }
      case 'goodbye': {
        // Final at once: the close event may never come on a half-dead connection, and nothing more may be sent.
        this.saidGoodbye = true;
        const s = this.socket;
        this.socket = null;
        if (s !== null) {
          this.detach(s);
          try { s.close(1000); } catch { /* already closed */ }
        }
        this.end(m.reason);
        return;
      }
      case 'room': {
        this._room = m.room;
        this.rejoinCode = m.room.code;
        this.rejoining = false;
        if (!m.room.inMatch) this.setMatchStart(null);
        this.dropOtherGames();
        const p = this.pendingRoom;
        this.pendingRoom = null;
        this.changed();
        p?.resolve(m.room);
        return;
      }
      case 'lobbyRefused': {
        this._lastRefusal = m.reason;
        if (this.rejoining) {
          // The room is gone (or won't have us back): we're out of it.
          this.rejoining = false;
          this.rejoinCode = null;
          this._room = null;
          this.setMatchStart(null);
        }
        const p = this.pendingRoom;
        this.pendingRoom = null;
        this.changed();
        p?.reject(new Error(m.reason));
        return;
      }
      case 'notice':
        this._notices = [...this._notices, m.text].slice(-MAX_NOTICES);
        this.changed();
        return;
      case 'matchStart':
        this.setMatchStart(m);
        this.dropOtherGames();
        this.changed();
        return;
      default:
        if (GAME_KINDS.has(m.kind)) this.onGameMessage(m);
    }
  }

  private onGameMessage(m: ServerMessage): void {
    if (m.gameId !== this.gameId) {
      // A stray message of another game: it never touches the current game's catch-up or acks.
      for (const fn of [...this.gameListeners]) fn(m);
      return;
    }
    if (this.cache === null || this.cache.gameId !== m.gameId)
      this.cache = { gameId: m.gameId, match: null, draft: null, thinking: null };
    if (m.kind === 'match') {
      this.cache.match = m;
      const list = this.owed.get(m.gameId) ?? [];
      list.push({ epoch: this.epoch, count: 1 });
      this.owed.set(m.gameId, list);
    } else if (m.kind === 'draft') this.cache.draft = m;
    else if (m.kind === 'thinking') this.cache.thinking = m;
    for (const fn of [...this.gameListeners]) fn(m);
  }

  /** Forgets the acks and catch-up of games other than the room's current one. */
  private dropOtherGames(): void {
    const current = this.gameId;
    for (const id of [...this.owed.keys()]) if (id !== current) this.owed.delete(id);
    if (this.cache !== null && this.cache.gameId !== current) this.cache = null;
  }

  private setMatchStart(m: MatchStart | null): void {
    this._matchStart = m;
  }

  // ---------- sending ----------

  /** A room request that waits for the server's `room` (or `lobbyRefused`). */
  private request(m: OnlineClientMessage): Promise<RoomInfo> {
    if (this._status !== 'open') return Promise.reject(new Error(NOT_CONNECTED));
    this.pendingRoom?.reject(new Error('Superseded.'));
    this._lastRefusal = null;
    const p = new Promise<RoomInfo>((resolve, reject) => { this.pendingRoom = { resolve, reject }; });
    this.post(m);
    this.changed();
    return p;
  }

  /** A request whose refusal, if any, shows in `lastRefusal`. */
  private ask(m: OnlineClientMessage): void {
    this._lastRefusal = null;
    if (!this.post(m)) this._lastRefusal = NOT_CONNECTED;
    this.changed();
  }

  /** Sends on the open socket; false (dropped) while there is none. */
  private post(m: OnlineClientMessage): boolean {
    const s = this.socket;
    if (s === null || this._status !== 'open' || s.readyState !== OPEN) return false;
    this.rawSend(s, m);
    return true;
  }

  private rawSend(s: SocketLike, m: OnlineClientMessage): void {
    try {
      s.send(encode(m));
    } catch {
      // The socket is closing; its close event decides what happens next.
    }
  }

  private setStatus(status: OnlineStatus, notify = true): void {
    if (this._status === status) return;
    this._status = status;
    if (notify) this.changed();
  }

  private changed(): void {
    for (const fn of [...this.listeners]) fn();
  }
}
