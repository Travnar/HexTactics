// The initiative roll as a player moment (Godot InitiativePanel.cs): a panel centered on the table, with the title, a
// hole where the dice tray's stage shows the d20s (the tray draws them; this panel never does), one row per player in
// their colour with the value as their die lands, Roll for initiative, then the turn order and Begin. It is drawn from
// the tray's state and presses the tray's buttons, so the tray stays the one place the roll happens. While it is up,
// place the tray at `initiativeStageRect(rect)`; given `tray`, the panel makes it bare and gives it back.
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { type TrayRect, type TrayState } from '../dice/diceTray';
import { type Rect, stageHeight } from './layout';
import { css } from './names';

export type InitiativePanelProps = {
  /** The dice tray's state (tray.state, kept fresh with tray.onChange). Shown only in initiative mode. */
  readonly state: TrayState;
  /** The layout's initiative rect. */
  readonly rect: Rect;
  /** tray.pressRoll() */
  readonly onRoll: () => void;
  /** tray.pressBegin() */
  readonly onBegin: () => void;
  /** The dice tray: made bare while the panel shows, and given back its own panel when it closes or goes away. */
  readonly tray?: { setBare(bare: boolean): void };
};

const PADDING = 16;
const TITLE = 40;
/** The tray's own panel padding, kept around its canvas when it is bare. */
const TRAY_PAD_X = 12;
const TRAY_PAD_Y = 10;

/** Where to put the bare dice tray inside an initiative panel at `rect`, so its stage fills the hole. */
export function initiativeStageRect(rect: Rect): TrayRect {
  const inner = rect.width - 2 * PADDING;
  return {
    left: rect.left + PADDING - TRAY_PAD_X,
    top: rect.top + PADDING + TITLE - TRAY_PAD_Y,
    width: inner + 2 * TRAY_PAD_X,
    height: stageHeight(inner + 2 * TRAY_PAD_X) + 2 * TRAY_PAD_Y,
  };
}

export function InitiativePanel(props: InitiativePanelProps) {
  const { state, rect } = props;
  const roll = useRef<HTMLButtonElement>(null);
  const begin = useRef<HTMLButtonElement>(null);
  const shown = state.visible && state.mode === 'initiative';
  const tray = props.tray;
  useLayoutEffect(() => {
    if (!shown || tray === undefined) return;
    tray.setBare(true);
    return () => tray.setBare(false);
  }, [shown, tray]);
  useEffect(() => {
    if (state.waiting === 'roll') roll.current?.focus({ preventScroll: true });
    if (state.waiting === 'begin') begin.current?.focus({ preventScroll: true });
  }, [state.waiting]);
  if (!shown) return null;
  const stage = initiativeStageRect(rect);
  return (
    <div class="panel modal initiative" role="dialog" aria-label="Initiative"
      style={{ position: 'absolute', left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, minHeight: `${rect.height}px` }}>
      <div class="heading center initiative-title">Initiative</div>
      <div class="stage-hole" style={{ height: `${stage.height - 2 * TRAY_PAD_Y}px` }} />
      <div class="initiative-rows">
        {state.rows.map((r) => (
          <div class="initiative-row">
            <span class="name" style={{ color: css(r.color) }}>{r.name}</span>
            <span class="caption">d20</span>
            <span class="value">{r.value}</span>
          </div>
        ))}
      </div>
      {state.waiting === 'roll' && (
        <button ref={roll} type="button" class="button" onClick={() => props.onRoll()}>Roll for initiative</button>
      )}
      {state.order !== null && <div class="turn-order">{state.order}</div>}
      {state.waiting === 'begin' && (
        <button ref={begin} type="button" class="button" onClick={() => props.onBegin()}>Begin</button>
      )}
    </div>
  );
}
