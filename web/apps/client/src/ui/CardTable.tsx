// Every player's army cards on the table (Godot CardTable.cs and UnitCardPanel.cs). Your cards lie along the bottom
// edge; each other player's stand smaller in a column down the right side, headed with their name, life and the order
// markers still face down. Each card carries its unit's markers, wounds, figures and fallen state, read from the view.
// Hovering a card for CARD_PREVIEW_DELAY shows it large in the large-card spot; a click pins it there (✕ puts it away).
// While you place orders, your living units' cards take dropped markers, and your markers on them can be dragged to
// another card, dragged off to take them back, or clicked to pick them up. Placed absolutely at the layout's rects.
import { useLayoutEffect, useState } from 'preact/hooks';
import { type GameState, type PlayerId, type Unit, areEnemies, remainingLife } from '@shackle/rules';
import { type OrderDraft } from '../match/orders';
import { type MarkerReveal } from '../match/matchModel';
import { FACE_DOWN, cardTokens, hiddenMarkers, unitMarkers } from './cardMarkers';
import { Coin, PortraitCardView } from './CardView';
import { type Layout, type Rect, ACTIVE_LIFT, CARD_ASPECT, ROW_LABEL } from './layout';
import { seatCss, unitCardName } from './names';
import { cancelCoinDrag, startCoinDrag } from './orderDrag';

export type CardTableProps = {
  readonly view: GameState;
  /** The viewer's seat; null when watching (seat 0's cards then lie along the bottom). */
  readonly me: PlayerId | null;
  readonly layout: Layout;
  /** Your order draft: shown on your cards until your orders are committed. */
  readonly orders: OrderDraft | null;
  /** You are placing orders now: your living units' cards take markers. */
  readonly ordersOpen: boolean;
  readonly playerName: (p: PlayerId) => string;
  /** The unit whose card is pinned in the large-card spot. */
  readonly pinned: string | null;
  readonly onPin: (unitId: string | null) => void;
  /** A click on a unit's card (after pinning it), such as placing a picked marker. */
  readonly onUnitClick?: (unitId: string) => void;
  /** A marker was dropped on one of your cards: its slot and the card's unit. */
  readonly onDropOrder: (slot: number, unitId: string) => void;
  /** One of your markers on a card was clicked: pick it up. */
  readonly onPickMarker: (slot: number) => void;
  /** One of your markers was dragged off its card to nowhere: take it back. */
  readonly onMarkerOff: (slot: number) => void;
  /** Why a unit's card is dimmed, if it is. */
  readonly dimmed?: (unitId: string) => string | null;
  /** The pinned card's special attack buttons (your selected figure's, usable now). */
  readonly specials?: readonly { readonly id: string; readonly name: string }[];
  readonly onSpecial?: (id: string) => void;
  /** Orders playback has turned up in the batch now playing (MatchModel.reveals): markers leave with the banners. */
  readonly reveals?: readonly MarkerReveal[];
};

const CARD_GAP = 8;
const COLUMN_GAP = 6;
const COLUMN_HEADER = 40;
const COLUMN_BACKS = 26;

const at = (r: Rect): Record<string, string> =>
  ({ position: 'absolute', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });

/** A player's units in the order their figures were set up (CardTable: by lowest figure id). */
function unitsOf(view: GameState, p: PlayerId): Unit[] {
  return [...view.units.values()].filter((u) => u.owner === p)
    .sort((a, b) => Math.min(...a.figureIds) - Math.min(...b.figureIds));
}

export function CardTable(props: CardTableProps) {
  const { view, me, layout } = props;
  const [preview, setPreview] = useState<string | null>(null);
  // Leaving the table, or orders closing, drops a marker still being dragged.
  useLayoutEffect(() => { if (!props.ordersOpen) cancelCoinDrag(); }, [props.ordersOpen]);
  useLayoutEffect(() => cancelCoinDrag, []);
  const viewer = me ?? 0;
  const activeUnit = view.phase === 'Turns' ? (view.current?.unitId ?? null) : null;

  const markerDown = (slot: number, face: string, e: PointerEvent): void => {
    startCoinDrag(e, slot, face, { onClick: () => props.onPickMarker(slot), onMiss: () => props.onMarkerOff(slot) });
  };

  const card = (unit: Unit, size: 'small' | 'large', width: number, maxHeight?: number) => {
    const tokens = cardTokens(view, unit);
    const own = me !== null && unit.owner === me;
    const takes = props.ordersOpen && own && !tokens.fallen;
    return (
      <PortraitCardView
        key={`${size}:${unit.id}`}
        card={view.cards.get(unit.cardId)!}
        owner={unit.owner}
        size={size}
        width={width}
        maxHeight={maxHeight}
        unitId={size === 'small' ? unit.id : undefined}
        title={unitCardName(view, unit)}
        life={tokens.life}
        wounds={tokens.wounds}
        figures={tokens.figures}
        fallen={tokens.fallen}
        active={unit.id === activeUnit}
        dimmed={props.dimmed?.(unit.id) ?? null}
        markers={unitMarkers(view, me, unit, props.orders, props.playerName, props.reveals)}
        onMarkerDown={props.ordersOpen && own ? markerDown : undefined}
        onDropOrder={takes ? (slot) => props.onDropOrder(slot, unit.id) : undefined}
        onPreview={size === 'small' ? (on) => setPreview((p) => (on ? unit.id : p === unit.id ? null : p)) : undefined}
        onPin={size === 'small' ? () => { props.onPin(unit.id); props.onUnitClick?.(unit.id); } : undefined}
        specials={size === 'large' && unit.id === props.pinned ? props.specials : undefined}
        onSpecial={props.onSpecial}
      />
    );
  };

  // Your row: as wide as the layout gives, the cards shrinking to fit a long army.
  const row = layout.yourRow;
  const mine = unitsOf(view, viewer);
  const yoursWidth = Math.floor(Math.min(layout.cards.yours,
    (row.height - ROW_LABEL - ACTIVE_LIFT) / CARD_ASPECT,
    (row.width - CARD_GAP * Math.max(0, mine.length - 1)) / Math.max(1, mine.length)));

  const others = view.players.map((s) => s.id).filter((p) => p !== viewer);
  const shown = preview ?? props.pinned;
  const shownUnit = shown === null ? undefined : view.units.get(shown);
  const big = layout.largeCard;

  return (
    <div class="card-table">
      <div class="your-row" data-seat={viewer} style={at(row)}>
        <div class="row-label" style={{ color: seatCss(viewer) }}>
          ■ {me === null ? `${props.playerName(viewer)}'s army` : 'Your army'} · {remainingLife(view, viewer)} life
        </div>
        <div class="row-cards" style={{ gap: `${CARD_GAP}px` }}>{mine.map((u) => card(u, 'small', yoursWidth))}</div>
      </div>
      {others.map((p, i) => {
        const r = layout.others[i];
        if (r === undefined) return null;
        const units = unitsOf(view, p);
        const ally = me !== null && !areEnemies(view, p, me);
        const down = hiddenMarkers(view, me, p, props.reveals);
        const room = r.height - COLUMN_HEADER - COLUMN_BACKS - COLUMN_GAP * Math.max(0, units.length - 1);
        const w = Math.floor(Math.min(layout.cards.others, r.width - 12, room / Math.max(1, units.length) / CARD_ASPECT));
        return (
          <div class="player-column" data-seat={p} style={at(r)}>
            <div class="column-head" style={{ color: seatCss(p) }} title={`${props.playerName(p)}${ally ? ' (ally)' : ''}`}>
              <div class="column-name">{props.playerName(p)}{ally ? ' (ally)' : ''}</div>
              <div class="column-life">{remainingLife(view, p)} life</div>
            </div>
            <div class="column-backs" title={down > 0 ? `${down} order${down === 1 ? '' : 's'} face down` : undefined}>
              {Array.from({ length: down }, () => <Coin marker={FACE_DOWN} />)}
            </div>
            <div class="column-cards" style={{ gap: `${COLUMN_GAP}px` }}>{units.map((u) => card(u, 'small', w))}</div>
          </div>
        );
      })}
      {shownUnit !== undefined && (
        <div class="large-card-spot" style={at(big)}>
          <div class="large-card-wrap">
            {card(shownUnit, 'large', layout.cards.large, big.height)}
            {preview === null && (
              <button type="button" class="button close" title="Put the card away (Esc)" onClick={() => props.onPin(null)}>✕</button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
