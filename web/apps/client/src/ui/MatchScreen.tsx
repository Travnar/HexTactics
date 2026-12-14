// The match screen: the table, figures, dice, cards, HUD and log, wired to the MatchModel, with the board input of
// Godot's HumanTurnController. Left-click selects or acts; right-drag orbits; the middle button or the arrow keys pan;
// the wheel zooms; E looks from a figure's eye level; Esc backs out one step (the app routes it here first: the attack
// preview, an aim or a pinned move, then the pinned card, then the selection; only then does the game pause). Hovering a
// target shows the line of sight and the odds. Input waits for playback (MatchModel.canAct). The Three.js side is a
// `MatchTableKit` from `makeTable`, so tests can stub it. Pausing holds playback, the room's computer moves and the lava
// (online, where the match doesn't wait, it plays every move at once instead).
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { type GameState, type Hex, type PlayerId, LAVA_WOUNDS, figureAt, livingFiguresOfUnit } from '@shackle/rules';
import { soundBank } from '../audio/soundBank';
import { type TrayState } from '../dice/diceTray';
import { type MatchTableKit, type TableFactory } from '../match/matchTable';
import { type ScreenSession } from '../match/session';
import { facingCommand, selectFigure } from '../match/turnIntent';
import { roomPacing } from '../playback/pacing';
import { type HudActor, Player, drivePlayback } from '../playback/player';
import { Naming } from '../playback/timeline';
import { type LocalRoomPacing } from '../room/localRoom';
import { type Settings } from '../settings';
import { AttackPreview } from './AttackPreview';
import { CardTable } from './CardTable';
import { Hud, playingTurn } from './Hud';
import { InitiativePanel, initiativeStageRect } from './InitiativePanel';
import { tableLayout } from './layout';
import { Log, type LogLine } from './Log';
import { hint, moveText } from './matchText';
import { playerName } from './names';
import { OrderTray, placeOnCard } from './OrderTray';
import { Result } from './Result';
import './theme.css';

export type MatchScreenProps = {
  readonly session: ScreenSession;
  readonly settings: Settings;
  /** The pause menu (or a panel over it) is up. */
  readonly paused: boolean;
  readonly makeTable: TableFactory;
  /** Every batch plays at once (tests). */
  readonly instant?: boolean;
  /** Fixed room pacing (tests); otherwise it follows the game speed. */
  readonly pacing?: LocalRoomPacing;
  /** The app's Esc asks this first: true if it backed out of something. */
  readonly escape: { current: (() => boolean) | null };
  readonly onRematch: () => void;
  readonly onMainMenu: () => void;
  /** Online: the result's host choices (Rematch, Back to lobby), or waiting for the host. */
  readonly online?: { readonly isHost: boolean; readonly onBackToLobby: () => void };
};

/** A press that moves less than this many pixels before it is let go is a click (more is a drag). */
const CLICK_SLOP = 6;

export function MatchScreen(props: MatchScreenProps) {
  const { session } = props;
  const { model, room, board } = session;
  const host = useRef<HTMLDivElement>(null);
  const ui = useRef<HTMLDivElement>(null);
  const [kit, setKit] = useState<MatchTableKit | null>(null);
  const [, setTick] = useState(0);
  const [log, setLog] = useState<LogLine[]>([]);
  const [banner, setBanner] = useState<{ text: string; color: string | null } | null>(null);
  const [trayState, setTrayState] = useState<TrayState | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  const player = useMemo(
    () => new Player({ speed: props.settings.gameSpeed, interactive: !session.spectator, instant: props.instant ?? false }), [],
  );
  /** Whether the board takes input now (no pause menu, no result over it). */
  const boardOpen = useRef(true);

  const view = model.view;
  const me: PlayerId | null = session.spectator ? null : model.seat;
  const gameOver = view !== null && view.phase === 'GameOver' && model.queue.length === 0;
  boardOpen.current = !props.paused && !gameOver;

  // The table, figures, dice and playback, for the life of the screen.
  useEffect(() => {
    const k = props.makeTable({
      host: host.current!, overlay: ui.current!, board, cards: session.cards,
      eyeTarget: () => {
        const v = model.view;
        if (v === null) return null;
        const sel = model.selection;
        const id = sel.kind !== 'none' ? sel.figureId
          : v.current !== null ? livingFiguresOfUnit(v, v.units.get(v.current.unitId)!)[0]?.id : undefined;
        const f = id === undefined ? undefined : v.figures.get(id);
        const at = f === undefined ? null : k.table.position(f.id);
        return f === undefined || at === null ? null : { world: at, facing: f.facing, height: k.table.height(f.id) };
      },
    });
    k.dice.onSound = (id) => soundBank.play(id);
    const offTray = k.dice.onChange((s) => setTrayState(s));
    const hud: HudActor = {
      log: (line) => setLog((l) => [...l, line].slice(-300)),
      banner: (text, color) => setBanner(text === null ? null : { text, color: color ?? null }),
      reveal: (p, orderIndex, skipped, unitId) => model.revealMarker(p, orderIndex, skipped, unitId),
    };
    const stop = drivePlayback(model, player, { table: k.table, hud, dice: k.dice, sound: soundBank }, {
      me: () => (session.spectator ? null : model.seat),
      onShown: (v: GameState) => k.table.sync(v, model.gameId),
      names: session.names,
    });
    // Subscribed after drivePlayback, so a new game's batch is cancelled before the log is cleared here.
    let shownGame = model.gameId;
    const offModel = model.subscribe(() => {
      if (model.gameId !== shownGame) {
        shownGame = model.gameId;
        k.dice.abort();
        setLog([]);
        setBanner(null);
        setPinned(null);
      }
      setTick((n) => n + 1);
    });
    const offFrame = k.onFrame((dt) => {
      player.tick(dt);
      k.table.tick(player.paused ? 0 : dt);
    });
    soundBank.listen();
    setKit(k);
    return () => {
      offFrame();
      offModel();
      stop();
      offTray();
      k.dispose();
    };
  }, []);

  useEffect(() => {
    const resize = (): void => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  // Pause: playback, the room's computer seats, the lava and the camera keys all hold. Online the match doesn't wait
  // (the server's computer seats wait for this browser's acks), so instead playback finishes every batch at once while
  // paused or while the tab is hidden (no frames come then), and the table shows the current state.
  useEffect(() => {
    kit?.setPaused(props.paused);
    if (session.live !== true) {
      player.paused = props.paused;
      room.setPaused(props.paused);
      return;
    }
    const follow = (): void => {
      const away = props.paused || document.hidden;
      player.instant = away || (props.instant ?? false);
      if (away) player.skip();
    };
    follow();
    document.addEventListener('visibilitychange', follow);
    return () => document.removeEventListener('visibilitychange', follow);
  }, [props.paused, kit]);

  // Game speed: playback (and through it the dice and figures) and the computer's pauses.
  useEffect(() => {
    player.speed = props.settings.gameSpeed;
    room.setPacing(props.pacing ?? roomPacing(props.settings.gameSpeed));
  }, [props.settings.gameSpeed]);

  const layout = useMemo(() => tableLayout(size.w, size.h, session.seats), [size.w, size.h, session.seats]);

  // The dice tray: on the open table, or bare inside the initiative panel.
  useEffect(() => {
    if (kit === null) return;
    const initiative = trayState?.mode === 'initiative' && trayState.visible;
    kit.dice.setRect(initiative ? initiativeStageRect(layout.initiative) : layout.dice);
  }, [kit, trayState?.mode, trayState?.visible, layout]);

  // The home view fills the free board area (and moves with it when the window changes, unless you have moved it).
  useEffect(() => {
    if (kit !== null) kit.frameBoard(layout.board);
  }, [kit, layout.board]);

  const canAct = model.canAct();
  const intent = model.intent();
  const selection = model.selection;

  // The last roll stays on the tray until it is your move again (HumanTurnController.ShowActiveUnit and OrderMarkers
  // dismiss it), then it goes.
  useEffect(() => {
    if (kit !== null && canAct) kit.dice.dismiss();
  }, [kit, canAct]);

  // At Game over the last roll goes too, so the Result stands alone over the board.
  useEffect(() => {
    if (kit !== null && gameOver) kit.dice.dismiss();
  }, [kit, gameOver]);

  // The highlights follow the intent (the model memoizes it, so this runs only when it changes).
  useEffect(() => {
    if (kit !== null && view !== null) kit.show(intent.highlights, view.figures);
  }, [kit, intent, view]);

  // Choosing a figure shows its card, as Godot's Select does. The card stays open after (HumanTurnController: only ✕,
  // Esc or another unit closes it).
  const selectedFigure = selection.kind === 'none' ? null : selection.figureId;
  useEffect(() => {
    if (selectedFigure === null || view === null) return;
    const f = view.figures.get(selectedFigure);
    if (f !== undefined) setPinned(f.unitId);
  }, [selectedFigure]);

  const pinFigure = (id: number | null): void => {
    const f = id === null || view === null ? undefined : view.figures.get(id);
    if (f !== undefined) setPinned(f.unitId);
  };

  /** A left click on the board at client coordinates. */
  const clickAt = (x: number, y: number): void => {
    const v = model.view;
    if (v === null || kit === null || !boardOpen.current) return;
    const at = kit.pick(x, y);
    const hex: Hex | null = at.hex;
    const f = hex === null ? null : figureAt(v, hex);
    if (!model.canAct() || me === null) {
      pinFigure(f?.id ?? null); // anyone may look at a card
      return;
    }
    if (v.phase === 'AssignOrders') {
      if (f === null) return;
      const before = model.orders;
      model.click(f.id); // your figure takes the picked (or next) order
      if (model.orders === before) pinFigure(f.id);
      return;
    }
    // A facing arrow: land the pinned move facing it, or turn in place.
    if (at.facing !== null && facingCommand(v, me, model.selection, at.facing) !== null) {
      model.chooseFacing(at.facing);
      return;
    }
    if (hex === null) return;
    model.hover(hex);
    const i = model.intent();
    if (i.inspect !== null) pinFigure(i.inspect);
    model.click(hex);
  };

  // Board pointer input: hover previews, a click (a press that hardly moves) selects or acts. Registered once per table:
  // a re-render between press and release (a hover crossing a hex edge mid-press) must not forget the press, and the
  // click reaches this render's clickAt through a ref.
  const clickRef = useRef(clickAt);
  clickRef.current = clickAt;
  useEffect(() => {
    if (kit === null) return;
    const el = kit.element;
    let down: { x: number; y: number } | null = null;
    const move = (e: PointerEvent): void => {
      if (!boardOpen.current) return;
      model.hover(kit.pick(e.clientX, e.clientY).hex);
    };
    const press = (e: PointerEvent): void => {
      if (e.button === 0) down = { x: e.clientX, y: e.clientY };
    };
    const release = (e: PointerEvent): void => {
      if (e.button !== 0 || down === null) return;
      const near = Math.hypot(e.clientX - down.x, e.clientY - down.y) <= CLICK_SLOP;
      down = null;
      if (near) clickRef.current(e.clientX, e.clientY);
    };
    const leave = (): void => model.hover(null);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerdown', press);
    el.addEventListener('pointerup', release);
    el.addEventListener('pointerleave', leave);
    return () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerdown', press);
      el.removeEventListener('pointerup', release);
      el.removeEventListener('pointerleave', leave);
    };
  }, [kit]);

  /** Esc in the match: the attack preview, an aim or a pinned move; then the pinned card; then the selection. */
  const backOut = (): boolean => {
    if (gameOver) return true; // the result screen stays until a choice is made
    if (model.back()) return true;
    if (pinned !== null) { setPinned(null); return true; }
    const before = model.selection;
    if (before.kind === 'none') return false;
    model.select(null); // only while you can act; otherwise Esc goes on to pause
    return model.selection !== before;
  };
  props.escape.current = backOut;
  useEffect(() => () => { props.escape.current = null; }, []);

  const name = (p: PlayerId): string => (view === null ? `Player ${p + 1}` : playerName(view, me, p, session.names));
  const ordersOpen = canAct && view?.phase === 'AssignOrders';
  const draft = model.orders;
  const naming = view === null ? null : new Naming(view, me, session.names);
  const odds = selection.kind === 'attack' && canAct ? intent.odds : null;
  const move = canAct && view !== null && me !== null ? moveText(view, me, intent, selection) : null;

  /** A click on a unit's card: place a picked order on it, or choose its first figure that can act. */
  const unitClick = (unitId: string): void => {
    if (view === null || me === null || !canAct) return;
    if (ordersOpen && draft !== null) { model.setOrders(placeOnCard(draft, view, unitId)); return; }
    const unit = view.units.get(unitId);
    if (unit === undefined || unit.owner !== me) return;
    const ready = livingFiguresOfUnit(view, unit).find((f) => selectFigure(view, me, f.id) !== null);
    if (ready !== undefined) model.select(ready.id);
  };

  return (
    <div class="match-screen">
      <div ref={host} class="board-host" />
      <div ref={ui} class="table-ui">
        {view !== null && (
          <CardTable
            view={view} me={me} layout={layout} orders={draft} ordersOpen={ordersOpen} playerName={name}
            pinned={pinned} onPin={setPinned} onUnitClick={unitClick}
            onDropOrder={(slot, unitId) => draft && model.setOrders(draft.placeOnUnit(view, slot, unitId))}
            onPickMarker={(slot) => draft && model.setOrders(draft.pick(slot))}
            onMarkerOff={(slot) => draft && model.setOrders(draft.remove(slot))}
            specials={canAct ? intent.specials : []} onSpecial={(id) => model.aim(id)}
            reveals={model.reveals}
          />
        )}
        {ordersOpen && draft !== null && view !== null && (
          <OrderTray draft={draft} round={view.round} enabled={ordersOpen} rect={layout.orderTray}
            unitName={(id) => naming?.card(id) ?? id} onChange={(d) => model.setOrders(d)} onConfirm={(d) => model.assignOrders(d)} />
        )}
        <Hud
          view={view} me={me} layout={layout} playerName={name} names={session.names}
          banner={banner?.text ?? null} bannerColor={banner?.color ?? undefined}
          playing={playingTurn(model.queue.length > 0, model.reveals)}
          thinking={model.thinking} refusal={model.refusal} error={model.error}
          message={view === null ? 'Setting up the table…' : hint(view, me, canAct, draft, intent, selection)}
          canEnd={model.canEndActivation()} onEnd={() => model.endActivation()}
          canUndo={selection.kind !== 'none' || (canAct && pinned !== null)} onUndo={() => { backOut(); }}
        />
        <Log lines={log} rect={layout.log} />
        {move !== null && intent.move !== null && (
          <div class="panel move-panel" style={{
            position: 'absolute', left: `${layout.board.left}px`, top: `${layout.banner.top + layout.banner.height + 8}px`,
            width: `${Math.min(340, layout.board.width / 2)}px`,
          }}>
            <div class="move-text">{move}</div>
            {intent.move.preview.endsOnLava && <div class="move-warning">Ends on lava: {LAVA_WOUNDS} wound{LAVA_WOUNDS === 1 ? '' : 's'}</div>}
            <div class="move-buttons">
              {intent.move.leapChoice && (
                <label class="leap"><input type="checkbox" checked={intent.move.useLeap}
                  onChange={(e) => model.toggleLeap((e.target as HTMLInputElement).checked)} /> Use Leap</label>
              )}
              {intent.move.pinned && <button type="button" class="button" onClick={() => model.confirm()}>Move</button>}
            </div>
          </div>
        )}
        {odds !== null && naming !== null && (
          <AttackPreview preview={odds} attacker={naming.figure(odds.attackerId)} target={naming.figure(odds.targetId)}
            rect={layout.attack} onRoll={() => model.confirm()} onCancel={() => { model.back(); }} />
        )}
        {trayState && kit && (
          <InitiativePanel state={trayState} rect={layout.initiative} tray={kit.dice}
            onRoll={() => kit.dice.pressRoll()} onBegin={() => kit.dice.pressBegin()} />
        )}
        {gameOver && !props.paused && view !== null && (
          <Result view={view} me={me} playerName={name} onRematch={props.onRematch} onMainMenu={props.onMainMenu}
            online={props.online} />
        )}
      </div>
    </div>
  );
}
