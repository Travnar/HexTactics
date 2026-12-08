// The human's order draft: which of their figures each marker (I, II, III and the Feint) sits on, and which marker is
// picked up. A port of Godot's OrderDraft.cs, made immutable for the UI: every change returns a new draft, and a change
// that does nothing returns the same draft. After the orders are sent it is kept as the markers until each is revealed.
import {
  type AssignOrders, type GameState, type PlayerId, ORDERS_PER_ROUND, assignOrders, livingFiguresOfUnit,
} from '@shackle/rules';

/** I, II, III and the Feint. */
export const ORDER_SLOTS = ORDERS_PER_ROUND + 1;
/** The Feint's slot: never revealed, it stands for no order. */
export const FEINT_SLOT = ORDERS_PER_ROUND;

/** A placed marker: the unit it orders and the figure it is shown on. */
export type OrderSlot = { readonly unitId: string; readonly figureId: number };

const NUMERALS = ['I', 'II', 'III'];

/** A marker's label: I, II and III, then F for the Feint (Godot `Hud.MarkerLabel`). */
export function markerLabel(slot: number): string {
  return slot >= ORDERS_PER_ROUND ? 'F' : (NUMERALS[slot] ?? String(slot + 1));
}

export class OrderDraft {
  private constructor(
    /** Whose orders these are. */
    readonly player: PlayerId,
    /** The marker in each slot, or null. */
    readonly slots: readonly (OrderSlot | null)[],
    /** The marker in hand, placed on the next figure clicked. */
    readonly picked: number | null,
  ) {}

  /** No marker placed. */
  static empty(player: PlayerId): OrderDraft {
    return new OrderDraft(player, Array.from({ length: ORDER_SLOTS }, () => null), null);
  }

  at(slot: number): OrderSlot | null {
    return this.slots[slot] ?? null;
  }

  /** Every marker is placed. */
  get complete(): boolean {
    return this.slots.every((s) => s !== null);
  }

  /** Picks up a marker; picking a placed one takes it off its figure. */
  pick(slot: number): OrderDraft {
    if (slot < 0 || slot >= this.slots.length) return this;
    return new OrderDraft(this.player, this.with(slot, null), slot);
  }

  /**
   * Places the picked marker, or the lowest empty slot when none is picked, on `figureId`, if it is one of the player's
   * living figures. A unit may take more than one marker. Unchanged when every slot is full and nothing is picked.
   */
  placeOn(view: GameState, figureId: number): OrderDraft {
    const f = view.figures.get(figureId);
    if (f === undefined || view.units.get(f.unitId)?.owner !== this.player) return this;
    const slot = this.picked ?? this.slots.findIndex((s) => s === null);
    if (slot < 0) return this;
    return new OrderDraft(this.player, this.with(slot, { unitId: f.unitId, figureId }), null);
  }

  /** A marker dropped on a unit's card: it goes on the unit's first living figure, as a click there would place it. */
  placeOnUnit(view: GameState, slot: number, unitId: string): OrderDraft {
    const u = view.units.get(unitId);
    if (u === undefined || u.owner !== this.player) return this;
    const first = livingFiguresOfUnit(view, u)[0];
    return first === undefined ? this : this.pick(slot).placeOn(view, first.id);
  }

  /** Takes a marker off the board (dragged away, or its order was revealed or skipped). */
  remove(slot: number): OrderDraft {
    if (this.slots[slot] === null && this.picked !== slot) return this;
    return new OrderDraft(this.player, this.with(slot, null), this.picked === slot ? null : this.picked);
  }

  /** A destroyed figure's markers move to `heirId`, a figure of the same unit still standing (null: they stay). */
  moveOff(deadFigureId: number, heirId: number | null): OrderDraft {
    if (heirId === null || this.slotsOnFigure(deadFigureId).length === 0) return this;
    return new OrderDraft(this.player,
      this.slots.map((s) => (s !== null && s.figureId === deadFigureId ? { unitId: s.unitId, figureId: heirId } : s)),
      this.picked);
  }

  /** The slots on a figure, lowest first. */
  slotsOnFigure(figureId: number): number[] {
    return this.slots.flatMap((s, i) => (s !== null && s.figureId === figureId ? [i] : []));
  }

  /** The slots on a unit, lowest first. */
  slotsOnUnit(unitId: string): number[] {
    return this.slots.flatMap((s, i) => (s !== null && s.unitId === unitId ? [i] : []));
  }

  /** The command to send, or null until every marker (the Feint too) is placed. */
  toCommand(): AssignOrders | null {
    if (!this.complete) return null;
    const ids = this.slots.map((s) => s!.unitId);
    return assignOrders(this.player, ids.slice(0, ORDERS_PER_ROUND), ids[FEINT_SLOT]!);
  }

  private with(slot: number, value: OrderSlot | null): (OrderSlot | null)[] {
    const next = [...this.slots];
    next[slot] = value;
    return next;
  }
}
