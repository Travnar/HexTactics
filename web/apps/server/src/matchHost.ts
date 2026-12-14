// The server-held match: the real game state, the commands of the humans in it, the computer seats and their pace. It
// mirrors the client's LocalRoom (apps/client/src/room/localRoom.ts) for many browsers: every command goes through
// `apply`, and every member is sent only its own `viewFor` plus the events. The rules are never re-implemented here.
import { type ServerMessage, seatToAct } from '@shackle/protocol';
import {
  type Army, type Board, type Command, type GameEvent, type GameState, type MatchRules, type PlayerId,
  type PlayerSlot, type UnitCard, apply, createGame, isEliminated, observerView, viewFor,
} from '@shackle/rules';
import type { ServerAi } from './serverAi';
import { DRAFT_PICK_MS } from './turnDraft';

/**
 * Pacing.AiMinThink at game speed 1: the least time between everyone having caught up and a computer seat's move.
 * Copied from apps/client/src/playback/pacing.ts (`roomPacing(1).minThinkMs`, LocalRoom's AI_MIN_THINK_MS), since the
 * server doesn't import client code.
 */
export const AI_MIN_THINK_MS = 600;
/** A computer seat waits at most this long after the last `match` message for browsers that haven't caught up. */
export const CATCH_UP_MAX_MS = 15_000;

export const NOT_STARTED = "The match hasn't started.";
export const NOT_YOUR_SEAT = "That isn't your seat.";
export const UNREADABLE_COMMAND = "The rules couldn't read that command.";

/** A clock and one-shot timers; injected so tests don't wait. `after` returns the cancel function. */
export type Timers = { now(): number; after(ms: number, fn: () => void): () => void };

export const REAL_TIMERS: Timers = {
  now: () => performance.now(),
  after: (ms, fn) => {
    const t = setTimeout(fn, ms);
    return () => clearTimeout(t);
  },
};

/**
 * The pace of computer seats. `draftPickMs` is the pause before a computer's turn-draft pick (DRAFT_PICK_MS in
 * turnDraft.ts); the lobby's draft shares the match's timers and pace.
 */
export type MatchPacing = { readonly minThinkMs: number; readonly catchUpMaxMs: number; readonly draftPickMs: number };

/** Everything a match takes from the server around it. */
export type MatchEnv = { readonly timers: Timers; readonly pacing: MatchPacing };

export const DEFAULT_MATCH_ENV: MatchEnv = {
  timers: REAL_TIMERS,
  pacing: { minThinkMs: AI_MIN_THINK_MS, catchUpMaxMs: CATCH_UP_MAX_MS, draftPickMs: DRAFT_PICK_MS },
};

/**
 * A connected member watching the match. `id` is the member's (stable while it is connected); `seat` its match seat, or
 * null for a member with none (it gets `observerView`).
 */
export type MatchViewer = { readonly id: number; readonly seat: PlayerId | null; send(m: ServerMessage): void };

export type MatchHostOptions = {
  readonly gameId: number;
  readonly seed: bigint;
  readonly board: Board;
  readonly cards: ReadonlyMap<string, UnitCard>;
  readonly slots: readonly PlayerSlot[];
  readonly armies: ReadonlyMap<string, Army>;
  readonly rules: MatchRules;
  /** The match seats the computer plays now: computer seats, and the seats of players who are away. */
  computerSeats(): ReadonlySet<PlayerId>;
  /** The members connected now. */
  viewers(): Iterable<MatchViewer>;
  readonly ai: ServerAi;
  readonly env?: MatchEnv;
  /**
   * Called after an applied command (a human's or the computer's) has gone out to every viewer, before the next computer
   * step is planned: the room hands seats back to players who rejoined here, so the plan sees who plays them now.
   */
  readonly onApplied?: (c: Command) => void;
};

/** Game ids are unique in the server process, so a message for an old game can never match a new one. */
let lastGameId = 0;
export const newGameId = (): number => ++lastGameId;

/**
 * One match. A computer seat acts only once every connected member with a match seat has sent `playbackDone` for
 * every `match` message it was sent (and at least `minThinkMs` after the last of those), or `catchUpMaxMs` after the last `match` message,
 * whichever is first. Members who aren't connected aren't waited for; with nobody connected, nothing happens. A
 * computer step always runs from a timer, never inside another message's handler. After `close` nothing more is sent.
 */
export class MatchHost {
  readonly gameId: number;
  readonly seed: bigint;
  private current: GameState;
  private readonly opts: MatchHostOptions;
  private readonly env: MatchEnv;

  /** `match` messages sent to each viewer (by id) whose playback it hasn't confirmed. */
  private readonly unacked = new Map<number, number>();
  /** When the last `match` message went out, and when a viewer last caught up. */
  private sentAt: number;
  private ackedAt: number;
  /** The pending timer: waiting for browsers to catch up, or a computer seat thinking. */
  private timer: { kind: 'wait' | 'think'; cancel: () => void } | null = null;
  /** The catch-up wait ran out: the computer goes ahead without the stragglers until the next `match` message. */
  private forced = false;
  private thinking: PlayerId | null = null;
  /** A computer seat failed: the error was sent and the computer stops asking (it would fail the same way). */
  private failed = false;
  private closed = false;

  /** Creates the game (throws the rules' reason on a bad setup). Nothing is sent until `start`. */
  constructor(opts: MatchHostOptions) {
    this.opts = opts;
    this.env = opts.env ?? DEFAULT_MATCH_ENV;
    this.gameId = opts.gameId;
    this.seed = opts.seed;
    this.current = createGame(opts.board, opts.cards, opts.armies, opts.slots, opts.seed, opts.rules);
    this.sentAt = this.ackedAt = this.env.timers.now();
    opts.ai.startGame(this.gameId, this.seed);
  }

  /** The real game state. Server only: members get views. */
  get state(): GameState {
    return this.current;
  }

  /** Sends every viewer its first view (no events). */
  start(): void {
    this.broadcast([]);
  }

  /** Sends one viewer the current view (a snapshot, not a replay), e.g. on rejoining; it owes an ack for it. */
  snapshot(viewer: MatchViewer): void {
    if (this.closed) return;
    this.sendTo(viewer, []);
    if (this.thinking !== null) viewer.send({ kind: 'thinking', gameId: this.gameId, seat: this.thinking });
  }

  /**
   * A human's command, already known to be for this game. It must be for the sender's own seat; then the rules decide.
   * A refusal goes to the sender alone; an applied command goes to every viewer with its events.
   */
  command(from: MatchViewer, c: Command): void {
    if (this.closed) return;
    const seat = from.seat;
    if (seat === null || c.player !== seat || this.opts.computerSeats().has(seat)) return this.refuse(from, NOT_YOUR_SEAT);
    let r: ReturnType<typeof apply>;
    try {
      r = apply(this.current, c);
    } catch {
      return this.refuse(from, UNREADABLE_COMMAND);
    }
    if (!r.ok) return this.refuse(from, r.error ?? 'The rules refused that command.');
    this.current = r.state;
    this.broadcast(r.events, c);
  }

  /** A viewer finished showing a `match` message. Messages for another game are ignored. */
  playbackDone(viewerId: number, gameId: number): void {
    if (this.closed || gameId !== this.gameId) return;
    const n = this.unacked.get(viewerId) ?? 0;
    if (n === 0) return;
    this.unacked.set(viewerId, n - 1);
    if (n === 1) this.ackedAt = this.env.timers.now();
    this.replan();
  }

  /**
   * Members came or went, or a seat changed hands (away, back): forget acks of members gone, and look again. With nobody
   * connected every timer stops (a decision under way is dropped) until someone comes back.
   */
  viewersChanged(): void {
    if (this.closed) return;
    const viewers = [...this.opts.viewers()];
    const ids = new Set(viewers.map((v) => v.id));
    for (const id of [...this.unacked.keys()]) if (!ids.has(id)) this.unacked.delete(id);
    if (viewers.length === 0) {
      this.cancelTimer();
      this.thinking = null; // nobody to tell; a viewer coming back hears of the next decision
      return;
    }
    this.replan();
  }

  /** Stops the match: timers are cancelled, and a computer decision under way is dropped. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.cancelTimer();
    this.opts.ai.endGame(this.gameId);
  }

  // ---------- sending ----------

  private message(seat: PlayerId | null, events: readonly GameEvent[]): ServerMessage {
    // A member with no seat sees the match as seat 0 would, with every order and Feint hidden.
    const view = seat === null ? observerView(this.current) : viewFor(this.current, seat);
    return { kind: 'match', gameId: this.gameId, seat: seat ?? 0, view, events };
  }

  private sendTo(v: MatchViewer, events: readonly GameEvent[]): void {
    this.unacked.set(v.id, (this.unacked.get(v.id) ?? 0) + 1);
    v.send(this.message(v.seat, events));
  }

  /**
   * Every viewer gets its own view and the same events (`last` is the command applied, if any); then the next computer
   * seat may get going.
   */
  private broadcast(events: readonly GameEvent[], last: Command | null = null): void {
    for (const v of this.opts.viewers()) this.sendTo(v, events);
    this.sentAt = this.env.timers.now();
    this.forced = false;
    // Whatever was planned predates this message: everyone must see it first.
    this.cancelTimer();
    if (last !== null) this.opts.onApplied?.(last);
    if (this.closed) return;
    this.plan();
  }

  private refuse(to: MatchViewer, error: string): void {
    to.send({ kind: 'refused', gameId: this.gameId, error });
  }

  private emit(m: ServerMessage): void {
    for (const v of this.opts.viewers()) v.send(m);
  }

  private setThinking(seat: PlayerId | null): void {
    if (this.thinking === seat) return;
    this.thinking = seat;
    this.emit({ kind: 'thinking', gameId: this.gameId, seat });
  }

  // ---------- computer seats ----------

  /**
   * The computer seat to act next, or null. While orders are assigned every computer seat without orders answers, in
   * seat order, whatever the humans are doing; during turns it is the active player if the computer plays it.
   */
  private nextComputerSeat(): PlayerId | null {
    const s = this.current;
    const computers = this.opts.computerSeats();
    if (s.phase === 'AssignOrders')
      return s.players.map((p) => p.id).find((id) => computers.has(id) && !isEliminated(s, id) && !s.orders.has(id)) ?? null;
    const seat = seatToAct(s);
    return seat !== null && computers.has(seat) ? seat : null;
  }

  private cancelTimer(): void {
    this.timer?.cancel();
    this.timer = null;
  }

  /**
   * An ack or a member coming or going: a catch-up wait is planned again. A seat already thinking goes on, unless it is
   * no longer the computer's to play or someone (a browser that just came back) now owes an ack.
   */
  private replan(): void {
    if (this.timer?.kind === 'wait') this.cancelTimer();
    else if (this.timer?.kind === 'think' && (this.thinking !== this.nextComputerSeat() || !(this.caughtUp() || this.forced)))
      this.cancelTimer();
    this.plan();
  }

  /** Every connected member who plays a seat has shown every `match` message (a spectator never holds anything up). */
  private caughtUp(): boolean {
    return [...this.opts.viewers()].every((v) => v.seat === null || (this.unacked.get(v.id) ?? 0) === 0);
  }

  private plan(): void {
    if (this.closed || this.failed || this.timer !== null) return;
    const seat = this.nextComputerSeat();
    const viewers = [...this.opts.viewers()];
    // No computer's turn, or nobody to watch (wait for someone to come back).
    if (seat === null || viewers.length === 0) return this.setThinking(null);
    const { now } = this.env.timers;
    const { minThinkMs, catchUpMaxMs } = this.env.pacing;
    if (this.caughtUp() || this.forced) {
      this.setThinking(seat);
      const due = this.forced ? now() : Math.max(this.ackedAt, this.sentAt) + minThinkMs;
      this.setTimer('think', due - now(), () => this.step());
      return;
    }
    this.setThinking(null);
    this.setTimer('wait', this.sentAt + catchUpMaxMs - now(), () => {
      this.forced = true;
      this.plan();
    });
  }

  private setTimer(kind: 'wait' | 'think', ms: number, fn: () => void): void {
    const entry = {
      kind,
      cancel: this.env.timers.after(Math.max(0, ms), () => {
        if (this.timer !== entry || this.closed) return;
        this.timer = null;
        try {
          fn();
        } catch (e) {
          // A bug must not take the process down: this match stops (its error goes to everyone), the room goes on.
          const why = e instanceof Error ? e.message : 'unknown error';
          console.error('server error in a match timer:', why);
          try {
            this.fail(`Something went wrong on the server: ${why}`);
          } catch (again) {
            this.failed = true;
            this.cancelTimer();
            console.error('server error stopping a match:', again instanceof Error ? again.message : 'unknown error');
          }
        }
      }),
    };
    this.timer = entry;
  }

  /** The computer seat decides from its own view, and its command is applied like anyone's. */
  private step(): void {
    const seat = this.nextComputerSeat();
    if (seat === null) return this.plan(); // the seat changed hands meanwhile
    let command: Command;
    try {
      command = this.opts.ai.decide(this.gameId, viewFor(this.current, seat), seat);
    } catch (e) {
      return this.fail(e instanceof Error ? e.message : String(e));
    }
    let r: ReturnType<typeof apply>;
    try {
      r = apply(this.current, command);
    } catch (e) {
      return this.fail(`Computer seat ${seat} sent an illegal command: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (!r.ok) return this.fail(`Computer seat ${seat} sent an illegal command: ${r.error}`);
    this.setThinking(null);
    this.current = r.state;
    this.broadcast(r.events, command);
  }

  /**
   * A computer seat can't go on: everyone gets an `error` (`refused` is only for a member's own command), and the
   * computer stops asking. Humans may still act.
   */
  private fail(message: string): void {
    this.failed = true;
    this.cancelTimer();
    this.setThinking(null); // as LocalRoom: nobody is deciding any more, then the error
    this.emit({ kind: 'error', gameId: this.gameId, message });
  }
}
