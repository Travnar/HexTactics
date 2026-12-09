// Dev page: /?dev=playback. An all-computer match played through the real table, figures, dice tray, HUD, log, cards
// and sounds: a LocalRoom with the AI in its worker, watched through a MatchModel as a spectator, every batch of events
// played by the Player (src/playback). The precursor of autoplay (Task 9).
//   &speed=0.5|1|2|4   game speed (default 1)      &seed=N      the room's seed (default random)
//   &map=ridge|emberfrost                          &opponents=1..3 (default 1)
// Buttons (and keys): Pause (P), Skip batch (Space), Restart (R), and the speed. Click once anywhere to unlock sound.
// window.shacklePlayback holds the model, player, tray and figures, for inspection.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { type GameState, type PlayerId, DEFAULT_MATCH_RULES } from '@shackle/rules';
import { soundBank } from '../audio/soundBank';
import { MAP_IDS, type MapId, loadGameData, mapById } from '../data';
import { DiceTray, type TrayState } from '../dice/diceTray';
import { MatchModel } from '../match/matchModel';
import { FigureTable } from '../playback/adapters';
import { roomPacing } from '../playback/pacing';
import { type HudActor, Player, drivePlayback } from '../playback/player';
import { WorkerAiRunner } from '../room/aiRunner';
import { LocalRoom } from '../room/localRoom';
import { randomSeed } from '../room/seed';
import { attachCameraControls } from '../table/camera';
import { TableScene } from '../table/scene';
import { playerColor } from '../table/visualCatalog';
import { CardTable } from '../ui/CardTable';
import { Hud } from '../ui/Hud';
import { InitiativePanel, initiativeStageRect } from '../ui/InitiativePanel';
import { tableLayout } from '../ui/layout';
import { Log, type LogLine } from '../ui/Log';
import { playerName } from '../ui/names';
import '../ui/theme.css';

const query = new URLSearchParams(window.location.search);
const SPEEDS = [0.5, 1, 2, 4] as const;

function initialSpeed(): number {
  const s = Number(query.get('speed') ?? '1');
  return Number.isFinite(s) && s > 0 ? s : 1;
}

export function PlaybackPreview() {
  const data = loadGameData();
  const mapId: MapId = (MAP_IDS as readonly string[]).includes(query.get('map') ?? '') ? (query.get('map') as MapId) : 'ridge';
  const board = mapById(mapId).board;
  const opponents = Math.min(3, Math.max(1, Number(query.get('opponents') ?? '1') || 1));
  const seats = opponents + 1;
  const host = useRef<HTMLDivElement>(null);
  const ui = useRef<HTMLDivElement>(null);
  const scene = useRef<TableScene | null>(null);
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [, setTick] = useState(0);
  const [log, setLog] = useState<LogLine[]>([]);
  const [banner, setBanner] = useState<{ text: string; color: string | null } | null>(null);
  const [speed, setSpeed] = useState(initialSpeed);
  const [paused, setPaused] = useState(false);
  const [tray, setTray] = useState<DiceTray | null>(null);
  const [trayState, setTrayState] = useState<TrayState | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);

  const { room, model, player } = useMemo(() => {
    const seed = query.get('seed') !== null ? BigInt(query.get('seed')!) : randomSeed();
    const r = new LocalRoom({
      board, cards: data.cards, humanArmy: null, opponents, rules: DEFAULT_MATCH_RULES, seed, mapId,
    }, new WorkerAiRunner(), roomPacing(initialSpeed()));
    return { room: r, model: new MatchModel(r, { spectator: true }), player: new Player({ speed: initialSpeed(), interactive: false }) };
  }, []);
  const layout = useMemo(() => tableLayout(size.w, size.h, seats), [size.w, size.h, seats]);

  // The table, the figures, the dice tray and playback.
  useEffect(() => {
    const table = new TableScene(host.current!);
    scene.current = table;
    table.setBoard(board);
    const figures = new FigureTable(table, data.cards);
    const controls = attachCameraControls(table.rig, table.renderer.domElement, () => null);
    const dice = new DiceTray(ui.current!);
    if (dice.element) dice.element.style.zIndex = '20';
    dice.onSound = (id) => soundBank.play(id);
    const offTray = dice.onChange((s) => setTrayState(s));
    setTray(dice);
    soundBank.listen();

    const hud: HudActor = {
      log: (line) => setLog((l) => [...l, line].slice(-300)),
      banner: (text, color) => setBanner(text === null ? null : { text, color: color ?? null }),
      reveal: (p, orderIndex, skipped) => model.revealMarker(p, orderIndex, skipped),
    };
    const stop = drivePlayback(model, player, { table: figures, hud, dice, sound: soundBank }, {
      me: () => null,
      onShown: (view: GameState) => figures.sync(view, model.gameId),
    });
    // Subscribed after drivePlayback, so a new game's batch is already cancelled when the log is cleared here.
    let shownGame = model.gameId;
    const offModel = model.subscribe(() => {
      if (model.gameId !== shownGame) {
        shownGame = model.gameId;
        dice.abort();
        setLog([]);
        setBanner(null);
      }
      setTick((n) => n + 1);
    });
    const offFrame = table.onFrame((dt) => {
      controls.tick(dt);
      player.tick(dt);
      figures.tick(player.paused ? 0 : dt);
    });
    (window as unknown as { shacklePlayback: unknown }).shacklePlayback = { model, player, tray: dice, figures, room, table };
    return () => {
      offFrame();
      offModel();
      stop();
      offTray();
      dice.dispose();
      figures.dispose();
      controls.dispose();
      table.dispose();
      model.dispose();
      room.close();
    };
  }, []);

  useEffect(() => {
    const resize = (): void => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  useEffect(() => {
    if (tray === null) return;
    const initiative = trayState?.mode === 'initiative' && trayState.visible;
    tray.setRect(initiative ? initiativeStageRect(layout.initiative) : layout.dice);
  }, [tray, trayState?.mode, trayState?.visible, layout]);

  const changeSpeed = (s: number): void => {
    setSpeed(s);
    player.speed = s;
    room.setPacing(roomPacing(s));
  };
  const togglePause = (): void => {
    const p = !player.paused;
    player.paused = p;
    room.setPaused(p);
    if (scene.current !== null) scene.current.paused = p;
    setPaused(p);
  };
  // The log and tray are cleared when the new game arrives (below), after playback has cancelled the old batch.
  const restart = (): void => room.restart(query.get('seed') !== null ? BigInt(query.get('seed')!) : randomSeed());

  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      if (e.key === ' ') { e.preventDefault(); player.skip(); }
      else if (e.key === 'p') togglePause();
      else if (e.key === 'r') restart();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  const view = model.view;
  const me: PlayerId | null = null;
  const name = (p: PlayerId): string => (view === null ? `Player ${p + 1}` : playerName(view, me, p));

  return (
    <div style={{ position: 'fixed', inset: 0, overflow: 'hidden', background: '#000' }}>
      <div ref={host} style={{ position: 'absolute', inset: 0 }} />
      <div ref={ui} class="table-ui">
        {view !== null && (
          <CardTable
            view={view} me={me} layout={layout} orders={null} ordersOpen={false} playerName={name}
            pinned={pinned} onPin={setPinned} onDropOrder={() => {}} onPickMarker={() => {}} onMarkerOff={() => {}}
            reveals={model.reveals}
          />
        )}
        <Hud
          view={view} me={me} layout={layout} playerName={name}
          banner={banner?.text ?? null} bannerColor={banner?.color ?? undefined}
          thinking={model.thinking} refusal={null} error={model.error}
          message={paused ? 'Paused' : null}
          canEnd={false} onEnd={() => {}} canUndo={pinned !== null} onUndo={() => setPinned(null)}
        />
        <Log lines={log} rect={layout.log} />
        {trayState && tray && (
          <InitiativePanel state={trayState} rect={layout.initiative} tray={tray} onRoll={() => tray.pressRoll()} onBegin={() => tray.pressBegin()} />
        )}
        <div class="dev-tools" style={{
          position: 'absolute', left: `${layout.board.left + 8}px`, top: `${layout.banner.top + layout.banner.height + 8}px`,
          display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center', pointerEvents: 'auto', maxWidth: `${layout.board.width / 2}px`,
        }}>
          <button type="button" class="button" onClick={togglePause}>{paused ? 'Resume (P)' : 'Pause (P)'}</button>
          <button type="button" class="button" onClick={() => player.skip()}>Skip batch (Space)</button>
          <button type="button" class="button" onClick={restart}>Restart (R)</button>
          {SPEEDS.map((s) => (
            <button type="button" class="button" aria-pressed={speed === s} style={speed === s ? { outline: `2px solid rgb(${playerColor(0).r * 255}, ${playerColor(0).g * 255}, ${playerColor(0).b * 255})` } : undefined}
              onClick={() => changeSpeed(s)}>×{s}</button>
          ))}
        </div>
      </div>
    </div>
  );
}
