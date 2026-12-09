// The offline room: it holds the real game state in the browser, applies commands with @shackle/rules, runs the
// computer seats through an AiRunner, and sends the client only its own view and the events. Stage 4's server
// implements the same RoomConnection.
import { type ClientMessage, type RoomConnection, type ServerMessage, seatToAct } from '@shackle/protocol';
import {
  type Army, type Board, type Command, type DraftSession, type GameEvent, type GameState, type MatchRules,
  type PlayerId, type PlayerSlot, type UnitCard,
  apply, createGame, draftApply, draftDone, draftTurn, picksOf, startDraft, viewFor, whyCannotStartDraft,
} from '@shackle/rules';
import { roomPacing } from '../playback/pacing';
import { type AiRunner } from './aiRunner';

/** Pacing.AiMinThink at game speed 1 (from pacing.ts): the least time between a computer seat's turn showing and its move. */
export const AI_MIN_THINK_MS = roomPacing(1).minThinkMs;
/** Pacing.DraftPick at game speed 1 (from pacing.ts): the pause before a computer seat's turn-draft pick. */
export const DRAFT_PICK_MS = roomPacing(1).draftPickMs;

export type LocalMatchSetup = {
  readonly board: Board;
  readonly cards: ReadonlyMap<string, UnitCard>;
  /**
   * The human's army (card ids), or null for autoplay: every seat is a computer. Under one per match the armies come
   * from the turn draft instead, and a non-null value only marks that a human plays seat 0.
   */
  readonly humanArmy: readonly string[] | null;
  /** Computer opponents, 1 or more, each in its own start zone (free-for-all). */
  readonly opponents: number;
  readonly rules: MatchRules;
  readonly seed: bigint;
  readonly mapId: string;
};

/** Delays in milliseconds; the client scales them by the game speed. */
export type LocalRoomPacing = { readonly minThinkMs: number; readonly draftPickMs: number };

type Handler = (m: ServerMessage) => void;

/** Game ids are unique across rooms, so a shared AI runner never mixes two games up. */
let nextGameId = 1;

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/**
 * `LocalRoom` implements `RoomConnection` in the browser. The human (if any) plays seat 0 from start zone 0; computer
 * seats 1..opponents take zones 1..opponents, each on its own team. A computer seat acts only once the client has sent
 * `playbackDone` for every `match` message it was sent, and at least `minThinkMs` after the last one. While no client is
 * subscribed nothing happens. Every game has an id; a command, pick or AI answer for an older game is ignored.
 */
export class LocalRoom implements RoomConnection {
  /** The human's seat, or null in autoplay. */
  readonly humanSeat: PlayerId | null;
  private readonly setup: LocalMatchSetup;
  private readonly ai: AiRunner;
  private readonly slots: readonly PlayerSlot[];
  private pacing: LocalRoomPacing;

  private id: number;
  private seed: bigint;
  private state: GameState | null = null;
  private draft: DraftSession | null = null;
  /** The armies once known (chosen or drafted); a restart replays them. */
  private armies: ReadonlyMap<string, Army> | null = null;

  private readonly handlers = new Set<Handler>();
  /** `match` messages sent whose playback the client hasn't confirmed. */
  private unacked = 0;
  private ackedAt = 0;
  /** Bumped by every restart and close: async work started under an older token is dropped. */
  private token = 0;
  /** The computer seat deciding right now, if any. */
  private thinking: PlayerId | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** An answer that arrived while paused. */
  private held: (() => void) | null = null;
  private paused = false;
  private closed = false;
  /** The room or a computer seat failed (an error or an illegal command): the room stops asking until a restart. */
  private failed = false;

  constructor(setup: LocalMatchSetup, ai: AiRunner, pacing: Partial<LocalRoomPacing> = {}) {
    const zones = setup.board.startZones.length;
    if (!Number.isInteger(setup.opponents) || setup.opponents < 1 || setup.opponents + 1 > zones)
      throw new RangeError(`This map has room for 1 to ${zones - 1} computer opponents.`);
    this.setup = setup;
    this.ai = ai;
    this.pacing = { minThinkMs: AI_MIN_THINK_MS, draftPickMs: DRAFT_PICK_MS, ...pacing };
    this.humanSeat = setup.humanArmy === null ? null : 0;
    this.slots = Array.from({ length: setup.opponents + 1 }, (_, seat) =>
      ({ id: seat, team: seat, armyId: `seat-${seat}`, startZone: seat }));
    this.id = nextGameId++;
    this.seed = setup.seed;
    this.ai.startGame(this.id, this.seed);
    this.begin();
  }

  /** The current game's id. */
  get gameId(): number {
    return this.id;
  }

  /** The seat whose view the client gets: the human's, or seat 0's when every seat is a computer. */
  private get viewer(): PlayerId {
    return this.humanSeat ?? 0;
  }

  // ---------- RoomConnection ----------

  onMessage(handler: Handler): () => void {
    const first = this.handlers.size === 0;
    this.handlers.add(handler);
    // Catch the new subscriber up. A first subscriber owes an ack for the snapshot; an extra observer doesn't.
    if (this.draft !== null) handler({ kind: 'draft', gameId: this.id, seat: this.viewer, session: this.draft });
    if (this.state !== null) {
      handler(this.matchMessage(this.state, []));
      if (first) this.unacked = 1;
    }
    if (this.thinking !== null) handler({ kind: 'thinking', gameId: this.id, seat: this.thinking });
    this.schedule();
    return () => {
      if (!this.handlers.delete(handler)) return;
      if (this.handlers.size === 0) this.unacked = 0; // the client is gone, and its acks with it
    };
  }

  send(m: ClientMessage): void {
    if (this.closed || m.gameId !== this.id) return;
    switch (m.kind) {
      case 'playbackDone':
        if (this.unacked > 0 && --this.unacked === 0) this.ackedAt = now();
        this.schedule();
        return;
      case 'command':
        this.humanCommand(m.command);
        return;
      case 'draftPick':
        this.humanDraftPick(m.cardId);
        return;
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.stop();
    this.handlers.clear();
    this.ai.endGame(this.id);
  }

  // ---------- controls ----------

  /** A new game with a new id and seed and the same armies (a rematch, or Restart match). */
  restart(seed: bigint): void {
    if (this.closed) return;
    this.stop();
    this.ai.endGame(this.id);
    this.id = nextGameId++;
    this.seed = seed;
    this.ai.startGame(this.id, this.seed);
    this.state = null;
    this.draft = null;
    this.unacked = 0;
    if (this.armies !== null) this.startMatch(this.armies);
    else this.begin();
  }

  /** While paused no computer seat moves or picks; an answer that arrives meanwhile waits for `setPaused(false)`. */
  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) return;
    const held = this.held;
    this.held = null;
    if (held !== null) held();
    this.schedule();
  }

  /** Changes the delays (for the game-speed setting). */
  setPacing(pacing: Partial<LocalRoomPacing>): void {
    this.pacing = { ...this.pacing, ...pacing };
  }

  /** The real game state. Tests only: the client must use the messages. */
  debugState(): GameState | null {
    return this.state;
  }

  // ---------- the game ----------

  private stop(): void {
    this.token++;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.held = null;
    this.thinking = null;
    this.failed = false;
  }

  /** Starts the turn draft under one per match; otherwise picks the computers' armies and starts the match. */
  private begin(): void {
    const { cards, rules, board } = this.setup;
    if (rules.draftStyle === 'OnePerMatch') {
      const seats = this.slots.map((s) => ({ seat: s.id, zoneSize: board.startZones[s.startZone]!.length }));
      const why = whyCannotStartDraft(cards, rules, seats);
      if (why !== null) { this.fail(why); return; }
      this.draft = startDraft(cards, rules, seats, this.seed);
      this.afterDraftChange();
      return;
    }
    const token = this.token;
    const gameSeed = this.seed;
    const picks = this.slots.map((slot) =>
      slot.id === this.humanSeat
        ? Promise.resolve(this.setup.humanArmy!)
        : this.ai.chooseArmy(cards, rules.armyPoints, board.startZones[slot.startZone]!.length,
          gameSeed * 16n + BigInt(slot.id), rules.draftStyle));
    Promise.all(picks).then((ids) => {
      if (token !== this.token || this.closed) return;
      const empty = ids.findIndex((x) => x.length === 0);
      if (empty >= 0) {
        this.fail(`Seat ${empty + 1} has no army.`);
        return;
      }
      this.startMatch(this.armiesFrom(ids));
    }, (e: unknown) => {
      if (token !== this.token || this.closed) return;
      this.fail(errorText(e));
    });
  }

  private armiesFrom(ids: readonly (readonly string[])[]): ReadonlyMap<string, Army> {
    return new Map(this.slots.map((slot) => [slot.armyId, {
      id: slot.armyId,
      name: slot.id === this.humanSeat ? 'Your army' : `Computer ${slot.id}`,
      cardIds: ids[slot.id]!,
    }] as const));
  }

  private startMatch(armies: ReadonlyMap<string, Army>): void {
    const { board, cards, rules } = this.setup;
    let state: GameState;
    try {
      state = createGame(board, cards, armies, this.slots, this.seed, rules);
    } catch (e) {
      this.fail(errorText(e));
      return;
    }
    this.armies = armies;
    this.state = state;
    this.sendMatch([]);
  }

  private matchMessage(state: GameState, events: readonly GameEvent[]): ServerMessage {
    return { kind: 'match', gameId: this.id, seat: this.viewer, view: viewFor(state, this.viewer), events };
  }

  /** Sends the view after a change, then lets the next computer seat act once it has been shown. */
  private sendMatch(events: readonly GameEvent[]): void {
    if (this.handlers.size > 0) this.unacked++;
    this.emit(this.matchMessage(this.state!, events));
    this.schedule();
  }

  private emit(m: ServerMessage): void {
    for (const h of [...this.handlers]) h(m);
  }

  private refuse(error: string): void {
    this.emit({ kind: 'refused', gameId: this.id, error });
  }

  private humanCommand(command: Command): void {
    if (this.state === null) return this.refuse('The match has not started.');
    if (this.humanSeat === null) return this.refuse('Every seat is played by the computer.');
    if (command.player !== this.humanSeat) return this.refuse('You can only act for your own seat.');
    const r = apply(this.state, command);
    if (!r.ok) return this.refuse(r.error ?? 'The rules refused that command.');
    this.state = r.state;
    this.sendMatch(r.events);
  }

  private humanDraftPick(cardId: string | null): void {
    if (this.draft === null) return this.refuse('No draft is running.');
    if (this.humanSeat === null) return this.refuse('Every seat is played by the computer.');
    const error = this.draftAct(this.humanSeat, cardId);
    if (error !== null) this.refuse(error);
  }

  /** A pick, or (null) a pass, for `seat`. Returns the rules' error, or null when it was taken. */
  private draftAct(seat: number, cardId: string | null): string | null {
    const r = draftApply(this.draft!, cardId === null
      ? { type: 'DraftPass', seat }
      : { type: 'DraftPick', seat, cardId });
    if (r.error !== null) return r.error;
    this.draft = r.session;
    this.afterDraftChange();
    return null;
  }

  /** Shows the draft; when everyone has passed, starts the match with the drafted armies. */
  private afterDraftChange(): void {
    const s = this.draft!;
    this.emit({ kind: 'draft', gameId: this.id, seat: this.viewer, session: s });
    if (!draftDone(s)) { this.schedule(); return; }
    // Card-list order, the order figures deploy in.
    const ids = this.slots.map((slot) => {
      const picks = picksOf(s, slot.id);
      return [...s.cards.keys()].filter((id) => picks.includes(id));
    });
    this.draft = null;
    this.startMatch(this.armiesFrom(ids));
  }

  /** Starts the next computer seat's work if it is a computer's turn and the client has caught up. */
  private schedule(): void {
    if (this.closed || this.paused || this.failed || this.thinking !== null || this.timer !== null || this.held !== null) return;
    if (this.handlers.size === 0) return;
    const token = this.token;

    if (this.draft !== null) {
      const seat = draftTurn(this.draft);
      if (seat === null || seat === this.humanSeat) return;
      const session = this.draft;
      this.thinking = seat;
      this.emit({ kind: 'thinking', gameId: this.id, seat });
      this.timer = setTimeout(() => {
        this.timer = null;
        const pickSeed = (this.seed << 16n) + BigInt(session.log.length);
        this.ai.draftPick(this.id, session, seat, pickSeed).then(
          (cardId) => this.answer(token, () => {
            if (this.draft !== session) return;
            const error = this.draftAct(seat, cardId);
            if (error !== null) this.fail(`Computer seat ${seat} made an illegal pick: ${error}`);
          }),
          (e: unknown) => this.answer(token, () => this.fail(errorText(e))),
        );
      }, this.pacing.draftPickMs);
      return;
    }

    const state = this.state;
    if (state === null || this.unacked > 0) return;
    const seat = seatToAct(state);
    if (seat === null || seat === this.humanSeat) return;
    this.thinking = seat;
    this.emit({ kind: 'thinking', gameId: this.id, seat });
    const earliest = this.ackedAt + this.pacing.minThinkMs;
    this.ai.decide(this.id, viewFor(state, seat), seat).then(
      (command) => {
        if (token !== this.token) return;
        const run = (): void => this.answer(token, () => {
          if (this.state !== state) return;
          const r = apply(state, command);
          if (!r.ok) {
            this.fail(`Computer seat ${seat} sent an illegal command: ${r.error}`);
            return;
          }
          this.state = r.state;
          this.sendMatch(r.events);
        });
        const wait = earliest - now();
        if (wait > 0) this.timer = setTimeout(() => { this.timer = null; run(); }, wait);
        else run();
      },
      (e: unknown) => this.answer(token, () => this.fail(errorText(e))),
    );
  }

  /**
   * The room or a computer seat can't go on: say why with an `error` message (`refused` is only for the client's own
   * commands) and stop asking (asking again would fail the same way).
   */
  private fail(message: string): void {
    this.failed = true;
    this.emit({ kind: 'error', gameId: this.id, message });
  }

  /** Runs a computer seat's answer unless its game is gone; holds it while paused. */
  private answer(token: number, act: () => void): void {
    if (token !== this.token || this.closed) return;
    const run = (): void => {
      if (token !== this.token || this.closed) return;
      this.thinking = null;
      this.emit({ kind: 'thinking', gameId: this.id, seat: null });
      act();
      this.schedule();
    };
    if (this.paused) this.held = run;
    else run();
  }
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
