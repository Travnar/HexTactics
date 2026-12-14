// One room: its code, its lobby and the browsers in it. Every lobby change goes through the lobby package; after each
// one, every member gets its own `room` message, built from `lobby.viewFor` for its seat.
import * as lobby from '@shackle/lobby';
import type { LobbyAction, MatchSeat, OnlineServerMessage, RoomInfo, SeatRequest } from '@shackle/protocol';
import { type Army, type Command, MAX_PLAYERS, type PlayerId, type PlayerSlot, activePlayer, loadBoard } from '@shackle/rules';
import { findMap, loadGameData } from './data';
import { DEFAULT_MATCH_ENV, type MatchEnv, MatchHost, type MatchViewer, NOT_STARTED, newGameId } from './matchHost';
import { ServerAi } from './serverAi';
import { LOBBY_DRAFT_ID, TurnDraft } from './turnDraft';

export const NOT_HOST = 'Only the host can do that.';
export const KICKED = 'The host removed you from the lobby.';
export const BLOCKED = "You can't join this room.";
export const NOT_A_PLAYER = 'Only a player can be removed.';
export const KICK_IN_MATCH = 'Not during a match.';
/** A newcomer can't join a match whose every seat is a connected human (or a room that is full of people). */
export const IN_MATCH = 'That room is playing a match.';
export const NOT_AWAY = "That seat isn't away.";
export const HAVE_SEAT = 'You already have a seat.';
export const NO_REQUEST = 'No such request.';
export const DECLINED = 'The host declined.';
export const droppedOut = (name: string): string => `${name} dropped out; the computer plays their seat.`;
export const isBack = (name: string): string => `${name} is back.`;
export const takesOver = (name: string, old: string): string => `${name} takes over ${old}'s seat.`;
/** The old socket of a browser that joined again (same token) from another tab or after a network blip. */
export const REPLACED = 'You joined from somewhere else.';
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

/** A random 64-bit seed (for a match, the turn draft or a computer's army). */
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
  /** The match being played, if any. */
  private host: MatchHost | null = null;
  /** The match being played: its slots and armies (a rematch replays them) and each match seat's lobby seat. */
  private setup: { readonly slots: readonly PlayerSlot[]; readonly armies: ReadonlyMap<string, Army>; readonly lobbySeats: readonly number[] } | null = null;
  private readonly ai = new ServerAi();
  /** The lobby's turn draft: its messages and computer picks. */
  private readonly draft: TurnDraft;
  /** The game id of the match that ended last: its late commands and acks are ignored, not refused. */
  private lastGameId: number | null = null;
  /**
   * Mid-match, the browser id (token) of the player who held each away lobby seat: that browser may take it back. Server
   * only, never sent. A seat request the host approves moves the claim to the new browser.
   */
  private readonly awayTokens = new Map<number, string>();
  /** Lobby seats whose player is back while the computer finishes that seat's activation (still away until then). */
  private readonly rejoining = new Set<number>();
  /** Newcomers asking for an away match seat; the host answers. `memberId` stays here: only name and seat go out. */
  private requests: { readonly id: number; readonly memberId: number; readonly name: string; readonly seat: PlayerId }[] = [];
  private lastRequestId = 0;

  /**
   * `renew` gives the room a fresh code (the registry knows the codes in use); null means the room can't. `env` is the
   * match's clock, timers and pace.
   */
  constructor(
    code: string,
    initial: lobby.Lobby,
    private readonly now: () => number,
    private readonly renew: ((room: Room) => string) | null = null,
    private readonly env: MatchEnv = DEFAULT_MATCH_ENV,
  ) {
    this.current = initial;
    this.link = code;
    this.draft = new TurnDraft({
      lobby: () => this.current,
      viewers: () => this.members.map((m) => ({ seat: lobby.seatOf(this.current, m.id), send: (msg) => m.send(msg) })),
      pick: (seat, cardId) => this.draftAct(seat, cardId),
      cancel: () => void this.apply((l) => [lobby.cancelTurnDraft(l), null]),
      ai: this.ai,
      timers: env.timers,
      pickMs: env.pacing.draftPickMs,
    });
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

  /** Whether a match is being played (or over and not yet left for a rematch or the lobby). */
  get inMatch(): boolean {
    return this.host !== null;
  }

  /** The match being played, or null. Server only. */
  get match(): MatchHost | null {
    return this.host;
  }

  /**
   * The host's lobby seat. The host stays host until they leave or drop out; then it is the lowest-indexed seat held by
   * a connected human. Null while no seated human is connected (then nobody is host).
   */
  get hostSeat(): number | null {
    return this.hostId === null ? null : lobby.seatOf(this.current, this.hostId);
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

  /**
   * A member leaves (by message, or its socket closed). In the lobby its seat opens again. In a match its seat is kept
   * and marked away, the computer plays it from its next decision on, and everyone is told; the browser may take it back
   * with its token (it opens when the match goes back to the lobby). A member without a seat just goes.
   */
  leave(m: Member): void {
    if (!this.members.includes(m)) return;
    this.unlink(m);
    this.dropRequests((r) => r.memberId === m.id);
    const seat = lobby.seatOf(this.current, m.id);
    const s = seat === null ? undefined : this.current.seats[seat];
    const hadDraft = this.current.turnDraft !== null;
    let dropped: string | null = null;
    if (this.host !== null) {
      if (s !== undefined && this.setup?.lobbySeats.includes(s.index) === true) {
        this.current = lobby.replace(this.current, { ...s, peer: null, away: true });
        this.awayTokens.set(s.index, m.token);
        this.rejoining.delete(s.index);
        dropped = s.name ?? m.name;
      }
    } else this.current = lobby.leave(this.current, m.id)[0]; // in the lobby this cancels a turn draft
    this.host?.viewersChanged();
    this.broadcast();
    if (dropped !== null) this.tell(droppedOut(dropped));
    if (hadDraft && this.current.turnDraft === null) this.tell(`${s?.name ?? m.name} left, so the draft was cancelled.`);
  }

  /** Takes `m` out of the members (it keeps its seat) and keeps the host connected: whether the host changed. */
  private unlink(m: Member): boolean {
    const i = this.members.indexOf(m);
    if (i >= 0) this.members.splice(i, 1);
    if (this.members.length === 0) this.emptySince ??= this.now();
    return this.electHost();
  }

  /**
   * Whether any human still holds a lobby seat (away ones included: they may come back), or anyone is connected; a room
   * without either is deleted.
   */
  get hasHumans(): boolean {
    return this.members.length > 0 || this.current.seats.some((s) => s.kind === 'Human');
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
    // The lobby waits for the match to end; only removing an away player and answering a seat request can't wait.
    if (this.inMatch && action.kind !== 'kick' && action.kind !== 'answerRequest') return KICK_IN_MATCH;
    const seat = lobby.seatOf(this.current, m.id);
    const cards = loadGameData().cards;
    switch (action.kind) {
      case 'takeSeat':
        return seat === null ? this.sitDown(m, action.seat) : this.apply((l) => lobby.takeSeat(l, m.id, action.seat));
      case 'setArmy':
        return seat === null ? NOT_IN_LOBBY : this.apply((l) => lobby.setArmy(l, seat, action.cardIds, cards));
      case 'setReady':
        return seat === null ? NOT_IN_LOBBY : this.apply((l) => lobby.setReady(l, seat, action.ready, cards));
    }
    if (!this.isHost(m)) return NOT_HOST;
    switch (action.kind) {
      case 'setKind':
        return this.apply((l) => lobby.setKind(l, action.seat, action.seatKind, this.hostSeat ?? -1));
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
      case 'answerRequest':
        return this.answerRequest(action.requestId, action.approve);
      case 'newLink':
        return this.newLink();
      case 'startMatch':
        return this.startMatch();
      default:
        return NOT_UNDERSTOOD;
    }
  }

  /**
   * A member without a seat (it came in to watch a match, and stayed for the lobby) sits in the open seat `index`, as a
   * join would; if nobody was host (every seated player had left), it may be host now.
   */
  private sitDown(m: Member, index: number): string | null {
    const [next, why] = lobby.seatNewcomer(this.current, m.id, m.name, index);
    if (why !== null) return why;
    this.current = next;
    this.electHost();
    this.broadcast();
    return null;
  }

  /**
   * The host removes the player in `seat`: the browser is told why and can't come back. In the lobby the seat opens. In
   * a match only a seat whose player is away can be removed: its browser loses its claim (and is blocked), and the
   * computer goes on playing it (a newcomer may still ask for it).
   */
  private kick(seat: number): string | null {
    const s = this.current.seats[seat];
    if (s === undefined) return NO_SEAT;
    if (seat === this.hostSeat) return "That's the host's seat.";
    if (this.inMatch) {
      if (!s.away || s.peer !== null) return KICK_IN_MATCH;
      const token = this.awayTokens.get(seat);
      this.awayTokens.delete(seat);
      // Its browser may be here without a seat (it came back in another way): it goes too.
      const watchers = token === undefined ? [] : this.members.filter((x) => x.token === token);
      if (token !== undefined) this.blocked.add(token);
      for (const x of watchers) {
        this.unlink(x);
        this.dropRequests((r) => r.memberId === x.id);
      }
      if (watchers.length > 0) this.host?.viewersChanged();
      this.broadcast();
      for (const x of watchers) x.goodbye(KICKED);
      return null;
    }
    if (s.kind !== 'Human') return NOT_A_PLAYER;
    const target = this.members.find((x) => x.id === s.peer);
    if (target !== undefined) {
      this.blocked.add(target.token);
      this.unlink(target);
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

  // ---------- the match ----------

  /**
   * Starts the match if the lobby allows it. Computer seats without an army that fits draft one first (outside one per
   * match, where the turn draft gives every army). Match seats are the occupied seats in seat order (closed seats leave
   * no gaps): seat n plays start zone n with army `seat-<n>`.
   */
  private startMatch(): string | null {
    const cards = loadGameData().cards;
    this.draftComputerArmies();
    const why = lobby.whyNotStart(this.current, cards);
    if (why !== null) return why;
    const l = this.current;
    const slots: PlayerSlot[] = [];
    const armies = new Map<string, Army>();
    const lobbySeats: number[] = [];
    for (const s of l.seats) {
      if (s.kind !== 'Human' && s.kind !== 'Computer') continue;
      const zone = lobby.zoneOf(l, s.index) as number;
      const armyId = `seat-${zone}`;
      slots.push({ id: zone, team: s.team, armyId, startZone: zone });
      armies.set(armyId, { id: armyId, name: s.name ?? `Seat ${zone + 1}`, cardIds: [...s.army] });
      lobbySeats.push(s.index);
    }
    return this.begin({ slots, armies, lobbySeats });
  }

  /** The computer drafts an army for each of its seats that has none, or one that no longer fits the rules or map. */
  private draftComputerArmies(): void {
    const l = this.current;
    if (l.rules.draftStyle === 'OnePerMatch') return;
    const cards = loadGameData().cards;
    let changed = false;
    for (const s of l.seats) {
      if (s.kind !== 'Computer') continue;
      if (s.army.length > 0 && lobby.setArmy(this.current, s.index, s.army, cards)[1] === null) continue;
      const zone = lobby.zoneOf(this.current, s.index);
      const size = zone === null ? undefined : this.current.zoneSizes[zone];
      if (size === undefined) continue; // the map is too small: whyNotStart says so
      const ids = this.ai.chooseArmy(cards, l.rules.armyPoints, size, randomSeed(), l.rules.draftStyle);
      const [next, err] = lobby.setArmy(this.current, s.index, ids, cards);
      if (err === null) {
        this.current = next;
        changed = true;
      }
    }
    if (changed) this.broadcast();
  }

  /** A new game (new id and seed) with these seats and armies: everyone gets `matchStart`, then their own view. */
  private begin(setup: NonNullable<Room['setup']>): string | null {
    const data = loadGameData();
    this.draft.stop(); // the draft is over by now; nothing of it may run during the match
    let host: MatchHost;
    try {
      host = new MatchHost({
        gameId: newGameId(),
        seed: randomSeed(),
        board: loadBoard(this.current.boardJson),
        cards: data.cards,
        slots: setup.slots,
        armies: setup.armies,
        rules: this.current.rules,
        computerSeats: () => this.computerSeats(),
        viewers: () => this.viewers(),
        ai: this.ai,
        env: this.env,
        onApplied: (c) => this.handBack(c),
      });
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
    this.host?.close();
    this.host = host;
    this.setup = setup;
    // A new game starts with orders: nobody is mid-activation, so players who came back get their seats now.
    for (const index of this.rejoining) this.current = lobby.replace(this.current, { ...(this.current.seats[index] as lobby.Seat), away: false });
    this.rejoining.clear();
    this.broadcast();
    for (const m of this.members) this.sendMatchStart(m);
    host.start();
    return null;
  }

  /** The host plays the same seats and armies again, with a new seed and game id. */
  rematch(m: Member): string | null {
    if (!this.isHost(m)) return NOT_HOST;
    if (this.host === null || this.setup === null) return NOT_STARTED;
    return this.begin(this.setup);
  }

  /** The host ends the match for everyone: back in the lobby every Ready clears, and seats of players away open. */
  backToLobby(m: Member): string | null {
    if (!this.isHost(m)) return NOT_HOST;
    if (this.host === null) return NOT_STARTED;
    this.endMatch();
    // Players who came back while the computer finished their activation keep their seats; the other away seats open.
    for (const index of this.rejoining) this.current = lobby.replace(this.current, { ...(this.current.seats[index] as lobby.Seat), away: false });
    this.awayTokens.clear();
    this.rejoining.clear();
    this.requests = [];
    // Members without a seat stay (they see the lobby with no seat, and may take an open one).
    this.current = {
      ...this.current,
      seats: this.current.seats.map((s) => s.away
        ? { ...s, kind: 'Open', name: null, peer: null, army: [], ready: false, away: false }
        : { ...s, ready: false }),
    };
    this.electHost();
    this.broadcast();
    return null;
  }

  /**
   * A browser joins again with the token of a member seated here (a second tab, or a reconnect before the old socket
   * was found dead): the new connection takes the seat over, and the old one is told and closed without dropping out.
   * Whether it did. In a match the new one gets `matchStart` and a snapshot, as a rejoin does.
   */
  takeOver(m: Member): boolean {
    const old = this.members.find((x) => x.token === m.token && lobby.seatOf(this.current, x.id) !== null);
    if (old === undefined) return false;
    const s = this.current.seats[lobby.seatOf(this.current, old.id) as number] as lobby.Seat;
    const i = this.members.indexOf(old);
    this.members.splice(i, 1, m);
    this.current = lobby.replace(this.current, { ...s, peer: m.id });
    if (this.hostId === old.id) this.hostId = m.id;
    this.broadcast();
    if (this.host !== null) {
      this.sendMatchStart(m);
      this.host.snapshot(this.viewerOf(m));
      this.host.viewersChanged(); // forgets the old socket's acks; the new one owes one for its snapshot
    }
    old.goodbye(REPLACED); // it is no member any more, so its close changes nothing
    return true;
  }

  // ---------- dropping out and getting back in ----------

  /**
   * A browser joins while a match runs. If its token holds an away seat it takes that seat back (see `takeBack`).
   * Otherwise it joins without a seat (it watches, and may ask for an away seat), unless every match seat is a connected
   * human's or the room is full of people: then the reason. No name is ever matched.
   */
  joinMatch(m: Member): string | null {
    const setup = this.setup;
    if (this.host === null || setup === null) return IN_MATCH;
    const index = setup.lobbySeats.find((i) => {
      const s = this.current.seats[i];
      return s !== undefined && s.away && s.peer === null && this.awayTokens.get(i) === m.token;
    });
    if (index !== undefined) {
      this.takeBack(m, index);
      return null;
    }
    const full = setup.lobbySeats.every((i) => this.current.seats[i]?.kind === 'Human' && this.current.seats[i]?.away === false);
    if (full || this.members.length >= MAX_PLAYERS) return IN_MATCH;
    this.attach(m);
    this.broadcast();
    this.sendMatchStart(m);
    this.host.snapshot(this.viewerOf(m));
    this.host.viewersChanged();
    return null;
  }

  /**
   * A member without a seat asks for an away match seat: null (the host sees the request) or why not. A member has at
   * most one request: a new one replaces the old.
   */
  requestSeat(m: Member, seat: number): string | null {
    if (this.host === null) return NOT_STARTED;
    if (lobby.seatOf(this.current, m.id) !== null) return HAVE_SEAT;
    const index = this.lobbySeatOf(seat);
    const s = index === null ? undefined : this.current.seats[index];
    if (s === undefined || !s.away || s.peer !== null) return NOT_AWAY;
    this.dropRequests((r) => r.memberId === m.id);
    this.requests.push({ id: ++this.lastRequestId, memberId: m.id, name: m.name, seat });
    this.broadcast();
    return null;
  }

  /** The host approves (the member takes the seat, as a rejoin does) or declines (the member is told) a request. */
  private answerRequest(id: number, approve: boolean): string | null {
    const r = this.requests.find((x) => x.id === id);
    if (r === undefined) return NO_REQUEST;
    this.dropRequests((x) => x === r);
    const member = this.members.find((x) => x.id === r.memberId);
    const index = this.lobbySeatOf(r.seat);
    const s = index === null ? undefined : this.current.seats[index];
    if (!approve || member === undefined || index === null || s === undefined || !s.away || s.peer !== null) {
      this.broadcast();
      if (!approve) member?.send({ kind: 'notice', text: DECLINED });
      return approve ? NO_REQUEST : null;
    }
    this.takeBack(member, index, true);
    return null;
  }

  /**
   * `m` takes the away lobby seat `index` back (a rejoin by token, or an approved request); the seat's claim is now its
   * browser's. If the computer is in the middle of that seat's activation, the seat stays away (the computer plays) until
   * the activation ends (`handBack`). The browser gets `room`, `matchStart` and a fresh snapshot; everyone is told.
   */
  private takeBack(m: Member, index: number, rename = false): void {
    const host = this.host as MatchHost;
    const s = this.current.seats[index] as lobby.Seat;
    const seat = this.matchSeatOfLobby(index) as PlayerId;
    this.awayTokens.delete(index);
    this.dropRequests((r) => r.seat === seat || r.memberId === m.id);
    const midActivation = host.state.phase === 'Turns' && activePlayer(host.state) === seat;
    this.current = lobby.replace(this.current, { ...s, peer: m.id, away: midActivation, ...(rename ? { name: m.name } : {}) });
    if (midActivation) this.rejoining.add(index);
    if (!this.members.includes(m)) this.attach(m);
    this.electHost();
    this.broadcast();
    this.sendMatchStart(m);
    host.snapshot(this.viewerOf(m));
    host.viewersChanged(); // the snapshot is owed an ack, and the seat may have changed hands
    this.tell(rename ? takesOver(m.name, s.name ?? '') : isBack(s.name ?? m.name));
  }

  /**
   * After each applied command: seats whose player came back are handed back, unless the computer is still in that
   * seat's activation (the command that ends it hands it back). As HostSession.ReleaseRejoined.
   */
  private handBack(last: Command): void {
    const host = this.host;
    if (host === null || this.rejoining.size === 0) return;
    let changed = false;
    for (const index of [...this.rejoining]) {
      const seat = this.matchSeatOfLobby(index);
      const midActivation = host.state.phase === 'Turns' && activePlayer(host.state) === seat;
      if (midActivation && !(last.type === 'EndActivation' && last.player === seat)) continue;
      this.rejoining.delete(index);
      this.current = lobby.replace(this.current, { ...(this.current.seats[index] as lobby.Seat), away: false });
      changed = true;
    }
    if (changed) this.broadcast();
  }

  private dropRequests(which: (r: Room['requests'][number]) => boolean): void {
    this.requests = this.requests.filter((r) => !which(r));
  }

  /** Everyone in the room gets this notice. */
  private tell(text: string): void {
    for (const x of this.members) x.send({ kind: 'notice', text });
  }

  private sendMatchStart(m: Member): void {
    const host = this.host;
    if (host === null) return;
    m.send({ kind: 'matchStart', gameId: host.gameId, mapId: this.current.mapId, seats: this.matchSeats(), yourSeat: this.matchSeatOf(m) });
  }

  /** The lobby seat that plays match seat `seat`, or null. */
  private lobbySeatOf(seat: number): number | null {
    const i = this.setup?.slots.findIndex((x) => x.id === seat) ?? -1;
    return i < 0 ? null : (this.setup?.lobbySeats[i] ?? null);
  }

  /** The match seat lobby seat `index` plays, or null. */
  private matchSeatOfLobby(index: number): PlayerId | null {
    const i = this.setup?.lobbySeats.indexOf(index) ?? -1;
    return i < 0 ? null : (this.setup?.slots[i]?.id ?? null);
  }

  /** A member's command. Before a match it is refused; for another game id it is ignored. */
  command(m: Member, gameId: number, c: Command): void {
    if (this.host === null) {
      if (gameId === this.lastGameId) return; // sent before the browser heard the match was over
      return m.send({ kind: 'refused', gameId, error: NOT_STARTED });
    }
    if (gameId !== this.host.gameId) return;
    this.host.command(this.viewerOf(m), c);
  }

  /** A member finished showing a `match` message (ignored for another game, or outside a match). */
  playbackDone(m: Member, gameId: number): void {
    this.host?.playbackDone(m.id, gameId);
  }

  /**
   * A member's turn-draft pick, or (null) its pass: null, or the lobby's or draft's reason. Picks are for the member's
   * own seat; one for another game id than the lobby draft's (0) is ignored.
   */
  draftPick(m: Member, gameId: number, cardId: string | null): string | null {
    if (gameId !== LOBBY_DRAFT_ID) return null;
    if (this.inMatch) return KICK_IN_MATCH;
    const seat = lobby.seatOf(this.current, m.id);
    return seat === null ? NOT_IN_LOBBY : this.draftAct(seat, cardId);
  }

  /** A pick or pass for `seat`, through the lobby. */
  private draftAct(seat: number, cardId: string | null): string | null {
    const cards = loadGameData().cards;
    return this.apply((l) => cardId === null ? lobby.turnDraftPass(l, seat, cards) : lobby.turnDraftPick(l, seat, cardId, cards));
  }

  /** The room is going away: stop the match and the draft (and their timers). */
  close(): void {
    this.endMatch();
    this.draft.close();
  }

  private endMatch(): void {
    if (this.host !== null) this.lastGameId = this.host.gameId;
    this.host?.close();
    this.host = null;
    this.setup = null;
  }

  /** The match seat of the member, or null (not seated, or seated in no match seat). */
  private matchSeatOf(m: Member): PlayerId | null {
    const seat = lobby.seatOf(this.current, m.id);
    const i = seat === null || this.setup === null ? -1 : this.setup.lobbySeats.indexOf(seat);
    return i < 0 ? null : (this.setup?.slots[i]?.id ?? null);
  }

  private viewerOf(m: Member): MatchViewer {
    return { id: m.id, seat: this.matchSeatOf(m), send: (msg) => m.send(msg) };
  }

  private viewers(): MatchViewer[] {
    return this.members.map((m) => this.viewerOf(m));
  }

  /** Match seats the computer plays: computer seats, and seats whose player is away. */
  private computerSeats(): ReadonlySet<PlayerId> {
    const out = new Set<PlayerId>();
    if (this.setup === null) return out;
    this.setup.lobbySeats.forEach((index, i) => {
      const s = this.current.seats[index];
      if (s !== undefined && (s.kind === 'Computer' || s.away)) out.add(this.setup!.slots[i]!.id);
    });
    return out;
  }

  /** Match seats whose player is away. */
  private awaySeats(): number[] {
    if (this.setup === null) return [];
    return this.setup.lobbySeats.flatMap((index, i) => (this.current.seats[index]?.away === true ? [this.setup!.slots[i]!.id] : []));
  }

  private matchSeats(): MatchSeat[] {
    const setup = this.setup;
    if (setup === null) return [];
    const computers = this.computerSeats();
    return setup.lobbySeats.map((index, i) => {
      const s = this.current.seats[index] as lobby.Seat;
      const seat = setup.slots[i]!.id;
      return { seat, name: s.name ?? '', team: s.team, computer: computers.has(seat) };
    });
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
      gameId: this.host?.gameId ?? null,
      away: this.awaySeats(),
      requests: this.isHost(m) ? this.requests.map(({ id, name, seat }): SeatRequest => ({ id, name, seat })) : [],
    };
  }

  /** Every member gets its own `room` message. */
  broadcast(): void {
    for (const m of this.members) m.send({ kind: 'room', room: this.infoFor(m) });
    this.draft.sync(); // then, if the turn draft changed, everyone is told
  }

  private lowestConnectedSeat(): lobby.Seat | undefined {
    const ids = new Set(this.members.map((m) => m.id));
    return this.current.seats.find((s) => s.kind === 'Human' && s.peer !== null && ids.has(s.peer));
  }

  /**
   * Keeps the host a connected seated member: when it isn't, the lowest seat held by a connected human is. Whether the
   * host changed.
   */
  private electHost(): boolean {
    const host = this.hostId === null ? undefined : this.members.find((x) => x.id === this.hostId);
    if (host !== undefined && lobby.seatOf(this.current, host.id) !== null) return false;
    const before = this.hostId;
    this.hostId = this.lowestConnectedSeat()?.peer ?? null;
    return this.hostId !== before;
  }

  private attach(m: Member): void {
    this.members.push(m);
    this.emptySince = null;
  }
}
