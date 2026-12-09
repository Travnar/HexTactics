// What lies on a unit's card, read from the view as one player may see it: the order markers (Godot CardTable.Markers)
// and the life, wounds and figures (Godot CardTokens.Show). Pure: the cards only draw what these return.
//
// Your own markers show their faces: the draft while you place them, then your committed orders, the Feint as F. Allies'
// show the same way, tagged with the ally's name. An opponent's order shows its face only once the rules reveal it;
// until then the view holds a blank in its place, so all the table can show is how many of that player's markers are
// still face down (`hiddenMarkers`), as backs beside their name. Which card each lies on is not in the view.
import {
  type GameState, type PlayerId, type Unit, HIDDEN, ORDERS_PER_ROUND, areEnemies, livingFiguresOfUnit,
} from '@shackle/rules';
import { type MarkerReveal } from '../match/matchModel';
import { FEINT_SLOT, type OrderDraft, markerLabel } from '../match/orders';

/** Pending (placed, still to play), playing (its turn now), played (its turn is over) or face down (an opponent's, unrevealed). */
export type MarkerState = 'pending' | 'playing' | 'played' | 'faceDown';

/**
 * One order marker on a card: its face ("I", "II", "III" or "F"), its look, and the order slot when it is one of the
 * viewer's own (which can be picked up while placing orders), else -1. `ally` names the ally whose marker it is.
 */
export type MarkerToken = { readonly face: string; readonly state: MarkerState; readonly slot: number; readonly ally?: string };

/** A face-down marker: no face is ever given for it. */
export const FACE_DOWN: MarkerToken = { face: '', state: 'faceDown', slot: -1 };

/**
 * The markers on `unit`'s card as `me` may see them, in slot order: its orders, then the Feint. `reveals` are orders
 * playback has turned up since `view` (MatchModel.reveals): the latest started is playing, every other one played.
 */
export function unitMarkers(
  view: GameState, me: PlayerId | null, unit: Unit, draft: OrderDraft | null, allyName: (p: PlayerId) => string,
  reveals: readonly MarkerReveal[] = [],
): MarkerToken[] {
  const owner = unit.owner;
  const own = me !== null && owner === me;
  const ally = me !== null && !own && !areEnemies(view, owner, me);
  const tag = ally ? { ally: allyName(owner) } : {};
  const committed = view.orders.get(owner);
  const orders: readonly (string | null)[] | null = committed !== undefined
    ? committed.map((id) => (id === HIDDEN ? null : id))
    : own && draft !== null ? draft.slots.slice(0, ORDERS_PER_ROUND).map((s) => s?.unitId ?? null) : null;

  const markers: MarkerToken[] = [];
  if (orders !== null) {
    const seat = view.turnOrder.indexOf(owner);
    const turns = view.phase === 'Turns' && seat >= 0;
    const playing = view.current !== null;
    orders.forEach((id, k) => {
      if (id !== unit.id) return;
      const turn = k * view.turnOrder.length + seat;
      let state: MarkerState = turns && turn === view.turnIndex && playing ? 'playing'
        : turns && (turn < view.turnIndex || (turn === view.turnIndex && !playing)) ? 'played'
        : 'pending';
      if (reveals.length > 0) {
        const last = reveals[reveals.length - 1]!;
        const revealed = reveals.some((r) => r.player === owner && r.orderIndex === k);
        // A newer turn has begun: the one playing before it is over.
        if (state === 'playing') state = 'played';
        if (revealed) state = last.player === owner && last.orderIndex === k && !last.skipped ? 'playing' : 'played';
      }
      markers.push({ face: markerLabel(k), state, slot: own ? k : -1, ...tag });
    });
  }
  const feint = own ? (view.feints.get(owner) ?? (committed === undefined ? draft?.at(FEINT_SLOT)?.unitId : undefined))
    : ally ? view.feints.get(owner) : undefined;
  if (feint === unit.id) markers.push({ face: markerLabel(FEINT_SLOT), state: 'pending', slot: own ? FEINT_SLOT : -1, ...tag });
  return markers;
}

/** How many of `p`'s order markers are still face down to `me`: their orders the view blanks, less those playback has revealed. */
export function hiddenMarkers(view: GameState, me: PlayerId | null, p: PlayerId, reveals: readonly MarkerReveal[] = []): number {
  if (me !== null && (p === me || !areEnemies(view, p, me))) return 0;
  const orders = view.orders.get(p) ?? [];
  return orders.filter((id, k) => id === HIDDEN && !reveals.some((r) => r.player === p && r.orderIndex === k)).length;
}

/** What a card shows of its unit as it stands: life left over total, a hero's wounds, a squad's figures, fallen. */
export type CardTokens = {
  readonly life: readonly [number, number];
  readonly wounds: number;
  readonly figures: readonly [number, number];
  readonly fallen: boolean;
};

export function cardTokens(view: GameState, unit: Unit): CardTokens {
  const card = view.cards.get(unit.cardId)!;
  const living = livingFiguresOfUnit(view, unit);
  if (card.kind === 'Squad')
    return { life: [living.length, card.figureCount], wounds: 0, figures: [living.length, card.figureCount], fallen: living.length === 0 };
  const wounds = living.length > 0 ? living[0]!.wounds : card.life;
  return { life: [card.life - wounds, card.life], wounds: living.length > 0 ? wounds : 0, figures: [living.length, 1], fallen: living.length === 0 };
}
