// The match HUD bar (Godot Hud.cs): the round and what is happening (assigning orders, or whose turn it is with the
// order and unit, in the player's colour), the line under it (the computer thinking, why the rules refused your last
// command, a room error, or a hint), and the buttons End activation and Undo selection (left out when watching an
// all-computer match). Esc does the same as Undo selection, but the app owns Esc (one press does one thing), so the HUD
// binds no key itself. The turn banner is a large line on the open table, up for BANNER seconds at a time (useBanner).
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { type GameState, type PlayerId, activeOrderIndex, activePlayer } from '@shackle/rules';
import { BANNER } from '../playback/pacing';
import { type MarkerReveal } from '../match/matchModel';
import { type Layout, type Rect } from './layout';
import { type SeatNames, numeral, seatCss, unitName, whoseTurn } from './names';

export type HudProps = {
  readonly view: GameState | null;
  readonly me: PlayerId | null;
  readonly layout: Layout;
  readonly playerName: (p: PlayerId) => string;
  /** Players' own names (online), for the turn line. */
  readonly names?: SeatNames;
  /** The turn banner's text, while it is up. */
  readonly banner: string | null;
  /** The banner's colour (a player's), or the heading gold. */
  readonly bannerColor?: string;
  /** While playback runs, the turn its latest banner started (the view is still the one from before the batch). */
  readonly playing?: PlayingTurn | null;
  /** The computer seat deciding now (the room's `thinking` message). */
  readonly thinking: PlayerId | null;
  /** Why the rules refused your last command. */
  readonly refusal: string | null;
  /** The room or a computer seat failed. */
  readonly error: string | null;
  /** A hint, such as how to place orders. */
  readonly message?: string | null;
  readonly canEnd: boolean;
  readonly onEnd: () => void;
  /** Something is selected that Esc would undo. */
  readonly canUndo: boolean;
  readonly onUndo: () => void;
};

const at = (r: Rect): Record<string, string> =>
  ({ position: 'absolute', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });

/** Added to a room error: the pause menu is the way out of a stuck match. */
export const ERROR_WAY_OUT = 'Press Esc for Restart or Main menu.';

/** A turn playback has reached: whose, which order, and the unit. */
export type PlayingTurn = { readonly player: PlayerId; readonly orderIndex: number; readonly unitId: string };

/** While playback runs (`playing`), the turn its latest started-turn banner put up, so the HUD keeps step with it. */
export function playingTurn(playing: boolean, reveals: readonly MarkerReveal[]): PlayingTurn | null {
  if (!playing) return null;
  for (let i = reveals.length - 1; i >= 0; i--) {
    const r = reveals[i]!;
    if (!r.skipped && r.unitId !== undefined) return { player: r.player, orderIndex: r.orderIndex, unitId: r.unitId };
  }
  return null;
}

/** "Round 2 of 8", and the second line: whose turn with the order and unit, assigning orders, or game over. */
export function statusLines(
  view: GameState, me: PlayerId | null, playing: PlayingTurn | null = null, names?: SeatNames,
): { round: string; line: string; color: string | null } {
  const round = `Round ${view.round} of ${view.rules.rounds}`;
  if (view.phase === 'GameOver') return { round: 'Game over', line: '', color: null };
  if (playing !== null) {
    return {
      round, color: seatCss(playing.player),
      line: `${whoseTurn(view, me, playing.player, names)}: Order ${numeral(playing.orderIndex)}, ${unitName(view, playing.unitId)}`,
    };
  }
  if (view.phase === 'Turns' && view.current !== null) {
    const p = activePlayer(view);
    return {
      round, color: seatCss(p),
      line: `${whoseTurn(view, me, p, names)}: Order ${numeral(activeOrderIndex(view))}, ${unitName(view, view.current.unitId)}`,
    };
  }
  return { round, line: view.phase === 'AssignOrders' ? 'Assigning orders' : '', color: null };
}

export function Hud(props: HudProps) {
  const { view, layout } = props;
  const status = view === null ? null : statusLines(view, props.me, props.playing ?? null, props.names);
  // One line under the status: a failure first, then a refusal, then the computer thinking, then the hint.
  // A failed room leaves the match stuck: say where the way out is.
  const note = props.error !== null ? { text: `${props.error} ${ERROR_WAY_OUT}`, tone: 'problem' }
    : props.refusal !== null ? { text: props.refusal, tone: 'problem' }
    : props.thinking !== null ? { text: `${props.playerName(props.thinking)} is thinking…`, tone: 'thinking' }
    : props.message ? { text: props.message, tone: 'hint' }
    : null;

  return (
    <div class="hud">
      <div class="panel hud-bar" style={at(layout.hud)}>
        <div class="hud-status">
          {status && <div class="hud-round">{status.round}</div>}
          {status && status.line && (
            <div class="hud-turn" style={status.color ? { color: status.color } : undefined}>
              {status.color && <span class="swatch" style={{ background: status.color }} />}
              <span class="hud-turn-text" title={status.line}>{status.line}</span>
            </div>
          )}
        </div>
        <div class={`hud-note ${note?.tone ?? ''}`} role={note?.tone === 'problem' ? 'alert' : 'status'}>{note?.text ?? ''}</div>
        {props.me !== null && (<div class="hud-buttons">
          <button type="button" class="button" disabled={!props.canUndo} title="Undo selection (Esc)" onClick={() => props.onUndo()}>
            Undo selection
          </button>
          <button type="button" class="button" disabled={!props.canEnd} onClick={() => props.onEnd()}>End activation</button>
        </div>)}
      </div>
      {props.banner !== null && (
        <div class="banner-spot" style={at(layout.banner)}>
          <div class="panel banner" style={props.bannerColor ? { color: props.bannerColor } : undefined}>{props.banner}</div>
        </div>
      )}
    </div>
  );
}

/**
 * The turn banner's state: `show(text, color?)` puts it up for BANNER seconds at game speed `speed` (a newer banner
 * replaces it) and resolves when it comes down, so playback can wait for it.
 */
export function useBanner(speed = 1): {
  readonly banner: { readonly text: string; readonly color?: string } | null;
  readonly show: (text: string, color?: string) => Promise<void>;
} {
  const [banner, setBanner] = useState<{ text: string; color?: string } | null>(null);
  const timer = useRef<{ id: ReturnType<typeof setTimeout>; done: () => void } | null>(null);
  useEffect(() => () => {
    if (timer.current !== null) { clearTimeout(timer.current.id); timer.current.done(); }
  }, []);
  const show = useCallback((text: string, color?: string): Promise<void> => new Promise((done) => {
    if (timer.current !== null) { clearTimeout(timer.current.id); timer.current.done(); }
    setBanner(color === undefined ? { text } : { text, color });
    const id = setTimeout(() => {
      timer.current = null;
      setBanner(null);
      done();
    }, (Math.max(0.01, BANNER / Math.max(0.01, speed))) * 1000);
    timer.current = { id, done };
  }), [speed]);
  return { banner, show };
}
