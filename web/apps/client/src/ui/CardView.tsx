// A unit card, standing upright (Godot CardView.cs): name and points, the art box (a shade in the faction's colour, with
// a squad's figures as dots and a hero's wound counter), the type line, the stats, the abilities on parchment, and the
// faction and climb. Small cards keep to the name, art box and stat numbers; the large card shows everything. Order
// markers lie down the card's left edge. States drawn over it: active (lifted, glowing), dimmed (with the reason as its
// tooltip) and fallen. The card only shows these; its owner decides them. Everything scales with the card's width.
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { type UnitCard } from '@shackle/rules';
import { CARD_PREVIEW_DELAY } from '../playback/pacing';
import { cardEdgeColor, hexColor } from '../table/visualCatalog';
import { type MarkerToken } from './cardMarkers';
import { CARD_ASPECT, LARGE_CARD_WIDTH } from './layout';
import { css } from './names';
import { registerDropTarget } from './orderDrag';
import { usePortrait } from './portraits';

export type CardSize = 'small' | 'large';

export type CardViewProps = {
  readonly card: UnitCard;
  readonly size: CardSize;
  /** Life left over total: a hero's life, or a squad's living figures. */
  readonly life: readonly [number, number];
  /** A hero's wounds (the red counter, hidden at 0). */
  readonly wounds: number;
  /** A squad's figures, living over total (dots; none for a single figure). */
  readonly figures: readonly [number, number];
  /** The order markers lying on the card, top to bottom. */
  readonly markers: readonly MarkerToken[];
  /** The unit whose turn it is: the card lifts and glows. */
  readonly active: boolean;
  /** Every figure is destroyed: a dark "FALLEN" overlay. */
  readonly fallen: boolean;
  /** Darkens the card, with this reason as its tooltip. */
  readonly dimmed?: string | null;
  /** Set while the card takes dropped order markers: the dropped marker's slot. */
  readonly onDropOrder?: (slot: number) => void;
  /** The title (default: the card's name), such as "Gaol Sentinels II" for a second copy. */
  readonly title?: string;
  /** The card's width in CSS pixels (default 100 small, 280 large). */
  readonly width?: number;
  /** The large card's tallest; its abilities scroll inside past that. */
  readonly maxHeight?: number;
  /** The unit this card stands for on the table (data-unit-id). */
  readonly unitId?: string;
  /** Small cards: the pointer rested on the card for CARD_PREVIEW_DELAY (true), or left it (false). */
  readonly onPreview?: (on: boolean) => void;
  /** A click on the card (not on a marker): pin the large card, or place a picked marker. */
  readonly onPin?: () => void;
  /** A press on one of your own markers (slot ≥ 0): start dragging it, or pick it up. */
  readonly onMarkerDown?: (slot: number, face: string, e: PointerEvent) => void;
  /** The large card: a button per special attack usable now, under the abilities. */
  readonly specials?: readonly { readonly id: string; readonly name: string }[];
  readonly onSpecial?: (id: string) => void;
  /** A picture of the unit's miniature (ui/portraits.ts), over the art box's shade; the shade alone until it is made. */
  readonly portrait?: string | null;
};

const INSET = hexColor('120f0c');

/** "Unique Human Warden": whether it can be drafted again, then its kin and calling (CardView.TypeLine). */
export function typeLine(card: UnitCard): string {
  return `${card.unique ? 'Unique' : 'Common'} ${card.kin} ${card.calling}`.replace(/ {2,}/g, ' ').trim();
}

/** The type line with what the unit is: "· Hero" or "· Squad of 3" (CardView.FullTypeLine). */
export function fullTypeLine(card: UnitCard): string {
  return typeLine(card) + (card.kind === 'Squad' ? ` · Squad of ${card.figureCount}` : ' · Hero');
}

const STATS = (card: UnitCard, life: readonly [number, number]): readonly [string, string, string][] => [
  ['Life', `${life[0]}/${life[1]}`, 'life'],
  ['Move', String(card.move), ''],
  ['Range', String(card.range), ''],
  ['Atk', String(card.attack), ''],
  ['Def', String(card.defense), ''],
];

/** One marker coin: a face (gold) or a back (no face at all), dragged by its owner while orders are placed. */
export function Coin(props: {
  readonly marker: MarkerToken;
  readonly onDown?: (slot: number, face: string, e: PointerEvent) => void;
}) {
  const m = props.marker;
  const back = m.state === 'faceDown';
  const movable = props.onDown !== undefined && m.slot >= 0 && !back;
  const label = back ? 'Face-down order' : m.face === 'F' ? 'Feint' : `Order ${m.face}`;
  return (
    <div class="marker">
      <div
        class={`coin ${back ? 'back' : ''} ${m.state} ${movable ? 'movable' : ''}`}
        data-slot={m.slot >= 0 ? m.slot : undefined}
        aria-label={m.ally ? `${label} (${m.ally})` : label}
        title={movable ? 'Drag it to another of your cards, or off to take it back. Click to pick it up.' : m.ally ? `${m.ally}: ${label}` : label}
        onPointerDown={movable ? (e) => props.onDown!(m.slot, m.face, e) : undefined}
      >
        {back ? '' : m.face}
      </div>
      {m.ally && <span class="coin-ally">{m.ally}</span>}
    </div>
  );
}

export function CardView(props: CardViewProps) {
  const { card, size } = props;
  const large = size === 'large';
  const w = props.width ?? (large ? LARGE_CARD_WIDTH : 100);
  const ref = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewing = useRef(false);
  const drop = useRef(props.onDropOrder);
  drop.current = props.onDropOrder;
  const takes = props.onDropOrder !== undefined;

  useEffect(() => {
    if (!takes || ref.current === null) return;
    return registerDropTarget(ref.current, (slot) => drop.current?.(slot));
  }, [takes]);

  const stopPreview = (): void => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    if (previewing.current) {
      previewing.current = false;
      props.onPreview?.(false);
    }
  };
  const onPreview = useRef(props.onPreview);
  onPreview.current = props.onPreview;
  useLayoutEffect(() => () => {
    if (timer.current !== null) clearTimeout(timer.current);
    // A card taken off the table while its large card shows: the preview ends with it.
    if (previewing.current) {
      previewing.current = false;
      onPreview.current?.(false);
    }
  }, []);

  const edge = cardEdgeColor(card.faction);
  const glow = { r: INSET.r + (edge.r - INSET.r) * 0.45, g: INSET.g + (edge.g - INSET.g) * 0.45, b: INSET.b + (edge.b - INSET.b) * 0.45, a: 1 };
  const style: Record<string, string> = {
    '--cw': `${w}px`,
    '--edge': css(edge),
    '--art': `${props.portrait ? `url("${props.portrait}") center 40% / cover no-repeat, ` : ''}`
      + `radial-gradient(ellipse at 50% 30%, ${css(glow)}, ${css(INSET)} 85%)`,
    width: `${w}px`,
  };
  if (large) {
    style['min-height'] = `${Math.round(w * CARD_ASPECT)}px`;
    if (props.maxHeight !== undefined) style['max-height'] = `${Math.max(Math.round(w * CARD_ASPECT), props.maxHeight)}px`;
  } else style.height = `${Math.round(w * CARD_ASPECT)}px`;
  const [living, total] = props.figures;
  const classes = ['card', `card-${size}`, props.active ? 'active' : '', props.dimmed ? 'dimmed' : '', props.fallen ? 'fallen' : '', takes ? 'takes-orders' : ''];

  return (
    <div
      ref={ref}
      class={classes.filter(Boolean).join(' ')}
      style={style}
      data-unit-id={props.unitId}
      title={props.dimmed ?? undefined}
      onPointerEnter={props.onPreview ? () => {
        stopPreview();
        timer.current = setTimeout(() => {
          timer.current = null;
          previewing.current = true;
          props.onPreview?.(true);
        }, CARD_PREVIEW_DELAY * 1000);
      } : undefined}
      onPointerLeave={props.onPreview ? stopPreview : undefined}
      onClick={props.onPin ? () => props.onPin!() : undefined}
    >
      <div class="card-frame">
        <div class="card-title">
          <span class="card-name">{props.title ?? card.name}</span>
          {(large || w >= 90) && <span class="card-points" title="Points">{card.points}</span>}
        </div>
        <div class="card-art">
          {total > 1 && (
            <div class="figure-dots" title={`${living} of ${total} figures standing`}>
              {Array.from({ length: total }, (_, i) => <span class={`figure-dot ${i < living ? '' : 'lost'}`} />)}
            </div>
          )}
          {props.wounds > 0 && <div class="wound-token" title="Wounds">{props.wounds}</div>}
        </div>
        {large && <div class="card-type">{fullTypeLine(card)}</div>}
        <div class="card-stats">
          {STATS(card, props.life).map(([caption, value, kind]) => (
            <div class="stat" data-stat={caption} title={caption}>
              <b class={kind}>{value}</b>
              {large && <small>{caption.toUpperCase()}</small>}
            </div>
          ))}
        </div>
        {large && (
          <div class="card-abilities">
            {card.abilities.length === 0 ? <p><i>No abilities.</i></p>
              : card.abilities.map((a) => <p><b>{a.name}.</b> {a.text}</p>)}
          </div>
        )}
        {large && props.specials && props.specials.length > 0 && (
          <div class="card-specials">
            {props.specials.map((s) => (
              <button type="button" class="button" title="Use this instead of attacking: then click where to aim it."
                onClick={(e) => { e.stopPropagation(); props.onSpecial?.(s.id); }}>{s.name}</button>
            ))}
          </div>
        )}
        {large && (
          <div class="card-foot">
            <span>{card.faction}</span>
            <span>Climb {card.climb}</span>
          </div>
        )}
      </div>
      {props.markers.length > 0 && (
        <div class="card-markers">
          {props.markers.map((m) => <Coin marker={m} onDown={props.onMarkerDown} />)}
        </div>
      )}
      {props.dimmed && <div class="card-dim" />}
      {props.fallen && <div class="card-fallen"><span>FALLEN</span></div>}
    </div>
  );
}

/** A card with its miniature's portrait in `owner`'s colour, once the app's portrait studio has made it. */
export function PortraitCardView(props: CardViewProps & { readonly owner: number }) {
  const portrait = usePortrait(props.card, props.owner);
  return <CardView {...props} portrait={portrait} />;
}
