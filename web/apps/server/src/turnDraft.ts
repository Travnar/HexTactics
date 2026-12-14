// The lobby's turn draft (one per match), held by the server. The draft itself lives in the lobby (`Lobby.turnDraft`)
// and changes only through the lobby's functions; this watches it, tells every member of each change with a `draft`
// message (gameId 0: the lobby's draft, not a match's), and makes the computer seats' picks. The seed stays here: every
// session sent out has `seed: 0n`.
import type { Lobby } from '@shackle/lobby';
import type { ServerMessage } from '@shackle/protocol';
import { type DraftSession, draftDone, draftTurn } from '@shackle/rules';
import type { Timers } from './matchHost';
import type { ServerAi } from './serverAi';

/**
 * Pacing.DraftPick at game speed 1: the pause before a computer seat's turn-draft pick. Copied from
 * apps/client/src/playback/pacing.ts (`roomPacing(1).draftPickMs`, LocalRoom's DRAFT_PICK_MS), since the server doesn't
 * import client code.
 */
export const DRAFT_PICK_MS = 800;

/** The game id of `draft` and `thinking` messages about the lobby's draft. */
export const LOBBY_DRAFT_ID = 0;

/** A connected member: its lobby seat (null if it has none), and how to send it a message. */
export type DraftViewer = { readonly seat: number | null; send(m: ServerMessage): void };

export type TurnDraftOptions = {
  /** The room's lobby now. */
  lobby(): Lobby;
  /** The members connected now. */
  viewers(): Iterable<DraftViewer>;
  /** Puts a computer seat's pick (or, null, its pass) through the lobby; null, or the lobby's reason. */
  pick(seat: number, cardId: string | null): string | null;
  /** Ends the draft after a computer seat failed (the lobby's `cancelTurnDraft`). */
  cancel(): void;
  readonly ai: ServerAi;
  readonly timers: Timers;
  readonly pickMs: number;
};

/** A session as a browser may see it: the seed blanked. */
export const withoutSeed = (d: DraftSession | null): DraftSession | null => (d === null ? null : { ...d, seed: 0n });

/**
 * Watches the lobby's draft. The room calls `sync` after every lobby change. A computer seat's turn is picked
 * `pickMs` after the draft last changed, from a timer (never inside a message handler), and only while a member who
 * holds a lobby seat is connected; seatless members never hold it up or keep it going. The pick is
 * `chooseDraftPick(session, seat, seed * 100n + n)`, n being the number of turns taken so far (`session.log.length`).
 */
export class TurnDraft {
  /** The draft the members were last told about. */
  private shown: DraftSession | null = null;
  private timer: (() => void) | null = null;
  private thinking: number | null = null;
  private closed = false;

  constructor(private readonly opts: TurnDraftOptions) {}

  /**
   * After a lobby change: if the draft changed, every member gets it (`draft`, its own seat, seed blanked) and any
   * computer pick planned for the old draft is dropped. Then the next computer pick is planned.
   */
  sync(): void {
    if (this.closed) return;
    const d = this.opts.lobby().turnDraft;
    if (d !== this.shown) {
      this.stop();
      this.shown = d;
      const session = withoutSeed(d);
      for (const v of this.opts.viewers()) v.send({ kind: 'draft', gameId: LOBBY_DRAFT_ID, seat: v.seat ?? -1, session });
    }
    this.plan();
  }

  /** Drops a planned computer pick (a match is starting, say); `sync` plans again. */
  stop(): void {
    this.timer?.();
    this.timer = null;
    this.setThinking(null);
  }

  /** The room is going away: no more timers or messages. */
  close(): void {
    this.stop();
    this.closed = true;
  }

  private setThinking(seat: number | null): void {
    if (this.thinking === seat) return;
    this.thinking = seat;
    if (!this.closed) for (const v of this.opts.viewers()) v.send({ kind: 'thinking', gameId: LOBBY_DRAFT_ID, seat });
  }

  /** The computer seat whose turn it is, or null. */
  private computerTurn(): { readonly session: DraftSession; readonly seat: number } | null {
    const l = this.opts.lobby();
    const d = l.turnDraft;
    if (d === null || draftDone(d)) return null;
    const seat = draftTurn(d);
    return seat !== null && l.seats[seat]?.kind === 'Computer' ? { session: d, seat } : null;
  }

  private plan(): void {
    if (this.closed || this.timer !== null) return;
    const turn = this.computerTurn();
    const watched = [...this.opts.viewers()].some((v) => v.seat !== null);
    if (turn === null || !watched) return this.setThinking(null);
    this.setThinking(turn.seat);
    let live = true;
    const cancel = this.opts.timers.after(this.opts.pickMs, () => {
      if (!live || this.closed) return;
      this.timer = null;
      try {
        this.step(turn.session);
      } catch (e) {
        // A bug must not take the process down: the draft is cancelled with the error, the room goes on.
        const why = e instanceof Error ? e.message : 'unknown error';
        console.error('server error in a turn-draft timer:', why);
        try {
          this.fail(`Something went wrong on the server: ${why}`);
        } catch (again) {
          this.stop();
          console.error('server error cancelling a turn draft:', again instanceof Error ? again.message : 'unknown error');
        }
      }
    });
    this.timer = () => {
      live = false;
      cancel();
    };
  }

  /** The computer picks from the draft it was planned for (if the draft moved on meanwhile, it plans again). */
  private step(planned: DraftSession): void {
    const turn = this.computerTurn();
    if (turn === null || turn.session !== planned) return this.plan();
    let cardId: string | null;
    try {
      cardId = this.opts.ai.draftPick(turn.session, turn.seat, turn.session.seed * 100n + BigInt(turn.session.log.length));
    } catch (e) {
      return this.fail(e instanceof Error ? e.message : String(e));
    }
    this.setThinking(null);
    const why = this.opts.pick(turn.seat, cardId); // a lobby change: the room calls `sync`, which plans the next pick
    if (why !== null) this.fail(`Computer seat ${turn.seat + 1} made an illegal pick: ${why}`);
  }

  /** A computer pick failed: everyone gets an `error`, and the draft is cancelled rather than left stuck. */
  private fail(message: string): void {
    this.setThinking(null);
    for (const v of this.opts.viewers()) v.send({ kind: 'error', gameId: LOBBY_DRAFT_ID, message });
    this.opts.cancel();
  }
}
