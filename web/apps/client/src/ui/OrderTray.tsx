// The marker holder beside your row of cards while you place orders (Godot OrderTray.cs): the coins I, II and III, and
// the Feint, which is never revealed, then Confirm orders. Drag a coin onto one of your cards, or click it to pick it
// up and then click a card or a figure. Placed coins dim; the picked one glows. Confirm is enabled once every coin is
// placed. The tray only edits an OrderDraft: `onChange` gets each new draft, `onConfirm` the finished one.
import { useLayoutEffect, useRef } from 'preact/hooks';
import { type GameState } from '@shackle/rules';
import { FEINT_SLOT, type OrderDraft, markerLabel } from '../match/orders';
import { type Rect } from './layout';
import { numeral } from './names';
import { cancelCoinDrag, startCoinDrag } from './orderDrag';

export type OrderTrayProps = {
  readonly draft: OrderDraft;
  readonly round: number;
  /** You may place orders now (the model's canAct in AssignOrders). */
  readonly enabled: boolean;
  /** A unit's name, for a placed coin's tooltip. */
  readonly unitName: (unitId: string) => string;
  readonly onChange: (draft: OrderDraft) => void;
  readonly onConfirm: (draft: OrderDraft) => void;
  /** Where the tray sits (the layout's orderTray); in the flow when absent. */
  readonly rect?: Rect;
};

/** A click on your unit's card while placing orders: the picked marker (or the lowest empty one) goes on it. */
export function placeOnCard(draft: OrderDraft, view: GameState, unitId: string): OrderDraft {
  const slot = draft.picked ?? draft.slots.indexOf(null);
  return slot < 0 ? draft : draft.placeOnUnit(view, slot, unitId);
}

export function OrderTray(props: OrderTrayProps) {
  const { draft } = props;
  const latest = useRef(draft);
  latest.current = draft;
  useLayoutEffect(() => cancelCoinDrag, []); // the tray closing (orders sent, a new phase) drops a drag in progress
  const style = props.rect === undefined ? undefined : {
    position: 'absolute', left: `${props.rect.left}px`, top: `${props.rect.top}px`, width: `${props.rect.width}px`, height: `${props.rect.height}px`,
  };
  return (
    <div class="panel order-tray" style={style}>
      <div class="heading">Round {props.round} · place orders</div>
      <div class="hint" title="Drag I, II, III and the Feint onto your cards, or pick one and click a card or figure. The Feint is never revealed.">
        Drag each coin onto one of your cards. The Feint is never revealed.
      </div>
      <div class="coin-row">
        {draft.slots.map((placed, slot) => {
          const face = markerLabel(slot);
          const what = slot >= FEINT_SLOT
            ? 'The Feint: never revealed, it does nothing but keep your opponents guessing.' : `Order ${numeral(slot)}.`;
          const picked = draft.picked === slot;
          return (
            <div class="tray-slot">
              <div
                class={`coin tray-coin movable ${picked ? 'picked' : ''} ${placed !== null && !picked ? 'placed' : ''}`}
                aria-label={slot >= FEINT_SLOT ? 'Feint' : `Order ${face}`}
                title={placed !== null ? `${what} On ${props.unitName(placed.unitId)}: drag it elsewhere, or click to pick it up.` : what}
                onPointerDown={props.enabled ? (e) => startCoinDrag(e, slot, face, {
                  onClick: () => props.onChange(latest.current.pick(slot)),
                }) : undefined}
              >
                {face}
              </div>
              <span class="coin-caption">{slot >= FEINT_SLOT ? 'Feint' : face}</span>
            </div>
          );
        })}
      </div>
      <button type="button" class="button confirm" disabled={!props.enabled || !draft.complete}
        onClick={() => { if (props.enabled && latest.current.complete) props.onConfirm(latest.current); }}>
        Confirm orders
      </button>
    </div>
  );
}
