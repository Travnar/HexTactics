// The match screen's store, on top of a RoomConnection. It holds only what the room sends: the client's view, the events
// to play, the turn draft, and whether a computer seat is thinking. Event batches queue for playback; the table shows
// the view before the head batch until its playback finishes, and the human may act only when the queue is empty and it
// is their activation or their orders to give (Godot HumanTurnController.CanAct). Pure: no DOM, no Three.js.
import { type ClientMessage, type RoomConnection, type ServerMessage } from '@shackle/protocol';
import {
  type Command, type DraftSession, type GameEvent, type GameState, type Hex, type PlayerId,
  activePlayer, apply, endActivation, hexEq, isEliminated,
} from '@shackle/rules';
import { OrderDraft } from './orders';
import {
  type Intent, type Selection, NO_INTENT, NO_SELECTION, aimSelection, backOut, confirmCommand, facingCommand,
  keptSelection, selectFigure, turnIntent, withLeap,
} from './turnIntent';

/** One `match` message waiting to be shown: its events, and the view once they have played. */
/** One applied command's events and the view after them. `endedUnit` is the unit whose activation the human just
 * ended with this command: playback first says its turn is over (Godot GameController.OnApplied). */
export type Batch = { readonly events: readonly GameEvent[]; readonly viewAfter: GameState; readonly endedUnit?: string };

/** An order turned face up by playback (its turn started, or was skipped) before the batch's view is shown. */
/** An order's marker turned face up during playback; `unitId` is the unit whose turn it is (a started turn). */
export type MarkerReveal = { readonly player: PlayerId; readonly orderIndex: number; readonly skipped: boolean; readonly unitId?: string };

export type MatchModelOptions = {
  /** Watching an all-computer match: the client never acts. */
  readonly spectator?: boolean;
  /**
   * The seat this client plays, when the room says so apart from the match messages (online: `matchStart.yourSeat`,
   * read as each `match` message arrives). Null watches: no controls, no seat's perspective, whatever seat the message
   * names (an observer's says 0). Left out, the seat is the match message's.
   */
  readonly seat?: () => PlayerId | null;
  /** False while the client must not act although it is its turn (online: its seat is still away). */
  readonly mayAct?: () => boolean;
};

export class MatchModel {
  private readonly room: RoomConnection;
  private readonly spectator: boolean;
  private readonly seatOf: (() => PlayerId | null) | null;
  private readonly mayAct: (() => boolean) | null;
  private readonly listeners = new Set<() => void>();
  private readonly off: () => void;
  /** Game ids already left behind: late messages for them are ignored. */
  private readonly oldGames = new Set<number>();

  private _gameId: number | null = null;
  private _view: GameState | null = null;
  private _seat: PlayerId | null = null;
  private _queue: Batch[] = [];
  /** The unit whose activation the human's End activation (awaiting its answer) ends. */
  private endingUnit: string | null = null;
  private _selection: Selection = NO_SELECTION;
  private _hovered: Hex | null = null;
  private _refusal: string | null = null;
  private _error: string | null = null;
  private _thinking: PlayerId | null = null;
  private _draft: DraftSession | null = null;
  private _orders: OrderDraft | null = null;
  private _reveals: MarkerReveal[] = [];
  /** A command was sent and the room hasn't answered yet. */
  private awaiting = false;
  private cached: { view: GameState; selection: Selection; hovered: Hex | null; intent: Intent } | null = null;

  constructor(room: RoomConnection, options: MatchModelOptions = {}) {
    this.room = room;
    this.spectator = options.spectator ?? false;
    this.seatOf = options.seat ?? null;
    this.mayAct = options.mayAct ?? null;
    this.off = room.onMessage((m) => this.receive(m));
  }

  // ---------- state ----------

  get gameId(): number | null { return this._gameId; }
  /** The view the table shows: the one before the head batch, until its playback finishes. */
  get view(): GameState | null { return this._view; }
  get seat(): PlayerId | null { return this._seat; }
  /** Event batches waiting to be played, oldest first. */
  get queue(): readonly Batch[] { return this._queue; }
  get selection(): Selection { return this._selection; }
  get hovered(): Hex | null { return this._hovered; }
  /** Why the rules refused the human's last command, until their next action. */
  get refusal(): string | null { return this._refusal; }
  /** The room or a computer seat failed (for example the computer opponent hit an error). */
  get error(): string | null { return this._error; }
  /** The computer seat deciding now, if any. */
  get thinking(): PlayerId | null { return this._thinking; }
  /** The turn draft (one per match), while it runs. */
  get draft(): DraftSession | null { return this._draft; }
  /** The human's orders this round: being placed, then kept as markers until revealed. Null when there are none. */
  get orders(): OrderDraft | null { return this._orders; }

  /**
   * Orders playback has revealed in the head batch so far, in the order their banners showed (Godot OrderMarkers
   * takes markers off in step with the banners). Cleared when the batch's view is shown, which then has them itself.
   */
  get reveals(): readonly MarkerReveal[] { return this._reveals; }

  /** Whether the human may act: nothing is playing or awaited, and it is their activation or their orders to give. */
  canAct(): boolean {
    const v = this._view;
    if (this.spectator || v === null || this._seat === null || this._queue.length > 0 || this.awaiting) return false;
    if (this.mayAct !== null && !this.mayAct()) return false;
    if (v.phase === 'Turns') return v.current !== null && activePlayer(v) === this._seat;
    if (v.phase === 'AssignOrders') return !isEliminated(v, this._seat) && !v.orders.has(this._seat);
    return false;
  }

  canEndActivation(): boolean {
    return this.canAct() && this._view!.phase === 'Turns';
  }

  /** What to highlight and what a click on the hovered hex would do; empty while the human can't act. */
  intent(): Intent {
    const v = this._view;
    if (v === null || !this.canAct() || v.phase !== 'Turns') return NO_INTENT;
    const c = this.cached;
    if (c !== null && c.view === v && c.selection === this._selection && c.hovered === this._hovered) return c.intent;
    const intent = turnIntent(v, this._seat!, this._selection, this._hovered);
    this.cached = { view: v, selection: this._selection, hovered: this._hovered, intent };
    return intent;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  dispose(): void {
    this.off();
    this.listeners.clear();
  }

  // ---------- input ----------

  /** Selects one of the human's figures if it can act now; null clears the selection. */
  select(figureId: number | null): void {
    if (!this.turnInput()) return;
    this._refusal = null;
    this._selection = figureId === null ? NO_SELECTION : (selectFigure(this._view!, this._seat!, figureId) ?? this._selection);
    this.changed();
  }

  /** The hex under the pointer, or null. */
  hover(hex: Hex | null): void {
    if (hex === this._hovered || (hex !== null && this._hovered !== null && hexEq(hex, this._hovered))) return;
    this._hovered = hex;
    this.changed();
  }

  /** A click on a hex or a figure. Placing orders, a click on your figure takes the picked (or next) marker. */
  click(target: Hex | number): void {
    if (!this.canAct()) return;
    const v = this._view!;
    let hex: Hex;
    if (typeof target === 'number') {
      const f = v.figures.get(target);
      if (f === undefined) return;
      hex = f.hex;
    } else hex = target;
    if (v.phase === 'AssignOrders') {
      if (typeof target !== 'number') return; // only figures (and cards) take markers
      const next = this._orders?.placeOn(v, target);
      if (next === undefined || next === this._orders) return;
      this._refusal = null;
      this._orders = next;
      this.changed();
      return;
    }
    const i = turnIntent(v, this._seat!, this._selection, hex);
    this._refusal = null;
    if (i.click !== null) { this.send(i.click); return; }
    if (i.next !== null) this._selection = i.next;
    this.changed();
  }

  /** A facing arrow: land a pinned move facing it, or turn the selected figure in place. */
  chooseFacing(facing: number): void {
    if (!this.turnInput()) return;
    const c = facingCommand(this._view!, this._seat!, this._selection, facing);
    if (c !== null) this.send(c);
  }

  /** A special attack's button: aim it. */
  aim(abilityId: string): void {
    if (!this.turnInput()) return;
    const next = aimSelection(this._view!, this._seat!, this._selection, abilityId);
    if (next === null) return;
    this._selection = next;
    this.changed();
  }

  /** The move panel's Use Leap toggle, for a pinned move. */
  toggleLeap(on: boolean): void {
    if (!this.turnInput()) return;
    const next = withLeap(this._view!, this._seat!, this._selection, on);
    if (next === null) return;
    this._selection = next;
    this.changed();
  }

  /** Roll (the attack preview), Move (a pinned move) or a pinned aim's use. */
  confirm(): void {
    if (!this.turnInput()) return;
    const c = confirmCommand(this._view!, this._seat!, this._selection);
    if (c !== null) this.send(c);
  }

  /** Esc: cancels an aim or the attack preview, or unpins a move. False if none was up. */
  back(): boolean {
    const next = backOut(this._selection);
    if (next === null) return false;
    this._selection = next;
    this.changed();
    return true;
  }

  /** The order tray changed the draft (a marker picked up, dropped on a card or dragged off). */
  setOrders(draft: OrderDraft): void {
    if (!this.canAct() || this._view!.phase !== 'AssignOrders' || draft.player !== this._seat || draft === this._orders) return;
    this._orders = draft;
    this.changed();
  }

  /** Sends the orders, if all four markers are placed and the rules take them. Returns whether they were sent. */
  assignOrders(draft: OrderDraft): boolean {
    if (!this.canAct() || this._view!.phase !== 'AssignOrders' || draft.player !== this._seat) return false;
    const c = draft.toCommand();
    if (c === null) return false;
    const refused = ordersRefusal(this._view!, c);
    if (refused !== null) {
      // The rules' reason goes in the HUD, as for any refused command (Review Focus 2).
      this._refusal = refused;
      this.changed();
      return false;
    }
    this._orders = draft;
    this.send(c);
    return true;
  }

  endActivation(): void {
    if (!this.canEndActivation()) return;
    // Read before the new view comes: once the activation ends, the view's current unit is the next one.
    this.endingUnit = this._view!.current?.unitId ?? null;
    this.send(endActivation(this._seat!));
  }

  /** A turn-draft pick, or (null) a pass. */
  draftPick(cardId: string | null): void {
    if (this._gameId !== null && this._draft !== null) this.post({ kind: 'draftPick', gameId: this._gameId, cardId });
  }

  /** Playback reached a turn's banner: that order's marker turns face up now, before the batch ends. */
  revealMarker(player: PlayerId, orderIndex: number, skipped = false, unitId?: string): void {
    if (this._queue.length === 0) return;
    this._reveals = [...this._reveals, unitId === undefined ? { player, orderIndex, skipped } : { player, orderIndex, skipped, unitId }];
    this.changed();
  }

  /** The head batch has played: the table now shows its view, and the room hears that it was shown. */
  playbackFinished(): void {
    if (this._queue.length === 0) return;
    this.showHead();
    this.drainEmpty();
    this.changed();
  }

  // ---------- the room ----------

  private turnInput(): boolean {
    return this.canAct() && this._view!.phase === 'Turns';
  }

  private send(command: Command): void {
    this.awaiting = true;
    this._refusal = null;
    this.post({ kind: 'command', gameId: this._gameId!, command });
    this.changed();
  }

  private post(m: ClientMessage): void {
    this.room.send(m);
  }

  private receive(m: ServerMessage): void {
    if (this.oldGames.has(m.gameId)) return;
    if (m.gameId !== this._gameId) this.newGame(m.gameId);
    switch (m.kind) {
      case 'match':
        this.awaiting = false;
        this._seat = this.seatOf === null ? m.seat : this.seatOf();
        this._queue.push(this.endingUnit === null
          ? { events: m.events, viewAfter: m.view }
          : { events: m.events, viewAfter: m.view, endedUnit: this.endingUnit });
        this.endingUnit = null;
        // Nothing to show yet, or nothing to play: show it at once.
        if (this._view === null) this.showHead();
        this.drainEmpty();
        break;
      case 'refused':
        // The rules turned the human's command down: say why, drop the selection, change nothing on the table.
        this.awaiting = false;
        this.endingUnit = null;
        this._refusal = m.error;
        this._selection = NO_SELECTION;
        break;
      case 'error':
        this.awaiting = false;
        this.endingUnit = null;
        this._error = m.message;
        break;
      case 'thinking':
        this._thinking = m.seat;
        break;
      case 'draft':
        this._draft = m.session;
        break;
    }
    this.changed();
  }

  private newGame(gameId: number): void {
    if (this._gameId !== null) this.oldGames.add(this._gameId);
    this._gameId = gameId;
    this._view = null;
    this._seat = null;
    this._queue = [];
    this._selection = NO_SELECTION;
    this._refusal = null;
    this._error = null;
    this._thinking = null;
    this._draft = null;
    this._orders = null;
    this._reveals = [];
    this.awaiting = false;
    this.endingUnit = null;
    this.cached = null;
  }

  /** Shows the head batch's view and acks it. */
  private showHead(): void {
    const b = this._queue.shift()!;
    this._view = b.viewAfter;
    this._reveals = [];
    this.followOrders(b.events, b.viewAfter);
    this._selection = this._seat === null ? NO_SELECTION : keptSelection(b.viewAfter, this._seat, this._selection);
    this.post({ kind: 'playbackDone', gameId: this._gameId! });
  }

  /** Batches with no events have nothing to play: show them as soon as they reach the head. */
  private drainEmpty(): void {
    while (this._queue.length > 0 && this._queue[0]!.events.length === 0) this.showHead();
  }

  /** Markers come off as their orders are revealed or skipped and go at the end of the round; a fresh draft each round. */
  private followOrders(events: readonly GameEvent[], view: GameState): void {
    const me = this._seat;
    if (me === null) return;
    for (const e of events) {
      if (this._orders === null) break;
      if ((e.type === 'TurnStarted' || e.type === 'TurnSkipped') && e.player === me) this._orders = this._orders.remove(e.orderIndex);
      else if (e.type === 'RoundEnded') this._orders = null;
      else if (e.type === 'FigureDestroyed') {
        const slots = this._orders.slotsOnFigure(e.figureId);
        if (slots.length === 0) continue;
        const unit = view.units.get(this._orders.at(slots[0]!)!.unitId);
        const heir = unit?.figureIds.find((id) => id !== e.figureId && view.figures.has(id)) ?? null;
        this._orders = this._orders.moveOff(e.figureId, heir);
      }
    }
    if (view.phase === 'AssignOrders' && !view.orders.has(me) && !isEliminated(view, me) && this._orders === null)
      this._orders = OrderDraft.empty(me);
  }

  private changed(): void {
    for (const fn of [...this.listeners]) fn();
  }
}

/**
 * Why the rules refuse these orders, or null if they take them. `apply` runs on the client's view. Offline the human
 * is seat 0 and assigns first, so the round never starts here. Online (Stage 4) a later seat's orders could complete
 * the round, and the initiative roll would then run over opponents' blanked orders: a throw there means the order
 * checks themselves passed. Stage 4 should check only the orders, or leave the refusal to the room.
 */
function ordersRefusal(view: GameState, c: Command): string | null {
  try {
    const r = apply(view, c);
    return r.ok ? null : (r.error ?? 'The rules refused these orders.');
  } catch {
    return null;
  }
}
