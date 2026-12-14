// Online play, from Play online (or a room link) to the match and back (Godot GameController.Online.cs): the online
// panel, the lobby, your army or the turn draft, and the match through RemoteRoom. It owns this visit's OnlineClient and
// shows what the client says: the room the server describes, its refusals and notices, "reconnecting" while the
// connection comes back, and a goodbye, which ends the visit (never reconnected on our own). The address follows the
// room: `<base>r/<CODE>` while in one, pushed on entering from the panel (so Back returns to the title) and replaced
// when New link changes it; the site's base after, stepping back over our own entry (else replacing the address) so
// Back never lands on a room you left. Back or Forward to a room's address opens that room; to the base,
// leaves online play.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { type Lobby as LobbyState, zoneOf } from '@shackle/lobby';
import { type PlayerId, draftTurn } from '@shackle/rules';
import { type GameData, type MapId, MAP_IDS } from '../data';
import { MatchModel } from '../match/matchModel';
import { type BackdropFactory, type TableFactory } from '../match/matchTable';
import { type OnlineSession, closeOnlineSession, onlineSeatNames, openOnlineSession } from '../match/session';
import { type IdentityStore, getName, setName } from '../online/identity';
import { type OnlineClient } from '../online/onlineClient';
import { LOBBY_DRAFT_ID, RemoteRoom } from '../online/remoteRoom';
import { type OnlineServer, type Route, basePath, inviteLink, parseRoute, popAction, roomPath, showPath } from '../online/route';
import { type LocalRoomPacing } from '../room/localRoom';
import { type Settings } from '../settings';
import { Backdrop } from './Backdrop';
import { Draft } from './Draft';
import { Lobby } from './Lobby';
import { MatchScreen } from './MatchScreen';
import { Modal } from './Modal';
import { OnlinePanel } from './OnlinePanel';
import { type PauseAsk, PauseMenu } from './PauseMenu';

export const UNAVAILABLE = "Online play isn't available on this site.";
export const BAD_LINK = "That room link doesn't look right. Room codes are 6 letters and numbers: check the link, or ask for a new one.";
export const HOST_NEEDED = "Online games run on the host's computer. Ask whoever is hosting for the game link, and open that.";
export const BAD_HOST = "That link's host doesn't look right: ask your host to send the link again.";
export const RECONNECTING = 'Connection lost — reconnecting…';

export type OnlineFlowProps = {
  readonly makeClient: () => OnlineClient;
  readonly data: GameData;
  /** The address the app was opened at. */
  readonly route: Route;
  /** Where online play connects, or why it can't. */
  readonly server: OnlineServer;
  /** Where the name is kept. */
  readonly store: IdentityStore | null;
  readonly settings: Settings;
  readonly makeTable: TableFactory;
  readonly makeBackdrop: BackdropFactory;
  readonly instant?: boolean;
  readonly pacing?: LocalRoomPacing;
  /** Settings or How to play is open over this. */
  readonly overlayOpen: boolean;
  readonly onSettings: () => void;
  readonly onHowToPlay: () => void;
  /** The app's Esc, once no panel of its own is open. */
  readonly escape: { current: (() => void) | null };
  /** Back to the title. */
  readonly onExit: () => void;
  /** Told of each online match screen as it opens (tests). */
  readonly onSession?: (session: OnlineSession) => void;
};

type View = 'panel' | 'room' | 'army' | 'turnDraft';

const mapIdOf = (lobby: LobbyState | undefined): MapId =>
  lobby !== undefined && (MAP_IDS as readonly string[]).includes(lobby.mapId) ? (lobby.mapId as MapId) : MAP_IDS[0];

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export function OnlineFlow(props: OnlineFlowProps) {
  const { data } = props;
  const client = useMemo(() => props.makeClient(), []);
  const [, setTick] = useState(0);
  const [view, setView] = useState<View>('panel');
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** The client got as far as `welcome` at least once: a later end is a goodbye to show. */
  const [connected, setConnected] = useState(false);
  const [session, setSession] = useState<OnlineSession | null>(null);
  /** Each new match screen mounts afresh. */
  const [sessionKey, setSessionKey] = useState(0);
  const [paused, setPaused] = useState(false);
  const [pauseAsk, setPauseAsk] = useState<PauseAsk>(null);
  const [picks, setPicks] = useState<readonly string[]>([]);
  const matchEscape = useRef<(() => boolean) | null>(null);
  /** The code the panel starts with: the room link's, until you leave a room. */
  const [codeHint, setCodeHint] = useState(props.route.kind === 'room' ? props.route.code : '');
  /** The address is a room link that can't be right (at start, or after Back or Forward). */
  const [badLink, setBadLink] = useState(props.route.kind === 'badRoom');

  // Every change of the client re-renders (the room, canAct, mayAct and away seats are read again).
  useEffect(() => client.subscribe(() => setTick((n) => n + 1)), [client]);
  // This visit's connection ends with it.
  useEffect(() => () => client.close(), [client]);

  const room = client.room;
  const goodbye = connected && client.status === 'closed' ? (client.closedReason ?? 'The connection closed.') : null;

  /** Connects (as `name`) if need be, then creates or joins a room. */
  const enter = async (name: string, how: (c: OnlineClient) => Promise<unknown>): Promise<void> => {
    setName(name, props.store);
    setProblem(null);
    try {
      if (client.status === 'open' && client.name !== name) client.close(); // a new name says hello again
      if (client.status !== 'open') {
        setBusy('Connecting…');
        await client.connect(name);
        setConnected(true);
      }
      setBusy('Joining the room…');
      await how(client);
      setView('room');
    } catch (e) {
      setProblem(message(e));
    } finally {
      setBusy(null);
    }
  };
  const join = (name: string, code: string): void => void enter(name, (c) => c.joinRoom(code));
  const create = (name: string, mapId: MapId): void => void enter(name, (c) => c.createRoom(mapId));

  // A room link with a name already kept joins at once.
  useEffect(() => {
    if (props.server.kind !== 'server' || props.route.kind !== 'room') return;
    const name = getName(props.store);
    if (name !== null) join(name, props.route.code);
  }, []);

  // Out of the room (left, or a rejoin the server refused) while still connected: back to the panel, saying why.
  useEffect(() => {
    if (room === null && view !== 'panel' && client.status === 'open') {
      setView('panel');
      setProblem(client.lastRefusal);
    }
  }, [room, view, client.status]);

  // The address follows the room's code: a new entry on entering a room, replaced when New link changes the code.
  const code = room?.code ?? null;
  const shownCode = useRef<string | null>(null);
  /** The room's address is an entry this flow pushed (on entering from the panel), right after the page's own. */
  const pushedEntry = useRef(false);
  /** The next popstate is our own `history.back()`: not the browser's Back. */
  const ownBack = useRef(false);
  useEffect(() => {
    if (code !== null) {
      const entering = shownCode.current === null;
      if (entering && location.pathname !== roomPath(code)) pushedEntry.current = true;
      showPath(roomPath(code), !entering);
    }
    shownCode.current = code;
  }, [code]);
  /**
   * Back to the site's base on leaving, without leaving a room's address behind Back (which would join it again): our
   * own entry is stepped back over; otherwise the address is replaced.
   */
  const toBase = (): void => {
    if (pushedEntry.current && parseRoute(location.pathname).kind === 'room') {
      pushedEntry.current = false;
      ownBack.current = true;
      history.back();
    } else {
      pushedEntry.current = false;
      showPath(basePath(), true);
    }
  };

  // The match screen: opened when a match starts (one model through rematches), again if a watcher is given a seat,
  // and closed (staying in the room) when the host takes everyone back to the lobby.
  const inMatch = room?.inMatch === true && client.matchStart !== null;
  const watching = inMatch && client.matchStart?.yourSeat === null;
  useEffect(() => {
    if (!inMatch) {
      if (session !== null) {
        closeOnlineSession(session, false);
        setSession(null);
        setPaused(false);
        setPauseAsk(null);
      }
      return;
    }
    if (session !== null && session.spectator === watching) return;
    if (session !== null) closeOnlineSession(session, false);
    // A new match: whoever was on the army or draft screen comes back from it to the lobby (the draft model goes).
    else setView('room');
    const s = openOnlineSession(client, data.cards);
    setSession(s);
    setSessionKey((k) => k + 1);
    props.onSession?.(s);
  }, [inMatch, watching]);
  // Leaving this screen (the title, or the app going away) closes the match screen; the client's close leaves.
  const sessionRef = useRef(session);
  sessionRef.current = session;
  useEffect(() => () => { if (sessionRef.current !== null) closeOnlineSession(sessionRef.current, false); }, []);

  // The lobby's turn draft: a fresh model on the draft's game id for each visit, kept in the room when it closes.
  const draftModel = useMemo(() => (view === 'turnDraft' ? new MatchModel(new RemoteRoom(client, LOBBY_DRAFT_ID)) : null), [view]);
  useEffect(() => {
    if (draftModel === null) return;
    const off = draftModel.subscribe(() => setTick((n) => n + 1));
    return () => {
      off();
      draftModel.dispose();
    };
  }, [draftModel]);

  /** Leaves the room (if in one) and goes back to the panel; the address is left as it is. */
  const leaveRoom = (): void => {
    if (session !== null) {
      closeOnlineSession(session, true);
      setSession(null);
    } else if (client.room !== null) client.leaveRoom();
    setPaused(false);
    setPauseAsk(null);
    setView('panel');
    setProblem(null);
  };
  const leave = (): void => {
    leaveRoom();
    setCodeHint('');
    toBase();
  };
  const exit = (): void => {
    if (client.room !== null) client.leaveRoom();
    client.close();
    toBase();
    props.onExit();
  };

  // The browser's Back or Forward: to an address that isn't a room's, leave online play as the panel's Back does; to
  // another room's, leave this one and open that (joining at once with a kept name, else the panel with its code).
  const onPop = useRef<() => void>(() => {});
  onPop.current = (): void => {
    if (ownBack.current) { ownBack.current = false; return; }
    pushedEntry.current = false;
    const action = popAction(parseRoute(location.pathname), client.room?.code ?? null);
    switch (action.kind) {
      case 'stay':
        return;
      case 'exit':
        exit();
        return;
      case 'badLink':
        leaveRoom();
        setBadLink(true);
        return;
      case 'join': {
        leaveRoom();
        setBadLink(false);
        setCodeHint(action.code);
        const name = props.server.kind === 'server' ? getName(props.store) : null;
        if (name !== null) join(name, action.code);
        return;
      }
    }
  };
  useEffect(() => {
    const pop = (): void => onPop.current();
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, []);

  // Esc: the pause menu's question, the pause, the match's own back-out, then pausing; the draft screens go back to the
  // lobby; the panel and the messages go back to the title. The lobby stays (leaving is a button).
  props.escape.current = (): void => {
    if (goodbye !== null || props.server.kind !== 'server' || badLink) { exit(); return; }
    if (inMatch && session !== null) {
      if (pauseAsk !== null) setPauseAsk(null);
      else if (paused) setPaused(false);
      else if (!(matchEscape.current?.() ?? false)) setPaused(true);
      return;
    }
    if (view === 'army' || view === 'turnDraft') { setView('room'); return; }
    if (view === 'panel' && busy === null) exit();
  };
  useEffect(() => () => { props.escape.current = null; }, []);

  const lobby = room?.lobby.lobby;
  const backdrop = <Backdrop mapId={mapIdOf(lobby)} make={props.makeBackdrop} />;
  const reconnecting = client.status === 'reconnecting' ? <div class="panel reconnecting" role="status">{RECONNECTING}</div> : null;

  // ---------- messages that end the visit ----------

  if (props.server.kind !== 'server' || badLink || goodbye !== null) {
    const kind = props.server.kind;
    const [title, text] = kind === 'off' ? ['Play online', UNAVAILABLE]
      : kind === 'needHost' ? ['Play online', HOST_NEEDED]
      : kind === 'badHost' ? ['Room link', BAD_HOST]
      : goodbye !== null ? ['Left the room', goodbye] : ['Room link', BAD_LINK];
    return (
      <>
        {backdrop}
        <Modal width={460} label={title}>
          <h2 class="heading">{title}</h2>
          <p class="modal-text">{text}</p>
          <div class="modal-buttons">
            <button type="button" class="button" onClick={exit} autoFocus>Back to title</button>
          </div>
        </Modal>
      </>
    );
  }

  // ---------- the match ----------

  if (inMatch && session !== null && room !== null) {
    const names = onlineSeatNames(client);
    const seatName = (p: PlayerId): string => names(p) ?? `Player ${p + 1}`;
    return (
      <>
        <MatchScreen key={sessionKey} session={session} settings={props.settings}
          paused={paused} makeTable={props.makeTable}
          instant={props.instant ?? false} pacing={props.pacing} escape={matchEscape}
          onRematch={() => client.rematch()} onMainMenu={leave}
          online={{ isHost: client.isHost, onBackToLobby: () => client.backToLobby() }} />
        <div class="room-bar">
          {reconnecting}
          {session.remote.seatAway && (
            <div class="panel room-note" role="status">The computer is finishing your turn; your seat is yours again after it.</div>
          )}
          {watching && (
            <div class="panel room-note">
              <span>You're watching.</span>
              {room.away.length === 0 ? <span> No seat is free.</span> : room.away.map((p) => (
                <button type="button" class="button small" onClick={() => client.requestSeat(p)}>Ask for {seatName(p)}'s seat</button>
              ))}
            </div>
          )}
          {client.isHost && room.requests.map((r) => (
            <div class="panel room-note" role="status">
              <span>{r.name} asks for {seatName(r.seat)}'s seat.</span>
              <button type="button" class="button small" onClick={() => client.act({ kind: 'answerRequest', requestId: r.id, approve: true })}>Approve</button>
              <button type="button" class="button small" onClick={() => client.act({ kind: 'answerRequest', requestId: r.id, approve: false })}>Decline</button>
            </div>
          ))}
          {client.lastRefusal !== null && <div class="panel room-note problem" role="alert">{client.lastRefusal}</div>}
          {client.notices.length > 0 && (
            <div class="panel room-note notices">
              {client.notices.slice(-3).map((n) => <div>{n}</div>)}
              <button type="button" class="button small" aria-label="Clear notices" onClick={() => client.clearNotices()}>✕</button>
            </div>
          )}
        </div>
        {paused && !props.overlayOpen && (
          <PauseMenu online ask={pauseAsk} onAsk={setPauseAsk} onResume={() => setPaused(false)} onRestart={() => {}}
            onSettings={props.onSettings} onHowToPlay={props.onHowToPlay} onMainMenu={leave} />
        )}
      </>
    );
  }

  // ---------- the lobby, your army and the turn draft ----------

  if (room !== null && lobby !== undefined && view !== 'panel') {
    const mySeat = room.yourSeat;
    if (view === 'army' && mySeat !== null) {
      const zone = zoneOf(lobby, mySeat);
      const zoneSize = zone === null ? 0 : (lobby.zoneSizes[zone] ?? 0);
      return (
        <>
          {backdrop}
          <Draft cards={data.cards} armies={data.armies} maps={data.maps} mapId={mapIdOf(lobby)} onMap={() => {}} mapLocked
            rules={lobby.rules} zoneSize={zoneSize} picks={picks} onPicks={setPicks} startLabel="Use this army"
            onStart={(ids) => { client.act({ kind: 'setArmy', cardIds: ids }); setView('room'); }}
            turn={null} onBack={() => setView('room')} />
          {reconnecting}
        </>
      );
    }
    if (view === 'turnDraft' && mySeat !== null && draftModel !== null) {
      const d = draftModel.draft ?? lobby.turnDraft;
      const pick = (cardId: string | null): void => {
        if (draftModel.draft !== null) draftModel.draftPick(cardId);
        else client.sendGame({ kind: 'draftPick', gameId: LOBBY_DRAFT_ID, cardId });
      };
      return (
        <>
          {backdrop}
          <Draft cards={data.cards} armies={data.armies} maps={data.maps} mapId={mapIdOf(lobby)} onMap={() => {}} mapLocked
            rules={lobby.rules} zoneSize={0} picks={[]} onPicks={() => {}} onStart={() => {}}
            turn={{
              session: d,
              mySeat,
              seatName: (s) => (s === mySeat ? 'You' : (lobby.seats[s]?.name ?? `Seat ${s + 1}`)),
              problem: draftModel.error ?? draftModel.refusal ?? client.lastRefusal,
              onBegin: () => client.act({ kind: 'startTurnDraft' }),
              onPick: (id) => { if (d !== null && draftTurn(d) === mySeat) pick(id); },
              onPass: () => pick(null),
            }}
            onBack={() => setView('room')} />
          {reconnecting}
        </>
      );
    }
    return (
      <>
        {backdrop}
        <Lobby room={room} isHost={client.isHost} cards={data.cards} maps={data.maps} link={inviteLink(room.code, location.origin, undefined, props.server.kind === 'server' ? props.server.host : null)}
          refusal={client.lastRefusal} notices={client.notices} act={(a) => client.act(a)}
          onDraftArmy={() => {
            const mine = mySeat === null ? [] : (lobby.seats[mySeat]?.army ?? []);
            setPicks([...mine]);
            setView('army');
          }}
          onOpenTurnDraft={() => setView('turnDraft')} onLeave={leave} />
        {reconnecting}
      </>
    );
  }

  // ---------- the online panel ----------

  return (
    <>
      {backdrop}
      <OnlinePanel key={codeHint} name={getName(props.store) ?? ''} code={codeHint} maps={data.maps} busy={busy} problem={problem}
        onCreate={create} onJoin={join} onBack={exit} />
      {reconnecting}
    </>
  );
}
