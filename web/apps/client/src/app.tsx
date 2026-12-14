// The app (Godot AppFlow.cs): which screen is up — Title, Match settings, Draft, the match — and the panels over them
// (Settings and How to play over the title or the pause menu; the pause menu and the result over the match). Esc is
// handled here and only here, one step at a time: a coin being dragged cancels first (it marks the key handled), then
// whatever panel or question is on top, then the match's own back-out (attack preview, pinned card, selection), and
// only then does the match pause. Choices that change the game (Rematch, Restart match, Main menu) act on the session.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { type MatchRules, DEFAULT_MATCH_RULES, draftTurn } from '@shackle/rules';
import { soundBank } from './audio/soundBank';
import { type MapId, loadGameData, mapById } from './data';
import { type BackdropFactory, type TableFactory, threeBackdrop, threeTable } from './match/matchTable';
import { type MatchSession, type OnlineSession, closeSession, openSession } from './match/session';
import { OnlineClient, defaultServerUrl } from './online/onlineClient';
import { type OnlineMode, type Route, hostLink, onlineMode, onlineServer, parseRoute } from './online/route';
import { roomPacing } from './playback/pacing';
import { type AiRunner, WorkerAiRunner } from './room/aiRunner';
import { type LocalRoomPacing } from './room/localRoom';
import { randomSeed } from './room/seed';
import { type Settings, type SettingsStore, browserStore, loadSettings, saveSettings } from './settings';
import { PortraitStudio } from './table/portraits';
import { Backdrop } from './ui/Backdrop';
import { Draft } from './ui/Draft';
import { HowToPlay } from './ui/HowToPlay';
import { MatchScreen } from './ui/MatchScreen';
import { OnlineFlow } from './ui/OnlineFlow';
import { MAX_OPPONENTS, MatchSettings } from './ui/MatchSettings';
import { type PauseAsk, PauseMenu } from './ui/PauseMenu';
import { PortraitContext } from './ui/portraits';
import { SettingsPanel } from './ui/SettingsPanel';
import { Title } from './ui/Title';
import './ui/theme.css';
import './ui/screens.css';

export type { MatchSession } from './match/session';

/** What the app is built from; every part has the real default. Tests and autoplay (Task 9) swap some out. */
export type AppOptions = {
  /** One AI runner per match (a worker by default), disposed when the match ends. */
  readonly makeAi?: () => AiRunner;
  /** The match screen's 3D table (Three.js by default; tests stub it). */
  readonly makeTable?: TableFactory;
  /** The board circling behind the title and menus. */
  readonly makeBackdrop?: BackdropFactory;
  /** Every batch of events plays at once (tests). */
  readonly instantPlayback?: boolean;
  /** Where the settings are kept (localStorage by default). */
  readonly store?: SettingsStore | null;
  /** A new game's seed (random by default). */
  readonly seed?: () => bigint;
  /** Fixed room pacing instead of the game speed's (tests). */
  readonly pacing?: LocalRoomPacing;
  /** Told of each match as it opens (tests; autoplay checks). */
  readonly onSession?: (session: MatchSession) => void;
  /** Told when a match restarts (Rematch, Restart match): the same session, a new game. */
  readonly onRestart?: (session: MatchSession) => void;
  /** Told when a match's session closes (Main menu, leaving a turn draft, the app going away). */
  readonly onSessionEnd?: (session: MatchSession) => void;
  /** The cards' portrait maker (one offscreen renderer for the app by default; a no-op without WebGL). */
  readonly makePortraits?: () => PortraitStudio;
  /** Autoplay (src/dev/autoplay.ts): open straight onto a match with every seat a computer, at this game speed. */
  readonly autoplay?: AutoplayStart;
  /** Each online visit's connection (an OnlineClient to the host the link names, or else this page's own server, by default; tests script its socket). */
  readonly makeOnlineClient?: (url: string) => OnlineClient;
  /** Whether online play is on (by default: unless the build says VITE_ONLINE=0). */
  readonly online?: boolean;
  /** The build's online mode (wins over `online`): off, the page's own server, or only a host named in the link. */
  readonly onlineMode?: OnlineMode;
  /** Told of each online match screen as it opens (tests). */
  readonly onOnlineSession?: (session: OnlineSession) => void;
};

/** An all-computer match to open at once: the map, the computer seats besides the first, and the game speed. */
export type AutoplayStart = { readonly mapId: MapId; readonly opponents: number; readonly speed: number };

type ScreenId = 'title' | 'setup' | 'draft' | 'match' | 'online';
type Overlay = 'settings' | 'howto' | null;

export function App(props: { readonly options?: AppOptions }) {
  const o = props.options ?? {};
  const data = loadGameData();
  const store = o.store === undefined ? browserStore() : o.store;
  const makeAi = o.makeAi ?? (() => new WorkerAiRunner());
  const makeTable = o.makeTable ?? threeTable;
  const makeBackdrop = o.makeBackdrop ?? threeBackdrop;
  const seed = o.seed ?? randomSeed;

  const auto = o.autoplay ?? null;
  const mode = o.onlineMode ?? (o.online === undefined ? onlineMode() : o.online ? 'same' : 'off');
  // Where online play connects, chosen once from the address the app opened with (a `?host=` names the host's tunnel).
  const [server] = useState(() => onlineServer(mode, auto === null ? hostLink(location.search, location.hostname) : { kind: 'none' }, location));
  // A room link (`<base>r/<CODE>`) opens online play at once, or says why it can't.
  const [route, setRoute] = useState<Route>(() => (auto === null ? parseRoute(location.pathname) : { kind: 'none' }));
  const [screen, setScreen] = useState<ScreenId>(auto !== null ? 'match' : route.kind !== 'none' ? 'online' : 'title');
  // Back or Forward onto a room's address from the title or the match settings opens online play for it (online play
  // itself handles Back and Forward while it is open; an offline draft or match is never torn down by them).
  const screenNow = useRef(screen);
  screenNow.current = screen;
  useEffect(() => {
    if (auto !== null) return;
    const pop = (): void => {
      if (screenNow.current !== 'title' && screenNow.current !== 'setup') return;
      const r = parseRoute(location.pathname);
      if (r.kind === 'none') return;
      setRoute(r);
      setOverlay(null);
      setScreen('online');
    };
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, []);
  const onlineEscape = useRef<(() => void) | null>(null);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [settings, setSettings] = useState<Settings>(() => {
    const s = loadSettings(store);
    return auto === null ? s : { ...s, gameSpeed: auto.speed };
  });
  const [rules, setRules] = useState<MatchRules>(DEFAULT_MATCH_RULES);
  const [opponents, setOpponents] = useState(auto?.opponents ?? 1);
  const [mapId, setMapId] = useState<MapId>(auto?.mapId ?? 'ridge');
  const [picks, setPicks] = useState<readonly string[]>([]);
  const [session, setSession] = useState<MatchSession | null>(null);
  const [paused, setPaused] = useState(false);
  const [pauseAsk, setPauseAsk] = useState<PauseAsk>(null);
  /** Said on the draft screen when a map with fewer start zones lowered the opponent count. */
  const [mapNotice, setMapNotice] = useState<string | null>(null);
  const [, setTick] = useState(0);
  const matchEscape = useRef<(() => boolean) | null>(null);

  const board = mapById(mapId).board;
  const maxOpponents = Math.min(MAX_OPPONENTS, board.startZones.length - 1);
  const zoneSize = board.startZones[0]!.length;
  const pacing = (): LocalRoomPacing => o.pacing ?? roomPacing(settings.gameSpeed);

  // Volume and mute act on the sound bank at once.
  useEffect(() => {
    soundBank.volume = settings.volume;
    soundBank.muted = settings.muted;
  }, [settings.volume, settings.muted]);

  // The session's model drives the turn draft on the draft screen, and its first view opens the match.
  useEffect(() => {
    if (session === null) return;
    const check = (): void => {
      setTick((n) => n + 1);
      if (session.model.view !== null) setScreen((s) => (s === 'draft' ? 'match' : s));
    };
    check();
    return session.model.subscribe(check);
  }, [session]);

  const changeSettings = (s: Settings): void => {
    setSettings(s);
    saveSettings(s, store);
  };
  const closeOverlay = (): void => {
    if (overlay === 'settings') saveSettings(settings, store);
    setOverlay(null);
  };

  /** A null army: every seat is a computer (autoplay). */
  const open = (humanArmy: readonly string[] | null): MatchSession => {
    const s = openSession({ board, cards: data.cards, humanArmy, opponents, rules, seed: seed(), mapId }, makeAi(), pacing());
    setSession(s);
    o.onSession?.(s);
    return s;
  };
  // Autoplay opens its match at once.
  useEffect(() => { if (auto !== null) open(null); }, []);

  /** The session closes in the effect below once it is dropped. */
  const endSession = (): void => setSession(null);
  const leaveDraft = (): void => {
    endSession(); // a turn draft in progress is abandoned
    setScreen('setup');
  };
  const toMainMenu = (): void => {
    endSession();
    setPaused(false);
    setPauseAsk(null);
    setOverlay(null);
    setScreen('title');
  };
  const restart = (): void => {
    if (session !== null) o.onRestart?.(session);
    session?.room.restart(seed());
    setPaused(false);
    setPauseAsk(null);
  };

  // Esc, in one place. The state it reads lives in a ref that each step updates at once, so a second Esc pressed before
  // the next render sees what the first one did (two quick presses close How to play, then resume).
  const live = useRef({ overlay, screen, pauseAsk, paused });
  live.current = { overlay, screen, pauseAsk, paused };
  const onEscape = useRef<() => void>(() => {});
  onEscape.current = (): void => {
    const now = live.current;
    if (now.overlay !== null) { closeOverlay(); now.overlay = null; return; }
    switch (now.screen) {
      case 'match':
        if (now.pauseAsk !== null) { setPauseAsk(null); now.pauseAsk = null; }
        else if (now.paused) { setPaused(false); now.paused = false; }
        else if (!(matchEscape.current?.() ?? false)) { setPaused(true); now.paused = true; }
        return;
      case 'draft':
        leaveDraft();
        now.screen = 'setup';
        return;
      case 'setup':
        setScreen('title');
        now.screen = 'title';
        return;
      case 'online':
        onlineEscape.current?.();
        return;
      default:
        return;
    }
  };
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      onEscape.current();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  // One portrait studio for the app's life: its renderer and pictures go when the app unmounts.
  const portraits = useMemo(() => (o.makePortraits ?? (() => new PortraitStudio()))(), []);
  useEffect(() => () => portraits.dispose(), [portraits]);

  // A session dropped (Main menu, Back from the turn draft) or the app going away ends its match: the room stops and the
  // AI worker goes with it.
  useEffect(() => () => {
    if (session === null) return;
    closeSession(session);
    o.onSessionEnd?.(session);
  }, [session]);

  const turnDraft = useMemo(() => {
    if (rules.draftStyle !== 'OnePerMatch' || screen !== 'draft') return null;
    const model = session?.model ?? null;
    return {
      session: model?.draft ?? null,
      mySeat: 0,
      seatName: (seat: number) => (seat === 0 ? 'You' : opponents > 1 ? `Computer ${seat}` : 'Computer'),
      problem: model?.error ?? model?.refusal ?? null,
      onBegin: () => { if (session === null) open([]); },
      onPick: (cardId: string) => {
        const d = model?.draft;
        if (model && d && draftTurn(d) === 0) model.draftPick(cardId);
      },
      onPass: () => model?.draftPick(null),
    };
  }, [rules.draftStyle, screen, session, session?.model.draft, session?.model.error, session?.model.refusal, opponents]);

  const backdrop = screen !== 'match' && screen !== 'online';

  return (
    <PortraitContext.Provider value={portraits}>
    <div class="app">
      {backdrop && <Backdrop mapId={mapId} make={makeBackdrop} />}
      {screen === 'title' && overlay === null && (
        <Title
          onPlay={() => { setRules(DEFAULT_MATCH_RULES); setOpponents(1); setScreen('setup'); }}
          onHowToPlay={() => setOverlay('howto')} onSettings={() => setOverlay('settings')}
          onPlayOnline={server.kind !== 'off' ? () => setScreen('online') : undefined} />
      )}
      {screen === 'setup' && (
        <MatchSettings rules={rules} opponents={opponents} maxOpponents={maxOpponents}
          onChange={(r, n) => { setRules(r); setOpponents(n); }}
          onContinue={() => { setMapNotice(null); setScreen('draft'); }} onBack={() => setScreen('title')} />
      )}
      {screen === 'draft' && (
        <Draft cards={data.cards} armies={data.armies} maps={data.maps} mapId={mapId}
          onMap={(id) => {
            setMapId(id);
            const most = Math.min(MAX_OPPONENTS, mapById(id).board.startZones.length - 1);
            if (opponents > most) {
              setOpponents(most);
              const map = data.maps.find((m) => m.id === id)?.name ?? 'This map';
              setMapNotice(`${map} has room for ${most} computer opponent${most === 1 ? '' : 's'}; the match will have ${most}.`);
            } else {
              setMapNotice(null);
            }
          }}
          rules={rules} zoneSize={zoneSize} picks={picks} onPicks={setPicks}
          onStart={(ids) => { open(ids); setScreen('match'); }}
          turn={turnDraft} onBack={leaveDraft} />
      )}
      {screen === 'draft' && mapNotice !== null && <p class="panel map-notice" role="status">{mapNotice}</p>}
      {screen === 'match' && session !== null && (
        <MatchScreen session={session} settings={settings} paused={paused} makeTable={makeTable}
          instant={o.instantPlayback ?? false} pacing={o.pacing} escape={matchEscape}
          onRematch={restart} onMainMenu={toMainMenu} />
      )}
      {screen === 'online' && (
        <OnlineFlow makeClient={() => (o.makeOnlineClient ?? ((url) => new OnlineClient(url)))(server.kind === 'server' ? server.url : defaultServerUrl())}
          data={data} route={route} server={server}
          store={store} settings={settings} makeTable={makeTable} makeBackdrop={makeBackdrop}
          instant={o.instantPlayback ?? false} pacing={o.pacing} overlayOpen={overlay !== null}
          onSettings={() => setOverlay('settings')} onHowToPlay={() => setOverlay('howto')} escape={onlineEscape}
          onExit={() => { setRoute({ kind: 'none' }); setScreen('title'); }} onSession={o.onOnlineSession} />
      )}
      {screen === 'match' && paused && overlay === null && (
        <PauseMenu ask={pauseAsk} onAsk={setPauseAsk}
          onResume={() => setPaused(false)} onRestart={restart}
          onSettings={() => setOverlay('settings')} onHowToPlay={() => setOverlay('howto')} onMainMenu={toMainMenu} />
      )}
      {overlay === 'settings' && <SettingsPanel settings={settings} onChange={changeSettings} onClose={closeOverlay} />}
      {overlay === 'howto' && <HowToPlay onClose={closeOverlay} />}
    </div>
    </PortraitContext.Provider>
  );
}
