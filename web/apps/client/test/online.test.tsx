// @vitest-environment jsdom
// The online screens in jsdom: the room link route, the VITE_ONLINE gate, the invite link with a base path, the lobby for
// the host and for a guest, the army from the draft screen, the match with names from matchStart, a goodbye and the
// reconnecting banner. The OnlineClient is real, over a scripted socket that plays the server's part; Three.js is stubbed.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { type Lobby as LobbyState, create, join, setArmy, setKind, setReady, viewFor as lobbyViewFor } from '@shackle/lobby';
import {
  type LobbyAction, type OnlineClientMessage, type OnlineServerMessage, type RoomInfo, decode, encode,
} from '@shackle/protocol';
import { type GameState, apply, endActivation, moveFigure, viewFor } from '@shackle/rules';
import ridgeJson from '../../../../data/maps/ridge.json?raw';
import { allOrders, endUntilActive, three } from '../../../packages/rules/test/helpers/driver';
import { P, flat, twoPlayer } from '../../../packages/rules/test/helpers/testGames';
import { type AppOptions, App } from '../src/app';
import { loadGameData } from '../src/data';
import { turnIntent } from '../src/match/turnIntent';
import { type OnlineSession } from '../src/match/session';
import { NAME_KEY, TOKEN_KEY, devTokenOverride, getToken } from '../src/online/identity';
import { OnlineClient, type SocketCtor, type SocketLike } from '../src/online/onlineClient';
import { hostLink, inviteLink, onlineEnabled, onlineServer, parseRoute, popAction, roomPath, showPath } from '../src/online/route';
import { Lobby, type LobbyProps } from '../src/ui/Lobby';
import { Result } from '../src/ui/Result';
import { BAD_HOST, BAD_LINK, HOST_NEEDED, RECONNECTING, UNAVAILABLE } from '../src/ui/OnlineFlow';
import { PAUSED_ONLINE } from '../src/ui/PauseMenu';
import { stubTable } from './stubTable';

const data = loadGameData();
const CODE = 'K7MPQR';

// ---------- the scripted server ----------

/** A socket whose other end is the test: it answers hello with welcome, and the test answers the rest. */
class ScriptedSocket implements SocketLike {
  static made: ScriptedSocket[] = [];
  static last(): ScriptedSocket { return ScriptedSocket.made[ScriptedSocket.made.length - 1]!; }
  readyState = 0;
  readonly sent: OnlineClientMessage[] = [];
  onopen: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: ((e: { code: number; reason?: string }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  constructor(readonly url: string) {
    ScriptedSocket.made.push(this);
    queueMicrotask(() => { this.readyState = 1; this.onopen?.({}); });
  }
  send(data: string): void {
    const m = decode<OnlineClientMessage>(data);
    this.sent.push(m);
    if (m.kind === 'hello') queueMicrotask(() => this.receive({ kind: 'welcome' }));
    else answer?.(m, this);
  }
  close(): void { this.readyState = 3; }
  receive(m: OnlineServerMessage): void { this.onmessage?.({ data: encode(m) }); }
  drop(code = 1006): void { this.readyState = 3; this.onclose?.({ code }); }
  lobbyActions(): LobbyAction[] { return this.sent.flatMap((m) => (m.kind === 'lobby' ? [m.action] : [])); }
}

/** How the test's server answers a message (besides hello). */
let answer: ((m: OnlineClientMessage, s: ScriptedSocket) => void) | null = null;

/** A lobby with Ana (the host) in seat 0 and Ben in seat 1. */
function twoSeats(): LobbyState {
  return join(create('Ana', 'ridge', 'Ridge', ridgeJson), 'Ben', 2)[0];
}

/** The same, with seat 3 open. */
function withOpenSeat(): LobbyState {
  return setKind(twoSeats(), 2, 'Open')[0];
}

function roomInfo(l: LobbyState, yourSeat: number | null, over: Partial<RoomInfo> = {}): RoomInfo {
  return {
    code: CODE, hostSeat: 0, yourSeat, lobby: lobbyViewFor(l, yourSeat ?? -1), inMatch: false, gameId: null, away: [], requests: [],
    ...over,
  };
}

function memory(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } };
}

function startApp(over: Partial<AppOptions> = {}, store = memory()) {
  const sessions: OnlineSession[] = [];
  render(
    <App options={{
      makeTable: stubTable,
      makeBackdrop: () => ({ dispose() {} }),
      instantPlayback: true,
      store,
      online: true,
      makeOnlineClient: () => new OnlineClient('ws://test/ws', { WebSocketImpl: ScriptedSocket as unknown as SocketCtor, storage: memory() }),
      onOnlineSession: (s) => sessions.push(s),
      ...over,
    }} />,
  );
  return { sessions, store };
}

const click = (name: string | RegExp): void => { fireEvent.click(screen.getByRole('button', { name })); };
const esc = (): void => { fireEvent.keyDown(document.body, { key: 'Escape' }); };

beforeEach(() => {
  ScriptedSocket.made = [];
  answer = null;
  history.replaceState(null, '', '/');
});
afterEach(() => cleanup());

// ---------- the address ----------

describe('room links', () => {
  it('reads /r/<code> under the base path, normalised; a bad code is a bad link', () => {
    expect(parseRoute('/r/k7mpqr')).toEqual({ kind: 'room', code: 'K7MPQR' });
    expect(parseRoute('/r/K7MPQR/')).toEqual({ kind: 'room', code: 'K7MPQR' });
    expect(parseRoute('/HexTactics/r/k7mpqr', '/HexTactics/')).toEqual({ kind: 'room', code: 'K7MPQR' });
    expect(parseRoute('/r/K7MPQR', '/HexTactics/')).toEqual({ kind: 'none' });
    for (const bad of ['/r/K7MPQ', '/r/K7MPQR2', '/r/K7MPQ0', '/r/', '/r/%E0%A4%A']) expect(parseRoute(bad)).toEqual({ kind: 'badRoom' });
    for (const none of ['/', '/index.html', '/r/K7MPQR/x', '/HexTactics/']) expect(parseRoute(none, '/')).toEqual({ kind: 'none' });
  });

  it('the invite link is the origin, the base path and r/<code>', () => {
    expect(roomPath('k7mpqr', '/HexTactics/')).toBe('/HexTactics/r/K7MPQR');
    expect(inviteLink(CODE, 'https://friends.example', '/HexTactics/')).toBe('https://friends.example/HexTactics/r/K7MPQR');
    expect(inviteLink(CODE, 'http://localhost:5173', '/')).toBe('http://localhost:5173/r/K7MPQR');
    expect(inviteLink(CODE, 'http://localhost:5173', '/sub')).toBe('http://localhost:5173/sub/r/K7MPQR');
  });
});

describe('Back and Forward', () => {
  it('the base leaves online play, another room opens it, the same room stays, a bad link says so', () => {
    expect(popAction({ kind: 'none' }, CODE)).toEqual({ kind: 'exit' });
    expect(popAction({ kind: 'none' }, null)).toEqual({ kind: 'exit' });
    expect(popAction({ kind: 'room', code: CODE }, CODE)).toEqual({ kind: 'stay' });
    expect(popAction({ kind: 'room', code: CODE }, null)).toEqual({ kind: 'join', code: CODE });
    expect(popAction({ kind: 'room', code: CODE }, 'ZZ2345')).toEqual({ kind: 'join', code: CODE });
    expect(popAction({ kind: 'badRoom' }, CODE)).toEqual({ kind: 'badLink' });
  });

  it('showPath keeps the query string', () => {
    history.replaceState(null, '', '/?token=x');
    showPath(roomPath(CODE));
    expect(`${location.pathname}${location.search}`).toBe(`/r/${CODE}?token=x`);
  });

  it('entering a room from the title adds a history entry: Back returns to the title, Forward joins the room again', async () => {
    const l = twoSeats();
    answer = (m, s) => {
      if (m.kind === 'createRoom' || m.kind === 'joinRoom') s.receive({ kind: 'room', room: roomInfo(l, 0) });
    };
    startApp();
    const before = history.length;
    click('Play online');
    fireEvent.input(screen.getByLabelText('Your name'), { target: { value: 'Ana' } });
    click('Create room');
    await waitFor(() => expect(location.pathname).toBe(`/r/${CODE}`));
    expect(history.length).toBe(before + 1);

    history.back();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Play against the computer' })).toBeTruthy());
    expect(location.pathname).toBe('/');
    expect(ScriptedSocket.last().sent.at(-1)).toEqual({ kind: 'leaveRoom' });

    history.forward();
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Lobby' })).toBeTruthy());
    expect(location.pathname).toBe(`/r/${CODE}`);
    expect(ScriptedSocket.last().sent.filter((m) => m.kind === 'joinRoom')).toEqual([{ kind: 'joinRoom', code: CODE }]);
  });

  it('Back to another room\'s address while in a room leaves it and joins that one', async () => {
    const l = twoSeats();
    answer = (m, s) => {
      if (m.kind === 'joinRoom') s.receive({ kind: 'room', room: roomInfo(l, 1, { code: m.code }) });
    };
    history.replaceState(null, '', '/r/ZZ2345');
    history.pushState(null, '', `/r/${CODE}`);
    startApp({}, memory({ [NAME_KEY]: 'Ben' }));
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Lobby' })).toBeTruthy());
    history.back();
    await waitFor(() => expect(ScriptedSocket.last().sent.filter((m) => m.kind === 'joinRoom')).toHaveLength(2));
    const kinds = ScriptedSocket.last().sent.map((m) => (m.kind === 'joinRoom' ? `join ${m.code}` : m.kind));
    expect(kinds).toEqual(['hello', `join ${CODE}`, 'leaveRoom', 'join ZZ2345']);
    await waitFor(() => expect((screen.getByLabelText('Room link') as HTMLInputElement).value).toBe(`${location.origin}/r/ZZ2345`));
  });
});

describe('the dev-only ?token=', () => {
  const T = '0123456789abcdef0123456789abcdef';
  it('is honoured only in a dev build, only as 32 lower-case hex digits', () => {
    expect(devTokenOverride(`?token=${T}`, true)).toBe(T);
    expect(devTokenOverride(`?token=${T}`, false)).toBeNull();
    for (const bad of ['?token=test2', `?token=${T.toUpperCase()}`, `?token=${T}0`, '?token=', '']) expect(devTokenOverride(bad, true)).toBeNull();
  });

  it('stands in for the stored token in this (dev) test build and is never stored', () => {
    const store = memory();
    history.replaceState(null, '', `/?token=${T}`);
    expect(getToken(store)).toBe(T);
    expect(store.getItem(TOKEN_KEY)).toBeNull();
    history.replaceState(null, '', '/?token=nope');
    expect(getToken(store)).not.toBe(T);
    expect(store.getItem(TOKEN_KEY)).toMatch(/^[0-9a-f]{32}$/);
  });
});

describe('the VITE_ONLINE switch', () => {
  it("is on unless it is '0'", () => {
    expect(onlineEnabled(undefined)).toBe(true);
    expect(onlineEnabled('1')).toBe(true);
    expect(onlineEnabled('0')).toBe(false);
    expect(onlineEnabled()).toBe(true); // this test build sets nothing
  });

  it('Play online is hidden as coming soon when VITE_ONLINE is 0, and a room link says online play is not here', () => {
    startApp({ online: false });
    const play = screen.getByRole('button', { name: /Play online/ });
    expect(play).toHaveProperty('disabled', true);
    expect(play.textContent).toMatch(/coming soon/);
    cleanup();

    history.replaceState(null, '', `/r/${CODE}`);
    startApp({ online: false });
    expect(screen.getByText(UNAVAILABLE)).toBeTruthy();
    expect(ScriptedSocket.made).toHaveLength(0);
    click('Back to title');
    expect(screen.getByRole('button', { name: 'Play against the computer' })).toBeTruthy();
    expect(location.pathname).toBe('/');
  });

  it('a room link with a code that cannot be right says so', () => {
    history.replaceState(null, '', '/r/NOPE');
    startApp();
    expect(screen.getByText(BAD_LINK)).toBeTruthy();
    expect(ScriptedSocket.made).toHaveLength(0);
  });
});

// ---------- joining ----------

describe('joining by link', () => {
  it('/r/<code> with a stored name joins at once', async () => {
    history.replaceState(null, '', `/r/${CODE.toLowerCase()}`);
    answer = (m, s) => { if (m.kind === 'joinRoom') s.receive({ kind: 'room', room: roomInfo(twoSeats(), 1) }); };
    startApp({}, memory({ [NAME_KEY]: 'Ben' }));
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Lobby' })).toBeTruthy());
    const s = ScriptedSocket.last();
    expect(s.sent.map((m) => m.kind)).toEqual(['hello', 'joinRoom']);
    expect(s.sent[0]).toMatchObject({ name: 'Ben' });
    expect(s.sent[1]).toEqual({ kind: 'joinRoom', code: CODE });
    expect(location.pathname).toBe(`/r/${CODE}`);
    expect((screen.getByLabelText('Room link') as HTMLInputElement).value).toBe(`${location.origin}/r/${CODE}`);
    expect(screen.getByText('Host: Ana')).toBeTruthy();
  });

  it('without a stored name it asks for one first, with the code filled in, then joins and keeps the name', async () => {
    history.replaceState(null, '', `/r/${CODE}`);
    answer = (m, s) => { if (m.kind === 'joinRoom') s.receive({ kind: 'room', room: roomInfo(twoSeats(), 1) }); };
    const { store } = startApp();
    expect(ScriptedSocket.made).toHaveLength(0);
    expect((screen.getByLabelText('Room code') as HTMLInputElement).value).toBe(CODE);
    click('Join');
    expect(screen.getByRole('alert').textContent).toMatch(/Enter a name/);
    fireEvent.input(screen.getByLabelText('Your name'), { target: { value: '  Ben ' } });
    click('Join');
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Lobby' })).toBeTruthy());
    expect(store.getItem(NAME_KEY)).toBe('Ben');
  });

  it('refuses a name with a hidden character, and says so', () => {
    history.replaceState(null, '', `/r/${CODE}`);
    startApp();
    fireEvent.input(screen.getByLabelText('Your name'), { target: { value: 'Ben\u200f' } });
    click('Join');
    expect(screen.getByRole('alert').textContent).toBe('Enter a name of 1 to 20 characters, with no hidden characters.');
    expect(ScriptedSocket.made).toHaveLength(0);
  });

  it("the server's refusal shows on the panel", async () => {
    answer = (m, s) => { if (m.kind === 'joinRoom') s.receive({ kind: 'lobbyRefused', reason: 'No room has that code.' }); };
    startApp();
    click('Play online');
    fireEvent.input(screen.getByLabelText('Your name'), { target: { value: 'Ben' } });
    fireEvent.input(screen.getByLabelText('Room code'), { target: { value: 'k7mpqr' } });
    click('Join');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('No room has that code.'));
  });
});

// ---------- the lobby ----------

function lobbyProps(l: LobbyState, yourSeat: number | null, isHost: boolean, over: Partial<RoomInfo> = {}) {
  const act = vi.fn<(a: LobbyAction) => void>();
  const props: LobbyProps = {
    room: roomInfo(l, yourSeat, over), isHost, cards: data.cards, maps: data.maps, link: `https://x.example/r/${CODE}`,
    refusal: null, notices: [], act, onDraftArmy: vi.fn(), onOpenTurnDraft: vi.fn(), onLeave: vi.fn(),
  };
  return { props, act };
}

const seatRow = (i: number): HTMLElement => document.querySelector(`tr[data-seat="${i}"]`) as HTMLElement;

describe('the lobby', () => {
  it("the host's lobby controls send the right actions; a guest sees them disabled", () => {
    const l = withOpenSeat();
    const host = lobbyProps(l, 0, true);
    render(<Lobby {...host.props} />);
    fireEvent.change(screen.getByLabelText('Seat 2 team'), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText('Seat 4 kind'), { target: { value: 'Computer' } });
    fireEvent.click(seatRow(1).querySelector('button')!); // Kick Ben
    fireEvent.change(screen.getByLabelText('Map'), { target: { value: 'emberfrost' } });
    fireEvent.change(screen.getByLabelText('Armies while drafting'), { target: { value: 'shown' } });
    click('More rounds');
    click('New link');
    expect(host.act.mock.calls.map((c) => c[0])).toEqual([
      { kind: 'setTeam', seat: 1, team: 0 },
      { kind: 'setKind', seat: 3, seatKind: 'Computer' },
      { kind: 'kick', seat: 1 },
      { kind: 'setMap', mapId: 'emberfrost' },
      { kind: 'setArmiesShown', shown: true },
      { kind: 'setRules', rules: { ...l.rules, rounds: l.rules.rounds + 1 } },
      { kind: 'newLink' },
    ]);
    expect(seatRow(1).textContent).toContain('Kick');
    expect(seatRow(0).textContent).not.toContain('Kick'); // not yourself
    cleanup();

    const guest = lobbyProps(l, 1, false);
    render(<Lobby {...guest.props} />);
    for (const label of ['Seat 1 team', 'Seat 2 team', 'Seat 3 kind', 'Seat 4 kind', 'Map', 'Armies while drafting'])
      expect(screen.getByLabelText(label)).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: 'More rounds' })).toHaveProperty('disabled', true);
    for (const hostOnly of ['Kick', 'New link', 'Start']) expect(screen.queryByRole('button', { name: hostOnly })).toBeNull();
    expect(screen.getByText('The host starts the match once everyone is ready.')).toBeTruthy();
    // Anyone may take an open seat.
    fireEvent.click(seatRow(2).querySelector('button')!);
    expect(guest.act).toHaveBeenLastCalledWith({ kind: 'takeSeat', seat: 2 });
  });

  it('Start shows the lobby\'s reason until it can start', () => {
    const before = lobbyProps(withOpenSeat(), 0, true);
    render(<Lobby {...before.props} />);
    expect(screen.getByRole('button', { name: 'Start' })).toHaveProperty('disabled', true);
    expect(screen.getByText('Fill or close the open seats.')).toBeTruthy();
    cleanup();

    let l = twoSeats();
    const army = ['warden_halveth', 'chainspeaker_orra'];
    for (const seat of [0, 1]) {
      l = setArmy(l, seat, army, data.cards)[0];
      l = setReady(l, seat, true, data.cards)[0];
    }
    const ready = lobbyProps(l, 0, true);
    render(<Lobby {...ready.props} />);
    expect(screen.getByText('Everyone is ready.')).toBeTruthy();
    click('Start');
    expect(ready.act).toHaveBeenLastCalledWith({ kind: 'startMatch' });
  });

  it('says "Waiting for a host" while nobody is host, and shows refusals, notices and seat requests', () => {
    const l = twoSeats();
    const nobody = lobbyProps(l, 1, false, { hostSeat: null });
    render(<Lobby {...nobody.props} refusal="Only the host can do that." notices={['Ana dropped out.']} />);
    expect(screen.getByText('Waiting for a host')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('Only the host can do that.');
    expect(screen.getByText('Ana dropped out.')).toBeTruthy();
    cleanup();

    const host = lobbyProps(l, 0, true, { requests: [{ id: 4, name: 'Cy', seat: 1 }] });
    render(<Lobby {...host.props} />);
    click('Approve');
    click('Decline');
    expect(host.act.mock.calls.map((c) => c[0])).toEqual([
      { kind: 'answerRequest', requestId: 4, approve: true },
      { kind: 'answerRequest', requestId: 4, approve: false },
    ]);
  });
});

// ---------- the flow through the app ----------

/** Opens the app on the room link as Ben (seat 1, a guest) and waits for the lobby. */
async function asGuest(l: LobbyState = twoSeats(), options: Partial<AppOptions> = {}): Promise<{ socket: ScriptedSocket; sessions: OnlineSession[] }> {
  history.replaceState(null, '', `/r/${CODE}`);
  const prev = answer;
  answer = (m, s) => {
    if (m.kind === 'joinRoom') s.receive({ kind: 'room', room: roomInfo(l, 1) });
    else prev?.(m, s);
  };
  const { sessions } = startApp(options, memory({ [NAME_KEY]: 'Ben' }));
  await waitFor(() => expect(screen.getByRole('dialog', { name: 'Lobby' })).toBeTruthy());
  return { socket: ScriptedSocket.last(), sessions };
}

describe('online play through the app', () => {
  it("a guest's army comes from the Draft screen as setArmy", async () => {
    const { socket } = await asGuest();
    click('Your army');
    expect(screen.getByRole('button', { name: 'Use this army' })).toHaveProperty('disabled', true);
    expect(screen.getByLabelText('Map')).toHaveProperty('disabled', true);
    click('Preset: The Ironbound');
    click('Use this army');
    expect(socket.lobbyActions()).toEqual([{ kind: 'setArmy', cardIds: ['warden_halveth', 'chainspeaker_orra', 'gaol_sentinels'] }]);
    expect(screen.getByRole('dialog', { name: 'Lobby' })).toBeTruthy();
    click('Ready');
    expect(socket.lobbyActions().at(-1)).toEqual({ kind: 'setReady', ready: true });
  });

  it('the match screen uses the seat from matchStart and shows player names', async () => {
    const { socket, sessions } = await asGuest();
    const state = twoPlayer(1n, flat(14, 10));
    // The observer-style `seat` in the match message is ignored: the seat is matchStart's.
    socket.receive({ kind: 'room', room: roomInfo(twoSeats(), 1, { inMatch: true, gameId: 7 }) });
    socket.receive({
      kind: 'matchStart', gameId: 7, mapId: 'ridge', yourSeat: 1,
      seats: [{ seat: 0, name: 'Ana', team: 0, computer: false }, { seat: 1, name: 'Ben', team: 1, computer: false }],
    });
    socket.receive({ kind: 'match', gameId: 7, seat: 0, view: viewFor(state, 1), events: [] });
    await waitFor(() => expect(sessions[0]?.model.view ?? null).not.toBeNull());
    expect(sessions[0]!.model.seat).toBe(1);
    expect(sessions[0]!.spectator).toBe(false);
    await waitFor(() => expect(document.querySelector('.column-name')?.textContent).toBe('Ana'));
    // Ana drops out: the computer plays her seat.
    socket.receive({ kind: 'room', room: roomInfo(twoSeats(), 1, { inMatch: true, gameId: 7, away: [0] }) });
    await waitFor(() => expect(document.querySelector('.column-name')?.textContent).toBe('Ana (computer)'));
  });

  it('paused, or in a hidden tab, playback finishes at once and acks, so the table is never held up', async () => {
    // The stub table never ticks, so a batch only finishes by itself if it plays at once.
    const { socket, sessions } = await asGuest(twoSeats(), { instantPlayback: false });
    const acks = (): number => socket.sent.filter((m) => m.kind === 'playbackDone').length;
    let s = twoPlayer(1n, flat(14, 10));
    [s] = allOrders(s, three('warden_halveth'), three('kesh_brokenchain'));
    [s] = endUntilActive(s, P(0));
    socket.receive({ kind: 'room', room: roomInfo(twoSeats(), 1, { inMatch: true, gameId: 7 }) });
    socket.receive({
      kind: 'matchStart', gameId: 7, mapId: 'ridge', yourSeat: 1,
      seats: [{ seat: 0, name: 'Ana', team: 0, computer: true }, { seat: 1, name: 'Ben', team: 1, computer: false }],
    });
    socket.receive({ kind: 'match', gameId: 7, seat: 1, view: viewFor(s, 1), events: [] });
    await waitFor(() => expect(acks()).toBe(1));
    const model = sessions[0]!.model;
    /** The computer's next move in seat 0, sent as the server sends it. */
    const move = (): void => {
      const dest = turnIntent(viewFor(s, 0), 0, { kind: 'figure', figureId: 1 }, null).highlights.reachable[0]!;
      const r = apply(s, moveFigure(0, 1, dest));
      expect(r.ok).toBe(true);
      s = r.state;
      socket.receive({ kind: 'match', gameId: 7, seat: 1, view: viewFor(s, 1), events: r.events });
    };

    // Playing and in view: the batch waits for the table's frames (none come here).
    move();
    await new Promise((r) => setTimeout(r, 30));
    expect(acks()).toBe(1);
    expect(model.queue).toHaveLength(1);

    // Pausing finishes it at once, and a batch that comes while paused plays at once too.
    esc();
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Paused' })).toBeTruthy());
    expect(screen.getByText(PAUSED_ONLINE)).toBeTruthy();
    await waitFor(() => expect(acks()).toBe(2));
    s = apply(s, endActivation(0)).state;
    socket.receive({ kind: 'match', gameId: 7, seat: 1, view: viewFor(s, 1), events: [] });
    await waitFor(() => expect(acks()).toBe(3));
    expect(model.queue).toHaveLength(0);
    expect(model.view).toEqual(viewFor(s, 1)); // the current state shows

    // Resumed, playback waits for the frames again; a hidden tab doesn't.
    esc();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Paused' })).toBeNull());
    [s] = endUntilActive(s, P(0));
    move();
    await new Promise((r) => setTimeout(r, 30));
    expect(acks()).toBe(3);
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    try {
      document.dispatchEvent(new Event('visibilitychange'));
      await waitFor(() => expect(acks()).toBe(4));
    } finally {
      delete (document as { hidden?: boolean }).hidden; // the prototype's again
      document.dispatchEvent(new Event('visibilitychange'));
    }
  });

  it('a match starting while you were on the army screen brings you back to the lobby after it', async () => {
    const { socket, sessions } = await asGuest();
    click('Your army');
    expect(screen.getByRole('button', { name: 'Use this army' })).toBeTruthy();
    const state = twoPlayer(1n, flat(14, 10));
    socket.receive({ kind: 'room', room: roomInfo(twoSeats(), 1, { inMatch: true, gameId: 7 }) });
    socket.receive({
      kind: 'matchStart', gameId: 7, mapId: 'ridge', yourSeat: 1,
      seats: [{ seat: 0, name: 'Ana', team: 0, computer: false }, { seat: 1, name: 'Ben', team: 1, computer: false }],
    });
    socket.receive({ kind: 'match', gameId: 7, seat: 1, view: viewFor(state, 1), events: [] });
    await waitFor(() => expect(sessions[0]?.model.view ?? null).not.toBeNull());
    socket.receive({ kind: 'room', room: roomInfo(twoSeats(), 1) }); // the host takes everyone back to the lobby
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Lobby' })).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Use this army' })).toBeNull();
  });

  it('a goodbye shows its reason with the way back to the title, and never reconnects', async () => {
    const { socket } = await asGuest();
    socket.receive({ kind: 'goodbye', reason: 'The host removed you from the lobby.' });
    await waitFor(() => expect(screen.getByText('The host removed you from the lobby.')).toBeTruthy());
    expect(ScriptedSocket.made).toHaveLength(1);
    click('Back to title');
    expect(screen.getByRole('button', { name: 'Play against the computer' })).toBeTruthy();
    expect(location.pathname).toBe('/');
  });

  it('a dropped connection shows the reconnecting banner', async () => {
    const { socket } = await asGuest();
    socket.drop(1006);
    await waitFor(() => expect(screen.getByText(RECONNECTING)).toBeTruthy());
    expect(screen.getByRole('dialog', { name: 'Lobby' })).toBeTruthy(); // the room is kept meanwhile
  });

  it('New link changes the address; Leave room goes back to the panel and the site\'s base', async () => {
    const l = twoSeats();
    history.replaceState(null, '', '/');
    answer = (m, s) => {
      if (m.kind === 'createRoom') s.receive({ kind: 'room', room: roomInfo(l, 0) });
      if (m.kind === 'lobby' && m.action.kind === 'newLink') s.receive({ kind: 'room', room: roomInfo(l, 0, { code: 'ZZ2345' }) });
    };
    startApp();
    click('Play online');
    fireEvent.input(screen.getByLabelText('Your name'), { target: { value: 'Ana' } });
    click('Create room');
    await waitFor(() => expect(location.pathname).toBe(`/r/${CODE}`));
    expect(ScriptedSocket.last().sent.find((m) => m.kind === 'createRoom')).toEqual({ kind: 'createRoom', mapId: 'ridge' });
    click('New link');
    await waitFor(() => expect(location.pathname).toBe('/r/ZZ2345'));
    click('Leave room');
    expect(ScriptedSocket.last().sent.at(-1)).toEqual({ kind: 'leaveRoom' });
    await waitFor(() => expect(location.pathname).toBe('/'));
    expect(screen.getByRole('dialog', { name: 'Play online' })).toBeTruthy();
  });

  it('leaving a room entered from the title leaves no room address behind Back', async () => {
    const l = twoSeats();
    answer = (m, s) => { if (m.kind === 'createRoom' || m.kind === 'joinRoom') s.receive({ kind: 'room', room: roomInfo(l, 0) }); };
    history.pushState(null, '', '/'); // the page's own entry, with another '/' behind it
    startApp();
    const before = history.length;
    click('Play online');
    fireEvent.input(screen.getByLabelText('Your name'), { target: { value: 'Ana' } });
    click('Create room');
    await waitFor(() => expect(location.pathname).toBe(`/r/${CODE}`));
    click('Leave room');
    await waitFor(() => expect(location.pathname).toBe('/'));
    await new Promise((r) => setTimeout(r, 20)); // our own step back has been handled
    expect(screen.getByRole('dialog', { name: 'Play online' })).toBeTruthy(); // still on the panel
    expect(history.length).toBe(before + 1); // the room's entry is now ahead, not behind

    history.back(); // the browser's Back
    await waitFor(() => expect(screen.getByRole('button', { name: 'Play against the computer' })).toBeTruthy());
    expect(location.pathname).toBe('/');
    expect(ScriptedSocket.last().sent.filter((m) => m.kind === 'joinRoom')).toEqual([]);
  });

  it('a member without a seat (a watcher, back in the lobby) is offered the open seats and takes one', async () => {
    // Cy joined mid-match to watch; the host took everyone back to the lobby, and seat 3 is open.
    const l = withOpenSeat();
    history.replaceState(null, '', `/r/${CODE}`);
    answer = (m, s) => {
      if (m.kind === 'joinRoom') s.receive({ kind: 'room', room: roomInfo(l, null) });
      if (m.kind === 'lobby' && m.action.kind === 'takeSeat') {
        s.receive({ kind: 'room', room: roomInfo(join(l, 'Cy', 9)[0], m.action.seat) });
      }
    };
    startApp({}, memory({ [NAME_KEY]: 'Cy' }));
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Lobby' })).toBeTruthy());
    expect(screen.getByText('You have no seat yet: take an open one.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ready' })).toHaveProperty('disabled', true);
    const take = seatRow(2).querySelector('button')!;
    expect(take.textContent).toBe('Take seat');
    fireEvent.click(take);
    expect(ScriptedSocket.last().lobbyActions()).toEqual([{ kind: 'takeSeat', seat: 2 }]);
    await waitFor(() => expect(screen.queryByText('You have no seat yet: take an open one.')).toBeNull());
    expect(seatRow(2).classList.contains('mine')).toBe(true);
    expect(seatRow(2).querySelector('button')).toBeNull();
  });

  it('leaving a room opened from its link replaces the address with the base', async () => {
    history.pushState(null, '', `/r/${CODE}`);
    answer = (m, s) => { if (m.kind === 'joinRoom') s.receive({ kind: 'room', room: roomInfo(twoSeats(), 1) }); };
    startApp({}, memory({ [NAME_KEY]: 'Ben' }));
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Lobby' })).toBeTruthy());
    const before = history.length;
    click('Leave room');
    expect(location.pathname).toBe('/');
    expect(history.length).toBe(before);
  });
});


describe('the result online', () => {
  it('the host gets Rematch and Back to lobby; everyone else waits for the host', () => {
    const over = { ...twoPlayer(1n, flat(14, 10)), phase: 'GameOver', winningTeam: 0, isDraw: false } as GameState;
    const onRematch = vi.fn();
    const onBackToLobby = vi.fn();
    const onLeave = vi.fn();
    render(<Result view={over} me={0} playerName={(p) => (p === 0 ? 'You' : 'Ben')} onRematch={onRematch} onMainMenu={onLeave}
      online={{ isHost: true, onBackToLobby }} />);
    click('Rematch');
    click('Back to lobby');
    expect(onRematch).toHaveBeenCalledOnce();
    expect(onBackToLobby).toHaveBeenCalledOnce();
    cleanup();

    render(<Result view={over} me={1} playerName={(p) => (p === 0 ? 'Ana' : 'You')} onRematch={onRematch} onMainMenu={onLeave}
      online={{ isHost: false, onBackToLobby }} />);
    expect(screen.queryByRole('button', { name: 'Rematch' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Back to lobby' })).toBeNull();
    expect(screen.getByText('Waiting for the host…')).toBeTruthy();
    click('Leave room');
    expect(onLeave).toHaveBeenCalledOnce();
  });
});

// ---------- a host named in the link ----------

describe('host links', () => {
  const tunnelClient = (url: string): OnlineClient =>
    new OnlineClient(url, { WebSocketImpl: ScriptedSocket as unknown as SocketCtor, storage: memory() });

  it('reads ?host= as a quick tunnel, whatever else the link carries', () => {
    expect(hostLink('', 'travnar.github.io')).toEqual({ kind: 'none' });
    expect(hostLink('?host=calm-river-1234', 'travnar.github.io'))
      .toEqual({ kind: 'host', name: 'calm-river-1234', url: 'wss://calm-river-1234.trycloudflare.com/ws' });
    expect(hostLink('?fbclid=IwAR0x&host=Calm-River-1234%20', 'travnar.github.io')).toMatchObject({ kind: 'host', name: 'calm-river-1234' });
    for (const bad of ['?host=', '?host=calm_river', '?host=a.b', '?host=-calm', '?host=evil.example%2Fx', '?host=localhost:8787'])
      expect(hostLink(bad, 'travnar.github.io'), bad).toEqual({ kind: 'bad' });
  });
  it('takes localhost:<port> only on a page from this computer', () => {
    expect(hostLink('?host=localhost:8787', 'localhost')).toEqual({ kind: 'host', name: 'localhost:8787', url: 'ws://localhost:8787/ws' });
    expect(hostLink('?host=127.0.0.1:8787', '127.0.0.1')).toMatchObject({ url: 'ws://127.0.0.1:8787/ws' });
    expect(hostLink('?host=localhost:0', 'localhost')).toEqual({ kind: 'bad' });
    expect(hostLink('?host=localhost:65536', 'localhost')).toEqual({ kind: 'bad' });
  });
  it("picks the server: none offline, the host from the link, or the page's own", () => {
    const loc = { protocol: 'https:', host: 'travnar.github.io' };
    const tunnel = hostLink('?host=calm-river-1234', 'travnar.github.io');
    expect(onlineServer('off', tunnel, loc)).toEqual({ kind: 'off' });
    expect(onlineServer('hostOnly', { kind: 'bad' }, loc)).toEqual({ kind: 'badHost' });
    expect(onlineServer('hostOnly', tunnel, loc)).toEqual({ kind: 'server', url: 'wss://calm-river-1234.trycloudflare.com/ws', host: 'calm-river-1234' });
    expect(onlineServer('hostOnly', { kind: 'none' }, loc)).toEqual({ kind: 'needHost' });
    expect(onlineServer('same', { kind: 'none' }, loc)).toEqual({ kind: 'server', url: 'wss://travnar.github.io/ws', host: null });
  });
  it('the invite link carries the host and nothing else from the address', () => {
    expect(inviteLink(CODE, 'https://travnar.github.io', '/HexTactics/', 'calm-river-1234'))
      .toBe(`https://travnar.github.io/HexTactics/r/${CODE}?host=calm-river-1234`);
  });
  it('the Pages build without a host: Play online says to ask the host for the link', () => {
    startApp({ onlineMode: 'hostOnly' });
    click('Play online');
    expect(screen.getByText(HOST_NEEDED)).toBeTruthy();
    expect(ScriptedSocket.made).toHaveLength(0);
    click('Back to title');
  });
  it('a room link with a host connects there, joins, and invites with the host', async () => {
    history.replaceState(null, '', `/r/${CODE}?fbclid=x&host=calm-river-1234`);
    answer = (m, s) => { if (m.kind === 'joinRoom') s.receive({ kind: 'room', room: roomInfo(twoSeats(), 1) }); };
    startApp({ onlineMode: 'hostOnly', makeOnlineClient: tunnelClient }, memory({ [NAME_KEY]: 'Ben' }));
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Lobby' })).toBeTruthy());
    expect(ScriptedSocket.last().url).toBe('wss://calm-river-1234.trycloudflare.com/ws');
    expect((screen.getByLabelText('Room link') as HTMLInputElement).value).toBe(`${location.origin}/r/${CODE}?host=calm-river-1234`);
  });
  it("a link whose host can't be right says so and connects nowhere", () => {
    history.replaceState(null, '', `/r/${CODE}?host=evil.example`);
    startApp({ onlineMode: 'hostOnly', makeOnlineClient: tunnelClient }, memory({ [NAME_KEY]: 'Ben' }));
    expect(screen.getByText(BAD_HOST)).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Room link' })).toBeTruthy();
    expect(ScriptedSocket.made).toHaveLength(0);
    click('Back to title');
  });
  it('leaving the room keeps the host in the address, so Play online uses it again', async () => {
    history.replaceState(null, '', `/r/${CODE}?host=calm-river-1234`);
    answer = (m, s) => {
      if (m.kind === 'joinRoom' || m.kind === 'createRoom') s.receive({ kind: 'room', room: roomInfo(twoSeats(), m.kind === 'createRoom' ? 0 : 1) });
    };
    startApp({ onlineMode: 'hostOnly', makeOnlineClient: tunnelClient }, memory({ [NAME_KEY]: 'Ben' }));
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Lobby' })).toBeTruthy());
    click('Leave room');
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Play online' })).toBeTruthy());
    expect(location.search).toBe('?host=calm-river-1234');
    fireEvent.input(screen.getByLabelText('Your name'), { target: { value: 'Ben' } });
    click('Create room');
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Lobby' })).toBeTruthy());
    expect(ScriptedSocket.last().url).toBe('wss://calm-river-1234.trycloudflare.com/ws');
    expect((screen.getByLabelText('Room link') as HTMLInputElement).value).toContain('?host=calm-river-1234');
  });
});
